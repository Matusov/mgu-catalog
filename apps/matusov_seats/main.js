'use strict';
/* X7 Seats 1.2.0 - X7 rear seat cutaway, exact 1600x520 logical canvas.
   Alex design Dec 16 2026: side cutaway state images (36 audited combos),
   8 glass buttons across the bottom, seat-region crossfade down/up.
   Read-only SOME/IP probe: scans the head unit master catalog
   /etc/oap/someip/someip-interfaces.json for seat/fold interfaces and
   shows matches in diagnostics (tap status pill, one photo).
   G12 Rear Comfort (alexp50/bmw-apps) pattern: SeatCommandProxyCtrl
   start/alive/stopSeatOperation, ComfortFunctionIuK seatAdjustmentDRR/PSR,
   SeatFunction controlSeatAdjustment. G12 actions are comfort adjustment
   only (fore/aft, height, tilt, backrest, headrest, footrest), no fold.
   This version declares those interfaces, watches availability, and dumps
   exact SEAT_* enum literals from the X7 catalog in diagnostics.
   NO movement commands are sent: no verified X7 fold enum yet.
   Buttons animate the preview only. Audit 1.2.0: fail-closed safety
   gate (missing/stale Park or speed rejects physical movement),
   requested vs confirmed vs unknown state per seat (seat-core.js),
   preview never marks a seat confirmed, rapid taps coalesce to the
   latest target, physical execution disabled while unverified. */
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
    if (typeof v === 'string' && /^[PRND]$/.test(v.trim())) return v.trim();
    if (typeof v === 'object') {
        const keys = Object.keys(v);
        for (let i = 0; i < keys.length; i++) {
            const g = extractGear(v[keys[i]], depth + 1);
            if (g) return g;
        }
    }
    return null;
}
function enumLiterals(raw) {
    const seen = {}, out = [];
    const re = /SEAT_[A-Z][A-Z_]{2,60}|(?:REAR|FRONT|THIRD)_(?:LEFT|RIGHT|ROW[A-Z_]*)/g;
    let m;
    while ((m = re.exec(String(raw || ''))) && out.length < 80) {
        if (!seen[m[0]]) { seen[m[0]] = true; out.push(m[0]); }
    }
    const rank = function (x) { return /FOLD|THIRD/.test(x) ? 0 : /BACKREST|HORIZONTAL|EASY/.test(x) ? 1 : 2; };
    return out.sort(function (a, b) { return rank(a) - rank(b) || a.localeCompare(b); });
}
/* Scan parsed master catalog for seat related interfaces. Structure is
   BMW firmware data; handle array/object shapes defensively, read only. */
function probeScan(catalog) {
    const entries = [];
    const seen = {};
    function consider(name, obj) {
        if (!name || typeof name !== 'string' || seen[name]) return;
        seen[name] = true;
        entries.push({ name: name, obj: obj || {} });
    }
    function walk(v, depth) {
        if (!v || depth > 3) return;
        if (Array.isArray(v)) { v.forEach(function (x) { walk(x, depth + 1); }); return; }
        if (typeof v === 'object') {
            const name = v.name || v.interface || v.id || v.interfaceName;
            if (typeof name === 'string' && name.indexOf('.') > 0) consider(name, v);
            Object.keys(v).forEach(function (k) {
                if (k.indexOf('.') > 0 && typeof v[k] === 'object') consider(k, v[k]);
                else if (depth < 2) walk(v[k], depth + 1);
            });
        }
    }
    walk(catalog, 0);
    const re = /seat|backrest|fold|thirdrow|third_row|easyentry|easy_entry|rearcompartment/i;
    const matches = entries.filter(function (e) {
        if (re.test(e.name)) return true;
        try {
            const s = JSON.stringify(e.obj);
            return /seat|backrest|foldThird|thirdRow/i.test(s) && s.length < 200000;
        } catch (err) { return false; }
    }).map(function (e) {
        const o = e.obj || {};
        const pick = function (x) {
            if (!x) return [];
            if (Array.isArray(x)) return x.map(function (m) { return (m && (m.name || m.id)) || String(m); });
            return Object.keys(x);
        };
        return {
            name: e.name,
            instances: pick(o.instances || o.instance).slice(0, 4),
            methods: pick(o.methods || o._methods).slice(0, 10),
            fields: pick(o.fields || o.attributes || o.properties).slice(0, 8)
        };
    });
    return { total: entries.length, matches: matches };
}

