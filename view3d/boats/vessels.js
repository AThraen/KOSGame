// KØS SEJL 3D - boats/vessels.js: the four non-physics craft of the `vessels` layer (modes spec 6.5): motor (7 m open day-cruiser, cabin forward), fish (5.6 m clinker fishing boat, wheelhouse aft, nets on the foredeck),
// ferry (60 m Øresund-style double-ended passenger/vehicle ferry: white hull, blue funnel band, car deck, a bridge at both ends) and coaster `ship` (70 m: dark hull, white superstructure aft, two cranes).
//   build(THREE, { kind, L, B, color }) -> { root, update(v, dt, ctx), setNight(n), dispose(), info }      (the registry's build contract; `kind` selects the model)
//   update(v, dt, ctx): v = the mode's live element { x, y, heading, speed } (game metres, radians, m/s); ctx = { waves, t, night (0..1, feed.night()), foam (draw the bow wave) }
// Each model is built at its nominal size (NOMINAL) and scaled to the mode's own L and B (rowschool POWER table, nav ferries 110 x 20 m), so the footprint of the model equals the data. A bow wave (a foam V that
// grows with speed) is part of the model; the stern wake is drawn by the layer (effects.createWake with big:true). Running lights (red port, green starboard, white masthead and stern) glow with ctx.night.
// Boat-local frame: origin mid-hull on the waterline, -Z = bow, +X = starboard, +Y = up. Everything procedural; no photograph, imagery or third-party model.
import * as THREE from '../vendor/three.module.min.js';
import { loft, prism, disposeTree } from './kit.js';
import { ride } from '../layers/common.js';
import { createSailor, looksFor, newAnchors, newTargets, newPoseState, outboardSit, lodFor } from '../sailors/index.js';

export const KINDS = ['motor', 'fish', 'ferry', 'ship'];
export const NOMINAL = { motor: { L: 7, B: 2.6 }, fish: { L: 5.6, B: 2.2 }, ferry: { L: 60, B: 13 }, ship: { L: 70, B: 12 } };
export const dims = { length: 7, beam: 2.6 };
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// hull stations per kind: f 0 = bow .. 1 = stern; half = half-width, keel and sheer = heights relative to the waterline (sheer = deck edge)
const STATIONS = {
  motor: H => [{ f: 0, half: 0, keel: -0.05, sheer: 1.0 }, { f: 0.08, half: 0.35 * H, keel: -0.2, sheer: 0.92 }, { f: 0.2, half: 0.7 * H, keel: -0.32, sheer: 0.82 }, { f: 0.4, half: 0.95 * H, keel: -0.4, sheer: 0.74 }, { f: 0.55, half: H, keel: -0.4, sheer: 0.7 }, { f: 0.65, half: H, keel: -0.4, sheer: 0.7 }, { f: 0.85, half: 0.95 * H, keel: -0.35, sheer: 0.7 }, { f: 1, half: 0.88 * H, keel: -0.3, sheer: 0.7 }],
  fish: H => [{ f: 0, half: 0, keel: -0.1, sheer: 1.15 }, { f: 0.1, half: 0.5 * H, keel: -0.3, sheer: 0.98 }, { f: 0.25, half: 0.84 * H, keel: -0.4, sheer: 0.84 }, { f: 0.4, half: 0.96 * H, keel: -0.42, sheer: 0.78 }, { f: 0.5, half: 0.98 * H, keel: -0.42, sheer: 0.74 }, { f: 0.65, half: 0.98 * H, keel: -0.42, sheer: 0.74 }, { f: 0.85, half: 0.92 * H, keel: -0.36, sheer: 0.72 }, { f: 1, half: 0.72 * H, keel: -0.28, sheer: 0.72 }],
  ferry: H => [{ f: 0, half: 0.12 * H, keel: -1.2, sheer: 4.0 }, { f: 0.05, half: 0.62 * H, keel: -2.2, sheer: 3.5 }, { f: 0.14, half: 0.93 * H, keel: -2.6, sheer: 3.2 }, { f: 0.5, half: H, keel: -2.7, sheer: 3.1 }, { f: 0.86, half: 0.93 * H, keel: -2.6, sheer: 3.2 }, { f: 0.95, half: 0.62 * H, keel: -2.2, sheer: 3.5 }, { f: 1, half: 0.12 * H, keel: -1.2, sheer: 4.0 }],
  ship: H => [{ f: 0, half: 0, keel: -1.4, sheer: 5.6 }, { f: 0.06, half: 0.45 * H, keel: -2.8, sheer: 5.0 }, { f: 0.2, half: 0.9 * H, keel: -3.4, sheer: 4.5 }, { f: 0.5, half: H, keel: -3.5, sheer: 4.3 }, { f: 0.85, half: 0.95 * H, keel: -3.4, sheer: 4.3 }, { f: 1, half: 0.8 * H, keel: -3.0, sheer: 4.3 }],
};

