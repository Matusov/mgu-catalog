// BMW Messages 8.34.3 tests: lazy one-at-a-time background asset queue,
// non-blocking draw/ensure/sync paths, placeholders for not-ready assets,
// priority active background coalescing, Settings pause/resume, and 8.34.3 version bump.
// Run: node test/bg-lazy-8343.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const m = require('../main.js');
const bg = m.bgTheme;

function sliceFunctionBody(src, signature) {
    const start = src.indexOf(signature);
    assert.ok(start >= 0, 'missing function signature: ' + signature);
    const open = src.indexOf('{', start);
    assert.ok(open >= 0, 'missing opening brace for: ' + signature);
    let depth = 0;
    for (let i = open; i < src.length; i++) {
        const ch = src[i];
        if (ch === '{') depth++;
        else if (ch === '}') {
            depth--;
            if (depth === 0) return src.slice(open, i + 1);
        }
    }
    throw new Error('unterminated function body: ' + signature);
}

const mainSrc = fs.readFileSync(path.resolve(__dirname, '../main.js'), 'utf8');
const bgThemeSrc = fs.readFileSync(path.resolve(__dirname, '../bg-theme.js'), 'utf8');
const appJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../app.json'), 'utf8'));

// === 1. VERSION 8.34.3 ===
assert.strictEqual(appJson.version, '8.34.7');
assert.ok(mainSrc.includes("log.info('bmw messages 8.34.7 starting (gz=' + hasGzip() + ')');"));
assert.ok(mainSrc.includes("const statusVer = ['Version', 'BMW Messages 8.34.7'];"));

// === 2. TICK SPACING & PLANNED ORDER ===
assert.strictEqual(typeof m.createBgJobQueue, 'function');
assert.strictEqual(m.createBgJobQueue, bg.createBgJobQueue);
assert.ok(bg.BG_QUEUE_TICK_MS >= 90 && bg.BG_QUEUE_TICK_MS <= 120, 'tick spacing ~90-120ms');
assert.strictEqual(m.BG_QUEUE_TICK_MS, bg.BG_QUEUE_TICK_MS);

const expectedOrder = [
    'colorTile',
    'wheel',
    'tile:bamboo',
    'tile:interior',
    'tile:alpine',
    'tile:road',
    'tile:redforest',
    'tile:neonm'
];
assert.deepStrictEqual(bg.bgSettingsJobKeys(), expectedOrder);

// === 3. ACTIVE BG KEY HELPER ===
assert.strictEqual(bg.bgActiveKey({ mode: 'default', color: '#9b7b2f', blur: 62 }), null);
assert.strictEqual(bg.bgActiveKey({ mode: 'color', color: '#112233', blur: 62 }), 'color|#112233');
assert.strictEqual(
    bg.bgActiveKey({ mode: 'bamboo', color: '#9b7b2f', blur: 62 }),
    'photo|bamboo|' + bg.blurRadiusForPercent(62)
);
// Blur percentages mapping to the same integer radius coalesce to the same key.
assert.strictEqual(
    bg.bgActiveKey({ mode: 'alpine', blur: 0 }),
    'photo|alpine|0'
);

