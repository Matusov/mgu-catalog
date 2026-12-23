'use strict';
/* panels-ui.js - X7 AI 0.4.0 BMW Messages-style dark glass panel renderers:
 *   - renderSignalsPanel (grouped live telemetry, stale age, missing = em-dash, scrollable)
 *   - renderCapturePanel (presets, running state, event count, last events, spool below)
 *   - renderFaultsPanel  (honest no-fault-fields notice, fault log lines, health alerts, scan summary)
 *   - renderCodingPanel  (read-only catalog, safety banner, NO write buttons, scrollable)
 *
 * Strict Node 8 syntax only (no optional chaining, no object spread, no optional catch binding).
 */

var signalsEngine = require('./signals-engine');
var spoolAlerts = require('./spool-alerts');
var udsV12 = require('./uds-v12');

var DASH = '\u2014';

function fmtVal(v, suffix, decimals) {
    if (v === null || v === undefined || (typeof v === 'number' && !isFinite(v))) return DASH;
    if (typeof v === 'number' && typeof decimals === 'number') {
        return v.toFixed(decimals) + (suffix || '');
    }
    return String(v) + (suffix || '');
}

function fmtAge(tsMs, nowMs) {
    return signalsEngine.formatAgeShort(tsMs, nowMs);
}

function formatBytesShort(bytes) {
    var b = typeof bytes === 'number' && isFinite(bytes) ? Math.max(0, bytes) : 0;
    if (b < 1024) return Math.round(b) + 'B';
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + 'KB';
    return (b / (1024 * 1024)).toFixed(2) + 'MB';
}

function drawPanelHeader(cv, helpers, rect, eyebrow, title, rightMeta, drawPill) {
    var txt = helpers.txt;
    var rr = helpers.rr;
    var barColors = helpers.barColors || ['#22a2e8', '#1f44b8', '#d41f3a'];
    var innerX = rect.left + 28;
    var innerW = rect.right - rect.left - 56;
    txt(eyebrow, innerX + 2, rect.panelY + 26, 13, '#6eb8ff', true, 'left');
    txt(title, innerX + 2, rect.panelY + 62, 34, '#ffffff', true, 'left');
    for (var bi = 0; bi < barColors.length; bi++) {
        rr(innerX + 2 + bi * 50, rect.panelY + 72, 44, 4, 2, barColors[bi]);
    }
    if (rightMeta) {
        txt(rightMeta, innerX + innerW - (helpers.pillWidth || 78) - 18, rect.panelY + 54, 14, '#aeb6c4', false, 'right');
    }
    if (typeof drawPill === 'function') drawPill(innerX + innerW, rect.panelY + 48);
    return { innerX: innerX, innerW: innerW, bodyTop: rect.panelY + 88 };
}

function drawCard(cv, helpers, cx, cy, cw, ch, title, rightMeta, cardBg, cardEdge) {
    helpers.rr(cx, cy, cw, ch, 16, cardBg);
    cv.strokeRoundRect(cx, cy, cw, ch, 16, 1, cardEdge);
    helpers.txt(title, cx + 18, cy + 23, 12, '#6eb8ff', true, 'left');
    if (rightMeta) {
        helpers.txt(rightMeta, cx + cw - 18, cy + 23, 11, '#8e96a6', false, 'right');
    }
}

