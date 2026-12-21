// Dev verification helper: inspect a generated PDF with pdf.js.
// Usage: node scripts/verify-pdf.js <file.pdf> [--render 1,4] [--outdir output/verify] [--text 4]
const fs = require('fs');
const path = require('path');
const { createCanvas } = require('@napi-rs/canvas');
const pdfjs = require('pdfjs-dist/legacy/build/pdf.mjs');

async function main() {
  const args = process.argv.slice(2);
  const file = args[0];
  if (!file) throw new Error('usage: verify-pdf.js <file.pdf> [--render 1,4] [--outdir dir] [--text 4]');

  const opt = (name, def) => {
    const i = args.indexOf(name);
    return i === -1 ? def : args[i + 1];
  };
  const renderPages = (opt('--render', '1') || '').split(',').filter(Boolean).map(Number);
  const textPages = (opt('--text', '') || '').split(',').filter(Boolean).map(Number);
  const outDir = opt('--outdir', 'output/verify');
  fs.mkdirSync(outDir, { recursive: true });

  const data = new Uint8Array(fs.readFileSync(file));
  const doc = await pdfjs.getDocument({ data, useSystemFonts: true }).promise;
  console.log(`PDF: ${file}`);
  console.log(`Pages: ${doc.numPages}`);
  console.log(`Size: ${(fs.statSync(file).size / 1024 / 1024).toFixed(2)} MB`);

  const meta = await doc.getMetadata();
  console.log(`Title: ${meta.info.Title}`);

  const p1 = await doc.getPage(1);
  const vp = p1.getViewport({ scale: 1 });
  console.log(`Page size: ${vp.width.toFixed(2)} x ${vp.height.toFixed(2)} pt (A4 = 595.28 x 841.89)`);

  for (const n of renderPages) {
    const page = await doc.getPage(n);
    const viewport = page.getViewport({ scale: 2 });
    const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvasContext: ctx, viewport }).promise;
    const out = path.join(outDir, `page-${String(n).padStart(3, '0')}.png`);
    fs.writeFileSync(out, canvas.toBuffer('image/png'));
    console.log(`Rendered page ${n} -> ${out}`);
  }

  for (const n of textPages) {
    const page = await doc.getPage(n);
    const tc = await page.getTextContent();
    const text = tc.items.map((it) => it.str).join(' ').replace(/\s+/g, ' ').trim();
    console.log(`\n--- Text of page ${n} (${text.length} chars) ---\n${text.slice(0, 600)}${text.length > 600 ? '…' : ''}`);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
