// KØS SEJL 3D - boats/ilca.js: the ILCA (modes spec 6.3): the Olympic single-hander. Una rig with a two-piece mast that bends with the breeze, a sail with a
// clear window panel, centreboard, transom rudder with a long tiller extension. The sailor hikes hard from the windward deck, feet under the strap,
// mainsheet in one hand and the extension in the other; b.hike drives the lean out to 1.05 m.
// L 4.23 x B 1.39 come from KOS.Boats. The mast (4.9 m above the deck) and boom (2.9 m) are the builder's own rounded values (view3d/CREDITS.md); the sail outline
// is fitted so the cloth area equals cls.sailArea. Dims and rig row are mirrored in classes.json (a test keeps the two equal).
import * as THREE from '../vendor/three.module.min.js';
import { buildDinghy } from './kit.js';
import { hikeBody } from '../rig.js';

export const dims = { length: 4.23, beam: 1.39 };

/** The row of classes.json for this class (the data the tests read). */
export const ROW = {
  mast: 4.9, boom: 2.9, boomY: 0.95, mastZ: -0.93,
  sail: { foot: 2.85, luff: 3.9, headX: 0.85, headH: 3.85 },
  jib: null, kite: null,
  crew: [{ role: 'helm', seat: 'windward deck', hike: 'strap, hard' }],
  eye: { h0: [0.522566, 1.123344, 0.78], h1: [0.969694, 0.995132, 0.83] },
};

// the helm sits on the side deck (half beam 0.66, sheer 0.345 at z 0.78), the feet hooked under the hiking strap, the torso leaning out with the wind
const BODY = hikeBody({
  hb: 0.66, sy: 0.345, z: 0.78, D: 0.68, l0: -4, l1: 36, hipDx: 0.06,
  sheet: { x: 0.3, dx: 0.12, y: 0.6, z: 0.42 }, tiller: { x: 0.4, dx: 0.22, y: 0.52, z: 0.7 },
  knee0: [[0.4, 0.55, 0.7], [0.5, 0.55, 0.74]], foot0: [[0.22, 0, 0.74], [0.36, 0, 0.78]],
  knee1: [[0.3, 0.5, 0.66], [0.4, 0.5, 0.7]], foot1: [[0.02, 0, 0.72], [0.14, 0, 0.76]],
});

const M = {
  id: 'ilca', L: 4.23, B: 1.39, row: ROW, body: BODY, window: true, badge: true, numY: 200,
  stations: (L, B) => { const H = B / 2; return [
    { f: 0, half: 0, keel: 0.2, sheer: 0.5 }, { f: 0.04, half: 0.25 * H, keel: 0.13, sheer: 0.47 }, { f: 0.12, half: 0.55 * H, keel: 0.05, sheer: 0.42 },
    { f: 0.25, half: 0.82 * H, keel: -0.04, sheer: 0.37 }, { f: 0.45, half: H, keel: -0.11, sheer: 0.34 }, { f: 0.65, half: 0.97 * H, keel: -0.12, sheer: 0.34 },
    { f: 0.85, half: 0.86 * H, keel: -0.08, sheer: 0.36 }, { f: 1, half: 0.75 * H, keel: -0.02, sheer: 0.38 },
  ]; },
  deck: [{ f0: 0, f1: 0.34, w0: 2, w1: 2 }, { f0: 0.34, f1: 0.88, w0: 0.2, w1: 0.17 }, { f0: 0.88, f1: 1, w0: 2, w1: 2 }],
  soleW: 0.55, soleL: 2.28, soleZ: 0.47, caseZ: -0.35, caseL: 0.55, caseH: 0.42, boardLen: 0.8, tillerLen: 0.85, blockZ: 0.55,
  bend: (b, st) => 0.025 + 0.07 * Math.min(1, Math.max(0, (b.aws || 0) / 12)) * (1 - (st.luff || 0)),
  details({ boat, mats, hull }) {
    const z0 = hull.zAt(0.34);
    const bulk = new THREE.Mesh(new THREE.BoxGeometry(hull.halfAt(0.34) * 1.9, 0.2, 0.04), mats.interior);
    bulk.position.set(0, hull.sheerAt(0.34) - 0.09, z0); boat.add(bulk);
    for (const side of [-1, 1]) { // the long hiking strap, plus toe rails
      const hs = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, 1.4), mats.strap);
      hs.position.set(side * 0.12, -0.01, 0.78); hs.rotation.x = 0.03; boat.add(hs);
    }
    const eye = new THREE.Mesh(new THREE.TorusGeometry(0.035, 0.007, 6, 10), mats.black); // bow eye
    eye.position.set(0, hull.sheerAt(0) + 0.015, hull.zAt(0) + 0.04); boat.add(eye);
    return null;
  },
};

/** build(THREE, opts) -> BoatView (registry contract). */
export function build(_THREE, opts) { return buildDinghy(opts, M); }
