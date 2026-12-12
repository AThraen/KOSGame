// The 3D wind indicators (view3d/windmark.js): desktop chase and cockpit shots and a phone shot, true map, boat sails under way.
// usage: node tools/view3d-wind-shots.js [outDir] [--boat=opti]   (writes wind-desktop-chase.jpg, wind-desktop-cockpit.jpg, wind-phone-chase.jpg)
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const OUT = args.find(a => !a.startsWith('--')) || path.join(ROOT, 'docs', 'superpowers', 'specs', 'view3d-shots');
const boatArg = args.find(a => a.startsWith('--boat='));
const BOAT = boatArg ? boatArg.slice(7) : 'opti';
const SHOTS = [
  { name: 'wind-desktop-chase', w: 1440, h: 900, cam: 'chase', phone: false },
  { name: 'wind-desktop-cockpit', w: 1440, h: 900, cam: 'cockpit', phone: false },
  { name: 'wind-phone-chase', w: 412, h: 915, cam: 'chase', phone: true },
];
(async () => {
  const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
  const { serve } = require(path.join(ROOT, 'tools', 'serve'));
  const srv = await serve({ port: 0 });
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  for (const S of SHOTS) {
    const ctx = await browser.newContext(S.phone ? { viewport: { width: S.w, height: S.h }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 } : { viewport: { width: S.w, height: S.h } });
    await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
    const page = await ctx.newPage();
    page.on('pageerror', e => console.error('pageerror', e.message));
    page.on('console', m => { if (m.type() === 'error') console.error('console.error', m.text()); });
    await page.goto(srv.url + '?world=true#perf=3&v3dq=med');
    await page.waitForFunction(() => window.KOS && KOS.App && KOS.View3D, null, { timeout: 20000 });
    await page.evaluate(b => { KOS.Storage.saveProfile({ name: 'Ida', age: '10-12', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true, view3dBy: { sail: false } }); KOS.App.play('sail.free.' + b, { force: true }); }, BOAT);
    await page.waitForTimeout(800);
    await page.evaluate(() => { const i = KOS.App.run.inst; if (i && i.skipIntro) i.skipIntro(); });
    await page.evaluate(() => KOS.View3D.set(true));
    await page.waitForFunction(() => KOS.View3D.active, null, { timeout: 30000 });
    await page.waitForFunction(() => window.__v3dView && window.__v3dView.debug.sceneryReady, null, { timeout: 30000 });
    await page.evaluate(c => KOS.View3D.setCam(c), S.cam);
    await page.waitForTimeout(7000);
    await page.screenshot({ path: path.join(OUT, S.name + '.jpg'), type: 'jpeg', quality: 85 });
    console.log('shot', S.name, await page.evaluate(() => { const w = __v3dView.debug.wind; return w ? JSON.stringify({ shown: w.state.shown, label: w.label }) : 'no wind'; }));
    await ctx.close();
  }
  await browser.close(); await srv.close();
})().catch(e => { console.error(e); process.exit(1); });
