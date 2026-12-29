'use strict';
/* capture-report-checklist.test.js (Node 8 syntax, no deps).
 * Run: node matusov_x7_ai/test/capture-report-checklist.test.js
 * Companion checklist: capture-control-signal-checklist.md (same dir).
 *
 * Contract under test:
 *   - capture reports distinguish (a) zero total events, (b) events but no
 *     relevant change, (c) relevant change. capture_start/stop bookends and
 *     non-keyword log appends are NOT relevant change.
 *   - report carries preset/settings and, once implemented, per-interface
 *     subscription status, raw notification counts, decoded-change counts,
 *     and signal-window start/end/expiry. Those fields do not exist in
 *     0.6.10 yet: capability-detected, PENDING until they land, then the
 *     shape assertions activate unchanged.
 *   - control-signal checklist (hazard / window / door) runs every control
 *     under identical capture settings so results are comparable.
 *   - Dec 23, 2026 seat evidence is preserved exactly as recorded, with
 *     subscription/raw counts explicitly unknown (never backfilled).
 */
var assert = require('assert');
var fs = require('fs');
var os = require('os');
var path = require('path');
var harness = require('./fake-relay-harness');
var x7 = require('../main.js');

var runner = harness.createRunner('capture-report-checklist');
var test = runner.test;

var BOOKEND_TYPES = { capture_start: true, capture_stop: true, capture_timeout: true };
function relevantEvents(report) {
    return (report.events || []).filter(function (evt) {
        if (BOOKEND_TYPES[evt.type]) return false;
        if (evt.type === 'log_append') {
            return !!(evt.detail && evt.detail.keywordHits > 0);
        }
        return evt.type !== 'error';
    });
}
function classify(report) {
    if (!report || !report.eventCount) return 'zero_total_events';
    return relevantEvents(report).length ? 'relevant_change' : 'events_no_relevant_change';
}

function makeRig() {
    var tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'x7_cap_check_'));
    var comfortDir = path.join(tmp, 'comfort');
    fs.mkdirSync(comfortDir);
    var logPath = path.join(comfortDir, 'comfort.log');
    fs.writeFileSync(logPath, 'initial line\n');
    var deps = { fs: fs, os: { networkInterfaces: function () { return {}; } } };
    return { tmp: tmp, comfortDir: comfortDir, logPath: logPath, deps: deps };
}
function seatConfig(rig, overrides) {
    var params = {
        preset: 'seat', durationSec: 240, intervalMs: 1000,
        keywords: ['seat', 'comfort'], logPaths: [rig.logPath], watchPaths: []
    };
    if (overrides) Object.keys(overrides).forEach(function (k) { params[k] = overrides[k]; });
    var validated = x7.validateDiscoverParams('capture_start', params);
    assert.strictEqual(validated.ok, true, validated.error);
    return x7.resolveCaptureConfig(validated.params, rig.deps,
        { presetRoots: { comfortDir: rig.comfortDir, logRoots: [rig.comfortDir] } });
}
var PARKED = { speed: { speedVehicleCentreOfGravity: 0 }, gear: { statusActualStageDrive: 1 } };
function manualConfig(rig) {
    /* No watchPaths: isolates log/signal relevance from dir file_change. */
    return { preset: 'seat', durationSec: 240, intervalMs: 1000,
        keywords: ['seat', 'comfort'], logPaths: [rig.logPath],
        watchPaths: [], procFilter: [], procRoot: rig.tmp, uplinkDir: rig.tmp };
}
function startCapture(rig, config, nowMs) {
    var base = x7.collectCaptureSnapshot(config, rig.deps, { nowMs: nowMs, rawSignals: PARKED });
    return x7.createCaptureState(config, base, nowMs, 99, fs);
}