function renderSignalsPanel(cv, rect, data, helpers) {
    var snap = data.snap || {};
    var dec = snap.decoded || {};
    var el = dec.electrical || {};
    var pt = dec.powertrain || {};
    var tp = dec.temps || {};
    var ft = dec.fuelTrip || {};
    var tpms = dec.tpms || {};
    var hvac = dec.hvac || {};
    var cond = dec.condition || {};
    var mnc = dec.mediaNavCall || {};
    var seats = dec.seats || {};
    var gps = dec.gps || null;
    var nowMs = data.nowMs || Date.now();
    var cardBg = helpers.cardBg;
    var cardEdge = helpers.cardEdge;
    var divCol = helpers.divCol;
    var txt = helpers.txt;
    var rr = helpers.rr;

    var hdr = drawPanelHeader(
        cv, helpers, rect,
        'S I G N A L S', 'Live Signals',
        'read-only  \u00b7  ' + (snap.present ? snap.present.length : 0) + ' core',
        helpers.drawPill
    );

    var footerH = 26;
    var clipTop = hdr.bodyTop;
    var clipH = Math.max(100, (rect.panelY + rect.panelH - footerH) - clipTop);
    var scrollY = Math.max(0, Number(data.scrollY) || 0);

    var colGap = 14;
    var rowGap = 12;
    var colW = Math.floor((hdr.innerW - colGap * 2) / 3);
    var c1 = hdr.innerX;
    var c2 = hdr.innerX + colW + colGap;
    var c3 = hdr.innerX + (colW + colGap) * 2;

    var tpmsLine = function (corner) {
        var c = tpms[corner];
        if (!c) return DASH;
        var p = c.pressurePsi !== null && c.pressurePsi !== undefined
            ? (c.pressurePsi.toFixed(1) + 'psi')
            : (c.pressureBar !== null && c.pressureBar !== undefined ? (c.pressureBar.toFixed(2) + 'bar') : DASH);
        var t = (c.tempC !== null && c.tempC !== undefined) ? (c.tempC + '\u00b0C') : DASH;
        return p + '  ' + t;
    };

    var groups = [
        {
            x: c1, y: 0, h: 140, title: 'ELECTRICAL',
            meta: el.v12Ts ? ('age ' + fmtAge(el.v12Ts, nowMs)) : 'UDS >=30s',
            rows: [
                ['12V Voltage', el.v12 !== null ? (el.v12.toFixed(2) + ' V') : DASH, el.v12 !== null && el.v12 < 11.7 ? '#ff6961' : '#e6ecf8'],
                ['12V SoC', fmtVal(el.soc12Pct, '%'), el.soc12Pct !== null && el.soc12Pct < 55 ? '#ffd60a' : '#e6ecf8'],
                ['12V Note', el.v12Reason ? el.v12Reason.slice(0, 26) : (el.v12 !== null ? 'F442 OK' : 'pending'), '#8e96a6']
            ]
        },
        {
            x: c2, y: 0, h: 184, title: 'POWERTRAIN',
            meta: 'speed x0.015625',
            rows: [
                ['Speed', fmtVal(pt.speedKmh, ' km/h', 1)],
                ['RPM', fmtVal(pt.rpm, ' rpm')],
                ['Torque', fmtVal(pt.torqueNm, ' Nm', 1)],
                ['Pedal', fmtVal(pt.pedalPct, ' %', 1)],
                ['Gear / Mode', (pt.gear || DASH) + (pt.actualGear > 0 ? (' (G' + pt.actualGear + ')') : '') + '  \u00b7  ' + (pt.driveMode || DASH)],
                ['Boost / G', fmtVal(pt.boostBar, ' bar', 2) + '  \u00b7  ' + fmtVal(pt.gLong, 'g', 2)]
            ]
        },
        {
            x: c3, y: 0, h: 162, title: 'TEMPS',
            meta: 'deg C',
            rows: [
                ['Coolant', fmtVal(tp.coolantC, '\u00b0C')],
                ['Engine Oil', fmtVal(tp.oilC, '\u00b0C')],
                ['Gearbox Oil', fmtVal(tp.gearboxOilC, '\u00b0C')],
                ['Ambient', fmtVal(tp.ambientC, '\u00b0C', 1)],
                ['Cabin', fmtVal(tp.cabinC, '\u00b0C', 1)]
            ]
        },
        {
            x: c1, y: 152, h: 152, title: 'FUEL / TRIP',
            meta: 'KombiIF',
            rows: [
                ['Range', fmtVal(ft.rangeKm, ' km')],
                ['Odometer', fmtVal(ft.odoKm, ' km')],
                ['Trip Dist', fmtVal(ft.tripDistKm, ' km')],
                ['Avg Fuel', fmtVal(ft.avgFuelL100, ' L/100', 1)],
                ['Avg Speed', fmtVal(ft.avgSpeedKmh, ' km/h', 1)]
            ]
        },
        {
            x: c2, y: 196, h: 140, title: 'TPMS (4 CORNERS)',
            meta: 'psi / C',
            rows: [
                ['Front Left', tpmsLine('FL')],
                ['Front Right', tpmsLine('FR')],
                ['Rear Left', tpmsLine('RL')],
                ['Rear Right', tpmsLine('RR')]
            ]
        },
        {
            x: c3, y: 174, h: 140, title: 'HVAC',
            meta: 'Climate2/Master',
            rows: [
                ['System', hvac.systemOn === true ? 'ON' : (hvac.systemOn === false ? 'OFF' : DASH)],
                ['A/C / MAX', (hvac.acOn === true ? 'AC' : (hvac.acOn === false ? 'Off' : DASH)) + '  \u00b7  ' + (hvac.maxAc === true ? 'MAX' : '\u2014')],
                ['Driver Set', fmtVal(hvac.driverSetC, '\u00b0C', 1)],
                ['Pass Set', fmtVal(hvac.passengerSetC, '\u00b0C', 1)]
            ]
        },
        {
            x: c1, y: 316, h: 148, title: 'DOORS / CONDITION',
            meta: 'VehicleCondition',
            rows: [
                ['State', cond.stateLabel || (cond.stateCode ? ('STATE_' + cond.stateCode) : DASH)],
                ['Sleep Guard', cond.parked === true ? 'PARKED (paused)' : (cond.parked === false ? 'AWAKE' : DASH)],
                ['Lights [raw]', cond.lights && cond.lights.indicators ? cond.lights.indicators.slice(0, 22) : DASH],
                ['GPS', gps && gps.lat !== null ? (gps.lat.toFixed(3) + ',' + gps.lon.toFixed(3)) : DASH]
            ]
        },
        {
            x: c2, y: 348, h: 128, title: 'MEDIA / NAV / CALL',
            meta: 'HMI + CarPlay',
            rows: [
                ['Media', mnc.media && mnc.media.title ? mnc.media.title.slice(0, 24) : DASH],
                ['Artist / State', mnc.media ? ((mnc.media.artist || DASH).slice(0, 14) + ' / ' + (mnc.media.state || DASH)) : DASH],
                ['Nav', mnc.nav ? ((mnc.nav.active === true ? 'Active' : (mnc.nav.active === false ? 'Idle' : DASH)) + (mnc.nav.provider ? ' ' + mnc.nav.provider.slice(0, 10) : '')) : DASH],
                ['Call', mnc.call ? mnc.call.label : DASH]
            ]
        },
        {
            x: c3, y: 326, h: 128, title: 'SEATS (READ-ONLY)',
            meta: 'status only',
            rows: [
                ['Proxy [raw]', seats.proxyStatus ? seats.proxyStatus.slice(0, 22) : DASH],
                ['Massage RL', seats.massageRL ? seats.massageRL.slice(0, 22) : DASH],
                ['Massage RR', seats.massageRR ? seats.massageRR.slice(0, 22) : DASH]
            ]
        }
    ];

    var contentH = 0;
    for (var gi = 0; gi < groups.length; gi++) {
        if (groups[gi].y + groups[gi].h > contentH) contentH = groups[gi].y + groups[gi].h;
    }
    contentH += 16;
    var maxScrollY = Math.max(0, contentH - clipH);
    if (scrollY > maxScrollY) scrollY = maxScrollY;

    if (typeof cv.clip === 'function') cv.clip(rect.left, clipTop, rect.right - rect.left, clipH);
    for (var i = 0; i < groups.length; i++) {
        var g = groups[i];
        var cy = clipTop + g.y - scrollY;
        if (cy + g.h < clipTop - 10 || cy > clipTop + clipH + 10) continue;
        drawCard(cv, helpers, g.x, cy, colW, g.h, g.title, g.meta, cardBg, cardEdge);
        var rStart = cy + 32;
        var rStep = Math.max(20, Math.floor((g.h - 40) / Math.max(1, g.rows.length)));
        for (var ri = 0; ri < g.rows.length; ri++) {
            var row = g.rows[ri];
            var ry = rStart + ri * rStep;
            txt(row[0], g.x + 18, ry + 15, 13, '#8e96a6', false, 'left');
            var valText = String(row[1] == null ? DASH : row[1]);
            var valCol = row[2] || (valText === DASH ? '#6e7681' : '#e6ecf8');
            txt(valText.slice(0, 28), g.x + colW - 18, ry + 15, 13, valCol, true, 'right');
            if (ri < g.rows.length - 1) {
                cv.fillRect(g.x + 18, ry + rStep, colW - 36, 1, divCol);
            }
        }
    }
    if (typeof cv.noclip === 'function') cv.noclip();

    if (maxScrollY > 0) {
        var trackH = clipH - 16;
        var barH = Math.max(24, Math.round(trackH * (clipH / contentH)));
        var barY = clipTop + 8 + Math.round((trackH - barH) * (scrollY / maxScrollY));
        rr(rect.right - 12, barY, 5, barH, 3, '#ffffff38');
    }

    var footY = rect.panelY + rect.panelH - 10;
    txt('Read-only SOME/IP  \u00b7  ' + udsV12.CONTENTION_NOTE, hdr.innerX + 2, footY, 12, '#8e96a6', false, 'left');
    txt(maxScrollY > 0 ? 'Scroll for more' : 'All groups visible', hdr.innerX + hdr.innerW - 2, footY, 12, '#8e96a6', false, 'right');

    return { maxScrollY: maxScrollY, scrollY: scrollY };
}

