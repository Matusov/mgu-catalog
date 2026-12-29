'use strict';
/* X7 AI diagnostics state: pure, bounded, Node 8 CommonJS.
 *
 * Holds boot timeline, poll outcome, timer/event-loop lag, memory
 * high-water marks, spool/helper/build identity, command-envelope
 * validation (enum + nonce/expiry/replay when present; unsigned legacy
 * commands still accepted during rollout), stats tier/dirty helpers,
 * and per-interface signal subscription/notification counters used by
 * capture reports. No I/O, no timers, no telemetry: callers decide when
 * a snapshot is shown or attached to an explicit report.
 */

var COMMAND_TYPES = ['say', 'probe', 'scan', 'discover'];
var REPLAY_CACHE_MAX = 128;
var BOOT_TIMELINE_MAX = 32;
var EXPIRY_SKEW_SEC = 300; /* matches relay v50 verifier skew */
var EXPIRY_MAX_FUTURE_SEC = 7 * 24 * 3600;
var PLAUSIBLE_EPOCH_SEC = 1577836800; /* 2020-01-01 */

var STATS_TIERS_MS = {
    fast: 1000,      /* CPU total/per-core, RAM, load, uptime */
    slow: 5000,      /* top processes, network rates, Wi-Fi, proc count */
    thermal: 30000,  /* thermal zones */
    disk: 120000     /* df cache (60s+ requirement) */
};

function num(v) { return (typeof v === 'number' && isFinite(v)) ? v : null; }
function intOr(v, dflt) { var n = num(v); return n === null ? dflt : Math.floor(n); }
function str(v, cap) {
    if (v === null || v === undefined) return '';
    return String(v).slice(0, cap || 120);
}

/* Which sampling tiers are due given last-sample timestamps (ms). */
function dueStatsTiers(lastTs, nowMs, tiersMs) {
    var last = lastTs && typeof lastTs === 'object' ? lastTs : {};
    var tiers = tiersMs && typeof tiersMs === 'object' ? tiersMs : STATS_TIERS_MS;
    var now = num(nowMs) === null ? Date.now() : nowMs;
    var out = {};
    var keys = ['fast', 'slow', 'thermal', 'disk'];
    for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var interval = num(tiers[k]);
        var prev = num(last[k]);
        out[k] = interval === null || interval <= 0 || prev === null || now < prev || (now - prev) >= interval;
    }
    return out;
}

/* Dirty-region diff: prev/next are {region: signatureString}. Returns
 * {changed: [region...], anyChanged: bool}. The canvas kit uploads a
 * full frame, so callers use this to skip redraws entirely when nothing
 * changed and to record which regions moved for a future partial API. */
function diffDirtyRegions(prevParts, nextParts) {
    var prev = prevParts && typeof prevParts === 'object' ? prevParts : {};
    var next = nextParts && typeof nextParts === 'object' ? nextParts : {};
    var seen = {};
    var changed = [];
    var k;
    for (k in next) {
        if (!Object.prototype.hasOwnProperty.call(next, k)) continue;
        seen[k] = true;
        if (String(prev[k] === undefined ? '' : prev[k]) !== String(next[k] === undefined ? '' : next[k])) changed.push(k);
    }
    for (k in prev) {
        if (!Object.prototype.hasOwnProperty.call(prev, k) || seen[k]) continue;
        changed.push(k);
    }
    changed.sort();
    return { changed: changed, anyChanged: changed.length > 0 };
}

/* ---------------- command envelope / replay cache ---------------- */

