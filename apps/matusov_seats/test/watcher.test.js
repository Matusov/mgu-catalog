'use strict';
/* 1.12.1 watcher false-positive fixes + ONE-tap Record/Stop + flush-left layout tests:
   - EntryPoint / de.bmw.infotainment.hmi.* interfaces excluded entirely
   - baseline settling window absorbs startup churn silently
   - initial '(not seen)' snapshots absorbed as baseline, never FOUND
   - same-value (0->0) transitions ignored and repeated polls deduped
   - ONE-tap Record / Stop auto-diff, filtering, ranking, and SEAT_WATCHER_SESSION log
   - 250ms priority polling, widened body/door/latch/switch/cargo/PaDi/proxy discovery
   - flush-left full-width layout constants (x=0, w=1600, 8 buttons)
   - read-only: supported stays false, no movement calls, version 1.12.1 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const app = require('../main.js');

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); passed++; console.log('ok - ' + name); }
    catch (e) { failed++; console.log('FAIL - ' + name + ': ' + e.message); }
}

const catalog = {
    interfaces: {
        'de.bmw.body.seat.SeatTargetAdjustment': {
            serviceId: 20499,
            methods: { getCurrentPosition: { id: 1 }, setTargetPosition: { id: 2 } },
            fields: { targetAdjustmentSeat: { getter: { id: 3 }, notifier: { id: 32769 } } },
            events: { statusTargetAdjustmentSeat: { id: 32770 } }
        },
        'com.harman.infotainment.systeminfrastructure.seatcommandproxy.seatcommandproxy.SeatCommandProxyCtrl': {
            fields: { seatProxySeatOperationStatus: { getter: { id: 4 }, notifier: { id: 5 } } }
        },
        /* generic body interface: widened discovery watches all getter/notify fields */
        'de.bmw.body.GenericBody': {
            fields: {
                statusSitzKlappDritteReihe: { getter: { id: 1 }, notifier: { id: 2 } },
                statusDoorLatchRearLeft: { getter: { id: 3 }, notifier: { id: 4 } },
                statusByType: { getter: { id: 5 }, dataRef: 'x.SeatFoldStateType' }
            },
            events: { sitzStatusEvent: { id: 32770 }, cargoSwitchEvent: { id: 32771 } }
        },
        /* widened non-seat interfaces: door, latch, switch, cargo */
        'de.bmw.vehicle.DoorLatch': {
            fields: { statusRearLeftLatch: { getter: { id: 1 }, notifier: { id: 2 } } }
        },
        'de.bmw.cargo.TailgateSwitch': {
            fields: { statusCargoButton: { getter: { id: 1 }, notifier: { id: 2 } } }
        },
        'de.bmw.infrastructure.display.PassengerDisplayControl': {
            fields: {
                controlPaDi: { getter: { id: 1 }, setter: { id: 2 } },
                statusPaDi: { notifier: { id: 32769 } }
            }
        },
        'de.bmw.infotainment.misc.ComfortFunctionIuK': {
            fields: {
                statusSeatMassageRL: { getter: { id: 1 }, notifier: { id: 2 } },
                statusSeatMassageRR: { getter: { id: 3 }, notifier: { id: 4 } },
                seatAdjustmentDRR: { setter: { id: 5 } }
            }
        },
        /* noise: mirror folding, climate, radio, EntryPoint/HMI must stay excluded */
        'de.bmw.infotainment.hmi.entrypoint.EntryPoint': {
            fields: {
                configText: { getter: { id: 1 }, notifier: { id: 2 } },
                previewIcon: { getter: { id: 3 }, notifier: { id: 4 } },
                previewText: { getter: { id: 5 }, notifier: { id: 6 } }
            }
        },
        'de.bmw.bodytypes.BodyTypes.ControlExteriorMirrorFoldingMirror_3': {
            fields: { mirrorFolded: { getter: { id: 1 }, notifier: { id: 2 } } }
        },
        'de.bmw.climate.Climate': {
            fields: { statusTemperature: { getter: { id: 1 }, notifier: { id: 2 } } }
        },
        'de.bmw.audio.Radio': {
            fields: { statusStation: { getter: { id: 1 }, notifier: { id: 2 } } }
        }
    },
    instanceIDs: {
        'de.bmw.body.GenericBody': { '1': 1, '2': 2 },
        'de.bmw.body.seat.SeatTargetAdjustment': { '1': 1 }
    },
    datatypes: {}
};

