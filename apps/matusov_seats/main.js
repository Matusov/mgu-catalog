'use strict';
/* X7 Seats 1.12.1 - X7 rear seat cutaway, exact 1600x520 logical canvas.
   1.12.1 (Dec 20 2026, LOCAL PREVIEW, not committed/pushed):
   - Global crash guard: every button handler (main bar, diag pill,
     diag nav, watcher buttons), lifecycle hook (onVisible/onFocus/
     onLayout), signal callback, timer, animation tick, tile upload,
     and draw() is wrapped in try/catch with safe state fallback,
     error logging (CRASH_GUARD), and UI kept alive.
   - Watcher false-positive fixes: baseline settling window
     (BASELINE_SETTLE_MS = 1500ms) absorbs startup snapshots/churn
     silently before real transitions can trigger FOUND; initial
     '(not seen)' / '(baseline)' values are absorbed into baseline;
     entrypoint and de.bmw.infotainment.hmi.* interfaces are excluded
     entirely; canonical non-truncated value comparison; same-value
     transitions (0->0) are ignored; duplicate polls are deduped.
   - Watcher redesign: ONE-tap Record / Stop replaces the 6-step
     wizard. Tap Record, perform any seat action, tap Stop; the app
     auto-diffs, filters entrypoint/same-value/startup churn, ranks
     real seat candidates, and saves SEAT_WATCHER_SESSION JSON log
     for Muse to read. Read-only, supported stays false, no movement
     commands sent.
   1.12.0 (Dec 20 2026, LOCAL PREVIEW, not committed/pushed):
   - Graphics: preview-fluid-v11 3D SDF Merino leather cabin scene
     (3rd row at R3_OFF_X = 1.29, pure #000000 empty cabin composite,
     independent 2L bench, 2R + center armrest unit moving together,
     exact 1400ms fold / 1200ms tilt, max() floor contact shadows,
     2-bit AA edge alpha, zero ghosting / zombie headrests).
   - Stronger read-only watcher: 250ms polling on seat/proxy/PaDi/target
     and priority discovered sensors (500ms safe tier for >12 broad
     sensors), widened discovery (body, door, latch, switch, cargo,
     PaDi, seatcommandproxy, interior/armrest/headrest/rail/actuator),
     true dedupe + per-transition SEAT_WATCHER_CHANGE logging (timestamp,
     field, before, after) during every wizard step, and clear plain-
     language messaging when mechanical tilt produces no electrical
     change. Read-only, supported stays false, no movement command sent.
   - Flush left full width: fill:true + hmi:false + backArrow:false
     with the BMW Messages 8.28.0 kit fork (patches/bmw-messages-kit.patch)
     and mgu-render-id7-touch so x=0..1600 has no left inset gap and
     full-width touch targets work across the entire bar/panel.
   1.11.0 (Dec 19 2026, LOCAL PREVIEW, not pushed): guided seat
   watcher. Watch list expanded from de.bmw.body.seat / Comfort to
   ALL seat-related sensors in the catalog: any interface, member or
   datatype ref matching seat/Sitz/Lehne/Klapp/Fond/Reihe/Ladeboden/
   PaDi/SeatCommandProxy/comfort terms (mirror/folder noise still
   excluded), every instance, getter/notify fields plus broadcasts,
   1s poll, read-only. Undeclared interfaces have no generated
   SOME/IP config, so those watches log unavailable; the prompt
   screen shows fields/interfaces/available counts honestly.
   Diag nav gains a Watcher button: plain-language wizard, tilt
   first (2nd-row tilt L/R, cargo 3rd-row fold L/R, unfold, front
   passenger switch). Big WAITING / FOUND IT banner so it is
   obvious the moment a seat signal changes; done screen gives a
   plain found/none verdict. Each step baselines every watched value,
   shows changed fields live, and on Done/Skip records an action
   record {label, startedAt, endedAt, skipped, changes:[{field,
   before, after, count, firstAt, lastAt}]} logged as
   SEAT_WATCHER_ACTION JSON; summary screen lists every action.
   getCurrentPosition ids 0-5 also feed the watcher. Read-only,
   supported stays false, no movement command sent.
   1.10.0 (Dec 19 2026): one-shot SOME/IP probe. All pre-sort caps
   removed (candidates/usages/types/park/collectRefs); every writable
   method/setter in de.bmw.body.* plus seat/comfort/cargo/interior/
   cabin/rear/fond/sitz/bdc interfaces dumped to app log prefixed
   ONE_SHOT_SEAT_PROBE with serviceId, instances, IDs and resolved
   enum/struct params, regardless of member name (generic names like
   requestAction included). Diag page 1 leads with the one-shot
   summary (totals, top 5 writable, verdict) under the 17-line cap.
   Live-diff watcher polls 1s: SeatCommandProxyCtrl status plus any
   discovered de.bmw.body.seat.* / Comfort* notify fields, logging
   LIVE_DELTA lines on serialized change. Read-only, supported
   stays false, no movement command sent.
   1.9.0 (Dec 19 2026): broader read-only catalog probe. 1.8.0 car
   photos: SeatCommandProxy live, proxyStatus empty, SeatTarget-
   Adjustment declared not available. The fold request from native
   Seat comfort may hide behind a German-named or generic interface
   the seat/fold regex missed, so the probe now also scans every
   interface member and datatype ref for German seat terms (Sitz,
   Lehne, Umklapp, Fond, Reihe, Ladeboden, Sitzkomfort, Rueckbank,
   Kopfstuetze), MaxSpace/MaxComfort/Cargo, and lists all
   de.bmw.body.* interfaces. Candidates go to the app log, counts +
   top candidate on diag page 1. Still read-only, no command sent.
   1.8.0 (Dec 17 2026, Claude capture patches via Alex, verified
   against code): SeatCommandProxyCtrl seatProxySeatOperationStatus
   is now recorded (was discarded) and polled 1s; diag page 1 leads
   with proxy live status + start/alive/stop method details, page 2
   puts live target/status/positions/proxyStatus at the TOP so the
   17-line wrap cap cannot slice them off; getCurrentPosition polls
   seat ids 0-5 reusing the watch proxy; raw catalog dump in the app
   log now includes seatcommandproxy members. Still read-only:
   movement disabled fail-closed, no command sent. Gear staleness
   unchanged: check 'seats probe park' log lines for a getter-backed
   Park field before any relaxation.
   Alex design Dec 16 2026: side cutaway state images (36 audited combos),
   8 glass buttons across the bottom, seat-region crossfade down/up.
   Dec 17 in-car photos (1.2.0): cabin image blank dark, only buttons and
   pills showed; diagnostics text ran off-screen and overlapped the bar.
   Root cause, kit renderd.js: on the native mgu-render/1 dialect a pixel
   picture is only sent when both sides are 1..1024 px ("image over 1024
   px is not sent"); the cabin was one 1200x390 slot, so it never reached
   the GPU, while the smaller crossfade patch did (brief animation).
   Fix: cabin ships as two 600x390 tiles (native touch/chrome kept, no
   chrome:false upstream dialect), pre-registered before first draw.
   Dec 17 diagnostics photos (1.3.1, 9 pages): SeatCommandProxy and
   ComfortFunctionIuK live, SeatFunction declared not available, speed
   0 fresh, gear never arrived. Key finds: datatype
   InfrastructureTypes.ControlPaDiFolding and interface
   de.bmw.body.seat.SeatTargetAdjustment exist in this car catalog.
   But the 1.3 probe misread the catalog shape (8100 entries, every
   member count 0, instances not listed, mirror/folder enum noise,
   enum columns overlapping). 1.4.0 parses interfaces/instanceIDs/
   datatypes separately, targets PaDi/SeatTargetAdjustment/
   SeatCommandProxy with resolved enum values and struct members,
   lists type usages and Park/gear getter candidates, and parses
   gear from statusActualStageDrive / statusGearSelectionDrive
   (event-only fields, verified mapping from AlexCluster+).
   1.5.0 (Dec 17 voice, too many pages): diagnostics hard-capped at
   2 pages. Page 1 key usages only (setters/methods first), page 2
   SeatTargetAdjustment members, ControlPaDiFolding enum values and
   Park/gear. Full member/enum dump goes to the app log instead.
   1.6.0 (Dec 17 diag photos): ControlPaDi has controlPaDi [set get]
   -> ControlPaDiWrapper and statusPaDi [notify] -> StatusPaDiWrapper;
   the wrapper also references ControlPaDiEntertainmentMode and
   ControlPaDiIconicExperienceMode, so PaDi may be a folding display
   (passenger/theatre), not a seat: no seat selection was visible.
   SeatTargetAdjustment inst 1 serviceId 20499: cancelTargetPosition
   id 4, setTargetPosition id 2 (UInt16 + ConsumerIdType),
   targetAdjustmentSeat [get notify], statusTargetAdjustmentSeat
   event 32770, plus one more member (public code: getCurrentPosition,
   read-only; setTargetPosition needs an unexplained hashValue).
   Gear P and speed 0 were live. 1.6.0 is a read-only live test:
   declare ControlPaDi (candidate full name, optional, getter/notify
   only, never the setter) and SeatTargetAdjustment getCurrentPosition,
   watch controlPaDi/statusPaDi/targetAdjustmentSeat, record every
   distinct value with a timestamp, and poll getCurrentPosition for
   seat ids 0-3 while diagnostics is open. Alex can fold the 3rd row
   with the native Seat comfort control and see whether statusPaDi
   or the target status changes. Still NO movement command is sent.
   NO movement commands are sent: fold method/payload still
   unverified; movement stays disabled fail-closed.
   Buttons animate the preview only, requested vs confirmed vs unknown
   state per seat (seat-core.js), preview never marks a seat confirmed. */
const fs = require('fs');
const core = require('./seat-core');
const seatAnim = require('./seat-anim');
const zlib = require('zlib');

const SEATS = ['2L', '2R', '3L', '3R'];
/* Seat regions as fractions of the cutaway image (from preview clip paths):
   x0, y0, x1, y1. Only this region crossfades; cabin stays opaque. */
const REGIONS = {
    '2L': [0.42, 0.08, 0.64, 0.86],
    '2R': [0.42, 0.12, 0.66, 0.88],
    '3L': [0.63, 0.14, 0.86, 0.86],
    '3R': [0.63, 0.16, 0.96, 0.88]
};
const STATE_NAMES = ['UPRIGHT', 'FOLDED', 'EASY ENTRY'];

function keyOf(s) { return '' + s['2L'] + s['2R'] + s['3L'] + s['3R']; }
function stepsTo(cur, target) {
    return SEATS.filter(function (k) { return cur[k] !== target[k]; });
}
function clean(s) {
    return String(s == null ? '' : s).replace(/[^\x20-\x7e\xa1-\xff]/g, '').replace(/\s+/g, ' ').trim();
}
function trunc(s, max) {
    s = clean(s);
    return s.length <= max ? s : s.slice(0, Math.max(0, max - 3)) + '...';
}
/* Recursively find a plausible speed number (km/h) in a signal value. */
function extractSpeed(v, depth) {
    if (v == null || depth > 4) return null;
    if (typeof v === 'number') return (v >= 0 && v < 250) ? v : null;
    if (typeof v === 'object') {
        const keys = Object.keys(v);
        for (let i = 0; i < keys.length; i++) {
            if (/speed/i.test(keys[i])) {
                const n = extractSpeed(v[keys[i]], depth + 1);
                if (n != null) return n;
            }
        }
        for (let i = 0; i < keys.length; i++) {
            const n = extractSpeed(v[keys[i]], depth + 1);
            if (n != null) return n;
        }
    }
    return null;
}
function extractGear(v, depth) {
    /* Verified mappings from AlexCluster+ signals.js (same car family):
       statusGearboxDrive.statusActualStageDrive: 1=P 2=R 3=N 4=D or
       letters; DataPowerTrain2.statusGearSelectionDrive: 1=N 2=R 3=P,
       4=NP unknown, 5..13=D gears, letters N/R/P/NP. Both fields are
       event-only (no getter), so a parked car may send nothing until
       the selector moves; raw values show in diagnostics. */
    if (v == null || depth > 4) return null;
    if (typeof v === 'object') {
        if ('statusActualStageDrive' in v) {
            const x = v.statusActualStageDrive;
            const st = { 1: 'P', 2: 'R', 3: 'N', 4: 'D',
                P: 'P', R: 'R', N: 'N', D: 'D' }[x];
            if (st) return st;
        }
        if ('statusGearSelectionDrive' in v) {
            const x = v.statusGearSelectionDrive;
            let n = typeof x === 'number' ? x : { N: 1, R: 2, P: 3, NP: 4 }[x];
            if (n === undefined && /^_\d$/.test(String(x))) n = 4 + Number(String(x).slice(1));
            if (n === 1) return 'N';
            if (n === 2) return 'R';
            if (n === 3) return 'P';
            if (n >= 5 && n <= 13) return 'D';
            return null;
        }
        const keys = Object.keys(v);
        for (let i = 0; i < keys.length; i++) {
            const g = extractGear(v[keys[i]], depth + 1);
            if (g) return g;
        }
        return null;
    }
    if (typeof v === 'string') {
        const t = v.trim().toUpperCase();
        if (/^[PRND]$/.test(t)) return t;
        if (/^(PARK|PARKING|PARKED)$/.test(t)) return 'P';
        if (/^(REVERSE)$/.test(t)) return 'R';
        if (/^(NEUTRAL)$/.test(t)) return 'N';
        if (/^(DRIVE|DRIVING)$/.test(t)) return 'D';
    }
    return null;
}
function rawOf(v) {
    try { return trunc(JSON.stringify(v), 110); } catch (e) { return trunc(String(v), 110); }
}
/* Targeted catalog probe (1.4.0). Real master catalog shape, verified
   from kit sigdoc/check_signals and cockpit scanSomeipCatalog:
   { interfaces: { name: { serviceId, fields: {f:{getter,notifier,
     dataRef}}, methods: {m:{id,...}}, events/broadcasts: {...} } },
     instanceIDs: { name: { instanceName: id } },
     datatypes: { ref: { type: 'enum', items: {K: v} } |
                         { type: 'struct', members: [{name,dataRef}],
                           extends } | { type: 'typedef'|'array', ... } } }
   The 1.3 probe walked every dotted key first-wins, so datatype and
   instanceIDs entries shadowed real interfaces: 8100 "interfaces",
   0 members everywhere, mirror/folder enum noise (Dec 17 photos).
   This probe reads the three maps separately, targets PaDi folding /
   SeatTargetAdjustment / SeatCommandProxy, resolves datatype refs to
   enum items with values and struct members, finds which interface
   members reference those types (usages), and lists Park/gear field
   candidates with getter/notifier. Read only, no commands. */
