'use strict';
/* X7 Seats v11 layered 3D cabin scene compositor (pure JS, zlib only).
   Uses the verified preview-fluid-v11 assets:
   - Static empty cabin plate (1200x390, pure #000000 outer edges)
   - Four independent 3D SDF Merino leather seat tracks:
       * 2L (independent bench): fold (1400ms) + tilt easy-entry (1200ms)
       * 2R (+ center armrest unit moving together): fold (1400ms) + tilt (1200ms)
       * 3L, 3R (R3_OFF_X = 1.29): fold (1400ms)
   - Floor contact shadows combined via max() (no double-darkening)
   - 2-bit AA edge alpha for crisp curved leather edges, zero ghosting,
     zero zombie headrests.
   - Output seat-zone patch is 642x340 (strictly <= mgu-render/1 1024px cap). */

const zlib = require('zlib');

const IMG_W = 1200;
const IMG_H = 390;
const FOLD_DURATION_MS = 1400;
const TILT_DURATION_MS = 1200;
const ANIM_DURATION_MS = FOLD_DURATION_MS;
const ANIM_FRAME_MS = 50;
const STEP_MS = 50;
const MAX_TILE_DIM = 1024;
const R3_OFF_X = 1.29;
const DEPTH_ORDER = ['3L', '3R', '2L', '2R'];
const AA_LUT = [0, 85 / 255, 170 / 255, 1];

function clamp01(x) {
    if (typeof x !== 'number' || !isFinite(x)) return 0;
    return x < 0 ? 0 : x > 1 ? 1 : x;
}
function normState(st) {
    return (st === 0 || st === 1 || st === 2) ? st : 0;
}
function smoothstep(x) {
    const t = clamp01(x);
    return t * t * (3 - 2 * t);
}

/* Duration depends on transition type: tilt 1200ms, fold 1400ms. */
function durationForTransition(stFrom, stTo) {
    const a = normState(stFrom);
    const b = normState(stTo);
    if (a === b) return 0;
    if ((a === 0 && b === 2) || (a === 2 && b === 0)) {
        return TILT_DURATION_MS;
    }
    return FOLD_DURATION_MS;
}

/* Pure timing helper: maps elapsed ms -> { raw, eased, done }. */
function sampleTiming(elapsedMs, durationMs) {
    const dur = durationMs > 0 ? durationMs : FOLD_DURATION_MS;
    const raw = clamp01(elapsedMs / dur);
    return { raw: raw, eased: smoothstep(raw), done: raw >= 1 };
}

/* Map a seat state (0=upright, 1=folded, 2=tilt) to static v11 pose. */
function poseForState(st, foldSteps, tiltSteps) {
    const s = normState(st);
    const fs = foldSteps > 0 ? foldSteps : 28;
    const ts = tiltSteps > 0 ? tiltSteps : 24;
    if (s === 1) return { track: 'fold', step: fs };
    if (s === 2) return { track: 'tilt', step: ts };
    return { track: 'fold', step: 0 };
}

function posesFromState(seats, foldSteps, tiltSteps) {
    const s = seats && typeof seats === 'object' ? seats : {};
    const fs = foldSteps > 0 ? foldSteps : 28;
    const ts = tiltSteps > 0 ? tiltSteps : 24;
    const r3 = function (v) { return normState(v) === 2 ? 0 : normState(v); };
    return {
        '2L': poseForState(s['2L'], fs, ts),
        '2R': poseForState(s['2R'], fs, ts),
        '3L': poseForState(r3(s['3L']), fs, ts),
        '3R': poseForState(r3(s['3R']), fs, ts)
    };
}

/* Map transition (stFrom -> stTo) at raw progress [0,1] to { track, step }.
   Note: the baked v11 frames already have smoothstep easing baked into
   their 0..foldSteps / 0..tiltSteps indices, so linear indexing gives
   the exact preview-fluid-v11 motion curve!
   2 <-> 1 transitions pass cleanly through upright (0) without jumping. */
