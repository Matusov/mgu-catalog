// BMW Messages 8.34.6 tests: simulate selecting each of the 6 photo backgrounds
// (normalize + save + load state, bgActiveKey, queue request + step, decode embedded
// bg via bg-jpeg, blur radius for 30%, 960x360x4 nonzero buffer, uploaded flag),
// assert all bg dims <= 1024, active bg retry cap (fail twice then succeed,
// fail 3 times stops, reset on different key / success), and tile fallback in
// uploadActivePhotoBg when bg decode fails.
// Run: node test/bg-select-8346.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const appDir = path.resolve(__dirname, '..');
const appJson = JSON.parse(fs.readFileSync(path.join(appDir, 'app.json'), 'utf8'));
const mainSrc = fs.readFileSync(path.join(appDir, 'main.js'), 'utf8');
const bgImages = require(path.join(appDir, 'bg-images.js'));
const bgJpeg = require(path.join(appDir, 'bg-jpeg.js'));
const m = require(path.join(appDir, 'main.js'));
const bg = m.bgTheme;

function countNonzero(arr) {
    let n = 0;
    for (let i = 0; i < arr.length; i++) {
        if (arr[i] !== 0) n++;
    }
    return n;
}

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

// === 1. VERSION 8.34.6, DIMS <= 1024, DEFAULTS UNCHANGED ===
assert.strictEqual(appJson.version, '8.34.6');
assert.ok(mainSrc.includes("log.info('bmw messages 8.34.6 starting (gz=' + hasGzip() + ')');"));
assert.ok(mainSrc.includes("const statusVer = ['Version', 'BMW Messages 8.34.6'];"));
assert.strictEqual(m.BG_RAW_W, 960);
assert.strictEqual(m.BG_RAW_H, 360);
assert.ok(m.BG_RAW_W >= 1 && m.BG_RAW_W <= 1024, 'BG_RAW_W must be in 1..1024');
assert.ok(m.BG_RAW_H >= 1 && m.BG_RAW_H <= 1024, 'BG_RAW_H must be in 1..1024');
assert.strictEqual(bg.BG_TILE_W, 330);
assert.strictEqual(bg.BG_TILE_H, 264);
assert.strictEqual(bg.BG_DEFAULTS.blur, 30);
assert.strictEqual(bg.BG_DEFAULTS.darkness, 59);

// Verify all embedded bg_* JPEGs are <= 1024 on both axes and exact 960x360.
const photoModes = bg.BG_PHOTO_MODES;
assert.strictEqual(photoModes.length, 6, 'expected 6 photo modes');
for (let i = 0; i < photoModes.length; i++) {
    const pm = photoModes[i];
    const b64 = bgImages['bg_' + pm.file];
    assert.strictEqual(typeof b64, 'string', pm.id + ' bg string');
    const raw = bgJpeg(Buffer.from(b64, 'base64'), { useTArray: true });
    assert.ok(raw && raw.data, pm.id + ' bg decoded');
    assert.ok(raw.width >= 1 && raw.width <= 1024, pm.id + ' width <= 1024');
    assert.ok(raw.height >= 1 && raw.height <= 1024, pm.id + ' height <= 1024');
    assert.strictEqual(raw.width, 960, pm.id + ' width 960');
    assert.strictEqual(raw.height, 360, pm.id + ' height 360');
    assert.strictEqual(raw.data.length, 960 * 360 * 4, pm.id + ' rgba length');
}

// === 2. SIMULATE SELECTING EACH OF THE 6 PHOTOS ===
const expectedBytes = 960 * 360 * 4;
const expectedRadius = bg.blurRadiusForPercent(30);
assert.strictEqual(expectedRadius, 2, 'blur 30% -> radius 2');

