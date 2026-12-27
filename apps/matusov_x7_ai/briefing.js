'use strict';
/* X7 AI welcome briefing v5 Gemini-aligned dynamic cards + map + destination prediction (Alex Dec 24): smart time-based, graphical,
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
function dateLabel(ms) {
    var p = easternParts(ms || Date.now());
    if (p.month === 11 && p.day === 24) return 'Christmas Eve';
    if (p.month === 11 && p.day === 25) return 'Christmas Day';
    if (p.month === 0 && p.day === 1) return "New Year's Day";
    var dow = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][p.dow];
    var mon = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][p.month];
    return dow + ' ' + mon + ' ' + p.day;
}
/* Approved welcome briefing grid: header, main row (Likely ~2/3 + Weather ~1/3),
   bottom row (3 mini cards), footer. No Feed sliver on Home. Fills both
   1600x520 (panelH=474) and 1600x600 (panelH=554) intentionally. */
function welcomeGridLayout(left, right, panelY, panelH) {
    var padX = 20, padTop = 8, padBot = 6, gap = 14;
    var x = left + padX, w = right - left - padX * 2;
    var headerH = 74;
    var footerH = 22;
    var footerGap = 6;
    var usableH = Math.max(360, panelH - padTop - padBot);
    var remH = usableH - headerH - footerH - footerGap - gap * 2;
    var bottomH = Math.max(92, Math.min(130, Math.round(remH * 0.30)));
    var mainH = Math.max(200, remH - bottomH);
    var likelyW = Math.round((w - gap) * (1.95 / 2.95));
    var weatherW = w - gap - likelyW;
    var mainY = panelY + padTop + headerH + gap;
    var bottomY = mainY + mainH + gap;
    var miniUnit = (w - gap * 2) / 3.2;
    var miniW = Math.floor(miniUnit);
    var miniW2 = Math.floor(miniUnit * 1.1);
    return {
        x: x, w: w, gap: gap, gridH: headerH + gap + mainH + gap + bottomH + footerGap + footerH,
        header: { x: x, y: panelY + padTop, w: w, h: headerH },
        likely: { x: x, y: mainY, w: likelyW, h: mainH },
        weather: { x: x + likelyW + gap, y: mainY, w: weatherW, h: mainH },
        next: { x: x, y: bottomY, w: miniW, h: bottomH },
        car: { x: x + miniW + gap, y: bottomY, w: miniW2, h: bottomH },
        home: { x: x + miniW + miniW2 + gap * 2, y: bottomY, w: w - miniW - miniW2 - gap * 2, h: bottomH },
        footer: { x: x, y: bottomY + bottomH + footerGap, w: w, h: footerH },
        feedTop: null
    };
}
/* Car-scale Home type minimums (0.6.9 daylight rework). Single source of truth
   for main.js Home rendering and tests. Nothing below 14px except attribution
   (>=11) and version stamp (>=12). */