test('watch list covers seat, body, door, latch, switch, cargo, PaDi, proxy', function () {
    const p = app.probeScan(catalog);
    const lw = p.oneShot.liveWatch;
    const find = function (re) { return lw.filter(function (w) { return re.test(w.iface); }); };
    assert.strictEqual(find(/SeatTargetAdjustment/).length, 1);
    assert(find(/SeatTargetAdjustment/)[0].priority === 'seat');
    assert(find(/SeatTargetAdjustment/)[0].fields.indexOf('targetAdjustmentSeat') >= 0);
    assert(find(/SeatTargetAdjustment/)[0].broadcasts.indexOf('statusTargetAdjustmentSeat') >= 0);
    assert(find(/SeatCommandProxyCtrl/)[0].fields.indexOf('seatProxySeatOperationStatus') >= 0);
    assert(find(/PassengerDisplayControl/)[0].fields.indexOf('statusPaDi') >= 0);
    assert(find(/ComfortFunctionIuK/)[0].fields.indexOf('statusSeatMassageRR') >= 0);
    /* setter-only member is never watched as a sensor */
    assert(find(/ComfortFunctionIuK/)[0].fields.indexOf('seatAdjustmentDRR') < 0);
    /* widened broad sensors */
    const doorLatch = find(/DoorLatch/);
    assert.strictEqual(doorLatch.length, 1);
    assert.strictEqual(doorLatch[0].priority, 'broad');
    assert(doorLatch[0].fields.indexOf('statusRearLeftLatch') >= 0);
    const cargo = find(/TailgateSwitch/);
    assert.strictEqual(cargo.length, 1);
    assert.strictEqual(cargo[0].priority, 'broad');
    assert(cargo[0].fields.indexOf('statusCargoButton') >= 0);
    /* generic body interface: both instances watched */
    const generic = find(/GenericBody/);
    assert.strictEqual(generic.length, 2, JSON.stringify(generic));
    generic.forEach(function (g) {
        assert(g.fields.indexOf('statusSitzKlappDritteReihe') >= 0);
        assert(g.fields.indexOf('statusDoorLatchRearLeft') >= 0);
        assert(g.fields.indexOf('statusByType') >= 0);
        assert(g.broadcasts.indexOf('sitzStatusEvent') >= 0);
        assert(g.broadcasts.indexOf('cargoSwitchEvent') >= 0);
    });
    assert(!lw.some(function (w) { return /Mirror|Climate|Radio|EntryPoint|infotainment\.hmi/i.test(w.iface); }),
        JSON.stringify(lw));
    assert(app.isExcludedWatchField('de.bmw.infotainment.hmi.entrypoint.EntryPoint.configText'));
    assert(app.isExcludedWatchField('de.bmw.infotainment.hmi.entrypoint.EntryPoint.previewIcon'));
    assert(app.isExcludedWatchField('de.bmw.infotainment.hmi.entrypoint.EntryPoint.previewText'));
    assert(app.isExcludedWatchField('de.bmw.infotainment.hmi.nav.Menu.entryState'));
    assert(!app.isExcludedWatchField('de.bmw.body.seat.SeatTargetAdjustment.targetAdjustmentSeat'));
    assert(!app.isExcludedWatchField('de.bmw.infotainment.misc.ComfortFunctionIuK.statusSeatMassageRR'));
    assert(p.oneShot.liveWatchFields >= 12, 'fields ' + p.oneShot.liveWatchFields);
    const lines = app.oneShotLogLines(p);
    assert(lines.some(function (l) { return /seatSensorFields=\d+/.test(l); }));
});

