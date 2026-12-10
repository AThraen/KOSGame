// KØS SEJL 3D - boats/lowmodel.js: the low model of far AI boats and of every AI boat at the low preset (shared by kit.js and opti.js; its own file so an Optimist-only session does not load kit.js).
import * as THREE from '../vendor/three.module.min.js';

/** The hull of the low model: a five-point deck outline (a pointed bow at -z, a square stern) over a bottom 0.7 times as wide, flat shaded (lit, with a visible freeboard). 30 triangles at most. */
function lowHull(B, L, h) {
  const hb = B * 0.44, k = 0.7, zs = L / 2, zb = -L / 2, zk = -L * 0.15;
  const top = [[-hb, zs], [hb, zs], [hb, zk], [0, zb], [-hb, zk]], bot = top.map(p => [p[0] * k, p[1] * (p[1] < 0 ? 0.92 : 1)]);
  const pos = [], tri = (a, b, c) => pos.push(...a, ...b, ...c), P = (p, y) => [p[0], y, p[1]];
  for (let n = 1; n < 4; n++) tri(P(top[0], h), P(top[n + 1], h), P(top[n], h)); // deck (faces up)
  for (let n = 0; n < 5; n++) { const m = (n + 1) % 5; tri(P(top[n], h), P(top[m], h), P(bot[m], 0)); tri(P(top[n], h), P(bot[m], 0), P(bot[n], 0)); } // the sides
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.computeVertexNormals();
  return g;
}
/** A hull colour for a far boat: the same muted club palette as the parked dinghies (saturation capped, lightness kept off the extremes) so a distant boat is not a neon block. */
const lowCol = new THREE.Color(), lowHSL = {};
function mutedHull(c) { lowCol.set(c); lowCol.getHSL(lowHSL); return new THREE.Color().setHSL(lowHSL.h, Math.min(lowHSL.s, 0.5) * 0.85, Math.min(0.72, Math.max(0.3, lowHSL.l))); }
/** Hull, a thin mast and one sail triangle for far AI boats (the lit hull has a pointed bow and a freeboard): about 50 triangles. spec = { L, B, color, sailH, sailLen, mastZ, hullH }. userData.pivot rotates with the boom. */
export function lowModel(spec) {
  const g = new THREE.Group(), hh = spec.hullH || 0.3;
  const hull = new THREE.Mesh(lowHull(spec.B, spec.L, hh), new THREE.MeshLambertMaterial({ color: mutedHull(spec.color), flatShading: true, side: THREE.DoubleSide }));
  hull.position.y = -0.05; g.add(hull);
  const mast = new THREE.Mesh(new THREE.BoxGeometry(0.05, spec.sailH, 0.05), new THREE.MeshLambertMaterial({ color: 0xb9bec4 }));
  mast.position.set(0, spec.sailH / 2, spec.mastZ); g.add(mast);
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute([0, 0.7, 0, 0, spec.sailH, 0, 0, 0.7, spec.sailLen], 3));
  sg.computeVertexNormals();
  const pivot = new THREE.Group(); pivot.position.set(0, 0, spec.mastZ);
  pivot.add(new THREE.Mesh(sg, new THREE.MeshLambertMaterial({ color: 0xf2f2ea, side: THREE.DoubleSide, emissive: 0x6a6a64 })));
  g.add(pivot);
  g.userData.pivot = pivot;
  return g;
}
