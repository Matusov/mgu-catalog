'use strict';
/* BMW Messages (formerly Hello Probe) v8: page 1 last 5 messages from Mac mini relay (who/what/when),
   page 2 native queryMessages test kept from v7.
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
const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
// Relay: LAN first (pairing + fetch at home), Funnel HTTPS anywhere.
// Token is paired over home LAN once and stored in app settings;
// it is never in this repo or package.
const RELAY_LAN = 'http://192.168.1.177:8791';
const RELAY_FUNNEL = 'https://alexs-mac-mini.tail079e4.ts.net/bmwmsg';
function relayLookup(host, options, cb) {
    if (typeof options === 'function') { cb = options; options = {}; }
    if (net.isIP(host)) return cb(null, host, net.isIP(host));
    let servers = [];
    try {
        const lease = JSON.parse(fs.readFileSync('/run/mgu-uplink/lease.json', 'utf8'));
        servers = (lease.dns || []).filter(function (x) { return net.isIPv4(x); });
    } catch (e) {}
    if (!servers.length) return dns.lookup(host, { family: 4 }, cb);
    const r = new dns.Resolver();
    r.setServers(servers);
    r.resolve4(host, function (err, addrs) {
        if (err || !addrs || !addrs.length) return cb(err || new Error('no address for ' + host));
        cb(null, addrs[0], 4);
    });
}
function relayGet(base, path, token, timeoutMs) {
    return new Promise(function (resolve, reject) {
        // Car JS runtime has no URL global (v8.0.0 error Dec 15 2026).
        const m = /^(https?):\/\/([^\/:?#]+)(?::(\d+))?([^?#]*)(?:\?([^#]*))?/.exec(base + path);
        if (!m) return reject(new Error('bad relay address'));
        const isHttps = m[1] === 'https';
        const lib = isHttps ? https : http;
        const req = lib.request({
            method: 'GET', host: m[2], port: Number(m[3]) || (isHttps ? 443 : 80),
            path: (m[4] || '/') + (m[5] ? '?' + m[5] : ''), lookup: relayLookup,
            headers: token ? { Authorization: 'Bearer ' + token } : {}
        }, function (res) {
            let buf = '';
            res.setEncoding('utf8');
            res.on('data', function (d) { buf += d; if (buf.length > 65536) req.abort(); });
            res.on('end', function () {
                let v = null;
                try { v = JSON.parse(buf); } catch (e) {}
                if (res.statusCode >= 200 && res.statusCode < 300 && v) resolve(v);
                else reject(new Error('HTTP ' + res.statusCode + ' ' + trunc(buf, 60)));
            });
        });
        const tmo = timeoutMs || 8000;
        req.setTimeout(tmo, function () { req.abort(); reject(new Error('timeout ' + Math.round(tmo / 1000) + 's')); });
        req.on('error', reject);
        req.end();
    });
}
function fmtWhen(epoch) {
    const d = new Date(epoch * 1000);
    const now = new Date();
    const hm = d.toTimeString().slice(0, 5);
    return d.toDateString() === now.toDateString() ? hm
        : (d.getMonth() + 1) + '/' + d.getDate() + ' ' + hm;
}
let mgu = null, Canvas = null, pngDecode = null;
try { mgu = require('./kit/mgu'); Canvas = require('./kit/canvas').Canvas; pngDecode = require('./kit/png').decode; } catch (e) { /* local test */ }
let bgImage = null;
try { if (pngDecode) bgImage = pngDecode(Buffer.from(require('./bg'), 'base64')); } catch (e) { bgImage = null; }

const CATALOG = '/etc/oap/someip/someip-interfaces.json';
const MSG_IFACE = 'de.bmw.infotainment.connectivity.messaging.Message';
const MSG_INST = '1';
const EWS_IFACE = 'de.bmw.infotainment.ews.messageservice.EWSMessageService';
const EWS_INST = 'MessageService_1';
// v6 proved queryMessages takes a struct of exactly 5 members:
// {} -> 0 members when 5 expected, {maxCount:20} -> 1 when 5 expected.
// v7 reads the method input spec from the car catalog at runtime and
// builds the 5 member argument from field names and types.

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