test('polling cadence targets 250ms and throttles broad safely when large', function () {
    assert.strictEqual(app.WATCH_POLL_FAST_MS, 250);
    assert.strictEqual(app.WATCH_POLL_BROAD_MS, 500);
    assert.strictEqual(app.watchPollMs({ priority: 'seat' }, 50), 250);
    assert.strictEqual(app.watchPollMs({ priority: 'broad' }, 8), 250);
    assert.strictEqual(app.watchPollMs({ priority: 'broad' }, 20), 500);
});

test('watcher steps are labelled physical buttons, tilt first', function () {
    assert.strictEqual(app.WATCH_ACTIONS.length, 6);
    const labels = app.WATCH_ACTIONS.map(function (a) { return a.label; });
    assert.strictEqual(labels[0], 'Tilt the LEFT 2nd-row seat');
    assert.strictEqual(labels[1], 'Tilt the RIGHT 2nd-row seat');
    assert.strictEqual(labels[2], 'Fold the LEFT 3rd-row seat');
    assert.strictEqual(labels[3], 'Fold the RIGHT 3rd-row seat');
    assert.strictEqual(labels[4], 'Raise the 3rd row back up');
    app.WATCH_ACTIONS.forEach(function (a) {
        assert(a.id && a.detail.length > 20, a.id);
    });
});

test('action record + dedupe + per-transition SEAT_WATCHER_CHANGE logging', function () {
    const w = app.createWatcher();
    const cur = app.watcherBegin(w,
        { 'Proxy.status': '{"state":"IDLE"}', 'PaDi.statusPaDi': '{"folding":1}' },
        '10:00:00');
    assert.strictEqual(cur.label, 'Tilt the LEFT 2nd-row seat');
    /* identical poll ignored */
    assert.strictEqual(app.watcherObserve(w, 'Proxy.status', 'x', 'x', '10:00:01'), null);
    /* returning same value as baseline before any change ignored */
    assert.strictEqual(app.watcherObserve(w, 'Proxy.status', 'other', '{"state":"IDLE"}', '10:00:01'), null);
    const o1 = app.watcherObserve(w, 'Proxy.status', '{"state":"IDLE"}', '{"state":"MOVING"}', '10:00:02');
    assert(o1 && o1.event);
    assert.strictEqual(o1.event.before, '{"state":"IDLE"}');
    assert.strictEqual(o1.event.after, '{"state":"MOVING"}');
    /* duplicate repeat poll with identical after value is deduplicated! */
    assert.strictEqual(app.watcherObserve(w, 'Proxy.status', '{"state":"IDLE"}', '{"state":"MOVING"}', '10:00:03'), null);
    const o2 = app.watcherObserve(w, 'Proxy.status', '{"state":"MOVING"}', '{"state":"DONE"}', '10:00:05');
    assert(o2 && o2.event);
    assert.strictEqual(o2.event.before, '{"state":"MOVING"}');
    assert.strictEqual(o2.event.after, '{"state":"DONE"}');
    const changeLine = app.watcherChangeLogLine(w, o2.event);
    assert(changeLine.indexOf('SEAT_WATCHER_CHANGE ') === 0);
    const chParsed = JSON.parse(changeLine.slice('SEAT_WATCHER_CHANGE '.length));
    assert.strictEqual(chParsed.step, 1);
    assert.strictEqual(chParsed.field, 'Proxy.status');
    assert.strictEqual(chParsed.before, '{"state":"MOVING"}');
    assert.strictEqual(chParsed.after, '{"state":"DONE"}');
    assert.strictEqual(chParsed.at, '10:00:05');

    /* initial '(not seen)' sighting is absorbed as baseline, never triggers FOUND */
    assert.strictEqual(app.watcherObserve(w, 'New.field', '(not seen)', '{"folded":true}', '10:00:03'), null);
    /* excluded EntryPoint / HMI fields never trigger FOUND */
    assert.strictEqual(app.watcherObserve(w, 'de.bmw.infotainment.hmi.entrypoint.EntryPoint.configText', '0', '1', '10:00:03'), null);
    /* same-value 0->0 and '0'->0 never trigger FOUND */
    assert.strictEqual(app.watcherObserve(w, 'Proxy.status', 0, '0', '10:00:03'), null);
    /* real transition after baseline sighting DOES trigger */
    const o3 = app.watcherObserve(w, 'New.field', '{"folded":true}', '{"folded":false}', '10:00:04');
    assert(o3 && o3.event);
    const rec = app.watcherEnd(w, '10:00:09', false);
    assert.strictEqual(rec.label, 'Tilt the LEFT 2nd-row seat');
    assert.strictEqual(rec.startedAt, '10:00:00');
    assert.strictEqual(rec.endedAt, '10:00:09');
    assert.strictEqual(rec.skipped, false);
    assert.strictEqual(rec.baselineFields, 3);
    assert.strictEqual(rec.changes.length, 2);
    assert.strictEqual(rec.eventCount, 3);
    assert.strictEqual(rec.events.length, 3);
    assert.strictEqual(rec.eventsDropped, 0);
    const proxy = rec.changes.filter(function (c) { return c.field === 'Proxy.status'; })[0];
    assert.strictEqual(proxy.before, '{"state":"IDLE"}');
    assert.strictEqual(proxy.after, '{"state":"DONE"}');
    assert.strictEqual(proxy.count, 2);
    assert.strictEqual(proxy.firstAt, '10:00:02');
    assert.strictEqual(proxy.lastAt, '10:00:05');
    const line = app.watcherLogLine(rec);
    assert(line.indexOf('SEAT_WATCHER_ACTION ') === 0);
    const parsed = JSON.parse(line.slice('SEAT_WATCHER_ACTION '.length));
    assert.strictEqual(parsed.changes.length, 2);
    assert.strictEqual(parsed.events.length, 3);
    assert.strictEqual(w.phase, 'idle');
    assert.strictEqual(w.step, 1);
});

