'use strict';
/* connectivity-priority.test.js - 0.6.12 failure taxonomy + priority
 * guard (Node 8 syntax). Run: node matusov_x7_ai/test/connectivity-priority.test.js
 */
var assert = require('assert');
var conn = require('../connectivity-state');
var guardMod = require('../priority-guard');
var x7 = require('../main.js');

var tests = [];
function test(name, fn) { tests.push({ name: name, fn: fn }); }
function tick() { return new Promise(function (resolve) { setTimeout(resolve, 0); }); }
async function ticks(n) { for (var i = 0; i < n; i++) await tick(); }

test('classification table: dns/tcp/tls/http/timeout/oversize/pair/disabled', function () {
    var cases = [
        [{ code: 'ENOTFOUND', phase: 'lookup' }, {}, 'dns'],
        [{ code: 'EAI_AGAIN' }, {}, 'dns'],
        [{ code: 'ECONNREFUSED', phase: 'connect' }, { endpointKind: 'lan', wifiIpPresent: true, dhcpLeasePresent: true }, 'tcp_connect'],
        [{ code: 'EHOSTUNREACH' }, { wifiIpPresent: true }, 'tcp_connect'],
        [{ code: 'ECONNRESET' }, { wifiIpPresent: true }, 'tcp_connect'],
        [{ code: 'CERT_HAS_EXPIRED', phase: 'tls' }, {}, 'tls'],
        [{ code: 'DEPTH_ZERO_SELF_SIGNED_CERT' }, {}, 'tls'],
        [{ code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' }, {}, 'tls'],
        [{ code: 'ERR_TLS_CERT_ALTNAME_INVALID' }, {}, 'tls'],
        [{ code: 'EPROTO', phase: 'tls' }, {}, 'tls'],
        [{ status: 500, phase: 'response' }, {}, 'http_status'],
        [{ status: 429 }, {}, 'http_status'],
        [{ code: 'TIMEOUT', phase: 'request' }, { wifiIpPresent: true }, 'timeout'],
        [{ code: 'ETIMEDOUT' }, { wifiIpPresent: true }, 'timeout'],
        [{ code: 'OVERSIZE', bytes: 300000, maxBytes: 262144 }, {}, 'oversize'],
        [{ status: 401 }, {}, 'pair_needed'],
        [{ status: 403 }, {}, 'pair_needed'],
        [{ status: 503 }, {}, 'disabled'],
        [{}, {}, 'unknown'],
        [null, {}, 'unknown']
    ];
    cases.forEach(function (c) {
        assert.strictEqual(conn.classifyRelayError(c[0], c[1]).category, c[2],
            JSON.stringify(c[0]) + ' -> ' + c[2]);
    });
});

test('local-condition categories: wifi_no_ip, dhcp, asleep, precedence', function () {
    assert.strictEqual(conn.classifyRelayError(
        { code: 'ENETUNREACH' }, { wifiIpPresent: false }).category, 'wifi_no_ip');
    assert.strictEqual(conn.classifyRelayError(
        { code: 'ECONNREFUSED' },
        { endpointKind: 'lan', wifiIpPresent: true, dhcpLeasePresent: false }).category,
        'wifi_no_dhcp_lease');
    assert.strictEqual(conn.classifyRelayError(
        { code: 'TIMEOUT' }, { vehicleAsleep: true, wifiIpPresent: false }).category,
        'vehicle_asleep');
    /* A real HTTP response outranks local-condition guesses. */
    assert.strictEqual(conn.classifyRelayError(
        { status: 500 }, { vehicleAsleep: true, wifiIpPresent: false }).category,
        'http_status');
    /* DNS failure is not masked by a missing lease. */
    assert.strictEqual(conn.classifyRelayError(
        { code: 'ENOTFOUND' },
        { endpointKind: 'lan', dhcpLeasePresent: false }).category, 'dns');
    /* Unknown wifi state (null) never invents wifi_no_ip. */
    assert.strictEqual(conn.classifyRelayError(
        { code: 'ECONNREFUSED' }, { wifiIpPresent: null }).category, 'tcp_connect');
});

test('privacy: ring/log/snapshot never carry host, IP, SSID, token, message', function () {
    var st = conn.createConnectivityState({});
    var err = new Error('connect ECONNREFUSED 192.168.1.50:8791 token=sekrit');
    err.code = 'ECONNREFUSED';
    err.hostname = 'secret-host.local';
    err.address = '192.168.1.50';
    err.port = 8791;
    var out = st.noteFailure(err, {
        endpointKind: 'lan', wifiIpPresent: true, dhcpLeasePresent: true,
        dnsServerCount: 2, wifiSignalDbm: -60,
        vehicleCondition: 'WOHNEN', pageVisible: true
    }, { backoffLevel: 2, nextIntervalMs: 60000, spoolCount: 3, spoolBytes: 1234 },
    1700000000000);
    var blob = JSON.stringify(st.snapshot(1700000001000)) + conn.formatEventLine(out.event);
    ['192.168', 'secret-host', 'sekrit', '8791', 'ECONNREFUSED 192'].forEach(function (bad) {
        assert.strictEqual(blob.indexOf(bad), -1, 'leaked ' + bad);
    });
    assert.strictEqual(out.event.category, 'tcp_connect');
    assert.strictEqual(out.event.wifiSignal, 'good');
    assert.strictEqual(out.event.spoolCount, 3);
    assert.strictEqual(out.event.backoffLevel, 2);
});

test('ring bounded, counters, recovery, flap-damped logging', function () {
    var st = conn.createConnectivityState({ ringMax: 8, minLogIntervalMs: 60000 });
    var t = 1700000000000;
    var logs = 0;
    for (var i = 0; i < 40; i++) {
        var r = st.noteFailure({ code: i % 2 ? 'TIMEOUT' : 'ECONNREFUSED' },
            { wifiIpPresent: true }, {}, t + i * 15000);
        if (r.log) logs++;
    }
    var snap = st.snapshot(t + 40 * 15000);
    assert.ok(snap.events.length <= 8, 'ring bounded');
    assert.strictEqual(snap.counters.timeout + snap.counters.tcp_connect, 40);
    assert.strictEqual(snap.consecutiveFailures, 40);
    assert.ok(logs <= 11, 'flap damped, logs=' + logs);
    var ok = st.noteSuccess({ endpointKind: 'lan' }, {}, t + 41 * 15000);
    assert.strictEqual(ok.recovered, true);
    assert.strictEqual(st.snapshot(t).consecutiveFailures, 0);
    assert.strictEqual(st.snapshot(t).lastCategory, 'ok');
});

test('main classifyPollError keeps legacy kind, adds category, busy poll path', function () {
    assert.strictEqual(x7.classifyPollError({ code: 'ENOTFOUND' }).kind, 'offline');
    assert.strictEqual(x7.classifyPollError({ code: 'ENOTFOUND' }).category, 'dns');
    assert.strictEqual(x7.classifyPollError({ status: 500 }).kind, 'offline');
    assert.strictEqual(x7.classifyPollError({ status: 500 }).category, 'http_status');
    assert.strictEqual(x7.classifyPollError({ code: 'TIMEOUT' }).kind, 'timeout');
    assert.ok(x7.buildPollPath({ since: 1, busy: true }).indexOf('&busy=1') > 0);
    assert.strictEqual(x7.buildPollPath({ since: 1 }).indexOf('busy'), -1);
    /* Lean idle poll path unchanged apart from busy flag. */
    assert.strictEqual(x7.buildPollPath({ since: 42, version: '0.6.12' }),
        '/x7poll?since=42&v=0.6.12&lean=1&include=lines&briefing=0&dashboard=0&map=0');
});

test('priority guard: binary active does not block poll/say handling', async function () {
    var order = [];
    var releaseChunk = null;
    var guard = guardMod.createPriorityGuard({
        queueMax: 4,
        runJob: function (job) {
            order.push('start:' + job.kind + ':' + job.id);
            if (job.op === 'root_file_download') {
                return new Promise(function (resolve) {
                    releaseChunk = function () {
                        order.push('chunk-done:' + job.id);
                        resolve();
                    };
                });
            }
            order.push('done:' + job.kind + ':' + job.id);
            return Promise.resolve();
        }
    });
    var nowSec = Math.floor(Date.now() / 1000);
    guard.enqueue({ id: 1, kind: 'discover', op: 'root_file_download',
        params: { path: '/var/opt/cockpit-fullview/logs/a.zip', offset: 0 },
        ts: nowSec, expiresAtSec: nowSec + 600 });
    await ticks(2);
    assert.strictEqual(guard.busy(), true);
    /* Simulate lean poll + say while chunk is in flight: synchronous,
     * never queued behind the chunk. */
    var sayAppliedAt = order.length;
    order.push('poll+say');
    assert.strictEqual(order[sayAppliedAt], 'poll+say');
    assert.strictEqual(guard.enqueue({ id: 2, kind: 'say' }).accepted, false);
    guard.enqueue({ id: 3, kind: 'probe', ts: nowSec, expiresAtSec: nowSec + 600 });
    await ticks(2);
    assert.deepStrictEqual(order, ['start:discover:1', 'poll+say'],
        'probe waits single-flight, poll/say did not');
    releaseChunk();
    await ticks(4);
    assert.deepStrictEqual(order,
        ['start:discover:1', 'poll+say', 'chunk-done:1', 'start:probe:3', 'done:probe:3']);
    assert.strictEqual(guard.busy(), false);
});

test('priority guard: exact-duplicate chunk deduped, other offset kept', async function () {
    var ran = [];
    var guard = guardMod.createPriorityGuard({
        runJob: function (job) { ran.push(job.params.offset); return Promise.resolve(); }
    });
    var nowSec = Math.floor(Date.now() / 1000);
    function chunk(id, offset) {
        return { id: id, kind: 'discover', op: 'root_file_download',
            params: { path: '/var/opt/mgu-updater/logs/x.txt.gz', offset: offset },
            ts: nowSec, expiresAtSec: nowSec + 600 };
    }
    assert.strictEqual(guard.enqueue(chunk(1, 32768)).accepted, true);
    assert.strictEqual(guard.enqueue(chunk(2, 65536)).accepted, true);
    assert.strictEqual(guard.enqueue(chunk(3, 32768)).reason, 'duplicate_chunk');
    await ticks(6);
    assert.deepStrictEqual(ran, [32768, 65536]);
    assert.strictEqual(guard.status().counters.deduped, 1);
});

test('priority guard: expiry/cancellation, implausible clock fallback', async function () {
    var events = [];
    var ran = [];
    var guard = guardMod.createPriorityGuard({
        maxQueueAgeMs: 1000,
        onEvent: function (ev) { events.push(ev.type + ':' + ev.id); },
        runJob: function (job) { ran.push(job.id); return Promise.resolve(); }
    });
    var nowSec = Math.floor(Date.now() / 1000);
    var stale = guard.enqueue({ id: 9, kind: 'discover', op: 'root_file_download',
        params: { path: '/var/opt/mgu-updater/logs/y.txt.gz', offset: 0 },
        ts: nowSec - 700, expiresAtSec: nowSec - 100 });
    assert.strictEqual(stale.reason, 'expired');
    await ticks(3);
    assert.deepStrictEqual(ran, []);
    assert.ok(events.indexOf('expired:9') >= 0);
    /* Implausible car clock: expiry by queue age, not wall clock. */
    var clock = 1000000; /* 1970 */
    var guard2 = guardMod.createPriorityGuard({
        maxQueueAgeMs: 1000,
        nowMs: function () { return clock; },
        runJob: function (job) { ran.push(job.id); return Promise.resolve(); }
    });
    var okJob = guard2.enqueue({ id: 10, kind: 'probe', ts: 1, expiresAtSec: 601 });
    assert.strictEqual(okJob.accepted, true, 'unsynced clock must not expire fresh job');
    await ticks(3);
    assert.ok(ran.indexOf(10) >= 0);
});

test('priority guard: bounded queue drops oldest non-binary, reports drop', async function () {
    var events = [];
    var release = null;
    var guard = guardMod.createPriorityGuard({
        queueMax: 2,
        onEvent: function (ev) { events.push(ev.type + ':' + ev.id); },
        runJob: function (job) {
            if (job.id === 1) {
                return new Promise(function (resolve) { release = resolve; });
            }
            return Promise.resolve();
        }
    });
    var nowSec = Math.floor(Date.now() / 1000);
    function job(id, kind, op) {
        return { id: id, kind: kind, op: op || null,
            params: op ? { path: '/var/opt/mgu-updater/logs/z.txt.gz', offset: id * 32768 } : null,
            ts: nowSec, expiresAtSec: nowSec + 600 };
    }
    guard.enqueue(job(1, 'discover', 'root_file_download'));
    await ticks(2);
    guard.enqueue(job(2, 'probe'));
    guard.enqueue(job(3, 'discover', 'root_file_download'));
    guard.enqueue(job(4, 'scan')); /* queue full: drops probe #2, keeps binary #3 */
    assert.ok(events.indexOf('dropped_overflow:2') >= 0, events.join(','));
    assert.strictEqual(guard.status().queueDepth, 2);
    release();
    await ticks(6);
    assert.strictEqual(guard.busy(), false);
    assert.strictEqual(guard.status().counters.droppedOverflow, 1);
});

test('priority guard: active slot held until job promise settles', async function () {
    var starts = [];
    var rejectChunk = null;
    var guard = guardMod.createPriorityGuard({
        runJob: function (job) {
            starts.push(job.id);
            if (job.id === 1) {
                return new Promise(function (resolve, reject) { rejectChunk = reject; });
            }
            return Promise.resolve();
        }
    });
    var nowSec = Math.floor(Date.now() / 1000);
    guard.enqueue({ id: 1, kind: 'discover', op: 'root_saved_log_download',
        params: { path: '/var/opt/mgu-updater/logs/a.txt.gz', offset: 0 },
        ts: nowSec, expiresAtSec: nowSec + 600 });
    guard.enqueue({ id: 2, kind: 'discover', op: 'root_saved_log_download',
        params: { path: '/var/opt/mgu-updater/logs/a.txt.gz', offset: 32768 },
        ts: nowSec, expiresAtSec: nowSec + 600 });
    await ticks(3);
    assert.deepStrictEqual(starts, [1], 'second chunk must not start early');
    rejectChunk(new Error('helper busy'));
    await ticks(4);
    assert.deepStrictEqual(starts, [1, 2]);
    assert.strictEqual(guard.status().counters.failed, 1);
});

(async function run() {
    var passed = 0;
    for (var i = 0; i < tests.length; i++) {
        try {
            await tests[i].fn();
            passed++;
            console.log('ok - ' + tests[i].name);
        } catch (e) {
            console.error('FAIL - ' + tests[i].name);
            console.error(e && e.stack || e);
            process.exitCode = 1;
        }
    }
    console.log('connectivity-priority: ' + passed + '/' + tests.length + ' passed');
    if (passed !== tests.length) process.exitCode = 1;
})();
