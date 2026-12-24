// KØS SEJL 3D - index.js: the lazy bundle's entry. The only module that touches three.js besides ocean.js.
//   create(host, feed, opts) -> { prepare() -> Promise (the shaders linked, before the first frame), frame(alpha) -> bool, resize(), setCamera(id), setQuality(preset), setGyro(on) (look by moving the phone, gyro.js), recentre(), destroy(), debug }
//     host   the mode's host (read only; not used for drawing)
//     feed   function returning the mode's view feed ({boats, me, wind, t, clsId, ...}); read every frame, never written
//     opts   { canvas, preset: 'high'|'med'|'low', onGiveUp(reason), onQuality(id) (the FPS governor stepped down), govern (default true),
//              preserveDrawingBuffer (tests only), probe (true: the GPU probe, see quality.js: the first PROBE.frames frames decide the preset,
//              the governor sleeps meanwhile), onProbe(id) (the probe decided; the preset has been applied),
//              sharp (open at this device pixel ratio or the next lower rung, see quality.js DPR_RUNGS), onSharp(id, dpr) (the rung changed) }
// quality.js owns frame-cost control (spec 13.3): frame() feeds its governor. Scenery registers with parts.add({ setPreset(preset) }).
// The bundle holds no simulation state. S4 draws sky and water; S6/S7 the scenery (scenery.js; its data is fetched lazily from ./data/, same origin);
// S8 the boats (boats/registry.js models posed by rig.js, wake and spray from effects.js) and, in a race, the marks, lines and committee boats
// (marks3d.js, read straight from feed.course); cameras, input and the 3D HUD come later.
import * as THREE from './vendor/three.module.min.js';
import { createGyro } from './gyro.js';
import { PRESETS, setPreset, createGovernor, createParts, createProbe, buildLadder } from './quality.js';
import { Waves, createOcean, createSky, sunDirection, NIGHT_SUN_EL, releaseShared } from './ocean.js';
import { createScenery } from './scenery.js';
import { createBoatScenery } from './boatscenery.js';
import * as BL from './boatlife.js';
import { make as makeBoat, preload as preloadClasses, has as hasClass } from './boats/registry.js';
import { createLayerHost } from './layers/host.js';
import { createMarks3d } from './marks3d.js';
import { createWake, createSpray, glowSprite } from './effects.js';
import { createCameras, fovFor, IDS } from './cameras.js';
import { createMinimap } from './minimap.js';
import { createHud } from './hud.js';
import { createFlash } from './flash.js';
import { createWindMark } from './windmark.js';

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
// the overview (the ••• menu's Overblik, the map button, key M: KOS.SailScene.view.overview): a top-down camera high over the player, the course, the marks and the zones; ov eases 0..1 both ways (per view)
const OV = { cx: 0, cy: 0, x0: 0, x1: 0, y0: 0, y1: 0 };
function ovPoint(x, y, r) { if (!isFinite(x) || !isFinite(y)) return; r = r > 0 && r < 80 ? r : 0; if (x - r < OV.x0) OV.x0 = x - r; if (x + r > OV.x1) OV.x1 = x + r; if (y - r < OV.y0) OV.y0 = y - r; if (y + r > OV.y1) OV.y1 = y + r; }
let mapPhone = false; // the same on a phone, where it starts hidden (the ••• menu's Kort row shows it)
const HAZE = 0xb7c9d6, STORM_FOG = 0x56606c;
const STORM_COL = new THREE.Color(STORM_FOG), WHITE_COL = new THREE.Color(0xffffff);
const clamp01 = v => (v < 0 ? 0 : v > 1 ? 1 : v);
// The player's profile for the sailor look (age and avatar), read locally only; a missing or throwing KOS.Storage.profile() gives null and the seeded look.
const guardedProfile = () => { try { const K = globalThis.KOS; return K && K.Storage && K.Storage.profile ? K.Storage.profile() : null; } catch (e) { return null; } };
const SUN_AZ = 245, SUN_EL = 33;
// the night preset (spec 7.3, M8a): sun 8 degrees down (the sky is baked for it the first time it is needed), sun x0.05, hemisphere x0.25 and blue, dark denser fog, a moon
// directional light x0.18 so hulls keep their shape, 800 stars (high only), a moon streak on the water, the lantern (feed.lantern { r, color }: one PointLight at high and med, a glow sprite + vignette at low)
const NIGHT = { sunK: 0.05, hemiK: 0.25, moonK: 0.18, fog: 0x15233f, fogDense: 0.8, stars: 800, skyDim: 0.15, exposure: 0.7 };
const NIGHT_FOG = new THREE.Color(NIGHT.fog), HEMI_NIGHT = new THREE.Color(0x3d5799), GROUND_NIGHT = new THREE.Color(0x10182a), MOON_COL = 0x9db4ff;
const moonDir = sunDirection(160, 32);
function nightOf(f) { const v = typeof f.night === 'function' ? +f.night() : 0; return v > 0 ? (v < 1 ? v : 1) : 0; }
/** 800 stars on the upper sky (a seeded pattern, canvas-free: Points), radius 900 m around the camera. */
function makeStars() {
  const n = NIGHT.stars, pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let a = 20261206; const R = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
  for (let i = 0; i < n; i++) {
    const y = 0.06 + R() * 0.94, r = Math.sqrt(1 - y * y), ph = R() * Math.PI * 2, k = 0.55 + 0.45 * R() * R();
    pos.set([Math.cos(ph) * r * 900, y * 900, Math.sin(ph) * r * 900], i * 3);
    const w = R(); col.set([k * (0.85 + 0.15 * w), k * 0.92, k * (1 - 0.2 * w)], i * 3);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const pts = new THREE.Points(g, new THREE.PointsMaterial({ size: 2.4, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false }));
  pts.frustumCulled = false; pts.renderOrder = -1; pts.name = 'stars';
  return pts;
}
function moonTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.3, 'rgba(244,246,255,1)'); gr.addColorStop(0.36, 'rgba(210,222,255,0.55)'); gr.addColorStop(0.7, 'rgba(160,185,255,0.12)'); gr.addColorStop(1, 'rgba(160,185,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// lighting (Q1): high and med light the boats like the prototype, with the sky's PMREM as environment (white sails stay white) and gentle direct light;
// low skips the PMREM and keeps the older strong sun + hemisphere. Chosen when the scene is built; a later step down keeps its lights.
const LIGHT = { env: { env: 0.7, sun: 2.4, hemi: 0.5 }, plain: { env: 0, sun: 3.4, hemi: 2.6 } };

export function create(host, feed, opts) {
  opts = opts || {};
  const canvas = opts.canvas;
  let preset = setPreset(opts.preset || 'med');
  const seaKey = w => (w.sea ? w.sea.windKey : w.base.dir + ':' + w.base.speed); // changes when the wind (or the mission's sea override) changes
  let renderer = null, scene = null, camera = null, ocean = null, sky = null, sun = null, hemi = null, waves = null;
  let ov = 0, ovCam = null, views = new Map(), marks = null, layerHost = null, windMark = null, phoneMap = false;
  // the DOM boxes a 3D label must stay clear of (zones.js fades a STOP pill that a coach bubble covers): the coach while it is on screen
  function coachBoxes() {
    const out = [];
    if (typeof document === 'undefined') return out;
    for (const c of document.querySelectorAll('.coach.in')) { const cs = getComputedStyle(c), r = c.getBoundingClientRect(); if (cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0.05 && r.width > 0) out.push(r); }
    return out;
  }
  // the boxes the wind label keeps off (windmark.js): the top bar, the mode's cards, the 3D compass and trim dial, the map, the controls and the coach
  const HUD_CARDS = '.hud,.dock-meter,.dock-act,.dock-warn,.race-panel,.v3d-compass,.v3d-trim,.v3d-map,.dots-btn,.kc-tiller,.kc-slider,.kc-snap,.kc-btn,.kc-auto,.kc-pad,.kc-wheel,.kc-joy,.coach.in';
  function hudScreen() {
    const out = [];
    if (typeof document !== 'undefined') for (const c of document.querySelectorAll(HUD_CARDS)) {
      const r = c.getBoundingClientRect(); if (!(r.width > 0 && r.height > 0) || r.width > window.innerWidth * 0.9) continue;
      const cs = getComputedStyle(c); if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) < 0.05) continue;
      out.push(r);
    }
    return { rect: canvas.getBoundingClientRect(), cover: out };
  }
  let agentViews = new Map(), agGen = 0, agQual = null, agQualFor = null, agLayersOn = false; // the boat scenery's agents (B4a): a private view map keyed by the agent, rendered through the same poseBoat / wake / spray / dispose paths
  const agLayer = { key: 'scenery-vessels', type: 'vessels', list: null }, agLayers = [], agFwd = new THREE.Vector3();
  let camId = IDS.includes(opts.camera) ? opts.camera : 'cockpit', cams = null, lookPtr = null, hud = null, minimap = null;
  let lost = false, lostCount = 0, destroyed = false, loseExt = null;
  // the low preset merges the scenery's and the feed's boats' meshes of one look (meshmerge.js); #v3dmerge=0 switches that off (before / after shots and diagnosing)
  const mergeLow = !(typeof location !== 'undefined' && /[#&?]v3dmerge=0/.test(location.href));
  let skyBase = null, skyOn = false, skyDark = 0, nightK = 0, nightLive = false, nightObjs = null, lantern = null, hemiCols = null, sceneryNight = false;
  const fogCol = new THREE.Color(), flash = createFlash(() => { try { return !!globalThis.KOS.Storage.settings().reducedMotion; } catch (e) { return false; } });
  let fno = 0; // drawn-frame counter: far agents are posed on every fourth one (syncAgents)
  let feedMe = null, lastT = 0, windKey = '', lastWall = 0, pending = null, dry = false, prepared = false; // dry: frame() builds and poses everything but draws nothing (prepare)
  let scenery = null, boatScenery = null, sceneryGen = 0, credit = null, poseOverride = null, sceneryReady = Promise.resolve(false);
  // the wind arrow and the masthead windex (windmark.js); opts.windArrow() is the 2D setting (scene.showWindArrow: false hides the 2D arrow, so it hides this too)
  const wc = { screen: hudScreen, me: null, model: null, camera: null, cam: 'chase', waves: null, t: 0, dt: 0, wind: null, on: true };
  const windOn = () => { try { return !opts.windArrow || opts.windArrow() !== false; } catch (e) { return true; } };
  const windTr = k => { const K = globalThis.KOS; return K && K.t ? String(K.t(k)) : 'WIND'; };
  const windFmt = v => { const K = globalThis.KOS; return K && K.U && K.U.windTxt ? K.U.windTxt(v) : Math.round(v) + ' kn'; };
  const parts = createParts(preset);
  // the sharpness each preset starts at (a phone draws Medium close to its own resolution: dprCapMobile, the picture was blurry at 1.25)
  const baseDpr = id => { const p = PRESETS[id], phone = !!(globalThis.KOS && globalThis.KOS.Perf && globalThis.KOS.Perf.mobile); return Math.min(globalThis.devicePixelRatio || 1, phone && p.dprCapMobile ? p.dprCapMobile : p.dprCap); };
  const told = () => { if (opts.onSharp && gov) opts.onSharp(gov.preset, gov.dpr); }; // the app remembers the rung for the next open in this session
  const gov = opts.govern === false ? null : createGovernor({
    preset: preset.id, ladder: buildLadder(preset.id, baseDpr), startDpr: opts.sharp,
    // decisions are carried out after the frame has drawn: a give-up closes (destroys) this view, a step rebuilds the ocean
    onStep: id => { pending = () => { setQuality(id); told(); if (opts.onQuality) opts.onQuality(id); }; },
    // a slow view first draws fewer pixels (quality.js DPR_RUNGS): only a resize, no rebuild and no toast
    onSharp: dpr => { pending = () => { sharp = dpr; resize(); told(); }; },
    // a desktop steps up again when the slow spell is over; a phone does not (it was slow from heat, and heats up again)
    onRaise: opts.onRaise ? id => { pending = () => { setQuality(id); told(); opts.onRaise(id); }; } : null,
    onHeld: id => { if (opts.onHeld) opts.onHeld(id); },
    onGiveUp: () => { pending = () => { if (opts.onGiveUp) opts.onGiveUp('slow'); }; },
  });
  let sharp = gov ? gov.dpr : null; // the device pixel ratio drawn at; null = the preset's own cap
  let probe = opts.probe ? createProbe(preset.id) : null;
  const onVis = () => { if (gov) gov.reset(); if (probe) probe.reset(); lastWall = 0; };
  if (typeof document !== 'undefined') document.addEventListener('visibilitychange', onVis);

  const sunDir = sunDirection(SUN_AZ, SUN_EL), nightSunDir = sunDirection(SUN_AZ, NIGHT_SUN_EL);
  const tmp = new THREE.Vector3(), look = new THREE.Vector3(), centre = new THREE.Vector3();

  renderer = new THREE.WebGLRenderer({ canvas, antialias: preset.antialias, powerPreference: 'high-performance', preserveDrawingBuffer: !!opts.preserveDrawingBuffer });
  // three's default reads every program's info log on first use, which waits for the driver to finish compiling: up to ~1 s on a phone when the tier changes
  // (perf review 2026-12-22). The tests keep the check, so a shader error still fails them.
  renderer.debug.checkShaderErrors = !!globalThis.__KOS_V3D_TEST;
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
    sky = createSky(renderer, scene, sunDir, preset.skyCube, L.env, nightSunDir);
    nightObjs = null; lantern = null; nightLive = false; nightK = 0; sceneryNight = false;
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
    hemiCols = { sky: hemi.color.clone(), ground: hemi.groundColor.clone() };
    skyBase = { bg: 1, env: L.env, sun: L.sun, hemi: L.hemi, fog: 0.00034, exposure: 0.5 }; skyOn = false;
    const f = feed();
    // a mode that bound no sea (rowschool, future modes): a visual-only sea so the 3D never shows the old uniform ocean; node tests (plain { base } winds, no KOS.Sea) keep the old ocean
    if (f.wind && !f.wind.sea && globalThis.KOS && globalThis.KOS.Sea && globalThis.KOS.Sea.enabled) globalThis.KOS.Sea.bind(f.wind, { venue: f.venue && f.venue.id, seed: f.seed });
    waves = new Waves(f.wind.sea || null, f.wind);
    waves.setVisualGain(1.3, 1.3); // W1: the spec sea is low (0.35 m Hs at 14 kn); the view draws and floats on a somewhat bolder one (Hs about 0.95 m at 14 kn, 1.5 m in the 22 kn storm, crest to trough at the boat about 1.3 m in the Sound), sized against the chase view
    waves.setReducedSource(() => { try { return !!globalThis.KOS.Storage.settings().reducedMotion; } catch (e) { return false; } });
    if (f.me && isFinite(f.me.x) && isFinite(f.me.y)) waves.setReference(f.me.x, f.me.y); // the uniform fetch is the fetch where the player starts
    windKey = seaKey(f.wind);
    ocean = createOcean({ waves, sunDir, preset, fog: scene.fog });
    scene.add(ocean);
    cams = createCameras({ camera, waves, isLand: (x, y) => { const W = globalThis.KOS && globalThis.KOS.World, v = feed().venue; return !!(W && W.isLand && v && W.isLand(v, x, y)); }, reduced: () => { try { return !!globalThis.KOS.Storage.settings().reducedMotion; } catch (e) { return false; } } });
    cams.setMode(camId);
    views = new Map();
    layerHost = createLayerHost({ THREE, scene, ctx: { quality: () => preset, camera: () => camera, screen: () => ({ rect: canvas.getBoundingClientRect(), cover: coachBoxes() }) }, warn: globalThis.__KOS_V3D_TEST ? m => console.warn(m) : null });
    if (f.course) marks = createMarks3d(scene, f); // a race: marks, lines and committee boats straight from the course
    windMark = createWindMark({ scene, tr: windTr, windTxt: windFmt });
    addScenery();
    resize();
  }

  // the scenery arrives when its data has been fetched; a rebuilt or destroyed scene ignores a late arrival
  function addScenery() {
    const gen = ++sceneryGen, mine = scene;
    sceneryReady = loadSceneryData().then(d => {
      if (destroyed || gen !== sceneryGen || scene !== mine) return false;
      const W = globalThis.KOS && globalThis.KOS.World, f = feed();
      scenery = createScenery({ World: W, venue: f.venue || W.venues[W.ids[0]], roles: d.roles, baked: d.baked, preset, merge: mergeLow });
      if (nightK > 0.3) { sceneryNight = true; scenery.setNight(nightK); } else sceneryNight = false;
      parts.add(scenery);
      // boat scenery (marina, spec 2026-12-09): after the scenery; opts.boatScenery === false or #v3dboats=0 switches it off (tests and diagnosing); #v3dtraffic=0 keeps the moored and club boats but no sailing agents (traffic is on by default again: the agents' models are merged, boats/agentmerge.js, and a class is warmed in idle time)
      const boatsOff = opts.boatScenery === false || (typeof location !== 'undefined' && /[#&?]v3dboats=0/.test(location.href));
      if (!boatsOff) {
        boatScenery = createBoatScenery({ traffic: !(typeof location !== 'undefined' && /[#&?]v3dtraffic=0/.test(location.href)), THREE, World: W, venue: f.venue || W.venues[W.ids[0]], baked: d.baked, clubInfo: scenery.info.club, preset, quality: { PRESETS }, registry: { make: makeBoat, preload: preloadClasses, has: hasClass, warm: warmLater }, onWarn: m => { if (typeof console !== 'undefined') console.warn('[view3d] ' + m); } });
        if (nightK > 0.3) boatScenery.setNight(nightK);
        parts.add(boatScenery);
      }
      const add = () => {
        if (destroyed || gen !== sceneryGen || scene !== mine) return false;
        scene.add(scenery.group); if (boatScenery) scene.add(boatScenery.group);
        if (overlays) showCredit(true);
        return true;
      };
      // data that arrives after the first frame (a slow network): its shaders link in the background first, so the land appears without a freeze
      return prepared ? linkShaders([scenery.group].concat(boatScenery ? [boatScenery.group] : [])).then(add) : add();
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
    canvas.parentNode.appendChild(credit);
  }

  // Shaders link in the background (KHR_parallel_shader_compile) while something else is on screen; drawn cold, the first frame would wait 2 to 3 s for them.
  // Each material has two programs: one for the screen and one for the water mirror (a render target has no tone mapping). Without the extension nothing is gained: skip.
  const LINK_MAX = 10000, DATA_MAX = 3000;
  const wait = ms => new Promise(res => setTimeout(res, ms));
  function linkShaders(late) { // late: groups that are not in the scene yet. They are compiled inside it (their lamps change every lit program), then taken out again until the programs are ready
    if (destroyed || lost || !scene || !renderer.extensions.has('KHR_parallel_shader_compile')) return Promise.resolve(false);
    const rt = ocean && ocean.mirrorTarget, cur = renderer.getRenderTarget();
    if (late) scene.add(...late);
    if (rt) { scene.remove(ocean); renderer.setRenderTarget(rt); renderer.compile(scene, camera); renderer.setRenderTarget(cur); scene.add(ocean); } // the mirror never shows the water itself
    renderer.compile(scene, camera);
    if (late) scene.remove(...late);
    const t0 = perfNow();
    const poll = () => {
      if (destroyed || lost) return false;
      if (renderer.info.programs.every(p => p.isReady())) return true;
      return perfNow() - t0 > LINK_MAX ? false : wait(15).then(poll); // a stuck driver: draw anyway
    };
    return wait(0).then(poll);
  }
  /** Before the first frame(): waits (a moment) for the scenery data, builds the boats and marks, and links every shader without blocking the page. */
  function prepare() {
    return Promise.race([sceneryReady, wait(DATA_MAX)]).then(() => {
      if (destroyed) return false;
      dry = true; try { frame(1); } finally { dry = false; }
      prepared = true; // scenery data that arrives from now on links its own shaders
      return linkShaders();
    }).then(ok => { if (destroyed) return false; if (!overlays) buildOverlays(); lastT = 0; lastWall = 0; if (gov) gov.reset(); if (probe) probe.reset(); return ok; });
  }

  function disposeScene() {
    sceneryGen++;
    for (const v of views.values()) disposeView(v);
    for (const v of agentViews.values()) disposeView(v);
    agentViews = new Map(); agLayersOn = false; agWarmed = new Set(); agWarming = new Set();
    for (const k of Object.keys(agPool.by)) for (const m of agPool.by[k]) m.dispose();   // the pooled models of freed agents (B4b)
    agPool = BL.createModelPool();
    if (layerHost) { layerHost.dispose(); layerHost = null; }
    if (marks) { marks.dispose(); marks = null; }
    if (windMark) { windMark.dispose(); windMark = null; }
    if (boatScenery) { parts.remove(boatScenery); boatScenery.dispose(); boatScenery = null; }
    if (scenery) { parts.remove(scenery); scenery.dispose(); scenery = null; }
    showCredit(false);
    if (!scene) return;
    scene.traverse(o => {
      if (o === ocean) return;
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose());
    });
    if (ocean && ocean.dispose) ocean.dispose();
    if (waves && waves.dispose) waves.dispose();
    if (sky) sky.dispose();
    if (nightObjs && nightObjs.tex) nightObjs.tex.dispose();
    if (lantern && lantern.vig) lantern.vig.remove();
    nightObjs = null; lantern = null;
    scene = null; ocean = null; sky = null; views = new Map();
  }

  function disposeView(v) {
    if (v.wake) { v.wake.dispose(); v.wake = null; }
    if (v.spray) { v.spray.dispose(); v.spray = null; }
    v.model.dispose();
  }

  // the view of one boat in a view map (the feed's boats: keyed by the boat; the scenery's agents: keyed by the agent, with the agent's own index for the crew's look)
  function boatView(b, isMe, map, key, index) {
    map = map || views; key = key || b;
    let v = map.get(key);
    if (!v) {
      const pk = map !== views && !isMe ? poolKey(b) : null, pooled = pk ? BL.poolTake(agPool, pk) : null;   // a freed agent's model of the same look (B4b pool)
      if (pooled) v = { model: pooled, wake: null, spray: null, poolKey: pk, posed: false };
      else {
        const t0 = perfNow();
        v = { model: makeBoat(b, { isPlayer: isMe, index: index !== undefined ? index : map.size, sailor: isMe ? { profile: guardedProfile } : null, agent: map !== views && !isMe, merge: mergeLow && map === views && preset.id === 'low' }), wake: null, spray: null, poolKey: pk, posed: false };
        if (map !== views) { const ms = perfNow() - t0; agSpawnMs = Math.max(agSpawnMs, ms); agBuilds.push(b.classId + ':' + ms.toFixed(1)); if (agBuilds.length > 60) agBuilds.shift(); }
        if (renderer.shadowMap.enabled) v.model.root.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
        if (map !== views) { const mh = v.model.info && v.model.info.mats && v.model.info.mats.hull; if (mh) mh.roughness = 0.6; } // a lit club hull (red, navy) is not a glossy slab: matte enough that the sun does not wash it out to pink
      }
      scene.add(v.model.root);
      map.set(key, v);
    }
    return v;
  }

  // one boat: hull on the waves, sail from the physics, wake and spray at the presets that have them (all visual, nothing written back)
  const seaOut = { hs: 0, white: 0, dir: 0 };
  function poseBoat(b, v, dt, t, dist, ag) {   // ag: an agent's options { q: the quality its model reads, wake: the wake / spray are on at this distance }
    const m = v.model, q = ag ? ag.q : preset, wm = ag && !ag.wake ? 'none' : preset.wake;
    m.root.visible = true;
    m.setGhost(!!b.ghost);
    if (m.setCrewMood && b.water != null) m.setCrewMood(b.capsized ? 'capsized' : (b.swamped || b.water > 0.05) ? 'swamped' : 'normal', b.water); // only boats that carry a `water` field (the RIB missions' dinghies): swamped sinks and turns the hull blue, capsized has the sailor in the water
    if (m.setCrewMood && b.wet != null && b.water == null) m.setCrewMood('wet', b.wet); // the Soslag duel: the wet meter 0..100 darkens the crew's clothes and the cockpit (boats/hboat.js)
    if (m.setNight) m.setNight(nightK); // the navigation lights show above night 0.3 (boats/navlights.js)
    m.update(b, dt, { waves, t, isPlayer: b === feedMe, quality: q, dist, night: nightK });
    const sp = b.capsized ? 0 : b.speed, fx = Math.sin(b.heading), fy = -Math.cos(b.heading);
    const rib = !!(b.cls && b.cls.motor); // a power boat: the big wake with a prop-wash patch, spray from both bow tubes (M4)
    if (wm === 'none') { if (v.wake) { v.wake.dispose(); v.wake = null; } } else if (!v.wake) v.wake = createWake(scene, waves, rib ? { big: true } : undefined);
    if (wm !== 'ribbon+sprites') { if (v.spray) { v.spray.dispose(); v.spray = null; } } else if (!v.spray) v.spray = createSpray(scene);
    const len = (b.cls && b.cls.length) || 2.31, thr = rib ? Math.abs(b.throttle || 0) : 0;
    const planeK = rib ? (m.info && m.info.planeK ? m.info.planeK() : (b.planing ? 1 : 0)) : 0; // 0..1, eased by the model
    if (v.wake) v.wake.update(dt, t, { x: b.x, z: b.y, heading: b.heading, speed: sp, sternX: b.x - fx * len / 2, sternZ: b.y - fy * len / 2, size: 1 + 0.6 * planeK, wash: thr > 0.02 ? Math.min(1, 0.3 + thr) : 0 });
    if (v.spray) v.spray.update(dt, { white: waves.sample(b.x + fx * len / 2, b.y + fy * len / 2, seaOut).white, bowX: b.x + fx * len / 2, bowY: m.pose.heave + (rib ? 0.3 : 0.15), bowZ: b.y + fy * len / 2, fwdX: fx, fwdZ: fy, rx: -fy, rz: fx, speed: sp, slam: Math.min(1, m.slam), spread: rib ? 0.62 : 0.4, back: rib ? 0.9 : 0 });
  }
  // the scenery's agents (boat scenery B4a, B4b): sailing agents get a model through the private view map, motor / fish agents go to the vessels layer (agentLayers).
  // Crews (B4b, spec 10.4 / 11): the nearest `agents.crewed` agents within the preset's lod2 carry their crew (quality = the preset: lodFor gives the crew LOD); the others are drawn crewless (agQual, crew false).
  // Wakes: the nearest `agents.wakes` within 160 m (high) / 100 m (med); none at low. Beyond lod2 + 10 % an agent is posed at 15 Hz (every 4th frame, staggered); beyond 0.7 x the despawn range it is hidden.
  // A freed agent's model goes to a pool per (class, hull, sail number), two each (BL.POOL_CAP); the rest are disposed.
  function agentQuality() {
    if (agQualFor !== preset) { agQualFor = preset; agQual = Object.assign({}, preset, { crew: false }); }
    return agQual;
  }
  const agOpt = { q: null, wake: false }, AG_HYST = 0.1;
  let agPool = BL.createModelPool(), agSpawnMs = 0, agBuilds = [], agWarmMs = 0, agWarmed = new Set(), agWarming = new Set();   // agBuilds: the last 60 agent model builds (class:ms), for the spawn-cost tests
  const perfNow = () => (typeof performance !== 'undefined' ? performance.now() : 0);
  const poolKey = b => b.classId + '|' + (b.colors && b.colors.hull) + '|' + b.sailNo;
  function freeAgentView(v) {   // the wake and spray go; the model waits in the pool (cap 2 per key) or is disposed
    if (v.wake) { v.wake.dispose(); v.wake = null; }
    if (v.spray) { v.spray.dispose(); v.spray = null; }
    scene.remove(v.model.root); v.model.root.visible = false;
    const over = BL.poolPut(agPool, v.poolKey, v.model); if (over) over.dispose();
  }
  // The first build of a class is the slow one (code not yet compiled, cloth and canvases created for the first time: 10 to 20 ms); the next ones are the spawn cost the budget names.
  // So the first agent of a class (per scene) only warms it this frame: two throwaway builds, timed apart (agentWarmMs, the cost of loading the class, like its module); it gets its model the next frame.
  function warmClass(b) {
    const t0 = perfNow();
    for (let k = 0; k < 2; k++) makeBoat(b, { isPlayer: false, index: 0, sailor: null, agent: true }).dispose();
    agWarmMs = Math.max(agWarmMs, perfNow() - t0);
  }
  // The scenery asks for the warm-up as soon as a class is loaded (registry.warm): done in idle time (requestIdleCallback, at the latest after 1.2 s) with a synthetic boat, so the first agent of the class finds it warm.
  function warmLater(id) {
    if (agWarmed.has(id) || agWarming.has(id)) return;
    const K = globalThis.KOS, cls = K && K.Boats && K.Boats.get(id); if (!cls) return;
    agWarming.add(id);
    const mine = agWarming, run = () => { if (destroyed || mine !== agWarming || !mine.delete(id) || agWarmed.has(id)) return; agWarmed.add(id); warmClass({ cls, classId: id, colors: {}, sailNo: 'DEN 1' }); };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 1200 }); else setTimeout(run, 60);
  }
  function syncAgents(dt, t, cx, cz) {
    const bs = boatScenery;
    if (!bs || bs.disabled) { if (agentViews.size) { for (const v of agentViews.values()) { disposeView(v); scene.remove(v.model.root); } agentViews.clear(); } return; }
    const L = bs.agents.list, gen = ++agGen, pr = preset, ba = pr.boats.agents, l2 = ba.lod2, wl = pr.id === 'high' ? 160 : pr.id === 'med' ? 100 : 0, hideR = BL.DESPAWN_R[pr.id] * 0.7;
    agOpt.q = agentQuality();
    BL.pickNearest(L, cx, cz, 'crewOn', ba.crewed, l2 * (1 - AG_HYST), l2 * (1 + AG_HYST));
    BL.pickNearest(L, cx, cz, 'wakeOn', ba.wakes, wl * (1 - AG_HYST), wl * (1 + AG_HYST));
    for (let i = 0; i < L.length; i++) {
      const a = L[i];
      if (a.kind !== 'sail') continue;
      let v = agentViews.get(a);
      if (a.ghost) { if (v) { v.gen = gen; hideView(v); } continue; }
      const dist = Math.hypot(a.b.x - cx, a.b.y - cz);
      if (dist > hideR) { if (v) { v.gen = gen; hideView(v); } continue; }
      if (!v && !agWarmed.has(a.b.classId)) { if (!agWarming.has(a.b.classId)) { agWarmed.add(a.b.classId); warmClass(a.b); } continue; }   // a class the scenery warmed in idle time (warmLater) is waited for, not built cold
      v = boatView(a.b, false, agentViews, a, a.seed & 0xffff); v.gen = gen; a.view = v.model;
      const far = dist > l2 * (1 + AG_HYST);
      if (far && v.posed && ((fno + i) & 3) !== 0) continue;   // 15 Hz beyond lod2: the pose waits for this agent's frame
      agOpt.q = a.crewOn ? pr : agQual; agOpt.wake = a.wakeOn;
      poseBoat(a.b, v, far ? dt * 4 : dt, t, dist, agOpt); v.posed = true;
    }
    for (const [a, v] of agentViews) if (v.gen !== gen) { freeAgentView(v); agentViews.delete(a); if (a.view === v.model) a.view = null; }
  }
  // the vessel agents as one more vessels layer of the layer host (a private list: the part's live array), added once the first one exists
  function agentLayers(ls) {
    const bs = boatScenery;
    if (!bs || bs.disabled || (!agLayersOn && !bs.agents.vessels.length)) return ls;
    agLayersOn = true; agLayer.list = bs.agents.vessels;
    agLayers.length = 0; if (ls) for (let i = 0; i < ls.length; i++) agLayers.push(ls[i]);
    agLayers.push(agLayer);
    return agLayers;
  }
  function tagVessels() {   // the part counts the vessel models in the draw budget: hand it each element's view
    const rec = layerHost && layerHost.instances.get(agLayer.key); if (!rec) return;
    const live = rec.inst.live; if (live) for (let i = 0; i < live.length; i++) { const o = live[i]; o.el.view = o.view; }
  }
  // a stand-in for the player's model when `me` is a hidden anchor and the feed names no visible camera focus: just a pose for the camera
  const anchor = { root: new THREE.Object3D(), head: new THREE.Vector3(0, 1.2, 0), pose: { heave: 0 } };
  function anchorModel(me) { anchor.root.position.set(me.x, 0, me.y); anchor.root.rotation.set(0, -me.heading, 0); return anchor; }
  function hideView(v) { v.model.root.visible = false; if (v.wake) { v.wake.dispose(); v.wake = null; } if (v.spray) { v.spray.dispose(); v.spray = null; } }

  // the sky of a mission that darkens (feed.sky = { dark 0..1, flash }): the squall dims sky, sun and fill light and greys the haze; lightning is a ramped burst (flash.js, the
  // photosensitivity rule) that brightens them for a moment. A feed without `sky` is the plain day; leaving a sky restores it exactly.
  // The night preset (n 0..1, feed.night()) is folded into the same lighting numbers: with n = 0 every factor below is exactly 1 (or a lerp by 0), so a day scene is untouched.
  function applySky(sk, dt, n) {
    const lv = flash.step(dt, sk ? sk.flash : 0);
    if (!sk && !skyOn && n <= 0 && !nightLive) return;
    const d = sk ? clamp01(sk.dark) : 0, B = skyBase;
    skyOn = !!sk || lv > 0; skyDark = d;
    scene.backgroundIntensity = ((1 - 0.62 * d) + 0.6 * lv) * (1 - NIGHT.skyDim * n);
    if (B.env > 0) scene.environmentIntensity = (B.env * (1 - 0.55 * d) + B.env * 0.8 * lv) * (1 - 0.5 * n);
    sun.intensity = (B.sun * (1 - 0.7 * d) + B.sun * 0.5 * lv) * (1 - (1 - NIGHT.sunK) * n);
    hemi.intensity = (B.hemi * (1 - 0.35 * d) + (0.8 + B.hemi * 0.5) * lv) * (1 - (1 - NIGHT.hemiK) * n);
    hemi.color.copy(hemiCols.sky).lerp(HEMI_NIGHT, n); hemi.groundColor.copy(hemiCols.ground).lerp(GROUND_NIGHT, n);
    fogCol.set(HAZE).lerp(STORM_COL, d).lerp(WHITE_COL, 0.5 * lv).lerp(NIGHT_FOG, n);
    scene.fog.color.copy(fogCol); scene.fog.density = B.fog * (1 + 0.9 * d) * (1 + NIGHT.fogDense * n);
    renderer.setClearColor(fogCol, 1);
    renderer.toneMappingExposure = B.exposure * (1 - 0.15 * d) * (1 + NIGHT.exposure * n); // the eye adapts: a darker world is drawn a little brighter
    if (ocean && ocean.setSky) ocean.setSky(scene.fog, d, n);
  }

  // the night's own objects, built the first time night is above 0 (a day-only session never creates them): stars (high only), the moon's light and disc
  function ensureNight() {
    if (nightObjs) return nightObjs;
    const moon = new THREE.DirectionalLight(MOON_COL, 0); moon.position.copy(moonDir).multiplyScalar(30); moon.name = 'moon';
    const tex = moonTexture(), disc = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, opacity: 0, depthWrite: false, fog: false, toneMapped: false })); disc.scale.set(70, 70, 1); disc.renderOrder = -1; disc.name = 'moon-disc';
    const stars = makeStars();
    scene.add(moon, disc, stars);
    nightObjs = { moon, disc, stars, tex };
    return nightObjs;
  }
  function applyNight(n, f, me, mv) {
    const on = n > 0;
    nightK = n;
    if (!on && !nightLive) return;
    const N = ensureNight(), B = skyBase;
    nightLive = on;
    sky.setNight(n > 0.5);
    if (ocean && ocean.setNight) ocean.setNight(n, moonDir);
    N.moon.visible = on; N.moon.intensity = B.sun * NIGHT.moonK * n;
    N.stars.visible = on && preset.id === 'high'; N.stars.material.opacity = 0.95 * n; N.stars.position.copy(camera.position);
    N.disc.visible = on; N.disc.material.opacity = n; N.disc.position.copy(camera.position).addScaledVector(moonDir, 800);
    const lit = n > 0.3;
    if (scenery && (lit !== sceneryNight)) { sceneryNight = lit; scenery.setNight(n); if (boatScenery) boatScenery.setNight(n); }
  }
  // the lantern (halloween, Lucia: feed.lantern { r, color }): a warm light that follows the player's boat; one PointLight at high and med, at low a glow sprite and a vignette
  function applyLantern(L, me, mv) {
    if (!L) { if (lantern) { lantern.sprite.visible = false; if (lantern.light) lantern.light.visible = false; if (lantern.vig) lantern.vig.style.display = 'none'; } return; }
    const col = L.color != null ? L.color : 0xffa74a, r = L.r > 0 ? L.r : 24;
    if (!lantern) { lantern = { sprite: glowSprite(col, 3.2), light: null, vig: null, col: null }; lantern.sprite.name = 'lantern-glow'; scene.add(lantern.sprite); }
    if (lantern.col !== col) { lantern.col = col; lantern.sprite.material.color.set(col); if (lantern.light) lantern.light.color.set(col); }
    const low = preset.id === 'low';
    if (!low && !lantern.light) { lantern.light = new THREE.PointLight(col, 40, r, 2); lantern.light.name = 'lantern'; scene.add(lantern.light); }
    if (lantern.light) { lantern.light.visible = !low; lantern.light.distance = r; }
    const px = mv ? mv.model.root.position.x : me.x, pz = mv ? mv.model.root.position.z : me.y, py = (mv ? mv.model.root.position.y : 0) + 1.7;
    if (lantern.light) lantern.light.position.set(px, py, pz);
    lantern.sprite.position.set(px, py, pz); lantern.sprite.visible = true;
    lantern.sprite.material.opacity = 0.6 * clamp01((camera.position.distanceTo(lantern.sprite.position) - 1.2) / 3); // never a blob over a cockpit eye
    if (low && layer && typeof document !== 'undefined') {
      if (!lantern.vig) { lantern.vig = document.createElement('div'); lantern.vig.className = 'v3d-lantern'; lantern.vig.style.cssText = 'position:absolute;left:0;top:0;right:0;bottom:0;pointer-events:none;background:radial-gradient(circle at 50% 62%,rgba(0,0,0,0) 12%,rgba(2,4,14,.5) 58%,rgba(2,4,14,.82) 100%)'; layer.insertBefore(lantern.vig, layer.firstChild); }
      lantern.vig.style.display = '';
    } else if (lantern.vig) lantern.vig.style.display = 'none';
  }

  function frame(alpha) {
    if (lost && !destroyed) return true; // context lost: 3D is still the active view (2D canvas hidden); nothing to draw until restore
    if (destroyed || !scene) return false;
    if (!dry && !overlays) buildOverlays();
    const f = feed();
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, Math.max(0.001, lastT ? now - lastT : 0.016));
    lastT = now;
    const wall = performance.now();
    if (dry) { /* not a drawn frame: nothing to judge */ } else if (probe) {
      const pick = lastWall ? probe.add(wall - lastWall) : null;
      if (pick) { probe = null; pending = () => { const top = preset.id; setQuality(pick); if (gov) gov.max = top; if (opts.onProbe) opts.onProbe(pick); }; }
    } else if (gov && lastWall) gov.tick(wall - lastWall);
    lastWall = wall;
    fno = (fno + 1) | 0;
    const t = f.t || 0;
    nightK = nightOf(f); // before the boats are posed: they read it
    const wk = seaKey(f.wind);
    if (wk !== windKey) { windKey = wk; waves.setSea(f.wind.sea || null, f.wind); }
    waves.update(dt);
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
    if (mv && mv.model.navLights && camNow === 'cockpit' && ownEye) mv.model.navLights.visible = false; // the helm's own lamps would be big blobs next to the eye
    camModel.root.updateMatrixWorld(true);
    camera.layers.enable(0); if (camNow === 'cockpit') camera.layers.disable(1); else camera.layers.enable(1); // the player's vest and arms show from outside only
    applySky(f.sky || null, dt, nightK);
    applyNight(nightK, f, me, mv);
    applyLantern(f.lantern || null, me, mv);
    if (layerHost) layerHost.update(agentLayers(f.layers), t, dt, waves, f);
    if (boatScenery) { camera.getWorldDirection(agFwd); boatScenery.update(camera.position, t, dt, waves, f, agFwd); syncAgents(dt, t, cx, cz); tagVessels(); }
    else if (agentViews.size) syncAgents(dt, t, cx, cz);
    if (ocean.setVenue) ocean.setVenue(f.venue);
    if (marks && f.course) { marks.update(t, waves, f.wind.dir != null ? f.wind.dir : f.wind.base.dir, f.hud.nextMark()); if (preset.id === 'low') marks.beacon.visible = false; } // the beacon is high and med only (spec 11.2)
    if (poseOverride) {
      const p = poseOverride;
      camera.position.set(p.x, p.eye, p.y); camera.lookAt(p.tx, p.th, p.ty);
      if (p.fov && camera.fov !== p.fov) { camera.fov = p.fov; camera.updateProjectionMatrix(); }
    } else {
      cams.update(dt, { me, model: camModel, t, windDir: f.wind.dir != null ? f.wind.dir : f.wind.base.dir, course: f.course, phase: f.state && f.state.phase, focus: fc || null, frame: fcam && fcam.frame || null, force: fcam && fcam.force || null });
    }
    { // the overview: eased in and out; the rig keeps running underneath, so turning it off returns to the camera the player had
      const SS = globalThis.KOS && globalThis.KOS.SailScene, want = SS && SS.view && SS.view.overview && !poseOverride ? 1 : 0;
      ov += (want - ov) * (1 - Math.exp(-(dt || 0.016) * 3.5)); if (Math.abs(ov - want) < 0.003) ov = want;
      if (minimap) { const vis = ov > 0.05 ? 'hidden' : ''; if (minimap.el.style.visibility !== vis) minimap.el.style.visibility = vis; } // on change only: a style write every frame forces a layout when the HUD reads sizes
      if (ov > 0) {
        OV.x0 = OV.x1 = me.x; OV.y0 = OV.y1 = me.y;
        if (f.course) { const c = f.course; if (c.marks) for (const m of c.marks) ovPoint(m.x, m.y, 0); for (const k of ['pin', 'com', 'fpin', 'fcom']) if (c[k]) ovPoint(c[k].x, c[k].y, 0); }
        if (f.marks) for (const m of f.marks) if (m) ovPoint(m.x, m.y, 0);
        if (f.layers) for (const ly of f.layers) { if (!ly || ly.type !== 'zones' || !ly.list) continue; for (const e of ly.list) if (e && e.active !== false && (e.type === 'ring' || e.type === 'disc')) ovPoint(e.x, e.y, e.r); }
        const nx = f.hud && f.hud.nextMark ? f.hud.nextMark() : null; if (nx) ovPoint(nx.x, nx.y, 0);
        OV.cx = (OV.x0 + OV.x1) / 2; OV.cy = (OV.y0 + OV.y1) / 2;
        const half = Math.max(35, Math.max(OV.x1 - OV.x0, OV.y1 - OV.y0) / 2 + 12), H = Math.min(450, Math.max(40, half / (Math.tan(camera.fov * Math.PI / 360) * Math.min(1, camera.aspect || 1)) * 1.12));
        if (!ovCam) ovCam = new THREE.Camera(); // a Camera, so lookAt points its -Z
        ovCam.position.set(OV.cx, H, OV.cy); ovCam.up.set(0, 0, -1); ovCam.lookAt(OV.cx, 0, OV.cy); // straight down, north up
        const e = ov * ov * (3 - 2 * ov);
        camera.position.lerp(ovCam.position, e); camera.quaternion.slerp(ovCam.quaternion, e);
      }
    }
    camera.updateMatrixWorld(true);
    if (windMark) { wc.me = me; wc.model = mv && mv.model; wc.camera = camera; wc.cam = camNow; wc.waves = waves; wc.t = t; wc.dt = dt; wc.wind = f.wind; wc.on = windOn(); wc.layers = f.layers; wc.next = f.hud && f.hud.nextMark ? f.hud.nextMark() : null; windMark.update(wc); }
    if (hud) hud.update(f, dt, camera);
    if (minimap) minimap.update(f, dt);
    centre.set(me.x, 0, me.y);
    if (sun.castShadow) { sun.target.position.set(me.x, 0, me.y); sun.position.copy(sunDir).multiplyScalar(30).add(sun.target.position); } // the shadow box follows the player
    if (scenery) scenery.update(camera.position, now);
    if (nightObjs) { nightObjs.stars.position.copy(camera.position); nightObjs.disc.position.copy(camera.position).addScaledVector(moonDir, 800); } // after the camera moved this frame
    ocean.update(t, camera.position, centre);
    if (dry) return true;
    prepared = true;
    renderer.render(scene, camera);
    if (pending) { const run = pending; pending = null; run(); }
    return true;
  }

  function resize() {
    if (destroyed) return;
    const w = Math.max(1, canvas.clientWidth | 0), h = Math.max(1, canvas.clientHeight | 0);
    // the governor's rung (sharp), else the preset's own cap (baseDpr: a phone draws Medium close to its own resolution); never above the screen's
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, sharp > 0 ? sharp : baseDpr(preset.id)));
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

  function setCamera(id) { if (IDS.includes(id)) { camId = id; if (cams) cams.setMode(id); if (gyro) recentre(); } return camId; }

  // look by moving the phone (gyro.js, opt-in from the app's ⋯ menu): deviceorientation readings turn the cockpit view; a double tap on the view re-centres
  let gyro = null, gyroLast = 0, gyroN = 0, lastTap = null;
  function onOrient(e) {
    if (!gyro || e.alpha == null || e.beta == null || e.gamma == null) return;
    const now = performance.now(), dt = gyroLast ? (now - gyroLast) / 1000 : 0; gyroLast = now; gyroN++;
    const so = typeof screen !== 'undefined' && screen.orientation ? screen.orientation.angle : (window.orientation || 0);
    const l = gyro.feed(e.alpha, e.beta, e.gamma, so, dt);
    if (cams) cams.setGyro(l.yaw, l.pitch);
  }
  function recentre() { if (gyro) gyro.recentre(); if (cams) cams.setGyro(0, 0); }
  /** On / off; returns whether it is on. The caller asks the browser's permission first (iOS: inside the tap). */
  function setGyro(on) {
    if (on && !gyro && !destroyed && typeof window !== 'undefined') { gyro = createGyro(); gyroLast = 0; gyroN = 0; window.addEventListener('deviceorientation', onOrient); }
    else if (!on && gyro) { window.removeEventListener('deviceorientation', onOrient); gyro = null; if (cams) cams.setGyro(0, 0); }
    return !!gyro;
  }

  function setQuality(id) {
    const next = setPreset(id);
    if (next === preset) return preset.id;
    preset = next;
    if (gov && gov.preset !== next.id) gov.preset = next.id; // a step from outside (a Perf.level drop) restarts the window
    sharp = gov ? gov.dpr : null;
    parts.apply(next);
    if (sun) sun.castShadow = next.shadows > 0 && renderer.shadowMap.enabled;
    if (scene) {
      if (nextOcean) { if (nextOcean.dispose) nextOcean.dispose(); nextOcean = null; } // a step that has not landed yet is replaced
      const no = createOcean({ waves, sunDir, preset, fog: scene.fog }), sc = scene;
      const swap = () => {
        if (nextOcean !== no) return; // replaced by a later step (already disposed there)
        nextOcean = null;
        if (destroyed || scene !== sc) { if (no.dispose) no.dispose(); return; } // the scene was rebuilt (context restore) or the view closed
        scene.remove(ocean); if (ocean.dispose) ocean.dispose();
        ocean = no; scene.add(ocean);
      };
      nextOcean = no;
      // the new water's shaders are linked in the background before it replaces the old water, so the step does not stall a frame (the tests swap at once: their checks read it straight after)
      if (globalThis.__KOS_V3D_TEST || lost) swap(); else linkShaders([no]).then(swap, swap);
    }
    resize();
    return preset.id;
  }
  let nextOcean = null; // the water of a quality step while its shaders link (setQuality)

  // a lost context waits LOST_MAX of visible time for the browser's restore, then hands back to 2D: a refused restore must not leave a blank screen while the game runs on.
  // A restore clears the count, so switching apps twice in a race (each loss restored) never turns 3D off (review 2026-12-22). Hidden time does not count: phones restore on return.
  const LOST_MAX = +globalThis.__KOS_V3D_LOSTMS || 3000;
  let lostT = 0, lostAt = 0;
  function lostCheck() {
    lostT = 0;
    if (!lost || destroyed) return;
    if (typeof document !== 'undefined' && document.hidden) { lostAt = performance.now(); lostT = setTimeout(lostCheck, LOST_MAX); return; }
    if (performance.now() - lostAt < LOST_MAX - 5) { lostT = setTimeout(lostCheck, LOST_MAX - (performance.now() - lostAt)); return; }
    if (opts.onGiveUp) opts.onGiveUp('context');
  }
  function onLost(e) {
    e.preventDefault();
    lost = true; lostCount++; lostAt = performance.now();
    clearTimeout(lostT); lostT = setTimeout(lostCheck, LOST_MAX);
  }
  function onRestored() {
    if (destroyed) return;
    clearTimeout(lostT); lostT = 0; lostCount = 0;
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
    if (gyro) { const now = performance.now(); if (lastTap && now - lastTap.t < 350 && Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) < 40) { recentre(); lastTap = null; } else lastTap = { t: now, x: e.clientX, y: e.clientY }; }
    lookPtr = { id: e.pointerId, x: e.clientX, y: e.clientY };
    cams.beginLook();
    window.addEventListener('pointermove', onLookMove); window.addEventListener('pointerup', onLookUp); window.addEventListener('pointercancel', onLookUp);
  }
  if (layer) layer.addEventListener('pointerdown', onLookDown);
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);

  let overlays = false; // built with the first drawn frame: until then the 2D map may still be on screen
  function buildOverlays() {
    overlays = true;
    if (scenery) showCredit(true);
    if (!layer || typeof document === 'undefined') return; // the HUD additions and the minimap live in the mode's layer, above the canvas, below the controls
    const KOS_ = globalThis.KOS, tr = KOS_ && KOS_.t ? k => KOS_.t(k) : k => k, f0 = feed(), W = KOS_ && KOS_.World;
    hud = createHud({ layer, tr });
    // the round map: the desktop shows it from the start (M); a phone starts without it (it would cover the coach and the boat) and the ••• menu's Kort row turns it on
    phoneMap = !!(document.body && document.body.classList.contains('phone-ui'));
    minimap = createMinimap({ layer, World: W, venue: f0.venue || (W && W.venues[W.ids[0]]), course: f0.course, me: f0.me, tr }); minimap.show(phoneMap ? mapPhone : mapOn);
  }
  buildScene();

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    if (hud) { hud.dispose(); hud = null; }
    if (minimap) { minimap.dispose(); minimap = null; }
    if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onVis);
    if (layer) layer.removeEventListener('pointerdown', onLookDown);
    setGyro(false);
    lookPtr = { id: -1 }; onLookUp({ pointerId: -1 });
    clearTimeout(lostT); lostT = 0;
    canvas.removeEventListener('webglcontextlost', onLost);
    canvas.removeEventListener('webglcontextrestored', onRestored);
    disposeScene();
    releaseShared(); // the shared water normal maps must not keep this renderer reachable
    renderer.dispose();
    try { renderer.forceContextLoss(); } catch (e) { /* already gone */ }
  }

  const api = {
    prepare, frame, resize, setCamera, setQuality, destroy, parts, setGyro, recentre,
    /** Is look-by-phone on, and how many motion readings has it had (0 after a second: the device has no motion sensor). */
    get gyroOn() { return !!gyro; }, get gyroReadings() { return gyroN; },
    /** The class ids the feed needs models for (see classesOf below). */
    classesOf,
    text(str, color, x, y) { const me = feedMe; if (hud && (x == null || !me || Math.hypot(x - me.x, y - me.y) < 25)) hud.text(str, color); },
    toggleMap() { if (!minimap) return null; const on = minimap.toggle(); if (phoneMap) mapPhone = on; else mapOn = on; return on; },
    /** Is the minimap showing (a phone starts with it off). */
    mapOn() { return minimap ? minimap.visible : phoneMap ? mapPhone : mapOn; },
    get preset() { return preset.id; },
    get probing() { return !!probe; },
    debug: {
      get dpr() { return renderer.getPixelRatio(); },
      get overview() { return ov; },
      get renderer() { return renderer; }, get scenery() { return scenery; }, get boatScenery() { return boatScenery; }, get sceneryReady() { return sceneryReady; }, get camera() { return camera; }, get marks() { return marks; }, get wind() { return windMark && windMark.debug; }, get views() { return views; }, get agentViews() { return agentViews; }, get agentSpawnMs() { return agSpawnMs; }, get agentWarmMs() { return agWarmMs; }, get agentBuilds() { return agBuilds.slice(); }, get agentPooled() { let n = 0; for (const k of Object.keys(agPool.by)) n += agPool.by[k].length; return n; }, get layers() { return layerHost; }, get cam() { return cams; }, get hud() { return hud; }, get minimap() { return minimap; }, get waves() { return waves; }, get sky() { return { on: skyOn, dark: skyDark, flash: flash.level, bg: scene ? scene.backgroundIntensity : 1, sun: sun ? sun.intensity : 0, hemi: hemi ? hemi.intensity : 0, fog: scene ? scene.fog.color.getHex() : 0, fogDensity: scene ? scene.fog.density : 0, night: nightK, exposure: renderer.toneMappingExposure }; },
      /** The night preset's parts (tests): stars / moon / lantern as the scene holds them. */
      get night() { const N = nightObjs; return { k: nightK, live: nightLive, stars: !!(N && N.stars.visible), starCount: N ? N.stars.geometry.attributes.position.count : 0, moonLight: !!(N && N.moon.visible), moonIntensity: N ? N.moon.intensity : 0, lantern: lantern ? { sprite: lantern.sprite.visible, light: !!(lantern.light && lantern.light.visible), vignette: !!(lantern.vig && lantern.vig.style.display !== 'none'), pos: lantern.sprite.position.clone() } : null, skyNight: !!(sky && sky.night) }; },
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
