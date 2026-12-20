'use strict';
/* Comprehensive regression tests for 1.12.1:
   - Every button handler on main bar, diagnostics panel, and ONE-tap Record/Stop watcher
   - All seat transitions (Max Passengers, Max Cargo, fold/unfold/tilt/untilt each seat)
   - Rapid clicks + mid-animation interrupts + hide/show/focus/layout
   - Global crash guard fault injection (record.setImage, FS.area, ctx.canvas, log.info)
   - Live watcher false-positive integration (startup churn, EntryPoint, 0->0 vs real signal) */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const anim = require('../seat-anim');

let passed = 0, failed = 0;
function test(name, fn) {
    try { fn(); passed++; console.log('ok - ' + name); }
    catch (e) { failed++; console.log('FAIL - ' + name + ': ' + e.message); }
}

const appDir = path.resolve(__dirname, '..');
const mainSrc = fs.readFileSync(path.join(appDir, 'main.js'), 'utf8');

function mountApp(opts) {
    opts = opts || {};
    const buttons = {};
    const logs = [];
    const texts = [];
    const timeouts = [];
    const intervals = [];
    const signalHandlers = {};
    let fakeNow = 1000000;
    let tid = 1;
    const realDate = Date;
    function FakeDate() { return new realDate(fakeNow); }
    FakeDate.now = function () { return fakeNow; };

    let canvasThrows = 0;
    let areaThrows = 0;
    let setImageThrows = 0;
    let logThrows = false;
    let onVisible = null, onFocus = null, onLayout = null;

    const mockCv = {
        extra: 0, own: true, place: { scale: 1.2, ox: 0, oy: 0, touchX: 0 },
        fillRect: function () {},
        roundRect: function () {},
        circle: function () {},
        text: function (t) { texts.push(String(t)); },
        image: function (slot, x, y, w, h) {
            assert(typeof slot === 'number');
            assert(Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(w) && Number.isFinite(h));
        }
    };
    const mockCtx = {
        log: {
            info: function (m) {
                if (logThrows) throw new Error('log exploded');
                logs.push(String(m));
            },
            error: function (m, e) { throw e || new Error(m); }
        },
        canvas: function () {
            if (canvasThrows > 0) { canvasThrows--; throw new Error('canvas exploded'); }
            return mockCv;
        },
        ui: {
            image: function () {},
            onVisible: function (fn) { onVisible = fn; },
            onFocus: function (fn) { onFocus = fn; }
        },
        onLayout: function (fn) { onLayout = fn; }
    };
    const mockRecord = {
        setImage: function (slot, w, h, rgba) {
            if (setImageThrows > 0) { setImageThrows--; throw new Error('setImage IPC failed'); }
            assert(w >= 1 && w <= anim.MAX_TILE_DIM && h >= 1 && h <= anim.MAX_TILE_DIM);
            assert(Buffer.isBuffer(rgba) && rgba.length === w * h * 4);
        }
    };
    const mockFS = {
        setup: function () {},
        area: function () {
            if (areaThrows > 0) { areaThrows--; throw new Error('FS.area failed'); }
            return { x: 0, y: 46, right: 1600, bottom: 520, touchX: 0 };
        },
        button: function (cv, id, x, y, w, h, run) { buttons[id] = run; }
    };
    const mockSignals = {
        watch: function (iface, inst, handlers) {
            Object.keys(handlers || {}).forEach(function (field) {
                signalHandlers[iface + '.' + field] = handlers[field];
            });
            return Promise.resolve({ available: true });
        },
        on: function () { return Promise.resolve(); }
    };
    const mockCatalog = opts.catalog || {
        interfaces: {
            'de.bmw.body.seat.SeatTargetAdjustment': {
                serviceId: 20499,
                fields: { targetAdjustmentSeat: { getter: { id: 1 }, notifier: { id: 2 } } },
                events: { statusTargetAdjustmentSeat: { id: 32770 } }
            },
            'de.bmw.infotainment.hmi.entrypoint.EntryPoint': {
                fields: {
                    configText: { getter: { id: 1 }, notifier: { id: 2 } },
                    previewIcon: { getter: { id: 3 }, notifier: { id: 4 } },
                    previewText: { getter: { id: 5 }, notifier: { id: 6 } }
                }
            }
        },
        instanceIDs: { 'de.bmw.body.seat.SeatTargetAdjustment': { '1': 1 } },
        datatypes: {}
    };
    const customRequire = function (id) {
        if (id === './kit/mgu') return { run: function (app) { app.start(mockCtx); } };
        if (id === './kit/record') return mockRecord;
        if (id === './kit/fullscreen') return mockFS;
        if (id === './kit/signals') return mockSignals;
        if (id === 'fs') return {
            readFileSync: function () { return JSON.stringify(mockCatalog); },
            appendFileSync: function (p, d) { logs.push('FILE_APPEND ' + d.trim()); }
        };
        if (id.startsWith('.')) return require(path.join(appDir, id));
        return require(id);
    };
    vm.runInNewContext(mainSrc, {
        require: customRequire, module: { exports: {} }, exports: {},
        __dirname: '/mock/app',
        Buffer: Buffer, Uint8Array: Uint8Array, Map: Map, Set: Set,
        Object: Object, Array: Array, Number: Number, String: String, Boolean: Boolean,
        Math: Math, JSON: JSON, Error: Error, Promise: Promise, RegExp: RegExp,
        isFinite: isFinite,
        Date: FakeDate, console: console, process: process,
        setTimeout: function (fn, ms) {
            const t = { id: tid++, fn: fn, at: fakeNow + (ms || 0), dead: false };
            timeouts.push(t);
            return t;
        },
        clearTimeout: function (t) { if (t) t.dead = true; },
        setInterval: function (fn, ms) {
            const iv = { id: tid++, fn: fn, ms: ms || 250, next: fakeNow + (ms || 250), dead: false };
            intervals.push(iv);
            return iv;
        },
        clearInterval: function (iv) { if (iv) iv.dead = true; }
    }, { filename: 'main.js' });

    function pump(ms) {
        const end = fakeNow + ms;
        while (true) {
            timeouts.sort(function (a, b) { return a.at - b.at; });
            const nextT = timeouts.find(function (t) { return !t.dead && t.at <= end; });
            if (!nextT) break;
            nextT.dead = true;
            fakeNow = nextT.at;
            nextT.fn();
        }
        fakeNow = end;
    }
    function clearTexts() { texts.length = 0; }
    function injectFault(kind, count) {
        if (kind === 'canvas') canvasThrows = count || 1;
        if (kind === 'area') areaThrows = count || 1;
        if (kind === 'setImage') setImageThrows = count || 1;
        if (kind === 'log') logThrows = true;
    }
    function clearLogFault() { logThrows = false; }

    return {
        buttons: buttons, logs: logs, texts: texts, signalHandlers: signalHandlers,
        pump: pump, clearTexts: clearTexts, injectFault: injectFault, clearLogFault: clearLogFault,
        triggerVisible: function (on) { if (onVisible) onVisible('MAIN', on); },
        triggerFocus: function () { if (onFocus) onFocus('MAIN', true); },
        triggerLayout: function () { if (onLayout) onLayout(); }
    };
}

