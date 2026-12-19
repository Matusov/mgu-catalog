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
            serviceId: 20499,
            methods: {
                cancelTargetPosition: { id: 4, inputDataRef:
                    'de.bmw.body.seattypes.SeatTypes.ConsumerIdType' },
                setTargetPosition: { id: 2, returnType: 'UInt16', inputDataRef:
                    'de.bmw.body.seattypes.SeatTypes.ConsumerIdType' },
                getCurrentPosition: { id: 1 }
            },
            fields: { targetAdjustmentSeat: { getter: { id: 3 }, notifier: { id: 32769 }, dataRef:
                'de.bmw.body.seattypes.SeatTypes.TargetAdjustmentSeatTypeStruct' } },
            events: { statusTargetAdjustmentSeat: { id: 32770, dataRef:
                'de.bmw.body.seattypes.SeatTypes.StatusTargetAdjustmentSeatStruct' } }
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
        'de.bmw.infrastructure.display.PassengerDisplayControl': {
            fields: {
                controlPaDi: { getter: { id: 1 }, setter: { id: 2 },
                    dataRef: 'de.bmw.infrastructuretypes.InfrastructureTypes.ControlPaDiWrapper' },
                statusPaDi: { notifier: { id: 32769 },
                    dataRef: 'de.bmw.infrastructuretypes.InfrastructureTypes.StatusPaDiWrapper' }
            }
        }
    },
    instanceIDs: {
        'de.bmw.body.seat.SeatTargetAdjustment': { SeatTargetAdjustmentInst1: 1 },
        'de.bmw.infrastructure.VehicleInformation': { '1': 1 },
        'de.bmw.infrastructure.display.PassengerDisplayControl': { '1': 1 },
        'de.bmw.infotainment.vehicle.Vehicle2': { '1': 1 }
    },
    datatypes: {
        'de.bmw.infrastructuretypes.InfrastructureTypes.ControlPaDiFolding': {
            type: 'enum', items: { BUTTONPRESSED: 4, FOLD: 1, FUNKTIONSSCHNITTSTELLE: 2 } },
        'de.bmw.infrastructuretypes.InfrastructureTypes.ControlPaDiWrapper': {
            type: 'struct', members: [
                { name: 'folding', dataRef: 'de.bmw.infrastructuretypes.InfrastructureTypes.ControlPaDiFolding' },
                { name: 'entertainmentMode', dataRef: 'de.bmw.infrastructuretypes.InfrastructureTypes.ControlPaDiEntertainmentMode' },
                { name: 'iconicExperienceMode', dataRef: 'de.bmw.infrastructuretypes.InfrastructureTypes.ControlPaDiIconicExperienceMode' } ] },
        'de.bmw.infrastructuretypes.InfrastructureTypes.StatusPaDiWrapper': {
            type: 'struct', members: [
                { name: 'folding', dataRef: 'de.bmw.infrastructuretypes.InfrastructureTypes.ControlPaDiFolding' } ] },
        'de.bmw.body.seattypes.SeatTypes.ConsumerIdType': {
            type: 'enum', items: { CARINGCAR: 19, CARSHARING: 20,
                DRIVINGEXPERIENCEMODE: 17, HARDBUTTON: 13, HARDBUTTONDRIVER: 14 } },
        'de.bmw.body.seattypes.SeatTypes.TargetAdjustmentCommandType': {
            type: 'enum', items: { START: 1, STOP: 2 } },
        'de.bmw.body.seattypes.SeatTypes.TargetAdjustmentSeatTypeStruct': {
            type: 'struct', members: [
                { name: 'clientID', dataRef: 'de.bmw.body.seattypes.SeatTypes.ConsumerIdType' },
                { name: 'clientPriority', dataRef: 'de.bmw.body.seattypes.SeatTypes.TargetAdjustmentPriorityType' } ] },
        'de.bmw.body.seattypes.SeatTypes.StatusTargetAdjustmentSeatStruct': {
            type: 'struct', members: [
                { name: 'commandTargetAdjustment', dataRef: 'de.bmw.body.seattypes.SeatTypes.TargetAdjustmentCommandType' },
                { name: 'reached', dataRef: 'x.TargetReachedType' } ] },
        'x.SeatMovementType': { type: 'enum', items: { SEAT_TILT_UP: 3, SEAT_TILT_DOWN: 4 } },
        'x.MirrorFoldEnum': { type: 'enum', items: { MIRROR_FOLDED: 1 } }
    }
};

