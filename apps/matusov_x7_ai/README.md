# X7 AI (`matusov_x7_ai`) v0.3.0

Read-only terminal bridge, discovery, allowlisted Node system scan, and event capture tool for BMW iDrive 7 (`mgu-render-id7-touch 1.4.0` + `patches/bmw-messages-kit.patch`).

## Views (v0.3.0)
- **Terminal**: Primary view with a compact **Stats** summary sidebar (mini CPU/RAM bars, queue, signals, last command; tap to open full Stats) and scrolling read-only log.
- **Stats** (`status` view, nav label **Stats**): BMW Messages-style dark glass live computer stats panel refreshing every 2s while visible (no fake controls/buttons, no polling churn when hidden or in Settings). All read-only, degrading gracefully to `n/a` when unavailable:
  - **CPU**: load average 1/5/15, core count, overall CPU % bar, and per-core mini bars grid from `/proc/stat` diffs (first sample shows `warming...` + load).
  - **Memory**: total/used/free + used % bar (`MemAvailable` from `/proc/meminfo`, fallback `os.totalmem`/`freemem`).
  - **Disk**: `/` and `/var/opt` usage bars via allowlisted `df -h` cached for 30s (`runAllowedExec`, fallback `n/a`).
  - **Network**: `wlan0` (home IP), `wlan_bridge` IP, lease IP/gateway/DNS summary, capped interface list, and rx/tx bytes/sec rate diffs from `/proc/net/dev`.
  - **System**: uptime, `/proc` numeric process count, thermal zones (`/sys/class/thermal/thermal_zone*/temp` and `/sys/class/hwmon`, capped), version, relay `Live`/`Offline` host (no token), capture running state, and mini vehicle signals row (speed/gear/GPS present).
  - Color-coded rounded bars shift green (`<60%`) -> amber (`60-84%`) -> red (`>=85%`).
- **Settings**: Default/Color background wheel, darkness/blur sliders, LAN host selector, and 8-digit pairing keypad overlay.

## Scope & Safety
- **Read-only**: no keyboard, no seat/climate/door actions, no vehicle write methods declared or called, no writes except existing settings/log.
- **No arbitrary relay commands**: relay `scan` commands only select an allowlisted profile (`basic` or `full`, default `basic`). Any arbitrary relay text or shell string is ignored.
- **Allowlisted Node scan (`runSystemScan`)**:
  - Identity (`process`, `os`, summarized network interfaces, env key **names only**).
  - Filesystem metadata (depth 2, capped up to 1200 entries in `full` / 800 in `basic` across `/`, `/run`, `/proc`, `/sys/class/net`, `/var/opt/public/oap`, and app cwd). Skips sensitive names (secret/key/token/credential/auth/ssh). No contents read except allowlisted `lease.json` and small version files.
  - Targeted `full` keyword metadata scan (`scan.keywordHits`, depth up to 5, visited cap 15000, entries capped 700, symlinks not followed via `lstat`, skips `/proc`/`/sys`/`/dev` and sensitive names) for `seat`, `coding`, `mgu`, `store`, `wifi`, `wlan`, `carplay`, `log`, `systemd`, `service`, `deploy`, `updater`, `uplink`, `render`, `vsomeip`, `someip` across `/etc/systemd`, `/run/systemd`, `/lib/systemd`, `/var/opt/public/oap`, app cwd, `/etc`, `/run`, `/var`, `/opt`, `/usr`, `/`.
  - Targeted `full` systemd unit metadata scan (`scan.services`, capped 300 unit files from `/lib/systemd`, `/etc/systemd`, `/run/systemd`).
  - `/proc` numeric PIDs (capped up to 400 in `full` / 80 in `basic`, `cmdline` and `Name`/`Uid`/`VmRSS` from `status`, redacted).
  - Network: interfaces, listening `/proc/net/tcp` + `tcp6` ports (capped up to 300 in `full` / 100 in `basic`), `/run/mgu-uplink/lease.json`.
  - Signals: existing read-only snapshot summary.
  - Logs: metadata from capped roots plus log-like files found in `full` keyword traversal (capped 300 in `full` / 100 in `basic`), and redacted tails (up to 8KB) for allowlisted log paths only.
  - `child_process.execFile` allowlist only (`shell: false`, 1500ms timeout, 4KB output cap each): `id`, `uname -a`, `df -h`, `mount`, `ps`, `ip addr`, `ss -tln`, `netstat -tln` (`mount`/`ps`/`ss`/`netstat` in `full`). Missing modules/commands report `unavailable`.
  - Redaction (`redactSecrets`): redacts tokens, keys, passwords, secrets, Authorization/Bearer/Basic, JWTs, PEM blocks, 17-char VINs, long hex, and long base64 while preserving LAN IPs.
  - Bounds: one scan at a time, 10s cooperative timeout guard, target JSON report `<= 240KB` with truncation prioritizing `keywordHits`/`services`/`signals`/`commands` over generic filesystem entries.
