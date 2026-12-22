// KØS SEJL 3D - boats/opti.js: the procedural Optimist (ported from the prototype's boat.js and race/rig.js).
// LOA 2.31 m, beam 1.13 m: pram hull (colour from b.colors.hull), gunwale, buoyancy bags, mast thwart, daggerboard case, rudder + tiller,
// mast, boom, sprit and a cambered, twisting sprit-rig mainsail that luffs and flogs, with telltales and a masthead streamer, the sail number
// drawn to canvas from b.sailNo. Boat-local frame: origin at mid-hull on the waterline, -Z = bow, +X = starboard, +Y = up.
// build(opts) returns a BoatView (spec 9): { root, update(b, dt, ctx), head, tiller, setHull(color), setSailNo(text), setDetail(level), setCrewMood(mood, water), dispose() }.
// setCrewMood('normal' | 'swamped' | 'capsized', water 0..1.2): swamped sinks the hull by 0.18 * water and tints the interior towards blue (the RIB missions' swamping dinghies); capsized hides the
// on-board sailor (he is in the water: the people layer); normal restores everything; 'wet' (0..100) darkens the sailor's clothes (sailor.setWet).
// The helm is a skinned sailor (sailors/, R8c): the player's own body in first person (body on layer 1, a small hands mesh on layer 0), AI boats draw it for everybody (view.full.sailorG is its group, hidden when capsized).
// The hull pose is visual only (waves.height); the sail follows the physics boom / awa / aws (rig.js sailState).
import * as THREE from '../vendor/three.module.min.js';
import { stretch, hullPose, sailState, createCockpitBody, createSailorBody, OPTI_BODY } from '../rig.js';
import { lowModel as kitLow } from './lowmodel.js';
import { clothGrain } from './grain.js';
import { looksFor, helmHike, lodFor, beyondCrew } from '../sailors/index.js';

export const OPTI = {
  L: 2.31, bowZ: -1.155, sternZ: 1.155,
  mastZ: -0.80, mastFoot: -0.02, mastTop: 2.36,
  boomY: 0.62, boomLen: 2.0,
  spritLowY: 1.06,
};

// ---- hull shape (f = 0 at the bow transom, 1 at the stern transom)
function halfBeam(f) { return f < 0.6 ? 0.565 - 0.175 * Math.pow(1 - f / 0.6, 2) : 0.565 - 0.1 * Math.pow((f - 0.6) / 0.4, 2); }
function keelY(f) { return f < 0.55 ? -0.1 + 0.25 * Math.pow((0.55 - f) / 0.55, 2) : -0.1 + 0.06 * Math.pow((f - 0.55) / 0.45, 2); }
function sheerY(f) { return 0.3 + 0.045 * Math.pow(1 - f, 2) + 0.005 * f; }
function chineHalf(f) { return halfBeam(f) * 0.8; }
function chineY(f) { return keelY(f) + 0.025; }
const zAt = f => OPTI.bowZ + f * OPTI.L;

export function hullOutline(n = 24) {
  // sheer outline polygon (for the water mask), counter-clockwise seen from above
  const pts = [];
  for (let i = 0; i <= n; i++) { const f = i / n; pts.push(new THREE.Vector2(halfBeam(f), zAt(f))); }
  for (let i = n; i >= 0; i--) { const f = i / n; pts.push(new THREE.Vector2(-halfBeam(f), zAt(f))); }
  return pts;
}

