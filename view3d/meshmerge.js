// KØS SEJL 3D - meshmerge.js: fewer draw calls on the low preset (perf review 2026-12-22). Sibling meshes of one look become one mesh; the picture stays the same.
//   mergeMeshes(THREE, root, opts) -> handle { sync(), dispose(), meshes, parts, groups, rebakes }   (null when nothing could be merged)
//     opts.skip(mesh) -> true keeps a mesh as it is;  opts.stop(obj) -> true does not look below obj (the sailors)
//     opts.noShadows: the shadow flags do not split a look (the low preset draws no shadows); a merged mesh casts / receives when one of its sources did
// Which meshes go together: the plain meshes (standard / lambert / phong / basic material, no extra maps, no skinning, morphs, draw range, children or custom render hooks)
// with the same parent and the same look: every material setting that changes the shader or the pixels (side, roughness, metalness, emissive, map, transparency, depth,
// polygon offset, fog, tone mapping ...) plus the mesh's frustum culling, render order, shadow flags and layers. Only the colour may differ: it is baked into vertex colours
// (times the mesh's own vertex colours where its material uses them) and the merged material is a clone of the first one with a white colour, so colour x vertex colour is unchanged.
// A group of one is left alone. Each part's own transform (relative to the shared parent) is baked into the vertices, so a parent that moves (a boom, a rudder pivot) still moves its parts.
// The sources leave the scene graph but stay alive: sync() (call it after the owner's per-frame update, before the render) follows what the owner still does to them:
//   a changed position / rotation / scale / visible flag, or a new version of the position or normal buffer   -> the part is baked again (hidden: its vertices collapse to one point)
//   a changed material colour (a blinking lamp, a swamped cockpit, setHull)                                     -> its vertex colours are written again
// A merged mesh whose parts are all hidden is itself hidden (no draw call). Other material changes are not followed: an owner that changes them later passes those meshes in skip.
// Draw order inside a merged mesh follows three's opaque sort of the sources (material id, then mesh id), so coplanar parts overlap as before.
// dispose() frees the merged geometries and materials (never a texture: those belong to the sources' owner); the owner frees the sources as before.
const PLAIN = { MeshStandardMaterial: 1, MeshLambertMaterial: 1, MeshPhongMaterial: 1, MeshBasicMaterial: 1 };
const MAPS = ['normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap', 'lightMap', 'alphaMap', 'bumpMap', 'envMap', 'displacementMap', 'specularMap'];
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

function mergeable(o, skip) {
  if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || o.children.length || (o.userData && o.userData.sailor) || (skip && skip(o))) return false;
  const m = o.material, g = o.geometry;
  if (!m || Array.isArray(m) || !PLAIN[m.type] || !g || !g.isBufferGeometry || o.morphTargetInfluences) return false;
  for (const k of MAPS) if (m[k]) return false;
  if (own(m, 'onBeforeCompile') || own(m, 'customProgramCacheKey') || own(o, 'onBeforeRender') || own(o, 'onAfterRender')) return false;
  const p = g.attributes.position, n = g.attributes.normal;
  if (!p || p.itemSize !== 3 || p.isInterleavedBufferAttribute || (n && (n.isInterleavedBufferAttribute || n.itemSize !== 3)) || (g.index && g.index.isInterleavedBufferAttribute)) return false;
  if (!n && !m.isMeshBasicMaterial) return false;
  if (Object.keys(g.morphAttributes).length || g.drawRange.start !== 0 || g.drawRange.count !== Infinity) return false;
  if (m.map && (!g.attributes.uv || g.attributes.uv.isInterleavedBufferAttribute || g.attributes.uv.itemSize !== 2)) return false;
  if (m.vertexColors && g.attributes.color && (g.attributes.color.isInterleavedBufferAttribute || g.attributes.color.itemSize < 3)) return false;
  return true;
}

const hx = c => (c && c.isColor ? c.getHexString() : '');
function lookOf(o, noShadows) {
  const m = o.material;
  return [m.type, m.side, m.map ? m.map.id : '', m.roughness, m.metalness, hx(m.emissive), m.emissiveIntensity, m.transparent, m.opacity, m.alphaTest, m.depthWrite, m.depthTest, m.depthFunc,
    m.colorWrite, m.blending, m.polygonOffset, m.polygonOffsetFactor, m.polygonOffsetUnits, m.flatShading, m.fog, m.toneMapped, m.wireframe, m.visible, m.dithering, m.premultipliedAlpha,
    m.alphaToCoverage, m.shininess, hx(m.specular), m.reflectivity, m.combine, m.clipShadows, m.clippingPlanes ? 'clip' : '', m.stencilWrite,
    o.frustumCulled, o.renderOrder, noShadows ? '' : o.castShadow + '/' + o.receiveShadow, o.layers.mask].join('|');
}