- **Separate token**: relay v22 uses `~/.config/bmw-msg-relay/x7_token` (`0600`), isolated from BMW Messages `token`.
- **Kill switch**: create `~/.config/bmw-msg-relay/x7_disabled` to make all `/x7*` endpoints return `503`.
- **Settings schema**: `app.json` uses `"settings": []` (matching `matusov_hello_probe` and `matusov_seats` on the pinned `clucraft/jellyfin-idrive` kit). Pairing uses the in-app **Settings > Pair Code** numeric keypad overlay (stored under `pairCode`, cleared automatically after pairing succeeds).

## Pairing Steps (Home Wi-Fi)
1. Ensure Mac mini relay v22 is running on port `8791` (with `public_url_new` configured if polling remotely over HTTPS).
2. Read the existing 8-digit pairing code on the Mac mini (**do not commit or share it**):
   ```sh
   cat ~/.config/bmw-msg-relay/pair_code
   ```
3. Open **X7 AI** in the car on home Wi-Fi, tap **Settings** in the left nav rail, and tap the **Pair Code** field.
4. Enter the 8 digits on the glass numeric keypad overlay and tap **Pair**:
   - **Pair** is enabled only once all 8 digits are entered.
   - The app tries LAN relay candidates in order (saved/custom `x7_lan_url` first if set, then `http://192.168.1.58:8791`, `http://Alexs-Mac-mini.local:8791`, and legacy `http://192.168.1.177:8791`) calling `GET <candidate>/x7pair` with header `X-Pair-Code: <PAIR_CODE>` (~2.5s timeout each).
   - On failure (`403`), it stops iterating, the keypad stays open, and shows `Wrong code`. On unreachable relay, the error lists all tried URLs.
   - On success, `pairCode` is cleared, the keypad closes, and `x7_token`, `x7_lan_url`, `x7_last_endpoint=lan`, and `public_url` are saved.
   - In **Settings**, tap the **LAN IP** row to cycle through candidate relay hosts and save the selection.
5. Once paired, the app polls every `3s` at `{publicUrl}/x7poll?since=<LAST_ID>&v=0.3.0`, falling back to the saved/default LAN URL `http://192.168.1.58:8791`.

## Discovery Ops (`type: "discover"`, v0.3.0)
Queue item shape: `{id, ts, type: "discover", op: "<op>", params: {...}}`. Every op is independently validated in the app, read-only, cooperatively bounded (20s deadline), redacted with `redactSecrets`, and capped to `<= 240KB` (preserving `data` over `params` echo).

