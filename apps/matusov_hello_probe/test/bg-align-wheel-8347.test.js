// BMW Messages 8.34.7 tests: per-photo vertical Align slider state/helpers/layout,
// live overscan offset without re-upload, wheel blink fix (hasAnyActiveBgUploaded),
// rapid wheel request coalescing, single wheel enqueue, and Node-8 style checks.
// Run: node test/bg-align-wheel-8347.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const bg = require('../bg-theme.js');

const ROOT = path.join(__dirname, '..');
const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
const mainSrc = fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8');
const bgThemeSrc = fs.readFileSync(path.join(ROOT, 'bg-theme.js'), 'utf8');

const PHOTO_IDS = ['bamboo', 'interior', 'alpine', 'road', 'redforest', 'neonm'];

// === 1. VERSION 8.34.7 ===
assert.strictEqual(appJson.version, '8.34.7');
assert.ok(appJson.description.includes('8.34.7'), 'app.json description mentions 8.34.7');
assert.ok(mainSrc.includes("log.info('bmw messages 8.34.7 starting (gz=' + hasGzip() + ')');"));
assert.ok(mainSrc.includes("const statusVer = ['Version', 'BMW Messages 8.34.7'];"));

// === 2. ALIGN DEFAULTS, NORMALIZE, CLAMP, INVALID, LOAD/SAVE ROUNDTRIP ===
{
    assert.deepStrictEqual(bg.BG_PHOTO_MODES.map((m) => m.id), PHOTO_IDS);
    assert.deepStrictEqual(bg.defaultAlignByPhoto(), {
        bamboo: 0, interior: 0, alpine: 0, road: 0, redforest: 0, neonm: 0
    });
    assert.deepStrictEqual(bg.BG_DEFAULTS.alignByPhoto, {
        bamboo: 0, interior: 0, alpine: 0, road: 0, redforest: 0, neonm: 0
    });
    PHOTO_IDS.forEach((id) => {
        assert.strictEqual(bg.alignSettingKey(id), 'bgAlign_' + id);
    });

    // Invalid / missing / out-of-range / float / -0
    assert.strictEqual(bg.normalizeAlignValue(undefined), 0);
    assert.strictEqual(bg.normalizeAlignValue(null), 0);
    assert.strictEqual(bg.normalizeAlignValue(''), 0);
    assert.strictEqual(bg.normalizeAlignValue('abc'), 0);
    assert.strictEqual(bg.normalizeAlignValue(NaN), 0);
    assert.strictEqual(bg.normalizeAlignValue(Infinity), 0);
    assert.strictEqual(bg.normalizeAlignValue(-Infinity), 0);
    assert.strictEqual(bg.normalizeAlignValue(-999), -50);
    assert.strictEqual(bg.normalizeAlignValue(999), 50);
    assert.strictEqual(bg.normalizeAlignValue(12.6), 13);
    assert.strictEqual(bg.normalizeAlignValue(-12.6), -13);
    assert.ok(Object.is(bg.normalizeAlignValue(-0.1), 0), 'no -0');

    // normalizeBgSettings preserves valid align map and fills missing defaults
    const norm = bg.normalizeBgSettings({
        mode: 'bamboo',
        alignByPhoto: { bamboo: 25, alpine: -80, road: 'bad', neonm: 12.4 }
    });
    assert.deepStrictEqual(norm.alignByPhoto, {
        bamboo: 25, interior: 0, alpine: -50, road: 0, redforest: 0, neonm: 12
    });

    // Backward compatible load with no align keys -> all 0
    const mem = new Map([['bgMode', 'bamboo'], ['bgBlur', '30'], ['bgDarkness', '59']]);
    const store = { get: (k) => mem.get(k), set: (k, v) => mem.set(k, v) };
    const loadedOld = bg.loadBgSettings(store);
    assert.deepStrictEqual(loadedOld.alignByPhoto, bg.defaultAlignByPhoto());

    // Save/load roundtrip for all 6 photo ids
    const saved = {
        mode: 'road',
        color: '#336699',
        darkness: 44,
        blur: 20,
        alignByPhoto: { bamboo: -50, interior: -15, alpine: 0, road: 33, redforest: 50, neonm: 7 }
    };
    bg.saveBgSettings(store, saved);
    PHOTO_IDS.forEach((id) => {
        assert.strictEqual(mem.get('bgAlign_' + id), String(saved.alignByPhoto[id]));
    });
    assert.deepStrictEqual(bg.loadBgSettings(store), saved);

    // Invalid persisted align value -> 0 on load
    mem.set('bgAlign_bamboo', 'corrupt');
    mem.set('bgAlign_alpine', '123');
    mem.set('bgAlign_neonm', '-99');
    const reloaded = bg.loadBgSettings(store);
    assert.strictEqual(reloaded.alignByPhoto.bamboo, 0);
    assert.strictEqual(reloaded.alignByPhoto.alpine, 50);
    assert.strictEqual(reloaded.alignByPhoto.neonm, -50);

    // Throwing store never crashes
    const broken = {
        get: () => { throw new Error('err'); },
        set: () => { throw new Error('err'); }
    };
    assert.deepStrictEqual(bg.loadBgSettings(broken), bg.BG_DEFAULTS);
    bg.saveBgSettings(broken, saved);
}