export function buildHullGeometry(inner) {
  const S = 28;
  const pos = [];
  const tri = (a, b, c) => { if (!inner) pos.push(...a, ...c, ...b); else pos.push(...a, ...b, ...c); };
  const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < S; i++) {
      const f0 = i / S, f1 = (i + 1) / S;
      const s0 = [side * halfBeam(f0), sheerY(f0), zAt(f0)], s1 = [side * halfBeam(f1), sheerY(f1), zAt(f1)];
      const c0 = [side * chineHalf(f0), chineY(f0), zAt(f0)], c1 = [side * chineHalf(f1), chineY(f1), zAt(f1)];
      const k0 = [0, keelY(f0), zAt(f0)], k1 = [0, keelY(f1), zAt(f1)];
      if (side > 0) { quad(s0, c0, c1, s1); quad(c0, k0, k1, c1); }
      else { quad(s0, s1, c1, c0); quad(c0, c1, k1, k0); }
    }
  }
  // transoms
  for (const f of [0, 1]) {
    const z = zAt(f), sgn = f === 0 ? 1 : -1;
    const P = [[-halfBeam(f), sheerY(f), z], [-chineHalf(f), chineY(f), z], [0, keelY(f), z], [chineHalf(f), chineY(f), z], [halfBeam(f), sheerY(f), z]];
    for (let i = 1; i < P.length - 1; i++) { if (sgn > 0) tri(P[0], P[i + 1], P[i]); else tri(P[0], P[i], P[i + 1]); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function railCurve(side) {
  const pts = [];
  for (let i = 0; i <= 20; i++) { const f = i / 20; pts.push(new THREE.Vector3(side * (halfBeam(f) + 0.008), sheerY(f) + 0.008, zAt(f))); }
  return new THREE.CatmullRomCurve3(pts);
}

function sailTexture(sailNo, accent, back) {
  const sm = /^([A-Za-z]{1,3})\s+(\S+)$/.exec(String(sailNo == null ? '' : sailNo).trim()), nat = sm ? sm[1].toUpperCase() : 'DEN', num = sm ? sm[2] : String(sailNo == null ? '' : sailNo).trim();
  const c = document.createElement('canvas');
  c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  g.drawImage(clothGrain('#f7f7f2'), 0, 0);   // cloth weave grain: cached per colour (grain.js)
  // crosscut panel seams (u = chord, v = height; canvas y = 512 - v)
  g.strokeStyle = 'rgba(150,150,140,0.55)'; g.lineWidth = 2.5;
  for (let k = 1; k < 7; k++) { const y = 512 - k * 72; g.beginPath(); g.moveTo(0, y + 18); g.lineTo(512, y - 10); g.stroke(); }
  // luff tape + leech tape
  g.fillStyle = 'rgba(200,200,190,0.9)'; g.fillRect(0, 0, 10, 512);
  // corner patches
  g.fillStyle = 'rgba(225,225,215,1)';
  g.beginPath(); g.moveTo(0, 512); g.lineTo(90, 512); g.lineTo(0, 420); g.fill();
  g.beginPath(); g.moveTo(512, 512); g.lineTo(430, 512); g.lineTo(512, 440); g.fill();
  // club accent band + sail number
  g.fillStyle = accent; g.globalAlpha = 0.85; g.fillRect(150, 70, 150, 20); g.globalAlpha = 1;
  g.fillStyle = '#16233a'; g.font = 'bold 64px Arial, sans-serif'; g.textAlign = 'center';
  // starboard numbers higher, port numbers lower (as on a real sail); the back face is mirrored so it reads right
  if (back) { g.save(); g.translate(512, 0); g.scale(-1, 1); g.fillText(nat, 262, 300); g.fillText(num, 262, 370); g.restore(); }
  else { g.fillText(nat, 250, 220); g.fillText(num, 250, 290); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function telltaleMesh(color) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6 * 2 * 3), 3));
  const idx = [];
  for (let i = 0; i < 5; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
  m.frustumCulled = false;
  return m;
}

export function buildOptimist({ sailNo = 1234, accent = '#1f5fbf', hull = '#ffffff', withSailor = false, bagColor = 0xdfe6ec, low = false } = {}) {
  const root = new THREE.Group();     // positioned/rotated by the sim (yaw, heave, pitch, roll)
  const boat = new THREE.Group();     // hull + rig
  root.add(boat);
  root.rotation.order = 'YXZ';

  const gelcoat = new THREE.MeshStandardMaterial({ color: hull, roughness: 0.35, metalness: 0.0 });
  const interior = new THREE.MeshStandardMaterial({ color: 0xbfc4c2, roughness: 0.8 });
  const grey = new THREE.MeshStandardMaterial({ color: 0x7d8186, roughness: 0.6 });
  const wood = new THREE.MeshStandardMaterial({ color: 0xb07a45, roughness: 0.55 });
  const alu = new THREE.MeshStandardMaterial({ color: 0xc9ccd0, roughness: 0.35, metalness: 0.8 });
  const black = new THREE.MeshStandardMaterial({ color: 0x1d1f22, roughness: 0.6 });
  const strap = new THREE.MeshStandardMaterial({ color: 0x23408a, roughness: 0.8 });
  const rope = new THREE.MeshStandardMaterial({ color: 0xe8e2d0, roughness: 0.9 });

  const hullOut = new THREE.Mesh(buildHullGeometry(false), gelcoat);
  const hullIn = new THREE.Mesh(buildHullGeometry(true), interior);
  hullOut.castShadow = true; hullOut.receiveShadow = true; hullIn.receiveShadow = true;
  boat.add(hullOut, hullIn);
  // boot top / waterline stripe
  for (const side of [-1, 1]) {
    const rail = new THREE.Mesh(new THREE.TubeGeometry(railCurve(side), 40, 0.02, 6, false), grey);
    rail.castShadow = true; boat.add(rail);
  }
  for (const f of [0, 1]) { // transom cappings
    const w = halfBeam(f) * 2 + 0.04;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(w, 0.035, 0.04), grey);
    cap.position.set(0, sheerY(f) + 0.005, zAt(f)); boat.add(cap);
  }
  // floor: a flat light sole with a non-slip tint
  const sole = new THREE.Mesh(new THREE.PlaneGeometry(0.75, 1.5), new THREE.MeshStandardMaterial({ color: 0xc8ccc6, roughness: 0.95 }));
  sole.rotation.x = -Math.PI / 2; sole.position.set(0, -0.065, 0.15); sole.receiveShadow = true; boat.add(sole);

  // buoyancy bags: two along the sides, one in the bow
  const bagMat = new THREE.MeshStandardMaterial({ color: bagColor, roughness: 0.55 });
  for (const side of [-1, 1]) {
    const bag = new THREE.Mesh(new THREE.CapsuleGeometry(0.1, 0.75, 6, 12), bagMat);
    bag.rotation.x = Math.PI / 2; bag.scale.set(0.85, 1, 1.25);
    bag.position.set(side * 0.37, 0.12, -0.15); bag.castShadow = true; bag.receiveShadow = true; boat.add(bag);
    const st = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.26, 0.03), strap);
    st.position.set(side * 0.37, 0.13, -0.15); boat.add(st);
  }
  const bowBag = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.3, 6, 12), bagMat);
  bowBag.rotation.z = Math.PI / 2; bowBag.position.set(0, 0.17, -0.93); bowBag.scale.set(1, 1, 0.9); bowBag.castShadow = true; boat.add(bowBag);

  // mast thwart (wooden), daggerboard case + thwart, daggerboard, hiking straps
  const thwart = new THREE.Mesh(new THREE.BoxGeometry(halfBeam(0.16) * 1.86, 0.03, 0.13), wood);
  thwart.position.set(0, sheerY(0.16) - 0.03, OPTI.mastZ); thwart.castShadow = true; thwart.receiveShadow = true; boat.add(thwart);
  const caseM = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.34, 0.42), interior);
  caseM.position.set(0, 0.08, -0.12); caseM.castShadow = true; caseM.receiveShadow = true; boat.add(caseM);
  const midThwart = new THREE.Mesh(new THREE.BoxGeometry(halfBeam(0.5) * 1.88, 0.03, 0.12), wood);
  midThwart.position.set(0, 0.255, -0.12); midThwart.receiveShadow = true; midThwart.castShadow = true; boat.add(midThwart);
  const board = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.14, 0.28), new THREE.MeshStandardMaterial({ color: 0x2e5f9e, roughness: 0.5 }));
  board.position.set(0, 0.32, -0.12); boat.add(board);
  const boardUnder = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.7, 0.3), board.material);
  boardUnder.position.set(0, -0.45, -0.12); boat.add(boardUnder);
  for (const side of [-1, 1]) {
    const hs = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.012, 0.95), strap);
    hs.position.set(side * 0.09, -0.02, 0.52); hs.rotation.x = 0.05; boat.add(hs);
  }
  // bailer (a cut-off bottle, of course) tied to the case
  const bailer = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.14, 10, 1, true), new THREE.MeshStandardMaterial({ color: 0x3b9be0, roughness: 0.4, side: THREE.DoubleSide }));
  bailer.rotation.z = 1.2; bailer.position.set(0.16, -0.03, 0.2); boat.add(bailer);

  // rudder + tiller (pivot on the stern transom)
  const rudderPivot = new THREE.Group();
  rudderPivot.position.set(0, 0, OPTI.sternZ + 0.04);
  boat.add(rudderPivot);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.85, 0.2), new THREE.MeshStandardMaterial({ color: 0x2e5f9e, roughness: 0.5 }));
  blade.position.set(0, -0.15, 0.06); rudderPivot.add(blade);
  const tiller = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.03, 0.72), wood);
  tiller.position.set(0, 0.36, -0.3); tiller.rotation.x = -0.05; tiller.castShadow = true; rudderPivot.add(tiller);
  const tillerEnd = new THREE.Object3D(); tillerEnd.position.set(0, 0.38, -0.65); rudderPivot.add(tillerEnd);
  const ext = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 1, 8), black);
  ext.castShadow = true; boat.add(ext);
  const extGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1, 8), new THREE.MeshStandardMaterial({ color: 0x222, roughness: 0.9 }));
  boat.add(extGrip);

  // mast, boom, sprit
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.024, OPTI.mastTop - OPTI.mastFoot, 12), alu);
  mast.position.set(0, (OPTI.mastTop + OPTI.mastFoot) / 2, OPTI.mastZ); mast.castShadow = true; boat.add(mast);
  const boomPivot = new THREE.Group(); boomPivot.position.set(0, OPTI.boomY, OPTI.mastZ); boat.add(boomPivot);
  const boomM = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, OPTI.boomLen, 10), alu);
  boomM.rotation.x = Math.PI / 2; boomM.position.set(0, 0, OPTI.boomLen / 2); boomM.castShadow = true; boomPivot.add(boomM);
  const sprit = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.013, 1, 8), alu);
  sprit.castShadow = true; boat.add(sprit);
  const sheetParts = [];
  for (let i = 0; i < 3; i++) { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 1, 5), rope); boat.add(s); sheetParts.push(s); }
  const block = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), black); block.position.set(0, -0.03, 0.35); boat.add(block);

  // sail
  const NU = low ? 12 : 18, NV = low ? 10 : 16;
  const sailGeo = new THREE.PlaneGeometry(1, 1, NU, NV);
  const sailMat = new THREE.MeshStandardMaterial({ map: sailTexture(sailNo, accent, false), side: THREE.FrontSide, color: 0xd2d1ca, roughness: 0.9, emissive: 0xfff6e0, emissiveIntensity: 0.02 });
  const sailMatB = sailMat.clone(); sailMatB.map = sailTexture(sailNo, accent, true); sailMatB.side = THREE.BackSide;
  const sail = new THREE.Mesh(sailGeo, sailMat);
  const sailB = new THREE.Mesh(sailGeo, sailMatB);
  sail.castShadow = true; sail.receiveShadow = true; sail.frustumCulled = false; sailB.receiveShadow = true; sailB.frustumCulled = false;
  boat.add(sail, sailB);
  // sail corners in (chord, height above boom)
  const C = { tack: [0.02, 0.0], clew: [OPTI.boomLen - 0.03, 0.02], peak: [1.3, 2.18], throat: [0.02, OPTI.mastTop - OPTI.boomY - 0.04] };

  // telltales: red on the starboard face, green on port, three heights near the luff, one on the leech
  const tells = [];
  for (const [s, t] of [[0.22, 0.3], [0.22, 0.55], [0.2, 0.78], [0.97, 0.5]]) {
    for (const face of [1, -1]) { const m = telltaleMesh(face > 0 ? 0xd62828 : 0x1f9d3a); boat.add(m); tells.push({ s, t, face, m, ph: Math.random() * 10 }); }
  }
  const streamer = telltaleMesh(0xff4b2b); boat.add(streamer);

  // the helm is a skinned sailor built by build() below (sailorG is set there for the AI boats: the group the capsized mood hides)
  const sailorG = null;

  const pos = sailGeo.attributes.position;
  const v3 = new THREE.Vector3(), handA = new THREE.Vector3(), handB = new THREE.Vector3(), p1 = new THREE.Vector3(), p2 = new THREE.Vector3();
  const tBase = new THREE.Vector3(), tAhead = new THREE.Vector3(), tN = new THREE.Vector3(); // the telltales' scratch vectors (no allocation in the frame)
  // the sail corners as scalars: sailPoint runs per vertex, per boat, per frame, and the old lerp2 made three arrays each time (perf review 2026-12-22)
  const TK0 = C.tack[0], TK1 = C.tack[1], CL0 = C.clew[0], CL1 = C.clew[1], TH0 = C.throat[0], TH1 = C.throat[1], PK0 = C.peak[0], PK1 = C.peak[1];
  const CHORD_B = TK0 + (CL0 - TK0) * 1; // the foot's chord: the same sum the old lerp2(tack, clew, 1)[0] made

  // returns the boat-local point on the sail surface at (s chordwise 0..1, t heightwise 0..1)
  let state = { boom: 0, luff: 0, flog: 0, depth: 0.1, side: 1, t: 0, awaLocal: 0, aws: 0, stall: 0 };
  function sailPoint(s, t, out) {
    const bot0 = TK0 + (CL0 - TK0) * s, bot1 = TK1 + (CL1 - TK1) * s, top0 = TH0 + (PK0 - TH0) * s, top1 = TH1 + (PK1 - TH1) * s;
    const chord = bot0 + (top0 - bot0) * t, h = bot1 + (top1 - bot1) * t;
    const H = PK1;
    const ht = h / H;
    const { boom, luff, flog, side, t: time } = state;
    // twist: the head falls off to leeward more than the boom
    const twist = side * (0.06 + 0.12 * (1 - Math.min(1, Math.abs(boom) / 1.2))) * ht * ht;
    let th = boom + twist;
    // depth profile: max ~40% aft, deeper in the middle of the sail; flattened (and inverted) by luffing
    const frac = s;
    const prof = 4 * frac * (1 - frac) * (1 - 0.25 * frac);
    const vprof = 0.75 + 0.5 * Math.sin(Math.PI * Math.min(1, t * 1.1));
    let off = side * state.depth * prof * vprof * chordLen(t);
    // luffing: a bubble that travels aft from the luff and lifts the front of the sail
    const lw = Math.exp(-frac * 5) * luff;
    off -= side * lw * 0.09 * (0.6 + 0.4 * Math.sin(time * 18 - frac * 14 + t * 6));
    // flogging (head to wind / sheet way out): the whole cloth shakes
    if (flog > 0) off += flog * 0.12 * Math.sin(time * 13 - frac * 9 + t * 4) * Math.sin(Math.PI * frac) * (0.4 + 0.6 * ht);
    const cs = Math.cos(th), sn = Math.sin(th);
    // chord direction (aft rotated by th) and its perpendicular
    out.set(chord * sn + off * cs, OPTI.boomY + h, OPTI.mastZ + chord * cs - off * sn);
    return out;
  }
  function chordLen(t) { return CHORD_B + (PK0 - CHORD_B) * t; }
  // the grid's own terms of sailPoint (they hang on s or t only), made once: the frame's loop is left with the sines and cosines that move (perf review 2026-12-22)
  const G = (() => {
    const n = (NU + 1) * (NV + 1), col = () => new Float64Array(NU + 1), row = () => new Float64Array(NV + 1);
    const g = { chord: new Float64Array(n), h: new Float64Array(n), ht: new Float64Array(n), prof: col(), ex: col(), f14: col(), f9: col(), spf: col(), vprof: row(), cl: row(), t6: row(), t4: row() };
    for (let ix = 0; ix <= NU; ix++) {
      const frac = ix / NU;
      g.prof[ix] = 4 * frac * (1 - frac) * (1 - 0.25 * frac); g.ex[ix] = Math.exp(-frac * 5); g.f14[ix] = frac * 14; g.f9[ix] = frac * 9; g.spf[ix] = Math.sin(Math.PI * frac);
    }
    for (let iy = 0, i = 0; iy <= NV; iy++) {
      const t = 1 - iy / NV;
      g.vprof[iy] = 0.75 + 0.5 * Math.sin(Math.PI * Math.min(1, t * 1.1)); g.cl[iy] = chordLen(t); g.t6[iy] = t * 6; g.t4[iy] = t * 4;
      for (let ix = 0; ix <= NU; ix++, i++) {
        const s = ix / NU, bot0 = TK0 + (CL0 - TK0) * s, bot1 = TK1 + (CL1 - TK1) * s, top0 = TH0 + (PK0 - TH0) * s, top1 = TH1 + (PK1 - TH1) * s;
        g.chord[i] = bot0 + (top0 - bot0) * t; g.h[i] = bot1 + (top1 - bot1) * t; g.ht[i] = g.h[i] / PK1;
      }
    }
    return g;
  })();

  function updateSail(st, t, hand) {
    state = st; state.t = t;
    // boom
    boomPivot.rotation.y = st.boom;
    // sail vertices (PlaneGeometry grid: ix 0..NU, iy 0..NV, iy=0 at top)
    // sailPoint's own sums, with the terms that hang on the grid alone taken from G and those that hang on the frame alone made once: the same numbers, bit for bit
    const { boom, luff, flog, side, t: time } = state;
    const sideA = side * (0.06 + 0.12 * (1 - Math.min(1, Math.abs(boom) / 1.2))), sd = side * state.depth, a18 = time * 18, a13 = time * 13, fl = flog * 0.12;
    const arr = pos.array;
    for (let iy = 0, i = 0; iy <= NV; iy++) {
      const vp = G.vprof[iy], cl = G.cl[iy], t6 = G.t6[iy], t4 = G.t4[iy];
      for (let ix = 0; ix <= NU; ix++, i++) {
        const chord = G.chord[i], h = G.h[i], ht = G.ht[i];
        const th = boom + sideA * ht * ht;
        let off = sd * G.prof[ix] * vp * cl;
        off -= side * (G.ex[ix] * luff) * 0.09 * (0.6 + 0.4 * Math.sin(a18 - G.f14[ix] + t6));
        if (flog > 0) off += fl * Math.sin(a13 - G.f9[ix] + t4) * G.spf[ix] * (0.4 + 0.6 * ht);
        const cs = Math.cos(th), sn = Math.sin(th);
        arr[i * 3] = chord * sn + off * cs; arr[i * 3 + 1] = OPTI.boomY + h; arr[i * 3 + 2] = OPTI.mastZ + chord * cs - off * sn;
      }
    }
    pos.needsUpdate = true;
    sailGeo.computeVertexNormals();
    sailGeo.computeBoundingSphere();
    // sprit: from the snotter low on the mast to the peak
    sailPoint(1, 1, p2);
    p1.set(0, OPTI.spritLowY, OPTI.mastZ);
    stretch(sprit, p1, p2);
    // telltales
    const flowAft = 1 - st.luff;
    for (const tt of tells) {
      const base = tBase.copy(sailPoint(tt.s, tt.t, v3));
      const ahead = tAhead.copy(sailPoint(Math.min(1, tt.s + 0.05), tt.t, p1)).sub(base).normalize();
      base.add(tN.set(Math.cos(st.boom), 0, -Math.sin(st.boom)).multiplyScalar(tt.face * 0.012));
      const windward = tt.face === st.side ? false : true; // camber offset is toward `side` (leeward)
      let lift = 0;
      if (tt.s < 0.5) {
        if (windward) lift = st.luff; else lift = st.stall;
      } else lift = st.stall * 0.7;
      lift = Math.min(1, lift + st.flog * 0.8 + (st.aws < 1.5 ? 0.8 : 0));
      const arr = tt.m.geometry.attributes.position;
      let px = base.x, py = base.y, pz = base.z;
      const seg = 0.035;
      for (let k = 0; k <= 5; k++) {
        const wob = Math.sin(t * (9 + lift * 12) + tt.ph + k * 1.3) * (0.15 + lift * 1.6) * (k / 5);
        const dirx = ahead.x * (1 - lift * 0.6), dirz = ahead.z * (1 - lift * 0.6);
        const curl = lift * Math.sin(t * 5 + tt.ph + k) * 0.9;
        const dx = dirx * Math.cos(wob) - dirz * Math.sin(wob), dz = dirx * Math.sin(wob) + dirz * Math.cos(wob);
        if (k > 0) { px += dx * seg * flowAft + dx * seg * (1 - flowAft); py += (-0.15 + curl) * seg; pz += dz * seg; }
        arr.setXYZ(k * 2, px, py + 0.006, pz);
        arr.setXYZ(k * 2 + 1, px, py - 0.006, pz);
      }
      arr.needsUpdate = true;
    }
    // masthead streamer points down the apparent wind
    {
      const arr = streamer.geometry.attributes.position;
      const a = st.awaLocal; // apparent wind FROM angle relative to bow (+ = from starboard)
      // flows towards the opposite direction: boat-local vector of air movement
      const fx = -Math.sin(a), fz = Math.cos(a);
      let px = 0, py = OPTI.mastTop + 0.02, pz = OPTI.mastZ;
      for (let k = 0; k <= 5; k++) {
        const w = Math.sin(t * 11 + k * 1.1) * 0.25 * (k / 5);
        if (k > 0) { px += (fx * Math.cos(w) - fz * Math.sin(w)) * 0.06; pz += (fx * Math.sin(w) + fz * Math.cos(w)) * 0.06; py -= 0.004 * (st.aws < 2 ? 4 : 1); }
        arr.setXYZ(k * 2, px, py + 0.012, pz); arr.setXYZ(k * 2 + 1, px, py - 0.012, pz);
      }
      arr.needsUpdate = true;
    }
    // mainsheet: boom (60% aft) -> floor block -> hand (or the transom bridle for the others)
    const bf = 1.45;
    p1.set(Math.sin(st.boom) * bf, OPTI.boomY - 0.02, OPTI.mastZ + Math.cos(st.boom) * bf);
    p2.set(0, -0.03, 0.35);
    stretch(sheetParts[0], p1, p2);
    if (hand) { stretch(sheetParts[1], p2, hand.sheet); sheetParts[1].visible = true; } else sheetParts[1].visible = false;
    sheetParts[2].visible = false;
  }

  function updateHelm(rudder, hand) {
    rudderPivot.rotation.y = rudder * 0.55; // + rudder (turn to starboard) = tiller to port
    tillerEnd.getWorldPosition(handA); boat.worldToLocal(handA);
    if (hand) handB.copy(hand.tiller);
    else handB.set(handA.x + 0.35 * (state.side > 0 ? -1 : 1), handA.y + 0.25, handA.z - 0.4);
    stretch(ext, handA, handB);
    p1.copy(handA).lerp(handB, 0.82);
    stretch(extGrip, p1, handB);
  }

  function setSailorSide() { /* the skinned sailor follows the tack through the poser and the IK (build().update): nothing to place here any more */ }

  return { root, boat, updateSail, updateHelm, setSailorSide, rudderPivot, tillerEnd, sail, sailorG, gelcoat, interior, sailMat, sailMatB, boomPivot };
}

