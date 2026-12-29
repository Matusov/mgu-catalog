'use strict';
/* fake-relay-harness.js - shared test fixture (Node 8 syntax, no deps).
 *
 * Extracted state-machine model of the relay v49 lean poll + X7 AI 0.6.10
 * poll client, so timing/priority/expiry behavior can be tested with fake
 * timers instead of a live relay, car, or Wi-Fi. Where production exports a
 * pure helper (computePollIntervalMs, classifyPollError, buildPollPath,
 * applyQueueItems) the harness calls the real one; the queue/poll semantics
 * below mirror relay.py x7_poll()/x7_enqueue() at v49:
 *   - lean poll returns items/next/expired/version/lean/tapback only
 *   - heavy (non-say) commands expire after 600s, says after 86400s
 *   - at most 2 heavy commands per poll; says may jump ahead of heavy work
 *   - cursor (next) advances only through delivered heavy commands, so
 *     queued heavy work is never skipped by a say jumping the queue
 *   - queue cap evicts oldest heavy first, never a say for a scan
 * If relay semantics change, update this fixture and relay/test_x7_security.py
 * together; the Python tests pin the same contract against real relay.py.
 */

var HEAVY_MAX_AGE_SEC = 600;
var SAY_MAX_AGE_SEC = 86400;
var POLL_HEAVY_BATCH = 2;
var QUEUE_CAP = 100;
var RELAY_VERSION = 49;

/* ---------- tiny runner (same shape as existing test files) ---------- */
function createRunner(label) {
    var tests = [];
    var pending = [];
    function test(name, fn) { tests.push({ name: name, fn: fn }); }
    function pendingTest(name, reason) { pending.push({ name: name, reason: reason }); }
    function run() {
        var passed = 0;
        var chain = Promise.resolve();
        tests.forEach(function (t) {
            chain = chain.then(function () {
                return Promise.resolve().then(t.fn).then(function () {
                    passed++;
                    console.log('ok - ' + t.name);
                });
            });
        });
        return chain.then(function () {
            pending.forEach(function (p) {
                console.log('PENDING (integration) - ' + p.name + ' :: ' + p.reason);
            });
            console.log(label + ': ' + passed + '/' + tests.length + ' passed' +
                (pending.length ? ', ' + pending.length + ' pending integration' : ''));
            return { passed: passed, total: tests.length, pending: pending.length };
        }).catch(function (err) {
            console.error('FAIL - ' + (err && err.stack || err));
            console.log(label + ': ' + passed + '/' + tests.length + ' passed before failure');
            process.exitCode = 1;
            return { passed: passed, total: tests.length, pending: pending.length, failed: true };
        });
    }
    return { test: test, pendingTest: pendingTest, run: run };
}

/* ---------- fake clock + timers ---------- */
function FakeClock(startMs) {
    this.nowMs = typeof startMs === 'number' ? startMs : 1700000000000;
    this.timers = [];
    this.nextTimerId = 1;
}
FakeClock.prototype.now = function () { return this.nowMs; };
FakeClock.prototype.nowSec = function () { return Math.floor(this.nowMs / 1000); };
FakeClock.prototype.setTimeout = function (fn, delayMs) {
    var id = this.nextTimerId++;
    this.timers.push({ id: id, at: this.nowMs + Math.max(0, delayMs || 0), fn: fn, cleared: false });
    return id;
};
FakeClock.prototype.clearTimeout = function (id) {
    this.timers.forEach(function (t) { if (t.id === id) t.cleared = true; });
};
FakeClock.prototype.pendingTimers = function () {
    return this.timers.filter(function (t) { return !t.cleared; }).length;
};
/* Advance time, firing due timers in schedule order. Timers scheduled by
 * fired timers inside the window also fire (like a real event loop). */