let mgu = null, record = null;
try { mgu = require('./kit/mgu'); record = require('./kit/record'); } catch (e) { /* local test */ }

if (mgu) {
    mgu.run({
        async start(ctx) {
            const log = ctx.log;
            log.info('x7 seats 1.2.0 starting');
            let FS = null;
            try { FS = require('./kit/fullscreen'); FS.setup(ctx, { hide: [] }); } catch (e) { log.info('fullscreen kit missing ' + e); }

            const state = {
                seats: { '2L': 0, '2R': 0, '3L': 0, '3R': 0 }, // visual/preview config
                seatStates: core.createSeatStates(), // requested vs confirmed vs unknown
                shownKey: '0000', anim: null, queue: [], busy: false,
                pendingTarget: null, pendingLabel: null, animGen: 0,
                note: 'Preview only, physical state unknown',
                diag: false, probe: null, probeError: null, iface: {},
                speed: null, gear: null, speedAt: null, gearAt: null,
                connected: false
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
            function rgbaOf(idx) {
                const pal = IMG.palette;
                const rgba = Buffer.alloc(IMG.w * IMG.h * 4);
                for (let i = 0; i < IMG.w * IMG.h; i++) {
                    const p = idx[i] * 3;
                    rgba[i * 4] = pal[p]; rgba[i * 4 + 1] = pal[p + 1];
                    rgba[i * 4 + 2] = pal[p + 2]; rgba[i * 4 + 3] = 255;
                }
                return rgba;
            }
            function slotFor(key) {
                if (slotOf[key]) return slotOf[key];
                const idx = comboIndex(key);
                if (!idx || !record) return 0;
                const slot = 8200 + (slotSeq++ % 8);
                Object.keys(slotOf).forEach(function (k) { if (slotOf[k] === slot) delete slotOf[k]; });
                record.setImage(slot, IMG.w, IMG.h, rgbaOf(idx));
                slotOf[key] = slot;
                return slot;
            }
            /* Crossfade patch: target combo cropped to the seat region,
               feathered edges, alpha = progress. Base cabin stays opaque,
               so there is no whole-screen dark dip. */
            const PATCH_SLOT = 8210;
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
                    state.probe.matches.length + ' seat matches: ' +
                    state.probe.matches.map(function (m) { return m.name; }).join(', '));
            } catch (e) {
                state.probeError = String(e && e.message || e);
                log.info('seats probe failed ' + state.probeError);
            }
            /* Parked check signals, optional; absence never blocks preview. */
            try {
                const signals = require('./kit/signals');
                signals.watch('de.bmw.infotainment.vehicle.Vehicle2', '1', {
                    statusCarSpeed2: function (v) { state.speed = extractSpeed(v, 0); state.speedAt = Date.now(); state.connected = true; }
                }, log).catch(function () {});
                signals.watch('de.bmw.infrastructure.VehicleInformation', '1', {
                    statusGearboxDrive: function (v) { state.gear = extractGear(v, 0); state.gearAt = Date.now(); state.connected = true; }
                }, log).catch(function () {});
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

            function draw() {
                const cv = ctx.canvas(1600, 520);
                const fullH = 520 + (cv.extra || 0);
                const A = FS ? FS.area(cv) : { x: 96, y: 46, right: 1580, bottom: 512 };
                const txt = function (s, x, y, size, color, bold, align) {
                    cv.text(clean(s), x, y, size, color, { font: bold ? 'bold' : 'label', literal: true, align: align || 'left' });
                };
                const rr = function (x, y, w, h, r, c) { cv.roundRect(x, y, w, h, r, c); };

                cv.fillRect(0, 0, 1600, fullH, '#05080d');
                const baseSlot = slotFor(state.shownKey);
                if (baseSlot && cv.image) cv.image(baseSlot, 0, 0, 1600, fullH);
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
                    state.diag = !state.diag; requestRender();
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

                /* diagnostics overlay, one photo */
                if (state.diag) {
                    const dx = A.x + 40, dy = A.y + 52, dw = A.right - A.x - 80, dh = barY - dy - 60;
                    rr(dx, dy, dw, dh, 22, '#0a101cf2');
                    txt('X7 Seats diagnostics, read only probe', dx + 26, dy + 40, 24, '#ffffff', true);
                    txt('No movement commands sent. Speed ' +
                        (state.speed == null ? 'unknown' : state.speed) + ', gear ' +
                        (state.gear || 'unknown') + (moving() ? ', MOVING' : '') +
                        ', connected ' + state.connected,
                        dx + 26, dy + 72, 17, '#b9c9dc', false);
                    txt('Safety gate (fail-closed): ' + trunc(gate.reasons.join('; ') || 'allowed', 104),
                        dx + 26, dy + 96, 15, '#ffd60a', false);
                    txt(SEATS.map(function (k) {
                        const st = state.seatStates[k];
                        return k + ' req ' + STATE_NAMES[st.requested] + ' / confirmed ' +
                            (st.confirmed == null ? 'UNKNOWN' : STATE_NAMES[st.confirmed]) + ' / ' + st.operation;
                    }).join('   '), dx + 26, dy + 120, 14, '#dce8f5', false);
                    txt('SeatCommandProxy: ' + (state.iface.proxy || 'unknown') +
                        '   ComfortFunctionIuK: ' + (state.iface.comfort || 'unknown') +
                        '   SeatFunction: ' + (state.iface.seatfn || 'unknown'),
                        dx + 26, dy + 144, 16, '#dce8f5', false);
                    let ly = dy + 172;
                    if (state.probe && state.probe.enums && state.probe.enums.length) {
                        txt('Seat enums in X7 catalog (' + state.probe.enums.length + '):', dx + 26, ly, 16, '#ffd60a', true); ly += 24;
                        let line = '';
                        state.probe.enums.forEach(function (e) {
                            if ((line + ' ' + e).length > 112) { txt(line, dx + 42, ly, 14, '#eaf2fb', false); ly += 21; line = e; }
                            else line = line ? line + '  ' + e : e;
                        });
                        if (line) { txt(line, dx + 42, ly, 14, '#eaf2fb', false); ly += 28; }
                    }
                    if (!state.probe) {
                        txt('Catalog read failed: ' + trunc(state.probeError || '', 90), dx + 26, ly, 17, '#ffd60a', false);
                    } else if (!state.probe.matches.length) {
                        txt(state.probe.total + ' interfaces, no seat matches found.', dx + 26, ly, 17, '#ffd60a', false);
                    } else {
                        state.probe.matches.slice(0, 5).forEach(function (m) {
                            txt(trunc(m.name, 78), dx + 26, ly, 17, '#eaf2fb', true);
                            ly += 24;
                            const detail = (m.instances.length ? 'inst ' + m.instances.join(',') + '  ' : '') +
                                (m.methods.length ? 'methods ' + m.methods.join(', ') : '') +
                                (m.fields.length ? '  fields ' + m.fields.join(', ') : '');
                            txt(trunc(detail || 'no methods or fields listed', 118), dx + 42, ly, 15, '#8e96a6', false);
                            ly += 30;
                            if (ly > dy + dh - 30) return;
                        });
                        if (state.probe.matches.length > 5)
                            txt('+' + (state.probe.matches.length - 5) + ' more matches in log', dx + 26, ly, 15, '#8e96a6', false);
                    }
                    if (FS) FS.button(cv, 'diagclose', dx, dy, dw, dh, function () {
                        state.diag = false; requestRender();
                    }, { r: 22, slop: 0 });
                }
                return cv;
            }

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
    module.exports = { keyOf, stepsTo, extractSpeed, extractGear, probeScan, enumLiterals, REGIONS, core };
}