// ---------------------------------------------------------------- BoatView (spec 9)
export const dims = { length: 2.31, beam: 1.13 };
const SWAMP_TINT = new THREE.Color(0x2f8fd0), layB = {};

/** The low model for AI boats far away (and for every AI boat at the 'low' preset): the shared kit low model (pointed bow, mast, one sail). */
function lowModel(color) { return kitLow({ L: 2.31, B: 1.13, color, sailH: 2.3, sailLen: 1.9, mastZ: -0.8, hullH: 0.3, sprit: true }); }

/** build(THREE, opts) -> BoatView. opts: { boat: the physics boat (colors.hull, sailNo), isPlayer, detail: 'full'|'low' }. */
export function build(_THREE, opts) {
  opts = opts || {};
  const b0 = opts.boat || {}, isPlayer = !!opts.isPlayer;
  const hullColor = (b0.colors && b0.colors.hull) || '#ffffff';
  const trim = (b0.colors && b0.colors.trim) || '#1f5fbf';
  const BAGS = [0xe9c94a, 0xd9e3ea, 0xe98a4a, 0x9fd36b, 0xe9a0c8, 0xa7d3e9];
  const full = buildOptimist({ sailNo: b0.sailNo || '', accent: trim, hull: hullColor, withSailor: !isPlayer, bagColor: BAGS[(opts.index || 0) % BAGS.length], low: !isPlayer });
  const mask = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(hullOutline().map(p => new THREE.Vector2(p.x, -p.y)))).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ colorWrite: false })); // keeps the water out of the hull
  mask.position.y = 0.29; mask.renderOrder = 1;
  full.boat.add(mask);
  const lod = lowModel(hullColor);
  lod.visible = false;
  full.root.add(lod);
  // the helm: a skinned sailor (R8c). The anchor source of the poses: the tiller (the rudder post at the stern, the extension 0.65 m forward of it) and the row for the boom hand when crossing.
  const R = { boom: OPTI.boomLen, boomY: OPTI.boomY, mastZ: OPTI.mastZ, jib: null };
  const aview = { poser: null, tiller: { y: 0.38, z: full.rudderPivot.position.z, len: 0.75 }, jibSt: null, hoist: 0, floatW: 0 };
  const look = looksFor({ cls: 'opti', index: 0, isPlayer, profile: isPlayer && opts.sailor ? opts.sailor.profile : null, sailNo: b0.sailNo, trim });
  const body = createSailorBody(full.boat, OPTI_BODY, { look, firstPerson: isPlayer, aview, R, role: 'helm', solve: helmHike });
  const cockpit = isPlayer ? body : null, ai = isPlayer ? null : body;
  if (ai) full.sailorG = ai.body;
  const sailor = body.sailor, sailors = isPlayer ? [] : [sailor];
  const head = new THREE.Vector3(0, 0.95, 0.42);
  const view = {
    root: full.root, pose: null, head, tiller: full.tillerEnd, isPlayer, lod: false, ghost: false, full, slam: 0,
    setHull(color) { full.gelcoat.color.set(color); lod.children[0].material.color.set(color); },
    setSailNo(text) {
      for (const [m, back] of [[full.sailMat, false], [full.sailMatB, true]]) { if (m.map) m.map.dispose(); m.map = sailTexture(text, trim, back); m.needsUpdate = true; }
    },
    mood: 'normal', moodWater: 0, lay: 0, info: { helm: body, cockpitBody: cockpit ? cockpit.body : null, sailors, playerLook: isPlayer ? look : null, sailor, look, figures: 1, crew: 1 },
    setCrewMood(mood, water) {
      sailor.setWet(mood === 'wet' ? Math.max(0, Math.min(1, (water || 0) / 100)) : 0);
      const w = mood === 'swamped' ? Math.max(0, Math.min(1.2, water == null ? 1 : water)) : 0, m = mood === 'swamped' || mood === 'capsized' ? mood : 'normal';
      if (m === view.mood && w === view.moodWater) return;
      view.mood = m; view.moodWater = w;
      full.boat.position.y = -0.18 * w;
      full.interior.color.setHex(0xbfc4c2).lerp(SWAMP_TINT, Math.min(1, w));
      if (full.sailorG) full.sailorG.visible = m !== 'capsized';
    },
    setGhost(on) {
      if (on === view.ghost) return;
      view.ghost = on;
      sailors.forEach(sl => sl.setGhost(on));
      full.root.traverse(o => { if (o.userData && o.userData.sailor) return; if (o.isMesh && o.material && o.material.colorWrite !== false) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.transparent = on || m.userData.wasTransparent === true; m.opacity = on ? 0.5 : 1; m.depthWrite = !on; m.needsUpdate = true; }); });
    },
    /** b: physics boat; ctx: { waves, t, isPlayer, quality, dist (m from the camera) } */
    update(b, dt, ctx) {
      if (b.water != null) { // a boat of the RIB missions: its capsize is a flag, never stepped by the physics (heel stays 0): the hull lies down on its capsize side over about a second
        view.lay += ((b.capsized ? 1 : 0) - view.lay) * (1 - Math.exp(-dt / 0.35));
        if (view.lay > 0.01 && Math.abs(b.heel || 0) < 1.2) { Object.assign(layB, b); layB.heel = (b.capsizeSide || 1) * 1.45 * view.lay; b = layB; }
      }
      const st = hullPose(ctx.waves, b, view, dt, ctx.t);
      view.slam = st.slam;
      const low = !isPlayer && (ctx.quality.aiDetail === 'low' || (ctx.quality.aiDetail === 'lod120' && ctx.dist > 120) || beyondCrew(ctx.dist, ctx.quality, view.lod));
      if (low !== view.lod) { view.lod = low; lod.visible = low; full.boat.visible = !low; }
      if (low) { lod.userData.setBoom(b.boom || 0); if (!isPlayer) sailor.setLod(3); return; } // 12 triangles: the boom angle is all it shows
      const t = ctx.t;
      if (!isPlayer) { const lv = ctx.quality && ctx.quality.crew === false ? 3 : lodFor(ctx.dist || 0, ctx.quality, false); sailor.setLod(lv); sailor.mesh.castShadow = !!(ctx.quality && ctx.quality.shadows); }
      const sp = body.pose(b, dt, st);
      if (cockpit) head.copy(sp.head);
      full.updateSail(sailState(b), t, { sheet: sp.sheetHand });
      full.updateHelm(b.rudder || 0, { tiller: sp.tillerHand });
    },
    dispose() {
      body.dispose();
      full.root.traverse(o => {
        if (o.userData && o.userData.sailor) return;
        if (o.geometry) o.geometry.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
      });
      if (full.root.parent) full.root.parent.remove(full.root);
    },
  };
  return view;
}