function createReplayCache(seed, cap) {
    var max = Math.max(8, Math.min(1024, intOr(cap, REPLAY_CACHE_MAX)));
    var entries = []; /* [{n: nonce, exp: epochSec}] oldest first */
    var index = Object.create(null);
    function rebuild() {
        index = Object.create(null);
        for (var i = 0; i < entries.length; i++) index[entries[i].n] = entries[i].exp;
    }
    function prune(nowSec) {
        var now = num(nowSec);
        if (now === null || now < PLAUSIBLE_EPOCH_SEC) return;
        var kept = [];
        for (var i = 0; i < entries.length; i++) {
            if (entries[i].exp > now) kept.push(entries[i]);
        }
        if (kept.length !== entries.length) { entries = kept; rebuild(); }
    }
    function add(nonce, expSec, nowSec) {
        var n = str(nonce, 128);
        if (!n) return false;
        prune(nowSec);
        if (index[n] !== undefined) return false;
        entries.push({ n: n, exp: num(expSec) === null ? 0 : Math.floor(expSec) });
        index[n] = entries[entries.length - 1].exp;
        while (entries.length > max) entries.shift();
        rebuild();
        return true;
    }
    if (Array.isArray(seed)) {
        for (var si = 0; si < seed.length; si++) {
            var s = seed[si];
            if (s && typeof s === 'object' && s.n) add(s.n, s.exp, null);
            else if (typeof s === 'string') add(s, 0, null);
        }
    }
    return {
        has: function (nonce) { return index[str(nonce, 128)] !== undefined; },
        add: add,
        prune: prune,
        size: function () { return entries.length; },
        serialize: function (nowSec) {
            prune(nowSec);
            return entries.slice(-max).map(function (e) { return { n: e.n, exp: e.exp }; });
        }
    };
}

function envelopeField(item, names) {
    for (var i = 0; i < names.length; i++) {
        if (item && item[names[i]] !== undefined && item[names[i]] !== null) {
            return { present: true, name: names[i], value: item[names[i]] };
        }
    }
    return { present: false, name: null, value: null };
}

/* Validate one relay queue item's type enum and, only when present, its
 * envelope fields (nonce/exp/sig). Unsigned legacy items are accepted
 * (rollout must not brick); a present signature is recorded as
 * signed-but-unverified because no canonical signing contract exists in
 * the app yet, so inventing HMAC verification here could reject every
 * legitimate command. Malformed/expired/replayed envelopes are rejected
 * per-command; the caller still advances its cursor past them. */
function validateCommandEnvelope(item, nowSec, replayCache, opts) {
    var it = item && typeof item === 'object' ? item : {};
    var type = str(it.type, 32).trim().toLowerCase();
    var now = num(nowSec) === null ? Math.floor(Date.now() / 1000) : Math.floor(nowSec);
    var nonceF = envelopeField(it, ['nonce', 'cmdNonce']);
    var expF = envelopeField(it, ['exp', 'expiresAt', 'expiry']);
    var sigF = envelopeField(it, ['sig', 'signature', 'hmac']);
    /* Relay v50 envelope: sig:{v:1,nonce,exp,mac}; HMAC verification
     * itself lives in root-client.verifyRelayCommand (caller runs it
     * before applyQueueItems and passes opts.sigVerified). */
    if (sigF.present && sigF.value && typeof sigF.value === 'object') {
        if (!nonceF.present && sigF.value.nonce !== undefined) nonceF = { present: true, name: 'sig.nonce', value: sigF.value.nonce };
        if (!expF.present && sigF.value.exp !== undefined) expF = { present: true, name: 'sig.exp', value: sigF.value.exp };
    }
    var out = {
        ok: true,
        reason: null,
        type: type,
        envelopePresent: nonceF.present || expF.present || sigF.present,
        signed: sigF.present,
        sigVerified: !!(opts && opts.sigVerified),
        unsigned: !sigF.present,
        nonce: null,
        expSec: null
    };
    if (COMMAND_TYPES.indexOf(type) < 0) {
        out.ok = false; out.reason = 'unknown_type'; return out;
    }
    if (expF.present) {
        var expRaw = num(typeof expF.value === 'string' ? Number(expF.value) : expF.value);
        if (expRaw === null || expRaw <= 0) {
            out.ok = false; out.reason = 'bad_expiry'; return out;
        }
        var expSec = expRaw > 1000000000000 ? Math.floor(expRaw / 1000) : Math.floor(expRaw);
        out.expSec = expSec;
        if (now >= PLAUSIBLE_EPOCH_SEC) {
            if (expSec < now - EXPIRY_SKEW_SEC) {
                out.ok = false; out.reason = 'expired'; return out;
            }
            if (expSec > now + EXPIRY_MAX_FUTURE_SEC) {
                out.ok = false; out.reason = 'expiry_too_far'; return out;
            }
        }
    }
    if (nonceF.present) {
        var nonce = str(nonceF.value, 129);
        if (nonce.length < 8 || nonce.length > 128 || !/^[A-Za-z0-9._:\-]+$/.test(nonce)) {
            out.ok = false; out.reason = 'bad_nonce'; return out;
        }
        out.nonce = nonce;
        if (replayCache && typeof replayCache.has === 'function' && replayCache.has(nonce)) {
            out.ok = false; out.reason = 'replay'; return out;
        }
        if (replayCache && typeof replayCache.add === 'function') {
            replayCache.add(nonce, out.expSec || (now + 86400), now);
        }
    }
    return out;
}