test('watcher caps per-step events cleanly without losing count', function () {
    const w = app.createWatcher();
    app.watcherBegin(w, { 'A.f': '0' }, '10:00:00');
    for (let i = 1; i <= app.MAX_STEP_EVENTS + 15; i++) {
        app.watcherObserve(w, 'A.f', String(i - 1), String(i), '10:00:01');
    }
    const rec = app.watcherEnd(w, '10:00:05', false);
    assert.strictEqual(rec.events.length, app.MAX_STEP_EVENTS);
    assert.strictEqual(rec.eventsDropped, 15);
    assert.strictEqual(rec.eventCount, app.MAX_STEP_EVENTS + 15);
    assert.strictEqual(rec.changes[0].after, String(app.MAX_STEP_EVENTS + 15));
});

test('skip, empty step, and mechanical-tilt wording on done summary', function () {
    const w = app.createWatcher();
    app.watcherBegin(w, {}, '10:01:00');
    const skipped = app.watcherEnd(w, '10:01:05', true);
    assert.strictEqual(skipped.skipped, true);
    assert.strictEqual(skipped.changes.length, 0);
    for (let i = 1; i < app.WATCH_ACTIONS.length; i++) {
        app.watcherBegin(w, { a: '1' }, '10:02:0' + i);
        app.watcherEnd(w, '10:02:1' + i, false);
    }
    assert.strictEqual(w.phase, 'done');
    assert.strictEqual(w.records.length, 6);
    assert.strictEqual(app.watcherBegin(w, {}, '10:03:00'), null);
    const view = app.watcherView(w, { fields: 42, ifaces: 9, available: 7, pollMs: 250 });
    assert.strictEqual(view.mode, 'done');
    assert.strictEqual(view.lines.length, 6);
    assert(/SKIPPED/.test(view.lines[0]), view.lines[0]);
    assert(/no electrical change \(may be mechanical\)/.test(view.lines[1]), view.lines[1]);
    assert(/no electrical change/.test(view.lines[2]), view.lines[2]);
    assert.strictEqual(view.status, 'none');
    assert.strictEqual(view.statusTitle, 'No electrical change detected');
    assert(/Nothing is broken/.test(view.statusDetail));
    assert(/mechanical/.test(view.statusDetail));
    assert(/Watching 42 fields on 9 interfaces \(7 available, 250ms poll\)/.test(view.watchLine));
    assert.deepStrictEqual(view.buttons, ['Back to diag', 'Run again', 'Close']);
});

