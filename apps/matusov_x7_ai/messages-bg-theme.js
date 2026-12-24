'use strict';
/* BMW Messages 8.34.0 background settings, color/blur helpers,
   Settings > Background layout, and knob focus helpers.
   Pure & Node-8 compatible (no optional chaining, nullish coalescing, or spread). */

const BG_SLOT = 9300;
const BG_TILE_SLOT_BASE = 9310; // 9310..9315 for 6 photo tiles
const BG_COLOR_TILE_SLOT = 9316;
const BG_WHEEL_SLOT = 9320;

const BG_MODES = [
    { id: 'default',   label: 'Default',     kind: 'default', file: null },
    { id: 'color',     label: 'Color',       kind: 'color',   file: null },
    { id: 'bamboo',    label: 'Bamboo X7',   kind: 'photo',   file: 'bamboo' },
    { id: 'interior',  label: 'Interior',    kind: 'photo',   file: 'interior' },
    { id: 'alpine',    label: 'Alpine Mist', kind: 'photo',   file: 'alpine' },
    { id: 'road',      label: 'Open Road',   kind: 'photo',   file: 'road' },
    { id: 'redforest', label: 'Red Forest',  kind: 'photo',   file: 'redforest' },
    { id: 'neonm',     label: 'Neon M',      kind: 'photo',   file: 'neonm' }
];

const BG_MODE_IDS = BG_MODES.map(function (m) { return m.id; });
const BG_PHOTO_MODES = BG_MODES.filter(function (m) { return m.kind === 'photo'; });

const BG_ALIGN_MIN = -50;
const BG_ALIGN_MAX = 50;
const BG_ALIGN_DEFAULT = 0;
const BG_ALIGN_MAX_OFFSET_PX = 32;
const BG_ALIGN_DETENT = 4;
const BG_ALIGN_DOUBLE_TAP_MS = 380;
const BG_ALIGN_RESERVE_W = 114;

function defaultAlignByPhoto() {
    const out = {};
    for (let i = 0; i < BG_PHOTO_MODES.length; i++) {
        out[BG_PHOTO_MODES[i].id] = BG_ALIGN_DEFAULT;
    }
    return out;
}

function alignSettingKey(photoId) {
    return 'bgAlign_' + photoId;
}

const BG_DEFAULTS = {
    mode: 'default',
    color: '#9b7b2f',
    darkness: 59,
    blur: 30,
    alignByPhoto: defaultAlignByPhoto()
};

const BG_SETTING_KEYS = {
    mode: 'bgMode',
    color: 'bgColor',
    darkness: 'bgDarkness',
    blur: 'bgBlur',
    blurMigrated8345: 'bgBlurMigrated8345'
};

const BG_BLUR_MAX_RADIUS = 8;
const BG_TILE_W = 330;
const BG_TILE_H = 264;
const BG_WHEEL_SIZE = 164;
const BG_QUEUE_TICK_MS = 100;

// Subtle dark M vertical gradient for left nav rail right edge (~3px wide).
const M_EDGE_STOPS = [
    [0.00, '#1670ad'],
    [0.18, '#1a5a9e'],
    [0.45, '#19357e'],
    [0.68, '#3f1e58'],
    [1.00, '#7d152b']
];

// BMW M tri-color bar under Settings > Background title.
const M_BAR_COLORS = ['#22a2e8', '#1f44b8', '#d41f3a'];

// Soft glass UI palette used when background mode is active ('color' or photo).
const SOFT_THEME = {
    railGlass: '#05080ee0',
    panelGlass: '#0a0f18b8',
    panelGlassStrong: '#0a0f18d4',
    settingsGlass: '#090d16d9',
    panelEdge: '#ffffff12',       // ultra-low contrast, no harsh white border
    divider: '#ffffff12',         // low contrast grey divider
    selectedFill: '#ffffff1e',    // soft fill, no outline
    segTrack: '#070a10c8',
    segActive: '#ffffff24',
    incomingBubble: '#2a3242e8',
    outgoingBubble: '#0a6ee6',
    controlFill: '#242c3ad9',
    bmwBlue: '#2ea8ff',
    bmwBlueTrack: '#2b9bf4',
    sliderTrackBg: '#e2e8f2e0',
    settingsActiveFill: '#122848e0',
    settingsActiveEdge: '#2ea8ff55',
    navHomeActiveFill: '#0e74e8',
    focusIndicator: '#2ea8ff'
};

const CCU_TILT = {
    1: 'N', 2: 'N',
    4: 'E', 5: 'E',
    7: 'S', 8: 'S',
    10: 'W', 11: 'W'
};

function clampNum(v, lo, hi, fallback) {
    const n = Number(v);
    if (!isFinite(n)) return fallback;
    return Math.min(hi, Math.max(lo, n));
}

function normalizeHexColor(c, fallback) {
    const fb = fallback || BG_DEFAULTS.color;
    if (typeof c !== 'string') return fb;
    const s = c.trim().toLowerCase();
    const m = /^#([0-9a-f]{6})$/.exec(s);
    if (m) return '#' + m[1];
    const m3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s);
    if (m3) return '#' + m3[1] + m3[1] + m3[2] + m3[2] + m3[3] + m3[3];
    return fb;
}

