# Catalog Probe

Read-only diagnostic MGU app for iDrive 7. Reads
`/etc/oap/someip/someip-interfaces.json` on the head unit and lists
interface names matching message, sms, telephony, phone, notification,
carplay, bluetooth, communication, office, or map, with attributes,
methods, events, and instances. Paged with Prev/Next, 8 lines per page.

No internet, no writes, no vehicle signals declared. Based on the
daniel_hello starter structure and the mgu-ethanol catalog reading
pattern. Uninstall after use.

Test off car: `node test/probe_logic.test.js`
Regenerate screens: `node tools/gen_rhmi.js` (note: regenerates ID8
folder too; delete it again, this app is ID7 only).
