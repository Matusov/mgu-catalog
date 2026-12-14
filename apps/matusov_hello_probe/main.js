'use strict';
/* Hello Probe v4: read-only SOME/IP catalog scan, ALL matches on ONE page.
   v3 paged (8 pages); Alex asked Dec 14 for one picture: smaller text,
   multiple columns, no pages. Interface NAME only, tight terms, grouped.
   Same proven v1 rendering path. No network, no signals, no writes. */
const fs = require('fs');
const mgu = require('./kit/mgu');
const { Canvas } = require('./kit/canvas');

const CATALOG = '/etc/oap/someip/someip-interfaces.json';
const MEMBER_RX = /message|messaging|sms|telephony|notification|carplay|messageaccess|office/i;
const CATS = [
    { key: 'MESSAGES', rx: /message|messaging|sms|messageaccess|office/i },
    { key: 'CARPLAY', rx: /carplay/i },
    { key: 'NOTIFICATIONS', rx: /notification/i },
    { key: 'PHONE', rx: /telephony|phone/i },
    { key: 'OTHER', rx: /communication.*(message|phone|telephony|sms)|(message|phone|telephony|sms).*communication/i }
];
// Left column MESSAGES+CARPLAY, right PHONE+NOTIFICATIONS+OTHER.
const COLUMNS = [['MESSAGES', 'CARPLAY'], ['PHONE', 'NOTIFICATIONS', 'OTHER']];
const COL_X = [20, 615];
const TOP = 92, BOTTOM = 512;

