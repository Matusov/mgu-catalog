'use strict';
/* panels-ui.js - X7 AI 0.5.0 BMW Messages-style dark glass panel renderers:
 *   - renderSignalsPanel (grouped live telemetry, stale age, missing = em-dash, scrollable)
 *   - renderCapturePanel (presets, running state, event count, last events, spool below)
 *   - renderFaultsPanel  (manual Scan Faults 19 02 0C, cached DTC list, NO clear button, health summary)
 *   - renderCodingPanel  (selectable catalog, preview detail, Prepare Request only, NO write buttons)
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

    var sigMeta = 'read-only  \u00b7  ' + (snap.present ? snap.present.length : 0) + ' core';
    if (data.lowPower === true) {
        sigMeta = (data.signalsActive === false ? 'LP paused  \u00b7  ' : 'LP active (foreground)  \u00b7  ') + (snap.present ? snap.present.length : 0) + ' core';
    }
    var hdr = drawPanelHeader(
        cv, helpers, rect,
        'S I G N A L S', 'Live Signals',
        sigMeta,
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

function easternOffsetHoursMs(ms) {
    var y = new Date(ms).getUTCFullYear();
    function nthSundayUtc(month, n, hour) {
        var dow = new Date(Date.UTC(y, month, 1, hour)).getUTCDay();
        return Date.UTC(y, month, 1 + ((7 - dow) % 7) + (n - 1) * 7, hour);
    }
    return (ms >= nthSundayUtc(2, 2, 7) && ms < nthSundayUtc(10, 1, 6)) ? -4 * 3600000 : -5 * 3600000;
}
/* Fault polish (0.6.5): stale-age label, ECU answered/total, status-byte
   meaning, copy-summary-to-Feed text. Pure helpers, exported for tests. */
var FAULT_STALE_MS = 30 * 60 * 1000;
function faultAgeLabel(dtc, nowMs) {
    if (!dtc || typeof dtc.ts !== 'number' || !isFinite(dtc.ts) || dtc.ts <= 0) return '';
    var ageMs = Math.max(0, (nowMs || Date.now()) - dtc.ts);
    var mins = Math.floor(ageMs / 60000);
    var age = mins < 1 ? 'just now' : (mins < 60 ? mins + 'm ago'
        : (mins < 48 * 60 ? Math.round(mins / 6) / 10 + 'h ago'
            : Math.round(mins / 144) / 10 + 'd ago'));
    return 'scanned ' + age + (ageMs >= FAULT_STALE_MS ? ', may be stale' : '');
}
function ecuAnsweredTotal(dtc) {
    if (!dtc) return { answered: 0, total: 0, label: '' };
    var ecus = Array.isArray(dtc.ecus) ? dtc.ecus : [];
    var answered = typeof dtc.answeredEcuCount === 'number' ? dtc.answeredEcuCount
        : (ecus.length ? ecus.length : (Number(dtc.ecuCount) || 0));
    var total = Number(dtc.ecuTotal || dtc.totalEcus || dtc.ecuCountTotal) || 0;
    if (!total) total = Math.max(answered, Number(dtc.ecuCount) || 0);
    if (total < answered) total = answered;
    return { answered: answered, total: total,
        label: total > answered ? (answered + '/' + total + ' ECUs answered')
            : (answered + ' ECUs answered') };
}
var STATUS_MEANING = {
    'ACTIVE': 'fault present now',
    'WARNING LAMP': 'warning lamp requested',
    'PENDING': 'detected, not yet confirmed',
    'STORED': 'confirmed and stored',
    'HISTORY': 'not currently active'
};
function statusMeaning(entry) {
    var e = entry || {};
    var meaning = STATUS_MEANING[String(e.label || '').toUpperCase()] || 'status meaning unknown';
    var hex = e.statusHex || (typeof e.status === 'number'
        ? '0x' + (e.status < 16 ? '0' : '') + e.status.toString(16).toUpperCase() : '');
    return meaning + (hex ? ' (' + hex + ')' : '');
}
function buildFaultSummary(dtc, nowMs) {
    if (!dtc) return 'Fault summary: no DTC scan yet. Manual read-only scan only (19 02 0C), no clear.';
    if (dtc.blocked) return 'Fault summary: DTC scan blocked (' + String(dtc.error || 'sleep guard') + '). Nothing sent.';
    if (!dtc.ok) return 'Fault summary: DTC scan did not complete (' + String(dtc.error || 'error') + ').';
    var at = ecuAnsweredTotal(dtc);
    var age = faultAgeLabel(dtc, nowMs);
    var head = 'Fault summary: DTC scan ' + (dtc.dtcCount || 0) + ' DTCs, ' + at.label +
        (age ? ', ' + age : '') + '.';
    var entries = Array.isArray(dtc.entries) ? dtc.entries : [];
    if (!entries.length) return head + ' No faults reported.';
    var top = entries.slice(0, 5).map(function (e) {
        return String(e.ecuHex || '') + ' ' + String(e.ecuName || 'ECU') + ' ' +
            String(e.code || '') + ' ' + String(e.label || '') + ' ' + statusMeaning(e);
    }).join('; ');
    return head + ' ' + top + (entries.length > 5 ? '; +' + (entries.length - 5) + ' more' : '') + '.';
}

