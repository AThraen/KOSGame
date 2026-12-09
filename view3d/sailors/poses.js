// KØS SEJL 3D - sailors/poses.js: the pose library data structure (design spec 8.7), the anchor contract and the finished poses (helmHike, railSit, crewSide, crossing, trapeze, bowHoist, floating).
//
// ANCHOR CONTRACT (R7 delivers it, R8 consumes it). poseAnchors(b, view, R, out) fills `out` (newAnchors(), allocation-free per call) with every target a pose may ask for, all boat-local metres:
//   tillerEnd   end of the tiller from the rudder angle b.rudder (rudder turns 0.55 x b.rudder about the rudder post, as boats/kit.js does) and the class tiller length
//   sheetHand   the poser's mainsheet hand (the sheet block)            tillerHand  the poser's tiller-extension hand (the grip point: lerp(tillerEnd, tillerHand, 0.82))
//   jibClew     the jib's clew from the jib sheet angle (view.jibSt.boom, which is b.jibAng or the backed angle) and the jib row R.jib; jibClew2 a hand's breadth along the sheet
//   jibHand / jibHand2   where the hands hold the sheet: 0.2 / 0.45 m from the crew's own sheet point (poser.sheetHand) towards the clew (a sitting sailor cannot reach the clew itself)
//   boomHand    0.45 along the boom from b.boom and R.boomY (the rig constants are R.boomY / R.boom / R.mastZ of the class row)
//   trapGrip / trapHook   the wire's harness hook (view.trap.hook) and the wire grip above it along the wire to the hounds (view.trap.hounds)
//   lifeline    the lifeline's rail line (view.rail = { x, y }, x is multiplied by the side) at the sailor's hip z
//   wheelL / wheelR / throttle   the RIB console (view.rib.wheel / lever positions of boats/rib.js, wheel turned by b.rudder, lever by b.throttle)
//   halyard     the mast foot (view.mastFoot) at hand height, raised by the hoist travel view.hoist (0..1, st.fwd of boats/kit.js)
//   foot[2], knee[2], hipA[2], hip, head, shF, shA   the poser points, copied unchanged
// `view` is the anchor source the boat model fills in R8: { poser (rig.createBodyPoser points), tiller: { y, z, len }, jibSt, trap: { hook, hounds }, rail: { x, y }, rib: { wheel: [x, y, z], lever: [x, y, z] },
// mastFoot: [x, y, z], hoist, wave: { heaveAcc, slam } }; rib may also carry seat: [x, y, z] (the bolster seat top), floorY and standZ. Every part is optional: a pose only reads what it lists in POSES[name].targets. R is the class row (R.boomY, R.boom, R.mastZ, R.jib).
// Each pose fills the IK targets (newTargets): the hand and foot targets are the anchors; the tests assert that they are finite and reached within 4 cm.

import { BUILDS } from './skeleton.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const V = () => ({ x: 0, y: 0, z: 0 });
const set = (v, x, y, z) => { v.x = x; v.y = y; v.z = z; return v; };
const PUMP = V(), SH2 = V();
const cp = (d, s) => { d.x = s.x; d.y = s.y; d.z = s.z; return d; };

export function newAnchors() {
  return {
    tillerEnd: V(), tillerGrip: V(), sheetHand: V(), tillerHand: V(), jibClew: V(), jibClew2: V(), jibHand: V(), jibHand2: V(), boomHand: V(), trapGrip: V(), trapHook: V(), trapDir: V(), lifeline: V(), mastFoot: V(), wheelL: V(), wheelR: V(), gripL: V(), gripR: V(), throttle: V(), halyard: V(), seat: V(),
    foot: [V(), V()], knee: [V(), V()], hipA: [V(), V()], hip: V(), head: V(), shF: V(), shA: V(), side: 1, sg: 1, hike: 0, trapW: 0, floatW: 0, hoist: 0, heaveAcc: 0, slam: 0, pitch: 0, roll: 0, waveG: 0, floorY: 0.2, standZ: 0.6, has: {},
  };
}

/** The targets of the IK (sailors/ik.js solveFigure): positions in boat-local metres. hand[i] / foot[i] / knee[i]: i = 0 the figure's left, 1 its right. */
export function newTargets() {
  return {
    yaw: 0, hip: V(), head: V(), arch: 0.3, lookYaw: 0, lookPitch: 0, chestRoll: 0, headRoll: 0, headPitch: 0, headUp: 0.35, ponyDrive: 0, elbowOut: 0.6, poleK: 0, footYaw: 0,
    hand: [V(), V()], handOn: [false, false], foot: [V(), V()], knee: [V(), V()], kneeOn: [false, false],
  };
}

/** A fresh per-figure pose state (a clock, the role). */
export function newPoseState() { return { t: 0, role: null, cw: 0 }; }