function shortName(ref) {
    const p = String(ref || '').split('.');
    return p[p.length - 1] || String(ref || '');
}
function describeRef(ref, datatypes, depth) {
    depth = depth || 0;
    if (!ref || typeof ref !== 'string') return '?';
    const dt = datatypes && datatypes[ref];
    const name = shortName(ref);
    if (!dt || depth > 2) return name;
    if (dt.type === 'enum') {
        const items = Object.keys(dt.items || {});
        const shown = items.map(function (k) {
            return k + '=' + dt.items[k];
        }).join(', ');
        return 'enum ' + name + '{' + shown + '}';
    }
    if (dt.type === 'struct') {
        let members = [], cur = dt, guard = 0;
        while (cur && guard++ < 6) {
            members = (cur.members || []).concat(members);
            cur = cur.extends ? datatypes[cur.extends] : null;
        }
        const shown = members.map(function (m) {
            return m.name + ':' + shortName(m.dataRef);
        }).join(', ');
        return 'struct ' + name + '{' + shown + '}';
    }
    if (dt.type === 'typedef') return describeRef(dt.dataRef || dt.baseType, datatypes, depth + 1);
    if (dt.type === 'array') return '[' + describeRef(dt.elementDataRef, datatypes, depth + 1) + ']';
    return (dt.type || 'type') + ' ' + name;
}
function collectRefs(v, out, depth) {
    if (!v || typeof v !== 'object' || depth > 6) return out;
    Object.keys(v).forEach(function (k) {
        if (/^(dataRef|elementDataRef|baseType|returnDataRef|inputDataRef|outputDataRef)$/.test(k) &&
            typeof v[k] === 'string' && out.indexOf(v[k]) < 0) out.push(v[k]);
        else if (v[k] && typeof v[k] === 'object') collectRefs(v[k], out, depth + 1);
    });
    return out;
}
function memberDetail(def, datatypes) {
    if (!def || typeof def !== 'object') return '';
    const bits = [];
    const id = def.id || def.methodId || def.eventId;
    if (id) bits.push('id ' + id);
    if (def.getter) bits.push('get');
    if (def.setter) bits.push('set');
    if (def.notifier) bits.push('notify');
    const refs = collectRefs(def, [], 0);
    refs.forEach(function (r) {
        const dt = datatypes && datatypes[r];
        if (dt && dt.type === 'enum') bits.push('enum ' + shortName(r));
        else bits.push(describeRef(r, datatypes, 0));
    });
    const params = [];
    (function walk(v, depth) {
        if (!v || typeof v !== 'object' || depth > 5) return;
        if (typeof v.name === 'string' && typeof v.dataRef === 'string')
            params.push(v.name + ':' + shortName(v.dataRef));
        Object.keys(v).forEach(function (k) {
            if (/^(u?int\d+|float\d*|double|bool|string)$/i.test(String(v[k])) &&
                /type|return|input|output/i.test(k))
                bits.push(String(v[k]));
            walk(v[k], depth + 1);
        });
    })(def, 0);
    if (params.length) bits.push('params ' + params.join(','));
    if (!refs.length) {
        const keys = Object.keys(def).filter(function (k) {
            return k !== 'getter' && k !== 'setter' && k !== 'notifier' && k !== 'id';
        });
        if (keys.length) bits.push('keys ' + keys.join(','));
    }
    return bits.join(' ');
}
const NOISE_RE = /mirror|folder/i;
const TARGET_RE = /padi|seattargetadjustment/i;
/* 1.9.0 broad terms: German HMI/body naming for seat fold. BMW
   internal names are often German (Sitzkomfort = seat comfort,
   Umklappen = fold down, Fond = rear compartment, Reihe = row,
   Lehne = backrest, Ladeboden = load floor). */
const BROAD_RE = /sitz|lehne|rueckenlehne|rückenlehne|backrest|recline|neigung|klapp|aufstell|verriegel|entriegel|latch|fond|reihe|dritt|ladeboden|rueckbank|rückbank|kopfstuetze|kopfstütze|gepaeck|gepäck|koffer|endlage|einstieg|ausstieg|maxspace|maxcomfort|easy.?entry|third.?row/i;
const FOLD_RE = /padi|folding|fold(?!er)|third|easy.?entry|sitz|lehne|klapp|aufstell|verriegel|entriegel|fond|reihe|dritt|ladeboden|rueckbank|rückbank|maxspace|maxcomfort/i;
/* 1.11.0: ALL seat-related sensors. An interface counts when its
   name matches; in a non-matching (generic) interface only members
   whose name or datatype ref matches are watched. */
const SEAT_SENSOR_RE = /seat|sitz|lehne|backrest|recline|klapp|fond|reihe|dritt|ladeboden|rueckbank|rückbank|kopfstuetze|kopfstütze|easy.?entry|third.?row|maxspace|maxcomfort|padi|seatcommandproxy|comfort/i;
/* 1.12.0 widened discovery: body, door, latch, switch, cargo, PaDi,
   seatcommandproxy, plus plausibly related interior/actuator terms.
   Noise regex filters unrelated domains (climate/audio/media/navi/etc.)
   for broad matches only; explicit seat/PaDi/proxy always included. */
const BROAD_WATCH_IFACE_RE = /^de\.bmw\.body\.|door|tuer|tür|latch|schloss|verriegel|entriegel|switch|schalter|button|taster|hardbutton|keypad|cargo|trunk|tailgate|heckklappe|kofferraum|gepaeck|gepäck|luggage|boot|load.?floor|padi|seatcommandproxy|interior|cabin|fond|armrest|armlehne|headrest|tilt|fold(?!er)|easy.?entry|maxspace|maxcomfort|bdc/i;
const BROAD_WATCH_MEMBER_RE = /door|tuer|tür|latch|schloss|verriegel|entriegel|switch|schalter|button|taster|hardbutton|keypad|cargo|trunk|tailgate|heckklappe|kofferraum|gepaeck|gepäck|luggage|boot|load.?floor|interior|cabin|fond|armrest|armlehne|headrest|tilt|fold(?!er)|rail|schiene|track|slide|recline|angle|winkel|hall|actuator|motor|lock|catch|striker|easy.?entry|entry(?!point)|egress|bench|bank|bolster|lumbar/i;
const WATCH_NOISE_RE = /entrypoint|de\.bmw\.infotainment\.hmi\.|\bhmi\.\w+\.|mirror|folder|climate|audio|radio|media|navi|phone|bluetooth|telephony|browser|weather|calendar|news|map|wiper|washer|tpms|tire/i;
const EXCLUDED_WATCH_FIELD_RE = /entrypoint|de\.bmw\.infotainment\.hmi\.|\bhmi\.\w+\.|\.(configText|previewIcon|previewText)$|mirror|folder|climate|audio|radio|media|navi|phone|bluetooth|telephony|browser|weather|calendar|news|map|wiper|washer|tpms|tire/i;

/* 1.12.1 baseline settling & value canonicalization constants. */
const BASELINE_SETTLE_MS = 1500;
const WATCH_POLL_FAST_MS = 250;
const WATCH_POLL_BROAD_MS = 500;
const POSITION_POLL_ACTIVE_MS = 1000;
const POSITION_POLL_DIAG_MS = 3000;
const MAX_STEP_EVENTS = 200;

function hasOwn(obj, key) {
    return Object.prototype.hasOwnProperty.call(obj, key);
}
function isExcludedWatchField(field) {
    const s = String(field || '');
    if (!s) return true;
    return EXCLUDED_WATCH_FIELD_RE.test(s);
}
function isBaselineMarker(v) {
    return v === undefined || v === null || v === '(not seen)' || v === '(baseline)';
}
function stableStringify(v, depth) {
    if (depth > 6) return String(v);
    if (v === null || v === undefined) return '';
    if (typeof v === 'string') return v.trim();
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    if (Array.isArray(v)) {
        return '[' + v.map(function (x) { return stableStringify(x, depth + 1); }).join(',') + ']';
    }
    if (typeof v === 'object') {
        try {
            const keys = Object.keys(v).sort();
            return '{' + keys.map(function (k) {
                return JSON.stringify(k) + ':' + JSON.stringify(v[k]);
            }).join(',') + '}';
        } catch (e) {
            return String(v);
        }
    }
    return String(v);
}
function canonicalValue(v) {
    if (typeof v === 'string') {
        const t = v.trim();
        if ((t.startsWith('{') && t.endsWith('}')) || (t.startsWith('[') && t.endsWith(']'))) {
            try { return stableStringify(JSON.parse(t), 0); } catch (e) { return t; }
        }
        return t;
    }
    return stableStringify(v, 0);
}
function isSameValue(a, b) {
    if (a === b) return true;
    if (isBaselineMarker(a) && isBaselineMarker(b)) return true;
    if (isBaselineMarker(a) || isBaselineMarker(b)) return false;
    return canonicalValue(a) === canonicalValue(b);
}

function watchPollMs(entry, broadCount) {
    if (!entry || entry.priority === 'seat') return WATCH_POLL_FAST_MS;
    return (broadCount || 0) <= 12 ? WATCH_POLL_FAST_MS : WATCH_POLL_BROAD_MS;
}

/* Flush-left full-width layout constants matching BMW Messages 8.28.0. */
const LAYOUT = {
    canvasW: 1600,
    canvasH: 520,
    fallbackLeft: 0,
    fallbackTop: 46,
    fallbackRight: 1600,
    fallbackBottom: 520,
    barH: 92,
    barPad: 10,
    barGap: 8,
    diagPadX: 24,
    buttonCount: 8
};
function computeLayout(area, fullH) {
    const h = fullH > 0 ? fullH : LAYOUT.canvasH;
    const top = area && typeof area.y === 'number' ? area.y : LAYOUT.fallbackTop;
    const bottom = area && typeof area.bottom === 'number' ? Math.min(h, area.bottom) : h;
    /* Flush left full width: zero left inset gap (matches BMW Messages 8.28.0). */
    const x = 0;
    const right = LAYOUT.canvasW;
    const w = right - x;
    const barH = LAYOUT.barH;
    const barY = bottom - barH;
    const bw = (w - LAYOUT.barPad * 2 - LAYOUT.barGap * (LAYOUT.buttonCount - 1)) / LAYOUT.buttonCount;
    return {
        x: x, y: top, right: right, bottom: bottom, w: w, fullH: h,
        barX: x, barY: barY, barW: w, barH: barH,
        barPad: LAYOUT.barPad, barGap: LAYOUT.barGap, buttonW: bw,
        panelX: x, panelY: top, panelW: w, panelH: Math.max(0, h - top),
        diagPadX: LAYOUT.diagPadX,
        touchX: area && typeof area.touchX === 'number' ? area.touchX : null,
        fill: true
    };
}

function isTiltStepId(id) {
    return /^2[lr]-tilt$/.test(String(id || ''));
}

/* Guided physical-button steps, plain language, tilt first (Alex,
   Dec 19). Labels say exactly what to press; the app only watches.
   Each step: press the button, watch for the green FOUND IT banner,
   wait for the seat to stop, tap Next. */
const WATCH_ACTIONS = [
    { id: '2l-tilt', label: 'Tilt the LEFT 2nd-row seat',
      detail: 'Press the tilt button on the left 2nd-row seat so it leans forward. Then push it back upright.' },
    { id: '2r-tilt', label: 'Tilt the RIGHT 2nd-row seat',
      detail: 'Press the tilt button on the right 2nd-row seat so it leans forward. Then push it back upright.' },
    { id: 'cargo-3l-fold', label: 'Fold the LEFT 3rd-row seat',
      detail: 'Press the cargo-area button that folds the left 3rd-row seat down. If one button folds both sides, press it once and Skip the next step.' },
    { id: 'cargo-3r-fold', label: 'Fold the RIGHT 3rd-row seat',
      detail: 'Press the cargo-area button that folds the right 3rd-row seat down. Skip if both sides already folded.' },
    { id: 'cargo-3-unfold', label: 'Raise the 3rd row back up',
      detail: 'Press the cargo-area button that raises the 3rd row back up. If it raises one side at a time, press for both sides.' },
    { id: 'front-passenger-switch', label: 'Move the front passenger seat',
      detail: 'Briefly move the front passenger seat forward or back with the switch on the seat side. This is the test step: it should light up FOUND IT.' }
];
function createWatcher() {
    return { phase: 'idle', step: 0, records: [], current: null };
}
function watcherBegin(w, baseline, stamp, nowMs, opts) {
    if (w.step >= WATCH_ACTIONS.length) { w.phase = 'done'; w.current = null; return null; }
    const a = WATCH_ACTIONS[w.step];
    const base = {};
    Object.keys(baseline || {}).forEach(function (k) {
        if (!isExcludedWatchField(k) && !isBaselineMarker(baseline[k])) {
            base[k] = canonicalValue(baseline[k]);
        }
    });
    const settleMs = opts && typeof opts.settleMs === 'number' && opts.settleMs >= 0
        ? opts.settleMs
        : (typeof nowMs === 'number' ? BASELINE_SETTLE_MS : 0);
    w.current = { id: a.id, label: a.label, detail: a.detail,
        startedAt: stamp, startedAtMs: typeof nowMs === 'number' ? nowMs : 0,
        settleMs: settleMs, settled: settleMs === 0,
        baseline: base, lastValues: Object.assign({}, base),
        changes: {}, order: [], events: [], eventsDropped: 0 };
    w.phase = 'active';
    return w.current;
}
function watcherObserve(w, field, before, after, stamp, nowMs) {
    if (!w || w.phase !== 'active' || !w.current) return null;
    if (isExcludedWatchField(field)) return null;
    const cur = w.current;
    if (!cur.lastValues) cur.lastValues = Object.assign({}, cur.baseline || {});
    if (!cur.events) { cur.events = []; cur.eventsDropped = 0; }
    const normAfter = canonicalValue(after);
    const normBefore = isBaselineMarker(before) ? null : canonicalValue(before);
    /* Settling window: absorb startup snapshots & churn into baseline */
    if (typeof nowMs === 'number' && !cur.settled) {
        if (nowMs - (cur.startedAtMs || 0) >= (cur.settleMs || 0)) {
            cur.settled = true;
        } else {
            cur.baseline[field] = normAfter;
            cur.lastValues[field] = normAfter;
            return null;
        }
    }
    /* First sighting of a field is ALWAYS its baseline, never FOUND */
    const hasLast = hasOwn(cur.lastValues, field);
    if (!hasLast && normBefore === null) {
        cur.baseline[field] = normAfter;
        cur.lastValues[field] = normAfter;
        return null;
    }
    if (normBefore !== null && normBefore === normAfter) return null; // ignore same-value (e.g. 0->0)
    if (hasLast && cur.lastValues[field] === normAfter) return null; // dedupe repeated polls
    const effBefore = hasLast ? cur.lastValues[field]
        : (hasOwn(cur.baseline, field) ? cur.baseline[field] : normBefore);
    if (effBefore === null || effBefore === normAfter) return null;
    cur.lastValues[field] = normAfter;
    const ev = { at: stamp, field: field, before: effBefore, after: normAfter };
    if (cur.events.length < MAX_STEP_EVENTS) cur.events.push(ev);
    else cur.eventsDropped++;
    let ch = cur.changes[field];
    if (!ch) {
        ch = { field: field,
            before: hasOwn(cur.baseline, field) ? cur.baseline[field] : effBefore,
            after: normAfter, count: 0, firstAt: stamp, lastAt: stamp,
            distinctValues: [hasOwn(cur.baseline, field) ? cur.baseline[field] : effBefore] };
        cur.changes[field] = ch;
        cur.order.push(field);
    }
    ch.after = normAfter;
    if (ch.distinctValues.indexOf(normAfter) < 0 && ch.distinctValues.length < 16) {
        ch.distinctValues.push(normAfter);
    }
    ch.count++;
    ch.lastAt = stamp;
    return { field: ch.field, before: ch.before, after: ch.after,
        count: ch.count, firstAt: ch.firstAt, lastAt: ch.lastAt, event: ev };
}
function watcherEnd(w, stamp, skipped) {
    if (!w.current) return null;
    const cur = w.current;
    const record = { id: cur.id, label: cur.label,
        startedAt: cur.startedAt, endedAt: stamp, skipped: !!skipped,
        baselineFields: Object.keys(cur.baseline).length,
        changes: cur.order.map(function (f) { return cur.changes[f]; }),
        eventCount: (cur.events || []).length + (cur.eventsDropped || 0),
        eventsDropped: cur.eventsDropped || 0,
        events: (cur.events || []).slice() };
    w.records.push(record);
    w.current = null;
    w.step++;
    w.phase = w.step >= WATCH_ACTIONS.length ? 'done' : 'idle';
    return record;
}
function watcherChangeLogLine(w, event) {
    const cur = w && w.current;
    return 'SEAT_WATCHER_CHANGE ' + JSON.stringify({
        step: w ? w.step + 1 : 0,
        id: cur ? cur.id : null,
        label: cur ? cur.label : null,
        at: event.at,
        field: event.field,
        before: event.before,
        after: event.after
    });
}
function watcherLogLine(record) {
    return 'SEAT_WATCHER_ACTION ' + JSON.stringify(record);
}

/* ---- 1.12.1 ONE-tap Record / Stop watcher engine ----
   Replaces the 6-step wizard burden:
   1. Tap Record -> settles baseline for BASELINE_SETTLE_MS (absorbing
      startup snapshots and churn silently).
   2. Perform any seat action.
   3. Tap Stop -> auto-diffs, excludes EntryPoint/HMI and same-value
      (0->0) noise, ranks real seat candidates, saves log for Muse. */
