// KØS SEJL — tools/world-compare.js
// Draws the TRUE-SCALE coast over the LEGACY coast (same game frame) to PNGs for review. Headless only.
//   node tools/world-compare.js [outDir]    -> overlay-bay.png (club basin + bay) and overlay-world.png (whole harbour area)
// Blue/sand = true land, orange outline = legacy coast, red = legacy breakwaters/piers, dark = true breakwaters/piers.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
process.env.KOS_WORLD = process.env.KOS_WORLD || 'legacy';
const KOS = require('./harness').load();
const W = KOS.World;
const outDir = path.resolve(process.argv[2] || path.join(__dirname, '..', 'docs', 'superpowers', 'specs', 'true-scale-shots'));
fs.mkdirSync(outDir, { recursive: true });
const legacy = W.use('legacy').global;
const T = W.use('true').global;
W.use(process.env.KOS_WORLD === 'true' ? 'true' : 'legacy');
const pts = (p) => p.map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ');
function svg(b, px, title) {
  const w = b.x1 - b.x0, h = b.y1 - b.y0, sc = px / Math.max(w, h), u = 1 / sc;
  const o = [`<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(w * sc)}" height="${Math.round(h * sc)}" viewBox="${b.x0} ${b.y0} ${w} ${h}" font-family="Arial">`];
  o.push(`<rect x="${b.x0}" y="${b.y0}" width="${w}" height="${h}" fill="#bfe4f2"/>`);
  for (const z of T.depth) o.push(`<polygon points="${pts(z.poly)}" fill="#a3d6ec" opacity=".7"/>`);
  for (const r of [T.coast].concat(T.islands)) o.push(`<polygon points="${pts(r)}" fill="#f3ecc4" stroke="#4a6fa5" stroke-width="${1.5 * u}"/>`);
  for (const p of T.breakwaters.concat(T.piers)) o.push(`<polygon points="${pts(p)}" fill="#555" stroke="#222" stroke-width="${0.5 * u}"/>`);
  o.push(`<polygon points="${pts(legacy.coast)}" fill="none" stroke="#e8761a" stroke-width="${2 * u}" stroke-dasharray="${8 * u} ${5 * u}"/>`);
  for (const p of legacy.breakwaters.concat(legacy.piers)) o.push(`<polygon points="${pts(p)}" fill="rgba(220,30,30,.35)" stroke="#c01010" stroke-width="${1 * u}"/>`);
  // scale bar: 100 m
  const bx = b.x0 + w * 0.04, by = b.y1 - h * 0.05;
  o.push(`<rect x="${bx}" y="${by}" width="100" height="${4 * u}" fill="#000"/><text x="${bx}" y="${by - 4 * u}" font-size="${14 * u}">100 m</text>`);
  o.push(`<text x="${b.x0 + 8 * u}" y="${b.y0 + 20 * u}" font-size="${16 * u}" font-weight="bold">${title}</text>`);
  o.push(`<text x="${b.x0 + 8 * u}" y="${b.y0 + 38 * u}" font-size="${12 * u}">sand = TRUE (OSM bake), orange dashed = LEGACY coast, dark = true breakwaters/piers, red = legacy breakwaters/piers</text>`);
  o.push('</svg>');
  return o.join('');
}
(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const page = await browser.newPage();
  const shots = [
    ['overlay-bay.png', { x0: -700, y0: -700, x1: 700, y1: 400 }, 1600, 'Club basin and bay: true vs legacy'],
    ['overlay-world.png', { x0: -1700, y0: -2400, x1: 3200, y1: 1950 }, 1800, 'Whole harbour area: true vs legacy'],
  ];
  for (const [name, b, px, title] of shots) {
    const s = svg(b, px, title);
    await page.setViewportSize({ width: Math.round((b.x1 - b.x0) / Math.max(b.x1 - b.x0, b.y1 - b.y0) * px), height: Math.round((b.y1 - b.y0) / Math.max(b.x1 - b.x0, b.y1 - b.y0) * px) });
    await page.setContent('<body style="margin:0">' + s + '</body>');
    await page.screenshot({ path: path.join(outDir, name) });
    console.log('wrote', path.join(outDir, name));
  }
  await browser.close();
})();
