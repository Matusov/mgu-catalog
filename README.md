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

- Hyperionism/idrive7-cockpit-plus (Cockpit+, full screen cluster map).
  First priority: its cluster-render, waze-on-cluster and Maps on cluster
  versions win, per the author's single source warning for those ids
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
Exception: cluster-render, waze-on-cluster and robertn_waze_cluster are carried
here at Cockpit+ versions so this catalog is the single source for them.

Repo-tree-only sources are built or packed by the generator and hosted on
this repo's `catalog` release: DanielZagaynov/idrive-apps (unit source
packages plus its AirPlay tool), clucraft/jellyfin-idrive (Drivefin),
markoni1408/mgu-e39-m5-cluster and mgu-homeassistant, the adam_* apps from
pinguinooo/idrive7-apps, and eroobeeroo/idrive7-apps. Script-build apps are
built with each upstream's own App Kit build script; the oap-sdk module is
left out of the package, so the head unit generates it from its donor as
mgu-store's publishing docs describe.

Not included: Zakh294/bmw-sugar-apps (its build step reads the head unit's
interface catalog, so an off-car build would ship degraded), benspa900/
mon-vitals-idrive7 (experimental cluster-render), and pinguinooo's
jap_ridetube fork (same id as JustAnotherPU/ridetube). Add those
repositories directly in the car, by branch, if you want them.

## Maintenance

A GitHub Actions workflow rebuilds the catalog daily from upstream, commits
`catalog.json` when it changes, updates `STATUS.md`, and refreshes the `catalog`
release. If any upstream feed cannot be fetched, the run fails and the previous
catalog stays published. A stale date in `STATUS.md` means the refresh is broken.

To add a new upstream source, add it to `sources.json` in priority order.

## Fast publish (own apps, skip Refresh)

For first-party apps/tools, publish from the Mac mini without the full
Actions Refresh (which stays daily for upstream feeds):

```sh
cd ~/mgu-catalog
python3 fast_publish.py --id matusov_x7_ai --dry-run   # plan only
python3 fast_publish.py --id matusov_x7_ai --id matusov_x7_ai_root
```

It builds only the named local component(s), patches the live catalog
release, uploads only changed artifacts/icons and verifies size/sha256,
pushes a dated backup branch first, commits source + `catalog.json` to
`main` (no `STATUS.md`), uploads `catalog.json` last, and syncs the LAN
catalog. Same id+version with different bytes is refused unless
`--allow-replace-version` is passed (asset replacement is not atomic;
bump the version instead). Generic mode:
`--entry entry.json --artifact dist/<id>@<version>.tgz [--icon dist/<id>.png]`.

## Provenance and licensing

This repo is only a list. Every app and tool belongs to its author and keeps its
own license; catalog entries link to the authors' own release assets, except the
repo-tree components noted above, which are built or packed from upstream
source so the Store can install them. Nothing here is affiliated with or
supported by BMW AG. Some apps can modify head-unit or vehicle data: read each
app's documentation before installing.
