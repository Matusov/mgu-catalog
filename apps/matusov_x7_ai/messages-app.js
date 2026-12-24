'use strict';
/* BMW Messages 8.34.0 (Alex Dec 22 2026):
   - Modern BMW glass Background settings (compact card matching approved
     preview): exact order Default, Color, Bamboo X7, Interior, Alpine Mist,
     Open Road, Red Forest, Neon M; smooth artistic M-inspired Color tile
     (light blue -> royal -> magenta/red, more red, no black, no M letter);
     interactive HSV color wheel (tap/drag) left + thin BMW blue Darkness
     and Blur sliders right with live percentage values & live preview.
   - Bundled 6 optimized wallpaper PNGs (480x180 Q256, 8:3 aspect, ~319KB)
     + 6 Settings tile PNGs (156x138 Q256, ~99KB), watermark cropped from
     Interior, decoded via kit/runtime/png.js. Fast cached 3-pass separable
     running-sum box blur runs ONLY on mode/blur change (zero per-frame blur);
     Darkness overlays black at exact slider strength.
   - Persists bgMode, bgColor, bgDarkness, bgBlur in app settings; Default
     mode preserves exact 8.33 look; photos dark (59%) & blurred (30%) by default.
   - Softer glass UI over backgrounds: floating rounded dark-tinted glass
     panels, no harsh white panel borders, low-contrast grey dividers, soft
     selected row fill without outlines, and 3px vertical dark M gradient line
     on the left nav rail right edge.
   - iDrive knob focus toggle: default on open is LEFT list; knob click
     toggles LEFT <-> RIGHT; rotate left moves/anchors list selection without
     breaking touch selection; rotate right scrolls thread; subtle BMW blue
     short underline indicator under Messages title (left) or chat name
     (right), no harsh borders; Back/Home/Settings/Refresh preserved.
   Preserves 8.33.0 group avatars, pane scroll isolation, video fixes, relay
   v20 avatar recovery, Inter fonts, quiet errors, read-only, flush-left nav,
   bold refresh, and 8.30/8.32 photo speed & performance.
   Was BMW Messages 8.33.0 (Alex voice Dec 22 2026):
   1. Group avatar stack: normalize() now preserves c.participants aligned
      with c.participant_avatars; group rows and headers render cluster-style
      stacked mini sub-bubbles (photos when available, initials fallback,
      halo ring) inside the exact r=28 avatar footprint instead of a single
      letter. Fallback parses comma-separated titles if participants omitted.
      avatarPrefetchIds() warms participant avatars; rowRenderCache keys
      include all member avatar versions.
   2. Pane scroll/render isolation: root cause was kit display.js calling
      onScroll(dy) at 14px drag before main.js onTouch consumed list drags
      at 26px, nudging the right pane and queuing a thread fling. Added
      classifyPane() / shouldRouteScrollToThread() so onScroll only moves
      the thread when touch started in 'thread' or pane is null (rotary
      controller). Right pane now uses threadPaneCache sub-recording so
      left-list scrolling replays the identical right-pane recording with
      zero pixel movement and zero bubble/layout recompute.
   3. Video playback fixes: live relay v19 serves distinct frames, but
      main.js requested max=720 (~450KB gz, ~1.17MB raw) over car link,
      let /media poster overwrite v.slot if Play tapped mid-load, marched
      the progress bar on wall-clock even on stalled/null frames, ignored
      parseMediaBody failures silently, used raw setTimeout instead of
      scheduler, and didn't filter BMW invalid speed sentinel 65535. Now:
      VIDEO_FRAME_MAX=480 (~211KB gz, 3.2x faster relay gen), frame-driven
      v.frameT/v.frameCount clock (nextVideoFrameTime clamps slow steps),
      quiet stop after 3 bad frames, scheduler 'videoFrame' timer cancelled
      on pause/close/hide, /media race guard, 65535 invalid sentinel filter.
      Parked gate remains strictly fail-closed (speed===0, fresh <6s).
   4. Relay v20 avatar recovery (Mac mini ~/bmw-msg-relay/relay.py):
      CoreData _EXTERNAL_DATA UUID pointers (0x02+UUID) resolved (+10
      contacts) + read-only iMessage NickNameCache fallback (+6 contacts,
      incl. Mike O'Brien); contacts_sync.json verified names-only.
   5. Typography aligned to exact iOS SF Pro Messages scale (UI_TYPE,
      17pt->22px ratio ~1.294x): registers OFL Inter atlases (msg_med /
      msg_bold) via kit/fonts + kit/pack with Ubuntu kit fallback; rowName
      22px (was 24), rowTime 18px (was 16), title 34px (was 32), seg 17px
      (was 18), chatName 25px (was 26), chatSub 15px (was 16), sep 14px,
      senderName 15px regular (was 16 bold), bubble 22/29px, delivered/
      photoTime 14px semibold, uniform 15px rail labels (was 17/15 jump),
      and cv.textWidth measurement in bubbleSize/photoTime pill.
   Preserves 8.32.0 cleanup & performance (row/bubble caches, consolidated
   scheduler, LRU slot rings, text/width/wrap caches, frame budget guard),
   8.31.0 UI (3-column luminance stepping, quiet errors, All/Groups pill,
   reaction fallback, Attachment suppression, padding/fade/hairline),
   8.30.0 photo gzip speed, 8.29.0 flush-left nav rail + bold refresh icon.
   Was BMW Messages 8.32.0 cleanup & performance (zero visual change from 8.31.0):
   - Changed row/bubble rendering only: compact LRU-capped Recorder
     sub-recordings for list rows (ROW_CACHE_MAX=24) and thread bubbles
     (BUBBLE_CACHE_MAX=64) replayed via cv.append() using a single reused
     scratch Recorder; per-message layout block cache (BLOCK_CACHE_MAX=64)
     avoids recomputing wrap/bubbleSize/extractUrls during scroll.
   - Consolidated timer scheduler (createScheduler): single deadline-driven
     setTimeout covering poll/anim/note/settle/preload/fling. Stops polling,
     animations, and pending timers while MAIN is hidden (onVisible false);
     resumes cleanly when visible again.
   - Text/width/font caches: LRU-capped clean/trunc/wrap/textWidth/fmtWhen
     caches, preallocated TXT_OPTS descriptors, colorFor palette cache, and
     ALPHA_HEX 256-entry lookup table.
   - True LRU slot caches (createSlotLru) preserving exact slot ranges
     (photos 9000..9023, avatars 9100..9111, hi-res media 9210..9217) with
     capped negative/failed entries and record.dropImage() on explicit eviction.
   - Frame budget guard + skip stale (createRenderQueue): skips hidden or
     superseded frames and throttles trailing bursts when last frame exceeds
     budgetMs while guaranteeing the final state renders.
   - Dead code removed: unused bg.js load/decode (bgSlot 8000), unused
     state.weather (and weather from _sig), state.threadOffset, state.error,
     state.lastError, state.status, fmtClock, threadWindow, unused locals.
   Preserves 8.31.0 UI verbatim (3-column luminance stepping #11141a/#191d26/
   #1f2430, rgba(255,255,255,0.08) dividers, active pill rgba(255,255,255,0.12),
   Live/Offline pill, quiet main UI errors, All/Groups segmented pill, empty
   reaction fallback, 16px list bottom padding + fade mask, aligned chat header
   hairline, Attachment bubble suppression, 18px chat bottom padding), 8.30.0
   photo gzip speed, 8.29.0 flush-left nav rail + bold refresh icon, exact hit
   targets, read-only behavior, no fake controls / top clock / unread dots.
   Was 8.31.0 UI refinements (Alex Dec 21 2026, canvas rendering):
   - 3-column luminance stepping: #11141a rail, #191d26 list, #1f2430 chat.
   - Subtle dividers: rgba(255,255,255,0.08) -> #ffffff14 (rail edge,
     list/chat column divider, row hairlines, aligned header hairlines).
   - Active Home/nav pill and selected row tint: rgba(255,255,255,0.12) -> #ffffff1f.
   - Live status: dark rounded pill (#0b0e13 + #ffffff14 stroke) with green dot.
   - All/Groups segmented pill control in list header (#11141a track, #ffffff1f active).
   - Empty reaction preview fallback: 'reacted to a photo'.
   - List bottom padding 16px with vertical fade mask dissolving scrolling rows.
   - Chat header hairline aligned edge-to-edge with list header bottom at HEADER_H.
   - Suppress redundant 'Attachment' text bubble when a photo/video is rendered.
   - Chat bottom padding 18px (16-20px spec).
   - Suppress relay/fetch/photo error banners and text overlays on the main UI:
     log only, subtle Live/Offline rail pill only.
   Preserves 8.30.0 photo speed (binary gzip RGB thumbs/media, newest-first
   prefetch, 3 workers, 24-slot cache, 720->900 upgrade), 8.29.0 flush-left
   nav rail + bold refresh icon, exact hit targets, top status clearance,
   read-only behavior, no fake controls / top clock / unread dots.
   Was 8.30.0 photo speed fix (measured Dec 20 2026, Alex/Muse):
   Relay conversion is fast (thumb cold 0.03-0.32s, cached ~0); transfer
   dominated: /photo 320px base64-in-JSON = 372-478KB each, hi-res /media
   max=900 raw RGBA = 2.2-2.8MB each with 3 sequential preloads after 900ms
   competing with thumbs on car link. Gzip RGB measured ~2-2.3x smaller
   (thumb320 155-199KB, media900 1.0-1.5MB). Now (relay v18 contract with
   full backward fallback):
   - parseMediaBody handles x-media-enc rgb-gz/rgba-gz via guarded
     require('zlib') gunzipSync (gz=1 requested only when zlib is present),
     typed-array stepped RGB->RGBA alpha=255 expansion, exact length checks,
     plus existing raw RGBA and JSON base64 paths.
   - ensurePhoto uses binary /photo?id=N&bin=1&max=256 (+gz) and ensureAvatar
     uses binary /avatar?id=X&bin=1 (+gz), each with one plain JSON fallback
     for older relays. /frame also accepts gz=1.
   - photoPrefetchIds orders selected thread newest-first, then top convs
     newest-first (deduped); thumbs use 3 workers (was 2).
   - Hi-res preload: newest 2 only, delayed 2500ms so thumbs finish first,
     sequential, skipped while viewer open or when thumb failed recently,
     at max=720 (+gz); viewer opens cached 720 instantly and upgrades to
     max=900 in background if zoomed past 1.5x (guarded by viewer/seq).
   - Photo slot ring widened 12 -> 24 (9000..9023; avatars 9100..9111,
     viewer 9200/9201, media cache 9210..9217 unchanged).
   Was 8.29.0 flush-left nav + refresh icon (Alex Dec 20 2026:
   "Messages nav still not all the way left. And update refresh icon").
   Kit patch fixes Display._place() checking fill() before this.place was
   assigned (first placement left touchX null, pushing rail to x=100 /
   ~108 device px). App also forces railX=0, left=railW as defense in
   depth (top/bottom/right from FS.area, nav touch targets start at x=0).
   Refresh icon upgraded to bold ~296 deg arc (r 10.6..15.0, stroke 4.4)
   with filled triangular arrowhead at top-right pointing clockwise
   (cv.triangle when present, kit Recorder cv.quad fallback).
   Was 8.28.0 alignment + media speed (Alex Dec 19 2026 car
   photo: not aligned, red text, title clipped at top, rail text only;
   zoom works, high-res photo long delay). App sits under the BMW
   status bar (kit chrome clears the whole strip, HMI title/status/
   clock show fully) and flush left (rail at x 0, FS.area x=0). Nav
   rail icons + text (vector line/arc icons, car font has no glyphs).
   Theme forced neutral: every red kit field (accent/sel/crit/bar/
   stripes/ramps) overridden, not just sel. Hi-res: selected thread
   media preloaded in background into cached slots (9210..9217), tap
   opens cached hi-res instantly; fetch is binary RGBA (relay v17
   ?bin=1, JSON fallback for older relay) instead of base64-in-JSON
   (~3.2MB -> 2.4MB at 900px, no JSON/base64 parse on car).
   Was 8.27.0 nav + zoom (Alex Dec 19 2026: remove stock
   left arrow, working Home Back Settings nav, pinch zoom photos, remove
   red/orange knob focus border). Kit fork (patches/bmw-messages-kit.patch): fill+hmi:false covers the
   stock back arrow, left rail Home Back Settings Refresh; rail taps
   need mgu-render-id7-touch, without it rail shifts right of x84.
   Pinch via mgu-render X_FINGERS where that renderer draws the app;
   idrive7-renderd is single finger, double-tap/pan/+/- always work.
   Was 8.25.0 media + fluidity (Alex Dec 19 2026: photos not
   enlarging, videos not displaying/playing; more fluid/smooth/animation).
   Root causes fixed: thread never fetched video posters (photo_id only);
   viewer discarded the cached thumbnail and blocked on a 1100px re-fetch
   with no retry; viewer Close/Play lost hit-testing to underlying
   row/media buttons (kit find = first match); speed parser missed
   speedVehicleCentreOfGravity so parked gate always blocked; frame-play
   overlapped requests and never reset at end. Now: video posters in
   thread, instant enlarged thumbnail then hi-res swap + Retry, viewer
   owns all buttons while open, correct speed field, sequential
   wall-clock frame play with progress/replay, relay v15 (poster route,
   media cache, 900px viewer, 720px frames, duration, mime fallback).
   Fluidity: one bounded ~30fps animator only while animating: viewer
   zoom from tapped thumb + close reverse, selection pill morph, thread
   slide/fade on select and new message, photo fade-in, scrollbar fade,
   swipe reveal slide, list/thread inertia with cancel on touch.
   Partially visible bubbles now draw clipped instead of vanishing, and
   their media/link buttons register on the clipped rect.
   Was 8.24.1 photo thumbnail retry (Alex Dec 17 night photo:
   DnA photo stuck on grey Photo placeholder). ensurePhoto cached a
   failed fetch as {none:true} forever, so one transient failure
   (relay restart, network) placeholdered that photo for the whole
   session. Now failures carry a timestamp and retry after 20s,
   same as avatars; prefetch includes failed ids again. Photo/media
   fetches also get real timeouts (10s/20s, was 3s for everything:
   one slow sips/Funnel call pinned the placeholder).
   Was 8.24.0 tap photo fullscreen, video parked frame-play, link sheet. Was 8.23.2 - old Precision chat randomly popping selected
   fix Dec 17 2026 (Alex photo): row buttons close over conversation
   OBJECTS from the draw that registered them; every 5s poll replaces
   state.conversations with fresh objects, and an unchanged-data poll
   suppresses the redraw, so buttons keep stale closures. Tap then did
   conversations.indexOf(staleObject) = -1 and select(-1) wrapped modulo
   to the LAST (oldest) chat, the Dec 15 Precision photo thread. Now
   selection is by conversation id end to end: row button, hideChat,
   poll keepSelection (missing/hidden selected falls to first visible,
   never the same-index neighbour), photo/avatar prefetch. select()
   ignores out-of-range instead of wrapping.
   Was 8.23.1 - 2nd left item tap jump fix Dec 17 2026
   (Alex: clicking 2nd item sometimes jumps to another message):
   thread looked up by selectedId, not full-list index into the
   hidden-filtered list (any hidden chat shifted thread by one);
   row select bound to touch-down row id, release drift or a poll
   reorder under the finger cannot select a different row; list
   scroll anchored to first visible chat across poll reorders.
   Was 8.23.0 - B minimal black iOS polish (Alex pick Dec 17
   2026): pure black, no wallpaper/panels, hairline divider, timestamp
   separators instead of in-bubble times (never overlaps text), Expand
   button removed. Preserves 8.22 photo crop/caption + tap fixes.
   Was 8.22.1 - left list tap fix Dec 17 2026 (Alex: clicking
   a name sometimes skips down): tap never scroll-anchors, drag
   threshold 14 -> 26px, row tap suppressed after a drag so release
   over the next row cannot select it. 8.22.0 - Dec 17 2026 car photo fixes: timestamp never
   overlaps text (bubble reserves its width, own line when capped),
   photo aspect-cropped rounded fill-width with caption as its own
   bubble below, background darkened much more + panels more opaque
   (8.21 bg still read bright/busy in car). Was 8.21 scaled-up dark glass (Alex: 4 people
   left instead of 5, bigger text/bubbles/avatar/header both panes,
   darker smoother dithered background, no banding around the image).
   Contact photo avatars: relay avatar_id (null for groups/no photo),
   /avatar 96x96 circle-alpha RGBA in slots 9100..9111, initials fallback.
   Read-only split view from Mac mini relay. Native kit page 1600x520 logical;
   content inside FS.area (BMW keeps top strip + left back column, kit docs
   kit/runtime/fullscreen.js). Background painted edge to edge incl. cv.extra.
   No glyph icons (car font lacks them: showed ?), text labels only.
   No fake controls. Real controls: filters, tap rows, drag thread,
   brief iOS scrollbar, list drag scroll, Expand/Split. Borderless tonal dark glass, no strokes.
   No bottom nav bar (removed 8.10 per Alex).
   OPEN expands/collapses the thread. Token paired on home LAN, stored in
   app settings, never in repo. Public HTTPS first, LAN fallback. */
const fs = require('fs');
const pathMod = require('path');
const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
const bgTheme = require('./messages-bg-theme');
const reactionIcons = require('./reaction-icons');
const tapback = require('./tapback');
let bgImages = {};
try { bgImages = require('./bg-images') || {}; } catch (e) { bgImages = {}; }
let bgJpeg = null;
try { bgJpeg = require('./bg-jpeg'); } catch (e) { bgJpeg = null; }
let zlibMod = null;
try { zlibMod = require('zlib'); } catch (e) { zlibMod = null; }
function hasGzip(z) {
    const mod = z === undefined ? zlibMod : z;
    return !!(mod && typeof mod.gunzipSync === 'function');
}
function gzParam(z) { return hasGzip(z) ? '&gz=1' : ''; }
const PHOTO_SLOT_BASE = 9000;
const PHOTO_RING_SIZE = 24;
const AVATAR_SLOT_BASE = 9100;
const AVATAR_RING_SIZE = 12;
const MEDIA_SLOT_BASE = 9210;
const MEDIA_RING_SIZE = 8;
const PHOTO_NEG_CAP = 48;
const AVATAR_NEG_CAP = 32;
const MEDIA_NEG_CAP = 24;
const CLEAN_CACHE_MAX = 256;
const TEXT_WIDTH_CACHE_MAX = 512;
const TRUNC_CACHE_MAX = 128;
const WRAP_CACHE_MAX = 128;
const FMT_WHEN_CACHE_MAX = 128;
const ROW_CACHE_MAX = 24;
const BUBBLE_CACHE_MAX = 64;
const BLOCK_CACHE_MAX = 64;
const THREAD_PANE_CACHE_MAX = 12;
const FRAME_BUDGET_MS = 16;
const POLL_INTERVAL_MS = 5000;
const MEDIA_PRELOAD_LIMIT = 2;
const MEDIA_PRELOAD_DELAY_MS = 2500;
const VIDEO_FRAME_MAX = 480;
const VIDEO_MIN_STEP_SEC = 0.2;
const VIDEO_MAX_STEP_SEC = 0.5;
const VIDEO_MAX_CONSEC_FAILS = 3;
const ALPHA_HEX = (function () {
    const t = new Array(256);
    for (let i = 0; i < 256; i++) t[i] = ('0' + i.toString(16)).slice(-2);
    return t;
})();
function makeTxtOpts(regName, boldName) {
    const r = regName || 'label';
    const b = boldName || 'bold';
    return {
        label: {
            left: { font: r, literal: true, align: 'left' },
            center: { font: r, literal: true, align: 'center' },
            right: { font: r, literal: true, align: 'right' }
        },
        bold: {
            left: { font: b, literal: true, align: 'left' },
            center: { font: b, literal: true, align: 'center' },
            right: { font: b, literal: true, align: 'right' }
        }
    };
}
const TXT_OPTS = makeTxtOpts('label', 'bold');
// Generic O(1) Map-backed LRU cache with hit/miss/eviction metrics.
function createLruMap(maxSize, onEvict) {
    const cap = Math.max(1, maxSize || 64);
    const map = new Map();
    let hits = 0, misses = 0, evictions = 0;
    return {
        get: function (key) {
            if (!map.has(key)) { misses++; return undefined; }
            const val = map.get(key);
            map.delete(key);
            map.set(key, val);
            hits++;
            return val;
        },
        peek: function (key) { return map.get(key); },
        has: function (key) { return map.has(key); },
        set: function (key, val) {
            if (map.has(key)) {
                map.delete(key);
            } else if (map.size >= cap) {
                const oldestKey = map.keys().next().value;
                const oldestVal = map.get(oldestKey);
                map.delete(oldestKey);
                evictions++;
                if (onEvict) onEvict(oldestKey, oldestVal);
            }
            map.set(key, val);
            return val;
        },
        delete: function (key) {
            if (!map.has(key)) return false;
            const val = map.get(key);
            map.delete(key);
            if (onEvict) onEvict(key, val);
            return true;
        },
        clear: function () {
            if (onEvict) map.forEach(function (v, k) { onEvict(k, v); });
            map.clear();
        },
        size: function () { return map.size; },
        stats: function () { return { size: map.size, cap: cap, hits: hits, misses: misses, evictions: evictions }; }
    };
}
// True LRU slot ring with separate capped negative/failed entry map.
// Preserves fixed slot ranges (photos 9000..9023, avatars 9100..9111,
// hi-res media 9210..9217) while preventing FIFO thrash & unbounded failures.
function createSlotLru(slotBase, ringSize, maxNegEntries, onEvictSlot) {
    const cap = Math.max(1, ringSize || 1);
    const negCap = Math.max(1, maxNegEntries || 16);
    const entries = new Map(); // id -> entry (LRU order)
    const neg = new Map();     // id -> { none: true, at } (LRU order)
    const slotOwners = Object.create(null); // slot -> id
    const freeSlots = [];
    for (let i = cap - 1; i >= 0; i--) freeSlots.push(slotBase + i);
    let hits = 0, misses = 0, evictions = 0, negEvictions = 0;
    function touch(id) {
        if (!entries.has(id)) return undefined;
        const val = entries.get(id);
        entries.delete(id);
        entries.set(id, val);
        return val;
    }
    return {
        get: function (id) {
            const e = touch(id);
            if (e) { hits++; return e; }
            const n = neg.get(id);
            if (n) {
                neg.delete(id);
                neg.set(id, n);
                hits++;
                return n;
            }
            misses++;
            return undefined;
        },
        peek: function (id) { return entries.get(id) || neg.get(id); },
        has: function (id) { return entries.has(id) || neg.has(id); },
        allocate: function (id) {
            neg.delete(id);
            const cur = entries.get(id);
            if (cur && cur.slot != null) {
                entries.delete(id);
                return { slot: cur.slot, evictedId: null };
            }
            if (freeSlots.length) {
                const free = freeSlots.pop();
                slotOwners[free] = id;
                return { slot: free, evictedId: null };
            }
            const oldestId = entries.keys().next().value;
            const oldest = entries.get(oldestId);
            const slot = oldest ? oldest.slot : slotBase;
            entries.delete(oldestId);
            if (slotOwners[slot] === oldestId) delete slotOwners[slot];
            slotOwners[slot] = id;
            evictions++;
            return { slot: slot, evictedId: oldestId };
        },
        put: function (id, slot, meta) {
            neg.delete(id);
            const entry = Object.assign({ slot: slot }, meta);
            entries.delete(id);
            entries.set(id, entry);
            slotOwners[slot] = id;
            return entry;
        },
        setNone: function (id, at) {
            const cur = entries.get(id);
            if (cur) {
                const s = cur.slot;
                entries.delete(id);
                if (slotOwners[s] === id) {
                    delete slotOwners[s];
                    freeSlots.push(s);
                    if (onEvictSlot) onEvictSlot(s, id);
                }
            }
            if (neg.has(id)) {
                neg.delete(id);
            } else if (neg.size >= negCap) {
                const oldestNeg = neg.keys().next().value;
                neg.delete(oldestNeg);
                negEvictions++;
            }
            const entry = { none: true, at: at == null ? Date.now() : at };
            neg.set(id, entry);
            return entry;
        },
        delete: function (id) {
            neg.delete(id);
            const cur = entries.get(id);
            if (!cur) return false;
            const s = cur.slot;
            entries.delete(id);
            if (slotOwners[s] === id) {
                delete slotOwners[s];
                freeSlots.push(s);
                if (onEvictSlot) onEvictSlot(s, id);
            }
            return true;
        },
        clear: function () {
            entries.forEach(function (cur, id) {
                if (onEvictSlot && cur.slot != null) onEvictSlot(cur.slot, id);
            });
            entries.clear();
            neg.clear();
            Object.keys(slotOwners).forEach(function (k) { delete slotOwners[k]; });
            freeSlots.length = 0;
            for (let i = cap - 1; i >= 0; i--) freeSlots.push(slotBase + i);
        },
        slotRange: function () { return [slotBase, slotBase + cap - 1]; },
        stats: function () {
            return {
                active: entries.size, cap: cap, neg: neg.size, negCap: negCap,
                hits: hits, misses: misses, evictions: evictions, negEvictions: negEvictions
            };
        }
    };
}
// Consolidated single-handle deadline scheduler: replaces separate
// setInterval/setTimeout timers with ONE timer waking at the earliest task.
function createScheduler(opts) {
    const o = opts || {};
    const nowFn = o.now || function () { return Date.now(); };
    const setT = o.setTimeout || function (fn, ms) { return setTimeout(fn, ms); };
    const clearT = o.clearTimeout || function (id) { clearTimeout(id); };
    const tasks = new Map(); // name -> { at, fn, intervalMs, pauseWhenHidden }
    let timer = null;
    let paused = false;
    function clearHandle() {
        if (timer !== null) { clearT(timer); timer = null; }
    }
    function arm() {
        clearHandle();
        if (paused) return;
        let nextAt = Infinity;
        tasks.forEach(function (t) { if (t.at < nextAt) nextAt = t.at; });
        if (nextAt === Infinity) return;
        const wait = Math.max(0, nextAt - nowFn());
        timer = setT(onTick, wait);
    }
    function onTick() {
        timer = null;
        if (paused) return;
        const now = nowFn();
        const due = [];
        tasks.forEach(function (t, name) {
            if (t.at <= now) due.push([name, t]);
        });
        due.forEach(function (pair) {
            const name = pair[0], t = pair[1];
            if (tasks.get(name) !== t) return;
            if (t.intervalMs > 0) {
                t.at = now + t.intervalMs;
            } else {
                tasks.delete(name);
            }
            try { t.fn(now); } catch (e) {}
        });
        arm();
    }
    return {
        setTimeout: function (name, fn, ms, pauseWhenHidden) {
            tasks.set(name, {
                at: nowFn() + Math.max(0, ms || 0),
                fn: fn,
                intervalMs: 0,
                pauseWhenHidden: pauseWhenHidden !== false
            });
            arm();
        },
        setInterval: function (name, fn, ms, delayFirstMs, pauseWhenHidden) {
            const iv = Math.max(1, ms || 1);
            tasks.set(name, {
                at: nowFn() + Math.max(0, delayFirstMs == null ? iv : delayFirstMs),
                fn: fn,
                intervalMs: iv,
                pauseWhenHidden: pauseWhenHidden !== false
            });
            arm();
        },
        cancel: function (name) {
            if (tasks.delete(name)) arm();
        },
        has: function (name) { return tasks.has(name); },
        pause: function () {
            paused = true;
            clearHandle();
            tasks.forEach(function (t, name) {
                if (t.pauseWhenHidden && t.intervalMs === 0) tasks.delete(name);
            });
        },
        resume: function () {
            paused = false;
            arm();
        },
        stopAll: function () {
            tasks.clear();
            clearHandle();
        },
        activeTimers: function () { return timer === null ? 0 : 1; },
        taskCount: function () { return tasks.size; },
        taskNames: function () { return Array.from(tasks.keys()); }
    };
}
const UI_THEME = {
    railBg: '#11141a',
    listBg: '#191d26',
    chatBg: '#1f2430',
    divider: '#ffffff14',       // rgba(255,255,255,0.08)
    activePill: '#ffffff1f',    // rgba(255,255,255,0.12)
    livePillBg: '#0b0e13',
    liveDot: '#30d158',
    offlineDot: '#ffd60a',
    incomingBubble: '#2c3342',
    outgoingBubble: '#0a6ee6',
    controlFill: '#2c3342'
};
const UI_TYPE = {
    title: { size: 34, bold: true },              // iOS Large Title 34pt Bold
    seg: { size: 17, activeBold: true },          // iOS Segmented 13pt Semibold/Medium
    rowName: { size: 22, bold: true },            // iOS Headline 17pt Semibold
    rowTime: { size: 18, bold: false },           // iOS Subheadline 14-15pt Regular
    rowPreview: { size: 19, bold: false },        // iOS Subheadline 15pt Regular
    chatName: { size: 25, bold: true },           // iOS Split/CarPlay header ~19pt Semibold
    chatSub: { size: 15, bold: false },           // iOS Caption 1 11.5pt Regular
    sep: { size: 14, bold: true },                // iOS Caption 2 11pt Medium/Semibold
    senderName: { size: 15, bold: false },        // iOS Caption 1 11.5pt Regular
    bubble: { size: 22, lineH: 29, bold: false }, // iOS Body 17pt Regular (17*1.294=22)
    delivered: { size: 14, bold: true },          // iOS Caption 2 11pt Semibold
    photoTime: { size: 14, bold: true },          // iOS Caption 2 11pt Medium/Semibold
    railLabel: { size: 15 }                       // Uniform tab/rail label
};
const HEADER_H = 100;
const LIST_BOTTOM_PAD = 16;
const LIST_FADE_H = 24;
const CHAT_BOTTOM_PAD = 18;
function relayPillState(relayOk) {
    return relayOk
        ? { label: 'Live', dot: UI_THEME.liveDot, width: 70, fontSize: 14 }
        : { label: 'Offline', dot: UI_THEME.offlineDot, width: 78, fontSize: 13 };
}
function emptyStateText() {
    return { text: 'Loading your messages...', color: '#e6ecf8' };
}
const RELAY_LAN = 'http://192.168.1.177:8791';
const RELAY_FUNNEL = 'https://alexs-mac-mini.tail079e4.ts.net/bmwmsg';

