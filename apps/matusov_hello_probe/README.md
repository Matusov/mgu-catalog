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

v3.0.0 Dec 14, 2026: v2 matched member names, ~800 interfaces / 46 pages
in car. v3 matches interface name only with tight terms, grouped
MESSAGES / CARPLAY / NOTIFICATIONS / PHONE / OTHER, summary first page,
big type, relevant members only, full match names logged.

v4.0.0 Dec 14, 2026: Alex rejected paging. All matches on ONE 1200x520
page, two columns (MESSAGES+CARPLAY | PHONE+NOTIFICATIONS+OTHER), smaller
text, middle-truncated names preserving suffix, inst + relevant members
per entry, single OK button, no PREV/NEXT. One photo captures everything.

v5.0.0 Dec 15, 2026: v4 photo received (689 interfaces, 16 matches).
Alex: messages only, one or two detail pages, straight to testing actual
texts, show in app before cluster. Page 1: LIVE TEST read-only
EWSMessageService.getAllMessages() (instance MessageService_1) result,
plus full messaging.Message members. Page 2: EWSMessageService and both
EwsMessageForwarder interfaces, full members with kind/access/type/params
as the catalog holds them; full raw JSON logged. Manifest declares only
getAllMessages: prebuilt catalog packages get no fit_to_unit on the car,
so declaring fields with unknown getter/notifier access (recentSMSRecipients,
ewsMessage) or the truncated query method name could refuse install.
NEXT PAGE toggles pages, RETRY LIVE reruns the call. No writes ever.

v6.0.0 Dec 15, 2026: v5 photos received. EWS getAllMessages FAILED
service unavailable in 99ms. messaging.Message inst=1 members=9:
outboxState [G1 N32769 S17], recentEMailRecipients [G2 N32770 S18],
recentSMSRecipients [G3 N32771 S19], deleteMessages 7, markMessagesRead
5, queryAbort 9, queryMessages 6 reliable, sendMessage 8,
messageChangeEvent 32772. EWS members confirmed; forwarders NOT FOUND
under v5 lookup names, secondary. v6 declares queryMessages,
messageChangeEvent broadcast, and the three fields rs (getter and
notifier ids proven in v5 photo), calls queryMessages read only
({} first, maxCount/limit fallbacks only on argument shaped failure),
watches recentSMSRecipients, listens messageChangeEvent and requeries,
shows sender/body/time if returned else exact error/shape. Page 2 raw
messaging.Message def, messagingtypes interfaces, EWS availability.
No send/delete/mark read, no cluster, no radio art.

v7.0.0 Dec 15, 2026: v6 photos received. Provider available, fields
empty, queryMessages({}) FAILED Object contains 0 members when 5
expected, {maxCount:20} and {limit:20} FAILED 1 member when 5 expected.
So queryMessages takes a 5 member struct. v7 reads the method input
spec at runtime from the app generated SOME/IP config, else the master
catalog, displays it compactly on page 2, builds the argument with
read only defaults by field name and type (count like 20, others
0/false/empty/list), tries spec, count=0, and type=1 variants only on
failure, shows sender/body/time or exact errors. Icon fix: catalog
entry now carries icon (raw repo icon.png URL) and iconSha256, the package already contained the icon but
the Store list had none to show.
