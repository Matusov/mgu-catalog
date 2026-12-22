#!/usr/bin/env python3
"""Rewrite self-hosted catalog URLs to GitHub release-asset API URLs.

Private-repo safe: MGU Store only sends its GitHub token to api.github.com,
so public-style github.com/.../releases/download/... links 404 once the repo
is private. Self artifact URLs become asset API URLs; self icon URLs become
bare asset filenames, which the Store resolves against the catalog release.
Upstream URLs are left untouched.

Usage: rewrite_catalog_urls.py <catalog.json> <assets.json> <owner/repo>
assets.json is the GitHub API release assets array (name, id, ...).
"""
import json, sys, urllib.parse

def main():
    catalog_path, assets_path, repo = sys.argv[1], sys.argv[2], sys.argv[3]
    catalog = json.load(open(catalog_path))
    assets = {a["name"]: a["id"] for a in json.load(open(assets_path))}
    prefix = f"https://github.com/{repo}/releases/download/catalog/"
    api = f"https://api.github.com/repos/{repo}/releases/assets/"
    artifacts = icons = 0
    missing = []
    def rewrite(url, is_icon):
        nonlocal artifacts, icons
        if not isinstance(url, str) or not url.startswith(prefix):
            return url
        name = urllib.parse.unquote(url[len(prefix):])
        if name not in assets:
            missing.append(name)
            return url
        if is_icon:
            icons += 1
            return name
        artifacts += 1
        return api + str(assets[name])
    def walk(node):
        if isinstance(node, dict):
            for key, val in list(node.items()):
                if key == "icon" and isinstance(val, str):
                    node[key] = rewrite(val, True)
                elif key == "url" and isinstance(val, str):
                    node[key] = rewrite(val, False)
                else:
                    walk(val)
        elif isinstance(node, list):
            for item in node:
                walk(item)
    walk(catalog)
    if missing:
        print("MISSING ASSETS:", sorted(set(missing)), file=sys.stderr)
        sys.exit(1)
    json.dump(catalog, open(catalog_path, "w"), indent=2)
    open(catalog_path, "a").write("\n")
    print(f"rewrote {artifacts} artifact URLs, {icons} icon URLs")

if __name__ == "__main__":
    main()
