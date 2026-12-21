// Capture a screenshot of the flipbook page div for a given page number.
// Usage: node scripts/screenshot-page.js [base-url] [page] [outFile]
const puppeteer = require('puppeteer');

const BASE = process.argv[2] || 'https://example.cld.bz/my-publication';
const pageNum = process.argv[3] || '1';
const outFile = process.argv[4] || `output/page-${pageNum}.png`;

(async () => {
  const browser = await puppeteer.launch({
    headless: true,
    args: ['--no-sandbox', '--window-size=2000,1400'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: 2000, height: 1400, deviceScaleFactor: 2 });

  await page.goto(`${BASE}/${pageNum}/`, { waitUntil: 'networkidle2', timeout: 90000 });

  // Wait until a page image is actually visible and sized.
  await page.waitForFunction(() => {
    const imgs = [...document.images];
    return imgs.some(i => i.complete && i.naturalWidth > 200 && i.getBoundingClientRect().width > 100);
  }, { timeout: 60000 });
  await new Promise(r => setTimeout(r, 1500)); // let flip animation / layout settle

  // Pick the largest visible image (the page itself).
  const target = await page.evaluateHandle(() => {
    let best = null, bestArea = 0;
    for (const img of document.images) {
      const r = img.getBoundingClientRect();
      const area = r.width * r.height;
      if (r.width > 100 && r.height > 100 && area > bestArea) { best = img; bestArea = area; }
    }
    return best;
  });

  const el = target.asElement();
  if (!el) throw new Error('No page image found');
  await el.screenshot({ path: outFile });
  console.log('Saved', outFile);

  // Also dump info for debugging
  const info = await page.evaluate(() => {
    return [...document.images].map(i => ({
      src: i.src.slice(0, 120),
      w: i.getBoundingClientRect().width,
      h: i.getBoundingClientRect().height,
      natural: `${i.naturalWidth}x${i.naturalHeight}`,
      cls: i.className,
    }));
  });
  console.log(JSON.stringify(info, null, 2));

  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
