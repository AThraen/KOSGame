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
  await sceneryDataTests();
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
  console.log('     view3d/ raw size: ' + (size / 1048576).toFixed(3) + ' MB (' + size + ' bytes, budget 2.2 MB: the S4 bundle 1.6 MB + scenery code and data of S6-S7)');
  ok(size <= 2.2 * 1048576, 'view3d size <= 2.2 MB');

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

// S6 data layer: roles, world box, baked layer, scenery geometry built in node (no browser): see sceneryDataTests()
async function sceneryDataTests() {
  console.log('-- part A, scenery data layer (S6)');
  const os = require('os');
  const savedVariant = process.env.KOS_WORLD;
  const K = require('./harness').load();
  K.World.use('true');
  const G = K.World.global, box = JSON.parse(read('tools/world-geo.json')).box;
  const inBox = (x, y) => x >= box.x0 && x <= box.x1 && y >= box.y0 && y <= box.y1;
  const centroid = p => { let x = 0, y = 0; for (const q of p) { x += q[0]; y += q[1]; } return [x / p.length, y / p.length]; };

  // roles.json: exactly 24 entries, one per breakwater polygon, centroid within 1 m, roles consistent with the world data
  const roles = JSON.parse(read('view3d/data/roles.json'));
  ok(G.breakwaters.length === 24 && Object.keys(roles).length === 24, 'roles.json has exactly 24 entries for the 24 breakwater polygons (' + Object.keys(roles).length + ')');
  ok(G.breakwaters.every((p, i) => { const r = roles[i], c = centroid(p); return r && Math.hypot(c[0] - r.cx, c[1] - r.cy) <= 1; }), 'roles.json: every breakwater centroid is within 1 m of its cx,cy (a map edit that reorders polygons fails here)');
  const counts = {}; Object.values(roles).forEach(r => { counts[r.role] = (counts[r.role] || 0) + 1; });
  ok(Object.values(roles).every(r => ['island', 'harbour', 'mole', 'bathing'].includes(r.role)) && counts.island === 1 && counts.bathing === 1, 'roles.json: roles are island|harbour|mole|bathing, exactly one island and one bathing mole (' + JSON.stringify(counts) + ')');
  ok(G.breakwaters.every((p, i) => (p.id === 'island') === (roles[i].role === 'island') && (p.id === 'mole') === (roles[i].role === 'bathing')), 'roles.json agrees with the world data tags (id island -> island, id mole -> bathing)');

  // everything the scenery places is inside the world box
  ok(G.landmarks.length > 0 && G.landmarks.every(l => inBox(l.x, l.y)), 'every landmark is inside the world box (' + G.landmarks.length + ')');
  ok(G.jetties.length > 0 && G.jetties.every(j => { const h = j.hdg * Math.PI / 180; return inBox(j.x, j.y) && inBox(j.x + Math.sin(h) * j.len, j.y - Math.cos(h) * j.len); }), 'every jetty (root and tip) is inside the world box (' + G.jetties.map(j => j.id).join(',') + ')');
  ok(G.piers.length === 100 && G.piers.every(p => p.every(q => inBox(q[0], q[1]))), 'every pier polygon vertex is inside the world box (' + G.piers.length + ' piers)');
  ok(G.breakwaters.every(p => p.every(q => inBox(q[0], q[1]))) && inBox(G.slip.x, G.slip.y), 'every breakwater vertex and the slip are inside the world box');

  // the baked OSM layer: licence, attribution, coverage, size, content inside the box
  const bakedText = read('view3d/data/scenery-true.json'), baked = JSON.parse(bakedText);
  ok(/ODbL/.test(baked._header) && /ODbL/.test(baked.meta.license) && /OpenStreetMap/.test(baked.meta.license), 'scenery-true.json carries the ODbL header and meta.license');
  ok(Array.isArray(baked.meta.attribution) && baked.meta.attribution.length > 0 && baked.meta.attribution.every(a => /OpenStreetMap/.test(a)), 'scenery-true.json meta.attribution names OpenStreetMap contributors');
  ok(baked.meta.coverage && baked.meta.coverage.osm && baked.meta.coverage.osm.s === 55.7 && baked.meta.coverage.game.x1 === box.x1, 'scenery-true.json meta.coverage (OSM bbox and game box)');
  ok(Buffer.byteLength(bakedText) <= 350 * 1024, 'scenery-true.json <= 350 KB (' + (Buffer.byteLength(bakedText) / 1024).toFixed(1) + ' KB)');
  const SC = await loadEsm('view3d/scenery.js');
  const rings = SC.decodeGreen(baked.green);
  ok(rings.length === baked.green.length && rings.length > 50 && rings.every(r => r.ring.length >= 3 && r.ring.every(p => inBox(p[0], p[1]))), 'baked green: ' + rings.length + ' rings, every vertex inside the world box');
  ok(baked.shore.cell === 50 && baked.shore.quay.length > 50, 'baked shore: 50 m material cells (' + baked.shore.quay.length + ' quay cells)');

  // the scenery builds from KOS.World in node: land triangulation covers the land polygons exactly, pontoons merge by spatial chunk
  const venue = K.World.venues[K.World.ids[0]];
  const land = venue.land.map(p => SC.cleanRing(p));
  ok(land.every(r => { const a = Math.abs(SC.area(r)); return Math.abs(SC.triArea(r, SC.triangulate(r)) - a) <= a * 1e-6; }), 'land (mainland + ' + (land.length - 1) + ' islets): the earcut triangulation covers exactly the polygon area');
  const mk = preset => SC.createScenery({ World: K.World, venue, roles, baked, preset });
  const sc = mk({ id: 'high', buildingsKm: 4 }), st = sc.stats();
  const decks = new Set(G.jetties.filter(j => !j.box).map(j => j.id));
  const chunks = SC.groupPiers(G.piers, decks, 50);
  ok(st.pierChunks === chunks.length && chunks.reduce((n, c) => n + c.polys.length, 0) === 100 - [...decks].filter(id => G.piers.some(p => p.id === id)).length, 'piers: every pier polygon is in exactly one chunk (' + chunks.length + ' chunks)');
  ok(chunks.length < G.piers.length && chunks.some(c => c.polys.length > 1) && chunks.every(c => c.polys.every(p => { const q = centroid(p); return Math.floor(q[0] / 50) + ',' + Math.floor(q[1] / 50) === c.key; })), 'piers are merged by the 50 m grid cell of the centroid, not one mesh per id');
  ok(st.jetties.join() === 'A,C' && ['jetty-A-deck', 'jetty-C-deck', 'boardwalk-deck', 'boardwalk-rail', 'slip', 'land', 'quay-wall', 'green', 'breakwaters-rock'].every(n => sc.group.children.some(c => c.name === n)), 'scenery has land, quay wall, green, rock breakwaters, boardwalk deck and rail, jetties A and C, slip (' + st.meshes + ' meshes, ' + st.triangles + ' triangles)');
  const cl = SC.stripCentreline(G.breakwaters.find((p, i) => roles[i].role === 'bathing'));
  ok(cl && cl.length === 10, 'the bathing mole polygon yields a 10-point centre line for the boardwalk');
  // preset caps: boulders high/med/low, pier chunks culled beyond the preset range
  const inst = p => { const s2 = mk(p), b = s2.group.children.find(c => c.name === 'boulders'), n = b.count; s2.dispose(); return n; };
  const nh = inst({ id: 'high', buildingsKm: 4 }), nm = inst({ id: 'med', buildingsKm: 2.5 }), nl = inst({ id: 'low', buildingsKm: 1 });
  ok(nh > 500 && nm === Math.ceil(nh / 2) && nl === 0, 'preset caps: boulders high ' + nh + ' / med ' + nm + ' / low ' + nl);
  const sl = mk({ id: 'low', buildingsKm: 1 });
  const T3 = await loadEsm('view3d/vendor/three.module.min.js');
  sl.update(new T3.Vector3(100, 0, 250));
  const near = sl.group.children.filter(c => c.name.startsWith('pontoons') && c.visible).length;
  sl.update(new T3.Vector3(-1600, 0, -2300));
  const far = sl.group.children.filter(c => c.name.startsWith('pontoons') && c.visible).length;
  ok(near > 10 && far === 0, 'low preset: pier chunks within 1 km are drawn (' + near + '), none from 4 km away (' + far + ')');
  sl.dispose(); sc.dispose();
  K.World.use('legacy');
  if (savedVariant !== undefined) process.env.KOS_WORLD = savedVariant;
}