export function mergeMeshes(THREE, root, opts) {
  opts = opts || {};
  // ---- 1. buckets: parent x look
  const buckets = new Map();
  (function walk(obj) {
    for (const c of obj.children) {
      if (opts.stop && opts.stop(c)) continue;
      if (mergeable(c, opts.skip)) { const k = obj.id + '#' + lookOf(c, opts.noShadows); let b = buckets.get(k); if (!b) buckets.set(k, b = { parent: obj, list: [] }); b.list.push(c); }
      else if (c.children.length) walk(c);
    }
  })(root);
  const groups = [], parts = [], mats = new Map();
  const _m = new THREE.Matrix4(), _nm = new THREE.Matrix3(), _v = new THREE.Vector3(), _box = new THREE.Box3();
  for (const b of buckets.values()) {
    if (b.list.length < 2) continue;
    // three's opaque order for these meshes (same render order): material id, then object id
    b.list.sort((x, y) => (x.material.id - y.material.id) || (x.id - y.id));
    const first = b.list[0], uv = !!first.material.map;
    const G = { parent: b.parent, parts: [], nv: 0, ni: 0, culled: first.frustumCulled, dirtyP: false, dirtyC: false, dirtyI: false };
    for (const mesh of b.list) {
      const g = mesh.geometry, n = g.attributes.position.count;
      const part = { mesh, G, v0: G.nv, n, i0: G.ni, ni: g.index ? g.index.count : n, pv: -1, nv: -1, det: 1, vis: true, sig: new Float64Array(11), vc: mesh.material.vertexColors && g.attributes.color ? g.attributes.color : null };
      G.nv += n; G.ni += part.ni; G.parts.push(part); parts.push(part);
      let M = mats.get(mesh.material); if (!M) mats.set(mesh.material, M = { mat: mesh.material, r: NaN, g: NaN, b: NaN, parts: [] });
      M.parts.push(part);
    }
    const geo = new THREE.BufferGeometry(), big = G.nv > 65535;
    G.pos = new THREE.BufferAttribute(new Float32Array(G.nv * 3), 3);
    G.nor = new THREE.BufferAttribute(new Float32Array(G.nv * 3), 3);
    G.col = new THREE.BufferAttribute(new Float32Array(G.nv * 3), 3);
    G.idx = new THREE.BufferAttribute(big ? new Uint32Array(G.ni) : new Uint16Array(G.ni), 1);
    geo.setAttribute('position', G.pos); geo.setAttribute('normal', G.nor); geo.setAttribute('color', G.col); geo.setIndex(G.idx);
    if (uv) { const U = new Float32Array(G.nv * 2); for (const p of G.parts) U.set(p.mesh.geometry.attributes.uv.array.subarray(0, p.n * 2), p.v0 * 2); geo.setAttribute('uv', new THREE.BufferAttribute(U, 2)); }
    const mat = first.material.clone(); mat.color.setRGB(1, 1, 1); mat.vertexColors = true; mat.name = (first.material.name || first.material.type) + ' (merged)';
    const mesh = new THREE.Mesh(geo, mat);
    mesh.name = 'merged ' + (first.name || 'mesh') + ' +' + (G.parts.length - 1);
    mesh.frustumCulled = first.frustumCulled; mesh.renderOrder = first.renderOrder; mesh.castShadow = b.list.some(o => o.castShadow); mesh.receiveShadow = b.list.some(o => o.receiveShadow); mesh.layers.mask = first.layers.mask;
    mesh.userData.merged = true;
    G.mesh = mesh; groups.push(G);
  }
  if (!groups.length) return null;

  // ---- 2. baking
  function sigChanged(p) {
    const o = p.mesh, s = p.sig, P = o.position, Q = o.quaternion, S = o.scale, v = o.visible ? 1 : 0;
    if (s[0] === P.x && s[1] === P.y && s[2] === P.z && s[3] === Q.x && s[4] === Q.y && s[5] === Q.z && s[6] === Q.w && s[7] === S.x && s[8] === S.y && s[9] === S.z && s[10] === v) return false;
    s[0] = P.x; s[1] = P.y; s[2] = P.z; s[3] = Q.x; s[4] = Q.y; s[5] = Q.z; s[6] = Q.w; s[7] = S.x; s[8] = S.y; s[9] = S.z; s[10] = v;
    return true;
  }
  function writeIndex(p) {   // the part's triangles, flipped when its transform mirrors (three flips the front face for such a mesh)
    const I = p.G.idx.array, g = p.mesh.geometry, ia = g.index ? g.index.array : null, v0 = p.v0, flip = p.det < 0;
    for (let k = 0; k < p.ni; k += 3) {
      const a = ia ? ia[k] : k, b = ia ? ia[k + 1] : k + 1, c = ia ? ia[k + 2] : k + 2, o = p.i0 + k;
      I[o] = a + v0; I[o + 1] = (flip ? c : b) + v0; I[o + 2] = (flip ? b : c) + v0;
    }
    p.G.dirtyI = true;
  }
  function bake(p) {
    const o = p.mesh, g = o.geometry, P = p.G.pos.array, N = p.G.nor.array, n = p.n, src = g.attributes.position.array, nor = g.attributes.normal ? g.attributes.normal.array : null;
    p.pv = g.attributes.position.version; p.nv = g.attributes.normal ? g.attributes.normal.version : -1;
    let k = p.v0 * 3;
    p.vis = o.visible;
    if (!o.visible) { const x = o.position.x, y = o.position.y, z = o.position.z; for (let i = 0; i < n; i++, k += 3) { P[k] = x; P[k + 1] = y; P[k + 2] = z; } p.G.dirtyP = true; return; }
    o.updateMatrix(); _m.copy(o.matrix);
    const e = _m.elements, det = _m.determinant() < 0 ? -1 : 1;
    if (det !== p.det) { p.det = det; writeIndex(p); }
    _nm.getNormalMatrix(_m); const q = _nm.elements;
    for (let i = 0, j = 0; i < n; i++, j += 3, k += 3) {
      const x = src[j], y = src[j + 1], z = src[j + 2];
      P[k] = e[0] * x + e[4] * y + e[8] * z + e[12]; P[k + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; P[k + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      if (nor) {
        const a = nor[j], b = nor[j + 1], c = nor[j + 2];
        let tx = q[0] * a + q[3] * b + q[6] * c, ty = q[1] * a + q[4] * b + q[7] * c, tz = q[2] * a + q[5] * b + q[8] * c;
        const l = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1; N[k] = tx / l; N[k + 1] = ty / l; N[k + 2] = tz / l;
      }
    }
    p.G.dirtyP = true;
  }
  function paint(M) {
    const c = M.mat.color; M.r = c.r; M.g = c.g; M.b = c.b;
    for (const p of M.parts) {
      const C = p.G.col.array, vc = p.vc, s = vc ? vc.array : null, st = vc ? vc.itemSize : 0;
      for (let i = 0, k = p.v0 * 3; i < p.n; i++, k += 3) {
        if (s) { C[k] = s[i * st] * c.r; C[k + 1] = s[i * st + 1] * c.g; C[k + 2] = s[i * st + 2] * c.b; } else { C[k] = c.r; C[k + 1] = c.g; C[k + 2] = c.b; }
      }
      p.G.dirtyC = true;
    }
  }
  /** The bounding sphere over the visible parts only (a hidden part's point must not widen it); a merged mesh with no visible part is hidden. */
  function fit(G) {
    _box.makeEmpty();
    const P = G.pos.array;
    for (const p of G.parts) if (p.vis) for (let i = p.v0 * 3, e = (p.v0 + p.n) * 3; i < e; i += 3) _box.expandByPoint(_v.set(P[i], P[i + 1], P[i + 2]));
    G.mesh.visible = !_box.isEmpty();
    if (!G.mesh.geometry.boundingSphere) G.mesh.geometry.boundingSphere = new THREE.Sphere();
    if (G.mesh.visible) _box.getBoundingSphere(G.mesh.geometry.boundingSphere);
  }
  for (const p of parts) { writeIndex(p); sigChanged(p); bake(p); }
  for (const M of mats.values()) paint(M);
  for (const G of groups) { fit(G); G.dirtyP = G.dirtyC = G.dirtyI = false; }

  // ---- 3. into the graph, in place of the sources
  for (const G of groups) {
    const at = G.parent.children.indexOf(G.parts[0].mesh);
    for (const p of G.parts) G.parent.remove(p.mesh);
    G.parent.add(G.mesh);
    // keep the merged mesh where its first source was (the order of children is the tie-break of three's sort)
    const ch = G.parent.children; ch.splice(ch.indexOf(G.mesh), 1); ch.splice(Math.max(0, Math.min(at, ch.length)), 0, G.mesh);
    G.mesh.updateMatrix();
  }

  const handle = {
    meshes: groups.map(G => G.mesh), groups: groups.length, parts: parts.length, rebakes: 0,
    /** Follow the sources (see the header); cheap when nothing changed: a few number compares per part. */
    sync() {
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i], g = p.mesh.geometry, nv = g.attributes.normal ? g.attributes.normal.version : -1;
        if (sigChanged(p) || g.attributes.position.version !== p.pv || nv !== p.nv) { bake(p); handle.rebakes++; }
      }
      for (const M of mats.values()) { const c = M.mat.color; if (c.r !== M.r || c.g !== M.g || c.b !== M.b) paint(M); }
      for (let i = 0; i < groups.length; i++) {
        const G = groups[i];
        if (G.dirtyP) { G.pos.needsUpdate = true; G.nor.needsUpdate = true; if (G.culled) fit(G); else G.mesh.visible = G.parts.some(p => p.vis); }
        if (G.dirtyC) G.col.needsUpdate = true;
        if (G.dirtyI) G.idx.needsUpdate = true;
        G.dirtyP = G.dirtyC = G.dirtyI = false;
      }
    },
    dispose() {
      for (const G of groups) { if (G.mesh.parent) G.mesh.parent.remove(G.mesh); G.mesh.geometry.dispose(); G.mesh.material.dispose(); }
    },
    /** The source meshes (their owner still holds and frees them). */
    get sources() { return parts.map(p => p.mesh); },
    /** Per merged mesh: its parent and its sources (tests put the sources back for one render to compare the pictures). */
    get list() { return groups.map(G => ({ mesh: G.mesh, parent: G.parent, sources: G.parts.map(p => p.mesh) })); },
  };
  return handle;
}
