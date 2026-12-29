# X7 AI (`matusov_x7_ai`) v0.6.12

Read-only BMW iDrive 7 assistant with lean 3-item navigation (**Terminal**, **Messages**, **More**), low-power live SOME/IP telemetry signals, discovery, event capture, health alerts, offline spool, faults summary, read-only coding catalog, and on-demand read-only root helper client (`mgu-render-id7-touch 1.4.0` + `matusov-x7-ai-root 0.1.7` + `patches/bmw-messages-kit.patch`).

## What's New in 0.6.12
- **Connectivity failure taxonomy (`connectivity-state.js`, pure Node 8)**: relay poll/pair failures are classified as `dns`, `tcp_connect`, `tls`, `http_status`, `timeout`, `wifi_no_ip`, `wifi_no_dhcp_lease`, `vehicle_asleep`, `oversize`, `pair_needed`, `disabled`, or `unknown`, using socket phase tagging in `httpJson` (lookup/connect/tls/request/response) plus observable context (Wi-Fi IP present, DHCP lease present, DNS server count, Wi-Fi signal bucket, vehicle condition/asleep, page visibility). A bounded 64-event structured ring plus per-category counters, consecutive-failure count, backoff level/next interval, and spool depth are kept in diagnostics and attached only to explicit reports (never the lean poll). Stored/logged fields are allowlisted enums/counts/booleans only: no hostnames, IPs, SSIDs, URLs, tokens, message text, or raw error messages. Logging is transition-only and flap-damped (at most one category-change line per 60s, plus recovery).
- **Priority guard (`priority-guard.js`, pure Node 8)**: lean poll and `say` messages are handled synchronously and never queued. Heavy `probe`/`scan`/`discover` work (one binary chunk per discover job) runs single-flight in the background with a bounded queue (4), exact-duplicate binary chunk dedupe (same op+path+offset only; a different offset is never coalesced away), stale-job expiry/cancellation at command ts + 600s (monotonic queue-age fallback when the car clock is implausible), and overflow drops reported in the Terminal instead of silently. While the guard is busy the lean poll sends `busy=1`; relay v51 then delivers says only and pins the heavy cursor, so heavy commands stay persisted on the relay instead of backlogging in the car. Relay v51 also delivers at most one binary chunk per poll batch. Spool flush is bounded (2 reports when idle, 1 every 3rd successful poll during a transfer) and never awaited by the poll.
- **Relay v51 short retention** (relay side, see relay report): bounded retention/rotation for relay-owned caches/copies only; source Messages data and user config are never deleted.
- **Preserved**: lean Terminal/Messages/More navigation, read-only Messages (no Tapback reply), signed relay commands, root helper `0.1.7` unchanged, no driving/parked restrictions, no continuous telemetry, no seat movement or vehicle writes.

## What's New in 0.6.11
- **Tiered Terminal/Stats sampling**: CPU total/per-core, RAM, load, and uptime every `1s`; top processes, network rates, Wi-Fi, and process count every `5s`; thermal every `30s`; disk `df` cached `120s`. Sampling still runs only while Terminal/Stats is foreground (`0ms` on Messages/More/tools/hidden). Network rates now divide by the actual slow-tier interval.
- **Dirty-region redraw gating**: each sample builds per-region signatures (cpu/memory/processes/network/thermal/disk/system); when none changed, the redraw is skipped entirely and counted in diagnostics. Limitation: the canvas kit uploads full frames (`ctx.ui.image`), so changed regions cannot be repainted separately yet; dirty regions are recorded for a future partial-redraw API instead of faking one.
- **Lazy modules + staggered startup**: `messages-app.js`, `panels-ui.js`, `anomaly-engine.js`, `uds-dtc.js`, and `root-client.js` load on first use (Messages tap, tool view, anomaly snapshot, Faults scan tap, first relay command/root op). First frame and first poll go immediately; signal watcher registration (`200ms`), first stats sample (`60ms`), disk `df` (`1200ms`), and anomaly wake (`3000ms`) are deferred. `feed-ui.js` is deleted: Feed cards/classification went with the Feed view, and the four helpers Terminal still uses moved to `text-layout.js`. `bg-theme.js` stays (Settings background/theme constants) and `messages-bg-theme.js` stays (required by `messages-app.js`).
- **Diagnostics (`diagnostics-state.js`, pure Node 8)**: boot timeline, restart count (persisted `x7_restart_count`), event-loop/timer lag (stats + poll scheduling), last poll success age and last failure reason, spool counters, build identifier (`BUILD_HASH`, stamped per release; a file cannot contain its own content hash), helper required/observed version, and process memory high-water marks. Shown in the More footer, Settings Version/Root helper rows, and Stats footer; attached to explicit probe/scan/discover/anomaly reports only, never to the poll (no continuous telemetry).
- **Signed relay commands (relay v50)**: every polled item is verified with `root-client.verifyRelayCommand(item, state.token)` before acting; the token is the scoped pairing token from settings, the same one the poll authenticated with, so it is present whenever a poll succeeds. Invalid/unsigned/expired items are dropped, the cursor still advances past them, and id dedupe plus a persisted nonce replay cache (`x7_cmd_nonces`, 128 entries) remain in force. Command types are enum-validated (`say`/`probe`/`scan`/`discover`). If the token were somehow unavailable, executable types fail closed and only `say` lines continue.
- **Root file download**: new `root_file_download` discover op maps to helper `file_download` (helper `0.1.7`, now required in `app.json`). App-side validation mirrors relay v50: allowed roots only (`/var/opt/cockpit-fullview/logs`, `/var/opt/mgu-updater/logs`, `/var/opt/public/oap/oap_<uid>/data`), strict integer offset `0..8388608`, `maxBytes` clamped to `32768`, exact `expectedIdentity {dev,ino,size,mtimeMs}` and lowercase hex `expectedSha256` required when `offset > 0`, unknown params rejected.
- **Capture diagnostics**: reports now distinguish zero total events from events with no relevant change, and include per-interface subscription status, raw/stored/dropped notification counts, decoded-change counts, signal-window start/expiry/end, preset/settings, and a control-signal checklist. See Capture Diagnostics below. Coding catalog and anomaly engine are kept: both are still wired (Coding view under More; park/wake anomaly snapshots), so neither is unused.
- **Preserved**: lean Terminal/Messages/More navigation, read-only Messages (no Tapback reply), no driving/parked restrictions added, no continuous telemetry, no seat movement or vehicle writes.

