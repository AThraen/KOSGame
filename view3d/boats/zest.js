// KØS SEJL 3D - boats/zest.js: the RS Zest (modes spec 6.3): a wide, stable two-person trainer with a Bermudan main and a jib on the forestay (sheet angle b.jibAng,
// backed and flogging while b.jibLuffing), self-bailers in the sole and no spinnaker. The helm sits aft on the side deck, the crew forward of the helm on the same deck;
// the crew crosses on a tack and crouches while b.maneuverT runs.
// L 3.50 x B 1.42 come from KOS.Boats. The mast (4.6 m above the deck) and boom (2.3 m) are the builder's own rounded values (view3d/CREDITS.md); the sail outlines are
// fitted so the main and the jib cloth equal cls.sailArea x (1 - jibShare) and x jibShare. Dims and rig row are mirrored in classes.json (a test keeps the two equal).
import * as THREE from '../vendor/three.module.min.js';
import { buildDinghy } from './kit.js';

export const dims = { length: 3.5, beam: 1.42 };

/** The row of classes.json for this class (the data the tests read). */
export const ROW = {
  mast: 4.6, boom: 2.3, boomY: 0.75, mastZ: -0.55,
  sail: { foot: 2.2, luff: 3.5, headX: 0.1, headH: 3.56 },
  jib: { foot: 1.3, luff: 2.7, headX: 0.04, headH: 2.7, tackY: 0.5, stayZ: -1.62, rake: 0.355 },
  kite: null,
  crew: [{ role: 'helm', seat: 'side deck, aft', hike: 'strap' }, { role: 'crew', seat: 'side deck, forward', hike: 'strap' }],
  eye: { h0: [0.5, 1.05, 0.95], h1: [0.85, 0.9, 1.0] },
};

const COMMON = { hipOff: [[0, 0, -0.1], [0, 0, 0.12]], shF: [-0.12, -0.3, -0.12], shA: [-0.02, -0.3, 0.18], vest: [0.05, -0.38, 0.02], lean: [0.3, 0.6], duck: 0.3 };
const BODY = Object.assign({
  head: { x: 0.5, dx: 0.35, y: 1.05, dy: -0.15, z: 0.95, dz: 0.05 },
  hip: { x: 0.6, dx: 0.12, y: 0.42, dy: -0.04, z: 0.95 },
  sheet: { x: 0.22, dx: 0.1, y: 0.6, z: 0.65 },
  tiller: { x: 0.3, dx: 0.2, y: 0.57, z: 0.9 },
  knee: [[0.3, 0.45, 0.82], [0.3, 0.45, 1.04]],
  foot: [[0.12, -0.04, 0.8], [0.12, -0.04, 1.06]],
}, COMMON);
const CREW = Object.assign({
  head: { x: 0.5, dx: 0.35, y: 1.05, dy: -0.15, z: 0.05, dz: 0.03 },
  hip: { x: 0.6, dx: 0.12, y: 0.42, dy: -0.04, z: 0.05 },
  sheet: { x: 0.25, dx: 0.08, y: 0.55, z: -0.3 },
  tiller: { x: 0.45, dx: 0.1, y: 0.48, z: 0.15 },
  knee: [[0.3, 0.45, -0.08], [0.3, 0.45, 0.14]],
  foot: [[0.12, -0.04, -0.1], [0.12, -0.04, 0.16]],
}, COMMON);

const M = {
  id: 'zest', L: 3.5, B: 1.42, row: ROW, body: BODY, crew2: CREW,
  // plan: a full, rounded bow and a wide flat run aft (the stable school hull)
  stations: (L, B) => { const H = B / 2; return [
    { f: 0, half: 0, keel: 0.18, sheer: 0.48 }, { f: 0.05, half: 0.3 * H, keel: 0.12, sheer: 0.45 }, { f: 0.15, half: 0.64 * H, keel: 0.05, sheer: 0.4 },
    { f: 0.3, half: 0.9 * H, keel: -0.03, sheer: 0.36 }, { f: 0.5, half: H, keel: -0.1, sheer: 0.33 }, { f: 0.7, half: 0.98 * H, keel: -0.1, sheer: 0.33 },
    { f: 0.88, half: 0.9 * H, keel: -0.06, sheer: 0.35 }, { f: 1, half: 0.8 * H, keel: -0.02, sheer: 0.37 },
  ]; },
  deck: [{ f0: 0, f1: 0.28, w0: 2, w1: 2 }, { f0: 0.28, f1: 0.88, w0: 0.22, w1: 0.2 }, { f0: 0.88, f1: 1, w0: 2, w1: 2 }],
  soleW: 0.7, soleL: 2.1, soleZ: 0.3, caseZ: -0.15, caseL: 0.5, caseH: 0.4, boardLen: 0.8, tillerLen: 0.9, blockZ: 0.6,
  details({ boat, mats, hull }) {
    const z0 = hull.zAt(0.28);
    const bulk = new THREE.Mesh(new THREE.BoxGeometry(hull.halfAt(0.28) * 1.9, 0.2, 0.04), mats.interior);
    bulk.position.set(0, hull.sheerAt(0.28) - 0.09, z0); boat.add(bulk);
    for (const side of [-1, 1]) {
      const hs = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, 1.5), mats.strap); // hiking straps
      hs.position.set(side * 0.1, -0.02, 0.55); hs.rotation.x = 0.03; boat.add(hs);
      const bailer = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.04, 12), new THREE.MeshStandardMaterial({ color: 0xe0443b, roughness: 0.4 })); // self-bailers
      bailer.position.set(side * 0.16, -0.045, hull.zAt(0.9)); boat.add(bailer);
      const flap = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.01, 0.1), mats.black); flap.position.set(side * 0.16, -0.075, hull.zAt(0.9) + 0.09); boat.add(flap);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 6, 12), mats.black); // bow towing ring
    ring.position.set(0, hull.sheerAt(0) + 0.02, hull.zAt(0) + 0.03); boat.add(ring);
    return null;
  },
};

/** build(THREE, opts) -> BoatView (registry contract). */
export function build(_THREE, opts) { return buildDinghy(opts, M); }
