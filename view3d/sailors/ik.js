// KØS SEJL 3D - sailors/ik.js: analytic two-bone IK for arms and legs, a two-segment spine to the head anchor, a head look-at, all allocation-free (design spec 8.7).
// solveTwoBone is pure maths on numbers; solveFigure drives the bones of a figure (sailors/skeleton.js) from a targets object (sailors/poses.js newTargets). The figure's own frame is
// the boat-local frame divided by the figure scale (the group carries the uniform scale), so targets are given in boat-local metres and converted here.
// Limits: a bone may stretch 6 % (STRETCH), then the end effector is clamped: it stops short of an unreachable target along the line to it.
import * as THREE from '../vendor/three.module.min.js';
import { SPINE_AT, CHEST_AT } from './skeleton.js';

export const STRETCH = 0.06;
export const HEAD_YAW = 70 * Math.PI / 180, HEAD_PITCH = 35 * Math.PI / 180, HEAD_TAU = 0.25;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/**
 * Two-bone IK. root r, target t, pole p (the direction the middle joint bulges towards, a point relative to the root: only its direction matters), bone lengths l1, l2.
 * Writes out { mx, my, mz (the middle joint), ex, ey, ez (the end effector), k (the stretch factor applied to both bones, 1 .. 1 + stretch), err (distance from the target left over, 0 when reached) }.
 */
export function solveTwoBone(rx, ry, rz, tx, ty, tz, px, py, pz, l1, l2, stretch, out) {
  let dx = tx - rx, dy = ty - ry, dz = tz - rz;
  const D = Math.hypot(dx, dy, dz);
  if (D < 1e-9) { dx = 0; dy = -1; dz = 0; } else { dx /= D; dy /= D; dz /= D; }
  const maxD = (l1 + l2) * (1 + (stretch == null ? STRETCH : stretch)), minD = Math.abs(l1 - l2) + 1e-4;
  const Dc = clamp(D, minD, maxD), k = Math.max(1, Dc / (l1 + l2)), L1 = l1 * k, L2 = l2 * k;
  const a = (L1 * L1 - L2 * L2 + Dc * Dc) / (2 * Dc), h = Math.sqrt(Math.max(0, L1 * L1 - a * a));
  // the pole direction made perpendicular to the line root -> target
  let qx = px, qy = py, qz = pz; const dp = qx * dx + qy * dy + qz * dz;
  qx -= dx * dp; qy -= dy * dp; qz -= dz * dp;
  let ql = Math.hypot(qx, qy, qz);
  if (ql < 1e-6) { // the pole lies on the line: any perpendicular will do (the one least aligned with the line)
    if (Math.abs(dy) < 0.9) { qx = -dx * dy; qy = 1 - dy * dy; qz = -dz * dy; } else { qx = 1 - dx * dx; qy = -dy * dx; qz = -dz * dx; }
    ql = Math.hypot(qx, qy, qz) || 1;
  }
  qx /= ql; qy /= ql; qz /= ql;
  out.mx = rx + dx * a + qx * h; out.my = ry + dy * a + qy * h; out.mz = rz + dz * a + qz * h;
  out.ex = rx + dx * Dc; out.ey = ry + dy * Dc; out.ez = rz + dz * Dc;
  out.px = qx; out.py = qy; out.pz = qz; // the unit bend direction actually used
  out.k = k; out.err = Math.max(0, D - Dc);
  return out;
}

// ------------------------------------------------------------------ scratch (module level: nothing is allocated per call)
const E1 = new THREE.Vector3(), E2 = new THREE.Vector3(), E3 = new THREE.Vector3(), M4 = new THREE.Matrix4();
const QA = new THREE.Quaternion(), QB = new THREE.Quaternion(), QC = new THREE.Quaternion(), QD = new THREE.Quaternion();
const QP = new THREE.Quaternion(), QS = new THREE.Quaternion(), QCH = new THREE.Quaternion(), QH = new THREE.Quaternion();
const VY = new THREE.Vector3(0, 1, 0), VX = new THREE.Vector3(1, 0, 0), VZ = new THREE.Vector3(0, 0, 1), QW = new THREE.Quaternion();
const S1 = {}, S2 = {};

