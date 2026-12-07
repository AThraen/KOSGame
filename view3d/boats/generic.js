// KØS SEJL 3D - boats/generic.js: a parametric stand-in for any class that has no model of its own (spec 9).
// Hull from the KOS.Boats class dims (length, beam, hull colour), one mast and one triangular sail that follows the boom.
// Reachable only while a class file is loading (registry.make asks for the lazy class and returns this stand-in): every sailing class has its own model since M3. A new class is boats/<id>.js + declare() + the static MODELS list.
import * as THREE from '../vendor/three.module.min.js';
import { hullPose } from '../rig.js';

export const dims = { length: 4, beam: 1.5 };

/** build(THREE, opts) -> BoatView. opts.boat is the physics boat (cls.length, cls.beam, colors.hull). */
export function build(_THREE, opts) {
  opts = opts || {};
  const b0 = opts.boat || {}, cls = b0.cls || {};
  const len = cls.length || 4, beam = cls.beam || 1.5;
  const root = new THREE.Group();
  const sh = new THREE.Shape(), hl = len / 2, hb = beam / 2;
  sh.moveTo(0, -hl); sh.quadraticCurveTo(hb * 1.05, -hl * 0.45, hb, hl * 0.55); sh.lineTo(hb * 0.8, hl); sh.lineTo(-hb * 0.8, hl); sh.lineTo(-hb, hl * 0.55); sh.quadraticCurveTo(-hb * 1.05, -hl * 0.45, 0, -hl);
  const hg = new THREE.ExtrudeGeometry(sh, { depth: 0.4, bevelEnabled: false });
  hg.rotateX(Math.PI / 2); hg.translate(0, 0.3, 0);
  const hullMat = new THREE.MeshStandardMaterial({ color: (b0.colors && b0.colors.hull) || '#ffffff', roughness: 0.5 });
  root.add(new THREE.Mesh(hg, hullMat));
  const mastH = Math.max(3, len * 1.3), mz = -len * 0.18;
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.03, mastH, 6), new THREE.MeshBasicMaterial({ color: 0xd9dde0 }));
  mast.position.set(0, mastH / 2 + 0.3, mz); root.add(mast);
  const pivot = new THREE.Group(); pivot.position.set(0, 0.6, mz); root.add(pivot);
  const tri = new THREE.Shape(); tri.moveTo(0, 0); tri.lineTo(0, mastH - 0.5); tri.lineTo(len * 0.5, 0.05); tri.closePath();
  const sg = new THREE.ShapeGeometry(tri); sg.rotateY(-Math.PI / 2); // luff on the mast, leech towards the stern (+z)
  const sailMat = new THREE.MeshBasicMaterial({ color: (b0.colors && b0.colors.sail) || '#fff6e6', side: THREE.DoubleSide });
  pivot.add(new THREE.Mesh(sg, sailMat));
  const head = new THREE.Vector3(0, 1.0, len * 0.2);
  const view = {
    root, pose: null, head, tiller: new THREE.Object3D(), isPlayer: !!opts.isPlayer, ghost: false,
    setHull(c) { hullMat.color.set(c); },
    setSailNo() { /* the generic model carries no number */ },
    setGhost(on) { view.ghost = on; hullMat.transparent = sailMat.transparent = on; hullMat.opacity = sailMat.opacity = on ? 0.5 : 1; },
    update(b, dt, ctx) { hullPose(ctx.waves, b, view, dt, ctx.t); pivot.rotation.y = b.boom || 0; },
    dispose() {
      root.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
      if (root.parent) root.parent.remove(root);
    },
  };
  return view;
}