function fmtTimeShort(tsMs) {
    if (typeof tsMs !== 'number' || !isFinite(tsMs) || tsMs <= 0) return DASH;
    try {
        var d = new Date(tsMs);
        var ed = new Date(tsMs + easternOffsetHoursMs(tsMs));
        var h24 = ed.getUTCHours();
        var hh = h24 % 12; if (hh === 0) hh = 12;
        var mm = String(ed.getUTCMinutes());
        if (mm.length < 2) mm = '0' + mm;
        return hh + ':' + mm + ' ' + (h24 >= 12 ? 'PM' : 'AM');
    } catch (e) {
        return DASH;
    }
}

function renderFaultsPanel(cv, rect, data, helpers) {
    var alerts = Array.isArray(data.activeAlerts) ? data.activeAlerts : [];
    var faultLogs = Array.isArray(data.faultLogLines) ? data.faultLogLines : [];
    var stats = data.stats || {};
    var el = (data.snap && data.snap.decoded && data.snap.decoded.electrical) || {};
    var dtc = data.dtcScan || null;
    var scanning = data.dtcScanning === true;
    var replyCount = typeof data.dtcReplyCount === 'number' ? data.dtcReplyCount : 0;
    var entries = (dtc && Array.isArray(dtc.entries)) ? dtc.entries : [];
    var cardBg = helpers.cardBg;
    var cardEdge = helpers.cardEdge;
    var divCol = helpers.divCol;
    var txt = helpers.txt;
    var rr = helpers.rr;
    var btn = helpers.btn;

    var ecuAT = ecuAnsweredTotal(dtc);
    var ageLabel = faultAgeLabel(dtc, data.nowMs);
    var hdrMeta = scanning
        ? ('scanning... (' + replyCount + ' ECUs)')
        : (dtc && dtc.ok
            ? (dtc.dtcCount + ' DTCs  \u00b7  ' + ecuAT.label + (ageLabel ? '  \u00b7  ' + ageLabel : ''))
            : (alerts.length ? (alerts.length + ' active alert' + (alerts.length === 1 ? '' : 's')) : 'manual scan only'));

    var hdr = drawPanelHeader(
        cv, helpers, rect,
        'F A U L T S', 'Faults & Health',
        hdrMeta,
        helpers.drawPill
    );

    var footerH = 26;
    var topY = hdr.bodyTop + 2;
    var availH = Math.max(260, (rect.panelY + rect.panelH - footerH) - topY);
    var colGap = 16;
    var leftW = Math.floor((hdr.innerW - colGap) * 0.42);
    var rightW = hdr.innerW - leftW - colGap;
    var c1 = hdr.innerX;
    var c2 = hdr.innerX + leftW + colGap;

    // Top-left: Manual Scan Faults control (read-only 19 02 0C; NO clear button)
    var scanCardH = 128;
    drawCard(cv, helpers, c1, topY, leftW, scanCardH, 'DTC SCANNER (READ-ONLY)', 'UDS 19 02 0C', cardBg, cardEdge);

    var scanBtnX = c1 + 18;
    var scanBtnY = topY + 38;
    var scanBtnW = Math.floor((leftW - 36 - 10) * 0.60);
    var copyBtnX = scanBtnX + scanBtnW + 10;
    var copyBtnW = leftW - 36 - scanBtnW - 10;
    var scanBtnH = 42;
    var btnFill = scanning ? '#1b4f82' : '#123866';
    var btnEdge = scanning ? '#58b4ffaa' : '#2ea8ffaa';
    rr(scanBtnX, scanBtnY, scanBtnW, scanBtnH, 14, btnFill);
    cv.strokeRoundRect(scanBtnX, scanBtnY, scanBtnW, scanBtnH, 14, 1.4, btnEdge);
    txt(scanning ? ('Scanning ECUs... (' + replyCount + ')') : 'Scan Faults', scanBtnX + scanBtnW / 2, scanBtnY + 27, 16, '#ffffff', true, 'center');
    if (typeof btn === 'function' && !scanning) {
        btn('faultsScan', scanBtnX, scanBtnY, scanBtnW, scanBtnH, function () {
            if (typeof data.onScanFaults === 'function') data.onScanFaults();
        }, 14);
    }
    // Copy summary to Terminal: local Terminal line only, nothing sent anywhere.
    var canCopy = !!(dtc && !scanning);
    rr(copyBtnX, scanBtnY, copyBtnW, scanBtnH, 14, canCopy ? '#1b2230' : '#141922');
    cv.strokeRoundRect(copyBtnX, scanBtnY, copyBtnW, scanBtnH, 14, 1.2, canCopy ? '#64d2ff88' : cardEdge);
    txt('Copy to Terminal', copyBtnX + copyBtnW / 2, scanBtnY + 27, 15, canCopy ? '#ffffff' : '#6e7681', true, 'center');
    if (typeof btn === 'function' && canCopy) {
        btn('faultsCopyFeed', copyBtnX, scanBtnY, copyBtnW, scanBtnH, function () {
            if (typeof data.onCopySummary === 'function') data.onCopySummary(buildFaultSummary(dtc, data.nowMs));
        }, 14);
    }

    var scanNote = 'No clear button (0x14 excluded). Manual tap only.';
    var scanNoteCol = '#8e96a6';
    if (dtc && dtc.blocked) {
        scanNote = 'Blocked: ' + String(dtc.error || 'sleep guard').slice(0, 44);
        scanNoteCol = '#ffd60a';
    } else if (dtc && dtc.ok === false && dtc.error) {
        scanNote = 'Error: ' + String(dtc.error).slice(0, 46);
        scanNoteCol = '#ff6961';
    } else if (dtc && dtc.ok) {
        scanNote = 'Last scan ' + fmtTimeShort(dtc.ts) + '  \u00b7  ' + dtc.dtcCount + ' DTCs  \u00b7  ' + ecuAT.label + (ageLabel ? '  \u00b7  ' + ageLabel : '');
        scanNoteCol = dtc.dtcCount > 0 ? '#ffd60a' : '#30d158';
    }
    txt(scanNote, c1 + 18, topY + 102, 12, scanNoteCol, false, 'left');
    txt('No auto-scan on open  \u00b7  Sleep guard active', c1 + 18, topY + 118, 11, '#6e7681', false, 'left');

    // Bottom-left: Health summary (12V / disk / load / thermal) + active alerts compact
    var hY = topY + scanCardH + 12;
    var hH = availH - scanCardH - 12;
    drawCard(cv, helpers, c1, hY, leftW, hH, 'HEALTH & ALERTS', alerts.length ? (alerts.length + ' active') : 'all clear', cardBg, cardEdge);
    var dkRoot = stats.disk && stats.disk.root ? stats.disk.root.usePct : null;
    var load1 = stats.cpu && Array.isArray(stats.cpu.loadAvg) ? stats.cpu.loadAvg[0] : null;
    var therm = stats.thermal ? stats.thermal.maxC : null;
    var hRows = [
        ['12V Voltage', el.v12 !== null && el.v12 !== undefined ? (el.v12.toFixed(2) + ' V') : DASH, el.v12 !== null && el.v12 < 11.7 ? '#ff6961' : '#30d158'],
        ['12V SoC', el.soc12Pct !== null && el.soc12Pct !== undefined ? (el.soc12Pct + '%') : DASH, el.soc12Pct !== null && el.soc12Pct < 55 ? '#ffd60a' : '#30d158'],
        ['Disk / (>92%)', dkRoot !== null ? (dkRoot + '%') : DASH, dkRoot !== null && dkRoot > 92 ? '#ff6961' : '#e6ecf8'],
        ['Load / Thermal', (load1 !== null ? load1.toFixed(2) : DASH) + '  \u00b7  ' + (therm !== null && therm !== undefined ? (therm.toFixed(1) + '\u00b0C') : DASH), therm !== null && therm >= 85 ? '#ff6961' : '#e6ecf8'],
        ['Fault log lines', faultLogs.length ? (faultLogs.length + ' cached') : 'none', faultLogs.length ? '#ffd60a' : '#8e96a6']
    ];
    if (alerts.length > 0) {
        hRows.push(['Top alert', String(alerts[0].message || alerts[0].key).slice(0, 26), alerts[0].severity === 'crit' ? '#ff6961' : '#ffd60a']);
    }
    var hStart = hY + 34;
    var hStep = Math.max(22, Math.floor((hH - 42) / hRows.length));
    for (var hi = 0; hi < hRows.length; hi++) {
        var hry = hStart + hi * hStep;
        txt(hRows[hi][0], c1 + 18, hry + 15, 13, '#8e96a6', false, 'left');
        txt(hRows[hi][1], c1 + leftW - 18, hry + 15, 13, hRows[hi][2], true, 'right');
        if (hi < hRows.length - 1) cv.fillRect(c1 + 18, hry + hStep, leftW - 36, 1, divCol);
    }

    // Right column: Cached DTC results list (scrollable)
    var dtcMeta = dtc && dtc.ok
        ? (fmtTimeShort(dtc.ts) + '  \u00b7  ' + dtc.dtcCount + ' DTCs  \u00b7  ' + ecuAT.label + (ageLabel ? '  \u00b7  ' + ageLabel : ''))
        : (scanning ? 'listening...' : 'not scanned');
    drawCard(cv, helpers, c2, topY, rightW, availH, 'DTC RESULTS (CACHED)', dtcMeta, cardBg, cardEdge);

    var rHdrY = topY + 34;
    var cEcu = c2 + 18;
    var cCode = c2 + Math.round(rightW * 0.48);
    var cStat = c2 + Math.round(rightW * 0.68);
    txt('ECU', cEcu, rHdrY + 12, 11, '#6eb8ff', true, 'left');
    txt('DTC CODE', cCode, rHdrY + 12, 11, '#6eb8ff', true, 'left');
    txt('STATUS', cStat, rHdrY + 12, 11, '#6eb8ff', true, 'left');
    cv.fillRect(c2 + 14, rHdrY + 20, rightW - 28, 1, divCol);

    var clipTop = rHdrY + 22;
    var clipH = Math.max(80, (topY + availH - 10) - clipTop);
    var rowH = 46;
    var contentH = entries.length * rowH + 8;
    var maxScrollY = Math.max(0, contentH - clipH);
    var scrollY = Math.min(maxScrollY, Math.max(0, Number(data.scrollY) || 0));

    if (!entries.length) {
        var emptyY = clipTop + 34;
        if (scanning) {
            txt('Scanning all ECUs (0xDF 19 02 0C)...', c2 + 18, emptyY, 15, '#6eb8ff', true, 'left');
            txt('Replies collected: ' + replyCount + ' (idle 4s, cap 25s).', c2 + 18, emptyY + 26, 13, '#aeb6c4', false, 'left');
        } else if (dtc && dtc.blocked) {
            txt('Scan blocked by sleep guard.', c2 + 18, emptyY, 15, '#ffd60a', true, 'left');
            txt(String(dtc.error || 'Car is locked/asleep; nothing sent.').slice(0, 62), c2 + 18, emptyY + 26, 13, '#aeb6c4', false, 'left');
        } else if (dtc && dtc.ok === false && dtc.error) {
            txt('Scan did not complete.', c2 + 18, emptyY, 15, '#ff6961', true, 'left');
            txt(String(dtc.error).slice(0, 62), c2 + 18, emptyY + 26, 13, '#aeb6c4', false, 'left');
        } else if (dtc && dtc.ok) {
            txt('No faults reported (' + ecuAT.label + ').', c2 + 18, emptyY, 15, '#30d158', true, 'left');
            txt('Last scanned at ' + fmtTimeShort(dtc.ts) + (ageLabel ? '  \u00b7  ' + ageLabel : '') + '  \u00b7  Read-only 19 02 0C.', c2 + 18, emptyY + 26, 13, '#8e96a6', false, 'left');
            var ecuList = Array.isArray(dtc.ecus) ? dtc.ecus : [];
            for (var ei2 = 0; ei2 < ecuList.length && ei2 < 8; ei2++) {
                txt(String(ecuList[ei2].addrHex || '') + ' ' + String(ecuList[ei2].name || 'ECU') + '  \u00b7  ' + (ecuList[ei2].count || 0) + ' DTCs', c2 + 18, emptyY + 58 + ei2 * 22, 12, '#aeb6c4', false, 'left');
            }
        } else {
            txt('No faults scanned yet.', c2 + 18, emptyY, 15, '#e6ecf8', true, 'left');
            txt('Tap Scan Faults to send read-only UDS 19 02 0C.', c2 + 18, emptyY + 26, 13, '#8e96a6', false, 'left');
            txt('No clear button: clearing DTCs (0x14) is excluded.', c2 + 18, emptyY + 50, 12, '#6e7681', false, 'left');
        }
        if (faultLogs.length > 0 && !scanning) {
            var flTop = emptyY + 86;
            txt('Recent fault-keyword log lines:', c2 + 18, flTop, 12, '#6eb8ff', true, 'left');
            var maxFl = Math.max(1, Math.floor((clipTop + clipH - flTop - 16) / 20));
            for (var fli = 0; fli < faultLogs.length && fli < maxFl; fli++) {
                txt(String(faultLogs[fli]).slice(0, 62), c2 + 18, flTop + 22 + fli * 20, 11, '#aeb6c4', false, 'left');
            }
        }
    } else {
        if (typeof cv.clip === 'function') cv.clip(c2 + 2, clipTop, rightW - 4, clipH);
        for (var i = 0; i < entries.length; i++) {
            var e = entries[i];
            var ry = clipTop + i * rowH - scrollY;
            if (ry + rowH < clipTop || ry > clipTop + clipH) continue;
            var sevCol = e.sev === 'crit' ? '#ff6961' : (e.sev === 'warn' ? '#ffd60a' : '#aeb6c4');
            var ecuText = (e.ecuHex || '0x--') + ' ' + String(e.ecuName || 'ECU');
            txt(ecuText.slice(0, 26), cEcu, ry + 20, 13, '#e6ecf8', true, 'left');
            txt(String(e.code || DASH), cCode, ry + 20, 13, '#ffffff', true, 'left');
            txt(String(e.label || DASH), cStat, ry + 20, 12, sevCol, true, 'left');
            txt(statusMeaning(e), cStat, ry + 38, 11, '#8e96a6', false, 'left');
            if (i < entries.length - 1) cv.fillRect(c2 + 18, ry + rowH, rightW - 36, 1, divCol);
        }
        if (typeof cv.noclip === 'function') cv.noclip();

        if (maxScrollY > 0) {
            var trackH = clipH - 12;
            var barH = Math.max(24, Math.round(trackH * (clipH / contentH)));
            var barY = clipTop + 6 + Math.round((trackH - barH) * (scrollY / maxScrollY));
            rr(c2 + rightW - 10, barY, 5, barH, 3, '#ffffff38');
        }
    }

    var footY = rect.panelY + rect.panelH - 10;
    txt('Read-only DTC scan (19 02 0C)  \u00b7  Clear (0x14) excluded  \u00b7  Alerts: ' + (data.alertsEnabled !== false ? 'ON' : 'OFF'), hdr.innerX + 2, footY, 12, '#8e96a6', false, 'left');
    txt(maxScrollY > 0 ? 'Scroll results' : 'Zero idle cost', hdr.innerX + hdr.innerW - 2, footY, 12, '#8e96a6', false, 'right');

    return { maxScrollY: maxScrollY, scrollY: scrollY };
}

