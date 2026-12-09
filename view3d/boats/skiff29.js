// KØS SEJL 3D - boats/skiff29.js: the 29er (modes spec 6.3): a two-person high-performance skiff with a tall Bermudan rig, a jib, an asymmetric gennaker on a retractable carbon pole and TRAPEZE.
// The helm hikes at the aft rail; the crew hangs from a wire from the hounds (0.72 x mast) on the windward rail, leaning out 1.3 x b.hike m beyond the gunwale, and comes in and goes out again
// over 1.1 s around a tack or gybe (b.maneuverT). The trapeze is drawn only when cls.trapeze. A capsized 29er that stays down longer than half its recoverTime turns turtle (visual only: the hull rolls
// to 170 deg, the mast points down, the crew float beside it). L 4.45 x B 1.77 come from KOS.Boats. The mast (6.0 m) and boom (3.1 m) are the builder's own rounded values (view3d/CREDITS.md); the
// sail outlines are fitted so the main and the jib cloth equal cls.sailArea x (1 - jibShare) and x jibShare and the gennaker 1.0 x sailArea. Dims and rig row are mirrored in classes.json.
import * as THREE from '../vendor/three.module.min.js';
import { buildDinghy } from './kit.js';
import { hikeBody } from '../rig.js';

export const dims = { length: 4.45, beam: 1.77 };

/** The row of classes.json for this class (the data the tests read). */
export const ROW = {
  mast: 6.0, boom: 3.1, boomY: 0.8, mastZ: -0.8,
  sail: { foot: 3.1, luff: 4.95, headX: 0.45, headH: 5.0 },
  jib: { foot: 1.75, luff: 4.3, headX: 0.04, headH: 4.3, tackY: 0.45, stayZ: -1.95, rake: 0.256 },
  kite: { kind: 'asym', area: 12.5, sprit: 1.2 },
  crew: [{ role: 'helm', seat: 'hiking, aft rail', hike: 'strap, hard' }, { role: 'crew', seat: 'trapeze (wire from the hounds)', hike: 'out to 1.3 m' }],
  eye: { h0: [0.742566, 1.118344, 1.1], h1: [1.227096, 0.96091, 1.15] },
};

// the helm hikes from the side deck (half beam 0.88, sheer 0.34 at z 1.1), feet under the strap; the crew sits on the deck forward of the helm until the trapeze takes him out (kit.trapezePose)
const BODY = hikeBody({
  hb: 0.88, sy: 0.34, z: 1.1, D: 0.68, l0: -4, l1: 40, hipDx: 0.06,
  sheet: { x: 0.3, dx: 0.25, y: 0.72, z: 0.78 }, tiller: { x: 0.45, dx: 0.45, y: 0.56, z: 1.0 },
  knee0: [[0.58, 0.58, 1.02], [0.68, 0.58, 1.06]], foot0: [[0.38, -0.04, 1.04], [0.52, -0.04, 1.08]],
  knee1: [[0.46, 0.55, 1.0], [0.56, 0.55, 1.04]], foot1: [[0.16, -0.04, 1.02], [0.3, -0.04, 1.06]],
});
const CREW = Object.assign(hikeBody({
  hb: 0.88, sy: 0.34, z: 0.0, D: 0.7, l0: -2, l1: 22,
  sheet: { x: 0.3, dx: 0.1, y: 0.6, z: -0.3 }, tiller: { x: 0.45, dx: 0.1, y: 0.5, z: 0.1 },
  knee0: [[0.56, 0.56, -0.08], [0.66, 0.56, -0.04]], foot0: [[0.36, -0.04, -0.1], [0.5, -0.04, -0.06]],
  knee1: [[0.46, 0.54, -0.08], [0.56, 0.54, -0.04]], foot1: [[0.18, -0.04, -0.1], [0.32, -0.04, -0.06]],
}), { kind: 'trap' });

const M = {
  id: '29er', L: 4.45, B: 1.77, row: ROW, body: BODY, crews: [CREW], trapeze: true, turtle: true, kiteColor: 0x7b3fb8, kiteE1: [3.0, 0.2, 1.0], kiteCap: 1.8, hoistS: 3.2, numY: 200,
  // plan: a fine bow with rocker, a flat wide run aft for planing
  stations: (L, B) => { const H = B / 2; return [
    { f: 0, half: 0, keel: 0.22, sheer: 0.52 }, { f: 0.05, half: 0.26 * H, keel: 0.14, sheer: 0.48 }, { f: 0.14, half: 0.58 * H, keel: 0.05, sheer: 0.42 },
    { f: 0.3, half: 0.9 * H, keel: -0.04, sheer: 0.37 }, { f: 0.5, half: H, keel: -0.1, sheer: 0.34 }, { f: 0.72, half: 0.99 * H, keel: -0.1, sheer: 0.34 },
    { f: 0.9, half: 0.93 * H, keel: -0.05, sheer: 0.36 }, { f: 1, half: 0.88 * H, keel: -0.01, sheer: 0.38 },
  ]; },
  deck: [{ f0: 0, f1: 0.3, w0: 2, w1: 2 }, { f0: 0.3, f1: 0.9, w0: 0.22, w1: 0.2 }, { f0: 0.9, f1: 1, w0: 2, w1: 2 }],
  soleW: 0.75, soleL: 2.5, soleZ: 0.4, caseZ: -0.1, caseL: 0.55, caseH: 0.42, boardLen: 0.95, tillerLen: 1.0, blockZ: 0.7, rudderH: 0.9,
  details({ boat, mats, hull }) {
    const z0 = hull.zAt(0.3);
    const bulk = new THREE.Mesh(new THREE.BoxGeometry(hull.halfAt(0.3) * 1.9, 0.22, 0.04), mats.interior);
    bulk.position.set(0, hull.sheerAt(0.3) - 0.1, z0); boat.add(bulk);
    for (const side of [-1, 1]) {
      const hs = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, 1.7), mats.strap); // hiking straps
      hs.position.set(side * 0.1, -0.02, 0.45); hs.rotation.x = 0.03; boat.add(hs);
      const wing = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.03, 1.5), mats.carbon); // the gunwale rail the crew stands on
      wing.position.set(side * (hull.halfAt(0.5) + 0.02), hull.sheerAt(0.5) + 0.03, hull.zAt(0.52)); wing.castShadow = true; boat.add(wing);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 6, 12), mats.black);
    ring.position.set(0, hull.sheerAt(0) + 0.02, hull.zAt(0) + 0.03); boat.add(ring);
    return null;
  },
};

/** build(THREE, opts) -> BoatView (registry contract). */
export function build(_THREE, opts) { return buildDinghy(opts, M); }
