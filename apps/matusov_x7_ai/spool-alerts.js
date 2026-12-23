'use strict';
/* spool-alerts.js - X7 AI 0.4.10 health alerts, offline report spool,
 * read-only coding catalog, and safety tiers.
 *
 * Strict Node 8 syntax only (no optional chaining, no object spread, no optional catch binding).
 */

var pathMod = require('path');

var ALERT_THRESHOLDS = {
    soc12LowPct: 55,
    v12LowV: 11.7,
    diskHighPct: 92,
    loadHighFactor: 1.5,
    loadHighMin: 4.0,
    thermalHighC: 85,
    cooldownMs: 300000 // 5 minutes per alert key (no spam)
};

var SPOOL_MAX_BYTES = 2 * 1024 * 1024; // 2MB total
var SPOOL_MAX_REPORTS = 50;
var SPOOL_DIR_NAME = 'x7ai-spool';

var CODING_BANNER = 'ENET laptop only, backup+approval+rollback, never car app write';
var CODING_PREPARED_STATUS = 'prepared, ENET approval required, not applied';

// Read-only predetermined catalog for BMW X7 (G07). No write buttons, no manual coding.
// Note: ~/workspace/bmw-ai/x7-coding-guidelines.md was not present on Mac; generic G07 list used.
var CODING_CATALOG = [
    { id: 'legal_disclaimer', name: 'Legal disclaimer disable (iDrive)', module: 'HU_MGU', risk: 'Low', status: 'unknown', note: 'Startup/camera disclaimer timeout' },
    { id: 'welcome_lights', name: 'Welcome light carpet / goodbye duration', module: 'BDC_BODY3', risk: 'Low', status: 'unknown', note: 'Exterior lighting behavior' },
    { id: 'mirrors_fold', name: 'Mirrors fold on lock/comfort close', module: 'BDC_BODY3', risk: 'Low', status: 'unknown', note: 'Key fob & handle lock delay' },
    { id: 'auto_start_stop_mem', name: 'Auto Start/Stop last-state memory', module: 'DME / BDC_BODY3', risk: 'Low', status: 'unknown', note: 'Remember MSA button across restarts' },
    { id: 'video_in_motion', name: 'Video in motion (speedlock)', module: 'HU_MGU', risk: 'Med', status: 'unknown', note: 'Driver distraction/region check' },
    { id: 'tailgate_close_fob', name: 'Tailgate close via key fob / footwell', module: 'HKFM2', risk: 'Low', status: 'unknown', note: 'One-press close without hold' },
    { id: 'seat_heat_mem', name: 'Seat heating & ventilation memory', module: 'BDC_BODY3 / IHKA', risk: 'Low', status: 'unknown', note: 'Remember level after sleep' },
    { id: 'ambient_colors', name: 'Ambient lighting custom color pairs', module: 'BDC_BODY3 / HU_MGU', risk: 'Med', status: 'unknown', note: 'Palette hex entries' },
    { id: 'cluster_layout', name: 'Cluster layout / Alpina or M theme', module: 'DKOMBI4', risk: 'Med', status: 'unknown', note: 'Display skin only; verify KOMBI version' },
    { id: 'anti_dazzle_hb', name: 'Anti-dazzle / variable light distribution', module: 'KAFAS4 / FLM2 / BDC', risk: 'High', status: 'unknown', note: 'Multi-ECU VO coding; hardware & law check' },
    { id: 'easy_entry_seat', name: 'Easy entry driver seat slide', module: 'SM2', risk: 'Med', status: 'unknown', note: 'Check clearance/calibration before change' },
    { id: 'chime_style', name: 'Gong / chime sound style (Rolls/BMW i)', module: 'RAM / HU_MGU', risk: 'Low', status: 'unknown', note: 'Audio chime theme' }
];

var SAFETY_TIERS = [
    { tier: 'Tier 0 (Car app)', desc: 'Read-only SOME/IP watches, /proc & /sys stats, allowlisted discovery, capture diffs.' },
    { tier: 'Tier 1 (Car app, guarded)', desc: 'Read-only UDS 0x22 F442 (12V voltage) via InternalTasu; sleep-guarded, >=30s poll.' },
    { tier: 'Tier 2 (Blocked in car app)', desc: 'No DTC clears (0x14), no writes (0x2E/0x27/0x10), no seat move methods, no arbitrary shell.' },
    { tier: 'Tier 3 (ENET laptop only)', desc: 'Coding/FA changes require laptop ENET, full backup, approval, and rollback plan.' }
];