test('zero-relevant vs events-no-relevant vs relevant change are distinct', function () {
    var rig = makeRig();
    /* (b0) bookends only: total events > 0, relevant = 0. This must never
     * be reported as "zero events" - the capture did run. */
    var capA = startCapture(rig, manualConfig(rig), 1000);
    var repA = x7.buildCaptureReport(capA, 'manual', 2000, []);
    assert.strictEqual(repA.eventCount, 2, 'capture_start + capture_stop');
    assert.strictEqual(relevantEvents(repA).length, 0);
    assert.strictEqual(classify(repA), 'events_no_relevant_change');
    assert.notStrictEqual(classify(repA), 'zero_total_events');

    /* (b1) events happened (non-keyword log append) but nothing relevant. */
    var capB = startCapture(rig, manualConfig(rig), 1000);
    fs.appendFileSync(rig.logPath, 'unrelated background chatter\n');
    x7.tickCapture(capB, rig.deps, { nowMs: 2000, rawSignals: PARKED });
    var repB = x7.buildCaptureReport(capB, 'manual', 3000, []);
    assert.ok(repB.eventCount > 2, 'log_append recorded: ' + repB.eventCount);
    assert.strictEqual(relevantEvents(repB).length, 0,
        'non-keyword log append is not relevant change');
    assert.strictEqual(classify(repB), 'events_no_relevant_change');

    /* (c) keyword log line + signal change = relevant. */
    var capC = startCapture(rig, manualConfig(rig), 1000);
    fs.appendFileSync(rig.logPath, 'comfort seat driver door closed\n');
    var moving = { speed: { speedVehicleCentreOfGravity: 15 }, gear: { statusActualStageDrive: 4 } };
    x7.tickCapture(capC, rig.deps, { nowMs: 2000, rawSignals: moving });
    var repC = x7.buildCaptureReport(capC, 'manual', 3000, []);
    assert.ok(relevantEvents(repC).length >= 1);
    assert.strictEqual(classify(repC), 'relevant_change');

    /* (a) zero total is a different state from all of the above. */
    assert.strictEqual(classify({ eventCount: 0, events: [] }), 'zero_total_events');
    assert.strictEqual(classify(null), 'zero_total_events');
});

test('preset/settings echo: defaults, clamps, seat vs wifi resolution', function () {
    var rig = makeRig();
    var def = x7.validateDiscoverParams('capture_start', { preset: 'seat' });
    assert.strictEqual(def.ok, true);
    assert.strictEqual(def.params.durationSec, 300, 'default duration');
    assert.strictEqual(def.params.intervalMs, 1000, 'default interval');
    var clamped = x7.validateDiscoverParams('capture_start',
        { preset: 'seat', durationSec: 99999, intervalMs: 1 });
    assert.strictEqual(clamped.params.durationSec, 1800, 'duration clamp');
    assert.strictEqual(clamped.params.intervalMs, 500, 'interval clamp');
    assert.strictEqual(x7.validateDiscoverParams('capture_start', { preset: 'bogus' }).ok, false);

    var seat = seatConfig(rig);
    assert.strictEqual(seat.preset, 'seat');
    assert.strictEqual(seat.durationSec, 240);
    assert.strictEqual(seat.intervalMs, 1000);
    assert.ok(seat.watchPaths.indexOf(rig.comfortDir) >= 0, 'seat watches comfort dir');
    assert.ok(seat.logPaths.indexOf(rig.logPath) >= 0, 'seat follows comfort log');
    assert.ok(seat.procFilter.indexOf('comfort') >= 0);

    var wifiParams = x7.validateDiscoverParams('capture_start',
        { preset: 'wifi', durationSec: 240, intervalMs: 1000 }).params;
    var wifi = x7.resolveCaptureConfig(wifiParams, rig.deps,
        { presetRoots: { uplinkDir: rig.comfortDir, logRoots: [rig.comfortDir] } });
    assert.ok(wifi.watchPaths.some(function (p) { return p.indexOf('wifi.json') >= 0; }));
    assert.ok(wifi.procFilter.indexOf('connman') >= 0);

    var cap = startCapture(rig, seat, 1000);
    var rep = x7.buildCaptureReport(cap, 'timeout', 241000, []);
    assert.strictEqual(rep.preset, 'seat');
    assert.strictEqual(rep.durationMs, 240000);
    assert.strictEqual(rep.reason, 'timeout');
    var startEvt = rep.events.filter(function (e) { return e.type === 'capture_start'; })[0];
    assert.strictEqual(startEvt.detail.durationSec, 240, 'settings recorded at start');
    assert.strictEqual(startEvt.detail.intervalMs, 1000);
});

test('signal window: capture window spans duration, expiry is exact', function () {
    var st = x7.createSignalActivityState();
    var start = 1700000000000;
    var win = x7.activateSignalsWindow(st, 'capture:seat', 240000, start);
    assert.strictEqual(win.active, true);
    assert.strictEqual(win.activeUntil, start + 240000, 'window end = start + duration');
    assert.strictEqual(x7.isSignalsActive(
        { activityState: st, nowMs: start + 239999 }).active, true);
    var expired = x7.expireSignalsWindow(st, start + 240000);
    assert.strictEqual(expired.expired, true, 'expires at end, not after');
    assert.strictEqual(x7.isSignalsActive(
        { activityState: st, nowMs: start + 240000 }).active, false);
    /* Non-capture windows stay capped; capture is the explicit exception. */
    var st2 = x7.createSignalActivityState();
    var capped = x7.activateSignalsWindow(st2, 'probe', 999999999, start);
    assert.ok(capped.activeUntil - start <= x7.SIGNALS_ACTIVE_MAX_MS, 'probe window capped');
    assert.strictEqual(x7.isSignalsActive({ captureRunning: true, nowMs: start }).reason, 'capture');
});