test('probe parses real shape, targets first, noise excluded', function () {
    const p = app.probeScan(catalog);
    assert.strictEqual(p.total, 7);
    assert.strictEqual(p.datatypeCount, 9);
    const names = p.matches.map(function (m) { return m.name; });
    assert(names.slice(0,2).indexOf('de.bmw.body.seat.SeatTargetAdjustment') >= 0, names.join(','));
    assert(!names.some(function (n) { return /Mirror|Folder/.test(n); }), names.join(','));
    const sta = p.matches.filter(function (m) { return /SeatTargetAdjustment/.test(m.name); })[0];
    assert.deepStrictEqual(sta.instances, ['SeatTargetAdjustmentInst1']);
    assert.strictEqual(sta.serviceId, 20499);
    assert(sta.methods.some(function (m) { return m.name === 'getCurrentPosition'; }));
    assert(sta.methods.some(function (m) {
        return m.name === 'setTargetPosition' && /UInt16/.test(m.detail) &&
            /enum ConsumerIdType/.test(m.detail);
    }), JSON.stringify(sta.methods));
    assert.strictEqual(p.padiOwners[0].name,'de.bmw.infrastructure.display.PassengerDisplayControl');
    const proxy = p.matches.filter(function (m) { return /SeatCommandProxyCtrl/.test(m.name); })[0];
    assert(proxy && proxy.methods.length === 3 && proxy.fields.length === 1);
});

test('usages find who references ControlPaDiFolding', function () {
    const p = app.probeScan(catalog);
    assert(p.usages.some(function (u) {
        return /PassengerDisplayControl\.F:controlPaDi -> .*ControlPaDiWrapper \[set get\]/.test(u);
    }), p.usages.join(' | '));
    assert(p.usages.some(function (u) {
        return /PassengerDisplayControl\.F:statusPaDi -> .*StatusPaDiWrapper \[notify\]/.test(u);
    }), p.usages.join(' | '));
    const t = p.types.filter(function (x) { return /ControlPaDiFolding$/.test(x.name); })[0];
    assert(t && /BUTTONPRESSED=4, FOLD=1, FUNKTIONSSCHNITTSTELLE=2/.test(t.detail), t && t.detail);
    const w = p.types.filter(function (x) { return /ControlPaDiWrapper$/.test(x.name); })[0];
    assert(w && /ControlPaDiEntertainmentMode/.test(w.detail) &&
        /ControlPaDiIconicExperienceMode/.test(w.detail), w && w.detail);
});

test('enums are seat/PaDi only, with values, no mirror noise', function () {
    const p = app.probeScan(catalog);
    const flat = p.enums.map(function (e) { return e.name + ' ' + e.items.join(','); }).join(' ');
    assert(/BUTTONPRESSED=4/.test(flat), flat);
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
        speed: 0, speedAge: '0s', gear: 'P', gearAge: '0s', connected: true,
        gateReasons: ['operation not verified for this vehicle', 'Park signal missing'],
        rawGear: 'none yet', rawSpeed: '{"speedVehicleCentreOfGravity":0}',
        seatStates: states,
        iface: { proxy: 'live', comfort: 'live', seatfn: 'declared, not available' },
        probe: probe, probeError: null,
        live: { padiAvail: 'available', targetAvail: 'available',
            controlPaDi: '{"folding":"FOLD"}', statusPaDi: '{"folding":1}',
            targetField: '{"clientID":"HARDBUTTON"}',
            targetStatus: '{"commandTargetAdjustment":"START"}',
            proxyStatus: '{"seatOperationState":"IDLE"}',
            positions: { 0: '{"statusResponse":"OK","seatAxisList":[]}',
                4: '{"statusResponse":"OK","seatAxisList":[1]}',
                5: '{"statusResponse":"OK","seatAxisList":[2]}' },
            changes: ['13:10:00 statusPaDi baseline {"folding":1}',
                '13:11:00 statusPaDi -> {"folding":4}'] },
        imageInfo: '1200x390 as 2 tiles of 600x390, shown 0000'
    };
}

