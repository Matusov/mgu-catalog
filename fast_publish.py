#!/usr/bin/env python3
"""Fast incremental publish for Matusov/mgu-catalog own components.

Skips the full GitHub Actions Refresh for first-party releases:
build only selected local app(s)/tool(s) (or ingest a generic entry),
patch the live catalog release catalog.json, upload only changed
artifacts/icons, verify size/sha256, commit source+catalog.json to main
(no STATUS.md), upload catalog.json last, then sync the LAN catalog.

Safety:
- local flock; abort if a Refresh workflow run is active/queued
- backup branch backup-YYYY-MM-DD-pre-<label> pushed before mutation
- same id@version with different bytes refused unless
  --allow-replace-version (GitHub asset clobber is not atomic: the old
  asset id dies before catalog.json is replaced)
- artifacts/icons upload and verify before catalog.json is touched;
  on failure the live catalog still points at the old assets
- --dry-run fetches live state and builds locally, changes nothing remote

Examples:
  python3 fast_publish.py --id matusov_x7_ai --id matusov-x7-ai-root
  python3 fast_publish.py --id matusov_x7_ai --dry-run
  python3 fast_publish.py --entry entry.json --artifact dist/foo@1.0.0.tgz --icon dist/foo.png
  python3 fast_publish.py upload-changed --catalog catalog.json dist/*.tgz dist/*.png
"""
import argparse
import copy
import datetime
import fcntl
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time

ROOT = os.path.dirname(os.path.abspath(__file__))
DEFAULT_REPO = os.environ.get("CATALOG_REPO", "Matusov/mgu-catalog")
LAN_ROOT = os.path.expanduser("~/mgu-lan-catalog")


def sha256_bytes(data):
    return hashlib.sha256(data).hexdigest()


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def run(cmd, cwd=ROOT, check=True, capture=True, env=None):
    r = subprocess.run(cmd, cwd=cwd, text=True,
                       capture_output=capture, env=env)
    if check and r.returncode != 0:
        raise SystemExit(f"command failed ({r.returncode}): {' '.join(cmd)}\n"
                         f"{(r.stdout or '')[-2000:]}\n{(r.stderr or '')[-2000:]}")
    return r


class Gh:
    def __init__(self, repo, gh_bin=None):
        self.repo = repo
        self.bin = gh_bin or os.environ.get("FAST_PUBLISH_GH") or shutil.which("gh") or "gh"

    def __call__(self, *args, check=True):
        return run([self.bin, *args], check=check)

    def api_json(self, path):
        r = self("api", path)
        return json.loads(r.stdout)

    def release_assets(self):
        rel = self.api_json(f"repos/{self.repo}/releases/tags/catalog")
        return rel.get("assets", [])

    def download_asset(self, asset_id, dest):
        with open(dest, "wb") as fh:
            r = subprocess.run(
                [self.bin, "api", f"repos/{self.repo}/releases/assets/{asset_id}",
                 "-H", "Accept: application/octet-stream"],
                cwd=ROOT, stdout=fh, stderr=subprocess.PIPE, text=True)
        if r.returncode != 0:
            raise SystemExit(f"download asset {asset_id} failed: {r.stderr[-1000:]}")

    def upload(self, paths):
        if paths:
            self("release", "upload", "catalog", "--repo", self.repo,
                 "--clobber", *paths)

    def refresh_active(self):
        r = self("run", "list", "--repo", self.repo, "--workflow", "refresh.yml",
                 "--limit", "10", "--json", "status,conclusion", check=False)
        if r.returncode != 0:
            raise SystemExit(f"cannot check Refresh runs (fail closed): {(r.stderr or '')[-500:]}")
        try:
            runs = json.loads(r.stdout or "[]")
        except json.JSONDecodeError:
            raise SystemExit("cannot parse Refresh run list (fail closed)")
        return any(x.get("status") in ("in_progress", "queued", "waiting",
                                        "pending", "requested") for x in runs)


def assets_by_name(assets):
    return {a["name"]: a for a in assets}


def asset_matches(asset, size, digest):
    if not asset or asset.get("size") != size:
        return False
    d = asset.get("digest") or ""
    if d.startswith("sha256:"):
        return d[7:] == digest
    return True  # size-only when GitHub gives no digest