const mem = new Map();
const store = {
    get: function (k) { return mem.get(k); },
    set: function (k, v) { mem.set(k, v); }
};
const queue = m.createBgJobQueue();
const uploads = [];
const mockRecord = {
    setImage: function (slot, w, h, data) {
        uploads.push({ slot: slot, w: w, h: h, len: data.length, nonzero: countNonzero(data) });
    }
};
const uploadBody = sliceFunctionBody(mainSrc, 'function uploadActivePhotoBg(meta, radius)');

function makeUploadFn(recordObj, decodeFn, logFn) {
    const ctx = {
        activeBgRaw: null,
        activeBgRawId: null,
        bgBlurOutBuf: null,
        bgBlurTmpBuf: null,
        bgPhotoRawCache: Object.create(null)
    };
    const fn = new Function(
        'record', 'decodeBundledPng', 'bgTheme', 'log', 'ctx',
        'return function uploadActivePhotoBg(meta, radius) {' +
        ' var activeBgRaw = ctx.activeBgRaw, activeBgRawId = ctx.activeBgRawId,' +
        ' bgBlurOutBuf = ctx.bgBlurOutBuf, bgBlurTmpBuf = ctx.bgBlurTmpBuf,' +
        ' bgPhotoRawCache = ctx.bgPhotoRawCache;' +
        ' try {' + uploadBody.slice(1, -1) +
        ' } finally {' +
        ' ctx.activeBgRaw = activeBgRaw; ctx.activeBgRawId = activeBgRawId;' +
        ' ctx.bgBlurOutBuf = bgBlurOutBuf; ctx.bgBlurTmpBuf = bgBlurTmpBuf;' +
        ' }' +
        '}'
    )(recordObj, decodeFn, bg, { info: logFn }, ctx);
    return fn;
}

const primaryLogs = [];
const uploadPrimary = makeUploadFn(
    mockRecord,
    function (filename) {
        const base = String(filename || '').replace(/\.png$/i, '');
        const dims = m.bundledRawDims(base);
        if (!dims || !bgImages[base]) return null;
        return m.decodeEmbeddedJpeg(bgImages[base], dims.w, dims.h, bgJpeg);
    },
    function (msg) { primaryLogs.push(msg); }
);

for (let i = 0; i < photoModes.length; i++) {
    const pm = photoModes[i];
    // Normalize, save, and reload state.
    const nextState = bg.normalizeBgSettings({ mode: pm.id, blur: 30, darkness: 59 });
    assert.strictEqual(nextState.mode, pm.id);
    assert.strictEqual(nextState.blur, 30);
    assert.strictEqual(nextState.darkness, 59);
    bg.saveBgSettings(store, nextState);
    const loaded = bg.loadBgSettings(store);
    assert.strictEqual(loaded.mode, pm.id, pm.id + ' persisted mode');
    assert.strictEqual(loaded.blur, 30, pm.id + ' persisted blur');
    assert.strictEqual(loaded.darkness, 59, pm.id + ' persisted darkness');

    // Compute active key and blur radius.
    const radius = bg.blurRadiusForPercent(loaded.blur);
    assert.strictEqual(radius, expectedRadius, pm.id + ' radius for 30%');
    const key = bg.bgActiveKey(loaded);
    assert.strictEqual(key, 'photo|' + pm.id + '|' + expectedRadius, pm.id + ' bgActiveKey');

    // Enqueue + step active background job.
    const meta = bg.bgModeMeta(loaded.mode);
    const reqOk = queue.requestActiveBg(key, function () {
        return uploadPrimary(meta, radius);
    });
    assert.strictEqual(reqOk, true, pm.id + ' requestActiveBg');
    assert.strictEqual(queue.activePendingKey(), key, pm.id + ' pending key');

    const beforeUploads = uploads.length;
    const stepRes = queue.step();
    assert.deepStrictEqual(stepRes, { kind: 'activeBg', key: key, ok: true }, pm.id + ' step ok');
    assert.strictEqual(queue.hasActiveBgUploaded(key), true, pm.id + ' uploaded flag');
    assert.strictEqual(queue.activePendingKey(), null, pm.id + ' queue drained');
    assert.strictEqual(uploads.length, beforeUploads + 1, pm.id + ' setImage called once');

    const u = uploads[uploads.length - 1];
    assert.strictEqual(u.slot, bg.BG_SLOT, pm.id + ' BG_SLOT');
    assert.strictEqual(u.w, 960, pm.id + ' uploaded width');
    assert.strictEqual(u.h, 360, pm.id + ' uploaded height');
    assert.strictEqual(u.len, expectedBytes, pm.id + ' uploaded byte length');
    assert.ok(u.nonzero > 0, pm.id + ' uploaded pixels nonzero');
}
assert.strictEqual(primaryLogs.length, 0, 'primary path must not emit fallback/error logs');

