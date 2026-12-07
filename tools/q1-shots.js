// Q1 developer aid (not part of the suite): the same pose in the prototype (?q=high) and in the game at high and med. Output: docs/superpowers/specs/view3d-shots/q1-*.jpg
// usage: node tools/q1-shots.js [outDir]   (the prototype must be at C:/Projects/KOSGame-3d/proto/3d; both servers are started here)
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const OUT = process.argv[2] || path.join(ROOT, 'docs', 'superpowers', 'specs', 'view3d-shots');
const PROTO_ROOT = 'C:/Projects/KOSGame-3d';
(async () => {
  const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
  const { serve } = require(path.join(ROOT, 'tools', 'serve'));
  const game = await serve({ port: 0 }), proto = await serve({ port: 0, root: PROTO_ROOT });
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const VP = { viewport: { width: 1280, height: 720 } };
  const poses = {};
  const PQ = process.env.PROTO_QUERY || '';
  // 1. prototype: cockpit and chase poses
  for (const [name, qs] of [['cockpit', ''], ['chase', '&chase=boat']]) {
    const ctx = await browser.newContext(VP), page = await ctx.newPage();
    page.on('pageerror', e => console.error('proto pageerror', e.message));
    await page.goto(proto.url + 'proto/3d/index.html?q=high&warm=20&look=0' + qs + PQ);
    await page.waitForFunction(() => window.__kos3d, null, { timeout: 30000 });
    await page.waitForTimeout(2500);
    poses[name] = await page.evaluate(() => { const c = window.__kos3d.camera, d = c.getWorldDirection(new c.position.constructor()); const b = window.__kos3d.player; return { bx: b.x, by: b.y, bh: b.heading, x: c.position.x, y: c.position.z, eye: c.position.y, tx: c.position.x + d.x * 200, ty: c.position.z + d.z * 200, th: c.position.y + d.y * 200, fov: c.fov }; });
    await page.screenshot({ path: path.join(OUT, 'q1-proto-high-' + name + '.jpg'), type: 'jpeg', quality: 85 });
    await ctx.close();
  }
  console.log(JSON.stringify(poses));
  // 2. game at high / med
  for (const q of ['high', 'med']) {
    const ctx = await browser.newContext(VP);
    await ctx.addInitScript(v => { window.__KOS_V3D_TEST = true; Object.assign(window, v); }, JSON.parse(process.env.V3D_TUNE || '{}'));
    const page = await ctx.newPage();
    page.on('pageerror', e => console.error('game pageerror', e.message));
    await page.goto(game.url + '?world=true#perf=3&v3dq=' + q);
    await page.waitForFunction(() => window.KOS && KOS.App && KOS.View3D, null, { timeout: 20000 });
    await page.evaluate(() => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true }); KOS.App.play('sail.free.opti', { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); });
    await page.waitForTimeout(500);
    await page.click('.kc [data-btn="view3d"]');
    await page.waitForFunction(() => KOS.View3D.active, null, { timeout: 30000 });
    await page.waitForFunction(() => window.__v3dView, null, { timeout: 10000 });
    await page.evaluate(() => window.__v3dView.debug.sceneryReady);
    await page.waitForTimeout(1500);
    const info = await page.evaluate(() => ({ q: KOS.View3D.quality(), preset: window.__v3dView.debug.renderer.getPixelRatio() }));
    console.log(q, JSON.stringify(info));
    for (const [name, P] of Object.entries(poses)) {
      await page.evaluate(async ([P0, process_noRot]) => {
        // the prototype pose relative to its boat, carried over to the game boat (same offset and bearing)
        const b = KOS.App.run.inst.boat, d = process_noRot ? 0 : b.heading - P0.bh, c = Math.cos(d), s = Math.sin(d);
        const rot = (x, y) => [x * c - y * s, x * s + y * c];
        const [px, py] = rot(P0.x - P0.bx, P0.y - P0.by), [qx, qy] = rot(P0.tx - P0.bx, P0.ty - P0.by);
        const P = { x: b.x + px, y: b.y + py, eye: P0.eye, tx: b.x + qx, ty: b.y + qy, th: P0.th, fov: P0.fov };
        window.__v3dView.debug.setPose(P);
        for (let i = 0; i < 4; i++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.5); }
      }, [P, !process.env.ROTATE]);
      const url = await page.evaluate(() => { window.__v3dView.frame(0.5); return document.getElementById('view3d-canvas').toDataURL('image/jpeg', 0.88); });
      fs.writeFileSync(path.join(OUT, 'q1-game-' + q + '-' + name + '.jpg'), Buffer.from(url.split(',')[1], 'base64'));
    }
    await ctx.close();
  }
  await browser.close(); await game.close(); await proto.close();
})().catch(e => { console.error(e); process.exit(1); });