function bgModeMeta(modeId) {
    for (let i = 0; i < BG_MODES.length; i++) {
        if (BG_MODES[i].id === modeId) return BG_MODES[i];
    }
    return BG_MODES[0];
}

function normalizeAlignValue(v) {
    if (v === undefined || v === null || v === '') return BG_ALIGN_DEFAULT;
    const n = Number(v);
    if (!isFinite(n)) return BG_ALIGN_DEFAULT;
    const r = Math.round(Math.min(BG_ALIGN_MAX, Math.max(BG_ALIGN_MIN, n)));
    return r === 0 ? 0 : r;
}

function normalizeAlignByPhoto(raw) {
    const out = defaultAlignByPhoto();
    if (!raw || typeof raw !== 'object') return out;
    for (let i = 0; i < BG_PHOTO_MODES.length; i++) {
        const id = BG_PHOTO_MODES[i].id;
        if (Object.prototype.hasOwnProperty.call(raw, id)) {
            out[id] = normalizeAlignValue(raw[id]);
        }
    }
    return out;
}

function alignEnabledForMode(modeId) {
    return bgModeMeta(modeId).kind === 'photo';
}

function alignValueForPhoto(bg, modeId) {
    const m = modeId !== undefined ? modeId : (bg && bg.mode);
    if (!alignEnabledForMode(m)) return BG_ALIGN_DEFAULT;
    const map = bg && bg.alignByPhoto;
    if (!map || typeof map !== 'object') return BG_ALIGN_DEFAULT;
    if (!Object.prototype.hasOwnProperty.call(map, m)) return BG_ALIGN_DEFAULT;
    return normalizeAlignValue(map[m]);
}

function alignOffsetPx(value, maxPx) {
    const max = (maxPx !== undefined && isFinite(Number(maxPx))) ? Number(maxPx) : BG_ALIGN_MAX_OFFSET_PX;
    const v = normalizeAlignValue(value);
    const px = Math.round(v / BG_ALIGN_MAX * max);
    return px === 0 ? 0 : px;
}

function photoBgDrawRect(fullH, bg, modeId, maxPx) {
    const max = (maxPx !== undefined && isFinite(Number(maxPx))) ? Number(maxPx) : BG_ALIGN_MAX_OFFSET_PX;
    const m = modeId !== undefined ? modeId : (bg && bg.mode);
    const val = alignValueForPhoto(bg, m);
    const off = alignOffsetPx(val, max);
    const y = -max + off;
    return { x: 0, y: y === 0 ? 0 : y, w: 1600, h: fullH + max * 2, offsetPx: off };
}

function normalizeBgSettings(raw) {
    const o = raw && typeof raw === 'object' ? raw : {};
    const mode = BG_MODE_IDS.indexOf(o.mode) >= 0 ? o.mode : BG_DEFAULTS.mode;
    return {
        mode: mode,
        color: normalizeHexColor(o.color, BG_DEFAULTS.color),
        darkness: Math.round(clampNum(o.darkness, 0, 100, BG_DEFAULTS.darkness)),
        blur: Math.round(clampNum(o.blur, 0, 100, BG_DEFAULTS.blur)),
        alignByPhoto: normalizeAlignByPhoto(o.alignByPhoto)
    };
}

function mergeBgSettingsPatch(curBg, patch) {
    const base = normalizeBgSettings(curBg);
    const p = patch && typeof patch === 'object' ? patch : {};
    const next = {
        mode: Object.prototype.hasOwnProperty.call(p, 'mode') ? p.mode : base.mode,
        color: Object.prototype.hasOwnProperty.call(p, 'color') ? p.color : base.color,
        darkness: Object.prototype.hasOwnProperty.call(p, 'darkness') ? p.darkness : base.darkness,
        blur: Object.prototype.hasOwnProperty.call(p, 'blur') ? p.blur : base.blur,
        alignByPhoto: base.alignByPhoto
    };
    if (p.alignByPhoto && typeof p.alignByPhoto === 'object') {
        const mergedAlign = Object.assign({}, base.alignByPhoto);
        for (let i = 0; i < BG_PHOTO_MODES.length; i++) {
            const id = BG_PHOTO_MODES[i].id;
            if (Object.prototype.hasOwnProperty.call(p.alignByPhoto, id)) {
                mergedAlign[id] = p.alignByPhoto[id];
            }
        }
        next.alignByPhoto = mergedAlign;
    }
    return normalizeBgSettings(next);
}

