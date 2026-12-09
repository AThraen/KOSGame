// KØS SEJL 3D - sailors/poses.js: the pose library data structure (design spec 8.7), the anchor contract and two finished poses (helmHike, railSit).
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
// mastFoot: [x, y, z], hoist }. Every part is optional: a pose only reads what it lists in POSES[name].targets. R is the class row (R.boomY, R.boom, R.mastZ, R.jib).
// Each pose fills the IK targets (newTargets): the hand and foot targets are the anchors; the tests assert that they are finite and reached within 4 cm.

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const V = () => ({ x: 0, y: 0, z: 0 });
const set = (v, x, y, z) => { v.x = x; v.y = y; v.z = z; return v; };
const PUMP = V();
const cp = (d, s) => { d.x = s.x; d.y = s.y; d.z = s.z; return d; };

export function newAnchors() {
  return {
    tillerEnd: V(), tillerGrip: V(), sheetHand: V(), tillerHand: V(), jibClew: V(), jibClew2: V(), jibHand: V(), jibHand2: V(), boomHand: V(), trapGrip: V(), trapHook: V(), lifeline: V(), wheelL: V(), wheelR: V(), throttle: V(), halyard: V(),
    foot: [V(), V()], knee: [V(), V()], hipA: [V(), V()], hip: V(), head: V(), shF: V(), shA: V(), side: 1, sg: 1, hike: 0, has: {},
  };
}

/** The targets of the IK (sailors/ik.js solveFigure): positions in boat-local metres. hand[i] / foot[i] / knee[i]: i = 0 the figure's left, 1 its right. */
export function newTargets() {
  return {
    yaw: 0, hip: V(), head: V(), arch: 0.3, lookYaw: 0, lookPitch: 0, ponyDrive: 0, elbowOut: 0.6, footYaw: 0,
    hand: [V(), V()], handOn: [false, false], foot: [V(), V()], knee: [V(), V()], kneeOn: [false, false],
  };
}

/** A fresh per-figure pose state (a clock, the role). */
export function newPoseState() { return { t: 0, role: null }; }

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
    if (p) { const dx = out.jibClew.x - p.sheetHand.x, dy = out.jibClew.y - p.sheetHand.y, dz = out.jibClew.z - p.sheetHand.z, l = Math.hypot(dx, dy, dz) || 1, k1 = Math.min(l, 0.2) / l, k2 = Math.min(l, 0.45) / l; set(out.jibHand, p.sheetHand.x + dx * k1, p.sheetHand.y + dy * k1, p.sheetHand.z + dz * k1); set(out.jibHand2, p.sheetHand.x + dx * k2, p.sheetHand.y + dy * k2, p.sheetHand.z + dz * k2); } else { cp(out.jibHand, out.jibClew); cp(out.jibHand2, out.jibClew2); }
  }
  has.boomHand = !!(R && R.boom);
  if (R && R.boom) { const a = b.boom || 0, d = 0.45 * R.boom; set(out.boomHand, Math.sin(a) * d, R.boomY - 0.02, R.mastZ + Math.cos(a) * d); }
  const TR = view.trap;
  has.trap = !!TR;
  if (TR) { // the grip sits 0.5 m along the wire from the hook towards the hounds
    const dx = TR.hounds.x - TR.hook.x, dy = TR.hounds.y - TR.hook.y, dz = TR.hounds.z - TR.hook.z, l = Math.hypot(dx, dy, dz) || 1;
    cp(out.trapHook, TR.hook); set(out.trapGrip, TR.hook.x + dx / l * 0.5, TR.hook.y + dy / l * 0.5, TR.hook.z + dz / l * 0.5);
  }
  const RL = view.rail;
  has.lifeline = !!RL;
  if (RL) set(out.lifeline, RL.x * out.sg, RL.y, out.hip.z);
  const RB = view.rib;
  has.rib = !!RB;
  if (RB) {
    const w = -(b.rudder || 0) * 2.4, cw = Math.cos(w), sw = Math.sin(w), ct = Math.cos(-0.6), st = Math.sin(-0.6), W = RB.wheel;
    const rim = (px, py, o) => { const x = px * cw - py * sw, y = px * sw + py * cw; set(o, W[0] + x, W[1] + y * ct, W[2] + y * st); };
    rim(-0.14, 0.05, out.wheelL); rim(0.14, 0.05, out.wheelR);
    const a = -(b.throttle || 0) * 0.7, L = RB.lever; set(out.throttle, L[0], L[1] + 0.2 * Math.cos(a), L[2] + 0.2 * Math.sin(a));
  }
  const MF = view.mastFoot;
  has.halyard = !!MF;
  if (MF) set(out.halyard, MF[0], MF[1] + 1.1 + 0.35 * (view.hoist || 0), MF[2]);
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
  T.yaw = -s * 0.35; // chest turned a little towards the sail
  cp(T.hip, A.hip); cp(T.head, A.head);
  T.arch = 0.3 + 0.5 * hike;
  const pump = clamp(1 - (b.trim == null ? 1 : b.trim), 0, 1), ph = st.t * 9;
  // the sheet hand pumps with the sail luffing
  set(PUMP, A.sheetHand.x, A.sheetHand.y + pump * 0.04 * Math.sin(ph), A.sheetHand.z + pump * 0.05 * Math.sin(ph + 1));
  twoHands(T, A.tillerGrip, PUMP);
  legs(T, A);
  glance(T, st, s * 0.35, -s * 0.3, 9);
  T.ponyDrive = clamp((b.heel || 0) * 2 + (b.rudder || 0) * 0.5, -1, 1);
  T.elbowOut = 0.5; T.footYaw = 0;
  return T;
}

