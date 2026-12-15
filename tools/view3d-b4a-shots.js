// Round 4 B4a shots (developer aid, not part of the suite): the scenery's sailing agents (traffic on via #v3dtraffic=1; the nearest ones carry crews, B4b) per class at 15 m, 40 m and 120 m, an Optimist training line (spawned through boatscenery.spawnGroup) and two bay views (a 30 m high oblique over the KOS marina and a low one).
// The classes are spawned right after the scenery is ready (before the automatic spawn fills the cap; `keep` exempts them from the cap shrink). The player's boat is never near a camera pose (the bay is 340 m away, the oblique frames the water north of the marina).
// The frames are read from the view's canvas (no HUD, no coach dialog). Output: <outDir>/r4-b4a-<name>.jpg. usage: node tools/view3d-b4a-shots.js [outDir] [preset]
const path = require('path'), fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const OUT = process.argv[2] || path.join(ROOT, 'docs', 'superpowers', 'specs', 'view3d-shots'), PRESET = process.argv[3] || 'high';
(async () => {
  const { chromium } = require('playwright'), { serve } = require('./serve');
  const srv = await serve({ port: 0 }), browser = await chromium.launch({ headless: true, channel: 'chrome' });
  fs.mkdirSync(OUT, { recursive: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.error('pageerror', e.message));
  await page.goto(srv.url + '?world=true#perf=3&v3dq=' + PRESET + '&v3dtraffic=1');
  await page.waitForFunction(() => window.KOS && KOS.App && KOS.View3D, null, { timeout: 20000 });
  await page.evaluate(() => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true }); KOS.App.play('sail.free.opti', { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); });
  await page.waitForTimeout(500);
  await page.click('.kc [data-btn="view3d"]');
  await page.waitForFunction(() => KOS.View3D.active && window.__v3dView && window.__v3dView.debug.sceneryReady, null, { timeout: 40000 });
  await page.evaluate(async () => { const m = await import('./view3d/boats/registry.js'); await m.preload(['opti', 'zest', 'feva', 'ilca', 'hboat', 'j70']); });
  const C = { x: 80, y: -380 }, M = { x: -47, y: -150 };
  await page.evaluate(({ C, M }) => {
    const d = window.__v3dView.debug, bs = d.boatScenery;
    d.setPose({ x: C.x, y: C.y + 30, eye: 2.4, tx: C.x, ty: C.y - 50, th: 0, fov: 62 });
    // one of each class around the bay point C (the class shots), then a few more north of the marina (the oblique)
    [['opti', -20, -40, 0.5], ['zest', 30, -60, 2.0], ['feva', -50, -90, -1.2], ['ilca', 60, -110, 1.0], ['hboat', -10, -150, 2.6], ['j70', 100, -170, 1.5]].forEach(([c, dx, dy, h]) => bs.spawnAgent({ classId: c, region: 'bay', x: C.x + dx, y: C.y + dy, heading: h, keep: true }));
    [['hboat', 0, -20, 0.6], ['j70', 50, -60, 1.1], ['zest', -40, -50, 0.2], ['ilca', 90, 10, 2.1], ['feva', 20, 30, 1.6], ['hboat', -90, -30, 0.9]].forEach(([c, dx, dy, h]) => bs.spawnAgent({ classId: c, region: 'bay', x: M.x + dx, y: M.y + dy, heading: h, keep: true }));
    bs.spawnGroup({ classId: 'opti', region: 'bay', x: C.x + 120, y: C.y - 20, heading: 1.2, keep: true }, 2);
  }, { C, M });
  await page.waitForTimeout(9000);
  const snap = async name => { const url = await page.evaluate(() => { window.__v3dView.frame(0.5); return document.getElementById('view3d-canvas').toDataURL('image/jpeg', 0.9); }); fs.writeFileSync(path.join(OUT, 'r4-b4a-' + name + '.jpg'), Buffer.from(url.split(',')[1], 'base64')); console.log('r4-b4a-' + name); };
  const pose = (id, off, dist) => page.evaluate(({ id, off, dist }) => { const d = window.__v3dView.debug, ag = d.boatScenery.info.agentList.find(x => x.id === id); if (!ag) return false; const b = ag.b, ang = b.heading + off; d.setPose({ x: b.x + Math.sin(ang) * dist, y: b.y - Math.cos(ang) * dist, eye: dist < 30 ? 2.6 : 3.5, tx: b.x, ty: b.y, th: 0.8, fov: dist > 80 ? 40 : 55 }); window.__v3dView.frame(0.1); return true; }, { id, off, dist });
  const all = await page.evaluate(C => window.__v3dView.debug.boatScenery.info.agentList.filter(a => a.kind === 'sail' && Math.hypot(a.b.x - C.x, a.b.y - C.y) < 300).map(a => [a.id, a.cls, !!a.leader || !!a.group]), C);
  console.log(JSON.stringify(all));
  const done = {};
  for (const [id, cls, grp] of all) { if (done[cls] || (cls === 'opti' && grp)) continue; done[cls] = 1; for (const dist of [15, 40, 120]) { await pose(id, 1.2, dist); await pose(id, 1.2, dist); await page.evaluate(() => { window.__v3dView.debug.boatScenery.info.agentList.forEach(x => { x.crewOn = false; }); for (let k = 0; k < 6; k++) window.__v3dView.frame(0.1); }); await page.waitForTimeout(400); const cr = await page.evaluate(id => { const ag = window.__v3dView.debug.boatScenery.info.agentList.find(x => x.id === id), m = ag && ag.view, sg = m && m.info && (m.info.sailor || (m.info.sailors && m.info.sailors[0])); return { crewOn: !!(ag && ag.crewOn), sailorShown: !!(sg && sg.group && sg.group.visible) }; }, id); console.log(cls + ' ' + dist + ' m: crew ' + (cr.crewOn ? 'on' : 'off') + ', sailor ' + (cr.sailorShown ? 'drawn' : 'not drawn')); await snap(cls + '-' + dist); } }   // the nearest agents are crewed (B4b): the log says whether the shot shows the crewed look at 15 and 40 m
  // the training line: the leader with its followers from 45 m, and the followers' spacing
  const line = await page.evaluate(() => window.__v3dView.debug.boatScenery.info.agentList.filter(a => a.cls === 'opti' && a.group).map(a => [a.id, !!a.leader, Math.round(a.b.x), Math.round(a.b.y)]));
  console.log('line', JSON.stringify(line));
  const lead = all.find(a => a[1] === 'opti' && a[2]); if (lead) { await pose(lead[0], 0.9, 45); await pose(lead[0], 0.9, 45); await snap('opti-line-45'); }
  // the bay from 30 m up over the marina, then a low view of the same water
  await page.evaluate(M => window.__v3dView.debug.setPose({ x: -47, y: M.y + 90, eye: 30, tx: M.x + 20, ty: M.y - 60, th: 0.5, fov: 62 }), M); await page.waitForTimeout(300); await snap('bay-oblique');
  await page.evaluate(C => window.__v3dView.debug.setPose({ x: C.x, y: C.y + 60, eye: 3, tx: C.x + 20, ty: C.y - 80, th: 0.4, fov: 70 }), C); await page.waitForTimeout(300); await snap('bay');
  await browser.close(); await srv.close();
})().catch(e => { console.error(e); process.exit(1); });
