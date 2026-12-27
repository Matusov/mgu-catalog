'use strict';
/* X7 AI 0.6.9 — Home welcome (daylight car-scale rework), Feed, Dash, Messages, More tools grid, low-power read-only bridge, telemetry signals, discovery,
 * capture, health alerts, offline spool, faults summary, read-only coding catalog,
 * and on-demand read-only root helper client for BMW iDrive 7.
 *
 * Low Power (ON by default):
 * - Removes continuous kit pollMs re-read entirely (no opts.pollMs).
 * - Drops non-essential signal notifications before store/decode/render unless active.
 * - Relay poll 15s foreground / 60s background, exponential backoff to 120s.
 * - Computer stats 500ms foreground (Feed/Stats only, paused hidden/settings); CPU/RAM live each tick, top processes/network/Wi-Fi/thermal cached 5s, disk cache 120s.
 * - V12 UDS only on explicit probe, capture battery preset, or active Signals panel.
 * - Root helper (matusov-x7-ai-root 0.1.6) strictly on-demand via discover root_probe/root_scan/root_fs_list/root_fs_read/root_fs_search/root_log_tail/root_saved_log_search/root_saved_log_download.
 *
 * Manifest exact-copied from Cockpit+ 0.9.84 and X7 Seats read-only status fields
 * (no write modes, no seat movement methods, no DTC UDS writes). 12V voltage uses
 * read-only UDS 0x22 F442 via InternalTasu with VehicleCondition sleep guard.
 *
 * UI aligned to BMW Messages 8.34.7 standards:
 * - Flush-left 88px nav rail with 7 views: Terminal, Stats, Signals, Capture,
 *   Faults, Coding, Settings, plus M gradient right edge and Live/Offline/Pair pill.
 * - No text keyboard, no vehicle write commands, no seat/climate/door controls,
 *   no arbitrary relay shell commands.
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const pathMod = require('path');
const dns = require('dns');
const net = require('net');
let cryptoMod = null;
try { cryptoMod = require('crypto'); } catch (e) { cryptoMod = null; }
let osMod = null;
try { osMod = require('os'); } catch (e) { osMod = null; }
let childProcessMod = null;
try { childProcessMod = require('child_process'); } catch (e) { childProcessMod = null; }
const bgTheme = require('./bg-theme');
const signalsEngine = require('./signals-engine');
const udsV12 = require('./uds-v12');
const udsDtc = require('./uds-dtc');
const spoolAlerts = require('./spool-alerts');
const panelsUi = require('./panels-ui');
const rootClient = require('./root-client');
const feedUi = require('./feed-ui');
const feedAvatar = require('./feed-avatar');
const anomalyEngine = require('./anomaly-engine');
const briefingUi = require('./briefing');
const dashboardUi = require('./dashboard');
let messagesApp = null;
try { messagesApp = require('./messages-app'); } catch (e) { messagesApp = null; }
let zlibMod = null;
try { zlibMod = require('zlib'); } catch (e) { zlibMod = null; }

const APP_VERSION = '0.6.9';
const MAX_LINES = 50;
const LOW_POWER_DEFAULT = true;
const POLL_INTERVAL_NORMAL_MS = 3000;
const POLL_INTERVAL_LP_FG_MS = 15000;
const POLL_INTERVAL_LP_BG_MS = 60000;
const POLL_BACKOFF_MAX_MS = 120000;
const POLL_INTERVAL_MS = POLL_INTERVAL_LP_FG_MS;
const POLL_TIMEOUT_MS = 6000;
const PERSIST_CACHE_MAX_BYTES = 32768;
const STATS_REFRESH_MS = 500;
const DASH_REFRESH_MS = 2000;
const STATS_SLOW_CACHE_MS = 5000;
const STATS_DISK_CACHE_MS = 120000;
const MINIMAL_SIGNAL_THROTTLE_MS = 5000;
const SIGNALS_ACTIVE_MAX_MS = 120000;
const SIGNALS_UNKNOWN_PARKED_MAX_MS = 60000;
const PROBE_SETTLE_MS = 1500;
const MINIMAL_SIGNAL_ALLOWLIST = {
    'speed.statusCarSpeed2': true,
    'gear.statusGearboxDrive': true,
    'gear.DataPowerTrain2': true,
    'vehicleCondition.VehicleCondition': true,
    'vehicleCondition.vehicleConditionNoCrc': true,
    // Anomaly snapshot fields: store notifications only (no polling),
    // throttled by MINIMAL_SIGNAL_THROTTLE_MS, so park/wake snapshots
    // are not null just because low-power dropped them while idle.
    'cds.statusBattery2': true,
    'cds.statusEngineTemperature': true,
    'tpms.statusTyrePressure': true,
    'climate2.statusTemperatureInside': true,
    'envInfo.ExteriorTemperature': true,
    'kombi.statusRangeTankStatus': true
};
const STATS_MAX_CORES = 16;
const STATS_MAX_THERMAL_ZONES = 8;
const STATS_MAX_IFACES = 8;
const STATS_DEFAULT_PROC_ROOT = '/proc';
const STATS_DEFAULT_THERMAL_ROOT = '/sys/class/thermal';
const STATS_DEFAULT_HWMON_ROOT = '/sys/class/hwmon';
const DEFAULT_LAN_URL = 'http://192.168.1.58:8791';
const LAN_URL_CANDIDATES = [
    DEFAULT_LAN_URL,
    'http://Alexs-Mac-mini.local:8791',
    'http://192.168.1.177:8791'
];
const PAIR_TIMEOUT_MS = 2500;
const NAV_RAIL_W = 126;
const HEADER_H = 88;
const PAIR_CODE_LEN = 8;
const PRIMARY_NAV = ['home', 'feed', 'dashboard', 'messages', 'more'];
const TOOL_VIEWS = ['status', 'signals', 'capture', 'faults', 'coding', 'settings'];
const VIEWS = ['home', 'feed', 'dashboard', 'messages', 'more', 'status', 'signals', 'capture', 'faults', 'coding', 'settings'];
const MORE_TOOLS = [
    { view: 'status', id: 'moreStatus', title: 'Stats', desc: 'CPU, RAM, disk, network, thermal' },
    { view: 'signals', id: 'moreSignals', title: 'Signals', desc: 'Read-only SOME/IP telemetry & 12V' },
    { view: 'capture', id: 'moreCapture', title: 'Capture', desc: 'Event capture presets & offline spool' },
    { view: 'faults', id: 'moreFaults', title: 'Faults', desc: 'Manual DTC scan (read-only, no clear)' },
    { view: 'coding', id: 'moreCoding', title: 'Coding', desc: 'G07 catalog (prepare-only, no writes)' },
    { view: 'settings', id: 'moreSettings', title: 'Settings', desc: 'Theme, pairing, LAN URL, low power' }
];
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

const DISCOVER_OPS = [
    'list',
    'read',
    'search_name',
    'search_content',
    'log_tail',
    'proc',
    'proc_detail',
    'ports',
    'services',
    'interfaces',
    'signals',
    'preset',
    'activity',
    'capture_start',
    'capture_stop',
    'capture_status',
    'root_probe',
    'root_scan',
    'root_fs_list',
    'root_fs_read',
    'root_fs_search',
    'root_log_tail',
    'root_saved_log_search',
    'root_saved_log_download'
];
const ROOT_SCAN_SECTIONS = [
    'identity', 'processes', 'oapMapping', 'storeInstalled',
    'services', 'ports', 'fsRoots', 'logs', 'vsomeip',
    'discoveryMeta', 'diagnosticMeta'
];
const ROOT_DISCOVER_HELPER_OPS = {
    root_fs_list: 'fs_list',
    root_fs_read: 'fs_read',
    root_fs_search: 'fs_search',
    root_log_tail: 'log_tail',
    root_saved_log_search: 'saved_log_search',
    root_saved_log_download: 'saved_log_download'
};
const DISCOVER_PRESETS = ['comfort', 'seat', 'coding', 'wifi', 'carplay', 'store', 'system'];
const CAPTURE_PRESETS = ['seat', 'wifi', 'wifi474', 'faults', 'battery', 'trip', 'all', 'custom'];
const DISCOVER_TIMEOUT_MS = 20000;
const DISCOVER_MAX_REPORT_BYTES = SCAN_MAX_REPORT_BYTES;
const DISCOVER_PATH_MAX_LEN = 256;
const DISCOVER_MAX_KEYWORDS = 12;
const DISCOVER_MAX_READ_BYTES = 65536;
const DISCOVER_MAX_SEARCH_FILE_BYTES = 512 * 1024;
const DISCOVER_MAX_SNIPPET_LEN = 240;
const DISCOVER_LOG_ROOTS = ['/var/log', '/run', '/tmp', '/var/opt'];
const DISCOVER_VSOMEIP_ROOT = '/etc/vsomeip';
const DISCOVER_IFACE_ROOTS = ['/etc', '/usr/lib', '/var/opt'];
const DISCOVER_DENY_PREFIXES = ['/var/sys/sf'];
const DISCOVER_DENY_EXACT = ['/etc/shadow'];
const CAPTURE_MAX_EVENTS = 2000;
const CAPTURE_MAX_BYTES = 200 * 1024;
const CAPTURE_LOG_TICK_CAP = 16384;
const CAPTURE_DEFAULT_FAULTS_KW = ['error', 'fault', 'fail', 'denied', 'timeout', 'crash'];
const ACTION_LOG_MAX = 100;
const PROC_NET_STATES = {
    '01': 'ESTABLISHED',
    '02': 'SYN_SENT',
    '03': 'SYN_RECV',
    '04': 'FIN_WAIT1',
    '05': 'FIN_WAIT2',
    '06': 'TIME_WAIT',
    '07': 'CLOSE',
    '08': 'CLOSE_WAIT',
    '09': 'LAST_ACK',
    '0A': 'LISTEN',
    '0B': 'CLOSING'
};

const SETTINGS_KEYS = {
    lines: 'x7_lines',
    lastId: 'x7_last_id',
    token: 'x7_token',
    publicUrl: 'x7_public_url',
    lanUrl: 'x7_lan_url',
    pairCode: 'pairCode',
    lastEndpoint: 'x7_last_endpoint',
    alertsEnabled: 'x7_alerts_enabled',
    lowPower: 'x7_low_power',
    codingSelectedId: 'x7_coding_selected',
    codingPrepared: 'x7_coding_prepared',
    anomalyGate: 'x7_anomaly_gate',
    anomalyPending: 'x7_anomaly_pending',
    anomalyPrevFaultCount: 'x7_anomaly_prev_fault_count',
    dtcScan: 'x7_dtc_scan',
    lastBriefing: 'x7_last_briefing',
    lastDashboard: 'x7_last_dashboard',
    lastPollOkTs: 'x7_last_poll_ok_ts',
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

function relayPillState(connected, pairNeeded, disabled, errorKind) {
    if (disabled) {
        return { label: 'Paused', dot: UI_THEME.errDot, width: 76, fontSize: 13 };
    }
    if (connected) {
        return { label: 'Live', dot: UI_THEME.liveDot, width: 70, fontSize: 14 };
    }
    if (pairNeeded || errorKind === 'pair_needed') {
        return { label: 'Pair', dot: UI_THEME.pairDot, width: 68, fontSize: 13 };
    }
    if (errorKind === 'oversize') {
        return { label: 'Too big', dot: UI_THEME.errDot, width: 78, fontSize: 12 };
    }
    if (errorKind === 'timeout') {
        return { label: 'Timeout', dot: UI_THEME.offlineDot, width: 78, fontSize: 12 };
    }
    return { label: 'Offline', dot: UI_THEME.offlineDot, width: 78, fontSize: 13 };
}

function validView(view) {
    const v = String(view || '').trim().toLowerCase();
    if (v === 'sensors') return 'status';
    if (v === 'terminal') return 'home';
    return VIEWS.indexOf(v) >= 0 ? v : 'home';
}

function isToolView(view) {
    return TOOL_VIEWS.indexOf(validView(view)) >= 0;
}

function activeRailKey(view) {
    const v = validView(view);
    return TOOL_VIEWS.indexOf(v) >= 0 ? 'more' : v;
}

function primaryRailItems(activeView) {
    const activeKey = activeRailKey(activeView);
    return [
        { id: 'navHome', view: 'home', label: 'Home', active: activeKey === 'home' },
        { id: 'navFeed', view: 'feed', label: 'Feed', active: activeKey === 'feed' },
        { id: 'navDashboard', view: 'dashboard', label: 'Dash', active: activeKey === 'dashboard' },
        { id: 'navMessages', view: 'messages', label: 'Messages', active: activeKey === 'messages' },
        { id: 'navMore', view: 'more', label: 'More', active: activeKey === 'more' }
    ];
}

function navView(state, nextView) {
    let target = String(nextView || '').trim().toLowerCase();
    if (target === 'sensors') target = 'status';
    if (target === 'terminal') target = 'home';
    const cur = validView(state && state.activeView);
    if (VIEWS.indexOf(target) < 0) return cur;
    if (state && typeof state === 'object') state.activeView = target;
    return target;
}

function backAction(state) {
    if (state && state.keypad && state.keypad.open) return 'closeKeypad';
    const cur = validView(state && state.activeView);
    if (TOOL_VIEWS.indexOf(cur) >= 0) return 'more';
    if (cur !== 'home') return 'home';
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

const SIGNAL_DEFS = signalsEngine.SIGNAL_DEFS;
const SNAPSHOT_KEYS = signalsEngine.SNAPSHOT_KEYS;

function validRole(role) {
    const r = String(role || '').trim().toLowerCase();
    return (r === 'you' || r === 'x7' || r === 'sys') ? r : 'sys';
}

const cleanText = signalsEngine.cleanText;
const toFiniteNumber = signalsEngine.toFiniteNumber;
const rawSummary = signalsEngine.rawSummary;
const decodeSpeed = signalsEngine.decodeSpeed;
const decodeGear = signalsEngine.decodeGear;
const parseCoordinates = signalsEngine.parseCoordinates;
const parseHeadingDeg = signalsEngine.parseHeadingDeg;
const parseStreetName = signalsEngine.parseStreetName;
const parseGpsCanFix = signalsEngine.parseGpsCanFix;
const decodeGps = signalsEngine.decodeGps;
const buildSnapshot = signalsEngine.buildSnapshot;
const formatSnapshotSummary = signalsEngine.formatSnapshotSummary;

// =========================================================================
// Low-Power Mode helpers (pure, deterministic, Node-8 compatible)
// =========================================================================

function createSignalActivityState() {
    return {
        activeUntil: 0,
        reason: null,
        unknownParkedSince: 0,
        lastMinimalTs: {}
    };
}

function activateSignalsWindow(activityState, reason, durationMs, nowMs) {
    const st = (activityState && typeof activityState === 'object') ? activityState : createSignalActivityState();
    const now = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
    const r = String(reason || 'explicit');
    const isCapture = r.indexOf('capture') === 0;
    const rawDur = (typeof durationMs === 'number' && isFinite(durationMs) && durationMs > 0)
        ? durationMs
        : SIGNALS_ACTIVE_MAX_MS;
    const dur = isCapture ? rawDur : Math.min(SIGNALS_ACTIVE_MAX_MS, Math.max(1000, rawDur));
    const until = now + dur;
    if (!st.activeUntil || until > st.activeUntil) st.activeUntil = until;
    st.reason = r;
    return {
        active: true,
        activeUntil: st.activeUntil,
        reason: st.reason,
        durationMs: dur
    };
}

function expireSignalsWindow(activityState, nowMs) {
    const st = (activityState && typeof activityState === 'object') ? activityState : createSignalActivityState();
    const now = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
    if (st.activeUntil && now >= st.activeUntil) {
        st.activeUntil = 0;
        st.reason = null;
        return { expired: true, active: false, activeUntil: 0, reason: null };
    }
    return { expired: false, active: !!(st.activeUntil && now < st.activeUntil), activeUntil: st.activeUntil || 0, reason: st.reason || null };
}

function isVehicleParked(input) {
    const inp = input && typeof input === 'object' ? input : {};
    let speedKmh = null;
    let gear = null;
    let condParked = null;

    if (typeof inp.speedKmh === 'number' && isFinite(inp.speedKmh)) {
        speedKmh = inp.speedKmh;
    } else if (inp.rawSignals && inp.rawSignals.speed !== undefined) {
        speedKmh = decodeSpeed(inp.rawSignals.speed);
    }

    if (typeof inp.gear === 'string' && inp.gear) {
        gear = inp.gear;
    } else if (inp.rawSignals && inp.rawSignals.gear !== undefined) {
        gear = decodeGear(inp.rawSignals.gear);
    }

    if (typeof inp.conditionParked === 'boolean') {
        condParked = inp.conditionParked;
    } else if (inp.sleepGuard && typeof inp.sleepGuard.isLockedOrAsleep === 'function' &&
               typeof inp.sleepGuard.getCode === 'function' && inp.sleepGuard.getCode() !== undefined) {
        condParked = !!inp.sleepGuard.isLockedOrAsleep();
    } else if (inp.rawSignals && inp.rawSignals.vehicleCondition !== undefined) {
        const vc = signalsEngine.decodeVehicleCondition(inp.rawSignals.vehicleCondition);
        if (vc && typeof vc.parked === 'boolean') condParked = vc.parked;
    }

    if (speedKmh !== null && isFinite(speedKmh) && speedKmh < 1) return true;
    if (gear === 'P') return true;
    if (condParked === true) return true;
    if (speedKmh !== null && isFinite(speedKmh) && speedKmh >= 1) return false;
    if (condParked === false) return false;
    if (gear === 'D' || gear === 'R' || gear === 'N') return false;
    return null;
}

function isSignalsActive(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const now = (typeof o.nowMs === 'number' && isFinite(o.nowMs)) ? o.nowMs : Date.now();
    const lowPower = o.lowPower !== false;
    if (!lowPower) return { active: true, reason: 'low_power_off' };
    if (o.captureRunning === true) return { active: true, reason: 'capture' };

    const st = (o.activityState && typeof o.activityState === 'object') ? o.activityState : null;
    if (st) expireSignalsWindow(st, now);
    if (st && st.activeUntil && now < st.activeUntil) {
        return { active: true, reason: st.reason || 'explicit', remainingMs: st.activeUntil - now };
    }

    if (o.pageVisible === true && o.activeView === 'signals') {
        if (st) st.unknownParkedSince = 0;
        return { active: true, reason: 'signals_panel_foreground' };
    }

    if (st) st.unknownParkedSince = 0;
    return { active: false, reason: 'low_power_idle' };
}

function shouldStoreSignal(defKey, fieldName, opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const lowPower = o.lowPower !== false;
    if (!lowPower) return { store: true, reason: 'low_power_off', minimal: false };
    if (o.signalsActive === true) return { store: true, reason: 'active', minimal: false };
    const id = String(defKey || '') + '.' + String(fieldName || '');
    if (!MINIMAL_SIGNAL_ALLOWLIST[id]) {
        return { store: false, reason: 'dropped_low_power', minimal: false };
    }
    const now = (typeof o.nowMs === 'number' && isFinite(o.nowMs)) ? o.nowMs : Date.now();
    const throttleMs = (typeof o.throttleMs === 'number' && o.throttleMs >= 0) ? o.throttleMs : MINIMAL_SIGNAL_THROTTLE_MS;
    const lastTs = (o.lastMinimalTs && typeof o.lastMinimalTs[id] === 'number') ? o.lastMinimalTs[id] : 0;
    if (lastTs && (now - lastTs) < throttleMs) {
        return { store: false, reason: 'throttled_minimal', minimal: true };
    }
    return { store: true, reason: 'minimal_allowlist', minimal: true };
}

function computePollIntervalMs(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const lowPower = o.lowPower !== false;
    const pageVisible = o.pageVisible !== false;
    const failures = (typeof o.failures === 'number' && isFinite(o.failures) && o.failures > 0)
        ? Math.floor(o.failures)
        : 0;
    const base = lowPower
        ? (pageVisible ? POLL_INTERVAL_LP_FG_MS : POLL_INTERVAL_LP_BG_MS)
        : POLL_INTERVAL_NORMAL_MS;
    if (failures === 0) return base;
    const mult = Math.pow(2, Math.min(failures, 6));
    return Math.min(POLL_BACKOFF_MAX_MS, base * mult);
}

function shouldRunStatsTick(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    if (o.pageVisible !== true) return false;
    return o.activeView === 'status' || o.activeView === 'dashboard';
}

function computeStatsIntervalMs(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    if (!shouldRunStatsTick(o)) return 0;
    return o.activeView === 'dashboard' ? DASH_REFRESH_MS : STATS_REFRESH_MS;
}

function shouldRenderAfterPoll(prevKey, nextKey, pageVisible) {
    if (!pageVisible) return false;
    return prevKey !== nextKey;
}

function classifyPollError(err) {
    if (!err) {
        return { kind: 'offline', statusText: 'offline', detail: 'Relay unreachable' };
    }
    if (err.code === 'OVERSIZE') {
        const kb = typeof err.bytes === 'number' ? Math.round(err.bytes / 1024) : 0;
        const maxKb = typeof err.maxBytes === 'number' ? Math.round(err.maxBytes / 1024) : 256;
        return {
            kind: 'oversize',
            statusText: 'relay data too large',
            detail: 'Relay data too large' + (kb ? ' (' + kb + 'KB > ' + maxKb + 'KB)' : ' (> ' + maxKb + 'KB)')
        };
    }
    if (err.code === 'TIMEOUT' || /timeout/i.test(String(err.message || ''))) {
        return {
            kind: 'timeout',
            statusText: 'relay timeout',
            detail: 'Relay request timed out (6s)'
        };
    }
    if (err.status === 503) {
        return { kind: 'disabled', statusText: 'disabled', detail: 'Relay disabled (kill switch)' };
    }
    if (err.status === 401 || err.status === 403) {
        return { kind: 'pair_needed', statusText: 'pairing code needed', detail: 'Pairing code needed' };
    }
    return {
        kind: 'offline',
        statusText: 'offline',
        detail: err.status ? ('Relay HTTP ' + err.status) : 'Relay offline'
    };
}

function stripMapBytes(briefing) {
    if (!briefing || typeof briefing !== 'object') return null;
    const out = {};
    const keys = Object.keys(briefing);
    for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (k === 'routes' && briefing.routes && typeof briefing.routes === 'object') {
            const routes = {};
            const rKeys = Object.keys(briefing.routes);
            for (let j = 0; j < rKeys.length; j++) {
                const rk = rKeys[j];
                const r = briefing.routes[rk];
                if (!r || typeof r !== 'object') continue;
                const rc = Object.assign({}, r);
                if (Array.isArray(rc.points)) rc.points = rc.points.slice(0, 200);
                if (rc.map && typeof rc.map === 'object') {
                    const mc = Object.assign({}, rc.map);
                    delete mc.imageGzipB64;
                    delete mc.imageB64;
                    delete mc.rgba;
                    rc.map = mc;
                }
                routes[rk] = rc;
            }
            out.routes = routes;
        } else if (k !== 'imageGzipB64' && k !== 'imageB64' && k !== 'rgba') {
            out[k] = briefing[k];
        }
    }
    return out;
}

function serializeCapped(obj, maxBytes) {
    if (!obj || typeof obj !== 'object') return '';
    try {
        const s = JSON.stringify(obj);
        if (Buffer.byteLength(s, 'utf8') <= (maxBytes || PERSIST_CACHE_MAX_BYTES)) return s;
    } catch (e) {}
    return '';
}

function buildPreparedCodingRequest(option, nowMs) {
    const opt = option && typeof option === 'object' ? option : {};
    const id = String(opt.id || '').trim();
    if (!id) return null;
    const now = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
    return {
        id: 'cod_' + id + '_' + now,
        optionId: id,
        name: String(opt.name || id),
        module: String(opt.module || ''),
        risk: String(opt.risk || 'Low'),
        note: String(opt.note || ''),
        status: spoolAlerts.CODING_PREPARED_STATUS,
        applied: false,
        writePerformed: false,
        ts: now
    };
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
        { key: 'lowPower', label: 'Low power', value: st.lowPower !== false ? 'ON (15s/60s poll)' : 'OFF (3s poll)', dot: st.lowPower !== false ? UI_THEME.liveDot : '#ffd60a' },
        { key: 'rootHelper', label: 'Root helper', value: (st.rootHelperStatus && st.rootHelperStatus.label) ? st.rootHelperStatus.label : 'on-demand', dot: (st.rootHelperStatus && st.rootHelperStatus.state === 'ok') ? UI_THEME.liveDot : ((st.rootHelperStatus && st.rootHelperStatus.state === 'error') ? UI_THEME.errDot : '#aeb6c4') },
        { key: 'killSwitch', label: 'Kill switch', value: 'Relay controlled (x7_disabled)', dot: st.disabled ? UI_THEME.errDot : '#5a6270' }
    ];
}

// =========================================================================
// Live Computer Stats Panel helpers (read-only, bounded, Node-8 compatible)
// =========================================================================

function barColorForPercent(pct) {
    if (pct === null || pct === undefined || typeof pct !== 'number' || !isFinite(pct)) {
        return '#5a6270';
    }
    if (pct < 60) return UI_THEME.liveDot;
    if (pct < 85) return '#ff9f0a';
    return UI_THEME.errDot;
}

function formatBytes(bytes) {
    if (bytes === null || bytes === undefined || typeof bytes !== 'number' || !isFinite(bytes) || bytes < 0) {
        return 'n/a';
    }
    if (bytes < 1024) return Math.round(bytes) + ' B';
    const units = ['KB', 'MB', 'GB', 'TB'];
    let val = bytes / 1024;
    let idx = 0;
    while (val >= 1024 && idx < units.length - 1) {
        val /= 1024;
        idx++;
    }
    if (val >= 100) return Math.round(val) + ' ' + units[idx];
    return (Math.round(val * 10) / 10) + ' ' + units[idx];
}

function formatBytesRate(bytesPerSec) {
    if (bytesPerSec === null || bytesPerSec === undefined || typeof bytesPerSec !== 'number' || !isFinite(bytesPerSec) || bytesPerSec < 0) {
        return 'n/a';
    }
    return formatBytes(bytesPerSec) + '/s';
}

function formatUptime(seconds) {
    if (seconds === null || seconds === undefined || typeof seconds !== 'number' || !isFinite(seconds) || seconds < 0) {
        return 'n/a';
    }
    const total = Math.floor(seconds);
    if (total < 60) return total + 's';
    const days = Math.floor(total / 86400);
    const hours = Math.floor((total % 86400) / 3600);
    const mins = Math.floor((total % 3600) / 60);
    if (days > 0) return days + 'd ' + hours + 'h ' + mins + 'm';
    if (hours > 0) return hours + 'h ' + mins + 'm';
    return mins + 'm';
}

function parseCpuStatLine(line) {
    const parts = String(line || '').trim().split(/\s+/);
    if (parts.length < 5) return null;
    const name = parts[0];
    if (!/^cpu\d*$/.test(name)) return null;
    const nums = [];
    for (let i = 1; i < parts.length; i++) {
        const n = Number(parts[i]);
        if (!isFinite(n) || n < 0) return null;
        nums.push(n);
    }
    const user = nums[0] || 0;
    const nice = nums[1] || 0;
    const system = nums[2] || 0;
    const idle = nums[3] || 0;
    const iowait = nums[4] || 0;
    const irq = nums[5] || 0;
    const softirq = nums[6] || 0;
    const steal = nums[7] || 0;
    const idleAll = idle + iowait;
    const total = user + nice + system + idle + iowait + irq + softirq + steal;
    return {
        name: name,
        user: user,
        nice: nice,
        system: system,
        idle: idle,
        iowait: iowait,
        irq: irq,
        softirq: softirq,
        steal: steal,
        idleAll: idleAll,
        total: total
    };
}

function parseProcStatCpu(text) {
    const lines = String(text || '').split(/\r?\n/);
    let overall = null;
    const cores = [];
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line || line.indexOf('cpu') !== 0) continue;
        const parsed = parseCpuStatLine(line);
        if (!parsed) continue;
        if (parsed.name === 'cpu') {
            overall = parsed;
        } else {
            cores.push(parsed);
        }
    }
    return { overall: overall, cores: cores };
}

function cpuUsagePercent(prev, curr) {
    if (!prev || !curr) return null;
    if (typeof prev.total !== 'number' || typeof curr.total !== 'number') return null;
    const prevIdle = (typeof prev.idleAll === 'number') ? prev.idleAll : ((prev.idle || 0) + (prev.iowait || 0));
    const currIdle = (typeof curr.idleAll === 'number') ? curr.idleAll : ((curr.idle || 0) + (curr.iowait || 0));
    const totalDelta = curr.total - prev.total;
    const idleDelta = currIdle - prevIdle;
    if (!isFinite(totalDelta) || !isFinite(idleDelta) || totalDelta <= 0) return null;
    const busy = totalDelta - idleDelta;
    const rawPct = (busy / totalDelta) * 100;
    if (!isFinite(rawPct)) return null;
    const clamped = Math.max(0, Math.min(100, rawPct));
    return Math.round(clamped * 10) / 10;
}

function parseMeminfo(text) {
    const lines = String(text || '').split(/\r?\n/);
    const map = {};
    for (let i = 0; i < lines.length; i++) {
        const m = /^([A-Za-z0-9_()]+):\s+(\d+)(?:\s+([A-Za-z]+))?/.exec(lines[i].trim());
        if (!m) continue;
        const val = Number(m[2]);
        if (!isFinite(val)) continue;
        const unit = (m[3] || 'kB').toLowerCase();
        map[m[1]] = unit === 'b' ? val : (unit === 'mb' ? val * 1024 * 1024 : val * 1024);
    }
    const totalBytes = typeof map.MemTotal === 'number' ? map.MemTotal : null;
    const freeBytes = typeof map.MemFree === 'number' ? map.MemFree : null;
    const availableBytes = typeof map.MemAvailable === 'number' ? map.MemAvailable : null;
    const buffersBytes = typeof map.Buffers === 'number' ? map.Buffers : null;
    const cachedBytes = typeof map.Cached === 'number' ? map.Cached : null;
    const swapTotalBytes = typeof map.SwapTotal === 'number' ? map.SwapTotal : null;
    const swapFreeBytes = typeof map.SwapFree === 'number' ? map.SwapFree : null;
    let usedBytes = null;
    if (totalBytes !== null) {
        if (availableBytes !== null) {
            usedBytes = Math.max(0, totalBytes - availableBytes);
        } else if (freeBytes !== null) {
            usedBytes = Math.max(0, totalBytes - freeBytes);
        }
    }
    let usedPct = null;
    if (totalBytes !== null && totalBytes > 0 && usedBytes !== null) {
        const p = (usedBytes / totalBytes) * 100;
        usedPct = isFinite(p) ? (Math.round(Math.max(0, Math.min(100, p)) * 10) / 10) : null;
    }
    return {
        totalBytes: totalBytes,
        freeBytes: freeBytes,
        availableBytes: availableBytes,
        usedBytes: usedBytes,
        buffersBytes: buffersBytes,
        cachedBytes: cachedBytes,
        swapTotalBytes: swapTotalBytes,
        swapFreeBytes: swapFreeBytes,
        usedPct: usedPct
    };
}

function parseNetDev(text) {
    const lines = String(text || '').split(/\r?\n/);
    const out = {};
    for (let i = 2; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;
        const colon = line.indexOf(':');
        if (colon <= 0) continue;
        const iface = line.slice(0, colon).trim();
        if (!iface) continue;
        const cols = line.slice(colon + 1).trim().split(/\s+/);
        if (cols.length < 11) continue;
        const rxBytes = Number(cols[0]);
        const rxPackets = Number(cols[1]);
        const rxErrs = Number(cols[2]);
        const txBytes = Number(cols[8]);
        const txPackets = Number(cols[9]);
        const txErrs = Number(cols[10]);
        if (!isFinite(rxBytes) || !isFinite(txBytes)) continue;
        out[iface] = {
            iface: iface,
            rxBytes: rxBytes,
            rxPackets: isFinite(rxPackets) ? rxPackets : 0,
            rxErrs: isFinite(rxErrs) ? rxErrs : 0,
            txBytes: txBytes,
            txPackets: isFinite(txPackets) ? txPackets : 0,
            txErrs: isFinite(txErrs) ? txErrs : 0
        };
    }
    return out;
}

function parseDfOutput(text) {
    const rawLines = String(text || '').split(/\r?\n/);
    const entries = [];
    const byMount = {};
    let pendingFs = null;
    for (let i = 1; i < rawLines.length; i++) {
        const line = rawLines[i].trim();
        if (!line) continue;
        const cols = line.split(/\s+/);
        if (cols.length === 1) {
            pendingFs = cols[0];
            continue;
        }
        let filesystem = '';
        let size = '';
        let used = '';
        let avail = '';
        let pctStr = '';
        let mount = '';
        if (pendingFs && cols.length >= 5) {
            filesystem = pendingFs;
            size = cols[0];
            used = cols[1];
            avail = cols[2];
            pctStr = cols[3];
            mount = cols.slice(4).join(' ');
            pendingFs = null;
        } else if (cols.length >= 6) {
            pendingFs = null;
            filesystem = cols[0];
            size = cols[1];
            used = cols[2];
            avail = cols[3];
            pctStr = cols[4];
            mount = cols.slice(5).join(' ');
        } else {
            pendingFs = null;
            continue;
        }
        const pm = /^(\d{1,3})%$/.exec(pctStr);
        const usePct = pm ? Math.max(0, Math.min(100, parseInt(pm[1], 10))) : null;
        const entry = {
            filesystem: redactSecrets(filesystem).slice(0, 64),
            size: size,
            used: used,
            avail: avail,
            usePct: usePct,
            mount: mount
        };
        entries.push(entry);
        byMount[mount] = entry;
    }
    return { entries: entries, byMount: byMount };
}

function resolveDiskMount(byMount, targetMount) {
    if (!byMount || typeof byMount !== 'object') return null;
    if (byMount[targetMount]) {
        const exact = byMount[targetMount];
        return {
            mount: targetMount,
            resolvedMount: targetMount,
            size: exact.size,
            used: exact.used,
            avail: exact.avail,
            usePct: exact.usePct,
            sameAs: null
        };
    }
    // Longest prefix match (e.g. /var/opt -> /var or /)
    const mounts = Object.keys(byMount);
    let best = null;
    for (let i = 0; i < mounts.length; i++) {
        const m = mounts[i];
        if (m === '/' || targetMount.indexOf(m + '/') === 0) {
            if (!best || m.length > best.length) best = m;
        }
    }
    if (!best) return null;
    const matched = byMount[best];
    return {
        mount: targetMount,
        resolvedMount: best,
        size: matched.size,
        used: matched.used,
        avail: matched.avail,
        usePct: matched.usePct,
        sameAs: best
    };
}

function parseThermalValueC(rawText) {
    const n = Number(String(rawText || '').trim());
    if (!isFinite(n)) return null;
    const c = Math.abs(n) > 200 ? (n / 1000) : n;
    if (c < -50 || c > 150) return null;
    return Math.round(c * 10) / 10;
}

function readThermalTemps(fsApi, opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const maxZones = clampInt(o.maxZones, 1, 32, STATS_MAX_THERMAL_ZONES);
    const thermalRoot = o.thermalRoot || STATS_DEFAULT_THERMAL_ROOT;
    const hwmonRoot = o.hwmonRoot || STATS_DEFAULT_HWMON_ROOT;
    const zones = [];
    if (!fsApi || typeof fsApi.readdirSync !== 'function' || typeof fsApi.readFileSync !== 'function') {
        return { available: false, zones: [], maxC: null };
    }
    let anyRoot = false;
    try {
        const names = fsApi.readdirSync(thermalRoot).slice(0, 64);
        anyRoot = true;
        names.sort();
        for (let i = 0; i < names.length && zones.length < maxZones; i++) {
            const name = names[i];
            if (name.indexOf('thermal_zone') !== 0) continue;
            const zDir = posixJoin(thermalRoot, name);
            try {
                const rawTemp = fsApi.readFileSync(posixJoin(zDir, 'temp'), 'utf8');
                const tempC = parseThermalValueC(rawTemp);
                if (tempC === null) continue;
                let label = name.replace('thermal_zone', 'tz');
                try {
                    const tName = String(fsApi.readFileSync(posixJoin(zDir, 'type'), 'utf8') || '').trim();
                    if (tName) label = redactSecrets(tName).slice(0, 20);
                } catch (e) {}
                zones.push({ label: label, tempC: tempC, source: 'thermal' });
            } catch (e) {}
        }
    } catch (e) {}

    if (zones.length < maxZones) {
        try {
            const hmons = fsApi.readdirSync(hwmonRoot).slice(0, 16);
            anyRoot = true;
            hmons.sort();
            for (let hi = 0; hi < hmons.length && zones.length < maxZones; hi++) {
                const hDir = posixJoin(hwmonRoot, hmons[hi]);
                let chipName = hmons[hi];
                try {
                    const nm = String(fsApi.readFileSync(posixJoin(hDir, 'name'), 'utf8') || '').trim();
                    if (nm) chipName = redactSecrets(nm).slice(0, 14);
                } catch (e) {}
                let files = [];
                try { files = fsApi.readdirSync(hDir).slice(0, 64); } catch (e) { continue; }
                files.sort();
                for (let fi = 0; fi < files.length && zones.length < maxZones; fi++) {
                    const fn = files[fi];
                    const tm = /^(temp\d+)_input$/.exec(fn);
                    if (!tm) continue;
                    try {
                        const tempC = parseThermalValueC(fsApi.readFileSync(posixJoin(hDir, fn), 'utf8'));
                        if (tempC === null) continue;
                        let lbl = chipName;
                        try {
                            const custom = String(fsApi.readFileSync(posixJoin(hDir, tm[1] + '_label'), 'utf8') || '').trim();
                            if (custom) lbl = redactSecrets(custom).slice(0, 20);
                        } catch (e) {}
                        zones.push({ label: lbl, tempC: tempC, source: 'hwmon' });
                    } catch (e) {}
                }
            }
        } catch (e) {}
    }

    let maxC = null;
    for (let zi = 0; zi < zones.length; zi++) {
        if (maxC === null || zones[zi].tempC > maxC) maxC = zones[zi].tempC;
    }
    return {
        available: zones.length > 0 || anyRoot,
        zones: zones,
        maxC: maxC
    };
}

function pickIpv4FromIfaceList(list) {
    if (!Array.isArray(list)) return null;
    for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        if (!entry || typeof entry !== 'object') continue;
        const fam = entry.family;
        if ((fam === 'IPv4' || fam === 4) && typeof entry.address === 'string' && entry.address) {
            return entry.address;
        }
    }
    return null;
}

let topProcessCache = { ts: 0, prev: {}, rows: [] };
function parseWifiSignal(text) {
    const lines = String(text || '').split(/\r?\n/);
    let fallback = null;
    for (let i = 0; i < lines.length; i++) {
        const m = /^\s*(wlan\d+):\s+\S+\s+\S+\s+(-?\d+(?:\.\d+)?)\.?\s/.exec(lines[i]);
        if (!m) continue;
        const dbm = Math.round(Number(m[2]));
        if (dbm < -100 || dbm > 0) continue;
        if (m[1] === 'wlan0') return dbm;
        if (fallback === null) fallback = dbm;
    }
    return fallback;
}
function sampleTopProcesses(fsApi, procRoot, nowMs) {
    if (!fsApi || typeof fsApi.readdirSync !== 'function') return topProcessCache.rows;
    if (topProcessCache.ts && nowMs - topProcessCache.ts < STATS_SLOW_CACHE_MS) return topProcessCache.rows;
    let entries = [];
    try { entries = fsApi.readdirSync(procRoot); } catch (e) { return topProcessCache.rows; }
    const cur = {}, rows = [], elapsed = topProcessCache.ts ? (nowMs - topProcessCache.ts) / 1000 : 0;
    for (let i = 0; i < entries.length && i < 900; i++) {
        const pid = entries[i];
        if (!/^\d+$/.test(pid)) continue;
        try {
            const stat = String(fsApi.readFileSync(posixJoin(procRoot, pid + '/stat'), 'utf8') || '');
            const close = stat.lastIndexOf(')');
            if (close < 0) continue;
            const parts = stat.slice(close + 2).split(/\s+/);
            const ticks = Number(parts[11]) + Number(parts[12]);
            if (!isFinite(ticks)) continue;
            let name = stat.slice(stat.indexOf('(') + 1, close);
            try { name = String(fsApi.readFileSync(posixJoin(procRoot, pid + '/comm'), 'utf8') || name).trim() || name; } catch (e) {}
            cur[pid] = ticks;
            const prev = topProcessCache.prev[pid];
            if (elapsed > 0 && typeof prev === 'number' && ticks >= prev) {
                rows.push({ name: redactSecrets(name).slice(0, 24), cpuPct: Math.round(((ticks - prev) / 100 / elapsed) * 1000) / 10, pid: Number(pid) });
            }
        } catch (e) {}
    }
    rows.sort(function (a, b) { return b.cpuPct - a.cpuPct; });
    topProcessCache = { ts: nowMs, prev: cur, rows: rows.length ? rows.slice(0, 5) : topProcessCache.rows };
    return topProcessCache.rows;
}

function sampleSystemStats(deps) {
    const d = deps && typeof deps === 'object' ? deps : {};
    const fsApi = d.fs !== undefined ? d.fs : fs;
    const osApi = d.os !== undefined ? d.os : osMod;
    const nowMs = (typeof d.nowMs === 'number' && isFinite(d.nowMs)) ? d.nowMs : Date.now();
    const wallStart = Date.now();
    const prev = d.prev && typeof d.prev === 'object' ? d.prev : null;
    const procRoot = d.procRoot || STATS_DEFAULT_PROC_ROOT;
    const elapsedSec = (prev && typeof prev.ts === 'number' && nowMs > prev.ts)
        ? ((nowMs - prev.ts) / 1000)
        : null;
    // 500ms ticks read only /proc/stat + /proc/meminfo (+loadavg/uptime).
    // Slow data (proc count, network, Wi-Fi, thermal, mounts) reuses prev
    // sample for STATS_SLOW_CACHE_MS so live CPU does not add load.
    const prevSlow = (prev && prev._slow && typeof prev._slow === 'object') ? prev._slow : null;
    const slowFresh = !!(prevSlow && prevSlow.procRoot === procRoot &&
        typeof prevSlow.ts === 'number' && nowMs >= prevSlow.ts &&
        (nowMs - prevSlow.ts) < STATS_SLOW_CACHE_MS);

    // 1. CPU: loadavg + core count + /proc/stat diff
    let loadAvg = null;
    let osCoreCount = null;
    if (osApi) {
        try {
            if (typeof osApi.loadavg === 'function') {
                const la = osApi.loadavg();
                if (Array.isArray(la) && la.length >= 3) {
                    loadAvg = [
                        isFinite(la[0]) ? (Math.round(la[0] * 100) / 100) : null,
                        isFinite(la[1]) ? (Math.round(la[1] * 100) / 100) : null,
                        isFinite(la[2]) ? (Math.round(la[2] * 100) / 100) : null
                    ];
                }
            }
        } catch (e) {}
        try {
            if (typeof osApi.cpus === 'function') {
                const c = osApi.cpus();
                if (Array.isArray(c) && c.length > 0) osCoreCount = c.length;
            }
        } catch (e) {}
    }

    let parsedStat = null;
    if (fsApi && typeof fsApi.readFileSync === 'function') {
        try {
            parsedStat = parseProcStatCpu(fsApi.readFileSync(posixJoin(procRoot, 'stat'), 'utf8'));
        } catch (e) { parsedStat = null; }
    }
    const prevStat = prev && prev.cpu && prev.cpu._raw ? prev.cpu._raw : null;
    const overallPct = (parsedStat && parsedStat.overall && prevStat && prevStat.overall)
        ? cpuUsagePercent(prevStat.overall, parsedStat.overall)
        : null;
    const coreCount = (parsedStat && parsedStat.cores && parsedStat.cores.length)
        ? parsedStat.cores.length
        : osCoreCount;
    const prevCoresByName = {};
    if (prevStat && Array.isArray(prevStat.cores)) {
        for (let pi = 0; pi < prevStat.cores.length; pi++) {
            prevCoresByName[prevStat.cores[pi].name] = prevStat.cores[pi];
        }
    }
    const coresPct = [];
    if (parsedStat && Array.isArray(parsedStat.cores)) {
        const cap = Math.min(STATS_MAX_CORES, parsedStat.cores.length);
        for (let ci = 0; ci < cap; ci++) {
            const cur = parsedStat.cores[ci];
            const pct = prevCoresByName[cur.name] ? cpuUsagePercent(prevCoresByName[cur.name], cur) : null;
            coresPct.push({ name: cur.name, pct: pct });
        }
    }
    const cpuWarming = !!(parsedStat && parsedStat.overall && !prevStat);

    // 2. RAM: /proc/meminfo preferred (MemAvailable), os.totalmem/freemem fallback
    let mem = {
        available: false,
        source: 'none',
        totalBytes: null,
        usedBytes: null,
        freeBytes: null,
        availableBytes: null,
        usedPct: null,
        swapTotalBytes: null,
        swapFreeBytes: null
    };
    if (fsApi && typeof fsApi.readFileSync === 'function') {
        try {
            const mi = parseMeminfo(fsApi.readFileSync(posixJoin(procRoot, 'meminfo'), 'utf8'));
            if (mi.totalBytes !== null && mi.totalBytes > 0) {
                mem = {
                    available: true,
                    source: 'meminfo',
                    totalBytes: mi.totalBytes,
                    usedBytes: mi.usedBytes,
                    freeBytes: mi.freeBytes,
                    availableBytes: mi.availableBytes,
                    usedPct: mi.usedPct,
                    swapTotalBytes: mi.swapTotalBytes,
                    swapFreeBytes: mi.swapFreeBytes
                };
            }
        } catch (e) {}
    }
    if (!mem.available && osApi) {
        try {
            const tot = typeof osApi.totalmem === 'function' ? osApi.totalmem() : null;
            const fre = typeof osApi.freemem === 'function' ? osApi.freemem() : null;
            if (typeof tot === 'number' && isFinite(tot) && tot > 0) {
                const freeOk = (typeof fre === 'number' && isFinite(fre) && fre >= 0) ? fre : null;
                const used = freeOk !== null ? Math.max(0, tot - freeOk) : null;
                const pct = used !== null ? (Math.round(Math.max(0, Math.min(100, (used / tot) * 100)) * 10) / 10) : null;
                mem = {
                    available: true,
                    source: 'os',
                    totalBytes: tot,
                    usedBytes: used,
                    freeBytes: freeOk,
                    availableBytes: freeOk,
                    usedPct: pct,
                    swapTotalBytes: null,
                    swapFreeBytes: null
                };
            }
        } catch (e) {}
    }

    // 3. Disk: cached df result + optional /proc/mounts count
    const diskIn = d.disk && typeof d.disk === 'object' ? d.disk : null;
    let mountCount = (diskIn && typeof diskIn.mountCount === 'number') ? diskIn.mountCount : null;
    if (slowFresh && typeof prevSlow.mountCount === 'number') mountCount = prevSlow.mountCount;
    if (mountCount === null && fsApi && typeof fsApi.readFileSync === 'function') {
        try {
            const mText = fsApi.readFileSync(posixJoin(procRoot, 'mounts'), 'utf8');
            const mLines = String(mText || '').split(/\r?\n/);
            let cnt = 0;
            for (let mi = 0; mi < mLines.length; mi++) {
                if (mLines[mi].trim()) cnt++;
            }
            mountCount = cnt;
        } catch (e) {}
    }
    const disk = {
        available: !!(diskIn && diskIn.available && (diskIn.root || diskIn.varOpt)),
        ts: diskIn && typeof diskIn.ts === 'number' ? diskIn.ts : null,
        root: diskIn && diskIn.root ? diskIn.root : null,
        varOpt: diskIn && diskIn.varOpt ? diskIn.varOpt : null,
        mountCount: mountCount
    };

    // 4. Uptime & process count
    let uptimeSec = null;
    if (osApi && typeof osApi.uptime === 'function') {
        try {
            const u = osApi.uptime();
            if (typeof u === 'number' && isFinite(u) && u >= 0) uptimeSec = u;
        } catch (e) {}
    }
    let procCount = null;
    let ifaces = [];
    let wlan0Ip = null;
    let wlanBridgeIp = null;
    let netDev = null;
    let leaseInfo = d.leaseInfo !== undefined ? d.leaseInfo : null;
    let thermal = { available: false, zones: [], maxC: null };
    if (slowFresh) {
        procCount = prevSlow.procCount;
        ifaces = prevSlow.ifaces || [];
        wlan0Ip = prevSlow.wlan0Ip;
        wlanBridgeIp = prevSlow.wlanBridgeIp;
        netDev = prevSlow.netDev || null;
        if (leaseInfo === null) leaseInfo = readLeaseInfo({ fs: fsApi });
        thermal = prevSlow.thermal || thermal;
    } else {
        procCount = null;
        if (fsApi && typeof fsApi.readdirSync === 'function') {
            try {
                const entries = fsApi.readdirSync(procRoot);
                let cnt = 0;
                for (let ei = 0; ei < entries.length; ei++) {
                    if (/^\d+$/.test(entries[ei])) cnt++;
                }
                procCount = cnt;
            } catch (e) {}
        }

        // 5. Network: interfaces + /proc/net/dev rx/tx + rate diff + lease
        let rawIfaces = {};
        if (osApi && typeof osApi.networkInterfaces === 'function') {
            try {
                const ni = osApi.networkInterfaces();
                if (ni && typeof ni === 'object') rawIfaces = ni;
            } catch (e) {}
        }
        netDev = null;
        if (fsApi && typeof fsApi.readFileSync === 'function') {
            try {
                netDev = parseNetDev(fsApi.readFileSync(posixJoin(procRoot, 'net/dev'), 'utf8'));
            } catch (e) { netDev = null; }
        }
        const prevNetDev = prev && prev.network && prev.network._netDev ? prev.network._netDev : null;
        wlan0Ip = pickIpv4FromIfaceList(rawIfaces.wlan0);
        wlanBridgeIp = pickIpv4FromIfaceList(rawIfaces.wlan_bridge);

        // Order interfaces: wlan0, wlan_bridge first, then remaining non-lo, then lo
        const seen = {};
        const orderedNames = [];
        const pushName = function (nm) {
            if (!nm || seen[nm]) return;
            seen[nm] = true;
            orderedNames.push(nm);
        };
        if (rawIfaces.wlan0 || (netDev && netDev.wlan0)) pushName('wlan0');
        if (rawIfaces.wlan_bridge || (netDev && netDev.wlan_bridge)) pushName('wlan_bridge');
        const allNames = Object.keys(rawIfaces).concat(netDev ? Object.keys(netDev) : []).sort();
        for (let ni = 0; ni < allNames.length; ni++) {
            if (allNames[ni] !== 'lo') pushName(allNames[ni]);
        }
        if (rawIfaces.lo || (netDev && netDev.lo)) pushName('lo');

        ifaces = [];
        const ifaceCap = Math.min(STATS_MAX_IFACES, orderedNames.length);
        for (let ii = 0; ii < ifaceCap; ii++) {
            const nm = orderedNames[ii];
            const ipv4 = pickIpv4FromIfaceList(rawIfaces[nm]);
            const curDev = netDev && netDev[nm] ? netDev[nm] : null;
            const prevDev = prevNetDev && prevNetDev[nm] ? prevNetDev[nm] : null;
            let rxPerSec = null;
            let txPerSec = null;
            if (curDev && prevDev && elapsedSec !== null && elapsedSec > 0) {
                const drx = curDev.rxBytes - prevDev.rxBytes;
                const dtx = curDev.txBytes - prevDev.txBytes;
                if (drx >= 0 && isFinite(drx)) rxPerSec = drx / elapsedSec;
                if (dtx >= 0 && isFinite(dtx)) txPerSec = dtx / elapsedSec;
            }
            ifaces.push({
                name: redactSecrets(nm).slice(0, 24),
                ipv4: ipv4,
                rxBytes: curDev ? curDev.rxBytes : null,
                txBytes: curDev ? curDev.txBytes : null,
                rxPerSec: rxPerSec,
                txPerSec: txPerSec
            });
        }
        leaseInfo = d.leaseInfo !== undefined ? d.leaseInfo : readLeaseInfo({ fs: fsApi });

        // 6. Thermal sensors
        thermal = readThermalTemps(fsApi, {
            maxZones: STATS_MAX_THERMAL_ZONES,
            thermalRoot: d.thermalRoot || STATS_DEFAULT_THERMAL_ROOT,
            hwmonRoot: d.hwmonRoot || STATS_DEFAULT_HWMON_ROOT
        });
        netDev = netDev;
    }

    // 7. Signals mini row (skipped in low-power computer-stats-only ticks)
    let sigSummary;
    if (d.skipSignals === true && !d.snapshot) {
        sigSummary = {
            present: [],
            missing: [],
            total: 0,
            speedKmh: null,
            gear: null,
            hasGps: false,
            skipped: true
        };
    } else {
        const snap = d.snapshot ? d.snapshot : buildSnapshot(d.rawSignals || {}, nowMs);
        const present = Array.isArray(snap.present) ? snap.present.slice() : [];
        const missing = Array.isArray(snap.missing) ? snap.missing.slice() : [];
        sigSummary = {
            present: present,
            missing: missing,
            total: present.length + missing.length,
            speedKmh: snap.speedKmh,
            gear: snap.gear,
            hasGps: !!snap.gps
        };
    }

    // 8. Relay & capture mini status
    const rel = d.relay && typeof d.relay === 'object' ? d.relay : {};
    const activeUrl = rel.lastEndpoint === 'lan'
        ? (rel.lanUrl || DEFAULT_LAN_URL)
        : (rel.publicUrl || rel.lanUrl || DEFAULT_LAN_URL);
    const relayState = {
        connected: !!rel.connected,
        disabled: !!rel.disabled,
        label: rel.connected ? 'Live' : (rel.disabled ? 'Disabled' : 'Offline'),
        host: relayHostOnly(activeUrl) || relayHostOnly(DEFAULT_LAN_URL),
        lastId: (typeof rel.lastId === 'number' && isFinite(rel.lastId)) ? rel.lastId : 0
    };
    const cap = d.capture && typeof d.capture === 'object' ? d.capture : null;
    const captureInfo = {
        running: !!(cap && cap.running),
        preset: (cap && cap.preset) ? String(cap.preset) : (cap && cap.config && cap.config.preset ? String(cap.config.preset) : null),
        eventCount: (cap && typeof cap.eventCount === 'number') ? cap.eventCount : (cap && Array.isArray(cap.events) ? cap.events.length : 0)
    };

    let wifiSignalDbm = slowFresh ? prevSlow.wifiSignalDbm : null;
    if (!slowFresh && fsApi && typeof fsApi.readFileSync === 'function') {
        try { wifiSignalDbm = parseWifiSignal(fsApi.readFileSync(posixJoin(procRoot, 'net/wireless'), 'utf8')); } catch (e) {}
    }
    const topProcesses = sampleTopProcesses(fsApi, procRoot, nowMs);
    const elapsedSample = Math.max(0, Date.now() - wallStart);
    return {
        ts: nowMs,
        sampleMs: elapsedSample,
        cpu: {
            available: !!(loadAvg || (parsedStat && parsedStat.overall) || coreCount !== null),
            warming: cpuWarming,
            coreCount: coreCount,
            loadAvg: loadAvg,
            overallPct: overallPct,
            coresPct: coresPct,
            _raw: parsedStat
        },
        memory: mem,
        disk: disk,
        system: {
            uptimeSec: uptimeSec,
            procCount: procCount,
            version: APP_VERSION
        },
        network: {
            available: ifaces.length > 0 || !!(leaseInfo && leaseInfo.available),
            wlan0Ip: wlan0Ip,
            wlanBridgeIp: wlanBridgeIp,
            ifaces: ifaces,
            lease: leaseInfo,
            wifiSignalDbm: wifiSignalDbm,
            _netDev: netDev
        },
        thermal: thermal,
        signals: sigSummary,
        relay: relayState,
        capture: captureInfo,
        topProcesses: topProcesses,
        _slow: {
            ts: slowFresh ? prevSlow.ts : nowMs,
            procRoot: procRoot,
            procCount: procCount,
            ifaces: ifaces,
            wlan0Ip: wlan0Ip,
            wlanBridgeIp: wlanBridgeIp,
            netDev: netDev,
            thermal: thermal,
            wifiSignalDbm: wifiSignalDbm,
            mountCount: mountCount
        }
    };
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

// =====================================================================
// X7 AI 0.3.0: Read-only Discovery, Action Log & Event Capture Engine
// =====================================================================

function shortHash(input) {
    const s = String(input == null ? '' : input);
    if (cryptoMod && typeof cryptoMod.createHash === 'function') {
        try {
            return cryptoMod.createHash('sha1').update(s, 'utf8').digest('hex').slice(0, 12);
        } catch (e) {}
    }
    // Pure JS FNV-1a 32-bit fallback
    let h = 2166136261;
    for (let i = 0; i < s.length; i++) {
        h ^= s.charCodeAt(i);
        h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return ('00000000' + h.toString(16)).slice(-8);
}

function clampInt(val, minVal, maxVal, defaultVal) {
    if (val === undefined || val === null || val === '') return defaultVal;
    if (typeof val === 'boolean') return defaultVal;
    let n = NaN;
    if (typeof val === 'number') {
        n = val;
    } else if (typeof val === 'string' && /^-?\d+$/.test(val.trim())) {
        n = Number(val.trim());
    }
    if (!isFinite(n)) return defaultVal;
    n = Math.floor(n);
    if (n < minVal) return minVal;
    if (n > maxVal) return maxVal;
    return n;
}

function posixNormalize(raw) {
    const s = String(raw || '');
    if (pathMod && pathMod.posix && typeof pathMod.posix.normalize === 'function') {
        return pathMod.posix.normalize(s);
    }
    const parts = s.split('/');
    const out = [];
    for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (!p || p === '.') continue;
        if (p === '..') {
            if (out.length) out.pop();
        } else {
            out.push(p);
        }
    }
    return '/' + out.join('/');
}

function posixBasename(p) {
    const s = String(p || '').replace(/\/+$/, '');
    if (!s || s === '/') return '';
    const idx = s.lastIndexOf('/');
    return idx >= 0 ? s.slice(idx + 1) : s;
}

function posixJoin(dir, name) {
    const d = String(dir || '/');
    const n = String(name || '');
    if (d === '/') return '/' + n.replace(/^\/+/, '');
    return d.replace(/\/+$/, '') + '/' + n.replace(/^\/+/, '');
}

function isDeniedSegment(seg) {
    const s = String(seg || '');
    if (!s) return false;
    const low = s.toLowerCase();
    // Explicit sensitive substrings & dotfiles
    if (low === '.ssh' || low === '.gnupg' || low === 'shadow' ||
        low === 'id_rsa' || low === 'id_ed25519' ||
        low === 'authorized_keys' || low === 'known_hosts' ||
        low === 'pair_code' || low === 'paircode' || low === 'x7_token' ||
        low.indexOf('codinghmac') >= 0 ||
        low.indexOf('codinghwpkey') >= 0 ||
        low.indexOf('private_key') >= 0 ||
        low.indexOf('keystore') >= 0 ||
        low.indexOf('id_rsa') >= 0 ||
        low.indexOf('id_ed25519') >= 0 ||
        low.indexOf('pair_code') >= 0 ||
        low.indexOf('x7_token') >= 0) {
        return true;
    }
    if (/\.(pem|key|p12|pfx)$/i.test(s)) return true;
    if (/^\.env(\..+)?$/i.test(s)) return true;
    if (/(^|[^a-z0-9])(secret|secrets|key|keys|token|tokens|cred|credential|credentials|password|passwd|pwd|shadow|ssh|pem|pfx|p12|pair_code|paircode|x7_token|auth|cookie|cookies|netrc|id_rsa|id_ed25519|authorized_keys|known_hosts|keystore|gnupg|private_key|session|sessions)([^a-z0-9]|$)/i.test(s)) {
        return true;
    }
    return false;
}

function isDeniedPath(rawPath) {
    if (typeof rawPath !== 'string') return true;
    if (!rawPath || rawPath.length > DISCOVER_PATH_MAX_LEN) return true;
    if (rawPath.indexOf('\0') >= 0) return true;
    if (rawPath.charAt(0) !== '/') return true;
    const rawSegs = rawPath.split('/');
    for (let i = 0; i < rawSegs.length; i++) {
        if (rawSegs[i] === '..') return true;
    }
    const norm = posixNormalize(rawPath);
    if (!norm || norm.charAt(0) !== '/' || norm.length > DISCOVER_PATH_MAX_LEN) return true;
    // Deny exact paths (/etc/shadow)
    for (let i = 0; i < DISCOVER_DENY_EXACT.length; i++) {
        if (norm === DISCOVER_DENY_EXACT[i]) return true;
    }
    // Deny prefixes (/var/sys/sf and descendants)
    for (let i = 0; i < DISCOVER_DENY_PREFIXES.length; i++) {
        const pref = DISCOVER_DENY_PREFIXES[i];
        if (norm === pref || norm.indexOf(pref + '/') === 0) return true;
    }
    // Explicitly allow /etc/passwd (deny /etc/shadow only)
    if (norm === '/etc/passwd') return false;
    const segs = norm.split('/');
    for (let i = 0; i < segs.length; i++) {
        if (segs[i] && isDeniedSegment(segs[i])) return true;
    }
    return false;
}

function validateDiscoverPath(rawPath) {
    if (typeof rawPath !== 'string') return { ok: false, error: 'path must be a string' };
    if (!rawPath) return { ok: false, error: 'path required' };
    if (rawPath.length > DISCOVER_PATH_MAX_LEN) return { ok: false, error: 'path too long' };
    if (rawPath.indexOf('\0') >= 0) return { ok: false, error: 'invalid path character' };
    if (rawPath.charAt(0) !== '/') return { ok: false, error: 'path must be absolute' };
    const rawSegs = rawPath.split('/');
    for (let i = 0; i < rawSegs.length; i++) {
        if (rawSegs[i] === '..') return { ok: false, error: 'path traversal rejected' };
    }
    const norm = posixNormalize(rawPath);
    if (isDeniedPath(norm)) return { ok: false, error: 'path denied' };
    return { ok: true, path: norm };
}

function resolveAndCheckPath(fsApi, rawPath) {
    const vp = validateDiscoverPath(rawPath);
    if (!vp.ok) return vp;
    const norm = vp.path;
    let resolved = norm;
    if (fsApi && typeof fsApi.realpathSync === 'function') {
        try {
            resolved = posixNormalize(String(fsApi.realpathSync(norm)));
        } catch (e) {
            return { ok: false, error: e && e.code ? String(e.code) : 'ENOENT' };
        }
        if (isDeniedPath(resolved)) {
            return { ok: false, error: 'path denied (symlink target)' };
        }
    }
    return { ok: true, path: norm, resolvedPath: resolved };
}

function isLogTailAllowedPath(normPath) {
    const p = String(normPath || '');
    const base = posixBasename(p);
    if (isLogLikeName(base)) return true;
    for (let i = 0; i < DISCOVER_LOG_ROOTS.length; i++) {
        const root = DISCOVER_LOG_ROOTS[i];
        if (p.indexOf(root + '/') === 0) return true;
    }
    return false;
}

function validateDiscoverKeyword(raw) {
    if (typeof raw !== 'string') return { ok: false, error: 'keyword must be a string' };
    const kw = raw.trim();
    if (kw.length < 2 || kw.length > 64) return { ok: false, error: 'keyword length must be 2-64' };
    if (!/^[A-Za-z0-9 _.\-\/]+$/.test(kw)) return { ok: false, error: 'keyword contains disallowed characters' };
    return { ok: true, keyword: kw.toLowerCase() };
}

function sanitizeKeywordList(params, maxCount, required) {
    const cap = maxCount || DISCOVER_MAX_KEYWORDS;
    const list = [];
    const seen = Object.create(null);
    const rawItems = [];
    if (params && Array.isArray(params.keywords)) {
        for (let i = 0; i < params.keywords.length && i < cap; i++) {
            rawItems.push(params.keywords[i]);
        }
    } else if (params && params.keyword !== undefined && params.keyword !== null && params.keyword !== '') {
        rawItems.push(params.keyword);
    }
    for (let i = 0; i < rawItems.length; i++) {
        const v = validateDiscoverKeyword(rawItems[i]);
        if (!v.ok) return { ok: false, error: v.error };
        if (!seen[v.keyword]) {
            seen[v.keyword] = true;
            list.push(v.keyword);
        }
    }
    if (required && !list.length) {
        return { ok: false, error: 'at least one valid keyword required' };
    }
    return { ok: true, keywords: list };
}

function sanitizePathList(rawArr, maxCount) {
    const cap = maxCount || 8;
    const out = [];
    const seen = Object.create(null);
    if (!Array.isArray(rawArr)) return { ok: true, paths: out };
    const limit = Math.min(rawArr.length, cap);
    for (let i = 0; i < limit; i++) {
        const vp = validateDiscoverPath(rawArr[i]);
        if (!vp.ok) return { ok: false, error: 'invalid path in list: ' + vp.error };
        if (!seen[vp.path]) {
            seen[vp.path] = true;
            out.push(vp.path);
        }
    }
    return { ok: true, paths: out };
}


function rejectUnknownParams(op, params, allowed) {
    const keys = Object.keys(params || {});
    for (let i = 0; i < keys.length; i++) {
        if (allowed.indexOf(keys[i]) < 0) {
            return { ok: false, op: op, params: {}, error: 'unknown param for ' + op + ': ' + keys[i] };
        }
    }
    return null;
}

function validateRootKeywords(raw) {
    if (!Array.isArray(raw) || raw.length < 1 || raw.length > 8) {
        return { ok: false, error: 'keywords must be an array of 1-8 strings' };
    }
    const out = [];
    const seen = Object.create(null);
    for (let i = 0; i < raw.length; i++) {
        if (typeof raw[i] !== 'string') return { ok: false, error: 'keyword must be a string' };
        const kw = raw[i].trim().toLowerCase();
        if (kw.length < 2 || kw.length > 48 || !/^[A-Za-z0-9 _.\-\/]+$/.test(kw)) {
            return { ok: false, error: 'keyword length/characters invalid (2-48)' };
        }
        if (!seen[kw]) { seen[kw] = true; out.push(kw); }
    }
    return { ok: true, keywords: out };
}

function validateDiscoverParams(opRaw, rawParams) {
    const op = typeof opRaw === 'string' ? opRaw.trim().toLowerCase() : '';
    if (DISCOVER_OPS.indexOf(op) < 0) {
        return { ok: false, op: op || null, params: {}, error: 'invalid discover op' };
    }
    const p = (rawParams && typeof rawParams === 'object' && !Array.isArray(rawParams)) ? rawParams : {};

    if (op === 'list') {
        const vp = validateDiscoverPath(p.path !== undefined ? p.path : '/');
        if (!vp.ok) return { ok: false, op: op, params: {}, error: vp.error };
        return {
            ok: true,
            op: op,
            params: {
                path: vp.path,
                depth: clampInt(p.depth, 0, 6, 1),
                limit: clampInt(p.limit, 1, 1000, 300),
                offset: clampInt(p.offset, 0, 100000, 0)
            }
        };
    }

    if (op === 'read') {
        const vp = validateDiscoverPath(p.path);
        if (!vp.ok) return { ok: false, op: op, params: {}, error: vp.error };
        return {
            ok: true,
            op: op,
            params: {
                path: vp.path,
                offset: clampInt(p.offset, 0, 100000000, 0),
                maxBytes: clampInt(p.maxBytes, 1, DISCOVER_MAX_READ_BYTES, 32768)
            }
        };
    }

    if (op === 'search_name') {
        const vp = validateDiscoverPath(p.path !== undefined ? p.path : '/');
        if (!vp.ok) return { ok: false, op: op, params: {}, error: vp.error };
        const kw = sanitizeKeywordList(p, DISCOVER_MAX_KEYWORDS, true);
        if (!kw.ok) return { ok: false, op: op, params: {}, error: kw.error };
        return {
            ok: true,
            op: op,
            params: {
                path: vp.path,
                keywords: kw.keywords,
                depth: clampInt(p.depth, 1, 8, 6),
                limit: clampInt(p.limit, 1, 700, 300),
                visitedCap: clampInt(p.visitedCap, 1, 20000, 20000)
            }
        };
    }

    if (op === 'search_content') {
        const vp = validateDiscoverPath(p.path !== undefined ? p.path : '/var/opt');
        if (!vp.ok) return { ok: false, op: op, params: {}, error: vp.error };
        const kw = sanitizeKeywordList(p, DISCOVER_MAX_KEYWORDS, true);
        if (!kw.ok) return { ok: false, op: op, params: {}, error: kw.error };
        return {
            ok: true,
            op: op,
            params: {
                path: vp.path,
                keywords: kw.keywords,
                depth: clampInt(p.depth, 1, 8, 6),
                limit: clampInt(p.limit, 1, 200, 100),
                visitedCap: clampInt(p.visitedCap, 1, 20000, 20000),
                maxFileBytes: clampInt(p.maxFileBytes, 1, DISCOVER_MAX_SEARCH_FILE_BYTES, DISCOVER_MAX_SEARCH_FILE_BYTES)
            }
        };
    }

    if (op === 'log_tail') {
        const vp = validateDiscoverPath(p.path);
        if (!vp.ok) return { ok: false, op: op, params: {}, error: vp.error };
        if (!isLogTailAllowedPath(vp.path)) {
            return { ok: false, op: op, params: {}, error: 'log_tail path must be log-like or under /var/log, /run, /tmp, /var/opt' };
        }
        return {
            ok: true,
            op: op,
            params: {
                path: vp.path,
                maxBytes: clampInt(p.maxBytes, 1, DISCOVER_MAX_READ_BYTES, 16384),
                lines: clampInt(p.lines, 1, 500, 200)
            }
        };
    }

    if (op === 'proc') {
        let keyword = '';
        if (p.keyword !== undefined && p.keyword !== null && p.keyword !== '') {
            const kv = validateDiscoverKeyword(p.keyword);
            if (!kv.ok) return { ok: false, op: op, params: {}, error: kv.error };
            keyword = kv.keyword;
        }
        return {
            ok: true,
            op: op,
            params: {
                keyword: keyword,
                limit: clampInt(p.limit, 1, 600, 300)
            }
        };
    }

    if (op === 'proc_detail') {
        let pid = NaN;
        if (typeof p.pid === 'number') pid = p.pid;
        else if (typeof p.pid === 'string' && /^\d+$/.test(p.pid.trim())) pid = Number(p.pid.trim());
        if (!isFinite(pid) || Math.floor(pid) !== pid || pid <= 0 || pid > 4194304) {
            return { ok: false, op: op, params: {}, error: 'pid must be a positive integer' };
        }
        return { ok: true, op: op, params: { pid: pid } };
    }

    if (op === 'ports') {
        return {
            ok: true,
            op: op,
            params: {
                limit: clampInt(p.limit, 1, 500, 500)
            }
        };
    }

    if (op === 'services') {
        let keyword = '';
        if (p.keyword !== undefined && p.keyword !== null && p.keyword !== '') {
            const kv = validateDiscoverKeyword(p.keyword);
            if (!kv.ok) return { ok: false, op: op, params: {}, error: kv.error };
            keyword = kv.keyword;
        }
        return {
            ok: true,
            op: op,
            params: {
                keyword: keyword,
                limit: clampInt(p.limit, 1, 600, 300)
            }
        };
    }

    if (op === 'interfaces') {
        let keyword = '';
        if (p.keyword !== undefined && p.keyword !== null && p.keyword !== '') {
            const kv = validateDiscoverKeyword(p.keyword);
            if (!kv.ok) return { ok: false, op: op, params: {}, error: kv.error };
            keyword = kv.keyword;
        }
        return { ok: true, op: op, params: { keyword: keyword } };
    }

    if (op === 'signals' || op === 'activity' || op === 'capture_stop' || op === 'capture_status') {
        return { ok: true, op: op, params: {} };
    }

    if (op === 'root_probe') {
        const badProbe = rejectUnknownParams(op, p, []);
        if (badProbe) return badProbe;
        return { ok: true, op: op, params: {} };
    }

    if (op === 'root_scan') {
        const badScan = rejectUnknownParams(op, p, ['sections', 'cpuSampleMs']);
        if (badScan) return badScan;
        const out = {};
        if (p.sections !== undefined) {
            if (!Array.isArray(p.sections) || p.sections.length < 1 || p.sections.length > ROOT_SCAN_SECTIONS.length) {
                return { ok: false, op: op, params: {}, error: 'sections must be a non-empty array' };
            }
            const cleanSecs = [];
            for (let si = 0; si < p.sections.length; si++) {
                const sName = typeof p.sections[si] === 'string' ? p.sections[si].trim() : '';
                if (ROOT_SCAN_SECTIONS.indexOf(sName) < 0) {
                    return { ok: false, op: op, params: {}, error: 'invalid root_scan section: ' + (sName || '(empty)') };
                }
                if (cleanSecs.indexOf(sName) < 0) cleanSecs.push(sName);
            }
            out.sections = cleanSecs;
        }
        if (p.cpuSampleMs !== undefined) {
            out.cpuSampleMs = clampInt(p.cpuSampleMs, 0, 500, 250);
        }
        return { ok: true, op: op, params: out };
    }

    if (op === 'root_fs_list') {
        const badList = rejectUnknownParams(op, p, ['path', 'depth', 'limit']);
        if (badList) return badList;
        const vpList = validateDiscoverPath(p.path !== undefined ? p.path : '/');
        if (!vpList.ok) return { ok: false, op: op, params: {}, error: vpList.error };
        return { ok: true, op: op, params: {
            path: vpList.path,
            depth: clampInt(p.depth, 0, 4, 1),
            limit: clampInt(p.limit, 1, 300, 300)
        } };
    }

    if (op === 'root_fs_read') {
        const badRead = rejectUnknownParams(op, p, ['path', 'offset', 'maxBytes']);
        if (badRead) return badRead;
        const vpRead = validateDiscoverPath(p.path);
        if (!vpRead.ok) return { ok: false, op: op, params: {}, error: vpRead.error };
        return { ok: true, op: op, params: {
            path: vpRead.path,
            offset: clampInt(p.offset, 0, 100000000, 0),
            maxBytes: clampInt(p.maxBytes, 1, 32768, 32768)
        } };
    }

    if (op === 'root_fs_search') {
        const badSearch = rejectUnknownParams(op, p, ['path', 'keywords', 'mode', 'depth', 'visitedCap', 'limit', 'maxFileBytes']);
        if (badSearch) return badSearch;
        const vpSearch = validateDiscoverPath(p.path !== undefined ? p.path : '/var/opt');
        if (!vpSearch.ok) return { ok: false, op: op, params: {}, error: vpSearch.error };
        const kwRoot = validateRootKeywords(p.keywords);
        if (!kwRoot.ok) return { ok: false, op: op, params: {}, error: kwRoot.error };
        const mode = p.mode === undefined ? 'name' : p.mode;
        if (mode !== 'name' && mode !== 'content') {
            return { ok: false, op: op, params: {}, error: 'mode must be name or content' };
        }
        return { ok: true, op: op, params: {
            path: vpSearch.path,
            keywords: kwRoot.keywords,
            mode: mode,
            depth: clampInt(p.depth, 1, 6, 4),
            visitedCap: clampInt(p.visitedCap, 1, 8000, 8000),
            limit: clampInt(p.limit, 1, 100, 100),
            maxFileBytes: clampInt(p.maxFileBytes, 1, 65536, 65536)
        } };
    }

    if (op === 'root_log_tail') {
        const badLog = rejectUnknownParams(op, p, ['path', 'maxBytes', 'lines']);
        if (badLog) return badLog;
        const vpLog = validateDiscoverPath(p.path);
        if (!vpLog.ok) return { ok: false, op: op, params: {}, error: vpLog.error };
        if (!isLogTailAllowedPath(vpLog.path)) {
            return { ok: false, op: op, params: {}, error: 'root_log_tail path must be log-like or under /var/log, /run, /tmp, /var/opt' };
        }
        return { ok: true, op: op, params: {
            path: vpLog.path,
            maxBytes: clampInt(p.maxBytes, 1, 32768, 32768),
            lines: clampInt(p.lines, 1, 500, 200)
        } };
    }


    if (op === 'root_saved_log_search') {
        const badSaved = rejectUnknownParams(op, p, ['path', 'mode', 'keywords', 'contextLines', 'limit', 'offsetLines', 'maxBytes']);
        if (badSaved) return badSaved;
        if (typeof p.path !== 'string' || !/^\/var\/opt\/mgu-updater\/logs\/[A-Za-z0-9._-]+\.txt\.gz$/.test(p.path)) {
            return { ok: false, op: op, params: {}, error: 'root_saved_log_search path must match /var/opt/mgu-updater/logs/*.txt.gz' };
        }
        const savedMode = p.mode === undefined ? 'search' : p.mode;
        if (savedMode !== 'search' && savedMode !== 'lines') return { ok:false, op:op, params:{}, error:'mode must be search or lines' };
        const outSaved = { path:p.path, mode:savedMode, contextLines:clampInt(p.contextLines,0,3,1), limit:clampInt(p.limit,1,80,60), offsetLines:clampInt(p.offsetLines,0,1000000,0), maxBytes:clampInt(p.maxBytes,1024,8388608,8388608) };
        if (savedMode === 'search') { const kwSaved=validateRootKeywords(p.keywords); if(!kwSaved.ok)return{ok:false,op:op,params:{},error:kwSaved.error}; outSaved.keywords=kwSaved.keywords; }
        return { ok:true, op:op, params:outSaved };
    }

    if (op === 'root_saved_log_download') {
        const badDownload = rejectUnknownParams(op, p, ['path', 'offset', 'maxBytes']);
        if (badDownload) return badDownload;
        if (typeof p.path !== 'string' || !/^\/var\/opt\/mgu-updater\/logs\/[A-Za-z0-9._-]+\.txt\.gz$/.test(p.path)) {
            return { ok:false, op:op, params:{}, error:'root_saved_log_download path must match /var/opt/mgu-updater/logs/*.txt.gz' };
        }
        return { ok:true, op:op, params:{ path:p.path, offset:clampInt(p.offset,0,2097152,0), maxBytes:clampInt(p.maxBytes,1,32768,32768) } };
    }

    if (op === 'preset') {
        const name = typeof p.name === 'string' ? p.name.trim().toLowerCase() : '';
        if (DISCOVER_PRESETS.indexOf(name) < 0) {
            return { ok: false, op: op, params: {}, error: 'invalid preset name' };
        }
        return { ok: true, op: op, params: { name: name } };
    }

    if (op === 'capture_start') {
        const preset = typeof p.preset === 'string' ? p.preset.trim().toLowerCase() : '';
        if (CAPTURE_PRESETS.indexOf(preset) < 0) {
            return { ok: false, op: op, params: {}, error: 'invalid capture preset' };
        }
        const kw = sanitizeKeywordList(p, DISCOVER_MAX_KEYWORDS, false);
        if (!kw.ok) return { ok: false, op: op, params: {}, error: kw.error };
        const lp = sanitizePathList(p.logPaths, 8);
        if (!lp.ok) return { ok: false, op: op, params: {}, error: lp.error };
        const wp = sanitizePathList(p.watchPaths, 16);
        if (!wp.ok) return { ok: false, op: op, params: {}, error: wp.error };
        return {
            ok: true,
            op: op,
            params: {
                preset: preset,
                durationSec: clampInt(p.durationSec, 10, 1800, 300),
                intervalMs: clampInt(p.intervalMs, 500, 10000, 1000),
                keywords: kw.keywords,
                logPaths: lp.paths,
                watchPaths: wp.paths
            }
        };
    }

    return { ok: false, op: op, params: {}, error: 'invalid discover op' };
}

function parseProcNet(text, proto, cap, includeAllStates) {
    const limit = (typeof cap === 'number' && cap > 0) ? cap : 500;
    const isV6 = proto === 'tcp6' || proto === 'udp6';
    const isUdp = proto === 'udp' || proto === 'udp6';
    const lines = String(text || '').split(/\r?\n/);
    const entries = [];
    const stateCounts = Object.create(null);
    let truncated = false;
    for (let i = 1; i < lines.length; i++) {
        const line = lines[i].trim();
        if (!line) continue;
        const cols = line.split(/\s+/);
        if (cols.length < 4) continue;
        const stateHex = cols[3].toUpperCase();
        const stateName = PROC_NET_STATES[stateHex] || stateHex;
        stateCounts[stateName] = (stateCounts[stateName] || 0) + 1;
        if (!includeAllStates) {
            if (!isUdp && stateHex !== '0A') continue;
            if (isUdp && stateHex !== '07' && stateHex !== '01') continue;
        }
        const localParts = cols[1].split(':');
        if (localParts.length !== 2) continue;
        const localPort = parseInt(localParts[1], 16);
        if (!isFinite(localPort)) continue;
        let remoteAddr = '*';
        let remotePort = 0;
        if (cols[2]) {
            const remParts = cols[2].split(':');
            if (remParts.length === 2) {
                remoteAddr = decodeProcNetIp(remParts[0], isV6) || '*';
                const rp = parseInt(remParts[1], 16);
                if (isFinite(rp)) remotePort = rp;
            }
        }
        if (entries.length >= limit) {
            truncated = true;
            break;
        }
        const addr = decodeProcNetIp(localParts[0], isV6) || '*';
        entries.push({
            proto: proto,
            addr: addr,
            port: localPort,
            remoteAddr: remoteAddr,
            remotePort: remotePort,
            state: stateHex,
            stateName: stateName
        });
    }
    return { entries: entries, stateCounts: stateCounts, truncated: truncated };
}

function parseProcNetUdp(text, proto, cap) {
    return parseProcNet(text, proto === 'udp6' ? 'udp6' : 'udp', cap, false);
}

function isInsideExplicitRoot(rootPath, skipPrefix) {
    return rootPath === skipPrefix || rootPath.indexOf(skipPrefix + '/') === 0;
}

function shouldSkipPathForRoot(fullPath, rootPath) {
    for (let i = 0; i < SCAN_KEYWORD_SKIP_PREFIXES.length; i++) {
        const pref = SCAN_KEYWORD_SKIP_PREFIXES[i];
        if (isInsideExplicitRoot(rootPath, pref)) continue;
        if (fullPath === pref || fullPath.indexOf(pref + '/') === 0) return true;
    }
    return false;
}

function readBufferSlice(fsApi, filePath, offset, maxBytes) {
    const off = Math.max(0, offset || 0);
    const len = Math.max(1, maxBytes || 32768);
    let size = null;
    if (fsApi && typeof fsApi.statSync === 'function') {
        try {
            const st = fsApi.statSync(filePath);
            if (st && typeof st.size === 'number') size = st.size;
        } catch (e) {}
    }
    if (size !== null && off >= size) {
        return { buf: Buffer.alloc(0), size: size, eof: true };
    }
    if (typeof fsApi.openSync === 'function' && typeof fsApi.readSync === 'function' && typeof fsApi.closeSync === 'function') {
        const fd = fsApi.openSync(filePath, 'r');
        try {
            const buf = Buffer.alloc(len);
            const n = fsApi.readSync(fd, buf, 0, len, off);
            const slice = buf.slice(0, n);
            const eof = (size !== null) ? (off + n >= size) : (n < len);
            return { buf: slice, size: size !== null ? size : off + n, eof: eof };
        } finally {
            try { fsApi.closeSync(fd); } catch (e) {}
        }
    }
    const raw = fsApi.readFileSync(filePath);
    const full = Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw || ''), 'utf8');
    const totalSize = full.length;
    if (off >= totalSize) return { buf: Buffer.alloc(0), size: totalSize, eof: true };
    const end = Math.min(totalSize, off + len);
    return { buf: full.slice(off, end), size: totalSize, eof: end >= totalSize };
}

function readTailBufferSlice(fsApi, filePath, maxBytes) {
    const cap = Math.max(1, maxBytes || 16384);
    let size = null;
    if (fsApi && typeof fsApi.statSync === 'function') {
        try {
            const st = fsApi.statSync(filePath);
            if (st && typeof st.size === 'number') size = st.size;
        } catch (e) {}
    }
    if (size !== null && size > cap && typeof fsApi.openSync === 'function' && typeof fsApi.readSync === 'function' && typeof fsApi.closeSync === 'function') {
        const fd = fsApi.openSync(filePath, 'r');
        try {
            const buf = Buffer.alloc(cap);
            const startPos = Math.max(0, size - cap);
            const n = fsApi.readSync(fd, buf, 0, cap, startPos);
            return { buf: buf.slice(0, n), size: size, truncated: true };
        } finally {
            try { fsApi.closeSync(fd); } catch (e) {}
        }
    }
    const raw = fsApi.readFileSync(filePath);
    const full = Buffer.isBuffer(raw) ? raw : Buffer.from(String(raw || ''), 'utf8');
    const totalSize = size !== null ? size : full.length;
    if (full.length > cap) {
        return { buf: full.slice(full.length - cap), size: totalSize, truncated: true };
    }
    return { buf: full, size: totalSize, truncated: false };
}

function isBinaryBuffer(buf) {
    if (!buf || !buf.length) return false;
    return buf.indexOf(0) >= 0;
}

function discoverList(fsApi, params, expired) {
    const rc = resolveAndCheckPath(fsApi, params.path);
    if (!rc.ok) return { ok: false, error: rc.error };
    const statFn = typeof fsApi.lstatSync === 'function' ? fsApi.lstatSync.bind(fsApi)
        : (typeof fsApi.statSync === 'function' ? fsApi.statSync.bind(fsApi) : null);
    const collected = [];
    const errors = [];
    let skippedSensitive = 0;
    let truncated = false;
    const hardCollectCap = 5000;

    function metaFor(fullPath, name, st) {
        const type = safeFileType(st);
        const item = {
            path: redactSecrets(fullPath),
            name: redactSecrets(name),
            type: type,
            size: (st && typeof st.size === 'number') ? st.size : null,
            mode: safeFileMode(st),
            mtimeMs: safeMtimeMs(st)
        };
        if (type === 'link' && typeof fsApi.readlinkSync === 'function') {
            try {
                item.linkTarget = redactSecrets(String(fsApi.readlinkSync(fullPath))).slice(0, 240);
            } catch (e) {}
        }
        return item;
    }

    if (params.depth === 0) {
        if (!statFn) return { ok: false, error: 'stat unavailable' };
        try {
            const st = statFn(params.path);
            collected.push(metaFor(params.path, posixBasename(params.path) || '/', st));
        } catch (e) {
            return { ok: false, error: e && e.code ? String(e.code) : 'ENOENT' };
        }
    } else {
        const visitedDirs = Object.create(null);
        const walk = function (dirPath, depth) {
            if (expired()) { truncated = true; return; }
            if (collected.length >= hardCollectCap) { truncated = true; return; }
            if (visitedDirs[dirPath]) return;
            visitedDirs[dirPath] = true;
            let names = [];
            try {
                names = fsApi.readdirSync(dirPath);
            } catch (e) {
                if (errors.length < 20) errors.push({ path: redactSecrets(dirPath), error: e && e.code ? String(e.code) : 'unreadable' });
                return;
            }
            if (!Array.isArray(names)) return;
            for (let i = 0; i < names.length; i++) {
                if (expired() || collected.length >= hardCollectCap) { truncated = true; return; }
                const name = String(names[i]);
                const fullPath = posixJoin(dirPath, name);
                if (isDeniedSegment(name) || isDeniedPath(fullPath)) {
                    skippedSensitive++;
                    continue;
                }
                let st = null;
                if (statFn) {
                    try { st = statFn(fullPath); } catch (e) {}
                }
                const entry = metaFor(fullPath, name, st);
                collected.push(entry);
                // Do NOT traverse symlinks
                if (entry.type === 'dir' && depth < params.depth) {
                    walk(fullPath, depth + 1);
                }
            }
        };
        walk(params.path, 1);
    }

    collected.sort(function (a, b) {
        if (a.path < b.path) return -1;
        if (a.path > b.path) return 1;
        return 0;
    });
    const total = collected.length;
    const offset = params.offset;
    const limit = params.limit;
    const page = collected.slice(offset, offset + limit);
    if (offset + page.length < total) truncated = true;

    return {
        ok: true,
        truncated: truncated,
        data: {
            path: redactSecrets(params.path),
            resolvedPath: redactSecrets(rc.resolvedPath),
            depth: params.depth,
            total: total,
            offset: offset,
            limit: limit,
            skippedSensitive: skippedSensitive,
            entries: page,
            errors: errors
        }
    };
}

function discoverRead(fsApi, params) {
    const rc = resolveAndCheckPath(fsApi, params.path);
    if (!rc.ok) return { ok: false, error: rc.error };
    if (typeof fsApi.statSync === 'function') {
        try {
            const st = fsApi.statSync(rc.resolvedPath);
            if (st && typeof st.isDirectory === 'function' && st.isDirectory()) {
                return { ok: false, error: 'path is a directory' };
            }
        } catch (e) {
            return { ok: false, error: e && e.code ? String(e.code) : 'ENOENT' };
        }
    }
    try {
        const res = readBufferSlice(fsApi, rc.resolvedPath, params.offset, params.maxBytes);
        if (isBinaryBuffer(res.buf)) {
            return {
                ok: true,
                truncated: false,
                data: {
                    path: redactSecrets(params.path),
                    resolvedPath: redactSecrets(rc.resolvedPath),
                    size: res.size,
                    offset: params.offset,
                    bytesReturned: 0,
                    nextOffset: params.offset,
                    eof: true,
                    binary: true
                }
            };
        }
        const rawText = res.buf.toString('utf8');
        const red = redactSecrets(rawText);
        return {
            ok: true,
            truncated: !res.eof,
            data: {
                path: redactSecrets(params.path),
                resolvedPath: redactSecrets(rc.resolvedPath),
                size: res.size,
                offset: params.offset,
                bytesReturned: res.buf.length,
                nextOffset: params.offset + res.buf.length,
                eof: res.eof,
                binary: false,
                content: red
            }
        };
    } catch (e) {
        return { ok: false, error: e && e.code ? String(e.code) : 'unreadable' };
    }
}

function yieldSlice() {
    return new Promise(function (resolve) { setTimeout(resolve, 0); });
}

async function searchNameInRootsAsync(fsApi, roots, keywords, maxDepth, maxEntries, visitedCap, expired, chunkSize) {
    const statFn = typeof fsApi.lstatSync === 'function' ? fsApi.lstatSync.bind(fsApi)
        : (typeof fsApi.statSync === 'function' ? fsApi.statSync.bind(fsApi) : null);
    const yieldEvery = (typeof chunkSize === 'number' && chunkSize > 0) ? chunkSize : 200;
    const countsByKeyword = Object.create(null);
    const entries = [];
    const seen = Object.create(null);
    const visitedDirs = Object.create(null);
    const stack = [];
    let visited = 0;
    let skippedSensitive = 0;
    let truncated = false;

    for (let ri = roots.length - 1; ri >= 0; ri--) {
        const r = roots[ri];
        if (!isDeniedPath(r)) stack.push({ rootPath: r, dirPath: r, depth: 1 });
    }

    while (stack.length > 0) {
        if (expired() || visited >= visitedCap) { truncated = true; break; }
        const frame = stack.pop();
        if (visitedDirs[frame.dirPath]) continue;
        visitedDirs[frame.dirPath] = true;
        let names = [];
        try { names = fsApi.readdirSync(frame.dirPath); } catch (e) { continue; }
        if (!Array.isArray(names)) continue;
        for (let i = 0; i < names.length; i++) {
            if (expired() || visited >= visitedCap) { truncated = true; break; }
            const name = String(names[i]);
            const fullPath = posixJoin(frame.dirPath, name);
            if (shouldSkipPathForRoot(fullPath, frame.rootPath)) continue;
            if (isDeniedSegment(name) || isDeniedPath(fullPath)) {
                skippedSensitive++;
                continue;
            }
            visited++;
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
            const matches = matchScanKeywords(fullPath, name, keywords);
            if (matches.length && !seen[fullPath]) {
                seen[fullPath] = true;
                for (let mi = 0; mi < matches.length; mi++) {
                    const mk = matches[mi];
                    countsByKeyword[mk] = (countsByKeyword[mk] || 0) + 1;
                }
                if (entries.length < maxEntries) {
                    entries.push({
                        path: redactSecrets(fullPath),
                        name: redactSecrets(name),
                        type: type,
                        size: size,
                        mode: mode,
                        mtimeMs: mtimeMs,
                        matches: matches
                    });
                } else {
                    truncated = true;
                }
            }
            if (type === 'dir' && frame.depth < maxDepth) {
                stack.push({ rootPath: frame.rootPath, dirPath: fullPath, depth: frame.depth + 1 });
            }
            if (visited % yieldEvery === 0) await yieldSlice();
        }
    }

    return {
        keywords: keywords.slice(),
        roots: roots.map(function (r) { return redactSecrets(r); }),
        visited: visited,
        skippedSensitive: skippedSensitive,
        countsByKeyword: countsByKeyword,
        entries: entries,
        truncated: truncated
    };
}

async function searchContentInRootsAsync(fsApi, roots, keywords, maxDepth, maxMatches, visitedCap, maxFileBytes, expired, chunkSize) {
    const statFn = typeof fsApi.lstatSync === 'function' ? fsApi.lstatSync.bind(fsApi)
        : (typeof fsApi.statSync === 'function' ? fsApi.statSync.bind(fsApi) : null);
    const yieldEvery = (typeof chunkSize === 'number' && chunkSize > 0) ? chunkSize : 120;
    const matches = [];
    const visitedDirs = Object.create(null);
    const stack = [];
    let visited = 0;
    let filesScanned = 0;
    let skippedBinary = 0;
    let skippedLarge = 0;
    let skippedSensitive = 0;
    let truncated = false;

    const scanFile = function (fullPath) {
        if (matches.length >= maxMatches || expired()) { truncated = true; return; }
        let buf = null;
        try {
            const res = readBufferSlice(fsApi, fullPath, 0, maxFileBytes);
            buf = res.buf;
        } catch (e) { return; }
        if (isBinaryBuffer(buf)) { skippedBinary++; return; }
        filesScanned++;
        const text = buf.toString('utf8');
        const lines = text.split(/\r?\n/);
        for (let li = 0; li < lines.length; li++) {
            if (matches.length >= maxMatches || expired()) { truncated = true; return; }
            const line = lines[li];
            const low = line.toLowerCase();
            for (let ki = 0; ki < keywords.length; ki++) {
                const kw = keywords[ki];
                const idx = low.indexOf(kw);
                if (idx >= 0) {
                    const start = Math.max(0, idx - 60);
                    const rawSnip = line.slice(start, start + DISCOVER_MAX_SNIPPET_LEN).trim();
                    matches.push({
                        path: redactSecrets(fullPath),
                        line: li + 1,
                        keyword: kw,
                        snippet: redactSecrets(rawSnip).slice(0, DISCOVER_MAX_SNIPPET_LEN)
                    });
                    break;
                }
            }
        }
    };

    for (let ri = roots.length - 1; ri >= 0; ri--) {
        const r = roots[ri];
        if (!isDeniedPath(r)) stack.push({ rootPath: r, dirPath: r, depth: 1 });
    }

    while (stack.length > 0) {
        if (expired() || visited >= visitedCap || matches.length >= maxMatches) { truncated = true; break; }
        const frame = stack.pop();
        if (visitedDirs[frame.dirPath]) continue;
        visitedDirs[frame.dirPath] = true;
        let names = [];
        try { names = fsApi.readdirSync(frame.dirPath); } catch (e) { continue; }
        if (!Array.isArray(names)) continue;
        for (let i = 0; i < names.length; i++) {
            if (expired() || visited >= visitedCap || matches.length >= maxMatches) { truncated = true; break; }
            const name = String(names[i]);
            const fullPath = posixJoin(frame.dirPath, name);
            if (shouldSkipPathForRoot(fullPath, frame.rootPath)) continue;
            if (isDeniedSegment(name) || isDeniedPath(fullPath)) {
                skippedSensitive++;
                continue;
            }
            visited++;
            let type = 'other';
            let size = null;
            if (statFn) {
                try {
                    const st = statFn(fullPath);
                    type = safeFileType(st);
                    size = (st && typeof st.size === 'number') ? st.size : null;
                } catch (e) {}
            }
            if (type === 'link') continue;
            if (type === 'dir') {
                if (frame.depth < maxDepth) stack.push({ rootPath: frame.rootPath, dirPath: fullPath, depth: frame.depth + 1 });
            } else if (type === 'file') {
                if (size !== null && size > maxFileBytes) {
                    skippedLarge++;
                    continue;
                }
                scanFile(fullPath);
            }
            if (visited % yieldEvery === 0) await yieldSlice();
        }
    }

    return {
        keywords: keywords.slice(),
        roots: roots.map(function (r) { return redactSecrets(r); }),
        visited: visited,
        filesScanned: filesScanned,
        skippedBinary: skippedBinary,
        skippedLarge: skippedLarge,
        skippedSensitive: skippedSensitive,
        matches: matches,
        truncated: truncated
    };
}

function searchNameInRoots(fsApi, roots, keywords, maxDepth, maxEntries, visitedCap, expired) {
    const statFn = typeof fsApi.lstatSync === 'function' ? fsApi.lstatSync.bind(fsApi)
        : (typeof fsApi.statSync === 'function' ? fsApi.statSync.bind(fsApi) : null);
    const countsByKeyword = Object.create(null);
    const entries = [];
    const seen = Object.create(null);
    const visitedDirs = Object.create(null);
    let visited = 0;
    let skippedSensitive = 0;
    let truncated = false;

    const walk = function (rootPath, dirPath, depth) {
        if (expired() || visited >= visitedCap) { truncated = true; return; }
        if (visitedDirs[dirPath]) return;
        visitedDirs[dirPath] = true;
        let names = [];
        try { names = fsApi.readdirSync(dirPath); } catch (e) { return; }
        if (!Array.isArray(names)) return;
        for (let i = 0; i < names.length; i++) {
            if (expired() || visited >= visitedCap) { truncated = true; return; }
            const name = String(names[i]);
            const fullPath = posixJoin(dirPath, name);
            if (shouldSkipPathForRoot(fullPath, rootPath)) continue;
            if (isDeniedSegment(name) || isDeniedPath(fullPath)) {
                skippedSensitive++;
                continue;
            }
            visited++;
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
            const matches = matchScanKeywords(fullPath, name, keywords);
            if (matches.length && !seen[fullPath]) {
                seen[fullPath] = true;
                for (let mi = 0; mi < matches.length; mi++) {
                    const mk = matches[mi];
                    countsByKeyword[mk] = (countsByKeyword[mk] || 0) + 1;
                }
                if (entries.length < maxEntries) {
                    entries.push({
                        path: redactSecrets(fullPath),
                        name: redactSecrets(name),
                        type: type,
                        size: size,
                        mode: mode,
                        mtimeMs: mtimeMs,
                        matches: matches
                    });
                } else {
                    truncated = true;
                }
            }
            if (type === 'dir' && depth < maxDepth) {
                walk(rootPath, fullPath, depth + 1);
            }
        }
    };

    for (let ri = 0; ri < roots.length; ri++) {
        if (expired() || visited >= visitedCap) { truncated = true; break; }
        const r = roots[ri];
        if (!isDeniedPath(r)) walk(r, r, 1);
    }

    return {
        keywords: keywords.slice(),
        roots: roots.map(function (r) { return redactSecrets(r); }),
        visited: visited,
        skippedSensitive: skippedSensitive,
        countsByKeyword: countsByKeyword,
        entries: entries,
        truncated: truncated
    };
}

function searchContentInRoots(fsApi, roots, keywords, maxDepth, maxMatches, visitedCap, maxFileBytes, expired) {
    const statFn = typeof fsApi.lstatSync === 'function' ? fsApi.lstatSync.bind(fsApi)
        : (typeof fsApi.statSync === 'function' ? fsApi.statSync.bind(fsApi) : null);
    const matches = [];
    const visitedDirs = Object.create(null);
    let visited = 0;
    let filesScanned = 0;
    let skippedBinary = 0;
    let skippedLarge = 0;
    let skippedSensitive = 0;
    let truncated = false;

    const scanFile = function (fullPath) {
        if (matches.length >= maxMatches || expired()) { truncated = true; return; }
        let buf = null;
        try {
            const res = readBufferSlice(fsApi, fullPath, 0, maxFileBytes);
            buf = res.buf;
        } catch (e) {
            return;
        }
        if (isBinaryBuffer(buf)) {
            skippedBinary++;
            return;
        }
        filesScanned++;
        const text = buf.toString('utf8');
        const lines = text.split(/\r?\n/);
        for (let li = 0; li < lines.length; li++) {
            if (matches.length >= maxMatches || expired()) { truncated = true; return; }
            const line = lines[li];
            const low = line.toLowerCase();
            for (let ki = 0; ki < keywords.length; ki++) {
                const kw = keywords[ki];
                const idx = low.indexOf(kw);
                if (idx >= 0) {
                    const start = Math.max(0, idx - 60);
                    const rawSnip = line.slice(start, start + DISCOVER_MAX_SNIPPET_LEN).trim();
                    const snip = redactSecrets(rawSnip).slice(0, DISCOVER_MAX_SNIPPET_LEN);
                    matches.push({
                        path: redactSecrets(fullPath),
                        line: li + 1,
                        keyword: kw,
                        snippet: snip
                    });
                    break;
                }
            }
        }
    };

    const walk = function (rootPath, dirPath, depth) {
        if (expired() || visited >= visitedCap || matches.length >= maxMatches) { truncated = true; return; }
        if (visitedDirs[dirPath]) return;
        visitedDirs[dirPath] = true;
        let names = [];
        try { names = fsApi.readdirSync(dirPath); } catch (e) { return; }
        if (!Array.isArray(names)) return;
        for (let i = 0; i < names.length; i++) {
            if (expired() || visited >= visitedCap || matches.length >= maxMatches) { truncated = true; return; }
            const name = String(names[i]);
            const fullPath = posixJoin(dirPath, name);
            if (shouldSkipPathForRoot(fullPath, rootPath)) continue;
            if (isDeniedSegment(name) || isDeniedPath(fullPath)) {
                skippedSensitive++;
                continue;
            }
            visited++;
            let type = 'other';
            let size = null;
            if (statFn) {
                try {
                    const st = statFn(fullPath);
                    type = safeFileType(st);
                    size = (st && typeof st.size === 'number') ? st.size : null;
                } catch (e) {}
            }
            if (type === 'link') continue;
            if (type === 'dir') {
                if (depth < maxDepth) walk(rootPath, fullPath, depth + 1);
            } else if (type === 'file') {
                if (size !== null && size > maxFileBytes) {
                    skippedLarge++;
                    continue;
                }
                scanFile(fullPath);
            }
        }
    };

    for (let ri = 0; ri < roots.length; ri++) {
        if (expired() || visited >= visitedCap || matches.length >= maxMatches) { truncated = true; break; }
        const r = roots[ri];
        if (!isDeniedPath(r)) walk(r, r, 1);
    }

    return {
        keywords: keywords.slice(),
        roots: roots.map(function (r) { return redactSecrets(r); }),
        visited: visited,
        filesScanned: filesScanned,
        skippedBinary: skippedBinary,
        skippedLarge: skippedLarge,
        skippedSensitive: skippedSensitive,
        matches: matches,
        truncated: truncated
    };
}

function discoverLogTail(fsApi, params) {
    const rc = resolveAndCheckPath(fsApi, params.path);
    if (!rc.ok) return { ok: false, error: rc.error };
    if (!isLogTailAllowedPath(rc.resolvedPath)) {
        return { ok: false, error: 'log_tail resolved path not allowed' };
    }
    try {
        const res = readTailBufferSlice(fsApi, rc.resolvedPath, params.maxBytes);
        if (isBinaryBuffer(res.buf)) {
            return {
                ok: true,
                truncated: false,
                data: {
                    path: redactSecrets(params.path),
                    resolvedPath: redactSecrets(rc.resolvedPath),
                    size: res.size,
                    binary: true,
                    bytesReturned: 0,
                    linesReturned: 0,
                    tail: ''
                }
            };
        }
        const rawText = res.buf.toString('utf8');
        const allLines = rawText.split(/\r?\n/);
        let truncated = res.truncated;
        let selected = allLines;
        if (allLines.length > params.lines) {
            selected = allLines.slice(allLines.length - params.lines);
            truncated = true;
        }
        const red = redactSecrets(selected.join('\n'));
        const capped = capStringBytes(red, params.maxBytes);
        return {
            ok: true,
            truncated: truncated || capped.truncated,
            data: {
                path: redactSecrets(params.path),
                resolvedPath: redactSecrets(rc.resolvedPath),
                size: res.size,
                binary: false,
                bytesReturned: res.buf.length,
                linesReturned: selected.length,
                tail: capped.text
            }
        };
    } catch (e) {
        return { ok: false, error: e && e.code ? String(e.code) : 'unreadable' };
    }
}

function discoverProc(fsApi, procRoot, keywords, limit, expired) {
    const root = procRoot || '/proc';
    const kwList = Array.isArray(keywords)
        ? keywords.filter(function (k) { return typeof k === 'string' && k.length > 0; }).map(function (k) { return k.toLowerCase(); })
        : (typeof keywords === 'string' && keywords ? [keywords.toLowerCase()] : []);
    const entries = [];
    let truncated = false;
    let totalPids = 0;
    try {
        const names = fsApi.readdirSync(root);
        const pids = (Array.isArray(names) ? names : [])
            .filter(function (n) { return /^\d+$/.test(String(n)); })
            .sort(function (a, b) { return Number(a) - Number(b); });
        totalPids = pids.length;
        for (let i = 0; i < pids.length; i++) {
            if (expired()) { truncated = true; break; }
            const pid = pids[i];
            const entry = { pid: Number(pid), name: null, uid: null, vmRss: null, cmdline: '' };
            try {
                const cmdRaw = fsApi.readFileSync(posixJoin(root, pid + '/cmdline'), 'utf8');
                entry.cmdline = redactSecrets(String(cmdRaw || '').replace(/\0+/g, ' ').trim()).slice(0, 240);
            } catch (e) {}
            try {
                const stRaw = String(fsApi.readFileSync(posixJoin(root, pid + '/status'), 'utf8') || '').slice(0, 4096);
                const stLines = stRaw.split(/\r?\n/);
                for (let li = 0; li < stLines.length; li++) {
                    const ln = stLines[li];
                    if (ln.indexOf('Name:') === 0) entry.name = redactSecrets(ln.slice(5).trim()).slice(0, 64);
                    else if (ln.indexOf('Uid:') === 0) entry.uid = ln.slice(4).trim().split(/\s+/)[0] || null;
                    else if (ln.indexOf('VmRSS:') === 0) entry.vmRss = ln.slice(6).trim().slice(0, 40);
                }
            } catch (e) {}
            if (kwList.length) {
                const hay = ((entry.name || '') + ' ' + entry.cmdline).toLowerCase();
                let hit = false;
                for (let ki = 0; ki < kwList.length; ki++) {
                    if (hay.indexOf(kwList[ki]) >= 0) { hit = true; break; }
                }
                if (!hit) continue;
            }
            if (entries.length >= limit) {
                truncated = true;
                break;
            }
            entries.push(entry);
        }
        return { ok: true, truncated: truncated, data: { available: true, totalPids: totalPids, entries: entries } };
    } catch (e) {
        return { ok: true, truncated: false, data: { available: false, totalPids: 0, entries: [], error: e && e.code ? String(e.code) : 'unavailable' } };
    }
}

function discoverProcDetail(fsApi, procRoot, pid) {
    const root = procRoot || '/proc';
    const pidDir = posixJoin(root, String(pid));
    let exists = false;
    if (typeof fsApi.statSync === 'function') {
        try {
            const st = fsApi.statSync(pidDir);
            if (st) exists = true;
        } catch (e) {
            return { ok: false, error: 'pid not found' };
        }
    }
    const statusFields = {};
    let gotAny = exists;
    try {
        const stRaw = String(fsApi.readFileSync(posixJoin(pidDir, 'status'), 'utf8') || '').slice(0, 8192);
        gotAny = true;
        const keep = ['Name', 'State', 'Pid', 'PPid', 'Uid', 'Gid', 'Threads', 'FDSize', 'VmPeak', 'VmSize', 'VmRSS', 'VmData', 'VmStk', 'VmExe', 'VmLib'];
        const stLines = stRaw.split(/\r?\n/);
        for (let i = 0; i < stLines.length; i++) {
            const ln = stLines[i];
            const colon = ln.indexOf(':');
            if (colon <= 0) continue;
            const k = ln.slice(0, colon).trim();
            if (keep.indexOf(k) >= 0) {
                statusFields[k] = redactSecrets(ln.slice(colon + 1).trim()).slice(0, 120);
            }
        }
    } catch (e) {}

    let cmdline = '';
    try {
        cmdline = redactSecrets(String(fsApi.readFileSync(posixJoin(pidDir, 'cmdline'), 'utf8') || '').replace(/\0+/g, ' ').trim()).slice(0, 1024);
        gotAny = true;
    } catch (e) {}

    let statSummary = null;
    try {
        const sRaw = String(fsApi.readFileSync(posixJoin(pidDir, 'stat'), 'utf8') || '').trim();
        gotAny = true;
        const closeParen = sRaw.lastIndexOf(')');
        const openParen = sRaw.indexOf('(');
        if (openParen >= 0 && closeParen > openParen) {
            const comm = sRaw.slice(openParen + 1, closeParen);
            const rest = sRaw.slice(closeParen + 1).trim().split(/\s+/);
            statSummary = {
                comm: redactSecrets(comm).slice(0, 64),
                state: rest[0] || null,
                ppid: rest[1] ? Number(rest[1]) : null,
                threads: rest[17] ? Number(rest[17]) : null,
                rssPages: rest[21] ? Number(rest[21]) : null,
                raw: redactSecrets(sRaw).slice(0, 300)
            };
        } else {
            statSummary = { raw: redactSecrets(sRaw).slice(0, 300) };
        }
    } catch (e) {}

    let cgroup = null;
    try {
        cgroup = redactSecrets(String(fsApi.readFileSync(posixJoin(pidDir, 'cgroup'), 'utf8') || '').trim()).slice(0, 1024);
        gotAny = true;
    } catch (e) {}

    let wchan = null;
    try {
        wchan = redactSecrets(String(fsApi.readFileSync(posixJoin(pidDir, 'wchan'), 'utf8') || '').trim()).slice(0, 128);
        gotAny = true;
    } catch (e) {}

    const fdTargets = [];
    let fdTruncated = false;
    try {
        const fds = fsApi.readdirSync(posixJoin(pidDir, 'fd'));
        gotAny = true;
        if (Array.isArray(fds)) {
            const sorted = fds.slice().sort(function (a, b) { return Number(a) - Number(b); });
            const cap = 100;
            if (sorted.length > cap) fdTruncated = true;
            const limit = Math.min(sorted.length, cap);
            for (let i = 0; i < limit; i++) {
                const fdName = String(sorted[i]);
                if (typeof fsApi.readlinkSync === 'function') {
                    try {
                        const tgt = String(fsApi.readlinkSync(posixJoin(pidDir, 'fd/' + fdName)));
                        fdTargets.push({ fd: fdName, target: redactSecrets(tgt).slice(0, 200) });
                    } catch (e) {}
                }
            }
        }
    } catch (e) {}

    const mapPaths = [];
    const seenMaps = Object.create(null);
    let mapsTruncated = false;
    try {
        const mRaw = String(fsApi.readFileSync(posixJoin(pidDir, 'maps'), 'utf8') || '');
        gotAny = true;
        const mLines = mRaw.split(/\r?\n/);
        for (let i = 0; i < mLines.length; i++) {
            const ln = mLines[i].trim();
            if (!ln) continue;
            const cols = ln.split(/\s+/);
            if (cols.length < 6) continue;
            const p = cols.slice(5).join(' ');
            if (!p || p.charAt(0) !== '/') continue;
            if (seenMaps[p]) continue;
            seenMaps[p] = true;
            if (mapPaths.length >= 100) {
                mapsTruncated = true;
                break;
            }
            mapPaths.push(redactSecrets(p).slice(0, 200));
        }
    } catch (e) {}

    if (!gotAny) return { ok: false, error: 'pid not found' };

    return {
        ok: true,
        truncated: fdTruncated || mapsTruncated,
        data: {
            pid: pid,
            status: statusFields,
            cmdline: cmdline,
            stat: statSummary,
            cgroup: cgroup,
            wchan: wchan,
            fd: fdTargets,
            fdTruncated: fdTruncated,
            maps: mapPaths,
            mapsTruncated: mapsTruncated
        }
    };
}

function discoverPorts(fsApi, procRoot, limit) {
    const root = procRoot || '/proc';
    const cap = clampInt(limit, 1, 500, 500);
    const protos = ['tcp', 'tcp6', 'udp', 'udp6'];
    const entries = [];
    const statesByProto = {};
    let truncated = false;
    let available = false;
    for (let i = 0; i < protos.length; i++) {
        const proto = protos[i];
        const filePath = posixJoin(root, 'net/' + proto);
        try {
            const raw = fsApi.readFileSync(filePath, 'utf8');
            available = true;
            const remaining = Math.max(0, cap - entries.length);
            const parsed = parseProcNet(raw, proto, remaining > 0 ? remaining : 1, true);
            statesByProto[proto] = parsed.stateCounts;
            if (remaining > 0) {
                for (let j = 0; j < parsed.entries.length; j++) {
                    if (entries.length >= cap) { truncated = true; break; }
                    entries.push(parsed.entries[j]);
                }
                if (parsed.truncated) truncated = true;
            } else if (parsed.entries.length > 0) {
                truncated = true;
            }
        } catch (e) {
            statesByProto[proto] = null;
        }
    }
    return {
        ok: true,
        truncated: truncated,
        data: {
            available: available,
            statesByProto: statesByProto,
            entries: entries
        }
    };
}

function discoverServices(fsApi, serviceRoots, keywords, limit, expired) {
    const roots = Array.isArray(serviceRoots) && serviceRoots.length ? serviceRoots : SCAN_SERVICE_ROOTS;
    const kwList = Array.isArray(keywords)
        ? keywords.filter(function (k) { return typeof k === 'string' && k.length > 0; }).map(function (k) { return k.toLowerCase(); })
        : (typeof keywords === 'string' && keywords ? [keywords.toLowerCase()] : []);
    const cap = clampInt(limit, 1, 600, 300);
    const statFn = typeof fsApi.lstatSync === 'function' ? fsApi.lstatSync.bind(fsApi)
        : (typeof fsApi.statSync === 'function' ? fsApi.statSync.bind(fsApi) : null);
    const unitFiles = [];
    const seen = Object.create(null);
    const visitedDirs = Object.create(null);
    let truncated = false;
    let available = false;

    const walk = function (rootLabel, dirPath, depth) {
        if (expired() || unitFiles.length >= cap) { truncated = true; return; }
        if (visitedDirs[dirPath]) return;
        visitedDirs[dirPath] = true;
        let names = [];
        try {
            names = fsApi.readdirSync(dirPath);
            available = true;
        } catch (e) { return; }
        if (!Array.isArray(names)) return;
        for (let i = 0; i < names.length; i++) {
            if (expired() || unitFiles.length >= cap) { truncated = true; return; }
            const name = String(names[i]);
            if (isDeniedSegment(name)) continue;
            const fullPath = posixJoin(dirPath, name);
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
            if (type !== 'dir' && isSystemdUnitName(name) && !seen[fullPath]) {
                let matchesKw = !kwList.length;
                if (!matchesKw) {
                    const nmLow = name.toLowerCase();
                    for (let ki = 0; ki < kwList.length; ki++) {
                        if (nmLow.indexOf(kwList[ki]) >= 0) { matchesKw = true; break; }
                    }
                }
                if (matchesKw) {
                    seen[fullPath] = true;
                    unitFiles.push({
                        root: redactSecrets(rootLabel),
                        path: redactSecrets(fullPath),
                        name: redactSecrets(name),
                        type: type,
                        size: size,
                        mode: mode,
                        mtimeMs: mtimeMs
                    });
                }
            }
            if (type === 'dir' && depth < SCAN_SERVICE_MAX_DEPTH) {
                walk(rootLabel, fullPath, depth + 1);
            }
        }
    };

    for (let i = 0; i < roots.length; i++) {
        if (expired() || unitFiles.length >= cap) { truncated = true; break; }
        walk(roots[i], roots[i], 1);
    }

    return {
        ok: true,
        truncated: truncated,
        data: {
            available: available,
            roots: roots.map(function (r) { return redactSecrets(r); }),
            unitFiles: unitFiles
        }
    };
}

function readSmallTextFileSafe(fsApi, filePath, maxBytes) {
    if (isDeniedPath(filePath)) return { available: false, path: redactSecrets(filePath), error: 'path denied' };
    try {
        const res = readBufferSlice(fsApi, filePath, 0, maxBytes || 8192);
        if (isBinaryBuffer(res.buf)) return { available: true, path: redactSecrets(filePath), binary: true, content: '' };
        return {
            available: true,
            path: redactSecrets(filePath),
            size: res.size,
            truncated: !res.eof,
            content: redactSecrets(res.buf.toString('utf8'))
        };
    } catch (e) {
        return { available: false, path: redactSecrets(filePath), error: e && e.code ? String(e.code) : 'unavailable' };
    }
}

function findRecentLogsInRoots(fsApi, roots, keywords, maxFiles, maxDepth, expired) {
    const statFn = typeof fsApi.lstatSync === 'function' ? fsApi.lstatSync.bind(fsApi)
        : (typeof fsApi.statSync === 'function' ? fsApi.statSync.bind(fsApi) : null);
    const kwList = Array.isArray(keywords)
        ? keywords.filter(Boolean).map(function (k) { return String(k).toLowerCase(); })
        : [];
    const found = [];
    const seen = Object.create(null);
    const visitedDirs = Object.create(null);
    let visited = 0;

    const walk = function (dirPath, depth) {
        if (expired() || visited >= 3000) return;
        if (visitedDirs[dirPath]) return;
        visitedDirs[dirPath] = true;
        let names = [];
        try { names = fsApi.readdirSync(dirPath); } catch (e) { return; }
        if (!Array.isArray(names)) return;
        for (let i = 0; i < names.length; i++) {
            if (expired() || visited >= 3000) return;
            const name = String(names[i]);
            const fullPath = posixJoin(dirPath, name);
            if (isDeniedSegment(name) || isDeniedPath(fullPath)) continue;
            visited++;
            let st = null;
            let type = 'other';
            if (statFn) {
                try { st = statFn(fullPath); type = safeFileType(st); } catch (e) {}
            }
            if (type === 'link') continue;
            if (type === 'dir' && depth < (maxDepth || 3)) {
                walk(fullPath, depth + 1);
            } else if (type === 'file' && isLogLikeName(name) && !seen[fullPath]) {
                let ok = !kwList.length;
                if (!ok) {
                    const low = fullPath.toLowerCase();
                    for (let ki = 0; ki < kwList.length; ki++) {
                        if (low.indexOf(kwList[ki]) >= 0) { ok = true; break; }
                    }
                }
                if (ok) {
                    seen[fullPath] = true;
                    found.push({
                        path: fullPath,
                        size: (st && typeof st.size === 'number') ? st.size : null,
                        mtimeMs: safeMtimeMs(st) || 0
                    });
                }
            }
        }
    };

    for (let i = 0; i < roots.length; i++) {
        if (expired()) break;
        if (!isDeniedPath(roots[i])) walk(roots[i], 1);
    }
    found.sort(function (a, b) { return (b.mtimeMs || 0) - (a.mtimeMs || 0); });
    return found.slice(0, maxFiles || 8);
}

function summarizeOsInterfaces(osApi) {
    const out = {};
    if (!osApi || typeof osApi.networkInterfaces !== 'function') return out;
    try {
        const raw = osApi.networkInterfaces();
        if (raw && typeof raw === 'object') {
            Object.keys(raw).slice(0, 32).forEach(function (ifName) {
                const addrs = Array.isArray(raw[ifName]) ? raw[ifName] : [];
                out[ifName] = addrs.slice(0, 8).map(function (a) {
                    return {
                        family: a && a.family ? a.family : null,
                        address: a && a.address ? redactSecrets(String(a.address)) : null,
                        internal: !!(a && a.internal)
                    };
                });
            });
        }
    } catch (e) {}
    return out;
}

function summarizeIdentity(osApi, procApi, appCwd) {
    const identity = { process: null, os: null, envKeys: [] };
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
            identity.envKeys = Object.keys(procApi.env).sort().slice(0, 200);
        }
    }
    if (osApi && typeof osApi === 'object') {
        const safeCall = function (fnName) {
            try { return typeof osApi[fnName] === 'function' ? osApi[fnName]() : null; }
            catch (e) { return null; }
        };
        const hn = safeCall('hostname');
        identity.os = {
            hostname: hn ? redactSecrets(String(hn)) : null,
            type: safeCall('type'),
            release: safeCall('release'),
            uptime: safeCall('uptime'),
            totalmem: safeCall('totalmem'),
            freemem: safeCall('freemem'),
            loadavg: safeCall('loadavg'),
            networkInterfaces: summarizeOsInterfaces(osApi)
        };
    }
    return identity;
}

async function discoverPreset(presetName, opts, expired) {
    const deps = opts.deps && typeof opts.deps === 'object' ? opts.deps : {};
    const fsApi = deps.fs !== undefined ? deps.fs : fs;
    const osApi = deps.os !== undefined ? deps.os : osMod;
    const procApi = deps.process !== undefined ? deps.process : process;
    const procRoot = opts.procRoot || '/proc';
    const serviceRoots = opts.serviceRoots || SCAN_SERVICE_ROOTS;
    const rawSignals = opts.rawSignals || {};
    const nowFn = typeof opts.nowFn === 'function' ? opts.nowFn : Date.now;
    const leasePath = opts.leasePath || LEASE_PATH;
    const pRoots = opts.presetRoots || {};

    if (presetName === 'seat' || presetName === 'comfort') {
        const nameRoots = pRoots.seatSearchRoots || ['/var/opt', '/etc', '/usr'];
        const contentRoots = pRoots.comfortRoots || ['/var/opt/iteriodev-comfort', '/etc/systemd'];
        const logRoots = pRoots.seatLogRoots || ['/var/opt/iteriodev-comfort', '/var/log', '/run', '/tmp'];
        const proc = discoverProc(fsApi, procRoot, ['comfort', 'seat', 'sitz'], 100, expired);
        const searchName = searchNameInRoots(fsApi, nameRoots, ['seat', 'sitz', 'comfort', 'seatcommand', 'iteriodev'], 6, 150, 10000, expired);
        const searchContent = searchContentInRoots(fsApi, contentRoots, ['seat', 'sitz', 'comfort', 'fold', 'third'], 5, 80, 5000, DISCOVER_MAX_SEARCH_FILE_BYTES, expired);
        const logMeta = findRecentLogsInRoots(fsApi, logRoots, ['comfort', 'seat', 'sitz', 'iteriodev'], 4, 3, expired);
        const logTails = [];
        for (let i = 0; i < logMeta.length; i++) {
            if (expired()) break;
            const t = readTailRedacted(fsApi, logMeta[i].path, 8192);
            logTails.push({ path: redactSecrets(logMeta[i].path), size: logMeta[i].size, mtimeMs: logMeta[i].mtimeMs, tail: t.available ? t.tail : '', available: t.available, truncated: !!t.truncated });
        }
        const services = discoverServices(fsApi, serviceRoots, ['comfort', 'seat', 'sitz'], 100, expired);
        const signals = buildSnapshot(rawSignals, nowFn());
        return {
            ok: true,
            truncated: proc.truncated || searchName.truncated || searchContent.truncated || services.truncated,
            data: {
                preset: presetName,
                proc: proc.data,
                searchName: searchName,
                searchContent: searchContent,
                logs: { available: logMeta.length > 0, files: logTails },
                services: services.data,
                signals: signals
            }
        };
    }

    if (presetName === 'coding') {
        const searchRoots = pRoots.codingRoots || ['/etc', '/usr', '/var'];
        const proc = discoverProc(fsApi, procRoot, ['coding'], 100, expired);
        const searchName = searchNameInRoots(fsApi, searchRoots, ['coding', 'navcoding', 'displaycoding'], 6, 150, 10000, expired);
        const services = discoverServices(fsApi, serviceRoots, ['coding'], 100, expired);
        const versionFiles = (pRoots.versionPaths || ALLOWED_VERSION_PATHS).map(function (vp) {
            return readSmallTextFileSafe(fsApi, vp, 4096);
        });
        return {
            ok: true,
            truncated: proc.truncated || searchName.truncated || services.truncated,
            data: {
                preset: presetName,
                proc: proc.data,
                searchName: searchName,
                services: services.data,
                files: versionFiles
            }
        };
    }

    if (presetName === 'wifi') {
        const uplinkDir = pRoots.uplinkDir || '/run/mgu-uplink';
        const leaseInfo = readLeaseInfo({ fs: fsApi });
        const wifiJson = readSmallTextFileSafe(fsApi, posixJoin(uplinkDir, 'wifi.json'), 8192);
        const wifiFreqsJson = readSmallTextFileSafe(fsApi, posixJoin(uplinkDir, 'wifi-freqs.json'), 8192);
        const interfaces = summarizeOsInterfaces(osApi);
        const ports = discoverPorts(fsApi, procRoot, 150);
        const proc = discoverProc(fsApi, procRoot, ['connman', 'uplink', 'wpa'], 100, expired);
        const uplinkLogs = [posixJoin(uplinkDir, 'uplink.log'), posixJoin(uplinkDir, 'mgu-uplink.log')].map(function (lp) {
            const t = readTailRedacted(fsApi, lp, 8192);
            return { path: redactSecrets(lp), available: t.available, size: t.size || null, truncated: !!t.truncated, tail: t.available ? t.tail : '' };
        });
        return {
            ok: true,
            truncated: ports.truncated || proc.truncated,
            data: {
                preset: presetName,
                lease: leaseInfo,
                wifiJson: wifiJson,
                wifiFreqsJson: wifiFreqsJson,
                interfaces: interfaces,
                ports: ports.data,
                proc: proc.data,
                logs: uplinkLogs
            }
        };
    }

    if (presetName === 'carplay') {
        const searchRoots = pRoots.carplayRoots || ['/etc', '/var/opt'];
        const proc = discoverProc(fsApi, procRoot, ['carplay'], 100, expired);
        const services = discoverServices(fsApi, serviceRoots, ['carplay'], 100, expired);
        const searchName = searchNameInRoots(fsApi, searchRoots, ['carplay'], 6, 150, 10000, expired);
        const ports = discoverPorts(fsApi, procRoot, 150);
        return {
            ok: true,
            truncated: proc.truncated || services.truncated || searchName.truncated || ports.truncated,
            data: {
                preset: presetName,
                proc: proc.data,
                services: services.data,
                searchName: searchName,
                ports: ports.data
            }
        };
    }

    if (presetName === 'store') {
        const storeDirs = pRoots.storeDirs || ['/run/mgu-deploy', '/run/mgu-updater', '/run/mgu-render', '/run/mgu-uplink'];
        const updaterLog = pRoots.updaterLog || '/tmp/mgu-updater.log';
        const proc = discoverProc(fsApi, procRoot, ['mgu', 'deploy', 'updater', 'render', 'uplink'], 100, expired);
        const dirs = {};
        for (let i = 0; i < storeDirs.length; i++) {
            if (expired()) break;
            const d = storeDirs[i];
            const res = discoverList(fsApi, { path: d, depth: 2, limit: 80, offset: 0 }, expired);
            dirs[d] = res.ok ? res.data : { available: false, error: res.error };
        }
        const t = readTailRedacted(fsApi, updaterLog, 8192);
        const ports = discoverPorts(fsApi, procRoot, 150);
        return {
            ok: true,
            truncated: proc.truncated || ports.truncated,
            data: {
                preset: presetName,
                proc: proc.data,
                dirs: dirs,
                logs: { updater: { path: redactSecrets(updaterLog), available: t.available, size: t.size || null, truncated: !!t.truncated, tail: t.available ? t.tail : '' } },
                ports: ports.data
            }
        };
    }

    if (presetName === 'system') {
        const identity = summarizeIdentity(osApi, procApi, opts.appCwd || '');
        const proc = discoverProc(fsApi, procRoot, [], 100, expired);
        const ports = discoverPorts(fsApi, procRoot, 150);
        const svc = discoverServices(fsApi, serviceRoots, [], 600, expired);
        const cmdIds = ['id', 'uname', 'df', 'mount'];
        const cmds = [];
        for (let i = 0; i < cmdIds.length; i++) {
            if (expired()) break;
            cmds.push(await runAllowedExec(deps, cmdIds[i], SCAN_EXEC_TIMEOUT_MS));
        }
        const signals = buildSnapshot(rawSignals, nowFn());
        const lease = leasePath === LEASE_PATH ? readLeaseInfo({ fs: fsApi }) : readSmallTextFileSafe(fsApi, leasePath, 4096);
        return {
            ok: true,
            truncated: proc.truncated || ports.truncated || svc.truncated,
            data: {
                preset: presetName,
                identity: identity,
                proc: proc.data,
                ports: ports.data,
                servicesCount: svc.data && Array.isArray(svc.data.unitFiles) ? svc.data.unitFiles.length : 0,
                commands: cmds,
                signals: signals,
                lease: lease
            }
        };
    }

    return { ok: false, error: 'invalid preset name' };
}

function recordAction(actionLog, entry, maxEntries) {
    const cap = maxEntries || ACTION_LOG_MAX;
    const logArr = Array.isArray(actionLog) ? actionLog : [];
    const item = {
        ts: (entry && typeof entry.ts === 'number') ? entry.ts : Date.now(),
        id: (entry && entry.id !== undefined) ? entry.id : null,
        type: entry && entry.type ? String(entry.type).slice(0, 24) : 'unknown',
        op: entry && entry.op ? redactSecrets(String(entry.op)).slice(0, 48) : null,
        result: entry && entry.result ? redactSecrets(String(entry.result)).slice(0, 120) : '',
        durationMs: (entry && typeof entry.durationMs === 'number' && isFinite(entry.durationMs)) ? Math.max(0, Math.round(entry.durationMs)) : null
    };
    logArr.push(item);
    while (logArr.length > cap) logArr.shift();
    return logArr;
}

function truncateDiscoverReport(report, maxBytes) {
    const cap = (typeof maxBytes === 'number' && maxBytes > 0) ? maxBytes : DISCOVER_MAX_REPORT_BYTES;
    const out = report;
    let bytes = jsonByteLength(out);
    if (bytes <= cap) {
        out.approxBytes = bytes;
        return out;
    }
    out.truncated = true;
    // Preserve data over params echo first.
    if (out.params !== undefined) {
        out.params = { truncated: true };
        bytes = jsonByteLength(out);
        if (bytes <= cap) { out.approxBytes = bytes; return out; }
    }
    const trimArrays = function (obj, maxLen, maxStrLen) {
        if (!obj || typeof obj !== 'object') return;
        if (Array.isArray(obj)) {
            if (obj.length > maxLen) obj.length = maxLen;
            for (let i = 0; i < obj.length; i++) {
                if (typeof obj[i] === 'string' && obj[i].length > maxStrLen) {
                    obj[i] = obj[i].slice(0, maxStrLen);
                } else if (obj[i] && typeof obj[i] === 'object') {
                    trimArrays(obj[i], maxLen, maxStrLen);
                }
            }
            return;
        }
        const keys = Object.keys(obj);
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if (typeof obj[k] === 'string' && obj[k].length > maxStrLen) {
                obj[k] = obj[k].slice(0, maxStrLen);
            } else if (obj[k] && typeof obj[k] === 'object') {
                trimArrays(obj[k], maxLen, maxStrLen);
            }
        }
    };
    const steps = [
        [300, 16384],
        [150, 8192],
        [80, 2048],
        [30, 512],
        [10, 256]
    ];
    for (let i = 0; i < steps.length; i++) {
        if (out.data && typeof out.data === 'object') {
            trimArrays(out.data, steps[i][0], steps[i][1]);
        }
        bytes = jsonByteLength(out);
        if (bytes <= cap) { out.approxBytes = bytes; return out; }
    }
    out.data = { truncated: true, note: 'report exceeded size cap' };
    out.approxBytes = jsonByteLength(out);
    return out;
}

// =====================================================================
// Capture Engine (in-memory, single active capture, cooperative ticks)
// =====================================================================

function resolveCaptureConfig(params, deps, opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const fsApi = (deps && deps.fs !== undefined) ? deps.fs : fs;
    const rawPreset = params.preset;
    const preset = rawPreset === 'wifi474' ? 'wifi' : rawPreset;
    const watchPaths = Array.isArray(params.watchPaths) ? params.watchPaths.slice() : [];
    const logPaths = Array.isArray(params.logPaths) ? params.logPaths.slice() : [];
    const keywords = Array.isArray(params.keywords) ? params.keywords.slice() : [];
    const procFilter = [];
    const expired = function () { return false; };

    const addUnique = function (arr, p, cap) {
        if (!p || arr.length >= cap) return;
        if (isDeniedPath(p)) return;
        if (arr.indexOf(p) < 0) arr.push(p);
    };

    const pRoots = o.presetRoots || {};
    const comfortDir = pRoots.comfortDir || '/var/opt/iteriodev-comfort';
    const uplinkDir = pRoots.uplinkDir || '/run/mgu-uplink';
    const logRoots = pRoots.logRoots || DISCOVER_LOG_ROOTS;

    if (preset === 'seat') {
        addUnique(watchPaths, comfortDir, 16);
        procFilter.push('comfort', 'seat', 'sitz');
        const seatLogs = findRecentLogsInRoots(fsApi, [comfortDir].concat(logRoots), ['comfort', 'seat', 'sitz', 'iteriodev'], 8, 3, expired);
        for (let i = 0; i < seatLogs.length; i++) addUnique(logPaths, seatLogs[i].path, 8);
    } else if (preset === 'wifi') {
        addUnique(watchPaths, posixJoin(uplinkDir, 'lease.json'), 16);
        addUnique(watchPaths, posixJoin(uplinkDir, 'wifi.json'), 16);
        addUnique(watchPaths, posixJoin(uplinkDir, 'wifi-freqs.json'), 16);
        procFilter.push('connman', 'uplink', 'wpa');
        addUnique(logPaths, posixJoin(uplinkDir, 'uplink.log'), 8);
        addUnique(logPaths, posixJoin(uplinkDir, 'mgu-uplink.log'), 8);
    } else if (preset === 'battery') {
        addUnique(watchPaths, posixJoin(uplinkDir, 'lease.json'), 16);
        addUnique(logPaths, posixJoin(uplinkDir, 'uplink.log'), 8);
    } else if (preset === 'trip') {
        // Trip preset focuses on live signal stream diffs (speed/RPM/fuel/GPS)
    } else if (preset === 'faults') {
        if (!keywords.length) {
            for (let i = 0; i < CAPTURE_DEFAULT_FAULTS_KW.length; i++) keywords.push(CAPTURE_DEFAULT_FAULTS_KW[i]);
        }
        const recent = findRecentLogsInRoots(fsApi, logRoots, [], 8, 2, expired);
        for (let i = 0; i < recent.length; i++) addUnique(logPaths, recent[i].path, 8);
    } else if (preset === 'all') {
        addUnique(watchPaths, comfortDir, 16);
        addUnique(watchPaths, posixJoin(uplinkDir, 'lease.json'), 16);
        addUnique(watchPaths, posixJoin(uplinkDir, 'wifi.json'), 16);
        const recent = findRecentLogsInRoots(fsApi, [comfortDir, uplinkDir].concat(logRoots), [], 8, 2, expired);
        for (let i = 0; i < recent.length; i++) addUnique(logPaths, recent[i].path, 8);
    }

    return {
        preset: rawPreset,
        durationSec: params.durationSec,
        intervalMs: params.intervalMs,
        keywords: keywords,
        logPaths: logPaths.slice(0, 8),
        watchPaths: watchPaths.slice(0, 16),
        procFilter: procFilter,
        procRoot: o.procRoot || '/proc',
        uplinkDir: uplinkDir
    };
}

function summarizeCaptureSnapshot(snap) {
    if (!snap || typeof snap !== 'object') return null;
    return {
        ts: snap.ts,
        signals: snap.signals ? {
            speedKmh: snap.signals.speedKmh,
            gear: snap.signals.gear,
            rpm: snap.signals.rpm !== undefined ? snap.signals.rpm : null,
            v12: snap.signals.v12 !== undefined ? snap.signals.v12 : null,
            soc12Pct: snap.signals.soc12Pct !== undefined ? snap.signals.soc12Pct : null,
            rangeKm: snap.signals.rangeKm !== undefined ? snap.signals.rangeKm : null,
            condition: snap.signals.condition !== undefined ? snap.signals.condition : null,
            present: snap.signals.present
        } : null,
        procCount: snap.procs ? Object.keys(snap.procs).length : 0,
        portCount: snap.ports ? Object.keys(snap.ports).length : 0,
        ifaceCount: snap.ifaces ? Object.keys(snap.ifaces).length : 0,
        leaseAvailable: !!(snap.lease && snap.lease.available),
        wifiAvailable: !!(snap.wifi && snap.wifi.available),
        watchedCount: snap.watched ? Object.keys(snap.watched).length : 0
    };
}

function collectCaptureSnapshot(config, deps, opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const fsApi = (deps && deps.fs !== undefined) ? deps.fs : fs;
    const osApi = (deps && deps.os !== undefined) ? deps.os : osMod;
    const nowMs = (typeof o.nowMs === 'number' && isFinite(o.nowMs)) ? o.nowMs : Date.now();
    const rawSignals = (typeof o.getRawSignals === 'function') ? o.getRawSignals() : (o.rawSignals || {});
    const fieldStore = (typeof o.getFieldStore === 'function') ? o.getFieldStore() : (o.fieldStore || {});
    const v12State = (typeof o.getV12 === 'function') ? o.getV12() : (o.v12 || null);
    const procRoot = (config && config.procRoot) || '/proc';
    const uplinkDir = (config && config.uplinkDir) || '/run/mgu-uplink';
    const noExpire = function () { return false; };

    const fullSig = buildSnapshot(rawSignals, nowMs, { fieldStore: fieldStore, v12: v12State });
    const dec = fullSig.decoded || {};
    const signals = {
        speedKmh: fullSig.speedKmh,
        gear: fullSig.gear,
        rpm: dec.powertrain ? dec.powertrain.rpm : null,
        v12: dec.electrical ? dec.electrical.v12 : null,
        soc12Pct: dec.electrical ? dec.electrical.soc12Pct : null,
        rangeKm: dec.fuelTrip ? dec.fuelTrip.rangeKm : null,
        condition: dec.condition ? dec.condition.stateLabel : null,
        gps: fullSig.gps ? (fullSig.gps.lat + ',' + fullSig.gps.lon) : null,
        present: fullSig.present,
        rawHash: shortHash(JSON.stringify(fullSig.raw || {}))
    };

    const procs = {};
    if (fsApi && typeof fsApi.readdirSync === 'function') {
        const pr = discoverProc(fsApi, procRoot, config && config.procFilter, 400, noExpire);
        if (pr.ok && pr.data && Array.isArray(pr.data.entries)) {
            for (let i = 0; i < pr.data.entries.length; i++) {
                const e = pr.data.entries[i];
                procs[String(e.pid)] = {
                    name: e.name || '',
                    cmdHash: shortHash(e.cmdline || '')
                };
            }
        }
    }

    const ports = {};
    if (fsApi && typeof fsApi.readFileSync === 'function') {
        const po = discoverPorts(fsApi, procRoot, 300);
        if (po.ok && po.data && Array.isArray(po.data.entries)) {
            for (let i = 0; i < po.data.entries.length; i++) {
                const pe = po.data.entries[i];
                const key = pe.proto + ':' + pe.addr + ':' + pe.port + ':' + pe.stateName;
                ports[key] = true;
            }
        }
    }

    const ifaces = {};
    const osIf = summarizeOsInterfaces(osApi);
    Object.keys(osIf).forEach(function (name) {
        ifaces[name] = (osIf[name] || []).map(function (a) { return (a.family || '') + ':' + (a.address || ''); }).sort().join(',');
    });

    const leasePath = posixJoin(uplinkDir, 'lease.json');
    let lease = { available: false, hash: '', summary: '' };
    if (fsApi && typeof fsApi.readFileSync === 'function') {
        try {
            const raw = String(fsApi.readFileSync(leasePath, 'utf8') || '').slice(0, 8192);
            const parsed = JSON.parse(raw);
            const sum = summarizeLease(parsed);
            const sumStr = JSON.stringify(sum || {});
            lease = { available: true, hash: shortHash(raw), summary: redactSecrets(sumStr).slice(0, 200) };
        } catch (e) {}
    }

    let wifi = { available: false, hash: '', summary: '' };
    if (fsApi && typeof fsApi.readFileSync === 'function') {
        const wParts = [];
        ['wifi.json', 'wifi-freqs.json'].forEach(function (fn) {
            try {
                const raw = String(fsApi.readFileSync(posixJoin(uplinkDir, fn), 'utf8') || '').slice(0, 8192);
                wParts.push(fn + ':' + raw);
            } catch (e) {}
        });
        if (wParts.length) {
            const joined = wParts.join('|');
            wifi = { available: true, hash: shortHash(joined), summary: redactSecrets(joined).slice(0, 200) };
        }
    }

    const watched = {};
    const watchList = (config && Array.isArray(config.watchPaths)) ? config.watchPaths : [];
    const statFn = (fsApi && typeof fsApi.lstatSync === 'function') ? fsApi.lstatSync.bind(fsApi)
        : ((fsApi && typeof fsApi.statSync === 'function') ? fsApi.statSync.bind(fsApi) : null);
    for (let i = 0; i < watchList.length; i++) {
        const wp = watchList[i];
        if (isDeniedPath(wp) || !statFn) continue;
        try {
            const st = statFn(wp);
            const type = safeFileType(st);
            const info = {
                exists: true,
                type: type,
                size: (st && typeof st.size === 'number') ? st.size : null,
                mtimeMs: safeMtimeMs(st)
            };
            if (type === 'dir' && typeof fsApi.readdirSync === 'function') {
                const names = fsApi.readdirSync(wp);
                if (Array.isArray(names)) {
                    const sorted = names.slice().sort().slice(0, 200);
                    const metaLines = [];
                    for (let j = 0; j < sorted.length; j++) {
                        const nm = String(sorted[j]);
                        if (isDeniedSegment(nm)) continue;
                        let sz = '', mt = '';
                        try {
                            const cst = statFn(posixJoin(wp, nm));
                            sz = cst && typeof cst.size === 'number' ? String(cst.size) : '';
                            mt = safeMtimeMs(cst) !== null ? String(safeMtimeMs(cst)) : '';
                        } catch (e) {}
                        metaLines.push(nm + ':' + sz + ':' + mt);
                    }
                    info.listingCount = metaLines.length;
                    info.listingHash = shortHash(metaLines.join('\n'));
                }
            } else if (type === 'file' && info.size !== null && info.size <= 65536 && typeof fsApi.readFileSync === 'function') {
                try {
                    const rb = readBufferSlice(fsApi, wp, 0, 65536);
                    if (!isBinaryBuffer(rb.buf)) {
                        info.contentHash = shortHash(rb.buf.toString('utf8'));
                    }
                } catch (e) {}
            }
            watched[wp] = info;
        } catch (e) {
            watched[wp] = { exists: false };
        }
    }

    return {
        ts: nowMs,
        signals: signals,
        procs: procs,
        ports: ports,
        ifaces: ifaces,
        lease: lease,
        wifi: wifi,
        watched: watched
    };
}

function diffCaptureSnapshots(prevSnap, nextSnap, nowMs) {
    const events = [];
    if (!prevSnap || !nextSnap) return events;
    const ts = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();

    // 1. Signal changes
    const pSig = prevSnap.signals || {};
    const nSig = nextSnap.signals || {};
    ['speedKmh', 'gear', 'rpm', 'v12', 'soc12Pct', 'rangeKm', 'condition', 'gps'].forEach(function (field) {
        if (pSig[field] !== nSig[field]) {
            events.push({ ts: ts, type: 'signal_change', detail: { field: field, from: pSig[field] === undefined ? null : pSig[field], to: nSig[field] === undefined ? null : nSig[field] } });
        }
    });
    if (pSig.rawHash && nSig.rawHash && pSig.rawHash !== nSig.rawHash && events.length === 0) {
        events.push({ ts: ts, type: 'signal_change', detail: { field: 'raw', from: pSig.rawHash, to: nSig.rawHash } });
    }

    // 2. Process start / exit
    const pProcs = prevSnap.procs || {};
    const nProcs = nextSnap.procs || {};
    Object.keys(nProcs).forEach(function (pid) {
        if (!pProcs[pid]) {
            events.push({ ts: ts, type: 'proc_start', detail: { pid: Number(pid), name: nProcs[pid].name || '' } });
        }
    });
    Object.keys(pProcs).forEach(function (pid) {
        if (!nProcs[pid]) {
            events.push({ ts: ts, type: 'proc_exit', detail: { pid: Number(pid), name: pProcs[pid].name || '' } });
        }
    });

    // 3. Port open / close
    const pPorts = prevSnap.ports || {};
    const nPorts = nextSnap.ports || {};
    Object.keys(nPorts).forEach(function (pk) {
        if (!pPorts[pk]) events.push({ ts: ts, type: 'port_open', detail: { port: pk } });
    });
    Object.keys(pPorts).forEach(function (pk) {
        if (!nPorts[pk]) events.push({ ts: ts, type: 'port_close', detail: { port: pk } });
    });

    // 4. Interface changes
    const pIf = prevSnap.ifaces || {};
    const nIf = nextSnap.ifaces || {};
    const allIf = Object.create(null);
    Object.keys(pIf).forEach(function (k) { allIf[k] = true; });
    Object.keys(nIf).forEach(function (k) { allIf[k] = true; });
    Object.keys(allIf).forEach(function (k) {
        if ((pIf[k] || '') !== (nIf[k] || '')) {
            events.push({ ts: ts, type: 'iface_change', detail: { iface: k, from: pIf[k] || '', to: nIf[k] || '' } });
        }
    });

    // 5. Lease / WiFi changes
    const pLease = prevSnap.lease || {};
    const nLease = nextSnap.lease || {};
    if (pLease.hash !== nLease.hash || pLease.available !== nLease.available) {
        events.push({ ts: ts, type: 'lease_change', detail: { from: pLease.summary || '', to: nLease.summary || '' } });
    }
    const pWifi = prevSnap.wifi || {};
    const nWifi = nextSnap.wifi || {};
    if (pWifi.hash !== nWifi.hash || pWifi.available !== nWifi.available) {
        events.push({ ts: ts, type: 'wifi_change', detail: { from: pWifi.summary || '', to: nWifi.summary || '' } });
    }

    // 6. Watched files / dirs changes
    const pWatch = prevSnap.watched || {};
    const nWatch = nextSnap.watched || {};
    const allW = Object.create(null);
    Object.keys(pWatch).forEach(function (k) { allW[k] = true; });
    Object.keys(nWatch).forEach(function (k) { allW[k] = true; });
    Object.keys(allW).forEach(function (wp) {
        const a = pWatch[wp] || { exists: false };
        const b = nWatch[wp] || { exists: false };
        if (!a.exists && b.exists) {
            events.push({ ts: ts, type: 'file_change', detail: { path: wp, kind: 'added', size: b.size, mtimeMs: b.mtimeMs } });
        } else if (a.exists && !b.exists) {
            events.push({ ts: ts, type: 'file_change', detail: { path: wp, kind: 'removed' } });
        } else if (a.exists && b.exists) {
            if (b.type === 'dir') {
                if (a.listingHash !== b.listingHash || a.mtimeMs !== b.mtimeMs) {
                    events.push({ ts: ts, type: 'file_change', detail: { path: wp, kind: 'dir_changed', count: b.listingCount, mtimeMs: b.mtimeMs } });
                }
            } else if (a.size !== b.size || a.mtimeMs !== b.mtimeMs || a.contentHash !== b.contentHash) {
                events.push({ ts: ts, type: 'file_change', detail: { path: wp, kind: 'modified', size: b.size, mtimeMs: b.mtimeMs } });
            }
        }
    });

    return events;
}

function appendCaptureEvent(capState, evt) {
    if (!capState || !evt) return capState;
    const redDetail = redactSecrets(evt.detail || {});
    let detailVal = redDetail;
    const detailBytes = jsonByteLength(redDetail);
    if (detailBytes > 1024) {
        detailVal = { truncated: true, preview: capStringBytes(JSON.stringify(redDetail), 600).text };
    }
    const cleanEvt = {
        ts: (typeof evt.ts === 'number' && isFinite(evt.ts)) ? evt.ts : Date.now(),
        type: String(evt.type || 'event').slice(0, 32),
        detail: detailVal
    };
    const evtBytes = jsonByteLength(cleanEvt) + 1;
    capState.events.push(cleanEvt);
    capState.eventCount = (capState.eventCount || 0) + 1;
    capState.approxBytes = (capState.approxBytes || 0) + evtBytes;
    while (capState.events.length > capState.maxEvents || capState.approxBytes > capState.maxBytes) {
        const dropped = capState.events.shift();
        if (!dropped) break;
        capState.dropped = (capState.dropped || 0) + 1;
        capState.approxBytes = Math.max(0, capState.approxBytes - (jsonByteLength(dropped) + 1));
    }
    return capState;
}

function createCaptureState(config, baselineSnap, nowMs, commandId, fsApi) {
    const ts = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
    const logOffsets = {};
    const logPaths = (config && Array.isArray(config.logPaths)) ? config.logPaths : [];
    for (let i = 0; i < logPaths.length; i++) {
        const lp = logPaths[i];
        let size = 0;
        let exists = false;
        if (fsApi && typeof fsApi.statSync === 'function' && !isDeniedPath(lp)) {
            try {
                const st = fsApi.statSync(lp);
                if (st && typeof st.size === 'number') {
                    size = st.size;
                    exists = true;
                }
            } catch (e) {}
        }
        logOffsets[lp] = { offset: size, size: size, exists: exists };
    }
    const state = {
        running: true,
        preset: config.preset,
        commandId: commandId !== undefined ? commandId : null,
        config: config,
        startedAt: ts,
        stoppedAt: null,
        durationSec: config.durationSec,
        intervalMs: config.intervalMs,
        baseline: summarizeCaptureSnapshot(baselineSnap),
        lastSnapshot: baselineSnap,
        logOffsets: logOffsets,
        events: [],
        eventCount: 0,
        dropped: 0,
        approxBytes: 0,
        maxEvents: CAPTURE_MAX_EVENTS,
        maxBytes: CAPTURE_MAX_BYTES,
        ticks: 0
    };
    appendCaptureEvent(state, {
        ts: ts,
        type: 'capture_start',
        detail: {
            preset: config.preset,
            durationSec: config.durationSec,
            intervalMs: config.intervalMs,
            logPaths: logPaths.length,
            watchPaths: (config.watchPaths || []).length
        }
    });
    return state;
}

function followCaptureLogs(capState, deps, nowMs) {
    const fsApi = (deps && deps.fs !== undefined) ? deps.fs : fs;
    if (!fsApi || typeof fsApi.statSync !== 'function') return [];
    const ts = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
    const events = [];
    const logPaths = (capState.config && Array.isArray(capState.config.logPaths)) ? capState.config.logPaths : [];
    const keywords = (capState.config && Array.isArray(capState.config.keywords)) ? capState.config.keywords : [];

    for (let i = 0; i < logPaths.length; i++) {
        const lp = logPaths[i];
        if (isDeniedPath(lp)) continue;
        const stInfo = capState.logOffsets[lp] || { offset: 0, size: 0, exists: false };
        let size = 0;
        try {
            const st = fsApi.statSync(lp);
            if (!st || typeof st.size !== 'number') continue;
            size = st.size;
        } catch (e) {
            stInfo.exists = false;
            capState.logOffsets[lp] = stInfo;
            continue;
        }
        let rotated = false;
        if (size < stInfo.offset) {
            rotated = true;
            stInfo.offset = 0;
        }
        if (size > stInfo.offset) {
            let readStart = stInfo.offset;
            let skippedBytes = 0;
            const delta = size - readStart;
            if (delta > CAPTURE_LOG_TICK_CAP * 4) {
                readStart = size - CAPTURE_LOG_TICK_CAP;
                skippedBytes = readStart - stInfo.offset;
            }
            const toRead = Math.min(size - readStart, CAPTURE_LOG_TICK_CAP);
            try {
                const res = readBufferSlice(fsApi, lp, readStart, toRead);
                const newOffset = readStart + res.buf.length;
                stInfo.offset = newOffset;
                stInfo.size = size;
                stInfo.exists = true;
                capState.logOffsets[lp] = stInfo;
                if (!isBinaryBuffer(res.buf)) {
                    const text = res.buf.toString('utf8');
                    const rawLines = text.split(/\r?\n/).filter(function (ln) { return ln.length > 0; });
                    let keywordHits = 0;
                    const kept = [];
                    for (let li = 0; li < rawLines.length; li++) {
                        const ln = rawLines[li];
                        if (keywords.length) {
                            const low = ln.toLowerCase();
                            let hit = false;
                            for (let ki = 0; ki < keywords.length; ki++) {
                                if (low.indexOf(keywords[ki]) >= 0) { hit = true; break; }
                            }
                            if (hit) {
                                keywordHits++;
                                if (kept.length < 10) kept.push(redactSecrets(ln).slice(0, 180));
                            }
                        } else if (kept.length < 10) {
                            kept.push(redactSecrets(ln).slice(0, 180));
                        }
                    }
                    const detail = {
                        path: redactSecrets(lp),
                        bytes: res.buf.length,
                        lineCount: rawLines.length,
                        keywordHits: keywordHits,
                        lines: kept
                    };
                    if (rotated) detail.rotated = true;
                    if (skippedBytes > 0) detail.skippedBytes = skippedBytes;
                    events.push({ ts: ts, type: 'log_append', detail: detail });
                }
            } catch (e) {
                events.push({ ts: ts, type: 'error', detail: { where: 'log_follow', path: redactSecrets(lp), error: e && e.code ? String(e.code) : 'read_err' } });
            }
        } else if (rotated) {
            stInfo.offset = size;
            stInfo.size = size;
            stInfo.exists = true;
            capState.logOffsets[lp] = stInfo;
            events.push({ ts: ts, type: 'log_append', detail: { path: redactSecrets(lp), bytes: 0, rotated: true, lineCount: 0, keywordHits: 0, lines: [] } });
        } else {
            stInfo.size = size;
            stInfo.exists = true;
            capState.logOffsets[lp] = stInfo;
        }
    }
    return events;
}

function tickCapture(capState, deps, opts) {
    if (!capState || !capState.running) return { ticked: false, shouldStop: false, addedEvents: 0 };
    const o = opts && typeof opts === 'object' ? opts : {};
    const nowMs = (typeof o.nowMs === 'number' && isFinite(o.nowMs)) ? o.nowMs : Date.now();
    const endAt = capState.startedAt + capState.durationSec * 1000;
    if (nowMs >= endAt) {
        return { ticked: false, shouldStop: true, reason: 'timeout', addedEvents: 0 };
    }
    let added = 0;
    try {
        const nextSnap = collectCaptureSnapshot(capState.config, deps, {
            nowMs: nowMs,
            getRawSignals: o.getRawSignals,
            rawSignals: o.rawSignals,
            getFieldStore: o.getFieldStore,
            fieldStore: o.fieldStore,
            getV12: o.getV12,
            v12: o.v12
        });
        const diffEvts = diffCaptureSnapshots(capState.lastSnapshot, nextSnap, nowMs);
        for (let i = 0; i < diffEvts.length; i++) {
            appendCaptureEvent(capState, diffEvts[i]);
            added++;
        }
        capState.lastSnapshot = nextSnap;
        const logEvts = followCaptureLogs(capState, deps, nowMs);
        for (let i = 0; i < logEvts.length; i++) {
            appendCaptureEvent(capState, logEvts[i]);
            added++;
        }
    } catch (e) {
        appendCaptureEvent(capState, { ts: nowMs, type: 'error', detail: { where: 'tick', error: redactSecrets(String(e && e.message || e)).slice(0, 120) } });
        added++;
    }
    capState.ticks = (capState.ticks || 0) + 1;
    return { ticked: true, shouldStop: false, reason: null, addedEvents: added };
}

function getCaptureStatus(capState, nowMs) {
    const ts = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
    if (!capState || !capState.running) {
        return {
            running: false,
            preset: capState ? capState.preset : null,
            eventCount: capState ? capState.eventCount : 0,
            dropped: capState ? capState.dropped : 0,
            lastEvents: capState ? capState.events.slice(-20) : []
        };
    }
    const elapsedMs = Math.max(0, ts - capState.startedAt);
    const totalMs = capState.durationSec * 1000;
    return {
        running: true,
        preset: capState.preset,
        commandId: capState.commandId,
        startedAt: capState.startedAt,
        durationSec: capState.durationSec,
        intervalMs: capState.intervalMs,
        elapsedMs: elapsedMs,
        remainingMs: Math.max(0, totalMs - elapsedMs),
        ticks: capState.ticks || 0,
        eventCount: capState.eventCount || 0,
        storedEvents: capState.events.length,
        dropped: capState.dropped || 0,
        lastEvents: capState.events.slice(-20)
    };
}

function buildCaptureReport(capState, reason, nowMs, actionLog) {
    const ts = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
    const stopReason = reason || 'manual';
    capState.running = false;
    capState.stoppedAt = ts;
    appendCaptureEvent(capState, {
        ts: ts,
        type: stopReason === 'timeout' ? 'capture_timeout' : 'capture_stop',
        detail: { reason: stopReason, ticks: capState.ticks || 0 }
    });
    const report = {
        kind: 'capture',
        version: APP_VERSION,
        readOnly: true,
        preset: capState.preset,
        commandId: capState.commandId,
        reason: stopReason,
        startedAt: capState.startedAt,
        stoppedAt: ts,
        durationMs: Math.max(0, ts - capState.startedAt),
        eventCount: capState.eventCount || 0,
        dropped: capState.dropped || 0,
        ticks: capState.ticks || 0,
        baseline: capState.baseline,
        final: summarizeCaptureSnapshot(capState.lastSnapshot),
        actionLog: Array.isArray(actionLog) ? actionLog.slice(-20) : [],
        events: capState.events.slice(),
        truncated: (capState.dropped || 0) > 0
    };
    let bytes = jsonByteLength(report);
    while (bytes > DISCOVER_MAX_REPORT_BYTES && report.events.length > 0) {
        report.events.shift();
        report.dropped++;
        report.truncated = true;
        bytes = jsonByteLength(report);
    }
    if (bytes > DISCOVER_MAX_REPORT_BYTES && report.actionLog.length > 0) {
        report.actionLog = [];
        report.truncated = true;
        bytes = jsonByteLength(report);
    }
    report.approxBytes = bytes;
    return report;
}

function formatCaptureSummary(report) {
    if (!report || typeof report !== 'object') return 'capture unavailable';
    const kb = typeof report.approxBytes === 'number' ? Math.max(1, Math.round(report.approxBytes / 1024)) : 0;
    return 'capture ' + (report.reason || 'done') + ' (' + (report.preset || '?') + '): events=' +
        (report.eventCount || 0) + (report.dropped ? (' drop=' + report.dropped) : '') +
        (kb ? (' ' + kb + 'KB') : '') +
        (report.truncated ? ' [trunc]' : '');
}

async function runDiscover(options) {
    const opts = options && typeof options === 'object' ? options : {};
    const deps = opts.deps && typeof opts.deps === 'object' ? opts.deps : {};
    const fsApi = deps.fs !== undefined ? deps.fs : fs;
    const osApi = deps.os !== undefined ? deps.os : osMod;
    const procApi = deps.process !== undefined ? deps.process : process;
    const nowFn = typeof opts.nowFn === 'function' ? opts.nowFn : Date.now;
    const startMs = nowFn();
    const timeoutMs = (typeof opts.timeoutMs === 'number' && opts.timeoutMs > 0)
        ? Math.min(DISCOVER_TIMEOUT_MS, opts.timeoutMs)
        : DISCOVER_TIMEOUT_MS;
    const deadlineMs = startMs + timeoutMs;
    const maxReportBytes = (typeof opts.maxReportBytes === 'number' && opts.maxReportBytes > 0)
        ? Math.min(DISCOVER_MAX_REPORT_BYTES, opts.maxReportBytes)
        : DISCOVER_MAX_REPORT_BYTES;

    let timedOut = false;
    function expired() {
        if (nowFn() >= deadlineMs) {
            timedOut = true;
            return true;
        }
        return false;
    }

    const v = validateDiscoverParams(opts.op, opts.params);
    if (!v.ok) {
        return {
            kind: 'discover',
            version: APP_VERSION,
            readOnly: true,
            op: v.op,
            params: {},
            ok: false,
            error: v.error,
            durationMs: Math.max(0, nowFn() - startMs),
            truncated: false,
            data: null,
            approxBytes: 0
        };
    }

    const op = v.op;
    const params = v.params;
    const procRoot = opts.procRoot || '/proc';
    const serviceRoots = opts.serviceRoots || SCAN_SERVICE_ROOTS;
    const vsomeipRoot = opts.vsomeipRoot || DISCOVER_VSOMEIP_ROOT;
    const ifaceRoots = opts.ifaceRoots || DISCOVER_IFACE_ROOTS;
    const rawSignals = opts.rawSignals || {};
    const captureCtx = opts.captureCtx || null;

    let res = { ok: false, error: 'unhandled op' };
    try {
        if (op === 'list') {
            res = discoverList(fsApi, params, expired);
        } else if (op === 'read') {
            res = discoverRead(fsApi, params);
        } else if (op === 'search_name') {
            res = {
                ok: true,
                data: await searchNameInRootsAsync(fsApi, [params.path], params.keywords, params.depth, params.limit, params.visitedCap, expired)
            };
            res.truncated = !!res.data.truncated;
        } else if (op === 'search_content') {
            res = {
                ok: true,
                data: await searchContentInRootsAsync(fsApi, [params.path], params.keywords, params.depth, params.limit, params.visitedCap, params.maxFileBytes, expired)
            };
            res.truncated = !!res.data.truncated;
        } else if (op === 'log_tail') {
            res = discoverLogTail(fsApi, params);
        } else if (op === 'proc') {
            res = discoverProc(fsApi, procRoot, params.keyword ? [params.keyword] : [], params.limit, expired);
        } else if (op === 'proc_detail') {
            res = discoverProcDetail(fsApi, procRoot, params.pid);
        } else if (op === 'ports') {
            res = discoverPorts(fsApi, procRoot, params.limit);
        } else if (op === 'services') {
            res = discoverServices(fsApi, serviceRoots, params.keyword ? [params.keyword] : [], params.limit, expired);
        } else if (op === 'interfaces') {
            const vsRes = discoverList(fsApi, { path: vsomeipRoot, depth: 3, limit: 200, offset: 0 }, expired);
            const kw = params.keyword ? [params.keyword] : ['de.bmw', 'someip', 'vsomeip'];
            const hits = searchNameInRoots(fsApi, ifaceRoots, kw, 5, 200, 10000, expired);
            const sigSnap = buildSnapshot(rawSignals, nowFn());
            res = {
                ok: true,
                truncated: !!(vsRes.truncated || hits.truncated),
                data: {
                    vsomeip: vsRes.ok ? vsRes.data : { available: false, error: vsRes.error },
                    search: hits,
                    manifestSignals: sigSnap.available
                }
            };
        } else if (op === 'signals') {
            res = { ok: true, truncated: false, data: buildSnapshot(rawSignals, nowFn(), { fieldStore: opts.fieldStore || {}, fieldTs: opts.fieldTs || {}, v12: opts.v12 || null, lowPower: typeof opts.lowPower === 'boolean' ? opts.lowPower : undefined }) };
        } else if (op === 'preset') {
            res = await discoverPreset(params.name, opts, expired);
        } else if (op === 'activity') {
            const capState = captureCtx && typeof captureCtx.getState === 'function' ? captureCtx.getState() : null;
            const actLog = Array.isArray(opts.actionLog) ? opts.actionLog.slice(-ACTION_LOG_MAX) : [];
            res = {
                ok: true,
                truncated: false,
                data: {
                    identity: summarizeIdentity(osApi, procApi, opts.appCwd || ''),
                    capture: getCaptureStatus(capState, nowFn()),
                    lastCommand: opts.lastCommand || '',
                    lastResult: opts.lastResult || '',
                    actionLog: actLog,
                    note: 'in-memory only (not persisted across restart)'
                }
            };
        } else if (op === 'capture_start') {
            if (!captureCtx || typeof captureCtx.start !== 'function') {
                res = { ok: false, error: 'capture engine unavailable' };
            } else {
                res = captureCtx.start(params, opts.commandId);
            }
        } else if (op === 'capture_stop') {
            if (!captureCtx || typeof captureCtx.stop !== 'function') {
                res = { ok: false, error: 'capture engine unavailable' };
            } else {
                res = captureCtx.stop();
            }
        } else if (op === 'capture_status') {
            const capState = captureCtx && typeof captureCtx.getState === 'function' ? captureCtx.getState() : null;
            res = { ok: true, truncated: false, data: getCaptureStatus(capState, nowFn()) };
        } else if (op === 'root_probe') {
            const rc = opts.rootClient || rootClient;
            const rp = await rc.probeRootHelper({
                socketPath: opts.rootSocketPath,
                dataDir: opts.rootDataDir,
                timeoutMs: opts.rootTimeoutMs
            });
            res = {
                ok: !!rp.ok,
                error: rp.ok ? null : (rp.error || 'root probe failed'),
                truncated: !!rp.truncated,
                data: rp.ok ? rp.data : null
            };
        } else if (op === 'root_scan') {
            const rc = opts.rootClient || rootClient;
            const rs = await rc.scanRootHelper(params, {
                socketPath: opts.rootSocketPath,
                dataDir: opts.rootDataDir,
                timeoutMs: opts.rootTimeoutMs
            });
            res = {
                ok: !!rs.ok,
                error: rs.ok ? null : (rs.error || 'root scan failed'),
                truncated: !!rs.truncated,
                data: rs.ok ? rs.data : null
            };
        } else if (ROOT_DISCOVER_HELPER_OPS[op]) {
            const rcRoot = opts.rootClient || rootClient;
            const rr = await rcRoot.requestRootHelper(ROOT_DISCOVER_HELPER_OPS[op], params, {
                socketPath: opts.rootSocketPath,
                dataDir: opts.rootDataDir,
                timeoutMs: opts.rootTimeoutMs
            });
            res = {
                ok: !!rr.ok,
                error: rr.ok ? null : (rr.error || (op + ' failed')),
                truncated: !!rr.truncated,
                data: rr.ok ? rr.data : null
            };
        }
    } catch (e) {
        res = { ok: false, error: redactSecrets(String(e && e.message || e)).slice(0, 160) };
    }

    const report = {
        kind: 'discover',
        version: APP_VERSION,
        readOnly: true,
        op: op,
        params: redactSecrets(params),
        ok: !!res.ok,
        error: res.ok ? null : (res.error ? redactSecrets(String(res.error)).slice(0, 160) : 'failed'),
        durationMs: Math.max(0, nowFn() - startMs),
        timedOut: timedOut,
        truncated: !!(timedOut || res.truncated),
        data: res.ok ? res.data : null
    };
    return truncateDiscoverReport(report, maxReportBytes);
}

function formatDiscoverSummary(report) {
    if (!report || typeof report !== 'object') return 'discover unavailable';
    const op = report.op || '?';
    if (!report.ok) {
        return 'discover ' + op + ' fail: ' + (report.error || 'error');
    }
    const kb = typeof report.approxBytes === 'number' ? Math.max(1, Math.round(report.approxBytes / 1024)) : 0;
    let detail = '';
    const d = report.data;
    if (d && typeof d === 'object') {
        if (op === 'list' && Array.isArray(d.entries)) detail = d.entries.length + '/' + (d.total || 0);
        else if (op === 'read') detail = d.binary ? 'binary' : ((d.bytesReturned || 0) + 'B');
        else if (op === 'search_name' && Array.isArray(d.entries)) detail = d.entries.length + ' hits';
        else if (op === 'search_content' && Array.isArray(d.matches)) detail = d.matches.length + ' matches';
        else if (op === 'log_tail') detail = (d.linesReturned || 0) + ' lines';
        else if (op === 'proc' && Array.isArray(d.entries)) detail = d.entries.length + ' procs';
        else if (op === 'proc_detail') detail = 'pid=' + d.pid;
        else if (op === 'ports' && Array.isArray(d.entries)) detail = d.entries.length + ' sockets';
        else if (op === 'services' && Array.isArray(d.unitFiles)) detail = d.unitFiles.length + ' units';
        else if (op === 'preset') detail = d.preset || '';
        else if (op === 'capture_start') detail = 'started ' + (d.preset || '');
        else if (op === 'capture_stop') detail = 'stopped events=' + (d.eventCount || 0);
        else if (op === 'capture_status') detail = d.running ? ('running events=' + (d.eventCount || 0)) : 'idle';
        else if (op === 'activity') detail = (Array.isArray(d.actionLog) ? d.actionLog.length : 0) + ' actions';
        else if (op === 'root_probe') detail = (typeof d.uid === 'number' ? ('uid=' + d.uid) : 'ok') + (d.helperVersion ? (' v' + d.helperVersion) : '');
        else if (op === 'root_scan') {
            const secCount = (d.sections && typeof d.sections === 'object') ? Object.keys(d.sections).length : 0;
            detail = secCount + ' sections';
        }
        else if (op === 'root_fs_list' && Array.isArray(d.entries)) detail = d.entries.length + ' entries';
        else if (op === 'root_fs_read') detail = d.binary ? 'binary' : ((d.bytesReturned || 0) + 'B');
        else if (op === 'root_fs_search' && Array.isArray(d.matches)) detail = d.matches.length + ' matches';
        else if (op === 'root_log_tail') detail = (d.linesReturned || 0) + ' lines';
        else if (op === 'root_saved_log_search') detail = (d.returned || 0) + ' saved-log hits';
        else if (op === 'root_saved_log_download') detail = (d.bytesReturned || 0) + 'B @' + (d.offset || 0) + '/' + (d.size || 0);
    }
    return 'discover ' + op + ' ok' + (detail ? (': ' + detail) : '') +
        (kb ? (' ' + kb + 'KB') : '') +
        (report.truncated ? ' [trunc]' : '');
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

const HEAVY_COMMAND_MAX_AGE_SEC = 600;
const SAY_MAX_AGE_SEC = 86400;
function applyQueueItems(state, items, maxLines, nowSec, allowSayAhead) {
    const cap = (typeof maxLines === 'number' && maxLines > 0) ? maxLines : MAX_LINES;
    let lastId = (state && typeof state.lastId === 'number' && isFinite(state.lastId)) ? state.lastId : 0;
    let lines = (state && Array.isArray(state.lines)) ? state.lines.slice() : [];
    const seen = Object.create(null);
    const existingIds = Object.create(null);
    lines.forEach(function (ln) { if (ln && typeof ln.id === 'number') existingIds[ln.id] = true; });
    const ordered = (Array.isArray(items) ? items : [])
        .filter(function (it) {
            if (!it || typeof it !== 'object') return false;
            const id = Number(it.id);
            if (!isFinite(id) || Math.floor(id) !== id) return false;
            const isSay = String(it.type || '').trim().toLowerCase() === 'say';
            // Relay may deliver a say ahead of older heavy commands; accept it
            // once even if its id is past the heavy-command cursor.
            if (id <= lastId && !(allowSayAhead && isSay && !existingIds[id])) return false;
            if (isSay && existingIds[id]) return false;
            if (seen[id]) return false;
            seen[id] = true;
            return true;
        })
        .sort(function (a, b) { return a.id - b.id; });

    const probes = [];
    const scans = [];
    const discovers = [];
    const says = [];
    let lastCommand = (state && state.lastCommand) ? state.lastCommand : '';
    let linesAdded = 0;
    for (let i = 0; i < ordered.length; i++) {
        const it = ordered[i];
        const ctype = String(it.type || '').trim().toLowerCase();
        if (it.id > lastId) lastId = it.id;
        const nowS = (typeof nowSec === 'number' && isFinite(nowSec)) ? nowSec : Math.floor(Date.now() / 1000);
        if (ctype === 'say' && typeof it.ts === 'number' && it.ts > 0 && (nowS - it.ts) > SAY_MAX_AGE_SEC) {
            continue;
        }
        if (ctype !== 'say' && typeof it.ts === 'number' && it.ts > 0 && (nowS - it.ts) > HEAVY_COMMAND_MAX_AGE_SEC) {
            lines = appendLines(lines, { id: it.id, role: 'sys', text: ctype + ' #' + it.id + ' skipped (stale queued command)', ts: nowS }, cap);
            linesAdded++;
            continue;
        }
        if (ctype === 'say') {
            const role = validRole(it.role || 'x7');
            const text = cleanText(it.text);
            lines = appendLines(lines, {
                id: it.id,
                role: role,
                text: text,
                ts: typeof it.ts === 'number' ? it.ts : Math.floor(Date.now() / 1000)
            }, cap);
            says.push({ id: it.id, ts: typeof it.ts === 'number' ? it.ts : Math.floor(Date.now() / 1000), role: role, textLen: text.length });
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
        } else if (ctype === 'discover') {
            // Queue op+params as-is so runDiscover independently validates and always reports ok:false on invalid input.
            const opStr = typeof it.op === 'string' ? it.op.trim().toLowerCase().slice(0, 32) : '';
            const paramsObj = (it.params && typeof it.params === 'object' && !Array.isArray(it.params)) ? it.params : {};
            discovers.push({ id: it.id, ts: it.ts || Math.floor(Date.now() / 1000), op: opStr, params: paramsObj });
            const opLabel = opStr || 'invalid';
            lastCommand = 'discover #' + it.id + ' ' + opLabel;
            lines = appendLines(lines, {
                id: it.id,
                role: 'sys',
                text: 'discover #' + it.id + ' ' + opLabel + ' requested',
                ts: typeof it.ts === 'number' ? it.ts : Math.floor(Date.now() / 1000)
            }, cap);
            linesAdded++;
        }
    }
    return {
        state: Object.assign({}, state, { lines: lines, lastId: lastId, lastCommand: lastCommand }),
        linesAdded: linesAdded,
        says: says,
        probes: probes,
        scans: scans,
        discovers: discovers,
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
    const alertsRaw = get(SETTINGS_KEYS.alertsEnabled);
    const alertsEnabled = (alertsRaw === 'false' || alertsRaw === false || alertsRaw === '0') ? false : true;
    const lpRaw = get(SETTINGS_KEYS.lowPower);
    const lowPower = (lpRaw === 'false' || lpRaw === false || lpRaw === '0') ? false : LOW_POWER_DEFAULT;
    const codingSelectedRaw = get(SETTINGS_KEYS.codingSelectedId);
    const codingSelectedId = typeof codingSelectedRaw === 'string' && codingSelectedRaw.trim()
        ? codingSelectedRaw.trim()
        : (spoolAlerts.CODING_CATALOG[0] ? spoolAlerts.CODING_CATALOG[0].id : '');
    let codingPrepared = {};
    try {
        const cpRaw = get(SETTINGS_KEYS.codingPrepared);
        const cpParsed = typeof cpRaw === 'string' ? JSON.parse(cpRaw) : cpRaw;
        if (cpParsed && typeof cpParsed === 'object' && !Array.isArray(cpParsed)) {
            codingPrepared = cpParsed;
        }
    } catch (e) { codingPrepared = {}; }
    let anomalyGate = { lastAt: 0, day: '', count: 0 };
    let anomalyPending = null;
    let anomalyPrevFaultCount = null;
    try {
        const agRaw = get(SETTINGS_KEYS.anomalyGate);
        const ag = typeof agRaw === 'string' ? JSON.parse(agRaw) : agRaw;
        if (ag && typeof ag === 'object') anomalyGate = { lastAt: Number(ag.lastAt) || 0, day: String(ag.day || ''), count: Number(ag.count) || 0 };
        const apRaw = get(SETTINGS_KEYS.anomalyPending);
        const ap = typeof apRaw === 'string' ? JSON.parse(apRaw) : apRaw;
        if (ap && typeof ap === 'object' && ap.snapshot) anomalyPending = ap;
        const pfRaw = get(SETTINGS_KEYS.anomalyPrevFaultCount);
        const pfNum = pfRaw === null || pfRaw === undefined || pfRaw === '' ? NaN : Number(pfRaw);
        if (isFinite(pfNum)) anomalyPrevFaultCount = pfNum;
    } catch (e) {}
    let dtcScan = null;
    try {
        const dtcRaw = get(SETTINGS_KEYS.dtcScan);
        const dtcParsed = typeof dtcRaw === 'string' ? JSON.parse(dtcRaw) : dtcRaw;
        if (dtcParsed && typeof dtcParsed === 'object' && Array.isArray(dtcParsed.entries) && Array.isArray(dtcParsed.ecus)) {
            dtcParsed.entries = dtcParsed.entries.slice(0, 200);
            dtcParsed.ecus = dtcParsed.ecus.slice(0, 120);
            dtcScan = dtcParsed;
        }
    } catch (e) { dtcScan = null; }
    let lastBriefing = null;
    let lastBriefingTs = 0;
    try {
        const lbRaw = get(SETTINGS_KEYS.lastBriefing);
        const lbParsed = typeof lbRaw === 'string' ? JSON.parse(lbRaw) : lbRaw;
        if (lbParsed && typeof lbParsed === 'object') {
            if (lbParsed.data && typeof lbParsed.data === 'object') {
                lastBriefing = stripMapBytes(lbParsed.data);
                lastBriefingTs = Number(lbParsed.ts) || 0;
            } else {
                lastBriefing = stripMapBytes(lbParsed);
            }
        }
    } catch (e) { lastBriefing = null; lastBriefingTs = 0; }
    let lastDashboard = null;
    let lastDashboardTs = 0;
    try {
        const ldRaw = get(SETTINGS_KEYS.lastDashboard);
        const ldParsed = typeof ldRaw === 'string' ? JSON.parse(ldRaw) : ldRaw;
        if (ldParsed && typeof ldParsed === 'object') {
            if (ldParsed.data && typeof ldParsed.data === 'object') {
                lastDashboard = ldParsed.data;
                lastDashboardTs = Number(ldParsed.ts) || 0;
            } else {
                lastDashboard = ldParsed;
            }
        }
    } catch (e) { lastDashboard = null; lastDashboardTs = 0; }
    const lastPollOkRaw = Number(get(SETTINGS_KEYS.lastPollOkTs));
    const lastPollOkTs = isFinite(lastPollOkRaw) && lastPollOkRaw > 0 ? Math.floor(lastPollOkRaw) : 0;
    return {
        lines: lines,
        lastId: lastId,
        token: token,
        publicUrl: publicUrl,
        lanUrl: lanUrl,
        pairCode: pairCode,
        lastEndpoint: lastEndpoint,
        alertsEnabled: alertsEnabled,
        lowPower: lowPower,
        codingSelectedId: codingSelectedId,
        codingPrepared: codingPrepared,
        anomalyGate: anomalyGate,
        anomalyPending: anomalyPending,
        anomalyPrevFaultCount: anomalyPrevFaultCount,
        dtcScan: dtcScan,
        lastBriefing: lastBriefing,
        lastBriefingTs: lastBriefingTs,
        lastDashboard: lastDashboard,
        lastDashboardTs: lastDashboardTs,
        lastPollOkTs: lastPollOkTs,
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
        if (typeof state.alertsEnabled === 'boolean') set(SETTINGS_KEYS.alertsEnabled, state.alertsEnabled ? 'true' : 'false');
        if (typeof state.lowPower === 'boolean') set(SETTINGS_KEYS.lowPower, state.lowPower ? 'true' : 'false');
        if (typeof state.codingSelectedId === 'string' && state.codingSelectedId) set(SETTINGS_KEYS.codingSelectedId, state.codingSelectedId);
        if (state.codingPrepared && typeof state.codingPrepared === 'object') set(SETTINGS_KEYS.codingPrepared, JSON.stringify(state.codingPrepared));
        if (state.anomalyGate && typeof state.anomalyGate === 'object') set(SETTINGS_KEYS.anomalyGate, JSON.stringify(state.anomalyGate));
        set(SETTINGS_KEYS.anomalyPending, state.anomalyPending ? JSON.stringify(state.anomalyPending) : '');
        if (typeof state.anomalyPrevFaultCount === 'number' && isFinite(state.anomalyPrevFaultCount)) {
            set(SETTINGS_KEYS.anomalyPrevFaultCount, String(state.anomalyPrevFaultCount));
        }
        if (state.dtcScan && typeof state.dtcScan === 'object') {
            const dtcCopy = Object.assign({}, state.dtcScan, {
                entries: Array.isArray(state.dtcScan.entries) ? state.dtcScan.entries.slice(0, 200) : [],
                ecus: Array.isArray(state.dtcScan.ecus) ? state.dtcScan.ecus.slice(0, 120) : []
            });
            set(SETTINGS_KEYS.dtcScan, JSON.stringify(dtcCopy));
        }
        if (state.briefing && typeof state.briefing === 'object') {
            const stripped = stripMapBytes(state.briefing);
            const bJson = serializeCapped({ ts: state.briefingTs || Date.now(), data: stripped }, PERSIST_CACHE_MAX_BYTES);
            if (bJson) set(SETTINGS_KEYS.lastBriefing, bJson);
        }
        if (state.dashboard && typeof state.dashboard === 'object') {
            const dJson = serializeCapped({ ts: state.dashboardTs || Date.now(), data: state.dashboard }, PERSIST_CACHE_MAX_BYTES);
            if (dJson) set(SETTINGS_KEYS.lastDashboard, dJson);
        }
        if (typeof state.lastPollOkTs === 'number' && state.lastPollOkTs > 0) {
            set(SETTINGS_KEYS.lastPollOkTs, String(Math.floor(state.lastPollOkTs)));
        }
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
        let settled = false;
        function failOnce(err) {
            if (settled) return;
            settled = true;
            reject(err);
        }
        const req = lib.request({
            method: method,
            host: m[2],
            port: Number(m[3]) || (isHttps ? 443 : 80),
            path: (m[4] || '/') + (m[5] ? '?' + m[5] : ''),
            lookup: relayLookup,
            headers: headers
        }, function (res) {
            let buf = '';
            let byteLen = 0;
            res.setEncoding('utf8');
            res.on('data', function (d) {
                if (settled) return;
                byteLen += Buffer.byteLength(d, 'utf8');
                if (byteLen > maxBytes) {
                    const overErr = new Error('relay response too large (' + Math.round(byteLen / 1024) + 'KB > ' + Math.round(maxBytes / 1024) + 'KB)');
                    overErr.code = 'OVERSIZE';
                    overErr.bytes = byteLen;
                    overErr.maxBytes = maxBytes;
                    req.abort();
                    failOnce(overErr);
                    return;
                }
                buf += d;
            });
            res.on('end', function () {
                if (settled) return;
                let parsed = null;
                try { parsed = buf ? JSON.parse(buf) : null; } catch (e) {}
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    settled = true;
                    resolve({ status: res.statusCode, data: parsed });
                } else {
                    const err = new Error('HTTP ' + res.statusCode);
                    err.status = res.statusCode;
                    err.data = parsed;
                    failOnce(err);
                }
            });
        });
        const tmo = o.timeoutMs || 4000;
        req.setTimeout(tmo, function () {
            const tErr = new Error('timeout');
            tErr.code = 'TIMEOUT';
            req.abort();
            failOnce(tErr);
        });
        req.on('error', failOnce);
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
                activeView: 'home',
                lines: saved.lines,
                lastId: saved.lastId,
                token: saved.token,
                publicUrl: saved.publicUrl,
                lanUrl: saved.lanUrl || DEFAULT_LAN_URL,
                pairCode: saved.pairCode,
                lastEndpoint: saved.lastEndpoint,
                bg: saved.bg || bgTheme.normalizeBgSettings(null),
                connected: false,
                statusText: saved.token ? 'connecting...' : 'pairing needed',
                pairNeeded: !saved.token,
                disabled: false,
                firstPollDone: false,
                startedAtMs: Date.now(),
                lastPollOkTs: saved.lastPollOkTs || 0,
                lastPollErrorKind: '',
                lastPollErrorText: '',
                briefing: saved.lastBriefing || null,
                briefingTs: saved.lastBriefingTs || 0,
                dashboard: saved.lastDashboard || null,
                dashboardTs: saved.lastDashboardTs || 0,
                note: '',
                noteUntil: 0,
                scrollY: 0,
                maxScrollY: 0,
                autoScroll: true,
                feedOpenedOnce: false,
                feedLastLineCount: saved.lines.length,
                scrollbarUntil: 0,
                rawSignals: {},
                fieldStore: {},
                fieldTs: {},
                v12State: { voltage: null, source: null, ts: null, reason: 'not_polled' },
                alertsEnabled: saved.alertsEnabled !== false,
                lowPower: saved.lowPower !== false,
                pollFailures: 0,
                lastPollIntervalMs: computePollIntervalMs({ lowPower: saved.lowPower !== false, pageVisible: true, failures: 0 }),
                signalActivity: createSignalActivityState(),
                alertState: spoolAlerts.createAlertState(),
                hadLease: false,
                lastFaultLogLines: [],
                lastScanSummary: '',
                selectedCapturePreset: 'seat',
                signalsScrollY: 0,
                signalsMaxScrollY: 0,
                faultsScrollY: 0,
                faultsMaxScrollY: 0,
                dtcScan: saved.dtcScan || null,
                dtcScanning: false,
                dtcReplyCount: 0,
                codingScrollY: 0,
                codingMaxScrollY: 0,
                codingSelectedId: saved.codingSelectedId || (spoolAlerts.CODING_CATALOG[0] ? spoolAlerts.CODING_CATALOG[0].id : ''),
                codingPrepared: saved.codingPrepared || {},
                lastReportTs: null,
                lastCommand: '',
                lastResult: '',
                activityText: 'idle',
                cachedLease: null,
                cachedLeaseTs: 0,
                cachedDisk: null,
                cachedDiskTs: 0,
                diskBusy: false,
                stats: null,
                rootHelperStatus: { state: 'unknown', label: 'on-demand', uid: null, error: null, ts: null },
                actionLog: [],
                captureState: null,
                captureTimer: null,
                keypad: createKeypadState(''),
                expandedFeedKey: '',
                mapDestOverride: '',
                mapImageId: '',
                mapImageDest: '',
                callBusy: false,
                callStatus: '',
                anomalyGate: saved.anomalyGate || { lastAt: 0, day: '', count: 0 },
                anomalyPending: saved.anomalyPending || null,
                anomalyPrevFaultCount: (typeof saved.anomalyPrevFaultCount === 'number' ? saved.anomalyPrevFaultCount : null),
                anomalyBusy: false,
                anomalyParked: null
            };

            function logAction(entry) {
                recordAction(state.actionLog, entry, ACTION_LOG_MAX);
            }

            function stopCaptureTimer() {
                if (state.captureTimer) {
                    clearInterval(state.captureTimer);
                    state.captureTimer = null;
                }
            }

            function finalizeCapture(reason, reportCmdId) {
                const cap = state.captureState;
                if (!cap || !cap.running) return null;
                stopCaptureTimer();
                if (state.signalActivity && state.signalActivity.reason && state.signalActivity.reason.indexOf('capture:') === 0) {
                    state.signalActivity.activeUntil = 0;
                    state.signalActivity.reason = null;
                }
                const report = buildCaptureReport(cap, reason, Date.now(), state.actionLog);
                const summary = formatCaptureSummary(report);
                sysLine(summary);
                logAction({
                    ts: Date.now(),
                    id: reportCmdId !== undefined ? reportCmdId : cap.commandId,
                    type: 'capture',
                    op: reason || 'stop',
                    result: summary,
                    durationMs: report.durationMs
                });
                state.lastResult = summary.slice(0, 48);
                return { report: report, summary: summary };
            }

            const sleepGuard = udsV12.createSleepGuard();
            const spool = spoolAlerts.createSpool({ fs: fs, dataDir: ctx.dataDir || '' });
            let v12Reader = null;

            function getCurrentSignalsActive(nowMs) {
                const parked = isVehicleParked({ rawSignals: state.rawSignals, sleepGuard: sleepGuard });
                return isSignalsActive({
                    lowPower: state.lowPower,
                    activityState: state.signalActivity,
                    nowMs: nowMs,
                    pageVisible: pageVisible,
                    activeView: state.activeView,
                    captureRunning: !!(state.captureState && state.captureState.running),
                    parked: parked
                });
            }

            function shouldPollV12() {
                if (state.captureState && state.captureState.running && state.captureState.preset === 'battery') return true;
                if (!pageVisible) return false;
                if (state.activeView === 'signals') {
                    return !!getCurrentSignalsActive(Date.now()).active;
                }
                return false;
            }

            function recordFaultLinesFromCapture(cap) {
                if (!cap || !Array.isArray(cap.events)) return;
                const startIdx = Math.max(0, cap.events.length - 8);
                for (let i = startIdx; i < cap.events.length; i++) {
                    const ev = cap.events[i];
                    if (!ev || ev.type !== 'log_append' || !ev.detail || !Array.isArray(ev.detail.lines)) continue;
                    for (let li = 0; li < ev.detail.lines.length; li++) {
                        const ln = String(ev.detail.lines[li] || '');
                        if (/error|fault|fail|denied|timeout|crash/i.test(ln)) {
                            if (state.lastFaultLogLines.indexOf(ln) < 0) {
                                state.lastFaultLogLines.unshift(ln);
                                if (state.lastFaultLogLines.length > 20) state.lastFaultLogLines.pop();
                            }
                        }
                    }
                }
            }

            const captureCtx = {
                getState: function () { return state.captureState; },
                start: function (params, cmdId) {
                    if (state.captureState && state.captureState.running) {
                        return { ok: false, error: 'capture already running' };
                    }
                    const deps = { fs: fs, os: osMod };
                    const config = resolveCaptureConfig(params, deps, {});
                    const nowMs = Date.now();
                    const baseline = collectCaptureSnapshot(config, deps, {
                        nowMs: nowMs,
                        getRawSignals: function () { return state.rawSignals; },
                        getFieldStore: function () { return state.fieldStore; },
                        getV12: function () { return state.v12State; }
                    });
                    const cap = createCaptureState(config, baseline, nowMs, cmdId, fs);
                    state.captureState = cap;
                    activateSignalsWindow(state.signalActivity, 'capture:' + config.preset, (config.durationSec || 300) * 1000, nowMs);
                    if (config.preset === 'battery' && v12Reader) {
                        v12Reader.pollIfDue(nowMs, true).then(function (r) {
                            if (r) { state.v12State = r; requestRender(); }
                        }).catch(function () {});
                    }
                    stopCaptureTimer();
                    state.captureTimer = setInterval(safe('captureTick', function () {
                        if (!state.captureState || !state.captureState.running) {
                            stopCaptureTimer();
                            return;
                        }
                        const tickRes = tickCapture(state.captureState, deps, {
                            nowMs: Date.now(),
                            getRawSignals: function () { return state.rawSignals; },
                            getFieldStore: function () { return state.fieldStore; },
                            getV12: function () { return state.v12State; }
                        });
                        if (tickRes.addedEvents > 0) recordFaultLinesFromCapture(state.captureState);
                        if (tickRes.shouldStop) {
                            const fin = finalizeCapture(tickRes.reason || 'timeout', state.captureState.commandId);
                            if (fin) {
                                sendReport(fin.report.commandId, fin.report, [fin.summary]).catch(function () {});
                            }
                            requestRender();
                        }
                    }), config.intervalMs);
                    if (state.captureTimer && typeof state.captureTimer.unref === 'function') {
                        state.captureTimer.unref();
                    }
                    logAction({
                        ts: nowMs,
                        id: cmdId,
                        type: 'capture',
                        op: 'start:' + config.preset,
                        result: 'started ' + config.durationSec + 's/' + config.intervalMs + 'ms',
                        durationMs: 0
                    });
                    return {
                        ok: true,
                        truncated: false,
                        data: {
                            started: true,
                            preset: config.preset,
                            commandId: cmdId,
                            startedAt: nowMs,
                            durationSec: config.durationSec,
                            intervalMs: config.intervalMs,
                            logPaths: config.logPaths,
                            watchPaths: config.watchPaths,
                            baseline: cap.baseline
                        }
                    };
                },
                stop: function () {
                    if (!state.captureState || !state.captureState.running) {
                        return { ok: false, error: 'no capture running' };
                    }
                    const fin = finalizeCapture('manual', state.captureState.commandId);
                    if (!fin) return { ok: false, error: 'no capture running' };
                    return {
                        ok: true,
                        truncated: !!fin.report.truncated,
                        captureReport: fin.report,
                        captureSummary: fin.summary,
                        data: {
                            stopped: true,
                            preset: fin.report.preset,
                            eventCount: fin.report.eventCount,
                            dropped: fin.report.dropped,
                            durationMs: fin.report.durationMs,
                            approxBytes: fin.report.approxBytes
                        }
                    };
                }
            };

            function getCachedLease() {
                const now = Date.now();
                if (!state.cachedLease || (now - state.cachedLeaseTs) > 5000) {
                    state.cachedLease = readLeaseInfo({ fs: fs });
                    state.cachedLeaseTs = now;
                }
                return state.cachedLease;
            }

            function refreshDiskCache(force) {
                const now = Date.now();
                if (state.diskBusy) return;
                if (!force && state.cachedDisk && (now - state.cachedDiskTs) < STATS_DISK_CACHE_MS) return;
                state.diskBusy = true;
                runAllowedExec({ child_process: childProcessMod }, 'df', SCAN_EXEC_TIMEOUT_MS).then(function (res) {
                    const doneTs = Date.now();
                    if (res && res.status === 'ok' && res.stdout) {
                        const parsed = parseDfOutput(res.stdout);
                        state.cachedDisk = {
                            available: parsed.entries.length > 0,
                            ts: doneTs,
                            root: resolveDiskMount(parsed.byMount, '/'),
                            varOpt: resolveDiskMount(parsed.byMount, '/var/opt'),
                            mountCount: parsed.entries.length
                        };
                    } else if (!state.cachedDisk) {
                        state.cachedDisk = {
                            available: false,
                            ts: doneTs,
                            root: null,
                            varOpt: null,
                            mountCount: null
                        };
                    }
                    state.cachedDiskTs = doneTs;
                    if (pageVisible && (state.activeView === 'status' || state.activeView === 'terminal')) requestRender();
                }).catch(function () {
                    state.cachedDiskTs = Date.now();
                }).then(function () {
                    state.diskBusy = false;
                });
            }

            function sampleCurrentStats(forceRender) {
                const prev = state.stats;
                const prevCpuDisp = (prev && prev.cpu && prev.cpu.overallPct !== null) ? Math.round(prev.cpu.overallPct) : null;
                const prevMemDisp = (prev && prev.memory && prev.memory.usedPct !== null) ? Math.round(prev.memory.usedPct) : null;
                const leaseInfo = getCachedLease();
                const next = sampleSystemStats({
                    fs: fs,
                    os: osMod,
                    nowMs: Date.now(),
                    prev: prev,
                    disk: state.cachedDisk,
                    skipSignals: true,
                    leaseInfo: leaseInfo,
                    relay: {
                        connected: state.connected,
                        disabled: state.disabled,
                        pairNeeded: state.pairNeeded,
                        lastEndpoint: state.lastEndpoint,
                        publicUrl: state.publicUrl,
                        lanUrl: state.lanUrl,
                        lastId: state.lastId
                    },
                    capture: state.captureState
                });
                state.stats = next;
                // Track lease loss and evaluate computer-stats-only alerts (no signal decode / no continuous signal alerts in low power)
                const hasLeaseNow = !!(leaseInfo && leaseInfo.available);
                const leaseLost = state.hadLease && !hasLeaseNow;
                if (hasLeaseNow) state.hadLease = true;
                const alRes = spoolAlerts.evaluateHealthAlerts({
                    diskRootPct: next.disk && next.disk.root ? next.disk.root.usePct : null,
                    diskVarOptPct: next.disk && next.disk.varOpt ? next.disk.varOpt.usePct : null,
                    load1: next.cpu && Array.isArray(next.cpu.loadAvg) ? next.cpu.loadAvg[0] : null,
                    coreCount: next.cpu ? next.cpu.coreCount : null,
                    thermalMaxC: next.thermal ? next.thermal.maxC : null,
                    wifiLeaseLost: leaseLost
                }, state.alertState, Date.now(), { enabled: state.alertsEnabled, statsOnly: true });
                for (let ai = 0; ai < alRes.fired.length; ai++) {
                    sysLine(alRes.fired[ai].message);
                }
                if (!pageVisible) return;
                if (state.activeView === 'status' || state.activeView === 'dashboard') {
                    if (state.activeView === 'status') refreshDiskCache(false);
                    requestRender();
                } else if (forceRender) {
                    requestRender();
                }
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
            }

            if (!state.lines.length) {
                state.lines = appendLines([], {
                    id: null,
                    role: 'sys',
                    text: 'X7 AI v' + APP_VERSION + ' ready',
                    ts: Math.floor(Date.now() / 1000)
                }, MAX_LINES);
            }


            async function postAnomalySnapshot(snapshot) {
                if (!state.token || !snapshot) return null;
                const order = endpointOrder(state.publicUrl, state.lanUrl || DEFAULT_LAN_URL, state.lastEndpoint);
                for (let i = 0; i < order.length; i++) {
                    try {
                        const res = await httpJson('POST', order[i].url, '/x7anomaly', {
                            token: state.token,
                            body: { snapshot: snapshot, version: APP_VERSION },
                            timeoutMs: 8000
                        });
                        state.lastEndpoint = order[i].name;
                        return res && res.data ? res.data : { ok: true, alerts: [] };
                    } catch (e) {}
                }
                return null;
            }
            async function flushAnomalyPending() {
                if (!state.anomalyPending || state.anomalyBusy || !state.token) return;
                const pending = state.anomalyPending;
                const out = await postAnomalySnapshot(pending.snapshot);
                if (!out) return;
                state.anomalyPending = null;
                if (pending.snapshot && typeof pending.snapshot.faultCount === 'number') {
                    state.anomalyPrevFaultCount = pending.snapshot.faultCount;
                }
                saveState(ctx.settings, state);
                const alerts = Array.isArray(out.alerts) ? out.alerts : [];
                for (let i = 0; i < alerts.length; i++) {
                    if (alerts[i] && alerts[i].text) sysLine('Anomaly watch: ' + alerts[i].text);
                }
                if (alerts.length && pageVisible) requestRender();
            }
            function maybeAnomalySnapshot(reason) {
                if (state.anomalyBusy || !state.token) return;
                const nowMs = Date.now();
                const gate = anomalyEngine.gateDecision(state.anomalyGate, nowMs);
                if (!gate.ok) return;
                state.anomalyGate = gate.gate;
                state.anomalyBusy = true;
                saveState(ctx.settings, state);
                activateSignalsWindow(state.signalActivity, 'anomaly:' + reason, 15000, nowMs);
                setTimeout(safe('anomalySnapshot', async function () {
                    try {
                        if (v12Reader) {
                            try { state.v12State = await v12Reader.pollIfDue(Date.now(), true); } catch (e) {}
                        }
                        let diskRoot = state.cachedDisk && state.cachedDisk.root ? state.cachedDisk.root : null;
                        try {
                            const df = await runAllowedExec({ child_process: childProcessMod }, 'df', SCAN_EXEC_TIMEOUT_MS);
                            if (df && df.status === 'ok' && df.stdout) {
                                const parsed = parseDfOutput(df.stdout);
                                diskRoot = resolveDiskMount(parsed.byMount, '/');
                                state.cachedDisk = { available: parsed.entries.length > 0, ts: Date.now(), root: diskRoot, varOpt: resolveDiskMount(parsed.byMount, '/var/opt'), mountCount: parsed.entries.length };
                                state.cachedDiskTs = Date.now();
                            }
                        } catch (e) {}
                        const snap = buildSnapshot(state.rawSignals, Date.now(), { fieldStore: state.fieldStore, fieldTs: state.fieldTs, v12: state.v12State, lowPower: state.lowPower });
                        const stats = sampleSystemStats({ fs: fs, os: osMod, nowMs: Date.now(), prev: state.stats, disk: state.cachedDisk, skipSignals: true, leaseInfo: getCachedLease(), relay: state, capture: state.captureState });
                        state.stats = stats;
                        const faultFresh = state.dtcScan && state.dtcScan.ok && typeof state.dtcScan.ts === 'number' && (Date.now() - state.dtcScan.ts) < 7 * 24 * 3600 * 1000;
                        const faultCount = faultFresh && typeof state.dtcScan.dtcCount === 'number' ? state.dtcScan.dtcCount : null;
                        const prevFaultCount = (typeof state.anomalyPrevFaultCount === 'number' ? state.anomalyPrevFaultCount
                            : (state.anomalyPending && state.anomalyPending.snapshot ? state.anomalyPending.snapshot.faultCount : null));
                        const anomalySnap = anomalyEngine.buildSnapshot({ snapshot: snap, stats: stats, diskRoot: diskRoot, reason: reason, version: APP_VERSION, nowMs: Date.now(), faultCount: faultCount, prevFaultCount: prevFaultCount, faultScanTs: faultFresh ? Math.floor(state.dtcScan.ts / 1000) : null });
                        if (typeof anomalySnap.faultCount === 'number') {
                            state.anomalyPrevFaultCount = anomalySnap.faultCount;
                            saveState(ctx.settings, state);
                        }
                        const out = await postAnomalySnapshot(anomalySnap);
                        if (!out) {
                            state.anomalyPending = { snapshot: anomalySnap };
                            saveState(ctx.settings, state);
                        } else {
                            const alerts = Array.isArray(out.alerts) ? out.alerts : [];
                            for (let i = 0; i < alerts.length; i++) {
                                if (alerts[i] && alerts[i].text) sysLine('Anomaly watch: ' + alerts[i].text);
                            }
                            if (alerts.length && pageVisible) requestRender();
                        }
                    } catch (e) {
                        log.info('x7ai anomaly snapshot failed: ' + String(e && e.message || e));
                    } finally {
                        state.anomalyBusy = false;
                    }
                }), 8000);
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

            let feedAvatarReady = false;
            function ensureFeedAvatar() {
                if (feedAvatarReady || !record || !zlibMod) return feedAvatarReady;
                try {
                    const rgba = zlibMod.gunzipSync(Buffer.from(feedAvatar.GZIP_B64, 'base64'));
                    record.setImage(feedAvatar.SLOT, feedAvatar.W, feedAvatar.H, rgba);
                    feedAvatarReady = true;
                } catch (e) { log.info('x7ai feed avatar unavailable: ' + String(e && e.message || e)); }
                return feedAvatarReady;
            }
            const MAP_SLOT = 9350;
            let mapImageReady = false;
            function ensureRouteMap(targetDest) {
                // Dynamic map: if destination changes, clear stale map immediately.
                // If metadata arrives without image and mapId matches, keep existing image.
                // Validate dimensions and byte length before calling record.setImage.
                try {
                    const routes = state.briefing && state.briefing.routes ? state.briefing.routes : {};
                    const dest = targetDest || state.mapDestOverride || briefingUi.predictDestination({ nowMs: Date.now(), briefing: state.briefing || null, calendar: briefingUi.calendarInfo(state.briefing || null, Date.now()) }).key;
                    if (state.mapImageDest && state.mapImageDest !== dest) {
                        state.mapImageId = '';
                        state.mapImageDest = '';
                        mapImageReady = false;
                    }
                    const route = routes[dest] || (dest === 'work' ? routes.plymouth : null);
                    const map = route && route.map ? route.map : null;
                    if (!map) return false;
                    if (!map.imageGzipB64) {
                        return !!(mapImageReady && state.mapImageDest === dest && map.id && map.id === state.mapImageId);
                    }
                    if (!record || !zlibMod) return false;
                    if (map.id !== state.mapImageId || state.mapImageDest !== dest || !mapImageReady) {
                        const mw = Number(map.w), mh = Number(map.h);
                        if (!isFinite(mw) || !isFinite(mh) || mw <= 0 || mh <= 0 || mw > 1024 || mh > 1024 || Math.floor(mw) !== mw || Math.floor(mh) !== mh) {
                            log.info('x7ai route map invalid dims: ' + mw + 'x' + mh);
                            return false;
                        }
                        const rgba = zlibMod.gunzipSync(Buffer.from(map.imageGzipB64, 'base64'));
                        const expected = mw * mh * 4;
                        if (!rgba || rgba.length !== expected) {
                            log.info('x7ai route map invalid byte length: ' + (rgba ? rgba.length : 0) + ' != ' + expected);
                            return false;
                        }
                        record.setImage(MAP_SLOT, mw, mh, rgba);
                        state.mapImageId = map.id || (dest + ':' + mw + 'x' + mh);
                        state.mapImageDest = dest;
                        mapImageReady = true;
                    }
                    return mapImageReady && state.mapImageDest === dest;
                } catch (e) {
                    log.info('x7ai route map unavailable: ' + String(e && e.message || e));
                    return false;
                }
            }
            async function sendCallRequest() {
                if (state.callBusy) return;
                if (!state.token) { sysLine('Call request failed: relay pairing needed'); requestRender(); return; }
                state.callBusy = true; state.callStatus = 'Sending request'; requestRender();
                const order = endpointOrder(state.publicUrl, state.lanUrl || DEFAULT_LAN_URL, state.lastEndpoint);
                let sent = false, setupNeeded = true;
                for (let i = 0; i < order.length && !sent; i++) {
                    try {
                        const res = await httpJson('POST', order[i].url, '/x7call', {
                            token: state.token,
                            body: { source: 'x7_ai_feed', version: APP_VERSION, ts: Math.floor(Date.now() / 1000) },
                            timeoutMs: 5000
                        });
                        sent = true; state.lastEndpoint = order[i].name;
                        setupNeeded = !res.data || res.data.trigger_setup_needed !== false;
                    } catch (e) {}
                }
                state.callBusy = false;
                state.callStatus = sent ? 'Request sent' : 'Request failed';
                sysLine(sent ? ('Call request sent to relay. Phone trigger setup ' + (setupNeeded ? 'needed before Muse opens automatically.' : 'is ready.')) : 'Call request failed: relay unreachable');
                saveState(ctx.settings, state); requestRender();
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
                // Low-power 0.4.1: NO opts.pollMs (eliminates continuous 29-interface getValue sweep).
                // Native SOME/IP notifications may still arrive; handlers early-return cheap unless
                // signalsActive or minimal parked/driving allowlist (throttled 5s). Never render here.
                SIGNAL_DEFS.forEach(function (def) {
                    const targetKey = def.snapshotGroup === 'gps' ? 'gpsCan' : def.key;
                    const handlers = {};
                    def.fields.forEach(function (fieldName) {
                        const fieldId = def.key + '.' + fieldName;
                        handlers[fieldName] = function (val) {
                            try {
                                if (val === undefined || val === null) return;
                                const tsNow = Date.now();
                                const activeInfo = getCurrentSignalsActive(tsNow);
                                const gate = shouldStoreSignal(def.key, fieldName, {
                                    lowPower: state.lowPower,
                                    signalsActive: activeInfo.active,
                                    nowMs: tsNow,
                                    lastMinimalTs: state.signalActivity.lastMinimalTs,
                                    throttleMs: MINIMAL_SIGNAL_THROTTLE_MS
                                });
                                if (!gate.store) return;
                                if (gate.minimal) {
                                    state.signalActivity.lastMinimalTs[fieldId] = tsNow;
                                }
                                if (!state.fieldStore[def.key]) state.fieldStore[def.key] = {};
                                if (!state.fieldTs[def.key]) state.fieldTs[def.key] = {};
                                state.fieldStore[def.key][fieldName] = val;
                                state.fieldTs[def.key][fieldName] = tsNow;
                                if (def.key === 'speed' && fieldName === 'statusCarSpeed2') {
                                    state.rawSignals.speed = val;
                                } else if (def.key === 'gear' || def.key === 'gps' || def.key === 'gpsCan') {
                                    state.rawSignals[targetKey] = val;
                                }
                                if (def.key === 'vehicleCondition') {
                                    sleepGuard.update(val, tsNow);
                                }
                                if ((def.key === 'speed' && fieldName === 'statusCarSpeed2') || def.key === 'gear') {
                                    const parkedNow = isVehicleParked({ rawSignals: state.rawSignals, sleepGuard: sleepGuard });
                                    if (parkedNow !== null) {
                                        const wasParked = state.anomalyParked;
                                        state.anomalyParked = parkedNow;
                                        if (wasParked === false && parkedNow === true) maybeAnomalySnapshot('park');
                                    }
                                }
                            } catch (e) {}
                        };
                    });
                    def.instances.forEach(function (inst) {
                        try {
                            const p = signalsApi.watch(def.iface, inst, handlers, log);
                            if (p && typeof p.catch === 'function') p.catch(function () {});
                        } catch (e) {}
                    });
                });
            } else {
                log.info('x7ai signals API unavailable (read-only probes will report missing)');
            }
            v12Reader = new udsV12.V12Reader({
                signalsApi: signalsApi,
                log: log,
                sleepGuard: sleepGuard,
                pollMs: udsV12.V12_MIN_POLL_MS
            });
            // Lazy read-only DTC scanner (19 02 0C only; zero idle cost, manual tap only)
            const dtcScanner = new udsDtc.DtcScanner({
                signalsApi: signalsApi,
                log: log,
                sleepGuard: sleepGuard
            });

            let pageVisible = true;
            let pollBusy = false;
            let scanBusy = false;
            let pollTimer = null;
            let statsTimer = null;
            let renderQueued = false;
            let cvRef = null;

            function navBtn(id, x, y, w, h, fn, r) {
                if (state.keypad && state.keypad.open && id.indexOf('kp_') !== 0) return;
                if (FS && cvRef && w > 8 && h > 8) {
                    FS.button(cvRef, id, x, y, w, h, safe('btn_' + id, fn), { r: r || 16, slop: 0 });
                }
            }

            // ---- Embedded BMW Messages view (read-only, reaction badges) ----
            let msgHandlers = null;
            let msgStarting = null;
            function drawNavIconShared(cv, kind, cx, cy, color, disc) {
                const lw = 1.9;
                if (kind === 'home') {
                    cv.polyline([[cx - 10, cy + 1], [cx, cy - 9], [cx + 10, cy + 1]], lw, color);
                    cv.polyline([[cx - 7, cy - 1], [cx - 7, cy + 8], [cx + 7, cy + 8], [cx + 7, cy - 1]], 1.8, color);
                } else if (kind === 'feed' || kind === 'terminal') {
                    cv.strokeRoundRect(cx - 8.5, cy - 10, 17, 20, 3.5, lw, color);
                    cv.line(cx - 4.5, cy - 5, cx + 4.5, cy - 5, 1.7, color);
                    cv.line(cx - 4.5, cy, cx + 4.5, cy, 1.7, color);
                    cv.line(cx - 4.5, cy + 5, cx + 2, cy + 5, 1.7, color);
                } else if (kind === 'dashboard') {
                    cv.arc(cx, cy + 3, 8.5, 10.5, 180, 360, color);
                    cv.line(cx, cy + 3, cx + 5, cy - 3.5, 1.8, color);
                    disc(cx, cy + 3, 1.8, color);
                } else if (kind === 'messages') {
                    cv.strokeRoundRect(cx - 10.5, cy - 8, 21, 15.5, 7, lw, color);
                    cv.polyline([[cx - 4.5, cy + 7.5], [cx - 4.5, cy + 12], [cx + 2, cy + 7.5]], 1.8, color);
                    disc(cx - 4.5, cy - 0.5, 1.5, color); disc(cx, cy - 0.5, 1.5, color); disc(cx + 4.5, cy - 0.5, 1.5, color);
                } else if (kind === 'more') {
                    for (let r = 0; r < 2; r++) {
                        for (let c = 0; c < 2; c++) {
                            cv.strokeRoundRect(cx - 8.5 + c * 10, cy - 8.5 + r * 10, 7, 7, 1.8, 1.8, color);
                        }
                    }
                } else if (kind === 'status') {
                    cv.strokeRoundRect(cx - 11, cy - 7.5, 22, 15, 3.5, lw, color);
                    cv.polyline([[cx - 7, cy + 1], [cx - 3.5, cy + 1], [cx - 1, cy - 4.5], [cx + 2, cy + 4.5], [cx + 4.5, cy + 1], [cx + 7, cy + 1]], 1.8, color);
                } else if (kind === 'signals') {
                    cv.line(cx - 7, cy + 6, cx - 7, cy + 2, 2.5, color);
                    cv.line(cx - 2, cy + 6, cx - 2, cy - 2.5, 2.5, color);
                    cv.line(cx + 3, cy + 6, cx + 3, cy - 6, 2.5, color);
                    cv.line(cx + 8, cy + 6, cx + 8, cy - 1, 2.5, color);
                } else if (kind === 'capture') {
                    cv.arc(cx, cy, 7.5, 9.5, 0, 360, color);
                    disc(cx, cy, 3.8, color);
                } else if (kind === 'faults') {
                    cv.polyline([[cx, cy - 8], [cx + 10, cy + 7.5], [cx - 10, cy + 7.5], [cx, cy - 8]], 1.9, color);
                    cv.line(cx, cy - 2.5, cx, cy + 2, 1.9, color);
                    disc(cx, cy + 4.8, 1.2, color);
                } else if (kind === 'coding') {
                    cv.polyline([[cx - 4.5, cy - 5.5], [cx - 10, cy], [cx - 4.5, cy + 5.5]], 1.9, color);
                    cv.polyline([[cx + 4.5, cy - 5.5], [cx + 10, cy], [cx + 4.5, cy + 5.5]], 1.9, color);
                    cv.line(cx + 2, cy - 6.5, cx - 2, cy + 6.5, 1.8, color);
                } else if (kind === 'settings') {
                    cv.arc(cx, cy, 4.2, 6.8, 0, 360, color);
                    for (let a = 0; a < 8; a++) {
                        const th = a * Math.PI / 4;
                        cv.line(cx + Math.sin(th) * 7.8, cy - Math.cos(th) * 7.8,
                                cx + Math.sin(th) * 10.5, cy - Math.cos(th) * 10.5, 1.9, color);
                    }
                    disc(cx, cy, 1.8, color);
                }
            }

            function drawPrimaryRail(cv, g, opts) {
                const railX = g.railX, railW = g.railW;
                const isHome = state.activeView === 'home';
                const fillBg = opts && opts.fillBg ? opts.fillBg : (isHome ? '#0b1e34' : UI_THEME.railBg);
                const activeBg = opts && opts.activeBg ? opts.activeBg : (isHome ? '#2c5a8f' : UI_THEME.activePill);
                const pillBg = opts && opts.pillBg ? opts.pillBg : UI_THEME.livePillBg;
                const railLabelSize = (briefingUi.HOME_TYPE && briefingUi.HOME_TYPE.railLabel) ? briefingUi.HOME_TYPE.railLabel.s520 : 14;
                cv.fillRect(railX, 0, railW, g.fullH, fillBg);
                if (isHome) {
                    if (typeof cv.gradientRect === 'function') {
                        cv.gradientRect(railX, 0, railW, g.fullH, [
                            [0.0, '#0f253f'],
                            [0.5, '#0b1d33'],
                            [1.0, '#081628']
                        ]);
                    }
                    cv.fillRect(railX + railW - 1, 0, 1, g.fullH, '#7cb6f54d');
                } else {
                    if (typeof cv.gradientRect === 'function') cv.gradientRect(railX + railW - 3, 0, 3, g.fullH, M_EDGE_STOPS);
                    else cv.fillRect(railX + railW - 1, 0, 1, g.fullH, UI_THEME.divider);
                }
                const items = primaryRailItems(state.activeView);
                const statusReserve = 52;
                const itemStartY = g.panelY + 2;
                const availRailH = Math.max(290, (g.panelY + g.panelH - statusReserve) - itemStartY);
                const itemStep = Math.min(isHome ? 68 : 74, Math.floor(availRailH / items.length));
                const itemH = Math.max(52, itemStep - 6);
                for (let i = 0; i < items.length; i++) {
                    const it = items[i];
                    const y = itemStartY + i * itemStep;
                    const active = it.active;
                    const col = active ? '#ffffff' : '#b9cadd';
                    if (active) {
                        const ax = railX + 8, aw = railW - 16;
                        g.rr(ax, y, aw, itemH, 10, activeBg);
                        if (isHome && typeof cv.strokeRoundRect === 'function') {
                            cv.strokeRoundRect(ax, y, aw, itemH, 10, 1.5, '#8ac2ff99');
                            g.rr(ax, y + 7, 4, Math.max(12, itemH - 14), 2, '#62bcff');
                        }
                    }
                    const iconCy = y + Math.round(itemH * 0.35);
                    const labelY = y + Math.round(itemH * 0.80);
                    drawNavIconShared(cv, it.view, railX + railW / 2, iconCy, col, g.disc);
                    g.txt(it.label, railX + railW / 2, labelY, railLabelSize, col, active, 'center');
                    (function (viewId) {
                        g.navBtn(it.id, railX, y, railW, itemH, function () { switchView(viewId); }, 10);
                    })(it.view);
                }
                const pill = relayPillState(state.connected, state.pairNeeded, state.disabled, state.lastPollErrorKind);
                const bottomCx = railX + railW / 2;
                if (isHome) {
                    const statusLabel = state.connected ? 'Connected' : pill.label;
                    const statusCol = state.connected ? '#3de66b' : pill.dot;
                    const iconY = g.panelY + g.panelH - 32;
                    if (state.connected && typeof cv.arc === 'function') {
                        cv.arc(bottomCx, iconY + 7, 13, 15.2, 222, 318, '#3de66b');
                        cv.arc(bottomCx, iconY + 7, 8, 10.2, 220, 320, '#3de66b');
                        g.disc(bottomCx, iconY + 5, 2.5, '#3de66b');
                    } else {
                        g.disc(bottomCx, iconY + 2, 5, statusCol);
                    }
                    g.txt(statusLabel, bottomCx, g.panelY + g.panelH - 10, 14, state.connected ? '#7ff09d' : '#f2f6fc', true, 'center');
                } else {
                    const pH = 26, pW = Math.min(railW - 12, Math.max(74, pill.width));
                    const pX = railX + Math.round((railW - pW) / 2);
                    const pY = g.panelY + g.panelH - 8 - pH;
                    g.rr(pX, pY, pW, pH, 13, pillBg);
                    cv.strokeRoundRect(pX, pY, pW, pH, 13, 1, UI_THEME.divider);
                    const dotR = 3.5, gap = 5;
                    const lw = g.measureW(pill.label, 12, false);
                    const gx = Math.round(bottomCx - (dotR * 2 + gap + lw) / 2);
                    g.disc(gx + dotR, pY + pH / 2, dotR, pill.dot);
                    g.txt(pill.label, gx + dotR * 2 + gap, pY + 17, 12, '#e6ecf8', false, 'left');
                }
            }

            function drawMessagesRail(cv, g) {
                drawPrimaryRail(cv, g, { fillBg: UI_THEME.railBg, activeBg: UI_THEME.activePill, pillBg: UI_THEME.livePillBg });
            }
            function getPollStatusSnapshot(nowMs) {
                const now = nowMs || Date.now();
                const offline = !state.connected;
                const hasData = !!(state.briefing || state.dashboard);
                const okAgeMs = state.lastPollOkTs > 0 ? Math.max(0, now - state.lastPollOkTs) : -1;
                const loadingInitial = !state.firstPollDone && (now - state.startedAtMs) < 15000 && !state.lastPollErrorKind;
                const retrySec = Math.round((state.lastPollIntervalMs || POLL_INTERVAL_LP_FG_MS) / 1000);
                return {
                    connected: state.connected,
                    offline: offline,
                    pairNeeded: state.pairNeeded,
                    disabled: state.disabled,
                    errorKind: state.lastPollErrorKind || '',
                    errorText: state.lastPollErrorText || '',
                    loadingInitial: loadingInitial,
                    stale: hasData && (offline || okAgeMs >= 5 * 60 * 1000),
                    okAgeMs: okAgeMs,
                    okAgeText: okAgeMs >= 0 ? briefingUi.formatAgeShort(okAgeMs) : '',
                    retryText: offline ? ('retrying ' + retrySec + 's') : ''
                };
            }
            function ensureMessages() {
                if (msgHandlers) return Promise.resolve(msgHandlers);
                if (msgStarting) return msgStarting;
                if (!messagesApp || typeof messagesApp.startMessages !== 'function') return Promise.resolve(null);
                msgStarting = messagesApp.startMessages(ctx, {
                    isActive: function () { return state.activeView === 'messages' && pageVisible; },
                    getToken: function () { return state.token || null; },
                    getBases: function () {
                        const lan = state.lanUrl || DEFAULT_LAN_URL;
                        return [lan, state.publicUrl || lan];
                    },
                    getSpeed: function () { return decodeSpeed(state.rawSignals && state.rawSignals.speed); },
                    getConnectionState: function () { return getPollStatusSnapshot(Date.now()); },
                    drawRail: drawMessagesRail,
                    onBack: function () { switchView('home'); }
                }).then(function (h) {
                    msgHandlers = h;
                    if (state.activeView === 'messages' && pageVisible && h) h.activate();
                    return h;
                }).catch(function (e) {
                    log.error('x7ai messages start failed: ' + String(e && e.message || e));
                    msgStarting = null;
                    return null;
                });
                return msgStarting;
            }
            function switchView(viewId) {
                const wasMessages = state.activeView === 'messages';
                navView(state, viewId);
                if (wasMessages && state.activeView !== 'messages' && msgHandlers) msgHandlers.deactivate();
                syncStatsTimer();
                if (state.activeView === 'messages') {
                    ensureMessages().then(function (h) {
                        if (h && state.activeView === 'messages' && pageVisible) h.activate();
                    });
                }
                if (state.activeView === 'feed') {
                    maybeAnomalySnapshot('feed');
                }
                if (state.activeView === 'settings') ensureBgSettingsAssets();
                if (state.activeView === 'status' || state.activeView === 'dashboard' || state.activeView === 'faults') {
                    if (state.activeView === 'status') refreshDiskCache(false);
                    sampleCurrentStats(true);
                }
                if (state.activeView === 'signals' && v12Reader && shouldPollV12()) {
                    v12Reader.pollIfDue(Date.now(), true).then(function (r) {
                        if (r) { state.v12State = r; requestRender(); }
                    }).catch(function () {});
                }
                requestRender();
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

                const pill = relayPillState(state.connected, state.pairNeeded, state.disabled, state.lastPollErrorKind);

                function drawPill(xRight, centerY) {
                    const pW = Math.max(70, pill.width);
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

                function drawNavIcon(kind, cx, cy, color) {
                    drawNavIconShared(cv, kind, cx, cy, color, disc);
                }

                function drawRail() {
                    drawPrimaryRail(cv, {
                        railX: railX, railW: railW, panelY: panelY, panelH: panelH,
                        fullH: fullH, txt: txt, measureW: measureW, rr: rr, disc: disc, navBtn: navBtn
                    }, {
                        fillBg: hasBg ? ST.railGlass : UI_THEME.railBg,
                        activeBg: hasBg ? ST.navActiveFill : UI_THEME.activePill,
                        pillBg: hasBg ? '#070a10d4' : UI_THEME.livePillBg
                    });
                }

                // Live snapshot & cached lease/stats summary for views and sidebar
                const snap = buildSnapshot(state.rawSignals, Date.now(), {
                    fieldStore: state.fieldStore,
                    fieldTs: state.fieldTs,
                    v12: state.v12State
                });
                const leaseInfo = getCachedLease();
                const stats = state.stats || sampleSystemStats({
                    fs: fs,
                    os: osMod,
                    nowMs: Date.now(),
                    disk: state.cachedDisk,
                    snapshot: snap,
                    leaseInfo: leaseInfo,
                    relay: state,
                    capture: state.captureState
                });
                if (!state.stats) state.stats = stats;
                const divCol = hasBg ? ST.divider : UI_THEME.divider;

                const drawMeterBar = function (bx, by, bw, bh, pct) {
                    const r = Math.max(2, Math.floor(bh / 2));
                    rr(bx, by, bw, bh, r, '#232a38e6');
                    if (pct !== null && pct !== undefined && isFinite(pct) && pct > 0) {
                        const clamped = Math.max(0, Math.min(100, pct));
                        const fillW = Math.max(r * 2, Math.round(bw * clamped / 100));
                        rr(bx, by, Math.min(bw, fillW), bh, r, barColorForPercent(clamped));
                    }
                };

                if (state.activeView === 'home') {
                    // Home 0.6.9 daylight car-scale rework: briefing 70-73% + Muse terminal 27-30%.
                    // Single header row (NO duplicate "X7 AI" row, NO clock, NO Music, NO fake LTE/Q102/mic/M badge).
                    if (typeof cv.gradientRect === 'function') {
                        cv.gradientRect(left, 0, right - left, fullH, [
                            [0.0, '#0d2138'],
                            [0.5, '#0b1d33'],
                            [1.0, '#0a1a2e']
                        ]);
                    } else {
                        cv.fillRect(left, 0, right - left, fullH, hasBg ? ST.panelGlassStrong : '#0d2138');
                    }
                    if (hasBg) cv.fillRect(left, 0, right - left, fullH, '#0d2138b8');
                    disc(left + (right - left) * 0.72, 24, 340, '#2a6bb822');
                    disc(left + (right - left) * 0.22, 10, 260, '#1e52941a');
                    const nowMs = Date.now();
                    const pollStatus = getPollStatusSnapshot(nowMs);
                    const briefFaultFresh = state.dtcScan && state.dtcScan.ok && typeof state.dtcScan.ts === 'number' && (nowMs - state.dtcScan.ts) < 7 * 24 * 3600 * 1000;
                    const brief = briefingUi.build({
                        snap: snap,
                        dashboard: state.dashboard || null,
                        briefing: state.briefing || null,
                        nowMs: nowMs,
                        mapDestOverride: state.mapDestOverride || '',
                        faultFresh: !!briefFaultFresh,
                        faultCount: briefFaultFresh ? state.dtcScan.dtcCount : null,
                        pollStatus: pollStatus
                    });
                    const G = briefingUi.homeTerminalLayout(left, right, panelY, panelH);
                    const HT = briefingUi.HOME_TYPE;
                    const tallHome = G.tall;
                    const ts = function (k) { return tallHome ? HT[k].s600 : HT[k].s520; };
                    const cardBorderCol = 'rgba(140,190,245,0.45)';
                    const drawCard = function (b, topCol, botCol, edgeCol, radius) {
                        const r = radius || 12;
                        rr(b.x, b.y + 2, b.w, b.h, r, '#00000044');
                        rr(b.x, b.y, b.w, b.h, r, botCol || '#16304f');
                        if (typeof cv.gradientRect === 'function') {
                            cv.gradientRect(b.x + 2, b.y + 2, b.w - 4, b.h - 4, [
                                [0.0, topCol || '#1b3a5e'],
                                [1.0, botCol || '#16304f']
                            ]);
                        }
                        cv.fillRect(b.x + r, b.y + 1, b.w - r * 2, 1.5, '#c8e4ff40');
                        if (typeof cv.strokeRoundRect === 'function') cv.strokeRoundRect(b.x, b.y, b.w, b.h, r, 1.5, edgeCol || cardBorderCol);
                    };

                    // Status metadata reused across top-right pill + terminal header + fuel card health
                    let hdrLabel = 'Connecting\u2026';
                    let hdrDot = '#c3d5ea';
                    let hdrTextCol = '#e6f0fc';
                    if (pollStatus.disabled) {
                        hdrLabel = 'Relay paused';
                        hdrDot = '#ff6961';
                        hdrTextCol = '#ffb0ab';
                    } else if (pollStatus.pairNeeded) {
                        hdrLabel = 'Pair needed';
                        hdrDot = '#ffd60a';
                        hdrTextCol = '#ffe980';
                    } else if (pollStatus.connected && pollStatus.stale) {
                        hdrLabel = 'Stale' + (pollStatus.okAgeText ? ' \u00b7 ' + pollStatus.okAgeText : '');
                        hdrDot = '#ffb340';
                        hdrTextCol = '#ffd999';
                    } else if (pollStatus.connected) {
                        hdrLabel = 'Live' + (pollStatus.okAgeText ? ' \u00b7 ' + pollStatus.okAgeText : '');
                        hdrDot = '#3ce66e';
                        hdrTextCol = '#a3f7bc';
                    } else if (pollStatus.errorKind === 'oversize') {
                        hdrLabel = 'Too large';
                        hdrDot = '#ff6961';
                        hdrTextCol = '#ffb0ab';
                    } else if (pollStatus.errorKind === 'timeout') {
                        hdrLabel = 'Timeout' + (pollStatus.okAgeText ? ' \u00b7 ' + pollStatus.okAgeText : '');
                        hdrDot = '#ffb340';
                        hdrTextCol = '#ffd999';
                    } else if (!pollStatus.loadingInitial) {
                        hdrLabel = 'Offline' + (pollStatus.okAgeText ? ' \u00b7 ' + pollStatus.okAgeText : '');
                        hdrDot = '#ffb340';
                        hdrTextCol = '#ffd999';
                    }

                    // Single Header Row (44px at 520, 46px at 600): NO duplicate "X7 AI", NO clock, NO duplicate temp
                    const H = G.header;
                    const hdrMidY = H.y + Math.round(H.h / 2);
                    const roundelR = tallHome ? 18 : 17;
                    const roundelX = H.x + roundelR;
                    const roundelY = hdrMidY;
                    disc(roundelX, roundelY, roundelR, '#dce4ee');
                    disc(roundelX, roundelY, roundelR - 1.6, '#0a121c');
                    if (typeof cv.arc === 'function') {
                        const innerR = roundelR - 4.8;
                        cv.arc(roundelX, roundelY, 0, innerR, 270, 360, '#ffffff');
                        cv.arc(roundelX, roundelY, 0, innerR, 90, 180, '#ffffff');
                        cv.arc(roundelX, roundelY, 0, innerR, 0, 90, '#3694e8');
                        cv.arc(roundelX, roundelY, 0, innerR, 180, 270, '#3694e8');
                        cv.arc(roundelX, roundelY, innerR, innerR + 1.0, 0, 360, '#dce4ee');
                    }
                    const fullDateMap = { Sun: 'Sunday,', Mon: 'Monday,', Tue: 'Tuesday,', Wed: 'Wednesday,', Thu: 'Thursday,', Fri: 'Friday,', Sat: 'Saturday,' };
                    const dateParts = String(brief.dateLabel || '').split(' ');
                    const fullDateText = (dateParts.length >= 3 && fullDateMap[dateParts[0]])
                        ? (fullDateMap[dateParts[0]] + ' ' + dateParts.slice(1).join(' '))
                        : brief.dateLabel;
                    const greetSize = ts('greeting');
                    const moveSize = ts('movementDate');
                    const statusSize = ts('statusPill');
                    const statusH = tallHome ? 32 : 30;
                    const statusW = Math.round(measureW(hdrLabel, statusSize, true) + 32);
                    const statusX = H.x + H.w - statusW;
                    const statusY = hdrMidY - Math.round(statusH / 2);
                    rr(statusX, statusY, statusW, statusH, Math.round(statusH / 2), '#173454');
                    if (typeof cv.strokeRoundRect === 'function') cv.strokeRoundRect(statusX, statusY, statusW, statusH, Math.round(statusH / 2), 1.5, cardBorderCol);
                    disc(statusX + 13, hdrMidY, 4.5, hdrDot);
                    txt(hdrLabel, statusX + 24, hdrMidY + 5.5, statusSize, hdrTextCol, true, 'left');

                    const greetX = roundelX + roundelR + 12;
                    const greetMaxW = Math.max(220, statusX - greetX - 20);
                    const greetTxt = feedUi.fitText(brief.greeting, greetMaxW, function (line) { return measureW(line, greetSize, true); });
                    const greetBaseY = hdrMidY + Math.round(greetSize * 0.35);
                    txt(greetTxt, greetX, greetBaseY, greetSize, '#ffffff', true, 'left');
                    const greetW = Math.round(measureW(greetTxt, greetSize, true));
                    const moveX = greetX + greetW + 18;
                    const moveMaxW = statusX - moveX - 16;
                    if (moveMaxW > 120) {
                        txt(feedUi.fitText(brief.movementText + ' \u00b7 ' + fullDateText, moveMaxW, function (line) { return measureW(line, moveSize, false); }), moveX, greetBaseY - 2, moveSize, '#c3d5ea', false, 'left');
                    }

                    // Main Left: Full-bleed Map Hero Card with bright steel-navy absent state & larger overlaid destination
                    const M = G.map;
                    drawCard(M, '#1f426b', '#16304f', cardBorderCol, 12);
                    const mapPad = 2;
                    const mapX = M.x + mapPad, mapY = M.y + mapPad;
                    const mapW = M.w - mapPad * 2, mapH = M.h - mapPad * 2;
                    const hasMapImg = ensureRouteMap(brief.mapKey) && typeof cv.image === 'function';
                    const activeRouteObj = (state.briefing && state.briefing.routes && (state.briefing.routes[brief.mapKey] || (brief.mapKey === 'work' ? state.briefing.routes.plymouth : null))) || null;
                    const isStylePreview = !!(activeRouteObj && activeRouteObj.map && activeRouteObj.map.stylePreview);
                    if (typeof cv.clip === 'function') cv.clip(mapX, mapY, mapW, mapH);
                    if (hasMapImg) {
                        cv.image(MAP_SLOT, mapX, mapY, mapW, mapH);
                    } else {
                        // Steel-navy map fallback gradient (never empty black!) + subtle street grid
                        if (typeof cv.gradientRect === 'function') {
                            cv.gradientRect(mapX, mapY, mapW, mapH, [
                                [0.0, '#1f4169'],
                                [0.55, '#193558'],
                                [1.0, '#132a47']
                            ]);
                        } else {
                            cv.fillRect(mapX, mapY, mapW, mapH, '#193558');
                        }
                        if (typeof cv.line === 'function') {
                            const gridStep = 44;
                            for (let gx = mapX + 24; gx < mapX + mapW; gx += gridStep) {
                                cv.line(gx, mapY, gx, mapY + mapH, 1, '#8cc2f51a');
                            }
                            for (let gy = mapY + 20; gy < mapY + mapH; gy += gridStep) {
                                cv.line(mapX, gy, mapX + mapW, gy, 1, '#8cc2f51a');
                            }
                        }
                        if (brief.route && brief.route.points && brief.route.points.length > 1 && typeof cv.polyline === 'function') {
                            const pts = brief.route.points.map(function (pt) { return [mapX + Math.round(mapW * 0.42) + pt[0] * (mapW * 0.52), mapY + 22 + pt[1] * (mapH - 44)]; });
                            cv.polyline(pts, 7, '#0f2847');
                            cv.polyline(pts, 5, '#42b8ff');
                            if (pts.length >= 2) {
                                cv.polyline([pts[pts.length - 2], pts[pts.length - 1]], 5, '#45eb8a');
                            }
                            disc(pts[0][0], pts[0][1], 8, '#ffffff');
                            disc(pts[0][0], pts[0][1], 4.5, '#2f8ff0');
                            disc(pts[pts.length - 1][0], pts[pts.length - 1][1], 8, '#45eb8a');
                            disc(pts[pts.length - 1][0], pts[pts.length - 1][1], 4, '#ffffff');
                        } else {
                            const absentCx = mapX + Math.round(mapW * 0.70);
                            const absentCy = mapY + Math.round(mapH * 0.44);
                            const absentMaxW = Math.round(mapW * 0.52);
                            txt(feedUi.fitText(brief.mapAbsentText || 'Map unavailable', absentMaxW, function (line) { return measureW(line, ts('mapAbsentTitle'), true); }), absentCx, absentCy, ts('mapAbsentTitle'), '#ffffff', true, 'center');
                            const mapSub = pollStatus.errorKind === 'oversize'
                                ? 'Relay response exceeded 256 KB'
                                : (pollStatus.pairNeeded ? 'Pair relay in More > Settings' : (pollStatus.offline ? (pollStatus.retryText ? ('Auto-retry \u00b7 ' + pollStatus.retryText) : 'Retrying automatically') : 'Typical route \u00b7 not live traffic'));
                            txt(feedUi.fitText(mapSub, absentMaxW, function (line) { return measureW(line, ts('mapAbsentSub'), false); }), absentCx, absentCy + 28, ts('mapAbsentSub'), '#c3d5ea', false, 'center');
                        }
                    }
                    // Reduced left scrim (46% width) so map & route shine through brightly
                    if (typeof cv.gradientRect === 'function') {
                        cv.gradientRect(mapX, mapY, Math.round(mapW * 0.46), mapH, [
                            [0.0, '#0a1c33e6'],
                            [0.56, '#0a1c33b8'],
                            [1.0, '#0a1c3300']
                        ]);
                    } else {
                        cv.fillRect(mapX, mapY, Math.round(mapW * 0.40), mapH, '#0a1c33d0');
                    }
                    if (typeof cv.noclip === 'function') cv.noclip();
                    if (typeof cv.strokeRoundRect === 'function') cv.strokeRoundRect(M.x, M.y, M.w, M.h, 12, 1.5, cardBorderCol);

                    const destName = (brief.destination.headline || '').replace(/^(Likely next:|Maybe next:|If heading to work:)\s*/i, '');
                    const overlayX = M.x + 18;
                    const overlayMaxW = Math.round(M.w * 0.41);
                    txt(feedUi.fitText('LIKELY NEXT', overlayMaxW, function (line) { return measureW(line, ts('likelyLabel'), true); }), overlayX, M.y + (tallHome ? 27 : 24), ts('likelyLabel'), '#8fd8ff', true, 'left');
                    const destSize = ts('destination');
                    txt(feedUi.fitText(destName || 'Destination', overlayMaxW, function (line) { return measureW(line, destSize, true); }), overlayX, M.y + (tallHome ? 68 : 62), destSize, '#ffffff', true, 'left');
                    if (brief.route) {
                        const etaSize = ts('routeEta');
                        const etaText = brief.route.minutes + ' min' + (brief.route.miles !== null ? ' \u00b7 ' + brief.route.miles + ' mi' : '');
                        txt(etaText, overlayX, M.y + (tallHome ? 98 : 90), etaSize, '#f2f8ff', true, 'left');
                        const leaveShort = brief.routePlan
                            ? brief.routePlan.leaveBy.replace('Leave now, arrive about', 'Arrive ~')
                            : 'Typical route \u00b7 not live traffic';
                        txt(feedUi.fitText(leaveShort, overlayMaxW, function (line) { return measureW(line, ts('routeLeave'), false); }), overlayX, M.y + (tallHome ? 122 : 113), ts('routeLeave'), '#cfe2f6', false, 'left');
                    } else {
                        const rUnavailTxt = feedUi.fitText(brief.routeAbsentText || 'Route unavailable', overlayMaxW, function (line) { return measureW(line, ts('routeEta'), true); });
                        txt(rUnavailTxt, overlayX, M.y + (tallHome ? 98 : 90), ts('routeEta'), '#ffffff', true, 'left');
                        const routeSub = pollStatus.errorKind === 'oversize'
                            ? 'Relay data exceeded 256 KB'
                            : (pollStatus.pairNeeded ? 'Pair in More > Settings' : 'Typical route \u00b7 not live traffic');
                        txt(feedUi.fitText(routeSub, overlayMaxW, function (line) { return measureW(line, ts('routeLeave'), false); }), overlayX, M.y + (tallHome ? 122 : 113), ts('routeLeave'), pollStatus.errorKind === 'oversize' ? '#ffb0ab' : '#c3d5ea', false, 'left');
                    }

                    // Prominent daylight-readable route button (46px at 520, 50px at 600)
                    const btnH = tallHome ? 50 : 46;
                    const btnY = M.y + M.h - btnH - 12;
                    const btnW = Math.min(340, overlayMaxW);
                    rr(overlayX, btnY, btnW, btnH, 10, '#102844ee');
                    if (typeof cv.strokeRoundRect === 'function') cv.strokeRoundRect(overlayX, btnY, btnW, btnH, 10, 1.5, 'rgba(155,205,255,0.52)');
                    if (typeof cv.polyline === 'function') {
                        const ax = overlayX + 20, ay = btnY + Math.round(btnH / 2);
                        cv.polyline([[ax - 5, ay + 9], [ax - 5, ay - 2], [ax + 6, ay - 7]], 2.6, '#ffffff');
                        cv.polyline([[ax + 0.5, ay - 10], [ax + 7, ay - 7], [ax + 4, ay - 0.5]], 2.4, '#ffffff');
                    }
                    const routeBtnTitle = feedUi.fitText('Route to ' + (destName || 'destination'), btnW - 46, function (line) { return measureW(line, ts('routeBtnTitle'), true); });
                    txt(routeBtnTitle, overlayX + 38, btnY + Math.round(btnH * 0.44), ts('routeBtnTitle'), '#ffffff', true, 'left');
                    const routeBtnSub = brief.route ? 'Typical route \u00b7 not live traffic' : (pollStatus.offline ? 'Waiting for relay' : 'Route pending');
                    txt(feedUi.fitText(routeBtnSub, btnW - 46, function (line) { return measureW(line, ts('routeBtnSub'), false); }), overlayX + 38, btnY + Math.round(btnH * 0.84), ts('routeBtnSub'), '#c3d5ea', false, 'left');

                    // Honest attribution bottom-right (>=11px)
                    const attrSize = ts('mapAttr');
                    const attrText = isStylePreview ? 'Map style preview \u00b7 OSM/OSRM fallback' : '\u00a9 OpenStreetMap \u00b7 OSRM';
                    const attrW = Math.round(measureW(attrText, attrSize, false) + 16);
                    const attrX = M.x + M.w - attrW - 10;
                    const attrY = M.y + M.h - 26;
                    rr(attrX, attrY, attrW, 20, 6, '#0b2038e0');
                    txt(attrText, attrX + 8, attrY + 14.5, attrSize, '#dce9f8', false, 'left');
                    if (brief.route && brief.routePlan && brief.routePlan.arrive && !isStylePreview && !hasMapImg) {
                        const etaPillText = 'Schematic \u00b7 map unavailable';
                        const epW = Math.round(measureW(etaPillText, 12, false) + 16);
                        rr(M.x + M.w - epW - 10, M.y + 10, epW, 22, 6, '#0b2038e0');
                        txt(etaPillText, M.x + M.w - epW - 2, M.y + 25, 12, '#dce9f8', false, 'left');
                    }

                    // Main Right: Bright blue Weather Card (#2a5d96 -> #1d4470, large sun/cloud + big 56-60px temp)
                    const W = G.weather;
                    drawCard(W, '#2a5d96', '#1d4470', 'rgba(165,210,255,0.55)', 12);
                    const drawWeatherIconStatic = function (kind, cx, cy, sc) {
                        if (kind === 'sun' || kind === 'partly') {
                            const sx = cx + (kind === 'partly' ? 12 : 0) * sc;
                            const sy = cy - (kind === 'partly' ? 9 : 0) * sc;
                            disc(sx, sy, 29 * sc, '#ffe07824');
                            disc(sx, sy, 21 * sc, '#ffdc643d');
                            disc(sx, sy, 16.5 * sc, '#f5a824');
                            disc(sx - 0.5 * sc, sy - 0.5 * sc, 15 * sc, '#ffd242');
                            disc(sx - 3 * sc, sy - 3 * sc, 10 * sc, '#ffe888');
                            disc(sx - 4.8 * sc, sy - 4.8 * sc, 5 * sc, '#fff9d6');
                        }
                        if (kind !== 'sun') {
                            disc(cx - 16 * sc, cy + 15 * sc, 11.5 * sc, '#0c1f3834');
                            disc(cx - 2 * sc, cy + 16 * sc, 13.5 * sc, '#0c1f3838');
                            disc(cx + 13 * sc, cy + 15 * sc, 10.5 * sc, '#0c1f3830');
                            disc(cx - 19 * sc, cy + 8 * sc, 12.5 * sc, '#8fa9c4');
                            disc(cx - 4 * sc, cy + 9 * sc, 14.5 * sc, '#9db6cf');
                            disc(cx + 12 * sc, cy + 8 * sc, 11.5 * sc, '#89a3bf');
                            rr(cx - 25 * sc, cy + 7 * sc, 44 * sc, 13 * sc, 6.5 * sc, '#97b0c9');
                            disc(cx - 17.5 * sc, cy + 5.5 * sc, 12.5 * sc, '#d6e2ee');
                            disc(cx - 2.5 * sc, cy - 1 * sc, 18 * sc, '#e8f0f7');
                            disc(cx + 12.5 * sc, cy + 5.5 * sc, 11.5 * sc, '#d0ddea');
                            rr(cx - 24 * sc, cy + 4 * sc, 42 * sc, 13.5 * sc, 6.5 * sc, '#e0eaf4');
                            if (kind === 'partly') disc(cx + 5 * sc, cy - 3 * sc, 10 * sc, '#fff8e355');
                            disc(cx - 5.5 * sc, cy - 4.5 * sc, 13 * sc, '#f5f9fc');
                            disc(cx - 16 * sc, cy + 2 * sc, 8.8 * sc, '#eef4f9');
                            disc(cx + 9 * sc, cy + 2 * sc, 8.2 * sc, '#e9f1f7');
                            disc(cx - 7 * sc, cy - 7 * sc, 7.2 * sc, '#ffffff');
                        }
                        if ((kind === 'rain' || kind === 'storm') && typeof cv.polyline === 'function') {
                            for (let di = 0; di < 3; di++) {
                                const dx = cx - 16 * sc + di * 14 * sc;
                                cv.polyline([[dx, cy + 24 * sc],[dx - 4 * sc, cy + 34 * sc]], Math.max(1.8, 2.5 * sc), '#6ec0ff');
                            }
                        }
                        if (kind === 'storm' && typeof cv.polyline === 'function') {
                            cv.polyline([[cx + 4 * sc, cy + 22 * sc],[cx - 4 * sc, cy + 36 * sc],[cx + 2 * sc, cy + 36 * sc],[cx - 4 * sc, cy + 47 * sc]], Math.max(1.9, 2.8 * sc), '#ffd60a');
                        }
                        if (kind === 'snow') {
                            for (let si2 = 0; si2 < 4; si2++) disc(cx - 16 * sc + si2 * 11 * sc, cy + 27 * sc + (si2 % 2) * 5 * sc, Math.max(1.8, 2.5 * sc), '#ffffff');
                        }
                        if (kind === 'fog' && typeof cv.polyline === 'function') {
                            for (let fi = 0; fi < 3; fi++) cv.polyline([[cx - 22 * sc, cy + (23 + fi * 7) * sc],[cx + 22 * sc, cy + (23 + fi * 7) * sc]], Math.max(1.7, 2.3 * sc), '#c4d6e8');
                        }
                    };
                    const hasWeather = brief.weather.tempF !== null || (brief.weather.hourly && brief.weather.hourly.length > 0);
                    if (!hasWeather) {
                        txt('WEATHER', W.x + 18, W.y + 26, ts('weatherLabel'), '#b3e6ff', true, 'left');
                        txt(feedUi.fitText('Weather unavailable', W.w - 36, function (line) { return measureW(line, ts('weatherAbsentTitle'), true); }), W.x + 18, W.y + (tallHome ? 76 : 68), ts('weatherAbsentTitle'), '#ffffff', true, 'left');
                        const wxReason = pollStatus.errorKind === 'oversize'
                            ? 'Relay data exceeded 256 KB limit'
                            : (pollStatus.pairNeeded ? 'Pair relay in More > Settings'
                                : (pollStatus.errorKind === 'timeout' ? ('Relay timeout' + (pollStatus.retryText ? ' \u00b7 ' + pollStatus.retryText : ''))
                                    : (pollStatus.offline ? ('Offline' + (pollStatus.retryText ? ' \u00b7 ' + pollStatus.retryText : '')) : 'No weather data in briefing')));
                        txt(feedUi.fitText(wxReason, W.w - 36, function (line) { return measureW(line, ts('weatherAbsentSub'), false); }), W.x + 18, W.y + (tallHome ? 108 : 98), ts('weatherAbsentSub'), '#dcebfa', false, 'left');
                        if (pollStatus.okAgeText) {
                            txt('Last relay sync: ' + pollStatus.okAgeText, W.x + 18, W.y + (tallHome ? 134 : 122), 15, '#c3d5ea', false, 'left');
                        }
                        cv.fillRect(W.x + 18, W.y + (tallHome ? 156 : 144), W.w - 36, 1.5, '#d8ebff33');
                        txt('Hourly forecast unavailable', W.x + 18, W.y + (tallHome ? 188 : 172), 15, '#c3d5ea', false, 'left');
                    } else {
                        txt('WEATHER', W.x + 18, W.y + (tallHome ? 22 : 20), ts('weatherLabel'), '#b3e6ff', true, 'left');
                        const wxTempSize = ts('weatherTemp');
                        txt(brief.weather.tempF === null ? '\u2014' : brief.weather.tempF + '\u00b0F', W.x + 18, W.y + (tallHome ? 82 : 72), wxTempSize, '#ffffff', true, 'left');
                        txt(brief.weather.label, W.x + 18, W.y + (tallHome ? 111 : 98), ts('weatherCond'), '#ffffff', true, 'left');
                        const locParts = ['Evesham'];
                        if (brief.weather.feelsF !== null) locParts.push('Feels ' + brief.weather.feelsF + '\u00b0');
                        if (brief.weather.windMph !== null) locParts.push(brief.weather.windMph + ' mph');
                        txt(feedUi.fitText(locParts.join(' \u00b7 '), W.w - 156, function (line) { return measureW(line, ts('weatherSub'), false); }), W.x + 18, W.y + (tallHome ? 134 : 118), ts('weatherSub'), '#dcebfa', false, 'left');
                        drawWeatherIconStatic(brief.weather.icon, W.x + W.w - (tallHome ? 88 : 82), W.y + (tallHome ? 72 : 62), tallHome ? 1.50 : 1.36);

                        if (brief.alert) {
                            const aw = Math.min(200, Math.round(measureW('\u26a0 ' + brief.alert, 14, true) + 18));
                            rr(W.x + W.w - aw - 14, W.y + (tallHome ? 116 : 102), aw, 22, 11, '#ffb34044');
                            txt(feedUi.fitText('\u26a0 ' + brief.alert, aw - 12, function (line) { return measureW(line, 14, true); }), W.x + W.w - aw - 5, W.y + (tallHome ? 132 : 118), 14, '#ffe29c', true, 'left');
                        }

                        const wxDivY = W.y + (tallHome ? 145 : 127);
                        cv.fillRect(W.x + 14, wxDivY, W.w - 28, 1.5, '#d8ebff44');
                        const hourly5 = (brief.weather.hourly || []).slice(0, 5);
                        if (!hourly5.length) {
                            txt('Hourly forecast unavailable', W.x + 18, wxDivY + 34, 15, '#dcebfa', false, 'left');
                        } else {
                            const cellW = (W.w - 28) / hourly5.length;
                            const miniCodeKind = function (code) {
                                const c = Number(code);
                                if (c === 0 || c === 1) return 'sun';
                                if (c === 2) return 'partly';
                                if ((c >= 71 && c <= 77) || c === 85 || c === 86) return 'snow';
                                if (c >= 95) return 'storm';
                                if (c >= 51) return 'rain';
                                if (c === 45 || c === 48) return 'fog';
                                return 'cloud';
                            };
                            hourly5.forEach(function (h, hi) {
                                const cx = W.x + 14 + Math.round(cellW * (hi + 0.5));
                                txt(h.time || '--', cx, wxDivY + (tallHome ? 22 : 19), ts('hourlyTime'), '#dcebfa', false, 'center');
                                drawWeatherIconStatic(miniCodeKind(h.code), cx, wxDivY + (tallHome ? 43 : 38), tallHome ? 0.38 : 0.34);
                                txt(h.tempF === null ? '\u2014' : h.tempF + '\u00b0', cx, wxDivY + (tallHome ? 70 : 63), ts('hourlyTemp'), '#ffffff', true, 'center');
                                if (tallHome && h.rainPct !== null) {
                                    txt(h.rainPct + '%', cx, wxDivY + 89, ts('hourlyRain'), h.rainPct >= 30 ? '#a8e6ff' : '#c3d5ea', false, 'center');
                                }
                            });
                        }
                    }

                    // Vector mini icons for bottom briefing cards
                    const drawMiniIcon = function (kind, cx, cy, col) {
                        const k = String(kind || '');
                        if (k === 'calendar' || k === 'next') {
                            if (typeof cv.strokeRoundRect === 'function') cv.strokeRoundRect(cx - 7, cy - 6, 14, 12, 2, 1.6, col);
                            cv.fillRect(cx - 7, cy - 2, 14, 1.3, col);
                        } else if (k === 'home' || k === 'family') {
                            if (typeof cv.polyline === 'function') {
                                cv.polyline([[cx - 8, cy + 1], [cx, cy - 7], [cx + 8, cy + 1]], 1.9, col);
                                cv.polyline([[cx - 5.5, cy - 1], [cx - 5.5, cy + 7], [cx + 5.5, cy + 7], [cx + 5.5, cy - 1]], 1.7, col);
                            }
                        } else if (k === 'fuel') {
                            if (typeof cv.strokeRoundRect === 'function') cv.strokeRoundRect(cx - 7, cy - 8.5, 11.5, 16.5, 2, 1.8, col);
                            cv.fillRect(cx - 4.4, cy - 5, 6.4, 4.4, col);
                        } else if (k === 'car') {
                            if (typeof cv.polyline === 'function') cv.polyline([[cx - 8.5, cy + 2], [cx - 5, cy - 3], [cx + 4, cy - 3], [cx + 8.5, cy + 2]], 1.7, col);
                            cv.fillRect(cx - 9.5, cy + 2, 19, 2.0, col);
                            disc(cx - 5, cy + 5.5, 2.0, col); disc(cx + 5, cy + 5.5, 2.0, col);
                        } else {
                            disc(cx, cy, 4.5, col);
                        }
                    };

                    // Bottom 3 daylight-readable briefing cards (aligned with Map / Weather edges; health folded into Fuel)
                    const SD = G.stripDest, SF = G.stripFuel, SH = G.stripHome;
                    drawCard(SD, '#1b3a5e', '#16304f', cardBorderCol, 10);
                    drawCard(SF, '#1b3a5e', '#16304f', cardBorderCol, 10);
                    drawCard(SH, '#1b3a5e', '#16304f', cardBorderCol, 10);

                    // Card 1: ROUTE & DESTINATION (chips height 38px, 16px bold, 14px sub)
                    const sdPad = 12;
                    txt('ROUTE & DESTINATION', SD.x + sdPad, SD.y + 18, ts('stripLabel'), '#a9c8e8', true, 'left');
                    drawMiniIcon('car', SD.x + SD.w - 22, SD.y + 13, '#a9c8e8');
                    const rankedAll = Array.isArray(brief.destination && brief.destination.ranked) ? brief.destination.ranked.slice(0, 4) : [];
                    const routesMap = (state.briefing && state.briefing.routes) || {};
                    const chipGap = 6;
                    const chipAreaW = SD.w - sdPad * 2;
                    const colCount = Math.max(1, rankedAll.length);
                    const chipH = 38;
                    const chipY = SD.y + 23;
                    const subY = SD.y + (tallHome ? 76 : 75);
                    let curChipX = SD.x + sdPad;
                    for (let rki = 0; rki < rankedAll.length; rki++) {
                        const rk = rankedAll[rki];
                        const active = brief.mapKey === rk.key;
                        const baseName = rk.key === 'calendar' ? 'Calendar' : rk.name;
                        const hasPct = typeof rk.confidence === 'number' && rk.confidence > 0;
                        const labelRaw = hasPct ? (baseName + ' ' + rk.confidence + '%') : baseName;
                        const colW = Math.floor((chipAreaW - chipGap * (colCount - 1)) / colCount);
                        const label = feedUi.fitText(labelRaw, colW - 8, function (line) { return measureW(line, ts('chipText'), true); });
                        const chipW = colW;
                        rr(curChipX, chipY, chipW, chipH, 10, active ? '#2f8ff0' : '#24466e');
                        if (!active && typeof cv.strokeRoundRect === 'function') cv.strokeRoundRect(curChipX, chipY, chipW, chipH, 10, 1.2, 'rgba(155,205,255,0.40)');
                        txt(label, curChipX + Math.round(chipW / 2), chipY + Math.round(chipH * 0.66), ts('chipText'), active ? '#ffffff' : '#dcebfb', true, 'center');
                        (function (key) { navBtn('mapDest-' + key, curChipX, chipY, chipW, chipH, function () { state.mapDestOverride = key; requestRender(); pollOnce(); }, 10); })(rk.key);

                        const rt = routesMap[rk.key] || (rk.key === 'work' ? routesMap.plymouth : null);
                        let subText = '';
                        if (rt && typeof rt.minutes === 'number') {
                            subText = Math.round(rt.minutes) + 'm' + (typeof rt.miles === 'number' ? ' \u00b7 ' + (Math.round(rt.miles * 10) / 10) + ' mi' : '');
                        } else if (rk.key === 'home') {
                            subText = 'Evesham';
                        } else if (rk.key === 'calendar') {
                            subText = (brief.calendar && brief.calendar.next) ? 'Event' : 'No event';
                        } else {
                            subText = '--';
                        }
                        txt(feedUi.fitText(subText, colW + 2, function (line) { return measureW(line, ts('chipSub'), false); }), curChipX + Math.round(chipW / 2), subY, ts('chipSub'), active ? '#ffffff' : '#c3d5ea', false, 'center');
                        curChipX += chipW + chipGap;
                    }

                    // Card 2: FUEL / RANGE + folded SYSTEM HEALTH (no separate 16px health row)
                    const sfPad = 14;
                    const rangeMi = brief.carInfo ? brief.carInfo.rangeMi : null;
                    const fuelWarn = rangeMi !== null && rangeMi < 100;
                    const fuelBad = rangeMi !== null && rangeMi < 50;
                    const fuelCol = fuelBad ? '#ff544a' : (fuelWarn ? '#ffb340' : '#3ce66e');
                    if (rangeMi !== null) {
                        const rTxt = rangeMi + ' mi range';
                        txt(rTxt, SF.x + sfPad, SF.y + 27, ts('fuelRange'), '#ffffff', true, 'left');
                        const rW = Math.round(measureW(rTxt, ts('fuelRange'), true));
                        const suffix = fuelBad ? ' \u00b7 Low fuel' : (fuelWarn ? ' \u00b7 Fuel soon' : ' \u00b7 OK');
                        txt(feedUi.fitText(suffix, SF.w - sfPad * 2 - rW - 26, function (line) { return measureW(line, ts('fuelSuffix'), true); }), SF.x + sfPad + rW + 4, SF.y + 26, ts('fuelSuffix'), fuelCol, true, 'left');
                    } else {
                        txt('Range unavailable', SF.x + sfPad, SF.y + 27, ts('fuelRange'), '#dcebfa', true, 'left');
                    }
                    drawMiniIcon('fuel', SF.x + SF.w - 22, SF.y + 21, rangeMi !== null ? fuelCol : '#a9c8e8');

                    const barX = SF.x + sfPad, barW = SF.w - sfPad * 2;
                    const barY = SF.y + 39, barH = 11;
                    rr(barX, barY, barW, barH, Math.round(barH / 2), '#33506f');
                    if (rangeMi !== null) {
                        const pct = Math.max(0.06, Math.min(1, rangeMi / 400));
                        const fillW = Math.max(14, Math.round(barW * pct));
                        rr(barX, barY, fillW, barH, Math.round(barH / 2), fuelCol);
                        if (fuelWarn) rr(barX + 1, barY + 1, Math.max(10, fillW - 2), Math.max(3, Math.floor(barH / 2)), 2, '#ffd08088');
                    }

                    let healthText = 'SYSTEM HEALTH: ALL OK';
                    let healthCol = '#5cf088';
                    if (pollStatus.disabled) { healthText = 'SYSTEM HEALTH: PAUSED'; healthCol = '#ff857d'; }
                    else if (pollStatus.pairNeeded) { healthText = 'SYSTEM HEALTH: PAIR'; healthCol = '#ffe366'; }
                    else if (pollStatus.errorKind === 'oversize') { healthText = 'SYSTEM HEALTH: TOO BIG'; healthCol = '#ff857d'; }
                    else if (pollStatus.errorKind === 'timeout') { healthText = 'SYSTEM HEALTH: TIMEOUT'; healthCol = '#ffc966'; }
                    else if (pollStatus.offline && !pollStatus.loadingInitial) { healthText = 'SYSTEM HEALTH: OFFLINE'; healthCol = '#ffc966'; }
                    else if (pollStatus.stale) { healthText = 'SYSTEM HEALTH: STALE'; healthCol = '#ffc966'; }
                    else if (briefFaultFresh && state.dtcScan.dtcCount > 0) { healthText = 'HEALTH: ' + state.dtcScan.dtcCount + ' DTC'; healthCol = '#ffc966'; }

                    const rawSvcText = (brief.carInfo && brief.carInfo.serviceText) ? brief.carInfo.serviceText
                        : ((brief.carInfo && brief.carInfo.milestoneText) ? brief.carInfo.milestoneText : '');
                    const svcLeftText = rawSvcText || (rangeMi !== null ? 'No service data' : 'No range data');
                    const healthW = Math.round(measureW(healthText, ts('healthText'), true) + 12);
                    txt(feedUi.fitText(svcLeftText, Math.max(80, barW - healthW), function (line) { return measureW(line, ts('fuelSub'), false); }), SF.x + sfPad, SF.y + (tallHome ? 73 : 71), ts('fuelSub'), '#c3d5ea', false, 'left');
                    txt(healthText, SF.x + SF.w - sfPad, SF.y + (tallHome ? 73 : 71), ts('healthText'), healthCol, true, 'right');

                    // Card 3: HOME & FAMILY + version stamp (>=12px)
                    const shPad = 14;
                    txt('HOME & FAMILY', SH.x + shPad, SH.y + 18, ts('stripLabel'), '#6df0a4', true, 'left');
                    txt('X7 AI ' + APP_VERSION, SH.x + SH.w - shPad, SH.y + 18, ts('versionStamp'), '#a9c8e8', false, 'right');
                    const dyn = brief.bottomCards || [];
                    const hasPkg = dyn.some(function (c) { return c.key === 'package'; });
                    const familyCard = dyn.find(function (c) { return c.key === 'family'; }) || null;
                    const homeCard = familyCard || dyn.find(function (c) { return c.key === 'package' || c.key === 'home' || c.key === 'next'; }) || null;
                    const famTitle = (brief.family && brief.family.batMitzvahDays > 0 && !hasPkg)
                        ? ('Maya Bat Mitzvah \u00b7 Oct 9, 2027 (' + brief.family.batMitzvahDays + 'd)')
                        : (homeCard ? homeCard.title : 'No home briefing');
                    const famSub = (brief.family && brief.family.batMitzvahDays > 0 && !hasPkg)
                        ? 'Adelphia, NJ'
                        : ((homeCard && homeCard.body) ? homeCard.body : 'Adelphia, NJ');
                    drawMiniIcon('home', SH.x + shPad + 9, SH.y + 44, '#8fd8ff');
                    txt(feedUi.fitText(famTitle, SH.w - shPad * 2 - 28, function (line) { return measureW(line, ts('familyTitle'), true); }), SH.x + shPad + 26, SH.y + 49, ts('familyTitle'), '#ffffff', true, 'left');
                    txt(feedUi.fitText(famSub, SH.w - shPad * 2 - 28, function (line) { return measureW(line, ts('familySub'), false); }), SH.x + shPad + 26, SH.y + (tallHome ? 73 : 71), ts('familySub'), '#c3d5ea', false, 'left');

                    // =========================================================================
                    // Muse Terminal Card (daylight-readable steel-navy continuation, 27-30%)
                    // =========================================================================
                    const T = G.terminal;
                    drawCard(T, '#173457', '#122a47', cardBorderCol, 12);
                    cv.fillRect(T.x + 14, T.y + 1, T.w - 28, 2, '#55aaff66');

                    // Single 30px Terminal Header
                    const tHdrH = 30;
                    const tHdrMidY = T.y + Math.round(tHdrH / 2) + 1;
                    const avR = 10;
                    const avX = T.x + 14 + avR;
                    if (ensureFeedAvatar() && typeof cv.image === 'function') {
                        cv.image(feedAvatar.SLOT, avX - avR, tHdrMidY - avR, avR * 2, avR * 2);
                    } else {
                        disc(avX, tHdrMidY, avR, '#1e4d80');
                        txt('M', avX, tHdrMidY + 5, 14, '#8fd8ff', true, 'center');
                    }
                    txt('Muse terminal', avX + avR + 9, tHdrMidY + 6, ts('termTitle'), '#ffffff', true, 'left');
                    const mtW = Math.round(measureW('Muse terminal', ts('termTitle'), true));
                    const termConnX = avX + avR + 9 + mtW + 14;
                    disc(termConnX, tHdrMidY, 4, hdrDot);
                    const termConnText = pollStatus.connected
                        ? (pollStatus.stale ? 'Relay stale' : 'Relay live')
                        : (pollStatus.pairNeeded ? 'Pair needed' : (pollStatus.disabled ? 'Paused' : 'Offline'));
                    const isSampleTx = !!(state.previewSampleTranscript);

                    // Honest Call Muse pill right side (wired ONLY to existing sendCallRequest -> /x7call, setup needed!)
                    const callLabel = state.callBusy ? 'Sending request\u2026' : (state.callStatus === 'Request sent' ? 'Requested \u00b7 trigger setup needed' : 'Call Muse \u00b7 setup needed');
                    const callW = Math.max(222, Math.round(measureW(callLabel, ts('termCall'), true) + 38));
                    const callH = 22;
                    const callX = T.x + T.w - callW - 12;
                    const callY = tHdrMidY - Math.round(callH / 2);
                    rr(callX, callY, callW, callH, Math.round(callH / 2), state.callBusy ? '#27578c' : '#1e436e');
                    if (typeof cv.strokeRoundRect === 'function') cv.strokeRoundRect(callX, callY, callW, callH, Math.round(callH / 2), 1.5, '#74beff99');
                    disc(callX + 13, tHdrMidY, 4, state.callStatus === 'Request sent' ? '#3ce66e' : '#7ad6ff');
                    txt(callLabel, callX + 24, tHdrMidY + 5, ts('termCall'), '#ffffff', true, 'left');
                    navBtn('termCallMuse', callX, callY, callW, callH, function () { sendCallRequest(); }, Math.round(callH / 2));

                    // Combined honest setup line in header at 520 (where separate input row is dropped to preserve huge 21px rows)
                    const hdrNoteMaxW = Math.max(120, callX - (termConnX + 12) - 16);
                    const txNote = tallHome
                        ? (isSampleTx ? ' \u00b7 Sample preview transcript' : ' \u00b7 Feed replies (newest bottom)')
                        : (' \u00b7 Type to Muse: setup needed' + (isSampleTx ? ' \u00b7 Sample' : ''));
                    txt(feedUi.fitText(termConnText + txNote, hdrNoteMaxW, function (line) { return measureW(line, ts('termStatus'), false); }), termConnX + 11, tHdrMidY + 5.5, ts('termStatus'), isSampleTx ? '#ffe099' : '#c3d5ea', false, 'left');

                    cv.fillRect(T.x + 10, T.y + tHdrH, T.w - 20, 1, '#98c7f533');

                    // Transcript area: latest 2 huge messages at 21-22px; at 600 also includes dedicated 32px honest input/call row
                    const tInputH = tallHome ? 32 : 0;
                    const tInputY = tallHome ? (T.y + T.h - tInputH - 3) : (T.y + T.h);
                    const tBodyTop = T.y + tHdrH + 3;
                    const tBodyBot = tallHome ? (tInputY - 3) : (T.y + T.h - 3);
                    const tBodyH = Math.max(56, tBodyBot - tBodyTop);
                    const maxTxItems = 2;
                    const txData = feedUi.buildTerminalTranscript(state.lines, { maxItems: maxTxItems, includeSysCalls: true });
                    const txItems = txData.items;
                    const txFont = ts('termBody');

                    if (!txItems.length) {
                        const emptyRowH = Math.min(tBodyH - 4, 62);
                        const emptyRowY = tBodyTop + Math.round((tBodyH - emptyRowH) / 2);
                        rr(T.x + 10, emptyRowY, T.w - 20, emptyRowH, 8, '#1a3a5f');
                        if (typeof cv.strokeRoundRect === 'function') cv.strokeRoundRect(T.x + 10, emptyRowY, T.w - 20, emptyRowH, 8, 1.2, '#8cc2f555');
                        txt(feedUi.fitText('No Muse replies in Feed yet. Replies via relay poll appear here newest at bottom.', T.w - 48, function (line) { return measureW(line, txFont, false); }), T.x + 22, emptyRowY + Math.round(emptyRowH * 0.48), txFont, '#ffffff', false, 'left');
                        txt(feedUi.fitText('Tap Call Muse to request a call (Phone trigger setup needed).', T.w - 48, function (line) { return measureW(line, 14, false); }), T.x + 22, emptyRowY + Math.round(emptyRowH * 0.84), 14, '#c3d5ea', false, 'left');
                    } else {
                        const rowGap = 4;
                        const maxRows = txItems.length;
                        const maxRowH = 44;
                        const rowH = Math.min(maxRowH, Math.floor((tBodyH - rowGap * (maxRows - 1)) / maxRows));
                        const totalRowsH = rowH * maxRows + rowGap * (maxRows - 1);
                        let ry = tBodyTop + Math.round((tBodyH - totalRowsH) / 2);
                        for (let ti = 0; ti < txItems.length; ti++) {
                            const msg = txItems[ti];
                            const isAlex = msg.role === 'alex';
                            const isMuse = msg.role === 'muse';
                            const rowBg = isAlex ? '#1d426e' : (isMuse ? '#18395e' : '#2e291c');
                            const accent = isAlex ? '#4daeff' : (isMuse ? '#3ee680' : '#ffc254');
                            const badgeFg = isAlex ? '#99d1ff' : (isMuse ? '#85f5ad' : '#ffe099');
                            const edgeCol = isAlex ? '#5caeff55' : (isMuse ? '#4ae08550' : '#ffc25455');
                            const rx = T.x + 10, rw = T.w - 20;
                            rr(rx, ry, rw, rowH, 8, rowBg);
                            rr(rx, ry + 3, 4, rowH - 6, 2, accent);
                            if (typeof cv.strokeRoundRect === 'function') cv.strokeRoundRect(rx, ry, rw, rowH, 8, 1.2, edgeCol);
                            const midY = ry + Math.round(rowH / 2);
                            const badgeText = isAlex ? 'ALEX' : (isMuse ? 'MUSE' : 'SYS');
                            rr(rx + 12, midY - 12, 60, 24, 6, isAlex ? '#3592f538' : (isMuse ? '#2fc46d36' : '#ffb34038'));
                            txt(badgeText, rx + 42, midY + 5, ts('termBadge'), badgeFg, true, 'center');
                            const textX = rx + 84;
                            const timeRightX = rx + rw - 14;
                            const timeTxt = msg.time || '--:--';
                            const timeSlotW = Math.round(measureW(timeTxt, ts('termTime'), false) + 18);
                            const maxMsgW = Math.max(120, timeRightX - timeSlotW - textX);
                            const msgLine = feedUi.fitText(msg.text, maxMsgW, function (line) { return measureW(line, txFont, false); });
                            txt(msgLine, textX, midY + Math.round(txFont * 0.34), txFont, '#ffffff', false, 'left');
                            txt(timeTxt, timeRightX, midY + 5, ts('termTime'), '#c3d5ea', false, 'right');
                            ry += rowH + rowGap;
                        }
                    }

                    // Dedicated honest input/call row on 1600x600 where extra height allows full 32px row
                    if (tallHome) {
                        const inpGap = 10;
                        const inpW = Math.round((T.w - 20 - inpGap) * 0.56);
                        const inpX = T.x + 10;
                        rr(inpX, tInputY, inpW, tInputH, 8, '#0f243d');
                        if (typeof cv.strokeRoundRect === 'function') cv.strokeRoundRect(inpX, tInputY, inpW, tInputH, 8, 1.2, '#8cc2f555');
                        const inputPlaceholder = feedUi.fitText('Type to Muse: setup needed (no keyboard / chat endpoint)', inpW - 28, function (line) { return measureW(line, ts('termInput'), false); });
                        txt(inputPlaceholder, inpX + 14, tInputY + Math.round(tInputH / 2) + 5.5, ts('termInput'), '#c3d5ea', false, 'left');

                        const statX = inpX + inpW + inpGap;
                        const statW = (T.x + T.w - 10) - statX;
                        rr(statX, tInputY, statW, tInputH, 8, '#193556');
                        if (typeof cv.strokeRoundRect === 'function') cv.strokeRoundRect(statX, tInputY, statW, tInputH, 8, 1.2, '#ffc25466');
                        disc(statX + 14, tInputY + Math.round(tInputH / 2), 4, state.callStatus === 'Request sent' ? '#3ce66e' : '#ffc254');
                        const capStatus = state.callBusy
                            ? 'Sending /x7call request to relay\u2026'
                            : (state.callStatus === 'Request sent'
                                ? 'Request logged \u00b7 Phone trigger setup needed'
                                : 'Tap Call Muse \u00b7 Phone trigger setup needed');
                        txt(feedUi.fitText(capStatus, statW - 36, function (line) { return measureW(line, ts('termInput'), true); }), statX + 26, tInputY + Math.round(tInputH / 2) + 5.5, ts('termInput'), state.callStatus === 'Request sent' ? '#a3f7bc' : '#ffe099', true, 'left');
                    }

                } else if (state.activeView === 'feed') {
                    // Dedicated full-height Feed view. Preserves user scroll; auto-scrolls only on first open or new items while at bottom.
                    const feedBg = hasBg ? ST.panelGlassStrong : UI_THEME.chatBg;
                    if (!hasBg) cv.fillRect(left, 0, 1600 - left, fullH, UI_THEME.chatBg);
                    const nowMs = Date.now();
                    const pollStatus = getPollStatusSnapshot(nowMs);
                    const padX = 28, innerX = left + padX, innerW = right - left - padX * 2;
                    const bodyTop = panelY + 92, bodyBottom = bottom - 10, bodyH = Math.max(120, bodyBottom - bodyTop);
                    const cards = feedUi.buildCards(state.lines);
                    const cardX = innerX, cardW = innerW, railX2 = cardX + 18, contentX = cardX + 158;

                    if (!cards.length) {
                        rr(cardX, bodyTop + 16, cardW, 140, 16, hasBg ? '#0a0f18b8' : '#1b2230');
                        if (typeof cv.strokeRoundRect === 'function') cv.strokeRoundRect(cardX, bodyTop + 16, cardW, 140, 16, 1, '#ffffff22');
                        const emptyHead = pollStatus.pairNeeded ? 'Pairing needed'
                            : (pollStatus.disabled ? 'Relay paused'
                                : (pollStatus.errorKind === 'oversize' ? 'Relay data too large'
                                    : (pollStatus.offline && !pollStatus.loadingInitial ? 'Relay offline' : 'No feed entries yet')));
                        const emptyBody = pollStatus.pairNeeded ? 'Open More > Settings and enter the 8-digit pairing code.'
                            : (pollStatus.disabled ? 'Relay kill switch is currently active.'
                                : (pollStatus.errorKind === 'oversize' ? (pollStatus.errorText || 'Response exceeded 256 KB cap.')
                                    : (pollStatus.offline && !pollStatus.loadingInitial ? ('Waiting to reconnect' + (pollStatus.retryText ? ' (' + pollStatus.retryText + ')' : '') + '.') : 'Replies, diagnostics, and events will appear here newest at bottom.')));
                        txt(emptyHead, cardX + 28, bodyTop + 68, 22, '#ffffff', true, 'left');
                        txt(emptyBody, cardX + 28, bodyTop + 102, 16, '#aeb6c4', false, 'left');
                    } else {
                        const layouts = [];
                        let contentH = 8;
                        for (let i = 0; i < cards.length; i++) {
                            const card = cards[i], expanded = state.expandedFeedKey === card.key;
                            const graphicW = card.graphic ? 210 : 0;
                            const textW = Math.max(120, cardW - (contentX - cardX) - 64 - graphicW);
                            const measureBody = function (line) {
                                const parts = feedUi.segments(line);
                                let w = 0;
                                for (let pi = 0; pi < parts.length; pi++) w += measureW(parts[pi].text, 16, parts[pi].kind !== 'plain');
                                return w;
                            };
                            const bodyFont = card.source === 'Muse' ? 19 : 16;
                            const bodyLines = feedUi.wrapMeasured(card.body, textW, measureBody).slice(0, expanded ? 12 : 4);
                            let h = 52 + bodyLines.length * (bodyFont + 5) + 10;
                            let detailLines = [];
                            if (expanded) {
                                const rawDetailLines = card.details.concat(['RAW  ' + card.raw]);
                                for (let di2 = 0; di2 < rawDetailLines.length; di2++) {
                                    const isRaw = rawDetailLines[di2].indexOf('RAW  ') === 0;
                                    const wrapped = feedUi.wrapMeasured(rawDetailLines[di2], textW, function (line) { return measureW(line, isRaw ? 13 : 15, false); });
                                    for (let wi = 0; wi < wrapped.length; wi++) detailLines.push({ text: wrapped[wi], raw: isRaw });
                                }
                                h += 22 + detailLines.length * 21 + 12;
                            }
                            layouts.push({ card: card, y: contentH, h: h, bodyLines: bodyLines, detailLines: detailLines, expanded: expanded, graphicW: graphicW, textW: textW, bodyFont: bodyFont });
                            contentH += h + 8;
                        }
                        const prevMax = state.maxScrollY || 0;
                        const nextMax = Math.max(0, contentH - bodyH);
                        const hasNewItems = state.lines.length > (state.feedLastLineCount || 0);
                        const scrollRes = feedUi.computeFeedScroll({
                            prevMaxScrollY: prevMax,
                            prevScrollY: state.scrollY,
                            nextMaxScrollY: nextMax,
                            firstOpen: !state.feedOpenedOnce,
                            hasNewItems: hasNewItems,
                            autoScroll: state.autoScroll
                        });
                        state.feedOpenedOnce = true;
                        state.feedLastLineCount = state.lines.length;
                        state.maxScrollY = nextMax;
                        state.scrollY = scrollRes.scrollY;
                        state.autoScroll = scrollRes.autoScroll;

                        if (typeof cv.clip === 'function') cv.clip(left, bodyTop, right - left, bodyH);
                        if (layouts.length > 1 && typeof cv.line === 'function') {
                            for (let li = 0; li < layouts.length - 1; li++) {
                                const a = layouts[li], b = layouts[li + 1];
                                cv.line(railX2, bodyTop + a.y + 26 - state.scrollY, railX2, bodyTop + b.y + 26 - state.scrollY, 2, a.card.color + '88');
                            }
                        }
                        for (let i = 0; i < layouts.length; i++) {
                            const FL = layouts[i], card = FL.card, y = bodyTop + FL.y - state.scrollY;
                            if (y + FL.h < bodyTop || y > bodyBottom) continue;
                            rr(cardX, y, cardW, FL.h, 16, hasBg ? '#0a0f18b8' : '#232936');
                            if (typeof cv.strokeRoundRect === 'function') cv.strokeRoundRect(cardX, y, cardW, FL.h, 16, 1, '#ffffff22');
                            disc(railX2, y + 26, 6, card.color);
                            txt(card.time, cardX + 34, y + 32, 14, card.color, false, 'left');
                            disc(contentX - 24, y + 26, 17, card.color + '33');
                            if (card.icon === 'muse' && ensureFeedAvatar() && typeof cv.image === 'function') cv.image(feedAvatar.SLOT, contentX - 41, y + 9, 34, 34);
                            else txt(card.source.slice(0, 1), contentX - 24, y + 32, 15, card.color, true, 'center');
                            txt(card.category, contentX, y + 22, 13, card.color, true, 'left');
                            txt(feedUi.fitText(card.title, FL.textW || 600, function (line) { return measureW(line, 20, true); }), contentX, y + 45, 20, '#ffffff', true, 'left');
                            txt(FL.expanded ? '\u2304' : '\u203a', cardX + cardW - 24, y + 40, 24, UI_THEME.muted, false, 'center');
                            let by = y + 68;
                            for (let bi = 0; bi < FL.bodyLines.length; bi++) {
                                const segs = feedUi.segments(FL.bodyLines[bi]);
                                let bx = contentX;
                                for (let si = 0; si < segs.length; si++) {
                                    const col = segs[si].kind === 'warn' ? '#ffb340' : (segs[si].kind === 'good' ? '#30d158' : (segs[si].kind === 'value' ? '#64d2ff' : '#c9d1d9'));
                                    txt(segs[si].text, bx, by, FL.bodyFont, col, segs[si].kind !== 'plain', 'left');
                                    bx += measureW(segs[si].text, FL.bodyFont, segs[si].kind !== 'plain');
                                }
                                by += FL.bodyFont + 6;
                            }
                            if (card.graphic === 'wifi') {
                                const gx = cardX + cardW - 238, gy = y + FL.h - 46;
                                txt('off/on', gx + 62, gy - 26, 13, '#ffb340', true, 'center');
                                if (typeof cv.polyline === 'function') cv.polyline([[gx, gy], [gx + 38, gy - 8], [gx + 66, gy + 16], [gx + 96, gy - 22], [gx + 132, gy + 8], [gx + 164, gy - 26], [gx + 205, gy - 28]], 3, '#30d158');
                                disc(gx + 66, gy + 16, 5, '#ffb340'); disc(gx + 164, gy - 26, 5, '#30d158');
                            }
                            if (FL.expanded) {
                                let dy = by + 8;
                                txt('FULL DETAILS', contentX, dy, 13, card.color, true, 'left'); dy += 22;
                                for (let di = 0; di < FL.detailLines.length; di++) {
                                    const rawLine = !!FL.detailLines[di].raw;
                                    txt(FL.detailLines[di].text, contentX, dy, rawLine ? 13 : 15, rawLine ? '#8b949e' : '#c9d1d9', false, 'left');
                                    dy += 21;
                                }
                            }
                            (function (key) {
                                const hitTop = Math.max(bodyTop, y);
                                const hitBot = Math.min(bodyBottom, y + FL.h);
                                if (hitBot > hitTop + 8) {
                                    navBtn('feedCard_' + key.replace(/[^A-Za-z0-9_-]/g, '_'), cardX, hitTop, cardW, hitBot - hitTop, function () {
                                        state.expandedFeedKey = state.expandedFeedKey === key ? '' : key;
                                        requestRender();
                                    }, 16);
                                }
                            })(card.key);
                        }
                        if (typeof cv.noclip === 'function') cv.noclip();
                        if (state.maxScrollY > 0) {
                            const trackH = bodyH - 18, barH = Math.max(28, Math.round(trackH * bodyH / contentH));
                            const barY = bodyTop + 9 + Math.round((trackH - barH) * state.scrollY / state.maxScrollY);
                            rr(right - 12, barY, 5, barH, 3, Date.now() < state.scrollbarUntil ? UI_THEME.scrollbar : '#ffffff38');
                        }
                    }

                    // Draw header AFTER clipped cards with an opaque backing strip so no scrolled card can ever appear under header.
                    cv.fillRect(left, 0, right - left, bodyTop, feedBg);
                    cv.fillRect(innerX, bodyTop - 1, innerW, 1, '#ffffff18');
                    txt('F E E D', innerX + 2, panelY + 24, 13, '#6eb8ff', true, 'left');
                    txt('Activity Feed', innerX + 2, panelY + 58, 32, '#ffffff', true, 'left');
                    for (let bi = 0; bi < M_BAR_COLORS.length; bi++) {
                        rr(innerX + 2 + bi * 50, panelY + 68, 44, 4, 2, M_BAR_COLORS[bi]);
                    }
                    const feedMeta = pollStatus.connected
                        ? ('Live' + (pollStatus.okAgeText ? ' \u00b7 updated ' + pollStatus.okAgeText : ''))
                        : (pollStatus.errorKind === 'oversize' ? (pollStatus.errorText || 'Relay data too large')
                            : (pollStatus.pairNeeded ? 'Pair needed'
                                : (pollStatus.disabled ? 'Relay paused'
                                    : ('Offline' + (pollStatus.okAgeText ? ' \u00b7 last ' + pollStatus.okAgeText : '')))));
                    txt(feedMeta, innerX + innerW - Math.max(70, pill.width) - 18, panelY + 50, 15, pollStatus.connected ? '#aeb6c4' : '#ffb340', false, 'right');
                    drawPill(innerX + innerW, panelY + 46);

                } else if (state.activeView === 'more') {
                    // Clean 3x2 tools grid for Stats, Signals, Capture, Faults, Coding, Settings
                    if (!hasBg) cv.fillRect(left, 0, 1600 - left, fullH, UI_THEME.chatBg);
                    const padX = 28, innerX = left + padX, innerW = right - left - padX * 2;
                    txt('M O R E', innerX + 2, panelY + 24, 13, '#6eb8ff', true, 'left');
                    txt('Tools & Settings', innerX + 2, panelY + 58, 32, '#ffffff', true, 'left');
                    for (let bi = 0; bi < M_BAR_COLORS.length; bi++) {
                        rr(innerX + 2 + bi * 50, panelY + 68, 44, 4, 2, M_BAR_COLORS[bi]);
                    }
                    txt('X7 AI ' + APP_VERSION, innerX + innerW - Math.max(70, pill.width) - 18, panelY + 50, 15, '#aeb6c4', false, 'right');
                    drawPill(innerX + innerW, panelY + 46);

                    const gridTop = panelY + 92;
                    const gridH = Math.max(260, panelH - 120);
                    const cols = 3, rows = 2, gapX = 18, gapY = 18;
                    const tileW = Math.floor((innerW - gapX * (cols - 1)) / cols);
                    const tileH = Math.floor((gridH - gapY * (rows - 1)) / rows);
                    for (let ti = 0; ti < MORE_TOOLS.length; ti++) {
                        const tool = MORE_TOOLS[ti];
                        const r = Math.floor(ti / cols), c = ti % cols;
                        const tx = innerX + c * (tileW + gapX);
                        const ty = gridTop + r * (tileH + gapY);
                        rr(tx, ty + 3, tileW, tileH, 18, '#00000055');
                        rr(tx, ty, tileW, tileH, 18, hasBg ? ST.settingsGlass : SOFT_THEME.cardBg);
                        cv.strokeRoundRect(tx, ty, tileW, tileH, 18, 1, SOFT_THEME.cardEdge);
                        disc(tx + 44, ty + 46, 22, '#64d2ff22');
                        drawNavIcon(tool.view, tx + 44, ty + 46, '#64d2ff');
                        txt(tool.title, tx + 82, ty + 54, 22, '#ffffff', true, 'left');
                        txt(feedUi.fitText(tool.desc, tileW - 44, function (line) { return measureW(line, 15, false); }), tx + 24, ty + Math.min(tileH - 28, 108), 15, '#aeb6c4', false, 'left');
                        (function (vId, bId) {
                            navBtn(bId, tx, ty, tileW, tileH, function () { switchView(vId); }, 18);
                        })(tool.view, tool.id);
                    }

                } else if (state.activeView === 'status') {
                    // Messages-style dark glass Live Computer Stats panel (read-only, no controls)
                    if (!hasBg) cv.fillRect(left, 0, 1600 - left, fullH, UI_THEME.chatBg);
                    const padX = 28;
                    const innerX = left + padX;
                    const innerW = right - left - padX * 2;
                    const glassCardBg = hasBg ? ST.settingsGlass : SOFT_THEME.cardBg;

                    txt('S T A T S', innerX + 2, panelY + 26, 13, '#6eb8ff', true, 'left');
                    txt('Computer Stats', innerX + 2, panelY + 62, 34, '#ffffff', true, 'left');
                    for (let bi = 0; bi < M_BAR_COLORS.length; bi++) {
                        rr(innerX + 2 + bi * 50, panelY + 72, 44, 4, 2, M_BAR_COLORS[bi]);
                    }
                    const loadArr = (stats.cpu && Array.isArray(stats.cpu.loadAvg)) ? stats.cpu.loadAvg : null;
                    const loadHdr = loadArr
                        ? ('load ' + (loadArr[0] !== null ? loadArr[0].toFixed(2) : 'n/a') + ' / ' +
                           (loadArr[1] !== null ? loadArr[1].toFixed(2) : 'n/a') + ' / ' +
                           (loadArr[2] !== null ? loadArr[2].toFixed(2) : 'n/a'))
                        : 'load n/a';
                    txt(loadHdr + '  \u00b7  0.5s live', innerX + innerW - pill.width - 18, panelY + 54, 15, UI_THEME.dim, false, 'right');
                    drawPill(innerX + innerW, panelY + 48);

                    const gridY = panelY + 90;
                    const footH = 28;
                    const totalH = Math.max(290, panelH - 90 - footH);
                    const colGap = 16;
                    const rowGap = 12;
                    const colW = Math.floor((innerW - colGap) / 2);
                    const col1X = innerX;
                    const col2X = innerX + colW + colGap;

                    const drawGlassCard = function (cx, cy, cw, ch, title, rightMeta) {
                        rr(cx, cy, cw, ch, 18, glassCardBg);
                        cv.strokeRoundRect(cx, cy, cw, ch, 18, 1, SOFT_THEME.cardEdge);
                        txt(title, cx + 20, cy + 25, 12, '#6eb8ff', true, 'left');
                        if (rightMeta) {
                            txt(rightMeta, cx + cw - 20, cy + 25, 12, UI_THEME.muted, false, 'right');
                        }
                    };

                    // Left column: CPU | RAM | DISK
                    const cpuH = Math.round((totalH - rowGap * 2) * 0.47);
                    const memH = Math.round((totalH - rowGap * 2) * 0.24);
                    const diskH = totalH - rowGap * 2 - cpuH - memH;

                    // --- CPU Card ---
                    const coreCountLbl = (stats.cpu && stats.cpu.coreCount !== null)
                        ? (stats.cpu.coreCount + (stats.cpu.coreCount === 1 ? ' core' : ' cores'))
                        : 'cores n/a';
                    drawGlassCard(col1X, gridY, colW, cpuH, 'CPU', coreCountLbl + '  \u00b7  ' + loadHdr);
                    const cpx = col1X + 20;
                    const cpw = colW - 40;
                    const cpuPct = (stats.cpu && stats.cpu.overallPct !== null) ? stats.cpu.overallPct : null;
                    const cpuRight = cpuPct !== null
                        ? (Math.round(cpuPct) + '%')
                        : (stats.cpu && stats.cpu.warming ? 'warming...' : 'n/a');
                    txt('Overall', cpx, gridY + 47, 15, UI_THEME.dim, false, 'left');
                    txt(cpuRight, cpx + cpw, gridY + 47, 16, cpuPct !== null ? barColorForPercent(cpuPct) : '#aeb6c4', true, 'right');
                    drawMeterBar(cpx, gridY + 54, cpw, 11, cpuPct);

                    // Per-core mini bars grid
                    const cores = (stats.cpu && Array.isArray(stats.cpu.coresPct)) ? stats.cpu.coresPct : [];
                    const coresTop = gridY + 76;
                    const coresAvailH = Math.max(24, cpuH - 86);
                    if (cores.length > 0) {
                        const colsN = cores.length <= 2 ? cores.length : (cores.length <= 4 ? 2 : 4);
                        const rowsN = Math.ceil(cores.length / colsN);
                        const cellGapX = 14;
                        const cellW = Math.floor((cpw - cellGapX * (colsN - 1)) / colsN);
                        const cellH = Math.max(18, Math.floor(coresAvailH / rowsN));
                        const barH = cellH >= 30 ? 7 : 5;
                        for (let ci = 0; ci < cores.length; ci++) {
                            const cr = Math.floor(ci / colsN);
                            const cc = ci % colsN;
                            const cellX = cpx + cc * (cellW + cellGapX);
                            const cellY = coresTop + cr * cellH;
                            const core = cores[ci];
                            const coreLbl = 'C' + core.name.replace(/^cpu/, '');
                            const coreVal = core.pct !== null ? (Math.round(core.pct) + '%') : (stats.cpu.warming ? '\u2026' : 'n/a');
                            const lblY = cellY + Math.min(14, cellH - barH - 4);
                            txt(coreLbl, cellX, lblY, cellH >= 28 ? 12 : 11, UI_THEME.muted, false, 'left');
                            txt(coreVal, cellX + cellW, lblY, cellH >= 28 ? 12 : 11, core.pct !== null ? '#e6ecf8' : UI_THEME.muted, true, 'right');
                            drawMeterBar(cellX, lblY + 5, cellW, barH, core.pct);
                        }
                    } else {
                        txt('Per-core usage: ' + (stats.cpu && stats.cpu.warming ? 'warming first sample...' : 'n/a'),
                            cpx, coresTop + 20, 13, UI_THEME.muted, false, 'left');
                    }

                    // --- RAM Card ---
                    const memY = gridY + cpuH + rowGap;
                    const m = stats.memory || {};
                    const memMeta = m.available
                        ? ('free ' + formatBytes(m.availableBytes !== null ? m.availableBytes : m.freeBytes) +
                           (m.source === 'meminfo' ? '  \u00b7  MemAvail' : ''))
                        : 'unavailable';
                    drawGlassCard(col1X, memY, colW, memH, 'MEMORY', memMeta);
                    const memUsedLbl = m.available
                        ? (formatBytes(m.usedBytes) + ' / ' + formatBytes(m.totalBytes))
                        : 'n/a';
                    const memPctLbl = (m.usedPct !== null && m.usedPct !== undefined) ? (Math.round(m.usedPct) + '%') : 'n/a';
                    txt(memUsedLbl, cpx, memY + 49, 15, '#e6ecf8', false, 'left');
                    txt(memPctLbl, cpx + cpw, memY + 49, 16, m.usedPct !== null ? barColorForPercent(m.usedPct) : '#aeb6c4', true, 'right');
                    drawMeterBar(cpx, memY + 57, cpw, 11, m.usedPct);

                    // --- DISK Card ---
                    const diskY = memY + memH + rowGap;
                    const dk = stats.disk || {};
                    const diskAge = (dk.ts !== null && dk.ts !== undefined)
                        ? ('df ' + Math.max(0, Math.round((Date.now() - dk.ts) / 1000)) + 's ago')
                        : 'df pending';
                    const diskMeta = dk.available ? diskAge : 'cached 120s  \u00b7  n/a';
                    drawGlassCard(col1X, diskY, colW, diskH, 'DISK', diskMeta);
                    const diskRows = [
                        { label: '/', info: dk.root },
                        { label: '/var/opt', info: dk.varOpt }
                    ];
                    const dkStartY = diskY + 34;
                    const dkStep = Math.max(26, Math.floor((diskH - 42) / 2));
                    for (let di = 0; di < diskRows.length; di++) {
                        const dr = diskRows[di];
                        const dy = dkStartY + di * dkStep;
                        const info = dr.info;
                        const lbl = info && info.sameAs ? (dr.label + ' (' + info.sameAs + ')') : dr.label;
                        const valStr = info
                            ? (info.used + ' / ' + info.size + '  ' + (info.usePct !== null ? info.usePct + '%' : 'n/a'))
                            : 'n/a';
                        txt(lbl, cpx, dy + 11, 13, UI_THEME.dim, false, 'left');
                        txt(valStr, cpx + cpw, dy + 11, 13, info && info.usePct !== null ? '#e6ecf8' : UI_THEME.muted, true, 'right');
                        drawMeterBar(cpx, dy + 16, cpw, 7, info ? info.usePct : null);
                    }

                    // Right column: NETWORK | SYSTEM
                    const netH = Math.round((totalH - rowGap) * 0.45);
                    const sysH = totalH - rowGap - netH;
                    const npx = col2X + 20;
                    const npw = colW - 40;

                    // --- NETWORK Card ---
                    const net = stats.network || {};
                    const netIfaces = Array.isArray(net.ifaces) ? net.ifaces : [];
                    const findNetIface = function (nm) {
                        for (let i = 0; i < netIfaces.length; i++) {
                            if (netIfaces[i].name === nm) return netIfaces[i];
                        }
                        return null;
                    };
                    const w0 = findNetIface('wlan0');
                    const wb = findNetIface('wlan_bridge');
                    const leaseShort = formatLeaseShort(net.lease);
                    drawGlassCard(col2X, gridY, colW, netH, 'NETWORK', netIfaces.length ? (netIfaces.length + ' ifaces') : 'n/a');

                    const fmtIfaceRight = function (ip, dev) {
                        const ipStr = ip || 'n/a';
                        if (!dev || (dev.rxBytes === null && dev.txBytes === null)) return ipStr;
                        const rxPart = dev.rxPerSec !== null ? formatBytesRate(dev.rxPerSec) : formatBytes(dev.rxBytes);
                        const txPart = dev.txPerSec !== null ? formatBytesRate(dev.txPerSec) : formatBytes(dev.txBytes);
                        return ipStr + '  \u00b7  \u2193' + rxPart + ' \u2191' + txPart;
                    };
                    const leaseObj = (net.lease && net.lease.available && net.lease.lease) ? net.lease.lease : null;
                    const gwDns = leaseObj
                        ? ((leaseObj.gateway ? ('gw ' + leaseObj.gateway) : 'gw n/a') +
                           (Array.isArray(leaseObj.dns) && leaseObj.dns.length ? ('  \u00b7  dns ' + leaseObj.dns.join(',')) : ''))
                        : 'n/a';
                    const otherIfaces = netIfaces
                        .filter(function (x) { return x.name !== 'wlan0' && x.name !== 'wlan_bridge'; })
                        .slice(0, 4)
                        .map(function (x) { return x.name + (x.ipv4 ? '(' + x.ipv4 + ')' : ''); })
                        .join(', ');
                    const netRows = [
                        { label: 'wlan0 (home)', val: fmtIfaceRight(net.wlan0Ip, w0), dot: net.wlan0Ip ? UI_THEME.liveDot : '#5a6270' },
                        { label: 'wlan_bridge', val: fmtIfaceRight(net.wlanBridgeIp, wb), dot: net.wlanBridgeIp ? UI_THEME.liveDot : '#5a6270' },
                        { label: 'Lease', val: leaseShort, dot: leaseObj ? UI_THEME.liveDot : '#5a6270' },
                        { label: 'GW / DNS', val: gwDns, dot: leaseObj ? '#aeb6c4' : '#5a6270' },
                        { label: 'Other ifaces', val: otherIfaces || 'none', dot: '#aeb6c4' }
                    ];
                    const nRowStart = gridY + 34;
                    const nRowH = Math.max(22, Math.floor((netH - 42) / netRows.length));
                    for (let ni = 0; ni < netRows.length; ni++) {
                        const nr = netRows[ni];
                        const ny = nRowStart + ni * nRowH;
                        const ty = ny + Math.round(nRowH * 0.65);
                        txt(nr.label, npx, ty, 13, UI_THEME.dim, false, 'left');
                        const valText = String(nr.val || 'n/a').slice(0, 56);
                        txt(valText, npx + npw, ty, 13, valText === 'n/a' ? UI_THEME.muted : '#e6ecf8', true, 'right');
                        if (ni < netRows.length - 1) {
                            cv.fillRect(npx, ny + nRowH, npw, 1, divCol);
                        }
                    }

                    // --- SYSTEM Card ---
                    const sysY = gridY + netH + rowGap;
                    const syData = stats.system || {};
                    const th = stats.thermal || {};
                    const sigs = stats.signals || {};
                    const rel = stats.relay || {};
                    const cap = stats.capture || {};

                    drawGlassCard(col2X, sysY, colW, sysH, 'SYSTEM', 'X7 AI ' + APP_VERSION + '  \u00b7  RO');

                    const tempStr = (th.zones && th.zones.length)
                        ? th.zones.slice(0, 4).map(function (z) { return z.label + ' ' + z.tempC.toFixed(1) + '\u00b0C'; }).join('  \u00b7  ')
                        : 'n/a';
                    const sigParts = [];
                    sigParts.push('spd:' + (sigs.speedKmh !== null && sigs.speedKmh !== undefined ? (sigs.speedKmh + 'km/h') : 'n/a'));
                    sigParts.push('gear:' + (sigs.gear || 'n/a'));
                    sigParts.push('gps:' + (sigs.hasGps ? 'ok' : 'n/a'));
                    const sigMini = sigParts.join('  \u00b7  ') + ' (' + (sigs.present ? sigs.present.length : 0) + '/' + (sigs.total || SNAPSHOT_KEYS.length) + ')';
                    const relayVal = (rel.connected ? 'Live' : (rel.disabled ? 'Disabled' : 'Offline')) + '  \u00b7  ' + (rel.host || 'n/a') + '  \u00b7  #' + (rel.lastId || 0);
                    const capVal = cap.running
                        ? ('Running (' + (cap.preset || 'custom') + ' \u00b7 ' + cap.eventCount + ' ev)')
                        : 'Idle';
                    const sysRows = [
                        { label: 'Uptime', val: formatUptime(syData.uptimeSec) },
                        { label: 'Processes', val: syData.procCount !== null && syData.procCount !== undefined ? String(syData.procCount) : 'n/a' },
                        { label: 'Thermal', val: tempStr },
                        { label: 'Relay', val: relayVal, color: rel.connected ? UI_THEME.liveDot : (rel.disabled ? UI_THEME.errDot : '#ffd60a') },
                        { label: 'Capture', val: capVal, color: cap.running ? '#2ea8ff' : '#e6ecf8' },
                        { label: 'Signals', val: sigMini }
                    ];
                    const sRowStart = sysY + 34;
                    const sRowH = Math.max(22, Math.floor((sysH - 42) / sysRows.length));
                    for (let si = 0; si < sysRows.length; si++) {
                        const sr = sysRows[si];
                        const sry = sRowStart + si * sRowH;
                        const sty = sry + Math.round(sRowH * 0.65);
                        txt(sr.label, npx, sty, 13, UI_THEME.dim, false, 'left');
                        const sval = String(sr.val || 'n/a').slice(0, 62);
                        txt(sval, npx + npw, sty, 13, sr.color || (sval === 'n/a' ? UI_THEME.muted : '#e6ecf8'), true, 'right');
                        if (si < sysRows.length - 1) {
                            cv.fillRect(npx, sry + sRowH, npw, 1, divCol);
                        }
                    }

                    const footY = panelY + panelH - 12;
                    txt('Read-only live stats  \u00b7  sample ' + (stats.sampleMs || 0) + 'ms  \u00b7  df cached 120s  \u00b7  tokens redacted',
                        innerX + 4, footY, 13, UI_THEME.muted, false, 'left');
                    txt('Kill switch: relay controlled',
                        innerX + innerW - 4, footY, 13, UI_THEME.muted, false, 'right');

                } else if (state.activeView === 'dashboard') {
                    if (!hasBg) cv.fillRect(left, 0, 1600 - left, fullH, UI_THEME.chatBg);
                    const dashFaultFresh = !!(state.dtcScan && state.dtcScan.ts && (Date.now() - state.dtcScan.ts) < 7 * 24 * 3600 * 1000);
                    const dashHelpers = {
                        txt: txt, rr: rr,
                        cardBg: hasBg ? ST.settingsGlass : SOFT_THEME.cardBg,
                        cardEdge: SOFT_THEME.cardEdge
                    };
                    const dashData = {
                        snap: snap, stats: stats, dashboard: state.dashboard || null,
                        nowMs: Date.now(),
                        faultFresh: dashFaultFresh, faultCount: dashFaultFresh ? state.dtcScan.dtcCount : null
                    };
                    try {
                        dashboardUi.render(cv, { left: left, right: right, panelY: panelY, panelH: panelH }, dashData, dashHelpers);
                    } catch (dashErr) {
                        log.error('x7ai dashboard render failed: ' + String(dashErr && dashErr.message || dashErr));
                        if (typeof dashboardUi.renderFallback === 'function') {
                            dashboardUi.renderFallback(cv, { left: left, right: right, panelY: panelY, panelH: panelH }, dashData, dashHelpers, dashErr);
                        }
                    }

                } else if (state.activeView === 'signals') {
                    if (!hasBg) cv.fillRect(left, 0, 1600 - left, fullH, UI_THEME.chatBg);
                    const sigAct = getCurrentSignalsActive(Date.now());
                    const sigRes = panelsUi.renderSignalsPanel(cv, {
                        left: left, right: right, panelY: panelY, panelH: panelH
                    }, {
                        snap: snap,
                        nowMs: Date.now(),
                        scrollY: state.signalsScrollY,
                        lowPower: state.lowPower,
                        signalsActive: sigAct.active
                    }, {
                        txt: txt,
                        rr: rr,
                        drawPill: drawPill,
                        pillWidth: pill.width,
                        barColors: M_BAR_COLORS,
                        cardBg: hasBg ? ST.settingsGlass : SOFT_THEME.cardBg,
                        cardEdge: SOFT_THEME.cardEdge,
                        divCol: divCol
                    });
                    state.signalsMaxScrollY = sigRes.maxScrollY;
                    state.signalsScrollY = sigRes.scrollY;

                } else if (state.activeView === 'capture') {
                    if (!hasBg) cv.fillRect(left, 0, 1600 - left, fullH, UI_THEME.chatBg);
                    panelsUi.renderCapturePanel(cv, {
                        left: left, right: right, panelY: panelY, panelH: panelH
                    }, {
                        captureState: state.captureState,
                        spoolStatus: spool.status(),
                        selectedPreset: state.selectedCapturePreset,
                        nowMs: Date.now(),
                        onSelectPreset: function (pKey) {
                            state.selectedCapturePreset = pKey;
                            requestRender();
                        },
                        onStartCapture: function (pKey) {
                            const startRes = captureCtx.start({
                                preset: pKey,
                                durationSec: 300,
                                intervalMs: 1000,
                                keywords: [],
                                logPaths: [],
                                watchPaths: []
                            }, null);
                            if (startRes.ok) {
                                sysLine('capture started (' + pKey + ' 300s)');
                                if (pKey === 'battery' && v12Reader) {
                                    v12Reader.pollIfDue(Date.now(), true).then(function (r) {
                                        if (r) { state.v12State = r; requestRender(); }
                                    }).catch(function () {});
                                }
                            } else {
                                sysLine('capture start rejected: ' + (startRes.error || 'error'));
                            }
                            requestRender();
                        },
                        onStopCapture: function () {
                            const fin = finalizeCapture('manual', state.captureState ? state.captureState.commandId : null);
                            if (fin) {
                                sendReport(fin.report.commandId, fin.report, [fin.summary]).catch(function () {});
                            }
                            requestRender();
                        }
                    }, {
                        txt: txt,
                        rr: rr,
                        btn: navBtn,
                        drawPill: drawPill,
                        pillWidth: pill.width,
                        barColors: M_BAR_COLORS,
                        cardBg: hasBg ? ST.settingsGlass : SOFT_THEME.cardBg,
                        cardEdge: SOFT_THEME.cardEdge,
                        divCol: divCol
                    });

                } else if (state.activeView === 'faults') {
                    if (!hasBg) cv.fillRect(left, 0, 1600 - left, fullH, UI_THEME.chatBg);
                    const fltRes = panelsUi.renderFaultsPanel(cv, {
                        left: left, right: right, panelY: panelY, panelH: panelH
                    }, {
                        activeAlerts: state.alertState.active,
                        faultLogLines: state.lastFaultLogLines,
                        stats: stats,
                        snap: snap,
                        alertsEnabled: state.alertsEnabled,
                        lastScanSummary: state.lastScanSummary,
                        dtcScan: state.dtcScan,
                        dtcScanning: state.dtcScanning,
                        dtcReplyCount: state.dtcReplyCount,
                        nowMs: Date.now(),
                        scrollY: state.faultsScrollY,
                        onCopySummary: function (summary) {
                            sysLine(summary);
                            setNote('Fault summary copied to Feed');
                            requestRender();
                        },
                        onScanFaults: function () {
                            if (state.dtcScanning || dtcScanner.inFlight) return;
                            const startTs = Date.now();
                            state.dtcScanning = true;
                            state.dtcReplyCount = 0;
                            sysLine('DTC scan started (read-only 19 02 0C)...');
                            requestRender();
                            dtcScanner.scan({
                                nowMs: startTs,
                                onReply: function (_ecu, count) {
                                    state.dtcReplyCount = count;
                                    if (pageVisible && state.activeView === 'faults') requestRender();
                                }
                            }).then(function (res) {
                                state.dtcScanning = false;
                                state.dtcScan = res;
                                saveState(ctx.settings, state);
                                state.faultsScrollY = 0;
                                let summary = '';
                                if (res && res.blocked) {
                                    summary = 'DTC scan blocked: ' + (res.error || 'sleep guard');
                                } else if (res && !res.ok) {
                                    summary = 'DTC scan failed: ' + (res.error || 'error');
                                } else if (res) {
                                    summary = 'DTC scan ok: ' + res.dtcCount + ' DTCs from ' + res.ecuCount + ' ECUs';
                                }
                                if (summary) {
                                    sysLine(summary);
                                    state.lastResult = summary.slice(0, 48);
                                    logAction({
                                        ts: startTs,
                                        id: null,
                                        type: 'dtc_scan',
                                        op: '19 02 0C',
                                        result: summary,
                                        durationMs: Date.now() - startTs
                                    });
                                }
                                requestRender();
                            }).catch(function (err) {
                                state.dtcScanning = false;
                                const msg = 'DTC scan error: ' + String(err && err.message || err).slice(0, 60);
                                state.dtcScan = { ok: false, blocked: false, error: msg, ts: Date.now(), ecuCount: 0, dtcCount: 0, entries: [], ecus: [] };
                                sysLine(msg);
                                logAction({ ts: startTs, id: null, type: 'dtc_scan', op: '19 02 0C', result: msg, durationMs: Date.now() - startTs });
                                requestRender();
                            });
                        }
                    }, {
                        txt: txt,
                        rr: rr,
                        btn: navBtn,
                        drawPill: drawPill,
                        pillWidth: pill.width,
                        barColors: M_BAR_COLORS,
                        cardBg: hasBg ? ST.settingsGlass : SOFT_THEME.cardBg,
                        cardEdge: SOFT_THEME.cardEdge,
                        divCol: divCol
                    });
                    if (fltRes) {
                        state.faultsMaxScrollY = fltRes.maxScrollY;
                        state.faultsScrollY = fltRes.scrollY;
                    }

                } else if (state.activeView === 'coding') {
                    if (!hasBg) cv.fillRect(left, 0, 1600 - left, fullH, UI_THEME.chatBg);
                    const codRes = panelsUi.renderCodingPanel(cv, {
                        left: left, right: right, panelY: panelY, panelH: panelH
                    }, {
                        catalog: spoolAlerts.CODING_CATALOG,
                        scrollY: state.codingScrollY,
                        selectedId: state.codingSelectedId,
                        preparedRequests: state.codingPrepared,
                        onSelectOption: function (optId) {
                            state.codingSelectedId = optId;
                            saveState(ctx.settings, state);
                            requestRender();
                        },
                        onPrepareRequest: function (opt) {
                            const req = buildPreparedCodingRequest(opt, Date.now());
                            if (!req) return;
                            if (!state.codingPrepared || typeof state.codingPrepared !== 'object') state.codingPrepared = {};
                            state.codingPrepared[req.optionId] = req;
                            state.codingSelectedId = req.optionId;
                            saveState(ctx.settings, state);
                            const line = 'coding prepared: ' + req.name + ' (' + req.module + ') \u2014 ' + req.status;
                            sysLine(line);
                            state.lastResult = ('prepared ' + req.optionId).slice(0, 48);
                            logAction({
                                ts: req.ts,
                                id: null,
                                type: 'coding_prepare',
                                op: req.optionId,
                                result: req.status,
                                durationMs: 0
                            });
                            requestRender();
                        }
                    }, {
                        txt: txt,
                        rr: rr,
                        btn: navBtn,
                        drawPill: drawPill,
                        pillWidth: pill.width,
                        barColors: M_BAR_COLORS,
                        cardBg: hasBg ? ST.settingsGlass : SOFT_THEME.cardBg,
                        cardEdge: SOFT_THEME.cardEdge,
                        divCol: divCol
                    });
                    state.codingMaxScrollY = codRes.maxScrollY;
                    state.codingScrollY = codRes.scrollY;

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

                    const spoolInfo = spool.status();
                    const rh = state.rootHelperStatus || { state: 'unknown', label: 'on-demand' };
                    const rhDot = rh.state === 'ok' ? UI_THEME.liveDot : (rh.state === 'error' ? UI_THEME.errDot : '#8e96a6');
                    const connRows = [
                        ['Relay status', state.connected ? 'Live' : (state.disabled ? 'Disabled' : (state.pairNeeded ? 'Pair needed' : 'Offline')), pill.dot],
                        ['Pairing', state.token ? 'Paired (scoped token)' : (state.pairCode ? 'Code set, ready' : 'Code needed'), state.token ? UI_THEME.liveDot : UI_THEME.pairDot],
                        ['Spool', spoolInfo.mode + ': ' + spoolInfo.count + '/' + spoolInfo.maxReports + (spoolInfo.dropped ? ' (drop ' + spoolInfo.dropped + ')' : ''), spoolInfo.count > 0 ? '#ffd60a' : UI_THEME.liveDot],
                        ['Alerts', state.alertsEnabled ? 'Enabled (5m cooldown)' : 'Muted', state.alertsEnabled ? UI_THEME.liveDot : '#8e96a6'],
                        ['Root helper', rh.label || 'on-demand', rhDot],
                        ['Version', 'X7 AI ' + APP_VERSION + (state.lowPower ? ' (LP ON)' : ' (LP OFF)'), '#e6edf3']
                    ];
                    const btnH = 36;
                    const btnY = L.cardY + L.cardH - 12 - btnH;
                    const pfH = 52;
                    const pfY = btnY - 10 - pfH;
                    const totalRows = connRows.length + 1; // +1 for tappable LAN IP row
                    let cy = L.cardY + 42;
                    const sRowH = Math.max(24, Math.min(38, Math.floor((pfY - 10 - cy) / totalRows)));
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
                    const btnW = 146;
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

                    const clearX = rx + btnW + 10;
                    const clearW = 108;
                    rr(clearX, btnY, clearW, btnH, 18, '#1b2230d4');
                    cv.strokeRoundRect(clearX, btnY, clearW, btnH, 18, 1, SOFT_THEME.cardEdge);
                    txt('Clear Log', clearX + clearW / 2, btnY + 24, 14, '#d6dce8', true, 'center');
                    navBtn('setClearLog', clearX, btnY, clearW, btnH, function () {
                        state.lines = appendLines([], { id: null, role: 'sys', text: 'Feed cleared', ts: Math.floor(Date.now() / 1000) }, MAX_LINES);
                        state.scrollY = 0;
                        saveState(ctx.settings, state);
                        setNote('Feed cleared.');
                        requestRender();
                    }, 18);

                    const alX = clearX + clearW + 10;
                    const alW = 128;
                    rr(alX, btnY, alW, btnH, 18, state.alertsEnabled ? '#133923' : '#2c2222');
                    cv.strokeRoundRect(alX, btnY, alW, btnH, 18, 1, state.alertsEnabled ? '#30d15888' : '#ff696166');
                    txt(state.alertsEnabled ? 'Alerts: ON' : 'Alerts: OFF', alX + alW / 2, btnY + 24, 13, '#ffffff', true, 'center');
                    navBtn('setToggleAlerts', alX, btnY, alW, btnH, function () {
                        state.alertsEnabled = !state.alertsEnabled;
                        saveState(ctx.settings, state);
                        setNote('Health alerts ' + (state.alertsEnabled ? 'enabled' : 'muted'));
                        requestRender();
                    }, 18);

                    const lpX = alX + alW + 10;
                    const lpW = Math.max(118, rw - (btnW + 10 + clearW + 10 + alW + 10));
                    rr(lpX, btnY, lpW, btnH, 18, state.lowPower ? '#123866' : '#3a2a12');
                    cv.strokeRoundRect(lpX, btnY, lpW, btnH, 18, 1, state.lowPower ? '#2ea8ff88' : '#ffd60a88');
                    txt(state.lowPower ? 'Low Power: ON' : 'Low Power: OFF', lpX + lpW / 2, btnY + 24, 13, '#ffffff', true, 'center');
                    navBtn('setToggleLowPower', lpX, btnY, lpW, btnH, function () {
                        state.lowPower = !state.lowPower;
                        state.pollFailures = 0;
                        saveState(ctx.settings, state);
                        scheduleNextPoll();
                        syncStatsTimer();
                        setNote('Low Power ' + (state.lowPower ? 'ON (15s/60s poll)' : 'OFF (3s poll)'));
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
                if (state.activeView === 'messages') {
                    if (msgHandlers) msgHandlers.requestRender();
                    else ensureMessages();
                    return;
                }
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

            async function sendReportDirect(commandId, snap, summaryLines) {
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

            async function sendReport(commandId, snap, summaryLines) {
                const ok = await sendReportDirect(commandId, snap, summaryLines);
                if (ok) return true;
                if (state.token) {
                    const enq = spool.enqueue({
                        commandId: commandId,
                        snapshot: snap,
                        lines: summaryLines,
                        version: APP_VERSION
                    });
                    if (enq.ok) {
                        log.info('x7ai report spooled (' + enq.mode + '): cmd=' + commandId);
                    }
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

            function pollRenderKey() {
                return [
                    state.activeView || '',
                    state.connected ? 1 : 0,
                    state.disabled ? 1 : 0,
                    state.pairNeeded ? 1 : 0,
                    state.firstPollDone ? 1 : 0,
                    state.lastPollErrorKind || '',
                    state.lastPollOkTs || 0,
                    state.briefingTs || 0,
                    state.dashboardTs || 0,
                    state.mapImageId || '',
                    state.mapImageDest || '',
                    state.statusText || '',
                    state.lastId || 0,
                    state.lines.length,
                    state.activityText || '',
                    state.lowPower ? 1 : 0,
                    state.lastCommand || '',
                    state.lastResult || ''
                ].join('|');
            }

            async function pollOnce() {
                if (pollBusy) return;
                pollBusy = true;
                const prevKey = pollRenderKey();
                try {
                    if (!state.token) {
                        const paired = await tryPair();
                        if (!paired || !paired.ok) {
                            state.pollFailures = (state.pollFailures || 0) + 1;
                            if (shouldRenderAfterPoll(prevKey, pollRenderKey(), pageVisible)) requestRender();
                            return;
                        }
                    }
                    const order = endpointOrder(state.publicUrl, state.lanUrl || DEFAULT_LAN_URL, state.lastEndpoint);
                    let got = null;
                    let lastErr = null;
                    for (let i = 0; i < order.length; i++) {
                        try {
                            const pollSnap = buildSnapshot(state.rawSignals, Date.now(), { fieldStore: state.fieldStore, fieldTs: state.fieldTs, v12: state.v12State, lowPower: state.lowPower });
                            const pollDest = state.mapDestOverride || briefingUi.predictDestination({ nowMs: Date.now(), snap: pollSnap, briefing: state.briefing || null, calendar: briefingUi.calendarInfo(state.briefing || null, Date.now()) }).key;
                            const pollLoc = briefingUi.currentLocation(pollSnap);
                            const path = '/x7poll?since=' + encodeURIComponent(String(state.lastId)) +
                                '&v=' + encodeURIComponent(APP_VERSION) +
                                '&mapDest=' + encodeURIComponent(pollDest) +
                                '&mapId=' + encodeURIComponent(state.mapImageDest === pollDest ? state.mapImageId : '') +
                                (pollLoc ? '&lat=' + pollLoc.lat.toFixed(3) + '&lon=' + pollLoc.lon.toFixed(3) : '');
                            const res = await httpJson('GET', order[i].url, path, {
                                token: state.token,
                                timeoutMs: POLL_TIMEOUT_MS
                            });
                            got = res.data;
                            state.lastEndpoint = order[i].name;
                            break;
                        } catch (e) {
                            lastErr = e;
                            if (e && (e.status === 401 || e.status === 503)) break;
                        }
                    }
                    state.firstPollDone = true;
                    if (!got) {
                        state.connected = false;
                        state.pollFailures = (state.pollFailures || 0) + 1;
                        const classified = classifyPollError(lastErr);
                        state.lastPollErrorKind = classified.kind;
                        state.lastPollErrorText = classified.detail;
                        if (classified.kind === 'disabled') {
                            if (!state.disabled) sysLine('x7 relay disabled (kill switch active)');
                            state.disabled = true;
                            state.statusText = classified.statusText;
                        } else if (classified.kind === 'pair_needed') {
                            state.token = '';
                            state.pairNeeded = true;
                            state.statusText = classified.statusText;
                            sysLine('token rejected; pairing code needed');
                        } else {
                            state.statusText = classified.statusText;
                            if (classified.kind === 'oversize') {
                                log.error('x7ai poll oversize: ' + classified.detail);
                            }
                        }
                        if (shouldRenderAfterPoll(prevKey, pollRenderKey(), pageVisible)) requestRender();
                        return;
                    }

                    state.pollFailures = 0;
                    state.lastPollOkTs = Date.now();
                    state.lastPollErrorKind = '';
                    state.lastPollErrorText = '';
                    let cacheChanged = false;
                    if (got.briefing && typeof got.briefing === 'object') {
                        state.briefing = got.briefing;
                        state.briefingTs = state.lastPollOkTs;
                        cacheChanged = true;
                    }
                    if (got.dashboard && typeof got.dashboard === 'object') {
                        state.dashboard = got.dashboard;
                        state.dashboardTs = state.lastPollOkTs;
                        cacheChanged = true;
                    }
                    if (cacheChanged) saveState(ctx.settings, state);
                    const wasConnected = state.connected;
                    state.connected = true;
                    state.disabled = false;
                    state.pairNeeded = false;
                    state.statusText = 'connected';
                    if (!wasConnected) {
                        log.info('x7ai connected via ' + state.lastEndpoint);
                    }
                    // Auto-flush offline spool when relay is reachable (non-blocking)
                    if (spool.status().count > 0) {
                        spool.flush(sendReportDirect, 5).then(function (fl) {
                            if (fl && fl.flushed > 0) {
                                sysLine('spool flushed ' + fl.flushed + ' report(s), ' + fl.remaining + ' left');
                                if (pageVisible) requestRender();
                            }
                        }).catch(function () {});
                    }

                    const items = Array.isArray(got.items) ? got.items : [];
                    if (items.length) {
                        state.pollFailures = 0;
                        const prevCursor = state.lastId || 0;
                        const applied = applyQueueItems(state, items, MAX_LINES, Math.floor(Date.now() / 1000), typeof got.next === "number" && got.next < Math.max.apply(null, items.map(function (it) { return it.id || 0; })));
                        state.lines = applied.state.lines;
                        state.lastId = (typeof got.next === 'number' && got.next >= prevCursor)
                            ? got.next : applied.state.lastId;
                        if (pageVisible) requestRender();
                        if (applied.lastCommand) state.lastCommand = applied.lastCommand;
                        saveState(ctx.settings, state);
                        // Preserve expandedFeedKey and user scroll position on Feed; computeFeedScroll auto-scrolls only if at bottom.
                        const sayList = Array.isArray(applied.says) ? applied.says : [];
                        for (let syi = 0; syi < sayList.length; syi++) {
                            const sy = sayList[syi];
                            logAction({
                                ts: Date.now(),
                                id: sy.id,
                                type: 'say',
                                op: sy.role,
                                result: 'appended ' + sy.textLen + 'c',
                                durationMs: 0
                            });
                        }
                        for (let pi = 0; pi < applied.probes.length; pi++) {
                            const pr = applied.probes[pi];
                            const prStart = Date.now();
                            state.activityText = 'running probe #' + pr.id;
                            activateSignalsWindow(state.signalActivity, 'probe', SIGNALS_ACTIVE_MAX_MS, prStart);
                            if (pageVisible) requestRender();
                            await new Promise(function (resolve) {
                                const t = setTimeout(resolve, PROBE_SETTLE_MS);
                                if (t && typeof t.unref === 'function') t.unref();
                            });
                            if (v12Reader) {
                                try { state.v12State = await v12Reader.pollIfDue(Date.now(), true); } catch (ve) {}
                            }
                            const snap = buildSnapshot(state.rawSignals, Date.now(), {
                                fieldStore: state.fieldStore,
                                fieldTs: state.fieldTs,
                                v12: state.v12State,
                                lowPower: state.lowPower
                            });
                            const elProbe = (snap.decoded && snap.decoded.electrical) || {};
                            const probeAlerts = spoolAlerts.evaluateHealthAlerts({
                                soc12Pct: elProbe.soc12Pct,
                                v12: elProbe.v12
                            }, state.alertState, Date.now(), { enabled: state.alertsEnabled });
                            for (let pai = 0; pai < probeAlerts.fired.length; pai++) {
                                sysLine(probeAlerts.fired[pai].message);
                            }
                            const summary = formatSnapshotSummary(snap);
                            sysLine(summary);
                            const ok = await sendReport(pr.id, snap);
                            state.lastResult = ok
                                ? ('probe #' + pr.id + ' ok (' + snap.present.length + '/' + SNAPSHOT_KEYS.length + ')')
                                : ('probe #' + pr.id + ' upload failed');
                            logAction({
                                ts: prStart,
                                id: pr.id,
                                type: 'probe',
                                op: null,
                                result: state.lastResult,
                                durationMs: Date.now() - prStart
                            });
                            state.activityText = 'idle';
                            if (!ok) sysLine('probe #' + pr.id + ' report upload failed');
                        }
                        for (let si = 0; si < applied.scans.length; si++) {
                            const sc = applied.scans[si];
                            const scStart = Date.now();
                            if (scanBusy) {
                                sysLine('scan #' + sc.id + ' skipped (scan already running)');
                                state.lastResult = 'scan #' + sc.id + ' skipped (busy)';
                                logAction({ ts: scStart, id: sc.id, type: 'scan', op: sc.profile, result: 'skipped (busy)', durationMs: 0 });
                                continue;
                            }
                            scanBusy = true;
                            try {
                                activateSignalsWindow(state.signalActivity, 'scan', SIGNALS_ACTIVE_MAX_MS, scStart);
                                state.activityText = 'running scan #' + sc.id + ' (' + sc.profile + ')';
                                state.lastCommand = 'scan #' + sc.id + ' (' + sc.profile + ')';
                                if (pageVisible) requestRender();
                                const scanReport = await runSystemScan({
                                    profile: sc.profile,
                                    rawSignals: state.rawSignals,
                                    appCwd: __dirname,
                                    nowMs: Date.now()
                                });
                                const summary = formatScanSummary(scanReport);
                                state.lastScanSummary = summary;
                                const lines = formatScanLines(scanReport);
                                state.cachedLease = scanReport.network && scanReport.network.lease ? scanReport.network.lease : state.cachedLease;
                                state.cachedLeaseTs = Date.now();
                                sysLine(summary);
                                state.activityText = 'uploading scan #' + sc.id;
                                if (pageVisible) requestRender();
                                const ok = await sendReport(sc.id, scanReport, lines);
                                const kb = typeof scanReport.approxBytes === 'number' ? Math.max(1, Math.round(scanReport.approxBytes / 1024)) : 0;
                                state.lastResult = ok
                                    ? ('scan #' + sc.id + ' ok' + (kb ? ' ' + kb + 'KB' : ''))
                                    : ('scan #' + sc.id + ' upload failed');
                                logAction({
                                    ts: scStart,
                                    id: sc.id,
                                    type: 'scan',
                                    op: sc.profile,
                                    result: state.lastResult,
                                    durationMs: Date.now() - scStart
                                });
                                if (!ok) sysLine('scan #' + sc.id + ' report upload failed');
                            } catch (scanErr) {
                                const msg = redactSecrets(String(scanErr && scanErr.message || scanErr)).slice(0, 80);
                                state.lastResult = 'scan #' + sc.id + ' error';
                                sysLine('scan #' + sc.id + ' error: ' + msg);
                                logAction({
                                    ts: scStart,
                                    id: sc.id,
                                    type: 'scan',
                                    op: sc.profile,
                                    result: 'error: ' + msg,
                                    durationMs: Date.now() - scStart
                                });
                            } finally {
                                scanBusy = false;
                                state.activityText = 'idle';
                            }
                        }
                        const discovers = Array.isArray(applied.discovers) ? applied.discovers : [];
                        for (let di = 0; di < discovers.length; di++) {
                            const dc = discovers[di];
                            const dcStart = Date.now();
                            const opLbl = dc.op || 'invalid';
                            state.activityText = 'discover #' + dc.id + ' ' + opLbl;
                            state.lastCommand = 'discover #' + dc.id + ' ' + opLbl;
                            if (opLbl === 'signals' || opLbl === 'preset') {
                                activateSignalsWindow(state.signalActivity, 'discover_' + opLbl, SIGNALS_ACTIVE_MAX_MS, dcStart);
                            }
                            if (pageVisible) requestRender();
                            try {
                                if (opLbl === 'capture_stop' && state.captureState && state.captureState.running) {
                                    const fin = finalizeCapture('manual', dc.id);
                                    if (fin) {
                                        const okCap = await sendReport(dc.id, fin.report, [fin.summary]);
                                        state.lastResult = okCap
                                            ? ('capture stopped (' + fin.report.eventCount + ' events)')
                                            : ('discover #' + dc.id + ' upload failed');
                                        if (!okCap) sysLine('discover #' + dc.id + ' capture report upload failed');
                                    } else {
                                        state.lastResult = 'discover #' + dc.id + ' no capture';
                                    }
                                } else {
                                    const discReport = await runDiscover({
                                        op: dc.op,
                                        params: dc.params,
                                        commandId: dc.id,
                                        rawSignals: state.rawSignals,
                                        fieldStore: state.fieldStore,
                                        fieldTs: state.fieldTs,
                                        v12: state.v12State,
                                        lowPower: state.lowPower,
                                        appCwd: __dirname,
                                        actionLog: state.actionLog,
                                        lastCommand: state.lastCommand,
                                        lastResult: state.lastResult,
                                        captureCtx: captureCtx,
                                        rootDataDir: ctx.dataDir || ''
                                    });
                                    if (opLbl === 'root_probe') {
                                        state.rootHelperStatus = rootClient.summarizeRootStatus(discReport, Date.now());
                                    }
                                    const summary = formatDiscoverSummary(discReport);
                                    sysLine(summary);
                                    state.activityText = 'uploading discover #' + dc.id;
                                    if (pageVisible) requestRender();
                                    const ok = await sendReport(dc.id, discReport, [summary]);
                                    state.lastResult = ok
                                        ? summary.slice(0, 48)
                                        : ('discover #' + dc.id + ' upload failed');
                                    logAction({
                                        ts: dcStart,
                                        id: dc.id,
                                        type: 'discover',
                                        op: opLbl,
                                        result: state.lastResult,
                                        durationMs: discReport.durationMs
                                    });
                                    if (!ok) sysLine('discover #' + dc.id + ' report upload failed');
                                }
                            } catch (dcErr) {
                                const msg = redactSecrets(String(dcErr && dcErr.message || dcErr)).slice(0, 80);
                                state.lastResult = 'discover #' + dc.id + ' error';
                                sysLine('discover #' + dc.id + ' error: ' + msg);
                                logAction({
                                    ts: dcStart,
                                    id: dc.id,
                                    type: 'discover',
                                    op: opLbl,
                                    result: 'error: ' + msg,
                                    durationMs: Date.now() - dcStart
                                });
                            } finally {
                                state.activityText = 'idle';
                            }
                        }
                    } else if (!scanBusy) {
                        state.activityText = 'idle';
                    }
                    if (shouldRenderAfterPoll(prevKey, pollRenderKey(), pageVisible)) requestRender();
                } catch (e) {
                    state.connected = false;
                    state.pollFailures = (state.pollFailures || 0) + 1;
                    state.statusText = 'offline';
                    log.error('x7ai poll error: ' + String(e && e.message || e));
                    if (shouldRenderAfterPoll(prevKey, pollRenderKey(), pageVisible)) requestRender();
                } finally {
                    pollBusy = false;
                    scheduleNextPoll();
                }
            }

            function stopPolling() {
                if (pollTimer) { clearTimeout(pollTimer); pollTimer = null; }
            }
            function scheduleNextPoll() {
                stopPolling();
                const delayMs = computePollIntervalMs({
                    lowPower: state.lowPower,
                    pageVisible: pageVisible,
                    failures: state.pollFailures
                });
                state.lastPollIntervalMs = delayMs;
                pollTimer = setTimeout(safe('poll', function () {
                    pollTimer = null;
                    pollOnce();
                }), delayMs);
                if (pollTimer && typeof pollTimer.unref === 'function') pollTimer.unref();
            }
            function startPolling() {
                if (pollTimer) return;
                scheduleNextPoll();
            }
            function stopStatsTimer() {
                if (statsTimer) { clearInterval(statsTimer); statsTimer = null; }
            }
            function startStatsTimer() {
                const iv = computeStatsIntervalMs({
                    pageVisible: pageVisible,
                    activeView: state.activeView,
                    lowPower: state.lowPower
                });
                if (!iv) { stopStatsTimer(); return; }
                if (statsTimer) return;
                statsTimer = setInterval(safe('statsTick', function () {
                    if (!shouldRunStatsTick({ pageVisible: pageVisible, activeView: state.activeView, lowPower: state.lowPower })) {
                        stopStatsTimer();
                        return;
                    }
                    sampleCurrentStats(false);
                }), iv);
                if (statsTimer && typeof statsTimer.unref === 'function') statsTimer.unref();
            }
            function syncStatsTimer() {
                if (shouldRunStatsTick({ pageVisible: pageVisible, activeView: state.activeView, lowPower: state.lowPower })) {
                    startStatsTimer();
                } else {
                    stopStatsTimer();
                }
            }

            // Touch handling: Settings wheel/sliders + Terminal scroll/retry pair
            let touchStartY = null;
            let startScrollY = 0;
            let touchMoved = false;
            if (typeof ctx.onTouch === 'function') {
                ctx.onTouch(safe('onTouch', function (phase, x, y, extra) {
                    if (state.activeView === 'messages') {
                        return msgHandlers ? msgHandlers.onTouch(phase, x, y, extra) : false;
                    }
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

                    if (state.activeView === 'signals' || state.activeView === 'coding' || state.activeView === 'faults') {
                        if (x < NAV_RAIL_W) return false;
                        const maxKey = state.activeView === 'signals' ? 'signalsMaxScrollY' : (state.activeView === 'faults' ? 'faultsMaxScrollY' : 'codingMaxScrollY');
                        const curKey = state.activeView === 'signals' ? 'signalsScrollY' : (state.activeView === 'faults' ? 'faultsScrollY' : 'codingScrollY');
                        if (phase === 1) {
                            touchStartY = y;
                            startScrollY = state[curKey];
                            touchMoved = false;
                            return false;
                        }
                        if (phase === 2 && touchStartY !== null) {
                            const dy = y - touchStartY;
                            if (Math.abs(dy) > 10) {
                                touchMoved = true;
                                state[curKey] = Math.min(state[maxKey], Math.max(0, startScrollY - dy));
                                requestRender();
                                return true;
                            }
                        }
                        if (phase === 3) {
                            touchStartY = null;
                            return touchMoved;
                        }
                        return false;
                    }

                    if (state.activeView !== 'feed' || x < NAV_RAIL_W) {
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
                            state.autoScroll = next >= (state.maxScrollY - 28);
                            state.scrollbarUntil = Date.now() + 900;
                            requestRender();
                            return true;
                        }
                    }
                    if (phase === 3) {
                        const wasTap = touchStartY !== null && !touchMoved;
                        touchStartY = null;
                        if (wasTap && (state.pairNeeded || !state.connected) && !state.lines.length) {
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
                    if (state.activeView === 'messages') {
                        return msgHandlers ? msgHandlers.onScroll(dy) : false;
                    }
                    if (state.activeView === 'signals') {
                        state.signalsScrollY = Math.min(state.signalsMaxScrollY, Math.max(0, state.signalsScrollY - dy));
                        requestRender();
                        return true;
                    }
                    if (state.activeView === 'faults') {
                        state.faultsScrollY = Math.min(state.faultsMaxScrollY, Math.max(0, state.faultsScrollY - dy));
                        requestRender();
                        return true;
                    }
                    if (state.activeView === 'coding') {
                        state.codingScrollY = Math.min(state.codingMaxScrollY, Math.max(0, state.codingScrollY - dy));
                        requestRender();
                        return true;
                    }
                    if (state.activeView !== 'feed') return false;
                    const next = Math.min(state.maxScrollY, Math.max(0, state.scrollY - dy));
                    state.scrollY = next;
                    state.autoScroll = next >= (state.maxScrollY - 28);
                    state.scrollbarUntil = Date.now() + 900;
                    requestRender();
                    return true;
                }));
            }
            if (typeof ctx.onLayout === 'function') ctx.onLayout(safe('onLayout', function () {
                if (state.activeView === 'messages' && msgHandlers) msgHandlers.onLayout();
                else requestRender();
            }));
            try {
                if (ctx.controller && typeof ctx.controller.onInput === 'function') {
                    ctx.controller.onInput(safe('onController', function (v) {
                        if (state.activeView === 'messages' && msgHandlers) return msgHandlers.onController(v);
                        return false;
                    }));
                }
            } catch (e) {}
            try {
                if (ctx.onBack) ctx.onBack(safe('onBack', function () {
                    if (state.activeView === 'messages' && msgHandlers) return msgHandlers.navBack();
                    const act = backAction(state);
                    if (act === 'closeKeypad') { state.keypad = closeKeypad(state.keypad); requestRender(); return true; }
                    if (act !== 'exit') { switchView(act); return true; }
                    return false;
                }));
            } catch (e) {}
            if (ctx.ui && typeof ctx.ui.onVisible === 'function') {
                ctx.ui.onVisible(safe('onVisible', function (name, on) {
                    if (name !== 'MAIN') return;
                    pageVisible = !!on;
                    if (msgHandlers) msgHandlers.setVisible(pageVisible);
                    if (pageVisible) {
                        syncStatsTimer();
                        requestRender();
                        stopPolling();
                        pollOnce();
                        flushAnomalyPending().catch(function () {});
                        if (state.activeView === 'feed') maybeAnomalySnapshot('feed');
                    } else {
                        stopStatsTimer();
                        scheduleNextPoll();
                    }
                }));
            }
            if (ctx.ui && typeof ctx.ui.onFocus === 'function') {
                ctx.ui.onFocus(safe('onFocus', function (name, on) {
                    if (name === 'MAIN' && on && pageVisible) {
                        if (state.activeView === 'messages' && msgHandlers) msgHandlers.onFocus();
                        else requestRender();
                    }
                }));
            }

            requestRender();
            syncStatsTimer();
            pollOnce();
            setTimeout(safe('anomalyWake', function () {
                flushAnomalyPending().catch(function () {});
                maybeAnomalySnapshot('wake');
            }), 3000);
        }
    });
}

if (typeof module !== 'undefined') {
    module.exports = {
        APP_VERSION,
        MAX_LINES,
        HEAVY_COMMAND_MAX_AGE_SEC,
        LOW_POWER_DEFAULT,
        POLL_INTERVAL_NORMAL_MS,
        POLL_INTERVAL_LP_FG_MS,
        POLL_INTERVAL_LP_BG_MS,
        POLL_BACKOFF_MAX_MS,
        POLL_INTERVAL_MS,
        POLL_TIMEOUT_MS,
        PERSIST_CACHE_MAX_BYTES,
        DASH_REFRESH_MS,
        MINIMAL_SIGNAL_THROTTLE_MS,
        SIGNALS_ACTIVE_MAX_MS,
        SIGNALS_UNKNOWN_PARKED_MAX_MS,
        PROBE_SETTLE_MS,
        MINIMAL_SIGNAL_ALLOWLIST,
        createSignalActivityState,
        activateSignalsWindow,
        expireSignalsWindow,
        isVehicleParked,
        isSignalsActive,
        shouldStoreSignal,
        computePollIntervalMs,
        shouldRunStatsTick,
        computeStatsIntervalMs,
        shouldRenderAfterPoll,
        classifyPollError,
        stripMapBytes,
        serializeCapped,
        loadState,
        saveState,
        DEFAULT_LAN_URL,
        LAN_URL_CANDIDATES,
        PAIR_TIMEOUT_MS,
        NAV_RAIL_W,
        HEADER_H,
        PAIR_CODE_LEN,
        PRIMARY_NAV,
        TOOL_VIEWS,
        MORE_TOOLS,
        VIEWS,
        isToolView,
        activeRailKey,
        primaryRailItems,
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
        feedUi,
        anomalyEngine,
        dashboardUi,
        messagesApp,
        parseWifiSignal,
        sampleTopProcesses,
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
        STATS_REFRESH_MS,
        STATS_SLOW_CACHE_MS,
        STATS_DISK_CACHE_MS,
        STATS_MAX_CORES,
        STATS_MAX_THERMAL_ZONES,
        STATS_MAX_IFACES,
        barColorForPercent,
        formatBytes,
        formatBytesRate,
        formatUptime,
        parseProcStatCpu,
        cpuUsagePercent,
        parseMeminfo,
        parseNetDev,
        parseDfOutput,
        resolveDiskMount,
        readThermalTemps,
        sampleSystemStats,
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
        DISCOVER_OPS,
        ROOT_SCAN_SECTIONS,
        ROOT_DISCOVER_HELPER_OPS,
        DISCOVER_PRESETS,
        CAPTURE_PRESETS,
        DISCOVER_TIMEOUT_MS,
        DISCOVER_MAX_REPORT_BYTES,
        DISCOVER_MAX_KEYWORDS,
        DISCOVER_MAX_READ_BYTES,
        DISCOVER_MAX_SEARCH_FILE_BYTES,
        DISCOVER_MAX_SNIPPET_LEN,
        DISCOVER_LOG_ROOTS,
        DISCOVER_DENY_PREFIXES,
        DISCOVER_DENY_EXACT,
        CAPTURE_MAX_EVENTS,
        CAPTURE_MAX_BYTES,
        CAPTURE_LOG_TICK_CAP,
        CAPTURE_DEFAULT_FAULTS_KW,
        ACTION_LOG_MAX,
        isDeniedPath,
        isDeniedSegment,
        validateDiscoverPath,
        isLogTailAllowedPath,
        validateDiscoverKeyword,
        validateDiscoverParams,
        parseProcNet,
        parseProcNetUdp,
        discoverList,
        discoverRead,
        searchNameInRoots,
        searchNameInRootsAsync,
        searchContentInRoots,
        searchContentInRootsAsync,
        signalsEngine,
        udsV12,
        udsDtc,
        spoolAlerts,
        panelsUi,
        rootClient,
        buildPreparedCodingRequest,
        discoverLogTail,
        discoverProc,
        discoverProcDetail,
        discoverPorts,
        discoverServices,
        discoverPreset,
        recordAction,
        truncateDiscoverReport,
        resolveCaptureConfig,
        collectCaptureSnapshot,
        diffCaptureSnapshots,
        appendCaptureEvent,
        createCaptureState,
        followCaptureLogs,
        tickCapture,
        getCaptureStatus,
        buildCaptureReport,
        formatCaptureSummary,
        runDiscover,
        formatDiscoverSummary,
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
