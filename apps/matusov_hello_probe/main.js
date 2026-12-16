'use strict';
/* BMW Messages 8.10.1 - dark glass design Dec 16 2026 (Alex mockup).
   Read-only split view from Mac mini relay. Native kit page 1600x520 logical;
   content inside FS.area (BMW keeps top strip + left back column, kit docs
   kit/runtime/fullscreen.js). Background painted edge to edge incl. cv.extra.
   No glyph icons (car font lacks them: showed ?), text labels only.
   No fake controls: quick replies / dictate / settings / compose removed.
   Real controls: tap rows, drag right thread to scroll, Older/Newer pills.
   No bottom nav bar (removed 8.10 per Alex).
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
        c.messages = c.messages.slice(-30).map(function (m) {
            return { who: clean(m.who) || 'Unknown', what: clean(m.what) || (m.photo_id ? 'Photo' : ''), when: m.when,
                     from_me: !!m.from_me, delivered: !!m.delivered, service: clean(m.service || ''),
                     photo_id: m.photo_id || null };
        });
    });
    return convs;
}
// Thread window: offset 0 = newest visible (auto-scroll target on
// open/select/poll). offset>0 = that many newest messages scrolled past,
// older reachable. Returns [start, end) indices fitting availH.
function threadWindow(heights, availH, offset, extraBottom) {
    const n = heights.length;
    if (!n) return { start: 0, end: 0, offset: 0, maxOffset: 0, total: 0 };
    const maxOffset = n - 1;
    offset = Math.min(Math.max(0, offset || 0), maxOffset);
    const end = n - offset;
    let total = offset === 0 ? (extraBottom || 0) : 0;
    let start = end;
    for (let i = end - 1; i >= 0; i--) {
        if (total + heights[i] + 12 > availH && start < end) break;
        total += heights[i] + 12;
        start = i;
    }
    return { start: start, end: end, offset: offset, maxOffset: maxOffset, total: total };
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
            log.info('bmw messages 8.10.1 starting');
            let FS = null;
            try { FS = require('./kit/fullscreen'); FS.setup(ctx, { hide: [] }); } catch (e) { log.info('fullscreen kit missing ' + e); }
            const state = {
                conversations: [], selectedId: null, selected: 0, listTop: 0,
                threadOffset: 0, scrollPx: 0, lastSeenWhen: 0,
                expanded: false, relayOk: false, paired: false, error: null,
                status: 'starting', lastOkAt: 0, note: null, filter: 'all', weather: null
            };
            let dirty = true, relayBusy = false;
            const photoSlots = {}, photoBusy = {};
            let photoSeq = 0;
            let bgSlot = 0;
            try {
                const bg = require('./bg');
                const idx = Buffer.from(bg.idx, 'base64');
                const rgba = Buffer.alloc(bg.w * bg.h * 4);
                for (let i = 0; i < bg.w * bg.h; i++) {
                    const pi = idx[i] * 3;
                    rgba[i*4] = bg.palette[pi]; rgba[i*4+1] = bg.palette[pi+1];
                    rgba[i*4+2] = bg.palette[pi+2]; rgba[i*4+3] = 255;
                }
                if (record) { record.setImage(8000, bg.w, bg.h, rgba); bgSlot = 8000; }
            } catch (e) { log.info('bg load failed ' + e); }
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
                    const sig = JSON.stringify(data.conversations||data.messages||[])+JSON.stringify(data.weather||null); const changed = sig !== state._sig; state._sig = sig; state.conversations = normalize(data); state.weather = data.weather || null; state._changed = changed;
                    const keep = keepSelection(state.conversations, state.selectedId, state.selected);
                    state.selectedId = keep.id; state.selected = keep.idx;
                    // Auto-scroll: at newest (offset 0) stay pinned to newest
                    // as messages arrive. Scrolled up reading older: keep
                    // place by offsetting past the newly arrived messages.
                    const selConv = state.conversations[state.selected];
                    const newestWhen = selConv && selConv.messages.length
                        ? selConv.messages[selConv.messages.length - 1].when : 0;
                    if (newestWhen > state.lastSeenWhen && state.lastSeenWhen && state.threadOffset > 0 && selConv) {
                        const fresh = selConv.messages.filter(function (m) { return m.when > state.lastSeenWhen; }).length;
                        state.threadOffset = Math.min(selConv.messages.length - 1, state.threadOffset + fresh);
                    }
                    if (newestWhen) state.lastSeenWhen = newestWhen;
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
                if (state._changed !== false || state.error) dirty = true; state._changed = undefined;
            }
            function select(idx) {
                const n = state.conversations.length;
                if (!n) return;
                state.selected = ((idx % n) + n) % n;
                state.selectedId = state.conversations[state.selected].id;
                state.threadOffset = 0; state.scrollPx = 0; // open at newest
                const sc = state.conversations[state.selected];
                state.lastSeenWhen = sc && sc.messages.length ? sc.messages[sc.messages.length - 1].when : 0;
                if (state.selected < state.listTop) state.listTop = state.selected;
                if (state.selected >= state.listTop + ROWS) state.listTop = state.selected - ROWS + 1;
                dirty = true;
            }

            function visibleConvs() {
                const all = state.conversations;
                if (state.filter === 'unread') return all.filter(function (c) { return c.unread > 0; });
                if (state.filter === 'groups') return all.filter(function (c) { return c.group; });
                return all;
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
                // baked blurred roundel background edge to edge
                if (cv.bgStart) cv.bgStart();
                cv.fillRect(0, 0, 1600, fullH, '#0b0e13');
                if (bgSlot && cv.image) cv.image(bgSlot, 0, 0, 1600, fullH);
                cv.fillRect(0, 0, 1600, fullH, '#00000038');
                if (cv.bgEnd) cv.bgEnd('repeat');

                const all = state.conversations;
                const convs = visibleConvs();
                const top = A.y, bottom = A.bottom, left = A.x, right = A.right;
                const palette = ['#5e5ce6', '#ff7a45', '#bf5af2', '#30d158', '#64d2ff', '#ff375f', '#ffd60a'];
                const colorFor = function (who) { let h = 7; for (let i = 0; i < who.length; i++) h = (h * 31 + who.charCodeAt(i)) >>> 0; return palette[h % palette.length]; };
                const avatar = function (cx, cy, r, who) {
                    disc(cx, cy, r, colorFor(who));
                    txt(who.slice(0, 1).toUpperCase(), cx, cy + Math.round(r * 0.36), Math.round(r * 0.95), '#ffffff', true, 'center');
                };
                // top bar: name left, clock center, live + real temp right
                txt('BMW Messages', left + 4, top + 30, 25, '#ffffff', true);
                txt(fmtClock(), (left + right) / 2, top + 30, 25, '#ffffff', true, 'center');
                let rx = right;
                if (state.weather && state.weather.temp_f != null) {
                    txt(state.weather.temp_f + 'F', rx, top + 30, 22, '#ffffff', true, 'right'); rx -= 76;
                }
                txt(state.relayOk ? 'Live' : 'Offline', rx, top + 30, 22, '#ffffff', true, 'right');
                disc(rx - 78, top + 22, 7, state.relayOk ? '#30d158' : '#ff453a');

                const panelY = top + 44, panelH = bottom - panelY;
                if (!all.length) {
                    rr(left, panelY, right - left, panelH, 26, '#16181c94'); stroke(left, panelY, right - left, panelH, 26, '#ffffff40');
                    const msg = state.error || 'Loading your messages...';
                    wrap(msg, 72, 2).forEach(function (l, i) {
                        txt(l, (left + right) / 2, panelY + panelH / 2 - 10 + i * 34, 26, state.error ? '#ffd60a' : '#e6ecf8', false, 'center');
                    });
                    return cv;
                }
                const listW = state.expanded ? 0 : Math.round((right-left-16)*0.36);
                const threadX = state.expanded ? left : left + listW + 16;
                const threadW = right - threadX;
                const ROWS = 5;
                const selConv = all[state.selected] || all[0];

                /* list panel, dark glass */
                if (!state.expanded) {
                    rr(left, panelY, listW, panelH, 20, '#16181c94'); stroke(left, panelY, listW, panelH, 26, '#ffffff38');
                    txt('Messages', left + 26, panelY + 44, 36, '#ffffff', true);
                    disc(left + 252, panelY + 33, 19, '#0a84ff');
                    txt(String(all.length), left + 252, panelY + 41, 21, '#ffffff', true, 'center');
                    // compose visual only
                    rr(left + listW - 66, panelY + 14, 42, 42, 12, '#ffffff1a'); stroke(left + listW - 66, panelY + 14, 42, 42, 12, '#ffffff55');
                    for (let ci = 0; ci < 5; ci++) disc(left + listW - 56 + ci * 5, panelY + 46 - ci * 5, 3, '#ffffff'); disc(left + listW - 58, panelY + 48, 3, '#ffffff');
                    if (FS) FS.button(cv, 'compose', left + listW - 66, panelY + 14, 42, 42, function () {
                        state.note = 'Read only for now'; dirty = true;
                    }, { r: 12, slop: 4 });
                    // search visual only
                    rr(left + 22, panelY + 66, listW - 44, 40, 20, '#ffffff17');
                    for (let si = 0; si < 8; si++) { const sa = si * Math.PI / 4; disc(left + 42 + Math.cos(sa) * 8, panelY + 86 + Math.sin(sa) * 8, 2, '#9aa3b2'); } disc(left + 52, panelY + 96, 2, '#9aa3b2'); disc(left + 56, panelY + 100, 2, '#9aa3b2'); txt('Search chats & people', left + 68, panelY + 93, 20, '#9aa3b2', false);
                    if (FS) FS.button(cv, 'search', left + 22, panelY + 66, listW - 44, 40, function () {
                        state.note = 'Read only for now'; dirty = true;
                    }, { r: 20, slop: 4 });
                    // filter pills, All/Unread/Groups real, Pinned visual
                    const unreadTotal = all.reduce(function (a, c) { return a + (c.unread > 0 ? 1 : 0); }, 0);
                    const filters = [['all', 'All'], ['unread', 'Unread (' + unreadTotal + ')'], ['groups', 'Groups'], ['pinned', 'Pinned']];
                    let fx = left + 22;
                    filters.forEach(function (f) {
                        const w = 26 + f[1].length * 11;
                        const on = state.filter === f[0];
                        rr(fx, panelY + 116, w, 36, 18, on ? '#ffffff2e' : '#00000000');
                        txt(f[1], fx + w / 2, panelY + 141, 20, on ? '#ffffff' : '#c9d1dd', on, 'center');
                        if (FS) FS.button(cv, 'filter' + f[0], fx, panelY + 116, w, 36, function () {
                            if (f[0] === 'pinned') { state.note = 'No pinned chats'; }
                            else { state.filter = f[0]; state.listTop = 0; state.note = null; }
                            dirty = true;
                        }, { r: 18, slop: 4 });
                        fx += w + 14;
                    });
                    const rowsTop = panelY + 158;
                    const rowH = Math.floor((panelY + panelH - rowsTop - 30) / ROWS);
                    state.listTop = Math.min(state.listTop, Math.max(0, convs.length - ROWS));
                    if (!convs.length) txt('No chats in this filter', left + 26, rowsTop + 40, 21, '#c9d1dd', false);
                    for (let vi = 0; vi < ROWS; vi++) {
                        const i = state.listTop + vi;
                        if (i >= convs.length) break;
                        const c = convs[i], y = rowsTop + vi * rowH;
                        const sel = selConv && c.id === selConv.id;
                        if (sel) { rr(left + 12, y, listW - 24, rowH - 6, 18, '#ffffff1f'); stroke(left + 12, y, listW - 24, rowH - 6, 18, '#ffffff33'); }
                        if (c.unread) disc(left + 28, y + rowH / 2 - 3, 7, '#0a84ff');
                        avatar(left + 72, y + rowH / 2 - 3, 23, c.who);
                        txt(trunc(c.who, 24), left + 112, y + 23, 22, '#ffffff', true);
                        txt(trunc(c.preview, 36), left + 112, y + rowH - 8, 17, '#aeb6c4', false);
                        txt(fmtWhen(c.when), left + listW - 24, y + 26, 17, '#c9d1dd', false, 'right');
                        if (FS) FS.button(cv, 'row' + c.id, left + 12, y, listW - 24, rowH - 6, function () {
                            select(all.indexOf(c));
                        }, { r: 18, slop: 4 });
                    }
                    
                    if (state.note || state.error) txt(state.note || state.error,
                        left + 24, panelY + panelH - 14, 16, '#ffd60a', false);
                }

                /* thread panel, dark glass */
                rr(threadX, panelY, threadW, panelH, 20, '#16181c94'); stroke(threadX, panelY, threadW, panelH, 26, '#ffffff38');
                const c = selConv;
                const headH = 72, barH = 56;
                rr(threadX + 10, panelY + 10, threadW - 20, headH, 20, '#ffffff14'); stroke(threadX + 10, panelY + 10, threadW - 20, headH, 20, '#ffffff30');
                avatar(threadX + 52, panelY + 46, 27, c.who);
                txt(trunc(c.who, state.expanded ? 44 : 30), threadX + 94, panelY + 44, 27, '#ffffff', true);
                const sub = [c.service, c.group ? 'group' : ''].filter(Boolean).join('  ');
                txt(sub, threadX + 94, panelY + 70, 18, '#aeb6c4', false);
                if (FS) FS.button(cv, 'threadHead', threadX + 10, panelY + 10, threadW - 20, headH, function () {
                    state.expanded = !state.expanded; dirty = true;
                }, { r: 20, slop: 4 });
                // bubbles
                const innerX = threadX + 24, innerW = threadW - 48;
                const availTop = panelY + headH + 24, availBottom = panelY + panelH - barH - 16;
                const blocks = [];
                c.messages.forEach(function (m) {
                    const lines = wrap(m.what, state.expanded ? 76 : 48, 3);
                    const showName = !m.from_me && (c.group || (m.who && m.who !== c.who));
                    const bh = 34 + lines.length * 26 + (showName ? 22 : 0) + (m.photo_id ? 122 : 0);
                    blocks.push({ m: m, lines: lines, showName: showName, bh: bh });
                });
                const extraBottom = (blocks.length && blocks[blocks.length-1].m.from_me && blocks[blocks.length-1].m.delivered) ? 22 : 0;
                cv.scroll = true;
                const win = threadWindow(blocks.map(function (b) { return b.bh; }),
                    availBottom - availTop, state.threadOffset, extraBottom);
                state.threadOffset = win.offset;
                const show = blocks.slice(win.start, win.end);
                if (win.start > 0) {
                    rr(threadX + threadW - 150, availTop, 126, 34, 17, '#ffffff26');
                    txt('Older ^', threadX + threadW - 87, availTop + 23, 18, '#ffffff', true, 'center');
                    if (FS) FS.button(cv, 'threadOlder', threadX + threadW - 150, availTop, 126, 34, function () {
                        state.threadOffset = Math.min(win.maxOffset, state.threadOffset + Math.max(1, show.length - 1));
                        dirty = true;
                    }, { r: 17, slop: 6 });
                }
                if (win.offset > 0) {
                    rr(threadX + threadW - 150, availBottom - 36, 126, 34, 17, '#ffffff26');
                    txt('Newer v', threadX + threadW - 87, availBottom - 13, 18, '#ffffff', true, 'center');
                    if (FS) FS.button(cv, 'threadNewer', threadX + threadW - 150, availBottom - 36, 126, 34, function () {
                        state.threadOffset = Math.max(0, state.threadOffset - Math.max(1, show.length - 1));
                        dirty = true;
                    }, { r: 17, slop: 6 });
                }
                let my = availBottom - win.total + 12 + (state.scrollPx||0);
                show.forEach(function (b, bi) {
                    const m = b.m;
                    const maxLen = Math.max.apply(null, b.lines.map(function (l) { return l.length; }).concat([6]));
                    const bw = Math.min(innerW * 0.80, Math.max(m.photo_id ? 340 : 170, maxLen * 11 + 96));
                    if (m.photo_id) ensurePhoto(m.photo_id);
                    const drawPhoto = function (x, y) {
                        const ph = photoSlots[m.photo_id];
                        const pw = Math.min(300, bw - 24), phh = 104;
                        if (ph && ph.slot && cv.image) cv.image(ph.slot, x + 12, y, pw, phh);
                        else { rr(x + 12, y, pw, phh, 14, '#ffffff26'); txt('Photo', x + 12 + pw / 2, y + phh / 2 + 8, 22, '#c9d1dd', true, 'center'); }
                        txt('Photo  ' + fmtWhen(m.when), x + 24, y + phh - 12, 16, '#ffffff', true);
                    };
                    const timeTxt = fmtWhen(m.when);
                    if (m.from_me) {
                        const x = innerX + innerW - bw;
                        rr(x, my, bw, b.bh, 20, '#0a84ff');
                        if (m.photo_id) drawPhoto(x, my + 10);
                        b.lines.forEach(function (l, i) { txt(l, x + 22, my + (m.photo_id ? 146 : 34) + i * 26, 21, '#ffffff'); });
                        txt(timeTxt, x + bw - 18, my + b.bh - 12, 15, '#d6e9ff', false, 'right');
                        if (bi === show.length - 1 && win.offset === 0 && m.delivered)
                            txt('Delivered', innerX + innerW, my + b.bh + 20, 15, '#aeb6c4', false, 'right');
                    } else {
                        if (b.showName) txt(trunc(m.who, 30), innerX + 6, my + 18, 17, '#64d2ff', true);
                        const by = my + (b.showName ? 24 : 0);
                        rr(innerX, by, bw, b.bh - (b.showName ? 24 : 0), 20, '#2c313ad9');
                        if (m.photo_id) drawPhoto(innerX, by + 10);
                        b.lines.forEach(function (l, i) { txt(l, innerX + 22, by + (m.photo_id ? 146 : 34) + i * 26, 21, '#ffffff'); });
                        txt(timeTxt, innerX + bw - 18, by + (b.bh - (b.showName ? 24 : 0)) - 12, 15, '#aeb6c4', false, 'right');
                    }
                    my += b.bh + 12;
                });
                // bottom bar visual only, read only
                const barY = panelY + panelH - barH - 8;
                rr(threadX + 10, barY, threadW - 20, barH, 20, '#16181c94'); stroke(threadX + 10, barY, threadW - 20, barH, 20, '#ffffff30');
                txt('Tap to speak', threadX + 34, barY + 36, 20, '#c9d1dd', false);
                const pills = ['Ok', 'Got it', 'On my way', 'Share ETA', 'Call ' + trunc(c.who.split(' ')[0], 10)];
                let px = threadX + threadW - 24;
                pills.slice().reverse().forEach(function (label) {
                    const w = 34 + label.length * 10;
                    px -= w;
                    rr(px, barY + 10, w, 36, 18, '#ffffff1f'); stroke(px, barY + 10, w, 36, 18, '#ffffff40');
                    txt(label, px + w / 2, barY + 34, 18, '#ffffff', false, 'center');
                    if (FS) FS.button(cv, 'pill' + label, px, barY + 10, w, 36, function () {
                        state.note = 'Read only for now'; dirty = true;
                    }, { r: 18, slop: 4 });
                    px -= 10;
                });
                if (state.expanded && (state.note || state.error))
                    txt(state.note || state.error, threadX + 24, barY - 10, 16, '#ffd60a', false);
                return cv;
            }

            ctx.loop('MAIN', 2, async () => {
                if (!dirty) return;
                dirty = false;
                await ctx.ui.image('MAIN_GFX', draw());
            });
            if (typeof ctx.onLayout === 'function') ctx.onLayout(function () { dirty = true; });
            let scrollAcc = 0;
            if (typeof ctx.onScroll === 'function') ctx.onScroll(function (dy) {
                // Right thread scroll surface, smooth: fractional px shift
                // redrawn every 14px of drag, whole message rollover.
                scrollAcc += dy;
                if (Math.abs(scrollAcc) < 14) return true;
                const conv = state.conversations[state.selected];
                const maxOff = conv ? Math.max(0, conv.messages.length - 1) : 0;
                state.scrollPx = Math.max(-52, Math.min(52, (state.scrollPx||0) + scrollAcc));
                scrollAcc = 0;
                while (state.scrollPx <= -52 && state.threadOffset < maxOff) { state.threadOffset++; state.scrollPx += 52; }
                while (state.scrollPx >= 52 && state.threadOffset > 0) { state.threadOffset--; state.scrollPx -= 52; }
                if (state.threadOffset === 0 && state.scrollPx > 0) state.scrollPx = 0;
                if (state.threadOffset >= maxOff && state.scrollPx < 0) state.scrollPx = 0;
                dirty = true;
                return true;
            });
            setTimeout(fetchRelay, 400);
            setInterval(fetchRelay, 5000);
            let lastMin = new Date().getMinutes(); setInterval(function () { const m = new Date().getMinutes(); if (m !== lastMin) { lastMin = m; dirty = true; } }, 5000);
        }
    });
}
if (typeof module !== 'undefined') {
    module.exports = { clean, trunc, wrap, fmtWhen, fmtClock, normalize, keepSelection, threadWindow };
}
