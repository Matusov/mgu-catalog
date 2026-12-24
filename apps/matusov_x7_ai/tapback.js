'use strict';
/* X7 AI 0.6.5 tapback picker (app side only).
   Exact targeting only: chat GUID + message GUID + part index must all
   be present in the relay payload, and the relay must report the
   tapback bridge healthy, before any POST is attempted. Never target
   by text, position, or "latest". No optimistic badge: the badge only
   appears when a later relay payload shows the reaction back.
   Relay contract: POST /tapback
     {chatGuid, messageGuid, partIndex, kind, idempotencyKey}
   kind is one of the six standard tapbacks or "remove".
   Node 8 compatible, pure helpers + canvas picker render. */
var KINDS = [
    { kind: 'love', type: 2000, label: 'Love', glyph: '\u2764' },
    { kind: 'like', type: 2001, label: 'Like', glyph: '\u25B2' },
    { kind: 'dislike', type: 2002, label: 'Dislike', glyph: '\u25BC' },
    { kind: 'laugh', type: 2003, label: 'Laugh', glyph: 'Ha' },
    { kind: 'emphasize', type: 2004, label: 'Emphasize', glyph: '!!' },
    { kind: 'question', type: 2005, label: 'Question', glyph: '?' }
];
var KIND_NAMES = KINDS.map(function (k) { return k.kind; }).concat(['remove']);
var DISABLED_TEXT = 'Reactions not enabled yet';

function clean(s) { return String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); }
function validGuid(v, isChat) {
    if (typeof v !== 'string') return false;
    var t = v.trim();
    if (t.length < 8 || t.length > 220) return false;
    if (/[\s\x00-\x1f\x7f]/.test(t)) return false;
    if (isChat) return /^[A-Za-z0-9._+@;:\/-]+$/.test(t);
    /* Message GUID: UUID, optionally part-addressed p:N/UUID. */
    return /^(p:\d+\/)?[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$/.test(t) ||
        /^[A-Za-z0-9._+@;:\/-]+$/.test(t) && t.indexOf('-') > 0;
}
function firstStr(obj, keys) {
    for (var i = 0; i < keys.length; i++) {
        var v = obj && obj[keys[i]];
        if (typeof v === 'string' && v.trim()) return v.trim();
    }
    return null;
}
function partIndexOf(msg) {
    if (!msg) return null;
    var v = msg.partIndex !== undefined ? msg.partIndex : msg.part_index;
    if (v === null || v === undefined || v === '') return null;
    var n = Number(v);
    if (!isFinite(n) || Math.floor(n) !== n || n < 0 || n > 99) return null;
    return n;
}
/* Exact target from a normalized conversation + message, or null. */
function targetFor(conv, msg) {
    var chatGuid = firstStr(conv, ['chatGuid', 'chat_guid', 'guid']) || firstStr(msg, ['chatGuid', 'chat_guid']);
    var chatRef = firstStr(conv, ['chatRef', 'chat_ref']) || firstStr(msg, ['chatRef', 'chat_ref']);
    var messageGuid = firstStr(msg, ['messageGuid', 'message_guid', 'guid']);
    var partIndex = partIndexOf(msg);
    if ((!validGuid(chatGuid, true) && !chatRef) || !validGuid(messageGuid, false) || partIndex === null) return null;
    if (msg && msg.tapback_supported === false) return null;
    return { chatGuid: validGuid(chatGuid, true) ? chatGuid : null, chatRef: chatRef, messageGuid: messageGuid, partIndex: partIndex };
}
/* Relay payload bridge-healthy flag (any of the agreed spellings). */
function bridgeHealthy(data) {
    if (!data || typeof data !== 'object') return false;
    if (data.tapbackBridgeHealthy === true) return true;
    if (data.bridgeHealthy === true) return true;
    if (data.reactionsEnabled === true) return true;
    if (data.tapback && data.tapback.healthy === true) return true;
    if (data.tapbackBridge && data.tapbackBridge.healthy === true) return true;
    return false;
}
function pickerState(conv, msg, healthy, fmtWhen) {
    var target = targetFor(conv, msg);
    var sender = clean(msg && msg.who) || clean(conv && conv.who) || 'Unknown';
    if (msg && msg.from_me) sender = 'You';
    var snippet = clean(msg && msg.what) ||
        (msg && msg.photo_id ? 'Photo' : (msg && msg.video_id ? 'Video' : 'Message'));
    if (snippet.length > 90) snippet = snippet.slice(0, 89) + '\u2026';
    var when = msg && typeof msg.when === 'number' ? msg.when : 0;
    var timeText = '';
    if (when && typeof fmtWhen === 'function') {
        try { timeText = clean(fmtWhen(when)); } catch (e) { timeText = ''; }
    }
    var enabled = !!(healthy && target);
    return {
        enabled: enabled,
        reason: enabled ? '' : DISABLED_TEXT,
        detail: enabled ? '' : (!healthy
            ? 'The relay has not reported the tapback bridge healthy.'
            : 'This message has no exact GUID target in the relay payload.'),
        target: target,
        sender: sender,
        snippet: snippet,
        when: when,
        timeText: timeText,
        kinds: KINDS
    };
}
function makeIdempotencyKey(nowMs, rand) {
    var r = typeof rand === 'number' && isFinite(rand) ? rand : Math.random();
    return 'tb-' + Math.floor(nowMs || Date.now()).toString(36) + '-' +
        Math.floor(Math.abs(r) * 0xffffffff).toString(36);
}
function buildRequest(target, kind, idempotencyKey) {
    if (!target || KIND_NAMES.indexOf(kind) < 0) return null;
    if ((!validGuid(target.chatGuid, true) && !target.chatRef) || !validGuid(target.messageGuid, false)) return null;
    if (typeof target.partIndex !== 'number' || Math.floor(target.partIndex) !== target.partIndex ||
        target.partIndex < 0) return null;
    if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) return null;
    var req = {
        messageGuid: target.messageGuid,
        partIndex: target.partIndex,
        kind: kind,
        idempotencyKey: idempotencyKey.trim()
    };
    if (target.chatRef) req.chatRef = target.chatRef; else req.chatGuid = target.chatGuid;
    return req;
}
/* Picker overlay render. helpers: {txt, rr, btn, disc, iconSlot?}
   btn(id,x,y,w,h,fn) registers a tap target; kind buttons register
   only when enabled. onPick(kind), onClose(), onOpenLink? optional. */