/** Fill `out` (newAnchors()) from the physics boat b, the anchor source `view` and the class row R. Allocation-free. */
export function poseAnchors(b, view, R, out) {
  const p = view.poser, has = out.has;
  out.side = p ? p.side : 1; out.sg = p ? p.sg : 1; out.hike = p ? p.hike : (b.hike || 0);
  if (p) {
    cp(out.hip, p.hip); cp(out.head, p.head); cp(out.shF, p.shF); cp(out.shA, p.shA); cp(out.sheetHand, p.sheetHand); cp(out.tillerHand, p.tillerHand);
    for (let i = 0; i < 2; i++) { cp(out.foot[i], p.foot[i]); cp(out.knee[i], p.knee[i]); cp(out.hipA[i], p.hipA[i]); }
  }
  const T = view.tiller;
  has.tillerEnd = !!T;
  if (T) { // rudder post at (0, 0, T.z), the tiller runs forward to z = -len + 0.1 and swings with the rudder
    const th = (b.rudder || 0) * 0.55, zl = -T.len + 0.1;
    set(out.tillerEnd, zl * Math.sin(th), T.y, T.z + zl * Math.cos(th));
    if (p) { out.tillerGrip.x = out.tillerEnd.x + (p.tillerHand.x - out.tillerEnd.x) * 0.82; out.tillerGrip.y = out.tillerEnd.y + (p.tillerHand.y - out.tillerEnd.y) * 0.82; out.tillerGrip.z = out.tillerEnd.z + (p.tillerHand.z - out.tillerEnd.z) * 0.82; }
  }
  const J = R && R.jib, js = view.jibSt;
  has.jibClew = !!(J && js);
  if (J && js) {
    const a = js.boom != null ? js.boom : (b.jibAng || 0), sa = Math.sin(a), ca = Math.cos(a), cy = J.tackY + (J.clewH == null ? 0.02 : J.clewH);
    set(out.jibClew, sa * J.foot, cy, J.stayZ + ca * J.foot);
    set(out.jibClew2, sa * (J.foot - 0.12), cy - 0.02, J.stayZ + ca * (J.foot - 0.12));
    // the sheet runs from the clew to the crew: the hands hold it 0.2 and 0.45 m from the crew's own sheet point towards the clew (the clew itself is out of any sitting sailor's reach)
    if (p) { const dx = out.jibClew.x - p.sheetHand.x, dy = out.jibClew.y - p.sheetHand.y, dz = out.jibClew.z - p.sheetHand.z, l = Math.hypot(dx, dy, dz) || 1, k1 = Math.min(l, 0.05) / l, k2 = Math.min(l, 0.16) / l; set(out.jibHand, p.sheetHand.x + dx * k1, p.sheetHand.y + dy * k1 - 0.14, p.sheetHand.z + dz * k1); set(out.jibHand2, p.sheetHand.x + dx * k2, p.sheetHand.y + dy * k2 - 0.22, p.sheetHand.z + dz * k2); } else { cp(out.jibHand, out.jibClew); cp(out.jibHand2, out.jibClew2); }
  }
  has.boomHand = !!(R && R.boom);
  if (R && R.boom) { const a = b.boom || 0, d = 0.45 * R.boom; set(out.boomHand, Math.sin(a) * d, R.boomY - 0.02, R.mastZ + Math.cos(a) * d); }
  const TR = view.trap;
  has.trap = !!TR;
  if (TR) { // the grip sits 0.5 m along the wire from the hook towards the hounds
    const dx = TR.hounds.x - TR.hook.x, dy = TR.hounds.y - TR.hook.y, dz = TR.hounds.z - TR.hook.z, l = Math.hypot(dx, dy, dz) || 1;
    cp(out.trapHook, TR.hook); set(out.trapDir, dx / l, dy / l, dz / l); set(out.trapGrip, TR.hook.x + dx / l * 0.5, TR.hook.y + dy / l * 0.5, TR.hook.z + dz / l * 0.5);
  }
  out.trapW = TR && TR.w ? TR.w : 0; out.floatW = view.floatW || 0; out.hoist = view.hoist || 0; // the weights: trapeze (0 = clipped off, in the boat), floating layer, hoist travel
  const RL = view.rail;
  has.lifeline = !!RL;
  if (RL) set(out.lifeline, RL.x * out.sg, RL.y, out.hip.z);
  const RB = view.rib;
  has.rib = !!RB;
  if (RB) {
    const w = -(b.rudder || 0) * 2.4, cw = Math.cos(w), sw = Math.sin(w), ct = Math.cos(-0.6), st = Math.sin(-0.6), W = RB.wheel;
    const rim = (px, py, o) => { const x = px * cw - py * sw, y = px * sw + py * cw; set(o, W[0] + x, W[1] + y * ct, W[2] + y * st); };
    rim(-0.14, 0.05, out.wheelL); rim(0.14, 0.05, out.wheelR);
    // the hands hold the rim and let it slide through: they follow the wheel up to 30 degrees either way, then regrip (the wheel has three spokes: a 60 degree period)
    const wg = w - Math.round(w / (Math.PI / 3)) * (Math.PI / 3), cg = Math.cos(wg), sgn = Math.sin(wg);
    const rim2 = (px, py, o) => { const x = px * cg - py * sgn, y = px * sgn + py * cg; set(o, W[0] + x, W[1] + y * ct, W[2] + y * st); };
    rim2(-0.14, 0.05, out.gripL); rim2(0.14, 0.05, out.gripR);
    const a = -(b.throttle || 0) * 0.7, L = RB.lever; set(out.throttle, L[0], L[1] + 0.2 * Math.cos(a), L[2] + 0.2 * Math.sin(a));
    if (RB.seat) set(out.seat, RB.seat[0], RB.seat[1], RB.seat[2]); // the top of the bolster seat
    out.floorY = RB.floorY == null ? 0.2 : RB.floorY; out.standZ = RB.standZ == null ? 0.6 : RB.standZ;
  }
  const WV = view.wave; // the hull motion (rig.hullPose view.pose): heave acceleration and slam, for the RIB driver's knees and hips
  out.heaveAcc = WV ? WV.heaveAcc || 0 : 0; out.slam = WV ? WV.slam || 0 : 0;
  out.pitch = WV ? WV.pitch || 0 : 0; out.roll = WV ? WV.roll || 0 : 0; out.waveG = WV && WV.g > 0 ? WV.g : 0; // waveCouple reads these (g = the mass gain of hullPose, halved under reduced motion)
  const MF = view.mastFoot;
  has.halyard = !!MF;
  if (MF) { set(out.halyard, MF[0], MF[1] + 1.1 + 0.35 * (view.hoist || 0), MF[2]); set(out.mastFoot, MF[0], MF[1], MF[2]); }
  return out;
}