function createRecordSession() {
    return {
        mode: 'idle',
        startedAt: null, startedAtMs: 0,
        endedAt: null, endedAtMs: 0,
        settleMs: BASELINE_SETTLE_MS,
        settled: false,
        baseline: {},
        lastValues: {},
        churnDuringSettle: {},
        candidates: {},
        order: [],
        filtered: { excluded: 0, sameValue: 0, initialSnapshot: 0, settleChurn: 0, dedupe: 0 },
        events: [],
        eventsDropped: 0,
        ranked: [],
        summary: null,
        logPath: null
    };
}
function recordStart(session, baseline, stamp, nowMs, opts) {
    const s = session || createRecordSession();
    const settleMs = opts && typeof opts.settleMs === 'number' && opts.settleMs >= 0
        ? opts.settleMs : BASELINE_SETTLE_MS;
    s.mode = 'recording';
    s.startedAt = stamp || '';
    s.startedAtMs = typeof nowMs === 'number' ? nowMs : 0;
    s.endedAt = null;
    s.endedAtMs = 0;
    s.settleMs = settleMs;
    s.settled = settleMs === 0;
    s.baseline = {};
    s.lastValues = {};
    s.churnDuringSettle = {};
    s.candidates = {};
    s.order = [];
    s.filtered = { excluded: 0, sameValue: 0, initialSnapshot: 0, settleChurn: 0, dedupe: 0 };
    s.events = [];
    s.eventsDropped = 0;
    s.ranked = [];
    s.summary = null;
    s.logPath = null;
    Object.keys(baseline || {}).forEach(function (k) {
        if (isExcludedWatchField(k)) {
            s.filtered.excluded++;
            return;
        }
        if (isBaselineMarker(baseline[k])) return;
        const val = canonicalValue(baseline[k]);
        s.baseline[k] = val;
        s.lastValues[k] = val;
    });
    return s;
}
function recordCheckSettle(session, nowMs) {
    if (!session || session.mode !== 'recording') return false;
    if (session.settled) return true;
    const t = typeof nowMs === 'number' ? nowMs : session.startedAtMs;
    if (t - session.startedAtMs >= session.settleMs) {
        session.settled = true;
    }
    return session.settled;
}
function recordObserve(session, field, before, after, stamp, nowMs) {
    if (!session || session.mode !== 'recording') return null;
    if (isExcludedWatchField(field)) {
        session.filtered.excluded++;
        return null;
    }
    const normAfter = canonicalValue(after);
    const normBefore = isBaselineMarker(before) ? null : canonicalValue(before);
    if (typeof nowMs === 'number') recordCheckSettle(session, nowMs);
    /* During baseline settling, absorb everything silently into baseline. */
    if (!session.settled) {
        if (hasOwn(session.baseline, field) && session.baseline[field] !== normAfter) {
            session.filtered.settleChurn++;
            session.churnDuringSettle[field] = (session.churnDuringSettle[field] || 0) + 1;
        } else {
            session.filtered.initialSnapshot++;
        }
        session.baseline[field] = normAfter;
        session.lastValues[field] = normAfter;
        return null;
    }
    const hasLast = hasOwn(session.lastValues, field);
    /* Initial sighting after settling: absorb as baseline, never FOUND. */
    if (!hasLast && normBefore === null) {
        session.baseline[field] = normAfter;
        session.lastValues[field] = normAfter;
        session.filtered.initialSnapshot++;
        return null;
    }
    /* Same-value transition (e.g. 0->0): ignore completely. */
    if (normBefore !== null && normBefore === normAfter) {
        session.filtered.sameValue++;
        return null;
    }
    /* Repeated poll with unchanged value: dedupe. */
    if (hasLast && session.lastValues[field] === normAfter) {
        session.filtered.dedupe++;
        return null;
    }
    const effBefore = hasLast ? session.lastValues[field] : normBefore;
    if (effBefore === null || effBefore === normAfter) {
        session.filtered.sameValue++;
        return null;
    }
    session.lastValues[field] = normAfter;
    const ev = { at: stamp || '', atMs: typeof nowMs === 'number' ? nowMs : 0,
        field: field, before: effBefore, after: normAfter };
    if (session.events.length < MAX_STEP_EVENTS) session.events.push(ev);
    else session.eventsDropped++;
    let c = session.candidates[field];
    if (!c) {
        const initBefore = hasOwn(session.baseline, field) ? session.baseline[field] : effBefore;
        c = {
            field: field,
            before: initBefore,
            after: normAfter,
            count: 0,
            firstAt: stamp || '',
            lastAt: stamp || '',
            distinctValues: [initBefore],
            settleChurn: session.churnDuringSettle[field] || 0
        };
        session.candidates[field] = c;
        session.order.push(field);
    }
    c.after = normAfter;
    if (c.distinctValues.indexOf(normAfter) < 0 && c.distinctValues.length < 16) {
        c.distinctValues.push(normAfter);
    }
    c.count++;
    c.lastAt = stamp || '';
    return { field: c.field, before: c.before, after: c.after, count: c.count, event: ev };
}
function rankSeatCandidate(c) {
    const f = String(c && c.field || '');
    let score = 0;
    if (/SeatTargetAdjustment|SeatCommandProxyCtrl|de\.bmw\.body\.seat\./i.test(f)) score += 50;
    else if (/SeatFunction|ComfortFunctionIuK|ControlPaDi|statusPaDi|controlPaDi/i.test(f)) score += 35;
    if (/seat|sitz|lehne|backrest|recline|klapp|fond|reihe|dritt|ladeboden|rueckbank|rückbank|kopfstuetze|kopfstütze|easy.?entry|maxspace|maxcomfort|tilt/i.test(f)) score += 25;
    if (/cargo|trunk|tailgate|latch|switch|button|taster|schalter|armrest|headrest|rail|actuator|bench|bank/i.test(f)) score += 15;
    const persistent = c.before !== c.after;
    if (persistent) score += 15;
    else if ((c.distinctValues || []).length >= 2) score -= 10;
    else score -= 100;
    if (c.count >= 1 && c.count <= 10) score += 10;
    else if (c.count > 50) score -= 15;
    if ((c.settleChurn || 0) >= 3) score -= 25;
    return score;
}
function formatCandidateTransition(c) {
    if (!c) return '';
    if (c.before !== c.after) {
        return trunc(c.before, 36) + ' -> ' + trunc(c.after, 36);
    }
    const vals = (c.distinctValues || []).slice(0, 3).map(function (v) { return trunc(v, 20); });
    if (vals.length >= 2) return vals.join(' -> ') + ' -> ' + vals[0] + ' (pulse)';
    return '';
}
function recordStop(session, stamp, nowMs) {
    if (!session) return null;
    session.mode = 'results';
    session.endedAt = stamp || '';
    session.endedAtMs = typeof nowMs === 'number' ? nowMs : session.startedAtMs;
    const ranked = [];
    session.order.forEach(function (field) {
        const c = session.candidates[field];
        if (!c) return;
        if (isExcludedWatchField(c.field)) {
            session.filtered.excluded++;
            return;
        }
        const distinct = c.distinctValues || [];
        if (c.before === c.after && distinct.length < 2) {
            session.filtered.sameValue++;
            return;
        }
        const item = {
            field: c.field,
            before: c.before,
            after: c.after,
            count: c.count,
            firstAt: c.firstAt,
            lastAt: c.lastAt,
            distinctValues: distinct.slice(),
            settleChurn: c.settleChurn || 0,
            persistent: c.before !== c.after,
            score: rankSeatCandidate(c),
            transition: formatCandidateTransition(c)
        };
        ranked.push(item);
    });
    ranked.sort(function (a, b) {
        return b.score - a.score || a.count - b.count || a.field.localeCompare(b.field);
    });
    session.ranked = ranked;
    const totalFiltered = session.filtered.excluded + session.filtered.sameValue +
        session.filtered.initialSnapshot + session.filtered.settleChurn + session.filtered.dedupe;
    const summary = {
        startedAt: session.startedAt,
        endedAt: session.endedAt,
        durationMs: Math.max(0, session.endedAtMs - session.startedAtMs),
        settleMs: session.settleMs,
        baselineFields: Object.keys(session.baseline).length,
        filtered: Object.assign({ total: totalFiltered }, session.filtered),
        totalEvents: session.events.length + session.eventsDropped,
        eventsDropped: session.eventsDropped,
        candidates: ranked,
        events: session.events.slice()
    };
    session.summary = summary;
    return summary;
}
function recordSessionLogLine(summary) {
    return 'SEAT_WATCHER_SESSION ' + JSON.stringify(summary);
}
function saveRecordSessionLog(summary, fsImpl, logPath) {
    if (!summary || !fsImpl || typeof fsImpl.appendFileSync !== 'function' || !logPath) {
        return { saved: false, path: null };
    }
    try {
        fsImpl.appendFileSync(logPath, recordSessionLogLine(summary) + '\n', 'utf8');
        return { saved: true, path: logPath };
    } catch (e) {
        return { saved: false, path: null, error: String(e && e.message || e) };
    }
}
function recordView(session, info, nowMs) {
    info = info || {};
    const s = session || createRecordSession();
    const watchLine = 'Watching ' + (info.fields || 0) + ' fields on ' +
        (info.ifaces || 0) + ' interfaces (' + (info.available || 0) +
        ' available, ' + (info.pollMs || WATCH_POLL_FAST_MS) +
        'ms poll) - EntryPoint/HMI excluded, read-only';
    const filt = s.filtered || { excluded: 0, sameValue: 0, initialSnapshot: 0, settleChurn: 0, dedupe: 0 };
    const filteredTotal = filt.excluded + filt.sameValue + filt.initialSnapshot + filt.settleChurn + filt.dedupe;
    if (s.mode === 'recording') {
        const t = typeof nowMs === 'number' ? nowMs : s.startedAtMs;
        const settled = s.settled || (t - s.startedAtMs >= s.settleMs);
        const liveRanked = s.order.map(function (f) { return s.candidates[f]; })
            .filter(function (c) { return c && !isExcludedWatchField(c.field) && (c.before !== c.after || (c.distinctValues || []).length >= 2); })
            .map(function (c) { return Object.assign({}, c, { score: rankSeatCandidate(c), transition: formatCandidateTransition(c) }); })
            .sort(function (a, b) { return b.score - a.score || a.count - b.count || a.field.localeCompare(b.field); });
        if (!settled) {
            return {
                mode: 'recording',
                title: 'Seat Watcher: settling',
                status: 'settling',
                statusTitle: 'SETTLING BASELINE...',
                statusDetail: 'Hold still briefly while startup values stabilize. Noise is ignored automatically.',
                prompt: 'Preparing to record',
                detail: 'Baseline fields: ' + Object.keys(s.baseline).length + '  |  Filtered noise: ' + filteredTotal,
                watchLine: watchLine,
                changedHeader: '',
                lines: [],
                buttons: ['Stop', 'Cancel']
            };
        }
        const elapsedSec = Math.max(0, Math.round((t - s.startedAtMs) / 1000));
        const found = liveRanked.length > 0;
        return {
            mode: 'recording',
            title: 'Seat Watcher: recording (' + elapsedSec + 's)',
            status: found ? 'found' : 'waiting',
            statusTitle: found ? 'FOUND ' + liveRanked.length + ' SIGNAL(S)' : 'RECORDING - WAITING',
            statusDetail: found
                ? 'Wait for the seat to stop, then tap Stop for ranked results.'
                : 'Do your seat action now (tilt, fold, or unfold), then tap Stop.',
            prompt: found ? 'Signal change detected' : 'Waiting for seat movement',
            detail: 'Baseline: ' + Object.keys(s.baseline).length + ' fields  |  Filtered noise: ' + filteredTotal,
            watchLine: watchLine,
            changedHeader: found ? 'Top live candidates:' : '',
            lines: liveRanked.slice(0, 4).map(function (c, i) {
                return '#' + (i + 1) + ' ' + c.field + ': ' + c.transition +
                    (c.count > 1 ? ' (x' + c.count + ')' : '');
            }),
            buttons: ['Stop', 'Cancel']
        };
    }
    if (s.mode === 'results') {
        const ranked = s.ranked || [];
        const hasFound = ranked.length > 0;
        return {
            mode: 'results',
            title: 'Seat Watcher: results',
            status: hasFound ? 'found' : 'none',
            statusTitle: hasFound
                ? 'FOUND ' + ranked.length + ' CANDIDATE(S)'
                : 'No real seat signal detected',
            statusDetail: hasFound
                ? 'Filtered ' + filteredTotal + ' noise/churn event(s). Ranked log saved for Muse.'
                : 'Filtered ' + filteredTotal + ' noise/churn event(s). Mechanical tilt may send no signal. Log saved.',
            prompt: hasFound ? 'Ranked real seat candidates' : 'Nothing moved electrically',
            detail: 'Duration: ' + Math.max(0, Math.round(((s.endedAtMs || 0) - (s.startedAtMs || 0)) / 1000)) +
                's  |  Log: SEAT_WATCHER_SESSION' + (s.logPath ? ' + file' : ''),
            watchLine: watchLine,
            changedHeader: hasFound ? 'Best matches first:' : '',
            lines: ranked.slice(0, 6).map(function (c, i) {
                const tag = c.persistent ? 'STATE' : 'PULSE';
                return '#' + (i + 1) + ' [' + tag + ' ' + c.score + '] ' + c.field +
                    ': ' + c.transition + (c.count > 1 ? ' (x' + c.count + ')' : '');
            }),
            buttons: ['Record again', 'Back to diag', 'Close']
        };
    }
    return {
        mode: 'idle',
        title: 'Seat Watcher',
        status: 'waiting',
        statusTitle: 'READY TO RECORD',
        statusDetail: 'ONE tap Record, move any seat, then tap Stop.',
        prompt: 'Record & auto-diff seat signals',
        detail: 'Automatically waits for a stable baseline, ignores EntryPoint/HMI and 0->0 churn, ranks real candidates, and saves the log for Muse.',
        watchLine: watchLine,
        changedHeader: '',
        lines: [],
        buttons: ['Record', 'Back to diag', 'Close']
    };
}
/* Screen model for the watcher prompt/summary, pure so the preview
   image and tests render exactly what the car draws. */
function watcherView(w, info) {
    info = info || {};
    const watchLine = 'Watching ' + (info.fields || 0) + ' fields on ' +
        (info.ifaces || 0) + ' interfaces (' + (info.available || 0) +
        ' available, ' + (info.pollMs || WATCH_POLL_FAST_MS) +
        'ms poll) - read-only, no commands sent';
    if (w.phase === 'done' || (w.phase === 'idle' && w.records.length &&
        w.step >= WATCH_ACTIONS.length)) {
        const foundSteps = w.records.filter(function (r) {
            return !r.skipped && r.changes.length > 0;
        }).length;
        const triedSteps = w.records.filter(function (r) {
            return !r.skipped;
        }).length;
        const triedTilt = w.records.filter(function (r) {
            return !r.skipped && isTiltStepId(r.id);
        });
        const tiltFound = triedTilt.some(function (r) { return r.changes.length > 0; });
        const tiltAllQuiet = triedTilt.length > 0 && !tiltFound;
        return { mode: 'done', title: 'Seat watcher: done',
            status: foundSteps ? 'found' : 'none',
            statusTitle: foundSteps
                ? 'FOUND IT in ' + foundSteps + ' of ' + triedSteps + ' steps' +
                    (tiltAllQuiet ? ' (tilt may be mechanical)' : '')
                : 'No electrical change detected',
            statusDetail: foundSteps
                ? (tiltAllQuiet
                    ? 'Other seat signals changed. Tilt may be mechanical (normal). Photo this screen for Muse.'
                    : 'The app saw seat signals change. Photo this screen and send it to Muse.')
                : 'Nothing is broken — if tilt is mechanical, no signal will fire. Photo this screen and send it to Muse.',
            prompt: 'All done',
            detail: 'Full timestamped before -> after log is saved as SEAT_WATCHER_CHANGE / SEAT_WATCHER_ACTION.',
            watchLine: watchLine,
            lines: w.records.map(function (r, i) {
                return (i + 1) + '. ' + r.label + '  ' +
                    (r.skipped ? 'SKIPPED'
                        : r.changes.length ? 'FOUND - ' + r.changes.length +
                            ' signal(s) changed'
                        : isTiltStepId(r.id) ? 'no electrical change (may be mechanical)'
                        : 'no electrical change');
            }),
            buttons: ['Back to diag', 'Run again', 'Close'] };
    }
    const cur = w.current;
    if (!cur) {
        return { mode: 'idle', title: 'Seat watcher',
            status: 'waiting', statusTitle: 'Ready when you are',
            statusDetail: 'Tap Start, then do what each step says.',
            prompt: 'Find the seat signals',
            detail: 'I watch every seat, body, door, latch, switch, and cargo signal. You press one button at a time, ' +
                WATCH_ACTIONS.length + ' steps, tilt first. When a signal changes, this screen turns green and says FOUND IT.',
            watchLine: watchLine, lines: [], buttons: ['Start', 'Close'] };
    }
    const changed = cur.order.map(function (f) { return cur.changes[f]; });
    const found = changed.length > 0;
    const isTilt = isTiltStepId(cur.id);
    return { mode: 'active',
        title: 'Step ' + (w.step + 1) + ' of ' + WATCH_ACTIONS.length,
        status: found ? 'found' : 'waiting',
        statusTitle: found ? 'FOUND IT' : (isTilt ? 'Waiting... (read-only)' : 'Waiting...'),
        statusDetail: found
            ? changed.length + ' signal(s) changed. Wait for the seat to stop, then tap Next.'
            : (isTilt
                ? 'No electrical change yet. If tilt is mechanical, nothing may change — not broken. Tap Next when done.'
                : 'No change yet. Press the button below now.'),
        prompt: cur.label, detail: cur.detail,
        watchLine: watchLine,
        changedHeader: found ? 'What changed:' : '',
        lines: changed.slice(-3).map(function (c) {
            return c.lastAt + ' ' + c.field + ': ' + c.before + ' -> ' + c.after +
                (c.count > 1 ? ' (x' + c.count + ')' : '');
        }),
        buttons: ['Next', 'Skip', 'Redo', 'Finish'] };
}

