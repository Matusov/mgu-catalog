# Capture control-signal checklist

Purpose: prove the capture pipeline can see a known vehicle control change
before trusting a "no relevant change" result for an unknown one (seat).
Every control runs under **identical capture settings** so results are
comparable across controls and across days.

Shared settings for every control below:

- preset: `custom`
- durationSec: 240
- intervalMs: 1000
- low power: leave as-is, record the setting in the report
- vehicle parked, gear P, speed 0, driver door closed at start (except the
  door control itself)

## Controls

| Control | Action during capture | Keywords | Pass evidence |
|---|---|---|---|
| hazard | Hazard switch on, wait 5s, off | hazard, indicator, light | relevant event (signal_change / keyword log hit) timestamped inside the window |
| window | Driver window down, wait 5s, up | window, fenster | relevant event timestamped inside the window |
| door | Driver door open, wait 5s, close | door, comfort | relevant event; comfort log door line if present |

For each control record, from the capture report:

- [ ] total eventCount and dropped count
- [ ] relevant-event count (bookends `capture_start`/`capture_stop` and
      non-keyword log appends do not count as relevant)
- [ ] classification: `zero_total_events` vs `events_no_relevant_change`
      vs `relevant_change` — never report bookends-only as "zero events"
- [ ] preset/settings actually used (preset, durationSec, intervalMs)
- [ ] per-interface subscription status (subscribed / failed / unavailable)
- [ ] raw notification counts per interface (arrivals, before gating)
- [ ] decoded-change counts (after decode/diff; raw != stored != decoded)
- [ ] signal-window start, end, and expiry reason
- [ ] baseline/final speed, gear, and the control's decoded value

A control that produces events but no relevant change means the pipeline
ran and the signal path is the suspect. Zero total events means the
capture itself did not run. Those are different failures; keep them
distinct in every report.

## Preserved evidence: seat capture, 2026-12-23

Recorded Dec 23, 2026; preserve exactly, do not reinterpret:

- preset `seat`, durationSec 240
- eventCount 81, dropped 0
- comfort log: driver-door-closed
- seat signal: null
- speed 0 km/h, gear P
- processes unchanged, ports unchanged
- subscription status: **unknown — not recorded** on Dec 23
- raw notification counts: **unknown — not recorded** on Dec 23
- decoded-change counts: **unknown — not recorded** on Dec 23

Do not backfill the unknown fields from later instrumentation. The Dec 23
result is the canonical events-but-no-relevant-seat-change case: 81 events
prove the capture ran; seat null with parked state and unchanged
processes/ports is the finding. Whether SOME/IP subscriptions were live
that day cannot be claimed from this evidence.
