// KØS SEJL 3D - rig.js: per-boat posing shared by every boat model (ported from the prototype's race/rig.js).
//   hullPose(waves, b, view, dt, t)  rides the hull on the waves (visual only; never written back to the sim)
//   sailState(b)                     the sail's look from the physics fields boom / awa / aws / twa / stalled (KOS.Physics.idealBoom)
//   createCockpitBody(group, spec, opt)  the player's own sailor in first person (spec = a class body spec, default OPTI_BODY). With opt.look (sailors/looks.js) it is a skinned sailor (createSailorBody): the body
//                                    on layer 1 (the chase camera), a small hands / forearms mesh on layer 0 (the cockpit camera); without it the old cylinder body
//   createSailorBody(group, spec, opt)   a skinned sailor driven by a pose solver of sailors/poses.js: the player's (firstPerson) or an AI's (opti and RIB; the kit boats do their own)
//   createBodyPoser(spec)            the body points of one sailor from the physics boat (cockpit body and AI crew figures)
//   stretch(mesh, a, b)              place a unit-height cylinder between two points
// Boat-local frame: origin mid-hull on the waterline, -Z = bow, +X = starboard, +Y = up. Game frame: x east, y south; 3D: X = x, Z = y.
import * as THREE from './vendor/three.module.min.js';
import { ride } from './layers/common.js';
import { createSailor, poseAnchors, newAnchors, newTargets, newPoseState, crossing, waveCoupling } from './sailors/index.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const rad = d => d * Math.PI / 180;
const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const physics = () => globalThis.KOS && globalThis.KOS.Physics;

const tmpA = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
export function stretch(mesh, a, b) {
  tmpA.subVectors(b, a);
  const len = tmpA.length();
  mesh.position.copy(a).addScaledVector(tmpA, 0.5);
  mesh.scale.set(1, Math.max(1e-4, len), 1);
  if (len > 1e-6) mesh.quaternion.setFromUnitVectors(UP, tmpA.multiplyScalar(1 / len));
}

const G = 9.81;
const rideTmp = { y: 0, pitch: 0, roll: 0 };

/** Rides the hull on the waves (spec 4); mutates view.pose and the root's position and rotation.
 *  Nine hull samples (hl = 0.45 L, hw = 0.4 B) -> least-squares plane; mass gain g, class time constants, heaveAcc, and the slam from the bow's vertical speed
 *  relative to the water. view.pose = { heave, pitch, roll, prevPitch, slam, kick, heaveAcc, ... }: pitch is the smoothed wave pitch, kick (<= 0) the slam's extra bow-down. */
export function hullPose(waves, b, view, dt, t) {
  const cls = b.cls || {}, L = cls.length || 2.31, B = cls.beam || 1.13, mass = cls.mass == null ? 75 : cls.mass;
  const hl = 0.45 * L, hw = 0.4 * B;
  const g = (1.05 - 0.5 * clamp((mass - 75) / 1700, 0, 1)) * (waves.red ? 0.5 : 1); // reduced motion halves the gains
  const r = ride(rideTmp, waves, b.x, b.y, b.heading, t, hl, hw);
  const st = view.pose || (view.pose = { heave: r.y, pitch: 0, roll: 0, prevPitch: 0, slam: 0, kick: 0, heaveAcc: 0, heaveV: 0, bowRel: null });
  st.g = g; // the mass gain (halved under reduced motion): the sailors scale their wave coupling by it
  const dts = Math.max(dt, 1e-3);
  const kH = 1 - Math.exp(-dts / (0.10 + 0.035 * L)), kA = 1 - Math.exp(-dts / (0.16 + 0.05 * L));
  const prevHeave = st.heave;
  st.heave += (r.y - 0.06 - (b.capsized ? 0.15 : 0) - st.heave) * kH;
  // heave acceleration (m/s^2), bounded and low-passed (0.1 s): the sailors' knees follow it
  const vh = (st.heave - prevHeave) / dts;
  st.heaveAcc += (clamp((vh - st.heaveV) / dts, -40, 40) - st.heaveAcc) * (1 - Math.exp(-dts / 0.1));
  st.heaveV = vh;
  st.prevPitch = st.pitch;
  st.pitch += (r.pitch * g + clamp(b.speed || 0, 0, 3) * 0.008 - st.pitch) * kA;
  st.roll += (r.roll * g - st.roll) * kA;
  // slam: the bow point's vertical speed relative to the water surface; it drops into a trough faster than 0.12 sqrt(g L) while the boat has way on
  const fx = Math.sin(b.heading), fy = -Math.cos(b.heading);
  const rel = st.heave + hl * Math.sin(st.pitch + st.kick) - waves.height(b.x + fx * hl, b.y + fy * hl, t);
  const vb = st.bowRel == null ? 0 : (rel - st.bowRel) / dts;
  st.bowRel = rel;
  const sg = Math.sqrt(G * L);
  st.slam = clamp((-vb - 0.12 * sg) / (0.25 * sg), 0, 1) * Math.min(1, (b.speed || 0) / 1.5);
  // the kick: -0.05 rad per unit slam, falling to nothing in 0.25 s
  st.kick = Math.min(0, Math.max(st.kick + 0.05 * dts / 0.25, -0.05 * st.slam));
  view.root.position.set(b.x, st.heave, b.y);
  view.root.rotation.set(st.pitch + st.kick, -b.heading, -(b.heel || 0) + st.roll, 'YXZ');
  return st;
}

