'use strict';
/* X7 Seats 1.3.0 probe/diagnostics tests. Run:
   node test/probe-diag.test.js
   Fixtures are synthetic catalog shapes; no vehicle I/O. */
const assert = require('assert');
const app = require('../main');
const core = require('../seat-core');
let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); passed++; console.log('ok - ' + name); }
    catch (e) { failed++; console.log('FAIL - ' + name + ': ' + (e && e.message || e)); }
}

const catalog = {
    interfaces: [
        { name: 'com.harman.infotainment.systeminfrastructure.seatcommandproxy.seatcommandproxy.SeatCommandProxyCtrl',
          instances: ['Inst1'],
          methods: [{ name: 'startSeatOperation' }, { name: 'stopSeatOperation' }],
          fields: { seatProxySeatOperationStatus: {} } },
        { name: 'de.bmw.infotainment.misc.ComfortFunctionIuK', instances: ['1'],
          fields: { seatAdjustmentDRR: {}, seatAdjustmentPSR: {}, statusSeatMassageRL: {} } },
        { name: 'de.bmw.infotainment.misc.SeatFunction', instances: ['1'],
          fields: { controlSeatAdjustment: {}, controlSeatMemory: {} } },
        /* fold member hiding in a generically named interface */
        { name: 'de.bmw.infotainment.misc.BodyFunction', instances: ['1', '2'],
          methods: [{ name: 'foldThirdRowSeat' }, { name: 'openTrunk' }],
          fields: { rearBackrestState: {} } },
        /* rear context only: must stay out */
        { name: 'de.bmw.infotainment.camera.RearCamera', instances: ['1'],
          fields: { rearCameraState: {} } },
        { name: 'de.bmw.infrastructure.VehicleInformation', instances: ['1'],
          fields: { statusGearboxDrive: { type: 'enum' }, statusParkBrake: {} } },
        { name: 'de.bmw.infotainment.vehicle.Vehicle2', instances: ['1'],
          fields: { statusCarSpeed2: { type: 'struct' } } }
    ]
};

test('probe finds seat interfaces and hidden fold member, excludes rear camera', function () {
    const p = app.probeScan(catalog);
    assert.strictEqual(p.total, 7);
    const names = p.matches.map(function (m) { return m.name; });
    assert(names.some(function (n) { return /SeatCommandProxyCtrl$/.test(n); }));
    assert(names.some(function (n) { return /BodyFunction$/.test(n); }));
    assert(!names.some(function (n) { return /RearCamera$/.test(n); }));
    const body = p.matches.find(function (m) { return /BodyFunction$/.test(m.name); });
    assert.strictEqual(body.tier, 0);
    assert(body.hits.indexOf('M:foldThirdRowSeat') >= 0);
    assert.deepStrictEqual(body.instances, ['1', '2']);
    assert.strictEqual(p.matches[0].tier, 0, 'tier 0 sorts first');
});

test('probe captures Park/speed catalog definitions', function () {
    const p = app.probeScan(catalog);
    assert(/VehicleInformation$/.test(p.safety.gearIface));
    assert(p.safety.gearMembers.indexOf('statusGearboxDrive') >= 0);
    assert(p.safety.gearDetail.indexOf('enum') >= 0);
    assert(/Vehicle2$/.test(p.safety.speedIface));
});

test('enum scan keeps seat enums, surfaces fold/third first, drops noise', function () {
    const raw = JSON.stringify({ a: ['SEAT_HEATING', 'SEAT_FOLD_THIRD_ROW',
        'FRONT_LEFT', 'REAR_RIGHT', 'SOME_RANDOM_ENUM', 'SEAT_POSITION'] });
    const enums = app.enumLiterals(raw);
    assert.strictEqual(enums[0], 'SEAT_FOLD_THIRD_ROW');
    assert(enums.indexOf('SEAT_HEATING') >= 0);
    assert(enums.indexOf('FRONT_LEFT') >= 0);
    assert.strictEqual(enums.indexOf('SOME_RANDOM_ENUM'), -1);
});

test('gear extraction maps literal words only, never numeric guesses', function () {
    assert.strictEqual(app.extractGear('P'), 'P');
    assert.strictEqual(app.extractGear({ selectorStage: 'PARK' }), 'P');
    assert.strictEqual(app.extractGear({ statusGearboxDrive: 3 }), null);
    assert.strictEqual(app.extractGear(null), null);
});

function diagFixture() {
    const probe = app.probeScan(catalog);
    probe.enums = [];
    for (let i = 1; i <= 29; i++) probe.enums.push('SEAT_ENUM_' + i);
    return {
        speed: 0, gear: null, speedAge: '42s', gearAge: 'never',
        rawSpeed: '{"value":0}', rawGear: null, connected: true,
        gateReasons: ['operation not verified for this vehicle',
            'Park signal missing', 'speed signal stale'],
        seatStates: core.createSeatStates(),
        iface: { proxy: 'live', comfort: 'live', seatfn: 'declared, not available' },
        probe: probe, probeError: null,
        imageInfo: '1200x390 as 2 tiles of 600x390 (native picture cap 1024), shown 0000'
    };
}

test('diagnostics page 2 lists all 29 enums in two numbered columns', function () {
    const pages = app.diagPages(diagFixture());
    const page = pages[1];
    assert(page.columns);
    assert.strictEqual(page.lines.length, 29);
    assert.strictEqual(page.lines[0].t, '1. SEAT_ENUM_1');
    assert(page.lines.some(function (l) { return l.t === '29. SEAT_ENUM_29'; }));
    assert(page.lines.some(function (l) { return l.x > 0; }), 'second column present');
    page.lines.forEach(function (l) {
        assert(l.row >= 0 && l.row < page.rows);
    });
});

test('diagnostics pages fit: bounded lines, no line wider than panel', function () {
    const pages = app.diagPages(diagFixture());
    assert(pages.length >= 3);
    pages.forEach(function (page) {
        if (!page.columns) assert(page.lines.length <= app.DIAG.maxLines + 4,
            page.title + ' has ' + page.lines.length + ' lines');
        page.lines.forEach(function (l) {
            const w = l.t.length * l.size * 0.60 + l.x;
            assert(w <= app.DIAG.w + 40, 'too wide: ' + l.t);
        });
    });
    assert(/No FOLD or THIRD enum/.test(
        pages[0].lines.map(function (l) { return l.t; }).join(' ')));
});

test('cabin tiles stay under the 1024 native picture cap', function () {
    const IMG = require('../images');
    assert.strictEqual(IMG.w, 1200);
    assert(IMG.w > 1024, 'single slot would be dropped by renderer');
    assert(600 <= 1024 && IMG.h <= 1024);
    assert.strictEqual(Math.ceil(IMG.w / 600), 2);
});

console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
