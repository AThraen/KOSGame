// KØS SEJL 3D - sailors/index.js: createSailor, the geometry cache and the palette material cache (design spec 8.2, 8.5, 8.8).
//   createSailor({ look, quality, firstPerson }) -> { group, mesh, handsMesh, look, setPose(targets, dt), setLod(n), setGhost(on), setWet(k), palette(), dispose(), ... }
// One THREE.SkinnedMesh per figure (so one draw call; the player's first-person hands are a second, tiny one), 19 bones (+ the ponytail), driven by sailors/ik.js from the targets of sailors/poses.js.
// Materials: one MeshStandardMaterial per distinct palette (palette-keyed, refcounted), ONE shared program (constant customProgramCacheKey): the vertex attribute `part` picks one of eight colours from
// a uniform vec3 uPart[8] that is constant per material (the step-0 spike of R7 rendered three palettes through one program and read the pixels back). Per-object uniforms do not work for a patched
// built-in material, which is why the colours are per material and not per figure. Ghost and wet are separate cached materials (key suffix), so one figure's ghost or wet never touches another figure.
// Meshes carry userData.sailor = true: boats/kit.js ghostTree / disposeTree skip them (shared geometry and materials must not be freed or made translucent by a boat); a sailor is ghosted and
// freed only through sailor.setGhost / sailor.dispose.
import * as THREE from '../vendor/three.module.min.js';
import { BUILDS, createSkeleton } from './skeleton.js';
import { buildFigure } from './body.js';
import { geometryKey } from './looks.js';
import { solveFigure, newIkState } from './ik.js';

export { looksFor, geometryKey, hash, CLASSES, NPC_PALETTES } from './looks.js';
export { poseAnchors, newAnchors, newTargets, newPoseState, poseFor, POSES, helmHike, railSit, crewSide, crossing, trapeze, bowHoist, floating, waveCoupling, ribStand, ribSit, ribDrive, outboardSit } from './poses.js';
export { solveTwoBone, solveFigure, STRETCH } from './ik.js';
export { BUILDS } from './skeleton.js';

export const WET_TINT = '#10264a', WET_STEPS = 8, LOD_HZ = [0, 30, 15];
const PROGRAM_KEY = 'kos-sailor-v1';

// ------------------------------------------------------------------ the caches
const geos = new Map(), mats = new Map();

function acquireGeometry(key, make) {
  let e = geos.get(key);
  if (!e) { e = { geo: make(), refs: 0 }; geos.set(key, e); }
  e.refs++;
  return e.geo;
}
function releaseGeometry(key) {
  const e = geos.get(key);
  if (!e) return;
  if (--e.refs <= 0) { e.geo.dispose(); geos.delete(key); }
}

const tint = new THREE.Color(WET_TINT), tmpC = new THREE.Color(), tmpD = new THREE.Color();
const lum = c => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
/** The eight linear colours of a palette with the wet look applied: a blend towards the wet blue of up to 70 percent, never lighter than the dry colour (monotone in wet). */
export function paletteArray(palette, wet) {
  const a = new Float32Array(24), w = 0.7 * Math.max(0, Math.min(1, wet || 0));
  for (let i = 0; i < 8; i++) {
    tmpC.set(palette[i]);
    if (w > 0) { tmpD.copy(tmpC).lerp(tint, w); if (lum(tmpD) <= lum(tmpC)) tmpC.copy(tmpD); }
    a[i * 3] = tmpC.r; a[i * 3 + 1] = tmpC.g; a[i * 3 + 2] = tmpC.b;
  }
  { const k = 1 - 0.8 * Math.min(1, 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2]); a[0] *= k * 1.06; a[1] *= k * 0.97; a[2] *= k * 0.9; } // the skin (part 0, S1: a slight warm tint so that the default tone is not a grey-beige cream): the paler the tone the more it is darkened (to 0.2 of white), so that a pale face is not washed to a white oval in the sun; dark tones stay as they are
  return a;
}