export function sailState(b) {
  const cls = b.cls, aAwa = Math.abs(b.awa);
  const ideal = physics().idealBoom(cls, aAwa);
  const boomMag = Math.abs(b.boom);
  const luff = boomMag > ideal ? clamp((boomMag - ideal) / Math.max(aAwa - ideal, rad(6)), 0, 1) : 0;
  const over = boomMag < ideal ? clamp((ideal - boomMag) / Math.max(ideal - rad(4), rad(10)), 0, 1) : 0;
  let flog = smoothstep(0.55, 0.95, luff);
  if (Math.abs(b.twa) < cls.noGo) flog = Math.max(flog, 0.8);
  if (b.capsized) flog = 0.15;
  const side = Math.abs(b.boom) > 0.03 ? Math.sign(b.boom) : (b.awa >= 0 ? -1 : 1);
  const depth = (0.11 - 0.03 * clamp((b.aws - 8) / 10, 0, 1)) * (1 - 0.8 * luff) * smoothstep(0.5, 3, b.aws);
  return { boom: b.boom, luff: smoothstep(0.12, 0.6, luff), flog, side, depth, awaLocal: b.awa, aws: b.aws, stall: b.stalled ? 1 : smoothstep(0.35, 0.8, over) * (aAwa > rad(50) ? 1 : 0.3) };
}

/**
 * hikeBody(o): a body spec (the shape createBodyPoser takes) for a sailor SITTING ON THE SIDE DECK and hiking, computed from the hull at the sailor's z so that the seat is ON the deck (S1, natural sailor poses).
 * o = { hb, sy (the hull's half beam and sheer height at z), z, D (hip-to-eye length of the figure, m), hipIn (the seat bone's distance inboard of the sheer line at hike 0, default 0.09), hipDx (the hip slides this far
 *   outboard with the hike: 0.11, the seat bone then sits on the deck edge), seat (hip joint above the deck, 0.1), l0, l1 (the torso lean from the vertical in degrees at hike 0 and 1; + leans out over the water: -2 .. 50),
 *   knee0 / foot0 (hike 0: knees up, feet flat on the floor, [x, y, z], x multiplied by the side), legR (leg length over D, 1.12), bend (0.97: at full hike each foot goes to this fraction of the leg length from the hip, about 28 degrees of
 *   knee bend), strapX (how near the centreline the feet may go, 0.05), sheet / tiller (hand points {x, dx, y, dy, z}; by default the forward hand holds the sheet at lap height and the aft hand the tiller extension in front of the
 *   stomach, both on the torso axis so they follow the lean), duck, lean (the vest of the old cylinder body) }.
 * Light wind: the sailor sits upright on the deck with the knees up and the feet on the floor. With the hike the torso leans out about the hip (l1 about 50 degrees: head and shoulders well outboard of the gunwale), the hip slides
 * to the deck edge and the legs straighten across the cockpit to the hiking strap (feet near the centreline, shins pointing inboard and down). The spec carries kneeD / footD (the change at full hike): createBodyPoser multiplies them by the hike.
 */
