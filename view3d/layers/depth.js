// KØS SEJL 3D - layers/depth.js: the `depth` layer (modes spec 3.2 / 9.6): shoals and rocks of the nav mode.
//   list = the mode's S.shoals [{ poly: [[x, y], ...], d, sand?, rocks?, reef? }]   live objects, game metres
//   opts = { rocks: [{ x, y, r, ph, rot }], hidden: () => bool }
//     rocks   the rock points the 2D world overlay draws (nav.js rockPoints(shoal, si), guarded by tools/fixtures/nav-rocks-golden.json); the layer never makes up rocks of its own
//     hidden  true hides shoals AND rocks (nav depth on Pro: the shoals are invisible in the water, the chart and the sounder are the lesson)
// A shoal is a sand (sand: true) or green-grey (rock shoals) decal just above the surface that follows the waves vertex by vertex: the triangulated polygon is subdivided until no edge is longer than
// EDGE metres, because a decal only follows the water at its vertices. The opaque water would hide anything laid under it. A shallower shoal (small d) is more opaque. The venue copy in the feed already
// carries the shoals for the physics and for the water tint (ocean.js reads the depth under the player), so a shoal that grounds the keel also turns the water pale.
// Rocks: one InstancedMesh of squashed rocks (the 2D colours #7c7366 and #a69c8c are the paper, here a lit grey-brown) standing a little out of the water, and a pale foam ring each that breathes with its phase.
import * as THREE from '../vendor/three.module.min.js';
import { syncList } from './host.js';
import { removeFrom } from './common.js';

const LIFT = 0.12, EDGE = 9, MAXV = 2600;
const SAND = 0xe4d29c, ROCKSHOAL = 0x86b6a2;

/** Subdivides the triangles (flat xz pairs + index list) until every edge is <= edge; returns { xz, idx }. Pure. */
export function subdivide(xz, idx, edge, maxVerts) {
  let pos = xz.slice(), tri = idx.slice();
  for (let pass = 0; pass < 6; pass++) {
    let longest = 0;
    for (let i = 0; i < tri.length; i += 3) for (let k = 0; k < 3; k++) { const a = tri[i + k], b = tri[i + (k + 1) % 3]; longest = Math.max(longest, Math.hypot(pos[a * 2] - pos[b * 2], pos[a * 2 + 1] - pos[b * 2 + 1])); }
    if (longest <= edge || (pos.length / 2) * 3 > (maxVerts || 1e9)) break;
    const mids = new Map(), out = [];
    const mid = (a, b) => { const key = a < b ? a + ',' + b : b + ',' + a; let m = mids.get(key); if (m == null) { m = pos.length / 2; pos.push((pos[a * 2] + pos[b * 2]) / 2, (pos[a * 2 + 1] + pos[b * 2 + 1]) / 2); mids.set(key, m); } return m; };
    for (let i = 0; i < tri.length; i += 3) {
      const a = tri[i], b = tri[i + 1], c = tri[i + 2], ab = mid(a, b), bc = mid(b, c), ca = mid(c, a);
      out.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca);
    }
    tri = out;
  }
  return { xz: pos, idx: tri };
}

