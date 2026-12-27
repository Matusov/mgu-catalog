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
    assert.strictEqual(spec.version, '0.6.9');
    assert.strictEqual(x7.APP_VERSION, '0.6.9');
    assert.strictEqual(x7.signalsEngine.SIGNAL_ENGINE_VERSION, '0.6.9');
    assert.strictEqual(spec.internet, true);
    assert.deepStrictEqual(spec.requires, {
        'mgu-render-id7-touch': '1.4.0',
        'matusov-x7-ai-root': '0.1.6'
    });
    assert.strictEqual(spec.screens[0].fill, true);
    assert.strictEqual(spec.screens[0].hmi, false);
    assert.strictEqual(spec.screens[0].backArrow, false);
    assert.ok(Array.isArray(spec.settings));

    const ifaces = Object.keys(spec.signals).sort();
    assert.strictEqual(ifaces.length, 29, 'expected exact 29 read-only interfaces in 0.4.0 manifest');
    ifaces.forEach(function (iface) {
        const entry = spec.signals[iface];
        assert.ok(typeof entry._optional === 'string' && entry._optional.length > 0, iface + ' must be _optional');
        Object.keys(entry).forEach(function (k) {
            if (k[0] === '_') return;
            assert.ok(entry[k] === 'r' || entry[k] === 's' || entry[k] === 'rs',
                iface + '.' + k + ' must be read-only (no w), got ' + entry[k]);
        });
        if (iface === 'com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu') {
            assert.deepStrictEqual(entry._methods, ['sendTasuRequest']);
            assert.deepStrictEqual(entry._broadcasts, ['sendTasuResponse']);
        } else {
            assert.strictEqual(entry._methods, undefined, iface + ' must not declare methods');
            assert.strictEqual(entry._broadcasts, undefined, iface + ' must not declare broadcasts');
        }
    });

    // Banned interfaces & write fields must never appear
    const appJsonSrc = fs.readFileSync(path.join(__dirname, '..', 'app.json'), 'utf8');
    const bannedTokens = [
        'SeatFunction',
        'SeatTargetAdjustment',
        'ControlPaDi',
        'startSeatOperation',
        'aliveSeatOperation',
        'stopSeatOperation',
        'seatAdjustmentDRR',
        'seatAdjustmentPSR',
        '"de.bmw.infotainment.vehicle.Vehicle"',
        'de.bmw.infotainment.vehicle.Charging',
        'Efficiencytainment',
        'LSCDataSink',
        'GuidanceEventList',
        'GuidanceRenderedContent',
        'AndroidAutoProjectedManager',
        'setTargetPosition',
        'controlSeatMemory'
    ];
    bannedTokens.forEach(function (tok) {
        assert.strictEqual(appJsonSrc.indexOf(tok), -1, 'app.json must not contain banned token ' + tok);
    });

    // Exact Seats read-only entries
    assert.strictEqual(spec.signals['com.harman.infotainment.systeminfrastructure.seatcommandproxy.seatcommandproxy.SeatCommandProxyCtrl']._instances, 'Inst1');
    assert.strictEqual(spec.signals['com.harman.infotainment.systeminfrastructure.seatcommandproxy.seatcommandproxy.SeatCommandProxyCtrl'].seatProxySeatOperationStatus, 'rs');
    assert.strictEqual(spec.signals['de.bmw.infotainment.misc.ComfortFunctionIuK']._instances, '1');
    assert.strictEqual(spec.signals['de.bmw.infotainment.misc.ComfortFunctionIuK'].statusSeatMassageRL, 'rs');
    assert.strictEqual(spec.signals['de.bmw.infotainment.misc.ComfortFunctionIuK'].statusSeatMassageRR, 'rs');

    // Exact EnvironmentalInformation, TPMS, KombiIF
    assert.strictEqual(spec.signals['de.bmw.infrastructure.EnvironmentalInformation'].ExteriorTemperature, 's');
    assert.strictEqual(spec.signals['de.bmw.infrastructure.EnvironmentalInformation'].UnitBN2020, 'rs');
    assert.strictEqual(spec.signals['de.bmw.infotainment.vehicle.TPMS'].statusTyrePressure, 'rs');
    assert.strictEqual(spec.signals['de.bmw.infotainment.vehicle.TPMS'].statusTyreTemperature, 'rs');
    assert.strictEqual(spec.signals['de.bmw.infotainment.vehicle.TPMS'].statusTargetTyrePressure, 'rs');
    assert.strictEqual(spec.signals['de.bmw.infotainment.KombiIF'].statusRangeTankStatus, 'rs');
    assert.strictEqual(spec.signals['de.bmw.infotainment.KombiIF'].timeDateUTC, 'rs');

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
test('navView and backAction manage 5-item primary rail, More tools, back transitions, sensors redirect, and keypad overlay', function () {
    assert.deepStrictEqual(x7.PRIMARY_NAV, ['home', 'feed', 'dashboard', 'messages', 'more']);
    assert.deepStrictEqual(x7.TOOL_VIEWS, ['status', 'signals', 'capture', 'faults', 'coding', 'settings']);
    assert.strictEqual(x7.MORE_TOOLS.length, 6);
    assert.deepStrictEqual(x7.VIEWS, ['home', 'feed', 'dashboard', 'messages', 'more', 'status', 'signals', 'capture', 'faults', 'coding', 'settings']);
    assert.strictEqual(x7.buildSensorCards, undefined, 'buildSensorCards must be removed');
    assert.strictEqual(x7.formatSensorValue, undefined, 'formatSensorValue must be removed');
    assert.strictEqual(x7.validView('sensors'), 'status');
    assert.strictEqual(x7.validView('SENSORS'), 'status');
    assert.strictEqual(x7.validView('terminal'), 'home');
    assert.strictEqual(x7.validView('signals'), 'signals');
    assert.strictEqual(x7.validView('capture'), 'capture');
    assert.strictEqual(x7.validView('faults'), 'faults');
    assert.strictEqual(x7.validView('coding'), 'coding');
    assert.strictEqual(x7.validView('unknown'), 'home');

    const st = { activeView: 'home' };
    assert.strictEqual(x7.backAction(st), 'exit');
    assert.strictEqual(x7.navView(st, 'feed'), 'feed');
    assert.strictEqual(x7.backAction(st), 'home');
    assert.strictEqual(x7.navView(st, 'dashboard'), 'dashboard');
    assert.strictEqual(x7.backAction(st), 'home');
    assert.strictEqual(x7.navView(st, 'messages'), 'messages');
    assert.strictEqual(x7.backAction(st), 'home');
    assert.strictEqual(x7.navView(st, 'more'), 'more');
    assert.strictEqual(x7.backAction(st), 'home');
    assert.strictEqual(x7.navView(st, 'status'), 'status');
    assert.strictEqual(st.activeView, 'status');
    assert.strictEqual(x7.backAction(st), 'more');
    assert.strictEqual(x7.navView(st, 'signals'), 'signals');
    assert.strictEqual(x7.backAction(st), 'more');
    assert.strictEqual(x7.navView(st, 'capture'), 'capture');
    assert.strictEqual(x7.backAction(st), 'more');
    assert.strictEqual(x7.navView(st, 'faults'), 'faults');
    assert.strictEqual(x7.backAction(st), 'more');
    assert.strictEqual(x7.navView(st, 'coding'), 'coding');
    assert.strictEqual(x7.backAction(st), 'more');
    assert.strictEqual(x7.navView(st, 'sensors'), 'status');
    assert.strictEqual(st.activeView, 'status');
    assert.strictEqual(x7.navView(st, 'settings'), 'settings');
    assert.strictEqual(st.activeView, 'settings');
    assert.strictEqual(x7.backAction(st), 'more');
    assert.strictEqual(x7.navView(st, 'invalid_view'), 'settings');
    assert.strictEqual(x7.navView(st, 'TERMINAL'), 'home');
    assert.strictEqual(st.activeView, 'home');
    assert.strictEqual(x7.backAction({ activeView: 'settings', keypad: { open: true } }), 'closeKeypad');

    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.strictEqual(mainSrc.indexOf('navSensors'), -1, 'navSensors must be removed');
    assert.strictEqual(mainSrc.indexOf('sideSensors'), -1, 'sideSensors must be removed');
    assert.strictEqual(mainSrc.indexOf("state.activeView === 'sensors'"), -1, 'sensors view branch must be removed');
    assert.ok(mainSrc.indexOf("state.activeView === 'home'") >= 0, 'home view branch must exist');
    assert.ok(mainSrc.indexOf("state.activeView === 'feed'") >= 0, 'feed view branch must exist');
    assert.ok(mainSrc.indexOf("state.activeView === 'more'") >= 0, 'more view branch must exist');
    assert.ok(mainSrc.indexOf("state.activeView === 'status'") >= 0, 'status view branch must exist');
    assert.ok(mainSrc.indexOf("state.activeView === 'signals'") >= 0, 'signals view branch must exist');
    assert.ok(mainSrc.indexOf("state.activeView === 'capture'") >= 0, 'capture view branch must exist');
    assert.ok(mainSrc.indexOf("state.activeView === 'faults'") >= 0, 'faults view branch must exist');
    assert.ok(mainSrc.indexOf("state.activeView === 'coding'") >= 0, 'coding view branch must exist');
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
    assert.strictEqual(byKey.version, 'X7 AI 0.6.9');
    assert.strictEqual(byKey.lowPower, 'ON (15s/60s poll)');
    assert.strictEqual(byKey.rootHelper, 'on-demand');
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
    assert.strictEqual(snap.version, '0.6.9');
    assert.strictEqual(snap.readOnly, true);
    assert.strictEqual(snap.speedKmh, null);
    assert.strictEqual(snap.gear, null);
    assert.strictEqual(snap.gps, null);
    assert.deepStrictEqual(snap.present, []);
    assert.deepStrictEqual(snap.missing, ['speed', 'gear', 'gps']);
    assert.ok(snap.scales && snap.scales.speed && snap.scales.gear && snap.scales.gps);
    assert.strictEqual(snap.available.length, x7.SIGNAL_DEFS.length);
    assert.strictEqual(snap.available[0].key, 'speed');
    assert.strictEqual(snap.available[0].present, false);
    assert.strictEqual(snap.decoded.electrical.v12, null);
    assert.strictEqual(snap.decoded.electrical.soc12Pct, null);
});