## What's New in 0.6.10
- **Lean terminal**: Home briefing, Feed duplicate, and Dash removed (legacy view names redirect to Terminal). Default view is the full-screen Muse terminal transcript, newest at bottom, with a live CPU stats panel on the left (CPU total/per-core, RAM, load/uptime, top processes, Wi-Fi/IP/rates, disk, thermal; honest warming/n/a states).
- **Lean relay poll**: requests `lean=1&include=lines&briefing=0&dashboard=0&map=0`; relay v49 strips briefing/dashboard/map/destination coordinates on the wire. Queue, heartbeat, and Messages behavior unchanged; non-lean clients keep the full payload.
- **Near-idle**: stats tick `500ms` foreground on Terminal/Stats only, `0ms` on Messages/More/tools/hidden; zero `/proc` reads in draw.
- **Preserved**: read-only embedded Messages (no Tapback reply, reaction badges/who-reacted), Stats/Signals/Capture/Faults/Coding/Settings under More, root helper, anomaly/fault safety, setup-needed footer, no Music, no header clock.

## What's New in 0.6.8
- **Approved closer Home + Muse terminal**: briefing about 64% of panel height with Muse terminal underneath about 36%; reference-matched rail/map/weather/bottom cards, **no Music**, **no header clock**, honest OSM/OSRM attribution, real Feed transcript newest at bottom. Typed chat and automatic Call Muse remain clearly setup-needed; no fake send/call controls.
- **Consistent 5-item rail on every view**: **Home**, **Feed**, **Dash**, **Messages**, **More** (including inside embedded BMW Messages and all 6 tool views, where **More** stays active). Old 9-icon rail removed. Rail labels `>= 12px`, touch targets `>= 56px`.
- **Back behavior**: tool view (`Stats`, `Signals`, `Capture`, `Faults`, `Coding`, `Settings`) -> **More**; `More` / `Feed` / `Dash` / `Messages` -> **Home**; `Home` -> exit. Keypad-close preserved.
- **Redesigned Home welcome**: full approved grid (header, Likely Next + map, Weather, 3 bottom cards, footer) with **no Feed sliver**, readable typography (`>= 20px` primary, `>= 15px` secondary, `>= 13px` labels except map attribution), intentional layout at both `1600x520` and `1600x600`, **no fake LTE/signal/Wi-Fi icons**, **no fake Call Muse button**, **static weather icon** (no 500ms animation).
- **Route & chip deduplication**: route/leave/range shown once in hero; bottom cards skip duplicate `leave`/`fuel`/range-only alerts when hero already displays them. Ranked destination chips show only selected destination plus alternatives `>= 10%` (max 3, height `>= 36px`, no `0%` chips). ETA pill shows actual arrival time (`ETA 12:30 PM`). Map fallback labeled `Route schematic · map unavailable`.
- **Full-height Feed**: separate view, newest at bottom, 12-hour Eastern times, preserves user scroll across redraws (auto-scrolls only on first open or when new items arrive while already at bottom), preserves expand/collapse, honest empty/offline/pair/error states. Cards are never built while on Home.
- **Hardened Dash**: wrapped in try/catch with fallback card showing local range/odometer and honest error text (never blank). Tank-hidden row removed, fault scan text deduplicated, slash-packed rows split into two clean columns, trip history shows last sample date/age when stale, empty trips explain snapshots with last known range/odo/sample.
- **Offline, loading, persistence, poll defense**:
  - Tracks `lastPollOkTs`, `lastPollErrorKind`, `lastPollErrorText`, failure count, and endpoint.
  - Persists last good briefing (stripped of map image bytes) and dashboard (capped `32 KB` each) in settings; startup renders stale data labeled with age.
  - `httpJson` rejects oversize responses with distinct `err.code = 'OVERSIZE'` and timeout with `err.code = 'TIMEOUT'`; poll timeout `6s`.
  - Rail pill and header/footer distinguish **Live**, **Pair**, **Paused**, **Too big** (`relay data too large`), **Timeout**, and **Offline**.
  - Map image handling clears stale map immediately when destination changes, keeps existing image when metadata arrives without image and `mapId` matches, and validates dimensions/byte length before upload.
  - Re-renders after poll when briefing, dashboard, connection, error kind, age, or map state changes (not only feed cursor).
