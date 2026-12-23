'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const x7 = require('../main.js');

const tests = [];
let passed = 0;
function test(name, fn) {
    tests.push({ name: name, fn: fn });
}

// 1. app.json & icon checks
test('app.json metadata and read-only _optional signals', function () {
    const spec = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8'));
    assert.strictEqual(spec.id, 'matusov_x7_ai');
    assert.strictEqual(spec.title, 'X7 AI');
    assert.strictEqual(spec.version, '0.3.0');
    assert.strictEqual(x7.APP_VERSION, '0.3.0');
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

// 3. View navigation state machine (Sensors removed -> redirects to Status)
test('navView and backAction manage terminal, status, settings, sensors redirect, and keypad overlay', function () {
    assert.deepStrictEqual(x7.VIEWS, ['terminal', 'status', 'settings']);
    assert.strictEqual(x7.buildSensorCards, undefined, 'buildSensorCards must be removed');
    assert.strictEqual(x7.formatSensorValue, undefined, 'formatSensorValue must be removed');
    assert.strictEqual(x7.validView('sensors'), 'status');
    assert.strictEqual(x7.validView('SENSORS'), 'status');
    assert.strictEqual(x7.validView('unknown'), 'terminal');

    const st = { activeView: 'terminal' };
    assert.strictEqual(x7.backAction(st), 'exit');
    assert.strictEqual(x7.navView(st, 'status'), 'status');
    assert.strictEqual(st.activeView, 'status');
    assert.strictEqual(x7.backAction(st), 'terminal');
    assert.strictEqual(x7.navView(st, 'sensors'), 'status');
    assert.strictEqual(st.activeView, 'status');
    assert.strictEqual(x7.navView(st, 'settings'), 'settings');
    assert.strictEqual(st.activeView, 'settings');
    assert.strictEqual(x7.backAction(st), 'terminal');
    assert.strictEqual(x7.navView(st, 'invalid_view'), 'settings');
    assert.strictEqual(x7.navView(st, 'TERMINAL'), 'terminal');
    assert.strictEqual(st.activeView, 'terminal');
    assert.strictEqual(x7.backAction({ activeView: 'settings', keypad: { open: true } }), 'closeKeypad');

    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.strictEqual(mainSrc.indexOf('navSensors'), -1, 'navSensors must be removed');
    assert.strictEqual(mainSrc.indexOf('sideSensors'), -1, 'sideSensors must be removed');
    assert.strictEqual(mainSrc.indexOf("state.activeView === 'sensors'"), -1, 'sensors view branch must be removed');
    assert.ok(mainSrc.indexOf("state.activeView === 'status'") >= 0, 'status view branch must exist');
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

// 4. Status view model (replaces Sensors view)
test('buildStatusRows returns all required fields with host only and no token leak', function () {
    assert.strictEqual(x7.relayHostOnly('https://my-relay.ts.net:8443/x7poll?token=SECRET123'), 'my-relay.ts.net');
    assert.strictEqual(x7.relayHostOnly('http://192.168.1.58:8791/'), '192.168.1.58');
    const secretTok = 'SUPER_SECRET_TOKEN_VALUE_987654321';
    const snap = x7.buildSnapshot({
        speed: { speedVehicleCentreOfGravity: 68 },
        gear: { statusActualStageDrive: 4 }
    }, 1700000000000);
    const rows = x7.buildStatusRows({
        connected: true,
        token: secretTok,
        publicUrl: 'https://alex.ts.net/relay',
        lanUrl: 'http://192.168.1.58:8791',
        lastEndpoint: 'public',
        lastId: 42,
        lastCommand: 'scan #42 (basic)',
        lastResult: 'scan #42 ok 12KB'
    }, snap, {
        available: true,
        lease: { ip: '192.168.1.44', ssid: 'HomeWiFi', dns: ['192.168.1.1'] }
    });
    const byKey = {};
    rows.forEach(function (r) { byKey[r.key] = r.value; });
    assert.strictEqual(byKey.state, 'Live');
    assert.strictEqual(byKey.access, 'Node read-only');
    assert.strictEqual(byKey.relay, 'Paired \u00b7 alex.ts.net');
    assert.strictEqual(byKey.queue, 'last id #42');
    assert.strictEqual(byKey.lastCommand, 'scan #42 (basic)');
    assert.strictEqual(byKey.lastResult, 'scan #42 ok 12KB');
    assert.ok(byKey.signals.indexOf('speed, gear') >= 0);
    assert.ok(byKey.wifi.indexOf('HomeWiFi') >= 0 && byKey.wifi.indexOf('192.168.1.44') >= 0);
    assert.strictEqual(byKey.version, 'X7 AI 0.3.0');
    assert.ok(byKey.killSwitch.toLowerCase().indexOf('relay controlled') >= 0);
    assert.strictEqual(JSON.stringify(rows).indexOf(secretTok), -1, 'status rows must never contain token');

    const offRows = x7.buildStatusRows({ connected: false, token: '', lastId: 0 }, x7.buildSnapshot({}, 1), { available: false });
    const offByKey = {};
    offRows.forEach(function (r) { offByKey[r.key] = r.value; });
    assert.strictEqual(offByKey.state, 'Offline');
    assert.ok(offByKey.relay.indexOf('Unpaired') === 0);
    assert.strictEqual(offByKey.wifi, 'unavailable');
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
    assert.strictEqual(snap.version, '0.3.0');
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

// 8b. Scan command queue parsing & allowlisted profile
test('applyQueueItems handles scan commands, allowlists basic/full, ignores arbitrary shell text', function () {
    assert.strictEqual(x7.normalizeScanProfile('full'), 'full');
    assert.strictEqual(x7.normalizeScanProfile(' FULL '), 'full');
    assert.strictEqual(x7.normalizeScanProfile('basic'), 'basic');
    assert.strictEqual(x7.normalizeScanProfile('rm -rf /'), 'basic');
    assert.strictEqual(x7.normalizeScanProfile(''), 'basic');
    assert.strictEqual(x7.normalizeScanProfile(null), 'basic');

    const res = x7.applyQueueItems({ lines: [], lastId: 10 }, [
        { id: 10, type: 'scan', profile: 'full', ts: 100 }, // stale dup
        { id: 11, type: 'scan', text: 'rm -rf /; cat /etc/passwd', ts: 101 },
        { id: 12, type: 'scan', profile: 'full', text: 'uname -a && id', ts: 102 },
        { id: 12, type: 'scan', profile: 'full', ts: 102 } // dup in batch
    ], 50);
    assert.strictEqual(res.state.lastId, 12);
    assert.strictEqual(res.scans.length, 2);
    assert.deepStrictEqual(res.scans[0], { id: 11, ts: 101, profile: 'basic' });
    assert.deepStrictEqual(res.scans[1], { id: 12, ts: 102, profile: 'full' });
    assert.strictEqual(res.lastCommand, 'scan #12 (full)');
    assert.strictEqual(res.linesAdded, 2);
    assert.ok(res.state.lines[0].text.indexOf('scan #11 requested (basic)') >= 0);
    assert.strictEqual(res.state.lines[0].text.indexOf('passwd'), -1);
    assert.ok(res.state.lines[1].text.indexOf('scan #12 requested (full)') >= 0);
});

// 8c. Secrets redaction
test('redactSecrets strips tokens, keys, auth, VINs, long hex/base64, keeps LAN IPs', function () {
    const vin = '5UXCW8C09L9B12345';
    const hexTok = '0123456789abcdef0123456789abcdefdeadbeef';
    const b64Tok = 'AbCdEf1234567890GhIjKlMnOpQrStUvWxYz1234==';
    const input = [
        'Authorization: Bearer mySecretToken999',
        'Authorization: Basic dXNlcjpwYXNz',
        'token=abc123secret',
        'api_key: "sk-live-987654"',
        'password=supersecretpass',
        'VIN=' + vin,
        'digest=' + hexTok,
        'raw=' + b64Tok,
        'lan=192.168.1.58:8791',
        'path=/var/opt/public/oap/app.json'
    ].join(' ');
    const out = x7.redactSecrets(input);
    assert.strictEqual(out.indexOf('mySecretToken999'), -1);
    assert.strictEqual(out.indexOf('dXNlcjpwYXNz'), -1);
    assert.strictEqual(out.indexOf('abc123secret'), -1);
    assert.strictEqual(out.indexOf('sk-live-987654'), -1);
    assert.strictEqual(out.indexOf('supersecretpass'), -1);
    assert.strictEqual(out.indexOf(vin), -1);
    assert.strictEqual(out.indexOf(hexTok), -1);
    assert.strictEqual(out.indexOf(b64Tok), -1);
    assert.ok(out.indexOf('192.168.1.58:8791') >= 0, 'LAN IP should be preserved');
    assert.ok(out.indexOf('/var/opt/public/oap/app.json') >= 0, 'plain path should be preserved');

    const objOut = x7.redactSecrets({
        host: '192.168.1.58',
        token: 'never-show-this',
        nested: { password: 'hidden', msg: 'vin ' + vin }
    });
    assert.strictEqual(objOut.host, '192.168.1.58');
    assert.strictEqual(objOut.token, '[REDACTED]');
    assert.strictEqual(objOut.nested.password, '[REDACTED]');
    assert.strictEqual(objOut.nested.msg.indexOf(vin), -1);

    assert.strictEqual(x7.isSensitiveName('x7_token'), true);
    assert.strictEqual(x7.isSensitiveName('id_rsa'), true);
    assert.strictEqual(x7.isSensitiveName('secrets.json'), true);
    assert.strictEqual(x7.isSensitiveName('pair_code'), true);
    assert.strictEqual(x7.isSensitiveName('lease.json'), false);
    assert.strictEqual(x7.isSensitiveName('app.json'), false);
});

// 8d. child_process allowlist rejects arbitrary commands & caps output
test('runAllowedExec rejects arbitrary commands, caps output at 4KB, handles missing module', function () {
    const called = [];
    const mockCp = {
        execFile: function (file, args, opts, cb) {
            called.push({ file: file, args: args, opts: opts });
            assert.strictEqual(opts.shell, false);
            assert.ok(opts.timeout <= 1500);
            const big = new Array(3000).join('ok ') + 'token=leakme123';
            cb(null, big, '');
        }
    };
    return Promise.all([
        x7.runAllowedExec({ child_process: mockCp }, 'rm -rf /'),
        x7.runAllowedExec({ child_process: mockCp }, 'sh'),
        x7.runAllowedExec({ child_process: mockCp }, { id: 'id', args: ['-u'] }),
        x7.runAllowedExec({ child_process: mockCp }, { id: 'id', file: '/bin/sh' }),
        x7.runAllowedExec({ child_process: null }, 'id'),
        x7.runAllowedExec({ child_process: mockCp }, 'id')
    ]).then(function (results) {
        assert.strictEqual(results[0].status, 'rejected');
        assert.strictEqual(results[1].status, 'rejected');
        assert.strictEqual(results[2].status, 'rejected');
        assert.strictEqual(results[3].status, 'rejected');
        assert.strictEqual(results[4].status, 'unavailable');
        assert.strictEqual(results[5].status, 'ok');
        assert.strictEqual(results[5].truncated, true);
        assert.ok(Buffer.byteLength(results[5].stdout, 'utf8') <= 4096);
        assert.strictEqual(results[5].stdout.indexOf('leakme123'), -1);
        assert.strictEqual(called.length, 1, 'execFile must only be called once for valid allowlisted id');
        assert.strictEqual(called[0].file, 'id');
    });
});

// 8e. Full dependency-injected runSystemScan test
test('runSystemScan gathers identity, fs metadata, proc, network, signals, logs, commands with redaction', function () {
    const files = {
        '/run/mgu-uplink/lease.json': JSON.stringify({
            ip: '192.168.1.44',
            gateway: '192.168.1.1',
            dns: ['192.168.1.1'],
            ssid: 'HomeWiFi',
            token: 'should-be-dropped'
        }),
        '/etc/os-release': 'NAME="TestOS"\nVERSION="1.0"\n',
        '/proc/version': 'Linux version 4.14.0',
        '/app/app.json': '{"id":"matusov_x7_ai","version":"0.2.1"}',
        '/app/x7ai.log': '2026-12-22 ok token=secretLogTok vin=5UXCW8C09L9B12345\n',
        '/proc/100/cmdline': 'node\0main.js\0--token=cmdSecret\0',
        '/proc/100/status': 'Name:\tnode\nUid:\t1000\t1000\nVmRSS:\t24500 kB\n',
        '/proc/net/tcp': [
            '  sl  local_address rem_address   st tx_queue rx_queue',
            '   0: 0100007F:2257 00000000:0000 0A 00000000:00000000',
            '   1: 3A01A8C0:1F90 0101A8C0:9C40 01 00000000:00000000'
        ].join('\n'),
        '/proc/net/tcp6': [
            '  sl  local_address rem_address   st',
            '   0: 00000000000000000000000000000000:0050 00000000000000000000000000000000:0000 0A'
        ].join('\n')
    };
    const dirs = {
        '/app': ['app.json', 'x7ai.log', 'x7_token', 'sub'],
        '/app/sub': ['info.txt', 'deep'],
        '/app/sub/deep': ['too_deep.txt'],
        '/proc': ['100', 'self', 'version', 'net']
    };
    const mkStat = function (isDir, size, mode) {
        return {
            isDirectory: function () { return isDir; },
            isFile: function () { return !isDir; },
            isSymbolicLink: function () { return false; },
            size: size,
            mode: mode,
            mtimeMs: 1700000000000
        };
    };
    const mockFs = {
        readdirSync: function (p) {
            if (p in dirs) return dirs[p].slice();
            throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
        },
        lstatSync: function (p) {
            if (p in dirs) return mkStat(true, 0, 0o755);
            if (p in files) return mkStat(false, files[p].length, 0o644);
            return mkStat(false, 12, 0o644);
        },
        statSync: function (p) { return this.lstatSync(p); },
        readFileSync: function (p) {
            if (p in files) return files[p];
            throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
        }
    };
    const mockOs = {
        hostname: function () { return 'mgu-test'; },
        type: function () { return 'Linux'; },
        release: function () { return '4.14.0'; },
        uptime: function () { return 3600; },
        totalmem: function () { return 4000000000; },
        freemem: function () { return 2000000000; },
        loadavg: function () { return [0.1, 0.2, 0.3]; },
        networkInterfaces: function () {
            return { wlan0: [{ family: 'IPv4', address: '192.168.1.44', internal: false }] };
        }
    };
    const mockProc = {
        version: 'v8.17.0',
        platform: 'linux',
        arch: 'x64',
        pid: 100,
        cwd: function () { return '/app'; },
        getuid: function () { return 1000; },
        getgid: function () { return 1000; },
        env: { HOME: '/home/x7', SECRET_ENV_KEY: 'NEVER_EXPORT_VALUE' }
    };
    const mockCp = {
        execFile: function (file, args, opts, cb) {
            cb(null, file + ' ' + args.join(' ') + ' ok', '');
        }
    };

    return x7.runSystemScan({
        profile: 'full',
        appCwd: '/app',
        fsRoots: ['/app'],
        logRoots: ['/app'],
        rawSignals: { speed: { speedVehicleCentreOfGravity: 0 } },
        deps: { fs: mockFs, os: mockOs, process: mockProc, child_process: mockCp }
    }).then(function (report) {
        assert.strictEqual(report.kind, 'scan');
        assert.strictEqual(report.version, '0.3.0');
        assert.strictEqual(report.profile, 'full');
        assert.strictEqual(report.readOnly, true);
        assert.deepStrictEqual(report.identity.envKeys, ['HOME', 'SECRET_ENV_KEY']);
        const serialized = JSON.stringify(report);
        assert.strictEqual(serialized.indexOf('NEVER_EXPORT_VALUE'), -1);
        assert.strictEqual(serialized.indexOf('should-be-dropped'), -1);
        assert.strictEqual(serialized.indexOf('secretLogTok'), -1);
        assert.strictEqual(serialized.indexOf('5UXCW8C09L9B12345'), -1);
        assert.strictEqual(serialized.indexOf('cmdSecret'), -1);
        assert.strictEqual(serialized.indexOf('too_deep.txt'), -1, 'depth 2 cap must exclude grandchildren');
        assert.ok(report.filesystem.skippedSensitive >= 1, 'x7_token must be skipped');
        assert.strictEqual(report.proc.entries.length, 1);
        assert.strictEqual(report.proc.entries[0].name, 'node');
        assert.strictEqual(report.proc.entries[0].vmRss, '24500 kB');
        assert.strictEqual(report.network.listening.length, 2);
        assert.strictEqual(report.network.listening[0].addr, '127.0.0.1');
        assert.strictEqual(report.network.listening[0].port, 0x2257);
        assert.strictEqual(report.network.listening[1].port, 80);
        assert.strictEqual(report.network.lease.lease.ip, '192.168.1.44');
        assert.strictEqual(report.signals.speedKmh, 0);
        assert.strictEqual(report.logs.files.length, 1);
        assert.strictEqual(report.logs.tails.length, 1);
        assert.strictEqual(report.commands.items.length, 8);
        assert.ok(report.keywordHits && report.keywordHits.available === true);
        assert.ok(report.services && report.services.available === true);
        assert.ok(report.approxBytes <= x7.SCAN_MAX_REPORT_BYTES);
        assert.ok(x7.formatScanLines(report).length >= 3);
    });
});

// 8e2. Full-profile keyword hits, symlink guard, sensitive skip, services units, basic unchanged
test('runSystemScan full keywordHits finds seat/coding/log, skips symlinks/sensitive/proc, collects services units', function () {
    const dirs = {
        '/root': ['a', 'symdir', 'proc', 'sys', 'dev', 'x7_token'],
        '/root/a': ['b'],
        '/root/a/b': ['c'],
        '/root/a/b/c': ['seat_ctrl.conf', 'coding_map.xml', 'mgu_store.log', 'secret_seat.key', 'token=leak123_seat.txt'],
        '/secret_target': ['coding_never_visit.txt'],
        '/proc': ['1'],
        '/sys': ['wifi_sys'],
        '/dev': ['log_dev'],
        '/etc/systemd': ['system'],
        '/etc/systemd/system': ['mgu-uplink.service', 'seat-helper.timer', 'mgu-render.service', 'x7_token.service', 'link.service']
    };
    const links = {
        '/root/symdir': true,
        '/etc/systemd/system/link.service': true
    };
    const mkStat = function (isDir, isLink, size, mode) {
        return {
            isDirectory: function () { return isDir && !isLink; },
            isFile: function () { return !isDir && !isLink; },
            isSymbolicLink: function () { return isLink; },
            size: size,
            mode: mode,
            mtimeMs: 1700000001000
        };
    };
    let visitedSecretTarget = false;
    const mockFs = {
        readdirSync: function (p) {
            if (p === '/secret_target') visitedSecretTarget = true;
            if (p in dirs) return dirs[p].slice();
            throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
        },
        lstatSync: function (p) {
            if (links[p]) return mkStat(true, true, 0, 0o777);
            if (p in dirs) return mkStat(true, false, 0, 0o755);
            return mkStat(false, false, 42, 0o644);
        },
        statSync: function () {
            throw new Error('should prefer lstatSync to avoid following symlinks');
        },
        readFileSync: function () {
            throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
        }
    };
    const mockCp = {
        execFile: function (file, args, opts, cb) {
            cb(null, file + ' ok', '');
        }
    };
    const deps = {
        fs: mockFs,
        os: { hostname: function () { return 'x7'; }, networkInterfaces: function () { return {}; } },
        process: { version: 'v8.17.0', env: {} },
        child_process: mockCp
    };

    return Promise.all([
        x7.runSystemScan({
            profile: 'full',
            appCwd: '',
            fsRoots: ['/root'],
            keywordRoots: ['/root'],
            serviceRoots: ['/etc/systemd'],
            logRoots: [],
            deps: deps
        }),
        x7.runSystemScan({
            profile: 'basic',
            appCwd: '',
            fsRoots: ['/root'],
            logRoots: [],
            deps: deps
        })
    ]).then(function (results) {
        const full = results[0];
        const basic = results[1];
        assert.strictEqual(visitedSecretTarget, false, 'symlink directory must not be traversed');
        assert.strictEqual(full.version, '0.3.0');
        assert.strictEqual(full.keywordHits.available, true);
        assert.strictEqual(full.keywordHits.maxDepth, 5);
        assert.ok(full.keywordHits.countsByKeyword.seat >= 1);
        assert.ok(full.keywordHits.countsByKeyword.coding >= 1);
        assert.ok(full.keywordHits.countsByKeyword.log >= 1);
        assert.ok(full.keywordHits.countsByKeyword.mgu >= 1);
        assert.ok(full.keywordHits.countsByKeyword.store >= 1);
        const kwJson = JSON.stringify(full.keywordHits);
        assert.ok(kwJson.indexOf('seat_ctrl.conf') >= 0);
        assert.ok(kwJson.indexOf('coding_map.xml') >= 0);
        assert.ok(kwJson.indexOf('mgu_store.log') >= 0);
        assert.strictEqual(kwJson.indexOf('coding_never_visit.txt'), -1);
        assert.strictEqual(kwJson.indexOf('secret_seat.key'), -1, 'sensitive name must be skipped');
        assert.strictEqual(kwJson.indexOf('x7_token'), -1, 'sensitive name must be skipped');
        assert.strictEqual(kwJson.indexOf('leak123'), -1, 'secret in keyword path must be redacted');
        assert.strictEqual(kwJson.indexOf('wifi_sys'), -1, '/sys must be skipped');
        assert.strictEqual(kwJson.indexOf('log_dev'), -1, '/dev must be skipped');
        assert.strictEqual(full.keywordHits.entries.some(function (e) { return e.type === 'link' && e.name === 'symdir'; }), false);

        assert.ok(full.logs.files.some(function (f) { return f.path.indexOf('mgu_store.log') >= 0; }), 'keyword log-like file must be included in logs.files');
        assert.strictEqual(full.services.available, true);
        assert.ok(full.services.unitFiles.length >= 3);
        const svcJson = JSON.stringify(full.services);
        assert.ok(svcJson.indexOf('mgu-uplink.service') >= 0);
        assert.ok(svcJson.indexOf('seat-helper.timer') >= 0);
        assert.ok(svcJson.indexOf('mgu-render.service') >= 0);
        assert.strictEqual(svcJson.indexOf('x7_token.service'), -1, 'sensitive unit name must be skipped');

        const summary = x7.formatScanSummary(full);
        assert.ok(summary.indexOf('kw=') >= 0);
        assert.ok(summary.indexOf('svc=') >= 0);

        // Basic profile stays lean and excludes full-only sections/commands
        assert.strictEqual(basic.profile, 'basic');
        assert.strictEqual(basic.version, '0.3.0');
        assert.strictEqual(basic.keywordHits, undefined);
        assert.strictEqual(basic.services, undefined);
        assert.strictEqual(basic.commands.items.length, 4);
        assert.strictEqual(basic.filesystem.maxEntries, 800);
        assert.strictEqual(x7.formatScanSummary(basic).indexOf('kw='), -1);
    });
});

// 8e3. Full-profile keywordHits caps entries per keyword at 100, counts all matches, sets truncated
test('runSystemScan full keywordHits caps entries per keyword at 100 while counting all matches', function () {
    const logFiles = [];
    for (let i = 0; i < 150; i++) {
        logFiles.push('entry_' + i + '.dat');
    }
    const dirs = {
        '/root': ['systemd', 'seat_hit.conf'],
        '/root/systemd': logFiles
    };
    const mkStat = function (isDir) {
        return {
            isDirectory: function () { return isDir; },
            isFile: function () { return !isDir; },
            isSymbolicLink: function () { return false; },
            size: 10,
            mode: isDir ? 0o755 : 0o644,
            mtimeMs: 1700000001000
        };
    };
    const deps = {
        fs: {
            readdirSync: function (p) {
                if (p in dirs) return dirs[p].slice();
                throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
            },
            lstatSync: function (p) {
                return mkStat(p in dirs);
            },
            readFileSync: function () {
                throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
            }
        },
        os: { hostname: function () { return 'x7'; }, networkInterfaces: function () { return {}; } },
        process: { version: 'v8.17.0', env: {} },
        child_process: {
            execFile: function (file, args, opts, cb) { cb(null, file + ' ok', ''); }
        }
    };

    return x7.runSystemScan({
        profile: 'full',
        appCwd: '',
        fsRoots: ['/root'],
        keywordRoots: ['/root'],
        serviceRoots: [],
        logRoots: [],
        deps: deps
    }).then(function (full) {
        const systemdEntries = full.keywordHits.entries.filter(function (e) {
            return e.matches.indexOf('systemd') >= 0;
        });
        assert.strictEqual(systemdEntries.length, 100, 'systemd entries must be capped at 100');
        assert.strictEqual(full.keywordHits.countsByKeyword.systemd, 151, 'countsByKeyword must count all 150 children + parent dir');
        assert.strictEqual(full.keywordHits.countsByKeyword.seat, 1, 'other keyword hits must still be captured');
        assert.strictEqual(full.keywordHits.truncated, true, 'keywordHits.truncated must be true when capped');
        assert.strictEqual(full.truncated, true, 'report.truncated must be true when keywordHits is capped');
    });
});

// 8f2. truncateScanReport preserves keywordHits/services/signals/commands over generic fs entries
test('truncateScanReport preserves keywordHits and services over generic filesystem entries', function () {
    const fsEntries = [];
    for (let i = 0; i < 1200; i++) {
        fsEntries.push({
            root: '/usr',
            path: '/usr/share/generic/file_' + i + '_' + new Array(160).join('a'),
            name: 'file_' + i,
            type: 'file',
            size: 100,
            mode: '0644'
        });
    }
    const kwEntries = [];
    for (let j = 0; j < 20; j++) {
        kwEntries.push({ path: '/etc/seat_' + j, name: 'seat_' + j, type: 'file', matches: ['seat'] });
    }
    const unitFiles = [
        { path: '/etc/systemd/system/mgu-uplink.service', name: 'mgu-uplink.service', type: 'file' }
    ];
    const report = {
        kind: 'scan',
        version: '0.3.0',
        truncated: false,
        identity: { envKeys: [] },
        filesystem: { entries: fsEntries, contents: [], truncated: false },
        keywordHits: { available: true, entries: kwEntries, countsByKeyword: { seat: 20 }, truncated: false },
        services: { available: true, unitFiles: unitFiles, truncated: false },
        proc: { entries: [], truncated: false },
        network: { listening: [], truncated: false },
        signals: { present: ['speed'], missing: [] },
        logs: { files: [], tails: [], truncated: false },
        commands: { items: [{ id: 'ps', stdout: 'pid 1', stderr: '', truncated: false }], truncated: false }
    };
    const trimmed = x7.truncateScanReport(report, 240 * 1024);
    assert.strictEqual(trimmed.truncated, true);
    assert.strictEqual(trimmed.filesystem.truncated, true);
    assert.strictEqual(trimmed.keywordHits.entries.length, 20, 'keywordHits must be preserved');
    assert.strictEqual(trimmed.keywordHits.truncated, false);
    assert.strictEqual(trimmed.services.unitFiles.length, 1, 'services must be preserved');
    assert.strictEqual(trimmed.commands.items.length, 1, 'commands must be preserved');
    assert.deepStrictEqual(trimmed.signals.present, ['speed']);
    assert.ok(Buffer.byteLength(JSON.stringify(trimmed), 'utf8') <= 240 * 1024);
});

// 8f. Size cap / truncation & cooperative timeout guard
test('truncateScanReport enforces 240KB cap and runSystemScan honors cooperative timeout', function () {
    const bigStr = new Array(50000).join('X');
    const huge = {
        kind: 'scan',
        truncated: false,
        identity: { envKeys: [] },
        filesystem: { entries: [], contents: [], truncated: false },
        proc: { entries: [], truncated: false },
        network: { listening: [], truncated: false },
        logs: { files: [], tails: [{ path: '/a.log', tail: bigStr, truncated: false }, { path: '/b.log', tail: bigStr, truncated: false }], truncated: false },
        commands: { items: [{ id: 'id', stdout: bigStr, stderr: bigStr, truncated: false }, { id: 'ps', stdout: bigStr, stderr: bigStr, truncated: false }], truncated: false }
    };
    const trimmed = x7.truncateScanReport(huge, 240 * 1024);
    assert.strictEqual(trimmed.truncated, true);
    assert.ok(Buffer.byteLength(JSON.stringify(trimmed), 'utf8') <= 240 * 1024);

    let tick = 0;
    const nowFn = function () {
        tick += 5000;
        return 1000000 + tick;
    };
    return x7.runSystemScan({
        profile: 'full',
        nowFn: nowFn,
        timeoutMs: 10000,
        deps: { fs: null, os: null, child_process: null, process: { version: 'v8', env: {} } }
    }).then(function (report) {
        assert.strictEqual(report.timedOut, true);
        assert.strictEqual(report.truncated, true);
    });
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

// Helper: Node 8 safe recursive delete for temp test fixtures
function rmTree(p) {
    if (!fs.existsSync(p)) return;
    const st = fs.lstatSync(p);
    if (st.isDirectory() && !st.isSymbolicLink()) {
        fs.readdirSync(p).forEach(function (name) {
            rmTree(path.join(p, name));
        });
        fs.rmdirSync(p);
    } else {
        fs.unlinkSync(p);
    }
}

function makeTempDir(prefix) {
    return fs.mkdtempSync(path.join(os.tmpdir(), prefix || 'x7ai030_'));
}

// 10. 0.3.0 discover queue passthrough & validation
test('discover queue passthrough, invalid op rejected, and Node 8 syntax guard', function () {
    assert.strictEqual(x7.APP_VERSION, '0.3.0');
    assert.ok(x7.DISCOVER_OPS.indexOf('list') >= 0);
    assert.ok(x7.DISCOVER_OPS.indexOf('capture_start') >= 0);
    assert.ok(x7.DISCOVER_OPS.indexOf('capture_stop') >= 0);
    assert.ok(x7.DISCOVER_OPS.indexOf('capture_status') >= 0);
    assert.ok(x7.DISCOVER_OPS.indexOf('activity') >= 0);

    const applied = x7.applyQueueItems({ lines: [], lastId: 20 }, [
        { id: 21, type: 'say', role: 'x7', text: 'hi', ts: 100 },
        { id: 22, type: 'discover', op: 'list', params: { path: '/etc' }, ts: 101 },
        { id: 23, type: 'discover', op: 'exec_shell', params: { cmd: 'id' }, ts: 102 }
    ], 50);
    assert.strictEqual(applied.state.lastId, 23);
    assert.strictEqual(applied.says.length, 1);
    assert.strictEqual(applied.discovers.length, 2);
    assert.strictEqual(applied.discovers[0].op, 'list');
    assert.strictEqual(applied.discovers[1].op, 'exec_shell');
    assert.ok(applied.state.lines[1].text.indexOf('discover #22 list requested') >= 0);

    // Denylist & path traversal checks
    assert.strictEqual(x7.isDeniedPath('/etc/shadow'), true);
    assert.strictEqual(x7.isDeniedPath('/etc/passwd'), false);
    assert.strictEqual(x7.isDeniedPath('/var/sys/sf'), true);
    assert.strictEqual(x7.isDeniedPath('/var/sys/sf/something'), true);
    assert.strictEqual(x7.isDeniedPath('/home/u/.ssh/id_rsa'), true);
    assert.strictEqual(x7.isDeniedPath('/home/u/.gnupg/pubring'), true);
    assert.strictEqual(x7.isDeniedPath('/etc/CodingHMAC.bin'), true);
    assert.strictEqual(x7.isDeniedPath('/etc/CodingHWPKey'), true);
    assert.strictEqual(x7.isDeniedPath('/opt/private_key.pem'), true);
    assert.strictEqual(x7.isDeniedPath('/opt/x7_token'), true);
    assert.strictEqual(x7.isDeniedPath('/opt/pair_code'), true);
    assert.strictEqual(x7.isDeniedPath('/var/opt/../etc/shadow'), true);
    assert.strictEqual(x7.isDeniedPath('relative/path'), true);
    assert.strictEqual(x7.isDeniedPath('/bad\0path'), true);
    assert.strictEqual(x7.isDeniedPath('/var/opt/iteriodev-comfort'), false);

    // Keyword validation rejects regex / shell chars
    assert.strictEqual(x7.validateDiscoverKeyword('seat').ok, true);
    assert.strictEqual(x7.validateDiscoverKeyword('de.bmw/comfort-1').ok, true);
    assert.strictEqual(x7.validateDiscoverKeyword('a').ok, false);
    assert.strictEqual(x7.validateDiscoverKeyword('seat.*').ok, false);
    assert.strictEqual(x7.validateDiscoverKeyword('seat;id').ok, false);

    // Basic static guard against post-Node-8 APIs/syntax in main.js
    const src = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    ['withFileTypes', 'rmSync', '.replaceAll(', '.flatMap(', 'Object.fromEntries(', 'Promise.allSettled('].forEach(function (tok) {
        assert.strictEqual(src.indexOf(tok), -1, 'main.js must stay Node 8 compatible; found ' + tok);
    });
    assert.strictEqual(/catch\s*\{/.test(src), false, 'optional catch binding not allowed in Node 8');

    return x7.runDiscover({ op: 'exec_shell', params: { cmd: 'uname' } }).then(function (rep) {
        assert.strictEqual(rep.kind, 'discover');
        assert.strictEqual(rep.version, '0.3.0');
        assert.strictEqual(rep.ok, false);
        assert.ok(rep.error.indexOf('invalid') >= 0);
        assert.ok(x7.formatDiscoverSummary(rep).indexOf('fail') >= 0);
    });
});

// 11. list paging, depth, sensitive skipped, symlink not traversed
test('discover list paging, depth, sensitive skip, and symlink non-traversal', function () {
    const tmp = makeTempDir('x7_list_');
    const outside = makeTempDir('x7_out_');
    try {
        fs.writeFileSync(path.join(tmp, 'a.txt'), 'alpha');
        fs.writeFileSync(path.join(tmp, 'b.txt'), 'beta');
        fs.writeFileSync(path.join(tmp, 'c.txt'), 'gamma');
        fs.writeFileSync(path.join(tmp, 'x7_token'), 'SECRET_SHOULD_SKIP');
        fs.mkdirSync(path.join(tmp, 'sub'));
        fs.writeFileSync(path.join(tmp, 'sub', 'deep.txt'), 'deep');
        fs.writeFileSync(path.join(outside, 'hidden.txt'), 'outside');
        fs.symlinkSync(outside, path.join(tmp, 'symdir'));

        return Promise.all([
            x7.runDiscover({ op: 'list', params: { path: tmp, depth: 1, limit: 2, offset: 0 } }),
            x7.runDiscover({ op: 'list', params: { path: tmp, depth: 1, limit: 2, offset: 2 } }),
            x7.runDiscover({ op: 'list', params: { path: tmp, depth: 3, limit: 50, offset: 0 } }),
            x7.runDiscover({ op: 'list', params: { path: tmp, depth: 0 } })
        ]).then(function (res) {
            const p1 = res[0], p2 = res[1], deep = res[2], d0 = res[3];
            assert.strictEqual(p1.ok, true);
            assert.strictEqual(p1.data.entries.length, 2);
            assert.strictEqual(p1.data.total, 5); // a, b, c, sub, symdir (x7_token skipped)
            assert.ok(p1.data.skippedSensitive >= 1);
            assert.strictEqual(p1.truncated, true);

            assert.strictEqual(p2.data.entries.length, 2);
            assert.strictEqual(p2.data.entries[0].name, 'c.txt');

            const deepJson = JSON.stringify(deep.data.entries);
            assert.ok(deepJson.indexOf('deep.txt') >= 0);
            assert.strictEqual(deepJson.indexOf('hidden.txt'), -1, 'symlink dir must not be traversed');
            assert.strictEqual(deepJson.indexOf('x7_token'), -1, 'sensitive name must be skipped');

            assert.strictEqual(d0.ok, true);
            assert.strictEqual(d0.data.entries.length, 1);
            assert.strictEqual(d0.data.entries[0].type, 'dir');
        });
    } finally {
        rmTree(tmp);
        rmTree(outside);
    }
});

// 12. read paging, binary detection, denylist, traversal, symlink to sensitive
test('discover read paging, binary metadata only, denylist, traversal, symlink target check', function () {
    const tmp = makeTempDir('x7_read_');
    try {
        const textPath = path.join(tmp, 'sample.txt');
        const secretTok = 'tok998877secret';
        fs.writeFileSync(textPath, '0123456789ABCDEF token=' + secretTok);

        const binPath = path.join(tmp, 'data.bin');
        fs.writeFileSync(binPath, Buffer.from([0x41, 0x00, 0x42, 0x43]));

        const sensPath = path.join(tmp, 'x7_token');
        fs.writeFileSync(sensPath, 'TOPSECRET');

        const linkToSens = path.join(tmp, 'innocent.txt');
        fs.symlinkSync(sensPath, linkToSens);

        return Promise.all([
            x7.runDiscover({ op: 'read', params: { path: textPath, offset: 0, maxBytes: 10 } }),
            x7.runDiscover({ op: 'read', params: { path: textPath, offset: 10, maxBytes: 64 } }),
            x7.runDiscover({ op: 'read', params: { path: binPath } }),
            x7.runDiscover({ op: 'read', params: { path: '/etc/shadow' } }),
            x7.runDiscover({ op: 'read', params: { path: sensPath } }),
            x7.runDiscover({ op: 'read', params: { path: '/var/sys/sf/file' } }),
            x7.runDiscover({ op: 'read', params: { path: tmp + '/../etc/passwd' } }),
            x7.runDiscover({ op: 'read', params: { path: linkToSens } })
        ]).then(function (res) {
            const c1 = res[0], c2 = res[1], bin = res[2];
            assert.strictEqual(c1.ok, true);
            assert.strictEqual(c1.data.binary, false);
            assert.strictEqual(c1.data.content, '0123456789');
            assert.strictEqual(c1.data.bytesReturned, 10);
            assert.strictEqual(c1.data.nextOffset, 10);
            assert.strictEqual(c1.data.eof, false);

            assert.strictEqual(c2.ok, true);
            assert.strictEqual(c2.data.eof, true);
            assert.strictEqual(c2.data.content.indexOf(secretTok), -1, 'token must be redacted in read output');
            assert.ok(c2.data.resolvedPath);

            assert.strictEqual(bin.ok, true);
            assert.strictEqual(bin.data.binary, true);
            assert.strictEqual(bin.data.content, undefined, 'binary read must omit content');

            assert.strictEqual(res[3].ok, false);
            assert.strictEqual(res[4].ok, false);
            assert.strictEqual(res[5].ok, false);
            assert.strictEqual(res[6].ok, false);
            assert.strictEqual(res[7].ok, false);
            assert.ok(res[7].error.indexOf('symlink') >= 0);
        });
    } finally {
        rmTree(tmp);
    }
});

// 13. search_name + search_content
test('discover search_name and search_content find seat/comfort, redact snippets, skip binary and large', function () {
    const tmp = makeTempDir('x7_srch_');
    try {
        fs.mkdirSync(path.join(tmp, 'iteriodev-comfort'));
        fs.writeFileSync(
            path.join(tmp, 'iteriodev-comfort', 'seat_cfg.conf'),
            'mode=normal\nSeatFoldThird=enabled token=leak_me_123\n'
        );
        fs.writeFileSync(path.join(tmp, 'iteriodev-comfort', 'blob.bin'), Buffer.from([0x73, 0x65, 0x61, 0x74, 0x00, 0x01]));
        fs.writeFileSync(path.join(tmp, 'iteriodev-comfort', 'huge.txt'), new Array(1000).join('seat fold '));

        return Promise.all([
            x7.runDiscover({ op: 'search_name', params: { path: tmp, keywords: ['seat', 'comfort'], depth: 5, limit: 50 } }),
            x7.runDiscover({ op: 'search_content', params: { path: tmp, keywords: ['seatfold', 'third'], depth: 5, limit: 20, maxFileBytes: 4096 } })
        ]).then(function (res) {
            const sn = res[0], sc = res[1];
            assert.strictEqual(sn.ok, true);
            assert.ok(sn.data.countsByKeyword.seat >= 1);
            assert.ok(sn.data.countsByKeyword.comfort >= 1);
            assert.ok(JSON.stringify(sn.data.entries).indexOf('seat_cfg.conf') >= 0);

            assert.strictEqual(sc.ok, true);
            assert.strictEqual(sc.data.skippedBinary, 1);
            assert.strictEqual(sc.data.skippedLarge, 1);
            assert.strictEqual(sc.data.matches.length, 1);
            assert.strictEqual(sc.data.matches[0].line, 2);
            assert.strictEqual(sc.data.matches[0].snippet.indexOf('leak_me_123'), -1, 'snippet must redact secrets');
            assert.ok(sc.data.matches[0].snippet.length <= x7.DISCOVER_MAX_SNIPPET_LEN);
        });
    } finally {
        rmTree(tmp);
    }
});

// 14. log_tail caps & non-log path rejected
test('discover log_tail honors line/byte caps, redacts, and rejects non-log paths', function () {
    const tmp = makeTempDir('x7_log_');
    try {
        const logPath = path.join(tmp, 'comfort.log');
        const lines = [];
        for (let i = 1; i <= 20; i++) lines.push('line ' + i + ' token=secret' + i);
        fs.writeFileSync(logPath, lines.join('\n'));

        return Promise.all([
            x7.runDiscover({ op: 'log_tail', params: { path: logPath, lines: 5, maxBytes: 4096 } }),
            x7.runDiscover({ op: 'log_tail', params: { path: '/etc/hosts' } })
        ]).then(function (res) {
            const okRes = res[0], badRes = res[1];
            assert.strictEqual(okRes.ok, true);
            assert.strictEqual(okRes.data.linesReturned, 5);
            assert.strictEqual(okRes.truncated, true);
            assert.strictEqual(okRes.data.tail.indexOf('secret20'), -1);
            assert.ok(okRes.data.tail.indexOf('line 20') >= 0);
            assert.strictEqual(okRes.data.tail.indexOf('line 1\n'), -1);

            assert.strictEqual(badRes.ok, false);
        });
    } finally {
        rmTree(tmp);
    }
});

// 15. proc_detail + ports (tcp/udp)
test('discover proc_detail and ports parse fixture proc root including udp', function () {
    const files = {
        '/proc/42/status': 'Name:\tcomfortd\nState:\tS (sleeping)\nPid:\t42\nPPid:\t1\nUid:\t12274\t12274\nVmRSS:\t1024 kB\n',
        '/proc/42/cmdline': '/usr/bin/comfortd\0--token=cmdTok\0',
        '/proc/42/stat': '42 (comfortd) S 1 42 42 0 -1 0 0 0 0 0 0 0 0 0 20 0 2 0 0 1000 256',
        '/proc/42/cgroup': '1:name=systemd:/system.slice/comfort.service',
        '/proc/42/wchan': 'ep_poll',
        '/proc/42/maps': [
            '00400000-00401000 r-xp 00000000 08:01 1 /usr/bin/comfortd',
            '00401000-00402000 r--p 00001000 08:01 1 /usr/bin/comfortd',
            '7f000000-7f001000 r-xp 00000000 08:01 2 /lib/libc.so.6'
        ].join('\n'),
        '/proc/net/tcp': [
            '  sl  local_address rem_address   st',
            '   0: 0100007F:2116 00000000:0000 0A'
        ].join('\n'),
        '/proc/net/udp': [
            '  sl  local_address rem_address   st',
            '   0: 00000000:0044 00000000:0000 07'
        ].join('\n')
    };
    const mockFs = {
        statSync: function (p) {
            if (p === '/proc/42') return { isDirectory: function () { return true; }, size: 0 };
            if (p in files) return { isFile: function () { return true; }, isDirectory: function () { return false; }, size: files[p].length };
            throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
        },
        readdirSync: function (p) {
            if (p === '/proc/42/fd') return ['0', '3'];
            throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
        },
        readlinkSync: function (p) {
            if (p === '/proc/42/fd/0') return '/dev/null';
            if (p === '/proc/42/fd/3') return 'socket:[12345]';
            throw new Error('ENOENT');
        },
        readFileSync: function (p) {
            if (p in files) return files[p];
            throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
        }
    };
    return Promise.all([
        x7.runDiscover({ op: 'proc_detail', params: { pid: 42 }, deps: { fs: mockFs } }),
        x7.runDiscover({ op: 'proc_detail', params: { pid: 99999 }, deps: { fs: mockFs } }),
        x7.runDiscover({ op: 'ports', params: {}, deps: { fs: mockFs } })
    ]).then(function (res) {
        const d = res[0], miss = res[1], ports = res[2];
        assert.strictEqual(d.ok, true);
        assert.strictEqual(d.data.status.Name, 'comfortd');
        assert.strictEqual(d.data.cmdline.indexOf('cmdTok'), -1);
        assert.strictEqual(d.data.stat.comm, 'comfortd');
        assert.strictEqual(d.data.stat.ppid, 1);
        assert.strictEqual(d.data.fd.length, 2);
        assert.deepStrictEqual(d.data.maps, ['/usr/bin/comfortd', '/lib/libc.so.6']);

        assert.strictEqual(miss.ok, false);
        assert.ok(miss.error.indexOf('not found') >= 0);

        assert.strictEqual(ports.ok, true);
        assert.ok(ports.data.entries.some(function (e) { return e.proto === 'tcp' && e.port === 8470 && e.stateName === 'LISTEN'; }));
        assert.ok(ports.data.entries.some(function (e) { return e.proto === 'udp' && e.port === 68 && e.stateName === 'CLOSE'; }));
    });
});

// 16. preset seat fixture degrades gracefully + finds comfort log; invalid preset rejected
test('discover preset seat degrades gracefully and finds comfort log; invalid preset rejected', function () {
    const tmp = makeTempDir('x7_preset_');
    try {
        const cDir = path.join(tmp, 'iteriodev-comfort');
        fs.mkdirSync(cDir);
        fs.writeFileSync(path.join(cDir, 'comfort.log'), 'seat moved token=secretSeat1\n');
        fs.writeFileSync(path.join(cDir, 'seat.conf'), 'third_row_fold=1\n');

        return Promise.all([
            x7.runDiscover({
                op: 'preset',
                params: { name: 'seat' },
                procRoot: path.join(tmp, 'missing_proc'),
                serviceRoots: [path.join(tmp, 'missing_svc')],
                presetRoots: {
                    seatSearchRoots: [cDir],
                    comfortRoots: [cDir],
                    seatLogRoots: [cDir]
                },
                rawSignals: { speed: { speedVehicleCentreOfGravity: 0 } }
            }),
            x7.runDiscover({ op: 'preset', params: { name: 'nope' } })
        ]).then(function (res) {
            const seat = res[0], bad = res[1];
            assert.strictEqual(seat.ok, true);
            assert.strictEqual(seat.data.preset, 'seat');
            assert.strictEqual(seat.data.proc.available, false);
            assert.strictEqual(seat.data.services.available, false);
            assert.strictEqual(seat.data.logs.available, true);
            assert.strictEqual(seat.data.logs.files.length, 1);
            assert.strictEqual(seat.data.logs.files[0].tail.indexOf('secretSeat1'), -1);
            assert.ok(seat.data.searchContent.matches.length >= 1);
            assert.strictEqual(seat.data.signals.speedKmh, 0);

            assert.strictEqual(bad.ok, false);
            assert.ok(bad.error.indexOf('invalid preset') >= 0);
        });
    } finally {
        rmTree(tmp);
    }
});

// 17. Capture engine: start/status/stop, diffs, log_append + rotation, ring cap, timeout, double-start error
test('capture engine diffs signals/proc/file_change/log_append, caps ring, handles timeout and double start', function () {
    const tmp = makeTempDir('x7_cap_');
    try {
        const watchDir = path.join(tmp, 'comfort');
        fs.mkdirSync(watchDir);
        const logPath = path.join(watchDir, 'comfort.log');
        fs.writeFileSync(logPath, 'initial line\n');

        let sig = { speed: { speedVehicleCentreOfGravity: 0 }, gear: { statusActualStageDrive: 1 } };
        let procPids = ['10'];
        const mockProcFs = {
            readdirSync: function (p) {
                if (p === '/proc') return procPids.slice();
                return fs.readdirSync(p);
            },
            statSync: function (p) { return fs.statSync(p); },
            lstatSync: function (p) { return fs.lstatSync(p); },
            openSync: function (p, f) { return fs.openSync(p, f); },
            readSync: function (fd, b, o, l, pos) { return fs.readSync(fd, b, o, l, pos); },
            closeSync: function (fd) { return fs.closeSync(fd); },
            readFileSync: function (p, enc) {
                if (p === '/proc/10/cmdline') return 'init';
                if (p === '/proc/10/status') return 'Name:\tinit\n';
                if (p === '/proc/20/cmdline') return 'seatcmd';
                if (p === '/proc/20/status') return 'Name:\tseatcmd\n';
                if (p.indexOf('/proc/net/') === 0) return 'sl local rem st\n';
                return fs.readFileSync(p, enc);
            }
        };
        const deps = { fs: mockProcFs, os: { networkInterfaces: function () { return {}; } } };
        const config = x7.resolveCaptureConfig({
            preset: 'seat',
            durationSec: 10,
            intervalMs: 1000,
            keywords: [],
            logPaths: [logPath],
            watchPaths: [watchDir]
        }, deps, { presetRoots: { comfortDir: watchDir, logRoots: [watchDir] } });

        const base = x7.collectCaptureSnapshot(config, deps, { nowMs: 1000, rawSignals: sig });
        const cap = x7.createCaptureState(config, base, 1000, 77, mockProcFs);

        // Mutate state: signal, proc, watched dir, appended log
        sig = { speed: { speedVehicleCentreOfGravity: 15 }, gear: { statusActualStageDrive: 4 } };
        procPids = ['10', '20'];
        fs.writeFileSync(path.join(watchDir, 'moved.flag'), '1');
        fs.appendFileSync(logPath, 'seat moved token=secretCap9\n');

        const t1 = x7.tickCapture(cap, deps, { nowMs: 2000, rawSignals: sig });
        assert.strictEqual(t1.ticked, true);
        assert.strictEqual(t1.shouldStop, false);
        assert.ok(t1.addedEvents >= 4);

        const types = cap.events.map(function (e) { return e.type; });
        assert.ok(types.indexOf('capture_start') >= 0);
        assert.ok(types.indexOf('signal_change') >= 0);
        assert.ok(types.indexOf('proc_start') >= 0);
        assert.ok(types.indexOf('file_change') >= 0);
        assert.ok(types.indexOf('log_append') >= 0);
        assert.strictEqual(JSON.stringify(cap.events).indexOf('secretCap9'), -1, 'log_append must redact secrets');

        // Rotate/truncate log file -> should detect rotation cleanly
        fs.writeFileSync(logPath, 'rot\n');
        x7.tickCapture(cap, deps, { nowMs: 3000, rawSignals: sig });
        assert.ok(cap.events.some(function (e) { return e.type === 'log_append' && e.detail && e.detail.rotated === true; }));

        // Status reflects running capture
        const st = x7.getCaptureStatus(cap, 3000);
        assert.strictEqual(st.running, true);
        assert.strictEqual(st.preset, 'seat');
        assert.strictEqual(st.elapsedMs, 2000);

        // Auto-stop timeout at durationSec=10 (11000ms)
        const tEnd = x7.tickCapture(cap, deps, { nowMs: 11000, rawSignals: sig });
        assert.strictEqual(tEnd.shouldStop, true);
        assert.strictEqual(tEnd.reason, 'timeout');

        // Ring cap drops oldest
        for (let i = 0; i < x7.CAPTURE_MAX_EVENTS + 25; i++) {
            x7.appendCaptureEvent(cap, { ts: 12000 + i, type: 'signal_change', detail: { i: i } });
        }
        assert.ok(cap.events.length <= x7.CAPTURE_MAX_EVENTS);
        assert.ok(cap.dropped >= 25);

        const rep = x7.buildCaptureReport(cap, 'timeout', 11000, [{ ts: 1, id: 77, type: 'capture', op: 'start:seat', result: 'ok', durationMs: 0 }]);
        assert.strictEqual(rep.kind, 'capture');
        assert.strictEqual(rep.version, '0.3.0');
        assert.ok(rep.approxBytes <= x7.DISCOVER_MAX_REPORT_BYTES);
        assert.strictEqual(cap.running, false);

        // Double-start rejected through captureCtx
        const fakeCtx = {
            active: true,
            getState: function () { return this.active ? cap : null; },
            start: function () { return this.active ? { ok: false, error: 'capture already running' } : { ok: true, data: { started: true } }; }
        };
        return x7.runDiscover({ op: 'capture_start', params: { preset: 'seat' }, captureCtx: fakeCtx }).then(function (r2) {
            assert.strictEqual(r2.ok, false);
            assert.ok(r2.error.indexOf('already running') >= 0);
        });
    } finally {
        rmTree(tmp);
    }
});

// 18. activity action log & truncateDiscoverReport preserves data over params echo
test('activity action log ring caps at 100 and truncateDiscoverReport enforces 240KB', function () {
    const logArr = [];
    for (let i = 0; i < 120; i++) {
        x7.recordAction(logArr, { ts: 1000 + i, id: i, type: 'discover', op: 'list', result: 'ok token=sec' + i, durationMs: 5 });
    }
    assert.strictEqual(logArr.length, 100);
    assert.strictEqual(logArr[0].id, 20);
    assert.strictEqual(JSON.stringify(logArr).indexOf('sec99'), -1);

    const bigParams = { path: '/var/opt', keywords: [new Array(60).join('k')] };
    const entries = [];
    for (let j = 0; j < 2000; j++) entries.push({ path: '/var/opt/f_' + j + '_' + new Array(160).join('x') });
    const huge = {
        kind: 'discover',
        version: '0.3.0',
        op: 'list',
        params: bigParams,
        ok: true,
        truncated: false,
        data: { entries: entries }
    };
    const trimmed = x7.truncateDiscoverReport(huge, 240 * 1024);
    assert.strictEqual(trimmed.truncated, true);
    assert.strictEqual(trimmed.params.truncated, true, 'params echo should be trimmed first');
    assert.ok(Buffer.byteLength(JSON.stringify(trimmed), 'utf8') <= 240 * 1024);

    return x7.runDiscover({ op: 'activity', actionLog: logArr, lastCommand: 'discover #119 list', lastResult: 'ok' }).then(function (act) {
        assert.strictEqual(act.ok, true);
        assert.strictEqual(act.data.actionLog.length, 100);
        assert.strictEqual(act.data.lastCommand, 'discover #119 list');
        assert.ok(act.data.capture && act.data.capture.running === false);
    });
});

// 19. Live Computer Stats Panel helpers (0.3.0 addendum)
test('stats parsers: parseProcStatCpu, cpuUsagePercent, parseMeminfo, parseNetDev, parseDfOutput', function () {
    const stat1 = [
        'cpu  100 10 50 800 40 0 0 0 0 0',
        'cpu0 50 5 25 400 20 0 0 0 0 0',
        'cpu1 50 5 25 400 20 0 0 0 0 0',
        'intr 12345',
        'ctxt 67890'
    ].join('\n');
    const stat2 = [
        'cpu  160 10 90 880 60 0 0 0 0 0',
        'cpu0 90 5 45 430 30 0 0 0 0 0',
        'cpu1 70 5 45 450 30 0 0 0 0 0'
    ].join('\n');
    const p1 = x7.parseProcStatCpu(stat1);
    const p2 = x7.parseProcStatCpu(stat2);
    assert.ok(p1.overall && p2.overall);
    assert.strictEqual(p1.cores.length, 2);
    assert.strictEqual(p1.overall.total, 1000);
    assert.strictEqual(p1.overall.idleAll, 840);
    // overall delta: total=200, idleAll=100 -> 50%
    assert.strictEqual(x7.cpuUsagePercent(p1.overall, p2.overall), 50);
    // cpu0 delta: total=100, idleAll=40 -> 60%
    assert.strictEqual(x7.cpuUsagePercent(p1.cores[0], p2.cores[0]), 60);
    // cpu1 delta: total=100, idleAll=60 -> 40%
    assert.strictEqual(x7.cpuUsagePercent(p1.cores[1], p2.cores[1]), 40);
    // Edge cases: null prev, zero delta, negative delta
    assert.strictEqual(x7.cpuUsagePercent(null, p2.overall), null);
    assert.strictEqual(x7.cpuUsagePercent(p1.overall, p1.overall), null);
    assert.strictEqual(x7.cpuUsagePercent(p2.overall, p1.overall), null);

    // Meminfo with MemAvailable preferred
    const memText = [
        'MemTotal:        4000000 kB',
        'MemFree:          500000 kB',
        'MemAvailable:    1500000 kB',
        'Buffers:          100000 kB',
        'Cached:           900000 kB',
        'SwapTotal:       1000000 kB',
        'SwapFree:         800000 kB'
    ].join('\n');
    const mi = x7.parseMeminfo(memText);
    assert.strictEqual(mi.totalBytes, 4000000 * 1024);
    assert.strictEqual(mi.availableBytes, 1500000 * 1024);
    assert.strictEqual(mi.usedBytes, 2500000 * 1024);
    assert.strictEqual(mi.usedPct, 62.5);
    assert.strictEqual(mi.swapTotalBytes, 1000000 * 1024);

    // Meminfo fallback to MemFree when MemAvailable absent
    const miNoAvail = x7.parseMeminfo('MemTotal: 1000 kB\nMemFree: 250 kB\n');
    assert.strictEqual(miNoAvail.availableBytes, null);
    assert.strictEqual(miNoAvail.usedBytes, 750 * 1024);
    assert.strictEqual(miNoAvail.usedPct, 75);

    // /proc/net/dev parser
    const ndText = [
        'Inter-|   Receive                                                |  Transmit',
        ' face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed',
        '    lo:    1000      10    0    0    0     0          0         0     1000      10    0    0    0     0       0          0',
        ' wlan0:  204800     200    1    0    0     0          0         0   102400     150    2    0    0     0       0          0',
        'wlan_bridge: 5000 50 0 0 0 0 0 0 2500 25 0 0 0 0 0 0',
        'badline'
    ].join('\n');
    const nd = x7.parseNetDev(ndText);
    assert.strictEqual(nd.wlan0.rxBytes, 204800);
    assert.strictEqual(nd.wlan0.txBytes, 102400);
    assert.strictEqual(nd.wlan0.rxErrs, 1);
    assert.strictEqual(nd.wlan_bridge.rxBytes, 5000);
    assert.strictEqual(nd.wlan_bridge.txBytes, 2500);
    assert.strictEqual(nd.lo.rxBytes, 1000);

    // df -h parser including wrapped line
    const dfText = [
        'Filesystem      Size  Used Avail Use% Mounted on',
        '/dev/root        12G  6.0G  5.5G  52% /',
        '/dev/mapper/very-long-var-opt-volume',
        '                8.0G  2.0G  5.6G  26% /var/opt',
        'tmpfs           512M   12M  500M   3% /run'
    ].join('\n');
    const df = x7.parseDfOutput(dfText);
    assert.strictEqual(df.entries.length, 3);
    assert.strictEqual(x7.resolveDiskMount(df.byMount, '/').usePct, 52);
    assert.strictEqual(x7.resolveDiskMount(df.byMount, '/var/opt').usePct, 26);
    assert.strictEqual(x7.resolveDiskMount(df.byMount, '/var/opt').sameAs, null);
    // Fallback longest prefix when /var/opt not separately mounted
    const dfOnlyRoot = x7.parseDfOutput('Filesystem Size Used Avail Use% Mounted on\n/dev/root 10G 7G 3G 70% /\n');
    const voFb = x7.resolveDiskMount(dfOnlyRoot.byMount, '/var/opt');
    assert.strictEqual(voFb.usePct, 70);
    assert.strictEqual(voFb.sameAs, '/');
});

test('stats format helpers and barColorForPercent thresholds', function () {
    assert.strictEqual(x7.formatBytes(null), 'n/a');
    assert.strictEqual(x7.formatBytes(-5), 'n/a');
    assert.strictEqual(x7.formatBytes(0), '0 B');
    assert.strictEqual(x7.formatBytes(512), '512 B');
    assert.strictEqual(x7.formatBytes(1536), '1.5 KB');
    assert.strictEqual(x7.formatBytes(5 * 1024 * 1024), '5 MB');
    assert.strictEqual(x7.formatBytes(2.5 * 1024 * 1024 * 1024), '2.5 GB');
    assert.strictEqual(x7.formatBytesRate(2048), '2 KB/s');
    assert.strictEqual(x7.formatBytesRate(null), 'n/a');

    assert.strictEqual(x7.formatUptime(null), 'n/a');
    assert.strictEqual(x7.formatUptime(-1), 'n/a');
    assert.strictEqual(x7.formatUptime(45), '45s');
    assert.strictEqual(x7.formatUptime(720), '12m');
    assert.strictEqual(x7.formatUptime(3665), '1h 1m');
    assert.strictEqual(x7.formatUptime(2 * 86400 + 5 * 3600 + 10 * 60), '2d 5h 10m');

    assert.strictEqual(x7.barColorForPercent(null), '#5a6270');
    assert.strictEqual(x7.barColorForPercent(NaN), '#5a6270');
    assert.strictEqual(x7.barColorForPercent(0), '#30d158');
    assert.strictEqual(x7.barColorForPercent(59.9), '#30d158');
    assert.strictEqual(x7.barColorForPercent(60), '#ff9f0a');
    assert.strictEqual(x7.barColorForPercent(84.9), '#ff9f0a');
    assert.strictEqual(x7.barColorForPercent(85), '#ff453a');
    assert.strictEqual(x7.barColorForPercent(100), '#ff453a');
});

test('sampleSystemStats computes diffs, rates, thermal, signals, capture, and degrades gracefully', function () {
    let statText = [
        'cpu  100 0 100 800 0 0 0 0',
        'cpu0 50 0 50 400 0 0 0 0',
        'cpu1 50 0 50 400 0 0 0 0'
    ].join('\n');
    let netText = [
        'Inter-| Receive | Transmit',
        ' face |bytes packets errs drop fifo frame compressed multicast|bytes packets errs drop fifo colls carrier compressed',
        'wlan0: 10000 10 0 0 0 0 0 0 4000 5 0 0 0 0 0 0',
        'wlan_bridge: 2000 4 0 0 0 0 0 0 1000 2 0 0 0 0 0 0',
        'lo: 500 1 0 0 0 0 0 0 500 1 0 0 0 0 0 0'
    ].join('\n');
    const files = {
        '/proc/meminfo': 'MemTotal: 4000000 kB\nMemFree: 800000 kB\nMemAvailable: 2000000 kB\n',
        '/proc/mounts': '/dev/root / ext4 ro 0 0\ntmpfs /run tmpfs rw 0 0\n',
        '/sys/class/thermal/thermal_zone0/temp': '52400\n',
        '/sys/class/thermal/thermal_zone0/type': 'soc-thermal\n',
        '/sys/class/thermal/thermal_zone1/temp': '48.5\n',
        '/sys/class/thermal/thermal_zone2/temp': '999000\n', // implausible 999C ignored
        '/sys/class/hwmon/hwmon0/name': 'cpu0\n',
        '/sys/class/hwmon/hwmon0/temp1_input': '61000\n',
        '/sys/class/hwmon/hwmon0/temp1_label': 'pkg\n'
    };
    const dirs = {
        '/proc': ['1', '2', '42', 'self', 'stat', 'meminfo', 'net'],
        '/sys/class/thermal': ['thermal_zone0', 'thermal_zone1', 'thermal_zone2'],
        '/sys/class/hwmon': ['hwmon0'],
        '/sys/class/hwmon/hwmon0': ['name', 'temp1_input', 'temp1_label']
    };
    const mockFs = {
        readdirSync: function (p) {
            if (p in dirs) return dirs[p].slice();
            throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
        },
        readFileSync: function (p) {
            if (p === '/proc/stat') return statText;
            if (p === '/proc/net/dev') return netText;
            if (p in files) return files[p];
            throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' });
        }
    };
    const mockOs = {
        loadavg: function () { return [1.25, 1.1, 0.95]; },
        cpus: function () { return [{}, {}]; },
        uptime: function () { return 7200; },
        totalmem: function () { return 4000000 * 1024; },
        freemem: function () { return 800000 * 1024; },
        networkInterfaces: function () {
            return {
                wlan0: [{ family: 'IPv4', address: '192.168.1.44', internal: false }],
                wlan_bridge: [{ family: 'IPv4', address: '169.254.1.2', internal: false }],
                lo: [{ family: 'IPv4', address: '127.0.0.1', internal: true }]
            };
        }
    };
    const cachedDisk = {
        available: true,
        ts: 1700000000000,
        root: { mount: '/', size: '12G', used: '6G', avail: '6G', usePct: 50, sameAs: null },
        varOpt: { mount: '/var/opt', size: '8G', used: '4G', avail: '4G', usePct: 50, sameAs: null },
        mountCount: 2
    };
    const s1 = x7.sampleSystemStats({
        fs: mockFs,
        os: mockOs,
        nowMs: 1700000000000,
        disk: cachedDisk,
        leaseInfo: { available: true, lease: { ip: '192.168.1.44', gateway: '192.168.1.1', dns: ['192.168.1.1'], ssid: 'HomeWiFi' } },
        rawSignals: { speed: { speedVehicleCentreOfGravity: 0 }, gear: { statusActualStageDrive: 1 } },
        relay: { connected: true, lastEndpoint: 'lan', lanUrl: 'http://192.168.1.58:8791', lastId: 77 },
        capture: { running: true, preset: 'seat', events: [{}, {}, {}] }
    });
    assert.strictEqual(s1.cpu.warming, true);
    assert.strictEqual(s1.cpu.overallPct, null);
    assert.strictEqual(s1.cpu.coreCount, 2);
    assert.deepStrictEqual(s1.cpu.loadAvg, [1.25, 1.1, 0.95]);
    assert.strictEqual(s1.memory.source, 'meminfo');
    assert.strictEqual(s1.memory.usedPct, 50);
    assert.strictEqual(s1.disk.available, true);
    assert.strictEqual(s1.disk.root.usePct, 50);
    assert.strictEqual(s1.system.uptimeSec, 7200);
    assert.strictEqual(s1.system.procCount, 3);
    assert.strictEqual(s1.system.version, '0.3.0');
    assert.strictEqual(s1.network.wlan0Ip, '192.168.1.44');
    assert.strictEqual(s1.network.wlanBridgeIp, '169.254.1.2');
    assert.strictEqual(s1.network.ifaces[0].name, 'wlan0');
    assert.strictEqual(s1.network.ifaces[0].rxPerSec, null);
    assert.strictEqual(s1.thermal.available, true);
    assert.strictEqual(s1.thermal.zones.length, 3); // 2 valid thermal + 1 hwmon; 999C skipped
    assert.strictEqual(s1.thermal.zones[0].label, 'soc-thermal');
    assert.strictEqual(s1.thermal.zones[0].tempC, 52.4);
    assert.strictEqual(s1.thermal.zones[1].tempC, 48.5);
    assert.strictEqual(s1.thermal.zones[2].label, 'pkg');
    assert.strictEqual(s1.thermal.zones[2].tempC, 61);
    assert.strictEqual(s1.thermal.maxC, 61);
    assert.strictEqual(s1.signals.speedKmh, 0);
    assert.strictEqual(s1.signals.gear, 'P');
    assert.strictEqual(s1.signals.hasGps, false);
    assert.strictEqual(s1.relay.label, 'Live');
    assert.strictEqual(s1.relay.host, '192.168.1.58');
    assert.strictEqual(s1.capture.running, true);
    assert.strictEqual(s1.capture.preset, 'seat');
    assert.strictEqual(s1.capture.eventCount, 3);
    assert.ok(s1.sampleMs >= 0 && s1.sampleMs < 1000, 'sampleMs must reflect wall time, not fake nowMs');

    // Second sample 2 seconds later: CPU & net rate diffs
    statText = [
        'cpu  150 0 150 900 0 0 0 0',
        'cpu0 90 0 90 420 0 0 0 0',
        'cpu1 60 0 60 480 0 0 0 0'
    ].join('\n');
    netText = [
        'Inter-| Receive | Transmit',
        ' face |bytes packets errs drop fifo frame compressed multicast|bytes packets errs drop fifo colls carrier compressed',
        'wlan0: 14096 14 0 0 0 0 0 0 6048 7 0 0 0 0 0 0',
        'wlan_bridge: 1000 1 0 0 0 0 0 0 1000 2 0 0 0 0 0 0', // rx reset -> null rate
        'lo: 500 1 0 0 0 0 0 0 500 1 0 0 0 0 0 0'
    ].join('\n');
    const s2 = x7.sampleSystemStats({
        fs: mockFs,
        os: mockOs,
        nowMs: 1700000002000,
        prev: s1,
        disk: cachedDisk,
        leaseInfo: { available: false, lease: null },
        relay: { connected: false, lastId: 77 }
    });
    assert.strictEqual(s2.cpu.warming, false);
    assert.strictEqual(s2.cpu.overallPct, 50); // +100 busy / +200 total
    assert.strictEqual(s2.cpu.coresPct[0].pct, 80); // +80 busy / +100 total
    assert.strictEqual(s2.cpu.coresPct[1].pct, 20); // +20 busy / +100 total
    assert.strictEqual(s2.network.ifaces[0].rxPerSec, 2048);
    assert.strictEqual(s2.network.ifaces[0].txPerSec, 1024);
    assert.strictEqual(s2.network.ifaces[1].rxPerSec, null, 'counter reset must return null rate');
    assert.strictEqual(s2.network.ifaces[1].txPerSec, 0);
    assert.strictEqual(s2.relay.label, 'Offline');
    assert.strictEqual(s2.capture.running, false);

    // Degraded sample when fs and os are unavailable
    const empty = x7.sampleSystemStats({ fs: null, os: null, nowMs: 1700000005000 });
    assert.strictEqual(empty.cpu.available, false);
    assert.strictEqual(empty.memory.available, false);
    assert.strictEqual(empty.disk.available, false);
    assert.strictEqual(empty.thermal.available, false);
    assert.strictEqual(empty.system.procCount, null);
    assert.strictEqual(empty.system.uptimeSec, null);
    assert.strictEqual(empty.system.version, '0.3.0');

    // UI wiring checks for Stats nav label and live refresh constants
    assert.strictEqual(x7.STATS_REFRESH_MS, 2000);
    assert.strictEqual(x7.STATS_DISK_CACHE_MS, 30000);
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.ok(mainSrc.indexOf("['navStatus', 'status', 'Stats'") >= 0, 'nav label should be Stats');
    assert.ok(mainSrc.indexOf('Computer Stats') >= 0, 'Stats view heading should exist');
    assert.ok(mainSrc.indexOf('startStatsTimer') >= 0, 'stats refresh timer should exist');
});

function runAll(idx) {
    if (idx >= tests.length) {
        console.log('ALL ' + passed + ' x7ai tests passed');
        return;
    }
    const t = tests[idx];
    let ret;
    try {
        ret = t.fn();
    } catch (err) {
        console.error('FAIL ' + t.name);
        console.error(err);
        process.exit(1);
    }
    if (ret && typeof ret.then === 'function') {
        ret.then(function () {
            passed++;
            console.log('PASS ' + t.name);
            runAll(idx + 1);
        }, function (err) {
            console.error('FAIL ' + t.name);
            console.error(err);
            process.exit(1);
        });
    } else {
        passed++;
        console.log('PASS ' + t.name);
        runAll(idx + 1);
    }
}
runAll(0);