// ------------------------------------------------------------------ helpers shared by the poses
/** Put the two anchors on the figure's hands by which side of the body they lie on: the one with the smaller component along the figure's right is the left hand. */
function twoHands(T, a, b) {
  const rx = Math.cos(T.yaw), rz = Math.sin(T.yaw), hx = T.hip.x, hz = T.hip.z;
  const da = (a.x - hx) * rx + (a.z - hz) * rz, db = (b.x - hx) * rx + (b.z - hz) * rz;
  if (da <= db) { cp(T.hand[0], a); cp(T.hand[1], b); } else { cp(T.hand[0], b); cp(T.hand[1], a); }
  T.handOn[0] = T.handOn[1] = true;
}
function oneHand(T, a, right) { cp(T.hand[right ? 1 : 0], a); T.handOn[right ? 1 : 0] = true; T.handOn[right ? 0 : 1] = false; }
function legs(T, A) {
  const rx = Math.cos(T.yaw), rz = Math.sin(T.yaw), hx = T.hip.x, hz = T.hip.z;
  const d0 = (A.foot[0].x - hx) * rx + (A.foot[0].z - hz) * rz, d1 = (A.foot[1].x - hx) * rx + (A.foot[1].z - hz) * rz, a = d0 <= d1 ? 0 : 1; // a = the left leg
  cp(T.foot[0], A.foot[a]); cp(T.foot[1], A.foot[1 - a]); cp(T.knee[0], A.knee[a]); cp(T.knee[1], A.knee[1 - a]); T.kneeOn[0] = T.kneeOn[1] = true;
}
/** A slow glance cycle: 0 = ahead, 1 = at the sail, 2 = aside. Writes the look relative to the facing. */
function glance(T, st, ahead, sail, period) {
  const k = sstep(0.62, 0.92, 0.5 + 0.5 * Math.sin(2 * Math.PI * st.t / period));
  T.lookYaw = ahead + (sail - ahead) * k; T.lookPitch = 0.06 + 0.3 * k;
}

// ------------------------------------------------------------------ the poses
/** helmHike: opti, tera, zest, feva, ilca helm. Hip out over the gunwale, back arched with the hike, feet under the strap, back hand on the tiller extension, front hand on the mainsheet, pumping when luffing. */
export function helmHike(T, A, b, look, st, dt) {
  const s = A.sg, hike = clamp(A.hike || 0, 0, 1);
  st.t += dt;
  T.yaw = -s * (0.5 + 1.05 * hike); // the seat faces forward and a little inboard; hiking, the body turns inboard so the lean is a lean BACK (level shoulders), the head turns forward
  cp(T.hip, A.hip); cp(T.head, A.head);
  T.arch = 0.3 + 0.5 * hike;
  const pump = clamp(1 - (b.trim == null ? 1 : b.trim), 0, 1), ph = st.t * 9;
  // the sheet hand pumps with the sail luffing
  set(PUMP, A.sheetHand.x, A.sheetHand.y + pump * 0.04 * Math.sin(ph), A.sheetHand.z + pump * 0.05 * Math.sin(ph + 1));
  twoHands(T, A.tillerGrip, PUMP);
  legs(T, A);
  glance(T, st, s * 0.35, -s * 0.3, 9);
  T.ponyDrive = clamp((b.heel || 0) * 2 + (b.rudder || 0) * 0.5, -1, 1);
  T.elbowOut = 0.04; T.poleK = 1; T.footYaw = 0; T.headUp = 0.35 - 0.35 * hike; // S1: the head stays upright whatever the lean: the face looks level at the luff and the waves, not at the sky
  return T;
}

/**
 * Pull every hand target that lies beyond the arm's reach back to `REACH_K` of the reach from the (estimated) shoulder, along the line to the shoulder: the hand then holds the sheet or the boom as near as the
 * arm allows and the IK reaches the target exactly (a hiking crew at full hike sits further from the sheet block than a real arm is long; the old cylinders just stretched). The shoulder is the neck base
 * (the head anchor less the neck and half a head) one shoulder half-width to the side.
 */
export const REACH_K = 0.9;
const SHO = V();
export function limitReach(T, look, kReach) {
  const bd = (look && BUILDS[look.build]) || BUILDS.youth, sc = look && look.H ? look.H / bd.Hreal : 1, rx = Math.cos(T.yaw), rz = Math.sin(T.yaw);
  const R = (bd.upper + bd.fore + bd.hand * 0.5) * sc * 1.06 * (kReach || REACH_K), ny = T.head.y - (bd.neck + bd.head * 0.5) * sc - 0.03 * sc;
  for (let i = 0; i < 2; i++) {
    if (!T.handOn[i]) continue;
    const sg = i ? 1 : -1, h = T.hand[i];
    set(SHO, T.head.x + rx * sg * bd.sw * sc, ny, T.head.z + rz * sg * bd.sw * sc);
    const dx = h.x - SHO.x, dy = h.y - SHO.y, dz = h.z - SHO.z, d = Math.hypot(dx, dy, dz);
    if (d > R) { const k = R / d; h.x = SHO.x + dx * k; h.y = SHO.y + dy * k; h.z = SHO.z + dz * k; }
  }
}

/** crewSide: feva / zest crew (29er crew in the boat, R8b). Seated on the side deck and leaning out with the hike, both hands on the jib sheet (held a hand's breadth apart, 0.2 and 0.45 m
 *  from the crew's own sheet point towards the clew, which follows b.jibAng), legs inside with the feet on the sole; the head looks at the jib, then ahead. */