/** q = the rotation whose local Y axis is the unit (ux, uy, uz) and whose local Z axis is as near the hint (hx, hy, hz) as possible (X = Y x Z). */
export function frameQuat(q, ux, uy, uz, hx, hy, hz) {
  E2.set(ux, uy, uz); if (E2.lengthSq() < 1e-12) E2.set(0, 1, 0); E2.normalize(); ux = E2.x; uy = E2.y; uz = E2.z;
  // Z = the hint made perpendicular to Y
  const d = hx * ux + hy * uy + hz * uz;
  E3.set(hx - ux * d, hy - uy * d, hz - uz * d);
  let l = E3.length();
  if (l < 1e-6) { E3.set(0, 0, 1); const d2 = E3.dot(E2); E3.sub(E1.copy(E2).multiplyScalar(d2)); l = E3.length(); if (l < 1e-6) { E3.set(1, 0, 0); l = 1; } }
  E3.multiplyScalar(1 / l);
  E1.crossVectors(E2, E3); // X = Y x Z
  M4.makeBasis(E1, E2, E3);
  return q.setFromRotationMatrix(M4);
}

function setLocal(bone, parentW, w) { bone.quaternion.copy(parentW).invert().multiply(w); }

/**
 * Pose a figure. rig = { bones, off, bd (the build), inv (1 / figure scale), st (smoothing state) }; T = poses.newTargets() filled in boat-local metres.
 * Returns the largest remaining end-effector error in figure metres (0 when everything was reached): used by the tests.
 */
