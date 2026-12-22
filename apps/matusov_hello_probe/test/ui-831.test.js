// BMW Messages 8.31.0 UI refinements pure-helper + wiring tests.
// Run: node test/ui-831.test.js
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const m = require('../main.js');

// --- Palette & layout constants ---
assert.strictEqual(m.UI_THEME.railBg, '#11141a');
assert.strictEqual(m.UI_THEME.listBg, '#191d26');
assert.strictEqual(m.UI_THEME.chatBg, '#1f2430');
assert.strictEqual(m.UI_THEME.divider, '#ffffff14');     // rgba(255,255,255,0.08)
assert.strictEqual(m.UI_THEME.activePill, '#ffffff1f');  // rgba(255,255,255,0.12)
assert.strictEqual(m.UI_THEME.liveDot, '#30d158');
assert.strictEqual(m.LIST_BOTTOM_PAD, 16);
assert.ok(m.LIST_FADE_H >= 16, 'list fade mask height should be visible');
assert.ok(m.CHAT_BOTTOM_PAD >= 16 && m.CHAT_BOTTOM_PAD <= 20, 'chat bottom pad must be 16-20');
assert.ok(m.HEADER_H >= 90 && m.HEADER_H <= 112, 'header height keeps 4 rows and segmented pill comfortable');

// --- Empty reaction preview fallback ---
assert.strictEqual(m.normalizeReactionPreview('Liked ""'), 'reacted to a photo');
assert.strictEqual(m.normalizeReactionPreview('Loved \u201c\u201d'), 'reacted to a photo');
assert.strictEqual(m.normalizeReactionPreview('Loved \u201c \u201d'), 'reacted to a photo');
assert.strictEqual(m.normalizeReactionPreview('Reacted ❤️ to “”'), 'reacted to a photo');
assert.strictEqual(m.normalizeReactionPreview('Reacted to ""'), 'reacted to a photo');
assert.strictEqual(m.normalizeReactionPreview('Reacted to'), 'reacted to a photo');
assert.strictEqual(m.normalizeReactionPreview('Reacted'), 'reacted to a photo');
assert.strictEqual(m.normalizeReactionPreview('Laughed at ""'), 'reacted to a photo');
assert.strictEqual(m.normalizeReactionPreview('Laughed at'), 'reacted to a photo');
assert.strictEqual(m.normalizeReactionPreview('Emphasized ""'), 'reacted to a photo');
assert.strictEqual(m.normalizeReactionPreview('Questioned \'\''), 'reacted to a photo');
assert.strictEqual(m.normalizeReactionPreview('Disliked ""'), 'reacted to a photo');
assert.strictEqual(m.normalizeReactionPreview('Dana: Reacted to ""'), 'Dana: reacted to a photo');
assert.strictEqual(m.normalizeReactionPreview('Dana liked ""'), 'Dana reacted to a photo');
assert.strictEqual(m.normalizeReactionPreview('', { reaction: true }), 'reacted to a photo');
assert.strictEqual(m.normalizeReactionPreview('', { is_reaction: true }), 'reacted to a photo');
assert.strictEqual(m.normalizeReactionPreview('', { associated_message_type: 2000 }), 'reacted to a photo');
// Non-empty reaction quotes and normal messages must stay intact.
assert.strictEqual(m.normalizeReactionPreview('Liked "See you at 6"'), 'Liked "See you at 6"');
assert.strictEqual(m.normalizeReactionPreview('On my way'), 'On my way');
assert.strictEqual(m.normalizeReactionPreview('', { photo_id: 7 }), 'Photo');
assert.strictEqual(m.normalizeReactionPreview('', { video_id: 9 }), 'Video');

// --- normalize() applies empty reaction fallback end to end ---
const convs = m.normalize({
    conversations: [
        {
            id: 'c1', who: 'Dana', service: 'iMessage', when: 1700000200,
            preview: 'Reacted ❤️ to “”',
            messages: [
                { who: 'Dana', what: 'Attachment', when: 1700000100, photo_id: 101 },
                { who: 'Dana', what: 'Liked \u201c\u201d', when: 1700000200 }
            ]
        }
    ]
});
assert.strictEqual(convs.length, 1);
assert.strictEqual(convs[0].preview, 'reacted to a photo');
assert.strictEqual(convs[0].messages[1].what, 'reacted to a photo');

// --- Suppress 'Attachment' text bubble when photo/video rendered ---
assert.strictEqual(m.isPlaceholderMediaCaption('Attachment'), true);
assert.strictEqual(m.isPlaceholderMediaCaption('attachment'), true);
assert.strictEqual(m.isPlaceholderMediaCaption('[Attachment]'), true);
assert.strictEqual(m.isPlaceholderMediaCaption('1 attachment'), true);
assert.strictEqual(m.isPlaceholderMediaCaption('Photo'), true);
assert.strictEqual(m.isPlaceholderMediaCaption('Video'), true);
assert.strictEqual(m.isPlaceholderMediaCaption('Image'), true);
assert.strictEqual(m.isPlaceholderMediaCaption(''), true);
assert.strictEqual(m.isPlaceholderMediaCaption('Sunset over the lake'), false);

