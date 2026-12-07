// Boat review shots (developer aid, modes spec 12.1): fixed poses of every class that has a 3D model, at high and med.
// Poses: side (hike 0), three-quarter from the bow (hiking, a little heel), cockpit (the helm's own view), chase (the camera behind and above).
// Output: docs/screenshots/view3d-boats/<class>-<pose>-<preset>.jpg plus one metrics line per shot (draw calls, triangles, mean luminance).
// The shots are for a human to look at (missing parts, wrong colours, floating crew): only "not empty, not black, not blown out" is asserted (exit code 1 otherwise).
// Nothing here reads a photograph: the models are procedural and the poses are numbers.
// usage: node tools/view3d-boat-shots.js [outDir] [--classes=opti,tera,ilca,zest,feva] [--presets=high,med] [--poses=side,three,cockpit,chase,kite,collapse]
// kite / collapse: only for classes with a spinnaker (the Feva): the gennaker flying full / collapsing, seen from the leeward bow quarter
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2), flag = (k, d) => { const a = args.find(x => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
const OUT = args.find(a => !a.startsWith('--')) || path.join(ROOT, 'docs', 'screenshots', 'view3d-boats');
const CLASSES = flag('classes', 'opti,tera,ilca,zest,feva').split(',');
const PRESETS = flag('presets', 'high,med').split(',');
const POSES = flag('poses', 'side,three,cockpit,chase,kite,collapse').split(',');

(async () => {
  const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
  const { serve } = require(path.join(ROOT, 'tools', 'serve'));
  const srv = await serve({ port: 0 });
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  let bad = 0;
  for (const q of PRESETS) for (const cls of CLASSES) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
    const page = await ctx.newPage();
    page.on('pageerror', e => { bad++; console.error('pageerror', e.message); });
    page.on('console', m => { if (m.type() === 'error') { bad++; console.error('console.error', m.text()); } });
    await page.goto(srv.url + '?world=true#perf=3&v3dq=' + q);
    await page.waitForFunction(() => window.KOS && KOS.App && KOS.View3D, null, { timeout: 20000 });
    await page.evaluate(c => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true }); KOS.App.play('sail.free.' + c, { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); }, cls);
    await page.waitForTimeout(500);
    await page.evaluate(() => KOS.View3D.set(true));
    await page.waitForFunction(() => KOS.View3D.active, null, { timeout: 30000 });
    await page.waitForFunction(() => window.__v3dView && window.__v3dView.debug.sceneryReady, null, { timeout: 30000 });
    await page.waitForTimeout(1200);
    const hasKite = await page.evaluate(() => KOS.App.run.inst.boat.cls.hasSpinnaker !== 'none');
    for (const pose of POSES) {
      if ((pose === 'kite' || pose === 'collapse') && !hasKite) continue;
      const m = await page.evaluate(async pose => {
        const v = window.__v3dView, d = v.debug, b = KOS.App.run.inst.boat, L = b.cls.length;
        const fx = Math.sin(b.heading), fy = -Math.cos(b.heading), rx = -fy, ry = fx;
        const lee = b.tack === 'starboard' ? -1 : 1, kiteOn = pose === 'kite' || pose === 'collapse';
        const set = hike => { b.hike = hike; b.speed = Math.min(b.speed, 0.2); if (kiteOn) { b.spinnaker = true; b.spiCollapsed = pose === 'collapse'; } };
        const P = {
          side: { hike: 0, p: { x: b.x + rx * (L * 1.5 + 2), y: b.y + ry * (L * 1.5 + 2), eye: 1.3, tx: b.x, ty: b.y, th: 1.0, fov: 46 } },
          three: { hike: 1, p: { x: b.x + fx * (L * 0.9 + 1.5) + rx * (L * 0.8 + 1.5), y: b.y + fy * (L * 0.9 + 1.5) + ry * (L * 0.8 + 1.5), eye: 1.9, tx: b.x, ty: b.y, th: 1.1, fov: 52 } },
          kite: { hike: 0.5, p: { x: b.x + fx * (L * 0.5) + lee * rx * (L * 1.2 + 4), y: b.y + fy * (L * 0.5) + lee * ry * (L * 1.2 + 4), eye: 2.4, tx: b.x, ty: b.y, th: 2.2, fov: 62 } },
        }[pose === 'collapse' ? 'kite' : pose];
        if (P) { KOS.View3D.setCam('chase'); } else KOS.View3D.setCam(pose === 'cockpit' ? 'cockpit' : 'chase');
        for (let i = 0; i < (kiteOn ? 130 : 40); i++) {
          await new Promise(r => requestAnimationFrame(r));
          set(P ? P.hike : (pose === 'cockpit' ? 0.6 : 0.3));
          if (P) d.setPose(Object.assign({}, P.p, { x: b.x + (P.p.x - P.p.tx), y: b.y + (P.p.y - P.p.ty), tx: b.x, ty: b.y }));
          else d.setPose(null);
          KOS.View3D.frame(0.5);
        }
        const info = d.renderer.info; info.autoReset = false; info.reset(); d.renderer.render(d.scene, d.camera);
        const r = { calls: info.render.calls, tris: info.render.triangles };
        info.autoReset = true;
        const cv = document.getElementById('view3d-canvas'), t = document.createElement('canvas'); t.width = 64; t.height = 36;
        const g = t.getContext('2d'); g.drawImage(cv, 0, 0, 64, 36); const px = g.getImageData(0, 0, 64, 36).data; let s = 0;
        for (let i = 0; i < px.length; i += 4) s += (px[i] + px[i + 1] + px[i + 2]) / 3;
        r.lum = Math.round(s / (px.length / 4));
        r.url = cv.toDataURL('image/jpeg', 0.9);
        return r;
      }, pose);
      fs.writeFileSync(path.join(OUT, cls + '-' + pose + '-' + q + '.jpg'), Buffer.from(m.url.split(',')[1], 'base64'));
      const okLum = m.lum > 25 && m.lum < 235;
      if (!okLum) bad++;
      console.log(q.padEnd(5), cls.padEnd(6), pose.padEnd(8), JSON.stringify({ calls: m.calls, tris: m.tris, lum: m.lum }), okLum ? '' : 'FAIL luminance band');
    }
    await ctx.close();
  }
  await browser.close(); await srv.close();
  if (bad) { console.error(bad + ' problem(s)'); process.exit(1); }
})().catch(e => { console.error(e); process.exit(1); });
