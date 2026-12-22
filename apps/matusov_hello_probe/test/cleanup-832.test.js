// BMW Messages 8.32.0 cleanup & performance pure-helper + wiring tests.
// Run: node test/cleanup-832.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const m = require('../main.js');

// --- createLruMap ---
const evicted = [];
const lru = m.createLruMap(3, (k, v) => evicted.push([k, v]));
lru.set('a', 1);
lru.set('b', 2);
lru.set('c', 3);
assert.strictEqual(lru.get('a'), 1); // promotes 'a' to MRU; 'b' is now LRU
lru.set('d', 4); // evicts 'b'
assert.strictEqual(lru.peek('b'), undefined);
assert.strictEqual(lru.peek('a'), 1);
assert.strictEqual(lru.peek('c'), 3);
assert.strictEqual(lru.peek('d'), 4);
assert.deepStrictEqual(evicted, [['b', 2]]);
assert.strictEqual(lru.stats().evictions, 1);
assert.strictEqual(lru.stats().hits, 1);
assert.strictEqual(lru.size(), 3);
assert.strictEqual(lru.delete('c'), true);
assert.strictEqual(lru.size(), 2);
lru.clear();
assert.strictEqual(lru.size(), 0);

// --- createSlotLru: true LRU + slot ranges + capped negative entries ---
const droppedSlots = [];
const slots = m.createSlotLru(9000, 3, 2, (slot) => droppedSlots.push(slot));
assert.deepStrictEqual(slots.slotRange(), [9000, 9002]);
const a1 = slots.allocate('p1'); slots.put('p1', a1.slot, { w: 10, h: 10, at: 1 });
const a2 = slots.allocate('p2'); slots.put('p2', a2.slot, { w: 10, h: 10, at: 2 });
const a3 = slots.allocate('p3'); slots.put('p3', a3.slot, { w: 10, h: 10, at: 3 });
assert.deepStrictEqual([a1.slot, a2.slot, a3.slot].sort(), [9000, 9001, 9002]);
// Touch p1 so p2 becomes LRU
assert.strictEqual(slots.get('p1').slot, a1.slot);
const a4 = slots.allocate('p4');
assert.strictEqual(a4.evictedId, 'p2');
assert.strictEqual(a4.slot, a2.slot);
slots.put('p4', a4.slot, { w: 10, h: 10, at: 4 });
assert.strictEqual(slots.peek('p2'), undefined);
assert.strictEqual(slots.peek('p1').slot, a1.slot);
// Negative entries capped at 2
slots.setNone('n1', 10);
slots.setNone('n2', 20);
slots.setNone('n3', 30);
assert.strictEqual(slots.stats().neg, 2);
assert.strictEqual(slots.stats().negEvictions, 1);
assert.strictEqual(slots.peek('n1'), undefined);
assert.strictEqual(slots.peek('n3').none, true);
// Setting none on active entry frees slot and invokes onEvictSlot
slots.setNone('p1', 40);
assert.ok(droppedSlots.includes(a1.slot));
assert.strictEqual(slots.stats().active, 2);

// Non-overlapping slot ranges preserved
assert.strictEqual(m.PHOTO_SLOT_BASE, 9000);
assert.strictEqual(m.PHOTO_RING_SIZE, 24);
assert.strictEqual(m.AVATAR_SLOT_BASE, 9100);
assert.strictEqual(m.AVATAR_RING_SIZE, 12);
assert.strictEqual(m.MEDIA_SLOT_BASE, 9210);
assert.strictEqual(m.MEDIA_RING_SIZE, 8);
assert.ok(m.PHOTO_SLOT_BASE + m.PHOTO_RING_SIZE <= m.AVATAR_SLOT_BASE);
assert.ok(m.AVATAR_SLOT_BASE + m.AVATAR_RING_SIZE <= 9200);
assert.ok(9201 < m.MEDIA_SLOT_BASE);

// --- createScheduler: single handle, pause/resume stops hidden polling ---
let now = 1000;
let handleSeq = 1;
const liveHandles = new Map();
const sched = m.createScheduler({
    now: () => now,
    setTimeout: (fn, ms) => {
        const id = handleSeq++;
        liveHandles.set(id, { fn, at: now + ms });
        return id;
    },
    clearTimeout: (id) => { liveHandles.delete(id); }
});
let polls = 0, anims = 0, notes = 0;
sched.setInterval('poll', () => { polls++; }, 5000, 400, true);
sched.setInterval('anim', () => { anims++; }, 33, 33, true);
sched.setTimeout('note', () => { notes++; }, 2500, true);
assert.strictEqual(sched.activeTimers(), 1, 'multiple tasks share one timer handle');
assert.strictEqual(liveHandles.size, 1);

