// KØS SEJL 3D - index.js: the lazy bundle's entry. The only module that touches three.js besides ocean.js.
//   create(host, feed, opts) -> { frame(alpha) -> bool, resize(), setCamera(id), setQuality(preset), destroy(), debug }
//     host   the mode's host (read only; not used for drawing)
//     feed   function returning the mode's view feed ({boats, me, wind, t, clsId, ...}); read every frame, never written
//     opts   { canvas, preset: 'high'|'med'|'low', onGiveUp(reason), onQuality(id) (the FPS governor stepped down), govern (default true),
//              preserveDrawingBuffer (tests only), probe (true: the GPU probe, see quality.js: the first PROBE.frames frames decide the preset,
//              the governor sleeps meanwhile), onProbe(id) (the probe decided; the preset has been applied) }
// quality.js owns frame-cost control (spec 13.3): frame() feeds its governor. Scenery registers with parts.add({ setPreset(preset) }).
// The bundle holds no simulation state. S4 draws sky and water; S6/S7 the scenery (scenery.js; its data is fetched lazily from ./data/, same origin);
// S8 the boats (boats/registry.js models posed by rig.js, wake and spray from effects.js) and, in a race, the marks, lines and committee boats
// (marks3d.js, read straight from feed.course); cameras, input and the 3D HUD come later.
import * as THREE from './vendor/three.module.min.js';
import { PRESETS, setPreset, createGovernor, createParts, createProbe } from './quality.js';
import { Waves, createOcean, createSky, sunDirection } from './ocean.js';
import { createScenery } from './scenery.js';
import { make as makeBoat, preload as preloadClasses } from './boats/registry.js';
import { createLayerHost } from './layers/host.js';
import { createMarks3d } from './marks3d.js';
import { createWake, createSpray } from './effects.js';
import { createCameras, fovFor, IDS } from './cameras.js';
import { createMinimap } from './minimap.js';
import { createHud } from './hud.js';
import { createFlash } from './flash.js';

// the data the scenery needs, fetched once per page (same-origin; the service worker's view3d cache serves it offline)
let dataPromise = null;
function loadSceneryData() {
  if (!dataPromise) {
    const get = n => fetch(new URL('./data/' + n, import.meta.url)).then(r => { if (!r.ok) throw new Error(n + ' ' + r.status); return r.json(); });
    dataPromise = Promise.all([get('roles.json'), get('scenery-true.json')]).then(([roles, baked]) => ({ roles, baked }), e => { dataPromise = null; throw e; });
  }
  return dataPromise;
}

let mapOn = true; // the minimap's M toggle, kept for the rest of the session
const HAZE = 0xb7c9d6, STORM_FOG = 0x56606c;
const STORM_COL = new THREE.Color(STORM_FOG), WHITE_COL = new THREE.Color(0xffffff);
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
const SUN_AZ = 245, SUN_EL = 33;
// lighting (Q1): high and med light the boats like the prototype, with the sky's PMREM as environment (white sails stay white) and gentle direct light;
// low skips the PMREM and keeps the older strong sun + hemisphere. Chosen when the scene is built; a later step down keeps its lights.
const LIGHT = { env: { env: 0.7, sun: 2.4, hemi: 0.5 }, plain: { env: 0, sun: 3.4, hemi: 2.6 } };

