#!/usr/bin/env python3
"""Related topics for every article, built from the site's own material.

The relationships are computed once, here, from the article JSON in site/ and
written to docs/_dk/data/related.json as one compact file. The overlay reads
that file on a topic page and prints a short list at the foot of the article,
so no page ever compares articles in the browser.

What counts as "related" is the text itself: the title, the aliases, the
section headings and the body of every block, weighted so that a heading or an
alias says more than one sentence of prose. Two articles that share unusual
words score high; two that only share "patient" and "treatment" do not, because
the tokens are weighted by how rare they are across the whole library
(tf-idf cosine). On top of that:

  * an inline link between the two articles, in either direction, is the
    site's own statement that they belong together, so it lifts a pair a long
    way;
  * the same subcategory (the third field of the nav files) lifts a pair a
    little, and the same specialty a little less.

Nothing here looks at a title for a keyword match: a title only contributes
the words it is made of, like any other text.
"""
import json
import math
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_overlay  # noqa: E402

K = 6                 # related topics kept per article
MIN_SCORE = 0.055     # below this the pair is not worth showing
LINK_BONUS = 0.16     # an inline link in either direction
SUBCAT_BONUS = 0.045  # same subcategory
CAT_BONUS = 0.02      # same specialty

STOP = set("""
a about above after again against all also am an and any are as at be because been before being
below between both but by can could did do does doing down during each few for from further had
has have having he her here hers him his how i if in into is it its itself just more most my no
nor not now of off on once only or other our out over own same she should so some such than that
the their them then there these they this those through to too under until up very was we were
what when where which while who whom why will with would you your
patient patients may might must one two three also however therefore thus often usually may
within without among across per via etc eg ie vs see use used using used include includes
including present presents show shows shown given give gives made make makes take takes taken
""".split())

TOK = re.compile(r"[a-z][a-z0-9]+")
LINK = re.compile(r"\[\[(.+?)(?:\|(.+?))?\]\]")


def norm(s):
    return re.sub(r"\s+", " ", str(s or "")).strip().lower()


def tokens(text):
    out = []
    for t in TOK.findall(norm(text)):
        if len(t) < 3 or t in STOP:
            continue
        out.append(t)
    return out


def load_topics(src):
    d = os.path.join(src, "topics")
    topics = {}
    for name in sorted(os.listdir(d)):
        if not name.endswith(".json") or name == "index.json":
            continue
        slug = name[:-5]
        with open(os.path.join(d, name), encoding="utf-8") as fh:
            topics[slug] = json.load(fh)
    return topics


def doc_terms(data):
    """Weighted term counts: headings and aliases count for more than prose."""
    bag = {}

    def add(text, w):
        for t in tokens(text):
            bag[t] = bag.get(t, 0.0) + w

    add(data.get("title", ""), 2.0)
    for a in data.get("aliases") or []:
        add(a, 2.0)
    for sec in data.get("sections") or []:
        add(sec.get("title", ""), 3.0)
        for b in sec.get("blocks") or []:
            parts = []
            build_overlay.block_text(b, parts)
            add(" ".join(parts), 1.0)
    return bag


def links_of(data, resolve):
    out = set()
    blob = json.dumps(data)
    for m in LINK.finditer(blob):
        target = resolve(norm(m.group(1)))
        if target:
            out.add(target)
    return out


def main(src, dst):
    topics = load_topics(src)
    slugs = list(topics)
    by_title = {}
    by_alias = {}
    for s in slugs:
        by_title.setdefault(norm(topics[s].get("title", "")), s)
        for a in topics[s].get("aliases") or []:
            by_alias.setdefault(norm(a), s)

    def resolve(name):
        if name in topics:
            return name
        if name in by_title:
            return by_title[name]
        return by_alias.get(name)

    bags, meta, out_links = {}, {}, {}
    for s in slugs:
        d = topics[s]
        bags[s] = doc_terms(d)
        cat = d.get("category") or []
        meta[s] = (cat[0] if cat else "", cat[1] if len(cat) > 1 else "")
        out_links[s] = links_of(d, resolve)

    # document frequency -> idf
    df = {}
    for bag in bags.values():
        for t in bag:
            df[t] = df.get(t, 0) + 1
    n = len(slugs)
    idf = {t: math.log((n + 1.0) / (c + 0.5)) for t, c in df.items()}

    # tf-idf vectors, l2-normalised
    vec = {}
    for s, bag in bags.items():
        v = {}
        for t, c in bag.items():
            v[t] = (1.0 + math.log(c)) * idf[t]
        norm_ = math.sqrt(sum(x * x for x in v.values())) or 1.0
        vec[s] = {t: x / norm_ for t, x in v.items()}

    # inverted index for the cosine pass
    inv = {}
    for s, v in vec.items():
        for t, x in v.items():
            inv.setdefault(t, []).append((s, x))

    # Only a document's strongest terms can carry a relationship, and a term
    # held by a thousand articles says nothing about any pair, so both the
    # term list and the postings it walks are cut down here.
    TOP_TERMS = 80
    MAX_POSTINGS = 1200
    scores = {}
    for s, v in vec.items():
        acc = {}
        for t, x in sorted(v.items(), key=lambda kv: -kv[1])[:TOP_TERMS]:
            pl = inv.get(t)
            if not pl or len(pl) > MAX_POSTINGS:
                continue
            for other, y in pl:
                if other != s:
                    acc[other] = acc.get(other, 0.0) + x * y
        cat, sub = meta[s]
        linked = out_links[s]
        for other, cos in acc.items():
            ocat, osub = meta[other]
            score = cos
            if other in linked or s in out_links[other]:
                score += LINK_BONUS
            if sub and sub == osub:
                score += SUBCAT_BONUS
            if cat and cat == ocat:
                score += CAT_BONUS
            if score >= MIN_SCORE:
                scores.setdefault(s, []).append((score, other))

    # One table for every topic in the library and one row of numbers per
    # topic: [slug, title, subcategory] repeated inline would have made the
    # file five times the size, and a page only ever needs its own row.
    index = {s: i for i, s in enumerate(slugs)}
    table = [[s, topics[s].get("title", s), meta[s][1] or meta[s][0]] for s in slugs]
    rows = []
    for s in slugs:
        ranked = sorted(scores.get(s, []), key=lambda p: (-p[0], p[1]))[:K]
        rows.append([index[o] for _, o in ranked])

    payload = {"v": 1, "t": table, "r": rows}
    path = os.path.join(dst, "_dk", "data", "related.json")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, separators=(",", ":"), ensure_ascii=False)
    size = os.path.getsize(path)
    print("related: %d topics, %d links, %.1f KB" %
          (len(rows), sum(len(r) for r in rows), size / 1024.0))
    return payload


if __name__ == "__main__":
    root = os.path.dirname(HERE)
    main(os.path.join(root, "site"), os.path.join(root, "docs"))