FakeClock.prototype.advance = function (deltaMs) {
    var target = this.nowMs + deltaMs;
    for (;;) {
        var due = null;
        for (var i = 0; i < this.timers.length; i++) {
            var t = this.timers[i];
            if (t.cleared || t.at > target) continue;
            if (!due || t.at < due.at || (t.at === due.at && t.id < due.id)) due = t;
        }
        if (!due) break;
        due.cleared = true;
        this.nowMs = due.at;
        due.fn();
    }
    this.nowMs = target;
};

/* ---------- fake relay (queue + lean poll) ---------- */
function FakeRelay(clock) {
    this.clock = clock;
    this.items = [];
    this.nextId = 1;
    this.online = true;          /* Wi-Fi / LAN reachability */
    this.leanPollCount = 0;
    this.fullPollCount = 0;
    this.lastPollPath = null;
}
FakeRelay.prototype.enqueue = function (cmd) {
    var item = {
        id: this.nextId++,
        ts: typeof cmd.ts === 'number' ? cmd.ts : this.clock.nowSec(),
        type: cmd.type || 'say',
        role: cmd.role || (cmd.type === 'say' ? 'x7' : 'sys'),
        text: cmd.text || ''
    };
    if (cmd.op) item.op = cmd.op;
    if (cmd.params) item.params = cmd.params;
    if (cmd.profile) item.profile = cmd.profile;
    this.items.push(item);
    while (this.items.length > QUEUE_CAP) {
        var idx = 0;
        for (var i = 0; i < this.items.length; i++) {
            if (this.items[i].type !== 'say') { idx = i; break; }
        }
        this.items.splice(idx, 1);
    }
    return item;
};
FakeRelay.prototype.poll = function (sinceId, lean) {
    if (!this.online) {
        var err = new Error('connect ECONNREFUSED');
        err.code = 'ECONNREFUSED';
        throw err;
    }
    if (lean) this.leanPollCount++; else this.fullPollCount++;
    var now = this.clock.nowSec();
    var before = this.items.length;
    this.items = this.items.filter(function (it) {
        var maxAge = it.type === 'say' ? SAY_MAX_AGE_SEC : HEAVY_MAX_AGE_SEC;
        return now - it.ts <= maxAge;
    });
    var expired = before - this.items.length;
    var since = Math.max(0, sinceId || 0);
    var pendingItems = this.items.filter(function (it) { return it.id > since; });
    var says = pendingItems.filter(function (it) { return it.type === 'say'; });
    var heavy = pendingItems.filter(function (it) { return it.type !== 'say'; });
    var batchHeavy = heavy.slice(0, POLL_HEAVY_BATCH);
    var items = says.concat(batchHeavy).sort(function (a, b) { return a.id - b.id; });
    var headId = this.nextId - 1;
    var nxt = batchHeavy.length && heavy.length > batchHeavy.length
        ? batchHeavy[batchHeavy.length - 1].id
        : Math.max(since, headId);
    if (lean) {
        return { items: items, next: nxt, expired: expired, version: RELAY_VERSION, lean: true,
                 tapback: { healthy: false, enabled: false, installed: false, helper: false,
                            verified: false, cli_version: null, reason: 'disabled',
                            kinds: ['heart', 'like', 'dislike', 'laugh', 'emphasize', 'question'] } };
    }
    return { items: items, next: nxt, expired: expired, version: RELAY_VERSION,
             briefing: {}, dashboard: {}, tapback: { healthy: false } };
};

/* ---------- poll client model (real helpers where exported) ---------- */
/* Mirrors main.js pollOnce/schedulePoll: single-flight, failures drive
 * computePollIntervalMs backoff, success resets failures, hidden page uses
 * the background interval, wake polls immediately. */
