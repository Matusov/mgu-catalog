'use strict';
/* fake-relay-poll.test.js - lean poll / backoff / Wi-Fi loss / sleep-wake /
 * expiry / priority tests via fake-relay-harness (Node 8 syntax).
 * Run: node matusov_x7_ai/test/fake-relay-poll.test.js
 */
var assert = require('assert');
var harness = require('./fake-relay-harness');
var x7 = require('../main.js');

var runner = harness.createRunner('fake-relay-poll');
var test = runner.test;

function rig(opts) {
    var o = opts || {};
    var clock = new harness.FakeClock();
    var relay = new harness.FakeRelay(clock);
    var client = new harness.PollClient({
        x7: x7, relay: relay, clock: clock,
        lowPower: o.lowPower, pageVisible: o.pageVisible
    });
    return { clock: clock, relay: relay, client: client };
}

test('lean poll path requests lines only, no briefing/dashboard/map', function () {
    var r = rig();
    r.client.start();
    assert.ok(r.relay.lastPollPath.indexOf('/x7poll?') === 0, r.relay.lastPollPath);
    assert.ok(r.relay.lastPollPath.indexOf('lean=1') >= 0);
    assert.ok(r.relay.lastPollPath.indexOf('briefing=0') >= 0);
    assert.ok(r.relay.lastPollPath.indexOf('dashboard=0') >= 0);
    assert.ok(r.relay.lastPollPath.indexOf('map=0') >= 0);
    assert.strictEqual(r.relay.leanPollCount, 1);
    assert.strictEqual(r.relay.fullPollCount, 0);
    assert.strictEqual(r.client.lastPayload.briefing, undefined);
    assert.strictEqual(r.client.lastPayload.dashboard, undefined);
    assert.strictEqual(r.client.lastPayload.lean, true);
    assert.strictEqual(r.client.lastPayload.version, 49);
});

test('idle lean poll payload fits 1 KB budget', function () {
    var r = rig();
    r.client.start();
    var bytes = harness.jsonBytes(r.client.lastPayload);
    assert.ok(bytes <= 1024, 'idle lean payload ' + bytes + 'B exceeds 1KB');
    /* One short terminal line must still fit: this is the steady state. */
    r.relay.enqueue({ type: 'say', text: 'build ok' });
    r.clock.advance(15000);
    var bytes2 = harness.jsonBytes(r.client.lastPayload);
    assert.ok(bytes2 <= 1024, 'one-line lean payload ' + bytes2 + 'B exceeds 1KB');
});

test('foreground low-power cadence is 15s, background 60s, non-LP 3s', function () {
    var fg = rig();
    fg.client.start();
    fg.clock.advance(14999);
    assert.strictEqual(fg.client.pollAttempts, 1, 'no early foreground poll');
    fg.clock.advance(1);
    assert.strictEqual(fg.client.pollAttempts, 2);
    fg.clock.advance(45000);
    assert.strictEqual(fg.client.pollAttempts, 5);

    var bg = rig({ pageVisible: false });
    bg.client.start();
    bg.clock.advance(59999);
    assert.strictEqual(bg.client.pollAttempts, 1, 'background must not poll at fg cadence');
    bg.clock.advance(1);
    assert.strictEqual(bg.client.pollAttempts, 2);

    var fast = rig({ lowPower: false });
    fast.client.start();
    fast.clock.advance(9000);
    assert.strictEqual(fast.client.pollAttempts, 4);
});

test('Wi-Fi loss backs off exponentially to 120s cap and recovers clean', function () {
    var r = rig();
    r.client.start();
    assert.strictEqual(r.client.failures, 0);
    r.relay.online = false;
    /* failures 1..: 30s, 60s, 120s, then capped at 120s (fg base 15s) */
    var expected = [30000, 60000, 120000, 120000, 120000];
    var wait = 15000;
    expected.forEach(function (wantInterval, i) {
        r.clock.advance(wait);
        assert.strictEqual(r.client.failures, i + 1);
        assert.strictEqual(r.client.lastErrorKind, 'offline');
        assert.strictEqual(r.client.lastIntervalMs, wantInterval,
            'backoff step ' + (i + 1));
        wait = wantInterval;
    });
    /* No busy-loop while offline: attempts stay bounded over 10 minutes. */
    var attemptsBefore = r.client.pollAttempts;
    r.clock.advance(600000);
    assert.ok(r.client.pollAttempts - attemptsBefore <= 6,
        'offline polling must stay near-idle, got ' + (r.client.pollAttempts - attemptsBefore));
    /* Wi-Fi returns: next scheduled poll succeeds and cadence resets. */
    r.relay.online = true;
    r.clock.advance(120000);
    assert.strictEqual(r.client.failures, 0);
    assert.strictEqual(r.client.lastErrorKind, null);
    assert.strictEqual(r.client.lastIntervalMs, 15000);
});

