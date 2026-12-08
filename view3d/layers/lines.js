// KØS SEJL 3D - layers/lines.js: the `lines` layer (modes spec 3.2 / 7.2): lines on the water that a mode lays (sail time trial, school; later nav gates).
//   element { a: {x, y}, b: {x, y}, kind: 'start'|'finish'|'path'|'gate' }   live: the mode moves a and b (the easy-assist `path` runs from the boat to its target every tick)
//   or  { pts: [{x, y}, ...], kind }   a polyline instead of a straight line (the school's figure-of-eight guide)
// Drawn the way a race draws its lines: a floating rope of tiny buoys (a thin plane would fight the water shader). start = orange, finish = blue, gate = white with a
// small buoy at each end, path = the easy-assist ghost route, a dotted line of bigger pale floats. A change of `kind` (start -> finish when the last mark is rounded) recolours at once.
import * as THREE from '../vendor/three.module.min.js';
import { buoyBody } from '../marks3d.js';
import { syncList } from './host.js';
import { makeKit, removeFrom } from './common.js';

const COLOR = { start: 0xffa24a, finish: 0x4a9bff, gate: 0xffffff, path: 0xfff1a8 };
const CAP = 160;         // floats per line at most (the spacing grows past 3 m x CAP)

export function create(_THREE, ctx) {
  const kit = makeKit(THREE), group = new THREE.Group();
  group.name = 'layer:lines';
  ctx.scene.add(group);
  const state = { wm: new WeakMap(), live: [], gen: 0 };
  const matOf = kind => kit.mat('line:' + kind, () => new THREE.MeshBasicMaterial({ color: COLOR[kind] != null ? COLOR[kind] : COLOR.start }));
  const geoOf = kind => kit.geo(kind === 'path' ? 'dot.big' : 'dot', () => new THREE.SphereGeometry(kind === 'path' ? 0.18 : 0.1, 6, 4));
  const m4 = new THREE.Matrix4();

  function make(el) {
    const kind = el.kind || 'start';
    const mesh = new THREE.InstancedMesh(geoOf(kind), matOf(kind), CAP + 1);
    mesh.frustumCulled = false; mesh.count = 0;
    group.add(mesh);
    const o = { el, kind, mesh, ends: null, n: 0 };
    if (kind === 'gate') { o.ends = [buoyBody(0xff6a13, 0.7), buoyBody(0xff6a13, 0.7)]; for (const e of o.ends) group.add(e); }
    return o;
  }
  const drop = o => { removeFrom(o.mesh); o.mesh.dispose(); if (o.ends) for (const e of o.ends) { removeFrom(e); e.traverse(m => { if (m.geometry) m.geometry.dispose(); if (m.material) m.material.dispose(); }); } };

  function place(o, x, z, i, waves, t) { m4.setPosition(x, waves.height(x, z, t) + 0.02, z); o.mesh.setMatrixAt(i, m4); }

  return {
    group, kit,
    update(layer, t, dt, waves) {
      const list = layer.list || [];
      for (const o of state.live) {
        const k = o.el.kind || 'start';
        if (k === o.kind) continue;
        if (k === 'gate' || o.kind === 'gate' || k === 'path' || o.kind === 'path') { drop(o); state.wm.delete(o.el); o.gen = -1; } // a different shape of line: rebuild
        else { o.kind = k; o.mesh.material = matOf(k); }
      }
      syncList(list, state, make, drop);
      for (const o of state.live) {
        const el = o.el;
        let n;
        if (el.pts && el.pts.length > 1) { // polyline: floats at equal arc length
          const pts = el.pts; let len = 0;
          for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
          n = Math.max(2, Math.min(CAP, Math.round(len / 3)));
          const step = len / n; let seg = 1, segStart = 0, segLen = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
          for (let i = 0; i < n; i++) {
            const d = i * step;
            while (seg < pts.length - 1 && d > segStart + segLen) { segStart += segLen; seg++; segLen = Math.hypot(pts[seg].x - pts[seg - 1].x, pts[seg].y - pts[seg - 1].y); }
            const k = segLen > 0 ? Math.min(1, (d - segStart) / segLen) : 0, p0 = pts[seg - 1], p1 = pts[seg];
            place(o, p0.x + (p1.x - p0.x) * k, p0.y + (p1.y - p0.y) * k, i, waves, t);
          }
          o.mesh.count = n;
        } else if (el.pts) { // a polyline that has no segment yet (rowschool's replay trail in its first quarter second): nothing to draw, not an error
          o.mesh.count = 0; o.n = 0; continue;
        } else {
          const a = el.a, b = el.b;
          n = Math.max(2, Math.min(CAP, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 3)));
          for (let i = 0; i <= n; i++) { const k = i / n; place(o, a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, i, waves, t); }
          o.mesh.count = n + 1;
          if (o.ends) { const [e0, e1] = o.ends; e0.position.set(a.x, waves.height(a.x, a.y, t) - 0.3, a.y); e1.position.set(b.x, waves.height(b.x, b.y, t) - 0.3, b.y); }
        }
        o.n = o.mesh.count;
        o.mesh.instanceMatrix.needsUpdate = true;
      }
    },
    get count() { return state.live.length; },
    get live() { return state.live; },
    dispose() { for (const o of state.live) drop(o); state.live.length = 0; removeFrom(group); kit.dispose(); },
  };
}
