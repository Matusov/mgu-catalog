'use strict';
/* X7 AI 0.2.1 — Read-only terminal bridge & Node system scan for BMW iDrive 7.
 *
 * Minimal proven SOME/IP manifest only (Vehicle2, VehicleInformation,
 * Positioning, GPSData); read-only probe reports watched signals, and
 * allowlisted read-only Node scan reports host identity, filesystem metadata,
 * proc summary, network/lease info, signals, logs, and fixed execFile checks.
 *
 * UI aligned to BMW Messages 8.34.7 standards:
 * - Flush-left 88px nav rail (railX=0) with X7 AI mark, Terminal / Status /
 *   Settings vector icon items, 3px vertical dark M gradient right edge, and
 *   dark rounded Live/Offline/Pair status pill.
 * - 3-column luminance stepping in Default mode (#11141a / #191d26 / #1f2430),
 *   soft dark-tinted floating glass panels over atmospheric Color mode.
 * - OFL Inter font registration (msg_med / msg_bold) via kit/fonts + kit/pack
 *   with clean kit font fallback.
 * - Terminal view: compact status summary sidebar + main glass terminal
 *   (you> blue, x7> green, sys> grey, auto-scroll, touch/knob scroll, read-only).
 * - Status view: Messages-style dark glass panel showing live relay state,
 *   access mode, relay host (no token), queue id, last command/result, signals,
 *   WiFi/lease info, version, and kill switch note.
 * - Settings view: BMW Messages-style glass card with Default/Color background
 *   tiles, interactive HSV color wheel, Darkness/Blur sliders, connection &
 *   pairing status, tappable Pair Code field with glass iOS-style numeric
 *   keypad overlay (8 digits, delete, Cancel, Pair), version, read-only badge,
 *   Retry Pair, and Clear Log.
 * - No text keyboard, no vehicle write commands, no seat/climate/door controls,
 *   no arbitrary relay shell commands.
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const pathMod = require('path');
const dns = require('dns');
const net = require('net');
let osMod = null;
try { osMod = require('os'); } catch (e) { osMod = null; }
let childProcessMod = null;
try { childProcessMod = require('child_process'); } catch (e) { childProcessMod = null; }
const bgTheme = require('./bg-theme');

const APP_VERSION = '0.2.1';
const MAX_LINES = 50;
const POLL_INTERVAL_MS = 3000;
const DEFAULT_LAN_URL = 'http://192.168.1.58:8791';
const LAN_URL_CANDIDATES = [
    DEFAULT_LAN_URL,
    'http://Alexs-Mac-mini.local:8791',
    'http://192.168.1.177:8791'
];
const PAIR_TIMEOUT_MS = 2500;
const NAV_RAIL_W = 88;
const HEADER_H = 88;
const PAIR_CODE_LEN = 8;
const VIEWS = ['terminal', 'status', 'settings'];
const SCAN_PROFILES = ['basic', 'full'];
const SCAN_TIMEOUT_MS = 10000;
const SCAN_MAX_REPORT_BYTES = 240 * 1024;
const SCAN_EXEC_TIMEOUT_MS = 1500;
const SCAN_EXEC_OUT_CAP = 4096;
const SCAN_LOG_TAIL_CAP = 8192;
const SCAN_FS_ROOTS = ['/', '/run', '/proc', '/sys/class/net', '/var/opt/public/oap'];
const SCAN_KEYWORD_TERMS = [
    'seat', 'coding', 'mgu', 'store', 'wifi', 'wlan', 'carplay', 'log',
    'systemd', 'service', 'deploy', 'updater', 'uplink', 'render', 'vsomeip', 'someip'
];
const SCAN_KEYWORD_ROOTS = [
    '/etc/systemd', '/run/systemd', '/lib/systemd', '/var/opt/public/oap',
    '/etc', '/run', '/var', '/opt', '/usr', '/'
];
const SCAN_KEYWORD_SKIP_PREFIXES = ['/proc', '/sys', '/dev'];
const SCAN_KEYWORD_MAX_DEPTH = 5;
const SCAN_KEYWORD_MAX_VISITED = 15000;
const SCAN_KEYWORD_MAX_ENTRIES = 700;
const SCAN_KEYWORD_MAX_PER_KEYWORD = 100;
const SCAN_SERVICE_ROOTS = ['/lib/systemd', '/etc/systemd', '/run/systemd'];
const SCAN_SERVICE_MAX_DEPTH = 4;
const SCAN_SERVICE_MAX_UNITS = 300;
const SCAN_FULL_FS_MAX_ENTRIES = 1200;
const SCAN_FULL_PROC_MAX_ENTRIES = 400;
const SCAN_FULL_LISTEN_MAX = 300;
const SCAN_FULL_LOG_FILES_MAX = 300;
const LEASE_PATH = '/run/mgu-uplink/lease.json';
const ALLOWED_VERSION_PATHS = ['/etc/os-release', '/proc/version'];
const ALLOWED_LOG_PATHS = [
    '/run/mgu-uplink/uplink.log',
    '/run/mgu-uplink/mgu-uplink.log',
    '/var/opt/public/oap/store.log',
    '/var/opt/public/oap/kit.log'
];
const ALLOWED_EXEC_COMMANDS = [
    { id: 'id', cmd: 'id', file: 'id', args: [], profiles: ['basic', 'full'] },
    { id: 'uname', cmd: 'uname -a', file: 'uname', args: ['-a'], profiles: ['basic', 'full'] },
    { id: 'df', cmd: 'df -h', file: 'df', args: ['-h'], profiles: ['basic', 'full'] },
    { id: 'mount', cmd: 'mount', file: 'mount', args: [], profiles: ['full'] },
    { id: 'ps', cmd: 'ps', file: 'ps', args: [], profiles: ['full'] },
    { id: 'ip_addr', cmd: 'ip addr', file: 'ip', args: ['addr'], profiles: ['basic', 'full'] },
    { id: 'ss_tln', cmd: 'ss -tln', file: 'ss', args: ['-tln'], profiles: ['full'] },
    { id: 'netstat_tln', cmd: 'netstat -tln', file: 'netstat', args: ['-tln'], profiles: ['full'] }
];

const SETTINGS_KEYS = {
    lines: 'x7_lines',
    lastId: 'x7_last_id',
    token: 'x7_token',
    publicUrl: 'x7_public_url',
    lanUrl: 'x7_lan_url',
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
    if (v === 'sensors') return 'status';
    return VIEWS.indexOf(v) >= 0 ? v : 'terminal';
}

function navView(state, nextView) {
    let target = String(nextView || '').trim().toLowerCase();
    if (target === 'sensors') target = 'status';
    const cur = validView(state && state.activeView);
    if (VIEWS.indexOf(target) < 0) return cur;
    if (state && typeof state === 'object') state.activeView = target;
    return target;
}

function backAction(state) {
    if (state && state.keypad && state.keypad.open) return 'closeKeypad';
    const cur = validView(state && state.activeView);
    if (cur === 'settings' || cur === 'status') return 'terminal';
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

const SNAPSHOT_KEYS = ['speed', 'gear', 'gps'];

function buildSnapshot(rawSignals, nowMs) {
    const src = rawSignals && typeof rawSignals === 'object' ? rawSignals : {};
    const ts = typeof nowMs === 'number' && isFinite(nowMs) ? nowMs : Date.now();
    const has = function (k) { return src[k] !== undefined && src[k] !== null; };

    const present = [];
    const missing = [];
    const raw = {};
    const scales = {};
    const available = [];

    for (let i = 0; i < SIGNAL_DEFS.length; i++) {
        const d = SIGNAL_DEFS[i];
        if (!d.snapshotGroup) scales[d.key] = d.scale;
        available.push({
            key: d.key,
            iface: d.iface,
            fields: d.fields.slice(),
            present: has(d.key)
        });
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
        gps: (has('gps') || has('gpsCan')) ? decodeGps(src.gps, src.gpsCan) : null,
        present: present,
        missing: missing,
        raw: raw,
        scales: scales,
        available: available
    };
}

function formatSnapshotSummary(snap) {
    if (!snap || typeof snap !== 'object') return 'probe snapshot unavailable';
    const parts = [];
    if (snap.speedKmh !== null && snap.speedKmh !== undefined) parts.push('spd=' + snap.speedKmh + 'km/h');
    if (snap.gear) parts.push('gear=' + snap.gear);
    if (snap.gps && snap.gps.lat !== null && snap.gps.lon !== null) {
        parts.push('gps=' + snap.gps.lat + ',' + snap.gps.lon);
    }
    const pCount = Array.isArray(snap.present) ? snap.present.length : 0;
    const total = pCount + (Array.isArray(snap.missing) ? snap.missing.length : 0);
    return 'probe ok (' + pCount + '/' + total + '): ' + (parts.length ? parts.join(' ') : 'no decoded signals yet');
}

const DASH = '\u2014';

function normalizeScanProfile(raw) {
    const s = String(raw == null ? '' : raw).trim().toLowerCase();
    return s === 'full' ? 'full' : 'basic';
}

function isSensitiveName(name) {
    const s = String(name || '');
    if (!s) return false;
    return /(^|[^a-z0-9])(secret|secrets|key|keys|token|tokens|cred|credential|credentials|password|passwd|pwd|shadow|ssh|pem|pfx|p12|pair_code|paircode|x7_token|auth|cookie|cookies|netrc|id_rsa|id_ed25519|authorized_keys|known_hosts)([^a-z0-9]|$)/i.test(s) ||
        /^\.env(\..+)?$/i.test(s);
}

function redactSecrets(value, depth, seen) {
    const d = depth || 0;
    if (d > 8) return '[TRUNCATED_DEPTH]';
    if (value === null || value === undefined) return value;
    if (typeof value === 'string') {
        let s = value;
        // PEM private key blocks
        s = s.replace(/-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g, '[REDACTED_KEY]');
        // Authorization Bearer / Basic headers
        s = s.replace(/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{6,}/gi, '$1 [REDACTED]');
        // JWT tokens
        s = s.replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_JWT]');
        // Key-value secret pairs (JSON, query string, env, header style)
        s = s.replace(/("?(?:token|x7_token|api[_-]?key|secret|password|passwd|pwd|authorization|x-pair-code|pair[_-]?code|private[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token)"?\s*[:=]\s*)(?:"([^"]{1,})"|'([^']{1,})'|([^\s&,;}"']+))/gi,
            function (_, prefix) { return prefix + '[REDACTED]'; });
        // 17-char VINs (ISO 3779: uppercase A-HJ-NPR-Z0-9 with both letters and digits)
        s = s.replace(/\b(?=[A-HJ-NPR-Z0-9]*[0-9])(?=[A-HJ-NPR-Z0-9]*[A-Z])[A-HJ-NPR-Z0-9]{17}\b/g, '[REDACTED_VIN]');
        // Long hex secrets (32+ chars)
        s = s.replace(/\b[0-9a-fA-F]{32,}\b/g, '[REDACTED_HEX]');
        // Long mixed-class base64/base64url tokens (32+ chars)
        s = s.replace(/(^|[^A-Za-z0-9+/_-])((?=[A-Za-z0-9+/_-]*[A-Z])(?=[A-Za-z0-9+/_-]*[a-z])(?=[A-Za-z0-9+/_-]*[0-9])[A-Za-z0-9+/_-]{32,}={0,2})(?=$|[^A-Za-z0-9+/_=-])/g,
            function (full, lead, tok) {
                // Keep plain filesystem paths (multiple slashes starting with / or word/word/word)
                if (tok.split('/').length >= 3) return full;
                return lead + '[REDACTED_B64]';
            });
        // Long standard base64 with + or = padding (40+ chars)
        s = s.replace(/(^|[^A-Za-z0-9+/_-])((?=[A-Za-z0-9+/]*[+=])[A-Za-z0-9+/]{40,}={0,2})(?=$|[^A-Za-z0-9+/_=-])/g,
            '$1[REDACTED_B64]');
        return s;
    }
    if (typeof value === 'number' || typeof value === 'boolean') return value;
    if (typeof value !== 'object') return String(value);

    const visited = seen || [];
    if (visited.indexOf(value) >= 0) return '[CIRCULAR]';
    visited.push(value);

    if (Array.isArray(value)) {
        const arr = [];
        for (let i = 0; i < value.length; i++) {
            arr.push(redactSecrets(value[i], d + 1, visited));
        }
        return arr;
    }
    const out = {};
    const keys = Object.keys(value);
    for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (/^(token|x7_token|api[_-]?key|secret|password|passwd|pwd|authorization|x-pair-code|pair[_-]?code|private[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|cookie)$/i.test(k)) {
            out[k] = '[REDACTED]';
        } else {
            out[k] = redactSecrets(value[k], d + 1, visited);
        }
    }
    return out;
}

function relayHostOnly(url) {
    const raw = String(url == null ? '' : url).trim();
    if (!raw) return '';
    const m = /^(?:https?:\/\/)?([^\/:?#]+)/i.exec(raw);
    return m ? m[1] : '';
}

function summarizeLease(rawLease) {
    if (!rawLease || typeof rawLease !== 'object') return null;
    const out = {};
    if (typeof rawLease.iface === 'string') out.iface = redactSecrets(rawLease.iface).slice(0, 32);
    else if (typeof rawLease.interface === 'string') out.iface = redactSecrets(rawLease.interface).slice(0, 32);
    if (typeof rawLease.ip === 'string') out.ip = redactSecrets(rawLease.ip).slice(0, 48);
    if (typeof rawLease.address === 'string' && !out.ip) out.ip = redactSecrets(rawLease.address).slice(0, 48);
    if (typeof rawLease.gateway === 'string') out.gateway = redactSecrets(rawLease.gateway).slice(0, 48);
    if (typeof rawLease.ssid === 'string') out.ssid = redactSecrets(rawLease.ssid).slice(0, 48);
    if (Array.isArray(rawLease.dns)) {
        out.dns = rawLease.dns.filter(function (x) { return typeof x === 'string'; }).slice(0, 6).map(function (x) { return redactSecrets(x).slice(0, 48); });
    }
    if (typeof rawLease.ts === 'number' && isFinite(rawLease.ts)) out.ts = rawLease.ts;
    return out;
}

function readLeaseInfo(deps) {
    const fsApi = (deps && deps.fs) !== undefined ? deps.fs : fs;
    if (!fsApi || typeof fsApi.readFileSync !== 'function') {
        return { available: false, path: LEASE_PATH, lease: null, error: 'fs unavailable' };
    }
    try {
        const raw = fsApi.readFileSync(LEASE_PATH, 'utf8');
        const trimmed = String(raw || '').slice(0, 8192);
        const parsed = JSON.parse(trimmed);
        return { available: true, path: LEASE_PATH, lease: summarizeLease(parsed) };
    } catch (e) {
        return { available: false, path: LEASE_PATH, lease: null, error: e && e.code ? String(e.code) : 'unavailable' };
    }
}

function formatLeaseShort(leaseInfo) {
    if (!leaseInfo || !leaseInfo.available || !leaseInfo.lease) return 'unavailable';
    const l = leaseInfo.lease;
    const parts = [];
    if (l.ssid) parts.push(l.ssid);
    if (l.ip) parts.push(l.ip);
    if (!parts.length && l.iface) parts.push(l.iface);
    if (Array.isArray(l.dns) && l.dns.length) parts.push('dns:' + l.dns.length);
    return parts.length ? parts.join(' \u00b7 ') : 'present';
}

function buildStatusRows(state, snap, leaseInfo) {
    const st = state && typeof state === 'object' ? state : {};
    const sn = snap && typeof snap === 'object' ? snap : { present: [], missing: SNAPSHOT_KEYS.slice() };
    const pill = relayPillState(!!st.connected, !!st.pairNeeded, !!st.disabled);
    const activeUrl = st.lastEndpoint === 'lan'
        ? (st.lanUrl || DEFAULT_LAN_URL)
        : (st.publicUrl || st.lanUrl || DEFAULT_LAN_URL);
    const host = relayHostOnly(activeUrl) || relayHostOnly(DEFAULT_LAN_URL);
    const pairedLabel = st.token ? 'Paired' : 'Unpaired';
    const relayText = pairedLabel + ' \u00b7 ' + host;
    const presentList = Array.isArray(sn.present) ? sn.present : [];
    const totalSigs = presentList.length + (Array.isArray(sn.missing) ? sn.missing.length : 0);
    const signalsText = presentList.length
        ? (presentList.join(', ') + ' (' + presentList.length + '/' + totalSigs + ')')
        : ('none (0/' + totalSigs + ')');
    const stateLabel = st.connected ? 'Live' : (st.disabled ? 'Offline (disabled)' : 'Offline');
    const lastIdVal = (typeof st.lastId === 'number' && isFinite(st.lastId)) ? st.lastId : 0;
    const lastCmd = st.lastCommand ? redactSecrets(String(st.lastCommand)).slice(0, 48) : 'none';
    const lastRes = st.lastResult ? redactSecrets(String(st.lastResult)).slice(0, 48) : DASH;

    return [
        { key: 'state', label: 'State', value: stateLabel, dot: pill.dot },
        { key: 'access', label: 'Access', value: 'Node read-only', dot: '#58a6ff' },
        { key: 'relay', label: 'Relay', value: relayText, dot: st.token ? UI_THEME.liveDot : UI_THEME.pairDot },
        { key: 'queue', label: 'Queue', value: 'last id #' + lastIdVal, dot: '#aeb6c4' },
        { key: 'lastCommand', label: 'Last command', value: lastCmd, dot: '#aeb6c4' },
        { key: 'lastResult', label: 'Last result', value: lastRes, dot: st.lastResult && st.lastResult.indexOf('fail') >= 0 ? UI_THEME.errDot : '#aeb6c4' },
        { key: 'signals', label: 'Signals', value: signalsText, dot: presentList.length ? UI_THEME.liveDot : '#5a6270' },
        { key: 'wifi', label: 'WiFi / lease', value: formatLeaseShort(leaseInfo), dot: (leaseInfo && leaseInfo.available) ? UI_THEME.liveDot : '#5a6270' },
        { key: 'version', label: 'Version', value: 'X7 AI ' + APP_VERSION, dot: '#aeb6c4' },
        { key: 'killSwitch', label: 'Kill switch', value: 'Relay controlled (x7_disabled)', dot: st.disabled ? UI_THEME.errDot : '#5a6270' }
    ];
}

function decodeProcNetIp(hexIp, isV6) {
    if (!hexIp) return '';
    if (!isV6 && hexIp.length === 8) {
        const octets = [];
        for (let i = 6; i >= 0; i -= 2) {
            octets.push(parseInt(hexIp.slice(i, i + 2), 16));
        }
        if (octets.some(function (n) { return !isFinite(n); })) return '';
        return octets.join('.');
    }
    if (isV6 && hexIp.length === 32) {
        if (/^0{32}$/.test(hexIp)) return '::';
        if (/^0{30}01$/.test(hexIp) || /^0{24}01000000$/.test(hexIp)) return '::1';
        if (/^0{16}ffff0000/i.test(hexIp) || /^0{16}0{4}ffff/i.test(hexIp)) {
            return '::ffff:' + decodeProcNetIp(hexIp.slice(24), false);
        }
        return 'v6';
    }
    return '';
}

function parseProcNetTcp(text, proto, cap) {
    const limit = (typeof cap === 'number' && cap > 0) ? cap : 100;
    const isV6 = proto === 'tcp6';
    const lines = String(text || '').split(/\r?\n/);
    const entries = [];
    let truncated = false;
    for (let i = 1; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;
        const cols = line.split(/\s+/);
        if (cols.length < 4) continue;
        const state = cols[3].toUpperCase();
        if (state !== '0A') continue; // TCP_LISTEN only
        const localParts = cols[1].split(':');
        if (localParts.length !== 2) continue;
        const port = parseInt(localParts[1], 16);
        if (!isFinite(port)) continue;
        if (entries.length >= limit) {
            truncated = true;
            break;
        }
        const addr = decodeProcNetIp(localParts[0], isV6);
        entries.push({ proto: proto, addr: addr || '*', port: port });
    }
    return { entries: entries, truncated: truncated };
}

function safeFileMode(statObj) {
    if (!statObj || typeof statObj.mode !== 'number') return null;
    return '0' + (statObj.mode & 0o777).toString(8);
}

function safeMtimeMs(statObj) {
    if (!statObj || typeof statObj.mtimeMs !== 'number' || !isFinite(statObj.mtimeMs)) return null;
    return Math.floor(statObj.mtimeMs);
}

function isKeywordSkippedPath(p) {
    const s = String(p || '');
    for (let i = 0; i < SCAN_KEYWORD_SKIP_PREFIXES.length; i++) {
        const pref = SCAN_KEYWORD_SKIP_PREFIXES[i];
        if (s === pref || s.indexOf(pref + '/') === 0) return true;
    }
    return false;
}

function isLogLikeName(name) {
    return /\.log(\.\d+)?(\.gz)?$/i.test(String(name || ''));
}

function isSystemdUnitName(name) {
    return /\.(service|socket|timer|target|mount|path|slice|scope)$/i.test(String(name || ''));
}

function matchScanKeywords(fullPath, name, keywords) {
    const terms = Array.isArray(keywords) && keywords.length ? keywords : SCAN_KEYWORD_TERMS;
    const fpLow = String(fullPath || '').toLowerCase();
    const nmLow = String(name || '').toLowerCase();
    const matched = [];
    for (let i = 0; i < terms.length; i++) {
        const kw = terms[i];
        if (nmLow.indexOf(kw) >= 0 || fpLow.indexOf(kw) >= 0) {
            matched.push(kw);
        }
    }
    return matched;
}

function safeFileType(statObj) {
    if (!statObj) return 'other';
    try {
        if (typeof statObj.isSymbolicLink === 'function' && statObj.isSymbolicLink()) return 'link';
        if (typeof statObj.isDirectory === 'function' && statObj.isDirectory()) return 'dir';
        if (typeof statObj.isFile === 'function' && statObj.isFile()) return 'file';
    } catch (e) {}
    return 'other';
}

function findAllowedExecSpec(idOrCmd) {
    const key = String(idOrCmd == null ? '' : idOrCmd).trim();
    for (let i = 0; i < ALLOWED_EXEC_COMMANDS.length; i++) {
        const spec = ALLOWED_EXEC_COMMANDS[i];
        if (spec.id === key || spec.cmd === key) return spec;
    }
    return null;
}

function capStringBytes(str, maxBytes) {
    const s = String(str == null ? '' : str);
    if (!maxBytes || maxBytes <= 0) return { text: '', truncated: s.length > 0 };
    const buf = Buffer.from(s, 'utf8');
    if (buf.length <= maxBytes) return { text: s, truncated: false };
    return { text: buf.slice(0, maxBytes).toString('utf8'), truncated: true };
}

function readTailRedacted(fsApi, filePath, maxBytes) {
    if (!fsApi || typeof fsApi.readFileSync !== 'function') {
        return { path: filePath, available: false, error: 'fs unavailable' };
    }
    try {
        let size = null;
        if (typeof fsApi.statSync === 'function') {
            try {
                const st = fsApi.statSync(filePath);
                if (st && typeof st.size === 'number') size = st.size;
            } catch (e) {}
        }
        let raw = '';
        let truncated = false;
        if (size !== null && size > maxBytes && typeof fsApi.openSync === 'function' && typeof fsApi.readSync === 'function' && typeof fsApi.closeSync === 'function') {
            const fd = fsApi.openSync(filePath, 'r');
            try {
                const buf = Buffer.alloc(maxBytes);
                const startPos = Math.max(0, size - maxBytes);
                const bytesRead = fsApi.readSync(fd, buf, 0, maxBytes, startPos);
                raw = buf.slice(0, bytesRead).toString('utf8');
                truncated = true;
            } finally {
                try { fsApi.closeSync(fd); } catch (e) {}
            }
        } else {
            const full = fsApi.readFileSync(filePath, 'utf8');
            const fullBuf = Buffer.from(String(full || ''), 'utf8');
            if (fullBuf.length > maxBytes) {
                raw = fullBuf.slice(fullBuf.length - maxBytes).toString('utf8');
                truncated = true;
            } else {
                raw = String(full || '');
            }
        }
        const red = redactSecrets(raw);
        const capped = capStringBytes(red, maxBytes);
        return {
            path: filePath,
            available: true,
            size: size,
            truncated: truncated || capped.truncated,
            tail: capped.text
        };
    } catch (e) {
        return { path: filePath, available: false, error: e && e.code ? String(e.code) : 'unavailable' };
    }
}

function runAllowedExec(deps, cmdSpec, timeoutMs) {
    const spec = (typeof cmdSpec === 'string')
        ? findAllowedExecSpec(cmdSpec)
        : (cmdSpec && cmdSpec.id ? findAllowedExecSpec(cmdSpec.id) : null);
    if (!spec) {
        return Promise.resolve({
            id: null,
            cmd: null,
            available: false,
            status: 'rejected',
            error: 'command not allowlisted'
        });
    }
    // Reject any attempt to pass extra args or override binary
    if (cmdSpec && typeof cmdSpec === 'object') {
        if (cmdSpec.file && cmdSpec.file !== spec.file) {
            return Promise.resolve({ id: spec.id, cmd: spec.cmd, available: false, status: 'rejected', error: 'binary override rejected' });
        }
        if (cmdSpec.args && JSON.stringify(cmdSpec.args) !== JSON.stringify(spec.args)) {
            return Promise.resolve({ id: spec.id, cmd: spec.cmd, available: false, status: 'rejected', error: 'args override rejected' });
        }
    }

    const cp = (deps && deps.child_process !== undefined) ? deps.child_process : childProcessMod;
    if (!cp || typeof cp.execFile !== 'function') {
        return Promise.resolve({
            id: spec.id,
            cmd: spec.cmd,
            available: false,
            status: 'unavailable',
            error: 'child_process unavailable'
        });
    }
    const tmo = Math.min(SCAN_EXEC_TIMEOUT_MS, (typeof timeoutMs === 'number' && timeoutMs > 0) ? timeoutMs : SCAN_EXEC_TIMEOUT_MS);
    return new Promise(function (resolve) {
        let settled = false;
        const done = function (res) {
            if (settled) return;
            settled = true;
            resolve(res);
        };
        try {
            cp.execFile(spec.file, spec.args.slice(), {
                shell: false,
                timeout: tmo,
                maxBuffer: 65536,
                encoding: 'utf8'
            }, function (err, stdout, stderr) {
                const outRed = capStringBytes(redactSecrets(String(stdout || '')), SCAN_EXEC_OUT_CAP);
                const errRed = capStringBytes(redactSecrets(String(stderr || '')), SCAN_EXEC_OUT_CAP);
                if (err) {
                    const code = err.code ? String(err.code) : '';
                    const missing = code === 'ENOENT' || err.errno === 'ENOENT';
                    done({
                        id: spec.id,
                        cmd: spec.cmd,
                        available: !missing,
                        status: missing ? 'unavailable' : (err.killed ? 'timeout' : 'error'),
                        error: redactSecrets(String(err.message || code || 'exec error')).slice(0, 160),
                        stdout: outRed.text,
                        stderr: errRed.text,
                        truncated: outRed.truncated || errRed.truncated
                    });
                    return;
                }
                done({
                    id: spec.id,
                    cmd: spec.cmd,
                    available: true,
                    status: 'ok',
                    stdout: outRed.text,
                    stderr: errRed.text,
                    truncated: outRed.truncated || errRed.truncated
                });
            });
        } catch (e) {
            done({
                id: spec.id,
                cmd: spec.cmd,
                available: false,
                status: 'unavailable',
                error: redactSecrets(String(e && e.message || e)).slice(0, 160)
            });
        }
    });
}

function jsonByteLength(obj) {
    try { return Buffer.byteLength(JSON.stringify(obj), 'utf8'); }
    catch (e) { return 0; }
}

function truncateScanReport(report, maxBytes) {
    const cap = (typeof maxBytes === 'number' && maxBytes > 0) ? maxBytes : SCAN_MAX_REPORT_BYTES;
    const out = report;
    let bytes = jsonByteLength(out);
    if (bytes <= cap) {
        out.approxBytes = bytes;
        return out;
    }
    out.truncated = true;
    const steps = [
        // 1. Trim generic filesystem entries first to preserve keywordHits/services/signals/commands.
        function () {
            if (out.filesystem && Array.isArray(out.filesystem.entries) && out.filesystem.entries.length > 400) {
                out.filesystem.entries = out.filesystem.entries.slice(0, 400);
                out.filesystem.truncated = true;
            }
        },
        function () {
            if (out.filesystem && Array.isArray(out.filesystem.entries) && out.filesystem.entries.length > 0) {
                out.filesystem.entries = [];
                out.filesystem.truncated = true;
            }
        },
        function () {
            if (out.logs && Array.isArray(out.logs.tails)) {
                for (let i = 0; i < out.logs.tails.length; i++) {
                    const t = out.logs.tails[i];
                    if (t && typeof t.tail === 'string' && t.tail.length > 1024) {
                        t.tail = t.tail.slice(t.tail.length - 1024);
                        t.truncated = true;
                        out.logs.truncated = true;
                    }
                }
            }
        },
        function () {
            if (out.proc && Array.isArray(out.proc.entries) && out.proc.entries.length > 150) {
                out.proc.entries = out.proc.entries.slice(0, 150);
                out.proc.truncated = true;
            }
            if (out.logs && Array.isArray(out.logs.files) && out.logs.files.length > 120) {
                out.logs.files = out.logs.files.slice(0, 120);
                out.logs.truncated = true;
            }
            if (out.network && Array.isArray(out.network.listening) && out.network.listening.length > 120) {
                out.network.listening = out.network.listening.slice(0, 120);
                out.network.truncated = true;
            }
        },
        function () {
            if (out.logs && Array.isArray(out.logs.tails)) {
                for (let i = 0; i < out.logs.tails.length; i++) {
                    const t = out.logs.tails[i];
                    if (t && typeof t.tail === 'string' && t.tail.length > 256) {
                        t.tail = t.tail.slice(t.tail.length - 256);
                        t.truncated = true;
                        out.logs.truncated = true;
                    }
                }
            }
            if (out.proc && Array.isArray(out.proc.entries) && out.proc.entries.length > 60) {
                out.proc.entries = out.proc.entries.slice(0, 60);
                out.proc.truncated = true;
            }
            if (out.identity && Array.isArray(out.identity.envKeys) && out.identity.envKeys.length > 40) {
                out.identity.envKeys = out.identity.envKeys.slice(0, 40);
                out.identity.truncated = true;
            }
        },
        function () {
            if (out.logs && Array.isArray(out.logs.tails)) {
                out.logs.tails = [];
                out.logs.truncated = true;
            }
            if (out.logs && Array.isArray(out.logs.files) && out.logs.files.length > 50) {
                out.logs.files = out.logs.files.slice(0, 50);
                out.logs.truncated = true;
            }
            if (out.network && Array.isArray(out.network.listening) && out.network.listening.length > 30) {
                out.network.listening = out.network.listening.slice(0, 30);
                out.network.truncated = true;
            }
        },
        function () {
            if (out.commands && Array.isArray(out.commands.items)) {
                for (let i = 0; i < out.commands.items.length; i++) {
                    const c = out.commands.items[i];
                    if (c && typeof c.stdout === 'string' && c.stdout.length > 1024) {
                        c.stdout = c.stdout.slice(0, 1024);
                        c.truncated = true;
                        out.commands.truncated = true;
                    }
                    if (c && typeof c.stderr === 'string' && c.stderr.length > 256) {
                        c.stderr = c.stderr.slice(0, 256);
                        c.truncated = true;
                        out.commands.truncated = true;
                    }
                }
            }
            if (out.proc && Array.isArray(out.proc.entries) && out.proc.entries.length > 20) {
                out.proc.entries = out.proc.entries.slice(0, 20);
                out.proc.truncated = true;
            }
            if (out.filesystem) { out.filesystem.contents = []; out.filesystem.truncated = true; }
        },
        function () {
            if (out.commands && Array.isArray(out.commands.items)) {
                for (let i = 0; i < out.commands.items.length; i++) {
                    const c = out.commands.items[i];
                    if (c && typeof c.stdout === 'string' && c.stdout.length > 256) {
                        c.stdout = c.stdout.slice(0, 256);
                        c.truncated = true;
                        out.commands.truncated = true;
                    }
                }
            }
            if (out.logs) { out.logs.files = []; out.logs.truncated = true; }
            if (out.proc) { out.proc.entries = []; out.proc.truncated = true; }
        },
        // Last resort only: trim keywordHits / services / commands if still above cap.
        function () {
            if (out.keywordHits && Array.isArray(out.keywordHits.entries) && out.keywordHits.entries.length > 350) {
                out.keywordHits.entries = out.keywordHits.entries.slice(0, 350);
                out.keywordHits.truncated = true;
            }
        },
        function () {
            if (out.keywordHits && Array.isArray(out.keywordHits.entries) && out.keywordHits.entries.length > 150) {
                out.keywordHits.entries = out.keywordHits.entries.slice(0, 150);
                out.keywordHits.truncated = true;
            }
            if (out.services && Array.isArray(out.services.unitFiles) && out.services.unitFiles.length > 150) {
                out.services.unitFiles = out.services.unitFiles.slice(0, 150);
                out.services.truncated = true;
            }
        },
        function () {
            if (out.keywordHits && Array.isArray(out.keywordHits.entries) && out.keywordHits.entries.length > 0) {
                out.keywordHits.entries = [];
                out.keywordHits.truncated = true;
            }
            if (out.services && Array.isArray(out.services.unitFiles) && out.services.unitFiles.length > 0) {
                out.services.unitFiles = [];
                out.services.truncated = true;
            }
            if (out.commands) { out.commands.items = []; out.commands.truncated = true; }
        }
    ];
    for (let i = 0; i < steps.length; i++) {
        steps[i]();
        bytes = jsonByteLength(out);
        if (bytes <= cap) break;
    }
    out.approxBytes = bytes;
    return out;
}

async function runSystemScan(options) {
    const opts = options && typeof options === 'object' ? options : {};
    const profile = normalizeScanProfile(opts.profile);
    const deps = opts.deps && typeof opts.deps === 'object' ? opts.deps : {};
    const fsApi = deps.fs !== undefined ? deps.fs : fs;
    const osApi = deps.os !== undefined ? deps.os : osMod;
    const procApi = deps.process !== undefined ? deps.process : process;
    const pathApi = deps.path !== undefined ? deps.path : pathMod;
    const nowFn = typeof opts.nowFn === 'function' ? opts.nowFn : Date.now;
    const startMs = nowFn();
    const timeoutMs = (typeof opts.timeoutMs === 'number' && opts.timeoutMs > 0)
        ? Math.min(SCAN_TIMEOUT_MS, opts.timeoutMs)
        : SCAN_TIMEOUT_MS;
    const deadlineMs = startMs + timeoutMs;
    const maxReportBytes = (typeof opts.maxReportBytes === 'number' && opts.maxReportBytes > 0)
        ? Math.min(SCAN_MAX_REPORT_BYTES, opts.maxReportBytes)
        : SCAN_MAX_REPORT_BYTES;

    const isFull = profile === 'full';
    const fsMaxDepth = 2;
    const fsMaxEntries = isFull ? SCAN_FULL_FS_MAX_ENTRIES : 800;
    const procMaxEntries = isFull ? SCAN_FULL_PROC_MAX_ENTRIES : 80;
    const listenMax = isFull ? SCAN_FULL_LISTEN_MAX : 100;
    const logFilesMax = isFull ? SCAN_FULL_LOG_FILES_MAX : 100;
    const logTailCap = isFull ? SCAN_LOG_TAIL_CAP : 4096;
    const envKeysMax = 200;

    let timedOut = false;
    function expired() {
        if (nowFn() >= deadlineMs) {
            timedOut = true;
            return true;
        }
        return false;
    }

    const appCwd = (typeof opts.appCwd === 'string' && opts.appCwd)
        ? opts.appCwd
        : (procApi && typeof procApi.cwd === 'function' ? (function () { try { return procApi.cwd(); } catch (e) { return ''; } })() : '');

    // 1. Identity (env keys only, values NEVER read/stored)
    const identity = {
        process: null,
        os: null,
        envKeys: [],
        truncated: false
    };
    if (procApi && typeof procApi === 'object') {
        identity.process = {
            version: procApi.version || null,
            platform: procApi.platform || null,
            arch: procApi.arch || null,
            pid: typeof procApi.pid === 'number' ? procApi.pid : null,
            cwd: appCwd ? redactSecrets(appCwd) : null,
            uid: typeof procApi.getuid === 'function' ? (function () { try { return procApi.getuid(); } catch (e) { return null; } })() : null,
            gid: typeof procApi.getgid === 'function' ? (function () { try { return procApi.getgid(); } catch (e) { return null; } })() : null
        };
        if (procApi.env && typeof procApi.env === 'object') {
            const allKeys = Object.keys(procApi.env).sort();
            if (allKeys.length > envKeysMax) {
                identity.envKeys = allKeys.slice(0, envKeysMax);
                identity.truncated = true;
            } else {
                identity.envKeys = allKeys;
            }
        }
    }
    const netIfacesSummary = {};
    if (osApi && typeof osApi === 'object') {
        const safeCall = function (fnName) {
            try { return typeof osApi[fnName] === 'function' ? osApi[fnName]() : null; }
            catch (e) { return null; }
        };
        const rawIfaces = safeCall('networkInterfaces');
        if (rawIfaces && typeof rawIfaces === 'object') {
            Object.keys(rawIfaces).slice(0, 32).forEach(function (ifName) {
                const addrs = Array.isArray(rawIfaces[ifName]) ? rawIfaces[ifName] : [];
                netIfacesSummary[ifName] = addrs.slice(0, 8).map(function (a) {
                    return {
                        family: a && a.family ? a.family : null,
                        address: a && a.address ? redactSecrets(String(a.address)) : null,
                        internal: !!(a && a.internal)
                    };
                });
            });
        }
        const hostname = safeCall('hostname');
        identity.os = {
            hostname: hostname ? redactSecrets(String(hostname)) : null,
            type: safeCall('type'),
            release: safeCall('release'),
            uptime: safeCall('uptime'),
            totalmem: safeCall('totalmem'),
            freemem: safeCall('freemem'),
            loadavg: safeCall('loadavg'),
            networkInterfaces: netIfacesSummary
        };
    } else {
        identity.os = { available: false };
    }

    // 2. Filesystem (depth 2, metadata only except allowlisted lease/version files)
    const roots = Array.isArray(opts.fsRoots) ? opts.fsRoots.slice() : SCAN_FS_ROOTS.slice();
    if (appCwd && roots.indexOf(appCwd) < 0) roots.push(appCwd);
    const fsEntries = [];
    const fsContents = [];
    const fsErrors = [];
    let fsTruncated = false;
    let skippedSensitive = 0;

    if (fsApi && typeof fsApi.readdirSync === 'function') {
        const visitedDirs = Object.create(null);
        const statFn = typeof fsApi.lstatSync === 'function' ? fsApi.lstatSync.bind(fsApi)
            : (typeof fsApi.statSync === 'function' ? fsApi.statSync.bind(fsApi) : null);

        const walkDir = function (dirPath, depth) {
            if (expired()) { fsTruncated = true; return; }
            if (fsEntries.length >= fsMaxEntries) { fsTruncated = true; return; }
            if (visitedDirs[dirPath]) return;
            visitedDirs[dirPath] = true;
            let names = [];
            try {
                names = fsApi.readdirSync(dirPath);
            } catch (e) {
                if (fsErrors.length < 20) {
                    fsErrors.push({ path: dirPath, error: e && e.code ? String(e.code) : 'unreadable' });
                }
                return;
            }
            if (!Array.isArray(names)) return;
            // Limit raw /proc listing inside general fs walk; dedicated proc section handles PIDs
            const isProcRoot = dirPath === '/proc';
            const perDirCap = isProcRoot ? 120 : 400;
            if (names.length > perDirCap) {
                names = names.slice(0, perDirCap);
                fsTruncated = true;
            }
            for (let i = 0; i < names.length; i++) {
                if (expired() || fsEntries.length >= fsMaxEntries) {
                    fsTruncated = true;
                    return;
                }
                const name = String(names[i]);
                if (isSensitiveName(name)) {
                    skippedSensitive++;
                    continue;
                }
                const fullPath = pathApi && typeof pathApi.join === 'function'
                    ? pathApi.join(dirPath, name)
                    : (dirPath === '/' ? '/' + name : dirPath + '/' + name);
                let type = 'other';
                let size = null;
                let mode = null;
                let mtimeMs = null;
                if (statFn) {
                    try {
                        const st = statFn(fullPath);
                        type = safeFileType(st);
                        size = (st && typeof st.size === 'number') ? st.size : null;
                        mode = safeFileMode(st);
                        mtimeMs = safeMtimeMs(st);
                    } catch (e) {}
                }
                fsEntries.push({
                    root: redactSecrets(dirPath),
                    path: redactSecrets(fullPath),
                    name: redactSecrets(name),
                    type: type,
                    size: size,
                    mode: mode,
                    mtimeMs: mtimeMs
                });
                if (type === 'dir' && depth < fsMaxDepth && !isProcRoot && fullPath !== '/proc') {
                    walkDir(fullPath, depth + 1);
                }
            }
        };

        for (let ri = 0; ri < roots.length; ri++) {
            if (expired() || fsEntries.length >= fsMaxEntries) { fsTruncated = true; break; }
            walkDir(roots[ri], 1);
        }

        // Allowlisted small contents only: lease.json & version files
        const contentAllowlist = [LEASE_PATH].concat(ALLOWED_VERSION_PATHS);
        if (appCwd) {
            contentAllowlist.push(pathApi && typeof pathApi.join === 'function' ? pathApi.join(appCwd, 'app.json') : appCwd + '/app.json');
        }
        for (let ci = 0; ci < contentAllowlist.length; ci++) {
            if (expired()) { fsTruncated = true; break; }
            const p = contentAllowlist[ci];
            if (typeof fsApi.readFileSync !== 'function') break;
            try {
                const raw = fsApi.readFileSync(p, 'utf8');
                const capped = capStringBytes(redactSecrets(String(raw || '')), 4096);
                fsContents.push({ path: p, available: true, truncated: capped.truncated, content: capped.text });
            } catch (e) {
                fsContents.push({ path: p, available: false, error: e && e.code ? String(e.code) : 'unavailable' });
            }
        }
    }

    const filesystem = {
        available: !!(fsApi && typeof fsApi.readdirSync === 'function'),
        roots: roots,
        maxDepth: fsMaxDepth,
        maxEntries: fsMaxEntries,
        skippedSensitive: skippedSensitive,
        entries: fsEntries,
        contents: fsContents,
        errors: fsErrors,
        truncated: fsTruncated
    };

    // 2b. Full-profile targeted keyword metadata scan & systemd services scan
    const joinPath = function (dir, name) {
        return (pathApi && typeof pathApi.join === 'function')
            ? pathApi.join(dir, name)
            : (dir === '/' ? '/' + name : dir + '/' + name);
    };
    const kwMaxDepth = isFull
        ? ((typeof opts.keywordMaxDepth === 'number' && opts.keywordMaxDepth > 0) ? Math.min(SCAN_KEYWORD_MAX_DEPTH, opts.keywordMaxDepth) : SCAN_KEYWORD_MAX_DEPTH)
        : 0;
    const kwMaxVisited = isFull
        ? ((typeof opts.keywordMaxVisited === 'number' && opts.keywordMaxVisited > 0) ? Math.min(SCAN_KEYWORD_MAX_VISITED, opts.keywordMaxVisited) : SCAN_KEYWORD_MAX_VISITED)
        : 0;
    const kwMaxEntries = SCAN_KEYWORD_MAX_ENTRIES;
    const kwMaxPerKeyword = SCAN_KEYWORD_MAX_PER_KEYWORD;
    const kwRoots = [];
    if (isFull) {
        const rawKwRoots = Array.isArray(opts.keywordRoots)
            ? opts.keywordRoots.slice()
            : (Array.isArray(opts.fsRoots) ? opts.fsRoots.slice() : SCAN_KEYWORD_ROOTS.slice());
        if (appCwd && rawKwRoots.indexOf(appCwd) < 0) rawKwRoots.push(appCwd);
        for (let kri = 0; kri < rawKwRoots.length; kri++) {
            const kr = String(rawKwRoots[kri] || '');
            if (kr && kwRoots.indexOf(kr) < 0 && !isKeywordSkippedPath(kr)) {
                kwRoots.push(kr);
            }
        }
    }
    const kwCounts = Object.create(null);
    const kwStoredCounts = Object.create(null);
    const kwEntries = [];
    const kwLogFiles = [];
    const kwSeenPaths = Object.create(null);
    const kwSeenLogPaths = Object.create(null);
    let kwVisited = 0;
    let kwSkippedSensitive = 0;
    let kwTruncated = false;

    if (isFull && !expired() && fsApi && typeof fsApi.readdirSync === 'function') {
        const kwVisitedDirs = Object.create(null);
        const lstatFn = typeof fsApi.lstatSync === 'function' ? fsApi.lstatSync.bind(fsApi)
            : (typeof fsApi.statSync === 'function' ? fsApi.statSync.bind(fsApi) : null);

        const walkKw = function (rootLabel, dirPath, depth) {
            if (expired() || kwVisited >= kwMaxVisited) { kwTruncated = true; return; }
            if (isKeywordSkippedPath(dirPath)) return;
            if (kwVisitedDirs[dirPath]) return;
            kwVisitedDirs[dirPath] = true;
            let names = [];
            try {
                names = fsApi.readdirSync(dirPath);
            } catch (e) {
                return;
            }
            if (!Array.isArray(names)) return;
            for (let i = 0; i < names.length; i++) {
                if (expired() || kwVisited >= kwMaxVisited) { kwTruncated = true; return; }
                const name = String(names[i]);
                if (isSensitiveName(name)) {
                    kwSkippedSensitive++;
                    continue;
                }
                const fullPath = joinPath(dirPath, name);
                if (isKeywordSkippedPath(fullPath)) continue;
                kwVisited++;

                let type = 'other';
                let size = null;
                let mode = null;
                let mtimeMs = null;
                if (lstatFn) {
                    try {
                        const st = lstatFn(fullPath);
                        type = safeFileType(st);
                        size = (st && typeof st.size === 'number') ? st.size : null;
                        mode = safeFileMode(st);
                        mtimeMs = safeMtimeMs(st);
                    } catch (e) {}
                }

                const matches = matchScanKeywords(fullPath, name, SCAN_KEYWORD_TERMS);
                if (matches.length && !kwSeenPaths[fullPath]) {
                    kwSeenPaths[fullPath] = true;
                    let canStore = true;
                    for (let mi = 0; mi < matches.length; mi++) {
                        const mk = matches[mi];
                        kwCounts[mk] = (kwCounts[mk] || 0) + 1;
                        if ((kwStoredCounts[mk] || 0) >= kwMaxPerKeyword) {
                            canStore = false;
                        }
                    }
                    if (canStore && kwEntries.length < kwMaxEntries) {
                        for (let mi = 0; mi < matches.length; mi++) {
                            const mk = matches[mi];
                            kwStoredCounts[mk] = (kwStoredCounts[mk] || 0) + 1;
                        }
                        kwEntries.push({
                            root: redactSecrets(rootLabel),
                            path: redactSecrets(fullPath),
                            name: redactSecrets(name),
                            type: type,
                            size: size,
                            mode: mode,
                            mtimeMs: mtimeMs,
                            matches: matches
                        });
                    } else {
                        kwTruncated = true;
                    }
                }

                if (type === 'file' && isLogLikeName(name) && !kwSeenLogPaths[fullPath]) {
                    kwSeenLogPaths[fullPath] = true;
                    if (kwLogFiles.length < logFilesMax) {
                        kwLogFiles.push({
                            path: redactSecrets(fullPath),
                            size: size,
                            mtimeMs: mtimeMs
                        });
                    }
                }

                // Do NOT follow symlinks (type === 'link') or skip prefixes
                if (type === 'dir' && depth < kwMaxDepth) {
                    walkKw(rootLabel, fullPath, depth + 1);
                }
            }
        };

        for (let ri = 0; ri < kwRoots.length; ri++) {
            if (expired() || kwVisited >= kwMaxVisited) { kwTruncated = true; break; }
            walkKw(kwRoots[ri], kwRoots[ri], 1);
        }
    }

    const keywordHits = isFull ? {
        available: !!(fsApi && typeof fsApi.readdirSync === 'function'),
        keywords: SCAN_KEYWORD_TERMS.slice(),
        roots: kwRoots.map(function (r) { return redactSecrets(r); }),
        maxDepth: kwMaxDepth,
        visited: kwVisited,
        skippedSensitive: kwSkippedSensitive,
        truncated: kwTruncated,
        countsByKeyword: kwCounts,
        entries: kwEntries
    } : undefined;

    const svcRoots = [];
    if (isFull) {
        const rawSvcRoots = Array.isArray(opts.serviceRoots)
            ? opts.serviceRoots.slice()
            : SCAN_SERVICE_ROOTS.slice();
        for (let sri = 0; sri < rawSvcRoots.length; sri++) {
            const sr = String(rawSvcRoots[sri] || '');
            if (sr && svcRoots.indexOf(sr) < 0 && !isKeywordSkippedPath(sr)) svcRoots.push(sr);
        }
    }
    const svcUnits = [];
    let svcTruncated = false;
    if (isFull && !expired() && fsApi && typeof fsApi.readdirSync === 'function') {
        const svcVisitedDirs = Object.create(null);
        const svcSeenUnits = Object.create(null);
        const lstatFn = typeof fsApi.lstatSync === 'function' ? fsApi.lstatSync.bind(fsApi)
            : (typeof fsApi.statSync === 'function' ? fsApi.statSync.bind(fsApi) : null);

        const walkSvc = function (rootLabel, dirPath, depth) {
            if (expired() || svcUnits.length >= SCAN_SERVICE_MAX_UNITS) { svcTruncated = true; return; }
            if (isKeywordSkippedPath(dirPath)) return;
            if (svcVisitedDirs[dirPath]) return;
            svcVisitedDirs[dirPath] = true;
            let names = [];
            try {
                names = fsApi.readdirSync(dirPath);
            } catch (e) {
                return;
            }
            if (!Array.isArray(names)) return;
            for (let i = 0; i < names.length; i++) {
                if (expired() || svcUnits.length >= SCAN_SERVICE_MAX_UNITS) { svcTruncated = true; return; }
                const name = String(names[i]);
                if (isSensitiveName(name)) continue;
                const fullPath = joinPath(dirPath, name);
                if (isKeywordSkippedPath(fullPath)) continue;
                let type = 'other';
                let size = null;
                let mode = null;
                let mtimeMs = null;
                if (lstatFn) {
                    try {
                        const st = lstatFn(fullPath);
                        type = safeFileType(st);
                        size = (st && typeof st.size === 'number') ? st.size : null;
                        mode = safeFileMode(st);
                        mtimeMs = safeMtimeMs(st);
                    } catch (e) {}
                }
                if (type !== 'dir' && isSystemdUnitName(name) && !svcSeenUnits[fullPath]) {
                    svcSeenUnits[fullPath] = true;
                    svcUnits.push({
                        root: redactSecrets(rootLabel),
                        path: redactSecrets(fullPath),
                        name: redactSecrets(name),
                        type: type,
                        size: size,
                        mode: mode,
                        mtimeMs: mtimeMs
                    });
                }
                // Do NOT follow symlinks
                if (type === 'dir' && depth < SCAN_SERVICE_MAX_DEPTH) {
                    walkSvc(rootLabel, fullPath, depth + 1);
                }
            }
        };

        for (let si = 0; si < svcRoots.length; si++) {
            if (expired() || svcUnits.length >= SCAN_SERVICE_MAX_UNITS) { svcTruncated = true; break; }
            walkSvc(svcRoots[si], svcRoots[si], 1);
        }
    }

    const services = isFull ? {
        available: !!(fsApi && typeof fsApi.readdirSync === 'function'),
        roots: svcRoots.map(function (r) { return redactSecrets(r); }),
        unitFiles: svcUnits,
        truncated: svcTruncated
    } : undefined;

    // 3. Proc summary (/proc numeric dirs)
    const procEntries = [];
    let procTruncated = false;
    let procAvailable = false;
    if (!expired() && fsApi && typeof fsApi.readdirSync === 'function' && typeof fsApi.readFileSync === 'function') {
        try {
            const pNames = fsApi.readdirSync('/proc');
            procAvailable = true;
            const pids = (Array.isArray(pNames) ? pNames : [])
                .filter(function (n) { return /^\d+$/.test(String(n)); })
                .sort(function (a, b) { return Number(a) - Number(b); });
            if (pids.length > procMaxEntries) {
                procTruncated = true;
            }
            const limit = Math.min(pids.length, procMaxEntries);
            for (let i = 0; i < limit; i++) {
                if (expired()) { procTruncated = true; break; }
                const pid = pids[i];
                const entry = { pid: Number(pid), name: null, uid: null, vmRss: null, cmdline: '' };
                try {
                    const cmdRaw = fsApi.readFileSync('/proc/' + pid + '/cmdline', 'utf8');
                    const cmdClean = String(cmdRaw || '').replace(/\0+/g, ' ').trim();
                    entry.cmdline = redactSecrets(cmdClean).slice(0, 240);
                } catch (e) {}
                try {
                    const stRaw = String(fsApi.readFileSync('/proc/' + pid + '/status', 'utf8') || '').slice(0, 4096);
                    const stLines = stRaw.split(/\r?\n/);
                    for (let li = 0; li < stLines.length; li++) {
                        const ln = stLines[li];
                        if (ln.indexOf('Name:') === 0) entry.name = redactSecrets(ln.slice(5).trim()).slice(0, 64);
                        else if (ln.indexOf('Uid:') === 0) entry.uid = ln.slice(4).trim().split(/\s+/)[0] || null;
                        else if (ln.indexOf('VmRSS:') === 0) entry.vmRss = ln.slice(6).trim().slice(0, 40);
                    }
                } catch (e) {}
                procEntries.push(entry);
            }
        } catch (e) {}
    }
    const procSection = {
        available: procAvailable,
        entries: procEntries,
        truncated: procTruncated
    };

    // 4. Network (interfaces, listening tcp/tcp6 ports, lease.json)
    let listening = [];
    let netTruncated = false;
    if (!expired() && fsApi && typeof fsApi.readFileSync === 'function') {
        const netFiles = [['/proc/net/tcp', 'tcp'], ['/proc/net/tcp6', 'tcp6']];
        for (let ni = 0; ni < netFiles.length; ni++) {
            if (expired() || listening.length >= listenMax) { netTruncated = true; break; }
            try {
                const rawNet = fsApi.readFileSync(netFiles[ni][0], 'utf8');
                const parsed = parseProcNetTcp(rawNet, netFiles[ni][1], listenMax - listening.length);
                listening = listening.concat(parsed.entries);
                if (parsed.truncated) netTruncated = true;
            } catch (e) {}
        }
    }
    const leaseInfo = readLeaseInfo({ fs: fsApi });
    const network = {
        interfaces: netIfacesSummary,
        listening: listening,
        lease: leaseInfo,
        truncated: netTruncated
    };

    // 5. Signals snapshot summary
    const rawSnap = buildSnapshot(opts.rawSignals || {}, startMs);
    const signals = {
        present: rawSnap.present,
        missing: rawSnap.missing,
        speedKmh: rawSnap.speedKmh,
        gear: rawSnap.gear,
        gps: rawSnap.gps,
        raw: redactSecrets(rawSnap.raw),
        available: rawSnap.available
    };

    // 6. Logs (metadata from capped roots + keyword traversal log-like files + allowlisted tails capped at 8KB/4KB)
    const logFiles = [];
    const seenLogFiles = Object.create(null);
    const addLogFileMeta = function (entry) {
        if (!entry || !entry.path) return;
        if (seenLogFiles[entry.path]) return;
        if (logFiles.length >= logFilesMax) { logsTruncated = true; return; }
        seenLogFiles[entry.path] = true;
        logFiles.push(entry);
    };
    const logTails = [];
    let logsTruncated = false;
    if (!expired() && fsApi && typeof fsApi.readdirSync === 'function') {
        const logRoots = Array.isArray(opts.logRoots)
            ? opts.logRoots.slice()
            : ['/var/opt/public/oap', '/run'].concat(appCwd ? [appCwd] : []);
        const statFn = typeof fsApi.lstatSync === 'function' ? fsApi.lstatSync.bind(fsApi)
            : (typeof fsApi.statSync === 'function' ? fsApi.statSync.bind(fsApi) : null);
        const scanLogDir = function (dirPath, depth) {
            if (expired() || logFiles.length >= logFilesMax) { logsTruncated = true; return; }
            let names = [];
            try { names = fsApi.readdirSync(dirPath); } catch (e) { return; }
            if (!Array.isArray(names)) return;
            for (let i = 0; i < names.length; i++) {
                if (expired() || logFiles.length >= logFilesMax) { logsTruncated = true; return; }
                const name = String(names[i]);
                if (isSensitiveName(name)) continue;
                const fp = joinPath(dirPath, name);
                let st = null;
                let type = 'other';
                if (statFn) {
                    try {
                        st = statFn(fp);
                        type = safeFileType(st);
                    } catch (e) {}
                }
                if (type === 'dir' && depth < 2) {
                    scanLogDir(fp, depth + 1);
                } else if (type !== 'dir' && isLogLikeName(name)) {
                    addLogFileMeta({
                        path: redactSecrets(fp),
                        size: (st && typeof st.size === 'number') ? st.size : null,
                        mtimeMs: safeMtimeMs(st)
                    });
                }
            }
        };
        for (let li = 0; li < logRoots.length; li++) {
            if (expired() || logFiles.length >= logFilesMax) { logsTruncated = true; break; }
            scanLogDir(logRoots[li], 1);
        }
    }
    if (isFull && kwLogFiles.length) {
        for (let kli = 0; kli < kwLogFiles.length; kli++) {
            if (logFiles.length >= logFilesMax) { logsTruncated = true; break; }
            addLogFileMeta(kwLogFiles[kli]);
        }
    }
    const tailPaths = ALLOWED_LOG_PATHS.slice();
    if (appCwd) {
        tailPaths.push(pathApi && typeof pathApi.join === 'function' ? pathApi.join(appCwd, 'x7ai.log') : appCwd + '/x7ai.log');
    }
    for (let ti = 0; ti < tailPaths.length; ti++) {
        if (expired()) { logsTruncated = true; break; }
        const t = readTailRedacted(fsApi, tailPaths[ti], logTailCap);
        if (t.available) logTails.push(t);
    }
    const logs = {
        files: logFiles,
        tails: logTails,
        tailCapBytes: logTailCap,
        truncated: logsTruncated
    };

    // 7. Allowlisted child_process.execFile commands (never from relay)
    const cmdItems = [];
    let cmdsTruncated = false;
    const cmdsToRun = ALLOWED_EXEC_COMMANDS.filter(function (c) {
        return c.profiles.indexOf(profile) >= 0;
    });
    for (let ci = 0; ci < cmdsToRun.length; ci++) {
        if (expired()) {
            cmdsTruncated = true;
            break;
        }
        const remaining = Math.max(100, deadlineMs - nowFn());
        const res = await runAllowedExec(deps, cmdsToRun[ci], Math.min(SCAN_EXEC_TIMEOUT_MS, remaining));
        cmdItems.push(res);
    }
    const commands = {
        available: !!((deps.child_process !== undefined ? deps.child_process : childProcessMod)),
        items: cmdItems,
        truncated: cmdsTruncated
    };

    const report = {
        kind: 'scan',
        version: APP_VERSION,
        profile: profile,
        readOnly: true,
        ts: startMs,
        durationMs: Math.max(0, nowFn() - startMs),
        timedOut: timedOut,
        truncated: timedOut || identity.truncated || filesystem.truncated ||
            (keywordHits ? keywordHits.truncated : false) ||
            (services ? services.truncated : false) ||
            procSection.truncated || network.truncated || logs.truncated || commands.truncated,
        identity: identity,
        filesystem: filesystem,
        proc: procSection,
        network: network,
        signals: signals,
        logs: logs,
        commands: commands
    };
    if (keywordHits) report.keywordHits = keywordHits;
    if (services) report.services = services;

    return truncateScanReport(report, maxReportBytes);
}

function formatScanSummary(scan) {
    if (!scan || typeof scan !== 'object') return 'scan unavailable';
    const fsCount = (scan.filesystem && Array.isArray(scan.filesystem.entries)) ? scan.filesystem.entries.length : 0;
    const kwCount = (scan.keywordHits && scan.keywordHits.available && Array.isArray(scan.keywordHits.entries)) ? scan.keywordHits.entries.length : null;
    const svcCount = (scan.services && scan.services.available && Array.isArray(scan.services.unitFiles)) ? scan.services.unitFiles.length : null;
    const procCount = (scan.proc && Array.isArray(scan.proc.entries)) ? scan.proc.entries.length : 0;
    const listenCount = (scan.network && Array.isArray(scan.network.listening)) ? scan.network.listening.length : 0;
    const cmdOk = (scan.commands && Array.isArray(scan.commands.items))
        ? scan.commands.items.filter(function (c) { return c && c.status === 'ok'; }).length
        : 0;
    const cmdTotal = (scan.commands && Array.isArray(scan.commands.items)) ? scan.commands.items.length : 0;
    const kb = typeof scan.approxBytes === 'number' ? Math.max(1, Math.round(scan.approxBytes / 1024)) : 0;
    return 'scan ok (' + (scan.profile || 'basic') + '): fs=' + fsCount +
        (kwCount !== null ? (' kw=' + kwCount) : '') +
        (svcCount !== null ? (' svc=' + svcCount) : '') +
        ' proc=' + procCount +
        ' listen=' + listenCount +
        ' cmd=' + cmdOk + '/' + cmdTotal +
        (kb ? (' ' + kb + 'KB') : '') +
        (scan.truncated ? ' [trunc]' : '');
}

function formatScanLines(scan) {
    if (!scan || typeof scan !== 'object') return ['scan unavailable'];
    const lines = [formatScanSummary(scan)];
    if (scan.identity && scan.identity.process) {
        const p = scan.identity.process;
        lines.push('node=' + (p.version || '?') + ' ' + (p.platform || '?') + '/' + (p.arch || '?') + ' pid=' + (p.pid || '?'));
    }
    if (scan.keywordHits && scan.keywordHits.available && Array.isArray(scan.keywordHits.entries)) {
        const kwCounts = scan.keywordHits.countsByKeyword || {};
        const topKeys = Object.keys(kwCounts)
            .sort(function (a, b) { return (kwCounts[b] || 0) - (kwCounts[a] || 0); })
            .slice(0, 5)
            .map(function (k) { return k + ':' + kwCounts[k]; });
        lines.push('kw=' + scan.keywordHits.entries.length + (topKeys.length ? (' (' + topKeys.join(',') + ')') : '') +
            (scan.services && Array.isArray(scan.services.unitFiles) ? (' svc=' + scan.services.unitFiles.length) : ''));
    }
    if (scan.signals && Array.isArray(scan.signals.present)) {
        lines.push('signals=' + (scan.signals.present.length ? scan.signals.present.join(',') : 'none'));
    }
    if (scan.network && scan.network.lease) {
        lines.push('lease=' + formatLeaseShort(scan.network.lease));
    }
    return lines.map(function (ln) { return redactSecrets(ln).slice(0, 160); });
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
    const scans = [];
    let lastCommand = (state && state.lastCommand) ? state.lastCommand : '';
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
            lastCommand = 'say #' + it.id;
            linesAdded++;
        } else if (ctype === 'probe') {
            probes.push({ id: it.id, ts: it.ts || Math.floor(Date.now() / 1000) });
            lastCommand = 'probe #' + it.id;
            lines = appendLines(lines, {
                id: it.id,
                role: 'sys',
                text: 'probe #' + it.id + ' requested',
                ts: typeof it.ts === 'number' ? it.ts : Math.floor(Date.now() / 1000)
            }, cap);
            linesAdded++;
        } else if (ctype === 'scan') {
            // Strictly allowlist profile name only (basic/full); ignore arbitrary relay text.
            const profile = normalizeScanProfile(it.profile !== undefined ? it.profile : it.text);
            scans.push({ id: it.id, ts: it.ts || Math.floor(Date.now() / 1000), profile: profile });
            lastCommand = 'scan #' + it.id + ' (' + profile + ')';
            lines = appendLines(lines, {
                id: it.id,
                role: 'sys',
                text: 'scan #' + it.id + ' requested (' + profile + ')',
                ts: typeof it.ts === 'number' ? it.ts : Math.floor(Date.now() / 1000)
            }, cap);
            linesAdded++;
        }
    }
    return {
        state: Object.assign({}, state, { lines: lines, lastId: lastId, lastCommand: lastCommand }),
        linesAdded: linesAdded,
        probes: probes,
        scans: scans,
        lastCommand: lastCommand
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

function normalizeLanUrl(raw) {
    if (typeof raw !== 'string') return '';
    const s = raw.trim().replace(/\/+$/, '');
    if (!s) return '';
    if (/^https?:\/\//i.test(s)) return s;
    if (/:\/\//.test(s)) return '';
    if (/^[^\/\s:?#]+:\d+$/.test(s)) return 'http://' + s;
    if (/^[^\/\s:?#]+$/.test(s)) return 'http://' + s + ':8791';
    return '';
}

function lanCandidates(customUrl) {
    const out = [];
    const seen = Object.create(null);
    const add = function (raw) {
        const u = normalizeLanUrl(raw);
        if (!u) return;
        const key = u.toLowerCase();
        if (seen[key]) return;
        seen[key] = true;
        out.push(u);
    };
    if (customUrl) add(customUrl);
    for (let i = 0; i < LAN_URL_CANDIDATES.length; i++) {
        add(LAN_URL_CANDIDATES[i]);
    }
    return out;
}

function lanHostLabel(url) {
    const u = normalizeLanUrl(url) || DEFAULT_LAN_URL;
    const m = /^https?:\/\/([^\/:?#]+)/i.exec(u);
    return m ? m[1] : u;
}

function endpointOrder(publicUrl, lanUrl, lastEndpoint) {
    const pub = (typeof publicUrl === 'string' && publicUrl.indexOf('https://') === 0)
        ? publicUrl.replace(/\/+$/, '') : '';
    const lan = normalizeLanUrl(lanUrl) || DEFAULT_LAN_URL;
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
    const lanUrl = normalizeLanUrl(get(SETTINGS_KEYS.lanUrl));
    const pairCode = typeof get(SETTINGS_KEYS.pairCode) === 'string' ? get(SETTINGS_KEYS.pairCode).trim() : '';
    const lastEndpoint = typeof get(SETTINGS_KEYS.lastEndpoint) === 'string' ? get(SETTINGS_KEYS.lastEndpoint).trim() : '';
    return {
        lines: lines,
        lastId: lastId,
        token: token,
        publicUrl: publicUrl,
        lanUrl: lanUrl,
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
        if (state.lanUrl) {
            const normLan = normalizeLanUrl(state.lanUrl);
            if (normLan) set(SETTINGS_KEYS.lanUrl, normLan);
        }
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
                lanUrl: saved.lanUrl || DEFAULT_LAN_URL,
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
                lastCommand: '',
                lastResult: '',
                activityText: 'idle',
                cachedLease: null,
                cachedLeaseTs: 0,
                keypad: createKeypadState('')
            };

            function getCachedLease() {
                const now = Date.now();
                if (!state.cachedLease || (now - state.cachedLeaseTs) > 5000) {
                    state.cachedLease = readLeaseInfo({ fs: fs });
                    state.cachedLeaseTs = now;
                }
                return state.cachedLease;
            }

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
            let scanBusy = false;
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
                    } else if (kind === 'status') {
                        cv.strokeRoundRect(cx - 15, cy - 11, 30, 22, 6, lw, color);
                        cv.polyline([
                            [cx - 10, cy + 1],
                            [cx - 5, cy + 1],
                            [cx - 2, cy - 6],
                            [cx + 2, cy + 6],
                            [cx + 5, cy + 1],
                            [cx + 10, cy + 1]
                        ], 2.6, color);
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
                        ['navStatus', 'status', 'Status', state.activeView === 'status'],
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

                // Live snapshot & cached lease summary for Status view and sidebar
                const snap = buildSnapshot(state.rawSignals, Date.now());
                const leaseInfo = getCachedLease();
                const statusRows = buildStatusRows(state, snap, leaseInfo);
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

                    // Sidebar compact status summary (taps open Status view; no telemetry cards)
                    ry += 106;
                    txt('STATUS', sx + 24, ry, 12, UI_THEME.muted, true, 'left');
                    txt(scanBusy ? 'SCANNING' : (state.connected ? 'READY' : 'WAIT'),
                        sx + sw - 24, ry, 12, scanBusy ? '#2ea8ff' : (state.connected ? UI_THEME.liveDot : '#aeb6c4'), true, 'right');
                    ry += 12;
                    const quickStatus = [
                        { label: 'Access', val: 'Node RO' },
                        { label: 'Queue', val: '#' + (state.lastId || 0) },
                        { label: 'Last cmd', val: state.lastCommand ? state.lastCommand.slice(0, 16) : 'none' },
                        { label: 'Signals', val: snap.present.length + '/' + SNAPSHOT_KEYS.length }
                    ];
                    const rowH = 42;
                    for (let qi = 0; qi < quickStatus.length; qi++) {
                        const q = quickStatus[qi];
                        const qy = ry + qi * rowH;
                        if (qy + rowH > bottom - 12) break;
                        txt(q.label, sx + 26, qy + 27, 15, UI_THEME.dim, false, 'left');
                        txt(q.val, sx + sw - 26, qy + 27, 15, '#e6ecf8', true, 'right');
                        if (qi < quickStatus.length - 1) {
                            cv.fillRect(sx + 24, qy + rowH, sw - 48, 1, divCol);
                        }
                    }
                    const sideHintY = ry + quickStatus.length * rowH + 22;
                    if (sideHintY < bottom - 10) {
                        txt('Tap for full Status', sx + 26, sideHintY, 13, '#6eb8ff', false, 'left');
                    }
                    navBtn('sideStatus', sx + 14, ry, sw - 28, Math.min(quickStatus.length * rowH + 30, bottom - ry - 10), function () {
                        navView(state, 'status');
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

                } else if (state.activeView === 'status') {
                    // Messages-style dark glass Status panel
                    if (!hasBg) cv.fillRect(left, 0, 1600 - left, fullH, UI_THEME.chatBg);
                    const padX = 28;
                    const innerX = left + padX;
                    const innerW = right - left - padX * 2;

                    txt('S T A T U S', innerX + 2, panelY + 26, 13, '#6eb8ff', true, 'left');
                    txt('Bridge Status', innerX + 2, panelY + 62, 34, '#ffffff', true, 'left');
                    for (let bi = 0; bi < M_BAR_COLORS.length; bi++) {
                        rr(innerX + 2 + bi * 50, panelY + 72, 44, 4, 2, M_BAR_COLORS[bi]);
                    }
                    const activityLabel = scanBusy
                        ? ('Scanning: ' + (state.activityText || 'running'))
                        : ('Muse: ' + (state.activityText || state.statusText));
                    txt(activityLabel, innerX + innerW - pill.width - 18, panelY + 54, 15, UI_THEME.dim, false, 'right');
                    drawPill(innerX + innerW, panelY + 48);

                    const cardY = panelY + 96;
                    const cardH = Math.max(240, Math.min(panelH - 138, 396));
                    rr(innerX, cardY, innerW, cardH, 24, hasBg ? ST.settingsGlass : SOFT_THEME.cardBg);
                    cv.strokeRoundRect(innerX, cardY, innerW, cardH, 24, 1, SOFT_THEME.cardEdge);
                    const midX = innerX + Math.round(innerW / 2);
                    cv.fillRect(midX, cardY + 24, 1, cardH - 48, divCol);

                    const leftRows = statusRows.slice(0, 5);
                    const rightRows = statusRows.slice(5);
                    const drawStatusPane = function (paneX, paneW, paneTitle, rows) {
                        txt(paneTitle, paneX, cardY + 34, 13, '#6eb8ff', true, 'left');
                        const startY = cardY + 48;
                        const rowH = Math.max(36, Math.min(54, Math.floor((cardH - 72) / Math.max(1, rows.length))));
                        for (let ri = 0; ri < rows.length; ri++) {
                            const r = rows[ri];
                            const ry = startY + ri * rowH;
                            const textY = ry + Math.round(rowH * 0.60);
                            const dotY = ry + Math.round(rowH * 0.52);
                            txt(r.label, paneX, textY, 16, UI_THEME.dim, false, 'left');
                            const valStr = String(r.value || DASH);
                            const vw = measureW(valStr, 16, true);
                            if (paneW - vw > 120) {
                                disc(paneX + paneW - vw - 14, dotY, 4.5, r.dot || '#aeb6c4');
                            }
                            txt(valStr, paneX + paneW, textY, 16, '#ffffff', true, 'right');
                            if (ri < rows.length - 1) {
                                cv.fillRect(paneX, ry + rowH, paneW, 1, divCol);
                            }
                        }
                    };
                    drawStatusPane(innerX + 28, (midX - innerX) - 56, 'RELAY & ACCESS', leftRows);
                    drawStatusPane(midX + 28, (innerX + innerW - midX) - 56, 'ACTIVITY & SYSTEM', rightRows);

                    const footY = Math.min(panelY + panelH - 18, cardY + cardH + 28);
                    txt('Read-only Node scan  ·  no arbitrary relay shell commands  ·  tokens redacted',
                        innerX + 4, footY, 14, UI_THEME.muted, false, 'left');
                    txt('Kill switch: relay controlled',
                        innerX + innerW - 4, footY, 14, UI_THEME.muted, false, 'right');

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
                    txt('Live preview behind panel. Photos omitted in v' + APP_VERSION + '.', L.darknessSlider.x, L.captionY, 12, UI_THEME.muted, false, 'left');

                    // Right pane: Connection, Pairing, Version, Read-Only
                    const rx = L.rightPaneX;
                    const rw = L.rightPaneW;
                    txt('CONNECTION & APP', rx, L.cardY + 30, 13, '#6eb8ff', true, 'left');

                    const connRows = [
                        ['Relay status', state.connected ? 'Live' : (state.disabled ? 'Disabled' : (state.pairNeeded ? 'Pair needed' : 'Offline')), pill.dot],
                        ['Pairing', state.token ? 'Paired (scoped token)' : (state.pairCode ? 'Code set, ready' : 'Code needed'), state.token ? UI_THEME.liveDot : UI_THEME.pairDot],
                        ['Endpoint', state.lastEndpoint === 'lan' ? 'Home Wi-Fi (LAN)' : (state.publicUrl ? 'Internet (HTTPS)' : 'Home Wi-Fi (LAN)'), '#aeb6c4'],
                        ['Mode', 'Read only (no keyboard)', '#58a6ff'],
                        ['Version', 'X7 AI ' + APP_VERSION, '#e6edf3']
                    ];
                    const btnH = 36;
                    const btnY = L.cardY + L.cardH - 12 - btnH;
                    const pfH = 52;
                    const pfY = btnY - 10 - pfH;
                    const totalRows = connRows.length + 1; // +1 for tappable LAN IP row
                    let cy = L.cardY + 42;
                    const sRowH = Math.max(28, Math.min(38, Math.floor((pfY - 10 - cy) / totalRows)));
                    const rowTextYOff = Math.round(sRowH * 0.68);
                    const rowDotYOff = Math.round(sRowH * 0.52);

                    for (let ri = 0; ri < connRows.length; ri++) {
                        const row = connRows[ri];
                        txt(row[0], rx, cy + rowTextYOff, 14, UI_THEME.dim, false, 'left');
                        disc(rx + rw - measureW(row[1], 14, true) - 14, cy + rowDotYOff, 4, row[2]);
                        txt(row[1], rx + rw, cy + rowTextYOff, 14, '#ffffff', true, 'right');
                        cv.fillRect(rx, cy + sRowH, rw, 1, divCol);
                        cy += sRowH;
                    }

                    // Tap-to-cycle LAN IP row (chosen over a full IP keypad for speed/reliability in car).
                    const lanHost = lanHostLabel(state.lanUrl);
                    txt('LAN IP', rx, cy + rowTextYOff, 14, UI_THEME.dim, false, 'left');
                    txt(lanHost + '  \u00b7  tap to change', rx + rw, cy + rowTextYOff, 14, '#6eb8ff', true, 'right');
                    cv.fillRect(rx, cy + sRowH, rw, 1, divCol);
                    navBtn('setLanIp', rx, cy, rw, sRowH, function () {
                        const list = LAN_URL_CANDIDATES;
                        const curNorm = normalizeLanUrl(state.lanUrl) || DEFAULT_LAN_URL;
                        let idx = -1;
                        for (let i = 0; i < list.length; i++) {
                            if (list[i].toLowerCase() === curNorm.toLowerCase()) { idx = i; break; }
                        }
                        const nextUrl = list[(idx + 1) % list.length];
                        state.lanUrl = nextUrl;
                        saveState(ctx.settings, state);
                        setNote('LAN relay set to ' + lanHostLabel(nextUrl));
                        sysLine('LAN relay URL set to ' + nextUrl);
                        requestRender();
                    }, 8);

                    // Interactive Pair Code field (opens glass numeric keypad overlay)
                    rr(rx, pfY, rw, pfH, 12, '#101826d4');
                    cv.strokeRoundRect(rx, pfY, rw, pfH, 12, 1.2, state.token ? divCol : '#2ea8ff66');
                    txt('PAIR CODE', rx + 16, pfY + 19, 11, '#6eb8ff', true, 'left');
                    const pairValText = state.pairCode
                        ? formatPairCode(state.pairCode)
                        : (state.token ? 'Paired \u2014 tap to re-pair' : 'Tap to enter 8-digit code');
                    const pairValColor = state.pairCode ? '#ffffff' : (state.token ? '#aeb6c4' : '#e6ecf8');
                    txt(pairValText, rx + 16, pfY + 41, 15, pairValColor, !!state.pairCode, 'left');
                    const pfBadge = state.token ? 'Change' : 'Enter';
                    txt(pfBadge, rx + rw - 32, pfY + 32, 14, '#6eb8ff', true, 'right');
                    cv.polyline([[rx + rw - 24, pfY + 22], [rx + rw - 18, pfY + 27], [rx + rw - 24, pfY + 32]], 2.0, '#6eb8ff');
                    navBtn('setPairField', rx, pfY, rw, pfH, function () {
                        bgControlDrag = null;
                        state.keypad = openKeypad(state.keypad, state.pairCode);
                        requestRender();
                    }, 12);

                    // Real action buttons
                    const btnW = 166;
                    rr(rx, btnY, btnW, btnH, 18, '#123866');
                    cv.strokeRoundRect(rx, btnY, btnW, btnH, 18, 1.2, '#2ea8ff88');
                    txt('Retry Pair', rx + btnW / 2, btnY + 24, 15, '#ffffff', true, 'center');
                    navBtn('setRetryPair', rx, btnY, btnW, btnH, function () {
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
                    }, 18);

                    const clearX = rx + btnW + 14;
                    rr(clearX, btnY, 136, btnH, 18, '#1b2230d4');
                    cv.strokeRoundRect(clearX, btnY, 136, btnH, 18, 1, SOFT_THEME.cardEdge);
                    txt('Clear Log', clearX + 68, btnY + 24, 15, '#d6dce8', true, 'center');
                    navBtn('setClearLog', clearX, btnY, 136, btnH, function () {
                        state.lines = appendLines([], { id: null, role: 'sys', text: 'log cleared (read only)', ts: Math.floor(Date.now() / 1000) }, MAX_LINES);
                        state.scrollY = 0;
                        saveState(ctx.settings, state);
                        setNote('Terminal log cleared.');
                        requestRender();
                    }, 18);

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
                    if (kp.error && subText.length > 56) {
                        const splitAt = subText.lastIndexOf(' ', Math.ceil(subText.length / 2));
                        const line1 = splitAt > 0 ? subText.slice(0, splitAt) : subText.slice(0, 62);
                        const line2 = splitAt > 0 ? subText.slice(splitAt + 1) : subText.slice(62);
                        txt(line1, K.cx, K.subY - 5, 11, subColor, true, 'center');
                        txt(line2, K.cx, K.subY + 8, 11, subColor, true, 'center');
                    } else {
                        txt(subText, K.cx, K.subY, 14, subColor, !!kp.error, 'center');
                    }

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
                                const errMsg = res && res.error ? res.error : '';
                                state.keypad = keypadApplyPairResult(state.keypad, ok, status, errMsg);
                                if (ok) {
                                    setNote('Paired with Mac mini relay.');
                                    requestRender();
                                    return pollOnce();
                                }
                                requestRender();
                            }).catch(function (err) {
                                const msg = err && err.message ? err.message : '';
                                state.keypad = keypadApplyPairResult(state.keypad, false, 0, msg);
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

            async function sendReport(commandId, snap, summaryLines) {
                if (!state.token) return false;
                const body = { commandId: commandId, snapshot: snap, version: APP_VERSION };
                if (Array.isArray(summaryLines) && summaryLines.length) {
                    body.lines = summaryLines;
                }
                const order = endpointOrder(state.publicUrl, state.lanUrl || DEFAULT_LAN_URL, state.lastEndpoint);
                for (let i = 0; i < order.length; i++) {
                    try {
                        await httpJson('POST', order[i].url, '/x7report', {
                            token: state.token,
                            body: body,
                            timeoutMs: 8000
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
                    if (fresh.lanUrl && !state.lanUrl) state.lanUrl = fresh.lanUrl;
                    code = sanitizePairCode(state.pairCode);
                }
                const headers = code ? { 'X-Pair-Code': code } : {};
                const candidates = lanCandidates(state.lanUrl);
                const tried = [];
                let lastStatus = 0;
                for (let i = 0; i < candidates.length; i++) {
                    const base = candidates[i];
                    tried.push(base);
                    try {
                        const res = await httpJson('GET', base, '/x7pair', {
                            headers: headers,
                            timeoutMs: PAIR_TIMEOUT_MS
                        });
                        const data = res && res.data;
                        if (!data || !data.token) {
                            state.statusText = 'pair bad reply';
                            state.connected = false;
                            return { ok: false, status: 502, error: 'Bad reply from ' + base };
                        }
                        state.token = String(data.token);
                        if (typeof data.public_url === 'string' && data.public_url.indexOf('https://') === 0) {
                            state.publicUrl = data.public_url.replace(/\/+$/, '');
                        }
                        state.lanUrl = base;
                        state.pairCode = savePairCode(ctx.settings, '');
                        state.pairNeeded = false;
                        state.disabled = false;
                        state.lastEndpoint = 'lan';
                        saveState(ctx.settings, state);
                        sysLine('paired with Mac mini relay (' + base + ')');
                        return { ok: true, status: 200, url: base };
                    } catch (e) {
                        state.connected = false;
                        const status = (e && e.status) ? e.status : 0;
                        lastStatus = status;
                        if (status === 403 || status === 503 || status === 429) {
                            if (status === 403) {
                                if (!state.pairNeeded) sysLine(code ? 'wrong pairing code' : 'pairing code needed (open Settings > Pair Code)');
                                state.pairNeeded = true;
                                state.statusText = code ? 'wrong code' : 'pairing code needed';
                            } else if (status === 503) {
                                if (!state.disabled) sysLine('x7 relay disabled (kill switch active)');
                                state.disabled = true;
                                state.statusText = 'disabled';
                            } else {
                                state.statusText = 'rate limited';
                            }
                            return { ok: false, status: status };
                        }
                    }
                }
                const triedStr = tried.join(', ');
                const errMsg = 'Cannot reach LAN relay: tried ' + triedStr;
                state.connected = false;
                state.statusText = 'offline (no LAN)';
                const failLine = 'LAN pair failed; tried ' + triedStr;
                const prevLine = state.lines.length ? state.lines[state.lines.length - 1] : null;
                if (!prevLine || prevLine.role !== 'sys' || prevLine.text !== failLine) {
                    sysLine(failLine);
                }
                return { ok: false, status: lastStatus, error: errMsg };
            }

            async function pollOnce() {
                if (!pageVisible || pollBusy) return;
                pollBusy = true;
                try {
                    if (!state.token) {
                        const paired = await tryPair();
                        if (!paired || !paired.ok) { requestRender(); return; }
                    }
                    const order = endpointOrder(state.publicUrl, state.lanUrl || DEFAULT_LAN_URL, state.lastEndpoint);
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
                        if (applied.lastCommand) state.lastCommand = applied.lastCommand;
                        saveState(ctx.settings, state);
                        if (state.autoScroll) state.scrollY = state.maxScrollY;
                        for (let pi = 0; pi < applied.probes.length; pi++) {
                            const pr = applied.probes[pi];
                            state.activityText = 'running probe #' + pr.id;
                            requestRender();
                            const snap = buildSnapshot(state.rawSignals, Date.now());
                            const summary = formatSnapshotSummary(snap);
                            sysLine(summary);
                            const ok = await sendReport(pr.id, snap);
                            state.lastResult = ok
                                ? ('probe #' + pr.id + ' ok (' + snap.present.length + '/' + SNAPSHOT_KEYS.length + ')')
                                : ('probe #' + pr.id + ' upload failed');
                            state.activityText = 'idle';
                            if (!ok) sysLine('probe #' + pr.id + ' report upload failed');
                        }
                        for (let si = 0; si < applied.scans.length; si++) {
                            const sc = applied.scans[si];
                            if (scanBusy) {
                                sysLine('scan #' + sc.id + ' skipped (scan already running)');
                                state.lastResult = 'scan #' + sc.id + ' skipped (busy)';
                                continue;
                            }
                            scanBusy = true;
                            try {
                                state.activityText = 'running scan #' + sc.id + ' (' + sc.profile + ')';
                                state.lastCommand = 'scan #' + sc.id + ' (' + sc.profile + ')';
                                requestRender();
                                const scanReport = await runSystemScan({
                                    profile: sc.profile,
                                    rawSignals: state.rawSignals,
                                    appCwd: __dirname,
                                    nowMs: Date.now()
                                });
                                const summary = formatScanSummary(scanReport);
                                const lines = formatScanLines(scanReport);
                                state.cachedLease = scanReport.network && scanReport.network.lease ? scanReport.network.lease : state.cachedLease;
                                state.cachedLeaseTs = Date.now();
                                sysLine(summary);
                                state.activityText = 'uploading scan #' + sc.id;
                                requestRender();
                                const ok = await sendReport(sc.id, scanReport, lines);
                                const kb = typeof scanReport.approxBytes === 'number' ? Math.max(1, Math.round(scanReport.approxBytes / 1024)) : 0;
                                state.lastResult = ok
                                    ? ('scan #' + sc.id + ' ok' + (kb ? ' ' + kb + 'KB' : ''))
                                    : ('scan #' + sc.id + ' upload failed');
                                if (!ok) sysLine('scan #' + sc.id + ' report upload failed');
                            } catch (scanErr) {
                                const msg = redactSecrets(String(scanErr && scanErr.message || scanErr)).slice(0, 80);
                                state.lastResult = 'scan #' + sc.id + ' error';
                                sysLine('scan #' + sc.id + ' error: ' + msg);
                            } finally {
                                scanBusy = false;
                                state.activityText = 'idle';
                            }
                        }
                    } else if (!scanBusy) {
                        state.activityText = 'idle';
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
        LAN_URL_CANDIDATES,
        PAIR_TIMEOUT_MS,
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
        relayHostOnly,
        formatLeaseShort,
        buildStatusRows,
        SCAN_PROFILES,
        SCAN_TIMEOUT_MS,
        SCAN_MAX_REPORT_BYTES,
        SCAN_EXEC_TIMEOUT_MS,
        SCAN_EXEC_OUT_CAP,
        SCAN_LOG_TAIL_CAP,
        SCAN_FS_ROOTS,
        SCAN_KEYWORD_TERMS,
        SCAN_KEYWORD_ROOTS,
        SCAN_KEYWORD_SKIP_PREFIXES,
        SCAN_KEYWORD_MAX_DEPTH,
        SCAN_KEYWORD_MAX_VISITED,
        SCAN_KEYWORD_MAX_ENTRIES,
        SCAN_SERVICE_ROOTS,
        SCAN_SERVICE_MAX_DEPTH,
        SCAN_SERVICE_MAX_UNITS,
        SCAN_FULL_FS_MAX_ENTRIES,
        SCAN_FULL_PROC_MAX_ENTRIES,
        SCAN_FULL_LISTEN_MAX,
        SCAN_FULL_LOG_FILES_MAX,
        LEASE_PATH,
        ALLOWED_VERSION_PATHS,
        ALLOWED_LOG_PATHS,
        ALLOWED_EXEC_COMMANDS,
        normalizeScanProfile,
        isSensitiveName,
        isKeywordSkippedPath,
        isLogLikeName,
        isSystemdUnitName,
        matchScanKeywords,
        redactSecrets,
        summarizeLease,
        readLeaseInfo,
        parseProcNetTcp,
        findAllowedExecSpec,
        runAllowedExec,
        truncateScanReport,
        runSystemScan,
        formatScanSummary,
        formatScanLines,
        validRole,
        cleanText,
        decodeSpeed,
        decodeGear,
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
        normalizeLanUrl,
        lanCandidates,
        lanHostLabel,
        endpointOrder,
        loadState,
        saveState,
        httpJson
    };
}
