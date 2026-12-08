// KØS SEJL - tools/check-sea-bind.js
// Headless Chrome check (cannot run in Node): after KOS.App.play(id) one activity per sea mode has KOS.App.run.inst.scene.wind.sea
// (sea plan R2), the live race is not live, rowschool has none, and the activity overrides (params.sea) arrive in sea.override.
//   node tools/check-sea-bind.js [--sea=0]     --sea=0: the page URL gets #sea=0, every mode must then have NO sea
// Exit 0 = all as expected.
const { chromium } = require('playwright');
const path = require('path');
const url = require('url');

// [mode, activity id, expected override fields (subset of sea.override)]
const CASES = [
  ['sail', 'sail.free.zest', {}],
  ['sail', 'sail.heavy.zest', { k: 1.1 }],
  ['race', 'race.j70.1', { live: false }],
  ['school', null, { k: 0.6, swellK: 0.5 }],      // first school.* activity
  ['nav', 'nav.night', {}],
  ['nav', 'nav.cardinal', { swell: { hs: 0.45, fromDeg: 35, tp: 6 } }],
  ['rib', 'rib.learn', {}],
  ['rib', 'rib.storm', { k: 1.25, shelter: 0.6 }],
  ['dock', 'dock.opti.jetty', {}],
  ['halloween', 'xmas.lucia', { k: 0.7 }],
  ['soslag', 'soslag.duel1', {}],
  ['rowschool', 'rowschool.r10', null],           // null: unbound, wind.sea must be absent
];

(async () => {
  const off = process.argv.includes('--sea=0');
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  const errs = [];
  page.on('pageerror', e => errs.push('pageerror ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console ' + m.text()); });
  await page.goto(url.pathToFileURL(path.join(__dirname, '..', 'index.html')).href + (off ? '#sea=0' : ''));
  await page.waitForFunction(() => window.KOS && KOS.modesReady && KOS.App, null, { timeout: 30000 });
  await page.evaluate(() => {
    KOS.Storage.saveProfile({ name: 'Ida', age: '10-12', sailNo: '123', boatColor: '#ff7a3d' });
    KOS.Storage.saveSettings({ unlockAll: true, sound: false, music: false, reducedMotion: true });
  });
  let bad = 0;
  for (const [mode, idIn, want] of CASES) {
    const r = await page.evaluate(({ idIn, mode }) => {
      const id = idIn || KOS.Activities.list({ mode }).sort((a, b) => a.order - b.order)[0].id;
      if (!KOS.App.play(id, { force: true })) return { id, err: 'could not start' };
      const inst = KOS.App.run.inst, w = inst.scene && inst.scene.wind;
      const sea = w && w.sea;
      const out = { id, hasWind: !!w, hasSea: !!sea, override: sea ? JSON.parse(JSON.stringify(sea.override)) : null, k: null, live: null };
      if (sea) { const p = sea.params(); out.k = p.k; out.at = sea.at(0, 0).hs; }
      try { KOS.App.quit && KOS.App.quit(); } catch (e) { /* ignore */ }
      return out;
    }, { idIn, mode });
    let ok = !r.err && r.hasWind;
    if (ok) {
      if (off || want === null) ok = !r.hasSea;
      else {
        ok = r.hasSea && Object.keys(want).every(k => JSON.stringify(r.override[k]) === JSON.stringify(want[k]));
        if (mode === 'race') ok = ok && r.override.live === false;
      }
    }
    console.log((ok ? 'ok   ' : 'FAIL ') + mode + ' ' + r.id + ' ' + JSON.stringify(r));
    if (!ok) bad++;
  }
  if (errs.length) { console.error(errs.slice(0, 5).join('\n')); bad++; }
  await browser.close();
  console.log(bad ? 'check-sea-bind: ' + bad + ' FAILED' : 'check-sea-bind: all ' + CASES.length + ' ok');
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