// --- queryMessages input spec, read from the car at runtime ---
function memberList(spec) {
    if (!spec || typeof spec !== 'object') return [];
    const raw = spec.inputs || spec.input || spec.params || spec.parameters ||
        spec.members || spec.fields || spec.arguments || spec.args;
    if (Array.isArray(raw)) return raw.map(function (e, i) {
        return (e && typeof e === 'object') ? Object.assign({ name: e.name || ('arg' + i) }, e)
            : { name: String(e) };
    });
    if (raw && typeof raw === 'object') return Object.keys(raw).map(function (k) {
        const v = raw[k];
        return (v && typeof v === 'object') ? Object.assign({ name: k }, v) : { name: k, type: v };
    });
    return [];
}
function findMethodSpec(db, cfg) {
    const sources = [];
    if (cfg) sources.push(['app config', cfg]);
    const def = db && db.interfaces && db.interfaces[MSG_IFACE];
    if (def) sources.push(['master catalog', def]);
    for (let i = 0; i < sources.length; i++) {
        const d = sources[i][1];
        const m = d.methods && (Array.isArray(d.methods)
            ? d.methods.find(function (e) { return e && e.name === 'queryMessages'; })
            : d.methods.queryMessages);
        if (m && memberList(m).length) return { source: sources[i][0], spec: m, inputs: memberList(m) };
        if (m && !sources.methodOnly) sources.methodOnly = { source: sources[i][0], spec: m, inputs: [] };
    }
    return sources.methodOnly || null;
}
function resolveType(db, ref, depth) {
    if (!ref || depth > 4 || !db) return null;
    const pools = [db.interfaces, db.types, db.dataTypes, db.datatypes, db.structs, db];
    for (let i = 0; i < pools.length; i++) {
        if (pools[i] && pools[i][ref] && typeof pools[i][ref] === 'object') return pools[i][ref];
    }
    const short = String(ref).split('.').pop();
    const keys = Object.keys(db.interfaces || {});
    for (let i = 0; i < keys.length; i++) {
        if (keys[i].split('.').pop() === short) return db.interfaces[keys[i]];
    }
    return null;
}
function defaultValue(db, member, depth) {
    depth = depth || 0;
    const name = String(member.name || '');
    const ref = member.dataRef || member.typeRef || member.ref || '';
    const type = String(member.type || member.dataType || ref || '').toLowerCase();
    const resolved = resolveType(db, ref || member.type, depth);
    const nested = memberList(member).length ? memberList(member)
        : (resolved ? memberList(resolved) : []);
    if (/list|array|vector|set/.test(type) || member.isArray || member.array) return [];
    if (nested.length && depth < 3 && !/string|int|bool|float|double|enum/.test(type)) {
        const obj = {};
        nested.forEach(function (m) { obj[m.name] = defaultValue(db, m, depth + 1); });
        return obj;
    }
    if (/bool/.test(type)) return false;
    if (/string|char|text|name|address|number$|phone/.test(type) && !/int|uint|long|short|byte/.test(type)) return '';
    if (/float|double/.test(type)) return 0;
    if (/enum/.test(type) || (resolved && (resolved.values || resolved.enumerators))) {
        const vals = (resolved && (resolved.values || resolved.enumerators)) || member.values || [];
        const first = Array.isArray(vals) ? vals[0] : Object.keys(vals)[0];
        if (first && typeof first === 'object') return first.value != null ? first.value : 0;
        return first != null && !isNaN(Number(first)) ? Number(first) : 0;
    }
    // numeric and unknown: count like fields ask for a page of texts
    if (/count|limit|max|size|amount|quantity|num/.test(name.toLowerCase())) return 20;
    return 0;
}
function buildQuery(db, cfg) {
    const found = findMethodSpec(db, cfg);
    if (!found || !found.inputs.length) {
        return { found: found, args: null, specLines: [
            'queryMessages input spec: NOT FOUND in ' + (found ? found.source : 'catalog or app config'),
            'v6 error said exactly 5 members expected. Raw method logged.'
        ] };
    }
    const args = {};
    const specLines = ['queryMessages inputs (' + found.inputs.length + ') from ' + found.source + ':'];
    found.inputs.forEach(function (m) {
        args[m.name] = defaultValue(db, m, 0);
        specLines.push('  ' + m.name + ' : ' +
            trunc(String(m.dataRef || m.type || m.dataType || '?'), 52) +
            ' = ' + trunc(jsonOf(args[m.name]), 34));
    });
    return { found: found, args: args, specLines: specLines };
}
function queryVariants(args) {
    // Evidenced variants only: the spec built object, then the same with
    // count like numbers zeroed (some services read 0 as all), then with
    // enum like small ints bumped to 1 if the first two are rejected.
    const out = [{ label: 'queryMessages(spec)', args: args }];
    const zeroed = JSON.parse(JSON.stringify(args));
    let changed = false;
    Object.keys(zeroed).forEach(function (k) {
        if (/count|limit|max|size/i.test(k) && zeroed[k] === 20) { zeroed[k] = 0; changed = true; }
    });
    if (changed) out.push({ label: 'queryMessages(spec count=0)', args: zeroed });
    const bumped = JSON.parse(JSON.stringify(args));
    changed = false;
    Object.keys(bumped).forEach(function (k) {
        if (/type|filter|mode|kind|category|folder|source/i.test(k) && bumped[k] === 0) {
            bumped[k] = 1; changed = true;
        }
    });
    if (changed) out.push({ label: 'queryMessages(spec type=1)', args: bumped });
    return out;
}
function scanCatalog(log) {
    let db;
    try { db = JSON.parse(fs.readFileSync(CATALOG, 'utf8')); }
    catch (e) { return { error: 'Cannot read catalog: ' + String(e && e.message || e), lines: [], db: null }; }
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
        log.info('hello probe v8 catalog msg raw ' + jsonOf(msgDef || null));
        typeNames.forEach(function (k) {
            log.info('hello probe v8 type ' + k + ' ' + trunc(jsonOf(ifs[k]), 1400));
        });
    } catch (e) {}
    return { lines: lines, db: db };
}
function layout(state, page) {
    const items = [];
    const W = 1200, H = 520;
    function add(text, x, y, size, color, bold) {
        items.push({ text: String(text), x: x, y: Math.min(y, H - 6), size: size, color: color, bold: !!bold });
    }
    add('MESSAGES v8  page ' + page + '/2', 20, 40, 32, '#ffffff', true);
    add(page === 1 ? 'Last 5 from Mac mini. REFRESH updates.' : 'Native iDrive test. BACK returns.',
        500, 40, 20, '#8fd3ff');
    let y = 74;
    function line(text, size, color, bold) {
        y += size + 6;
        add(trunc(text, Math.floor(1160 / (size * 0.54))), 20, y, size, color || '#ffffff', bold);
    }
    if (page === 1) {
        line('LAST 5 MESSAGES  ' + state.relayStatus, 22, '#2ea6ff', true);
        if (state.relayError) wrap(state.relayError, 104, 3).forEach(function (l) { line(l, 20, '#ffd27f'); });
        (state.relayMessages || []).slice(0, 5).forEach(function (m) {
            line(fmtWhen(m.when) + '  ' + trunc(m.who, 34) + '  [' + (m.service || '') + ']', 20, '#8fd3ff', true);
            wrap(m.what, 76, 2).forEach(function (l) { line('   ' + l, 21, '#ffffff'); });
        });
        if (!state.relayMessages || !state.relayMessages.length) {
            if (!state.relayError) line('Loading…', 21, '#ffffff');
        }
    } else {
        line('NATIVE queryMessages  provider available=' + state.available + '  ' + state.status, 20, '#2ea6ff', true);
        state.queryLines.slice(0, 8).forEach(function (l) {
            line(l, 19, state.queryOk ? '#9fe8a9' : '#ffd27f');
        });
        line('EWS provider available=' + state.ewsAvailable + '  (v5 getAllMessages: service unavailable)', 19, '#8fd3ff');
        if (state.catalogError) line(state.catalogError, 19, '#ff8080');
        state.specLines.concat(state.catalogLines).slice(0, 16).forEach(function (l) { line(l, 17, '#ffffff'); });
    }
    return items;
}

