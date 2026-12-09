// Final contact-sheet shots (developer aid): one 3D chase/cockpit frame per mode family, high quality.
// usage: node tools/view3d-final-shots.js [outDir]   -> final-mode-<id>.jpg
// (xmas.lucia stands for the halloween family: the hunt itself is closed outside its season window)
const path = require('path'), fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const OUT = process.argv[2] || path.join(ROOT, 'docs', 'superpowers', 'specs', 'view3d-shots');
const MODES = process.argv[3] ? process.argv[3].split(',') : ['sail.free.opti', 'sail.rings', 'race.j70.1', 'school.steer', 'dock.opti.jetty', 'rib.tow', 'nav.buoys', 'soslag.duel1', 'xmas.lucia', 'rowschool.r10'];
(async () => {
  const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
  const { serve } = require(path.join(ROOT, 'tools', 'serve'));
  const srv = await serve({ port: 0 });
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  for (const id of MODES) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
    const page = await ctx.newPage();
    page.on('pageerror', e => console.error(id, 'pageerror', e.message));
    try {
      await page.goto(srv.url + '?world=true#perf=3&v3dq=high');
      await page.waitForFunction(() => window.KOS && KOS.App && KOS.View3D, null, { timeout: 20000 });
      await page.evaluate(i => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true }); KOS.App.play(i, { force: true }); const r = KOS.App.run && KOS.App.run.inst; r && r.skipIntro && r.skipIntro(); }, id);
      await page.waitForTimeout(800);
      await page.evaluate(() => KOS.View3D.set(true));
      await page.waitForFunction(() => KOS.View3D.active, null, { timeout: 30000 });
      await page.waitForFunction(() => window.__v3dView && window.__v3dView.debug.sceneryReady, null, { timeout: 30000 });
      await page.evaluate(() => KOS.View3D.setCam('chase'));
      await page.waitForTimeout(2500);
      const r = await page.evaluate(() => { const cv = document.getElementById('view3d-canvas'); return { w: cv.width, url: window.__v3dView.frame(0.5) !== undefined && cv.toDataURL('image/jpeg', 0.85) }; });
      fs.writeFileSync(path.join(OUT, 'final-mode-' + id + '.jpg'), Buffer.from(r.url.split(',')[1], 'base64'));
      console.log('ok', id);
    } catch (e) { console.log('FAIL', id, e.message.split('\n')[0]); }
    await ctx.close();
  }
  await browser.close(); await srv.close();
})();