// === 3. PATCH MERGE (mergeBgSettingsPatch) ===
{
    const base = bg.normalizeBgSettings({
        mode: 'bamboo',
        color: '#112233',
        darkness: 40,
        blur: 25,
        alignByPhoto: { bamboo: -10, interior: 15, alpine: 20, road: -30, redforest: 5, neonm: 45 }
    });
    const baseSnap = JSON.stringify(base);
    const merged = bg.mergeBgSettingsPatch(base, { alignByPhoto: { bamboo: 20 } });
    assert.strictEqual(JSON.stringify(base), baseSnap, 'base not mutated');
    assert.strictEqual(merged.mode, 'bamboo');
    assert.strictEqual(merged.color, '#112233');
    assert.strictEqual(merged.darkness, 40);
    assert.strictEqual(merged.blur, 25);
    assert.deepStrictEqual(merged.alignByPhoto, {
        bamboo: 20, interior: 15, alpine: 20, road: -30, redforest: 5, neonm: 45
    });

    // Mode change preserves existing alignByPhoto
    const switched = bg.mergeBgSettingsPatch(merged, { mode: 'color', color: '#445566' });
    assert.strictEqual(switched.mode, 'color');
    assert.deepStrictEqual(switched.alignByPhoto, merged.alignByPhoto);

    // Out-of-range/invalid in patch clamped/defaulted
    const clamped = bg.mergeBgSettingsPatch(merged, { alignByPhoto: { alpine: -999, road: 'oops' } });
    assert.strictEqual(clamped.alignByPhoto.alpine, -50);
    assert.strictEqual(clamped.alignByPhoto.road, 0);
    assert.strictEqual(clamped.alignByPhoto.bamboo, 20);
}