/* ---------------- signal subscription / notification counters ---------------- */

function createSignalCounters(defs) {
    var byKey = {};
    var list = Array.isArray(defs) ? defs : [];
    for (var i = 0; i < list.length; i++) {
        var d = list[i] || {};
        var key = str(d.key, 48);
        if (!key || byKey[key]) continue;
        byKey[key] = {
            key: key,
            iface: str(d.iface, 120),
            instances: Array.isArray(d.instances) ? d.instances.map(function (x) { return str(x, 48); }) : [],
            fields: Array.isArray(d.fields) ? d.fields.map(function (x) { return str(x, 64); }) : [],
            subscription: 'not_registered',
            watchCalls: 0,
            watchOk: 0,
            watchErrors: 0,
            lastWatchError: null,
            rawNotifications: 0,
            nullNotifications: 0,
            storedNotifications: 0,
            droppedLowPower: 0,
            throttledMinimal: 0,
            rawValueChanges: 0,
            lastRawTs: null,
            lastStoredTs: null,
            lastValueChangeTs: null,
            _lastValueHashByField: {}
        };
    }
    return { byKey: byKey };
}

function counterFor(counters, key) {
    if (!counters || !counters.byKey) return null;
    return counters.byKey[key] || null;
}

function noteSubscription(counters, key, status, errorText) {
    var c = counterFor(counters, key);
    if (!c) return;
    if (status === 'registering') {
        c.watchCalls++;
        if (c.subscription === 'not_registered') c.subscription = 'registering';
    } else if (status === 'watch_ok') {
        c.watchOk++;
        c.subscription = 'watch_ok';
    } else if (status === 'watch_error') {
        c.watchErrors++;
        c.lastWatchError = str(errorText || 'watch failed', 120);
        if (c.watchOk === 0) c.subscription = 'watch_error';
    } else if (status === 'api_unavailable') {
        c.subscription = 'api_unavailable';
    }
}

function stableValueKey(val) {
    try {
        var s = JSON.stringify(val);
        return s === undefined ? String(val) : s.slice(0, 512);
    } catch (e) {
        return String(val).slice(0, 512);
    }
}

/* gate: {store, reason, minimal} from shouldStoreSignal, or null. */
function noteRawNotification(counters, key, fieldName, val, gate, nowMs) {
    var c = counterFor(counters, key);
    if (!c) return;
    var now = num(nowMs) === null ? Date.now() : nowMs;
    c.rawNotifications++;
    c.lastRawTs = now;
    if (val === null || val === undefined) { c.nullNotifications++; return; }
    if (gate && gate.store) {
        c.storedNotifications++;
        c.lastStoredTs = now;
        var field = str(fieldName, 64);
        var vk = stableValueKey(val);
        if (c._lastValueHashByField[field] !== vk) {
            if (c._lastValueHashByField[field] !== undefined) {
                c.rawValueChanges++;
                c.lastValueChangeTs = now;
            }
            c._lastValueHashByField[field] = vk;
        }
    } else if (gate && gate.reason === 'throttled_minimal') {
        c.throttledMinimal++;
    } else {
        c.droppedLowPower++;
    }
}

