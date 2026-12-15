'use strict';
/* Hello Probe v5: messages only, straight to the end test.
   Alex Dec 15 2026: focus only on message details, one or two pages,
   test if we can just show text messages. Show in app first, no cluster.
   Page 1: LIVE TEST (read-only getAllMessages call) + messaging.Message
   full member details. Page 2: EWSMessageService + both forwarders.
   Catalog parsed at runtime from /etc/oap/someip/someip-interfaces.json.
   Manifest declares ONLY EWSMessageService.getAllMessages (instance
   MessageService_1, both readable in the v4 photo): prebuilt catalog
   packages get no fit_to_unit on the car, so declaring fields whose
   getter/notifier access is unknown could refuse the whole install.
   Never calls delete/markRead/send or any write. */
const fs = require('fs');
let mgu = null, Canvas = null;
try { mgu = require('./kit/mgu'); Canvas = require('./kit/canvas').Canvas; } catch (e) { /* local test */ }

const CATALOG = '/etc/oap/someip/someip-interfaces.json';
const TARGETS = [
    { key: 'MSG', label: 'messaging.Message (phone SMS?)', rx: /\.connectivity\.messaging\.Message$/ },
    { key: 'EWS', label: 'EWSMessageService', rx: /\.ews\.messageservice\.EWSMessageService$/ },
    { key: 'FWD1', label: 'EwsMessageForwarder', rx: /ewsmessaging\.EwsMessageForwarder$/ },
    { key: 'FWD2', label: 'EwsMessageForwarder2', rx: /ewsmessaging\.EwsMessageForwarder2$/ }
];
const LIVE_IFACE = 'de.bmw.infotainment.ews.messageservice.EWSMessageService';
const LIVE_INST = 'MessageService_1';
const LIVE_METHOD = 'getAllMessages';