export function create(host, feed, opts) {
  opts = opts || {};
  const canvas = opts.canvas;
  let preset = setPreset(opts.preset || 'med');
  let renderer = null, scene = null, camera = null, ocean = null, sky = null, sun = null, hemi = null, waves = null;
  let views = new Map(), marks = null, layerHost = null;
  let camId = IDS.includes(opts.camera) ? opts.camera : 'cockpit', cams = null, lookPtr = null, hud = null, minimap = null;
  let lost = false, lostCount = 0, destroyed = false, loseExt = null;
  let skyBase = null, skyOn = false, skyDark = 0;
  const fogCol = new THREE.Color(), flash = createFlash(() => { try { return !!globalThis.KOS.Storage.settings().reducedMotion; } catch (e) { return false; } });
  let feedMe = null, lastT = 0, windKey = '', lastWall = 0, pending = null;
  let scenery = null, sceneryGen = 0, credit = null, poseOverride = null, sceneryReady = Promise.resolve(false);
  const parts = createParts(preset);
  const gov = opts.govern === false ? null : createGovernor({
    preset: preset.id,
    // decisions are carried out after the frame has drawn: a give-up closes (destroys) this view, a step rebuilds the ocean
    onStep: id => { pending = () => { setQuality(id); if (opts.onQuality) opts.onQuality(id); }; },
    onGiveUp: () => { pending = () => { if (opts.onGiveUp) opts.onGiveUp('slow'); }; },
  });
  let probe = opts.probe ? createProbe(preset.id) : null;
  const onVis = () => { if (gov) gov.reset(); if (probe) probe.reset(); lastWall = 0; };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);

  const sunDir = sunDirection(SUN_AZ, SUN_EL);
  const tmp = new THREE.Vector3(), look = new THREE.Vector3(), centre = new THREE.Vector3();

  renderer = new THREE.WebGLRenderer({ canvas, antialias: preset.antialias, powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.preserveDrawingBuffer });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.5;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = preset.shadows > 0; // high only: the sun's shadow of the player's boat on itself (like the prototype's ?q=high); decided at creation
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.setClearColor(new THREE.Color(0xc4d3de), 1); // the water mirror's clip plane cuts the dome below the horizon: clear to haze, not black

  function buildScene() {
    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(HAZE, 0.00034);
    camera = new THREE.PerspectiveCamera(76, 1, 0.05, preset.far);
    const L = preset.id === 'low' ? LIGHT.plain : LIGHT.env;
    sky = createSky(renderer, scene, sunDir, preset.skyCube, L.env);
    sun = new THREE.DirectionalLight(0xfff0dd, L.sun);
    sun.position.copy(sunDir).multiplyScalar(30);
    hemi = new THREE.HemisphereLight(0xcfe0f2, 0x7a838a, L.hemi);
    if (preset.shadows > 0) { // a small shadow box around the player's boat (the prototype's numbers); layer 1 (vest, arms) casts too
      sun.castShadow = true;
      const sh = sun.shadow;
      sh.mapSize.set(preset.shadows * 2, preset.shadows * 2);
      sh.camera.left = -4; sh.camera.right = 4; sh.camera.top = 4; sh.camera.bottom = -4; sh.camera.near = 1; sh.camera.far = 70;
      sh.bias = -0.0004; sh.normalBias = 0.02; sh.radius = 3;
      sh.camera.layers.enable(1);
    }
    scene.add(sun, sun.target, hemi);
    skyBase = { bg: 1, env: L.env, sun: L.sun, hemi: L.hemi, fog: 0.00034, exposure: 0.5 }; skyOn = false;
    const f = feed();
    waves = new Waves(f.wind.base.dir, f.wind.base.speed);
    windKey = f.wind.base.dir + ':' + f.wind.base.speed;
    ocean = createOcean({ waves, sunDir, preset, fog: scene.fog });
    scene.add(ocean);
    cams = createCameras({ camera, waves, isLand: (x, y) => { const W = globalThis.KOS && globalThis.KOS.World, v = feed().venue; return !!(W && W.isLand && v && W.isLand(v, x, y)); }, reduced: () => { try { return !!globalThis.KOS.Storage.settings().reducedMotion; } catch (e) { return false; } } });
    cams.setMode(camId);
    views = new Map();
    layerHost = createLayerHost({ THREE, scene, ctx: { quality: () => preset }, warn: globalThis.__KOS_V3D_TEST ? m => console.warn(m) : null });
    if (f.course) marks = createMarks3d(scene, f); // a race: marks, lines and committee boats straight from the course
    addScenery();
    resize();
  }

  // the scenery arrives when its data has been fetched; a rebuilt or destroyed scene ignores a late arrival
  function addScenery() {
    const gen = ++sceneryGen, mine = scene;
    sceneryReady = loadSceneryData().then(d => {
      if (destroyed || gen !== sceneryGen || scene !== mine) return false;
      const W = globalThis.KOS && globalThis.KOS.World, f = feed();
      scenery = createScenery({ World: W, venue: f.venue || W.venues[W.ids[0]], roles: d.roles, baked: d.baked, preset });
      scene.add(scenery.group);
      parts.add(scenery);
      showCredit(true);
      return true;
    }).catch(e => { if (typeof console !== 'undefined') console.warn('[view3d] scenery data not loaded', e); return false; });
  }

  // the OSM credit (spec 7.5): shown whenever the baked layer is drawn, never intercepts a touch
  function showCredit(on) {
    if (typeof document === 'undefined') return;
    if (!on) { if (credit) { credit.remove(); credit = null; } return; }
    if (credit || !canvas.parentNode) return;
    credit = document.createElement('div');
    credit.className = 'v3d-credit';
    const tr = globalThis.KOS && globalThis.KOS.t;
    credit.textContent = tr ? tr('view3d.credit.osm') : '© OpenStreetMap contributors';
    credit.style.cssText = 'position:fixed;right:8px;bottom:6px;z-index:6;pointer-events:none;font:11px/1.2 system-ui,sans-serif;color:rgba(255,255,255,.92);text-shadow:0 0 3px rgba(0,0,0,.85),0 0 1px #000';
    canvas.parentNode.appendChild(credit);
  }

  function disposeScene() {
    sceneryGen++;
    for (const v of views.values()) disposeView(v);
    if (layerHost) { layerHost.dispose(); layerHost = null; }
    if (marks) { marks.dispose(); marks = null; }
    if (scenery) { parts.remove(scenery); scenery.dispose(); scenery = null; }
    showCredit(false);
    if (!scene) return;
    scene.traverse(o => {
      if (o === ocean) return;
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose());
    });
    if (ocean && ocean.dispose) ocean.dispose();
    if (sky) sky.dispose();
    scene = null; ocean = null; sky = null; views = new Map();
  }

  function disposeView(v) {
    if (v.wake) { v.wake.dispose(); v.wake = null; }
    if (v.spray) { v.spray.dispose(); v.spray = null; }
    v.model.dispose();
  }

  function boatView(b, isMe) {
    let v = views.get(b);
    if (!v) {
      v = { model: makeBoat(b, { isPlayer: isMe, index: views.size }), wake: null, spray: null };
      if (renderer.shadowMap.enabled) v.model.root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
      scene.add(v.model.root);
      views.set(b, v);
    }
    return v;
  }

  // one boat: hull on the waves, sail from the physics, wake and spray at the presets that have them (all visual, nothing written back)
  function poseBoat(b, v, dt, t, dist) {
    const m = v.model;
    m.root.visible = true;
    m.setGhost(!!b.ghost);
    if (m.setCrewMood && b.water != null) m.setCrewMood(b.capsized ? 'capsized' : (b.swamped || b.water > 0.05) ? 'swamped' : 'normal', b.water); // only boats that carry a `water` field (the RIB missions' dinghies): swamped sinks and turns the hull blue, capsized has the sailor in the water
    m.update(b, dt, { waves, t, isPlayer: b === feedMe, quality: preset, dist });
    const sp = b.capsized ? 0 : b.speed, fx = Math.sin(b.heading), fy = -Math.cos(b.heading);
    const rib = !!(b.cls && b.cls.motor); // a power boat: the big wake with a prop-wash patch, spray from both bow tubes (M4)
    if (preset.wake === 'none') { if (v.wake) { v.wake.dispose(); v.wake = null; } } else if (!v.wake) v.wake = createWake(scene, waves, rib ? { big: true } : undefined);
    if (preset.wake !== 'ribbon+sprites') { if (v.spray) { v.spray.dispose(); v.spray = null; } } else if (!v.spray) v.spray = createSpray(scene);
    const len = (b.cls && b.cls.length) || 2.31, thr = rib ? Math.abs(b.throttle || 0) : 0;
    const planeK = rib ? (m.info && m.info.planeK ? m.info.planeK() : (b.planing ? 1 : 0)) : 0; // 0..1, eased by the model
    if (v.wake) v.wake.update(dt, t, { x: b.x, z: b.y, heading: b.heading, speed: sp, sternX: b.x - fx * len / 2, sternZ: b.y - fy * len / 2, size: 1 + 0.6 * planeK, wash: thr > 0.02 ? Math.min(1, 0.3 + thr) : 0 });
    if (v.spray) v.spray.update(dt, { bowX: b.x + fx * len / 2, bowY: m.pose.heave + (rib ? 0.3 : 0.15), bowZ: b.y + fy * len / 2, fwdX: fx, fwdZ: fy, rx: -fy, rz: fx, speed: sp, slam: Math.min(1, m.slam), spread: rib ? 0.62 : 0.4, back: rib ? 0.9 : 0 });
  }
  // a stand-in for the player's model when `me` is a hidden anchor and the feed names no visible camera focus: just a pose for the camera
  const anchor = { root: new THREE.Object3D(), head: new THREE.Vector3(0, 1.2, 0), pose: { heave: 0 } };
  function anchorModel(me) { anchor.root.position.set(me.x, 0, me.y); anchor.root.rotation.set(0, -me.heading, 0); return anchor; }
  function hideView(v) { v.model.root.visible = false; if (v.wake) { v.wake.dispose(); v.wake = null; } if (v.spray) { v.spray.dispose(); v.spray = null; } }

  // the sky of a mission that darkens (feed.sky = { dark 0..1, flash }): the squall dims sky, sun and fill light and greys the haze; lightning is a ramped burst (flash.js, the
  // photosensitivity rule) that brightens them for a moment. A feed without `sky` is the plain day; leaving a sky restores it exactly.
  function applySky(sk, dt) {
    const lv = flash.step(dt, sk ? sk.flash : 0);
    if (!sk && !skyOn) return;
    const d = sk ? clamp01(sk.dark) : 0, B = skyBase;
    skyOn = !!sk || lv > 0; skyDark = d;
    scene.backgroundIntensity = (1 - 0.62 * d) + 0.6 * lv;
    if (B.env > 0) scene.environmentIntensity = B.env * (1 - 0.55 * d) + B.env * 0.8 * lv;
    sun.intensity = B.sun * (1 - 0.7 * d) + B.sun * 0.5 * lv;
    hemi.intensity = B.hemi * (1 - 0.35 * d) + (0.8 + B.hemi * 0.5) * lv;
    fogCol.set(HAZE).lerp(STORM_COL, d).lerp(WHITE_COL, 0.5 * lv);
    scene.fog.color.copy(fogCol); scene.fog.density = B.fog * (1 + 0.9 * d);
    renderer.setClearColor(fogCol, 1);
    renderer.toneMappingExposure = B.exposure * (1 - 0.15 * d);
    if (ocean && ocean.setSky) ocean.setSky(scene.fog, d);
  }

  function frame(alpha) {
    if (lost && !destroyed) return true; // context lost: 3D is still the active view (2D canvas hidden); nothing to draw until restore
    if (destroyed || !scene) return false;
    const f = feed();
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, Math.max(0.001, lastT ? now - lastT : 0.016));
    lastT = now;
    const wall = performance.now();
    if (probe) {
      const pick = lastWall ? probe.add(wall - lastWall) : null;
      if (pick) { probe = null; pending = () => { setQuality(pick); if (opts.onProbe) opts.onProbe(pick); }; }
    } else if (gov && lastWall) gov.tick(wall - lastWall);
    lastWall = wall;
    const t = f.t || 0;
    const wk = f.wind.base.dir + ':' + f.wind.base.speed;
    if (wk !== windKey) { windKey = wk; waves.set(f.wind.base.dir, f.wind.base.speed); }
    const me = f.me;
    feedMe = me;
    // which boats are drawn: never hidden ones; ghosts (a boat that finished a while ago) at high and med only; at low the player and the nearest AI boats up to aiMax
    const cx = camera.position.x, cz = camera.position.z, dOf = b => Math.hypot(b.x - cx, b.y - cz);
    const draw = new Set();
    for (const b of f.boats) if (!b.hidden && !(b.ghost && preset.id === 'low')) draw.add(b);
    if (draw.size > preset.aiMax) {
      const ai = [...draw].filter(b => b !== me).sort((p, q) => dOf(p) - dOf(q));
      for (const b of ai.slice(Math.max(0, preset.aiMax - (draw.has(me) ? 1 : 0)))) draw.delete(b);
    }
    for (const b of f.boats) {
      if (draw.has(b)) poseBoat(b, boatView(b, b === me), dt, t, dOf(b));
      else { const v = views.get(b); if (v) hideView(v); }
    }
    // boats that left the feed are disposed now (never `me`); a hidden anchor `me` (live watch) gets no model and no pose
    if (views.size) {
      let present = null;
      for (const [b, v] of views) {
        if (b === me) continue;
        if (!present) present = new Set(f.boats);
        if (!present.has(b)) { disposeView(v); scene.remove(v.model.root); views.delete(b); }
      }
    }
    let mv = null;
    if (me.hidden) { const hv = views.get(me); if (hv) hideView(hv); } else mv = boatView(me, true);
    const fcam = f.cam || null, fc = fcam && fcam.focus, fv = fc && views.get(fc);
    // the camera actually in use: a mode can force one, and the cockpit is only the player's own eye (spec 5.1)
    const effCam = fcam && IDS.includes(fcam.force) ? fcam.force : camId, ownEye = !fc || fc === me, camNow = effCam === 'cockpit' && !ownEye ? 'chase' : effCam;
    const camModel = (fv && fv.model.root.visible && fv.model) || (mv && mv.model) || anchorModel(me);
    camModel.root.updateMatrixWorld(true);
    camera.layers.enable(0); if (camNow === 'cockpit') camera.layers.disable(1); else camera.layers.enable(1); // the player's vest and arms show from outside only
    applySky(f.sky || null, dt);
    if (layerHost) layerHost.update(f.layers, t, dt, waves, f);
    if (ocean.setVenue) ocean.setVenue(f.venue);
    if (marks && f.course) { marks.update(t, waves, f.wind.dir != null ? f.wind.dir : f.wind.base.dir, f.hud.nextMark()); if (preset.id === 'low') marks.beacon.visible = false; } // the beacon is high and med only (spec 11.2)
    if (poseOverride) {
      const p = poseOverride;
      camera.position.set(p.x, p.eye, p.y); camera.lookAt(p.tx, p.th, p.ty);
      if (p.fov && camera.fov !== p.fov) { camera.fov = p.fov; camera.updateProjectionMatrix(); }
    } else {
      cams.update(dt, { me, model: camModel, t, windDir: f.wind.dir != null ? f.wind.dir : f.wind.base.dir, course: f.course, phase: f.state && f.state.phase, focus: fc || null, frame: fcam && fcam.frame || null, force: fcam && fcam.force || null });
    }
    camera.updateMatrixWorld(true);
    if (hud) hud.update(f, dt, camera);
    if (minimap) minimap.update(f, dt);
    centre.set(me.x, 0, me.y);
    if (sun.castShadow) { sun.target.position.set(me.x, 0, me.y); sun.position.copy(sunDir).multiplyScalar(30).add(sun.target.position); } // the shadow box follows the player
    if (scenery) scenery.update(camera.position, now);
    ocean.update(t, camera.position, centre);
    renderer.render(scene, camera);
    if (pending) { const run = pending; pending = null; run(); }
    return true;
  }

  function resize() {
    if (destroyed) return;
    const w = Math.max(1, canvas.clientWidth | 0), h = Math.max(1, canvas.clientHeight | 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, preset.dprCap));
    renderer.setSize(w, h, false);
    if (minimap) minimap.resize();
    if (hud) hud.resize();
    if (camera) {
      const a = w / h;
      camera.aspect = a;
      camera.fov = fovFor(a);
      camera.far = preset.far;
      camera.updateProjectionMatrix();
    }
  }

  function setCamera(id) { if (IDS.includes(id)) { camId = id; if (cams) cams.setMode(id); } return camId; }

  function setQuality(id) {
    const next = setPreset(id);
    if (next === preset) return preset.id;
    preset = next;
    if (gov && gov.preset !== next.id) gov.preset = next.id; // a step from outside (a Perf.level drop) restarts the window
    parts.apply(next);
    if (sun) sun.castShadow = next.shadows > 0 && renderer.shadowMap.enabled;
    if (scene) {
      scene.remove(ocean);
      if (ocean.dispose) ocean.dispose();
      ocean = createOcean({ waves, sunDir, preset, fog: scene.fog });
      scene.add(ocean);
    }
    resize();
    return preset.id;
  }

  function onLost(e) {
    e.preventDefault();
    lost = true; lostCount++;
    if (lostCount >= 2 && opts.onGiveUp) opts.onGiveUp('context');
  }
  function onRestored() {
    if (destroyed) return;
    disposeScene(); buildScene(); lost = false; // rare: simplest is to rebuild everything
  }
  // look-drag (spec 10): a mouse drag or a touch that begins on the layer background, never inside the controls (.kc: tiller, sheet, buttons) or
  // another panel. Bubbling phase, no pointer capture: the controls stop their own pointerdown, so a touch that starts on one never gets here.
  const layer = host && host.layer;
  const NOLOOK = '.kc,.race-board,.race-panel,.v3d-map,.v3d-camchip,.play-chrome,.pc-chip,button,a,input,select,textarea,[role="dialog"]';
  function onLookMove(e) {
    if (!lookPtr || e.pointerId !== lookPtr.id) return;
    cams.lookBy(e.clientX - lookPtr.x, e.clientY - lookPtr.y);
    lookPtr.x = e.clientX; lookPtr.y = e.clientY;
  }
  function onLookUp(e) {
    if (!lookPtr || e.pointerId !== lookPtr.id) return;
    lookPtr = null; if (cams) cams.endLook();
    window.removeEventListener('pointermove', onLookMove); window.removeEventListener('pointerup', onLookUp); window.removeEventListener('pointercancel', onLookUp);
  }
  function onLookDown(e) {
    if (lookPtr || !cams || (e.pointerType === 'mouse' && e.button !== 0)) return;
    const tg = e.target;
    if (tg !== layer || (tg.closest && tg.closest(NOLOOK))) return;
    lookPtr = { id: e.pointerId, x: e.clientX, y: e.clientY };
    cams.beginLook();
    window.addEventListener('pointermove', onLookMove); window.addEventListener('pointerup', onLookUp); window.addEventListener('pointercancel', onLookUp);
  }
  if (layer) layer.addEventListener('pointerdown', onLookDown);
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  buildScene();
  if (layer && typeof document !== 'undefined') { // the HUD additions and the minimap live in the mode's layer, above the canvas, below the controls
    const KOS_ = globalThis.KOS, tr = KOS_ && KOS_.t ? k => KOS_.t(k) : k => k, f0 = feed(), W = KOS_ && KOS_.World;
    hud = createHud({ layer, tr });
    minimap = createMinimap({ layer, World: W, venue: f0.venue || (W && W.venues[W.ids[0]]), course: f0.course, me: f0.me, tr });
    minimap.show(mapOn);
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (hud) { hud.dispose(); hud = null; }
    if (minimap) { minimap.dispose(); minimap = null; }
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis);
    if (layer) layer.removeEventListener('pointerdown', onLookDown);
    lookPtr = { id: -1 }; onLookUp({ pointerId: -1 });
    canvas.removeEventListener('webglcontextlost', onLost);
    canvas.removeEventListener('webglcontextrestored', onRestored);
    disposeScene();
    renderer.dispose();
    try { renderer.forceContextLoss(); } catch (e) { /* already gone */ }
  }

  const api = {
    frame, resize, setCamera, setQuality, destroy, parts,
    /** The class ids the feed needs models for (see classesOf below). */
    classesOf,
    text(str, color, x, y) { const me = feedMe; if (hud && (x == null || !me || Math.hypot(x - me.x, y - me.y) < 25)) hud.text(str, color); },
    toggleMap() { if (!minimap) return null; mapOn = minimap.toggle(); return mapOn; },
    get preset() { return preset.id; },
    get probing() { return !!probe; },
    debug: {
      get renderer() { return renderer; }, get scenery() { return scenery; }, get sceneryReady() { return sceneryReady; }, get camera() { return camera; }, get marks() { return marks; }, get views() { return views; }, get layers() { return layerHost; }, get cam() { return cams; }, get hud() { return hud; }, get minimap() { return minimap; }, get waves() { return waves; }, get sky() { return { on: skyOn, dark: skyDark, flash: flash.level, bg: scene ? scene.backgroundIntensity : 1, sun: sun ? sun.intensity : 0, hemi: hemi ? hemi.intensity : 0, fog: scene ? scene.fog.color.getHex() : 0 }; },
      // fixed camera pose for tests and reference shots: {x, y, eye, tx, ty, th, fov} in game metres (y south), or null to release it
      setPose(p) { poseOverride = p || null; if (!p) resize(); }, get scene() { return scene; }, loseContext() { loseExt = renderer.getContext().getExtension('WEBGL_lose_context'); if (loseExt) loseExt.loseContext(); return !!loseExt; }, restoreContext() { if (loseExt) loseExt.restoreContext(); } }, // getExtension returns null while the context is lost: keep it
  };
  if (opts.preserveDrawingBuffer && typeof window !== 'undefined') window.__v3dView = api; // tests only (the page sets __KOS_V3D_TEST): reach the view for fixed poses
  return api;
}

/** The class ids a feed needs models for: feed.classes, else the classes of feed.boats. */
export function classesOf(f) {
  if (!f) return [];
  if (Array.isArray(f.classes)) return f.classes.slice();
  return [...new Set((f.boats || []).map(b => b.cls && b.cls.id).filter(Boolean))];
}
/** Load the models of the given classes (never rejects). The facade awaits this before create(), which itself never awaits. */
export function preload(ids) { return preloadClasses(ids); }
export { PRESETS };