var HOME_TYPE = {
    greeting: { s520: 32, s600: 34 },
    movementDate: { s520: 16, s600: 17 },
    statusPill: { s520: 15, s600: 15 },
    likelyLabel: { s520: 14, s600: 14 },
    destination: { s520: 38, s600: 42 },
    routeEta: { s520: 22, s600: 24 },
    routeLeave: { s520: 17, s600: 18 },
    routeBtnTitle: { s520: 18, s600: 19 },
    routeBtnSub: { s520: 15, s600: 15 },
    mapAbsentTitle: { s520: 22, s600: 24 },
    mapAbsentSub: { s520: 16, s600: 17 },
    mapAttr: { s520: 12, s600: 12 },
    weatherLabel: { s520: 14, s600: 14 },
    weatherTemp: { s520: 56, s600: 60 },
    weatherCond: { s520: 20, s600: 22 },
    weatherSub: { s520: 16, s600: 17 },
    weatherAbsentTitle: { s520: 30, s600: 34 },
    weatherAbsentSub: { s520: 17, s600: 18 },
    hourlyTime: { s520: 15, s600: 16 },
    hourlyTemp: { s520: 19, s600: 20 },
    hourlyRain: { s520: 14, s600: 14 },
    stripLabel: { s520: 14, s600: 14 },
    chipText: { s520: 16, s600: 16 },
    chipSub: { s520: 14, s600: 14 },
    fuelRange: { s520: 22, s600: 24 },
    fuelSuffix: { s520: 16, s600: 17 },
    fuelSub: { s520: 14, s600: 15 },
    healthText: { s520: 14, s600: 14 },
    familyTitle: { s520: 18, s600: 19 },
    familySub: { s520: 15, s600: 15 },
    versionStamp: { s520: 12, s600: 12 },
    termTitle: { s520: 18, s600: 18 },
    termStatus: { s520: 15, s600: 15 },
    termCall: { s520: 14, s600: 14 },
    termBadge: { s520: 14, s600: 14 },
    termBody: { s520: 21, s600: 22 },
    termTime: { s520: 14, s600: 14 },
    termInput: { s520: 16, s600: 16 },
    railLabel: { s520: 14, s600: 14 }
};
/* Daylight car-scale Home briefing + Muse terminal layout (0.6.9).
   Removes duplicate "X7 AI" header row and separate 16px health row so briefing
   claims 70-73% of panelH at both 1600x520 (panelH=474, brief 71.5%) and
   1600x600 (panelH=554, brief 70.0%), giving map/weather and Muse terminal
   larger, daylight-readable scale while keeping rail at 126px. */