// === 4. ALIGN ENABLED, VALUE, OFFSET, VALUE-AT-Y, DRAW RECT ===
{
    assert.strictEqual(bg.alignEnabledForMode('default'), false);
    assert.strictEqual(bg.alignEnabledForMode('color'), false);
    assert.strictEqual(bg.alignEnabledForMode('unknown'), false);
    PHOTO_IDS.forEach((id) => {
        assert.strictEqual(bg.alignEnabledForMode(id), true, id + ' enables align');
    });

    const state = {
        mode: 'bamboo',
        alignByPhoto: { bamboo: -25, alpine: 40 }
    };
    assert.strictEqual(bg.alignValueForPhoto(state, 'bamboo'), -25);
    assert.strictEqual(bg.alignValueForPhoto(state, 'alpine'), 40);
    assert.strictEqual(bg.alignValueForPhoto(state, 'road'), 0);
    assert.strictEqual(bg.alignValueForPhoto(state, 'default'), 0);
    assert.strictEqual(bg.alignValueForPhoto(state, 'color'), 0);

    // Offset px mapping
    assert.strictEqual(bg.alignOffsetPx(-50, 32), -32);
    assert.strictEqual(bg.alignOffsetPx(0, 32), 0);
    assert.strictEqual(bg.alignOffsetPx(50, 32), 32);
    assert.strictEqual(bg.alignOffsetPx(-25, 32), -16);
    assert.strictEqual(bg.alignOffsetPx(25, 32), 16);

    // Overscanned draw rect covers fullH with no gaps at extremes
    const rNeg = bg.photoBgDrawRect(520, { mode: 'bamboo', alignByPhoto: { bamboo: -50 } }, 'bamboo');
    assert.deepStrictEqual(rNeg, { x: 0, y: -64, w: 1600, h: 584, offsetPx: -32 });
    assert.ok(rNeg.y <= 0 && rNeg.y + rNeg.h >= 520);

    const rMid = bg.photoBgDrawRect(520, { mode: 'bamboo', alignByPhoto: { bamboo: 0 } }, 'bamboo');
    assert.deepStrictEqual(rMid, { x: 0, y: -32, w: 1600, h: 584, offsetPx: 0 });
    assert.ok(rMid.y <= 0 && rMid.y + rMid.h >= 520);

    const rPos = bg.photoBgDrawRect(520, { mode: 'bamboo', alignByPhoto: { bamboo: 50 } }, 'bamboo');
    assert.deepStrictEqual(rPos, { x: 0, y: 0, w: 1600, h: 584, offsetPx: 32 });
    assert.ok(rPos.y <= 0 && rPos.y + rPos.h >= 520);

    // alignValueAtY: top, bottom, clamp, center detent abs <= 4 -> 0
    const AL = { top: 422, bottom: 536, cy: 479, h: 114 };
    assert.strictEqual(bg.alignValueAtY(AL.top, AL), -50);
    assert.strictEqual(bg.alignValueAtY(AL.top - 40, AL), -50);
    assert.strictEqual(bg.alignValueAtY(AL.bottom, AL), 50);
    assert.strictEqual(bg.alignValueAtY(AL.bottom + 40, AL), 50);
    assert.strictEqual(bg.alignValueAtY(AL.cy, AL), 0);
    // Detent zone: ±4 out of 50 => ±4.56px around center
    assert.strictEqual(bg.alignValueAtY(AL.cy - 4, AL), 0);
    assert.strictEqual(bg.alignValueAtY(AL.cy + 4, AL), 0);
    assert.ok(bg.alignValueAtY(AL.cy - 10, AL) < -4);
    assert.ok(bg.alignValueAtY(AL.cy + 10, AL) > 4);
}

// === 5. LAYOUT GEOMETRY ===
{
    const L = bg.computeBgSettingsLayout(88, 1592, 79, 508);
    const AL = L.alignSlider;
    const tileEnd = L.tiles[L.tiles.length - 1].x + L.tiles[L.tiles.length - 1].w;
    assert.ok(AL, 'alignSlider present in layout');
    assert.strictEqual(AL.h, 114);
    assert.strictEqual(AL.top, L.darknessSlider.y + 4);
    assert.strictEqual(AL.bottom, AL.top + 114);
    assert.strictEqual(AL.cy, AL.top + 57);
    assert.strictEqual(AL.hitLeft, AL.cx - 30);
    assert.strictEqual(AL.hitRight, AL.cx + 30);
    assert.strictEqual(AL.hitTop, AL.top - 24);
    assert.strictEqual(AL.hitBottom, AL.bottom + 16);
    assert.strictEqual(AL.labelY, AL.top - 14);
    // Darkness/blur sliders shortened by BG_ALIGN_RESERVE_W (114)
    assert.strictEqual(tileEnd - (L.darknessSlider.x + L.darknessSlider.w), 114);
    assert.strictEqual(tileEnd - (L.blurSlider.x + L.blurSlider.w), 114);
    // No overlap between slider hit areas and align hit area
    assert.ok(L.darknessSlider.x + L.darknessSlider.w + 16 <= AL.hitLeft, 'no horizontal overlap with align');
    // Inside card bounds
    assert.ok(AL.hitRight <= L.cardX + L.cardW, 'align hit right inside card');
    assert.ok(AL.top >= L.dividerY && AL.bottom <= L.cardY + L.cardH, 'align track inside card');
}

// === 6. ACTIVE KEY UNCHANGED BY ALIGN (NO RE-UPLOAD / RE-BLUR) ===
{
    const a = { mode: 'bamboo', color: '#9b7b2f', darkness: 59, blur: 30, alignByPhoto: { bamboo: -50 } };
    const b = { mode: 'bamboo', color: '#9b7b2f', darkness: 59, blur: 30, alignByPhoto: { bamboo: 0 } };
    const c = { mode: 'bamboo', color: '#9b7b2f', darkness: 59, blur: 30, alignByPhoto: { bamboo: 50 } };
    const key = bg.bgActiveKey(a);
    assert.strictEqual(key, 'photo|bamboo|2');
    assert.strictEqual(bg.bgActiveKey(b), key);
    assert.strictEqual(bg.bgActiveKey(c), key);
    // Queue returns false (already uploaded) when align changes
    const q = bg.createBgJobQueue();
    let runs = 0;
    q.requestActiveBg(key, () => { runs++; return true; });
    assert.strictEqual(q.step().ok, true);
    assert.strictEqual(runs, 1);
    assert.strictEqual(q.requestActiveBg(bg.bgActiveKey(c), () => { runs++; return true; }), false);
    assert.strictEqual(runs, 1);
}

