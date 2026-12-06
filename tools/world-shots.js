// KØS SEJL — tools/world-shots.js
// Headless screenshots of the 2D game on the legacy and the true-scale world, side by side for review.
//   node tools/world-shots.js [outDir]   -> old-*.png (?world=legacy) and new-*.png (?world=true)
// Views: the hub map, free sailing in the bay (start, a few seconds later) and the boat in the club basin.
// Headless Chrome only, one page at a time.
const { chromium } = require('playwright');
const path = require('path');
const url = require('url');
const fs = require('fs');
const out = path.resolve(process.argv[2] || path.join(__dirname, '..', 'docs', 'superpowers', 'specs', 'true-scale-shots'));
fs.mkdirSync(out, { recursive: true });
const base = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const errors = [];
  for (const [prefix, world] of [['old', 'legacy'], ['new', 'true']]) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(world + ' pageerror ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(world + ' console ' + m.text()); });
    await page.goto(base + '?world=' + world);
    await page.waitForFunction(() => window.KOS && KOS.App && KOS.World, null, { timeout: 15000 });
    const variant = await page.evaluate(() => KOS.World.variant);
    if (variant !== world) throw new Error('expected variant ' + world + ' got ' + variant);
    await page.evaluate(() => {
      KOS.Storage.saveProfile({ name: 'Ida', age: '10-12', sailNo: '123', boatColor: '#ff7a3d' });
      KOS.Storage.saveSettings({ unlockAll: true });
      KOS.U.setWindUnit(KOS.Storage.settings().windUnit);
      if (KOS.Tilt) KOS.Tilt.force = false;
    });
    // 1. the hub map (the home map of the harbour)
    await page.evaluate(() => KOS.App.show('hub'));
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(out, prefix + '-hub.png') });
    // 2. free sailing in the bay: the start, then after a few seconds
    const ok = await page.evaluate(() => KOS.App.play('sail.free.opti', { force: true }));
    if (!ok) throw new Error('could not start sail.free.opti on ' + world);
    try { await page.click('.sc-go', { timeout: 3000 }); } catch (e) { /* no intro card */ }
    await page.waitForTimeout(1500);
    await page.screenshot({ path: path.join(out, prefix + '-sail-start.png') });
    await page.keyboard.down('ArrowRight'); await page.waitForTimeout(400); await page.keyboard.up('ArrowRight');
    await page.waitForTimeout(5000);
    await page.screenshot({ path: path.join(out, prefix + '-sail-later.png') });
    const info = await page.evaluate(() => { const b = KOS.App.run && KOS.App.run.inst && KOS.App.run.inst.boat; return b ? { x: Math.round(b.x), y: Math.round(b.y) } : null; });
    console.log(prefix, world, 'boat after the sail:', JSON.stringify(info));
    // 3. the same boat teleported to the club basin spawn of THIS world ('pier' venue), a few seconds on
    await page.evaluate(() => { const i = KOS.App.run.inst, b = i.boat, sp = KOS.World.get('pier').spawn; b.x = sp.x; b.y = sp.y; b.hdg = sp.heading; if ('speed' in b) b.speed = 0; });
    await page.waitForTimeout(2500);
    await page.screenshot({ path: path.join(out, prefix + '-sail-basin.png') });
    // 4. the sail map (the overview button, top left) shows the whole play area
    try { await page.click('button[aria-label*="Kort"], .hud-map, [data-act="map"]', { timeout: 1500 }); await page.waitForTimeout(1500); await page.screenshot({ path: path.join(out, prefix + '-sail-map.png') }); } catch (e) { /* no map button found: skipped */ }
    await ctx.close();
  }
  await browser.close();
  console.log(errors.length ? 'ERRORS:\n' + errors.join('\n') : 'no console errors');
  process.exit(errors.length ? 1 : 0);
})().catch(e => { console.error('ERR', e.message); process.exit(1); });
