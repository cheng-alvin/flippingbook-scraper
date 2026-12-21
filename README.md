# flippingbook-scraper

A Node.js CLI that archives a **FlippingBook** (`*.cld.bz`) publication into a
single, high-quality PDF using Puppeteer.

Instead of screenshotting the viewer (low resolution, UI chrome included), it
reconstructs each page from the same assets the viewer uses — a high-resolution
raster substrate underneath, a vector text layer on top — so text stays
**vector, selectable and searchable** while images and diagrams stay crisp.
Batches are merged with `pdf-lib` into the final PDF.

## The Problem 

My Bob Tait RPL and PPL books can only be viewed online — FlippingBook ships
them as an in-browser viewer, with no downloadable or printable copy. When I
want to study or reference them offline, the working-around options are all
bad: keep clicking through the viewer every time, or screen-shot page after
page (slow, low resolution, UI chrome, no searchable text).

Exporting with this tool solves that. It pulls the viewer's own substrate and
vector layers and rebuilds each page as PDF, so I get one local file with
crisp images and selectable, searchable text — viewable offline, with no
repeated screen-shotting.

## Usage

```bash
npm install

# Whole publication
node src/cli.js <publication-url>

# Page subset
node src/cli.js <publication-url> \
  --pages 1-10 -o output/sample.pdf --assets output/assets/sample

# Help
node src/cli.js --help
```

Provide any page URL of the publication — the tool normalises it to the book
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

## Verification

```bash
# Render selected pages and extract text
node scripts/verify-pdf.js <pdf-file> \
  --render 1,38,119,248,300,413 --text 38,300 --outdir output/verify
```

The PDF output contains selectable, searchable text extracted from the
publication's vector layers.

## Technical details

The intricate internals — the viewer probe/signature pipeline, the exact
substrate and vector-layer paths and geometry, the batch/merge process,
project layout, and notes on signature expiry and CDN changes — are documented
in [DETAILS.md](DETAILS.md).

## Disclaimer

This tool is **not** a means to access material that is not intended for public
access. It is not designed to circumvent access controls, permissions,
sign-in, or licensing — use it only for publications you own or are authorised
to archive.

Use at your own risk. The author provides no warranty, express or implied,
of any kind regarding this tool, its outputs, or any consequences of its use.