export function hikeBody(o) {
  const hx = o.hb - (o.hipIn == null ? 0.09 : o.hipIn), hy = o.sy + (o.seat == null ? 0.1 : o.seat), D = o.D, l0 = rad(o.l0 == null ? -2 : o.l0), l1 = rad(o.l1 == null ? 50 : o.l1);
  const hdx = o.hipDx == null ? 0.11 : o.hipDx, hdy = -0.02, z = o.z;
  const d = (a, c) => a.map((p, i) => [c[i][0] - p[0], c[i][1] - p[1], c[i][2] - p[2]]);
  // the full-hike legs: each foot goes to 0.97 of the leg length from the hip (about 28 degrees of knee bend), as near the centreline as the strap allows; the knee pole points straight up
  const Lg = (o.legR || 1.12) * D * (o.bend || 0.97), hx1 = hx + hdx, hy1 = hy + hdy, strapX = o.strapX == null ? 0.05 : o.strapX;
  const foot1 = o.foot1 || o.foot0.map((f, i) => {
    const dy = hy1 - (f[1] + 0.05), dz = z - f[2], dh = Math.sqrt(Math.max(0, Lg * Lg - dy * dy)), dxx = Math.sqrt(Math.max(0, dh * dh - dz * dz));
    return [Math.min(f[0], Math.max(strapX + 0.04 * i, hx1 - dxx)), f[1], f[2]];
  });
  const knee1 = o.knee1 || foot1.map((f, i) => [(hx1 + f[0]) / 2, (hy1 + f[1]) / 2 + 0.2, (z + f[2]) / 2 - 0.06 + 0.1 * i]);
  const hand = (L0, a0, L1, a1, dzz) => shoulderHand({ hx, hy, hdx, hdy, z, D, l0, l1 }, L0, a0, L1, a1, dzz);
  return {
    head: { x: hx + D * Math.sin(l0), dx: D * (Math.sin(l1) - Math.sin(l0)) + hdx, y: hy + D * Math.cos(l0), dy: D * (Math.cos(l1) - Math.cos(l0)) + hdy, z, dz: o.headDz == null ? 0.05 : o.headDz },
    hip: { x: hx, dx: hdx, y: hy, dy: hdy, z },
    sheet: o.sheet || hand(0.62, 66, 0.72, 40, -0.24), tiller: o.tiller || hand(0.58, 70, 0.68, 46, -0.06),
    knee: o.knee0, foot: o.foot0, kneeD: d(o.knee0, knee1), footD: d(o.foot0, foot1),
    hipOff: [[0, 0, -0.1], [0, 0, 0.12]],
    shF: [-0.12, -0.3, -0.12], shA: [-0.02, -0.3, 0.18], vest: [0.05, -0.38, 0.02], lean: o.lean || [0.3, 0.6], duck: o.duck == null ? 0.3 : o.duck, dip: o.dip == null ? 0.2 : o.dip,
  };
}

/**
 * S1 (review 2): a hand point that hangs from the shoulder like a real sailor's: the arm points inboard and DOWN (gravity), never up to the chest or the head. g = { hx, hy (the hip at hike 0), hdx, hdy (the hip slide to hike 1), z, D (hip-to-eye), l0, l1 (the torso
 * lean from the vertical at hike 0 and 1, radians, + out) }. The point is the shoulder (0.8 of the torso up the spine) plus an arm of L x D metres at angle a degrees below the horizontal towards the inboard side, with the fore-aft offset dzz (the sheet forward, the
 * tiller extension beside the hip): at hike 0 the hands rest low in the lap, at full hike the arms are nearly straight and the forearm below the elbow. Returns a spec hand { x, dx, y, dy, z } (x multiplied by the side, dx / dy the change at hike 1).
 */
export function shoulderHand(g, L0, a0, L1, a1, dzz) {
  const at = (l, hs, hsy, L, an) => [g.hx + hs + g.D * 0.8 * Math.sin(l) - Math.sqrt(Math.max(0.0025, (L * Math.cos(an)) ** 2 - dzz * dzz)), g.hy + hsy + g.D * 0.8 * Math.cos(l) - L * Math.sin(an)];
  const p0 = at(g.l0, 0, 0, L0 * g.D, rad(a0)), p1 = at(g.l1, g.hdx, g.hdy, L1 * g.D, rad(a1));
  return { x: p0[0], dx: p1[0] - p0[0], y: p0[1], dy: p1[1] - p0[1], z: g.z + dzz };
}

/** Body spec of the Optimist: a kid sitting on the side deck of the 1.1 m wide hull (half beam 0.55 and sheer 0.31 at z = 0.42), the feet under the strap. Every point is boat-local metres; `x` is multiplied by the side (+1 starboard, -1 port),
 *  `d*` is the extra at full hike (hike 0..1). Other classes pass their own spec (spec 6.4): head = the eye point of the table in spec 5.1. */
export const OPTI_BODY = hikeBody({
  hb: 0.55, sy: 0.31, z: 0.42, D: 0.56, l0: -2, l1: 50, legR: 1.0,
  knee0: [[0.26, 0.5, 0.36], [0.34, 0.5, 0.4]], foot0: [[0.12, -0.02, 0.4], [0.24, -0.02, 0.44]],
});

