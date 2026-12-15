'use strict';
/* Hello Probe v6: messages only, straight to showing actual texts.
   v5 result Dec 15 2026: EWS getAllMessages FAILED service unavailable.
   messaging.Message inst=1 is the phone SMS path: fields
   outboxState/recentEMailRecipients/recentSMSRecipients all carry getter
   and notifier ids in the catalog photo, queryMessages methodId=6
   reliable, messageChangeEvent eventId=32772.
   v6 declares queryMessages + messageChangeEvent broadcast + the three
   fields rs (getter/notifier proven in v5 photo), calls queryMessages
   read only, watches recentSMSRecipients, listens messageChangeEvent,
   and shows sender/body/time if returned, else exact error/shape.
   Page 2: raw catalog defs for messaging.Message + messagingtypes
   interfaces + EWS availability, so one photo set decides next step.
   Never send/delete/mark read. No cluster, no radio art. */
const fs = require('fs');
let mgu = null, Canvas = null;
try { mgu = require('./kit/mgu'); Canvas = require('./kit/canvas').Canvas; } catch (e) { /* local test */ }

const CATALOG = '/etc/oap/someip/someip-interfaces.json';
const MSG_IFACE = 'de.bmw.infotainment.connectivity.messaging.Message';
const MSG_INST = '1';
const EWS_IFACE = 'de.bmw.infotainment.ews.messageservice.EWSMessageService';
const EWS_INST = 'MessageService_1';
// Best evidenced first: catalog shows no argument metadata for
// queryMessages, so {} first. Fallbacks only if the call itself fails
// with an argument shaped error, never on service unavailable.
const QUERY_ATTEMPTS = [
    { label: 'queryMessages({})', args: {} },
    { label: 'queryMessages({maxCount:20})', args: { maxCount: 20 } },
    { label: 'queryMessages({limit:20})', args: { limit: 20 } }
];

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
function jsonOf(v) {
    try { const s = JSON.stringify(v); return s === undefined ? String(v) : s; }
    catch (e) { return String(v); }
}
// Pull human message rows out of whatever shape queryMessages returns.
const BODY_KEYS = ['body', 'text', 'messageText', 'content', 'messageBody', 'subject', 'preview'];
const FROM_KEYS = ['sender', 'from', 'address', 'phoneNumber', 'number', 'contactName', 'name', 'senderName'];
const TIME_KEYS = ['timestamp', 'time', 'date', 'receivedAt', 'creationTime', 'messageTime'];
function pick(obj, keys) {
    for (let i = 0; i < keys.length; i++) {
        const v = obj[keys[i]];
        if (v != null && v !== '' && typeof v !== 'object') return String(v);
        if (v && typeof v === 'object') {
            const inner = pick(v, ['name', 'address', 'number', 'value', 'text']);
            if (inner) return inner;
        }
    }
    return '';
}
function extractMessages(value) {
    const rows = [];
    const seen = new Set();
    function walk(v, depth) {
        if (!v || typeof v !== 'object' || depth > 6 || rows.length >= 8) return;
        if (Array.isArray(v)) { v.forEach(function (x) { walk(x, depth + 1); }); return; }
        const body = pick(v, BODY_KEYS);
        const from = pick(v, FROM_KEYS);
        const time = pick(v, TIME_KEYS);
        if ((body || from) && (body.length > 1 || from.length > 1)) {
            const key = from + '|' + body + '|' + time;
            if (!seen.has(key)) {
                seen.add(key);
                rows.push({ from: from, body: body, time: time });
            }
        }
        Object.keys(v).forEach(function (k) { walk(v[k], depth + 1); });
    }
    walk(value, 0);
    return rows;
}
function shapeSummary(value) {
    if (value == null) return 'result: ' + String(value);
    if (Array.isArray(value)) return 'result: array count=' + value.length;
    if (typeof value === 'object') {
        const parts = Object.keys(value).slice(0, 10).map(function (k) {
            const v = value[k];
            return k + (Array.isArray(v) ? '[' + v.length + ']' : ':' + typeof v);
        });
        return 'result keys: ' + (parts.join(' ') || '(empty object)');
    }
    return 'result: ' + typeof value + ' ' + trunc(String(value), 60);
}
function fieldSummary(label, value) {
    if (value === undefined) return label + ': waiting';
    const rows = extractMessages(value);
    if (rows.length) {
        return label + ': ' + rows.slice(0, 3).map(function (r) {
            return trunc([r.from, r.body].filter(Boolean).join(' '), 44);
        }).join(' | ');
    }
    return label + ': ' + trunc(jsonOf(value), 96);
}
function scanCatalog(log) {
    let db;
    try { db = JSON.parse(fs.readFileSync(CATALOG, 'utf8')); }
    catch (e) { return { error: 'Cannot read catalog: ' + String(e && e.message || e), lines: [] }; }
    const ifs = db.interfaces || {};
    const lines = [];
    const msgDef = ifs[MSG_IFACE];
    lines.push(MSG_IFACE + (msgDef ? '' : ' NOT FOUND'));
    if (msgDef) wrap('raw ' + jsonOf(msgDef), 104, 6).forEach(function (l) { lines.push(l); });
    const typeNames = Object.keys(ifs).filter(function (k) {
        return /messagingtypes|connectivity\.messaging/.test(k) && k !== MSG_IFACE;
    }).sort();
    lines.push('messaging type interfaces: ' + typeNames.length);
    typeNames.slice(0, 14).forEach(function (k) {
        const def = ifs[k] || {};
        const members = [];
        ['fields', 'methods', 'events', 'attributes', 'broadcasts'].forEach(function (kind) {
            const m = def[kind];
            if (!m) return;
            const names = Array.isArray(m)
                ? m.map(function (e) { return e && e.name ? e.name : String(e); })
                : Object.keys(m);
            names.forEach(function (n) { members.push(n); });
        });
        lines.push(trunc(k.replace('de.bmw.infotainment.connectivity.', ''), 58) +
            (members.length ? ' : ' + trunc(members.join(','), 44) : ''));
    });
    if (typeNames.length > 14) lines.push('… +' + (typeNames.length - 14) + ' more type interfaces in log');
    try {
        log.info('hello probe v6 catalog msg raw ' + jsonOf(msgDef || null));
        typeNames.forEach(function (k) {
            log.info('hello probe v6 type ' + k + ' ' + trunc(jsonOf(ifs[k]), 1400));
        });
    } catch (e) {}
    return { lines: lines };
}
function layout(state, page) {
    const items = [];
    const W = 1200, H = 520;
    function add(text, x, y, size, color, bold) {
        items.push({ text: String(text), x: x, y: Math.min(y, H - 6), size: size, color: color, bold: !!bold });
    }
    add('HELLO PROBE v6  page ' + page + '/2', 20, 40, 32, '#ffffff', true);
    add(page === 1 ? 'Photo this page. NEXT PAGE only if asked.' : 'Catalog details. BACK PAGE returns.',
        500, 40, 20, '#8fd3ff');
    let y = 74;
    function line(text, size, color, bold) {
        y += size + 6;
        add(trunc(text, Math.floor(1160 / (size * 0.54))), 20, y, size, color || '#ffffff', bold);
    }
    if (page === 1) {
        line('TEXTS IN APP TEST  messaging.Message queryMessages  read only', 22, '#2ea6ff', true);
        line('provider available=' + state.available + '  ' + state.status, 19, '#8fd3ff');
        state.queryLines.slice(0, 11).forEach(function (l) {
            line(l, 20, state.queryOk ? '#9fe8a9' : '#ffd27f');
        });
        y += 4;
        line(fieldSummary('recentSMSRecipients', state.fields.recentSMSRecipients), 19, '#ffffff');
        line(fieldSummary('recentEMailRecipients', state.fields.recentEMailRecipients), 19, '#cccccc');
        line(fieldSummary('outboxState', state.fields.outboxState), 19, '#cccccc');
        line(state.eventLine, 19, '#8fd3ff');
    } else {
        line('EWS provider available=' + state.ewsAvailable + '  (v5 getAllMessages: service unavailable)', 19, '#8fd3ff');
        if (state.catalogError) line(state.catalogError, 19, '#ff8080');
        state.catalogLines.slice(0, 16).forEach(function (l) { line(l, 17, '#ffffff'); });
    }
    return items;
}

