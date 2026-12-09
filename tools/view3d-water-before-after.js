// W1/W2 developer aid: the 3D water side by side, an older checkout (left, e.g. a git worktree of bee1b23) and this one (right), same poses, headless Chrome.
//   rows: calm harbour (8 kn), bay (12 kn), Sound (14 kn), storm (22 kn, darkened sky); chase camera with the boat by default, --eye = a 2.6 m eye over the water
// usage: node tools/view3d-water-before-after.js <beforeDir> [--preset=high|med] [--eye] [--label=bee1b23] [outDir]
// output: <outDir>/w2-before-after[-eye]-<preset>.jpg (default docs/superpowers/specs/view3d-shots)
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2), flag = (k, d) => { const a = args.find(x => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
const pos = args.filter(a => !a.startsWith('--'));
const BEFORE = path.resolve(pos[0] || ''), OUT = pos[1] || path.join(ROOT, 'docs', 'superpowers', 'specs', 'view3d-shots');
const PRESET = flag('preset', 'high'), EYE = args.includes('--eye'), LABEL = flag('label', 'bee1b23');
const ROWS = [
  { label: 'calm harbour, 8 kn', where: 'harbour', venue: 'harbor', kn: 8 },
  { label: 'bay, 12 kn', where: 'bay', venue: 'bay', kn: 12 },
  { label: 'Sound, 14 kn', where: 'sound', venue: 'sound', kn: 14 },
  { label: 'storm, 22 kn (dark sky)', where: 'sound', venue: 'sound', kn: 22, k: 1.25, dark: 0.7 },
].map(r => Object.assign({ chase: !EYE }, r));

async function shoot(browser, root) {
  const { serve } = require(path.join(ROOT, 'tools', 'serve'));
  const srv = await serve({ port: 0, root });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.error('pageerror', e.message));
  page.on('console', m => { if (m.text().includes('sky intensity')) console.log(m.text()); });
  await page.goto(srv.url + '?world=true#perf=3&v3dq=' + PRESET);
  await page.waitForFunction(() => window.KOS && KOS.App && KOS.View3D, null, { timeout: 20000 });
  await page.evaluate(() => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true }); KOS.App.play('sail.free.opti', { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); });
  await page.waitForTimeout(500);
  await page.click('.kc [data-btn="view3d"]');
  await page.waitForFunction(() => KOS.View3D.active, null, { timeout: 30000 });
  await page.waitForFunction(() => window.__v3dView && window.__v3dView.debug.sceneryReady, null, { timeout: 30000 });
  const urls = [];
  for (const R of ROWS) {
    urls.push(await page.evaluate(async ({ R }) => {
      const inst = KOS.App.run.inst, wind = inst.scene.wind, W = KOS.World, d = window.__v3dView.debug, c = document.getElementById('view3d-canvas');
      wind.setBase(0, R.kn);
      if (wind.sea && wind.sea.setOverride) wind.sea.setOverride({ venue: R.venue, k: R.k || 1, swell: undefined });
      const at = R.where === 'bay' ? (W.anchor('bay', 'schoolCentre', null) || W.anchor('bay', 'courseArea')) : R.where === 'harbour' ? (W.anchor('pier', 'mooringBuoys', []).find(p => !(KOS.Sea && KOS.Sea.solidAt && KOS.Sea.solidAt(p.x, p.y))) || W.venues.pier.spawn) : (W.venues.sound.courseArea || W.anchor('sound', 'courseArea', null));
      const fd = inst.view3dFeed();
      Object.defineProperty(fd, 'sky', { configurable: true, get: () => R.dark ? { dark: R.dark, flash: 0 } : null });
      inst.boat.x = R.chase ? at.x : at.x + 600; inst.boat.y = at.y; inst.boat.speed = 0;
      if (R.chase) { d.setPose(null); window.__v3dView.setCamera('chase'); } else { window.__v3dView.setCamera('cockpit'); d.setPose({ x: at.x, y: at.y, eye: 2.6, tx: at.x, ty: at.y - 120, th: 0.4, fov: 62 }); }
      for (let i = 0; i < 90; i++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.5); }
      if (d.waves && d.waves.update) for (let i = 0; i < 80; i++) d.waves.update(0.25);
      for (let i = 0; i < 4; i++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.05); }
      window.__v3dView.frame(0.05);
      console.log(R.label, 'sky intensity', d.scene.backgroundIntensity.toFixed(2));
      return c.toDataURL('image/jpeg', 0.9);
    }, { R }));
  }
  await ctx.close(); await srv.close();
  return urls;
}

(async () => {
  const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const before = await shoot(browser, BEFORE), after = await shoot(browser, ROOT);
  const TW = 640, TH = 360;
  const cell = (u, l) => '<div><img src="' + u + '" style="width:' + TW + 'px;height:' + TH + 'px;display:block"><div style="padding:2px 6px">' + l + '</div></div>';
  const html = '<body style="margin:0;background:#111;font:13px sans-serif;color:#eee"><div style="display:grid;grid-template-columns:' + TW + 'px ' + TW + 'px">' +
    ROWS.map((R, i) => cell(before[i], 'before (' + LABEL + '): ' + R.label) + cell(after[i], 'now (W2): ' + R.label)).join('') + '</div></body>';
  const page = await browser.newPage({ viewport: { width: 2 * TW, height: ROWS.length * (TH + 22) } });
  await page.setContent(html);
  await page.waitForFunction(() => [...document.images].every(i => i.complete));
  const out = path.join(OUT, 'w2-before-after' + (EYE ? '-eye' : '') + '-' + PRESET + '.jpg');
  await page.screenshot({ path: out, type: 'jpeg', quality: 85 });
  await browser.close();
  console.log('wrote', path.relative(ROOT, out));
})().catch(e => { console.error(e); process.exit(1); });