function homeTerminalLayout(left, right, panelY, panelH) {
    var tall = panelH >= 530;
    var padX = 14, padTop = tall ? 5 : 4, padBot = tall ? 4 : 4;
    var cardGap = 10;
    var hdrGap = tall ? 6 : 5;
    var stripGapTop = tall ? 7 : 6;
    var termGap = tall ? 6 : 6;
    var x = left + padX, w = right - left - padX * 2;
    var headerH = tall ? 46 : 44;
    var stripH = tall ? 82 : 80;
    var headerY = panelY + padTop;
    var mainH = tall ? 242 : 200;
    // Clamp so briefing stays strictly within 70-73% on non-standard panelH values
    var targetBriefH = Math.round(panelH * 0.712);
    var autoMainH = targetBriefH - padTop - headerH - hdrGap - stripGapTop - stripH;
    if (panelH < 460 || panelH > 580) mainH = Math.max(150, autoMainH);
    var mapW = Math.round((w - cardGap) * 0.675);
    var weatherW = w - cardGap - mapW;
    var mainY = headerY + headerH + hdrGap;
    var stripY = mainY + mainH + stripGapTop;
    var briefBottom = stripY + stripH;
    var termY = briefBottom + termGap;
    var termActualH = (panelY + panelH - padBot) - termY;
    var stripDestW = Math.round((w - cardGap * 2) * 0.39);
    var stripHomeW = weatherW;
    var stripFuelW = w - cardGap * 2 - stripDestW - stripHomeW;
    return {
        x: x, w: w, padX: padX, gap: cardGap, hdrGap: hdrGap, termGap: termGap, tall: tall,
        header: { x: x, y: headerY, w: w, h: headerH },
        map: { x: x, y: mainY, w: mapW, h: mainH },
        weather: { x: x + mapW + cardGap, y: mainY, w: weatherW, h: mainH },
        strip: { x: x, y: stripY, w: w, h: stripH },
        stripDest: { x: x, y: stripY, w: stripDestW, h: stripH },
        stripFuel: { x: x + stripDestW + cardGap, y: stripY, w: stripFuelW, h: stripH },
        stripHome: { x: x + stripDestW + stripFuelW + cardGap * 2, y: stripY, w: stripHomeW, h: stripH },
        // Health is folded into stripFuel (no separate 16px row)
        health: { x: x + stripDestW + cardGap, y: stripY + stripH - 22, w: stripFuelW, h: 18, foldedInStrip: true },
        terminal: { x: x, y: termY, w: w, h: termActualH },
        briefHeight: briefBottom - panelY,
        terminalZoneHeight: (panelY + panelH) - briefBottom,
        briefPct: Math.round(((briefBottom - panelY) / panelH) * 1000) / 10,
        terminalPct: Math.round((((panelY + panelH) - briefBottom) / panelH) * 1000) / 10,
        terminalCardPct: Math.round((termActualH / panelH) * 1000) / 10
    };
}
function formatAgeShort(ageMs) {
    if (typeof ageMs !== 'number' || !isFinite(ageMs) || ageMs < 0) return '';
    var sec = Math.floor(ageMs / 1000);
    if (sec < 60) return 'just now';
    var min = Math.floor(sec / 60);
    if (min < 60) return min + 'm ago';
    var hr = Math.floor(min / 60);
    if (hr < 48) return hr + 'h ago';
    return Math.floor(hr / 24) + 'd ago';
}
function absentDataLabel(kind, status) {
    var s = status && typeof status === 'object' ? status : {};
    var k = String(kind || 'data');
    var name = k === 'weather' ? 'Weather' : (k === 'route' ? 'Route' : (k === 'map' ? 'Map' : 'Data'));
    if (s.pairNeeded) return name + ' unavailable · pair needed';
    if (s.disabled) return name + ' unavailable · relay paused';
    if (s.errorKind === 'oversize') return name + ' unavailable · relay data too large';
    if (s.errorKind === 'timeout') return name + ' unavailable · relay timeout';
    if (s.loadingInitial) return 'Loading ' + name.toLowerCase() + '…';
    if (s.offline) return name + ' unavailable · offline' + (s.retryText ? ' · ' + s.retryText : '');
    if (s.stale) return name + ' stale';
    return name + ' unavailable';
}
function visibleRankedChips(ranked, selectedKey) {
    var arr = Array.isArray(ranked) ? ranked : [];
    var out = [], seen = {};
    for (var i = 0; i < arr.length; i++) {
        var r = arr[i];
        if (!r || !r.key || seen[r.key]) continue;
        var conf = num(r.confidence);
        if (r.key === selectedKey || (conf !== null && conf >= 10)) {
            seen[r.key] = 1;
            out.push(r);
        }
    }
    if (selectedKey && !seen[selectedKey]) {
        for (var j = 0; j < arr.length; j++) {
            if (arr[j] && arr[j].key === selectedKey) { out.unshift(arr[j]); break; }
        }
    }
    if (out.length <= 3) return out;
    var trimmed = out.slice(0, 3);
    if (selectedKey && !trimmed.some(function (x) { return x.key === selectedKey; })) {
        for (var k = 0; k < out.length; k++) {
            if (out[k].key === selectedKey) { trimmed[2] = out[k]; break; }
        }
    }
    return trimmed;
}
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
        return { key: 'work', name: 'Work', kind: 'work',
            headline: 'If heading to work: Plymouth Meeting',
            sub: 'Weekend morning, once in a while' };
    }
    if (!weekend && p.hour >= 15 && p.hour < 21) {
        return { key: 'gym', name: 'Gym', kind: 'gym',
            headline: 'Likely next: Life Time gym',
            sub: 'After work routine' };
    }
    if (!weekend && p.hour >= 5 && p.hour < 11) {
        return { key: 'work', name: 'Work', kind: 'work',
            headline: 'Likely next: Plymouth Meeting',
            sub: 'Weekday morning, if heading to work' };
    }
    if (weekend) {
        return { key: 'gym', name: 'Gym', kind: 'gym',
            headline: 'Maybe: Life Time gym',
            sub: 'Weekend, no set routine' };
    }
    return { key: 'home', name: 'Home', kind: 'home',
        headline: 'Heading home?', sub: 'Evening wind-down' };
}

/* Destination prediction engine (Alex Dec 24): anticipate where he is
   going. Scores gym/plymouth/home from routine time/day, calendar next
   event location/title, learned relay trip patterns (park endpoints by
   trip miles/time bucket, local relay only, no continuous GPS), current
   gear/speed/heading if present, and weather. Always likely/if with
   confidence + reason + alternate; never asserted as fact. */
/* Alex Dec 24: prediction candidates exactly Home, Gym, Work, Calendar. */
var DEST_META = {
    home: { key: 'home', name: 'Home', kind: 'home' },
    gym: { key: 'gym', name: 'Gym', kind: 'gym' },
    work: { key: 'work', name: 'Work', kind: 'work' },
    calendar: { key: 'calendar', name: 'Calendar', kind: 'calendar' }
};