test('per-interface defs match manifest; raw gating vs decoded changes', function () {
    var appJson = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8'));
    var defs = x7.SIGNAL_DEFS || (x7.signalsEngine && x7.signalsEngine.SIGNAL_DEFS);
    assert.ok(Array.isArray(defs) && defs.length > 0, 'SIGNAL_DEFS exported');
    var manifestIfaces = Object.keys(appJson.signals);
    defs.forEach(function (def) {
        assert.ok(manifestIfaces.indexOf(def.iface) >= 0,
            def.key + ' iface ' + def.iface + ' must be in app.json');
        assert.ok(Array.isArray(def.fields) && def.fields.length > 0, def.key + ' fields');
        assert.ok(Array.isArray(def.instances) && def.instances.length > 0, def.key + ' instances');
    });
    /* Raw notification gating: idle low-power drops non-allowlist fields,
     * allowlist is throttled, active window stores. Raw count != stored
     * count != decoded-change count; reports must not conflate them. */
    var arrivals = [
        { key: 'speed', field: 'statusCarSpeed2' },
        { key: 'speed', field: 'statusCarSpeed2' },
        { key: 'seatMassage', field: 'statusSeatMassageRL' },
        { key: 'kombi', field: 'statusRangeTankStatus' }
    ];
    var lastTs = {};
    var stored = 0;
    arrivals.forEach(function (a, i) {
        var gate = x7.shouldStoreSignal(a.key, a.field, {
            lowPower: true, signalsActive: false, nowMs: 1000 + i, lastMinimalTs: lastTs
        });
        if (gate.store) { stored++; lastTs[a.key + '.' + a.field] = 1000 + i; }
    });
    assert.strictEqual(arrivals.length, 4, 'raw arrivals');
    assert.strictEqual(stored, 2, 'stored after gating/throttle');
    var diff = x7.diffCaptureSnapshots(
        { signals: { speedKmh: 0, gear: 'P' }, procs: {}, ports: {}, ifaces: {}, watched: {} },
        { signals: { speedKmh: 0, gear: 'P' }, procs: {}, ports: {}, ifaces: {}, watched: {} },
        2000);
    assert.strictEqual(diff.length, 0, 'identical decoded state = zero decoded changes');
});

/* Control-signal checklist: hazard / window / door, identical settings. */
var CONTROL_CHECKLIST = [
    { control: 'hazard', action: 'hazard switch on, wait 5s, off',
      keywords: ['hazard', 'indicator', 'light'] },
    { control: 'window', action: 'driver window down 5s, up',
      keywords: ['window', 'fenster'] },
    { control: 'door', action: 'driver door open, wait 5s, close',
      keywords: ['door', 'comfort'] }
];
var CONTROL_SETTINGS = { preset: 'custom', durationSec: 240, intervalMs: 1000 };

test('control-signal checklist: hazard/window/door under identical settings', function () {
    var validated = CONTROL_CHECKLIST.map(function (entry) {
        var params = {
            preset: CONTROL_SETTINGS.preset,
            durationSec: CONTROL_SETTINGS.durationSec,
            intervalMs: CONTROL_SETTINGS.intervalMs,
            keywords: entry.keywords.slice()
        };
        var v = x7.validateDiscoverParams('capture_start', params);
        assert.strictEqual(v.ok, true, entry.control + ': ' + v.error);
        return v.params;
    });
    validated.forEach(function (params, i) {
        assert.strictEqual(params.preset, CONTROL_SETTINGS.preset, CONTROL_CHECKLIST[i].control);
        assert.strictEqual(params.durationSec, CONTROL_SETTINGS.durationSec,
            CONTROL_CHECKLIST[i].control + ' duration must match other controls');
        assert.strictEqual(params.intervalMs, CONTROL_SETTINGS.intervalMs,
            CONTROL_CHECKLIST[i].control + ' interval must match other controls');
    });
    var md = fs.readFileSync(path.join(__dirname, 'capture-control-signal-checklist.md'), 'utf8');
    ['hazard', 'window', 'door'].forEach(function (control) {
        assert.ok(md.toLowerCase().indexOf(control) >= 0, 'checklist covers ' + control);
    });
    assert.ok(md.indexOf('240') >= 0 && md.indexOf('1000') >= 0,
        'checklist records the shared settings');
});

/* Dec 23, 2026 seat capture evidence, exactly as recorded. Subscription
 * status and raw notification counts were NOT recorded then and must stay
 * unknown - never backfilled from later instrumentation. */
var DEC23_SEAT_EVIDENCE = {
    date: '2026-12-23',
    preset: 'seat',
    durationSec: 240,
    eventCount: 81,
    dropped: 0,
    comfortLog: 'driver-door-closed',
    seat: null,
    speedKmh: 0,
    gear: 'P',
    processesUnchanged: true,
    portsUnchanged: true,
    subscriptionStatus: null,       /* not recorded Dec 23 - unknown */
    rawNotificationCounts: null,    /* not recorded Dec 23 - unknown */
    decodedChangeCounts: null       /* not recorded Dec 23 - unknown */
};