export function crewSide(T, A, b, look, st, dt) {
  const s = A.sg, hike = clamp(A.hike || 0, 0, 1);
  st.t += dt;
  T.yaw = -s * (0.4 + 1.15 * sstep(0, 0.7, hike)); // S1 (review 2): like the helm, the crew turns inboard with the hike so the lean is a lean BACK with level shoulders
  cp(T.hip, A.hip); cp(T.head, A.head);
  T.arch = 0.35 + 0.45 * hike;
  if (A.has.jibClew) twoHands(T, A.jibHand, A.jibHand2); else twoHands(T, A.sheetHand, A.tillerHand);
  legs(T, A);
  limitReach(T, look);
  glance(T, st, s * 0.15, -s * 0.5, 6);
  T.ponyDrive = clamp((b.heel || 0) * 2, -1, 1);
  T.elbowOut = 0.04; T.poleK = 1; T.footYaw = 0; T.headUp = 0.35 - 0.3 * hike;
  return T;
}

// ------------------------------------------------------------------ crossing (a layer over any pose)
export const CROSS_BEND = 35 * Math.PI / 180, CROSS_KNEE = 40 * Math.PI / 180, CROSS_IN = 0.2, CROSS_OUT = 0.3, CROSS_SIDE = 0.9;
const TC = newTargets();
/**
 * crossing: a layer applied AFTER the base pose of every class. While the poser's |side| < 0.9 (mid tack or gybe; A.side is its sideF) the weight st.cw rises in 0.2 s and falls in 0.3 s
 * (smoothstepped). At full weight: the torso is bent forward 35 degrees about the hip (the head anchor goes to a point 35 degrees forward of the vertical at the figure's own hip-to-eye length, so the head ducks under the boom), the knees are
 * flexed 40 degrees (the hip sinks towards the feet by the chord 1 - cos(20 deg) of the leg, the knees go forward), the hand on the boom side holds the boom (boomHand: 0.45 along the boom at R.boomY)
 * and the other hand is on the gunwale. Returns the weight.
 */
export function crossing(T, A, b, look, st, dt) {
  const act = !b.capsized && A.has.boomHand && Math.abs(A.side) < CROSS_SIDE ? 1 : 0;
  st.cw = clamp(st.cw + clamp(act - st.cw, -dt / CROSS_OUT, dt / CROSS_IN), 0, 1);
  if (Math.abs(act - st.cw) < 1e-9) st.cw = act;
  const w = st.cw;
  if (w <= 1e-4) return 0;
  const e = sstep(0, 1, w), bd = (look && BUILDS[look.build]) || BUILDS.youth, sc = look && look.H ? look.H / bd.Hreal : 1;
  const fx = Math.sin(T.yaw), fz = -Math.cos(T.yaw);
  const D = (bd.torso + bd.neck + bd.head * 0.5) * sc * 0.97; // the real hip-to-eye length of the figure (the poser's own duck already shortened the anchor distance: the bend replaces it)
  const sn = Math.sin(CROSS_BEND), cs = Math.cos(CROSS_BEND);
  T.head.x += (T.hip.x + fx * sn * D - T.head.x) * e; T.head.y += (T.hip.y + cs * D - T.head.y) * e; T.head.z += (T.hip.z + fz * sn * D - T.head.z) * e;
  const leg = (bd.thigh + bd.shin) * sc, drop = leg * (1 - Math.cos(CROSS_KNEE / 2)) * e;
  T.hip.y -= drop; T.head.y -= drop;
  for (let i = 0; i < 2; i++) if (T.kneeOn[i]) { T.knee[i].x += fx * 0.1 * e; T.knee[i].z += fz * 0.1 * e; T.knee[i].y -= drop * 0.5; }
  set(PUMP, A.hip.x + A.sg * 0.25, A.hip.y + 0.05, A.hip.z - 0.2); // the gunwale
  const rx = Math.cos(T.yaw), rz = Math.sin(T.yaw);
  const dB = (A.boomHand.x - T.hip.x) * rx + (A.boomHand.z - T.hip.z) * rz, dG = (PUMP.x - T.hip.x) * rx + (PUMP.z - T.hip.z) * rz;
  const bi = dB <= dG ? 0 : 1; // the boom hand is the left one when the boom lies left of the gunwale
  cp(TC.hand[bi], A.boomHand); cp(TC.hand[1 - bi], PUMP);
  for (let i = 0; i < 2; i++) {
    const h = T.hand[i], t = TC.hand[i];
    if (!T.handOn[i]) { cp(h, t); T.handOn[i] = true; continue; }
    h.x += (t.x - h.x) * e; h.y += (t.y - h.y) * e; h.z += (t.z - h.z) * e;
  }
  limitReach(T, look);
  return w;
}

/** railSit: hboat helm / jibman / third and j70 crew. Seated on the windward side deck, torso upright and leaning out with the hike, legs inside with the feet on the sole, hands on the tiller extension and
 *  sheet (the helm), the jib sheet (the jibman) or the lifeline (the third). st.role = 'helm' | 'jib' | 'third' (default from look.index). */
