// KØS SEJL 3D - boatscenery.js: the boat scenery part (docs/superpowers/specs/2026-12-09-view3d-boat-scenery-design.md, sections 3, 7 (LOD, instance order), 8.1-8.4, 12).
// Step B2b: the MARINA; step B3 adds the CLUB's boats: the moorings of clubInfo.boatSlots (RIBs at jetty C, the dinghies at the slip, the two buoy boats with their floats, which swing with the wind)
// join the marina's list and run through the same renderer, the static ones (trolleys, racks, the ramp, built by club.js) are only hidden / shown here (policy flags, dock exclusions, the 2 Hz runtime hide).
// Step B2b: the MARINA. Moored boats in the real boxes (baked marinaSlots -> moorings.js placements), one InstancedMesh per (variant, LOD), rocking on the harbour
// sea state, the boatpolicy hiding (static dock exclusions, 2 Hz runtime hide, player guard). Club boats and the agents come in B3 / B4 (stub below).
//
//   createBoatScenery({ THREE, World, venue, baked, clubInfo, preset, quality, registry, onWarn })
//     -> { group, update(camPos, t, dt, waves, feed), setPreset(p), setNight(n), stats(), info, dispose() }
//
// Rank is a FILTER, never a sort key: per (variant, LOD) a dense index list of the boats that pass (rank < frac, not excluded, cluster not culled) is rebuilt on cold events
// (preset change, a cluster's LOD flip, a policy change, a variant finishing its build) and mesh.count is set from it. The pole berths (M1..M3 and the other basin piers) get their two mooring
// poles each as ONE more InstancedMesh (high and med; neighbours share a pole), a world feature that stays when a boat is hidden or the berth is empty. At most 2 clusters flip LOD per frame, and at most one
// variant is built per frame. The water's planar reflection pass (a second render of the scene from the mirrored camera) draws every boat as its FAR twin: a third mesh per variant ('mir', the far twin of the
// boats of near clusters) has count 0 in the main pass and its real count in the mirror pass, the near meshes and the poles have count 0 there (onBeforeRender / onAfterRender), so a reflection costs ~60 triangles a boat. Crash-safe: create and update are wrapped; the first throw disables the part for the session (onWarn, never a closed 3D view). No shadows.
// Allocation-free in the steady state (scratch objects and typed arrays below).
// Step B4a: the AGENTS (boatlife.js, spec 10): scenery sailors, motor and fishing boats that sail the bay and the Sound. The part owns their lifecycle (2 Hz keep-clear discs, region activation, one spawn per frame outside the view
// cone, despawn rules, ONE class preloaded at a time through registry.preload: a class that is not loaded is never spawned, so the generic model is never shown) and steps them every frame; it draws nothing of them itself.
// `agents.list` (every live Agent) and `agents.vessels` (the motor / fish agents' `b` as vessels-layer elements) are read by view3d/index.js, which builds the models with registry.make (a private view map keyed by the agent, sharing
// boatView / wake / spray / dispose with the feed's boats) and renders the vessels through layers/vessels.js. An agent is never in feed.boats or KOS.Boats, emits no KOS.Events, touches no KOS.Rules / Track / Storage.
// Step B4b: index.js draws the crews (the nearest agents.crewed agents within lod2 by boatlife.pickNearest, lodFor / beyondCrew as for the feed's boats), the wakes (agents.wakes), the 15 Hz pose beyond lod2 and the model pool; the part only supplies the agents and their flags.
import { slotsFromBaked, placeMoorings, staticExclusions, applyExclusions, hiddenByExclusions, hashStr, mulberry32 } from './moorings.js';
import { createPolicy, policyFor, createKeepClear, collectKeepClear, hideStatics, trafficBlocked } from './boatpolicy.js';
import * as BL from './boatlife.js';
import { ride } from './layers/common.js';
import { createStatics, VARIANTS as STATIC_VARIANTS, encodeCover } from './boats/static.js';
import { PRESETS, ORDER } from './quality.js';

const G_TIED = 0.55;                 // 8.1: tied up, the lines and neighbours damp the motion
const HL = 0.45, HW = 0.4;           // ride() half-length / half-width as fractions of L and B
const LODS = ['near', 'far', 'mir'];   // mir: the far twins of the boats of near clusters, drawn in the water's mirror pass only
const HYST = 0.1;                    // LOD hysteresis
const MAX_FLIPS = 2;                 // clusters whose LOD may change per frame
const POLICY_DT = 0.5;               // 2 Hz: policy, keep-clear discs, runtime hide
const TWO_PI = Math.PI * 2;
const SAFE_Y = -0.04;                // 8.1: heave = ride.y - 0.04