/** The side/duck/hike state machine and the body points of one sailor (a pure function of the physics boat). pose(b, dt) -> points. */
const mixd = (a, d, k) => [a[0] + d[0] * k, a[1] + d[1] * k, a[2] + d[2] * k];
export function createBodyPoser(spec) {
  spec = spec || OPTI_BODY;
  let sideF = 0, lastSide = 0, duckT = 0;
  const A = new THREE.Vector3();
  const V = (a, sx) => new THREE.Vector3(a[0] * sx, a[1], a[2]);
  function pose(b, dt) {
    const ws = b.capsized ? (sideF >= 0 ? 1 : -1) : (b.tack === 'starboard' ? 1 : -1);
    if (lastSide === 0) { lastSide = ws; sideF = ws; }
    if (ws !== lastSide) { lastSide = ws; duckT = 1; }
    const step = dt / 0.9;
    sideF += clamp(ws - sideF, -step * 2, step * 2);
    duckT = Math.max(0, duckT - dt / 1.0);
    const hike = b.hike || 0, duck = Math.sin(Math.PI * duckT) * (spec.duck == null ? 0.3 : spec.duck), s = sideF;
    // crossing the boat the sailor crouches into the cockpit (spec.dip metres at the middle) instead of hovering at seat height above the open floor
    const as = Math.abs(s), dip = (spec.dip || 0) * (1 - smoothstep(0, 0.6, as));
    const H = spec.head, P = spec.hip, SH = spec.sheet, T = spec.tiller;
    const p = {
      hike, side: s,
      head: new THREE.Vector3(s * (H.x + H.dx * hike), H.y + H.dy * hike - duck - dip, H.z + H.dz * hike),
      hip: new THREE.Vector3(s * (P.x + (P.dx || 0) * hike), P.y + (P.dy || 0) * hike - dip, P.z),
      sheetHand: new THREE.Vector3(s * (SH.x + SH.dx * hike), SH.y + (SH.dy || 0) * hike - duck * 0.5 - dip * 0.5, SH.z),
      tillerHand: new THREE.Vector3(s * (T.x + T.dx * hike), T.y + (T.dy || 0) * hike - duck * 0.5 - dip * 0.5, T.z),
    };
    const sg = Math.sign(sideF) || 1;
    p.sg = sg;
    const kD = spec.kneeD, fD = spec.footD, hk = clamp(hike, 0, 1);
    // the legs follow the side smoothly: while the sailor crosses the boat (|side| < 0.5) the knees and feet slide over the cockpit floor instead of jumping to the other side
    const sgS = clamp(sideF * 2, -1, 1);
    p.knee = [V(kD ? mixd(spec.knee[0], kD[0], hk) : spec.knee[0], sgS), V(kD ? mixd(spec.knee[1], kD[1], hk) : spec.knee[1], sgS)];
    p.foot = [V(fD ? mixd(spec.foot[0], fD[0], hk) : spec.foot[0], sgS), V(fD ? mixd(spec.foot[1], fD[1], hk) : spec.foot[1], sgS)];
    for (const k of p.knee) k.y -= dip * 0.8;
    p.hipA = [p.hip.clone().add(A.set(spec.hipOff[0][0], spec.hipOff[0][1], spec.hipOff[0][2])), p.hip.clone().add(A.set(spec.hipOff[1][0], spec.hipOff[1][1], spec.hipOff[1][2]))];
    p.shF = p.head.clone().add(A.set(sg * spec.shF[0], spec.shF[1], spec.shF[2]));
    p.shA = p.head.clone().add(A.set(sg * spec.shA[0], spec.shA[1], spec.shA[2]));
    p.vestPos = p.head.clone().add(A.set(sg * spec.vest[0], spec.vest[1], spec.vest[2]));
    p.vestLean = sg * (spec.lean[0] + spec.lean[1] * hike);
    return p;
  }
  return { pose, get sideF() { return sideF; } };
}

/** The player's own sailor, drawn in first person. `group` is the boat-local group the body is added to. pose(b, dt) returns the head and hand points.
 *  spec (optional, default OPTI_BODY): the class body spec; spec.vestColor / legColor / skin / helmet colour it; spec.showHead adds a head and helmet
 *  that only the chase camera sees (layer 1, like the vest). */
