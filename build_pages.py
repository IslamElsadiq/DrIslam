#!/usr/bin/env python3
"""Build docs/ — the GitHub Pages copy of the mirror.

GitHub Pages serves a project site from a subpath (/MedLibrary/), but the
capture keeps the site's absolute paths, so every "/topic/..." reference would
resolve to the domain root. This rewrites every internal absolute path to a
relative one, per page depth, so the copy works under any subpath.
"""
import os, re, json, shutil

ROOT = os.path.dirname(os.path.abspath(__file__))
SRC = os.path.join(ROOT, "site")
DST = os.path.join(ROOT, "docs")

NAMES = ("topic|topics|nav|img|category|specialties|app|amboss-alternative|"
         "analytics\\.js|chat\\.js|fb\\.js|llms\\.txt|llms-full\\.txt|sitemap\\.xml|robots\\.txt")
ATTR = re.compile(r'((?:href|src|action)=")/(?!/)')
JS = re.compile(r'(["\'`])/(%s)' % NAMES)
CSSURL = re.compile(r'url\(/(%s)' % NAMES)
JSONIMG = re.compile(r'"/img/')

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
                open(out, "w", encoding="utf-8", errors="surrogateescape").write(fix_html(text, prefix))
                n_html += 1
            elif f.endswith(".json") and rel.startswith("topics" + os.sep):
                # article data is rendered by pages two levels down (/topic/<slug>/)
                text = open(src, encoding="utf-8", errors="surrogateescape").read()
                open(out, "w", encoding="utf-8", errors="surrogateescape").write(JSONIMG.sub('"../../img/', text))
                n_json += 1
            else:
                shutil.copy2(src, out)
                n_other += 1
    open(os.path.join(DST, ".nojekyll"), "w").write("")
    print("docs/: %d html rewritten, %d article json rewritten, %d files copied" % (n_html, n_json, n_other))

if __name__ == "__main__":
    main()
