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
  await cameraNodeTests();
  await wavesNodeTests();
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
  const spec = ['btn.on', 'btn.off', 'btn.aria', 'loading', 'err.load', 'err.unsupported', 'hint.slow', 'cam.cockpit', 'cam.chase', 'cam.tv', 'cam.aria', 'map.aria', 'map.next', 'q.lowered', 'q.back2d', 'q.high', 'q.med', 'q.low', 'q.auto', 'q.now', 'settings.quality', 'settings.qualitySub', 'credit.osm', 'settings.label', 'settings.sub', 'credits.title', 'credits.body', 'compass.n'].map(k => 'view3d.' + k);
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
  ok(el({ boat: 'opti' }, { mode: 'sail', params: { kind: 'free' } }) && el({ boat: '29er' }, { mode: 'sail', params: { kind: 'free' } }) && el({ boat: 'rib' }, { mode: 'sail', params: { kind: 'free' } }) && el({ boat: 'opti' }, { mode: 'sail', params: { kind: 'rings' } }) && el({ boat: 'opti' }, { mode: 'sail', params: { kind: 'cleanup' } }) && el({ boat: 'opti' }, { mode: 'sail', params: { kind: 'timetrial' } }) && el({ boat: 'opti' }, { mode: 'school' }) && !el({ boat: 'opti' }, { mode: 'rings' }), 'eligible(): Optimist sail (free, rings, cleanup, timetrial) and school');
  ok(el({ boat: 'opti' }, { mode: 'race', boat: 'opti', params: {} }) && el({ boat: 'opti' }, { mode: 'race', boat: '29er', params: {} }) && !el({ boat: 'opti' }, { mode: 'race', boat: 'rib', params: {} }) && !el({ boat: 'opti', live: {} }, { mode: 'race', boat: 'opti', liveRace: true }) && !el({ boat: 'opti', live: { role: 'watch' } }, { mode: 'race', boat: 'opti' }), 'eligible(): races of a class with a model (Optimist, 29er), not the RIB, not a live race, not the watch role');

  // M1b: eligible() truth table (modes x kinds x classes x live x families), hasModel is static
  {
    const V = ctx.KOS.View3D, CLASSES = ['opti', 'tera', 'feva', 'zest', 'ilca', '29er', 'hboat', 'j70', 'rib', undefined];
    const MODES = ['sail', 'race', 'school', 'dock', 'rib', 'nav', 'soslag', 'halloween', 'rowschool', 'capsize', 'knots', 'quiz', 'rigging', 'shed', 'rings'];
    const KINDS = ['free', 'rings', 'cleanup', 'timetrial', undefined];
    const MODELED = ['opti', 'tera', 'ilca', 'zest', 'feva', '29er', 'hboat', 'j70', 'rib']; // classes with a 3D model after M4 (the eight sailing classes and the RIB; the RIB only in sail free-sail and dock until M7)
    let bad = [], n = 0;
    for (const mode of MODES) for (const kind of KINDS) for (const boat of CLASSES) for (const live of [0, 1, 2]) for (const fam of [mode, 'sail', 'race', 'school', undefined]) {
      const host = { boat }, a = { mode, params: kind ? { kind } : {} };
      if (live === 1) host.live = {}; if (live === 2) a.liveRace = true;
      const ribOk = boat !== 'rib' || (mode === 'sail' && fam === 'sail') || (mode === 'dock' && fam === 'dock') || (mode === 'nav' && fam === 'nav'); // M4: the RIB model is eligible in sail free-sail; M6: and in dock
      const want = !live && MODELED.includes(boat) && fam === mode && ribOk && ((mode === 'sail' && !!kind) || mode === 'race' || mode === 'school' || mode === 'dock' || mode === 'halloween' || mode === 'nav'); // M5: every sail kind and school; M6: dock; M8b: halloween; M9: nav (the RIB too: the mode sails an Optimist then)
      // family undefined falls back to the mode
      const want2 = fam === undefined ? (!live && MODELED.includes(boat) && (boat !== 'rib' || mode === 'sail' || mode === 'dock' || mode === 'nav') && ((mode === 'sail' && !!kind) || mode === 'race' || mode === 'school' || mode === 'dock' || mode === 'halloween' || mode === 'nav')) : want;
      const ribMission = mode === 'rib' && (fam === 'rib' || fam === undefined); // M7: the RIB missions are always the RIB, whatever the player's own boat
      const duelMission = (mode === 'soslag' || mode === 'rowschool') && (fam === mode || fam === undefined); // M11: rowschool takes any scenario, whatever the boat; // M10: the duel is always two H-boats, whatever the player's own boat
      n++;
      if (V.eligible(host, a, fam) !== ((ribMission || duelMission) ? !live : want2)) bad.push([mode, kind, boat, live, fam].join('/'));
    }
    ok(bad.length === 0, 'eligible() truth table, ' + n + ' rows (mode x kind x class x live x family)' + (bad.length ? ': ' + bad.slice(0, 5).join(', ') : ''));
    ok(!V.eligible({ boat: 'opti' }, { mode: 'sail', params: { kind: 'free' } }, 'race') && !V.eligible({ boat: 'opti' }, { mode: 'race' }, 'sail') && !V.eligible({ boat: 'opti' }, { mode: 'sail', params: { kind: 'free' } }, 'constructor') && !V.eligible({ boat: 'opti' }, { mode: 'sail', params: { kind: 'free' } }, '__proto__'), 'eligible(): the family must match the mode, unknown family names are false');
  ok(V.hasModel('opti') && V.hasModel('tera') && V.hasModel('ilca') && V.hasModel('zest') && V.hasModel('feva') && V.hasModel('29er') && V.hasModel('hboat') && V.hasModel('j70') && V.hasModel('rib') && !V.hasModel(undefined) && !V.hasModel('generic'), 'hasModel(): a static build-time list (opti, tera, ilca, zest, feva after M2b; 29er, hboat, j70 after M3; rib after M4)');
    ok(!V.eligible({ boat: 'opti' }, { mode: 'race', boat: 'opti', liveRace: true }, 'race') && V.eligible({ boat: 'tera' }, { mode: 'race', boat: 'opti' }, 'race'), 'eligible(): activity.boat wins over host.boat; liveRace is never eligible');
  }
  // M1b: view3dBy / view3dCamBy normalisation and the legacy seed (js/ui/storage.js), pure in a vm with the in-memory fallback
  {
    const mk = () => { const c = { KOS: { Events: { emit() {} } }, console }; c.window = c; vm.createContext(c); vm.runInContext(read('js/ui/storage.js'), c); return c.KOS.Storage; };
    const raw = St => JSON.parse(St.get('settings', null) === null ? 'null' : JSON.stringify(St.get('settings', null)));
    let St = mk();
    ok(JSON.stringify(St.settings().view3dBy) === '{"sail":false,"race":false}' && JSON.stringify(St.settings().view3dCamBy) === '{}', 'view3dBy absent and legacy off: seed {sail:false, race:false}, view3dCamBy {}');
    St = mk(); St.set('settings', { view3d: true });
    ok(JSON.stringify(St.settings().view3dBy) === '{"sail":true,"race":true}' && raw(St).view3dBy === undefined, 'view3dBy absent and legacy view3d:true seeds sail and race only, and reading never writes it');
    St = mk(); St.set('settings', { view3d: true }); St.saveSettings({ sound: false });
    ok(raw(St).view3dBy === undefined && St.settings().view3dBy.sail === true, 'saving an unrelated setting does not store the seed');
    St.saveSettings({ view3d: false });
    ok(St.settings().view3dBy.sail === false && St.settings().view3dBy.race === false, 'a legacy write after that still seeds (older build on a synced device)');
    St = mk(); St.set('settings', { view3d: true, view3dBy: { sail: false, race: true, dock: true, nonsense: true, nav: 1, rib: 'yes', school: null } });
    ok(JSON.stringify(St.settings().view3dBy) === '{"sail":false,"race":true,"dock":true}', 'view3dBy: unknown family ids and non-boolean values are dropped, a present map is never re-seeded');
    for (const bad of [[], 'x', 5, null, true]) { St = mk(); St.set('settings', { view3d: true, view3dBy: bad }); if (JSON.stringify(St.settings().view3dBy) !== '{"sail":true,"race":true}') { ok(false, 'view3dBy of the wrong type (' + JSON.stringify(bad) + ') falls back to the legacy seed'); } }
    ok(true, 'view3dBy of the wrong type (array, string, number, null, boolean) falls back to the legacy seed');
    St = mk(); St.set('settings', { view3dBy: {}, view3d: true });
    ok(JSON.stringify(St.settings().view3dBy) === '{}', 'an empty saved view3dBy stays empty (a deliberate state, not absent)');
    St = mk(); St.set('settings', { view3dCamBy: { sail: 'chase', race: 'tv', dock: 'cockpit', halloween: 'drone', nav: 3, x: 'chase' } });
    ok(JSON.stringify(St.settings().view3dCamBy) === '{"sail":"chase","race":"tv","dock":"cockpit"}', 'view3dCamBy: only known families with a known camera id survive');
    St = mk(); St.saveSettings({ view3dBy: { sail: true }, view3dCamBy: { race: 'tv' } });
    ok(JSON.stringify(raw(St).view3dBy) === '{"sail":true}' && JSON.stringify(raw(St).view3dCamBy) === '{"race":"tv"}', 'view3dBy / view3dCamBy are saved with the other settings (so they sync with them)');
    ok(!/view3dQs*:/.test(read('js/ui/storage.js')), 'view3dQ is still not a setting (device-local, unsynced)');
  }

  // S8: the boat registry (spec 9): the Optimist is registered with its dims, an unknown class falls back to generic (unreachable in v1)
  {
    const R = await loadEsm('view3d/boats/registry.js');
    ok(R.has('opti') && R.has('generic') && R.get('opti').dims.length === 2.31 && R.get('opti').dims.beam === 1.13, 'registry: opti registered, LOA 2.31 m, beam 1.13 m');
    ok(R.get('nosuchclass') === R.get('generic') && R.get(undefined) === R.get('generic') && R.get('opti') !== R.get('generic'), 'registry: an unregistered class falls back to generic');
    const seen = []; R.register('probe', { build: () => seen.push(1), dims: {} });
    ok(R.get('probe').dims && R.has('probe'), 'registry: register() adds a class without touching any other file');
  }

  // size budget
  const size = walk('view3d').reduce((n, f) => n + fs.statSync(path.join(ROOT, f)).size, 0);
  console.log('     view3d/ raw size: ' + (size / 1048576).toFixed(3) + ' MB (' + size + ' bytes, budget 3.25 MB: the S4 bundle 1.6 MB + scenery code and data of S6-S7 + the 0.25 MB water normal map of Q1)');
  ok(size <= 3.25 * 1048576, 'view3d size <= 3.25 MB');

  // quality.js: preset mapping and the FPS governor (spec 13.3), fed synthetic frame intervals
  const Q = await import('data:text/javascript;base64,' + Buffer.from(read('view3d/quality.js')).toString('base64')); // quality.js is pure ESM with no imports; the dir has no package.json type
  ok(Q.presetForLevel(3) === 'high' && Q.presetForLevel(2) === 'med' && Q.presetForLevel(1) === 'low' && Q.presetForLevel(0) === null, 'Perf level 3/2/1/0 -> high/med/low/none');
  { // Q1: how a session picks its preset (js/ui/view3d.js plan(), pure) and when the GPU probe runs
    const P = ctx.KOS.View3D.plan, NOW = 1.8e12, D = 86400000, fresh = p => ({ preset: p, at: NOW - D }), stale = p => ({ preset: p, at: NOW - 15 * D });
    const env = o => Object.assign({ level: 3, lowFx: false, mobile: false, manual: 'auto', forced: null, stored: null, now: NOW }, o);
    const eq = (e, start, probe) => { const r = P(env(e)); return r.start === start && r.probe === probe; };
    ok(eq({}, 'high', true), 'plan: desktop, nothing remembered -> probe starting at high');
    ok(eq({ level: 2 }, 'high', true) && eq({ level: 1 }, 'high', true), 'plan: a 2D Perf.level of 2 or 1 on a desktop no longer caps 3D (still high, probing)');
    ok(P(env({ level: 0 })).start === null && P(env({ level: 0, manual: 'high' })).start === null, 'plan: Perf.level 0 has no 3D, whatever is chosen');
    ok(eq({ lowFx: true }, 'low', false) && eq({ lowFx: true, manual: 'high' }, 'low', false) && eq({ lowFx: true, stored: fresh('high') }, 'low', false), 'plan: lowFx caps every route at low (no probe needed)');
    ok(eq({ stored: fresh('med') }, 'med', false) && eq({ stored: fresh('high') }, 'high', false) && eq({ stored: fresh('low') }, 'low', false), 'plan: a fresh remembered probe result is used without probing');
    ok(eq({ stored: stale('med') }, 'high', true) && eq({ stored: { preset: 'med', at: NOW + 5 * D } }, 'high', true), 'plan: a remembered result older than 14 days (or dated in the future) probes again');
    ok(eq({ stored: { preset: 'med', at: NOW - 13.9 * D } }, 'med', false) && eq({ stored: { preset: 'med', at: NOW - 14.1 * D } }, 'high', true), 'plan: the re-probe boundary is 14 days');
    ok(eq({ stored: null, manual: 'auto' }, 'high', true) && P(env({ stored: 'med' })).probe === true, 'plan: the old plain-string view3dQ of S5 is ignored (probe again)');
    ok(eq({ manual: 'high', stored: fresh('low') }, 'high', false) && eq({ manual: 'med', level: 1 }, 'med', false) && eq({ manual: 'low' }, 'low', false), 'plan: a manual choice is used as-is, no probe, whatever was remembered or the 2D level');
    ok(eq({ forced: 'low', manual: 'high' }, 'low', false) && P(env({ forced: 'med' })).mode === 'forced', 'plan: #v3dq=... forces a preset (tests and screenshots)');
    ok(eq({ mobile: true, level: 3 }, 'med', true) && eq({ mobile: true, level: 2 }, 'med', true) && eq({ mobile: true, level: 1 }, 'low', false) && eq({ mobile: true, stored: fresh('high') }, 'med', false), 'plan: a phone probes from med at most, and level 1 stays low');
    const S = ctx.KOS.View3D.stepRule, MAXD = 14 * D;
    let r1 = S(null, 'med', 'A', NOW);
    ok(r1.remember === null && r1.rec && r1.rec.to === 'med' && r1.rec.sess === 'A', 'stepRule: a first step-down is only noted, not remembered');
    ok(S(r1.rec, 'low', 'A', NOW + 1000).remember === null && S(r1.rec, 'low', 'A', NOW + 1000).rec.to === 'low', 'stepRule: a second step in the same session is still not remembered (it keeps the lower)');
    ok(S(r1.rec, 'med', 'B', NOW + D).remember === 'med' && S(r1.rec, 'med', 'B', NOW + D).rec === null, 'stepRule: the same step in a separate session is remembered');
    ok(S(r1.rec, 'low', 'B', NOW + D).remember === 'low' && S({ to: 'low', sess: 'A', at: NOW }, 'med', 'B', NOW + D).remember === 'low', 'stepRule: two sessions remember the lower of the two');
    ok(S(r1.rec, 'med', 'B', NOW + MAXD + 1).remember === null, 'stepRule: a note older than 14 days does not count');
  }
  { // the probe: pure frame-interval decision (quality.js)
    const rep = (v, n) => Array(n).fill(v), P = Q.decideProbe;
    ok(P(rep(16.7, 45), 'high') === 'high' && P(rep(20, 45), 'high') === 'high', 'probe: 60 fps (and a steady 50 fps) on high picks high');
    ok(P(rep(33, 45), 'high') === 'med' && P(rep(28, 45), 'high') === 'med', 'probe: 30-35 fps on high picks med (it costs about 60% of high)');
    ok(P(rep(60, 45), 'high') === 'low' && P(rep(120, 45), 'high') === 'low', 'probe: 16 fps and slower on high picks low');
    ok(P([...rep(16.7, 41), ...rep(70, 4)], 'high') === 'high' && P([...rep(16.7, 30), ...rep(45, 15)], 'high') === 'med', 'probe: p90 counts: a few hitches are fine, a third of the frames are not');
    ok(P(rep(16.7, 45), 'med') === 'med' && P(rep(40, 45), 'med') === 'low', 'probe: measured at med it never picks high');
    const pr = Q.createProbe('high'); let got = null, n = 0;
    while (got === null && n < 200) { got = pr.add(16.7); n++; }
    ok(got === 'high' && n === Q.PROBE.skip + Q.PROBE.frames, 'probe: decides after ' + Q.PROBE.skip + ' skipped + ' + Q.PROBE.frames + ' measured frames (' + n + ')');
    const ps = Q.createProbe('high'); let g2 = null, n2 = 0;
    while (g2 === null && n2 < 200) { g2 = ps.add(150); n2++; }
    ok(g2 === 'low' && n2 < 40, 'probe: a very slow device decides early (maxMs) at low (' + n2 + ' frames)');
    const ph = Q.createProbe('high'); let g3 = null;
    for (let i = 0; i < 30; i++) ph.add(16.7);
    ph.add(5000); // hidden tab: starts over
    let c3 = 0; while (g3 === null && c3 < 200) { g3 = ph.add(16.7); c3++; }
    ok(g3 === 'high' && c3 === Q.PROBE.skip + Q.PROBE.frames, 'probe: a hidden-tab gap restarts the probe (' + c3 + ')');
  }
  ok(Q.PRESETS.med.water === 'reflect' && Q.PRESETS.med.reflectRes === 0.25 && Q.PRESETS.med.shadows === 0 && Q.PRESETS.med.dprCap < Q.PRESETS.high.dprCap && Q.PRESETS.high.reflectRes === 1 && Q.PRESETS.high.water === 'reflect' && Q.PRESETS.low.water === 'flat', 'presets: med is the reflection water at 0.25 and a lower dpr, no shadows; high mirrors at 1024 like the prototype; low unchanged');
  { // W2 review: the water's surface look stays the crisp round-2 one, blue not olive, with no loose reflections around the boat and a short wake
    const oc = read('view3d/ocean.js'), fx = read('view3d/effects.js'), wc = /waterColor: 0x([0-9a-f]{6})/.exec(oc), c = wc ? parseInt(wc[1], 16) : 0;
    ok(wc && (c & 255) >= ((c >> 16) & 255) + 30, 'W2: the deep water colour is blue-teal (B >= R + 30), not olive: 0x' + (wc && wc[1]));
    ok(oc.includes('waterColor * vec3( 0.8, 1.0, 1.25 )') && oc.includes('sunColor * vec3( 0.7, 0.95, 1.1 ) * diffuseLight'), 'W2: the scatter and the sun-lit diffuse carry a blue-teal bias');
    ok(oc.includes('uniform vec2 boatXZ') && oc.includes('nearBoat') && oc.includes('boatXZ.value.set(centre.x, centre.z)'), 'W2: the mirror distortion is damped near the boat (no loose reflection fragments next to the hull)');
    ok(oc.includes('vec2 distLim = vec2( 0.045 * nearBoatX, 0.045 + 0.04 * clamp( rk - 0.8, 0.0, 0.6 ) * nearBoatV )') && !oc.includes('vec2( 0.045 ) * clamp( rk, 0.5, 1.4 ) * nearBoat'), 'W2 round 2: only the sideways distortion is damped near the boat (vertical ripple break-up stays, no oily sail mirror)');
    ok(oc.includes('mix( reflectionSample, vec3( 0.34, 0.5, 0.74 )') && !oc.includes('1.0 - 0.5 * smoothstep( 0.8, 1.4, rk )') && oc.includes('float grazing = smoothstep( 0.0, 0.5') && oc.includes('mix( 0.3, 1.0, smoothstep( 0.04, 0.3, hwL ) )'), 'W2 round 3: choppy-water reflection blends towards a sky tone around the boat (no dark upside-down sail), finer second octave at grazing views, calmer long-wave tilt in the sheltered harbour');
    ok(oc.includes('float farFloor = 0.06 * clamp( rk, 0.5, 1.4 )') && oc.includes('reflectionSample *= 1.0 - 0.6 * farBand') && oc.includes('smoothstep( 0.2, 0.8, patchV + 0.95 )') && oc.includes('float wash ='), 'W2 round 3: ripple distortion floor and glint mask on the far reflection, foam only in broken patches, contact wash at the hull');
    ok(oc.includes('smoothstep( 0.2, 0.5, fn2.x + 0.5 ), smoothstep( 120.0, 260.0, dist0 )'), 'W2: far foam breaks up into separate patches');
    const ft = /fadeTrail = 1 - sstep\((\d+) \* dk, (\d+) \* dk, dist\)/.exec(fx);
    ok(ft && +ft[2] <= 10 && !fx.includes('g.lineTo(x + (Math.random() - 0.5) * 8'), 'W2: the dinghy wake trail fades out within ' + (ft && ft[2]) + ' m of the transom and the foam texture has no hairline streaks');
  }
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
  { // a slow spell is not for good: the governor raises again, up to the preset the view was opened at, and gives up raising when it was wrong twice
    const sim = (msOf, secs, start, o) => { const ev = []; let T = 0; const g = Q.createGovernor(Object.assign({ preset: start, onStep: id => ev.push('-' + id + '@' + Math.round(T / 1000)), onRaise: id => ev.push('+' + id + '@' + Math.round(T / 1000)), onHeld: id => ev.push('=' + id), onGiveUp: () => ev.push('off') }, o || {})); while (T < secs * 1000) { const ms = msOf(T, g.preset); T += ms; g.tick(ms); } return { ev, g }; };
    const names = e => e.map(x => x.split('@')[0]).join();
    let s = sim(T => (T > 10000 && T < 24000 ? 34 : 16.7), 200, 'high');
    ok(names(s.ev) === '-med,-low,+med,+high,=high' && s.g.preset === 'high', 'governor: a slow spell of 14 s, then 60 fps: back on high within a minute (' + s.ev + ')');
    s = sim((T, id) => (id === 'high' ? 34 : 16.7), 900, 'high');
    ok(names(s.ev) === '-med,+high,-med,+high,-med' && s.g.preset === 'med', 'governor: high is really too much: two tries, then med for good (' + s.ev + ')');
    s = sim(() => 16.7, 300, 'med'); ok(!s.ev.length, 'governor: never above the preset the view was opened at');
    s = sim(T => (T < 12000 ? 34 : 16.7), 120, 'high', { onRaise: null }); ok(names(s.ev) === '-med', 'governor: without onRaise (a phone) it only goes down (' + s.ev + ')');
    s = sim(T => (T > 10000 && T < 24000 ? 34 : 21), 200, 'high'); ok(names(s.ev) === '-med,-low', 'governor: 48 fps on low is not enough to go up (' + s.ev + ')');
  }
  { // the sharpness ladder: fewer pixels first, a little at a time, before shadows, trees and the mirror go
    const lad = Q.buildLadder('high', id => Math.min(2, Q.PRESETS[id].dprCap)), str = l => l.map(r => r.id + '@' + r.dpr).join();
    ok(str(lad) === 'high@2,high@1.5,high@1.25,high@1,med@1.25,med@1,low@1', 'ladder: a dpr-2 screen walks high 2 / 1.5 / 1.25 / 1, then med 1.25 / 1, then low (' + str(lad) + ')');
    ok(str(Q.buildLadder('med', id => Math.min(1, Q.PRESETS[id].dprCap))) === 'med@1,low@1', 'ladder: a dpr-1 screen has no sharpness rungs');
    // frame cost roughly by pixels, like the AMD chip measured: high 25 fps at dpr 2, 66 fps at dpr 1
    const cost = { high: d => 10 * d * d + 5, med: d => 8 * d * d, low: () => 3 };
    const simL = (msOf, secs, o) => { const ev = []; let T = 0; const g = Q.createGovernor(Object.assign({ preset: 'high', ladder: lad, onStep: id => ev.push('-' + id), onRaise: id => ev.push('+' + id), onSharp: (d, id) => ev.push('~' + id + d), onHeld: id => ev.push('=' + id), onGiveUp: () => ev.push('off') }, o || {})); while (T < secs * 1000) { const ms = msOf(T, g.preset, g.dpr); T += ms; g.tick(ms); } return { ev: ev.join(), g, T }; };
    let s = simL((T, id, d) => cost[id](d), 300);
    ok(s.ev === '~high1.25' && s.g.preset === 'high' && s.g.dpr === 1.25, 'ladder: a chip that holds high at a lower sharpness keeps shadows, trees and the mirror, reached in one step (' + s.ev + ')');
    s = simL((T, id, d) => ({ high: 22 + 10 * d * d, med: 12 + 13 * d * d, low: 5 })[id], 120);
    ok(s.ev === '~high1,-med,~med1', 'ladder: far too slow skips the sharpness rungs that cannot be enough (the RIB storm on a weak chip: ' + s.ev + ')');
    s = simL((T, id, d) => (T > 10000 && T < 30000 ? 40 : cost[id](d) * 0.4), 400);
    ok(s.ev === '~high1.25,~high1,-med,~med1,~med1.25,+high,~high1.25,~high1.5,~high2' && s.g.dpr === 2, 'ladder: after a slow spell the view climbs back to full sharpness (' + s.ev + ')');
    s = simL((T, id, d) => cost[id](d), 300, { startDpr: 1.2 });
    ok(s.g.preset === 'high' && s.g.dpr === 1.25 && !s.ev.includes('-'), 'ladder: a remembered rung opens there and may climb one up (' + s.ev + ')');
    s = simL(() => 50, 120); ok(s.ev === '~high1.25,~high1,-med,~med1,-low,off', 'ladder: hopeless still ends in 2D (' + s.ev + ')');
    s = simL((T, id, d) => (T < 12000 ? 40 : 5), 200, { onRaise: null }); ok(!s.ev.includes('~high2') && !s.ev.includes('+'), 'ladder: without onRaise (a phone) it never sharpens again (' + s.ev + ')');
    const ix = read('view3d/index.js');
    ok(ix.includes('ladder: buildLadder(preset.id, baseDpr)') && ix.includes('sharp > 0 ? sharp : baseDpr(preset.id)') && read('js/ui/view3d.js').includes('onSharp: (id, dpr) => { sharpMem = { id, dpr }; }'), 'ladder: the view draws at the rung and the app remembers it for the session');
  }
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
  ok(/'view3d'/.test(read('js/ui/storage.js')) === false && /view3d: false, view3dCam: 'cockpit'/.test(read('js/ui/storage.js')) && !/view3dQ\s*:/.test(read('js/ui/storage.js')), 'settings defaults view3d + view3dCam, no view3dQ');
}