def validate_entry(entry):
    cid, kind, version = entry.get("id"), entry.get("kind"), entry.get("version")
    if not cid or kind not in ("app", "tool") or not version:
        raise SystemExit(f"bad entry id/kind/version: {cid!r} {kind!r} {version!r}")
    if not re.fullmatch(r"[A-Za-z0-9_.-]+", cid) or ".." in cid:
        raise SystemExit(f"bad component id {cid!r}")
    if kind == "tool" and not re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", cid):
        raise SystemExit(f"bad tool id {cid!r}: tools use lowercase hyphens, no underscores")
    art = entry.get("artifact") or {}
    if art.get("name") not in (f"{cid}@{version}.tgz", f"{cid}@{version}.mgu"):
        raise SystemExit(f"{cid}: artifact name {art.get('name')!r} != id@version")
    if not art.get("size") or not re.fullmatch(r"[0-9a-f]{64}", art.get("sha256") or ""):
        raise SystemExit(f"{cid}: artifact size/sha256 missing or bad")
    if "ID7" not in (entry.get("mguHmi") or []):
        raise SystemExit(f"{cid}: not ID7")
    icon = entry.get("icon")
    if icon and "/" not in icon and not re.fullmatch(r"[A-Za-z0-9_.-]+\.png", icon):
        raise SystemExit(f"{cid}: bad icon name {icon!r}")
    return entry


def patch_catalog(live, entries, remove_ids=()):
    """Return new catalog with entries replaced/inserted and ids removed."""
    comps = {c["id"]: c for c in live.get("components", [])}
    for cid in remove_ids:
        comps.pop(cid, None)
    for e in entries:
        comps[e["id"]] = copy.deepcopy(e)
    return {"schema": live.get("schema", 2),
            "components": [comps[k] for k in sorted(comps)]}


def rewrite_entry_urls(entry, assets, repo, allow_missing_names=()):
    """Point self artifact/icon at release-asset API URL / bare filename."""
    by_name = assets_by_name(assets)
    prefix = f"https://github.com/{repo}/releases/download/catalog/"
    art = entry.get("artifact") or {}
    name = art.get("name")
    if name in by_name:
        art["url"] = (f"https://api.github.com/repos/{repo}"
                      f"/releases/assets/{by_name[name]['id']}")
    elif str(art.get("url", "")).startswith(prefix):
        if name not in set(allow_missing_names):
            raise SystemExit(f"{entry['id']}: artifact {name} not in catalog release")
        # Provisional dry-run/no-op catalog only; final rewrite after upload
        # is strict and replaces this placeholder with the real asset id.
        art["url"] = f"https://api.github.com/repos/{repo}/releases/assets/0"
    icon = entry.get("icon")
    if isinstance(icon, str) and icon.startswith(prefix):
        iname = icon[len(prefix):]
        if iname not in by_name and iname not in set(allow_missing_names):
            raise SystemExit(f"{entry['id']}: icon {iname} not in catalog release")
        entry["icon"] = iname
    return entry


def catalog_bytes(catalog):
    return (json.dumps(catalog, indent=2, ensure_ascii=False) + "\n").encode()


def referenced_self_assets(catalog, repo):
    """{asset_name: (size, sha256)} for self-hosted artifacts/icons."""
    prefix = f"https://github.com/{repo}/releases/download/catalog/"
    api_prefix = f"https://api.github.com/repos/{repo}/releases/assets/"
    out = {}
    for c in catalog.get("components", []):
        art = c.get("artifact") or {}
        url = art.get("url", "")
        if url.startswith(prefix) or url.startswith(api_prefix):
            out[art["name"]] = (art.get("size"), art.get("sha256"))
        icon = c.get("icon")
        if isinstance(icon, str) and icon.startswith(prefix):
            out[icon[len(prefix):]] = (None, c.get("iconSha256"))
        elif isinstance(icon, str) and "/" not in icon and icon.endswith(".png"):
            out[icon] = (None, c.get("iconSha256"))
    return out


def changed_files(paths, assets, expected=None):
    """Paths whose bytes differ from live release assets (size+digest)."""
    by_name = assets_by_name(assets)
    changed, unchanged = [], []
    for p in paths:
        name = os.path.basename(p)
        size, digest = os.path.getsize(p), sha256_file(p)
        exp = (expected or {}).get(name)
        if exp and exp[1] and exp[1] != digest:
            raise SystemExit(f"{name}: local sha256 != catalog sha256")
        if asset_matches(by_name.get(name), size, digest):
            unchanged.append(p)
        else:
            changed.append(p)
    return changed, unchanged