export function create(_THREE, ctx) {
  const group = new THREE.Group();
  group.name = 'layer:depth';
  ctx.scene.add(group);
  const state = { wm: new WeakMap(), live: [], gen: 0 };
  const mats = new Map();
  const matOf = (col, op) => { const key = col + ':' + op; let m = mats.get(key); if (!m) { m = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, side: THREE.DoubleSide, depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }); mats.set(key, m); } return m; };

  function make(el) {
    const pts = (el.poly || []).map(p => new THREE.Vector2(p[0], p[1]));
    if (pts.length < 3) return { el, mesh: null, base: null };
    let tri = THREE.ShapeUtils.triangulateShape(pts.slice(), []).flat();
    const xz = []; for (const p of pts) xz.push(p.x, p.y);
    // the longer the polygon, the coarser the cells (a channel shoal is 350 m long)
    const sub = subdivide(xz, tri, EDGE, MAXV);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(sub.xz.length / 2 * 3), 3));
    g.setIndex(sub.idx);
    const d = el.d == null ? 1 : el.d, op = Math.max(0.28, Math.min(0.62, 0.66 - 0.22 * d)) * (el.sand ? 1 : 0.8);
    const mesh = new THREE.Mesh(g, matOf(el.sand ? SAND : ROCKSHOAL, +op.toFixed(2)));
    mesh.frustumCulled = false; mesh.renderOrder = 5;
    group.add(mesh);
    return { el, mesh, base: Float32Array.from(sub.xz) };
  }
  const drop = o => { if (o.mesh) { removeFrom(o.mesh); o.mesh.geometry.dispose(); } };

  // ---- rocks
  const rockGeo = new THREE.IcosahedronGeometry(1, 1), ringGeo = new THREE.RingGeometry(1.0, 1.35, 20);
  ringGeo.rotateX(-Math.PI / 2);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x7c7366, roughness: 0.95, flatShading: true });
  const foamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.42, depthWrite: false, fog: true, side: THREE.DoubleSide });
  let rocks = null, foam = null, rockSrc = null, nRocks = 0;
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  function buildRocks(list) {
    if (rocks) { removeFrom(rocks); rocks.dispose(); removeFrom(foam); foam.dispose(); }
    nRocks = list.length;
    rocks = new THREE.InstancedMesh(rockGeo, rockMat, Math.max(1, nRocks));
    foam = new THREE.InstancedMesh(ringGeo, foamMat, Math.max(1, nRocks));
    rocks.frustumCulled = false; foam.frustumCulled = false; foam.renderOrder = 6; rocks.castShadow = true;
    rocks.count = foam.count = nRocks;
    group.add(rocks, foam);
    rockSrc = list;
  }
  return {
    group,
    update(layer, t, dt, waves) {
      const o = layer.opts || {}, hide = typeof o.hidden === 'function' ? !!o.hidden() : !!o.hidden;
      group.visible = !hide;
      if (hide) return;
      syncList(layer.list || [], state, make, drop);
      for (const s of state.live) {
        if (!s.mesh) continue;
        const b = s.base, pos = s.mesh.geometry.attributes.position;
        for (let i = 0; i < b.length / 2; i++) pos.setXYZ(i, b[i * 2], waves.height(b[i * 2], b[i * 2 + 1], t) + LIFT, b[i * 2 + 1]);
        pos.needsUpdate = true;
      }
      const list = o.rocks || [];
      if (list !== rockSrc || list.length !== nRocks) buildRocks(list);
      for (let i = 0; i < nRocks; i++) {
        const r = list[i], w = waves.height(r.x, r.y, t), fr = 0.5 + 0.5 * Math.sin(t * 1.6 + (r.ph || 0));
        // the rock: a squashed lump, its long axis along rot (the 2D ellipse is r x 0.72 r), its top about 0.5 r above the mean water
        q.setFromAxisAngle(up, -(r.rot || 0)); sc.set(r.r, r.r * 0.62, r.r * 0.72); ps.set(r.x, 0.12 * r.r + w * 0.25, r.y);
        rocks.setMatrixAt(i, m4.compose(ps, q, sc));
        const k = 1.5 + 0.35 * fr; sc.set(r.r * k, 1, r.r * k * 0.8); ps.set(r.x, w + 0.14, r.y);
        foam.setMatrixAt(i, m4.compose(ps, q, sc));
      }
      if (rocks) { rocks.instanceMatrix.needsUpdate = true; foam.instanceMatrix.needsUpdate = true; }
    },
    get count() { return state.live.length; },
    get rocks() { return nRocks; },
    get live() { return state.live; },
    get shown() { return group.visible; },
    dispose() {
      for (const o of state.live) drop(o);
      state.live.length = 0;
      if (rocks) { rocks.dispose(); foam.dispose(); }
      removeFrom(group); rockGeo.dispose(); ringGeo.dispose(); rockMat.dispose(); foamMat.dispose();
      for (const m of mats.values()) m.dispose();
      mats.clear();
    },
  };
}
