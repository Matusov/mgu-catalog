// BMW Messages 8.33.0 tests: group avatar stack, pane scroll/render isolation,
// video frame advance / parked gate / scheduler timers.
// Run: node test/fixes-833.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const m = require('../main.js');

// === 1. GROUP AVATAR STACK ===
{
    const convs = m.normalize({
        conversations: [
            {
                id: 'g2', who: 'Dana, Maya', service: 'iMessage', group: true, when: 1700000300,
                participants: ['Dana Matusov', 'Maya Matusov'],
                participant_avatars: ['a'.repeat(24), 'b'.repeat(24)],
                messages: [{ who: 'Dana Matusov', what: 'On my way', when: 1700000300 }]
            },
            {
                id: 'g3', who: 'Family gc', service: 'iMessage', group: true, when: 1700000200,
                participants: ['Mom', 'Jacob Matusov', 'Maya Matusov', 'Dana Matusov'],
                participant_avatars: [null, 'c'.repeat(24), null, 'd'.repeat(24)],
                messages: [{ who: 'Mom', what: 'Dinner at 6', when: 1700000200 }]
            },
            {
                id: 'gfallback', who: 'Reed, Roman, Tarun', service: 'SMS', group: true, when: 1700000100,
                messages: [{ who: 'Reed', what: 'Hey', when: 1700000100 }]
            },
            {
                id: 'solo', who: 'Dana Matusov', service: 'iMessage', group: false, when: 1700000050,
                avatar_id: 'e'.repeat(24),
                participants: ['Dana Matusov'],
                participant_avatars: ['e'.repeat(24)],
                messages: [{ who: 'Dana Matusov', what: 'Hi', when: 1700000050 }]
            }
        ]
    });
    const g2 = convs.find((c) => c.id === 'g2');
    const g3 = convs.find((c) => c.id === 'g3');
    const gf = convs.find((c) => c.id === 'gfallback');
    const solo = convs.find((c) => c.id === 'solo');

    assert.deepStrictEqual(g2.participants, ['Dana Matusov', 'Maya Matusov'], 'normalize preserves participants');
    assert.deepStrictEqual(g2.participant_avatars, ['a'.repeat(24), 'b'.repeat(24)]);

    assert.deepStrictEqual(m.groupMembers(g2, 3), [
        { name: 'Dana Matusov', avatarId: 'a'.repeat(24) },
        { name: 'Maya Matusov', avatarId: 'b'.repeat(24) }
    ]);
    assert.strictEqual(m.groupMembers(g3, 3).length, 3, 'capped at 3 mini bubbles');
    assert.deepStrictEqual(m.groupMembers(g3, 3).map((x) => x.name), ['Mom', 'Jacob Matusov', 'Maya Matusov']);
    assert.deepStrictEqual(m.groupMembers(gf, 3).map((x) => x.name), ['Reed', 'Roman', 'Tarun'], 'fallback parses comma-separated title');
    assert.deepStrictEqual(m.groupMembers(solo, 3), [], '1-1 chat does not use group stack');

    // Initials rules
    assert.strictEqual(m.avatarInitials('Dana Matusov', true), 'DM');
    assert.strictEqual(m.avatarInitials('Dana Matusov', false), 'D');
    assert.strictEqual(m.avatarInitials('Maya', true), 'M');
    assert.strictEqual(m.avatarInitials('+15551234567', true), '?', 'never show raw digits');
    assert.strictEqual(m.avatarInitials('1234', false), '?');

    // Geometry: every sub-bubble center sits outside the front halo and fits r=28 slot
    for (const count of [2, 3]) {
        const spots = m.groupAvatarSpots(64, 100, 28, count);
        assert.strictEqual(spots.length, count);
        for (let i = 0; i < count; i++) {
            const sp = spots[i];
            assert.ok(sp.x - sp.r >= 64 - 30 && sp.x + sp.r <= 64 + 30, 'x fits avatar footprint');
            assert.ok(sp.y - sp.r >= 100 - 30 && sp.y + sp.r <= 100 + 30, 'y fits avatar footprint');
            for (let j = i + 1; j < count; j++) {
                const dist = Math.hypot(spots[j].x - sp.x, spots[j].y - sp.y);
                assert.ok(dist > sp.r + 2, `sub-bubble ${j} center must sit outside bubble ${i} halo (${dist.toFixed(1)} <= ${sp.r + 2})`);
            }
        }
    }

    // avatarPrefetchIds warms group participant avatars when no group override exists
    const avIds = m.avatarPrefetchIds(convs, 'g2', 6);
    assert.deepStrictEqual(avIds, ['a'.repeat(24), 'b'.repeat(24), 'c'.repeat(24)]);
}

