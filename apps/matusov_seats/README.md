# X7 Seats

X7 rear seats side cutaway for iDrive 7, exact 1600x520. Alex design
Dec 16 2026: audited state images (36 combos, 2nd row fold/tilt easy
entry, 3rd row fold), 8 glass buttons across the bottom, seat region
crossfade animation.

## Status: preview plus read-only probe, movement disabled

Version 1.11.0 (Dec 19 2026, LOCAL PREVIEW, not pushed): guided seat
watcher. The watch list now covers ALL seat-related sensors in the
catalog (any interface/member/datatype matching seat/Sitz/Lehne/
Klapp/Fond/Reihe/Ladeboden/PaDi/SeatCommandProxy/comfort, every
instance, getter/notify fields plus broadcasts, 1s poll; undeclared
interfaces log unavailable and the screen shows available counts).
Diag nav gains a Watcher button: plain-language wizard, tilt first
(2nd-row tilt left, tilt right, cargo 3rd-row fold left, fold right,
unfold, front passenger switch). A big amber Waiting banner turns
green FOUND IT the moment a seat signal changes, so it is obvious
at a glance; the done screen says FOUND IT in X of Y steps or
Nothing found. Each step baselines every watched value, shows
changed fields live, and Next/Skip records an action record (label,
started/ended timestamps,
before->after per field with repeat counts) logged as
`SEAT_WATCHER_ACTION` JSON, with a summary screen after the last
step. getCurrentPosition ids 0-5 feed the watcher too. Read-only,
movement disabled, no command sent.

Version 1.10.0 (Dec 19 2026): one-shot SOME/IP probe. All pre-sort
caps removed. Every writable method/setter under de.bmw.body.* and
seat/comfort/cargo/interior/cabin/rear/fond/sitz/bdc interfaces is
dumped to the app log prefixed ONE_SHOT_SEAT_PROBE (serviceId,
instances, IDs, resolved enum/struct params), regardless of member
name. Diag page 1 leads with totals, top 5 writable candidates and
verdict (NO_WRITABLE_SEAT_FOLD_EXPOSED if none outside
SeatCommandProxyCtrl/SeatTargetAdjustment). Live-diff watcher polls
1s on SeatCommandProxyCtrl status plus discovered
de.bmw.body.seat.*/Comfort* notify fields, logging LIVE_DELTA lines.
Read-only, movement disabled, no command sent.

Version 1.9.0 (Dec 19 2026): broader read-only catalog probe.
1.8.0 car photos: SeatCommandProxy live, proxyStatus empty,
SeatTargetAdjustment declared not available. The native Seat
comfort fold request may hide behind a German-named or generic
interface, so the probe now scans every interface member and
datatype ref for German seat terms (Sitz, Lehne, Umklapp, Fond,
Reihe, Ladeboden, Sitzkomfort, Rueckbank, Kopfstuetze),
MaxSpace/MaxComfort, and lists all de.bmw.body.* interfaces.
Candidates (setter/method first) go to the app log as
'seats probe candidate'; counts plus top candidates show on diag
page 1. Still read-only, movement disabled, no command sent.

Version 1.6.0 (Dec 17 2026 diag photos): ControlPaDi has
`controlPaDi` [set get] -> ControlPaDiWrapper and `statusPaDi`
[notify] -> StatusPaDiWrapper. The wrapper also references
ControlPaDiEntertainmentMode and ControlPaDiIconicExperienceMode, so
PaDi may be a folding passenger/theatre display, not a seat; no seat
selection was visible and the ControlPaDiFolding enum was truncated
(BUTTONPRESSED=4, FOLD=1, FUNKTIONSSCHNI...). SeatTargetAdjustment
inst 1, serviceId 20499: cancelTargetPosition id 4,
setTargetPosition id 2 (UInt16 + ConsumerIdType),
targetAdjustmentSeat [get notify], statusTargetAdjustmentSeat event
32770, plus one more member. Public code shows that member is
getCurrentPosition (read-only, driver seat id 0) and that
setTargetPosition takes an unexplained hashValue, so it is not
called. Gear P and speed 0 were live. 1.6.0 declares ControlPaDi
optional with getter/notify only (never the setter; full interface
name discovered from the car catalog and shown in diag) and
SeatTargetAdjustment getCurrentPosition, watches
controlPaDi/statusPaDi/targetAdjustmentSeat at 1s, records every
distinct value with a timestamp, and polls getCurrentPosition for
seat ids 0-3 while diagnostics is open. Test: park, open diag, note
baseline, fold the 3rd row with native CAR > Settings > Seat
comfort, return and compare changes. Diagnostics stays 2 pages;
long enums/structs wrap in full instead of truncating. Movement
remains disabled, fail-closed, no command sent.

