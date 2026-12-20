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

test('crash guards handle malformed units, corrupt frames, NaN progress, and 3rd-row tilt', function () {
    assert.strictEqual(anim.clamp01(NaN), 0);
    assert.strictEqual(anim.clamp01(undefined), 0);
    assert.strictEqual(anim.clamp01(-Infinity), 0);
    assert.strictEqual(anim.clamp01(Infinity), 0);

    const badPose = scene.sampleTransitionPose(NaN, 99, NaN);
    assert.strictEqual(badPose.track, 'fold');
    assert.strictEqual(badPose.step, 0);

    const r3Poses = scene.posesFromState({ '2L': 2, '2R': 2, '3L': 2, '3R': 2 });
    assert.strictEqual(r3Poses['3L'].track, 'fold');
    assert.strictEqual(r3Poses['3L'].step, 0);
    assert.strictEqual(r3Poses['3R'].track, 'fold');
    assert.strictEqual(r3Poses['3R'].step, 0);

    /* Guard against missing tiltIdx / truncated tilt / corrupt zlib entry */
    const brokenBundle = {
        w: 4, h: 4,
        palette: [0, 0, 0],
        bg: require('zlib').deflateSync(Buffer.alloc(16, 0)).toString('base64'),
        unionBox: [0, 0, 4, 4],
        depthOrder: ['3L', '3R', '2L', '2R'],
        units: {
            '2L': {
                box: [0, 0, 2, 2], sbox: [0, 0, 1, 1], palette: [0, 0, 0, 255, 0, 0],
                aa: false, foldIdx: [0], fold: [['not-valid-zlib', 'not-valid-zlib']],
                tiltIdx: [], tilt: [['bad', 'bad']]
            },
            '2R': {
                box: [0, 0, 2, 2], sbox: [0, 0, 1, 1], palette: [0, 0, 0, 0, 255, 0],
                aa: false, foldIdx: [], fold: [], tiltIdx: [1], tilt: [null]
            }
        }
    };
    const brokenScene = anim.createScene(brokenBundle);
    assert.strictEqual(brokenScene.decodeFrame('2L', 'tilt', 5), null);
    assert.strictEqual(brokenScene.decodeFrame('2R', 'tilt', 1), null);
    assert.strictEqual(brokenScene.decodeFrame('3L', 'fold', 0), null);
    const safeFr = brokenScene.renderSeatZone(brokenScene.posesFromState({ '2L': 2, '2R': 2, '3L': 1, '3R': 0 }));
    assert(safeFr && safeFr.w === 4 && safeFr.h === 4 && safeFr.rgba.length === 64);

    /* Ping-pong buffer isolation so consecutive setImage calls never alias */
    const f1 = scene.renderSeatZone(scene.posesFromState({ '2L': 0, '2R': 0, '3L': 0, '3R': 0 }));
    const f2 = scene.renderSeatZone(scene.posesFromState({ '2L': 1, '2R': 1, '3L': 1, '3R': 1 }));
    assert.notStrictEqual(f1.rgba, f2.rgba, 'consecutive renders must not alias same Buffer');
});

