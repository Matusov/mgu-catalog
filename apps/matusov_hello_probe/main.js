'use strict';
/* BMW Messages 8.8.0 - full rehaul Dec 16 2026.
   Read-only split view from Mac mini relay. Native kit page 1600x520 logical;
   content inside FS.area (BMW keeps top strip + left back column, kit docs
   kit/runtime/fullscreen.js). Background painted edge to edge incl. cv.extra.
   No glyph icons (car font lacks them: showed ?), text labels only.
   No fake controls: quick replies / dictate / settings / compose removed.
   Real controls: tap rows (kit own mode), bar buttons PREV/NEXT/OPEN/REFRESH
   (always visible, fallback when touch routing is off), scroll list.
   OPEN expands/collapses the thread. Token paired on home LAN, stored in
   app settings, never in repo. Public HTTPS first, LAN fallback. */
const fs = require('fs');
const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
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
            res.on('data', function (d) { buf += d; if (buf.length > 1048576) req.abort(); });
            res.on('end', function () {
                let v = null;
                try { v = JSON.parse(buf); } catch (e) {}
                if (res.statusCode >= 200 && res.statusCode < 300 && v) resolve(v);
                else reject(new Error('HTTP ' + res.statusCode));
            });
        });
        const tmo = timeoutMs || 8000;
        req.setTimeout(tmo, function () { req.abort(); reject(new Error('timeout ' + Math.round(tmo / 1000) + 's')); });
        req.on('error', reject);
        req.end();
    });
}

/* ---- pure helpers (tested locally) ---- */
// Car font: Latin-1 + a little punctuation. Emoji/symbols become nothing,
// never a ? glyph. Accents kept (Latin-1 range).
function clean(s) {
    s = String(s == null ? '' : s);
    let out = '';
    for (let i = 0; i < s.length; i++) {
        const c = s.charCodeAt(i);
        if (c === 9 || c === 10 || c === 13) out += ' ';
        else if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa1 && c <= 0xff)) out += s[i];
        else if (c === 0x2019 || c === 0x2018) out += "'";
        else if (c === 0x201c || c === 0x201d) out += '"';
        else if (c === 0x2013 || c === 0x2014) out += '-';
        else if (c === 0x2026) out += '...';
        // surrogate pairs / emoji / other scripts: dropped
    }
    return out.replace(/\s+/g, ' ').trim();
}
function trunc(s, max) {
    s = clean(s);
    return s.length <= max ? s : s.slice(0, Math.max(0, max - 3)).trim() + '...';
}
function wrap(s, width, maxLines) {
    const text = clean(s) || '[emoji or attachment]';
    const words = text.split(' ').filter(Boolean);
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
        cut[maxLines - 1] = trunc(cut[maxLines - 1] + ' ...', width);
        return cut;
    }
    return lines.length ? lines : [''];
}
function fmtWhen(epoch, nowMs) {
    if (!epoch) return '';
    const d = new Date(epoch * 1000);
    const now = new Date(nowMs || Date.now());
    const hm = ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2);
    const day = function (x) { return x.getFullYear() + '-' + x.getMonth() + '-' + x.getDate(); };
    if (day(d) === day(now)) return hm;
    const yest = new Date(now.getTime() - 86400000);
    if (day(d) === day(yest)) return 'Yesterday ' + hm;
    return (d.getMonth() + 1) + '/' + d.getDate() + ' ' + hm;
}
function fmtClock(nowMs) {
    const d = new Date(nowMs || Date.now());
    let h = d.getHours();
    const ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    return h + ':' + ('0' + d.getMinutes()).slice(-2) + ' ' + ap;
}
// Normalize relay payload (v2 conversations, or old relay flat messages).
function normalize(data) {
    let convs = (data && data.conversations) || [];
    if (!convs.length && data && data.messages && data.messages.length) {
        const byKey = {};
        data.messages.slice().reverse().forEach(function (m) {
            const who = m.chat || (m.from_me ? 'Me' : (m.who || 'Unknown'));
            if (!byKey[who]) byKey[who] = { id: who, who: who, service: m.service || '', group: !!m.group, unread: 0, messages: [] };
            byKey[who].messages.push(m);
        });
        convs = Object.keys(byKey).map(function (k) {
            const c = byKey[k], last = c.messages[c.messages.length - 1];
            c.preview = last.what; c.when = last.when; return c;
        });
    }
    const byId = {};
    convs.forEach(function (c) {
        if (!c || !c.messages || !c.messages.length) return;
        if (clean(c.who) === 'Me') return; // outgoing never its own conversation
        const id = String(c.id != null ? c.id : c.who);
        if (!byId[id] || (c.when || 0) > (byId[id].when || 0)) byId[id] = c;
    });
    convs = Object.keys(byId).map(function (k) { return byId[k]; })
        .sort(function (a, b) { return (b.when || 0) - (a.when || 0); })
        .slice(0, 12);
    convs.forEach(function (c) {
        c.id = String(c.id != null ? c.id : c.who);
        c.who = clean(c.who) || 'Unknown';
        c.preview = clean(c.preview || (c.messages[c.messages.length - 1] || {}).what || '');
        c.unread = Math.max(0, Number(c.unread) || 0);
        c.group = !!c.group;
        c.messages = c.messages.slice(-12).map(function (m) {
            return { who: clean(m.who) || 'Unknown', what: clean(m.what) || (m.photo_id ? 'Photo' : ''), when: m.when,
                     from_me: !!m.from_me, delivered: !!m.delivered, service: clean(m.service || ''),
                     photo_id: m.photo_id || null };
        });
    });
    return convs;
}
// Selection survives polls by conversation id.
function keepSelection(convs, selectedId, selectedIdx) {
    if (!convs.length) return { id: null, idx: 0 };
    for (let i = 0; i < convs.length; i++) if (convs[i].id === selectedId) return { id: selectedId, idx: i };
    const idx = Math.min(Math.max(0, selectedIdx || 0), convs.length - 1);
    return { id: convs[idx].id, idx: idx };
}