function publicCounter(c) {
    return {
        key: c.key,
        iface: c.iface,
        instances: c.instances.slice(),
        fields: c.fields.slice(),
        subscription: c.subscription,
        watchCalls: c.watchCalls,
        watchOk: c.watchOk,
        watchErrors: c.watchErrors,
        lastWatchError: c.lastWatchError,
        rawNotifications: c.rawNotifications,
        nullNotifications: c.nullNotifications,
        storedNotifications: c.storedNotifications,
        droppedLowPower: c.droppedLowPower,
        throttledMinimal: c.throttledMinimal,
        rawValueChanges: c.rawValueChanges,
        lastRawTs: c.lastRawTs,
        lastStoredTs: c.lastStoredTs,
        lastValueChangeTs: c.lastValueChangeTs
    };
}

function snapshotSignalCounters(counters) {
    var out = {};
    if (!counters || !counters.byKey) return out;
    var keys = Object.keys(counters.byKey).sort();
    for (var i = 0; i < keys.length; i++) out[keys[i]] = publicCounter(counters.byKey[keys[i]]);
    return out;
}

var COUNTER_DELTA_FIELDS = ['rawNotifications', 'nullNotifications', 'storedNotifications',
    'droppedLowPower', 'throttledMinimal', 'rawValueChanges', 'watchOk', 'watchErrors'];

function diffSignalCounters(startSnap, endSnap) {
    var start = startSnap && typeof startSnap === 'object' ? startSnap : {};
    var end = endSnap && typeof endSnap === 'object' ? endSnap : {};
    var perInterface = {};
    var totals = { rawNotifications: 0, nullNotifications: 0, storedNotifications: 0,
        droppedLowPower: 0, throttledMinimal: 0, rawValueChanges: 0 };
    var keys = Object.keys(end).sort();
    for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var e = end[k] || {};
        var s = start[k] || {};
        var row = {
            key: e.key || k,
            iface: e.iface || '',
            instances: Array.isArray(e.instances) ? e.instances.slice() : [],
            fields: Array.isArray(e.fields) ? e.fields.slice() : [],
            subscription: e.subscription || 'unknown',
            watchCalls: intOr(e.watchCalls, 0),
            watchOk: intOr(e.watchOk, 0),
            watchErrors: intOr(e.watchErrors, 0),
            lastWatchError: e.lastWatchError || null,
            lastRawTs: e.lastRawTs || null,
            lastStoredTs: e.lastStoredTs || null,
            lastValueChangeTs: e.lastValueChangeTs || null
        };
        for (var fi = 0; fi < COUNTER_DELTA_FIELDS.length; fi++) {
            var f = COUNTER_DELTA_FIELDS[fi];
            row[f] = Math.max(0, intOr(e[f], 0) - intOr(s[f], 0));
            if (totals[f] !== undefined) totals[f] += row[f];
        }
        perInterface[k] = row;
    }
    return { perInterface: perInterface, totals: totals };
}

/* ---------------- capture outcome classification ---------------- */

var LIFECYCLE_EVENT_TYPES = { capture_start: true, capture_stop: true, capture_timeout: true };
var RELEVANT_CHANGE_TYPES = {
    signal_change: true, proc_start: true, proc_exit: true,
    port_open: true, port_close: true, iface_change: true,
    lease_change: true, wifi_change: true, file_change: true
};

function isRelevantCaptureEvent(evt) {
    if (!evt || typeof evt !== 'object') return false;
    if (RELEVANT_CHANGE_TYPES[evt.type]) return true;
    if (evt.type === 'log_append') {
        var d = evt.detail && typeof evt.detail === 'object' ? evt.detail : {};
        return (Array.isArray(d.lines) && d.lines.length > 0) || intOr(d.keywordHits, 0) > 0;
    }
    return false;
}

/* Distinguishes: no events at all vs lifecycle/other events with no
 * relevant change vs a relevant change. Also classifies the signal
 * path: no raw notifications vs raw notifications with no decoded
 * change vs decoded change. countersDelta may be null (not recorded). */
