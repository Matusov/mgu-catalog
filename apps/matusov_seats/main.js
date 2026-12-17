'use strict';
/* X7 Seats 1.3.0 - X7 rear seat cutaway, exact 1600x520 logical canvas.
   Alex design Dec 16 2026: side cutaway state images (36 audited combos),
   8 glass buttons across the bottom, seat-region crossfade down/up.
   Dec 17 in-car photos (1.2.0): cabin image blank dark, only buttons and
   pills showed; diagnostics text ran off-screen and overlapped the bar.
   Root cause, kit renderd.js: on the native mgu-render/1 dialect a pixel
   picture is only sent when both sides are 1..1024 px ("image over 1024
   px is not sent"); the cabin was one 1200x390 slot, so it never reached
   the GPU, while the smaller crossfade patch did (brief animation).
   Fix: cabin ships as two 600x390 tiles (native touch/chrome kept, no
   chrome:false upstream dialect), pre-registered before first draw.
   Diagnostics is now paged (Prev/Next/Close, bar and pills hidden while
   open): page 1 summary, page 2 all seat enums in two numbered columns,
   then interface pages. The read-only probe scans the head unit master
   catalog /etc/oap/someip/someip-interfaces.json broadly: interface
   names AND members (methods/fields/events) for seat, fold, third row,
   rear, backrest, easy entry, cargo, bench, recline; instances listed;
   enum literals with those keywords collected. Dec 17 evidence: 29 seat
   enums, none FOLD/THIRD; SeatCommandProxy and ComfortFunctionIuK live,
   SeatFunction declared not available; speed 0, gear unknown, Park
   missing, speed stale. Park/speed are now polled (signals pollMs) so a
   parked car does not go stale, and raw signal values show in
   diagnostics. NO movement commands are sent: no verified X7 fold/tilt
   method, enum, or payload yet; movement stays disabled fail-closed.
   Buttons animate the preview only, requested vs confirmed vs unknown
   state per seat (seat-core.js), preview never marks a seat confirmed. */
const fs = require('fs');
const core = require('./seat-core');
const zlib = require('zlib');

const SEATS = ['2L', '2R', '3L', '3R'];
/* Seat regions as fractions of the cutaway image (from preview clip paths):
   x0, y0, x1, y1. Only this region crossfades; cabin stays opaque. */
const REGIONS = {
    '2L': [0.42, 0.08, 0.64, 0.86],
    '2R': [0.42, 0.12, 0.66, 0.88],
    '3L': [0.63, 0.14, 0.86, 0.86],
    '3R': [0.63, 0.16, 0.96, 0.88]
};
const STATE_NAMES = ['UPRIGHT', 'FOLDED', 'EASY ENTRY'];

function keyOf(s) { return '' + s['2L'] + s['2R'] + s['3L'] + s['3R']; }
function stepsTo(cur, target) {
    return SEATS.filter(function (k) { return cur[k] !== target[k]; });
}
function clean(s) {
    return String(s == null ? '' : s).replace(/[^\x20-\x7e\xa1-\xff]/g, '').replace(/\s+/g, ' ').trim();
}
function trunc(s, max) {
    s = clean(s);
    return s.length <= max ? s : s.slice(0, Math.max(0, max - 3)) + '...';
}
/* Recursively find a plausible speed number (km/h) in a signal value. */
function extractSpeed(v, depth) {
    if (v == null || depth > 4) return null;
    if (typeof v === 'number') return (v >= 0 && v < 250) ? v : null;
    if (typeof v === 'object') {
        const keys = Object.keys(v);
        for (let i = 0; i < keys.length; i++) {
            if (/speed/i.test(keys[i])) {
                const n = extractSpeed(v[keys[i]], depth + 1);
                if (n != null) return n;
            }
        }
        for (let i = 0; i < keys.length; i++) {
            const n = extractSpeed(v[keys[i]], depth + 1);
            if (n != null) return n;
        }
    }
    return null;
}
function extractGear(v, depth) {
    if (v == null || depth > 4) return null;
    if (typeof v === 'string') {
        const s = v.trim().toUpperCase();
        if (/^[PRND]$/.test(s)) return s;
        /* literal words only; numeric selector enums stay unmapped
           (raw value is shown in diagnostics instead of guessing) */
        if (/^(PARK|PARKING|PARKED)$/.test(s)) return 'P';
        if (/^(REVERSE)$/.test(s)) return 'R';
        if (/^(NEUTRAL)$/.test(s)) return 'N';
        if (/^(DRIVE|DRIVING)$/.test(s)) return 'D';
        return null;
    }
    if (typeof v === 'object') {
        const keys = Object.keys(v);
        for (let i = 0; i < keys.length; i++) {
            if (/gear|selector|stage|park/i.test(keys[i])) {
                const g = extractGear(v[keys[i]], depth + 1);
                if (g) return g;
            }
        }
        for (let i = 0; i < keys.length; i++) {
            const g = extractGear(v[keys[i]], depth + 1);
            if (g) return g;
        }
    }
    return null;
}
function rawOf(v) {
    try { return trunc(JSON.stringify(v), 110); } catch (e) { return trunc(String(v), 110); }
}
/* Keyword tiers for the broad catalog scan. Tier 0 is what a fold /
   third-row movement path would have to contain; tier 1 is seat
   adjustment; tier 2 is context (rear/cargo/row) that only counts when
   a tier 0/1 member is also present, so rear camera etc. stay out. */