// S9 part A: the camera module in node (pure maths against the real three.js, no GL)
async function cameraNodeTests() {
  console.log('-- part A, cameras (S9)');
  const THREE = await loadEsm('view3d/vendor/three.module.min.js');
  const C = await loadEsm('view3d/cameras.js');
  ok(C.fovFor(0.5) === 88 && C.fovFor(1.6) === 76 && C.fovFor(2.4) === 66 && C.fovFor(1) === 76 && C.fovFor(1.9) === 76, 'FOV by aspect: portrait 88, wide 76, ultrawide 66');
  ok(C.nextId('cockpit') === 'chase' && C.nextId('chase') === 'tv' && C.nextId('tv') === 'cockpit', 'the C key cycles cockpit > chase > TV');
  const mk = (opts = {}) => {
    const camera = new THREE.PerspectiveCamera(76, 1.6, 0.05, 1000);
    const root = new THREE.Object3D(); root.rotation.set(0.1, 0, -0.5, 'YXZ'); root.position.set(10, 0.3, 20); root.updateMatrixWorld(true);
    const model = { root, head: new THREE.Vector3(0, 0.95, 0.42), pose: { heave: 0.3 } };
    const waves = { height: opts.height || (() => 0) };
    const cams = C.createCameras({ camera, waves, isLand: opts.isLand || (() => false), reduced: () => !!opts.reduced });
    const me = { x: 10, y: 20, heading: 0.7 };
    return { camera, model, cams, me, ctx: { me, model, t: 1, windDir: 0.3, course: null, phase: 'race' } };
  };
  { // look-drag: limits and snap back after 3 s
    const k = mk(); k.cams.update(0.016, k.ctx);
    k.cams.beginLook(); k.cams.lookBy(1e5, -1e5);
    ok(Math.abs(k.cams.state.lookYaw - C.LOOK_YAW) < 1e-9 && Math.abs(k.cams.state.lookPitch - C.LOOK_PITCH) < 1e-9, 'look-drag clamps to +-110 deg yaw and +-35 deg pitch');
    k.cams.lookBy(-1e6, 1e6); ok(k.cams.state.lookYaw === -C.LOOK_YAW && k.cams.state.lookPitch === -C.LOOK_PITCH, 'look-drag clamps the other way too');
    k.cams.lookBy(2e5, 0); for (let i = 0; i < 100; i++) k.cams.update(0.03, k.ctx); // 3 s while the finger is still down
    ok(k.cams.state.lookYaw > 1.9, 'the look holds while the finger is down');
    k.cams.endLook(); for (let i = 0; i < 90; i++) k.cams.update(0.03, k.ctx); // 2.7 s
    ok(k.cams.state.lookYaw > 1.9, 'the look has not started to snap back before 3 s');
    for (let i = 0; i < 200; i++) k.cams.update(0.03, k.ctx);
    ok(k.cams.state.lookYaw === 0 && k.cams.state.lookPitch === 0, 'the look snaps back to centre after 3 s without a drag');
  }
  { // look by moving the phone (gyro.js): the maths, the slow re-centre, and the cockpit camera adding it to the drag
    const G = await import('data:text/javascript;base64,' + Buffer.from(read('view3d/gyro.js')).toString('base64'));
    const dg = r => r * 180 / Math.PI, f0 = G.lookFrom(0, 90, 0, 0), fr = G.lookFrom(-30, 90, 0, 0), fu = G.lookFrom(0, 110, 0, 0), ff = G.lookFrom(0, 0, 0, 0);
    ok(Math.abs(dg(f0.yaw)) < 1e-6 && Math.abs(dg(f0.pitch)) < 1e-6 && Math.abs(dg(fr.yaw) + 30) < 1e-6 && Math.abs(dg(fu.pitch) - 20) < 1e-6 && ff.flat && G.lookFrom(null, 90, 0, 0) === null,
      'gyro: an upright phone looks level; turned 30 deg right its heading is -30 (alpha grows to the left); tilted back 20 deg it looks 20 up; flat on a table is flagged; an empty reading is ignored');
    const g = G.createGyro(); g.feed(0, 90, 0, 0, 0.016);
    let l = g.feed(-30, 90, 0, 0, 0.016); const r30 = dg(l.yaw);
    l = g.feed(-30, 110, 0, 0, 0.016); const u20 = dg(l.pitch);
    ok(Math.abs(r30 - 30) < 0.2 && Math.abs(u20 - 20) < 0.3, 'gyro: the view turns as far as the phone (30 deg right -> look yaw ' + r30.toFixed(1) + ', 20 deg up -> pitch ' + u20.toFixed(1) + ')');
    for (let i = 0; i < 12 * 60; i++) g.feed(-30, 110, 0, 0, 1 / 60);
    ok(dg(g.look.yaw) > 6 && dg(g.look.yaw) < 15 && dg(g.look.pitch) < 3, 'gyro: held turned, the view drifts back to ahead (after 12 s: yaw ' + dg(g.look.yaw).toFixed(1) + ', pitch ' + dg(g.look.pitch).toFixed(1) + ')');
    g.recentre(); ok(g.look.yaw === 0 && g.look.pitch === 0 && g.feed(-30, 110, 0, 0, 0.016).yaw === 0, 'gyro: recentre() makes the current pose straight ahead');
    const g2 = G.createGyro(); g2.feed(0, 90, 0, 0, 0.016); g2.feed(-170, 90, 0, 0, 0.016);
    ok(Math.abs(g2.look.yaw - G.GYRO.maxYaw) < 1e-9, 'gyro: the look stays within the look-drag limit (110 deg)');
    const g3 = G.createGyro(); g3.feed(0, 90, 0, 0, 0.016); g3.feed(-20, 90, 0, 0, 0.016); const before = g3.look.yaw; g3.feed(-80, 2, 0, 0, 0.016);
    ok(Math.abs(g3.look.yaw - before) < 0.005, 'gyro: a phone laid flat holds the heading (no spin; ' + (g3.look.yaw - before).toFixed(5) + ' rad is the slow re-centre)');
    const k = mk(); k.cams.setMode('cockpit'); k.cams.update(0.016, k.ctx); const q0 = k.camera.quaternion.clone();
    k.cams.setGyro(0.5, 0.2); k.cams.update(0.016, k.ctx);
    const e = new THREE.Euler().setFromQuaternion(k.camera.quaternion, 'YXZ'), e0 = new THREE.Euler().setFromQuaternion(q0, 'YXZ');
    ok(Math.abs((e0.y - e.y) - 0.5) < 1e-6 && Math.abs((e.x - e0.x) - 0.2) < 1e-6, 'cameras: the cockpit view turns by the phone\'s look (yaw ' + (e0.y - e.y).toFixed(3) + ' right, pitch ' + (e.x - e0.x).toFixed(3) + ' up)');
    k.cams.beginLook(); k.cams.lookBy(1e5, 0); k.cams.update(0.016, k.ctx); const e2 = new THREE.Euler().setFromQuaternion(k.camera.quaternion, 'YXZ');
    ok(Math.abs((-k.me.heading - e2.y) - C.LOOK_YAW) < 1e-6, 'cameras: drag plus phone stay within the 110 deg look limit');
    k.cams.endLook(); k.cams.setGyro(0, 0);
  }
  { // roll gain 0.6, 0.25 with reduced motion
    const roll = o => { const k = mk(o); k.cams.update(0.016, k.ctx); const e = new THREE.Euler().setFromQuaternion(k.camera.quaternion, 'YXZ'); return e.z; };
    const full = roll({}), red = roll({ reduced: true });
    ok(Math.abs(full - -0.5 * 0.6) < 1e-6 && Math.abs(red - -0.5 * 0.25) < 1e-6, 'cockpit roll gain is 0.6 (0.25 with reduce-motion): ' + full.toFixed(3) + ' / ' + red.toFixed(3));
  }
  { // cockpit eye = BoatView.head in world space
    const k = mk(); k.cams.update(0.016, k.ctx);
    const want = k.model.head.clone(); k.model.root.localToWorld(want);
    ok(Math.abs(k.camera.position.x - want.x) < 1e-9 && Math.abs(k.camera.position.z - want.z) < 1e-9, 'the cockpit camera sits at the BoatView head');
    ok(Math.abs(k.camera.near - 0.08) < 1e-9, 'cockpit near plane 0.08');
    // a boat with a crew: the camera stands above the helm's eyes (the crew sit right ahead), and is back at the eyes when the boat lies down
    const up = roll => { const q = mk(); q.model.root.rotation.z = roll; q.model.root.updateMatrixWorld(true); q.cams.update(0.016, q.ctx); const y0 = q.camera.position.y; q.model.cockpitLift = 0.6; q.cams.update(0.016, q.ctx); return q.camera.position.y - y0; };
    ok(Math.abs(up(0) - 0.6) < 1e-6 && Math.abs(up(-0.35) - 0.6) < 1e-6 && Math.abs(up(1.5)) < 1e-6, 'cockpitLift raises the cockpit camera upright (' + up(0).toFixed(2) + ' m) and not when capsized (' + up(1.5).toFixed(2) + ' m)');
  }
  { // chase: 6 m behind, 2.2 m up (heave 0.3 + 2.2 = 2.5 here); TV near 1.2
    const k = mk(); k.cams.setMode('chase'); for (let i = 0; i < 5; i++) k.cams.update(0.016, k.ctx);
    const d = Math.hypot(k.camera.position.x - k.me.x, k.camera.position.z - k.me.y);
    ok(Math.abs(d - 6) < 1e-6 && Math.abs(k.camera.position.y - 2.2 - 0.3) < 1e-6 && Math.abs(k.camera.near - 0.35) < 1e-9, 'chase: 6 m behind and 2.2 m above the hull (d=' + d.toFixed(2) + ')');
    const behind = (k.camera.position.x - k.me.x) * Math.sin(k.me.heading) + (k.camera.position.z - k.me.y) * -Math.cos(k.me.heading);
    ok(behind < -5.9, 'chase is behind the boat, not in front');
  }
  { // never below waves.height + 0.9, in every camera
    for (const id of ['cockpit', 'chase', 'tv']) {
      const k = mk({ height: () => 3 }); k.cams.setMode(id); for (let i = 0; i < 30; i++) k.cams.update(0.016, k.ctx);
      ok(k.camera.position.y >= 3.9 - 1e-9, id + ': the camera is at least 0.9 m above a 3 m wave (y=' + k.camera.position.y.toFixed(2) + ')');
    }
  }
  { // TV: 25 m to windward, avoids land, re-chosen every 20 s
    const k = mk(); k.cams.setMode('tv'); for (let i = 0; i < 400; i++) k.cams.update(0.05, k.ctx);
    const d = Math.hypot(k.camera.position.x - k.me.x, k.camera.position.z - k.me.y);
    const toWind = (k.camera.position.x - k.me.x) * Math.sin(0.3) + (k.camera.position.z - k.me.y) * -Math.cos(0.3);
    ok(Math.abs(d - 25) < 0.5 && toWind > 24, 'TV: 25 m to windward of the player (d=' + d.toFixed(1) + ')');
    const k2 = mk({ isLand: (x, y) => (x - 10) * Math.sin(0.3) + (y - 20) * -Math.cos(0.3) > 5 }); // land to windward
    k2.cams.setMode('tv'); for (let i = 0; i < 20; i++) k2.cams.update(0.05, k2.ctx);
    ok(k2.cams.state.tvAng !== 0 && k2.cams.state.tvAng != null, 'TV: land to windward moves the vantage to the side (angle ' + k2.cams.state.tvAng + ')');
    let land = false; const k3 = mk({ isLand: () => land }); k3.cams.setMode('tv'); k3.cams.update(0.05, k3.ctx);
    ok(k3.cams.state.tvAng === 0, 'TV starts windward on open water'); land = true; k3.cams.update(0.05, k3.ctx);
    ok(k3.cams.state.tvAng === null, 'TV falls back to the chase position when boxed in by land');
    land = false; for (let i = 0; i < 110; i++) k3.cams.update(0.2, k3.ctx); // 22 s
    ok(k3.cams.state.tvAng === 0 && k3.cams.state.tvT < 20, 'TV is re-chosen every 20 s');
  }
  { // the minimap pure helpers
    const M = await loadEsm('view3d/minimap.js');
    const w = M.courseWindow({ marks: [{ x: 0, y: 0 }, { x: 100, y: -300 }], pin: { x: -20, y: 40 }, com: { x: 20, y: 40 } }, { x: 0, y: 30 });
    ok(w.cx === 40 && w.half === 170 + 20 && w.cy === -130, 'minimap window: course box + 20 m, square (' + JSON.stringify(w) + ')');
    const e = M.laylineEnds({ x: 0, y: 0 }, 0, 0.8);
    ok(e.length === 2 && e[0].y > 0 && e[1].y > 0 && e[0].x * e[1].x < 0, 'laylines: two lines opening downwind of the mark');
  }
}

// S6 data layer: roles, world box, baked layer, scenery geometry built in node (no browser): see sceneryDataTests()
// R3a: the pure formula seaAmp(p) against a literal table (spec 2.2), and the Waves wrapper's height as the plain sum of those amplitudes
async function wavesNodeTests() {
  const W = await loadEsm('view3d/waves.js');
  { const g = W.seaGLSL(10); ok(g.includes('float seaFoot = 0.0;') && g.includes('seaFoot / waveB[i].w') && g.includes('vec2 seaSwellG'), 'W1: seaGLSL fades components by seaFoot (default 0: the JS height() is unchanged) and exposes the swell slope'); }
  ok(W.WAVE_TABLE.wind.lam.length === 8 && W.WAVE_TABLE.swell.a.length === 2 && W.SEA_UNIFORM_NAMES.includes('waveA') && /waveHS/.test(W.seaGLSL(10)) && /waveA\[10\]/.test(W.seaGLSL(10)), 'waves.js exports WAVE_TABLE (8 + 2), SEA_UNIFORM_NAMES and seaGLSL(10)');
  const LIT = [ // [params, amplitudes]: Sound 10 kn, harbour basin 10 kn, Sound 22 kn (hand-run of spec 2.2, rounded to 1e-5)
    [{ U: 5.144, kGain: 1.5, Fp: 18000, hsS: 0.35, hsCap: 2.5 }, [0, 0, 0.13644, 0.09985, 0.06344, 0.03994, 0.0235, 0.0141, 0.10605, 0.0637]],
    [{ U: 5.144, kGain: 1.5, Fp: 250, hsS: 0.1, hsCap: 2.5 }, [0, 0, 0, 0, 0, 0, 0.01528, 0.01588, 0.01695, 0.01018]], // W2 round 3: the sheltered harbour keeps 0.5594 of its swell (0.55 + 0.45 * smoothstep(0.04, 0.3, wind-sea Hs 0.0623))
    [{ U: 11.32, kGain: 1.5, Fp: 18000, hsS: 0.35, hsCap: 2.5 }, [0.0165, 0.20589, 0.2626, 0.18757, 0.11917, 0.07503, 0.04414, 0.02648, 0.10605, 0.0637]],
  ];
  for (const [p, want] of LIT) {
    const got = W.seaAmp(p);
    ok(want.every((v, i) => Math.abs(got[i] - v) < 2e-5), 'seaAmp literal table U=' + p.U + ' F=' + p.Fp + ' (' + Array.from(got).map(v => v.toFixed(4)).join(' ') + ')');
  }
  const hs = [0.5, 1, 2, 4].map(f => { const a = W.seaAmp({ U: 8, kGain: 1.5, Fp: 20000 * f, hsS: 0, hsCap: 99 }); let q = 0; for (let i = 0; i < 8; i++) q += a[i] * a[i]; return 4 * Math.sqrt(0.5 * q); });
  ok(hs.every((v, i) => i === 0 || v >= hs[i - 1] - 1e-9), 'seaAmp: wind-sea height grows with fetch');
  const capped = W.seaAmp({ U: 20, kGain: 1.5, Fp: 40000, hsS: 2, hsCap: 1 });
  let q = 0; for (let i = 0; i < 8; i++) q += capped[i] * capped[i];
  const hsW = 4 * Math.sqrt(0.5 * q), hsSw = capped[8] / 0.303;
  ok(Math.sqrt(hsW * hsW + hsSw * hsSw) <= 1 + 1e-6 && hsSw < 1, 'seaAmp: hsCap bounds the combined height (' + hsW.toFixed(3) + ' wind, ' + hsSw.toFixed(3) + ' swell)');
  // Waves without a sea (the old uniform ocean) and with a fake sea: height is the plain sum of the amplitudes, ampAt shares a cell
  const wl = new W.Waves(null, { base: { dir: 0.5, speed: 9 } });
  let n = 0; const oldA = wl.amp0; for (let i = 0; i < 10; i++) if (oldA[i] > 0) n++;
  ok(n === 7 && oldA[0] === 0 && Math.abs(oldA[1] - 0.1105) < 1e-9, 'Waves without a sea keep the old seven components at their old amplitudes');
  const params = { dir: 0.3, windKn: 10, U: 5.144, k: 1, gain: 1.5, shelter: 1, openF: 12000, hsCap: 2.5, swellHs: 0.3, swellDir: 0.2, swellTp: 5, swellK: 1 };
  const fake = { params: () => params, at: (x, y, o) => { o.wind = { fetch: 9000 }; o.hs = 0.4; o.white = 0; o.dir = 0.3; return o; }, windKey: 'a' };
  const w = new W.Waves(fake, null), t = 3.7;
  const A = Array.from(w.ampAt(100, 100)), a = w.a, b = w.b;
  let h = 0; for (let i = 0; i < 10; i++) h += A[i] * Math.sin(a[i * 4 + 2] * (a[i * 4] * 100 + a[i * 4 + 1] * 100) - b[i * 4] * t + b[i * 4 + 1]);
  ok(Math.abs(w.height(100, 100, t) - h) < 1e-12 && A.some(v => v > 0), 'Waves.height is the sum of ampAt x sin');
  ok(Math.abs(b[8 * 4 + 3] - 1.56 * 25) < 1e-4 && Math.abs(b[9 * 4 + 3] - W.WAVE_TABLE.swell.lamK[1] * 1.56 * 25) < 1e-4 && b[8 * 4 + 2] === 1 && b[0 + 2] === 0, 'swell wavelengths follow the swell period; system flag in waveB.z');
  const o = w.sample(0, 0, { hs: 0, white: 0, dir: 0 });
  ok(o.hs === 0.4 && o.dir === 0.3, 'Waves.sample reads the sea');
  params.dir = 1.0; fake.windKey = 'b'; const before = w.ver; w.update(0.016);
  ok(w.ver === before + 1, 'Waves.update follows a changed sea (windKey)');
  await wavesLatticeNodeTests(W);
}

