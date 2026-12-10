// KØS SEJL 3D - boatscenery.js: the boat scenery part (docs/superpowers/specs/2026-12-09-view3d-boat-scenery-design.md, sections 3, 7 (LOD, instance order), 8.1-8.4, 12).
// Step B2b: the MARINA. Moored boats in the real boxes (baked marinaSlots -> moorings.js placements), one InstancedMesh per (variant, LOD), rocking on the harbour
// sea state, the boatpolicy hiding (static dock exclusions, 2 Hz runtime hide, player guard). Club boats and the agents come in B3 / B4 (stub below).
//
//   createBoatScenery({ THREE, World, venue, baked, clubInfo, preset, quality, registry, onWarn })
//     -> { group, update(camPos, t, dt, waves, feed), setPreset(p), setNight(n), stats(), info, dispose() }
//
// Rank is a FILTER, never a sort key: per (variant, LOD) a dense index list of the boats that pass (rank < frac, not excluded, cluster not culled) is rebuilt on cold events
// (preset change, a cluster's LOD flip, a policy change, a variant finishing its build) and mesh.count is set from it. At most 2 clusters flip LOD per frame, and at most one
// variant is built per frame. Crash-safe: create and update are wrapped; the first throw disables the part for the session (onWarn, never a closed 3D view). No shadows.
// Allocation-free in the steady state (scratch objects and typed arrays below).
import { slotsFromBaked, placeMoorings, staticExclusions, applyExclusions } from './moorings.js';
import { createPolicy, policyFor, createKeepClear, collectKeepClear, hideStatics } from './boatpolicy.js';
import { ride } from './layers/common.js';
import { createStatics, VARIANTS as STATIC_VARIANTS } from './boats/static.js';
import { PRESETS, ORDER } from './quality.js';

const G_TIED = 0.55;                 // 8.1: tied up, the lines and neighbours damp the motion
const HL = 0.45, HW = 0.4;           // ride() half-length / half-width as fractions of L and B
const HYST = 0.1;                    // LOD hysteresis
const MAX_FLIPS = 2;                 // clusters whose LOD may change per frame
const POLICY_DT = 0.5;               // 2 Hz: policy, keep-clear discs, runtime hide
const TWO_PI = Math.PI * 2;
const SAFE_Y = -0.04;                // 8.1: heave = ride.y - 0.04

function presetOf(p) { return typeof p === 'string' ? (PRESETS[p] || PRESETS.low) : (p || PRESETS.high); }
const boatsOf = p => p.boats || PRESETS.high.boats;

export function createBoatScenery(o) {
  const warn = typeof o.onWarn === 'function' ? o.onWarn : () => {};
  let inst = null;
  try { inst = build(o, warn); } catch (e) { warn('boatscenery: create failed: ' + (e && e.message)); inst = null; }
  return inst || inertPart(o.THREE);
}

function inertPart(THREE) {
  const group = THREE ? new THREE.Group() : { name: '', visible: false, parent: null };
  group.name = 'boat-scenery'; group.visible = false;
  const info = { enabled: false, boats: 0, clusters: [], agents: 0 };
  return { group, update() {}, setPreset() {}, setNight() {}, stats: () => ({ enabled: false, boats: 0, drawn: 0, meshes: 0, drawCalls: 0, triangles: 0, clusters: 0, pending: 0, agents: 0 }), info, dispose() { if (group.parent) group.parent.remove(group); }, disabled: true };
}

