// W1 developer aid: the Optimist in the storm from the side (4 m eye, 7 m away, looking slightly down) and from above, to see the hull riding on the drawn surface.
// usage: node tools/view3d-hull-shot.js [outDir] -> r3-seas-hull-storm-side.jpg, r3-seas-hull-storm-down.jpg
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const OUT = process.argv[2] || path.join(ROOT, 'docs', 'superpowers', 'specs', 'view3d-shots');
(async () => {
  const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
  const { serve } = require(path.join(ROOT, 'tools', 'serve'));
  const srv = await serve({ port: 0 });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.error('pageerror', e.message));
  await page.goto(srv.url + '?world=true#perf=3&v3dq=high');
  await page.waitForFunction(() => window.KOS && KOS.App && KOS.View3D, null, { timeout: 20000 });
  await page.evaluate(() => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true }); KOS.App.play('sail.free.opti', { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); });
  await page.waitForTimeout(500);
  await page.click('.kc [data-btn="view3d"]');
  await page.waitForFunction(() => KOS.View3D.active, null, { timeout: 30000 });
  await page.waitForFunction(() => window.__v3dView && window.__v3dView.debug.sceneryReady, null, { timeout: 30000 });
  const urls = await page.evaluate(async () => {
    const W = KOS.World, d = window.__v3dView.debug, inst = KOS.App.run.inst, wind = inst.scene.wind, waves = d.waves, c = document.getElementById('view3d-canvas');
    wind.setBase(0, 22); wind.sea.setOverride({ venue: 'sound', k: 1.25, swell: undefined });
    const at = W.venues.sound.courseArea || W.anchor('sound', 'courseArea', null);
    inst.boat.x = at.x; inst.boat.y = at.y; inst.boat.speed = 0;
    Object.defineProperty(inst.view3dFeed(), 'sky', { configurable: true, get: () => ({ dark: 0.7, flash: 0 }) });
    const out = [];
    for (let k = 0; k < 2; k++) {
      for (let i = 0; i < 90; i++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.5); }
      for (let i = 0; i < 80; i++) waves.update(0.25);
      const b = inst.boat;
      for (let n = 0; n < 1; n++) { // the boat in the middle of the frame
        for (let i = 0; i < 40; i++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.05); }
        d.setPose({ x: b.x + 6, y: b.y + 1, eye: k ? 5 : 4, tx: b.x, ty: b.y, th: 0.3, fov: 50 });
        for (let i = 0; i < 6; i++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.05); }
        window.__v3dView.frame(0.05); out.push(c.toDataURL('image/jpeg', 0.9));
        d.setPose(null);
      }
    }
    return out;
  });
  fs.mkdirSync(OUT, { recursive: true });
  urls.forEach((u, i) => fs.writeFileSync(path.join(OUT, 'r3-seas-hull-storm-' + (i === 0 ? "side" : "down") + ".jpg"), Buffer.from(u.split(',')[1], 'base64')));
  await browser.close(); await srv.close();
})().catch(e => { console.error(e); process.exit(1); });
