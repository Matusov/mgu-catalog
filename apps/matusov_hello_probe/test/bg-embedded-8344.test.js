// BMW Messages 8.34.4 tests: embedded bg-images.js decoding without images/ directory,
// packaged tgz simulation (root .js files + app.json only), and version 8.34.4 guards.
// Run: node test/bg-embedded-8344.test.js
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

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bmw-msg-8344-'));
try {
    // === 1. SIMULATE PACKAGED TGZ: ONLY ROOT .JS FILES + APP.JSON (NO images/) ===
    const entries = fs.readdirSync(appDir);
    let copiedJs = 0;
    for (let i = 0; i < entries.length; i++) {
        const name = entries[i];
        const src = path.join(appDir, name);
        if (!fs.statSync(src).isFile()) continue;
        if (name.endsWith('.js') || name === 'app.json') {
            fs.copyFileSync(src, path.join(tmpDir, name));
            if (name.endsWith('.js')) copiedJs++;
        }
    }
    assert.ok(copiedJs >= 3, 'root .js files should be copied');
    assert.strictEqual(fs.existsSync(path.join(tmpDir, 'images')), false, 'temp pkg must have no images/ directory');
    assert.strictEqual(fs.existsSync(path.join(tmpDir, 'bg-images.js')), true, 'temp pkg must include bg-images.js');

    const tmpAppJson = JSON.parse(fs.readFileSync(path.join(tmpDir, 'app.json'), 'utf8'));
    const tmpMainSrc = fs.readFileSync(path.join(tmpDir, 'main.js'), 'utf8');
    const tmpBgImages = require(path.join(tmpDir, 'bg-images.js'));
    const tmpMain = require(path.join(tmpDir, 'main.js'));

    // === 2. VERSION 8.34.5 ===
    assert.strictEqual(tmpAppJson.version, '8.34.5');
    assert.ok(tmpMainSrc.includes("log.info('bmw messages 8.34.5 starting (gz=' + hasGzip() + ')');"));
    assert.ok(tmpMainSrc.includes("const statusVer = ['Version', 'BMW Messages 8.34.5'];"));

    // === 3. ALL 12 EMBEDDED ASSETS DECODE WITH main.decodeEmbeddedJpeg ===
    const actualKeys = Object.keys(tmpBgImages).sort();
    assert.deepStrictEqual(actualKeys, EXPECTED_KEYS.slice().sort(), 'bg-images.js must export all 12 assets');

    for (let i = 0; i < EXPECTED_KEYS.length; i++) {
        const key = EXPECTED_KEYS[i];
        const b64 = tmpBgImages[key];
        assert.strictEqual(typeof b64, 'string', key + ' must be a base64 string');
        assert.ok(b64.length > 0, key + ' must be non-empty');

        const dims = tmpMain.bundledRawDims(key);
        assert.ok(dims, 'bundledRawDims must recognize ' + key);
        if (key.indexOf('bg_') === 0) {
            assert.deepStrictEqual(dims, { w: 1280, h: 480 }, key + ' dims');
        } else {
            assert.deepStrictEqual(dims, { w: 330, h: 264 }, key + ' dims');
        }

        const dec = tmpMain.decodeEmbeddedJpeg(b64, dims.w, dims.h);
        assert.ok(dec, key + ' should decode from bg-images.js without images/');
        assert.strictEqual(dec.w, dims.w, key + ' decoded width');
        assert.strictEqual(dec.h, dims.h, key + ' decoded height');
        assert.ok(dec.data instanceof Uint8Array, key + ' decoded data must be Uint8Array');
        assert.strictEqual(dec.data.length, dims.w * dims.h * 4, key + ' byte length');
        assert.ok(countNonzero(dec.data) > 0, key + ' decoded pixels must be nonzero');
    }

    // === 4. SOURCE GUARDS: SAFE REQUIRE + EMBEDDED CHECKED BEFORE FILE FALLBACK ===
    assert.ok(
        /try\s*\{\s*bgImages\s*=\s*require\('\.\/bg-images'\)\s*\|\|\s*\{\};\s*\}\s*catch\s*\([^)]*\)\s*\{\s*bgImages\s*=\s*\{\};\s*\}/.test(tmpMainSrc),
        'main.js must safely require ./bg-images with {} fallback'
    );
    const decodeBody = sliceFunctionBody(tmpMainSrc, 'function decodeBundledPng(filename)');
    const embeddedIdx = decodeBody.indexOf('decodeEmbeddedJpeg(embedded, dims.w, dims.h)');
    const fileLookupIdx = decodeBody.indexOf("const rawName = base + '.rgba.gz.b64'");
    const fileReadIdx = decodeBody.indexOf('fs.readFileSync(rawFp');
    assert.ok(embeddedIdx >= 0, 'decodeBundledPng must decode embedded map entry');
    assert.ok(fileLookupIdx >= 0, 'decodeBundledPng must keep raw file fallback');
    assert.ok(fileReadIdx > fileLookupIdx, 'file fallback must still read rawFp');
    assert.ok(embeddedIdx < fileLookupIdx, 'embedded lookup must run before file fallback');
    assert.ok(decodeBody.includes('bmw messages bg embedded jpeg ok '), 'logs embedded decode success');
    assert.ok(decodeBody.includes('bmw messages bg embedded missing '), 'logs missing embedded key');
    assert.ok(decodeBody.includes('bmw messages bg embedded jpeg invalid '), 'logs invalid embedded payload');
    assert.ok(decodeBody.includes('bmw messages bg embedded jpeg failed '), 'logs embedded decode failure');

    // === 5. EXERCISE decodeBundledPng WITHOUT images/ (findBgAsset always null) ===
    const tmpBgJpeg = require(path.join(tmpDir, 'bg-jpeg.js'));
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
        function () { throw new Error('images/ fallback must not be needed for embedded assets'); },
        { existsSync: function () { return false; }, readFileSync: function () { throw new Error('fs read must not happen'); } },
        null,
        { info: function (msg) { logs.push(msg); } }
    );
    const sample = mockDecode('bg_alpine.png');
    assert.ok(sample && sample.w === 1280 && sample.h === 480, 'decodeBundledPng must succeed without images/');
    assert.ok(logs.some(function (l) { return l.indexOf('bmw messages bg embedded jpeg ok bg_alpine ') === 0; }), 'must log embedded success');

    // Confirm Node-8 syntax compatibility in new snippet / main.js guard
    assert.ok(!decodeBody.includes('?.') && !decodeBody.includes('??'), 'decodeBundledPng stays Node-8 compatible');
} finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
}

console.log('bg-embedded-8344 tests pass');