function loadBgSettings(store) {
    if (!store || typeof store.get !== 'function') return normalizeBgSettings(null);
    let mode, color, darkness, blur, migrated;
    const alignByPhoto = defaultAlignByPhoto();
    try { mode = store.get(BG_SETTING_KEYS.mode); } catch (e) {}
    try { color = store.get(BG_SETTING_KEYS.color); } catch (e) {}
    try { darkness = store.get(BG_SETTING_KEYS.darkness); } catch (e) {}
    try { blur = store.get(BG_SETTING_KEYS.blur); } catch (e) {}
    try { migrated = store.get(BG_SETTING_KEYS.blurMigrated8345); } catch (e) {}
    for (let i = 0; i < BG_PHOTO_MODES.length; i++) {
        const id = BG_PHOTO_MODES[i].id;
        let av;
        try { av = store.get(alignSettingKey(id)); } catch (e) {}
        alignByPhoto[id] = normalizeAlignValue(av);
    }
    const res = normalizeBgSettings({
        mode: mode,
        color: color,
        darkness: darkness === undefined || darkness === null || darkness === '' ? BG_DEFAULTS.darkness : Number(darkness),
        blur: blur === undefined || blur === null || blur === '' ? BG_DEFAULTS.blur : Number(blur),
        alignByPhoto: alignByPhoto
    });
    const isMigrated = migrated === '1' || migrated === true;
    if (!isMigrated) {
        const hadBlur = blur !== undefined && blur !== null && blur !== '';
        if (hadBlur && Math.round(Number(blur)) === 62) {
            res.blur = BG_DEFAULTS.blur;
            if (typeof store.set === 'function') {
                try { store.set(BG_SETTING_KEYS.blur, String(res.blur)); } catch (e) {}
            }
        }
        const hadDarkness = darkness !== undefined && darkness !== null && darkness !== '';
        if (hadDarkness && Number(darkness) === 78) {
            res.darkness = BG_DEFAULTS.darkness;
            if (typeof store.set === 'function') {
                try { store.set(BG_SETTING_KEYS.darkness, String(res.darkness)); } catch (e) {}
            }
        }
        if (typeof store.set === 'function') {
            try { store.set(BG_SETTING_KEYS.blurMigrated8345, '1'); } catch (e) {}
        }
    }
    return res;
}

function saveBgSettings(store, bg) {
    if (!store || typeof store.set !== 'function') return;
    const norm = normalizeBgSettings(bg);
    try { store.set(BG_SETTING_KEYS.mode, norm.mode); } catch (e) {}
    try { store.set(BG_SETTING_KEYS.color, norm.color); } catch (e) {}
    try { store.set(BG_SETTING_KEYS.darkness, String(norm.darkness)); } catch (e) {}
    try { store.set(BG_SETTING_KEYS.blur, String(norm.blur)); } catch (e) {}
    try { store.set(BG_SETTING_KEYS.blurMigrated8345, '1'); } catch (e) {}
    for (let i = 0; i < BG_PHOTO_MODES.length; i++) {
        const id = BG_PHOTO_MODES[i].id;
        try { store.set(alignSettingKey(id), String(norm.alignByPhoto[id])); } catch (e) {}
    }
}

function darknessAlpha(pct) {
    return clampNum(pct, 0, 100, BG_DEFAULTS.darkness) / 100;
}

function darknessAlphaByte(pct) {
    return Math.round(darknessAlpha(pct) * 255);
}

function blurRadiusForPercent(pct) {
    const p = clampNum(pct, 0, 100, BG_DEFAULTS.blur);
    if (p <= 0) return 0;
    return Math.max(1, Math.min(BG_BLUR_MAX_RADIUS, Math.round(p / 100 * BG_BLUR_MAX_RADIUS)));
}

function hexToRgb(hex) {
    const h = normalizeHexColor(hex, BG_DEFAULTS.color);
    return [
        parseInt(h.slice(1, 3), 16),
        parseInt(h.slice(3, 5), 16),
        parseInt(h.slice(5, 7), 16)
    ];
}

function toHex2(v) {
    const n = Math.max(0, Math.min(255, Math.round(v)));
    return (n < 16 ? '0' : '') + n.toString(16);
}

function rgbToHex(r, g, b) {
    return '#' + toHex2(r) + toHex2(g) + toHex2(b);
}