export function railSit(T, A, b, look, st, dt) {
  const s = A.sg, hike = clamp(A.hike || 0, 0, 1), role = st.role || (look && look.index === 0 ? 'helm' : look && look.index === 1 ? 'jib' : 'third');
  st.t += dt;
  T.yaw = -s * (0.05 + 0.25 * hike); // S1 (review 2): facing forward and only a little inboard (15 degrees at full hike): the torso leans straight out against the lifeline, it never turns aft-diagonal into the next sailor's space
  cp(T.hip, A.hip); cp(T.head, A.head);
  T.arch = 0.5 + 0.3 * hike;
  if (role === 'helm' && A.has.tillerEnd) twoHands(T, A.tillerGrip, A.sheetHand);
  else if (role === 'jib' && A.has.jibClew) twoHands(T, A.jibHand, A.jibHand2);
  else if (A.has.lifeline) { const ly = Math.min(A.lifeline.y, A.hip.y + 0.14); set(SH2, A.lifeline.x, ly, A.lifeline.z); set(PUMP, A.lifeline.x, ly, A.lifeline.z + 0.18); twoHands(T, SH2, PUMP); } // S1: both hands on the lifeline or deck edge beside the hips, never up at the face
  else twoHands(T, A.sheetHand, A.tillerHand);
  legs(T, A);
  if (role !== 'helm') limitReach(T, look, role === 'jib' ? 0.78 : REACH_K); // the jib sheet a hiking trimmer holds can lie further than an arm (the hand then holds it as near as the arm allows); the helm's tiller and sheet are within the IK's reach
  glance(T, st, s * 0.12, role === 'jib' ? -s * 0.5 : -s * 0.3, role === 'jib' ? 5 : 9);
  T.ponyDrive = clamp((b.heel || 0) * 1.5, -1, 1);
  T.elbowOut = 0.06; T.poleK = 1; T.footYaw = 0; T.headUp = 0.35 - 0.2 * hike;
  return T;
}

// ------------------------------------------------------------------ trapeze, bowHoist, floating (R8b)
const TB = newTargets();
const mix = (a, c, w) => { a.x += (c.x - a.x) * w; a.y += (c.y - a.y) * w; a.z += (c.z - a.z) * w; };
const BO = { bd: BUILDS.youth, sc: 1 };
const bodyOf = look => { BO.bd = (look && BUILDS[look.build]) || BUILDS.youth; BO.sc = look && look.H ? look.H / BO.bd.Hreal : 1; return BO; }; // a shared record: allocation-free
/**
 * trapeze: 29er crew. A.trapW (0 .. 1, from the kit's trapezePose weight) blends from crewSide (clipped off, in the boat) to the figure standing on the rail and hanging from the wire: the poser has already put the
 * hip, head, knees and feet (feet on the gunwale, the body out 1.3 m x hike, counter-leaned against the hull's roll by the kit). Both hands are on the wire: the upper (inboard) hand at the grip (the point of the wire above the hook at 0.8 of the arm's reach from the neck),
 * the lower hand just above the harness hook (the lower shoulder cannot reach higher); the chest faces forward and a little inboard, the head looks ahead.
 */
export function trapeze(T, A, b, look, st, dt) {
  crewSide(T, A, b, look, st, dt);
  const w = A.has.trap ? clamp(A.trapW, 0, 1) : 0;
  if (w <= 1e-4) return T;
  const s = A.sg, hk = A.trapHook, dr = A.trapDir;
  const inb = s > 0 ? 0 : 1; // the figure's left hand is the inboard one on a starboard crew (the body hangs out to +x)
  // S1: neither hand is up at the face. The inboard (upper) hand holds the trapeze handle on the wire just above the harness hook (0.15 m up the wire); the outboard (lower) hand holds the jib sheet low, at the hip,
  // pulled towards the jib clew / the hull: a straight arm towards the boat (0.3 m from the hook along the line to the sheet point, one hand's breadth lower than the hook).
  set(SH2, hk.x + dr.x * 0.15, hk.y + dr.y * 0.15, hk.z + dr.z * 0.15);
  const jx = A.has.jibClew ? A.jibHand.x - hk.x : -s, jz = A.has.jibClew ? A.jibHand.z - hk.z : -0.3, jl = Math.hypot(jx, jz) || 1;
  set(PUMP, hk.x + jx / jl * 0.3, hk.y - 0.08, hk.z + jz / jl * 0.12);
  T.yaw += (-s * 0.55 - T.yaw) * w; T.arch += (0.45 - T.arch) * w; T.elbowOut += (0.45 - T.elbowOut) * w; T.poleK += (0.7 - T.poleK) * w;
  T.lookYaw += (0 - T.lookYaw) * w; T.lookPitch += (0.1 - T.lookPitch) * w; T.ponyDrive += (0 - T.ponyDrive) * w;
  for (let i = 0; i < 2; i++) {
    const t = i === inb ? SH2 : PUMP, h = T.hand[i];
    if (!T.handOn[i]) { cp(h, t); T.handOn[i] = true; continue; }
    h.x += (t.x - h.x) * w; h.y += (t.y - h.y) * w; h.z += (t.z - h.z) * w;
  }
  // no limitReach here: it assumes an upright chest (shoulders side by side), the body on the wire is nearly horizontal with the shoulders one above the other; the IK reaches the wire itself
  return T;
}

/**
 * bowHoist: j70 bow person and feva crew while the kite goes up (A.hoist = the kit's forward travel st.fwd, 0 .. 1; the poser has already moved the hip and head forward to the mast). Blends from the class's own pose
 * (st.base 'crewSide' for the dinghy crew, else railSit) to kneeling on the foredeck just forward of the mast, turned to it: both knees on the deck, shins aft, the torso upright, both hands up at the halyard (A.halyard, raised by the hoist
 * travel), pulling hand over hand while the hoist runs. st.base is set by the boat.
 */