export function solveFigure(rig, T, dt) {
  const B = rig.bones, O = rig.off, bd = rig.bd, inv = rig.inv, st = rig.st, T1 = bd.torso;
  const yaw = T.yaw || 0, fx = Math.sin(yaw), fz = -Math.cos(yaw), rxv = Math.cos(yaw), rzv = Math.sin(yaw); // facing and the figure's right (boat frame)
  QP.setFromAxisAngle(VY, -yaw);
  const px = T.hip.x * inv, py = T.hip.y * inv, pz = T.hip.z * inv;
  B.pelvis.position.set(px, py, pz); B.pelvis.quaternion.copy(QP);
  let worst = 0;
  // ---- spine: spine joint (fixed above the pelvis) -> chest joint -> neck base at the head anchor minus the neck and half the head
  const sx = px, sy = py + O.spine[1], sz = pz;
  const hc = bd.head * 0.5, arch = clamp(T.arch == null ? 0.3 : T.arch, 0, 1), bulge = 2 * arch - 1; // forward bulge of the chest at full arch, backward when hunched
  const n0x = T.head.x * inv, n0y = T.head.y * inv - (bd.neck + hc), n0z = T.head.z * inv;
  let nx = n0x, ny = n0y, nz = n0z;
  const reach = (bd.upper + bd.fore + bd.hand * 0.5) * (1 + STRETCH), maxShift = 0.6 * T1;
  for (let pass = 0; pass < 3; pass++) { // the torso leans towards a hand that is out of the arm's reach (the head then drifts off its anchor by up to 0.6 torso lengths)
    solveTwoBone(sx, sy, sz, nx, ny, nz, fx * bulge, 0.15, fz * bulge, O.chest[1], O.neck[1], STRETCH, S1);
    frameQuat(QS, S1.mx - sx, S1.my - sy, S1.mz - sz, -fx, 0, -fz);
    frameQuat(QCH, S1.ex - S1.mx, S1.ey - S1.my, S1.ez - S1.mz, -fx, 0, -fz);
    if (pass === 2) break;
    let ax = 0, ay = 0, az = 0;
    for (let i = 0; i < 2; i++) {
      if (!T.handOn[i]) continue;
      const S = i ? 'R' : 'L';
      E1.set(O['clav' + S][0] + O['upperArm' + S][0], O['clav' + S][1] + O['upperArm' + S][1], 0).applyQuaternion(QCH);
      const dx = T.hand[i].x * inv - (S1.mx + E1.x), dy = T.hand[i].y * inv - (S1.my + E1.y), dz = T.hand[i].z * inv - (S1.mz + E1.z), D = Math.hypot(dx, dy, dz);
      if (D > reach) { const e = (D - reach) / D; ax += dx * e; ay += dy * e; az += dz * e; }
    }
    if (ax * ax + ay * ay + az * az < 1e-8) break;
    nx += ax; ny += ay; nz += az;
    const sh = Math.hypot(nx - n0x, ny - n0y, nz - n0z); if (sh > maxShift) { const k = maxShift / sh; nx = n0x + (nx - n0x) * k; ny = n0y + (ny - n0y) * k; nz = n0z + (nz - n0z) * k; }
  }
  worst = Math.max(worst, S1.err);
  if (T.chestRoll) { QW.setFromAxisAngle(VZ, T.chestRoll); QCH.premultiply(QW); } // wave coupling (8.7): the chest counter-rotates about the boat roll axis
  const cx = S1.mx, cy = S1.my, cz = S1.mz;
  B.spine.position.set(0, O.spine[1], 0); setLocal(B.spine, QP, QS);
  B.chest.position.set(0, O.chest[1] * S1.k, 0); setLocal(B.chest, QS, QCH);
  B.neck.position.set(0, O.neck[1] * S1.k, 0); B.neck.quaternion.identity();
  // ---- head: more upright than the chest, turned by the look-at
  st.lookYaw += (clamp(T.lookYaw || 0, -HEAD_YAW, HEAD_YAW) - st.lookYaw) * (1 - Math.exp(-dt / HEAD_TAU));
  st.lookPitch += (clamp(T.lookPitch || 0, -HEAD_PITCH, HEAD_PITCH) - st.lookPitch) * (1 - Math.exp(-dt / HEAD_TAU));
  E1.set(0, 1, 0); // chest up
  { const m = QCH; E3.set(0, 1, 0).applyQuaternion(m); E1.lerp(E3, T.headUp == null ? 0.35 : T.headUp).normalize(); } // S1: T.headUp = how much the head follows the chest's lean (0 = upright whatever the lean: a hiker looks level ahead)
  frameQuat(QH, E1.x, E1.y, E1.z, -fx, 0, -fz);
  QD.setFromAxisAngle(VY, -st.lookYaw); QH.premultiply(QD); // yaw about the world up
  QC.setFromAxisAngle(VX, st.lookPitch); QH.multiply(QC);
  if (T.headRoll) { QW.setFromAxisAngle(VZ, T.headRoll); QH.premultiply(QW); } // wave coupling: the head keeps looking at the horizon (boat roll about Z, pitch about X)
  if (T.headPitch) { QW.setFromAxisAngle(VX, T.headPitch); QH.premultiply(QW); }
  B.head.position.set(0, O.head[1] * S1.k, 0); setLocal(B.head, QCH, QH);
  // the ponytail swings (a damped spring driven by the pose's drive input, -1 .. 1)
  if (B.pony) {
    const drive = clamp(T.ponyDrive || 0, -1, 1);
    st.ponyV += ((drive * 0.9 - st.pony) * 60 - st.ponyV * 9) * Math.min(dt, 0.05); st.pony += st.ponyV * Math.min(dt, 0.05);
    B.pony.position.set(O.pony[0], O.pony[1], O.pony[2]);
    B.pony.rotation.set(-0.1 - 0.3 * Math.abs(st.pony), 0, st.pony * 0.6);
  }
  // ---- arms: shoulder joints from the chest frame; the wrist target backs the grip point off along the forearm by half the mitten
  const elbowOut = T.elbowOut == null ? 0.6 : T.elbowOut;
  for (let i = 0; i < 2; i++) {
    const S = i ? 'R' : 'L', sgn = i ? 1 : -1, ua = B['upperArm' + S], fa = B['foreArm' + S], hand = B['hand' + S];
    // shoulder world = neck base + chest frame * (clav offset + arm offset - neck offset): chest origin C, rotation QCH
    E1.set(O['clav' + S][0] + O['upperArm' + S][0], O['clav' + S][1] + O['upperArm' + S][1], 0).applyQuaternion(QCH);
    const shx = cx + E1.x, shy = cy + E1.y, shz = cz + E1.z;
    let tx, ty, tz;
    if (T.handOn[i]) { tx = T.hand[i].x * inv; ty = T.hand[i].y * inv; tz = T.hand[i].z * inv; }
    else { const r = (bd.upper + bd.fore) * 0.82; tx = shx + rxv * sgn * 0.05; ty = shy - r; tz = shz + fz * 0.05 - 0.02; }
    const g = bd.hand * 0.5, pk = T.poleK || 0;
    let pdx = -fx * 0.6 + rxv * sgn * elbowOut, pdy = -0.6, pdz = -fz * 0.6 + rzv * sgn * elbowOut;
    if (pk > 0) { // S1: the elbow bends towards the chest frame's down, back and out (a leaned torso then never throws the elbow up beside the head), blended with the world pole by poleK
      E1.set(sgn * elbowOut, -0.6, 0.6).applyQuaternion(QCH);
      pdx += (E1.x - pdx) * pk; pdy += (E1.y - pdy) * pk; pdz += (E1.z - pdz) * pk;
    }
    // the grip point is the end of a forearm lengthened by half a mitten: solve to it exactly, the wrist is where the forearm itself ends
    solveTwoBone(shx, shy, shz, tx, ty, tz, pdx, pdy, pdz, bd.upper, bd.fore + g, STRETCH, S2);
    if (T.handOn[i]) worst = Math.max(worst, S2.err);
    frameQuat(QA, shx - S2.mx, shy - S2.my, shz - S2.mz, S2.px, S2.py, S2.pz);
    frameQuat(QB, S2.mx - S2.ex, S2.my - S2.ey, S2.mz - S2.ez, S2.px, S2.py, S2.pz);
    B['clav' + S].quaternion.identity(); B['clav' + S].position.set(O['clav' + S][0], O['clav' + S][1], 0);
    ua.position.set(O['upperArm' + S][0], O['upperArm' + S][1], 0); setLocal(ua, QCH, QA);
    fa.position.set(0, -bd.upper * S2.k, 0); setLocal(fa, QA, QB);
    hand.position.set(0, -bd.fore * S2.k, 0); setLocal(hand, QB, QB); // the mitten follows the forearm
  }
  // ---- legs: hip joints from the pelvis frame; the ankle sits one ankle height above the foot anchor
  for (let i = 0; i < 2; i++) {
    const S = i ? 'R' : 'L', th = B['thigh' + S], sh = B['shin' + S], ft = B['foot' + S];
    E1.set(O['thigh' + S][0], 0, 0).applyQuaternion(QP);
    const hx = px + E1.x, hy = py, hz = pz + E1.z;
    const tx = T.foot[i].x * inv, ty = T.foot[i].y * inv + bd.ankle, tz = T.foot[i].z * inv;
    // the pole: from the middle of hip -> ankle to the knee anchor (forward and up when no anchor)
    let pdx, pdy, pdz;
    if (T.kneeOn[i]) { pdx = T.knee[i].x * inv - (hx + tx) / 2; pdy = T.knee[i].y * inv - (hy + ty) / 2; pdz = T.knee[i].z * inv - (hz + tz) / 2; } else { pdx = fx; pdy = 0.3; pdz = fz; }
    solveTwoBone(hx, hy, hz, tx, ty, tz, pdx, pdy, pdz, bd.thigh, bd.shin, STRETCH, S1);
    worst = Math.max(worst, S1.err);
    frameQuat(QA, hx - S1.mx, hy - S1.my, hz - S1.mz, -S1.px, -S1.py, -S1.pz); // the knee points along the pole, local +Z points back: the opposite
    frameQuat(QB, S1.mx - S1.ex, S1.my - S1.ey, S1.mz - S1.ez, -S1.px, -S1.py, -S1.pz);
    th.position.set(O['thigh' + S][0], 0, 0); setLocal(th, QP, QA);
    sh.position.set(0, -bd.thigh * S1.k, 0); setLocal(sh, QA, QB);
    ft.position.set(0, -bd.shin * S1.k, 0);
    frameQuat(QC, 0, 1, 0, -Math.sin(yaw + (T.footYaw || 0)), 0, Math.cos(yaw + (T.footYaw || 0))); setLocal(ft, QB, QC);
  }
  return worst;
}

/** A fresh smoothing state for a figure. */
export function newIkState() { return { lookYaw: 0, lookPitch: 0, pony: 0, ponyV: 0 }; }