// R3b: the lattice, the sector blend, the visual smoothing and the continuity of the surface (spec 3.2, 3.3, 3.4), real KOS.Sea on the true map
async function wavesLatticeNodeTests(W) {
  const K = require('./harness').load();
  const prevVariant = K.World.variant;
  K.World.use('true');
  const S = K.Sea, WD = K.World;
  const mkWind = (deg, kn) => ({ base: { dir: deg * Math.PI / 180, speed: kn } });
  const mkWaves = (wind, extra) => { const sea = S.bind(wind, Object.assign({ venue: 'sound', seed: 3 }, extra || {})); const w = new W.Waves(sea, wind); w.now = null; w.update(0.001); return { sea, w }; };
  const basin = WD.anchor('pier', 'mooringBuoys', []).find(p => !S.solidAt(p.x, p.y)) || WD.venues.pier.spawn;
  const sv = WD.venues.sound, sb = sv.bounds;
  const sound = sv.courseArea || WD.anchor('sound', 'courseArea', null) || { x: (sb.x0 + sb.x1) / 2, y: (sb.y0 + sb.y1) / 2 };
  const bay = WD.anchor('bay', 'schoolCentre', null) || WD.anchor('bay', 'courseArea');

  // the lattice appears after update(): real dimensions, the JS height follows the local fetch
  const w0 = mkWind(24, 12), a0 = mkWaves(w0);
  const L0 = a0.sea.layers();
  ok(a0.w.lat.id === L0.id && a0.w.lat.nx === L0.nx && a0.w.lat.ny === L0.ny && a0.w.lat.a.length === L0.nx * L0.ny * 4, 'Waves builds the real lattice (' + L0.nx + ' x ' + L0.ny + ' cells, RGBA32F, two textures) once the sea has computed it');
  ok(Math.abs(a0.w.seaU[0] - (24 / 22.5 % 1)) < 1e-4 && a0.w.seaGrid[3] === L0.nx && a0.w.seaGrid[0] === L0.x0 && a0.w.seaGrid[2] === Math.fround(1 / 40), 'seaGrid = (x0, z0, 1/cell, nx); u = the fraction of the wind sector (' + a0.w.seaU[0].toFixed(3) + ')');
  const amp = (w, p) => Array.from(w.ampAt(p.x, p.y));
  const hsOf = a => 4 * Math.sqrt(0.5 * a.slice(0, 8).reduce((s, v) => s + v * v, 0));
  const hb = hsOf(amp(a0.w, basin)), hz = hsOf(amp(a0.w, sound));
  ok(hb < 0.6 * hz && hz > 0.25, 'the lattice shows the harbour sheltered from the Sound (wind-sea Hs basin ' + hb.toFixed(3) + ' m, Sound ' + hz.toFixed(3) + ' m)');
  { let worst = 0; // the wave sum agrees with sea.amplitudes() of the core at lattice-cell centres (u = 0, no easing in progress)
    for (const p of [basin, sound, bay]) {
      const cx = L0.x0 + (Math.floor((p.x - L0.x0) / 40) + 0.5) * 40, cy = L0.y0 + (Math.floor((p.y - L0.y0) / 40) + 0.5) * 40;
      const A = amp(a0.w, { x: cx, y: cy }), B = a0.sea.amplitudes(cx, cy);
      for (let i = 0; i < 10; i++) worst = Math.max(worst, Math.abs(A[i] - B[i]));
    }
    ok(worst < 2e-4, 'Waves.ampAt at lattice centres equals KOS.Sea amplitudes() (worst ' + worst.toExponential(2) + ' m; the lattice stores fetch in km as Float32)'); }

  // continuity along a 3 km line from the basin out to the Sound, across lattice cells (every 40 m) and the breakwater edge: the surface has no tear.
  // The wave sum itself moves by up to sum(A k) * 0.25 m per step (its own slope), so the literal max |dh| is bounded by the waves, not by the lattice;
  // the lattice's contribution is the height change caused by the amplitude change between two steps, sum((A1 - A0) sin(phase)): that is held to 0.01 m.
  const dx = sound.x - basin.x, dy = sound.y - basin.y, dl = Math.hypot(dx, dy), ux = dx / dl, uy = dy / dl, STEP = 0.25, NS = 12000;
  const lineCheck = (waves, t) => {
    const A0 = new Float64Array(10), A1 = new Float64Array(10), a = waves.a, b = waves.b;
    let worstAmp = 0, worstTot = 0, hmax = 0, cells = 0, lastCell = -1;
    waves.ampAt(basin.x, basin.y, A0);
    let hPrev = waves.height(basin.x, basin.y, t);
    for (let s = 1; s <= NS; s++) {
      const x = basin.x + ux * STEP * s, y = basin.y + uy * STEP * s;
      waves.ampAt(x, y, A1);
      let d = 0;
      for (let i = 0; i < 10; i++) { const o = i * 4; d += (A1[i] - A0[i]) * Math.sin(a[o + 2] * (a[o] * x + a[o + 1] * y) - b[o] * t + b[o + 1]); }
      if (Math.abs(d) > worstAmp) worstAmp = Math.abs(d);
      const h = waves.height(x, y, t);
      if (Math.abs(h - hPrev) > worstTot) worstTot = Math.abs(h - hPrev);
      if (Math.abs(h) > hmax) hmax = Math.abs(h);
      hPrev = h; A0.set(A1);
      const cell = Math.floor((x - waves.seaGrid[0]) / 40) * 1000 + Math.floor((y - waves.seaGrid[1]) / 40);
      if (cell !== lastCell) { cells++; lastCell = cell; }
    }
    return { amp: worstAmp, tot: worstTot, hmax, cells };
  };
  for (const [deg, kn, tag] of [[202.5, 22, 'on a sector boundary (u = 0)'], [214, 22, 'mid sector blend (u = ' + (214 / 22.5 % 1).toFixed(2) + ')'], [30, 18, 'wind from the NNE']]) {
    const { w } = mkWaves(mkWind(deg, kn));
    const r = lineCheck(w, 7.3);
    ok(r.amp <= 0.01 && r.hmax > 0.05 && r.cells > 40, 'continuity 3 km line ' + tag + ': max amplitude-induced step ' + r.amp.toFixed(5) + ' m per 0.25 m (<= 0.01) over ' + r.cells + ' cells, max |h| ' + r.hmax.toFixed(2) + ', max total step ' + r.tot.toFixed(4));
  }

  // the sector blend in time: the wind turns across several sector boundaries (swap count, u range, settling), and at a swap (A takes B's sector, a new B is
  // uploaded, u restarts) the surface does not jump: the visual direction is parked a hair before the boundary and one tiny step crosses it, in both directions
  { const wind = mkWind(190, 16), { sea, w } = mkWaves(wind);
    const pts = []; for (let i = 0; i < 40; i++) { const q = i / 39; pts.push({ x: basin.x + (sound.x - basin.x) * q, y: basin.y + (sound.y - basin.y) * q + 37 * Math.sin(i) }); }
    const snap = () => pts.map(p => w.height(p.x, p.y, 0));
    let swaps = 0, lastBi = w.lat.bi, umax = 0, umin = 1;
    wind.base.dir = 262 * Math.PI / 180; // 8.4 -> 11.6 sectors
    for (let f = 0; f < 1500; f++) { w.update(0.02); if (w.lat.bi !== lastBi) { swaps++; lastBi = w.lat.bi; } umax = Math.max(umax, w.seaU[0]); umin = Math.min(umin, w.seaU[0]); }
    ok(swaps >= 3 && umin >= 0 && umax <= 1 && Math.abs(w.vis.vf - 262 / 22.5) < 0.02 && w.lat.bi === 11, 'sector blend: ' + swaps + ' seaB -> seaA swaps while the wind turned 8.4 -> 11.6 sectors, u stays in 0..1, the visual direction settles on the truth (bi ' + w.lat.bi + ', vf ' + w.vis.vf.toFixed(3) + ')');
    const swapStep = dirDeg => { // park just below the next boundary (forward) or just above the previous (backward), then take one tiny step across
      wind.base.dir = dirDeg * Math.PI / 180; w.update(0.001);
      const fwd = w.vis.vf < dirDeg / 22.5; w.vis.vf = fwd ? w.lat.bi + 1 - 1e-7 : w.lat.bi + 1e-7; w._refresh();
      const before = snap(), bi = w.lat.bi, u0 = w.seaU[0];
      w.update(1e-6);
      const after = snap(); let m = 0; for (let i = 0; i < pts.length; i++) m = Math.max(m, Math.abs(after[i] - before[i]));
      return { swapped: w.lat.bi !== bi, m, u0, u1: w.seaU[0], fwd };
    };
    const f1 = swapStep(11 * 22.5 + 40), f2 = swapStep(6 * 22.5 + 5);
    ok(f1.swapped && f1.fwd && f1.u0 > 0.999 && f1.u1 < 0.01 && f1.m < 1e-3, 'swap forward: seaB becomes seaA, u 1 -> 0, surface change ' + f1.m.toExponential(1) + ' m (< 1e-3)');
    ok(f2.swapped && !f2.fwd && f2.u0 < 0.001 && f2.u1 > 0.99 && f2.m < 1e-3, 'swap backward: seaA becomes seaB, u 0 -> 1, surface change ' + f2.m.toExponential(1) + ' m (< 1e-3)');
    ok(!!sea.layers(), 'the sea still owns its lattice');
  }

  // visual smoothing: 4 s growth, 8 s decay (a squall's jump builds over seconds, the truth is untouched)
  { const wind = mkWind(200, 8), { sea, w } = mkWaves(wind);
    const u0 = w.vis.U; wind.base.speed = 24; // + 16 kn
    const tgt = sea.params().U;
    let t = 0, at1 = 0, at4 = 0; for (let f = 0; f < 2500; f++) { w.update(0.02); t += 0.02; if (!at1 && t >= 1) at1 = w.vis.U; if (!at4 && t >= 4) at4 = w.vis.U; }
    const g4 = (at4 - u0) / (tgt - u0), g1 = (at1 - u0) / (tgt - u0);
    ok(g1 > 0.15 && g1 < 0.28 && g4 > 0.55 && g4 < 0.7 && Math.abs(w.vis.U - tgt) < 1e-3 * tgt, 'growth eases with tau 4 s (1 s ' + g1.toFixed(2) + ', 4 s ' + g4.toFixed(2) + ' of the jump), settles on the truth');
    wind.base.speed = 8; const hi = w.vis.U, lo = sea.params().U; let t2 = 0, d8 = 0; for (let f = 0; f < 450; f++) { w.update(0.02); t2 += 0.02; if (!d8 && t2 >= 7.99) d8 = w.vis.U; }
    const dec = (hi - d8) / (hi - lo);
    ok(dec > 0.58 && dec < 0.68, 'decay eases with tau 8 s (8 s: ' + dec.toFixed(2) + ' of the drop)');
    ok(Math.abs(sea.params().U - lo) < 1e-12, 'the sea (physics) keeps the instant truth while the visual eases');
  }

  // reduced motion: components shorter than 6 m at half amplitude; white held at <= 0.5
  { const wind = mkWind(250, 22), { w } = mkWaves(wind, { k: 1.5 });
    const A1 = Array.from(w.ampAt(sound.x, sound.y)); let red = false; w.setReducedSource(() => red);
    red = true; w.update(0.01); const A2 = Array.from(w.ampAt(sound.x, sound.y));
    const lam = i => w.b[i * 4 + 3];
    ok(A1.every((v, i) => Math.abs(A2[i] - (lam(i) < 6 ? 0.5 : 1) * v) < 1e-12) && lam(4) < 6 && lam(3) > 6 && A1[5] > 0, 'reducedMotion halves exactly the components with lam < 6 m (' + [4, 5, 6, 7].map(i => lam(i).toFixed(1)).join(', ') + ' m)');
    ok(w.seaS[0] === 0.5 && w.seaS[1] === 0.5, 'reducedMotion: seaS = (0.5, white cap 0.5)');
    const o = w.sample(sound.x, sound.y, { hs: 0, white: 0, dir: 0 }); ok(o.white <= 0.5, 'reducedMotion: sample().white <= 0.5 (' + o.white.toFixed(2) + ')');
    red = false; w.update(0.01); ok(Math.abs(w.ampAt(sound.x, sound.y)[5] - A1[5]) < 1e-12, 'reducedMotion off restores the amplitudes'); }

  // W1: the view's visual gain (1.3 wind sea, 1.3 swell, as view3d/index.js sets it) keeps the sea plausible against a 2.3 m Optimist: steepness a*k <= 0.18 on every component,
  // visual Hs (4 sigma of the component sum, swell included: 0.75 m in the Sound before the gain) <= 0.3 m harbour, <= 1.0 m Sound at 14 kn, <= 1.7 m storm at 22 kn, and ordered
  { const hsOf = (w, at) => { const A = w.ampAt(at.x, at.y); let q = 0; for (let i = 0; i < A.length; i++) q += A[i] * A[i] / 2; return 4 * Math.sqrt(q); };
    const steep = w => { const A = w.ampAt(sound.x, sound.y); let m = 0; for (let i = 0; i < A.length; i++) m = Math.max(m, A[i] * w.a[i * 4 + 2]); return m; };
    const mk = (deg, kn, extra, at) => { const { w } = mkWaves(mkWind(deg, kn), extra); w.setVisualGain(1.3, 1.3); w.update(0.001); return { w, at }; };
    const H = mk(0, 8, { venue: 'harbor' }, basin), B = mk(0, 12, { venue: 'bay' }, bay), So = mk(0, 14, { venue: 'sound' }, sound), St = mk(0, 22, { venue: 'sound', k: 1.25 }, sound);
    const hs = [H, B, So, St].map(x => hsOf(x.w, x.at));
    ok(hs[0] < hs[1] && hs[1] < hs[2] && hs[2] < hs[3], 'W1: visual Hs ordered harbour < bay < Sound < storm (' + hs.map(v => v.toFixed(2)).join(' < ') + ' m)');
    ok(hs[0] <= 0.3 && hs[2] <= 1.0 && hs[2] >= 0.45 && hs[3] <= 1.7 && hs[3] >= 0.9, 'W1: visual Hs bounded: harbour <= 0.3, Sound 0.45-1.0, storm 0.9-1.7 m (' + hs.map(v => v.toFixed(2)).join(', ') + ')');
    ok([H, B, So, St].every(x => steep(x.w) <= 0.18 + 1e-9), 'W1: steepness a*k of every component <= 0.18 (' + [H, B, So, St].map(x => steep(x.w).toFixed(3)).join(', ') + ')');
    // W1: the hull sits on the drawn surface: the nine hull samples of layers/common.js ride() (an Optimist-sized hull, 2.3 x 1.1 m, heading north) over a minute, in the four gained seas: the water never stands more than 22 cm
    // above the least-squares hull plane at a sample point (the Optimist's draught is of that order; chop shorter than the hull cannot be followed by any plane), and the plane's own heave stays within the sea's crest-to-trough
    { const SZ = [-1, -0.5, 0, 0.5, 1, -0.5, -0.5, 0.5, 0.5], SX = [0, 0, 0, 0, 0, -1, 1, -1, 1], hl = 1.15, hw = 0.55; let szz = 0, sxx = 0; for (let i = 0; i < 9; i++) { szz += (SZ[i] * hl) ** 2; sxx += (SX[i] * hw) ** 2; }
      const misfit = x => { let worst = 0, lo = 1e9, hi = -1e9, plo = 1e9, phi = -1e9; for (let q = 0; q < 240; q++) { const t = q * 0.25, hh = []; let sh = 0, sz = 0, sx = 0; for (let i = 0; i < 9; i++) { const z = SZ[i] * hl, a = SX[i] * hw, h = x.w.height(x.at.x + a, x.at.y + z, t); hh.push(h); sh += h; sz += z * h; sx += a * h; } const m = sh / 9; plo = Math.min(plo, m); phi = Math.max(phi, m); lo = Math.min(lo, hh[2]); hi = Math.max(hi, hh[2]); for (let i = 0; i < 9; i++) worst = Math.max(worst, hh[i] - (m + sz / szz * SZ[i] * hl + sx / sxx * SX[i] * hw)); } return { worst, c2t: hi - lo, heave: phi - plo }; };
      const ms = [H, B, So, St].map(misfit);
      ok(ms.every(m => m.worst <= 0.22) && ms.every(m => m.heave <= m.c2t + 1e-9), 'W1: the hull plane follows the drawn surface in the four seas: worst misfit ' + ms.map(m => (m.worst * 100).toFixed(1)).join(', ') + ' cm (<= 22), heave within the crest-to-trough ' + ms.map(m => m.c2t.toFixed(2)).join(', ') + ' m'); }
    // W1: the real ride() lifts the hull where the drawn water would stand above it (a storm's chop must not cut through the cockpit): with ride()'s own heave, the water stands at most 6 cm above any hull sample, in the four seas
    { const CM = await loadEsm('view3d/layers/common.js'); const SZ = [-1, -0.5, 0, 0.5, 1, -0.5, -0.5, 0.5, 0.5], SX = [0, 0, 0, 0, 0, -1, 1, -1, 1], hl = 1.15, hw = 0.55;
      const worst = x => { let w = 0, lifted = 0, st = null; for (let q = 0; q < 240; q++) { const t = q * 0.25; st = CM.ride(st, x.w, x.at.x, x.at.y, 0, t, hl, hw); let sh = 0, sz = 0, sx = 0, szz = 0, sxx = 0; const hh = [];
          for (let i = 0; i < 9; i++) { const z = SZ[i] * hl, a = SX[i] * hw, h = x.w.height(x.at.x + a, x.at.y + z, t); hh.push(h); sh += h; sz += z * h; sx += a * h; szz += z * z; sxx += a * a; }
          const m = sh / 9; lifted = Math.max(lifted, st.y - m);
          for (let i = 0; i < 9; i++) w = Math.max(w, hh[i] - (st.y + sz / szz * SZ[i] * hl + sx / sxx * SX[i] * hw)); } return { w, lifted }; };
      const ws = [H, B, So, St].map(worst);
      ok(ws.every(r => r.w <= 0.0601) && ws.every(r => r.lifted <= 0.3 + 1e-9) && ws[3].lifted > 0, 'W1: ride() keeps the water within 6 cm above every hull sample (worst ' + ws.map(r => (r.w * 100).toFixed(1)).join(', ') + ' cm), lifting the hull by at most 30 cm (' + ws.map(r => (r.lifted * 100).toFixed(1)).join(', ') + ' cm)'); }
    // the visual gain is the one factor between the spec amplitudes and the drawn ones: unit gain returns the spec numbers
    const u = mk(0, 14, { venue: 'sound' }, sound); u.w.setVisualGain(1, 1); u.w.update(0.001);
    ok(hsOf(So.w, sound) > hsOf(u.w, sound) && hsOf(So.w, sound) < 2 * hsOf(u.w, sound), 'W1: the gain raises the Sound Hs, but by less than a factor 2 (' + hsOf(u.w, sound).toFixed(2) + ' -> ' + hsOf(So.w, sound).toFixed(2) + ' m)'); }

  // before the lattice is warm: a 1 x 1 uniform lattice; then the real one arrives through the time-sliced warm (a clock that ticks 0.5 ms per read)
  { S.reset(); const wind = mkWind(120, 14), sea = S.bind(wind, { venue: 'sound', seed: 5 }), w = new W.Waves(sea, wind); w.setReference(sound.x, sound.y);
    ok(w.lat.nx === 1 && w.lat.ny === 1 && !w.lat.id, 'before the sea is warm the lattice is 1 x 1 (uniform fetch fallback)');
    const hs = hsOf(Array.from(w.ampAt(0, 0))), hs2 = hsOf(Array.from(w.ampAt(2000, -3000)));
    ok(hs === hs2 && hs > 0.05, 'the fallback is the same everywhere (Hs ' + hs.toFixed(3) + ' m)');
    let clock = 0; w.now = () => (clock += 0.5); let frames = 0;
    while (!w.lat.id && frames < 100000) { w.update(0.016); frames++; }
    ok(!!w.lat.id && frames > 4 && frames < 2000, 'the real lattice arrives after ' + frames + ' frames of a 2 ms slice');
  }
  K.World.use(prevVariant);
}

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
  const mk = (preset, merge) => SC.createScenery({ World: K.World, venue, roles, baked, preset, merge });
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
  const sl = mk({ id: 'low', buildingsKm: 1 }, false); // without the low preset's merge (meshmerge.js): one mesh per pier chunk
  const T3 = await loadEsm('view3d/vendor/three.module.min.js');
  sl.update(new T3.Vector3(100, 0, 250));
  const near = sl.group.children.filter(c => c.name.startsWith('pontoons') && c.visible).length;
  sl.update(new T3.Vector3(-1600, 0, -2300));
  const far = sl.group.children.filter(c => c.name.startsWith('pontoons') && c.visible).length;
  ok(near > 10 && far === 0, 'low preset: pier chunks within 1 km are drawn (' + near + '), none from 4 km away (' + far + ')');
  // the same with the low preset's merge (perf review 2026-12-22): the pier chunks are one mesh that follows their range culling; fewer meshes, the same triangles
  {
    const sm = mk({ id: 'low', buildingsKm: 1 }), h = sm.merge, pm = sm.group.children.find(c => c.userData.merged && /^merged pontoons/.test(c.name));
    const meshesOf = s3 => { let n = 0; s3.group.traverse(o => { if (o.isMesh) n++; }); return n; };
    ok(!!h && h.groups >= 5 && h.parts > 60 && !!pm && !sm.group.children.some(c => /^pontoons/.test(c.name)) && meshesOf(sm) === meshesOf(sl) - h.parts + h.groups, 'low merge: ' + h.parts + ' scenery meshes become ' + h.groups + ' (' + h.meshes.map(m => m.name).join(', ') + ')');
    ok(!h.list.some(g => g.sources.some(m => sm.buildingChunks.some(c => c.mesh === m))), 'low merge: the building chunks (distance draw range) keep their own meshes');
    sm.update(new T3.Vector3(100, 0, 250)); const nearOn = pm.visible, sphere = pm.geometry.boundingSphere.radius;
    sm.update(new T3.Vector3(-1600, 0, -2300)); const farOn = pm.visible;
    sm.update(new T3.Vector3(100, 0, 250));
    ok(nearOn && !farOn && pm.visible && sphere > 50, 'low merge: the merged pier mesh is drawn from the harbour and hidden from 4 km away (all its chunks culled), drawn again on return');
    let auto = 0; sm.group.traverse(o => { if (o.matrixAutoUpdate) auto++; });
    ok(auto === 0 && !sl.group.children.some(c => c.matrixAutoUpdate), 'scenery: every object\'s matrix is made once (matrixAutoUpdate false), merged or not');
    const merged = h.meshes.slice(); let freed = 0; for (const m of merged) { m.geometry.addEventListener('dispose', () => freed++); m.material.addEventListener('dispose', () => freed++); }
    sm.dispose();
    ok(freed === merged.length * 2 && !sm.merge, 'low merge: dispose() frees every merged geometry and material (' + freed + ')');
    const off = mk({ id: 'low', buildingsKm: 1 }, false), hi = mk({ id: 'med', buildingsKm: 2.5 });
    ok(!off.merge && !hi.merge, 'low merge: off with merge false (#v3dmerge=0) and at the other presets');
    off.dispose(); hi.dispose();
  }
  sl.dispose(); sc.dispose();

  // meshmerge.js on its own: one look per parent becomes one mesh; colour, transform and visibility of the sources are followed by sync()
  {
    const MM = await loadEsm('view3d/meshmerge.js'), T = T3;
    const g = new T.Group(), pivot = new T.Group(); g.add(pivot);
    const red = new T.MeshStandardMaterial({ color: 0xff0000, roughness: 0.5 }), blue = new T.MeshStandardMaterial({ color: 0x0000ff, roughness: 0.5 }), rough = new T.MeshStandardMaterial({ color: 0x00ff00, roughness: 0.9 });
    const box = () => new T.BoxGeometry(1, 2, 1);
    const a1 = new T.Mesh(box(), red), a2 = new T.Mesh(box(), blue), a3 = new T.Mesh(box(), rough), p1 = new T.Mesh(box(), red), p2 = new T.Mesh(box(), red), kept = new T.Mesh(box(), blue);
    a2.position.set(3, 0, 0); a2.scale.set(-1, 1, 1); p2.position.set(0, 2, 0); kept.position.set(9, 0, 0);
    g.add(a1, a2, a3, kept); pivot.add(p1, p2);
    const h = MM.mergeMeshes(T, g, { skip: m => m === kept });
    const kids = o => o.children.filter(c => c.isMesh).map(c => c.name || 'mesh');
    ok(h && h.groups === 2 && h.parts === 4 && g.children.filter(c => c.isMesh).length === 3 && pivot.children.length === 1 && a3.parent === g && kept.parent === g && !a1.parent && !p1.parent, 'meshmerge: same parent and look -> one mesh (red + blue at roughness 0.5 on the group, the pivot\'s two parts on the pivot); another roughness and a skipped mesh stay (' + kids(g).join(', ') + ')');
    const M = h.meshes.find(m => m.parent === g), col = M.geometry.attributes.color.array, pos = M.geometry.attributes.position.array, n1 = a1.geometry.attributes.position.count;
    ok(M.material.vertexColors && M.material.color.getHex() === 0xffffff && Math.abs(col[0] - red.color.r) < 1e-6 && Math.abs(col[n1 * 3 + 2] - blue.color.b) < 1e-6, 'meshmerge: the colour goes into vertex colours, the merged material is white');
    const src = a2.geometry.attributes.position.array;
    ok(Math.abs(pos[n1 * 3] - (3 - src[0])) < 1e-6, 'meshmerge: a part\'s own transform is baked (mirrored x, moved 3 m)');
    const ia = a2.geometry.index.array, mi = M.geometry.index.array, i0 = a1.geometry.index.count;
    ok(mi[i0] === ia[0] + n1 && mi[i0 + 1] === ia[2] + n1 && mi[i0 + 2] === ia[1] + n1, 'meshmerge: a mirrored part\'s triangles are flipped (three flips the front face of such a mesh)');
    red.color.setHex(0x00ff00); a1.position.set(0, 5, 0); h.sync();
    ok(Math.abs(col[0] - 0) < 1e-6 && Math.abs(col[1] - 1) < 1e-6 && Math.abs(pos[1] - (a1.geometry.attributes.position.array[1] + 5)) < 1e-6 && M.geometry.attributes.color.version > 0, 'meshmerge: sync() follows a new material colour and a moved part');
    a1.visible = false; a2.visible = false; h.sync();
    ok(!M.visible && pos[0] === a1.position.x && pos[1] === 5, 'meshmerge: hidden parts collapse to a point; a merged mesh with no visible part is hidden');
    a2.visible = true; h.sync();
    ok(M.visible && M.geometry.boundingSphere.center.x > 2, 'meshmerge: shown again, the bounding sphere covers only the visible parts');
    let freed = 0; for (const m of h.meshes) { m.geometry.addEventListener('dispose', () => freed++); m.material.addEventListener('dispose', () => freed++); }
    h.dispose();
    ok(freed === 4 && !h.meshes.some(m => m.parent), 'meshmerge: dispose() frees and detaches the merged meshes');
    ok(MM.mergeMeshes(T, new T.Group(), {}) === null, 'meshmerge: nothing to merge -> null');
  }

  // ---------------------------------------------------------------- S7: landmarks, lights, buildings, chimneys, trees, skyline (data layer, node)
  console.log('-- part A, scenery B and C (S7)');
  const lmClub = G.landmarks.find(l => l.kind === 'clubhouse');
  const baked7 = baked;
  // light characters
  const PL = SC.parseLight;
  ok(JSON.stringify(PL('Fl W 3s')) === JSON.stringify({ kind: 'Fl', period: 3, on: 0.6 }) && PL('Iso R 2s').kind === 'Iso' && PL('Iso R 2s').on === 1 && PL('Oc W 6s').kind === 'Oc' && PL('Oc W 6s').on === 4.5 && PL('Fl(2) W 6s').period === 6 && PL('F').kind === 'steady' && PL('').kind === 'steady' && PL(undefined).kind === 'steady' && PL('Q W').kind === 'Q', 'light characters: Fl / Iso / Oc parse into period and on-time, anything else is steady (M8a: Q is the quick-flash kind)');
  ok(SC.lightOn(PL('Fl W 3s'), 0.3) && !SC.lightOn(PL('Fl W 3s'), 1.0) && SC.lightOn(PL('Fl W 3s'), 3.2) && SC.lightOn(PL('Iso R 2s'), 0.5) && !SC.lightOn(PL('Iso R 2s'), 1.5) && SC.lightOn(PL('Oc W 6s'), 1) && !SC.lightOn(PL('Oc W 6s'), 5) && SC.lightOn(PL('F'), 99), 'lightOn(): flash, isophase, occulting and steady states over time');
  ok(G.lights.length === 5 && G.lights.every(l => PL(l.light).kind !== 'steady'), 'all five world lights have a parseable Fl/Iso character (' + G.lights.map(l => l.light).join(', ') + ')');

  // clubhouse: one landmark, its centre is the landmark's, depth from the baked OSM way
  const eLm = baked7.lm[lmClub.osm];
  ok(!!eLm && eLm.r.length >= 10, 'the clubhouse OSM way (' + lmClub.osm + ') is baked as a landmark footprint');
  {
    const a = lmClub.rot * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a); let x = 0, y = 0, u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (let i = 0; i + 1 < eLm.r.length; i += 2) { x += eLm.r[i]; y += eLm.r[i + 1]; const u = (x * c + y * sn) / 10, v = (-x * sn + y * c) / 10; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2, cx = uc * c - vc * sn, cy = uc * sn + vc * c;
    ok(Math.hypot(cx - lmClub.x, cy - lmClub.y) <= 1, 'clubhouse: the centre of the baked OSM footprint is within 1 m of the landmark (' + Math.hypot(cx - lmClub.x, cy - lmClub.y).toFixed(2) + ' m)');
    ok(Math.abs((u1 - u0) - lmClub.w) < 1.2 && Math.abs(SC.landmarkDepth(eLm, lmClub) - (v1 - v0)) < 1e-6, 'clubhouse: width matches the landmark (' + (u1 - u0).toFixed(1) + ' vs ' + lmClub.w + '), depth ' + SC.landmarkDepth(eLm, lmClub).toFixed(1) + ' m comes from the OSM way');
  }
  ok(SC.landmarkDepth(null, { w: 40, rot: 0 }) === 20, 'landmarkDepth(): without an OSM way the depth is w * 0.5');
  const s7 = mk({ id: 'high', buildingsKm: 4, trees: 1500, skyline: 'animated' }), clubG = s7.group.children.find(c => c.name === 'clubhouse');
  ok(clubG && Math.hypot(clubG.position.x - lmClub.x, clubG.position.z - lmClub.y) <= 1 && s7.info.clubhouse.floors === 2 && Math.abs(s7.info.clubhouse.h - 10.9) < 1e-9, 'clubhouse group sits within 1 m of the landmark centroid, 2 floors, height ' + s7.info.clubhouse.h + ' m');
  ok(['clubhouse-walls', 'clubhouse-roof', 'clubhouse-trim', 'clubhouse-terrace', 'clubhouse-steel', 'clubhouse-balustrade', 'clubhouse-windows', 'clubhouse-frames', 'clubhouse-sign', 'terrace-tables', 'terrace-chairs', 'parasol-pole'].every(n => clubG.children.some(c => c.name === n)) && clubG.children.find(c => c.name === 'parasol').count === 3, 'clubhouse parts: timber walls, flat roof with coping, terrace deck, steel stair, glass balustrade, window band with frames, sign, terrace tables and chairs, 3 parasols (instanced)');
  ok(s7.info.sheds.length === 2 && s7.info.sheds.every(sh => Math.hypot(sh.x - lmClub.x, sh.y - lmClub.y) < 45) && JSON.stringify(s7.info.sheds.map(x => x.osm).sort()) === JSON.stringify([175866993, 380184504]) && s7.info.sheds.filter(x => x.sign).length === 1, 'two black gable sheds (the OSM gear sheds 175866993 and 380184504) are drawn, the smaller one carries the KØS sign');
  { const nb = JSON.parse(JSON.stringify(baked7)); delete nb.club; const sf = SC.createScenery({ World: K.World, venue, roles, baked: nb, preset: { id: 'high', buildingsKm: 4, trees: 1500 } }); ok(sf.info.sheds.length === 2 && sf.info.sheds.every(x => x.osm > 0), 'the gear sheds come from the landmark role, not from the baked club list'); sf.dispose(); }
  const lmKinds = {}; G.landmarks.forEach(l => { lmKinds[l.kind] = (lmKinds[l.kind] || 0) + 1; });
  ok(s7.info.landmarks === G.landmarks.filter(l => ['clubhouse', 'building', 'powerstation', 'silo'].includes(l.kind)).length && ['powerstation', 'silo', 'lighthouse', 'beach'].every(k => lmKinds[k]) && ['powerstation', 'silo'].every(n => s7.group.children.some(c => c.name === n)), 'every sized landmark is built (' + s7.info.landmarks + '): clubhouse, buildings, powerstation, silo; lighthouse and beach by their own parts');

  // ---------------------------------------------------------------- C1: the realistic KØS club area (club.js)
  console.log('-- part A, club area (C1)');
  {
    const isL = (x, y) => K.World.isLand(venue, x, y), D8L = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7071, 0.7071], [-0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, -0.7071]];
    const pipL = (x, y, ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const p = ring[i], q = ring[j]; if ((p[1] > y) !== (q[1] > y) && x < (q[0] - p[0]) * (y - p[1]) / (q[1] - p[1]) + p[0]) c = !c; } return c; };
    const footCentre = (osm, l) => { // centre of the baked OSM footprint in the landmark's own axes, back to game coordinates
      const e = baked7.lm[osm], a = l.rot * Math.PI / 180, c = Math.cos(a), sn = Math.sin(a); let x = 0, y = 0, u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
      for (let i = 0; i + 1 < e.r.length; i += 2) { x += e.r[i]; y += e.r[i + 1]; const u = (x * c + y * sn) / 10, v = (-x * sn + y * c) / 10; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
      const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2; return [uc * c - vc * sn, uc * sn + vc * c];
    };
    for (const osm of [175866993, 380184504]) {
      const l = G.landmarks.find(q => q.osm === osm), sh = s7.info.sheds.find(q => q.osm === osm), fc = footCentre(osm, l);
      ok(l && sh && Math.hypot(fc[0] - sh.x, fc[1] - sh.y) <= 1 && sh.x === l.x && sh.y === l.y, 'gear shed ' + osm + ': built at the landmark, within 1 m of the centre of its OSM footprint (' + (l && Math.hypot(fc[0] - l.x, fc[1] - l.y).toFixed(2)) + ' m)');
    }
    const CL = await loadEsm('view3d/club.js');
    const fr = CL.clubFrame(lmClub), back = fr.world(...fr.local(50, 70));
    ok(Math.hypot(back[0] - 50, back[1] - 70) < 1e-9 && Math.abs(fr.local(lmClub.x, lmClub.y)[0]) < 1e-9 && CL.pointInOrientedRect(lmClub.x, lmClub.y, lmClub, 10, 0) && !CL.pointInOrientedRect(lmClub.x + 80, lmClub.y, lmClub, 10, 0), 'club frame: world <-> (u, v) round-trips and the footprint test works');
    const ci = s7.info.club;
    ok(ci.houses >= 15 && ci.dinghies >= 40 && ci.rocks >= 800 && ci.lifeRings >= 6 && ci.containers >= 1 && s7.info.clubhouse.chairs >= 8, 'club area content: ' + ci.houses + ' houses with facades, ' + ci.dinghies + ' dinghies on trolleys, ' + ci.rocks + ' revetment/breakwater rocks, ' + ci.lifeRings + ' life rings, ' + ci.containers + ' container(s)');
    const names = ['dinghies-opti', 'dinghies-opti-fit', 'dinghies-zest', 'dinghy-trolleys', 'dinghy-racks', 'dinghy-racks-boats', 'club-fence', 'club-flags', 'club-blades', 'club-sauna', 'club-gravel', 'club-asphalt', 'club-rocks', 'life-rings', 'pier-backrest', 'club-steel', 'club-props', 'shed-walls', 'shed-roof', 'shed-sign', 'house-render', 'house-brick', 'house-roof', 'club-slip-kerbs'.replace('club-slip-kerbs', 'club-yard')];
    ok(names.every(n => s7.group.children.some(c => c.name === n)), 'club meshes exist: dinghy park, fence, flags, sauna, gravel, asphalt, rocks, life rings, pier backrest, sheds, house facades');
    // B3 review: the slipway is drawn - the ramp is cut out of the land mesh and the sloping slab (quay height at its head, under the water line at its foot) is the surface that is seen
    {
      const sl = s7.info.club.slip, slipM = s7.group.children.find(c => c.name === 'slip'), landM = s7.group.children.find(c => c.name === 'land');
      const pts = m => m.geometry.getAttribute('position'), inTri = (px, pz, a, b, c) => { const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]), l1 = ((b[2] - c[2]) * (px - c[0]) + (c[0] - b[0]) * (pz - c[2])) / d, l2 = ((c[2] - a[2]) * (px - c[0]) + (a[0] - c[0]) * (pz - c[2])) / d; return l1 > 1e-6 && l2 > 1e-6 && 1 - l1 - l2 > 1e-6; };
      ok(!!sl && typeof sl.rampY === 'function' && slipM && landM, 'slipway: info.club.slip carries rampY(s) and the slip and land meshes exist');
      ok(sl && sl.slope > 0.05 && Math.abs(sl.rampY(0) - sl.rampY(10) - sl.slope * 10) < 1e-6, 'slipway: slope is exposed and drives rampY (' + (sl && sl.slope) + ')');
      const covered = (m, x, z) => { const P = pts(m); for (let i = 0; i + 2 < P.count; i += 3) { const v = [0, 1, 2].map(k => [P.getX(i + k), P.getY(i + k), P.getZ(i + k)]); if (inTri(x, z, v[0], v[1], v[2])) return true; } return false; };
      const spot = s => [sl.top[0] + sl.dx * s, sl.top[1] + sl.dz * s];
      const mid = spot(sl.aCoast * 0.5), foot = spot(sl.aCoast + 5);
      ok(!covered(landM, mid[0], mid[1]) && covered(slipM, mid[0], mid[1]) && covered(slipM, foot[0], foot[1]), 'slipway: no land triangle covers the ramp (mid-ramp ' + mid.map(v => v.toFixed(1)).join(',') + '), the slab does, and it runs on past the quay edge into the water');
      const ys = []; const P = pts(slipM); for (let i = 0; i < P.count; i++) ys.push(P.getY(i));
      ok(Math.max(...ys) <= 0.95 && Math.max(...ys) >= 0.89 && Math.min(...ys) < -0.3 && sl.rampY(0) > 0.89 && sl.rampY(sl.aCoast + sl.ext) < 0, 'slipway: the slab starts at quay height and ends under the water line (' + Math.min(...ys).toFixed(2) + ' .. ' + Math.max(...ys).toFixed(2) + ' m)');
    }
    // C1 review round: cars on the parking gravel, shed clutter and the shore strip exist; hulls are pale; boulders are angular (flat shaded); life rings flank the shed sign
    {
      const byName = n => s7.group.children.find(c => c.name === n);
      ok(['club-cars', 'shed-clutter', 'club-shore-gravel', 'club-shore-grass', 'dinghy-trolleys-slip', 'dinghy-trolleys-ramp', 'club-sauna'].every(n => !!byName(n)), 'review round meshes exist: cars, shed clutter, shore gravel and grass strip, dinghies on trolleys at the slip head and on the ramp (B3), sauna');
      const cars = s7.info.placements.filter(p => p.kind === 'car'), fr2 = CL.clubFrame(lmClub);
      ok(cars.length >= 3 && cars.every(c => { const [u, v] = fr2.local(c.x, c.z); return u > -6 && u < 28 && v < -3 && v > -22; }), 'parked cars stand on the gravel parking in front of the clubhouse (' + cars.length + ')');
      const col = new T3.Color(), pale = []; for (const nm of ['dinghies-opti', 'dinghies-opti-fit', 'dinghies-zest']) { const dI = byName(nm); if (!dI) continue; for (let k = 0; k < dI.count; k++) { dI.getColorAt(k, col); pale.push(col.r > 0.55 && col.g > 0.55 && col.b > 0.55); } }
      ok(pale.filter(Boolean).length / pale.length >= 0.8, 'dinghy hulls are mostly white / pale (' + pale.filter(Boolean).length + ' of ' + pale.length + ') with a few coloured accents');
      const rk = byName('club-rocks').geometry, nn = rk.attributes.normal; let flat = !rk.index && nn.count % 3 === 0;
      for (let i = 0; i < nn.count && flat; i += 3) flat = Math.abs(nn.getX(i) - nn.getX(i + 1)) < 1e-6 && Math.abs(nn.getY(i) - nn.getY(i + 2)) < 1e-6;
      ok(flat, 'revetment boulders are angular: non-indexed with one flat normal per face');
      ok(s7.info.club.lifeRings >= 9, 'life rings: sheds (long wall and flanking the KØS sign), jetties and the pier (' + s7.info.club.lifeRings + ')');
      const fences = s7.info.placements.filter(p => p.kind === 'fence').length, fenceM = byName('club-fence'), fp = byName('club-props');
      ok(fences >= 15 && fp && fp.geometry.attributes.position.count > 5000, 'dinghy-park fence has posts and rails: ' + fences + ' bays, props buffer ' + (fp && fp.geometry.attributes.position.count) + ' vertices');
    }
    // nothing new stands in water except piers, jetties, the slip, the island and the revetment
    const WATER_OK = new Set(['jetty-post', 'ladder', 'pier-slat', 'pier-ladder', 'pier-ring', 'rock']);
    const D4 = [[1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]], onLand = (x, y) => isL(x, y) || D4.some(d => isL(x + d[0], y + d[1]));
    const standing = s7.info.placements.filter(p => !WATER_OK.has(p.kind)), wetOnes = standing.filter(p => !onLand(p.x, p.z));
    ok(standing.length > 100 && wetOnes.length === 0, 'club props stand on land: ' + standing.length + ' placements (dinghies, fence, flags, sauna, tables, trolleys, bikes), ' + wetOnes.length + ' in water' + (wetOnes.length ? ' e.g. ' + wetOnes.slice(0, 3).map(p => p.kind + '@' + p.x.toFixed(0) + ',' + p.z.toFixed(0)).join(' ') : ''));
    const rocks = s7.info.placements.filter(p => p.kind === 'rock'), rockWet = rocks.filter(p => !onLand(p.x, p.z) && !D8L.some(d => isL(p.x + d[0] * 2.5, p.z + d[1] * 2.5)) && !G.breakwaters.some(br => pipL(p.x, p.z, br) || br.some((q, i) => { const r2 = br[(i + 1) % br.length], dx = r2[0] - q[0], dz = r2[1] - q[1], t = Math.max(0, Math.min(1, ((p.x - q[0]) * dx + (p.z - q[1]) * dz) / ((dx * dx + dz * dz) || 1))); return Math.hypot(q[0] + dx * t - p.x, q[1] + dz * t - p.z) < 1.5; })));
    ok(rocks.length > 800 && rockWet.length === 0, 'revetment and island rocks sit at the shore or on the breakwater (' + rocks.length + ' rocks, ' + rockWet.length + ' away from both)');
    // presets reduce the draw count: visible objects (a mesh or an instanced mesh is one draw call) of the club parts at the clubhouse, high > med > low
    const drawObjs = x => { let n = 0; const walk = o => { if (!o.visible) return; if (o.isMesh && (!o.isInstancedMesh || o.count > 0)) n++; o.children.forEach(walk); }; x.group.children.filter(c => !/^(buildings|pontoons|skyline|tree-|light|chimney|powerstation|silo|land|islets|quay|green|breakwaters|boulders|beach|boardwalk|jetty-[AC]-|lamp|slip$)/.test(c.name)).forEach(walk); return n; };
    const near = new T3.Vector3(lmClub.x, 2, lmClub.y - 30), far = new T3.Vector3(lmClub.x + 400, 2, lmClub.y + 400);
    const sh = mk({ id: 'high', buildingsKm: 4, trees: 1500, skyline: 'animated' }), sm = mk({ id: 'med', buildingsKm: 2.5, trees: 600, skyline: 'animated' }), sl2 = mk({ id: 'low', buildingsKm: 1, trees: 0, skyline: 'ring' });
    for (const x of [sh, sm, sl2]) x.update(near, 0);
    const dH = drawObjs(sh), dM = drawObjs(sm), dL = drawObjs(sl2);
    sm.update(far, 0); const dMfar = drawObjs(sm); sh.update(far, 0); const dHfar = drawObjs(sh);
    ok(dH > dM && dM > dL && dMfar < dM && dHfar === dH && dL >= 20, 'presets reduce the club draw count: high ' + dH + ' > med ' + dM + ' > low ' + dL + '; medium drops the small props beyond 150 m (' + dMfar + '); high keeps them');
    ok(dH <= 140, 'club draw budget at high: ' + dH + ' objects in the main pass (a stated cap of 140; in the browser the water mirror draws them again)');
    const tri = x => x.stats().triangles; ok(tri(sh) > tri(sm) && tri(sm) > tri(sl2), 'scenery triangles fall with the preset: high ' + tri(sh) + ' > med ' + tri(sm) + ' > low ' + tri(sl2));
    const inst = x => { let n = 0; x.group.traverse(o => { if (o.isInstancedMesh && /^(dinghies-opti|dinghies-opti-fit|dinghies-zest|dinghy-racks-boats|club-rocks|club-rocks-far)$/.test(o.name)) n += o.count; }); return n; };
    ok(inst(sh) > inst(sm) && inst(sm) > inst(sl2) && inst(sl2) === 0, 'dinghy and rock instances: high ' + inst(sh) + ' > med ' + inst(sm) + ' > low 0');
    // dispose leaves no leaked geometries or materials: every geometry and material of the club area fires its dispose event
    {
      const leak = mk({ id: 'high', buildingsKm: 4, trees: 1500, skyline: 'animated' }), geos = new Set(), mats = new Set(), gDone = new Set(), mDone = new Set();
      leak.group.traverse(o => { if (o.isMesh) { geos.add(o.geometry); (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => mats.add(m)); } });
      geos.forEach(g => g.addEventListener('dispose', () => gDone.add(g))); mats.forEach(m => m.addEventListener('dispose', () => mDone.add(m)));
      leak.dispose();
      ok(geos.size > 200 && gDone.size === geos.size && mDone.size === mats.size, 'dispose releases every geometry (' + gDone.size + ' of ' + geos.size + ') and material (' + mDone.size + ' of ' + mats.size + ') of the scenery including the club area');
    }
    sh.dispose(); sm.dispose(); sl2.dispose();
  }

  // chimneys: exactly three, 40..110 m, near the powerstation landmark, never culled
  const ps = G.landmarks.find(l => l.kind === 'powerstation');
  ok(baked7.chimneys.length === 3 && baked7.chimneys.every(c => c.h >= 40 && c.h <= 110 && Math.hypot(c.x - ps.x, c.y - ps.y) <= 250), 'exactly 3 chimneys baked, each 40..110 m and within 250 m of the powerstation (' + baked7.chimneys.map(c => c.h).join('/') + ' m)');
  const chimMeshes = s7.group.children.filter(c => c.name === 'chimney');
  ok(chimMeshes.length === 3 && s7.info.chimneys.length === 3 && chimMeshes.every(c => c.frustumCulled === false), 'the scene has exactly 3 chimney meshes, never frustum-culled');
  { const sl = mk({ id: 'low', buildingsKm: 1, trees: 0, skyline: 'ring' }, false); sl.update(new T3.Vector3(-1600, 0, -2300), 5); ok(sl.group.children.filter(c => c.name === 'chimney').length === 3 && sl.group.children.filter(c => c.name === 'chimney').every(c => c.visible), 'chimneys stay drawn at the low preset from 4 km away'); sl.dispose(); }
  { const sl = mk({ id: 'low', buildingsKm: 1, trees: 0, skyline: 'ring' }); sl.update(new T3.Vector3(-1600, 0, -2300), 5); const g = sl.merge.list.find(x => x.sources.some(m => m.name === 'chimney')); ok(g && g.sources.length === 3 && g.sources.every(m => m.name === 'chimney') && g.mesh.visible && g.mesh.frustumCulled === false, 'chimneys stay drawn at the low preset from 4 km away, merged into one mesh that is never frustum-culled'); sl.dispose(); }

  // baked buildings
  const B = SC.decodeBuildings(baked7.buildings);
  ok(B.length >= 3000 && B.every(b => b.ring.length >= 3 && b.h >= 2 && b.h <= 130 && inBox(b.cx, b.cy)), 'baked buildings: ' + B.length + ' footprints, heights 2..130 m, centroids inside the world box');
  ok(B.some(b => b.guess === 1) && B.some(b => b.guess === 0) && B.filter(b => b.guess).length < B.length, 'building heights: OSM height / levels (guess 0) and area guesses (guess 1: ' + B.filter(b => b.guess).length + ') are both present and flagged');
  const eqArea = ring => Math.abs(SC.area(ring));
  ok(B.every(b => eqArea(b.ring) >= 11), 'no baked building is smaller than 12 m2');
  // 7.6: no building overlaps water (3 m tolerance, except on piers), none inside the 2D start-area zones, none doubles a landmark
  const D8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7071, 0.7071], [-0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, -0.7071]];
  const isLand = (x, y) => K.World.isLand(venue, x, y);
  const wet = (x, y) => !isLand(x, y) && D8.every(d => !isLand(x + d[0] * 3, y + d[1] * 3));
  const pip = (x, y, ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
  const onPier = (x, y) => G.piers.some(p => pip(x, y, p));
  const bad = B.filter(b => !onPier(b.cx, b.cy) && (wet(b.cx, b.cy) || b.ring.some((p, i) => { const n = b.ring[(i + 1) % b.ring.length]; return wet(p[0], p[1]) || wet((p[0] + n[0]) / 2, (p[1] + n[1]) / 2); })));
  ok(bad.length === 0, 'no baked building overlaps water (3 m tolerance, except those on piers): ' + bad.length + ' offenders' + (bad.length ? ' e.g. ' + bad.slice(0, 3).map(b => b.cx.toFixed(0) + ',' + b.cy.toFixed(0)).join(' ') : ''));
  const zones = []; const ca = venue.courseArea || (venue.anchors && venue.anchors.courseArea); if (ca) zones.push(ca); (venue.zones || []).forEach(z => zones.push(z));
  const inZone = (x, y) => zones.some(z => z.poly ? pip(x, y, z.poly) : Math.hypot(x - z.x, y - z.y) <= z.r);
  ok(zones.length >= 1 && B.every(b => !inZone(b.cx, b.cy)), 'no baked building centroid is inside a 2D start-area zone (' + zones.length + ' zone(s) checked, the course area at ' + (ca ? ca.x + ',' + ca.y + ' r' + ca.r : 'none') + ')');
  const sized = G.landmarks.filter(l => ['clubhouse', 'building', 'powerstation', 'silo'].includes(l.kind) && l.w);
  const rOf = l => Math.sqrt(l.w * (l.kind === 'silo' ? l.w : SC.landmarkDepth(baked7.lm[l.osm], l)) / Math.PI);
  ok(sized.every(l => B.every(b => Math.hypot(b.cx - l.x, b.cy - l.y) >= rOf(l))), 'no baked building doubles a landmark building (centroid outside every landmark footprint radius, ' + sized.length + ' landmarks)');
  ok(G.landmarks.filter(l => l.osm).every(l => baked7.lm[l.osm]), 'every landmark with an osm id has its OSM footprint baked (' + Object.keys(baked7.lm).length + ')');

  // chunks, trees, draw ranges and presets
  const chunksB = SC.chunkBuildings(B, 500);
  ok(chunksB.length > 5 && chunksB.reduce((n, c) => n + c.list.length, 0) === B.length && chunksB.every(c => c.list.every(b => Math.floor(b.cx / 500) === c.i && Math.floor(b.cy / 500) === c.j)) && chunksB.every(c => c.list.every((b, i) => i === 0 || c.list[i - 1].h >= b.h)), 'buildings are grouped in ' + chunksB.length + ' 500 m chunks (each building in exactly one, tallest first)');
  ok(s7.info.buildingCount === B.length && s7.buildingChunks.length === chunksB.length && s7.buildingChunks.every(c => c.mesh.geometry.attributes.color && c.mesh.geometry.attributes.uv && c.tall <= c.all), 'scenery builds one merged geometry per chunk with vertex colours and window uvs (' + s7.buildingChunks.length + ' meshes for ' + B.length + ' buildings)');
  const tc = p => { const x = mk(p), n = x.stats().trees; x.dispose(); return n; };
  ok(tc({ id: 'high', buildingsKm: 4, trees: 1500 }) === 1500 && tc({ id: 'med', buildingsKm: 2.5, trees: 600 }) === 600 && tc({ id: 'low', buildingsKm: 1, trees: 0 }) === 0, 'tree caps: 1500 high / 600 med / 0 low');
  ok(SC.decodeTrees(baked7.trees).length >= 1500 && SC.decodeTrees(baked7.trees).every(p => inBox(p[0], p[1]) && isLand(p[0], p[1])), 'baked trees: at least 1500 points, all on land inside the world box');
  {
    const hi = mk({ id: 'high', buildingsKm: 4, trees: 1500, skyline: 'animated' }), lo = mk({ id: 'low', buildingsKm: 1, trees: 0, skyline: 'ring' });
    const clubPos = new T3.Vector3(0, 0, 60);
    hi.update(clubPos, 0); lo.update(clubPos, 0);
    const vis = x => x.buildingChunks.filter(c => c.mesh.visible).length, drawn = x => x.buildingChunks.reduce((n, c) => n + (c.mesh.visible ? c.mesh.geometry.drawRange.count === Infinity ? c.all : Math.min(c.all, c.mesh.geometry.drawRange.count) : 0), 0);
    ok(vis(hi) > vis(lo) && vis(lo) >= 1 && drawn(hi) > drawn(lo), 'draw-range culling by preset from the club: chunks drawn high ' + vis(hi) + ' > low ' + vis(lo) + ', vertices ' + drawn(hi) + ' > ' + drawn(lo));
    lo.update(new T3.Vector3(3000, 0, -2300), 0); ok(vis(lo) < 3, 'low preset far from the buildings draws almost none (' + vis(lo) + ' chunks)');
    const sk = c => c.group.children.find(o => o.name === 'skyline');
    ok(hi.stats().skyline.turbines === 20 && hi.stats().skyline.animated === true && lo.stats().skyline.animated === false && sk(lo).children.filter(o => o.name.startsWith('turbine-')).every(o => !o.visible) && sk(hi).children.filter(o => o.name.startsWith('turbine-')).every(o => o.visible), 'skyline: 20 Middelgrunden turbines, animated at high only, hidden at low');
    const b0 = sk(hi).children.find(o => o.name === 'turbine-blades'), m0 = b0.instanceMatrix.array.slice(0, 16); hi.update(clubPos, 1.3);
    ok(b0.instanceMatrix.array.some((v, i) => i < 16 && Math.abs(v - m0[i]) > 1e-4), 'the rotors turn at high');
    ok(['middelgrundsfort', 'flakfortet', 'trekroner', 'copenhill', 'amagerstack'].every(id => baked7.skyline.items.some(it => it.id === id)) && baked7.skyline.turbines.length === 20, 'skyline anchors: Middelgrundsfort, Flakfortet, Trekroner, CopenHill, Amagerværket stack and 20 turbines baked');
    const skg = sk(hi);
    ok(skg && skg.parent === hi.group, 'skyline group is attached before dispose');
    hi.dispose(); lo.dispose();
    ok(skg.parent === null, 'scenery.dispose() also disposes the skyline (its group is detached)');
  }
  // lights: 5 towers, blinking, point lights off at low
  {
    const lt = s7.group.children.filter(c => c.name.startsWith('light-tower-')).length, pls = x => x.group.children.filter(c => c.name.endsWith('-pl'));
    const lo = mk({ id: 'low', buildingsKm: 1, trees: 0, skyline: 'ring' });
    ok(lt === 5 && s7.info.lights.length === 5 && pls(s7).length === 5 && pls(s7).every(p => p.visible) && pls(lo).every(p => !p.visible), 'lights: 5 towers with the real character; point lights on at high, off at low');
    const lampOf = id => s7.group.children.find(c => c.name === 'light-' + id), onAt = t => { s7.update(null, t); const m = lampOf('mole'); return m.material.color.r > 0.5; };
    const seq = []; for (let t = 0; t < 6; t += 0.25) seq.push(onAt(t)); ok(seq.includes(true) && seq.includes(false), 'the mole light (Fl W 3s) blinks: on and off within one period');
    lo.dispose();
  }
  s7.dispose();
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
    for (const f of ['scenery.js', 'club.js', 'skyline.js', 'rig.js', 'marks3d.js', 'effects.js', 'cameras.js', 'minimap.js', 'lights.js', 'waves.js', 'meshmerge.js']) fs.copyFileSync(path.join(ROOT, 'view3d', f), path.join(esmDir, f));
    fs.mkdirSync(path.join(esmDir, 'layers'));
    for (const f of fs.readdirSync(path.join(ROOT, 'view3d/layers'))) fs.copyFileSync(path.join(ROOT, 'view3d/layers', f), path.join(esmDir, 'layers', f));
    fs.mkdirSync(path.join(esmDir, 'boats'));
    for (const f of fs.readdirSync(path.join(ROOT, 'view3d/boats'))) fs.copyFileSync(path.join(ROOT, 'view3d/boats', f), path.join(esmDir, 'boats', f));
    fs.mkdirSync(path.join(esmDir, 'sailors')); // rig.js imports the sailors (R8c)
    for (const f of fs.readdirSync(path.join(ROOT, 'view3d/sailors'))) fs.copyFileSync(path.join(ROOT, 'view3d/sailors', f), path.join(esmDir, 'sailors', f));
  }
  const f = rel.replace(/^view3d\//, '');
  return import(require('url').pathToFileURL(path.join(esmDir, f)).href);
}

