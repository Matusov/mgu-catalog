'use strict';
/* X7 AI text layout helpers for the lean Terminal/More views.
 * Extracted from the scrapped feed-ui.js (Feed cards/classification
 * removed with the Feed view); only the helpers Terminal still uses
 * remain. Pure, Node 8 CommonJS. */

function clean(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }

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

/* Terminal transcript scroll: auto-scroll only on first open or when
 * new items arrive while already at (or pinned to) the bottom. */
function computeScroll(opts) {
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

module.exports = {
    clean: clean,
    formatTime: formatTime,
    wrapMeasured: wrapMeasured,
    fitText: fitText,
    computeScroll: computeScroll
};
