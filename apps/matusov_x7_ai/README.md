# X7 AI (`matusov_x7_ai`) v0.6.5

Read-only terminal bridge, low-power live SOME/IP telemetry signals, discovery, event capture, health alerts, offline spool, faults summary, read-only coding catalog, and on-demand read-only root helper client for BMW iDrive 7 (`mgu-render-id7-touch 1.4.0` + `matusov-x7-ai-root 0.1.6` + `patches/bmw-messages-kit.patch`).

## What's New in 0.6.5
- **Tapback picker (Messages view)**: tap a text/caption bubble (or the heart on a photo) for the six standard tapbacks plus Remove, showing sender + snippet + time. Disabled with "Reactions not enabled yet" until the relay payload reports the tapback bridge healthy AND the message carries exact chat GUID + message GUID + part index. POSTs `/tapback` `{chatGuid, messageGuid, partIndex, kind, idempotencyKey}` only then; no optimistic badge, badge appears when the relay payload shows it back.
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

## Views (v0.4.6)
| Nav | View | Purpose |
|---|---|---|
| **Terminal** | `terminal` | Primary view with compact Stats summary sidebar (CPU/RAM bars, LP ON/OFF badge, queue, signals, last cmd) and scrolling read-only log (shows `LP 15s/60s latency` tradeoff when Low Power is ON). |
| **Stats** | `status` | Live computer stats (CPU, RAM, disk cached 120s, network rates, uptime, thermal, relay, capture). 2s foreground only; no signal decode in stats tick. |
| **Signals** | `signals` | Scrollable grouped live cards: Electrical (12V V/SoC), Powertrain (speed fixed, RPM, torque, pedal, gear, drive mode, boost/g), Temps, Fuel/Trip, TPMS 4 corners, HVAC, Doors/Condition, Media/Nav/Call, Seats (read-only raw). Shows LP active/paused state and stale age; missing = `—`. |
| **Capture** | `capture` | Preset buttons (`seat`, `wifi`, `faults`, `battery`, `trip`, `all`), start/stop button, running state, event/dropped counts, last events, and **Offline Spool** status below. |
| **Faults** | `faults` | Manual **Scan Faults** button (`uds-dtc.js`, read-only functional `0xDF` UDS `19 02 0C` adapted from MIT `cauliflowermossgrape/idrive7-apps`), cached scrollable DTC list (ECU addr/name, code, status label, timestamp, count), sleep guard, in-flight guard, zero idle cost, no auto-scan on open, **no clear button** (`0x14` excluded), plus compact health summary and active alerts. Results logged locally + terminal `sys>` line + action log. |
| **Coding** | `coding` | Selectable predetermined G07 coding catalog (`unknown/not read`), preview detail pane, **Prepare Request** button creating a local request record (`prepared, ENET approval required, not applied`, persisted in settings, terminal `sys>` line + action log). Safety banner: **"ENET laptop only, backup+approval+rollback, never car app write"**. Zero write buttons, zero UDS writes. |
| **Settings** | `settings` | Background Default/Color wheel, darkness/blur sliders, LAN host selector, 8-digit pairing keypad, spool status, **Root helper** (`on-demand` / `OK uid0` / error), **Alerts: ON/OFF** toggle, **Low Power: ON/OFF** toggle (default ON), version `0.4.6` + safety tiers. |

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

## Car Test Steps
1. Verify app installs cleanly (if any interface is rejected by unit catalog, check `someip-interfaces.json` and report missing interface).
2. Open **Terminal**: confirm version `0.4.1`, `LP ON` badge in sidebar, `LP 15s/60s latency` in header, pairing/Live pill, and 7-item left rail fits cleanly under status bar.
3. Open **Signals**: confirm speed matches cluster (now `x0.015625`), RPM/temps/SoC/TPMS/HVAC/Media/Seats populate or show `—`, and check 12V V (or honest reason if TASU unavailable or contending with AlexCluster+).
4. Open **Capture**: test `battery` and `trip` presets; verify event count increases and **Offline Spool** shows mode/count/size.
5. Disconnect relay briefly, trigger a `probe`, confirm report spools instead of blocking UI, then reconnect and verify auto-flush.
6. Open **Faults**: verify no auto-scan occurs on open, tap **Scan Faults** (or verify sleep guard blocks cleanly when locked), check cached results list/no-faults message, and confirm **no clear button**.
7. Open **Coding**: confirm banner `"ENET laptop only, backup+approval+rollback, never car app write"`, tap an option to inspect Preview Detail, tap **Prepare Request**, verify local status `"prepared, ENET approval required, not applied"`, and confirm zero write buttons.
8. Open **Settings**: toggle **Alerts: ON/OFF** and **Low Power: ON/OFF** (default ON), verify Spool status row and `0.4.1`.

## Local Tests
```sh
node --check main.js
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
