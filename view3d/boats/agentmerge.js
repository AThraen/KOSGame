// KØS SEJL 3D - boats/agentmerge.js: fewer draw calls for the scenery's sailing agents (boat scenery spec 10.4 / 11).
//   mergeAgent(THREE, view) -> view      a post-process on a freshly built boat model (registry.make with opts.agent); the player's boat and the rivals never go through it
// A model is 30 to 40 small meshes (hull, deck, spars, fittings, rudder, board). This folds every plain mesh of the hull group into a few meshes by material look:
//   hull         the model's own hull material (setHull and the club-hull roughness of index.js keep working)
//   bake|...     the other plain materials, their colour baked into vertex colours: plain (roughness 0.65: every painted or rubber part) / metal, per side (the deck is double sided): one MeshStandardMaterial each
//   tex|...      textured parts that are never cloth (the H-boat's club lettering): one mesh per picture
//   cloth        a sail or jib (front and back mesh over one shared geometry, two number textures) becomes ONE mesh: both faces in one geometry, the two textures side by side in one atlas;
//                the vertices are copied from the model's own sail geometry after each update (the kit keeps animating that one, it just is not in the scene any more)
// What stays as it is: the kite (its vertices change every frame, and agents never fly one), the water mask (colorWrite false), the sailors (shared, refcounted), the low model.
// What goes: the telltales, the masthead streamer and the thin lines that are re-strung every frame (sheets, the tiller extension, the trapeze wire): nobody sees them from 10 m or more.
// Parts that move still move. A part is "live" when an ancestor between it and the boat group is a pivot (the boom, the rudder) or it is a unit cylinder / box that the model stretches
// between two points every frame (mast segments, the sprit, the daggerboard). Live parts sit at the end of their merged geometry; after the model's update their matrices are compared with the
// last ones and the changed parts are re-baked into the vertex range (position and normal only, uploaded as an update range). Static parts are re-checked now and then: should one ever move,
// it is re-baked too, so the merge is correct even where the classification is wrong. The source meshes leave the scene graph (their geometry is disposed, the arrays are kept).
// Nothing is shared between models: every geometry and material made here is owned by the model and freed by its dispose (kit.disposeTree finds them in the graph).
export const DROP_RADIUS = 0.012;   // a stretched cylinder this thin (sheets, the trapeze wire, the tiller extension) is dropped

const KEY_EVERY = 16;               // static parts are compared every 16th sync

/** The merge plan of a mesh: 'keep' (stays in the graph), 'drop' or a bucket key (see the header). `hullMat` is the model's own hull material. */
function planOf(mesh, hullMat, stretched) {
  const m = mesh.material;
  if (!m || Array.isArray(m) || !m.isMaterial || mesh.isSkinnedMesh || (mesh.userData && mesh.userData.sailor) || !mesh.geometry || !mesh.geometry.attributes.position) return 'keep';
  if (m.colorWrite === false || !(m.isMeshStandardMaterial || m.isMeshBasicMaterial)) return 'keep';   // the water mask, anything exotic
  if (mesh.frustumCulled === false) return m.isMeshBasicMaterial && !m.map ? 'drop' : 'keep';        // cloth is built with frustumCulled false: sails and kite stay, the telltales and the streamer (basic material) go
  if (stretched && mesh.geometry.type === 'CylinderGeometry' && mesh.geometry.parameters.radiusTop <= DROP_RADIUS) return 'drop';
  if (m === hullMat) return 'hull';
  if (m.isMeshBasicMaterial) return 'keep';
  if (m.map) return 'tex|' + imageId(m.map.image) + '|' + m.side + '|' + (m.transparent ? 1 : 0) + (m.depthWrite ? 1 : 0) + '|' + mesh.renderOrder;
  return 'bake|' + m.side + '|' + (m.metalness > 0.3 ? 'metal' : 'plain');
}
const imageIds = new WeakMap(); let imageSeq = 0;
function imageId(img) { if (!img || typeof img !== 'object') return String(img); let k = imageIds.get(img); if (!k) imageIds.set(img, k = ++imageSeq); return k; }

