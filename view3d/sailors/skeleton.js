// KØS SEJL 3D - sailors/skeleton.js: the 19 bones, the three builds (design spec 8.3) and the rest pose. Pure data except createSkeleton (three).
// Boat-local frame: -Z is forward (the bow), +X is the figure's right (starboard), +Y up. The rest pose is standing, arms along the sides, facing -Z, feet on y = 0.
// Bone origins are the joints: the pelvis is at the hip, the spine just above it, the chest in the middle of the torso, the neck at the shoulder line, the head at the skull base.
// A sixth hair style (the ponytail) adds one extra bone `pony` (child of head); every figure has the 19 named bones and only long hair has the 20th.
import * as THREE from '../vendor/three.module.min.js';

export const BONES = ['pelvis', 'spine', 'chest', 'neck', 'head', 'clavL', 'clavR', 'upperArmL', 'upperArmR', 'foreArmL', 'foreArmR', 'handL', 'handR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR'];
export const PONY = 19; // index of the optional ponytail bone
export const BI = {}; BONES.forEach((n, i) => { BI[n] = i; }); BI.pony = PONY;
export const PARENT = {
  pelvis: null, spine: 'pelvis', chest: 'spine', neck: 'chest', head: 'neck', clavL: 'chest', clavR: 'chest', upperArmL: 'clavL', upperArmR: 'clavR', foreArmL: 'upperArmL', foreArmR: 'upperArmR',
  handL: 'foreArmL', handR: 'foreArmR', thighL: 'pelvis', thighR: 'pelvis', shinL: 'thighL', shinR: 'thighR', footL: 'shinL', footR: 'shinR', pony: 'head',
};

/** Design table 8.3 (metres). sw = shoulder half-width. ankle = the height of the ankle bone above the sole (derived from the table height). */
export const BUILDS = {
  kid: { id: 'kid', H: 1.30, head: 0.20, neck: 0.05, torso: 0.40, upper: 0.20, fore: 0.17, hand: 0.09, thigh: 0.28, shin: 0.27, sw: 0.13, ankle: 0.05 },
  youth: { id: 'youth', H: 1.55, head: 0.22, neck: 0.06, torso: 0.47, upper: 0.26, fore: 0.22, hand: 0.10, thigh: 0.38, shin: 0.37, sw: 0.17, ankle: 0.06 },
  adult: { id: 'adult', H: 1.75, head: 0.23, neck: 0.07, torso: 0.53, upper: 0.30, fore: 0.25, hand: 0.10, thigh: 0.43, shin: 0.42, sw: 0.20, ankle: 0.07 },
};
// the standing height the proportions really add up to: legs + ankle + torso + neck + head (the design table's H is the nominal height; the figure is scaled to its anchor height from this)
for (const b of Object.values(BUILDS)) b.Hreal = b.thigh + b.shin + b.ankle + b.torso + b.neck + b.head;

/** The spine splits the torso at 0.2 / 0.5 of its length (spine joint, chest joint); the neck bone is at the shoulder line. */
export const SPINE_AT = 0.2, CHEST_AT = 0.5;

/** The local rest offset of every bone from its parent, for a build: { bone: [x, y, z] }. Left is -X, right +X (the figure faces -Z). */
export function offsets(bd) {
  const T = bd.torso, hw = bd.sw, o = {};
  o.pelvis = [0, bd.thigh + bd.shin + bd.ankle, 0];
  o.spine = [0, SPINE_AT * T, 0];
  o.chest = [0, (CHEST_AT - SPINE_AT) * T, 0];
  o.neck = [0, (1 - CHEST_AT) * T, 0];
  o.head = [0, bd.neck, 0];
  for (const [s, sx] of [['L', -1], ['R', 1]]) {
    o['clav' + s] = [sx * hw * 0.35, (1 - CHEST_AT) * T * 0.9, 0];
    o['upperArm' + s] = [sx * hw * 0.65, (1 - CHEST_AT) * T * 0.1 - 0.02 * bd.torso, 0];
    o['foreArm' + s] = [0, -bd.upper, 0];
    o['hand' + s] = [0, -bd.fore, 0];
    o['thigh' + s] = [sx * hw * 0.45, 0, 0];
    o['shin' + s] = [0, -bd.thigh, 0];
    o['foot' + s] = [0, -bd.shin, 0];
  }
  o.pony = [0, bd.head * 0.62, bd.head * 0.36];
  return o;
}

/** Absolute rest positions of every bone origin (pelvis at its standing height above the feet). */
export function restWorld(bd) {
  const o = offsets(bd), w = {};
  for (const n of [...BONES, 'pony']) {
    const p = PARENT[n], q = p ? w[p] : [0, 0, 0];
    w[n] = [q[0] + o[n][0], q[1] + o[n][1], q[2] + o[n][2]];
  }
  return w;
}

/** The bones of one figure and its THREE.Skeleton (bind pose = the rest pose). pony: add the ponytail bone. The root is the pelvis; add it to the figure's group (and the mesh to the same group). */
export function createSkeleton(bd, pony) {
  const o = offsets(bd), bones = {}, list = [];
  for (const n of BONES) { const b = new THREE.Bone(); b.name = n; b.position.fromArray(o[n]); bones[n] = b; list.push(b); }
  if (pony) { const b = new THREE.Bone(); b.name = 'pony'; b.position.fromArray(o.pony); bones.pony = b; list.push(b); }
  for (const n of list.map(b => b.name)) if (PARENT[n]) bones[PARENT[n]].add(bones[n]);
  bones.pelvis.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(list);
  return { root: bones.pelvis, bones, list, skeleton, build: bd, off: o };
}