test('buildSnapshot decodes verified BMW speed (x0.015625)/gear/GPS signals', function () {
    const raw = {
        speed: { speedVehicleCentreOfGravity: 2688 }, // 2688 * 0.015625 = 42.0 km/h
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
    const byKey = {};
    snap.available.forEach(function (a) { byKey[a.key] = a.present; });
    assert.strictEqual(byKey.speed, true);
    assert.strictEqual(byKey.gear, true);
    assert.strictEqual(byKey.gps, true);
    assert.strictEqual(byKey.gpsCan, false);
    assert.ok(typeof snap.raw.speed === 'string');
    const summary = x7.formatSnapshotSummary(snap);
    assert.ok(summary.indexOf('spd=42km/h') >= 0);
    assert.ok(summary.indexOf('gear=D') >= 0);
    assert.ok(summary.indexOf('gps=39.891235,-74.921234') >= 0);
    assert.ok(summary.indexOf('3/3') >= 0);
});

test('decodeSpeed and decodeGear handle sentinels and DataPowerTrain2', function () {
    assert.strictEqual(x7.decodeSpeed({ speedVehicleCentreOfGravity: 0 }), 0);
    assert.strictEqual(x7.decodeSpeed({ speedVehicleCentreOfGravity: 6400 }), 100);
    assert.strictEqual(x7.decodeSpeed({ speedVehicleCentreOfGravity: 65535 }), null);
    assert.strictEqual(x7.decodeSpeed({ speedVehicleCentreOfGravity: -5 }), null);
    assert.strictEqual(x7.decodeSpeed({ speedVehicleCentreOfGravity: 99999 }), null);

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
    const byKey = {};
    snap.available.forEach(function (a) { byKey[a.key] = a.present; });
    assert.strictEqual(byKey.speed, false);
    assert.strictEqual(byKey.gear, false);
    assert.strictEqual(byKey.gps, false);
    assert.strictEqual(byKey.gpsCan, true);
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
    const res = x7.applyQueueItems(initial, batch, 50, 14);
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
    const capped = x7.applyQueueItems(res.state, many, 50, 79);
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
    ], 50, 102);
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
        assert.strictEqual(report.version, '0.6.9');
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
        assert.strictEqual(full.version, '0.6.9');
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
        assert.strictEqual(basic.version, '0.6.9');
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
        version: '0.6.9',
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
    assert.strictEqual(x7.APP_VERSION, '0.6.9');
    assert.ok(x7.DISCOVER_OPS.indexOf('list') >= 0);
    assert.ok(x7.DISCOVER_OPS.indexOf('capture_start') >= 0);
    assert.ok(x7.DISCOVER_OPS.indexOf('capture_stop') >= 0);
    assert.ok(x7.DISCOVER_OPS.indexOf('capture_status') >= 0);
    assert.ok(x7.DISCOVER_OPS.indexOf('activity') >= 0);
    assert.ok(x7.DISCOVER_OPS.indexOf('root_probe') >= 0);
    assert.ok(x7.DISCOVER_OPS.indexOf('root_scan') >= 0);

    const applied = x7.applyQueueItems({ lines: [], lastId: 20 }, [
        { id: 21, type: 'say', role: 'x7', text: 'hi', ts: 100 },
        { id: 22, type: 'discover', op: 'list', params: { path: '/etc' }, ts: 101 },
        { id: 23, type: 'discover', op: 'exec_shell', params: { cmd: 'id' }, ts: 102 }
    ], 50, 102);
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

    // Basic static guard against post-Node-8 APIs/syntax across all root JS files
    ['main.js', 'bg-theme.js', 'signals-engine.js', 'uds-v12.js', 'uds-dtc.js', 'spool-alerts.js', 'panels-ui.js', 'root-client.js'].forEach(function (fn) {
        const src = fs.readFileSync(path.join(__dirname, '..', fn), 'utf8');
        ['withFileTypes', 'rmSync', '.replaceAll(', '.flatMap(', 'Object.fromEntries(', 'Promise.allSettled(', '?.', '??'].forEach(function (tok) {
            assert.strictEqual(src.indexOf(tok), -1, fn + ' must stay Node 8 compatible; found ' + tok);
        });
        assert.strictEqual(/catch\s*\{/.test(src), false, fn + ': optional catch binding not allowed in Node 8');
    });

    return x7.runDiscover({ op: 'exec_shell', params: { cmd: 'uname' } }).then(function (rep) {
        assert.strictEqual(rep.kind, 'discover');
        assert.strictEqual(rep.version, '0.6.9');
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
        assert.strictEqual(rep.version, '0.6.9');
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
        version: '0.6.9',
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
    assert.strictEqual(s1.system.version, '0.6.9');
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

    // Later samples: 500ms CPU tick, then slow-cache expiry net rate diffs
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
    // 500ms tick: CPU live, slow network/thermal cached from s1
    const sMid = x7.sampleSystemStats({
        fs: mockFs, os: mockOs, nowMs: 1700000000500, prev: s1,
        disk: cachedDisk, leaseInfo: { available: false, lease: null },
        relay: { connected: false, lastId: 77 }
    });
    assert.strictEqual(sMid.cpu.overallPct, 50, 'CPU% must update on 500ms tick');
    assert.strictEqual(sMid.network.ifaces, s1.network.ifaces, 'network cached 5s');
    assert.strictEqual(sMid.thermal, s1.thermal, 'thermal cached 5s');
    assert.strictEqual(sMid._slow.ts, s1._slow.ts, 'slow cache timestamp held');

    const s2 = x7.sampleSystemStats({
        fs: mockFs,
        os: mockOs,
        nowMs: 1700000006000,
        prev: s1,
        disk: cachedDisk,
        leaseInfo: { available: false, lease: null },
        relay: { connected: false, lastId: 77 }
    });
    assert.strictEqual(s2.cpu.warming, false);
    assert.strictEqual(s2.cpu.overallPct, 50); // +100 busy / +200 total
    assert.strictEqual(s2.cpu.coresPct[0].pct, 80); // +80 busy / +100 total
    assert.strictEqual(s2.cpu.coresPct[1].pct, 20); // +20 busy / +100 total
    assert.ok(Math.abs(s2.network.ifaces[0].rxPerSec - 4096 / 6) < 0.001, 'net rate after 5s slow-cache expiry');
    assert.ok(Math.abs(s2.network.ifaces[0].txPerSec - 2048 / 6) < 0.001);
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
    assert.strictEqual(empty.system.version, '0.6.9');

    // UI wiring checks for Stats nav label and live refresh constants
    assert.strictEqual(x7.STATS_REFRESH_MS, 500);
    assert.strictEqual(x7.STATS_DISK_CACHE_MS, 120000);
    assert.strictEqual(x7.STATS_SLOW_CACHE_MS, 5000);
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.ok(mainSrc.indexOf("title: 'Stats'") >= 0, 'More tool label should be Stats');
    assert.ok(mainSrc.indexOf('Computer Stats') >= 0, 'Stats view heading should exist');
    assert.ok(mainSrc.indexOf('startStatsTimer') >= 0, 'stats refresh timer should exist');
});

// 20. 0.4.0 signals engine decoders, unknown raw preservation, and 240KB raw trim
test('0.4.0 signals engine decodes Cockpit+ fields, preserves raw unknowns, and trims raw first', function () {
    const se = x7.signalsEngine;
    assert.strictEqual(se.decodeSpeed({ speedVehicleCentreOfGravity: 0 }), 0);
    assert.strictEqual(se.decodeSpeed({ speedVehicleCentreOfGravity: 3200 }), 50);
    assert.strictEqual(se.decodeSpeed({ speedVehicleCentreOfGravity: 5120 }), 80);
    assert.strictEqual(se.decodeRpm({ actualValueRPMEngineCrankshaft: 3200 }), 800);
    assert.strictEqual(se.decodeRpm({ actualValueRPMEngineCrankshaft: 65535 }), null);
    assert.strictEqual(se.decodeStatusBattery2({ conditionBatteryChargingCondition: 82 }), 82);
    assert.strictEqual(se.decodeStatusBattery2({ conditionBatteryChargingCondition: 255 }), null);
    assert.deepStrictEqual(se.decodeEngineTemp({ temperatureEngineDrive: 138, temperatureEngineOilDrive: 148 }), { coolantC: 90, oilC: 100 });
    assert.deepStrictEqual(se.decodeEngineTemp({ temperatureEngineDrive: 255, temperatureEngineOilDrive: 255 }), { coolantC: null, oilC: null });
    assert.strictEqual(se.decodeAmbientTemp({ temperatureExterior: 120 }), 20);
    assert.strictEqual(se.decodeCabinTemp({ temperatureInside: 155 }), 21.5);
    assert.strictEqual(se.decodeCabinTemp({ temperatureInside: 255 }), null);
    assert.strictEqual(se.decodePedal({ actualValueAngleAcceleratorPedal: 1000 }), 25);
    assert.strictEqual(se.decodeTorque({ actualValueTorqueCrankshaft: 2447 }), 200);
    assert.strictEqual(se.decodeBoost({ displayBoostPressure: 125 }), 1.25);
    assert.strictEqual(se.decodeDriveMode({ actualValueModeDrivingExperience: 2 }), 'sport');
    assert.strictEqual(se.decodeDriveMode({ actualValueModeDrivingExperience: 'ECO_PRO' }), 'eco');
    assert.deepStrictEqual(se.decodeVehicleCondition({ statusConditionVehicle: 2 }), { code: 2, label: 'PARKEN_BN_IO', parked: true });
    assert.deepStrictEqual(se.decodeVehicleCondition({ statusConditionVehicle: 10 }), { code: 10, label: 'DRIVING', parked: false });
    assert.deepStrictEqual(se.decodeCallState({ aggregatedCallState: 2 }), { code: 2, label: 'Active' });

    const tpms = se.decodeTpms(
        { actualValuePressureTyreFLH: 340, actualValuePressureTyreFRH: 350, actualValuePressureTyreRLH: 380, actualValuePressureTyreRRH: 380 },
        { actualValueTemperatureTyreFLH: 120, actualValueTemperatureTyreFRH: 122, actualValueTemperatureTyreRLH: 118, actualValueTemperatureTyreRRH: 118 },
        { targetPressureTyreFLH: 340 }
    );
    assert.strictEqual(tpms.FL.pressurePsi, 34);
    assert.ok(tpms.FL.pressureBar > 2.2 && tpms.FL.pressureBar < 2.5);
    assert.ok(typeof tpms.FL.tempC === 'number');

    const fieldStore = {
        cds: {
            statusEngineSpeed2: { actualValueRPMEngineCrankshaft: 4800 },
            statusEngineTemperature: { temperatureEngineDrive: 138, temperatureEngineOilDrive: 145 },
            statusBattery2: { conditionBatteryChargingCondition: 78 }
        },
        kombi: {
            statusRangeTankStatus: { range: 512, mileageKilometre: 42000 },
            statusBordcomputerTravelData: { wayPassed: 18.4, rideDurationHours: 0, rideDurationMinutes: 28 },
            statusBordcomputerAverage: { consumptionAverage1BC1: 112, statusUnitOfMeasurementConsumptionBC: 1 }
        },
        seatProxy: {
            seatProxySeatOperationStatus: { opaque: 'abc', rawNum: 77 }
        },
        seatMassage: {
            statusSeatMassageRL: { mode: 1 },
            statusSeatMassageRR: { mode: 0 }
        },
        tpms: {
            statusTyrePressure: { actualValuePressureTyreFLH: 25, actualValuePressureTyreFRH: 25, actualValuePressureTyreRLH: 27, actualValuePressureTyreRRH: 27 }
        }
    };
    const fieldTs = { cds: { statusEngineSpeed2: 9000 } };
    const snap = se.buildSnapshot({ speed: { speedVehicleCentreOfGravity: 6400 } }, 12000, {
        fieldStore: fieldStore,
        fieldTs: fieldTs,
        v12: { voltage: 14.1, source: 'DME F442', ts: 11000, reason: null }
    });
    assert.strictEqual(snap.speedKmh, 100);
    assert.strictEqual(snap.decoded.powertrain.rpm, 1200);
    assert.strictEqual(snap.decoded.electrical.v12, 14.1);
    assert.strictEqual(snap.decoded.electrical.soc12Pct, 78);
    assert.strictEqual(snap.decoded.fuelTrip.rangeKm, 512);
    assert.strictEqual(snap.decoded.fuelTrip.odoKm, 42000);
    assert.strictEqual(snap.decoded.fuelTrip.tripDistKm, 18.4);
    assert.strictEqual(snap.decoded.fuelTrip.avgFuelL100, 11.2);
    assert.strictEqual(snap.decoded.seats.raw, true, 'unknown seat fields must be labeled raw');
    assert.strictEqual(snap.agesMs['de.bmw.infotainment.vehicle.CDS.statusEngineSpeed2'], 3000);

    // 240KB raw trim keeps decoded intact
    const bigStore = {};
    for (let i = 0; i < 40; i++) {
        bigStore['k' + i] = new Array(200).join('Z');
    }
    const bigSnap = se.buildSnapshot({ speed: { speedVehicleCentreOfGravity: 3200 } }, 5000, {
        fieldStore: { kombi: bigStore },
        maxBytes: 1800
    });
    assert.strictEqual(bigSnap.truncated, true);
    assert.strictEqual(bigSnap.speedKmh, 50, 'decoded speed must survive raw trim');
    assert.ok(bigSnap.approxBytes <= 1800 || Object.keys(bigSnap.rawFields).length === 0);
});

// 21. 0.4.0 UDS F442 request builder, allowlist guard, sleep guard, TASU frame & response parse
test('0.4.0 UDS F442 request builder, allowlist guard, sleep guard, and response parser', function () {
    const uds = x7.udsV12;
    const cands = uds.buildV12Candidates();
    assert.strictEqual(cands.length, 3);
    assert.strictEqual(cands[0].ecu, 0x12);
    assert.strictEqual(cands[0].sid, 0x22);
    assert.deepStrictEqual(cands[0].data, [0xF4, 0x42]);
    assert.strictEqual(cands[1].ecu, 0x07);
    assert.strictEqual(cands[2].sid, 0x01);
    assert.deepStrictEqual(cands[2].data, [0x42]);

    const req = uds.buildTasuRequest(0x12, 0x22, [0xF4, 0x42]);
    assert.strictEqual(req.sourceAddress, 0xF2);
    assert.strictEqual(req.targetAddress, 0x12);
    assert.strictEqual(req.serviceID, 0x22);
    assert.strictEqual(req.udsDataLength, 2);

    // Block all write/forbidden services & wrong DIDs & functional requests
    [0x14, 0x2E, 0x27, 0x10, 0x11, 0x28, 0x2F, 0x31, 0x3E, 0x85].forEach(function (sid) {
        assert.throws(function () { uds.checkReadOnlyRequest(0x12, sid, [0xF4, 0x42], false); });
    });
    assert.throws(function () { uds.checkReadOnlyRequest(0x12, 0x22, [0xF1, 0x90], false); });
    assert.throws(function () { uds.checkReadOnlyRequest(0xDF, 0x22, [0xF4, 0x42], true); });
    assert.throws(function () { uds.checkReadOnlyRequest(0x12, 0x01, [0x0C], false); });

    // Parse positive DME 62 F4 42 reply (12.64V = 0x3160)
    const frameBuf = [0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x12, 0x00, 0x00, 0x62, 0xF4, 0x42, 0x31, 0x60];
    const parsedFrame = uds.parseTasuFrame({ errorCode: 'NO_ERROR', udsResponse: frameBuf });
    assert.strictEqual(parsedFrame.ok, true);
    assert.strictEqual(parsedFrame.ecu, 0x12);
    const v12 = uds.parseV12Reply(parsedFrame.uds, cands[0]);
    assert.strictEqual(v12.ok, true);
    assert.strictEqual(v12.voltage, 12.64);

    // Parse OBD 01 42 positive reply (13.80V = 0x35E8)
    const obdRes = uds.parseV12Reply([0x41, 0x42, 0x35, 0xE8], cands[2]);
    assert.strictEqual(obdRes.ok, true);
    assert.strictEqual(obdRes.voltage, 13.8);

    // Parse NRC & transport reject
    const nrcRes = uds.parseV12Reply([0x7F, 0x22, 0x31], cands[0]);
    assert.strictEqual(nrcRes.ok, false);
    assert.ok(nrcRes.reason.indexOf('NRC 0x31') >= 0);
    const rejFrame = uds.parseTasuFrame({ udsResponse: [0x00, 0x00, 0x7F, 0x00, 0x21] });
    assert.strictEqual(rejFrame.ok, false);

    // Sleep guard
    const sg = uds.createSleepGuard();
    assert.strictEqual(sg.isLockedOrAsleep(), false);
    sg.update({ statusConditionVehicle: 2 }, 1000);
    assert.strictEqual(sg.isLockedOrAsleep(), true);
    assert.strictEqual(sg.isParkedPastGrace(2000), false);
    assert.strictEqual(sg.isParkedPastGrace(62000), true);
    sg.update({ statusConditionVehicle: 10 }, 63000);
    assert.strictEqual(sg.isLockedOrAsleep(), false);

    // V12Reader degrades cleanly when TASU unavailable & honors sleep guard
    const rUnavail = new uds.V12Reader({ signalsApi: null, sleepGuard: sg });
    const rParked = new uds.V12Reader({
        signalsApi: { proxy: function () { return Promise.resolve({}); }, on: function () {}, call: function () {} },
        sleepGuard: uds.createSleepGuard()
    });
    rParked.sleepGuard.update({ statusConditionVehicle: 1 }, 1000);
    assert.ok(rParked.pollMs >= 30000);

    return Promise.all([rUnavail.readOnce(5000), rParked.readOnce(5000)]).then(function (rs) {
        assert.strictEqual(rs[0].voltage, null);
        assert.strictEqual(rs[0].reason, 'tasu_api_unavailable');
        assert.strictEqual(rs[1].reason, 'sleep_guard_parked');
        assert.strictEqual(rParked.stats.sleepSkipped, 1);
    });
});

// 22. 0.4.0 health alerts thresholds, cooldown, and mute toggle
test('0.4.0 health alerts thresholds, cooldown, and mute toggle', function () {
    const sa = x7.spoolAlerts;
    const st = sa.createAlertState();
    const r1 = sa.evaluateHealthAlerts({
        soc12Pct: 48,
        v12: 11.4,
        diskRootPct: 95,
        load1: 6.2,
        coreCount: 2,
        thermalMaxC: 88,
        wifiLeaseLost: true
    }, st, 1000, { enabled: true });
    assert.strictEqual(r1.active.length, 6);
    assert.strictEqual(r1.fired.length, 6);

    // Within cooldown -> no spam
    const r2 = sa.evaluateHealthAlerts({
        soc12Pct: 48,
        v12: 11.4,
        diskRootPct: 95
    }, st, 1000 + 60000, { enabled: true });
    assert.strictEqual(r2.active.length, 3);
    assert.strictEqual(r2.fired.length, 0);

    // After cooldown -> fires again
    const r3 = sa.evaluateHealthAlerts({ v12: 11.3 }, st, 1000 + sa.ALERT_THRESHOLDS.cooldownMs + 1, { enabled: true });
    assert.strictEqual(r3.fired.length, 1);

    // Disabled -> clears active & fires nothing
    const r4 = sa.evaluateHealthAlerts({ v12: 10.5 }, st, 999999, { enabled: false });
    assert.strictEqual(r4.active.length, 0);
    assert.strictEqual(r4.fired.length, 0);
});

// 23. 0.4.0 offline spool cap, drop oldest, disk atomic-ish write & flush with fake fs
test('0.4.0 offline spool enforces caps, drops oldest, and flushes with fake fs', function () {
    const sa = x7.spoolAlerts;
    const files = {};
    const fakeFs = {
        existsSync: function () { return true; },
        mkdirSync: function () {},
        readdirSync: function () { return Object.keys(files); },
        statSync: function (p) {
            const k = path.basename(p);
            if (!(k in files)) throw new Error('ENOENT');
            return { size: Buffer.byteLength(files[k], 'utf8') };
        },
        readFileSync: function (p) {
            const k = path.basename(p);
            return files[k];
        },
        writeFileSync: function (p, content) {
            files[path.basename(p)] = String(content);
        },
        renameSync: function (a, b) {
            const ka = path.basename(a);
            const kb = path.basename(b);
            files[kb] = files[ka];
            delete files[ka];
        },
        unlinkSync: function (p) {
            delete files[path.basename(p)];
        }
    };

    const sp = sa.createSpool({ fs: fakeFs, dataDir: '/fake', maxReports: 3, maxBytes: 1200 });
    assert.strictEqual(sp.status().mode, 'disk');
    for (let i = 1; i <= 5; i++) {
        sp.enqueue({ commandId: i, snapshot: { n: i } });
    }
    const st = sp.status();
    assert.strictEqual(st.count, 3);
    assert.strictEqual(st.dropped, 2);

    // Flush stops on failure without losing remaining
    const sent = [];
    return sp.flush(function (cmdId) {
        if (sent.length === 1) return Promise.resolve(false);
        sent.push(cmdId);
        return Promise.resolve(true);
    }, 5).then(function (f1) {
        assert.strictEqual(f1.flushed, 1);
        assert.strictEqual(f1.remaining, 2);
        return sp.flush(function (cmdId) {
            sent.push(cmdId);
            return Promise.resolve(true);
        }, 5);
    }).then(function (f2) {
        assert.strictEqual(f2.flushed, 2);
        assert.strictEqual(f2.remaining, 0);
        // Oldest 2 were dropped -> flushed 3,4,5
        assert.deepStrictEqual(sent, [3, 4, 5]);
        // Memory fallback when dataDir unavailable
        const memSpool = sa.createSpool({ fs: null, dataDir: '' });
        assert.strictEqual(memSpool.status().mode, 'memory');
        assert.ok(memSpool.status().note.indexOf('memory') >= 0);
    });
});

// 24. 0.4.0 capture battery, trip, and wifi474 alias presets
test('0.4.0 capture presets include battery, trip, and wifi474 alias with signal diffs', function () {
    assert.ok(x7.CAPTURE_PRESETS.indexOf('battery') >= 0);
    assert.ok(x7.CAPTURE_PRESETS.indexOf('trip') >= 0);
    assert.ok(x7.CAPTURE_PRESETS.indexOf('wifi474') >= 0);

    const vBat = x7.validateDiscoverParams('capture_start', { preset: 'battery' });
    assert.strictEqual(vBat.ok, true);
    const vTrip = x7.validateDiscoverParams('capture_start', { preset: 'trip' });
    assert.strictEqual(vTrip.ok, true);
    const vW474 = x7.validateDiscoverParams('capture_start', { preset: 'wifi474' });
    assert.strictEqual(vW474.ok, true);

    const mockFs = { readdirSync: function () { return []; }, statSync: function () { throw new Error('ENOENT'); } };
    const cfgBat = x7.resolveCaptureConfig(vBat.params, { fs: mockFs }, {});
    assert.ok(cfgBat.watchPaths.indexOf('/run/mgu-uplink/lease.json') >= 0);
    const cfgW474 = x7.resolveCaptureConfig(vW474.params, { fs: mockFs }, {});
    assert.ok(cfgW474.procFilter.indexOf('connman') >= 0);
    assert.ok(cfgW474.watchPaths.indexOf('/run/mgu-uplink/lease.json') >= 0);

    const sA = x7.collectCaptureSnapshot(cfgBat, { fs: mockFs, os: { networkInterfaces: function () { return {}; } } }, {
        nowMs: 1000,
        rawSignals: { speed: { speedVehicleCentreOfGravity: 0 } },
        fieldStore: { cds: { statusEngineSpeed2: { actualValueRPMEngineCrankshaft: 3200 }, statusBattery2: { conditionBatteryChargingCondition: 80 } } },
        v12: { voltage: 12.6 }
    });
    const sB = x7.collectCaptureSnapshot(cfgBat, { fs: mockFs, os: { networkInterfaces: function () { return {}; } } }, {
        nowMs: 2000,
        rawSignals: { speed: { speedVehicleCentreOfGravity: 3200 } },
        fieldStore: { cds: { statusEngineSpeed2: { actualValueRPMEngineCrankshaft: 4800 }, statusBattery2: { conditionBatteryChargingCondition: 78 } } },
        v12: { voltage: 13.9 }
    });
    const diffs = x7.diffCaptureSnapshots(sA, sB, 2000);
    const fields = diffs.filter(function (d) { return d.type === 'signal_change'; }).map(function (d) { return d.detail.field; });
    assert.ok(fields.indexOf('speedKmh') >= 0);
    assert.ok(fields.indexOf('rpm') >= 0);
    assert.ok(fields.indexOf('v12') >= 0);
    assert.ok(fields.indexOf('soc12Pct') >= 0);
});

// 25. 0.4.0 async chunked search smoke
test('0.4.0 async chunked searchNameInRootsAsync finds matches', function () {
    const tmp = makeTempDir('x7_async_');
    try {
        fs.writeFileSync(path.join(tmp, 'seat_test.conf'), 'ok');
        fs.writeFileSync(path.join(tmp, 'other.txt'), 'nope');
        return x7.searchNameInRootsAsync(fs, [tmp], ['seat'], 3, 50, 500, function () { return false; }, 1).then(function (res) {
            assert.strictEqual(res.entries.length, 1);
            assert.ok(res.entries[0].name === 'seat_test.conf');
        });
    } finally {
        rmTree(tmp);
    }
});

// 26. 0.4.0 panels render smoke (Signals, Capture, Faults, Coding at 1600x520 and 1600x600) + Coding no write buttons
test('0.4.0 panels render smoke at 1600x520 and 1600x600 with no Coding write buttons', function () {
    const makeFakeCanvas = function () {
        const texts = [];
        const btns = [];
        const cv = {
            texts: texts,
            btns: btns,
            fillRect: function () {},
            roundRect: function () {},
            strokeRoundRect: function () {},
            circle: function () {},
            line: function () {},
            polyline: function () {},
            arc: function () {},
            clip: function () {},
            noclip: function () {},
            text: function (s) { texts.push(String(s)); }
        };
        const helpers = {
            txt: function (s) { texts.push(String(s)); },
            rr: function () {},
            btn: function (id) { btns.push(id); },
            drawPill: function () {},
            pillWidth: 78,
            barColors: ['#22a2e8', '#1f44b8', '#d41f3a'],
            cardBg: '#191d26',
            cardEdge: '#2d3342',
            divCol: '#2d3342'
        };
        return { cv: cv, helpers: helpers };
    };

    const sizes = [
        { left: 88, right: 1600, panelY: 46, panelH: 474 }, // 1600x520
        { left: 88, right: 1600, panelY: 46, panelH: 554 }  // 1600x600
    ];
    sizes.forEach(function (rect) {
        const f1 = makeFakeCanvas();
        x7.panelsUi.renderSignalsPanel(f1.cv, rect, { snap: x7.buildSnapshot({}, 1000), nowMs: 1000, scrollY: 0 }, f1.helpers);
        assert.ok(f1.cv.texts.indexOf('Live Signals') >= 0);

        const f2 = makeFakeCanvas();
        x7.panelsUi.renderCapturePanel(f2.cv, rect, { captureState: null, spoolStatus: x7.spoolAlerts.createSpool({}).status(), selectedPreset: 'battery', nowMs: 1000 }, f2.helpers);
        assert.ok(f2.cv.texts.indexOf('Event Capture') >= 0);
        assert.ok(f2.cv.texts.indexOf('OFFLINE SPOOL') >= 0);
        assert.ok(f2.cv.btns.indexOf('capPreset_battery') >= 0);
        assert.ok(f2.cv.btns.indexOf('capPreset_trip') >= 0);

        const f3 = makeFakeCanvas();
        x7.panelsUi.renderFaultsPanel(f3.cv, rect, { activeAlerts: [], faultLogLines: [], stats: {}, snap: x7.buildSnapshot({}, 1000), alertsEnabled: true, dtcScan: null, dtcScanning: false, scrollY: 0 }, f3.helpers);
        assert.ok(f3.cv.btns.indexOf('faultsScan') >= 0, 'Faults panel must have Scan Faults button');
        assert.strictEqual(f3.cv.btns.indexOf('faultsClear'), -1, 'Faults panel must not have clear button');
        assert.ok(f3.cv.texts.some(function (t) { return t.indexOf('No faults scanned yet') >= 0; }));
        assert.strictEqual(f3.cv.texts.some(function (t) { return /^Clear( Faults| DTCs?)?$/i.test(t.trim()); }), false,
            'Faults panel must not render a Clear button');

        const f4 = makeFakeCanvas();
        x7.panelsUi.renderCodingPanel(f4.cv, rect, { catalog: x7.spoolAlerts.CODING_CATALOG, scrollY: 0, selectedId: 'legal_disclaimer', preparedRequests: {} }, f4.helpers);
        assert.ok(f4.cv.texts.some(function (t) { return t.indexOf('ENET laptop only') >= 0; }));
        assert.ok(f4.cv.btns.indexOf('codingPrepare') >= 0, 'Coding panel must have Prepare Request button');
        assert.ok(f4.cv.btns.some(function (b) { return b.indexOf('codingOpt_') === 0; }), 'Coding options must be selectable');
        f4.cv.btns.forEach(function (bid) {
            assert.ok(bid === 'codingPrepare' || bid.indexOf('codingOpt_') === 0, 'unexpected button on Coding panel: ' + bid);
        });
        assert.strictEqual(f4.cv.texts.some(function (t) { return /^(Apply|Write|Code Now|Flash|Save Coding|Execute|Run Coding|Clear)$/i.test(t.trim()); }), false,
            'Coding panel must not contain write button text');
    });
});

// 27. 0.4.1 low-power defaults, no pollMs, handler gates, poll backoff, stats tick, and render coalescing
test('0.4.1 low-power mode defaults ON, removes pollMs:2000, gates signals, and backs off relay polls', function () {
    assert.strictEqual(x7.APP_VERSION, '0.6.9');
    assert.strictEqual(x7.LOW_POWER_DEFAULT, true);
    assert.strictEqual(x7.POLL_INTERVAL_LP_FG_MS, 15000);
    assert.strictEqual(x7.POLL_INTERVAL_LP_BG_MS, 60000);
    assert.strictEqual(x7.POLL_INTERVAL_NORMAL_MS, 3000);
    assert.strictEqual(x7.POLL_BACKOFF_MAX_MS, 120000);
    assert.strictEqual(x7.STATS_REFRESH_MS, 500);
    assert.strictEqual(x7.STATS_DISK_CACHE_MS, 120000);
    assert.strictEqual(x7.MINIMAL_SIGNAL_THROTTLE_MS, 5000);
    assert.strictEqual(x7.SIGNALS_ACTIVE_MAX_MS, 120000);
    assert.strictEqual(x7.SIGNALS_UNKNOWN_PARKED_MAX_MS, 60000);
    assert.strictEqual(x7.PROBE_SETTLE_MS, 1500);

    // No pollMs continuous re-read in main.js
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.strictEqual(mainSrc.indexOf('pollMs: 2000'), -1, 'main.js must not pass pollMs: 2000');
    assert.strictEqual(mainSrc.indexOf('signalsApi.watch(def.iface, inst, handlers, log, {'), -1,
        'signalsApi.watch must not receive opts object with pollMs');
    assert.ok(mainSrc.indexOf('signalsApi.watch(def.iface, inst, handlers, log);') >= 0,
        'signalsApi.watch must be called without opts.pollMs');
    // Check signal handler block never calls requestRender/draw
    const watchStart = mainSrc.indexOf('SIGNAL_DEFS.forEach(function (def)');
    const watchEnd = mainSrc.indexOf('v12Reader = new udsV12.V12Reader', watchStart);
    assert.ok(watchStart > 0 && watchEnd > watchStart);
    const watchBlock = mainSrc.slice(watchStart, watchEnd);
    assert.strictEqual(watchBlock.indexOf('requestRender'), -1, 'signal handlers must never render');
    assert.strictEqual(watchBlock.indexOf('draw('), -1, 'signal handlers must never call draw');

    // loadState / saveState lowPower default ON and persistence
    const store = {};
    const mockSettings = {
        get: function (k) { return store[k]; },
        set: function (k, v) { store[k] = v; }
    };
    const loadedDefault = x7.loadState(mockSettings);
    assert.strictEqual(loadedDefault.lowPower, true, 'lowPower must default ON');
    x7.saveState(mockSettings, { lines: [], lastId: 0, lowPower: false });
    assert.strictEqual(store[x7.SETTINGS_KEYS.lowPower], 'false');
    assert.strictEqual(x7.loadState(mockSettings).lowPower, false);
    x7.saveState(mockSettings, { lines: [], lastId: 0, lowPower: true });
    assert.strictEqual(store[x7.SETTINGS_KEYS.lowPower], 'true');
    assert.strictEqual(x7.loadState(mockSettings).lowPower, true);

    // shouldStoreSignal gating + 5s minimal throttle
    const lastMin = {};
    assert.strictEqual(x7.shouldStoreSignal('cds', 'statusEngineSpeed2', { lowPower: true, signalsActive: false, nowMs: 1000, lastMinimalTs: lastMin }).store, false);
    assert.strictEqual(x7.shouldStoreSignal('tpms', 'statusTyrePressure', { lowPower: true, signalsActive: false, nowMs: 1000, lastMinimalTs: lastMin }).store, true); // anomaly field, throttled minimal
    assert.strictEqual(x7.shouldStoreSignal('speed', 'statusVehicleMass', { lowPower: true, signalsActive: false, nowMs: 1000, lastMinimalTs: lastMin }).store, false);
    const gSpd1 = x7.shouldStoreSignal('speed', 'statusCarSpeed2', { lowPower: true, signalsActive: false, nowMs: 1000, lastMinimalTs: lastMin });
    assert.strictEqual(gSpd1.store, true);
    assert.strictEqual(gSpd1.minimal, true);
    lastMin['speed.statusCarSpeed2'] = 1000;
    assert.strictEqual(x7.shouldStoreSignal('speed', 'statusCarSpeed2', { lowPower: true, signalsActive: false, nowMs: 4000, lastMinimalTs: lastMin }).store, false);
    assert.strictEqual(x7.shouldStoreSignal('speed', 'statusCarSpeed2', { lowPower: true, signalsActive: false, nowMs: 6000, lastMinimalTs: lastMin }).store, true);
    assert.strictEqual(x7.shouldStoreSignal('gear', 'statusGearboxDrive', { lowPower: true, signalsActive: false, nowMs: 1000, lastMinimalTs: {} }).store, true);
    assert.strictEqual(x7.shouldStoreSignal('gear', 'DataPowerTrain2', { lowPower: true, signalsActive: false, nowMs: 1000, lastMinimalTs: {} }).store, true);
    assert.strictEqual(x7.shouldStoreSignal('vehicleCondition', 'VehicleCondition', { lowPower: true, signalsActive: false, nowMs: 1000, lastMinimalTs: {} }).store, true);
    assert.strictEqual(x7.shouldStoreSignal('vehicleCondition', 'vehicleConditionNoCrc', { lowPower: true, signalsActive: false, nowMs: 1000, lastMinimalTs: {} }).store, true);
    // Active window or lowPower OFF allows all fields
    assert.strictEqual(x7.shouldStoreSignal('cds', 'statusEngineSpeed2', { lowPower: true, signalsActive: true, nowMs: 1000, lastMinimalTs: lastMin }).store, true);
    assert.strictEqual(x7.shouldStoreSignal('tpms', 'statusTyrePressure', { lowPower: false, signalsActive: false, nowMs: 1000, lastMinimalTs: lastMin }).store, true);

    // isVehicleParked
    assert.strictEqual(x7.isVehicleParked({ speedKmh: 0 }), true);
    assert.strictEqual(x7.isVehicleParked({ speedKmh: 0.5 }), true);
    assert.strictEqual(x7.isVehicleParked({ gear: 'P' }), true);
    assert.strictEqual(x7.isVehicleParked({ speedKmh: 15, gear: 'D' }), false);
    assert.strictEqual(x7.isVehicleParked({ gear: 'D' }), false);
    assert.strictEqual(x7.isVehicleParked({}), null);

    // activateSignalsWindow max 120s for probe/scan, capture allows full duration, expireSignalsWindow
    const act = x7.createSignalActivityState();
    assert.strictEqual(x7.isSignalsActive({ lowPower: true, activityState: act, nowMs: 1000, pageVisible: true, activeView: 'terminal', parked: true }).active, false);
    const probeWin = x7.activateSignalsWindow(act, 'probe', 999999, 1000);
    assert.strictEqual(probeWin.durationMs, 120000);
    assert.strictEqual(x7.isSignalsActive({ lowPower: true, activityState: act, nowMs: 50000, pageVisible: false, activeView: 'terminal', parked: false }).active, true);
    assert.strictEqual(x7.isSignalsActive({ lowPower: true, activityState: act, nowMs: 121000, pageVisible: false, activeView: 'terminal', parked: false }).active, false);
    const capWin = x7.activateSignalsWindow(act, 'capture:trip', 300000, 121000);
    assert.strictEqual(capWin.durationMs, 300000);
    assert.strictEqual(x7.expireSignalsWindow(act, 421000).expired, true);
    assert.strictEqual(act.activeUntil, 0);

    // Signals panel foreground click gate: active regardless of parked state; auto-pauses on leaving/hidden
    const act2 = x7.createSignalActivityState();
    assert.strictEqual(x7.isSignalsActive({ lowPower: true, activityState: act2, nowMs: 1000, pageVisible: true, activeView: 'signals', parked: true }).active, true);
    assert.strictEqual(x7.isSignalsActive({ lowPower: true, activityState: act2, nowMs: 1000, pageVisible: true, activeView: 'signals', parked: false }).active, true);
    assert.strictEqual(x7.isSignalsActive({ lowPower: true, activityState: act2, nowMs: 1000, pageVisible: true, activeView: 'signals', parked: null }).active, true);
    assert.strictEqual(x7.isSignalsActive({ lowPower: true, activityState: act2, nowMs: 999999, pageVisible: true, activeView: 'signals', parked: null }).active, true);
    assert.strictEqual(x7.isSignalsActive({ lowPower: true, activityState: act2, nowMs: 999999, pageVisible: true, activeView: 'terminal', parked: true }).active, false);
    assert.strictEqual(x7.isSignalsActive({ lowPower: true, activityState: act2, nowMs: 999999, pageVisible: true, activeView: 'faults', parked: true }).active, false);
    assert.strictEqual(x7.isSignalsActive({ lowPower: true, activityState: act2, nowMs: 999999, pageVisible: false, activeView: 'signals', parked: true }).active, false);

    // Relay poll interval & exponential backoff to 120s
    assert.strictEqual(x7.computePollIntervalMs({ lowPower: true, pageVisible: true, failures: 0 }), 15000);
    assert.strictEqual(x7.computePollIntervalMs({ lowPower: true, pageVisible: true, failures: 1 }), 30000);
    assert.strictEqual(x7.computePollIntervalMs({ lowPower: true, pageVisible: true, failures: 2 }), 60000);
    assert.strictEqual(x7.computePollIntervalMs({ lowPower: true, pageVisible: true, failures: 3 }), 120000);
    assert.strictEqual(x7.computePollIntervalMs({ lowPower: true, pageVisible: true, failures: 10 }), 120000);
    assert.strictEqual(x7.computePollIntervalMs({ lowPower: true, pageVisible: false, failures: 0 }), 60000);
    assert.strictEqual(x7.computePollIntervalMs({ lowPower: true, pageVisible: false, failures: 1 }), 120000);
    assert.strictEqual(x7.computePollIntervalMs({ lowPower: false, pageVisible: true, failures: 0 }), 3000);
    assert.strictEqual(x7.computePollIntervalMs({ lowPower: false, pageVisible: true, failures: 2 }), 12000);

    // Stats tick interval & gating (Stats 500ms / Dash 2s fg only; Home/Feed/More/Settings/Signals/hidden paused)
    assert.strictEqual(x7.computeStatsIntervalMs({ pageVisible: true, activeView: 'status' }), 500);
    assert.strictEqual(x7.computeStatsIntervalMs({ pageVisible: true, activeView: 'dashboard' }), 2000);
    assert.strictEqual(x7.computeStatsIntervalMs({ pageVisible: true, activeView: 'home' }), 0);
    assert.strictEqual(x7.computeStatsIntervalMs({ pageVisible: true, activeView: 'feed' }), 0);
    assert.strictEqual(x7.computeStatsIntervalMs({ pageVisible: true, activeView: 'more' }), 0);
    assert.strictEqual(x7.computeStatsIntervalMs({ pageVisible: true, activeView: 'messages' }), 0);
    assert.strictEqual(x7.computeStatsIntervalMs({ pageVisible: true, activeView: 'settings' }), 0);
    assert.strictEqual(x7.computeStatsIntervalMs({ pageVisible: true, activeView: 'signals' }), 0);
    assert.strictEqual(x7.computeStatsIntervalMs({ pageVisible: false, activeView: 'status' }), 0);
    assert.strictEqual(x7.computeStatsIntervalMs({ pageVisible: false, activeView: 'dashboard' }), 0);

    // Render coalescing
    assert.strictEqual(x7.shouldRenderAfterPoll('a', 'a', true), false);
    assert.strictEqual(x7.shouldRenderAfterPoll('a', 'b', false), false);
    assert.strictEqual(x7.shouldRenderAfterPoll('a', 'b', true), true);

    // sampleSystemStats skipSignals skips signal decode
    const statsSkipped = x7.sampleSystemStats({
        fs: null,
        os: { uptime: function () { return 60; }, totalmem: function () { return 1000; }, freemem: function () { return 500; }, loadavg: function () { return [0.1, 0.2, 0.3]; }, networkInterfaces: function () { return {}; } },
        nowMs: 5000,
        skipSignals: true,
        rawSignals: { speed: { speedVehicleCentreOfGravity: 6400 } }
    });
    assert.strictEqual(statsSkipped.signals.skipped, true);
    assert.strictEqual(statsSkipped.signals.speedKmh, null);

    // evaluateHealthAlerts statsOnly skips electrical signal alerts
    const stAlert = x7.spoolAlerts.createAlertState();
    const alStatsOnly = x7.spoolAlerts.evaluateHealthAlerts({
        soc12Pct: 30,
        v12: 10.5,
        diskRootPct: 95
    }, stAlert, 1000, { enabled: true, statsOnly: true });
    assert.strictEqual(alStatsOnly.active.length, 1);
    assert.strictEqual(alStatsOnly.active[0].key, 'disk_root_high');

    // buildSnapshot carries lowPower flag when passed
    const lpSnap = x7.buildSnapshot({}, 1000, { lowPower: true });
    assert.strictEqual(lpSnap.lowPower, true);

    // No capture auto-start in init state
    assert.ok(mainSrc.indexOf('captureState: null') >= 0);
    assert.ok(mainSrc.indexOf('captureTimer: null') >= 0);
    // Probe activates window + waits PROBE_SETTLE_MS
    assert.ok(mainSrc.indexOf("activateSignalsWindow(state.signalActivity, 'probe'") >= 0);
    assert.ok(mainSrc.indexOf('setTimeout(resolve, PROBE_SETTLE_MS)') >= 0);
});

// 28. uds-dtc.js strict allowlist, parsing, ECU names, sleep guard, in-flight guard, busy retry, foreign frame filter
test('uds-dtc allowlist accepts only functional 19 02 0C, parses replies, and enforces sleep & in-flight guards', function () {
    const dtc = x7.udsDtc;
    assert.ok(dtc && typeof dtc.DtcScanner === 'function');

    // Allowlist check
    dtc.checkDtcRequest(0xDF, 0x19, [0x02, 0x0C], true);
    const req = dtc.buildDtcTasuRequest(0xDF, 0x19, [0x02, 0x0C], true);
    assert.strictEqual(req.targetAddress, 0xDF);
    assert.strictEqual(req.serviceID, 0x19);
    assert.deepStrictEqual(Array.prototype.slice.call(req.udsData), [0x02, 0x0C]);

    // Must throw on 14, 10, 27, 2E, 22, physical target, non-functional, other subfn/masks
    const blockedCases = [
        [0xDF, 0x14, [0xFF, 0xFF, 0xFF], true], // clear DTC
        [0xDF, 0x10, [0x03], true],             // diagnostic session
        [0xDF, 0x27, [0x01], true],             // security access
        [0xDF, 0x2E, [0xF1, 0x90, 0x00], true], // write DID
        [0xDF, 0x22, [0xF4, 0x42], true],       // read DID blocked in DTC scanner
        [0x12, 0x19, [0x02, 0x0C], true],       // physical target
        [0xDF, 0x19, [0x02, 0x0C], false],      // non-functional flag
        [0xDF, 0x19, [0x01, 0x0C], true],       // wrong subfunction
        [0xDF, 0x19, [0x02, 0xFF], true],       // wrong mask
        [0xDF, 0x19, [0x02], true],             // wrong length
        [0xDF, 0x19, [0x02, 0x0C, 0x00], true]  // extra byte
    ];
    blockedCases.forEach(function (c) {
        let threw = false;
        try { dtc.checkDtcRequest(c[0], c[1], c[2], c[3]); } catch (e) { threw = true; }
        assert.strictEqual(threw, true, 'expected block for ' + JSON.stringify(c));
    });

    // ECU map & unknown fallback
    assert.strictEqual(dtc.ecuName(0x12), 'DME engine');
    assert.strictEqual(dtc.ecuName(0x60), 'KOMBI cluster');
    assert.strictEqual(dtc.ecuName(0xAB), 'ECU 0xAB');

    // statusInfo labels
    assert.strictEqual(dtc.statusInfo(0x01).label, 'ACTIVE');
    assert.strictEqual(dtc.statusInfo(0x80).label, 'WARNING LAMP');
    assert.strictEqual(dtc.statusInfo(0x04).label, 'PENDING');
    assert.strictEqual(dtc.statusInfo(0x08).label, 'STORED');
    assert.strictEqual(dtc.statusInfo(0x00).label, 'HISTORY');

    // parseDtcReply
    const pOk = dtc.parseDtcReply([0x59, 0x02, 0x0C, 0x12, 0x34, 0x56, 0x09, 0x00, 0x01, 0x02, 0x04], [0x02, 0x0C]);
    assert.strictEqual(pOk.ok, true);
    assert.strictEqual(pOk.mask, 0x0C);
    assert.strictEqual(pOk.dtcs.length, 2);
    assert.strictEqual(pOk.dtcs[0].code, '123456');
    assert.strictEqual(pOk.dtcs[0].label, 'ACTIVE');
    assert.strictEqual(pOk.dtcs[1].code, '000102');
    assert.strictEqual(pOk.dtcs[1].label, 'PENDING');
    const pNrc = dtc.parseDtcReply([0x7F, 0x19, 0x22], [0x02, 0x0C]);
    assert.strictEqual(pNrc.ok, false);
    assert.strictEqual(pNrc.nrc, 0x22);

    // Foreign frame filter
    assert.strictEqual(dtc.isMatchingDtcFrame([0x59, 0x02, 0x0C]), true);
    assert.strictEqual(dtc.isMatchingDtcFrame([0x7F, 0x19, 0x78]), true);
    assert.strictEqual(dtc.isMatchingDtcFrame([0x59, 0x06, 0x0C]), false);
    assert.strictEqual(dtc.isMatchingDtcFrame([0x62, 0xF4, 0x42, 0x31, 0x00]), false);
    assert.strictEqual(dtc.isMatchingDtcFrame([0x7F, 0x22, 0x31]), false);

    // Sleep guard blocks BEFORE init or transport call
    let calledTransport = 0;
    const sleepGuard = x7.udsV12.createSleepGuard();
    sleepGuard.update({ statusConditionVehicle: 2 }); // PARKEN_BN_IO
    const blockedScanner = new dtc.DtcScanner({
        signalsApi: {
            proxy: function () { calledTransport++; return Promise.resolve({}); },
            on: function () { return Promise.resolve(); },
            call: function () { calledTransport++; return Promise.resolve('NO_ERROR'); }
        },
        sleepGuard: sleepGuard
    });

    return blockedScanner.scan({ nowMs: 1000 }).then(function (bRes) {
        assert.strictEqual(bRes.ok, false);
        assert.strictEqual(bRes.blocked, true);
        assert.ok(String(bRes.error).indexOf('sleep guard') >= 0);
        assert.strictEqual(calledTransport, 0, 'sleep guard must block before transport');

        // Awake scanner: test busy retry, foreign frame filter, pending 0x78, and in-flight guard
        sleepGuard.update({ statusConditionVehicle: 10 }); // FAHREN
        let frameCb = null;
        let callCount = 0;
        const fakeApi = {
            proxy: function () { return Promise.resolve({}); },
            on: function (_p, ev, cb) { if (ev === 'sendTasuResponse') frameCb = cb; return Promise.resolve(); },
            onAvailable: function (_p, cb) { cb(true); return Promise.resolve(); },
            call: function (_p, method, reqArg) {
                assert.strictEqual(method, 'sendTasuRequest');
                assert.strictEqual(reqArg.targetAddress, 0xDF);
                assert.strictEqual(reqArg.serviceID, 0x19);
                assert.deepStrictEqual(Array.prototype.slice.call(reqArg.udsData), [0x02, 0x0C]);
                callCount++;
                if (callCount === 1) return Promise.resolve({ TasuErrorEnum: 'APP_REQUEST_TEMPORARILY_NOT_ACCEPTED' });
                setTimeout(function () {
                    // Foreign frame ignored
                    frameCb({ udsResponse: [0, 0, 0, 0, 0, 0, 0x12, 0, 0, 0x62, 0xF4, 0x42, 0x31, 0x00] });
                    // Foreign 0x19 subfn ignored
                    frameCb({ udsResponse: [0, 0, 0, 0, 0, 0, 0x12, 0, 0, 0x59, 0x06, 0x0C, 0xAA, 0xBB, 0xCC, 0x01] });
                    // Pending 0x78 from DME 0x12 (should not overwrite later reply)
                    frameCb({ udsResponse: [0, 0, 0, 0, 0, 0, 0x12, 0, 0, 0x7F, 0x19, 0x78] });
                    // Real DTC reply from DME 0x12 (1 active DTC)
                    frameCb({ udsResponse: [0, 0, 0, 0, 0, 0, 0x12, 0, 0, 0x59, 0x02, 0x0C, 0x12, 0x34, 0x56, 0x09] });
                    // Real reply from unknown ECU 0xAA (0 DTCs)
                    frameCb({ udsResponse: [0, 0, 0, 0, 0, 0, 0xAA, 0, 0, 0x59, 0x02, 0x0C] });
                }, 15);
                return Promise.resolve({ TasuErrorEnum: 'NO_ERROR' });
            }
        };
        const scanner = new dtc.DtcScanner({
            signalsApi: fakeApi,
            sleepGuard: sleepGuard,
            busyMs: 10,
            idleMs: 60,
            firstReplyGraceMs: 40,
            pendingMs: 120,
            maxMs: 400
        });
        assert.strictEqual(scanner.initDone, false, 'scanner must lazy-init (zero idle cost)');
        const p1 = scanner.scan({ nowMs: 2000 });
        const p2 = scanner.scan({ nowMs: 2005 }); // concurrent -> rejected by in-flight guard
        return Promise.all([p1, p2]).then(function (pair) {
            const r1 = pair[0];
            const r2 = pair[1];
            assert.strictEqual(r2.ok, false);
            assert.strictEqual(r2.inFlight, true);
            assert.strictEqual(r1.ok, true);
            assert.strictEqual(callCount, 2, 'should retry once on busy verdict');
            assert.strictEqual(scanner.busyCount, 1);
            assert.strictEqual(r1.ecuCount, 2);
            assert.strictEqual(r1.dtcCount, 1);
            assert.strictEqual(r1.entries[0].ecuHex, '0x12');
            assert.strictEqual(r1.entries[0].ecuName, 'DME engine');
            assert.strictEqual(r1.entries[0].code, '123456');
            assert.strictEqual(r1.entries[0].label, 'ACTIVE');
            const unk = r1.ecus.find(function (e) { return e.addr === 0xAA; });
            assert.ok(unk && unk.name === 'ECU 0xAA');
        });
    });
});

// 29. Faults cached/blocked/no-faults states + Coding prepare-request/persistence/no-write
test('Faults panel states and Coding selectable Prepare Request with persistence and no writes', function () {
    const makeCanvas = function () {
        const texts = [];
        const btns = [];
        const handlers = {};
        return {
            cv: {
                texts: texts, btns: btns, handlers: handlers,
                fillRect: function () {}, roundRect: function () {}, strokeRoundRect: function () {},
                circle: function () {}, line: function () {}, polyline: function () {}, arc: function () {},
                clip: function () {}, noclip: function () {}, text: function (s) { texts.push(String(s)); }
            },
            helpers: {
                txt: function (s) { texts.push(String(s)); },
                rr: function () {},
                btn: function (id, _x, _y, _w, _h, fn) { btns.push(id); handlers[id] = fn; },
                drawPill: function () {}, pillWidth: 78,
                barColors: ['#22a2e8', '#1f44b8', '#d41f3a'],
                cardBg: '#191d26', cardEdge: '#2d3342', divCol: '#2d3342'
            }
        };
    };
    const rect = { left: 88, right: 1600, panelY: 46, panelH: 554 };

    // Faults: sleep guard blocked state
    const fBlk = makeCanvas();
    x7.panelsUi.renderFaultsPanel(fBlk.cv, rect, {
        dtcScan: { ok: false, blocked: true, error: 'sleep guard: car locked/asleep (state 2)', ts: 1000, ecuCount: 0, dtcCount: 0, entries: [] },
        dtcScanning: false
    }, fBlk.helpers);
    assert.ok(fBlk.cv.texts.some(function (t) { return t.indexOf('blocked by sleep guard') >= 0; }));
    assert.ok(fBlk.cv.texts.some(function (t) { return t.indexOf('state 2') >= 0; }));

    // Faults: scanned 0 DTCs
    const fZero = makeCanvas();
    x7.panelsUi.renderFaultsPanel(fZero.cv, rect, {
        dtcScan: { ok: true, blocked: false, error: null, ts: 2000, ecuCount: 8, dtcCount: 0, entries: [] },
        dtcScanning: false
    }, fZero.helpers);
    assert.ok(fZero.cv.texts.some(function (t) { return t.indexOf('No faults reported (8 ECUs answered)') >= 0; }));

    // Faults: cached DTC entries rendered
    const fList = makeCanvas();
    x7.panelsUi.renderFaultsPanel(fList.cv, rect, {
        dtcScan: {
            ok: true, blocked: false, error: null, ts: 3000, ecuCount: 2, dtcCount: 1,
            entries: [{ ecu: 0x12, ecuHex: '0x12', ecuName: 'DME engine', code: '123456', label: 'ACTIVE', sev: 'crit' }]
        },
        dtcScanning: false
    }, fList.helpers);
    assert.ok(fList.cv.texts.some(function (t) { return t.indexOf('123456') >= 0; }));
    assert.ok(fList.cv.texts.some(function (t) { return t.indexOf('DME engine') >= 0; }));
    assert.ok(fList.cv.texts.some(function (t) { return t.indexOf('ACTIVE') >= 0; }));

    // Faults: no auto-scan on navView('faults') in main.js
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    const navMatch = mainSrc.indexOf("if (state.activeView === 'status' || state.activeView === 'dashboard' || state.activeView === 'faults')");
    assert.ok(navMatch > 0);
    const navSnippet = mainSrc.slice(navMatch, navMatch + 260);
    assert.strictEqual(navSnippet.indexOf('dtcScanner.scan'), -1, 'must never auto-scan DTCs on opening Faults');

    // Coding: buildPreparedCodingRequest creates local non-write record
    const opt = x7.spoolAlerts.CODING_CATALOG[1];
    const req = x7.buildPreparedCodingRequest(opt, 1700000000000);
    assert.strictEqual(req.optionId, opt.id);
    assert.strictEqual(req.status, 'prepared, ENET approval required, not applied');
    assert.strictEqual(req.applied, false);
    assert.strictEqual(req.writePerformed, false);

    // Coding: tap option & Prepare Request callback + persistence
    let selected = null;
    let prepared = null;
    const c1 = makeCanvas();
    x7.panelsUi.renderCodingPanel(c1.cv, rect, {
        catalog: x7.spoolAlerts.CODING_CATALOG,
        selectedId: opt.id,
        preparedRequests: { [opt.id]: req },
        onSelectOption: function (id) { selected = id; },
        onPrepareRequest: function (item) { prepared = item; }
    }, c1.helpers);
    assert.ok(c1.cv.texts.some(function (t) { return t.indexOf('prepared, ENET approval required, not applied') >= 0; }));
    c1.cv.handlers['codingOpt_' + x7.spoolAlerts.CODING_CATALOG[0].id]();
    assert.strictEqual(selected, x7.spoolAlerts.CODING_CATALOG[0].id);
    c1.cv.handlers.codingPrepare();
    assert.strictEqual(prepared.id, opt.id);

    const store = {};
    const mockSettings = { get: function (k) { return store[k]; }, set: function (k, v) { store[k] = v; } };
    const prepMap = {};
    prepMap[opt.id] = req;
    x7.saveState(mockSettings, { lines: [], lastId: 0, codingSelectedId: opt.id, codingPrepared: prepMap });
    const reloaded = x7.loadState(mockSettings);
    assert.strictEqual(reloaded.codingSelectedId, opt.id);
    assert.strictEqual(reloaded.codingPrepared[opt.id].status, 'prepared, ENET approval required, not applied');
});

// 0.4.5 seat-discovery root ops: strict validation + explicit helper routing
test('0.4.5 root discover ops validate strictly and route only when explicitly requested', function () {
    ['root_fs_list', 'root_fs_read', 'root_fs_search', 'root_log_tail'].forEach(function (op) {
        assert.ok(x7.DISCOVER_OPS.indexOf(op) >= 0, op + ' in DISCOVER_OPS');
    });
    assert.ok(x7.ROOT_SCAN_SECTIONS.indexOf('diagnosticMeta') >= 0);
    assert.deepStrictEqual(
        x7.validateDiscoverParams('root_scan', { sections: ['diagnosticMeta'], cpuSampleMs: 9999 }).params,
        { sections: ['diagnosticMeta'], cpuSampleMs: 500 }
    );
    assert.strictEqual(x7.validateDiscoverParams('root_scan', { sections: ['nope'] }).ok, false);
    assert.strictEqual(x7.validateDiscoverParams('root_probe', { shell: 'id' }).ok, false);
    assert.strictEqual(x7.validateDiscoverParams('root_fs_read', { path: '/etc/shadow' }).ok, false);
    assert.strictEqual(x7.validateDiscoverParams('root_fs_read', { path: '/etc/hosts', extra: 1 }).ok, false);
    assert.strictEqual(x7.validateDiscoverParams('root_fs_search', { path: '/var/opt', keywords: ['seat'], mode: 'regex' }).ok, false);
    assert.strictEqual(x7.validateDiscoverParams('root_fs_search', { path: '/var/opt', keywords: new Array(10).join('x').split('') }).ok, false);
    assert.strictEqual(x7.validateDiscoverParams('root_log_tail', { path: '/etc/hosts' }).ok, false);
    assert.deepStrictEqual(
        x7.validateDiscoverParams('root_fs_list', { path: '/var/opt', depth: 99, limit: 9999 }).params,
        { path: '/var/opt', depth: 4, limit: 300 }
    );
    assert.deepStrictEqual(
        x7.validateDiscoverParams('root_fs_search', { path: '/var/opt', keywords: ['SMFAH', 'seat'], mode: 'content', visitedCap: 99999, limit: 999, maxFileBytes: 999999 }).params,
        { path: '/var/opt', keywords: ['smfah', 'seat'], mode: 'content', depth: 4, visitedCap: 8000, limit: 100, maxFileBytes: 65536 }
    );

    const calls = [];
    const mockRoot = {
        requestRootHelper: function (helperOp, params) {
            calls.push({ helperOp: helperOp, params: params });
            return Promise.resolve({ ok: true, truncated: false, data: { entries: [], matches: [], linesReturned: 2, bytesReturned: 3 } });
        }
    };
    return x7.runDiscover({ op: 'root_fs_search', params: { path: '/var/opt', keywords: ['comfort'], mode: 'name' }, rootClient: mockRoot })
        .then(function (rep) {
            assert.strictEqual(rep.ok, true);
            assert.strictEqual(rep.version, '0.6.9');
            assert.deepStrictEqual(calls, [{ helperOp: 'fs_search', params: { path: '/var/opt', keywords: ['comfort'], mode: 'name', depth: 4, visitedCap: 8000, limit: 100, maxFileBytes: 65536 } }]);
            assert.ok(x7.formatDiscoverSummary(rep).indexOf('0 matches') >= 0);
            return x7.runDiscover({ op: 'root_fs_read', params: { path: '/etc/shadow' }, rootClient: mockRoot });
        })
        .then(function (denied) {
            assert.strictEqual(denied.ok, false);
            assert.strictEqual(calls.length, 1, 'denied path must not reach root helper');
        });
});


test("0.5.0 root_saved_log_search validates exact path and routes helper op", function(){
 const good=x7.validateDiscoverParams("root_saved_log_search",{path:"/var/opt/mgu-updater/logs/mgu-logs-0004-20261223T141848Z.txt.gz",keywords:["WiFi","uplink"],contextLines:9,limit:999});
 assert.strictEqual(good.ok,true); assert.deepStrictEqual(good.params.keywords,["wifi","uplink"]); assert.strictEqual(good.params.contextLines,3); assert.strictEqual(good.params.limit,80);
 assert.strictEqual(x7.validateDiscoverParams("root_saved_log_search",{path:"/var/opt/mgu-updater/logs/x.gz",keywords:["wifi"]}).ok,false);
 assert.strictEqual(x7.validateDiscoverParams("root_saved_log_search",{path:"/tmp/x.txt.gz",keywords:["wifi"]}).ok,false);
 const calls=[]; const mock={requestRootHelper:function(op,params){calls.push([op,params]);return Promise.resolve({ok:true,data:{returned:2,matches:[]}});}};
 return x7.runDiscover({op:"root_saved_log_search",params:{path:"/var/opt/mgu-updater/logs/a.txt.gz",keywords:["wifi"]},rootClient:mock}).then(function(rep){assert.strictEqual(rep.ok,true);assert.strictEqual(calls[0][0],"saved_log_search");assert.ok(x7.formatDiscoverSummary(rep).indexOf("2 saved-log hits")>=0);});
});


test("0.5.0 root_saved_log_download validates exact path caps and routes helper op", function(){
 const good=x7.validateDiscoverParams("root_saved_log_download",{path:"/var/opt/mgu-updater/logs/mgu-logs-0004-20261223T141848Z.txt.gz",offset:32768,maxBytes:999999});
 assert.strictEqual(good.ok,true); assert.deepStrictEqual(good.params,{path:"/var/opt/mgu-updater/logs/mgu-logs-0004-20261223T141848Z.txt.gz",offset:32768,maxBytes:32768});
 assert.strictEqual(x7.validateDiscoverParams("root_saved_log_download",{path:"/var/opt/mgu-updater/logs/x.gz"}).ok,false);
 assert.strictEqual(x7.validateDiscoverParams("root_saved_log_download",{path:"/tmp/x.txt.gz"}).ok,false);
 assert.strictEqual(x7.validateDiscoverParams("root_saved_log_download",{path:"/var/opt/mgu-updater/logs/a.txt.gz",shell:"id"}).ok,false);
 const calls=[]; const mock={requestRootHelper:function(op,params){calls.push([op,params]);return Promise.resolve({ok:true,data:{bytesReturned:32768,offset:0,size:163740,base64:"AA=="}});}};
 return x7.runDiscover({op:"root_saved_log_download",params:{path:"/var/opt/mgu-updater/logs/a.txt.gz",offset:0},rootClient:mock}).then(function(rep){assert.strictEqual(rep.ok,true);assert.strictEqual(calls[0][0],"saved_log_download");assert.ok(x7.formatDiscoverSummary(rep).indexOf("32768B @0/163740")>=0);});
});


test('0.5.0 Feed cards classify, chronological newest bottom, graphics only when needed', function () {
    const cards = x7.feedUi.buildCards([
        { id: 1, role: 'sys', text: 'Wi-Fi off and on signal -54 dBm at 192.168.1.155', ts: 100 },
        { id: 2, role: 'x7', text: 'Reply in Feed chat', ts: 200 },
        { id: 3, role: 'sys', text: 'Seat capture finished 81 events no seat signal', ts: 300 }
    ]);
    assert.strictEqual(cards[0].graphic, 'wifi');
    assert.strictEqual(cards[1].source, 'Muse');
    assert.strictEqual(cards[2].source, 'Seats');
    assert.strictEqual(cards[2].graphic, null);
    assert.ok(cards[0].details.join(' ').indexOf('FULL') < 0);
    assert.ok(cards[2].raw.indexOf('81 events') >= 0);
    assert.strictEqual(x7.parseWifiSignal('wlan0: 0000 70. -54. -256 0'), -54);
    assert.strictEqual(x7.parseWifiSignal('wlan1: 0000 70 -61 -256 0'), -61);
    const measure = function (line) { return line.length * 10; };
    const wrapped = x7.feedUi.wrapMeasured('alpha beta gamma delta epsilon zeta', 110, measure);
    assert.ok(wrapped.every(function (line) { return measure(line) <= 110; }));
    assert.ok(measure(x7.feedUi.fitText('a very long card title that must fit', 90, measure)) <= 90);
    const feedMainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    const bgSrc = fs.readFileSync(path.join(__dirname, '..', 'bg-theme.js'), 'utf8');
    assert.ok(feedMainSrc.indexOf("state.activeView === 'status' || state.activeView === 'terminal'") >= 0);
    assert.strictEqual(bgSrc.indexOf("navActiveFill: '#0e74e8'"), -1);
    assert.ok(bgSrc.indexOf("navActiveFill: '#ffffff24'") >= 0);
});

test('0.5.2 silent anomaly gate snapshot evaluate and Feed card', function () {
    const ae = x7.anomalyEngine;
    const t0 = new Date(2026, 11, 23, 12, 0, 0).getTime();
    const g1 = ae.gateDecision(null, t0);
    assert.strictEqual(g1.ok, true); assert.strictEqual(g1.gate.count, 1);
    assert.strictEqual(ae.gateDecision(g1.gate, t0 + 10 * 60 * 1000).ok, false);
    assert.strictEqual(ae.gateDecision(g1.gate, t0 + 31 * 60 * 1000).ok, true);
    assert.strictEqual(ae.gateDecision({ lastAt: 0, day: g1.gate.day, count: 6 }, t0 + 3600000).ok, false);
    assert.strictEqual(ae.parseAvailMB('104M'), 104);
    assert.strictEqual(ae.parseAvailMB('7.6G'), 7782.4);
    const snap = ae.buildSnapshot({
        reason: 'park', version: '0.6.9', nowMs: t0, faultCount: 3, prevFaultCount: 3, faultScanTs: Math.floor(t0/1000),
        snapshot: { speedKmh: 0, gear: 'P', decoded: {
            electrical: { soc12Pct: 62, v12: 12.4 },
            temps: { coolantC: 102, oilC: 108, ambientC: 8, cabinC: 20 },
            fuelTrip: { rangeKm: 292, odoKm: 121241, fuelLevelRaw: 30, tripDistKm: 12, tripMinutes: 25, avgFuelL100: 12.1, avgSpeedKmh: 40 },
            tpms: { FL: { pressurePsi: 33 }, FR: { pressurePsi: 37 }, RL: { pressurePsi: 38 }, RR: { pressurePsi: 39 } }
        } },
        stats: { memory: { usedPct: 70 }, cpu: { loadAvg: [5.6, 5, 4] }, network: { wlan0Ip: '192.168.1.155', wifiSignalDbm: -54, available: true }, disk: { root: { avail: '104M' } } }
    });
    assert.strictEqual(snap.soc, 62); assert.strictEqual(snap.tpms.fl, 33); assert.strictEqual(snap.diskFreeMB, 104); assert.strictEqual(snap.wifi, 'on');
    const hist = Array.from({ length: 12 }, function () { return { soc: 82, tpms: { fl: 38, fr: 37, rl: 38, rr: 39 }, ramPct: 68, load1: 5, diskFreeMB: 104, wifi: 'on' }; });
    assert.strictEqual(ae.evaluate(hist, { soc: 81, tpms: { fl: 38, fr: 37, rl: 38, rr: 39 }, ramPct: 69, load1: 5, diskFreeMB: 104, wifi: 'on' }).length, 0);
    assert.ok(ae.evaluate(hist, snap).some(function (a) { return a.key === 'soc'; }));
    assert.ok(ae.evaluate(hist, snap).some(function (a) { return a.key === 'tpms_fl'; }));
    assert.strictEqual(ae.evaluate(hist.slice(0, 3), { soc: 40 }).length, 0);
    assert.deepStrictEqual(snap.missing, []);
    const sparse = ae.buildSnapshot({ reason: 'park', version: '0.6.9', nowMs: t0, snapshot: {}, stats: {} });
    assert.ok(sparse.missing.indexOf('soc') >= 0 && sparse.missing.indexOf('tpms_fl') >= 0 && sparse.missing.indexOf('diskFreeMB') >= 0);
    const mainSrc2 = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.ok(mainSrc2.indexOf("'cds.statusBattery2': true") >= 0);
    assert.ok(mainSrc2.indexOf("'tpms.statusTyrePressure': true") >= 0);
    assert.ok(mainSrc2.indexOf("activateSignalsWindow(state.signalActivity, 'anomaly:' + reason, 15000") >= 0);
    assert.ok(mainSrc2.indexOf('dtcScan: saved.dtcScan || null') >= 0);
    const card = x7.feedUi.buildCards([{ id: null, role: 'sys', text: 'Anomaly watch: FL tire at 33 psi, usually about 38.', ts: 100 }])[0];
    assert.strictEqual(card.source, 'Anomaly');
    assert.strictEqual(card.category, 'ANOMALY WATCH');
    assert.ok(card.body.indexOf('FL tire') === 0);
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.ok(mainSrc.indexOf("maybeAnomalySnapshot('wake')") >= 0);
    assert.ok(mainSrc.indexOf("maybeAnomalySnapshot('park')") >= 0);
    assert.ok(mainSrc.indexOf("maybeAnomalySnapshot('feed')") >= 0);
    assert.ok(mainSrc.indexOf("'/x7anomaly'") >= 0);
    assert.strictEqual(mainSrc.indexOf('pollMs: 2000'), -1);
});


test('0.5.7 Feed newest bottom, Eastern time, stale heavy skipped, say deduped', function () {
    const cards = x7.feedUi.buildCards([
        { id: 9, role: 'x7', text: 'newest reply at bottom', ts: 300 },
        { id: 8, role: 'sys', text: 'older result appended later', ts: 200 }
    ]);
    assert.strictEqual(cards[0].id, 8);
    assert.strictEqual(cards[1].id, 9);
    // 2026-12-23 18:32 UTC = 1:32 PM EST; noon EDT and midnight EST are 12, never military.
    assert.strictEqual(x7.feedUi.formatTime(Date.UTC(2026, 11, 23, 18, 32, 11) / 1000), '1:32 PM');
    assert.strictEqual(x7.feedUi.formatTime(Date.UTC(2026, 6, 1, 16, 0, 0) / 1000), '12:00 PM');
    assert.strictEqual(x7.feedUi.formatTime(Date.UTC(2026, 11, 24, 5, 5, 0) / 1000), '12:05 AM');
    assert.strictEqual(x7.feedUi.formatTime(Date.UTC(2026, 11, 24, 13, 37, 0) / 1000), '8:37 AM');
    const now = 2000000;
    const stale = x7.applyQueueItems({ lines: [], lastId: 0 }, [
        { id: 1, type: 'discover', op: 'root_fs_search', ts: now - 3600 },
        { id: 2, type: 'say', role: 'x7', text: 'fresh reply', ts: now - 3600 }
    ], 50, now);
    assert.strictEqual(stale.discovers.length, 0);
    assert.strictEqual(stale.says.length, 1);
    assert.ok(stale.state.lines.some(function (l) { return /skipped \(stale/.test(l.text); }));
    const again = x7.applyQueueItems(stale.state, [
        { id: 2, type: 'say', role: 'x7', text: 'fresh reply', ts: now }
    ], 50, now);
    assert.strictEqual(again.says.length, 0);
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.strictEqual(mainSrc.indexOf('Feed left panel and Stats both show live computer stats'), -1);
    assert.ok(mainSrc.indexOf('feedUi.computeFeedScroll') >= 0);
    assert.ok(mainSrc.indexOf('Preserves user scroll') >= 0);
    assert.strictEqual(mainSrc.indexOf('state.autoScroll = true;\n                    state.scrollY = state.maxScrollY;'), -1);
});


test('welcome briefing v2 smart graphical no computer stats', function () {
    const briefing = require('../briefing');
    // Thu Dec 24 2026 8:45 AM EST = 13:45 UTC, weekday morning
    const b = briefing.build({
        nowMs: Date.UTC(2026, 11, 24, 13, 45),
        snap: { gear: 'D', speedKmh: 0, decoded: { temps: { ambientC: 16 }, fuelTrip: { rangeKm: 265, odoKm: 121280 }, electrical: { soc12Pct: 83 } } },
        briefing: { ts: Math.floor(Date.UTC(2026, 11, 24, 13, 0) / 1000),
            lines: ['Evesham 63F rain now', 'Flood Watch until Fri 7 AM'],
            weather: { tempF: 63, code: 61, label: 'Rain', precip: 0.4, windMph: 12, feelsF: 61 },
            routes: { gym: { minutes: 14, miles: 6.2 }, plymouth: { minutes: 58, miles: 42.5 } } },
        faultFresh: true, faultCount: 0
    });
    assert.ok(/Good morning, Alex/.test(b.title));
    assert.strictEqual(b.time, '8:45 AM');
    assert.ok(!/CPU|load|RAM/.test(b.car), 'no computer stats in welcome: ' + b.car);
    assert.ok(/Range 165 mi/.test(b.car));
    assert.strictEqual(b.destination.key, 'work');
    assert.ok(/Likely|if heading/.test(b.destination.headline + b.destination.sub));
    assert.strictEqual(b.weather.icon, 'rain');
    assert.strictEqual(b.route.minutes, 58);
    assert.ok(/not live traffic/.test(b.route.label));
    assert.strictEqual(b.home.length, 1);
    // weekday 5:30 PM EST -> gym likely; Sat 9 AM EST -> Plymouth if
    assert.strictEqual(briefing.destination(Date.UTC(2026, 11, 24, 22, 30)).key, 'gym');
    const sat = briefing.destination(Date.UTC(2026, 11, 26, 14, 0));
    assert.strictEqual(sat.key, 'work');
    assert.ok(/If heading to work/.test(sat.headline));
    const empty = briefing.build({ nowMs: Date.now(), snap: {}, briefing: null });
    assert.ok(empty.missing.indexOf('range') >= 0);
    assert.strictEqual(empty.route, null);
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.ok(mainSrc.indexOf('briefingUi.homeTerminalLayout(') >= 0, 'Home uses compressed briefing+terminal layout');
    assert.ok(mainSrc.indexOf('Muse terminal') >= 0, 'Home includes Muse terminal card');
    assert.strictEqual(mainSrc.indexOf('sampleSystemStats({') >= 0 && mainSrc.indexOf('activeView === \'home\'') >= 0 && mainSrc.indexOf('sideW = 324'), -1, 'no computer side panel in Home');
});

test('0.5.7 dashboard fuel trips honest missing', function () {
    const dash = require('../dashboard');
    const t0 = Math.floor(Date.UTC(2026, 11, 24, 14, 0) / 1000);
    const samples = [
        { ts: t0, reason: 'wake', odoKm: 121241, rangeKm: 292 },
        { ts: t0 + 1800, reason: 'park', odoKm: 121261, rangeKm: 268 },
        { ts: t0 + 90000, reason: 'wake', odoKm: 121261, rangeKm: 268 }
    ];
    const trips = dash.deriveTrips(samples);
    assert.strictEqual(trips.length, 1);
    assert.ok(Math.abs(trips[0].distMi - 12.43) < 0.1);
    assert.strictEqual(trips[0].durationMin, 30);
    assert.ok(trips[0].avgMph > 20 && trips[0].avgMph < 30);
    assert.ok(dash.fmtTime12(t0).indexOf('9:00 AM') >= 0);
    const b = dash.build({ snap: { gear: 'P', decoded: { fuelTrip: { rangeKm: 265, odoKm: 121280, fuelLevelRaw: 30, avgFuelL100: 12.0 }, electrical: {}, temps: {}, tpms: {} } }, stats: {}, dashboard: { samples: samples } });
    assert.strictEqual(b.fuelLevelRaw, 30);
    assert.ok(b.mpg > 19 && b.mpg < 20);
    assert.strictEqual(b.trips.length, 1);
    const empty = dash.build({ snap: {}, stats: {}, dashboard: null });
    assert.ok(empty.missing.indexOf('range') >= 0);
    assert.ok(empty.missing.join(' ').indexOf('trip history') >= 0);
    const dec = x7.signalsEngine.decodeKombiRange({ range: 292, mileageKilometre: 121241, fluidLevelFuelTank: 30 });
    assert.strictEqual(dec.fuelLevelRaw, 30);
    assert.strictEqual(x7.validView('dashboard'), 'dashboard');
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

test('welcome briefing v3 richer valuable mini-cards', function () {
    const briefing = require('../briefing');
    const now = Date.UTC(2026, 11, 24, 22, 30); // Thu 5:30 PM EST gym
    const b = briefing.build({
        nowMs: now,
        snap: { gear: 'P', decoded: { temps: { ambientC: 16 },
            fuelTrip: { rangeKm: 265, odoKm: 121280, avgFuelL100: 11 },
            electrical: { soc12Pct: 83 },
            tpms: { FL: { pressurePsi: 34 }, FR: { pressurePsi: 34 }, RL: { pressurePsi: 29 }, RR: { pressurePsi: 34 } } } },
        dashboard: { samples: [
            { ts: Math.floor(Date.UTC(2026, 11, 24, 20, 0) / 1000), odoKm: 121260 },
            { ts: Math.floor(Date.UTC(2026, 11, 24, 21, 0) / 1000), odoKm: 121280, reason: 'park' }] },
        briefing: { ts: Math.floor(now / 1000),
            calendar: [{ title: 'Family dinner', startTs: Math.floor(Date.UTC(2026, 11, 25, 0, 0) / 1000) }],
            package: 'Floating Restaurant LEGO out for delivery',
            grades: 'No grade change', home: 'Schools closed Dec 24-Jan 3',
            reminders: 'Trash Thu, recycling Sat Dec 26', alert: 'Flood Watch until Fri 7 AM',
            weather: { tempF: 63, code: 61, label: 'Rain', windMph: 20, feelsF: 58,
                sunrise: '7:18 AM', sunset: '4:42 PM',
                hourly: [{ time: '6 PM', tempF: 62, rainPct: 90 }, { time: '7 PM', tempF: 61, rainPct: 80 }] },
            routes: { gym: { minutes: 8, miles: 4.3 }, work: { minutes: 50, miles: 31.7 }, calendar: { minutes: 12, miles: 5.1 } } },
        faultFresh: true, faultCount: 0
    });
    assert.strictEqual(b.destination.key, 'calendar'); // calendar primary (Family dinner soon)
    assert.strictEqual(b.miniCards.length, 5);
    assert.ok(!/CPU|RAM|load/.test(JSON.stringify(b.miniCards)));
    assert.ok(/Family dinner/.test(b.miniCards[0].title));
    assert.ok(/6 PM 62° 90%/.test(b.miniCards[1].title));
    assert.ok(/Flood Watch/.test(b.miniCards[1].body));
    assert.ok(/Leave by/.test(b.miniCards[2].title));
    assert.ok(/Range enough round trip/.test(b.miniCards[2].body));
    assert.ok(/TPMS low/.test(b.miniCards[3].title));
    assert.ok(/Last trip 12 mi/.test(b.miniCards[3].body));
    assert.ok(/Package:/.test(b.miniCards[4].title));
    assert.ok(/Bat Mitzvah in 289 days/.test(b.miniCards[4].body));
    const stale = briefing.build({ nowMs: now, snap: {}, briefing: { ts: 1, package: 'old' } });
    assert.ok(/stale/.test(stale.miniCards[4].title));
});

test('0.6.3 destination prediction Home Gym Work Calendar dynamic map', function () {
    const briefing = require('../briefing');
    const fs2 = require('fs'), path2 = require('path');
    // Calendar primary: Maya dance soon -> Drop Maya at dance / ZZ Dance
    const dance = briefing.predictDestination({ nowMs: Date.UTC(2026, 11, 24, 21, 30),
        calendar: { next: { title: '5:30-9:15 Maya dance', location: 'ZZ Dance', startTs: Date.UTC(2026, 11, 24, 22, 30) / 1000 } } });
    assert.strictEqual(dance.key, 'calendar');
    assert.ok(/Drop Maya at dance/.test(dance.headline));
    assert.strictEqual(dance.ranked.length, 4);
    assert.deepStrictEqual(dance.ranked.map(function (r) { return r.key; }).sort(), ['calendar', 'gym', 'home', 'work']);
    // At gym -> home next
    const atGym = briefing.predictDestination({ nowMs: Date.UTC(2026, 11, 24, 22, 30),
        snap: { gear: 'P', gps: { lat: 39.9277, lon: -74.9649, source: 'positioning' } } });
    assert.strictEqual(atGym.key, 'home');
    assert.ok(/currently at Life Time/.test(atGym.reason));
    // Heading NW moving boosts work
    const heading = briefing.predictDestination({ nowMs: Date.UTC(2026, 11, 24, 13, 45),
        snap: { gear: 'D', speedKmh: 60, gps: { lat: 39.95, lon: -75.05, headingDeg: 305, source: 'positioning' } } });
    assert.strictEqual(heading.key, 'work');
    const mainSrc = fs2.readFileSync(path2.join(__dirname, '..', 'main.js'), 'utf8');
    assert.ok(mainSrc.indexOf('Full-bleed Map Hero Card') >= 0, 'Home renders wide full-bleed map hero card');
    assert.ok(mainSrc.indexOf('mapDest-') >= 0);
    assert.ok(mainSrc.indexOf('\\u00a9 OpenStreetMap \\u00b7 OSRM') >= 0 || mainSrc.indexOf('© OpenStreetMap · OSRM') >= 0);
    assert.ok(mainSrc.indexOf('Map style preview \\u00b7 OSM/OSRM fallback') >= 0, 'style preview uses honest non-Google attribution');
});

test('0.6.3 sample HTML grid geometry 1.95fr hero, map inset 38%', function () {
    const briefing = require('../briefing');
    const fs2 = require('fs'), path2 = require('path');
    [474, 554].forEach(function (panelH) {
        const G = briefing.welcomeGridLayout(88, 1600, 46, panelH);
        // Main row: Likely ~2/3, Weather ~1/3, same y/h, gap between
        assert.strictEqual(G.likely.y, G.weather.y);
        assert.strictEqual(G.likely.h, G.weather.h);
        assert.ok(G.likely.w > G.weather.w * 1.8 && G.likely.w < G.weather.w * 2.2, 'likely/weather ratio');
        assert.strictEqual(G.weather.x, G.likely.x + G.likely.w + G.gap);
        // Bottom row: 3 equal mini cards, same y/h
        assert.strictEqual(G.next.y, G.car.y); assert.strictEqual(G.car.y, G.home.y);
        assert.ok(G.car.w > G.next.w && Math.abs(G.home.w - G.car.w) <= 2, 'sample bottom 1/1.1/1.1');
        assert.strictEqual(G.next.x, G.likely.x);
        assert.strictEqual(G.home.x + G.home.w, G.weather.x + G.weather.w);
        // Header above main, footer below bottom, NO feed sliver on Home, fits inside panelH
        assert.ok(G.header.y + G.header.h <= G.likely.y);
        assert.ok(G.footer.y >= G.next.y + G.next.h);
        assert.strictEqual(G.feedTop, null, 'no Feed sliver on Home');
        assert.ok(G.gridH >= panelH - 20, 'full-bleed grid fills height');
        assert.ok(G.footer.y + G.footer.h <= 46 + panelH, 'fits cleanly inside panelH');
    });
    assert.strictEqual(briefing.dateLabel(Date.UTC(2026, 11, 24, 13, 55)), 'Christmas Eve');
    const mainSrc = fs2.readFileSync(path2.join(__dirname, '..', 'main.js'), 'utf8');
    assert.ok(mainSrc.indexOf('homeTerminalLayout') >= 0, 'Home uses homeTerminalLayout');
    assert.strictEqual(mainSrc.indexOf('Feed newest below'), -1, 'no Feed newest below on Home');
    assert.ok(mainSrc.indexOf("'LIKELY NEXT'") >= 0, 'Home map overlay displays LIKELY NEXT');
    assert.ok(mainSrc.indexOf('hourly5.forEach') >= 0, 'Home weather card renders compact 5-hour strip');
    assert.strictEqual(mainSrc.indexOf('sideW = 324'), -1, 'no computer side panel in Home');
});

test('0.6.3 dynamic insightful cards + static weather', function () {
    const briefing = require('../briefing');
    const now = Date.UTC(2026, 11, 24, 14, 15);
    const b = briefing.build({ nowMs: now, snap: { gear: 'P', decoded: { fuelTrip: { rangeKm: 60, odoKm: 121280, avgFuelL100: 11 }, tpms: { FL: { pressurePsi: 28 } } } },
        briefing: { ts: now / 1000, calendar: [{ title: 'Maya dance', location: 'ZZ Dance', startTs: now / 1000 + 3600 }], package: 'LEGO out', alert: 'Flood Watch',
            weather: { tempF: 64, code: 95, label: 'Storm', hourly: [{ time: '10 AM', tempF: 65, rainPct: 90, code: 95 }] },
            routes: { calendar: { minutes: 7, miles: 3.5 }, work: { minutes: 50, miles: 31.7 } } }, faultFresh: true, faultCount: 2 });
    assert.strictEqual(b.bottomCards.length, 3);
    assert.ok(b.bottomCards[0].score >= 92, 'warning priority first: ' + JSON.stringify(b.bottomCards));
    assert.ok(!/CPU|RAM/.test(JSON.stringify(b.bottomCards)));
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.ok(mainSrc.indexOf('drawWeatherIconStatic') >= 0);
    assert.strictEqual(mainSrc.indexOf('wxAnim'), -1, 'no 500ms weather animation on Home');
    assert.ok(mainSrc.indexOf('bottomCards') >= 0);
});

test('0.6.8 embedded BMW Messages view', function () {
    assert.strictEqual(x7.validView('messages'), 'messages');
    const st = { activeView: 'home' };
    assert.strictEqual(x7.navView(st, 'messages'), 'messages');
    assert.strictEqual(x7.backAction(st), 'home');
    assert.ok(x7.messagesApp, 'messages-app module loads');
    assert.strictEqual(typeof x7.messagesApp.startMessages, 'function');
    assert.strictEqual(typeof x7.messagesApp.normalize, 'function');
    assert.strictEqual(typeof x7.messagesApp.reactionBadge, 'function');
    assert.deepStrictEqual(x7.messagesApp.normalize({ conversations: [] }), []);
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.ok(mainSrc.indexOf("id: 'navMessages', view: 'messages', label: 'Messages'") >= 0, 'Messages nav button in shared rail');
    assert.ok(mainSrc.indexOf('drawMessagesRail') >= 0);
    assert.ok(mainSrc.indexOf('msgHandlers.onTouch') >= 0);
    const msgSrc = fs.readFileSync(path.join(__dirname, '..', 'messages-app.js'), 'utf8');
    assert.strictEqual(msgSrc.indexOf('mgu.run'), -1, 'embedded module must not register its own app');
    assert.strictEqual(msgSrc.indexOf('ctx.onTouch('), -1, 'host owns touch handler');
    assert.ok(msgSrc.indexOf('hostActive()') >= 0, 'gated by active view');
    assert.ok(msgSrc.indexOf('drawReactionBadge') >= 0, 'tapback badges');
    assert.ok(msgSrc.indexOf('expandedReactions') >= 0, 'who reacted');
});

test('0.6.8 no tapback reply, fault polish, anomaly fields, welcome/dash polish', function () {
    const msgSrc = fs.readFileSync(path.join(__dirname, '..', 'messages-app.js'), 'utf8');
    assert.strictEqual(msgSrc.indexOf("'/tapback'"), -1, 'no tapback POST');
    assert.strictEqual(msgSrc.indexOf('relayPost'), -1, 'no relay POST helper');
    assert.strictEqual(msgSrc.indexOf('openTapbackPicker'), -1, 'no picker');
    assert.strictEqual(msgSrc.indexOf('tapbackPicker'), -1);
    assert.ok(!fs.existsSync(path.join(__dirname, '..', 'tapback.js')), 'tapback.js removed');
    assert.ok(msgSrc.indexOf("openViewer('link', null, urls[0])") >= 0, 'direct link tap restored');
    assert.ok(msgSrc.indexOf('drawReactionBadge') >= 0, 'reaction badges kept');
    assert.ok(msgSrc.indexOf('expandedReactions') >= 0, 'who reacted kept');
    const mainSrc0 = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.strictEqual(mainSrc0.indexOf('tapbackUi'), -1);
    assert.ok(mainSrc0.indexOf('dashboardUi') >= 0, 'Dash included');

    // Fault polish helpers
    const panels = x7.panelsUi;
    const nowMs = Date.UTC(2026, 11, 24, 14, 15);
    const dtc = { ok: true, ts: nowMs - 2 * 3600000, ecuCount: 12, answeredEcuCount: 8,
        dtcCount: 1, ecus: [], entries: [{ ecuHex: '0x12', ecuName: 'DME engine',
            code: '123456', label: 'ACTIVE', status: 0x01, statusHex: '0x01', sev: 'crit' }] };
    assert.ok(/scanned 2h ago, may be stale/.test(panels.faultAgeLabel(dtc, nowMs)));
    assert.strictEqual(panels.ecuAnsweredTotal(dtc).label, '8/12 ECUs answered');
    assert.strictEqual(panels.statusMeaning(dtc.entries[0]), 'fault present now (0x01)');
    const summary = panels.buildFaultSummary(dtc, nowMs);
    assert.ok(/Fault summary: DTC scan 1 DTCs, 8\/12 ECUs answered, scanned 2h ago, may be stale/.test(summary), summary);
    assert.ok(/123456 ACTIVE fault present now/.test(summary));
    // Fault panel renders stale + answered/total + meaning + copy button
    const texts = [], btns = [], handlers = {};
    const cv2 = { fillRect: function () {}, roundRect: function () {}, strokeRoundRect: function () {},
        circle: function () {}, clip: function () {}, noclip: function () {} };
    panels.renderFaultsPanel(cv2, { left: 88, right: 1600, panelY: 46, panelH: 554 }, {
        activeAlerts: [], faultLogLines: [], stats: {}, snap: {}, alertsEnabled: true,
        dtcScan: dtc, dtcScanning: false, nowMs: nowMs, scrollY: 0,
        onCopySummary: function (s2) { handlers.copied = s2; }
    }, { txt: function (t) { texts.push(String(t)); }, rr: function () {},
        btn: function (id, _x, _y, _w, _h, fn) { btns.push(id); handlers[id] = fn; },
        drawPill: function () {}, pillWidth: 78, barColors: ['#22a2e8', '#1f44b8', '#d41f3a'],
        cardBg: '#191d26', cardEdge: '#2d3342', divCol: '#2d3342' });
    assert.ok(texts.some(function (t) { return t.indexOf('8/12 ECUs answered') >= 0; }), texts.join(' | '));
    assert.ok(texts.some(function (t) { return t.indexOf('may be stale') >= 0; }));
    assert.ok(texts.some(function (t) { return t.indexOf('fault present now (0x01)') >= 0; }));
    assert.ok(btns.indexOf('faultsCopyFeed') >= 0);
    handlers.faultsCopyFeed();
    assert.strictEqual(handlers.copied, summary);
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    assert.ok(mainSrc.indexOf('onCopySummary') >= 0 && mainSrc.indexOf('Fault summary copied to Feed') >= 0);

    // Anomaly missing covers every emitted field; prevFaultCount wiring; caps unchanged
    const ae = x7.anomalyEngine;
    assert.strictEqual(ae.MIN_INTERVAL_MS, 30 * 60 * 1000);
    assert.strictEqual(ae.MAX_PER_DAY, 6);
    const sparse = ae.buildSnapshot({ reason: 'park', version: '0.6.9', nowMs: nowMs, snapshot: {}, stats: {} });
    ae.EMITTED_FIELDS.forEach(function (k) {
        if (k === 'version') return;
        assert.ok(sparse.missing.indexOf(k) >= 0, 'missing must include ' + k + ': ' + sparse.missing.join(','));
    });
    ['fuelLevelRaw', 'tripDistKm', 'tripMinutes', 'avgFuelL100', 'avgSpeedKmh',
     'speedKmh', 'gear', 'wifi', 'faultScanTs', 'prevFaultCount'].forEach(function (k) {
        assert.ok(sparse.missing.indexOf(k) >= 0, k);
    });
    const wired = ae.buildSnapshot({ reason: 'park', version: '0.6.9', nowMs: nowMs,
        faultCount: 5, previousSnapshot: { faultCount: 2 }, snapshot: {}, stats: {} });
    assert.strictEqual(wired.prevFaultCount, 2);
    assert.ok(ae.evaluate([], wired).some(function (a) { return a.key === 'faults'; }));
    assert.ok(ae.evaluate([{ faultCount: 1 }], { faultCount: 4 }).some(function (a) { return a.key === 'faults'; }),
        'history fallback prevFaultCount');
    assert.ok(mainSrc.indexOf('prevFaultCount: prevFaultCount') >= 0);
    assert.ok(mainSrc.indexOf('anomalyPrevFaultCount') >= 0);

    // Welcome dedupe + 6h weather two rows + map inset + icons/roundel + footer version
    const briefing = require('../briefing');
    const deduped = briefing.dedupeCards([
        { key: 'car', label: 'CAR CHECK', title: 'TPMS ok', body: '', level: 'ok', score: 55 },
        { key: 'fuel', label: 'FUEL', title: '165 mi range', body: '', level: 'ok', score: 48 },
        { key: 'next', label: 'NEXT', title: 'Christmas Eve', body: '', level: 'ok', score: 78 },
        { key: 'leave', label: 'LEAVE BY', title: 'Leave now', body: '', level: 'ok', score: 72 },
        { key: 'package', label: 'PACKAGE', title: 'LEGO out', body: '', level: 'ok', score: 74 }
    ], 3);
    assert.deepStrictEqual(deduped.map(function (c) { return c.key; }), ['car', 'next', 'package']);
    const b = briefing.build({ nowMs: Date.UTC(2026, 11, 24, 14, 15),
        snap: { gear: 'P', decoded: { fuelTrip: { rangeKm: 265, odoKm: 121280, avgFuelL100: 11 },
            tpms: { FL: { pressurePsi: 34 }, FR: { pressurePsi: 34 }, RL: { pressurePsi: 33 }, RR: { pressurePsi: 34 } } } },
        briefing: { ts: Date.UTC(2026, 11, 24, 14, 0) / 1000, package: 'LEGO out', alert: 'Flood Watch',
            weather: { tempF: 64, code: 95, label: 'Heavy rain', hourly: [9, 10, 11, 12, 13, 14].map(function (h) {
                return { time: h + ' AM', tempF: 64, rainPct: 90, code: 95 }; }) },
            routes: { work: { minutes: 50, miles: 31.7 } } }, faultFresh: true, faultCount: 0 });
    assert.strictEqual(b.bottomCards.length, 3);
    assert.strictEqual(new Set(b.bottomCards.map(function (c) { return c.key; })).size, 3);
    assert.ok(!b.bottomCards.some(function (c) { return c.key === 'alert' || c.key === 'weather'; }),
        'no duplicate weather bottom card');
    assert.strictEqual(b.weather.hourly.length, 6);
    assert.ok(mainSrc.indexOf('hourly5.forEach') >= 0, 'Home weather card renders 5-hour strip');
    assert.ok(mainSrc.indexOf('Full-bleed Map Hero Card') >= 0, 'Home renders wide map hero card');
    // 0.6.9 daylight car-scale rework: thicker 5px brighter cyan/green schematic route
    // and single-row header BMW roundel (duplicate X7 AI row removed).
    assert.ok(mainSrc.indexOf("cv.polyline(pts, 5, '#42b8ff')") >= 0, 'daylight 5px cyan route');
    assert.ok(mainSrc.indexOf('roundelR = tallHome ? 18 : 17') >= 0, 'car-scale BMW roundel');
    assert.strictEqual(mainSrc.indexOf('Real status icons'), -1, 'no fake phone LTE/signal status icons');
    assert.strictEqual(mainSrc.indexOf('feedCallMuse'), -1, 'no fake Call Muse button on Home');
    assert.ok(mainSrc.indexOf('termCallMuse') >= 0 && mainSrc.indexOf('Call Muse \\u00b7 setup needed') >= 0, 'honest Call Muse request button');
    assert.ok(mainSrc.indexOf('drawMiniIcon') >= 0);
    assert.ok(mainSrc.indexOf("'X7 AI ' + APP_VERSION") >= 0, 'version footer');

    // Dashboard: tank-hidden row removed, raw tank value hidden, empty trips honest, no duplicate fault text
    const dash = require('../dashboard');
    const dTexts = [];
    const dCv = { fillRect: function () {}, roundRect: function () {}, strokeRoundRect: function () {} };
    const dRes = dash.render(dCv, { left: 88, right: 1600, panelY: 46, panelH: 466 }, {
        snap: { gear: 'P', decoded: { fuelTrip: { rangeKm: 265, odoKm: 121280, fuelLevelRaw: 30, avgFuelL100: 12 },
            electrical: {}, temps: {}, tpms: {} } },
        stats: {}, dashboard: null, faultFresh: false, faultCount: null
    }, { txt: function (t) { dTexts.push(String(t)); }, rr: function () {},
        cardBg: '#191d26', cardEdge: '#2d3342' });
    assert.ok(!dTexts.some(function (t) { return /hidden raw|Tank level/i.test(t); }), 'tank-hidden row removed');
    assert.ok(!dTexts.some(function (t) { return /(^| )30( |$)/.test(t) && t.indexOf('Tank') >= 0; }),
        'raw tank value must not render: ' + dTexts.join(' | '));
    assert.ok(dTexts.some(function (t) { return t === 'No trip segments yet'; }));
    assert.ok(dTexts.some(function (t) { return /park\/wake snapshots/.test(t); }));
    assert.ok(dTexts.some(function (t) { return /Last known:/.test(t); }));
    assert.strictEqual(dTexts.filter(function (t) { return /scan not fresh/i.test(t); }).length, 1, 'fault scan status not duplicated');
    assert.ok(dRes.built.missing.join(' ').indexOf('tank') < 0);
});

test('0.6.8 rework: consistent 5-item rail, Home dedupe/chips, Feed scroll, Dash fallback, oversize HTTP, persistence, idle cadence', function () {
    const briefing = require('../briefing');
    const feedUi = require('../feed-ui');
    const dash = require('../dashboard');
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');

    // 1. Nav model identical across Home, Feed, Dash, Messages, More, and all 6 tool views
    const expectedIds = ['navHome', 'navFeed', 'navDashboard', 'navMessages', 'navMore'];
    ['home', 'feed', 'dashboard', 'messages', 'more'].forEach(function (v) {
        const items = x7.primaryRailItems(v);
        assert.deepStrictEqual(items.map(function (i) { return i.id; }), expectedIds);
        assert.strictEqual(items.filter(function (i) { return i.active; }).length, 1);
        assert.strictEqual(items.filter(function (i) { return i.active; })[0].view, v);
    });
    x7.TOOL_VIEWS.forEach(function (tv) {
        const items = x7.primaryRailItems(tv);
        assert.deepStrictEqual(items.map(function (i) { return i.id; }), expectedIds);
        assert.strictEqual(items.filter(function (i) { return i.active; })[0].view, 'more');
        assert.strictEqual(x7.backAction({ activeView: tv }), 'more');
    });
    assert.deepStrictEqual(x7.MORE_TOOLS.map(function (t) { return t.view; }), ['status', 'signals', 'capture', 'faults', 'coding', 'settings']);
    assert.ok(mainSrc.indexOf('drawPrimaryRail(cv, g') >= 0, 'Messages rail uses shared drawPrimaryRail');
    assert.strictEqual(mainSrc.indexOf("['navCoding', 'coding', 'Coding'"), -1, 'old 9-icon rail removed');

    // 2. Ranked chips omit 0% and cap at 3; route dedupe in bottom cards
    const chips = briefing.visibleRankedChips([
        { key: 'work', name: 'Work', confidence: 67 },
        { key: 'gym', name: 'Gym', confidence: 33 },
        { key: 'home', name: 'Home', confidence: 0 },
        { key: 'calendar', name: 'Calendar', confidence: 0 }
    ], 'work');
    assert.deepStrictEqual(chips.map(function (c) { return c.key; }), ['work', 'gym']);
    const bDedup = briefing.build({
        nowMs: Date.UTC(2026, 11, 27, 16, 40),
        snap: { gear: 'P', decoded: { fuelTrip: { rangeKm: 140, odoKm: 80000, avgFuelL100: 11 } } },
        briefing: {
            ts: Date.UTC(2026, 11, 27, 16, 30) / 1000,
            package: 'UPS package arriving today',
            weather: { tempF: 44, code: 2, label: 'Partly cloudy', hourly: [{ time: '12 PM', tempF: 45, rainPct: 10, code: 2 }] },
            routes: { work: { minutes: 48, miles: 31.7, points: [[0, 1], [1, 0]] } }
        }
    });
    assert.ok(!bDedup.bottomCards.some(function (c) { return c.key === 'leave' || c.key === 'fuel'; }),
        'bottom cards must not duplicate leave/fuel shown in hero: ' + JSON.stringify(bDedup.bottomCards));
    assert.ok(bDedup.rangeVerdict.indexOf('87 mi') >= 0, bDedup.rangeVerdict);
    assert.ok(bDedup.rankedChips.every(function (c) { return c.key === bDedup.mapKey || c.confidence >= 10; }));

    // 3. Honest absent-data labels
    assert.ok(/oversize|too large/i.test(briefing.absentDataLabel('weather', { errorKind: 'oversize' })));
    assert.ok(/timeout/i.test(briefing.absentDataLabel('route', { errorKind: 'timeout' })));
    assert.ok(/pair/i.test(briefing.absentDataLabel('map', { pairNeeded: true })));
    assert.ok(/offline/i.test(briefing.absentDataLabel('weather', { offline: true, retryText: 'retrying 15s' })));

    // 4. Feed scroll preservation & auto-scroll rule
    assert.deepStrictEqual(feedUi.computeFeedScroll({ prevMaxScrollY: 400, prevScrollY: 0, nextMaxScrollY: 400, firstOpen: true, hasNewItems: false }), { scrollY: 400, autoScroll: true });
    assert.deepStrictEqual(feedUi.computeFeedScroll({ prevMaxScrollY: 400, prevScrollY: 120, nextMaxScrollY: 500, firstOpen: false, hasNewItems: true, autoScroll: false }), { scrollY: 120, autoScroll: false });
    assert.deepStrictEqual(feedUi.computeFeedScroll({ prevMaxScrollY: 400, prevScrollY: 390, nextMaxScrollY: 500, firstOpen: false, hasNewItems: true, autoScroll: true }), { scrollY: 500, autoScroll: true });
    assert.deepStrictEqual(feedUi.computeFeedScroll({ prevMaxScrollY: 400, prevScrollY: 200, nextMaxScrollY: 400, firstOpen: false, hasNewItems: false, autoScroll: false }), { scrollY: 200, autoScroll: false });

    // 5. Dash fallback on render exception + stale trip age label
    const fbTexts = [];
    const fbRes = dash.renderFallback({ strokeRoundRect: function () {} }, { left: 88, right: 1600, panelY: 46, panelH: 474 },
        { snap: { decoded: { fuelTrip: { rangeKm: 160, odoKm: 80000 } } } },
        { txt: function (t) { fbTexts.push(String(t)); }, rr: function () {}, cardBg: '#191d26' },
        new Error('boom'));
    assert.strictEqual(fbRes.fallback, true);
    assert.ok(fbTexts.some(function (t) { return /boom/.test(t); }));
    assert.ok(fbTexts.some(function (t) { return /99 mi/.test(t); }));
    const staleNow = Date.UTC(2026, 11, 27, 16, 40);
    const staleBuilt = dash.build({
        nowMs: staleNow,
        dashboard: { samples: [{ ts: staleNow / 1000 - 3 * 86400, odoKm: 80000 }, { ts: staleNow / 1000 - 3 * 86400 + 600, odoKm: 80010, reason: 'park' }] }
    });
    assert.strictEqual(staleBuilt.tripsStale, true);
    assert.ok(/stale/.test(staleBuilt.sampleAgeText), staleBuilt.sampleAgeText);

    // 6. Oversize HTTP error classification & poll status pill
    const ov = x7.classifyPollError({ code: 'OVERSIZE', bytes: 645619, maxBytes: 262144 });
    assert.strictEqual(ov.kind, 'oversize');
    assert.ok(/too large/i.test(ov.statusText));
    assert.ok(/630KB/.test(ov.detail));
    assert.strictEqual(x7.relayPillState(false, false, false, 'oversize').label, 'Too big');
    assert.strictEqual(x7.relayPillState(false, false, false, 'timeout').label, 'Timeout');
    assert.strictEqual(x7.classifyPollError({ code: 'TIMEOUT' }).kind, 'timeout');
    assert.strictEqual(x7.classifyPollError({ status: 401 }).kind, 'pair_needed');
    assert.strictEqual(x7.classifyPollError({ status: 503 }).kind, 'disabled');
    assert.strictEqual(x7.POLL_TIMEOUT_MS, 6000);

    // 7. Stale briefing/dashboard persistence strips map bytes
    const rawBrief = { ts: 123, weather: { tempF: 44 }, routes: { work: { minutes: 48, map: { id: 'm1', w: 480, h: 224, imageGzipB64: 'H4sIAAAA==' } } } };
    const stripped = x7.stripMapBytes(rawBrief);
    assert.strictEqual(stripped.routes.work.map.imageGzipB64, undefined);
    assert.strictEqual(stripped.routes.work.map.id, 'm1');
    const store = {};
    const fakeSettings = { get: function (k) { return store[k]; }, set: function (k, v) { store[k] = v; } };
    x7.saveState(fakeSettings, { lines: [], lastId: 5, briefing: rawBrief, briefingTs: 5000, dashboard: { samples: [{ ts: 1, odoKm: 100 }] }, dashboardTs: 6000, lastPollOkTs: 7000 });
    assert.strictEqual(String(store[x7.SETTINGS_KEYS.lastBriefing]).indexOf('H4sIAAAA=='), -1);
    const reloaded = x7.loadState(fakeSettings);
    assert.strictEqual(reloaded.lastBriefingTs, 5000);
    assert.strictEqual(reloaded.lastDashboardTs, 6000);
    assert.strictEqual(reloaded.lastPollOkTs, 7000);
    assert.strictEqual(reloaded.lastBriefing.routes.work.map.id, 'm1');

    // 8. Messages empty state distinguishes connection states
    assert.ok(/Pairing needed/.test(x7.messagesApp.emptyStateText({ pairNeeded: true }).text));
    assert.ok(/Offline/.test(x7.messagesApp.emptyStateText({ offline: true, loadingInitial: false }).text));
    assert.ok(/too large/i.test(x7.messagesApp.emptyStateText({ errorKind: 'oversize', errorText: 'Relay data too large' }).text));
    assert.ok(/Loading/.test(x7.messagesApp.emptyStateText({ loadingInitial: true }).text));

    // 9. Visual polish regressions: Feed header backing/clip, honest route/terminal labels, Dash trip totals
    assert.ok(mainSrc.indexOf('const bodyTop = panelY + 92') >= 0, 'Feed header clearance');
    assert.ok(mainSrc.indexOf('cv.fillRect(left, 0, right - left, bodyTop, feedBg);') >= 0, 'Feed opaque header strip');
    assert.ok(mainSrc.indexOf('Typical route \\u00b7 not live traffic') >= 0, 'honest route label');
    assert.ok(mainSrc.indexOf('Type to Muse: setup needed') >= 0, 'honest terminal input affordance');
    assert.strictEqual(staleBuilt.tripTotals.count, 1);
    assert.ok(staleBuilt.tripTotals.totalMi > 6 && staleBuilt.tripTotals.totalMi < 6.5);
});

test('Home briefing + Muse terminal layout proportions and transcript ordering', function () {
    const briefing = require('../briefing');
    const feedUi = require('../feed-ui');
    assert.ok(x7.NAV_RAIL_W >= 118 && x7.NAV_RAIL_W <= 126, 'rail width 118-126px got ' + x7.NAV_RAIL_W);
    [474, 554].forEach(function (panelH) {
        const G = briefing.homeTerminalLayout(x7.NAV_RAIL_W, 1600, 46, panelH);
        // 0.6.9 daylight car-scale rework: briefing expanded from 63-66% to 70-73%,
        // terminal tightened to 27-30% with larger 21-22px rows; duplicate header &
        // separate 16px health row removed (health folded into stripFuel).
        assert.ok(G.briefPct >= 70 && G.briefPct <= 73, 'briefing 70-73% got ' + G.briefPct + ' at panelH=' + panelH);
        assert.ok(G.terminalPct >= 27 && G.terminalPct <= 30, 'terminal 27-30% got ' + G.terminalPct + ' at panelH=' + panelH);
        assert.ok(G.header.h <= 46, 'single header <=46px got ' + G.header.h);
        if (panelH === 474) {
            assert.ok(G.map.h >= 190, 'main/map >=190px at 474 got ' + G.map.h);
        } else {
            assert.ok(G.map.h >= 230, 'main/map >=230px at 554 got ' + G.map.h);
        }
        assert.ok(G.header.y + G.header.h <= G.map.y, 'header above main');
        assert.ok(G.map.y + G.map.h <= G.strip.y, 'main above strip');
        assert.ok(G.strip.y + G.strip.h <= G.terminal.y, 'strip above terminal');
        assert.strictEqual(G.health.foldedInStrip, true, 'health folded into strip');
        assert.ok(G.health.y >= G.stripFuel.y && G.health.y + G.health.h <= G.stripFuel.y + G.stripFuel.h, 'health inside fuel card');
        assert.ok(G.terminal.y + G.terminal.h <= 46 + panelH, 'terminal fits inside panel');
        assert.strictEqual(G.terminal.x, G.header.x);
        assert.strictEqual(G.terminal.w, G.header.w);
        assert.strictEqual(G.stripDest.x, G.map.x);
        assert.strictEqual(G.stripHome.x, G.weather.x);
        assert.strictEqual(G.stripHome.x + G.stripHome.w, G.weather.x + G.weather.w);
        const mapPct = G.map.w / 1600 * 100;
        const wxPct = G.weather.w / 1600 * 100;
        assert.ok(mapPct >= 59.5 && mapPct <= 62, 'map ~60-62% got ' + mapPct.toFixed(2));
        assert.ok(wxPct >= 27.5 && wxPct <= 30.5, 'weather ~28-30% got ' + wxPct.toFixed(2));
        assert.strictEqual(G.map.y, G.weather.y);
        assert.strictEqual(G.map.h, G.weather.h);
    });
    // 0.6.9 type-scale constants: nothing below 14px except attribution (>=11) and version stamp (>=12)
    const HT = briefing.HOME_TYPE;
    assert.ok(HT && typeof HT === 'object', 'HOME_TYPE exported');
    Object.keys(HT).forEach(function (k) {
        const entry = HT[k];
        const minAllowed = k === 'mapAttr' ? 11 : (k === 'versionStamp' ? 12 : 14);
        assert.ok(entry.s520 >= minAllowed, k + '.s520 >= ' + minAllowed + ' got ' + entry.s520);
        assert.ok(entry.s600 >= minAllowed, k + '.s600 >= ' + minAllowed + ' got ' + entry.s600);
    });
    assert.ok(HT.greeting.s520 >= 32 && HT.greeting.s520 <= 34);
    assert.ok(HT.destination.s520 >= 38 && HT.destination.s600 >= 42);
    assert.ok(HT.weatherTemp.s520 >= 54 && HT.weatherTemp.s600 >= 60);
    assert.ok(HT.termBody.s520 >= 21 && HT.termBody.s600 >= 22);
    assert.ok(HT.railLabel.s520 >= 14);

    const tx = feedUi.buildTerminalTranscript([
        { id: 1, role: 'sys', text: 'Wi-Fi reconnected', ts: 100 },
        { id: 2, role: 'you', text: 'How is traffic?', ts: 200 },
        { id: 3, role: 'x7', text: 'Typical route 48 min.', ts: 210 },
        { id: 4, role: 'sys', text: 'Call request sent to relay.', ts: 220 }
    ], { maxItems: 3, includeSysCalls: true });
    assert.strictEqual(tx.items.length, 3);
    assert.deepStrictEqual(tx.items.map(function (m) { return m.role; }), ['alex', 'muse', 'sys']);
    assert.strictEqual(tx.items[2].text, 'Call request sent to relay.');
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
    const codeOnly = mainSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.strictEqual(/navMusic|view:\s*'music'/i.test(codeOnly), false, 'no Music nav/view');
    assert.strictEqual(/Q102 HD1|\bLTE\b/.test(codeOnly), false, 'no fake Q102/LTE rendered');
    assert.strictEqual(/clockTimer|syncClockTimer|stopClockTimer|lastClockKey/.test(codeOnly), false, 'no header clock timer/state');
    assert.strictEqual(/brief\.time/.test(codeOnly), false, 'no header clock time drawn');
    assert.strictEqual(/11:36\s*AM/.test(codeOnly), false, 'no hardcoded 11:36 AM clock');
    // No duplicate 'X7 AI' header row inside Home view
    assert.strictEqual(/txt\('X7 AI',\s*H\.x/.test(codeOnly), false, 'no duplicate X7 AI header text in Home');
    // Health label still present inside Home
    assert.ok(mainSrc.indexOf('SYSTEM HEALTH:') >= 0, 'SYSTEM HEALTH still present on Home');
    // Five rail labels preserved
    const railItems = x7.primaryRailItems('home');
    assert.deepStrictEqual(railItems.map(function (i) { return i.label; }), ['Home', 'Feed', 'Dash', 'Messages', 'More']);
});