function hsvToRgb(hDeg, s, v) {
    const h = ((hDeg % 360) + 360) % 360;
    const sat = clampNum(s, 0, 1, 1);
    const val = clampNum(v, 0, 1, 1);
    const c = val * sat;
    const x = c * (1 - Math.abs((h / 60) % 2 - 1));
    const m = val - c;
    let r = 0, g = 0, b = 0;
    if (h < 60) { r = c; g = x; }
    else if (h < 120) { r = x; g = c; }
    else if (h < 180) { g = c; b = x; }
    else if (h < 240) { g = x; b = c; }
    else if (h < 300) { r = x; b = c; }
    else { r = c; b = x; }
    return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

function rgbToHsv(r, g, b) {
    const rn = clampNum(r, 0, 255, 0) / 255;
    const gn = clampNum(g, 0, 255, 0) / 255;
    const bn = clampNum(b, 0, 255, 0) / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const d = max - min;
    let h = 0;
    if (d > 1e-6) {
        if (max === rn) h = ((gn - bn) / d) % 6;
        else if (max === gn) h = (bn - rn) / d + 2;
        else h = (rn - gn) / d + 4;
        h *= 60;
        if (h < 0) h += 360;
    }
    const s = max <= 1e-6 ? 0 : d / max;
    return { h: h, s: s, v: max };
}

// Fast 3-pass separable running-sum box blur approximating a Gaussian.
// Only called when wallpaper mode or blur radius changes (never per frame).
function boxBlurRgba(src, w, h, radius, outBuf, tmpBuf) {
    const r = Math.max(0, Math.min(BG_BLUR_MAX_RADIUS, Math.round(radius || 0)));
    const len = w * h * 4;
    const out = outBuf && outBuf.length === len ? outBuf : new Uint8Array(len);
    if (r === 0) {
        out.set(src.subarray ? src.subarray(0, len) : src);
        for (let i = 3; i < len; i += 4) out[i] = 255;
        return out;
    }
    const tmp = tmpBuf && tmpBuf.length === len ? tmpBuf : new Uint8Array(len);
    const div = r * 2 + 1;
    const wm1 = w - 1, hm1 = h - 1;
    for (let pass = 0; pass < 3; pass++) {
        const s = pass === 0 ? src : out;
        // Horizontal pass
        for (let y = 0; y < h; y++) {
            const row = y * w;
            let ri = 0, gi = 0, bi = 0;
            for (let k = -r; k <= r; k++) {
                const cx = k < 0 ? 0 : (k > wm1 ? wm1 : k);
                const idx = (row + cx) * 4;
                ri += s[idx]; gi += s[idx + 1]; bi += s[idx + 2];
            }
            for (let x = 0; x < w; x++) {
                const di = (row + x) * 4;
                tmp[di] = (ri / div) | 0;
                tmp[di + 1] = (gi / div) | 0;
                tmp[di + 2] = (bi / div) | 0;
                tmp[di + 3] = 255;
                const xa = x + r + 1;
                const xr = x - r;
                const ia = (row + (xa > wm1 ? wm1 : xa)) * 4;
                const ir = (row + (xr < 0 ? 0 : xr)) * 4;
                ri += s[ia] - s[ir];
                gi += s[ia + 1] - s[ir + 1];
                bi += s[ia + 2] - s[ir + 2];
            }
        }
        // Vertical pass
        for (let x = 0; x < w; x++) {
            let ri = 0, gi = 0, bi = 0;
            for (let k = -r; k <= r; k++) {
                const cy = k < 0 ? 0 : (k > hm1 ? hm1 : k);
                const idx = (cy * w + x) * 4;
                ri += tmp[idx]; gi += tmp[idx + 1]; bi += tmp[idx + 2];
            }
            for (let y = 0; y < h; y++) {
                const di = (y * w + x) * 4;
                out[di] = (ri / div) | 0;
                out[di + 1] = (gi / div) | 0;
                out[di + 2] = (bi / div) | 0;
                out[di + 3] = 255;
                const ya = y + r + 1;
                const yr = y - r;
                const ia = ((ya > hm1 ? hm1 : ya) * w + x) * 4;
                const ir = ((yr < 0 ? 0 : yr) * w + x) * 4;
                ri += tmp[ia] - tmp[ir];
                gi += tmp[ia + 1] - tmp[ir + 1];
                bi += tmp[ia + 2] - tmp[ir + 2];
            }
        }
    }
    return out;
}

function applyRoundedAlpha(src, w, h, rad) {
    const out = new Uint8Array(w * h * 4);
    out.set(src.subarray ? src.subarray(0, w * h * 4) : src);
    const r = Math.max(0, Math.min(rad || 14, Math.floor(Math.min(w, h) / 2)));
    for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
            const cx = x < r ? r - x - 0.5 : (x >= w - r ? x - (w - r - 1) - 0.5 : 0);
            const cy = y < r ? r - y - 0.5 : (y >= h - r ? y - (h - r - 1) - 0.5 : 0);
            const di = (y * w + x) * 4;
            if (cx > 0 && cy > 0) {
                const d = Math.sqrt(cx * cx + cy * cy);
                if (d > r + 0.5) out[di + 3] = 0;
                else if (d > r - 0.8) out[di + 3] = Math.round(255 * Math.max(0, (r + 0.5 - d) / 1.3));
                else out[di + 3] = 255;
            } else {
                out[di + 3] = 255;
            }
        }
    }
    return out;
}

// Artistic M-inspired Color tile: smooth diagonal flow from light blue
// (top-left) through royal blue into rich magenta and crimson red (more red,
// NO black, NO M letter, fills tile edge to edge).
function generateColorTileRgba(w, h, rad) {
    const buf = new Uint8Array(w * h * 4);
    const stops = [
        [0.00, [48, 200, 255]],   // bright light blue
        [0.24, [30, 128, 248]],   // crisp BMW blue
        [0.44, [52, 72, 232]],    // royal blue
        [0.62, [156, 38, 178]],   // vivid magenta transition
        [0.80, [224, 32, 92]],    // crimson-magenta
        [1.00, [242, 34, 48]]     // vibrant M red
    ];
    for (let y = 0; y < h; y++) {
        const ny = y / Math.max(1, h - 1);
        for (let x = 0; x < w; x++) {
            const nx = x / Math.max(1, w - 1);
            // Smooth artistic flow weighted toward red in the lower-right
            const wave = Math.sin(nx * 2.7 - ny * 1.4) * 0.05;
            let t = nx * 0.62 + ny * 0.46 + wave;
            if (t < 0) t = 0;
            else if (t > 1) t = 1;
            let k = 0;
            while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
            const a = stops[k], b = stops[k + 1];
            const f = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
            // Subtle silk sheen across top-left corner (no black)
            const sheen = Math.max(0, 1 - Math.hypot(nx - 0.14, ny - 0.12) * 1.8) * 18;
            const di = (y * w + x) * 4;
            buf[di] = Math.min(255, Math.round(a[1][0] + (b[1][0] - a[1][0]) * f + sheen));
            buf[di + 1] = Math.min(255, Math.round(a[1][1] + (b[1][1] - a[1][1]) * f + sheen));
            buf[di + 2] = Math.min(255, Math.round(a[1][2] + (b[1][2] - a[1][2]) * f + sheen * 0.6));
            buf[di + 3] = 255;
        }
    }
    return rad > 0 ? applyRoundedAlpha(buf, w, h, rad) : buf;
}

