// Shots of the school lesson 1 'stop' step in 3D on a phone: the STOP pill of the zones layer and the coach bubble (spec 'Coach bubble and the STOP label').
// usage: node tools/shot-zones.js [outDir] [tag]   (default outDir: the OS temp folder of this session, tag: 'before')
// Writes zones-<w>x<h>-<tag>.png at 412x915 (portrait) and 915x412 (landscape), and prints the label's and the coach's boxes in CSS px.
// Headless Chrome over tools/serve.js, never a window.
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2);
const OUT = args[0] || path.join('C:/Users/AllanThraen/AppData/Local/Temp/claude/ktmp-phone-layouts');
const TAG = args[1] || 'before';
const SIZES = [{ w: 412, h: 915 }, { w: 915, h: 412 }];

(async () => {
  const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
  const { serve } = require(path.join(ROOT, 'tools', 'serve'));
  const srv = await serve({ port: 0 });
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  for (const S of SIZES) {
    const ctx = await browser.newContext({ viewport: { width: S.w, height: S.h }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
    const page = await ctx.newPage();
    page.on('pageerror', e => console.error('pageerror', e.message));
    await page.goto(srv.url + '?world=true#perf=3&v3dq=med');
    await page.waitForFunction(() => window.KOS && KOS.App && KOS.View3D, null, { timeout: 20000 });
    await page.evaluate(() => {
      KOS.Storage.saveProfile({ name: 'Ida', age: '10-12', sailNo: '1' });
      KOS.Storage.saveSettings({ sound: false, unlockAll: true, assist: 'easy', view3dCam: null, view3dCamBy: {} });
      const a = KOS.Activities.get('school.steer'); if (a.mode === 'school') { a.params.cx = 200; a.params.cy = -500; }
      KOS.App.play('school.steer', { force: true }); const i = KOS.App.run.inst; i.skipIntro && i.skipIntro();
      i.setAutopilot(true);
    });
    await page.evaluate(() => KOS.View3D.set(true));
    await page.waitForFunction(() => KOS.View3D.active, null, { timeout: 40000 });
    await page.waitForFunction(() => window.__v3dView && window.__v3dView.debug.sceneryReady, null, { timeout: 40000 });
    // run the lesson on until the stop step is up and waiting for the boat to stop in the ring
    await page.evaluate(async () => {
      const i = KOS.App.run.inst, S2 = i.state;
      for (let k = 0; k < 60 * 400 && !(S2.step && S2.step.id === 'stop' && S2.phase === 'go' && S2.wait <= 0); k++) { i.update(KOS.DT); if (k % 60 === 0) KOS.View3D.frame(0.5); }
    });
    // the bubble is on screen for a few seconds: sample while it is up
    await page.evaluate(async () => { for (let k = 0; k < 30; k++) { await new Promise(q => setTimeout(q, 40)); KOS.View3D.frame(0.5); } });
    const info = await page.evaluate(() => {
      const v = window.__v3dView, Z = v.debug.layers.instances.get('zones').inst;
      const bg = Z.buoyGroup, lb = bg.children.find(c => c.name === 'zone-label');
      const c = document.querySelector('.coach.in'), r = c ? c.getBoundingClientRect() : null;
      return { step: KOS.App.run.inst.state.step && KOS.App.run.inst.state.step.id, label: lb ? { visible: lb.visible, opacity: lb.material.opacity } : null, coach: r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom } : null };
    });
    console.log(JSON.stringify({ size: S.w + 'x' + S.h, tag: TAG, info }));
    const file = path.join(OUT, 'zones-' + S.w + 'x' + S.h + '-' + TAG + '.png');
    await page.screenshot({ path: file });
    console.log('wrote ' + file);
    await ctx.close();
  }
  await browser.close();
  await srv.close();
})().catch(e => { console.error(e); process.exit(1); });
