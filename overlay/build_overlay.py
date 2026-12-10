#!/usr/bin/env python3
"""The DrIslam overlay: everything added on top of the capture.

build_pages.py calls this while it writes docs/. It does four things, all of
them inside docs/ so the mirror in site/ stays byte-identical to the capture:

1. rebrand()    rewrites the DrKard name to DrIslam in the Pages copy only,
                leaving drkard.com / api.drkard.com (real endpoints) alone.
2. inject()     adds the overlay stylesheet, script and web-app manifest to
                every page's <head>.
3. copy_assets() puts the overlay's files (script, styles, service worker,
                manifest, icons, review page) into docs/.
4. build_data() builds the full-text index and the flashcard counts from
                site/topics/*.json.
5. build_related.main() (build_related.py) works out each article's related
                topics from the same JSON and writes docs/_dk/data/related.json.

sync.py regenerates docs/ through build_pages.py whenever it changes
something, so a sync keeps the overlay in place without extra steps.
"""
import base64
import hashlib
import json
import os
import re
import shutil

HERE = os.path.dirname(os.path.abspath(__file__))
ASSETS = os.path.join(HERE, "assets")
SHARD = 700  # sections per text shard

# ---------------------------------------------------------------- rebranding
BRAND = re.compile(r"DrKard(?!\.com)")


def rebrand(text):
    """DrKard -> DrIslam, except inside the real drkard.com endpoints."""
    return BRAND.sub("DrIslam", text)


# ---------------------------------------------------------------- injection
HEAD = (
    '<link rel="manifest" href="{p}manifest.webmanifest">\n'
    '<link rel="stylesheet" href="{p}_dk/ov.css">\n'
    '<script defer src="{p}_dk/ov.js"></script>\n'
)


def inject(text, prefix):
    """Add the overlay to a page's <head>. Idempotent."""
    if "_dk/ov.js" in text:
        return text
    at = text.lower().rfind("</head>")
    if at < 0:
        return text
    return text[:at] + HEAD.format(p=prefix) + text[at:]


# ---------------------------------------------------------------- assets
def copy_assets(dst):
    dk = os.path.join(dst, "_dk")
    os.makedirs(dk, exist_ok=True)
    for name in ("ov.css", "ov.js", "review.html", "review.js", "offline.html"):
        shutil.copy2(os.path.join(ASSETS, name), os.path.join(dk, name))
    for name in ("sw.js", "manifest.webmanifest"):
        shutil.copy2(os.path.join(ASSETS, name), os.path.join(dst, name))
    icons_dst = os.path.join(dst, "icons")
    os.makedirs(icons_dst, exist_ok=True)
    icons_src = os.path.join(ASSETS, "icons")
    for name in sorted(os.listdir(icons_src)):
        if name.endswith(".png"):
            shutil.copy2(os.path.join(icons_src, name), os.path.join(icons_dst, name))


# ---------------------------------------------------------------- text of a block
CITE = re.compile(r"\s*\{[\d,\s\u2013-]+\}")
LINK = re.compile(r"\[\[(.+?)(?:\|(.+?))?\]\]")


def plain(value):
    s = CITE.sub("", str(value))
    s = LINK.sub(lambda m: m.group(2) or m.group(1), s)
    s = s.replace("==", "").replace("^^", "").replace("**", "").replace("*", "")
    return s


def _list_text(items, out):
    for it in items or []:
        if isinstance(it, list):
            _list_text(it, out)
        else:
            out.append(plain(it))


def block_text(b, out):
    if "p" in b:
        out.append(plain(b["p"]))
    elif "h" in b:
        out.append(plain(b["h"]))
    elif "h4" in b:
        out.append(plain(b["h4"]))
    elif "ul" in b:
        _list_text(b["ul"], out)
    elif "pearl" in b:
        out.append(plain(b["pearl"].get("text", "")))
    elif "table" in b:
        t = b["table"]
        out.append(plain(t.get("title", "")))
        out.append(plain(t.get("label", "")))
        out.extend(plain(c) for c in t.get("cols", []))
        for r in t.get("rows", []):
            out.append(plain(r.get("label", "")))
            out.extend(plain(c) for c in r.get("cells", []))
    elif "rapid" in b:
        r = b["rapid"]
        out.append(plain(r.get("title", "")))
        out.extend(plain(c) for c in r.get("cols", []))
        for row in r.get("rows", []):
            out.extend(plain(c) for c in row)
    elif "mcq" in b:
        m = b["mcq"]
        out.append(plain(m.get("q", "")))
        out.extend(plain(o) for o in m.get("options", []))
        out.append(plain(m.get("why", "")))
    elif "calc" in b:
        c = b["calc"]
        out.append(plain(c.get("title", "")))
        for it in c.get("items", []):
            out.append(plain(it.get("t", "")))
            for opt in it.get("opts", []):
                if opt:
                    out.append(plain(opt[0]))
        for band in c.get("bands", []):
            out.append(plain(band.get("t", "")))
    elif "flow" in b:
        f = b["flow"]
        out.append(plain(f.get("title", "")))
        for n in f.get("nodes", []):
            out.append(plain(n.get("t", "")))
            _list_text(n.get("items"), out)
    elif "mindmap" in b:
        mm = b["mindmap"]
        out.append(plain(mm.get("root", "")))
        for n in mm.get("nodes", []):
            out.append(plain(n.get("t", "")))
            out.append(plain(n.get("s", "")))
            _list_text(n.get("c"), out)
    elif "figure" in b:
        f = b["figure"]
        out.append(plain(f.get("caption", "")))
        out.append(plain(f.get("alt", "")))