if (mgu && Canvas) {
    mgu.run({
        async start(ctx) {
            const log = ctx.log;
            log.info('hello probe v6 starting');
            const catalog = scanCatalog(log);
            const state = {
                available: 'unknown', status: 'starting',
                queryOk: false, queryLines: ['queryMessages not run yet'],
                fields: {}, eventLine: 'messageChangeEvent: waiting',
                ewsAvailable: 'unknown',
                catalogLines: catalog.lines || [], catalogError: catalog.error || null
            };
            let page = 1, dirty = true, proxy = null, querying = false;
            function logJson(tag, value) {
                try {
                    const raw = jsonOf(value);
                    for (let i = 0; i < raw.length; i += 1400) {
                        log.info('hello probe v6 ' + tag + ' ' + i + ' ' + raw.slice(i, i + 1400));
                    }
                } catch (e) {}
            }
            async function runQuery() {
                if (querying) return;
                querying = true;
                state.status = 'querying ' + new Date().toTimeString().slice(0, 8);
                state.queryLines = ['running queryMessages …'];
                dirty = true;
                try {
                    if (!proxy) proxy = await ctx.signals.proxy(MSG_IFACE, MSG_INST);
                    state.available = proxy && proxy.isAvailable ? !!proxy.isAvailable() : 'unknown';
                    const attemptLines = [];
                    for (let i = 0; i < QUERY_ATTEMPTS.length; i++) {
                        const a = QUERY_ATTEMPTS[i];
                        const t0 = Date.now();
                        try {
                            const value = await ctx.signals.call(proxy, 'queryMessages', a.args, 5000);
                            const raw = jsonOf(value);
                            logJson('query ' + a.label, value);
                            if (/error|fail|not.?accepted|invalid|unavailable/i.test(raw) &&
                                extractMessages(value).length === 0 && i < QUERY_ATTEMPTS.length - 1 &&
                                !/unavailable/i.test(raw)) {
                                attemptLines.push(a.label + ' -> ' + trunc(raw, 84));
                                continue;
                            }
                            state.queryOk = true;
                            const rows = extractMessages(value);
                            state.queryLines = attemptLines.concat([
                                a.label + ' OK in ' + (Date.now() - t0) + 'ms  ' + shapeSummary(value)
                            ]);
                            if (rows.length) {
                                rows.slice(0, 6).forEach(function (r) {
                                    state.queryLines.push(trunc(
                                        [r.time, r.from, r.body].filter(Boolean).join('  '), 104));
                                });
                            } else {
                                wrap(raw, 104, 5).forEach(function (l) { state.queryLines.push(l); });
                                if (raw === '{}' || raw === '[]' || /count.?0|empty/i.test(raw)) {
                                    state.queryLines.push('No texts returned. iDrive may hold none on CarPlay.');
                                }
                            }
                            break;
                        } catch (e) {
                            const msg = String(e && e.message || e);
                            attemptLines.push(a.label + ' FAILED ' + (Date.now() - t0) + 'ms: ' + trunc(msg, 76));
                            log.info('hello probe v6 query failed ' + a.label + ' ' + msg);
                            if (/unavailable|not available|no provider/i.test(msg)) break;
                            if (i === QUERY_ATTEMPTS.length - 1) {
                                state.queryOk = false;
                                state.queryLines = attemptLines;
                            }
                        }
                    }
                    if (!state.queryOk && state.queryLines[0] === 'running queryMessages …') {
                        state.queryLines = attemptLines;
                    }
                } catch (e) {
                    state.queryOk = false;
                    state.queryLines = ['proxy FAILED: ' + trunc(String(e && e.message || e), 96)];
                    log.info('hello probe v6 proxy failed ' + String(e && e.message || e));
                }
                state.status = 'done ' + new Date().toTimeString().slice(0, 8);
                querying = false;
                dirty = true;
            }
            // Watch the three proven getter/notifier fields.
            try {
                const handlers = {};
                ['recentSMSRecipients', 'recentEMailRecipients', 'outboxState'].forEach(function (f) {
                    handlers[f] = function (v) {
                        state.fields[f] = v;
                        logJson('field ' + f, v);
                        dirty = true;
                    };
                });
                const sub = await ctx.signals.watch(MSG_IFACE, MSG_INST, handlers, log);
                if (sub) {
                    if (sub.proxy) proxy = sub.proxy;
                    state.available = !!sub.available;
                    if (sub.error) state.status = 'watch error ' + trunc(sub.error, 60);
                }
            } catch (e) {
                state.status = 'watch FAILED ' + trunc(String(e && e.message || e), 60);
            }
            try {
                if (!proxy) proxy = await ctx.signals.proxy(MSG_IFACE, MSG_INST);
                await ctx.signals.on(proxy, 'messageChangeEvent', function (v) {
                    state.eventLine = 'messageChangeEvent ' + new Date().toTimeString().slice(0, 8) +
                        ': ' + trunc(jsonOf(v), 82);
                    logJson('event messageChangeEvent', v);
                    dirty = true;
                    runQuery();
                }, log);
                if (ctx.signals.onAvailable) {
                    await ctx.signals.onAvailable(proxy, function (a) {
                        state.available = !!a;
                        dirty = true;
                    });
                }
                state.available = proxy && proxy.isAvailable ? !!proxy.isAvailable() : state.available;
            } catch (e) {
                state.eventLine = 'messageChangeEvent subscribe FAILED: ' + trunc(String(e && e.message || e), 70);
            }
            try {
                const ews = await ctx.signals.proxy(EWS_IFACE, EWS_INST);
                state.ewsAvailable = ews && ews.isAvailable ? !!ews.isAvailable() : 'unknown';
                if (ctx.signals.onAvailable) {
                    await ctx.signals.onAvailable(ews, function (a) {
                        state.ewsAvailable = !!a;
                        dirty = true;
                    });
                }
            } catch (e) {
                state.ewsAvailable = 'proxy failed';
            }
            function draw() {
                const cv = new Canvas(1200, 520);
                cv.clear('#000000');
                cv.fillRect(0, 0, 1200, 8, '#2ea6ff');
                layout(state, page).forEach(function (it) {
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
            ctx.ui.onClick('BTN_OK', () => { runQuery(); });
            setTimeout(runQuery, 900);
        }
    });
}
if (typeof module !== 'undefined') {
    module.exports = { layout, extractMessages, shapeSummary, fieldSummary, wrap };
}