- **Near-idle cadence**: Home/Feed/Messages/More/tools do **not** run 500ms stats sampling or redraw ticks. Stats sampling runs only on **Stats** (`500ms` foreground) and **Dash** (`2s` foreground). Home has no header clock.
- **Messages**: keeps exact embedded read-only BMW Messages behavior (reaction badges/who reacted, no Tapback reply, direct link taps, 12-hour time), now using the shared 5-item rail, back to Home, and status-aware empty states.

## What's New in 0.6.6
- **Tapback reply removed**: Messages view is read-only again; tapping a bubble does not open a picker or send a reaction. Reaction badges and tap-badge who-reacted remain; direct URL link taps restored. New Dash dashboard included.

## What's New in 0.6.5
- **Fault polish**: stale-age label on cached scans ("scanned 2h ago, may be stale"), ECU answered/total in header/results, status-byte meaning next to each DTC, **Copy to Feed** summary card. Manual read-only scan only, no clear (`0x14` excluded), zero idle cost.
- **Anomaly**: `missing[]` covers every emitted snapshot field; `prevFaultCount` wired from the previous stored snapshot (history fallback in evaluate). Caps unchanged: 1 per 30 min, 6 per day.
- **Welcome/Dash polish**: version footer 0.6.5, deduped bottom cards (no duplicate weather/package/topic), next-6-hours weather in two rows, inset map with thinner route, real status icons/roundel/mini icons, Dashboard layout with no clipping, honest empty trips, raw tank value hidden (unit unverified).

## What's New in 0.5.0

- Feed replaces Terminal: narrative cards, color timeline/source, tap expand full details/raw, Muse replies in chat, graphics only when needed.
- Left computer panel: CPU/load, Core 1-4, RAM, disk, uptime, Wi-Fi/IP, top processes; Stats 2s, signals paused.
- Exact animated Muse avatar; tap Muse sends authenticated relay v30 call request. Phone Shortcut trigger setup still needed, no fake call.
- Preserves root helper 0.1.6, saved-log search/download, Faults, Coding.

## What's New in 0.4.6

- Root helper caller auth fix (helper 0.1.2): car probe showed the systemd instance argument has no caller-uid segment on this head unit. Client now creates a 0600 random token in the app data dir and presents it; helper verifies token file owner/mode as fallback to instance-uid auth. Instance errors include a redacted shape diagnostic.

- Root helper fix (helper 0.1.1): helper reads the request before replying (0.1.0 could reset the socket and hide its error), unescapes the systemd instance, resolves the app uid from MainApp's registry, exits gracefully; client parses a buffered response even on reset. Left nav: top X7 AI icon/label removed, Terminal first.

## What's New in 0.4.4

- Root helper tool id renamed to `matusov-x7-ai-root` (tools require lowercase hyphen ids; underscore id failed Store install with bad id). No behavior change.
- **Seat-discovery readiness**: `root_scan` now accepts the helper `diagnosticMeta` section through app and relay validation.
- **Explicit root file discovery**: relay discover ops `root_fs_list`, `root_fs_read`, `root_fs_search`, and `root_log_tail` route only on explicit request to the read-only root helper (`fs_list`/`fs_read`/`fs_search`/`log_tail`), with strict unknown-field rejection, path denylist, caps, and helper redaction. No UI change, no seat movement, never idle/background.
- Relay v27 also accepts `root_probe` and `root_scan` discover ops (missing in relay v26).