test('Dec 23 seat evidence preserved; old subscription/raw counts unknown', function () {
    assert.strictEqual(DEC23_SEAT_EVIDENCE.durationSec, 240);
    assert.strictEqual(DEC23_SEAT_EVIDENCE.eventCount, 81);
    assert.strictEqual(DEC23_SEAT_EVIDENCE.dropped, 0);
    assert.strictEqual(DEC23_SEAT_EVIDENCE.comfortLog, 'driver-door-closed');
    assert.strictEqual(DEC23_SEAT_EVIDENCE.seat, null, 'seat signal was null');
    assert.strictEqual(DEC23_SEAT_EVIDENCE.speedKmh, 0);
    assert.strictEqual(DEC23_SEAT_EVIDENCE.gear, 'P');
    assert.strictEqual(DEC23_SEAT_EVIDENCE.processesUnchanged, true);
    assert.strictEqual(DEC23_SEAT_EVIDENCE.portsUnchanged, true);
    assert.strictEqual(DEC23_SEAT_EVIDENCE.subscriptionStatus, null,
        'do not claim Dec 23 subscription status');
    assert.strictEqual(DEC23_SEAT_EVIDENCE.rawNotificationCounts, null,
        'do not claim Dec 23 raw counts');
    /* 81 events with seat null / parked / procs+ports unchanged is the
     * canonical events-but-no-relevant-seat-change case, not zero events. */
    assert.ok(DEC23_SEAT_EVIDENCE.eventCount > 0);
    var md = fs.readFileSync(path.join(__dirname, 'capture-control-signal-checklist.md'), 'utf8');
    ['2026-12-23', '240', '81', 'driver-door-closed'].forEach(function (token) {
        assert.ok(md.indexOf(token) >= 0, 'checklist preserves Dec 23 token ' + token);
    });
    assert.ok(/subscription/i.test(md) && /unknown|not recorded/i.test(md),
        'checklist marks Dec 23 subscription/raw counts unknown');
});

/* Enriched report fields implemented in 0.6.11. */
test('capture report carries diagnostics counters, window, preset/settings', function () {
    var rig = makeRig();
    var cap = startCapture(rig, seatConfig(rig), 1000);
    var ds = x7.diagnosticsState;
    var counters = ds.createSignalCounters([
        { key: 'seat', iface: 'de.bmw.test.Seat', fields: ['status'] },
        { key: 'door', iface: 'de.bmw.test.Door', fields: ['status'] }
    ]);
    ds.noteSubscription(counters, 'seat', 'watch_ok');
    ds.noteSubscription(counters, 'door', 'watch_ok');
    var startSnap = ds.snapshotSignalCounters(counters);
    ds.noteRawNotification(counters, 'door', 'status', 'closed', 1500, 'stored');
    ds.noteRawNotification(counters, 'door', 'status', 'open', 1600, 'stored');
    cap.diagCtx = {
        countersAtStart: startSnap,
        signalWindow: { startedAt: 1000, expiresAt: 241000, reason: 'capture:seat' },
        settings: { lowPower: true, signalsActive: true }
    };
    cap.decodedChangeEvents = 1;
    var rep = x7.buildCaptureReport(cap, 'manual', 2000, [], {
        countersNow: ds.snapshotSignalCounters(counters),
        signalWindowNow: { active: true, reason: 'capture:seat' }
    });
    assert.strictEqual(rep.captureDiagnostics.recorded, true);
    assert.strictEqual(rep.captureDiagnostics.presetSettings.preset, 'seat');
    assert.strictEqual(rep.captureDiagnostics.settings.lowPower, true);
    assert.strictEqual(rep.captureDiagnostics.signalWindow.startedAt, 1000);
    assert.strictEqual(rep.captureDiagnostics.signalWindow.expiresAt, 241000);
    assert.strictEqual(rep.captureDiagnostics.signalWindow.endedAt, 2000);
    assert.strictEqual(rep.captureDiagnostics.counters.perInterface.seat.subscription, 'watch_ok');
    assert.strictEqual(rep.captureDiagnostics.counters.perInterface.seat.rawNotifications, 0);
    assert.strictEqual(rep.captureDiagnostics.counters.perInterface.door.rawNotifications, 2);
    assert.strictEqual(rep.captureDiagnostics.decodedChangeEvents, 1);
    assert.ok(rep.eventSummary && rep.eventSummary.outcome);
    assert.ok(Array.isArray(rep.captureDiagnostics.controlSignalChecklist.steps));
});

runner.run();