function createAlertState() {
    return {
        lastFired: {},
        active: [],
        history: []
    };
}

function evaluateHealthAlerts(input, alertState, nowMs, opts) {
    var inp = input && typeof input === 'object' ? input : {};
    var o = opts && typeof opts === 'object' ? opts : {};
    var enabled = o.enabled !== false;
    var statsOnly = o.statsOnly === true;
    var now = (typeof nowMs === 'number' && isFinite(nowMs)) ? nowMs : Date.now();
    var th = Object.assign({}, ALERT_THRESHOLDS, o.thresholds || {});
    var st = alertState || createAlertState();
    var active = [];
    var newlyFired = [];

    if (!enabled) {
        st.active = [];
        return { active: active, fired: newlyFired };
    }

    var consider = function (key, severity, message, valueStr) {
        active.push({ key: key, severity: severity, message: message, value: valueStr, ts: now });
        var prev = st.lastFired[key] || 0;
        if (!prev || (now - prev) >= th.cooldownMs) {
            st.lastFired[key] = now;
            var evt = { key: key, severity: severity, message: message, value: valueStr, ts: now };
            newlyFired.push(evt);
            st.history.push(evt);
            if (st.history.length > 30) st.history.shift();
        }
    };

    // 12V SoC low (skipped in statsOnly low-power ticks)
    if (!statsOnly && typeof inp.soc12Pct === 'number' && isFinite(inp.soc12Pct) && inp.soc12Pct < th.soc12LowPct) {
        consider('soc12_low', 'warn', 'ALERT 12V SoC low: ' + Math.round(inp.soc12Pct) + '% (<' + th.soc12LowPct + '%)', Math.round(inp.soc12Pct) + '%');
    }
    // 12V voltage low (skipped in statsOnly low-power ticks)
    if (!statsOnly && typeof inp.v12 === 'number' && isFinite(inp.v12) && inp.v12 < th.v12LowV) {
        consider('v12_low', 'crit', 'ALERT 12V voltage low: ' + inp.v12.toFixed(2) + 'V (<' + th.v12LowV + 'V)', inp.v12.toFixed(2) + 'V');
    }
    // Disk > 92%
    if (typeof inp.diskRootPct === 'number' && isFinite(inp.diskRootPct) && inp.diskRootPct > th.diskHighPct) {
        consider('disk_root_high', 'warn', 'ALERT disk / high: ' + Math.round(inp.diskRootPct) + '% (>' + th.diskHighPct + '%)', Math.round(inp.diskRootPct) + '%');
    }
    if (typeof inp.diskVarOptPct === 'number' && isFinite(inp.diskVarOptPct) && inp.diskVarOptPct > th.diskHighPct) {
        consider('disk_varopt_high', 'warn', 'ALERT disk /var/opt high: ' + Math.round(inp.diskVarOptPct) + '% (>' + th.diskHighPct + '%)', Math.round(inp.diskVarOptPct) + '%');
    }
    // Load high
    if (typeof inp.load1 === 'number' && isFinite(inp.load1)) {
        var cores = (typeof inp.coreCount === 'number' && inp.coreCount > 0) ? inp.coreCount : 2;
        var limit = Math.max(th.loadHighMin, cores * th.loadHighFactor);
        if (inp.load1 > limit) {
            consider('load_high', 'warn', 'ALERT load high: ' + inp.load1.toFixed(2) + ' (>' + limit.toFixed(1) + ')', inp.load1.toFixed(2));
        }
    }
    // Thermal high
    if (typeof inp.thermalMaxC === 'number' && isFinite(inp.thermalMaxC) && inp.thermalMaxC >= th.thermalHighC) {
        consider('thermal_high', 'crit', 'ALERT thermal high: ' + inp.thermalMaxC.toFixed(1) + 'C (>=' + th.thermalHighC + 'C)', inp.thermalMaxC.toFixed(1) + 'C');
    }
    // WiFi lease lost (only alert if previously had lease or explicitly flagged lost)
    if (inp.wifiLeaseLost === true) {
        consider('wifi_lease_lost', 'warn', 'ALERT WiFi lease lost', 'lost');
    }

    st.active = active;
    return { active: active, fired: newlyFired };
}

