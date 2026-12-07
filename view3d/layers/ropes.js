// KØS SEJL 3D - layers/ropes.js: the `ropes` layer (modes spec 3.2): a sagging line between two points: dock lines, the thrown line, later the RIB's towline.
//   element { a: {x, y, z?}, b: {x, y, z?}, slack, mid?: {x, y}, tension?, color?, coil? }   live: the mode moves a, b and slack every tick (game metres; z = height above the water, default 0.5)
//   slack   the sag in metres: a quadratic curve whose control point sits `slack` below the middle of the chord (the same formula the 2D code draws with: a control offset
//           from the midpoint, so the lowest point is slack / 2 below the chord). Negative slack arches up (a line thrown through the air).
//   mid     optional: the control point in the water plane (the 2D code's sideways bulge: the RIB's slack towline curves on the water); default the middle of the chord.
//   tension 0..1 optional: warms the colour from rope-cream towards a straining red-brown (the RIB's tow). color: number, overrides the cream.
//   coil    optional: a small coil of rope at b (the end of a thrown line), the value is its radius in metres.
// One ribbon of rope per element: a tube of 8 segments and 4 sides rewritten in place whenever an end or the slack moves. Keyed by element identity (host.syncList).
import * as THREE from '../vendor/three.module.min.js';
import { syncList } from './host.js';
import { removeFrom } from './common.js';

const SEG = 8, SIDES = 4, R = 0.03, CREAM = 0xf2e3b8, STRAIN = 0x9a4a2e;
const up = new THREE.Vector3(0, 1, 0);

/** The points of the rope: SEG + 1 samples of the quadratic curve from a to b with the control point `slack` below the middle. out = Float32Array(3 * (SEG + 1)) (x, y up, z = game y). */
export function ropePoints(out, ax, ay, az, bx, by, bz, slack, mx, my) {
  const cx = mx != null ? mx : (ax + bx) / 2, cy = my != null ? my : (ay + by) / 2, cz = (az + bz) / 2 - slack;
  for (let i = 0; i <= SEG; i++) {
    const t = i / SEG, u = 1 - t, w0 = u * u, w1 = 2 * u * t, w2 = t * t;
    out[i * 3] = w0 * ax + w1 * cx + w2 * bx;
    out[i * 3 + 1] = w0 * az + w1 * cz + w2 * bz;
    out[i * 3 + 2] = w0 * ay + w1 * cy + w2 * by;
  }
  return out;
}

export function create(_THREE, ctx) {
  const group = new THREE.Group();
  group.name = 'layer:ropes';
  ctx.scene.add(group);
  const state = { wm: new WeakMap(), live: [], gen: 0 };
  const idx = [];
  for (let i = 0; i < SEG; i++) for (let k = 0; k < SIDES; k++) { const a = i * SIDES + k, b = i * SIDES + (k + 1) % SIDES, c = a + SIDES, d = b + SIDES; idx.push(a, c, b, b, c, d); }
  const coilGeo = new THREE.TorusGeometry(1, 0.1, 5, 12);
  const pts = new Float32Array(3 * (SEG + 1));
  const T = new THREE.Vector3(), S = new THREE.Vector3(), U = new THREE.Vector3();
  const colA = new THREE.Color(CREAM), colB = new THREE.Color(STRAIN);

  function make(el) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((SEG + 1) * SIDES * 3), 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array((SEG + 1) * SIDES * 3), 3));
    geo.setIndex(idx);
    const mat = new THREE.MeshStandardMaterial({ color: CREAM, roughness: 0.9, side: THREE.DoubleSide });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.frustumCulled = false; mesh.name = 'rope';
    const coil = new THREE.Mesh(coilGeo, mat); coil.rotation.x = Math.PI / 2; coil.visible = false; coil.name = 'coil';
    mesh.add(coil);
    group.add(mesh);
    return { el, mesh, geo, mat, coil, last: null, col: -1 };
  }
  const drop = o => { removeFrom(o.mesh); o.geo.dispose(); o.mat.dispose(); };

  function rebuild(o, a, b, az, bz, slack, m) {
    ropePoints(pts, a.x, a.y, az, b.x, b.y, bz, slack, m ? m.x : null, m ? m.y : null);
    const pos = o.geo.attributes.position;
    for (let i = 0; i <= SEG; i++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(SEG, i + 1);
      T.set(pts[i1 * 3] - pts[i0 * 3], pts[i1 * 3 + 1] - pts[i0 * 3 + 1], pts[i1 * 3 + 2] - pts[i0 * 3 + 2]).normalize();
      S.crossVectors(T, up); if (S.lengthSq() < 1e-6) S.set(1, 0, 0); else S.normalize();
      U.crossVectors(S, T);
      for (let k = 0; k < SIDES; k++) {
        const ang = k / SIDES * Math.PI * 2 + Math.PI / 4, cs = Math.cos(ang) * R, sn = Math.sin(ang) * R;
        pos.setXYZ(i * SIDES + k, pts[i * 3] + S.x * cs + U.x * sn, pts[i * 3 + 1] + S.y * cs + U.y * sn, pts[i * 3 + 2] + S.z * cs + U.z * sn);
      }
    }
    pos.needsUpdate = true;
    o.geo.computeVertexNormals();
  }

  return {
    group,
    update(layer, t, dt, waves) {
      const list = layer.list || [];
      syncList(list, state, make, drop);
      for (const o of state.live) {
        const el = o.el, a = el.a, b = el.b, az = a.z != null ? a.z : 0.5, bz = b.z != null ? b.z : 0.5, sl = el.slack || 0;
        const l = o.last, m = el.mid || null, mx = m ? m.x : -1e30, my = m ? m.y : -1e30;
        if (!l || l[0] !== a.x || l[1] !== a.y || l[2] !== az || l[3] !== b.x || l[4] !== b.y || l[5] !== bz || l[6] !== sl || l[7] !== mx || l[8] !== my) {
          rebuild(o, a, b, az, bz, sl, m);
          if (!l) o.last = [0, 0, 0, 0, 0, 0, 0, 0, 0];
          const L = o.last; L[0] = a.x; L[1] = a.y; L[2] = az; L[3] = b.x; L[4] = b.y; L[5] = bz; L[6] = sl; L[7] = mx; L[8] = my;
        }
        const col = el.color != null ? el.color : -2 - Math.round((el.tension || 0) * 20);
        if (col !== o.col) { o.col = col; if (el.color != null) o.mat.color.set(el.color); else o.mat.color.copy(colA).lerp(colB, Math.max(0, Math.min(1, el.tension || 0))); }
        const c = el.coil || 0;
        o.coil.visible = c > 0;
        if (c > 0) { o.coil.scale.setScalar(c); o.coil.position.set(b.x, bz, b.y); o.coil.position.sub(o.mesh.position); }
      }
    },
    get count() { return state.live.length; },
    get live() { return state.live; },
    dispose() { for (const o of state.live) drop(o); state.live.length = 0; removeFrom(group); coilGeo.dispose(); },
  };
}