const KW0 = /fold|third|easy.?entry/i;
const KW1 = /seat|backrest|recline|headrest|bench/i;
const KW2 = /rear|cargo|row/i;
function kwTier(s) {
    s = String(s || '');
    if (KW0.test(s)) return 0;
    if (KW1.test(s)) return 1;
    if (KW2.test(s)) return 2;
    return 9;
}
function enumLiterals(raw) {
    const seen = {}, out = [];
    const re = /[A-Z][A-Z0-9]*(?:_[A-Z0-9]+){1,8}/g;
    let m;
    while ((m = re.exec(String(raw || ''))) && out.length < 400) {
        const x = m[0];
        if (x.length > 64 || seen[x]) continue;
        if (kwTier(x) > 1 && !/^(?:REAR|FRONT)_(?:LEFT|RIGHT)$/.test(x)) continue;
        seen[x] = true; out.push(x);
    }
    return out.sort(function (a, b) {
        return kwTier(a) - kwTier(b) || a.localeCompare(b);
    });
}
/* Scan parsed master catalog for seat related interfaces AND members.
   Structure is BMW firmware data; handle array/object shapes
   defensively, read only. Every interface is scored by its name and by
   each method/field/event name, so a fold member hiding inside a
   generically named interface still surfaces. */
function probeScan(catalog) {
    const entries = [];
    const seen = {};
    function consider(name, obj) {
        if (!name || typeof name !== 'string' || seen[name]) return;
        seen[name] = true;
        entries.push({ name: name, obj: (obj && typeof obj === 'object') ? obj : {} });
    }
    function walk(v, depth) {
        if (!v || depth > 5) return;
        if (Array.isArray(v)) { v.forEach(function (x) { walk(x, depth + 1); }); return; }
        if (typeof v === 'object') {
            const name = v.name || v.interface || v.id || v.interfaceName;
            if (typeof name === 'string' && name.indexOf('.') > 0) consider(name, v);
            Object.keys(v).forEach(function (k) {
                if (k.indexOf('.') > 0 && v[k] && typeof v[k] === 'object') consider(k, v[k]);
                else if (depth < 4) walk(v[k], depth + 1);
            });
        }
    }
    walk(catalog, 0);
    function memberNames(x) {
        if (!x) return [];
        if (Array.isArray(x)) return x.map(function (m) {
            return (m && typeof m === 'object' && (m.name || m.id)) || String(m);
        }).filter(function (s) { return s && s !== '[object Object]'; });
        if (typeof x === 'object') return Object.keys(x);
        return [String(x)];
    }
    function detailOf(o, member) {
        /* catalog definition of one member, for the Park/speed signals */
        const groups = ['fields', 'attributes', 'properties', 'methods', 'events'];
        for (let i = 0; i < groups.length; i++) {
            const g = o && o[groups[i]];
            if (g && !Array.isArray(g) && g[member]) return rawOf(g[member]);
            if (Array.isArray(g)) {
                for (let j = 0; j < g.length; j++) {
                    if (g[j] && g[j].name === member) return rawOf(g[j]);
                }
            }
        }
        return null;
    }
    const matches = [];
    let safety = {};
    entries.forEach(function (e) {
        const o = e.obj;
        const methods = memberNames(o.methods || o._methods);
        const fields = memberNames(o.fields || o.attributes || o.properties);
        const events = memberNames(o.events || o.broadcasts);
        const instances = memberNames(o.instances || o.instance || o.instanceIds);
        if (/VehicleInformation$/.test(e.name)) {
            safety.gearIface = e.name; safety.gearInstances = instances;
            safety.gearDetail = detailOf(o, 'statusGearboxDrive');
            safety.gearMembers = fields.concat(methods).filter(function (s) {
                return /gear|selector|park/i.test(s);
            });
        }
        if (/\.Vehicle2$/.test(e.name)) {
            safety.speedIface = e.name; safety.speedInstances = instances;
            safety.speedDetail = detailOf(o, 'statusCarSpeed2');
        }
        const all = methods.map(function (s) { return { kind: 'M', name: s }; })
            .concat(fields.map(function (s) { return { kind: 'F', name: s }; }))
            .concat(events.map(function (s) { return { kind: 'E', name: s }; }));
        const hits = all.filter(function (mm) { return kwTier(mm.name) <= 1; });
        const nameTier = kwTier(e.name);
        if (nameTier > 1 && !hits.length) return;
        const tier = Math.min(nameTier, hits.length
            ? Math.min.apply(null, hits.map(function (mm) { return kwTier(mm.name); })) : 9);
        matches.push({
            name: e.name, tier: tier, instances: instances.slice(0, 6),
            methods: methods, fields: fields, events: events,
            hits: hits.map(function (mm) { return mm.kind + ':' + mm.name; })
        });
    });
    matches.sort(function (a, b) {
        return a.tier - b.tier || b.hits.length - a.hits.length ||
            a.name.localeCompare(b.name);
    });
    return { total: entries.length, matches: matches, safety: safety };
}

/* Diagnostics pages as plain line lists, built pure so the preview
   harness and tests render exactly what the car draws. Each page is
   {title, lines:[{t,size,color,bold,x}]}; the enum page uses two
   columns via x offsets. Lines are pre-wrapped/truncated to fit the
   panel at the stated size (char width estimated conservatively). */