function build(o, warn) {
  const { THREE, World, baked } = o;
  if (!World || World.variant !== 'true' || !baked || !Array.isArray(baked.marinaSlots) || !baked.marinaSlots.length) return null;   // the legacy map has no real marina
  let preset = presetOf(o.preset), presetIdx = Math.max(0, ORDER.indexOf(preset.id));
  let B = boatsOf(preset);

  const group = new THREE.Group(); group.name = 'boat-scenery';
  const statics = createStatics(), material = statics.material;
  const slots = slotsFromBaked(baked.marinaSlots);
  const all = placeMoorings(slots, 1);          // every boat of `high`: lower presets filter by rank
  const n = all.length;

  // ------------------------------------------------------------------ per-boat tables
  const dimsOf = (kind, variant) => STATIC_VARIANTS.find(v => v.kind === kind && v.variant === variant);
  const MAT = new Float32Array(n * 16);        // current matrix of every boat (the source of every mesh rewrite)
  const COL = new Float32Array(n * 3);
  const SCL = new Float32Array(n * 3);         // x (beam), y, z (length) scale from the seeded jitter
  const sH = new Float32Array(n), sP = new Float32Array(n), sR = new Float32Array(n);   // eased heave / pitch / roll
  const lastT = new Float64Array(n).fill(-1);
  const cluOf = new Int32Array(n), vOf = new Int32Array(n);
  const rt = new Uint8Array(n), rtPrev = new Uint8Array(n);   // 2 Hz runtime hide flags (hideStatics out + memory)
  const meshOf = new Array(n).fill(null), posOf = new Int32Array(n).fill(-1);
  const clusters = [], cluIdx = new Map(), variants = [], varIdx = new Map();
  const _c = new THREE.Color();
  all.forEach((m, i) => {
    const row = m.slot.row;
    let ci = cluIdx.get(row);
    if (ci === undefined) { ci = clusters.length; cluIdx.set(row, ci); clusters.push({ id: row, boats: [], cx: 0, cy: 0, r: 0, want: 'cull', applied: 'cull', d: 1e9 }); }
    cluOf[i] = ci; clusters[ci].boats.push(i);
    const key = m.boat.kind + ':' + m.boat.variant;
    let vi = varIdx.get(key);
    if (vi === undefined) {
      const dm = dimsOf(m.boat.kind, m.boat.variant); if (!dm) throw new Error('no static variant ' + key);
      vi = variants.length; varIdx.set(key, vi);
      variants.push({ key, kind: m.boat.kind, variant: m.boat.variant, L: dm.L, B: dm.B, boats: [], geo: null, built: false, near: null, far: null });
    }
    vOf[i] = vi; variants[vi].boats.push(i);
    const v = variants[vi];
    SCL[i * 3] = m.boat.B / v.B; SCL[i * 3 + 2] = m.boat.L / v.L; SCL[i * 3 + 1] = (SCL[i * 3] + SCL[i * 3 + 2]) / 2;
    _c.setHex(m.boat.hull); COL[i * 3] = _c.r; COL[i * 3 + 1] = _c.g; COL[i * 3 + 2] = _c.b;
  });
  for (const c of clusters) {   // bounding circle of the boats of a cluster (nearest point = centre distance - r)
    let sx = 0, sy = 0; for (const i of c.boats) { sx += all[i].x; sy += all[i].y; }
    c.cx = sx / c.boats.length; c.cy = sy / c.boats.length;
    for (const i of c.boats) c.r = Math.max(c.r, Math.hypot(all[i].x - c.cx, all[i].y - c.cy) + all[i].boat.L / 2);
  }

  // ------------------------------------------------------------------ scratch (no allocation in update)
  const _pos = new THREE.Vector3(), _scl = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _m = new THREE.Matrix4();
  const rr = { y: 0, pitch: 0, roll: 0 };
  const pol = createPolicy(), discs = createKeepClear();
  let frame = 0, clock = 0, polAcc = 1e9, disabled = false, disposed = false, family = null, moored = true;
  let dirty = true, builtN = 0, lastCam = { x: 0, y: 0, z: 0 };
  const stat = { drawn: 0, flips: 0, hiddenStatic: 0, hiddenRt: 0, built: 0, rocked: 0 };

  // the rest matrix of boat i (no waves): used before the first rock and for far / unrocked boats
  function compose(i, heave, pitch, roll, yawAdd) {
    const m = all[i];
    _pos.set(m.x, heave, m.y);
    _e.set(pitch, -(m.heading + yawAdd), roll, 'YXZ'); _q.setFromEuler(_e);
    if (rt[i]) _scl.set(0, 0, 0); else _scl.set(SCL[i * 3], SCL[i * 3 + 1], SCL[i * 3 + 2]);
    _m.compose(_pos, _q, _scl); _m.toArray(MAT, i * 16);
  }
  for (let i = 0; i < n; i++) { sH[i] = SAFE_Y; compose(i, SAFE_Y, 0, 0, 0); }

  function put(i) {   // copy boat i's matrix into the mesh slot it occupies (if any)
    const e = meshOf[i]; if (!e) return;
    const a = e.mesh.instanceMatrix.array, p = posOf[i] * 16, s = i * 16;
    for (let k = 0; k < 16; k++) a[p + k] = MAT[s + k];
    e.touched = true;
  }

  // ------------------------------------------------------------------ meshes: one InstancedMesh per (variant, LOD)
  function makeEntry(v, lod) {
    const geo = lod === 'near' ? statics.full(v.kind, v.variant) : statics.far(v.kind, v.variant);
    const cap = v.boats.length;
    const mesh = new THREE.InstancedMesh(geo, material, cap);
    mesh.name = 'boats-' + v.key + '-' + lod; mesh.castShadow = false; mesh.receiveShadow = false; mesh.frustumCulled = true; mesh.count = 0; mesh.visible = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    group.add(mesh);
    return { mesh, ids: new Int32Array(cap), n: 0, touched: false, tris: (geo.index ? geo.index.count : geo.getAttribute('position').count) / 3 };
  }
  function dropEntry(v, lod) {
    const e = v[lod]; if (!e) return;
    group.remove(e.mesh); e.mesh.dispose(); v[lod] = null;
  }
  const wantNear = () => B.moored.near > 0;

  // build the geometry of one variant (full + far twin) and its meshes
  function buildVariant(v) {
    statics.get(v.kind, v.variant);
    v.built = true;
    if (wantNear()) v.near = makeEntry(v, 'near');
    v.far = makeEntry(v, 'far');
    builtN++; stat.built = builtN; dirty = true;
  }

  // ------------------------------------------------------------------ the cold rebuild of the dense index lists
  function lodOfBoat(i) { return clusters[cluOf[i]].applied; }
  function rebuild() {
    dirty = false;
    const frac = B.moored.frac, on = moored && !disabled;
    for (const v of variants) { if (v.near) v.near.n = 0; if (v.far) v.far.n = 0; }
    for (let i = 0; i < n; i++) { meshOf[i] = null; posOf[i] = -1; }
    let drawn = 0, hs = 0;
    if (on) for (let i = 0; i < n; i++) {
      const m = all[i]; if (m.hidden) { hs++; continue; }
      if (m.rank >= frac) continue;
      const lod = lodOfBoat(i); if (lod === 'cull') continue;
      const v = variants[vOf[i]]; if (!v.built) continue;
      const e = lod === 'near' ? v.near : v.far; if (!e) continue;
      e.ids[e.n] = i; meshOf[i] = e; posOf[i] = e.n; e.n++; drawn++;
    }
    stat.drawn = drawn; stat.hiddenStatic = hs;
    for (const v of variants) for (const lod of ['near', 'far']) {
      const e = v[lod]; if (!e) continue;
      const ca = e.mesh.instanceColor.array, ma = e.mesh.instanceMatrix.array;
      for (let k = 0; k < e.n; k++) {
        const i = e.ids[k], s = i * 16;
        for (let q = 0; q < 16; q++) ma[k * 16 + q] = MAT[s + q];
        ca[k * 3] = COL[i * 3]; ca[k * 3 + 1] = COL[i * 3 + 1]; ca[k * 3 + 2] = COL[i * 3 + 2];
      }
      e.mesh.count = e.n; e.mesh.visible = e.n > 0;
      e.mesh.instanceMatrix.needsUpdate = true; e.mesh.instanceColor.needsUpdate = true;
      if (e.n > 0) { e.mesh.computeBoundingSphere(); if (e.mesh.boundingSphere) e.mesh.boundingSphere.radius += 2.5; }   // rocking and the hull itself move within 2.5 m
    }
  }

  // ------------------------------------------------------------------ LOD per cluster (10 % hysteresis), at most MAX_FLIPS applied per frame
  function lodWant(c, d) {
    const near = B.moored.near, cull = B.moored.cull;
    const was = c.applied;
    if (was === 'cull') { if (d < cull * (1 - HYST)) return near > 0 && d < near * (1 - HYST) ? 'near' : 'far'; return 'cull'; }
    if (d > cull * (1 + HYST)) return 'cull';
    if (near <= 0) return 'far';
    if (was === 'near') return d > near * (1 + HYST) ? 'far' : 'near';
    return d < near * (1 - HYST) ? 'near' : 'far';
  }

  // ------------------------------------------------------------------ the 2 Hz pass: policy, keep-clear, runtime hide, player guard
  function policyPass(feed, cam) {
    policyFor(feed, preset, pol);
    if (pol.family !== family || pol.moored !== moored) {
      family = pol.family; moored = pol.moored;
      let ex = [];
      try { ex = staticExclusions(family, World); } catch (e) { ex = []; }
      applyExclusions(all, ex);
      dirty = true;
    }
    if (!moored) return;
    collectKeepClear(feed, discs, cam.x, cam.z);
    stat.hiddenRt = hideStatics(all, feed, discs, rt);
    for (let i = 0; i < n; i++) if (rt[i] !== rtPrev[i]) {
      rtPrev[i] = rt[i];
      const rock = lastT[i] >= 0;
      compose(i, rock ? sH[i] : SAFE_Y, rock ? sP[i] : 0, rock ? sR[i] : 0, 0);
      put(i);
    }
  }

  // ------------------------------------------------------------------ rocking (8.1)
  function rock(i, t, waves, red) {
    const m = all[i], bt = m.boat;
    const dtb = lastT[i] < 0 ? 1e9 : Math.max(0.001, Math.min(1, t - lastT[i]));
    lastT[i] = t;
    ride(rr, waves, m.x, m.y, m.heading, t, HL * bt.L, HW * bt.B);
    const g = G_TIED * (red ? 0.5 : 1);
    const r01 = (m.period - 3) / 3, T = 3.6 + 2.4 * r01, ph = m.phase;
    let heave = rr.y + SAFE_Y, pitch = rr.pitch * g, roll = rr.roll * g, yaw = 0;
    if (!red) {
      roll += 0.010 * Math.sin(TWO_PI * t / T + ph);
      pitch += 0.005 * Math.sin(TWO_PI * t / (1.3 * T) + 2 * ph);
      heave += 0.012 * Math.sin(TWO_PI * t / (0.8 * T) + 3 * ph);
      yaw = 0.01 * Math.sin(t / 9 + ph);
    }
    const kH = dtb > 100 ? 1 : 1 - Math.exp(-dtb / (0.10 + 0.035 * bt.L)), kA = dtb > 100 ? 1 : 1 - Math.exp(-dtb / (0.16 + 0.05 * bt.L));
    sH[i] += (heave - sH[i]) * kH; sP[i] += (pitch - sP[i]) * kA; sR[i] += (roll - sR[i]) * kA;
    compose(i, sH[i], sP[i], sR[i], yaw);
    put(i);
  }

  // ------------------------------------------------------------------ update
  function update(camPos, t, dt, waves, feed) {
    if (disabled || disposed) return;
    try {
      frame++; clock += dt || 0;
      const cx = camPos.x, cy = camPos.y, cz = camPos.z; lastCam.x = cx; lastCam.y = cy; lastCam.z = cz;
      polAcc += dt || 0;
      if (polAcc >= POLICY_DT) { polAcc = 0; policyPass(feed || {}, camPos); }
      // clusters
      let flips = 0;
      const k0 = frame % clusters.length;
      for (let q = 0; q < clusters.length; q++) {
        const c = clusters[(k0 + q) % clusters.length];
        const dx = cx - c.cx, dz = cz - c.cy;
        c.d = Math.max(0, Math.sqrt(dx * dx + cy * cy + dz * dz) - c.r);
        const w = lodWant(c, c.d); c.want = w;
        if (w !== c.applied && flips < MAX_FLIPS) { c.applied = w; flips++; dirty = true; }
      }
      stat.flips = flips;
      // one variant is built per frame, the ones a visible cluster needs first
      if (moored) { const v = variants.find(needsBuild); if (v) buildVariant(v); }
      if (dirty) rebuild();
      // rocking by distance tier
      const rk = B.moored.rock, red = !!(waves && waves.red);
      if (rk > 0 && waves && moored) {
        const r1 = rk * rk, r2 = 4 * rk * rk, mod = frame % 3;
        let rocked = 0;
        for (const v of variants) for (const lod of ['near', 'far']) {
          const e = v[lod]; if (!e) continue;
          for (let k = 0; k < e.n; k++) {
            const i = e.ids[k];
            if (rt[i]) continue;
            const mm = all[i], dx = cx - mm.x, dz = cz - mm.y, d2 = dx * dx + cy * cy + dz * dz;
            if (d2 < r1 || (d2 < r2 && (i % 3) === mod)) { rock(i, t, waves, red); rocked++; }
          }
        }
        stat.rocked = rocked;
      }
      for (const v of variants) for (const lod of ['near', 'far']) { const e = v[lod]; if (e && e.touched) { e.touched = false; e.mesh.instanceMatrix.needsUpdate = true; } }
      updateAgents(camPos, t, dt, waves, feed);
    } catch (e) { fail('update', e); }
  }
  function needsBuild(v) {
    if (v.built) return false;
    for (const i of v.boats) if (all[i].rank < B.moored.frac && !all[i].hidden && clusters[cluOf[i]].want !== 'cull') return true;
    return false;
  }
  function updateAgents() { /* B4: scenery sailors (boatlife.js) are wired here; nothing in B2b */ }

  function fail(where, e) {
    if (disabled) return;
    disabled = true; group.visible = false;
    for (const v of variants) for (const lod of ['near', 'far']) { const x = v[lod]; if (x) { x.mesh.count = 0; x.mesh.visible = false; } }
    warn('boatscenery: ' + where + ' disabled the boat scenery for this session: ' + (e && e.message));
  }

  // ------------------------------------------------------------------ presets (down only), night, stats, dispose
  function setPreset(p) {
    if (disposed || disabled) return;
    const np = presetOf(p), ni = ORDER.indexOf(np.id);
    if (ni >= 0 && ni < presetIdx) return;   // the preset only goes down in a session
    preset = np; presetIdx = ni >= 0 ? ni : presetIdx; B = boatsOf(np);
    if (!wantNear()) for (const v of variants) dropEntry(v, 'near');
    else for (const v of variants) if (v.built && !v.near) v.near = makeEntry(v, 'near');
    policyFor({ family: family || 'sail' }, preset, pol); moored = pol.moored;
    dirty = true; polAcc = 1e9;
  }
  function setNight() { /* standard materials follow the scene's lights; no lights on moored boats (spec 12.4) */ }
  function stats() {
    let meshes = 0, calls = 0, tris = 0;
    for (const v of variants) for (const lod of ['near', 'far']) { const e = v[lod]; if (e && e.mesh.visible && e.n > 0 && !disabled) { calls++; tris += e.n * e.tris; } if (e) meshes++; }
    let pending = 0; for (const c of clusters) if (c.want !== c.applied) pending++;
    return { enabled: !disabled, boats: n, drawn: stat.drawn, meshes, drawCalls: calls, triangles: Math.round(tris), clusters: clusters.length, pending: pending + (moored ? variants.filter(needsBuild).length : 0), flips: stat.flips, hiddenStatic: stat.hiddenStatic, hiddenRuntime: stat.hiddenRt, rocked: stat.rocked, built: builtN, agents: 0 };
  }
  function dispose() {
    if (disposed) return; disposed = true; disabled = true;
    if (group.parent) group.parent.remove(group);
    for (const v of variants) for (const lod of ['near', 'far']) { const e = v[lod]; if (e) { group.remove(e.mesh); e.mesh.dispose(); v[lod] = null; } }
    statics.dispose();
    group.clear();
  }
  const info = {
    enabled: true, boats: n, slots: slots.length, agents: 0,
    clusters: clusters.map(c => ({ id: c.id, n: c.boats.length, x: c.cx, y: c.cy, r: c.r })),
    variants: variants.map(v => v.key),
    get moorings() { return all; },
    lodOf(id) { const c = clusters.find(q => q.id === id); return c ? c.applied : null; },
  };
  return { group, update, setPreset, setNight, stats, info, dispose, get disabled() { return disabled; } };
}
