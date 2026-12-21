# flippingbook-scraper

A Node.js CLI that archives a **FlippingBook** (`*.cld.bz`) publication into a
single, high-quality PDF using Puppeteer.

Instead of screenshotting the viewer (low resolution, UI chrome included), it
reconstructs each page from the same assets the viewer uses:

1. **Raster substrate** — `common/page-html5-substrates/pageNNNN_4.jpg`
   (1451×2050 px, the highest available quality tier `_4`).
2. **Vector text layer** — `common/page-vectorlayers/NNNN.svg`
   (A4 595.276×841.89 pt, real `<text>` elements with embedded WOFF fonts).

Both are composited on an A4 page and printed via Chromium's PDF engine, so
text stays **vector, selectable and searchable**, while images/diagrams come
from the high-resolution raster. Batches are merged with `pdf-lib`.

## How it works

| Step | What happens |
|------|--------------|
| 1. Probe viewer | Puppeteer opens `<book>/1/` and records network responses. |
| 2. Capture signature | The viewer requests CDN assets with a CloudFront signed query (`Policy`/`Signature`/`Key-Pair-Id`). Its policy is a wildcard over `…/data/*`, so one captured query unlocks every page asset. |
| 3. Download assets | All selected pages' JPEG substrates + SVG vector layers are downloaded in parallel (with retries, incremental caching, and automatic signature refresh if the policy expires). Missing vector layers (covers, image-only pages) are tolerated. |
| 4. Compose PDF | Each batch of pages is rendered to PDF in Chromium at exact A4 geometry, then merged into the final PDF. |
| 5. Verify | `scripts/verify-pdf.js` uses pdf.js to check page count/size, render pages to PNG, and extract text. |

## Usage

```bash
npm install

# Whole publication (defaults: output/<slug>.pdf, output/assets/<slug>/)
node src/cli.js https://user-319630858.cld.bz/RPL-PPL-VOL-1-E-Text/38/

# Page subset
node src/cli.js https://user-319630858.cld.bz/RPL-PPL-VOL-1-E-Text/38/ \
  --pages 1-10 -o output/sample.pdf --assets output/assets/sample

# Help
node src/cli.js --help
```

Any page URL of the publication works — the tool normalises it to the book
root.

### Options

| Option | Description |
|--------|-------------|
| `-o, --output <file>` | Output PDF path (default `output/<book-slug>.pdf`) |
| `--pages <spec>` | Pages to include: `1-20`, `1,5,10-12` (default: all) |
| `--assets <dir>` | Asset + batch cache directory (default `output/assets/<slug>`) |
| `--concurrency <n>` | Parallel downloads (default 8) |
| `--batch-size <n>` | Pages per PDF render batch (default 10) |
| `--no-vector` | Skip SVG text layers (raster only) |
| `--force` | Re-render cached PDF batches |
| `--headed` | Show the Chromium window (debugging) |
| `-h, --help` | Show help |

Re-runs are incremental: already-downloaded assets and rendered batches are
reused.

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
  page-1.png                   Screenshot test of the first page
  RPL-PPL-VOL-1-E-Text.pdf     Archived publication (413 pages, ~69 MB)
  assets/<slug>/               Cached substrates, vectors, PDF batches
```

## Verification

```bash
# Render selected pages and extract text
node scripts/verify-pdf.js output/RPL-PPL-VOL-1-E-Text.pdf \
  --render 1,38,119,248,300,413 --text 38,300 --outdir output/verify
```

Result for the bundled publication: 413 pages, A4, ~69 MB, 413 substrates +
409 vector layers (pages 1, 119, 248, 413 are raster-only), vector text
extracts cleanly.

## Notes

- Use only with publications you own or are authorised to archive.
- The signed CDN query captured from the viewer is short-lived (~1 hour);
  the downloader refreshes it automatically when CloudFront reports expiry.
- FlippingBook occasionally updates its viewer; if asset paths change, check
  the network tab for the `page-html5-substrates/` and `page-vectorlayers/`
  paths and adjust `src/assets.js`.
