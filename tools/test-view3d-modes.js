// view3dmodes suite (M1c onward): 3D for every sea mode and every boat class (docs/superpowers/specs/2026-12-07-view3d-modes-design.md, section 12.1).
//   Part A (node, no browser): chase formulas, hull share on screen, camera ctx (focus / frame / force), eligible() and offer(), view3dBy normalisation,
//     scenery independence of the venue, minimap window priority.
//   Part B (headless Chrome over tools/serve.js, window.__KOS_V3D_TEST): skeleton, grows with every mode step. V3D_ONLY_A=1 skips it.
// Never opens a window. Later steps add their checks to the marked places.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.error('FAIL ' + msg); } else console.log('ok   ' + msg); };
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');

// Load an ESM file of view3d/ in node (the directory has no package.json type: a scratch copy with {"type":"module"} is imported).
let esmDir = null;
async function loadEsm(rel) {
  if (!esmDir) {
    esmDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'v3d-modes-'));
    fs.mkdirSync(path.join(esmDir, 'vendor'));
    fs.writeFileSync(path.join(esmDir, 'package.json'), '{"type":"module"}');
    for (const f of ['three.module.min.js', 'three.core.min.js']) fs.copyFileSync(path.join(ROOT, 'view3d/vendor', f), path.join(esmDir, 'vendor', f));
    for (const f of fs.readdirSync(path.join(ROOT, 'view3d'), { withFileTypes: true })) if (f.isFile() && f.name.endsWith('.js')) fs.copyFileSync(path.join(ROOT, 'view3d', f.name), path.join(esmDir, f.name));
    fs.mkdirSync(path.join(esmDir, 'boats'));
    for (const f of fs.readdirSync(path.join(ROOT, 'view3d/boats'))) fs.copyFileSync(path.join(ROOT, 'view3d/boats', f), path.join(esmDir, 'boats', f));
  }
  return import(require('url').pathToFileURL(path.join(esmDir, rel.replace(/^view3d\//, ''))).href);
}

// ====================================================================== part A
async function partA() {
  console.log('-- part A (node)');
  const THREE = await loadEsm('view3d/vendor/three.module.min.js');
  const C = await loadEsm('view3d/cameras.js');
  const K = require('./harness').load();
  const Boats = K.Boats;

  // ---- chase formulas (spec 5.1)
  {
    const near = (a, b, e) => Math.abs(a - b) <= (e || 1e-6);
    const o = C.chaseFor(2.31), t = C.chaseFor(4.5), h = C.chaseFor(8.28), r = C.chaseFor(4.8);
    ok(near(o.dist, 6) && near(o.height, 2.2), 'chase formula: the Optimist (2.31 m) is exactly 6.0 m back and 2.2 m up (' + o.dist + ', ' + o.height + ')');
    ok(near(t.dist, 6 + 2.3 * (4.5 - 2.31)) && near(t.height, 2.2 + 0.35 * (4.5 - 2.31)) && near(t.ahead, 4.5 / 6), 'chase formula: 4.5 m boat ' + t.dist.toFixed(2) + ' m back, ' + t.height.toFixed(2) + ' m up, look-ahead L/6');
    ok(near(h.dist, 18.904, 1e-3) && near(h.dist, 1.8 * 8.28 + 4) && near(h.height, 2.2 + 0.35 * (8.28 - 2.31)), 'chase formula: the H-boat (8.28 m) is capped at 1.8 L + 4 = ' + h.dist.toFixed(2) + ' m back (18.9)');
    ok(near(r.dist, 11.73, 0.01), 'chase formula: the RIB (4.8 m) is about 11.7 m back (' + r.dist.toFixed(2) + ')');
    ok(near(C.chaseFor(1.5).dist, 6) && near(C.chaseFor(1.5).height, 2.2) && near(C.chaseFor(undefined).dist, 6) && near(C.chaseFor(NaN).height, 2.2), 'chase formula: never closer than 6 m or lower than 2.2 m, a missing length means the Optimist');
    ok(C.MIN_ABOVE_WATER === 0.9 && C.MIN_ABOVE_WATER_RIB === 1.3, 'water clamp: 0.9 m, a RIB at speed 1.3 m');
  }

  // ---- a camera rig in node (real three.js, no GL)
  const mk = (opts = {}) => {
    const camera = new THREE.PerspectiveCamera(76, 1.6, 0.05, 1000);
    const root = new THREE.Object3D(); root.position.set(10, 0, 20); root.updateMatrixWorld(true);
    const model = { root, head: new THREE.Vector3(0, 0.95, 0.42), pose: { heave: 0 } };
    const cams = C.createCameras({ camera, waves: { height: opts.height || (() => 0) }, isLand: () => false, reduced: () => false });
    return { camera, model, cams };
  };
  const boat = (x, y, heading, id) => ({ x, y, heading, speed: 0, planing: false, cls: id ? Boats.get(id) : { id: 'opti', length: 2.31 } });
  const settle = (k, ctx, n) => { for (let i = 0; i < (n || 8); i++) k.cams.update(0.016, ctx); };

  // chase through the real update(): the Optimist stays 6 m / 2.2 m, the H-boat 18.9 m, the RIB about 11.7 m
  const want = { opti: 6, hboat: 18.904, rib: 11.73 };
  const shares = {};
  for (const id of ['opti', 'tera', 'ilca', '29er', 'j70', 'hboat', 'rib']) {
    const k = mk(), me = boat(10, 20, 0.7, id), L = me.cls.length;
    k.cams.setMode('chase'); settle(k, { me, model: k.model, t: 1, windDir: 0.3 });
    const d = Math.hypot(k.camera.position.x - me.x, k.camera.position.z - me.y), ch = C.chaseFor(L);
    ok(Math.abs(d - ch.dist) < 1e-6 && Math.abs(k.camera.position.y - ch.height) < 1e-6, 'chase camera for ' + id + ' (' + L + ' m): ' + d.toFixed(2) + ' m back, ' + k.camera.position.y.toFixed(2) + ' m up');
    if (want[id]) ok(Math.abs(d - want[id]) < 0.01, 'chase distance of ' + id + ' is ' + want[id] + ' m (' + d.toFixed(3) + ')');
    // the projected hull (bow to stern) as a share of the screen height
    k.camera.updateMatrixWorld(true); k.camera.updateProjectionMatrix();
    const f = { x: Math.sin(me.heading), z: -Math.cos(me.heading) };
    const bow = new THREE.Vector3(me.x + f.x * L / 2, 0, me.y + f.z * L / 2).project(k.camera), stern = new THREE.Vector3(me.x - f.x * L / 2, 0, me.y - f.z * L / 2).project(k.camera);
    shares[id] = Math.hypot((bow.x - stern.x) * k.camera.aspect, bow.y - stern.y) / 2; // screen heights
  }
  for (const id of Object.keys(shares)) {
    const r = shares[id] / shares.opti;
    ok(r > 0.7 && r < 1.3, 'hull share on screen for ' + id + ' is within 30% of the Optimist (' + (shares[id] * 100).toFixed(1) + '% vs ' + (shares.opti * 100).toFixed(1) + '%, ratio ' + r.toFixed(2) + ')');
  }

  // ---- ctx: focus, force, frame; cockpit only on the player's own boat; the RIB water floor
  {
    const own = boat(10, 20, 0, 'opti'), other = boat(60, -40, 1.2, 'hboat');
    let k = mk(); k.cams.update(0.016, { me: own, model: k.model, t: 1, windDir: 0 });
    const eye = k.model.head.clone(); k.model.root.localToWorld(eye);
    ok(Math.abs(k.camera.position.x - eye.x) < 1e-9 && Math.abs(k.camera.near - 0.08) < 1e-9, 'cockpit: focus absent, the camera is at the head of the own boat');
    k = mk(); k.cams.update(0.016, { me: own, model: k.model, t: 1, windDir: 0, focus: own });
    ok(Math.abs(k.camera.position.x - eye.x) < 1e-9, 'cockpit: focus === me keeps the cockpit camera');
    k = mk(); settle(k, { me: own, model: k.model, t: 1, windDir: 0, focus: other });
    const d = Math.hypot(k.camera.position.x - other.x, k.camera.position.z - other.y);
    ok(Math.abs(d - 18.904) < 0.01 && Math.abs(k.camera.near - 0.35) < 1e-9 && k.cams.mode === 'cockpit', 'cockpit with another boat in focus: the camera follows it from outside (chase, ' + d.toFixed(1) + ' m, near 0.35); the chosen mode is kept');
    k.cams.update(0.016, { me: own, model: k.model, t: 1, windDir: 0, focus: own });
    ok(Math.abs(k.camera.near - 0.08) < 1e-9, 'focus back on the own boat: cockpit and its near plane return');
    k = mk(); settle(k, { me: own, model: k.model, t: 1, windDir: 0, force: 'tv' });
    ok(Math.abs(k.camera.near - 1.2) < 1e-9 && Math.abs(Math.hypot(k.camera.position.x - own.x, k.camera.position.z - own.y) - 25) < 1, 'force "tv" overrides the cockpit (near 1.2, 25 m away)');
    k.cams.update(0.016, { me: own, model: k.model, t: 1, windDir: 0, force: null });
    ok(Math.abs(k.camera.near - 0.08) < 1e-9, 'force null: the chosen camera is back');
    // TV frame(): the vantage and aim move 0.4 of the way to the framed point
    const tv = frame => { const q = mk(); q.cams.setMode('tv'); const cx = { me: own, model: q.model, t: 1, windDir: 0, frame }; for (let i = 0; i < 400; i++) q.cams.update(0.05, cx); return q.camera; };
    const c0 = tv(null), c1 = tv(() => ({ x: 110, y: 20 }));
    ok(Math.abs(c1.position.x - c0.position.x - 40) < 0.5 && Math.abs(c1.position.z - c0.position.z) < 0.5, 'TV frame(): the vantage shifts by 0.4 of the way to the framed point (' + (c1.position.x - c0.position.x).toFixed(2) + ' of 40 m)');
    const bad = tv(() => ({ x: NaN, y: 0 })), thrower = tv(() => { throw new Error('x'); });
    ok(Math.abs(bad.position.x - c0.position.x) < 1e-6 && Math.abs(thrower.position.x - c0.position.x) < 1e-6, 'TV frame(): a broken frame() (NaN, throws) is ignored');
    // RIB water floor
    const rib = boat(10, 20, 0, 'rib'); rib.speed = 8;
    const kr = mk({ height: () => 3 }); kr.cams.setMode('chase'); settle(kr, { me: rib, model: kr.model, t: 1, windDir: 0 });
    ok(Math.abs(kr.camera.position.y - 4.3) < 1e-6, 'a RIB at speed: the camera is at least 1.3 m above the wave (y=' + kr.camera.position.y.toFixed(2) + ')');
    rib.speed = 0; const ks = mk({ height: () => 3 }); ks.cams.setMode('chase'); settle(ks, { me: rib, model: ks.model, t: 1, windDir: 0 });
    ok(Math.abs(ks.camera.position.y - 3.9) < 1e-6, 'a RIB at rest: the 0.9 m floor (y=' + ks.camera.position.y.toFixed(2) + ')');
  }

  // ---- minimap window priority: feed.mapWindow, then the course window, then 300 m around the player
  {
    const M = await loadEsm('view3d/minimap.js');
    const me = { x: 100, y: 200 }, course = { marks: [{ x: 0, y: 0 }, { x: 100, y: -300 }], pin: { x: -20, y: 40 }, com: { x: 20, y: 40 } };
    const mw = { cx: 5, cy: 6, half: 77 };
    let w = M.pickWindow({ me, course, mapWindow: mw }, null);
    ok(w.cx === 5 && w.cy === 6 && w.half === 77 && w.src === 'feed', 'minimap window: feed.mapWindow wins over the course');
    ok(M.pickWindow({ me, course, mapWindow: { cx: 5, cy: 6, half: 77 } }, w) === w, 'minimap window: an unchanged mapWindow keeps the window (no re-render)');
    ok(M.pickWindow({ me, course, mapWindow: { cx: 5, cy: 6, half: 80 } }, w) !== w, 'minimap window: a changed mapWindow makes a new window');
    w = M.pickWindow({ me, course, mapWindow: null }, w);
    const cw = M.courseWindow(course, me);
    ok(w.src === 'course' && w.cx === cw.cx && w.cy === cw.cy && w.half === cw.half, 'minimap window: no mapWindow, the course window (' + JSON.stringify(cw) + ')');
    ok(M.pickWindow({ me: { x: 900, y: 900 }, course }, w) === w, 'minimap window: the course window does not follow the player');
    w = M.pickWindow({ me, course: null }, w);
    ok(w.src === 'free' && w.cx === 100 && w.cy === 200 && w.half === 150, 'minimap window: neither, 300 m around the player (half 150)');
    ok(M.pickWindow({ me: { x: 150, y: 230 } }, w) === w && M.pickWindow({ me: { x: 170, y: 200 } }, w) !== w, 'minimap window: re-centred only when the player is more than 60 m off centre');
    ok(M.pickWindow({ me, mapWindow: { cx: NaN, cy: 0, half: 10 } }, null).src === 'free' && M.pickWindow({ me, mapWindow: { cx: 0, cy: 0, half: 0 } }, null).src === 'free', 'minimap window: an invalid mapWindow is ignored');
  }

  // ---- facade: eligible() truth table, hasModel, offer() (js/ui/view3d.js in a vm)
  const loadFacade = extra => {
    const KOS = { I18n: { add() {} }, t: k => k, Events: { on() {} }, World: { variant: 'true' }, Perf: { level: 3 } };
    const ctx = Object.assign({ KOS, navigator: {}, location: { protocol: 'https:' }, console }, extra || {});
    ctx.window = ctx; vm.createContext(ctx); vm.runInContext(read('js/ui/view3d.js'), ctx);
    return ctx.KOS.View3D;
  };
  {
    const V = loadFacade();
    // independent copy of the rollout state after M1b/M1c: only the Optimist has a model, only sail free sail and race are open
    const CLASSES = ['opti', 'tera', 'feva', 'zest', 'ilca', '29er', 'hboat', 'j70', 'rib', 'generic', undefined];
    const MODES = ['sail', 'race', 'school', 'dock', 'rib', 'nav', 'soslag', 'halloween', 'rowschool', 'capsize', 'knots', 'quiz', 'rigging', 'shed', 'rings'];
    const KINDS = ['free', 'rings', 'cleanup', 'timetrial', undefined];
    const FAM = [undefined, 'sail', 'race', 'school', 'dock', 'rib', 'nav', 'soslag', 'halloween', 'rowschool', 'bogus'];
    const open = (mode, kind, fam) => fam === mode && ((mode === 'sail' && kind === 'free') || mode === 'race');
    let bad = [], n = 0;
    for (const mode of MODES) for (const kind of KINDS) for (const boat of CLASSES) for (const live of [0, 1, 2]) for (const fam of FAM) {
      const host = { boat }, a = { mode, params: kind ? { kind } : {} };
      if (live === 1) host.live = {}; if (live === 2) a.liveRace = true;
      const f = fam === undefined ? mode : fam;
      const w = !live && boat === 'opti' && open(mode, kind, f);
      n++;
      if (V.eligible(host, a, fam) !== w) bad.push([mode, kind, boat, live, fam].join('/'));
    }
    ok(bad.length === 0, 'eligible() truth table, ' + n + ' rows' + (bad.length ? ': ' + bad.slice(0, 6).join(', ') : ''));
    ok(V.hasModel('opti') && !V.hasModel('rib') && !V.hasModel(undefined) && !V.hasModel('generic'), 'hasModel(): static, the Optimist only until M2a');
    // offer(): shape always the same; `on` needs available() AND eligible()
    const handlers = {}, ctrl = { on: (k, f) => { handlers[k] = f; } };
    const o = V.offer({ boat: 'opti' }, { mode: 'sail', params: { kind: 'free' } }, 'sail');
    ok(o.on === false, 'offer(): in node (no GL) nothing is on even for an eligible mode');
    ok(o.extraButton && o.extraButton.id === 'view3d' && o.extraButton.key === 'V' && o.extraButton.labelKey === 'view3d.btn.aria' && o.menuItem && o.menuItem.id === 'view3d' && typeof o.menuItem.run === 'function' && typeof o.menuItem.show === 'function' && typeof o.bind === 'function', 'offer(): extraButton {id view3d, key V}, menuItem, bind');
    o.bind(ctrl); ok(typeof handlers.view3d === 'function', 'offer().bind(ctrl) registers the "view3d" handler');
    const glDoc = { createElement: () => ({ getContext: () => ({ getExtension: () => null }) }), body: null, querySelector: () => null };
    const V2 = loadFacade({ document: glDoc });
    const yes = V2.offer({ boat: 'opti' }, { mode: 'sail', params: { kind: 'free' } }, 'sail'), no1 = V2.offer({ boat: 'tera' }, { mode: 'sail', params: { kind: 'free' } }, 'sail'), no2 = V2.offer({ boat: 'opti' }, { mode: 'sail', params: { kind: 'rings' } }, 'sail'), no3 = V2.offer({ boat: 'opti' }, { mode: 'dock' }, 'dock');
    ok(yes.on === true && no1.on === false && no2.on === false && no3.on === false, 'offer(): on for the Optimist in free sail, off for another class, another kind, a mode that is not open yet (' + [yes.on, no1.on, no2.on, no3.on] + ')');
    ok(no1.extraButton.id === 'view3d' && no3.menuItem.show() === true, 'offer(): off still returns the full shape (the menu item shows when 3D is available)');
  }

  // ---- view3dBy / view3dCamBy normalisation (js/ui/storage.js in a vm, in-memory fallback)
  {
    const mkS = () => { const c = { KOS: { Events: { emit() {} } }, console }; c.window = c; vm.createContext(c); vm.runInContext(read('js/ui/storage.js'), c); return c.KOS.Storage; };
    let S = mkS();
    ok(JSON.stringify(S.settings().view3dBy) === '{"sail":false,"race":false}' && JSON.stringify(S.settings().view3dCamBy) === '{}', 'view3dBy: absent seeds {sail:false, race:false}; view3dCamBy {}');
    S = mkS(); S.set('settings', { view3d: true });
    ok(JSON.stringify(S.settings().view3dBy) === '{"sail":true,"race":true}', 'view3dBy: the legacy view3d:true seeds sail and race');
    S = mkS(); S.set('settings', { view3dBy: { sail: false, race: true, dock: true, nonsense: true, nav: 1, rib: 'yes', school: null }, view3dCamBy: { race: 'tv', dock: 'chase', bad: 'tv', nav: 'nope' } });
    ok(JSON.stringify(S.settings().view3dBy) === '{"sail":false,"race":true,"dock":true}', 'view3dBy: unknown families and non-booleans dropped');
    ok(JSON.stringify(S.settings().view3dCamBy) === '{"race":"tv","dock":"chase"}', 'view3dCamBy: unknown families and unknown cameras dropped (' + JSON.stringify(S.settings().view3dCamBy) + ')');
    for (const b of [[], 'x', 5, null, true]) { S = mkS(); S.set('settings', { view3d: false, view3dBy: b }); if (JSON.stringify(S.settings().view3dBy) !== '{"sail":false,"race":false}') ok(false, 'view3dBy of a wrong type falls back to the seed: ' + JSON.stringify(b)); }
    ok(true, 'view3dBy: a wrong type (array, string, number, null, boolean) falls back to the seed');
  }

  // ---- the scenery does not depend on the venue: all four venues build identical scenery
  {
    K.World.use('true');
    const SC = await loadEsm('view3d/scenery.js');
    const roles = JSON.parse(read('view3d/data/roles.json')), baked = JSON.parse(read('view3d/data/scenery-true.json'));
    const crypto = require('crypto');
    const sig = id => {
      const venue = K.World.venues[id], sc = SC.createScenery({ World: K.World, venue, roles, baked, preset: { id: 'low', buildingsKm: 1, trees: 100 } });
      const h = crypto.createHash('sha1'); let meshes = 0;
      sc.group.traverse(o => { if (o.geometry && o.geometry.attributes && o.geometry.attributes.position) { meshes++; h.update(Buffer.from(o.geometry.attributes.position.array.buffer, o.geometry.attributes.position.array.byteOffset, o.geometry.attributes.position.array.byteLength)); h.update(o.name || ''); } });
      const out = { stats: JSON.stringify(sc.stats()), meshes, hash: h.digest('hex') };
      sc.dispose(); return out;
    };
    const ids = K.World.ids, s0 = sig(ids[0]);
    ok(ids.length === 4 && s0.meshes > 20, 'scenery builds for the four venues (' + ids.join(', ') + '; ' + s0.meshes + ' meshes)');
    ok(ids.every(id => { const s = sig(id); return s.stats === s0.stats && s.meshes === s0.meshes && s.hash === s0.hash; }), 'scenery data is identical for all four venues (same stats, same geometry hash ' + s0.hash.slice(0, 10) + ')');
    K.World.use('legacy');
  }

  // ---- draw-cost budget skeleton (grows with every mode step): the base race scene sets the bar
  ok(C.IDS.join() === 'cockpit,chase,tv' && C.NEAR.chase === 0.35 && C.NEAR.cockpit === 0.08 && C.NEAR.tv === 1.2, 'NEAR planes unchanged (cockpit 0.08, chase 0.35, TV 1.2)');
}

// ====================================================================== part B (skeleton)
async function partB() {
  console.log('-- part B (headless Chrome)');
  const { chromium } = require('playwright');
  const { serve } = require('./serve');
  const srv = await serve({ port: 0 });
  const BASE = srv.url + '?world=true#perf=3';
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const errs = [];
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
    const page = await ctx.newPage();
    page.on('pageerror', e => errs.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errs.push('console.error: ' + m.text()); });
    await page.goto(BASE);
    await page.waitForFunction(() => window.KOS && KOS.App && KOS.Perf && KOS.View3D, null, { timeout: 20000 });
    await page.evaluate(() => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true }); KOS.App.play('sail.free.opti', { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); });
    await page.waitForTimeout(500);
    ok(await page.evaluate(() => KOS.View3D.available() && typeof KOS.View3D.offer === 'function' && window.__KOS_V3D_TEST === true), 'B: 3D is available over http (?world=true) and the test hook is set');
    await page.evaluate(() => KOS.View3D.set(true));
    await page.waitForFunction(() => KOS.View3D.active === true, null, { timeout: 30000 });
    await page.evaluate(() => KOS.View3D.setCam('chase'));
    const r = await page.evaluate(async () => {
      for (let i = 0; i < 12; i++) { await new Promise(q => requestAnimationFrame(q)); KOS.View3D.frame(0.5); }
      const v = window.__v3dView, c = v.debug.camera, b = KOS.App.run.inst.boat;
      return { d: Math.hypot(c.position.x - b.x, c.position.z - b.y), near: c.near, mode: v.debug.cam.mode };
    });
    ok(r.mode === 'chase' && Math.abs(r.d - 6) < 0.05 && Math.abs(r.near - 0.35) < 1e-9, 'B: the real view in chase sits 6 m behind the Optimist (' + JSON.stringify(r) + ')');
    // later steps add per-mode start, layer counts, camera defaults, suspend, return to 2D and the 2D/3D trace equality here
    ok(errs.length === 0, 'B: no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
    await ctx.close();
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
  console.log('view3dmodes test passed');
})().catch(e => { console.error(e); process.exit(1); });
