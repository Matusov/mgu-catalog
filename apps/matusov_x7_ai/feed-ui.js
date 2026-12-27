'use strict';
/* X7 AI Feed cards: pure classification/layout helpers, Node 8 compatible. */
var SOURCE = {
    Muse: { category: 'MUSE REPLY', color: '#64d2ff', icon: 'muse' },
    Seats: { category: 'SEAT DIAGNOSTICS', color: '#bf5af2', icon: 'seat' },
    Network: { category: 'NETWORK', color: '#30d158', icon: 'wifi' },
    System: { category: 'SYSTEM HEALTH', color: '#ffb340', icon: 'system' },
    Messages: { category: 'MESSAGES', color: '#0a84ff', icon: 'messages' },
    Signals: { category: 'SIGNALS', color: '#64d2ff', icon: 'signals' },
    Faults: { category: 'FAULTS', color: '#ff453a', icon: 'faults' },
    Discover: { category: 'DISCOVER', color: '#ffb340', icon: 'discover' },
    Anomaly: { category: 'ANOMALY WATCH', color: '#ffb340', icon: 'system' }
};
function clean(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
function sourceFor(entry) {
    var role = entry && entry.role;
    var t = clean(entry && entry.text).toLowerCase();
    if (role === 'x7' || role === 'you') return 'Muse';
    if (/anomaly watch/.test(t)) return 'Anomaly';
    if (/seat|smfah|smbfh|cargo fold/.test(t)) return 'Seats';
    if (/wi-?fi|wlan|uplink|connman|network|relay|paired|pairing|offline|connected/.test(t)) return 'Network';
    if (/fault|dtc|diagnostic trouble/.test(t)) return 'Faults';
    if (/message|imessage|tapback|reaction/.test(t)) return 'Messages';
    if (/signal|speed|gear|rpm|tpms|gps|battery|voltage/.test(t)) return 'Signals';
    if (/discover|root_|root |scan|probe|capture|saved.log|log read|interfaces|vsomeip/.test(t)) return 'Discover';
    return 'System';
}
function titleFor(source, text) {
    var t = clean(text), low = t.toLowerCase();
    if (source === 'Muse') return 'Reply added to the chat';
    if (source === 'Anomaly') return 'Something changed from normal';
    if (/capture.*(finished|complete|done)|events.*dropped/.test(low)) return 'Seat capture finished';
    if (/saved.log|log read|wi-?fi.*off|uplink/.test(low)) return 'Wi-Fi log read';
    if (/root.*(works|uid 0|probe.*ok)/.test(low)) return 'Root helper verified';
    if (/call request/.test(low)) return 'Call request sent';
    if (/ready/.test(low)) return 'X7 AI ready';
    if (/paired/.test(low)) return 'Relay paired';
    if (/error|failed|timeout|rejected|unavailable/.test(low)) return source + ' needs attention';
    if (/scan/.test(low)) return source + ' scan updated';
    if (/probe/.test(low)) return source + ' probe updated';
    if (/capture/.test(low)) return source + ' capture updated';
    return source + ' update';
}
function bodyFor(source, text) {
    var t = clean(text);
    if (source === 'Muse') return t;
    if (source === 'Anomaly') return t.replace(/^anomaly watch:\s*/i, '');
    if (/ready \(read only\)/i.test(t)) return 'Feed is live. Replies, diagnostics, and system events will appear here newest at bottom. Tap any card for full details and raw output.';
    return t;
}
function detailsFor(entry, source, body) {
    var out = [];
    out.push('Source: ' + source);
    out.push('Time: ' + formatTime(entry && entry.ts));
    if (entry && typeof entry.id === 'number') out.push('Command: #' + entry.id);
    out.push('Status: ' + (/error|failed|timeout|rejected|unavailable/i.test(body) ? 'Needs attention' : 'Recorded'));
    out.push('Next: tap again to collapse. Graphics appear only when the result really needs one.');
    return out;
}
function easternOffsetHours(ms) {
    // America/New_York DST: EDT (UTC-4) from 2nd Sunday Mar 07:00 UTC
    // to 1st Sunday Nov 06:00 UTC; otherwise EST (UTC-5). Car clock/TZ is unreliable.
    var y = new Date(ms).getUTCFullYear();
    function nthSundayUtc(month, n, hour) {
        var first = Date.UTC(y, month, 1, hour);
        var dow = new Date(first).getUTCDay();
        var day = 1 + ((7 - dow) % 7) + (n - 1) * 7;
        return Date.UTC(y, month, day, hour);
    }
    var start = nthSundayUtc(2, 2, 7), end = nthSundayUtc(10, 1, 6);
    return (ms >= start && ms < end) ? -4 : -5;
}
function formatTime(ts) {
    var n = Number(ts);
    if (!isFinite(n) || n <= 0) return '--:-- --';
    var ms = n * 1000;
    var d = new Date(ms + easternOffsetHours(ms) * 3600000);
    function p(x) { return (x < 10 ? '0' : '') + x; }
    var h24 = d.getUTCHours();
    var suffix = h24 >= 12 ? 'PM' : 'AM';
    var h12 = h24 % 12;
    if (h12 === 0) h12 = 12;
    return h12 + ':' + p(d.getUTCMinutes()) + ' ' + suffix;
}
function cardFor(entry, index) {
    var source = sourceFor(entry);
    var meta = SOURCE[source];
    var raw = clean(entry && entry.text);
    var body = bodyFor(source, raw);
    var graphic = null;
    if (source === 'Network' && /wi-?fi|wlan|uplink/.test(raw.toLowerCase()) && /off|on|signal|dbm|saved.log/.test(raw.toLowerCase())) graphic = 'wifi';
    return {
        key: String(entry && typeof entry.id === 'number' ? entry.id : 'line') + ':' + String(entry && entry.ts || 0) + ':' + index,
        id: entry && typeof entry.id === 'number' ? entry.id : null,
        ts: entry && entry.ts || 0,
        time: formatTime(entry && entry.ts),
        source: source, category: meta.category, color: meta.color, icon: meta.icon,
        title: titleFor(source, raw), body: body, details: detailsFor(entry, source, body),
        raw: ((entry && entry.role) || 'sys') + '> ' + raw, graphic: graphic
    };
}
function buildCards(lines) {
    var arr = Array.isArray(lines) ? lines.slice(-50) : [];
    // Chronological top to bottom, newest at bottom, even if a say was
    // delivered ahead of an older queued command appended later.
    var indexed = arr.map(function (entry, i) { return { entry: entry, i: i }; });
    indexed.sort(function (a, b) {
        var dt = (Number(a.entry && a.entry.ts) || 0) - (Number(b.entry && b.entry.ts) || 0);
        return dt !== 0 ? dt : a.i - b.i;
    });
    return indexed.map(function (x) { return cardFor(x.entry, x.i); });
}
function wrapWords(text, maxChars) {
    var limit = Math.max(12, Math.floor(maxChars || 80));
    var words = clean(text).split(' '), lines = [], cur = '';
    for (var i = 0; i < words.length; i++) {
        var w = words[i];
        if (!w) continue;
        while (w.length > limit) {
            if (cur) { lines.push(cur); cur = ''; }
            lines.push(w.slice(0, limit)); w = w.slice(limit);
        }
        if (!cur) cur = w;
        else if (cur.length + 1 + w.length <= limit) cur += ' ' + w;
        else { lines.push(cur); cur = w; }
    }
    if (cur || !lines.length) lines.push(cur);
    return lines;
}
function segments(line) {
    var out = [], re = /(\b\d{1,3}(?:\.\d{1,3}){3}\b|#\d+|\b\d+(?:\.\d+)?\s?(?:%|dBm|MHz|GB|MB|events|minutes|seconds|ms|s)\b|\b\d+\.\d+\b|no seat signal|off and on|failed|error|timeout|unavailable|ISTA seat job|Feed chat)/gi;
    var last = 0, m;
    while ((m = re.exec(line)) !== null) {
        if (m.index > last) out.push({ text: line.slice(last, m.index), kind: 'plain' });
        var v = m[0], kind = /no seat|off and on|failed|error|timeout|unavailable/i.test(v) ? 'warn' : (/ISTA|Feed chat/i.test(v) ? 'good' : 'value');
        out.push({ text: v, kind: kind }); last = m.index + v.length;
    }
    if (last < line.length) out.push({ text: line.slice(last), kind: 'plain' });
    return out.length ? out : [{ text: line, kind: 'plain' }];
}
function wrapMeasured(text, maxWidth, measure) {
    var limit = Math.max(40, Number(maxWidth) || 40);
    var words = clean(text).split(' '), lines = [], cur = '';
    function fits(v) { return measure(v) <= limit; }
    for (var i = 0; i < words.length; i++) {
        var w = words[i];
        if (!w) continue;
        while (!fits(w) && w.length > 1) {
            if (cur) { lines.push(cur); cur = ''; }
            var lo = 1, hi = w.length;
            while (lo < hi) {
                var mid = Math.ceil((lo + hi) / 2);
                if (fits(w.slice(0, mid))) lo = mid; else hi = mid - 1;
            }
            lines.push(w.slice(0, lo)); w = w.slice(lo);
        }
        if (!cur) cur = w;
        else if (fits(cur + ' ' + w)) cur += ' ' + w;
        else { lines.push(cur); cur = w; }
    }
    if (cur || !lines.length) lines.push(cur);
    return lines;
}
function fitText(text, maxWidth, measure) {
    var t = clean(text), limit = Math.max(20, Number(maxWidth) || 20);
    if (measure(t) <= limit) return t;
    var lo = 0, hi = t.length;
    while (lo < hi) {
        var mid = Math.ceil((lo + hi) / 2);
        if (measure(t.slice(0, mid).trim() + '…') <= limit) lo = mid; else hi = mid - 1;
    }
    return t.slice(0, lo).trim() + '…';
}
function computeFeedScroll(opts) {
    var o = opts && typeof opts === 'object' ? opts : {};
    var prevMax = Math.max(0, Number(o.prevMaxScrollY) || 0);
    var prevY = Math.max(0, Number(o.prevScrollY) || 0);
    var nextMax = Math.max(0, Number(o.nextMaxScrollY) || 0);
    var threshold = typeof o.bottomThreshold === 'number' ? o.bottomThreshold : 28;
    var wasAtBottom = prevMax <= threshold || prevY >= (prevMax - threshold);
    if (o.firstOpen) {
        return { scrollY: nextMax, autoScroll: true };
    }
    if (o.hasNewItems && (wasAtBottom || o.autoScroll === true)) {
        return { scrollY: nextMax, autoScroll: true };
    }
    var clamped = Math.min(nextMax, Math.max(0, prevY));
    return {
        scrollY: clamped,
        autoScroll: nextMax <= threshold || clamped >= (nextMax - threshold)
    };
}
/* Muse terminal transcript helper: extracts real Feed conversation entries
   (you / x7, plus optional call-request status lines) newest at bottom.
   Strictly Node 8 compatible. Never fabricates messages. */
function buildTerminalTranscript(lines, opts) {
    var o = opts && typeof opts === 'object' ? opts : {};
    var maxItems = Math.max(1, Math.min(8, Number(o.maxItems) || 3));
    var arr = Array.isArray(lines) ? lines : [];
    var filtered = [];
    for (var i = 0; i < arr.length; i++) {
        var e = arr[i];
        if (!e || typeof e !== 'object') continue;
        var role = String(e.role || 'sys').toLowerCase();
        var text = clean(e.text);
        if (!text) continue;
        var include = (role === 'you' || role === 'x7') || (o.includeSysCalls && /call request/i.test(text));
        if (!include) continue;
        filtered.push({
            idx: i,
            id: typeof e.id === 'number' ? e.id : null,
            role: role === 'you' ? 'alex' : (role === 'x7' ? 'muse' : 'sys'),
            speaker: role === 'you' ? 'Alex' : (role === 'x7' ? 'Muse' : 'System'),
            text: text,
            ts: Number(e.ts) || 0,
            time: formatTime(e.ts)
        });
    }
    filtered.sort(function (a, b) {
        var dt = (a.ts || 0) - (b.ts || 0);
        return dt !== 0 ? dt : a.idx - b.idx;
    });
    var slice = filtered.slice(-maxItems);
    return {
        items: slice,
        totalMatches: filtered.length
    };
}
module.exports = { SOURCE: SOURCE, sourceFor: sourceFor, titleFor: titleFor, buildCards: buildCards, wrapWords: wrapWords, wrapMeasured: wrapMeasured, fitText: fitText, segments: segments, formatTime: formatTime, computeFeedScroll: computeFeedScroll, buildTerminalTranscript: buildTerminalTranscript };