// === 4. QUEUE PROCESSES ONE JOB AT A TIME IN ORDER + PAUSE/RESUME ===
{
    const q = m.createBgJobQueue();
    const ran = [];
    const keys = bg.bgSettingsJobKeys();
    for (let i = 0; i < keys.length; i++) {
        (function (k) {
            assert.strictEqual(q.enqueue(k, function () { ran.push(k); return true; }), true);
        })(keys[i]);
    }
    // Duplicate enqueue guarded while pending.
    assert.strictEqual(q.enqueue('colorTile', function () { ran.push('dup'); return true; }), false);
    assert.strictEqual(q.pendingCount(), 8);
    assert.deepStrictEqual(q.pendingOrder(), expectedOrder);

    // Starts paused while Settings is closed: step() does nothing.
    assert.strictEqual(q.isSettingsPaused(), true);
    assert.strictEqual(q.hasRunnable(), false);
    assert.strictEqual(q.step(), null);
    assert.deepStrictEqual(ran, []);

    // Open Settings: process strictly ONE job per tick.
    q.resumeSettings();
    assert.strictEqual(q.hasRunnable(), true);
    const r1 = q.step();
    assert.deepStrictEqual(r1, { kind: 'asset', key: 'colorTile', ok: true });
    assert.deepStrictEqual(ran, ['colorTile']);
    assert.strictEqual(q.isReady('colorTile'), true);
    assert.strictEqual(q.isReady('wheel'), false);

    // Ready cache prevents re-enqueue / re-decode / re-upload.
    assert.strictEqual(q.enqueue('colorTile', function () { ran.push('redecode'); return true; }), false);

    const r2 = q.step();
    assert.deepStrictEqual(r2, { kind: 'asset', key: 'wheel', ok: true });
    assert.deepStrictEqual(ran, ['colorTile', 'wheel']);

    // Close Settings mid-queue: pauses remaining photo tiles.
    q.pauseSettings();
    assert.strictEqual(q.hasRunnable(), false);
    assert.strictEqual(q.step(), null);
    assert.deepStrictEqual(ran, ['colorTile', 'wheel']);

    // Reopen Settings: resumes at first photo tile without re-running ready ones.
    q.resumeSettings();
    assert.strictEqual(q.enqueue('colorTile', function () { ran.push('again'); return true; }), false);
    for (let i = 2; i < expectedOrder.length; i++) {
        const res = q.step();
        assert.deepStrictEqual(res, { kind: 'asset', key: expectedOrder[i], ok: true });
        assert.strictEqual(ran.length, i + 1);
        assert.strictEqual(q.isReady(expectedOrder[i]), true);
    }
    assert.strictEqual(q.hasRunnable(), false);
    assert.strictEqual(q.step(), null);
    assert.deepStrictEqual(ran, expectedOrder);
}

// === 5. FAILED ASSET NOT RE-ENQUEUED ENDLESSLY ===
{
    const q = m.createBgJobQueue();
    q.resumeSettings();
    let calls = 0;
    assert.strictEqual(q.enqueue('tile:alpine', function () { calls++; return false; }), true);
    const res = q.step();
    assert.deepStrictEqual(res, { kind: 'asset', key: 'tile:alpine', ok: false });
    assert.strictEqual(q.isReady('tile:alpine'), false);
    assert.strictEqual(q.isFailed('tile:alpine'), true);
    assert.strictEqual(q.enqueue('tile:alpine', function () { calls++; return true; }), false);
    assert.strictEqual(calls, 1);
}

// === 6. PRIORITY SELECTED BG ONLY + BLUR/COLOR COALESCING ===
{
    const q = m.createBgJobQueue();
    const log = [];
    // Enqueue settings assets while open.
    q.resumeSettings();
    q.enqueue('colorTile', function () { log.push('asset:colorTile'); return true; });
    q.enqueue('wheel', function () { log.push('asset:wheel'); return true; });

    // Rapid blur radius changes before tick fires: coalesce to latest only.
    assert.strictEqual(q.requestActiveBg('photo|bamboo|11', function () { log.push('bg:bamboo:11'); return true; }), true);
    assert.strictEqual(q.requestActiveBg('photo|bamboo|7', function () { log.push('bg:bamboo:7'); return true; }), true);
    assert.strictEqual(q.requestActiveBg('photo|bamboo|3', function () { log.push('bg:bamboo:3'); return true; }), true);
    // Duplicate same pending key ignored.
    assert.strictEqual(q.requestActiveBg('photo|bamboo|3', function () { log.push('bg:bamboo:3:dup'); return true; }), false);
    assert.strictEqual(q.activePendingKey(), 'photo|bamboo|3');
    assert.strictEqual(q.hasActiveBgUploaded('photo|bamboo|3'), false);

    // First step runs priority activeBg ONLY (not settings tiles, not older radii).
    const rBg = q.step();
    assert.deepStrictEqual(rBg, { kind: 'activeBg', key: 'photo|bamboo|3', ok: true });
    assert.deepStrictEqual(log, ['bg:bamboo:3']);
    assert.strictEqual(q.hasActiveBgUploaded('photo|bamboo|3'), true);
    assert.strictEqual(q.activePendingKey(), null);
    // Already-uploaded activeBg key is not re-enqueued.
    assert.strictEqual(q.requestActiveBg('photo|bamboo|3', function () { log.push('bg:bamboo:3:re'); return true; }), false);

    // Closing Settings still allows a requested main background job to run.
    q.pauseSettings();
    assert.strictEqual(q.requestActiveBg('color|#2288ff', function () { log.push('bg:color:#2288ff'); return true; }), true);
    assert.strictEqual(q.hasRunnable(), true);
    const rCol = q.step();
    assert.deepStrictEqual(rCol, { kind: 'activeBg', key: 'color|#2288ff', ok: true });
    assert.deepStrictEqual(log, ['bg:bamboo:3', 'bg:color:#2288ff']);
    // Settings tile did not run while paused.
    assert.strictEqual(q.isReady('colorTile'), false);

    // cancelActiveBg clears pending job when switching back to Default.
    assert.strictEqual(q.requestActiveBg('photo|neonm|9', function () { log.push('bg:neonm:9'); return true; }), true);
    q.cancelActiveBg();
    assert.strictEqual(q.activePendingKey(), null);
    assert.strictEqual(q.hasRunnable(), false);
    assert.strictEqual(q.step(), null);
}