## What's New in 0.4.2
- **Foreground Stats refresh 2s**: `STATS_REFRESH_MS` changed `5000` -> `2000` for **Stats** / **Terminal** foreground only (paused when hidden, in **Settings**, or on other views; disk `df` cache stays **120s**).
- **On-demand read-only root helper client (`root-client.js`)**: connects over Unix socket `/run/matusov-x7-ai-root/ctl.sock` to `matusov-x7-ai-root 0.1.2` only on explicit relay `discover` ops `root_probe` / `root_scan` / `root_fs_list` / `root_fs_read` / `root_fs_search` / `root_log_tail`. Never connects on startup, timers, stats ticks, or signal events.
- **Root helper status**: **Settings** shows `Root helper: on-demand` until an explicit `root_probe` runs, then updates to `OK uid0` or a concise error.
- **Preserves 0.4.1 low power**: no continuous `pollMs`, signals only on Signals tap or explicit `probe`/`scan`/`capture`, relay `15s`/`60s` backoff to `120s`, Faults manual read-only DTC (`19 02 0C`), Coding prepare-only.

## What's New in 0.4.1 (Low Power)
- **Low Power ON by default** (`LOW_POWER_DEFAULT = true`, persisted via `x7_low_power`, toggle in **Settings > Low Power: ON/OFF**, visible in Terminal sidebar/header & Stats).
- **Removed continuous `pollMs: 2000` re-read**: `signalsApi.watch(...)` is called with **no** `opts.pollMs`. Previously, the kit swept all 29 interfaces with `getValue` every 2 seconds while driving (uid12274 ~23% of one core, load 10/13/13, CPU 96%).
- **Signal handler gate (`signalsActive`)**:
  - Handlers early-return cheap before store/decode/render unless `signalsActive` is true.
  - **Minimal always-allowed allowlist**: only `speed.statusCarSpeed2`, `gear.statusGearboxDrive`, `gear.DataPowerTrain2`, `vehicleCondition.VehicleCondition`, and `vehicleCondition.vehicleConditionNoCrc` at a **5s store throttle** for parked/driving detection (never rendered).
  - `signalsActive` only during: explicit `probe`, `scan`, `discover` `signals`/`preset`, running `capture`, or **Signals** panel foreground (active regardless of parked state; auto-pauses immediately when leaving the panel or when hidden).
  - Explicit windows auto-expire at **max 120s** (or capture duration).
  - Explicit `probe`: activates signals window, waits `1500ms` settle for native notifications (no `fetchAll` sweep), snapshots with ages + `lowPower` flag (may be stale if quiet).
- **Residual subscription cost**: `app.json` keeps all 29 read-only `_optional` interfaces so explicit probes/captures keep working without manifest churn. Native SOME/IP notifications can still arrive from the OS/kit layer, but JS drops all non-allowlisted updates immediately before store, decode, or render.
- **Relay polling & latency tradeoff**:
  - Low Power foreground: **15s** (vs 3s when LP OFF). Terminal commands/replies can take up to ~15s in foreground.
  - Low Power background/hidden: **60s**.
  - Exponential backoff on failures up to **120s**; resets on success or command received.
  - Poll render coalescing: redraws only when foreground and displayed state changed.
- **Computer stats only**: **2s** foreground interval on **Stats** / **Terminal** only (raised from 5s -> 2s in 0.4.2); paused when hidden, in **Settings**, or on other views; disk `df` cache stays **120s**. Stats tick performs **no** signal decode and fires **no** continuous signal alerts (`statsOnly: true`).
- **V12 UDS (`0x22 F442`)**: only on explicit `probe`, running `capture` `battery` preset, or foreground **Signals** panel while active — never in background or passive Faults.
- **Expected reduction basis**: eliminates the 29-interface `getValue` sweep every 2s, reduces relay polls from 3s -> 15s (5x) / 60s (20x, up to 120s backoff), keeps `df` spawns at 120s (4x vs 30s), drops per-notification JS decoding/storage while driving, and eliminates redundant idle poll renders.

## What's New in 0.4.0
- **Expanded read-only SOME/IP manifest**: exact interface/field/mode/`_instances`/`_methods`/`_broadcasts` copied from car-installed **AlexCluster+ (`id7_cockpit_plus` 0.9.84)** plus read-only **X7 Seats** status fields only. No write (`w`) modes, no seat movement methods, no DTC UDS writes.
- **Signals engine (`signals-engine.js`)**: fixes speed scale bug (`raw * 0.015625` km/h), adds RPM, 12V SoC, engine/gearbox/ambient/cabin temps, TPMS 4 corners, pedal, torque, boost, g-force, drive mode, KombiIF range/odo/trip/avg, HVAC setpoints, call state, media/nav/seat/light summaries, raw truncation for unknown fields (never guessed), and 240KB snapshot cap trimming raw first.
- **12V battery voltage (`uds-v12.js`)**: read-only UDS `0x22 F442` via `InternalTasu` (DME `0x12`, fallback SME `0x07`, fallback OBD `0x01 0x42`), strictly sleep-guarded via `VehicleCondition`, throttled to `>= 30s`, active only when Signals/Faults open, capture `battery` preset running, or probe requested.
- **Health alerts & offline spool (`spool-alerts.js`)**: threshold alerts with 5m cooldown (`12V SoC <55%`, `12V V <11.7V`, `disk >92%`, high load, `thermal >=85C`, WiFi lease lost) and `2MB / 50 reports` offline spool (atomic-ish disk write in `ctx.dataDir/x7ai-spool` or memory fallback with auto-flush on relay reachable).
- **7-panel Messages-style UI (`panels-ui.js`)**: flush-left 88px rail with `Terminal`, `Stats`, `Signals`, `Capture`, `Faults`, `Coding`, and `Settings` (sized for both `1600x520` and `1600x600`).
- **Capture presets**: adds `battery`, `trip`, and `wifi474` alias for `wifi`.
- **Async chunked discovery search**: `searchNameInRootsAsync` / `searchContentInRootsAsync` yield via `setTimeout` slices so UI stays responsive.

