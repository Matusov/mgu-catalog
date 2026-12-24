'use strict';
/* X7 AI welcome briefing v2 (Alex Dec 24): smart time-based, graphical,
   NO computer stats (CPU/load/RAM stay in Dash/Stats). Pure helpers,
   Node 8 compatible. No fake data: destination is labeled likely/if,
   route time is OSRM typical route time, not live traffic. */
function num(v) { var n = Number(v); return (v === null || v === undefined || v === '' || !isFinite(n)) ? null : n; }
function clean(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
function easternParts(ms) {
    var y = new Date(ms).getUTCFullYear();
    function nthSundayUtc(month, n, hour) {
        var first = Date.UTC(y, month, 1, hour);
        var dow = new Date(first).getUTCDay();
        return Date.UTC(y, month, 1 + ((7 - dow) % 7) + (n - 1) * 7, hour);
    }
    var off = (ms >= nthSundayUtc(2, 2, 7) && ms < nthSundayUtc(10, 1, 6)) ? -4 : -5;
    var d = new Date(ms + off * 3600000);
    return { hour: d.getUTCHours(), minute: d.getUTCMinutes(), dow: d.getUTCDay() };
}
function easternHour(ms) { return easternParts(ms).hour; }
function greeting(ms) {
    var h = easternHour(ms || Date.now());
    if (h < 5) return 'Up late, Alex';
    if (h < 12) return 'Good morning, Alex';
    if (h < 17) return 'Good afternoon, Alex';
    return 'Good evening, Alex';
}
function time12(ms) {
    var p = easternParts(ms || Date.now());
    var h = p.hour % 12; if (h === 0) h = 12;
    return h + ':' + (p.minute < 10 ? '0' : '') + p.minute + ' ' + (p.hour < 12 ? 'AM' : 'PM');
}
/* Routine (Alex Dec 24): after work -> Life Time gym; weekend mornings
   once in a while -> work in Plymouth Meeting. Always likely/if. */
function destination(ms) {
    var p = easternParts(ms || Date.now());
    var weekend = p.dow === 0 || p.dow === 6;
    if (weekend && p.hour >= 5 && p.hour < 12) {
        return { key: 'plymouth', name: 'Plymouth Meeting', kind: 'work',
            headline: 'If heading to work: Plymouth Meeting',
            sub: 'Weekend morning, once in a while' };
    }
    if (!weekend && p.hour >= 15 && p.hour < 21) {
        return { key: 'gym', name: 'Life Time gym', kind: 'gym',
            headline: 'Likely next: Life Time gym',
            sub: 'After work routine' };
    }
    if (!weekend && p.hour >= 5 && p.hour < 11) {
        return { key: 'plymouth', name: 'Plymouth Meeting', kind: 'work',
            headline: 'Likely next: Plymouth Meeting',
            sub: 'Weekday morning, if heading to work' };
    }
    if (weekend) {
        return { key: 'gym', name: 'Life Time gym', kind: 'gym',
            headline: 'Maybe: Life Time gym',
            sub: 'Weekend, no set routine' };
    }
    return { key: 'home', name: 'Home', kind: 'home',
        headline: 'Heading home?', sub: 'Evening wind-down' };
}
function movement(snap) {
    var gear = snap && typeof snap.gear === 'string' ? snap.gear.toUpperCase() : null;
    var speed = num(snap && snap.speedKmh);
    if (speed !== null && speed > 3) return { key: 'driving', text: 'On the move' };
    if (gear === 'D' || gear === 'R') return { key: 'leaving', text: 'Heading out' };
    if (gear === 'P') return { key: 'parked', text: 'Parked' };
    return { key: 'unknown', text: 'Car awake' };
}
/* Car essentials only. Deliberately no CPU/load/RAM/head-unit. */
function carEssentials(input) {
    var o = input || {}, snap = o.snap || {}, d = snap.decoded || {};
    var temps = d.temps || {}, fuel = d.fuelTrip || {}, el = d.electrical || {};
    var chips = [], missing = [];
    var rangeKm = num(fuel.rangeKm);
    if (rangeKm !== null) chips.push({ label: 'Range', value: Math.round(rangeKm * 0.621) + ' mi' });
    else missing.push('range');
    var ambient = num(temps.ambientC);
    if (ambient !== null) chips.push({ label: 'Outside', value: Math.round(ambient * 9 / 5 + 32) + '°F' });
    var soc = num(el.soc12Pct);
    if (soc !== null) chips.push({ label: '12V', value: Math.round(soc) + '%' });
    var faultCount = num(o.faultCount), faultFresh = !!o.faultFresh;
    if (faultFresh && faultCount !== null) chips.push({ label: 'Faults', value: faultCount === 0 ? 'None' : String(faultCount) });
    else missing.push('fresh fault scan');
    var gear = typeof snap.gear === 'string' ? snap.gear : null;
    var speed = num(snap.speedKmh);
    if (gear) chips.push({ label: 'Gear', value: gear + (speed !== null && speed > 0 ? ' ' + Math.round(speed * 0.621) + ' mph' : '') });
    return { chips: chips, missing: missing,
        text: chips.map(function (c) { return c.label + ' ' + c.value; }).join(' · ') || 'Car warming up' };
}
function carLine(input) { return carEssentials(input); }
function weatherInfo(briefing) {
    var w = (briefing && briefing.weather) || {};
    var temp = num(w.tempF), code = num(w.code);
    var icon = 'cloud', label = clean(w.label) || 'Weather';
    if (code !== null) {
        if (code === 0 || code === 1) { icon = 'sun'; label = label === 'Weather' ? 'Clear' : label; }
        else if (code === 2) icon = 'partly';
        else if (code >= 71 && code <= 77 || code === 85 || code === 86) icon = 'snow';
        else if (code >= 95) icon = 'storm';
        else if (code >= 51) icon = 'rain';
        else if (code === 45 || code === 48) icon = 'fog';
    }
    if (num(w.precip) !== null && num(w.precip) > 0 && icon !== 'snow' && icon !== 'storm') icon = 'rain';
    return { tempF: temp === null ? null : Math.round(temp), icon: icon, label: label,
        precip: num(w.precip), windMph: num(w.windMph) === null ? null : Math.round(num(w.windMph)),
        feelsF: num(w.feelsF) === null ? null : Math.round(num(w.feelsF)) };
}
function routeInfo(briefing, destKey) {
    var routes = (briefing && briefing.routes) || {};
    var r = routes[destKey] || null;
    if (!r || num(r.minutes) === null) return null;
    return { minutes: Math.round(num(r.minutes)),
        miles: num(r.miles) === null ? null : Math.round(num(r.miles) * 10) / 10,
        label: clean(r.label) || 'Typical route time, not live traffic' };
}
function homeLines(briefing, nowMs) {
    var b = briefing || {};
    var lines = Array.isArray(b.lines) ? b.lines.map(clean).filter(Boolean).slice(0, 4) : [];
    // Weather line is now graphical; drop relay's plain Evesham temp line.
    lines = lines.filter(function (l) { return !/^Evesham -?\d+F/.test(l); });
    var ts = num(b.ts);
    var stale = !ts || ((nowMs || Date.now()) / 1000 - ts > 36 * 3600);
    if (!lines.length) return { lines: [], stale: stale };
    if (stale) lines.push('Home summary may be stale');
    return { lines: lines.slice(0, 4), stale: stale };
}
function build(input) {
    var o = input || {}, nowMs = o.nowMs || Date.now();
    var move = movement(o.snap);
    var car = carEssentials(o);
    var home = homeLines(o.briefing, nowMs);
    var dest = destination(nowMs);
    return {
        title: greeting(nowMs) + ' — ' + move.text,
        greeting: greeting(nowMs),
        movement: move.key,
        movementText: move.text,
        time: time12(nowMs),
        destination: dest,
        weather: weatherInfo(o.briefing),
        route: routeInfo(o.briefing, dest.key),
        chips: car.chips,
        car: car.text,
        missing: car.missing,
        home: home.lines,
        homeStale: home.stale
    };
}
module.exports = { greeting: greeting, movement: movement, carLine: carLine,
    carEssentials: carEssentials, destination: destination, weatherInfo: weatherInfo,
    routeInfo: routeInfo, time12: time12, homeLines: homeLines, build: build };
