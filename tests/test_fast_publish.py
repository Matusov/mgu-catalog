#!/usr/bin/env python3
import hashlib
import json
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import fast_publish as fp


def entry(cid="foo", version="1.0.0", digest="a" * 64, size=10):
    return {"id": cid, "kind": "app", "title": cid, "version": version,
            "artifact": {"name": f"{cid}@{version}.tgz", "size": size,
                         "sha256": digest,
                         "url": f"https://github.com/Matusov/mgu-catalog/releases/download/catalog/{cid}@{version}.tgz"},
            "mguHmi": ["ID7"]}


class TestFastPublish(unittest.TestCase):
    def test_patch_preserves_others_sorted(self):
        live = {"schema": 2, "components": [entry("b"), entry("a")]}
        out = fp.patch_catalog(live, [entry("a", "2.0.0")])
        self.assertEqual([c["id"] for c in out["components"]], ["a", "b"])
        self.assertEqual(out["components"][0]["version"], "2.0.0")
        self.assertEqual(live["components"][1]["version"], "1.0.0")

    def test_patch_removes_old_id(self):
        live = {"schema": 2, "components": [entry("old_tool"), entry("a")]}
        out = fp.patch_catalog(live, [entry("new-tool")], ["old_tool"])
        self.assertEqual([c["id"] for c in out["components"]], ["a", "new-tool"])

    def test_validate_rejects_underscore_tool_id(self):
        e = entry("bad_tool"); e["kind"] = "tool"
        with self.assertRaises(SystemExit):
            fp.validate_entry(e)

    def test_rewrite_urls_api_and_icon(self):
        e = entry()
        e["icon"] = "https://github.com/Matusov/mgu-catalog/releases/download/catalog/foo.png"
        assets = [{"name": "foo@1.0.0.tgz", "id": 42, "size": 10},
                  {"name": "foo.png", "id": 43, "size": 3}]
        fp.rewrite_entry_urls(e, assets, "Matusov/mgu-catalog")
        self.assertTrue(e["artifact"]["url"].endswith("/releases/assets/42"))
        self.assertEqual(e["icon"], "foo.png")

    def test_rewrite_missing_asset_fails(self):
        with self.assertRaises(SystemExit):
            fp.rewrite_entry_urls(entry(), [], "Matusov/mgu-catalog")

    def test_rewrite_provisional_new_version_allows_changed_asset(self):
        e = entry(version="2.0.0")
        fp.rewrite_entry_urls(e, [], "Matusov/mgu-catalog",
                              allow_missing_names={"foo@2.0.0.tgz"})
        self.assertTrue(e["artifact"]["url"].endswith("/releases/assets/0"))

    def test_validate_rejects_bad_name_and_hmi(self):
        e = entry(); e["artifact"]["name"] = "evil.tgz"
        with self.assertRaises(SystemExit):
            fp.validate_entry(e)
        e = entry(); e["mguHmi"] = ["ID8"]
        with self.assertRaises(SystemExit):
            fp.validate_entry(e)

    def test_changed_files_digest(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "foo@1.0.0.tgz")
            open(p, "wb").write(b"hello")
            digest = hashlib.sha256(b"hello").hexdigest()
            assets = [{"name": "foo@1.0.0.tgz", "id": 1, "size": 5,
                       "digest": f"sha256:{digest}"}]
            changed, unchanged = fp.changed_files([p], assets)
            self.assertEqual(changed, []); self.assertEqual(unchanged, [p])
            assets[0]["digest"] = "sha256:" + "0" * 64
            changed, unchanged = fp.changed_files([p], assets)
            self.assertEqual(changed, [p])

    def test_changed_files_catalog_hash_mismatch(self):
        with tempfile.TemporaryDirectory() as d:
            p = os.path.join(d, "foo@1.0.0.tgz")
            open(p, "wb").write(b"hello")
            with self.assertRaises(SystemExit):
                fp.changed_files([p], [], {"foo@1.0.0.tgz": (5, "0" * 64)})

    def test_referenced_self_assets_ignores_upstream(self):
        cat = {"components": [entry(), {
            "id": "up", "kind": "app", "version": "1",
            "artifact": {"name": "up@1.tgz", "size": 1, "sha256": "b" * 64,
                         "url": "https://github.com/other/repo/releases/download/catalog/up@1.tgz"}}]}
        refs = fp.referenced_self_assets(cat, "Matusov/mgu-catalog")
        self.assertEqual(list(refs), ["foo@1.0.0.tgz"])

    def test_lock_contention(self):
        with tempfile.TemporaryDirectory() as d:
            path = os.path.join(d, "x.lock")
            with fp.Lock(path):
                with self.assertRaises(SystemExit):
                    with fp.Lock(path):
                        pass

    def test_refresh_check_fails_closed(self):
        with tempfile.TemporaryDirectory() as d:
            fake = os.path.join(d, "gh")
            with open(fake, "w") as fh:
                fh.write("#!/bin/sh\nexit 1\n")
            os.chmod(fake, 0o755)
            with self.assertRaises(SystemExit):
                fp.Gh("Matusov/mgu-catalog", fake).refresh_active()

    def test_asset_matches_size_only_fallback(self):
        self.assertTrue(fp.asset_matches({"size": 5}, 5, "x" * 64))
        self.assertFalse(fp.asset_matches({"size": 6}, 5, "x" * 64))
        self.assertFalse(fp.asset_matches(None, 5, "x" * 64))


if __name__ == "__main__":
    unittest.main()
