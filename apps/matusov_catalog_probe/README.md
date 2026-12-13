# Catalog Probe

Read-only diagnostic MGU app for iDrive 7, version 0.1.4. Reads
`/etc/oap/someip/someip-interfaces.json` on the head unit and lists
interface names matching message, sms, telephony, phone, notification,
carplay, bluetooth, communication, office, or map, with attributes,
methods, events, and instances.

On-screen debugging (0.1.0 was a black screen): page 1 is always a DEBUG
page showing version, step reached (entry, initialized, ui, entry-reg,
ui-open, stat, read, parse, matches), catalog path, file size, total
interfaces, match count, timestamp, and any error code/message/stack
(ASCII, truncated). The status line on every page shows version and step.
Results follow the debug page; Prev/Next page through both, 8 lines per
page. All exceptions, including uncaught ones, render the debug page
instead of a black screen, and the static screen text carries the
version if JS never renders. If it stops on the DEBUG page, photograph
that page.

No internet, no writes, no vehicle signals declared beyond the proven
starter manifest. Based on the daniel_hello starter structure and the
mgu-ethanol catalog reading pattern. Uninstall after use.

Test off car: `node test/probe_logic.test.js`, `node tools/check.js`,
`node tools/sim.js` (add `PROBE_SIM_FAIL=1` for the missing-file page).
Regenerate screens: `node tools/gen_rhmi.js` (note: regenerates ID8
folder too; delete it again, this app is ID7 only).