function renderCapturePanel(cv, rect, data, helpers) {
    var cap = data.captureState || null;
    var spool = data.spoolStatus || { mode: 'memory', count: 0, bytes: 0, maxBytes: spoolAlerts.SPOOL_MAX_BYTES, maxReports: spoolAlerts.SPOOL_MAX_REPORTS, dropped: 0, note: '' };
    var nowMs = data.nowMs || Date.now();
    var cardBg = helpers.cardBg;
    var cardEdge = helpers.cardEdge;
    var divCol = helpers.divCol;
    var txt = helpers.txt;
    var rr = helpers.rr;
    var btn = helpers.btn;
    var presets = ['seat', 'wifi', 'faults', 'battery', 'trip', 'all'];
    var selectedPreset = data.selectedPreset || 'seat';

    var running = !!(cap && cap.running);
    var hdr = drawPanelHeader(
        cv, helpers, rect,
        'C A P T U R E', 'Event Capture',
        running ? ('RECORDING ' + (cap.preset || '')) : 'idle  \u00b7  relay + local',
        helpers.drawPill
    );

    var footerH = 26;
    var topY = hdr.bodyTop + 2;
    var availH = Math.max(260, (rect.panelY + rect.panelH - footerH) - topY);
    var colGap = 16;
    var leftW = Math.floor(hdr.innerW * 0.44);
    var rightW = hdr.innerW - leftW - colGap;
    var rx = hdr.innerX + leftW + colGap;

    // Top-left: Preset buttons + Start/Stop
    var presetCardH = Math.round(availH * 0.56);
    drawCard(cv, helpers, hdr.innerX, topY, leftW, presetCardH, 'PRESETS', 'read-only diffs', cardBg, cardEdge);

    var btnGap = 10;
    var cols = 3;
    var bw = Math.floor((leftW - 36 - btnGap * (cols - 1)) / cols);
    var bh = Math.max(36, Math.min(48, Math.floor((presetCardH - 110) / 2)));
    for (var pi = 0; pi < presets.length; pi++) {
        var pname = presets[pi];
        var pr = Math.floor(pi / cols);
        var pc = pi % cols;
        var bx = hdr.innerX + 18 + pc * (bw + btnGap);
        var by = topY + 38 + pr * (bh + btnGap);
        var isActive = (running && cap.preset === pname) || (!running && selectedPreset === pname);
        rr(bx, by, bw, bh, 12, isActive ? '#123866' : '#1b2230d4');
        cv.strokeRoundRect(bx, by, bw, bh, 12, isActive ? 1.5 : 1, isActive ? '#2ea8ffaa' : cardEdge);
        txt(pname.toUpperCase(), bx + bw / 2, by + Math.round(bh * 0.62), 14, isActive ? '#ffffff' : '#c9d1df', true, 'center');
        if (typeof btn === 'function') {
            (function (pKey, px, py, pw, ph) {
                btn('capPreset_' + pKey, px, py, pw, ph, function () {
                    if (typeof data.onSelectPreset === 'function') data.onSelectPreset(pKey);
                }, 12);
            })(pname, bx, by, bw, bh);
        }
    }

    var actionY = topY + presetCardH - 50;
    var actW = leftW - 36;
    if (running) {
        rr(hdr.innerX + 18, actionY, actW, 38, 19, '#5e1a1f');
        cv.strokeRoundRect(hdr.innerX + 18, actionY, actW, 38, 19, 1.2, '#ff696188');
        txt('Stop Capture & Upload', hdr.innerX + 18 + actW / 2, actionY + 25, 15, '#ffffff', true, 'center');
        if (typeof btn === 'function') {
            btn('capStop', hdr.innerX + 18, actionY, actW, 38, function () {
                if (typeof data.onStopCapture === 'function') data.onStopCapture();
            }, 19);
        }
    } else {
        rr(hdr.innerX + 18, actionY, actW, 38, 19, '#123866');
        cv.strokeRoundRect(hdr.innerX + 18, actionY, actW, 38, 19, 1.2, '#2ea8ff88');
        txt('Start ' + selectedPreset.toUpperCase() + ' Capture (5m)', hdr.innerX + 18 + actW / 2, actionY + 25, 15, '#ffffff', true, 'center');
        if (typeof btn === 'function') {
            btn('capStart', hdr.innerX + 18, actionY, actW, 38, function () {
                if (typeof data.onStartCapture === 'function') data.onStartCapture(selectedPreset);
            }, 19);
        }
    }

    // Bottom-left: Offline Spool Card
    var spoolY = topY + presetCardH + 12;
    var spoolH = availH - presetCardH - 12;
    drawCard(cv, helpers, hdr.innerX, spoolY, leftW, spoolH, 'OFFLINE SPOOL', spool.mode + '  \u00b7  cap 2MB/50', cardBg, cardEdge);
    var spRows = [
        ['Queued', spool.count + ' / ' + spool.maxReports + ' reports'],
        ['Size', formatBytesShort(spool.bytes) + ' / ' + formatBytesShort(spool.maxBytes)],
        ['Dropped oldest', String(spool.dropped || 0)],
        ['Storage', String(spool.note || spool.mode).slice(0, 34)]
    ];
    var spStart = spoolY + 34;
    var spStep = Math.max(20, Math.floor((spoolH - 42) / spRows.length));
    for (var si = 0; si < spRows.length; si++) {
        var sry = spStart + si * spStep;
        txt(spRows[si][0], hdr.innerX + 18, sry + 14, 13, '#8e96a6', false, 'left');
        txt(spRows[si][1], hdr.innerX + leftW - 18, sry + 14, 13, '#e6ecf8', true, 'right');
        if (si < spRows.length - 1) cv.fillRect(hdr.innerX + 18, sry + spStep, leftW - 36, 1, divCol);
    }

    // Right column: Status + Last Events
    var evCount = cap ? (cap.eventCount || 0) : 0;
    var dropped = cap ? (cap.dropped || 0) : 0;
    var elapsedS = running ? Math.max(0, Math.floor((nowMs - cap.startedAt) / 1000)) : 0;
    var remS = running ? Math.max(0, (cap.durationSec || 0) - elapsedS) : 0;
    drawCard(
        cv, helpers, rx, topY, rightW, availH,
        running ? ('LIVE EVENTS  \u00b7  ' + cap.preset.toUpperCase()) : 'CAPTURE STATUS & LAST EVENTS',
        running ? ('elapsed ' + elapsedS + 's  \u00b7  rem ' + remS + 's') : 'idle',
        cardBg, cardEdge
    );

    var sumY = topY + 42;
    txt('State: ' + (running ? 'Running' : 'Idle'), rx + 18, sumY, 14, running ? '#30d158' : '#e6ecf8', true, 'left');
    txt('Events: ' + evCount + '  \u00b7  Dropped: ' + dropped, rx + rightW - 18, sumY, 14, '#e6ecf8', true, 'right');
    cv.fillRect(rx + 18, sumY + 12, rightW - 36, 1, divCol);

    var evList = (cap && Array.isArray(cap.events)) ? cap.events.slice(-12).reverse() : [];
    var evY = sumY + 34;
    var maxEvRows = Math.max(3, Math.floor((availH - 80) / 26));
    if (!evList.length) {
        txt('No capture events yet. Select a preset or use relay capture_start.', rx + 18, evY + 20, 14, '#8e96a6', false, 'left');
    } else {
        for (var ei = 0; ei < evList.length && ei < maxEvRows; ei++) {
            var ev = evList[ei];
            var detStr = '';
            try { detStr = JSON.stringify(ev.detail || {}); } catch (e) { detStr = ''; }
            var line = (ev.type || 'evt') + '  ' + detStr;
            txt(line.slice(0, 62), rx + 18, evY + ei * 26, 13, '#d6dce8', false, 'left');
        }
    }

    var footY = rect.panelY + rect.panelH - 10;
    txt('battery: 12V V/SoC + cond + lease  \u00b7  trip: speed/RPM/fuel/GPS diffs  \u00b7  wifi474 alias wifi', hdr.innerX + 2, footY, 12, '#8e96a6', false, 'left');
}

