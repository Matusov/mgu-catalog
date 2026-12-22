// BMW Messages 8.30 photo speed fix pure-helper tests.
// Run: node test/photo-speed-830.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const m = require('../main.js');

// --- gz gating helper ---
assert.strictEqual(m.hasGzip(), true, 'zlib should be available in node test runner');
assert.strictEqual(m.gzParam(), '&gz=1');
assert.strictEqual(m.hasGzip(zlib), true);
assert.strictEqual(m.gzParam(zlib), '&gz=1');
assert.strictEqual(m.hasGzip(null), false);
assert.strictEqual(m.gzParam(null), '');
assert.strictEqual(m.hasGzip({}), false);
assert.strictEqual(m.gzParam({}), '');

// --- expandRgbToRgba ---
const rgb2x2 = Buffer.from([
    10, 20, 30,
    40, 50, 60,
    70, 80, 90,
    255, 0, 128
]);
const expanded = m.expandRgbToRgba(rgb2x2, 4);
assert.deepStrictEqual(Array.from(expanded), [
    10, 20, 30, 255,
    40, 50, 60, 255,
    70, 80, 90, 255,
    255, 0, 128, 255
]);
assert.strictEqual(m.expandRgbToRgba(rgb2x2, 3), null);
assert.strictEqual(m.expandRgbToRgba(null, 1), null);

// --- parseMediaBody rgb-gz roundtrip ---
const rgbGz = zlib.gzipSync(rgb2x2);
const parsedRgbGz = m.parseMediaBody(rgbGz, {
    'x-media-w': '2',
    'x-media-h': '2',
    'x-media-kind': 'photo',
    'x-media-enc': 'rgb-gz',
    'x-media-duration': '0'
});
assert.strictEqual(parsedRgbGz.w, 2);
assert.strictEqual(parsedRgbGz.h, 2);
assert.strictEqual(parsedRgbGz.binary, true);
assert.strictEqual(parsedRgbGz.enc, 'rgb-gz');
assert.strictEqual(parsedRgbGz.kind, 'photo');
assert.strictEqual(parsedRgbGz.duration, null);
assert.deepStrictEqual(parsedRgbGz.rgba, expanded);

// Case-insensitive header value.
const parsedUpper = m.parseMediaBody(rgbGz, {
    'x-media-w': '2', 'x-media-h': '2', 'x-media-enc': 'RGB-GZ'
});
assert.ok(parsedUpper && parsedUpper.enc === 'rgb-gz');

// --- parseMediaBody rgba-gz roundtrip (preserves alpha, e.g. avatars/video posters) ---
const rgba2x2 = Buffer.from([
    123, 1, 2, 0,
    3, 4, 5, 128,
    6, 7, 8, 255,
    9, 10, 11, 64
]);
const rgbaGz = zlib.gzipSync(rgba2x2);
const parsedRgbaGz = m.parseMediaBody(rgbaGz, {
    'x-media-w': '2',
    'x-media-h': '2',
    'x-media-kind': 'video',
    'x-media-enc': 'rgba-gz',
    'x-media-duration': '7.25'
});
assert.strictEqual(parsedRgbaGz.w, 2);
assert.strictEqual(parsedRgbaGz.h, 2);
assert.strictEqual(parsedRgbaGz.binary, true);
assert.strictEqual(parsedRgbaGz.enc, 'rgba-gz');
assert.strictEqual(parsedRgbaGz.kind, 'video');
assert.strictEqual(parsedRgbaGz.duration, 7.25);
assert.deepStrictEqual(parsedRgbaGz.rgba, rgba2x2);

// --- parseMediaBody raw RGBA (including byte[0] === 123 '{' with x-media-enc=rgba) ---
const parsedRaw = m.parseMediaBody(rgba2x2, {
    'x-media-w': '2', 'x-media-h': '2', 'x-media-enc': 'rgba', 'x-media-kind': 'avatar'
});
assert.strictEqual(parsedRaw.binary, true);
assert.strictEqual(parsedRaw.enc, 'rgba');
assert.strictEqual(parsedRaw.kind, 'avatar');
assert.deepStrictEqual(parsedRaw.rgba, rgba2x2);

// Raw RGBA without x-media-enc (relay v17 compatibility).
const rawNoBrace = Buffer.alloc(2 * 2 * 4, 9);
const parsedRawLegacy = m.parseMediaBody(rawNoBrace, {
    'x-media-w': '2', 'x-media-h': '2', 'x-media-kind': 'photo'
});
assert.strictEqual(parsedRawLegacy.binary, true);
assert.strictEqual(parsedRawLegacy.enc, 'rgba');
assert.deepStrictEqual(parsedRawLegacy.rgba, rawNoBrace);