test('background backoff also caps at 120s (never faster than fg base)', function () {
    var r = rig({ pageVisible: false });
    r.relay.online = false;
    r.client.start();
    assert.strictEqual(r.client.lastIntervalMs, 120000, 'bg 60s x2 hits cap immediately');
    r.clock.advance(120000);
    assert.strictEqual(r.client.lastIntervalMs, 120000);
});

test('sleep stops all polling; wake polls exactly once immediately', function () {
    var r = rig();
    r.client.start();
    r.clock.advance(30000);
    assert.strictEqual(r.client.pollAttempts, 3);
    r.client.sleep();
    r.relay.enqueue({ type: 'say', text: 'while asleep' });
    r.clock.advance(3600000); /* 1h asleep */
    assert.strictEqual(r.client.pollAttempts, 3, 'no polls while vehicle asleep');
    assert.strictEqual(r.clock.pendingTimers(), 0, 'no live timers while asleep');
    r.client.wake();
    assert.strictEqual(r.client.pollAttempts, 4, 'wake polls immediately, once');
    assert.ok(r.client.lines.some(function (ln) { return ln.text === 'while asleep'; }),
        'queued say delivered on wake');
    r.clock.advance(15000);
    assert.strictEqual(r.client.pollAttempts, 5, 'normal cadence resumes after wake');
});

test('visibility flip reschedules without duplicate timers', function () {
    var r = rig();
    r.client.start();
    assert.strictEqual(r.clock.pendingTimers(), 1);
    r.client.setVisible(false);
    assert.strictEqual(r.clock.pendingTimers(), 1, 'exactly one poll timer');
    assert.strictEqual(r.client.lastIntervalMs, 60000);
    r.client.setVisible(true);
    assert.strictEqual(r.clock.pendingTimers(), 1);
    assert.strictEqual(r.client.lastIntervalMs, 15000);
    r.clock.advance(15000);
    assert.strictEqual(r.client.pollAttempts, 2);
});

test('priority: says jump ahead, heavy batch capped at 2, cursor never skips heavy', function () {
    var r = rig();
    var heavyIds = [];
    for (var i = 0; i < 5; i++) {
        heavyIds.push(r.relay.enqueue({ type: 'discover', op: 'root_scan', params: {} }).id);
    }
    var say = r.relay.enqueue({ type: 'say', text: 'urgent line' });
    r.client.start();
    var first = r.client.lastPayload;
    var firstIds = first.items.map(function (it) { return it.id; });
    assert.ok(firstIds.indexOf(say.id) >= 0, 'say delivered in first poll despite heavy backlog');
    assert.strictEqual(first.items.filter(function (it) { return it.type !== 'say'; }).length, 2,
        'heavy batch cap');
    assert.ok(first.next < say.id, 'cursor must not jump past undelivered heavy work');
    /* Drain: every heavy command eventually delivered exactly once. */
    var deliveredHeavy = {};
    first.items.forEach(function (it) { if (it.type !== 'say') deliveredHeavy[it.id] = true; });
    for (var step = 0; step < 6; step++) {
        r.clock.advance(15000);
        r.client.lastPayload.items.forEach(function (it) {
            if (it.type !== 'say') {
                assert.ok(!deliveredHeavy[it.id], 'heavy ' + it.id + ' delivered twice');
                deliveredHeavy[it.id] = true;
            }
        });
    }
    heavyIds.forEach(function (id) { assert.ok(deliveredHeavy[id], 'heavy ' + id + ' never delivered'); });
    var sayLines = r.client.lines.filter(function (ln) { return ln.text === 'urgent line'; });
    assert.strictEqual(sayLines.length, 1, 'say-ahead line deduped across re-polls');
});

