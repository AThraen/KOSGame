// Round 4 (boat scenery) shots and measurements (developer aid, not part of the suite): fixed poses over the marina, rendered at each preset.
// Output: <outDir>/r4-<pose>-<preset>.jpg and one JSON metrics line per pose: draw calls and triangles of the WHOLE scene and of the boat scenery alone
// (the difference between rendering with boatScenery.group visible and hidden), the part's stats(), and the time of the first frames.
// usage: node tools/view3d-r4-shots.js <outDir> [--only=name,name] [--presets=high,med,low] [--tag=r4]
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2), flag = (k, d) => { const a = args.find(x => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
const OUT = args.find(a => !a.startsWith('--')) || path.join(ROOT, 'docs', 'superpowers', 'specs', 'view3d-shots');
const ONLY = flag('only', '') ? flag('only').split(',') : null;
const PRESETS = flag('presets', 'high').split(',');
const TAG = flag('tag', 'r4');

// frame: x east, y south (three Z). The marina: M4 / M5 combs at about (30..150, 250..340), M1 spine at (-120..95, 175..235).
const POSES = {
  'marina-water': { x: 62, y: 352, eye: 2.4, tx: 80, ty: 320, th: 1.2, fov: 62 },                 // spec 15.1: from the water south-west of the M5 L row
  'marina-aerial': { x: 95, y: 345, eye: 120, tx: 100, ty: 290, th: 0, fov: 55 },                 // spec 15.2: both combs, both sides (the worst-case pose of B2b)
  'marina-over': { x: 90, y: 290, eye: 70, tx: 90, ty: 292, th: 0, fov: 70 },                     // straight down over the combs: the most boats in the frustum
  'marina-m1': { x: -30, y: 150, eye: 25, tx: -30, ty: 205, th: 0.5, fov: 70 },                   // the pole berths of M1 from the north
  'dinghy-park': { x: 45, y: 17, eye: 2.6, tx: 22, ty: 27, th: 1.0, fov: 72 },                   // spec 15.3 (B3): trolleys, racks, masts (the park is at about (23, 25), v increases to the south)
  'dinghy-park-racks': { x: 16, y: 19.5, eye: 3.4, tx: 12.3, ty: 33, th: 1.0, fov: 62 },             // B3: the steel racks, from the water side of the park
  'slipway': { x: -4, y: -5, eye: 1.8, tx: 6, ty: 9, th: 0.8, fov: 60 },                  // spec 15.4: dinghies on the ramp, the trolley at its foot and the one afloat (from behind the ramp top)
  'slipway-boats': { x: 12, y: 15, eye: 2.6, tx: 5, ty: 8, th: 0.4, fov: 60 },                  // B3 review: the two trolley boats on the drawn slab, from the quay beside its head
  'slipway-aerial': { x: 14, y: 17, eye: 9, tx: 3, ty: 4, th: 0, fov: 62 },                     // B3: the ramp from above (boats on the slab, the trolley at its foot, the dinghy afloat)
  'club-jetty-aerial': { x: -2, y: -9, eye: 14, tx: -15, ty: 2, th: 0, fov: 62 },                 // B3: the RIBs along C-R from above
  'club-jetty-ribs': { x: -4, y: -9, eye: 3.4, tx: -15, ty: 3, th: 0.2, fov: 64 },              // spec 15.5: RIBs on C-R from the water north-east of jetty C, the H-boat on its buoy beyond
  'club-buoys': { x: -28, y: -8, eye: 2.4, tx: -40, ty: -14, th: 0.6, fov: 64 },                  // B3 review: the small keelboat on mooringBuoys[0] and the H-boat beyond
  'marina-wide': { x: 20, y: 420, eye: 40, tx: 20, ty: 240, th: 0, fov: 85 },                     // wide: all of M1..M5 in view
};

(async () => {
  const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
  const { serve } = require(path.join(ROOT, 'tools', 'serve'));
  const srv = await serve({ port: 0 });
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const VP = { viewport: { width: 1280, height: 720 } };
  for (const q of PRESETS) {
    const ctx = await browser.newContext(VP);
    await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
    const page = await ctx.newPage();
    page.on('pageerror', e => console.error('pageerror', e.message));
    page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.error('console.' + m.type(), m.text()); });
    await page.goto(srv.url + '?world=true#perf=3&v3dq=' + q);
    await page.waitForFunction(() => window.KOS && KOS.App && KOS.View3D, null, { timeout: 20000 });
    await page.evaluate(() => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true }); KOS.App.play('sail.free.opti', { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); });
    await page.waitForTimeout(500);
    await page.click('.kc [data-btn="view3d"]');
    await page.waitForFunction(() => KOS.View3D.active, null, { timeout: 30000 });
    await page.waitForFunction(() => window.__v3dView, null, { timeout: 10000 });
    await page.waitForFunction(() => window.__v3dView.debug.sceneryReady, null, { timeout: 30000 });
    await page.waitForTimeout(1000);
    for (const [name, P] of Object.entries(POSES)) {
      if (ONLY && !ONLY.includes(name)) continue;
      const m = await page.evaluate(async P => {
        const d = window.__v3dView.debug, bs = d.boatScenery;
        if (!bs) return { error: 'no boat scenery' };
        d.setPose({ x: P.x, y: P.y, eye: P.eye, tx: P.tx, ty: P.ty, th: P.th, fov: P.fov });
        for (let i = 0; i < 40; i++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.5); }
        const info = d.renderer.info; info.autoReset = false;
        const count = () => { info.reset(); d.renderer.render(d.scene, d.camera); return { calls: info.render.calls, tris: info.render.triangles }; };
        const withB = count(); bs.group.visible = false; const without = count(); bs.group.visible = true;
        info.autoReset = true;
        return { whole: withB, boats: { calls: withB.calls - without.calls, tris: withB.tris - without.tris }, stats: bs.stats() };
      }, P);
      const url = await page.evaluate(() => { window.__v3dView.frame(0.5); return document.getElementById('view3d-canvas').toDataURL('image/jpeg', 0.9); });
      fs.writeFileSync(path.join(OUT, TAG + '-' + name + '-' + q + '.jpg'), Buffer.from(url.split(',')[1], 'base64'));
      console.log(q.padEnd(5), name.padEnd(14), JSON.stringify(m));
    }
    await ctx.close();
  }
  await browser.close(); await srv.close();
})().catch(e => { console.error(e); process.exit(1); });
