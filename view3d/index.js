// KØS SEJL 3D - index.js: the lazy bundle's entry. The only module that touches three.js besides ocean.js.
//   create(host, feed, opts) -> { frame(alpha) -> bool, resize(), setCamera(id), setQuality(preset), destroy(), debug }
//     host   the mode's host (read only; not used for drawing)
//     feed   function returning the mode's view feed ({boats, me, wind, t, clsId, ...}); read every frame, never written
//     opts   { canvas, preset: 'high'|'med'|'low', onGiveUp(reason), onQuality(id) (the FPS governor stepped down), govern (default true),
//              preserveDrawingBuffer (tests only) }
// quality.js owns frame-cost control (spec 13.3): frame() feeds its governor. Scenery registers with parts.add({ setPreset(preset) }).
// The bundle holds no simulation state. S4 draws sky, water and a placeholder boat; S6 adds the first half of the scenery (scenery.js: land,
// quay, moles, boardwalk, jetties, pontoons, slip, green; its data is fetched lazily from ./data/, same origin); boats, marks and HUD come later.
import * as THREE from './vendor/three.module.min.js';
import { PRESETS, setPreset, createGovernor, createParts } from './quality.js';
import { Waves, createOcean, createSky, sunDirection } from './ocean.js';
import { createScenery } from './scenery.js';

// the data the scenery needs, fetched once per page (same-origin; the service worker's view3d cache serves it offline)
let dataPromise = null;
function loadSceneryData() {
  if (!dataPromise) {
    const get = n => fetch(new URL('./data/' + n, import.meta.url)).then(r => { if (!r.ok) throw new Error(n + ' ' + r.status); return r.json(); });
    dataPromise = Promise.all([get('roles.json'), get('scenery-true.json')]).then(([roles, baked]) => ({ roles, baked }), e => { dataPromise = null; throw e; });
  }
  return dataPromise;
}

const HAZE = 0xb7c9d6;
const SUN_AZ = 245, SUN_EL = 33;

/** A placeholder Optimist-sized boat (hull, mast, sail): replaced by the real model in step S8. */
function placeholderBoat(len, beam, color) {
  const root = new THREE.Group(), boat = new THREE.Group();
  root.add(boat);
  const sh = new THREE.Shape(); // plan view: x = beam, y = along the boat (bow at -y)
  const hl = len / 2, hb = beam / 2;
  sh.moveTo(0, -hl); sh.quadraticCurveTo(hb * 1.05, -hl * 0.45, hb, hl * 0.55); sh.lineTo(hb * 0.8, hl); sh.lineTo(-hb * 0.8, hl); sh.lineTo(-hb, hl * 0.55); sh.quadraticCurveTo(-hb * 1.05, -hl * 0.45, 0, -hl);
  const hullGeo = new THREE.ExtrudeGeometry(sh, { depth: 0.3, bevelEnabled: false });
  hullGeo.rotateX(Math.PI / 2); // plan y -> world z, extrusion -> -y ... then lift so the deck sits at 0.3
  hullGeo.translate(0, 0.3, 0);
  const hull = new THREE.Mesh(hullGeo, new THREE.MeshStandardMaterial({ color, roughness: 0.6 }));
  boat.add(hull);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.025, 2.6, 6), new THREE.MeshBasicMaterial({ color: 0xd9dde0 }));
  mast.position.set(0, 1.6, -len * 0.18);
  boat.add(mast);
  const sailPivot = new THREE.Group();
  sailPivot.position.set(0, 0.45, -len * 0.18);
  const tri = new THREE.Shape(); tri.moveTo(0, 0); tri.lineTo(0, 2.0); tri.lineTo(1.35, 0.05); tri.closePath();
  const sailGeo = new THREE.ShapeGeometry(tri);
  sailGeo.rotateY(Math.PI / 2); // luff on the mast, leech towards the stern (+z)
  sailGeo.rotateY(Math.PI);
  const sail = new THREE.Mesh(sailGeo, new THREE.MeshBasicMaterial({ color: 0xfff6e6, side: THREE.DoubleSide }));
  sailPivot.add(sail);
  boat.add(sailPivot);
  root.userData = { sailPivot };
  return root;
}