function names(x) {
    if (!x) return [];
    if (Array.isArray(x)) {
        return x.map(function (e) { return e && typeof e === 'object' ? e.name : e; }).filter(Boolean);
    }
    return Object.keys(x);
}
function categoryOf(name) {
    for (let i = 0; i < CATS.length; i++) {
        if (CATS[i].rx.test(name)) return CATS[i].key;
    }
    return null;
}
// Middle-truncate: keep start and, more importantly, the distinguishing suffix.
function trunc(s, max) {
    s = String(s);
    if (s.length <= max) return s;
    const tail = Math.floor((max - 1) * 0.62);
    const head = max - 1 - tail;
    return s.slice(0, head) + '…' + s.slice(s.length - tail);
}
function scan(log) {
    let txt;
    try { txt = fs.readFileSync(CATALOG, 'utf8'); }
    catch (e) { return { error: 'Cannot read catalog: ' + String(e && e.message || e) }; }
    let db;
    try { db = JSON.parse(txt); }
    catch (e) { return { error: 'Catalog is not JSON: ' + String(e && e.message || e) }; }
    const ifs = (db && db.interfaces) || {};
    const ids = (db && db.instanceIDs) || {};
    const keys = Object.keys(ifs).sort();
    const groups = {};
    CATS.forEach(function (c) { groups[c.key] = []; });
    keys.forEach(function (k) {
        const cat = categoryOf(k);
        if (!cat) return;
        const d = ifs[k] || {};
        const members = names(d.fields).concat(names(d.methods), names(d.events), names(d.broadcasts));
        const relevant = members.filter(function (m) { return MEMBER_RX.test(m); });
        groups[cat].push({ name: k, instances: Object.keys(ids[k] || {}), members: relevant });
    });
    let total = 0;
    CATS.forEach(function (c) { total += groups[c.key].length; });
    try { log.info('hello probe v4 total=' + keys.length + ' matches=' + total); } catch (e) {}
    CATS.forEach(function (c) {
        groups[c.key].forEach(function (m) {
            try { log.info('hello probe v4 match ' + c.key + ' ' + m.name + ' inst=' + m.instances.join(',') + ' members=' + m.members.join(',')); } catch (e) {}
        });
    });
    return { totalInterfaces: keys.length, totalMatches: total, groups: groups };
}
// Pure layout: returns draw items, guaranteed within 1200x520 for any count.
function layout(data) {
    const items = [];
    if (data.error) {
        items.push({ text: 'HELLO PROBE v4  ERROR', x: 20, y: 48, size: 32, color: '#ffffff', bold: true });
        items.push({ text: trunc(data.error, 90), x: 20, y: 100, size: 22, color: '#ffffff' });
        return items;
    }
    const counts = CATS.map(function (c) { return c.key + ' ' + data.groups[c.key].length; }).join('   ');
    items.push({ text: 'HELLO PROBE v4', x: 20, y: 44, size: 34, color: '#ffffff', bold: true });
    items.push({ text: data.totalInterfaces + ' interfaces, ' + data.totalMatches + ' matches. One photo of this page.', x: 360, y: 44, size: 21, color: '#8fd3ff' });
    items.push({ text: counts, x: 20, y: 74, size: 20, color: '#8fd3ff', bold: true });

    // Size entries to the fuller column so both columns use same type size.
    let maxRows = 0;
    COLUMNS.forEach(function (col) {
        let rows = 0;
        col.forEach(function (key) { rows += 1 + Math.max(1, data.groups[key].length); });
        if (rows > maxRows) maxRows = rows;
    });
    const avail = BOTTOM - TOP;
    // Each entry = name line + detail line; category header = 1 line.
    // Budget in "lines": headers 1, entries 2 (detail dropped if too tight).
    let entryLines = 2;
    let lineH = Math.floor(avail / (maxRows + COLUMNS[0].reduce(function (a, k) { return a + data.groups[k].length; }, 0)));
    // Simpler robust sizing: try detail lines, shrink until fits.
    function fits(withDetail, lh) {
        return COLUMNS.every(function (col) {
            let h = 0;
            col.forEach(function (key) {
                h += lh + 4;
                h += Math.max(1, data.groups[key].length) * lh * (withDetail ? 2 : 1);
            });
            return h <= avail;
        });
    }
    lineH = 21;
    while (lineH > 13 && !fits(true, lineH)) lineH--;
    if (!fits(true, lineH)) { entryLines = 1; lineH = 21; while (lineH > 11 && !fits(false, lineH)) lineH--; }
    const nameSize = Math.max(13, Math.min(20, lineH - 1));
    const detailSize = Math.max(11, nameSize - 4);
    const nameChars = Math.floor(565 / (nameSize * 0.54));
    const detailChars = Math.floor(565 / (detailSize * 0.54));

    COLUMNS.forEach(function (col, ci) {
        let y = TOP;
        col.forEach(function (key) {
            const list = data.groups[key];
            y += lineH;
            items.push({ text: key + ' (' + list.length + ')', x: COL_X[ci], y: y, size: nameSize + 1, color: '#2ea6ff', bold: true });
            y += 4;
            if (!list.length) {
                y += lineH * entryLines;
                items.push({ text: '  none', x: COL_X[ci], y: y - (entryLines - 1) * lineH, size: detailSize, color: '#888888' });
                return;
            }
            list.forEach(function (m) {
                y += lineH;
                items.push({ text: trunc(m.name, nameChars), x: COL_X[ci], y: y, size: nameSize, color: '#ffffff' });
                if (entryLines === 2) {
                    y += lineH;
                    let detail = '';
                    if (m.instances.length) detail += 'inst ' + m.instances.join(',');
                    if (m.members.length) detail += (detail ? '  ' : '') + m.members.slice(0, 5).join(', ') + (m.members.length > 5 ? ' +' + (m.members.length - 5) : '');
                    if (detail.length > detailChars - 2) detail = detail.slice(0, detailChars - 3) + '…';
                    if (detail) items.push({ text: '  ' + detail, x: COL_X[ci], y: y, size: detailSize, color: '#b8c4cc' });
                }
            });
        });
    });
    return items;
}

mgu.run({
    async start(ctx) {
        const log = ctx.log;
        log.info('hello probe v4 starting');
        let data;
        try { data = scan(log); }
        catch (e) {
            data = { error: 'Scan failed: ' + String(e && e.message || e) };
            try { log.info('hello probe v4 scan error ' + data.error); } catch (err) {}
        }
        let dirty = true;
        function draw() {
            const cv = new Canvas(1200, 520);
            cv.clear('#000000');
            cv.fillRect(0, 0, 1200, 8, '#2ea6ff');
            cv.fillRect(600, 84, 2, 428, '#333333');
            layout(data).forEach(function (it) {
                cv.text(it.text, it.x, it.y, it.size, it.color, { font: it.bold ? 'bold' : 'label', literal: true });
            });
            return cv;
        }
        ctx.loop('MAIN', 2, async () => {
            if (!dirty) return;
            dirty = false;
            await ctx.ui.image('MAIN_GFX', draw());
        });
        ctx.ui.onClick('BTN_OK', () => { dirty = true; });
    },
});