function renderPicker(cv, rect, picker, helpers) {
    var txt = helpers.txt, rr = helpers.rr, btn = helpers.btn;
    var disc = helpers.disc || function (cx, cy, r, c) { cv.circle(cx, cy, r, c); };
    var w = Math.min(560, rect.w - 48);
    var h = picker.enabled ? 268 : 286;
    var x = rect.x + Math.round((rect.w - w) / 2);
    var y = rect.y + Math.max(12, Math.round((rect.h - h) / 2));
    cv.fillRect(rect.x, rect.y, rect.w, rect.h, '#00000088');
    rr(x, y, w, h, 22, '#1c222e');
    if (typeof cv.strokeRoundRect === 'function') cv.strokeRoundRect(x, y, w, h, 22, 1, '#ffffff2e');
    txt('React to message', x + 24, y + 36, 20, '#ffffff', true, 'left');
    txt(picker.sender + (picker.timeText ? '  \u00b7  ' + picker.timeText : ''),
        x + 24, y + 64, 15, '#64d2ff', true, 'left');
    txt(picker.snippet, x + 24, y + 90, 16, '#c9d1d9', false, 'left');
    /* Close */
    disc(x + w - 30, y + 30, 17, '#2a3242');
    txt('\u00d7', x + w - 30, y + 37, 20, '#ffffff', true, 'center');
    if (typeof btn === 'function') btn('tapbackClose', x + w - 52, y + 8, 44, 44, function () {
        if (typeof helpers.onClose === 'function') helpers.onClose();
    });
    /* Six standard tapbacks */
    var slotW = Math.floor((w - 48) / 6);
    var cy = y + 148;
    KINDS.forEach(function (k, i) {
        var cx = x + 24 + slotW * i + Math.floor(slotW / 2);
        disc(cx, cy, 30, picker.enabled ? '#3a3f4a' : '#262c38');
        var drewIcon = false;
        if (typeof helpers.iconSlot === 'function' && typeof cv.image === 'function') {
            var slot = helpers.iconSlot(k);
            if (slot) { cv.image(slot, cx - 19, cy - 19, 38, 38); drewIcon = true; }
        }
        if (!drewIcon) txt(k.glyph, cx, cy + 8, k.glyph.length > 1 ? 17 : 22,
            picker.enabled ? '#ffffff' : '#6e7681', true, 'center');
        txt(k.label, cx, cy + 48, 12, picker.enabled ? '#aeb6c4' : '#5a6270', false, 'center');
        if (picker.enabled && typeof btn === 'function') {
            (function (kind, bx) {
                btn('tapback-' + kind, bx, cy - 34, slotW, 92, function () {
                    if (typeof helpers.onPick === 'function') helpers.onPick(kind);
                });
            })(k.kind, x + 24 + slotW * i);
        }
    });
    var footY = y + h - 24;
    if (picker.enabled) {
        /* Remove reaction */
        rr(x + 24, footY - 22, 168, 36, 18, '#2a3242');
        txt('Remove reaction', x + 24 + 84, footY + 1, 14, '#ffffff', true, 'center');
        if (typeof btn === 'function') btn('tapback-remove', x + 24, footY - 22, 168, 36, function () {
            if (typeof helpers.onPick === 'function') helpers.onPick('remove');
        });
        txt(picker.busy ? 'Sending\u2026' : (picker.error || 'Badge appears when relay shows it back'),
            x + w - 24, footY + 1, 13, picker.error ? '#ff6961' : '#8e96a6', false, 'right');
    } else {
        txt(DISABLED_TEXT, x + w / 2, footY - 16, 16, '#ffd60a', true, 'center');
        txt(picker.detail || '', x + w / 2, footY + 8, 13, '#8e96a6', false, 'center');
    }
    return { x: x, y: y, w: w, h: h };
}
module.exports = {
    KINDS: KINDS, KIND_NAMES: KIND_NAMES, DISABLED_TEXT: DISABLED_TEXT,
    validGuid: validGuid, targetFor: targetFor, bridgeHealthy: bridgeHealthy,
    pickerState: pickerState, makeIdempotencyKey: makeIdempotencyKey,
    buildRequest: buildRequest, renderPicker: renderPicker
};