const DIAG = { w: 1420, lineH: 30, maxLines: 11 };
function wrapLine(s, size, width) {
    const max = Math.max(12, Math.floor((width || DIAG.w) / (size * 0.60)));
    s = clean(s);
    if (s.length <= max) return [s];
    const out = [];
    let cur = '';
    s.split(' ').forEach(function (word) {
        while (word.length > max) {
            if (cur) { out.push(cur); cur = ''; }
            out.push(word.slice(0, max - 1) + '-');
            word = word.slice(max - 1);
        }
        if (cur && (cur + ' ' + word).length > max) { out.push(cur); cur = word; }
        else cur = cur ? cur + ' ' + word : word;
    });
    if (cur) out.push(cur);
    return out;
}
function diagPages(d) {
    const pages = [];
    const L = function (t, size, color, bold, x) {
        return { t: t, size: size || 19, color: color || '#dce8f5', bold: !!bold, x: x || 0 };
    };
    const push = function (lines, t, size, color, bold, x) {
        wrapLine(t, size || 19, DIAG.w - (x || 0)).forEach(function (s) {
            lines.push(L(s, size, color, bold, x));
        });
    };
    /* page 1: summary */
    const s1 = [];
    push(s1, 'No movement commands sent. Movement disabled, fail-closed.', 20, '#ffd60a', true);
    push(s1, 'Speed ' + (d.speed == null ? 'unknown' : d.speed) +
        ' (age ' + d.speedAge + '), gear ' + (d.gear || 'unknown') +
        ' (age ' + d.gearAge + '), connected ' + d.connected, 20, '#ffffff');
    push(s1, 'Safety gate: ' + (d.gateReasons.join('; ') || 'allowed'), 18, '#ffd60a');
    push(s1, 'Raw gear: ' + (d.rawGear || 'none yet'), 17, '#8e96a6');
    push(s1, 'Raw speed: ' + (d.rawSpeed || 'none yet'), 17, '#8e96a6');
    [['2L', '2R'], ['3L', '3R']].forEach(function (pair) {
        push(s1, pair.map(function (k) {
            const st = d.seatStates[k];
            return k + ' req ' + STATE_NAMES[st.requested] + ' / confirmed ' +
                (st.confirmed == null ? 'UNKNOWN' : STATE_NAMES[st.confirmed]) +
                ' / ' + st.operation;
        }).join('    '), 19, '#dce8f5');
    });
    push(s1, 'SeatCommandProxy: ' + (d.iface.proxy || 'unknown') +
        '   ComfortFunctionIuK: ' + (d.iface.comfort || 'unknown') +
        '   SeatFunction: ' + (d.iface.seatfn || 'unknown'), 19, '#ffffff', true);
    if (d.probe) {
        const foldHits = d.probe.enums.filter(function (e) { return kwTier(e) === 0; });
        const tier0 = d.probe.matches.filter(function (m) { return m.tier === 0; });
        push(s1, 'Catalog: ' + d.probe.total + ' interfaces, ' + d.probe.matches.length +
            ' seat matches (' + tier0.length + ' fold/third/easy-entry), ' +
            d.probe.enums.length + ' seat enums (' + foldHits.length + ' fold/third).', 19, '#dce8f5');
        push(s1, foldHits.length
            ? 'Fold/third enums: ' + foldHits.join(', ')
            : 'No FOLD or THIRD enum in catalog. No verified movement path yet.',
            19, foldHits.length ? '#4ade80' : '#ffd60a', true);
    } else {
        push(s1, 'Catalog read failed: ' + (d.probeError || 'pending'), 19, '#ffd60a', true);
    }
    push(s1, 'Cabin image: ' + d.imageInfo, 17, '#8e96a6');
    pages.push({ title: 'X7 Seats diagnostics 1: summary', lines: s1 });
    if (!d.probe) return pages;
    /* page 2: every enum, two numbered columns, one photo */
    const enums = d.probe.enums;
    const perCol = Math.ceil(enums.length / 2) || 1;
    const eLines = [];
    for (let i = 0; i < perCol; i++) {
        const a = enums[i], b = enums[i + perCol];
        if (a) eLines.push(L((i + 1) + '. ' + a, 19,
            kwTier(a) === 0 ? '#4ade80' : '#eaf2fb', kwTier(a) === 0, 0));
            eLines[eLines.length - 1].row = i;
        if (b) eLines.push(L((i + perCol + 1) + '. ' + b, 19,
            kwTier(b) === 0 ? '#4ade80' : '#eaf2fb', kwTier(b) === 0, DIAG.w / 2));
            eLines[eLines.length - 1].row = i;
    }
    pages.push({
        title: 'Seat enums in X7 catalog (' + enums.length + '), green = fold/third/easy',
        lines: eLines, columns: true, rows: perCol
    });
    /* interface pages: one block per match, members listed, paged by
       line count so nothing overlaps the nav buttons */
    let cur = [], curTitle = null, pageNo = 3;
    const flush = function () {
        if (cur.length) pages.push({ title: curTitle, lines: cur });
        cur = []; pageNo++;
    };
    const addLines = function (block) {
        if (cur.length && cur.length + block.length > DIAG.maxLines) flush();
        if (!cur.length) curTitle = 'Seat interfaces, page ' + pageNo +
            ' (M method, F field, E event)';
        block.forEach(function (ln) { cur.push(ln); });
    };
    const shown = d.probe.matches.slice(0, 30);
    shown.forEach(function (m) {
        const block = [];
        push(block, (m.tier === 0 ? '* ' : '') + m.name, 19,
            m.tier === 0 ? '#4ade80' : '#ffffff', true);
        push(block, 'instances: ' + (m.instances.length ? m.instances.join(', ') : 'not listed') +
            '   members: ' + m.methods.length + 'M ' + m.fields.length + 'F ' +
            m.events.length + 'E', 17, '#8e96a6', false, 24);
        if (m.hits.length) push(block, 'keyword members: ' + m.hits.join(', '),
            18, m.tier === 0 ? '#4ade80' : '#dce8f5', false, 24);
        const rest = m.methods.map(function (s) { return 'M:' + s; })
            .concat(m.fields.map(function (s) { return 'F:' + s; }))
            .concat(m.events.map(function (s) { return 'E:' + s; }))
            .filter(function (s) { return m.hits.indexOf(s) < 0; });
        if (rest.length) push(block, 'other: ' + rest.slice(0, 14).join(', ') +
            (rest.length > 14 ? ', +' + (rest.length - 14) + ' more' : ''),
            16, '#8e96a6', false, 24);
        addLines(block);
    });
    if (d.probe.matches.length > shown.length) {
        const block = [];
        push(block, '+' + (d.probe.matches.length - shown.length) +
            ' more seat matches in app log.', 18, '#ffd60a');
        addLines(block);
    }
    /* Park/speed catalog definitions, for the gear-unknown problem */
    const sf = d.probe.safety || {};
    const sBlock = [];
    push(sBlock, 'Park/speed signal definitions in catalog', 19, '#ffffff', true);
    push(sBlock, 'Gear iface: ' + (sf.gearIface || 'not found') + ' instances: ' +
        ((sf.gearInstances || []).join(', ') || 'not listed'), 17, '#dce8f5', false, 24);
    if (sf.gearMembers && sf.gearMembers.length)
        push(sBlock, 'gear members: ' + sf.gearMembers.join(', '), 17, '#dce8f5', false, 24);
    if (sf.gearDetail) push(sBlock, 'statusGearboxDrive def: ' + sf.gearDetail, 16, '#8e96a6', false, 24);
    push(sBlock, 'Speed iface: ' + (sf.speedIface || 'not found') + ' instances: ' +
        ((sf.speedInstances || []).join(', ') || 'not listed'), 17, '#dce8f5', false, 24);
    if (sf.speedDetail) push(sBlock, 'statusCarSpeed2 def: ' + sf.speedDetail, 16, '#8e96a6', false, 24);
    addLines(sBlock);
    flush();
    return pages;
}

