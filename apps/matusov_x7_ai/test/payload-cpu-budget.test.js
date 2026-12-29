'use strict';
/* payload-cpu-budget.test.js (Node 8 syntax, no deps).
 * Run: node matusov_x7_ai/test/payload-cpu-budget.test.js
 *
 * Budgets under test (X7 AI 0.6.10 lean terminal / relay v49):
 *   - idle lean poll payload <= 1 KB, no briefing/dashboard/map keys
 *   - poll attempts/hour: fg low-power 240, bg 60, offline-backoff <= 40
 *   - stats sampling: fast ticks read only /proc/stat + /proc/meminfo;
 *     slow data (net/dev, wireless, thermal, proc scan, top processes)
 *     at most once per STATS_SLOW_CACHE_MS; zero ticks when hidden or on
 *     non-stats views (near-idle on Messages/More/Settings)
 *   - CPU% math: exact, clamped, counter-reset safe
 *   - root helper request/response byte caps hold under adversarial size
 */
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var harness = require('./fake-relay-harness');
var x7 = require('../main.js');

var runner = harness.createRunner('payload-cpu-budget');
var test = runner.test;

function loadHelper() {
    var candidates = [
        path.join(__dirname, '..', '..', 'matusov-x7-ai-root', 'root-helper.js'),
        path.join(__dirname, '..', '..', '..', 'apps', 'matusov-x7-ai-root', 'root-helper.js')
    ];
    for (var i = 0; i < candidates.length; i++) {
        if (fs.existsSync(candidates[i])) return require(candidates[i]);
    }
    return null;
}
var helper = loadHelper();

test('lean poll payload budget: idle and one-line <= 1KB, no heavy keys', function () {
    var clock = new harness.FakeClock();
    var relay = new harness.FakeRelay(clock);
    var idle = relay.poll(0, true);
    assert.ok(harness.jsonBytes(idle) <= 1024, 'idle ' + harness.jsonBytes(idle) + 'B');
    ['briefing', 'dashboard', 'map', 'weather', 'destination'].forEach(function (k) {
        assert.strictEqual(idle[k], undefined, 'lean payload must not carry ' + k);
    });
    relay.enqueue({ type: 'say', text: 'terminal line from relay' });
    var one = relay.poll(0, true);
    assert.ok(harness.jsonBytes(one) <= 1024, 'one-line ' + harness.jsonBytes(one) + 'B');
    /* Tapback health is the largest fixed cost; it must stay a small enum
     * object, never handles/photos. */
    assert.ok(harness.jsonBytes(idle.tapback) <= 256,
        'tapback health ' + harness.jsonBytes(idle.tapback) + 'B');
});

test('poll attempts per hour stay inside near-idle budget', function () {
    function attemptsPerHour(opts, online) {
        var clock = new harness.FakeClock();
        var relay = new harness.FakeRelay(clock);
        relay.online = online;
        var client = new harness.PollClient({
            x7: x7, relay: relay, clock: clock,
            lowPower: opts.lowPower, pageVisible: opts.pageVisible
        });
        client.start();
        clock.advance(3600000);
        return client.pollAttempts;
    }
    assert.strictEqual(attemptsPerHour({ pageVisible: true }, true), 241, 'fg 15s');
    assert.strictEqual(attemptsPerHour({ pageVisible: false }, true), 61, 'bg 60s');
    var offline = attemptsPerHour({ pageVisible: true }, false);
    assert.ok(offline <= 40, 'offline backoff attempts/hour ' + offline);
    var offlineBg = attemptsPerHour({ pageVisible: false }, false);
    assert.ok(offlineBg <= 32, 'offline bg attempts/hour ' + offlineBg);
});