## Views (v0.6.12)
| Nav | View | Purpose |
|---|---|---|
| **Terminal** | `terminal` | Default. Live CPU stats column (328px at 1600w) plus dominant transcript (newest bottom, 24-25px, scroll preservation, honest connecting/empty/offline/timeout/pair/paused/oversize states, one Live pill in rail, quiet setup-needed footer). |
| **Messages** | `messages` | Embedded read-only BMW Messages with reaction badges/who reacted, direct link taps, no Tapback reply, shared 3-item rail, back to Terminal. |
| **More** | `more` | Clean 3x2 tools grid for **Stats**, **Signals**, **Capture**, **Faults**, **Coding**, and **Settings**, plus a diagnostics footer line (build, restart, poll age/failure, lag max, spool). |
| **Stats** (under More) | `status` | Live computer stats (CPU/RAM/load `1s`, network/top processes `5s`, thermal `30s`, disk cached `120s`, uptime, relay, capture, diagnostics footer). Foreground only; redraw skipped when nothing changed. |
| **Signals** (under More) | `signals` | Scrollable grouped live cards: Electrical, Powertrain, Temps, Fuel/Trip, TPMS, HVAC, Doors/Condition, Media/Nav/Call, Seats (read-only raw). |
| **Capture** (under More) | `capture` | Preset buttons, start/stop, running state, event/dropped counts, last events, Offline Spool status. |
| **Faults** (under More) | `faults` | Manual **Scan Faults** (read-only UDS `19 02 0C`), cached DTC list, stale age, answered/total ECUs, Copy to Terminal, no clear button (`0x14` excluded). |
| **Coding** (under More) | `coding` | Selectable G07 coding catalog (`unknown/not read`), preview detail, **Prepare Request** (local only). Zero writes. |
| **Settings** (under More) | `settings` | Background, darkness/blur, LAN host, pairing keypad, spool status, Root helper (required/observed version), Alerts/Low Power toggles, version `0.6.12` + build + restart count. |

## Offline, Loading, Stale & Refresh Cadence (v0.6.12)
- **Terminal / Stats**: tiered foreground cadence (fast `1s`, slow `5s`, thermal `30s`, disk `df` cached `120s`); redraw skipped when per-region stats signatures are unchanged.
- **Messages / More / Signals / Capture / Faults / Coding / Settings / hidden**: no stats sampling timer (`0ms`).
- **Relay polling**: lean poll (lines/queue/status only, relay v49); Low Power ON defaults to `15s` foreground / `60s` background with backoff to `120s`; `6s` timeout; `256 KB` cap with distinct `Too big` state. Saved transcript stays visible offline with last-ok age.

## 12V Battery Voltage Method (Read-Only UDS)
- Transport: `com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu` (`SystemFunctionsInternalTasuInst1`), `sendTasuRequest` / `sendTasuResponse`.
- Candidates (strictly matching `id7_cockpit_plus` 0.9.84 + `readonly-diag.js`):
  1. DME `0x12`: `0x22 F4 42` (`raw * 0.001` V, valid `5..18 V`)
  2. SME `0x07`: `0x22 F4 42`
  3. DME `0x12`: OBD `0x01 0x42`
- Blocked services: **all** other UDS services (never `0x14`, `0x2E`, `0x27`, `0x10`, `0x11`, `0x28`, `0x2C`, `0x2F`, `0x31`, `0x34-37`, `0x3E`, `0x85`).
- Sleep guard: pauses when `de.bmw.infrastructure.VehicleCondition` reports state `1..3` (parked/locked/asleep).
- Throttle: minimum `30s` between polls; polls only when **Signals** or **Faults** panel is open, capture `battery` preset is running, or a relay `probe` is requested.
- Contention note: **AlexCluster+** also polls DME `0x12` over `InternalTasu`. Keep polling throttled and sleep-guarded. If the kit TASU proxy is unavailable in this app context, degrades cleanly to `voltage: null` with a reason while `CDS.statusBattery2` SoC% remains shown.

