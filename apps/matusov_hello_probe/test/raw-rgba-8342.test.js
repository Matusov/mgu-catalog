// BMW Messages 8.34.2 tests: raw gzip RGBA wallpaper/tile decoding from fixtures,
// dimension/length validation, error handling, and 8.34.2 version bump.
// Run: node test/raw-rgba-8342.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const m = require('../main.js');

const imgDir = path.resolve(__dirname, '../images');

function countNonzero(arr) {
    let n = 0;
    for (let i = 0; i < arr.length; i++) {
        if (arr[i] !== 0) n++;
    }
    return n;
}

// === 1. BUNDLED RAW DIMS ===
assert.deepStrictEqual(m.bundledRawDims('bg_alpine'), { w: 1280, h: 480 });
assert.deepStrictEqual(m.bundledRawDims('tile_alpine'), { w: 330, h: 264 });
assert.strictEqual(m.bundledRawDims('other_file'), null);
assert.strictEqual(m.bundledRawDims(null), null);

// === 2. DECODE REAL BG FIXTURE ===
{
    const text = fs.readFileSync(path.join(imgDir, 'bg_alpine.rgba.gz.b64'), 'utf8');
    const dec = m.decodeRawRgbaGzB64(text, 480, 180);
    assert.ok(dec, 'bg_alpine.rgba.gz.b64 should decode');
    assert.strictEqual(dec.w, 480);
    assert.strictEqual(dec.h, 180);
    assert.ok(dec.data instanceof Uint8Array, 'bg data must be Uint8Array');
    assert.strictEqual(dec.data.length, 480 * 180 * 4);
    assert.ok(countNonzero(dec.data) > 0, 'bg pixels must be nonzero');
}

// === 3. DECODE REAL TILE FIXTURE ===
{
    const text = fs.readFileSync(path.join(imgDir, 'tile_alpine.rgba.gz.b64'), 'utf8');
    const dec = m.decodeRawRgbaGzB64(text, 156, 138);
    assert.ok(dec, 'tile_alpine.rgba.gz.b64 should decode');
    assert.strictEqual(dec.w, 156);
    assert.strictEqual(dec.h, 138);
    assert.ok(dec.data instanceof Uint8Array, 'tile data must be Uint8Array');
    assert.strictEqual(dec.data.length, 156 * 138 * 4);
    assert.ok(countNonzero(dec.data) > 0, 'tile pixels must be nonzero');
}

// === 4. VALIDATION / ERROR CASES ===
{
    const tileText = fs.readFileSync(path.join(imgDir, 'tile_alpine.rgba.gz.b64'), 'utf8');
    assert.strictEqual(m.decodeRawRgbaGzB64('', 156, 138), null);
    assert.strictEqual(m.decodeRawRgbaGzB64(null, 156, 138), null);
    assert.strictEqual(m.decodeRawRgbaGzB64(tileText, 0, 138), null);
    assert.strictEqual(m.decodeRawRgbaGzB64(tileText, 156, -1), null);
    assert.strictEqual(m.decodeRawRgbaGzB64(tileText, 480, 180), null, 'wrong dims rejected');
    assert.strictEqual(m.decodeRawRgbaGzB64('not-valid-gzip', 156, 138), null, 'corrupt gzip rejected');
    assert.strictEqual(m.decodeRawRgbaGzB64(tileText, 156, 138, null), null, 'missing zlib rejected');
}

// === 5. VERSION & DECODE PATH GUARDS ===
{
    const appJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../app.json'), 'utf8'));
    assert.strictEqual(appJson.version, '8.34.5');
    const mainSrc = fs.readFileSync(path.resolve(__dirname, '../main.js'), 'utf8');
    assert.ok(mainSrc.includes("log.info('bmw messages 8.34.5 starting (gz=' + hasGzip() + ')');"));
    assert.ok(mainSrc.includes("const statusVer = ['Version', 'BMW Messages 8.34.5'];"));
    assert.ok(mainSrc.includes("base + '.rgba.gz.b64'"), 'decodeBundledPng checks .rgba.gz.b64 first');
    assert.ok(mainSrc.includes('decodeRawRgbaGzB64(text, dims.w, dims.h)'), 'decodeBundledPng delegates to decodeRawRgbaGzB64');
    assert.ok(mainSrc.includes("bmw messages bg raw missing "), 'logs missing raw file');
    assert.ok(mainSrc.includes("bmw messages bg raw invalid "), 'logs invalid raw file');
    assert.ok(mainSrc.includes("bmw messages bg raw failed "), 'logs raw decode error');
}

console.log('raw-rgba-8342 tests pass');
