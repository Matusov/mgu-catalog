'use strict';
/* 1.11.0 guided seat watcher: all seat-related sensors, labelled
   physical-button steps, action records with before->after.
   Read-only: supported stays false, no movement call exists. */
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
        /* generic interface: only the seat member is a sensor */
        'de.bmw.body.GenericBody': {
            fields: {
                statusSitzKlappDritteReihe: { getter: { id: 1 }, notifier: { id: 2 } },
                statusWindowPosition: { getter: { id: 3 }, notifier: { id: 4 } },
                statusByType: { getter: { id: 5 }, dataRef: 'x.SeatFoldStateType' }
            },
            events: { sitzStatusEvent: { id: 32770 }, windowEvent: { id: 32771 } }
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
        /* noise: mirror folding is not a seat sensor */
        'de.bmw.bodytypes.BodyTypes.ControlExteriorMirrorFoldingMirror_3': {
            fields: { mirrorFolded: { getter: { id: 1 }, notifier: { id: 2 } } }
        },
        'de.bmw.climate.Climate': {
            fields: { statusTemperature: { getter: { id: 1 }, notifier: { id: 2 } } }
        }
    },
    instanceIDs: {
        'de.bmw.body.GenericBody': { '1': 1, '2': 2 },
        'de.bmw.body.seat.SeatTargetAdjustment': { '1': 1 }
    },
    datatypes: {}
};

test('watch list covers ALL seat-related sensors, every instance', function () {
    const p = app.probeScan(catalog);
    const lw = p.oneShot.liveWatch;
    const find = function (re) { return lw.filter(function (w) { return re.test(w.iface); }); };
    assert(find(/SeatTargetAdjustment/).length === 1);
    assert(find(/SeatTargetAdjustment/)[0].fields.indexOf('targetAdjustmentSeat') >= 0);
    assert(find(/SeatTargetAdjustment/)[0].broadcasts.indexOf('statusTargetAdjustmentSeat') >= 0);
    assert(find(/SeatCommandProxyCtrl/)[0].fields.indexOf('seatProxySeatOperationStatus') >= 0);
    assert(find(/PassengerDisplayControl/)[0].fields.indexOf('statusPaDi') >= 0);
    assert(find(/ComfortFunctionIuK/)[0].fields.indexOf('statusSeatMassageRR') >= 0);
    /* setter-only member is never watched as a sensor */
    assert(find(/ComfortFunctionIuK/)[0].fields.indexOf('seatAdjustmentDRR') < 0);
    /* generic interface: seat members only, both instances */
    const generic = find(/GenericBody/);
    assert.strictEqual(generic.length, 2, JSON.stringify(generic));
    generic.forEach(function (g) {
        assert(g.fields.indexOf('statusSitzKlappDritteReihe') >= 0);
        assert(g.fields.indexOf('statusByType') >= 0, 'datatype-ref match');
        assert(g.fields.indexOf('statusWindowPosition') < 0);
        assert(g.broadcasts.indexOf('sitzStatusEvent') >= 0);
        assert(g.broadcasts.indexOf('windowEvent') < 0);
    });
    assert(!lw.some(function (w) { return /Mirror|Climate/.test(w.iface); }),
        JSON.stringify(lw));
    assert(p.oneShot.liveWatchFields > 8, 'fields ' + p.oneShot.liveWatchFields);
    const lines = app.oneShotLogLines(p);
    assert(lines.some(function (l) { return /seatSensorFields=\d+/.test(l); }));
});

test('watcher steps are labelled physical buttons', function () {
    assert.strictEqual(app.WATCH_ACTIONS.length, 6);
    const labels = app.WATCH_ACTIONS.map(function (a) { return a.label; });
    /* tilt first, plain language (Alex, Dec 19) */
    assert.strictEqual(labels[0], 'Tilt the LEFT 2nd-row seat');
    assert.strictEqual(labels[1], 'Tilt the RIGHT 2nd-row seat');
    assert.strictEqual(labels[2], 'Fold the LEFT 3rd-row seat');
    assert.strictEqual(labels[3], 'Fold the RIGHT 3rd-row seat');
    assert.strictEqual(labels[4], 'Raise the 3rd row back up');
    app.WATCH_ACTIONS.forEach(function (a) {
        assert(a.id && a.detail.length > 20, a.id);
    });
});