## Signals Manifest Table (Read-Only, All `_optional`)
| Interface | Key / Fields | Mode / Instances | Notes |
|---|---|---|---|
| `de.bmw.infotainment.vehicle.CDS` | `statusEngineSpeed2`, `statusEngineTemperature`, `statusBattery2` | `rs` | RPM x0.25, temps -48C, 12V SoC% |
| `de.bmw.infotainment.vehicle.CDS2` | `statusLongitudinalAccelerationMassCenter`, `statusLateralAccelerationMassCenter`, `statusInjectionVolume` | `rs` | g-force, oil fallback |
| `de.bmw.infotainment.vehicle.Vehicle2` | `statusCarSpeed2` (`rs`), `highVoltageStorageInfoToExternal` (`s`), `statusVehicleMass` (`rs`) | `rs`/`s` | Speed x0.015625 km/h (fixed!) |
| `de.bmw.chassis.VehicleStabilizationManagement` | `StabilizationManagement` | `s` | Braking/ABS flags (raw) |
| `de.bmw.powertrain.AcceleratorPedal` | `AngleAcceleratorPedal` | `s` | Pedal angle x0.025 % |
| `de.bmw.infotainment.drivingexcitement.FES` | `statusFESVehicleDynamicSwitchHMI`, `statusSwitchDriveDynamicSport2`, `statusActualValueTorque2` | `rs` | Drive mode, boost bar, torque Nm |
| `de.bmw.infrastructure.VehicleCondition` | `VehicleCondition`, `vehicleConditionNoCrc` | `s` | Sleep guard (1..3 parked) |
| `de.bmw.infotainment.navigation.guiding.Guidance` | `guidanceState`, `guidingProvider`, `conclusiveDart`, `currentLaneGuiding`, `nextIntersection`, `finalDestinationInfo`, `nextDestinationInfo` | `rs`, `Main_Instance` | Nav guidance state |
| `de.bmw.infotainment.navigation.positioning.Positioning` | `currentLocation` | `rs`, `Main_Instance` | GPS position/heading/street |
| `de.bmw.infotainment.GPSData` | `GPSPositionCAN` | `rs` | GPS CAN fallback |
| `de.bmw.infotainment.navigation.projectedmodeguiding.ProjectedModeGuiding` | `currentLaneGuiding`, `waypoints` | `rs`, `Main_Instance` | Projected nav state |
| `de.bmw.infotainment.a4a.carplay.CarPlayManager` | `projectedGuidanceActive` | `rs`, `CarPlayManagerInst1` | CarPlay route active |
| `de.bmw.infrastructure.VehicleInformation` | `statusGearboxDrive`, `DataPowerTrain2` | `s` | Gear/stage P/R/N/D |
| `de.bmw.infotainment.misc.MDrive` | `dataDisplayGearbox` | `s` | D/S/M program |
| `de.bmw.infrastructure.analytics.BasicDataSet` | `basicDataSet` | `s` | Gearbox oil temp, xDrive % |
| `de.bmw.infrastructure.EnvironmentalInformation` | `ExteriorTemperature` (`s`), `UnitBN2020` (`rs`) | `s`/`rs` | Ambient temp x0.5-40C |
| `de.bmw.infotainment.KombiIF` | all 10 Cockpit+ fields | `rs` | Range, odo, trip, avg, UTC |
| `de.bmw.infotainment.resetlogic.ResetLogic3` | `bcDataAll` | `rs`, `1` | Trip computer raw |
| `de.bmw.infotainment.connectivity.telephony.ConnectivityAggregator` | `aggregatedCallState` | `rs` | Call state 0..4 |
| `de.bmw.infotainment.hmi.hmimediastate.HmiMediaState` | `playerMetadata`, `mainMenuMetadata`, `trackProgress`, `coverArt` | `rs`, `HMI_CID`, `HMI_FoMo_Left`, `HMI_FoMo_Right` | Media metadata (bytes omitted) |
| `de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer` | `currentItemMetadata`, `currentItemTime`, `playerState` | `rs`, `*` | Media title/artist/state |
| `de.bmw.body.Light` | `IndicatorSteeringColumn`, `IndicatorSteeringColumnComplete`, `StatusFunctionsIndicators` | `s` | Stalk/indicators raw |
| `de.bmw.infotainment.vehicle.TPMS` | `statusTyreTemperature`, `statusTyrePressure`, `statusTargetTyrePressure` | `rs` | 4-corner TPMS |
| `de.bmw.infotainment.climate.Climate2` | `statusTemperatureInside`, `statusACFront`, `statusACFrontFunctions`, `statusAirConditionDRStatus`, `statusActualValuePowerACCompressor` | `rs` | Cabin temp raw*0.1+6.0C |
| `de.bmw.infotainment.climate.climatemaster.ClimateMaster` | `statusClimateSystemOn`, `statusAirCondAC`, `statusAirCondMaxAC`, `statusTemperature` | `rs` | HVAC on/AC/setpoints |
| `de.bmw.dass.GapVehicleAhead` | `GapVehicleDrivingAhead`, `DataFrontVehicle`, `DataFrontVehicleExtended` | `s` | Lead vehicle gap m |
| `com.harman.infotainment.systemfunctions.tasu.tasu.InternalTasu` | `_methods: ["sendTasuRequest"]`, `_broadcasts: ["sendTasuResponse"]` | `SystemFunctionsInternalTasuInst1` | Read-only UDS F442 only |
| `com.harman.infotainment.systeminfrastructure.seatcommandproxy.seatcommandproxy.SeatCommandProxyCtrl` | `seatProxySeatOperationStatus` | `rs`, `Inst1` | Read-only status (NO methods) |
| `de.bmw.infotainment.misc.ComfortFunctionIuK` | `statusSeatMassageRL`, `statusSeatMassageRR` | `rs`, `1` | Read-only massage (NO `w` fields) |