function classifyCaptureOutcome(events, eventCount, countersDelta, decodedChangeEvents) {
    var list = Array.isArray(events) ? events : [];
    var byType = {};
    var lifecycle = 0, relevant = 0, errors = 0, logAppends = 0;
    for (var i = 0; i < list.length; i++) {
        var t = str(list[i] && list[i].type, 32) || 'event';
        byType[t] = (byType[t] || 0) + 1;
        if (LIFECYCLE_EVENT_TYPES[t]) lifecycle++;
        if (t === 'error') errors++;
        if (t === 'log_append') logAppends++;
        if (isRelevantCaptureEvent(list[i])) relevant++;
    }
    var total = Math.max(intOr(eventCount, list.length), list.length);
    var outcome = total === 0 ? 'no_events_recorded'
        : (relevant > 0 ? 'relevant_change_recorded' : 'events_no_relevant_change');
    var decoded = intOr(decodedChangeEvents, byType.signal_change || 0);
    var signalOutcome;
    if (!countersDelta || !countersDelta.totals) signalOutcome = 'not_recorded';
    else if (countersDelta.totals.rawNotifications === 0) signalOutcome = 'no_raw_notifications';
    else if (decoded === 0 && countersDelta.totals.rawValueChanges === 0) signalOutcome = 'raw_notifications_no_decoded_change';
    else signalOutcome = 'decoded_change_recorded';
    return {
        totalEvents: total,
        storedEvents: list.length,
        lifecycleEvents: lifecycle,
        changeEvents: Math.max(0, total - lifecycle),
        relevantChangeEvents: relevant,
        errorEvents: errors,
        logAppendEvents: logAppends,
        decodedChangeEvents: decoded,
        byType: byType,
        zeroTotalEvents: total === 0,
        eventsButNoRelevantChange: total > 0 && relevant === 0,
        outcome: outcome,
        signalOutcome: signalOutcome
    };
}

function controlSignalChecklist(preset, settings) {
    var s = settings && typeof settings === 'object' ? settings : {};
    return {
        purpose: 'Prove the signal path records a known change under the same capture settings before concluding a quiet capture means the target signal never changed.',
        sameSettings: {
            preset: preset || null,
            durationSec: intOr(s.durationSec, 0) || null,
            intervalMs: intOr(s.intervalMs, 0) || null,
            lowPower: typeof s.lowPower === 'boolean' ? s.lowPower : null
        },
        steps: [
            'Parked, same preset/duration/interval/low-power as the capture under test; start capture and note the start time.',
            'Hazard lights ON for about 5 seconds, then OFF; repeat once. Expected control interface: light (de.bmw.body.Light, StatusFunctionsIndicators).',
            'Open and close the driver door once. No door interface is subscribed; expected evidence is comfort-log append and/or vehicleCondition change only.',
            'Driver window down then up once, only if safe and dry. No window interface is subscribed; expected evidence is log/condition change only, not a window signal.',
            'Do not move any seat and do not use seat controls during the control run.',
            'Stop the capture and compare captureDiagnostics.counters.totals.rawNotifications, rawValueChanges, and eventSummary.decodedChangeEvents against the quiet capture.'
        ],
        interpretation: [
            'Control rawNotifications > 0 with decoded change, quiet capture rawNotifications = 0: subscriptions work; target produced no notifications.',
            'Control also rawNotifications = 0: subscription/window problem, not evidence about the target signal.',
            'Raw notifications > 0 but decodedChangeEvents = 0 in both: notifications arrive but stored/decoded values do not change; check gate drops (droppedLowPower/throttledMinimal) and decoding.'
        ]
    };
}

/* ---------------- diagnostics instance ---------------- */

