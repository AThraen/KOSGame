// KØS SEJL 3D - boats/feva.js: the RS Feva (modes spec 6.3): a two-person sailing-school dinghy with a Bermudan main, a jib on the forestay (sheet angle b.jibAng) and an
// asymmetric gennaker on a bowsprit that telescopes out while b.spinnaker. Kite states: packed (a bag on the foredeck), full, collapsing (b.spiCollapsed); it flies to leeward
// by b.tack (cloth updated at 20 Hz for AI boats). Helm aft, crew forward of the helm, both on the side deck; the crew goes to the bow to hoist, crosses on a tack.
// L 3.64 x B 1.42 come from KOS.Boats. The mast (4.9 m above the deck) and boom (2.5 m) are the builder's own rounded values (view3d/CREDITS.md); the sail outlines are fitted
// so the main and the jib cloth equal cls.sailArea x (1 - jibShare) and x jibShare and the gennaker equals 1.0 x sailArea. Dims and rig row are mirrored in classes.json.
import * as THREE from '../vendor/three.module.min.js';
import { buildDinghy } from './kit.js';

export const dims = { length: 3.64, beam: 1.42 };

/** The row of classes.json for this class (the data the tests read). */
export const ROW = {
  mast: 4.9, boom: 2.5, boomY: 0.8, mastZ: -0.6,
  sail: { foot: 2.45, luff: 4.0, headX: 0.32, headH: 4.05 },
  jib: { foot: 1.6, luff: 3.0, headX: 0.04, headH: 3.0, tackY: 0.52, stayZ: -1.72, rake: 0.34 },
  kite: { kind: 'asym', area: 8.0, sprit: 0.9 },
  crew: [{ role: 'helm', seat: 'side deck, aft', hike: 'strap' }, { role: 'crew', seat: 'side deck, forward (bow to hoist)', hike: 'strap' }],
  eye: { h0: [0.5, 1.05, 0.95], h1: [0.88, 0.88, 1.0] },
};

const COMMON = { hipOff: [[0, 0, -0.1], [0, 0, 0.12]], shF: [-0.12, -0.3, -0.12], shA: [-0.02, -0.3, 0.18], vest: [0.05, -0.38, 0.02], lean: [0.3, 0.6], duck: 0.3 };
const BODY = Object.assign({
  head: { x: 0.5, dx: 0.38, y: 1.05, dy: -0.17, z: 0.95, dz: 0.05 },
  hip: { x: 0.6, dx: 0.14, y: 0.42, dy: -0.05, z: 0.95 },
  sheet: { x: 0.22, dx: 0.1, y: 0.6, z: 0.65 },
  tiller: { x: 0.3, dx: 0.2, y: 0.57, z: 0.9 },
  knee: [[0.3, 0.45, 0.82], [0.3, 0.45, 1.04]],
  foot: [[0.12, -0.04, 0.8], [0.12, -0.04, 1.06]],
}, COMMON);
const CREW = Object.assign({
  head: { x: 0.5, dx: 0.38, y: 1.05, dy: -0.17, z: -0.1, dz: 0.03 },
  hip: { x: 0.6, dx: 0.14, y: 0.42, dy: -0.05, z: -0.1 },
  sheet: { x: 0.25, dx: 0.08, y: 0.55, z: -0.45 },
  tiller: { x: 0.45, dx: 0.1, y: 0.48, z: 0.05 },
  knee: [[0.3, 0.45, -0.23], [0.3, 0.45, -0.01]],
  foot: [[0.12, -0.04, -0.25], [0.12, -0.04, 0.01]],
}, COMMON);

const M = {
  id: 'feva', L: 3.64, B: 1.42, row: ROW, body: BODY, crew2: CREW, turtle: true, kiteColor: 0xffd400, hoistZ: 0.8, hoistS: 3.2, numY: 200,
  // plan: a fine bow with a lot of rocker, full amidships, a wide transom for planing
  stations: (L, B) => { const H = B / 2; return [
    { f: 0, half: 0, keel: 0.2, sheer: 0.5 }, { f: 0.05, half: 0.28 * H, keel: 0.13, sheer: 0.46 }, { f: 0.14, half: 0.6 * H, keel: 0.05, sheer: 0.41 },
    { f: 0.3, half: 0.9 * H, keel: -0.04, sheer: 0.36 }, { f: 0.5, half: H, keel: -0.11, sheer: 0.33 }, { f: 0.7, half: 0.99 * H, keel: -0.11, sheer: 0.33 },
    { f: 0.88, half: 0.92 * H, keel: -0.07, sheer: 0.35 }, { f: 1, half: 0.84 * H, keel: -0.03, sheer: 0.37 },
  ]; },
  deck: [{ f0: 0, f1: 0.32, w0: 2, w1: 2 }, { f0: 0.32, f1: 0.88, w0: 0.2, w1: 0.18 }, { f0: 0.88, f1: 1, w0: 2, w1: 2 }],
  soleW: 0.65, soleL: 2.1, soleZ: 0.32, caseZ: -0.2, caseL: 0.5, caseH: 0.4, boardLen: 0.85, tillerLen: 0.9, blockZ: 0.6,
  details({ boat, mats, hull }) {
    const z0 = hull.zAt(0.32);
    const bulk = new THREE.Mesh(new THREE.BoxGeometry(hull.halfAt(0.32) * 1.9, 0.22, 0.04), mats.interior);
    bulk.position.set(0, hull.sheerAt(0.32) - 0.1, z0); boat.add(bulk);
    for (const side of [-1, 1]) {
      const hs = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, 1.6), mats.strap); // hiking straps
      hs.position.set(side * 0.1, -0.02, 0.5); hs.rotation.x = 0.03; boat.add(hs);
    }
    const thwart = new THREE.Mesh(new THREE.BoxGeometry(hull.halfAt(0.62) * 1.8, 0.03, 0.16), mats.wood); // a thwart between helm and crew
    thwart.position.set(0, 0.2, hull.zAt(0.62)); thwart.castShadow = true; boat.add(thwart);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.008, 6, 12), mats.black);
    ring.position.set(0, hull.sheerAt(0) + 0.02, hull.zAt(0) + 0.03); boat.add(ring);
    return null;
  },
};

/** build(THREE, opts) -> BoatView (registry contract). */
export function build(_THREE, opts) { return buildDinghy(opts, M); }
