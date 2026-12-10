#!/usr/bin/env python3
"""Build docs/ — the GitHub Pages copy of the mirror, with the DrIslam overlay.

GitHub Pages serves a project site from a subpath (/MedLibrary/), but the
capture keeps the site's absolute paths, so every "/topic/..." reference would
resolve to the domain root. This rewrites every internal absolute path to a
relative one, per page depth, so the copy works under any subpath.

While it writes each page it also applies the overlay (overlay/build_overlay.py):
the DrKard -> DrIslam rebrand for this copy, and the stylesheet/script/manifest
tags. The overlay's own files, the full-text index and the flashcard counts are
copied and built afterwards. site/ is never modified, and sync.py rebuilds
docs/ through this script, so a sync keeps the overlay in place.
"""
import os, re, json, shutil, sys

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, "site")
DST = os.path.join(ROOT, "docs")
CACHE = os.path.join(ROOT, ".overlay-cache")

sys.path.insert(0, os.path.join(ROOT, "overlay"))
import build_overlay  # noqa: E402

NAMES = ("topic|topics|nav|img|category|specialties|app|amboss-alternative|"
         "analytics\\.js|chat\\.js|fb\\.js|llms\\.txt|llms-full\\.txt|sitemap\\.xml|robots\\.txt")
ATTR = re.compile(r'((?:href|src|action)=")/(?!/)')
JS = re.compile(r'(["\'`])/(%s)' % NAMES)
CSSURL = re.compile(r'url\(/(%s)' % NAMES)
JSONIMG = re.compile(r'"/img/')
# scripts that talk to the site's own servers; strip_offsite removes their tags too
BACKEND_SCRIPTS = {"analytics.js", "chat.js", "fb.js"}

def depth_of(rel):
    return len(os.path.dirname(rel).split(os.sep)) if os.path.dirname(rel) else 0

def fix_html(text, prefix):
    text = ATTR.sub(lambda m: m.group(1) + prefix, text)
    text = JS.sub(lambda m: m.group(1) + prefix + m.group(2), text)
    text = CSSURL.sub(lambda m: "url(" + prefix + m.group(1), text)
    return text

def main():
    if os.path.isdir(DST):
        shutil.rmtree(DST)
    n_html = n_json = n_other = 0
    for dp, _, files in os.walk(SRC):
        for f in files:
            src = os.path.join(dp, f)
            rel = os.path.relpath(src, SRC)
            out = os.path.join(DST, rel)
            os.makedirs(os.path.dirname(out), exist_ok=True)
            if f.endswith(".html"):
                prefix = "../" * depth_of(rel)
                text = open(src, encoding="utf-8", errors="surrogateescape").read()
                text = build_overlay.strip_offsite(fix_html(text, prefix), prefix)
                text = build_overlay.inject(build_overlay.rebrand(text), prefix)
                open(out, "w", encoding="utf-8", errors="surrogateescape").write(text)
                n_html += 1
            elif f.endswith(".json") and rel.startswith("topics" + os.sep):
                # article data is rendered by pages two levels down (/topic/<slug>/)
                text = open(src, encoding="utf-8", errors="surrogateescape").read()
                text = build_overlay.rebrand(JSONIMG.sub('"../../img/', text))
                open(out, "w", encoding="utf-8", errors="surrogateescape").write(text)
                n_json += 1
            elif f in BACKEND_SCRIPTS:
                # these exist only to post to the site's backend; the copy has none
                continue
            else:
                # text assets are rebranded, binaries copied as they are
                build_overlay.copy_asset(src, out)
                n_other += 1
    open(os.path.join(DST, ".nojekyll"), "w").write("")
    print("docs/: %d html rewritten, %d article json rewritten, %d files copied" % (n_html, n_json, n_other))
    build_overlay.apply(SRC, DST, CACHE)

if __name__ == "__main__":
    main()