/* Counting /proc fixture: every read the sampler makes is tallied by path. */
function countingProcFs() {
    var counts = {};
    var tick = 0;
    function bump(p) { counts[p] = (counts[p] || 0) + 1; }
    function statText() {
        tick++;
        var user = 1000 + tick * 10, idle = 5000 + tick * 90;
        return 'cpu  ' + user + ' 0 500 ' + idle + ' 100 0 0 0 0 0\n' +
            'cpu0 ' + user + ' 0 500 ' + idle + ' 100 0 0 0 0 0\n' +
            'intr 0\nctxt 0\n';
    }
    var files = {
        '/proc/meminfo': 'MemTotal: 4000000 kB\nMemFree: 500000 kB\nMemAvailable: 2000000 kB\n',
        '/proc/mounts': '/dev/root / ext4 rw 0 0\ntmpfs /run tmpfs rw 0 0\n',
        '/proc/net/dev': 'Inter-| Receive | Transmit\n face |bytes packets\n' +
            ' wlan0: 1000000 10 0 0 0 0 0 0 2000000 20 0 0 0 0 0 0\n' +
            ' lo: 500 5 0 0 0 0 0 0 500 5 0 0 0 0 0 0\n',
        '/proc/net/wireless': 'Inter-| sta-| Quality\n face | tus | link level noise\n' +
            ' wlan0: 0000 60. -50. -256 0 0 0 0 0 0\n',
        '/proc/1/stat': '1 (init) S 0 1 1 0 -1 4194560 100 0 0 0 500 200 0 0 20 0 1 0 1\n',
        '/proc/1/comm': 'init\n',
        '/proc/42/stat': '42 (mgu-render) S 1 42 42 0 -1 4194560 100 0 0 0 900 300 0 0 20 0 4 0 1\n',
        '/proc/42/comm': 'mgu-render\n'
    };
    return {
        counts: counts,
        readFileSync: function (p) {
            bump(p);
            if (p === '/proc/stat') return statText();
            if (Object.prototype.hasOwnProperty.call(files, p)) return files[p];
            var err = new Error('ENOENT ' + p); err.code = 'ENOENT'; throw err;
        },
        readdirSync: function (p) {
            bump('readdir:' + p);
            if (p === '/proc') return ['1', '42', 'stat', 'meminfo', 'net'];
            var err = new Error('ENOENT ' + p); err.code = 'ENOENT'; throw err;
        }
    };
}

test('stats sampler CPU budget: fast reads per tick, slow reads cached 5s', function () {
    if (typeof x7.sampleSystemStats !== 'function') return;
    var fake = countingProcFs();
    var base = 1800000000000; /* after any module-level top-process cache */
    var prev = null;
    var ticks = Math.floor(60000 / (x7.STATS_REFRESH_MS || 500)); /* fixed 60s window */
    for (var i = 0; i < ticks; i++) {
        prev = x7.sampleSystemStats({
            fs: fake,
            os: { loadavg: function () { return [0.5, 0.4, 0.3]; },
                  cpus: function () { return [{}]; },
                  uptime: function () { return 3600; },
                  networkInterfaces: function () { return {}; } },
            nowMs: base + i * (x7.STATS_REFRESH_MS || 500),
            prev: prev,
            procRoot: '/proc',
            thermalRoot: '/sys/class/thermal',
            hwmonRoot: '/sys/class/hwmon',
            leaseInfo: { available: false },
            skipSignals: true
        });
    }
    assert.strictEqual(fake.counts['/proc/stat'], ticks, 'stat once per tick');
    assert.strictEqual(fake.counts['/proc/meminfo'], ticks, 'meminfo once per tick');
    var slowCap = Math.ceil(60000 / (x7.STATS_SLOW_CACHE_MS || 5000)) + 1;
    ['/proc/net/dev', '/proc/net/wireless', 'readdir:/sys/class/thermal'].forEach(function (p) {
        assert.ok((fake.counts[p] || 0) <= slowCap,
            p + ' read ' + fake.counts[p] + 'x in 60s, budget ' + slowCap);
    });
    assert.ok((fake.counts['/proc/mounts'] || 0) <= slowCap, 'mounts slow-cached, got ' + fake.counts['/proc/mounts']);
    /* /proc readdir: proc-count (slow) + top-process scan (slow-cached). */
    assert.ok((fake.counts['readdir:/proc'] || 0) <= slowCap * 2,
        'proc readdir ' + fake.counts['readdir:/proc'] + 'x in 60s');
    var total = Object.keys(fake.counts).reduce(function (sum, k) { return sum + fake.counts[k]; }, 0);
    assert.ok(total <= ticks * 2 + slowCap * 12,
        'total fs ops ' + total + ' in 60s exceeds budget');
    assert.ok(prev.cpu.overallPct !== null && prev.cpu.overallPct >= 0 && prev.cpu.overallPct <= 100,
        'live CPU% produced: ' + prev.cpu.overallPct);
    assert.ok(Array.isArray(prev.topProcesses), 'top processes present');
});

test('stats ticks are zero when hidden or on non-stats views', function () {
    if (typeof x7.shouldRunStatsTick !== 'function') return;
    ['terminal', 'status'].forEach(function (view) {
        assert.strictEqual(x7.shouldRunStatsTick({ pageVisible: true, activeView: view }), true, view);
        assert.strictEqual(x7.shouldRunStatsTick({ pageVisible: false, activeView: view }), false, view + ' hidden');
    });
    ['messages', 'more', 'signals', 'capture', 'faults', 'coding', 'settings'].forEach(function (view) {
        assert.strictEqual(x7.shouldRunStatsTick({ pageVisible: true, activeView: view }), false,
            view + ' must not sample stats (near-idle)');
        if (typeof x7.computeStatsIntervalMs === 'function') {
            assert.strictEqual(x7.computeStatsIntervalMs({ pageVisible: true, activeView: view }), 0, view);
        }
    });
    assert.ok((x7.STATS_SLOW_CACHE_MS || 0) >= 5000, 'slow cache at least 5s');
    assert.ok((x7.STATS_DISK_CACHE_MS || 0) >= 60000, 'disk cache at least 60s');
});

