# X7 Seats

X7 rear seats side cutaway for iDrive 7, exact 1600x520. Alex design
Dec 16 2026: audited state images (36 combos, 2nd row fold/tilt easy
entry, 3rd row fold), 8 glass buttons across the bottom, seat region
crossfade animation.

## Status: preview plus read-only probe, movement disabled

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
```

20 mocked tests: configuration validation, Max Passengers/Cargo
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
