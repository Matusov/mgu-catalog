# X7 AI (`matusov_x7_ai`) v0.1.0

Phase 1 read-only terminal bridge for BMW iDrive 7 (`mgu-render-id7-touch 1.4.0` + `patches/bmw-messages-kit.patch`).

## Scope & Safety
- **Read-only**: no keyboard, no seat/climate/door actions, no vehicle write methods declared or called.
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
   - The app calls `GET http://192.168.1.177:8791/x7pair` with header `X-Pair-Code: <PAIR_CODE>`.
   - On failure (`403`), the keypad stays open and shows `Wrong code`.
   - On success, `pairCode` is cleared, the keypad closes, and `x7_token` + `public_url` are saved.
5. Once paired, the app polls every `3s` at `{publicUrl}/x7poll?since=<LAST_ID>&v=0.1.0`, falling back to LAN `http://192.168.1.177:8791`.

## Relay v22 Command Examples (Placeholders Only)
Set shell variables locally before running:
```sh
export X7_RELAY="http://192.168.1.177:8791"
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

Poll queue manually:
```sh
curl -sS -H "Authorization: Bearer $X7_TOKEN" \
  "$X7_RELAY/x7poll?since=0&v=0.1.0"
```

Disable / re-enable kill switch on Mac mini:
```sh
touch ~/.config/bmw-msg-relay/x7_disabled   # disable (/x7* -> 503)
rm    ~/.config/bmw-msg-relay/x7_disabled   # re-enable
```

## Signals (All `_optional`, Read-Only)
| Key | Interface | Field(s) | Status in catalog clone |
|---|---|---|---|
| `speed` | `de.bmw.infotainment.vehicle.Vehicle2` | `statusCarSpeed2` | Verified (`matusov_seats`, `matusov_hello_probe`) |
| `gear` | `de.bmw.infrastructure.VehicleInformation` | `statusGearboxDrive`, `DataPowerTrain2` | Verified (`matusov_seats`) |
| `gps` | `de.bmw.infotainment.navigation.positioning.Positioning` | `currentLocation` | Verified (`alexcluster-plus.patch`) |
| `gpsCan` | `de.bmw.infotainment.GPSData` | `GPSPositionCAN` | Verified (`alexcluster-plus.patch`) |
| `rpm` | `de.bmw.infotainment.vehicle.CDS` | `statusEngineSpeed2` | Optional (verify namespace/scale on-car) |
| `temps` | `de.bmw.infotainment.vehicle.CDS` | `statusEngineTemperature` | Optional (verify namespace/scale on-car) |
| `battery` | `de.bmw.infotainment.vehicle.CDS` | `statusBattery2` | Optional (verify namespace/scale on-car) |
| `tpms` | `de.bmw.infotainment.vehicle.CDS` | `statusTyrePressure` | Optional (verify namespace/scale on-car) |
| `rangeOdo` | `de.bmw.infotainment.kombi.KombiIF` | `statusRangeTankStatus` | Optional (verify namespace/scale on-car) |
| `ambient` | `de.bmw.infotainment.vehicle.EnvironmentalInformation` | `ExteriorTemperature` | Optional (verify namespace/scale on-car) |

Unknown or invalid sentinel values stay `null` in snapshots and are listed under `missing`.

## Local Tests
```sh
node --check main.js
node test/x7ai.test.js
```