// Smooth atmospheric Color-mode background tinted from the user's wheel color.
function generateColorModeBgRgba(w, h, hex) {
    const rgb = hexToRgb(hex);
    const hsv = rgbToHsv(rgb[0], rgb[1], rgb[2]);
    // Keep hue vivid enough to read through darkness overlay, softly shaded.
    const c1 = hsvToRgb(hsv.h, Math.min(1, Math.max(0.45, hsv.s)), Math.max(0.48, Math.min(0.92, hsv.v)));
    const c2 = hsvToRgb(hsv.h + 22, Math.min(1, Math.max(0.40, hsv.s * 0.9)), Math.max(0.26, c1[0] * 0.002 + hsv.v * 0.42));
    const c3 = hsvToRgb(hsv.h - 24, Math.min(1, Math.max(0.38, hsv.s * 0.85)), Math.max(0.18, hsv.v * 0.30));
    const buf = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y++) {
        const ny = y / Math.max(1, h - 1);
        for (let x = 0; x < w; x++) {
            const nx = x / Math.max(1, w - 1);
            const g1 = Math.max(0, 1 - Math.hypot((nx - 0.18) * 1.15, (ny - 0.22) * 1.15));
            const g2 = Math.max(0, 1 - Math.hypot((nx - 0.84) * 1.1, (ny - 0.78) * 1.1));
            const w1 = g1 * g1;
            const w2 = g2 * g2 * 0.85;
            const base = 1 - Math.min(1, (w1 + w2) * 0.75);
            const r = c3[0] * base + c1[0] * w1 * 0.82 + c2[0] * w2 * 0.65;
            const g = c3[1] * base + c1[1] * w1 * 0.82 + c2[1] * w2 * 0.65;
            const b = c3[2] * base + c1[2] * w1 * 0.82 + c2[2] * w2 * 0.65;
            const di = (y * w + x) * 4;
            buf[di] = Math.min(255, Math.round(r));
            buf[di + 1] = Math.min(255, Math.round(g));
            buf[di + 2] = Math.min(255, Math.round(b));
            buf[di + 3] = 255;
        }
    }
    return buf;
}

// Color wheel matching preview-bmw-modern.png: smooth HSV disc with slightly
// soft muted center and anti-aliased outer edge.
function generateColorWheelRgba(size) {
    const s = size | 0;
    const rad = s / 2;
    const buf = new Uint8Array(s * s * 4);
    for (let y = 0; y < s; y++) {
        for (let x = 0; x < s; x++) {
            const dx = x + 0.5 - rad;
            const dy = y + 0.5 - rad;
            const dist = Math.sqrt(dx * dx + dy * dy);
            const di = (y * s + x) * 4;
            if (dist > rad + 0.5) {
                buf[di + 3] = 0;
                continue;
            }
            const cov = dist > rad - 1.0 ? Math.max(0, Math.min(1, (rad + 0.5 - dist) / 1.5)) : 1;
            const normR = Math.min(1, dist / Math.max(1, rad - 1));
            // Angle aligned so red is right/bottom-right, green bottom, cyan/blue left, purple top
            const deg = ((Math.atan2(dy, dx) * 180 / Math.PI) + 360) % 360;
            const sat = 0.25 + normR * 0.75;
            const val = 0.44 + normR * 0.42;
            const rgb = hsvToRgb(deg, sat, val);
            buf[di] = rgb[0];
            buf[di + 1] = rgb[1];
            buf[di + 2] = rgb[2];
            buf[di + 3] = Math.round(cov * 255);
        }
    }
    return buf;
}

function wheelColorAtPoint(dx, dy, radius) {
    const rad = Math.max(1, radius || BG_WHEEL_SIZE / 2);
    const dist = Math.sqrt(dx * dx + dy * dy);
    const normR = Math.min(1, dist / rad);
    const deg = ((Math.atan2(dy, dx) * 180 / Math.PI) + 360) % 360;
    const sat = 0.25 + normR * 0.75;
    const val = 0.44 + normR * 0.42;
    const rgb = hsvToRgb(deg, sat, val);
    return rgbToHex(rgb[0], rgb[1], rgb[2]);
}