| Op | Params | Behavior |
|---|---|---|
| `list` | `{path, depth 0-6, limit <=1000, offset}` | Sorted entry metadata, paging, sensitive skipped+counted, symlinks not traversed |
| `read` | `{path, offset, maxBytes <=65536}` | Text chunk with paging; binary returns metadata only (`binary:true`); denylist enforced on path and symlink target |
| `search_name` | `{keywords[<=12], path="/", depth 1-8, limit <=700, visitedCap <=20000}` | Literal case-insensitive match (no regex); skips `/proc`, `/sys`, `/dev` unless root is inside them |
| `search_content` | `{keywords[<=12], path, depth 1-8, limit <=200, visitedCap, maxFileBytes <=512KB}` | Literal case-insensitive text search; skips binary/sensitive/large files; redacted snippet `<=240` chars with line number |
| `log_tail` | `{path, maxBytes <=65536, lines <=500}` | Tail redacted; path must be log-like or under `/var/log`, `/run`, `/tmp`, `/var/opt` |
| `proc` | `{keyword?, limit <=600}` | Numeric `/proc` processes (`pid`, `name`, `uid`, `vmRss`, redacted `cmdline`) |
| `proc_detail` | `{pid}` | Status fields, cmdline, stat summary, cgroup, wchan, fd targets (`<=100`), deduped map paths (`<=100`) |
| `ports` | `{limit <=500}` | `tcp`, `tcp6`, `udp`, `udp6` sockets and state summary from `/proc/net/*` |
| `services` | `{keyword?, limit <=600}` | systemd unit metadata from `/lib/systemd`, `/etc/systemd`, `/run/systemd` (depth 4) |
| `interfaces` | `{keyword?}` | `/etc/vsomeip` metadata, interface-name search (`de.bmw`, `someip`, `vsomeip`), manifest signals list |
| `signals` | `{}` | Existing read-only `buildSnapshot` raw + decoded |
| `preset` | `{name: comfort\|seat\|coding\|wifi\|carplay\|store\|system}` | Bundled targeted discovery degrading gracefully when paths are missing |
| `activity` | `{}` | In-memory action log (last 100), identity/uptime/load/mem, capture status, last command/result |
| `capture_start` | `{preset, durationSec 10-1800, intervalMs 500-10000, keywords[<=12], logPaths[<=8], watchPaths[<=16]}` | Starts one in-memory capture, records baseline, auto-stops and POSTs `kind: "capture"` report |
| `capture_stop` | `{}` | Stops active capture and POSTs `kind: "capture"` report |
| `capture_status` | `{}` | Returns running state, elapsed/remaining, event count, dropped count, last 20 events |

### Capture Presets
- **`seat`**: signals + comfort/seat proc filter + comfort log follow + watch `/var/opt/iteriodev-comfort` dir metadata diff.
- **`wifi`**: lease/wifi files + interfaces + ports + uplink/connman/wpa procs + uplink log follow.
- **`faults`**: follows up to 8 recent logs with default fault keywords (`error`, `fault`, `fail`, `denied`, `timeout`, `crash`).
- **`all`**: combines seat + wifi watch paths and up to 8 recent logs.
- **`custom`**: only caller-supplied validated `keywords`, `logPaths`, and `watchPaths`.

Ring buffer caps at `2000` events / `~200KB` (`dropped` counter incremented when trimming oldest); final `capture` report is trimmed to `<= 240KB` keeping counts.

### Discovery & Capture Safety
- Path validation rejects relative paths, `..` segments, NUL bytes, paths `> 256` chars, and denylisted segments/targets: `/etc/shadow` (`/etc/passwd` allowed), `/var/sys/sf`, `CodingHMAC`, `CodingHWPKey`, `.ssh`, `.gnupg`, `id_rsa`, `id_ed25519`, `keystore`, `*.pem`, `*.key`, `*.p12`, `*.pfx`, `pair_code`, `x7_token`, `private_key`, `credential`, `token`, `secret`, `password`, `auth`, `cookie`, `session`.
- Keywords restricted to 2-64 chars `[A-Za-z0-9 _.-/]` with literal case-insensitive matching (no regex).
- No writes outside existing settings/log; no vehicle write methods; no arbitrary shell execution (`child_process.execFile` fixed allowlist only).