function renderFaultsPanel(cv, rect, data, helpers) {
    var alerts = Array.isArray(data.activeAlerts) ? data.activeAlerts : [];
    var faultLogs = Array.isArray(data.faultLogLines) ? data.faultLogLines : [];
    var stats = data.stats || {};
    var el = (data.snap && data.snap.decoded && data.snap.decoded.electrical) || {};
    var cardBg = helpers.cardBg;
    var cardEdge = helpers.cardEdge;
    var divCol = helpers.divCol;
    var txt = helpers.txt;
    var rr = helpers.rr;

    var hdr = drawPanelHeader(
        cv, helpers, rect,
        'F A U L T S', 'Faults & Health',
        alerts.length ? (alerts.length + ' active alert' + (alerts.length === 1 ? '' : 's')) : 'all clear',
        helpers.drawPill
    );

    var footerH = 26;
    var topY = hdr.bodyTop + 2;
    var availH = Math.max(260, (rect.panelY + rect.panelH - footerH) - topY);
    var colGap = 16;
    var colW = Math.floor((hdr.innerW - colGap) / 2);
    var c1 = hdr.innerX;
    var c2 = hdr.innerX + colW + colGap;

    // Top-left: Honest Check Control / CBS status
    var ccH = Math.round(availH * 0.34);
    drawCard(cv, helpers, c1, topY, colW, ccH, 'CHECK CONTROL / CBS', 'DTC Phase 2', cardBg, cardEdge);
    rr(c1 + 18, topY + 38, colW - 36, Math.max(46, ccH - 54), 12, '#ffffff0a');
    txt('No fault fields yet, DTC Phase 2', c1 + 32, topY + 62, 16, '#ffd60a', true, 'left');
    txt('No DTC UDS (0x19/0x14) in 0.4.0. Read-only F442 12V only.', c1 + 32, topY + 86, 13, '#aeb6c4', false, 'left');

    // Bottom-left: Health summary (12V / disk / load / thermal)
    var hY = topY + ccH + 12;
    var hH = availH - ccH - 12;
    drawCard(cv, helpers, c1, hY, colW, hH, 'HEALTH THRESHOLDS', 'cooldown 5m', cardBg, cardEdge);
    var dkRoot = stats.disk && stats.disk.root ? stats.disk.root.usePct : null;
    var load1 = stats.cpu && Array.isArray(stats.cpu.loadAvg) ? stats.cpu.loadAvg[0] : null;
    var therm = stats.thermal ? stats.thermal.maxC : null;
    var hRows = [
        ['12V Voltage', el.v12 !== null && el.v12 !== undefined ? (el.v12.toFixed(2) + ' V') : DASH, el.v12 !== null && el.v12 < 11.7 ? '#ff6961' : '#30d158'],
        ['12V SoC', el.soc12Pct !== null && el.soc12Pct !== undefined ? (el.soc12Pct + '%') : DASH, el.soc12Pct !== null && el.soc12Pct < 55 ? '#ffd60a' : '#30d158'],
        ['Disk / (>92%)', dkRoot !== null ? (dkRoot + '%') : DASH, dkRoot !== null && dkRoot > 92 ? '#ff6961' : '#e6ecf8'],
        ['Load 1m', load1 !== null ? load1.toFixed(2) : DASH, '#e6ecf8'],
        ['Thermal max', therm !== null && therm !== undefined ? (therm.toFixed(1) + '\u00b0C') : DASH, therm !== null && therm >= 85 ? '#ff6961' : '#e6ecf8'],
        ['Last scan', data.lastScanSummary ? String(data.lastScanSummary).slice(0, 32) : 'none yet', '#aeb6c4']
    ];
    var hStart = hY + 34;
    var hStep = Math.max(22, Math.floor((hH - 42) / hRows.length));
    for (var hi = 0; hi < hRows.length; hi++) {
        var hry = hStart + hi * hStep;
        txt(hRows[hi][0], c1 + 18, hry + 15, 13, '#8e96a6', false, 'left');
        txt(hRows[hi][1], c1 + colW - 18, hry + 15, 13, hRows[hi][2], true, 'right');
        if (hi < hRows.length - 1) cv.fillRect(c1 + 18, hry + hStep, colW - 36, 1, divCol);
    }

    // Right column: Active alerts + Recent fault-keyword log lines
    var alH = Math.round(availH * 0.40);
    drawCard(cv, helpers, c2, topY, colW, alH, 'ACTIVE HEALTH ALERTS', alerts.length + ' active', cardBg, cardEdge);
    if (!alerts.length) {
        txt('No active health alerts.', c2 + 18, topY + 56, 14, '#30d158', false, 'left');
    } else {
        for (var ai = 0; ai < alerts.length && ai < 4; ai++) {
            var a = alerts[ai];
            txt(String(a.message || a.key).slice(0, 56), c2 + 18, topY + 46 + ai * 24, 13, a.severity === 'crit' ? '#ff6961' : '#ffd60a', true, 'left');
        }
    }

    var lgY = topY + alH + 12;
    var lgH = availH - alH - 12;
    drawCard(cv, helpers, c2, lgY, colW, lgH, 'RECENT FAULT-KEYWORD LOG LINES', 'from capture cache', cardBg, cardEdge);
    if (!faultLogs.length) {
        txt('No fault-keyword lines cached yet.', c2 + 18, lgY + 54, 14, '#8e96a6', false, 'left');
        txt('Run Capture preset "faults" to watch logs.', c2 + 18, lgY + 78, 13, '#6e7681', false, 'left');
    } else {
        var maxLg = Math.max(3, Math.floor((lgH - 46) / 22));
        for (var li = 0; li < faultLogs.length && li < maxLg; li++) {
            txt(String(faultLogs[li]).slice(0, 60), c2 + 18, lgY + 46 + li * 22, 12, '#d6dce8', false, 'left');
        }
    }

    var footY = rect.panelY + rect.panelH - 10;
    txt('Read-only health view  \u00b7  Alerts: ' + (data.alertsEnabled !== false ? 'ON' : 'OFF') + ' (toggle in Settings)', hdr.innerX + 2, footY, 12, '#8e96a6', false, 'left');
}

