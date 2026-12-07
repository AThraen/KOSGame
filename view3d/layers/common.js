// KØS SEJL 3D - layers/common.js: helpers shared by the layer renderers (spec 3.2). Pure three.js, no DOM, no mode knowledge.
//   ride(out, waves, x, y, heading, t, hl, hw)   heave, pitch and roll of a floating body of half-length hl and half-width hw on the waves (game x, y; heading in radians)
//   applyRide(obj, st, ...)                       place an Object3D from a ride result (rotation order YXZ: heading, pitch, roll)
//   makeKit(THREE)                                a per-layer cache of shared geometries and materials (one dispose() frees everything the layer made)
//   removeFrom(obj)                               detach an object from its parent
// Frames: game (x east, y south) -> three (X = x, Z = y); heading h -> rotation.y = -h; boat-local -Z is forward.
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Fills out = { y, pitch, roll } (created on first use) for a body floating at (x, y). Smoothing is the caller's business (dt-based k in applyRide). */
export function ride(out, waves, x, y, heading, t, hl, hw) {
  const fx = Math.sin(heading), fy = -Math.cos(heading), rx = -fy, ry = fx;
  const hb = waves.height(x + fx * hl, y + fy * hl, t), hs = waves.height(x - fx * hl, y - fy * hl, t);
  const hp = waves.height(x - rx * hw, y - ry * hw, t), hr = waves.height(x + rx * hw, y + ry * hw, t);
  const hc = waves.height(x, y, t);
  out = out || { y: 0, pitch: 0, roll: 0 };
  out.y = (hb + hs + hp + hr + hc) / 5;
  out.pitch = Math.atan2(hb - hs, 2 * hl);
  out.roll = Math.atan2(hr - hp, 2 * hw);
  return out;
}

/** Position and orientation of obj from a ride result: the new state eases towards the target (k = 1 snaps). */
export function applyRide(obj, st, x, y, heading, dy, k) {
  if (k == null) k = 1;
  const r = obj.rotation;
  obj.position.set(x, obj.position.y + (st.y + (dy || 0) - obj.position.y) * k, y);
  r.order = 'YXZ';
  r.set(r.x + (st.pitch - r.x) * k, -heading, r.z + (st.roll - r.z) * k, 'YXZ');
}

/** Shared resources of one layer instance. geo(name, make) and mat(key, make) create once and cache; dispose() frees all. */
export function makeKit(THREE) {
  const geos = new Map(), mats = new Map();
  return {
    THREE,
    geo(name, make) { let g = geos.get(name); if (!g) { g = make(); geos.set(name, g); } return g; },
    mat(key, make) { let m = mats.get(key); if (!m) { m = make(); mats.set(key, m); } return m; },
    std(color, rough, extra) { const key = 's' + color + ':' + rough + ':' + (extra ? JSON.stringify(extra) : ''); return this.mat(key, () => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: rough == null ? 0.7 : rough }, extra || {}))); },
    get geometries() { return geos.size; },
    get materials() { return mats.size; },
    dispose() { for (const g of geos.values()) g.dispose(); for (const m of mats.values()) m.dispose(); geos.clear(); mats.clear(); },
  };
}

export function removeFrom(obj) { if (obj && obj.parent) obj.parent.remove(obj); }

export { clamp };