test('action record: label, timestamps, before->after per field', function () {
    const w = app.createWatcher();
    const cur = app.watcherBegin(w,
        { 'Proxy.status': '{"state":"IDLE"}', 'PaDi.statusPaDi': '{"folding":1}' },
        '10:00:00');
    assert.strictEqual(cur.label, 'Tilt the LEFT 2nd-row seat');
    /* no-op observation ignored */
    assert.strictEqual(app.watcherObserve(w, 'Proxy.status', 'x', 'x', '10:00:01'), null);
    app.watcherObserve(w, 'Proxy.status', '{"state":"IDLE"}', '{"state":"MOVING"}', '10:00:02');
    app.watcherObserve(w, 'Proxy.status', '{"state":"MOVING"}', '{"state":"DONE"}', '10:00:05');
    app.watcherObserve(w, 'New.field', '(not seen)', '{"folded":true}', '10:00:03');
    const rec = app.watcherEnd(w, '10:00:09', false);
    assert.strictEqual(rec.label, 'Tilt the LEFT 2nd-row seat');
    assert.strictEqual(rec.startedAt, '10:00:00');
    assert.strictEqual(rec.endedAt, '10:00:09');
    assert.strictEqual(rec.skipped, false);
    assert.strictEqual(rec.baselineFields, 2);
    assert.strictEqual(rec.changes.length, 2);
    const proxy = rec.changes.filter(function (c) { return c.field === 'Proxy.status'; })[0];
    /* collapsed: baseline before -> final after, count keeps repeats */
    assert.strictEqual(proxy.before, '{"state":"IDLE"}');
    assert.strictEqual(proxy.after, '{"state":"DONE"}');
    assert.strictEqual(proxy.count, 2);
    assert.strictEqual(proxy.firstAt, '10:00:02');
    assert.strictEqual(proxy.lastAt, '10:00:05');
    const line = app.watcherLogLine(rec);
    assert(line.indexOf('SEAT_WATCHER_ACTION ') === 0);
    const parsed = JSON.parse(line.slice('SEAT_WATCHER_ACTION '.length));
    assert.strictEqual(parsed.changes.length, 2);
    assert.strictEqual(w.phase, 'idle');
    assert.strictEqual(w.step, 1);
});

test('skip, empty step, and full run to done summary', function () {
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
    const view = app.watcherView(w, { fields: 42, ifaces: 9, available: 7 });
    assert.strictEqual(view.mode, 'done');
    assert.strictEqual(view.lines.length, 6);
    assert(/SKIPPED/.test(view.lines[0]), view.lines[0]);
    assert(/nothing changed/.test(view.lines[1]), view.lines[1]);
    assert.strictEqual(view.status, 'none');
    assert.strictEqual(view.statusTitle, 'Nothing found');
    assert(/Watching 42 fields on 9 interfaces \(7 available\)/.test(view.watchLine));
    assert.deepStrictEqual(view.buttons, ['Back to diag', 'Run again', 'Close']);
});