/** railSit: hboat helm / jibman / third and j70 crew. Seated on the windward side deck, torso upright and leaning out with the hike, legs inside with the feet on the sole, hands on the tiller extension and
 *  sheet (the helm), the jib sheet (the jibman) or the lifeline (the third). st.role = 'helm' | 'jib' | 'third' (default from look.index). */
export function railSit(T, A, b, look, st, dt) {
  const s = A.sg, hike = clamp(A.hike || 0, 0, 1), role = st.role || (look && look.index === 0 ? 'helm' : look && look.index === 1 ? 'jib' : 'third');
  st.t += dt;
  T.yaw = -s * 0.12;
  cp(T.hip, A.hip); cp(T.head, A.head);
  T.arch = 0.5 + 0.3 * hike;
  if (role === 'helm' && A.has.tillerEnd) twoHands(T, A.tillerGrip, A.sheetHand);
  else if (role === 'jib' && A.has.jibClew) twoHands(T, A.jibHand, A.jibHand2);
  else if (A.has.lifeline) { set(PUMP, A.lifeline.x, A.lifeline.y, A.lifeline.z + 0.18); twoHands(T, A.lifeline, PUMP); }
  else twoHands(T, A.sheetHand, A.tillerHand);
  legs(T, A);
  glance(T, st, s * 0.12, role === 'jib' ? -s * 0.5 : -s * 0.3, role === 'jib' ? 5 : 9);
  T.ponyDrive = clamp((b.heel || 0) * 1.5, -1, 1);
  T.elbowOut = 0.5; T.footYaw = 0;
  return T;
}

/** The library: name -> what it needs and where it is built. `status` 'ready' poses have a solver here; the others come with R8 (spec 8.7). */
export const POSES = {
  helmHike: { status: 'ready', classes: ['opti', 'tera', 'zest', 'feva', 'ilca'], targets: ['tillerGrip', 'sheetHand', 'foot', 'knee', 'hip', 'head'], solve: helmHike },
  railSit: { status: 'ready', classes: ['hboat', 'j70'], targets: ['tillerGrip', 'sheetHand', 'jibHand', 'jibHand2', 'lifeline', 'foot', 'knee', 'hip', 'head'], solve: railSit },
  crewSide: { status: 'planned', classes: ['feva', 'zest', '29er'], targets: ['jibClew', 'jibClew2', 'foot', 'knee', 'hip', 'head'] },
  trapeze: { status: 'planned', classes: ['29er'], targets: ['trapGrip', 'trapHook', 'foot', 'knee', 'hip', 'head'] },
  bowHoist: { status: 'planned', classes: ['j70', 'feva'], targets: ['halyard', 'foot', 'knee', 'hip', 'head'] },
  crossing: { status: 'planned', classes: ['*'], targets: ['boomHand', 'foot', 'knee', 'hip', 'head'] },
  floating: { status: 'planned', classes: ['*'], targets: ['hip', 'head', 'foot'] },
  ribStand: { status: 'planned', classes: ['rib'], targets: ['wheelL', 'throttle', 'foot', 'hip', 'head'] },
  ribSit: { status: 'planned', classes: ['rib'], targets: ['wheelL', 'wheelR', 'throttle', 'foot', 'hip', 'head'] },
  outboardSit: { status: 'planned', classes: ['vessel'], targets: ['tillerEnd', 'foot', 'hip', 'head'] },
};

/** poseFor(kind, anchors, boatState, look, targets, state, dt) -> targets, or null when the pose is not built yet (planned) or unknown. */
export function poseFor(kind, A, b, look, T, st, dt) {
  const P = POSES[kind];
  if (!P || !P.solve) return null;
  return P.solve(T, A, b, look, st, dt);
}
