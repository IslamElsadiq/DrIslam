#!/usr/bin/env python3
"""Bring the DrKard mirror up to date with the live site.

The repository is the record: capture/state.json lists every topic with the
site's own 'updated' date and the image paths it referenced, and the files in
site/ are the copy. A run fetches /topics/index.json and /sitemap.xml, works
out what is new or newer, fetches only that, rewrites capture/manifest.json and
capture/urls.txt, and prints one summary line. It never needs memory of an
earlier run.
"""
import os, re, sys, json, gzip, urllib.request, urllib.parse, urllib.error
from concurrent.futures import ThreadPoolExecutor

BASE = "https://drkard.com"
ROOT = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.join(ROOT, "site")
STATE = os.path.join(ROOT, "capture", "state.json")
UA = {"User-Agent": "Mozilla/5.0 (DrKard backup sync)", "Accept-Encoding": "gzip"}

def fetch(path, tries=3):
    for i in range(tries):
        try:
            req = urllib.request.Request(BASE + urllib.parse.quote(path), headers=UA)
            with urllib.request.urlopen(req, timeout=45) as r:
                d = r.read()
                if r.headers.get("Content-Encoding") == "gzip":
                    d = gzip.decompress(d)
                return r.status, d
        except urllib.error.HTTPError as e:
            return e.code, e.read()
        except Exception:
            if i == tries - 1:
                return None, None
    return None, None

BEACON = re.compile(rb'<script[^>]*static\.cloudflareinsights\.com/beacon\.min\.js[^>]*></script>\s*')

def clean(rel, data):
    """Drop the analytics beacon Cloudflare injects into HTML at the edge.

    It is added per response, is not part of the site's own files, and does
    nothing offline, so leaving it in would make every page look changed on
    every run.
    """
    if rel.endswith('.html') or rel.endswith('/'):
        return BEACON.sub(b'', data)
    return data

def write(rel, data):
    data = clean(rel, data)
    p = os.path.join(SITE, rel.lstrip("/"))
    if rel.endswith("/"):
        p = os.path.join(p, "index.html")
    os.makedirs(os.path.dirname(p), exist_ok=True)
    if os.path.exists(p) and open(p, "rb").read() == data:
        return False
    open(p, "wb").write(data)
    return True