// ------------------------------------------------------------------ mooring poles (a pæleboks has two wooden poles per berth; neighbours share them)
const POLE_R = 0.13, POLE_TOP = 1.9, POLE_BOTTOM = -1.0, POLE_WOOD = 0x6a5a48, POLE_CAP = 0xcdbfa6, POLE_DEDUPE = 0.8;
function poleGeometry(THREE) {
  const N = 6, pos = [], nor = [], col = [], wood = new THREE.Color(POLE_WOOD), pale = new THREE.Color(POLE_CAP);
  const ring = (y, r, a0) => { const o = []; for (let i = 0; i < N; i++) { const a = a0 + i / N * Math.PI * 2; o.push([Math.cos(a) * r, y, Math.sin(a) * r]); } return o; };
  const tri = (p, q, r, c) => { const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2]; let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; nx /= l; ny /= l; nz /= l; for (const v of [p, q, r]) { pos.push(v[0], v[1], v[2]); nor.push(nx, ny, nz); col.push(c.r, c.g, c.b); } };
  const band = (y0, y1, r0, r1, c) => { const A = ring(y0, r0, 0), B = ring(y1, r1, 0); for (let i = 0; i < N; i++) { const k = (i + 1) % N; tri(A[i], B[i], B[k], c); tri(A[i], B[k], A[k], c); } };   // outward winding (counter-clockwise seen from outside)
  band(POLE_BOTTOM, POLE_TOP - 0.15, POLE_R * 1.08, POLE_R, wood);       // the shaft, weathered dark wood
  band(POLE_TOP - 0.15, POLE_TOP, POLE_R * 1.15, POLE_R * 1.15, pale);   // the pale top cap
  const T = ring(POLE_TOP, POLE_R * 1.15, 0); for (let i = 1; i < N - 1; i++) tri(T[0], T[i + 1], T[i], pale);   // the lid
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeBoundingSphere();
  return g;
}
/** The pole positions of a pole berth row: two per box (centre of the berth end +- gap / 2 sideways), poles within 0.8 m of one another are the same pole. Flat [x, y, ...]. */
export function polePositions(rowSlots) {
  const out = [];
  for (const sl of rowSlots) {
    const cx = sl.x + sl.ax * (sl.depth - 0.4), cy = sl.y + sl.ay * (sl.depth - 0.4), lx = -sl.ay, ly = sl.ax;
    for (const sg of [-1, 1]) {
      const px = cx + lx * sg * sl.gap / 2, py = cy + ly * sg * sl.gap / 2;
      let dup = false; for (let k = 0; k < out.length && !dup; k += 2) dup = Math.hypot(out[k] - px, out[k + 1] - py) < POLE_DEDUPE;
      if (!dup) out.push(px, py);
    }
  }
  return out;
}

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
  const info = { enabled: false, boats: 0, clusters: [], agents: 0, agentList: [] };
  return { group, update() {}, setPreset() {}, setNight() {}, stats: () => ({ enabled: false, boats: 0, drawn: 0, meshes: 0, drawCalls: 0, triangles: 0, clusters: 0, pending: 0, agents: 0 }), info, dispose() { if (group.parent) group.parent.remove(group); }, agents: { list: [], vessels: [] }, spawnAgent() { return null; }, disabled: true };
}

function clubMooring(r) {   // a club slot record (club.js info.boatSlots.moorings) as a mooring of the renderer
  const R = mulberry32(hashStr('club:' + r.id));
  const m = { slot: { row: 'club:' + r.grp, kind: 'club', hostId: 'club' }, boat: { kind: r.kind, variant: r.variant, L: r.L, B: r.B, hull: r.hull, cover: -1, cov: -1, bowIn: false, side: 0 }, x: r.x, y: r.y, heading: r.heading, rank: 0, phase: R() * TWO_PI, period: 3 + 3 * R(), hidden: false, club: r };
  if (r.swing) { m.heading = 0; m.x = r.buoy.x - Math.sin(0) * r.back; m.y = r.buoy.y + Math.cos(0) * r.back; r.sw = r.buoy.x * 0.13 + r.buoy.y * 0.07; r.hInit = false; r.h = 0; }
  return m;
}