**Explicitly excluded:** `SeatFunction`, `SeatTargetAdjustment`, `ControlPaDi`, any `w` mode, `Vehicle`/`Charging`/`Efficiencytainment`/`LSCDataSink` (ICE X7), `GuidanceEventList`/`GuidanceRenderedContent`/`AndroidAutoProjectedManager`.

> **Manifest risk / pre-verify note:** Pre-verify against the car's `/etc/oap/someip/someip-interfaces.json` is pending the next car session. All fields above were exact-copied from car-installed **Cockpit+ 0.9.84** and **X7 Seats** read-only status entries, and every interface is marked `_optional`.

## Capture Presets
- **`seat`**: signals + comfort/seat procs + comfort log follow + watch `/var/opt/iteriodev-comfort`.
- **`wifi`** (alias **`wifi474`**): lease/wifi files + interfaces + ports + connman/uplink/wpa procs + uplink log follow.
- **`faults`**: follows up to 8 recent logs with default fault keywords (`error`, `fault`, `fail`, `denied`, `timeout`, `crash`).
- **`battery`**: 12V V/SoC + vehicle condition + lease/uplink log follow (enables 30s-throttled read-only F442 while active).
- **`trip`**: live signal stream diffs for speed, RPM, fuel/range, and GPS.
- **`all`**: combines seat + wifi watch paths and up to 8 recent logs.
- **`custom`**: caller-supplied validated `keywords`, `logPaths`, and `watchPaths`.

## Capture Diagnostics (v0.6.12)
Every capture report carries `eventSummary` and `captureDiagnostics` so a quiet capture can be interpreted instead of guessed at:

- `eventSummary`: `totalEvents`, `storedEvents`, `lifecycleEvents` (start/stop/timeout), `changeEvents`, `relevantChangeEvents`, `errorEvents`, `logAppendEvents`, `decodedChangeEvents`, `byType`, `zeroTotalEvents`, `eventsButNoRelevantChange`, `outcome` (`no_events_recorded` vs `events_no_relevant_change` vs `relevant_change_recorded`), and `signalOutcome` (`no_raw_notifications` vs `raw_notifications_no_decoded_change` vs `decoded_change_recorded` vs `not_recorded`).
- `captureDiagnostics.counters`: per-interface delta over the capture (`perInterface.<key>`: `iface`, `instances`, `fields`, `subscription` = `not_registered`/`registering`/`watch_ok`/`watch_error`/`api_unavailable`, `watchCalls`/`watchOk`/`watchErrors`/`lastWatchError`, `rawNotifications`, `nullNotifications`, `storedNotifications`, `droppedLowPower`, `throttledMinimal`, `rawValueChanges`, last raw/stored/value-change timestamps) plus `totals`. Raw counts are taken in the notification handler before the low-power gate, so gate drops are visible instead of silent.
- `captureDiagnostics.signalWindow`: `startedAt`, `expiresAt`, `reason`, `durationMs`, `endedAt`, `expiredBeforeStop`, `remainingMsAtStop`, `activeAtStop`, `reasonAtStop`.
- `captureDiagnostics.presetSettings` (preset, duration, interval, keywords, log/watch paths, proc filter) and `captureDiagnostics.settings` (low power, alerts, page visible, active view at start).
- `captureDiagnostics.controlSignalChecklist`: the control run below, with the same preset/duration/interval/low-power echoed in `sameSettings`.
- Captures created without a diagnostics context report `captureDiagnostics.recorded: false` and `signalOutcome: not_recorded` rather than inventing zeros.

### Control-signal test (same settings, diagnostic only)
Run this before concluding a quiet capture means the target signal never changed. Parked, same preset/duration/interval/low-power as the capture under test:

1. Start the capture and note the start time.
2. Hazard lights ON for about 5 seconds, then OFF; repeat once. Expected control interface: `light` (`de.bmw.body.Light`, `StatusFunctionsIndicators`).
3. Open and close the driver door once. No door interface is subscribed; expected evidence is comfort-log append and/or `vehicleCondition` change only.
4. Driver window down then up once, only if safe and dry. No window interface is subscribed; expected evidence is log/condition change only, not a window signal.
5. Do not move any seat and do not use seat controls during the control run.
6. Stop the capture and compare `captureDiagnostics.counters.totals.rawNotifications`, `rawValueChanges`, and `eventSummary.decodedChangeEvents` against the quiet capture.