function trunc(s, max) {
    s = String(s == null ? '' : s);
    return s.length <= max ? s : s.slice(0, max - 1) + '…';
}
function wrap(s, width, maxLines) {
    const words = String(s).split(/\s+/).filter(Boolean);
    const lines = [];
    let cur = '';
    words.forEach(function (w) {
        while (w.length > width) {
            if (cur) { lines.push(cur); cur = ''; }
            lines.push(w.slice(0, width));
            w = w.slice(width);
        }
        if (!cur) cur = w;
        else if ((cur + ' ' + w).length <= width) cur += ' ' + w;
        else { lines.push(cur); cur = w; }
    });
    if (cur) lines.push(cur);
    if (maxLines && lines.length > maxLines) {
        const cut = lines.slice(0, maxLines);
        cut[maxLines - 1] = trunc(cut[maxLines - 1], width - 1) + '…';
        return cut;
    }
    return lines.length ? lines : [''];
}
// Compact metadata for one catalog member, whatever shape BMW uses.
function memberDetail(kind, name, obj) {
    let tag = kind === 'fields' ? 'F' : kind === 'methods' ? 'M' : 'E';
    let extra = '';
    if (obj && typeof obj === 'object') {
        const acc = [];
        ['getter', 'notifier', 'setter'].forEach(function (k) {
            if (obj[k]) acc.push(k[0].toUpperCase() + (obj[k].id != null ? obj[k].id : ''));
        });
        if (acc.length) extra += ' [' + acc.join(' ') + ']';
        const type = obj.type || obj.dataType || obj.valueType || obj.returnType || obj.resultType;
        if (type) extra += ' :' + (typeof type === 'object' ? JSON.stringify(type) : type);
        ['in', 'input', 'parameters', 'arguments', 'args', 'out', 'output', 'result', 'returns'].forEach(function (k) {
            const v = obj[k];
            if (!v || (Array.isArray(v) && !v.length) || (typeof v === 'object' && !Object.keys(v).length)) return;
            let s;
            if (Array.isArray(v)) {
                s = v.map(function (p) {
                    if (!p || typeof p !== 'object') return String(p);
                    return (p.name || '?') + (p.type || p.dataType ? ':' + (p.type || p.dataType) : '');
                }).join(',');
            } else if (typeof v === 'object') {
                s = Object.keys(v).map(function (n) {
                    const p = v[n];
                    const t = p && typeof p === 'object' ? (p.type || p.dataType) : null;
                    return n + (t ? ':' + t : '');
                }).join(',');
            } else s = String(v);
            extra += ' ' + k + '(' + s + ')';
        });
        const scalars = Object.keys(obj).filter(function (k) {
            return ['getter', 'notifier', 'setter', 'type', 'dataType', 'valueType', 'returnType', 'resultType',
                'in', 'input', 'parameters', 'arguments', 'args', 'out', 'output', 'result', 'returns', 'name']
                .indexOf(k) < 0 && (typeof obj[k] === 'string' || typeof obj[k] === 'number' || typeof obj[k] === 'boolean');
        }).map(function (k) { return k + '=' + obj[k]; });
        if (scalars.length) extra += ' {' + scalars.join(' ') + '}';
    } else if (obj != null && obj !== '') extra += ' =' + obj;
    return tag + ' ' + name + extra;
}
function membersOf(def) {
    const out = [];
    ['fields', 'methods', 'events'].forEach(function (kind) {
        const m = def && def[kind];
        if (!m) return;
        if (Array.isArray(m)) {
            m.forEach(function (e) {
                if (e && typeof e === 'object' && e.name) out.push({ kind: kind, name: e.name, obj: e });
                else if (typeof e === 'string') out.push({ kind: kind, name: e, obj: null });
            });
        } else {
            Object.keys(m).sort().forEach(function (n) { out.push({ kind: kind, name: n, obj: m[n] }); });
        }
    });
    return out;
}
function scanDb(db) {
    const ifs = (db && db.interfaces) || {};
    const ids = (db && db.instanceIDs) || {};
    const keys = Object.keys(ifs);
    const found = TARGETS.map(function (t) {
        const name = keys.filter(function (k) { return t.rx.test(k); }).sort()[0] || null;
        if (!name) return { key: t.key, label: t.label, name: null, instances: [], members: [] };
        let def = ifs[name] || {};
        let members = membersOf(def);
        let extendsName = def.extends || null;
        if (extendsName && ifs[extendsName]) {
            membersOf(ifs[extendsName]).forEach(function (m) {
                if (!members.some(function (x) { return x.kind === m.kind && x.name === m.name; })) {
                    members.push({ kind: m.kind, name: m.name + '^', obj: m.obj });
                }
            });
        }
        return {
            key: t.key, label: t.label, name: name, extendsName: extendsName,
            instances: Object.keys(ids[name] || {}), members: members, raw: def
        };
    });
    return { totalInterfaces: keys.length, found: found };
}
function scan(log) {
    let db;
    try { db = JSON.parse(fs.readFileSync(CATALOG, 'utf8')); }
    catch (e) { return { error: 'Cannot read catalog: ' + String(e && e.message || e), found: [] }; }
    const data = scanDb(db);
    data.found.forEach(function (f) {
        try {
            log.info('hello probe v5 ' + f.key + ' ' + (f.name || 'NOT FOUND') +
                ' inst=' + f.instances.join(',') + ' members=' +
                f.members.map(function (m) { return memberDetail(m.kind, m.name, m.obj); }).join(' | '));
            if (f.raw) {
                const raw = JSON.stringify(f.raw);
                for (let i = 0; i < raw.length; i += 1500) {
                    log.info('hello probe v5 raw ' + f.key + ' ' + i + ' ' + raw.slice(i, i + 1500));
                }
            }
        } catch (e) {}
    });
    return data;
}
// Summarize a live call result for the screen; full JSON goes to the log.
function summarizeLive(value) {
    const lines = [];
    let count = null, first = null;
    function hunt(v, depth) {
        if (count != null || !v || typeof v !== 'object' || depth > 4) return;
        if (Array.isArray(v)) { count = v.length; first = v[0]; return; }
        Object.keys(v).forEach(function (k) { hunt(v[k], depth + 1); });
    }
    hunt(value, 0);
    if (count != null) lines.push('count=' + count);
    let json;
    try { json = JSON.stringify(value); } catch (e) { json = String(value); }
    if (json === undefined) json = String(value);
    wrap(json, 92, 4).forEach(function (l) { lines.push(l); });
    return lines;
}
// Pure layout, one page, guaranteed within 1200x520.
function layout(data, live, page) {
    const items = [];
    const W = 1200, H = 520;
    function add(text, x, y, size, color, bold) {
        items.push({ text: String(text), x: x, y: Math.min(y, H - 6), size: size, color: color, bold: !!bold });
    }
    add('HELLO PROBE v5  page ' + page + '/2', 20, 40, 32, '#ffffff', true);
    add(page === 1 ? 'Photo this, then NEXT PAGE + photo again.' : 'Photo this page too. BACK PAGE returns.',
        470, 40, 20, '#8fd3ff');
    if (data.error) {
        wrap(data.error, 90, 4).forEach(function (l, i) { add(l, 20, 90 + i * 26, 22, '#ff8080'); });
        return items;
    }
    let y = 72;
    if (page === 1) {
        add('LIVE TEST: ' + LIVE_METHOD + '() on EWSMessageService/' + LIVE_INST + '  (read only)', 20, y, 21, '#2ea6ff', true);
        y += 26;
        const liveLines = live.lines && live.lines.length ? live.lines : ['not run yet'];
        liveLines.slice(0, 6).forEach(function (l) {
            add(trunc(l, 108), 20, y, 19, live.ok ? '#9fe8a9' : '#ffd27f');
            y += 23;
        });
        y += 6;
    }
    const sections = page === 1 ? [data.found[0]] : [data.found[1], data.found[2], data.found[3]];
    // Build member lines first, shrink font until the page fits.
    function build(size) {
        const lh = size + 4;
        const chars = Math.floor(1160 / (size * 0.54));
        const rows = [];
        sections.forEach(function (f) {
            rows.push({ text: f.label + '  inst=' + (f.instances.join(',') || '?') +
                '  members=' + f.members.length, head: true });
            rows.push({ text: f.name || 'NOT FOUND in catalog', sub: true });
            if (f.extendsName) rows.push({ text: 'extends ' + f.extendsName, sub: true });
            f.members.forEach(function (m) {
                wrap(memberDetail(m.kind, m.name, m.obj), chars, 2).forEach(function (l, i) {
                    rows.push({ text: (i ? '    ' : '  ') + l });
                });
            });
            if (!f.members.length) rows.push({ text: '  no members listed' });
        });
        return { rows: rows, lh: lh };
    }
    let size = 19, built = build(size);
    while (size > 12 && y + built.rows.length * built.lh > H - 8) { size--; built = build(size); }
    const maxRows = Math.floor((H - 8 - y) / built.lh);
    let rows = built.rows;
    if (rows.length > maxRows) {
        rows = rows.slice(0, Math.max(1, maxRows - 1));
        rows.push({ text: '… +' + (built.rows.length - rows.length) + ' more lines in log (full dump logged)', sub: true });
    }
    rows.forEach(function (r) {
        y += built.lh;
        add(r.text, 20, y, r.head ? size + 2 : size, r.head ? '#2ea6ff' : r.sub ? '#8fd3ff' : '#ffffff', r.head);
    });
    return items;
}

