// C1 review shots (developer aid, not part of the suite): fixed poses that match the viewpoints of the KØS club reference photos
// (the user's read-only appearance references: nothing from them is copied, textured from or traced here), rendered at high and one at med.
// Output: docs/superpowers/specs/view3d-shots/club-<pose>-<preset>.jpg and a metrics line per pose (draw calls, triangles) on stdout.
// usage: node tools/view3d-club-shots.js [outDir] [--only=name,name] [--presets=high,med,low] [--tag=club]
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2), flag = (k, d) => { const a = args.find(x => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
const OUT = args.find(a => !a.startsWith('--')) || path.join(ROOT, 'docs', 'superpowers', 'specs', 'view3d-shots');
const ONLY = flag('only', '') ? flag('only').split(',') : null;
const PRESETS = flag('presets', 'high,med').split(',');
const TAG = flag('tag', 'club');

// frame: x east, y south (three Z); clubhouse centre (31.4, 64.4), front faces (-0.23, -0.97) (north, towards the water and the slip)
const POSES = {
  // clubhouse front from the gravel parking side: eye 2.4 m, 15 m off the facade, looking at the door/window band
  'clubhouse-front': { x: 33.0, y: 46.0, eye: 2.4, tx: 25.0, ty: 64.0, th: 4.4, fov: 74 },
  // dinghy park and the two gear sheds from the asphalt road, the smaller shed (KØS sign) right of centre
  'dinghy-park-sheds': { x: 18.5, y: 54.0, eye: 2.0, tx: 18.0, ty: 34.0, th: 2.6, fov: 70 },
  // slipway looking north-west: slip, jetty, island breakwater beyond, sauna and trolleys on the left
  'slipway-nw': { x: 14.5, y: 20.0, eye: 1.9, tx: -45.0, ty: -8.0, th: 1.0, fov: 76 },
  // from the water in front of the club
  'from-water': { x: 60.0, y: -118.0, eye: 2.2, tx: 28.0, ty: 50.0, th: 3.0, fov: 62 },
  // from the outer end of the bathing pier back towards Svaneknoppen
  'pier-end': { x: -158.0, y: -181.0, eye: 2.9, tx: 25.0, ty: 45.0, th: 3.0, fov: 66 },
  // standing on the bathing pier looking back along it to the shore (backrest, ladders, rings, light poles)
  'pier-walk': { x: -176.0, y: -182.0, eye: 2.6, tx: -283.0, ty: -146.0, th: 2.4, fov: 66 },
  // aerial oblique from the north
  'aerial-north': { x: 30.0, y: -150.0, eye: 85.0, tx: 35.0, ty: 45.0, th: 0.0, fov: 52 },
  // the roof terrace and the external steel stair seen from the front-right (west) of the clubhouse
  'clubhouse-terrace': { x: 1.0, y: 57.0, eye: 2.2, tx: 13.0, ty: 68.0, th: 4.5, fov: 70 },
  // plan view for layout checks (developer only)
  'top': { x: 40.0, y: 38.0, eye: 190.0, tx: 40.0, ty: 38.5, th: 0.0, fov: 40, dev: true },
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
    await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; window.__meshStats = true; });
    const page = await ctx.newPage();
    page.on('pageerror', e => console.error('pageerror', e.message));
    page.on('console', m => { if (m.type() === 'error') console.error('console.error', m.text()); });
    await page.goto(srv.url + '?world=true#perf=3&v3dq=' + q);
    await page.waitForFunction(() => window.KOS && KOS.App && KOS.View3D, null, { timeout: 20000 });
    await page.evaluate(() => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true }); KOS.App.play('sail.free.opti', { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); });
    await page.waitForTimeout(500);
    await page.click('.kc [data-btn="view3d"]');
    await page.waitForFunction(() => KOS.View3D.active, null, { timeout: 30000 });
    await page.waitForFunction(() => window.__v3dView, null, { timeout: 10000 });
    await page.waitForFunction(() => window.__v3dView.debug.sceneryReady, null, { timeout: 30000 });
    await page.waitForTimeout(1500);
    for (const [name, P] of Object.entries(POSES)) {
      if (ONLY ? !ONLY.includes(name) : (P.dev && q !== 'high')) continue;
      const m = await page.evaluate(async P => {
        const d = window.__v3dView.debug;
        d.setPose({ x: P.x, y: P.y, eye: P.eye, tx: P.tx, ty: P.ty, th: P.th, fov: P.fov });
        for (let i = 0; i < 4; i++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.5); }
        const info = d.renderer.info; d.renderer.info.autoReset = false; d.renderer.info.reset(); d.renderer.render(d.scene, d.camera);
        const r = { calls: info.render.calls, tris: info.render.triangles, geoms: info.memory.geometries, textures: info.memory.textures };
        d.renderer.info.autoReset = true; const sc = d.scenery.stats(); r.sceneryMeshes = sc.meshes; r.sceneryTris = sc.triangles;
        if (window.__meshStats) { const rows = []; d.scenery.group.traverse(o => { if (o.isMesh) { const g = o.geometry, n = (g.index ? g.index.count : g.attributes.position.count) / 3 * (o.isInstancedMesh ? o.count : 1); rows.push([o.name, Math.round(n), o.visible]); } }); rows.sort((a, b) => b[1] - a[1]); r.top = rows.slice(0, 14).map(x => x.join(':')).join(' '); }
        return r;
      }, P);
      const url = await page.evaluate(() => { window.__v3dView.frame(0.5); return document.getElementById('view3d-canvas').toDataURL('image/jpeg', 0.9); });
      fs.writeFileSync(path.join(OUT, TAG + '-' + name + '-' + q + '.jpg'), Buffer.from(url.split(',')[1], 'base64'));
      console.log(q.padEnd(5), name.padEnd(18), JSON.stringify(m));
    }
    await ctx.close();
  }
  await browser.close(); await srv.close();
})().catch(e => { console.error(e); process.exit(1); });
