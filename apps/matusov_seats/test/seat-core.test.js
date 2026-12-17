'use strict';
/* X7 Seats core tests. Run: node test/seat-core.test.js
   Vehicle communication is mocked; no experimental physical seat
   commands are ever sent to a vehicle from tests. */
const assert = require('assert');
const core = require('../seat-core');
let passed = 0, failed = 0;
function test(name, fn) {
    return Promise.resolve().then(fn).then(function () {
        passed++; console.log('ok - ' + name);
    }).catch(function (e) {
        failed++; console.log('FAIL - ' + name + ': ' + (e && e.message || e));
    });
}
const NOW = 1000000;
function safeInput(over) {
    return Object.assign({
        gear: 'P', gearAt: NOW - 100, speed: 0, speedAt: NOW - 100,
        now: NOW, connected: true, supported: true, conflict: false
    }, over || {});
}
function runnerWith(executor, safetyOver) {
    const states = core.createSeatStates();
    const runner = core.createOperationRunner({
        states: states, executor: executor, timeoutMs: 50,
        safety: function () { return core.evaluateSafety(safeInput(safetyOver)); },
        now: function () { return NOW; }
    });
    return { states: states, runner: runner };
}

(async function () {
    /* configuration */
    await test('validate accepts upright/folded/2nd-row easy entry', function () {
        assert(core.validateConfig({ '2L': 2, '2R': 1, '3L': 0, '3R': 1 }).ok);
    });
    await test('validate rejects 3rd-row easy entry and bad values', function () {
        assert(!core.validateConfig({ '2L': 0, '2R': 0, '3L': 2, '3R': 0 }).ok);
        assert(!core.validateConfig({ '2L': 9, '2R': 0, '3L': 0, '3R': 0 }).ok);
        assert(!core.validateConfig(null).ok);
    });
    await test('Max Cargo plans all four seats, Max Passengers none from upright', function () {
        assert.strictEqual(core.planSteps(core.MAX_PASSENGERS, core.MAX_CARGO).steps.length, 4);
        assert.strictEqual(core.planSteps(core.MAX_PASSENGERS, core.MAX_PASSENGERS).steps.length, 0);
    });
    await test('left/right independence and skip already-correct seats', function () {
        const cur = { '2L': 1, '2R': 0, '3L': 1, '3R': 0 };
        const plan = core.planSteps(cur, core.MAX_CARGO);
        assert.deepStrictEqual(plan.steps.map(function (s) { return s.seat; }), ['2R', '3R']);
    });

    /* fail-closed safety */
    await test('safety allows only fresh Park, zero speed, connected, supported', function () {
        assert(core.evaluateSafety(safeInput()).allowed);
    });
    await test('missing Park signal rejects', function () {
        assert(!core.evaluateSafety(safeInput({ gear: null, gearAt: null })).allowed);
    });
    await test('not in Park rejects', function () {
        assert(!core.evaluateSafety(safeInput({ gear: 'D' })).allowed);
    });
    await test('stale signals reject', function () {
        assert(!core.evaluateSafety(safeInput({ gearAt: NOW - 60000 })).allowed);
        assert(!core.evaluateSafety(safeInput({ speedAt: NOW - 60000 })).allowed);
    });
    await test('missing/invalid/moving speed rejects', function () {
        assert(!core.evaluateSafety(safeInput({ speed: null })).allowed);
        assert(!core.evaluateSafety(safeInput({ speed: NaN })).allowed);
        assert(!core.evaluateSafety(safeInput({ speed: 12 })).allowed);
    });
    await test('disconnected, unsupported, conflict reject', function () {
        assert(!core.evaluateSafety(safeInput({ connected: false })).allowed);
        assert(!core.evaluateSafety(safeInput({ supported: false })).allowed);
        assert(!core.evaluateSafety(safeInput({ conflict: true })).allowed);
        assert(!core.evaluateSafety(null).allowed);
    });

    /* state model: preview never confirms */
    await test('preview updates requested only, confirmed stays unknown', function () {
        const states = core.createSeatStates();
        assert.strictEqual(states['2L'].confirmed, null);
        assert(core.applyPreviewRequest(states, core.MAX_CARGO).ok);
        assert.strictEqual(states['2L'].requested, 1);
        assert.strictEqual(states['2L'].confirmed, null);
        assert.strictEqual(states['2L'].operation, 'unavailable');
    });
    await test('preview rejects invalid configuration', function () {
        const states = core.createSeatStates();
        assert(!core.applyPreviewRequest(states, { '2L': 0, '2R': 0, '3L': 2, '3R': 0 }).ok);
        assert.strictEqual(states['3L'].requested, 0);
    });

    /* physical runner with mocked vehicle */
    await test('confirmed vehicle response completes and confirms state', async function () {
        const r = runnerWith(function (step) { return Promise.resolve({ confirmed: step.to }); });
        const res = await r.runner.run({ '2L': 1, '2R': 0, '3L': 0, '3R': 0 });
        assert(res.ok);
        assert.strictEqual(r.states['2L'].confirmed, 1);
        assert.strictEqual(r.states['2L'].operation, 'completed');
        assert.strictEqual(r.states['2R'].confirmed, null);
    });
    await test('unconfirmed response leaves state unknown, no retry', async function () {
        let calls = 0;
        const r = runnerWith(function () { calls++; return Promise.resolve({}); });
        const res = await r.runner.run(core.MAX_CARGO);
        assert(!res.ok);
        assert.strictEqual(calls, 1);
        assert.strictEqual(r.states['2L'].operation, 'unknown');
        assert.strictEqual(r.states['2L'].confirmed, null);
    });
    await test('timeout leaves state unknown', async function () {
        const r = runnerWith(function () { return new Promise(function () {}); });
        const res = await r.runner.run({ '2L': 0, '2R': 1, '3L': 0, '3R': 0 });
        assert(!res.ok);
        assert.strictEqual(r.states['2R'].operation, 'unknown');
    });
    await test('connection loss during movement leaves state unknown', async function () {
        const r = runnerWith(function () { return Promise.reject(new Error('connection lost')); });
        const res = await r.runner.run({ '2L': 0, '2R': 0, '3L': 1, '3R': 0 });
        assert(!res.ok);
        assert.strictEqual(r.states['3L'].operation, 'unknown');
        assert.strictEqual(r.states['3L'].confirmed, null);
    });
    await test('safety rejection sends no commands', async function () {
        let calls = 0;
        const r = runnerWith(function () { calls++; return Promise.resolve({}); }, { gear: null, gearAt: null });
        const res = await r.runner.run(core.MAX_CARGO);
        assert(!res.ok);
        assert.strictEqual(calls, 0);
        assert.strictEqual(r.states['2L'].operation, 'failed');
    });
    await test('unsupported operation sends no commands', async function () {
        let calls = 0;
        const r = runnerWith(function () { calls++; return Promise.resolve({}); }, { supported: false });
        assert(!(await r.runner.run(core.MAX_CARGO)).ok);
        assert.strictEqual(calls, 0);
    });
    await test('duplicate/conflicting operation rejected while busy', async function () {
        let release;
        const r = runnerWith(function (step) {
            return new Promise(function (resolve) { release = function () { resolve({ confirmed: step.to }); }; });
        });
        const first = r.runner.run({ '2L': 1, '2R': 0, '3L': 0, '3R': 0 });
        const second = await r.runner.run(core.MAX_PASSENGERS);
        assert(!second.ok);
        release();
        assert((await first).ok);
    });
    await test('already in target state is a no-op success', async function () {
        let calls = 0;
        const r = runnerWith(function () { calls++; return Promise.resolve({}); });
        const res = await r.runner.run(core.MAX_PASSENGERS);
        assert(res.ok);
        assert.strictEqual(calls, 0);
    });

    await test('proxy executor without verified commandMap sends nothing', async function () {
        let calls = 0;
        const exec = core.createProxyExecutor({
            signals: { call: function () { calls++; return Promise.resolve({}); } },
            getProxy: function () { return {}; },
            safety: function () { return { allowed: true, reasons: [] }; },
            commandMap: null
        });
        let err = null;
        try { await exec({ seat: '3L', from: 0, to: 1 }); } catch (e) { err = e; }
        assert(err && /not verified/.test(err.message), err && err.message);
        assert.strictEqual(calls, 0);
    });
    await test('proxy executor aborts and stops when gate turns false', async function () {
        const methods = [];
        let gateCalls = 0;
        const exec = core.createProxyExecutor({
            signals: { call: function (px, m) { methods.push(m); return Promise.resolve({}); } },
            getProxy: function () { return {}; },
            safety: function () {
                gateCalls++;
                return gateCalls < 2 ? { allowed: true, reasons: [] }
                    : { allowed: false, reasons: ['vehicle not in Park'] };
            },
            commandMap: function () { return { start: {}, alive: {}, stop: {} }; },
            aliveMs: 5
        });
        let err = null;
        try { await exec({ seat: '3L', from: 0, to: 1 }); } catch (e) { err = e; }
        assert(err && /aborted/.test(err.message), err && err.message);
        assert.strictEqual(methods[0], 'startSeatOperation');
        assert(methods.indexOf('aliveSeatOperation') > 0, methods.join(','));
        assert.strictEqual(methods[methods.length - 1], 'stopSeatOperation');
    });
    await test('proxy executor resolves only on verified confirmation', async function () {
        const methods = [];
        const exec = core.createProxyExecutor({
            signals: { call: function (px, m) { methods.push(m); return Promise.resolve({}); } },
            getProxy: function () { return {}; },
            safety: function () { return { allowed: true, reasons: [] }; },
            commandMap: function () { return { start: {}, alive: {}, stop: {} }; },
            isConfirmed: function () { return true; },
            aliveMs: 5
        });
        const res = await exec({ seat: '3R', from: 0, to: 1 });
        assert.strictEqual(res.confirmed, 1);
        assert.strictEqual(methods[methods.length - 1], 'stopSeatOperation');
    });

    console.log(passed + ' passed, ' + failed + ' failed');
    process.exit(failed ? 1 : 0);
})();