/** build(THREE, opts) -> vessel view. opts = { kind, L, B, color, sailor } (L, B default to the nominal size of the kind; color = hull colour, css or number; sailor: true seats a skinned helmsman aft on a motor or fish boat, the optional outboardSit pose of design 8.7, off by default). */
export function build(_THREE, opts) {
  opts = opts || {};
  const kind = KINDS.indexOf(opts.kind) >= 0 ? opts.kind : 'motor', nom = NOMINAL[kind];
  const L = opts.L > 0 ? opts.L : nom.L, B = opts.B > 0 ? opts.B : nom.B;
  const Ln = nom.L, Bn = nom.B, H = Bn / 2;
  const root = new THREE.Group(), body = new THREE.Group();
  root.add(body); root.rotation.order = 'YXZ';
  const sx = B / Bn, sz = L / Ln, sy = Math.sqrt(sx * sz); // one scale per axis; the height follows the geometric mean so a stretched ferry does not become a slab
  body.scale.set(sx, sy, sz);
  const std = (color, rough, extra) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: rough }, extra || {}));
  const hullColor = opts.color != null ? opts.color : { motor: '#f2f2ee', fish: '#2f6f9f', ferry: '#f5f6f7', ship: '#26323d' }[kind];
  const M = {
    hull: std(hullColor, 0.45), white: std(0xf1f2f0, 0.5), deck: std(0xcfd2cf, 0.8, { side: THREE.DoubleSide }), interior: std(0xc2c6c4, 0.8), dark: std(0x2a2e33, 0.7), glass: std(0x1d2a35, 0.2),
    blue: std(0x1f4e9d, 0.5), orange: std(0xff6a1a, 0.6), wood: std(0x9a6d3d, 0.7), steel: std(0xb4b9be, 0.4, { metalness: 0.6 }), green: std(0x3f7d5a, 0.9), red: std(0x8a2a24, 0.6), black: std(0x16181b, 0.6),
  };
  const hull = loft(Ln, STATIONS[kind](H));
  const meshes = [];
  const put = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); body.add(m); meshes.push(m); return m; };
  const box = (mat, w, h, l, x, y, z) => put(new THREE.BoxGeometry(w, h, l), mat, x, y, z);
  const cyl = (mat, r0, r1, h, x, y, z, seg) => put(new THREE.CylinderGeometry(r0, r1, h, seg || 12), mat, x, y, z);
  put(hull.outer(), M.hull, 0, 0, 0);
  const deckY = hull.sheerAt(0.5), zAt = f => hull.zAt(f);
  const closed = kind === 'ferry' || kind === 'ship';
  if (closed) put(hull.deck([{ f0: 0, f1: 1, w0: 99, w1: 99 }], 0.01), M.deck, 0, 0, 0);
  else {
    put(hull.inner(), M.interior, 0, 0, 0);
    put(hull.deck([{ f0: 0, f1: kind === 'motor' ? 0.4 : 0.34, w0: 99, w1: 99 }, { f0: 0.4, f1: 1, w0: kind === 'motor' ? 0.12 : 0.1, w1: kind === 'motor' ? 0.12 : 0.1 }], 0.02), M.deck, 0, 0, 0);
  }
  for (const side of [-1, 1]) { const rl = hull.rail(side, kind === 'ferry' ? 0.14 : kind === 'ship' ? 0.12 : 0.02, kind === 'ferry' ? M.blue : kind === 'ship' ? M.red : kind === 'fish' ? M.wood : M.steel); body.add(rl); meshes.push(rl); }
  let mastTop = [0, 0, 0], mastH = 0;
  if (kind === 'motor') { // open day-cruiser: cabin forward with a windscreen, a cockpit aft with benches and an outboard
    put(prism(1.5, 1.1, 2.0, 1.5, 0.95), M.white, 0, deckY + 0.02, -0.9);
    box(M.glass, 1.0, 0.3, 0.02, 0, deckY + 0.72, -1.85).rotation.x = -0.4;
    for (const s of [-1, 1]) box(M.glass, 0.02, 0.28, 1.1, s * 0.64, deckY + 0.55, -0.9).rotation.z = -s * 0.28;
    box(M.white, 1.1, 0.05, 1.5, 0, deckY + 0.99, -0.9);
    box(M.deck, 1.7, 0.05, 2.0, 0, 0.1, 2.3); // cockpit sole
    for (const s of [-1, 1]) box(M.wood, 0.4, 0.38, 1.3, s * 0.75, 0.3, 1.6);
    box(M.dark, 0.5, 0.55, 0.35, 0, 0.55, 0.45); // helm console
    box(M.dark, 0.3, 0.5, 0.35, 0, 0.5, 3.3); // outboard on the transom
    cyl(M.dark, 0.05, 0.05, 0.5, 0, 0.15, 3.35);
    mastH = 1.4; cyl(M.steel, 0.02, 0.02, mastH, 0, deckY + 0.95 + mastH / 2, -0.7); mastTop = [0, deckY + 0.95 + mastH, -0.7];
  } else if (kind === 'fish') { // clinker fishing boat: wheelhouse aft, mast and boom, nets and crates on the foredeck
    box(M.white, 1.35, 1.3, 1.25, 0, deckY + 0.65, 1.0);
    box(M.glass, 1.37, 0.4, 0.8, 0, deckY + 0.8, 0.85);
    box(M.red, 1.6, 0.07, 1.5, 0, deckY + 1.33, 1.0);
    cyl(M.dark, 0.06, 0.06, 0.7, 0.4, deckY + 1.65, 1.5);
    mastH = 2.8; cyl(M.wood, 0.045, 0.06, mastH, 0, deckY + mastH / 2, -0.55); mastTop = [0, deckY + mastH, -0.55];
    const boom = cyl(M.wood, 0.035, 0.035, 2.2, 0, deckY + 1.0, 0.45, 8); boom.rotation.x = Math.PI / 2 - 0.15;
    const net = put(new THREE.SphereGeometry(0.5, 12, 8), M.green, 0.1, deckY + 0.2, -1.35); net.scale.set(0.95, 0.38, 1.1);
    for (let i = 0; i < 3; i++) box(M.orange, 0.34, 0.2, 0.4, -0.5 + i * 0.07, deckY + 0.1 + i * 0.01, -0.1 + i * 0.28);
    box(M.dark, 0.5, 0.05, 0.5, -0.4, deckY + 0.03, -2.0);
  } else if (kind === 'ferry') { // double-ended ferry: car deck (dark, open at the sides), passenger deck with a window band, a bridge at both ends, two funnels with a blue band
    const cy = deckY + 1.4, py = deckY + 2.8 + 1.4;
    box(M.dark, Bn * 0.88, 2.8, Ln * 0.76, 0, cy, 0);
    for (let i = 0; i < 7; i++) for (const s of [-1, 1]) box(M.white, 0.5, 2.8, 0.5, s * Bn * 0.44, cy, -Ln * 0.38 + i * Ln * 0.127); // pillars along the open car deck
    box(M.white, Bn * 0.9, 2.8, Ln * 0.66, 0, py, 0);
    for (const s of [-1, 1]) box(M.glass, 0.1, 1.0, Ln * 0.62, s * Bn * 0.451, py + 0.2, 0);
    box(M.white, Bn * 0.78, 0.2, Ln * 0.58, 0, py + 1.5, 0); // the upper deck edge
    for (const e of [-1, 1]) { // bridges at both ends
      box(M.white, Bn * 0.62, 2.4, 3.6, 0, py + 1.4 + 1.2, e * Ln * 0.3);
      box(M.glass, Bn * 0.6, 0.9, 0.08, 0, py + 1.4 + 1.4, e * (Ln * 0.3 + 1.8));
      box(M.white, Bn * 0.7, 0.15, 4.0, 0, py + 1.4 + 2.45, e * Ln * 0.3);
    }
    for (const s of [-1, 1]) {
      cyl(M.white, 1.1, 1.05, 3.6, s * Bn * 0.28, py + 1.5 + 1.8, 0, 14);
      cyl(M.blue, 1.13, 1.13, 1.0, s * Bn * 0.28, py + 1.5 + 2.0, 0, 14);
      cyl(M.black, 1.0, 1.0, 0.25, s * Bn * 0.28, py + 1.5 + 3.62, 0, 14);
      for (const z of [-1, 1]) box(M.orange, 1.5, 1.3, 5.5, s * Bn * 0.42, py + 1.6, z * Ln * 0.15); // life-boats at the passenger deck edge
    }
    mastH = 6; cyl(M.steel, 0.15, 0.15, mastH, 0, py + 1.5 + 3.5 + mastH / 2 - 1.5, 0, 8); mastTop = [0, py + 1.5 + 3.5 + mastH - 1.5, 0];
  } else { // coaster: hatch covers forward, white superstructure aft, a funnel, two cranes
    for (let i = 0; i < 3; i++) box(M.dark, Bn * 0.72, 0.8, Ln * 0.14, 0, deckY + 0.4, -Ln * 0.36 + i * Ln * 0.16);
    const zs = Ln * 0.33;
    box(M.white, Bn * 0.82, 6.2, 11, 0, deckY + 3.1, zs);
    box(M.glass, Bn * 0.8, 0.9, 0.06, 0, deckY + 5.0, zs - 5.52);
    box(M.white, Bn * 0.72, 2.6, 5.8, 0, deckY + 7.5, zs + 0.8);
    box(M.glass, Bn * 0.7, 1.0, 0.06, 0, deckY + 7.8, zs - 2.12);
    box(M.dark, Bn * 0.78, 0.15, 6.2, 0, deckY + 8.85, zs + 0.8);
    cyl(M.red, 0.8, 0.9, 4.2, 0, deckY + 6.9, zs + 3.6, 12); cyl(M.black, 0.82, 0.82, 0.4, 0, deckY + 9.1, zs + 3.6, 12);
    for (const z of [-Ln * 0.18, Ln * 0.08]) { // a deck crane: pedestal, slewing house, boom slanting forward
      cyl(M.white, 0.55, 0.65, 6.0, 0, deckY + 3.0, z, 10); box(M.orange, 1.5, 1.5, 1.8, 0, deckY + 6.7, z);
      const bm = box(M.white, 0.45, 0.45, 13, 0, deckY + 10.8, z - 5.5); bm.rotation.x = 0.55;
    }
    mastH = 7; cyl(M.steel, 0.12, 0.15, mastH, 0, deckY + 8.9 + mastH / 2, zs + 1.0, 8); mastTop = [0, deckY + 8.9 + mastH, zs + 1.0];
  }
  // running lights (red port, green starboard, white masthead and stern) and their glow; off by day
  const lr = kind === 'ferry' || kind === 'ship' ? 0.3 : 0.07;
  const LM = { r: new THREE.MeshBasicMaterial({ color: 0xff2a2a }), g: new THREE.MeshBasicMaterial({ color: 0x28ff55 }), w: new THREE.MeshBasicMaterial({ color: 0xfff4d6 }) };
  const GM = { r: new THREE.MeshBasicMaterial({ color: 0xff2a2a, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), g: new THREE.MeshBasicMaterial({ color: 0x28ff55, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }), w: new THREE.MeshBasicMaterial({ color: 0xfff4d6, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }) };
  const lights = new THREE.Group(); body.add(lights);
  const lamp = (c, x, y, z) => { const core = new THREE.Mesh(new THREE.SphereGeometry(lr, 8, 6), LM[c]); core.position.set(x, y, z); const halo = new THREE.Mesh(new THREE.SphereGeometry(lr * 2.5, 8, 6), GM[c]); halo.position.copy(core.position); lights.add(core, halo); return core; };
  const ly = deckY + (kind === 'ferry' ? 9.6 : kind === 'ship' ? 6.2 : kind === 'motor' ? 1.15 : 1.0), lz = kind === 'ship' ? -Ln * 0.38 : kind === 'ferry' ? -Ln * 0.3 : -0.9;
  lamp('r', -H * 0.7, ly - (kind === 'motor' ? 0.1 : 0), lz); lamp('g', H * 0.7, ly - (kind === 'motor' ? 0.1 : 0), lz);
  if (mastH) lamp('w', mastTop[0], mastTop[1] + lr, mastTop[2]);
  lamp('w', 0, deckY + (kind === 'ferry' ? 5.0 : kind === 'ship' ? 5.0 : 0.55), Ln * 0.5 - 0.25);
  lights.visible = false;
  // bow wave: a foam V from the stem, growing with speed (unscaled space: L and B are the real ones)
  const foamGeo = new THREE.BufferGeometry(), fp = [], fc = [];
  for (const s of [-1, 1]) { fp.push(0, 0, 0, s * 0.2, 0, 1, s * 0.5, 0, 1); fc.push(1, 1, 1, 0.8, 1, 1, 1, 0, 1, 1, 1, 0); }
  foamGeo.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
  foamGeo.setAttribute('color', new THREE.Float32BufferAttribute(fc, 4));
  const foam = new THREE.Mesh(foamGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  foam.frustumCulled = false; foam.visible = false; foam.renderOrder = 5; root.add(foam);

  // the optional helmsman (outboardSit): a skinned sailor in the unscaled root, seated aft at the nominal seat scaled with the hull; solved with the figure LOD of the preset
  let crew = null;
  if (opts.sailor && (kind === 'motor' || kind === 'fish')) {
    const seat = kind === 'motor' ? [0, 0.5, 2.55] : [0, 0.5, 2.3], tl = kind === 'motor' ? [0.3, 0.62, 2.3] : [0.3, 0.6, 2.05]; // the tiller end sits beside the helmsman's right hip, 0.25 m ahead of the seat
    const look = looksFor({ cls: 'generic', index: 0, isPlayer: false, sailNo: kind });
    const sailor = createSailor({ look, firstPerson: false }), A = newAnchors(), T = newTargets(), pst = newPoseState();
    A.seat.x = seat[0] * sx; A.seat.y = seat[1] * sy; A.seat.z = seat[2] * sz; A.tillerEnd.x = tl[0] * sx; A.tillerEnd.y = tl[1] * sy; A.tillerEnd.z = tl[2] * sz; A.floorY = 0.1 * sy; A.has.tillerEnd = true;
    if (kind === 'fish') box(M.wood, 1.0, 0.06, 0.35, 0, 0.42, 2.3); // a thwart to sit on
    box(M.dark, 0.04, 0.04, 1.0, 0.3, 0.58, tl[2] + 0.5); // the tiller bar from the aft end to the hand
    root.add(sailor.group); crew = { sailor, A, T, pst };
  }
  const st = { y: 0, pitch: 0, roll: 0 }, cur = { y: 0, pitch: 0, roll: 0 };
  let started = false, nightK = 0;
  const view = {
    root, kind, L, B, pose: null, info: null,
    setNight(n) {
      nightK = clamp(n || 0, 0, 1);
      lights.visible = nightK > 0.02;
      for (const k of ['r', 'g', 'w']) GM[k].opacity = 0.35 * nightK;
    },
    update(v, dt, ctx) {
      ride(st, ctx.waves, v.x, v.y, v.heading || 0, ctx.t, L * 0.45, B * 0.4);
      const k = started ? 1 - Math.exp(-dt / (0.3 + L * 0.03)) : 1; started = true;
      const damp = 1; // the nine-sample plane fit over the real hull (hl = 0.45 L) already averages the short waves out of a long ship
      cur.y += (st.y * (0.5 + 0.5 * damp) - cur.y) * k; cur.pitch += (st.pitch * damp - cur.pitch) * k; cur.roll += (st.roll * damp - cur.roll) * k;
      root.position.set(v.x, cur.y, v.y);
      root.rotation.set(cur.pitch, -(v.heading || 0), cur.roll, 'YXZ');
      view.pose = cur;
      if (crew) { const lv = lodFor(ctx.dist || 0, ctx.quality, false); crew.sailor.setLod(lv); if (lv < 3) { outboardSit(crew.T, crew.A, v, crew.sailor.look, crew.pst, dt); crew.sailor.setPose(crew.T, dt); } }
      view.setNight(ctx.night || 0);
      const sp = Math.abs(v.speed || 0), len = clamp(sp * (0.45 + L * 0.02), 0, 0.5 * L);
      foam.visible = ctx.foam !== false && sp > 0.6;
      if (foam.visible) { foam.position.set(0, 0.06, -L / 2); foam.scale.set(len, 1, len); foam.material.opacity = clamp(sp / 3, 0.2, 1); }
    },
    dispose() { if (crew) crew.sailor.dispose(); disposeTree(root); },
  };
  view.info = { kind, L, B, crew: crew ? crew.sailor : null, nominal: nom, scale: [sx, sy, sz], body, foam, lights, meshes: meshes.length, mastTop };
  return view;
}