export function create(host, feed, opts) {
  opts = opts || {};
  const canvas = opts.canvas;
  let preset = setPreset(opts.preset || 'med');
  let renderer = null, scene = null, camera = null, ocean = null, sky = null, sun = null, hemi = null, waves = null;
  let views = new Map();
  let camId = opts.camera || 'chase';
  let lost = false, lostCount = 0, destroyed = false;
  let lastT = 0, windKey = '', lastWall = 0, pending = null;
  let scenery = null, sceneryGen = 0, credit = null, poseOverride = null, sceneryReady = Promise.resolve(false);
  const parts = createParts(preset);
  const gov = opts.govern === false ? null : createGovernor({
    preset: preset.id,
    // decisions are carried out after the frame has drawn: a give-up closes (destroys) this view, a step rebuilds the ocean
    onStep: id => { pending = () => { setQuality(id); if (opts.onQuality) opts.onQuality(id); }; },
    onGiveUp: () => { pending = () => { if (opts.onGiveUp) opts.onGiveUp('slow'); }; },
  });
  const onVis = () => { if (gov) gov.reset(); lastWall = 0; };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);

  const sunDir = sunDirection(SUN_AZ, SUN_EL);
  const tmp = new THREE.Vector3(), look = new THREE.Vector3(), centre = new THREE.Vector3();

  renderer = new THREE.WebGLRenderer({ canvas, antialias: preset.antialias, powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.preserveDrawingBuffer });
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.5;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(new THREE.Color(0xc4d3de), 1); // the water mirror's clip plane cuts the dome below the horizon: clear to haze, not black

  function buildScene() {
    scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(HAZE, 0.00034);
    camera = new THREE.PerspectiveCamera(76, 1, 0.05, preset.far);
    sky = createSky(renderer, scene, sunDir, preset.skyCube);
    sun = new THREE.DirectionalLight(0xfff0dd, 3.4);
    sun.position.copy(sunDir).multiplyScalar(30);
    hemi = new THREE.HemisphereLight(0xcfe0f2, 0x7a838a, 2.6);
    scene.add(sun, hemi);
    const f = feed();
    waves = new Waves(f.wind.base.dir, f.wind.base.speed);
    windKey = f.wind.base.dir + ':' + f.wind.base.speed;
    ocean = createOcean({ waves, sunDir, preset, fog: scene.fog });
    scene.add(ocean);
    views = new Map();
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

  function boatView(b, isMe) {
    let v = views.get(b);
    if (!v) {
      const len = (b.cls && b.cls.length) || 2.3, beam = (b.cls && b.cls.beam) || 1.13;
      const colour = isMe ? 0x1f5fbf : 0xc8102e;
      v = { root: placeholderBoat(len, beam, colour), pose: { heave: 0, pitch: 0, roll: 0 }, len };
      scene.add(v.root);
      views.set(b, v);
    }
    return v;
  }

  function poseBoat(b, v, dt, t) {
    const sn = Math.sin(b.heading), cs = -Math.cos(b.heading); // forward (x, z)
    const hb = waves.height(b.x + sn, b.y + cs, t), hs = waves.height(b.x - sn, b.y - cs, t);
    const hp = waves.height(b.x - cs * 0.5, b.y + sn * 0.5, t), hr = waves.height(b.x + cs * 0.5, b.y - sn * 0.5, t);
    const hc = waves.height(b.x, b.y, t);
    const k = 1 - Math.exp(-dt / 0.2);
    const p = v.pose;
    p.heave += ((hb + hs + hp + hr + hc) / 5 - 0.06 - (b.capsized ? 0.15 : 0) - p.heave) * k;
    p.pitch += (Math.atan2(hb - hs, 2.0) * 0.9 - p.pitch) * k;
    p.roll += (Math.atan2(hr - hp, 1.0) * 0.7 - p.roll) * k;
    v.root.position.set(b.x, p.heave, b.y);
    v.root.rotation.set(p.pitch, -b.heading, -(b.heel || 0) + p.roll, 'YXZ');
    v.root.userData.sailPivot.rotation.y = -(b.boom || 0);
  }

  function frame(alpha) {
    if (lost && !destroyed) return true; // context lost: 3D is still the active view (2D canvas hidden); nothing to draw until restore
    if (destroyed || !scene) return false;
    const f = feed();
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, Math.max(0.001, lastT ? now - lastT : 0.016));
    lastT = now;
    const wall = performance.now();
    if (gov && lastWall) gov.tick(wall - lastWall);
    lastWall = wall;
    const t = f.t || 0;
    const wk = f.wind.base.dir + ':' + f.wind.base.speed;
    if (wk !== windKey) { windKey = wk; waves.set(f.wind.base.dir, f.wind.base.speed); }
    const me = f.me;
    for (const b of f.boats) poseBoat(b, boatView(b, b === me), dt, t);
    const mv = views.get(me);
    if (poseOverride) {
      const p = poseOverride;
      camera.position.set(p.x, p.eye, p.y); camera.lookAt(p.tx, p.th, p.ty);
      if (p.fov && camera.fov !== p.fov) { camera.fov = p.fov; camera.updateProjectionMatrix(); }
    } else if (camId === 'cockpit') {
      tmp.set(0, 0.9, 0.2); mv.root.localToWorld(tmp); camera.position.copy(tmp);
      look.set(0, 0.8, -6); mv.root.localToWorld(look); camera.lookAt(look);
    } else {
      const sn = Math.sin(me.heading), cs = -Math.cos(me.heading);
      camera.position.set(me.x - sn * 6, mv.pose.heave + 2.1, me.y - cs * 6);
      camera.lookAt(me.x + sn * 2, mv.pose.heave + 0.6, me.y + cs * 2);
    }
    centre.set(me.x, 0, me.y);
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
    if (camera) {
      const a = w / h;
      camera.aspect = a;
      camera.fov = a < 1 ? 88 : a > 1.9 ? 66 : 76;
      camera.far = preset.far;
      camera.updateProjectionMatrix();
    }
  }

  function setCamera(id) { if (id === 'cockpit' || id === 'chase') camId = id; return camId; }

  function setQuality(id) {
    const next = setPreset(id);
    if (next === preset) return preset.id;
    preset = next;
    if (gov && gov.preset !== next.id) gov.preset = next.id; // a step from outside (a Perf.level drop) restarts the window
    parts.apply(next);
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
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  buildScene();

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis);
    canvas.removeEventListener('webglcontextlost', onLost);
    canvas.removeEventListener('webglcontextrestored', onRestored);
    disposeScene();
    renderer.dispose();
    try { renderer.forceContextLoss(); } catch (e) { /* already gone */ }
  }

  const api = {
    frame, resize, setCamera, setQuality, destroy, parts,
    get preset() { return preset.id; },
    debug: {
      get renderer() { return renderer; }, get scenery() { return scenery; }, get sceneryReady() { return sceneryReady; }, get camera() { return camera; },
      // fixed camera pose for tests and reference shots: {x, y, eye, tx, ty, th, fov} in game metres (y south), or null to release it
      setPose(p) { poseOverride = p || null; if (!p) resize(); }, get scene() { return scene; }, loseContext() { const x = renderer.getContext().getExtension('WEBGL_lose_context'); if (x) x.loseContext(); return !!x; }, restoreContext() { const x = renderer.getContext().getExtension('WEBGL_lose_context'); if (x) x.restoreContext(); } },
  };
  if (opts.preserveDrawingBuffer && typeof window !== 'undefined') window.__v3dView = api; // tests only (the page sets __KOS_V3D_TEST): reach the view for fixed poses
  return api;
}

export { PRESETS };
