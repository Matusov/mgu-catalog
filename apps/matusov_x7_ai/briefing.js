'use strict';
/* X7 AI welcome briefing v3 richer valuable info (Alex Dec 24): smart time-based, graphical,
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
    return { hour: d.getUTCHours(), minute: d.getUTCMinutes(), dow: d.getUTCDay(), year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate() };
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
    var hourly = Array.isArray(w.hourly) ? w.hourly.slice(0, 6).map(function (h) {
        h = h || {};
        return { time: clean(h.time), tempF: num(h.tempF) === null ? null : Math.round(num(h.tempF)),
            rainPct: num(h.rainPct) === null ? null : Math.round(num(h.rainPct)),
            precip: num(h.precip), code: num(h.code) };
    }) : [];
    return { tempF: temp === null ? null : Math.round(temp), icon: icon, label: label,
        precip: num(w.precip), windMph: num(w.windMph) === null ? null : Math.round(num(w.windMph)),
        feelsF: num(w.feelsF) === null ? null : Math.round(num(w.feelsF)),
        hourly: hourly, sunrise: clean(w.sunrise), sunset: clean(w.sunset),
        alert: clean(w.alert) };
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

function fieldText(v) {
    if (!v) return '';
    if (typeof v === 'string') return clean(v);
    if (Array.isArray(v)) return v.map(fieldText).filter(Boolean).join(' · ');
    return clean(v.text || v.title || v.summary || '');
}
function fieldTs(v, fallback) {
    if (v && typeof v === 'object' && !Array.isArray(v) && num(v.ts) !== null) return num(v.ts);
    return fallback;
}
function structuredHome(briefing, nowMs) {
    var b = briefing || {}, ts = num(b.ts);
    var stale = !ts || ((nowMs || Date.now()) / 1000 - ts > 36 * 3600);
    function item(key, label) {
        var text = fieldText(b[key]);
        if (!text) return null;
        var fts = fieldTs(b[key], ts);
        var fstale = !fts || ((nowMs || Date.now()) / 1000 - fts > 36 * 3600);
        return { key: key, label: label, text: text, stale: fstale };
    }
    var items = [item('package', 'Package'), item('grades', 'Grades'),
        item('home', 'Home'), item('reminders', 'Reminder')].filter(Boolean);
    return { items: items, stale: stale };
}
function calendarInfo(briefing, nowMs) {
    var b = briefing || {}, ts = num(b.ts);
    var stale = !ts || ((nowMs || Date.now()) / 1000 - ts > 36 * 3600);
    var cal = b.calendar;
    var events = [];
    if (Array.isArray(cal)) events = cal;
    else if (cal && Array.isArray(cal.events)) events = cal.events;
    else if (cal && typeof cal === 'object' && (cal.title || cal.text)) events = [cal];
    events = events.map(function (e) {
        e = e || {};
        return { title: clean(e.title || e.text || e.summary), startTs: num(e.startTs || e.ts),
            endTs: num(e.endTs), allDay: !!e.allDay, location: clean(e.location) };
    }).filter(function (e) { return e.title; })
      .sort(function (a, b2) { return (a.startTs || 0) - (b2.startTs || 0); });
    var nowSec = (nowMs || Date.now()) / 1000;
    var next = null;
    for (var i = 0; i < events.length; i++) {
        if (!events[i].startTs || events[i].startTs >= nowSec - 3600) { next = events[i]; break; }
    }
    if (!next && events.length) next = events[events.length - 1];
    var text = '';
    if (next) {
        text = next.title;
        if (next.startTs) {
            var mins = Math.round((next.startTs - nowSec) / 60);
            text += ' · ' + time12(next.startTs * 1000);
            if (mins > 0 && mins < 48 * 60) text += ' (in ' + (mins < 60 ? mins + ' min' : Math.round(mins / 6) / 10 + 'h') + ')';
            else if (mins <= 0 && mins > -180) text += ' (now)';
        }
        if (next.location) text += ' · ' + next.location;
    }
    return { next: next, events: events.slice(0, 3), text: text, stale: stale,
        missing: !events.length };
}
function gymHours(nowMs) {
    var p = easternParts(nowMs || Date.now());
    var weekend = p.dow === 0 || p.dow === 6;
    var holiday = (p.month === 11 && (p.day === 24 || p.day === 25 || p.day === 31)) ||
        (p.month === 0 && p.day === 1);
    return { text: 'Life Time Mount Laurel ' + (weekend ? '5 AM–10 PM' : '4 AM–12 AM') +
        (holiday ? ' regular hrs, holiday check app' : ''),
        source: 'lifetime.life regular hours' };
}
function routePlan(route, snap, calendar, nowMs) {
    if (!route) return null;
    var d = (snap && snap.decoded) || {}, fuel = d.fuelTrip || {};
    var rangeMi = num(fuel.rangeKm) === null ? null : Math.round(num(fuel.rangeKm) * 0.621);
    var mpg = num(fuel.avgFuelL100) && num(fuel.avgFuelL100) > 0 ? 235.214583 / num(fuel.avgFuelL100) : null;
    var enough = null;
    if (rangeMi !== null && route.miles !== null) {
        enough = rangeMi >= route.miles * 2 + 20 ? 'Range enough round trip' :
            (rangeMi >= route.miles + 20 ? 'Range enough one way, fuel soon' : 'Fuel low for this trip');
    }
    var arriveMs = (nowMs || Date.now()) + route.minutes * 60000;
    var leaveBy = '';
    if (calendar && calendar.next && calendar.next.startTs &&
        calendar.next.startTs * 1000 > (nowMs || Date.now())) {
        var leaveMs = calendar.next.startTs * 1000 - (route.minutes + 10) * 60000;
        leaveBy = 'Leave by ' + time12(leaveMs) + ' for next event (+10 buffer)';
    } else {
        leaveBy = 'Leave now, arrive about ' + time12(arriveMs);
    }
    return { leaveBy: leaveBy, arrive: time12(arriveMs), rangeMi: rangeMi,
        enough: enough, mpg: mpg === null ? null : Math.round(mpg * 10) / 10,
        fuelGal: (mpg && route.miles !== null) ? Math.round(route.miles / mpg * 10) / 10 : null };
}
function carAlerts(input, routePlanObj) {
    var o = input || {}, snap = o.snap || {}, d = snap.decoded || {};
    var fuel = d.fuelTrip || {}, el = d.electrical || {}, tpms = d.tpms || {};
    var alerts = [];
    var rangeMi = num(fuel.rangeKm) === null ? null : Math.round(num(fuel.rangeKm) * 0.621);
    if (rangeMi !== null && rangeMi < 50) alerts.push({ level: 'bad', text: 'Fuel range low: ' + rangeMi + ' mi' });
    else if (rangeMi !== null && rangeMi < 100) alerts.push({ level: 'warn', text: 'Fuel soon: ' + rangeMi + ' mi range' });
    var pressures = ['FL', 'FR', 'RL', 'RR'].map(function (c) {
        return tpms[c] ? num(tpms[c].pressurePsi) : null;
    }).filter(function (v) { return v !== null; });
    if (pressures.length) {
        var mn = Math.min.apply(null, pressures), mx = Math.max.apply(null, pressures);
        if (mn < 30) alerts.push({ level: 'warn', text: 'TPMS low: ' + Math.round(mn) + ' psi, check tires' });
        else if (mx - mn >= 5) alerts.push({ level: 'warn', text: 'TPMS spread ' + Math.round(mx - mn) + ' psi' });
        else alerts.push({ level: 'ok', text: 'TPMS ' + pressures.map(function (v) { return Math.round(v); }).join('/') + ' psi' });
    }
    var soc = num(el.soc12Pct), v12 = num(el.v12);
    if ((soc !== null && soc <= 55) || (v12 !== null && v12 > 0 && v12 < 12)) {
        alerts.push({ level: 'warn', text: '12V low' + (soc !== null ? ': ' + Math.round(soc) + '%' : '') });
    }
    if (o.faultFresh && num(o.faultCount) !== null && num(o.faultCount) > 0) {
        alerts.push({ level: 'warn', text: num(o.faultCount) + ' fault code(s), fresh scan' });
    }
    var odoMi = num(fuel.odoKm) === null ? null : Math.round(num(fuel.odoKm) * 0.621);
    var milestone = null;
    if (odoMi !== null) milestone = (Math.floor(odoMi / 1000) + 1) * 1000 - odoMi;
    return { alerts: alerts, odoMi: odoMi, rangeMi: rangeMi,
        milestoneMi: milestone,
        milestoneText: milestone === null ? '' : milestone + ' mi to ' + ((Math.floor(odoMi / 1000) + 1) * 1000).toLocaleString('en-US') + ' mi' };
}
function tripSummary(dashboard, nowMs) {
    var samples = dashboard && Array.isArray(dashboard.samples) ? dashboard.samples : [];
    samples = samples.filter(function (x) { return x && num(x.ts) && num(x.odoKm) !== null; })
        .sort(function (a, b) { return a.ts - b.ts; });
    if (!samples.length) return { lastTrip: '', todayMi: null, yesterdayMi: null, text: 'Trips building from park/wake snapshots' };
    var trips = [], cur = null;
    samples.forEach(function (x) {
        if (!cur) { cur = { startTs: x.ts, endTs: x.ts, startOdo: x.odoKm, endOdo: x.odoKm }; return; }
        if (x.ts - cur.endTs > 6 * 3600 || x.odoKm < cur.endOdo - 1) {
            if (cur.endOdo > cur.startOdo) trips.push(cur);
            cur = { startTs: x.ts, endTs: x.ts, startOdo: x.odoKm, endOdo: x.odoKm };
        } else { cur.endTs = x.ts; cur.endOdo = Math.max(cur.endOdo, x.odoKm); }
        if (x.reason === 'park' && cur.endOdo > cur.startOdo) { trips.push(cur); cur = null; }
    });
    if (cur && cur.endOdo > cur.startOdo) trips.push(cur);
    var last = trips.length ? trips[trips.length - 1] : null;
    function dayMiles(offsetDays) {
        var target = easternParts((nowMs || Date.now()) - offsetDays * 86400000);
        var vals = samples.filter(function (x) {
            var p = easternParts(x.ts * 1000);
            return p.year === target.year && p.month === target.month && p.day === target.day;
        }).map(function (x) { return x.odoKm; });
        if (vals.length < 2) return null;
        return Math.round((Math.max.apply(null, vals) - Math.min.apply(null, vals)) * 0.621);
    }
    var todayMi = dayMiles(0), yesterdayMi = dayMiles(1);
    var lastTrip = last ? Math.round((last.endOdo - last.startOdo) * 0.621) + ' mi · ' +
        Math.max(1, Math.round((last.endTs - last.startTs) / 60)) + ' min · ended ' + time12(last.endTs * 1000) : '';
    var parts = [];
    if (lastTrip) parts.push('Last trip ' + lastTrip);
    if (todayMi !== null) parts.push('Today ' + todayMi + ' mi');
    if (yesterdayMi !== null) parts.push('Yesterday ' + yesterdayMi + ' mi');
    return { lastTrip: lastTrip, todayMi: todayMi, yesterdayMi: yesterdayMi,
        text: parts.join(' · ') || 'Trips building from park/wake snapshots' };
}
function familyInfo(nowMs) {
    var days = Math.ceil((Date.UTC(2027, 9, 9, 16, 0) - (nowMs || Date.now())) / 86400000);
    return { batMitzvahDays: days,
        text: days > 0 ? 'Maya Bat Mitzvah in ' + days + ' days · Oct 9, 2027' : '' };
}
function build(input) {
    var o = input || {}, nowMs = o.nowMs || Date.now();
    var move = movement(o.snap);
    var car = carEssentials(o);
    var home = homeLines(o.briefing, nowMs);
    var dest = destination(nowMs);
    var weather = weatherInfo(o.briefing);
    var route = routeInfo(o.briefing, dest.key);
    var calendar = calendarInfo(o.briefing, nowMs);
    var structured = structuredHome(o.briefing, nowMs);
    var plan = routePlan(route, o.snap, calendar, nowMs);
    var carInfo = carAlerts(o, plan);
    var trips = tripSummary(o.dashboard, nowMs);
    var family = familyInfo(nowMs);
    var gym = dest.key === 'gym' ? gymHours(nowMs) : null;
    var alertLine = weather.alert || fieldText(o.briefing && o.briefing.alert);
    var miniCards = [
        { key: 'next', label: 'NEXT', title: calendar.text || 'No calendar seeded yet',
          body: calendar.missing ? 'Muse updates briefing.json; stale/missing labeled' :
            (calendar.stale ? 'Calendar may be stale' : 'Today/tomorrow from briefing file'),
          level: calendar.missing || calendar.stale ? 'warn' : 'ok' },
        { key: 'weather', label: 'NEXT 6 HOURS', title: weather.hourly.length ?
            weather.hourly.map(function (h) { return h.time + ' ' + (h.tempF === null ? '--' : h.tempF + '°') +
                (h.rainPct !== null ? ' ' + h.rainPct + '%' : ''); }).join('  ') : 'Hourly weather loading',
          body: [alertLine, weather.sunrise ? 'Sunrise ' + weather.sunrise : '',
            weather.sunset ? 'Sunset ' + weather.sunset : '',
            weather.windMph !== null ? 'Wind ' + weather.windMph + ' mph' : ''].filter(Boolean).join(' · '),
          level: alertLine ? 'warn' : 'ok' },
        { key: 'route', label: 'ROUTE PLAN', title: plan ? plan.leaveBy : 'Route loading',
          body: plan ? [plan.enough, plan.fuelGal !== null ? 'Est fuel ' + plan.fuelGal + ' gal' : '',
            plan.mpg !== null ? plan.mpg + ' mpg avg' : ''].filter(Boolean).join(' · ') : 'Typical route, not live traffic',
          level: plan && /low/.test(plan.enough || '') ? 'bad' : 'ok' },
        { key: 'car', label: 'CAR CHECK', title: carInfo.alerts.length ?
            carInfo.alerts.map(function (a) { return a.text; }).join(' · ') : 'No car alerts from available signals',
          body: [carInfo.milestoneText, trips.text].filter(Boolean).join(' · '),
          level: carInfo.alerts.some(function (a) { return a.level === 'bad'; }) ? 'bad' :
            (carInfo.alerts.some(function (a) { return a.level === 'warn'; }) ? 'warn' : 'ok') },
        { key: 'home', label: 'HOME / FAMILY', title: structured.items.length ?
            structured.items.map(function (i) { return i.label + ': ' + i.text + (i.stale ? ' (stale)' : ''); }).join(' · ') :
            (home.lines.join(' · ') || 'No home summary seeded yet'),
          body: family.text, level: structured.stale ? 'warn' : 'ok' }
    ];
    if (gym) miniCards[2].body = [miniCards[2].body, gym.text].filter(Boolean).join(' · ');
    return {
        title: greeting(nowMs) + ' — ' + move.text,
        greeting: greeting(nowMs),
        movement: move.key,
        movementText: move.text,
        time: time12(nowMs),
        destination: dest,
        weather: weather,
        route: route,
        chips: car.chips,
        car: car.text,
        missing: car.missing,
        home: home.lines,
        homeStale: home.stale,
        calendar: calendar, structured: structured, routePlan: plan,
        carInfo: carInfo, trips: trips, family: family, gymHours: gym,
        alert: alertLine, miniCards: miniCards
    };
}
module.exports = { greeting: greeting, movement: movement, carLine: carLine,
    carEssentials: carEssentials, destination: destination, weatherInfo: weatherInfo,
    routeInfo: routeInfo, time12: time12, homeLines: homeLines, calendarInfo: calendarInfo,
    structuredHome: structuredHome, routePlan: routePlan, carAlerts: carAlerts,
    tripSummary: tripSummary, gymHours: gymHours, build: build };
