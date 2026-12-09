# DrKard — full site backup

A complete static copy of the public website **https://drkard.com/** (DrKard, a free medical
reference library), captured on **Wednesday 9 December 2026, 08:05–08:12 EET** (06:05–06:12 UTC).

**This capture is partial (9 December 2026).** It holds 1,834 of the site's 1,979 topics, their
1,834 article JSON files, and 5 of the site's 218 topic photos. The remaining 145 topics and 213
photos were deliberately left for a later pass; nothing was pushed for them.

## What is in here

- `site/` — the mirror, with the site's original paths preserved.
- `capture/` — the record of the crawl: `urls.txt` (every URL captured) and `manifest.json`
  (one entry per file, with path and size).

### Numbers at capture time

- **1,876 HTML pages**: 1,834 under `site/topic/` (1,833 written articles plus the `/topic/`
  landing page), 38 under `site/category/`, and the home page, `/specialties/`,
  `/amboss-alternative/` and `/app/`.
- **1,834 article data files** in `site/topics/*.json`. Each article page loads its body from
  its own JSON file, so the copy is only complete with these present.
- **37 specialty navigation files** in `site/nav/*.json`.
- 5 images, 3 JavaScript files, `llms.txt`, `llms-full.txt`, `sitemap.xml`, `robots.txt`.
- **3,759 files, 458 MiB (481 MB)** in total.

## How to open it locally

The article pages fetch their content with JavaScript, so the copy has to be served over HTTP
rather than opened as a `file://` path:

```
cd site
python3 -m http.server 8000
```

Then open <http://localhost:8000/>.

Browsing, the specialty index, article pages, the flowcharts, the study tools on each article and
the home-page search all work. Search is client-side over `site/topics/index.json`.

## Verified

The copy was served locally and checked with a headless browser: a saved article page renders its
full text, three calculators (NYHA, H2FPEF, Framingham criteria), three flowcharts with their
connector lines, nine tables with quiz buttons, ten pearls, its photo, and a working Study panel
(4 questions, 73 flashcards, 1 rapid-review row). Home-page search returns suggestions from the
local `topics/index.json`.

## What does not work offline

- Features that call the site's live API (`api.drkard.com`): source ratings, feedback,
  "suggest a source", the topic-request form and the email signup.
- Google Analytics, and the web fonts from `fonts.googleapis.com` (pages fall back to system fonts).
- Nothing else: there is no server-side rendering or database behind the article pages.

## Notes

- Links are exactly as the site publishes them (root-relative), so serve the copy with `site/`
  as the document root.
- The repository root is deliberately kept for the site's own source tree. The mirror lives
  entirely inside `site/`, so a source tree can be added at the root, or `site/` can be replaced
  by a fresh build, without touching anything else.
- Capture was made by following every URL in the site's `sitemap.xml` plus every internal link
  and asset found on those pages. No fetch failed.
