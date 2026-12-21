# `flippingbook-scraper`

> [!WARNING]
> **Use at your own risk.** The I will provide no warranty, express or implied,
> of any kind regarding this tool, its outputs, or any consequences of its use.
> Check [LICENSE](https://github.com/cheng-alvin/flippingbook-scraper/blob/main/LICENSE) for details.

A Node.js CLI that archives a **FlippingBook** (`*.cld.bz`) publication into a
single, high-quality PDF using Puppeteer.

[Flipping Book](https://flippingbook.com/) is a tool that turns static PDFs or page layouts into secure interactive, HTML5 digital publications with a page-turning effect.

Instead of screenshotting the viewer (low resolution, UI chrome included), it
reconstructs each page from the same assets the viewer uses — a high-resolution
raster substrate underneath, a vector text layer on top — so text stays
**vector, selectable and searchable** while images and diagrams stay crisp.
Batches are merged with `pdf-lib` into the final PDF.

## Motivation

I'm doing my RPL and PPL training and wanted a local copy of the _RPL/PPL
Study Guide_ by Bob Tait — a file I can open, search, and study from offline,
without depending on a browser and an internet connection.

The trouble is that the guide is only available through an online FlippingBook
viewer. There is no downloadable or printable copy, so the only way to keep a
copy was to screenshot the entire 400+ page book. However, it was slow, low resolution, and lacks features such as text searching.

<img src="cover.png" width="270" align="right" alt="RPL/PPL Study Guide Volume 1 (Cover)">

### Downloading Bob Tait's RPL/PPL Study Guides

For those interested in downloading Tait's RPL/PPL Study Guide (Volume 1), you
will need to find the separate link dedicated for Flipping Book from Bob
Tait's aviation.

1. Open Bob Tait Aviation Theory _ebook website_ [here](https://learning.bobtait.com.au/login/index.php)
2. In that page, look for the link dedicated for Flipping Book
3. Note that the Flipping Book screen may only be activated using a mobile
   interface. Use Chrome developer tools or
   resize the window so that the screen appears narrow enough to prompt Flipping Book
4. Copy the browser URL
5. Pass that URL to the tool — `node src/cli.js <publication-url>`

<br clear="right">

> [!NOTE]
> You **must purchase Bob Tait's book** inorder for the link to be obtained. The link should only be accessible by you - the authorised customer for Bob Tait's website.
>
> This utility _will work on any other Bob Tait publication on the Bob Tait Aviation Theory School_ as long as its distributed via the Flipping Book infrastructure.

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

| Option                | Description                                                    |
| --------------------- | -------------------------------------------------------------- |
| `-o, --output <file>` | Output PDF path (default `output/<book-slug>.pdf`)             |
| `--pages <spec>`      | Pages to include: `1-20`, `1,5,10-12` (default: all)           |
| `--assets <dir>`      | Asset + batch cache directory (default `output/assets/<slug>`) |
| `--concurrency <n>`   | Parallel downloads (default 8)                                 |
| `--batch-size <n>`    | Pages per PDF render batch (default 10)                        |
| `--no-vector`         | Skip SVG text layers (raster only)                             |
| `--force`             | Re-render cached PDF batches                                   |
| `--headed`            | Show the Chromium window (debugging)                           |
| `-h, --help`          | Show help                                                      |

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

I am **not** affiliated with Bob Tait, his aviation school or Flipping Book. My work does not
represent the views or values of any other organisation, and I do not specifically endorse these mentioned products or have received financial compensation, or support of any kind.
