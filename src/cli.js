#!/usr/bin/env node
'use strict';

const path = require('path');
const { parseArgs } = require('util');
const { openViewer } = require('./book');
const { downloadAssets } = require('./assets');
const { buildPdf } = require('./pdf');

const HELP = `
Usage:
  flipbook-scrape <publication-url> [options]

Scrapes a FlippingBook (cld.bz) publication by recording the viewer's network
activity, downloading every page's high-resolution raster substrate and SVG
vector text layer, and merging them into a single PDF.

Arguments:
  <publication-url>        Any page URL of the publication, e.g.
                           https://user-319630858.cld.bz/RPL-PPL-VOL-1-E-Text/38/

Options:
  -o, --output <file>      Output PDF path (default: output/<book-slug>.pdf)
      --pages <spec>       Pages to include: "1-20", "1,5,10-12" (default: all)
      --assets <dir>       Directory for downloaded assets and batch cache
                           (default: output/assets/<book-slug>)
      --concurrency <n>    Parallel asset downloads (default: 8)
      --batch-size <n>     Pages per PDF render batch (default: 10)
      --no-vector          Ignore SVG vector text layers (raster only)
      --force              Re-render cached PDF batches
      --headed             Run Chromium with a visible window (debugging)
  -h, --help               Show this help

Examples:
  flipbook-scrape https://user-319630858.cld.bz/RPL-PPL-VOL-1-E-Text/38/ -o output/book.pdf
  flipbook-scrape https://user-319630858.cld.bz/RPL-PPL-VOL-1-E-Text/1/ --pages 1-10 -o output/sample.pdf
`;

function parsePageSpec(spec, total) {
  if (!spec) return Array.from({ length: total }, (_, i) => i + 1);
  const selected = new Set();
  for (const rawPart of spec.split(',')) {
    const part = rawPart.trim();
    if (!part) continue;
    const m = part.match(/^(\d+)(?:\s*-\s*(\d+))?$/);
    if (!m) throw new Error(`Invalid --pages segment: "${part}"`);
    const a = parseInt(m[1], 10);
    const b = m[2] ? parseInt(m[2], 10) : a;
    if (a < 1) throw new Error(`Invalid page number: ${a}`);
    if (b < a) throw new Error(`Invalid page range: "${part}"`);
    for (let p = a; p <= Math.min(b, total); p++) selected.add(p);
  }
  if (!selected.size) throw new Error('No pages selected');
  return [...selected].sort((x, y) => x - y);
}

function formatDuration(ms) {
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

function progressReporter(label) {
  let lastPrint = 0;
  const isTty = process.stdout.isTTY;
  return {
    update(done, total, extra = '') {
      const now = Date.now();
      const finished = done >= total;
      if (!finished && !isTty && now - lastPrint < 2000) return;
      lastPrint = now;
      const pct = total ? Math.floor((done / total) * 100) : 100;
      const line = `[${label}] ${done}/${total} (${pct}%)${extra ? ` ${extra}` : ''}`;
      if (isTty) {
        process.stdout.write(`\r${line}\x1b[K`);
        if (finished) process.stdout.write('\n');
      } else {
        process.stdout.write(`${line}\n`);
      }
    },
  };
}

async function main() {
  let parsed;
  try {
    parsed = parseArgs({
      allowPositionals: true,
      options: {
        output: { type: 'string', short: 'o' },
        pages: { type: 'string' },
        assets: { type: 'string' },
        concurrency: { type: 'string', default: '8' },
        'batch-size': { type: 'string', default: '10' },
        'no-vector': { type: 'boolean', default: false },
        force: { type: 'boolean', default: false },
        headed: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h' },
      },
    });
  } catch (err) {
    console.error(`Error: ${err.message}\n${HELP}`);
    process.exitCode = 1;
    return;
  }

  const { values, positionals } = parsed;
  if (values.help || !positionals.length) {
    console.log(HELP.trim());
    if (!values.help) process.exitCode = 1;
    return;
  }

  const inputUrl = positionals[0];
  if (!/^https?:\/\//i.test(inputUrl)) {
    throw new Error(`Expected an http(s) publication URL, got: ${inputUrl}`);
  }

  const concurrency = parseInt(values.concurrency, 10);
  const batchSize = parseInt(values['batch-size'], 10);
  if (!Number.isFinite(concurrency) || concurrency < 1) throw new Error('--concurrency must be a positive integer');
  if (!Number.isFinite(batchSize) || batchSize < 1) throw new Error('--batch-size must be a positive integer');

  const startedAt = Date.now();
  console.log(`Opening viewer: ${inputUrl}`);
  const session = await openViewer(inputUrl, { headed: values.headed });
  console.log(`Publication: "${session.title}" — ${session.pageCount} pages`);
  console.log(`CDN data base: ${session.dataBase}`);

  const pages = parsePageSpec(values.pages, session.pageCount);
  const assetsDir = path.resolve(values.assets || path.join('output', 'assets', session.slug));
  const outputFile = path.resolve(values.output || path.join('output', `${session.slug}.pdf`));

  if (pages.length < session.pageCount) {
    console.log(`Selected ${pages.length} of ${session.pageCount} pages`);
  }
  console.log(`Assets dir: ${assetsDir}`);

  // 1) Download assets
  const assetsProgress = progressReporter('assets');
  const downloadStarted = Date.now();
  let summary;
  try {
    summary = await downloadAssets(session, pages, assetsDir, {
      concurrency,
      includeVector: !values['no-vector'],
      onProgress: (done, total) => assetsProgress.update(done, total),
    });
  } finally {
    await session.close().catch(() => {});
  }
  console.log(`Assets ready in ${formatDuration(Date.now() - downloadStarted)} (cached on disk)`);
  if (summary.substrateFailed.length) {
    console.warn(`Warning: ${summary.substrateFailed.length} page image(s) failed to download: ${summary.substrateFailed.join(', ')}`);
  }
  if (!values['no-vector'] && summary.vectorMissing.length) {
    console.log(`No vector layer on ${summary.vectorMissing.length} page(s) (raster only): ${summary.vectorMissing.join(', ')}`);
  }

  // 2) Compose and merge PDF
  const pdfProgress = progressReporter('pdf');
  const pdfStarted = Date.now();
  const result = await buildPdf({
    assetsDir,
    pages,
    outputFile,
    batchSize,
    title: session.title,
    force: values.force,
    onProgress: (done, total, first, last) => pdfProgress.update(done, total, `(pages ${first}-${last})`),
  });

  if (result.skippedPages.length) {
    console.warn(`Warning: skipped ${result.skippedPages.length} page(s) with no assets: ${result.skippedPages.join(', ')}`);
  }

  console.log(`\nDone in ${formatDuration(Date.now() - startedAt)}`);
  console.log(`PDF: ${outputFile}`);
  console.log(`Pages: ${result.pageCount}  Size: ${(result.bytes / (1024 * 1024)).toFixed(2)} MB`);
}

main().catch((err) => {
  console.error(`\nError: ${err.message}`);
  process.exitCode = 1;
});