test('active tilt prompt explains mechanical tilt clearly before any change', function () {
    const w = app.createWatcher();
    app.watcherBegin(w, { 'A.f': '0' }, '11:00:00');
    let view = app.watcherView(w, { fields: 10, ifaces: 3, available: 2, pollMs: 250 });
    assert.strictEqual(view.mode, 'active');
    assert(/Step 1 of 6/.test(view.title), view.title);
    assert.strictEqual(view.prompt, 'Tilt the LEFT 2nd-row seat');
    assert.strictEqual(view.status, 'waiting');
    assert(/Waiting/.test(view.statusTitle));
    assert(/mechanical/.test(view.statusDetail));
    assert(/not broken/.test(view.statusDetail));
    assert.deepStrictEqual(view.buttons, ['Next', 'Skip', 'Redo', 'Finish']);
    app.watcherObserve(w, 'A.f', '0', '1', '11:00:04');
    view = app.watcherView(w, { fields: 10, ifaces: 3, available: 2, pollMs: 250 });
    assert.strictEqual(view.status, 'found');
    assert.strictEqual(view.statusTitle, 'FOUND IT');
    assert(/1 signal\(s\) changed/.test(view.statusDetail));
    assert(/tap Next/.test(view.statusDetail));
    assert.strictEqual(view.changedHeader, 'What changed:');
    assert(/A\.f: 0 -> 1/.test(view.lines[0]), view.lines[0]);
    /* prompt/detail fit the flush-left 1600x520 panel at drawn sizes */
    app.WATCH_ACTIONS.forEach(function (a) {
        assert(app.wrapLine(a.label, 36, 1552).length <= 1, a.label);
        assert(app.wrapLine(a.detail, 20, 1552).length <= 3, a.detail);
    });
});

test('done screen notes mechanical tilt if only non-tilt steps changed', function () {
    const w = app.createWatcher();
    app.watcherBegin(w, {}, '12:00:00');
    app.watcherEnd(w, '12:00:04', false); // 2L tilt: quiet
    app.watcherBegin(w, {}, '12:00:05');
    app.watcherEnd(w, '12:00:09', false); // 2R tilt: quiet
    app.watcherBegin(w, { 'Cargo.f': '0' }, '12:00:10');
    app.watcherObserve(w, 'Cargo.f', '0', '1', '12:00:12');
    app.watcherEnd(w, '12:00:15', false); // 3L fold: FOUND
    for (let i = 3; i < app.WATCH_ACTIONS.length; i++) {
        app.watcherBegin(w, {}, '12:01:0' + i);
        app.watcherEnd(w, '12:01:1' + i, true);
    }
    const view = app.watcherView(w, { fields: 10, ifaces: 3, available: 2, pollMs: 250 });
    assert.strictEqual(view.status, 'found');
    assert(/FOUND IT in 1 of 3 steps/.test(view.statusTitle), view.statusTitle);
    assert(/tilt may be mechanical/.test(view.statusTitle), view.statusTitle);
    assert(/FOUND - 1 signal\(s\) changed/.test(view.lines[2]), view.lines[2]);
});

test('flush-left full-width layout constants match BMW Messages 8.28.0', function () {
    assert.strictEqual(app.LAYOUT.fallbackLeft, 0);
    assert.strictEqual(app.LAYOUT.canvasW, 1600);
    const L = app.computeLayout({ x: 84, y: 46, right: 1580, bottom: 520, touchX: 0 }, 600);
    assert.strictEqual(L.x, 0, 'no left inset gap');
    assert.strictEqual(L.right, 1600, 'full width right edge');
    assert.strictEqual(L.w, 1600);
    assert.strictEqual(L.barX, 0);
    assert.strictEqual(L.barW, 1600);
    assert.strictEqual(L.panelX, 0);
    assert.strictEqual(L.panelW, 1600);
    assert.strictEqual(L.touchX, 0);
    assert.strictEqual(L.fill, true);
    /* 8 buttons + padding + gaps fill exact bar width 1600 */
    const totalW = L.barPad * 2 + L.buttonW * 8 + L.barGap * 7;
    assert(Math.abs(totalW - 1600) < 1e-6, 'totalW ' + totalW);
});