Interpretation: control raw notifications with a decoded change while the quiet capture has zero raw notifications means subscriptions work and the target produced no notifications. Zero raw notifications in the control run too means a subscription/window problem, not evidence about the target. Raw notifications with zero decoded changes in both means notifications arrive but stored/decoded values do not change; check `droppedLowPower`/`throttledMinimal` and decoding.

### Dec 23 seat capture evidence (historical, pre-diagnostics)
The Dec 23, 2026 seat capture ran `240s` with `81` events and `0` dropped; the comfort log recorded driver-door-closed, the seat signal stayed `null`, speed was `0`, gear was `P`, and processes/ports were unchanged. That capture predates this diagnostics slice: it did **not** record per-interface subscription status or raw notification counts, so it cannot by itself distinguish "seat interface never notified" from "notifications arrived but were gated or decoded to null". The control-signal test above is how that question gets answered now. No seat movement or write is involved in any of this.

## Offline Spool
- Location: `ctx.dataDir/x7ai-spool` (atomic-ish write via `.tmp` + rename). If `ctx.dataDir` is unavailable or unwritable, falls back to in-memory spool with a note.
- Caps: `2 MB` total / `50` reports max; oldest reports dropped with counter incremented (`dropped`).
- Auto-flush: non-blocking flush (up to 5 reports per poll tick) when the relay becomes reachable.

## Read-Only DTC Fault Scanner (`uds-dtc.js`)
- Adapted from MIT-licensed `cauliflowermossgrape/idrive7-apps` (`kit/runtime/diag.js`, `ecus.js`, attribution header included).
- Strict allowlist: **ONLY** functional `0xDF` UDS `0x19 0x02 0x0C` (`readDTCInformation` / `reportDTCByStatusMask` mask `0x0C`). Rejects `0x14` (clear DTC), `0x10`, `0x27`, `0x2E`, `0x22`, physical targets, other sub-functions, and other masks **before** reaching transport.
- Collection: idle `4s`, first-reply grace `+2s`, hard cap `25s`, `0x7F 19 78` response-pending extension (`10s`), busy retry (`TEMPORARILY_NOT_ACCEPTED` / `BUSY`), foreign frame filter matching only `59 02` or `7F 19`.
- Guards: mandatory sleep guard (`VehicleCondition` states `1..3` block sending with visible reason), in-flight guard (no concurrent scans), lazy proxy init on manual tap only (**zero idle cost**, no auto-scan on panel open).
- Local-only reporting: writes terminal `sys>` line and action log entry (no unsolicited relay upload).

## Safety Tiers
- **Tier 0 (Car app)**: read-only SOME/IP watches, `/proc` & `/sys` stats, allowlisted discovery, capture diffs.
- **Tier 1 (Car app, guarded)**: read-only UDS `0x22 F442` (12V voltage) via `InternalTasu`; sleep-guarded, `>= 30s` poll.
- **Tier 2 (Blocked in car app)**: no DTC clears (`0x14`), no writes (`0x2E`/`0x27`/`0x10`), no seat movement methods, no arbitrary shell.
- **Tier 3 (ENET laptop only)**: coding/FA changes require laptop ENET, full backup, approval, and rollback plan.

## Coding Catalog Note
`~/workspace/bmw-ai/x7-coding-guidelines.md` was not present during this build, so `CODING_CATALOG` uses a predetermined generic BMW X7 (G07) read-only reference list (all `unknown/not read`).

## Car Test Steps (v0.6.12)
1. Store Settings Check now, update X7 AI to `0.6.12` (root helper `0.1.7` required, relay v51), open it: Terminal is the default view with live CPU stats on the left and transcript newest at bottom. One daylight photo.
2. Confirm the 3-item rail (**Terminal**, **Messages**, **More**) with one Live pill; no Home/Feed/Dash, no Music, no header clock. More shows the diagnostics footer line.
3. Messages stays read-only with reaction badges (first open may take a moment: lazy module load); More opens Stats/Signals/Capture/Faults/Coding/Settings; Back from tools returns to More, Back from More/Messages returns to Terminal.
4. Relay commands still execute (say/probe/discover) against relay v51 signed queue; an unsigned or tampered item is dropped with a Terminal sys line, not executed.

## Local Tests
```sh
node --check main.js
node --check diagnostics-state.js
node --check text-layout.js
node --check bg-theme.js
node --check signals-engine.js
node --check uds-v12.js
node --check uds-dtc.js
node --check spool-alerts.js
node --check panels-ui.js
node --check root-client.js
node --check ../matusov-x7-ai-root/root-helper.js
node test/x7ai.test.js
node test/root-helper.test.js
```
