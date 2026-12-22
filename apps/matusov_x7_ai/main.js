'use strict';
/* X7 AI 0.1.0 — Phase 1 read-only terminal bridge for BMW iDrive 7.
 *
 * UI aligned to BMW Messages 8.34.7 standards:
 * - Flush-left 88px nav rail (railX=0) with X7 AI mark, Terminal / Sensors /
 *   Settings vector icon items, 3px vertical dark M gradient right edge, and
 *   dark rounded Live/Offline/Pair status pill.
 * - 3-column luminance stepping in Default mode (#11141a / #191d26 / #1f2430),
 *   soft dark-tinted floating glass panels over atmospheric Color mode.
 * - OFL Inter font registration (msg_med / msg_bold) via kit/fonts + kit/pack
 *   with clean kit font fallback.
 * - Terminal view: session & quick telemetry sidebar + main glass terminal
 *   (you> blue, x7> green, sys> grey, auto-scroll, touch/knob scroll, read-only).
 * - Sensors view: 4x2 glass card grid (Speed, RPM, Gear, Temps, Range/Odo,
 *   Battery, Ambient, TPMS); unknowns always shown as '—'.
 * - Settings view: BMW Messages-style glass card with Default/Color background
 *   tiles, interactive HSV color wheel, Darkness/Blur sliders, connection &
 *   pairing status, tappable Pair Code field with glass iOS-style numeric
 *   keypad overlay (8 digits, delete, Cancel, Pair), version, read-only badge,
 *   Retry Pair, and Clear Log.
 * - No text keyboard, no vehicle write commands, no seat/climate/door controls.
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const pathMod = require('path');
const dns = require('dns');
const net = require('net');
const bgTheme = require('./bg-theme');

const APP_VERSION = '0.1.0';
const MAX_LINES = 50;
const POLL_INTERVAL_MS = 3000;
const DEFAULT_LAN_URL = 'http://192.168.1.177:8791';
const NAV_RAIL_W = 88;
const HEADER_H = 88;
const PAIR_CODE_LEN = 8;
const VIEWS = ['terminal', 'sensors', 'settings'];

const SETTINGS_KEYS = {
    lines: 'x7_lines',
    lastId: 'x7_last_id',
    token: 'x7_token',
    publicUrl: 'x7_public_url',
    pairCode: 'pairCode',
    lastEndpoint: 'x7_last_endpoint',
    bgMode: bgTheme.BG_SETTING_KEYS.mode,
    bgColor: bgTheme.BG_SETTING_KEYS.color,
    bgDarkness: bgTheme.BG_SETTING_KEYS.darkness,
    bgBlur: bgTheme.BG_SETTING_KEYS.blur
};

const ROLE_COLORS = {
    you: '#58a6ff',
    x7: '#3fb950',
    sys: '#8b949e'
};

const UI_THEME = bgTheme.UI_THEME;
const UI_TYPE = bgTheme.UI_TYPE;
const SOFT_THEME = bgTheme.SOFT_THEME;
const M_EDGE_STOPS = bgTheme.M_EDGE_STOPS;
const M_BAR_COLORS = bgTheme.M_BAR_COLORS;

// Backward-compatible THEME alias mapped to BMW Messages palette.
const THEME = {
    bg: UI_THEME.railBg,
    railBg: UI_THEME.railBg,
    listBg: UI_THEME.listBg,
    chatBg: UI_THEME.chatBg,
    headerBg: UI_THEME.listBg,
    footerBg: UI_THEME.railBg,
    border: UI_THEME.divider,
    activePill: UI_THEME.activePill,
    livePillBg: UI_THEME.livePillBg,
    text: UI_THEME.text,
    dim: UI_THEME.dim,
    muted: UI_THEME.muted,
    okDot: UI_THEME.liveDot,
    offDot: UI_THEME.offlineDot,
    pairDot: UI_THEME.pairDot,
    errDot: UI_THEME.errDot,
    scrollbar: UI_THEME.scrollbar,
    sel: UI_THEME.controlFill
};

const ALPHA_HEX = (function () {
    const t = new Array(256);
    for (let i = 0; i < 256; i++) t[i] = ('0' + i.toString(16)).slice(-2);
    return t;
})();

function makeTxtOpts(regName, boldName) {
    const r = regName || 'label';
    const b = boldName || 'bold';
    return {
        label: {
            left: { font: r, literal: true, align: 'left' },
            center: { font: r, literal: true, align: 'center' },
            right: { font: r, literal: true, align: 'right' }
        },
        bold: {
            left: { font: b, literal: true, align: 'left' },
            center: { font: b, literal: true, align: 'center' },
            right: { font: b, literal: true, align: 'right' }
        }
    };
}

const DEFAULT_TXT_OPTS = makeTxtOpts('label', 'bold');

// Flush-left nav rail geometry defense-in-depth (matches BMW Messages 8.29+).
function railLayout(A, railW) {
    const w = railW == null ? NAV_RAIL_W : railW;
    return {
        railX: 0,
        railW: w,
        left: w,
        top: A ? A.y : 46,
        bottom: A ? A.bottom : 600,
        right: A ? A.right : 1600
    };
}

function relayPillState(connected, pairNeeded, disabled) {
    if (disabled) {
        return { label: 'Paused', dot: UI_THEME.errDot, width: 76, fontSize: 13 };
    }
    if (connected) {
        return { label: 'Live', dot: UI_THEME.liveDot, width: 70, fontSize: 14 };
    }
    if (pairNeeded) {
        return { label: 'Pair', dot: UI_THEME.pairDot, width: 68, fontSize: 13 };
    }
    return { label: 'Offline', dot: UI_THEME.offlineDot, width: 78, fontSize: 13 };
}

function validView(view) {
    const v = String(view || '').trim().toLowerCase();
    return VIEWS.indexOf(v) >= 0 ? v : 'terminal';
}

function navView(state, nextView) {
    const target = String(nextView || '').trim().toLowerCase();
    const cur = validView(state && state.activeView);
    if (VIEWS.indexOf(target) < 0) return cur;
    if (state && typeof state === 'object') state.activeView = target;
    return target;
}

function backAction(state) {
    if (state && state.keypad && state.keypad.open) return 'closeKeypad';
    const cur = validView(state && state.activeView);
    if (cur === 'settings' || cur === 'sensors') return 'terminal';
    return 'exit';
}

function sanitizePairCode(raw) {
    return String(raw == null ? '' : raw).replace(/\D/g, '').slice(0, PAIR_CODE_LEN);
}

function createKeypadState(initialCode) {
    return {
        open: false,
        code: sanitizePairCode(initialCode),
        error: '',
        busy: false
    };
}

function openKeypad(kp, initialCode) {
    const code = initialCode !== undefined ? sanitizePairCode(initialCode) : sanitizePairCode(kp && kp.code);
    return {
        open: true,
        code: code,
        error: '',
        busy: false
    };
}

function closeKeypad(kp) {
    return {
        open: false,
        code: sanitizePairCode(kp && kp.code),
        error: '',
        busy: false
    };
}

function keypadPressDigit(kp, digit) {
    const cur = kp && typeof kp === 'object' ? kp : createKeypadState('');
    if (!cur.open || cur.busy) return cur;
    const d = String(digit == null ? '' : digit);
    if (!/^[0-9]$/.test(d)) return cur;
    if (cur.code.length >= PAIR_CODE_LEN) return cur;
    return {
        open: true,
        code: cur.code + d,
        error: '',
        busy: false
    };
}

function keypadDelete(kp) {
    const cur = kp && typeof kp === 'object' ? kp : createKeypadState('');
    if (!cur.open || cur.busy) return cur;
    if (!cur.code.length) {
        return cur.error ? { open: true, code: '', error: '', busy: false } : cur;
    }
    return {
        open: true,
        code: cur.code.slice(0, cur.code.length - 1),
        error: '',
        busy: false
    };
}

function keypadCanPair(kp) {
    return !!(kp && kp.open && !kp.busy && sanitizePairCode(kp.code).length === PAIR_CODE_LEN);
}

function keypadSetPairing(kp, busy) {
    const cur = kp && typeof kp === 'object' ? kp : createKeypadState('');
    return {
        open: !!cur.open,
        code: sanitizePairCode(cur.code),
        error: busy ? '' : String(cur.error || ''),
        busy: !!busy
    };
}

function keypadApplyPairResult(kp, ok, status, message) {
    const cur = kp && typeof kp === 'object' ? kp : createKeypadState('');
    if (ok) {
        return {
            open: false,
            code: '',
            error: '',
            busy: false
        };
    }
    let errText = message ? String(message) : '';
    if (!errText) {
        if (status === 403) errText = 'Wrong code';
        else if (status === 503) errText = 'Relay disabled';
        else if (status === 429) errText = 'Too many tries — wait';
        else errText = 'Cannot reach LAN relay';
    }
    return {
        open: true,
        code: sanitizePairCode(cur.code),
        error: errText,
        busy: false
    };
}

function formatPairCode(code) {
    const c = sanitizePairCode(code);
    if (!c) return '';
    if (c.length <= 4) return c;
    return c.slice(0, 4) + ' ' + c.slice(4);
}

function savePairCode(settings, code) {
    const clean = sanitizePairCode(code);
    try {
        if (settings && typeof settings.set === 'function') {
            settings.set(SETTINGS_KEYS.pairCode, clean);
        }
    } catch (e) {}
    return clean;
}

function computeKeypadLayout(left, right, panelY, panelH) {
    const screenW = right > 0 ? right : 1600;
    const modalW = 460;
    const availH = Math.max(360, panelH - 18);
    const modalH = Math.min(availH, 500);
    const modalX = Math.round((screenW - modalW) / 2);
    const modalY = panelY + Math.round((panelH - modalH) / 2);
    const padX = 28;
    const innerX = modalX + padX;
    const innerW = modalW - padX * 2;

    const headerTop = modalY + 18;
    const titleY = headerTop + 22;
    const subY = titleY + 23;

    const slotY = subY + 14;
    const slotW = 42;
    const slotH = modalH >= 480 ? 54 : 46;
    const slotGap = 7;
    const groupGap = 16;
    const slotsTotalW = slotW * PAIR_CODE_LEN + slotGap * (PAIR_CODE_LEN - 2) + groupGap;
    const slotsStartX = modalX + Math.round((modalW - slotsTotalW) / 2);
    const slots = [];
    for (let i = 0; i < PAIR_CODE_LEN; i++) {
        const extraGap = i >= 4 ? groupGap - slotGap : 0;
        const sx = slotsStartX + i * (slotW + slotGap) + extraGap;
        slots.push({ index: i, x: sx, y: slotY, w: slotW, h: slotH });
    }

    const bottomPad = modalH >= 480 ? 20 : 14;
    const pairH = modalH >= 480 ? 50 : 44;
    const pairBtn = {
        x: innerX,
        y: modalY + modalH - bottomPad - pairH,
        w: innerW,
        h: pairH
    };

    const gridTop = slotY + slotH + (modalH >= 480 ? 18 : 12);
    const gridBottom = pairBtn.y - (modalH >= 480 ? 14 : 10);
    const keyGapX = 12;
    const keyGapY = modalH >= 480 ? 10 : 8;
    const keyW = Math.floor((innerW - keyGapX * 2) / 3);
    const keyH = Math.max(44, Math.min(58, Math.floor((gridBottom - gridTop - keyGapY * 3) / 4)));
    const gridActualH = keyH * 4 + keyGapY * 3;
    const gridStartY = gridTop + Math.max(0, Math.round((gridBottom - gridTop - gridActualH) / 2));

    const rowsDef = [
        [{ id: '1', kind: 'digit', label: '1' }, { id: '2', kind: 'digit', label: '2' }, { id: '3', kind: 'digit', label: '3' }],
        [{ id: '4', kind: 'digit', label: '4' }, { id: '5', kind: 'digit', label: '5' }, { id: '6', kind: 'digit', label: '6' }],
        [{ id: '7', kind: 'digit', label: '7' }, { id: '8', kind: 'digit', label: '8' }, { id: '9', kind: 'digit', label: '9' }],
        [{ id: 'cancel', kind: 'cancel', label: 'Cancel' }, { id: '0', kind: 'digit', label: '0' }, { id: 'del', kind: 'del', label: 'Delete' }]
    ];
    const keys = [];
    for (let r = 0; r < rowsDef.length; r++) {
        for (let c = 0; c < 3; c++) {
            const def = rowsDef[r][c];
            keys.push({
                id: def.id,
                kind: def.kind,
                label: def.label,
                x: innerX + c * (keyW + keyGapX),
                y: gridStartY + r * (keyH + keyGapY),
                w: keyW,
                h: keyH
            });
        }
    }

    return {
        modalX: modalX, modalY: modalY, modalW: modalW, modalH: modalH,
        cx: modalX + Math.round(modalW / 2),
        titleY: titleY,
        subY: subY,
        slots: slots,
        keys: keys,
        pairBtn: pairBtn
    };
}

const SIGNAL_DEFS = [
    {
        key: 'speed',
        iface: 'de.bmw.infotainment.vehicle.Vehicle2',
        instances: ['1', 'Main_Instance'],
        fields: ['statusCarSpeed2'],
        optional: true,
        scale: '1 = 1 km/h (speedVehicleCentreOfGravity; 65535 invalid)'
    },
    {
        key: 'gear',
        iface: 'de.bmw.infrastructure.VehicleInformation',
        instances: ['1', 'Main_Instance'],
        fields: ['statusGearboxDrive', 'DataPowerTrain2'],
        optional: true,
        scale: 'statusActualStageDrive: 1=P 2=R 3=N 4=D; statusGearSelectionDrive: 1=N 2=R 3=P 5..13=D'
    },
    {
        key: 'rpm',
        iface: 'de.bmw.infotainment.vehicle.CDS',
        instances: ['1', 'Main_Instance'],
        fields: ['statusEngineSpeed2'],
        optional: true,
        scale: '1 = 1 rpm (uint16; 65534/65535 invalid; verify on-car)'
    },
    {
        key: 'temps',
        iface: 'de.bmw.infotainment.vehicle.CDS',
        instances: ['1', 'Main_Instance'],
        fields: ['statusEngineTemperature'],
        optional: true,
        scale: 'deg C direct or offset-48 when raw byte; invalid 255/65535 (verify on-car)'
    },
    {
        key: 'rangeOdo',
        iface: 'de.bmw.infotainment.kombi.KombiIF',
        instances: ['1', 'Main_Instance'],
        fields: ['statusRangeTankStatus'],
        optional: true,
        scale: 'km / pct (invalid 65535/16777215; verify on-car)'
    },
    {
        key: 'ambient',
        iface: 'de.bmw.infotainment.vehicle.EnvironmentalInformation',
        instances: ['1', 'Main_Instance'],
        fields: ['ExteriorTemperature'],
        optional: true,
        scale: 'deg C (invalid 255/65535; verify raw scale on-car)'
    },
    {
        key: 'battery',
        iface: 'de.bmw.infotainment.vehicle.CDS',
        instances: ['1', 'Main_Instance'],
        fields: ['statusBattery2'],
        optional: true,
        scale: 'voltage V / soc % (invalid 255/65535; verify on-car)'
    },
    {
        key: 'tpms',
        iface: 'de.bmw.infotainment.vehicle.CDS',
        instances: ['1', 'Main_Instance'],
        fields: ['statusTyrePressure'],
        optional: true,
        scale: 'pressure units as reported (invalid 255/65535; verify bar vs psi vs kPa on-car)'
    },
    {
        key: 'gps',
        iface: 'de.bmw.infotainment.navigation.positioning.Positioning',
        instances: ['Main_Instance'],
        fields: ['currentLocation'],
        optional: true,
        scale: 'Positioning lat/lon divided by 10^k to fit +/-90,+/-180; GPSData CAN: (0.001*raw - 2147483.648)/3600'
    },
    {
        key: 'gpsCan',
        iface: 'de.bmw.infotainment.GPSData',
        instances: ['1', 'Main_Instance'],
        fields: ['GPSPositionCAN'],
        optional: true,
        scale: 'GPSData CAN: (0.001*raw - 2147483.648)/3600; >=4294967293 or 2147483647 invalid',
        snapshotGroup: 'gps'
    }
];

function validRole(role) {
    const r = String(role || '').trim().toLowerCase();
    return (r === 'you' || r === 'x7' || r === 'sys') ? r : 'sys';
}

function cleanText(s) {
    return String(s == null ? '' : s)
        .replace(/\r\n/g, '\n')
        .replace(/\r/g, '\n')
        .replace(/[^\x20-\x7e\xa1-\xff\n]/g, '')
        .replace(/[ \t]+/g, ' ')
        .trim();
}

function toFiniteNumber(x) {
    if (typeof x === 'number') return isFinite(x) ? x : null;
    if (typeof x === 'string' && x.trim() !== '') {
        const n = Number(x);
        return isFinite(n) ? n : null;
    }
    return null;
}

function rawSummary(v, maxLen) {
    const limit = maxLen || 180;
    try {
        const s = typeof v === 'string' ? v : JSON.stringify(v);
        const c = cleanText(s);
        return c.length <= limit ? c : c.slice(0, limit - 3) + '...';
    } catch (e) {
        return cleanText(String(v)).slice(0, limit);
    }
}

function findNumericByKeys(v, keyRegex, depth) {
    if (v == null || depth > 4) return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (typeof v === 'object') {
        const keys = Object.keys(v);
        for (let i = 0; i < keys.length; i++) {
            if (keyRegex.test(keys[i])) {
                const n = toFiniteNumber(v[keys[i]]);
                if (n !== null) return n;
                if (v[keys[i]] && typeof v[keys[i]] === 'object') {
                    const nested = findNumericByKeys(v[keys[i]], keyRegex, depth + 1);
                    if (nested !== null) return nested;
                }
            }
        }
        for (let i = 0; i < keys.length; i++) {
            if (v[keys[i]] && typeof v[keys[i]] === 'object') {
                const nested = findNumericByKeys(v[keys[i]], keyRegex, depth + 1);
                if (nested !== null) return nested;
            }
        }
    }
    return null;
}

function decodeSpeed(v) {
    if (v == null) return null;
    if (typeof v === 'object' && 'speedVehicleCentreOfGravity' in v) {
        const n = toFiniteNumber(v.speedVehicleCentreOfGravity);
        if (n === null || n === 65535 || n < 0 || n > 350) return null;
        return n;
    }
    const n = typeof v === 'number'
        ? (isFinite(v) ? v : null)
        : findNumericByKeys(v, /speed/i, 0);
    if (n === null || n === 65535 || n < 0 || n > 350) return null;
    return n;
}

function decodeGear(v, depth) {
    const d = depth || 0;
    if (v == null || d > 4) return null;
    if (typeof v === 'object') {
        if ('statusActualStageDrive' in v) {
            const x = v.statusActualStageDrive;
            const st = { 1: 'P', 2: 'R', 3: 'N', 4: 'D', P: 'P', R: 'R', N: 'N', D: 'D' }[x];
            if (st) return st;
        }
        if ('statusGearSelectionDrive' in v) {
            const x = v.statusGearSelectionDrive;
            let n = typeof x === 'number' ? x : { N: 1, R: 2, P: 3, NP: 4 }[x];
            if (n === undefined && /^_\d$/.test(String(x))) n = 4 + Number(String(x).slice(1));
            if (n === 1) return 'N';
            if (n === 2) return 'R';
            if (n === 3) return 'P';
            if (n >= 5 && n <= 13) return 'D';
            return null;
        }
        const keys = Object.keys(v);
        for (let i = 0; i < keys.length; i++) {
            const g = decodeGear(v[keys[i]], d + 1);
            if (g) return g;
        }
        return null;
    }
    if (typeof v === 'string') {
        const t = v.trim().toUpperCase();
        if (/^[PRND]$/.test(t)) return t;
        if (/^(PARK|PARKING|PARKED)$/.test(t)) return 'P';
        if (t === 'REVERSE') return 'R';
        if (t === 'NEUTRAL') return 'N';
        if (t === 'DRIVE' || t === 'DRIVING') return 'D';
    }
    return null;
}

function decodeRpm(v) {
    if (v == null) return null;
    let n = null;
    if (typeof v === 'number') n = isFinite(v) ? v : null;
    else if (typeof v === 'object') n = findNumericByKeys(v, /(rpm|enginespeed)/i, 0);
    if (n === null || n === 65535 || n === 65534 || n < 0 || n > 12000) return null;
    return n;
}

function decodeTempValue(x) {
    const n = toFiniteNumber(x);
    if (n === null || n === 255 || n === 65535 || n === 65534 || n < -60 || n > 250) return null;
    return n;
}

function decodeTemps(v) {
    if (v == null || typeof v !== 'object') {
        const single = decodeTempValue(v);
        return single !== null ? { coolantC: single, oilC: null } : null;
    }
    const coolantRaw = findNumericByKeys(v, /(coolant|water|engine.*temp)/i, 0);
    const oilRaw = findNumericByKeys(v, /(oil.*temp|temp.*oil)/i, 0);
    const coolantC = coolantRaw !== null ? decodeTempValue(coolantRaw) : null;
    const oilC = oilRaw !== null ? decodeTempValue(oilRaw) : null;
    if (coolantC === null && oilC === null) return null;
    return { coolantC: coolantC, oilC: oilC };
}

function decodeRangeOdo(v) {
    if (v == null || typeof v !== 'object') return null;
    const rangeRaw = findNumericByKeys(v, /(range|frange|erange)/i, 0);
    const odoRaw = findNumericByKeys(v, /(odometer|totaldistance|mileage|\bodo\b)/i, 0);
    const fuelRaw = findNumericByKeys(v, /(tank|fuel.*level|fuel.*pct|level)/i, 0);
    const cleanDist = function (n) {
        if (n === null || n < 0 || n === 65535 || n === 16777215 || n > 2000000) return null;
        return n;
    };
    const rangeKm = cleanDist(rangeRaw);
    const odometerKm = cleanDist(odoRaw);
    const fuelPct = (fuelRaw !== null && fuelRaw >= 0 && fuelRaw <= 100) ? fuelRaw : null;
    if (rangeKm === null && odometerKm === null && fuelPct === null) return null;
    return { rangeKm: rangeKm, odometerKm: odometerKm, fuelPct: fuelPct };
}

function decodeAmbient(v) {
    if (v == null) return null;
    const n = typeof v === 'number'
        ? (isFinite(v) ? v : null)
        : findNumericByKeys(v, /(exterior|ambient|outside|temp)/i, 0);
    if (n === null || n === 255 || n === 65535 || n === 65534 || n < -60 || n > 80) return null;
    return n;
}

function decodeBattery(v) {
    if (v == null) return null;
    if (typeof v === 'number') {
        if (!isFinite(v) || v < 0 || v === 255 || v === 65535) return null;
        return (v <= 24) ? { voltageV: v, socPct: null } : null;
    }
    if (typeof v !== 'object') return null;
    const voltRaw = findNumericByKeys(v, /(volt|ubatt|v12)/i, 0);
    const socRaw = findNumericByKeys(v, /(soc|stateofcharge|charge)/i, 0);
    const voltageV = (voltRaw !== null && voltRaw > 0 && voltRaw <= 30 && voltRaw !== 255 && voltRaw !== 65535)
        ? voltRaw : null;
    const socPct = (socRaw !== null && socRaw >= 0 && socRaw <= 100 && socRaw !== 255)
        ? socRaw : null;
    if (voltageV === null && socPct === null) return null;
    return { voltageV: voltageV, socPct: socPct };
}

function decodeTpms(v) {
    if (v == null || typeof v !== 'object') return null;
    const valid = function (n) {
        if (n === null || n <= 0 || n === 255 || n === 65535 || n > 1000) return null;
        return n;
    };
    const fl = valid(findNumericByKeys(v, /^(fl|frontleft|pressurefl|tyrefl|tirefl)$/i, 0));
    const fr = valid(findNumericByKeys(v, /^(fr|frontright|pressurefr|tyrefr|tirefr)$/i, 0));
    const rl = valid(findNumericByKeys(v, /^(rl|rearleft|pressurerl|tyrerl|tirerl)$/i, 0));
    const rr = valid(findNumericByKeys(v, /^(rr|rearright|pressurerr|tyrerr|tirerr)$/i, 0));
    if (fl === null && fr === null && rl === null && rr === null) return null;
    return { fl: fl, fr: fr, rl: rl, rr: rr };
}

function parseCoordinates(v) {
    const seen = [];
    const queue = [v];
    const scaled = function (x, max) {
        if (x === null) return null;
        const divs = [1, 10, 100, 1000, 10000, 100000, 1000000, 10000000];
        for (let i = 0; i < divs.length; i++) {
            const y = x / divs[i];
            if (Math.abs(y) <= max) return y;
        }
        return null;
    };
    while (queue.length && seen.length < 16) {
        const o = queue.shift();
        if (!o || typeof o !== 'object' || seen.indexOf(o) >= 0) continue;
        seen.push(o);
        const lat = scaled(toFiniteNumber(o.latitude !== undefined ? o.latitude : (o.lat !== undefined ? o.lat : o.latitudeDeg)), 90);
        const lon = scaled(toFiniteNumber(o.longitude !== undefined ? o.longitude : (o.lon !== undefined ? o.lon : (o.lng !== undefined ? o.lng : o.longitudeDeg))), 180);
        if (lat !== null && lon !== null && !(lat === 0 && lon === 0)) return { lat: lat, lon: lon };
        Object.keys(o).forEach(function (k) {
            if (o[k] && typeof o[k] === 'object') queue.push(o[k]);
        });
    }
    return null;
}

function parseHeadingDeg(v) {
    const seen = [];
    const queue = [v];
    const keys = ['heading', 'headingDeg', 'bearing', 'course', 'direction'];
    while (queue.length && seen.length < 16) {
        const o = queue.shift();
        if (!o || typeof o !== 'object' || seen.indexOf(o) >= 0) continue;
        seen.push(o);
        for (let i = 0; i < keys.length; i++) {
            const h = toFiniteNumber(o[keys[i]]);
            if (h !== null && h >= 0 && h <= 360) return h % 360;
        }
        Object.keys(o).forEach(function (k) {
            if (o[k] && typeof o[k] === 'object') queue.push(o[k]);
        });
    }
    return null;
}

function parseStreetName(v) {
    const seen = [];
    const queue = [v];
    const keys = ['street', 'streetName', 'currentStreet', 'road', 'roadName', 'currentRoad', 'streetname'];
    while (queue.length && seen.length < 16) {
        const o = queue.shift();
        if (!o || typeof o !== 'object' || seen.indexOf(o) >= 0) continue;
        seen.push(o);
        for (let i = 0; i < keys.length; i++) {
            const raw = o[keys[i]];
            if (typeof raw !== 'string') continue;
            const s = cleanText(raw);
            if (!s || s === '--' || s === '-' || s === '0' || s.length < 2) continue;
            return s.slice(0, 80);
        }
        Object.keys(o).forEach(function (k) {
            if (o[k] && typeof o[k] === 'object') queue.push(o[k]);
        });
    }
    return '';
}

function parseGpsCanFix(v) {
    if (!v || typeof v !== 'object') return null;
    const la = toFiniteNumber(v.statusGPSLatitudeCAN);
    const lo = toFiniteNumber(v.statusGPSLongitudeCAN);
    if (la === null || lo === null) return null;
    if (la >= 4294967293 || lo >= 4294967293 || la === 2147483647 || lo === 2147483647) return null;
    const lat = (0.001 * la - 2147483.648) / 3600;
    const lon = (0.001 * lo - 2147483.648) / 3600;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180 || (lat === 0 && lon === 0)) return null;
    return { lat: lat, lon: lon };
}

function decodeGps(posRaw, canRaw) {
    const fix = posRaw != null ? parseCoordinates(posRaw) : null;
    const headingDeg = posRaw != null ? parseHeadingDeg(posRaw) : null;
    const street = posRaw != null ? parseStreetName(posRaw) : '';
    if (fix) {
        return {
            lat: Number(fix.lat.toFixed(6)),
            lon: Number(fix.lon.toFixed(6)),
            headingDeg: headingDeg !== null ? Number(headingDeg.toFixed(1)) : null,
            street: street || null,
            source: 'positioning'
        };
    }
    const canFix = canRaw != null ? parseGpsCanFix(canRaw) : null;
    if (canFix) {
        return {
            lat: Number(canFix.lat.toFixed(6)),
            lon: Number(canFix.lon.toFixed(6)),
            headingDeg: null,
            street: street || null,
            source: 'gpsCan'
        };
    }
    if (headingDeg !== null || street) {
        return {
            lat: null,
            lon: null,
            headingDeg: headingDeg !== null ? Number(headingDeg.toFixed(1)) : null,
            street: street || null,
            source: 'positioning'
        };
    }
    return null;
}

const SNAPSHOT_KEYS = ['speed', 'gear', 'rpm', 'temps', 'rangeOdo', 'ambient', 'battery', 'tpms', 'gps'];

function buildSnapshot(rawSignals, nowMs) {
    const src = rawSignals && typeof rawSignals === 'object' ? rawSignals : {};
    const ts = typeof nowMs === 'number' && isFinite(nowMs) ? nowMs : Date.now();
    const has = function (k) { return src[k] !== undefined && src[k] !== null; };

    const present = [];
    const missing = [];
    const raw = {};
    const scales = {};

    for (let i = 0; i < SIGNAL_DEFS.length; i++) {
        const d = SIGNAL_DEFS[i];
        if (!d.snapshotGroup) scales[d.key] = d.scale;
    }

    for (let i = 0; i < SNAPSHOT_KEYS.length; i++) {
        const k = SNAPSHOT_KEYS[i];
        const isPresent = (k === 'gps') ? (has('gps') || has('gpsCan')) : has(k);
        if (isPresent) {
            present.push(k);
            raw[k] = k === 'gps'
                ? rawSummary(has('gps') ? src.gps : src.gpsCan, 180)
                : rawSummary(src[k], 180);
        } else {
            missing.push(k);
        }
    }

    return {
        ts: ts,
        version: APP_VERSION,
        readOnly: true,
        speedKmh: has('speed') ? decodeSpeed(src.speed) : null,
        gear: has('gear') ? decodeGear(src.gear) : null,
        rpm: has('rpm') ? decodeRpm(src.rpm) : null,
        temps: has('temps') ? decodeTemps(src.temps) : null,
        rangeOdo: has('rangeOdo') ? decodeRangeOdo(src.rangeOdo) : null,
        ambientC: has('ambient') ? decodeAmbient(src.ambient) : null,
        battery: has('battery') ? decodeBattery(src.battery) : null,
        tpms: has('tpms') ? decodeTpms(src.tpms) : null,
        gps: (has('gps') || has('gpsCan')) ? decodeGps(src.gps, src.gpsCan) : null,
        present: present,
        missing: missing,
        raw: raw,
        scales: scales
    };
}

function formatSnapshotSummary(snap) {
    if (!snap || typeof snap !== 'object') return 'probe snapshot unavailable';
    const parts = [];
    if (snap.speedKmh !== null && snap.speedKmh !== undefined) parts.push('spd=' + snap.speedKmh + 'km/h');
    if (snap.gear) parts.push('gear=' + snap.gear);
    if (snap.rpm !== null && snap.rpm !== undefined) parts.push('rpm=' + snap.rpm);
    if (snap.ambientC !== null && snap.ambientC !== undefined) parts.push('amb=' + snap.ambientC + 'C');
    if (snap.battery && snap.battery.voltageV !== null) parts.push('batt=' + snap.battery.voltageV + 'V');
    if (snap.gps && snap.gps.lat !== null && snap.gps.lon !== null) {
        parts.push('gps=' + snap.gps.lat + ',' + snap.gps.lon);
    }
    const pCount = Array.isArray(snap.present) ? snap.present.length : 0;
    const total = pCount + (Array.isArray(snap.missing) ? snap.missing.length : 0);
    return 'probe ok (' + pCount + '/' + total + '): ' + (parts.length ? parts.join(' ') : 'no decoded signals yet');
}

const DASH = '\u2014';

function formatSensorValue(val, unit) {
    if (val === null || val === undefined || (typeof val === 'number' && !isFinite(val))) {
        return DASH;
    }
    return String(val) + (unit ? ' ' + unit : '');
}

function buildSensorCards(snap) {
    const s = snap && typeof snap === 'object' ? snap : {};
    const tempsOk = s.temps && (s.temps.coolantC !== null || s.temps.oilC !== null);
    const rangeOk = s.rangeOdo && (s.rangeOdo.rangeKm !== null || s.rangeOdo.odometerKm !== null || s.rangeOdo.fuelPct !== null);
    const battOk = s.battery && (s.battery.voltageV !== null || s.battery.socPct !== null);
    const tpmsOk = s.tpms && (s.tpms.fl !== null || s.tpms.fr !== null || s.tpms.rl !== null || s.tpms.rr !== null);

    return [
        {
            key: 'speed',
            label: 'SPEED',
            value: s.speedKmh !== null && s.speedKmh !== undefined ? String(s.speedKmh) : DASH,
            unit: s.speedKmh !== null && s.speedKmh !== undefined ? 'km/h' : '',
            sub: 'Vehicle2 · statusCarSpeed2',
            live: s.speedKmh !== null && s.speedKmh !== undefined,
            accent: '#2ea8ff'
        },
        {
            key: 'rpm',
            label: 'RPM',
            value: s.rpm !== null && s.rpm !== undefined ? String(s.rpm) : DASH,
            unit: s.rpm !== null && s.rpm !== undefined ? 'rpm' : '',
            sub: 'CDS · statusEngineSpeed2',
            live: s.rpm !== null && s.rpm !== undefined,
            accent: '#58a6ff'
        },
        {
            key: 'gear',
            label: 'GEAR',
            value: s.gear ? String(s.gear) : DASH,
            unit: s.gear ? 'drive' : '',
            sub: 'VehicleInfo · statusGearboxDrive',
            live: !!s.gear,
            accent: '#30d158'
        },
        {
            key: 'temps',
            label: 'TEMPS',
            value: tempsOk
                ? ((s.temps.coolantC !== null ? s.temps.coolantC + '\u00b0' : DASH) + ' / ' +
                   (s.temps.oilC !== null ? s.temps.oilC + '\u00b0' : DASH))
                : DASH,
            unit: tempsOk ? 'C' : '',
            sub: tempsOk ? 'Coolant / Oil · CDS' : 'Coolant / Oil · awaiting signal',
            live: !!tempsOk,
            accent: '#ffd60a'
        },
        {
            key: 'rangeOdo',
            label: 'RANGE',
            value: rangeOk && s.rangeOdo.rangeKm !== null ? String(s.rangeOdo.rangeKm) : DASH,
            unit: rangeOk && s.rangeOdo.rangeKm !== null ? 'km' : '',
            sub: rangeOk
                ? ('Odo ' + (s.rangeOdo.odometerKm !== null ? s.rangeOdo.odometerKm + ' km' : DASH) +
                   ' · Fuel ' + (s.rangeOdo.fuelPct !== null ? s.rangeOdo.fuelPct + '%' : DASH))
                : 'KombiIF · statusRangeTankStatus',
            live: !!rangeOk,
            accent: '#30d158'
        },
        {
            key: 'battery',
            label: 'BATTERY',
            value: battOk && s.battery.voltageV !== null ? String(s.battery.voltageV) : DASH,
            unit: battOk && s.battery.voltageV !== null ? 'V' : '',
            sub: battOk && s.battery.socPct !== null
                ? ('SoC ' + s.battery.socPct + '% · CDS')
                : 'CDS · statusBattery2',
            live: !!battOk,
            accent: '#64d2ff'
        },
        {
            key: 'ambient',
            label: 'AMBIENT',
            value: s.ambientC !== null && s.ambientC !== undefined ? (String(s.ambientC) + '\u00b0') : DASH,
            unit: s.ambientC !== null && s.ambientC !== undefined ? 'C' : '',
            sub: 'EnvironmentalInfo · ExteriorTemp',
            live: s.ambientC !== null && s.ambientC !== undefined,
            accent: '#2ea8ff'
        },
        {
            key: 'tpms',
            label: 'TPMS',
            value: tpmsOk
                ? ((s.tpms.fl !== null ? s.tpms.fl : DASH) + '/' + (s.tpms.fr !== null ? s.tpms.fr : DASH) +
                   '  ' + (s.tpms.rl !== null ? s.tpms.rl : DASH) + '/' + (s.tpms.rr !== null ? s.tpms.rr : DASH))
                : DASH,
            unit: '',
            sub: tpmsOk ? 'FL/FR  RL/RR · CDS' : 'FL/FR  RL/RR · awaiting signal',
            live: !!tpmsOk,
            accent: '#aeb6c4'
        }
    ];
}

function appendLines(lines, entry, maxLines) {
    const cap = (typeof maxLines === 'number' && maxLines > 0) ? maxLines : MAX_LINES;
    const out = Array.isArray(lines) ? lines.slice() : [];
    out.push({
        id: (entry && typeof entry.id === 'number') ? entry.id : null,
        role: validRole(entry && entry.role),
        text: cleanText(entry && entry.text),
        ts: (entry && typeof entry.ts === 'number') ? entry.ts : Math.floor(Date.now() / 1000)
    });
    if (out.length > cap) return out.slice(out.length - cap);
    return out;
}

function applyQueueItems(state, items, maxLines) {
    const cap = (typeof maxLines === 'number' && maxLines > 0) ? maxLines : MAX_LINES;
    let lastId = (state && typeof state.lastId === 'number' && isFinite(state.lastId)) ? state.lastId : 0;
    let lines = (state && Array.isArray(state.lines)) ? state.lines.slice() : [];
    const seen = Object.create(null);
    const ordered = (Array.isArray(items) ? items : [])
        .filter(function (it) {
            if (!it || typeof it !== 'object') return false;
            const id = Number(it.id);
            if (!isFinite(id) || Math.floor(id) !== id || id <= lastId) return false;
            if (seen[id]) return false;
            seen[id] = true;
            return true;
        })
        .sort(function (a, b) { return a.id - b.id; });

    const probes = [];
    let linesAdded = 0;
    for (let i = 0; i < ordered.length; i++) {
        const it = ordered[i];
        const ctype = String(it.type || '').trim().toLowerCase();
        if (it.id > lastId) lastId = it.id;
        if (ctype === 'say') {
            lines = appendLines(lines, {
                id: it.id,
                role: validRole(it.role || 'x7'),
                text: cleanText(it.text),
                ts: typeof it.ts === 'number' ? it.ts : Math.floor(Date.now() / 1000)
            }, cap);
            linesAdded++;
        } else if (ctype === 'probe') {
            probes.push({ id: it.id, ts: it.ts || Math.floor(Date.now() / 1000) });
            lines = appendLines(lines, {
                id: it.id,
                role: 'sys',
                text: 'probe #' + it.id + ' requested',
                ts: typeof it.ts === 'number' ? it.ts : Math.floor(Date.now() / 1000)
            }, cap);
            linesAdded++;
        }
    }
    return {
        state: Object.assign({}, state, { lines: lines, lastId: lastId }),
        linesAdded: linesAdded,
        probes: probes
    };
}

function wrapTerminalLine(role, text, maxChars) {
    const r = validRole(role);
    const prefix = r + '> ';
    const indent = '    ';
    const limit = Math.max(12, Math.floor(maxChars || 64));
    const rawLines = cleanText(text).split('\n');
    const out = [];

    for (let li = 0; li < rawLines.length; li++) {
        const line = rawLines[li];
        const firstPrefix = li === 0 ? prefix : indent;
        const bodyWidth = Math.max(6, limit - firstPrefix.length);
        const contWidth = Math.max(6, limit - indent.length);

        if (!line) {
            out.push({ role: r, prefix: firstPrefix, text: '', cont: li > 0 });
            continue;
        }
        const words = line.split(' ');
        let cur = '';
        let isFirst = (li === 0);
        let curPrefix = firstPrefix;
        let width = bodyWidth;

        for (let wi = 0; wi < words.length; wi++) {
            let word = words[wi];
            if (!word) continue;
            if (!cur) {
                while (word.length > width) {
                    out.push({ role: r, prefix: curPrefix, text: word.slice(0, width), cont: !isFirst });
                    word = word.slice(width);
                    isFirst = false;
                    curPrefix = indent;
                    width = contWidth;
                }
                cur = word;
            } else if (cur.length + 1 + word.length <= width) {
                cur += ' ' + word;
            } else {
                out.push({ role: r, prefix: curPrefix, text: cur, cont: !isFirst });
                isFirst = false;
                curPrefix = indent;
                width = contWidth;
                while (word.length > width) {
                    out.push({ role: r, prefix: curPrefix, text: word.slice(0, width), cont: true });
                    word = word.slice(width);
                }
                cur = word;
            }
        }
        if (cur || !out.length) {
            out.push({ role: r, prefix: curPrefix, text: cur, cont: !isFirst });
        }
    }
    return out;
}

function buildWrappedRows(lines, maxChars) {
    const rows = [];
    const arr = Array.isArray(lines) ? lines : [];
    for (let i = 0; i < arr.length; i++) {
        const entry = arr[i];
        const wrapped = wrapTerminalLine(entry && entry.role, entry && entry.text, maxChars);
        for (let j = 0; j < wrapped.length; j++) rows.push(wrapped[j]);
    }
    return rows;
}

function endpointOrder(publicUrl, lanUrl, lastEndpoint) {
    const pub = (typeof publicUrl === 'string' && publicUrl.indexOf('https://') === 0)
        ? publicUrl.replace(/\/+$/, '') : '';
    const lan = (typeof lanUrl === 'string' && lanUrl.trim())
        ? lanUrl.replace(/\/+$/, '') : DEFAULT_LAN_URL;
    if (!pub) return [{ name: 'lan', url: lan }];
    if (lastEndpoint === 'lan') {
        return [{ name: 'lan', url: lan }, { name: 'public', url: pub }];
    }
    return [{ name: 'public', url: pub }, { name: 'lan', url: lan }];
}

function loadState(settings) {
    const get = function (k) {
        try { return settings && typeof settings.get === 'function' ? settings.get(k) : null; }
        catch (e) { return null; }
    };
    let lines = [];
    try {
        const raw = get(SETTINGS_KEYS.lines);
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (Array.isArray(parsed)) {
            lines = parsed.slice(-MAX_LINES).map(function (it) {
                return {
                    id: (it && typeof it.id === 'number') ? it.id : null,
                    role: validRole(it && it.role),
                    text: cleanText(it && it.text),
                    ts: (it && typeof it.ts === 'number') ? it.ts : 0
                };
            });
        }
    } catch (e) { lines = []; }
    const lastIdRaw = Number(get(SETTINGS_KEYS.lastId));
    const lastId = isFinite(lastIdRaw) && lastIdRaw >= 0 ? Math.floor(lastIdRaw) : 0;
    const token = typeof get(SETTINGS_KEYS.token) === 'string' ? get(SETTINGS_KEYS.token).trim() : '';
    const publicUrl = typeof get(SETTINGS_KEYS.publicUrl) === 'string' ? get(SETTINGS_KEYS.publicUrl).trim() : '';
    const pairCode = typeof get(SETTINGS_KEYS.pairCode) === 'string' ? get(SETTINGS_KEYS.pairCode).trim() : '';
    const lastEndpoint = typeof get(SETTINGS_KEYS.lastEndpoint) === 'string' ? get(SETTINGS_KEYS.lastEndpoint).trim() : '';
    return {
        lines: lines,
        lastId: lastId,
        token: token,
        publicUrl: publicUrl,
        pairCode: pairCode,
        lastEndpoint: lastEndpoint,
        bg: bgTheme.loadBgSettings(settings)
    };
}

function saveState(settings, state) {
    const set = function (k, v) {
        try { if (settings && typeof settings.set === 'function') settings.set(k, v); }
        catch (e) {}
    };
    try {
        set(SETTINGS_KEYS.lines, JSON.stringify((state.lines || []).slice(-MAX_LINES)));
        set(SETTINGS_KEYS.lastId, String(state.lastId || 0));
        if (state.token) set(SETTINGS_KEYS.token, state.token);
        if (state.publicUrl) set(SETTINGS_KEYS.publicUrl, state.publicUrl);
        if (state.lastEndpoint) set(SETTINGS_KEYS.lastEndpoint, state.lastEndpoint);
        if (state.bg) bgTheme.saveBgSettings(settings, state.bg);
    } catch (e) {}
}

function relayLookup(host, options, cb) {
    if (typeof options === 'function') { cb = options; options = {}; }
    if (net.isIP(host)) return cb(null, host, net.isIP(host));
    let servers = [];
    try {
        const lease = JSON.parse(fs.readFileSync('/run/mgu-uplink/lease.json', 'utf8'));
        servers = (lease.dns || []).filter(function (x) { return net.isIPv4(x); });
    } catch (e) {}
    if (!servers.length) return dns.lookup(host, { family: 4 }, cb);
    const r = new dns.Resolver();
    r.setServers(servers);
    r.resolve4(host, function (err, addrs) {
        if (err || !addrs || !addrs.length) return cb(err || new Error('no address for ' + host));
        cb(null, addrs[0], 4);
    });
}

function httpJson(method, base, path, opts) {
    const o = opts || {};
    return new Promise(function (resolve, reject) {
        const m = /^(https?):\/\/([^\/:?#]+)(?::(\d+))?([^?#]*)(?:\?([^#]*))?/.exec(String(base || '') + String(path || ''));
        if (!m) return reject(new Error('bad relay url'));
        const isHttps = m[1] === 'https';
        const lib = isHttps ? https : http;
        const headers = Object.assign({}, o.headers || {});
        if (o.token) headers.Authorization = 'Bearer ' + o.token;
        let bodyBuf = null;
        if (o.body !== undefined) {
            bodyBuf = Buffer.from(JSON.stringify(o.body), 'utf8');
            headers['Content-Type'] = 'application/json';
            headers['Content-Length'] = String(bodyBuf.length);
        }
        const maxBytes = o.maxBytes || 262144;
        const req = lib.request({
            method: method,
            host: m[2],
            port: Number(m[3]) || (isHttps ? 443 : 80),
            path: (m[4] || '/') + (m[5] ? '?' + m[5] : ''),
            lookup: relayLookup,
            headers: headers
        }, function (res) {
            let buf = '';
            res.setEncoding('utf8');
            res.on('data', function (d) {
                buf += d;
                if (buf.length > maxBytes) { req.abort(); }
            });
            res.on('end', function () {
                let parsed = null;
                try { parsed = buf ? JSON.parse(buf) : null; } catch (e) {}
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    resolve({ status: res.statusCode, data: parsed });
                } else {
                    const err = new Error('HTTP ' + res.statusCode);
                    err.status = res.statusCode;
                    err.data = parsed;
                    reject(err);
                }
            });
        });
        const tmo = o.timeoutMs || 4000;
        req.setTimeout(tmo, function () { req.abort(); reject(new Error('timeout')); });
        req.on('error', reject);
        if (bodyBuf) req.write(bodyBuf);
        req.end();
    });
}

let mgu = null, record = null;
try { mgu = require('./kit/mgu'); record = require('./kit/record'); } catch (e) { /* unit test environment */ }