## Relay v22+ Command Examples (Placeholders Only)
Set shell variables locally before running:
```sh
export X7_RELAY="http://192.168.1.58:8791"
export X7_TOKEN="<X7_TOKEN_FROM_CFG_x7_token>"
```

Check status:
```sh
curl -sS -H "Authorization: Bearer $X7_TOKEN" "$X7_RELAY/x7status"
```

Push a terminal line (`role`: `you`, `x7`, or `sys`):
```sh
curl -sS -X POST -H "Authorization: Bearer $X7_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"type":"say","role":"x7","text":"hello from Mac mini"}' \
  "$X7_RELAY/x7push"
```

Request a read-only signal snapshot probe:
```sh
curl -sS -X POST -H "Authorization: Bearer $X7_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"type":"probe"}' \
  "$X7_RELAY/x7push"
```

Request a read-only allowlisted Node scan (`profile`: `basic` or `full`, default `basic`):
```sh
curl -sS -X POST -H "Authorization: Bearer $X7_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"type":"scan","profile":"basic"}' \
  "$X7_RELAY/x7push"
```

Request the `seat` discovery preset:
```sh
curl -sS -X POST -H "Authorization: Bearer $X7_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"type":"discover","op":"preset","params":{"name":"seat"}}' \
  "$X7_RELAY/x7push"
```

Start a 5-minute `seat` event capture (auto-stops and uploads `kind: "capture"` report):
```sh
curl -sS -X POST -H "Authorization: Bearer $X7_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"type":"discover","op":"capture_start","params":{"preset":"seat","durationSec":300,"intervalMs":1000}}' \
  "$X7_RELAY/x7push"
```

Poll queue manually:
```sh
curl -sS -X POST -H "Authorization: Bearer $X7_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"type":"discover","op":"capture_stop","params":{}}' \
  "$X7_RELAY/x7push"

curl -sS -H "Authorization: Bearer $X7_TOKEN" \
  "$X7_RELAY/x7poll?since=0&v=0.3.0"
```

Disable / re-enable kill switch on Mac mini:
```sh
touch ~/.config/bmw-msg-relay/x7_disabled   # disable (/x7* -> 503)
rm    ~/.config/bmw-msg-relay/x7_disabled   # re-enable
```

## Signals (Minimal Proven Manifest, All `_optional`, Read-Only)
After `0.1.0` failed install on the 2020 X7 iDrive 7 due to an unavailable `CDS` field, the unproven `CDS`, `KombiIF`, and `EnvironmentalInformation` watches were removed. Only the four car-verified interfaces remain:

| Key | Interface | Field(s) | Status in catalog clone |
|---|---|---|---|
| `speed` | `de.bmw.infotainment.vehicle.Vehicle2` | `statusCarSpeed2` (`rs`) | Verified (`matusov_seats`, `matusov_hello_probe`) |
| `gear` | `de.bmw.infrastructure.VehicleInformation` | `statusGearboxDrive` (`s`), `DataPowerTrain2` (`s`) | Verified (`matusov_seats`) |
| `gps` | `de.bmw.infotainment.navigation.positioning.Positioning` (`_instances: Main_Instance`) | `currentLocation` (`rs`) | Verified (`alexcluster-plus.patch`) |
| `gpsCan` | `de.bmw.infotainment.GPSData` | `GPSPositionCAN` (`rs`) | Verified (`alexcluster-plus.patch`) |

Each read-only `probe` snapshot includes an `available` array (`{key, iface, fields, present}`) so the Mac relay sees which watched signals are actually available on this unit. Unknown or invalid sentinel values stay `null` in snapshots and are listed under `missing`.

## Local Tests
```sh
node --check main.js
node test/x7ai.test.js
```