test('every seat button transition runs cleanly (fold/unfold/tilt/untilt/max)', function () {
    const h = mountApp();
    ['maxp', 'maxc', '2Lfold', '2Rfold', '2Ltilt', '2Rtilt', '3Lfold', '3Rfold', 'diag'].forEach(function (id) {
        assert.strictEqual(typeof h.buttons[id], 'function', 'missing button ' + id);
    });

    /* Individual fold/unfold/tilt/untilt on every seat from Max Passengers */
    ['2Lfold', '2Lfold', '2Rfold', '2Rfold', '2Ltilt', '2Ltilt', '2Rtilt', '2Rtilt',
     '3Lfold', '3Lfold', '3Rfold', '3Rfold'].forEach(function (id) {
        h.buttons[id]();
        h.pump(2500);
    });

    /* Max Cargo -> tilt/untilt/fold/unfold each seat -> Max Passengers */
    h.buttons.maxc(); h.pump(7000);
    ['2Ltilt', '2Ltilt', '2Rtilt', '2Rtilt', '2Lfold', '2Lfold', '2Rfold', '2Rfold',
     '3Lfold', '3Lfold', '3Rfold', '3Rfold'].forEach(function (id) {
        h.buttons[id]();
        h.pump(3500);
    });
    h.buttons.maxp(); h.pump(7000);

    const guards = h.logs.filter(function (l) { return /CRASH_GUARD/.test(l); });
    assert.deepStrictEqual(guards, [], 'unexpected guard triggers: ' + guards.join('; '));
});

test('rapid clicks across all buttons and lifecycle events never crash', function () {
    const h = mountApp();
    const seq = [
        'maxc', '2Ltilt', 'maxp', '2Rtilt', '2Lfold', '3Lfold', '3Rfold',
        '2Ltilt', '2Ltilt', 'maxc', '2Rfold', '2Rtilt', 'maxp', '3Lfold', '2Lfold'
    ];
    for (let round = 0; round < 3; round++) {
        seq.forEach(function (id, i) {
            h.buttons[id]();
            h.pump(i % 4 === 0 ? 0 : (i % 3 === 0 ? 50 : 120));
            if (i === 5) h.triggerVisible(false);
            if (i === 6) h.triggerVisible(true);
            if (i === 9) h.triggerLayout();
            if (i === 11) h.triggerFocus();
        });
    }
    h.pump(8000);
    const guards = h.logs.filter(function (l) { return /CRASH_GUARD/.test(l); });
    assert.deepStrictEqual(guards, [], 'unexpected guard triggers: ' + guards.join('; '));
});

