// Renders the static layer of the hub map (sea, depth, land, city blocks, coast, piers, moored boats, buoys, ...) into
// the base images the hub shows instead of a 480 KB / 3,500-node SVG (old iPhones took 15-20 s to paint that one).
//
// Two variants (js/core/world.js, see docs/superpowers/specs/2026-12-06-true-scale-harbour-design.md section 4.2):
//   legacy  assets/hub/hub-map-1x.webp, hub-map-2x.webp, hub-map-1x.jpg  + hub-map.json   (names and hash unchanged)
//   true    assets/hub/hub-map-true-1x.webp, hub-map-true-2x.webp, hub-map-true-1x.jpg  + hub-map-true.json
//           (the true images are NOT in the install precache: sw.js runtime-caches them on first use; gen-precache skips them)
//
//   node tools/render-hub.js            regenerate the images and the json of both variants
//   node tools/render-hub.js --check    exit 1 if any variant's images are stale (hash of the static art != its json)
//   options: --q=0.80 (webp quality 0-1)  --jq=0.82 (jpg quality)
//
// Each variant is rendered from a page loaded with that variant (index.html, or index.html?world=true), and the page must
// report that variant, so a wrong page can never produce the wrong image. The art is hub.js buildMap('static') (map data
// from js/core/world*.js + STATIC_CSS in hub.js). The json stores a hash of that markup, so `--check` (also the `hubimg`
// suite of tools/run-tests.js) fails when the art changed but the images were not regenerated. Use the full vector map while
// editing the art: open the game with #hubsvg=1 (the only vector path).
// Headless Chrome only; never opens a window.
const { chromium } = require('playwright');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const url = require('url');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'assets', 'hub');
const opt = (n, d) => { const a = process.argv.find(x => x.startsWith('--' + n + '=')); return a ? +a.split('=')[1] : d; };
const CHECK = process.argv.includes('--check');
 const ONLY = (process.argv.find(x => x.startsWith('--only=')) || '').slice(7); // --only=true: write one variant's images
const VARIANTS = [
  { id: 'legacy', query: '', prefix: 'hub-map', meta: 'hub-map.json' },
  { id: 'true', query: '?world=true', prefix: 'hub-map-true', meta: 'hub-map-true.json' },
];

// the three image files of one variant, e.g. hub-map-true-1x.webp
const imageNames = v => ['-1x.webp', '-2x.webp', '-1x.jpg'].map(s => v.prefix + s);

async function renderVariant(browser, v) {
  const page = await browser.newPage({ viewport: { width: 800, height: 600 } });
  await page.goto(url.pathToFileURL(path.join(ROOT, 'index.html')).href + v.query);
  await page.waitForFunction(() => window.KOS && KOS.Hub && KOS.World && KOS.Hub.staticSvg, null, { timeout: 20000 });
  const got = await page.evaluate(() => KOS.World.variant);
  if (got !== v.id) throw new Error('page variant is "' + got + '", expected "' + v.id + '" (' + (v.query || 'no query') + ')');
  const svg = await page.evaluate(() => KOS.Hub.staticSvg());
  await page.close();
  const W = +/ width="(\d+)"/.exec(svg)[1], H = +/ height="(\d+)"/.exec(svg)[1];
  const hash = crypto.createHash('sha256').update(svg).digest('hex').slice(0, 16);
  return { v, svg, W, H, hash };
}

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const rendered = [];
  for (const v of VARIANTS) rendered.push(await renderVariant(browser, v));

  if (CHECK) {
    await browser.close();
    let stale = false;
    for (const r of rendered) {
      let meta = null;
      try { meta = JSON.parse(fs.readFileSync(path.join(OUT, r.v.meta), 'utf8')); } catch (e) { /* none yet */ }
      const missing = imageNames(r.v).filter(f => !fs.existsSync(path.join(OUT, f)));
      if (missing.length || !meta || meta.hash !== r.hash) {
        stale = true;
        console.error(r.v.id + ': hub map images are STALE (art hash ' + r.hash + ', images ' + (meta ? meta.hash : 'missing') + (missing.length ? ', missing ' + missing.join(' ') : '') + ').');
      } else console.log(r.v.id + ': hub map images up to date (' + r.hash + ')');
    }
    if (stale) { console.error('Run: node tools/render-hub.js   (then node tools/gen-precache.js)'); process.exit(1); }
    return;
  }

  fs.mkdirSync(OUT, { recursive: true });
  const q = opt('q', 0.8), jq = opt('jq', 0.82);
  for (const r of rendered.filter(x => !ONLY || x.v.id === ONLY)) {
    const sizes = {};
    const { svg, W, H } = r;
    for (const [scale, kinds] of [[1, ['webp', 'jpg']], [2, ['webp']]]) {
      const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: scale });
      const p = await ctx.newPage();
      await p.setContent('<!doctype html><html><body style="margin:0;background:#1b3f80">' + svg + '</body></html>');
      await p.waitForTimeout(300);
      const png = (await p.screenshot({ type: 'png', clip: { x: 0, y: 0, width: W, height: H } })).toString('base64');
      await ctx.close();
      for (const kind of kinds) {
        const enc = await browser.newPage();
        const b64 = await enc.evaluate(async ({ png, kind, q }) => {
          const img = new Image(); img.src = 'data:image/png;base64,' + png; await img.decode();
          const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
          c.getContext('2d').drawImage(img, 0, 0);
          return c.toDataURL(kind === 'webp' ? 'image/webp' : 'image/jpeg', q).split(',')[1];
        }, { png, kind, q: kind === 'webp' ? q : jq });
        await enc.close();
        const name = r.v.prefix + '-' + scale + 'x.' + kind;
        const buf = Buffer.from(b64, 'base64');
        fs.writeFileSync(path.join(OUT, name), buf);
        sizes[name] = buf.length;
        console.log(r.v.id, name, (buf.length / 1024).toFixed(0) + ' KB');
      }
    }
    fs.writeFileSync(path.join(OUT, r.v.meta), JSON.stringify({ variant: r.v.id, hash: r.hash, width: W, height: H, files: sizes, note: 'generated by tools/render-hub.js - do not edit' }, null, 2) + '\n');
    console.log(r.v.id, 'hash', r.hash);
  }
  await browser.close();
  console.log('now run: node tools/gen-precache.js');
})().catch(e => { console.error(e); process.exit(1); });