export function bowHoist(T, A, b, look, st, dt) {
  (st.base === 'crewSide' ? crewSide : railSit)(T, A, b, look, st, dt);
  const w = A.has.halyard ? sstep(0.04, 0.75, A.hoist) : 0;
  if (w <= 1e-4) return T;
  const { bd, sc } = bodyOf(look), s = A.sg, deck = A.mastFoot.y, hx = A.hip.x, hz = A.hip.z;
  const kneeY = deck + 0.035, hipY = kneeY + bd.thigh * sc * 0.93, headY = hipY + (bd.torso + bd.neck + bd.head * 0.5) * sc * 0.97;
  const T2 = TB;
  // faces aft: the crew kneel forward of the mast and turn to it (the figure's left is then +x)
  T2.yaw = Math.PI; T2.arch = 0.35; T2.elbowOut = 0.7; T2.lookYaw = 0; T2.lookPitch = 0.55; T2.ponyDrive = 0;
  set(T2.hip, hx, hipY, hz); set(T2.head, hx, headY, hz + 0.05);
  const gap = 0.11 * sc;
  for (let i = 0; i < 2; i++) {
    const sg = i ? -1 : 1; // facing aft: the right hand / knee is at -x
    set(T2.knee[i], hx + sg * gap, kneeY + 0.02, hz + 0.02);
    set(T2.foot[i], hx + sg * gap, deck + 0.05 * sc, hz - (bd.shin + bd.ankle) * sc * 0.92);
    const pull = 0.09 * Math.sin(st.t * 6 + i * Math.PI);
    set(T2.hand[i], A.halyard.x + sg * 0.05, deck + (0.6 + 0.08 * A.hoist) * sc + pull * Math.min(1, A.hoist * 2), A.halyard.z + 0.04); // S1: hand over hand on the halyard at chest height (below the shoulder, well clear of the face)
  }
  st.t += dt;
  T.yaw += (T2.yaw - T.yaw) * w; T.arch += (T2.arch - T.arch) * w; T.elbowOut += (T2.elbowOut - T.elbowOut) * w;
  T.lookYaw += (T2.lookYaw - T.lookYaw) * w; T.lookPitch += (T2.lookPitch - T.lookPitch) * w; T.ponyDrive += (0 - T.ponyDrive) * w;
  mix(T.hip, T2.hip, w); mix(T.head, T2.head, w);
  for (let i = 0; i < 2; i++) {
    mix(T.foot[i], T2.foot[i], w); mix(T.knee[i], T2.knee[i], w);
    if (!T.handOn[i]) { cp(T.hand[i], T2.hand[i]); T.handOn[i] = true; } else mix(T.hand[i], T2.hand[i], w);
  }
  limitReach(T, look);
  return T;
}

/**
 * floating: a layer over any pose for a crew in the water beside a turtled hull (weight A.floatW, 0 .. 1). The kit has already moved the poser points (head, hip, knees, feet, the two hands) to the floating pose
 * (upright in a lifejacket, the head above the surface, the legs hanging down); the layer takes the hands from those points (the arms out on the surface, a slow bob) and straightens the chest.
 */
export function floating(T, A, b, look, st, dt) {
  const w = clamp(A.floatW, 0, 1);
  if (w <= 1e-4) return 0;
  st.t += dt;
  const bob = 0.02 * Math.sin(st.t * 1.7 + (look && look.index ? look.index : 0));
  T.yaw += (0 - T.yaw) * w; T.arch += (0.2 - T.arch) * w; T.elbowOut += (0.8 - T.elbowOut) * w;
  T.lookYaw += (0 - T.lookYaw) * w; T.lookPitch += (0.1 - T.lookPitch) * w; T.ponyDrive += (0 - T.ponyDrive) * w;
  const hs = [A.sheetHand, A.tillerHand], rx = Math.cos(T.yaw), rz = Math.sin(T.yaw);
  const d0 = (hs[0].x - T.hip.x) * rx + (hs[0].z - T.hip.z) * rz, d1 = (hs[1].x - T.hip.x) * rx + (hs[1].z - T.hip.z) * rz, a = d0 <= d1 ? 0 : 1; // a = the left hand
  for (let i = 0; i < 2; i++) {
    const t = hs[i ? 1 - a : a], h = T.hand[i];
    set(PUMP, t.x, t.y + bob * (i ? 1 : -1), t.z);
    if (!T.handOn[i]) { cp(h, PUMP); T.handOn[i] = true; continue; }
    h.x += (PUMP.x - h.x) * w; h.y += (PUMP.y - h.y) * w; h.z += (PUMP.z - h.z) * w;
  }
  limitReach(T, look);
  return w;
}

// ------------------------------------------------------------------ the RIB driver (R8c): ribStand, ribSit and the blend between them
/**
 * ribStand: planing or faster than 6 kn. Feet apart (x +-0.18) on the floor behind the console, knees flexed 8 degrees plus 0.8 * heaveAcc / g radians (at most 25 degrees; only an upward acceleration adds), the hips drop 7 cm on a
 * full slam, the torso leans forward 17 degrees and into the corner by the yaw rate (the head up to 16 cm to the side), the left hand on the wheel rim (wheelL, which follows b.rudder), the right hand on the throttle lever (b.throttle).
 * In reverse (b.throttle < -0.05) the chest turns 80 degrees to port and the head 70 more: 150 degrees back at the wake (blended in 0.3 s). The figure's own eye is where a standing adult's is (about 1.8 m above the sole); the camera's
 * view.head is the boat table's and is not moved by the pose. ribSit: |speed| < 1.5 m/s and |throttle| < 0.15. On the bolster seat behind the console (A.seat is its top), knees apart, both hands on the wheel, relaxed.
 * ribDrive blends the two in 0.8 s by the rule (hysteresis: between the two conditions the last one holds) and is what the boat model calls; the reverse turn applies to both.
 */