assert.strictEqual(m.shouldShowCaptionBubble({ photo_id: 101, what: 'Attachment' }), false);
assert.strictEqual(m.shouldShowCaptionBubble({ video_id: 202, what: 'Attachment' }), false);
assert.strictEqual(m.shouldShowCaptionBubble({ photo_id: 101, what: 'Photo' }), false);
assert.strictEqual(m.shouldShowCaptionBubble({ photo_id: 101, what: 'Sunset over the lake' }), true);
assert.strictEqual(m.shouldShowCaptionBubble({ what: 'Attachment' }), true); // text-only kept

// --- Source & metadata guards ---
const appJson = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../app.json'), 'utf8'));
assert.strictEqual(appJson.version, '8.34.6');
assert.ok(appJson.description.includes('#11141a'));
assert.ok(appJson.description.includes('#191d26'));
assert.ok(appJson.description.includes('#1f2430'));

const mainSrc = fs.readFileSync(path.resolve(__dirname, '../main.js'), 'utf8');
assert.ok(mainSrc.includes("cv.fillRect(left, 0, listW, fullH, UI_THEME.listBg)"));
assert.ok(mainSrc.includes("cv.fillRect(threadX, 0, 1600 - threadX, fullH, UI_THEME.chatBg)"));
assert.ok(mainSrc.includes("cv.strokeRoundRect(pillX, pillY, pillW, pillH, 14, 1, UI_THEME.divider)"));
assert.ok(mainSrc.includes("cv.strokeRoundRect(segX, segY, segW, segH, 18, 1, UI_THEME.divider)"));
assert.ok(mainSrc.includes("cv.gradientRect(left, listMaskTop - LIST_FADE_H, listW, LIST_FADE_H"));
assert.ok(mainSrc.includes("cv.fillRect(left, headerBottomY - 1, listW, 1, UI_THEME.divider)"));
assert.ok(mainSrc.includes("cv.fillRect(threadX, headerBottomY - 1, 1600 - threadX, 1, UI_THEME.divider)"));
assert.ok(mainSrc.includes("shouldShowCaptionBubble(m)"));
assert.ok(mainSrc.includes("['Version', 'BMW Messages 8.34.6']"));
assert.ok(mainSrc.includes("railX: 0"), 'flush-left rail preserved');
assert.ok(!mainSrc.includes('Unread'), 'no Unread tab or count dot reintroduced');
assert.ok(!mainSrc.includes('Tap to speak'), 'no fake controls reintroduced');

// --- Quiet main UI: no relay/fetch/photo error banners/text overlays ---
assert.deepStrictEqual(m.relayPillState(true), {
    label: 'Live', dot: m.UI_THEME.liveDot, width: 70, fontSize: 14
});
assert.deepStrictEqual(m.relayPillState(false), {
    label: 'Offline', dot: m.UI_THEME.offlineDot, width: 78, fontSize: 13
});
assert.deepStrictEqual(m.emptyStateText(), {
    text: 'Loading your messages...', color: '#e6ecf8'
});
assert.ok(mainSrc.includes("const pill = relayPillState(state.relayOk);"), 'rail uses relayPillState helper');
assert.ok(mainSrc.includes("const empty = emptyStateText();"), 'empty state uses calm Loading text');
assert.ok(!mainSrc.includes('state.note || state.error'), 'no error overlay in list/thread footer');
assert.ok(!mainSrc.includes('state.error || '), 'no error text in empty state or settings relay row');
assert.ok(!mainSrc.includes('state.error ?'), 'no yellow error styling on empty state');
assert.ok(!mainSrc.includes('Full size not loaded yet'), 'no photo full-size error text overlay');
assert.ok(!mainSrc.includes('Media not on Mac yet'), 'no missing media error text overlay');
assert.ok(!mainSrc.includes('Video frames unavailable'), 'no video frame error text overlay');
assert.ok(mainSrc.includes("['Relay', state.relayOk ? 'Live' : 'Offline']"), 'settings relay row uses Live/Offline only');
assert.ok(mainSrc.includes("if (state.note) txt(state.note,"), 'list footer shows action note only');
assert.ok(mainSrc.includes("if (state.expanded && state.note)"), 'expanded footer shows action note only');
assert.ok(mainSrc.includes("log.info('bmw messages relay failed ' + errMsg)"), 'relay error logged only');
assert.ok(mainSrc.includes("log.info('bmw messages photo failed id=' + id"), 'photo fetch error logged');
assert.ok(mainSrc.includes("log.info('bmw messages avatar failed id=' + id"), 'avatar fetch error logged');
assert.ok(mainSrc.includes("log.info('bmw messages media preload failed id=' + id"), 'media preload error logged');
assert.ok(mainSrc.includes("log.info('bmw messages photo upgrade failed id=' + v.id"), 'photo upgrade error logged');
assert.ok(mainSrc.includes("log.info('bmw messages viewer media failed id=' + v.id"), 'viewer media error logged');
assert.ok(mainSrc.includes("log.info('bmw messages video frame failed id=' + v.id"), 'video frame error logged');
assert.ok(mainSrc.includes("if (state._changed !== false || prevRelayOk !== state.relayOk) requestRender();"), 'pill transitions still trigger render');

console.log('ui-831 tests pass');