function wheelPointForColor(hex, radius) {
    const rad = Math.max(1, radius || BG_WHEEL_SIZE / 2);
    const rgb = hexToRgb(hex);
    const hsv = rgbToHsv(rgb[0], rgb[1], rgb[2]);
    const normR = Math.max(0, Math.min(1, (hsv.s - 0.25) / 0.75));
    const th = hsv.h * Math.PI / 180;
    return { x: Math.cos(th) * normR * rad, y: Math.sin(th) * normR * rad };
}

// Shared layout geometry for Settings > Background (draw + touch hit-test).
function computeBgSettingsLayout(left, right, panelY, panelH) {
    const cardX = left + 26;
    const cardW = right - left - 52;
    const cardY = panelY + 86;
    const cardH = Math.min(panelH - 122, 392);
    const padX = 24;
    const tileGap = 13;
    const tileCount = BG_MODES.length;
    const availTileW = cardW - padX * 2 - tileGap * (tileCount - 1);
    const tileW = Math.floor(availTileW / tileCount);
    const tileH = Math.min(132, Math.max(106, Math.round(tileW * 0.88)));
    const tileY = cardY + 24;
    const tiles = [];
    const totalTilesW = tileW * tileCount + tileGap * (tileCount - 1);
    const tileStartX = cardX + Math.round((cardW - totalTilesW) / 2);
    for (let i = 0; i < tileCount; i++) {
        tiles.push({
            id: BG_MODES[i].id,
            label: BG_MODES[i].label,
            kind: BG_MODES[i].kind,
            x: tileStartX + i * (tileW + tileGap),
            y: tileY,
            w: tileW,
            h: tileH
        });
    }
    const dividerY = tileY + tileH + 40;
    const wheelAreaH = cardY + cardH - dividerY;
    const wheelSize = Math.min(146, Math.max(112, wheelAreaH - 42));
    const wheelR = wheelSize / 2;
    const wheelX = tileStartX + 44;
    const wheelY = dividerY + Math.round((wheelAreaH - wheelSize - 24) / 2);
    const wheelCx = wheelX + wheelR;
    const wheelCy = wheelY + wheelR;

    const tilesEndX = tileStartX + totalTilesW;
    const sliderX = wheelX + wheelSize + 92;
    const sliderW = Math.max(120, tilesEndX - sliderX - BG_ALIGN_RESERVE_W);
    const darkTrackY = dividerY + Math.round(wheelAreaH * 0.30);
    const blurTrackY = dividerY + Math.round(wheelAreaH * 0.65);

    const alignCx = tilesEndX - Math.round(BG_ALIGN_RESERVE_W / 2);
    const alignH = 114;
    const alignTop = darkTrackY + 4;
    const alignBottom = alignTop + alignH;

    return {
        cardX: cardX, cardY: cardY, cardW: cardW, cardH: cardH,
        tiles: tiles, dividerY: dividerY,
        wheel: { x: wheelX, y: wheelY, size: wheelSize, cx: wheelCx, cy: wheelCy, r: wheelR },
        darknessSlider: { x: sliderX, y: darkTrackY, w: sliderW, hitTop: darkTrackY - 30, hitH: 52 },
        blurSlider: { x: sliderX, y: blurTrackY, w: sliderW, hitTop: blurTrackY - 30, hitH: 52 },
        alignSlider: {
            cx: alignCx,
            top: alignTop,
            bottom: alignBottom,
            cy: alignTop + alignH / 2,
            h: alignH,
            hitLeft: alignCx - 30,
            hitRight: alignCx + 30,
            hitTop: alignTop - 24,
            hitBottom: alignBottom + 16,
            hitW: 60,
            hitH: alignH + 40,
            labelY: alignTop - 14
        },
        captionY: cardY + cardH - 18,
        footerY: cardY + cardH + 22
    };
}

function sliderPercentAtX(x, slider) {
    if (!slider || slider.w <= 0) return 0;
    return Math.round(clampNum((x - slider.x) / slider.w, 0, 1, 0) * 100);
}

function alignValueAtY(y, alignLayout) {
    if (!alignLayout || !(alignLayout.h > 0)) return BG_ALIGN_DEFAULT;
    const t = clampNum((y - alignLayout.top) / alignLayout.h, 0, 1, 0.5);
    const v = Math.round((t * 2 - 1) * BG_ALIGN_MAX);
    if (Math.abs(v) <= BG_ALIGN_DETENT) return 0;
    const clamped = Math.min(BG_ALIGN_MAX, Math.max(BG_ALIGN_MIN, v));
    return clamped === 0 ? 0 : clamped;
}

// Knob focus helpers (8.34.0)
function toggleKnobFocus(cur) {
    return cur === 'right' ? 'left' : 'right';
}

function decodeCcuEvent(v, last) {
    const o = v || {};
    const k = Number(o.frontRotaryEncoderOperation) || 0;
    const pb = Number(o.frontRotaryEncoderPushButton) || 0;
    const df = Number(o.frontRotaryEncoderDeflection) || 0;
    const next = { k: k, pb: pb, df: df };
    if (pb === 15 && df === 15) return { delta: 0, press: false, tilt: null, next: next };
    let delta = last ? ((k - last.k + 32768) & 0xffff) - 32768 : 0;
    if (Math.abs(delta) > 64) delta = 0;
    const isDown = function (x) { return x === 1 || x === 2; };
    const press = isDown(pb) && !(last && isDown(last.pb));
    const curTilt = CCU_TILT[df] || null;
    const prevTilt = last ? (CCU_TILT[last.df] || null) : null;
    const tilt = curTilt && curTilt !== prevTilt ? curTilt : null;
    return { delta: delta, press: press, tilt: tilt, next: next };
}

