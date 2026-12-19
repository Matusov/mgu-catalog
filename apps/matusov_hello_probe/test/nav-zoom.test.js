// BMW Messages 8.26 nav + zoom pure-helper tests. Run: node test/nav-zoom.test.js
'use strict';
const assert = require('assert');
const m = require('../main.js');
// pinch scale: spread doubles, pinch halves, clamped 1..4
assert.strictEqual(m.pinchZoom(1, 100, 200), 2);
assert.strictEqual(m.pinchZoom(2, 200, 100), 1);
assert.strictEqual(m.pinchZoom(3, 100, 400), 4);
assert.strictEqual(m.pinchZoom(1, 0, 200), 1);
assert.strictEqual(m.clampZoom(0.5), 1);
assert.strictEqual(m.clampZoom(9), 4);
// focal point stays fixed
assert.deepStrictEqual(m.zoomPanAt({ x: 0, y: 0 }, { x: 100, y: 50 }, 1, 2), { x: -100, y: -50 });
assert.deepStrictEqual(m.zoomPanAt({ x: -100, y: -50 }, { x: 100, y: 50 }, 2, 1), { x: 0, y: 0 });
// pan clamp
assert.deepStrictEqual(m.clampPan({ x: 999, y: -999 }, 1000, 800, 600, 400), { x: 200, y: -200 });
assert.deepStrictEqual(m.clampPan({ x: 50, y: 50 }, 500, 300, 600, 400), { x: 0, y: 0 });
// nav back order
assert.strictEqual(m.navBackAction({ viewer: {}, settings: true }), 'closeViewer');
assert.strictEqual(m.navBackAction({ viewer: null, settings: true }), 'closeSettings');
assert.strictEqual(m.navBackAction({ viewer: null, settings: false }), 'exit');
console.log('nav-zoom tests pass');