// === 3. QUEUE RETRY SAFETY ===
// 3a. Fail twice then succeed within 3 attempts.
{
    const q = m.createBgJobQueue();
    let calls = 0;
    const key = 'photo|bamboo|2';
    const fn = function () {
        calls++;
        return calls >= 3;
    };

    assert.strictEqual(q.requestActiveBg(key, fn), true, 'attempt 1 queued');
    // Duplicate while pending rejected.
    assert.strictEqual(q.requestActiveBg(key, fn), false, 'dup while pending rejected');
    assert.deepStrictEqual(q.step(), { kind: 'activeBg', key: key, ok: false }, 'attempt 1 failed');
    assert.strictEqual(q.isActiveFailed(key), true);
    assert.strictEqual(q.step(), null, 'step consumes job, no same-tick loop');

    assert.strictEqual(q.requestActiveBg(key, fn), true, 'attempt 2 allowed');
    assert.strictEqual(q.isActiveFailed(key), false, 'failed flag cleared on retry request');
    assert.deepStrictEqual(q.step(), { kind: 'activeBg', key: key, ok: false }, 'attempt 2 failed');
    assert.strictEqual(q.isActiveFailed(key), true);

    assert.strictEqual(q.requestActiveBg(key, fn), true, 'attempt 3 allowed');
    assert.strictEqual(q.isActiveFailed(key), false, 'failed flag cleared on retry request');
    assert.deepStrictEqual(q.step(), { kind: 'activeBg', key: key, ok: true }, 'attempt 3 succeeds');
    assert.strictEqual(q.isActiveFailed(key), false);
    assert.strictEqual(q.hasActiveBgUploaded(key), true);
    assert.strictEqual(calls, 3);
    assert.strictEqual(q.requestActiveBg(key, fn), false, 'already uploaded rejected');
}

// 3b. Fail 3 times stops; switching to a different key resets attempts.
{
    const q = m.createBgJobQueue();
    let callsA = 0;
    const keyA = 'photo|alpine|2';
    const fnA = function () { callsA++; return false; };

    for (let attempt = 1; attempt <= 3; attempt++) {
        assert.strictEqual(q.requestActiveBg(keyA, fnA), true, 'keyA attempt ' + attempt + ' queued');
        assert.strictEqual(q.isActiveFailed(keyA), false, 'keyA failed cleared before attempt ' + attempt);
        assert.deepStrictEqual(q.step(), { kind: 'activeBg', key: keyA, ok: false }, 'keyA attempt ' + attempt + ' failed');
        assert.strictEqual(q.isActiveFailed(keyA), true, 'keyA marked failed after attempt ' + attempt);
    }
    assert.strictEqual(callsA, 3);
    // 4th attempt must be blocked.
    assert.strictEqual(q.requestActiveBg(keyA, fnA), false, 'keyA stops after 3 failures');
    assert.strictEqual(q.isActiveFailed(keyA), true, 'keyA remains failed after cap');
    assert.strictEqual(q.step(), null, 'no job left to run');
    assert.strictEqual(callsA, 3);

    // Requesting a different key resets attempts.
    const keyB = 'photo|road|2';
    assert.strictEqual(q.requestActiveBg(keyB, function () { return true; }), true, 'keyB allowed');
    assert.deepStrictEqual(q.step(), { kind: 'activeBg', key: keyB, ok: true }, 'keyB succeeds');
    assert.strictEqual(q.hasActiveBgUploaded(keyB), true);
    // Switching back to keyA gets fresh attempts.
    assert.strictEqual(q.requestActiveBg(keyA, function () { return true; }), true, 'keyA retried after keyB success');
    assert.deepStrictEqual(q.step(), { kind: 'activeBg', key: keyA, ok: true }, 'keyA succeeds after reset');
    assert.strictEqual(q.hasActiveBgUploaded(keyA), true);
}

