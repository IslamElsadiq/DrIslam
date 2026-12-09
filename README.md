# DrKard — full site backup

A complete static copy of the public website **https://drkard.com/** (DrKard, a free medical
reference library), captured on **Wednesday 9 December 2026, 08:05–08:16 EET** (06:05–06:16 UTC).

## What is in here

- `site/` — the mirror, with the site's original paths preserved.
- `capture/` — the record of the crawl: `urls.txt` (every URL captured) and `manifest.json`
  (one entry per file, with path and size).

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