/** A unit cylinder or box that the model places between two points each frame (it has not been placed yet when the model is fresh). */
function isStretched(mesh) {
  const g = mesh.geometry, p = g.parameters;
  if (!p || p.height !== 1) return false;
  if (g.type === 'CylinderGeometry') return mesh.position.lengthSq() === 0 && mesh.scale.x === 1 && mesh.scale.y === 1 && mesh.scale.z === 1;
  return g.type === 'BoxGeometry';   // the daggerboard: scaled and moved with the board setting
}

/** The boat group (hull and rig) and the hull material of a model, or null for a model this does not know. */
function anchors(view) {
  const inf = view.info;
  if (inf && inf.rootGroup && inf.mats) return { boat: inf.rootGroup, hullMat: inf.mats.hull };
  if (view.full && view.full.boat && view.full.gelcoat) return { boat: view.full.boat, hullMat: view.full.gelcoat };
  return null;
}

/** One mesh for a sail: the front mesh's faces and the back mesh's faces (reversed, normals flipped) in one geometry, the two number textures side by side in one 2:1 canvas texture. */
function makeCloth(THREE, fr, bk) {
  const src = fr.geometry, n = src.attributes.position.count, si = src.index.array, sp = src.attributes.position, sn = src.attributes.normal, suv = src.attributes.uv;
  const fm = fr.material, bm = bk.material;
  const geo = new THREE.BufferGeometry(), pos = new THREE.BufferAttribute(new Float32Array(n * 6), 3), nor = new THREE.BufferAttribute(new Float32Array(n * 6), 3), uv = new THREE.BufferAttribute(new Float32Array(n * 4), 2);
  pos.setUsage(THREE.DynamicDrawUsage); nor.setUsage(THREE.DynamicDrawUsage);
  const idx = new (n * 2 > 65535 ? Uint32Array : Uint16Array)(si.length * 2);
  idx.set(si);
  for (let i = 0; i < si.length; i += 3) { idx[si.length + i] = si[i] + n; idx[si.length + i + 1] = si[i + 2] + n; idx[si.length + i + 2] = si[i + 1] + n; }
  for (let i = 0; i < n; i++) { uv.setXY(i, suv.getX(i) * 0.5, suv.getY(i)); uv.setXY(n + i, 0.5 + suv.getX(i) * 0.5, suv.getY(i)); }
  geo.setAttribute('position', pos); geo.setAttribute('normal', nor); geo.setAttribute('uv', uv); geo.setIndex(new THREE.BufferAttribute(idx, 1));
  const fi = fm.map.image, bi = bm.map.image, w = fi.width, h = fi.height;
  const cv = document.createElement('canvas'); cv.width = w * 2; cv.height = h; const g = cv.getContext('2d'); g.drawImage(fi, 0, 0); g.drawImage(bi, w, 0);
  const map = new THREE.CanvasTexture(cv); map.colorSpace = fm.map.colorSpace; map.anisotropy = fm.map.anisotropy;
  const mat = new THREE.MeshStandardMaterial({ map, color: fm.color.clone(), roughness: fm.roughness, emissive: fm.emissive.clone(), emissiveIntensity: fm.emissiveIntensity });
  const mesh = new THREE.Mesh(geo, mat); mesh.name = 'agent-cloth'; mesh.frustumCulled = false; mesh.userData.agentMerged = true;
  let ver = -1;
  function sync() {
    if (sp.version === ver) return;
    ver = sp.version;
    const P = pos.array, N = nor.array, a = sp.array, b = sn.array, m = n * 3;
    P.set(a, 0); P.set(a, m); N.set(b, 0);
    for (let i = 0; i < m; i++) N[m + i] = -b[i];
    pos.needsUpdate = nor.needsUpdate = true;
  }
  sync();
  return { mesh, src, sync, free() { src.dispose(); for (const mm of [fm, bm]) { if (mm.map) mm.map.dispose(); mm.dispose(); } } };
}

