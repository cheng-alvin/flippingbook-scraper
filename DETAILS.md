# Technical details

This is the deep-dive companion to [README.md](README.md). For usage, see the
README — everything here is the intricate stuff.

## How it works

| Step | What happens |
|------|--------------|
| 1. Probe viewer | Puppeteer opens `<book>/1/` and records network responses. |
| 2. Capture signature | The viewer requests CDN assets with a CloudFront signed query (`Policy`/`Signature`/`Key-Pair-Id`). Its policy is a wildcard over `…/data/*`, so one captured query unlocks every page asset. |
| 3. Download assets | All selected pages' JPEG substrates + SVG vector layers are downloaded in parallel (with retries, incremental caching, and automatic signature refresh if the policy expires). Missing vector layers (covers, image-only pages) are tolerated. |
| 4. Compose PDF | Each batch of pages is rendered to PDF in Chromium at exact A4 geometry, then merged into the final PDF. |
| 5. Verify | `scripts/verify-pdf.js` uses pdf.js to check page count/size, render pages to PNG, and extract text. |

## The two layers

Each page is reconstructed from the same assets the viewer uses:

1. **Raster substrate** — `common/page-html5-substrates/pageNNNN_4.jpg`
   (1451×2050 px, the highest available quality tier `_4`).
2. **Vector text layer** — `common/page-vectorlayers/NNNN.svg`
   (A4 595.276×841.89 pt, real `<text>` elements with embedded WOFF fonts).

Both are composited on an A4 page and printed via Chromium's PDF engine, so
text stays **vector, selectable and searchable**, while images/diagrams come
from the high-resolution raster. Batches are merged with `pdf-lib`.

## Project layout

```
src/
  cli.js       Argument parsing, orchestration, progress output
  book.js      Puppeteer viewer session: title, page count, signed CDN query, refresh
  assets.js    Parallel asset downloader (resume, retries, signature refresh)
  pdf.js       A4 composition (raster + SVG), batch printing, pdf-lib merge
scripts/
  screenshot-page.js   First test: screenshot the first page div to PNG
  verify-pdf.js        Dev helper: inspect/render/extract text from a PDF (pdf.js)
output/
  page-1.png            Screenshot test of the first page
  <slug>.pdf            Archived publication
  assets/<slug>/        Cached substrates, vectors, PDF batches
```

## Notes

- The signed CDN query captured from the viewer is short-lived (~1 hour);
  the downloader refreshes it automatically when CloudFront reports expiry.
- FlippingBook occasionally updates its viewer; if asset paths change, check
  the network tab for the `page-html5-substrates/` and `page-vectorlayers/`
  paths and adjust `src/assets.js`.
