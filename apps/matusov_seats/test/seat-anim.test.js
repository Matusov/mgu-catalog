'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const anim = require('../seat-anim');

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); console.log('ok - ' + name); passed++; }
    catch (e) { console.log('FAIL - ' + name + ': ' + e.message); failed++; }
}

const appDir = path.resolve(__dirname, '..');
const IMG = require(path.join(appDir, 'images'));
IMG.units = IMG.units || {};
[2, 3, 4].forEach(function (n) {
    Object.assign(IMG.units, require(path.join(appDir, 'images' + n)).units);
});
const scene = anim.createScene(IMG);

test('v11 metadata matches approved spec (R3_OFF_X 1.29, 1400ms fold, 1200ms tilt)', function () {
    assert.strictEqual(IMG.version, 'v11');
    assert.strictEqual(scene.r3OffX, 1.29);
    assert.strictEqual(anim.R3_OFF_X, 1.29);
    assert.strictEqual(anim.FOLD_DURATION_MS, 1400);
    assert.strictEqual(anim.TILT_DURATION_MS, 1200);
    assert.strictEqual(anim.STEP_MS, 50);
    assert.strictEqual(anim.durationForTransition(0, 1), 1400);
    assert.strictEqual(anim.durationForTransition(1, 0), 1400);
    assert.strictEqual(anim.durationForTransition(0, 2), 1200);
    assert.strictEqual(anim.durationForTransition(2, 0), 1200);
    assert.strictEqual(anim.durationForTransition(2, 1), 1400);
    assert.strictEqual(anim.durationForTransition(0, 0), 0);
    assert.deepStrictEqual(scene.depthOrder, ['3L', '3R', '2L', '2R']);
});

test('timing clamps cleanly and smoothstep hits exact endpoints', function () {
    const t0 = anim.sampleTiming(-10, anim.FOLD_DURATION_MS);
    assert.strictEqual(t0.raw, 0); assert.strictEqual(t0.eased, 0); assert.strictEqual(t0.done, false);
    const tm = anim.sampleTiming(anim.FOLD_DURATION_MS / 2, anim.FOLD_DURATION_MS);
    assert.strictEqual(tm.raw, 0.5); assert.strictEqual(tm.eased, 0.5); assert.strictEqual(tm.done, false);
    const t1 = anim.sampleTiming(anim.FOLD_DURATION_MS + 50, anim.FOLD_DURATION_MS);
    assert.strictEqual(t1.raw, 1); assert.strictEqual(t1.eased, 1); assert.strictEqual(t1.done, true);
});

test('union seat-zone patch and bg tiles stay strictly <= 1024px cap', function () {
    const b = scene.unionBox;
    const pw = b[2] - b[0], ph = b[3] - b[1];
    assert(b[0] >= 0 && b[1] >= 0 && b[2] <= anim.IMG_W && b[3] <= anim.IMG_H);
    assert(pw > 0 && ph > 0 && pw <= anim.MAX_TILE_DIM && ph <= anim.MAX_TILE_DIM,
        'union box too large: ' + pw + 'x' + ph);
});

test('all 4 units contain full 29 fold frames and 2nd row contains 25 tilt frames', function () {
    ['2L', '2R', '3L', '3R'].forEach(function (u) {
        assert(IMG.units[u], 'missing unit ' + u);
        assert.strictEqual(IMG.units[u].fold.length, 29, u + ' fold count');
        assert.strictEqual(IMG.units[u].foldIdx[0], 0);
        assert.strictEqual(IMG.units[u].foldIdx[28], 28);
    });
    ['2L', '2R'].forEach(function (u) {
        assert.strictEqual(IMG.units[u].tiltIdx.length, 25, u + ' tiltIdx count');
        assert.strictEqual(IMG.units[u].tilt.length, 24, u + ' tilt frames (0 shares fold_00)');
    });
    ['3L', '3R'].forEach(function (u) {
        assert.strictEqual(IMG.units[u].tilt.length, 0);
    });
});

