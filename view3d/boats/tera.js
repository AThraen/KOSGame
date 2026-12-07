// KØS SEJL 3D - boats/tera.js: the Tera (modes spec 6.3): a small pram dinghy with a rounded bow, side decks, una (cat) rig with a one-piece sail,
// centreboard, transom rudder with a tiller extension. The helm sits on the side deck and hikes out with the strap.
// L 2.87 x B 1.22 come from KOS.Boats (cls.length, cls.beam). The mast (3.4 m above the deck) and boom (2.1 m) are the builder's own rounded values (view3d/CREDITS.md);
// the sail outline is fitted so the cloth area equals cls.sailArea. Dims and rig row are mirrored in classes.json (a test keeps the two equal).
import * as THREE from '../vendor/three.module.min.js';
import { buildDinghy } from './kit.js';

export const dims = { length: 2.87, beam: 1.22 };

/** The row of classes.json for this class (the data the tests read). */
export const ROW = {
  mast: 3.4, boom: 2.1, boomY: 0.75, mastZ: -0.72,
  sail: { foot: 2.05, luff: 2.62, headX: 0.85, headH: 2.57 },
  jib: null, kite: null,
  crew: [{ role: 'helm', seat: 'side deck', hike: 'strap' }],
  eye: { h0: [0.45, 1.0, 0.55], h1: [0.78, 0.82, 0.6] },
};

const BODY = {
  head: { x: 0.45, dx: 0.33, y: 1.0, dy: -0.18, z: 0.55, dz: 0.05 },
  hip: { x: 0.52, dx: 0.12, y: 0.4, dy: -0.04, z: 0.55 },
  sheet: { x: 0.22, dx: 0.1, y: 0.58, z: 0.25 },
  tiller: { x: 0.3, dx: 0.2, y: 0.55, z: 0.5 },
  knee: [[0.28, 0.42, 0.42], [0.28, 0.42, 0.64]],
  foot: [[0.12, -0.04, 0.4], [0.12, -0.04, 0.66]],
  hipOff: [[0, 0, -0.1], [0, 0, 0.12]],
  shF: [-0.12, -0.3, -0.12], shA: [-0.02, -0.3, 0.18],
  vest: [0.05, -0.38, 0.02], lean: [0.3, 0.6], duck: 0.3,
};

const M = {
  id: 'tera', L: 2.87, B: 1.22, row: ROW, body: BODY,
  // plan: a rounded pram bow (half beam 0.5 H at the bow transom, filling out quickly), full amidships, narrower transom
  stations: (L, B) => { const H = B / 2; return [
    { f: 0, half: 0.5 * H, keel: 0.12, sheer: 0.40 }, { f: 0.03, half: 0.7 * H, keel: 0.08, sheer: 0.385 }, { f: 0.1, half: 0.87 * H, keel: 0.02, sheer: 0.35 },
    { f: 0.25, half: 0.98 * H, keel: -0.06, sheer: 0.325 }, { f: 0.45, half: H, keel: -0.11, sheer: 0.305 }, { f: 0.7, half: 0.97 * H, keel: -0.1, sheer: 0.305 },
    { f: 0.9, half: 0.88 * H, keel: -0.06, sheer: 0.32 }, { f: 1, half: 0.78 * H, keel: -0.03, sheer: 0.33 },
  ]; },
  deck: [{ f0: 0, f1: 0.28, w0: 2, w1: 2 }, { f0: 0.28, f1: 0.88, w0: 0.15, w1: 0.12 }, { f0: 0.88, f1: 1, w0: 2, w1: 2 }],
  soleW: 0.6, soleL: 1.72, soleZ: 0.23, caseZ: -0.1, caseL: 0.4, caseH: 0.34, boardLen: 0.65, tillerLen: 0.72,
  details({ boat, mats, hull }) {
    const z0 = hull.zAt(0.28);
    const bulk = new THREE.Mesh(new THREE.BoxGeometry(hull.halfAt(0.28) * 1.9, 0.18, 0.04), mats.interior);
    bulk.position.set(0, hull.sheerAt(0.28) - 0.08, z0); boat.add(bulk);
    for (const side of [-1, 1]) { // hiking straps under the side decks
      const hs = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, 1.0), mats.strap);
      hs.position.set(side * 0.1, -0.03, 0.5); hs.rotation.x = 0.04; boat.add(hs);
    }
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 6, 12), mats.black); // bow towing ring
    handle.position.set(0, hull.sheerAt(0) + 0.02, hull.zAt(0) - 0.03); boat.add(handle);
    const bailer = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.055, 0.13, 10, 1, true), new THREE.MeshStandardMaterial({ color: 0xe0443b, roughness: 0.4, side: THREE.DoubleSide }));
    bailer.rotation.z = 1.2; bailer.position.set(0.16, -0.03, 0.2); boat.add(bailer);
    return null;
  },
};

/** build(THREE, opts) -> BoatView (registry contract). */
export function build(_THREE, opts) { return buildDinghy(opts, M); }
