'use strict';
/* X7 AI 0.1.0 — Simplified BMW Messages 8.34.7 theme & background helpers.
 *
 * Reuses BMW Messages UI_THEME / SOFT_THEME luminance stepping, M gradient
 * edge stops, M tri-color bar, artistic Color tile, interactive HSV color
 * wheel, and darkness/blur slider geometry. Scoped to x7_bg_* settings keys
 * so settings never collide with BMW Messages.
 * Node-8 compatible (no optional chaining, nullish coalescing, or spread).
 */

const BG_SLOT = 9300;
const BG_COLOR_TILE_SLOT = 9316;
const BG_WHEEL_SLOT = 9320;

const BG_MODES = [
    { id: 'default', label: 'Default', kind: 'default' },
    { id: 'color',   label: 'Color',   kind: 'color' }
];
const BG_MODE_IDS = BG_MODES.map(function (m) { return m.id; });

const BG_DEFAULTS = {
    mode: 'default',
    color: '#1c5fd4',
    darkness: 59,
    blur: 30
};

const BG_SETTING_KEYS = {
    mode: 'x7_bg_mode',
    color: 'x7_bg_color',
    darkness: 'x7_bg_darkness',
    blur: 'x7_bg_blur'
};

const BG_BLUR_MAX_RADIUS = 8;
const BG_TILE_W = 240;
const BG_TILE_H = 152;
const BG_WHEEL_SIZE = 160;

// Exact 3-column luminance stepping from BMW Messages 8.34.7.
const UI_THEME = {
    railBg: '#11141a',
    listBg: '#191d26',
    chatBg: '#1f2430',
    divider: '#ffffff14',       // rgba(255,255,255,0.08)
    activePill: '#ffffff1f',    // rgba(255,255,255,0.12)
    livePillBg: '#0b0e13',
    liveDot: '#30d158',
    offlineDot: '#ffd60a',
    pairDot: '#d29922',
    errDot: '#ff453a',
    controlFill: '#2c3342',
    text: '#e6edf3',
    dim: '#aeb6c4',
    muted: '#8b949e',
    scrollbar: '#6e768188'
};

// Exact iOS/Inter scale constants from BMW Messages 8.34.7.
const UI_TYPE = {
    title: { size: 34, bold: true },
    sectionTitle: { size: 25, bold: true },
    rowName: { size: 22, bold: true },
    rowTime: { size: 18, bold: false },
    body: { size: 21, lineH: 30, bold: false },
    sub: { size: 15, bold: false },
    caption: { size: 14, bold: true },
    railLabel: { size: 14 }
};

// Subtle dark M vertical gradient for left nav rail right edge (~3px wide).
const M_EDGE_STOPS = [
    [0.00, '#1670ad'],
    [0.18, '#1a5a9e'],
    [0.45, '#19357e'],
    [0.68, '#3f1e58'],
    [1.00, '#7d152b']
];

// BMW M tri-color bar under Settings / Sensors title.
const M_BAR_COLORS = ['#22a2e8', '#1f44b8', '#d41f3a'];

