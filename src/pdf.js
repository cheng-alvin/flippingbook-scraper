'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const puppeteer = require('puppeteer');
const { PDFDocument } = require('pdf-lib');
const { resolveLocalAssets } = require('./assets');

// A4 in PDF points, matching the vector layers' viewBox (595.276 x 841.89).
const PAGE = { width: 595.276, height: 841.89 };

function pad(n, width = 4) {
  return String(n).padStart(width, '0');
}

function toDataUrl(file, mime) {
  return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
}

function pageHtml(asset) {
  const parts = [];
  if (asset.substrate) {
    parts.push(`<img class="base" src="${toDataUrl(asset.substrate, 'image/jpeg')}">`);
  }
  if (asset.vector) {
    parts.push(`<img class="vec" src="${toDataUrl(asset.vector, 'image/svg+xml')}">`);
  }
  return `<div class="page" data-page="${asset.page}">${parts.join('')}</div>`;
}

function batchHtml(assets) {
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>
  @page { size: ${PAGE.width}pt ${PAGE.height}pt; margin: 0; }
  html, body { margin: 0; padding: 0; }
  .page {
    position: relative;
    width: ${PAGE.width}pt;
    height: ${PAGE.height}pt;
    overflow: hidden;
    background: #ffffff;
    page-break-after: always;
    break-after: page;
  }
  .page:last-child { page-break-after: auto; break-after: auto; }
  .page img { position: absolute; left: 0; top: 0; width: 100%; height: 100%; display: block; }
</style></head><body>
${assets.map(pageHtml).join('\n')}
</body></html>`;
}

async function renderBatch(browserPage, assets) {
  await browserPage.setContent(batchHtml(assets), { waitUntil: 'load', timeout: 120000 });
  await browserPage.evaluate(() =>
    Promise.all(Array.from(document.images, (img) => img.decode().catch(() => {})))
  );
  const pdf = await browserPage.pdf({
    width: `${PAGE.width}pt`,
    height: `${PAGE.height}pt`,
    printBackground: true,
    preferCSSPageSize: true,
    margin: { top: 0, right: 0, bottom: 0, left: 0 },
  });
  return Buffer.from(pdf);
}

/**
 * Compose local assets into PDF batches (one Chromium page per batch),
 * then merge all batches into a single PDF.
 */
async function buildPdf(options) {
  const {
    assetsDir,
    pages,
    outputFile,
    batchSize = 10,
    title = 'FlippingBook publication',
    force = false,
    onProgress = () => {},
  } = options;

  const resolved = await resolveLocalAssets(assetsDir, pages);
  const usable = resolved.filter((a) => a.substrate || a.vector);
  const skipped = resolved.filter((a) => !a.substrate && !a.vector).map((a) => a.page);
  if (!usable.length) throw new Error('No page assets found on disk - run the download step first');

  const batchesDir = path.join(assetsDir, 'batches');
  await fsp.mkdir(batchesDir, { recursive: true });

  const batches = [];
  for (let i = 0; i < usable.length; i += batchSize) {
    batches.push(usable.slice(i, i + batchSize));
  }

  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  const batchFiles = [];
  let renderedPages = 0;

  try {
    const browserPage = await browser.newPage();
    await browserPage.setViewport({
      width: Math.round(PAGE.width),
      height: Math.round(PAGE.height),
      deviceScaleFactor: 1,
    });

    for (const batch of batches) {
      const first = batch[0].page;
      const last = batch[batch.length - 1].page;
      const batchFile = path.join(batchesDir, `batch-${pad(first)}-${pad(last)}.pdf`);

      let valid = false;
      if (!force && (await fsp.stat(batchFile).catch(() => null))) {
        const head = await fsp.readFile(batchFile).then((b) => b.subarray(0, 5).toString()).catch(() => '');
        valid = head === '%PDF-';
      }

      if (!valid) {
        const pdfBuffer = await renderBatch(browserPage, batch);
        await fsp.writeFile(batchFile, pdfBuffer);
      }
      batchFiles.push({ file: batchFile, pages: batch.length });

      renderedPages += batch.length;
      onProgress(renderedPages, usable.length, first, last);
    }
  } finally {
    await browser.close().catch(() => {});
  }

  // Merge batches in order.
  const merged = await PDFDocument.create();
  for (const entry of batchFiles) {
    const src = await PDFDocument.load(await fsp.readFile(entry.file));
    const copied = await merged.copyPages(src, src.getPageIndices());
    for (const p of copied) merged.addPage(p);
  }
  merged.setTitle(title);
  merged.setCreator('flippingbook-scraper');
  merged.setProducer('flippingbook-scraper (Puppeteer + pdf-lib)');
  merged.setCreationDate(new Date());

  await fsp.mkdir(path.dirname(path.resolve(outputFile)), { recursive: true });
  const bytes = await merged.save();
  await fsp.writeFile(outputFile, bytes);

  return {
    outputFile,
    pageCount: merged.getPageCount(),
    bytes: bytes.length,
    skippedPages: skipped,
  };
}

module.exports = { buildPdf, PAGE };