function runDue(targetNow) {
    while (true) {
        let pickId = null, pick = null;
        for (const [id, h] of liveHandles.entries()) {
            if (h.at <= targetNow && (!pick || h.at < pick.at)) { pickId = id; pick = h; }
        }
        if (!pick) break;
        now = pick.at;
        liveHandles.delete(pickId);
        pick.fn();
    }
    now = targetNow;
}

runDue(1500);
assert.strictEqual(polls, 1);
assert.ok(anims >= 10);
assert.strictEqual(notes, 0);
assert.strictEqual(liveHandles.size, 1);

// Hide screen: zero active timers, no polling, one-shot hidden tasks dropped.
sched.pause();
assert.strictEqual(sched.activeTimers(), 0);
assert.strictEqual(liveHandles.size, 0);
const pollsBeforeHide = polls;
runDue(25000);
assert.strictEqual(polls, pollsBeforeHide, 'polling must stop while hidden');
assert.strictEqual(notes, 0, 'pauseWhenHidden one-shot dropped');

// Resume: single handle restored and polling continues.
sched.resume();
assert.strictEqual(sched.activeTimers(), 1);
assert.strictEqual(liveHandles.size, 1);
sched.stopAll();
assert.strictEqual(liveHandles.size, 0);

// --- createRenderQueue: frame budget guard & stale/hidden skip ---
let qNow = 0;
let qVisible = true;
const qScheduled = [];
let qCalls = 0;
const rq = m.createRenderQueue(() => {
    qCalls++;
    qNow += 25; // simulate heavy frame exceeding 16ms budget
}, {
    budgetMs: 16,
    now: () => qNow,
    isVisible: () => qVisible,
    schedule: (ms, fn) => qScheduled.push({ ms, fn })
});
rq.request(); // runs immediately (lastFrameMs was 0)
assert.strictEqual(qCalls, 1);
assert.strictEqual(rq.stats().lastFrameMs, 25);
rq.request(); // over budget -> deferred
rq.request(); // superseded stale burst
rq.request(); // superseded stale burst
assert.strictEqual(qCalls, 1);
assert.ok(rq.stats().skippedBudget >= 1);
assert.ok(rq.stats().skippedStale >= 2);
assert.strictEqual(qScheduled.length, 1);
qScheduled.shift().fn(); // trailing frame draws final state
assert.strictEqual(qCalls, 2);

// Hidden skip
qVisible = false;
rq.request();
assert.strictEqual(qCalls, 2);
assert.strictEqual(rq.stats().skippedHidden, 1);

// --- Text / width / trunc / wrap caches ---
const w1 = m.textWidth('Dana Rivera', 24);
const w2 = m.textWidth('Dana Rivera', 24);
assert.strictEqual(w1, w2);
const beforeStats = m.getPerfStats();
assert.ok(beforeStats.textWidth.hits >= 1);
assert.ok(beforeStats.clean.hits >= 1);
const lines1 = m.wrap('Hello world from BMW Messages performance cleanup', 20, 3);
const lines2 = m.wrap('Hello world from BMW Messages performance cleanup', 20, 3);
assert.deepStrictEqual(lines1, lines2);
lines1[0] = 'MUTATED';
assert.notStrictEqual(m.wrap('Hello world from BMW Messages performance cleanup', 20, 3)[0], 'MUTATED', 'wrap cache must return defensive copy');

// --- Version & dead-code wiring guards ---
const appJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../app.json'), 'utf8'));
assert.strictEqual(appJson.version, '8.34.3');
const mainSrc = fs.readFileSync(path.resolve(__dirname, '../main.js'), 'utf8');
assert.ok(mainSrc.includes("['Version', 'BMW Messages 8.34.3']"));
assert.ok(mainSrc.includes('recordOrReplay(cv, rowRenderCache'));
assert.ok(mainSrc.includes('recordOrReplay(tcv, bubbleRenderCache'));
assert.ok(mainSrc.includes('bubbleBlockCache'));
assert.ok(mainSrc.includes('scheduler.pause();'));
assert.ok(mainSrc.includes('scheduler.resume();'));
assert.ok(mainSrc.includes("scheduler.setInterval('poll', fetchRelay, POLL_INTERVAL_MS"));
assert.ok(!mainSrc.includes("require('./bg')"), 'dead bg.js load removed');
assert.ok(!mainSrc.includes('JSON.stringify(data.weather'), 'dead weather removed from _sig');
assert.strictEqual(m.fmtClock, undefined, 'dead fmtClock removed');
assert.strictEqual(m.threadWindow, undefined, 'dead threadWindow removed');
assert.ok(!/(?<!\.)\bsetInterval\s*\(/.test(mainSrc.slice(mainSrc.indexOf('if (mgu && Canvas)'))), 'no raw setInterval left in runtime');

console.log('cleanup-832 tests pass');