function makeMaterial(arr, ghost) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.7, metalness: 0 });
  if (ghost) { m.transparent = true; m.opacity = 0.5; m.depthWrite = false; }
  m.onBeforeCompile = sh => {
    sh.uniforms.uPart = { value: arr };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float part;\nvarying float vPart;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart = part;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vPart;\nuniform vec3 uPart[8];').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= uPart[int(vPart + 0.5)];');
  };
  m.customProgramCacheKey = () => PROGRAM_KEY;
  m.userData.sailor = true;
  return m;
}
const matKey = (palette, wetStep, ghost) => palette.join(',') + (wetStep ? '|w' + wetStep : '') + (ghost ? '|g' : '');
function acquireMaterial(palette, wetStep, ghost) {
  const key = matKey(palette, wetStep, ghost);
  let e = mats.get(key);
  if (!e) { e = { mat: makeMaterial(paletteArray(palette, wetStep / WET_STEPS), ghost), refs: 0 }; mats.set(key, e); }
  e.refs++;
  return { key, mat: e.mat };
}
function releaseMaterial(key) {
  const e = mats.get(key);
  if (!e) return;
  if (--e.refs <= 0) { e.mat.dispose(); mats.delete(key); }
}

/** What the caches hold right now (tests: refcounts go to zero when every figure is disposed). */
export function cacheStats() {
  let gr = 0, mr = 0;
  for (const e of geos.values()) gr += e.refs;
  for (const e of mats.values()) mr += e.refs;
  return { geometries: geos.size, materials: mats.size, geometryRefs: gr, materialRefs: mr, programs: new Set([...mats.values()].map(() => PROGRAM_KEY)).size };
}

// ------------------------------------------------------------------ LOD
/**
 * Which LOD a figure at distance `dist` gets (design 8.8): 0 full face, 1, 2, or 3 = not drawn (the boat's own lod model takes over). The thresholds are quality.sailors = { lod0, lod1, lod2 } of the preset;
 * the player's figure ignores distance: LOD 0 where the preset has LOD 0 at all, LOD 1 at low. At low the AI crews are not drawn (all thresholds 0).
 */
export function lodFor(dist, quality, isPlayer) {
  const q = (quality && quality.sailors) || { lod0: 30, lod1: 80, lod2: 160 };
  if (isPlayer) return q.lod0 > 0 ? 0 : 1;
  if (dist <= q.lod0) return 0;
  if (dist <= q.lod1) return 1;
  if (dist <= q.lod2) return 2;
  return 3;
}

/**
 * True when an AI boat with a skinned crew is beyond LOD 2 and shows its own low model instead (no crew, design 8.8): at the presets with sailors that is dist > lod2 (high 160 m, med 120 m, the old lod120 boundary),
 * with a 5 percent hysteresis band so a boat at the edge does not flicker. Presets without sailors (lod2 = 0) keep the aiDetail rule alone.
 */
export function beyondCrew(dist, quality, wasLow) {
  const l2 = quality && quality.sailors ? quality.sailors.lod2 : 0;
  return l2 > 0 && (dist || 0) > (wasLow ? l2 * 0.95 : l2);
}

