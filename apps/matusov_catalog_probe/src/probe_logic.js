'use strict';
/* Pure filter logic, testable off car. Node 8. */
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
module.exports = { KEYWORDS: KEYWORDS, matches: matches, probeCatalog: probeCatalog };