test('CPU% math: exact, idle/busy extremes, counter reset safe', function () {
    if (typeof x7.parseProcStatCpu !== 'function' || typeof x7.cpuUsagePercent !== 'function') return;
    var a = x7.parseProcStatCpu('cpu  100 0 100 800 0 0 0 0 0 0\ncpu0 100 0 100 800 0 0 0 0 0 0\n');
    var b = x7.parseProcStatCpu('cpu  200 0 200 1600 0 0 0 0 0 0\ncpu0 200 0 200 1600 0 0 0 0 0 0\n');
    assert.strictEqual(x7.cpuUsagePercent(a.overall, b.overall), 20);
    var idleOnly = x7.parseProcStatCpu('cpu  100 0 100 1800 0 0 0 0 0 0\n');
    assert.strictEqual(x7.cpuUsagePercent(a.overall, idleOnly.overall), 0);
    var busyOnly = x7.parseProcStatCpu('cpu  1100 0 100 800 0 0 0 0 0 0\n');
    assert.strictEqual(x7.cpuUsagePercent(a.overall, busyOnly.overall), 100);
    assert.strictEqual(x7.cpuUsagePercent(b.overall, a.overall), null, 'counter reset -> null, not negative');
    assert.strictEqual(x7.cpuUsagePercent(null, b.overall), null);
    assert.strictEqual(x7.cpuUsagePercent(a.overall, a.overall), null, 'zero delta -> null');
    var garbage = x7.parseProcStatCpu('not a stat file\n');
    assert.strictEqual(garbage.overall, null);
    assert.deepStrictEqual(garbage.cores, []);
});

test('root helper byte caps: request 8KB, response 220KB under adversarial size', function () {
    if (!helper) return;
    var big = JSON.stringify({ op: 'fs_read', params: { path: '/' + new Array(9000).join('a') } });
    assert.strictEqual(helper.parseRequestLine(big).ok, false, 'oversize request rejected');
    /* Cap enforcement is shape-aware (root_scan sections, fs text/entries);
     * test the shapes production actually emits. */
    var entries = [];
    for (var i = 0; i < 3000; i++) {
        entries.push({ pid: i, name: 'proc-' + i, cmdline: new Array(200).join('x') });
    }
    var huge = {
        ok: true, op: 'root_scan', helperVersion: helper.HELPER_VERSION,
        error: null, truncated: false, durationMs: 1,
        data: { sections: { processes: { ok: true, truncated: false,
            data: { entries: entries } } } }
    };
    var capped = helper.enforceResponseCap(huge, helper.MAX_RESPONSE_BYTES);
    assert.ok(Buffer.byteLength(JSON.stringify(capped), 'utf8') <= helper.MAX_RESPONSE_BYTES,
        'response cap holds for root_scan shape');
    assert.strictEqual(capped.truncated, true);
    var hugeText = {
        ok: true, op: 'fs_read', helperVersion: helper.HELPER_VERSION,
        error: null, truncated: false, durationMs: 1,
        data: { text: new Array(400000).join('y') }
    };
    var cappedText = helper.enforceResponseCap(hugeText, helper.MAX_RESPONSE_BYTES);
    assert.ok(Buffer.byteLength(JSON.stringify(cappedText), 'utf8') <= helper.MAX_RESPONSE_BYTES,
        'response cap holds for fs_read shape');
    /* A base64 chunk response must fit the cap with room for envelope. */
    var chunk = Buffer.alloc(32768, 0xab).toString('base64');
    assert.ok(chunk.length < helper.MAX_RESPONSE_BYTES / 2, '32KB chunk base64 fits response cap');
});

test('terminal line store stays capped under relay flood', function () {
    if (typeof x7.applyQueueItems !== 'function') return;
    var now = 1700000000;
    var items = [];
    for (var i = 1; i <= 500; i++) {
        items.push({ id: i, type: 'say', text: 'line ' + i, ts: now });
    }
    var applied = x7.applyQueueItems({ lastId: 0, lines: [] }, items, x7.MAX_LINES || 200, now, false);
    assert.ok(applied.state.lines.length <= (x7.MAX_LINES || 200),
        'lines capped at ' + applied.state.lines.length);
});

runner.run();