function renderCodingPanel(cv, rect, data, helpers) {
    var catalog = Array.isArray(data.catalog) ? data.catalog : spoolAlerts.CODING_CATALOG;
    var cardBg = helpers.cardBg;
    var cardEdge = helpers.cardEdge;
    var divCol = helpers.divCol;
    var txt = helpers.txt;
    var rr = helpers.rr;

    var hdr = drawPanelHeader(
        cv, helpers, rect,
        'C O D I N G  ( R E A D - O N L Y )', 'Coding Catalog',
        catalog.length + ' items  \u00b7  no writes',
        helpers.drawPill
    );

    // Prominent safety banner (NO write buttons anywhere on this panel!)
    var bannerY = hdr.bodyTop + 2;
    var bannerH = 38;
    rr(hdr.innerX, bannerY, hdr.innerW, bannerH, 10, '#2a1f10e6');
    cv.strokeRoundRect(hdr.innerX, bannerY, hdr.innerW, bannerH, 10, 1, '#ffd60a66');
    txt(spoolAlerts.CODING_BANNER, hdr.innerX + hdr.innerW / 2, bannerY + 24, 14, '#ffd60a', true, 'center');

    var tableY = bannerY + bannerH + 10;
    var footerH = 26;
    var tableH = Math.max(120, (rect.panelY + rect.panelH - footerH) - tableY);
    rr(hdr.innerX, tableY, hdr.innerW, tableH, 16, cardBg);
    cv.strokeRoundRect(hdr.innerX, tableY, hdr.innerW, tableH, 16, 1, cardEdge);

    // Header row
    var cName = hdr.innerX + 18;
    var cMod = hdr.innerX + Math.round(hdr.innerW * 0.42);
    var cRisk = hdr.innerX + Math.round(hdr.innerW * 0.61);
    var cStatus = hdr.innerX + Math.round(hdr.innerW * 0.72);
    txt('OPTION', cName, tableY + 24, 11, '#6eb8ff', true, 'left');
    txt('MODULE', cMod, tableY + 24, 11, '#6eb8ff', true, 'left');
    txt('RISK', cRisk, tableY + 24, 11, '#6eb8ff', true, 'left');
    txt('STATUS / NOTE', cStatus, tableY + 24, 11, '#6eb8ff', true, 'left');
    cv.fillRect(hdr.innerX + 14, tableY + 34, hdr.innerW - 28, 1, divCol);

    var clipTop = tableY + 36;
    var clipH = Math.max(60, tableH - 42);
    var rowH = 38;
    var contentH = catalog.length * rowH + 8;
    var maxScrollY = Math.max(0, contentH - clipH);
    var scrollY = Math.min(maxScrollY, Math.max(0, Number(data.scrollY) || 0));

    if (typeof cv.clip === 'function') cv.clip(hdr.innerX + 2, clipTop, hdr.innerW - 4, clipH);
    for (var i = 0; i < catalog.length; i++) {
        var it = catalog[i];
        var ry = clipTop + i * rowH - scrollY;
        if (ry + rowH < clipTop || ry > clipTop + clipH) continue;
        var riskCol = it.risk === 'High' ? '#ff6961' : (it.risk === 'Med' ? '#ffd60a' : '#30d158');
        txt(String(it.name || '').slice(0, 40), cName, ry + 24, 13, '#e6ecf8', true, 'left');
        txt(String(it.module || DASH).slice(0, 18), cMod, ry + 24, 12, '#aeb6c4', false, 'left');
        txt(String(it.risk || DASH), cRisk, ry + 24, 12, riskCol, true, 'left');
        txt('unknown/not read  \u00b7  ' + String(it.note || '').slice(0, 26), cStatus, ry + 24, 12, '#8e96a6', false, 'left');
        if (i < catalog.length - 1) cv.fillRect(hdr.innerX + 18, ry + rowH, hdr.innerW - 36, 1, divCol);
    }
    if (typeof cv.noclip === 'function') cv.noclip();

    if (maxScrollY > 0) {
        var trackH = clipH - 12;
        var barH = Math.max(24, Math.round(trackH * (clipH / contentH)));
        var barY = clipTop + 6 + Math.round((trackH - barH) * (scrollY / maxScrollY));
        rr(hdr.innerX + hdr.innerW - 10, barY, 5, barH, 3, '#ffffff38');
    }

    var footY = rect.panelY + rect.panelH - 10;
    txt('Reference catalog only  \u00b7  No manual coding  \u00b7  No write actions in car app', hdr.innerX + 2, footY, 12, '#8e96a6', false, 'left');
    txt(maxScrollY > 0 ? 'Scroll list' : 'End of list', hdr.innerX + hdr.innerW - 2, footY, 12, '#8e96a6', false, 'right');

    return { maxScrollY: maxScrollY, scrollY: scrollY };
}

module.exports = {
    renderSignalsPanel,
    renderCapturePanel,
    renderFaultsPanel,
    renderCodingPanel
};