test('active prompt view shows step, instruction, live changes', function () {
    const w = app.createWatcher();
    app.watcherBegin(w, { 'A.f': '0' }, '11:00:00');
    let view = app.watcherView(w, { fields: 10, ifaces: 3, available: 2 });
    assert.strictEqual(view.mode, 'active');
    assert(/Step 1 of 6/.test(view.title), view.title);
    assert.strictEqual(view.prompt, 'Tilt the LEFT 2nd-row seat');
    assert.strictEqual(view.status, 'waiting');
    assert.strictEqual(view.statusTitle, 'Waiting...');
    assert(/Press the button below now/.test(view.statusDetail));
    assert.deepStrictEqual(view.buttons,
        ['Next', 'Skip', 'Redo', 'Finish']);
    app.watcherObserve(w, 'A.f', '0', '1', '11:00:04');
    view = app.watcherView(w, { fields: 10, ifaces: 3, available: 2 });
    assert.strictEqual(view.status, 'found');
    assert.strictEqual(view.statusTitle, 'FOUND IT');
    assert(/1 seat signal\(s\) changed/.test(view.statusDetail));
    assert(/tap Next/.test(view.statusDetail));
    assert.strictEqual(view.changedHeader, 'What changed:');
    assert(/A\.f: 0 -> 1/.test(view.lines[0]), view.lines[0]);
    /* prompt/detail fit the 1600x520 panel at drawn sizes */
    app.WATCH_ACTIONS.forEach(function (a) {
        assert(app.wrapLine(a.label, 36, 1484).length <= 1, a.label);
        assert(app.wrapLine(a.detail, 20, 1484).length <= 3, a.detail);
    });
});

test('done screen says FOUND IT plainly when a signal changed', function () {
    const w = app.createWatcher();
    app.watcherBegin(w, { 'A.f': '0' }, '12:00:00');
    app.watcherObserve(w, 'A.f', '0', '1', '12:00:03');
    app.watcherEnd(w, '12:00:06', false);
    for (let i = 1; i < app.WATCH_ACTIONS.length; i++) {
        app.watcherBegin(w, {}, '12:01:0' + i);
        app.watcherEnd(w, '12:01:1' + i, true);
    }
    const view = app.watcherView(w, { fields: 10, ifaces: 3, available: 2 });
    assert.strictEqual(view.status, 'found');
    assert.strictEqual(view.statusTitle, 'FOUND IT in 1 of 1 steps');
    assert(/Photo this screen/.test(view.statusDetail));
    assert(/FOUND - 1 signal\(s\) changed/.test(view.lines[0]), view.lines[0]);
    const idle = app.watcherView(app.createWatcher(),
        { fields: 10, ifaces: 3, available: 2 });
    assert(/tilt first/.test(idle.detail), idle.detail);
    assert(/FOUND IT/.test(idle.detail), idle.detail);
});

test('diag page 1 carries watcher summary, still 2 pages capped', function () {
    const probe = app.probeScan(catalog);
    const pages = app.diagPages({
        speed: 0, speedAge: '0s', gear: 'P', gearAge: '0s', connected: true,
        gateReasons: ['operation not verified'], rawGear: 'x',
        iface: { proxy: 'live', comfort: 'live' }, probe: probe, probeError: null,
        live: { changes: [], positions: {},
            watcher: { records: 6, lastLabel: 'Move the front passenger seat',
                lastChanges: 3 } },
        imageInfo: 'tiles'
    });
    assert.strictEqual(pages.length, 2);
    const p1 = pages[0].lines.map(function (l) { return l.t; }).join('\n');
    assert(/Watcher: 6 action\(s\)/.test(p1), p1);
    assert(/SEAT_WATCHER_ACTION/.test(p1), p1);
    pages.forEach(function (pg) {
        assert(pg.lines.length <= app.DIAG.maxLines, pg.title);
    });
});

test('read-only: supported false, no movement call in source', function () {
    const src = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert(/supported: false/.test(src));
    assert(!/signals\.call\([^)]*(startSeatOperation|aliveSeatOperation|stopSeatOperation|setTargetPosition|cancelTargetPosition)/.test(src));
    assert(!/\.call\([^)]*seatAdjustment/.test(src));
    const appJson = JSON.parse(fs.readFileSync(
        path.join(__dirname, '..', 'app.json'), 'utf8'));
    assert.strictEqual(appJson.version, '1.11.0');
    /* no writable signal declaration was added for the watcher:
       every declared field is read/notify except the pre-existing
       1.10.0 adjustment declarations, which stay unused */
    const declared = JSON.stringify(appJson.signals);
    /* exactly the 4 pre-existing 1.10.0 writable declarations, unused */
    assert.strictEqual((declared.match(/:"w"/g) || []).length, 4, declared);
});

console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
