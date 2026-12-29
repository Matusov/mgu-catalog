# X7 AI Root Helper (`matusov-x7-ai-root`) v0.1.7

On-demand, read-only root helper for **X7 AI** (`matusov_x7_ai`).

## Architecture
- **Activation**: systemd socket activation (`Accept=yes`, `MaxConnections=1`) on `/run/matusov-x7-ai-root/ctl.sock`.
- **Idle footprint**: no background daemon, no timer, no network listeners.
- **Process model**: one connection, one strict JSON request line (max 8192 bytes), one JSON response line (target <220 KB), exit.
- **Install path**: `/var/opt/matusov-x7-ai-root/current/root-helper.js` (requires `mgu-deploy 0.7.11`).
- **Runtime compatibility**: Node 8 compatible JavaScript, no native binaries, no `install.sh`.

## Security Controls
- **Socket permissions**: `SocketMode=0660`, `SocketGroup=tm_oap_app`, `DirectoryMode=0755`, `RemoveOnStop=yes`.
- **Caller check**: systemd instance argument `%i` last dash segment must equal the app UID (registry, fallback `12274`). Car evidence Dec 23 2026: this head unit's instance had no dash segment at all (stock systemd gives `<n>-<pid>-<uid>`), so a token fallback also applies: the app creates a random token at `oap_<uid>/data/root-helper-token` (mode 0600, app-owned) and presents it per request; the app/data dirs may be MainApp uid 12201 mode 0750; helper trusts dirs owned by 12201/root/app uid and not world-writable, requires token file app uid, exactly mode 0600, non-symlink, constant-time compare. Instance errors carry a redacted shape (length/character classes) for diagnosis.
- **Service hardening**: `User=root`, `NoNewPrivileges=yes`, `TimeoutStopSec=5`, `LimitCORE=1`, `CollectMode=inactive-or-failed`, `RequiresMountsFor=/var/opt`. No `[Install]` and no `Restart=`.
- **Operation allowlist**: strictly `root_probe`, `root_scan`, `fs_list`, `fs_read`, `fs_search`, `log_tail`, `saved_log_search`, `saved_log_download`, `file_download`.
- **No vehicle mutations**: zero vehicle file writes, deletes, process kills, service restarts, package installs, coding writes, DTC clears, or network calls. The only writes are bounded tmpfs state in the socket dir (`/run/matusov-x7-ai-root/file-download.{lock,rate}.json`: one active binary transfer, 30 chunks/min, 120s stale lock) and journal audit lines (op/result/path/offset/bytes/hash prefix, never contents or tokens).
- **Exec allowlist**: prefers `/proc` and `fs` parsing. Only `/bin/df -kP` and `/usr/bin/systemctl list-units --no-pager --plain --no-legend` are permitted via `execFile` (`shell: false`, 3s timeout, capped output buffer).
- **Path & secret protection**: absolute paths only, NUL rejected, `realpath` checked, sensitive segments/extensions denied (`shadow`, `passwd`, `.ssh`, `id_rsa`, `*.pem`, `*.key`, `*.p12`, `token`, `secret`, `password`, `credential`, `keystore`, `keyring`, `gnupg`, `wpa_supplicant`/Wi-Fi `psk`, `connman`, `CodingHMAC`, `CodingHWPKey`, `pair_code`, `x7_token`, `authorized_keys`) and whole subtrees denied for every path op (`/proc`, `/sys`, `/dev`, `/root`, `/var/sys/sf`, `/etc/ssl/private`, secrets/connman dirs; `root_scan` still reads `/proc` internally for its fixed sections). Reads open `O_RDONLY|O_NOFOLLOW|O_NONBLOCK` where supported and `fstat` must show a regular file. VINs, bearer tokens, secrets, and long hex/base64 values are redacted. Binary files return metadata only.

## Operations
- `root_probe`: identity (`uid`/`gid`/`pid`/`hostname`/`kernel`/`uptime`/version), caller UID, load/memory/disk summary, and capability list.
- `root_scan`: bounded read-only system bundle (each section `{ ok, data/error, truncated }`):
  - `identity` (load, memory, `/` and `/var/opt` disk)
  - `processes` (top 120 by RSS, 250ms CPU sample on top candidates)
  - `oapMapping` (`/var/opt/public/oap/oap_<uid>`, explicitly includes `12242` and `12243`, joined with process counts)
  - `storeInstalled` (`/var/opt/mgu-store`, `/var/opt/mgu-deploy`, `/var/opt/public/oap`, `/var/opt/*/current/component.json`)
  - `services` (systemd unit files + optional `systemctl list-units`)
  - `ports` (`/proc/net/{tcp,tcp6,udp,udp6}` listening sockets mapped to PIDs via `/proc/*/fd`)
  - `fsRoots` (depth-1 summaries for `/`, `/var/opt`, `/run`, `/etc/oap`)
  - `logs` (recent log metadata + capped 8KB redacted tails for helper/store/deploy logs)
  - `vsomeip` (`/etc/oap/someip/someip-interfaces.json` metadata/interface list + `/etc/vsomeip*`)
  - `discoveryMeta` (comfort/seat/coding/fault keyword metadata matches)
- `fs_list`, `fs_read`, `fs_search`, `log_tail`: strict bounded helpers (list 300, read 32 KB, search visited 8000 / matches 100 / file 65536, log tail 32 KB).

- `saved_log_search`, `saved_log_download`: exact `/var/opt/mgu-updater/logs/*.txt.gz` only, regular non-symlink gzip, compressed cap 2 MB. Search streams decompression capped at 8 MB. Download returns one base64 chunk capped at 32 KiB with whole-file and chunk SHA-256; relay reassembles and verifies on the Mac.

- `file_download` (relay `root_file_download`): constrained binary read, one base64 chunk (<=32 KiB) per request, file cap 8 MiB. Allowed roots only: `/var/opt/cockpit-fullview/logs`, `/var/opt/mgu-updater/logs`, and the caller's own `/var/opt/public/oap/oap_<uid>/data` (credential-denied names inside, e.g. `root-helper-token`, stay denied). `realpath` must stay in root; final symlink not followed at open; `fstat` regular file. Chunk 0 returns `identity {dev,ino,size,mtimeMs}` and whole-file `sha256` (`sha256Verified:true`); `offset>0` must present matching `expectedIdentity` + `expectedSha256`, middle chunks return the expected hash unverified, and the final chunk re-hashes the whole file and fails on any identity/hash change before returning bytes. Relay v50 reassembles under its config `file-downloads/`, enforces one binary transfer at a time plus enqueue rate, and audits enqueue/chunk/complete. Relay commands are HMAC-signed (see relay.py / root-client.js `verifyRelayCommand` contract); the app must verify before acting.
