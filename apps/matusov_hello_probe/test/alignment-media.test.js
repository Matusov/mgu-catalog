// BMW Messages 8.28 alignment + media-speed pure-helper tests.
// Run: node test/alignment-media.test.js
'use strict';
const assert = require('assert');
const m = require('../main.js');

// Hi-res preload: selected thread only, newest first, deduped, bounded.
const convs = [
    { id: 'a', messages: [{ photo_id: 1 }, { what: 'hi' }, { video_id: 2 }, { photo_id: 3 }, { photo_id: 3 }] },
    { id: 'b', messages: [{ photo_id: 9 }] }
];
assert.deepStrictEqual(m.mediaPreloadIds(convs, 'a', 3), [3, 2, 1]);
assert.deepStrictEqual(m.mediaPreloadIds(convs, 'a', 2), [3, 2]);
assert.deepStrictEqual(m.mediaPreloadIds(convs, 'missing', 3), []);
assert.deepStrictEqual(m.mediaPreloadIds([], 'a', 3), []);

// Binary media body (relay v17 ?bin=1): raw RGBA + headers.
const rgba = Buffer.alloc(2 * 2 * 4, 7);
const bin = m.parseMediaBody(rgba, {
    'x-media-w': '2', 'x-media-h': '2',
    'x-media-kind': 'photo', 'x-media-duration': '0'
});
assert.strictEqual(bin.w, 2);
assert.strictEqual(bin.h, 2);
assert.strictEqual(bin.binary, true);
assert.strictEqual(bin.rgba.length, 16);
assert.strictEqual(bin.duration, null);

// JSON fallback (older relay ignores bin): base64 RGBA.
const json = Buffer.from(JSON.stringify({
    w: 2, h: 2, img: rgba.toString('base64'), kind: 'video', duration: 4.5
}), 'utf8');
const parsed = m.parseMediaBody(json, {});
assert.strictEqual(parsed.binary, false);
assert.strictEqual(parsed.kind, 'video');
assert.strictEqual(parsed.duration, 4.5);
assert.strictEqual(parsed.rgba.length, 16);

// Bad bodies rejected, never a half image.
assert.strictEqual(m.parseMediaBody(Buffer.alloc(0), {}), null);
assert.strictEqual(m.parseMediaBody(Buffer.alloc(10), { 'x-media-w': '2', 'x-media-h': '2' }), null);
assert.strictEqual(m.parseMediaBody(Buffer.from('{"w":2}'), {}), null);
assert.strictEqual(m.parseMediaBody(null, {}), null);

console.log('alignment-media tests pass');