test('expiry: heavy dies at 600s, say survives to 86400s, both reported', function () {
    var r = rig();
    var now = r.clock.nowSec();
    r.relay.enqueue({ type: 'discover', op: 'root_scan', params: {}, ts: now - 601 });
    r.relay.enqueue({ type: 'discover', op: 'root_probe', params: {}, ts: now - 599 });
    r.relay.enqueue({ type: 'say', text: 'old but valid', ts: now - 3600 });
    r.relay.enqueue({ type: 'say', text: 'ancient', ts: now - 86401 });
    r.client.start();
    assert.strictEqual(r.client.lastPayload.expired, 2, 'one heavy + one say expired');
    var texts = r.client.lastPayload.items.map(function (it) { return it.text; });
    assert.ok(texts.indexOf('old but valid') >= 0);
    assert.strictEqual(texts.indexOf('ancient'), -1);
    var ops = r.client.lastPayload.items.map(function (it) { return it.op; });
    assert.ok(ops.indexOf('root_probe') >= 0, 'fresh heavy kept');
    assert.strictEqual(ops.indexOf('root_scan'), -1, 'stale heavy dropped, never executed late');
});

test('client-side expiry: stale heavy skipped with note, stale say dropped', function () {
    if (typeof x7.applyQueueItems !== 'function') return;
    var now = 1700000000;
    var applied = x7.applyQueueItems({ lastId: 0, lines: [] }, [
        { id: 1, type: 'discover', op: 'root_scan', params: {}, ts: now - 601 },
        { id: 2, type: 'say', text: 'too old', ts: now - 86401 },
        { id: 3, type: 'say', text: 'fresh', ts: now - 10 }
    ], 200, now, false);
    assert.strictEqual(applied.discovers.length, 0, 'stale discover must not run');
    var texts = applied.state.lines.map(function (ln) { return ln.text; });
    assert.ok(texts.some(function (t) { return t.indexOf('skipped (stale') >= 0; }));
    assert.strictEqual(texts.indexOf('too old'), -1);
    assert.ok(texts.indexOf('fresh') >= 0);
});

test('queue cap evicts oldest heavy before any say', function () {
    var r = rig();
    var say = r.relay.enqueue({ type: 'say', text: 'keep me' });
    for (var i = 0; i < harness.QUEUE_CAP + 20; i++) {
        r.relay.enqueue({ type: 'scan', profile: 'basic' });
    }
    assert.strictEqual(r.relay.items.length, harness.QUEUE_CAP);
    assert.ok(r.relay.items.some(function (it) { return it.id === say.id; }),
        'say must survive heavy flood eviction');
});

test('poll error classification: timeout/oversize/pair/disabled/offline', function () {
    if (typeof x7.classifyPollError !== 'function') return;
    assert.strictEqual(x7.classifyPollError({ code: 'TIMEOUT' }).kind, 'timeout');
    assert.strictEqual(x7.classifyPollError(new Error('request timeout')).kind, 'timeout');
    assert.strictEqual(x7.classifyPollError({ code: 'OVERSIZE', bytes: 300000, maxBytes: 262144 }).kind, 'oversize');
    assert.strictEqual(x7.classifyPollError({ status: 401 }).kind, 'pair_needed');
    assert.strictEqual(x7.classifyPollError({ status: 403 }).kind, 'pair_needed');
    assert.strictEqual(x7.classifyPollError({ status: 503 }).kind, 'disabled');
    assert.strictEqual(x7.classifyPollError({ status: 500 }).kind, 'offline');
    assert.strictEqual(x7.classifyPollError(null).kind, 'offline');
});

test('single-flight: re-entrant poll while busy is a no-op', function () {
    var r = rig();
    r.client.busy = true;
    assert.strictEqual(r.client.pollOnce(), false);
    assert.strictEqual(r.client.pollAttempts, 0);
    r.client.busy = false;
    assert.strictEqual(r.client.pollOnce(), true);
    assert.strictEqual(r.client.pollAttempts, 1);
});

test('backoff helper is monotonic and bounded for absurd failure counts', function () {
    if (typeof x7.computePollIntervalMs !== 'function') return;
    var prev = 0;
    [0, 1, 2, 3, 4, 5, 10, 100, 100000].forEach(function (failures) {
        var ms = x7.computePollIntervalMs({ lowPower: true, pageVisible: true, failures: failures });
        assert.ok(ms >= prev, 'monotonic at failures=' + failures);
        assert.ok(ms <= 120000, 'capped at failures=' + failures);
        assert.ok(ms >= 15000, 'never faster than base at failures=' + failures);
        prev = ms;
    });
    assert.strictEqual(x7.computePollIntervalMs({ failures: -3 }), 15000);
    assert.strictEqual(x7.computePollIntervalMs({ failures: NaN }), 15000);
    assert.strictEqual(x7.computePollIntervalMs(null), 15000);
});

runner.run();