class Lock:
    def __init__(self, path):
        self.path, self.fh = path, None

    def __enter__(self):
        os.makedirs(os.path.dirname(self.path), exist_ok=True)
        self.fh = open(self.path, "w")
        try:
            fcntl.flock(self.fh, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            raise SystemExit(f"another fast publish holds {self.path}")
        return self

    def __exit__(self, *exc):
        if self.fh:
            fcntl.flock(self.fh, fcntl.LOCK_UN)
            self.fh.close()


def git(*args, check=True):
    return run(["git", *args], check=check)


def build_local(ids):
    """Build selected local apps/tools via generate.py; return entries."""
    sys.path.insert(0, ROOT)
    import generate  # noqa: E402  (repo module, approved Mac content)
    entries = generate.build_local_components(ids)
    return [validate_entry(e) for e in entries]


def entry_files(entry):
    """Local artifact/icon paths for an entry, if present under dist/."""
    paths = []
    art = os.path.join(ROOT, "dist", entry["artifact"]["name"])
    if os.path.exists(art):
        if os.path.getsize(art) != entry["artifact"]["size"] or \
                sha256_file(art) != entry["artifact"]["sha256"]:
            raise SystemExit(f"{entry['id']}: dist artifact size/sha256 mismatch")
        paths.append(art)
    icon = entry.get("icon") or ""
    prefix = "https://github.com/"
    if "/releases/download/catalog/" in icon:
        iname = icon.rsplit("/", 1)[-1]
    elif "/" not in icon and icon.endswith(".png"):
        iname = icon
    else:
        iname = None
    if iname:
        ipath = os.path.join(ROOT, "dist", iname)
        if os.path.exists(ipath):
            if entry.get("iconSha256") and sha256_file(ipath) != entry["iconSha256"]:
                raise SystemExit(f"{entry['id']}: dist icon sha256 mismatch")
            paths.append(ipath)
    return paths


def load_generic(args):
    with open(args.entry) as fh:
        entry = json.load(fh)
    if isinstance(entry, list):
        if len(entry) != 1:
            raise SystemExit("--entry list must contain exactly one entry")
        entry = entry[0]
    art_path = os.path.abspath(args.artifact)
    if not os.path.isfile(art_path):
        raise SystemExit(f"artifact not found: {args.artifact}")
    entry.setdefault("artifact", {})
    entry["artifact"]["name"] = os.path.basename(art_path)
    entry["artifact"]["size"] = os.path.getsize(art_path)
    entry["artifact"]["sha256"] = sha256_file(art_path)
    entry["artifact"]["url"] = (f"https://github.com/{args.repo}"
                                f"/releases/download/catalog/{entry['artifact']['name']}")
    files = [art_path]
    if args.icon:
        ipath = os.path.abspath(args.icon)
        if not os.path.isfile(ipath) or not re.fullmatch(r"[A-Za-z0-9_.-]+\.png", os.path.basename(ipath)):
            raise SystemExit(f"bad icon path: {args.icon}")
        entry["icon"] = (f"https://github.com/{args.repo}/releases/download/"
                         f"catalog/{os.path.basename(ipath)}")
        entry["iconSha256"] = sha256_file(ipath)
        files.append(ipath)
    return [validate_entry(entry)], files


def load_from_local_catalog(ids, repo):
    with open(os.path.join(ROOT, "catalog.json")) as fh:
        cat = json.load(fh)
    by_id = {c["id"]: c for c in cat["components"]}
    entries, files = [], []
    for cid in ids:
        if cid not in by_id:
            raise SystemExit(f"{cid} not in local catalog.json")
        e = validate_entry(copy.deepcopy(by_id[cid]))
        # Reset self URL so rewrite picks the current asset id after upload.
        e["artifact"]["url"] = (f"https://github.com/{repo}"
                                f"/releases/download/catalog/{e['artifact']['name']}")
        entries.append(e)
        files += entry_files(e)
    return entries, files


def lan_sync(changed_paths, dry_run, skip=False):
    sync = os.path.join(LAN_ROOT, "sync.py")
    if dry_run or skip or not os.path.exists(sync):
        print("LAN sync: skipped" + (" (dry-run)" if dry_run else
              " (no-commit: LAN sync reads ~/mgu-catalog)" if skip else " (no sync.py)"))
        return
    art_dir = os.path.join(LAN_ROOT, "artifacts")
    os.makedirs(art_dir, exist_ok=True)
    for p in changed_paths:  # atomic pre-copy so sync.py keeps no stale bytes
        dest = os.path.join(art_dir, os.path.basename(p))
        fd, tmp = tempfile.mkstemp(dir=art_dir)
        os.close(fd)
        shutil.copy2(p, tmp)
        os.replace(tmp, dest)
    r = run([sys.executable, sync], cwd=LAN_ROOT, check=False)
    print((r.stdout or "").strip() or "LAN sync done")
    if r.returncode != 0:
        print(f"WARNING LAN sync failed ({r.returncode}): {(r.stderr or '')[-500:]}",
              file=sys.stderr)


def publish(args):
    t0 = time.time()
    gh = Gh(args.repo, args.gh)
    lock_path = args.lock_file or os.path.join(ROOT, ".git", "mgu-fast-publish.lock")
    with Lock(lock_path):
        if not args.skip_refresh_check and gh.refresh_active():
            raise SystemExit("Refresh workflow is active/queued; refusing to race it")
        # Build / ingest entries first (local only).
        if args.entry:
            entries, files = load_generic(args)
            stage_paths = list(args.stage or [])
        elif args.from_local_catalog:
            entries, files = load_from_local_catalog(args.id, args.repo)
            stage_paths = list(args.stage or [])
        else:
            entries = build_local(args.id)
            files = []
            for e in entries:
                files += entry_files(e)
            stage_paths = list(args.stage or [])
            with open(os.path.join(ROOT, "sources.json")) as fh:
                src = json.load(fh)
            cfg_paths = {c["id"]: c["path"] for c in
                         src.get("local_apps", []) + src.get("local_tools", [])}
            for cid in args.id:
                stage_paths.append(cfg_paths.get(cid, f"apps/{cid}"))
            stage_paths.append("sources.json")
        labels = ",".join(f"{e['id']} {e['version']}" for e in entries)

        if not args.no_commit and not args.dry_run:
            git("fetch", "origin", "main")
            branch_now = git("rev-parse", "--abbrev-ref", "HEAD").stdout.strip()
            if branch_now != "main" and not args.allow_non_main:
                raise SystemExit(f"on branch {branch_now!r}, not main; "
                                 "publish from ~/mgu-catalog main or pass --allow-non-main")
            if git("merge-base", "--is-ancestor", "origin/main", "HEAD",
                   check=False).returncode != 0:
                raise SystemExit("HEAD does not contain origin/main; pull/rebase first")
            staged_before = git("diff", "--cached", "--name-only").stdout.strip()
            if staged_before:
                raise SystemExit(f"pre-staged changes present: {staged_before}")
        assets = gh.release_assets()
        by_name = assets_by_name(assets)
        if "catalog.json" not in by_name:
            raise SystemExit("catalog release has no catalog.json asset")
        with tempfile.TemporaryDirectory() as tmp:
            live_path = os.path.join(tmp, "live-catalog.json")
            gh.download_asset(by_name["catalog.json"]["id"], live_path)
            with open(live_path, "rb") as fh:
                live_raw = fh.read()
            live = json.loads(live_raw)
            live_by_id = {c["id"]: c for c in live["components"]}

            # Same-version guard + no-op detection.
            for e in entries:
                old = live_by_id.get(e["id"])
                if old and old.get("version") == e["version"] and \
                        ((old.get("artifact") or {}).get("sha256") != e["artifact"]["sha256"]
                         or (e.get("iconSha256") and old.get("iconSha256") != e["iconSha256"])) \
                        and not args.allow_replace_version:
                    raise SystemExit(
                        f"{e['id']} {e['version']} already live with different bytes; "
                        "bump version or pass --allow-replace-version (non-atomic)")

            expected = {e["artifact"]["name"]: (e["artifact"]["size"],
                                                 e["artifact"]["sha256"])
                        for e in entries}
            for e in entries:
                icon = e.get("icon") or ""
                iname = icon.rsplit("/", 1)[-1] if icon.endswith(".png") else None
                if iname and e.get("iconSha256"):
                    expected[iname] = (None, e["iconSha256"])
            changed, unchanged = changed_files(files, assets, expected)
            # Entries whose artifact is not local must already be live.
            local_names = {os.path.basename(p) for p in files}
            for e in entries:
                name = e["artifact"]["name"]
                if name not in local_names and not asset_matches(
                        by_name.get(name), e["artifact"]["size"],
                        e["artifact"]["sha256"]):
                    raise SystemExit(f"{e['id']}: artifact {name} not local, not live")
                icon = e.get("icon") or ""
                if icon.endswith(".png"):
                    iname = icon.rsplit("/", 1)[-1]
                    if iname not in local_names and iname not in by_name:
                        raise SystemExit(f"{e['id']}: icon {iname} not local, not live")

            # Provisional catalog (URLs rewritten after upload for new ids).
            provisional = [rewrite_entry_urls(
                               copy.deepcopy(e), assets, args.repo,
                               allow_missing_names={os.path.basename(p) for p in changed})
                           for e in entries]
            new_catalog = patch_catalog(live, provisional, args.remove_id)
            # Validate whole catalog guards via generate.py when available.
            sys.path.insert(0, ROOT)
            import generate
            with open(os.path.join(ROOT, "sources.json")) as fh:
                exclude = set(json.load(fh).get("exclude_ids", []))
            generate.validate_catalog(
                {c["id"]: c for c in new_catalog["components"]}, exclude)

            identical = catalog_bytes(new_catalog) == live_raw or \
                new_catalog == live
            print(f"entries: {labels}")
            print(f"remove ids: {list(args.remove_id or [])}")
            print(f"assets changed: {[os.path.basename(p) for p in changed]}")
            print(f"assets unchanged: {[os.path.basename(p) for p in unchanged]}")
            print(f"catalog identical to live: {identical}")
            if args.dry_run:
                print(f"DRY RUN ok in {time.time()-t0:.1f}s; nothing uploaded/committed")
                return 0
            if identical and not changed:
                print(f"NO-OP: already live ({time.time()-t0:.1f}s)")
                lan_sync(files, False, skip=args.no_commit)
                return 0

            # Backup prior release: branch at origin/main + live catalog copy.
            if not args.no_backup_branch:
                git("fetch", "origin", "main")
                label = re.sub(r"[^A-Za-z0-9_.-]+", "-",
                               "-".join(e["id"] for e in entries))[:60]
                branch = (f"backup-{datetime.date.today().isoformat()}"
                          f"-pre-fast-{label}")
                if git("ls-remote", "--exit-code", "--heads", "origin", branch,
                       check=False).returncode == 0:
                    branch += "-" + datetime.datetime.now().strftime("%H%M%S")
                git("push", "origin", f"origin/main:refs/heads/{branch}")
                print(f"backup branch: {branch}")
            rollback_dir = os.path.join(
                ROOT, ".git", "fast-publish-rollback-" +
                datetime.datetime.now().strftime("%Y%m%d-%H%M%S"))
            os.makedirs(rollback_dir, exist_ok=True)
            with open(os.path.join(rollback_dir, "catalog.json"), "wb") as fh:
                fh.write(live_raw)
            # Save prior bytes of any asset we are about to clobber.
            for p in changed:
                old = by_name.get(os.path.basename(p))
                if old:
                    gh.download_asset(old["id"], os.path.join(
                        rollback_dir, os.path.basename(p)))
            print(f"rollback snapshot: {rollback_dir}")

            # 1) Upload changed artifacts/icons, verify, rewrite URLs.
            if not args.skip_refresh_check and gh.refresh_active():
                raise SystemExit("Refresh started during build; aborting before upload")
            gh.upload(changed)
            assets2 = gh.release_assets()
            by2 = assets_by_name(assets2)
            for p in changed:
                name = os.path.basename(p)
                if not asset_matches(by2.get(name), os.path.getsize(p),
                                     sha256_file(p)):
                    raise SystemExit(f"post-upload verify failed for {name}; "
                                     "live catalog untouched")
            final_entries = [rewrite_entry_urls(copy.deepcopy(e), assets2, args.repo)
                             for e in entries]
            new_catalog = patch_catalog(live, final_entries, args.remove_id)
            new_raw = catalog_bytes(new_catalog)
            with open(os.path.join(ROOT, "catalog.json"), "wb") as fh:
                fh.write(new_raw)

            # 2) Commit source + catalog.json to main (never STATUS/dist).
            if not args.no_commit:
                to_stage = ["catalog.json"]
                for p in stage_paths:
                    if p == "STATUS.md" or p.startswith("dist/"):
                        continue
                    to_stage.append(p)
                git("add", "-A", "--", *to_stage)
                # Never stage generated icon.png decoded from .b64 unless tracked.
                staged = git("diff", "--cached", "--name-only").stdout.splitlines()
                for p in staged:
                    if p.endswith("/icon.png") and git(
                            "ls-files", "--error-unmatch", p,
                            check=False).returncode != 0:
                        git("restore", "--staged", "--", p)
                staged = git("diff", "--cached", "--name-only").stdout.splitlines()
                print(f"staged: {staged}")
                if staged:
                    msg = args.message or f"Publish {labels} (fast)"
                    git("commit", "-m", msg)
                    git("push", "origin", "HEAD:main")
                    print(f"pushed main: {git('rev-parse','--short','HEAD').stdout.strip()}")

            # 3) catalog.json last.
            cat_tmp = os.path.join(tmp, "catalog.json")
            with open(cat_tmp, "wb") as fh:
                fh.write(new_raw)
            if not args.skip_refresh_check and gh.refresh_active():
                raise SystemExit("Refresh started before catalog upload; main is "
                                 "ahead, rerun fast publish to finish catalog.json")
            gh.upload([cat_tmp])

            # 4) Verify live catalog + entries.
            assets3 = gh.release_assets()
            by3 = assets_by_name(assets3)
            verify_path = os.path.join(tmp, "verify-catalog.json")
            gh.download_asset(by3["catalog.json"]["id"], verify_path)
            with open(verify_path, "rb") as fh:
                if fh.read() != new_raw:
                    raise SystemExit("live catalog.json verify mismatch")
            for e in final_entries:
                a = by3.get(e["artifact"]["name"])
                if not asset_matches(a, e["artifact"]["size"],
                                     e["artifact"]["sha256"]):
                    raise SystemExit(f"live artifact verify failed {e['id']}")
            print(f"published {labels} in {time.time()-t0:.1f}s; "
                  f"catalog {len(new_catalog['components'])} components")
            lan_sync(changed, False, skip=args.no_commit)
            return 0


def upload_changed(args):
    """CI helper: upload only referenced assets whose bytes changed."""
    gh = Gh(args.repo, args.gh)
    with open(args.catalog) as fh:
        catalog = json.load(fh)
    expected = referenced_self_assets(catalog, args.repo)
    paths = [p for p in args.files if os.path.basename(p) in expected]
    skipped_stale = [p for p in args.files if os.path.basename(p) not in expected]
    assets = gh.release_assets()
    changed, unchanged = changed_files(paths, assets, expected)
    print(f"upload-changed: {len(changed)} changed, {len(unchanged)} unchanged, "
          f"{len(skipped_stale)} unreferenced skipped")
    for p in changed:
        print(f"  upload {os.path.basename(p)}")
    if args.dry_run:
        return 0
    gh.upload(changed)
    by_name = assets_by_name(gh.release_assets())
    for p in changed:
        name = os.path.basename(p)
        if not asset_matches(by_name.get(name), os.path.getsize(p), sha256_file(p)):
            raise SystemExit(f"post-upload verify failed for {name}")
    return 0


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd")
    uc = sub.add_parser("upload-changed", help="upload only changed referenced assets")
    uc.add_argument("--catalog", default="catalog.json")
    uc.add_argument("--repo", default=DEFAULT_REPO)
    uc.add_argument("--gh")
    uc.add_argument("--dry-run", action="store_true")
    uc.add_argument("files", nargs="+")

    ap.add_argument("--remove-id", action="append", default=[],
                    help="catalog component id to remove (repeatable)")
    ap.add_argument("--id", action="append", default=[],
                    help="local component id to build/publish (repeatable)")
    ap.add_argument("--from-local-catalog", action="store_true",
                    help="take entries from local catalog.json instead of building")
    ap.add_argument("--entry", help="generic entry JSON file")
    ap.add_argument("--artifact", help="generic artifact .tgz/.mgu")
    ap.add_argument("--icon", help="generic icon .png")
    ap.add_argument("--stage", action="append", default=[],
                    help="extra source path to stage with catalog.json")
    ap.add_argument("--message")
    ap.add_argument("--repo", default=DEFAULT_REPO)
    ap.add_argument("--gh", help="gh binary (tests/mock)")
    ap.add_argument("--lock-file")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--allow-replace-version", action="store_true")
    ap.add_argument("--skip-refresh-check", action="store_true")
    ap.add_argument("--no-backup-branch", action="store_true")
    ap.add_argument("--no-commit", action="store_true")
    ap.add_argument("--allow-non-main", action="store_true",
                    help="allow publishing HEAD to main from another branch")
    args = ap.parse_args(argv)
    if args.cmd == "upload-changed":
        return upload_changed(args)
    if args.entry:
        if not args.artifact:
            ap.error("--entry requires --artifact")
    elif not args.id:
        ap.error("give --id (repeatable) or --entry/--artifact")
    return publish(args)


if __name__ == "__main__":
    sys.exit(main())
