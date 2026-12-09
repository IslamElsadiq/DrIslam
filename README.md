# DrIslam — full site backup

A complete static copy of the public website **https://drkard.com/** (DrKard, a free medical
reference library), captured on **Wednesday 9 December 2026, 08:05–08:16 EET** (06:05–06:16 UTC)
and kept current by `sync.py`.

## What is in here

- `site/` — the mirror, with the site's original paths preserved.
- `capture/` — the record: `manifest.json` (one entry per file, with path and size),
  `urls.txt` (every URL captured) and `state.json` (every topic with the site's own `updated`
  date and the images it uses).
- `docs/` — the same mirror prepared for GitHub Pages (relative paths, works from a subpath).
- `sync.py` — the updater, and `build_pages.py` — the `docs/` builder. Both described below.

### Numbers at capture time

- **1,979 article pages** in `site/topic/<slug>/` — every topic the site's own index lists.
- **1,979 article data files** in `site/topics/<slug>.json`, plus `site/topics/index.json`.
  Each article page is only a text-only prerender until its JSON loads; the JSON holds the
  calculators, flowcharts, tables, practice questions, pearls and figures. Without it an article
  degrades to plain text, so both are here.
- **37 specialty navigation files** in `site/nav/*.json` (the related-topics map).
- **218 topic photos** in `site/img/topics/<slug>/*.webp`, plus 5 comparison-page images in
  `site/img/ref/`.
- 38 category pages, the home page, `/specialties/`, `/amboss-alternative/`, `/app/`, the generic
  `/topic/` template and the 404 page.
- `analytics.js`, `chat.js`, `fb.js`, `robots.txt`, `sitemap.xml`, `llms.txt`, `llms-full.txt`.
- **4,270 files, 512 MiB (537 MB)** in total.

## Verified

The copy was served locally and driven with a headless browser: a saved article page renders its
full text, three calculators (NYHA, H2FPEF, Framingham criteria), three flowcharts with their
connector lines, nine tables with quiz buttons, ten pearls, its photo, and a working Study panel
(4 questions, 73 flashcards, 1 rapid-review row). Home-page search returns suggestions from the
local `topics/index.json`. Every image referenced by the article data exists in the copy, and all
internal links in the saved pages resolve to files here.

## How to open it locally

The article pages fetch their content with JavaScript, so the copy has to be served over HTTP
rather than opened as a `file://` path:

```
cd site
python3 -m http.server 8000
```

Then open <http://localhost:8000/>.

## Keeping it current

```
python3 sync.py
```

`sync.py` reads `/topics/index.json` and `/sitemap.xml`, compares them with `capture/state.json`,
fetches only what is new or has a newer `updated` date (the article JSON, its page and its
images), refreshes the pages that change in place, then rewrites `capture/manifest.json` and
`capture/urls.txt`. It prints one summary line and exits 0 when it changed something, 1 when
nothing changed, so a scheduled run can commit and push only when there is something to push.
The repository is the record of what has been captured; no run depends on remembering another.

One deliberate difference from the live HTML: Cloudflare injects its analytics beacon
(`static.cloudflareinsights.com/beacon.min.js`) into responses at the edge. `sync.py` strips that
line, since it is not part of the site's own files, does nothing offline, and would otherwise make
every page look changed on every run.

## The DrIslam overlay (`docs/` only)

`docs/` is generated, never hand-edited: `python3 build_pages.py` rebuilds it from `site/`. It
rewrites paths for a subpath, then hands each page to `overlay/build_overlay.py`, which adds the
overlay and the rebrand below. `sync.py` calls the same builder, so a fresh sync reproduces both
without any follow-up step, and the saved pages in `site/` stay byte-identical to the capture.
`.overlay-cache/` holds the parsed index between builds and is git-ignored.

**Rebrand.** In `docs/` only, the site reads **DrIslam** instead of DrKard: page titles, the header
wordmark, meta and Open Graph titles, the JSON-LD organisation name, the home hero, and the app
and footer text, plus the titles inside `topics/*.json`. `drkard.com` and `api.drkard.com` are
real endpoints and are deliberately left alone, which is why the replacement pattern is
`DrKard(?!\.com)` and case-sensitive.

**What the overlay adds** (assets in `overlay/assets/`, data built into `docs/_dk/`):

- **Full-text search** over the article text, not just titles: `docs/_dk/data/idx/` (one shard per
  starting character, loaded on demand) and `txt/` (section titles and snippets). Hits show the
  topic and section and open the article at that section. The home page adds a "Found in the
  article text" block under the site's own suggestions.
- **Installable and offline**: `manifest.webmanifest`, `sw.js`, `_dk/offline.html`. Pages, article
  JSON and photos are cached as they are read, never up front (the mirror is ~530 MB), and the
  overlay's offline panel shows what is stored and clears it.
- **One review queue** across every topic at `_dk/review.html`, with the same Again / Hard / Good /
  Easy grading as the Study panel, a daily count and a new-card budget.
- **Export**: a print stylesheet (`@media print` in `ov.css`, plus a `dk-printprep` pass that fixes
  the flowchart column to 180 mm so the drawn connectors match the printed width) for paper or PDF,
  and Anki export of the flashcards as tab-separated text tagged `DrIslam::<slug>`.
- **Progress save and restore**: one JSON file with preferences, notes, bookmarks, quiz scores and
  review state, written from the overlay's Export button and read back by Import.

Verified by serving `docs/` from a subpath and driving it in a headless browser: search returns
53 hits for "hepcidin" and 137 for "tourniquet" with the right sections, a review card grades and
advances, `abcde-approach` prints to 24 A4 pages with its flowchart intact, Anki export produces
26 rows for that article, progress export downloads and re-imports, and with the network cut the
article still renders from cache.

## GitHub Pages copy (`docs/`)

`docs/` holds the same mirror with every internal absolute path rewritten to a relative one, so it
works when served from a project subpath such as <https://islamelsadiq.github.io/MedLibrary/>
instead of the domain root. Rebuild it with:

```
python3 build_pages.py
```

To publish, in the repository: Settings → Pages → Source "Deploy from a branch", branch `main`,
folder `/docs`. The site is then at <https://islamelsadiq.github.io/MedLibrary/>.

Rewritten: `href`/`src`/`action` attributes, the inline scripts' `fetch()` targets (`/topics/...`,
`/nav/...`), `url(/img/...)` in inline CSS, and the `"/img/..."` paths inside the article JSON,
which the article page two levels down resolves. Absolute URLs that belong to the live site
(canonical, `og:`, JSON-LD) are left alone.

`docs/` is a build output: `sync.py` updates `site/` and then regenerates `docs/` with
`build_pages.py` whenever it changed something, so a sync commit keeps both copies in step.

## What does not work offline

- Features that call the site's live API (`api.drkard.com`): the assistant chat, feedback,
  source ratings and their counts, "suggest a source", topic requests, the email signup and the
  app waitlist. They fail quietly, as they would with the API down.
- Google Analytics, the PostHog proxy, and the web fonts from `fonts.googleapis.com`
  (pages fall back to system fonts).

## Notes

- Links are exactly as the site publishes them (root-relative), so serve the copy with `site/`
  as the document root.
- The repository root is deliberately kept for the site's own source tree. The mirror lives
  entirely inside `site/`, so a source tree can be added at the root, or `site/` can be replaced
  by a fresh build, without touching anything else.
- Capture followed every URL in the site's `sitemap.xml` plus every internal link and asset found
  on those pages, then enumerated the rest from `topics/index.json` (which lists more topics than
  the sitemap) and read every photo path out of the article JSON. No fetch failed.
