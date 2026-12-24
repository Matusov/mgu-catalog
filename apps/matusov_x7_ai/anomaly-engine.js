'use strict';
/* Silent anomaly watch: snapshot-only, baseline-relative. No polling here. */
var RULES = {
    soc: { minSamples: 8, drop: 12, floor: 55 },
    tpms: { minSamples: 8, drop: 4, spread: 5 },
    coolant: { minSamples: 10, warmMax: 112 },
    oil: { minSamples: 10, warmMax: 125 },
    ram: { minSamples: 12, rise: 15, ceiling: 88 },
    load: { minSamples: 12, rise: 3.0, ceiling: 9 },
    diskFree: { minSamples: 4, floorMB: 60 },
    range: { minSamples: 8, dropPct: 35 }
};
var MIN_INTERVAL_MS = 30 * 60 * 1000;
var MAX_PER_DAY = 6;
function num(v) { return (typeof v === 'number' && isFinite(v)) ? v : null; }
function median(a) {
    var s = a.filter(function (x) { return num(x) !== null; }).sort(function (x, y) { return x - y; });
    if (!s.length) return null;
    var m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function baseline(hist, key) {
    var v = [];
    (hist || []).forEach(function (h) { if (h && num(h[key]) !== null) v.push(h[key]); });
    return { n: v.length, med: median(v) };
}
function evaluate(hist, snap) {
    var out = [], s = snap || {}, h = hist || [];
    var soc = baseline(h, 'soc');
    if (num(s.soc) !== null && soc.n >= RULES.soc.minSamples && (s.soc <= RULES.soc.floor || s.soc <= soc.med - RULES.soc.drop)) {
        out.push({ key: 'soc', severity: s.soc <= 45 ? 'high' : 'warn', text: '12V battery at ' + Math.round(s.soc) + '%, your usual is about ' + Math.round(soc.med) + '%. Worth a charge check before it strands you.' });
    }
    if (s.tpms) {
        ['fl','fr','rl','rr'].forEach(function (t) {
            var vals = h.map(function (x) { return x && x.tpms ? x.tpms[t] : null; });
            var b = { n: vals.filter(function (x) { return num(x) !== null; }).length, med: median(vals) };
            var cur = s.tpms[t];
            if (num(cur) !== null && b.n >= RULES.tpms.minSamples && cur <= b.med - RULES.tpms.drop) {
                out.push({ key: 'tpms_' + t, severity: 'warn', text: t.toUpperCase() + ' tire at ' + cur + ' psi, usually about ' + Math.round(b.med) + '. Slow leak or cold snap, check it.' });
            }
        });
        var all = ['fl','fr','rl','rr'].map(function (t) { return s.tpms[t]; }).filter(function (x) { return num(x) !== null; });
        var tpmsN = h.filter(function (x) { return x && x.tpms && num(x.tpms.fl) !== null; }).length;
        if (all.length === 4 && tpmsN >= RULES.tpms.minSamples && Math.max.apply(null, all) - Math.min.apply(null, all) >= RULES.tpms.spread) {
            out.push({ key: 'tpms_spread', severity: 'warn', text: 'Tire pressures uneven: ' + all.join('/') + ' psi.' });
        }
    }
    if (num(s.coolant) !== null && s.coolant > 70 && s.coolant > RULES.coolant.warmMax) {
        out.push({ key: 'coolant', severity: 'high', text: 'Coolant at ' + Math.round(s.coolant) + '°C, above your normal warm band.' });
    }
    if (num(s.oil) !== null && s.oil > 70 && s.oil > RULES.oil.warmMax) {
        out.push({ key: 'oil', severity: 'warn', text: 'Oil at ' + Math.round(s.oil) + '°C, hotter than usual.' });
    }
    var ram = baseline(h, 'ramPct');
    if (num(s.ramPct) !== null && ram.n >= RULES.ram.minSamples && s.ramPct >= RULES.ram.ceiling && s.ramPct >= ram.med + RULES.ram.rise) {
        out.push({ key: 'ram', severity: 'warn', text: 'Head-unit memory ' + Math.round(s.ramPct) + '%, usually about ' + Math.round(ram.med) + '%. Something is creeping.' });
    }
    var load = baseline(h, 'load1');
    if (num(s.load1) !== null && load.n >= RULES.load.minSamples && s.load1 >= RULES.load.ceiling && s.load1 >= load.med + RULES.load.rise) {
        out.push({ key: 'load', severity: 'warn', text: 'Head-unit load ' + s.load1 + ', usually about ' + Math.round(load.med * 10) / 10 + '.' });
    }
    var disk = baseline(h, 'diskFreeMB');
    if (num(s.diskFreeMB) !== null && disk.n >= RULES.diskFree.minSamples && s.diskFreeMB < RULES.diskFree.floorMB) {
        out.push({ key: 'disk', severity: 'warn', text: 'Root disk only ' + Math.round(s.diskFreeMB) + ' MB free.' });
    }
    if (s.wifi === 'off' && h.length && h[h.length - 1].wifi === 'off') {
        out.push({ key: 'wifi', severity: 'warn', text: 'Wi-Fi off two snapshots in a row. Saved-log trick may be needed.' });
    }
    var prevFaultCount = num(s.prevFaultCount);
    if (prevFaultCount === null) {
        for (var hi = h.length - 1; hi >= 0; hi--) {
            if (h[hi] && num(h[hi].faultCount) !== null) { prevFaultCount = h[hi].faultCount; break; }
        }
    }
    if (num(s.faultCount) !== null && prevFaultCount !== null && s.faultCount > prevFaultCount) {
        out.push({ key: 'faults', severity: 'warn', text: 'Fault count rose ' + prevFaultCount + ' to ' + s.faultCount + '.' });
    }
    return out;
}
function shouldAlert(alert, lastAlerts, now) {
    var last = lastAlerts && lastAlerts[alert.key];
    if (!last) return true;
    if (alert.severity === 'high' && last.severity !== 'high') return true;
    return now - last.at > 24 * 3600 * 1000;
}
function dayKey(nowMs) {
    var d = new Date(nowMs);
    function p(x) { return (x < 10 ? '0' : '') + x; }
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
function gateDecision(gate, nowMs) {
    var g = gate && typeof gate === 'object' ? gate : {};
    var day = dayKey(nowMs);
    var count = g.day === day ? (Number(g.count) || 0) : 0;
    if (count >= MAX_PER_DAY) return { ok: false, reason: 'daily_cap', gate: { lastAt: Number(g.lastAt) || 0, day: day, count: count } };
    if (g.lastAt && nowMs - g.lastAt < MIN_INTERVAL_MS) return { ok: false, reason: 'too_soon', gate: { lastAt: g.lastAt, day: day, count: count } };
    return { ok: true, reason: 'ok', gate: { lastAt: nowMs, day: day, count: count + 1 } };
}
function parseAvailMB(v) {
    if (num(v) !== null) return v;
    var m = /^([0-9]+(?:\.[0-9]+)?)\s*([KMGTP]?)(?:B|iB)?$/i.exec(String(v || '').trim());
    if (!m) return null;
    var n = Number(m[1]), u = m[2].toUpperCase();
    var mult = u === 'K' ? 1 / 1024 : u === 'M' ? 1 : u === 'G' ? 1024 : u === 'T' ? 1024 * 1024 : u === 'P' ? 1024 * 1024 * 1024 : 1 / (1024 * 1024);
    return Math.round(n * mult * 10) / 10;
}
/* Every scalar field buildSnapshot emits; missing[] must cover all of
   these (plus tpms_<corner>) so missing really means missing. */
var EMITTED_FIELDS = ['version', 'soc', 'v12', 'coolant', 'oil', 'ambient', 'cabin',
    'rangeKm', 'odoKm', 'fuelLevelRaw', 'tripDistKm', 'tripMinutes', 'avgFuelL100',
    'avgSpeedKmh', 'speedKmh', 'gear', 'ramPct', 'load1', 'diskFreeMB', 'wifi',
    'wifiDbm', 'faultCount', 'prevFaultCount', 'faultScanTs'];
function buildSnapshot(input) {
    var o = input || {}, snap = o.snapshot || {}, d = snap.decoded || {};
    var prevSnap = o.previousSnapshot || o.prevSnapshot || null;
    var prevFaultCount = num(o.prevFaultCount);
    if (prevFaultCount === null && prevSnap) prevFaultCount = num(prevSnap.faultCount);
    var el = d.electrical || {}, temps = d.temps || {}, fuel = d.fuelTrip || {}, tp = d.tpms || {};
    var stats = o.stats || {}, mem = stats.memory || {}, cpu = stats.cpu || {}, net = stats.network || {};
    var diskRoot = o.diskRoot || (stats.disk && stats.disk.root) || null;
    function psi(c) { return tp[c] ? num(tp[c].pressurePsi) : null; }
    var out = {
        ts: Math.floor((o.nowMs || Date.now()) / 1000),
        reason: ['wake','park','feed'].indexOf(o.reason) >= 0 ? o.reason : 'feed',
        version: String(o.version || ''),
        soc: num(el.soc12Pct), v12: num(el.v12),
        tpms: { fl: psi('FL'), fr: psi('FR'), rl: psi('RL'), rr: psi('RR') },
        coolant: num(temps.coolantC), oil: num(temps.oilC), ambient: num(temps.ambientC), cabin: num(temps.cabinC),
        rangeKm: num(fuel.rangeKm), odoKm: num(fuel.odoKm),
        fuelLevelRaw: num(fuel.fuelLevelRaw), tripDistKm: num(fuel.tripDistKm),
        tripMinutes: num(fuel.tripMinutes), avgFuelL100: num(fuel.avgFuelL100),
        avgSpeedKmh: num(fuel.avgSpeedKmh),
        speedKmh: num(snap.speedKmh), gear: typeof snap.gear === 'string' ? snap.gear : null,
        ramPct: num(mem.usedPct), load1: cpu.loadAvg ? num(cpu.loadAvg[0]) : null,
        diskFreeMB: diskRoot ? parseAvailMB(diskRoot.avail) : null,
        wifi: net.wlan0Ip ? 'on' : (net.available ? 'off' : null),
        wifiDbm: num(net.wifiSignalDbm),
        faultCount: num(o.faultCount),
        prevFaultCount: prevFaultCount,
        faultScanTs: num(o.faultScanTs)
    };
    out.missing = [];
    EMITTED_FIELDS.forEach(function (k) {
        if (out[k] === null || out[k] === undefined || out[k] === '') out.missing.push(k);
    });
    ['fl','fr','rl','rr'].forEach(function (k) { if (out.tpms[k] === null) out.missing.push('tpms_' + k); });
    return out;
}
module.exports = { RULES: RULES, MIN_INTERVAL_MS: MIN_INTERVAL_MS, MAX_PER_DAY: MAX_PER_DAY, EMITTED_FIELDS: EMITTED_FIELDS, median: median, evaluate: evaluate, shouldAlert: shouldAlert, gateDecision: gateDecision, parseAvailMB: parseAvailMB, buildSnapshot: buildSnapshot };
