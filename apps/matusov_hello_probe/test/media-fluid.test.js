// BMW Messages 8.25 media + fluidity pure-helper tests. Run: node test/media-fluid.test.js
'use strict';
const assert = require('assert');
const m = require('../main.js');
// speed parser: the real SOME/IP field that used to be missed
assert.strictEqual(m.extractSpeed(0), 0);
assert.strictEqual(m.extractSpeed({ speedVehicleCentreOfGravity: 0 }), 0);
assert.strictEqual(m.extractSpeed({ speedVehicleCentreOfGravity: 12.5 }), 12.5);
assert.strictEqual(m.extractSpeed({ value: 3 }), 3);
assert.strictEqual(m.extractSpeed({ speed: 4 }), 4);
assert.strictEqual(m.extractSpeed(null), null);
assert.strictEqual(m.extractSpeed({}), null);
assert.strictEqual(m.extractSpeed('0'), null);
// parked gate
assert.strictEqual(m.parkedOk(0, 1000, 2000), true);
assert.strictEqual(m.parkedOk(0, 1000, 9000), false);
assert.strictEqual(m.parkedOk(null, 1000, 2000), false);
assert.strictEqual(m.parkedOk(5, 1000, 2000), false);
// video poster id + prefetch includes videos
assert.strictEqual(m.mediaThumbId({ video_id: 42 }), 42);
assert.strictEqual(m.mediaThumbId({ photo_id: 7, video_id: 42 }), 7);
assert.strictEqual(m.mediaThumbId({}), null);
const convs = [{ id: 'a', messages: [{ video_id: 42 }, { photo_id: 7 }, { what: 'hi' }] }];
assert.deepStrictEqual(m.photoPrefetchIds(convs, 'a', 6).sort(), [42, 7].sort());
// easing / animation progress
assert.strictEqual(m.easeOutCubic(0), 0);
assert.strictEqual(m.easeOutCubic(1), 1);
assert.ok(m.easeOutCubic(0.5) > 0.8);
assert.strictEqual(m.animProgress(0, 200, 9999), 1);
assert.ok(m.animProgress(1000, 200, 1100) > 0.8);
// inertia decays and stops
assert.ok(m.inertiaStep(1000, 33) < 1000 && m.inertiaStep(1000, 33) > 800);
assert.strictEqual(m.inertiaStep(10, 33), 0);
// video wall clock + duration clamp
assert.strictEqual(m.videoTimeAt(2, 1000, 3500, null), 4.5);
assert.strictEqual(m.videoTimeAt(2, 1000, 99999, 10), 10);
assert.strictEqual(m.fmtDur(65), '1:05');
assert.strictEqual(m.fmtDur(0), '0:00');
console.log('media-fluid tests pass');