// Soft glass UI palette matching BMW Messages 8.34.7.
const SOFT_THEME = {
    railGlass: '#05080ee0',
    panelGlass: '#0a0f18b8',
    panelGlassStrong: '#0a0f18d4',
    settingsGlass: '#090d16d9',
    cardBg: '#141922e6',
    cardEdge: '#ffffff1c',
    panelEdge: '#ffffff12',
    divider: '#ffffff12',
    selectedFill: '#ffffff1e',
    controlFill: '#242c3ad9',
    bmwBlue: '#2ea8ff',
    bmwBlueTrack: '#2b9bf4',
    sliderTrackBg: '#e2e8f2e0',
    settingsActiveFill: '#122848e0',
    settingsActiveEdge: '#2ea8ff55',
    navActiveFill: '#ffffff24'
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

function normalizeBgSettings(raw) {
    const o = raw && typeof raw === 'object' ? raw : {};
    const mode = BG_MODE_IDS.indexOf(o.mode) >= 0 ? o.mode : BG_DEFAULTS.mode;
    return {
        mode: mode,
        color: normalizeHexColor(o.color, BG_DEFAULTS.color),
        darkness: Math.round(clampNum(o.darkness, 0, 100, BG_DEFAULTS.darkness)),
        blur: Math.round(clampNum(o.blur, 0, 100, BG_DEFAULTS.blur))
    };
}

function mergeBgSettingsPatch(curBg, patch) {
    const base = normalizeBgSettings(curBg);
    const p = patch && typeof patch === 'object' ? patch : {};
    return normalizeBgSettings({
        mode: Object.prototype.hasOwnProperty.call(p, 'mode') ? p.mode : base.mode,
        color: Object.prototype.hasOwnProperty.call(p, 'color') ? p.color : base.color,
        darkness: Object.prototype.hasOwnProperty.call(p, 'darkness') ? p.darkness : base.darkness,
        blur: Object.prototype.hasOwnProperty.call(p, 'blur') ? p.blur : base.blur
    });
}

function loadBgSettings(store) {
    if (!store || typeof store.get !== 'function') return normalizeBgSettings(null);
    let mode, color, darkness, blur;
    try { mode = store.get(BG_SETTING_KEYS.mode); } catch (e) {}
    try { color = store.get(BG_SETTING_KEYS.color); } catch (e) {}
    try { darkness = store.get(BG_SETTING_KEYS.darkness); } catch (e) {}
    try { blur = store.get(BG_SETTING_KEYS.blur); } catch (e) {}
    return normalizeBgSettings({
        mode: mode,
        color: color,
        darkness: (darkness === undefined || darkness === null || darkness === '') ? BG_DEFAULTS.darkness : Number(darkness),
        blur: (blur === undefined || blur === null || blur === '') ? BG_DEFAULTS.blur : Number(blur)
    });
}

function saveBgSettings(store, bg) {
    if (!store || typeof store.set !== 'function') return;
    const norm = normalizeBgSettings(bg);
    try { store.set(BG_SETTING_KEYS.mode, norm.mode); } catch (e) {}
    try { store.set(BG_SETTING_KEYS.color, norm.color); } catch (e) {}
    try { store.set(BG_SETTING_KEYS.darkness, String(norm.darkness)); } catch (e) {}
    try { store.set(BG_SETTING_KEYS.blur, String(norm.blur)); } catch (e) {}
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

function boxBlurRgba(src, w, h, radius) {
    const r = Math.max(0, Math.min(BG_BLUR_MAX_RADIUS, Math.round(radius || 0)));
    const len = w * h * 4;
    const out = new Uint8Array(len);
    if (r === 0) {
        out.set(src.subarray ? src.subarray(0, len) : src);
        for (let i = 3; i < len; i += 4) out[i] = 255;
        return out;
    }
    const tmp = new Uint8Array(len);
    const div = r * 2 + 1;
    const wm1 = w - 1, hm1 = h - 1;
    for (let pass = 0; pass < 3; pass++) {
        const s = pass === 0 ? src : out;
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

function generateColorTileRgba(w, h, rad) {
    const buf = new Uint8Array(w * h * 4);
    const stops = [
        [0.00, [48, 200, 255]],
        [0.24, [30, 128, 248]],
        [0.44, [52, 72, 232]],
        [0.62, [156, 38, 178]],
        [0.80, [224, 32, 92]],
        [1.00, [242, 34, 48]]
    ];
    for (let y = 0; y < h; y++) {
        const ny = y / Math.max(1, h - 1);
        for (let x = 0; x < w; x++) {
            const nx = x / Math.max(1, w - 1);
            const wave = Math.sin(nx * 2.7 - ny * 1.4) * 0.05;
            let t = nx * 0.62 + ny * 0.46 + wave;
            if (t < 0) t = 0;
            else if (t > 1) t = 1;
            let k = 0;
            while (k < stops.length - 2 && t > stops[k + 1][0]) k++;
            const a = stops[k], b = stops[k + 1];
            const f = (t - a[0]) / Math.max(1e-6, b[0] - a[0]);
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

function generateColorModeBgRgba(w, h, hex, blurPct) {
    const rgb = hexToRgb(hex);
    const hsv = rgbToHsv(rgb[0], rgb[1], rgb[2]);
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
            const di = (y * w + x) * 4;
            buf[di] = Math.min(255, Math.round(c3[0] * base + c1[0] * w1 * 0.82 + c2[0] * w2 * 0.65));
            buf[di + 1] = Math.min(255, Math.round(c3[1] * base + c1[1] * w1 * 0.82 + c2[1] * w2 * 0.65));
            buf[di + 2] = Math.min(255, Math.round(c3[2] * base + c1[2] * w1 * 0.82 + c2[2] * w2 * 0.65));
            buf[di + 3] = 255;
        }
    }
    const r = blurRadiusForPercent(blurPct !== undefined ? blurPct : 0);
    return r > 0 ? boxBlurRgba(buf, w, h, r) : buf;
}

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

function sliderPercentAtX(x, slider) {
    if (!slider || slider.w <= 0) return 0;
    return Math.round(clampNum((x - slider.x) / slider.w, 0, 1, 0) * 100);
}

function bgActiveKey(bg) {
    const cur = normalizeBgSettings(bg);
    if (cur.mode === 'default') return null;
    return 'color|' + cur.color + '|' + blurRadiusForPercent(cur.blur);
}

function computeSettingsLayout(left, right, panelY, panelH) {
    const cardX = left + 28;
    const cardW = right - left - 56;
    const cardY = panelY + 86;
    const cardH = Math.min(panelH - 126, 396);
    const leftPaneW = Math.round(cardW * 0.50);
    const divX = cardX + leftPaneW;
    const rightPaneX = divX + 30;
    const rightPaneW = cardX + cardW - rightPaneX - 28;

    // Left pane: Default / Color tiles + HSV wheel + Darkness & Blur sliders
    const padX = 28;
    const tileGap = 18;
    const tileW = Math.floor((leftPaneW - padX * 2 - tileGap) / 2);
    const tileH = 104;
    const tileY = cardY + 52;
    const tiles = [
        { id: 'default', label: 'Default', kind: 'default', x: cardX + padX, y: tileY, w: tileW, h: tileH },
        { id: 'color', label: 'Color', kind: 'color', x: cardX + padX + tileW + tileGap, y: tileY, w: tileW, h: tileH }
    ];

    const dividerY = tileY + tileH + 34;
    const ctrlAreaH = cardY + cardH - dividerY;
    const wheelSize = Math.min(130, Math.max(108, ctrlAreaH - 52));
    const wheelR = wheelSize / 2;
    const wheelX = cardX + padX + 10;
    const wheelY = dividerY + Math.round((ctrlAreaH - wheelSize - 32) / 2);
    const sliderX = wheelX + wheelSize + 36;
    const sliderW = Math.max(140, (cardX + leftPaneW - padX) - sliderX);
    const darkTrackY = dividerY + Math.round(ctrlAreaH * 0.28);
    const blurTrackY = dividerY + Math.round(ctrlAreaH * 0.60);

    return {
        cardX: cardX, cardY: cardY, cardW: cardW, cardH: cardH,
        divX: divX, leftPaneW: leftPaneW,
        rightPaneX: rightPaneX, rightPaneW: rightPaneW,
        tiles: tiles, dividerY: dividerY,
        wheel: {
            x: wheelX, y: wheelY, size: wheelSize,
            cx: wheelX + wheelR, cy: wheelY + wheelR, r: wheelR
        },
        darknessSlider: { x: sliderX, y: darkTrackY, w: sliderW, hitTop: darkTrackY - 28, hitH: 52 },
        blurSlider: { x: sliderX, y: blurTrackY, w: sliderW, hitTop: blurTrackY - 28, hitH: 52 },
        captionY: cardY + cardH - 18,
        footerY: cardY + cardH + 22
    };
}

module.exports = {
    BG_SLOT: BG_SLOT,
    BG_COLOR_TILE_SLOT: BG_COLOR_TILE_SLOT,
    BG_WHEEL_SLOT: BG_WHEEL_SLOT,
    BG_MODES: BG_MODES,
    BG_MODE_IDS: BG_MODE_IDS,
    BG_DEFAULTS: BG_DEFAULTS,
    BG_SETTING_KEYS: BG_SETTING_KEYS,
    BG_BLUR_MAX_RADIUS: BG_BLUR_MAX_RADIUS,
    BG_TILE_W: BG_TILE_W,
    BG_TILE_H: BG_TILE_H,
    BG_WHEEL_SIZE: BG_WHEEL_SIZE,
    UI_THEME: UI_THEME,
    UI_TYPE: UI_TYPE,
    M_EDGE_STOPS: M_EDGE_STOPS,
    M_BAR_COLORS: M_BAR_COLORS,
    SOFT_THEME: SOFT_THEME,
    bgModeMeta: bgModeMeta,
    normalizeHexColor: normalizeHexColor,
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
    sliderPercentAtX: sliderPercentAtX,
    bgActiveKey: bgActiveKey,
    computeSettingsLayout: computeSettingsLayout
};