/* Known places, approximate area points only (no exact home address).
   ZZ Dance verified Dec 24, 2026: 2091 Springdale Rd Ste 5, Cherry Hill. */
var PLACES = {
    home: { lat: 39.889, lon: -74.934, label: 'Home area, Evesham' },
    gym: { lat: 39.927732, lon: -74.964923, label: 'Life Time Mount Laurel' },
    work: { lat: 40.102, lon: -75.275, label: 'Plymouth Meeting' },
    calendar: { lat: 39.918346, lon: -74.964339, label: 'ZZ Dance, Cherry Hill' }
};
function haversineMi(a, b) {
    var R = 3958.8, dLat = (b.lat - a.lat) * Math.PI / 180, dLon = (b.lon - a.lon) * Math.PI / 180;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) *
        Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
function bearingDeg(a, b) {
    var y = Math.sin((b.lon - a.lon) * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180);
    var x = Math.cos(a.lat * Math.PI / 180) * Math.sin(b.lat * Math.PI / 180) -
        Math.sin(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) *
        Math.cos((b.lon - a.lon) * Math.PI / 180);
    return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
function currentLocation(snap) {
    var g = snap && snap.gps ? snap.gps : null;
    if (!g && snap && snap.decoded) g = snap.decoded.gps;
    if (!g || num(g.lat) === null || num(g.lon) === null) return null;
    var distances = {}, nearest = null, nearestMi = null;
    ['home', 'gym', 'work', 'calendar'].forEach(function (k) {
        distances[k] = Math.round(haversineMi(g, PLACES[k]) * 10) / 10;
        if (nearestMi === null || distances[k] < nearestMi) { nearestMi = distances[k]; nearest = k; }
    });
    var at = nearestMi !== null && nearestMi <= 0.5 ? nearest : null;
    return { lat: num(g.lat), lon: num(g.lon), headingDeg: num(g.headingDeg),
        source: clean(g.source) || 'car GPS', distancesMi: distances,
        nearest: nearest, nearestMi: nearestMi, at: at,
        label: at ? 'At ' + PLACES[at].label : 'Near ' + PLACES[nearest].label + ' (' + nearestMi + ' mi)',
        sourceLabel: 'Location: ' + (clean(g.source) || 'car GPS') };
}

function predictDestination(input) {
    var o = input || {}, nowMs = o.nowMs || Date.now();
    var p = easternParts(nowMs), weekend = p.dow === 0 || p.dow === 6;
    var scores = { home: 0, gym: 0, work: 0, calendar: 0 }, reasons = { home: [], gym: [], work: [], calendar: [] };
    function add(k, pts, why) { scores[k] += pts; if (why) reasons[k].push(why); }
    // Routine (Alex Dec 24)
    if (!weekend && p.hour >= 15 && p.hour < 21) add('gym', 55, 'after work, Life Time Mount Laurel routine');
    if (!weekend && p.hour >= 5 && p.hour < 11) add('work', 50, 'weekday morning, Plymouth Meeting work routine');
    if (weekend && p.hour >= 5 && p.hour < 12) add('work', 32, 'weekend morning, Plymouth Meeting once in a while');
    if (weekend && p.hour >= 9 && p.hour < 18) add('gym', 24, 'weekend daytime');
    if (p.hour >= 21 || p.hour < 5) add('home', 48, 'late evening');
    if (!weekend && p.hour >= 11 && p.hour < 15) { add('home', 18, 'midday'); add('gym', 12, 'midday'); }
    if (weekend && p.hour >= 18) add('home', 34, 'weekend evening');
    // Calendar candidate: next event, location from briefing/calendar
    var cal = o.calendar || null, next = cal && cal.next ? cal.next : null;
    var calName = 'Calendar';
    if (next) {
        calName = clean(next.title) || 'Calendar';
        var _t = calName.toLowerCase();
        if (/maya/.test(_t) && /dance/.test(_t)) calName = 'Drop Maya at dance';
        else if (/drop.?off/.test(_t)) calName = 'Drop-off: ' + calName;
        else if (/pick.?up/.test(_t)) calName = 'Pickup: ' + calName;
        var mins = next.startTs ? Math.round((next.startTs - nowMs / 1000) / 60) : null;
        var loc = clean(next.location);
        if (mins !== null && mins >= -30 && mins <= 120) add('calendar', 82, 'next event ' + (mins <= 0 ? 'now' : 'in ' + mins + ' min') + (loc ? ' at ' + loc : ''));
        else if (mins !== null && mins > 120 && mins <= 360) add('calendar', 45, 'next event in ' + Math.round(mins / 6) / 10 + 'h' + (loc ? ' at ' + loc : ''));
        else if (loc) add('calendar', 14, 'calendar location: ' + loc);
        if (loc && /life ?time|gym/.test(loc.toLowerCase())) add('gym', 18, 'calendar location is the gym');
        if (loc && /plymouth|office|work/.test(loc.toLowerCase())) add('work', 18, 'calendar location is work');
    }
    // Learned relay patterns: hints {gym:{count,byHour:{17:3}},...}
    var hints = (o.briefing && o.briefing.predictionHints) || o.predictionHints || {};
    ['home', 'gym', 'work', 'calendar'].forEach(function (k) {
        var h = hints[k]; if (!h) return;
        var byHour = h.byHour || {};
        var near = (num(byHour[p.hour]) || 0) + (num(byHour[p.hour - 1]) || 0) + (num(byHour[p.hour + 1]) || 0);
        if (near > 0) add(k, Math.min(30, near * 6), 'learned from ' + near + ' past trip(s) around this time');
        else if (num(h.count) > 0) add(k, Math.min(8, num(h.count)), 'seen in past trips');
    });
    // Recent trips today: already drove far this morning -> evening gym/home likelier
    var trips = o.trips || null;
    if (trips && num(trips.todayMi) !== null && num(trips.todayMi) > 50 && p.hour >= 15) {
        add('gym', 8, 'already drove ' + trips.todayMi + ' mi today'); add('home', 8, 'already drove today');
    }
    // Current movement / heading (only if real signal present)
    var snap = o.snap || {}, speed = num(snap.speedKmh);
    var heading = num(snap.headingDeg);
    if (heading === null && snap.decoded) heading = num(snap.decoded.headingDeg);
    if (speed !== null && speed > 3 && heading !== null) {
        // From Evesham area: Plymouth Meeting is NW (~305°), Life Time
        // Mount Laurel is NW too but short; home direction unknown.
        if (heading >= 270 && heading <= 340) { add('work', 14, 'heading northwest toward Plymouth Meeting'); add('gym', 8, 'heading northwest'); }
        else if (heading >= 90 && heading <= 200) add('home', 10, 'heading back toward home area');
    }
    // Current location (car GPS if available; no continuous tracking)
    var loc = currentLocation(snap);
    if (loc) {
        if (loc.at && loc.at !== 'home') {
            scores[loc.at] = 0; reasons[loc.at] = [];
            add('home', 46, 'currently at ' + PLACES[loc.at].label + ', next likely home');
            add('calendar', 18, 'currently at ' + PLACES[loc.at].label);
        } else if (loc.at === 'home') {
            scores.home = Math.min(scores.home, 6);
            if (!weekend && p.hour >= 5 && p.hour < 11) add('work', 22, 'leaving home in the morning');
            if (!weekend && p.hour >= 15 && p.hour < 21) add('gym', 22, 'leaving home after work');
            reasons.home.push('currently home area');
        }
        var speed2 = num(snap.speedKmh);
        if (speed2 !== null && speed2 > 8 && loc.headingDeg !== null) {
            ['home', 'gym', 'work', 'calendar'].forEach(function (k) {
                var diff = Math.abs(((bearingDeg(loc, PLACES[k]) - loc.headingDeg + 540) % 360) - 180);
                if (diff < 35 && loc.distancesMi[k] > 0.5) add(k, Math.round(26 - diff * 0.4), 'heading toward ' + PLACES[k].label);
            });
        }
    }
    // Weather: heavy rain slightly lowers gym odds, never overrides routine
    var w = o.weather || weatherInfo(o.briefing);
    if (w && (w.icon === 'storm' || (num(w.precip) !== null && num(w.precip) > 2))) {
        scores.gym = Math.max(0, scores.gym - 8);
        if (scores.gym > 0) reasons.gym.push('despite heavy rain');
    }
    var ranked = ['home', 'gym', 'work', 'calendar'].sort(function (a, b) { return scores[b] - scores[a]; });
    var top = ranked[0], second = ranked[1];
    var total = Math.max(1, scores.home + scores.gym + scores.work + scores.calendar);
    var confidence = Math.round(Math.min(88, Math.max(30, 38 + (scores[top] - scores[second]) * 0.55 + scores[top] / total * 18)));
    var meta = DEST_META[top], altMeta = DEST_META[second];
    var displayName = top === 'calendar' ? calName : meta.name;
    var headline = (confidence >= 65 ? 'Likely next: ' : 'Maybe next: ') + displayName;
    if (top === 'work' && weekend && p.hour < 12 && confidence < 65) headline = 'If heading to work: Plymouth Meeting';
    if (top === 'home') headline = confidence >= 65 ? 'Likely next: Home' : 'Heading home?';
    return { key: top, name: displayName, kind: meta.kind, headline: headline,
        sub: reasons[top].slice(0, 2).join(' · ') || 'routine guess',
        confidence: confidence, reason: reasons[top].join(' · '),
        scores: scores,
        alternate: { key: second, name: second === 'calendar' ? calName : altMeta.name,
            confidence: Math.round(scores[second] / total * 100),
            reason: reasons[second].slice(0, 1).join('') },
        location: loc,
        ranked: ranked.map(function (k) {
            return { key: k, name: k === 'calendar' ? calName : DEST_META[k].name,
                confidence: Math.round(scores[k] / total * 100),
                reason: reasons[k].slice(0, 1).join('') };
        }) };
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
    var r = routes[destKey] || (destKey === 'work' ? routes.plymouth : null) || null;
    if (!r || num(r.minutes) === null) return null;
    return { minutes: Math.round(num(r.minutes)),
        miles: num(r.miles) === null ? null : Math.round(num(r.miles) * 10) / 10,
        label: clean(r.label) || 'Typical route time, not live traffic',
        points: Array.isArray(r.points) ? r.points.slice(0, 200) : [],
        map: (r.map && typeof r.map === 'object') ? r.map : null,
        attribution: clean(r.attribution) || '© OpenStreetMap contributors · OSRM' };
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
        leaveBy = 'Leave by ' + time12(leaveMs) + ' (+10 buffer)';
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

/* Dynamic insightful bottom cards (Alex Dec 24 freedom): pool scored by
   urgency/context/time, top 3 fill sample bottom grid. Warnings first,
   then leave-by/calendar, weather alert, fuel, gym, package, grades,
   trash, trip, home, countdown. Real data only, stale labeled. */

/* Bottom-card dedupe (0.6.5): no duplicate weather/package/topic cards.
   Exact title/body repeats always drop; same-topic ok-level cards drop
   the lower-scored one (warnings always stay, even same topic). */
var CARD_TOPIC = { car: 'car', fuel: 'car', next: 'plan', leave: 'plan',
    home: 'home', family: 'home', weather: 'weather', alert: 'weather' };
function cardTopic(c) { return CARD_TOPIC[c.key] || c.key; }
function normCardText(t) { return clean(t).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim(); }
function dedupeCards(cards, limit) {
    var out = [], seenKey = {}, seenTitle = {}, seenTopicOk = {};
    (cards || []).forEach(function (c) {
        if (!c || out.length >= (limit || 3)) return;
        var title = normCardText(c.title);
        if (seenKey[c.key] || (title && seenTitle[title])) return;
        var topic = cardTopic(c);
        if (c.level === 'ok' && seenTopicOk[topic]) return;
        seenKey[c.key] = 1;
        if (title) seenTitle[title] = 1;
        if (c.level === 'ok') seenTopicOk[topic] = 1;
        out.push(c);
    });
    return out;
}

function dynamicCards(ctx) {
    var pool = [];
    function add(key,label,title,body,level,score,icon){ if(title) pool.push({key:key,label:label,title:title,body:body||'',level:level||'ok',score:score,icon:icon||'dot'}); }
    var car=ctx.carInfo, plan=ctx.plan, cal=ctx.calendar, w=ctx.weather, st=ctx.structured;
    var skipRange = !!ctx.heroShowsRange;
    var skipRoute = !!ctx.heroShowsRoute;
    car.alerts.forEach(function(a){
        if (skipRange && /^Fuel (range low|soon):/i.test(a.text || '')) return;
        add('car','CAR CHECK',a.text,[car.milestoneText,ctx.trips.text].filter(Boolean).join(' · '),a.level,a.level==='bad'?100:(a.level==='warn'?92:55),'car');
    });
    if(!skipRange){
        if(plan && /low/.test(plan.enough||'')) add('fuel','FUEL',plan.enough,'Range '+(plan.rangeMi===null?'?':plan.rangeMi+' mi')+' · '+(plan.fuelGal!==null?'Est '+plan.fuelGal+' gal':'') ,'bad',98,'fuel');
        else if(car.rangeMi!==null && car.rangeMi<120) add('fuel','FUEL / RANGE',car.rangeMi+' mi range','Fuel soon · '+(plan&&plan.mpg?plan.mpg+' mpg avg':''),'warn',88,'fuel');
        else if(car.rangeMi!==null) add('fuel','FUEL / RANGE',car.rangeMi+' mi range',(plan&&plan.enough?plan.enough:'')+(plan&&plan.mpg?' · '+plan.mpg+' mpg':''),'ok',48,'fuel');
    }
    if(cal.next){ var mins=cal.next.startTs?Math.round((cal.next.startTs-ctx.nowMs/1000)/60):null;
      add('next','NEXT',cal.text,cal.stale?'Calendar may be stale':'From calendar briefing',cal.stale?'warn':'ok',mins!==null&&mins<=180?94:78,'calendar'); }
    if(plan && !skipRoute) add('leave','LEAVE BY',plan.leaveBy,[plan.enough,plan.fuelGal!==null?'Est '+plan.fuelGal+' gal':''].filter(Boolean).join(' · '),'ok',ctx.mapKey==='calendar'?90:72,'route');
    // Weather alert already shows as pill in weather card; no duplicate bottom weather card.
    if(ctx.gym) add('gym','GYM',ctx.gym.text,'Life Time Mount Laurel · regular hours','ok',76,'gym');
    st.items.forEach(function(i){
      var score=i.key==='package'?74:(i.key==='grades'?66:(i.key==='reminders'?64:58));
      var label=i.key==='package'?'PACKAGE':(i.key==='grades'?'GRADES':(i.key==='reminders'?'REMINDER':'HOME / FAMILY'));
      add(i.key,label,i.text+(i.stale?' (stale)':''),i.key==='package'?'Bring in if delivered':(i.key==='grades'?'Genesis MP2':'Home briefing'),i.stale?'warn':'ok',score,i.key);
    });
    if(ctx.trips.lastTrip) add('trip','LAST TRIP',ctx.trips.lastTrip,[ctx.trips.todayMi!==null?'Today '+ctx.trips.todayMi+' mi':'',ctx.trips.yesterdayMi!==null?'Yesterday '+ctx.trips.yesterdayMi+' mi':''].filter(Boolean).join(' · '),'ok',62,'trip');
    if(ctx.family.text) add('family','HOME / FAMILY',ctx.family.text,'Adelphia · Oct 9, 2027','ok',44,'home');
    if(car.milestoneText && !pool.some(function(c){ return c.key === 'car'; })) add('milestone','CAR CHECK',car.milestoneText,ctx.trips.text||'','ok',42,'car');
    if(!pool.length) add('next','NEXT','No briefing seeded yet','Muse updates calendar/home briefing','warn',10,'calendar');
    // Rotate equal-ish insight cards every 15 min, warnings pinned.
    var bucket=Math.floor(ctx.nowMs/900000);
    pool.forEach(function(c,i){ if(c.score<85) c.score += ((bucket+i)%3)*2; });
    pool.sort(function(a,b){return b.score-a.score;});
    return dedupeCards(pool, 3);
}

function build(input) {
    var o = input || {}, nowMs = o.nowMs || Date.now();
    var move = movement(o.snap);
    var car = carEssentials(o);
    var home = homeLines(o.briefing, nowMs);
    var dest = predictDestination({ nowMs: nowMs, snap: o.snap, briefing: o.briefing, calendar: calendarInfo(o.briefing, nowMs), weather: weatherInfo(o.briefing), trips: tripSummary(o.dashboard, nowMs) });
    var weather = weatherInfo(o.briefing);
    var mapKey = (o.mapDestOverride && DEST_META[o.mapDestOverride]) ? o.mapDestOverride : dest.key;
    var route = routeInfo(o.briefing, mapKey);
    var calendar = calendarInfo(o.briefing, nowMs);
    var structured = structuredHome(o.briefing, nowMs);
    var plan = routePlan(route, o.snap, calendar, nowMs);
    var carInfo = carAlerts(o, plan);
    var trips = tripSummary(o.dashboard, nowMs);
    var family = familyInfo(nowMs);
    var gym = mapKey === 'gym' ? gymHours(nowMs) : null;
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
    var heroShowsRoute = !!(route && plan);
    var heroShowsRange = carInfo.rangeMi !== null;
    var bottomCards = dynamicCards({
        nowMs: nowMs, carInfo: carInfo, plan: plan, calendar: calendar,
        weather: weather, structured: structured, alert: alertLine,
        gym: gym, trips: trips, family: family, mapKey: mapKey,
        heroShowsRoute: heroShowsRoute, heroShowsRange: heroShowsRange
    });
    var rankedChips = visibleRankedChips(dest.ranked, mapKey);
    var rangeVerdict = '';
    if (carInfo.rangeMi !== null) {
        rangeVerdict = carInfo.rangeMi + ' mi range';
        if (plan && plan.enough) rangeVerdict += ' · ' + plan.enough.replace(/^Range\s+/i, '');
    } else if (route) {
        rangeVerdict = 'Range unavailable';
    }
    var pollStatus = o.pollStatus || null;
    var weatherAbsentText = absentDataLabel('weather', pollStatus);
    var routeAbsentText = mapKey === 'calendar' ? 'Calendar location needed' : absentDataLabel('route', pollStatus);
    var mapAbsentText = mapKey === 'calendar' ? 'Location needed' : absentDataLabel('map', pollStatus);
    if (gym) miniCards[2].body = [miniCards[2].body, gym.text].filter(Boolean).join(' · ');
    return {
        title: greeting(nowMs) + ' — ' + move.text,
        greeting: greeting(nowMs),
        dateLabel: dateLabel(nowMs),
        movement: move.key,
        movementText: move.text,
        time: time12(nowMs),
        destination: dest, mapKey: mapKey,
        rankedChips: rankedChips,
        rangeVerdict: rangeVerdict,
        weather: weather,
        weatherAbsentText: weatherAbsentText,
        route: route,
        routeAbsentText: routeAbsentText,
        mapAbsentText: mapAbsentText,
        chips: car.chips,
        car: car.text,
        missing: car.missing,
        home: home.lines,
        homeStale: home.stale,
        calendar: calendar, structured: structured, routePlan: plan,
        carInfo: carInfo, trips: trips, family: family, gymHours: gym,
        alert: alertLine, miniCards: miniCards, bottomCards: bottomCards
    };
}
module.exports = { greeting: greeting, dateLabel: dateLabel, welcomeGridLayout: welcomeGridLayout,
    homeTerminalLayout: homeTerminalLayout, HOME_TYPE: HOME_TYPE,
    formatAgeShort: formatAgeShort, absentDataLabel: absentDataLabel, visibleRankedChips: visibleRankedChips,
    movement: movement, carLine: carLine, predictDestination: predictDestination, currentLocation: currentLocation, PLACES: PLACES,
    carEssentials: carEssentials, destination: destination, weatherInfo: weatherInfo,
    routeInfo: routeInfo, time12: time12, homeLines: homeLines, calendarInfo: calendarInfo,
    structuredHome: structuredHome, routePlan: routePlan, carAlerts: carAlerts,
    tripSummary: tripSummary, gymHours: gymHours, dynamicCards: dynamicCards, dedupeCards: dedupeCards, build: build };
