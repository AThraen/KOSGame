// KØS SEJL — tools/world-step4-shots.js
// Review images for spec step 4 (true harbour geometry): the club area and the marina, BEFORE (the legacy placeholder kit laid on the true
// coast, as step 3 left it) and AFTER (the real OSM jetties, berths, slip, buildings and pontoons). Headless Chrome, one page.
//   node tools/world-step4-shots.js [outDir]   -> step4-club-before.png, step4-club-after.png, step4-marina-before.png, step4-marina-after.png
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const out = path.resolve(process.argv[2] || path.join(__dirname, '..', 'docs', 'superpowers', 'specs', 'true-scale-shots'));
fs.mkdirSync(out, { recursive: true });
delete process.env.KOS_WORLD;
const KOS = require('./harness').load();
const W = KOS.World;
const legacy = W.use('legacy').global;
const kit = { piers: legacy.piers.filter(p => /^(A|B|C|A-head|C-gangway|M\d)$/.test(p.id)), berths: legacy.berths, landmarks: legacy.landmarks.filter(l => ['clubhouse', 'flagpole', 'boatpark', 'container', 'slipway', 'gangway', 'building'].includes(l.kind)), slip: legacy.slip, jetties: legacy.jetties };
const T = W.use('true').global;
const pts = (p) => p.map(q => q[0].toFixed(1) + ',' + q[1].toFixed(1)).join(' ');
function svg(b, px, title, set, after) {
  const w = b.x1 - b.x0, h = b.y1 - b.y0, sc = px / w, u = 1 / sc;
  const o = [`<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${Math.round(h * sc)}" viewBox="${b.x0} ${b.y0} ${w} ${h}" font-family="Arial">`, `<rect x="${b.x0}" y="${b.y0}" width="${w}" height="${h}" fill="#bfe4f2"/>`];
  for (const r of [T.coast].concat(T.islands)) o.push(`<polygon points="${pts(r)}" fill="#f3ecc4" stroke="#4a6fa5" stroke-width="${u}"/>`);
  for (const p of T.breakwaters) o.push(`<polygon points="${pts(p)}" fill="#999" stroke="#222" stroke-width="${.5 * u}"/>`);
  if (after) for (const p of T.piers) if (!/^(A|C|D|M\d)$/.test(p.id)) o.push(`<polygon points="${pts(p)}" fill="#b9b0a0" stroke="#5a3d22" stroke-width="${.3 * u}"/>`);
  for (const l of set.landmarks) {
    if (l.kind === 'slipway' && l.poly) o.push(`<polygon points="${pts(l.poly)}" fill="#bbb" stroke="#777" stroke-width="${.3 * u}"/>`);
    else if (l.w && l.h) { const c = l.kind === 'clubhouse' ? '#ff7a3d' : l.role === 'gearshed' ? '#444' : l.kind === 'container' ? l.color : '#c9b79a'; o.push(`<g transform="translate(${l.x} ${l.y}) rotate(${l.rot || 0})"><rect x="${-l.w / 2}" y="${-l.h / 2}" width="${l.w}" height="${l.h}" fill="${c}" stroke="#333" stroke-width="${.3 * u}"/></g>`); }
  }
  for (const p of set.piers) {
    if (!(p.id in { A: 1, B: 1, C: 1, D: 1, 'A-head': 1, 'C-gangway': 1 }) && !/^M\d$/.test(p.id)) continue;
    o.push(`<polygon points="${pts(p)}" fill="${p.kind === 'pontoon' ? '#c3c8cf' : '#c8995f'}" stroke="#5a3d22" stroke-width="${.3 * u}"/>`);
    if (b.x1 - b.x0 < 400 || /^M/.test(p.id)) o.push(`<text x="${p[0][0]}" y="${p[0][1] - 1.5 * u}" font-size="${11 * u}" font-weight="bold" fill="#3a2410">${p.id}</text>`);
  }
  for (const bb of set.berths) { const hh = bb.heading * 180 / Math.PI; o.push(`<g transform="translate(${bb.x} ${bb.y}) rotate(${hh - 90})"><rect x="${-bb.len / 2}" y="${-bb.beam / 2}" width="${bb.len}" height="${bb.beam}" rx="${bb.beam / 2}" fill="${bb.jetty === 'C' ? '#ff7a3d' : '#fff'}" stroke="#a00" stroke-width="${.25 * u}"/></g>`); }
  if (set.slip) o.push(`<circle cx="${set.slip.x}" cy="${set.slip.y}" r="${3 * u}" fill="#e0e"/><line x1="${set.slip.x}" y1="${set.slip.y}" x2="${set.slip.x + Math.sin(set.slip.heading) * 8}" y2="${set.slip.y - Math.cos(set.slip.heading) * 8}" stroke="#e0e" stroke-width="${1.2 * u}"/>`);
  if (after) for (const j of set.jetties.filter(q => q.box)) { const d = [Math.sin(j.hdg * Math.PI / 180), -Math.cos(j.hdg * Math.PI / 180)], n = [Math.cos(j.hdg * Math.PI / 180), Math.sin(j.hdg * Math.PI / 180)], sg = j.box.side === 'R' ? 1 : -1; for (const s of j.box.slots) o.push(`<circle cx="${j.x + d[0] * s + n[0] * sg * (j.wid / 2 + 2.5)}" cy="${j.y + d[1] * s + n[1] * sg * (j.wid / 2 + 2.5)}" r="1.3" fill="#0a0"/>`); }
  const step = Math.pow(10, Math.floor(Math.log10(w / 8)));
  for (let x = Math.ceil(b.x0 / step) * step; x < b.x1; x += step) o.push(`<line x1="${x}" y1="${b.y0}" x2="${x}" y2="${b.y1}" stroke="#0003" stroke-width="${.5 * u}"/><text x="${x}" y="${b.y0 + 12 * u}" font-size="${11 * u}">${x}</text>`);
  for (let y = Math.ceil(b.y0 / step) * step; y < b.y1; y += step) o.push(`<line x1="${b.x0}" y1="${y}" x2="${b.x1}" y2="${y}" stroke="#0003" stroke-width="${.5 * u}"/><text x="${b.x0 + 2 * u}" y="${y}" font-size="${11 * u}">${y}</text>`);
  o.push(`<text x="${b.x0 + 8 * u}" y="${b.y1 - 10 * u}" font-size="${15 * u}" font-weight="bold">${title}</text></svg>`);
  return o.join('');
}
const after = { piers: T.piers, berths: T.berths, landmarks: T.landmarks, slip: T.slip, jetties: T.jetties };
const shots = [
  ['step4-club-before.png', { x0: -45, y0: -45, x1: 85, y1: 60 }, 1500, 'BEFORE: legacy placeholder kit on the true coast', kit, false],
  ['step4-club-after.png', { x0: -45, y0: -45, x1: 85, y1: 60 }, 1500, 'AFTER: real OSM jetties A (dinghy), C (RIB), D (not the club), berths, slip, buildings', after, true],
  ['step4-marina-before.png', { x0: -170, y0: 100, x1: 330, y1: 470 }, 1500, 'BEFORE: legacy M1-M5 on the true marina', kit, false],
  ['step4-marina-after.png', { x0: -170, y0: 100, x1: 330, y1: 470 }, 1500, 'AFTER: OSM pontoons (M1-M5 = main systems), green = box slots of row M5 (guess: innermost comb, south face)', after, true],
];
(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  for (const [name, b, px, title, set, aft] of shots) {
    const h = Math.round((b.y1 - b.y0) / (b.x1 - b.x0) * px);
    const page = await browser.newPage({ viewport: { width: px, height: h } });
    await page.setContent('<body style="margin:0">' + svg(b, px, title, set, aft) + '</body>');
    await page.screenshot({ path: path.join(out, name) });
    await page.close();
    console.log('wrote ' + name);
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