if (mgu && Canvas) {
    mgu.run({
        async start(ctx) {
            const log = ctx.log;
            log.info('hello probe v5 starting');
            let data;
            try { data = scan(log); }
            catch (e) { data = { error: 'Scan failed: ' + String(e && e.message || e), found: [] }; }
            let page = 1, dirty = true;
            const live = { ok: false, lines: ['running ' + LIVE_METHOD + '() …'] };
            async function runLive() {
                live.lines = ['running ' + LIVE_METHOD + '() …'];
                dirty = true;
                const t0 = Date.now();
                try {
                    const p = await ctx.signals.proxy(LIVE_IFACE, LIVE_INST);
                    const avail = p && p.isAvailable ? !!p.isAvailable() : null;
                    const value = await ctx.signals.call(p, LIVE_METHOD, {}, 6000);
                    live.ok = true;
                    live.lines = ['OK in ' + (Date.now() - t0) + 'ms, provider available=' + avail +
                        ', ' + new Date().toTimeString().slice(0, 8)]
                        .concat(summarizeLive(value));
                    try {
                        const raw = JSON.stringify(value);
                        for (let i = 0; i < String(raw).length; i += 1500) {
                            log.info('hello probe v5 live ' + i + ' ' + String(raw).slice(i, i + 1500));
                        }
                    } catch (e) {}
                } catch (e) {
                    live.ok = false;
                    live.lines = ['FAILED in ' + (Date.now() - t0) + 'ms: ' + String(e && e.message || e),
                        'Blocker shown, not guessed. Member details below decide v6.'];
                    try { log.info('hello probe v5 live failed ' + live.lines[0]); } catch (err) {}
                }
                dirty = true;
            }
            function draw() {
                const cv = new Canvas(1200, 520);
                cv.clear('#000000');
                cv.fillRect(0, 0, 1200, 8, '#2ea6ff');
                layout(data, live, page).forEach(function (it) {
                    cv.text(it.text, it.x, it.y, it.size, it.color, { font: it.bold ? 'bold' : 'label', literal: true });
                });
                return cv;
            }
            ctx.loop('MAIN', 2, async () => {
                if (!dirty) return;
                dirty = false;
                await ctx.ui.image('MAIN_GFX', draw());
            });
            ctx.ui.onClick('BTN_NEXT', () => { page = page === 1 ? 2 : 1; dirty = true; });
            ctx.ui.onClick('BTN_OK', () => { runLive(); });
            runLive();
        }
    });
}
if (typeof module !== 'undefined') module.exports = { scanDb, layout, memberDetail, summarizeLive, wrap };