def card_count(d):
    n = 0
    for sec in d.get("sections", []):
        for b in sec.get("blocks", []):
            if "table" in b:
                n += sum(1 for r in b["table"].get("rows", []) if not r.get("group") and r.get("cells"))
            elif "rapid" in b:
                n += len(b["rapid"].get("rows", []))
    return n


# ---------------------------------------------------------------- index build
TOK = re.compile(r"[a-z0-9]+")


def _varint(n):
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def _encode(ids):
    raw = bytearray()
    prev = 0
    for i in ids:
        raw += _varint(i - prev)
        prev = i
    return base64.b64encode(bytes(raw)).decode("ascii")


def topic_files(src):
    d = os.path.join(src, "topics")
    names = [n for n in sorted(os.listdir(d)) if n.endswith(".json") and n != "index.json"]
    return [os.path.join(d, n) for n in names]


def fingerprint(files):
    h = hashlib.sha256()
    h.update(b"v2")
    for p in files:
        st = os.stat(p)
        h.update(("%s:%d:%d\n" % (os.path.basename(p), st.st_size, int(st.st_mtime))).encode())
    return h.hexdigest()[:32]


def _build_into(out_dir, files):
    topics, sections, cards = [], [], []
    postings = {}
    for path in files:
        with open(path, encoding="utf-8") as fh:
            d = json.load(fh)
        slug = os.path.basename(path)[:-5]
        ti = len(topics)
        topics.append([slug, d.get("title", slug), d.get("category", []) or []])
        cards.append([slug, d.get("title", slug), card_count(d)])
        for sec in d.get("sections", []):
            parts = []
            for b in sec.get("blocks", []):
                block_text(b, parts)
            text = re.sub(r"\s+", " ", " ".join(p for p in parts if p)).strip()
            sections.append([ti, len(sections), sec.get("id", ""), plain(sec.get("title", "")), text])
    # postings over section text, section title, topic title and aliases
    for i, s in enumerate(sections):
        ti = s[0]
        hay = " ".join([s[4], s[3], topics[ti][1], " ".join(topics[ti][2])]).lower()
        for tok in set(TOK.findall(hay)):
            if len(tok) < 2:
                continue
            postings.setdefault(tok, []).append(i)

    os.makedirs(os.path.join(out_dir, "idx"), exist_ok=True)
    os.makedirs(os.path.join(out_dir, "txt"), exist_ok=True)
    shards = {}
    for tok, ids in postings.items():
        key = tok[0] if tok[0].isalnum() else "_"
        shards.setdefault(key, {})[tok] = _encode(ids)
    for key, table in shards.items():
        with open(os.path.join(out_dir, "idx", key + ".json"), "w") as fh:
            json.dump(table, fh, separators=(",", ":"))

    for n in range(0, len(sections), SHARD):
        chunk = sections[n:n + SHARD]
        with open(os.path.join(out_dir, "txt", str(n // SHARD) + ".json"), "w") as fh:
            json.dump(chunk, fh, separators=(",", ":"), ensure_ascii=False)

    with open(os.path.join(out_dir, "topics.json"), "w") as fh:
        json.dump(topics, fh, separators=(",", ":"), ensure_ascii=False)
    with open(os.path.join(out_dir, "cards.json"), "w") as fh:
        json.dump(cards, fh, separators=(",", ":"), ensure_ascii=False)
    meta = {
        "version": 1, "shard": SHARD, "topics": len(topics), "sections": len(sections),
        "tokens": len(postings), "cards": sum(c[2] for c in cards),
    }
    with open(os.path.join(out_dir, "meta.json"), "w") as fh:
        json.dump(meta, fh, separators=(",", ":"))
    return meta


def build_data(src, dst, cache_root=None):
    files = topic_files(src)
    out = os.path.join(dst, "_dk", "data")
    os.makedirs(out, exist_ok=True)
    fp = fingerprint(files)
    cache = os.path.join(cache_root, "data") if cache_root else None
    stamp = os.path.join(cache_root, "fingerprint") if cache_root else None
    if cache and stamp and os.path.isdir(cache) and os.path.exists(stamp):
        with open(stamp) as fh:
            if fh.read().strip() == fp:
                shutil.copytree(cache, out, dirs_exist_ok=True)
                with open(os.path.join(out, "meta.json")) as fh:
                    return json.load(fh)
    if cache:
        if os.path.isdir(cache):
            shutil.rmtree(cache)
        os.makedirs(cache, exist_ok=True)
        meta = _build_into(cache, files)
        with open(stamp, "w") as fh:
            fh.write(fp)
        shutil.copytree(cache, out, dirs_exist_ok=True)
        return meta
    return _build_into(out, files)


# ---------------------------------------------------------------- entry point
def apply(src, dst, cache_root=None):
    copy_assets(dst)
    meta = build_data(src, dst, cache_root)
    print("overlay: %d topics, %d sections indexed, %d tokens, %d cards" %
          (meta["topics"], meta["sections"], meta["tokens"], meta["cards"]))
    # imported here: build_related imports this module for block_text()
    import build_related
    build_related.main(src, dst)
    return meta
