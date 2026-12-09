// KØS SEJL 3D - layers/common.js: helpers shared by the layer renderers (spec 3.2). Pure three.js, no DOM, no mode knowledge.
//   ride(out, waves, x, y, heading, t, hl, hw)   heave, pitch and roll of a floating body of half-length hl and half-width hw on the waves: a nine-sample least-squares plane (game x, y; heading in radians)
//   applyRide(obj, st, ...)                       place an Object3D from a ride result (rotation order YXZ: heading, pitch, roll)
//   makeKit(THREE)                                a per-layer cache of shared geometries and materials (one dispose() frees everything the layer made)
//   removeFrom(obj)                               detach an object from its parent
// Frames: game (x east, y south) -> three (X = x, Z = y); heading h -> rotation.y = -h; boat-local -Z is forward.
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// The nine hull samples of spec 4 as fractions of hl (along, +z = stern) and hw (across, +x = starboard): centreline -1, -1/2, 0, 1/2, 1 and the four corners (+-1, -1/2), (+-1, +1/2).
const SZ = [-1, -0.5, 0, 0.5, 1, -0.5, -0.5, 0.5, 0.5], SX = [0, 0, 0, 0, 0, -1, 1, -1, 1];
const HS = new Float64Array(9);
const SUM_ZZ = SZ.reduce((a, z) => a + z * z, 0), SUM_XX = SX.reduce((a, x) => a + x * x, 0);

/** Least-squares plane through the nine hull samples (each is one waves.height, i.e. one waves.ampAt): out = { y, pitch, roll } (created on first use).
 *  y = mean, pitch = bow-up angle (rotation.x of a YXZ object), roll = starboard-up angle. Smoothing and gains are the caller's business. */
export function ride(out, waves, x, y, heading, t, hl, hw) {
  const fx = Math.sin(heading), fy = -Math.cos(heading), rx = -fy, ry = fx;
  let sh = 0, sz = 0, sx = 0;
  for (let i = 0; i < 9; i++) {
    const z = SZ[i] * hl, a = SX[i] * hw; // z along the hull (+ = stern), a across (+ = starboard)
    const h = waves.height(x + rx * a - fx * z, y + ry * a - fy * z, t);
    HS[i] = h; sh += h; sz += z * h; sx += a * h;
  }
  out = out || { y: 0, pitch: 0, roll: 0 };
  // W1: chop shorter than the hull cannot be followed by a plane: where the drawn water stands above the plane at a sample (the hull would sit in it), the hull is lifted by the excess beyond 5 cm (at most 30 cm),
  // so the water does not cut through the cockpit. A planar or gentle sea has no excess; the plane fit itself is unchanged.
  const mean = sh / 9, gz = SUM_ZZ * hl * hl > 1e-12 ? sz / (SUM_ZZ * hl * hl) : 0, gx = SUM_XX * hw * hw > 1e-12 ? sx / (SUM_XX * hw * hw) : 0;
  let over = 0;
  for (let i = 0; i < 9; i++) { const e = HS[i] - (mean + gz * SZ[i] * hl + gx * SX[i] * hw); if (e > over) over = e; }
  out.y = mean + Math.min(0.3, Math.max(0, over - 0.05));
  out.pitch = SUM_ZZ * hl * hl > 1e-12 ? -Math.atan(sz / (SUM_ZZ * hl * hl)) : 0; // water rising towards the stern pitches the bow down
  out.roll = SUM_XX * hw * hw > 1e-12 ? Math.atan(sx / (SUM_XX * hw * hw)) : 0;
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
