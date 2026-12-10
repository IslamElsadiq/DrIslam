#!/usr/bin/env python3
"""The DrIslam overlay: everything added on top of the capture.

build_pages.py calls this while it writes docs/. It does four things, all of
them inside docs/ so the mirror in site/ stays byte-identical to the capture:

1. rebrand()    rewrites the DrKard name to DrIslam in the Pages copy only,
                leaving drkard.com / api.drkard.com (real endpoints) alone.
                Pages go through it directly; the site's own scripts go through
                copy_asset(), so chat.js and fb.js are rebranded too.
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


def copy_asset(src, dst):
    """Copy one of the site's own assets into docs/.

    HTML is rebranded by build_pages.py, but the shared scripts carry the site
    name in their own user-visible strings, so a plain copy would leave a
    widget calling itself DrKard. They are rebranded here too, which keeps the
    name consistent and survives every later sync; everything else is copied
    byte for byte.
    """
    if src.endswith((".js", ".xml", ".txt")):
        with open(src, encoding="utf-8", errors="surrogateescape") as fh:
            text = fh.read()
        # the sitemap, llms.txt and robots.txt list this site's own pages, so
        # their addresses point here too
        new = own_hosts(rebrand(text))
        if new != text:
            with open(dst, "w", encoding="utf-8", errors="surrogateescape") as fh:
                fh.write(new)
            return
    shutil.copy2(src, dst)


# ---------------------------------------------------------------- nothing leaves
# The site sends things to its own backend: feedback, reader ratings, topic
# requests, an app waitlist, reviews, a chat, Google Analytics through
# analytics.js, and Google Translate through lang.js. This copy keeps none of
# it. strip_offsite() removes those tags from every page as it is written,
# clean.css hides their controls before the first paint, clean.js takes them out
# of the DOM, and the guard below stops any off-origin request that the site's
# own inline scripts still try, so the network panel stays empty either way.
# Google Fonts is replaced by the same Inter files served from this copy.

GUARD = (
    '<script>/* nothing leaves this copy */\n'
    '(function(){var O=location.origin;'
    'function off(u){try{return new URL(u,location.href).origin!==O}catch(e){return false}}'
    'var f=window.fetch;window.fetch=function(i,n){var u=typeof i==="string"?i:(i&&i.url)||"";'
    'if(off(u))return Promise.reject(new Error("blocked: off-origin request"));'
    'return f.apply(this,arguments)};'
    'var o=XMLHttpRequest.prototype.open;XMLHttpRequest.prototype.open=function(m,u){'
    'this.__off=off(u);if(!this.__off)return o.apply(this,arguments)};'
    'var s=XMLHttpRequest.prototype.send;XMLHttpRequest.prototype.send=function(){'
    'if(this.__off)return;return s.apply(this,arguments)};'
    'if(navigator.sendBeacon){var b=navigator.sendBeacon.bind(navigator);'
    'navigator.sendBeacon=function(u,d){return off(u)?false:b(u,d)}}'
    '})();</script>\n'
)

LOCAL_HEAD = (
    '<link rel="stylesheet" href="{p}_dk/fonts.css">\n'
    '<link rel="stylesheet" href="{p}_dk/clean.css">\n'
    '<script defer src="{p}_dk/clean.js"></script>\n'
)

GTAG = re.compile(r"<script>\s*window\.dataLayer.*?</script>\s*", re.S)
OFFSITE_SCRIPT = re.compile(r'<script\b[^>]*\bsrc="https?://[^"]*"[^>]*>\s*</script>\s*', re.I)
BACKEND_SCRIPT = re.compile(
    r'<script\b[^>]*\bsrc="[^"]*(?:analytics|chat|fb|lang)\.js"[^>]*>\s*</script>\s*', re.I)
LINK_TAG = re.compile(r"<link\b[^>]*>\s*", re.I)
HEAD_TAG = re.compile(r"<head[^>]*>", re.I)
ABS_SRC = re.compile(r'(\bsrc=")https://drkard\.com/')
REQUEST_RELS = {"stylesheet", "preconnect", "dns-prefetch", "preload", "prefetch",
                "modulepreload", "icon", "shortcut", "apple-touch-icon", "manifest"}


def _drop_link(m):
    """Keep link tags that are metadata; drop the ones that fetch something off-site."""
    tag = m.group(0)
    rel = re.search(r'rel="([^"]*)"', tag, re.I)
    href = re.search(r'href="([^"]*)"', tag, re.I)
    if not rel or not href:
        return tag
    rels = {r.strip().lower() for r in rel.group(1).split()}
    if rels & REQUEST_RELS and re.match(r"https?://", href.group(1), re.I):
        return ""
    return tag


# ---------------------------------------------------------------- own addresses
# The copy is its own site: every address it carries for itself (canonical,
# og:url, the structured data, the sitemap) points here, not at the original.
# Otherwise a crawler is told these pages are duplicates of drkard.com.
OWN = "https://islamelsadiq.github.io/DrIslam"
OWN_RE = re.compile(r"https://drkard\.com(?=[/\"'<\s)])")
BACKEND_HOSTS = ("api.drkard.com", "e.drkard.com")
BACKEND_CONST = re.compile(r'["\']https://(?:api|e)\.drkard\.com["\']')
NO_SERVER = 'Promise.reject(new Error("No server on this copy"))'
SCRIPT_BLOCK = re.compile(r"<script\b[^>]*>([\s\S]*?)</script>", re.I)
WAITLIST_FORM = re.compile(r'<form\b[^>]*\bid="nf"', re.I)
WAITLIST_PICKER = re.compile(r'<div\b[^>]*\bclass="plat"', re.I)


def own_hosts(text):
    """Point every self-referencing address at this copy."""
    return OWN_RE.sub(OWN, text)


def _js_string_end(s, i):
    q = s[i]
    i += 1
    while i < len(s):
        if s[i] == "\\":
            i += 2
            continue
        if s[i] == q:
            return i + 1
        i += 1
    return i


def _js_call_end(s, i):
    """i points at '('; return the index just past its matching ')'."""
    depth = 0
    while i < len(s):
        c = s[i]
        if c in "\"'`":
            i = _js_string_end(s, i)
            continue
        if c in "([{":
            depth += 1
        elif c in ")]}":
            depth -= 1
            if depth == 0:
                return i + 1
        i += 1
    return -1


def drop_backend_calls(text):
    """Take the backend call sites out of inline scripts, address included.

    The guard in the head already stops these requests, but the address has no
    business in the file either. Each call that names a backend host becomes a
    rejected promise, so the surrounding code keeps working the way it does
    when the request fails.
    """
    out = []
    i = 0
    while True:
        j = text.find("fetch(", i)
        if j < 0:
            out.append(text[i:])
            break
        end = _js_call_end(text, j + len("fetch(") - 1)
        if end < 0:
            out.append(text[i:])
            break
        call = text[j:end]
        out.append(text[i:j])
        out.append(NO_SERVER if any(h in call for h in BACKEND_HOSTS) else call)
        i = end
    text = "".join(out)
    # a backend address kept anywhere else (a constant, a comment) goes too; the
    # reserved .invalid name can never reach a server even if something calls it
    for host in BACKEND_HOSTS:
        text = text.replace("https://" + host, "https://no-server.invalid")
        text = text.replace("//" + host, "//no-server.invalid")
        text = text.replace(host, "no-server.invalid")
    return text


def _drop_element(text, pattern):
    """Remove an element and everything nested inside it."""
    m = pattern.search(text)
    if not m:
        return text
    tag = re.match(r"<([a-zA-Z0-9]+)", text[m.start():]).group(1)
    depth = 0
    i = m.start()
    open_re = re.compile(r"<%s\b" % tag, re.I)
    close_re = re.compile(r"</%s\s*>" % tag, re.I)
    while i < len(text):
        o = open_re.search(text, i)
        c = close_re.search(text, i)
        if not c:
            return text
        if o and o.start() < c.start():
            depth += 1
            i = o.end()
        else:
            depth -= 1
            i = c.end()
            if depth == 0:
                return text[:m.start()] + text[i:]
    return text


def strip_offsite(text, prefix):
    """Remove everything on a page that would talk to another server. Idempotent."""
    if "nothing leaves this copy" not in text:
        text = GTAG.sub("", text)
        text = OFFSITE_SCRIPT.sub("", text)
        text = BACKEND_SCRIPT.sub("", text)
        text = LINK_TAG.sub(_drop_link, text)
        # a few articles point their photos at the live site by absolute URL
        text = ABS_SRC.sub(lambda m: m.group(1) + prefix, text)
        m = HEAD_TAG.search(text)
        if m:
            text = text[:m.end()] + "\n" + GUARD + LOCAL_HEAD.format(p=prefix) + text[m.end():]
    had_backend = any(h in text for h in BACKEND_HOSTS)
    if had_backend and WAITLIST_FORM.search(text):
        # the app page's inline script is a client for the waitlist backend and
        # nothing else, so with the backend gone the script goes with it
        text = SCRIPT_BLOCK.sub(
            lambda m: "" if any(h in m.group(1) for h in BACKEND_HOSTS) else m.group(0), text)
    text = drop_backend_calls(text)
    if had_backend:
        # the app page's notify form and platform picker exist only to post to
        # the backend; with the backend gone they would be a form that lies
        text = _drop_element(text, WAITLIST_FORM)
        text = _drop_element(text, WAITLIST_PICKER)
        text = re.sub(r"One email on launch day\. No spam, unsubscribe any time\.\s*·\s*", "", text)
    # the site's own name in copy, where it is written as the bare domain
    text = text.replace(">drkard.com<", ">DrIslam<")
    return own_hosts(text)


# ---------------------------------------------------------------- assets
def copy_assets(dst):
    dk = os.path.join(dst, "_dk")
    os.makedirs(dk, exist_ok=True)
    for name in ("ov.css", "ov.js", "review.html", "review.js", "offline.html",
                 "clean.css", "clean.js", "fonts.css"):
        shutil.copy2(os.path.join(ASSETS, name), os.path.join(dk, name))
    fonts_dst = os.path.join(dk, "fonts")
    os.makedirs(fonts_dst, exist_ok=True)
    for name in sorted(os.listdir(os.path.join(ASSETS, "fonts"))):
        shutil.copy2(os.path.join(ASSETS, "fonts", name), os.path.join(fonts_dst, name))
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
