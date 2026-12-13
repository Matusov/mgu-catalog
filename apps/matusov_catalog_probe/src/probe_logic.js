'use strict';
/* Pure filter + debug-format logic, testable off car. Node 8. */
var KEYWORDS = ['message','sms','telephony','phone','notification','carplay','bluetooth','communication','office'];
function matches(name) {
    var n = String(name).toLowerCase();
    for (var i = 0; i < KEYWORDS.length; i++) {
        if (n.indexOf(KEYWORDS[i]) >= 0) return true;
    }
    // MAP as a word segment only, avoid matching "map" inside other words badly:
    // interface names are dotted/camelCase; check .map / Map segment
    if (/(^|[._])map([._]|$)/i.test(name) || /MessageAccess/.test(name)) return true;
    return false;
}
function namesOf(x) {
    if (!x) return [];
    if (Array.isArray(x)) return x.map(function(e){ return e && typeof e==='object' ? e.name : e; }).filter(Boolean);
    return Object.keys(x);
}
function probeCatalog(db) {
    var ifs = (db && db.interfaces) || {};
    var ids = (db && db.instanceIDs) || {};
    var all = Object.keys(ifs).sort();
    var hits = all.filter(matches);
    var lines = [];
    hits.forEach(function(name){
        var t = ifs[name] || {};
        var inst = Object.keys(ids[name] || {}).join(',');
        lines.push(name);
        var detail = [];
        var attrs = namesOf(t.attributes || t.fields || t.properties);
        var methods = namesOf(t.methods);
        var events = namesOf(t.events || t.broadcasts);
        if (attrs.length) detail.push('attr: ' + attrs.join(' '));
        if (methods.length) detail.push('meth: ' + methods.join(' '));
        if (events.length) detail.push('evt: ' + events.join(' '));
        if (inst) detail.push('inst: ' + inst);
        if (detail.length) lines.push('  ' + detail.join(' | '));
    });
    return { total: all.length, hits: hits, lines: lines };
}

/* ---- on-screen debug formatting (ASCII only, each line <= 90 chars) ---- */
function ascii(s) {
    return String(s === undefined || s === null ? '' : s).replace(/[\r\n\t]/g, ' ').replace(/[^\x20-\x7E]/g, '?');
}
function trunc(s, n) {
    s = ascii(s).replace(/\s+/g, ' ');
    return s.length > n ? s.slice(0, n - 3) + '...' : s;
}
/* Split text into at most maxLines lines of at most width chars. */
function wrap(s, width, maxLines) {
    var text = ascii(s).replace(/\s+/g, ' ').replace(/^ | $/g, '');
    var out = [];
    while (text.length && out.length < maxLines) {
        if (text.length <= width) { out.push(text); break; }
        if (out.length === maxLines - 1) { out.push(trunc(text, width)); break; }
        out.push(text.slice(0, width));
        text = text.slice(width);
    }
    return out;
}
function num(v) { return (v === undefined || v === null || v === '') ? '-' : String(v); }
/*
 * state: {version, step, reached[], path, size, chars, total, matchCount,
 *         time, error} where error is null or {code, message, stack}.
 * Returns exactly 8 lines: one full debug page. Results follow on later
 * pages, so page 1 is always the photograph-this debug page.
 */
function debugLines(state) {
    var s = state || {};
    var err = s.error || null;
    var lines = [];
    lines.push(trunc('DEBUG v' + num(s.version) + ' step=' + num(s.step) +
        ' time=' + num(s.time), 90));
    lines.push(trunc('reached: ' + ((s.reached && s.reached.length) ?
        s.reached.join('>') : '-'), 90));
    lines.push(trunc('path: ' + num(s.path), 90));
    lines.push(trunc('size=' + num(s.size) + ' chars=' + num(s.chars) +
        ' total=' + num(s.total) + ' matches=' + num(s.matchCount), 90));
    if (!err) {
        lines.push('error: none');
        lines.push(s.step === 'matches' ?
            'OK. Press Next for matching interfaces.' :
            'Working... if this page stops changing, photograph it.');
        lines.push('Prev/Next page through debug + results.');
        lines.push('Uninstall Catalog Probe when done.');
    } else {
        lines.push(trunc('error code=' + num(err.code) + ' ' + num(err.message), 90));
        var stack = wrap(err.stack || err.message || '', 90, 3);
        for (var i = 0; i < 3; i++) lines.push(stack[i] || '');
    }
    return lines.slice(0, 8);
}
function statusLine(state, page, pages) {
    var s = state || {};
    var head = 'Probe ' + num(s.version) + ' step=' + num(s.step);
    if (s.error) head += ' ERROR ' + num(s.error.code);
    else if (s.total !== undefined && s.total !== null) {
        head += ' ' + s.total + ' ifaces, ' + num(s.matchCount) + ' matches';
    }
    return trunc(head + '  page ' + page + '/' + pages, 90);
}
module.exports = {
    KEYWORDS: KEYWORDS, matches: matches, probeCatalog: probeCatalog,
    ascii: ascii, trunc: trunc, wrap: wrap,
    debugLines: debugLines, statusLine: statusLine
};