function relayLookup(host, options, cb) {
    if (typeof options === 'function') { cb = options; options = {}; }
    if (net.isIP(host)) return cb(null, host, net.isIP(host));
    let servers = [];
    try {
        const lease = JSON.parse(fs.readFileSync('/run/mgu-uplink/lease.json', 'utf8'));
        servers = (lease.dns || []).filter(function (x) { return net.isIPv4(x); });
    } catch (e) {}
    if (!servers.length) return dns.lookup(host, { family: 4 }, cb);
    const r = new dns.Resolver();
    r.setServers(servers);
    r.resolve4(host, function (err, addrs) {
        if (err || !addrs || !addrs.length) return cb(err || new Error('no address for ' + host));
        cb(null, addrs[0], 4);
    });
}
function relayGet(base, path, token, timeoutMs, maxBytes) {
    return new Promise(function (resolve, reject) {
        const m = /^(https?):\/\/([^\/:?#]+)(?::(\d+))?([^?#]*)(?:\?([^#]*))?/.exec(base + path);
        if (!m) return reject(new Error('bad relay address'));
        const isHttps = m[1] === 'https';
        const lib = isHttps ? https : http;
        const req = lib.request({
            method: 'GET', host: m[2], port: Number(m[3]) || (isHttps ? 443 : 80),
            path: (m[4] || '/') + (m[5] ? '?' + m[5] : ''), lookup: relayLookup,
            headers: token ? { Authorization: 'Bearer ' + token } : {}
        }, function (res) {
            let buf = '';
            res.setEncoding('utf8');
            res.on('data', function (d) { buf += d; if (buf.length > (maxBytes || 1048576)) req.abort(); });
            res.on('end', function () {
                let v = null;
                try { v = JSON.parse(buf); } catch (e) {}
                if (res.statusCode >= 200 && res.statusCode < 300 && v) resolve(v);
                else reject(new Error('HTTP ' + res.statusCode));
            });
        });
        const tmo = timeoutMs || 8000;
        req.setTimeout(tmo, function () { req.abort(); reject(new Error('timeout ' + Math.round(tmo / 1000) + 's')); });
        req.on('error', reject);
        req.end();
    });
}

/* Tapback POST (0.6.5): JSON body, bearer token, same endpoint order
   as GETs. Only ever called with a validated exact-GUID request. */
function relayPost(base, path, token, body, timeoutMs) {
    return new Promise(function (resolve, reject) {
        const m = /^(https?):\/\/([^\/:?#]+)(?::(\d+))?([^?#]*)(?:\?([^#]*))?/.exec(base + path);
        if (!m) return reject(new Error('bad relay address'));
        const isHttps = m[1] === 'https';
        const lib = isHttps ? https : http;
        const payload = JSON.stringify(body || {});
        const req = lib.request({
            method: 'POST', host: m[2], port: Number(m[3]) || (isHttps ? 443 : 80),
            path: (m[4] || '/') + (m[5] ? '?' + m[5] : ''), lookup: relayLookup,
            headers: Object.assign({ 'Content-Type': 'application/json',
                'Content-Length': Buffer.byteLength(payload) },
                token ? { Authorization: 'Bearer ' + token } : {})
        }, function (res) {
            let buf = '';
            res.setEncoding('utf8');
            res.on('data', function (d) { buf += d; if (buf.length > 65536) req.abort(); });
            res.on('end', function () {
                let v = null;
                try { v = JSON.parse(buf); } catch (e) {}
                if (res.statusCode >= 200 && res.statusCode < 300) resolve(v || { ok: true });
                else reject(new Error('HTTP ' + res.statusCode));
            });
        });
        const tmo = timeoutMs || 8000;
        req.setTimeout(tmo, function () { req.abort(); reject(new Error('timeout ' + Math.round(tmo / 1000) + 's')); });
        req.on('error', reject);
        req.end(payload);
    });
}

// Binary media fetch (8.28 / 8.30): relay v18 ?bin=1&gz=1 returns
// gzip RGB (x-media-enc=rgb-gz) or gzip RGBA (rgba-gz); v17 returns raw
// RGBA with x-media-w/h/kind/duration headers; older relays ignore bin/gz
// and return JSON base64. parseMediaBody accepts all four forms, so the
// car update never depends on the relay update landing first.
function relayGetBinary(base, path, token, timeoutMs, maxBytes) {
    return new Promise(function (resolve, reject) {
        const m = /^(https?):\/\/([^\/:?#]+)(?::(\d+))?([^?#]*)(?:\?([^#]*))?/.exec(base + path);
        if (!m) return reject(new Error('bad relay address'));
        const isHttps = m[1] === 'https';
        const lib = isHttps ? https : http;
        const req = lib.request({
            method: 'GET', host: m[2], port: Number(m[3]) || (isHttps ? 443 : 80),
            path: (m[4] || '/') + (m[5] ? '?' + m[5] : ''), lookup: relayLookup,
            headers: token ? { Authorization: 'Bearer ' + token } : {}
        }, function (res) {
            const chunks = []; let total = 0;
            res.on('data', function (d) {
                total += d.length;
                if (total > (maxBytes || 16777216)) { req.abort(); return; }
                chunks.push(d);
            });
            res.on('end', function () {
                if (res.statusCode >= 200 && res.statusCode < 300)
                    resolve({ buf: Buffer.concat(chunks), headers: res.headers || {} });
                else reject(new Error('HTTP ' + res.statusCode));
            });
        });
        const tmo = timeoutMs || 15000;
        req.setTimeout(tmo, function () { req.abort(); reject(new Error('timeout ' + Math.round(tmo / 1000) + 's')); });
        req.on('error', reject);
        req.end();
    });
}
function expandRgbToRgba(rgb, pixelCount) {
    if (!rgb || rgb.length !== pixelCount * 3) return null;
    const rgba = Buffer.allocUnsafe(pixelCount * 4);
    for (let si = 0, di = 0, len = rgb.length; si < len; si += 3, di += 4) {
        rgba[di] = rgb[si];
        rgba[di + 1] = rgb[si + 1];
        rgba[di + 2] = rgb[si + 2];
        rgba[di + 3] = 255;
    }
    return rgba;
}
function validDim(n) { return typeof n === 'number' && isFinite(n) && n > 0 && Math.floor(n) === n; }
function parseMediaBody(buf, headers) {
    if (!buf || !buf.length) return null;
    const h = headers || {};
    const enc = String(h['x-media-enc'] || '').toLowerCase();
    if (!enc && buf[0] === 123) { // '{' JSON fallback (relay < v17)
        let v = null;
        try { v = JSON.parse(buf.toString('utf8')); } catch (e) {}
        if (!v || !v.img || !validDim(v.w) || !validDim(v.h)) return null;
        const rgba = Buffer.from(v.img, 'base64');
        if (rgba.length !== v.w * v.h * 4) return null;
        return { w: v.w, h: v.h, rgba: rgba, kind: v.kind || null,
                 duration: v.duration || null, binary: false };
    }
    const w = Number(h['x-media-w']), hh = Number(h['x-media-h']);
    if (!validDim(w) || !validDim(hh)) return null;
    const px = w * hh;
    const kind = h['x-media-kind'] || null;
    const duration = Number(h['x-media-duration']) || null;
    if (enc === 'rgb-gz') {
        if (!hasGzip()) return null;
        let raw = null;
        try { raw = zlibMod.gunzipSync(buf); } catch (e) { return null; }
        const rgba = expandRgbToRgba(raw, px);
        if (!rgba) return null;
        return { w: w, h: hh, rgba: rgba, kind: kind, duration: duration, binary: true, enc: 'rgb-gz' };
    }
    if (enc === 'rgba-gz') {
        if (!hasGzip()) return null;
        let raw = null;
        try { raw = zlibMod.gunzipSync(buf); } catch (e) { return null; }
        if (!raw || raw.length !== px * 4) return null;
        return { w: w, h: hh, rgba: raw, kind: kind, duration: duration, binary: true, enc: 'rgba-gz' };
    }
    if (enc && enc !== 'rgba') return null;
    if (buf.length !== px * 4) return null;
    return { w: w, h: hh, rgba: buf, kind: kind, duration: duration, binary: true, enc: 'rgba' };
}

/* ---- pure helpers (tested locally) ---- */
// Car font: Latin-1 + a little punctuation. Emoji/symbols become nothing,
// never a ? glyph. Accents kept (Latin-1 range).
const cleanCache = createLruMap(CLEAN_CACHE_MAX);
function clean(s) {
    const raw = String(s == null ? '' : s);
    if (raw.length <= 240) {
        const hit = cleanCache.get(raw);
        if (hit !== undefined) return hit;
    }
    let out = '';
    for (let i = 0; i < raw.length; i++) {
        const c = raw.charCodeAt(i);
        if (c === 9 || c === 10 || c === 13) out += ' ';
        else if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa1 && c <= 0xff)) out += raw[i];
        else if (c === 0x2019 || c === 0x2018) out += "'";
        else if (c === 0x201c || c === 0x201d) out += '"';
        else if (c === 0x2013 || c === 0x2014) out += '-';
        else if (c === 0x2026) out += '...';
        // surrogate pairs / emoji / other scripts: dropped
    }
    const res = out.replace(/\s+/g, ' ').trim();
    if (raw.length <= 240) cleanCache.set(raw, res);
    return res;
}
const truncCache = createLruMap(TRUNC_CACHE_MAX);
function trunc(s, max) {
    const cs = clean(s);
    if (cs.length <= max) return cs;
    const key = max + '|' + cs;
    const hit = truncCache.get(key);
    if (hit !== undefined) return hit;
    const res = cs.slice(0, Math.max(0, max - 3)).trim() + '...';
    if (cs.length <= 240) truncCache.set(key, res);
    return res;
}
const wrapCache = createLruMap(WRAP_CACHE_MAX);
function wrap(s, width, maxLines) {
    const text = clean(s) || '[emoji or attachment]';
    const key = width + '|' + (maxLines || 0) + '|' + text;
    if (text.length <= 400) {
        const hit = wrapCache.get(key);
        if (hit !== undefined) return hit.slice();
    }
    const words = text.split(' ').filter(Boolean);
    const lines = [];
    let cur = '';
    words.forEach(function (w) {
        while (w.length > width) {
            if (cur) { lines.push(cur); cur = ''; }
            lines.push(w.slice(0, width));
            w = w.slice(width);
        }
        if (!cur) cur = w;
        else if ((cur + ' ' + w).length <= width) cur += ' ' + w;
        else { lines.push(cur); cur = w; }
    });
    if (cur) lines.push(cur);
    let out = lines.length ? lines : [''];
    if (maxLines && out.length > maxLines) {
        const cut = out.slice(0, maxLines);
        cut[maxLines - 1] = trunc(cut[maxLines - 1] + ' ...', width);
        out = cut;
    }
    if (text.length <= 400) wrapCache.set(key, out);
    return out.slice();
}
// Eastern Time 12h (Alex Dec 16: list showed 16:07, car 3:30 PM).
// Car JS timezone is not Eastern, so convert from epoch with US DST rules:
// EDT (UTC-4) 2nd Sun Mar 07:00 UTC to 1st Sun Nov 06:00 UTC, else EST (UTC-5).
function easternParts(epoch) {
    const y = new Date(epoch * 1000).getUTCFullYear();
    const nthSun = function (month, n, hourUtc) {
        const first = Date.UTC(y, month, 1, hourUtc);
        const dow = new Date(first).getUTCDay();
        return first + ((7 - dow) % 7 + (n - 1) * 7) * 86400000;
    };
    const dst = epoch * 1000 >= nthSun(2, 2, 7) && epoch * 1000 < nthSun(10, 1, 6);
    return new Date(epoch * 1000 - (dst ? 4 : 5) * 3600000);
}
const fmtWhenCache = createLruMap(FMT_WHEN_CACHE_MAX);
function easternDayKey(d) {
    return d.getUTCFullYear() + '-' + d.getUTCMonth() + '-' + d.getUTCDate();
}
function fmtWhen(epoch, nowMs) {
    if (!epoch) return '';
    const now = easternParts(Math.floor((nowMs || Date.now()) / 1000));
    const nowDay = easternDayKey(now);
    const key = epoch + '|' + nowDay;
    const hit = fmtWhenCache.get(key);
    if (hit !== undefined) return hit;
    const d = easternParts(epoch);
    let h = d.getUTCHours();
    const ap = h >= 12 ? 'PM' : 'AM';
    h = h % 12 || 12;
    const hm = h + ':' + ('0' + d.getUTCMinutes()).slice(-2) + ' ' + ap;
    const dDay = easternDayKey(d);
    let res;
    if (dDay === nowDay) res = hm;
    else {
        const yest = new Date(now.getTime() - 86400000);
        if (dDay === easternDayKey(yest)) res = 'Yesterday ' + hm;
        else res = (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + ' ' + hm;
    }
    fmtWhenCache.set(key, res);
    return res;
}
// B design: centered timestamp separator at each Eastern day change
// (and before the first message), iOS style. No in-bubble times, so a
// timestamp can never overlap message text (Survivor bug, 8.22).
function needsTimeSeparator(prevWhen, when) {
    if (!when) return false;
    if (!prevWhen) return true;
    return easternDayKey(easternParts(prevWhen)) !== easternDayKey(easternParts(when));
}
// Empty reaction preview fallback (8.31.0): emoji-stripped or photo tapbacks
// arrive from the relay as 'Liked ""', 'Loved ""', 'Reacted to ""', 'Reacted to',
// etc. Map those empty reaction strings to 'reacted to a photo'.
function normalizeReactionPreview(s, lastMsg) {
    const t = clean(s);
    const verb = '(?:reacted(?:\\s+to)?|liked|loved|disliked|laughed\\s+at|emphasized|questioned)';
    const emptyTarget = '(?:"\\s*"|\'\\s*\'|\\[\\s*\\]|\\(?\\s*attachment\\s*\\)?)';
    const bareIncomplete = '(?:reacted(?:\\s+to(?:\\s+an?)?)?|laughed\\s+at|(?:liked|loved|disliked|emphasized|questioned)\\s+(?:to|at|an?))';
    const emptyReactionRe = new RegExp('^' + verb + '\\s*' + emptyTarget + '\\s*$', 'i');
    const bareIncompleteRe = new RegExp('^' + bareIncomplete + '\\s*$', 'i');
    if (emptyReactionRe.test(t) || bareIncompleteRe.test(t)) return 'reacted to a photo';
    const colonPrefRe = new RegExp('^([^:]{1,32}:\\s*)(?:' + verb + '\\s*' + emptyTarget + '|' + bareIncomplete + ')\\s*$', 'i');
    const mc = colonPrefRe.exec(t);
    if (mc) return mc[1] + 'reacted to a photo';
    const wordPrefRe = new RegExp('^([A-Za-z][^\\n]{0,28}?\\s+)(?:' + verb + '\\s*' + emptyTarget + '|' + bareIncomplete + ')\\s*$', 'i');
    const mw = wordPrefRe.exec(t);
    if (mw) return mw[1] + 'reacted to a photo';
    if (!t && lastMsg) {
        if (lastMsg.reaction || lastMsg.is_reaction || lastMsg.associated_message_type) return 'reacted to a photo';
        if (lastMsg.photo_id) return 'Photo';
        if (lastMsg.video_id) return 'Video';
    }
    return t;
}
// Suppress redundant 'Attachment' / placeholder text bubbles when a photo or
// video is rendered (8.31.0). Real captions still render below the media.
function isPlaceholderMediaCaption(text) {
    const t = clean(text).toLowerCase();
    if (!t) return true;
    return /^(?:photo|video|image|attachment|media|\[?emoji or attachment\]?|\[?attachment\]?|\d+\s*(?:photos?|images?|attachments?|videos?))$/.test(t);
}
function shouldShowCaptionBubble(m) {
    if (!m) return false;
    if (!m.photo_id && !m.video_id) return true;
    return !isPlaceholderMediaCaption(m.what);
}

let reactionIconBuffers = null;
function decodeReactionIcons() {
    if (reactionIconBuffers) return reactionIconBuffers;
    reactionIconBuffers = {};
    try {
        const zlib = require('zlib');
        Object.keys(reactionIcons).forEach(function (type) {
            const rgba = zlib.gunzipSync(Buffer.from(reactionIcons[type], 'base64'));
            if (rgba.length === 40 * 40 * 4) reactionIconBuffers[type] = rgba;
        });
    } catch (e) {}
    return reactionIconBuffers;
}
function normalizeReactions(list) {
    if (!Array.isArray(list)) return [];
    return list.slice(0, 24).map(function (r) {
        return { who: clean(r && r.who) || 'Someone', from_me: !!(r && r.from_me),
                 emoji: (r && r.emoji) || '', type: Number(r && r.type) || 2000,
                 when: Number(r && r.when) || 0,
                 avatar_id: (r && typeof r.avatar_id === 'string' && r.avatar_id) ? r.avatar_id : null };
    });
}
function reactionBadge(list) {
    const reactions = normalizeReactions(list);
    const types = [];
    reactions.forEach(function (r) { if (types.indexOf(r.type) < 0) types.push(r.type); });
    return { count: reactions.length, types: types.slice(0, 4),
             extra: Math.max(0, reactions.length - Math.min(4, types.length)),
             width: reactions.length ? 46 + (Math.min(4, types.length) - 1) * 28 : 0, height: 46,
             names: reactions.map(function (r) { return r.who; }) };
}
function reactionSig(list) {
    return normalizeReactions(list).map(function (r) {
        return [r.who, r.from_me ? 1 : 0, r.type, r.when].join(':');
    }).join(',');
}
// Normalize relay payload (v2 conversations, or old relay flat messages).
function normalize(data) {
    let convs = (data && data.conversations) || [];
    if (!convs.length && data && data.messages && data.messages.length) {
        const byKey = {};
        data.messages.slice().reverse().forEach(function (m) {
            const who = m.chat || (m.from_me ? 'Me' : (m.who || 'Unknown'));
            if (!byKey[who]) byKey[who] = { id: who, who: who, service: m.service || '', group: !!m.group, unread: 0, avatar_id: null, participant_avatars: [], messages: [] };
            byKey[who].messages.push(m);
        });
        convs = Object.keys(byKey).map(function (k) {
            const c = byKey[k], last = c.messages[c.messages.length - 1];
            c.preview = last.what; c.when = last.when; return c;
        });
    }
    const byId = {};
    convs.forEach(function (c) {
        if (!c || !c.messages || !c.messages.length) return;
        if (clean(c.who) === 'Me') return; // outgoing never its own conversation
        const id = String(c.id != null ? c.id : c.who);
        if (!byId[id] || (c.when || 0) > (byId[id].when || 0)) byId[id] = c;
    });
    convs = Object.keys(byId).map(function (k) { return byId[k]; })
        .sort(function (a, b) { return (b.when || 0) - (a.when || 0); })
        .slice(0, 12);
    convs.forEach(function (c) {
        c.id = String(c.id != null ? c.id : c.who);
        c.who = clean(c.who) || 'Unknown';
        c.unread = Math.max(0, Number(c.unread) || 0);
        c.group = !!c.group;
        // Opaque relay ids: preserve verbatim (string) or null. Groups
        // carry avatar_id null and draw initials. participant_avatars
        // stays aligned with participants; entries are ids or null.
        c.avatar_id = (typeof c.avatar_id === 'string' && c.avatar_id) ? c.avatar_id : null;
        /* Exact tapback target ids (0.6.5): preserved verbatim or null,
           never synthesized from chat name/id. */
        c.chatGuid = (typeof c.chatGuid === 'string' && c.chatGuid) ? c.chatGuid
            : ((typeof c.chat_guid === 'string' && c.chat_guid) ? c.chat_guid
            : ((typeof c.guid === 'string' && c.guid) ? c.guid : null));
        c.chatRef = (typeof c.chatRef === 'string' && c.chatRef) ? c.chatRef
            : ((typeof c.chat_ref === 'string' && c.chat_ref) ? c.chat_ref : null);
        c.participants = Array.isArray(c.participants)
            ? c.participants.map(function (p) { return clean(p); })
            : [];
        c.participant_avatars = Array.isArray(c.participant_avatars)
            ? c.participant_avatars.map(function (a) { return (typeof a === 'string' && a) ? a : null; })
            : [];
        c.messages = c.messages.slice(-30).map(function (m) {
            const rawWhat = clean(m.what);
            const fallbackWhat = m.photo_id ? 'Photo' : (m.video_id ? 'Video' : '');
            const msgWhat = normalizeReactionPreview(rawWhat || fallbackWhat, m);
            return { who: clean(m.who) || 'Unknown', what: msgWhat, when: m.when,
                     from_me: !!m.from_me, delivered: !!m.delivered, service: clean(m.service || ''),
                     photo_id: m.photo_id || null, video_id: m.video_id || null,
                     msg_id: m.msg_id || null, reactions: normalizeReactions(m.reactions),
                     messageGuid: (typeof m.messageGuid === 'string' && m.messageGuid) ? m.messageGuid
                         : ((typeof m.message_guid === 'string' && m.message_guid) ? m.message_guid
                         : ((typeof m.guid === 'string' && m.guid) ? m.guid : null)),
                     partIndex: (m.partIndex !== undefined && m.partIndex !== null) ? m.partIndex
                         : ((m.part_index !== undefined && m.part_index !== null) ? m.part_index : null),
                     chat_ref: m.chat_ref || null, tapback_supported: m.tapback_supported };
        });
        const lastRaw = c.messages[c.messages.length - 1] || {};
        c.preview = normalizeReactionPreview(c.preview || lastRaw.what || '', lastRaw);
    });
    return convs;
}
// Selection survives polls by conversation id. If the selected chat
// leaves the relay top-12 or is hidden, fall to the first VISIBLE chat
// (newest), never to whatever now sits at the old index: index fallback
// randomly reselected an unrelated old chat on poll (8.23.2).
function keepSelection(convs, selectedId, hiddenIds) {
    if (!convs.length) return { id: null, idx: 0 };
    const hidden = hiddenIds || [];
    for (let i = 0; i < convs.length; i++)
        if (convs[i].id === selectedId && hidden.indexOf(convs[i].id) < 0)
            return { id: selectedId, idx: i };
    for (let i = 0; i < convs.length; i++)
        if (hidden.indexOf(convs[i].id) < 0) return { id: convs[i].id, idx: i };
    return { id: convs[0].id, idx: 0 };
}
// Index of a conversation id in the CURRENT list, -1 when absent.
// Row buttons must resolve through this at tap time: their closure
// object goes stale every poll (see 8.23.2 header).
function indexOfId(convs, id) {
    for (let i = 0; i < convs.length; i++) if (convs[i].id === id) return i;
    return -1;
}

function monotonicNowMs() {
    if (typeof process !== 'undefined' && process.hrtime && typeof process.hrtime.bigint === 'function') {
        return Number(process.hrtime.bigint()) / 1e6;
    }
    return Date.now();
}
// Coalesced immediate render queue with frame budget guard & stale skip:
// tap renders now when under budget; frames arriving while one is in flight
// or exceeding budgetMs collapse to one trailing frame, so the final state
// is never dropped and stale/hidden frames are skipped.
function createRenderQueue(render, opts) {
    const o = opts || {};
    const budgetMs = o.budgetMs || 0;
    const isVisible = o.isVisible || function () { return true; };
    const schedule = o.schedule || null;
    const nowFn = o.now || monotonicNowMs;
    let inFlight = false, pending = false, scheduled = false;
    let renders = 0, skippedStale = 0, skippedBudget = 0, skippedHidden = 0;
    let latestSeq = 0, lastFrameMs = 0, maxFrameMs = 0, totalFrameMs = 0, lastFinishAt = 0;
    function scheduleTrailing(delayMs) {
        if (scheduled) return;
        scheduled = true;
        const run = function () {
            scheduled = false;
            if (!pending) return;
            pending = false;
            dispatch();
        };
        if (schedule) schedule(delayMs, run);
        else setTimeout(run, delayMs);
    }
    function dispatch() {
        if (!isVisible()) { pending = false; skippedHidden++; return; }
        const seq = latestSeq;
        inFlight = true;
        renders++;
        const t0 = nowFn();
        let finished = false;
        const done = function () {
            if (finished) return;
            finished = true;
            const dt = Math.max(0, nowFn() - t0);
            lastFrameMs = dt;
            totalFrameMs += dt;
            if (dt > maxFrameMs) maxFrameMs = dt;
            lastFinishAt = nowFn();
            inFlight = false;
            if (pending) {
                if (budgetMs > 0 && lastFrameMs > budgetMs) {
                    skippedBudget++;
                    scheduleTrailing(Math.min(33, Math.ceil(lastFrameMs)));
                } else {
                    pending = false;
                    dispatch();
                }
            }
        };
        try {
            const r = render(seq, function () { return seq !== latestSeq; });
            if (r && typeof r.then === 'function') r.then(done, done);
            else done();
        } catch (e) { done(); }
    }
    function request() {
        latestSeq++;
        if (!isVisible()) { skippedHidden++; return; }
        if (inFlight) {
            if (pending) skippedStale++;
            pending = true;
            return;
        }
        if (scheduled) {
            skippedStale++;
            pending = true;
            return;
        }
        if (budgetMs > 0 && lastFrameMs > budgetMs) {
            const elapsed = nowFn() - lastFinishAt;
            const wait = Math.min(33, Math.ceil(lastFrameMs - elapsed));
            if (wait > 0) {
                skippedBudget++;
                pending = true;
                scheduleTrailing(wait);
                return;
            }
        }
        dispatch();
    }
    return {
        request: request,
        latestSeq: function () { return latestSeq; },
        stats: function () {
            return {
                inFlight: inFlight, pending: pending, scheduled: scheduled,
                renders: renders, skippedStale: skippedStale,
                skippedBudget: skippedBudget, skippedHidden: skippedHidden,
                lastFrameMs: lastFrameMs, maxFrameMs: maxFrameMs, totalFrameMs: totalFrameMs,
                avgFrameMs: renders ? totalFrameMs / renders : 0
            };
        }
    };
}
// Continuous thread scroll: scrollY = px scrolled up from newest
// (0 = newest pinned to availBottom, max = oldest at availTop).
function threadLayout(heights, availH, scrollY, extraBottom) {
    const n = heights.length;
    let total = extraBottom || 0;
    heights.forEach(function (h, i) { total += h + (i ? 14 : 0); });
    const maxScrollY = Math.max(0, total - availH);
    scrollY = Math.min(Math.max(0, scrollY || 0), maxScrollY);
    const topY = availH - total + scrollY; // relative to availTop
    const items = [];
    let y = topY;
    heights.forEach(function (h, i) {
        items.push({ index: i, y: y, h: h, visible: y + h > 0 && y < availH,
                     clippedTop: y < 0, clippedBottom: y + h > availH });
        y += h + 14;
    });
    return { total: total, maxScrollY: maxScrollY, scrollY: scrollY, items: items };
}

// Estimated rendered text width (kit font, no measure API). Calibrated
// against Alex Dec 17 car photo: "Survivor" at 22px + "Yesterday 8:02 PM"
// at 15px overlapped in a 206px bubble. Base widths are at 22px.
const textWidthCache = createLruMap(TEXT_WIDTH_CACHE_MAX);
function textWidth(s, size) {
    const sz = size || 22;
    const t = clean(s);
    if (!t.length) return 0;
    const key = sz + '|' + t;
    if (t.length <= 240) {
        const hit = textWidthCache.get(key);
        if (hit !== undefined) return hit;
    }
    let w = 0;
    for (let i = 0; i < t.length; i++) {
        const c = t[i];
        if (c === ' ') w += 6;
        else if ("ilj.,:;'!|".indexOf(c) >= 0) w += 6;
        else if ('mwMW'.indexOf(c) >= 0) w += 19;
        else if (c >= 'A' && c <= 'Z') w += 15;
        else if (c >= '0' && c <= '9') w += 12.5;
        else if ('ftr()[]-/'.indexOf(c) >= 0) w += 8;
        else w += 12;
    }
    const res = w * sz / 22;
    if (t.length <= 240) textWidthCache.set(key, res);
    return res;
}
// Bubble sizing with the timestamp reserved: widen the bubble so the
// time sits on the last text line with a clear gap; if the width cap
// prevents that, the time gets its own line below (bh grows). The time
// can therefore never overlap the message text (Survivor bug).
function bubbleSize(lines, timeTxt, maxBw, measureFn) {
    const mw = typeof measureFn === 'function' ? measureFn : textWidth;
    const textW = Math.max.apply(null, lines.map(function (l) { return mw(l, UI_TYPE.bubble.size, false); }).concat([30]));
    const lastW = lines.length ? mw(lines[lines.length - 1], UI_TYPE.bubble.size, false) : 0;
    const timeW = mw(timeTxt, UI_TYPE.photoTime.size, true);
    // padding: 22 left + 16 right; inline gap between text and time 16
    let bw = timeTxt ? Math.max(textW + 44, lastW + timeW + 22 + 16 + 16, 150)
                     : Math.max(textW + 44, 96);
    let timeOwnLine = false;
    if (bw > maxBw) {
        bw = maxBw;
        if (timeTxt && lastW + timeW + 54 > bw) timeOwnLine = true;
    }
    const bh = 22 + lines.length * UI_TYPE.bubble.lineH + (timeOwnLine ? 26 : 0);
    return { bw: Math.round(bw), bh: bh, timeOwnLine: timeOwnLine, timeW: Math.round(timeW) };
}
// Photo display aspect: clamp native aspect so a portrait photo does
// not become a tall block that the geometry clip would hide entirely,
// and a panorama does not become a thin strip. The RGBA is center
// cropped (top-biased) to this aspect, so filling the width never
// stretches faces (8.21 stretched everything to 340x128).
function photoAspect(w, h) {
    if (!w || !h) return 1.75;
    return Math.min(2.1, Math.max(1.5, w / h));
}
// Crop RGBA to target aspect + rounded-corner alpha (renderer blends
// alpha, proven by circle avatars), so the photo itself is rounded
// with no square corners over the panel. Pure, tested locally.
function cropPhotoRgba(w, h, rgba, aspect) {
    let cw = w, ch = Math.round(w / aspect);
    if (ch > h) { ch = h; cw = Math.round(h * aspect); }
    cw = Math.max(1, Math.min(w, cw)); ch = Math.max(1, Math.min(h, ch));
    const x0 = Math.floor((w - cw) / 2);
    const y0 = Math.floor((h - ch) * 0.3); // keep heads: bias to top
    const out = Buffer.alloc(cw * ch * 4);
    const rad = Math.min(28, Math.floor(Math.min(cw, ch) / 4));
    for (let y = 0; y < ch; y++) {
        for (let x = 0; x < cw; x++) {
            const si = ((y + y0) * w + (x + x0)) * 4, di = (y * cw + x) * 4;
            out[di] = rgba[si]; out[di + 1] = rgba[si + 1];
            out[di + 2] = rgba[si + 2]; out[di + 3] = 255;
            // rounded corners
            const cx = x < rad ? rad - x : (x >= cw - rad ? x - (cw - rad - 1) : 0);
            const cy = y < rad ? rad - y : (y >= ch - rad ? y - (ch - rad - 1) : 0);
            if (cx && cy) {
                const d = Math.sqrt(cx * cx + cy * cy);
                if (d > rad) out[di + 3] = 0;
                else if (d > rad - 1.5) out[di + 3] = Math.round(255 * (rad - d) / 1.5);
            }
        }
    }
    return { w: cw, h: ch, rgba: out };
}

// Left-list tap vs drag (Alex Dec 17: clicking a name sometimes skips
// down). A tap with slight finger drift crossed the old 14px threshold,
// became a list drag, scrolled a little, and the release landed on the
// next row's button. Threshold is now 26px and vertical-dominant.
function dragGesture(dx, dy) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) <= 26) return null;
    return Math.abs(dx) > Math.abs(dy) * 1.5 ? 'swipe' : 'list';
}
// Scroll anchoring for programmatic selection only. Returns the new
// listScrollPx: unchanged when the row is already fully visible, else
// the minimum scroll to reveal it (never a page jump). Row taps pass
// anchor=false in select(): the tapped row is by definition on screen,
// and anchoring a partially-visible bottom row made the list skip down.
function anchorScrollPx(visIdx, rowH, rowsH, scrollPx) {
    if (visIdx < 0) return scrollPx;
    const top = visIdx * rowH, bottom = top + rowH;
    if (top < scrollPx) return top;
    if (bottom > scrollPx + rowsH) return bottom - rowsH;
    return scrollPx;
}
// Thread/selection lookup by id, never by index into a differently
// filtered list. state.selected indexes state.conversations, but draw
// lists exclude hidden chats: all[selected] shifted by the number of
// hidden chats above it, so tapping row 2 opened the next thread.
function convById(convs, id) {
    for (let i = 0; i < convs.length; i++) if (convs[i].id === id) return convs[i];
    return convs[0] || null;
}
// Row id under a point, using the same geometry the draw used.
// geom.ids starts at listTop; frac is the partial-row pixel offset.
function rowIdAtPoint(geom, listScrollPx, listTop, x, y) {
    if (!geom || x < geom.left || x >= geom.left + geom.listW ||
        y < geom.rowsTop || y >= geom.rowsTop + geom.rowsH) return null;
    const frac = listScrollPx - listTop * geom.rowH;
    const vi = Math.floor((y - geom.rowsTop + frac) / geom.rowH);
    return geom.ids[vi] || null;
}
// A row button may select only the row the finger went down on.
// Release drift across a boundary, or a 5s poll reordering rows under
// a held finger, otherwise fires the neighbouring row's button.
// downId null (no recent list touch, e.g. controller) allows the tap.
function tapRowAllowed(downId, downAt, rowId, now) {
    if (!downId) return true;
    if (now - downAt > 1500) return true; // stale capture, not this tap
    return downId === rowId;
}
// Keep the same chat at the top of the list across a poll reorder:
// when scrolled down, a new message otherwise shifts every row by
// one under the user's finger/view. At scroll 0 stay at 0 (newest).
function anchoredListScrollPx(newIds, anchorId, frac, rowH, maxPx, oldScrollPx) {
    if (!oldScrollPx || !anchorId) return oldScrollPx || 0;
    const idx = newIds.indexOf(anchorId);
    if (idx < 0) return Math.min(oldScrollPx, maxPx);
    return Math.min(Math.max(0, idx * rowH + frac), maxPx);
}

// Links in message text: http/https only, trailing punctuation trimmed.
function extractUrls(text) {
    const out = [], re = /https?:\/\/[^\s<>"']+/g; let m;
    while ((m = re.exec(String(text || '')))) {
        const u = m[0].replace(/[),.;!?]+$/, '');
        if (u.length > 10 && out.indexOf(u) < 0) out.push(u);
    }
    return out.slice(0, 3);
}
// Video plays only parked: fresh speed 0 required, unknown = blocked.
function parkedOk(speed, speedAt, now) {
    return speed !== null && speed !== undefined && Number(speed) === 0 &&
        speedAt && (now - speedAt) < 6000;
}
// Group avatar stack helpers (8.33.0, modeled after AlexCluster+):
// Returns up to 3 { name, avatarId } members for a group chat without a
// dedicated group override photo; returns [] for 1-1 or single-member chats.
function groupMembers(conv, maxCount) {
    if (!conv || !conv.group) return [];
    const cap = maxCount == null ? 3 : Math.max(0, maxCount);
    const out = [];
    const names = Array.isArray(conv.participants) ? conv.participants : [];
    const avs = Array.isArray(conv.participant_avatars)
        ? conv.participant_avatars
        : (Array.isArray(conv.participant_avatar_ids) ? conv.participant_avatar_ids : []);
    for (let i = 0; i < names.length && out.length < cap; i++) {
        const n = clean(names[i]);
        if (!n || n === 'Me') continue;
        const aid = (typeof avs[i] === 'string' && avs[i]) ? avs[i] : null;
        out.push({ name: n, avatarId: aid });
    }
    if (!out.length && conv.who) {
        const parts = String(conv.who).split(',').map(clean).filter(function (p) { return p && p !== 'Me'; });
        if (parts.length > 1) {
            for (let i = 0; i < parts.length && out.length < cap; i++) {
                out.push({ name: parts[i], avatarId: null });
            }
        }
    }
    return out.length > 1 ? out : [];
}
// Initials for avatar fallback: letters only (unresolved phone numbers show '?').
// twoInitials=true gives first+last (e.g. 'DM') for the primary group bubble.
function avatarInitials(name, twoInitials) {
    const words = clean(name).split(/\s+/).filter(Boolean);
    const letters = [];
    for (let i = 0; i < words.length; i++) {
        const m = words[i].match(/[A-Za-z]/);
        if (m) letters.push(m[0].toUpperCase());
    }
    if (!letters.length) return '?';
    if (twoInitials && letters.length >= 2) return letters[0] + letters[letters.length - 1];
    return letters[0];
}
// Stacked cluster mini-bubble layout inside a single r=28 avatar footprint.
// Every sub-bubble center sits outside the halo of the bubble in front of it,
// keeping every photo/initial visible (similar to AlexCluster+).
function groupAvatarSpots(cx, cy, r, count) {
    const s = (r || 28) / 28;
    const n = Math.min(3, Math.max(0, count || 0));
    if (n === 2) {
        return [
            { x: cx - 10 * s, y: cy - 4 * s, r: 18 * s },
            { x: cx + 13 * s, y: cy + 9 * s, r: 15 * s }
        ];
    }
    if (n >= 3) {
        return [
            { x: cx - 12 * s, y: cy, r: 17 * s },
            { x: cx + 13 * s, y: cy - 12 * s, r: 13.5 * s },
            { x: cx + 14 * s, y: cy + 13 * s, r: 13.5 * s }
        ];
    }
    return [{ x: cx, y: cy, r: r || 28 }];
}
// Pane classification & scroll routing (8.33.0): isolates left list and
// right thread so kit display.js dragging >14px on the list never calls
// onScroll to nudge the right pane.
function classifyPane(x, y, layout) {
    if (!layout) return null;
    if (typeof layout.railW === 'number' && x < layout.railW) return 'rail';
    if (typeof layout.right === 'number' && x >= layout.right) return null;
    const headerBottom = layout.headerBottomY != null ? layout.headerBottomY : layout.rowsTop;
    if (!layout.expanded && typeof layout.listW === 'number' && x >= layout.left && x < layout.left + layout.listW) {
        if (headerBottom != null && y < headerBottom) return 'listHeader';
        if (layout.rowsTop != null && layout.rowsH != null && y >= layout.rowsTop && y < layout.rowsTop + layout.rowsH) return 'list';
        return 'listHeader';
    }
    const threadX = layout.threadX != null ? layout.threadX : ((layout.left || 0) + (layout.expanded ? 0 : (layout.listW || 0)));
    if (x >= threadX) {
        if (headerBottom != null && y < headerBottom) return 'threadHeader';
        return 'thread';
    }
    return null;
}
function shouldRouteScrollToThread(pane, st) {
    if (st && (st.viewer || st.settings)) return false;
    return pane === null || pane === undefined || pane === 'thread';
}
// Speed signal shapes seen in Cockpit+: plain number, {value}, {speed},
// and the real SOME/IP field speedVehicleCentreOfGravity (8.25 fix: the
// old parser missed it, state.speed never updated, video always blocked
// as speed unknown even parked). 8.33: ignore BMW invalid sentinel 65535
// (matches kit/runtime/parked.js).
function extractSpeed(v) {
    if (typeof v === 'number' && isFinite(v)) return v;
    if (!v || typeof v !== 'object') return null;
    const keys = ['speedVehicleCentreOfGravity', 'value', 'speed',
        'speedVehicle', 'vehicleSpeed', 'currentSpeed'];
    for (let i = 0; i < keys.length; i++) {
        const k = keys[i];
        if (typeof v[k] === 'number' && isFinite(v[k])) {
            if (k === 'speedVehicleCentreOfGravity' && v[k] === 65535) return null;
            return v[k];
        }
    }
    return null;
}
// Media id for thumbnail/prefetch: video poster rides the photo route.
function mediaThumbId(m) { return m ? (m.photo_id || m.video_id || null) : null; }
function easeOutCubic(t) { t = Math.min(1, Math.max(0, t)); return 1 - Math.pow(1 - t, 3); }
function animProgress(startAt, durMs, now) {
    if (!startAt) return 1;
    return easeOutCubic((now - startAt) / (durMs || 200));
}
// Inertia step: exponential friction, stops below 12 px/s.
function inertiaStep(vel, dtMs) {
    const v = vel * Math.exp(-dtMs / 320);
    return Math.abs(v) < 12 ? 0 : v;
}
// Video clock: wall-clock position, clamped to duration when known.
function videoTimeAt(startT, startedAt, now, duration) {
    let t = startT + Math.max(0, now - startedAt) / 1000;
    if (duration && t > duration) t = duration;
    return t;
}
// Frame-driven video stepper (8.33.0): advances strictly between delivered
// frames, clamped so slow cellular roundtrips never skip past a whole clip
// in one jump, and fast links step smoothly at >= minStep.
function nextVideoFrameTime(prevT, elapsedMs, duration, opts) {
    const o = opts || {};
    const minStep = o.minStep != null ? o.minStep : VIDEO_MIN_STEP_SEC;
    const maxStep = o.maxStep != null ? o.maxStep : VIDEO_MAX_STEP_SEC;
    const base = Math.max(0, Number(prevT) || 0);
    const step = o.first ? 0 : Math.max(minStep, Math.min(maxStep, Math.max(0, Number(elapsedMs) || 0) / 1000));
    let t = base + step;
    if (duration && t >= duration) return { t: duration, ended: true };
    return { t: t, ended: false };
}
function fmtDur(sec) {
    if (!sec && sec !== 0) return '';
    sec = Math.max(0, Math.round(sec));
    return Math.floor(sec / 60) + ':' + ('0' + (sec % 60)).slice(-2);
}
function endpointOrder(last) {
    return last === 'lan' ? ['lan', 'funnel'] : ['funnel', 'lan'];
}
// Photo zoom (Alex Dec 19: pinch in/out specifically). The renderer
// today delivers ONE touch point only (TOUCH phase,x,y; touch.c parses
// finger 1 only), so true two-finger pinch cannot reach the app yet.
// These helpers are the exact pinch math, ready for a second point if
// the renderer/PDU probe ever delivers one; until then double-tap,
// one-finger pan and +/- buttons drive the same state. Scale 1..4,
// pan clamped so the image edge never leaves the viewport centre gap.
function clampZoom(z) { return Math.min(4, Math.max(1, z || 1)); }
function pinchZoom(startZoom, startDist, dist) {
    if (!startDist || startDist < 8) return clampZoom(startZoom);
    return clampZoom(startZoom * dist / startDist);
}
// Keep the focal point fixed while zooming: pan' = focal - (focal-pan)*k
function zoomPanAt(pan, focal, oldZoom, newZoom) {
    const k = newZoom / (oldZoom || 1);
    return { x: focal.x - (focal.x - pan.x) * k, y: focal.y - (focal.y - pan.y) * k };
}
function clampPan(pan, dw, dh, viewW, viewH) {
    const mx = Math.max(0, (dw - viewW) / 2), my = Math.max(0, (dh - viewH) / 2);
    return { x: Math.min(mx, Math.max(-mx, pan.x || 0)),
             y: Math.min(my, Math.max(-my, pan.y || 0)) };
}
// Nav state machine: Back closes viewer, then settings, then exits.
// Home always returns to the root list. Pure for tests.
function navBackAction(s) {
    if (s.viewer) return 'closeViewer';
    if (s.settings) return 'closeSettings';
    return 'exit';
}
function photoPrefetchIds(convs, selectedId, limit) {
    const list = convs || [];
    const order = [];
    const selIdx = indexOfId(list, selectedId);
    if (selIdx >= 0) order.push(list[selIdx]);
    list.slice(0, 2).forEach(function (c) { if (order.indexOf(c) < 0) order.push(c); });
    const ids = [];
    order.forEach(function (c) {
        const msgs = c.messages || [];
        for (let i = msgs.length - 1; i >= 0; i--) {
            const mid = mediaThumbId(msgs[i]);
            if (mid && ids.indexOf(mid) < 0) ids.push(mid);
        }
    });
    return ids.slice(0, limit == null ? 6 : Math.max(0, limit));
}
// Hi-res media to preload (8.28 / 8.30): selected thread only, newest
// first, default limit 2 at max=720+gz so tap opens immediately without
// starving thumbnails on the car link.
function mediaPreloadIds(convs, selectedId, limit) {
    const list = convs || [];
    const sel = list[indexOfId(list, selectedId)];
    if (!sel) return [];
    const ids = [];
    const msgs = sel.messages || [];
    for (let i = msgs.length - 1; i >= 0; i--) {
        const mid = mediaThumbId(msgs[i]);
        if (mid && ids.indexOf(mid) < 0) ids.push(mid);
    }
    return ids.slice(0, limit == null ? MEDIA_PRELOAD_LIMIT : Math.max(0, limit));
}
function thumbFailedRecently(entry, now, ttlMs) {
    return !!(entry && entry.none && ((now || Date.now()) - (entry.at || 0)) < (ttlMs == null ? 20000 : ttlMs));
}
function shouldUpgradeViewer(v, now) {
    if (!v || v.kind !== 'photo' || v.closingAt || v.upgrading || !v.slot || !v.hiRes || v.loading) return false;
    if (clampZoom(v.zoom || 1) <= 1.5) return false;
    if ((v.loadedMax || 0) >= 900) return false;
    if (v.upgradeFailedAt && ((now || Date.now()) - v.upgradeFailedAt) < 60000) return false;
    return true;
}
// Conversation avatars to warm in background: selected first, then the
// top two conversations. Includes group participant_avatars when a group
// has no dedicated group override photo (8.33.0 stack).
function avatarPrefetchIds(convs, selectedId, limit) {
    const list = convs || [];
    const order = [];
    const sel = list[indexOfId(list, selectedId)];
    if (sel) order.push(sel);
    list.slice(0, 2).forEach(function (c) { if (order.indexOf(c) < 0) order.push(c); });
    const ids = [];
    const add = function (id) {
        if (typeof id === 'string' && id && ids.indexOf(id) < 0) ids.push(id);
    };
    order.forEach(function (c) {
        if (c.avatar_id) {
            add(c.avatar_id);
        } else if (c.group) {
            groupMembers(c, 3).forEach(function (m) { add(m.avatarId); });
        }
    });
    return ids.slice(0, limit || 6);
}

// Resume/resize guard (8.17): the kit fires onLayout only when renderer
// placement changes, NOT when the screen becomes visible again, and the
// relay poll suppresses redraws when data is unchanged. So re-entering
// the app showed the last frame at the old placement/scale until a touch
// forced a frame. areaKey captures everything layout depends on; a
// change schedules one trailing redraw at the settled geometry.
function areaKey(A, extra, place) {
    const pl = place || {};
    return [A && A.x, A && A.y, A && A.right, A && A.bottom,
            extra || 0, pl.scale || 0, pl.ox || 0, pl.oy || 0,
            pl.full ? 1 : 0, pl.extra || 0].join('|');
}
function createAreaTracker() {
    let last = null;
    return {
        // true exactly once per geometry change (first frame included,
        // so a frame drawn before the renderer placed us is corrected)
        changed: function (key) {
            if (key === last) return false;
            last = key;
            return true;
        },
        reset: function () { last = null; }
    };
}

// Defense-in-depth nav rail layout (8.29): always flush at logical x=0,
// content right of the rail regardless of A.x; keep top/bottom/right from A.
function railLayout(A, railW) {
    const w = railW == null ? 88 : railW;
    return { railX: 0, railW: w, left: w, top: A.y, bottom: A.bottom, right: A.right };
}

// Refresh icon geometry (8.29): bold ~296 deg clockwise arc (r 10.6..15.0,
// stroke 4.4) with a filled triangular arrowhead at top-right pointing
// clockwise and a clear gap before the tail. Angles stay in [0, 360].
function refreshIconGeometry(cx, cy) {
    const r0 = 10.6, r1 = 15.0, rMid = (r0 + r1) / 2;
    const a0 = 62, a1 = 358;
    const pt = function (deg, r) {
        const th = deg * Math.PI / 180;
        return [cx + Math.sin(th) * r, cy - Math.cos(th) * r];
    };
    const head = [pt(40, rMid), pt(353, rMid + 5.7), pt(353, rMid - 5.7)];
    return { cx, cy, r0, r1, rMid, stroke: r1 - r0, a0, a1, span: a1 - a0, head };
}

const BG_RAW_W = 960;
const BG_RAW_H = 360;
function bundledRawDims(base) {
    if (typeof base !== 'string') return null;
    if (base.indexOf('bg_') === 0) return { w: BG_RAW_W, h: BG_RAW_H };
    if (base.indexOf('tile_') === 0) return { w: bgTheme.BG_TILE_W, h: bgTheme.BG_TILE_H };
    return null;
}
function decodeEmbeddedJpeg(text, w, h, decFn) {
    if (typeof text !== 'string' || !text.length) return null;
    if (!validDim(w) || !validDim(h)) return null;
    const decodeFn = decFn === undefined ? bgJpeg : decFn;
    if (typeof decodeFn !== 'function') return null;
    const buf = Buffer.from(text, 'base64');
    if (!buf || !buf.length) return null;
    let img = null;
    try { img = decodeFn(buf, { useTArray: true }); } catch (e) { return null; }
    if (!img || img.width !== w || img.height !== h || !img.data) return null;
    const expected = w * h * 4;
    if (img.data.length !== expected) return null;
    const data = img.data instanceof Uint8Array
        ? img.data
        : new Uint8Array(img.data.buffer, img.data.byteOffset || 0, img.data.byteLength || img.data.length);
    return { w: w, h: h, data: data };
}
function decodeRawRgbaGzB64(text, w, h, z) {
    if (typeof text !== 'string' || !text.length) return null;
    if (!validDim(w) || !validDim(h)) return null;
    const mod = z === undefined ? zlibMod : z;
    if (!hasGzip(mod)) return null;
    const gz = Buffer.from(text, 'base64');
    if (!gz || !gz.length) return null;
    let raw = null;
    try { raw = mod.gunzipSync(gz); } catch (e) { return null; }
    const expected = w * h * 4;
    if (!raw || raw.length !== expected) return null;
    return { w: w, h: h, data: new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength) };
}

let record = null, pngMod = null;
try { record = require('./kit/record'); } catch (e) { /* local test */ }
try { pngMod = require('./kit/png'); } catch (e) { pngMod = null; }

// Embedded in X7 AI (0.6.5): exact BMW Messages 8.35.0 view + tapback picker, host-gated.
// host: { isActive(), getToken(), getBases(), getSpeed(), drawRail(cv, geom),
//         onBack() }  X7 AI owns nav rail + ctx handlers; this module only
// renders/polls/touches while the Messages view is active.
async function startMessages(ctx, host) {
            host = host || {};
            const hostActive = function () { try { return !!(host.isActive && host.isActive()); } catch (e) { return false; } };
            const hostToken = function () { try { return (host.getToken && host.getToken()) || null; } catch (e) { return null; } };
            const hostBases = function () {
                try { const b = host.getBases && host.getBases(); if (b && b.length) return b; } catch (e) {}
                return [RELAY_LAN, RELAY_FUNNEL];
            };
            const log = ctx.log;
            log.info('x7ai messages view (bmw messages 8.35.0 embedded) starting (gz=' + hasGzip() + ')');
            let F_REG = 'msg_med', F_BOLD = 'msg_bold';
            let activeTxtOpts = makeTxtOpts(F_REG, F_BOLD);
            let FS = null;
            try { FS = require('./kit/fullscreen'); } catch (e) { log.info('fullscreen kit missing ' + e); }
            // No red/orange anywhere (Alex Dec 19 car photo: white text
            // rendering saturated red, orange clipped title). 8.27 only
            // overrode theme sel; a saved m_red theme still carried red
            // accent/crit/bar/stripes/ramps into every kit-drawn part.
            // Force the whole kit theme neutral; app colours are explicit.
            try {
                if (ctx.setTheme && ctx.theme) {
                    const t = Object.assign({}, ctx.theme());
                    t.bg = UI_THEME.railBg; t.panelTop = UI_THEME.chatBg; t.panelBottom = UI_THEME.railBg;
                    t.panelEdge = '#2d3342'; t.tab = '#e6e6e6'; t.track = '#22262f';
                    t.tick = '#5a6270'; t.text = '#ffffff'; t.dim = '#8e96a6';
                    t.accent = '#d7dde8'; t.accent2 = '#aeb6c4'; t.ok = '#30d158';
                    t.warn = '#ffd60a'; t.crit = '#d7dde8'; t.cold = '#64d2ff';
                    t.glow = '#ffffff33'; t.stripes = ['#454b57']; t.oil = '#d7dde8';
                    t.bar = '#454b57'; t.sel = '#454b57'; t.selText = '#ffffff';
                    t.marker = '#ffffff'; t.ramp = ['#3a4150', '#8e96a6', '#ffffff'];
                    // Gemini review Dec 19: also kill any m_red/focus/header
                    // fallback keys a saved red theme may carry.
                    t.m_red = '#ffffff'; t.focusText = '#ffffff'; t.headerText = '#ffffff';
                    t.hotRamp = ['#3a4150', '#8e96a6', '#d7dde8', '#ffffff', '#ffffff'];
                    ctx.setTheme(function () { return t; });
                }
            } catch (e) { log.info('theme override failed ' + e); }
            const state = {
                conversations: [], selectedId: null, selected: 0, listTop: 0,
                scrollY: 0, maxScrollY: 0, pendingFresh: 0, lastSeenWhen: 0, lastEndpoint: null,
                expanded: false, relayOk: false, paired: false,
                lastOkAt: 0, note: null, filter: 'all',
                hiddenIds: [], swipeId: null, lastHidden: null, geom: null, _sig: null,
                listScrollPx: 0, listMaxPx: 0, scrollbarUntil: 0, listScrollbarUntil: 0, suppressRowTapUntil: 0,
                downRowId: null, downRowAt: 0, viewer: null, speed: null, speedAt: 0, settings: false,
                selectAnimAt: 0, threadAnimAt: 0, swipeAnimAt: 0, selPillY: null,
                inertia: null, scrollVel: 0, scrollVelAt: 0,
                bg: Object.assign({}, bgTheme.BG_DEFAULTS),
                knobFocus: 'left', expandedReactions: {}, tapbackPicker: null, tapbackBridgeHealthy: false
            };
            const bgQueue = bgTheme.createBgJobQueue();
            let activeBgRaw = null;
            let activeBgRawId = null;
            let bgBlurOutBuf = null;
            let bgBlurTmpBuf = null;
            let bgSettingsLayout = null;
            let bgControlDrag = null;
            let lastAlignTapAt = 0;
            let lastCcuState = null;
            const bgPhotoRawCache = Object.create(null);
            function findBgAsset(name) {
                const candidates = [
                    pathMod.join(__dirname, name),
                    pathMod.join(__dirname, 'images', name)
                ];
                for (let i = 0; i < candidates.length; i++) {
                    if (fs.existsSync(candidates[i])) return candidates[i];
                }
                return null;
            }
            function decodeBundledPng(filename) {
                const base = String(filename || '').replace(/\.png$/i, '');
                const dims = bundledRawDims(base);
                if (dims) {
                    const embedded = bgImages && Object.prototype.hasOwnProperty.call(bgImages, base) ? bgImages[base] : null;
                    if (typeof embedded === 'string' && embedded.length) {
                        if (typeof bgJpeg !== 'function') {
                            log.info('bmw messages bg embedded jpeg skipped ' + base + ' decoder unavailable');
                        } else {
                            try {
                                const dec = decodeEmbeddedJpeg(embedded, dims.w, dims.h);
                                if (dec) {
                                    log.info('bmw messages bg embedded jpeg ok ' + base + ' ' + dims.w + 'x' + dims.h);
                                    return dec;
                                }
                                log.info('bmw messages bg embedded jpeg invalid ' + base + ' dims or length != ' + dims.w + 'x' + dims.h);
                            } catch (e) {
                                log.info('bmw messages bg embedded jpeg failed ' + base + ' ' + String(e && e.message || e));
                            }
                        }
                    } else {
                        log.info('bmw messages bg embedded missing ' + base);
                    }
                    const rawName = base + '.rgba.gz.b64';
                    const rawFp = findBgAsset(rawName);
                    if (!rawFp) {
                        log.info('bmw messages bg raw missing ' + rawName);
                    } else if (!hasGzip()) {
                        log.info('bmw messages bg raw skipped ' + rawName + ' zlib unavailable');
                    } else {
                        try {
                            const text = fs.readFileSync(rawFp, 'utf8');
                            const dec = decodeRawRgbaGzB64(text, dims.w, dims.h);
                            if (dec) return dec;
                            log.info('bmw messages bg raw invalid ' + rawName + ' bad gzip or length != ' + (dims.w * dims.h * 4));
                        } catch (e) {
                            log.info('bmw messages bg raw failed ' + rawName + ' ' + String(e && e.message || e));
                        }
                    }
                }
                if (!pngMod || typeof pngMod.decode !== 'function') {
                    log.info('bmw messages bg png fallback unavailable ' + filename + ' pngMod missing');
                    return null;
                }
                const fp = findBgAsset(filename) || findBgAsset(filename + '.b64');
                if (!fp) {
                    log.info('bmw messages bg png missing ' + filename);
                    return null;
                }
                try {
                    const raw = fs.readFileSync(fp);
                    const buf = fp.slice(-4) === '.b64' ? Buffer.from(raw.toString('utf8'), 'base64') : raw;
                    return pngMod.decode(buf);
                } catch (e) {
                    log.info('bmw messages bg decode failed ' + filename + ' ' + String(e && e.message || e));
                    return null;
                }
            }
            function scheduleBgQueueTick() {
                if (!pageVisible || !record) return;
                if (!bgQueue.hasRunnable() || scheduler.has('bgQueue')) return;
                scheduler.setTimeout('bgQueue', runBgQueueTick, bgTheme.BG_QUEUE_TICK_MS, true);
            }
            function runBgQueueTick() {
                if (!pageVisible || !record) return;
                const res = bgQueue.step();
                if (res && res.ok) requestRender();
                scheduleBgQueueTick();
            }
            function uploadColorTileAsset() {
                if (!record) return false;
                try {
                    const colorTile = bgTheme.generateColorTileRgba(bgTheme.BG_TILE_W, bgTheme.BG_TILE_H, 28);
                    record.setImage(bgTheme.BG_COLOR_TILE_SLOT, bgTheme.BG_TILE_W, bgTheme.BG_TILE_H, colorTile);
                    return true;
                } catch (e) {
                    log.info('bmw messages bg color tile failed ' + String(e && e.message || e));
                    return false;
                }
            }
            function uploadWheelAsset() {
                if (!record) return false;
                try {
                    const wheel = bgTheme.generateColorWheelRgba(bgTheme.BG_WHEEL_SIZE);
                    record.setImage(bgTheme.BG_WHEEL_SLOT, bgTheme.BG_WHEEL_SIZE, bgTheme.BG_WHEEL_SIZE, wheel);
                    return true;
                } catch (e) {
                    log.info('bmw messages bg wheel failed ' + String(e && e.message || e));
                    return false;
                }
            }
            function uploadPhotoTileAsset(pm, idx) {
                if (!record || !pm || !pm.file) return false;
                try {
                    const dec = decodeBundledPng('tile_' + pm.file + '.png');
                    if (!dec || !dec.data) return false;
                    const rounded = bgTheme.applyRoundedAlpha(dec.data, dec.w, dec.h, 28);
                    record.setImage(bgTheme.BG_TILE_SLOT_BASE + idx, dec.w, dec.h, rounded);
                    return true;
                } catch (e) {
                    log.info('bmw messages bg tile failed ' + pm.file + ' ' + String(e && e.message || e));
                    return false;
                }
            }
            function uploadActiveColorBg(hex) {
                if (!record) return false;
                try {
                    const rgba = bgTheme.generateColorModeBgRgba(240, 90, hex);
                    record.setImage(bgTheme.BG_SLOT, 240, 90, rgba);
                    return true;
                } catch (e) {
                    log.info('bmw messages bg color mode failed ' + String(e && e.message || e));
                    return false;
                }
            }
            function uploadActivePhotoBg(meta, radius) {
                if (!record || !meta || !meta.file) return false;
                try {
                    if (activeBgRawId !== meta.id || !activeBgRaw) {
                        if (!bgPhotoRawCache[meta.id]) {
                            const dec = decodeBundledPng('bg_' + meta.file + '.png');
                            if (dec && dec.data) bgPhotoRawCache[meta.id] = dec;
                        }
                        activeBgRaw = bgPhotoRawCache[meta.id] || null;
                        activeBgRawId = meta.id;
                    }
                    if (!activeBgRaw) {
                        const tileDec = decodeBundledPng('tile_' + meta.file + '.png');
                        if (tileDec && tileDec.data) {
                            record.setImage(bgTheme.BG_SLOT, tileDec.w, tileDec.h, tileDec.data);
                            log.info('bmw messages bg photo fallback tile ' + meta.file + ' ' + tileDec.w + 'x' + tileDec.h);
                            return true;
                        }
                        log.info('bmw messages bg photo fallback tile failed ' + meta.file);
                        return false;
                    }
                    const len = activeBgRaw.w * activeBgRaw.h * 4;
                    if (!bgBlurOutBuf || bgBlurOutBuf.length !== len) bgBlurOutBuf = new Uint8Array(len);
                    if (!bgBlurTmpBuf || bgBlurTmpBuf.length !== len) bgBlurTmpBuf = new Uint8Array(len);
                    const blurred = bgTheme.boxBlurRgba(activeBgRaw.data, activeBgRaw.w, activeBgRaw.h, radius, bgBlurOutBuf, bgBlurTmpBuf);
                    record.setImage(bgTheme.BG_SLOT, activeBgRaw.w, activeBgRaw.h, blurred);
                    return true;
                } catch (e) {
                    log.info('bmw messages bg photo failed ' + meta.file + ' ' + String(e && e.message || e));
                    return false;
                }
            }
            // Enqueue-only: never decodes, generates, blurs, or uploads during draw().
            function ensureBgAssets() {
                if (!record) return;
                bgQueue.enqueue('colorTile', uploadColorTileAsset);
                bgQueue.enqueue('wheel', uploadWheelAsset);
                for (let i = 0; i < bgTheme.BG_PHOTO_MODES.length; i++) {
                    (function (pm, idx) {
                        bgQueue.enqueue('tile:' + pm.id, function () { return uploadPhotoTileAsset(pm, idx); });
                    })(bgTheme.BG_PHOTO_MODES[i], i);
                }
                scheduleBgQueueTick();
            }
            // Cheap check-only: returns true only when BG_SLOT already holds the
            // uploaded image for current key; otherwise enqueues a coalesced priority job.
            function syncActiveBackground() {
                const bg = state.bg || bgTheme.BG_DEFAULTS;
                if (!record || bg.mode === 'default') return false;
                const key = bgTheme.bgActiveKey(bg);
                if (!key) return false;
                if (bgQueue.hasActiveBgUploaded(key)) return true;
                if (bg.mode === 'color') {
                    const hex = bg.color;
                    bgQueue.requestActiveBg(key, function () { return uploadActiveColorBg(hex); });
                } else {
                    const meta = bgTheme.bgModeMeta(bg.mode);
                    const radius = bgTheme.blurRadiusForPercent(bg.blur);
                    bgQueue.requestActiveBg(key, function () { return uploadActivePhotoBg(meta, radius); });
                }
                scheduleBgQueueTick();
                return false;
            }
            function setSettingsOpen(open) {
                const next = !!open;
                if (state.settings === next) return;
                state.settings = next;
                if (next) {
                    bgQueue.resumeSettings();
                    ensureBgAssets();
                } else {
                    bgQueue.pauseSettings();
                    if (!bgQueue.hasRunnable()) scheduler.cancel('bgQueue');
                }
            }
            function persistBg() {
                bgTheme.saveBgSettings(ctx.settings, state.bg);
            }
            function setBgSettings(patch, saveNow) {
                state.bg = bgTheme.mergeBgSettingsPatch(state.bg, patch);
                if (state.bg.mode === 'default') bgQueue.cancelActiveBg();
                else syncActiveBackground();
                if (saveNow) persistBg();
                requestRender();
            }
            function handleKnobRotate(delta, paneOverride) {
                if (!delta) return false;
                if (state.viewer || state.settings) return false;
                const pane = paneOverride || state.knobFocus || 'left';
                if (pane === 'left') {
                    const vis = visibleConvs();
                    if (!vis.length) return false;
                    const curIdx = indexOfId(vis, state.selectedId);
                    const nextIdx = bgTheme.stepListIndexForKnob(curIdx < 0 ? 0 : curIdx, vis.length, delta);
                    const changed = nextIdx !== curIdx;
                    if (changed && vis[nextIdx]) {
                        selectById(vis[nextIdx].id, true);
                    } else {
                        const rowH = state.geom ? state.geom.rowH : 87;
                        const rowsH = state.geom ? state.geom.rowsH : ROWS * rowH;
                        state.listScrollPx = anchorScrollPx(nextIdx, rowH, rowsH, state.listScrollPx);
                    }
                    state.listScrollbarUntil = Date.now() + 900;
                    requestRender();
                    return true;
                }
                const nextY = bgTheme.scrollThreadForKnob(state.scrollY, state.maxScrollY, delta, 72);
                const moved = nextY !== state.scrollY;
                state.scrollY = nextY;
                state.scrollbarUntil = Date.now() + 900;
                requestRender();
                return moved;
            }
            let relayBusy = false, pageVisible = true;
            const scheduler = createScheduler();
            const areaTracker = createAreaTracker();
            const colorForCache = createLruMap(64);
            const rowRenderCache = createLruMap(ROW_CACHE_MAX);
            const bubbleRenderCache = createLruMap(BUBBLE_CACHE_MAX);
            const bubbleBlockCache = createLruMap(BLOCK_CACHE_MAX);
            const threadPaneCache = createLruMap(THREAD_PANE_CACHE_MAX);
            let scratchRec = null;
            function dropSlotImage(slot) {
                if (record && typeof record.dropImage === 'function') {
                    try { record.dropImage(slot); } catch (e) {}
                }
            }
            function slotImageVer(slot) {
                if (record && record.imageById && typeof record.imageById.get === 'function') {
                    const im = record.imageById.get(slot);
                    return im ? im.ver : 0;
                }
                return 0;
            }
            function getScratchRecorder(textScale) {
                if (!record || typeof record.Recorder !== 'function') return null;
                if (!scratchRec) scratchRec = new record.Recorder(1600, 520, { textScale: textScale || 1 });
                scratchRec.textScale = textScale || 1;
                scratchRec.reset();
                return scratchRec;
            }
            function snapshotRecording(rec) {
                const words = rec.words().slice();
                const atlases = Array.from(rec.atlases);
                const ramps = Array.from(rec.ramps);
                const images = rec.images ? Array.from(rec.images) : null;
                const layersUsed = rec.layersUsed ? Array.from(rec.layersUsed) : null;
                return { words: function () { return words; }, atlases: atlases, ramps: ramps, images: images, layersUsed: layersUsed };
            }
            function recordOrReplay(targetCv, cache, key, drawFn) {
                if (typeof targetCv.append === 'function' && record && typeof record.Recorder === 'function') {
                    const cached = cache.get(key);
                    if (cached) {
                        targetCv.append(cached);
                        return true;
                    }
                    const sub = getScratchRecorder(targetCv.textScale);
                    if (sub) {
                        drawFn(sub);
                        const snap = snapshotRecording(sub);
                        cache.set(key, snap);
                        targetCv.append(snap);
                        return false;
                    }
                }
                drawFn(targetCv);
                return false;
            }
            try { state.lastEndpoint = ctx.settings.get('relayEndpoint'); } catch (e) {}
            try { state.hiddenIds = JSON.parse(ctx.settings.get('hiddenChats') || '[]'); } catch (e) { state.hiddenIds = []; }
            function saveHidden() { try { ctx.settings.set('hiddenChats', JSON.stringify(state.hiddenIds)); } catch (e) {} }
            function hideChat(c) {
                if (!c || state.hiddenIds.indexOf(c.id) >= 0) return;
                state.hiddenIds.push(c.id); saveHidden();
                state.lastHidden = c; state.swipeId = null;
                const vis = visibleConvs();
                if (vis.length && c.id === state.selectedId) selectById(vis[0].id);
                setNote('Hidden here only. Tap Undo to restore.');
            }
            const photoLru = createSlotLru(PHOTO_SLOT_BASE, PHOTO_RING_SIZE, PHOTO_NEG_CAP, dropSlotImage);
            const photoBusy = Object.create(null);
            // Avatar slots 9100..9111: separate LRU ring from photos (9000..9023),
            // own eviction owners, so avatars never evict bubble photos.
            const avatarLru = createSlotLru(AVATAR_SLOT_BASE, AVATAR_RING_SIZE, AVATAR_NEG_CAP, dropSlotImage);
            const avatarBusy = Object.create(null);
            function endpointBase(name) {
                const bases = hostBases();
                return name === 'lan' ? bases[0] : (bases[1] || bases[0]);
            }
            function rememberEndpoint(name) {
                state.lastEndpoint = name;
                try { ctx.settings.set('relayEndpoint', name); } catch (e) {}
            }
            async function relayTry(path, token, maxBytes, timeoutMs, firstTimeoutMs) {
                const order = endpointOrder(state.lastEndpoint);
                let lastErr = null;
                for (let i = 0; i < order.length; i++) {
                    try {
                        // Media taps: do not burn the full timeout on a dead
                        // first endpoint, then again on the second (8.25).
                        const tmo = (i === 0 && firstTimeoutMs) ? firstTimeoutMs : (timeoutMs || 3000);
                        const r = await relayGet(endpointBase(order[i]), path, token, tmo, maxBytes);
                        rememberEndpoint(order[i]);
                        return r;
                    } catch (e) { lastErr = e; }
                }
                throw lastErr || new Error('relay unreachable');
            }
            async function relayTryBinary(path, token, maxBytes, timeoutMs, firstTimeoutMs) {
                const order = endpointOrder(state.lastEndpoint);
                let lastErr = null;
                for (let i = 0; i < order.length; i++) {
                    try {
                        const tmo = (i === 0 && firstTimeoutMs) ? firstTimeoutMs : (timeoutMs || 15000);
                        const r = await relayGetBinary(endpointBase(order[i]), path, token, tmo, maxBytes);
                        rememberEndpoint(order[i]);
                        return r;
                    } catch (e) { lastErr = e; }
                }
                throw lastErr || new Error('relay unreachable');
            }
            async function fetchJsonImageFallback(path, token, timeoutMs) {
                const r = await relayTry(path, token, null, timeoutMs);
                if (!r || !r.img || !validDim(r.w) || !validDim(r.h)) return null;
                const rgba = Buffer.from(r.img, 'base64');
                if (rgba.length !== r.w * r.h * 4) return null;
                return { w: r.w, h: r.h, rgba: rgba, kind: r.kind || null, duration: r.duration || null, binary: false };
            }
            async function fetchPhotoBinaryOrJson(id, token) {
                let got = null;
                try {
                    const rb = await relayTryBinary('/photo?id=' + id + '&bin=1&max=256' + gzParam(),
                        token, 4194304, 10000);
                    got = parseMediaBody(rb.buf, rb.headers);
                } catch (e) { got = null; }
                if (got) return got;
                return await fetchJsonImageFallback('/photo?id=' + id, token, 10000);
            }
            async function ensurePhoto(id) {
                if (!id || photoBusy[id] || !record) return;
                const cur = photoLru.peek(id);
                if (cur && !(cur.none && Date.now() - (cur.at || 0) > 20000)) {
                    photoLru.get(id); // promote MRU
                    return;
                }
                photoBusy[id] = true;
                try {
                    let token = null;
                    token = hostToken();
                    const got = await fetchPhotoBinaryOrJson(id, token);
                    if (got && got.rgba && got.rgba.length === got.w * got.h * 4) {
                        const cropped = cropPhotoRgba(got.w, got.h, got.rgba, photoAspect(got.w, got.h));
                        const alloc = photoLru.allocate(id);
                        record.setImage(alloc.slot, cropped.w, cropped.h, cropped.rgba);
                        photoLru.put(id, alloc.slot, { w: cropped.w, h: cropped.h, at: Date.now() });
                        startAnim(220);
                        requestRender();
                    } else {
                        photoLru.setNone(id, Date.now());
                        log.info('bmw messages photo empty id=' + id);
                    }
                } catch (e) {
                    photoLru.setNone(id, Date.now());
                    log.info('bmw messages photo failed id=' + id + ' ' + String(e && e.message || e));
                }
                photoBusy[id] = false;
            }
            function prefetchPhotos() {
                if (!pageVisible) return;
                const ids = photoPrefetchIds(visibleConvs(), state.selectedId, 6)
                    .filter(function (id) {
                        const p = photoLru.peek(id);
                        return (!p || p.none) && !photoBusy[id];
                    });
                let next = 0;
                const worker = async function () {
                    while (pageVisible && next < ids.length) { const id = ids[next++]; await ensurePhoto(id); }
                };
                // Background only: 3 workers, never awaited by fetch/tap path.
                worker(); worker(); worker();
            }
            async function fetchAvatarBinaryOrJson(id, token) {
                const encId = encodeURIComponent(id);
                let got = null;
                try {
                    const rb = await relayTryBinary('/avatar?id=' + encId + '&bin=1' + gzParam(),
                        token, 1048576, 6000);
                    got = parseMediaBody(rb.buf, rb.headers);
                } catch (e) { got = null; }
                if (got) return got;
                return await fetchJsonImageFallback('/avatar?id=' + encId, token, 6000);
            }
            async function ensureAvatar(id) {
                if (!id || avatarBusy[id] || !record) return;
                const cur = avatarLru.peek(id);
                if (cur && !(cur.none && Date.now() - (cur.at || 0) > 20000)) {
                    avatarLru.get(id); // promote MRU
                    return;
                }
                avatarBusy[id] = true;
                try {
                    let token = null;
                    token = hostToken();
                    const got = await fetchAvatarBinaryOrJson(id, token);
                    if (got && got.rgba && got.rgba.length === got.w * got.h * 4) {
                        const alloc = avatarLru.allocate(id);
                        record.setImage(alloc.slot, got.w, got.h, got.rgba);
                        avatarLru.put(id, alloc.slot, { w: got.w, h: got.h, at: Date.now() });
                        requestRender(); // redraw only on arrival
                    } else {
                        avatarLru.setNone(id, Date.now());
                        log.info('bmw messages avatar empty id=' + id);
                    }
                } catch (e) {
                    avatarLru.setNone(id, Date.now());
                    log.info('bmw messages avatar failed id=' + id + ' ' + String(e && e.message || e));
                }
                avatarBusy[id] = false;
            }
            function prefetchAvatars() {
                if (!pageVisible) return;
                const ids = avatarPrefetchIds(visibleConvs(), state.selectedId, 6)
                    .filter(function (id) {
                        const a = avatarLru.peek(id);
                        return (!a || a.none) && !avatarBusy[id];
                    });
                let next = 0;
                const worker = async function () {
                    while (pageVisible && next < ids.length) { const id = ids[next++]; await ensureAvatar(id); }
                };
                // Background only, never awaited by fetch/tap path.
                worker(); worker();
            }

            // Hi-res media cache (8.28 / 8.30 / 8.32 LRU): slots 9210..9217 (8),
            // newest 2 of selected thread preloaded at max=720+gz after
            // thumbs settle; tap upgrades to max=900 on zoom > 1.5x.
            // Photo thumbs 9000..9023, avatars 9100..9111, viewer/frame
            // 9200/9201 stay separate.
            const mediaLru = createSlotLru(MEDIA_SLOT_BASE, MEDIA_RING_SIZE, MEDIA_NEG_CAP, dropSlotImage);
            const mediaBusy = Object.create(null);
            function storeMedia(id, got, reqMax) {
                const alloc = mediaLru.allocate(id);
                record.setImage(alloc.slot, got.w, got.h, got.rgba);
                const effectiveMax = Math.max(reqMax || 900, got.w || 0, got.h || 0);
                return mediaLru.put(id, alloc.slot, {
                    w: got.w, h: got.h, reqMax: effectiveMax,
                    duration: got.duration || null, at: Date.now()
                });
            }
            async function fetchMedia(id, max) {
                const reqMax = max || 900;
                let token = null;
                token = hostToken();
                const r = await relayTryBinary('/media?id=' + id + '&max=' + reqMax + '&bin=1' + gzParam(),
                    token, 16777216, 30000, 12000);
                const got = parseMediaBody(r.buf, r.headers);
                if (!got) throw new Error('bad media');
                return storeMedia(id, got, reqMax);
            }
            async function ensureMedia(id, max) {
                if (!id || !record) return null;
                const reqMax = max || 900;
                const hit = mediaLru.get(id);
                if (hit && hit.slot && (hit.reqMax || 900) >= reqMax) return hit;
                if (hit && hit.slot && reqMax <= 720) return hit;
                if (hit && hit.none && Date.now() - hit.at < 60000) return null;
                if (mediaBusy[id]) return null;
                mediaBusy[id] = true;
                try { return await fetchMedia(id, reqMax); }
                catch (e) {
                    if (!(hit && hit.slot)) mediaLru.setNone(id, Date.now());
                    log.info('bmw messages media preload failed id=' + id + ' ' + String(e && e.message || e));
                    return null;
                }
                finally { mediaBusy[id] = false; }
            }
            function prefetchMedia() {
                if (!pageVisible || scheduler.has('preload') || state.viewer) return;
                // Let thumbnails/avatars win the link first, then warm
                // newest 2 hi-res (720px+gz) one at a time in background.
                scheduler.setTimeout('preload', async function () {
                    if (!pageVisible || state.viewer) return;
                    const now = Date.now();
                    const ids = mediaPreloadIds(visibleConvs(), state.selectedId, MEDIA_PRELOAD_LIMIT)
                        .filter(function (id) {
                            const c = mediaLru.peek(id);
                            return !mediaBusy[id] && !(c && c.slot) &&
                                !(c && c.none && now - c.at < 60000) &&
                                !thumbFailedRecently(photoLru.peek(id), now, 20000);
                        });
                    for (let i = 0; i < ids.length; i++) {
                        if (!pageVisible || state.viewer) return; // viewer fetch / hidden state has priority
                        await ensureMedia(ids[i], 720);
                    }
                }, MEDIA_PRELOAD_DELAY_MS);
            }
            // Fullscreen viewer: instant enlarged thumbnail or cached
            // hi-res, hi-res swap, video frame-play parked, link sheet.
            let viewerSeq = 0;
            let videoStepCancel = null;
            function stopViewerTimer() {
                viewerSeq++;
                scheduler.cancel('videoFrame');
                if (videoStepCancel) {
                    const cancel = videoStepCancel;
                    videoStepCancel = null;
                    cancel();
                }
            }
            async function maybeUpgradeViewer(v) {
                if (!shouldUpgradeViewer(v, Date.now())) return;
                const seq = viewerSeq;
                v.upgrading = true;
                try {
                    const got = await fetchMedia(v.id, 900);
                    if (state.viewer !== v || v.closingAt || seq !== viewerSeq || v.kind !== 'photo') return;
                    v.slot = got.slot; v.w = got.w; v.h = got.h;
                    v.loadedMax = got.reqMax || 900; v.hiRes = true;
                    requestRender();
                } catch (e) {
                    v.upgradeFailedAt = Date.now();
                    log.info('bmw messages photo upgrade failed id=' + v.id + ' ' + String(e && e.message || e));
                } finally {
                    v.upgrading = false;
                }
            }
            async function loadViewerMedia(v) {
                const hit = mediaLru.get(v.id);
                if (hit && hit.slot) {
                    if (!v.playing && !(v.frameCount > 0)) {
                        v.slot = hit.slot; v.w = hit.w; v.h = hit.h;
                    }
                    v.hiRes = true; v.loadedMax = hit.reqMax || Math.max(hit.w || 0, hit.h || 0) || 900;
                    v.loading = false; v.error = null; v.loadFailed = false;
                    if (hit.duration) v.duration = hit.duration;
                    requestRender(); return;
                }
                if (hit && hit.none) mediaLru.delete(v.id); // explicit tap retries
                v.loading = true; v.loadFailed = false; requestRender();
                try {
                    const got = await fetchMedia(v.id, 900);
                    if (state.viewer !== v || v.closingAt) return;
                    // Race guard (8.33): if user tapped Play before /media
                    // landed, never overwrite live video frames with poster.
                    if (!v.playing && !(v.frameCount > 0)) {
                        v.slot = got.slot; v.w = got.w; v.h = got.h;
                    }
                    v.hiRes = true;
                    v.loadedMax = got.reqMax || 900;
                    if (got.duration) v.duration = got.duration;
                    v.loading = false; v.error = null; v.loadFailed = false;
                } catch (e) {
                    mediaLru.setNone(v.id, Date.now());
                    log.info('bmw messages viewer media failed id=' + v.id + ' ' + String(e && e.message || e));
                    if (state.viewer !== v) return;
                    v.loading = false;
                    // Keep the enlarged thumbnail; never show fetch/photo error text.
                    v.error = null;
                    v.loadFailed = true;
                }
                requestRender();
            }
            function openViewer(kind, id, label, thumb) {
                stopViewerTimer(); state.inertia = null;
                const v = { kind: kind, id: id, label: label || '', slot: 0, w: 0, h: 0,
                    loading: kind !== 'link', error: null, loadFailed: false, playing: false, t: 0,
                    frameT: 0, frameCount: 0, frameFailCount: 0, lastFrameAt: 0,
                    duration: null, ended: false, hiRes: false, loadedMax: 0,
                    upgrading: false, upgradeFailedAt: 0,
                    openedAt: Date.now(), closingAt: 0, zoom: 1, pan: { x: 0, y: 0 },
                    fromRect: thumb && thumb.rect ? thumb.rect : null,
                    url: kind === 'link' ? label : null };
                if (thumb && thumb.slot) { v.slot = thumb.slot; v.w = thumb.w; v.h = thumb.h; }
                const cached = kind !== 'link' ? mediaLru.get(id) : null;
                if (cached && cached.slot) {
                    v.slot = cached.slot; v.w = cached.w; v.h = cached.h;
                    v.hiRes = true; v.loadedMax = cached.reqMax || Math.max(cached.w || 0, cached.h || 0) || 900;
                    v.loading = false;
                    if (cached.duration) v.duration = cached.duration;
                }
                state.viewer = v;
                startAnim(260); requestRender();
                if (kind !== 'link' && !v.hiRes) loadViewerMedia(v);
            }
            function closeViewer() {
                const v = state.viewer; if (!v || v.closingAt) return;
                v.playing = false; stopViewerTimer();
                v.closingAt = Date.now(); startAnim(200); requestRender();
            }
            function waitVideoStep(ms) {
                return new Promise(function (res) {
                    const done = function () {
                        if (videoStepCancel === done) videoStepCancel = null;
                        res();
                    };
                    videoStepCancel = done;
                    scheduler.setTimeout('videoFrame', done, Math.max(30, ms || 30), true);
                });
            }
            async function playLoop(v, seq) {
                // Sequential: one frame in flight, next fetch starts only
                // after the current frame is decoded into slot 9200/9201.
                // Frame timestamps advance strictly from delivered frames
                // (clamped step), so the progress bar never falsely runs
                // across a static poster on slow links or failed frames.
                let isFirst = true;
                while (state.viewer === v && v.playing && seq === viewerSeq && !v.closingAt && pageVisible) {
                    if (!parkedOk(state.speed, state.speedAt, Date.now())) {
                        v.playing = false;
                        v.error = (state.speed === null || !state.speedAt)
                            ? 'Parked only (speed unknown)' : 'Parked only';
                        requestRender(); return;
                    }
                    const nowStart = Date.now();
                    const elapsedMs = v.lastFrameAt ? (nowStart - v.lastFrameAt) : 0;
                    const step = nextVideoFrameTime(v.frameT || v.t || 0, elapsedMs, v.duration, { first: isFirst });
                    if (step.ended) {
                        v.playing = false; v.ended = true; v.t = 0; v.frameT = 0; v.error = null;
                        requestRender(); return;
                    }
                    const reqT = step.t;
                    const frameAt = Date.now();
                    try {
                        let token = null;
                        token = hostToken();
                        const rb = await relayTryBinary('/frame?id=' + v.id + '&t=' + reqT.toFixed(2) + '&max=' + VIDEO_FRAME_MAX + '&bin=1' + gzParam(),
                            token, 16777216, 15000, 8000);
                        const r = parseMediaBody(rb.buf, rb.headers);
                        if (state.viewer !== v || seq !== viewerSeq || !v.playing || v.closingAt) return;
                        if (r && r.rgba && r.rgba.length === r.w * r.h * 4) {
                            v.frameFlip = !v.frameFlip;
                            const slot = v.frameFlip ? 9201 : 9200;
                            record.setImage(slot, r.w, r.h, r.rgba);
                            v.slot = slot; v.w = r.w; v.h = r.h; v.error = null; v.loadFailed = false;
                            v.t = reqT; v.frameT = reqT;
                            v.frameCount = (v.frameCount || 0) + 1;
                            v.frameFailCount = 0;
                            v.lastFrameAt = Date.now();
                            if (r.duration) v.duration = r.duration;
                            isFirst = false;
                            if (v.frameCount === 1) log.info('bmw messages video started id=' + v.id + ' ' + r.w + 'x' + r.h + ' dur=' + (v.duration || 0));
                        } else {
                            v.frameFailCount = (v.frameFailCount || 0) + 1;
                            log.info('bmw messages video frame parse failed id=' + v.id + ' t=' + reqT.toFixed(2) + ' n=' + v.frameFailCount);
                            if (v.frameFailCount >= VIDEO_MAX_CONSEC_FAILS) {
                                v.playing = false; v.error = null; v.loadFailed = true;
                                requestRender(); return;
                            }
                        }
                    } catch (e) {
                        log.info('bmw messages video frame failed id=' + v.id + ' t=' + reqT.toFixed(2) + ' ' + String(e && e.message || e));
                        if (state.viewer !== v || seq !== viewerSeq) return;
                        // Past the end the relay 404s: treat as ended when
                        // we have a duration, else stop quietly (log only).
                        if (v.duration && reqT >= v.duration - 0.3) {
                            v.playing = false; v.ended = true; v.t = 0; v.frameT = 0;
                        } else { v.playing = false; v.error = null; v.loadFailed = true; }
                        requestRender(); return;
                    }
                    requestRender();
                    const wait = Math.max(30, 200 - (Date.now() - frameAt));
                    await waitVideoStep(wait);
                }
            }
            function toggleVideo() {
                const v = state.viewer; if (!v || v.closingAt) return;
                if (v.playing) {
                    v.t = v.frameT != null ? v.frameT : (v.t || 0);
                    v.playing = false; stopViewerTimer(); requestRender(); return;
                }
                if (!parkedOk(state.speed, state.speedAt, Date.now())) {
                    v.error = (state.speed === null || !state.speedAt)
                        ? 'Parked only (speed unknown)' : 'Parked only';
                    requestRender(); return;
                }
                if (v.ended) { v.t = 0; v.frameT = 0; v.ended = false; }
                v.playing = true; v.error = null; v.loadFailed = false;
                v.frameFailCount = 0;
                v.startT = v.frameT || v.t || 0; v.startedAt = Date.now();
                v.lastFrameAt = Date.now();
                playLoop(v, ++viewerSeq);
                requestRender();
            }
            // Parked speed signal (optional; absence blocks video only).
            // Watch both instances; real field speedVehicleCentreOfGravity.
            function syncHostSpeed() {
                try {
                    const n = host.getSpeed && host.getSpeed();
                    if (typeof n === 'number' && isFinite(n)) { state.speed = n; state.speedAt = Date.now(); }
                } catch (e) {}
            }
            function setNote(msg) {
                state.note = msg;
                scheduler.setTimeout('note', function () { state.note = null; requestRender(); }, 2500);
                requestRender();
            }
            // Left nav rail actions (Home Back Settings Refresh), all real.
            function navHome() {
                if (state.viewer) closeViewer();
                setSettingsOpen(false); state.filter = 'all';
                state.knobFocus = 'left';
                state.listScrollPx = 0; state.scrollY = 0; state.swipeId = null;
                const vis = visibleConvs();
                if (vis.length) selectById(vis[0].id, false);
                requestRender();
            }
            function navBack() {
                const act = navBackAction(state);
                if (act === 'closeViewer') { closeViewer(); return true; }
                if (act === 'closeSettings') { setSettingsOpen(false); requestRender(); return true; }
                if (host.onBack) { host.onBack(); return true; }
                return false;
            }
            function navSettings() {
                if (state.viewer) closeViewer();
                setSettingsOpen(!state.settings); requestRender();
            }
            // host owns ctx.onBack; navBack exported via handlers
            const ROWS = 4; // Alex Dec 17: 4 people, bigger scale

            // One bounded animation task inside the consolidated scheduler:
            // ~30fps tick ONLY while visible and animating (viewer zoom, pill
            // morph, fades, inertia). New input cancels/retargets; never queues.
            let animUntil = 0;
            function animTick() {
                if (!pageVisible) { animUntil = 0; state.inertia = null; return; }
                const now = Date.now();
                if (state.inertia) stepInertia(now);
                if (state.viewer && state.viewer.closingAt &&
                    now - state.viewer.closingAt > 170) {
                    state.viewer = null;
                    dropSlotImage(9200); dropSlotImage(9201);
                }
                requestRender();
                if (now >= animUntil && !state.inertia &&
                    !(state.viewer && state.viewer.closingAt)) {
                    animUntil = 0;
                    scheduler.cancel('anim');
                }
            }
            function startAnim(durMs) {
                if (!pageVisible) return;
                animUntil = Math.max(animUntil, Date.now() + (durMs || 220));
                if (scheduler.has('anim')) return;
                scheduler.setInterval('anim', animTick, 33, 33, true);
            }
            function stepInertia(now) {
                const it = state.inertia; if (!it) return;
                const dt = Math.min(80, now - it.at); it.at = now;
                const delta = it.vel * dt / 1000;
                if (it.kind === 'thread') {
                    state.scrollY = Math.min(state.maxScrollY, Math.max(0, state.scrollY + delta));
                    state.scrollbarUntil = now + 700;
                    if (state.scrollY <= 0 || state.scrollY >= state.maxScrollY) it.vel = 0;
                } else {
                    state.listScrollPx = Math.min(state.listMaxPx, Math.max(0, state.listScrollPx + delta));
                    state.listScrollbarUntil = now + 700;
                    if (state.listScrollPx <= 0 || state.listScrollPx >= state.listMaxPx) it.vel = 0;
                }
                it.vel = inertiaStep(it.vel, dt);
                if (!it.vel) state.inertia = null;
            }
            function fling(kind, vel) {
                if (!vel || Math.abs(vel) < 140) { state.inertia = null; return; }
                state.inertia = { kind: kind, vel: Math.max(-2600, Math.min(2600, vel)), at: Date.now() };
                startAnim(900);
            }
            // Viewer owns touch while open: underlying row/media/link
            // buttons must not register (kit hit-test = first match, so
            // they used to steal Close/Play taps).
            function btn(id, x, y, w, h, fn, opts) {
                if (!FS || state.viewer || state.settings || state.tapbackPicker) return;
                if (w > 8 && h > 8) FS.button(cvRef, id, x, y, w, h, fn, opts || { r: 16, slop: 0 });
            }
            // Nav/settings/viewer controls register even while viewer or
            // settings is open (btn above suppresses the page under them).
            function navBtn(id, x, y, w, h, fn) {
                if (FS && w > 8 && h > 8) FS.button(cvRef, id, x, y, w, h, fn, { r: 16, slop: 0 });
            }
            let cvRef = null;
            async function fetchRelay() {
                if (!pageVisible || !hostActive() || relayBusy) return;
                relayBusy = true;
                const prevRelayOk = state.relayOk;
                try {
                    let token = null;
                    token = hostToken();
                    state.paired = !!token;
                    if (!token) { state.relayOk = false; relayBusy = false; return; }
                    const data = await relayTry('/messages', token);
                    state.tapbackBridgeHealthy = tapback.bridgeHealthy(data);
                    const sig = JSON.stringify(data.conversations || data.messages || []);
                    const changed = sig !== state._sig;
                    state._sig = sig;
                    // Anchor list scroll to first visible chat so a poll
                    // reorder cannot shift rows under finger/view.
                    const anchorVis = visibleConvs();
                    const anchorId = state.listScrollPx > 0 && anchorVis[state.listTop] ? anchorVis[state.listTop].id : null;
                    const anchorFrac = state.geom ? state.listScrollPx - state.listTop * state.geom.rowH : 0;
                    state.conversations = normalize(data);
                    state._changed = changed;
                    if (anchorId && state.geom) {
                        const newIds = visibleConvs().map(function (c) { return c.id; });
                        const maxPx = Math.max(0, newIds.length * state.geom.rowH - state.geom.rowsH);
                        state.listScrollPx = anchoredListScrollPx(newIds, anchorId, anchorFrac, state.geom.rowH, maxPx, state.listScrollPx);
                        state.listMaxPx = maxPx;
                    }
                    const keep = keepSelection(state.conversations, state.selectedId, state.hiddenIds);
                    state.selectedId = keep.id; state.selected = keep.idx;
                    // Auto-scroll: at newest (offset 0) stay pinned to newest
                    // as messages arrive. Scrolled up reading older: keep
                    // place by offsetting past the newly arrived messages.
                    const selConv = state.conversations[state.selected];
                    const newestWhen = selConv && selConv.messages.length
                        ? selConv.messages[selConv.messages.length - 1].when : 0;
                    if (newestWhen > state.lastSeenWhen && state.lastSeenWhen && state.scrollY > 0 && selConv) {
                        state.pendingFresh += selConv.messages.filter(function (m) { return m.when > state.lastSeenWhen; }).length;
                    }
                    if (newestWhen > state.lastSeenWhen && state.lastSeenWhen && state.scrollY === 0) {
                        state.threadAnimAt = Date.now(); startAnim(240);
                    }
                    if (newestWhen) state.lastSeenWhen = newestWhen;
                    state.relayOk = true; state.lastOkAt = Date.now();
                    ensureReactionIcons();
                    prefetchPhotos();
                    prefetchAvatars();
                    prefetchMedia();
                } catch (e) {
                    const errMsg = String(e && e.message || e);
                    state.relayOk = false;
                    log.info('bmw messages relay failed ' + errMsg);
                }
                relayBusy = false;
                if (state._changed !== false || prevRelayOk !== state.relayOk) requestRender(); state._changed = undefined;
            }
            /* Tapback picker (0.6.5): tap a bubble to open. Disabled
               with 'Reactions not enabled yet' until the relay payload
               reports the bridge healthy AND the message carries an
               exact chat/message GUID + part index. No optimistic
               badge: success only closes the picker and re-polls; the
               badge appears when the relay payload shows it back. */
            function openTapbackPicker(convId, msg) {
                const conv = convById(state.conversations, convId);
                if (!conv || !msg) return;
                const picker = tapback.pickerState(conv, msg, state.tapbackBridgeHealthy,
                    function (when) { return fmtWhen(when, Date.now()); });
                picker.busy = false; picker.error = '';
                const urls = extractUrls(msg.what || '');
                picker.url = urls.length ? urls[0] : null;
                state.tapbackPicker = picker;
                requestRender();
            }
            async function sendTapback(kind) {
                const picker = state.tapbackPicker;
                if (!picker || !picker.enabled || picker.busy) return;
                const body = tapback.buildRequest(picker.target, kind,
                    tapback.makeIdempotencyKey(Date.now()));
                if (!body) { picker.error = 'No exact target; nothing sent.'; requestRender(); return; }
                const token = hostToken();
                if (!token) { picker.error = 'Not paired; nothing sent.'; requestRender(); return; }
                picker.busy = true; picker.error = ''; requestRender();
                const order = endpointOrder(state.lastEndpoint);
                let sent = false, lastErr = null;
                for (let i = 0; i < order.length && !sent; i++) {
                    try {
                        await relayPost(endpointBase(order[i]), '/tapback', token, body, 8000);
                        rememberEndpoint(order[i]); sent = true;
                    } catch (e) { lastErr = e; }
                }
                picker.busy = false;
                if (sent) {
                    state.tapbackPicker = null;
                    setNote(kind === 'remove' ? 'Reaction removal requested' : 'Reaction requested');
                    fetchRelay();
                } else {
                    picker.error = 'Reaction not sent (' + String(lastErr && lastErr.message || 'relay error') + ')';
                    log.info('x7ai tapback not sent: ' + picker.error);
                    requestRender();
                }
            }
            function selectById(id, anchor) {
                const idx = indexOfId(state.conversations, id);
                if (idx >= 0) select(idx, anchor);
            }
            function select(idx, anchor) {
                const n = state.conversations.length;
                // No modulo wrap: select(-1) from a stale indexOf used
                // to jump to the oldest chat (8.23.2 Precision pop).
                if (!n || idx < 0 || idx >= n) return;
                if (state.selectedId !== state.conversations[idx].id) {
                    state.selectAnimAt = Date.now(); state.threadAnimAt = Date.now();
                    state.inertia = null; startAnim(260);
                }
                state.selected = idx;
                state.tapbackPicker = null;
                state.selectedId = state.conversations[state.selected].id;
                state.scrollY = 0; state.pendingFresh = 0; // open at newest
                const sc = state.conversations[state.selected];
                state.lastSeenWhen = sc && sc.messages.length ? sc.messages[sc.messages.length - 1].when : 0;
                prefetchMedia();
                if (anchor !== false) {
                    const rowH = state.geom ? state.geom.rowH : 87;
                    const rowsH = state.geom ? state.geom.rowsH : ROWS * rowH;
                    const visIdx = visibleConvs().findIndex(function (c) { return c.id === state.selectedId; });
                    state.listScrollPx = anchorScrollPx(visIdx, rowH, rowsH, state.listScrollPx);
                }
                requestRender();
            }

            function visibleConvs() {
                const all = state.conversations.filter(function (c) { return state.hiddenIds.indexOf(c.id) < 0; });
                if (state.filter === 'groups') return all.filter(function (c) { return c.group; });
                return all;
            }
            function fadeHex(until) {
                const leftMs = until - Date.now();
                const a = Math.round(0x59 * Math.min(1, Math.max(0, leftMs / 450)));
                return ALPHA_HEX[a];
            }
            const REACTION_SLOT_BASE = 9300;
            let reactionIconsReady = false;
            function ensureReactionIcons() {
                if (reactionIconsReady || !record || typeof record.setImage !== 'function') return;
                const buffers = decodeReactionIcons();
                Object.keys(buffers).forEach(function (type) {
                    record.setImage(REACTION_SLOT_BASE + (Number(type) - 2000), 40, 40, buffers[type]);
                });
                reactionIconsReady = Object.keys(buffers).length > 0;
            }
            function draw() {
                const nowMs = Date.now();
                const cv = ctx.canvas(1600, 520); cvRef = cv;
                const fullH = 520 + (cv.extra || 0);
                const textScale = cv.textScale || 1;
                const A = FS ? FS.area(cv) : { x: 96, y: 46, right: 1580, bottom: 512, w: 1484, h: 466, own: false };
                // Geometry changed since last frame (resume, renderer
                // placement, cv.extra): layout below already uses the
                // current FS.area, and one trailing frame at settled
                // geometry guarantees correct size with no touch.
                if (areaTracker.changed(areaKey(A, cv.extra, cv.place))) scheduleRender(250);
                const txtOn = function (target, s, x, y, size, color, bold, align) {
                    const opts = (bold ? activeTxtOpts.bold : activeTxtOpts.label)[align || 'left'];
                    target.text(clean(s), x, y, size, color, opts);
                };
                const measureW = function (s, size, bold) {
                    const t = clean(s);
                    if (!t) return 0;
                    if (cv && typeof cv.textWidth === 'function') {
                        const opts = (bold ? activeTxtOpts.bold : activeTxtOpts.label).left;
                        const w = cv.textWidth(t, size, opts);
                        if (w > 0) return w;
                    }
                    return textWidth(t, size);
                };
                const txt = function (s, x, y, size, color, bold, align) {
                    txtOn(cv, s, x, y, size, color, bold, align);
                };
                const rrOn = function (target, x, y, w, h, r, c) { target.roundRect(x, y, w, h, r, c); };
                const rr = function (x, y, w, h, r, c) { cv.roundRect(x, y, w, h, r, c); };
                const discOn = function (target, cx, cy, r, c) { target.circle(cx, cy, r, c); };
                const disc = function (cx, cy, r, c) { cv.circle(cx, cy, r, c); };
                const reactionBadgeX = function (m, badge, bubbleX, bubbleW) {
                    return m.from_me ? bubbleX - 12 : bubbleX + bubbleW - badge.width + 12;
                };
                const drawReactionBadge = function (target, m, badge, bubbleX, bubbleY, bubbleW) {
                    if (!badge || !badge.count) return null;
                    ensureReactionIcons();
                    const bx = reactionBadgeX(m, badge, bubbleX, bubbleW);
                    const by = bubbleY - 28;
                    const cy = by + 23;
                    // Standard iOS tapback: gray circular badge(s) overlapping
                    // the top corner, with small trailing dots toward bubble.
                    badge.types.forEach(function (type, i) {
                        const cx = bx + 23 + i * 28;
                        discOn(target, cx, cy, 25, hasBg ? '#11141a' : UI_THEME.chatBg);
                        discOn(target, cx, cy, 23, '#3a3f4a');
                        const slot = REACTION_SLOT_BASE + (Math.min(2005, Math.max(2000, type)) - 2000);
                        if (reactionIconsReady && target.image) target.image(slot, cx - 15, cy - 15, 30, 30);
                        else txtOn(target, type === 2000 ? '<3' : (type === 2004 ? '!!' : '?'), cx, cy + 7, 18, '#ffffff', true, 'center');
                    });
                    const dotX = m.from_me ? bubbleX + 7 : bubbleX + bubbleW - 7;
                    discOn(target, dotX, by + 50, 5, '#3a3f4a');
                    discOn(target, dotX + (m.from_me ? -2 : 2), by + 60, 3, '#3a3f4a');
                    return { x: bx, y: by, w: badge.width, h: 46 };
                };
                const drawReactionDetail = function (target, m, x, y, w) {
                    const reactions = normalizeReactions(m.reactions);
                    const pw = Math.min(w, 340);
                    const px = m.from_me ? x + w - pw : x;
                    rrOn(target, px, y, pw, 12 + reactions.length * 34, 16, '#232833f2');
                    reactions.forEach(function (r, i) {
                        const ry = y + 6 + i * 34;
                        discOn(target, px + 22, ry + 16, 15, r.from_me ? '#0a84ff' : '#4a5568');
                        txtOn(target, avatarInitials(r.who), px + 22, ry + 22, 13, '#ffffff', true, 'center');
                        txtOn(target, trunc(r.who, 24), px + 46, ry + 23, 18, '#e8edf5', false);
                        const slot = REACTION_SLOT_BASE + (Math.min(2005, Math.max(2000, r.type)) - 2000);
                        if (reactionIconsReady && target.image) target.image(slot, px + pw - 40, ry + 1, 30, 30);
                    });
                };
                // 3-column luminance stepping (8.31.0) in Default mode;
                // edge-to-edge blurred/darkened photo or tinted color in 8.34.0 modes.
                const bg = state.bg || bgTheme.BG_DEFAULTS;
                const exactBgReady = bg.mode !== 'default' && syncActiveBackground();
                const hasBg = bg.mode !== 'default' && (exactBgReady || bgQueue.hasAnyActiveBgUploaded());
                const ST = bgTheme.SOFT_THEME;
                if (cv.bgStart) cv.bgStart();
                if (hasBg && cv.image) {
                    cv.fillRect(0, 0, 1600, fullH, '#000000');
                    if (bgTheme.alignEnabledForMode(bg.mode)) {
                        const bgR = bgTheme.photoBgDrawRect(fullH, bg, bg.mode);
                        cv.image(bgTheme.BG_SLOT, bgR.x, bgR.y, bgR.w, bgR.h);
                    } else {
                        cv.image(bgTheme.BG_SLOT, 0, 0, 1600, fullH);
                    }
                    const darkA = bgTheme.darknessAlphaByte(bg.darkness);
                    if (darkA > 0) cv.fillRect(0, 0, 1600, fullH, '#000000' + ALPHA_HEX[darkA]);
                } else {
                    cv.fillRect(0, 0, 1600, fullH, UI_THEME.railBg);
                }
                if (cv.bgEnd) cv.bgEnd('repeat');

                const all = state.conversations.filter(function (c) { return state.hiddenIds.indexOf(c.id) < 0; });
                const convs = state.filter === 'groups' ? all.filter(function (c) { return c.group; }) : all;
                const RL = railLayout(A, 88);
                const top = RL.top, bottom = RL.bottom, right = RL.right;
                const railX = RL.railX, railW = RL.railW;
                const left = RL.left; // content right of the nav rail
                const palette = ['#3a4457', '#394c66', '#4a4463', '#33525c', '#544650', '#44524a'];
                const colorFor = function (who) {
                    const hit = colorForCache.get(who);
                    if (hit !== undefined) return hit;
                    let h = 7;
                    for (let i = 0; i < who.length; i++) h = (h * 31 + who.charCodeAt(i)) >>> 0;
                    const col = palette[h % palette.length];
                    colorForCache.set(who, col);
                    return col;
                };
                const avatarOn = function (target, cx, cy, r, who, avatarId, twoInitials) {
                    const av = avatarId ? avatarLru.get(avatarId) : null;
                    if (av && av.slot && target.image) {
                        // Dark backing disc: light contact photos washed out
                        // against stone bg in car photo. Circle-alpha on top.
                        discOn(target, cx, cy, r, '#232936');
                        target.image(av.slot, cx - r, cy - r, 2 * r, 2 * r);
                        return;
                    }
                    if (avatarId) ensureAvatar(avatarId); // nonblocking; initials until arrival
                    discOn(target, cx, cy, r, colorFor(who));
                    const init = avatarInitials(who, !!twoInitials);
                    const fontSize = Math.round(r * (init.length > 1 ? 0.78 : 0.95));
                    txtOn(target, init, cx, cy + Math.round(fontSize * 0.36), fontSize, '#ffffff', init.length > 1, 'center'); // letters only: unresolved number never shows as digit
                };
                const avatar = function (cx, cy, r, who, avatarId) { avatarOn(cv, cx, cy, r, who, avatarId, false); };
                const convAvatarOn = function (target, cx, cy, r, conv, haloBg) {
                    if (conv && conv.avatar_id) {
                        avatarOn(target, cx, cy, r, conv.who, conv.avatar_id, false);
                        return;
                    }
                    const members = groupMembers(conv, 3);
                    if (members.length > 1) {
                        const spots = groupAvatarSpots(cx, cy, r, members.length);
                        for (let mi = members.length - 1; mi >= 0; mi--) {
                            const sp = spots[mi];
                            const mInfo = members[mi];
                            discOn(target, sp.x, sp.y, sp.r + 2, haloBg);
                            avatarOn(target, sp.x, sp.y, sp.r, mInfo.name, mInfo.avatarId, mi === 0);
                        }
                        return;
                    }
                    avatarOn(target, cx, cy, r, conv ? conv.who : '?', conv ? conv.avatar_id : null, false);
                };
                const convAvatarKey = function (conv) {
                    if (!conv) return 'none';
                    if (conv.avatar_id) {
                        const e = avatarLru.peek(conv.avatar_id);
                        return e && e.slot ? ('s:' + e.slot + ':' + slotImageVer(e.slot) + ':' + (e.at || 0)) : 's:none';
                    }
                    const members = groupMembers(conv, 3);
                    if (members.length > 1) {
                        return 'g:' + members.map(function (mInfo) {
                            const e = mInfo.avatarId ? avatarLru.peek(mInfo.avatarId) : null;
                            return mInfo.name + '=' + (e && e.slot ? (e.slot + ':' + slotImageVer(e.slot)) : 'n');
                        }).join(',');
                    }
                    return 's:none';
                };
                const panelY = top, panelH = bottom - panelY; // no app top row: BMW native bar has title/clock
                // Left nav rail flush to the screen edge under the BMW
                // status strip, replacing the stock arrow column: icon +
                // text (Alex Dec 19). Vector icons: car font has no
                // glyphs. Active = white icon/label on pill.
                const drawNavIcon = function (kind, cx, cy, color) {
                    const lw = 3.5;
                    if (kind === 'home') {
                        cv.polyline([[cx - 15, cy + 1], [cx, cy - 14], [cx + 15, cy + 1]], lw, color);
                        cv.line(cx - 11, cy - 3, cx - 11, cy + 13, lw, color);
                        cv.line(cx + 11, cy - 3, cx + 11, cy + 13, lw, color);
                        cv.line(cx - 11, cy + 13, cx + 11, cy + 13, lw, color);
                        cv.strokeRoundRect(cx - 4, cy + 3, 8, 10, 2, 3, color);
                    } else if (kind === 'back') {
                        cv.polyline([[cx + 6, cy - 13], [cx - 8, cy], [cx + 6, cy + 13]], lw, color);
                        cv.line(cx - 8, cy, cx + 15, cy, lw, color);
                    } else if (kind === 'settings') {
                        cv.arc(cx, cy, 6, 9.5, 0, 360, color);
                        for (let a = 0; a < 8; a++) {
                            const th = a * Math.PI / 4;
                            cv.line(cx + Math.sin(th) * 11, cy - Math.cos(th) * 11,
                                    cx + Math.sin(th) * 15, cy - Math.cos(th) * 15, lw, color);
                        }
                        disc(cx, cy, 2.6, color);
                    } else { // refresh: bold ~296 deg arc + filled arrowhead at top-right
                        const g = refreshIconGeometry(cx, cy);
                        cv.arc(cx, cy, g.r0, g.r1, g.a0, g.a1, color, { round: true });
                        if (typeof cv.triangle === 'function') cv.triangle(g.head, color);
                        else if (typeof cv.quad === 'function') cv.quad([g.head[0], g.head[0], g.head[1], g.head[2]], color);
                        else cv.polyline([g.head[1], g.head[0], g.head[2]], 3.2, color);
                    }
                };
                const drawRail = function () {
                    if (host.drawRail) host.drawRail(cv, {
                        railX: railX, railW: railW, panelY: panelY, panelH: panelH,
                        fullH: fullH, hasBg: hasBg, relayOk: state.relayOk,
                        txt: txt, measureW: measureW, rr: rr, disc: disc, navBtn: navBtn
                    });
                };
                if (!all.length && !state.settings) {
                    if (!hasBg) cv.fillRect(left, 0, 1600 - left, fullH, UI_THEME.chatBg);
                    drawRail();
                    const empty = emptyStateText();
                    wrap(empty.text, 64, 2).forEach(function (l, i) {
                        txt(l, (left + right) / 2, panelY + panelH / 2 - 12 + i * 40, 30, empty.color, false, 'center');
                    });
                    return cv;
                }
                if (all.length && !state.settings) {
                const listW = state.expanded ? 0 : Math.round((right - left) * 0.36);
                const threadX = state.expanded ? left : left + listW;
                const threadW = right - threadX;
                const headerH = hasBg ? HEADER_H + 18 : HEADER_H;
                const headerBottomY = panelY + headerH;
                const selConv = convById(all, state.selectedId); // by id: selected indexes unfiltered list
                const softGap = hasBg ? 14 : 0;
                const softPad = hasBg ? 12 : 0;
                const lpX = hasBg ? left + softPad : left;
                const lpW = hasBg ? listW - softPad - Math.round(softGap / 2) : listW;
                const lpY = hasBg ? panelY + 8 : 0;
                const lpH = hasBg ? panelH - 12 : fullH;
                const cpX = hasBg ? (state.expanded ? left + softPad : threadX + Math.round(softGap / 2)) : threadX;
                const cpW = hasBg ? (right - cpX - 8) : (1600 - threadX);
                const cpY = hasBg ? panelY + 8 : 0;
                const cpH = hasBg ? panelH - 12 : fullH;
                const divCol = hasBg ? ST.divider : UI_THEME.divider;
                const selFillCol = hasBg ? ST.selectedFill : UI_THEME.activePill;
                const panelBgCol = hasBg ? ST.panelGlass : UI_THEME.listBg;
                const chatBgCol = hasBg ? ST.panelGlass : UI_THEME.chatBg;
                const listMaskCol = hasBg ? ST.panelGlass : UI_THEME.listBg;
                const chatMaskCol = hasBg ? ST.panelGlass : UI_THEME.chatBg;

                // Paint 3-column luminance stepping (Default) or soft floating glass panels (8.34.0).
                if (!hasBg) {
                    if (!state.expanded) cv.fillRect(left, 0, listW, fullH, UI_THEME.listBg);
                    cv.fillRect(threadX, 0, 1600 - threadX, fullH, UI_THEME.chatBg);
                } else {
                    if (!state.expanded) rr(lpX, lpY, lpW, lpH, 22, panelBgCol);
                    rr(cpX, cpY, cpW, cpH, 22, chatBgCol);
                }

                /* list column (#191d26); fractional drag scroll */
                if (!state.expanded) {
                    const rowsTop = headerBottomY;
                    const rowH = Math.floor((panelY + panelH - rowsTop - LIST_BOTTOM_PAD) / ROWS);
                    const rowsH = rowH * ROWS;
                    state.listMaxPx = Math.max(0, convs.length * rowH - rowsH);
                    state.listScrollPx = Math.min(Math.max(0, state.listScrollPx), state.listMaxPx);
                    state.listTop = Math.floor(state.listScrollPx / rowH);
                    const frac = state.listScrollPx - state.listTop * rowH;
                    state.geom = { left: left, railW: railW, right: right, listW: listW,
                        headerBottomY: headerBottomY, rowsTop: rowsTop, rowH: rowH, rowsH: rowsH,
                        threadX: threadX, threadW: threadW, expanded: state.expanded,
                        ids: convs.slice(state.listTop, state.listTop + ROWS + 1).map(function (c) { return c.id; }) };
                    if (!convs.length) txt('No chats in this filter', left + 24, rowsTop + 48, 21, '#8e96a6', false);
                    if (hasBg && typeof cv.clip === 'function') cv.clip(lpX, rowsTop, lpW, rowsH);
                    for (let vi = 0; vi < ROWS + 1; vi++) {
                        const i = state.listTop + vi;
                        if (i >= convs.length) break;
                        const c = convs[i], y = rowsTop + vi * rowH - frac;
                        if (y + rowH <= rowsTop || y >= rowsTop + rowsH) continue;
                        const sel = selConv && c.id === selConv.id;
                        const nextSel = i + 1 < convs.length && selConv && convs[i + 1].id === selConv.id;
                        if (sel) {
                            if (state.selPillY === null || Math.abs(state.selPillY - y) > rowH * 4)
                                state.selPillY = y;
                            else if (Math.abs(state.selPillY - y) > 1) {
                                state.selPillY += (y - state.selPillY) * 0.38;
                                startAnim(120);
                            } else state.selPillY = y;
                        }
                        const rowSwiped = state.swipeId === c.id;
                        const rowSw = rowSwiped ? Math.round(104 * animProgress(state.swipeAnimAt, 180, nowMs)) : 0;
                        const avKey = convAvatarKey(c);
                        const rowTime = fmtWhen(c.when, nowMs);
                        const rowHasDiv = !sel && i < convs.length - 1 && !nextSel;
                        const rowPillY = sel ? state.selPillY : 0;
                        const rowKey = [
                            c.id, c.who, c.group ? 1 : 0, c.preview, rowTime, avKey,
                            sel ? 1 : 0, rowHasDiv ? 1 : 0, rowPillY,
                            rowSw, lpX, lpW, y, rowH, textScale, hasBg ? 1 : 0
                        ].join('|');
                        recordOrReplay(cv, rowRenderCache, rowKey, function (target) {
                            if (sel) rrOn(target, lpX + 10, rowPillY + 5, lpW - 20, rowH - 10, 18, selFillCol);
                            else if (rowHasDiv) target.fillRect(lpX + (hasBg ? 94 : 106), y + rowH - 1, lpW - (hasBg ? 114 : 126), 1, divCol);
                            convAvatarOn(target, lpX + (hasBg ? 52 : 64), y + rowH / 2, 28, c, sel ? '#2a303c' : (hasBg ? '#0a0f18' : UI_THEME.listBg));
                            txtOn(target, trunc(c.who, 20), lpX + (hasBg ? 94 : 106), y + Math.round(rowH * 0.43), UI_TYPE.rowName.size, '#ffffff', UI_TYPE.rowName.bold);
                            txtOn(target, rowTime, lpX + lpW - (hasBg ? 20 : 22), y + Math.round(rowH * 0.43), UI_TYPE.rowTime.size, '#8e96a6', UI_TYPE.rowTime.bold, 'right');
                            txtOn(target, trunc(c.preview, 32), lpX + (hasBg ? 94 : 106), y + Math.round(rowH * 0.76), UI_TYPE.rowPreview.size, '#9ba3b2', UI_TYPE.rowPreview.bold);
                            if (rowSwiped) {
                                rrOn(target, lpX + lpW - 20 - rowSw, y + 8, rowSw, rowH - 16, 16, '#ff453a');
                                if (rowSw > 70) txtOn(target, 'Delete', lpX + lpW - 72, y + rowH / 2 + 7, 19, '#ffffff', true, 'center');
                            }
                        });
                        if (rowSwiped) {
                            btn('del' + c.id, lpX + lpW - 124, Math.max(rowsTop, y + 8), 104, Math.min(rowH - 16, rowsTop + rowsH - Math.max(rowsTop, y + 8)), function () { hideChat(c); }, { r: 16, slop: 0 });
                        }
                        if (FS) {
                            const by = Math.max(rowsTop, y + 2);
                            const bh = Math.min(y + rowH - 2, rowsTop + rowsH) - by;
                            if (bh > 12) btn('row' + c.id, lpX + 10, by, lpW - 20 - (state.swipeId === c.id ? 116 : 0), bh, function () {
                                // Release after a list drag lands on a
                                // different row than touch-down: ignore.
                                if (Date.now() < state.suppressRowTapUntil) return;
                                // Only the touch-down row may select:
                                // release drift / poll reorder guard.
                                if (!tapRowAllowed(state.downRowId, state.downRowAt, c.id, Date.now())) return;
                                if (state.swipeId && state.swipeId !== c.id) state.swipeId = null;
                                selectById(c.id, false); // id, not stale closure object (8.23.2)
                            }, { r: 18, slop: 0 });
                        }
                    }
                    // Header mask bar over partial top row, then title + All/Groups segmented pill.
                    if (hasBg && typeof cv.noclip === 'function') cv.noclip();
                    if (!hasBg) {
                        cv.fillRect(left, 0, listW, headerBottomY, UI_THEME.listBg);
                    }
                    txt('Messages', lpX + 24, panelY + (hasBg ? 52 : 39), UI_TYPE.title.size, '#ffffff', UI_TYPE.title.bold);
                    // Subtle knob focus indicator (left list): short BMW blue underline below Messages title.
                    if (!state.viewer && !state.settings && state.knobFocus === 'left') {
                        rr(lpX + 24, panelY + (hasBg ? 62 : 46), 40, 3, 1.5, ST.focusIndicator);
                    }
                    const segX = lpX + 22, segY = panelY + (hasBg ? 72 : 52), segH = 36, segPad = 3;
                    const segW = hasBg ? Math.max(202, lpW - 44) : 202, halfW = Math.floor((segW - segPad * 2) / 2);
                    rr(segX, segY, segW, segH, 18, hasBg ? ST.segTrack : UI_THEME.railBg);
                    if (!hasBg) cv.strokeRoundRect(segX, segY, segW, segH, 18, 1, UI_THEME.divider);
                    const filters = [['all', 'All'], ['groups', 'Groups']];
                    filters.forEach(function (f, fi) {
                        const sx = segX + segPad + fi * halfW;
                        const on = state.filter === f[0];
                        if (on) rr(sx, segY + segPad, halfW, segH - segPad * 2, 15, hasBg ? ST.segActive : UI_THEME.activePill);
                        txt(f[1], sx + halfW / 2, segY + 24, UI_TYPE.seg.size, on ? '#ffffff' : '#8e96a6', on ? UI_TYPE.seg.activeBold : false, 'center');
                        btn('filter' + f[0], sx, segY, halfW, segH, function () {
                            state.filter = f[0]; state.listScrollPx = 0; state.note = null;
                            requestRender();
                        }, { r: 15, slop: 0 });
                    });
                    // List header bottom hairline aligned with chat header hairline.
                    if (hasBg) cv.fillRect(lpX + 18, headerBottomY - 1, lpW - 36, 1, divCol);
                    else cv.fillRect(left, headerBottomY - 1, listW, 1, UI_THEME.divider);
                    // Bottom fade mask dissolving scrolling rows into 16px list bottom padding (8.31.0).
                    const listMaskTop = rowsTop + rowsH;
                    if (!hasBg) {
                        if (typeof cv.gradientRect === 'function') {
                            cv.gradientRect(left, listMaskTop - LIST_FADE_H, listW, LIST_FADE_H, [
                                [0, UI_THEME.listBg + '00'],
                                [1, UI_THEME.listBg + 'ff']
                            ]);
                        }
                        cv.fillRect(left, listMaskTop, listW, Math.max(0, fullH - listMaskTop), UI_THEME.listBg);
                    } else {
                        // In glass mode, keep the floating panel surface uniform and seamless (no dark corner band).
                    }
                    // Brief iOS-style list scrollbar while scrolling.
                    if (state.listMaxPx > 0 && Date.now() < state.listScrollbarUntil) {
                        const thumbH = Math.max(44, Math.round(rowsH * rowsH / (convs.length * rowH)));
                        const thumbY = rowsTop + Math.round((rowsH - thumbH) * state.listScrollPx / state.listMaxPx);
                        rr(lpX + lpW - 10, thumbY, 5, thumbH, 2, '#ffffff' + fadeHex(state.listScrollbarUntil));
                    }
                    if (state.note) txt(state.note,
                        lpX + 24, panelY + panelH - 12, 16, '#9ba3b2', false);
                    if (state.lastHidden && state.note) {
                        rr(lpX + lpW - 104, panelY + panelH - 44, 84, 34, 17, UI_THEME.controlFill);
                        txt('Undo', lpX + lpW - 62, panelY + panelH - 21, 17, '#ffffff', true, 'center');
                        btn('undoHide', lpX + lpW - 104, panelY + panelH - 44, 84, 34, function () {
                            state.hiddenIds = state.hiddenIds.filter(function (id) { return id !== state.lastHidden.id; });
                            saveHidden(); state.lastHidden = null; state.note = null; requestRender();
                        }, { r: 17, slop: 0 });
                    }
                }

                /* thread column (#1f2430 Default, floating glass panel 8.34.0) - isolated sub-recording cache */
                const c = selConv;
                const sub = [c.service, c.group ? 'group' : ''].filter(Boolean).join('  ');
                const innerX = cpX + 26, innerW = cpW - 52;
                const availTop = headerBottomY + 14, availBottom = panelY + panelH - CHAT_BOTTOM_PAD; // 18px chat bottom padding (8.31.0)
                const availH = availBottom - availTop;
                const threadShift = Math.round((1 - animProgress(state.threadAnimAt, 240, nowMs)) * 20);
                const threadSbActive = Date.now() < state.scrollbarUntil;
                const threadSbHex = threadSbActive ? fadeHex(state.scrollbarUntil) : '';
                const headAvKey = convAvatarKey(c);
                const knobRight = !state.viewer && !state.settings && state.knobFocus === 'right' ? 1 : 0;
                const msgSig = c.messages.map(function (m) {
                    const tid = mediaThumbId(m);
                    const ph = tid ? photoLru.peek(tid) : null;
                    const phFade = ph && ph.slot ? (1 - animProgress(ph.at, 200, nowMs)) : 0;
                    const phKey = ph && ph.slot ? (ph.slot + ':' + slotImageVer(ph.slot) + ':' + (phFade > 0.02 ? ALPHA_HEX[Math.round(200 * phFade)] : '')) : (tid ? 'pnone' : '');
                    return [m.when, m.from_me ? 1 : 0, m.delivered ? 1 : 0, m.photo_id || '', m.video_id || '', m.who, m.what, phKey, reactionSig(m.reactions), state.expandedReactions[m.msg_id || m.when] ? 1 : 0].join('~');
                }).join(';');
                const paneKey = [
                    c.id, c.who, c.group ? 1 : 0, sub, headAvKey,
                    state.scrollY, state.pendingFresh, threadShift,
                    threadSbHex, state.expanded ? (state.note || '') : '',
                    state.expanded ? 1 : 0, cpX, cpW, panelY, panelH, fullH, textScale,
                    hasBg ? 1 : 0, knobRight,
                    easternDayKey(easternParts(Math.floor(nowMs / 1000))),
                    msgSig
                ].join('|');
                cv.scroll = true;
                let cachedPane = (typeof cv.append === 'function' && record && typeof record.Recorder === 'function' && state.pendingFresh === 0)
                    ? threadPaneCache.get(paneKey) : null;
                if (cachedPane) {
                    cv.append(cachedPane.snap);
                    state.maxScrollY = cachedPane.maxScrollY;
                    state.scrollY = cachedPane.scrollY;
                    cachedPane.btns.forEach(function (bDef) { btn(bDef.id, bDef.x, bDef.y, bDef.w, bDef.h, bDef.fn, bDef.opts); });
                } else {
                    const paneBtns = [];
                    const paintThreadPane = function (tcv) {
                        const drawThreadHeader = function () {
                            // Opaque chat header mask in Default mode; seamless uniform glass in 8.34.0 modes.
                            if (!hasBg) {
                                tcv.fillRect(threadX, 0, 1600 - threadX, headerBottomY, UI_THEME.chatBg);
                            }
                            const hdrShift = hasBg ? 13 : 0;
                            convAvatarOn(tcv, cpX + 52, panelY + Math.round(HEADER_H / 2) + hdrShift, 28, c, hasBg ? '#0e1420' : UI_THEME.chatBg);
                            if (sub) {
                                txtOn(tcv, trunc(c.who, 26), cpX + 94, panelY + 46 + hdrShift, UI_TYPE.chatName.size, '#ffffff', UI_TYPE.chatName.bold);
                                if (knobRight) rrOn(tcv, cpX + 94, panelY + 53 + hdrShift, 40, 3, 1.5, ST.focusIndicator);
                                txtOn(tcv, sub, cpX + 94, panelY + (knobRight ? 74 : 70) + hdrShift, UI_TYPE.chatSub.size, '#8e96a6', UI_TYPE.chatSub.bold);
                            } else {
                                txtOn(tcv, trunc(c.who, 26), cpX + 94, panelY + 58 + hdrShift, UI_TYPE.chatName.size, '#ffffff', UI_TYPE.chatName.bold);
                                if (knobRight) rrOn(tcv, cpX + 94, panelY + 66 + hdrShift, 40, 3, 1.5, ST.focusIndicator);
                            }
                            // Header bottom hairline aligned pixel-for-pixel with list header.
                            if (hasBg) tcv.fillRect(cpX + 20, headerBottomY - 1, cpW - 40, 1, divCol);
                            else tcv.fillRect(threadX, headerBottomY - 1, 1600 - threadX, 1, UI_THEME.divider);
                            if (!hasBg && !state.expanded) tcv.fillRect(threadX, 0, 1, headerBottomY, UI_THEME.divider);
                            // No Expand button (Alex Dec 17): split view only.
                        };
                        const blocks = [];
                        const maxBw = Math.round(innerW * 0.68);
                        let prevWhen = 0;
                        c.messages.forEach(function (m) {
                            if (needsTimeSeparator(prevWhen, m.when))
                                blocks.push({ m: m, kind: 'sep', lines: [], bh: 34 });
                            if (m.when) prevWhen = m.when;
                            const hasCaption = shouldShowCaptionBubble(m);
                            const showName = !m.from_me && (c.group || (m.who && m.who !== c.who));
                            const thumbId = mediaThumbId(m);
                            const rBadge = reactionBadge(m.reactions);
                            const rExpanded = !!state.expandedReactions[m.msg_id || m.when];
                            const rDetailH = rExpanded && rBadge.count ? 12 + rBadge.count * 34 : 0;
                            const rReserve = rBadge.count ? (showName ? 42 : 24) : 0;
                            if (m.photo_id || m.video_id) {
                                // Photo fills its width at cropped aspect (never
                                // stretched, never letterboxed in a wider bubble);
                                // caption is a separate bubble below (Alex Dec 17).
                                const pw = Math.min(340, maxBw);
                                const slot = photoLru.peek(thumbId);
                                const aspect = slot && slot.w ? slot.w / slot.h : 1.75;
                                const ph = Math.round(pw / aspect);
                                blocks.push({ m: m, kind: 'photo', lines: [], showName: showName,
                                    pw: pw, ph: ph, bh: (showName ? 24 : 0) + rReserve + ph + (hasCaption ? 0 : rDetailH), rBadge: rBadge, rExpanded: rExpanded, rReserve: rReserve, rDetailH: hasCaption ? 0 : rDetailH,
                                    photoOnly: !hasCaption });
                            }
                            if (hasCaption) {
                                const capShowName = (m.photo_id || m.video_id) ? false : showName;
                                const bKey = F_REG + '|' + maxBw + '|' + (capShowName ? 1 : 0) + '|' + m.what;
                                let bm = bubbleBlockCache.get(bKey);
                                if (!bm) {
                                    const lines = wrap(m.what, 42, 3);
                                    const size = bubbleSize(lines, '', maxBw, measureW); // B: separator carries time
                                    bm = {
                                        lines: lines,
                                        bw: size.bw,
                                        timeOwnLine: size.timeOwnLine,
                                        bh: size.bh + (capShowName ? 24 : 0),
                                        urls: extractUrls(m.what)
                                    };
                                    bubbleBlockCache.set(bKey, bm);
                                }
                                blocks.push({ m: m, kind: 'text', lines: bm.lines,
                                    showName: capShowName, bw: bm.bw, timeOwnLine: bm.timeOwnLine,
                                    bh: bm.bh + (!(m.photo_id || m.video_id) ? rReserve : 0) + rDetailH, urls: bm.urls, rBadge: rBadge, rExpanded: rExpanded, rReserve: rReserve, rDetailH: rDetailH });
                            }
                        });
                        const extraBottom = (blocks.length && blocks[blocks.length-1].m.from_me && blocks[blocks.length-1].m.delivered) ? 24 : 0;
                        if (state.pendingFresh > 0 && state.scrollY > 0) {
                            // Keep reading place: shift by fresh bubble heights.
                            let add = 0;
                            blocks.slice(-state.pendingFresh).forEach(function (b) { add += b.bh + 14; });
                            state.scrollY += add;
                        }
                        state.pendingFresh = 0;
                        const layout = threadLayout(blocks.map(function (b) { return b.bh; }), availH, state.scrollY, extraBottom);
                        state.scrollY = layout.scrollY; state.maxScrollY = layout.maxScrollY;
                        // Partially visible bubbles draw too (8.25 fluidity);
                        // header mask + bottom strip cover overflow, buttons use
                        // the clipped rect.
                        const show = layout.items.filter(function (it) {
                            return it.visible && it.y + blocks[it.index].bh > 0 && it.y < availH;
                        })
                            .map(function (it) { const b = blocks[it.index]; b._y = availTop + it.y + threadShift; b._idx = it.index; return b; });
                        if (hasBg && typeof tcv.clip === 'function') tcv.clip(cpX, availTop - 4, cpW, availH + 12);
                        show.forEach(function (b) {
                            const my = b._y;
                            const m = b.m;
                            const timeTxt = fmtWhen(m.when, nowMs);
                            const isLast = b._idx === blocks.length - 1;
                            const showDelivered = isLast && m.from_me && state.scrollY === 0 && m.delivered;
                            if (b.kind === 'sep') {
                                const sepKey = 'sep|' + F_BOLD + '|' + timeTxt + '|' + innerX + '|' + innerW + '|' + my + '|' + textScale;
                                recordOrReplay(tcv, bubbleRenderCache, sepKey, function (target) {
                                    txtOn(target, timeTxt, innerX + innerW / 2, my + 22, UI_TYPE.sep.size, '#8e96a6', UI_TYPE.sep.bold, 'center');
                                });
                            } else if (b.kind === 'photo') {
                                const thumbId = mediaThumbId(m);
                                if (thumbId) ensurePhoto(thumbId); // video poster too (8.25)
                                const py = my + (b.showName ? 24 : 0) + (b.rReserve || 0);
                                const px = m.from_me ? innerX + innerW - b.pw : innerX;
                                const ph = thumbId ? photoLru.get(thumbId) : null;
                                const fade = ph && ph.slot ? (1 - animProgress(ph.at, 200, nowMs)) : 0;
                                const fadeHexStr = fade > 0.02 ? ALPHA_HEX[Math.round(200 * fade)] : '';
                                const phKey = ph && ph.slot ? (ph.slot + ':' + slotImageVer(ph.slot) + ':' + (ph.at || 0)) : 'none';
                                const bubKey = [
                                    'photo', thumbId, m.video_id ? 1 : 0, m.from_me ? 1 : 0,
                                    b.showName ? m.who : '', b.photoOnly ? timeTxt : '',
                                    showDelivered ? 1 : 0, phKey, fadeHexStr,
                                    px, py, b.pw, b.ph, b.bh, innerX, innerW, my, textScale, reactionSig(m.reactions), b.rExpanded ? 1 : 0
                                ].join('|');
                                recordOrReplay(tcv, bubbleRenderCache, bubKey, function (target) {
                                    if (b.showName) txtOn(target, trunc(m.who, 26), innerX + 6, my + 17, UI_TYPE.senderName.size, '#64d2ff', UI_TYPE.senderName.bold);
                                    if (ph && ph.slot && target.image) {
                                        target.image(ph.slot, px, py, b.pw, b.ph);
                                        if (fadeHexStr) target.fillRect(px, py, b.pw, b.ph, UI_THEME.chatBg + fadeHexStr);
                                    } else {
                                        rrOn(target, px, py, b.pw, b.ph, 18, '#ffffff1f');
                                        txtOn(target, m.video_id ? 'Video' : 'Photo', px + b.pw / 2, py + b.ph / 2 + 9, 26, '#c9d1dd', false, 'center');
                                    }
                                    if (m.video_id) {
                                        discOn(target, px + b.pw / 2, py + b.ph / 2, 34, '#0a6ee6');
                                        txtOn(target, 'Play', px + b.pw / 2, py + b.ph / 2 + 7, 18, '#ffffff', true, 'center');
                                    }
                                    if (b.photoOnly && timeTxt) {
                                        // Time pill only (no redundant Photo label);
                                        // caption bubbles carry their own timestamp.
                                        const tw = Math.round(measureW(timeTxt, UI_TYPE.photoTime.size, UI_TYPE.photoTime.bold)) + 28;
                                        rrOn(target, px + 8, py + b.ph - 40, tw, 30, 13, '#000000a6');
                                        txtOn(target, timeTxt, px + 22, py + b.ph - 20, UI_TYPE.photoTime.size, '#ffffff', UI_TYPE.photoTime.bold);
                                    }
                                    drawReactionBadge(target, m, b.rBadge, px, py, b.pw);
                                    discOn(target, px + b.pw - 30, py + b.ph - 30, 20, '#000000a6');
                                    txtOn(target, '\u2764', px + b.pw - 30, py + b.ph - 22, 17, '#ffffff', true, 'center');
                                    if (b.rExpanded && b.rDetailH) drawReactionDetail(target, m, px, py + b.ph + 8, b.pw);
                                    if (showDelivered)
                                        txtOn(target, 'Delivered', innerX + innerW, my + b.bh + 19, UI_TYPE.delivered.size, '#8e96a6', UI_TYPE.delivered.bold, 'right');
                                });
                                if (b.rBadge && b.rBadge.count) paneBtns.push({ id: 'react' + (m.msg_id || m.when), x: reactionBadgeX(m, b.rBadge, px, b.pw), y: Math.max(py - 28, availTop), w: b.rBadge.width, h: 46, fn: function () { const k = m.msg_id || m.when; state.expandedReactions[k] = !state.expandedReactions[k]; requestRender(); }, opts: { r: 23, slop: 0 } });
                                const clipY = Math.max(py, availTop), clipH = Math.min(py + b.ph, availBottom) - clipY;
                                paneBtns.push({
                                    id: 'tapbackPhoto' + (m.msg_id || m.when), x: px + b.pw - 52, y: py + b.ph - 52, w: 44, h: 44,
                                    fn: function () { openTapbackPicker(c.id, m); },
                                    opts: { r: 22, slop: 0 }
                                });
                                paneBtns.push({
                                    id: 'media' + thumbId, x: px, y: clipY, w: b.pw, h: clipH,
                                    fn: function () {
                                        const cur = photoLru.get(thumbId);
                                        openViewer(m.video_id ? 'video' : 'photo', m.video_id || m.photo_id, m.who,
                                            cur && cur.slot ? { slot: cur.slot, w: cur.w, h: cur.h,
                                                rect: { x: px, y: py, w: b.pw, h: b.ph } } : null);
                                    },
                                    opts: { r: 18, slop: 0 }
                                });
                            } else {
                                const bw = b.bw;
                                const nameH = b.showName ? 24 : 0;
                                const by = my + nameH + (!(m.photo_id || m.video_id) ? (b.rReserve || 0) : 0);
                                const x = m.from_me ? innerX + innerW - bw : innerX;
                                const bubKey = [
                                    'txt', m.from_me ? 1 : 0, b.showName ? m.who : '',
                                    m.what, showDelivered ? 1 : 0,
                                    x, by, bw, b.bh, nameH, innerX, innerW, my, textScale, hasBg ? 1 : 0, reactionSig(m.reactions), b.rExpanded ? 1 : 0
                                ].join('|');
                                recordOrReplay(tcv, bubbleRenderCache, bubKey, function (target) {
                                    if (b.showName) txtOn(target, trunc(m.who, 26), innerX + 6, my + 17, UI_TYPE.senderName.size, '#64d2ff', UI_TYPE.senderName.bold);
                                    const inCol = hasBg ? ST.incomingBubble : UI_THEME.incomingBubble;
                                    const outCol = hasBg ? ST.outgoingBubble : UI_THEME.outgoingBubble;
                                    rrOn(target, x, by, bw, b.bh - nameH - (!(m.photo_id || m.video_id) ? (b.rReserve || 0) : 0) - (b.rDetailH || 0), 22, m.from_me ? outCol : inCol);
                                    b.lines.forEach(function (l, i) { txtOn(target, l, x + 22, by + 35 + i * UI_TYPE.bubble.lineH, UI_TYPE.bubble.size, '#ffffff', UI_TYPE.bubble.bold); });
                                    if (!(m.photo_id || m.video_id)) drawReactionBadge(target, m, b.rBadge, x, by, bw);
                                    if (b.rExpanded && b.rDetailH) drawReactionDetail(target, m, x, by + (b.bh - nameH - (!(m.photo_id || m.video_id) ? (b.rReserve || 0) : 0) - b.rDetailH) + 8, bw);
                                    // B: no in-bubble timestamp; separator above carries it.
                                    if (showDelivered)
                                        txtOn(target, 'Delivered', innerX + innerW, my + b.bh + 19, UI_TYPE.delivered.size, '#8e96a6', UI_TYPE.delivered.bold, 'right');
                                });
                                if (b.rBadge && b.rBadge.count && !(m.photo_id || m.video_id)) paneBtns.push({ id: 'react' + (m.msg_id || m.when), x: reactionBadgeX(m, b.rBadge, x, bw), y: Math.max(by - 28, availTop), w: b.rBadge.width, h: 46, fn: function () { const k = m.msg_id || m.when; state.expandedReactions[k] = !state.expandedReactions[k]; requestRender(); }, opts: { r: 20, slop: 0 } });
                                const lClipY = Math.max(by, availTop);
                                const lClipH = Math.min(by + b.bh - nameH, availBottom) - lClipY;
                                if (lClipH > 12) paneBtns.push({
                                    id: 'tapback' + (m.msg_id || m.when), x: x, y: lClipY, w: bw, h: lClipH,
                                    fn: function () { openTapbackPicker(c.id, m); },
                                    opts: { r: 22, slop: 0 }
                                });
                            }
                        });
                        if (hasBg && typeof tcv.noclip === 'function') tcv.noclip();
                        if (!hasBg) {
                            tcv.fillRect(threadX, availBottom, 1600 - threadX, Math.max(0, fullH - availBottom), UI_THEME.chatBg);
                            if (!state.expanded) tcv.fillRect(threadX, 0, 1, fullH, UI_THEME.divider);
                        }
                        drawThreadHeader();
                        // Brief iOS-style scrollbar while scrolling, no Older/Newer
                        // pills (Alex Dec 16). Thumb bottom = newest (scrollY 0).
                        if (layout.maxScrollY > 0 && threadSbActive) {
                            const trackH = availH - 16;
                            const thumbH = Math.max(44, Math.round(trackH * availH / (availH + layout.maxScrollY)));
                            const fracUp = state.scrollY / layout.maxScrollY; // 0 newest, 1 oldest
                            const thumbY = availTop + 8 + Math.round((trackH - thumbH) * (1 - fracUp));
                            rrOn(tcv, cpX + cpW - 12, thumbY, 5, thumbH, 2, '#ffffff' + threadSbHex);
                        }
                        if (state.expanded && state.note)
                            txtOn(tcv, state.note, cpX + 26, panelY + panelH - 12, 16, '#9ba3b2', false);
                    };
                    if (typeof cv.append === 'function' && record && typeof record.Recorder === 'function') {
                        const paneRec = new record.Recorder(1600, 520, { textScale: textScale });
                        paintThreadPane(paneRec);
                        const snap = snapshotRecording(paneRec);
                        threadPaneCache.set(paneKey, { snap: snap, maxScrollY: state.maxScrollY, scrollY: state.scrollY, btns: paneBtns });
                        cv.append(snap);
                    } else {
                        paintThreadPane(cv);
                    }
                    paneBtns.forEach(function (bDef) { btn(bDef.id, bDef.x, bDef.y, bDef.w, bDef.h, bDef.fn, bDef.opts); });
                }
                if (state.tapbackPicker) {
                    ensureReactionIcons();
                    const picker = state.tapbackPicker;
                    tapback.renderPicker(cv, { x: cpX, y: panelY, w: cpW, h: panelH }, picker, {
                        txt: txt, rr: rr, disc: disc,
                        btn: function (id, bx, by2, bw2, bh2, fn) { navBtn(id, bx, by2, bw2, bh2, fn); },
                        iconSlot: function (k) {
                            return reactionIconsReady ? REACTION_SLOT_BASE + (k.type - 2000) : null;
                        },
                        onClose: function () { state.tapbackPicker = null; requestRender(); },
                        onPick: function (kind) { sendTapback(kind); }
                    });
                    if (picker.url) {
                        const linkY = panelY + panelH - 52;
                        rr(cpX + cpW / 2 - 90, linkY, 180, 38, 19, '#2a3242');
                        txt('Open link', cpX + cpW / 2, linkY + 25, 15, '#ffffff', true, 'center');
                        navBtn('tapbackOpenLink', cpX + cpW / 2 - 90, linkY, 180, 38, function () {
                            const url = picker.url;
                            state.tapbackPicker = null;
                            openViewer('link', null, url);
                        });
                    }
                }
                }
                if (state.viewer) {
                    const v = state.viewer;
                    const now = Date.now();
                    const p = v.closingAt
                        ? 1 - animProgress(v.closingAt, 170, now)
                        : animProgress(v.openedAt, 240, now);
                    cv.fillRect(0, 0, 1600, fullH,
                        '#000000' + ALPHA_HEX[Math.round(255 * Math.min(1, p + 0.25))]);
                    if (v.kind === 'link') {
                        txt('Open link', left + 40, panelY + 90, 34, '#ffffff', true);
                        wrap(v.url, 72, 3).forEach(function (l, i) { txt(l, left + 40, panelY + 150 + i * 34, 24, '#64d2ff'); });
                        txt('Beem-Net has no verified link handoff yet.', left + 40, panelY + 280, 21, '#8e96a6');
                        txt('Open Beem-Net and enter this address.', left + 40, panelY + 316, 21, '#8e96a6');
                    } else if (v.slot && cv.image) {
                        const maxW = right - left - 80, maxH = panelH - 110;
                        const sc = Math.min(maxW / v.w, maxH / v.h);
                        const zoom = clampZoom(v.zoom || 1);
                        let dw = Math.round(v.w * sc * zoom), dh = Math.round(v.h * sc * zoom);
                        const pan = clampPan(v.pan || { x: 0, y: 0 }, dw, dh, maxW, maxH);
                        v.pan = pan;
                        let dx = left + (right - left - dw) / 2 + pan.x;
                        let dy = panelY + 20 + (maxH - dh) / 2 + pan.y;
                        v._view = { left: left, right: right, top: panelY, bottom: bottom,
                            maxW: maxW, maxH: maxH, baseW: v.w * sc, baseH: v.h * sc };
                        if (v.fromRect && p < 1) {
                            // Zoom from the tapped thumbnail rect.
                            const fr = v.fromRect;
                            dx = Math.round(fr.x + (dx - fr.x) * p);
                            dy = Math.round(fr.y + (dy - fr.y) * p);
                            dw = Math.round(fr.w + (dw - fr.w) * p);
                            dh = Math.round(fr.h + (dh - fr.h) * p);
                        }
                        cv.image(v.slot, dx, dy, dw, dh);
                        if (v.loading && !v.hiRes && !v.playing && !(v.frameCount > 0))
                            txt('Loading full size...', (left + right) / 2, bottom - 92, 19, '#c9d1dd', false, 'center');
                    } else {
                        txt(v.loading ? 'Loading...' : 'No media', (left + right) / 2, panelY + panelH / 2, 28, '#c9d1dd', false, 'center');
                    }
                    if (!v.closingAt && p > 0.55) {
                        if (v.kind === 'video') {
                            const label = v.playing ? 'Pause' : (v.ended ? 'Replay' : 'Play');
                            rr((left + right) / 2 - 90, bottom - 76, 180, 56, 28, '#0a6ee6');
                            txt(label, (left + right) / 2, bottom - 40, 24, '#ffffff', true, 'center');
                            if (FS) FS.button(cv, 'viewerPlay', (left + right) / 2 - 90, bottom - 76, 180, 56, toggleVideo, { r: 28, slop: 0 });
                            if (v.duration) {
                                // Frame-driven progress (8.33): reflects the
                                // actually delivered video frame timestamp so
                                // the bar never falsely advances on a static image.
                                const tNow = Math.min(v.duration, Math.max(0, v.frameT != null ? v.frameT : (v.t || 0)));
                                const barW = Math.min(640, right - left - 320);
                                const bx = (left + right) / 2 - barW / 2;
                                rr(bx, bottom - 96, barW, 6, 3, '#ffffff33');
                                rr(bx, bottom - 96, Math.max(6, Math.round(barW * tNow / v.duration)), 6, 3, '#0a6ee6');
                                txt(fmtDur(tNow) + ' / ' + fmtDur(v.duration), (left + right) / 2, bottom - 108, 17, '#c9d1dd', false, 'center');
                            }
                            if (v.error) txt(v.error, (left + right) / 2, bottom - 132, 19, '#ffd60a', false, 'center');
                        }
                        if (v.loadFailed && !v.loading && v.kind !== 'link') {
                            rr((left + right) / 2 + 110, bottom - 76, 150, 56, 28, UI_THEME.controlFill);
                            txt('Retry', (left + right) / 2 + 185, bottom - 40, 22, '#ffffff', true, 'center');
                            if (FS) FS.button(cv, 'viewerRetry', (left + right) / 2 + 110, bottom - 76, 150, 56, function () {
                                v.error = null; v.loadFailed = false; loadViewerMedia(v);
                            }, { r: 28, slop: 0 });
                        }
                        if (v.kind === 'photo' || v.kind === 'video') {
                            const zb = [['zoomOut', '-', -0.5], ['zoomReset', Math.round(clampZoom(v.zoom || 1) * 100) + '%', 0], ['zoomIn', '+', 0.5]];
                            zb.forEach(function (z, i) {
                                const zx = left + 24 + i * 92;
                                rr(zx, bottom - 76, 84, 56, 28, UI_THEME.controlFill);
                                txt(z[1], zx + 42, bottom - 40, 22, '#ffffff', true, 'center');
                                navBtn(z[0], zx, bottom - 76, 84, 56, function () {
                                    if (!z[2]) { v.zoom = 1; v.pan = { x: 0, y: 0 }; }
                                    else {
                                        const old = clampZoom(v.zoom || 1);
                                        v.zoom = clampZoom(old + z[2]);
                                        if (v.zoom === 1) v.pan = { x: 0, y: 0 };
                                        maybeUpgradeViewer(v);
                                    }
                                    requestRender();
                                });
                            });
                            txt('Double tap or pinch to zoom, drag to pan', left + 24, bottom - 92, 16, '#8e96a6', false);
                        }
                        rr(right - 150, panelY + 18, 130, 52, 26, UI_THEME.controlFill);
                        txt('Close', right - 85, panelY + 52, 22, '#ffffff', true, 'center');
                        if (FS) FS.button(cv, 'viewerClose', right - 150, panelY + 18, 130, 52, closeViewer, { r: 26, slop: 0 });
                    }
                }
                if (state.settings && !state.viewer) {
                    ensureBgAssets();
                    const curBg = state.bg || bgTheme.BG_DEFAULTS;
                    const curMeta = bgTheme.bgModeMeta(curBg.mode);
                    const L = bgTheme.computeBgSettingsLayout(left, right, panelY, panelH);
                    bgSettingsLayout = L;
                    // Repaint live background preview across right area (no opaque cover in photo/color modes!)
                    if (hasBg && cv.image) {
                        cv.fillRect(left, 0, 1600 - left, fullH, '#000000');
                        if (bgTheme.alignEnabledForMode(curBg.mode)) {
                            const previewR = bgTheme.photoBgDrawRect(fullH, curBg, curBg.mode);
                            cv.image(bgTheme.BG_SLOT, previewR.x, previewR.y, previewR.w, previewR.h);
                        } else {
                            cv.image(bgTheme.BG_SLOT, 0, 0, 1600, fullH);
                        }
                        const dA = bgTheme.darknessAlphaByte(curBg.darkness);
                        if (dA > 0) cv.fillRect(left, 0, 1600 - left, fullH, '#000000' + ALPHA_HEX[dA]);
                    } else {
                        cv.fillRect(left, 0, 1600 - left, fullH, UI_THEME.chatBg);
                    }
                    // Header: SETTINGS eyebrow, Background title, active mode label, M tri-color underline.
                    txt('S E T T I N G S', L.cardX + 4, panelY + 26, 13, '#6eb8ff', true);
                    txt('Background', L.cardX + 4, panelY + 62, 36, '#ffffff', true);
                    txt(curMeta.label, L.cardX + L.cardW - 8, panelY + 60, 19, '#d6dce8', false, 'right');
                    const barColors = bgTheme.M_BAR_COLORS;
                    for (let bi = 0; bi < barColors.length; bi++) {
                        rr(L.cardX + 4 + bi * 50, panelY + 72, 44, 4, 2, barColors[bi]);
                    }
                    // Compact modern BMW glass card (low-contrast subtle border, no harsh white outline).
                    rr(L.cardX, L.cardY, L.cardW, L.cardH, 24, hasBg ? ST.settingsGlass : '#141922e6');
                    cv.strokeRoundRect(L.cardX, L.cardY, L.cardW, L.cardH, 24, 1, '#ffffff1c');
                    // 8 wallpaper tiles in exact order: Default, Color, Bamboo X7, Interior, Alpine Mist, Open Road, Red Forest, Neon M
                    let photoSlotIdx = 0;
                    L.tiles.forEach(function (tile) {
                        const selected = curBg.mode === tile.id;
                        if (tile.kind === 'default') {
                            rr(tile.x, tile.y, tile.w, tile.h, 14, '#1a1f29');
                            cv.strokeRoundRect(tile.x, tile.y, tile.w, tile.h, 14, 1.5, selected ? '#3ea6ff' : '#ffffff26');
                        } else if (tile.kind === 'color') {
                            if (bgQueue.isReady('colorTile') && cv.image) cv.image(bgTheme.BG_COLOR_TILE_SLOT, tile.x, tile.y, tile.w, tile.h);
                            else rr(tile.x, tile.y, tile.w, tile.h, 14, '#242b38');
                            if (selected) cv.strokeRoundRect(tile.x - 1, tile.y - 1, tile.w + 2, tile.h + 2, 15, 3, '#3ea6ff');
                            else cv.strokeRoundRect(tile.x, tile.y, tile.w, tile.h, 14, 1, '#ffffff20');
                        } else {
                            const slot = bgTheme.BG_TILE_SLOT_BASE + photoSlotIdx;
                            photoSlotIdx++;
                            if (bgQueue.isReady('tile:' + tile.id) && cv.image) cv.image(slot, tile.x, tile.y, tile.w, tile.h);
                            else rr(tile.x, tile.y, tile.w, tile.h, 14, '#242b38');
                            if (selected) cv.strokeRoundRect(tile.x - 1, tile.y - 1, tile.w + 2, tile.h + 2, 15, 3, '#3ea6ff');
                            else cv.strokeRoundRect(tile.x, tile.y, tile.w, tile.h, 14, 1, '#ffffff20');
                        }
                        if (selected) {
                            const bx = tile.x + tile.w - 18, by = tile.y + 18;
                            disc(bx, by, 12, '#1c8fff');
                            cv.polyline([[bx - 5, by + 0.5], [bx - 1.5, by + 4], [bx + 5.5, by - 4]], 2.4, '#ffffff');
                        }
                        txt(tile.label, tile.x + tile.w / 2, tile.y + tile.h + 24, 15,
                            selected ? '#ffffff' : '#c9d1df', selected, 'center');
                        navBtn('bgTile_' + tile.id, tile.x, tile.y, tile.w, tile.h + 28, function () {
                            setBgSettings({ mode: tile.id }, true);
                        });
                    });
                    // Subtle divider between tiles and controls
                    cv.fillRect(L.cardX + 24, L.dividerY, L.cardW - 48, 1, '#ffffff1f');
                    // Color wheel (left, tap/drag)
                    const W = L.wheel;
                    if (bgQueue.isReady('wheel') && cv.image) cv.image(bgTheme.BG_WHEEL_SLOT, W.x, W.y, W.size, W.size);
                    else rr(W.x, W.y, W.size, W.size, Math.round(W.size / 2), '#242b38');
                    const wPt = bgTheme.wheelPointForColor(curBg.color, W.r - 6);
                    const cxDot = W.cx + wPt.x, cyDot = W.cy + wPt.y;
                    disc(cxDot, cyDot, 11, '#ffffff');
                    disc(cxDot, cyDot, 7.5, curBg.color);
                    txt('Custom color', W.cx, W.y + W.size + 22, 16, '#ffffff', true, 'center');
                    // Thin BMW blue sliders (right, tap/drag): Darkness and Blur with percent values
                    const drawSlider = function (sl, label, pct) {
                        txt(label, sl.x, sl.y - 18, 15, '#c9d1df', true, 'left');
                        txt(pct + '%', sl.x + sl.w, sl.y - 18, 16, '#ffffff', true, 'right');
                        const trackH = 6;
                        const fillW = Math.round(sl.w * Math.max(0, Math.min(100, pct)) / 100);
                        rr(sl.x, sl.y - trackH / 2, sl.w, trackH, 3, ST.sliderTrackBg);
                        if (fillW > 0) rr(sl.x, sl.y - trackH / 2, Math.max(6, fillW), trackH, 3, ST.bmwBlueTrack);
                        const tx = sl.x + fillW;
                        rr(tx - 8, sl.y - 14, 16, 28, 5, '#ffffff');
                        cv.strokeRoundRect(tx - 8, sl.y - 14, 16, 28, 5, 1.5, '#1b6fc2');
                    };
                    drawSlider(L.darknessSlider, 'DARKNESS', curBg.darkness);
                    drawSlider(L.blurSlider, 'BLUR', curBg.blur);
                    // Vertical Align slider straight on glass (no panel/box). Photo mode only; dimmed ~30% in default/color.
                    const alignEnabled = bgTheme.alignEnabledForMode(curBg.mode);
                    const alignVal = alignEnabled ? bgTheme.alignValueForPhoto(curBg, curBg.mode) : 0;
                    const AL = L.alignSlider;
                    const alignKnobY = AL.cy + (alignVal / bgTheme.BG_ALIGN_MAX) * (AL.h / 2);
                    txt('Align', AL.cx, AL.labelY, 14, alignEnabled ? '#d6dce8' : '#d6dce84d', true, 'center');
                    rr(AL.cx - 2, AL.top, 4, AL.h, 2, alignEnabled ? '#ffffff38' : '#ffffff14');
                    if (alignEnabled && alignVal !== 0) {
                        const afy = Math.min(AL.cy, alignKnobY);
                        const afh = Math.abs(alignKnobY - AL.cy);
                        if (afh > 0) rr(AL.cx - 2, afy, 4, afh, 2, ST.bmwBlueTrack);
                    }
                    cv.fillRect(AL.cx - 7, Math.round(AL.cy), 14, 1, alignEnabled ? '#ffffff66' : '#ffffff24');
                    disc(AL.cx, alignKnobY + 1, 10, alignEnabled ? '#00000055' : '#0000001a');
                    disc(AL.cx, alignKnobY, 9, alignEnabled ? '#ffffff' : '#ffffff4d');
                    txt('Live preview behind this panel. Dark & blurred by default.', L.darknessSlider.x, L.captionY, 15, '#9ba3b2', false, 'left');
                    // Quiet compact status & existing utility actions below card
                    const statusVer = ['Version', 'BMW Messages 8.34.7'];
                    const relayLbl = ['Relay', state.relayOk ? 'Live' : 'Offline'];
                    const endpointLbl = state.lastEndpoint === 'lan' ? 'Home Wi-Fi' : 'Internet';
                    const touchLbl = A.touchX === 0 ? 'Full width' : (A.touchX != null ? 'Clipped x' + A.touchX : 'Standard');
                    const statusLine = relayLbl[0] + ': ' + relayLbl[1] + '  |  ' + endpointLbl + '  |  ' + touchLbl + '  |  ' + statusVer[1];
                    txt(state.note || statusLine, L.cardX + 4, L.footerY + 6, 14, state.note ? '#e6ecf8' : '#b8c2d2', false, 'left');
                    const acts = [
                        ['setRefresh', 'Refresh', function () { fetchRelay(); setNote('Refreshing...'); }],
                        ['setRestore', 'Restore hidden (' + state.hiddenIds.length + ')', function () {
                            state.hiddenIds = []; saveHidden(); state.lastHidden = null;
                            setNote('Hidden chats restored.'); requestRender();
                        }],
                        ['setFilter', state.filter === 'groups' ? 'Show all' : 'Groups only', function () {
                            state.filter = state.filter === 'groups' ? 'all' : 'groups';
                            state.listScrollPx = 0; requestRender();
                        }]
                    ];
                    const actWidths = [104, 174, 128];
                    let ax = L.cardX + L.cardW - (actWidths[0] + actWidths[1] + actWidths[2] + 16);
                    acts.forEach(function (a, i) {
                        const aw = actWidths[i];
                        const ay = L.footerY - 14;
                        rr(ax, ay, aw, 28, 14, '#1b2230d4');
                        cv.strokeRoundRect(ax, ay, aw, 28, 14, 1, '#ffffff1c');
                        txt(a[1], ax + aw / 2, ay + 19, 13, '#d6dce8', true, 'center');
                        navBtn(a[0], ax, ay, aw, 28, a[2]);
                        ax += aw + 8;
                    });
                }
                drawRail();
                return cv;
            }

            const renderQueue = createRenderQueue(function (seq, isStale) {
                if (!pageVisible || !hostActive() || isStale()) return;
                syncHostSpeed();
                const frame = draw();
                if (!pageVisible || isStale()) return;
                return ctx.ui.image('MAIN_GFX', frame);
            }, {
                budgetMs: FRAME_BUDGET_MS,
                isVisible: function () { return pageVisible; },
                schedule: function (ms, fn) { scheduler.setTimeout('render', fn, ms, true); }
            });
            function requestRender() { renderQueue.request(); }
            function scheduleRender(ms) {
                if (!pageVisible || scheduler.has('settle')) return; // earliest settle frame wins
                scheduler.setTimeout('settle', function () { requestRender(); }, ms, true);
            }
            // Full redraw on resume/focus/layout: invalidate the data
            // signature so the next poll cannot suppress the frame, draw
            // now at current FS.area/cv.extra, and once more after the
            // renderer placement settles. No touch needed to resize.
            function forceRender() {
                if (!pageVisible) return;
                state._sig = null;
                areaTracker.reset();
                requestRender();
                scheduleRender(450);
            }
            // No initial render/poll: host activates the Messages view.
            const handlers = {};
            handlers.onLayout = function () { if (hostActive()) forceRender(); };
            handlers.setVisible = function (on) {
                    if (!on) {
                        pageVisible = false;
                        animUntil = 0;
                        state.inertia = null;
                        if (state.viewer && state.viewer.playing) {
                            state.viewer.playing = false;
                            stopViewerTimer();
                        }
                        scheduler.pause();
                    } else {
                        pageVisible = true;
                        scheduler.resume();
                        if (hostActive()) {
                            scheduler.setInterval('poll', fetchRelay, POLL_INTERVAL_MS, 250, true);
                            fetchRelay();
                        }
                        forceRender();
                    }
            };
            handlers.onFocus = function () { if (hostActive() && pageVisible) forceRender(); };
            // iDrive controller knob routing (8.34.0):
            // - Default on open: knob rotates LEFT list selection/scroll.
            // - Knob click toggles focus LEFT <-> RIGHT.
            // - Rotating RIGHT scrolls thread.
            // - Pushing left (tilt W) preserves Back.
            handlers.onController = function (v) {
                        if (!hostActive()) return false;
                        const ev = bgTheme.decodeCcuEvent(v, lastCcuState);
                        lastCcuState = ev.next;
                        if (ev.tilt === 'W') { navBack(); return true; }
                        if (state.viewer || state.settings) return false;
                        if (ev.press) {
                            state.knobFocus = bgTheme.toggleKnobFocus(state.knobFocus);
                            state.inertia = null;
                            requestRender();
                            return true;
                        }
                        if (ev.delta) {
                            handleKnobRotate(ev.delta);
                            return true;
                        }
                        return true;
            };
            let activeTouchPane = null;
            handlers.onScroll = function (dy) {
                    if (!hostActive()) return false;
                // Pane scroll isolation (8.33.0): only move the right pane
                // when touch started in 'thread' or pane is null (rotary knob).
                // Left-list drags between kit's 14px and app's 26px thresholds
                // previously nudged state.scrollY and queued a thread fling.
                if (!shouldRouteScrollToThread(activeTouchPane, state)) return false;
                if (activeTouchPane === null && state.knobFocus === 'left') {
                    const step = dy > 0 ? 1 : (dy < 0 ? -1 : 0);
                    return step ? handleKnobRotate(step, 'left') : false;
                }
                if (state.inertia && state.inertia.kind === 'thread') state.inertia = null;
                const now = Date.now();
                const dt = Math.max(8, now - (state.scrollVelAt || now - 16));
                const instVel = -dy / dt * 1000; // px/s in scrollY space
                state.scrollVel = state.scrollVel * 0.65 + instVel * 0.35;
                state.scrollVelAt = now;
                state.scrollY = Math.min(state.maxScrollY, Math.max(0, state.scrollY - dy));
                state.scrollbarUntil = now + 900;
                requestRender(); startAnim(500);
                scheduler.setTimeout('fling', function () {
                    // Finger lifted (no scroll events for 90ms): fling.
                    if (Date.now() - state.scrollVelAt < 160) fling('thread', state.scrollVel);
                    state.scrollVel = 0;
                }, 90, true);
                return true;
            };
            let touchStart = null, gesture = null, startListPx = 0;
            let vTouch = null, lastTap = null;
            handlers.onTouch = function (phase, x, y, extra) {
                    if (!hostActive()) return false;
                    const g = state.geom;
                    // Viewer zoom: pinch if a second point ever arrives
                    // (extra.points / extra.x2), else double-tap + pan.
                    // Renderer today sends one point only, verified in
                    // touch.c; pinch math above is ready for it.
                    const v = state.viewer;
                    if (phase === 4) { vTouch = null; bgControlDrag = null; activeTouchPane = null; touchStart = null; gesture = null; return true; } // finger cancel: drop pinch/drag, no tap
                    // Settings > Background interactive wheel + Darkness/Blur/Align sliders (tap & drag).
                    if (state.settings && !v && bgSettingsLayout) {
                        const L = bgSettingsLayout;
                        const applyBgDrag = function (kind, px, py, saveNow) {
                            if (kind === 'wheel') {
                                const hex = bgTheme.wheelColorAtPoint(px - L.wheel.cx, py - L.wheel.cy, L.wheel.r - 4);
                                setBgSettings({ mode: 'color', color: hex }, saveNow);
                            } else if (kind === 'darkness') {
                                setBgSettings({ darkness: bgTheme.sliderPercentAtX(px, L.darknessSlider) }, saveNow);
                            } else if (kind === 'blur') {
                                setBgSettings({ blur: bgTheme.sliderPercentAtX(px, L.blurSlider) }, saveNow);
                            } else if (kind === 'align') {
                                const modeId = state.bg && state.bg.mode;
                                if (!bgTheme.alignEnabledForMode(modeId)) return;
                                const alignPatch = {};
                                alignPatch[modeId] = bgTheme.alignValueAtY(py, L.alignSlider);
                                setBgSettings({ alignByPhoto: alignPatch }, saveNow);
                            }
                        };
                        if (phase === 1) {
                            const AL = L.alignSlider;
                            if (AL && x >= AL.hitLeft && x <= AL.hitRight && y >= AL.hitTop && y <= AL.hitBottom) {
                                if (!bgTheme.alignEnabledForMode(state.bg && state.bg.mode)) return false;
                                const now = Date.now();
                                if (lastAlignTapAt && (now - lastAlignTapAt) <= bgTheme.BG_ALIGN_DOUBLE_TAP_MS) {
                                    lastAlignTapAt = 0;
                                    bgControlDrag = null;
                                    const resetPatch = {};
                                    resetPatch[state.bg.mode] = 0;
                                    setBgSettings({ alignByPhoto: resetPatch }, true);
                                    return true;
                                }
                                lastAlignTapAt = now;
                                bgControlDrag = 'align';
                                applyBgDrag('align', x, y, false);
                                return true;
                            }
                            if (Math.hypot(x - L.wheel.cx, y - L.wheel.cy) <= L.wheel.r + 12) {
                                bgControlDrag = 'wheel';
                                applyBgDrag('wheel', x, y, false);
                                return true;
                            }
                            if (x >= L.darknessSlider.x - 16 && x <= L.darknessSlider.x + L.darknessSlider.w + 16 &&
                                y >= L.darknessSlider.hitTop && y <= L.darknessSlider.hitTop + L.darknessSlider.hitH) {
                                bgControlDrag = 'darkness';
                                applyBgDrag('darkness', x, y, false);
                                return true;
                            }
                            if (x >= L.blurSlider.x - 16 && x <= L.blurSlider.x + L.blurSlider.w + 16 &&
                                y >= L.blurSlider.hitTop && y <= L.blurSlider.hitTop + L.blurSlider.hitH) {
                                bgControlDrag = 'blur';
                                applyBgDrag('blur', x, y, false);
                                return true;
                            }
                            return false;
                        }
                        if (phase === 2 && bgControlDrag) {
                            applyBgDrag(bgControlDrag, x, y, false);
                            return true;
                        }
                        if (phase === 3 && bgControlDrag) {
                            const kind = bgControlDrag;
                            bgControlDrag = null;
                            applyBgDrag(kind, x, y, true);
                            return true;
                        }
                        return false;
                    }
                    if (v && !v.closingAt && v.kind !== 'link') {
                        const pts = extra && extra.points && extra.points.length >= 2
                            ? extra.points
                            : (extra && typeof extra.x2 === 'number'
                                ? [{ x: x, y: y }, { x: extra.x2, y: extra.y2 }] : null);
                        if (pts) {
                            const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
                            const mid = { x: (pts[0].x + pts[1].x) / 2, y: (pts[0].y + pts[1].y) / 2 };
                            if (!vTouch || !vTouch.pinch) {
                                vTouch = { pinch: true, startDist: dist, startZoom: clampZoom(v.zoom || 1),
                                    startPan: Object.assign({}, v.pan || { x: 0, y: 0 }), mid: mid };
                            } else if (phase === 2) {
                                v.zoom = pinchZoom(vTouch.startZoom, vTouch.startDist, dist);
                                v.pan = zoomPanAt(vTouch.startPan,
                                    { x: mid.x - (v._view ? (v._view.left + v._view.right) / 2 : mid.x),
                                      y: mid.y - (v._view ? v._view.top + 20 + v._view.maxH / 2 : mid.y) },
                                    vTouch.startZoom, v.zoom);
                                if (v.zoom === 1) v.pan = { x: 0, y: 0 };
                                maybeUpgradeViewer(v);
                                requestRender();
                            }
                            if (phase === 3) vTouch = null;
                            return true;
                        }
                        if (phase === 1) {
                            vTouch = { x: x, y: y, at: Date.now(), moved: false,
                                pan: Object.assign({}, v.pan || { x: 0, y: 0 }) };
                            return false; // let Close/Play/zoom buttons tap
                        }
                        if (phase === 2 && vTouch && clampZoom(v.zoom || 1) > 1) {
                            const dxv = x - vTouch.x, dyv = y - vTouch.y;
                            if (Math.abs(dxv) + Math.abs(dyv) > 12) vTouch.moved = true;
                            if (vTouch.moved) {
                                v.pan = { x: vTouch.pan.x + dxv, y: vTouch.pan.y + dyv };
                                requestRender();
                                return true;
                            }
                            return false;
                        }
                        if (phase === 3 && vTouch) {
                            const wasMoved = vTouch.moved;
                            const quick = Date.now() - vTouch.at < 350;
                            vTouch = null;
                            if (wasMoved) return true;
                            if (quick) {
                                const nowT = Date.now();
                                if (lastTap && nowT - lastTap.at < 380 &&
                                    Math.hypot(x - lastTap.x, y - lastTap.y) < 70) {
                                    lastTap = null;
                                    if (clampZoom(v.zoom || 1) > 1) { v.zoom = 1; v.pan = { x: 0, y: 0 }; }
                                    else {
                                        v.zoom = 2.5;
                                        const cx = v._view ? (v._view.left + v._view.right) / 2 : x;
                                        const cy = v._view ? v._view.top + 20 + v._view.maxH / 2 : y;
                                        v.pan = { x: (cx - x) * 1.5, y: (cy - y) * 1.5 };
                                        maybeUpgradeViewer(v);
                                    }
                                    requestRender();
                                    return true;
                                }
                                lastTap = { at: nowT, x: x, y: y };
                            }
                            return false;
                        }
                        return false;
                    }
                    if (phase === 1) {
                        activeTouchPane = classifyPane(x, y, g);
                        if (activeTouchPane === 'list' && state.inertia && state.inertia.kind === 'list') state.inertia = null;
                        else if (activeTouchPane === 'thread' && state.inertia && state.inertia.kind === 'thread') state.inertia = null;
                        else if (!activeTouchPane) state.inertia = null;
                        touchStart = { x: x, y: y, at: Date.now(), lastY: y, lastAt: Date.now(), velY: 0 }; gesture = null;
                        startListPx = state.listScrollPx;
                        state.downRowId = activeTouchPane === 'list'
                            ? rowIdAtPoint(g, state.listScrollPx, state.listTop, x, y) : null;
                        state.downRowAt = Date.now();
                        return false;
                    }
                    if (!touchStart || !g || state.expanded) {
                        if (phase === 3) { activeTouchPane = null; touchStart = null; }
                        return gesture !== null;
                    }
                    const dx = x - touchStart.x, dy = y - touchStart.y;
                    const inList = activeTouchPane === 'list';
                    if (phase === 2 && inList) {
                        // Decide once: horizontal = swipe-delete, vertical =
                        // list drag scroll. Small movement = tap select.
                        if (!gesture) gesture = dragGesture(dx, dy);
                        if (gesture === 'swipe' && dx < -48) {
                            const vi = Math.floor((touchStart.y - g.rowsTop + (state.listScrollPx - state.listTop * g.rowH)) / g.rowH);
                            if (g.ids[vi] && state.swipeId !== g.ids[vi]) {
                                state.swipeId = g.ids[vi]; state.swipeAnimAt = Date.now();
                                startAnim(220); requestRender();
                            }
                            return true;
                        }
                        if (gesture === 'list') {
                            state.suppressRowTapUntil = Date.now() + 400;
                            const nowL = Date.now();
                            const dtL = Math.max(8, nowL - touchStart.lastAt);
                            touchStart.velY = touchStart.velY * 0.65 +
                                (-(y - touchStart.lastY) / dtL * 1000) * 0.35;
                            touchStart.lastY = y; touchStart.lastAt = nowL;
                            state.listScrollPx = Math.min(state.listMaxPx, Math.max(0, startListPx - dy));
                            state.listScrollbarUntil = nowL + 900;
                            if (state.swipeId) state.swipeId = null;
                            requestRender(); startAnim(500);
                            return true;
                        }
                    }
                    if (phase === 3) {
                        const took = gesture !== null;
                        if (took) state.suppressRowTapUntil = Date.now() + 400;
                        if (gesture === 'list' && touchStart &&
                            Date.now() - touchStart.lastAt < 160)
                            fling('list', touchStart.velY);
                        touchStart = null; gesture = null; activeTouchPane = null;
                        return took; // consumed: no tap-select after drag/swipe
                    }
                    return gesture !== null;
            };
            runtimePerfProvider = function () {
                return {
                    render: renderQueue.stats(),
                    scheduler: { activeTimers: scheduler.activeTimers(), taskCount: scheduler.taskCount(), tasks: scheduler.taskNames() },
                    rows: rowRenderCache.stats(),
                    bubbles: bubbleRenderCache.stats(),
                    blocks: bubbleBlockCache.stats(),
                    threadPane: threadPaneCache.stats(),
                    photos: photoLru.stats(),
                    avatars: avatarLru.stats(),
                    media: mediaLru.stats(),
                    clean: cleanCache.stats(),
                    textWidth: textWidthCache.stats(),
                    trunc: truncCache.stats(),
                    wrap: wrapCache.stats(),
                    fmtWhen: fmtWhenCache.stats()
                };
            };
            handlers.activate = function () {
                pageVisible = true;
                scheduler.resume();
                scheduler.setInterval('poll', fetchRelay, POLL_INTERVAL_MS, 250, true);
                fetchRelay();
                forceRender();
            };
            handlers.deactivate = function () {
                scheduler.cancel('poll');
                scheduler.cancel('anim');
                animUntil = 0;
                state.inertia = null;
                if (state.viewer && state.viewer.playing) {
                    state.viewer.playing = false;
                    stopViewerTimer();
                }
            };
            handlers.requestRender = requestRender;
            handlers.fetchRelay = fetchRelay;
            handlers.navBack = navBack;
            handlers.state = state;
            pageVisible = false; // inactive until host activates Messages view
            return handlers;
}
let runtimePerfProvider = null;
function getPerfStats() {
    return runtimePerfProvider ? runtimePerfProvider() : {
        clean: cleanCache.stats(),
        textWidth: textWidthCache.stats(),
        trunc: truncCache.stats(),
        wrap: wrapCache.stats(),
        fmtWhen: fmtWhenCache.stats()
    };
}
if (typeof module !== 'undefined') {
    module.exports = { startMessages, clean, trunc, wrap, fmtWhen, normalize, tapback, normalizeReactionPreview, normalizeReactions, reactionBadge, reactionSig, isPlaceholderMediaCaption, shouldShowCaptionBubble, keepSelection, createRenderQueue, threadLayout, endpointOrder, photoPrefetchIds, avatarPrefetchIds, groupMembers, avatarInitials, groupAvatarSpots, classifyPane, shouldRouteScrollToThread, areaKey, createAreaTracker, textWidth, bubbleSize, photoAspect, cropPhotoRgba, dragGesture, anchorScrollPx, needsTimeSeparator, convById, rowIdAtPoint, tapRowAllowed, anchoredListScrollPx, indexOfId, extractUrls, parkedOk, extractSpeed, mediaThumbId, easeOutCubic, animProgress, inertiaStep, videoTimeAt, nextVideoFrameTime, fmtDur, clampZoom, pinchZoom, zoomPanAt, clampPan, navBackAction, mediaPreloadIds, parseMediaBody, railLayout, refreshIconGeometry, hasGzip, gzParam, expandRgbToRgba, thumbFailedRecently, shouldUpgradeViewer, createLruMap, createSlotLru, createScheduler, getPerfStats, PHOTO_SLOT_BASE, PHOTO_RING_SIZE, AVATAR_SLOT_BASE, AVATAR_RING_SIZE, MEDIA_SLOT_BASE, MEDIA_RING_SIZE, PHOTO_NEG_CAP, AVATAR_NEG_CAP, MEDIA_NEG_CAP, CLEAN_CACHE_MAX, TEXT_WIDTH_CACHE_MAX, TRUNC_CACHE_MAX, WRAP_CACHE_MAX, FMT_WHEN_CACHE_MAX, ROW_CACHE_MAX, BUBBLE_CACHE_MAX, BLOCK_CACHE_MAX, THREAD_PANE_CACHE_MAX, FRAME_BUDGET_MS, POLL_INTERVAL_MS, MEDIA_PRELOAD_LIMIT, MEDIA_PRELOAD_DELAY_MS, VIDEO_FRAME_MAX, VIDEO_MIN_STEP_SEC, VIDEO_MAX_STEP_SEC, VIDEO_MAX_CONSEC_FAILS, UI_THEME, UI_TYPE, makeTxtOpts, HEADER_H, LIST_BOTTOM_PAD, LIST_FADE_H, CHAT_BOTTOM_PAD, relayPillState, emptyStateText, bgTheme, BG_RAW_W, BG_RAW_H, bundledRawDims, decodeEmbeddedJpeg, decodeRawRgbaGzB64, createBgJobQueue: bgTheme.createBgJobQueue, BG_QUEUE_TICK_MS: bgTheme.BG_QUEUE_TICK_MS };
}