function build(o, warn) {
  const { THREE, World, baked } = o;
  if (!World || World.variant !== 'true' || !baked || !Array.isArray(baked.marinaSlots) || !baked.marinaSlots.length) return null;   // the legacy map has no real marina
  let preset = presetOf(o.preset), presetIdx = Math.max(0, ORDER.indexOf(preset.id));
  let B = boatsOf(preset);

  const group = new THREE.Group(); group.name = 'boat-scenery';
  const statics = createStatics(), material = statics.material;
  const slots = slotsFromBaked(baked.marinaSlots);
  const marina = placeMoorings(slots, 1);       // every boat of `high`: lower presets filter by rank
  const nM = marina.length, cb = o.clubInfo && o.clubInfo.boatSlots || null, cs = cb ? cb.statics : [];
  const all = marina.slice();
  for (const r of (cb ? cb.moorings : [])) all.push(clubMooring(r));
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
  const meshOf = new Array(n).fill(null), posOf = new Int32Array(n).fill(-1), mirOf = new Array(n).fill(null), mposOf = new Int32Array(n).fill(-1);
  const clusters = [], cluIdx = new Map(), variants = [], varIdx = new Map();
  const _c = new THREE.Color();
  all.forEach((m, i) => {
    const row = m.slot.row;
    let ci = cluIdx.get(row);
    if (ci === undefined) { ci = clusters.length; cluIdx.set(row, ci); clusters.push({ id: row, boats: [], cx: 0, cy: 0, r: 0, want: 'cull', applied: 'cull', d: 1e9, club: !!m.club }); }
    cluOf[i] = ci; clusters[ci].boats.push(i);
    const key = m.boat.kind + ':' + m.boat.variant;
    let vi = varIdx.get(key);
    if (vi === undefined) {
      const dm = dimsOf(m.boat.kind, m.boat.variant); if (!dm) throw new Error('no static variant ' + key);
      vi = variants.length; varIdx.set(key, vi);
      variants.push({ key, kind: m.boat.kind, variant: m.boat.variant, L: dm.L, B: dm.B, boats: [], geo: null, built: false, near: null, far: null, mir: null });
    }
    vOf[i] = vi; variants[vi].boats.push(i);
    const v = variants[vi];
    SCL[i * 3] = m.boat.B / v.B; SCL[i * 3 + 2] = m.boat.L / v.L; SCL[i * 3 + 1] = (SCL[i * 3] + SCL[i * 3 + 2]) / 2;
    _c.setHex(m.boat.hull); COL[i * 3] = m.boat.cov >= 0 ? encodeCover(_c.r, m.boat.cov) : _c.r; COL[i * 3 + 1] = _c.g; COL[i * 3 + 2] = _c.b;   // sloops: the cover colour index rides in the fraction bits of r
  });
  for (const v of variants) v.clubOnly = v.boats.every(i => i >= nM);   // the club's own variants (RIBs, H-boat, covered Optimist, buoy float): no far twin in the mirror pass
  for (const c of clusters) {   // bounding circle of the boats of a cluster (nearest point = centre distance - r)
    let sx = 0, sy = 0; for (const i of c.boats) { sx += all[i].x; sy += all[i].y; }
    c.cx = sx / c.boats.length; c.cy = sy / c.boats.length;
    for (const i of c.boats) c.r = Math.max(c.r, Math.hypot(all[i].x - c.cx, all[i].y - c.cy) + all[i].boat.L / 2);
    if (c.club && c.boats.some(i => all[i].club.swing)) c.r += 12;   // a boat on a buoy swings round it (back <= L / 2 + 1.2)
  }

  // ------------------------------------------------------------------ poles of the pole berths (every slot of the row, occupied or empty)
  const poleOf = clusters.map(() => null); let poleTotal = 0;
  { const rowSlots = new Map(); for (const sl of slots) if (sl.kind === 'box' && !/^M[45]$/.test(sl.hostId)) { let l = rowSlots.get(sl.row); if (!l) rowSlots.set(sl.row, l = []); l.push(sl); }
    for (const [row, l] of rowSlots) { const ci = cluIdx.get(row); if (ci === undefined) continue; poleOf[ci] = polePositions(l); poleTotal += poleOf[ci].length / 2; } }
  let poleMesh = null, poleGeo = null, poleMat = null, poleCount = 0, poleTris = 0;
  function makePoles() {
    if (!poleTotal) return;
    poleGeo = poleGeometry(THREE); poleTris = poleGeo.getAttribute('position').count / 3;
    poleMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 }); poleMat.name = "boat-scenery-poles"; poleMat.emissive.setHex(0x1c1814);   // a floor of light: the shaded side of a pole is never black
    poleMesh = new THREE.InstancedMesh(poleGeo, poleMat, poleTotal);
    poleMesh.name = 'boat-poles'; poleMesh.castShadow = false; poleMesh.receiveShadow = false; poleMesh.frustumCulled = true; poleMesh.count = 0; poleMesh.visible = false;
    group.add(poleMesh);
    let saved = -1;   // not in the reflection (a pole's mirror image is a few pixels)
    poleMesh.onBeforeRender = (r, sc, camera) => { if (isMirror(camera)) { saved = poleMesh.count; poleMesh.count = 0; } };
    poleMesh.onAfterRender = () => { if (saved >= 0) { poleMesh.count = saved; saved = -1; } };
  }

  // ------------------------------------------------------------------ scratch (no allocation in update)
  const _pos = new THREE.Vector3(), _scl = new THREE.Vector3(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _m = new THREE.Matrix4();
  const rr = { y: 0, pitch: 0, roll: 0 };
  const pol = createPolicy(), discs = createKeepClear();
  const exS = new Uint8Array(cs.length), rtS = new Uint8Array(cs.length), swingIdx = []; let clubKey = '';
  for (let i = nM; i < n; i++) if (all[i].club.swing) swingIdx.push(i);
  /** Is the club mooring shown under the policy flags and the preset's counts (ribs / buoy / slip boats)? The slip count includes the 2 ramp boats of club.js (drawn at high and med). */
  function clubShown(r) {
    const f = pol.club, cl = B.club || PRESETS.high.boats.club;
    if (r.grp === 'jetties') return f.jetties && r.idx < cl.ribs;
    if (r.grp === 'buoy') return f.buoys && r.idx < cl.buoy;
    return f.slip && r.idx < Math.max(0, cl.slip - (preset.id === 'low' ? 0 : 2));
  }
  const rankOff = i => { const m = all[i]; return m.club ? !clubShown(m.club) : m.rank >= B.moored.frac; };
  let frame = 0, clock = 0, polAcc = 1e9, disabled = false, disposed = false, family = null, moored = true;
  let dirty = true, builtN = 0, lastCam = { x: 0, y: 0, z: 0 }, lastCamRef = null;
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
    const w = mirOf[i]; if (w) { const b = w.mesh.instanceMatrix.array, q = mposOf[i] * 16; for (let k = 0; k < 16; k++) b[q + k] = MAT[s + k]; w.touched = true; }
  }

  // ------------------------------------------------------------------ meshes: one InstancedMesh per (variant, LOD)
  // the planar reflection renders the scene a second time from a camera that is not the view's: that pass takes the far twins (see the header)
  // update() must receive the live camera.position object (index.js does): the main camera is excluded by identity, anything else at the same x/z with another y is the mirror pass
  const isMirror = camera => !!camera && !!lastCamRef && camera.position !== lastCamRef && Math.abs(camera.position.x - lastCamRef.x) < 0.5 && Math.abs(camera.position.z - lastCamRef.z) < 0.5 && Math.abs(camera.position.y - lastCamRef.y) > 0.02;
  function makeEntry(v, lod) {
    const geo = lod === 'near' ? statics.full(v.kind, v.variant) : statics.far(v.kind, v.variant);   // far and mir: the far twin
    const cap = v.boats.length;
    const mesh = new THREE.InstancedMesh(geo, material, cap);
    mesh.name = 'boats-' + v.key + '-' + lod; mesh.castShadow = false; mesh.receiveShadow = false; mesh.frustumCulled = true; mesh.count = 0; mesh.visible = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    group.add(mesh);
    const e = { mesh, lod, ids: new Int32Array(cap), n: 0, touched: false, saved: -1, tris: (geo.index ? geo.index.count : geo.getAttribute('position').count) / 3 };
    if (lod === 'near') {
      mesh.onBeforeRender = (r, sc, camera) => { if (isMirror(camera)) { e.saved = mesh.count; mesh.count = 0; } };
      mesh.onAfterRender = () => { if (e.saved >= 0) { mesh.count = e.saved; e.saved = -1; } };
    } else if (lod === 'far' && v.clubOnly) {   // the club's far boats (300 m away and more) are not mirrored: their reflection is a few pixels and every variant is a draw call
      mesh.onBeforeRender = (r, sc, camera) => { if (isMirror(camera)) { e.saved = mesh.count; mesh.count = 0; } };
      mesh.onAfterRender = () => { if (e.saved >= 0) { mesh.count = e.saved; e.saved = -1; } };
    } else if (lod === 'mir') {   // drawn in the mirror pass only
      mesh.onBeforeRender = (r, sc, camera) => { if (isMirror(camera)) mesh.count = e.n; };
      mesh.onAfterRender = () => { mesh.count = 0; };
    }
    return e;
  }
  function dropEntry(v, lod) {   // lod: 'near' (also its mirror twin) | 'far'
    if (lod === 'near') { const w = v.mir; if (w) { group.remove(w.mesh); w.mesh.dispose(); v.mir = null; } }
    const e = v[lod]; if (!e) return;
    group.remove(e.mesh); e.mesh.dispose(); v[lod] = null;
  }
  const wantNear = () => B.moored.near > 0;

  // build the geometry of one variant (full + far twin) and its meshes
  function buildVariant(v) {
    statics.far(v.kind, v.variant);   // the full twin is built only when a mesh asks for it (never at low)
    v.built = true;
    if (wantNear()) { v.near = makeEntry(v, 'near'); v.mir = makeEntry(v, 'mir'); }
    v.far = makeEntry(v, 'far');
    builtN++; stat.built = builtN; dirty = true;
  }

  // ------------------------------------------------------------------ the cold rebuild of the dense index lists
  function lodOfBoat(i) { return clusters[cluOf[i]].applied; }
  function rebuild() {
    dirty = false;
    const on = moored && !disabled;
    for (const v of variants) { if (v.near) v.near.n = 0; if (v.far) v.far.n = 0; if (v.mir) v.mir.n = 0; }
    for (let i = 0; i < n; i++) { meshOf[i] = null; posOf[i] = -1; mirOf[i] = null; mposOf[i] = -1; }
    let drawn = 0, hs = 0;
    if (!disabled) for (let i = 0; i < n; i++) {
      const m = all[i]; if (!m.club && !on) continue;
      if (m.hidden) { hs++; continue; }
      if (rankOff(i)) continue;
      const lod = lodOfBoat(i); if (lod === 'cull') continue;
      const v = variants[vOf[i]]; if (!v.built) continue;
      const e = lod === 'near' ? v.near : v.far; if (!e) continue;
      e.ids[e.n] = i; meshOf[i] = e; posOf[i] = e.n; e.n++; drawn++;
      if (lod === 'near' && v.mir) { const w = v.mir; w.ids[w.n] = i; mirOf[i] = w; mposOf[i] = w.n; w.n++; }   // the same boat as its far twin, for the reflection
    }
    stat.drawn = drawn; stat.hiddenStatic = hs;
    rebuildPoles(on);
    for (const v of variants) for (const lod of LODS) {
      const e = v[lod]; if (!e) continue;
      const ca = e.mesh.instanceColor.array, ma = e.mesh.instanceMatrix.array;
      for (let k = 0; k < e.n; k++) {
        const i = e.ids[k], s = i * 16;
        for (let q = 0; q < 16; q++) ma[k * 16 + q] = MAT[s + q];
        ca[k * 3] = COL[i * 3]; ca[k * 3 + 1] = COL[i * 3 + 1]; ca[k * 3 + 2] = COL[i * 3 + 2];
      }
      e.mesh.count = e.n; e.mesh.visible = e.n > 0;
      e.mesh.instanceMatrix.needsUpdate = true; e.mesh.instanceColor.needsUpdate = true;
      if (e.n > 0) { e.mesh.computeBoundingSphere(); if (e.mesh.boundingSphere) e.mesh.boundingSphere.radius += 2.5; }   // (counts the first mesh.count instances: set above); rocking and the hull itself move within 2.5 m
      if (lod === 'mir') e.mesh.count = 0;   // the mirror pass raises it (onBeforeRender)
    }
  }

  function rebuildPoles(on) {   // poles of every cluster that is not culled, at high and med (low drops them); a berth keeps its poles when its boat is hidden or absent
    if (!poleMesh) return;
    let k = 0; const want = on && B.moored.near > 0;
    if (want) for (let ci = 0; ci < clusters.length; ci++) {
      const P = poleOf[ci]; if (!P || clusters[ci].applied === 'cull') continue;
      for (let q = 0; q < P.length; q += 2) { _pos.set(P[q], 0, P[q + 1]); _m.makeTranslation(_pos.x, 0, _pos.z); _m.toArray(poleMesh.instanceMatrix.array, k * 16); k++; }
    }
    poleCount = k; poleMesh.count = k; poleMesh.visible = k > 0; poleMesh.instanceMatrix.needsUpdate = true;
    if (k > 0) { poleMesh.computeBoundingSphere(); if (poleMesh.boundingSphere) poleMesh.boundingSphere.radius += 3; }
  }

  // ------------------------------------------------------------------ LOD per cluster (10 % hysteresis), at most MAX_FLIPS applied per frame
  function lodWant(c, d) {
    const near = B.moored.near, cull = c.club && B.club ? B.club.cull : B.moored.cull;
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
    const ck = pol.club.park + '' + pol.club.slip + pol.club.jetties + pol.club.buoys;
    if (pol.family !== family || pol.moored !== moored || ck !== clubKey) {
      const famChanged = pol.family !== family;
      family = pol.family; moored = pol.moored; clubKey = ck;
      if (famChanged || !cluIdxDone) {
        let ex = [];
        try { ex = staticExclusions(family, World); } catch (e) { ex = []; }
        applyExclusions(all, ex);
        for (let i = 0; i < cs.length; i++) exS[i] = hiddenByExclusions(cs[i], ex) ? 1 : 0;
        cluIdxDone = true;
      }
      dirty = true;
    }
    collectKeepClear(feed, discs, cam.x, cam.z);
    agentsPolicy(feed, cam);
    stat.hiddenRt = hideStatics(all, feed, discs, rt);
    for (let i = 0; i < n; i++) if (rt[i] !== rtPrev[i]) {
      rtPrev[i] = rt[i];
      const rock = lastT[i] >= 0;
      compose(i, rock ? sH[i] : SAFE_Y, rock ? sP[i] : 0, rock ? sR[i] : 0, 0);
      put(i);
    }
    if (cs.length) {   // the static club boats (club.js): policy flags, dock exclusions and the runtime hide
      hideStatics(cs, feed, discs, rtS);
      const f = pol.club; let h = 0;
      for (let i = 0; i < cs.length; i++) { const r = cs[i], off = !(r.grp === 'slipRamp' ? f.slip : f.park) || exS[i] === 1 || rtS[i] === 1; if (off) h++; r.setHidden(off); }
      stat.hiddenClub = h;
    }
  }
  let cluIdxDone = false;

  // ------------------------------------------------------------------ rocking (8.1)
  function rock(i, t, waves, red) {
    const m = all[i], bt = m.boat;
    const dtb = lastT[i] < 0 ? 1e9 : Math.max(0.001, Math.min(1, t - lastT[i]));
    lastT[i] = t;
    ride(rr, waves, m.x, m.y, m.heading, t, HL * bt.L, HW * bt.B);
    const g = (m.club && m.club.g ? m.club.g : G_TIED) * (red ? 0.5 : 1);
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
  function update(camPos, t, dt, waves, feed, fwd) {
    if (disabled || disposed) return;
    try {
      frame++; clock += dt || 0;
      const cx = camPos.x, cy = camPos.y, cz = camPos.z; lastCam.x = cx; lastCam.y = cy; lastCam.z = cz; lastCamRef = camPos;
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
      { const v = variants.find(needsBuild); if (v) buildVariant(v); }
      if (dirty) rebuild();
      // rocking by distance tier
      const rk = B.moored.rock, red = !!(waves && waves.red);
      swingStep(cx, cy, cz, t, dt || 0, waves, red, rk, feed);
      if (rk > 0 && waves && (moored || n > nM)) {
        const r1 = rk * rk, r2 = 4 * rk * rk, mod = frame % 3;
        let rocked = 0;
        for (const v of variants) for (const lod of ['near', 'far']) {
          const e = v[lod]; if (!e) continue;
          for (let k = 0; k < e.n; k++) {
            const i = e.ids[k];
            if (rt[i] || (i >= nM && all[i].club.swing)) continue;
            const mm = all[i], dx = cx - mm.x, dz = cz - mm.y, d2 = dx * dx + cy * cy + dz * dz;
            if (d2 < r1 || (d2 < r2 && (i % 3) === mod)) { rock(i, t, waves, red); rocked++; }
          }
        }
        stat.rocked = rocked;
      }
      for (const v of variants) for (const lod of LODS) { const e = v[lod]; if (e && e.touched) { e.touched = false; e.mesh.instanceMatrix.needsUpdate = true; } }
      updateAgents(camPos, t, dt, feed, fwd);
    } catch (e) { fail('update', e); }
  }
  function needsBuild(v) {
    if (v.built) return false;
    for (const i of v.boats) if ((all[i].club || moored) && !rankOff(i) && !all[i].hidden && clusters[cluOf[i]].want !== 'cull') return true;
    return false;
  }
  // ------------------------------------------------------------------ boats on the buoys (spec 8.2): heading = the wind's 'from' direction, 8 s low-pass, +- 6 degrees slow wander; the boat lies astern of its buoy (position follows), the float stays
  const wrapPi = a => { a %= TWO_PI; return a > Math.PI ? a - TWO_PI : a < -Math.PI ? a + TWO_PI : a; };
  function windFrom(feed) { const w = feed && feed.wind; const d = w ? (w.dir != null ? w.dir : w.base && w.base.dir) : null; return typeof d === 'number' && d === d ? d : null; }
  function swingStep(cx, cy, cz, t, dt, waves, red, rk, feed) {
    if (!swingIdx.length) return;
    const wd = windFrom(feed), k = dt > 0 ? 1 - Math.exp(-dt / 8) : 0, mod = frame % 3;
    for (let q = 0; q < swingIdx.length; q++) {
      const i = swingIdx[q], m = all[i], r = m.club;
      if (wd !== null) { if (!r.hInit) { r.h = wd; r.hInit = true; } else r.h += wrapPi(wd - r.h) * k; }
      m.heading = r.h + 0.1 * Math.sin(t / 11 + r.sw);
      m.x = r.buoy.x - Math.sin(m.heading) * r.back; m.y = r.buoy.y + Math.cos(m.heading) * r.back;
      if (m.hidden || rt[i] || clusters[cluOf[i]].applied === 'cull' || !clubShown(r)) continue;
      const dx = cx - m.x, dz = cz - m.y, d2 = dx * dx + cy * cy + dz * dz;
      if (rk > 0 && waves && (d2 < rk * rk || (d2 < 4 * rk * rk && (i % 3) === mod))) rock(i, t, waves, red);
      else { compose(i, sH[i], sP[i], sR[i], 0); put(i); }
    }
  }
  // ------------------------------------------------------------------ the agents (B4a, spec 10)
  const registry = o.registry && typeof o.registry.preload === 'function' && typeof o.registry.has === 'function' ? o.registry : null;
  const venueObj = typeof o.venue === 'string' ? World.get(o.venue) : o.venue;
  const AGL = [], VES = [], QUEUE = [];                       // live agents, the vessel agents' elements, group followers waiting for their frame
  const badClass = new Set(); let preloading = null, nextN = 1, spawnWait = 0, playerDisc = -1;
  const crng = mulberry32(hashStr('agents:class')), spRng = { s: hashStr('agents:spawn') }, spOut = { x: 0, y: 0, heading: 0 };
  const act = { bay: false, sound: false };
  const isWater = (x, y, minDepth) => !World.isLand(venueObj, x, y) && World.depthAt(venueObj, x, y) >= (minDepth || 0);
  const wOut = { dir: 0, speed: 0 };
  let curWind = null;
  const windA = { at(x, y, out) {   // the mode's own wind at the agent's position (radians FROM, knots); a plain { base } wind (node tests) is read as it is
    const w = curWind, r = w && typeof w.at === 'function' ? w.at(x, y) : w && (w.base || w), q = out || wOut;
    q.dir = r && typeof r.dir === 'number' ? r.dir : 0; q.speed = r && typeof r.speed === 'number' ? r.speed : 0; return q;
  } };
  const plr = { x: 0, y: 0, vx: 0, vy: 0, r: 70 };
  const env = { wind: windA, isWater, keepClear: discs, nClear: 0, camera: { x: 0, y: 0 }, forward: { x: 0, y: 0 }, player: null, others: AGL, nOthers: 0, regionActive: true, now: 0 };
  let agentCap = 0;
  const hasRegistry = () => !!registry;

  /** 2 Hz: the policy's traffic cap, which regions the camera activates, the start-line zone discs of a race, the race rule on the live agents, the index of the player's own disc. */
  function agentsPolicy(feed, cam) {
    agentCap = o.traffic === true && hasRegistry() && typeof pol.traffic === 'number' ? Math.min(pol.traffic, B.agents.max) : 0;
    // the start line of a race: nothing within 300 m of it (the course box + 250 m is already tiled into the discs by collectKeepClear): discs of 310 m every 150 m along it, traffic-only (t = 1)
    const kp = pol.keep;
    if (agentCap > 0 && kp.on) {
      const len = Math.hypot(kp.bx - kp.ax, kp.by - kp.ay), steps = Math.max(1, Math.min(12, Math.ceil(len / 150)));
      for (let k = 0; k <= steps && discs.n < discs.length; k++) { const d = discs[discs.n++], u = k / steps; d.x = kp.ax + (kp.bx - kp.ax) * u; d.y = kp.ay + (kp.by - kp.ay) * u; d.r = kp.startR + 10; d.t = 1; }
    }
    playerDisc = -1; const me = feed && feed.me;
    if (me) for (let i = 0; i < discs.n; i++) if (discs[i].t === 1 && Math.abs(discs[i].x - me.x) < 0.5 && Math.abs(discs[i].y - me.y) < 0.5) { playerDisc = i; break; }
    // the regions: grown by 450 m round the camera, but none in the marina basin or with the camera on land (the basin is for the moored boats and the player's lessons)
    let basin = agentCap <= 0;
    if (!basin) {
      for (let i = 0; i < clusters.length && !basin; i++) { const c = clusters[i]; if (!c.club && c.d < 120) basin = true; }
      if (!basin && World.isLand(venueObj, cam.x, cam.z)) basin = true;
    }
    for (const id of BL.REGION_IDS) act[id] = !basin && BL.regionActive(id, cam.x, cam.z);
    if (kp.on) for (let i = 0; i < AGL.length; i++) { const a = AGL[i]; if (!a.ghost && trafficBlocked(pol, feed, a.b.x, a.b.y)) ghost(a, 'race'); }
  }
  function ghost(a, why) { a.ghost = true; a.state = 'ghost'; a.ghostT = 0; a.ghostWhy = why; a.b.speed = 0; }

  function addAgent(a) {
    AGL.push(a);
    if (a.kind === 'vessel') { const b = a.b, c = a.c; b.kind = a.cls; b.L = c.length; b.B = c.beam; b.color = c.colors.hull; VES.push(b); }
  }
  function removeAgent(i) {
    const a = AGL[i]; AGL.splice(i, 1);
    if (a.kind === 'vessel') { const k = VES.indexOf(a.b); if (k >= 0) VES.splice(k, 1); }
    for (let j = 0; j < AGL.length; j++) if (AGL[j].leader === a) { AGL[j].leader = null; AGL[j].wn = 0; }
    a.view = null;
  }
  /** The registry's optional `warm(id)`: the first build of a class is the slow one, so it is done as soon as the class is here (in idle time, see index.js), before the first agent of it is due. */
  function warm(id) { if (registry.warm) { try { registry.warm(id); } catch (e) { /* only an optimisation */ } } }
  /** A class is usable when it is loaded (vessels have no model file here). One class is requested at a time; a class that stays unloaded after its request is dropped for the session. */
  function loaded(id) {
    if (BL.VESSELS[id]) return true;
    if (registry.has(id)) { warm(id); return true; }
    if (!preloading && !badClass.has(id)) {
      let p; try { p = registry.preload([id]); } catch (e) { p = null; }
      preloading = Promise.resolve(p).then(() => {}, () => {}).then(() => { preloading = null; if (!registry.has(id)) badClass.add(id); else warm(id); });
    }
    return false;
  }
  function regionCount(id) { let n = 0; for (let i = 0; i < AGL.length; i++) if (AGL[i].region === id) n++; return n; }
  function chooseClass(region) {
    const cl = BL.classesFor(region, preset.id).filter(c => !badClass.has(c));
    if (!cl.length) return null;
    let want = cl[0], best = 1e9;   // the class with the fewest boats alive (ties and the order by the seeded draw): a mix, not four of a kind
    for (let k = 0; k < cl.length; k++) { let n = 0; for (let i = 0; i < AGL.length; i++) if (AGL[i].cls === cl[k]) n++; const sc = n + crng() * 0.9; if (sc < best) { best = sc; want = cl[k]; } }
    if (loaded(want)) return want;
    for (let k = 0; k < cl.length; k++) if (cl[k] !== want && (BL.VESSELS[cl[k]] || registry.has(cl[k]))) return cl[k];   // meanwhile a class that is already here
    return null;
  }
  /** At most one agent enters per frame: a waiting group follower, else a new one (a leader and 1-2 Optimist followers count as the first of up to 3 frames). */
  function trySpawn(dt) {
    if (QUEUE.length) { addAgent(QUEUE.shift()); return; }
    if (spawnWait > 0) { spawnWait -= dt; return; }
    if (AGL.length >= agentCap) return;
    let region = null, br = 2;
    for (const id of BL.REGION_IDS) { if (!act[id]) continue; const cnt = regionCount(id), pop = BL.popFor(id, preset.id); if (cnt >= pop) continue; if (cnt / pop < br) { br = cnt / pop; region = id; } }
    if (!region) return;
    const cls = chooseClass(region);
    if (!cls) { spawnWait = 0.5; return; }
    const sp = { region, classId: cls, preset: preset.id, rng: spRng };
    if (!BL.spawnPoint(sp, env, spOut) || trafficBlocked(pol, curFeed, spOut.x, spOut.y)) { spawnWait = 0.4; return; }
    const room = Math.min(agentCap, BL.popFor(region, preset.id)) - AGL.length;
    const nf = region === 'bay' && cls === 'opti' && room >= 2 && crng() < 0.5 ? Math.min(room - 1, 1 + (crng() < 0.5 ? 1 : 0)) : 0;
    const od = { classId: cls, region, n: nextN, slot: AGL.length, x: spOut.x, y: spOut.y, heading: spOut.heading };
    const grp = nf ? BL.createGroup(od, nf) : [BL.createAgent(od)];
    nextN += grp.length;
    addAgent(grp[0]); for (let i = 1; i < grp.length; i++) QUEUE.push(grp[i]);
  }
  let curFeed = null;
  function updateAgents(camPos, t, dt, feed, fwd) {
    if (!registry) return;
    curFeed = feed; curWind = feed && feed.wind;
    const d = dt > 0.1 ? 0.1 : dt || 0, me = feed && feed.me;
    env.camera.x = camPos.x; env.camera.y = camPos.z; env.now = t;
    if (fwd) { env.forward.x = fwd.x; env.forward.y = fwd.z; } else { env.forward.x = 0; env.forward.y = 0; }
    env.nClear = discs.n;
    if (me && playerDisc >= 0) { discs[playerDisc].x = me.x; discs[playerDisc].y = me.y; }
    if (me && !me.hidden && playerDisc >= 0) { plr.x = me.x; plr.y = me.y; plr.vx = me.vx || 0; plr.vy = me.vy || 0; plr.r = discs[playerDisc].r; env.player = plr; } else env.player = null;
    env.nOthers = AGL.length;
    for (let i = 0; i < AGL.length; i++) { const a = AGL[i]; env.regionActive = act[a.region]; BL.stepAgent(a, d, env); if (a.ghost && a.kind === 'vessel') { const k = VES.indexOf(a.b); if (k >= 0) VES.splice(k, 1); } }   // a ghosted vessel leaves the vessels layer at once (a sailing agent is hidden the same way)
    const cap = Math.min(agentCap, B.agents.max);
    for (let i = AGL.length - 1; i >= 0; i--) { const a = AGL[i]; env.regionActive = act[a.region]; if (BL.shouldDespawn(a, env, preset.id, i, cap)) removeAgent(i); }
    env.regionActive = true;
    if (agentCap > 0 && d > 0) trySpawn(d);
  }
  /** Tests and tools: an agent at a given place (no region, camera or cone rules); the model still needs its class to be loaded (index.js builds it on the next frame). */
  function spawnAgent(a) {
    const ag = BL.createAgent(Object.assign({ n: nextN++ }, a));
    if (a && a.keep) ag.keep = true;
    addAgent(ag); return ag;
  }
  /** Tests and tools: an Optimist training group (a leader and nFollow followers, 1-2) through the same path as the automatic spawn; keep: the agents skip the cap shrink and the inactive-region rule. */
  function spawnGroup(a, nFollow) {
    const grp = BL.createGroup(Object.assign({ n: nextN, classId: 'opti', region: 'bay' }, a), nFollow || 1);
    nextN += grp.length;
    for (const g of grp) { if (a && a.keep) g.keep = true; addAgent(g); }
    return grp;
  }
  function countRoot(root, out) {
    if (!root) return;
    root.traverseVisible(ob => {
      if (!(ob.isMesh || ob.isPoints || ob.isLine || ob.isSprite) || !ob.geometry && !ob.isSprite) return;
      out.calls++;
      const g = ob.geometry; if (g && !ob.isPoints) out.tris += (g.index ? g.index.count : g.getAttribute('position') ? g.getAttribute('position').count : 0) / 3;
    });
  }

  function fail(where, e) {
    if (disabled) return;
    disabled = true; group.visible = false;
    for (const v of variants) for (const lod of LODS) { const x = v[lod]; if (x) { x.mesh.count = 0; x.mesh.visible = false; x.n = 0; } }
    if (poleMesh) { poleMesh.count = 0; poleMesh.visible = false; }
    AGL.length = 0; VES.length = 0; QUEUE.length = 0;   // index.js drops the agents' views on the next frame
    warn('boatscenery: ' + where + ' disabled the boat scenery for this session: ' + (e && e.message));
  }

  // ------------------------------------------------------------------ presets (down only), night, stats, dispose
  function setPreset(p) {
    if (disposed || disabled) return;
    const np = presetOf(p), ni = ORDER.indexOf(np.id);
    if (ni >= 0 && ni < presetIdx) return;   // the preset only goes down in a session
    preset = np; presetIdx = ni >= 0 ? ni : presetIdx; B = boatsOf(np);
    if (!wantNear()) { for (const v of variants) dropEntry(v, 'near'); for (const c of clusters) if (c.applied === 'near') c.applied = 'far'; }   // boats of a cluster that was near must not vanish while its LOD catches up
    else for (const v of variants) if (v.built && !v.near) { v.near = makeEntry(v, 'near'); if (!v.mir) v.mir = makeEntry(v, 'mir'); }
    policyFor({ family: family || 'sail' }, preset, pol); moored = pol.moored;
    dirty = true; polAcc = 1e9;
  }
  function setNight() { /* standard materials follow the scene's lights; no lights on moored boats (spec 12.4) */ }
  function stats() {
    let meshes = 0, calls = 0, tris = 0;
    let mirCalls = 0, mirTris = 0;
    for (const v of variants) for (const lod of LODS) { const e = v[lod]; if (!e) continue; meshes++; if (!e.mesh.visible || e.n === 0 || disabled) continue; if (lod === 'mir') { mirCalls++; mirTris += e.n * e.tris; } else { calls++; tris += e.n * e.tris; } }
    if (poleMesh && poleMesh.visible && poleCount > 0 && !disabled) { calls++; tris += poleCount * poleTris; }
    const ag = { calls: 0, tris: 0 };   // the agents' models (their navigation light meshes included) count in the draw budget
    for (let i = 0; i < AGL.length; i++) { const a = AGL[i]; if (a.ghost) continue; const vw = a.view || a.b.view; if (vw) countRoot(vw.root, ag); }
    calls += ag.calls; tris += ag.tris;
    let pending = 0; for (const c of clusters) if (c.want !== c.applied) pending++;
    return { enabled: !disabled, boats: nM, clubBoats: n - nM, clubHidden: stat.hiddenClub || 0, drawn: stat.drawn, meshes, drawCalls: calls, triangles: Math.round(tris), clusters: clusters.length, pending: pending + variants.filter(needsBuild).length, flips: stat.flips, hiddenStatic: stat.hiddenStatic, hiddenRuntime: stat.hiddenRt, rocked: stat.rocked, built: builtN, poles: poleCount, mirrorCalls: mirCalls, mirrorTriangles: Math.round(mirTris), agents: AGL.length, agentCalls: ag.calls, agentTriangles: Math.round(ag.tris) };
  }
  function dispose() {
    if (disposed) return; disposed = true; disabled = true;
    AGL.length = 0; VES.length = 0; QUEUE.length = 0;
    if (group.parent) group.parent.remove(group);
    for (const v of variants) for (const lod of LODS) { const e = v[lod]; if (e) { group.remove(e.mesh); e.mesh.dispose(); v[lod] = null; } }
    if (poleMesh) { group.remove(poleMesh); poleMesh.dispose(); poleMesh = null; }
    if (poleGeo) { poleGeo.dispose(); poleGeo = null; }
    if (poleMat) { poleMat.dispose(); poleMat = null; }
    statics.dispose();
    group.clear();
  }
  makePoles();
  const info = {
    enabled: true, boats: nM, slots: slots.length,
    get agents() { let n = 0; for (let i = 0; i < AGL.length; i++) if (!AGL[i].ghost) n++; return n; },
    get agentList() { return AGL; }, get activeRegions() { return { bay: act.bay, sound: act.sound }; }, get agentCap() { return agentCap; },
    clusters: clusters.map(c => ({ id: c.id, n: c.boats.length, x: c.cx, y: c.cy, r: c.r })),
    variants: variants.map(v => v.key), poles: poleTotal,
    get moorings() { return marina; },
    /** The marina moorings that are drawn right now as far as the policy goes (not hidden by the dock exclusions, the 2 Hz runtime hide or the preset's rank filter; the LOD is not looked at). */
    visibleMoorings() { const out = []; if (!moored || disabled) return out; for (let i = 0; i < nM; i++) if (!all[i].hidden && !rt[i] && !rankOff(i)) out.push(all[i]); return out; },
    get clubMoorings() { return all.slice(nM); },
    get clubStatics() { return cs; },
    policy: pol,
    lodOf(id) { const c = clusters.find(q => q.id === id); return c ? c.applied : null; },
  };
  return { group, update, setPreset, setNight, stats, info, dispose, agents: { list: AGL, vessels: VES }, spawnAgent, spawnGroup, get disabled() { return disabled; } };
}
