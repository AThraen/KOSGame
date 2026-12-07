// view3d suite (step S4): the lazy 3D shell. Headless Chrome over tools/serve.js, never a window.
//   Part A (node): file/deploy/cache invariants, i18n parity, the available() truth table, size budget.
//   Part B (browser): lazy load on first tap only, frames draw, back to 2D, sim keeps running, offline after warm-up, CSS visibility.
// The runner forces #perf=3 so the app governor never moves the level.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.error('FAIL ' + msg); } else console.log('ok   ' + msg); };
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const walk = (rel, out = []) => {
  for (const e of fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true })) {
    const r = rel + '/' + e.name;
    if (e.isDirectory()) walk(r, out); else out.push(r);
  }
  return out;
};

// ====================================================================== part A
async function partA() {
  console.log('-- part A (node)');
  const sw = read('sw.js');
  const pre = [...sw.match(/const PRECACHE = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  ok(!pre.some(f => f.startsWith('view3d/')), 'no view3d/ file is in PRECACHE (lazy by construction)');
  for (const f of ['js/ui/view3d.js', 'js/core/racecourse.js', 'css/view3d.css']) ok(pre.includes(f), f + ' is in PRECACHE');
  ok(/const V3 = '[0-9a-f]{12}'/.test(sw), 'sw.js carries V3 in the generated block');
  const gp = require('./gen-precache');
  const data = gp.collect();
  ok(sw.includes("const V3 = '" + data.v3 + "'"), 'V3 in sw.js matches the files under view3d/ (' + data.v3 + ')');
  const man = JSON.parse(read('view3d/manifest.json'));
  ok(man.v3 === data.v3 && man.files.length === data.v3files.length && man.files.every(f => fs.existsSync(path.join(ROOT, 'view3d', f))), 'view3d/manifest.json lists every file under view3d/ (' + man.files.length + ')');
  const iV = sw.indexOf("indexOf('/view3d/')"), iR = sw.indexOf('runtime-cache anything');
  ok(iV > 0 && iR > 0 && iV < iR, 'the /view3d/ fetch branch comes before the generic runtime-cache branch');
  ok(/kos-view3d-/.test(sw) && /k\.startsWith\('kos-view3d-'\) && k !== V3CACHE/.test(sw), 'activate deletes old kos-view3d-* caches');

  // no bare import specifiers under view3d/** (there is no import map), every specifier relative
  const re = /(?:\bfrom|\bimport)\s*(?:\(\s*)?(['"])([^'"\n]+)\1/g;
  let bare = [], seen = 0;
  for (const f of walk('view3d').filter(f => f.endsWith('.js'))) {
    let src = read(f);
    if (!f.endsWith('.min.js')) src = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/;[ \t]*\/\/.*$/gm, ';'); // comments (JSDoc @three_import lines) are not imports
    for (const m of src.matchAll(re)) {
      if (!/^\.\.?\//.test(m[2]) && /^[@\w]/.test(m[2]) && /^[\w@][\w@./-]*$/.test(m[2])) bare.push(f + ': ' + m[2]);
      seen++;
    }
  }
  ok(bare.length === 0 && seen > 5, 'no bare import specifiers under view3d/** (' + seen + ' specifiers checked' + (bare.length ? '; ' + bare.join(', ') : '') + ')');
  ok(read('view3d/vendor/three.module.min.js').includes('from"./three.core.min.js"'), 'three.module.min.js imports ./three.core.min.js');
  for (const f of ['view3d/vendor/addons/Sky.js', 'view3d/vendor/addons/Water.js']) ok(/from '\.\.\/three\.module\.min\.js'; \/\/ \[KOS patch\]/.test(read(f)), f + ' imports ../three.module.min.js, marked [KOS patch]');

  // nothing under view3d/ or tools/ mentions the reference photos folder
  const needle = ['docs', 'reference', 'photos'].join('/');
  const hits = [...walk('view3d'), ...walk('tools').filter(f => /\.(js|json|md)$/.test(f))].filter(f => read(f).includes(needle));
  ok(hits.length === 0, 'no file under view3d/ or tools/ mentions the reference photos folder' + (hits.length ? ' (' + hits.join(', ') + ')' : ''));

  // i18n: load the facade with a stub and compare the DA and EN trees
  const dicts = { da: {}, en: {} };
  const merge = (a, b) => { for (const k in b) { if (b[k] && typeof b[k] === 'object') merge(a[k] = a[k] || {}, b[k]); else a[k] = b[k]; } };
  const KOS = { I18n: { add: (l, d) => merge(dicts[l], d) }, t: k => k, Events: { on() {} } };
  const ctx = { KOS, document: undefined, navigator: {}, location: { protocol: 'https:' }, console };
  ctx.window = ctx; vm.createContext(ctx);
  vm.runInContext(read('js/ui/view3d.js'), ctx);
  const flat = (o, p = '', out = {}) => { for (const k in o) { if (o[k] && typeof o[k] === 'object') flat(o[k], p + k + '.', out); else out[p + k] = o[k]; } return out; };
  const da = flat(dicts.da), en = flat(dicts.en);
  const ka = Object.keys(da).sort(), ke = Object.keys(en).sort();
  const spec = ['btn.on', 'btn.off', 'btn.aria', 'loading', 'err.load', 'err.unsupported', 'hint.slow', 'cam.cockpit', 'cam.chase', 'cam.tv', 'cam.aria', 'map.aria', 'map.next', 'q.lowered', 'q.back2d', 'credit.osm', 'settings.label', 'settings.sub', 'credits.title', 'credits.body', 'compass.n'].map(k => 'view3d.' + k);
  ok(JSON.stringify(ka) === JSON.stringify(ke) && ka.every(k => String(da[k]).length && String(en[k]).length), 'view3d.* DA/EN key parity, no empty strings (' + ka.length + ' keys)');
  ok(spec.every(k => k in da), 'every view3d.* string of spec 14 is registered');

  // available() truth table
  const P = ctx.KOS.View3D.predicate;
  const base = { protocol: 'https:', variant: 'true', webgl2: true, perfLevel: 3, deviceMemory: 8, failed: false };
  const rows = [[{}, true], [{ protocol: 'http:' }, true], [{ protocol: 'file:' }, false], [{ variant: 'legacy' }, false], [{ webgl2: false }, false], [{ perfLevel: 0 }, false],
    [{ perfLevel: 1 }, true], [{ perfLevel: 2 }, true], [{ deviceMemory: 2 }, false], [{ deviceMemory: 0.5 }, false], [{ deviceMemory: 4 }, true], [{ deviceMemory: undefined }, true], [{ failed: true }, false]];
  ok(rows.every(([o, want]) => P(Object.assign({}, base, o)) === want), 'available() truth table (' + rows.length + ' rows)');

  // eligibility: Optimist free sail only
  const el = ctx.KOS.View3D.eligible;
  ok(el({ boat: 'opti' }, { mode: 'sail', params: { kind: 'free' } }) && !el({ boat: 'tera' }, { mode: 'sail', params: { kind: 'free' } }) && !el({ boat: 'opti' }, { mode: 'sail', params: { kind: 'rings' } }) && !el({ boat: 'opti' }, { mode: 'race', params: {} }), 'eligible(): Optimist and sail free only');

  // size budget
  const size = walk('view3d').reduce((n, f) => n + fs.statSync(path.join(ROOT, f)).size, 0);
  console.log('     view3d/ raw size: ' + (size / 1048576).toFixed(3) + ' MB (' + size + ' bytes, budget 1.6 MB)');
  ok(size <= 1.6 * 1048576, 'view3d size <= 1.6 MB');

  // quality.js: preset mapping and the FPS governor (spec 13.3), fed synthetic frame intervals
  const Q = await import('data:text/javascript;base64,' + Buffer.from(read('view3d/quality.js')).toString('base64')); // quality.js is pure ESM with no imports; the dir has no package.json type
  ok(Q.presetForLevel(3) === 'high' && Q.presetForLevel(2) === 'med' && Q.presetForLevel(1) === 'low' && Q.presetForLevel(0) === null, 'Perf level 3/2/1/0 -> high/med/low/none');
  ok(Q.startPreset(3, null) === 'high' && Q.startPreset(3, 'med') === 'med' && Q.startPreset(2, 'high') === 'med' && Q.startPreset(3, 'off') === 'high' && Q.startPreset(1, 'med') === 'low', 'startPreset(): remembered view3dQ lowers, never raises; "off"/junk ignored');
  ok(['high', 'med', 'low'].every(id => ['dprCap', 'water', 'shadows', 'far', 'buildingsKm', 'trees', 'skyline', 'wake', 'aiDetail', 'aiMax', 'antialias', 'fps'].every(k => k in Q.PRESETS[id])), 'preset table: every spec 13.2 row has a column in every preset');
  const run = (start, ms, sec, cfg) => { // returns {steps, gaveUp, t} after sec seconds of frames at ms
    const out = { steps: [], gaveUp: null }, g = Q.createGovernor({ preset: start, onStep: id => out.steps.push(id), onGiveUp: () => { out.gaveUp = t; } });
    let t = 0; while (t < sec * 1000) { g.tick(ms); t += ms; if (out.gaveUp !== null) break; }
    out.g = g; return out;
  };
  let g1 = run('high', 16.7, 60); ok(g1.steps.length === 0 && g1.gaveUp === null, 'governor: 60 fps on high never steps down');
  g1 = run('high', 30, 7); ok(g1.steps.length === 0, 'governor: 33 fps on high does nothing inside the 5 s cool-down + 3 s window (7 s)');
  g1 = run('high', 30, 12); ok(g1.steps.length === 1 && g1.steps[0] === 'med', 'governor: 33 fps on high steps down to med after cool-down + 3 s');
  g1 = run('high', 30, 40); ok(g1.steps.join() === 'med,low' && g1.gaveUp === null, 'governor: 33 fps steps high -> med -> low (the low floor is 24 fps), then stays (' + g1.steps + ')');
  g1 = run('high', 50, 60); ok(g1.steps.join() === 'med,low' && g1.gaveUp !== null && g1.gaveUp > 12000, 'governor: 20 fps steps to low and gives up after 4 s below 24 fps (at ' + g1.gaveUp + ' ms)');
  g1 = run('low', 50, 12); ok(g1.gaveUp !== null, 'governor: low below 24 fps for 4 s gives up');
  g1 = run('med', 22, 60); ok(g1.steps.length === 0, 'governor: 45 fps on med is within budget');
  {
    const out = []; const g = Q.createGovernor({ preset: 'high', onStep: id => out.push(id) });
    for (let i = 0; i < 400; i++) { g.tick(30); if (i % 150 === 149) g.tick(5000); } // hidden-tab / pause gaps keep restarting the window
    ok(out.length === 0, 'governor: a gap (hidden tab / pause) resets the window, so intermittent slow stretches never add up');
  }
  {
    const parts = Q.createParts('high'), seen = [];
    parts.add({ setPreset: p => seen.push(p) }); parts.apply('med'); parts.apply('low');
    ok(seen.join() === 'high,med,low', 'createParts(): scenery parts get the current preset on add and every change');
  }

  const yml = read('.github/workflows/pages.yml');
  ok(/cp -r [^\n]*\bview3d\b[^\n]*_site\//.test(yml) && /^# .*view3d/m.test(yml), 'pages.yml copies view3d to _site and says so in the header');
  ok(/'view3d'/.test(read('js/ui/storage.js')) === false && /view3d: false, view3dCam: 'chase'/.test(read('js/ui/storage.js')) && !/view3dQ\s*:/.test(read('js/ui/storage.js')), 'settings defaults view3d + view3dCam, no view3dQ');
}

// ====================================================================== part B
async function partB() {
  console.log('-- part B (headless Chrome)');
  const { chromium } = require('playwright');
  const { serve } = require('./serve');
  const srv = await serve({ port: 0 });
  const BASE = srv.url + '?world=true';
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const DESK = { viewport: { width: 1280, height: 800 } };
  const PHONE = { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true };

  async function openPage(ctx, url, errs, reqs) {
    const page = await ctx.newPage();
    page.on('pageerror', e => errs.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errs.push('console.error: ' + m.text()); });
    page.on('requestfailed', r => errs.push('requestfailed: ' + r.url()));
    page.on('request', r => reqs.push(r.url()));
    await page.goto(url);
    await page.waitForFunction(() => window.KOS && KOS.App && KOS.Perf && KOS.View3D, null, { timeout: 20000 });
    return page;
  }
  const sail = async page => {
    await page.evaluate(() => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true }); KOS.App.play('sail.free.opti', { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); });
    await page.waitForTimeout(500);
  };
  // frames drawn by the 3D view and judged non-blank by the variance of a pixel grid taken right after frame()
  const nonBlank = (page, n) => page.evaluate(async n => {
    let good = 0;
    const c = document.getElementById('view3d-canvas'), probe = document.createElement('canvas'); probe.width = 32; probe.height = 32;
    const x = probe.getContext('2d', { willReadFrequently: true });
    for (let i = 0; i < n; i++) {
      await new Promise(r => requestAnimationFrame(r));
      if (!KOS.View3D.frame(0.5)) continue;
      x.drawImage(c, 0, 0, 32, 32);
      const d = x.getImageData(0, 0, 32, 32).data; let s = 0, s2 = 0, k = 0;
      for (let p = 0; p < d.length; p += 4) { const l = d[p] * 0.3 + d[p + 1] * 0.59 + d[p + 2] * 0.11; s += l; s2 += l * l; k++; }
      const v = s2 / k - (s / k) * (s / k);
      if (v > 4 && s / k > 8) good++;
    }
    return good;
  }, n);
  const simState = page => page.evaluate(() => { const i = KOS.App.run.inst; return { t: i.state.time, x: i.boat.x, y: i.boat.y }; });
  const tap = async page => { await page.click('.kc [data-btn="view3d"]'); };
  const waitActive = (page, on, ms) => page.waitForFunction(on => KOS.View3D.active === on, on, { timeout: ms || 30000 });

  try {
    // ---- 1. lazy, first tap, frames, back to 2D, sim advances
    {
      const errs = [], reqs = [];
      const ctx = await browser.newContext(Object.assign({}, DESK));
      await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const page = await openPage(ctx, BASE + '#perf=3', errs, reqs);
      await page.waitForFunction(() => navigator.serviceWorker && navigator.serviceWorker.controller || true);
      ok(await page.evaluate(() => KOS.World.variant === 'true' && KOS.View3D.available()), 'available() is true on http, ?world=true, #perf=3');
      await sail(page);
      const hasBtn = await page.$('.kc [data-btn="view3d"]');
      ok(!!hasBtn, 'the round 3D button exists on desktop free sail with an Optimist');
      ok(!reqs.some(u => u.includes('/view3d/')), 'no /view3d/ request before the first tap');
      const keys0 = await page.evaluate(() => caches.keys());
      ok(!keys0.some(k => k.startsWith('kos-view3d-')), 'a never-opened profile has no kos-view3d-* cache (' + keys0.join(',') + ')');
      const s0 = await simState(page);
      await tap(page);
      await waitActive(page, true);
      ok(reqs.some(u => u.includes('/view3d/index.js')), 'the first tap loads view3d/index.js');
      ok(await page.evaluate(() => !!document.getElementById('view3d-canvas') && document.getElementById('screen-play').classList.contains('v3d')), '#view3d-canvas inserted, #screen-play.v3d set');
      const vis = await page.evaluate(() => [getComputedStyle(document.getElementById('view3d-canvas')).visibility, getComputedStyle(document.getElementById('game-canvas')).visibility]);
      ok(vis[0] === 'visible' && vis[1] === 'hidden', '3D canvas visible, 2D canvas hidden while 3D is up (' + vis + ')');
      const good = await nonBlank(page, 45);
      ok(good >= 30, '>= 30 non-blank 3D frames (' + good + ' of 45)');
      const s1 = await simState(page);
      ok(s1.t > s0.t + 0.3, 'the sim keeps advancing while 3D draws (t ' + s0.t.toFixed(2) + ' -> ' + s1.t.toFixed(2) + ')');
      ok(await page.evaluate(() => KOS.Storage.settings().view3d === true), 'the choice is remembered (settings.view3d)');
      // back to 2D by key V
      await page.evaluate(() => { const i = KOS.App.run.inst, sc = i.scene, o = sc.render.bind(sc); window.__r2d = 0; sc.render = a => { window.__r2d++; return o(a); }; });
      const tilt0 = await page.evaluate(() => ({ p: document.querySelector('.tilt-btn').getAttribute('aria-pressed') }));
      await page.keyboard.press('v');
      await waitActive(page, false, 5000);
      await page.waitForTimeout(500);
      const tilt1 = await page.evaluate(() => ({ p: document.querySelector('.tilt-btn').getAttribute('aria-pressed') }));
      ok(tilt0.p === tilt1.p, 'V toggles 3D only: the 2D tilt button is left alone (' + tilt0.p + ' -> ' + tilt1.p + ')');
      const back = await page.evaluate(() => ({ r: window.__r2d, canvas: !!document.getElementById('view3d-canvas'), vis: getComputedStyle(document.getElementById('game-canvas')).visibility, cls: document.getElementById('screen-play').classList.contains('v3d') }));
      ok(back.r >= 10 && !back.canvas && back.vis === 'visible' && !back.cls, 'back to 2D: the 2D scene draws again, 3D canvas gone (' + JSON.stringify(back) + ')');
      const s2 = await simState(page);
      ok(s2.t > s1.t + 0.2, 'the sim keeps advancing across the toggle back (t -> ' + s2.t.toFixed(2) + ')');
      // and 3D again (bundle already loaded: no second import)
      await tap(page); await waitActive(page, true, 10000);
      ok((await nonBlank(page, 40)) >= 30, '3D draws again after a 2D round trip');
      // a thrown exception while drawing never reaches the crash screen: falls back to 2D, available() false
      await page.keyboard.press('v'); await waitActive(page, false, 5000);
      const toggled = await page.evaluate(() => ({ failed: KOS.App.run.failed, avail: KOS.View3D.available() }));
      ok(!toggled.failed && toggled.avail, 'plain toggle off leaves available() true and no crash');
      await tap(page); await waitActive(page, true, 10000);
      await page.evaluate(() => { KOS.App.run.inst.view3dFeed = () => { throw new Error('boom'); }; });
      await page.waitForFunction(() => !KOS.View3D.active, null, { timeout: 5000 });
      const fb = await page.evaluate(() => ({ failed: !!KOS.App.run.failed, avail: KOS.View3D.available(), running: KOS.App.run.running, crashDlg: !!document.querySelector('.dialog'), btn: !!document.querySelector('.kc [data-btn="view3d"]') }));
      ok(!fb.failed && !fb.avail && fb.running && !fb.crashDlg, 'an exception in the frame path closes 3D, falls back to 2D, available() false, no crash screen (' + JSON.stringify(fb) + ')');
      ok(errs.filter(e => !/boom/.test(e)).length === 0, 'no console.error / pageerror / failed request in the session' + (errs.length ? ' (' + errs.slice(0, 4).join(' | ') + ')' : ''));
      // hidden on hub and results (CSS rules mirror #game-canvas)
      const css = await page.evaluate(() => {
        const c = document.createElement('canvas'); c.id = 'view3d-canvas'; document.body.appendChild(c);
        const out = {}, b = document.body;
        b.className = ''; b.setAttribute('data-screen', 'hub'); out.hub = getComputedStyle(c).visibility;
        b.setAttribute('data-screen', 'results'); out.results = getComputedStyle(c).visibility;
        b.className = 'mode-sea results-over-sea'; out.over = getComputedStyle(c).visibility + '/' + getComputedStyle(c).filter.slice(0, 4);
        b.className = 'mode-sea'; b.setAttribute('data-screen', 'play'); out.play = getComputedStyle(c).visibility; out.z = getComputedStyle(c).zIndex; out.ta = getComputedStyle(c).touchAction;
        c.remove(); return out;
      });
      ok(css.hub === 'hidden' && css.results === 'hidden' && css.over === 'visible/blur' && css.play === 'visible' && css.z === '1' && css.ta === 'none', '#view3d-canvas: hidden on hub and results, blurred over results, visible while playing (' + JSON.stringify(css) + ')');
      await ctx.close();
    }

    // ---- 2. the portrait phone menu item
    {
      const errs = [], reqs = [];
      const ctx = await browser.newContext(PHONE);
      const page = await openPage(ctx, BASE + '#perf=3', errs, reqs);
      await sail(page);
      ok(await page.evaluate(() => document.body.classList.contains('phone-ui') && !!document.querySelector('.kc [data-btn="view3d"]') && getComputedStyle(document.querySelector('.kc [data-btn="view3d"]')).display === 'none'), 'portrait phone: the round 3D button is hidden by css');
      await page.click('.dots-btn');
      const label = await page.evaluate(() => { const r = document.querySelector('.pm-row[data-pm="item0"]'); return r ? r.textContent : null; });
      ok(label && /3D/.test(label), 'portrait phone: the menu has a 3D item (' + label + ')');
      await page.click('.pm-row[data-pm="item0"]');
      await waitActive(page, true);
      ok(true, 'the menu item toggles 3D on');
      await ctx.close();
    }

    // ---- 3. file:// has no button
    {
      const ctx = await browser.newContext(DESK), page = await ctx.newPage();
      await page.goto(require('url').pathToFileURL(path.join(ROOT, 'index.html')).href + '?world=true#perf=3');
      await page.waitForFunction(() => window.KOS && KOS.App && KOS.View3D);
      await sail(page);
      ok(await page.evaluate(() => KOS.View3D.available() === false && !document.querySelector('.kc [data-btn="view3d"]')), 'file://: available() false, no 3D button');
      await ctx.close();
    }

    // ---- 4. offline after the first open (service worker + warm-up manifest)
    {
      const errs = [], reqs = [];
      const ctx = await browser.newContext(DESK);
      await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      let page = await openPage(ctx, BASE + '#perf=1', errs, reqs);
      await page.evaluate(() => navigator.serviceWorker.ready);
      await page.reload(); // the page that opens 3D must be controlled by the worker
      await page.waitForFunction(() => window.KOS && KOS.View3D && navigator.serviceWorker.controller, null, { timeout: 20000 });
      await sail(page);
      await tap(page); await waitActive(page, true);
      await page.waitForFunction(() => KOS.View3D.warm.state === 'done' || KOS.View3D.warm.state === 'error', null, { timeout: 30000 });
      const warm = await page.evaluate(() => KOS.View3D.warm);
      ok(warm.state === 'done' && warm.n >= 8, 'warm-up fetched every file in view3d/manifest.json (' + JSON.stringify(warm) + ')');
      const cs = await page.evaluate(async () => { const out = {}; for (const k of await caches.keys()) out[k] = (await (await caches.open(k)).keys()).map(r => new URL(r.url).pathname); return out; });
      const v3k = Object.keys(cs).find(k => k.startsWith('kos-view3d-'));
      ok(v3k && cs[v3k].length >= 8, 'kos-view3d-* cache holds the bundle (' + (v3k ? cs[v3k].length : 0) + ' files)');
      ok(!Object.keys(cs).some(k => k.startsWith('kos-sejl-') && cs[k].some(p => p.includes('/view3d/'))), 'no view3d/ file leaked into the versioned game cache');
      await ctx.setOffline(true);
      const p2 = await ctx.newPage();
      p2.on('pageerror', e => errs.push('pageerror: ' + e.message));
      await p2.goto(BASE + '&off=1#perf=3');
      await p2.waitForFunction(() => window.KOS && KOS.App && KOS.View3D, null, { timeout: 20000 });
      await sail(p2);
      await waitActive(p2, true); // the remembered choice (settings.view3d) brings 3D up by itself when the mode starts
      ok((await nonBlank(p2, 40)) >= 30, 'offline, reloaded at #perf=3: 3D (remembered choice) still draws at preset ' + (await p2.evaluate(() => KOS.View3D.quality())));
      ok(errs.filter(e => /pageerror/.test(e)).length === 0, 'no page errors offline');
      await ctx.close();
    }
  } finally {
    await browser.close();
    await srv.close();
  }
}

(async () => {
  await partA();
  await partB();
  if (fails) { console.error(fails + ' check(s) failed'); process.exit(1); }
  console.log('view3d test passed');
})().catch(e => { console.error(e); process.exit(1); });
