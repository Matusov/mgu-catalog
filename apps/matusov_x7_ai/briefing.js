'use strict';
/* X7 AI welcome briefing: pure helpers, Node 8 compatible. No fake data:
   missing car fields are named, home lines come only from relay payload. */
function num(v) { var n = Number(v); return (v === null || v === undefined || v === '' || !isFinite(n)) ? null : n; }
function clean(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
function easternHour(ms) {
    var y = new Date(ms).getUTCFullYear();
    function nthSundayUtc(month, n, hour) {
        var first = Date.UTC(y, month, 1, hour);
        var dow = new Date(first).getUTCDay();
        return Date.UTC(y, month, 1 + ((7 - dow) % 7) + (n - 1) * 7, hour);
    }
    var off = (ms >= nthSundayUtc(2, 2, 7) && ms < nthSundayUtc(10, 1, 6)) ? -4 : -5;
    return new Date(ms + off * 3600000).getUTCHours();
}
function greeting(ms) {
    var h = easternHour(ms || Date.now());
    if (h < 5) return 'Up late, Alex';
    if (h < 12) return 'Good morning, Alex';
    if (h < 17) return 'Good afternoon, Alex';
    return 'Good evening, Alex';
}
/* Leaving/arriving is inferred only from gear+speed; GPS home distance is
   not in the app snapshot, so location wording stays honest. */
function movement(snap) {
    var gear = snap && typeof snap.gear === 'string' ? snap.gear.toUpperCase() : null;
    var speed = num(snap && snap.speedKmh);
    if (speed !== null && speed > 3) return { key: 'driving', text: 'On the move' };
    if (gear === 'D' || gear === 'R') return { key: 'leaving', text: 'Heading out' };
    if (gear === 'P') return { key: 'parked', text: 'Parked' };
    return { key: 'unknown', text: 'Car awake' };
}
function carLine(input) {
    var o = input || {}, snap = o.snap || {}, d = snap.decoded || {};
    var temps = d.temps || {}, fuel = d.fuelTrip || {}, el = d.electrical || {};
    var stats = o.stats || {}, cpu = stats.cpu || {}, mem = stats.memory || {}, net = stats.network || {};
    var parts = [], missing = [];
    var load1 = cpu.loadAvg ? num(cpu.loadAvg[0]) : null;
    var cpuPct = num(cpu.overallPct), ramPct = num(mem.usedPct);
    if (cpuPct !== null) parts.push('CPU ' + Math.round(cpuPct) + '%');
    if (load1 !== null) parts.push('load ' + load1.toFixed(2));
    if (ramPct !== null) parts.push('RAM ' + Math.round(ramPct) + '%');
    if (net.wlan0Ip) parts.push('Wi-Fi on' + (num(net.wifiSignalDbm) !== null ? ' ' + Math.round(net.wifiSignalDbm) + ' dBm' : ''));
    else if (net.available) parts.push('Wi-Fi off');
    var gear = typeof snap.gear === 'string' ? snap.gear : null;
    var speed = num(snap.speedKmh);
    if (gear) parts.push('gear ' + gear + (speed !== null && speed > 0 ? ' ' + Math.round(speed * 0.621) + ' mph' : ''));
    var rangeKm = num(fuel.rangeKm), odoKm = num(fuel.odoKm);
    if (rangeKm !== null) parts.push('range ' + Math.round(rangeKm * 0.621) + ' mi');
    else missing.push('range');
    if (odoKm !== null) parts.push(Math.round(odoKm * 0.621).toLocaleString('en-US') + ' mi');
    else missing.push('odometer');
    var coolant = num(temps.coolantC), oil = num(temps.oilC), ambient = num(temps.ambientC);
    if (coolant !== null) parts.push('coolant ' + Math.round(coolant * 9 / 5 + 32) + '°F');
    if (oil !== null) parts.push('oil ' + Math.round(oil * 9 / 5 + 32) + '°F');
    if (ambient !== null) parts.push('outside ' + Math.round(ambient * 9 / 5 + 32) + '°F');
    if (coolant === null && oil === null) missing.push('temps');
    var soc = num(el.soc12Pct);
    if (soc !== null) parts.push('12V ' + Math.round(soc) + '%');
    var faultCount = num(o.faultCount), faultFresh = !!o.faultFresh;
    if (faultFresh && faultCount !== null) parts.push(faultCount === 0 ? 'no faults on last scan' : faultCount + ' fault' + (faultCount === 1 ? '' : 's') + ' on last scan');
    else missing.push('fresh fault scan');
    return { text: parts.length ? parts.join(' · ') : 'Car stats warming up', missing: missing };
}
function homeLines(briefing, nowMs) {
    var b = briefing || {};
    var lines = Array.isArray(b.lines) ? b.lines.map(clean).filter(Boolean).slice(0, 4) : [];
    var ts = num(b.ts);
    var stale = !ts || ((nowMs || Date.now()) / 1000 - ts > 36 * 3600);
    if (!lines.length) return { lines: ['Home summary not set up yet on the relay'], stale: true };
    if (stale) lines.push('Home summary may be stale');
    return { lines: lines.slice(0, 5), stale: stale };
}
function build(input) {
    var o = input || {}, nowMs = o.nowMs || Date.now();
    var move = movement(o.snap);
    var car = carLine(o);
    var home = homeLines(o.briefing, nowMs);
    return {
        title: greeting(nowMs) + ' — ' + move.text,
        movement: move.key,
        car: car.text,
        missing: car.missing,
        home: home.lines,
        homeStale: home.stale
    };
}
module.exports = { greeting: greeting, movement: movement, carLine: carLine, homeLines: homeLines, build: build };
