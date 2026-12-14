'use strict';
/* Hello Probe v3: read-only SOME/IP catalog scan, short filtered list.
   v2 matched member names and produced ~800 interfaces / 46 pages.
   v3 matches interface NAME only, tight terms, grouped, big type.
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
const PER_PAGE = 4;
const WRAP = 62;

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
function wrap(s, out) {
    s = String(s);
    while (s.length > WRAP) {
        let cut = s.lastIndexOf(' ', WRAP);
        if (cut < 30) cut = WRAP;
        out.push(s.slice(0, cut));
        s = '  ' + s.slice(cut).replace(/^ +/, '');
    }
    out.push(s);
}
function scan(log) {
    let txt;
    try { txt = fs.readFileSync(CATALOG, 'utf8'); }
    catch (e) { return [{ title: 'ERROR', lines: ['Cannot read catalog', CATALOG, String(e && e.message || e)] }]; }
    let db;
    try { db = JSON.parse(txt); }
    catch (e) { return [{ title: 'ERROR', lines: ['Catalog is not JSON', String(e && e.message || e)] }]; }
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
    try { log.info('hello probe v3 total=' + keys.length + ' matches=' + total); } catch (e) {}
    CATS.forEach(function (c) {
        groups[c.key].forEach(function (m) {
            try { log.info('hello probe v3 match ' + c.key + ' ' + m.name + ' inst=' + m.instances.join(',') + ' members=' + m.members.join(',')); } catch (e) {}
        });
    });
    const summary = [keys.length + ' interfaces total', total + ' matches', ''];
    CATS.forEach(function (c) { summary.push(c.key + ': ' + groups[c.key].length); });
    summary.push('');
    summary.push('Photograph this page,');
    summary.push('then each category page.');
    const pages = [{ title: 'SUMMARY', lines: summary }];
    CATS.forEach(function (c) {
        const list = groups[c.key];
        if (!list.length) {
            pages.push({ title: c.key, lines: ['No matches'] });
            return;
        }
        for (let i = 0; i < list.length; i += PER_PAGE) {
            const lines = [];
            list.slice(i, i + PER_PAGE).forEach(function (m) {
                wrap(m.name, lines);
                if (m.instances.length) lines.push('  inst: ' + m.instances.join(', '));
                if (m.members.length) {
                    const shown = m.members.slice(0, 4).join(', ');
                    const extra = m.members.length > 4 ? ' +' + (m.members.length - 4) + ' more' : '';
                    wrap('  ' + shown + extra, lines);
                }
                lines.push('');
            });
            pages.push({ title: c.key + ' ' + (i + 1) + '-' + Math.min(i + PER_PAGE, list.length) + ' of ' + list.length, lines: lines });
        }
    });
    return pages;
}

mgu.run({
    async start(ctx) {
        const log = ctx.log;
        log.info('hello probe v3 starting');
        let pages;
        try { pages = scan(log); }
        catch (e) {
            pages = [{ title: 'ERROR', lines: ['Scan failed', String(e && e.message || e)] }];
            try { log.info('hello probe v3 scan error ' + pages[0].lines[1]); } catch (err) {}
        }
        let page = 0;
        let dirty = true;
        function draw() {
            const cv = new Canvas(1200, 520);
            cv.clear('#000000');
            cv.fillRect(0, 0, 1200, 10, '#2ea6ff');
            cv.text('HELLO PROBE v3  ' + (page + 1) + '/' + pages.length, 30, 52, 36, '#ffffff', { font: 'bold', literal: true });
            cv.text(pages[page].title, 30, 100, 34, '#8fd3ff', { font: 'bold', literal: true });
            const lines = pages[page].lines;
            for (let i = 0; i < lines.length && i < 11; i++) {
                cv.text(lines[i], 30, 150 + i * 36, 28, '#ffffff', { font: 'label', literal: true });
            }
            return cv;
        }
        ctx.loop('MAIN', 2, async () => {
            if (!dirty) return;
            dirty = false;
            await ctx.ui.image('MAIN_GFX', draw());
        });
        ctx.ui.onClick('BTN_PREV', () => { if (page > 0) { page--; dirty = true; } });
        ctx.ui.onClick('BTN_NEXT', () => { if (page < pages.length - 1) { page++; dirty = true; } });
    },
});