// === 2. PANE SCROLL / RENDER ISOLATION ===
{
    const layout = {
        railW: 88, left: 88, listW: 536, right: 1580,
        headerBottomY: 146, rowsTop: 146, rowsH: 350,
        threadX: 624, threadW: 956, expanded: false
    };
    assert.strictEqual(m.classifyPane(40, 220, layout), 'rail');
    assert.strictEqual(m.classifyPane(200, 100, layout), 'listHeader');
    assert.strictEqual(m.classifyPane(200, 250, layout), 'list');
    assert.strictEqual(m.classifyPane(200, 505, layout), 'listHeader'); // bottom list padding mask
    assert.strictEqual(m.classifyPane(900, 100, layout), 'threadHeader');
    assert.strictEqual(m.classifyPane(900, 300, layout), 'thread');
    assert.strictEqual(m.classifyPane(1590, 300, layout), null);

    // Scroll routing: ONLY 'thread' or null (rotary knob) can scroll right pane
    assert.strictEqual(m.shouldRouteScrollToThread('thread', {}), true);
    assert.strictEqual(m.shouldRouteScrollToThread(null, {}), true);
    assert.strictEqual(m.shouldRouteScrollToThread(undefined, {}), true);
    assert.strictEqual(m.shouldRouteScrollToThread('list', {}), false);
    assert.strictEqual(m.shouldRouteScrollToThread('listHeader', {}), false);
    assert.strictEqual(m.shouldRouteScrollToThread('rail', {}), false);
    assert.strictEqual(m.shouldRouteScrollToThread('threadHeader', {}), false);
    assert.strictEqual(m.shouldRouteScrollToThread('thread', { viewer: {} }), false);
    assert.strictEqual(m.shouldRouteScrollToThread('thread', { settings: true }), false);

    // Simulate kit display.js dragging 15..25px inside left list:
    // main.js dragGesture is still null (<26px), display.js fires onScroll(dy).
    // Right pane must NOT move by even 1px.
    assert.strictEqual(m.dragGesture(0, 20), null);
    assert.strictEqual(m.shouldRouteScrollToThread(m.classifyPane(200, 250, layout), {}), false);
    assert.strictEqual(m.dragGesture(0, 30), 'list');
}

// === 3. VIDEO FRAME ADVANCE, PARKED GATE, TIMERS ===
{
    assert.strictEqual(m.VIDEO_FRAME_MAX, 480);
    // First frame stays at start position (0 or paused position)
    assert.deepStrictEqual(m.nextVideoFrameTime(0, 1200, 10, { first: true }), { t: 0, ended: false });
    assert.deepStrictEqual(m.nextVideoFrameTime(3.2, 800, 10, { first: true }), { t: 3.2, ended: false });
    // Fast link clamps to minStep (0.2s)
    assert.deepStrictEqual(m.nextVideoFrameTime(0, 80, 10), { t: 0.2, ended: false });
    // Normal 300ms roundtrip advances 0.3s
    assert.deepStrictEqual(m.nextVideoFrameTime(1.0, 300, 10), { t: 1.3, ended: false });
    // Slow 2500ms cellular roundtrip clamps to maxStep (0.5s) instead of skipping clip
    assert.deepStrictEqual(m.nextVideoFrameTime(1.0, 2500, 10), { t: 1.5, ended: false });
    // Duration end clamp
    assert.deepStrictEqual(m.nextVideoFrameTime(9.8, 400, 10), { t: 10, ended: true });

    // BMW invalid speed sentinel 65535 ignored (matches kit/runtime/parked.js)
    assert.strictEqual(m.extractSpeed({ speedVehicleCentreOfGravity: 65535 }), null);
    assert.strictEqual(m.extractSpeed({ speedVehicleCentreOfGravity: 0 }), 0);
    assert.strictEqual(m.extractSpeed({ speedVehicleCentreOfGravity: 10 }), 10);
    // Parked gate remains fail-closed
    assert.strictEqual(m.parkedOk(0, 1000, 3000), true);
    assert.strictEqual(m.parkedOk(0, 1000, 8000), false);
    assert.strictEqual(m.parkedOk(null, 1000, 3000), false);
    assert.strictEqual(m.parkedOk(5, 1000, 3000), false);
}