Version 1.5.0 (Dec 17 2026 voice, diagnostics had too many pages):
diagnostics hard-capped at 2 pages. Page 1 is key usages only: who
references ControlPaDiFolding / SeatTargetAdjustment, setters and
methods first. Page 2 is SeatTargetAdjustment members,
ControlPaDiFolding enum values, and Park/gear. The full member and
enum dump goes to the app log instead of the screen. Movement
remains disabled, fail-closed.

Version 1.3.0 (Dec 17 2026 in-car photos): cabin image was blank dark
because the native mgu-render/1 renderer only sends pixel pictures up
to 1024 px per side and the cabin was one 1200x390 slot; it now ships
as two 600x390 tiles. Diagnostics is paged (Prev/Next/Close, seat bar
and pills hidden while open): summary, all seat enums in two numbered
columns, then seat interface pages with instances and members. The
probe scans interface names and members for seat/fold/third row/rear/
backrest/easy entry/cargo/bench/recline. Dec 17 evidence: 29 seat
enums, none FOLD/THIRD; SeatCommandProxy and ComfortFunctionIuK live,
SeatFunction declared not available; speed 0, gear unknown, Park
missing, speed stale. Park/speed now poll every 2s so a parked car
does not go stale; raw signal values and catalog definitions show in
diagnostics. Movement remains disabled, fail-closed, no invented
enums or payloads.

Version 1.4.0 (Dec 17 2026 diagnostics photos, 9 pages): the car
catalog contains datatype `InfrastructureTypes.ControlPaDiFolding`
and interface `de.bmw.body.seat.SeatTargetAdjustment`, plus live
SeatCommandProxy/ComfortFunctionIuK; SeatFunction declared not
available; speed 0 fresh, gear never arrived. The 1.3 probe misread
the master catalog shape (8100 entries counting datatypes, every
member count 0, instances not listed, mirror/folder enum noise,
overlapping enum columns). 1.4.0 parses `interfaces`,
`instanceIDs`, and `datatypes` separately: targeted
PaDi/SeatTargetAdjustment/SeatCommandProxy interfaces with
instances, methods/fields/events and resolved enum values/struct
members, which members reference those types, seat/PaDi enums with
values, and Park/gear field candidates with getter/notifier.
Gear now parses `statusActualStageDrive` (1=P 2=R 3=N 4=D) and
`DataPowerTrain2.statusGearSelectionDrive`, the verified
AlexCluster+ mapping; both are event-only with no getter, so a
parked car may send nothing until the selector moves. Movement
remains disabled, fail-closed, no invented payloads. Next evidence:
the targeted diagnostics pages from the car.

Version 1.2.0 implements the Dec 16 2026 audit recommendations:

- **Fail-closed safety.** Physical movement requires fresh (5s),
  valid Park gear and zero-speed signals, a live vehicle connection,
  a verified supported operation, and no conflicting operation.
  Missing, stale, or invalid signals reject the command. Absence of
  a signal is never permission.
- **Requested vs confirmed vs unknown.** Each seat tracks requested
  state, confirmed physical state (null = unknown), operation
  lifecycle (idle/pending/moving/completed/failed/unknown/
  unavailable), last update, availability, and error. Preview
  animation updates requested state only and is labeled preview; it
  never marks a seat confirmed and never simulates vehicle success.
- **No invented BMW mappings.** Physical execution stays disabled
  (`supported: false` in the safety gate) until an X7 fold/tilt
  method and enum are verified from probe evidence.