function renderCodingPanel(cv, rect, data, helpers) {
    var catalog = Array.isArray(data.catalog) ? data.catalog : spoolAlerts.CODING_CATALOG;
    var preparedMap = (data.preparedRequests && typeof data.preparedRequests === 'object') ? data.preparedRequests : {};
    var selectedId = data.selectedId || (catalog[0] && catalog[0].id) || null;
    var selectedItem = null;
    for (var si = 0; si < catalog.length; si++) {
        if (catalog[si].id === selectedId) { selectedItem = catalog[si]; break; }
    }
    if (!selectedItem && catalog.length > 0) {
        selectedItem = catalog[0];
        selectedId = selectedItem.id;
    }
    var cardBg = helpers.cardBg;
    var cardEdge = helpers.cardEdge;
    var divCol = helpers.divCol;
    var txt = helpers.txt;
    var rr = helpers.rr;
    var btn = helpers.btn;
    var preparedCount = Object.keys(preparedMap).length;

    var hdr = drawPanelHeader(
        cv, helpers, rect,
        'C O D I N G  ( P R E P A R E  O N L Y )', 'Coding Catalog',
        catalog.length + ' options  \u00b7  ' + preparedCount + ' prepared  \u00b7  no writes',
        helpers.drawPill
    );

    // Prominent safety banner (NO write buttons anywhere on this panel!)
    var bannerY = hdr.bodyTop + 2;
    var bannerH = 38;
    rr(hdr.innerX, bannerY, hdr.innerW, bannerH, 10, '#2a1f10e6');
    cv.strokeRoundRect(hdr.innerX, bannerY, hdr.innerW, bannerH, 10, 1, '#ffd60a66');
    txt(spoolAlerts.CODING_BANNER, hdr.innerX + hdr.innerW / 2, bannerY + 24, 14, '#ffd60a', true, 'center');

    var bodyY = bannerY + bannerH + 10;
    var footerH = 26;
    var bodyH = Math.max(180, (rect.panelY + rect.panelH - footerH) - bodyY);
    var colGap = 16;
    var listW = Math.floor((hdr.innerW - colGap) * 0.58);
    var detailW = hdr.innerW - listW - colGap;
    var detailX = hdr.innerX + listW + colGap;

    // Left: selectable options list
    rr(hdr.innerX, bodyY, listW, bodyH, 16, cardBg);
    cv.strokeRoundRect(hdr.innerX, bodyY, listW, bodyH, 16, 1, cardEdge);

    var cName = hdr.innerX + 18;
    var cMod = hdr.innerX + Math.round(listW * 0.62);
    var cRisk = hdr.innerX + Math.round(listW * 0.85);
    txt('OPTION', cName, bodyY + 23, 11, '#6eb8ff', true, 'left');
    txt('MODULE', cMod, bodyY + 23, 11, '#6eb8ff', true, 'left');
    txt('RISK', cRisk, bodyY + 23, 11, '#6eb8ff', true, 'left');
    cv.fillRect(hdr.innerX + 14, bodyY + 32, listW - 28, 1, divCol);

    var clipTop = bodyY + 34;
    var clipH = Math.max(80, bodyH - 40);
    var rowH = 42;
    var contentH = catalog.length * rowH + 8;
    var maxScrollY = Math.max(0, contentH - clipH);
    var scrollY = Math.min(maxScrollY, Math.max(0, Number(data.scrollY) || 0));

    if (typeof cv.clip === 'function') cv.clip(hdr.innerX + 2, clipTop, listW - 4, clipH);
    for (var i = 0; i < catalog.length; i++) {
        var it = catalog[i];
        var ry = clipTop + i * rowH - scrollY;
        if (ry + rowH < clipTop || ry > clipTop + clipH) continue;
        var isSel = selectedItem && it.id === selectedItem.id;
        var isPrep = !!preparedMap[it.id];
        if (isSel) {
            rr(hdr.innerX + 8, ry + 2, listW - 16, rowH - 4, 10, '#123866');
            cv.strokeRoundRect(hdr.innerX + 8, ry + 2, listW - 16, rowH - 4, 10, 1.2, '#2ea8ffaa');
        }
        var riskCol = it.risk === 'High' ? '#ff6961' : (it.risk === 'Med' ? '#ffd60a' : '#30d158');
        var namePrefix = isPrep ? '[P] ' : '';
        txt((namePrefix + String(it.name || '')).slice(0, 38), cName, ry + 26, 13, isSel ? '#ffffff' : '#e6ecf8', true, 'left');
        txt(String(it.module || DASH).slice(0, 15), cMod, ry + 26, 11, isSel ? '#d6dce8' : '#aeb6c4', false, 'left');
        txt(String(it.risk || DASH), cRisk, ry + 26, 12, riskCol, true, 'left');
        if (i < catalog.length - 1 && !isSel) {
            cv.fillRect(hdr.innerX + 18, ry + rowH, listW - 36, 1, divCol);
        }
        if (typeof btn === 'function') {
            var visTop = Math.max(clipTop, ry + 2);
            var visBot = Math.min(clipTop + clipH, ry + rowH - 2);
            if (visBot - visTop > 12) {
                (function (optId, bx, by, bw, bh) {
                    btn('codingOpt_' + optId, bx, by, bw, bh, function () {
                        if (typeof data.onSelectOption === 'function') data.onSelectOption(optId);
                    }, 10);
                })(it.id, hdr.innerX + 8, visTop, listW - 16, visBot - visTop);
            }
        }
    }
    if (typeof cv.noclip === 'function') cv.noclip();

    if (maxScrollY > 0) {
        var trackH = clipH - 12;
        var barH = Math.max(24, Math.round(trackH * (clipH / contentH)));
        var barY = clipTop + 6 + Math.round((trackH - barH) * (scrollY / maxScrollY));
        rr(hdr.innerX + listW - 10, barY, 5, barH, 3, '#ffffff38');
    }

    // Right: preview detail card + Prepare Request button (NO write buttons)
    drawCard(cv, helpers, detailX, bodyY, detailW, bodyH, 'PREVIEW DETAIL', selectedItem ? selectedItem.id : 'none', cardBg, cardEdge);
    if (selectedItem) {
        var prepRec = preparedMap[selectedItem.id] || null;
        var selRiskCol = selectedItem.risk === 'High' ? '#ff6961' : (selectedItem.risk === 'Med' ? '#ffd60a' : '#30d158');
        var dy = bodyY + 48;
        txt(String(selectedItem.name || '').slice(0, 42), detailX + 18, dy, 16, '#ffffff', true, 'left');
        dy += 28;
        cv.fillRect(detailX + 18, dy - 12, detailW - 36, 1, divCol);

        var dRows = [
            ['Module', String(selectedItem.module || DASH), '#e6ecf8'],
            ['Risk', String(selectedItem.risk || DASH), selRiskCol],
            ['Status', prepRec ? 'prepared' : 'unknown / not read', prepRec ? '#ffd60a' : '#aeb6c4']
        ];
        for (var dr = 0; dr < dRows.length; dr++) {
            txt(dRows[dr][0], detailX + 18, dy + 12, 13, '#8e96a6', false, 'left');
            txt(dRows[dr][1], detailX + detailW - 18, dy + 12, 13, dRows[dr][2], true, 'right');
            dy += 28;
        }
        cv.fillRect(detailX + 18, dy - 4, detailW - 36, 1, divCol);
        dy += 18;
        txt('Note:', detailX + 18, dy, 12, '#6eb8ff', true, 'left');
        txt(String(selectedItem.note || 'No detail').slice(0, 48), detailX + 18, dy + 20, 13, '#d6dce8', false, 'left');
        dy += 48;
        if (prepRec) {
            txt('Request status:', detailX + 18, dy, 12, '#ffd60a', true, 'left');
            txt(String(prepRec.status || spoolAlerts.CODING_PREPARED_STATUS).slice(0, 48), detailX + 18, dy + 20, 12, '#ffd60a', false, 'left');
            txt('Prepared at ' + fmtTimeShort(prepRec.ts) + '  \u00b7  local record only', detailX + 18, dy + 40, 11, '#8e96a6', false, 'left');
        } else {
            txt('Tap Prepare Request to log a local ENET request.', detailX + 18, dy, 12, '#8e96a6', false, 'left');
            txt('No UDS write is performed from the car app.', detailX + 18, dy + 20, 12, '#6e7681', false, 'left');
        }

        // Prepare Request button ONLY (never Apply/Write/Flash/Code)
        var pbW = detailW - 36;
        var pbH = 42;
        var pbX = detailX + 18;
        var pbY = bodyY + bodyH - pbH - 18;
        rr(pbX, pbY, pbW, pbH, 14, prepRec ? '#2b3242' : '#123866');
        cv.strokeRoundRect(pbX, pbY, pbW, pbH, 14, 1.3, prepRec ? '#ffd60a88' : '#2ea8ffaa');
        txt(prepRec ? 'Re-prepare Request (Local)' : 'Prepare Request', pbX + pbW / 2, pbY + 27, 15, '#ffffff', true, 'center');
        if (typeof btn === 'function') {
            btn('codingPrepare', pbX, pbY, pbW, pbH, function () {
                if (typeof data.onPrepareRequest === 'function') data.onPrepareRequest(selectedItem);
            }, 14);
        }
    }

    var footY = rect.panelY + rect.panelH - 10;
    txt('Tap option to preview  \u00b7  Prepare logs local request only  \u00b7  No car app writes', hdr.innerX + 2, footY, 12, '#8e96a6', false, 'left');
    txt(maxScrollY > 0 ? 'Scroll list' : 'End of list', hdr.innerX + hdr.innerW - 2, footY, 12, '#8e96a6', false, 'right');

    return { maxScrollY: maxScrollY, scrollY: scrollY };
}

module.exports = {
    renderSignalsPanel,
    renderCapturePanel,
    renderFaultsPanel,
    renderCodingPanel,
    FAULT_STALE_MS: FAULT_STALE_MS,
    faultAgeLabel: faultAgeLabel,
    ecuAnsweredTotal: ecuAnsweredTotal,
    statusMeaning: statusMeaning,
    buildFaultSummary: buildFaultSummary
};
