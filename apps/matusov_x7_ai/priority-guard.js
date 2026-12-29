'use strict';
/* X7 AI priority guard: pure-ish, bounded, Node 8 CommonJS.
 *
 * Simple priority rule, no lane redesign: lean poll + say messages are
 * handled by the caller synchronously and are NEVER queued here. Heavy
 * work (probe/scan/discover, including one binary chunk per discover
 * job) runs through this guard in the background:
 *   - one job at a time (single flight; the active slot is released
 *     only when the job promise actually settles, so a second binary
 *     chunk can never start while the first still holds the helper
 *     lock);
 *   - bounded queue (default 4); overflow drops the oldest non-binary
 *     job first, then the oldest binary job, and reports the drop
 *     through onEvent instead of dropping silently;
 *   - exact-duplicate binary chunks (same op+path+offset) are
 *     deduplicated; a different offset for the same path is never
 *     coalesced away (reassembly needs contiguous coverage);
 *   - jobs expire at expiresAtSec (command ts + heavy max age, or the
 *     signed envelope exp when sooner); an expired job is cancelled
 *     before it starts and reported. When the car clock is implausible
 *     (before 2020), expiry falls back to monotonic queue age so an
 *     unsynced clock neither expires everything nor disables expiry;
 *   - between jobs the runner yields with setTimeout(0) so poll timers
 *     and message handling always get the event loop first.
 * Timers/clock are injectable for tests. No I/O of its own.
 */

var QUEUE_MAX = 4;
var PLAUSIBLE_EPOCH_SEC = 1577836800; /* 2020-01-01 */
var BINARY_OPS = { root_file_download: true, root_saved_log_download: true };

function num(v) { return (typeof v === 'number' && isFinite(v)) ? v : null; }
function intOr(v, dflt) { var n = num(v); return n === null ? dflt : Math.floor(n); }
function str(v, cap) {
    if (v === null || v === undefined) return '';
    return String(v).slice(0, cap || 64);
}

function isBinaryJob(job) {
    return !!(job && job.kind === 'discover' && BINARY_OPS[str(job.op, 48)]);
}
function binaryKey(job) {
    var p = job && job.params && typeof job.params === 'object' ? job.params : {};
    return str(job && job.op, 48) + '|' + str(p.path, 256) + '|' + intOr(p.offset, -1);
}
function jobLabel(job) {
    if (!job) return 'job';
    var base = str(job.kind, 24) || 'job';
    if (job.kind === 'discover' && job.op) base += ' ' + str(job.op, 48);
    return base + ' #' + intOr(job.id, 0);
}