function stepListIndexForKnob(curIdx, count, delta) {
    if (!count || count <= 0) return 0;
    const base = Math.max(0, Math.min(count - 1, curIdx || 0));
    if (!delta) return base;
    return Math.max(0, Math.min(count - 1, base + delta));
}

function scrollThreadForKnob(scrollY, maxScrollY, delta, stepPx) {
    const step = stepPx || 72;
    const maxS = Math.max(0, maxScrollY || 0);
    // Positive delta (CW) scrolls down toward newest (scrollY -> 0).
    // Negative delta (CCW) scrolls up toward older (scrollY -> maxScrollY).
    const next = (scrollY || 0) - (delta || 0) * step;
    return Math.min(maxS, Math.max(0, next));
}

function bgSettingsJobKeys() {
    const keys = ['colorTile', 'wheel'];
    for (let i = 0; i < BG_PHOTO_MODES.length; i++) {
        keys.push('tile:' + BG_PHOTO_MODES[i].id);
    }
    return keys;
}

function bgActiveKey(bg) {
    const cur = normalizeBgSettings(bg);
    if (cur.mode === 'default') return null;
    if (cur.mode === 'color') return 'color|' + cur.color;
    const meta = bgModeMeta(cur.mode);
    if (!meta || meta.kind !== 'photo' || !meta.file) return null;
    return 'photo|' + meta.id + '|' + blurRadiusForPercent(cur.blur);
}

// One-at-a-time lazy background asset queue (8.34.3).
// Settings tile/color/wheel jobs run FIFO and pause while Settings is closed.
// Active main background uses a single coalesced priority slot so rapid
// blur/color/mode changes only compute and upload the latest requested key.
// Active background retries (8.34.6): failed keys may be retried up to
// MAX_ACTIVE_BG_ATTEMPTS times per key; attempts reset when a different key
// is requested or succeeds so a transient failure never permanently blocks it
// while preventing per-frame re-enqueue loops.
const MAX_ACTIVE_BG_ATTEMPTS = 3;
function createBgJobQueue() {
    const pending = [];
    const pendingKeys = Object.create(null);
    const readyKeys = Object.create(null);
    const failedKeys = Object.create(null);
    let activeJob = null;
    let activeUploadedKey = null;
    let failedActiveKeys = Object.create(null);
    let activeAttempts = Object.create(null);
    let lastRequestedActiveKey = null;
    let settingsPaused = true;

    function enqueue(key, fn) {
        if (!key || typeof fn !== 'function') return false;
        if (readyKeys[key] || failedKeys[key] || pendingKeys[key]) return false;
        pendingKeys[key] = true;
        pending.push({ key: key, fn: fn });
        return true;
    }

    function requestActiveBg(key, fn) {
        if (!key || typeof fn !== 'function') return false;
        if (activeUploadedKey === key) return false;
        if (activeJob && activeJob.key === key) return false;
        if (lastRequestedActiveKey !== null && lastRequestedActiveKey !== key) {
            activeAttempts = Object.create(null);
            failedActiveKeys = Object.create(null);
        }
        if ((activeAttempts[key] || 0) >= MAX_ACTIVE_BG_ATTEMPTS) return false;
        delete failedActiveKeys[key];
        lastRequestedActiveKey = key;
        activeJob = { key: key, fn: fn };
        return true;
    }

    function hasActiveBgUploaded(key) {
        return !!key && activeUploadedKey === key;
    }

    function hasAnyActiveBgUploaded() {
        return activeUploadedKey !== null;
    }

    function cancelActiveBg() {
        activeJob = null;
    }

    function isReady(key) {
        return !!readyKeys[key];
    }

    function isFailed(key) {
        return !!failedKeys[key];
    }

    function isActiveFailed(key) {
        return !!failedActiveKeys[key];
    }

    function hasPending(key) {
        if (key !== undefined) return !!pendingKeys[key] || !!(activeJob && activeJob.key === key);
        return pending.length > 0 || !!activeJob;
    }

    function hasRunnable() {
        if (activeJob) return true;
        return !settingsPaused && pending.length > 0;
    }

    function pauseSettings() {
        settingsPaused = true;
    }

    function resumeSettings() {
        settingsPaused = false;
    }

    function isSettingsPaused() {
        return settingsPaused;
    }

    function step() {
        if (activeJob) {
            const job = activeJob;
            activeJob = null;
            let ok = false;
            try { ok = job.fn() !== false; } catch (e) { ok = false; }
            if (ok) {
                activeUploadedKey = job.key;
                activeAttempts = Object.create(null);
                failedActiveKeys = Object.create(null);
            } else {
                activeAttempts[job.key] = (activeAttempts[job.key] || 0) + 1;
                failedActiveKeys[job.key] = true;
            }
            return { kind: 'activeBg', key: job.key, ok: ok };
        }
        if (settingsPaused || !pending.length) return null;
        const job = pending.shift();
        delete pendingKeys[job.key];
        let ok = false;
        try { ok = job.fn() !== false; } catch (e) { ok = false; }
        if (ok) readyKeys[job.key] = true;
        else failedKeys[job.key] = true;
        return { kind: 'asset', key: job.key, ok: ok };
    }

    return {
        enqueue: enqueue,
        requestActiveBg: requestActiveBg,
        hasActiveBgUploaded: hasActiveBgUploaded,
        hasAnyActiveBgUploaded: hasAnyActiveBgUploaded,
        cancelActiveBg: cancelActiveBg,
        isReady: isReady,
        isFailed: isFailed,
        isActiveFailed: isActiveFailed,
        hasPending: hasPending,
        hasRunnable: hasRunnable,
        pauseSettings: pauseSettings,
        resumeSettings: resumeSettings,
        isSettingsPaused: isSettingsPaused,
        step: step,
        pendingCount: function () { return pending.length; },
        pendingOrder: function () { return pending.map(function (j) { return j.key; }); },
        activePendingKey: function () { return activeJob ? activeJob.key : null; },
        activeUploadedKey: function () { return activeUploadedKey; }
    };
}