test('diagnostics capped at 2 pages: proxy live first, then target live', function () {
    const pages = app.diagPages(diagState(app.probeScan(catalog)));
    assert.strictEqual(pages.length, 2, 'pages ' + pages.length);
    assert(/1\/2: SeatCommandProxy live/.test(pages[0].title), pages[0].title);
    assert(/2\/2: SeatTargetAdjustment live/.test(pages[1].title), pages[1].title);
    const p1 = pages[0].lines.map(function (l) { return l.t; }).join('\n');
    const p2 = pages[1].lines.map(function (l) { return l.t; }).join('\n');
    assert(/proxyStatus: \{"seatOperationState":"IDLE"\}/.test(p1), p1);
    assert(/startSeatOperation/.test(p1) && /aliveSeatOperation/.test(p1) &&
        /stopSeatOperation/.test(p1), p1);
    assert(/PaDi owner: PassengerDisplayControl/.test(p1), p1);
    assert(/controlPaDi:/.test(p1) && /statusPaDi:/.test(p1), p1);
    assert(/13:11:00 statusPaDi/.test(p1), p1);
    assert(/BUTTONPRESSED=4/.test(p1) && /FUNKTIONSSCHNITTSTELLE=2/.test(p1), p1);
    assert(/ONE-SHOT:/.test(p1) && /Verdict:/.test(p1), p1);
    assert(/SeatTargetAdjustment/.test(p2) && /getCurrentPosition/.test(p2), p2);
    assert(/setTargetPosition/.test(p2) && /cancelTargetPosition/.test(p2), p2);
    assert(/CARINGCAR=19/.test(p2) && /HARDBUTTONDRIVER=14/.test(p2), p2);
    assert(/targetAdjustmentSeat: \{"clientID":"HARDBUTTON"\}/.test(p2), p2);
    assert(/statusTargetAdjustmentSeat: /.test(p2), p2);
    assert(/getCurrentPosition \(0-5\): 0=/.test(p2) && /4=/.test(p2) && /5=/.test(p2), p2);
    assert(/proxyStatus: /.test(p2), p2);
    /* live values lead page 2, before any static member list */
    assert(p2.indexOf('targetAdjustmentSeat:') < p2.indexOf('setTargetPosition'), p2);
    assert(p2.indexOf('getCurrentPosition (0-5):') < p2.indexOf('setTargetPosition'), p2);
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
    assert(/BUTTONPRESSED=4/.test(all));
    assert(/Gate:/.test(all));
    assert(!/MIRROR_FOLDED/.test(all));
});

test('diagnostics stays 2 pages even with huge probe results', function () {
    const probe = app.probeScan(catalog);
    for (let i = 0; i < 30; i++)
        probe.types.push({ name: 'x.ConsumerIdType' + i,
            detail: 'enum ConsumerIdType{A=1, B=2, C=3, D=4, E=5, F=6}' });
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
    assert(/READ-ONLY ONE-SHOT/.test(all), all);
    const p2lines = pages[1].lines.map(function (l) { return l.t; }).join('\n');
    assert(/targetAdjustmentSeat: /.test(p2lines), p2lines);
    assert(/getCurrentPosition \(0-5\):/.test(p2lines), p2lines);
    assert(/proxyStatus: /.test(p2lines), p2lines);
});