// --- parseMediaBody JSON base64 fallback ---
const jsonBuf = Buffer.from(JSON.stringify({
    w: 2, h: 2, img: rgba2x2.toString('base64'), kind: 'photo', duration: 2.5
}), 'utf8');
const parsedJson = m.parseMediaBody(jsonBuf, {});
assert.strictEqual(parsedJson.binary, false);
assert.strictEqual(parsedJson.w, 2);
assert.strictEqual(parsedJson.h, 2);
assert.strictEqual(parsedJson.kind, 'photo');
assert.strictEqual(parsedJson.duration, 2.5);
assert.deepStrictEqual(parsedJson.rgba, rgba2x2);

// --- parseMediaBody exact validation / rejection ---
assert.strictEqual(m.parseMediaBody(Buffer.from('not gzip'), { 'x-media-w': '2', 'x-media-h': '2', 'x-media-enc': 'rgb-gz' }), null);
assert.strictEqual(m.parseMediaBody(Buffer.from('not gzip'), { 'x-media-w': '2', 'x-media-h': '2', 'x-media-enc': 'rgba-gz' }), null);
// Wrong decompressed length (rgb-gz with rgba bytes, rgba-gz with rgb bytes).
assert.strictEqual(m.parseMediaBody(rgbaGz, { 'x-media-w': '2', 'x-media-h': '2', 'x-media-enc': 'rgb-gz' }), null);
assert.strictEqual(m.parseMediaBody(rgbGz, { 'x-media-w': '2', 'x-media-h': '2', 'x-media-enc': 'rgba-gz' }), null);
// Wrong dimensions / unsupported enc.
assert.strictEqual(m.parseMediaBody(rgbGz, { 'x-media-w': '3', 'x-media-h': '2', 'x-media-enc': 'rgb-gz' }), null);
assert.strictEqual(m.parseMediaBody(rgbGz, { 'x-media-w': '0', 'x-media-h': '2', 'x-media-enc': 'rgb-gz' }), null);
assert.strictEqual(m.parseMediaBody(rgbGz, { 'x-media-w': '2.5', 'x-media-h': '2', 'x-media-enc': 'rgb-gz' }), null);
assert.strictEqual(m.parseMediaBody(rgbGz, { 'x-media-w': '2', 'x-media-h': '2', 'x-media-enc': 'brotli' }), null);
assert.strictEqual(m.parseMediaBody(Buffer.from(JSON.stringify({ w: -2, h: 2, img: rgba2x2.toString('base64') })), {}), null);
assert.strictEqual(m.parseMediaBody(Buffer.from(JSON.stringify({ w: 2, h: 2, img: rgb2x2.toString('base64') })), {}), null);

// --- photoPrefetchIds newest-first, selected first, then top convs, dedupe, limit ---
const convs = [
    { id: 'c1', messages: [{ photo_id: 10 }, { photo_id: 11 }, { video_id: 12 }] },
    { id: 'c2', messages: [{ photo_id: 20 }, { photo_id: 11 }, { photo_id: 21 }] },
    { id: 'c3', messages: [{ photo_id: 1 }, { what: 'txt' }, { photo_id: 2 }, { video_id: 3 }, { photo_id: 3 }, { photo_id: 4 }] }
];
// Selected c3 newest-first: [4, 3, 2, 1]; then c1 newest-first: [12, 11, 10]; then c2 newest-first: [21, 20].
assert.deepStrictEqual(m.photoPrefetchIds(convs, 'c3'), [4, 3, 2, 1, 12, 11]);
assert.deepStrictEqual(m.photoPrefetchIds(convs, 'c3', 10), [4, 3, 2, 1, 12, 11, 10, 21, 20]);
assert.deepStrictEqual(m.photoPrefetchIds(convs, 'c3', 2), [4, 3]);
assert.deepStrictEqual(m.photoPrefetchIds(convs, 'c3', 0), []);
assert.deepStrictEqual(m.photoPrefetchIds(convs, 'c1', 6), [12, 11, 10, 21, 20]);
assert.deepStrictEqual(m.photoPrefetchIds(convs, 'missing', 4), [12, 11, 10, 21]);
assert.deepStrictEqual(m.photoPrefetchIds([], 'c1', 6), []);

