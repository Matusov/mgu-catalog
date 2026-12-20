// BMW Messages 8.29 flush-left nav + refresh icon pure-helper tests.
// Run: node test/nav-rail-829.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const m = require('../main.js');

// (a) Kit patch first-placement fill decision (regression guard).
const patchPath = path.resolve(__dirname, '../../../patches/bmw-messages-kit.patch');
const patchText = fs.readFileSync(patchPath, 'utf8');
assert.ok(
    patchText.includes('+    fillScreen() { return !!(this.screen && this.screen.fill === true && this.screen.hmi === false); }'),
    'kit patch must define fillScreen() from screen flags only'
);
assert.ok(
    patchText.includes('+        if (this.fillScreen() && pl.full) {'),
    'kit patch _place() must gate fill placement on fillScreen(), not fill()'
);
assert.ok(
    patchText.includes('+    fill() { return !!(this.fillScreen() && this.place && this.place.full); }'),
    'kit patch fill() must continue requiring place.full for chrome/claim callers'
);

function simulateFirstPlace(screen, layout, scr, edgeFull) {
    const self = { screen, place: null };
    const fillScreen = () => !!(self.screen && self.screen.fill === true && self.screen.hmi === false);
    const fill = () => !!(fillScreen() && self.place && self.place.full);
    const left = () => (fillScreen() ? 0 : 84);
    const buggyMatched = fill() && (layout !== 'standard' && scr.w === 1920 && scr.h === 720);
    let pl;
    if (layout === 'standard' || scr.w !== 1920 || scr.h !== 720) {
        pl = { x: 84, y: 80, w: scr.w - 84, h: scr.h - 128, scale: 1, ox: 0, oy: 0, full: false };
    } else {
        const s = Math.floor(Math.min((scr.w - left()) / 1576, (scr.h - 80 - 48) / 482) * 1000) / 1000;
        pl = {
            x: 0, y: 0, w: scr.w, h: scr.h, full: true,
            scale: s,
            ox: left() + Math.round((scr.w - left() - 1576 * s) / 2 - 12 * s),
            oy: 0
        };
    }
    if (fillScreen() && pl.full) {
        const k = scr.w / 1600;
        Object.assign(pl, { scale: k, ox: 0, oy: 0, extra: Math.floor(scr.h / k - 520), touchX: edgeFull ? 0 : 84 });
    }
    self.place = pl;
    return { pl, fillAfter: fill(), leftVal: left(), buggyMatched };
}

// First placement with place=null, fill screen, full 1920x720 engages fill & sets touchX.
const rFull = simulateFirstPlace({ fill: true, hmi: false }, 'full', { w: 1920, h: 720 }, true);
assert.strictEqual(rFull.buggyMatched, false, 'old fill() check stayed false when place was null');
assert.strictEqual(rFull.pl.scale, 1.2);
assert.strictEqual(rFull.pl.ox, 0);
assert.strictEqual(rFull.pl.oy, 0);
assert.strictEqual(rFull.pl.extra, 80);
assert.strictEqual(rFull.pl.touchX, 0);
assert.strictEqual(rFull.fillAfter, true);

// Clipped touch tool still engages fill layout with touchX=84 (not null).
const rClipped = simulateFirstPlace({ fill: true, hmi: false }, 'full', { w: 1920, h: 720 }, false);
assert.strictEqual(rClipped.pl.ox, 0);
assert.strictEqual(rClipped.pl.touchX, 84);
assert.strictEqual(rClipped.fillAfter, true);

// Standard layout never claims fill.
const rStd = simulateFirstPlace({ fill: true, hmi: false }, 'standard', { w: 1920, h: 720 }, true);
assert.strictEqual(rStd.pl.full, false);
assert.strictEqual(rStd.pl.touchX, undefined);
assert.strictEqual(rStd.fillAfter, false);