test('diag page 1 carries watcher summary, still 2 pages capped', function () {
    const probe = app.probeScan(catalog);
    const pages = app.diagPages({
        speed: 0, speedAge: '0s', gear: 'P', gearAge: '0s', connected: true,
        gateReasons: ['operation not verified'], rawGear: 'x',
        iface: { proxy: 'live', comfort: 'live' }, probe: probe, probeError: null,
        live: { changes: [], positions: {},
            watcher: { records: 2, lastLabel: 'Record/Stop',
                lastChanges: 3 } },
        imageInfo: 'v11'
    });
    assert.strictEqual(pages.length, 2);
    const p1 = pages[0].lines.map(function (l) { return l.t; }).join('\n');
    assert(/Watcher: 2 session\(s\)/.test(p1), p1);
    assert(/SEAT_WATCHER_SESSION/.test(p1), p1);
    pages.forEach(function (pg) {
        assert(pg.lines.length <= app.DIAG.maxLines, pg.title);
    });
});

test('watcher false-positive regression: startup churn, EntryPoint, 0->0 never FOUND', function () {
    const s = app.createRecordSession();
    assert.strictEqual(app.recordView(s, { fields: 20, ifaces: 5, available: 4 }).mode, 'idle');
    assert.deepStrictEqual(app.recordView(s, {}).buttons, ['Record', 'Back to diag', 'Close']);

    /* Start recording at t=10000 with 1500ms settle window */
    app.recordStart(s, {
        'de.bmw.infotainment.hmi.entrypoint.EntryPoint.configText': '0',
        'SeatCommandProxyCtrl.seatProxySeatOperationStatus': '{"state":"IDLE"}'
    }, '12:00:00', 10000, { settleMs: 1500 });
    assert.strictEqual(s.settled, false);
    assert.strictEqual(app.recordView(s, {}, 10200).status, 'settling');
    assert(/SETTLING BASELINE/.test(app.recordView(s, {}, 10200).statusTitle));

    /* Startup churn during settling window must be absorbed silently */
    assert.strictEqual(app.recordObserve(s, 'de.bmw.body.seat.SeatTargetAdjustment.targetAdjustmentSeat', '(not seen)', '{"pos":0}', '12:00:00', 10300), null);
    assert.strictEqual(app.recordObserve(s, 'de.bmw.body.seat.SeatTargetAdjustment.targetAdjustmentSeat', '{"pos":0}', '{"pos":1}', '12:00:00', 10700), null);
    assert.strictEqual(app.recordObserve(s, 'de.bmw.body.seat.SeatTargetAdjustment.targetAdjustmentSeat', '{"pos":1}', '{"pos":0}', '12:00:01', 11000), null);

    /* After settling at t=12000: EntryPoint spam (0->0 x622, x726, x518) + late initial snapshot */
    for (let i = 0; i < 622; i++) {
        assert.strictEqual(app.recordObserve(s, 'de.bmw.infotainment.hmi.entrypoint.EntryPoint.configText', '0', '0', '12:00:02', 12000 + i), null);
    }
    for (let i = 0; i < 726; i++) {
        assert.strictEqual(app.recordObserve(s, 'de.bmw.infotainment.hmi.entrypoint.EntryPoint.previewIcon', '0', '0', '12:00:03', 13000 + i), null);
    }
    for (let i = 0; i < 518; i++) {
        assert.strictEqual(app.recordObserve(s, 'de.bmw.infotainment.hmi.entrypoint.EntryPoint.previewText', 0, 0, '12:00:04', 14000 + i), null);
    }
    /* EntryPoint changing values too must stay completely excluded */
    assert.strictEqual(app.recordObserve(s, 'de.bmw.infotainment.hmi.entrypoint.EntryPoint.configText', '0', '1', '12:00:05', 15000), null);
    /* Late initial snapshot of a real seat signal is absorbed into baseline, NOT FOUND */
    assert.strictEqual(app.recordObserve(s, 'de.bmw.cargo.TailgateSwitch.statusCargoButton', '(not seen)', '0', '12:00:05', 15100), null);
    /* Same-value 0->0 and duplicate poll on real seat signal are ignored */
    assert.strictEqual(app.recordObserve(s, 'de.bmw.cargo.TailgateSwitch.statusCargoButton', 0, '0', '12:00:05', 15200), null);
    assert.strictEqual(app.recordObserve(s, 'de.bmw.cargo.TailgateSwitch.statusCargoButton', '0', '0', '12:00:05', 15300), null);

    const waiting = app.recordView(s, {}, 15400);
    assert.strictEqual(waiting.status, 'waiting');
    assert(/RECORDING - WAITING/.test(waiting.statusTitle));
    assert.strictEqual(waiting.lines.length, 0);

    const emptySummary = app.recordStop(s, '12:00:06', 16000);
    assert.strictEqual(emptySummary.candidates.length, 0);
    assert(emptySummary.filtered.excluded > 1800, 'excluded=' + emptySummary.filtered.excluded);
    assert(emptySummary.filtered.settleChurn >= 2, 'settleChurn=' + emptySummary.filtered.settleChurn);
    assert(emptySummary.filtered.initialSnapshot >= 2, 'initialSnapshot=' + emptySummary.filtered.initialSnapshot);
    const doneEmpty = app.recordView(s, {}, 16000);
    assert.strictEqual(doneEmpty.mode, 'results');
    assert.strictEqual(doneEmpty.status, 'none');
    assert(/No real seat signal detected/.test(doneEmpty.statusTitle));
    assert(/mechanical/i.test(doneEmpty.statusDetail));
});

