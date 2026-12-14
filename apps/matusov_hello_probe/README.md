# Hello Probe

Rebuilt from scratch Dec 13, 2026 after Catalog Probe (matusov_catalog_probe)
showed a blank screen through 0.1.4. New id, new loggingId, new icon, no
reused code or manifest. Built with the proven MGU App Kit script-build path
(same kit as Drivefin / adam_mtrack), not the unit source-package path the
old probe and daniel_hello use.

v1.0.0 static screen rendered in Alex's car Dec 14, 2026.

v2.0.0: read-only scan of `/etc/oap/someip/someip-interfaces.json`, the
pattern used by Alvis1337/mgu-ethanol debug page. Shows interfaces matching
message/messaging/sms/telephony/phone/notification/carplay/communication/
office/messageaccess in the interface or member names, with instances,
fields, methods, events and broadcasts, paged with PREV/NEXT for photos.
No network, no vehicle signals, no writes. Purpose: find whether iDrive
exposes a local text/notification source usable with wireless CarPlay.
Uninstall after testing.
