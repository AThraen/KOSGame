// Before / after pictures of the low preset's merged meshes (perf/lowtier-drawcalls; developer aid, headless, never a window).
// One page per preset; the game is held still and, per camera pose, the same frame is rendered twice:
//   low:  A = the merged meshes (as shipped), B = the source meshes put back in their place (the picture without the merge)
//   any:  A = the scenery's matrices made once (matrixAutoUpdate false), B = the matrices recomposed every frame (matrixAutoUpdate true, as before)
// The pixels are compared exactly (gl.readPixels of the same frame state), so the only differences are the merge's own: float rounding of the baked vertices.
// Prints per pose: pixels that differ at all, by more than 2 and more than 8 levels, and the largest difference; writes A and B as PNG into outDir.
//   node tools/view3d-merge-compare.js [outDir] [--presets=low,med] [--ids=sail.free.opti,race.opti.1]
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2), flag = (k, d) => { const a = args.find(x => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
const OUT = args.find(a => !a.startsWith('--')) || path.join(ROOT, 'tools', 'tmp', 'merge-compare');
const PRESETS = flag('presets', 'low,med').split(','), IDS = flag('ids', 'sail.free.opti,race.opti.1').split(',');

(async () => {
  const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
  const { serve } = require('./serve');
  const srv = await serve({ port: 0 });
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  let worst = 0, errors = 0;
  try {
    for (const q of PRESETS) for (const id of IDS) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
      await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const page = await ctx.newPage();
      page.on('pageerror', e => { errors++; console.error('pageerror', e.message); });
      await page.goto(srv.url + '?world=true#perf=3&v3dq=' + q);
      await page.waitForFunction(() => window.KOS && KOS.App && KOS.View3D, null, { timeout: 20000 });
      await page.evaluate(id => { KOS.Storage.saveProfile({ name: 'Ida', age: '10-12', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true }); KOS.App.play(id, { force: true }); }, id);
      await page.waitForTimeout(800);
      await page.evaluate(() => { const i = KOS.App.run.inst; if (i && i.skipIntro) i.skipIntro(); KOS.View3D.set(true); });
      await page.waitForFunction(() => KOS.View3D.active && window.__v3dView && window.__v3dView.debug.sceneryReady, null, { timeout: 40000 });
      await page.evaluate(() => window.__v3dView.debug.sceneryReady);
      await page.waitForTimeout(3000);
      const res = await page.evaluate(async () => {
        const v = window.__v3dView, d = v.debug, R = d.renderer, gl = R.getContext(), orig = v.frame;
        v.frame = () => true;                                       // hold the picture: only the calls below draw
        const b = KOS.App.run.inst.boat, fx = Math.sin(b.heading), fy = -Math.cos(b.heading), rx = -fy, ry = fx, L = (b.cls && b.cls.length) || 2.3;
        const info = d.scenery.info, lt = (info.lights || [])[0], ch = (info.chimneys || [])[0];
        const poses = [
          ['chase', null],
          ['boat-side', { x: b.x + rx * (L * 1.5 + 2), y: b.y + ry * (L * 1.5 + 2), eye: 1.3, tx: b.x, ty: b.y, th: 1.0, fov: 46 }],
          ['boat-bow', { x: b.x + fx * (L + 1.5) + rx * (L + 1.5), y: b.y + fy * (L + 1.5) + ry * (L + 1.5), eye: 1.9, tx: b.x, ty: b.y, th: 1.1, fov: 52 }],
          ['harbour', { x: b.x, y: b.y, eye: 45, tx: b.x + fx * 150, ty: b.y + fy * 150, th: 0, fov: 60 }],
          lt ? ['light', { x: lt.x + 25, y: lt.y + 25, eye: 6, tx: lt.x, ty: lt.y, th: 5, fov: 50 }] : null,
          ch ? ['chimney', { x: ch.x + 400, y: ch.y + 400, eye: 30, tx: ch.x, ty: ch.y, th: 40, fov: 50 }] : null,
        ].filter(Boolean);
        const W = R.domElement.width, H = R.domElement.height;
        const grab = () => { R.render(d.scene, d.camera); const px = new Uint8Array(W * H * 4); gl.readPixels(0, 0, W, H, gl.RGBA, gl.UNSIGNED_BYTE, px); return { px, url: R.domElement.toDataURL('image/png') }; };
        const diff = (a, c) => { let any = 0, d2 = 0, d8 = 0, mx = 0; for (let i = 0; i < a.length; i += 4) { const m = Math.max(Math.abs(a[i] - c[i]), Math.abs(a[i + 1] - c[i + 1]), Math.abs(a[i + 2] - c[i + 2])); if (m) any++; if (m > 2) d2++; if (m > 8) d8++; if (m > mx) mx = m; } return { any, d2, d8, max: mx, px: a.length / 4 }; };
        // the merges of this view: the scenery's and every feed boat's
        const merges = [d.scenery.merge].concat([...d.views.values()].map(x => x.model.lowMerge)).filter(Boolean);
        const lists = merges.map(h => h.list), swap = back => { for (const list of lists) for (const g of list) { if (back) { for (const s of g.sources) g.parent.remove(s); g.mesh.visible = g.vis; } else { g.vis = g.mesh.visible; g.mesh.visible = false; for (const s of g.sources) g.parent.add(s); } } };
        const sceneryObjs = []; d.scenery.group.traverse(o => sceneryObjs.push(o));
        const out = [];
        for (const [name, p] of poses) {
          d.setPose(p); orig.call(v, 1); await new Promise(r => requestAnimationFrame(r));
          const A = grab(), row = { pose: name, calls: R.info.render.calls, A: A.url };
          if (merges.length) {
            swap(false); const B = grab(); row.callsB = R.info.render.calls; swap(true);
            row.merge = diff(A.px, B.px); row.B = B.url;
          }
          for (const o of sceneryObjs) o.matrixAutoUpdate = true;
          const C = grab(); for (const o of sceneryObjs) o.matrixAutoUpdate = false;
          row.matrices = diff(A.px, C.px);
          out.push(row);
        }
        d.setPose(null); v.frame = orig;
        return { preset: v.preset, merges: merges.map(h => ({ groups: h.groups, parts: h.parts })), out };
      });
      for (const r of res.out) {
        const base = q + '-' + id + '-' + r.pose;
        fs.writeFileSync(path.join(OUT, base + '-A.png'), Buffer.from(r.A.split(',')[1], 'base64'));
        if (r.B) fs.writeFileSync(path.join(OUT, base + '-B.png'), Buffer.from(r.B.split(',')[1], 'base64'));
        const m = r.merge, t = r.matrices;
        console.log((res.preset + ' ' + id + ' ' + r.pose).padEnd(36) + ' calls ' + r.calls + (r.callsB != null ? ' (unmerged ' + r.callsB + ')' : '')
          + (m ? '  merge: ' + m.any + ' px differ, >2: ' + m.d2 + ', >8: ' + m.d8 + ', max ' + m.max : '  (no merge at this preset)')
          + '  static matrices: ' + t.any + ' px differ, max ' + t.max + '  of ' + t.px);
        if (m) worst = Math.max(worst, m.d8); worst = Math.max(worst, t.d8);
      }
      console.log('  merges: ' + JSON.stringify(res.merges));
      await ctx.close();
    }
  } finally { await browser.close(); await srv.close(); }
  console.log('pictures in ' + OUT + '; pixels off by more than 8 levels, worst pose: ' + worst);
  process.exit(errors ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
