// KØS SEJL 3D - layers/fixed.js: the `fixed` layer (modes spec 3.2): things that do not move with a boat.
//   element { x, y, z?, kind: 'pole'|'bollard'|'cleat'|'mooringBuoy'|'fender', heading?, color? }   game metres; z = height (pole: height of the top above the water, default 1.6;
//   bollard and cleat: the quay height they stand on, default 0.9; fender: height of its centre above the water, default 0.3), heading in radians (cleat bar, fender lean)
// Poles are black-capped mooring piles, bollards and cleats dark iron / aluminium, a mooring buoy bobs on the waves with an eye and a chain, a fender hangs vertically.
// Geometry and materials are shared per layer instance; an element that leaves the list loses its group at once and dispose() frees everything.
import * as THREE from '../vendor/three.module.min.js';
import { syncList } from './host.js';
import { makeKit, removeFrom } from './common.js';

export function create(_THREE, ctx) {
  const kit = makeKit(THREE), group = new THREE.Group();
  group.name = 'layer:fixed';
  ctx.scene.add(group);
  const state = { wm: new WeakMap(), live: [], gen: 0 };
  const G = {
    cyl: kit.geo('f.cyl', () => new THREE.CylinderGeometry(0.5, 0.5, 1, 12)),
    box: kit.geo('f.box', () => new THREE.BoxGeometry(1, 1, 1)),
    ball: kit.geo('f.ball', () => new THREE.SphereGeometry(0.5, 14, 10)),
    eye: kit.geo('f.eye', () => new THREE.TorusGeometry(0.08, 0.018, 6, 12)),
    cap: kit.geo('f.fender', () => new THREE.CapsuleGeometry(0.5, 1, 4, 10)),
  };
  const part = (parent, geo, mat, sx, sy, sz, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.scale.set(sx, sy, sz); m.position.set(x, y, z); parent.add(m); return m; };

  function build(el) {
    const g = new THREE.Group(), kind = el.kind;
    let onWave = false;
    if (kind === 'pole') {
      const top = el.z != null ? el.z : 1.6, bottom = -2.2, wood = kit.std(0x5b4b3c, 0.9), black = kit.std(0x15171a, 0.6);
      part(g, G.cyl, wood, 0.24, top - bottom, 0.24, 0, (top + bottom) / 2, 0);
      part(g, G.cyl, black, 0.3, 0.12, 0.3, 0, top + 0.02, 0); // the black cap
      part(g, G.cyl, kit.std(0xd8d8d0, 0.6), 0.25, 0.05, 0.25, 0, top - 0.25, 0); // a pale band under it
    } else if (kind === 'bollard') {
      const iron = kit.std(0x2b2e33, 0.5, { metalness: 0.4 }), y0 = el.z != null ? el.z : 0.9;
      part(g, G.cyl, iron, 0.26, 0.05, 0.26, 0, y0 + 0.025, 0);
      part(g, G.cyl, iron, 0.2, 0.3, 0.2, 0, y0 + 0.2, 0);
      part(g, G.cyl, iron, 0.28, 0.07, 0.28, 0, y0 + 0.38, 0);
    } else if (kind === 'cleat') {
      const alu = kit.std(0xb9bdc2, 0.35, { metalness: 0.7 }), y0 = el.z != null ? el.z : 0.9;
      part(g, G.box, alu, 0.1, 0.05, 0.09, 0, y0 + 0.025, 0);
      part(g, G.box, alu, 0.32, 0.035, 0.065, 0, y0 + 0.07, 0);
      part(g, G.box, alu, 0.06, 0.06, 0.065, -0.15, y0 + 0.1, 0);
      part(g, G.box, alu, 0.06, 0.06, 0.065, 0.15, y0 + 0.1, 0);
    } else if (kind === 'mooringBuoy') {
      onWave = true;
      part(g, G.ball, kit.std(el.color == null ? 0xff6a1a : el.color, 0.5), 0.7, 0.7, 0.7, 0, 0.12, 0);
      part(g, G.cyl, kit.std(0xf2f2ea, 0.5), 0.71, 0.1, 0.71, 0, 0.12, 0);
      const eye = new THREE.Mesh(G.eye, kit.std(0xb9bdc2, 0.35, { metalness: 0.7 })); eye.position.set(0, 0.5, 0); eye.rotation.x = Math.PI / 2 - 0.4; g.add(eye);
      part(g, G.cyl, kit.std(0x2b2e33, 0.8), 0.03, 3, 0.03, 0, -1.4, 0); // the chain down
    } else if (kind === 'fender') {
      const c = kit.std(el.color == null ? 0xf2f4f6 : el.color, 0.55), z = el.z != null ? el.z : 0.3;
      part(g, G.cap, c, 0.24, 0.5, 0.24, 0, z, 0);
      part(g, G.cyl, kit.std(0x3b5c9a, 0.6), 0.025, 0.2, 0.025, 0, z + 0.36, 0); // the lanyard
    } else throw new Error('fixed layer: unknown kind ' + kind);
    group.add(g);
    return { el, g, kind, onWave };
  }
  const drop = o => removeFrom(o.g);
  return {
    group, kit,
    update(layer, t, dt, waves) {
      const list = layer.list || [];
      for (const o of state.live) if (o.el.kind !== o.kind) { drop(o); state.wm.delete(o.el); o.gen = -1; }
      syncList(list, state, el => { try { return build(el); } catch (e) { if (typeof console !== 'undefined' && globalThis.__KOS_V3D_TEST) console.warn('[view3d] ' + e.message); return { el, g: new THREE.Group(), kind: el.kind, onWave: false }; } }, drop);
      for (const o of state.live) {
        const el = o.el, g = o.g;
        g.position.set(el.x, o.onWave ? waves.height(el.x, el.y, t) : 0, el.y);
        g.rotation.y = -(el.heading || 0);
        if (o.onWave) { g.rotation.x = Math.sin(t * 1.3 + el.x) * 0.06; g.rotation.z = Math.cos(t * 1.1 + el.y) * 0.06; }
      }
    },
    get count() { return state.live.length; },
    get live() { return state.live; },
    dispose() { for (const o of state.live) drop(o); state.live.length = 0; removeFrom(group); kit.dispose(); },
  };
}