if (mgu && Canvas) {
    mgu.run({
        async start(ctx) {
            const log = ctx.log;
            log.info('hello probe v8.6 split view starting');
            const catalog = scanCatalog(log);
            const state = {
                available: 'unknown', status: 'starting',
                queryOk: false, queryLines: ['queryMessages not run yet'],
                fields: {}, eventLine: 'messageChangeEvent: waiting',
                ewsAvailable: 'unknown',
                catalogLines: catalog.lines || [], catalogError: catalog.error || null,
                specLines: ['queryMessages input spec: reading'], queryArgs: null,
                relayMessages: [], conversations: [], weather: null, relayStatus: 'starting', relayError: null, relayOk: false
            };
            let page = 1, dirty = true, proxy = null, querying = false;
            let selected = 0, openThread = false;
            function logJson(tag, value) {
                try {
                    const raw = jsonOf(value);
                    for (let i = 0; i < raw.length; i += 1400) {
                        log.info('hello probe v8 ' + tag + ' ' + i + ' ' + raw.slice(i, i + 1400));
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
                    let cfg = null;
                    try { cfg = ctx.signals.loadConfig(MSG_IFACE); } catch (e) {}
                    const built = buildQuery(catalog.db, cfg);
                    state.specLines = built.specLines;
                    logJson('query spec', built.found && built.found.spec);
                    logJson('query args', built.args);
                    if (!built.args) {
                        state.queryOk = false;
                        state.queryLines = built.specLines.concat(['Photo page 2 for the spec.']);
                        state.status = 'done ' + new Date().toTimeString().slice(0, 8);
                        querying = false; dirty = true; return;
                    }
                    attemptLines.push('args ' + trunc(jsonOf(built.args), 92));
                    const attempts = queryVariants(built.args);
                    for (let i = 0; i < attempts.length; i++) {
                        const a = attempts[i];
                        const t0 = Date.now();
                        try {
                            const value = await ctx.signals.call(proxy, 'queryMessages', a.args, 5000);
                            const raw = jsonOf(value);
                            logJson('query ' + a.label, value);
                            if (/error|fail|not.?accepted|invalid|unavailable/i.test(raw) &&
                                extractMessages(value).length === 0 && i < attempts.length - 1 &&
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
                            log.info('hello probe v8 query failed ' + a.label + ' ' + msg);
                            if (/unavailable|not available|no provider/i.test(msg)) break;
                            if (i === attempts.length - 1) {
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
                    log.info('hello probe v8 proxy failed ' + String(e && e.message || e));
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
            let relayBusy = false;
            async function fetchRelay() {
                if (relayBusy) return;
                relayBusy = true;
                try {
                    let token = null;
                    try { token = ctx.settings.get('relayToken'); } catch (e) {}
                    state.paired = !!token;
                    if (!token) {
                        const pair = await relayGet(RELAY_LAN, '/pair', null, 2500);
                        token = pair.token;
                        try { ctx.settings.set('relayToken', token); } catch (e) {}
                        // verify persistence (data/settings.json survives updates)
                        try { state.paired = ctx.settings.get('relayToken') === token; } catch (e) { state.paired = false; }
                        if (!state.paired) log.info('bmw messages token persist check failed');
                    }
                    let data = null, via = 'internet', lastErr = null;
                    try { data = await relayGet(RELAY_FUNNEL, '/messages', token); }
                    catch (e) {
                        lastErr = e;
                        try { data = await relayGet(RELAY_LAN, '/messages', token, 2500); via = 'home LAN'; }
                        catch (e2) { lastErr = e2; }
                    }
                    if (!data) throw lastErr || new Error('relay unreachable');
                    state.relayMessages = data.messages || [];
                    state.conversations = data.conversations || [];
                    if (!state.conversations.length && state.relayMessages.length) {
                        // Older relay without conversations: group last messages by person.
                        const byWho = {};
                        state.relayMessages.slice().reverse().forEach(function (m) {
                            const who = m.from_me ? 'Me' : (m.who || 'Unknown');
                            if (!byWho[who]) byWho[who] = { who: who, service: m.service || '', messages: [] };
                            byWho[who].messages.push(m);
                        });
                        state.conversations = Object.keys(byWho).map(function (k) {
                            const c = byWho[k], last = c.messages[c.messages.length - 1];
                            c.preview = last.what; c.when = last.when; return c;
                        }).sort(function (a, b) { return b.when - a.when; });
                    }
                    state.weather = data.weather || null;
                    state.relayOk = true;
                    if (selected >= state.conversations.length) selected = 0;
                    state.relayError = null;
                    state.relayStatus = 'via ' + via + '  ' + new Date().toTimeString().slice(0, 8);
                } catch (e) {
                    state.relayError = state.paired
                        ? 'Relay: ' + trunc(String(e && e.message || e), 40) + '. Retrying.'
                        : 'Not paired yet. Park on home Wi-Fi, open once.';
                    state.relayOk = false;
                    state.relayStatus = 'error ' + new Date().toTimeString().slice(0, 8);
                    log.info('hello probe v8 relay failed ' + String(e && e.message || e));
                }
                relayBusy = false;
                dirty = true;
            }
            let FS = null;
            try { FS = require('./kit/fullscreen'); FS.setup(ctx); } catch (e) {}
            function draw() {
                const cv = ctx.canvas ? ctx.canvas(1600, 520) : new Canvas(1600, 520);
                const SX = 1600 / 1200;
                // Never mutate cv methods: ctx.canvas may return the same
                // object every frame, and re-wrapping text/fillRect each
                // poll compounded SX/font scale (8.6.0 grew every redraw
                // in car Dec 16). Local helpers only, idempotent render.
                const _text = cv.text.bind(cv), _fill = cv.fillRect.bind(cv);
                const _rr = cv.roundRect ? cv.roundRect.bind(cv) : null;
                const _sr = cv.strokeRoundRect ? cv.strokeRoundRect.bind(cv) : null;
                const _ci = cv.circle ? cv.circle.bind(cv) : null;
                const _gr = cv.gradientRect ? cv.gradientRect.bind(cv) : null;
                const scaled = {
                    text: function (s2, x, y, size, color, o) { _text(s2, x * SX, y, Math.round(size * 1.15), color, o); },
                    fillRect: function (x, y, w, h, c) { _fill(x * SX, y, w * SX, h, c); },
                    roundRect: _rr ? function (x, y, w, h, r, c) { _rr(x * SX, y, w * SX, h, r, c); } : null,
                    strokeRoundRect: _sr ? function (x, y, w, h, r, lw, c) { _sr(x * SX, y, w * SX, h, r, lw, c); } : null,
                    circle: _ci ? function (x, y, r, c) { _ci(x * SX, y, r, c); } : null,
                    gradientRect: _gr ? function (x, y, w, h, g) { _gr(x * SX, y, w * SX, h, g); } : null
                };
                function txt(s2, x, y, size, color, bold, align) {
                    scaled.text(String(s2), x, y, size, color,
                        { font: bold ? 'bold' : 'label', literal: true, align: align || 'left' });
                }
                function rr(x, y, w, h, r, color) {
                    if (scaled.roundRect) { try { scaled.roundRect(x, y, w, h, r, color); return; } catch (e) {} }
                    scaled.fillRect(x + r, y, w - 2 * r, h, color);
                    scaled.fillRect(x, y + r, w, h - 2 * r, color);
                }
                function stroke(x, y, w, h, r, color) {
                    if (scaled.strokeRoundRect) { try { scaled.strokeRoundRect(x, y, w, h, r, 1, color); } catch (e) {} }
                }
                function disc(cx, cy, r, color) {
                    if (scaled.circle) { try { scaled.circle(cx, cy, r, color); return; } catch (e) {} }
                    rr(cx - r, cy - r, 2 * r, 2 * r, r, color);
                }
                // v8.6 split view per Alex reference: teal/blue glass, no cabin, no widgets
                if (scaled.gradientRect) scaled.gradientRect(0, 0, 1200, 520, [[0, '#062a33'], [0.45, '#0a1e3f'], [1, '#123a6e']]);
                else scaled.fillRect(0, 0, 1200, 520, '#0a1e3f');
                scaled.fillRect(0, 0, 1200, 520, '#00000033');
                const now = new Date();
                const clock = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
                // top pills
                rr(18, 12, 164, 44, 22, '#ffffff22'); stroke(18, 12, 164, 44, 22, '#ffffff66');
                txt('⚙ Settings', 100, 41, 20, '#ffffff', true, 'center');
                rr(962, 12, 220, 44, 22, '#ffffff22'); stroke(962, 12, 220, 44, 22, '#ffffff66');
                txt(clock, 1006, 41, 20, '#ffffff', true, 'center');
                disc(1072, 34, 7, state.relayOk ? '#30d158' : '#ff453a');
                txt(state.relayOk ? 'Live' : 'Offline', 1118, 41, 20, '#ffffff', true, 'center');
                const convs = (state.conversations || []).slice(0, 5);
                // panels always both visible
                rr(18, 68, 452, 434, 28, '#ffffff1a'); stroke(18, 68, 452, 434, 28, '#ffffff55');
                rr(486, 68, 696, 434, 28, '#ffffff14'); stroke(486, 68, 696, 434, 28, '#ffffff55');
                txt('Messages', 42, 112, 31, '#ffffff', true);
                disc(424, 98, 20, '#ffffff22'); stroke(404, 78, 40, 40, 20, '#ffffff66');
                txt('✎', 424, 106, 20, '#ffffff', false, 'center');
                if (state.relayError && !convs.length) {
                    wrap(state.relayError, 40, 2).forEach(function (l, i) { txt(l, 42, 170 + i * 28, 19, '#ffd60a'); });
                    txt('Waiting for relay…', 834, 290, 24, '#e6ecf8', false, 'center');
                    return cv;
                }
                if (!convs.length) {
                    txt('Loading…', 244, 290, 24, '#e6ecf8', false, 'center');
                    txt('Loading your messages…', 834, 290, 24, '#e6ecf8', false, 'center');
                    return cv;
                }
                const palette = ['#0a84ff', '#ff7a45', '#bf5af2', '#30d158', '#64d2ff', '#ff375f'];
                function colorFor(who) { let h = 0; for (let i = 0; i < who.length; i++) h += who.charCodeAt(i); return palette[h % palette.length]; }
                let y = 128;
                convs.forEach(function (c, i) {
                    const sel = i === selected;
                    if (sel) { rr(30, y, 428, 68, 18, '#ffffff33'); stroke(30, y, 428, 68, 18, '#ffffff55'); }
                    if (c.unread) disc(40, y + 34, 6, '#0a84ff');
                    const who = trunc(c.who || 'Unknown', 24);
                    disc(82, y + 34, 25, colorFor(who));
                    txt(who.slice(0, 1).toUpperCase(), 82, y + 43, 23, '#ffffff', true, 'center');
                    txt(who, 120, y + 29, 22, '#ffffff', true);
                    txt(trunc(c.preview || '', 34), 120, y + 55, 17, '#c7d2e8', false);
                    txt(fmtWhen(c.when), 446, y + 29, 15, '#c7d2e8', false, 'right');
                    if (FS) FS.button(cv, 'row' + i, 30 * SX, y, 428 * SX, 68, function () {
                        selected = i; openThread = true; dirty = true; fetchRelay();
                    }, { r: 18, slop: 4 });
                    y += 74;
                });
                // right thread
                const c = convs[selected] || convs[0];
                const who = trunc(c.who || 'Unknown', 26);
                disc(540, 104, 24, colorFor(who));
                txt(who.slice(0, 1).toUpperCase(), 540, 112, 22, '#ffffff', true, 'center');
                txt(who, 576, 100, 24, '#ffffff', true);
                txt(c.service || '', 576, 124, 15, '#c7d2e8', false);
                disc(1136, 104, 20, '#ffffff22'); stroke(1116, 84, 40, 40, 20, '#ffffff66');
                txt('☎', 1136, 112, 18, '#ffffff', false, 'center');
                const msgs = (c.messages || []).slice(-4);
                if (msgs.length) txt('Today ' + fmtWhen(msgs[msgs.length - 1].when), 834, 152, 15, '#aebbd6', false, 'center');
                let my = 164;
                msgs.forEach(function (m, mi) {
                    const lines = wrap(m.what || '', 38, 2);
                    const maxLen = Math.max.apply(null, lines.map(function (l) { return l.length; }).concat([4]));
                    const bw = Math.min(400, Math.max(110, maxLen * 10 + 40));
                    const bh = 14 + lines.length * 23;
                    if (my + bh > 392) return;
                    if (m.from_me) {
                        rr(1162 - bw, my, bw, bh, 20, '#0a84ffdd');
                        lines.forEach(function (l, i) { txt(l, 1182 - bw, my + 25 + i * 23, 19, '#ffffff'); });
                        if (mi === msgs.length - 1 && (m.delivered || c.delivered))
                            txt('Delivered', 1162, my + bh + 16, 13, '#aebbd6', false, 'right');
                    } else {
                        rr(506, my, bw, bh, 20, '#ffffff2e');
                        lines.forEach(function (l, i) { txt(l, 526, my + 25 + i * 23, 19, '#ffffff'); });
                    }
                    my += bh + 12;
                });
                // quick replies visual only (read only, sending deferred)
                const quick = [['On my way', 506, 132], ['+1', 650, 58], ['5 mins', 720, 92]];
                quick.forEach(function (q, qi) {
                    rr(q[1], 398, q[2], 36, 18, '#ffffff22'); stroke(q[1], 398, q[2], 36, 18, '#ffffff55');
                    txt(q[0], q[1] + q[2] / 2, 422, 17, '#ffffff', false, 'center');
                    if (FS) FS.button(cv, 'quick' + qi, q[1] * SX, 398, q[2] * SX, 36, function () {
                        state.note = 'Read only for now'; dirty = true;
                    }, { r: 18, slop: 6 });
                });
                if (state.note) txt(state.note, 1162, 422, 15, '#ffd60a', false, 'right');
                rr(506, 444, 656, 44, 22, '#ffffff1a'); stroke(506, 444, 656, 44, 22, '#ffffff55');
                txt('Dictate or reply...', 530, 472, 19, '#aebbd6', false);
                txt('Mic', 1132, 472, 15, '#ffffff', false, 'center');
                return cv;
            }
            ctx.loop('MAIN', 2, async () => {
                if (!dirty) return;
                dirty = false;
                await ctx.ui.image('MAIN_GFX', draw());
            });
            ctx.ui.onClick('BTN_NEXT', () => {
                const n = (state.conversations || []).length;
                if (n) selected = (selected + 1) % Math.min(n, 5);
                dirty = true;
            });
            ctx.ui.onClick('BTN_OK', () => { openThread = !openThread; dirty = true; fetchRelay(); });
            setTimeout(fetchRelay, 600);
            setInterval(fetchRelay, 5000);
            setTimeout(runQuery, 2500);
        }
    });
}
if (typeof module !== 'undefined') {
    module.exports = { layout, extractMessages, shapeSummary, fieldSummary, wrap, buildQuery, queryVariants, defaultValue, memberList };
}