export function mergeAgent(THREE, view) {
  const A = view && anchors(view);
  if (!A || view.merged) return view;
  const boat = A.boat, hullMat = A.hullMat;
  // ---- 1. collect the meshes below the boat group (not the sailors): chain = the objects from the boat's child down to the mesh
  const found = [];
  (function walk(o, chain) {
    for (const c of o.children) {
      if (c.userData && c.userData.sailor || c.name === 'sailor') continue;
      const ch = chain.concat(c);
      if (c.isMesh) found.push({ mesh: c, chain: ch });
      else if (c.children.length) walk(c, ch);
    }
  })(boat, []);
  const parts = [], groups = new Map(), drops = [], clothSrc = new Map();
  for (const f of found) {
    const mesh = f.mesh, str = f.chain.length === 1 && isStretched(mesh), plan = planOf(mesh, hullMat, str || f.chain.length > 1);
    if (plan === 'keep') { if (mesh.frustumCulled === false && mesh.material && mesh.material.map && !Array.isArray(mesh.material) && f.chain.length === 1) { const k = mesh.geometry; (clothSrc.get(k) || clothSrc.set(k, []).get(k)).push(mesh); } continue; }
    if (plan === 'drop') { drops.push(mesh); continue; }
    const g = mesh.geometry;
    if (!g.attributes.normal) g.computeVertexNormals();
    let G = groups.get(plan);
    if (!G) groups.set(plan, G = { key: plan, mat: null, tex: plan.startsWith('tex'), parts: [], order: mesh.renderOrder });
    const part = { mesh, chain: f.chain, G, live: str || f.chain.length > 1, v0: 0, n: g.attributes.position.count, src: g.attributes.position.array, nor: g.attributes.normal.array, sig: null };
    G.parts.push(part); parts.push(part);
  }
  const dispose = [];   // source geometries and materials freed once the merged ones exist
  for (const m of drops) { m.parent.remove(m); dispose.push(m); }
  // ---- 2. one merged geometry per group: static parts first, live ones last (one contiguous range to upload)
  const _m = new THREE.Matrix4(), _nm = new THREE.Matrix3(), liveParts = [], staticParts = [];
  const sigOf = ch => { const s = new Float64Array(ch.length * 11); fillSig(ch, s); return s; };
  function fillSig(ch, s) {
    let k = 0;
    for (let i = 0; i < ch.length; i++) { const o = ch[i], p = o.position, q = o.quaternion, c = o.scale; s[k++] = p.x; s[k++] = p.y; s[k++] = p.z; s[k++] = q.x; s[k++] = q.y; s[k++] = q.z; s[k++] = q.w; s[k++] = c.x; s[k++] = c.y; s[k++] = c.z; s[k++] = o.visible ? 1 : 0; }
  }
  function changed(part) {
    const ch = part.chain, s = part.sig; let k = 0, diff = false;
    for (let i = 0; i < ch.length; i++) {
      const o = ch[i], p = o.position, q = o.quaternion, c = o.scale, vis = o.visible ? 1 : 0;
      if (s[k] !== p.x || s[k + 1] !== p.y || s[k + 2] !== p.z || s[k + 3] !== q.x || s[k + 4] !== q.y || s[k + 5] !== q.z || s[k + 6] !== q.w || s[k + 7] !== c.x || s[k + 8] !== c.y || s[k + 9] !== c.z || s[k + 10] !== vis) {
        diff = true; s[k] = p.x; s[k + 1] = p.y; s[k + 2] = p.z; s[k + 3] = q.x; s[k + 4] = q.y; s[k + 5] = q.z; s[k + 6] = q.w; s[k + 7] = c.x; s[k + 8] = c.y; s[k + 9] = c.z; s[k + 10] = vis;
      }
      k += 11;
    }
    return diff;
  }
  /** Bake the part into its group's position and normal arrays through the matrix of its chain (a hidden part collapses to a point). */
  function bake(part) {
    const G = part.G, P = G.pos.array, N = G.nor.array, ch = part.chain, n = part.n, src = part.src, nor = part.nor;
    let o3 = part.v0 * 3;
    for (let i = 0; i < ch.length; i++) if (!ch[i].visible) { for (let j = 0; j < n * 3; j++) P[o3 + j] = 0; return; }
    const mesh = part.mesh; mesh.updateMatrix(); _m.copy(mesh.matrix);
    for (let i = ch.length - 2; i >= 0; i--) { ch[i].updateMatrix(); _m.premultiply(ch[i].matrix); }
    const e = _m.elements; _nm.getNormalMatrix(_m); const ne = _nm.elements;
    for (let i = 0, j = 0; i < n; i++, j += 3, o3 += 3) {
      const x = src[j], y = src[j + 1], z = src[j + 2];
      P[o3] = e[0] * x + e[4] * y + e[8] * z + e[12]; P[o3 + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; P[o3 + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
      const nx = nor[j], ny = nor[j + 1], nz = nor[j + 2];
      let tx = ne[0] * nx + ne[3] * ny + ne[6] * nz, ty = ne[1] * nx + ne[4] * ny + ne[7] * nz, tz = ne[2] * nx + ne[5] * ny + ne[8] * nz;
      const l = Math.sqrt(tx * tx + ty * ty + tz * tz) || 1; tx /= l; ty /= l; tz /= l;
      N[j + (part.v0 * 3)] = tx; N[j + 1 + (part.v0 * 3)] = ty; N[j + 2 + (part.v0 * 3)] = tz;
    }
  }
  const col = new THREE.Color(), merged = [];
  for (const G of groups.values()) {
    G.parts.sort((a, b) => (a.live ? 1 : 0) - (b.live ? 1 : 0));
    let nv = 0, ni = 0, firstLive = -1;
    for (const p of G.parts) { p.v0 = nv; nv += p.n; ni += p.mesh.geometry.index ? p.mesh.geometry.index.count : p.n; if (p.live && firstLive < 0) firstLive = p.v0; }
    G.nv = nv; G.liveFrom = firstLive;   // vertex index of the first live part (-1: none)
    const geo = new THREE.BufferGeometry(), big = nv > 65535;
    G.pos = new THREE.BufferAttribute(new Float32Array(nv * 3), 3); G.nor = new THREE.BufferAttribute(new Float32Array(nv * 3), 3);
    const idx = big ? new Uint32Array(ni) : new Uint16Array(ni);
    let ii = 0, cArr = null, uvArr = null;
    if (G.tex) uvArr = new Float32Array(nv * 2); else cArr = new Float32Array(nv * 3);
    for (const p of G.parts) {
      const g = p.mesh.geometry, mt = p.mesh.material;
      if (g.index) { const ia = g.index.array, v0 = p.v0; for (let k = 0, nk = ia.length; k < nk; k++) idx[ii++] = ia[k] + v0; } else for (let k = 0; k < p.n; k++) idx[ii++] = k + p.v0;
      if (G.tex) { const uv = g.attributes.uv; if (uv) uvArr.set(uv.array, p.v0 * 2); }
      else { col.copy(mt.color); for (let k = 0; k < p.n; k++) { const o = (p.v0 + k) * 3; cArr[o] = col.r; cArr[o + 1] = col.g; cArr[o + 2] = col.b; } }
      p.sig = sigOf(p.chain); bake(p);
      (p.live ? liveParts : staticParts).push(p);
    }
    geo.setAttribute('position', G.pos); geo.setAttribute('normal', G.nor); geo.setIndex(new THREE.BufferAttribute(idx, 1));
    if (G.tex) geo.setAttribute('uv', new THREE.BufferAttribute(uvArr, 2)); else geo.setAttribute('color', new THREE.BufferAttribute(cArr, 3));
    if (G.liveFrom >= 0) { G.pos.setUsage(THREE.DynamicDrawUsage); G.nor.setUsage(THREE.DynamicDrawUsage); }
    const first = G.parts[0].mesh.material;
    if (G.key === 'hull') G.mat = hullMat;
    else if (G.tex) G.mat = first;
    else { const k = G.key.split('|'); G.mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: k[2] === 'metal' ? 0.35 : 0.65, metalness: k[2] === 'metal' ? 0.8 : 0, side: +k[1] }); }
    const mesh = new THREE.Mesh(geo, G.mat); mesh.name = 'agent-' + G.key; mesh.renderOrder = G.order; mesh.userData.agentMerged = true;
    G.mesh = mesh; boat.add(mesh); merged.push(G);
  }
  // ---- 2b. cloth: a front and a back mesh over one geometry become one mesh with both faces
  const cloths = [];
  for (const [geo, meshes] of clothSrc) {
    const fr = meshes.find(m => m.material.side === THREE.FrontSide), bk = meshes.find(m => m.material.side === THREE.BackSide);
    if (!fr || !bk || meshes.length !== 2 || !geo.index || typeof document === 'undefined') continue;
    const C = makeCloth(THREE, fr, bk); boat.add(C.mesh); cloths.push(C);
    for (const m of meshes) { m.parent.remove(m); dispose.push(m); }
  }
  // ---- 3. the sources leave: detached from the graph, geometry and every material that is not carried over disposed (the arrays of live parts stay referenced by the parts)
  const keepMats = new Set(merged.map(G => G.mat));
  for (const p of parts) { p.mesh.parent.remove(p.mesh); dispose.push(p.mesh); }
  const clothGeos = new Set(cloths.map(C => C.src));   // the cloth's own geometry and materials are freed with the model (view.dispose below): the kit keeps animating them
  for (const m of dispose) {
    if (clothGeos.has(m.geometry)) continue;
    m.geometry.dispose();
    const mt = m.material;
    if (mt && !keepMats.has(mt)) { if (mt.map && !merged.some(G => G.mat.map === mt.map)) mt.map.dispose(); mt.dispose(); }
  }
  // ---- 4. the bounding sphere: the hull and the moving parts (mast, boom, rudder, board) at their places, wide enough for the boom's whole swing; generous until the first frame has placed them
  const box = new THREE.Box3(), bsph = new THREE.Sphere(), hullG = merged.find(G => G.key === 'hull') || merged[0];
  function fitSphere(placed) {
    hullG.mesh.geometry.computeBoundingBox(); box.copy(hullG.mesh.geometry.boundingBox);
    if (placed) for (const G of merged) if (G.liveFrom >= 0) { const a = G.pos.array; for (let i = G.liveFrom * 3; i < a.length; i += 3) box.expandByPoint(vtmp.set(a[i], a[i + 1], a[i + 2])); }
    box.getBoundingSphere(bsph);
    if (placed) bsph.radius = bsph.radius * 1.5 + 1; else { bsph.center.y += 3; bsph.radius = bsph.radius * 1.5 + 8; }
    for (const G of merged) G.mesh.geometry.boundingSphere = bsph.clone();
  }
  const vtmp = new THREE.Vector3();
  if (hullG) fitSphere(false);
  // ---- 5. the sync after the model's own update
  let ticks = 0, fitted = false;
  function sync() {
    if (!boat.visible) return;
    ticks++;
    for (let i = 0; i < cloths.length; i++) cloths[i].sync();
    let full = false, live = false;
    for (let i = 0; i < liveParts.length; i++) { const p = liveParts[i]; if (changed(p)) { bake(p); p.G.dirtyLive = true; live = true; } }
    if ((ticks & (KEY_EVERY - 1)) === 1) for (let i = 0; i < staticParts.length; i++) { const p = staticParts[i]; if (changed(p)) { bake(p); p.G.dirtyFull = true; full = true; } }
    if (live || full) {
      for (const G of merged) {
        if (G.dirtyFull) { G.pos.clearUpdateRanges(); G.nor.clearUpdateRanges(); G.pos.needsUpdate = G.nor.needsUpdate = true; }
        else if (G.dirtyLive) {
          G.pos.clearUpdateRanges(); G.nor.clearUpdateRanges();
          G.pos.addUpdateRange(G.liveFrom * 3, (G.nv - G.liveFrom) * 3); G.nor.addUpdateRange(G.liveFrom * 3, (G.nv - G.liveFrom) * 3);
          G.pos.needsUpdate = G.nor.needsUpdate = true;
        }
        G.dirtyFull = G.dirtyLive = false;
      }
    }
    if (!fitted && hullG) { fitted = true; fitSphere(true); }
  }
  const update = view.update;
  view.update = function (b, dt, ctx) { update.call(view, b, dt, ctx); sync(); };
  const disposeView = view.dispose;
  view.dispose = function () { disposeView.call(view); for (const C of cloths) C.free(); };
  view.merged = { meshes: merged.map(G => G.mesh).concat(cloths.map(C => C.mesh)), keys: merged.map(G => G.key), parts: parts.length, live: liveParts.length, dropped: drops.length, cloths: cloths.length, sync };
  return view;
}