def main():
    os.makedirs(os.path.join(ROOT, "capture"), exist_ok=True)
    state = json.load(open(STATE)) if os.path.exists(STATE) else {"topics": {}, "static": []}
    changed, added, updated, img_new, fails = [], [], [], [], []

    # 1. index.json and sitemap are the enumeration source
    st, idx_bytes = fetch("/topics/index.json")
    if st != 200 or not idx_bytes:
        print("SYNC: failed to fetch /topics/index.json (status %s) - nothing changed" % st)
        return 2
    if write("topics/index.json", idx_bytes):
        changed.append("topics/index.json")
    index = json.loads(idx_bytes)
    topics = {x["s"]: x for x in index["topics"]}

    st, sm = fetch("/sitemap.xml")
    if st == 200 and sm:
        if write("sitemap.xml", sm):
            changed.append("sitemap.xml")
        sitemap_urls = re.findall(r"<loc>([^<]+)</loc>", sm.decode("utf-8", "replace"))
    else:
        sitemap_urls = []
        fails.append("sitemap.xml")

    # 2. static files that change in place
    static = ["/", "/specialties/", "/amboss-alternative/", "/app/", "/topic/",
              "/analytics.js", "/chat.js", "/fb.js", "/robots.txt", "/llms.txt", "/llms-full.txt"]
    for path in static:
        st, d = fetch(path)
        if st == 200 and d:
            if write(path if path.endswith("/") else path, d):
                changed.append(path)
        else:
            fails.append(path)
    st, d = fetch("/this-page-does-not-exist-drkard-sync-check")
    if d:
        if write("/404.html", d):
            changed.append("/404.html")

    # 3. category pages and their nav data
    cats = sorted({u.rstrip("/").split("/")[-1] for u in sitemap_urls if "/category/" in u})
    cats = cats or sorted({x["c"] for x in topics.values() if x.get("c")})
    for slug in cats:
        st, d = fetch("/category/%s/" % slug)
        if st == 200 and d and write("/category/%s/" % slug, d):
            changed.append("/category/%s/" % slug)
        st, d = fetch("/nav/%s.json" % slug)
        if st == 200 and d and write("/nav/%s.json" % slug, d):
            changed.append("/nav/%s.json" % slug)

    # 4. topics: new or newer by the site's own 'updated' date
    todo = [s for s, t in topics.items()
            if s not in state["topics"] or state["topics"][s].get("u") != t.get("u")
            or not os.path.exists(os.path.join(SITE, "topics", s + ".json"))]

    def pull(slug):
        st, js = fetch("/topics/%s.json" % slug)
        if st != 200 or not js:
            return slug, "json:%s" % st, []
        imgs = sorted(set(re.findall(r"/img/[A-Za-z0-9_\-/\.%]+\.(?:webp|png|jpg|jpeg|svg|gif)",
                                     js.decode("utf-8", "replace"))))
        ok = [write("/topics/%s.json" % slug, js)]
        st2, page = fetch("/topic/%s/" % slug)
        if st2 == 200 and page:
            ok.append(write("/topic/%s/" % slug, page))
        return slug, None, (imgs if ok else [])

    got_images = set()
    with ThreadPoolExecutor(max_workers=6) as ex:
        for slug, err, imgs in ex.map(pull, todo):
            if err:
                fails.append("%s (%s)" % (slug, err))
                continue
            if slug in state["topics"]:
                updated.append(slug)
            else:
                added.append(slug)
            got_images.update(imgs)

    # every image the current topic files reference, fetched if absent
    refs = set()
    for slug, meta in list(state["topics"].items()) + [(s, {"images": []}) for s in added]:
        refs.update(meta.get("images", []))
    refs.update(got_images)
    for path in sorted(refs):
        local = os.path.join(SITE, path.lstrip("/"))
        if os.path.exists(local) and local not in [os.path.join(SITE, c.lstrip("/")) for c in changed]:
            continue
        st, d = fetch(path)
        if st == 200 and d and write(path, d):
            img_new.append(path)
        elif st != 200:
            fails.append(path)

    # 5. record state for every topic (image lists refreshed for what we pulled)
    new_state = {}
    for slug, t in topics.items():
        imgs = state["topics"].get(slug, {}).get("images", [])
        p = os.path.join(SITE, "topics", slug + ".json")
        if os.path.exists(p):
            imgs = sorted(set(re.findall(r"/img/[A-Za-z0-9_\-/\.%]+\.(?:webp|png|jpg|jpeg|svg|gif)",
                                         open(p, encoding="utf-8", errors="replace").read())))
        new_state[slug] = {"u": t.get("u"), "images": imgs}
    state["topics"] = new_state
    state["static"] = static
    state["last_run"] = __import__("datetime").datetime.now().astimezone().isoformat(timespec="seconds")
    json.dump(state, open(STATE, "w"), indent=0, sort_keys=True)

    # 6. manifest and url list describe the files on disk
    files = []
    for dp, _, fs in os.walk(SITE):
        for f in fs:
            p = os.path.join(dp, f)
            rel = os.path.relpath(p, SITE)
            u = "/" + rel.replace(os.sep, "/")
            if u.endswith("/index.html"):
                u = u[: -len("index.html")]
            files.append({"url": u, "path": rel.replace(os.sep, "/"), "bytes": os.path.getsize(p)})
    files.sort(key=lambda x: x["url"])
    json.dump({"site": BASE, "file_count": len(files),
               "total_bytes": sum(x["bytes"] for x in files), "files": files},
              open(os.path.join(ROOT, "capture", "manifest.json"), "w"), indent=1)
    open(os.path.join(ROOT, "capture", "urls.txt"), "w").write(
        "\n".join(BASE + x["url"] for x in files) + "\n")

    # the Pages build is generated from site/, so refresh it when anything changed
    if added or updated or img_new or changed:
        import subprocess
        subprocess.run([sys.executable, os.path.join(ROOT, "build_pages.py")], check=False)

    print("SYNC: topics=%d new=%d updated=%d images_fetched=%d other_files_changed=%d failed=%d"
          % (len(topics), len(added), len(updated), len(img_new),
             len([c for c in changed]), len(fails)))
    if added:
        print("NEW:", " ".join(added[:20]))
    if fails:
        print("FAILED:", " ".join(fails[:20]))
    return 0 if (added or updated or img_new or changed) else 1

if __name__ == "__main__":
    sys.exit(main())
