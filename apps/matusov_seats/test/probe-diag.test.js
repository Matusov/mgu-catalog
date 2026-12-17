'use strict';
/* Probe + diagnostics tests against the REAL master catalog shape:
   {interfaces, instanceIDs, datatypes}. Dec 17 car evidence baked in:
   ControlPaDiFolding datatype, SeatTargetAdjustment interface,
   mirror/folder noise that must be excluded, event-only gear. */
const assert = require('assert');
const app = require('../main.js');
const core = require('../seat-core.js');

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); passed++; console.log('ok - ' + name); }
    catch (e) { failed++; console.log('FAIL - ' + name + ': ' + e.message); }
}

const catalog = {
    interfaces: {
        'de.bmw.body.seat.SeatTargetAdjustment': {
            serviceId: 1234,
            methods: { startTargetAdjustment: { id: 7, inputDataRef:
                'de.bmw.body.seattypes.SeatTypes.TargetAdjustmentSeatTypeStruct' } },
            fields: { statusTargetAdjustment: { notifier: { id: 9 }, dataRef:
                'de.bmw.body.seattypes.SeatTypes.StatusTargetAdjustmentSeatStruct' } },
            events: {}
        },
        'com.harman.infotainment.systeminfrastructure.seatcommandproxy.seatcommandproxy.SeatCommandProxyCtrl': {
            methods: { startSeatOperation: { id: 1 }, aliveSeatOperation: { id: 2 },
                stopSeatOperation: { id: 3 } },
            fields: { seatProxySeatOperationStatus: { getter: { id: 4 }, notifier: { id: 5 },
                dataRef: 'x.SeatOperationSchedule' } }
        },
        'de.bmw.bodytypes.BodyTypes.ControlExteriorMirrorFoldingMirror_3': {
            fields: { mirrorFolded: { getter: { id: 1 } } }
        },
        'de.bmw.messaging.FolderType': { fields: { folderId: { getter: { id: 1 } } } },
        'de.bmw.infrastructure.VehicleInformation': {
            fields: {
                statusGearboxDrive: { notifier: { id: 11 }, dataRef: 'x.GearboxDriveStruct' },
                DataPowerTrain2: { notifier: { id: 12 }, dataRef: 'x.DataPowerTrain2Struct' },
                statusParkingBrake: { getter: { id: 13 }, notifier: { id: 14 },
                    dataRef: 'x.ParkingBrakeEnum' }
            }
        },
        'de.bmw.infotainment.vehicle.Vehicle2': {
            fields: { statusCarSpeed2: { getter: { id: 1 }, notifier: { id: 2 },
                dataRef: 'x.SpeedStruct' } }
        },
        'de.bmw.body.PaDiControl': {
            fields: { controlPaDiFolding: { getter: { id: 1 }, setter: { id: 2 },
                notifier: { id: 3 },
                dataRef: 'de.bmw.infrastructuretypes.InfrastructureTypes.ControlPaDiFolding' } }
        }
    },
    instanceIDs: {
        'de.bmw.body.seat.SeatTargetAdjustment': { SeatTargetAdjustmentInst1: 1 },
        'de.bmw.infrastructure.VehicleInformation': { '1': 1 },
        'de.bmw.infotainment.vehicle.Vehicle2': { '1': 1 }
    },
    datatypes: {
        'de.bmw.infrastructuretypes.InfrastructureTypes.ControlPaDiFolding': {
            type: 'enum', items: { PADI_FOLD_IN: 1, PADI_FOLD_OUT: 2 } },
        'de.bmw.body.seattypes.SeatTypes.TargetAdjustmentSeatTypeStruct': {
            type: 'struct', members: [
                { name: 'seatPosition', dataRef: 'x.SeatPosition' },
                { name: 'target', dataRef: 'x.SeatMovementType' } ] },
        'de.bmw.body.seattypes.SeatTypes.StatusTargetAdjustmentSeatStruct': {
            type: 'struct', members: [ { name: 'reached', dataRef: 'x.TargetReachedType' } ] },
        'x.SeatMovementType': { type: 'enum', items: { SEAT_TILT_UP: 3, SEAT_TILT_DOWN: 4 } },
        'x.MirrorFoldEnum': { type: 'enum', items: { MIRROR_FOLDED: 1 } }
    }
};