function PollClient(opts) {
    var o = opts || {};
    this.x7 = o.x7 || {};
    this.relay = o.relay;
    this.clock = o.clock;
    this.lowPower = o.lowPower !== false;
    this.pageVisible = o.pageVisible !== false;
    this.failures = 0;
    this.busy = false;
    this.timerId = null;
    this.lastId = 0;
    this.lines = [];
    this.pollAttempts = 0;
    this.pollSuccesses = 0;
    this.lastErrorKind = null;
    this.lastIntervalMs = null;
    this.sleeping = false;
}
PollClient.prototype.intervalMs = function () {
    if (typeof this.x7.computePollIntervalMs === 'function') {
        return this.x7.computePollIntervalMs({
            lowPower: this.lowPower, pageVisible: this.pageVisible, failures: this.failures
        });
    }
    var base = this.lowPower ? (this.pageVisible ? 15000 : 60000) : 3000;
    if (!this.failures) return base;
    return Math.min(120000, base * Math.pow(2, Math.min(this.failures, 6)));
};
PollClient.prototype.pollPath = function () {
    if (typeof this.x7.buildPollPath === 'function') {
        return this.x7.buildPollPath({ since: this.lastId, version: this.x7.APP_VERSION });
    }
    return '/x7poll?since=' + this.lastId + '&lean=1&include=lines&briefing=0&dashboard=0&map=0';
};
PollClient.prototype.pollOnce = function () {
    if (this.busy || this.sleeping) return false;
    this.busy = true;
    this.pollAttempts++;
    try {
        this.relay.lastPollPath = this.pollPath();
        var got = this.relay.poll(this.lastId, true);
        var allowSayAhead = typeof got.next === 'number' &&
            got.items.some(function (it) { return got.next < it.id; });
        if (typeof this.x7.applyQueueItems === 'function') {
            var applied = this.x7.applyQueueItems(
                { lastId: this.lastId, lines: this.lines }, got.items,
                this.x7.MAX_LINES || 200, this.clock.nowSec(), allowSayAhead);
            this.lines = applied.state.lines;
            this.lastId = (typeof got.next === 'number' && got.next >= this.lastId)
                ? got.next : applied.state.lastId;
            this.lastApplied = applied;
        } else {
            this.lastId = got.next;
        }
        this.failures = 0;
        this.lastErrorKind = null;
        this.pollSuccesses++;
        this.lastPayload = got;
    } catch (err) {
        this.failures++;
        this.lastErrorKind = typeof this.x7.classifyPollError === 'function'
            ? this.x7.classifyPollError(err).kind : 'offline';
    } finally {
        this.busy = false;
    }
    this.schedule();
    return true;
};
PollClient.prototype.schedule = function () {
    var self = this;
    if (this.timerId !== null) this.clock.clearTimeout(this.timerId);
    this.lastIntervalMs = this.intervalMs();
    this.timerId = this.clock.setTimeout(function () {
        self.timerId = null;
        self.pollOnce();
    }, this.lastIntervalMs);
};
PollClient.prototype.start = function () { this.pollOnce(); };
/* Vehicle sleep: timers stop being serviced; no polls fire while asleep. */
PollClient.prototype.sleep = function () {
    this.sleeping = true;
    if (this.timerId !== null) { this.clock.clearTimeout(this.timerId); this.timerId = null; }
};
/* Wake: exactly one immediate poll, then normal scheduling resumes. */
PollClient.prototype.wake = function () {
    this.sleeping = false;
    this.pollOnce();
};
PollClient.prototype.setVisible = function (visible) {
    this.pageVisible = !!visible;
    if (!this.sleeping) this.schedule();
};

function jsonBytes(obj) { return Buffer.byteLength(JSON.stringify(obj), 'utf8'); }

module.exports = {
    HEAVY_MAX_AGE_SEC: HEAVY_MAX_AGE_SEC,
    SAY_MAX_AGE_SEC: SAY_MAX_AGE_SEC,
    POLL_HEAVY_BATCH: POLL_HEAVY_BATCH,
    QUEUE_CAP: QUEUE_CAP,
    RELAY_VERSION: RELAY_VERSION,
    createRunner: createRunner,
    FakeClock: FakeClock,
    FakeRelay: FakeRelay,
    PollClient: PollClient,
    jsonBytes: jsonBytes
};