let mgu = null, record = null;
try { mgu = require('./kit/mgu'); record = require('./kit/record'); } catch (e) { /* local test */ }

if (mgu) {
    mgu.run({
        async start(ctx) {
            const log = ctx.log;
            log.info('x7 seats 1.3.0 starting');
            let FS = null;
            try { FS = require('./kit/fullscreen'); FS.setup(ctx, { hide: [] }); } catch (e) { log.info('fullscreen kit missing ' + e); }

            const state = {
                seats: { '2L': 0, '2R': 0, '3L': 0, '3R': 0 }, // visual/preview config
                seatStates: core.createSeatStates(), // requested vs confirmed vs unknown
                shownKey: '0000', anim: null, queue: [], busy: false,
                pendingTarget: null, pendingLabel: null, animGen: 0,
                note: 'Preview only, physical state unknown',
                diag: false, diagPage: 0, probe: null, probeError: null, iface: {},
                speed: null, gear: null, speedAt: null, gearAt: null,
                rawSpeed: null, rawGear: null, connected: false
            };

            /* ---- images: base + combo diffs, palette index ---- */
            let IMG = null, baseIdx = null;
            const comboCache = {};   // key -> index Buffer
            const slotOf = {};       // key -> image slot
            let slotSeq = 0;
            try {
                IMG = require('./images');
                [2, 3, 4].forEach(function (n) {
                    const part = require('./images' + n);
                    Object.keys(part.diffs).forEach(function (k) { IMG.diffs[k] = part.diffs[k]; });
                });
                baseIdx = zlib.inflateSync(Buffer.from(IMG.base, 'base64'));
            } catch (e) { log.info('images load failed ' + e); }
            function comboIndex(key) {
                if (comboCache[key]) return comboCache[key];
                if (!IMG || !baseIdx) return null;
                let idx = Buffer.from(baseIdx);
                if (key !== '0000' && IMG.diffs[key]) {
                    const stream = zlib.inflateSync(Buffer.from(IMG.diffs[key], 'base64'));
                    const maskBytes = Math.ceil(IMG.w * IMG.h / 8);
                    let vi = maskBytes;
                    for (let i = 0; i < IMG.w * IMG.h; i++) {
                        if (stream[i >> 3] & (0x80 >> (i & 7))) idx[i] = stream[vi++];
                    }
                }
                const keys = Object.keys(comboCache);
                if (keys.length > 5) delete comboCache[keys[0]];
                comboCache[key] = idx;
                return idx;
            }
            /* Cabin tiles: native mgu-render/1 pictures are capped at
               1024 px per side (kit renderd.js); the 1200x390 cabin as
               one slot was silently never sent (blank dark screen
               Dec 17). Two 600x390 tiles keep full resolution and the
               native touch/chrome dialect. */
            const TILE_W = 600;
            function tileRgba(idx, x0, tw) {
                const pal = IMG.palette;
                const rgba = Buffer.alloc(tw * IMG.h * 4);
                for (let y = 0; y < IMG.h; y++) {
                    for (let x = 0; x < tw; x++) {
                        const pp = idx[y * IMG.w + x0 + x] * 3;
                        const o = (y * tw + x) * 4;
                        rgba[o] = pal[pp]; rgba[o + 1] = pal[pp + 1];
                        rgba[o + 2] = pal[pp + 2]; rgba[o + 3] = 255;
                    }
                }
                return rgba;
            }
            /* key -> [{slot, x, w}] tiles; ring of 6 combos x 2 tiles */
            function tilesFor(key) {
                if (slotOf[key]) return slotOf[key];
                const idx = comboIndex(key);
                if (!idx || !record) return [];
                const base = 8200 + (slotSeq++ % 6) * 2;
                Object.keys(slotOf).forEach(function (k) {
                    if (slotOf[k][0].slot === base) delete slotOf[k];
                });
                const tiles = [];
                for (let x = 0; x < IMG.w; x += TILE_W) {
                    const tw = Math.min(TILE_W, IMG.w - x);
                    const slot = base + tiles.length;
                    record.setImage(slot, tw, IMG.h, tileRgba(idx, x, tw));
                    tiles.push({ slot: slot, x: x, w: tw });
                }
                slotOf[key] = tiles;
                return tiles;
            }
            /* Crossfade patch: target combo cropped to the seat region,
               feathered edges, alpha = progress. Base cabin stays opaque,
               so there is no whole-screen dark dip. */
            const PATCH_SLOT = 8220;
            function patchImage(targetKey, seat, progress) {
                const idx = comboIndex(targetKey);
                if (!idx || !record) return null;
                const r = REGIONS[seat];
                const x0 = Math.floor(r[0] * IMG.w), y0 = Math.floor(r[1] * IMG.h);
                const x1 = Math.ceil(r[2] * IMG.w), y1 = Math.ceil(r[3] * IMG.h);
                const w = x1 - x0, h = y1 - y0, feather = 22;
                const pal = IMG.palette;
                const rgba = Buffer.alloc(w * h * 4);
                for (let y = 0; y < h; y++) {
                    const fy = Math.min(1, Math.min(y, h - 1 - y) / feather);
                    for (let x = 0; x < w; x++) {
                        const fx = Math.min(1, Math.min(x, w - 1 - x) / feather);
                        const p = idx[(y0 + y) * IMG.w + (x0 + x)] * 3;
                        const o = (y * w + x) * 4;
                        rgba[o] = pal[p]; rgba[o + 1] = pal[p + 1]; rgba[o + 2] = pal[p + 2];
                        rgba[o + 3] = Math.round(255 * progress * Math.min(fx, fy));
                    }
                }
                record.setImage(PATCH_SLOT, w, h, rgba);
                return { slot: PATCH_SLOT, x0: x0, y0: y0, w: w, h: h };
            }

            /* ---- read-only probe ---- */
            try {
                const raw = fs.readFileSync('/etc/oap/someip/someip-interfaces.json', 'utf8');
                state.probe = probeScan(JSON.parse(raw)); state.probe.enums = enumLiterals(raw);
                log.info('seats probe: ' + state.probe.total + ' interfaces, ' +
                    state.probe.matches.length + ' seat matches, ' +
                    state.probe.enums.length + ' seat enums');
                state.probe.matches.forEach(function (m) {
                    log.info('seats probe match tier' + m.tier + ' ' + m.name +
                        ' inst=' + m.instances.join(',') +
                        ' hits=' + m.hits.join(','));
                });
                log.info('seats probe enums: ' + state.probe.enums.join(', '));
            } catch (e) {
                state.probeError = String(e && e.message || e);
                log.info('seats probe failed ' + state.probeError);
            }
            /* Parked check signals, optional; absence never blocks preview.
               Polled every 2s: a parked car sends no change notifications,
               so without polling speed/Park go stale (Dec 17 photo) and
               the fail-closed gate can never pass even in Park. */
            try {
                const signals = require('./kit/signals');
                signals.watch('de.bmw.infotainment.vehicle.Vehicle2', '1', {
                    statusCarSpeed2: function (v) {
                        state.speed = extractSpeed(v, 0); state.speedAt = Date.now();
                        state.rawSpeed = rawOf(v); state.connected = true;
                    }
                }, log, { pollMs: 2000 }).catch(function () {});
                signals.watch('de.bmw.infrastructure.VehicleInformation', '1', {
                    statusGearboxDrive: function (v) {
                        state.gear = extractGear(v, 0); state.gearAt = Date.now();
                        state.rawGear = rawOf(v); state.connected = true;
                    }
                }, log, { pollMs: 2000 }).catch(function () {});
                [['proxy','com.harman.infotainment.systeminfrastructure.seatcommandproxy.seatcommandproxy.SeatCommandProxyCtrl','Inst1','seatProxySeatOperationStatus'],
                 ['comfort','de.bmw.infotainment.misc.ComfortFunctionIuK','1','statusSeatMassageRL'],
                 ['seatfn','de.bmw.infotainment.misc.SeatFunction','1','statusRequestMMIDisplay']
                ].forEach(function (w) {
                    const handlers = {}; handlers[w[3]] = function () { state.iface[w[0]] = 'live'; state.connected = true; };
                    signals.watch(w[1], w[2], handlers, log).then(function (sub) {
                        state.iface[w[0]] = sub && sub.available ? 'available' : 'declared, not available';
                        log.info('seats iface ' + w[0] + ' ' + state.iface[w[0]]);
                    }).catch(function (e) { state.iface[w[0]] = 'error ' + trunc(e && e.message || e, 40); });
                });
            } catch (e) { log.info('signals kit missing ' + e); }
            /* Clearly moving only on a fresh speed signal; used to
               pause preview animation, never to permit movement. */
            function moving() {
                return state.speed != null && state.speedAt != null &&
                    Date.now() - state.speedAt <= core.SIGNAL_MAX_AGE_MS &&
                    state.speed > 3 && state.speed < 250;
            }
            /* Fail-closed gate for any future physical movement.
               supported stays false: no X7 fold/tilt command mapping
               is verified, so physical execution is disabled. */
            function safetyGate() {
                return core.evaluateSafety({
                    gear: state.gear, gearAt: state.gearAt,
                    speed: state.speed, speedAt: state.speedAt,
                    now: Date.now(), connected: state.connected,
                    supported: false, conflict: state.busy
                });
            }

            /* ---- render queue, coalesced ---- */
            let renderBusy = false, renderPending = false;
            function requestRender() {
                if (renderBusy) { renderPending = true; return; }
                renderBusy = true;
                try { ctx.ui.image('MAIN_GFX', draw()); } catch (e) { log.info('draw failed ' + e); }
                renderBusy = false;
                if (renderPending) { renderPending = false; requestRender(); }
            }
            let settleTimer = null;
            function scheduleRender(ms) {
                if (settleTimer) return;
                settleTimer = setTimeout(function () { settleTimer = null; requestRender(); }, ms);
            }
            function forceRender() { requestRender(); scheduleRender(450); }

            /* ---- animation: one seat at a time, 460ms crossfade.
               Preview only: updates requested state, never confirmed.
               Rapid taps coalesce to the latest target; a generation
               token stops stale ticks from overwriting newer state. */
            function animateTo(target, label) {
                const v = core.validateConfig(target);
                if (!v.ok) { state.note = 'Invalid: ' + v.errors[0]; requestRender(); return; }
                if (moving()) {
                    state.note = 'Park to preview seats';
                    requestRender();
                    return;
                }
                core.applyPreviewRequest(state.seatStates, target);
                if (state.busy) {
                    state.pendingTarget = target;
                    state.pendingLabel = label;
                    state.note = label + ' queued';
                    requestRender();
                    return;
                }
                const plan = core.planSteps(state.seats, target);
                if (!plan.steps.length) { state.note = label + ' already shown (preview)'; requestRender(); return; }
                state.busy = true;
                state.queue = plan.steps.map(function (st) { return { seat: st.seat, to: st.to }; });
                state.queueLabel = label;
                nextStep();
            }
            function cancelAnimation() {
                state.animGen++;
                state.anim = null;
                state.queue = [];
                state.pendingTarget = null;
                state.busy = false;
                SEATS.forEach(function (k, i) { state.seats[k] = Number(state.shownKey[i]); });
            }
            function nextStep() {
                const step = state.queue.shift();
                if (!step) {
                    state.busy = false;
                    state.note = state.queueLabel + ' shown. Preview, not confirmed';
                    requestRender();
                    if (state.pendingTarget) {
                        const t = state.pendingTarget, l = state.pendingLabel;
                        state.pendingTarget = null; state.pendingLabel = null;
                        animateTo(t, l);
                    }
                    return;
                }
                state.seats[step.seat] = step.to;
                const toKey = keyOf(state.seats);
                state.note = ['Raising ', 'Folding ', 'Tilting '][step.to] + step.seat + ' (preview)...';
                const gen = ++state.animGen;
                state.anim = { seat: step.seat, toKey: toKey, start: Date.now(), progress: 0 };
                const tick = function () {
                    if (gen !== state.animGen || !state.anim) return; // superseded
                    const p = Math.min(1, (Date.now() - state.anim.start) / 460);
                    state.anim.progress = p * p * (3 - 2 * p); // smoothstep
                    requestRender();
                    if (p < 1) setTimeout(tick, 33);
                    else {
                        state.shownKey = toKey;
                        state.anim = null;
                        requestRender();
                        nextStep();
                    }
                };
                tick();
            }

            /* Diagnostics: full panel, paged, one photo per page. The
               seat bar and pills are NOT drawn while it is open, so
               nothing overlaps (Dec 17 photo overlapped both). */
            function drawDiag(cv, A, fullH, txt, rr) {
                const age = function (at) {
                    return at == null ? 'never' :
                        Math.max(0, Math.round((Date.now() - at) / 1000)) + 's';
                };
                const pages = diagPages({
                    speed: state.speed, gear: state.gear,
                    speedAge: age(state.speedAt), gearAge: age(state.gearAt),
                    rawSpeed: state.rawSpeed, rawGear: state.rawGear,
                    connected: state.connected, gateReasons: safetyGate().reasons,
                    seatStates: state.seatStates, iface: state.iface,
                    probe: state.probe, probeError: state.probeError,
                    imageInfo: IMG ? (IMG.w + 'x' + IMG.h + ' as ' +
                        Math.ceil(IMG.w / 600) + ' tiles of 600x' + IMG.h +
                        ' (native picture cap 1024), shown ' + state.shownKey)
                        : 'images failed to load'
                });
                if (state.diagPage >= pages.length) state.diagPage = pages.length - 1;
                if (state.diagPage < 0) state.diagPage = 0;
                const page = pages[state.diagPage];
                const dx = A.x, dy = A.y, dw = A.right - A.x, dh = fullH - A.y - 8;
                rr(dx, dy, dw, dh, 22, '#0a101cf5');
                txt(page.title, dx + 28, dy + 42, 25, '#ffffff', true);
                txt('Page ' + (state.diagPage + 1) + ' of ' + pages.length,
                    dx + dw - 28, dy + 42, 20, '#8e96a6', false, 'right');
                const top = dy + 82, navH = 64, navY = dy + dh - navH - 16;
                const availH = navY - top - 12;
                if (page.columns) {
                    const rowH = Math.min(34, availH / Math.max(1, page.rows));
                    page.lines.forEach(function (ln) {
                        txt(ln.t, dx + 28 + ln.x * (dw - 56) / DIAG.w,
                            top + ln.row * rowH + 22, ln.size, ln.color, ln.bold);
                    });
                } else {
                    const rowH = Math.min(DIAG.lineH,
                        availH / Math.max(1, page.lines.length));
                    page.lines.forEach(function (ln, i) {
                        txt(ln.t, dx + 28 + ln.x, top + i * rowH + 21,
                            ln.size, ln.color, ln.bold);
                    });
                }
                const nav = [
                    { id: 'diagprev', label: '< Prev', on: state.diagPage > 0,
                      run: function () { state.diagPage--; requestRender(); } },
                    { id: 'diagnext', label: 'Next >', on: state.diagPage < pages.length - 1,
                      run: function () { state.diagPage++; requestRender(); } },
                    { id: 'diagclose', label: 'Close', on: true,
                      run: function () { state.diag = false; requestRender(); } }
                ];
                const nw = 300, gap = 18;
                let nx = dx + dw - 28 - (nw * 3 + gap * 2);
                txt('One photo per page. Read-only, no commands sent.',
                    dx + 28, navY + 40, 17, '#8e96a6', false);
                nav.forEach(function (b) {
                    rr(nx, navY, nw, navH, 18, b.on ? '#0a64c8f2' : '#ffffff14');
                    txt(b.label, nx + nw / 2, navY + 41, 22,
                        b.on ? '#ffffff' : '#5b6675', true, 'center');
                    if (FS && b.on) FS.button(cv, b.id, nx, navY, nw, navH, b.run,
                        { r: 18, slop: 4 });
                    nx += nw + gap;
                });
                return cv;
            }

            function draw() {
                const cv = ctx.canvas(1600, 520);
                const fullH = 520 + (cv.extra || 0);
                const A = FS ? FS.area(cv) : { x: 96, y: 46, right: 1580, bottom: 512 };
                const txt = function (s, x, y, size, color, bold, align) {
                    cv.text(clean(s), x, y, size, color, { font: bold ? 'bold' : 'label', literal: true, align: align || 'left' });
                };
                const rr = function (x, y, w, h, r, c) { cv.roundRect(x, y, w, h, r, c); };

                cv.fillRect(0, 0, 1600, fullH, '#05080d');
                if (state.diag) return drawDiag(cv, A, fullH, txt, rr);
                if (cv.image) tilesFor(state.shownKey).forEach(function (t) {
                    cv.image(t.slot, t.x / IMG.w * 1600, 0, t.w / IMG.w * 1600, fullH);
                });
                if (state.anim && cv.image) {
                    const patch = patchImage(state.anim.toKey, state.anim.seat, state.anim.progress || 0);
                    if (patch) {
                        cv.image(patch.slot,
                            patch.x0 / IMG.w * 1600, patch.y0 / IMG.h * fullH,
                            patch.w / IMG.w * 1600, patch.h / IMG.h * fullH);
                    }
                }
                /* bottom scrim over baked image labels */
                rr(0, fullH - 190, 1600, 190, 0, '#03060b59');
                rr(0, fullH - 130, 1600, 130, 0, '#03060b8c');

                /* status pill, tap for diagnostics */
                const probeTxt = state.probe
                    ? 'Seat interfaces: ' + state.probe.matches.length + ' of ' + state.probe.total
                    : 'Probe: ' + trunc(state.probeError || 'pending', 34);
                const gate = safetyGate();
                const connTxt = state.connected ? 'Vehicle signals live' : 'Vehicle signals unavailable';
                const status = state.note + '  |  ' + connTxt + '  |  Movement disabled: ' +
                    (gate.reasons[0] || 'unverified');
                const statusShown = trunc(status, 96);
                const sw = Math.min(A.right - A.x, 30 + statusShown.length * 8.2);
                rr(A.right - sw, A.y, sw, 38, 19, '#0a111cb8');
                txt(statusShown, A.right - sw / 2, A.y + 25, 16, '#dce8f5', false, 'center');
                if (FS) FS.button(cv, 'diag', A.right - sw, A.y, sw, 38, function () {
                    state.diag = true; state.diagPage = 0; requestRender();
                }, { r: 19, slop: 4 });

                /* seat state pills above the bar */
                const barH = 92, barY = A.bottom - barH;
                const pillX = { '2L': 0.455, '2R': 0.555, '3L': 0.705, '3R': 0.845 };
                SEATS.forEach(function (k) {
                    const label = k + ' ' + STATE_NAMES[state.seats[k]];
                    const w = 34 + label.length * 8.6;
                    const x = Math.round(pillX[k] * 1600 - w / 2), y = barY - 46;
                    const c = state.seats[k] === 1 ? '#0a2a4ed9' : state.seats[k] === 2 ? '#4a3006d9' : '#0a111cc9';
                    rr(x, y, w, 34, 17, c);
                    cv.circle(x + 18, y + 17, 5, state.seats[k] === 2 ? '#f5b041' : '#3ea6ff');
                    txt(label, x + w / 2 + 8, y + 23, 16, '#eaf2fb', true, 'center');
                });

                /* glass button bar across the bottom */
                const barX = A.x, barW = A.right - A.x;
                rr(barX, barY, barW, barH, 24, '#0c1422c9');
                rr(barX + 2, barY + 2, barW - 4, 40, 22, '#ffffff14');
                const pad = 10, gap = 8;
                const bw = (barW - pad * 2 - gap * 7) / 8;
                const buttons = [
                    { id: 'maxp', title: 'Max Passengers', sub: 'All upright', icon: 'P',
                      active: keyOf(state.seats) === '0000',
                      run: function () { animateTo({ '2L': 0, '2R': 0, '3L': 0, '3R': 0 }, 'Max Passengers'); } },
                    { id: 'maxc', title: 'Max Cargo', sub: 'All folded', icon: 'C',
                      active: keyOf(state.seats) === '1111',
                      run: function () { animateTo({ '2L': 1, '2R': 1, '3L': 1, '3R': 1 }, 'Max Cargo'); } }
                ];
                ['2L', '2R'].forEach(function (k) {
                    buttons.push({ id: k + 'fold', title: k + ' Fold', icon: 'F',
                        sub: state.seats[k] === 1 ? 'Folded' : state.seats[k] === 2 ? 'Easy entry' : 'Upright',
                        active: state.seats[k] === 1,
                        run: (function (kk) { return function () {
                            const t = Object.assign({}, state.seats);
                            t[kk] = state.seats[kk] === 1 ? 0 : 1;
                            animateTo(t, kk + ' fold');
                        }; })(k) });
                });
                ['2L', '2R'].forEach(function (k) {
                    buttons.push({ id: k + 'tilt', title: k + ' Tilt', icon: 'T',
                        sub: state.seats[k] === 2 ? 'Tilted' : 'Easy entry',
                        active: state.seats[k] === 2, tilt: true,
                        run: (function (kk) { return function () {
                            const t = Object.assign({}, state.seats);
                            t[kk] = state.seats[kk] === 2 ? 0 : 2;
                            animateTo(t, kk + ' tilt');
                        }; })(k) });
                });
                ['3L', '3R'].forEach(function (k) {
                    buttons.push({ id: k + 'fold', title: k + ' Fold', icon: 'F',
                        sub: state.seats[k] === 1 ? 'Folded' : 'Upright',
                        active: state.seats[k] === 1,
                        run: (function (kk) { return function () {
                            const t = Object.assign({}, state.seats);
                            t[kk] = state.seats[kk] === 1 ? 0 : 1;
                            animateTo(t, kk + ' fold');
                        }; })(k) });
                });
                /* order: MaxP MaxC 2Lfold 2Rfold 2Ltilt 2Rtilt 3L 3R (as built) */
                buttons.forEach(function (b, i) {
                    const x = barX + pad + i * (bw + gap), y = barY + pad, h = barH - pad * 2;
                    if (b.active) {
                        rr(x, y, bw, h, 17, b.tilt ? '#a86a10f2' : '#0a64c8f2');
                        rr(x + 2, y + 2, bw - 4, 30, 15, '#ffffff2e');
                        cv.circle(x + bw - 14, y + 14, 5, b.tilt ? '#ffd166' : '#4ade80');
                    } else {
                        rr(x, y, bw, h, 17, '#ffffff17');
                        rr(x + 2, y + 2, bw - 4, 30, 15, '#ffffff10');
                    }
                    /* icon chip */
                    rr(x + 10, y + h / 2 - 17, 34, 34, 10, b.active ? '#ffffff30' : '#ffffff14');
                    txt(b.icon, x + 27, y + h / 2 + 7, 19, b.active ? '#ffffff' : '#a9c8e8', true, 'center');
                    txt(b.title, x + 54, y + 32, b.title.length > 10 ? 15 : 16, '#ffffff', true);
                    txt(b.sub, x + 54, y + 55, 14, b.active ? '#dbeeff' : '#b9c9dc', false);
                    if (FS) FS.button(cv, b.id, x, y, bw, h, b.run, { r: 17, slop: 2 });
                });

                return cv;
            }

            tilesFor('0000'); // upload cabin tiles before first frame
            requestRender();
            scheduleRender(700);
            if (typeof ctx.onLayout === 'function') ctx.onLayout(forceRender);
            if (ctx.ui && typeof ctx.ui.onVisible === 'function')
                ctx.ui.onVisible(function (name, on) {
                    if (name !== 'MAIN') return;
                    if (on) forceRender(); else cancelAnimation();
                });
            if (ctx.ui && typeof ctx.ui.onFocus === 'function')
                ctx.ui.onFocus(function (name, on) { if (name === 'MAIN' && on) forceRender(); });
        }
    });
}
if (typeof module !== 'undefined') {
    module.exports = { keyOf, stepsTo, extractSpeed, extractGear, probeScan, enumLiterals, diagPages, kwTier, wrapLine, DIAG, REGIONS, core };
}
