'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const SIGNATURE_REFRESH_COOLDOWN_MS = 3000;

function pad(n, width = 4) {
  return String(n).padStart(width, '0');
}

function substrateKey(n) {
  return `common/page-html5-substrates/page${pad(n)}_4.jpg`;
}

function vectorKey(n) {
  return `common/page-vectorlayers/${pad(n)}.svg`;
}

function assetPaths(assetsDir, n) {
  return {
    substrate: path.join(assetsDir, 'substrates', `page${pad(n)}.jpg`),
    vector: path.join(assetsDir, 'vectors', `${pad(n)}.svg`),
  };
}

async function fileExists(file) {
  try {
    const st = await fsp.stat(file);
    return st.size > 0;
  } catch {
    return false;
  }
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const workerCount = Math.max(1, Math.min(limit, items.length));
  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const idx = next++;
        if (idx >= items.length) return;
        results[idx] = await fn(items[idx], idx);
      }
    })
  );
  return results;
}

/**
 * Download every page asset (raster substrate + SVG vector layer) into assetsDir.
 * Cached files are reused, so re-runs are incremental.
 */
async function downloadAssets(session, pages, assetsDir, options = {}) {
  const {
    concurrency = 8,
    includeVector = true,
    onProgress = () => {},
  } = options;

  await fsp.mkdir(path.join(assetsDir, 'substrates'), { recursive: true });
  await fsp.mkdir(path.join(assetsDir, 'vectors'), { recursive: true });

  let query = session.query; // starts with "?"
  let refreshPromise = null;
  let lastRefreshAt = 0;

  async function refreshSignature() {
    if (Date.now() - lastRefreshAt < SIGNATURE_REFRESH_COOLDOWN_MS) return query;
    if (!refreshPromise) {
      lastRefreshAt = Date.now();
      refreshPromise = session
        .refreshSignature()
        .then((q) => {
          query = q;
          return q;
        })
        .finally(() => {
          refreshPromise = null;
        });
    }
    return refreshPromise;
  }

  /**
   * Fetch one asset. Returns { status: 'ok'|'cached'|'missing', size? }.
   * Retries transient failures and refreshes the signed query when it expires.
   */
  async function fetchAsset(key, dest, { optional = false } = {}) {
    if (await fileExists(dest)) return { status: 'cached' };

    let lastProblem = '';
    for (let attempt = 1; attempt <= 5; attempt++) {
      const url = `${session.dataBase}/${key}${query}`;
      try {
        const res = await fetch(url);
        if (res.status === 200) {
          const buf = Buffer.from(await res.arrayBuffer());
          if (!buf.length) throw new Error('empty response body');
          const tmp = `${dest}.part`;
          await fsp.writeFile(tmp, buf);
          await fsp.rename(tmp, dest);
          return { status: 'ok', size: buf.length };
        }

        const body = await res.text().catch(() => '');
        lastProblem = `HTTP ${res.status}`;

        if (res.status === 403) {
          const expired = /expired/i.test(body);
          if (optional && !expired) return { status: 'missing' };
          await refreshSignature();
          continue;
        }
        if (res.status === 404) {
          return optional ? { status: 'missing' } : { status: 'failed', error: 'HTTP 404' };
        }
      } catch (err) {
        lastProblem = err.message;
      }
      await new Promise((r) => setTimeout(r, 300 * attempt));
    }

    return optional ? { status: 'missing' } : { status: 'failed', error: lastProblem };
  }

  let done = 0;
  const total = pages.length;

  const results = await mapLimit(pages, concurrency, async (pageNum) => {
    const paths = assetPaths(assetsDir, pageNum);
    const substrate = await fetchAsset(substrateKey(pageNum), paths.substrate);
    let vector = { status: 'skipped' };
    if (includeVector) {
      vector = await fetchAsset(vectorKey(pageNum), paths.vector, { optional: true });
    }
    done += 1;
    onProgress(done, total, pageNum);
    return { page: pageNum, substrate, vector };
  });

  const summary = {
    pages: results,
    substrateFailed: results.filter((r) => r.substrate.status === 'failed').map((r) => r.page),
    vectorMissing: results.filter((r) => r.vector.status === 'missing').map((r) => r.page),
  };

  const manifest = {
    title: session.title,
    sourceUrl: session.bookUrl,
    pageCount: session.pageCount,
    dataBase: session.dataBase,
    downloadedAt: new Date().toISOString(),
    requestedPages: pages,
    substrateFailed: summary.substrateFailed,
    vectorMissing: summary.vectorMissing,
  };
  await fsp.writeFile(path.join(assetsDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

  return summary;
}

/**
 * Resolve local asset files for the given pages.
 * Returns [{ page, substrate, vector }] with null for missing assets.
 */
async function resolveLocalAssets(assetsDir, pages) {
  const out = [];
  for (const pageNum of pages) {
    const paths = assetPaths(assetsDir, pageNum);
    out.push({
      page: pageNum,
      substrate: (await fileExists(paths.substrate)) ? paths.substrate : null,
      vector: (await fileExists(paths.vector)) ? paths.vector : null,
    });
  }
  return out;
}

module.exports = {
  downloadAssets,
  resolveLocalAssets,
  assetPaths,
  substrateKey,
  vectorKey,
};
