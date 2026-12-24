// Headless draw-call and frame-cost probe for the 3D view (developer aid, never a window).
// Opens the true map at a forced 3D preset on a throttled phone, sails or races, and reports per frame:
//   calls  renderer.info.render.calls summed over every render() of the frame (main pass + any mirror pass), mean and max
//   tris   triangles of the same frames (mean)
//   draw   KOS.View3D.drawMs: the view's frame() (update + render), mean / p90 ms
//   script CDP ScriptDuration over the window / frames drawn (all page JS per frame, the game's own step included)
//   by     one frame's draws split by owner: boats (the feed's boats and crews), agents, scenery, boatScenery, marks, other
//
//   node tools/view3d-drawcalls.js [--q=low] [--rate=4] [--secs=6] [--ids=sail.free.opti,race.opti.1] [--json=out.json] [--hash=v3dmerge=0]
//     --hash  more hash switches, e.g. v3dmerge=0 (the low preset without its merged meshes: the before of perf/lowtier-drawcalls)
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const opt = (n, d) => { const a = process.argv.find(x => x.startsWith('--' + n + '=')); return a ? a.slice(n.length + 3) : d; };
const Q = opt('q', 'low'), RATE = +opt('rate', 4), SECS = +opt('secs', 6), IDS = opt('ids', 'sail.free.opti,race.opti.1').split(','), JSON_OUT = opt('json', null), EXTRA = opt('hash', '');

(async () => {
  const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
  const { serve } = require('./serve');
  const srv = await serve({ port: 0 });
  const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--enable-gpu-rasterization', '--ignore-gpu-blocklist'] });
  const out = {};
  try {
    for (const id of IDS) {
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
      await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const page = await ctx.newPage();
      page.on('pageerror', e => console.error('pageerror', e.message));
      await page.goto(srv.url + '?world=true#perf=3&v3dq=' + Q + (EXTRA ? '&' + EXTRA : ''));
      await page.waitForFunction(() => window.KOS && KOS.App && KOS.View3D, null, { timeout: 20000 });
      await page.evaluate(id => {
        KOS.Storage.saveProfile({ name: 'Ida', age: '10-12', sailNo: '1' });
        KOS.Storage.saveSettings({ sound: false, unlockAll: true });
        KOS.App.play(id, { force: true });
      }, id);
      await page.waitForTimeout(800);
      await page.evaluate(() => { const i = KOS.App.run.inst; if (i && i.skipIntro) i.skipIntro(); });
      await page.evaluate(() => KOS.View3D.set(true));
      await page.waitForFunction(() => KOS.View3D.active, null, { timeout: 40000 });
      await page.waitForFunction(() => window.__v3dView && window.__v3dView.debug.sceneryReady, null, { timeout: 40000 });
      await page.evaluate(() => window.__v3dView.debug.sceneryReady);
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: RATE });
      await cdp.send('Performance.enable');
      await page.waitForTimeout(4000); // warm-up: shaders, agents, the race start
      const m0 = await cdp.send('Performance.getMetrics');
      const r = await page.evaluate(winMs => new Promise(res => {
        const v = window.__v3dView, R = v.debug.renderer, orig = R.render;
        let calls = 0, tris = 0; const per = [], tri = [], draw = [];
        R.render = function (s, c) { orig.call(this, s, c); calls += R.info.render.calls; tris += R.info.render.triangles; };
        const t0 = performance.now();
        function f(now) {
          if (calls) { per.push(calls); tri.push(tris); draw.push(KOS.View3D.drawMs || 0); }
          calls = 0; tris = 0;
          if (now - t0 < winMs) requestAnimationFrame(f); else { R.render = orig; done(); }
        }
        function done() {
          if (!KOS.View3D.active || !v.debug.scene) { res({ preset: v.preset, gaveUp: true, frames: per.length, calls: { mean: 0, p90: 0, max: 0 }, tris: 0, draw: { mean: 0, p90: 0, max: 0 }, by: {} }); return; } // the FPS governor closed 3D (an overloaded machine)
          // one more frame, with every drawn object counted by its owner
          const d = v.debug, own = new Map(), tag = (root, k) => root && root.traverse(o => own.set(o, k));
          tag(d.scene, 'other');
          if (d.scenery) tag(d.scenery.group, 'scenery');
          if (d.boatScenery) tag(d.boatScenery.group, 'boatScenery');
          if (d.marks && d.marks.group) tag(d.marks.group, 'marks');
          for (const x of d.views.values()) tag(x.model.root, 'boats');
          for (const x of d.agentViews.values()) tag(x.model.root, 'agents');
          const by = {}, wrapped = [];
          d.scene.traverse(o => { if (!(o.isMesh || o.isPoints || o.isLine || o.isSprite)) return; const prev = o.onBeforeRender; wrapped.push([o, prev]); o.onBeforeRender = function () { const k = own.get(o) || 'other'; by[k] = (by[k] || 0) + 1; return prev.apply(this, arguments); }; });
          requestAnimationFrame(() => {
            for (const [o, p] of wrapped) o.onBeforeRender = p;
            const st = a => { const s = a.slice().sort((x, y) => x - y); return { mean: +(a.reduce((x, y) => x + y, 0) / (a.length || 1)).toFixed(2), p90: +(s[Math.floor(s.length * 0.9)] || 0).toFixed(2), max: s[s.length - 1] || 0 }; };
            res({ preset: v.preset, dpr: d.dpr, frames: per.length, calls: st(per), tris: st(tri).mean, draw: st(draw), by });
          });
        }
        requestAnimationFrame(f);
      }), SECS * 1000);
      const m1 = await cdp.send('Performance.getMetrics');
      const met = (m, k) => (m.metrics.find(x => x.name === k) || {}).value || 0;
      r.scriptMs = +((met(m1, 'ScriptDuration') - met(m0, 'ScriptDuration')) * 1000 / Math.max(1, r.frames)).toFixed(2);
      r.taskMs = +((met(m1, 'TaskDuration') - met(m0, 'TaskDuration')) * 1000 / Math.max(1, r.frames)).toFixed(2);
      out[id] = r;
      if (r.gaveUp) console.log(id + ': the 3D view closed during the window (the FPS governor gave up)');
      console.log(id.padEnd(16) + ' ' + r.preset + ' dpr ' + r.dpr + '  ' + r.frames + 'f  calls mean ' + r.calls.mean + ' max ' + r.calls.max + '  tris ' + Math.round(r.tris)
        + '  draw ' + r.draw.mean + '/' + r.draw.p90 + ' ms  script ' + r.scriptMs + ' ms/f  task ' + r.taskMs + ' ms/f  by ' + JSON.stringify(r.by));
      await ctx.close();
    }
  } finally { await browser.close(); await srv.close(); }
  if (JSON_OUT) fs.writeFileSync(JSON_OUT, JSON.stringify(out, null, 1));
})().catch(e => { console.error(e); process.exit(1); });
