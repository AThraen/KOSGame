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
/** Hull, a thin mast, a boom and the sails (the main; a jib when spec.hasJib; a four-point sprit sail when spec.sprit) for far AI boats. The lit hull has a pointed bow and a freeboard and keeps the full model's hull colour, so nothing pops at the switch. About 40 triangles (38 to 39 in the node test).
 * spec = { L, B, color, sailH, sailLen, mastZ, hullH, hasJib, sprit }. userData.pivot rotates with the boom; userData.setBoom(angle) turns the main and swings the jib's clew a smaller angle the same way (the boats call it every frame). */
export function lowModel(spec) {
  const g = new THREE.Group(), hh = spec.hullH || 0.3, y0 = hh + 0.05, H = spec.sailH, SL = spec.sailLen;
  const hull = new THREE.Mesh(lowHull(spec.B, spec.L, hh), new THREE.MeshLambertMaterial({ color: spec.color, flatShading: true, side: THREE.DoubleSide }));
  hull.position.y = -0.05; g.add(hull);
  const mast = new THREE.Mesh(new THREE.BoxGeometry(0.05, H, 0.05), new THREE.MeshLambertMaterial({ color: 0xb9bec4 }));
  mast.position.set(0, H / 2, spec.mastZ); g.add(mast);
  // a sprit sail (Optimist): tack, the luff up the mast, the peak at the sprit end, the clew (two triangles); a Bermuda triangle otherwise
  const sg = new THREE.BufferGeometry();
  sg.setAttribute('position', new THREE.Float32BufferAttribute(spec.sprit ? [0, y0, 0, 0, H * 0.88, 0, 0, H, SL * 0.5, 0, y0, 0, 0, H, SL * 0.5, 0, y0, SL] : [0, y0, 0, 0, H, 0, 0, y0, SL], 3));
  sg.computeVertexNormals();
  const sailMat = new THREE.MeshLambertMaterial({ color: 0xf2f2ea, side: THREE.DoubleSide, emissive: 0x6a6a64 });
  const pivot = new THREE.Group(); pivot.position.set(0, 0, spec.mastZ);
  pivot.add(new THREE.Mesh(sg, sailMat));
  const boom = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.04, SL), new THREE.MeshLambertMaterial({ color: 0xb9bec4 }));
  boom.position.set(0, y0, SL / 2); pivot.add(boom);
  g.add(pivot);
  g.userData.pivot = pivot;
  let jpos = null, foot = 0;
  if (spec.hasJib) { // forestay from the bow (z = -L/2) to 0.78 of the mast, the foot back to just ahead of the mast
    const bz = -spec.L / 2, cz = spec.mastZ - 0.1; foot = cz - bz;
    const jg = new THREE.BufferGeometry(); jpos = new THREE.BufferAttribute(new Float32Array([0, y0, bz, 0, H * 0.78, spec.mastZ, 0, y0, cz]), 3); jg.setAttribute('position', jpos); jg.computeVertexNormals();
    g.add(new THREE.Mesh(jg, sailMat));
  }
  g.userData.setBoom = ang => {
    pivot.rotation.y = ang || 0;
    if (jpos) { jpos.setX(2, Math.sin((ang || 0) * 0.4) * foot); jpos.needsUpdate = true; }
  };
  return g;
}