// --- mediaPreloadIds default limit 2 & delay ---
assert.strictEqual(m.MEDIA_PRELOAD_LIMIT, 2);
assert.strictEqual(m.MEDIA_PRELOAD_DELAY_MS, 2500);
assert.deepStrictEqual(m.mediaPreloadIds(convs, 'c3'), [4, 3]);
assert.deepStrictEqual(m.mediaPreloadIds(convs, 'c3', 3), [4, 3, 2]);
assert.deepStrictEqual(m.mediaPreloadIds(convs, 'c3', 0), []);

// --- thumbFailedRecently ---
const now = 100000;
assert.strictEqual(m.thumbFailedRecently({ none: true, at: now - 5000 }, now), true);
assert.strictEqual(m.thumbFailedRecently({ none: true, at: now - 20000 }, now), false);
assert.strictEqual(m.thumbFailedRecently({ slot: 9000, w: 256, h: 170, at: now }, now), false);
assert.strictEqual(m.thumbFailedRecently(null, now), false);

// --- shouldUpgradeViewer ---
const baseV = { kind: 'photo', closingAt: 0, upgrading: false, slot: 9210, hiRes: true, loading: false, zoom: 1, loadedMax: 720, upgradeFailedAt: 0 };
assert.strictEqual(m.shouldUpgradeViewer(baseV, now), false);
assert.strictEqual(m.shouldUpgradeViewer(Object.assign({}, baseV, { zoom: 1.5 }), now), false);
assert.strictEqual(m.shouldUpgradeViewer(Object.assign({}, baseV, { zoom: 1.6 }), now), true);
assert.strictEqual(m.shouldUpgradeViewer(Object.assign({}, baseV, { zoom: 2.5, loadedMax: 900, w: 675, h: 900 }), now), false);
assert.strictEqual(m.shouldUpgradeViewer(Object.assign({}, baseV, { zoom: 2.5, kind: 'video' }), now), false);
assert.strictEqual(m.shouldUpgradeViewer(Object.assign({}, baseV, { zoom: 2.5, loading: true }), now), false);
assert.strictEqual(m.shouldUpgradeViewer(Object.assign({}, baseV, { zoom: 2.5, hiRes: false }), now), false);
assert.strictEqual(m.shouldUpgradeViewer(Object.assign({}, baseV, { zoom: 2.5, upgrading: true }), now), false);
assert.strictEqual(m.shouldUpgradeViewer(Object.assign({}, baseV, { zoom: 2.5, closingAt: now }), now), false);
assert.strictEqual(m.shouldUpgradeViewer(Object.assign({}, baseV, { zoom: 2.5, upgradeFailedAt: now - 10000 }), now), false);
assert.strictEqual(m.shouldUpgradeViewer(Object.assign({}, baseV, { zoom: 2.5, upgradeFailedAt: now - 61000 }), now), true);

// --- Slot ring bounds (no collision with avatars 9100+, viewer 9200/9201, media 9210+) ---
assert.strictEqual(m.PHOTO_SLOT_BASE, 9000);
assert.strictEqual(m.PHOTO_RING_SIZE, 24);
assert.ok(m.PHOTO_SLOT_BASE + m.PHOTO_RING_SIZE - 1 === 9023);
assert.ok(m.PHOTO_SLOT_BASE + m.PHOTO_RING_SIZE <= 9100, 'photo ring must not collide with avatar ring');

// --- Metadata and source wiring guards ---
const appJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../app.json'), 'utf8'));
assert.strictEqual(appJson.version, '8.33.0');
assert.ok(appJson.description.includes('24-slot'), 'app.json description should note speed fix');

const mainSrc = fs.readFileSync(path.resolve(__dirname, '../main.js'), 'utf8');
assert.ok(mainSrc.includes("'/photo?id=' + id + '&bin=1&max=256' + gzParam()"));
assert.ok(mainSrc.includes("fetchJsonImageFallback('/photo?id=' + id, token, 10000)"));
assert.ok(mainSrc.includes("'/avatar?id=' + encId + '&bin=1' + gzParam()"));
assert.ok(mainSrc.includes("fetchJsonImageFallback('/avatar?id=' + encId, token, 6000)"));
assert.ok(mainSrc.includes("'/media?id=' + id + '&max=' + reqMax + '&bin=1' + gzParam()"));
assert.ok(mainSrc.includes("'/frame?id=' + v.id + '&t=' + reqT.toFixed(2) + '&max=' + VIDEO_FRAME_MAX + '&bin=1' + gzParam()"));
assert.ok(mainSrc.includes('worker(); worker(); worker();'), 'thumbs prefetch should run 3 workers');
assert.ok(mainSrc.includes("['Version', 'BMW Messages 8.33.0']"));
assert.ok(mainSrc.includes('railX: 0'), 'nav railX=0 preserved');

console.log('photo-speed-830 tests pass');