test('regression: Max Passengers / Max Cargo -> tilt -> untilt across all combos and main.js', function () {
    const vm = require('vm');
    const allStates = [];
    for (let a = 0; a < 3; a++) {
        for (let b = 0; b < 3; b++) {
            for (let c = 0; c < 2; c++) {
                for (let d = 0; d < 2; d++) {
                    allStates.push({ '2L': a, '2R': b, '3L': c, '3R': d });
                }
            }
        }
    }
    assert.strictEqual(allStates.length, 36);
    /* Every valid starting combo -> tilt (2) -> untilt (0) -> fold (1) -> untilt (0) */
    allStates.forEach(function (base) {
        ['2L', '2R'].forEach(function (seat) {
            const pairs = [[base[seat], 2], [2, 0], [1, 2], [2, 1]];
            pairs.forEach(function (pr) {
                for (let i = 0; i <= 20; i++) {
                    const p = i / 20;
                    const poses = scene.posesFromState(base);
                    poses[seat] = scene.sampleTransitionPose(pr[0], pr[1], p);
                    const fr = scene.renderSeatZone(poses);
                    assert(fr && fr.w > 0 && fr.h > 0 && fr.w <= anim.MAX_TILE_DIM && fr.h <= anim.MAX_TILE_DIM);
                    assert.strictEqual(fr.rgba.length, fr.w * fr.h * 4);
                }
            });
        });
    });

    /* Drive actual main.js start() with mocked mgu/record/fs/signals/fullscreen */
    const src = fs.readFileSync(path.join(appDir, 'main.js'), 'utf8');
    const buttons = {};
    const logs = [];
    const timeouts = [];
    const images = [];
    let fakeNow = 1000000;
    let tid = 1;
    const realDate = Date;
    function FakeDate() { return new realDate(fakeNow); }
    FakeDate.now = function () { return fakeNow; };

    const mockCv = {
        extra: 0, own: true, place: { scale: 1.2, ox: 0, oy: 0, touchX: 0 },
        fillRect: function () {}, roundRect: function () {}, circle: function () {}, text: function () {},
        image: function (slot, x, y, w, h) {
            assert(typeof slot === 'number');
            assert(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(w) && Number.isFinite(h));
        },
        target: function (x, y, w, h, run, key) { buttons[key] = run; }
    };
    let onVisible = null;
    const mockCtx = {
        log: { info: function (m) { logs.push(m); }, error: function (m, e) { throw e || new Error(m); } },
        canvas: function () { return mockCv; },
        ui: { image: function () {}, onVisible: function (fn) { onVisible = fn; }, onFocus: function () {} },
        onLayout: function () {}
    };
    const mockRecord = {
        setImage: function (slot, w, h, rgba) {
            assert(w >= 1 && w <= anim.MAX_TILE_DIM && h >= 1 && h <= anim.MAX_TILE_DIM);
            assert(Buffer.isBuffer(rgba) && rgba.length === w * h * 4);
            images.push({ slot: slot, w: w, h: h, buf: rgba });
        }
    };
    const mockFS = {
        setup: function () {},
        area: function () { return { x: 0, y: 46, right: 1600, bottom: 520, touchX: 0 }; },
        button: function (cv, id, x, y, w, h, run) { buttons[id] = run; }
    };
    const customRequire = function (id) {
        if (id === './kit/mgu') return { run: function (app) { app.start(mockCtx); } };
        if (id === './kit/record') return mockRecord;
        if (id === './kit/fullscreen') return mockFS;
        if (id === './kit/signals') return { watch: function () { return Promise.resolve({ available: false }); } };
        if (id === 'fs') return { readFileSync: function () { throw new Error('no catalog'); } };
        if (id.startsWith('.')) return require(path.join(appDir, id));
        return require(id);
    };
    vm.runInNewContext(src, {
        require: customRequire, module: { exports: {} }, exports: {},
        Buffer: Buffer, Uint8Array: Uint8Array, Map: Map, Set: Set,
        Object: Object, Array: Array, Number: Number, String: String, Boolean: Boolean,
        Math: Math, JSON: JSON, Error: Error, Promise: Promise, RegExp: RegExp,
        Date: FakeDate, console: console, process: process,
        setTimeout: function (fn, ms) {
            const t = { id: tid++, fn: fn, at: fakeNow + (ms || 0), dead: false };
            timeouts.push(t);
            return t;
        },
        clearTimeout: function (t) { if (t) t.dead = true; },
        setInterval: function () { return {}; },
        clearInterval: function () {}
    }, { filename: 'main.js' });

    function pump(ms) {
        const end = fakeNow + ms;
        while (true) {
            timeouts.sort(function (a, b) { return a.at - b.at; });
            const next = timeouts.find(function (t) { return !t.dead && t.at <= end; });
            if (!next) break;
            next.dead = true;
            fakeNow = next.at;
            next.fn();
        }
        fakeNow = end;
    }

    /* Max Passengers -> 2L/2R tilt -> untilt */
    buttons.maxp(); pump(1000);
    buttons['2Ltilt'](); pump(2000);
    buttons['2Ltilt'](); pump(2000);
    buttons['2Rtilt'](); pump(2000);
    buttons['2Rtilt'](); pump(2000);

    /* Max Cargo -> 2L tilt -> untilt -> Max Cargo -> 2R tilt -> untilt */
    buttons.maxc(); pump(7000);
    buttons['2Ltilt'](); pump(3000);
    buttons['2Ltilt'](); pump(3000);
    buttons.maxc(); pump(4000);
    buttons['2Rtilt'](); pump(3000);
    buttons['2Rtilt'](); pump(3000);

    /* Mid-animation interrupts: Max Cargo -> rapid tilt/untilt -> Max Passengers -> hide/show */
    buttons.maxc(); pump(200);
    buttons['2Ltilt'](); pump(150);
    buttons['2Ltilt'](); pump(150);
    buttons.maxp(); pump(100);
    if (onVisible) { onVisible('MAIN', false); onVisible('MAIN', true); }
    pump(7000);

    /* Confirm consecutive PATCH_SLOT uploads never alias the same Buffer */
    const patches = images.filter(function (im) { return im.slot === 8220; });
    assert(patches.length > 50, 'expected animated patch uploads');
    for (let i = 1; i < patches.length; i++) {
        assert.notStrictEqual(patches[i].buf, patches[i - 1].buf,
            'PATCH_SLOT upload #' + i + ' aliased previous buffer');
    }

    const errors = logs.filter(function (l) {
        return /draw failed|anim tick failed/i.test(l);
    });
    assert.deepStrictEqual(errors, [], 'unexpected render/anim errors: ' + errors.join('; '));
});

console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