function sampleTransitionPose(stFrom, stTo, rawProgress, foldSteps, tiltSteps) {
    const fs = foldSteps > 0 ? foldSteps : 28;
    const ts = tiltSteps > 0 ? tiltSteps : 24;
    const a = normState(stFrom);
    const b = normState(stTo);
    const p = clamp01(rawProgress);
    const clampStep = function (v, max) {
        if (typeof v !== 'number' || !isFinite(v)) return 0;
        const r = Math.round(v);
        return r < 0 ? 0 : r > max ? max : r;
    };
    if (a === b) return poseForState(a, fs, ts);
    if (a === 0 && b === 1) return { track: 'fold', step: clampStep(p * fs, fs) };
    if (a === 1 && b === 0) return { track: 'fold', step: clampStep((1 - p) * fs, fs) };
    if (a === 0 && b === 2) return { track: 'tilt', step: clampStep(p * ts, ts) };
    if (a === 2 && b === 0) return { track: 'tilt', step: clampStep((1 - p) * ts, ts) };
    /* 2 <-> 1 passes smoothly through upright (0) */
    const split = TILT_DURATION_MS / (TILT_DURATION_MS + FOLD_DURATION_MS);
    if (a === 2 && b === 1) {
        if (p < split) return { track: 'tilt', step: clampStep((1 - p / split) * ts, ts) };
        return { track: 'fold', step: clampStep(((p - split) / (1 - split)) * fs, fs) };
    }
    if (a === 1 && b === 2) {
        const inv = 1 - split;
        if (p < inv) return { track: 'fold', step: clampStep((1 - p / inv) * fs, fs) };
        return { track: 'tilt', step: clampStep(((p - inv) / split) * ts, ts) };
    }
    return poseForState(b, fs, ts);
}

/* Nearest baked index in sorted array ids. */
function nearestIdx(ids, targetStep) {
    if (!ids || !ids.length) return 0;
    let best = 0, bestD = Math.abs(ids[0] - targetStep);
    for (let i = 1; i < ids.length; i++) {
        const d = Math.abs(ids[i] - targetStep);
        if (d < bestD) { bestD = d; best = i; }
    }
    return best;
}

function unpack2Bit(packed, n) {
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
        out[i] = (packed[i >> 2] >> (6 - ((i & 3) << 1))) & 3;
    }
    return out;
}

function unpack4Bit(packed, n) {
    const out = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
        out[i] = (i & 1) === 0 ? (packed[i >> 1] >> 4) & 15 : packed[i >> 1] & 15;
    }
    return out;
}

