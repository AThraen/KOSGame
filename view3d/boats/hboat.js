// KØS SEJL 3D - boats/hboat.js: the H-boat (modes spec 6.3): a classic Nordic keelboat with a masthead sloop (main + jib, jibShare 0.35), a fin keel and a spade rudder below the waterline, a small coachroof,
// a cockpit with coamings and a tiller, and a SYMMETRIC spinnaker on a pole (pole to windward, sheet to leeward). Three crew: the helmsman on the windward deck aft, the jib trimmer and a third
// on the windward side deck. It never capsizes (canCapsize false): the hull heel is clamped to the class maxHeel and the sails flog at the limit. L 8.28 x B 2.18 come from KOS.Boats. The mast (9.5 m)
// and boom (3.4 m) are the builder's own rounded values (view3d/CREDITS.md); the sail outlines are fitted so the main and the jib cloth equal cls.sailArea x (1 - jibShare) and x jibShare and the
// spinnaker cloth 1.1 x sailArea (a roached cloth: the corner triangle is smaller). Dims and rig row are mirrored in classes.json.
import * as THREE from '../vendor/three.module.min.js';
import { buildDinghy, railSitBody } from './kit.js';

export const dims = { length: 8.28, beam: 2.18 };

/** The row of classes.json for this class (the data the tests read). */
export const ROW = {
  mast: 9.5, boom: 3.4, boomY: 1.5, mastZ: -1.45,
  sail: { foot: 3.4, luff: 7.9, headX: 1.5, headH: 7.95 },
  jib: { foot: 2.5, luff: 8.45, headX: 0.04, headH: 8.45, tackY: 0.75, stayZ: -3.7, rake: 0.26 },
  kite: { kind: 'sym', area: 33, sprit: 2.4 },
  crew: [{ role: 'helm', seat: 'windward side deck, aft', hike: 'barely' }, { role: 'jib trimmer', seat: 'windward side deck, cockpit' }, { role: 'crew', seat: 'windward side deck, amidships' }],
  eye: { h0: [0.9, 1.4, 1.5], h1: [1.184716, 1.339482, 1.55] },
};

// S1: the crew sit on the windward rail (the deck edge: half beam 1.09 / sheer 0.62 amidships), the helm aft with the tiller, the jib trimmer and the third forward of him
const BODY = railSitBody({
  hb: 1.02, sy: 0.6, z: 1.5, D: 0.7, l1: 24, sole: 0.3,
});
const JIBMAN = railSitBody({ hb: 1.09, sy: 0.62, z: 0.5, D: 0.7, l1: 26, sole: 0.3 });
const THIRD = railSitBody({ hb: 1.06, sy: 0.63, z: -0.6, D: 0.7, l1: 26, sole: 0.5 });

const M = {
  id: 'hboat', rail: { x: 0.98, y: 0.88, z0: -1.3, z1: 0.7 }, L: 8.28, B: 2.18, row: ROW, body: BODY, crews: [JIBMAN, THIRD], keelboat: true, kiteColor: 0xe9d24a, kiteE1: [4.2, 0, 0.9], kiteRoach: { leech: 0.2, foot: 0.18 }, poleLen: 2.4, poleY: 1.4,
  battens: 4, lowH: 0.9, numY: 190, shrTop: 0.95, backstay: true,
  // plan: a moderately long overhang at the bow, full amidships, a narrow canoe stern; hull bottom 0.35 m below the waterline (the fin carries the rest)
  stations: (L, B) => { const H = B / 2; return [
    { f: 0, half: 0, keel: 0.12, sheer: 0.86 }, { f: 0.04, half: 0.22 * H, keel: -0.05, sheer: 0.8 }, { f: 0.12, half: 0.5 * H, keel: -0.2, sheer: 0.73 },
    { f: 0.3, half: 0.85 * H, keel: -0.32, sheer: 0.66 }, { f: 0.5, half: H, keel: -0.36, sheer: 0.62 }, { f: 0.7, half: 0.93 * H, keel: -0.32, sheer: 0.6 },
    { f: 0.88, half: 0.72 * H, keel: -0.16, sheer: 0.6 }, { f: 1, half: 0.5 * H, keel: -0.02, sheer: 0.63 },
  ]; },
  deck: [{ f0: 0, f1: 0.62, w0: 2, w1: 2 }, { f0: 0.62, f1: 0.93, w0: 0.5, w1: 0.42 }, { f0: 0.93, f1: 1, w0: 2, w1: 2 }],
  coachroof: { z: -0.1, w0: 1.15, w1: 0.85, l0: 1.8, l1: 1.25, h: 0.3 },
  coamings: { f0: 0.62, f1: 0.93, w0: 0.5, w1: 0.42, h: 0.2 },
  keel: { z0: -0.8, c0: 1.5, c1: 0.65, sweep: 0.5, thick: 0.07, bulb: { r: 0.12, len: 0.8 } },
  soleW: 0.95, soleL: 2.4, soleZ: 2.35, soleY: 0.25, rudderZ: 3.7, rudderH: 0.9, rudderChord: 0.4, bladeY: -0.7, tillerLen: 1.6, tillerY: 0.88, blockZ: 2.5, blockY: 0.7,
  details({ boat, mats, hull }) {
    for (const side of [-1, 1]) { // a toe rail of the deck edge is the trim rail; add the cockpit seat edges and a winch each side
      const winch = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.07, 10), mats.alu);
      winch.position.set(side * 0.62, hull.sheerAt(0.7) + 0.2, hull.zAt(0.68)); boat.add(winch);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.01, 6, 12), mats.black); // bow fairlead
    ring.position.set(0, hull.sheerAt(0) + 0.02, hull.zAt(0) + 0.05); boat.add(ring);
    // the club's H-boats (as in 2D): red topsides, white deck, 'KØS Sejlsport' in white along both sides. Every H-boat in the game is a club boat, so a profile boat colour does not repaint it.
    mats.hull.color.set('#c8262e'); mats.deck.color.set('#f4f1ea');
    livery(boat, hull);
    return null;
  },
};

