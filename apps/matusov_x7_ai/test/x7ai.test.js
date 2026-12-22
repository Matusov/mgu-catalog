'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const x7 = require('../main.js');

let passed = 0;
function test(name, fn) {
    fn();
    passed++;
    console.log('PASS ' + name);
}

// 1. app.json & icon checks
test('app.json metadata and read-only _optional signals', function () {
    const spec = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8'));
    assert.strictEqual(spec.id, 'matusov_x7_ai');
    assert.strictEqual(spec.title, 'X7 AI');
    assert.strictEqual(spec.version, '0.1.2');
    assert.strictEqual(x7.APP_VERSION, '0.1.2');
    assert.strictEqual(spec.internet, true);
    assert.deepStrictEqual(spec.requires, { 'mgu-render-id7-touch': '1.4.0' });
    assert.strictEqual(spec.screens[0].fill, true);
    assert.strictEqual(spec.screens[0].hmi, false);
    assert.strictEqual(spec.screens[0].backArrow, false);
    assert.ok(Array.isArray(spec.settings));

    const expectedManifest = {
        'de.bmw.infotainment.vehicle.Vehicle2': { statusCarSpeed2: 'rs' },
        'de.bmw.infrastructure.VehicleInformation': { statusGearboxDrive: 's', DataPowerTrain2: 's' },
        'de.bmw.infotainment.navigation.positioning.Positioning': { _instances: 'Main_Instance', currentLocation: 'rs' },
        'de.bmw.infotainment.GPSData': { GPSPositionCAN: 'rs' }
    };
    const ifaces = Object.keys(spec.signals).sort();
    assert.deepStrictEqual(ifaces, Object.keys(expectedManifest).sort());
    ifaces.forEach(function (iface) {
        const entry = spec.signals[iface];
        assert.ok(typeof entry._optional === 'string' && entry._optional.length > 0, iface + ' must be _optional');
        assert.strictEqual(entry._methods, undefined, iface + ' must not declare write methods');
        const actual = {};
        Object.keys(entry).forEach(function (k) {
            if (k === '_optional') return;
            actual[k] = entry[k];
            if (k[0] === '_') return;
            assert.ok(entry[k] === 'r' || entry[k] === 's' || entry[k] === 'rs',
                iface + '.' + k + ' must be read-only, got ' + entry[k]);
        });
        assert.deepStrictEqual(actual, expectedManifest[iface], iface + ' fields/modes mismatch');
    });

    const appJsonSrc = fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8');
    const removedTokens = [
        'statusEngineSpeed2',
        'statusEngineTemperature',
        'statusBattery2',
        'statusTyrePressure',
        'statusRangeTankStatus',
        'ExteriorTemperature',
        'de.bmw.infotainment.vehicle.CDS',
        'de.bmw.infotainment.kombi.KombiIF',
        'de.bmw.infotainment.vehicle.EnvironmentalInformation'
    ];
    removedTokens.forEach(function (tok) {
        assert.strictEqual(appJsonSrc.indexOf(tok), -1, 'app.json must not contain ' + tok);
    });
    const sigDefStr = JSON.stringify(x7.SIGNAL_DEFS);
    removedTokens.forEach(function (tok) {
        assert.strictEqual(sigDefStr.indexOf(tok), -1, 'SIGNAL_DEFS must not contain ' + tok);
    });
    assert.deepStrictEqual(
        x7.SIGNAL_DEFS.map(function (d) { return d.key; }),
        ['speed', 'gear', 'gps', 'gpsCan']
    );

    const png = fs.readFileSync(path.join(__dirname, '..', 'icon.png'));
    const b64 = fs.readFileSync(path.join(__dirname, '..', 'icon.png.b64'), 'utf8');
    assert.strictEqual(png.slice(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.ok(Buffer.from(b64, 'base64').equals(png), 'icon.png.b64 must decode identically to icon.png');
});

// 2. BMW Messages 8.34.7 UI parity, fonts, rail, pills
test('BMW Messages palette, Inter font registration, and rail geometry', function () {
    assert.strictEqual(x7.UI_THEME.railBg, '#11141a');
    assert.strictEqual(x7.UI_THEME.listBg, '#191d26');
    assert.strictEqual(x7.UI_THEME.chatBg, '#1f2430');
    assert.strictEqual(x7.M_EDGE_STOPS.length, 5);
    assert.deepStrictEqual(x7.M_BAR_COLORS, ['#22a2e8', '#1f44b8', '#d41f3a']);

    const rl = x7.railLayout({ x: 100, y: 46, right: 1600, bottom: 600 }, 88);
    assert.strictEqual(rl.railX, 0);
    assert.strictEqual(rl.railW, 88);
    assert.strictEqual(rl.left, 88);
    assert.strictEqual(rl.top, 46);
    assert.strictEqual(rl.bottom, 600);

    const opts = x7.makeTxtOpts('msg_med', 'msg_bold');
    assert.strictEqual(opts.label.left.font, 'msg_med');
    assert.strictEqual(opts.bold.center.font, 'msg_bold');
    assert.strictEqual(opts.bold.right.literal, true);

    const fdir = path.join(__dirname, '..', 'data', 'fonts');
    assert.ok(fs.existsSync(path.join(fdir, 'LICENSE-Inter.txt')));
    ['msg_med.json', 'msg_bold.json'].forEach(function (fn) {
        const j = JSON.parse(fs.readFileSync(path.join(fdir, fn), 'utf8'));
        assert.ok(Array.isArray(j.sizes) && j.sizes.length >= 3);
        assert.ok(String(j.source || '').indexOf('Inter') >= 0);
        assert.strictEqual('8212' in j.sizes[0].glyphs, true, fn + ' must include em-dash glyph');
    });

    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.ok(mainSrc.indexOf("fontsMod.register('msg_bold'") >= 0);
    assert.ok(mainSrc.indexOf("fontsMod.register('msg_med'") >= 0);

    // Relay status pill states
    assert.strictEqual(x7.relayPillState(true, false, false).label, 'Live');
    assert.strictEqual(x7.relayPillState(true, false, false).dot, '#30d158');
    assert.strictEqual(x7.relayPillState(false, false, false).label, 'Offline');
    assert.strictEqual(x7.relayPillState(false, true, false).label, 'Pair');
    assert.strictEqual(x7.relayPillState(false, false, true).label, 'Paused');
});

// 3. View navigation state machine
test('navView and backAction manage terminal, sensors, settings, and keypad overlay', function () {
    assert.deepStrictEqual(x7.VIEWS, ['terminal', 'sensors', 'settings']);
    const st = { activeView: 'terminal' };
    assert.strictEqual(x7.backAction(st), 'exit');
    assert.strictEqual(x7.navView(st, 'sensors'), 'sensors');
    assert.strictEqual(st.activeView, 'sensors');
    assert.strictEqual(x7.backAction(st), 'terminal');
    assert.strictEqual(x7.navView(st, 'settings'), 'settings');
    assert.strictEqual(st.activeView, 'settings');
    assert.strictEqual(x7.backAction(st), 'terminal');
    assert.strictEqual(x7.navView(st, 'invalid_view'), 'settings');
    assert.strictEqual(x7.navView(st, 'TERMINAL'), 'terminal');
    assert.strictEqual(st.activeView, 'terminal');
    assert.strictEqual(x7.backAction({ activeView: 'settings', keypad: { open: true } }), 'closeKeypad');
});

// 3b. Numeric keypad pure state machine & layout tests
test('numeric keypad state handles digits, delete, cancel, 8-digit enable, and pair results', function () {
    assert.strictEqual(x7.PAIR_CODE_LEN, 8);
    assert.strictEqual(x7.sanitizePairCode('12ab-34 567899'), '12345678');
    assert.strictEqual(x7.formatPairCode(''), '');
    assert.strictEqual(x7.formatPairCode('123'), '123');
    assert.strictEqual(x7.formatPairCode('12345678'), '1234 5678');

    let kp = x7.createKeypadState('');
    assert.strictEqual(kp.open, false);
    assert.strictEqual(kp.code, '');
    assert.strictEqual(x7.keypadCanPair(kp), false);

    // Closed keypad ignores input
    assert.strictEqual(x7.keypadPressDigit(kp, '5').code, '');

    kp = x7.openKeypad(kp);
    assert.strictEqual(kp.open, true);
    assert.strictEqual(x7.keypadCanPair(kp), false);

    // Enter non-digit ignored
    assert.strictEqual(x7.keypadPressDigit(kp, 'x').code, '');

    // Enter 7 digits -> Pair still disabled
    ['4', '8', '2', '9', '1', '0', '3'].forEach(function (d) {
        kp = x7.keypadPressDigit(kp, d);
    });
    assert.strictEqual(kp.code, '4829103');
    assert.strictEqual(x7.keypadCanPair(kp), false);

    // 8th digit enables Pair; 9th digit ignored
    kp = x7.keypadPressDigit(kp, '7');
    assert.strictEqual(kp.code, '48291037');
    assert.strictEqual(x7.keypadCanPair(kp), true);
    kp = x7.keypadPressDigit(kp, '9');
    assert.strictEqual(kp.code, '48291037');

    // Delete removes last digit and disables Pair
    kp = x7.keypadDelete(kp);
    assert.strictEqual(kp.code, '4829103');
    assert.strictEqual(x7.keypadCanPair(kp), false);

    // Re-enter 8th digit and simulate busy pairing (input blocked)
    kp = x7.keypadPressDigit(kp, '5');
    assert.strictEqual(x7.keypadCanPair(kp), true);
    kp = x7.keypadSetPairing(kp, true);
    assert.strictEqual(kp.busy, true);
    assert.strictEqual(x7.keypadCanPair(kp), false);
    assert.strictEqual(x7.keypadDelete(kp).code, '48291035');
    assert.strictEqual(x7.keypadPressDigit(kp, '1').code, '48291035');

    // Failure 403 -> stays open, clears busy, shows Wrong code, keeps code for edit
    kp = x7.keypadApplyPairResult(kp, false, 403);
    assert.strictEqual(kp.open, true);
    assert.strictEqual(kp.busy, false);
    assert.strictEqual(kp.code, '48291035');
    assert.strictEqual(kp.error, 'Wrong code');
    assert.strictEqual(x7.keypadCanPair(kp), true);

    // Typing delete clears error
    kp = x7.keypadDelete(kp);
    assert.strictEqual(kp.error, '');
    assert.strictEqual(kp.code, '4829103');

    // Other failure codes
    assert.strictEqual(x7.keypadApplyPairResult(kp, false, 503).error, 'Relay disabled');
    assert.strictEqual(x7.keypadApplyPairResult(kp, false, 429).error, 'Too many tries \u2014 wait');
    assert.strictEqual(x7.keypadApplyPairResult(kp, false, 0).error, 'Cannot reach LAN relay');
    assert.strictEqual(
        x7.keypadApplyPairResult(kp, false, 0, 'Cannot reach LAN relay: tried http://192.168.1.58:8791').error,
        'Cannot reach LAN relay: tried http://192.168.1.58:8791'
    );

    // Success clears code and closes overlay
    kp = x7.keypadApplyPairResult(kp, true, 200);
    assert.strictEqual(kp.open, false);
    assert.strictEqual(kp.code, '');
    assert.strictEqual(kp.error, '');
    assert.strictEqual(kp.busy, false);

    // Cancel closes overlay and clears error
    kp = x7.openKeypad(kp, '1234');
    kp = x7.keypadApplyPairResult(kp, false, 403);
    kp = x7.closeKeypad(kp);
    assert.strictEqual(kp.open, false);
    assert.strictEqual(kp.error, '');

    // savePairCode persists and clears pairCode in ctx.settings
    const store = {};
    const mock = { get: function (k) { return store[k]; }, set: function (k, v) { store[k] = v; } };
    assert.strictEqual(x7.savePairCode(mock, '1234-5678'), '12345678');
    assert.strictEqual(store.pairCode, '12345678');
    assert.strictEqual(x7.savePairCode(mock, ''), '');
    assert.strictEqual(store.pairCode, '');

    // Settings UI must no longer contain ctx.settings note text
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.strictEqual(mainSrc.indexOf('Set ctx.settings key'), -1, 'ctx.settings note text must be removed');
    assert.strictEqual(mainSrc.indexOf('PAIR CODE ENTRY'), -1, 'old static pair code entry note must be removed');

    // Keypad geometry fits both 1600x520 (panelH=474) and 1600x600 (panelH=554)
    [474, 554].forEach(function (ph) {
        const K = x7.computeKeypadLayout(88, 1600, 46, ph);
        assert.strictEqual(K.slots.length, 8);
        assert.strictEqual(K.keys.length, 12);
        assert.ok(K.modalY >= 46, 'modal top inside screen for panelH=' + ph);
        assert.ok(K.modalY + K.modalH <= 46 + ph, 'modal bottom inside screen for panelH=' + ph);
        assert.ok(K.pairBtn.y + K.pairBtn.h < K.modalY + K.modalH);
        const lastKey = K.keys[K.keys.length - 1];
        assert.ok(lastKey.y + lastKey.h < K.pairBtn.y, 'keypad keys must not overlap Pair button');
    });
});

// 4. Sensor cards formatting (3 proven cards, unknowns shown as —)
test('buildSensorCards renders 3 proven cards with em-dash for unknown values', function () {
    const emptySnap = x7.buildSnapshot({}, 1700000000000);
    const emptyCards = x7.buildSensorCards(emptySnap);
    assert.strictEqual(emptyCards.length, 3);
    assert.deepStrictEqual(
        emptyCards.map(function (c) { return c.key; }),
        ['speed', 'gear', 'gps']
    );
    emptyCards.forEach(function (c) {
        assert.strictEqual(c.value, '\u2014', c.key + ' unknown must show em-dash');
        assert.strictEqual(c.live, false);
    });
    assert.strictEqual(emptyCards[2].sub, 'Positioning/GPSData');

    const fullSnap = x7.buildSnapshot({
        speed: { speedVehicleCentreOfGravity: 68 },
        gear: { statusActualStageDrive: 4 },
        gps: { latitude: 398912345, longitude: -749212345, heading: 185.4, streetName: 'Main St' }
    }, 1700000000000);
    const liveCards = x7.buildSensorCards(fullSnap);
    assert.strictEqual(liveCards.length, 3);
    assert.strictEqual(liveCards[0].value, '68');
    assert.strictEqual(liveCards[0].unit, 'km/h');
    assert.strictEqual(liveCards[1].value, 'D');
    assert.strictEqual(liveCards[2].value, '39.891235,-74.921234');
    assert.strictEqual(liveCards[2].sub, 'Positioning/GPSData');
    liveCards.forEach(function (c) { assert.strictEqual(c.live, true); });
});

// 5. Simplified bg-theme module checks
test('bgTheme supports Default/Color modes, wheel, sliders, and layout', function () {
    const bt = x7.bgTheme;
    assert.deepStrictEqual(bt.BG_MODE_IDS, ['default', 'color']);
    const store = {};
    const mock = { get: function (k) { return store[k]; }, set: function (k, v) { store[k] = v; } };
    bt.saveBgSettings(mock, { mode: 'color', color: '#22AAFF', darkness: 45, blur: 60 });
    const loaded = bt.loadBgSettings(mock);
    assert.strictEqual(loaded.mode, 'color');
    assert.strictEqual(loaded.color, '#22aaff');
    assert.strictEqual(loaded.darkness, 45);
    assert.strictEqual(loaded.blur, 60);
    assert.strictEqual(bt.bgActiveKey({ mode: 'default' }), null);
    assert.ok(bt.bgActiveKey(loaded).indexOf('color|#22aaff|') === 0);

    const tile = bt.generateColorTileRgba(24, 16, 4);
    assert.strictEqual(tile.length, 24 * 16 * 4);
    const wheel = bt.generateColorWheelRgba(32);
    assert.strictEqual(wheel.length, 32 * 32 * 4);
    const bg = bt.generateColorModeBgRgba(24, 12, '#1c5fd4', 30);
    assert.strictEqual(bg.length, 24 * 12 * 4);

    const L = bt.computeSettingsLayout(88, 1600, 46, 554);
    assert.strictEqual(L.tiles.length, 2);
    assert.ok(L.wheel.size >= 112);
    assert.ok(L.darknessSlider.w >= 140);
    assert.strictEqual(bt.sliderPercentAtX(L.darknessSlider.x + L.darknessSlider.w / 2, L.darknessSlider), 50);
    const pt = bt.wheelPointForColor('#ff0000', 70);
    assert.ok(pt.x > 0);
});

// 6. Snapshot decoding tests
test('buildSnapshot empty keeps unknowns null and lists all missing and available', function () {
    const snap = x7.buildSnapshot({}, 1700000000000);
    assert.deepStrictEqual(x7.SNAPSHOT_KEYS, ['speed', 'gear', 'gps']);
    assert.strictEqual(snap.ts, 1700000000000);
    assert.strictEqual(snap.version, '0.1.2');
    assert.strictEqual(snap.readOnly, true);
    assert.strictEqual(snap.speedKmh, null);
    assert.strictEqual(snap.gear, null);
    assert.strictEqual(snap.gps, null);
    assert.deepStrictEqual(snap.present, []);
    assert.deepStrictEqual(snap.missing, ['speed', 'gear', 'gps']);
    assert.ok(snap.scales && snap.scales.speed && snap.scales.gear && snap.scales.gps);
    assert.deepStrictEqual(snap.available, [
        { key: 'speed', iface: 'de.bmw.infotainment.vehicle.Vehicle2', fields: ['statusCarSpeed2'], present: false },
        { key: 'gear', iface: 'de.bmw.infrastructure.VehicleInformation', fields: ['statusGearboxDrive', 'DataPowerTrain2'], present: false },
        { key: 'gps', iface: 'de.bmw.infotainment.navigation.positioning.Positioning', fields: ['currentLocation'], present: false },
        { key: 'gpsCan', iface: 'de.bmw.infotainment.GPSData', fields: ['GPSPositionCAN'], present: false }
    ]);
});

test('buildSnapshot decodes verified BMW speed/gear/GPS signals', function () {
    const raw = {
        speed: { speedVehicleCentreOfGravity: 42 },
        gear: { statusActualStageDrive: 4 },
        gps: { latitude: 398912345, longitude: -749212345, heading: 185.4, streetName: 'Main St' }
    };
    const snap = x7.buildSnapshot(raw, 1234);
    assert.strictEqual(snap.speedKmh, 42);
    assert.strictEqual(snap.gear, 'D');
    assert.strictEqual(snap.gps.source, 'positioning');
    assert.ok(Math.abs(snap.gps.lat - 39.891235) < 0.0001);
    assert.ok(Math.abs(snap.gps.lon - (-74.921235)) < 0.0001);
    assert.strictEqual(snap.gps.headingDeg, 185.4);
    assert.strictEqual(snap.gps.street, 'Main St');
    assert.deepStrictEqual(snap.present, ['speed', 'gear', 'gps']);
    assert.deepStrictEqual(snap.missing, []);
    assert.deepStrictEqual(
        snap.available.map(function (a) { return [a.key, a.present]; }),
        [['speed', true], ['gear', true], ['gps', true], ['gpsCan', false]]
    );
    assert.ok(typeof snap.raw.speed === 'string');
    const summary = x7.formatSnapshotSummary(snap);
    assert.ok(summary.indexOf('spd=42km/h') >= 0);
    assert.ok(summary.indexOf('gear=D') >= 0);
    assert.ok(summary.indexOf('gps=39.891235,-74.921234') >= 0);
    assert.ok(summary.indexOf('3/3') >= 0);
});

test('decodeSpeed and decodeGear handle sentinels and DataPowerTrain2', function () {
    assert.strictEqual(x7.decodeSpeed({ speedVehicleCentreOfGravity: 0 }), 0);
    assert.strictEqual(x7.decodeSpeed({ speedVehicleCentreOfGravity: 65535 }), null);
    assert.strictEqual(x7.decodeSpeed({ speedVehicleCentreOfGravity: -5 }), null);
    assert.strictEqual(x7.decodeSpeed({ speedVehicleCentreOfGravity: 999 }), null);

    assert.strictEqual(x7.decodeGear({ statusActualStageDrive: 1 }), 'P');
    assert.strictEqual(x7.decodeGear({ statusActualStageDrive: 2 }), 'R');
    assert.strictEqual(x7.decodeGear({ statusActualStageDrive: 3 }), 'N');
    assert.strictEqual(x7.decodeGear({ statusGearSelectionDrive: 1 }), 'N');
    assert.strictEqual(x7.decodeGear({ statusGearSelectionDrive: 2 }), 'R');
    assert.strictEqual(x7.decodeGear({ statusGearSelectionDrive: 3 }), 'P');
    assert.strictEqual(x7.decodeGear({ statusGearSelectionDrive: 4 }), null);
    assert.strictEqual(x7.decodeGear({ statusGearSelectionDrive: 8 }), 'D');
    assert.strictEqual(x7.decodeGear({ statusGearSelectionDrive: '_3' }), 'D');
});

test('GPSData CAN fallback formula matches alexcluster-plus.patch', function () {
    const latRaw = Math.round((39.89 * 3600 + 2147483.648) / 0.001);
    const lonRaw = Math.round((-74.92 * 3600 + 2147483.648) / 0.001);
    const snap = x7.buildSnapshot({
        gpsCan: { statusGPSLatitudeCAN: latRaw, statusGPSLongitudeCAN: lonRaw }
    }, 555);
    assert.strictEqual(snap.gps.source, 'gpsCan');
    assert.ok(Math.abs(snap.gps.lat - 39.89) < 0.0001);
    assert.ok(Math.abs(snap.gps.lon - (-74.92)) < 0.0001);
    assert.deepStrictEqual(snap.present, ['gps']);
    assert.deepStrictEqual(snap.missing, ['speed', 'gear']);
    assert.deepStrictEqual(
        snap.available.map(function (a) { return [a.key, a.present]; }),
        [['speed', false], ['gear', false], ['gps', false], ['gpsCan', true]]
    );
    assert.strictEqual(x7.parseGpsCanFix({ statusGPSLatitudeCAN: 4294967295, statusGPSLongitudeCAN: lonRaw }), null);
    assert.strictEqual(x7.parseGpsCanFix({ statusGPSLatitudeCAN: 2147483647, statusGPSLongitudeCAN: lonRaw }), null);
});

// 7. Terminal wrapping tests
test('wrapTerminalLine preserves role prefix, indents continuations, breaks long words', function () {
    const rows = x7.wrapTerminalLine('you', 'hello world this is a test line', 18);
    assert.ok(rows.length >= 2);
    assert.strictEqual(rows[0].role, 'you');
    assert.strictEqual(rows[0].prefix, 'you> ');
    assert.strictEqual(rows[0].cont, false);
    assert.strictEqual(rows[1].prefix, '    ');
    assert.strictEqual(rows[1].cont, true);
    rows.forEach(function (r) {
        assert.ok((r.prefix + r.text).length <= 18, 'wrapped line exceeds width: ' + r.prefix + r.text);
    });

    const longWord = x7.wrapTerminalLine('x7', 'AAAAAAAAAAAAAAAAAAAAAAAAAAAA', 14);
    assert.ok(longWord.length >= 3);
    assert.strictEqual(longWord[0].prefix, 'x7> ');
    assert.strictEqual(longWord[1].prefix, '    ');

    const multi = x7.wrapTerminalLine('badrole', 'line1\nline2', 40);
    assert.strictEqual(multi.length, 2);
    assert.strictEqual(multi[0].prefix, 'sys> ');
    assert.strictEqual(multi[1].prefix, '    ');
});

// 8. Queue apply, dedupe, probe, and 50-line cap tests
test('applyQueueItems sorts, dedupes, extracts probes, and caps lines at 50', function () {
    const initial = { lines: [], lastId: 5 };
    const batch = [
        { id: 4, type: 'say', role: 'x7', text: 'stale duplicate', ts: 10 },
        { id: 5, type: 'say', role: 'x7', text: 'already seen', ts: 11 },
        { id: 8, type: 'say', role: 'you', text: 'status?', ts: 14 },
        { id: 7, type: 'probe', role: 'sys', text: '', ts: 13 },
        { id: 7, type: 'probe', role: 'sys', text: '', ts: 13 },
        { id: 6, type: 'say', role: 'x7', text: 'connected', ts: 12 }
    ];
    const res = x7.applyQueueItems(initial, batch, 50);
    assert.strictEqual(res.state.lastId, 8);
    assert.strictEqual(res.linesAdded, 3);
    assert.strictEqual(res.probes.length, 1);
    assert.strictEqual(res.probes[0].id, 7);
    assert.strictEqual(res.state.lines[0].text, 'connected');
    assert.strictEqual(res.state.lines[0].role, 'x7');
    assert.strictEqual(res.state.lines[1].role, 'sys');
    assert.ok(res.state.lines[1].text.indexOf('probe #7') >= 0);
    assert.strictEqual(res.state.lines[2].text, 'status?');
    assert.strictEqual(res.state.lines[2].role, 'you');

    let many = [];
    for (let i = 10; i < 80; i++) {
        many.push({ id: i, type: 'say', role: 'x7', text: 'msg ' + i, ts: i });
    }
    const capped = x7.applyQueueItems(res.state, many, 50);
    assert.strictEqual(capped.state.lines.length, 50);
    assert.strictEqual(capped.state.lastId, 79);
    assert.strictEqual(capped.state.lines[0].text, 'msg 30');
    assert.strictEqual(capped.state.lines[49].text, 'msg 79');
});

// 9. LAN candidates, endpoint order & settings persistence
test('LAN URL defaults, normalizeLanUrl, and lanCandidates order/dedupe', function () {
    assert.strictEqual(x7.DEFAULT_LAN_URL, 'http://192.168.1.58:8791');
    assert.strictEqual(x7.SETTINGS_KEYS.lanUrl, 'x7_lan_url');
    assert.deepStrictEqual(x7.LAN_URL_CANDIDATES, [
        'http://192.168.1.58:8791',
        'http://Alexs-Mac-mini.local:8791',
        'http://192.168.1.177:8791'
    ]);

    assert.strictEqual(x7.normalizeLanUrl('http://192.168.1.58:8791/'), 'http://192.168.1.58:8791');
    assert.strictEqual(x7.normalizeLanUrl(' 192.168.1.58 '), 'http://192.168.1.58:8791');
    assert.strictEqual(x7.normalizeLanUrl('192.168.1.99:9000/'), 'http://192.168.1.99:9000');
    assert.strictEqual(x7.normalizeLanUrl('https://relay.example.local:8443/'), 'https://relay.example.local:8443');
    assert.strictEqual(x7.normalizeLanUrl('ftp://192.168.1.58:8791'), '');
    assert.strictEqual(x7.normalizeLanUrl(''), '');
    assert.strictEqual(x7.normalizeLanUrl(null), '');

    // Default candidates when no custom URL given
    assert.deepStrictEqual(x7.lanCandidates(''), [
        'http://192.168.1.58:8791',
        'http://Alexs-Mac-mini.local:8791',
        'http://192.168.1.177:8791'
    ]);

    // Custom URL placed first
    assert.deepStrictEqual(x7.lanCandidates('http://192.168.1.200:8791/'), [
        'http://192.168.1.200:8791',
        'http://192.168.1.58:8791',
        'http://Alexs-Mac-mini.local:8791',
        'http://192.168.1.177:8791'
    ]);

    // Dedupe when custom matches an existing candidate (including trailing slash / case)
    assert.deepStrictEqual(x7.lanCandidates('http://192.168.1.177:8791/'), [
        'http://192.168.1.177:8791',
        'http://192.168.1.58:8791',
        'http://Alexs-Mac-mini.local:8791'
    ]);
    assert.deepStrictEqual(x7.lanCandidates('http://alexs-mac-mini.local:8791'), [
        'http://alexs-mac-mini.local:8791',
        'http://192.168.1.58:8791',
        'http://192.168.1.177:8791'
    ]);
    assert.deepStrictEqual(x7.lanCandidates('http://192.168.1.58:8791'), [
        'http://192.168.1.58:8791',
        'http://Alexs-Mac-mini.local:8791',
        'http://192.168.1.177:8791'
    ]);

    assert.strictEqual(x7.lanHostLabel('http://192.168.1.58:8791'), '192.168.1.58');
    assert.strictEqual(x7.lanHostLabel('http://Alexs-Mac-mini.local:8791'), 'Alexs-Mac-mini.local');
    assert.strictEqual(x7.lanHostLabel(''), '192.168.1.58');
});

test('endpointOrder prefers HTTPS public URL with LAN fallback', function () {
    const o1 = x7.endpointOrder('https://example.ts.net/x7/', 'http://192.168.1.58:8791/', '');
    assert.strictEqual(o1[0].name, 'public');
    assert.strictEqual(o1[0].url, 'https://example.ts.net/x7');
    assert.strictEqual(o1[1].name, 'lan');
    assert.strictEqual(o1[1].url, 'http://192.168.1.58:8791');

    const o2 = x7.endpointOrder('https://example.ts.net/x7', 'http://192.168.1.58:8791', 'lan');
    assert.strictEqual(o2[0].name, 'lan');
    assert.strictEqual(o2[0].url, 'http://192.168.1.58:8791');
    assert.strictEqual(o2[1].name, 'public');

    const o3 = x7.endpointOrder('http://insecure.example', 'http://192.168.1.58:8791', '');
    assert.strictEqual(o3.length, 1);
    assert.strictEqual(o3[0].name, 'lan');
    assert.strictEqual(o3[0].url, 'http://192.168.1.58:8791');

    const o4 = x7.endpointOrder('', '', '');
    assert.strictEqual(o4.length, 1);
    assert.strictEqual(o4[0].url, 'http://192.168.1.58:8791');
});

test('loadState/saveState round-trips lines, lastId, token, publicUrl, lanUrl, and bg', function () {
    const store = {};
    const mockSettings = {
        get: function (k) { return store[k]; },
        set: function (k, v) { store[k] = v; }
    };
    const st = {
        lines: [{ id: 1, role: 'x7', text: 'hello', ts: 100 }],
        lastId: 1,
        token: 'tok-placeholder-123',
        publicUrl: 'https://example.ts.net/relay',
        lanUrl: 'http://192.168.1.58:8791/',
        lastEndpoint: 'public',
        bg: { mode: 'color', color: '#1c5fd4', darkness: 52, blur: 28 }
    };
    x7.saveState(mockSettings, st);
    assert.strictEqual(store.x7_lan_url, 'http://192.168.1.58:8791');
    store.pairCode = '12345678';
    const loaded = x7.loadState(mockSettings);
    assert.strictEqual(loaded.lastId, 1);
    assert.strictEqual(loaded.token, 'tok-placeholder-123');
    assert.strictEqual(loaded.publicUrl, 'https://example.ts.net/relay');
    assert.strictEqual(loaded.lanUrl, 'http://192.168.1.58:8791');
    assert.strictEqual(loaded.pairCode, '12345678');
    assert.strictEqual(loaded.lastEndpoint, 'public');
    assert.strictEqual(loaded.lines.length, 1);
    assert.strictEqual(loaded.lines[0].text, 'hello');
    assert.strictEqual(loaded.bg.mode, 'color');
    assert.strictEqual(loaded.bg.color, '#1c5fd4');
    assert.strictEqual(loaded.bg.darkness, 52);
    assert.strictEqual(loaded.bg.blur, 28);

    store.x7_lines = '{bad json';
    const broken = x7.loadState(mockSettings);
    assert.deepStrictEqual(broken.lines, []);
});

console.log('ALL ' + passed + ' x7ai tests passed');