// ------------------------------------------------------------------ the figure
export function createSailor(o) {
  o = o || {};
  const look = o.look, quality = o.quality || null, bd = BUILDS[look.build] || BUILDS.youth, long = look.hairStyle === 'long';
  const s = look.H / bd.Hreal, firstPerson = o.firstPerson != null ? !!o.firstPerson : !!look.isPlayer;
  const sk = createSkeleton(bd, long);
  const group = new THREE.Group(); group.name = 'sailor'; group.scale.setScalar(s);
  const gk = geometryKey(look), figOpts = { hair: look.hairStyle, gear: look.gear, shorts: look.shorts, glasses: look.glasses };
  let lod = 0, geoKey = null, matRef = null, wetStep = 0, ghost = false, disposed = false, acc = 0, solved = false, handsKey = null;
  const geoOf = n => acquireGeometry(gk + '|' + n, () => buildFigure(bd, Object.assign({ lod: n }, figOpts)));
  const startMat = acquireMaterial(look.palette, 0, false); matRef = startMat.key;
  const mesh = new THREE.SkinnedMesh(geoOf(0), startMat.mat); geoKey = gk + '|0';
  mesh.name = 'sailor-body'; mesh.userData.sailor = true; mesh.frustumCulled = false;
  mesh.castShadow = !!(quality && quality.shadows);
  group.add(mesh, sk.root);
  mesh.updateMatrixWorld(true);
  mesh.bind(sk.skeleton, new THREE.Matrix4());
  let handsMesh = null;
  if (firstPerson) { // the forearms and mittens on layer 0 (the cockpit view), the body on layer 1 (the chase view only)
    handsKey = 'hands|' + look.build;
    handsMesh = new THREE.SkinnedMesh(acquireGeometry(handsKey, () => buildFigure(bd, { hands: true })), startMat.mat);
    handsMesh.name = 'sailor-hands'; handsMesh.userData.sailor = true; handsMesh.frustumCulled = false;
    group.add(handsMesh); handsMesh.bind(sk.skeleton, new THREE.Matrix4());
    mesh.layers.set(1); handsMesh.layers.set(0);
  }
  const rig = { bones: sk.bones, off: sk.off, bd, inv: 1 / s, st: newIkState() };

  function applyMaterial() {
    const e = acquireMaterial(look.palette, wetStep, ghost);
    releaseMaterial(matRef); matRef = e.key;
    mesh.material = e.mat; if (handsMesh) handsMesh.material = e.mat;
  }
  const api = {
    group, mesh, handsMesh, look, skeleton: sk, bones: sk.bones, scale: s, rig,
    get lod() { return lod; },
    /** Solve the figure to the targets (poses.newTargets()); at LOD 1 / 2 only 30 / 15 times a second. Returns the largest end-effector error in figure metres (0 when skipped or reached). */
    setPose(T, dt) {
      if (disposed || !group.visible) return 0;
      acc += dt;
      const hz = LOD_HZ[Math.min(lod, 2)];
      if (solved && hz > 0 && acc < 1 / hz) return 0;
      const step = solved ? acc : dt; acc = 0; solved = true;
      return solveFigure(rig, T, step);
    },
    setLod(n) {
      if (disposed) return;
      n = n | 0;
      if (n >= 3) { group.visible = false; return; }
      group.visible = true;
      if (n === lod) return;
      const old = geoKey; geoKey = gk + '|' + n; mesh.geometry = geoOf(n); releaseGeometry(old); lod = n; acc = 1; // solve at the next setPose
    },
    setGhost(on) { on = !!on; if (disposed || on === ghost) return; ghost = on; applyMaterial(); },
    setWet(k) { if (disposed) return; const st = Math.round(Math.max(0, Math.min(1, k || 0)) * WET_STEPS); if (st === wetStep) return; wetStep = st; applyMaterial(); },
    get ghost() { return ghost; }, get wet() { return wetStep / WET_STEPS; },
    /** The eight colours as '#rrggbb' strings: the look's palette with the wet look applied. */
    palette() {
      if (!wetStep) return look.palette.slice();
      const a = paletteArray(look.palette, wetStep / WET_STEPS), out = [];
      for (let i = 0; i < 8; i++) out.push('#' + tmpC.setRGB(a[i * 3], a[i * 3 + 1], a[i * 3 + 2]).getHexString());
      return out;
    },
    /** The material this figure draws with right now (tests). */
    get material() { return mesh.material; },
    dispose() {
      if (disposed) return; disposed = true;
      releaseGeometry(geoKey); if (handsKey) releaseGeometry(handsKey); releaseMaterial(matRef);
      if (group.parent) group.parent.remove(group);
      sk.skeleton.dispose();
      group.remove(mesh, sk.root); if (handsMesh) group.remove(handsMesh);
    },
  };
  return api;
}