module.exports = {
    BG_SLOT: BG_SLOT,
    BG_TILE_SLOT_BASE: BG_TILE_SLOT_BASE,
    BG_COLOR_TILE_SLOT: BG_COLOR_TILE_SLOT,
    BG_WHEEL_SLOT: BG_WHEEL_SLOT,
    BG_MODES: BG_MODES,
    BG_MODE_IDS: BG_MODE_IDS,
    BG_PHOTO_MODES: BG_PHOTO_MODES,
    BG_DEFAULTS: BG_DEFAULTS,
    BG_SETTING_KEYS: BG_SETTING_KEYS,
    BG_ALIGN_MIN: BG_ALIGN_MIN,
    BG_ALIGN_MAX: BG_ALIGN_MAX,
    BG_ALIGN_DEFAULT: BG_ALIGN_DEFAULT,
    BG_ALIGN_MAX_OFFSET_PX: BG_ALIGN_MAX_OFFSET_PX,
    BG_ALIGN_DETENT: BG_ALIGN_DETENT,
    BG_ALIGN_DOUBLE_TAP_MS: BG_ALIGN_DOUBLE_TAP_MS,
    BG_ALIGN_RESERVE_W: BG_ALIGN_RESERVE_W,
    BG_BLUR_MAX_RADIUS: BG_BLUR_MAX_RADIUS,
    BG_TILE_W: BG_TILE_W,
    BG_TILE_H: BG_TILE_H,
    BG_WHEEL_SIZE: BG_WHEEL_SIZE,
    BG_QUEUE_TICK_MS: BG_QUEUE_TICK_MS,
    M_EDGE_STOPS: M_EDGE_STOPS,
    M_BAR_COLORS: M_BAR_COLORS,
    SOFT_THEME: SOFT_THEME,
    bgModeMeta: bgModeMeta,
    normalizeHexColor: normalizeHexColor,
    defaultAlignByPhoto: defaultAlignByPhoto,
    alignSettingKey: alignSettingKey,
    normalizeAlignValue: normalizeAlignValue,
    normalizeAlignByPhoto: normalizeAlignByPhoto,
    alignEnabledForMode: alignEnabledForMode,
    alignValueForPhoto: alignValueForPhoto,
    alignOffsetPx: alignOffsetPx,
    photoBgDrawRect: photoBgDrawRect,
    normalizeBgSettings: normalizeBgSettings,
    mergeBgSettingsPatch: mergeBgSettingsPatch,
    loadBgSettings: loadBgSettings,
    saveBgSettings: saveBgSettings,
    darknessAlpha: darknessAlpha,
    darknessAlphaByte: darknessAlphaByte,
    blurRadiusForPercent: blurRadiusForPercent,
    hexToRgb: hexToRgb,
    rgbToHex: rgbToHex,
    hsvToRgb: hsvToRgb,
    rgbToHsv: rgbToHsv,
    boxBlurRgba: boxBlurRgba,
    applyRoundedAlpha: applyRoundedAlpha,
    generateColorTileRgba: generateColorTileRgba,
    generateColorModeBgRgba: generateColorModeBgRgba,
    generateColorWheelRgba: generateColorWheelRgba,
    wheelColorAtPoint: wheelColorAtPoint,
    wheelPointForColor: wheelPointForColor,
    computeBgSettingsLayout: computeBgSettingsLayout,
    sliderPercentAtX: sliderPercentAtX,
    alignValueAtY: alignValueAtY,
    toggleKnobFocus: toggleKnobFocus,
    decodeCcuEvent: decodeCcuEvent,
    stepListIndexForKnob: stepListIndexForKnob,
    scrollThreadForKnob: scrollThreadForKnob,
    bgSettingsJobKeys: bgSettingsJobKeys,
    bgActiveKey: bgActiveKey,
    createBgJobQueue: createBgJobQueue
};