test('ONE-tap Record/Stop auto-diffs, ranks real seat candidates, and saves log', function () {
    const s = app.createRecordSession();
    app.recordStart(s, {
        'de.bmw.body.seat.SeatTargetAdjustment.targetAdjustmentSeat': '{"pos":0}',
        'de.bmw.cargo.TailgateSwitch.statusCargoButton': '0',
        'de.bmw.vehicle.DoorLatch.statusRearLeftLatch': '0',
        'SeatCommandProxyCtrl.seatProxySeatOperationStatus': '{"state":"IDLE"}'
    }, '14:00:00', 20000, { settleMs: 1000 });

    /* Real changes after settling (t >= 21000) */
    const o1 = app.recordObserve(s, 'de.bmw.vehicle.DoorLatch.statusRearLeftLatch', '0', '1', '14:00:02', 22000);
    assert(o1 && o1.event);
    /* Pulse on proxy: IDLE -> MOVING -> IDLE (distinct values >= 2) */
    assert(app.recordObserve(s, 'SeatCommandProxyCtrl.seatProxySeatOperationStatus', '{"state":"IDLE"}', '{"state":"MOVING"}', '14:00:02', 22100));
    /* Dedupe repeat MOVING */
    assert.strictEqual(app.recordObserve(s, 'SeatCommandProxyCtrl.seatProxySeatOperationStatus', '{"state":"MOVING"}', '{"state":"MOVING"}', '14:00:02', 22200), null);
    assert(app.recordObserve(s, 'SeatCommandProxyCtrl.seatProxySeatOperationStatus', '{"state":"MOVING"}', '{"state":"IDLE"}', '14:00:03', 23000));
    /* Persistent real seat target change -> should rank #1 */
    assert(app.recordObserve(s, 'de.bmw.body.seat.SeatTargetAdjustment.targetAdjustmentSeat', '{"pos":0}', '{"pos":100}', '14:00:03', 23100));
    /* Excluded EntryPoint chatter mixed in */
    assert.strictEqual(app.recordObserve(s, 'de.bmw.infotainment.hmi.entrypoint.EntryPoint.previewIcon', '0', '1', '14:00:03', 23200), null);

    const live = app.recordView(s, {}, 23300);
    assert.strictEqual(live.status, 'found');
    assert(/FOUND 3 SIGNAL/.test(live.statusTitle));
    assert.deepStrictEqual(live.buttons, ['Stop', 'Cancel']);

    const summary = app.recordStop(s, '14:00:04', 24000);
    assert.strictEqual(summary.candidates.length, 3);
    assert.strictEqual(summary.candidates[0].field, 'de.bmw.body.seat.SeatTargetAdjustment.targetAdjustmentSeat');
    assert.strictEqual(summary.candidates[0].persistent, true);
    assert(summary.candidates[0].score > summary.candidates[1].score);
    const proxy = summary.candidates.filter(function (c) { return /SeatCommandProxyCtrl/.test(c.field); })[0];
    assert(proxy && !proxy.persistent);
    assert(/pulse/.test(proxy.transition), 'pulse format: ' + proxy.transition);
    assert(!/0\s*->\s*0/.test(proxy.transition));

    const logLine = app.recordSessionLogLine(summary);
    assert(logLine.indexOf('SEAT_WATCHER_SESSION ') === 0);
    const parsed = JSON.parse(logLine.slice('SEAT_WATCHER_SESSION '.length));
    assert.strictEqual(parsed.candidates.length, 3);
    assert.strictEqual(parsed.durationMs, 4000);

    let written = '';
    const saved = app.saveRecordSessionLog(summary, {
        appendFileSync: function (p, data) { written += data; }
    }, '/mock/watcher-sessions.jsonl');
    assert.strictEqual(saved.saved, true);
    assert(written.startsWith('SEAT_WATCHER_SESSION '));
    assert(written.endsWith('\n'));

    /* Failing fs never throws */
    const failSave = app.saveRecordSessionLog(summary, {
        appendFileSync: function () { throw new Error('EROFS'); }
    }, '/ro/watcher-sessions.jsonl');
    assert.strictEqual(failSave.saved, false);

    const results = app.recordView(s, {}, 24000);
    assert.strictEqual(results.mode, 'results');
    assert.strictEqual(results.status, 'found');
    assert.deepStrictEqual(results.buttons, ['Record again', 'Back to diag', 'Close']);
    assert(results.lines.length === 3);
    assert(results.lines[0].startsWith('#1 [STATE '));
});