// ---- the club livery: 'KØS Sejlsport' in white on the red topsides, a thin strip that follows the hull's side (both sides read bow-ward from outside)
let liveryCanvas = null;
function liveryImage() {
  if (liveryCanvas || typeof document === 'undefined') return liveryCanvas;
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 1024, 128); g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 92px ui-rounded, "Segoe UI", system-ui, sans-serif'; g.fillText('KØS Sejlsport', 512, 68);
  return (liveryCanvas = c);
}
function livery(boat, hull) {
  const img = liveryImage(); if (!img) return;
  const f0 = 0.28, f1 = 0.68, y0 = 0.13, y1 = 0.57, N = 16, keelY = -0.36, sheerMid = hull.sheerAt(0.5);
  for (const side of [1, -1]) {
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= N; i++) {
      const u = i / N, f = side > 0 ? f1 + (f0 - f1) * u : f0 + (f1 - f0) * u, z = hull.zAt(f), h = hull.halfAt(f), sh = hull.sheerAt(f);
      for (const [y, v] of [[y0, 0], [y1, 1]]) {
        const x = h * (1 - 0.2 * Math.max(0, sh - y) / (sh - keelY)) + 0.012; // the chine pulls the side in towards the keel (loft chine 0.8)
        pos.push(side * x, y + (sh - sheerMid) * 0.5, z); uv.push(u, v);
      }
      if (i < N) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals();
    const tex = new THREE.CanvasTexture(img); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.4, side: THREE.DoubleSide, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const m = new THREE.Mesh(geo, mat); m.name = 'hboat-livery'; m.renderOrder = 1; boat.add(m);
  }
}

// ---- the wet look (Soslag, modes spec 9.8): setCrewMood('wet', w), w = the crew's wet meter 0..100. The kit's setCrewMood sends k = w / 100 to every crew sailor (sailor.setWet: their eight palette colours blend towards
// the wet blue by up to 70 percent, quantised in 8 steps, never lighter than dry, setWet(0) restores the exact palette); this class adds the player's first-person body (its own materials) and darkens the cockpit
// (the sole and the interior) up to 30 percent. Other moods reset to dry. The originals are kept, so the tint is a pure function of w (monotone: a higher w is never lighter). Cosmetic only.
const WET_TINT = new THREE.Color(0x10264a), WET_DARK = new THREE.Color(0x3a4a5c);
function wetLook(view) {
  const inf = view.info, saved = new Map(), parts = [];
  const take = o => { if (o.isMesh && o.material && !Array.isArray(o.material) && o.material.color && !o.userData.sailor && !saved.has(o.material)) { saved.set(o.material, o.material.color.clone()); parts.push(o.material); } };
  if (inf.cockpitBody) inf.cockpitBody.traverse(take);
  const floor = [];
  for (const m of [inf.mats && inf.mats.interior, inf.mats && inf.mats.sole]) if (m && m.color) { saved.set(m, m.color.clone()); floor.push(m); }
  let cur = -1;
  return function (w) {
    const k = Math.max(0, Math.min(1, (w || 0) / 100));
    if (k === cur) return; cur = k;
    for (const m of parts) m.color.copy(saved.get(m)).lerp(WET_TINT, 0.7 * k);
    for (const m of floor) m.color.copy(saved.get(m)).lerp(WET_DARK, 0.3 * k);
  };
}

/** build(THREE, opts) -> BoatView (registry contract). */
export function build(_THREE, opts) {
  const view = buildDinghy(opts, M);
  const paint = wetLook(view);
  view.wet = 0;
  const sailorsWet = view.setCrewMood; // the kit's: the crew sailors through setWet (and view.wet)
  view.setCrewMood = function (mood, w) { sailorsWet(mood, w); paint(view.wet); };
  return view;
}
