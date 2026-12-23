# X7 AI (`matusov_x7_ai`) v0.4.0

Read-only terminal bridge, live SOME/IP telemetry signals, discovery, event capture, health alerts, offline spool, faults summary, and read-only coding catalog for BMW iDrive 7 (`mgu-render-id7-touch 1.4.0` + `patches/bmw-messages-kit.patch`).

## What's New in 0.4.0
- **Expanded read-only SOME/IP manifest**: exact interface/field/mode/`_instances`/`_methods`/`_broadcasts` copied from car-installed **AlexCluster+ (`id7_cockpit_plus` 0.9.84)** plus read-only **X7 Seats** status fields only. No write (`w`) modes, no seat movement methods, no DTC UDS writes.
- **Signals engine (`signals-engine.js`)**: fixes speed scale bug (`raw * 0.015625` km/h), adds RPM, 12V SoC, engine/gearbox/ambient/cabin temps, TPMS 4 corners, pedal, torque, boost, g-force, drive mode, KombiIF range/odo/trip/avg, HVAC setpoints, call state, media/nav/seat/light summaries, raw truncation for unknown fields (never guessed), and 240KB snapshot cap trimming raw first.
- **12V battery voltage (`uds-v12.js`)**: read-only UDS `0x22 F442` via `InternalTasu` (DME `0x12`, fallback SME `0x07`, fallback OBD `0x01 0x42`), strictly sleep-guarded via `VehicleCondition`, throttled to `>= 30s`, active only when Signals/Faults open, capture `battery` preset running, or probe requested.
- **Health alerts & offline spool (`spool-alerts.js`)**: threshold alerts with 5m cooldown (`12V SoC <55%`, `12V V <11.7V`, `disk >92%`, high load, `thermal >=85C`, WiFi lease lost) and `2MB / 50 reports` offline spool (atomic-ish disk write in `ctx.dataDir/x7ai-spool` or memory fallback with auto-flush on relay reachable).
- **7-panel Messages-style UI (`panels-ui.js`)**: flush-left 88px rail with `Terminal`, `Stats`, `Signals`, `Capture`, `Faults`, `Coding`, and `Settings` (sized for both `1600x520` and `1600x600`).
- **Capture presets**: adds `battery`, `trip`, and `wifi474` alias for `wifi`.
- **Async chunked discovery search**: `searchNameInRootsAsync` / `searchContentInRootsAsync` yield via `setTimeout` slices so UI stays responsive.

## Views (v0.4.0)
| Nav | View | Purpose |
|---|---|---|
| **Terminal** | `terminal` | Primary view with compact Stats summary sidebar (CPU/RAM bars, queue, signals, last cmd) and scrolling read-only log. |
| **Stats** | `status` | Live computer stats (CPU, RAM, disk cached 30s, network rates, uptime, thermal, relay, capture, mini vehicle signals). |
| **Signals** | `signals` | Scrollable grouped live cards: Electrical (12V V/SoC), Powertrain (speed fixed, RPM, torque, pedal, gear, drive mode, boost/g), Temps, Fuel/Trip, TPMS 4 corners, HVAC, Doors/Condition, Media/Nav/Call, Seats (read-only raw). Shows stale age; missing = `—`. |
| **Capture** | `capture` | Preset buttons (`seat`, `wifi`, `faults`, `battery`, `trip`, `all`), start/stop button, running state, event/dropped counts, last events, and **Offline Spool** status below. |
| **Faults** | `faults` | Honest `"No fault fields yet, DTC Phase 2"` notice (no DTC UDS in 0.4.0), recent fault-keyword log lines from capture cache, 12V/disk/load/thermal health summary, active alerts, and last scan summary. |
| **Coding** | `coding` | Read-only predetermined G07 coding catalog (`unknown/not read`), safety banner: **"ENET laptop only, backup+approval+rollback, never car app write"**. Zero write buttons. |
| **Settings** | `settings` | Background Default/Color wheel, darkness/blur sliders, LAN host selector, 8-digit pairing keypad, spool status, **Alerts: ON/OFF** toggle, version `0.4.0` + safety tiers. |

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

## Safety Tiers
- **Tier 0 (Car app)**: read-only SOME/IP watches, `/proc` & `/sys` stats, allowlisted discovery, capture diffs.
- **Tier 1 (Car app, guarded)**: read-only UDS `0x22 F442` (12V voltage) via `InternalTasu`; sleep-guarded, `>= 30s` poll.
- **Tier 2 (Blocked in car app)**: no DTC clears (`0x14`), no writes (`0x2E`/`0x27`/`0x10`), no seat movement methods, no arbitrary shell.
- **Tier 3 (ENET laptop only)**: coding/FA changes require laptop ENET, full backup, approval, and rollback plan.

## Coding Catalog Note
`~/workspace/bmw-ai/x7-coding-guidelines.md` was not present during this build, so `CODING_CATALOG` uses a predetermined generic BMW X7 (G07) read-only reference list (all `unknown/not read`).

## Car Test Steps
1. Verify app installs cleanly (if any interface is rejected by unit catalog, check `someip-interfaces.json` and report missing interface).
2. Open **Terminal**: confirm version `0.4.0`, pairing/Live pill, and 7-item left rail fits cleanly under status bar.
3. Open **Signals**: confirm speed matches cluster (now `x0.015625`), RPM/temps/SoC/TPMS/HVAC/Media/Seats populate or show `—`, and check 12V V (or honest reason if TASU unavailable or contending with AlexCluster+).
4. Open **Capture**: test `battery` and `trip` presets; verify event count increases and **Offline Spool** shows mode/count/size.
5. Disconnect relay briefly, trigger a `probe`, confirm report spools instead of blocking UI, then reconnect and verify auto-flush.
6. Open **Faults**: confirm `"No fault fields yet, DTC Phase 2"`, health rows, and alert state render cleanly.
7. Open **Coding**: confirm banner `"ENET laptop only, backup+approval+rollback, never car app write"` and zero write buttons.
8. Open **Settings**: toggle **Alerts: ON/OFF**, verify Spool status row and `0.4.0`.

## Local Tests
```sh
node --check main.js
node --check bg-theme.js
node --check signals-engine.js
node --check uds-v12.js
node --check spool-alerts.js
node --check panels-ui.js
node test/x7ai.test.js
```