test('diag & ONE-tap Record/Stop watcher buttons + live false-positive filtering', function () {
    const h = mountApp();
    /* EntryPoint must never even be subscribed via signals.watch */
    const subscribed = Object.keys(h.signalHandlers);
    assert(!subscribed.some(function (k) { return /EntryPoint|infotainment\.hmi/i.test(k); }),
        'EntryPoint subscribed: ' + subscribed.join(', '));
    const targetHandler = h.signalHandlers['de.bmw.body.seat.SeatTargetAdjustment.targetAdjustmentSeat'];
    assert.strictEqual(typeof targetHandler, 'function');

    /* Open diag, page next/prev, open watcher */
    h.buttons.diag(); h.pump(50);
    assert(typeof h.buttons.diagnext === 'function');
    assert(typeof h.buttons.diagwatcher === 'function');
    assert(typeof h.buttons.diagclose === 'function');
    h.buttons.diagnext(); h.pump(50);
    h.buttons.diagprev(); h.pump(50);
    h.clearTexts();
    h.buttons.diagwatcher(); h.pump(50);
    assert(h.texts.some(function (t) { return /READY TO RECORD/.test(t); }), h.texts.join(' | '));
    assert(typeof h.buttons.watch0 === 'function'); // Record

    /* Tap Record -> settling period absorbs initial snapshot and churn */
    h.clearTexts();
    h.buttons.watch0(); h.pump(100);
    assert(h.texts.some(function (t) { return /SETTLING BASELINE/.test(t); }), h.texts.join(' | '));
    targetHandler({ pos: 0 }); h.pump(200);
    targetHandler({ pos: 1 }); h.pump(200);
    targetHandler({ pos: 0 }); h.pump(200);

    /* Wait past 1500ms settling window */
    h.clearTexts();
    h.pump(1200);
    assert(h.texts.some(function (t) { return /RECORDING - WAITING/.test(t); }), h.texts.join(' | '));
    assert(!h.texts.some(function (t) { return /^FOUND /.test(t); }), 'false positive FOUND: ' + h.texts.join(' | '));

    /* Same-value 0->0 does not trigger FOUND */
    h.clearTexts();
    targetHandler({ pos: 0 }); h.pump(100);
    assert(!h.texts.some(function (t) { return /^FOUND /.test(t); }), '0->0 false positive');

    /* Real seat change triggers FOUND */
    h.clearTexts();
    targetHandler({ pos: 75 }); h.pump(100);
    assert(h.texts.some(function (t) { return /FOUND 1 SIGNAL/.test(t); }), h.texts.join(' | '));

    /* Tap Stop -> shows ranked results and logs SEAT_WATCHER_SESSION + appends file */
    h.clearTexts();
    h.buttons.watch0(); h.pump(100);
    assert(h.texts.some(function (t) { return /FOUND 1 CANDIDATE/.test(t); }), h.texts.join(' | '));
    assert(h.logs.some(function (l) { return l.indexOf('SEAT_WATCHER_SESSION ') === 0; }));
    assert(h.logs.some(function (l) { return l.indexOf('FILE_APPEND SEAT_WATCHER_SESSION ') === 0; }));

    /* Record again -> Cancel -> Back to diag -> Close */
    h.buttons.watch0(); h.pump(100); // Record again
    h.buttons.watch1(); h.pump(100); // Cancel
    h.buttons.watch1(); h.pump(100); // Back to diag
    h.buttons.diagclose(); h.pump(100);
});

test('global crash guards survive setImage, FS.area, canvas, and log failures', function () {
    const h = mountApp();

    /* setImage throws mid-animation */
    h.injectFault('setImage', 3);
    h.buttons.maxc();
    h.pump(1000);
    assert(h.logs.some(function (l) { return /CRASH_GUARD seatZonePatch/.test(l); }));

    /* FS.area throws during draw */
    h.injectFault('area', 1);
    h.buttons['2Ltilt']();
    h.pump(500);
    assert(h.logs.some(function (l) { return /CRASH_GUARD FS\.area/.test(l); }));

    /* ctx.canvas throws inside button handler -> fallback path keeps app alive */
    h.injectFault('canvas', 1);
    h.buttons.maxp();
    h.pump(100);
    assert(h.logs.some(function (l) { return /CRASH_GUARD draw/.test(l); }));

    /* log.info throws -> button still runs without throwing */
    h.injectFault('log');
    h.buttons['2Rtilt']();
    h.pump(100);
    h.clearLogFault();

    /* App is completely alive after all faults */
    h.buttons.maxp();
    h.pump(6000);
    assert(typeof h.buttons.maxc === 'function');
});

console.log(passed + ' passed, ' + failed + ' failed');
process.exit(failed ? 1 : 0);
