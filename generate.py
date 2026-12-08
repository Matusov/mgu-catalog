#!/usr/bin/env python3
"""Build the aggregated MGU Store catalog.json.

Merges upstream catalog feeds listed in sources.json (direct upstream first,
aggregators last; first occurrence of an id wins), drops iDrive 8 only
components and ids owned by the MGU Store default sources, and adds
Noahbg/mgu-apps: its apps by raw URL pinned to commit, its tools packed
into tool-kit .tgz files under dist/ for hosting on this repo's catalog
release.

Fails loudly (non-zero exit, nothing written) if any feed cannot be
fetched or the result looks wrong, so a broken refresh never publishes
a shrunken catalog.
"""

import gzip
import hashlib
import io
import json
import os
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
    members = []  # (arcname, source path, mode)
    members.append(("component.json", os.path.join(prebuilt_dir, "component.json"), 0o644))
    for f in component.get("files", []):
        src = os.path.join(prebuilt_dir, f["path"])
        with open(src, "rb") as fh:
            digest = hashlib.sha256(fh.read()).hexdigest()
        if f.get("sha256") and digest != f["sha256"]:
            raise SystemExit(f"{component['id']}: sha256 mismatch for {f['path']}")
        members.append((f"files/{f['path']}", src, int(f.get("mode", "0644"), 8)))
    for group in ("units", "dropins"):
        for unit in component.get(group, []):
            src_rel = unit.get("from") or f"units/{unit['name']}"
            members.append((f"units/{unit['name']}", os.path.join(prebuilt_dir, src_rel), 0o644))
    buf = io.BytesIO()
    with gzip.GzipFile(filename="", mode="wb", fileobj=buf, mtime=0) as gz:
        with tarfile.open(fileobj=gz, mode="w", format=tarfile.GNU_FORMAT) as tar:
            for arcname, src, mode in sorted(members):
                with open(src, "rb") as fh:
                    data = fh.read()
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
    with tempfile.TemporaryDirectory() as tmp:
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


def main():
    with open(os.path.join(ROOT, "sources.json")) as fh:
        sources = json.load(fh)
    exclude_ids = set(sources.get("exclude_ids", []))
    merged = merge_feeds(sources, exclude_ids)
    if sources.get("noahbg"):
        add_noahbg(sources, merged)
    components = [merged[cid] for cid in sorted(merged)]
    if len(components) < MIN_COMPONENTS:
        raise SystemExit(f"only {len(components)} components; refusing to publish")
    catalog = {"schema": 2, "components": components}
    out = os.path.join(ROOT, "catalog.json")
    with open(out, "w") as fh:
        json.dump(catalog, fh, indent=2, ensure_ascii=False)
        fh.write("\n")
    apps = sum(1 for c in components if c["kind"] == "app")
    print(f"catalog.json: {len(components)} components ({apps} apps, {len(components) - apps} tools)")


if __name__ == "__main__":
    main()