function createPriorityGuard(opts) {
    var o = opts && typeof opts === 'object' ? opts : {};
    var queueMax = Math.max(1, Math.min(32, intOr(o.queueMax, QUEUE_MAX)));
    var maxQueueAgeMs = Math.max(1000, intOr(o.maxQueueAgeMs, 600000));
    var runJob = typeof o.runJob === 'function' ? o.runJob : function () { return Promise.resolve(); };
    var onEvent = typeof o.onEvent === 'function' ? o.onEvent : function () {};
    var nowMsFn = typeof o.nowMs === 'function' ? o.nowMs : function () { return Date.now(); };
    var setTimeoutFn = typeof o.setTimeout === 'function' ? o.setTimeout
        : function (fn, ms) { return setTimeout(fn, ms); };

    var queue = [];
    var active = null;
    var scheduled = false;
    var counters = {
        enqueued: 0, started: 0, completed: 0, failed: 0,
        expired: 0, droppedOverflow: 0, deduped: 0, binaryStarted: 0
    };

    function emit(type, job, extra) {
        var ev = { type: type, label: jobLabel(job), id: intOr(job && job.id, 0) };
        if (extra && typeof extra === 'object') {
            for (var k in extra) {
                if (Object.prototype.hasOwnProperty.call(extra, k)) ev[k] = extra[k];
            }
        }
        try { onEvent(ev); } catch (e) {}
    }
    function isExpired(job, nowMs) {
        var nowSec = Math.floor(nowMs / 1000);
        var exp = num(job.expiresAtSec);
        if (exp !== null && exp > 0 && nowSec >= PLAUSIBLE_EPOCH_SEC) {
            return nowSec > exp;
        }
        /* Implausible/absent wall clock: monotonic queue-age fallback. */
        return (nowMs - job.enqueuedAtMs) > maxQueueAgeMs;
    }
    function schedule() {
        if (scheduled || active || !queue.length) return;
        scheduled = true;
        var t = setTimeoutFn(function () {
            scheduled = false;
            pump();
        }, 0);
        if (t && typeof t.unref === 'function') t.unref();
    }
    function pump() {
        if (active) return;
        while (queue.length) {
            var job = queue[0];
            if (isExpired(job, nowMsFn())) {
                queue.shift();
                counters.expired++;
                emit('expired', job, { binary: isBinaryJob(job) });
                continue;
            }
            queue.shift();
            active = job;
            counters.started++;
            if (isBinaryJob(job)) counters.binaryStarted++;
            emit('started', job, { binary: isBinaryJob(job) });
            var result;
            try {
                result = runJob(job);
            } catch (e) {
                result = Promise.reject(e);
            }
            Promise.resolve(result).then(function () {
                counters.completed++;
                emit('completed', job, { binary: isBinaryJob(job) });
            }, function (err) {
                counters.failed++;
                emit('failed', job, {
                    binary: isBinaryJob(job),
                    error: str(err && err.message || err, 80)
                });
            }).then(function () {
                /* Release only after the job promise settles. */
                active = null;
                schedule();
            });
            return;
        }
    }
    return {
        /* Returns {accepted, reason}. Say messages must never be
         * enqueued here; kind 'say' is rejected outright. */
        enqueue: function (job) {
            if (!job || typeof job !== 'object') return { accepted: false, reason: 'invalid' };
            var kind = str(job.kind, 24);
            if (kind === 'say') return { accepted: false, reason: 'say_not_queued' };
            if (kind !== 'probe' && kind !== 'scan' && kind !== 'discover') {
                return { accepted: false, reason: 'unknown_kind' };
            }
            var entry = {
                id: intOr(job.id, 0),
                kind: kind,
                op: str(job.op, 48) || null,
                profile: str(job.profile, 24) || null,
                params: job.params && typeof job.params === 'object' ? job.params : null,
                ts: num(job.ts),
                expiresAtSec: num(job.expiresAtSec),
                enqueuedAtMs: nowMsFn()
            };
            if (isBinaryJob(entry)) {
                var key = binaryKey(entry);
                var all = active ? [active].concat(queue) : queue;
                for (var i = 0; i < all.length; i++) {
                    if (isBinaryJob(all[i]) && binaryKey(all[i]) === key) {
                        counters.deduped++;
                        emit('deduped', entry, { binary: true });
                        return { accepted: false, reason: 'duplicate_chunk' };
                    }
                }
            }
            if (isExpired(entry, nowMsFn())) {
                counters.expired++;
                emit('expired', entry, { binary: isBinaryJob(entry) });
                return { accepted: false, reason: 'expired' };
            }
            if (queue.length >= queueMax) {
                var dropIdx = -1;
                for (var j = 0; j < queue.length; j++) {
                    if (!isBinaryJob(queue[j])) { dropIdx = j; break; }
                }
                if (dropIdx < 0) dropIdx = 0;
                var dropped = queue.splice(dropIdx, 1)[0];
                counters.droppedOverflow++;
                emit('dropped_overflow', dropped, { binary: isBinaryJob(dropped) });
            }
            queue.push(entry);
            counters.enqueued++;
            emit('enqueued', entry, { binary: isBinaryJob(entry), depth: queue.length });
            schedule();
            return { accepted: true, reason: null };
        },
        /* True while a job is active or queued: the caller sends
         * busy=1 on the lean poll so the relay pins heavy delivery
         * (says still flow) instead of building a backlog here. */
        busy: function () { return !!active || queue.length > 0; },
        status: function () {
            return {
                active: active ? jobLabel(active) : null,
                activeBinary: isBinaryJob(active),
                queueDepth: queue.length,
                queueMax: queueMax,
                queuedLabels: queue.map(jobLabel),
                counters: {
                    enqueued: counters.enqueued,
                    started: counters.started,
                    completed: counters.completed,
                    failed: counters.failed,
                    expired: counters.expired,
                    droppedOverflow: counters.droppedOverflow,
                    deduped: counters.deduped,
                    binaryStarted: counters.binaryStarted
                }
            };
        }
    };
}

module.exports = {
    QUEUE_MAX: QUEUE_MAX,
    BINARY_OPS: BINARY_OPS,
    isBinaryJob: isBinaryJob,
    binaryKey: binaryKey,
    createPriorityGuard: createPriorityGuard
};