test('reverse transitions follow exact mirror frame indices of forward transitions', function () {
    [[0, 1], [0, 2], [2, 1]].forEach(function (pair) {
        const a = pair[0], b = pair[1];
        [0, 0.1, 0.25, 0.4, 0.5, 0.65, 0.8, 0.9, 1].forEach(function (p) {
            const fwd = scene.sampleTransitionPose(a, b, p);
            const rev = scene.sampleTransitionPose(b, a, 1 - p);
            assert.strictEqual(fwd.track, rev.track, a + '->' + b + ' track mismatch at p=' + p);
            assert.strictEqual(fwd.step, rev.step, a + '->' + b + ' step mismatch at p=' + p);
        });
    });
    /* 2 -> 1 passes through upright (0) cleanly without jump */
    const mid = scene.sampleTransitionPose(2, 1, 1200 / 2600);
    assert.strictEqual(mid.step, 0, '2->1 must pass through step 0');
});

test('full scene renders pure #000000 outer corners and opaque pixels across key combos', function () {
    const combos = [
        { '2L': 0, '2R': 0, '3L': 0, '3R': 0 },
        { '2L': 1, '2R': 0, '3L': 0, '3R': 0 },
        { '2L': 0, '2R': 1, '3L': 0, '3R': 0 },
        { '2L': 0, '2R': 0, '3L': 1, '3R': 1 },
        { '2L': 1, '2R': 1, '3L': 1, '3R': 1 },
        { '2L': 2, '2R': 0, '3L': 0, '3R': 0 },
        { '2L': 0, '2R': 2, '3L': 0, '3R': 0 }
    ];
    combos.forEach(function (c) {
        const fr = scene.renderFullSceneRgba(scene.posesFromState(c));
        assert.strictEqual(fr.w, 1200);
        assert.strictEqual(fr.h, 390);
        const corners = [0, (1200 - 1) * 4, (389 * 1200) * 4, (389 * 1200 + 1199) * 4];
        corners.forEach(function (o) {
            assert.strictEqual(fr.rgba[o], 0);
            assert.strictEqual(fr.rgba[o + 1], 0);
            assert.strictEqual(fr.rgba[o + 2], 0);
            assert.strictEqual(fr.rgba[o + 3], 255);
        });
        for (let j = 3; j < fr.rgba.length; j += 4 * 97) {
            assert.strictEqual(fr.rgba[j], 255);
        }
    });
});

test('2L moves independently of 2R+center and all 36 combos composite cleanly', function () {
    const up = Buffer.from(scene.renderSeatZone(scene.posesFromState({ '2L': 0, '2R': 0, '3L': 0, '3R': 0 })).rgba);
    const f2L = Buffer.from(scene.renderSeatZone(scene.posesFromState({ '2L': 1, '2R': 0, '3L': 0, '3R': 0 })).rgba);
    const f2R = Buffer.from(scene.renderSeatZone(scene.posesFromState({ '2L': 0, '2R': 1, '3L': 0, '3R': 0 })).rgba);
    assert(!up.equals(f2L), '2L fold must change scene');
    assert(!up.equals(f2R), '2R fold must change scene');
    assert(!f2L.equals(f2R), '2L and 2R must differ');

    let count = 0;
    for (let a = 0; a < 3; a++) {
        for (let b = 0; b < 3; b++) {
            for (let c = 0; c < 2; c++) {
                for (let d = 0; d < 2; d++) {
                    const p = scene.renderSeatZone(scene.posesFromState({ '2L': a, '2R': b, '3L': c, '3R': d }));
                    assert(p.w <= anim.MAX_TILE_DIM && p.h <= anim.MAX_TILE_DIM);
                    count++;
                }
            }
        }
    }
    assert.strictEqual(count, 36);
});

test('main.js integrates v11 scene, flush-left layout, and keeps movement disabled', function () {
    const src = fs.readFileSync(path.join(appDir, 'main.js'), 'utf8');
    assert(src.includes("require('./seat-anim')"), 'main.js must require seat-anim');
    assert(src.includes('seatAnim.createScene'), 'main.js must create v11 scene');
    assert(src.includes('seatAnim.durationForTransition'), 'main.js must use fold/tilt durations');
    assert(src.includes('scene.sampleTransitionPose'), 'main.js must sample v11 track poses');
    assert(src.includes('FS.area(cv, 0)'), 'main.js must use flush-left FS.area(cv, 0)');
    assert(/supported:\s*false/.test(src), 'safety gate must remain supported: false');
});

console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