// === 7. SOURCE GUARDS: NO SYNC DECODE / BLUR / GENERATE / SETIMAGE IN DRAW, ENSURE, SYNC ===
{
    const forbidden = [
        'readFileSync',
        'gunzipSync',
        'decodeBundledPng',
        'generateColorTileRgba',
        'generateColorWheelRgba',
        'generateColorModeBgRgba',
        'applyRoundedAlpha',
        'boxBlurRgba',
        'record.setImage'
    ];
    const checked = [
        ['draw()', sliceFunctionBody(mainSrc, 'function draw()')],
        ['ensureBgAssets()', sliceFunctionBody(mainSrc, 'function ensureBgAssets()')],
        ['syncActiveBackground()', sliceFunctionBody(mainSrc, 'function syncActiveBackground()')]
    ];
    for (let i = 0; i < checked.length; i++) {
        const label = checked[i][0];
        const body = checked[i][1];
        for (let j = 0; j < forbidden.length; j++) {
            assert.ok(!body.includes(forbidden[j]), label + ' must not call ' + forbidden[j]);
        }
    }

    // Selected-bg loader decodes only meta.file, never loops BG_PHOTO_MODES.
    const activePhotoBody = sliceFunctionBody(mainSrc, 'function uploadActivePhotoBg(meta, radius)');
    assert.ok(!activePhotoBody.includes('BG_PHOTO_MODES'), 'uploadActivePhotoBg loads only selected photo');
    assert.ok(activePhotoBody.includes("'bg_' + meta.file + '.png'"));

    // draw() gates Settings tile/color/wheel cv.image on bgQueue.isReady(...) with dark rounded rect placeholders.
    const drawBody = checked[0][1];
    assert.ok(drawBody.includes("bgQueue.isReady('colorTile') && cv.image"));
    assert.ok(drawBody.includes("bgQueue.isReady('tile:' + tile.id) && cv.image"));
    assert.ok(drawBody.includes("bgQueue.isReady('wheel') && cv.image"));
    assert.ok(drawBody.includes("rr(tile.x, tile.y, tile.w, tile.h, 14, '#242b38')"));
    assert.ok(drawBody.includes("rr(W.x, W.y, W.size, W.size, Math.round(W.size / 2), '#242b38')"));

    // Scheduler integration uses consolidated scheduler with pauseWhenHidden=true and ~100ms spacing.
    assert.ok(mainSrc.includes("scheduler.setTimeout('bgQueue', runBgQueueTick, bgTheme.BG_QUEUE_TICK_MS, true)"));
    assert.ok(mainSrc.includes('bgQueue.pauseSettings()'));
    assert.ok(mainSrc.includes('bgQueue.resumeSettings()'));
    assert.ok(mainSrc.includes("scheduler.cancel('bgQueue')"));
    assert.ok(mainSrc.includes('bgQueue.step()'));
    assert.ok(mainSrc.includes('if (res && res.ok) requestRender();'));

    // Node-8 syntax sanity on new helper code.
    assert.ok(!bgThemeSrc.includes('?.') && !bgThemeSrc.includes('??'), 'bg-theme.js stays Node-8 compatible');
}

console.log('bg-lazy-8343 tests pass');