export const RIB_STAND_MS = 6 / 1.943844, RIB_SIT_SPEED = 1.5, RIB_SIT_THR = 0.15, RIB_REV_THR = -0.05, RIB_BLEND = 0.8;
export const RIB_FLEX0 = 8 * Math.PI / 180, RIB_FLEX_MAX = 25 * Math.PI / 180, RIB_LEAN = 17 * Math.PI / 180, RIB_TURN = 80 * Math.PI / 180, RIB_LOOK = 70 * Math.PI / 180;
const SEAT_DEF = [0, 0.7, 0.78], TS = newTargets(), KP = V();
function ribLegs(T, bd, sc, hip, footX, footZ, floor) {
  const leg = (bd.thigh + bd.shin) * sc;
  for (let i = 0; i < 2; i++) {
    const sg = i ? 1 : -1, ax = sg * footX, ay = floor + bd.ankle * sc, hx = hip.x + sg * bd.sw * sc * 0.45;
    set(T.foot[i], ax, floor, footZ);
    const mx = (hx + ax) / 2, my = (hip.y + ay) / 2, mz = (hip.z + footZ) / 2, D = Math.hypot(hx - ax, hip.y - ay, hip.z - footZ), h = Math.sqrt(Math.max(0, (leg * leg - D * D) / 4)); // the knee bulges forward by the chord's sagitta
    set(T.knee[i], mx + sg * 0.1, my + 0.03, mz - Math.max(h, 0.05));
    T.kneeOn[i] = true;
  }
}
function ribHands(T, A, right) { cp(T.hand[0], A.gripL); cp(T.hand[1], right); T.handOn[0] = T.handOn[1] = true; }
function standPose(T, A, b, look, st) {
  const { bd, sc } = bodyOf(look), leg = (bd.thigh + bd.shin) * sc, D = (bd.torso + bd.neck + bd.head * 0.5) * sc * 0.97;
  const flex = clamp(RIB_FLEX0 + 0.8 * Math.max(0, A.heaveAcc) / 9.81, 0, RIB_FLEX_MAX), lat = clamp(0.22 * (b.yawRate || 0), -0.16, 0.16);
  const hipY = A.floorY + bd.ankle * sc + leg * Math.cos(flex / 2) - 0.07 * clamp(A.slam, 0, 1);
  set(T.hip, lat * 0.3, hipY, A.standZ);
  set(T.head, lat, hipY + D * Math.cos(RIB_LEAN), A.standZ - D * Math.sin(RIB_LEAN));
  ribLegs(T, bd, sc, T.hip, 0.18, A.standZ + 0.02, A.floorY);
  ribHands(T, A, A.throttle);
  T.yaw = -st.rv * RIB_TURN; T.lookYaw = -st.rv * RIB_LOOK; T.lookPitch = 0.05 + 0.12 * st.rv; T.footYaw = -T.yaw; T.arch = 0.22; T.elbowOut = 0.4; T.ponyDrive = clamp(-lat * 4, -1, 1);
  limitReach(T, look);
}
function sitPose(T, A, b, look, st) {
  const { bd, sc } = bodyOf(look), D = (bd.torso + bd.neck + bd.head * 0.5) * sc * 0.97, sx = A.seat.y > 0 ? A.seat : { x: SEAT_DEF[0], y: SEAT_DEF[1], z: SEAT_DEF[2] };
  const hy = sx.y + 0.09 * sc, lean = 0.08;
  set(T.hip, sx.x, hy, sx.z);
  set(T.head, sx.x, hy + D * Math.cos(lean), sx.z - D * Math.sin(lean));
  ribLegs(T, bd, sc, T.hip, 0.2, sx.z - 0.33, A.floorY);
  ribHands(T, A, A.gripR);
  T.yaw = -st.rv * RIB_TURN; T.lookYaw = -st.rv * RIB_LOOK; T.lookPitch = 0.08 + 0.1 * st.rv; T.footYaw = -T.yaw; T.arch = 0.25; T.elbowOut = 0.7; T.ponyDrive = 0;
  limitReach(T, look);
}
/**
 * outboardSit (optional, vessels motor / fish): seated aft on the thwart (A.seat is its top), knees apart, feet on the sole (A.floorY), the right hand on the outboard's tiller (A.tillerEnd), the left resting on the thigh,
 * head forward with a slow look to the side. The anchors come from the vessel (boats/vessels.js opts.sailor).
 */
