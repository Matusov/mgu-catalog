'use strict';
/* Hello Probe v2: read-only SOME/IP catalog scan.
   Same proven v1 rendering path. Reads the head unit interface catalog,
   shows message/phone/CarPlay/notification related interfaces, paged.
   No network, no vehicle signals, no writes. Node 8 syntax only. */
const fs = require('fs');
const mgu = require('./kit/mgu');
const { Canvas } = require('./kit/canvas');

const CATALOG = '/etc/oap/someip/someip-interfaces.json';
const RX = /message|messaging|sms|telephony|phone|notification|carplay|communication|office|messageaccess/i;
const PAGE_LINES = 13;
const WRAP = 88;

function names(x) {
    if (!x) return [];
    if (Array.isArray(x)) {
        return x.map(function (e) { return e && typeof e === 'object' ? e.name : e; }).filter(Boolean);
    }
    return Object.keys(x);
}
function wrap(s, out) {
    s = String(s);
    while (s.length > WRAP) {
        let cut = s.lastIndexOf(' ', WRAP);
        if (cut < 40) cut = WRAP;
        out.push(s.slice(0, cut));
        s = '  ' + s.slice(cut).replace(/^ +/, '');
    }
    out.push(s);
}
function scan(log) {
    const lines = [];
    let txt;
    try {
        txt = fs.readFileSync(CATALOG, 'utf8');
    } catch (e) {
        lines.push('ERROR cannot read catalog');
        lines.push(CATALOG);
        lines.push(String(e && e.message || e));
        return lines;
    }
    let db;
    try {
        db = JSON.parse(txt);
    } catch (e) {
        lines.push('ERROR catalog is not JSON');
        lines.push(String(e && e.message || e));
        return lines;
    }
    const ifs = (db && db.interfaces) || {};
    const ids = (db && db.instanceIDs) || {};
    const keys = Object.keys(ifs).sort();
    const matches = [];
    keys.forEach(function (k) {
        const d = ifs[k] || {};
        const fields = names(d.fields);
        const methods = names(d.methods);
        const events = names(d.events);
        const broadcasts = names(d.broadcasts);
        const members = fields.concat(methods, events, broadcasts);
        const hit = RX.test(k) || members.some(function (m) { return RX.test(m); });
        if (hit) {
            matches.push({ name: k, fields: fields, methods: methods, events: events, broadcasts: broadcasts, instances: Object.keys(ids[k] || {}) });
        }
    });
    lines.push(keys.length + ' interfaces, ' + matches.length + ' matches, ' + txt.length + ' bytes');
    lines.push('Photograph every page. PREV / NEXT below.');
    if (!matches.length) lines.push('NO MATCHES');
    matches.forEach(function (m, i) {
        wrap((i + 1) + '. ' + m.name, lines);
        if (m.instances.length) wrap('   inst: ' + m.instances.join(', '), lines);
        if (m.fields.length) wrap('   fields: ' + m.fields.join(', '), lines);
        if (m.methods.length) wrap('   methods: ' + m.methods.join(', '), lines);
        if (m.events.length) wrap('   events: ' + m.events.join(', '), lines);
        if (m.broadcasts.length) wrap('   broadcasts: ' + m.broadcasts.join(', '), lines);
        try { log.info('hello probe v2 match ' + m.name + ' inst=' + m.instances.join(',') + ' fields=' + m.fields.join(',') + ' methods=' + m.methods.join(',') + ' events=' + m.events.join(',')); } catch (e) {}
    });
    return lines;
}

mgu.run({
    async start(ctx) {
        const log = ctx.log;
        log.info('hello probe v2 starting');
        let lines;
        try {
            lines = scan(log);
        } catch (e) {
            lines = ['ERROR scan failed', String(e && e.message || e)];
            try { log.info('hello probe v2 scan error ' + lines[1]); } catch (err) {}
        }
        const pages = Math.max(1, Math.ceil(lines.length / PAGE_LINES));
        let page = 0;
        let dirty = true;
        function draw() {
            const cv = new Canvas(1200, 520);
            cv.clear('#101418');
            cv.fillRect(0, 0, 1200, 8, '#2ea6ff');
            cv.text('HELLO PROBE v2  page ' + (page + 1) + '/' + pages, 30, 48, 34, '#ffffff', { font: 'bold', literal: true });
            const start = page * PAGE_LINES;
            for (let i = 0; i < PAGE_LINES && start + i < lines.length; i++) {
                cv.text(lines[start + i], 30, 92 + i * 32, 23, i === 0 && page === 0 ? '#8fd3ff' : '#d7e1ea', { font: 'label', literal: true });
            }
            return cv;
        }
        ctx.loop('MAIN', 2, async () => {
            if (!dirty) return;
            dirty = false;
            await ctx.ui.image('MAIN_GFX', draw());
        });
        ctx.ui.onClick('BTN_PREV', () => { if (page > 0) { page--; dirty = true; } });
        ctx.ui.onClick('BTN_NEXT', () => { if (page < pages - 1) { page++; dirty = true; } });
    },
});