function createScene(bundle) {
    if (!bundle || !bundle.bg || !bundle.palette || !bundle.units) {
        throw new Error('Invalid v11 image bundle');
    }
    const w = bundle.w || IMG_W;
    const h = bundle.h || IMG_H;
    const bgIdx = zlib.inflateSync(Buffer.from(bundle.bg, 'base64'));
    const bgPal = bundle.palette;
    const shadowOpacity = typeof bundle.shadowOpacity === 'number' ? bundle.shadowOpacity : 0.76;
    const foldSteps = bundle.foldSteps || 28;
    const tiltSteps = bundle.tiltSteps || 24;
    const depthOrder = bundle.depthOrder || DEPTH_ORDER;
    const unionBox = bundle.unionBox || [0, 0, w, h];

    /* Small LRU frame cache so RAM stays lean on the head unit. */
    const frameCache = new Map();
    const CACHE_MAX = 32;

    function decodeFrame(unitName, track, step) {
        const u = bundle.units[unitName];
        if (!u || !Array.isArray(u.box) || u.box.length < 4 ||
            !Array.isArray(u.sbox) || u.sbox.length < 4 ||
            !Array.isArray(u.palette)) {
            return null;
        }
        const safeStep = (typeof step === 'number' && isFinite(step) && step > 0) ? step : 0;
        let actualTrack = track;
        let arr, ids;
        if (actualTrack === 'tilt' && Array.isArray(u.tilt) && u.tilt.length > 0 &&
            Array.isArray(u.tiltIdx) && u.tiltIdx.length > 0 && safeStep > 0) {
            ids = u.tiltIdx;
            const slot = nearestIdx(ids, safeStep);
            const tiltIdx = slot - 1; // tilt[0] shares fold[0]
            if (ids[slot] === 0 || tiltIdx < 0 || tiltIdx >= u.tilt.length || !u.tilt[tiltIdx]) {
                actualTrack = 'fold';
                arr = u.fold;
                ids = u.foldIdx;
            } else {
                arr = u.tilt;
                const key = unitName + ':t:' + slot;
                if (frameCache.has(key)) {
                    const hit = frameCache.get(key);
                    frameCache.delete(key);
                    frameCache.set(key, hit);
                    return hit;
                }
                return inflateAndCache(key, arr[tiltIdx], u);
            }
        } else {
            actualTrack = 'fold';
            arr = u.fold;
            ids = u.foldIdx;
        }
        if (!Array.isArray(arr) || !arr.length) return null;
        let slot = nearestIdx(ids, actualTrack === 'tilt' ? 0 : safeStep);
        if (slot < 0) slot = 0;
        if (slot >= arr.length) slot = arr.length - 1;
        const entry = arr[slot];
        if (!entry) return null;
        const key = unitName + ':f:' + slot;
        if (frameCache.has(key)) {
            const hit = frameCache.get(key);
            frameCache.delete(key);
            frameCache.set(key, hit);
            return hit;
        }
        return inflateAndCache(key, entry, u);
    }

    function inflateAndCache(key, entry, u) {
        if (!Array.isArray(entry) || !entry[0] || !entry[1]) return null;
        const nFg = u.box[2] * u.box[3];
        const nSh = u.sbox[2] * u.sbox[3];
        if (!(nFg > 0) || !(nSh > 0)) return null;
        let idx, sh, aa = null;
        try {
            idx = zlib.inflateSync(Buffer.from(entry[0], 'base64'));
            sh = unpack4Bit(zlib.inflateSync(Buffer.from(entry[1], 'base64')), nSh);
            if (u.aa && entry[2]) {
                aa = unpack2Bit(zlib.inflateSync(Buffer.from(entry[2], 'base64')), nFg);
            }
        } catch (e) {
            return null;
        }
        if (idx.length < nFg || sh.length < nSh || (aa && aa.length < nFg)) {
            return null;
        }
        const decoded = { idx: idx, sh: sh, aa: aa, u: u };
        frameCache.set(key, decoded);
        if (frameCache.size > CACHE_MAX) {
            const oldest = frameCache.keys().next().value;
            frameCache.delete(oldest);
        }
        return decoded;
    }

    function renderBgTileRgba(x0, tw) {
        const bx0 = Math.max(0, Math.min(w, x0 | 0));
        const btw = Math.max(0, Math.min(w - bx0, tw | 0));
        const rgba = Buffer.alloc(btw * h * 4);
        const bgLen = bgIdx.length;
        const palLen = bgPal.length;
        for (let y = 0; y < h; y++) {
            const row = y * w + bx0;
            let o = y * btw * 4;
            for (let x = 0; x < btw; x++) {
                const bi = row + x;
                const p = bi < bgLen ? bgIdx[bi] * 3 : -1;
                if (p >= 0 && p + 2 < palLen) {
                    rgba[o++] = bgPal[p];
                    rgba[o++] = bgPal[p + 1];
                    rgba[o++] = bgPal[p + 2];
                } else {
                    rgba[o++] = 0; rgba[o++] = 0; rgba[o++] = 0;
                }
                rgba[o++] = 255;
            }
        }
        return rgba;
    }

    /* Ping-pong scratch buffers for the union seat-zone patch so a buffer
       handed to record.setImage is never overwritten by the very next tick
       while IPC is still draining. */
    const patchCache = { w: 0, h: 0, rgbas: [null, null], idx: 0, shad: null };

    function renderRegion(poses, box) {
        if (!Array.isArray(box) || box.length < 4) return null;
        const rx0 = Math.max(0, box[0] | 0);
        const ry0 = Math.max(0, box[1] | 0);
        const rx1 = Math.min(w, box[2] | 0);
        const ry1 = Math.min(h, box[3] | 0);
        const rw = rx1 - rx0;
        const rh = ry1 - ry0;
        if (rw <= 0 || rh <= 0) return null;

        let rgba, shad;
        if (patchCache.w === rw && patchCache.h === rh &&
            patchCache.rgbas[0] && patchCache.rgbas[1] && patchCache.shad) {
            patchCache.idx ^= 1;
            rgba = patchCache.rgbas[patchCache.idx];
            shad = patchCache.shad;
            shad.fill(0);
        } else {
            const bytes = rw * rh * 4;
            patchCache.rgbas = [Buffer.alloc(bytes), Buffer.alloc(bytes)];
            patchCache.idx = 0;
            rgba = patchCache.rgbas[0];
            shad = new Uint8Array(rw * rh);
            patchCache.w = rw; patchCache.h = rh;
            patchCache.shad = shad;
        }

        /* 1. Fill clean empty cabin background */
        const bgLen = bgIdx.length;
        const bgPalLen = bgPal.length;
        for (let y = 0; y < rh; y++) {
            const row = (ry0 + y) * w + rx0;
            let o = y * rw * 4;
            for (let x = 0; x < rw; x++) {
                const bi = row + x;
                const p = bi < bgLen ? bgIdx[bi] * 3 : -1;
                if (p >= 0 && p + 2 < bgPalLen) {
                    rgba[o++] = bgPal[p];
                    rgba[o++] = bgPal[p + 1];
                    rgba[o++] = bgPal[p + 2];
                } else {
                    rgba[o++] = 0; rgba[o++] = 0; rgba[o++] = 0;
                }
                rgba[o++] = 255;
            }
        }

        /* 2. Decode active frames & combine floor shadows via max() */
        const active = [];
        for (let i = 0; i < depthOrder.length; i++) {
            const name = depthOrder[i];
            const pose = (poses && poses[name]) || { track: 'fold', step: 0 };
            const fr = decodeFrame(name, pose.track, pose.step);
            if (!fr) continue;
            active.push(fr);

            const sb = fr.u.sbox; // [sbx0, sby0, sw, sh_h] (half-res shadow)
            const sbx0 = sb[0], sby0 = sb[1], sw = sb[2], shH = sb[3];
            const sx0 = Math.max(rx0, sbx0);
            const sy0 = Math.max(ry0, sby0);
            const sx1 = Math.min(rx1, sbx0 + sw * 2);
            const sy1 = Math.min(ry1, sby0 + shH * 2);
            const shBuf = fr.sh;
            const shLen = shBuf.length;
            for (let gy = sy0; gy < sy1; gy++) {
                const dy = gy - ry0;
                const sy = (gy - sby0) >> 1;
                const sRow = sy * sw;
                const dRow = dy * rw;
                for (let gx = sx0; gx < sx1; gx++) {
                    const si = sRow + ((gx - sbx0) >> 1);
                    if (si >= shLen) continue;
                    const v = shBuf[si];
                    const di = dRow + (gx - rx0);
                    if (v > shad[di]) shad[di] = v;
                }
            }
        }

        /* Apply combined shadow darkened multiplicatively onto clean bg */
        const shScale = shadowOpacity / 15;
        for (let i = 0, o = 0; i < rw * rh; i++, o += 4) {
            const sv = shad[i];
            if (sv) {
                const mult = 1 - sv * shScale;
                rgba[o] = (rgba[o] * mult) | 0;
                rgba[o + 1] = (rgba[o + 1] * mult) | 0;
                rgba[o + 2] = (rgba[o + 2] * mult) | 0;
            }
        }

        /* 3. Alpha-composite each unit in depth order (3L, 3R, 2L, 2R+center) */
        for (let i = 0; i < active.length; i++) {
            const fr = active[i];
            const u = fr.u;
            const bx = u.box; // [bx0, by0, cw, ch]
            const bx0 = bx[0], by0 = bx[1], cw = bx[2], ch = bx[3];
            const cx0 = Math.max(rx0, bx0);
            const cy0 = Math.max(ry0, by0);
            const cx1 = Math.min(rx1, bx0 + cw);
            const cy1 = Math.min(ry1, by0 + ch);
            const idx = fr.idx;
            const idxLen = idx.length;
            const aa = fr.aa;
            const aaLen = aa ? aa.length : 0;
            const pal = u.palette;
            const palLen = pal.length;

            for (let gy = cy0; gy < cy1; gy++) {
                const ly = gy - by0;
                const sRow = ly * cw;
                const dRow = (gy - ry0) * rw;
                for (let gx = cx0; gx < cx1; gx++) {
                    const si = sRow + (gx - bx0);
                    if (si >= idxLen) continue;
                    const ci = idx[si];
                    if (ci === 0) continue;
                    const p = ci * 3;
                    if (p + 2 >= palLen) continue;
                    const o = (dRow + (gx - rx0)) * 4;
                    if (!aa || si >= aaLen) {
                        rgba[o] = pal[p];
                        rgba[o + 1] = pal[p + 1];
                        rgba[o + 2] = pal[p + 2];
                    } else {
                        const al = aa[si];
                        if (al === 3) {
                            rgba[o] = pal[p];
                            rgba[o + 1] = pal[p + 1];
                            rgba[o + 2] = pal[p + 2];
                        } else if (al > 0) {
                            const a = AA_LUT[al];
                            const inv = 1 - a;
                            rgba[o] = (rgba[o] * inv + pal[p] * a + 0.5) | 0;
                            rgba[o + 1] = (rgba[o + 1] * inv + pal[p + 1] * a + 0.5) | 0;
                            rgba[o + 2] = (rgba[o + 2] * inv + pal[p + 2] * a + 0.5) | 0;
                        }
                    }
                }
            }
        }

        return { x0: rx0, y0: ry0, w: rw, h: rh, rgba: rgba };
    }

    return {
        w: w,
        h: h,
        foldSteps: foldSteps,
        tiltSteps: tiltSteps,
        depthOrder: depthOrder,
        unionBox: unionBox,
        r3OffX: bundle.r3OffX || R3_OFF_X,
        shadowOpacity: shadowOpacity,
        renderBgTileRgba: renderBgTileRgba,
        renderSeatZone: function (poses) {
            return renderRegion(poses, unionBox);
        },
        renderFullSceneRgba: function (poses) {
            return renderRegion(poses, [0, 0, w, h]);
        },
        posesFromState: function (seats) {
            return posesFromState(seats, foldSteps, tiltSteps);
        },
        sampleTransitionPose: function (stFrom, stTo, rawProgress) {
            return sampleTransitionPose(stFrom, stTo, rawProgress, foldSteps, tiltSteps);
        },
        decodeFrame: decodeFrame
    };
}

module.exports = {
    IMG_W: IMG_W,
    IMG_H: IMG_H,
    FOLD_DURATION_MS: FOLD_DURATION_MS,
    TILT_DURATION_MS: TILT_DURATION_MS,
    ANIM_DURATION_MS: ANIM_DURATION_MS,
    ANIM_FRAME_MS: ANIM_FRAME_MS,
    STEP_MS: STEP_MS,
    MAX_TILE_DIM: MAX_TILE_DIM,
    R3_OFF_X: R3_OFF_X,
    DEPTH_ORDER: DEPTH_ORDER,
    clamp01: clamp01,
    smoothstep: smoothstep,
    durationForTransition: durationForTransition,
    sampleTiming: sampleTiming,
    poseForState: poseForState,
    posesFromState: posesFromState,
    sampleTransitionPose: sampleTransitionPose,
    createScene: createScene
};