test('read-only, version 1.12.1, flush-left app.json and sources.json kit fork', function () {
    const src = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert(/supported: false/.test(src));
    assert(!/signals\.call\([^)]*(startSeatOperation|aliveSeatOperation|stopSeatOperation|setTargetPosition|cancelTargetPosition)/.test(src));
    assert(!/\.call\([^)]*seatAdjustment/.test(src));
    assert(src.includes('SEAT_WATCHER_CHANGE'));
    assert(src.includes('SEAT_WATCHER_SESSION'));
    assert(src.includes('CRASH_GUARD'));
    const appJson = JSON.parse(fs.readFileSync(
        path.join(__dirname, '..', 'app.json'), 'utf8'));
    assert.strictEqual(appJson.version, '1.12.1');
    assert.strictEqual(appJson.screens[0].fullscreen, true);
    assert.strictEqual(appJson.screens[0].fill, true);
    assert.strictEqual(appJson.screens[0].hmi, false);
    assert.strictEqual(appJson.screens[0].backArrow, false);
    assert.strictEqual(appJson.requires['mgu-render-id7-touch'], '1.4.0');
    const declared = JSON.stringify(appJson.signals);
    assert.strictEqual((declared.match(/:"w"/g) || []).length, 4, declared);

    const sources = JSON.parse(fs.readFileSync(
        path.join(__dirname, '..', '..', '..', 'sources.json'), 'utf8'));
    const entry = sources.local_apps.filter(function (a) { return a.id === 'matusov_seats'; })[0];
    assert(entry, 'matusov_seats missing from sources.json');
    assert.strictEqual(entry.kit_patch, 'patches/bmw-messages-kit.patch');
    assert.strictEqual(entry.kit_commit, 'f594ab61f417698146ca4214bbf6d1bf056ed2d1');
    assert(/v1\.12\.1/.test(entry.note), entry.note);
});

console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