test('probe parses real shape, targets first, noise excluded', function () {
    const p = app.probeScan(catalog);
    assert.strictEqual(p.total, 7);
    assert.strictEqual(p.datatypeCount, 5);
    const names = p.matches.map(function (m) { return m.name; });
    assert(names.slice(0,2).indexOf('de.bmw.body.seat.SeatTargetAdjustment') >= 0, names.join(','));
    assert(!names.some(function (n) { return /Mirror|Folder/.test(n); }), names.join(','));
    const sta = p.matches.filter(function (m) { return /SeatTargetAdjustment/.test(m.name); })[0];
    assert.deepStrictEqual(sta.instances, ['SeatTargetAdjustmentInst1']);
    assert.strictEqual(sta.methods[0].name, 'startTargetAdjustment');
    assert(/struct TargetAdjustmentSeatTypeStruct\{seatPosition:SeatPosition/.test(
        sta.methods[0].detail), sta.methods[0].detail);
    const proxy = p.matches.filter(function (m) { return /SeatCommandProxyCtrl/.test(m.name); })[0];
    assert(proxy && proxy.methods.length === 3 && proxy.fields.length === 1);
});

test('usages find who references ControlPaDiFolding', function () {
    const p = app.probeScan(catalog);
    assert(p.usages.some(function (u) {
        return /PaDiControl\.F:controlPaDiFolding -> .*ControlPaDiFolding/.test(u);
    }), p.usages.join(' | '));
    const t = p.types.filter(function (x) { return /ControlPaDiFolding/.test(x.name); })[0];
    assert(t && /PADI_FOLD_IN=1/.test(t.detail), t && t.detail);
});

test('enums are seat/PaDi only, with values, no mirror noise', function () {
    const p = app.probeScan(catalog);
    const flat = p.enums.map(function (e) { return e.name + ' ' + e.items.join(','); }).join(' ');
    assert(/PADI_FOLD_OUT=2/.test(flat), flat);
    assert(/SEAT_TILT_UP=3/.test(flat), flat);
    assert(!/MIRROR_FOLDED/.test(flat), flat);
});

test('park candidates list getter fields, gear detail event-only', function () {
    const p = app.probeScan(catalog);
    assert(p.park.some(function (s) { return /statusParkingBrake get notify/.test(s); }),
        p.park.join(' | '));
    assert.deepStrictEqual(p.safety.gearInstances, ['1']);
    assert(/statusGearboxDrive: notify/.test(p.safety.gearDetail[0]), p.safety.gearDetail[0]);
    assert(p.safety.gearFields.indexOf('DataPowerTrain2') >= 0);
});

test('gear parsing uses verified stage/selection mappings', function () {
    assert.strictEqual(app.extractGear({ statusActualStageDrive: 1 }, 0), 'P');
    assert.strictEqual(app.extractGear({ statusActualStageDrive: 4 }, 0), 'D');
    assert.strictEqual(app.extractGear({ statusActualStageDrive: 'R' }, 0), 'R');
    assert.strictEqual(app.extractGear({ statusGearSelectionDrive: 3 }, 0), 'P');
    assert.strictEqual(app.extractGear({ statusGearSelectionDrive: 7 }, 0), 'D');
    assert.strictEqual(app.extractGear({ statusGearSelectionDrive: 4 }, 0), null);
    assert.strictEqual(app.extractGear({ nested: { statusActualStageDrive: 3 } }, 0), 'N');
    assert.strictEqual(app.extractGear(null, 0), null);
});

function diagState(probe) {
    const states = core.createSeatStates();
    return {
        speed: 0, speedAge: '0s', gear: null, gearAge: 'never', connected: true,
        gateReasons: ['operation not verified for this vehicle', 'Park signal missing'],
        rawGear: 'none yet', rawSpeed: '{"speedVehicleCentreOfGravity":0}',
        seatStates: states,
        iface: { proxy: 'live', comfort: 'live', seatfn: 'declared, not available' },
        probe: probe, probeError: null,
        imageInfo: '1200x390 as 2 tiles of 600x390, shown 0000'
    };
}

test('diagnostics capped at 2 pages: usages, then target+Park', function () {
    const pages = app.diagPages(diagState(app.probeScan(catalog)));
    assert.strictEqual(pages.length, 2, 'pages ' + pages.length);
    assert(/1\/2: PaDi usages/.test(pages[0].title), pages[0].title);
    assert(/2\/2: SeatTargetAdjustment \+ Park/.test(pages[1].title), pages[1].title);
    const p1 = pages[0].lines.map(function (l) { return l.t; }).join('\n');
    const p2 = pages[1].lines.map(function (l) { return l.t; }).join('\n');
    assert(/controlPaDiFolding -> .*ControlPaDiFolding \[set get notify\]/.test(p1), p1);
    assert(/SeatTargetAdjustment/.test(p2) && /startTargetAdjustment/.test(p2), p2);
    assert(/PADI_FOLD_IN=1/.test(p2), p2);
    assert(/statusParkingBrake/.test(p2), p2);
    pages.forEach(function (pg) {
        assert(pg.lines.length <= app.DIAG.maxLines,
            pg.title + ' has ' + pg.lines.length + ' lines');
        pg.lines.forEach(function (l) {
            assert(l.size >= 17, 'font too small ' + l.size);
            const w = (l.x || 0) + l.t.length * l.size * 0.60;
            assert(w <= app.DIAG.w + 1, 'line too wide: ' + l.t);
            assert(!l.columns, 'no column layout');
        });
    });
    const all = pages.map(function (pg) {
        return pg.title + '\n' + pg.lines.map(function (l) { return l.t; }).join('\n');
    }).join('\n');
    assert(/ControlPaDiFolding/.test(all));
    assert(/SeatTargetAdjustment/.test(all));
    assert(/PADI_FOLD_IN=1/.test(all));
    assert(/statusParkingBrake/.test(all));
    assert(!/MIRROR_FOLDED/.test(all));
});

test('diagnostics stays 2 pages even with huge probe results', function () {
    const probe = app.probeScan(catalog);
    for (let i = 0; i < 30; i++)
        probe.usages.push('Iface' + i + '.F:field' + i +
            ' -> de.bmw.infrastructuretypes.InfrastructureTypes.ControlPaDiFolding [get]');
    for (let i = 0; i < 20; i++)
        probe.park.push('de.bmw.X.field' + i + ' get notify enum ParkEnum{ON=1}');
    const sta = probe.matches.filter(function (m) {
        return /SeatTargetAdjustment/.test(m.name);
    })[0];
    for (let i = 0; i < 20; i++)
        sta.fields.push({ name: 'extraField' + i, detail: 'get struct Big{member:value}' });
    const pages = app.diagPages(diagState(probe));
    assert.strictEqual(pages.length, 2);
    pages.forEach(function (pg) {
        assert(pg.lines.length <= app.DIAG.maxLines, pg.title);
    });
    const all = pages.map(function (pg) {
        return pg.lines.map(function (l) { return l.t; }).join('\n');
    }).join('\n');
    assert(/more usages in app log/.test(all), all);
    assert(/more members in app log/.test(all), all);
});

test('diagnostics without probe still renders summary', function () {
    const d = diagState(null); d.probeError = 'ENOENT';
    const pages = app.diagPages(d);
    assert.strictEqual(pages.length, 1);
    assert(/Catalog read failed/.test(pages[0].lines.map(function (l) { return l.t; }).join(' ')));
});

console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