function probeScan(catalog) {
    const ifaces = (catalog && catalog.interfaces) || {};
    const instMap = (catalog && catalog.instanceIDs) || {};
    const datatypes = (catalog && catalog.datatypes) || {};
    const names = Object.keys(ifaces);
    function membersOf(o, groups) {
        const out = [];
        groups.forEach(function (g) {
            const grp = o && o[g];
            if (grp && typeof grp === 'object') {
                Object.keys(grp).forEach(function (n) {
                    out.push({ name: n, def: grp[n] });
                });
            }
        });
        return out;
    }
    const matches = [], usages = [], park = [], padiOwners = [];
    const candidates = [], bodyIfaces = [], writable = [], liveWatchMap = {};
    const WRITABLE_NS_RE = /^de\.bmw\.body\.|seat|comfort|cargo|interior|cabin|rear|fond|sitz|bdc|SeatCommandProxyCtrl|SeatTargetAdjustment/i;
    names.forEach(function (name) {
        const o = ifaces[name] || {};
        const methods = membersOf(o, ['methods']);
        const fields = membersOf(o, ['fields']);
        const events = membersOf(o, ['events', 'broadcasts']);
        const all = methods.map(function (m) { return { kind: 'M', name: m.name, def: m.def }; })
            .concat(fields.map(function (m) { return { kind: 'F', name: m.name, def: m.def }; }))
            .concat(events.map(function (m) { return { kind: 'E', name: m.name, def: m.def }; }));
        if (/^de\.bmw\.body\./i.test(name)) bodyIfaces.push(name);
        /* one-shot: EVERY writable surface in relevant namespaces,
           regardless of member name (generic requestAction /
           setComfortState / executeCommand included). No caps. */
        if (WRITABLE_NS_RE.test(name)) {
            all.forEach(function (m) {
                const isMethod = m.kind === 'M';
                const isSetter = m.kind === 'F' && !!(m.def && m.def.setter);
                if (!isMethod && !isSetter) return;
                const refs = collectRefs(m.def, [], 0);
                const params = [];
                (function walk(v, depth) {
                    if (!v || typeof v !== 'object' || depth > 6) return;
                    if (typeof v.name === 'string' && typeof v.dataRef === 'string')
                        params.push(v.name + ':' + v.dataRef + ' = ' +
                            describeRef(v.dataRef, datatypes, 0));
                    Object.keys(v).forEach(function (k) { walk(v[k], depth + 1); });
                })(m.def, 0);
                let raw = '';
                try { raw = JSON.stringify(m.def); } catch (e) { raw = ''; }
                writable.push({
                    iface: name, kind: m.kind, member: m.name,
                    serviceId: o.serviceId || null,
                    instances: instMap[name] || {},
                    id: (m.def && (m.def.id || m.def.methodId || m.def.eventId)) || null,
                    detail: memberDetail(m.def, datatypes),
                    refs: refs,
                    resolved: refs.map(function (r) {
                        return r + ' = ' + describeRef(r, datatypes, 0);
                    }),
                    params: params, raw: raw
                });
            });
        }
        /* 1.12.1 live-diff targets: ALL seat-related sensors plus body,
           door, latch, switch, cargo, PaDi, seatcommandproxy, and
           plausibly related interior/actuator interfaces. EntryPoint,
           de.bmw.infotainment.hmi.*, and unrelated noise domains are
           excluded entirely so they can never spam or trigger FOUND. */
        if (!NOISE_RE.test(name) && !WATCH_NOISE_RE.test(name)) {
            const ifaceSeat = SEAT_SENSOR_RE.test(name);
            const ifaceBroad = BROAD_WATCH_IFACE_RE.test(name) || /^de\.bmw\.body\./i.test(name);
            const memberSeat = function (m) {
                return !isExcludedWatchField(name + '.' + m.name) &&
                    (ifaceSeat || SEAT_SENSOR_RE.test(m.name) ||
                    collectRefs(m.def, [], 0).some(function (r) {
                        return SEAT_SENSOR_RE.test(r);
                    }));
            };
            const memberBroad = function (m) {
                if (isExcludedWatchField(name + '.' + m.name)) return false;
                return ifaceBroad || BROAD_WATCH_MEMBER_RE.test(m.name) ||
                    collectRefs(m.def, [], 0).some(function (r) {
                        return BROAD_WATCH_MEMBER_RE.test(r);
                    });
            };
            const memberWatch = function (m) {
                return memberSeat(m) || memberBroad(m);
            };
            const watchFields = fields.filter(function (f) {
                return f.def && (f.def.notifier || f.def.getter) && memberWatch(f);
            });
            const watchEvents = events.filter(memberWatch);
            if (watchFields.length || watchEvents.length) {
                const isSeatPriority = ifaceSeat ||
                    watchFields.some(memberSeat) || watchEvents.some(memberSeat);
                const insts = Object.keys(instMap[name] || {});
                (insts.length ? insts : ['1']).forEach(function (inst) {
                    const key = name + '@' + inst;
                    if (!liveWatchMap[key])
                        liveWatchMap[key] = { iface: name, instance: inst,
                            priority: isSeatPriority ? 'seat' : 'broad',
                            fields: [], broadcasts: [] };
                    else if (isSeatPriority) liveWatchMap[key].priority = 'seat';
                    const entry = liveWatchMap[key];
                    watchFields.forEach(function (f) {
                        if (entry.fields.indexOf(f.name) < 0) entry.fields.push(f.name);
                    });
                    watchEvents.forEach(function (f) {
                        if (entry.broadcasts.indexOf(f.name) < 0)
                            entry.broadcasts.push(f.name);
                    });
                });
            }
        }
        /* usages: members whose type refs point at PaDi / target /
           broad German seat types (1.9.0) */
        all.forEach(function (m) {
            const refs = collectRefs(m.def, [], 0);
            /* broad candidates: any member, any interface, whose name
               or datatype ref carries a German/fold seat term. This
               catches a fold request hiding in a generic interface. */
            if (!NOISE_RE.test(name) && !NOISE_RE.test(m.name) &&
                (BROAD_RE.test(m.name) || FOLD_RE.test(m.name) ||
                 refs.some(function (r) { return BROAD_RE.test(r); }))) {
                const fl2 = [];
                if (m.def && m.def.setter) fl2.push('set');
                if (m.def && m.def.getter) fl2.push('get');
                if (m.def && m.def.notifier) fl2.push('notify');
                candidates.push({
                    iface: name, kind: m.kind, member: m.name,
                    flags: fl2.join(' '),
                    detail: memberDetail(m.def, datatypes),
                    refs: refs.join(',')
                });
            }
            refs.forEach(function (r) {
                if (TARGET_RE.test(r) || BROAD_RE.test(r)) {
                    const fl = [];
                    if (m.def && m.def.setter) fl.push('set');
                    if (m.def && m.def.getter) fl.push('get');
                    if (m.def && m.def.notifier) fl.push('notify');
                    usages.push(name + '.' + m.kind + ':' + m.name +
                        ' -> ' + r + (fl.length ? ' [' + fl.join(' ') + ']' : ''));
                }
            });
            if (/gear|selector|park|standstill|transmission/i.test(m.name) &&
                !/oil|temp|warn|program/i.test(m.name) && m.kind === 'F') {
                park.push(name + '.' + m.name + ' ' + memberDetail(m.def, datatypes));
            }
        });
        const padiFields = fields.filter(function (f) {
            return f.name === 'controlPaDi' || f.name === 'statusPaDi';
        });
        if (padiFields.length) padiOwners.push({
            name: name, instances: Object.keys(instMap[name] || {}),
            instanceIds: instMap[name] || {}, serviceId: o.serviceId || null,
            fields: padiFields.map(function (f) { return f.name; })
        });
        if (NOISE_RE.test(name) && !TARGET_RE.test(name) && !padiFields.length) return;
        const foldHits = all.filter(function (m) {
            return FOLD_RE.test(m.name) && !NOISE_RE.test(m.name);
        });
        let tier = 9;
        if (TARGET_RE.test(name) || padiFields.length) tier = 0;
        else if (/seatcommandproxy/i.test(name)) tier = 1;
        else if (foldHits.length) tier = 1;
        else if (/comfortfunctioniuk|seatfunction/i.test(name)) tier = 2;
        else if (/seat/i.test(name)) tier = 3;
        else if (all.some(function (m) {
            return /seat/i.test(m.name) || BROAD_RE.test(m.name);
        })) tier = 4;
        if (tier > 4) return;
        const detail = function (list) {
            return list.map(function (m) {
                let raw = '';
                try { raw = JSON.stringify(m.def); } catch (e) { raw = ''; }
                return { name: m.name, detail: memberDetail(m.def, datatypes), raw: raw };
            });
        };
        matches.push({
            name: name, tier: tier,
            instances: Object.keys(instMap[name] || {}),
            serviceId: o.serviceId || null,
            methods: detail(methods), fields: detail(fields), events: detail(events),
            hits: foldHits.map(function (m) { return m.kind + ':' + m.name; })
        });
    });
    matches.sort(function (a, b) {
        return a.tier - b.tier || b.hits.length - a.hits.length ||
            a.name.localeCompare(b.name);
    });
    /* targeted datatypes + seat/PaDi enums with values (no mirror noise) */
    const types = [], enums = [];
    Object.keys(datatypes).forEach(function (ref) {
        const dt = datatypes[ref] || {};
        if ((/padi|seattargetadjustment|seatcommandproxy|seataction|seatoperation|seatposition|seatmovement|targetadjustment|seatavailability|consumerid|seattypes/i.test(ref) ||
             BROAD_RE.test(ref))) {
            types.push({ name: ref, detail: describeRef(ref, datatypes, 0) });
            collectRefs(dt, [], 0).forEach(function (r) {
                if (TARGET_RE.test(r))
                    usages.push('type ' + shortName(ref) + ' -> ' + r);
            });
        }
        if (dt.type === 'enum' && (/seat|padi/i.test(ref) || BROAD_RE.test(ref) ||
             Object.keys(dt.items || {}).some(function (k) {
                 return BROAD_RE.test(k) || FOLD_RE.test(k);
             })) &&
            !NOISE_RE.test(ref)) {
            enums.push({ name: ref, items: Object.keys(dt.items || {}).map(function (k) {
                return k + '=' + dt.items[k];
            }) });
        }
    });
    types.sort(function (a, b) { return a.name.localeCompare(b.name); });
    enums.sort(function (a, b) { return a.name.localeCompare(b.name); });
    /* Park/speed definitions from the real maps */
    const safety = {};
    [['gear', 'de.bmw.infrastructure.VehicleInformation', ['statusGearboxDrive', 'DataPowerTrain2']],
     ['speed', 'de.bmw.infotainment.vehicle.Vehicle2', ['statusCarSpeed2']]
    ].forEach(function (spec) {
        const o = ifaces[spec[1]];
        safety[spec[0] + 'Iface'] = o ? spec[1] : null;
        safety[spec[0] + 'Instances'] = Object.keys(instMap[spec[1]] || {});
        safety[spec[0] + 'Fields'] = o ? Object.keys(o.fields || {}) : [];
        safety[spec[0] + 'Detail'] = spec[2].map(function (f) {
            const def = o && o.fields && o.fields[f];
            return f + ': ' + (def ? memberDetail(def, datatypes) : 'not in catalog');
        });
    });
    /* Command candidates first: ControlPaDiFolding before
       SeatTargetAdjustment, setters/methods before getter-only,
       interface members before datatype references. */
    usages.sort(function (a, b) {
        const score = function (u) {
            let n = 0;
            if (/ControlPaDiFolding/.test(u)) n -= 40;
            if (/SeatTargetAdjustment/.test(u)) n -= 20;
            if (/\[set/.test(u) || /\.M:/.test(u)) n -= 10;
            if (/^type /.test(u)) n += 30;
            return n;
        };
        return score(a) - score(b) || a.localeCompare(b);
    });
    /* broad candidates: writable/method first (a fold request is a
       setter or method, not a getter), German fold terms first */
    candidates.sort(function (a, b) {
        const score = function (c) {
            let n = 0;
            if (c.kind === 'M') n -= 20;
            if (/set/.test(c.flags)) n -= 20;
            if (/umklapp|sitzkomfort|ladeboden|maxspace/i.test(c.member)) n -= 15;
            if (/^de\.bmw\.body\./i.test(c.iface)) n -= 10;
            if (c.kind === 'E') n += 10;
            return n;
        };
        return score(a) - score(b) ||
            (a.iface + a.member).localeCompare(b.iface + b.member);
    });
    bodyIfaces.sort();
    /* score writable candidates: fold/seat terms first, generic
       command names in relevant namespaces still rank above noise */
    const wscore = function (w) {
        const hay = w.iface + '.' + w.member + ' ' + w.refs.join(' ');
        let n = 0;
        if (/umklapp|klapp|fold(?!er)|sitzkomfort|ladeboden|maxspace|maxcomfort/i.test(hay)) n -= 60;
        if (/seat|sitz|lehne|backrest|third|dritt|reihe|fond|rear|cargo/i.test(hay)) n -= 40;
        if (/comfort/i.test(hay)) n -= 25;
        if (/requestaction|setcomfortstate|executecommand|triggerfunction|request|execute|trigger|command|control/i.test(w.member)) n -= 20;
        if (/^de\.bmw\.body\.seat\./i.test(w.iface)) n -= 15;
        else if (/^de\.bmw\.body\./i.test(w.iface)) n -= 8;
        if (/SeatCommandProxyCtrl|SeatTargetAdjustment/.test(w.iface)) n -= 10;
        if (w.kind === 'F') n -= 5;
        if (/massage|heating|cooling|mirror|folder|light|window|door|lock/i.test(hay)) n += 30;
        return n;
    };
    writable.forEach(function (w) { w.score = wscore(w); });
    writable.sort(function (a, b) {
        return a.score - b.score ||
            (a.iface + a.member).localeCompare(b.iface + b.member);
    });
    const outside = writable.filter(function (w) {
        return !/SeatCommandProxyCtrl|SeatTargetAdjustment/.test(w.iface);
    });
    const oneShot = {
        totalIfaces: names.length,
        bodyIfaces: bodyIfaces.length,
        writable: writable,
        writableCount: writable.length,
        methodCount: writable.filter(function (w) { return w.kind === 'M'; }).length,
        setterCount: writable.filter(function (w) { return w.kind === 'F'; }).length,
        outsideCount: outside.length,
        top5: writable.slice(0, 5),
        verdict: outside.length === 0
            ? 'NO_WRITABLE_SEAT_FOLD_EXPOSED'
            : outside.length + ' writable methods/setters outside ' +
              'SeatCommandProxyCtrl/SeatTargetAdjustment (see log)',
        liveWatch: Object.keys(liveWatchMap).sort().map(function (k) {
            return liveWatchMap[k];
        }),
        liveWatchFields: Object.keys(liveWatchMap).reduce(function (n, k) {
            const e = liveWatchMap[k];
            return n + (e.fields || []).length + (e.broadcasts || []).length;
        }, 0)
    };
    return {
        total: names.length, datatypeCount: Object.keys(datatypes).length,
        matches: matches, usages: usages, types: types, enums: enums, padiOwners: padiOwners,
        park: park, safety: safety, candidates: candidates, bodyIfaces: bodyIfaces,
        oneShot: oneShot
    };
}

/* Full one-shot dump lines for the app log, every line prefixed.
   Pure so tests verify prefix, verdict and resolved params. */
function oneShotLogLines(probe) {
    const os = probe.oneShot || { writable: [], top5: [], liveWatch: [] };
    const lines = [];
    const push = function (t) { lines.push('ONE_SHOT_SEAT_PROBE ' + t); };
    push('summary interfaces=' + os.totalIfaces + ' body=' + os.bodyIfaces +
        ' writable=' + os.writableCount + ' methods=' + os.methodCount +
        ' setters=' + os.setterCount + ' outsideProxyTarget=' + os.outsideCount +
        ' seatSensorFields=' + (os.liveWatchFields || 0) +
        ' seatSensorIfaces=' + os.liveWatch.length);
    push('verdict ' + os.verdict);
    os.top5.forEach(function (w, i) {
        push('top' + (i + 1) + ' ' + w.iface + '.' + w.kind + ':' + w.member +
            (w.kind === 'F' ? ' [set]' : '') + ' score=' + w.score);
    });
    os.writable.forEach(function (w) {
        push('writable ' + w.iface + '.' + w.kind + ':' + w.member +
            (w.kind === 'F' ? ' [set]' : '') +
            ' serviceId=' + w.serviceId + ' id=' + w.id +
            ' instances=' + JSON.stringify(w.instances) +
            ' detail=' + w.detail +
            (w.params.length ? ' params=[' + w.params.join(' | ') + ']' : '') +
            (w.resolved.length ? ' resolved=[' + w.resolved.join(' | ') + ']' : '') +
            ' raw=' + w.raw);
    });
    (probe.candidates || []).forEach(function (c) {
        push('candidate ' + c.iface + '.' + c.kind + ':' + c.member +
            (c.flags ? ' [' + c.flags + ']' : '') + ' ' + c.detail + ' refs=' + c.refs);
    });
    (probe.usages || []).forEach(function (u) { push('usage ' + u); });
    (probe.types || []).forEach(function (t) { push('type ' + t.name + ' ' + t.detail); });
    (probe.enums || []).forEach(function (e) {
        push('enum ' + e.name + ' ' + e.items.join(','));
    });
    (probe.bodyIfaces || []).forEach(function (b) { push('bodyiface ' + b); });
    (probe.matches || []).forEach(function (m) {
        push('match tier' + m.tier + ' ' + m.name + ' serviceId=' + m.serviceId +
            ' instances=' + m.instances.join(',') + ' hits=' + m.hits.join(','));
        [['M', m.methods], ['F', m.fields], ['E', m.events]].forEach(function (grp) {
            grp[1].forEach(function (mm) {
                push('member ' + m.name + '.' + grp[0] + ':' + mm.name + ' ' +
                    mm.detail + ' raw=' + (mm.raw || ''));
            });
        });
    });
    (probe.park || []).forEach(function (pk) { push('park ' + pk); });
    os.liveWatch.forEach(function (w) {
        push('livewatch ' + w.iface + ' inst=' + w.instance +
            ' fields=' + (w.fields || []).join(',') +
            ' broadcasts=' + (w.broadcasts || []).join(','));
    });
    return lines;
}

/* Diagnostics pages as plain line lists, built pure so tests render
   exactly what the car draws. Max 11 lines per page at size 17-20,
   every line pre-wrapped to panel width: no overlap, no columns. */
const DIAG = { w: 1552, lineH: 24, maxLines: 17 };
function wrapLine(s, size, width) {
    const max = Math.max(12, Math.floor((width || DIAG.w) / (size * 0.60)));
    s = clean(s);
    if (s.length <= max) return [s];
    const out = [];
    let cur = '';
    s.split(' ').forEach(function (word) {
        while (word.length > max) {
            if (cur) { out.push(cur); cur = ''; }
            out.push(word.slice(0, max - 1) + '-');
            word = word.slice(max - 1);
        }
        if (cur && (cur + ' ' + word).length > max) { out.push(cur); cur = word; }
        else cur = cur ? cur + ' ' + word : word;
    });
    if (cur) out.push(cur);
    return out;
}
function diagPages(d) {
    /* 1.8.0 read-only live test, hard cap 2 pages, live values first
       on both pages. Page 1: SeatCommandProxyCtrl status/methods,
       changes, compact PaDi. (1.6.0 page 1 was ControlPaDi
       identity, current controlPaDi/statusPaDi values, timestamped
       changes, wrapper members and the full folding enum. Page 2:
       SeatTargetAdjustment members, full ConsumerIdType and target
       structs, live target/status values and getCurrentPosition
       replies. Long lines wrap; nothing is truncated mid-enum.
       Alex test: park, open diag, note baseline, fold 3rd row with
       native Seat comfort, return and compare. No command is sent. */
    const live = d.live || {};
    const L = function (t, size, color, bold, x) {
        return { t: clean(t), size: size || 17, color: color || '#dce8f5',
            bold: !!bold, x: x || 0 };
    };
    const wrapAll = function (lines) {
        const out = [];
        lines.forEach(function (ln) {
            wrapLine(ln.t, ln.size, DIAG.w - (ln.x || 0)).forEach(function (part, i) {
                out.push({ t: part, size: ln.size, color: ln.color,
                    bold: ln.bold, x: (ln.x || 0) + (i ? 24 : 0) });
            });
        });
        return out.slice(0, DIAG.maxLines);
    };
    if (!d.probe) {
        return [{ title: 'X7 Seats diag 1/1: summary', lines: wrapAll([
            L('No movement commands sent. Movement disabled, fail-closed.', 19, '#ffd60a', true),
            L('Speed ' + (d.speed == null ? 'unknown' : d.speed) + ' (age ' + d.speedAge +
                '), gear ' + (d.gear || 'unknown') + ' (age ' + d.gearAge +
                '), connected ' + d.connected, 19, '#ffffff'),
            L('Safety gate: ' + (d.gateReasons.join('; ') || 'allowed'), 17, '#ffd60a'),
            L('Catalog read failed: ' + (d.probeError || 'pending'), 18, '#ffd60a', true),
            L('proxyStatus: ' + (live.proxyStatus || 'none yet'), 17, '#4ade80'),
            L('Live PaDi: ' + (live.padiError || live.statusPaDi || 'not read yet'), 17),
            L('Cabin image: ' + d.imageInfo, 17, '#8e96a6')
        ]) }];
    }
    const probe = d.probe;
    const typeOf = function (re) {
        return probe.types.filter(function (t) { return re.test(t.name); })[0];
    };
    const ifaceOf = function (re) {
        return probe.matches.filter(function (m) { return re.test(m.name); })[0];
    };
    /* page 1 (1.8.0): SeatCommandProxyCtrl live status first, then
       start/alive/stop method details, newest changes, compact PaDi.
       Live values lead both pages so the 17-line wrap cap can never
       slice them off (Claude capture patch, verified: page 2 live
       lines were last and got truncated). PaDi wrapper/folding enum
       detail moved to the app log only. */
    const proxyIface = ifaceOf(/SeatCommandProxyCtrl$/);
    /* page 1 (1.10.0): one-shot summary FIRST, compact, so the
       17-line wrap cap can never slice it off. Totals, top 5
       writable candidates, verdict, then live proxy/PaDi. */
    const os = probe.oneShot || { top5: [], verdict: 'no one-shot data' };
    const p1 = [
        L('READ-ONLY ONE-SHOT. No command sent. Speed ' +
            (d.speed == null ? '?' : d.speed) + ' gear ' + (d.gear || '?') +
            ' proxy ' + (d.iface.proxy || '?') + ' comfort ' + (d.iface.comfort || '?'),
            17, '#ffd60a', true),
        L('ONE-SHOT: ' + os.totalIfaces + ' ifaces, ' + os.bodyIfaces +
            ' de.bmw.body, ' + os.writableCount + ' writable (' +
            os.methodCount + ' methods + ' + os.setterCount + ' setters), ' +
            os.outsideCount + ' outside proxy/target', 17, '#ffffff', true)
    ];
    os.top5.forEach(function (w, i) {
        p1.push(L('Top' + (i + 1) + ' ' + shortName(w.iface) + '.' + w.kind +
            ':' + w.member + (w.kind === 'F' ? ' [set]' : ''),
            17, '#4ade80', false, 24));
    });
    if (!os.top5.length) p1.push(L('Top writable: none found', 17, '#ffd60a'));
    p1.push(L('Verdict: ' + os.verdict, 17, '#ffd60a', true));
    p1.push(L('proxyStatus: ' + (live.proxyStatus || 'none yet'), 17, '#4ade80', true));
    if (proxyIface) {
        p1.push(L(shortName(proxyIface.name) + ' inst ' +
            (proxyIface.instances.join(', ') || 'none') + ': ' +
            proxyIface.methods.map(function (m) { return m.name; }).join(', '),
            17, '#dce8f5'));
    }
    const changes = live.changes || [];
    if (live.watcher && live.watcher.records) {
        p1.push(L('Watcher: ' + live.watcher.records + ' session(s), last ' +
            live.watcher.lastLabel + ' ' + live.watcher.lastChanges +
            ' candidate(s). SEAT_WATCHER_SESSION in log. Tap Watcher.',
            17, '#4ade80'));
    } else {
        p1.push(L(changes.length ? 'Latest change: ' + changes[changes.length - 1]
            : 'Changes: none yet. Tap Watcher below to Record & Stop.',
            17, changes.length ? '#4ade80' : '#ffd60a'));
    }
    const padi = (probe.padiOwners || [])[0] || ifaceOf(/(^|\.)ControlPaDi$/);
    p1.push(L(padi ? 'PaDi owner: ' + shortName(padi.name) + ' watch ' +
        (live.padiAvail || 'starting') +
        (live.padiError ? ' error ' + live.padiError : '')
        : 'PaDi owner: none', 17, '#dce8f5'));
    p1.push(L('statusPaDi: ' + (live.statusPaDi || 'not read yet') +
        '  controlPaDi: ' + (live.controlPaDi || 'not read yet'), 17, '#dce8f5'));
    const folding = typeOf(/ControlPaDiFolding$/);
    if (folding)
        p1.push(L(shortName(folding.name) + ' ' + folding.detail, 17, '#4ade80'));
    p1.push(L('Test: CAR > Settings > Seat comfort > Fold down third row, ' +
        'then return. Full ONE_SHOT_SEAT_PROBE dump in app log.', 17, '#8e96a6'));
    /* page 2: live values at the TOP, static members below */
    const sta = ifaceOf(/SeatTargetAdjustment$/);
    const p2 = [
        L('targetAdjustmentSeat: ' + (live.targetField || 'none yet'), 17, '#ffffff', true),
        L('statusTargetAdjustmentSeat: ' + (live.targetStatus || 'none yet'), 17, '#ffffff', true)
    ];
    const pos = live.positions || {};
    const posKeys = Object.keys(pos).sort();
    p2.push(L('getCurrentPosition (0-5): ' + (posKeys.length
        ? posKeys.map(function (k) { return k + '=' + pos[k]; }).join(' | ')
        : (live.targetError || 'not read yet')), 17, '#4ade80'));
    p2.push(L('proxyStatus: ' + (live.proxyStatus || 'none yet'), 17, '#4ade80'));
    p2.push(L('Gate: ' + (d.gateReasons.join('; ') || 'allowed') +
        '  Raw gear: ' + (d.rawGear || 'none yet'), 17, '#ffd60a'));
    if (sta) {
        p2.push(L(sta.name + '  inst: ' + (sta.instances.join(', ') || 'none') +
            (sta.serviceId ? '  serviceId ' + sta.serviceId : '') +
            '  watch: ' + (live.targetAvail || 'starting'), 17, '#4ade80', true));
        const members = sta.methods.map(function (m) { return ['M', m]; })
            .concat(sta.fields.map(function (m) { return ['F', m]; }))
            .concat(sta.events.map(function (m) { return ['E', m]; }));
        members.forEach(function (m) {
            p2.push(L(m[0] + ' ' + m[1].name + (m[1].detail ? '  ' + m[1].detail : ''),
                17, '#dce8f5', false, 24));
        });
    } else {
        p2.push(L('SeatTargetAdjustment interface: not found in catalog', 17, '#ffd60a', true));
    }
    const consumer = typeOf(/ConsumerIdType$/);
    if (consumer) p2.push(L(shortName(consumer.name) + '  ' + consumer.detail, 17, '#4ade80'));
    ['TargetAdjustmentSeatTypeStruct', 'StatusTargetAdjustmentSeatStruct',
     'TargetAdjustmentCommandType'].forEach(function (n) {
        const t = typeOf(new RegExp(n + '$'));
        if (t) p2.push(L(shortName(t.name) + '  ' + t.detail, 17, '#dce8f5'));
    });
    return [
        { title: 'X7 Seats diag 1/2: SeatCommandProxy live', lines: wrapAll(p1) },
        { title: 'X7 Seats diag 2/2: SeatTargetAdjustment live', lines: wrapAll(p2) }
    ];
}

let mgu = null, record = null;
try { mgu = require('./kit/mgu'); record = require('./kit/record'); } catch (e) { /* local test */ }

if (mgu) {
    mgu.run({
        async start(ctx) {
            const log = ctx && ctx.log ? ctx.log : null;
            const safeLog = function (msg) {
                try { if (log && typeof log.info === 'function') log.info(msg); } catch (e) { /* never crash on logging */ }
            };
            const safeError = function (tag, e) {
                const detail = trunc(e && (e.stack || e.message) || e, 160);
                safeLog('CRASH_GUARD ' + tag + ': ' + detail);
                try { if (typeof state !== 'undefined' && state) state.lastError = tag + ': ' + trunc(e && e.message || e, 60); } catch (e2) {}
            };
            safeLog('x7 seats 1.12.1 starting');
            let FS = null;
            try { FS = require('./kit/fullscreen'); FS.setup(ctx, { hide: [] }); } catch (e) { safeLog('fullscreen kit missing ' + e); }

            const state = {
                seats: { '2L': 0, '2R': 0, '3L': 0, '3R': 0 }, // visual/preview config
                seatStates: core.createSeatStates(), // requested vs confirmed vs unknown
                shownKey: '0000', anim: null, queue: [], busy: false,
                pendingTarget: null, pendingLabel: null, animGen: 0,
                note: 'Preview only, physical state unknown',
                lastError: null,
                diag: false, diagPage: 0, probe: null, probeError: null, iface: {},
                speed: null, gear: null, speedAt: null, gearAt: null,
                rawSpeed: null, rawGear: null, connected: false,
                live: { changes: [], positions: {}, values: {}, watchAvail: 0, watchTotal: 0 },
                watcher: createWatcher(),
                recordSession: createRecordSession(),
                watcherMode: false,
                watcherSessions: 0
            };
            function normalizeSeats(src) {
                const out = {};
                SEATS.forEach(function (k) {
                    const v = src && src[k];
                    const valid = (v === 0 || v === 1 || v === 2) ? v : 0;
                    out[k] = (valid === 2 && (k === '3L' || k === '3R')) ? 0 : valid;
                });
                return out;
            }
            let animTimer = null;
            function safeHandler(id, fn) {
                return function () {
                    try {
                        if (typeof fn === 'function') return fn.apply(this, arguments);
                    } catch (e) {
                        safeError('handler:' + id, e);
                        try {
                            cancelAnimation();
                            state.note = 'Recovered (' + trunc(e && e.message || e, 36) + ')';
                            requestRender();
                        } catch (e2) {
                            safeError('recover:' + id, e2);
                        }
                    }
                };
            }
            function safeButton(cv, id, x, y, w, h, fn, opts) {
                try {
                    if (!FS || typeof FS.button !== 'function') return;
                    if (!isFinite(x) || !isFinite(y) || !isFinite(w) || !isFinite(h) || w <= 0 || h <= 0) return;
                    FS.button(cv, id, x, y, w, h, safeHandler(id, fn), opts);
                } catch (e) {
                    safeError('button:' + id, e);
                }
            }
            function safeTimeout(id, fn, ms) {
                try {
                    return setTimeout(safeHandler(id, fn), ms);
                } catch (e) {
                    safeError('timeout:' + id, e);
                    return null;
                }
            }

            /* ---- v11 layered 3D cabin scene + per-unit tracks ---- */
            let IMG = null, scene = null;
            let bgUploaded = false, lastPatchKey = null;
            try {
                IMG = require('./images');
                IMG.units = IMG.units || {};
                [2, 3, 4].forEach(function (n) {
                    const part = require('./images' + n);
                    if (part && part.units) {
                        Object.keys(part.units).forEach(function (u) {
                            IMG.units[u] = part.units[u];
                        });
                    }
                });
                scene = seatAnim.createScene(IMG);
                log.info('v11 scene loaded: ' + IMG.w + 'x' + IMG.h +
                    ' R3_OFF_X=' + scene.r3OffX +
                    ' union=' + JSON.stringify(scene.unionBox));
            } catch (e) { log.info('v11 images load failed ' + e); }
            /* Cabin tiles: native mgu-render/1 pictures are capped at
               1024 px per side (kit renderd.js). Static empty cabin
               uploads once as two 600x390 tiles (slots 8200, 8201);
               the animated seat-zone patch (642x340, slot 8220) draws
               seamlessly on top. */
            const TILE_W = 600;
            const BG_SLOT_BASE = 8200;
            const PATCH_SLOT = 8220;
            function ensureBgTiles() {
                if (!scene || !record) return [];
                const tiles = [];
                let allOk = true;
                for (let x = 0, i = 0; x < scene.w; x += TILE_W, i++) {
                    const tw = Math.min(TILE_W, scene.w - x);
                    const slot = BG_SLOT_BASE + i;
                    if (!bgUploaded) {
                        try {
                            record.setImage(slot, tw, scene.h, scene.renderBgTileRgba(x, tw));
                        } catch (e) {
                            allOk = false;
                            safeError('bgTile:' + slot, e);
                        }
                    }
                    tiles.push({ slot: slot, x: x, w: tw });
                }
                if (allOk) bgUploaded = true;
                return tiles;
            }
            function seatZonePatch(animState) {
                if (!scene || !record) return null;
                try {
                    let poses;
                    if (animState && SEATS.indexOf(animState.seat) >= 0) {
                        poses = scene.posesFromState(normalizeSeats(animState.baseSeats || state.seats));
                        poses[animState.seat] = scene.sampleTransitionPose(
                            animState.stFrom, animState.stTo,
                            seatAnim.clamp01(animState.rawProgress));
                    } else {
                        poses = scene.posesFromState(normalizeSeats(state.seats));
                    }
                    const box = scene.unionBox;
                    if (!Array.isArray(box) || box.length < 4) return null;
                    const pw = box[2] - box[0], ph = box[3] - box[1];
                    if (pw <= 0 || ph <= 0 || pw > seatAnim.MAX_TILE_DIM || ph > seatAnim.MAX_TILE_DIM) return null;
                    const cacheKey = SEATS.map(function (k) {
                        const p = poses && poses[k];
                        return p ? (k + ':' + (p.track === 'tilt' ? 't' : 'f') + p.step) : (k + ':f0');
                    }).join('|');
                    if (cacheKey !== lastPatchKey) {
                        const frame = scene.renderSeatZone(poses);
                        if (!frame || !frame.rgba ||
                            frame.w <= 0 || frame.h <= 0 ||
                            frame.w > seatAnim.MAX_TILE_DIM || frame.h > seatAnim.MAX_TILE_DIM) {
                            return null;
                        }
                        record.setImage(PATCH_SLOT, frame.w, frame.h, frame.rgba);
                        lastPatchKey = cacheKey;
                    }
                    return { slot: PATCH_SLOT, x0: box[0], y0: box[1], w: pw, h: ph };
                } catch (e) {
                    safeError('seatZonePatch', e);
                    lastPatchKey = null;
                    return null;
                }
            }

            /* ---- read-only probe ---- */
            try {
                const raw = fs.readFileSync('/etc/oap/someip/someip-interfaces.json', 'utf8');
                state.probe = probeScan(JSON.parse(raw));
                log.info('seats probe: ' + state.probe.total + ' interfaces, ' +
                    state.probe.datatypeCount + ' datatypes, ' +
                    state.probe.matches.length + ' seat interfaces, ' +
                    state.probe.usages.length + ' usages');
                oneShotLogLines(state.probe).forEach(function (ln) {
                    log.info(ln);
                });
            } catch (e) {
                state.probeError = String(e && e.message || e);
                log.info('seats probe failed ' + state.probeError);
            }
            /* Parked check signals, optional; absence never blocks preview.
               Polled every 2s: a parked car sends no change notifications,
               so without polling speed/Park go stale (Dec 17 photo) and
               the fail-closed gate can never pass even in Park. */
            try {
                const signals = require('./kit/signals');
                signals.watch('de.bmw.infotainment.vehicle.Vehicle2', '1', {
                    statusCarSpeed2: function (v) {
                        state.speed = extractSpeed(v, 0); state.speedAt = Date.now();
                        state.rawSpeed = rawOf(v); state.connected = true;
                    }
                }, log, { pollMs: 2000 }).catch(function () {});
                const onGear = function (v) {
                    const g = extractGear(v, 0);
                    if (g) { state.gear = g; state.gearAt = Date.now(); }
                    state.rawGear = rawOf(v); state.connected = true;
                };
                signals.watch('de.bmw.infrastructure.VehicleInformation', '1', {
                    statusGearboxDrive: onGear,
                    DataPowerTrain2: onGear
                }, log).catch(function () {});
                /* 1.6.0 read-only live test. ControlPaDi is declared
                   optional with getter/notify only (never setter);
                   the full interface name is discovered from the car
                   catalog probe, so diag shows the exact name even if
                   the declared candidate differs. SeatTargetAdjustment
                   getCurrentPosition is a read (public code, driver
                   seat id 0); setTargetPosition is never called. */
                const live = state.live;
                const stamp = function () {
                    const d = new Date();
                    const pad = function (n) { return (n < 10 ? '0' : '') + n; };
                    return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
                };
                const recordLive = function (key, v, label) {
                    try {
                        const field = label || key;
                        if (isExcludedWatchField(field) || isExcludedWatchField(key)) return;
                        const canon = canonicalValue(v);
                        const raw = trunc(canon, 220);
                        const nowMs = Date.now();
                        const stStr = stamp();
                        if (live[key] === canon) {
                            /* Feed same-value check to session stats so filtered count is accurate */
                            recordObserve(state.recordSession, field, canon, canon, stStr, nowMs);
                            return;
                        }
                        const first = live[key] === undefined;
                        const beforeCanon = first ? '(baseline)' : live[key];
                        live[key] = canon;
                        const prevVal = live.values[field];
                        live.values[field] = canon;
                        const recObs = recordObserve(state.recordSession, field,
                            prevVal === undefined ? '(not seen)' : prevVal, canon, stStr, nowMs);
                        if (recObs && recObs.event) {
                            safeLog('SEAT_WATCHER_CHANGE ' + JSON.stringify({
                                mode: 'record', at: recObs.event.at, field: recObs.event.field,
                                before: trunc(recObs.event.before, 120),
                                after: trunc(recObs.event.after, 120)
                            }));
                        }
                        const obs = watcherObserve(state.watcher, field,
                            prevVal === undefined ? '(not seen)' : prevVal, canon, stStr, nowMs);
                        if (obs && obs.event && !recObs) safeLog(watcherChangeLogLine(state.watcher, obs.event));
                        live.changes.push(stStr + ' ' + key + (first ? ' baseline ' : ' -> ') + raw);
                        if (live.changes.length > 12) live.changes.shift();
                        safeLog('LIVE_DELTA ' + stStr + ' ' + field +
                            ' ' + trunc(beforeCanon, 120) + ' -> ' + raw);
                        safeLog('seats live ' + key + ' ' + raw);
                        state.connected = true;
                        if (state.diag || state.watcherMode) requestRender();
                    } catch (e) {
                        safeError('recordLive:' + key, e);
                    }
                };
                /* 1.8.0: record EVERY SeatCommandProxyCtrl status change.
                   start/alive/stop is the dead-man's-switch pattern for
                   motorized seats; during a native 3rd-row fold the
                   status payload is the capture that can verify the
                   command mapping. Read-only: no start/alive/stop call
                   is ever sent from here. */
                signals.watch(
                    'com.harman.infotainment.systeminfrastructure.seatcommandproxy.seatcommandproxy.SeatCommandProxyCtrl',
                    'Inst1',
                    { seatProxySeatOperationStatus: function (v) {
                        state.iface.proxy = 'live';
                        recordLive('proxyStatus', v,
                            'SeatCommandProxyCtrl.seatProxySeatOperationStatus');
                    } },
                    log, { pollMs: WATCH_POLL_FAST_MS }
                ).then(function (sub) {
                    state.iface.proxy = sub && sub.available ? 'available' : 'declared, not available';
                    state.proxySub = sub || null;
                    log.info('seats iface proxy ' + state.iface.proxy);
                }).catch(function (e) {
                    state.iface.proxy = 'error ' + trunc(e && e.message || e, 40);
                });
                [['comfort','de.bmw.infotainment.misc.ComfortFunctionIuK','1','statusSeatMassageRL'],
                 ['comfort','de.bmw.infotainment.misc.ComfortFunctionIuK','1','statusSeatMassageRR'],
                 ['seatfn','de.bmw.infotainment.misc.SeatFunction','1','statusRequestMMIDisplay']
                ].forEach(function (w) {
                    const handlers = {}; handlers[w[3]] = function (v) {
                        state.iface[w[0]] = 'live'; state.connected = true;
                        recordLive('live:' + w[1] + '.' + w[3], v, w[1] + '.' + w[3]);
                    };
                    signals.watch(w[1], w[2], handlers, log, { pollMs: WATCH_POLL_FAST_MS }).then(function (sub) {
                        state.iface[w[0]] = sub && sub.available ? 'available' : 'declared, not available';
                        log.info('seats iface ' + w[0] + ' ' + state.iface[w[0]]);
                    }).catch(function (e) { state.iface[w[0]] = 'error ' + trunc(e && e.message || e, 40); });
                });
                const padiMatch = state.probe && ((state.probe.padiOwners || [])[0] ||
                    state.probe.matches.filter(function (m) {
                        return /(^|\.)ControlPaDi$/.test(m.name);
                    })[0]);
                const padiIface = padiMatch ? padiMatch.name : 'de.bmw.infrastructure.ControlPaDi';
                const padiInst = padiMatch && padiMatch.instances[0] ? padiMatch.instances[0] : '1';
                live.padiAvail = 'watching ' + padiIface + ' inst ' + padiInst;
                signals.watch(padiIface, padiInst, {
                    controlPaDi: function (v) { recordLive('controlPaDi', v, padiIface + '.controlPaDi'); },
                    statusPaDi: function (v) { recordLive('statusPaDi', v, padiIface + '.statusPaDi'); }
                }, log, { pollMs: WATCH_POLL_FAST_MS }).then(function (sub) {
                    live.padiAvail = sub && sub.available ? 'available' :
                        'declared, not available (inst ' + padiInst + ')';
                    if (sub && sub.error) live.padiError = trunc(sub.error, 120);
                    log.info('seats live padi ' + live.padiAvail + ' ' + (live.padiError || ''));
                    if (state.diag) requestRender();
                }).catch(function (e) {
                    live.padiError = trunc(e && e.message || e, 120);
                    if (state.diag) requestRender();
                });
                const staIface = 'de.bmw.body.seat.SeatTargetAdjustment';
                live.targetAvail = 'watching inst 1';
                let posProxy = null, posBusy = false;
                signals.watch(staIface, '1', {
                    targetAdjustmentSeat: function (v) { recordLive('targetField', v, staIface + '.targetAdjustmentSeat'); }
                }, log, { pollMs: WATCH_POLL_FAST_MS }).then(function (sub) {
                    live.targetAvail = (sub && sub.available ? 'available' : 'declared, not available') + ' inst 1';
                    if (sub && sub.error) live.targetError = trunc(sub.error, 120);
                    if (sub && sub.proxy) {
                        posProxy = sub.proxy; // reuse, no duplicate proxy
                        if (signals.on) {
                            signals.on(sub.proxy, 'statusTargetAdjustmentSeat', function (v) {
                                recordLive('targetStatus', v, staIface + '.statusTargetAdjustmentSeat');
                            }, log).catch(function () {});
                        }
                    }
                    log.info('seats live target ' + live.targetAvail);
                    if (state.diag) requestRender();
                }).catch(function (e) {
                    live.targetError = trunc(e && e.message || e, 120);
                });
                /* 1.10.0 live-diff watcher: every discovered
                   de.bmw.body.seat.* / Comfort* notify field, 1s poll.
                   Read-only. Undeclared interfaces have no generated
                   SOME/IP config, so those watches fail and are logged
                   as unavailable instead of silently skipped. */
                const liveWatchList = state.probe && state.probe.oneShot
                    ? state.probe.oneShot.liveWatch : [];
                const broadWatchCount = liveWatchList.filter(function (w) {
                    return w.priority === 'broad';
                }).length;
                live.watchTotal = state.probe && state.probe.oneShot
                    ? (state.probe.oneShot.liveWatchFields || 0) : 0;
                log.info('SEAT_WATCHER watching ' + live.watchTotal +
                    ' fields on ' + liveWatchList.length +
                    ' interface instances (broad=' + broadWatchCount +
                    ', fastPoll=' + WATCH_POLL_FAST_MS + 'ms, read-only)');
                liveWatchList.forEach(function (w) {
                    const handlers = {};
                    (w.fields || []).forEach(function (f) {
                        handlers[f] = function (v) {
                            recordLive('live:' + w.iface + '.' + f, v,
                                w.iface + '.' + f);
                        };
                    });
                    if (!Object.keys(handlers).length && !(w.broadcasts || []).length) return;
                    const pMs = watchPollMs(w, broadWatchCount);
                    signals.watch(w.iface, w.instance, handlers, log,
                        { pollMs: pMs }).then(function (sub) {
                        if (sub && sub.available)
                            live.watchAvail += (w.fields || []).length +
                                (w.broadcasts || []).length;
                        log.info('ONE_SHOT_SEAT_PROBE livewatch ' + w.iface +
                            ' inst=' + w.instance + ' available=' +
                            !!(sub && sub.available) +
                            (sub && sub.error ? ' error=' + trunc(sub.error, 160) : ''));
                        if (sub && sub.proxy && signals.on) {
                            (w.broadcasts || []).forEach(function (b) {
                                signals.on(sub.proxy, b, function (v) {
                                    recordLive('live:' + w.iface + '.' + b, v,
                                        w.iface + '.' + b);
                                }, log).catch(function () {});
                            });
                        }
                    }).catch(function (e) {
                        log.info('ONE_SHOT_SEAT_PROBE livewatch ' + w.iface +
                            ' inst=' + w.instance + ' error=' +
                            trunc(e && e.message || e, 160));
                    });
                });
                const readPositions = function () {
                    if ((!state.diag && !state.watcherMode) || posBusy || !signals.call) return;
                    posBusy = true;
                    /* ids 0-5: front, 2nd row, and 3rd row (commonly
                       4/5 on a 6/7-seat X7); 0-3 missed the 3rd row. */
                    const ids = [0, 1, 2, 3, 4, 5];
                    const step = function (i) {
                        if (i >= ids.length) { posBusy = false; if (state.diag) requestRender(); return; }
                        const call = signals.call(posProxy, 'getCurrentPosition',
                            { inSeatID: ids[i] }, 3000);
                        Promise.race([call, new Promise(function (res, rej) {
                            setTimeout(function () { rej(new Error('timeout')); }, 3500);
                        })]).then(function (r) {
                            const canon = canonicalValue(r);
                            const raw = trunc(canon, 140);
                            if (live.positions[ids[i]] !== canon) {
                                const prevPos = live.positions[ids[i]];
                                live.positions[ids[i]] = canon;
                                const posField = 'SeatTargetAdjustment.getCurrentPosition seat ' + ids[i];
                                live.values[posField] = canon;
                                const nowMs = Date.now();
                                const stStr = stamp();
                                const recObs = recordObserve(state.recordSession, posField,
                                    prevPos === undefined ? '(not seen)' : prevPos,
                                    canon, stStr, nowMs);
                                if (recObs && recObs.event) {
                                    safeLog('SEAT_WATCHER_CHANGE ' + JSON.stringify({
                                        mode: 'record', at: recObs.event.at, field: recObs.event.field,
                                        before: trunc(recObs.event.before, 120),
                                        after: trunc(recObs.event.after, 120)
                                    }));
                                }
                                const obs = watcherObserve(state.watcher, posField,
                                    prevPos === undefined ? '(not seen)' : prevPos,
                                    canon, stStr, nowMs);
                                if (obs && obs.event && !recObs) safeLog(watcherChangeLogLine(state.watcher, obs.event));
                                safeLog('seats live getCurrentPosition seat ' + ids[i] + ' ' + raw);
                                if (state.watcherMode) requestRender();
                            }
                            step(i + 1);
                        }).catch(function (e) {
                            live.positions[ids[i]] = 'err:' + trunc(e && e.message || e, 40);
                            step(i + 1);
                        });
                    };
                    if (posProxy) { step(0); return; }
                    if (!signals.proxy) { posBusy = false; return; }
                    signals.proxy(staIface, '1').then(function (px) {
                        posProxy = px;
                        live.targetAvail = px && px.isAvailable && px.isAvailable()
                            ? 'available' : live.targetAvail;
                        step(0);
                    }).catch(function (e) {
                        posBusy = false;
                        live.targetError = trunc(e && e.message || e, 120);
                        if (state.diag) requestRender();
                    });
                };
                let lastPosPoll = 0;
                setInterval(safeHandler('posPoll', function () {
                    const now = Date.now();
                    if (state.watcherMode && state.recordSession && state.recordSession.mode === 'recording' && !state.recordSession.settled) {
                        if (recordCheckSettle(state.recordSession, now)) {
                            safeLog('SEAT_WATCHER_SETTLED baselineFields=' + Object.keys(state.recordSession.baseline).length);
                            requestRender();
                        }
                    }
                    const gap = state.watcherMode ? POSITION_POLL_ACTIVE_MS : POSITION_POLL_DIAG_MS;
                    if (now - lastPosPoll < gap) return;
                    lastPosPoll = now;
                    readPositions();
                }), WATCH_POLL_FAST_MS);
                state.readPositions = readPositions;
            } catch (e) { log.info('signals kit missing ' + e); }
            /* Clearly moving only on a fresh speed signal; used to
               pause preview animation, never to permit movement. */
            function moving() {
                return state.speed != null && state.speedAt != null &&
                    Date.now() - state.speedAt <= core.SIGNAL_MAX_AGE_MS &&
                    state.speed > 3 && state.speed < 250;
            }
            /* Fail-closed gate for any future physical movement.
               supported stays false: no X7 fold/tilt command mapping
               is verified, so physical execution is disabled. */
            function safetyGate() {
                return core.evaluateSafety({
                    gear: state.gear, gearAt: state.gearAt,
                    speed: state.speed, speedAt: state.speedAt,
                    now: Date.now(), connected: state.connected,
                    supported: false, conflict: state.busy
                });
            }

            /* ---- render queue, coalesced ---- */
            let renderBusy = false, renderPending = false;
            function drawSafeFallback(errMsg) {
                const cv = ctx.canvas(LAYOUT.canvasW, LAYOUT.canvasH);
                const fullH = LAYOUT.canvasH + (cv.extra || 0);
                try {
                    cv.fillRect(0, 0, LAYOUT.canvasW, fullH, '#000000');
                    cv.roundRect(24, 90, LAYOUT.canvasW - 48, 200, 18, '#3a1414f2');
                    cv.text('X7 Seats recovered from a display error', 48, 150, 30, '#ffd60a', { font: 'bold', literal: true });
                    cv.text(trunc(errMsg || 'Unknown error', 90), 48, 198, 20, '#ffffff', { font: 'label', literal: true });
                    cv.text('Read-only preview. No movement commands sent.', 48, 240, 18, '#dce8f5', { font: 'label', literal: true });
                    cv.roundRect(24, fullH - 108, 320, 76, 18, '#0a64c8f2');
                    cv.text('Reset View', 184, fullH - 62, 24, '#ffffff', { font: 'bold', literal: true, align: 'center' });
                    safeButton(cv, 'safeReset', 24, fullH - 108, 320, 76, function () {
                        cancelAnimation();
                        state.diag = false;
                        state.watcherMode = false;
                        state.seats = { '2L': 0, '2R': 0, '3L': 0, '3R': 0 };
                        state.shownKey = '0000';
                        state.note = 'View reset after error';
                        requestRender();
                    }, { r: 18, slop: 4 });
                } catch (e) {
                    safeError('drawSafeFallback', e);
                }
                return cv;
            }
            function requestRender() {
                if (renderBusy) { renderPending = true; return; }
                renderBusy = true;
                try {
                    let frame;
                    try { frame = draw(); }
                    catch (e) {
                        safeError('draw', e);
                        frame = drawSafeFallback(e && e.message || e);
                    }
                    ctx.ui.image('MAIN_GFX', frame);
                } catch (e) {
                    safeError('ui.image', e);
                }
                renderBusy = false;
                if (renderPending) { renderPending = false; requestRender(); }
            }
            let settleTimer = null;
            function scheduleRender(ms) {
                if (settleTimer) return;
                settleTimer = safeTimeout('scheduleRender', function () { settleTimer = null; requestRender(); }, ms);
            }
            function forceRender() { requestRender(); scheduleRender(450); }

            /* ---- animation: v11 fold (1400ms) / tilt (1200ms).
               Preview only: updates requested state, never confirmed.
               Rapid taps coalesce to the latest target; a generation
               token stops stale ticks from overwriting newer state. */
            function animateTo(target, label) {
                try {
                    const safeTarget = normalizeSeats(target);
                    const v = core.validateConfig(safeTarget);
                    if (!v.ok) { state.note = 'Invalid: ' + v.errors[0]; requestRender(); return; }
                    if (moving()) {
                        state.note = 'Park to preview seats';
                        requestRender();
                        return;
                    }
                    core.applyPreviewRequest(state.seatStates, safeTarget);
                    const safeLabel = label || 'Seats';
                    if (state.busy) {
                        state.pendingTarget = safeTarget;
                        state.pendingLabel = safeLabel;
                        state.note = safeLabel + ' queued';
                        requestRender();
                        return;
                    }
                    state.seats = normalizeSeats(state.seats);
                    const plan = core.planSteps(state.seats, safeTarget);
                    if (!plan.steps.length) { state.note = safeLabel + ' already shown (preview)'; requestRender(); return; }
                    state.busy = true;
                    state.queue = plan.steps.map(function (st) { return { seat: st.seat, to: st.to }; });
                    state.queueLabel = safeLabel;
                    nextStep();
                } catch (e) {
                    safeError('animateTo', e);
                    cancelAnimation();
                    state.note = 'Recovered from animation error';
                    requestRender();
                }
            }
            function cancelAnimation() {
                state.animGen++;
                if (animTimer) {
                    try { clearTimeout(animTimer); } catch (e) {}
                    animTimer = null;
                }
                state.anim = null;
                lastPatchKey = null;
                state.queue = [];
                state.pendingTarget = null;
                state.pendingLabel = null;
                state.busy = false;
                SEATS.forEach(function (k, i) {
                    const d = state.shownKey && Number(state.shownKey[i]);
                    const valid = (d === 0 || d === 1 || d === 2) ? d : 0;
                    state.seats[k] = (valid === 2 && (k === '3L' || k === '3R')) ? 0 : valid;
                });
                state.shownKey = keyOf(state.seats);
            }
            function nextStep() {
                try {
                    const step = state.queue.shift();
                    if (!step) {
                        state.busy = false;
                        state.note = (state.queueLabel || 'Seats') + ' shown. Preview, not confirmed';
                        if (state.pendingTarget) {
                            const t = state.pendingTarget, l = state.pendingLabel;
                            state.pendingTarget = null; state.pendingLabel = null;
                            animateTo(t, l);
                            return;
                        }
                        requestRender();
                        return;
                    }
                    if (SEATS.indexOf(step.seat) < 0) {
                        const skipGen = state.animGen;
                        animTimer = safeTimeout('nextStepSkip', function () {
                            animTimer = null;
                            if (skipGen === state.animGen) nextStep();
                        }, 0);
                        return;
                    }
                    const fromKey = state.shownKey;
                    state.seats = normalizeSeats(state.seats);
                    const baseSeats = Object.assign({}, state.seats);
                    const rawFrom = state.seats[step.seat];
                    const stFrom = (rawFrom === 0 || rawFrom === 1 || rawFrom === 2) ? rawFrom : 0;
                    const rawTo = step.to;
                    const stTo = (rawTo === 0 || rawTo === 1 || rawTo === 2)
                        ? ((rawTo === 2 && (step.seat === '3L' || step.seat === '3R')) ? 0 : rawTo)
                        : 0;
                    state.seats[step.seat] = stTo;
                    const toKey = keyOf(state.seats);
                    const dur = seatAnim.durationForTransition(stFrom, stTo);
                    if (dur <= 0) {
                        state.shownKey = toKey;
                        state.anim = null;
                        lastPatchKey = null;
                        const noopGen = state.animGen;
                        animTimer = safeTimeout('nextStepNoop', function () {
                            animTimer = null;
                            if (noopGen === state.animGen) nextStep();
                        }, 0);
                        return;
                    }
                    state.note = (['Raising ', 'Folding ', 'Tilting '][stTo] || 'Moving ') + step.seat + ' (preview)...';
                    const gen = ++state.animGen;
                    state.anim = {
                        seat: step.seat, stFrom: stFrom, stTo: stTo,
                        baseSeats: baseSeats,
                        fromKey: fromKey, toKey: toKey,
                        duration: dur,
                        start: Date.now(), rawProgress: 0, progress: 0
                    };
                    const tick = function () {
                        if (gen !== state.animGen || !state.anim) return; // superseded
                        try {
                            const timing = seatAnim.sampleTiming(Date.now() - state.anim.start, state.anim.duration);
                            state.anim.rawProgress = timing.raw;
                            state.anim.progress = timing.eased;
                            if (!timing.done) {
                                requestRender();
                                animTimer = safeTimeout('animTick', tick, seatAnim.ANIM_FRAME_MS);
                            } else {
                                state.shownKey = toKey;
                                state.anim = null;
                                const hasMore = state.queue.length > 0 || !!state.pendingTarget;
                                if (!hasMore) {
                                    requestRender();
                                }
                                animTimer = safeTimeout('nextStepDone', function () {
                                    animTimer = null;
                                    if (gen !== state.animGen) return;
                                    nextStep();
                                }, 0);
                            }
                        } catch (e) {
                            safeError('animTick', e);
                            cancelAnimation();
                            state.note = 'Recovered from animation error';
                            requestRender();
                        }
                    };
                    tick();
                } catch (e) {
                    safeError('nextStep', e);
                    cancelAnimation();
                    state.note = 'Recovered from animation error';
                    requestRender();
                }
            }

            /* ---- 1.12.1 ONE-tap Record / Stop seat watcher ---- */
            const stampNow = function () {
                const d = new Date();
                const pad = function (n) { return (n < 10 ? '0' : '') + n; };
                return pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds());
            };
            const watcherLogFile = (typeof __dirname === 'string' && __dirname)
                ? (__dirname + '/watcher-sessions.jsonl') : null;
            let watcherSettleTimer = null;
            function clearWatcherSettleTimer() {
                if (watcherSettleTimer) {
                    try { clearTimeout(watcherSettleTimer); } catch (e) {}
                    watcherSettleTimer = null;
                }
            }
            function startRecording() {
                clearWatcherSettleTimer();
                const nowMs = Date.now();
                recordStart(state.recordSession, state.live.values, stampNow(), nowMs,
                    { settleMs: BASELINE_SETTLE_MS });
                safeLog('SEAT_WATCHER_RECORD_START at=' + state.recordSession.startedAt +
                    ' settleMs=' + BASELINE_SETTLE_MS +
                    ' baselineFields=' + Object.keys(state.recordSession.baseline).length);
                watcherSettleTimer = safeTimeout('watcherSettle', function () {
                    watcherSettleTimer = null;
                    if (state.recordSession && state.recordSession.mode === 'recording') {
                        recordCheckSettle(state.recordSession, Date.now());
                        safeLog('SEAT_WATCHER_SETTLED baselineFields=' +
                            Object.keys(state.recordSession.baseline).length);
                        requestRender();
                    }
                }, BASELINE_SETTLE_MS + 20);
                if (state.readPositions) safeTimeout('watcherPosStart', state.readPositions, 300);
                requestRender();
            }
            function stopRecording() {
                clearWatcherSettleTimer();
                const summary = recordStop(state.recordSession, stampNow(), Date.now());
                if (summary) {
                    state.watcherSessions++;
                    safeLog(recordSessionLogLine(summary));
                    const saved = saveRecordSessionLog(summary, fs, watcherLogFile);
                    if (saved.saved) {
                        state.recordSession.logPath = saved.path;
                        safeLog('SEAT_WATCHER_LOG_SAVED ' + saved.path);
                    }
                    state.live.watcher = {
                        records: state.watcherSessions,
                        lastLabel: 'Record/Stop',
                        lastChanges: summary.candidates.length
                    };
                }
                requestRender();
            }
            function cancelRecording() {
                clearWatcherSettleTimer();
                state.recordSession = createRecordSession();
                safeLog('SEAT_WATCHER_RECORD_CANCEL');
                requestRender();
            }
            function openWatcher() {
                state.watcherMode = true;
                if (state.readPositions) safeTimeout('watcherPosOpen', state.readPositions, 300);
                requestRender();
            }
            function drawWatcher(cv, L, txt, rr) {
                const info = { fields: state.live.watchTotal,
                    ifaces: state.probe && state.probe.oneShot
                        ? state.probe.oneShot.liveWatch.length : 0,
                    available: state.live.watchAvail,
                    pollMs: WATCH_POLL_FAST_MS };
                const view = recordView(state.recordSession, info, Date.now());
                const dx = L.panelX, dy = L.panelY, dw = L.panelW, dh = L.panelH;
                const px = L.diagPadX;
                rr(dx, dy, dw, dh, 0, '#0a101cf5');
                txt(view.title, dx + px, dy + 42, 25, '#ffffff', true);
                txt('READ-ONLY', dx + dw - px, dy + 42, 20, '#ffd60a', true, 'right');
                const navH = 68, navY = dy + dh - navH - 16;
                const found = view.status === 'found';
                const bannerY = dy + 60, bannerH = 82;
                rr(dx + px, bannerY, dw - px * 2, bannerH, 18,
                    found ? '#14532df2' : '#3a2f0af2');
                txt(view.statusTitle || '', dx + px + 24, bannerY + 42, 38,
                    found ? '#4ade80' : '#ffd60a', true);
                wrapLine(view.statusDetail || '', 17, dw - px * 2 - 48).slice(0, 1).forEach(function (ln) {
                    txt(ln, dx + px + 24, bannerY + 69, 17, '#ffffff');
                });
                let y = bannerY + bannerH + 46;
                wrapLine(view.prompt, 34, dw - px * 2).forEach(function (ln) {
                    txt(ln, dx + px, y, 34, '#ffffff', true); y += 40;
                });
                wrapLine(view.detail, 19, dw - px * 2).forEach(function (ln) {
                    txt(ln, dx + px, y, 19, '#dce8f5'); y += 24;
                });
                if (view.mode === 'idle' || view.mode === 'recording') {
                    wrapLine(view.watchLine, 16, dw - px * 2).forEach(function (ln) {
                        txt(ln, dx + px, y, 16, '#8e96a6'); y += 21;
                    });
                }
                y += 4;
                if (view.changedHeader) {
                    txt(view.changedHeader, dx + px, y, 21, '#4ade80', true);
                    y += 26;
                }
                view.lines.forEach(function (ln) {
                    if (y > navY - 12) return;
                    wrapLine(ln, 17, dw - px * 2).slice(0, 2).forEach(function (part) {
                        if (y > navY - 12) return;
                        txt(part, dx + px, y, 17,
                            view.mode === 'results' ? '#dce8f5' : '#4ade80');
                        y += 20;
                    });
                });
                const actions = {
                    'Record': function () { startRecording(); },
                    'Record again': function () { startRecording(); },
                    'Stop': function () { stopRecording(); },
                    'Cancel': function () { cancelRecording(); },
                    'Back to diag': function () {
                        clearWatcherSettleTimer();
                        state.watcherMode = false; state.diag = true; requestRender();
                    },
                    'Close': function () {
                        clearWatcherSettleTimer();
                        state.watcherMode = false; state.diag = false; requestRender();
                    }
                };
                const gap = 16;
                const nw = Math.floor((dw - px * 2 - gap * (view.buttons.length - 1)) /
                    Math.max(1, view.buttons.length));
                let nx = dx + px;
                view.buttons.forEach(function (label, i) {
                    const primary = i === 0;
                    const bg = primary ? (label === 'Stop' ? '#b91c1cf2' : '#0a64c8f2') : '#ffffff1f';
                    rr(nx, navY, nw, navH, 18, bg);
                    txt(label, nx + nw / 2, navY + 42, 24, '#ffffff', true, 'center');
                    const fn = actions[label];
                    if (fn) safeButton(cv, 'watch' + i, nx, navY, nw, navH, fn, { r: 18, slop: 4 });
                    nx += nw + gap;
                });
                return cv;
            }

            /* Diagnostics: full panel, paged, one photo per page. The
               seat bar and pills are NOT drawn while it is open, so
               nothing overlaps (Dec 17 photo overlapped both). */
            function drawDiag(cv, L, txt, rr) {
                const age = function (at) {
                    return at == null ? 'never' :
                        Math.max(0, Math.round((Date.now() - at) / 1000)) + 's';
                };
                const pages = diagPages({
                    speed: state.speed, gear: state.gear,
                    speedAge: age(state.speedAt), gearAge: age(state.gearAt),
                    rawSpeed: state.rawSpeed, rawGear: state.rawGear,
                    connected: state.connected, gateReasons: safetyGate().reasons,
                    seatStates: state.seatStates, iface: state.iface,
                    probe: state.probe, probeError: state.probeError, live: state.live,
                    imageInfo: scene ? ('v11 ' + scene.w + 'x' + scene.h +
                        ' bg 2x600x' + scene.h + ' + seat zone ' +
                        (scene.unionBox[2] - scene.unionBox[0]) + 'x' +
                        (scene.unionBox[3] - scene.unionBox[1]) +
                        ' R3_OFF_X=' + scene.r3OffX + ', shown ' + state.shownKey)
                        : 'images failed to load'
                });
                if (state.diagPage >= pages.length) state.diagPage = pages.length - 1;
                if (state.diagPage < 0) state.diagPage = 0;
                const page = pages[state.diagPage];
                const dx = L.panelX, dy = L.panelY, dw = L.panelW, dh = L.panelH;
                const px = L.diagPadX;
                rr(dx, dy, dw, dh, 0, '#0a101cf5');
                txt(page.title, dx + px, dy + 42, 25, '#ffffff', true);
                txt('Page ' + (state.diagPage + 1) + ' of ' + pages.length,
                    dx + dw - px, dy + 42, 20, '#8e96a6', false, 'right');
                const top = dy + 82, navH = 64, navY = dy + dh - navH - 16;
                const availH = navY - top - 12;
                if (page.columns) {
                    const rowH = Math.min(34, availH / Math.max(1, page.rows));
                    page.lines.forEach(function (ln) {
                        txt(ln.t, dx + px + ln.x * (dw - px * 2) / DIAG.w,
                            top + ln.row * rowH + 22, ln.size, ln.color, ln.bold);
                    });
                } else {
                    const rowH = Math.min(DIAG.lineH,
                        availH / Math.max(1, page.lines.length));
                    page.lines.forEach(function (ln, i) {
                        txt(ln.t, dx + px + ln.x, top + i * rowH + 21,
                            ln.size, ln.color, ln.bold);
                    });
                }
                const nav = [
                    { id: 'diagprev', label: '< Prev', on: state.diagPage > 0,
                      run: function () { state.diagPage--; requestRender(); } },
                    { id: 'diagnext', label: 'Next >', on: state.diagPage < pages.length - 1,
                      run: function () { state.diagPage++; requestRender(); } },
                    { id: 'diagwatcher', label: 'Watcher', on: true,
                      run: function () { openWatcher(); } },
                    { id: 'diagclose', label: 'Close', on: true,
                      run: function () { state.diag = false; requestRender(); } }
                ];
                const nw = 232, gap = 14;
                let nx = dx + dw - px - (nw * 4 + gap * 3);
                txt('Read-only. No commands sent.' +
                    (L.touchX != null ? '  touchX=' + L.touchX : ''),
                    dx + px, navY + 40, 17, '#8e96a6', false);
                nav.forEach(function (b) {
                    rr(nx, navY, nw, navH, 18, b.on ? '#0a64c8f2' : '#ffffff14');
                    txt(b.label, nx + nw / 2, navY + 41, 22,
                        b.on ? '#ffffff' : '#5b6675', true, 'center');
                    if (b.on) safeButton(cv, b.id, nx, navY, nw, navH, b.run,
                        { r: 18, slop: 4 });
                    nx += nw + gap;
                });
                return cv;
            }

            function draw() {
                const cv = ctx.canvas(LAYOUT.canvasW, LAYOUT.canvasH);
                const fullH = LAYOUT.canvasH + (cv.extra || 0);
                let A = { x: 0, y: LAYOUT.fallbackTop, right: LAYOUT.canvasW, bottom: fullH, touchX: 0 };
                try {
                    if (FS && typeof FS.area === 'function') {
                        const got = FS.area(cv, 0);
                        if (got && typeof got === 'object') A = got;
                    }
                } catch (e) { safeError('FS.area', e); }
                const L = computeLayout(A, fullH);
                const txt = function (s, x, y, size, color, bold, align) {
                    cv.text(clean(s), x, y, size, color, { font: bold ? 'bold' : 'label', literal: true, align: align || 'left' });
                };
                const rr = function (x, y, w, h, r, c) { cv.roundRect(x, y, w, h, r, c); };

                /* Pure black background matching preview-fluid-v11 cabin composite */
                cv.fillRect(0, 0, L.w, fullH, '#000000');
                if (state.watcherMode) return drawWatcher(cv, L, txt, rr);
                if (state.diag) return drawDiag(cv, L, txt, rr);
                if (cv.image && scene) {
                    try {
                        ensureBgTiles().forEach(function (t) {
                            cv.image(t.slot, t.x / scene.w * L.w, 0, t.w / scene.w * L.w, fullH);
                        });
                        const patch = seatZonePatch(state.anim);
                        if (patch) {
                            cv.image(patch.slot,
                                patch.x0 / scene.w * L.w, patch.y0 / scene.h * fullH,
                                patch.w / scene.w * L.w, patch.h / scene.h * fullH);
                        }
                    } catch (e) {
                        safeError('drawScene', e);
                    }
                }
                /* subtle bottom scrim under controls — opaque enough to keep
                   the baked-in "1ST ROW - FRONT" label from bleeding through
                   the translucent Max Cargo / 2L Fold buttons */
                rr(0, fullH - 166, L.w, 166, 0, '#00000059');
                rr(0, fullH - 108, L.w, 108, 0, '#000000dc');

                /* status pill, tap for diagnostics */
                const gate = safetyGate();
                const connTxt = state.connected ? 'Vehicle signals live' : 'Vehicle signals unavailable';
                const status = state.note + '  |  ' + connTxt + '  |  Movement disabled: ' +
                    (gate.reasons[0] || 'unverified');
                const statusShown = trunc(status, 96);
                const sw = Math.min(L.w - 16, 30 + statusShown.length * 8.2);
                const sx = L.right - sw - 8;
                rr(sx, L.y, sw, 38, 19, '#0a111cc4');
                txt(statusShown, sx + sw / 2, L.y + 25, 16, '#dce8f5', false, 'center');
                safeButton(cv, 'diag', sx, L.y, sw, 38, function () {
                    state.diag = true; state.diagPage = 0; requestRender();
                    if (state.readPositions) safeTimeout('diagPos', state.readPositions, 300);
                }, { r: 19, slop: 4 });

                /* seat state pills above the bar */
                const barH = L.barH, barY = L.barY;
                const pillX = { '2L': 0.455, '2R': 0.560, '3L': 0.695, '3R': 0.815 };
                state.seats = normalizeSeats(state.seats);
                SEATS.forEach(function (k) {
                    const stVal = state.seats[k];
                    const label = k + ' ' + (STATE_NAMES[stVal] || 'UPRIGHT');
                    const w = 44 + label.length * 8.6;
                    const x = Math.round(pillX[k] * L.w - w / 2), y = barY - 44;
                    const c = stVal === 1 ? '#0a2a4ee0' : stVal === 2 ? '#4a3006e0' : '#0a111cd8';
                    rr(x, y, w, 34, 17, c);
                    cv.circle(x + 17, y + 17, 5, stVal === 2 ? '#f5b041' : '#3ea6ff');
                    txt(label, x + w / 2 + 9, y + 23, 16, '#eaf2fb', true, 'center');
                });

                /* flush-left full-width glass button bar across the bottom */
                const barX = L.barX, barW = L.barW;
                rr(barX, barY, barW, barH, 20, '#080d16ec');
                rr(barX + 2, barY + 2, barW - 4, 40, 18, '#ffffff14');
                const pad = L.barPad, gap = L.barGap;
                const bw = L.buttonW;
                const buttons = [
                    { id: 'maxp', title: 'Max Passengers', sub: 'All upright', icon: 'P',
                      active: keyOf(state.seats) === '0000',
                      run: function () { animateTo({ '2L': 0, '2R': 0, '3L': 0, '3R': 0 }, 'Max Passengers'); } },
                    { id: 'maxc', title: 'Max Cargo', sub: 'All folded', icon: 'C',
                      active: keyOf(state.seats) === '1111',
                      run: function () { animateTo({ '2L': 1, '2R': 1, '3L': 1, '3R': 1 }, 'Max Cargo'); } }
                ];
                ['2L', '2R'].forEach(function (k) {
                    buttons.push({ id: k + 'fold', title: k + ' Fold', icon: 'F',
                        sub: state.seats[k] === 1 ? 'Folded' : state.seats[k] === 2 ? 'Easy entry' : 'Upright',
                        active: state.seats[k] === 1,
                        run: (function (kk) { return function () {
                            const t = normalizeSeats(state.seats);
                            t[kk] = t[kk] === 1 ? 0 : 1;
                            animateTo(t, kk + ' fold');
                        }; })(k) });
                });
                ['2L', '2R'].forEach(function (k) {
                    buttons.push({ id: k + 'tilt', title: k + ' Tilt', icon: 'T',
                        sub: state.seats[k] === 2 ? 'Tilted' : 'Easy entry',
                        active: state.seats[k] === 2, tilt: true,
                        run: (function (kk) { return function () {
                            const t = normalizeSeats(state.seats);
                            t[kk] = t[kk] === 2 ? 0 : 2;
                            animateTo(t, kk + ' tilt');
                        }; })(k) });
                });
                ['3L', '3R'].forEach(function (k) {
                    buttons.push({ id: k + 'fold', title: k + ' Fold', icon: 'F',
                        sub: state.seats[k] === 1 ? 'Folded' : 'Upright',
                        active: state.seats[k] === 1,
                        run: (function (kk) { return function () {
                            const t = normalizeSeats(state.seats);
                            t[kk] = t[kk] === 1 ? 0 : 1;
                            animateTo(t, kk + ' fold');
                        }; })(k) });
                });
                /* order: MaxP MaxC 2Lfold 2Rfold 2Ltilt 2Rtilt 3L 3R (as built) */
                buttons.forEach(function (b, i) {
                    const x = barX + pad + i * (bw + gap), y = barY + pad, h = barH - pad * 2;
                    if (b.active) {
                        rr(x, y, bw, h, 17, b.tilt ? '#a86a10f2' : '#0a64c8f2');
                        rr(x + 2, y + 2, bw - 4, 30, 15, '#ffffff2e');
                        cv.circle(x + bw - 14, y + 14, 5, b.tilt ? '#ffd166' : '#4ade80');
                    } else {
                        rr(x, y, bw, h, 17, '#ffffff17');
                        rr(x + 2, y + 2, bw - 4, 30, 15, '#ffffff10');
                    }
                    /* icon chip */
                    rr(x + 10, y + h / 2 - 17, 34, 34, 10, b.active ? '#ffffff30' : '#ffffff14');
                    txt(b.icon, x + 27, y + h / 2 + 7, 19, b.active ? '#ffffff' : '#a9c8e8', true, 'center');
                    txt(b.title, x + 54, y + 32, b.title.length > 10 ? 15 : 16, '#ffffff', true);
                    txt(b.sub, x + 54, y + 55, 14, b.active ? '#dbeeff' : '#b9c9dc', false);
                    safeButton(cv, b.id, x, y, bw, h, b.run, { r: 17, slop: 2 });
                });

                return cv;
            }

            ensureBgTiles(); // upload v11 empty cabin tiles before first frame
            requestRender();
            scheduleRender(700);
            if (typeof ctx.onLayout === 'function') ctx.onLayout(safeHandler('onLayout', forceRender));
            if (ctx.ui && typeof ctx.ui.onVisible === 'function')
                ctx.ui.onVisible(safeHandler('onVisible', function (name, on) {
                    if (name !== 'MAIN') return;
                    if (on) forceRender(); else cancelAnimation();
                }));
            if (ctx.ui && typeof ctx.ui.onFocus === 'function')
                ctx.ui.onFocus(safeHandler('onFocus', function (name, on) { if (name === 'MAIN' && on) forceRender(); }));
        }
    });
}
if (typeof module !== 'undefined') {
    module.exports = {
        keyOf, stepsTo, extractSpeed, extractGear, probeScan, oneShotLogLines,
        describeRef, diagPages, wrapLine, DIAG, REGIONS, LAYOUT, computeLayout, core,
        SEAT_SENSOR_RE, BROAD_WATCH_IFACE_RE, BROAD_WATCH_MEMBER_RE, WATCH_NOISE_RE,
        EXCLUDED_WATCH_FIELD_RE, BASELINE_SETTLE_MS,
        WATCH_POLL_FAST_MS, WATCH_POLL_BROAD_MS, POSITION_POLL_ACTIVE_MS, POSITION_POLL_DIAG_MS,
        MAX_STEP_EVENTS, watchPollMs, isTiltStepId,
        isExcludedWatchField, isBaselineMarker, canonicalValue, isSameValue,
        WATCH_ACTIONS, createWatcher, watcherBegin, watcherObserve, watcherEnd,
        watcherChangeLogLine, watcherLogLine, watcherView,
        createRecordSession, recordStart, recordCheckSettle, recordObserve,
        rankSeatCandidate, formatCandidateTransition, recordStop,
        recordSessionLogLine, saveRecordSessionLog, recordView
    };
}