if (mgu && typeof mgu.run === 'function') {
    mgu.run({
        async start(ctx) {
            const log = ctx.log || { info: function () {}, warn: function () {}, error: function () {} };
            function safe(label, fn) {
                return function () {
                    try { return fn.apply(this, arguments); }
                    catch (e) { log.error('x7ai guard ' + label + ': ' + String(e && e.message || e)); }
                };
            }

            // Register OFL Inter font atlases (exact BMW Messages 8.33/8.34 pattern).
            let F_REG = 'label', F_BOLD = 'bold';
            let activeTxtOpts = DEFAULT_TXT_OPTS;
            try {
                const fontsMod = require('./kit/fonts');
                const packMod = require('./kit/pack');
                if (fontsMod && packMod && typeof fontsMod.register === 'function' && typeof packMod.open === 'function') {
                    const dirs = [pathMod.join(__dirname, 'fonts'), pathMod.join(__dirname, 'data', 'fonts')];
                    const fdir = (fs.existsSync(dirs[0] + '.pack') || fs.existsSync(dirs[0])) ? dirs[0] : dirs[1];
                    const fsrc = packMod.open(fdir);
                    if (fontsMod.register('msg_bold', fsrc.json('msg_bold.json'))) F_BOLD = 'msg_bold';
                    if (fontsMod.register('msg_med', fsrc.json('msg_med.json'))) F_REG = 'msg_med';
                    activeTxtOpts = makeTxtOpts(F_REG, F_BOLD);
                    log.info('x7ai fonts loaded reg=' + F_REG + ' bold=' + F_BOLD);
                }
            } catch (e) { log.info('x7ai fonts fallback ' + String(e && e.message || e)); }

            let FS = null;
            try { FS = require('./kit/fullscreen'); FS.setup(ctx, { hide: [] }); }
            catch (e) { log.info('x7ai fullscreen missing: ' + e); }

            // Force kit theme neutral (same defense as BMW Messages against saved m_red theme).
            try {
                if (ctx.setTheme && ctx.theme) {
                    const t = Object.assign({}, ctx.theme());
                    t.bg = UI_THEME.railBg; t.panelTop = UI_THEME.chatBg; t.panelBottom = UI_THEME.railBg;
                    t.panelEdge = '#2d3342'; t.tab = '#e6e6e6'; t.track = '#22262f';
                    t.tick = '#5a6270'; t.text = '#ffffff'; t.dim = '#8e96a6';
                    t.accent = '#d7dde8'; t.accent2 = '#aeb6c4'; t.ok = UI_THEME.liveDot;
                    t.warn = UI_THEME.offlineDot; t.crit = '#d7dde8'; t.cold = '#64d2ff';
                    t.glow = '#ffffff33'; t.stripes = ['#454b57']; t.oil = '#d7dde8';
                    t.bar = '#454b57'; t.sel = '#454b57'; t.selText = '#ffffff';
                    t.marker = '#ffffff'; t.ramp = ['#3a4150', '#8e96a6', '#ffffff'];
                    t.m_red = '#ffffff'; t.focusText = '#ffffff'; t.headerText = '#ffffff';
                    t.hotRamp = ['#3a4150', '#8e96a6', '#d7dde8', '#ffffff', '#ffffff'];
                    ctx.setTheme(function () { return t; });
                }
            } catch (e) {}

            const saved = loadState(ctx.settings);
            const state = {
                activeView: 'terminal',
                lines: saved.lines,
                lastId: saved.lastId,
                token: saved.token,
                publicUrl: saved.publicUrl,
                pairCode: saved.pairCode,
                lastEndpoint: saved.lastEndpoint,
                bg: saved.bg || bgTheme.normalizeBgSettings(null),
                connected: false,
                statusText: saved.token ? 'connecting...' : 'pairing...',
                pairNeeded: false,
                disabled: false,
                note: '',
                noteUntil: 0,
                scrollY: 0,
                maxScrollY: 0,
                autoScroll: true,
                scrollbarUntil: 0,
                rawSignals: {},
                lastReportTs: null,
                keypad: createKeypadState('')
            };

            function setNote(msg) {
                state.note = String(msg || '');
                state.noteUntil = Date.now() + 3000;
            }

            function sysLine(text) {
                state.lines = appendLines(state.lines, {
                    id: null,
                    role: 'sys',
                    text: text,
                    ts: Math.floor(Date.now() / 1000)
                }, MAX_LINES);
                saveState(ctx.settings, state);
                if (state.autoScroll) state.scrollY = state.maxScrollY;
            }

            if (!state.lines.length) {
                state.lines = appendLines([], {
                    id: null,
                    role: 'sys',
                    text: 'X7 AI v' + APP_VERSION + ' ready (read only)',
                    ts: Math.floor(Date.now() / 1000)
                }, MAX_LINES);
            }

            // Lazy-ish cached background & settings asset uploads
            let bgUploadedKey = null;
            let bgColorTileReady = false;
            let bgWheelReady = false;
            let settingsLayout = null;
            let bgControlDrag = null;

            function ensureBgSettingsAssets() {
                if (!record) return;
                if (!bgColorTileReady) {
                    try {
                        const tile = bgTheme.generateColorTileRgba(bgTheme.BG_TILE_W, bgTheme.BG_TILE_H, 24);
                        record.setImage(bgTheme.BG_COLOR_TILE_SLOT, bgTheme.BG_TILE_W, bgTheme.BG_TILE_H, tile);
                        bgColorTileReady = true;
                    } catch (e) {}
                }
                if (!bgWheelReady) {
                    try {
                        const wheel = bgTheme.generateColorWheelRgba(bgTheme.BG_WHEEL_SIZE);
                        record.setImage(bgTheme.BG_WHEEL_SLOT, bgTheme.BG_WHEEL_SIZE, bgTheme.BG_WHEEL_SIZE, wheel);
                        bgWheelReady = true;
                    } catch (e) {}
                }
            }

            function syncActiveBackground() {
                if (!record || !state.bg || state.bg.mode === 'default') return false;
                const key = bgTheme.bgActiveKey(state.bg);
                if (!key) return false;
                if (bgUploadedKey === key) return true;
                try {
                    const rgba = bgTheme.generateColorModeBgRgba(240, 90, state.bg.color, state.bg.blur);
                    record.setImage(bgTheme.BG_SLOT, 240, 90, rgba);
                    bgUploadedKey = key;
                    return true;
                } catch (e) {
                    return bgUploadedKey !== null;
                }
            }

            function setBgSettings(patch, saveNow) {
                state.bg = bgTheme.mergeBgSettingsPatch(state.bg, patch);
                if (saveNow) bgTheme.saveBgSettings(ctx.settings, state.bg);
                requestRender();
            }

            // Read-only signal watchers (all optional & guarded)
            let signalsApi = null;
            if (ctx.signals && typeof ctx.signals.watch === 'function') {
                signalsApi = ctx.signals;
            } else {
                try { signalsApi = require('./kit/signals'); } catch (e) { signalsApi = null; }
            }
            if (signalsApi && typeof signalsApi.watch === 'function') {
                SIGNAL_DEFS.forEach(function (def) {
                    const targetKey = def.snapshotGroup === 'gps' ? 'gpsCan' : def.key;
                    const handlers = {};
                    def.fields.forEach(function (fieldName) {
                        handlers[fieldName] = function (val) {
                            try {
                                if (val !== undefined && val !== null) state.rawSignals[targetKey] = val;
                            } catch (e) {}
                        };
                    });
                    def.instances.forEach(function (inst) {
                        try {
                            const p = signalsApi.watch(def.iface, inst, handlers, log, { pollMs: 2000 });
                            if (p && typeof p.catch === 'function') p.catch(function () {});
                        } catch (e) {}
                    });
                });
            } else {
                log.info('x7ai signals API unavailable (read-only probes will report missing)');
            }

            let pageVisible = true;
            let pollBusy = false;
            let pollTimer = null;
            let renderQueued = false;
            let cvRef = null;

            function navBtn(id, x, y, w, h, fn, r) {
                if (state.keypad && state.keypad.open && id.indexOf('kp_') !== 0) return;
                if (FS && cvRef && w > 8 && h > 8) {
                    FS.button(cvRef, id, x, y, w, h, safe('btn_' + id, fn), { r: r || 16, slop: 0 });
                }
            }

            function draw() {
                const cv = ctx.canvas(1600, 520);
                cvRef = cv;
                const fullH = 520 + (cv.extra || 0);
                const A = FS ? FS.area(cv) : { x: 0, y: 46, right: 1600, bottom: fullH, w: 1600, h: fullH - 46 };
                const RL = railLayout(A, NAV_RAIL_W);
                const railX = RL.railX, railW = RL.railW;
                const left = RL.left, top = RL.top, bottom = RL.bottom, right = RL.right;
                const panelY = top;
                const panelH = Math.max(120, bottom - panelY);
                const ST = SOFT_THEME;

                const txt = function (s, x, y, size, color, bold, align) {
                    const opts = (bold ? activeTxtOpts.bold : activeTxtOpts.label)[align || 'left'];
                    cv.text(String(s == null ? '' : s), x, y, size, color, opts);
                };
                const measureW = function (s, size, bold) {
                    const str = String(s == null ? '' : s);
                    if (!str) return 0;
                    if (typeof cv.textWidth === 'function') {
                        const opts = (bold ? activeTxtOpts.bold : activeTxtOpts.label).left;
                        const w = cv.textWidth(str, size, opts);
                        if (w > 0) return w;
                    }
                    return str.length * size * 0.56;
                };
                const rr = function (x, y, w, h, r, c) { cv.roundRect(x, y, w, h, r, c); };
                const disc = function (cx, cy, r, c) { cv.circle(cx, cy, r, c); };

                const bg = state.bg || bgTheme.BG_DEFAULTS;
                const hasBg = bg.mode !== 'default' && syncActiveBackground();
                if (typeof cv.bgStart === 'function') cv.bgStart();
                if (hasBg && typeof cv.image === 'function') {
                    cv.fillRect(0, 0, 1600, fullH, '#000000');
                    cv.image(bgTheme.BG_SLOT, 0, 0, 1600, fullH);
                    const darkA = bgTheme.darknessAlphaByte(bg.darkness);
                    if (darkA > 0) cv.fillRect(0, 0, 1600, fullH, '#000000' + ALPHA_HEX[darkA]);
                } else {
                    cv.fillRect(0, 0, 1600, fullH, UI_THEME.railBg);
                }
                if (typeof cv.bgEnd === 'function') cv.bgEnd('repeat');

                const pill = relayPillState(state.connected, state.pairNeeded, state.disabled);

                function drawPill(xRight, centerY) {
                    const pW = pill.width;
                    const pH = 30;
                    const pX = xRight - pW;
                    const pY = Math.round(centerY - pH / 2);
                    rr(pX, pY, pW, pH, 15, hasBg ? '#070a10d4' : UI_THEME.livePillBg);
                    cv.strokeRoundRect(pX, pY, pW, pH, 15, 1, UI_THEME.divider);
                    const dotR = 4.5, gap = 7;
                    const lw = measureW(pill.label, pill.fontSize, false);
                    const gx = pX + Math.round((pW - (dotR * 2 + gap + lw)) / 2);
                    disc(gx + dotR, centerY, dotR, pill.dot);
                    txt(pill.label, gx + dotR * 2 + gap, pY + 20, pill.fontSize, '#e6ecf8', false, 'left');
                }

                // Vector nav icons (no font glyphs — car font lacks icon glyphs)
                function drawNavIcon(kind, cx, cy, color) {
                    const lw = 3.2;
                    if (kind === 'terminal') {
                        cv.strokeRoundRect(cx - 15, cy - 11, 30, 22, 5, lw, color);
                        cv.polyline([[cx - 9, cy - 5], [cx - 3, cy], [cx - 9, cy + 5]], lw, color);
                        cv.line(cx + 1, cy + 5, cx + 9, cy + 5, lw, color);
                    } else if (kind === 'sensors') {
                        cv.arc(cx, cy + 3, 12.2, 15.2, 225, 495, color, { round: true });
                        cv.line(cx, cy + 3, cx + 8, cy - 6, lw, color);
                        disc(cx, cy + 3, 3.2, color);
                    } else if (kind === 'settings') {
                        cv.arc(cx, cy, 6, 9.5, 0, 360, color);
                        for (let a = 0; a < 8; a++) {
                            const th = a * Math.PI / 4;
                            cv.line(cx + Math.sin(th) * 11, cy - Math.cos(th) * 11,
                                    cx + Math.sin(th) * 15, cy - Math.cos(th) * 15, lw, color);
                        }
                        disc(cx, cy, 2.6, color);
                    }
                }

                function drawRail() {
                    cv.fillRect(railX, 0, railW, fullH, hasBg ? ST.railGlass : UI_THEME.railBg);
                    // Vertical 3px dark M gradient line on rail right edge (BMW Messages 8.34.7)
                    const edgeX = railX + railW - 3;
                    if (typeof cv.gradientRect === 'function') {
                        cv.gradientRect(edgeX, 0, 3, fullH, M_EDGE_STOPS);
                    } else {
                        cv.fillRect(railX + railW - 1, 0, 1, fullH, UI_THEME.divider);
                    }

                    // Top X7 AI brand mark
                    const bx = railX + 20, by = panelY + 14;
                    rr(bx, by, 48, 42, 11, '#0d1320');
                    cv.strokeRoundRect(bx, by, 48, 42, 11, 1.5, '#2ea8ff66');
                    cv.polyline([[bx + 12, by + 14], [bx + 21, by + 21], [bx + 12, by + 28]], 2.8, '#3fb950');
                    cv.line(bx + 25, by + 28, bx + 36, by + 28, 2.8, '#58a6ff');
                    txt('X7 AI', railX + railW / 2, by + 60, 12, '#aeb6c4', true, 'center');

                    const items = [
                        ['navTerminal', 'terminal', 'Terminal', state.activeView === 'terminal'],
                        ['navSensors', 'sensors', 'Sensors', state.activeView === 'sensors'],
                        ['navSettings', 'settings', 'Settings', state.activeView === 'settings']
                    ];
                    const itemStartY = by + 76;
                    const itemStep = 102;
                    const itemH = 90;
                    for (let i = 0; i < items.length; i++) {
                        const it = items[i];
                        const y = itemStartY + i * itemStep;
                        const active = it[3];
                        const col = active ? '#ffffff' : '#aeb6c4';
                        if (active) {
                            if (it[1] === 'settings' && hasBg) {
                                rr(railX + 7, y, railW - 14, itemH, 18, ST.settingsActiveFill);
                                cv.strokeRoundRect(railX + 7, y, railW - 14, itemH, 18, 1.5, ST.settingsActiveEdge);
                            } else if (hasBg) {
                                rr(railX + 8, y + 4, railW - 16, itemH - 8, 18, ST.navActiveFill);
                            } else {
                                rr(railX + 7, y, railW - 14, itemH, 18, UI_THEME.activePill);
                            }
                        }
                        drawNavIcon(it[1], railX + railW / 2, y + 32, col);
                        txt(it[2], railX + railW / 2, y + 73, UI_TYPE.railLabel.size, col, active, 'center');
                        (function (viewId) {
                            navBtn(it[0], railX, y, railW, itemH, function () {
                                navView(state, viewId);
                                if (viewId === 'settings') ensureBgSettingsAssets();
                                requestRender();
                            }, 18);
                        })(it[1]);
                    }

                    // Bottom Live/Offline/Pair pill (BMW Messages 8.31+ style)
                    const pH = 28;
                    const pW = Math.min(railW - 10, pill.width);
                    const pX = railX + Math.round((railW - pW) / 2);
                    const pY = panelY + panelH - 12 - pH;
                    rr(pX, pY, pW, pH, 14, hasBg ? '#070a10d4' : UI_THEME.livePillBg);
                    cv.strokeRoundRect(pX, pY, pW, pH, 14, 1, UI_THEME.divider);
                    const dotR = 4, gap = 6;
                    const lw = measureW(pill.label, pill.fontSize, false);
                    const gx = Math.round(railX + railW / 2 - (dotR * 2 + gap + lw) / 2);
                    disc(gx + dotR, pY + pH / 2, dotR, pill.dot);
                    txt(pill.label, gx + dotR * 2 + gap, pY + 19, pill.fontSize, '#e6ecf8', false, 'left');
                }

                // Live snapshot for sidebar + Sensors view
                const snap = buildSnapshot(state.rawSignals, Date.now());
                const sensorCards = buildSensorCards(snap);
                const divCol = hasBg ? ST.divider : UI_THEME.divider;

                if (state.activeView === 'terminal') {
                    // 3-column luminance stepping: rail (#11141a) | session col (#191d26) | terminal (#1f2430)
                    const sideW = 324;
                    const termX = left + sideW;
                    const termW = right - termX;
                    const softPad = hasBg ? 12 : 0;
                    const softGap = hasBg ? 14 : 0;

                    const sx = hasBg ? left + softPad : left;
                    const sw = hasBg ? sideW - softPad - Math.round(softGap / 2) : sideW;
                    const sy = hasBg ? panelY + 8 : 0;
                    const sh = hasBg ? panelH - 12 : fullH;

                    const tx = hasBg ? termX + Math.round(softGap / 2) : termX;
                    const tw = hasBg ? (right - tx - 8) : (1600 - termX);
                    const ty = hasBg ? panelY + 8 : 0;
                    const th = hasBg ? panelH - 12 : fullH;

                    if (!hasBg) {
                        cv.fillRect(left, 0, sideW, fullH, UI_THEME.listBg);
                        cv.fillRect(termX, 0, 1600 - termX, fullH, UI_THEME.chatBg);
                        cv.fillRect(termX, 0, 1, fullH, divCol);
                    } else {
                        rr(sx, sy, sw, sh, 22, ST.panelGlass);
                        cv.strokeRoundRect(sx, sy, sw, sh, 22, 1, ST.panelEdge);
                        rr(tx, ty, tw, th, 22, ST.panelGlassStrong);
                        cv.strokeRoundRect(tx, ty, tw, th, 22, 1, ST.panelEdge);
                    }

                    const hdrBottomY = panelY + HEADER_H;
                    // Sidebar header (aligned edge-to-edge with terminal header)
                    txt('R E A D  O N L Y', sx + 24, panelY + 30, 12, '#6eb8ff', true, 'left');
                    txt('X7 AI', sx + 24, panelY + 67, UI_TYPE.title.size, '#ffffff', true, 'left');
                    rr(sx + 24, hdrBottomY - 12, 42, 3, 2, SOFT_THEME.bmwBlue);
                    cv.fillRect(sx, hdrBottomY, sw, 1, divCol);

                    // Sidebar session summary
                    const epName = state.lastEndpoint === 'lan' ? 'Home Wi-Fi' : (state.publicUrl ? 'Internet' : 'Home Wi-Fi');
                    let ry = hdrBottomY + 26;
                    txt('SESSION', sx + 24, ry, 12, UI_THEME.muted, true, 'left');
                    ry += 16;
                    rr(sx + 18, ry, sw - 36, 76, 14, hasBg ? '#ffffff0d' : '#1f2430');
                    cv.strokeRoundRect(sx + 18, ry, sw - 36, 76, 14, 1, divCol);
                    disc(sx + 38, ry + 26, 5, pill.dot);
                    txt(state.statusText, sx + 52, ry + 32, 17, '#e6ecf8', true, 'left');
                    txt(epName + '  ·  v' + APP_VERSION, sx + 34, ry + 58, 14, UI_THEME.muted, false, 'left');

                    // Sidebar quick telemetry glance (taps open Sensors view)
                    ry += 106;
                    txt('SNAPSHOT', sx + 24, ry, 12, UI_THEME.muted, true, 'left');
                    txt(snap.present.length + '/' + SNAPSHOT_KEYS.length, sx + sw - 24, ry, 12, '#6eb8ff', true, 'right');
                    ry += 12;
                    const quickKeys = [
                        { label: 'Speed', val: sensorCards[0].value, unit: sensorCards[0].unit },
                        { label: 'Gear', val: sensorCards[2].value, unit: '' },
                        { label: 'RPM', val: sensorCards[1].value, unit: '' },
                        { label: 'Ambient', val: sensorCards[6].value, unit: sensorCards[6].unit },
                        { label: 'Battery', val: sensorCards[5].value, unit: sensorCards[5].unit },
                        { label: 'Range', val: sensorCards[4].value, unit: sensorCards[4].unit }
                    ];
                    const rowH = 44;
                    for (let qi = 0; qi < quickKeys.length; qi++) {
                        const q = quickKeys[qi];
                        const qy = ry + qi * rowH;
                        if (qy + rowH > bottom - 12) break;
                        txt(q.label, sx + 26, qy + 28, 16, UI_THEME.dim, false, 'left');
                        const vStr = q.unit ? (q.val + ' ' + q.unit) : q.val;
                        txt(vStr, sx + sw - 26, qy + 28, 16, q.val === DASH ? UI_THEME.muted : '#ffffff', true, 'right');
                        if (qi < quickKeys.length - 1) {
                            cv.fillRect(sx + 24, qy + rowH, sw - 48, 1, divCol);
                        }
                    }
                    navBtn('sideSensors', sx + 14, ry, sw - 28, Math.min(quickKeys.length * rowH, bottom - ry - 10), function () {
                        navView(state, 'sensors');
                        requestRender();
                    }, 14);

                    // Terminal panel header (aligned at hdrBottomY)
                    txt('Terminal', tx + 28, panelY + 46, UI_TYPE.sectionTitle.size, '#ffffff', true, 'left');
                    txt('Mac mini relay  ·  ' + (state.connected ? 'streaming' : (state.pairNeeded ? 'pairing code needed' : 'read only bridge')),
                        tx + 28, panelY + 72, UI_TYPE.sub.size, UI_THEME.muted, false, 'left');
                    drawPill(tx + tw - 28, panelY + HEADER_H / 2);
                    cv.fillRect(tx, hdrBottomY, tw, 1, divCol);

                    // Terminal log body
                    const footerH = 44;
                    const bodyTop = hdrBottomY + 1;
                    const bodyBottom = (hasBg ? ty + th : bottom) - footerH;
                    const bodyH = Math.max(80, bodyBottom - bodyTop);
                    const padX = 28;
                    const padY = 18;
                    const fontSize = 21;
                    const lineH = 31;
                    const approxCharW = 11.4;
                    const maxChars = Math.max(24, Math.floor((tw - padX * 2 - 20) / approxCharW));
                    const rows = buildWrappedRows(state.lines, maxChars);
                    const contentH = padY * 2 + rows.length * lineH;
                    state.maxScrollY = Math.max(0, contentH - bodyH);
                    if (state.autoScroll) state.scrollY = state.maxScrollY;
                    else state.scrollY = Math.min(state.maxScrollY, Math.max(0, state.scrollY));

                    if (typeof cv.clip === 'function') cv.clip(tx, bodyTop, tw, bodyH);
                    let y = bodyTop + padY + 21 - state.scrollY;
                    for (let i = 0; i < rows.length; i++) {
                        if (y >= bodyTop - lineH && y <= bodyBottom + lineH) {
                            const row = rows[i];
                            const pColor = ROLE_COLORS[row.role] || ROLE_COLORS.sys;
                            const isBoldPrefix = !row.cont;
                            let prefixW = row.prefix.length * 10.6;
                            const mw = measureW(row.prefix, fontSize, isBoldPrefix);
                            if (mw > 0) prefixW = Math.max(mw + 8, 52);
                            txt(row.prefix, tx + padX, y, fontSize, pColor, isBoldPrefix, 'left');
                            const textColor = row.role === 'sys' ? UI_THEME.muted : UI_THEME.text;
                            txt(row.text, tx + padX + prefixW, y, fontSize, textColor, false, 'left');
                        }
                        y += lineH;
                    }
                    if (typeof cv.noclip === 'function') cv.noclip();

                    // Brief iOS scrollbar indicator
                    if (state.maxScrollY > 0 && Date.now() < state.scrollbarUntil) {
                        const trackH = bodyH - 18;
                        const barH = Math.max(28, Math.round(trackH * (bodyH / contentH)));
                        const barY = bodyTop + 9 + Math.round((trackH - barH) * (state.scrollY / state.maxScrollY));
                        rr(tx + tw - 12, barY, 5, barH, 3, UI_THEME.scrollbar);
                    }

                    // Footer bar (read only)
                    cv.fillRect(tx, bodyBottom, tw, 1, divCol);
                    const leftFoot = state.pairNeeded || (!state.connected && !state.disabled)
                        ? 'READ ONLY  ·  tap to retry pair'
                        : (state.disabled ? 'READ ONLY  ·  disabled on relay' : 'READ ONLY  ·  no keyboard');
                    txt(leftFoot, tx + 28, bodyBottom + 28, 14, UI_THEME.muted, false, 'left');
                    const rightFoot = 'v' + APP_VERSION + '  ·  ' + state.lines.length + '/' + MAX_LINES + (state.autoScroll ? '' : '  [scrolled]');
                    txt(rightFoot, tx + tw - 28, bodyBottom + 28, 14, UI_THEME.muted, false, 'right');

                } else if (state.activeView === 'sensors') {
                    // Sensors snapshot grid view (4 x 2 glass cards)
                    if (!hasBg) cv.fillRect(left, 0, 1600 - left, fullH, UI_THEME.chatBg);
                    const padX = 28;
                    const innerX = left + padX;
                    const innerW = right - left - padX * 2;

                    txt('S E N S O R S', innerX + 2, panelY + 26, 13, '#6eb8ff', true, 'left');
                    txt('Vehicle Snapshot', innerX + 2, panelY + 62, 34, '#ffffff', true, 'left');
                    for (let bi = 0; bi < M_BAR_COLORS.length; bi++) {
                        rr(innerX + 2 + bi * 50, panelY + 72, 44, 4, 2, M_BAR_COLORS[bi]);
                    }
                    txt(snap.present.length + '/' + SNAPSHOT_KEYS.length + ' signals live',
                        innerX + innerW - pill.width - 18, panelY + 54, 15, UI_THEME.dim, false, 'right');
                    drawPill(innerX + innerW, panelY + 48);

                    const cols = 4, rowsN = 2, gapX = 18, gapY = 18;
                    const gridTop = panelY + 96;
                    const gridH = Math.min(panelH - 150, 384);
                    const cardW = Math.floor((innerW - gapX * (cols - 1)) / cols);
                    const cardH = Math.floor((gridH - gapY * (rowsN - 1)) / rowsN);

                    for (let i = 0; i < sensorCards.length; i++) {
                        const c = sensorCards[i];
                        const col = i % cols;
                        const row = Math.floor(i / cols);
                        const cx = innerX + col * (cardW + gapX);
                        const cy = gridTop + row * (cardH + gapY);

                        rr(cx, cy, cardW, cardH, 20, hasBg ? ST.settingsGlass : SOFT_THEME.cardBg);
                        cv.strokeRoundRect(cx, cy, cardW, cardH, 20, 1, c.live ? '#2ea8ff44' : SOFT_THEME.cardEdge);
                        // Subtle colored top accent dot + label
                        disc(cx + 24, cy + 28, 4.5, c.live ? c.accent : '#5a6270');
                        txt(c.label, cx + 38, cy + 33, 13, UI_THEME.dim, true, 'left');
                        // Big value
                        const valSize = c.key === 'tpms' && c.live ? 26 : (c.value.length > 7 ? 32 : 44);
                        txt(c.value, cx + 22, cy + Math.round(cardH * 0.62), valSize,
                            c.live ? '#ffffff' : UI_THEME.muted, true, 'left');
                        if (c.unit && c.live) {
                            const vw = measureW(c.value, valSize, true);
                            txt(c.unit, cx + 22 + vw + 10, cy + Math.round(cardH * 0.62), 18, UI_THEME.dim, false, 'left');
                        }
                        txt(c.sub, cx + 22, cy + cardH - 22, 13, UI_THEME.muted, false, 'left');
                    }

                    // Bottom GPS + read-only strip
                    const footY = gridTop + cardH * 2 + gapY + 30;
                    const gpsTxt = snap.gps && snap.gps.lat !== null && snap.gps.lon !== null
                        ? ('GPS: ' + snap.gps.lat + ', ' + snap.gps.lon + (snap.gps.street ? '  ·  ' + snap.gps.street : ''))
                        : ('GPS: ' + DASH + '  (Positioning / GPSData optional)');
                    txt(gpsTxt, innerX + 4, footY, 14, UI_THEME.muted, false, 'left');
                    txt('READ ONLY  ·  unknown values shown as ' + DASH, innerX + innerW - 4, footY, 14, UI_THEME.muted, false, 'right');

                } else {
                    // Settings view (matches BMW Messages 8.34.7 glass card style)
                    ensureBgSettingsAssets();
                    if (!hasBg) cv.fillRect(left, 0, 1600 - left, fullH, UI_THEME.chatBg);
                    const L = bgTheme.computeSettingsLayout(left, right, panelY, panelH);
                    settingsLayout = L;
                    const curMeta = bgTheme.bgModeMeta(bg.mode);

                    txt('S E T T I N G S', L.cardX + 4, panelY + 26, 13, '#6eb8ff', true, 'left');
                    txt('Settings', L.cardX + 4, panelY + 62, 34, '#ffffff', true, 'left');
                    txt(curMeta.label + ' theme', L.cardX + L.cardW - 8, panelY + 60, 18, '#d6dce8', false, 'right');
                    for (let bi = 0; bi < M_BAR_COLORS.length; bi++) {
                        rr(L.cardX + 4 + bi * 50, panelY + 72, 44, 4, 2, M_BAR_COLORS[bi]);
                    }

                    // Modern BMW glass card
                    rr(L.cardX, L.cardY, L.cardW, L.cardH, 24, hasBg ? ST.settingsGlass : SOFT_THEME.cardBg);
                    cv.strokeRoundRect(L.cardX, L.cardY, L.cardW, L.cardH, 24, 1, SOFT_THEME.cardEdge);
                    // Vertical center divider between Background and Connection panes
                    cv.fillRect(L.divX, L.cardY + 24, 1, L.cardH - 48, divCol);

                    // Left pane: Background (Default / Color + wheel + Darkness / Blur sliders)
                    txt('BACKGROUND', L.cardX + 28, L.cardY + 34, 13, '#6eb8ff', true, 'left');
                    L.tiles.forEach(function (tile) {
                        const selected = bg.mode === tile.id;
                        if (tile.kind === 'default') {
                            rr(tile.x, tile.y, tile.w, tile.h, 14, '#1a1f29');
                            cv.strokeRoundRect(tile.x, tile.y, tile.w, tile.h, 14, selected ? 2.5 : 1.2, selected ? '#3ea6ff' : '#ffffff26');
                            // Subtle mini 3-column preview inside Default tile
                            rr(tile.x + 12, tile.y + 14, 22, tile.h - 28, 4, UI_THEME.railBg);
                            rr(tile.x + 38, tile.y + 14, 58, tile.h - 28, 4, UI_THEME.listBg);
                            rr(tile.x + 100, tile.y + 14, tile.w - 112, tile.h - 28, 4, UI_THEME.chatBg);
                        } else {
                            if (bgColorTileReady && typeof cv.image === 'function') {
                                cv.image(bgTheme.BG_COLOR_TILE_SLOT, tile.x, tile.y, tile.w, tile.h);
                            } else {
                                rr(tile.x, tile.y, tile.w, tile.h, 14, '#244890');
                            }
                            cv.strokeRoundRect(tile.x, tile.y, tile.w, tile.h, 14, selected ? 3 : 1, selected ? '#3ea6ff' : '#ffffff20');
                        }
                        if (selected) {
                            const bx = tile.x + tile.w - 18, by = tile.y + 18;
                            disc(bx, by, 12, '#1c8fff');
                            cv.polyline([[bx - 5, by + 0.5], [bx - 1.5, by + 4], [bx + 5.5, by - 4]], 2.4, '#ffffff');
                        }
                        txt(tile.label, tile.x + tile.w / 2, tile.y + tile.h + 22, 15,
                            selected ? '#ffffff' : '#c9d1df', selected, 'center');
                        navBtn('bgTile_' + tile.id, tile.x, tile.y, tile.w, tile.h + 26, function () {
                            setBgSettings({ mode: tile.id }, true);
                        }, 14);
                    });

                    cv.fillRect(L.cardX + 28, L.dividerY, L.leftPaneW - 56, 1, divCol);

                    // Interactive HSV color wheel
                    const W = L.wheel;
                    if (bgWheelReady && typeof cv.image === 'function') {
                        cv.image(bgTheme.BG_WHEEL_SLOT, W.x, W.y, W.size, W.size);
                    } else {
                        rr(W.x, W.y, W.size, W.size, Math.round(W.size / 2), '#242b38');
                    }
                    const wPt = bgTheme.wheelPointForColor(bg.color, W.r - 6);
                    disc(W.cx + wPt.x, W.cy + wPt.y, 10, '#ffffff');
                    disc(W.cx + wPt.x, W.cy + wPt.y, 7, bg.color);
                    txt('Custom color', W.cx, W.y + W.size + 22, 14, '#d6dce8', true, 'center');

                    // Thin BMW blue Darkness and Blur sliders
                    function drawSlider(sl, label, pct) {
                        txt(label, sl.x, sl.y - 16, 13, '#c9d1df', true, 'left');
                        txt(pct + '%', sl.x + sl.w, sl.y - 16, 15, '#ffffff', true, 'right');
                        const trackH = 6;
                        const fillW = Math.round(sl.w * Math.max(0, Math.min(100, pct)) / 100);
                        rr(sl.x, sl.y - trackH / 2, sl.w, trackH, 3, ST.sliderTrackBg);
                        if (fillW > 0) rr(sl.x, sl.y - trackH / 2, Math.max(6, fillW), trackH, 3, ST.bmwBlueTrack);
                        const tx = sl.x + fillW;
                        rr(tx - 7, sl.y - 13, 14, 26, 5, '#ffffff');
                        cv.strokeRoundRect(tx - 7, sl.y - 13, 14, 26, 5, 1.5, '#1b6fc2');
                    }
                    drawSlider(L.darknessSlider, 'DARKNESS', bg.darkness);
                    drawSlider(L.blurSlider, 'BLUR', bg.blur);
                    txt('Live preview behind panel. Photos omitted in v0.1.0.', L.darknessSlider.x, L.captionY, 12, UI_THEME.muted, false, 'left');

                    // Right pane: Connection, Pairing, Version, Read-Only
                    const rx = L.rightPaneX;
                    const rw = L.rightPaneW;
                    txt('CONNECTION & APP', rx, L.cardY + 34, 13, '#6eb8ff', true, 'left');

                    const connRows = [
                        ['Relay status', state.connected ? 'Live' : (state.disabled ? 'Disabled' : (state.pairNeeded ? 'Pair needed' : 'Offline')), pill.dot],
                        ['Pairing', state.token ? 'Paired (scoped token)' : (state.pairCode ? 'Code set, ready' : 'Code needed'), state.token ? UI_THEME.liveDot : UI_THEME.pairDot],
                        ['Endpoint', state.lastEndpoint === 'lan' ? 'Home Wi-Fi (LAN)' : (state.publicUrl ? 'Internet (HTTPS)' : 'Home Wi-Fi (LAN)'), '#aeb6c4'],
                        ['Mode', 'Read only (no keyboard)', '#58a6ff'],
                        ['Version', 'X7 AI ' + APP_VERSION, '#e6edf3']
                    ];
                    let cy = L.cardY + 50;
                    const sRowH = 38;
                    for (let ri = 0; ri < connRows.length; ri++) {
                        const row = connRows[ri];
                        txt(row[0], rx, cy + 24, 15, UI_THEME.dim, false, 'left');
                        disc(rx + rw - measureW(row[1], 15, true) - 14, cy + 19, 4, row[2]);
                        txt(row[1], rx + rw, cy + 24, 15, '#ffffff', true, 'right');
                        cv.fillRect(rx, cy + sRowH, rw, 1, divCol);
                        cy += sRowH;
                    }

                    // Interactive Pair Code field (opens glass numeric keypad overlay)
                    const pfY = cy + 14;
                    const pfH = 58;
                    rr(rx, pfY, rw, pfH, 12, '#101826d4');
                    cv.strokeRoundRect(rx, pfY, rw, pfH, 12, 1.2, state.token ? divCol : '#2ea8ff66');
                    txt('PAIR CODE', rx + 16, pfY + 21, 11, '#6eb8ff', true, 'left');
                    const pairValText = state.pairCode
                        ? formatPairCode(state.pairCode)
                        : (state.token ? 'Paired \u2014 tap to re-pair' : 'Tap to enter 8-digit code');
                    const pairValColor = state.pairCode ? '#ffffff' : (state.token ? '#aeb6c4' : '#e6ecf8');
                    txt(pairValText, rx + 16, pfY + 45, 16, pairValColor, !!state.pairCode, 'left');
                    const pfBadge = state.token ? 'Change' : 'Enter';
                    txt(pfBadge, rx + rw - 32, pfY + 35, 14, '#6eb8ff', true, 'right');
                    cv.polyline([[rx + rw - 24, pfY + 25], [rx + rw - 18, pfY + 30], [rx + rw - 24, pfY + 35]], 2.0, '#6eb8ff');
                    navBtn('setPairField', rx, pfY, rw, pfH, function () {
                        bgControlDrag = null;
                        state.keypad = openKeypad(state.keypad, state.pairCode);
                        requestRender();
                    }, 12);

                    // Real action buttons
                    const btnY = L.cardY + L.cardH - 54;
                    const btnW = 166;
                    rr(rx, btnY, btnW, 38, 19, '#123866');
                    cv.strokeRoundRect(rx, btnY, btnW, 38, 19, 1.2, '#2ea8ff88');
                    txt('Retry Pair', rx + btnW / 2, btnY + 25, 15, '#ffffff', true, 'center');
                    navBtn('setRetryPair', rx, btnY, btnW, 38, function () {
                        if (!state.token && sanitizePairCode(state.pairCode).length !== PAIR_CODE_LEN) {
                            bgControlDrag = null;
                            state.keypad = openKeypad(state.keypad, state.pairCode);
                            requestRender();
                            return;
                        }
                        setNote('Retrying pair...');
                        sysLine('retrying pair...');
                        requestRender();
                        tryPair().then(function (r) {
                            if (r && r.ok) return pollOnce();
                        }).catch(function () {});
                    }, 19);

                    const clearX = rx + btnW + 14;
                    rr(clearX, btnY, 136, 38, 19, '#1b2230d4');
                    cv.strokeRoundRect(clearX, btnY, 136, 38, 19, 1, SOFT_THEME.cardEdge);
                    txt('Clear Log', clearX + 68, btnY + 25, 15, '#d6dce8', true, 'center');
                    navBtn('setClearLog', clearX, btnY, 136, 38, function () {
                        state.lines = appendLines([], { id: null, role: 'sys', text: 'log cleared (read only)', ts: Math.floor(Date.now() / 1000) }, MAX_LINES);
                        state.scrollY = 0;
                        saveState(ctx.settings, state);
                        setNote('Terminal log cleared.');
                        requestRender();
                    }, 19);

                    // Footer status line matching BMW Messages
                    const showNote = state.note && Date.now() < state.noteUntil;
                    const epLbl = state.lastEndpoint === 'lan' ? 'Home Wi-Fi' : 'Internet';
                    const footStatus = showNote
                        ? state.note
                        : ('Relay: ' + (state.connected ? 'Live' : 'Offline') + '  |  ' + epLbl + '  |  Lines: ' + state.lines.length + '/' + MAX_LINES + '  |  X7 AI ' + APP_VERSION);
                    txt(footStatus, L.cardX + 4, L.footerY + 4, 14, showNote ? '#e6ecf8' : '#b8c2d2', false, 'left');
                }

                drawRail();

                // Glass iOS-style numeric keypad overlay (Settings > Pair Code)
                if (state.activeView === 'settings' && state.keypad && state.keypad.open) {
                    const kp = state.keypad;
                    const K = computeKeypadLayout(left, right, panelY, panelH);

                    // Dimmed backdrop covering full viewport
                    cv.fillRect(0, 0, 1600, fullH, '#04070c8f');

                    // Subtle frosted dark glass modal panel
                    rr(K.modalX, K.modalY, K.modalW, K.modalH, 28, '#0e1522ec');
                    cv.strokeRoundRect(K.modalX, K.modalY, K.modalW, K.modalH, 28, 1.2, '#ffffff38');

                    // Header title + status/error subtitle
                    txt('Enter Pair Code', K.cx, K.titleY, 22, '#ffffff', true, 'center');
                    let subText = '8-digit code from Mac mini';
                    let subColor = UI_THEME.dim;
                    if (kp.busy) {
                        subText = 'Pairing on LAN\u2026';
                        subColor = '#6eb8ff';
                    } else if (kp.error) {
                        subText = kp.error;
                        subColor = '#ff6961';
                    }
                    txt(subText, K.cx, K.subY, 14, subColor, !!kp.error, 'center');

                    // 8-digit code slots (4 + 4 group)
                    const activeIdx = kp.code.length < PAIR_CODE_LEN ? kp.code.length : -1;
                    for (let si = 0; si < K.slots.length; si++) {
                        const sl = K.slots[si];
                        const ch = si < kp.code.length ? kp.code[si] : '';
                        const isCur = (si === activeIdx && !kp.busy);
                        const slotFill = kp.error ? '#2a1216d9' : (ch ? '#182438e6' : '#080c14cc');
                        const slotEdge = kp.error ? '#ff453a88' : (isCur ? '#2ea8ff' : (ch ? '#ffffff30' : '#ffffff1c'));
                        rr(sl.x, sl.y, sl.w, sl.h, 12, slotFill);
                        cv.strokeRoundRect(sl.x, sl.y, sl.w, sl.h, 12, isCur ? 2 : 1, slotEdge);
                        if (ch) {
                            txt(ch, sl.x + sl.w / 2, sl.y + Math.round(sl.h * 0.68), 26, '#ffffff', true, 'center');
                        } else if (isCur) {
                            cv.fillRect(sl.x + sl.w / 2 - 7, sl.y + sl.h - 10, 14, 2, '#2ea8ff');
                        }
                    }

                    // 3x4 iOS numeric grid
                    for (let ki = 0; ki < K.keys.length; ki++) {
                        const key = K.keys[ki];
                        if (key.kind === 'digit') {
                            rr(key.x, key.y, key.w, key.h, 14, '#ffffff1a');
                            cv.strokeRoundRect(key.x, key.y, key.w, key.h, 14, 1, '#ffffff16');
                            txt(key.label, key.x + key.w / 2, key.y + Math.round(key.h * 0.66), 26, '#ffffff', true, 'center');
                            (function (digitVal) {
                                navBtn('kp_d_' + digitVal, key.x, key.y, key.w, key.h, function () {
                                    state.keypad = keypadPressDigit(state.keypad, digitVal);
                                    requestRender();
                                }, 14);
                            })(key.id);
                        } else if (key.kind === 'cancel') {
                            rr(key.x, key.y, key.w, key.h, 14, '#ffffff0d');
                            cv.strokeRoundRect(key.x, key.y, key.w, key.h, 14, 1, '#ffffff14');
                            txt('Cancel', key.x + key.w / 2, key.y + Math.round(key.h * 0.62), 17, '#c9d1df', true, 'center');
                            navBtn('kp_cancel', key.x, key.y, key.w, key.h, function () {
                                state.keypad = closeKeypad(state.keypad);
                                requestRender();
                            }, 14);
                        } else if (key.kind === 'del') {
                            const hasChars = kp.code.length > 0;
                            rr(key.x, key.y, key.w, key.h, 14, '#ffffff0d');
                            cv.strokeRoundRect(key.x, key.y, key.w, key.h, 14, 1, '#ffffff14');
                            // Vector iOS backspace outline icon
                            const bx = key.x + key.w / 2;
                            const by = key.y + key.h / 2;
                            const col = hasChars ? '#e6edf3' : '#6e7681';
                            cv.polyline([
                                [bx - 13, by],
                                [bx - 5, by - 9],
                                [bx + 12, by - 9],
                                [bx + 12, by + 9],
                                [bx - 5, by + 9],
                                [bx - 13, by]
                            ], 2.2, col);
                            cv.line(bx - 1, by - 4, bx + 7, by + 4, 2.2, col);
                            cv.line(bx + 7, by - 4, bx - 1, by + 4, 2.2, col);
                            navBtn('kp_del', key.x, key.y, key.w, key.h, function () {
                                state.keypad = keypadDelete(state.keypad);
                                requestRender();
                            }, 14);
                        }
                    }

                    // Primary Pair button (enabled only when 8 digits entered)
                    const canPair = keypadCanPair(kp);
                    const pb = K.pairBtn;
                    const pairFill = kp.busy ? '#1b4f82' : (canPair ? '#0a84ff' : '#2c334299');
                    const pairEdge = canPair ? '#58b4ffaa' : '#ffffff14';
                    const pairTextCol = (canPair || kp.busy) ? '#ffffff' : '#6e7681';
                    rr(pb.x, pb.y, pb.w, pb.h, Math.round(pb.h / 2), pairFill);
                    cv.strokeRoundRect(pb.x, pb.y, pb.w, pb.h, Math.round(pb.h / 2), 1, pairEdge);
                    const pairLabel = kp.busy ? 'Pairing\u2026' : 'Pair';
                    txt(pairLabel, pb.x + pb.w / 2, pb.y + Math.round(pb.h * 0.64), 18, pairTextCol, true, 'center');
                    if (canPair) {
                        navBtn('kp_pair', pb.x, pb.y, pb.w, pb.h, function () {
                            if (!keypadCanPair(state.keypad)) return;
                            const entered = sanitizePairCode(state.keypad.code);
                            state.pairCode = savePairCode(ctx.settings, entered);
                            state.keypad = keypadSetPairing(state.keypad, true);
                            requestRender();
                            tryPair(entered).then(function (res) {
                                const ok = !!(res && res.ok);
                                const status = res ? res.status : 0;
                                state.keypad = keypadApplyPairResult(state.keypad, ok, status);
                                if (ok) {
                                    setNote('Paired with Mac mini relay.');
                                    requestRender();
                                    return pollOnce();
                                }
                                requestRender();
                            }).catch(function () {
                                state.keypad = keypadApplyPairResult(state.keypad, false, 0);
                                requestRender();
                            });
                        }, Math.round(pb.h / 2));
                    }
                }

                return cv;
            }

            function requestRender() {
                if (!pageVisible || renderQueued) return;
                renderQueued = true;
                setTimeout(safe('render', function () {
                    renderQueued = false;
                    if (!pageVisible) return;
                    const frame = draw();
                    if (ctx.ui && typeof ctx.ui.image === 'function') {
                        ctx.ui.image('MAIN_GFX', frame);
                    }
                }), 0);
            }

            async function sendReport(commandId, snap) {
                if (!state.token) return false;
                const order = endpointOrder(state.publicUrl, DEFAULT_LAN_URL, state.lastEndpoint);
                for (let i = 0; i < order.length; i++) {
                    try {
                        await httpJson('POST', order[i].url, '/x7report', {
                            token: state.token,
                            body: { commandId: commandId, snapshot: snap, version: APP_VERSION },
                            timeoutMs: 6000
                        });
                        state.lastEndpoint = order[i].name;
                        state.lastReportTs = Date.now();
                        saveState(ctx.settings, state);
                        return true;
                    } catch (e) {}
                }
                return false;
            }

            async function tryPair(overrideCode) {
                let code = '';
                if (overrideCode !== undefined) {
                    code = sanitizePairCode(overrideCode);
                    state.pairCode = code;
                } else {
                    const fresh = loadState(ctx.settings);
                    if (fresh.pairCode) state.pairCode = sanitizePairCode(fresh.pairCode);
                    code = sanitizePairCode(state.pairCode);
                }
                const headers = code ? { 'X-Pair-Code': code } : {};
                try {
                    const res = await httpJson('GET', DEFAULT_LAN_URL, '/x7pair', {
                        headers: headers,
                        timeoutMs: 3500
                    });
                    const data = res && res.data;
                    if (!data || !data.token) {
                        state.statusText = 'pair bad reply';
                        state.connected = false;
                        return { ok: false, status: 502 };
                    }
                    state.token = String(data.token);
                    if (typeof data.public_url === 'string' && data.public_url.indexOf('https://') === 0) {
                        state.publicUrl = data.public_url.replace(/\/+$/, '');
                    }
                    state.pairCode = savePairCode(ctx.settings, '');
                    state.pairNeeded = false;
                    state.disabled = false;
                    state.lastEndpoint = 'lan';
                    saveState(ctx.settings, state);
                    sysLine('paired with Mac mini relay');
                    return { ok: true, status: 200 };
                } catch (e) {
                    state.connected = false;
                    const status = (e && e.status) ? e.status : 0;
                    if (status === 403) {
                        if (!state.pairNeeded) sysLine(code ? 'wrong pairing code' : 'pairing code needed (open Settings > Pair Code)');
                        state.pairNeeded = true;
                        state.statusText = code ? 'wrong code' : 'pairing code needed';
                    } else if (status === 503) {
                        if (!state.disabled) sysLine('x7 relay disabled (kill switch active)');
                        state.disabled = true;
                        state.statusText = 'disabled';
                    } else if (status === 429) {
                        state.statusText = 'rate limited';
                    } else {
                        state.statusText = 'offline (no LAN pair)';
                    }
                    return { ok: false, status: status };
                }
            }

            async function pollOnce() {
                if (!pageVisible || pollBusy) return;
                pollBusy = true;
                try {
                    if (!state.token) {
                        const paired = await tryPair();
                        if (!paired || !paired.ok) { requestRender(); return; }
                    }
                    const order = endpointOrder(state.publicUrl, DEFAULT_LAN_URL, state.lastEndpoint);
                    let got = null;
                    let lastErr = null;
                    for (let i = 0; i < order.length; i++) {
                        try {
                            const path = '/x7poll?since=' + encodeURIComponent(String(state.lastId)) +
                                '&v=' + encodeURIComponent(APP_VERSION);
                            const res = await httpJson('GET', order[i].url, path, {
                                token: state.token,
                                timeoutMs: 3500
                            });
                            got = res.data;
                            state.lastEndpoint = order[i].name;
                            break;
                        } catch (e) {
                            lastErr = e;
                            if (e && (e.status === 401 || e.status === 503)) break;
                        }
                    }
                    if (!got) {
                        state.connected = false;
                        if (lastErr && lastErr.status === 503) {
                            if (!state.disabled) sysLine('x7 relay disabled (kill switch active)');
                            state.disabled = true;
                            state.statusText = 'disabled';
                        } else if (lastErr && lastErr.status === 401) {
                            state.token = '';
                            state.pairNeeded = true;
                            state.statusText = 'pairing code needed';
                            sysLine('token rejected; pairing code needed');
                        } else {
                            state.statusText = 'offline';
                        }
                        requestRender();
                        return;
                    }

                    const wasConnected = state.connected;
                    state.connected = true;
                    state.disabled = false;
                    state.pairNeeded = false;
                    state.statusText = 'connected';
                    if (!wasConnected) {
                        log.info('x7ai connected via ' + state.lastEndpoint);
                    }

                    const items = Array.isArray(got.items) ? got.items : [];
                    if (items.length) {
                        const applied = applyQueueItems(state, items, MAX_LINES);
                        state.lines = applied.state.lines;
                        state.lastId = applied.state.lastId;
                        saveState(ctx.settings, state);
                        if (state.autoScroll) state.scrollY = state.maxScrollY;
                        for (let pi = 0; pi < applied.probes.length; pi++) {
                            const pr = applied.probes[pi];
                            const snap = buildSnapshot(state.rawSignals, Date.now());
                            sysLine(formatSnapshotSummary(snap));
                            const ok = await sendReport(pr.id, snap);
                            if (!ok) sysLine('probe #' + pr.id + ' report upload failed');
                        }
                    }
                    requestRender();
                } catch (e) {
                    state.connected = false;
                    state.statusText = 'offline';
                    log.error('x7ai poll error: ' + String(e && e.message || e));
                    requestRender();
                } finally {
                    pollBusy = false;
                }
            }

            function startPolling() {
                if (pollTimer) return;
                pollTimer = setInterval(safe('poll', function () { pollOnce(); }), POLL_INTERVAL_MS);
                if (pollTimer && typeof pollTimer.unref === 'function') pollTimer.unref();
            }
            function stopPolling() {
                if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
            }

            // Touch handling: Settings wheel/sliders + Terminal scroll/retry pair
            let touchStartY = null;
            let startScrollY = 0;
            let touchMoved = false;
            if (typeof ctx.onTouch === 'function') {
                ctx.onTouch(safe('onTouch', function (phase, x, y) {
                    if (phase === 4) {
                        bgControlDrag = null;
                        touchStartY = null;
                        touchMoved = false;
                        return false;
                    }
                    if (state.activeView === 'settings' && state.keypad && state.keypad.open) {
                        bgControlDrag = null;
                        return false;
                    }
                    if (state.activeView === 'settings' && settingsLayout) {
                        const L = settingsLayout;
                        const applyBgDrag = function (kind, px, py, saveNow) {
                            if (kind === 'wheel') {
                                const hex = bgTheme.wheelColorAtPoint(px - L.wheel.cx, py - L.wheel.cy, L.wheel.r - 4);
                                setBgSettings({ mode: 'color', color: hex }, saveNow);
                            } else if (kind === 'darkness') {
                                setBgSettings({ darkness: bgTheme.sliderPercentAtX(px, L.darknessSlider) }, saveNow);
                            } else if (kind === 'blur') {
                                setBgSettings({ blur: bgTheme.sliderPercentAtX(px, L.blurSlider) }, saveNow);
                            }
                        };
                        if (phase === 1) {
                            if (Math.hypot(x - L.wheel.cx, y - L.wheel.cy) <= L.wheel.r + 12) {
                                bgControlDrag = 'wheel';
                                applyBgDrag('wheel', x, y, false);
                                return true;
                            }
                            if (x >= L.darknessSlider.x - 16 && x <= L.darknessSlider.x + L.darknessSlider.w + 16 &&
                                y >= L.darknessSlider.hitTop && y <= L.darknessSlider.hitTop + L.darknessSlider.hitH) {
                                bgControlDrag = 'darkness';
                                applyBgDrag('darkness', x, y, false);
                                return true;
                            }
                            if (x >= L.blurSlider.x - 16 && x <= L.blurSlider.x + L.blurSlider.w + 16 &&
                                y >= L.blurSlider.hitTop && y <= L.blurSlider.hitTop + L.blurSlider.hitH) {
                                bgControlDrag = 'blur';
                                applyBgDrag('blur', x, y, false);
                                return true;
                            }
                            return false;
                        }
                        if (phase === 2 && bgControlDrag) {
                            applyBgDrag(bgControlDrag, x, y, false);
                            return true;
                        }
                        if (phase === 3 && bgControlDrag) {
                            const kind = bgControlDrag;
                            bgControlDrag = null;
                            applyBgDrag(kind, x, y, true);
                            return true;
                        }
                        return false;
                    }

                    if (state.activeView !== 'terminal' || x < NAV_RAIL_W + 324) {
                        return false;
                    }
                    if (phase === 1) {
                        touchStartY = y;
                        startScrollY = state.scrollY;
                        touchMoved = false;
                        return false;
                    }
                    if (phase === 2 && touchStartY !== null) {
                        const dy = y - touchStartY;
                        if (Math.abs(dy) > 12) {
                            touchMoved = true;
                            const next = Math.min(state.maxScrollY, Math.max(0, startScrollY - dy));
                            state.scrollY = next;
                            state.autoScroll = (state.maxScrollY - next) < 12;
                            state.scrollbarUntil = Date.now() + 900;
                            requestRender();
                            return true;
                        }
                    }
                    if (phase === 3) {
                        const wasTap = touchStartY !== null && !touchMoved;
                        touchStartY = null;
                        if (wasTap && (state.pairNeeded || !state.connected)) {
                            sysLine('retrying pair...');
                            requestRender();
                            tryPair().then(function () { return pollOnce(); }).catch(function () {});
                            return true;
                        }
                        return touchMoved;
                    }
                    return false;
                }));
            }
            if (typeof ctx.onScroll === 'function') {
                ctx.onScroll(safe('onScroll', function (dy) {
                    if (state.activeView !== 'terminal') return false;
                    const next = Math.min(state.maxScrollY, Math.max(0, state.scrollY - dy));
                    state.scrollY = next;
                    state.autoScroll = (state.maxScrollY - next) < 12;
                    state.scrollbarUntil = Date.now() + 900;
                    requestRender();
                    return true;
                }));
            }
            if (typeof ctx.onLayout === 'function') ctx.onLayout(safe('onLayout', requestRender));
            if (ctx.ui && typeof ctx.ui.onVisible === 'function') {
                ctx.ui.onVisible(safe('onVisible', function (name, on) {
                    if (name !== 'MAIN') return;
                    pageVisible = !!on;
                    if (pageVisible) {
                        requestRender();
                        startPolling();
                        pollOnce();
                    } else {
                        stopPolling();
                    }
                }));
            }
            if (ctx.ui && typeof ctx.ui.onFocus === 'function') {
                ctx.ui.onFocus(safe('onFocus', function (name, on) {
                    if (name === 'MAIN' && on && pageVisible) requestRender();
                }));
            }

            requestRender();
            startPolling();
            pollOnce();
        }
    });
}