// === 4. SOURCE WIRING & VERSION GUARDS ===
{
    const appJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../app.json'), 'utf8'));
    assert.strictEqual(appJson.version, '8.34.7');
    const mainSrc = fs.readFileSync(path.resolve(__dirname, '../main.js'), 'utf8');
    assert.ok(mainSrc.includes("['Version', 'BMW Messages 8.34.7']"));
    assert.ok(mainSrc.includes('threadPaneCache'));
    assert.ok(mainSrc.includes('shouldRouteScrollToThread(activeTouchPane, state)'));
    assert.ok(mainSrc.includes('convAvatarOn(target, lpX + (hasBg ? 52 : 64)'));
    assert.ok(mainSrc.includes('convAvatarOn(tcv, cpX + 52'));
    assert.ok(mainSrc.includes('if (!v.playing && !(v.frameCount > 0))'));
    assert.ok(mainSrc.includes("scheduler.setTimeout('videoFrame'"));
    assert.ok(mainSrc.includes("scheduler.cancel('videoFrame')"));
    assert.ok(mainSrc.includes("v.frameT != null ? v.frameT : (v.t || 0)"));
    assert.ok(mainSrc.includes("log.info('bmw messages video frame parse failed id='"));
    assert.ok(!/(?<!\.)\bsetTimeout\s*\(\s*res\b/.test(mainSrc), 'no raw setTimeout left in playLoop');
}

// === 5. TYPOGRAPHY (iOS SF Pro scale + OFL Inter atlases) ===
{
    assert.strictEqual(m.UI_TYPE.title.size, 34);
    assert.strictEqual(m.UI_TYPE.title.bold, true);
    assert.strictEqual(m.UI_TYPE.seg.size, 17);
    assert.strictEqual(m.UI_TYPE.rowName.size, 22);
    assert.strictEqual(m.UI_TYPE.rowName.bold, true);
    assert.strictEqual(m.UI_TYPE.rowTime.size, 18);
    assert.strictEqual(m.UI_TYPE.rowTime.bold, false);
    assert.strictEqual(m.UI_TYPE.rowPreview.size, 19);
    assert.strictEqual(m.UI_TYPE.chatName.size, 25);
    assert.strictEqual(m.UI_TYPE.chatSub.size, 15);
    assert.strictEqual(m.UI_TYPE.sep.size, 14);
    assert.strictEqual(m.UI_TYPE.senderName.size, 15);
    assert.strictEqual(m.UI_TYPE.senderName.bold, false, 'iOS group sender label is Regular, not Bold');
    assert.strictEqual(m.UI_TYPE.bubble.size, 22);
    assert.strictEqual(m.UI_TYPE.bubble.lineH, 29);
    assert.strictEqual(m.UI_TYPE.bubble.bold, false);
    assert.strictEqual(m.UI_TYPE.delivered.size, 14);
    assert.strictEqual(m.UI_TYPE.delivered.bold, true);
    assert.strictEqual(m.UI_TYPE.photoTime.size, 14);
    assert.strictEqual(m.UI_TYPE.railLabel.size, 15);

    const opts = m.makeTxtOpts('msg_med', 'msg_bold');
    assert.strictEqual(opts.label.left.font, 'msg_med');
    assert.strictEqual(opts.bold.center.font, 'msg_bold');
    assert.strictEqual(opts.bold.right.literal, true);

    // bubbleSize accepts custom measureFn (cv.textWidth) and preserves default fallback
    const defSize = m.bubbleSize(['Hello world'], '', 500);
    const customSize = m.bubbleSize(['Hello world'], '', 500, function (s) { return s.length * 10; });
    assert.strictEqual(customSize.bw, 154);
    assert.strictEqual(customSize.bh, 22 + 29);
    assert.ok(defSize.bw >= 96);

    // OFL Inter font atlases + license exist and contain valid sizes; no proprietary SFNS bundled
    const fdir = path.resolve(__dirname, '../data/fonts');
    assert.ok(fs.existsSync(path.join(fdir, 'LICENSE-Inter.txt')), 'LICENSE-Inter.txt required for OFL compliance');
    for (const fn of ['msg_med.json', 'msg_bold.json']) {
        const j = JSON.parse(fs.readFileSync(path.join(fdir, fn), 'utf8'));
        assert.ok(Array.isArray(j.sizes) && j.sizes.length >= 3, fn + ' has baked sizes');
        assert.ok(String(j.source || '').includes('Inter'), fn + ' is OFL Inter');
    }
    const entries = fs.readdirSync(fdir);
    assert.ok(!entries.some((e) => /sfns|sfpro|sanfrancisco/i.test(e)), 'no proprietary Apple SF font files bundled');

    const mainSrc = fs.readFileSync(path.resolve(__dirname, '../main.js'), 'utf8');
    assert.ok(mainSrc.includes("fontsMod.register('msg_bold'"));
    assert.ok(mainSrc.includes("fontsMod.register('msg_med'"));
    assert.ok(mainSrc.includes('UI_TYPE.railLabel.size'), 'uniform rail label size');
    assert.ok(mainSrc.includes('bubbleSize(lines, \'\', maxBw, measureW)'), 'bubbleSize uses cv.textWidth');
}

console.log('fixes-833 tests pass');
