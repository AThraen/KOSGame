// Phone layout shots and HUD rectangles (developer aid): true map, 3D / 2D, portrait and landscape phones, touch + isMobile.
// usage: node tools/view3d-phone-shots.js [outDir] [--only=name,name]   (names: 412x915-3d-opti, 412x915-2d-opti, 412x915-3d-29er, 412x915-2d-29er, 360x740-3d-29er, 915x412-3d-opti, menu-3d)
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const OUT = args.find(a => !a.startsWith('--')) || path.join(ROOT, 'docs', 'superpowers', 'specs', 'view3d-shots');
const onlyArg = args.find(a => a.startsWith('--only='));
const ONLY = onlyArg ? onlyArg.slice(7).split(',') : null;
const SHOTS = [
  { w: 412, h: 915, mode: '3d', boat: 'opti' }, { w: 412, h: 915, mode: '2d', boat: 'opti' },
  { w: 412, h: 915, mode: '3d', boat: '29er' }, { w: 412, h: 915, mode: '2d', boat: '29er' },
  { w: 360, h: 740, mode: '3d', boat: '29er' }, { w: 915, h: 412, mode: '3d', boat: 'opti' },
  { w: 915, h: 412, mode: '3d', boat: '29er' }, { w: 740, h: 360, mode: '3d', boat: '29er' },
  { w: 412, h: 915, mode: 'menu', boat: 'opti' },
];
(async () => {
  const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
  const { serve } = require(path.join(ROOT, 'tools', 'serve'));
  const srv = await serve({ port: 0 });
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  for (const S of SHOTS) {
    const name = S.w + 'x' + S.h + '-' + (S.mode === 'menu' ? 'menu-3d' : S.mode) + '-' + S.boat;
    if (ONLY && !ONLY.some(o => name.includes(o))) continue;
    const ctx = await browser.newContext({ viewport: { width: S.w, height: S.h }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
    const page = await ctx.newPage();
    page.on('pageerror', e => console.error('pageerror', e.message));
    await page.goto(srv.url + '?world=true#perf=3&v3dq=med');
    await page.waitForFunction(() => window.KOS && KOS.App && KOS.View3D, null, { timeout: 20000 });
    await page.evaluate(b => { KOS.Storage.saveProfile({ name: 'Ida', age: '10-12', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true, view3dBy: { sail: false } }); KOS.App.play('sail.free.' + b, { force: true }); }, S.boat);
    await page.waitForTimeout(800);
    await page.evaluate(() => { const i = KOS.App.run.inst; if (i && i.skipIntro) i.skipIntro(); });
    if (S.mode !== '2d') {
      await page.evaluate(() => KOS.View3D.set(true));
      await page.waitForFunction(() => KOS.View3D.active, null, { timeout: 30000 });
      await page.waitForFunction(() => window.__v3dView && window.__v3dView.debug.sceneryReady, null, { timeout: 30000 });
    }
    if (S.mode !== '2d') await page.evaluate(() => KOS.View3D.setCam('chase'));
    await page.waitForTimeout(S.mode === 'menu' ? 2500 : 7000);
    if (S.mode === 'menu') {
      await page.click('.dots-btn'); await page.waitForTimeout(500);
      const b3 = await page.$('.play-menu [data-view="3d"]'); if (b3) { await b3.click(); await page.waitForTimeout(800); }
    }
    await page.screenshot({ path: path.join(OUT, 'phone-' + name + '.jpg'), type: 'jpeg', quality: 85 });
    console.log('shot', name);
    await ctx.close();
  }
  await browser.close(); await srv.close();
})().catch(e => { console.error(e); process.exit(1); });