function byteLen(str) {
    try { return Buffer.byteLength(String(str || ''), 'utf8'); }
    catch (e) { return String(str || '').length; }
}

function createSpool(opts) {
    var o = opts && typeof opts === 'object' ? opts : {};
    var fsApi = o.fs !== undefined ? o.fs : null;
    var dataDir = o.dataDir || '';
    var maxBytes = (typeof o.maxBytes === 'number' && o.maxBytes > 0) ? o.maxBytes : SPOOL_MAX_BYTES;
    var maxReports = (typeof o.maxReports === 'number' && o.maxReports > 0) ? o.maxReports : SPOOL_MAX_REPORTS;
    var spoolDir = (dataDir && fsApi) ? pathMod.join(dataDir, SPOOL_DIR_NAME) : '';
    var mode = 'memory';
    var note = 'dataDir unavailable (in-memory spool only)';
    var dropped = 0;
    var seq = 0;
    var memItems = []; // [{ id, ts, bytes, entry }]
    var lastFlushTs = null;
    var lastError = null;
    var flushing = false;

    if (spoolDir && fsApi && typeof fsApi.writeFileSync === 'function' && typeof fsApi.readdirSync === 'function') {
        try {
            if (typeof fsApi.existsSync === 'function' && !fsApi.existsSync(spoolDir)) {
                fsApi.mkdirSync(spoolDir);
            } else if (typeof fsApi.mkdirSync === 'function') {
                try { fsApi.mkdirSync(spoolDir); } catch (mkErr) {}
            }
            mode = 'disk';
            note = spoolDir;
        } catch (e) {
            mode = 'memory';
            note = 'dataDir unwritable (memory fallback)';
            lastError = String(e && e.message || e).slice(0, 64);
        }
    }

    function listDiskFiles() {
        if (mode !== 'disk') return [];
        try {
            var names = fsApi.readdirSync(spoolDir);
            if (!Array.isArray(names)) return [];
            var files = [];
            for (var i = 0; i < names.length; i++) {
                var n = String(names[i]);
                if (!/^\d+_\d+\.json$/.test(n)) continue;
                var full = pathMod.join(spoolDir, n);
                var sz = 0;
                try {
                    var st = fsApi.statSync(full);
                    if (st && typeof st.size === 'number') sz = st.size;
                } catch (e) {}
                files.push({ name: n, path: full, size: sz });
            }
            files.sort(function (a, b) { return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0); });
            return files;
        } catch (e) {
            return [];
        }
    }

    function enforceDiskCap() {
        var files = listDiskFiles();
        var total = 0;
        for (var i = 0; i < files.length; i++) total += files[i].size;
        while ((files.length > maxReports || total > maxBytes) && files.length > 0) {
            var oldest = files.shift();
            total -= oldest.size;
            dropped++;
            try { fsApi.unlinkSync(oldest.path); } catch (e) {}
        }
        return { count: files.length, bytes: total };
    }

    function enforceMemCap() {
        var total = 0;
        for (var i = 0; i < memItems.length; i++) total += memItems[i].bytes;
        while ((memItems.length > maxReports || total > maxBytes) && memItems.length > 0) {
            var oldest = memItems.shift();
            total -= oldest.bytes;
            dropped++;
        }
        return { count: memItems.length, bytes: total };
    }

    function enqueue(item) {
        var ts = Date.now();
        seq++;
        var payload = JSON.stringify({
            queuedAt: ts,
            commandId: item.commandId,
            snapshot: item.snapshot,
            lines: item.lines || null,
            version: item.version || '0.4.10'
        });
        var sz = byteLen(payload);
        if (sz > maxBytes) {
            dropped++;
            lastError = 'report exceeds spool maxBytes';
            return { ok: false, reason: 'too_large', dropped: dropped };
        }
        if (mode === 'disk') {
            var fname = String(ts) + '_' + ('0000' + (seq % 10000)).slice(-4) + '.json';
            var full = pathMod.join(spoolDir, fname);
            var tmp = full + '.tmp';
            try {
                fsApi.writeFileSync(tmp, payload, 'utf8');
                if (typeof fsApi.renameSync === 'function') {
                    fsApi.renameSync(tmp, full);
                } else {
                    fsApi.writeFileSync(full, payload, 'utf8');
                    try { fsApi.unlinkSync(tmp); } catch (uErr) {}
                }
                enforceDiskCap();
                return { ok: true, mode: 'disk', name: fname, bytes: sz };
            } catch (e) {
                lastError = String(e && e.message || e).slice(0, 64);
                try { fsApi.unlinkSync(tmp); } catch (uErr2) {}
                // Fall back to memory item so report isn't silently lost
                memItems.push({ name: fname, ts: ts, bytes: sz, payload: payload });
                enforceMemCap();
                return { ok: true, mode: 'memory_fallback', name: fname, bytes: sz };
            }
        }
        memItems.push({ name: String(ts) + '_' + seq, ts: ts, bytes: sz, payload: payload });
        enforceMemCap();
        return { ok: true, mode: 'memory', bytes: sz };
    }

    function status() {
        var diskFiles = mode === 'disk' ? listDiskFiles() : [];
        var diskBytes = 0;
        for (var i = 0; i < diskFiles.length; i++) diskBytes += diskFiles[i].size;
        var memBytes = 0;
        for (var j = 0; j < memItems.length; j++) memBytes += memItems[j].bytes;
        return {
            mode: mode,
            note: note,
            count: diskFiles.length + memItems.length,
            bytes: diskBytes + memBytes,
            maxBytes: maxBytes,
            maxReports: maxReports,
            dropped: dropped,
            flushing: flushing,
            lastFlushTs: lastFlushTs,
            lastError: lastError
        };
    }

    async function flush(sendFn, maxPerFlush) {
        if (flushing || typeof sendFn !== 'function') return { flushed: 0, remaining: status().count };
        flushing = true;
        var flushed = 0;
        var limit = (typeof maxPerFlush === 'number' && maxPerFlush > 0) ? maxPerFlush : 10;
        try {
            if (mode === 'disk') {
                var files = listDiskFiles();
                for (var i = 0; i < files.length && flushed < limit; i++) {
                    var f = files[i];
                    var parsed = null;
                    try {
                        parsed = JSON.parse(String(fsApi.readFileSync(f.path, 'utf8') || ''));
                    } catch (parseErr) {
                        // Corrupt file: remove it so it cannot block the queue
                        try { fsApi.unlinkSync(f.path); } catch (uErr) {}
                        dropped++;
                        continue;
                    }
                    var ok = false;
                    try {
                        ok = await sendFn(parsed.commandId, parsed.snapshot, parsed.lines);
                    } catch (sendErr) {
                        ok = false;
                    }
                    if (!ok) {
                        lastError = 'flush stopped (relay unreachable)';
                        break;
                    }
                    try { fsApi.unlinkSync(f.path); } catch (rmErr) {}
                    flushed++;
                }
            }
            while (memItems.length > 0 && flushed < limit) {
                var head = memItems[0];
                var mParsed = null;
                try { mParsed = JSON.parse(head.payload); } catch (pe) {
                    memItems.shift();
                    dropped++;
                    continue;
                }
                var mOk = false;
                try { mOk = await sendFn(mParsed.commandId, mParsed.snapshot, mParsed.lines); }
                catch (se) { mOk = false; }
                if (!mOk) {
                    lastError = 'flush stopped (relay unreachable)';
                    break;
                }
                memItems.shift();
                flushed++;
            }
            if (flushed > 0) {
                lastFlushTs = Date.now();
                lastError = null;
            }
            return { flushed: flushed, remaining: status().count };
        } finally {
            flushing = false;
        }
    }

    return {
        enqueue: enqueue,
        flush: flush,
        status: status
    };
}

module.exports = {
    ALERT_THRESHOLDS,
    SPOOL_MAX_BYTES,
    SPOOL_MAX_REPORTS,
    SPOOL_DIR_NAME,
    CODING_BANNER,
    CODING_PREPARED_STATUS,
    CODING_CATALOG,
    SAFETY_TIERS,
    createAlertState,
    evaluateHealthAlerts,
    createSpool
};