// Non-1920x720 screen never claims fill.
const rOther = simulateFirstPlace({ fill: true, hmi: false }, 'full', { w: 1280, h: 480 }, true);
assert.strictEqual(rOther.pl.full, false);
assert.strictEqual(rOther.pl.touchX, undefined);
assert.strictEqual(rOther.fillAfter, false);

// Non-fill screen (fill false or hmi not false) never claims fill.
const rNoFill = simulateFirstPlace({ fill: false, hmi: false }, 'full', { w: 1920, h: 720 }, true);
assert.strictEqual(rNoFill.pl.touchX, undefined);
assert.strictEqual(rNoFill.leftVal, 84);
assert.strictEqual(rNoFill.fillAfter, false);

const rHmiTrue = simulateFirstPlace({ fill: true, hmi: true }, 'full', { w: 1920, h: 720 }, true);
assert.strictEqual(rHmiTrue.pl.touchX, undefined);
assert.strictEqual(rHmiTrue.leftVal, 84);
assert.strictEqual(rHmiTrue.fillAfter, false);

// (b) App defense-in-depth rail geometry: railX=0, left=railW regardless of A.x.
const rlFallback = m.railLayout({ x: 100, y: 79, right: 1592, bottom: 587 }, 88);
assert.deepStrictEqual(rlFallback, { railX: 0, railW: 88, left: 88, top: 79, bottom: 587, right: 1592 });
const rlDefault = m.railLayout({ x: 0, y: 79, right: 1592, bottom: 587 });
assert.strictEqual(rlDefault.railX, 0);
assert.strictEqual(rlDefault.railW, 88);
assert.strictEqual(rlDefault.left, 88);
// Pill inset 7 and icon center 44 stay inside [0, 88].
assert.strictEqual(rlFallback.railX + 7, 7);
assert.strictEqual(rlFallback.railW - 14, 74);
assert.strictEqual(rlFallback.railX + rlFallback.railW / 2, 44);

// (c) Refresh icon geometry: ~300 deg arc, outer r ~15, stroke 4-4.5,
// filled clockwise arrowhead at top-right inside rail item box.
const cx = 44, cy = 32;
const g = m.refreshIconGeometry(cx, cy);
assert.ok(g.r1 >= 14.5 && g.r1 <= 15.5, 'outer radius should be ~15');
assert.ok(g.stroke >= 4 && g.stroke <= 4.5, 'stroke width should be 4..4.5');
assert.ok(g.span >= 290 && g.span <= 310, 'arc span should be ~300 deg');
assert.ok(g.a0 >= 0 && g.a0 < g.a1 && g.a1 <= 360, 'angles stay inside [0, 360]');
assert.strictEqual(g.head.length, 3);
const [tip, outer, inner] = g.head;
// Arrowhead sits at top-right and points clockwise (rightward/downward).
assert.ok(tip[0] > cx && tip[1] < cy, 'arrowhead tip at top-right');
assert.ok(tip[0] > outer[0] && tip[0] > inner[0], 'arrowhead points clockwise (+x)');
assert.ok(tip[1] > outer[1], 'arrowhead angled downward clockwise');
// Non-degenerate triangle area.
const triArea = Math.abs((outer[0] - tip[0]) * (inner[1] - tip[1]) - (inner[0] - tip[0]) * (outer[1] - tip[1])) / 2;
assert.ok(triArea > 35, 'arrowhead triangle must be substantial and glanceable');
// Arc and arrowhead fit inside the rail item box [0..88, 0..64] (above label at y=76).
assert.ok(cx - g.r1 >= 0 && cx + g.r1 <= 88, 'arc horizontal fit in rail');
assert.ok(cy - g.r1 >= 0 && cy + g.r1 <= 64, 'arc vertical fit above label');
g.head.forEach(([x, y]) => {
    assert.ok(x >= 7 && x <= 81, 'arrowhead x inside pill bounds');
    assert.ok(y >= 4 && y <= 60, 'arrowhead y inside icon box above label');
});

console.log('nav-rail-829 tests pass');