if (typeof module !== 'undefined') {
    module.exports = {
        APP_VERSION,
        MAX_LINES,
        POLL_INTERVAL_MS,
        DEFAULT_LAN_URL,
        NAV_RAIL_W,
        HEADER_H,
        PAIR_CODE_LEN,
        VIEWS,
        SETTINGS_KEYS,
        ROLE_COLORS,
        THEME,
        UI_THEME,
        UI_TYPE,
        SOFT_THEME,
        M_EDGE_STOPS,
        M_BAR_COLORS,
        SIGNAL_DEFS,
        SNAPSHOT_KEYS,
        DASH,
        bgTheme,
        makeTxtOpts,
        railLayout,
        relayPillState,
        validView,
        navView,
        backAction,
        sanitizePairCode,
        createKeypadState,
        openKeypad,
        closeKeypad,
        keypadPressDigit,
        keypadDelete,
        keypadCanPair,
        keypadSetPairing,
        keypadApplyPairResult,
        formatPairCode,
        savePairCode,
        computeKeypadLayout,
        formatSensorValue,
        buildSensorCards,
        validRole,
        cleanText,
        decodeSpeed,
        decodeGear,
        decodeRpm,
        decodeTemps,
        decodeRangeOdo,
        decodeAmbient,
        decodeBattery,
        decodeTpms,
        parseCoordinates,
        parseHeadingDeg,
        parseStreetName,
        parseGpsCanFix,
        decodeGps,
        buildSnapshot,
        formatSnapshotSummary,
        appendLines,
        applyQueueItems,
        wrapTerminalLine,
        buildWrappedRows,
        endpointOrder,
        loadState,
        saveState,
        httpJson
    };
}
