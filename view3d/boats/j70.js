// KØS SEJL 3D - boats/j70.js: the J/70 (modes spec 6.3): a sporty one-design keelboat: masthead sloop with a tall mast and a big-roach (square-top) main with a red head panel and white X, a jib, a retractable
// bowsprit for a large asymmetric gennaker (1.7 x sailArea, a roached cloth), a fin keel with a bulb and a spade rudder below the waterline, a low coachroof and a cockpit with coamings and a tiller.
// Four crew: the helm on the windward rail aft, the main trimmer and the jib trimmer along the windward side deck, and the bow person, who goes forward to the bow to work the kite while b.spinnaker.
// It never capsizes (canCapsize false): the hull heel is clamped to the class maxHeel and the sails flog at the limit. L 6.93 x B 2.25 come from KOS.Boats. The mast (9.4 m) and boom (3.4 m) are the
// builder's own rounded values (view3d/CREDITS.md); the sail outlines are fitted so the main and the jib cloth equal cls.sailArea x (1 - jibShare) and x jibShare. Dims and rig row are mirrored in classes.json.
import * as THREE from '../vendor/three.module.min.js';
import { buildDinghy, railSitBody } from './kit.js';

export const dims = { length: 6.93, beam: 2.25 };

/** The row of classes.json for this class (the data the tests read). */
export const ROW = {
  mast: 9.4, boom: 3.4, boomY: 1.15, mastZ: -0.95,
  sail: { foot: 3.4, luff: 8.0, headX: 2.3, headH: 8.05 },
  jib: { foot: 2.6, luff: 7.6, headX: 0.04, headH: 7.6, tackY: 0.8, stayZ: -3.0, rake: 0.2628 },
  kite: { kind: 'asym', area: 56.1, sprit: 1.4 },
  crew: [{ role: 'helm', seat: 'windward rail, aft', hike: 'rail' }, { role: 'main trimmer', seat: 'windward side deck' }, { role: 'jib trimmer', seat: 'windward side deck' }, { role: 'bow person', seat: 'windward side deck, forward (to the bow for the kite)' }],
  eye: { h0: [1.01, 1.34, 1.62], h1: [1.33863, 1.258063, 1.67] },
};

// S1: the crew sit on the windward rail (half beam about 1.12, sheer 0.55), the helm aft with the tiller, the jib trimmer and the main trimmer forward of him, the bow person at the foredeck (kneels at the mast to hoist)
const BODY = railSitBody({
  hb: 1.13, sy: 0.54, z: 1.62, D: 0.7, l1: 28, sole: 0.2,
});
const JIBMAN = railSitBody({ hb: 1.11, sy: 0.55, z: 0.55, D: 0.7, l1: 30, sole: 0.2 });
const MAINMAN = railSitBody({ hb: 1.12, sy: 0.55, z: 1.05, D: 0.7, l1: 30, sole: 0.2 });
const BOW = railSitBody({ hb: 0.9, sy: 0.56, z: -1.75, D: 0.7, l1: 24, sole: 0.45, kind: 'hoist', hoistZ: -0.55 });

const M = {
  id: 'j70', rail: { x: 1.02, y: 0.8, z0: 0.0, z1: 1.6 }, L: 6.93, B: 2.25, row: ROW, body: BODY, crews: [JIBMAN, MAINMAN, BOW], keelboat: true, kiteColor: 0xe3262e, kiteE1: [4.2, 0.4, 2.0], kiteRoach: { leech: 0.22, foot: 0.15 },
  battens: 4, headPanel: true, lowH: 0.75, numY: 210, shrTop: 0.95, backstay: true, hoistS: 3.2,
  // plan: a sharp bow, flat deck, the beam carried aft to a wide transom
  stations: (L, B) => { const H = B / 2; return [
    { f: 0, half: 0, keel: 0.15, sheer: 0.78 }, { f: 0.06, half: 0.25 * H, keel: -0.05, sheer: 0.72 }, { f: 0.15, half: 0.52 * H, keel: -0.2, sheer: 0.66 },
    { f: 0.3, half: 0.8 * H, keel: -0.3, sheer: 0.6 }, { f: 0.5, half: 0.95 * H, keel: -0.33, sheer: 0.56 }, { f: 0.7, half: H, keel: -0.33, sheer: 0.54 },
    { f: 0.88, half: 0.97 * H, keel: -0.28, sheer: 0.53 }, { f: 1, half: 0.9 * H, keel: -0.2, sheer: 0.53 },
  ]; },
  deck: [{ f0: 0, f1: 0.55, w0: 2, w1: 2 }, { f0: 0.55, f1: 0.95, w0: 0.45, w1: 0.4 }, { f0: 0.95, f1: 1, w0: 2, w1: 2 }],
  coachroof: { z: -0.3, w0: 1.0, w1: 0.7, l0: 1.1, l1: 0.8, h: 0.18 },
  coamings: { f0: 0.55, f1: 0.95, w0: 0.45, w1: 0.4, h: 0.13 },
  keel: { z0: -0.6, c0: 1.2, c1: 0.5, sweep: 0.35, thick: 0.06, bulb: { r: 0.14, len: 0.7 } },
  soleW: 1.1, soleL: 2.6, soleZ: 1.75, soleY: 0.15, rudderH: 1.0, rudderChord: 0.3, bladeY: -0.55, tillerLen: 1.5, tillerY: 0.8, blockZ: 2.2, blockY: 0.6,
  details({ boat, mats, hull }) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.01, 6, 12), mats.black); // bow fairlead for the sprit
    ring.position.set(0, hull.sheerAt(0) + 0.02, hull.zAt(0) + 0.05); boat.add(ring);
    return null;
  },
};

/** build(THREE, opts) -> BoatView (registry contract). */
export function build(_THREE, opts) { return buildDinghy(opts, M); }
