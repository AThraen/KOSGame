// KØS SEJL — tools/world-dock-shots.js
// Review images for spec step 6 (dock activities on the true map): per activity the stage layout drawn on the true coast: target hull
// (green), moored neighbours (grey), poles, approach start + straight line (blue), leave gate (orange), buoy, wind arrow. Headless Chrome.
//   node tools/world-dock-shots.js [outDir] [--world=true|legacy] [--only=<id prefix>]  -> dock-<id>.png (one image per activity)
const fs = require('fs');
const path = require('path');
const url = require('url');
const { chromium } = require('playwright');
const arg = (n, d) => { const a = process.argv.find(x => x.startsWith('--' + n + '=')); return a ? a.split('=')[1] : d; };
const out = path.resolve(process.argv.slice(2).find(a => !a.startsWith('--')) || path.join(__dirname, '..', 'docs', 'superpowers', 'specs', 'true-scale-shots'));
const world = arg('world', 'true'), only = arg('only', 'dock.');
fs.mkdirSync(out, { recursive: true });
(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  await page.goto(url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href + '?world=' + world);
  await page.waitForFunction(() => window.KOS && KOS.App, null, { timeout: 15000 });
  const data = await page.evaluate((only) => {
    KOS.Storage.saveProfile({ name: 'Shot', sailNo: '1' });
    KOS.Storage.saveSettings({ assist: 'easy', sound: false, unlockAll: true });
    const G = KOS.World.global, res = [];
    for (const act of KOS.Activities.list({ mode: 'dock' })) {
      if (!act.id.startsWith(only)) continue;
      KOS.Storage.set('boat', act.boat || 'opti');
      if (!KOS.App.play(act.id, { force: true })) continue;
      const inst = KOS.App.run.inst, c = inst.boat.cls;
      const wind = inst.scene.wind;
      res.push({ id: act.id, title: act.title.en, boat: { id: c.id, length: c.length, beam: c.beam }, windFrom: Math.atan2(Math.sin(wind.dir), -Math.cos(wind.dir)),
        stages: inst.stages.map(sg => ({ kind: sg.kind, target: sg.target, start: sg.start, moor: sg.moor.map(m => ({ cls: m.cls, pose: m.pose, len: KOS.Boats.get(m.cls).length, beam: KOS.Boats.get(m.cls).beam })),
          poles: sg.poles, gate: sg.gateLine && { a: sg.gateLine.a, b: sg.gateLine.b, c: sg.gateLine.c }, buoy: sg.buoy, bowPt: sg.bowPt })) });
      try { KOS.App.run.inst.destroy(); } catch (e) { /* ignore */ }
    }
    const piers = G.piers.map(p => ({ id: p.id, poly: p.poly || p })), geo = { coast: G.coast, islands: G.islands || [], breakwaters: G.breakwaters.map(b => b.poly || b), piers: piers.map(p => p.poly) };
    return { res, geo, slip: G.slip };
  }, only);
  const pts = p => p.map(q => (q.x != null ? q.x : q[0]).toFixed(1) + ',' + (q.y != null ? q.y : q[1]).toFixed(1)).join(' ');
  const hull = (p, len, beam, fill) => `<g transform="translate(${p.x} ${p.y}) rotate(${p.heading * 180 / Math.PI})"><rect x="${-beam / 2}" y="${-len / 2}" width="${beam}" height="${len}" rx="${beam / 2}" fill="${fill}" stroke="#222" stroke-width="0.12"/><path d="M0 ${-len / 2 - 0.7} L${-beam / 4} ${-len / 2 + 0.2} L${beam / 4} ${-len / 2 + 0.2}Z" fill="#222"/></g>`;
  for (const a of data.res) {
    const all = [];
    a.stages.forEach(s => { all.push(s.target); if (s.start) all.push(s.start); s.moor.forEach(m => all.push(m.pose)); if (s.gate) all.push(s.gate.c); if (s.buoy) all.push(s.buoy); });
    const x0 = Math.min(...all.map(p => p.x)) - 22, x1 = Math.max(...all.map(p => p.x)) + 22, y0 = Math.min(...all.map(p => p.y)) - 22, y1 = Math.max(...all.map(p => p.y)) + 22;
    const span = Math.max(x1 - x0, y1 - y0), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, px = 900, sc = px / span;
    const o = [`<svg xmlns="http://www.w3.org/2000/svg" width="${px}" height="${px}" viewBox="${cx - span / 2} ${cy - span / 2} ${span} ${span}" font-family="Arial"><rect x="${cx - span / 2}" y="${cy - span / 2}" width="${span}" height="${span}" fill="#cfe8f5"/>`];
    for (const r of [data.geo.coast].concat(data.geo.islands)) o.push(`<polygon points="${pts(r)}" fill="#f3ecc4" stroke="#4a6fa5" stroke-width="${0.3}"/>`);
    for (const r of data.geo.breakwaters) o.push(`<polygon points="${pts(r)}" fill="#999" stroke="#222" stroke-width="0.2"/>`);
    for (const r of data.geo.piers) o.push(`<polygon points="${pts(r)}" fill="#c8995f" stroke="#5a3d22" stroke-width="0.15"/>`);
    const wa = a.windFrom;
    a.stages.forEach((s, i) => {
      s.moor.forEach(m => o.push(hull(m.pose, m.len, m.beam, '#9aa')));
      (s.poles || []).forEach(p => o.push(`<circle cx="${p.x}" cy="${p.y}" r="0.25" fill="#a33"/>`));
      if (s.start) o.push(`<line x1="${s.start.x}" y1="${s.start.y}" x2="${s.target.x}" y2="${s.target.y}" stroke="#2a62d9" stroke-width="0.2" stroke-dasharray="1 0.8"/>` + hull(s.start, a.boat.length, a.boat.beam, '#9bf'));
      if (s.gate) o.push(`<line x1="${s.gate.a.x}" y1="${s.gate.a.y}" x2="${s.gate.b.x}" y2="${s.gate.b.y}" stroke="#f60" stroke-width="0.5"/><line x1="${s.target.x}" y1="${s.target.y}" x2="${s.gate.c.x}" y2="${s.gate.c.y}" stroke="#f60" stroke-width="0.15" stroke-dasharray="1 0.8"/>`);
      if (s.buoy) o.push(`<circle cx="${s.buoy.x}" cy="${s.buoy.y}" r="0.9" fill="#e22" stroke="#fff" stroke-width="0.2"/>`);
      if (s.bowPt) o.push(`<circle cx="${s.bowPt.x}" cy="${s.bowPt.y}" r="0.8" fill="#e0e"/>`);
      o.push(hull(s.target, a.boat.length, a.boat.beam, '#3c3'));
      o.push(`<text x="${s.target.x + 1.5}" y="${s.target.y - 1.5}" font-size="2.2" font-weight="bold">${i + 1}:${s.kind}</text>`);
    });
    const ax = cx - span / 2 + 14, ay = cy - span / 2 + 14, wx = Math.sin(wa), wy = -Math.cos(wa); // arrow points the way the wind BLOWS (towards)
    o.push(`<g stroke="#06c" stroke-width="0.5" fill="#06c"><line x1="${ax + wx * 7}" y1="${ay + wy * 7}" x2="${ax - wx * 7}" y2="${ay - wy * 7}"/><circle cx="${ax - wx * 7}" cy="${ay - wy * 7}" r="1"/></g>`);
    o.push(`<text x="${cx - span / 2 + 2}" y="${cy + span / 2 - 3}" font-size="3" font-weight="bold">${a.id} (${a.boat.id}) wind from ${Math.round(wa * 180 / Math.PI + 360) % 360} deg, ${world}</text></svg>`);
    const p2 = await browser.newPage({ viewport: { width: px, height: px } });
    await p2.setContent('<body style="margin:0">' + o.join('') + '</body>');
    await p2.screenshot({ path: path.join(out, 'dock-' + world + '-' + a.id.replace(/^dock\./, '') + '.png') });
    await p2.close();
  }
  console.log(data.res.length + ' images in ' + out);
  await browser.close();
})();
