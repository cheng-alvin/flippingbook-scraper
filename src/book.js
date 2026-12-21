'use strict';

const puppeteer = require('puppeteer');

const SIGNATURE_TIMEOUT_MS = 45000;

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Normalise any URL of a FlippingBook publication to its book root,
 * e.g. https://host/Book/38/ -> https://host/Book
 */
function normalizeBookUrl(input) {
  const url = new URL(input);
  const parts = url.pathname.replace(/\/+$/, '').split('/');
  if (/^\d+$/.test(parts[parts.length - 1])) parts.pop();
  url.pathname = parts.join('/') + '/';
  url.search = '';
  url.hash = '';
  return url.toString();
}

function deriveDataBase(signedUrl) {
  const clean = signedUrl.slice(0, signedUrl.indexOf('?') === -1 ? signedUrl.length : signedUrl.indexOf('?'));
  const marker = '/data/';
  const idx = clean.indexOf(marker);
  if (idx === -1) throw new Error(`Could not derive data base from ${signedUrl}`);
  return clean.slice(0, idx + marker.length - 1); // include "/data"
}

/**
 * Open the FlippingBook viewer and extract everything needed to scrape assets:
 * title, page count, CDN data base and a signed query string (wildcard policy).
 */
async function openViewer(inputUrl, { headed = false } = {}) {
  const bookUrl = normalizeBookUrl(inputUrl);
  const browser = await puppeteer.launch({
    headless: !headed,
    args: ['--no-sandbox', '--disable-dev-shm-usage'],
  });

  try {
    const page = await browser.newPage();
    await page.setViewport({ width: 1600, height: 1000, deviceScaleFactor: 1 });

    const state = { query: null, queryVersion: 0, lastCapturedAt: 0 };
    page.on('response', (res) => {
      const url = res.url();
      if (res.status() === 200 && url.includes('Policy=') && url.includes('Signature=')) {
        state.query = url.slice(url.indexOf('?'));
        state.queryVersion += 1;
        state.lastCapturedAt = Date.now();
      }
    });

    const viewerUrl = `${bookUrl}1/`;
    await page.goto(viewerUrl, { waitUntil: 'networkidle2', timeout: 120000 });

    const deadline = Date.now() + SIGNATURE_TIMEOUT_MS;
    while (!state.query && Date.now() < deadline) await sleep(250);
    if (!state.query) {
      throw new Error('Timed out waiting for the viewer to request signed CDN assets');
    }

    const info = await page.evaluate(() => {
      const meta = (name) => {
        const el = document.querySelector(`meta[property="${name}"], meta[name="${name}"]`);
        return el ? el.getAttribute('content') : null;
      };
      const last = document.querySelector('link[rel="last"]');
      const canonical = document.querySelector('link[rel="canonical"]');
      return {
        title: meta('og:title') || document.title.replace(/\s*-\s*Page.*$/, '') || 'FlippingBook',
        lastHref: last ? last.getAttribute('href') : null,
        canonicalHref: canonical ? canonical.getAttribute('href') : null,
      };
    });

    let pageCount = null;
    if (info.lastHref) {
      const m = info.lastHref.match(/\/(\d+)\/?$/);
      if (m) pageCount = parseInt(m[1], 10);
    }
    if (!pageCount) {
      throw new Error('Could not determine the publication page count (link[rel=last] missing)');
    }

    const cdnUrl = await page.evaluate(() => {
      const entries = performance.getEntriesByType('resource').map((e) => e.name);
      return entries.find((u) => u.includes('cloudfront.net') && u.includes('Policy=')) || null;
    });
    if (!cdnUrl) throw new Error('Could not derive the CDN data base URL');
    const dataBase = deriveDataBase(cdnUrl);

    const slug = (() => {
      const u = new URL(bookUrl);
      const parts = u.pathname.split('/').filter(Boolean);
      return (parts[parts.length - 1] || 'flippingbook').replace(/[^\w.-]+/g, '_');
    })();

    const session = {
      browser,
      page,
      bookUrl,
      viewerUrl,
      title: info.title.trim(),
      slug,
      pageCount,
      dataBase,
      get query() {
        return state.query;
      },

      /** Reload the viewer to obtain a fresh signed query (needed when the policy expires). */
      async refreshSignature() {
        const startVersion = state.queryVersion;
        try {
          await page.reload({ waitUntil: 'networkidle2', timeout: 120000 });
        } catch (err) {
          await page.goto(viewerUrl, { waitUntil: 'networkidle2', timeout: 120000 });
        }
        const deadline = Date.now() + SIGNATURE_TIMEOUT_MS;
        while (state.queryVersion <= startVersion && Date.now() < deadline) await sleep(250);
        if (state.queryVersion <= startVersion) {
          throw new Error('Failed to refresh the CDN signature');
        }
        return state.query;
      },

      async close() {
        await browser.close();
      },
    };

    return session;
  } catch (err) {
    await browser.close().catch(() => {});
    throw err;
  }
}

module.exports = { openViewer, normalizeBookUrl };
