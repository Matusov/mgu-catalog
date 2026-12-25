#!/usr/bin/env python3
"""Build the aggregated MGU Store catalog.json.

Merges upstream catalog feeds listed in sources.json (direct upstream first,
aggregators last; first occurrence of an id wins), drops iDrive 8 only
components and ids owned by the MGU Store default sources, and adds
Noahbg/mgu-apps, plus repo-tree sources listed in sources.json: unit
source packages packed as-is, script-build apps built with the upstream
App Kit build script (stub oap-sdk, stripped from the package afterwards;
the head unit generates the real module from its donor, per mgu-store
docs/PUBLISHING.md), and prebuilt tool folders packed into tool kits.
All locally built artifacts go under dist/ for hosting on this repo's
catalog release.

Fails loudly (non-zero exit, nothing written) if any feed cannot be
fetched or the result looks wrong, so a broken refresh never publishes
a shrunken catalog.
"""

import base64
import gzip
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
from urllib.parse import urljoin

ROOT = os.path.dirname(os.path.abspath(__file__))
SELF_REPO = os.environ.get("CATALOG_REPO", "Matusov/mgu-catalog")
MIN_COMPONENTS = 50

KEEP_FIELDS = [
    "id", "kind", "title", "description", "author", "version", "artifact",
    "build", "requires", "optional", "uninstallable", "mguHmi",
    "mguProvides", "mguNeeds", "texts", "highest", "icon", "iconSha256",
]