function createDiagnostics(opts) {
    var o = opts && typeof opts === 'object' ? opts : {};
    var bootT0 = num(o.bootT0Ms) === null ? Date.now() : o.bootT0Ms;
    var timeline = [];
    var state = {
        version: str(o.version, 32),
        buildHash: str(o.buildHash, 64),
        restartCount: Math.max(0, intOr(o.restartCount, 0)),
        helperRequiredVersion: str(o.helperRequiredVersion, 32) || null,
        helperVersion: null,
        helperState: 'not_probed',
        poll: {
            lastOkTs: intOr(o.lastPollOkTs, 0) || null,
            lastFailTs: null,
            lastFailReason: null,
            successes: 0,
            failures: 0,
            consecutiveFailures: 0
        },
        lag: { samples: 0, lastMs: null, maxMs: null, lastKind: null },
        memory: { rssBytes: null, heapUsedBytes: null, rssHighWaterBytes: null, heapUsedHighWaterBytes: null },
        spool: null,
        commands: { accepted: 0, rejected: 0, unsigned: 0, signedUnverified: 0, replayRejected: 0, lastRejectReason: null },
        dirtyRegions: [],
        redrawsSkippedUnchanged: 0,
        lazyLoaded: {}
    };

    function mark(name, nowMs) {
        var now = num(nowMs) === null ? Date.now() : nowMs;
        if (timeline.length >= BOOT_TIMELINE_MAX) return;
        timeline.push({ name: str(name, 48), atMs: Math.max(0, Math.round(now - bootT0)), ts: Math.round(now) });
    }
    if (Array.isArray(o.bootMarks)) {
        for (var i = 0; i < o.bootMarks.length; i++) {
            var m = o.bootMarks[i];
            if (m && m.name) mark(m.name, m.ts);
        }
    }

    return {
        mark: mark,
        notePollOk: function (nowMs) {
            state.poll.lastOkTs = Math.round(num(nowMs) === null ? Date.now() : nowMs);
            state.poll.successes++;
            state.poll.consecutiveFailures = 0;
        },
        notePollFail: function (reason, nowMs) {
            state.poll.lastFailTs = Math.round(num(nowMs) === null ? Date.now() : nowMs);
            state.poll.lastFailReason = str(reason || 'offline', 80);
            state.poll.failures++;
            state.poll.consecutiveFailures++;
        },
        noteTimerLag: function (kind, lagMs) {
            var lag = num(lagMs);
            if (lag === null || lag < 0) return;
            lag = Math.round(lag);
            state.lag.samples++;
            state.lag.lastMs = lag;
            state.lag.lastKind = str(kind, 32);
            if (state.lag.maxMs === null || lag > state.lag.maxMs) state.lag.maxMs = lag;
        },
        noteMemory: function (usage) {
            if (!usage || typeof usage !== 'object') return;
            var rss = num(usage.rss);
            var heap = num(usage.heapUsed);
            if (rss !== null) {
                state.memory.rssBytes = Math.round(rss);
                if (state.memory.rssHighWaterBytes === null || rss > state.memory.rssHighWaterBytes) {
                    state.memory.rssHighWaterBytes = Math.round(rss);
                }
            }
            if (heap !== null) {
                state.memory.heapUsedBytes = Math.round(heap);
                if (state.memory.heapUsedHighWaterBytes === null || heap > state.memory.heapUsedHighWaterBytes) {
                    state.memory.heapUsedHighWaterBytes = Math.round(heap);
                }
            }
        },
        setSpool: function (status) {
            if (!status || typeof status !== 'object') { state.spool = null; return; }
            state.spool = {
                mode: str(status.mode, 24) || null,
                count: intOr(status.count, 0),
                bytes: intOr(status.bytes, 0),
                maxReports: intOr(status.maxReports, 0) || null,
                maxBytes: intOr(status.maxBytes, 0) || null,
                dropped: intOr(status.dropped, 0),
                flushing: !!status.flushing,
                lastFlushTs: status.lastFlushTs || null,
                lastError: status.lastError ? str(status.lastError, 80) : null
            };
        },
        setHelper: function (helperState, helperVersion) {
            if (helperState) state.helperState = str(helperState, 32);
            if (helperVersion) state.helperVersion = str(helperVersion, 32);
        },
        noteCommand: function (validation) {
            if (!validation || typeof validation !== 'object') return;
            if (validation.ok) {
                state.commands.accepted++;
                if (validation.unsigned) state.commands.unsigned++;
                if (validation.signed && !validation.sigVerified) state.commands.signedUnverified++;
            } else {
                state.commands.rejected++;
                state.commands.lastRejectReason = str(validation.reason, 48) || null;
                if (validation.reason === 'replay') state.commands.replayRejected++;
            }
        },
        noteDirtyRegions: function (changed, skippedRedraw) {
            state.dirtyRegions = Array.isArray(changed) ? changed.slice(0, 16) : [];
            if (skippedRedraw) state.redrawsSkippedUnchanged++;
        },
        noteLazyLoaded: function (name, nowMs) {
            state.lazyLoaded[str(name, 48)] = Math.max(0, Math.round((num(nowMs) === null ? Date.now() : nowMs) - bootT0));
            mark('lazy:' + str(name, 40), nowMs);
        },
        snapshot: function (nowMs) {
            var now = num(nowMs) === null ? Date.now() : nowMs;
            return {
                version: state.version,
                buildHash: state.buildHash,
                restartCount: state.restartCount,
                uptimeMs: Math.max(0, Math.round(now - bootT0)),
                bootTimeline: timeline.slice(),
                poll: {
                    lastOkTs: state.poll.lastOkTs,
                    lastOkAgeMs: state.poll.lastOkTs ? Math.max(0, Math.round(now - state.poll.lastOkTs)) : null,
                    lastFailTs: state.poll.lastFailTs,
                    lastFailReason: state.poll.lastFailReason,
                    successes: state.poll.successes,
                    failures: state.poll.failures,
                    consecutiveFailures: state.poll.consecutiveFailures
                },
                eventLoopLag: {
                    samples: state.lag.samples,
                    lastMs: state.lag.lastMs,
                    maxMs: state.lag.maxMs,
                    lastKind: state.lag.lastKind
                },
                memory: {
                    rssBytes: state.memory.rssBytes,
                    heapUsedBytes: state.memory.heapUsedBytes,
                    rssHighWaterBytes: state.memory.rssHighWaterBytes,
                    heapUsedHighWaterBytes: state.memory.heapUsedHighWaterBytes
                },
                spool: state.spool,
                helper: {
                    requiredVersion: state.helperRequiredVersion,
                    version: state.helperVersion,
                    state: state.helperState
                },
                commands: {
                    accepted: state.commands.accepted,
                    rejected: state.commands.rejected,
                    unsigned: state.commands.unsigned,
                    signedUnverified: state.commands.signedUnverified,
                    replayRejected: state.commands.replayRejected,
                    lastRejectReason: state.commands.lastRejectReason
                },
                dirtyRegions: state.dirtyRegions.slice(),
                redrawsSkippedUnchanged: state.redrawsSkippedUnchanged,
                lazyLoadedAtMs: Object.assign({}, state.lazyLoaded)
            };
        }
    };
}