- **Animation robustness.** Rapid taps coalesce to the latest target,
  a generation token stops stale animation ticks, backgrounding
  cancels animation back to the last shown frame, and the cabin
  stays opaque (seat-region crossfade only, no dark dip).
- **Shortcuts validated.** Max Passengers / Max Cargo and individual
  fold/tilt validate the full configuration first, skip seats
  already in the target state, and reject 3rd-row easy entry.
- **Connection status** in the status pill; tap it for diagnostics:
  safety-gate rejection reasons, per-seat requested/confirmed/
  operation, interface availability, and the seat enum dump.

## Architecture

- `main.js` - rendering (1600x520 canvas, glass button bar),
  animation queue, signal watches with timestamps, read-only
  SOME/IP catalog probe, diagnostics overlay.
- `seat-core.js` - pure logic, no vehicle I/O: configuration
  validation, step planning, fail-closed safety gate, per-seat
  state model, and the physical operation runner (single operation
  at a time, confirmation timeout, uncertain outcomes leave state
  unknown, never auto-retry). The runner is exercised only by
  mocked tests until a verified executor exists.
- `images*.js` - audited seat-state imagery (base plus combo diffs).

## Verified vs unverified BMW services

Verified from G12 Rear Comfort source (alexp50/bmw-apps), pattern
only: `SeatCommandProxyCtrl` start/alive/stopSeatOperation,
`ComfortFunctionIuK` seatAdjustmentDRR/PSR, `SeatFunction`
controlSeatAdjustment. G12 actions are comfort adjustment only;
no fold, no third row. G12 functionality is not assumed to apply
to the X7.

Unverified for this X7: any fold, tilt/easy-entry, or third-row
command method, enum, payload, and physical position feedback.
The diagnostics probe dumps exact `SEAT_*` enum literals and seat
interface matches from the head unit catalog; that photo is the
evidence needed before movement can be enabled.

## Tests

```
node test/seat-core.test.js
node test/probe-diag.test.js
node test/watcher.test.js
```

20 mocked core tests plus probe/diagnostics tests: configuration validation, Max Passengers/Cargo
planning, left/right independence, fail-closed safety (missing,
stale, invalid, moving, disconnected, unsupported, conflict),
preview-never-confirms, and the operation runner (confirmed
response, unconfirmed response, timeout, connection loss,
duplicate operation, no-op). Tests never send commands to a
vehicle.

## Install / run

Ships through Matusov/mgu-catalog: install or update **X7 Seats**
in the MGU Store. Preview works independently of vehicle
connectivity; diagnostics need the car.

## Known limitations

- No physical seat movement yet (unverified command mapping).
- Confirmed physical seat position is unknown; the car has not yet
  provided a verified position signal to this app.
- Preview animation is a seat-region crossfade between audited
  state images, not a true rotating seatback render.

1.7.0: PaDi owner discovered by controlPaDi/statusPaDi field names, exact
full interface name shown page 1 (guessed name was wrong in 1.6.0 photo;
wrapper rotation/translation/display-distance indicates passenger display,
not seat). SeatTargetAdjustment watched on inst 1 only. No movement command.

1.8.0: read-only capture build (Claude patches via Alex). Diag page 1 leads
with SeatCommandProxyCtrl live status and start/alive/stop method details;
page 2 puts live target/status, getCurrentPosition ids 0-5 and proxyStatus
at the top so wrapping cannot slice them off. seatProxySeatOperationStatus
changes are recorded with timestamps and logged (`seats live proxyStatus`);
raw seatcommandproxy catalog members log as `seats probe raw ...`.
seat-core gains a verified-only proxy executor skeleton (commandMap null,
not wired up). Movement still disabled fail-closed; no command sent.
Next evidence needed: app log `seats probe raw ...SeatCommandProxyCtrl...`
lines plus `seats live proxyStatus` / `getCurrentPosition` lines during a
native 3rd-row fold, and `seats probe park` lines to find a getter-backed
Park field (gear is event-only, so the 5s freshness gate cannot pass parked).