def fetch_json(url):
    req = urllib.request.Request(url, headers={"User-Agent": "mgu-catalog-generator"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return json.loads(resp.read().decode("utf-8"))


def version_key(v):
    parts = []
    for piece in str(v).split("."):
        digits = "".join(ch for ch in piece if ch.isdigit())
        parts.append(int(digits) if digits else 0)
    return tuple(parts)


def clean_entry(entry, feed_url):
    """Validate one upstream component; return cleaned entry or None."""
    cid = entry.get("id")
    kind = entry.get("kind")
    version = entry.get("version")
    artifact = entry.get("artifact") or {}
    if not cid or kind not in ("app", "tool") or not version:
        return None
    name = artifact.get("name") or ""
    if name not in (f"{cid}@{version}.tgz", f"{cid}@{version}.mgu"):
        print(f"  drop {cid}: artifact name {name!r} does not match id@version")
        return None
    if not artifact.get("url") or not artifact.get("sha256") or not artifact.get("size"):
        print(f"  drop {cid}: artifact missing url/sha256/size")
        return None
    mgu_hmi = entry.get("mguHmi")
    if mgu_hmi and "ID7" not in mgu_hmi:
        return None  # iDrive 8 only; this catalog targets iDrive 7
    out = {k: entry[k] for k in KEEP_FIELDS if k in entry}
    out["artifact"] = {
        "name": name,
        "size": artifact["size"],
        "sha256": artifact["sha256"],
        "url": urljoin(feed_url, artifact["url"]),
    }
    if out.get("icon"):
        out["icon"] = urljoin(feed_url, out["icon"])
    return out


def merge_feeds(sources, exclude_ids):
    merged = {}
    for feed in sources["catalog_feeds"]:
        repo = feed["repo"]
        url = feed.get("url") or f"https://github.com/{repo}/releases/download/catalog/catalog.json"
        print(f"feed {repo}")
        catalog = fetch_json(url)
        components = catalog.get("components")
        if not isinstance(components, list) or not components:
            raise SystemExit(f"feed {repo}: no components in catalog")
        # Within one feed keep the newest version of each id.
        best = {}
        for entry in components:
            cleaned = clean_entry(entry, url)
            if not cleaned:
                continue
            cid = cleaned["id"]
            if cid not in best or version_key(cleaned["version"]) > version_key(best[cid]["version"]):
                best[cid] = cleaned
        added = skipped = 0
        for cid, entry in best.items():
            if cid in exclude_ids or cid in merged:
                skipped += 1
                continue
            merged[cid] = entry
            added += 1
        print(f"  {len(components)} listed, {added} added, {skipped} skipped (duplicate/default)")
    return merged


def pack_tool_kit(prebuilt_dir, component, out_path):
    """Pack a prebuilt tool folder into a tool-kit .tgz.

    Layout (per mgu-store docs/PUBLISHING.md and existing tool kits):
    component.json at the root, payload files under files/, systemd
    units and dropins under units/.
    """
    members = []  # (arcname, data bytes, mode)
    # The head unit requires a sha256 for every payload file in
    # component.json; some upstream repos omit them (clucraft-jellyfin,
    # adam-carlogs-d), so compute and inject them here.
    component = json.loads(json.dumps(component))
    for f in component.get("files", []):
        src = os.path.join(prebuilt_dir, f.get("from") or f["path"])
        with open(src, "rb") as fh:
            data = fh.read()
        digest = hashlib.sha256(data).hexdigest()
        if f.get("sha256") and digest != f["sha256"]:
            raise SystemExit(f"{component['id']}: sha256 mismatch for {f['path']}")
        f["sha256"] = digest
        members.append((f"files/{f['path']}", data, int(f.get("mode", "0644"), 8)))
    members.append(("component.json",
                    (json.dumps(component, indent=2, ensure_ascii=False) + "\n").encode(),
                    0o644))
    for group in ("units", "dropins"):
        for unit in component.get(group, []):
            src_rel = unit.get("from") or f"units/{unit['name']}"
            with open(os.path.join(prebuilt_dir, src_rel), "rb") as fh:
                members.append((f"units/{unit['name']}", fh.read(), 0o644))
    buf = io.BytesIO()
    with gzip.GzipFile(filename="", mode="wb", fileobj=buf, mtime=0) as gz:
        with tarfile.open(fileobj=gz, mode="w", format=tarfile.GNU_FORMAT) as tar:
            for arcname, data, mode in sorted(members):
                info = tarfile.TarInfo(arcname)
                info.size = len(data)
                info.mode = mode
                info.mtime = 0
                info.uid = info.gid = 0
                info.uname = info.gname = ""
                tar.addfile(info, io.BytesIO(data))
    data = buf.getvalue()
    with open(out_path, "wb") as fh:
        fh.write(data)
    return len(data), hashlib.sha256(data).hexdigest()


def add_noahbg(sources, merged):
    repo = sources["noahbg"]["repo"]
    print(f"feed {repo} (repo tree)")
    with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
        clone = os.path.join(tmp, "repo")
        subprocess.run(
            ["git", "clone", "-q", "--depth", "1", f"https://github.com/{repo}.git", clone],
            check=True,
        )
        sha = subprocess.run(
            ["git", "-C", clone, "rev-parse", "HEAD"],
            check=True, capture_output=True, text=True,
        ).stdout.strip()
        with open(os.path.join(clone, "mgu-repo.json")) as fh:
            repo_index = json.load(fh)
        dist = os.path.join(ROOT, "dist")
        os.makedirs(dist, exist_ok=True)
        added = 0
        for comp in repo_index["components"]:
            cid = comp["id"]
            if cid in merged:
                continue
            mgu_hmi = comp.get("mguHmi", ["ID7"])
            if "ID7" not in mgu_hmi:
                continue
            path = comp["path"]
            if comp["kind"] == "app":
                with open(os.path.join(clone, path, "prebuilt", "artifact.json")) as fh:
                    artifact_meta = json.load(fh)
                with open(os.path.join(clone, path, comp.get("manifest", "app.json"))) as fh:
                    manifest = json.load(fh)
                version = artifact_meta["version"]
                name = f"{cid}@{version}.tgz"
                local = os.path.join(clone, path, "prebuilt", name)
                with open(local, "rb") as fh:
                    data = fh.read()
                digest = hashlib.sha256(data).hexdigest()
                if digest != artifact_meta["sha256"]:
                    raise SystemExit(f"{cid}: prebuilt sha256 mismatch")
                entry = {
                    "id": cid,
                    "kind": "app",
                    "title": manifest.get("title", cid),
                    "description": manifest.get("description", ""),
                    "author": "Noahbg",
                    "version": version,
                    "artifact": {
                        "name": name,
                        "size": len(data),
                        "sha256": digest,
                        "url": f"https://raw.githubusercontent.com/{repo}/{sha}/{path}/prebuilt/{name}",
                    },
                    "mguHmi": mgu_hmi,
                }
                if comp.get("requires"):
                    entry["requires"] = comp["requires"]
            else:  # tool: pack the prebuilt folder, host on our catalog release
                prebuilt = os.path.join(clone, path)
                with open(os.path.join(prebuilt, "component.json")) as fh:
                    component = json.load(fh)
                version = component["version"]
                name = f"{cid}@{version}.tgz"
                size, digest = pack_tool_kit(prebuilt, component, os.path.join(dist, name))
                entry = {
                    "id": cid,
                    "kind": "tool",
                    "title": component.get("title", cid),
                    "description": component.get("description", ""),
                    "author": "Noahbg",
                    "version": version,
                    "artifact": {
                        "name": name,
                        "size": size,
                        "sha256": digest,
                        "url": f"https://github.com/{SELF_REPO}/releases/download/catalog/{name}",
                    },
                    "mguHmi": component.get("mguHmi", mgu_hmi),
                }
                for field in ("requires", "optional", "uninstallable"):
                    if field in component:
                        entry[field] = component[field]
            merged[cid] = entry
            added += 1
        print(f"  {added} added (commit {sha[:7]})")


def write_tgz(members, out_path):
    """Deterministic .tgz from [(arcname, data bytes, mode)]."""
    buf = io.BytesIO()
    with gzip.GzipFile(filename="", mode="wb", fileobj=buf, mtime=0) as gz:
        with tarfile.open(fileobj=gz, mode="w", format=tarfile.GNU_FORMAT) as tar:
            for arcname, data, mode in sorted(members):
                info = tarfile.TarInfo(arcname)
                info.size = len(data)
                info.mode = mode
                info.mtime = 0
                info.uid = info.gid = 0
                info.uname = info.gname = ""
                tar.addfile(info, io.BytesIO(data))
    data = buf.getvalue()
    with open(out_path, "wb") as fh:
        fh.write(data)
    return len(data), hashlib.sha256(data).hexdigest()


def pack_folder(folder, out_path):
    """Pack an app folder as a unit source package (files at tar root)."""
    members = []
    for dirpath, dirnames, filenames in os.walk(folder):
        dirnames[:] = [d for d in dirnames if d not in (".git", "__pycache__")]
        for fn in filenames:
            src = os.path.join(dirpath, fn)
            arc = os.path.relpath(src, folder)
            with open(src, "rb") as fh:
                members.append((arc, fh.read(), 0o755 if os.access(src, os.X_OK) else 0o644))
    if not any(a == "mgu-app.json" for a, _, _ in members):
        raise SystemExit(f"{folder}: no mgu-app.json at package root")
    return write_tgz(members, out_path)


def repack_built_app(tgz_path, cid, version, out_path):
    """Validate an App Kit built .tgz and repack without node_modules/oap-sdk.

    The stub SDK used for the CI build must never ship; the head unit
    generates the real oap-sdk module from its donor when the package
    has none (mgu-store docs/PUBLISHING.md, Releases layout).
    """
    members = []
    pkg = None
    with tarfile.open(tgz_path, "r:gz") as tar:
        for m in tar.getmembers():
            if not m.isfile():
                continue
            if "/node_modules/oap-sdk/" in m.name or m.name.endswith("node_modules/oap-sdk"):
                continue
            data = tar.extractfile(m).read()
            members.append((m.name, data, m.mode))
            if m.name == "package/package.json":
                pkg = json.loads(data)
    names = {a for a, _, _ in members}
    if not pkg or pkg.get("name") != cid or pkg.get("version") != version:
        raise SystemExit(f"{cid}: built package.json name/version mismatch: {pkg}")
    for required in ("package/manifest.json", "package/rhmiData/application.json"):
        if required not in names:
            raise SystemExit(f"{cid}: built package missing {required}")
    if any("oap-sdk" in a for a in names):
        raise SystemExit(f"{cid}: oap-sdk still present after strip")
    return write_tgz(members, out_path)


def hosted_entry(cid, kind, title, description, author, version, name, size, digest, extra):
    entry = {
        "id": cid, "kind": kind, "title": title or cid,
        "description": description or "", "author": author,
        "version": version,
        "artifact": {"name": name, "size": size, "sha256": digest,
                     "url": f"https://github.com/{SELF_REPO}/releases/download/catalog/{name}"},
        "mguHmi": ["ID7"],
    }
    entry.update({k: v for k, v in extra.items() if v})
    return entry


def add_repo_tree_sources(sources, merged, exclude_ids):
    """Build/pack repo-tree-only sources configured in sources.json.

    Each config: repo, author, apps (ids built with kit/tools/build.py,
    or "unit" apps packed from their folder), tools (paths with
    component.json). Any failure aborts the whole refresh.
    """
    dist = os.path.join(ROOT, "dist")
    os.makedirs(dist, exist_ok=True)
    for cfg in sources.get("repo_tree_sources", []):
        repo = cfg["repo"]
        author = cfg.get("author", repo.split("/")[0])
        print(f"feed {repo} (repo tree, built/packed)")
        with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
            clone = os.path.join(tmp, "repo")
            subprocess.run(
                ["git", "clone", "-q", "--depth", "1",
                 f"https://github.com/{repo}.git", clone], check=True)
            with open(os.path.join(clone, "mgu-repo.json")) as fh:
                repo_index = json.load(fh)
            apps_cfg = repo_index.get("apps") or {}
            default_requires = apps_cfg.get("requires") or {}
            comps = {c["id"]: c for c in repo_index.get("components", [])}
            added = 0
            # Unit source packages and tools declared in mgu-repo.json,
            # when the config asks for them by id.
            for cid in cfg.get("unit_apps", []):
                if cid in merged or cid in exclude_ids:
                    raise SystemExit(f"{cid}: id collision, refusing to publish")
                comp = comps[cid]
                folder = os.path.join(clone, comp["path"])
                with open(os.path.join(folder, "mgu-app.json")) as fh:
                    manifest = json.load(fh)
                if manifest.get("id") != cid:
                    raise SystemExit(f"{cid}: mgu-app.json id mismatch")
                version = manifest["version"]
                pkg = {}
                pkg_path = os.path.join(folder, manifest.get("tree", "package"), "package.json")
                if os.path.exists(pkg_path):
                    with open(pkg_path) as fh:
                        pkg = json.load(fh)
                name = f"{cid}@{version}.tgz"
                size, digest = pack_folder(folder, os.path.join(dist, name))
                extra = {"build": "unit"}
                if comp.get("requires"):
                    extra["requires"] = comp["requires"]
                if comp.get("needs"):
                    extra["mguNeeds"] = comp["needs"]
                merged[cid] = hosted_entry(
                    cid, "app", comp.get("title") or manifest.get("title"),
                    pkg.get("description", ""), author, version, name, size, digest, extra)
                added += 1
            # Script-build apps: stub SDK in, real SDK stripped out.
            script_apps = cfg.get("script_apps", [])
            if script_apps:
                sdk = os.path.join(clone, "oap-sdk")
                os.makedirs(sdk, exist_ok=True)
                with open(os.path.join(sdk, "index.js"), "w") as fh:
                    fh.write("module.exports = {};\n")
                with open(os.path.join(sdk, "package.json"), "w") as fh:
                    fh.write('{"name": "oap-sdk", "version": "0.0.0"}\n')
            for cid in script_apps:
                if cid in merged or cid in exclude_ids:
                    raise SystemExit(f"{cid}: id collision, refusing to publish")
                app_dir = os.path.join(clone, "apps", cid)
                with open(os.path.join(app_dir, "app.json")) as fh:
                    spec = json.load(fh)
                if spec.get("id", cid) != cid:
                    raise SystemExit(f"{cid}: app.json id mismatch")
                version = spec["version"]
                subprocess.run(
                    [sys.executable, "kit/tools/build.py", cid],
                    cwd=clone, check=True, timeout=600,
                    capture_output=True, text=True)
                built = os.path.join(clone, "dist", f"{cid}@{version}.tgz")
                if not os.path.exists(built):
                    raise SystemExit(f"{cid}: build produced no {built}")
                name = f"{cid}@{version}.tgz"
                size, digest = repack_built_app(built, cid, version, os.path.join(dist, name))
                requires = dict(default_requires)
                requires.update((cfg.get("app_requires") or {}).get(cid) or {})
                requires.update(spec.get("requires") or {})
                extra = {}
                if requires:
                    extra["requires"] = requires
                if spec.get("needs"):
                    extra["mguNeeds"] = spec["needs"]
                if spec.get("texts"):
                    extra["texts"] = spec["texts"]
                merged[cid] = hosted_entry(
                    cid, "app", spec.get("title"), spec.get("description", ""),
                    author, version, name, size, digest, extra)
                added += 1
            for tool_path in cfg.get("tools", []):
                folder = os.path.join(clone, tool_path)
                with open(os.path.join(folder, "component.json")) as fh:
                    component = json.load(fh)
                cid = component["id"]
                if cid in merged or cid in exclude_ids:
                    raise SystemExit(f"{cid}: id collision, refusing to publish")
                if "ID7" not in component.get("mguHmi", ["ID7"]):
                    raise SystemExit(f"{cid}: tool is not ID7")
                version = component["version"]
                name = f"{cid}@{version}.tgz"
                size, digest = pack_tool_kit(folder, component, os.path.join(dist, name))
                extra = {}
                for field in ("requires", "optional", "uninstallable", "mguProvides"):
                    if field in component:
                        extra[field] = component[field]
                merged[cid] = hosted_entry(
                    cid, "tool", component.get("title"),
                    component.get("description", ""), author, version,
                    name, size, digest, extra)
                added += 1
            print(f"  {added} added")


def add_local_tools(sources, merged, exclude_ids):
    """Pack first-party tools kept in this repo under apps/<id>/.

    Each entry in sources.json "local_tools" points at a folder with
    component.json, payload files, and systemd units. Uses pack_tool_kit
    (which injects file sha256 digests) and hosted_entry.
    """
    dist = os.path.join(ROOT, "dist")
    os.makedirs(dist, exist_ok=True)
    for cfg in sources.get("local_tools", []):
        folder = os.path.join(ROOT, cfg["path"])
        with open(os.path.join(folder, "component.json")) as fh:
            component = json.load(fh)
        cid = cfg.get("id") or component["id"]
        if component.get("id") != cid:
            raise SystemExit(f"{cid}: component.json id mismatch")
        if component.get("kind") != "tool":
            raise SystemExit(f"{cid}: component.json kind must be 'tool'")
        if cid in merged or cid in exclude_ids:
            raise SystemExit(f"{cid}: id collision, refusing to publish")
        if "ID7" not in component.get("mguHmi", ["ID7"]):
            raise SystemExit(f"{cid}: tool is not ID7")
        version = component["version"]
        name = f"{cid}@{version}.tgz"
        size, digest = pack_tool_kit(folder, component, os.path.join(dist, name))
        extra = {}
        for field in ("requires", "optional", "uninstallable", "mguProvides"):
            if field in component:
                extra[field] = component[field]
        merged[cid] = hosted_entry(
            cid, "tool", cfg.get("title") or component.get("title") or cid,
            component.get("description", ""), cfg.get("author", "Matusov"),
            version, name, size, digest, extra)
        print(f"local tool {cid} {version} packed")


def add_local_apps(sources, merged, exclude_ids):
    """Pack first-party apps kept in this repo under apps/<id>/.

    Two kinds, hosted on the catalog release:
    - build "unit": source package (mgu-app.json at root), packed as-is.
    - build "kit": App Kit app (app.json + main.js + icon.png), built with
      the proven kit from cfg["kit_repo"] (same path as script-build apps:
      stub oap-sdk in, real SDK stripped out). Added Dec 13 2026 for Hello
      Probe after the unit-built Catalog Probe showed a blank screen.
    """
    dist = os.path.join(ROOT, "dist")
    os.makedirs(dist, exist_ok=True)
    for cfg in sources.get("local_apps", []):
        cid = cfg["id"]
        if cid in merged or cid in exclude_ids:
            raise SystemExit(f"{cid}: id collision, refusing to publish")
        folder = os.path.join(ROOT, cfg["path"])
        if cfg.get("build") == "kit":
            with open(os.path.join(folder, "app.json")) as fh:
                spec = json.load(fh)
            if spec.get("id") != cid:
                raise SystemExit(f"{cid}: app.json id mismatch")
            version = spec["version"]
            # Icon may ship as icon.png.b64 text (connector pushes are
            # UTF-8 only); decode over icon.png before the kit build so
            # the package and catalog icon both carry the new image.
            icon_b64 = os.path.join(folder, (spec.get("icon") or "icon.png") + ".b64")
            if os.path.exists(icon_b64):
                with open(icon_b64) as fh:
                    icon_bytes = base64.b64decode(fh.read())
                with open(os.path.join(folder, spec.get("icon") or "icon.png"), "wb") as fh:
                    fh.write(icon_bytes)
            kit_repo = cfg.get("kit_repo", "clucraft/jellyfin-idrive")
            with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
                clone = os.path.join(tmp, "repo")
                subprocess.run(
                    ["git", "clone", "-q", "--depth", "1",
                     f"https://github.com/{kit_repo}.git", clone], check=True)
                if cfg.get("kit_commit"):
                    # Pinned kit: a kit_patch must apply to a known tree,
                    # never to whatever upstream HEAD is that day.
                    subprocess.run(
                        ["git", "-C", clone, "fetch", "-q", "--depth", "1",
                         "origin", cfg["kit_commit"]], check=True)
                    subprocess.run(
                        ["git", "-C", clone, "checkout", "-q",
                         cfg["kit_commit"]], check=True)
                if cfg.get("kit_patch"):
                    subprocess.run(
                        ["git", "-C", clone, "apply",
                         os.path.join(ROOT, cfg["kit_patch"])], check=True)
                shutil.copytree(folder, os.path.join(clone, "apps", cid))
                sdk = os.path.join(clone, "oap-sdk")
                os.makedirs(sdk, exist_ok=True)
                with open(os.path.join(sdk, "index.js"), "w") as fh:
                    fh.write("module.exports = {};\n")
                with open(os.path.join(sdk, "package.json"), "w") as fh:
                    fh.write('{"name": "oap-sdk", "version": "0.0.0"}\n')
                subprocess.run(
                    [sys.executable, "kit/tools/build.py", cid],
                    cwd=clone, check=True, timeout=600,
                    capture_output=True, text=True)
                built = os.path.join(clone, "dist", f"{cid}@{version}.tgz")
                if not os.path.exists(built):
                    raise SystemExit(f"{cid}: build produced no {built}")
                name = f"{cid}@{version}.tgz"
                size, digest = repack_built_app(
                    built, cid, version, os.path.join(dist, name))
            extra = {}
            if spec.get("requires"):
                extra["requires"] = spec["requires"]
            icon_src = os.path.join(folder, spec.get("icon") or "icon.png")
            if os.path.exists(icon_src):
                # Store list icon comes from the catalog entry, not the
                # package. Point it at the repo icon.png (raw URL).
                icon_name = f"{cid}.png"
                with open(icon_src, "rb") as fh:
                    icon_data = fh.read()
                with open(os.path.join(dist, icon_name), "wb") as fh:
                    fh.write(icon_data)
                if os.path.exists(icon_b64):
                    # Binary icon.png is not in the repo (connector pushes
                    # are UTF-8 only; icon ships as icon.png.b64). Serve
                    # the decoded dist PNG from the catalog release.
                    extra["icon"] = (f"https://github.com/{SELF_REPO}/releases/"
                                     f"download/catalog/{icon_name}")
                else:
                    extra["icon"] = (f"https://raw.githubusercontent.com/{SELF_REPO}/"
                                     f"main/{cfg['path']}/icon.png")
                extra["iconSha256"] = hashlib.sha256(icon_data).hexdigest()
            merged[cid] = hosted_entry(
                cid, "app", cfg.get("title") or spec.get("title") or cid,
                spec.get("description", ""), cfg.get("author", "Matusov"),
                version, name, size, digest, extra)
            print(f"local kit app {cid} {version} built")
            continue
        with open(os.path.join(folder, "mgu-app.json")) as fh:
            manifest = json.load(fh)
        if manifest.get("id") != cid:
            raise SystemExit(f"{cid}: mgu-app.json id mismatch")
        version = manifest["version"]
        with open(os.path.join(folder, "package", "package.json")) as fh:
            pkg = json.load(fh)
        name = f"{cid}@{version}.tgz"
        size, digest = pack_folder(folder, os.path.join(dist, name))
        merged[cid] = hosted_entry(
            cid, "app", cfg.get("title") or cid, pkg.get("description", ""),
            cfg.get("author", "Matusov"), version, name, size, digest,
            {"build": "unit"})
        print(f"local app {cid} {version} packed")


def add_priority_overrides(sources, merged):
    """Replace a feed entry with a locally patched build of the same id.

    Dec 16 2026: AlexCluster+, Alex's private Cockpit+ fork (Messages BC
    card + FM radio art attempt, GPL-3.0). The fork is a patch in this repo
    applied to a pinned upstream commit, so CI rebuilds it on every refresh
    and the source accompanies the binary. Same app id as upstream
    Cockpit+ (id7_cockpit_plus) so car settings are preserved and rollback
    is removing this override and reinstalling upstream. The Hyperionism
    feed still supplies cluster-render/waze-on-cluster/cockpit-fullview;
    only this one id is replaced. Any failure aborts the refresh.
    """
    dist = os.path.join(ROOT, "dist")
    os.makedirs(dist, exist_ok=True)
    for cfg in sources.get("priority_overrides", []):
        cid = cfg["id"]
        repo = cfg["repo"]
        commit = cfg["commit"]
        patch = os.path.join(ROOT, cfg["patch"])
        print(f"priority override {cid} from {repo}@{commit[:7]} + {cfg['patch']}")
        with tempfile.TemporaryDirectory(dir=ROOT) as tmp:
            clone = os.path.join(tmp, "repo")
            subprocess.run(
                ["git", "clone", "-q", "--depth", "1",
                 f"https://github.com/{repo}.git", clone], check=True)
            subprocess.run(
                ["git", "-C", clone, "fetch", "-q", "--depth", "1",
                 "origin", commit], check=True)
            subprocess.run(
                ["git", "-C", clone, "checkout", "-q", commit], check=True)
            subprocess.run(
                ["git", "-C", clone, "apply", patch], check=True)
            app_dir = os.path.join(clone, "apps", cid)
            with open(os.path.join(app_dir, "app.json")) as fh:
                spec = json.load(fh)
            if spec.get("id") != cid:
                raise SystemExit(f"{cid}: app.json id mismatch in override")
            version = spec["version"]
            if cfg.get("builder") == "raslin":
                build_cmd = [sys.executable, "tools/build.py", "--no-root-key"]
            else:
                build_cmd = [
                    sys.executable,
                    "vendor/cauliflowermossgrape-idrive7-apps/kit/tools/build.py",
                    "--app-root", ".", "--language", "en", "--omit-sdk", cid,
                ]
            subprocess.run(
                build_cmd,
                cwd=clone, check=True, timeout=600,
                capture_output=True, text=True)
            built = os.path.join(clone, "dist", f"{cid}@{version}.tgz")
            if not os.path.exists(built):
                raise SystemExit(f"{cid}: override build produced no {built}")
            name = f"{cid}@{version}.tgz"
            size, digest = repack_built_app(
                built, cid, version, os.path.join(dist, name))
            extra = {}
            old = merged.get(cid) or {}
            for field in ("requires", "optional", "uninstallable"):
                if field in old:
                    extra[field] = old[field]
            if spec.get("requires"):
                extra["requires"] = spec["requires"]
            icon_src = os.path.join(app_dir, "icon.png")
            if os.path.exists(icon_src):
                with open(icon_src, "rb") as fh:
                    icon_data = fh.read()
                with open(os.path.join(dist, f"{cid}.png"), "wb") as fh:
                    fh.write(icon_data)
                # Release upload does not carry dist/*.png; point at the
                # pinned upstream icon (same bytes, sha below).
                extra["icon"] = (f"https://raw.githubusercontent.com/{repo}/"
                                 f"{commit}/apps/{cid}/icon.png")
                extra["iconSha256"] = hashlib.sha256(icon_data).hexdigest()
            merged[cid] = hosted_entry(
                cid, "app", cfg.get("title") or spec.get("title"),
                spec.get("description", ""), cfg.get("author", "Matusov"),
                version, name, size, digest, extra)
            print(f"  override {cid} {version} built ({size} bytes)")


def validate_catalog(merged, exclude_ids):
    """Catalog-wide guards shared by full Refresh and fast publish."""
    import re
    components = [merged[cid] for cid in sorted(merged)]
    seen_titles = {}
    for comp in components:
        key = (comp["kind"], re.sub(r"[^\w]", "", comp.get("title", "").lower(), flags=re.UNICODE))
        if key[1] and key in seen_titles:
            raise SystemExit(
                f"duplicate title {comp.get('title')!r}: {seen_titles[key]} and {comp['id']}")
        seen_titles[key] = comp["id"]
        requires = comp.get("requires")
        if isinstance(requires, dict):
            missing = [r for r in requires if r not in merged and r not in exclude_ids]
            if missing:
                raise SystemExit(f"{comp['id']}: unresolvable requires {missing}")
    if len(components) < MIN_COMPONENTS:
        raise SystemExit(f"only {len(components)} components; refusing to publish")
    return components


def build_local_components(ids):
    """Build only selected first-party apps/tools; no upstream feeds.

    Used by fast_publish.py. Builds into a fresh dict (add_local_* abort
    on id collision if handed the live merged catalog).
    """
    with open(os.path.join(ROOT, "sources.json")) as fh:
        sources = json.load(fh)
    wanted = list(ids)
    filtered = {
        "local_tools": [c for c in sources.get("local_tools", [])
                        if c.get("id") in wanted],
        "local_apps": [c for c in sources.get("local_apps", [])
                       if c.get("id") in wanted],
    }
    found = {c["id"] for c in filtered["local_tools"] + filtered["local_apps"]}
    missing = [i for i in wanted if i not in found]
    if missing:
        raise SystemExit(f"not local_apps/local_tools in sources.json: {missing}")
    merged = {}
    add_local_tools(filtered, merged, set())
    add_local_apps(filtered, merged, set())
    return [merged[i] for i in wanted]


def apply_pinned_components(sources, merged):
    """Replace feed entries with pinned tested versions (sources.json)."""
    for entry in sources.get("pinned_components", []):
        cid = entry["id"]
        print(f"pin {cid} {entry['version']} (feed had {merged.get(cid, {}).get('version')})")
        merged[cid] = json.loads(json.dumps(entry))


def main():
    with open(os.path.join(ROOT, "sources.json")) as fh:
        sources = json.load(fh)
    exclude_ids = set(sources.get("exclude_ids", []))
    merged = merge_feeds(sources, exclude_ids)
    apply_pinned_components(sources, merged)
    add_priority_overrides(sources, merged)
    if sources.get("noahbg"):
        add_noahbg(sources, merged)
    add_repo_tree_sources(sources, merged, exclude_ids)
    add_local_tools(sources, merged, exclude_ids)
    add_local_apps(sources, merged, exclude_ids)
    # Duplicate-title / requires / minimum-count guards (Dec 8 2026).
    components = validate_catalog(merged, exclude_ids)
    catalog = {"schema": 2, "components": components}
    out = os.path.join(ROOT, "catalog.json")
    with open(out, "w") as fh:
        json.dump(catalog, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
    apps = sum(1 for c in components if c["kind"] == "app")
    print(f"catalog.json: {len(components)} components ({apps} apps, {len(components) - apps} tools)")


if __name__ == "__main__":
    main()
