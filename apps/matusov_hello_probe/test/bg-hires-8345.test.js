// BMW Messages 8.34.5 tests: high-res embedded JPEG backgrounds/tiles decoded
// via vendored bg-jpeg.js without images/, aspect/variance checks, blur default 30,
// darkness default 59, one-time 62->30 and 78->59 migration, max blur radius 8 +
// timing benchmark, and packaged root-only simulation.
// Run: node test/bg-hires-8345.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const appDir = path.resolve(__dirname, '..');
const EXPECTED_KEYS = [
    'bg_alpine',
    'bg_bamboo',
    'bg_interior',
    'bg_neonm',
    'bg_redforest',
    'bg_road',
    'tile_alpine',
    'tile_bamboo',
    'tile_interior',
    'tile_neonm',
    'tile_redforest',
    'tile_road'
];

function countNonzero(arr) {
    let n = 0;
    for (let i = 0; i < arr.length; i++) {
        if (arr[i] !== 0) n++;
    }
    return n;
}

function centerVariance(rgba, w, h, boxSize) {
    const half = Math.floor(boxSize / 2);
    const cx = Math.floor(w / 2);
    const cy = Math.floor(h / 2);
    let sum = 0;
    let sumSq = 0;
    let count = 0;
    for (let y = cy - half; y < cy + half; y++) {
        for (let x = cx - half; x < cx + half; x++) {
            const idx = (y * w + x) * 4;
            const lum = 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
            sum += lum;
            sumSq += lum * lum;
            count++;
        }
    }
    const mean = sum / count;
    return sumSq / count - mean * mean;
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

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bmw-msg-8345-'));
try {
    // === 1. SIMULATE PACKAGED ROOT-ONLY COPY (NO images/) ===
    const entries = fs.readdirSync(appDir);
    for (let i = 0; i < entries.length; i++) {
        const name = entries[i];
        const src = path.join(appDir, name);
        if (!fs.statSync(src).isFile()) continue;
        if (name.endsWith('.js') || name === 'app.json') {
            fs.copyFileSync(src, path.join(tmpDir, name));
        }
    }
    assert.strictEqual(fs.existsSync(path.join(tmpDir, 'images')), false, 'temp pkg must have no images/');
    assert.strictEqual(fs.existsSync(path.join(tmpDir, 'bg-images.js')), true, 'temp pkg must include bg-images.js');
    assert.strictEqual(fs.existsSync(path.join(tmpDir, 'bg-jpeg.js')), true, 'temp pkg must include bg-jpeg.js');

    const tmpAppJson = JSON.parse(fs.readFileSync(path.join(tmpDir, 'app.json'), 'utf8'));
    const tmpMainSrc = fs.readFileSync(path.join(tmpDir, 'main.js'), 'utf8');
    const tmpBgImages = require(path.join(tmpDir, 'bg-images.js'));
    const tmpBgJpeg = require(path.join(tmpDir, 'bg-jpeg.js'));
    const tmpMain = require(path.join(tmpDir, 'main.js'));
    const tmpBg = tmpMain.bgTheme;

    // === 2. VERSION 8.34.5 & DIMS ===
    assert.strictEqual(tmpAppJson.version, '8.34.5');
    assert.ok(tmpMainSrc.includes("log.info('bmw messages 8.34.5 starting (gz=' + hasGzip() + ')');"));
    assert.ok(tmpMainSrc.includes("const statusVer = ['Version', 'BMW Messages 8.34.5'];"));
    assert.strictEqual(tmpMain.BG_RAW_W, 1280);
    assert.strictEqual(tmpMain.BG_RAW_H, 480);
    assert.strictEqual(tmpBg.BG_TILE_W, 330);
    assert.strictEqual(tmpBg.BG_TILE_H, 264);
    assert.strictEqual(typeof tmpBgJpeg, 'function', 'bg-jpeg exports decode function');
    assert.strictEqual(typeof tmpMain.decodeEmbeddedJpeg, 'function', 'main exports decodeEmbeddedJpeg');

    // === 3. MAIN REQUIRES bg-jpeg SAFELY + ORDER/LOGS ===
    assert.ok(
        /try\s*\{\s*bgJpeg\s*=\s*require\('\.\/bg-jpeg'\);\s*\}\s*catch\s*\([^)]*\)\s*\{\s*bgJpeg\s*=\s*null;\s*\}/.test(tmpMainSrc),
        'main.js must safely require ./bg-jpeg with null fallback'
    );
    const decodeBody = sliceFunctionBody(tmpMainSrc, 'function decodeBundledPng(filename)');
    const jpegIdx = decodeBody.indexOf('decodeEmbeddedJpeg(embedded, dims.w, dims.h)');
    const fileLookupIdx = decodeBody.indexOf("const rawName = base + '.rgba.gz.b64'");
    assert.ok(jpegIdx >= 0, 'decodeBundledPng calls decodeEmbeddedJpeg');
    assert.ok(fileLookupIdx > jpegIdx, 'raw-rgba file fallback runs after embedded JPEG');
    assert.ok(decodeBody.includes('bmw messages bg embedded jpeg ok '), 'distinct ok log');
    assert.ok(decodeBody.includes('bmw messages bg embedded jpeg skipped '), 'distinct skipped log');
    assert.ok(decodeBody.includes('bmw messages bg embedded jpeg invalid '), 'distinct invalid log');
    assert.ok(decodeBody.includes('bmw messages bg embedded jpeg failed '), 'distinct failed log');
    assert.ok(decodeBody.includes('bmw messages bg raw missing '), 'keeps distinct raw missing log');

    // === 4. DECODE ALL 12 EMBEDDED JPEGS VIA bg-jpeg & main.decodeEmbeddedJpeg ===
    const actualKeys = Object.keys(tmpBgImages).sort();
    assert.deepStrictEqual(actualKeys, EXPECTED_KEYS.slice().sort(), 'bg-images.js must export all 12 assets');

    let sampleBg = null;
    for (let i = 0; i < EXPECTED_KEYS.length; i++) {
        const key = EXPECTED_KEYS[i];
        const b64 = tmpBgImages[key];
        assert.strictEqual(typeof b64, 'string', key + ' must be string');
        assert.ok(b64.length > 0, key + ' must be non-empty');

        const isBg = key.indexOf('bg_') === 0;
        const expW = isBg ? 1280 : 330;
        const expH = isBg ? 480 : 264;
        const dims = tmpMain.bundledRawDims(key);
        assert.deepStrictEqual(dims, { w: expW, h: expH }, key + ' bundledRawDims');

        // Direct bg-jpeg decode check
        const rawBuf = Buffer.from(b64, 'base64');
        const direct = tmpBgJpeg(rawBuf, { useTArray: true });
        assert.ok(direct && direct.data, key + ' direct bg-jpeg decode');
        assert.strictEqual(direct.width, expW, key + ' direct width');
        assert.strictEqual(direct.height, expH, key + ' direct height');
        assert.strictEqual(direct.data.length, expW * expH * 4, key + ' direct byte length');

        // Helper decode check
        const dec = tmpMain.decodeEmbeddedJpeg(b64, expW, expH);
        assert.ok(dec, key + ' decodeEmbeddedJpeg result');
        assert.strictEqual(dec.w, expW, key + ' helper width');
        assert.strictEqual(dec.h, expH, key + ' helper height');
        assert.ok(dec.data instanceof Uint8Array, key + ' data is Uint8Array');
        assert.strictEqual(dec.data.length, expW * expH * 4, key + ' helper byte length');
        assert.ok(countNonzero(dec.data) > 0, key + ' pixels nonzero');

        // Exact aspect ratio match
        if (isBg) {
            assert.strictEqual(dec.w / dec.h, 1600 / 600, key + ' exact 1600x600 aspect');
        } else {
            assert.strictEqual(dec.w / dec.h, 165 / 132, key + ' exact 165x132 aspect');
        }

        // Center pixel variance proves image isn't blank/solid
        const variance = centerVariance(dec.data, dec.w, dec.h, isBg ? 64 : 32);
        assert.ok(variance > 5, key + ' center variance too low: ' + variance.toFixed(2));

        if (key === 'bg_bamboo') sampleBg = dec;
    }

    // Wrong dims rejected cleanly
    assert.strictEqual(tmpMain.decodeEmbeddedJpeg(tmpBgImages.tile_alpine, 1280, 480), null);
    assert.strictEqual(tmpMain.decodeEmbeddedJpeg('not-jpeg', 330, 264), null);
    assert.strictEqual(tmpMain.decodeEmbeddedJpeg(tmpBgImages.tile_alpine, 330, 264, null), null);

    // Exercise decodeBundledPng without images/
    const logs = [];
    const mockDecode = new Function(
        'bgImages', 'bgJpeg', 'bundledRawDims', 'decodeEmbeddedJpeg', 'hasGzip', 'decodeRawRgbaGzB64', 'findBgAsset', 'fs', 'pngMod', 'log',
        'return function decodeBundledPng(filename) ' + decodeBody
    )(
        tmpBgImages,
        tmpBgJpeg,
        tmpMain.bundledRawDims,
        tmpMain.decodeEmbeddedJpeg,
        tmpMain.hasGzip,
        tmpMain.decodeRawRgbaGzB64,
        function () { throw new Error('images/ fallback must not be called for embedded JPEG'); },
        { existsSync: function () { return false; }, readFileSync: function () { throw new Error('fs read must not happen'); } },
        null,
        { info: function (msg) { logs.push(msg); } }
    );
    const loaded = mockDecode('bg_alpine.png');
    assert.ok(loaded && loaded.w === 1280 && loaded.h === 480);
    assert.ok(logs.some(function (l) { return l.indexOf('bmw messages bg embedded jpeg ok bg_alpine ') === 0; }));

    // === 5. BLUR DEFAULT 30, DARKNESS DEFAULT 59, MAX RADIUS 8, ONE-TIME MIGRATION 62->30 / 78->59 ===
    assert.strictEqual(tmpBg.BG_DEFAULTS.blur, 30);
    assert.strictEqual(tmpBg.BG_DEFAULTS.darkness, 59);
    assert.strictEqual(tmpBg.BG_BLUR_MAX_RADIUS, 8);
    assert.strictEqual(tmpBg.blurRadiusForPercent(0), 0);
    for (let pct = 1; pct <= 12; pct++) {
        assert.strictEqual(tmpBg.blurRadiusForPercent(pct), 1, pct + '% -> radius 1');
    }
    assert.strictEqual(tmpBg.blurRadiusForPercent(13), 1);
    assert.strictEqual(tmpBg.blurRadiusForPercent(30), 2);
    assert.strictEqual(tmpBg.blurRadiusForPercent(50), 4);
    assert.strictEqual(tmpBg.blurRadiusForPercent(100), 8);

    // Old saved blur 62 and darkness 78 with no flag -> migrate once to 30 / 59 and persist flag
    {
        const mem = new Map([['bgMode', 'bamboo'], ['bgBlur', '62'], ['bgDarkness', '78']]);
        const store = { get: (k) => mem.get(k), set: (k, v) => mem.set(k, v) };
        const migrated = tmpBg.loadBgSettings(store);
        assert.strictEqual(migrated.blur, 30, 'old default 62 migrates to 30');
        assert.strictEqual(migrated.darkness, 59, 'old default 78 migrates to 59');
        assert.strictEqual(migrated.mode, 'bamboo');
        assert.strictEqual(mem.get('bgBlur'), '30');
        assert.strictEqual(mem.get('bgDarkness'), '59');
        assert.strictEqual(mem.get('bgBlurMigrated8345'), '1');

        // User intentionally sets blur back to 62 and darkness back to 78 afterwards -> stays 62 / 78
        tmpBg.saveBgSettings(store, { mode: 'bamboo', color: '#9b7b2f', darkness: 78, blur: 62 });
        assert.strictEqual(mem.get('bgBlur'), '62');
        assert.strictEqual(mem.get('bgDarkness'), '78');
        assert.strictEqual(mem.get('bgBlurMigrated8345'), '1');
        const reloaded = tmpBg.loadBgSettings(store);
        assert.strictEqual(reloaded.blur, 62, 'migrated flag prevents blur re-migration');
        assert.strictEqual(reloaded.darkness, 78, 'migrated flag prevents darkness re-migration');
    }

    // Old saved custom blur (13) and custom darkness (45) with no flag -> preserved, flag persisted
    {
        const mem = new Map([['bgBlur', '13'], ['bgDarkness', '45']]);
        const store = { get: (k) => mem.get(k), set: (k, v) => mem.set(k, v) };
        const loadedCustom = tmpBg.loadBgSettings(store);
        assert.strictEqual(loadedCustom.blur, 13);
        assert.strictEqual(loadedCustom.darkness, 45);
        assert.strictEqual(mem.get('bgBlur'), '13');
        assert.strictEqual(mem.get('bgDarkness'), '45');
        assert.strictEqual(mem.get('bgBlurMigrated8345'), '1');
    }

    // Fresh store -> defaults to blur 30 / darkness 59, sets flag
    {
        const mem = new Map();
        const store = { get: (k) => mem.get(k), set: (k, v) => mem.set(k, v) };
        assert.deepStrictEqual(tmpBg.loadBgSettings(store), tmpBg.BG_DEFAULTS);
        assert.strictEqual(mem.get('bgBlurMigrated8345'), '1');
    }

    // Color tile and wheel generation sanity at new tile dims
    const cTile = tmpBg.generateColorTileRgba(tmpBg.BG_TILE_W, tmpBg.BG_TILE_H, 28);
    assert.strictEqual(cTile.length, 330 * 264 * 4);
    assert.strictEqual(tmpBg.BG_WHEEL_SIZE, 164);

    // === 6. BLUR TIMING AT 1280x480 RADIUS 2 (30%) AND 8 (100%) ===
    const len = sampleBg.w * sampleBg.h * 4;
    const outBuf = new Uint8Array(len);
    const tmpBuf = new Uint8Array(len);
    // Warm up JIT once
    tmpBg.boxBlurRgba(sampleBg.data, sampleBg.w, sampleBg.h, 2, outBuf, tmpBuf);
    const t0 = process.hrtime.bigint();
    tmpBg.boxBlurRgba(sampleBg.data, sampleBg.w, sampleBg.h, 2, outBuf, tmpBuf);
    const ms2 = Number(process.hrtime.bigint() - t0) / 1e6;
    const t1 = process.hrtime.bigint();
    tmpBg.boxBlurRgba(sampleBg.data, sampleBg.w, sampleBg.h, 8, outBuf, tmpBuf);
    const ms8 = Number(process.hrtime.bigint() - t1) / 1e6;
    console.log('blur timing 1280x480: r=2 (30%) ' + ms2.toFixed(1) + 'ms, r=8 (100%) ' + ms8.toFixed(1) + 'ms');
    assert.ok(ms2 < 500, 'r=2 blur reasonable: ' + ms2.toFixed(1) + 'ms');
    assert.ok(ms8 < 500, 'r=8 blur reasonable: ' + ms8.toFixed(1) + 'ms');
} finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log('bg-hires-8345 tests pass');