export function createCockpitBody(group, spec, opt) {
  spec = spec || OPTI_BODY;
  if (opt && opt.look) return createSailorBody(group, spec, Object.assign({ firstPerson: true }, opt));
  const poser = createBodyPoser(spec);
  const body = new THREE.Group();
  group.add(body);
  const legMat = new THREE.MeshStandardMaterial({ color: spec.legColor || 0x253246, roughness: 0.85 });
  const vestMat = new THREE.MeshStandardMaterial({ color: spec.vestColor || 0xe8462e, roughness: 0.7 });
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0x1c2a3b, roughness: 0.8 });
  const limb = (r, mat) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.85, 1, 10), mat); m.castShadow = true; body.add(m); return m; };
  const legs = [limb(0.055, legMat), limb(0.055, legMat), limb(0.045, legMat), limb(0.045, legMat)];
  const arms = [limb(0.04, vestMat), limb(0.04, vestMat)];
  const gloves = [0, 1].map(() => { const m = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), gloveMat); body.add(m); return m; });
  const vest = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.22, 4, 12), vestMat); vest.castShadow = true; body.add(vest);
  const hidden = [vest, ...arms]; // hidden from the first-person camera (layer 0 only); the chase camera enables layer 1
  let headMat = null, helmMat = null, headM = null, helmM = null;
  if (spec.showHead) {
    headMat = new THREE.MeshStandardMaterial({ color: spec.skin || 0xe2b48f, roughness: 0.7 });
    helmMat = new THREE.MeshStandardMaterial({ color: spec.helmet || 0x1b2f5c, roughness: 0.6 });
    headM = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 10), headMat);
    helmM = new THREE.Mesh(new THREE.SphereGeometry(0.108, 12, 8, 0, Math.PI * 2, 0, Math.PI / 2), helmMat);
    body.add(headM, helmM); hidden.push(headM, helmM);
  }
  hidden.forEach(o => o.layers.set(1));

  function pose(b, dt) {
    const p = poser.pose(b, dt);
    for (let i = 0; i < 2; i++) { stretch(legs[i], p.hipA[i], p.knee[i]); stretch(legs[i + 2], p.knee[i], p.foot[i]); }
    stretch(arms[0], p.shF, p.sheetHand); stretch(arms[1], p.shA, p.tillerHand);
    gloves[0].position.copy(p.sheetHand); gloves[1].position.copy(p.tillerHand);
    vest.position.copy(p.vestPos);
    vest.rotation.z = p.vestLean;
    if (headM) { headM.position.copy(p.head).add(tmpA.set(0, 0.04, 0)); helmM.position.copy(p.head).add(tmpA.set(0, 0.05, 0)); }
    return p;
  }
  function dispose() { body.traverse(o => { if (o.geometry) o.geometry.dispose(); }); [legMat, vestMat, gloveMat, headMat, helmMat].forEach(m => m && m.dispose()); group.remove(body); }
  return { body, pose, dispose, parts: [...legs, ...gloves], vest, arms, get sideF() { return poser.sideF; } };
}

/**
 * A skinned sailor in a boat. opt = { look, firstPerson (the figure's body on layer 1 and a second small hands mesh on layer 0: the cockpit camera sees the hands, the chase camera the body), quality,
 * aview (the anchor source of sailors/poses.js poseAnchors, filled by the boat: tiller, rail, rib ...; this adds poser and wave every frame), R (the class row for the boom hand), solve (a pose of sailors/poses.js),
 * role }. spec: the class body spec when the boat has a poser (the Optimist and the kit classes); null for the RIB, whose pose builds its own points. pose(b, dt, wave) -> the poser's points (null without a poser) and
 * solves the sailor; the err of the last frame (largest end-effector miss in figure metres) is body.err. body is a Group holding the sailor's group: its transform stays the identity (the IK works in boat-local metres).
 */
export function createSailorBody(group, spec, opt) {
  const look = opt.look, poser = spec ? createBodyPoser(spec) : null;
  const sailor = createSailor({ look, quality: opt.quality || null, firstPerson: !!opt.firstPerson });
  const body = new THREE.Group(); body.name = 'sailor-body';
  body.add(sailor.group); group.add(body);
  const A = newAnchors(), T = newTargets(), st = newPoseState(), aview = opt.aview || {}, R = opt.R || null;
  if (opt.role) st.role = opt.role;
  if (opt.base) st.base = opt.base;
  const api = {
    body, sailor, look, T, A, st, err: 0, poser,
    pose(b, dt, wave) {
      const p = poser ? poser.pose(b, dt) : null;
      aview.poser = p; aview.wave = wave || null;
      poseAnchors(b, aview, R, A); opt.solve(T, A, b, look, st, dt);
      if (R && R.boom) crossing(T, A, b, look, st, dt);
      waveCoupling(T, A, b, look, st, dt);
      api.err = sailor.setPose(T, dt);
      return p;
    },
    dispose() { sailor.dispose(); group.remove(body); },
    parts: [], vest: null, arms: [], get sideF() { return poser ? poser.sideF : 0; },
  };
  return api;
}
