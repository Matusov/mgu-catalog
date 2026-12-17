# BMW Messages

v8.8.0 full rehaul Dec 16 2026 after in-car photo: native 1600px kit page, content inside fullscreen safe area (BMW keeps top strip and left back column), background edge to edge incl. below-page extra, no glyph icons (car font showed ?), no fake controls (quick replies/dictate/settings/compose removed), up to 12 conversations with unread counts, group sender names, tap rows plus always-visible PREV/NEXT/OPEN/REFRESH bar buttons, scroll list, OPEN expands thread, read only. Relay v2: conversations with participants/group/unread/delivered, sender names resolved from Mac AddressBook. Public HTTPS relay first with token auth, LAN fallback/pairing. First open on home Wi-Fi pairs the relay token into app settings.
Relay v3 Dec 16: CoreData AddressBook contact resolution (384 contacts on mini), photo thumbnails via /photo (sips downscale 320px, RGBA slot, cached, placeholder if not downloaded), list preview Photo, dedupe by chat id, no Me conversation.

v8.8.1 prepared Dec 16 2026, WAIT TO PUSH (Alex): thread auto-scroll to newest on open/select/poll, Older/Newer tap pills + expanded-mode scroll for older messages. Relay v4 prepared: contact name precedence across AddressBook sources, relationship labels (Mom/Baba from another perspective) suppressed, mini-only overrides seeded Mom->Dana, Baba->Mom.

v8.9.0 Dec 16 2026 (Alex mockup, build and push): dark charcoal glass panels over baked blurred roundel background (bg.js palette 400x140), top bar name/clock/Live/real temp, Messages count pill, search visual, All/Unread/Groups filters real + Pinned visual, selected outline, thread header service only, bubble times, big photo with Photo+time label, bottom Tap to speak + Ok/Got it/On my way/Share ETA/Call pills visual only read only. Includes relay v4 names fix (Dana/Mom) and 8.8.1 thread auto-scroll. Avatars initials, no fake faces/status.

v8.10.0 Dec 16 2026 (Alex frosted glass spec, fluid/smooth priority): stone wallpaper, 36/64 split, bottom nav removed, thread drag scroll fixed (onScroll was routed to list unless expanded), Older/Newer in pane, repaint only on data change, relay v5 per_chat 30. v8.10.1: bubble inline time spacing, avatar color hash, drawn compose/search icons.

v8.12.0 prepared Dec 16 2026, DO NOT PUSH until Alex go: borderless tonal dark glass redesign, no strokes, fake search/compose/Pinned/bottom bar removed, thread full height, muted avatars, Expand/Split pill. Preserves 8.11.0 render queue, continuous scrollY, sticky relay endpoint, photo prefetch. Live remains 8.10.1.

v8.13.0 prepared Dec 16 2026, DO NOT PUSH until Alex go: contact photo avatars. Relay provides conversation avatar_id (opaque string, null for groups/no photo) and participant_avatars aligned with participants; GET /avatar?id= with token returns 96x96 circle-alpha RGBA. Avatar image slots 9100-9111 ring with own eviction owners, separate from photo slots 9000-9011; ensureAvatar nonblocking, prefetch selected + top two conversation avatars in background after fetch, redraw only on arrival, muted initial fallback (list r20, header r22, groups initials). Preview: ~/workspace/your_files/bmw-messages-v813-preview.png (simulated Dana/Mom photo circles, Reed/group initials; not real contact photos).

v8.14.0 Dec 16 2026: app top status row removed (BMW native bar already title/clock), panels move up taller rows/thread, incoming bubbles darker neutral, avatar backing disc larger, button hit rects exact slop 0 to align native press flash. Future pushes approved Alex Dec 16.

v8.15.0 Dec 16 2026: unread blue dots removed (Unread filter kept), Roman name via mini-only relay override (number not in mini contacts).

v8.16.0 Dec 16 2026: swipe left row reveals Delete, tap hides conversation locally only persisted hiddenChats, Undo note, real Mac/iPhone messages untouched read-only relay.

v8.17.0 Dec 16 2026: resume sizing fix. Kit onLayout does not fire on visibility return and poll signature suppressed redraw, so re-entering showed last frame at old placement until touch. Now force full redraw on onVisible/onFocus/onLayout (signature invalidated, immediate + settle frame), areaKey tracker in draw schedules trailing frame on FS.area/cv.extra/place change, layout recomputed from current area every draw. No top clock row, no unread dots (verified in code; 14:00 photo was pre-update/stale frame).

v8.18.0 Dec 16 2026: Unread tab + blue count bubble removed, Eastern 12h times list/bubble/photo, opaque always-on clip masks so bubbles never show above thread header.

v8.21.0 Dec 17 2026 (Alex): scale up. Left list 4 people instead of 5 (rowH ~87), bigger list text (name 24, preview 19, avatar r28, title 34, filters 19), same bigger scale right (header 76/avatar r29/name 26, bubble text 22/line 30, wrap 44, photo 128). Background darker and smoother: bg.js rebaked 800x280 256-color Floyd-Steinberg dither + extra blur, darkened x0.58 total (was 400x140 192-color undithered), panels slightly more opaque, bottom list mask rounded panel-tone; no gradient banding around emblem, decoded once + bg cache so scrolling stays fluid. No strokeRoundRect, no top clock, no unread dots/tab, no fake controls. Relay/pairing core unchanged.