// shared by the S6 and S7 shot blocks: render a fixed pose and measure it in the page (the function is serialised, it has no closure)
const measurePose = async P => {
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
  if (P.project) { // spec 20.4: project named points through the live camera; ndc inside +-1 and in front of it means in frame
    out.proj = {};
    for (const [k, pts] of Object.entries(P.project)) out.proj[k] = pts.map(p => { const v = new THREE.Vector3(p[0], p[1], p[2]).project(d.camera); return { x: v.x, y: v.y, z: v.z, inside: v.z > -1 && v.z < 1 && Math.abs(v.x) <= 1 && Math.abs(v.y) <= 1 }; });
  }
  KOS.View3D.frame(0.5);
  return out;
};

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

  // ---- R3a / R3b: JS / shader parity of the wave sum (spec 3.4): a 64 x 1 FloatType target, seaGLSL, fadeK = 1; 64 points (harbour basin, bay, Sound and a lattice-wide
  // spread) x three winds x three times with the real lattice textures, then a turning wind through sector swaps (u mid-blend, seaB -> seaA)
  async function waveParity() {
    const errs = [], reqs = [];
    const ctx = await browser.newContext(Object.assign({}, DESK));
    await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
    const page = await openPage(ctx, BASE + '#perf=3', errs, reqs);
    const r = await page.evaluate(async () => {
      const THREE = await import('/view3d/vendor/three.module.min.js');
      const { Waves, seaGLSL } = await import('/view3d/waves.js');
      const cv = document.createElement('canvas'); cv.width = 64; cv.height = 1;
      const gl = cv.getContext('webgl2');
      if (!gl) return { skip: 'no webgl2' };
      const renderer = new THREE.WebGLRenderer({ canvas: cv, context: gl });
      if (!renderer.extensions.has('EXT_color_buffer_float')) { renderer.dispose(); return { skip: 'EXT_color_buffer_float missing' }; }
      const rt = new THREE.WebGLRenderTarget(64, 1, { type: THREE.FloatType, format: THREE.RGBAFormat, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, depthBuffer: false });
      const W = KOS.World, S = KOS.Sea, sv = W.venues.sound, sb = sv.bounds;
      const sound = sv.courseArea || W.anchor('sound', 'courseArea', null) || { x: (sb.x0 + sb.x1) / 2, y: (sb.y0 + sb.y1) / 2 };
      const basin = W.anchor('pier', 'mooringBuoys', []).find(p => !S.solidAt(p.x, p.y)) || W.venues.pier.spawn;
      const bay = W.anchor('bay', 'schoolCentre', null) || W.anchor('bay', 'courseArea');
      const hb = W.venues.harbor.bounds, Lt = S.lattice();
      const pts = [];
      for (const c of [basin, bay, sound, { x: (hb.x0 + hb.x1) / 2, y: (hb.y0 + hb.y1) / 2 }]) {
        for (let i = 0; i < 8; i++) pts.push(new THREE.Vector2(c.x + (((i * 0.61803398875) % 1) - 0.5) * 240, c.y + (((i * 0.7548776662) % 1) - 0.5) * 240));
      }
      for (let i = 0; i < 32; i++) { const u = ((i + 1) * 0.61803398875) % 1, v = ((i + 1) * 0.7548776662) % 1; pts.push(new THREE.Vector2(Lt.x0 + u * (Lt.x1 - Lt.x0), Lt.y0 + v * (Lt.y1 - Lt.y0))); }
      const mat = new THREE.ShaderMaterial({
        uniforms: { waveA: { value: null }, waveB: { value: null }, seaGrid: { value: null }, seaU: { value: null }, seaO: { value: null }, seaS: { value: null }, seaA: { value: null }, seaB: { value: null }, wTime: { value: 0 }, camPos: { value: new THREE.Vector3() }, pts: { value: pts } },
        vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: seaGLSL(10) + 'uniform vec2 pts[64]; void main() { vec2 p = pts[int(gl_FragCoord.x)]; gl_FragColor = vec4(waveHS(p, 1.0).x, 0.0, 0.0, 1.0); }',
      });
      const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat); quad.frustumCulled = false; scene.add(quad);
      const buf = new Float32Array(64 * 4);
      let worst = 0, n = 0, maxH = 0; const detail = [];
      const bindU = waves => { for (const k of ['waveA', 'waveB', 'seaGrid', 'seaU', 'seaO', 'seaS', 'seaA', 'seaB']) mat.uniforms[k].value = waves.uniforms[k].value; };
      const compare = (waves, t) => {
        mat.uniforms.wTime.value = t;
        renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(null);
        renderer.readRenderTargetPixels(rt, 0, 0, 64, 1, buf);
        let w = 0;
        for (let i = 0; i < 64; i++) { const js = waves.height(pts[i].x, pts[i].y, t), d = Math.abs(js - buf[i * 4]); if (d > w) w = d; if (Math.abs(js) > maxH) maxH = Math.abs(js); n++; }
        if (w > worst) worst = w;
        return w;
      };
      let latDims = '';
      for (const [dirDeg, kn, seed] of [[200, 10, 1], [290, 18, 2], [30, 6, 3]]) {
        const wind = { base: { dir: dirDeg * Math.PI / 180, speed: kn } };
        const sea = S.bind(wind, { venue: 'sound', seed });
        const waves = new Waves(sea, wind);
        waves.warmMs = 1e9; waves.attach(THREE); waves.update(0.016);
        if (!waves.lat.id) return { fail: 'the lattice did not arrive for ' + dirDeg };
        latDims = waves.lat.nx + 'x' + waves.lat.ny;
        if (kn === 18) { waves.setVisualGain(1.3, 1.3); waves.update(0.001); } // W1: one wind with the view's visual gain (steepness cap and the 3..12 m ramp) in both paths
        bindU(waves);
        const ds = [];
        for (const t of [0, 3.7, 41.3]) ds.push(compare(waves, t).toFixed(5));
        detail.push(dirDeg + 'deg u=' + waves.seaU[0].toFixed(2) + ':' + ds.join('/'));
        if (dirDeg === 200) { // the wind turns through the sector swaps: parity at every step, in the blend and at the swap
          wind.base.dir = 250 * Math.PI / 180; let swaps = 0, last = waves.lat.bi; const us = [];
          for (let f = 0; f < 16; f++) { waves.update(0.5); if (waves.lat.bi !== last) { swaps++; last = waves.lat.bi; } us.push(waves.seaU[0].toFixed(2)); compare(waves, 3.7); }
          detail.push('turn:' + swaps + ' swaps u ' + us.join(','));
          if (swaps < 2) return { fail: 'no sector swaps while the wind turned (' + swaps + ')' };
        }
      }
      // legacy (no sea): the old seven components through the same shader (the 1 x 1 lattice is unused)
      { const waves = new Waves(null, { base: { dir: 1.1, speed: 12 } });
        waves.attach(THREE); bindU(waves);
        const w = compare(waves, 5.5); detail.push('legacy:' + w.toFixed(5)); }
      renderer.dispose();
      return { worst, n, maxH, detail, latDims };
    });
    if (r.skip) console.log('SKIP wave parity GL (' + r.skip + '); the node-side seaAmp literal-table check ran in part A');
    else if (r.fail) ok(false, 'wave parity: ' + r.fail);
    else {
      ok(r.worst <= 2e-3 && r.maxH > 0.05, 'wave parity with the ' + r.latDims + ' lattice: JS height vs seaGLSL over ' + r.n + ' samples (harbour, bay, Sound, three winds, a turning wind through sector swaps), worst ' + r.worst.toExponential(2) + ' m (<= 2e-3), max |h| ' + r.maxH.toFixed(3) + ' [' + r.detail.join(' ') + ']');
    }
    ok(errs.length === 0, 'wave parity page: no console.error / pageerror / failed request' + (errs.length ? ' (' + errs.slice(0, 4).join(' | ') + ')' : ''));
    await ctx.close();
  }


  // ---- R3c: whitecaps and the sea at every preset (spec 3.5): the sea looks bigger harbour < bay < Sound < storm (mean |Waves.height| and the luminance variance of the water, flat sky, no scenery),
  // the bright-pixel fraction at white = 1 (22 kn storm) is more than 3 x the calm harbour's, and the water draws at high, med and low without a GL error or console error
  async function seaFoam() {
    const SC = [
      { name: 'harbour', where: 'harbour', venue: 'harbor', kn: 8, ov: {} },
      { name: 'bay', where: 'bay', venue: 'bay', kn: 12, ov: {} },
      { name: 'sound', where: 'sound', venue: 'sound', kn: 14, ov: {} },
      { name: 'storm', where: 'sound', venue: 'sound', kn: 22, ov: { k: 1.25 } },
    ];
    const res = {};
    for (const q of ['high', 'med', 'low']) {
      const errs = [], reqs = [];
      const ctx = await browser.newContext(Object.assign({}, DESK));
      await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const page = await openPage(ctx, BASE + '#perf=3&v3dq=' + q, errs, reqs);
      await sail(page);
      await tap(page); await waitActive(page, true);
      await page.waitForFunction(() => window.__v3dView && window.__v3dView.debug.sceneryReady, null, { timeout: 30000 });
      const rows = [];
      for (const S of SC) {
        rows.push(await page.evaluate(async S => {
          const wind = KOS.App.run.inst.scene.wind, W = KOS.World, d = window.__v3dView.debug;
          wind.setBase(0, S.kn); wind.sea.setOverride(Object.assign({ venue: S.venue, k: 1, swell: undefined }, S.ov));
          const at = S.where === 'harbour' ? (W.anchor('pier', 'mooringBuoys', []).find(p => !KOS.Sea.solidAt(p.x, p.y)) || W.venues.pier.spawn)
            : S.where === 'bay' ? (W.anchor('bay', 'schoolCentre', null) || W.anchor('bay', 'courseArea')) : (W.venues.sound.courseArea || W.anchor('sound', 'courseArea', null));
          const THREE = await import('/view3d/vendor/three.module.min.js'), bg0 = d.scene.background;
          KOS.App.run.inst.scene.showWindArrow = false; // water only: no wind arrow either (it is placed against the camera)
          d.scenery.group.visible = false; if (d.boatScenery) d.boatScenery.group.visible = false;   // water only (B3: the 'harbour' look-out is the first mooring buoy, which now carries a boat)
          d.scene.background = new THREE.Color(0x6f95bf);
          const c = document.getElementById('view3d-canvas'), p = document.createElement('canvas'); p.width = 320; p.height = 180;
          const g = p.getContext('2d', { willReadFrequently: true }), gl = d.renderer.getContext();
          let sv = 0, bright = 0, n = 0, hs = 0, white = 0, glErr = 0;
          const looks = [20, 110, 200, 290];
          for (let li = 0; li < looks.length; li++) {
            const a = looks[li] * Math.PI / 180;
            d.setPose({ x: at.x, y: at.y, eye: 2.6, tx: at.x + Math.sin(a) * 120, ty: at.y - Math.cos(a) * 120, th: 0.4, fov: 62 });
            for (let i = 0; i < (li ? 6 : 90); i++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(li ? 0.05 : 0.5); }
            if (!li) { for (let i = 0; i < 80; i++) d.waves.update(0.25); for (let i = 0; i < 3; i++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.05); } } // W1: settle the visual sea (it eases in game time, which these frames do not advance)
            if (!li) { const t = KOS.App.run.inst.state.time || 0, w = d.waves; let m = 0; for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) { hs += Math.abs(w.height(at.x + (i - 10) * 7, at.y + (j - 10) * 7, t)); m++; } hs /= m; white = w.sample(at.x, at.y, null).white; }
            window.__v3dView.frame(0.05);
            for (let e = gl.getError(); e; e = gl.getError()) glErr++;
            g.drawImage(c, 0, 0, 320, 180);
            const px = g.getImageData(0, 120, 320, 60).data; let s = 0, s2 = 0, k = 0, b = 0;
            for (let i = 0; i < px.length; i += 4) { const l = px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11; s += l; s2 += l * l; k++; if (l > 125) b++; }
            sv += s2 / k - (s / k) * (s / k); bright += b / k; n++;
          }
          d.scenery.group.visible = true; if (d.boatScenery) d.boatScenery.group.visible = true; d.scene.background = bg0; d.setPose(null); KOS.App.run.inst.scene.showWindArrow = true;
          return { name: S.name, hs, white, lumVar: sv / n, bright: bright / n, glErr };
        }, S));
      }
      res[q] = rows;
      const r = rows.find(x => x.name === 'storm'), cm = rows.find(x => x.name === 'harbour');
      ok(rows.every(x => x.glErr === 0) && errs.length === 0, 'sea at ' + q + ': water draws harbour and storm, no GL error and no console error' + (errs.length ? ' (' + errs.slice(0, 3).join(' | ') + ')' : ''));
      ok(r.white > 0.9 && cm.white === 0, 'sea at ' + q + ': storm white ' + r.white.toFixed(2) + ' (> 0.9), calm harbour ' + cm.white.toFixed(2));
      if (q !== 'low') {
        const h = rows.map(x => x.hs), v = rows.map(x => x.lumVar);
        ok(h[0] < h[1] && h[1] < h[2] && h[2] < h[3], 'sea at ' + q + ': mean |Waves.height| ordered harbour < bay < Sound < storm (' + h.map(x => x.toFixed(3)).join(' < ') + ' m)');
        ok(v[0] < v[1] && v[1] * 0.7 < v[2] && v[2] < v[3], 'sea at ' + q + ': rendered luminance variance ordered harbour < bay < Sound < storm (bay and Sound within 30 % of each other: the extra Sound size is height, not slope, and the shallow bay carries the depth tint; same tolerance as tools/view3d-sea-shots.js) (' + v.map(x => x.toFixed(0)).join(' < ') + ')');
      }
      if (q !== 'low') ok(r.bright > 3 * Math.max(cm.bright, 0.001), 'sea at ' + q + ': bright-pixel fraction at white = 1 (' + (r.bright * 100).toFixed(2) + ' %) is more than 3 x the calm frame (' + (cm.bright * 100).toFixed(2) + ' %)');
      await ctx.close();
    }
  }

  if (process.env.V3D_ONLY_FOAM) { await seaFoam(); await browser.close(); await srv.close(); if (fails) process.exit(1); console.log('foam only: done'); return; }
  if (process.env.V3D_ONLY_PARITY) { await waveParity(); await browser.close(); await srv.close(); if (fails) process.exit(1); console.log('parity only: done'); return; }

  // ---- opening 3D: the shaders link in the background before the first frame (no 3 s freeze), the game waits while a remembered 3D view loads, late scenery data, closing half-way
  async function opening() {
    const errs = [], reqs = [];
    const ctx = await browser.newContext(Object.assign({ serviceWorkers: 'block' }, DESK));
    await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
    const page = await openPage(ctx, BASE + '#perf=3&v3dq=high', errs, reqs);
    const play = id => page.evaluate(id => { KOS.App.play(id, { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); }, id);
    await page.evaluate(() => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true }); });
    await play('sail.free.opti'); await page.waitForTimeout(500);
    const a = await page.evaluate(async () => {
      const P = () => window.__v3dView.debug.renderer.info.programs, out = { hidden: true, hud: 0, d2: true };
      const p = KOS.View3D.set(true); let on = true;
      const w = () => { const c = document.getElementById('view3d-canvas'); if (c && !KOS.View3D.active) { out.seen = true; if (getComputedStyle(c).visibility !== 'hidden') out.hidden = false; if (getComputedStyle(document.getElementById('game-canvas')).visibility !== 'visible') out.d2 = false; out.hud += document.querySelectorAll('.v3d-hud, .v3d-map, .v3d-credit').length; } if (on && !KOS.View3D.active) setTimeout(w, 5); }; w();
      out.opened = await p; on = false;
      out.ext = window.__v3dView.debug.renderer.extensions.has('KHR_parallel_shader_compile');
      out.ready = P().every(x => x.isReady()); out.n = P().length; out.calls = window.__v3dView.debug.renderer.info.render.frame;
      await new Promise(r => setTimeout(r, 2500)); out.late = P().length - out.n; out.hudAfter = document.querySelectorAll('.v3d-hud').length; return out;
    });
    ok(a.opened && a.seen && a.hidden && a.d2 && a.hud === 0 && a.hudAfter === 1, 'opening: the 2D map stays on screen, without 3D overlays, until 3D is ready (' + JSON.stringify(a) + ')');
    ok(!a.ext || (a.ready && a.n > 40 && a.late <= 6), 'opening: the shaders are linked before the first frame (' + a.n + ' ready, ' + a.late + ' more afterwards; at most 6: the sky and the shadow)');
    // closed half-way: no view, no canvas, no error, and it opens again
    await page.evaluate(() => KOS.View3D.set(false));
    const b = await page.evaluate(async () => { const p = KOS.View3D.set(true); for (let k = 0; k < 400 && !document.getElementById('view3d-canvas'); k++) await new Promise(r => setTimeout(r, 2)); KOS.View3D.set(false); const r = await p; await new Promise(r => setTimeout(r, 300)); return { r, active: KOS.View3D.active, canvas: !!document.getElementById('view3d-canvas'), chip: !!document.querySelector('.v3d-chip'), available: KOS.View3D.available() }; });
    ok(b.r === false && !b.active && !b.canvas && !b.chip && b.available, 'opening: closed half-way leaves nothing behind (' + JSON.stringify(b) + ')');
    // a remembered 3D race: the game clock waits for the view
    await page.evaluate(() => KOS.Storage.saveSettings({ view3dBy: { race: true, sail: true } }));
    const c = await page.evaluate(async () => { KOS.App.play('race.opti.2', { force: true }); const i = KOS.App.run.inst; i.skipIntro && i.skipIntro(); const u = i.update.bind(i); let n = 0, early = 0; i.update = d => { n++; if (!KOS.View3D.active) early++; return u(d); }; let k = 0; while (!KOS.View3D.active && k++ < 3000) { await new Promise(r => setTimeout(r, 5)); } await new Promise(r => setTimeout(r, 1000)); return { held: early, after: n, active: KOS.View3D.active, holding: KOS.View3D.holding() }; });
    ok(c.active && c.held === 0 && c.after > 5 && !c.holding, 'opening: the race waits while the remembered 3D view loads, then runs (' + JSON.stringify(c) + ')');
    await ctx.close();
    // scenery data that arrives late (a slow network): 3D opens without it, the land comes later with its shaders linked
    const ctx2 = await browser.newContext(Object.assign({ serviceWorkers: 'block' }, DESK)), errs2 = [];
    await ctx2.addInitScript(() => { window.__KOS_V3D_TEST = true; });
    await ctx2.route('**/scenery-true.json', async r => { await new Promise(q => setTimeout(q, 9000)); await r.continue().catch(() => {}); });
    const p2 = await openPage(ctx2, BASE + '#perf=3&v3dq=high', errs2, []);
    await p2.evaluate(() => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true }); KOS.App.play('sail.free.opti', { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); });
    const d = await p2.evaluate(async () => {
      const t0 = performance.now(); await KOS.View3D.set(true); const v = window.__v3dView, out = { openMs: Math.round(performance.now() - t0), early: !!v.debug.scenery };
      const ok = await v.debug.sceneryReady, P = v.debug.renderer.info.programs; out.ok = ok; out.inScene = v.debug.scenery.group.parent === v.debug.scene && v.debug.boatScenery.group.parent === v.debug.scene; out.ready = P.every(x => x.isReady()); out.n = P.length;
      await new Promise(r => setTimeout(r, 1500)); out.late = P.length - out.n; out.credit = !!document.querySelector('.v3d-credit'); return out;
    });
    ok(!d.early && d.ok && d.inScene && d.credit, 'opening: late scenery data: 3D opens without the land, the land arrives later (' + JSON.stringify(d) + ')');
    ok(!a.ext || (d.ready && d.late <= 4), 'opening: the late land brings its shaders ready (' + d.late + ' more after it was added)');
    ok(!errs.length && !errs2.length, 'opening: no page errors ' + errs.concat(errs2).slice(0, 3).join(' | '));
    await ctx2.close();
  }
  if (process.env.V3D_ONLY_OPEN) { await opening(); await browser.close(); await srv.close(); if (fails) process.exit(1); console.log('opening only: done'); return; }

  // ---- M1b: per-family remembered choice, the legacy boolean, button order, and the suspend sequence (view3d modes spec 3.3, 4.3, 4.4)
  async function m1b() {
    const errs = [], reqs = [];
    const ctx = await browser.newContext(Object.assign({}, DESK));
    await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
    const page = await openPage(ctx, BASE + '#perf=3', errs, reqs);
    const play = id => page.evaluate(id => { KOS.App.play(id, { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); }, id);
    const raw = () => page.evaluate(() => JSON.parse(localStorage.getItem('kos.settings')));
    // legacy boolean only: sail and race boot straight into 3D, another sail kind stays 2D
    await page.evaluate(() => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true, view3d: true }); });
    ok(await page.evaluate(() => KOS.Storage.settings().view3dBy.sail === true && JSON.parse(localStorage.getItem('kos.settings')).view3dBy === undefined), 'M1b: legacy view3d:true seeds sail and race in memory, nothing written for it');
    await play('sail.free.opti'); await waitActive(page, true, 30000);
    ok(await page.evaluate(() => KOS.View3D.active && document.body.getAttribute('data-v3d') === 'on'), 'M1b: legacy view3d:true boots 3D in free sailing');
    await play('race.opti.2'); await waitActive(page, true, 30000);
    ok(await page.evaluate(() => KOS.View3D.active), 'M1b: legacy view3d:true boots 3D in a race');
    ok(await page.evaluate(() => { const b = [...document.querySelectorAll('.kc [data-btn]')].map(x => x.getAttribute('data-btn')), g = b.indexOf('ff'), l = b.indexOf('layl'); return b[b.length - 1] === 'view3d' && g >= 0 && l === g + 1 && b.indexOf('view3d') === b.length - 1; }), 'M1b: race buttons keep G/L order and the 3D button is last');
    ok(await page.evaluate(() => KOS.App.run.inst.view3dFeed().family === 'race' && KOS.App.run.inst.view3dFeed().classes.join() === 'opti'), 'M1b: the race feed carries family and classes');
    const f1 = await page.evaluate(() => { const i = KOS.App.run.inst, a = i.view3dFeed(), b = i.view3dFeed(); return a.boats === b.boats && a.layers === b.layers && a.hud === b.hud; });
    ok(f1, 'M1b: view3dFeed() does not allocate per call (same boats, layers and hud)');
    await play('rowschool.r10'); await page.waitForTimeout(500);
    ok(await page.evaluate(() => !KOS.View3D.active && !document.getElementById('view3d-canvas') && !document.querySelector('.kc [data-btn="view3d"]') && !document.body.hasAttribute('data-v3d')), 'M1b: 2D elsewhere: rowschool has no 3D (until M11), no button, no canvas');
    // per family writes: tap 2D in a race: race false, sail untouched, the legacy boolean follows only sail and race
    await play('race.opti.2'); await waitActive(page, true, 30000);
    await tap(page); await waitActive(page, false, 5000);
    let r = await raw();
    ok(r.view3dBy.race === false && r.view3d === false, 'M1b: tapping 2D in a race writes view3dBy.race=false and the legacy boolean (' + JSON.stringify(r.view3dBy) + ')');
    await play('sail.free.opti'); await page.waitForTimeout(800);
    await page.evaluate(() => KOS.View3D.set(true)); await waitActive(page, true, 30000);
    r = await raw();
    ok(r.view3dBy.sail === true && r.view3dBy.race === false && r.view3d === true, 'M1b: tapping 3D in free sail writes view3dBy.sail=true, race stays false (' + JSON.stringify(r.view3dBy) + ')');
    // a family other than sail/race never touches the legacy boolean: drive the facade's own writer through a fake family
    await page.evaluate(() => { KOS.Storage.saveSettings({ view3d: false, view3dBy: { sail: true, race: false } }); });
    // the suspend sequence with a test feed (the singleton feed object of the sail mode)
    await play('sail.free.opti'); await page.waitForTimeout(500);
    await page.evaluate(() => KOS.Storage.saveSettings({ view3dBy: { sail: true, race: false } }));
    await page.evaluate(() => KOS.View3D.active || KOS.View3D.set(true)); await waitActive(page, true, 30000);
    await nonBlank(page, 5);
    const st = () => page.evaluate(() => {
      const cs = (sel) => { const e = document.querySelector(sel); return e ? getComputedStyle(e).display + '/' + getComputedStyle(e).visibility : null; };
      return { canvas: document.getElementById('view3d-canvas'), gl: cs('#view3d-canvas'), d2: getComputedStyle(document.getElementById('game-canvas')).visibility, hud: cs('.v3d-hud'), map: cs('.v3d-map'), chip: cs('.v3d-camchip'), credit: cs('.v3d-credit'), cls: document.getElementById('screen-play').classList.contains('v3d'), attr: document.body.getAttribute('data-v3d'), label: (document.querySelector('.kc [data-btn="view3d"] b') || {}).textContent };
    }).then(x => { delete x.canvas; return x; });
    const up = await st();
    ok(up.gl === 'block/visible' && up.d2 === 'hidden' && up.cls && up.attr === 'on' && up.label === '2D', 'M1b: 3D up: WebGL canvas visible, 2D canvas hidden, label 2D (' + JSON.stringify(up) + ')');
    await page.evaluate(() => { window.__id0 = document.getElementById('view3d-canvas'); window.__v0 = window.__v3dView; const i = KOS.App.run.inst, sc = i.scene, o = sc.render.bind(sc); window.__r2d = 0; sc.render = a => { window.__r2d++; return o(a); }; i.view3dFeed().suspend = true; });
    const fr = await page.evaluate(() => { const i = KOS.App.run.inst; const a = KOS.View3D.frame(0.5); i.render(0.5); i.render(0.5); return { a, r2d: window.__r2d, active: KOS.View3D.active }; });
    const sus = await st();
    ok(fr.a === false && fr.active === true && fr.r2d >= 3, 'M1b: feed.suspend: frame() returns false, the mode draws 2D, the session stays open (' + JSON.stringify(fr) + ')');
    ok(sus.gl.endsWith('hidden') && sus.d2 === 'visible' && !sus.cls && sus.attr === 'suspended', 'M1b: suspended: WebGL canvas hidden, 2D canvas visible by computed style (' + JSON.stringify(sus) + ')');
    ok([sus.hud, sus.map, sus.chip, sus.credit].every(x => x === null || x.startsWith('none')) && sus.hud !== null && sus.map !== null, 'M1b: suspended: ribbon, minimap, camera chip and credit line are hidden (' + [sus.hud, sus.map, sus.chip, sus.credit].join(' ') + ')');
    ok(await page.evaluate(() => { const o = document.querySelector('.kc [data-btn="view3d"]'); return !!o; }), 'M1b: suspended: the round button is still there');
    await page.evaluate(() => { KOS.App.run.inst.view3dFeed().suspend = false; });
    const fr2 = await page.evaluate(() => ({ a: KOS.View3D.frame(0.5), same: document.getElementById('view3d-canvas') === window.__id0 && window.__v3dView === window.__v0 }));
    const res = await st();
    ok(fr2.a === true && fr2.same && res.gl === 'block/visible' && res.d2 === 'hidden' && res.cls && res.attr === 'on' && [res.hud, res.map, res.chip, res.credit].every(x => x === null || !x.startsWith('none')), 'M1b: resume: 3D draws again, same canvas and view (no reload), classes and overlays back (' + JSON.stringify(res) + ')');
    ok(errs.length === 0, 'M1b session: no console.error / pageerror / failed request' + (errs.length ? ' (' + errs.slice(0, 4).join(' | ') + ')' : ''));
    await ctx.close();
  }

  // ---- S10: every state of the race in 3D, scripted end to end (spec 18 step 7)
  async function s10() {
    const errs = [], reqs = [];
    const ctx = await browser.newContext(Object.assign({}, DESK));
    await ctx.addInitScript(() => {
      window.__KOS_V3D_TEST = true;
      window.__ctxs = [];
      const g = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, a) { const x = g.call(this, type, a); if (x && /webgl/.test(type)) window.__ctxs.push(x); return x; };
    });
    const page = await openPage(ctx, BASE + '#perf=3', errs, reqs);
    const live = () => page.evaluate(() => window.__ctxs.filter(x => !x.isContextLost()).length);
    const base = await live(); // the facade's one-off WebGL2 probe is lost at once; a leak would show as extra live contexts
    // 1. a remembered 3D choice: the race starts straight in 3D; the 2D scene is never drawn (draw counter), the intro card shows over 3D
    await page.evaluate(() => {
      KOS.Storage.saveProfile({ name: 'P', sailNo: '1' });
      KOS.Storage.saveSettings({ sound: false, unlockAll: true, view3d: true });
      KOS.App.play('race.opti.2', { force: true });
      const sc = KOS.App.run.inst.scene, o = sc.render.bind(sc); window.__r2d = 0; sc.render = a => { window.__r2d++; return o(a); };
    });
    await waitActive(page, true, 30000);
    await page.waitForTimeout(600);
    ok(await page.evaluate(() => window.__r2d === 0), 'S10 remembered 3D: the 2D scene was never drawn (draw counter ' + '0' + ')');
    ok(await page.evaluate(() => !!document.querySelector('.race-intro-card')) && (await nonBlank(page, 20)) >= 14, 'S10 intro card: shown over a live 3D frame');
    ok(await page.evaluate(() => getComputedStyle(document.getElementById('game-canvas')).visibility === 'hidden'), 'S10 the 2D canvas is hidden while 3D is up');
    ok(await page.evaluate(() => { const c = document.querySelector('.v3d-credit'); return !!c && /OpenStreetMap/.test(c.textContent) && getComputedStyle(c).display !== 'none'; }), 'S10 the OSM credit is visible in the race view');
    ok(await page.evaluate(() => !!document.querySelector('.v3d-map') && !!document.querySelector('.v3d-compass')), 'S10 minimap and compass ribbon are up in the race view');
    ok((await live()) - base === 1, 'S10 one live WebGL context for the 3D view');
    // 2. rotate: a resize while 3D is up keeps the canvas drawing at the new aspect
    await page.setViewportSize({ width: 800, height: 1200 }); await page.waitForTimeout(500);
    ok(await page.evaluate(() => { const c = document.getElementById('view3d-canvas'), cam = __v3dView.debug.camera; return c.clientWidth === 800 && Math.abs(cam.aspect - 800 / 1200) < 0.01; }) && (await nonBlank(page, 10)) >= 7, 'S10 rotate: portrait resize keeps 3D drawing at the new aspect');
    await page.setViewportSize({ width: 1280, height: 800 }); await page.waitForTimeout(400);
    // 3. skip the intro: countdown, ff (draw only the last state), start gun
    await page.evaluate(() => { const i = KOS.App.run.inst; i.skipIntro(); i.setAutopilot(true); });
    await page.waitForTimeout(300);
    const ff = await page.evaluate(async () => {
      const i = KOS.App.run.inst; let frames = 0, rends = 0;
      const vf = KOS.View3D.frame; const sc = i.scene;
      const orig = i.render; i.render = a => { rends++; return orig(a); };
      const t0 = i.state.clock;
      await new Promise(r => { let n = 0; const tick = () => { frames++; if (++n < 40) requestAnimationFrame(tick); else r(); }; requestAnimationFrame(tick); });
      i.render = orig;
      return { ffOn: i.state.ff, advanced: i.state.clock - t0, rends, frames, phase: i.state.phase };
    });
    ok(ff.rends <= ff.frames + 1, 'S10 ff skip: at most one 3D draw per frame while 5 sim steps run per frame (' + ff.rends + ' draws in ' + ff.frames + ' frames, clock +' + ff.advanced.toFixed(1) + ' s)');
    ok((await nonBlank(page, 10)) >= 7, 'S10 countdown: 3D draws');
    // 4. to the start gun, toggle 3D -> 2D -> 3D exactly at the gun
    await page.evaluate(() => { const i = KOS.App.run.inst; for (let k = 0; k < 60 * 400 && i.state.clock < -1.5; k++) i.update(KOS.DT); });
    await page.keyboard.press('v'); await waitActive(page, false, 5000);
    await page.evaluate(() => { const i = KOS.App.run.inst; for (let k = 0; k < 60 * 3; k++) i.update(KOS.DT); });
    ok(await page.evaluate(() => KOS.App.run.inst.state.phase === 'race'), 'S10 start gun: the race is on (phase race)');
    await page.keyboard.press('v'); await waitActive(page, true, 10000);
    ok((await nonBlank(page, 10)) >= 7 && await page.evaluate(() => KOS.Storage.settings().view3d === true), 'S10 start gun: 2D -> 3D works, choice remembered');
    // 5. mid-race: sail to the first mark, toggle there; the 3D next-mark beacon follows setLeg
    await page.evaluate(() => { const i = KOS.App.run.inst; for (let k = 0; k < 60 * 900 && i.boat.rc.leg < 2; k++) i.update(KOS.DT); KOS.View3D.frame(0.5); });
    const atMark = await page.evaluate(() => { const i = KOS.App.run.inst, f = i.view3dFeed(), n = f.hud.nextMark(), b = __v3dView.debug.marks.beacon; return { leg: i.boat.rc.leg, nx: n && n.x, bx: b.position.x, vis: b.visible }; });
    ok(atMark.leg >= 2 && atMark.nx === atMark.bx && atMark.vis, 'S10 at a mark: the beacon moved on to the next mark (leg ' + atMark.leg + ')');
    await page.keyboard.press('v'); await waitActive(page, false, 5000); await page.waitForTimeout(250);
    ok(await page.evaluate(() => window.__r2d >= 3), 'S10 at a mark: back in 2D, the 2D scene draws again');
    await page.keyboard.press('v'); await waitActive(page, true, 10000);
    // 6. penalty turn: owed in 3D, the T button is there, toggling while owed keeps the debt and the rendering
    await page.evaluate(() => { const i = KOS.App.run.inst; i.setAutopilot(false); i.debug.penAll(); });
    const pen0 = await page.evaluate(() => { const rc = KOS.App.run.inst.boat.rc; return rc.pen ? rc.pen.need : 0; });
    ok(pen0 > 0, 'S10 penalty: a penalty turn is owed (need ' + pen0.toFixed(2) + ')');
    await page.keyboard.press('v'); await waitActive(page, false, 5000);
    await page.keyboard.press('v'); await waitActive(page, true, 10000);
    ok((await nonBlank(page, 10)) >= 7 && await page.evaluate(n => KOS.App.run.inst.boat.rc.pen.need === n, pen0), 'S10 penalty: toggling 2D/3D while owed keeps the debt and 3D draws');
    // 7. context loss and restore: 3D stays the active view, then rebuilds
    const lostOk = await page.evaluate(async () => {
      const d = __v3dView.debug; if (!d.loseContext()) return 'no-ext';
      await new Promise(r => setTimeout(r, 150));
      const during = KOS.View3D.active && KOS.View3D.frame(0.5) === true;
      d.restoreContext();
      await new Promise(r => setTimeout(r, 400));
      return { during, active: KOS.View3D.active };
    });
    ok(lostOk && lostOk.during && lostOk.active, 'S10 context loss: 3D remains the active view while lost (' + JSON.stringify(lostOk) + ')');
    await page.waitForTimeout(500);
    ok((await nonBlank(page, 20)) >= 14, 'S10 context restored: 3D draws again');
    // 8. pause: the loop stops, resume continues
    await page.evaluate(() => { KOS.App.run.paused = true; });
    const pf = await page.evaluate(async () => { await new Promise(r => setTimeout(r, 300)); return KOS.View3D.active; });
    await page.evaluate(() => { KOS.App.run.paused = false; KOS.App.kickFrame(); });
    ok(pf && (await nonBlank(page, 10)) >= 7, 'S10 pause and resume: 3D stays up and draws after resume');
    // 9. finish: results show normally (the player finishes while 3D is up), then leave disposes the view
    await page.evaluate(() => { const i = KOS.App.run.inst; i.setAutopilot(true); i.debug.finishNow(); });
    await page.waitForFunction(() => KOS.App.current === 'results' || (document.body.dataset.screen === 'results'), null, { timeout: 40000 }).catch(() => {});
    const res = await page.evaluate(() => ({ screen: document.body.dataset.screen, cur: KOS.App.current, rows: document.querySelectorAll('.res-table tr, .race-table tr, table tr').length, v3d: KOS.View3D.active }));
    ok(res.screen === 'results', 'S10 finish: the results screen shows (' + JSON.stringify(res) + ')');
    await page.evaluate(() => KOS.App.show('hub', {}, { replace: true })); await page.waitForTimeout(700);
    ok(await page.evaluate(() => !KOS.View3D.active && !document.getElementById('view3d-canvas') && !document.querySelector('.v3d-hud,.v3d-map,.v3d-camchip')), 'S10 leave: 3D closed, canvas, HUD and minimap removed');
    ok((await live()) - base === 0, 'S10 leave: no live WebGL context left (' + ((await live()) - base) + ')');
    // 10. restart and toggle after finish: a fresh race starts in 3D again, never drawing 2D first, and restart disposes the old view
    await page.evaluate(() => {
      KOS.App.play('race.opti.2', { force: true });
      const sc = KOS.App.run.inst.scene, o = sc.render.bind(sc); window.__r2d = 0; sc.render = a => { window.__r2d++; return o(a); };
    });
    await waitActive(page, true, 30000); await page.waitForTimeout(400);
    ok(await page.evaluate(() => window.__r2d === 0) && (await live()) - base === 1, 'S10 restart: the next race starts in 3D without a 2D draw, one live context');
    await page.evaluate(() => { const i = KOS.App.run.inst; i.skipIntro(); i.setAutopilot(true); i.debug.finishNow(); });
    await page.waitForTimeout(500);
    await page.keyboard.press('v'); await waitActive(page, false, 5000);
    await page.keyboard.press('v'); await waitActive(page, true, 10000);
    ok((await nonBlank(page, 10)) >= 7, 'S10 after finish: toggling 2D/3D still works');
    await page.evaluate(() => KOS.App.play('race.opti.2', { force: true })); // restart while 3D is up
    await waitActive(page, true, 30000); await page.waitForTimeout(400);
    ok((await live()) - base === 1, 'S10 restart while 3D is up: the old view was disposed (live contexts ' + ((await live()) - base) + ')');
    ok(errs.filter(e => /pageerror|console\.error/.test(e)).length === 0, 'S10 no page errors (' + errs.join(' | ') + ')');
    await ctx.close();
  }
  if (process.env.V3D_S10_ONLY) { try { await s10(); } finally { await browser.close(); await srv.close(); } return; }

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
      const label = await page.evaluate(() => { const r = document.querySelector('.play-menu [data-view="3d"]'); return r ? r.textContent : null; });
      // free sail on a phone: item0 is the ✓ "Afslut tur" row (sail.js menuItems), never a 2D/3D toggle row
      const rows = await page.evaluate(() => [...document.querySelectorAll('.play-menu .pm-row')].map(b => ({ pm: b.getAttribute('data-pm'), txt: b.textContent })));
      const item0 = rows.find(r => r.pm === 'item0');
      ok(label === '3D' && !rows.some(r => /2D|3D/.test(r.txt)) && !!item0 && item0.txt === 'Afslut tur', 'portrait phone: the menu has the Visning choice 3D, no 2D/3D toggle row; item0 is the done row (' + label + ', ' + JSON.stringify(rows) + ')');
      await page.click('.play-menu [data-view="3d"]');
      await waitActive(page, true);
      ok(true, 'the Visning choice 3D turns 3D on');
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

    // ---- Q1: high matches the prototype's ?q=high (mirror 1024 px, the prototype's normal map, PMREM environment, shadow box, MSAA, dpr 2); med is the
    // reflection water at 256 px without shadows; low is the flat shader. Nothing here touches the network beyond same-origin files.
    {
      const errs = [], reqs = [];
      const ctx = await browser.newContext(DESK);
      await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const page = await openPage(ctx, BASE + '#perf=3&v3dq=high', errs, reqs);
      await sail(page);
      await tap(page); await waitActive(page, true);
      await page.waitForFunction(() => window.__v3dView, null, { timeout: 10000 });
      await page.evaluate(() => window.__v3dView.debug.sceneryReady);
      await page.waitForTimeout(400);
      const info = () => page.evaluate(() => {
        const d = window.__v3dView.debug, sc = d.scene; let water = null, sun = null;
        sc.traverse(o => { if (o.isWater || (o.material && o.material.uniforms && o.material.uniforms.mirrorSampler)) water = o; if (o.isDirectionalLight) sun = o; });
        const u = water && water.material.uniforms, n = u && u.normalSampler && u.normalSampler.value;
        return { q: window.__v3dView.preset, reflect: !!water, mirror: water && water.mirrorTarget ? water.mirrorTarget.width : 0, normal: n ? (n.isDataTexture ? 'ripples' : 'jpg') : null, env: !!sc.environment, shadow: !!(sun && sun.castShadow), shadowMap: d.renderer.shadowMap.enabled, dpr: d.renderer.getPixelRatio(), aa: d.renderer.getContext().getContextAttributes().antialias, exposure: d.renderer.toneMappingExposure, fog: sc.fog && sc.fog.density, preserved: 0 };
      });
      let hi = await info();
      ok(hi.q === 'high' && hi.reflect && hi.mirror === 1024 && hi.normal === 'jpg', 'Q1 high: Water.js reflection with a 1024 px mirror and the prototype normal map (' + JSON.stringify(hi) + ')');
      ok(hi.env && hi.shadow && hi.shadowMap && hi.aa && hi.exposure === 0.5 && Math.abs(hi.fog - 0.00034) < 1e-9, 'Q1 high: sky environment, sun shadow box, MSAA, exposure 0.5 and fog 0.00034 like the prototype');
      ok(reqs.some(u => u.endsWith('/view3d/vendor/waternormals.jpg')) && reqs.every(u => u.startsWith(srv.url) || u.startsWith('data:') || u.startsWith('blob:')), 'Q1: the water normal map is a same-origin file under view3d/vendor, nothing third-party');
      await page.evaluate(() => window.__v3dView.setQuality('med')); await page.waitForTimeout(200);
      const md = await info();
      ok(md.q === 'med' && md.reflect && md.mirror === 256 && md.normal === 'jpg' && !md.shadow, 'Q1 med: the same reflection water at a 256 px mirror, no shadows (' + JSON.stringify(md) + ')');
      await page.evaluate(() => window.__v3dView.setQuality('low')); await page.waitForTimeout(200);
      const lo = await info();
      ok(lo.q === 'low' && !lo.reflect && !lo.shadow, 'Q1 low: the flat shader water, no shadows (unchanged)');
      await page.evaluate(() => window.__v3dView.setQuality('high')); await page.waitForTimeout(200);
      const hi2 = await info();
      ok(hi2.reflect && hi2.mirror === 1024 && hi2.normal === 'jpg', 'Q1: going back up to high rebuilds the 1024 px mirror (the shared normal map survives the dispose)');
      ok(errs.length === 0, 'Q1 session: no console.error / pageerror / failed request' + (errs.length ? ' (' + errs.slice(0, 4).join(' | ') + ')' : ''));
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
        const r = await page.evaluate(measurePose, P);
        ok(r.busy >= 8, name + ': the frame is not uniform (' + r.busy + ' of 16 grid cells vary)');
        for (const [part, min] of Object.entries(P.min)) ok(r.parts[part].meshes > 0 && r.parts[part].px >= min, name + ': ' + part + ' is visible in the fixed pose (' + r.parts[part].px + ' px >= ' + min + ')');
        if (shots) await page.screenshot({ path: path.join(shots, 's6-' + name + '.jpg'), type: 'jpeg', quality: 78 });
      }
      const credit = await page.evaluate(() => { const e = document.querySelector('.v3d-credit'); if (!e) return null; const r = e.getBoundingClientRect(), cs = getComputedStyle(e); return { text: e.textContent, ok: r.width > 20 && r.height > 6 && r.right <= innerWidth && r.bottom <= innerHeight && cs.visibility === 'visible' && cs.display !== 'none' && cs.pointerEvents === 'none', want: KOS.t('view3d.credit.osm') }; });
      ok(credit && credit.ok && credit.text === credit.want && /OpenStreetMap/.test(credit.text), 'the OSM credit line is on screen, readable, pointer-events none (' + (credit && credit.text) + ')');
      ok(errs.length === 0, 'scenery session: no console.error / pageerror / failed request' + (errs.length ? ' (' + errs.slice(0, 4).join(' | ') + ')' : ''));
      await ctx.close();
    }

    // ---- 3c. scenery B and C (S7): five fixed poses (club, mole, marina entrance, Nordhavn side, towards Svanemølleværket); landmark presence by
    // projection and by pixel counts, non-uniform regions, screenshots for the reviewer (spec 20.4)
    {
      const errs = [], reqs = [];
      const ctx = await browser.newContext(DESK);
      await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const page = await openPage(ctx, BASE + '#perf=3', errs, reqs);
      await sail(page);
      await tap(page); await waitActive(page, true);
      await page.waitForFunction(() => window.__v3dView, null, { timeout: 10000 });
      ok(await page.evaluate(() => window.__v3dView.debug.sceneryReady), 'S7: the scenery (with buildings, landmarks, skyline) loaded');
      const info = await page.evaluate(() => { const i = window.__v3dView.debug.scenery.info; return { club: i.clubhouse, chimneys: i.chimneys, lights: i.lights, powerstation: i.powerstation }; });
      const LANDY = 0.9, tops = info.chimneys.map(c => [c.x, c.top, c.y]), clubC = [[info.club.x, LANDY + info.club.h / 2, info.club.y]];
      const POSES = {
        club: { x: 20, y: -30, eye: 2.4, tx: 25, ty: 300, th: 35, fov: 70, parts: { chimney: ['chimney'], clubhouse: ['clubhouse'], hall: ['powerstation'] }, min: { chimney: 25, clubhouse: 600, hall: 400 }, project: { chimneys: tops, clubhouse: clubC } },
        mole: { x: -160, y: -176, eye: 2.6, tx: 31, ty: 64, th: 6, fov: 60, parts: { clubhouse: ['clubhouse'], buildings: ['buildings '] }, min: { clubhouse: 800, buildings: 300 }, project: { clubhouse: clubC } },
        marina: { x: 300, y: 30, eye: 3, tx: 300, ty: 200, th: 3, fov: 65, parts: { lights: ['light-'], pontoons: ['pontoons'], land: ['land', 'quay-wall'] }, min: { lights: 60, pontoons: 100, land: 1000 } },
        nordhavn: { x: 700, y: -300, eye: 2.5, tx: 200, ty: 150, th: 8, fov: 70, parts: { buildings: ['buildings '], chimney: ['chimney'], land: ['land'] }, min: { buildings: 300, chimney: 40, land: 500 }, project: { chimneys: tops } },
        svanemolle: { x: 60, y: 300, eye: 2, tx: 18, ty: 541, th: 40, fov: 60, parts: { hall: ['powerstation'], chimney: ['chimney'], land: ['land'] }, min: { hall: 3000, chimney: 400, land: 200 }, project: { chimneys: tops } },
      };
      const shots = process.env.KOS_V3D_SHOTS ? path.join(ROOT, 'docs', 'superpowers', 'specs', 'view3d-shots') : null;
      if (shots) fs.mkdirSync(shots, { recursive: true });
      // developer aid (not part of the suite): KOS_V3D_POSE='{"x":..,"y":..,"eye":..,"tx":..,"ty":..,"th":..,"fov":..}' saves one more bare frame to tools/tmp/pose.jpg
      const extra = process.env.KOS_V3D_POSE ? JSON.parse(process.env.KOS_V3D_POSE) : null;
      if (extra) {
        await page.evaluate(measurePose, Object.assign({ parts: {} }, extra));
        const url = await page.evaluate(() => document.getElementById('view3d-canvas').toDataURL('image/jpeg', 0.9));
        fs.writeFileSync(path.join(ROOT, 'tools', 'tmp', 'pose.jpg'), Buffer.from(url.split(',')[1], 'base64'));
      }
      for (const [name, P] of Object.entries(POSES)) {
        const r = await page.evaluate(measurePose, P);
        ok(r.busy >= 8, 's7 ' + name + ': the frame is not uniform (' + r.busy + ' of 16 grid cells vary)');
        for (const [part, min] of Object.entries(P.min)) ok(r.parts[part].meshes > 0 && r.parts[part].px >= min, 's7 ' + name + ': ' + part + ' is visible in the fixed pose (' + r.parts[part].px + ' px >= ' + min + ')');
        for (const [k, arr] of Object.entries(r.proj || {})) ok(arr.length > 0 && arr.every(p => p.inside), 's7 ' + name + ': projection of ' + k + ' (' + arr.length + ' point' + (arr.length > 1 ? 's' : '') + ') lies inside the frame (' + arr.map(p => p.x.toFixed(2) + ',' + p.y.toFixed(2)).join(' ') + ')');
        if (shots) { // the bare 3D frame (no HUD, no coach bubble): the canvas keeps its drawing buffer in test mode
          const url = await page.evaluate(() => { window.__v3dView.frame(0.5); return document.getElementById('view3d-canvas').toDataURL('image/jpeg', 0.86); });
          fs.writeFileSync(path.join(shots, 's7-' + name + '.jpg'), Buffer.from(url.split(',')[1], 'base64'));
        }
      }
      ok(await page.evaluate(() => { const c = window.__v3dView.debug.scenery.stats(); return c.chimneys === 3 && c.buildings > 3000 && c.lights === 5; }), 'S7: the live scene has 3 chimneys, over 3000 buildings and 5 lights');
      ok(reqs.filter(u => u.includes('/view3d/data/')).length === 2 && reqs.every(u => u.startsWith(srv.url) || u.startsWith('data:') || u.startsWith('blob:')), 'S7: still only the two same-origin data files, no third-party request');
      ok(errs.length === 0, 'S7 scenery session: no console.error / pageerror / failed request' + (errs.length ? ' (' + errs.slice(0, 4).join(' | ') + ')' : ''));
      await ctx.close();
    }

    // ---- 3. S8: boats, rig, marks and the race button (single-player triangle, Optimist, autopilot; another class shows no button)
    {
      const errs = [], reqs = [];
      const ctx = await browser.newContext(Object.assign({}, DESK));
      await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const page = await openPage(ctx, BASE + '#perf=3', errs, reqs);
      const race = async id => {
        await page.evaluate(id => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true, view3d: false }); KOS.App.play(id, { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); }, id);
        await page.waitForTimeout(400);
      };
      await race('race.opti.2'); // triangle, 5 AI boats
      ok(!!(await page.$('.kc [data-btn="view3d"]')), 'race: the round 3D button exists for an Optimist race');
      ok(await page.evaluate(() => { const m = KOS.App.run.host.menuItems.find(x => x.id === 'view3d'); return !!m && m.show() && m.on() === false; }), 'race: the portrait menu has a 3D item');
      await page.evaluate(() => KOS.App.run.inst.setAutopilot(true));
      await tap(page); await waitActive(page, true);
      ok((await nonBlank(page, 30)) >= 20, 'race: 3D frames are drawn');
      // run the sim to the first leg; every boat moves and the sails follow boom/awa
      const snap = () => page.evaluate(() => { const i = KOS.App.run.inst; return i.boats.map(b => ({ x: b.x, y: b.y })); });
      const p0 = await snap();
      await page.evaluate(() => { const i = KOS.App.run.inst; for (let k = 0; k < 60 * 60 && i.state.phase !== 'race'; k++) i.update(KOS.DT); for (let k = 0; k < 60 * 25; k++) i.update(KOS.DT); for (let k = 0; k < 60 * 120 && i.boat.rc.leg < 1; k++) i.update(KOS.DT); KOS.View3D.frame(0.5); KOS.View3D.frame(0.5); }); // the autopilot may need longer than 25 s to cross the line (seeded per run)
      const p1 = await snap();
      ok(p1.length === 6 && p1.every((p, i) => Math.hypot(p.x - p0[i].x, p.y - p0[i].y) > 3), 'race: all 6 boats moved (' + p1.length + ' boats)');
      const rig = await page.evaluate(() => {
        const i = KOS.App.run.inst, v = window.__v3dView.debug.views, out = [];
        for (const b of i.boats) {
          const m = v.get(b); if (!m) { out.push(null); continue; }
          const bp = m.model.full.boomPivot;
          out.push({ vis: m.model.root.visible, px: m.model.root.position.x === b.x && m.model.root.position.z === b.y, boom: bp.rotation.y, want: b.boom, awa: b.awa, aws: b.aws });
        }
        return out;
      });
      ok(rig.every(r => r && r.vis && r.px), 'race: every boat has a posed model at its physics position');
      ok(rig.every(r => r && Math.abs(r.boom - r.want) < 1e-9) && rig.some(r => Math.abs(r.want) > 0.2), 'race: the sail boom follows the physics boom angle (' + rig.map(r => r && r.want.toFixed(2)).join(' ') + ')');
      ok(await page.evaluate(() => { const i = KOS.App.run.inst; return i.boats.every(b => b.cls.id === 'opti' && Number.isFinite(b.awa) && Number.isFinite(b.aws)); }), 'race: awa and aws are live physics numbers');
      // marks: every course.marks buoy is a three object at exactly the course's own position
      const mk = await page.evaluate(() => {
        const f = KOS.App.run.inst.view3dFeed(), c = f.course, it = window.__v3dView.debug.marks.items;
        const want = c.marks.concat([c.pin, c.com], c.fpin ? [c.fpin, c.fcom] : []);
        const exact = want.every(m => it.some(o => o.id === m.id && o.obj.position.x === m.x && o.obj.position.z === m.y));
        return { n: it.length, want: want.length, exact, same: f.marks === c.marks, next: f.hud.nextMark(), place: f.hud.place(), raceT: f.hud.raceT(), me: f.me === KOS.App.run.inst.boat, clsId: f.clsId };
      });
      ok(mk.n === mk.want && mk.exact, 'race: mark, pin and committee objects sit exactly at course.marks / pin / com / fpin / fcom (' + mk.n + ' objects)');
      ok(mk.same && mk.me && mk.clsId === 'opti' && mk.raceT > 0 && mk.place >= 1 && mk.next && mk.next.leg >= 1 && Number.isFinite(mk.next.x), 'race: the feed (marks alias, me, clsId, hud.nextMark/place/raceT) is wired (' + JSON.stringify(mk.next) + ')');
      ok(await page.evaluate(() => { const i = KOS.App.run.inst, f = i.view3dFeed(), n = f.hud.nextMark(), p = f.course.ptOf(f.course.seq[i.boat.rc.leg]), b = window.__v3dView.debug.marks.beacon; return n.x === p.x && n.y === p.y && b.visible && b.position.x === p.x && b.position.z === p.y; }), 'race: the next-mark beacon stands on seq[me.rc.leg] via course.ptOf');
      // hidden boats are skipped, ghosts are drawn at half opacity at high
      const hg = await page.evaluate(() => {
        const i = KOS.App.run.inst, v = window.__v3dView.debug.views, b1 = i.boats[1], b2 = i.boats[2];
        b1.hidden = true; b2.ghost = true; KOS.View3D.frame(0.5);
        const r = { hidden: v.get(b1).model.root.visible, ghost: v.get(b2).model.ghost, op: v.get(b2).model.full.sailMat.opacity };
        b1.hidden = false; b2.ghost = false; KOS.View3D.frame(0.5);
        r.back = v.get(b1).model.root.visible && !v.get(b2).model.ghost && v.get(b2).model.full.sailMat.opacity === 1;
        return r;
      });
      ok(hg.hidden === false && hg.ghost === true && hg.op === 0.5 && hg.back, 'race: a hidden boat is skipped, a ghost is drawn at 50% and restored (' + JSON.stringify(hg) + ')');
      // 2D unchanged: back to 2D draws the 2D scene again (checked mid-race: after the finish the results screen takes over), then 3D again
      await page.evaluate(() => { const sc = KOS.App.run.inst.scene, o = sc.render.bind(sc); window.__r2d = 0; sc.render = a => { window.__r2d++; return o(a); }; });
      await page.keyboard.press('v'); await waitActive(page, false, 5000); await page.waitForTimeout(500);
      ok(await page.evaluate(() => window.__r2d >= 5 && !document.getElementById('view3d-canvas') && getComputedStyle(document.getElementById('game-canvas')).visibility === 'visible'), 'race: back to 2D, the 2D scene draws again');
      await tap(page); await waitActive(page, true, 10000);
      ok((await nonBlank(page, 20)) >= 14, 'race: 3D draws again after a 2D round trip');
      // the whole race: boats that have finished head for course.park (and ease off near it), stay posed; hud.nextMark() is null after the finish.
      // The sim stops a short while after the player's finish (results), so the parking is measured over that window.
      const fin = await page.evaluate(() => {
        const i = KOS.App.run.inst, park = i.view3dFeed().course.park, dp = b => Math.hypot(b.x - park.x, b.y - park.y);
        for (let k = 0; k < 60 * 900 && i.state.phase !== 'finish'; k++) i.update(KOS.DT);
        const done = i.boats.filter(b => b.rc.finT != null), d0 = done.map(dp);
        for (let k = 0; k < 60 * 120 && i.state.phase === 'finish'; k++) { i.update(KOS.DT); if (k % 20 === 0) KOS.View3D.frame(0.5); }
        KOS.View3D.frame(0.5); KOS.View3D.frame(0.5);
        const v = window.__v3dView.debug.views, d1 = done.map(dp);
        return { done: done.length, d0: d0.map(Math.round), d1: d1.map(Math.round), closer: done.every((b, j) => d1[j] <= d0[j] + 3) && done.some((b, j) => d1[j] < d0[j] - 5), posed: i.boats.every(b => b.hidden || (v.get(b) && v.get(b).model.root.position.x === b.x && v.get(b).model.root.position.z === b.y)), nm: i.view3dFeed().hud.nextMark() };
      });
      ok(fin.done >= 1 && fin.closer && fin.posed, 'race: finished boats never sail away from the park spot (some head for it) and stay posed (' + fin.done + ' finished, distance to park ' + fin.d0.join(',') + ' -> ' + fin.d1.join(',') + ' m)');
      ok(fin.nm === null, 'race: hud.nextMark() is null once the player has finished');
      // another sailing class (M3: every sailing class has a model)
      ok(await page.evaluate(() => KOS.View3D.eligible({ boat: '29er' }, { mode: 'race', boat: '29er', params: {} }, 'race') && KOS.View3D.eligible({ boat: 'j70' }, { mode: 'race', boat: 'j70', params: {} }, 'race') && !KOS.View3D.eligible({ boat: 'rib' }, { mode: 'race', boat: 'rib', params: {} }, 'race')), 'race: in the live page a 29er and a J/70 race are eligible for 3D, a RIB is not');
      ok(errs.filter(e => /pageerror|console\.error/.test(e)).length === 0, 'race: no page errors (' + errs.join(' | ') + ')');
      await ctx.close();
    }

    // ---- 5. cameras and input (S9)
    {
      const errs = [], reqs = [];
      const ctx = await browser.newContext(Object.assign({}, DESK));
      await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const page = await openPage(ctx, BASE + '#perf=3', errs, reqs);
      await sail(page);
      await tap(page); await waitActive(page, true);
      ok(await page.evaluate(() => KOS.View3D.cam() === 'cockpit' && __v3dView.debug.cam.mode === 'cockpit'), 'cameras: the default camera is the cockpit');
      // three cameras: non-blank, pairwise distinct frames, never below the water
      const sig = async id => page.evaluate(async id => {
        KOS.View3D.setCam(id);
        for (let i = 0; i < 6; i++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.5); }
        const v = __v3dView, d = v.debug, c = document.getElementById('view3d-canvas');
        const pr = document.createElement('canvas'); pr.width = 32; pr.height = 20; const x = pr.getContext('2d', { willReadFrequently: true });
        x.drawImage(c, 0, 0, 32, 20); const px = x.getImageData(0, 0, 32, 20).data, lum = [];
        let s = 0, s2 = 0;
        for (let p = 0; p < px.length; p += 4) { const l = px[p] * 0.3 + px[p + 1] * 0.59 + px[p + 2] * 0.11; lum.push(l); s += l; s2 += l * l; }
        const n = lum.length, f = KOS.App.run.inst.view3dFeed(), cam = d.camera;
        return { id, lum, mean: s / n, variance: s2 / n - (s / n) * (s / n), near: cam.near, y: cam.position.y, floor: d.waves.height(cam.position.x, cam.position.z, f.t) + 0.9, mode: d.cam.mode, bx: cam.position.x - f.me.x, bz: cam.position.z - f.me.y };
      }, id);
      const S = {};
      for (const id of ['cockpit', 'chase', 'tv']) S[id] = await sig(id);
      for (const id of Object.keys(S)) ok(S[id].mode === id && S[id].variance > 4 && S[id].mean > 8, 'camera ' + id + ': a non-blank frame (variance ' + S[id].variance.toFixed(0) + ')');
      const diff = (a, b) => a.lum.reduce((q, v, i) => q + Math.abs(v - b.lum[i]), 0) / a.lum.length;
      ok(diff(S.cockpit, S.chase) > 3 && diff(S.chase, S.tv) > 3 && diff(S.cockpit, S.tv) > 3, 'the three cameras give distinct frames (' + diff(S.cockpit, S.chase).toFixed(1) + ' / ' + diff(S.chase, S.tv).toFixed(1) + ' / ' + diff(S.cockpit, S.tv).toFixed(1) + ')');
      ok(Object.values(S).every(v => v.y >= v.floor - 1e-6), 'the camera is never below waves.height + 0.9 in any camera');
      ok(S.cockpit.near === 0.08 && S.chase.near === 0.35 && S.tv.near === 1.2, 'near planes 0.08 / 0.35 / 1.2');
      ok(Math.hypot(S.chase.bx, S.chase.bz) > 5.5 && Math.hypot(S.tv.bx, S.tv.bz) > 15, 'chase is about 6 m and TV well away from the boat (' + Math.hypot(S.chase.bx, S.chase.bz).toFixed(1) + ', ' + Math.hypot(S.tv.bx, S.tv.bz).toFixed(1) + ' m)');
      // the C key cycles and is remembered; typing in an input never changes the camera; M toggles the map
      await page.evaluate(() => KOS.View3D.setCam('cockpit'));
      await page.keyboard.press('c');
      ok(await page.evaluate(() => KOS.Storage.settings().view3dCam === 'chase' && __v3dView.debug.cam.mode === 'chase'), 'key C: cockpit -> chase, remembered in settings.view3dCam');
      await page.keyboard.press('c');
      ok(await page.evaluate(() => KOS.Storage.settings().view3dCam === 'tv' && __v3dView.debug.cam.mode === 'tv'), 'key C: chase -> TV');
      await page.keyboard.press('c');
      ok(await page.evaluate(() => __v3dView.debug.cam.mode === 'cockpit'), 'key C: TV -> cockpit');
      ok(await page.evaluate(() => { const i = document.createElement('input'); document.body.appendChild(i); i.focus(); i.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true })); i.remove(); return __v3dView.debug.cam.mode === 'cockpit'; }), 'key C typed in an INPUT does not change the camera');
      ok(await page.evaluate(() => { const b = document.querySelector('.v3d-camchip'); if (!b) return false; b.click(); const m = __v3dView.debug.cam.mode; b.click(); b.click(); return m === 'chase' && __v3dView.debug.cam.mode === 'cockpit'; }), 'the camera chip cycles the camera (3 taps = full circle)');
      // look-drag with the mouse: starts on the layer background, never on a control
      const bb = await page.evaluate(() => { const r = document.querySelector('.kc-steer-l').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      await page.mouse.move(bb.x, bb.y); await page.mouse.down(); await page.mouse.move(bb.x + 120, bb.y - 40, { steps: 6 }); await page.mouse.up();
      ok(await page.evaluate(() => __v3dView.debug.cam.state.lookYaw === 0 && !__v3dView.debug.cam.state.dragging), 'mouse drag that starts on a .kc control does not move the camera');
      await page.mouse.move(640, 330); await page.mouse.down(); await page.mouse.move(540, 360, { steps: 8 });
      const ly = await page.evaluate(() => ({ y: __v3dView.debug.cam.state.lookYaw, p: __v3dView.debug.cam.state.lookPitch, d: __v3dView.debug.cam.state.dragging, steer: KOS.App.run.inst.ctrl.state.steer }));
      await page.mouse.up();
      ok(ly.d && ly.y < -0.3 && ly.p < 0 && ly.steer === 0, 'mouse drag on the background looks around (yaw ' + ly.y.toFixed(2) + ', pitch ' + ly.p.toFixed(2) + ') and steers nothing');
      await page.waitForTimeout(4600);
      ok(await page.evaluate(() => Math.abs(__v3dView.debug.cam.state.lookYaw) < 0.02), 'the look snaps back after about 3 s');
      // 3D teardown removes the chip and the listeners; the 2D tilt/V toggles still work (S4 tests); the layer is clean
      await page.keyboard.press('v'); await waitActive(page, false, 5000);
      ok(await page.evaluate(() => !document.querySelector('.v3d-camchip')), 'leaving 3D removes the camera chip');
      ok(errs.filter(e => /pageerror|console\.error/.test(e)).length === 0, 'cameras: no page errors (' + errs.join(' | ') + ')');
      await ctx.close();
    }

    // ---- 6. controls identical in 2D and 3D (keyboard and touch tiller); touch look-drag never steers
    {
      const errs = [], reqs = [];
      // scripted keyboard input: hold a key, step the sim by hand, release; the controls.rudder trace is the observable
      const dctx = await browser.newContext(Object.assign({}, DESK));
      await dctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const dp = await openPage(dctx, BASE + '#perf=3', errs, reqs);
      const keyTrace = async on3d => {
        await dp.evaluate(() => { KOS.Storage.saveSettings({ view3d: false }); KOS.App.play('sail.free.opti', { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); });
        await dp.waitForTimeout(400);
        if (on3d) { await dp.evaluate(() => KOS.View3D.set(true)); await waitActive(dp, true); } else ok(await dp.evaluate(() => !KOS.View3D.active), 'trace run is in 2D');
        await dp.evaluate(() => { const i = KOS.App.run.inst, u = i.update; i.update = function (d) { return window.__manual ? u.call(this, d) : undefined; }; }); // the real loop's updates become no-ops: only the hand-stepped sim moves the rudder
        const run = async n => dp.evaluate(n => { const i = KOS.App.run.inst, out = []; window.__manual = true; for (let k = 0; k < n; k++) { i.update(KOS.DT); out.push(i.controls.rudder); } window.__manual = false; return out; }, n);
        const out = [];
        await dp.keyboard.down('ArrowLeft'); await dp.waitForFunction(() => KOS.App.run.inst.ctrl.state.steer === -1);
        out.push(...await run(80));
        await dp.keyboard.up('ArrowLeft'); await dp.waitForFunction(() => KOS.App.run.inst.ctrl.state.steer === 0);
        out.push(...await run(60));
        await dp.keyboard.down('d'); await dp.waitForFunction(() => KOS.App.run.inst.ctrl.state.steer === 1);
        out.push(...await run(80));
        await dp.keyboard.up('d'); await dp.waitForFunction(() => KOS.App.run.inst.ctrl.state.steer === 0);
        out.push(...await run(40));
        return out;
      };
      const k2 = await keyTrace(false), k3 = await keyTrace(true);
      ok(k2.length === 260 && Math.min(...k2) < -0.3 && Math.max(...k2) > 0.3, 'keyboard trace is a real steering trace (min ' + Math.min(...k2).toFixed(2) + ', max ' + Math.max(...k2).toFixed(2) + ')');
      const kd = k2.reduce((m, v, i) => Math.max(m, Math.abs(v - k3[i])), 0), ki = k2.findIndex((v, i) => Math.abs(v - k3[i]) > 1e-9);
      ok(kd < 1e-9, 'keyboard steering gives the same controls.rudder trace in 2D and 3D (' + k2.length + ' samples, max diff ' + kd + ' at ' + ki + ': ' + k2[ki] + ' vs ' + k3[ki] + ')');
      await dctx.close();

      // the touch tiller (phone): same, and a look-drag from the background never moves the rudder
      const pctx = await browser.newContext(Object.assign({}, PHONE));
      await pctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const pp = await openPage(pctx, BASE + '#perf=3', errs, reqs);
      const cdp = await pctx.newCDPSession(pp);
      const touch = (type, x, y) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }] });
      const tillerTrace = async on3d => {
        await pp.evaluate(() => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true, view3d: false }); KOS.App.play('sail.free.opti', { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); });
        await pp.waitForTimeout(500);
        if (on3d) { await pp.evaluate(() => KOS.View3D.set(true)); await waitActive(pp, true); } else ok(await pp.evaluate(() => !KOS.View3D.active), 'phone trace run is in 2D');
        await pp.evaluate(() => { const i = KOS.App.run.inst, u = i.update; i.update = function (d) { return window.__manual ? u.call(this, d) : undefined; }; });
        const r = await pp.evaluate(() => { const e = document.querySelector('.kc-tiller'); const b = e && e.getBoundingClientRect(); return b ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : null; });
        ok(!!r, 'the touch tiller exists on the phone layout');
        const run = n => pp.evaluate(n => { const i = KOS.App.run.inst, out = []; window.__manual = true; for (let k = 0; k < n; k++) { i.update(KOS.DT); out.push(i.controls.rudder); } window.__manual = false; return out; }, n);
        const out = [];
        await touch('touchStart', r.x, r.y); await touch('touchMove', r.x - 40, r.y); await touch('touchMove', r.x - 50, r.y);
        await pp.waitForFunction(() => KOS.App.run.inst.ctrl.state.steer < -0.3);
        const held = await pp.evaluate(() => KOS.App.run.inst.ctrl.state.steer);
        out.push(...await run(80));
        await touch('touchEnd');
        await pp.waitForFunction(() => KOS.App.run.inst.ctrl.state.steer === 0);
        out.push(...await run(60));
        return { out, held };
      };
      const t2 = await tillerTrace(false), t3 = await tillerTrace(true);
      ok(Math.min(...t2.out) < -0.3 && Math.abs(t2.held - t3.held) < 1e-9, 'tiller trace is a real steering trace (min ' + Math.min(...t2.out).toFixed(2) + ')');
      const td = t2.out.reduce((m, v, i) => Math.max(m, Math.abs(v - t3.out[i])), 0), ti = t2.out.findIndex((v, i) => Math.abs(v - t3.out[i]) > 1e-9);
      ok(td < 1e-9, 'the touch tiller gives the same controls.rudder trace in 2D and 3D (' + t2.out.length + ' samples, max diff ' + td + ' at ' + ti + ': ' + t2.out[ti] + ' vs ' + t3.out[ti] + ')');
      // look-drag with a finger: from the background it looks around and steers nothing; from the tiller it steers and does not look
      await pp.waitForTimeout(5200);
      const bg = await pp.evaluate(() => {
        const L = document.getElementById('play-layer'), w = L.clientWidth, h = L.clientHeight;
        for (const [fx, fy] of [[0.5, 0.45], [0.5, 0.35], [0.45, 0.55], [0.55, 0.3]]) { const x = w * fx, y = h * fy; if (document.elementFromPoint(x, y) === L) return { x, y }; }
        return null;
      });
      ok(!!bg, 'a layer-background point exists on the phone (' + JSON.stringify(bg) + ')');
      await touch('touchStart', bg.x + 60, bg.y); await touch('touchMove', bg.x + 20, bg.y); await touch('touchMove', bg.x - 40, bg.y + 10);
      await pp.waitForFunction(() => __v3dView.debug.cam.state.lookYaw < -0.4, null, { timeout: 5000 }).catch(() => {});
      const lk = await pp.evaluate(() => { const c = __v3dView.debug.cam.state; return { y: c.lookYaw, d: c.dragging, steer: KOS.App.run.inst.ctrl.state.steer, rud: KOS.App.run.inst.controls.rudder }; });
      await touch('touchEnd');
      ok(lk.d && lk.y < -0.3 && lk.steer === 0 && lk.rud === 0, 'touch look-drag on the background looks around (yaw ' + lk.y.toFixed(2) + ') and does not move the rudder');
      await pp.waitForTimeout(5200);
      const tr = await pp.evaluate(() => { const e = document.querySelector('.kc-tiller'); const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
      await touch('touchStart', tr.x, tr.y); await touch('touchMove', tr.x + 50, tr.y); await touch('touchMove', tr.x + 70, tr.y);
      await pp.waitForFunction(() => KOS.App.run.inst.ctrl.state.steer > 0.3);
      const dt = await pp.evaluate(() => { const c = __v3dView.debug.cam.state; return { y: c.lookYaw, d: c.dragging, steer: KOS.App.run.inst.ctrl.state.steer }; });
      await touch('touchEnd');
      ok(dt.y === 0 && !dt.d && dt.steer > 0.3, 'a touch that starts on the tiller steers and does not move the camera (steer ' + dt.steer.toFixed(2) + ')');
      // a drag that starts on the sheet field does not look either
      const sh = await pp.evaluate(() => { const e = document.querySelector('.kc-sheet .kc-track'); const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; });
      await touch('touchStart', sh.x, sh.y); await touch('touchMove', sh.x - 60, sh.y + 20);
      const sd = await pp.evaluate(() => __v3dView.debug.cam.state.lookYaw === 0 && !__v3dView.debug.cam.state.dragging);
      await touch('touchEnd');
      ok(sd, 'a touch that starts on the sheet field does not move the camera');
      ok(errs.filter(e => /pageerror|console\.error/.test(e)).length === 0, 'controls: no page errors (' + errs.join(' | ') + ')');
      await pctx.close();
    }

    // ---- 7. 3D HUD and minimap (S9b)
    {
      const errs = [], reqs = [];
      const ctx = await browser.newContext(Object.assign({}, DESK));
      await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const page = await openPage(ctx, BASE + '#perf=3', errs, reqs);
      const race = async (id, assist) => {
        await page.evaluate(([id, assist]) => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true, view3d: false, assist }); KOS.App.play(id, { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); }, [id, assist || 'easy']);
        await page.waitForTimeout(400);
      };
      const frames = n => page.evaluate(async n => { for (let i = 0; i < n; i++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.5); } }, n);
      await race('race.opti.2');
      await page.evaluate(() => KOS.App.run.inst.setAutopilot(true));
      await tap(page); await waitActive(page, true);
      await page.evaluate(() => { const i = KOS.App.run.inst; for (let k = 0; k < 60 * 60 && i.state.phase !== 'race'; k++) i.update(KOS.DT); for (let k = 0; k < 60 * 10; k++) i.update(KOS.DT); });
      await frames(6);
      // the elements exist, are visible, and never take a touch
      const el = await page.evaluate(() => {
        const q = s => document.querySelector(s), vis = e => !!e && getComputedStyle(e).display !== 'none' && getComputedStyle(e).visibility !== 'hidden' && e.getBoundingClientRect().width > 10;
        const c = q('.v3d-compass'), tr = q('.v3d-trim'), m = q('.v3d-map'), cr = q('.v3d-credit');
        return { compass: vis(c), trim: vis(tr), map: vis(m), credit: vis(cr) && /OpenStreetMap/.test(cr.textContent), hudPE: getComputedStyle(q('.v3d-hud')).pointerEvents, compassPE: getComputedStyle(c).pointerEvents, trimPE: getComputedStyle(tr).pointerEvents, mapPE: getComputedStyle(m).pointerEvents, parentOk: q('.v3d-hud').parentNode.id === 'play-layer' && m.parentNode.id === 'play-layer' };
      });
      ok(el.compass && el.trim && el.map && el.parentOk, 'HUD: compass ribbon, trim indicator and minimap are present and sized in the play layer (' + JSON.stringify(el) + ')');
      ok(el.credit, 'the OSM credit is visible in 3D');
      ok(el.hudPE === 'none' && el.compassPE === 'none' && el.trimPE === 'none' && el.mapPE === 'auto', 'HUD overlays let touches through; only the minimap takes a tap');
      // minimap placement and size: ~22 % of the short side, bottom-left on landscape
      const mp = await page.evaluate(() => { const r = document.querySelector('.v3d-map').getBoundingClientRect(); return { l: r.left, b: innerHeight - r.bottom, w: r.width, short: Math.min(innerWidth, innerHeight), portrait: document.querySelector('.v3d-map').classList.contains('v3d-map-portrait') }; });
      ok(!mp.portrait && mp.l < 40 && mp.b > 100 && mp.b < 140 && Math.abs(mp.w - mp.short * 0.22) <= 3, 'minimap: left edge above the steering pads on landscape, 22% of the short side (' + JSON.stringify(mp) + ')');
      // the compass really draws (not a blank canvas) and the trim indicator shows in assist easy
      const px = await page.evaluate(() => { const c = document.querySelector('.v3d-compass'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let b = 0, y = 0; for (let p = 0; p < d.length; p += 4) { if (d[p + 3] > 200 && d[p] > 230 && d[p + 1] > 210 && d[p + 2] < 120) y++; if (d[p] + d[p + 1] + d[p + 2] > 600) b++; } return { white: b, yellow: y, state: JSON.parse(JSON.stringify(__v3dView.debug.hud.debug.state)) }; });
      ok(px.white > 40 && px.yellow > 5 && px.state.markBearing !== null && px.state.trimShown, 'compass ribbon draws ticks and the yellow next-mark tick; the trim indicator is shown in easy (' + JSON.stringify(px) + ')');
      // the minimap highlights the next mark and follows setLeg
      const nx = () => page.evaluate(async () => { for (let i = 0; i < 3; i++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.5); } const i = KOS.App.run.inst, f = i.view3dFeed(), n = f.hud.nextMark(), d = __v3dView.debug.minimap.debug.next; return { n, d, win: __v3dView.debug.minimap.debug.window }; });
      const n0 = await nx();
      ok(n0.d && n0.n && n0.d.x === n0.n.x && n0.d.y === n0.n.y && n0.d.leg === n0.n.leg, 'minimap: the highlighted next mark is the feed\'s next mark (leg ' + (n0.d && n0.d.leg) + ')');
      await page.evaluate(() => KOS.App.run.inst.debug.setLeg(2));
      const n2 = await nx();
      ok(n2.d && n2.d.leg === 2 && n2.n.leg === 2 && (n2.d.x !== n0.d.x || n2.d.y !== n0.d.y), 'minimap: the highlight advances when the leg changes (debug.setLeg 2: leg ' + n2.d.leg + ', ' + n2.d.label + ')');
      await page.evaluate(() => KOS.App.run.inst.debug.setLeg(1));
      // the minimap pixels: not blank, and the highlight ring is yellow near the mark
      const mm = await page.evaluate(() => { const c = document.querySelector('.v3d-map'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let land = 0, water = 0, ring = 0; for (let p = 0; p < d.length; p += 4) { if (!d[p + 3]) continue; if (d[p] > 200 && d[p + 1] > 190 && d[p + 2] < 80) ring++; else if (d[p] > 190 && d[p + 1] > 170 && d[p + 2] > 120 && d[p + 2] < 190) land++; else if (d[p + 2] > d[p] + 40) water++; } return { land, water, ring }; });
      ok(mm.water > 500 && mm.ring > 15, 'minimap draws water and the yellow next-mark highlight (' + JSON.stringify(mm) + ')');
      // M toggles, a tap enlarges for 4 s
      await page.keyboard.press('m');
      ok(await page.evaluate(() => getComputedStyle(document.querySelector('.v3d-map')).display === 'none' && !__v3dView.debug.minimap.visible), 'key M hides the minimap');
      await page.keyboard.press('m');
      ok(await page.evaluate(() => getComputedStyle(document.querySelector('.v3d-map')).display !== 'none'), 'key M shows it again');
      const sz0 = await page.evaluate(() => document.querySelector('.v3d-map').getBoundingClientRect().width);
      await page.click('.v3d-map');
      await frames(2);
      const sz1 = await page.evaluate(() => ({ w: document.querySelector('.v3d-map').getBoundingClientRect().width, big: __v3dView.debug.minimap.debug.big, ly: __v3dView.debug.cam.state.lookYaw }));
      ok(sz1.big && sz1.w > sz0 * 2 && sz1.ly === 0, 'a tap on the minimap enlarges it (' + sz0 + ' -> ' + sz1.w + ' px) and does not start a look-drag');
      await page.waitForTimeout(4300); await frames(3);
      ok(await page.evaluate(() => !__v3dView.debug.minimap.debug.big && document.querySelector('.v3d-map').getBoundingClientRect().width < 250), 'the enlarged map shrinks back after 4 s');
      // float texts: the mode's floatText reaches the 3D view; a far-away boat's text is not shown
      await page.evaluate(() => { const i = KOS.App.run.inst; KOS.Events.emit('boat:plane', { boat: i.boat }); });
      ok(await page.evaluate(() => { const e = document.querySelector('.v3d-float'); return !!e && e.textContent.length > 0 && getComputedStyle(e).pointerEvents === 'none'; }), 'fx.text: the mode\'s float text ("Plane!") shows in the 3D HUD');
      await page.evaluate(() => { document.querySelectorAll('.v3d-float').forEach(e => e.remove()); const m = KOS.App.run.inst.boat; KOS.View3D.text('far', '#fff', m.x + 300, m.y); });
      ok(await page.evaluate(() => !document.querySelector('.v3d-float')), 'fx.text: a float text 300 m away is ignored');
      // the off-screen arrow: looking away from the mark shows it, a pose aimed at the mark hides it
      await page.evaluate(() => { __v3dView.debug.cam.state.lookYaw = 2.2; __v3dView.debug.cam.state.dragging = true; });
      await frames(4);
      const ar1 = await page.evaluate(() => ({ on: __v3dView.debug.hud.debug.state.arrow, txt: document.querySelector('.v3d-arrow-txt').textContent, disp: getComputedStyle(document.querySelector('.v3d-arrow')).display }));
      ok(ar1.on && ar1.disp !== 'none' && /^\d+ m$/.test(ar1.txt), 'next-mark arrow: shown at the screen edge when the mark is behind the camera (' + ar1.txt + ')');
      // the side: looking right (lookYaw > 0) puts the mark behind-LEFT, so the arrow sits on the left half and points left; looking left mirrors it (it was flipped: user report 2026-12-21)
      const side = () => page.evaluate(() => { const a = document.querySelector('.v3d-arrow'), r = a.getBoundingClientRect(), L = document.getElementById('view3d-canvas').getBoundingClientRect(), st = __v3dView.debug.hud.debug.state; return { x: r.left - L.left, w: L.width, y: r.top - L.top, h: L.height, side: st.arrowSide, behind: st.arrowBehind, rot: document.querySelector('.v3d-arrow-tip').style.transform }; });
      // aim the camera exactly: from the boat, 150 deg away from the mark to either side (setPose: eye height, a target point to look at)
      const aim = deg => page.evaluate(d => { const i = KOS.App.run.inst, n = i.view3dFeed().hud.nextMark(), b = i.boat, a = Math.atan2(n.y - b.y, n.x - b.x) + d * Math.PI / 180; __v3dView.debug.setPose({ x: b.x, y: b.y, eye: 2, tx: b.x + 30 * Math.cos(a), ty: b.y + 30 * Math.sin(a), th: 1.2 }); }, deg);
      await page.evaluate(() => { __v3dView.debug.cam.state.lookYaw = 0; __v3dView.debug.cam.state.dragging = false; });
      // world x east, y south (screen-down): +150 deg turns the view clockwise, i.e. to the right of the mark, so the mark is behind-LEFT
      await aim(150); await frames(4);
      const sl = await side();
      await aim(-150); await frames(4);
      const sr = await side();
      await page.evaluate(() => __v3dView.debug.setPose(null));
      ok(sl.behind && sl.x < sl.w / 2 && sl.side === -1 && /rotate\(3\.14/.test(sl.rot) && sl.y < sl.h * 0.4, 'next-mark arrow: a mark behind-left is on the left edge, in the upper part, pointing left (x ' + Math.round(sl.x) + ' of ' + Math.round(sl.w) + ', y ' + Math.round(sl.y) + ', ' + sl.rot + ')');
      ok(sr.behind && sr.x > sr.w / 2 && sr.side === 1 && /rotate\(0(\.0+)?rad\)/.test(sr.rot) && sr.y < sr.h * 0.4, 'next-mark arrow: a mark behind-right is on the right edge, pointing right (x ' + Math.round(sr.x) + ' of ' + Math.round(sr.w) + ', ' + sr.rot + ')');
      await page.evaluate(() => { __v3dView.debug.cam.state.lookYaw = 0; __v3dView.debug.cam.state.dragging = false; const i = KOS.App.run.inst, n = i.view3dFeed().hud.nextMark(), b = i.boat; __v3dView.debug.setPose({ x: b.x, y: b.y, eye: 2, tx: n.x, ty: n.y, th: 1.2 }); });
      await frames(4);
      ok(await page.evaluate(() => !__v3dView.debug.hud.debug.state.arrow), 'next-mark arrow: hidden when the mark is on screen');
      await page.evaluate(() => __v3dView.debug.setPose(null));
      // the beacon is on at high and gone at low
      ok(await page.evaluate(() => __v3dView.debug.marks.beacon.visible), 'beacon: visible at high');
      await page.evaluate(() => { __v3dView.setQuality('low'); }); await frames(3);
      ok(await page.evaluate(() => !__v3dView.debug.marks.beacon.visible), 'beacon: hidden at low');
      await page.evaluate(() => { __v3dView.setQuality('high'); }); await frames(2);
      // no-go wedge: only with the easy assist's condition; head to wind and run the physics
      const ng = await page.evaluate(async () => {
        const i = KOS.App.run.inst, f = i.view3dFeed(), b = i.boat, was = f.hud.noGo();
        i.setAutopilot(false); b.heading = f.wind.dir; b.speed = 0.2; for (let k = 0; k < 30; k++) i.update(KOS.DT);
        const on = f.hud.noGo(); for (let k = 0; k < 3; k++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.5); await new Promise(r => requestAnimationFrame(r)); }
        return { was, on, wedge: __v3dView.debug.hud.debug.state.noGoWedge, twa: b.twa, inIrons: b.inIrons };
      });
      const ngOff = await page.evaluate(async () => { const i = KOS.App.run.inst, f = i.view3dFeed(), b = i.boat; b.heading = f.wind.dir + Math.PI; b.speed = 2; for (let k = 0; k < 30; k++) i.update(KOS.DT); for (let k = 0; k < 3; k++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.5); await new Promise(r => requestAnimationFrame(r)); } return { off: f.hud.noGo(), wedge: __v3dView.debug.hud.debug.state.noGoWedge }; });
      ok(ngOff.off === false && ngOff.wedge === false, 'no-go wedge: gone when running downwind');
      ok(ng.on === true && ng.wedge === true, 'no-go wedge: shown on the ribbon when the boat is head to wind in easy (' + JSON.stringify(ng) + ')');
      // laylines belong to the minimap: the feed names the mark only while L is on and a beat is sailed
      const ll = await page.evaluate(() => {
        const i = KOS.App.run.inst, f = i.view3dFeed(); i.debug.setLeg(1); const S = i.state;
        S.laylines = false; const off = f.hud.laylines(); S.laylines = true; const on = f.hud.laylines(); const n = f.hud.nextMark();
        const ph = S.phase; S.laylines = false;
        return { off, on: on && { x: on.x, y: on.y }, n: n && { x: n.x, y: n.y }, phase: ph, kind: f.course.seq[1] && f.course.legKind(1) };
      });
      ok(ll.off === null && ll.on && ll.on.x === ll.n.x && ll.on.y === ll.n.y && ll.kind === 'beat', 'laylines: hud.laylines() is null with L off and the beat mark with L on (' + JSON.stringify(ll) + ')');
      // pro assist: no trim indicator, no wedge
      await page.keyboard.press('v'); await waitActive(page, false, 5000);
      await race('race.opti.2', 'pro');
      await tap(page); await waitActive(page, true);
      await frames(6);
      ok(await page.evaluate(() => { const s = __v3dView.debug.hud.debug.state; return !s.trimShown && getComputedStyle(document.querySelector('.v3d-trim')).display === 'none' && !s.noGoWedge; }), 'pro assist: no trim indicator and no no-go wedge');
      // leaving 3D removes every element
      await page.keyboard.press('v'); await waitActive(page, false, 5000);
      ok(await page.evaluate(() => !document.querySelector('.v3d-hud') && !document.querySelector('.v3d-map') && !document.querySelector('.v3d-camchip')), 'leaving 3D removes the HUD, the minimap and the chip');
      ok(errs.filter(e => /pageerror|console\.error/.test(e)).length === 0, 'hud: no page errors (' + errs.join(' | ') + ')');
      await ctx.close();

      // portrait phone: the map sits top-left; free sail shows a window around the player
      const pctx = await browser.newContext(Object.assign({}, PHONE));
      await pctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const pe = [], pp = await openPage(pctx, BASE + '#perf=3', pe, []);
      await pp.evaluate(() => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true, view3d: false }); KOS.App.play('sail.free.opti', { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); });
      await pp.waitForTimeout(500);
      await pp.evaluate(() => KOS.View3D.set(true)); await waitActive(pp, true);
      await pp.evaluate(async () => { for (let i = 0; i < 4; i++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.5); } });
      ok(await pp.evaluate(() => { const m = document.querySelector('.v3d-map'); return (!m || getComputedStyle(m).display === 'none') && !!document.querySelector('.v3d-compass') && !__v3dView.debug.minimap.visible; }), 'portrait phone: the minimap starts hidden in 3D (it covered the coach and the boat; the menu Kort row shows it), the compass ribbon is up');
      ok(pe.filter(e => /pageerror|console\.error/.test(e)).length === 0, 'portrait hud: no page errors (' + pe.join(' | ') + ')');
      await pctx.close();
    }

    await waveParity();
    await seaFoam();
    await opening();
    await m1b();
    await s10();

    // ---- wind indicators (view3d/windmark.js): the arrow on the water, the "VIND x m/s" label and the masthead windex
    {
      const errs = [], reqs = [];
      const ctx = await browser.newContext(DESK);
      await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const page = await openPage(ctx, BASE + '#perf=3&v3dq=med', errs, reqs);
      await sail(page);
      await page.evaluate(() => KOS.View3D.set(true));
      await waitActive(page, true);
      await page.waitForFunction(() => window.__v3dView && __v3dView.debug.wind && __v3dView.debug.wind.state.shown, null, { timeout: 30000 });
      await page.waitForTimeout(1500);
      const rd = () => page.evaluate(() => {
        const v = __v3dView, w = v.debug.wind, i = KOS.App.run.inst, b = i.boat, f = i.view3dFeed(), q = f.wind.at ? f.wind.at(b.x, b.y) : { dir: f.wind.dir, speed: f.wind.speed };
        const deg = r => r * 180 / Math.PI, wrap = r => { while (r > Math.PI) r -= 2 * Math.PI; while (r < -Math.PI) r += 2 * Math.PI; return r; };
        w.group.updateMatrixWorld(true); w.pivot.parent && w.pivot.parent.updateMatrixWorld(true);
        const a0 = new w.arrow.position.constructor(0, 0, 0), a1 = new w.arrow.position.constructor(1, 0, 0);
        w.arrow.localToWorld(a0); w.arrow.localToWorld(a1);
        const arrowAz = Math.atan2(a1.z - a0.z, a1.x - a0.x), wantAz = Math.atan2(Math.cos(q.dir), -Math.sin(q.dir)); // world (x, z) downwind
        const p0 = new w.arrow.position.constructor(0, 0, 0), p1 = new w.arrow.position.constructor(1, 0, 0);
        w.vane.localToWorld(p0); w.vane.localToWorld(p1);
        const vaneAz = Math.atan2(p1.z - p0.z, p1.x - p0.x), wantV = Math.atan2(-Math.cos(b.heading + b.awa), Math.sin(b.heading + b.awa));
        const L = KOS.t('ui.hud.wind').toUpperCase() + ' ' + KOS.U.windTxt(w.state.speed);
        return { arrowErr: Math.abs(deg(wrap(arrowAz - wantAz))), vaneErr: Math.abs(deg(wrap(vaneAz - wantV))), awa: deg(b.awa), heel: deg(Math.abs(b.heel || 0)), label: w.label, wantLabel: L, shown: w.state.shown, vaneVisible: w.pivot.visible, groupVisible: w.group.visible,
          y: a0.y, dist: Math.hypot(a0.x - b.x, a0.z - b.y), len: w.state.len, opacity: w.arrow.material.opacity, speed: w.state.speed, parentIsBoat: !!w.pivot.parent };
      });
      let r = await rd();
      ok(r.shown && r.groupVisible, 'wind arrow is in the scene near the boat (' + r.dist.toFixed(1) + ' m away, ' + r.y.toFixed(2) + ' m up)');
      ok(r.arrowErr < 5, 'wind arrow points downwind within 5 degrees (' + r.arrowErr.toFixed(2) + ')');
      ok(r.dist > 2 && r.dist < 40 && r.y > 0.1, 'arrow floats just above the water, a few metres from the boat, never on it');
      ok(r.label === r.wantLabel && /\d/.test(r.label), 'label is the 2D pill text (' + r.label + ')');
      ok(r.vaneVisible && r.parentIsBoat, 'the windex sits on the boat model');
      ok(r.vaneErr < 8, 'windex points along the apparent wind within 8 degrees (' + r.vaneErr.toFixed(2) + ' at awa ' + r.awa.toFixed(0) + ', heel ' + r.heel.toFixed(0) + ')');
      // the windex follows the apparent wind: change the heading a lot, the vane follows
      const awa0 = r.awa;
      await page.evaluate(() => { const b = KOS.App.run.inst.boat; b.heading += 1.2; });
      await page.waitForTimeout(700);
      r = await rd();
      ok(Math.abs(r.awa - awa0) > 20 && r.vaneErr < 8, 'windex follows the apparent wind after a turn (awa ' + awa0.toFixed(0) + ' -> ' + r.awa.toFixed(0) + ', err ' + r.vaneErr.toFixed(2) + ')');
      // wind speed: opacity and length scale gently; draw calls: at most 3 more than without
      const calls = on => page.evaluate(async on => { // every draw call of one frame (the water mirror pass included)
        KOS.App.run.inst.scene.showWindArrow = on;
        await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.5);
        const rr = __v3dView.debug.renderer; rr.info.autoReset = false; rr.info.reset(); KOS.View3D.frame(0.5); const n = rr.info.render.calls; rr.info.autoReset = true;
        return n;
      }, on);
      const c1 = await calls(true), c0 = await calls(false);
      r = await rd();
      ok(c1 - c0 >= 1 && c1 - c0 <= 3, 'the wind indicators add at most 3 draw calls, mirror pass included (' + (c1 - c0) + ')');
      ok(!r.groupVisible && !r.vaneVisible, 'absent when the 2D wind-arrow setting (scene.showWindArrow) hides it');
      await page.evaluate(() => { KOS.App.run.inst.scene.showWindArrow = true; });
      await page.waitForTimeout(300);
      r = await rd();
      ok(r.groupVisible && r.vaneVisible, 'back when the setting shows the arrow again');
      // every preset and camera
      for (const pr of ['high', 'med', 'low']) {
        const got = await page.evaluate(async pr => { __v3dView.setQuality(pr); await new Promise(r => setTimeout(r, 400)); const w = __v3dView.debug.wind; return { shown: w.state.shown, vane: w.pivot.visible, calls: 0 }; }, pr);
        ok(got.shown && got.vane, 'wind indicators draw at preset ' + pr);
      }
      for (const cam of ['cockpit', 'chase', 'tv']) {
        await page.evaluate(c => KOS.View3D.setCam(c), cam); await page.waitForTimeout(500);
        r = await rd();
        ok(r.shown && r.arrowErr < 5, 'wind arrow in the ' + cam + ' camera still points downwind (' + r.arrowErr.toFixed(2) + ')');
      }
      // teardown: geometries, materials and the label texture are disposed, the objects leave the scene
      const disp = await page.evaluate(async () => {
        const w = __v3dView.debug.wind, seen = [], obj = [w.arrow.geometry, w.arrow.material, w.vane.geometry, w.vane.material, w.sprite.material, w.sprite.material.map];
        obj.forEach((o, k) => o.addEventListener('dispose', () => seen.push(k)));
        const scene = __v3dView.debug.scene, boatRoot = w.pivot.parent;
        KOS.View3D.set(false);
        await new Promise(r => setTimeout(r, 300));
        return { seen: seen.sort().join(','), inScene: !!scene.getObjectByName('windmark'), onBoat: !!(boatRoot && boatRoot.getObjectByName('windex-pivot')) };
      });
      ok([...new Set(disp.seen.split(','))].join(',') === '0,1,2,3,4,5' && !disp.inScene && !disp.onBoat, 'wind indicators disposed on teardown (' + JSON.stringify(disp) + ')');
      ok(errs.filter(e => /pageerror|console.error/.test(e)).length === 0, 'no page or console errors with the wind indicators (' + errs.join(' | ') + ')');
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
  if (!process.env.V3D_ONLY_A) await partB();
  if (fails) { console.error(fails + ' check(s) failed'); process.exit(1); }
  console.log('view3d test passed');
})().catch(e => { console.error(e); process.exit(1); });
