# mgu-catalog

One aggregated [MGU Store](https://github.com/robertnisipeanu/mgu-store) source for
iDrive 7 head units, listing apps and tools from community sources that are not
part of the Store's defaults. Add this one source in the car instead of adding
each upstream repository by hand.

## Add it in the car

In MGU Store: Settings -> Add source -> type `Matusov/mgu-catalog` -> pick
**Releases**. The Store reads `catalog.json` from this repo's `catalog` release.

Alternatively add the catalog address directly:
`raw.githubusercontent.com/Matusov/mgu-catalog/main/catalog.json`

## What is in it

`generate.py` merges the upstream catalogs listed in `sources.json`, in priority
order (direct upstream first, aggregators last; first occurrence of an id wins):

- JustAnotherPU/mgu-apps, ridetube, ridewatch, moonride, waze-hud
- ALMSTRA/idv7lol
- dwz365365/id7f
- Paget96/Paget96-Garage (upstream catalog is currently behind its release tags)
- tiraUnderCode23/AQ_MGU, a community aggregator with pinned snapshots, filtered
  and lowest priority
- Noahbg/mgu-apps: apps listed by raw URL pinned to commit; its two tools are
  packed unmodified from the upstream prebuilt folders (checksums verified
  against upstream `component.json`) and hosted on this repo's `catalog` release

Filtered out: iDrive 8 only components, and ids owned by the MGU Store default
sources (mgu-store, idrive7-apps, idrive-apps, car-apps, idrive7-system-monitor),
which are already in the car. `requires` still resolves against those defaults.

Not included, because they publish source code only and build on the head unit
(add those repositories directly in the car, by branch, if you want them):
clucraft/jellyfin-idrive, markoni1408/mgu-e39-m5-cluster,
markoni1408/mgu-homeassistant, pinguinooo/idrive7-apps, Zakh294/bmw-sugar-apps,
eroobeeroo/idrive7-apps, benspa900/mon-vitals-idrive7, DanielZagaynov/idrive-apps.

## Maintenance

A GitHub Actions workflow rebuilds the catalog daily from upstream, commits
`catalog.json` when it changes, updates `STATUS.md`, and refreshes the `catalog`
release. If any upstream feed cannot be fetched, the run fails and the previous
catalog stays published. A stale date in `STATUS.md` means the refresh is broken.

To add a new upstream source, add it to `sources.json` in priority order.

## Provenance and licensing

This repo is only a list. Every app and tool belongs to its author and keeps its
own license; catalog entries link to the authors' own release assets, except the
two Noahbg tools noted above, which are repacked byte-for-byte from upstream
prebuilt files so the Store can install them. Nothing here is affiliated with or
supported by BMW AG. Some apps can modify head-unit or vehicle data: read each
app's documentation before installing.