let mgu = null, Canvas = null, record = null;
try { mgu = require('./kit/mgu'); Canvas = require('./kit/canvas').Canvas; record = require('./kit/record'); } catch (e) { /* local test */ }

if (mgu && Canvas) {
    mgu.run({
        async start(ctx) {
            const log = ctx.log;
            log.info('bmw messages 8.8.0 starting');
            let FS = null;
            try { FS = require('./kit/fullscreen'); FS.setup(ctx, { hide: [] }); } catch (e) { log.info('fullscreen kit missing ' + e); }
            const state = {
                conversations: [], selectedId: null, selected: 0, listTop: 0,
                expanded: false, relayOk: false, paired: false, error: null,
                status: 'starting', lastOkAt: 0, note: null
            };
            let dirty = true, relayBusy = false;
            const photoSlots = {}, photoBusy = {};
            let photoSeq = 0;
            async function ensurePhoto(id) {
                if (!id || photoSlots[id] || photoBusy[id] || !record) return;
                photoBusy[id] = true;
                try {
                    let token = null;
                    try { token = ctx.settings.get('relayToken'); } catch (e) {}
                    let r = null;
                    try { r = await relayGet(RELAY_FUNNEL, '/photo?id=' + id, token, 12000); }
                    catch (e) { r = await relayGet(RELAY_LAN, '/photo?id=' + id, token, 4000); }
                    const rgba = Buffer.from(r.img, 'base64');
                    if (rgba.length === r.w * r.h * 4) {
                        const slot = 9000 + (photoSeq++ % 12);
                        record.setImage(slot, r.w, r.h, rgba);
                        photoSlots[id] = { slot: slot, w: r.w, h: r.h };
                        dirty = true;
                    } else photoSlots[id] = { none: true };
                } catch (e) { photoSlots[id] = { none: true }; }
                photoBusy[id] = false;
            }
            const ROWS = 6;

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
                        try { state.paired = ctx.settings.get('relayToken') === token; } catch (e) { state.paired = false; }
                    }
                    let data = null, lastErr = null;
                    try { data = await relayGet(RELAY_FUNNEL, '/messages', token); }
                    catch (e) {
                        lastErr = e;
                        try { data = await relayGet(RELAY_LAN, '/messages', token, 2500); }
                        catch (e2) { lastErr = e2; }
                    }
                    if (!data) throw lastErr || new Error('relay unreachable');
                    state.conversations = normalize(data);
                    const keep = keepSelection(state.conversations, state.selectedId, state.selected);
                    state.selectedId = keep.id; state.selected = keep.idx;
                    state.relayOk = true; state.error = null; state.lastOkAt = Date.now();
                    state.status = 'live';
                } catch (e) {
                    state.relayOk = false;
                    state.error = state.paired
                        ? 'Relay unreachable (' + trunc(String(e && e.message || e), 30) + '). Retrying every 5s.'
                        : 'Not paired yet. Park on home Wi-Fi, open once.';
                    state.status = 'offline';
                    log.info('bmw messages relay failed ' + String(e && e.message || e));
                }
                relayBusy = false;
                dirty = true;
            }
            function select(idx) {
                const n = state.conversations.length;
                if (!n) return;
                state.selected = ((idx % n) + n) % n;
                state.selectedId = state.conversations[state.selected].id;
                if (state.selected < state.listTop) state.listTop = state.selected;
                if (state.selected >= state.listTop + ROWS) state.listTop = state.selected - ROWS + 1;
                dirty = true;
            }

            function draw() {
                const cv = ctx.canvas(1600, 520);
                const fullH = 520 + (cv.extra || 0);
                const A = FS ? FS.area(cv) : { x: 96, y: 46, right: 1580, bottom: 512, w: 1484, h: 466, own: false };
                const txt = function (s, x, y, size, color, bold, align) {
                    cv.text(clean(s), x, y, size, color, { font: bold ? 'bold' : 'label', literal: true, align: align || 'left' });
                };
                const rr = function (x, y, w, h, r, c) { cv.roundRect(x, y, w, h, r, c); };
                const stroke = function (x, y, w, h, r, c) { if (cv.strokeRoundRect) cv.strokeRoundRect(x, y, w, h, r, 1, c); };
                const disc = function (cx, cy, r, c) { cv.circle(cx, cy, r, c); };
                // background edge to edge, incl. below the 520 page (cv.extra)
                if (cv.bgStart) cv.bgStart();
                if (cv.gradientRect) cv.gradientRect(0, 0, 1600, fullH, [[0, '#062a33'], [0.45, '#0a1e3f'], [1, '#123a6e']]);
                else cv.fillRect(0, 0, 1600, fullH, '#0a1e3f');
                disc(1420, -60, 340, '#0a84ff2e'); disc(180, fullH + 40, 300, '#30d15822'); disc(820, 40, 220, '#bf5af21f');
                if (cv.bgEnd) cv.bgEnd('repeat');

                const convs = state.conversations;
                const top = A.y, bottom = A.bottom, left = A.x, right = A.right;
                // header row inside safe area
                txt('Messages', left + 4, top + 34, 34, '#ffffff', true);
                if (convs.length) txt(convs.length + ' chats', left + 220, top + 34, 20, '#aebbd6', false);
                const liveTxt = state.relayOk ? 'Live' : 'Offline';
                txt(fmtClock(), right - 270, top + 34, 22, '#ffffff', true, 'right');
                disc(right - 248, top + 26, 8, state.relayOk ? '#30d158' : '#ff453a');
                txt(liveTxt, right - 228, top + 34, 22, '#ffffff', true);
                txt('Read only', right, top + 34, 20, '#aebbd6', false, 'right');

                const panelY = top + 52, panelH = bottom - panelY;
                const listW = state.expanded ? 0 : 560;
                const threadX = state.expanded ? left : left + listW + 18;
                const threadW = right - threadX;
                const palette = ['#0a84ff', '#ff7a45', '#bf5af2', '#30d158', '#64d2ff', '#ff375f'];
                const colorFor = function (who) { let h = 0; for (let i = 0; i < who.length; i++) h += who.charCodeAt(i); return palette[h % palette.length]; };

                if (!convs.length) {
                    rr(left, panelY, right - left, panelH, 28, '#ffffff14'); stroke(left, panelY, right - left, panelH, 28, '#ffffff55');
                    const msg = state.error || 'Loading your messages...';
                    wrap(msg, 72, 2).forEach(function (l, i) {
                        txt(l, (left + right) / 2, panelY + panelH / 2 - 10 + i * 34, 26, state.error ? '#ffd60a' : '#e6ecf8', false, 'center');
                    });
                    return cv;
                }
                if (state.error) txt(state.error, left + 4, bottom - 6, 17, '#ffd60a', false);

                /* list panel */
                if (!state.expanded) {
                    rr(left, panelY, listW, panelH, 28, '#ffffff1f'); rr(left + 2, panelY + 2, listW - 4, 90, 26, '#ffffff14'); stroke(left, panelY, listW, panelH, 28, '#9fd8ff66');
                    const rowH = Math.floor((panelH - 56) / ROWS);
                    state.listTop = Math.min(state.listTop, Math.max(0, convs.length - ROWS));
                    for (let vi = 0; vi < ROWS; vi++) {
                        const i = state.listTop + vi;
                        if (i >= convs.length) break;
                        const c = convs[i], y = panelY + 14 + vi * rowH, sel = i === state.selected;
                        if (sel) { rr(left + 12, y, listW - 24, rowH - 8, 18, '#0a84ff4d'); stroke(left + 12, y, listW - 24, rowH - 8, 18, '#64d2ff99'); rr(left + 12, y + 8, 5, rowH - 24, 3, '#64d2ff'); }
                        if (c.unread) disc(left + 30, y + rowH / 2 - 4, 7, '#0a84ff');
                        disc(left + 74, y + rowH / 2 - 4, 29, '#ffffff40'); disc(left + 74, y + rowH / 2 - 4, 27, colorFor(c.who));
                        txt(c.who.slice(0, 1).toUpperCase(), left + 74, y + rowH / 2 + 5, 25, '#ffffff', true, 'center');
                        txt(trunc(c.who, 26), left + 116, y + 26, 24, '#ffffff', true);
                        txt(trunc(c.preview, 38), left + 116, y + 50, 19, '#c7d2e8', false);
                        txt(fmtWhen(c.when), left + listW - 24, y + 26, 17, '#c7d2e8', false, 'right');
                        if (c.unread) txt(String(Math.min(c.unread, 99)), left + listW - 24, y + 50, 17, '#64d2ff', true, 'right');
                        if (FS) FS.button(cv, 'row' + i, left + 12, y, listW - 24, rowH - 8, function () { select(i); }, { r: 18, slop: 4 });
                    }
                    if (convs.length > ROWS) cv.scroll = true;
                    txt('Tap a chat, or PREV / NEXT. OPEN expands.', left + 24, panelY + panelH - 18, 17, '#aebbd6', false);
                }

                /* thread panel */
                rr(threadX, panelY, threadW, panelH, 28, '#ffffff1a'); rr(threadX + 2, panelY + 2, threadW - 4, 90, 26, '#ffffff12'); stroke(threadX, panelY, threadW, panelH, 28, '#9fd8ff66');
                const c = convs[state.selected] || convs[0];
                disc(threadX + 48, panelY + 46, 27, colorFor(c.who));
                txt(c.who.slice(0, 1).toUpperCase(), threadX + 48, panelY + 55, 25, '#ffffff', true, 'center');
                txt(trunc(c.who, state.expanded ? 44 : 30), threadX + 90, panelY + 44, 27, '#ffffff', true);
                const sub = [c.service, c.group ? 'group' : '', fmtWhen(c.when)].filter(Boolean).join('  ');
                txt(sub, threadX + 90, panelY + 70, 18, '#c7d2e8', false);
                if (FS) FS.button(cv, 'threadHead', threadX + 12, panelY + 10, threadW - 24, 72, function () {
                    state.expanded = !state.expanded; dirty = true;
                }, { r: 18, slop: 4 });
                // bubbles: newest that fit, sender name in group chats
                const innerX = threadX + 24, innerW = threadW - 48;
                const availTop = panelY + 92, availBottom = panelY + panelH - 20;
                const blocks = [];
                c.messages.forEach(function (m) {
                    const lines = wrap(m.what, state.expanded ? 72 : 46, 3);
                    const showName = !m.from_me && (c.group || (m.who && m.who !== c.who));
                    const bh = 16 + lines.length * 26 + (showName ? 22 : 0) + (m.photo_id ? 132 : 0);
                    blocks.push({ m: m, lines: lines, showName: showName, bh: bh });
                });
                let total = (blocks.length && blocks[blocks.length-1].m.from_me && blocks[blocks.length-1].m.delivered) ? 22 : 0; const show = [];
                for (let i = blocks.length - 1; i >= 0; i--) {
                    if (total + blocks[i].bh + 12 > availBottom - availTop && show.length) break;
                    total += blocks[i].bh + 12; show.unshift(blocks[i]);
                }
                let my = availBottom - total + 12;
                show.forEach(function (b, bi) {
                    const m = b.m;
                    const maxLen = Math.max.apply(null, b.lines.map(function (l) { return l.length; }).concat([6]));
                    const bw = Math.min(innerW * 0.78, Math.max(m.photo_id ? 320 : 150, maxLen * 11 + 44));
                    if (m.photo_id) ensurePhoto(m.photo_id);
                    const drawPhoto = function (x, y) {
                        const ph = photoSlots[m.photo_id];
                        const pw = Math.min(260, bw - 24), phh = 114;
                        if (ph && ph.slot && cv.image) cv.image(ph.slot, x + 12, y, pw, phh);
                        else { rr(x + 12, y, pw, phh, 14, '#ffffff26'); txt('Photo', x + 12 + pw / 2, y + phh / 2 + 8, 22, '#c7d2e8', true, 'center'); }
                    };
                    if (m.from_me) {
                        const x = innerX + innerW - bw;
                        rr(x, my, bw, b.bh, 20, '#0a84ffdd');
                        if (m.photo_id) drawPhoto(x, my + 10);
                        b.lines.forEach(function (l, i) { txt(l, x + 22, my + (m.photo_id ? 156 : 32) + i * 26, 21, '#ffffff'); });
                        if (bi === show.length - 1 && m.delivered)
                            txt('Delivered ' + fmtWhen(m.when), innerX + innerW, my + b.bh + 20, 15, '#aebbd6', false, 'right');
                    } else {
                        if (b.showName) txt(trunc(m.who, 30), innerX + 6, my + 18, 17, '#64d2ff', true);
                        const by = my + (b.showName ? 24 : 0);
                        rr(innerX, by, bw, b.bh - (b.showName ? 24 : 0), 20, '#ffffff2e');
                        if (m.photo_id) drawPhoto(innerX, by + 10);
                        b.lines.forEach(function (l, i) { txt(l, innerX + 22, by + (m.photo_id ? 156 : 32) + i * 26, 21, '#ffffff'); });
                    }
                    my += b.bh + 12;
                });
                return cv;
            }

            ctx.loop('MAIN', 2, async () => {
                if (!dirty) return;
                dirty = false;
                await ctx.ui.image('MAIN_GFX', draw());
            });
            if (typeof ctx.onLayout === 'function') ctx.onLayout(function () { dirty = true; });
            if (typeof ctx.onScroll === 'function') ctx.onScroll(function (dy) {
                const before = state.listTop;
                state.listTop = Math.max(0, Math.min(Math.max(0, state.conversations.length - ROWS),
                    state.listTop + (dy > 0 ? 1 : -1)));
                if (state.listTop !== before) { dirty = true; return true; }
                return false;
            });
            ctx.ui.onClick('BTN_NEXT', function () { select(state.selected + 1); });
            ctx.ui.onClick('BTN_PREV', function () { select(state.selected - 1); });
            ctx.ui.onClick('BTN_OK', function () { state.expanded = !state.expanded; dirty = true; });
            ctx.ui.onClick('BTN_REFRESH', function () { fetchRelay(); });
            setTimeout(fetchRelay, 400);
            setInterval(fetchRelay, 5000);
            setInterval(function () { dirty = true; }, 30000); // clock
        }
    });
}
if (typeof module !== 'undefined') {
    module.exports = { clean, trunc, wrap, fmtWhen, fmtClock, normalize, keepSelection };
}
