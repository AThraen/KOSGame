// KØS SEJL — tools/test-world-sea.js  (suite 'worldsea', headless Chrome, never a window)
// Regression: on the TRUE map (?world=true) every sea activity of the modes school / soslag / nav / sail must start in water and keep the boat afloat:
//   school lessons used to start aground on the beach (bay.schoolCentre was the legacy placeholder on land), soslag.duel1 on land, nav.channel into the quay, nav.swim on the shore.
// For each activity: KOS.App.play(id, {force:true}), start (.sc-go), 4 s of sim, then the boat must not be on land / grounded, and every mark / ring / item / gate end
// the mode set up must be on water (not solid). Modes with a live race or a non-sea family are skipped.
const { chromium } = require('playwright');
const { serve } = require('./serve');
let fails = 0;
const ok = (c, m) => { if (!c) { fails++; console.error('FAIL ' + m); } else console.log('ok   ' + m); };
const MODES = (process.env.KOS_SEA_MODES || 'school,soslag,nav,sail').split(',');

(async () => {
  const srv = await serve({ port: 0 });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  const errs = [];
  page.on('pageerror', e => errs.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && /mode crashed/.test(m.text())) errs.push(m.text()); });
  await page.goto(new URL('/?world=true', srv.url).href);
  await page.waitForFunction(() => window.KOS && KOS.App && KOS.World && KOS.World.variant === 'true', null, { timeout: 20000 });
  await page.evaluate(() => { KOS.Storage.saveProfile({ name: 'Ida', age: '10-12', sailNo: '1', boatColor: '#f70' }); KOS.Storage.saveSettings({ unlockAll: true, sound: false }); });
  const ids = await page.evaluate(MODES => KOS.Activities.list().filter(a => MODES.indexOf(a.mode) >= 0 && !a.liveRace).map(a => a.id), MODES);
  ok(ids.some(i => /^school\./.test(i)) && ids.some(i => /^soslag\./.test(i)) && ids.some(i => /^nav\./.test(i)) && ids.some(i => /^sail\./.test(i)), 'activities found for every mode (' + ids.length + ')');
  for (const id of ids) {
    await page.evaluate(id => KOS.App.play(id, { force: true }), id);
    try { await page.click('.sc-go', { timeout: 3000 }); } catch (e) { /* no card */ }
    await page.waitForTimeout(4000);
    const r = await page.evaluate(() => {
      const i = KOS.App.run && KOS.App.run.inst, a = KOS.App.run && KOS.App.run.activity, b = i && i.boat;
      if (!b) return null;
      const W = KOS.World, v = W.get((a && a.params && a.params.venue) || (a && a.mode === 'nav' ? 'harbor' : 'bay'));
      const S = i.state || {}, bad = [];
      const chk = (p, what) => { if (p && typeof p.x === 'number' && W.isSolid(v, p.x, p.y)) bad.push(what + ' (' + Math.round(p.x) + ',' + Math.round(p.y) + ')'); };
      (S.marks || []).forEach(m => chk(m, 'mark')); (S.rings || []).forEach(m => chk(m, 'ring')); (S.items || []).forEach(m => chk(m, 'item'));
      (S.steps || []).forEach((st, k) => { chk(st.a, 'step' + k + '.a'); chk(st.b, 'step' + k + '.b'); chk(st.m, 'step' + k + '.m'); });
      return { land: W.isSolid(v, b.x, b.y), grounded: !!b.grounded, x: Math.round(b.x), y: Math.round(b.y), bad: bad.slice(0, 4), n: bad.length };
    });
    ok(r && !r.land && !r.grounded && r.n === 0, id + ' starts in water and stays afloat 4 s (' + JSON.stringify(r) + ')');
    await page.evaluate(() => KOS.App.show('menu'));
  }
  ok(errs.length === 0, 'no mode crashed / page errors (' + errs.slice(0, 3).join(' | ') + ')');
  await browser.close(); srv.close && srv.close();
  if (fails) { console.error(fails + ' check(s) failed'); process.exit(1); }
  console.log('world sea test passed');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