test('diagnostics without probe still renders summary', function () {
    const d = diagState(null); d.probeError = 'ENOENT';
    const pages = app.diagPages(d);
    assert.strictEqual(pages.length, 1);
    assert(/Catalog read failed/.test(pages[0].lines.map(function (l) { return l.t; }).join(' ')));
});

test('broad probe finds German-named fold candidate in generic interface', function () {
    const c2 = JSON.parse(JSON.stringify(catalog));
    c2.interfaces['de.bmw.body.comfort.GenericComfort'] = {
        serviceId: 12345,
        fields: { sitzkomfortDritteReihe: { getter: { id: 1 }, setter: { id: 2 },
            dataRef: 'de.bmw.body.comforttypes.UmklappEnum' } },
        methods: { ladebodenMaxSpace: { id: 3 } }
    };
    c2.datatypes['de.bmw.body.comforttypes.UmklappEnum'] = {
        type: 'enum', items: { UMKLAPPEN: 1, AUFKLAPPEN: 2 } };
    const p = app.probeScan(c2);
    assert(p.bodyIfaces.indexOf('de.bmw.body.comfort.GenericComfort') >= 0,
        p.bodyIfaces.join(','));
    assert(p.candidates.some(function (c) {
        return c.member === 'sitzkomfortDritteReihe' && /set/.test(c.flags);
    }), JSON.stringify(p.candidates));
    assert(p.candidates.some(function (c) {
        return c.member === 'ladebodenMaxSpace' && c.kind === 'M';
    }));
    assert(p.enums.some(function (e) { return /UmklappEnum/.test(e.name); }));
    const pages = app.diagPages(diagState(p));
    const all = pages.map(function (pg) {
        return pg.lines.map(function (l) { return l.t; }).join('\n');
    }).join('\n');
    assert(/ONE-SHOT:/.test(all), all);
    assert.strictEqual(pages.length, 2);
});