// 3c. Requesting a different key (even before it succeeds) resets attempts.
{
    const q = m.createBgJobQueue();
    const keyA = 'photo|neonm|2';
    const keyB = 'photo|interior|2';
    for (let i = 0; i < 3; i++) {
        assert.strictEqual(q.requestActiveBg(keyA, function () { return false; }), true);
        assert.deepStrictEqual(q.step(), { kind: 'activeBg', key: keyA, ok: false });
    }
    assert.strictEqual(q.requestActiveBg(keyA, function () { return true; }), false);
    assert.strictEqual(q.requestActiveBg(keyB, function () { return false; }), true);
    assert.deepStrictEqual(q.step(), { kind: 'activeBg', key: keyB, ok: false });
    assert.strictEqual(q.requestActiveBg(keyA, function () { return true; }), true, 'keyA reset by different key request');
    assert.deepStrictEqual(q.step(), { kind: 'activeBg', key: keyA, ok: true });
}

// === 4. TILE FALLBACK IN uploadActivePhotoBg ===
{
    const fbUploads = [];
    const fbLogs = [];
    const fbRecord = {
        setImage: function (slot, w, h, data) {
            fbUploads.push({ slot: slot, w: w, h: h, data: data });
        }
    };
    const meta = bg.bgModeMeta('alpine');
    const tileDec = m.decodeEmbeddedJpeg(bgImages.tile_alpine, 330, 264, bgJpeg);
    assert.ok(tileDec && tileDec.data);

    const uploadFallback = makeUploadFn(
        fbRecord,
        function (filename) {
            if (filename.indexOf('bg_') === 0) return null; // simulate bg decode failure
            if (filename === 'tile_alpine.png') return tileDec;
            return null;
        },
        function (msg) { fbLogs.push(msg); }
    );
    const ok = uploadFallback(meta, 2);
    assert.strictEqual(ok, true, 'tile fallback returns true');
    assert.strictEqual(fbUploads.length, 1, 'fallback uploads once');
    assert.strictEqual(fbUploads[0].slot, bg.BG_SLOT, 'fallback targets BG_SLOT');
    assert.strictEqual(fbUploads[0].w, 330, 'fallback width 330');
    assert.strictEqual(fbUploads[0].h, 264, 'fallback height 264');
    assert.strictEqual(fbUploads[0].data, tileDec.data, 'fallback uploads tile buffer as-is');
    assert.ok(fbLogs.some(function (l) { return l.indexOf('bmw messages bg photo fallback tile alpine 330x264') === 0; }), 'distinct fallback log');

    // Both bg and tile decode fail -> returns false and logs distinct failure.
    const failLogs = [];
    const failUploads = [];
    const uploadBothFail = makeUploadFn(
        { setImage: function () { failUploads.push(1); } },
        function () { return null; },
        function (msg) { failLogs.push(msg); }
    );
    assert.strictEqual(uploadBothFail(meta, 2), false, 'returns false when both fail');
    assert.strictEqual(failUploads.length, 0);
    assert.ok(failLogs.some(function (l) { return l.indexOf('bmw messages bg photo fallback tile failed alpine') === 0; }), 'distinct fallback failure log');
}

console.log('bg-select-8346 tests pass');