export function outboardSit(T, A, b, look, st, dt) {
  st.t += dt;
  const { bd, sc } = bodyOf(look), D = (bd.torso + bd.neck + bd.head * 0.5) * sc * 0.97, sx = A.seat, hy = sx.y + 0.09 * sc, lean = 0.1;
  set(T.hip, sx.x, hy, sx.z);
  set(T.head, sx.x, hy + D * Math.cos(lean), sx.z - D * Math.sin(lean));
  ribLegs(T, bd, sc, T.hip, 0.2, sx.z - 0.33, A.floorY);
  T.handOn[0] = false; cp(T.hand[1], A.tillerEnd); T.handOn[1] = true;
  T.yaw = 0; T.lookYaw = 0.35 * Math.sin(st.t * 0.4); T.lookPitch = 0.05; T.footYaw = 0; T.arch = 0.28; T.elbowOut = 0.6; T.ponyDrive = 0;
  limitReach(T, look);
  return T;
}
/** The reverse turn weight st.rv (0 .. 1), eased in 0.3 s. */
function ribTurn(b, st, dt) { st.rv = clamp((st.rv || 0) + clamp(((b.throttle || 0) < RIB_REV_THR ? 1 : 0) - (st.rv || 0), -dt / 0.3, dt / 0.3), 0, 1); }
export function ribStand(T, A, b, look, st, dt) { st.t += dt; ribTurn(b, st, dt); standPose(T, A, b, look, st); return T; }
export function ribSit(T, A, b, look, st, dt) { st.t += dt; ribTurn(b, st, dt); sitPose(T, A, b, look, st); return T; }
/** The stand weight st.sw (1 = standing): the rule with hysteresis, 0.8 s smoothstep blend. */
export function ribDrive(T, A, b, look, st, dt) {
  st.t += dt; ribTurn(b, st, dt);
  const sp = Math.abs(b.speed || 0), thr = Math.abs(b.throttle || 0);
  if (st.sw == null) { st.sw = 0; st.want = 0; }
  if ((b.planing && !b.capsized) || sp > RIB_STAND_MS) st.want = 1; else if (sp < RIB_SIT_SPEED && thr < RIB_SIT_THR) st.want = 0;
  st.sw = clamp(st.sw + clamp(st.want - st.sw, -dt / RIB_BLEND, dt / RIB_BLEND), 0, 1);
  const e = sstep(0, 1, st.sw);
  standPose(T, A, b, look, st);
  if (e >= 1) return T;
  const U = TS; U.handOn[0] = U.handOn[1] = false; sitPose(U, A, b, look, st);
  const w = 1 - e;
  mix(T.hip, U.hip, w); mix(T.head, U.head, w);
  for (let i = 0; i < 2; i++) { mix(T.foot[i], U.foot[i], w); mix(T.knee[i], U.knee[i], w); mix(T.hand[i], U.hand[i], w); }
  T.arch += (U.arch - T.arch) * w; T.elbowOut += (U.elbowOut - T.elbowOut) * w; T.lookPitch += (U.lookPitch - T.lookPitch) * w; T.ponyDrive += (U.ponyDrive - T.ponyDrive) * w;
  limitReach(T, look);
  return T;
}

/** The library: name -> what it needs and where it is built. `status` 'ready' poses have a solver here; the others come with R8 (spec 8.7). */
/**
 * Wave coupling (design 8.7), a layer over every pose, applied last: the hull roll and pitch (already scaled by the mass gain g and halved under reduced motion in rig.hullPose) are partly given back so a sailor keeps looking
 * at the horizon: the chest counter-rotates 0.35 x roll, the head 0.5 x (pitch, roll). The knees flex with the heave acceleration (the hips sink up to 5 cm at 1 g with the feet fixed) and a slam drops the shoulders 3 cm; both scaled
 * by A.waveG (g, which is halved under reduced motion). The RIB stand pose has its own knee and slam response and takes only the chest and head. No-op without a wave source (A.waveG = 0).
 */
export function waveCoupling(T, A, b, look, st, dt) {
  const g = A.waveG;
  if (!(g > 0)) { T.chestRoll = T.headRoll = T.headPitch = 0; return; }
  const bd = (look && BUILDS[look.build]) || BUILDS.youth, sc = look && look.H ? look.H / bd.Hreal : 1;
  T.chestRoll = -0.35 * A.roll; T.headRoll = -0.5 * A.roll; T.headPitch = -0.5 * A.pitch;
  if (A.has.rib || A.floatW > 0.05) return;
  const flex = clamp(A.heaveAcc / 9.81, 0, 1), drop = 0.05 * sc * g * flex, sh = 0.03 * clamp(A.slam, 0, 1) * g;
  T.hip.y -= drop; T.head.y -= drop + sh;
  for (let i = 0; i < 2; i++) if (T.kneeOn[i]) T.knee[i].y -= drop * 0.4;
}

export const POSES = {
  helmHike: { status: 'ready', classes: ['opti', 'tera', 'zest', 'feva', 'ilca'], targets: ['tillerGrip', 'sheetHand', 'foot', 'knee', 'hip', 'head'], solve: helmHike },
  railSit: { status: 'ready', classes: ['hboat', 'j70'], targets: ['tillerGrip', 'sheetHand', 'jibHand', 'jibHand2', 'lifeline', 'foot', 'knee', 'hip', 'head'], solve: railSit },
  crewSide: { status: 'ready', classes: ['feva', 'zest', '29er'], targets: ['jibHand', 'jibHand2', 'sheetHand', 'foot', 'knee', 'hip', 'head'], solve: crewSide },
  trapeze: { status: 'ready', classes: ['29er'], targets: ['trapGrip', 'trapHook', 'foot', 'knee', 'hip', 'head'], solve: trapeze },
  bowHoist: { status: 'ready', classes: ['j70', 'feva'], targets: ['halyard', 'foot', 'knee', 'hip', 'head'], solve: bowHoist },
  crossing: { status: 'ready', layer: true, classes: ['*'], targets: ['boomHand', 'foot', 'knee', 'hip', 'head'], solve: crossing },
  floating: { status: 'ready', layer: true, classes: ['29er', 'feva'], targets: ['hip', 'head', 'foot', 'sheetHand', 'tillerHand'], solve: floating },
  ribStand: { status: 'ready', classes: ['rib'], targets: ['wheelL', 'throttle', 'foot', 'hip', 'head'], solve: ribStand },
  ribSit: { status: 'ready', classes: ['rib'], targets: ['wheelL', 'wheelR', 'seat', 'foot', 'hip', 'head'], solve: ribSit },
  outboardSit: { status: 'ready', classes: ['vessel'], targets: ['tillerEnd', 'seat', 'foot', 'hip', 'head'], solve: outboardSit },
};

/** poseFor(kind, anchors, boatState, look, targets, state, dt) -> targets, or null when the pose is not built yet (planned) or unknown. */
export function poseFor(kind, A, b, look, T, st, dt) {
  const P = POSES[kind];
  if (!P || !P.solve) return null;
  return P.solve(T, A, b, look, st, dt);
}