/* One compact line for the More view footer. */
function formatDiagnosticsLine(snap) {
    var s = snap && typeof snap === 'object' ? snap : {};
    var poll = s.poll || {};
    var lag = s.eventLoopLag || {};
    var spool = s.spool || {};
    var parts = [];
    parts.push('v' + (s.version || '?') + ' ' + (s.buildHash || ''));
    parts.push('restart #' + intOr(s.restartCount, 0));
    if (poll.lastOkAgeMs !== null && poll.lastOkAgeMs !== undefined) {
        parts.push('poll ok ' + Math.round(poll.lastOkAgeMs / 1000) + 's ago');
    } else if (poll.lastFailReason) {
        parts.push('poll fail: ' + poll.lastFailReason);
    }
    if (lag.maxMs !== null && lag.maxMs !== undefined) parts.push('lag max ' + lag.maxMs + 'ms');
    if (s.spool) parts.push('spool ' + intOr(spool.count, 0) + (spool.dropped ? (' drop ' + spool.dropped) : ''));
    return parts.join(' · ');
}

module.exports = {
    COMMAND_TYPES: COMMAND_TYPES,
    STATS_TIERS_MS: STATS_TIERS_MS,
    REPLAY_CACHE_MAX: REPLAY_CACHE_MAX,
    dueStatsTiers: dueStatsTiers,
    diffDirtyRegions: diffDirtyRegions,
    createReplayCache: createReplayCache,
    validateCommandEnvelope: validateCommandEnvelope,
    createSignalCounters: createSignalCounters,
    noteSubscription: noteSubscription,
    noteRawNotification: noteRawNotification,
    snapshotSignalCounters: snapshotSignalCounters,
    diffSignalCounters: diffSignalCounters,
    isRelevantCaptureEvent: isRelevantCaptureEvent,
    classifyCaptureOutcome: classifyCaptureOutcome,
    controlSignalChecklist: controlSignalChecklist,
    createDiagnostics: createDiagnostics,
    formatDiagnosticsLine: formatDiagnosticsLine
};