// === 7. WHEEL BLINK FIX: hasAnyActiveBgUploaded + 20 RAPID COALESCE + SINGLE WHEEL ENQUEUE ===
{
    const q = bg.createBgJobQueue();
    assert.strictEqual(q.hasAnyActiveBgUploaded(), false);

    // First upload sets hasAnyActiveBgUploaded = true
    q.requestActiveBg('color|#111111', () => true);
    assert.strictEqual(q.hasAnyActiveBgUploaded(), false);
    assert.strictEqual(q.step().ok, true);
    assert.strictEqual(q.hasAnyActiveBgUploaded(), true);
    assert.strictEqual(q.hasActiveBgUploaded('color|#111111'), true);

    // 20 rapid color requests while dragging wheel: only latest runs & uploads once
    const ran = [];
    for (let i = 1; i <= 20; i++) {
        const hex = '#' + (i < 10 ? '0' : '') + i + '3344';
        q.requestActiveBg('color|' + hex, () => { ran.push(hex); return true; });
        // Previous background remains reported uploaded throughout drag -> no blink
        assert.strictEqual(q.hasAnyActiveBgUploaded(), true);
    }
    assert.strictEqual(q.hasActiveBgUploaded('color|#203344'), false);
    assert.strictEqual(q.activePendingKey(), 'color|#203344');
    const stepRes = q.step();
    assert.strictEqual(stepRes.ok, true);
    assert.strictEqual(stepRes.key, 'color|#203344');
    assert.deepStrictEqual(ran, ['#203344'], 'only latest color ran, intermediates never uploaded');
    assert.strictEqual(q.hasActiveBgUploaded('color|#203344'), true);
    assert.strictEqual(q.activePendingKey(), null);

    // Wheel asset enqueued once and never re-queued
    q.resumeSettings();
    let wheelRuns = 0;
    assert.strictEqual(q.enqueue('wheel', () => { wheelRuns++; return true; }), true);
    assert.strictEqual(q.enqueue('wheel', () => { wheelRuns++; return true; }), false);
    assert.strictEqual(q.step().key, 'wheel');
    assert.strictEqual(wheelRuns, 1);
    assert.strictEqual(q.isReady('wheel'), true);
    assert.strictEqual(q.enqueue('wheel', () => { wheelRuns++; return true; }), false);
    assert.strictEqual(wheelRuns, 1);

    // cancelActiveBg cancels pending job without clearing activeUploadedKey
    q.requestActiveBg('color|#ff0000', () => true);
    q.cancelActiveBg();
    assert.strictEqual(q.activePendingKey(), null);
    assert.strictEqual(q.hasAnyActiveBgUploaded(), true);
}

// === 8. MAIN.JS WIRING & NODE-8 STYLE IN bg-theme.js ===
{
    assert.ok(mainSrc.includes('bgQueue.hasAnyActiveBgUploaded()'));
    assert.ok(mainSrc.includes('bgTheme.mergeBgSettingsPatch(state.bg, patch)'));
    assert.ok(mainSrc.includes('bgTheme.photoBgDrawRect(fullH, bg, bg.mode)'));
    assert.ok(mainSrc.includes('bgTheme.photoBgDrawRect(fullH, curBg, curBg.mode)'));
    assert.ok(mainSrc.includes('bgTheme.BG_ALIGN_DOUBLE_TAP_MS'));
    assert.ok(mainSrc.includes("txt('Align', AL.cx, AL.labelY"));
    // Strip comments in bg-theme.js and verify no optional chaining, nullish coalescing, or spread
    const noComments = bgThemeSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.strictEqual(/\?\./.test(noComments), false, 'no optional chaining in bg-theme.js');
    assert.strictEqual(/\?\?/.test(noComments), false, 'no nullish coalescing in bg-theme.js');
    assert.strictEqual(/\.\.\./.test(noComments), false, 'no spread syntax in bg-theme.js');
}

console.log('bg-align-wheel-8347 tests pass');