test('one-shot dumps generic writable names regardless of regex', function () {
    const c2 = JSON.parse(JSON.stringify(catalog));
    c2.interfaces['de.bmw.body.comfort.GenericComfort'] = {
        serviceId: 12345,
        fields: { requestAction: { getter: { id: 1 }, setter: { id: 2 },
            dataRef: 'de.bmw.body.comforttypes.UmklappEnum' },
            statusComfortState: { getter: { id: 3 }, notifier: { id: 4 } } },
        methods: { executeCommand: { id: 5, input: { name: 'action',
            dataRef: 'de.bmw.body.comforttypes.UmklappEnum' } },
            triggerFunction: { id: 6 } }
    };
    c2.interfaces['de.bmw.infotainment.misc.ComfortFunctionIuK'] = {
        serviceId: 777,
        fields: { seatAdjustmentDRR: { setter: { id: 1 } },
            statusSeatMassageRL: { getter: { id: 2 }, notifier: { id: 3 } } }
    };
    c2.instanceIDs['de.bmw.body.comfort.GenericComfort'] = { '1': 1 };
    c2.datatypes['de.bmw.body.comforttypes.UmklappEnum'] = {
        type: 'enum', items: { UMKLAPPEN: 1, AUFKLAPPEN: 2 } };
    const p = app.probeScan(c2);
    const os = p.oneShot;
    assert(os.writable.some(function (w) { return w.member === 'requestAction' && w.kind === 'F'; }));
    assert(os.writable.some(function (w) { return w.member === 'executeCommand' && w.kind === 'M'; }));
    assert(os.writable.some(function (w) { return w.member === 'triggerFunction'; }));
    assert(os.writable.some(function (w) { return w.member === 'seatAdjustmentDRR'; }));
    assert(os.writable.some(function (w) { return w.member === 'setTargetPosition'; }));
    assert(os.writable.some(function (w) { return w.member === 'startSeatOperation'; }));
    const ex = os.writable.filter(function (w) { return w.member === 'executeCommand'; })[0];
    assert.strictEqual(ex.serviceId, 12345);
    assert.strictEqual(ex.id, 5);
    assert.deepStrictEqual(ex.instances, { '1': 1 });
    assert(/UMKLAPPEN=1/.test(ex.params.join(' ')), ex.params.join(' '));
    assert(os.outsideCount > 0 && !/NO_WRITABLE/.test(os.verdict), os.verdict);
    assert.strictEqual(os.top5.length, 5);
    assert(os.liveWatch.some(function (w) {
        return /GenericComfort/.test(w.iface) &&
            w.fields.indexOf('statusComfortState') >= 0;
    }), JSON.stringify(os.liveWatch));
    assert(os.liveWatch.some(function (w) {
        return /SeatTargetAdjustment/.test(w.iface) &&
            (w.broadcasts || []).indexOf('statusTargetAdjustmentSeat') >= 0;
    }), JSON.stringify(os.liveWatch));
    const lines = app.oneShotLogLines(p);
    assert(lines.every(function (l) { return l.indexOf('ONE_SHOT_SEAT_PROBE ') === 0; }));
    assert(lines.some(function (l) { return /writable .*executeCommand/.test(l) && /UMKLAPPEN=1/.test(l); }));
    assert(lines.some(function (l) { return /verdict /.test(l); }));
    const pages = app.diagPages(diagState(p));
    const p1 = pages[0].lines.map(function (l) { return l.t; }).join('\n');
    assert(p1.indexOf('ONE-SHOT:') < p1.indexOf('proxyStatus:'), p1);
    assert(/Top1 /.test(p1) && /Verdict:/.test(p1), p1);
    assert(pages[0].lines.length <= app.DIAG.maxLines);
});

test('one-shot verdict when nothing writable outside proxy/target', function () {
    const p = app.probeScan(catalog);
    /* catalog fixture: writable only in SeatTargetAdjustment +
       SeatCommandProxyCtrl (+ PaDi setter, which is outside) */
    const c2 = JSON.parse(JSON.stringify(catalog));
    delete c2.interfaces['de.bmw.infrastructure.display.PassengerDisplayControl']
        .fields.controlPaDi.setter;
    const p2 = app.probeScan(c2);
    assert.strictEqual(p2.oneShot.outsideCount, 0, JSON.stringify(p2.oneShot.writable));
    assert.strictEqual(p2.oneShot.verdict, 'NO_WRITABLE_SEAT_FOLD_EXPOSED');
    const pages = app.diagPages(diagState(p2));
    const all = pages.map(function (pg) {
        return pg.lines.map(function (l) { return l.t; }).join('\n');
    }).join('\n');
    assert(/NO_WRITABLE_SEAT_FOLD_EXPOSED/.test(all), all);
    assert(p.oneShot.writableCount > 0);
});

test('no pre-sort caps: late entries survive sorting', function () {
    const c2 = JSON.parse(JSON.stringify(catalog));
    for (let i = 0; i < 250; i++) {
        const fields = {};
        fields['sitzNoise' + i] = { getter: { id: 1 },
            dataRef: 'x.SitzNoiseType' };
        c2.interfaces['de.bmw.body.noise.Iface' + i] = { fields: fields };
    }
    c2.interfaces['zzz.late.LateSeat'] = {
        fields: { sitzkomfortDritteReihe: { getter: { id: 1 }, setter: { id: 2 } } }
    };
    const p = app.probeScan(c2);
    assert(p.candidates.length > 160, 'candidates ' + p.candidates.length);
    assert(p.candidates.some(function (c) {
        return c.member === 'sitzkomfortDritteReihe';
    }), 'late candidate dropped');
    assert(p.usages.length > 80, 'usages ' + p.usages.length);
});

console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);