// Load an ESM file of view3d/ in node: the directory has no package.json type, so a scratch copy with {"type":"module"} is imported.
let esmDir = null;
async function loadEsm(rel) {
  if (!esmDir) {
    esmDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'v3d-esm-'));
    fs.mkdirSync(path.join(esmDir, 'vendor'));
    fs.writeFileSync(path.join(esmDir, 'package.json'), '{"type":"module"}');
    for (const f of ['three.module.min.js', 'three.core.min.js']) fs.copyFileSync(path.join(ROOT, 'view3d/vendor', f), path.join(esmDir, 'vendor', f));
    fs.copyFileSync(path.join(ROOT, 'view3d/scenery.js'), path.join(esmDir, 'scenery.js'));
  }
  const f = rel.replace(/^view3d\//, '');
  return import(require('url').pathToFileURL(path.join(esmDir, f)).href);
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

    // ---- 3b. scenery A (S6): fixed poses at the club, the mole and the marina show land, quay, jetties, boardwalk and pontoons
    {
      const errs = [], reqs = [];
      const ctx = await browser.newContext(DESK);
      await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const page = await openPage(ctx, BASE + '#perf=3', errs, reqs);
      await sail(page);
      await tap(page); await waitActive(page, true);
      await page.waitForFunction(() => window.__v3dView, null, { timeout: 10000 });
      ok(await page.evaluate(() => window.__v3dView.debug.sceneryReady), 'the scenery data (roles.json, scenery-true.json) loaded and the scenery was added');
      ok(reqs.filter(u => u.includes('/view3d/data/')).length === 2 && reqs.every(u => u.startsWith(srv.url) || u.startsWith('data:') || u.startsWith('blob:')), 'only the two same-origin data files were fetched, no third-party request');
      const POSES = {
        club: { x: -48, y: -26, eye: 2.4, tx: 12, ty: 28, th: 1.5, fov: 70, parts: { jetty: ['jetty-'], land: ['land', 'quay-wall'] }, min: { jetty: 200, land: 3000 } },
        mole: { x: -170, y: -112, eye: 2.2, tx: -222, ty: -168, th: 1.5, fov: 65, parts: { boardwalk: ['boardwalk'], land: ['land', 'quay-wall'] }, min: { boardwalk: 400, land: 3000 } },
        marina: { x: 340, y: 150, eye: 14, tx: 190, ty: 285, th: 0, fov: 62, parts: { pontoons: ['pontoons'], land: ['land', 'quay-wall'], rock: ['breakwaters', 'boulders'] }, min: { pontoons: 150, land: 3000, rock: 300 } },
      };
      const shots = process.env.KOS_V3D_SHOTS ? path.join(ROOT, 'docs', 'superpowers', 'specs', 'view3d-shots') : null;
      if (shots) fs.mkdirSync(shots, { recursive: true });
      for (const [name, P] of Object.entries(POSES)) {
        const r = await page.evaluate(async P => {
          const v = window.__v3dView, d = v.debug;
          d.setPose({ x: P.x, y: P.y, eye: P.eye, tx: P.tx, ty: P.ty, th: P.th, fov: P.fov });
          for (let i = 0; i < 3; i++) { await new Promise(q => requestAnimationFrame(q)); KOS.View3D.frame(0.5); }
          const c = document.getElementById('view3d-canvas'), W = c.width, H = c.height;
          const probe = document.createElement('canvas'); probe.width = 64; probe.height = 48; const x = probe.getContext('2d', { willReadFrequently: true });
          // 1. non-uniform regions: a 4 x 4 grid of the frame, count the cells whose luminance varies
          x.drawImage(c, 0, 0, 64, 48); const dd = x.getImageData(0, 0, 64, 48).data; let busy = 0;
          for (let gy = 0; gy < 4; gy++) for (let gx = 0; gx < 4; gx++) {
            let s = 0, s2 = 0, n = 0;
            for (let yy = gy * 12; yy < gy * 12 + 12; yy++) for (let xx = gx * 16; xx < gx * 16 + 16; xx++) { const i = (yy * 64 + xx) * 4, l = dd[i] * 0.3 + dd[i + 1] * 0.59 + dd[i + 2] * 0.11; s += l; s2 += l * l; n++; }
            if (Math.sqrt(Math.max(0, s2 / n - (s / n) * (s / n))) > 3) busy++;
          }
          // 2. how many pixels does each scenery part own? paint just that part magenta (unlit, no fog, no tone mapping), render and count
          const THREE = await import('/view3d/vendor/three.module.min.js'), g = d.scenery.group;
          const out = { busy, parts: {}, W, H }, PW = 640, PH = 400;
          const big = document.createElement('canvas'); big.width = PW; big.height = PH; const bx = big.getContext('2d', { willReadFrequently: true });
          for (const [part, prefixes] of Object.entries(P.parts)) {
            const saved = [], paint = new THREE.MeshBasicMaterial({ color: 0xff00ff, toneMapped: false, fog: false });
            g.traverse(o => { if (o.isMesh && prefixes.some(p => o.name.startsWith(p))) { saved.push([o, o.material]); o.material = paint; } });
            d.renderer.render(d.scene, d.camera);
            bx.drawImage(c, 0, 0, PW, PH);
            const px = bx.getImageData(0, 0, PW, PH).data; let n = 0;
            for (let i = 0; i < px.length; i += 4) if (px[i] > 200 && px[i + 2] > 200 && px[i + 1] < 70) n++;
            for (const [o, m] of saved) o.material = m;
            paint.dispose();
            out.parts[part] = { px: Math.round(n * W * H / (PW * PH)), meshes: saved.length };
          }
          KOS.View3D.frame(0.5);
          return out;
        }, P);
        ok(r.busy >= 8, name + ': the frame is not uniform (' + r.busy + ' of 16 grid cells vary)');
        for (const [part, min] of Object.entries(P.min)) ok(r.parts[part].meshes > 0 && r.parts[part].px >= min, name + ': ' + part + ' is visible in the fixed pose (' + r.parts[part].px + ' px >= ' + min + ')');
        if (shots) await page.screenshot({ path: path.join(shots, 's6-' + name + '.jpg'), type: 'jpeg', quality: 78 });
      }
      const credit = await page.evaluate(() => { const e = document.querySelector('.v3d-credit'); if (!e) return null; const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return { text: e.textContent, ok: r.width > 20 && r.height > 6 && r.right <= innerWidth && r.bottom <= innerHeight && cs.visibility === 'visible' && cs.display !== 'none' && cs.pointerEvents === 'none', want: KOS.t('view3d.credit.osm') }; });
      ok(credit && credit.ok && credit.text === credit.want && /OpenStreetMap/.test(credit.text), 'the OSM credit line is on screen, readable, pointer-events none (' + (credit && credit.text) + ')');
      ok(errs.length === 0, 'scenery session: no console.error / pageerror / failed request' + (errs.length ? ' (' + errs.slice(0, 4).join(' | ') + ')' : ''));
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
  if (esmDir) fs.rmSync(esmDir, { recursive: true, force: true });
  await partB();
  if (fails) { console.error(fails + ' check(s) failed'); process.exit(1); }
  console.log('view3d test passed');
})().catch(e => { console.error(e); process.exit(1); });
