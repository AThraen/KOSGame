// KØS SEJL 3D - layers/jets.js: the `jets` layer (modes spec 3.2 and 9.8): the water guns of the Søslag duel.
//   layer { key, type: 'jets', data } with data = a live object of the mode (getters over its state, nothing copied):
//     { pool: KOS.Soslag pool, boats: [me, opp], wind (for the stream end), held, aim, land, locked }
//     held / aim / land / locked: the player's SKYD button held, the solved aim ({ ok }), the landing point ({ x, y, hit }) and the lock of the gun (the 2D aim line, read the same way)
// What is drawn, per boat: ONE hose ribbon from KOS.Soslag.streamJets(pool, boat, buf) (the same runs and the same ordering as the 2D hose: streamRunEnd, streamLive): the nozzle at gunPos(boat)
// (height C.Z0) when the stream is connected, then the parcels newest first, then the stream end from KOS.Soslag.streamEnd (the oldest parcel flown on a little); the strip is a cross of two
// quads (one flat, one upright) so it reads from any side, its width follows the age of the water (thick at the nozzle, thin and fading to the end), a Catmull-Rom curve through the points
// (1 / 2 / 3 steps by preset). 1-3 droplets per parcel (the 2D dropCount: high 3, med 2, low 1; reduced motion 1). A small brass nozzle on a stand at gunPos with a pump handle that works while
// the stream is connected. The aim line (only while SKYD is held): a dotted line from the nozzle to the landing point, green when the aim hits the crew, orange when it falls short, grey while
// the gun is locked, with a ring at the landing point.
// Impacts: S.fxImpacts does not exist, so the layer sees a jet's `live` flip to false between two frames (the pool swap-removes it, the object keeps its last state) and splashes at
// the water point where it ended: a ring that grows and fades, and (not on low, not with reduced motion) a few droplets thrown up.
// Everything is cosmetic; the layer never writes to the mode. update() allocates nothing per frame (fixed buffers, scratch vectors).
import * as THREE from '../vendor/three.module.min.js';
import { removeFrom, makeKit, ride } from './common.js';

const CN = 80, CN3 = CN * 3 + 2, TOTP = 400, RUNS = 8, RING_N = 10, BURST_N = 30, JET_MAX = 64;
const W0 = 0.17, W1 = 0.04, FADE = 1.25;               // ribbon width at the nozzle / at FADE seconds of age (m)
const RING_LIFE = 0.6, BURST_G = 9.8, AIM_DOTS = 28;
const reduced = () => { try { return !!globalThis.KOS.Storage.settings().reducedMotion; } catch (e) { return false; } };
const hash = (a, b) => { const x = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453; return x - Math.floor(x); };

/** Droplets per parcel: the 2D dropCount by preset id (high 3, med 2, low 1), one under reduced motion. */
export function dropsFor(presetId, red) { const n = presetId === 'high' ? 3 : presetId === 'med' ? 2 : 1; return red ? Math.min(1, n) : n; }
/** Ribbon half-width factor at an age (s): 1 at the nozzle down to W1 / W0. Exported for the tests. */
export function widthAt(age) { const f = Math.min(1, Math.max(0, age) / FADE); return W0 + (W1 - W0) * f; }

export function create(_THREE, ctx) {
  const SL = () => globalThis.KOS.Soslag;
  const group = new THREE.Group();
  group.name = 'layer:jets';
  ctx.scene.add(group);
  const kit = makeKit(THREE);
  const buf = [[], []];                                             // per boat: the stream's jets newest first (reused every frame)
  const CX = new Float64Array(CN + 2), CY = new Float64Array(CN + 2), CZ = new Float64Array(CN + 2), CA = new Float64Array(CN + 2);
  const DX = new Float64Array(CN3), DY = new Float64Array(CN3), DZ = new Float64Array(CN3), DA = new Float64Array(CN3);
  const tmpT = new THREE.Vector3(), tmpS = new THREE.Vector3(), tmpV = new THREE.Vector3();
  const stats = [0, 1].map(() => ({ runs: 0, points: 0, live: false, first: { x: 0, y: 0, z: 0 }, end: { x: 0, y: 0, z: 0, t: 0 }, verts: 0 }));
  const info = { impacts: 0, rings: 0, parcels: 0, droplets: 0, aim: false, aimColor: 0 };

  // ---- the hose ribbons (one dynamic mesh per boat)
  const ribbonMat = kit.mat('ribbon', () => new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true }));
  function makeRibbon() {
    const g = new THREE.BufferGeometry(), pos = new THREE.BufferAttribute(new Float32Array(TOTP * 4 * 3), 3), col = new THREE.BufferAttribute(new Float32Array(TOTP * 4 * 4), 4), idx = new THREE.BufferAttribute(new Uint16Array(TOTP * 12), 1);
    pos.setUsage(THREE.DynamicDrawUsage); col.setUsage(THREE.DynamicDrawUsage); idx.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', pos); g.setAttribute('color', col); g.setIndex(idx); g.setDrawRange(0, 0);
    const m = new THREE.Mesh(g, ribbonMat); m.frustumCulled = false; m.renderOrder = 8; m.name = 'hose'; group.add(m);
    return { mesh: m, pos, col, idx, nv: 0, ni: 0 };
  }
  const ribbons = [makeRibbon(), makeRibbon()];

  // ---- droplets of the parcels (and of the splashes): one Points object
  const NDROP = JET_MAX * 3 + BURST_N;
  const dropGeo = new THREE.BufferGeometry(), dropPos = new THREE.BufferAttribute(new Float32Array(NDROP * 3), 3);
  dropPos.setUsage(THREE.DynamicDrawUsage); dropGeo.setAttribute('position', dropPos);
  const dropMat = kit.mat('drops', () => new THREE.PointsMaterial({ color: 0xeaf6ff, size: 0.13, sizeAttenuation: true, transparent: true, opacity: 0.85, depthWrite: false, fog: true }));
  const drops = new THREE.Points(dropGeo, dropMat); drops.frustumCulled = false; drops.renderOrder = 9; drops.name = 'drops'; group.add(drops);
  for (let i = 0; i < NDROP; i++) dropPos.setXYZ(i, 0, -1000, 0);
  const burst = Array.from({ length: BURST_N }, () => ({ on: false, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, life: 0 }));
  let burstN = 0;

  // ---- splash rings
  const ringGeo = kit.geo('ring', () => { const g = new THREE.RingGeometry(0.82, 1, 28); g.rotateX(-Math.PI / 2); return g; });
  const rings = Array.from({ length: RING_N }, () => {
    const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0xf2fbff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide, fog: true }));
    m.visible = false; m.frustumCulled = false; m.renderOrder = 7; m.name = 'splash'; group.add(m);
    return { mesh: m, t0: -9, on: false, big: false };
  });
  let ringNext = 0;
  function spawnRing(x, y, big, t, h) {
    const r = rings[ringNext++ % RING_N];
    r.on = true; r.t0 = t; r.big = big; r.mesh.visible = true; r.mesh.position.set(x, h + 0.1, y);
  }

  // ---- impact detection: a jet's live flag flipping to false between two frames
  const seen = new Map();                                           // jet -> { live, x, y, z, seq }
  function detect(pool, t, waves) {
    const red = reduced();
    for (let i = 0; i < pool.jets.length; i++) {
      const j = pool.jets[i];
      let r = seen.get(j);
      if (!r) { r = { live: j.live, x: j.x, y: j.y, z: j.z, seq: j.seq }; seen.set(j, r); }
      const recycled = r.live && j.live && j.seq !== r.seq; // died and was launched again between two frames (the pool hands the dead object to the next jet): the old one ended where it was last seen
      if ((r.live && !j.live) || recycled) {
        let x = r.x, y = r.y, z = r.z;
        if (recycled) { /* last seen */ } else if (j.z <= 0 && j.pz > 0) { const u = j.pz / Math.max(j.pz - j.z, 1e-9); x = j.px + (j.x - j.px) * u; y = j.py + (j.y - j.py) * u; z = 0; } // the water point of the last step
        else if (j.seq === r.seq) { x = j.x; y = j.y; z = Math.max(0, j.z); }                                                                               // ended on the crew or the hull: where it stopped
        info.impacts++;
        const h = waves.height(x, y, t);
        spawnRing(x, y, z > 0.1, t, h);
        if (!red && presetId() !== 'low') for (let k = 0; k < 3; k++) {
          const b = burst[burstN++ % BURST_N], a = hash(j.seq, k + 3) * 6.283, s = 0.6 + hash(j.seq, k + 9) * 1.4;
          b.on = true; b.x = x; b.y = y; b.z = Math.max(0.15, z); b.vx = Math.cos(a) * s; b.vy = Math.sin(a) * s; b.vz = 1.6 + hash(j.seq, k + 5) * 1.6; b.life = 0.55;
        }
      }
      r.live = j.live; r.x = j.x; r.y = j.y; r.z = j.z; r.seq = j.seq;
    }
  }
  const presetId = () => { try { const p = ctx.quality && ctx.quality(); return (p && p.id) || 'high'; } catch (e) { return 'high'; } };

  // ---- the nozzles
  const brass = kit.std(0xc9a24a, 0.35, { metalness: 0.8 }), steel = kit.std(0x4a5058, 0.5, { metalness: 0.4 });
  const nozzles = [0, 1].map(() => {
    const g = new THREE.Group(); g.name = 'gun'; group.add(g);
    const stand = new THREE.Mesh(kit.geo('stand', () => new THREE.CylinderGeometry(0.03, 0.045, 0.5, 8)), steel); stand.position.y = -0.3; g.add(stand);
    const barrelPivot = new THREE.Group(); g.add(barrelPivot);
    const barrel = new THREE.Mesh(kit.geo('barrel', () => { const c = new THREE.CylinderGeometry(0.025, 0.04, 0.34, 8); c.rotateX(-Math.PI / 2); c.translate(0, 0, -0.14); return c; }), brass); barrelPivot.add(barrel);
    const tip = new THREE.Mesh(kit.geo('tip', () => { const c = new THREE.CylinderGeometry(0.03, 0.02, 0.07, 8); c.rotateX(-Math.PI / 2); c.translate(0, 0, -0.34); return c; }), brass); barrelPivot.add(tip);
    const pumpPivot = new THREE.Group(); pumpPivot.position.set(0, -0.12, 0.04); g.add(pumpPivot);
    const handle = new THREE.Mesh(kit.geo('handle', () => { const c = new THREE.BoxGeometry(0.03, 0.03, 0.26); c.translate(0, 0, 0.12); return c; }), steel); pumpPivot.add(handle);
    return { g, barrelPivot, pumpPivot, pump: 0 };
  });
  const rideSt = [{ y: 0, pitch: 0, roll: 0 }, { y: 0, pitch: 0, roll: 0 }];

  // ---- the aim line
  const aimGeo = new THREE.BufferGeometry(), aimPos = new THREE.BufferAttribute(new Float32Array(AIM_DOTS * 3), 3);
  aimPos.setUsage(THREE.DynamicDrawUsage); aimGeo.setAttribute('position', aimPos);
  const aimMat = new THREE.PointsMaterial({ color: 0x50eb96, size: 0.2, sizeAttenuation: true, transparent: true, opacity: 0.95, depthWrite: false, fog: false });
  const aimPts = new THREE.Points(aimGeo, aimMat); aimPts.frustumCulled = false; aimPts.renderOrder = 10; aimPts.name = 'aimline'; aimPts.visible = false; group.add(aimPts);
  const landRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: 0x50eb96, transparent: true, opacity: 0.8, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  landRing.visible = false; landRing.frustumCulled = false; landRing.renderOrder = 10; landRing.name = 'landring'; group.add(landRing);

  /** Fill one ribbon from the dense points (DX, DY, DZ, DA; n of them): a cross of a flat and an upright quad per segment. Returns nothing; the ribbon counters advance. */
  function emitRun(rb, n, waves, t, endFade) {
    if (n < 2 || rb.nv + n * 4 > TOTP * 4) return;
    const base = rb.nv, P = rb.pos.array, Cc = rb.col.array, I = rb.idx.array;
    for (let i = 0; i < n; i++) {
      const x = DX[i], z = DY[i], y = waves.height(x, z, t) + Math.max(0, DZ[i]);
      const a = Math.max(0, i - 1), c = Math.min(n - 1, i + 1);
      const ya = waves.height(DX[a], DY[a], t) + Math.max(0, DZ[a]), yc = waves.height(DX[c], DY[c], t) + Math.max(0, DZ[c]);
      tmpT.set(DX[c] - DX[a], yc - ya, DY[c] - DY[a]);
      if (tmpT.lengthSq() < 1e-12) tmpT.set(0, 0, -1); else tmpT.normalize();
      tmpS.set(-tmpT.z, 0, tmpT.x);                                   // tangent x up: the flat side
      if (tmpS.lengthSq() < 1e-8) tmpS.set(1, 0, 0); else tmpS.normalize();
      tmpV.crossVectors(tmpS, tmpT).normalize();                      // the upright side
      const w = widthAt(DA[i]) / 2, f = Math.min(1, DA[i] / FADE), al = (0.92 - 0.62 * f) * (i === n - 1 ? endFade : 1), v = (base + i * 4) * 3, cv = (base + i * 4) * 4;
      P[v] = x - tmpS.x * w; P[v + 1] = y - tmpS.y * w; P[v + 2] = z - tmpS.z * w;
      P[v + 3] = x + tmpS.x * w; P[v + 4] = y + tmpS.y * w; P[v + 5] = z + tmpS.z * w;
      P[v + 6] = x - tmpV.x * w; P[v + 7] = y - tmpV.y * w; P[v + 8] = z - tmpV.z * w;
      P[v + 9] = x + tmpV.x * w; P[v + 10] = y + tmpV.y * w; P[v + 11] = z + tmpV.z * w;
      for (let k = 0; k < 4; k++) { Cc[cv + k * 4] = 0.72 + 0.28 * (1 - f); Cc[cv + k * 4 + 1] = 0.9 + 0.1 * (1 - f); Cc[cv + k * 4 + 2] = 1; Cc[cv + k * 4 + 3] = al; }
      if (i < n - 1) {
        const a0 = base + i * 4, b0 = a0 + 4;
        let q = rb.ni;
        I[q++] = a0; I[q++] = a0 + 1; I[q++] = b0 + 1; I[q++] = a0; I[q++] = b0 + 1; I[q++] = b0;
        I[q++] = a0 + 2; I[q++] = a0 + 3; I[q++] = b0 + 3; I[q++] = a0 + 2; I[q++] = b0 + 3; I[q++] = b0 + 2;
        rb.ni = q;
      }
    }
    rb.nv += n * 4;
  }
  /** Catmull-Rom through the m control points (CX, CY, CZ, CA) into the dense arrays with SUB steps per span; returns the dense count. */
  function densify(m, SUB) {
    let d = 0;
    const cr = (A, i, a, c, u, u2, u3) => 0.5 * (2 * A[i] + (-A[a] + A[i + 1]) * u + (2 * A[a] - 5 * A[i] + 4 * A[i + 1] - A[c]) * u2 + (-A[a] + 3 * A[i] - 3 * A[i + 1] + A[c]) * u3);
    for (let i = 0; i < m - 1; i++) {
      const a = Math.max(0, i - 1), c = Math.min(m - 1, i + 2);
      for (let k = 0; k < SUB; k++) {
        const u = k / SUB, u2 = u * u, u3 = u2 * u;
        DX[d] = cr(CX, i, a, c, u, u2, u3); DY[d] = cr(CY, i, a, c, u, u2, u3); DZ[d] = cr(CZ, i, a, c, u, u2, u3); DA[d++] = CA[i] + (CA[i + 1] - CA[i]) * u;
      }
    }
    DX[d] = CX[m - 1]; DY[d] = CY[m - 1]; DZ[d] = CZ[m - 1]; DA[d++] = CA[m - 1];
    return d;
  }

  let lastT = null;
  return {
    group, kit, stats, info,
    /** Parcels drawn: the pool's live jets (both guns). */
    get count() { return info.parcels; },
    get rings() { return rings; },
    get ribbons() { return ribbons; },
    get nozzles() { return nozzles; },
    get drops() { return drops; },
    get aimLine() { return aimPts; },
    get landRing() { return landRing; },
    update(layer, t, dt, waves) {
      const d = layer.data, sl = SL();
      if (!d || !d.pool || !sl) return;
      const pool = d.pool, boats = d.boats || [], pid = presetId(), red = reduced(), nd = dropsFor(pid, red), SUB = pid === 'high' ? 3 : pid === 'med' ? 2 : 1;
      if (lastT === null) lastT = t;
      const step = Math.max(0, Math.min(0.1, t - lastT)); lastT = t;
      detect(pool, t, waves);
      // ---- ribbons
      for (let bi = 0; bi < 2; bi++) {
        const b = boats[bi], rb = ribbons[bi], st = stats[bi];
        rb.nv = 0; rb.ni = 0; st.runs = 0; st.points = 0; st.live = false;
        if (!b) { rb.mesh.visible = false; continue; }
        const tgt = boats[1 - bi], out = buf[bi], n = sl.streamJets(pool, b, out);
        for (let i0 = 0; i0 < n && st.runs < RUNS;) {
          const i1 = sl.streamRunEnd(out, n, i0);
          let m = 0;
          const nozzleRun = i0 === 0 && sl.streamLive(out, n);
          if (nozzleRun) { const g = sl.gunPos(b); CX[m] = g.x; CY[m] = g.y; CZ[m] = sl.CFG.Z0; CA[m] = 0; m++; st.live = true; }
          for (let i = i0; i < i1 && m < CN; i++) { const j = out[i]; CX[m] = j.x; CY[m] = j.y; CZ[m] = Math.max(0, j.z); CA[m] = j.age; m++; }
          const old = out[i1 - 1], te = sl.streamEnd(old, d.wind, tgt), E = sl.SJ;
          CX[m] = E.x; CY[m] = E.y; CZ[m] = Math.max(0, E.z); CA[m] = old.age + te; m++;
          if (i0 === 0) { st.end.x = E.x; st.end.y = E.y; st.end.z = Math.max(0, E.z); st.end.t = te; }
          const dn = densify(m, SUB);
          if (st.runs === 0) { st.first.x = DX[0]; st.first.y = DY[0]; st.first.z = DZ[0]; }
          emitRun(rb, dn, waves, t, 0.5);
          st.runs++; st.points += dn;
          i0 = i1;
        }
        st.verts = rb.nv;
        rb.mesh.visible = rb.nv > 0;
        rb.mesh.geometry.setDrawRange(0, rb.ni);
        rb.pos.needsUpdate = true; rb.col.needsUpdate = true; rb.idx.needsUpdate = true;
      }
      // ---- droplets of the parcels, then of the splashes
      let np = 0;
      for (let i = 0; i < pool.n && np < JET_MAX * 3; i++) {
        const j = pool.jets[i], h = waves.height(j.x, j.y, t);
        for (let k = 0; k < nd; k++) {
          const ox = (hash(j.seq, k) - 0.5) * 0.5, oz = (hash(j.seq, k + 4) - 0.5) * 0.5, oy = (hash(j.seq, k + 8) - 0.35) * 0.3;
          dropPos.setXYZ(np++, j.x + ox, h + Math.max(0.05, j.z + oy), j.y + oz);
        }
      }
      info.parcels = pool.n; info.droplets = np;
      for (let i = np; i < JET_MAX * 3; i++) dropPos.setXYZ(i, 0, -1000, 0);
      for (let i = 0; i < BURST_N; i++) {
        const b = burst[i], k = JET_MAX * 3 + i;
        if (b.on) {
          b.life -= step; b.vz -= BURST_G * step; b.x += b.vx * step; b.y += b.vy * step; b.z += b.vz * step;
          if (b.life <= 0 || b.z < 0) b.on = false;
        }
        if (b.on) dropPos.setXYZ(k, b.x, waves.height(b.x, b.y, t) + b.z, b.y); else dropPos.setXYZ(k, 0, -1000, 0);
      }
      dropPos.needsUpdate = true;
      // ---- splash rings
      let nr = 0;
      for (const r of rings) {
        if (!r.on) continue;
        const k = (t - r.t0) / RING_LIFE;
        if (k >= 1 || k < 0) { r.on = false; r.mesh.visible = false; continue; }
        const rad = red ? (r.big ? 1.2 : 0.8) : (r.big ? 0.4 + 1.5 * k : 0.25 + 1.1 * k);
        r.mesh.scale.set(rad, 1, rad); r.mesh.material.opacity = 0.7 * (1 - k); nr++;
      }
      info.rings = nr;
      // ---- nozzles
      for (let bi = 0; bi < 2; bi++) {
        const b = boats[bi], nz = nozzles[bi];
        if (!b || !b.cls) { nz.g.visible = false; continue; }
        nz.g.visible = true;
        const g = sl.gunPos(b), L = b.cls.length;
        ride(rideSt[bi], waves, g.x, g.y, b.heading, t, L / 2, (b.cls.beam || 2) / 2);
        nz.g.position.set(g.x, rideSt[bi].y + sl.CFG.Z0 - 0.02, g.y);
        nz.g.rotation.set(0, 0, 0);
        nz.barrelPivot.rotation.set(0.35, -(b.gunAz != null ? b.gunAz : b.heading), 0, 'YXZ');
        const on = stats[bi].live;
        nz.pump += step * (on ? 1 : 0); // the handle works while the stream is connected (frozen time under reduced motion: it only tilts)
        nz.pumpPivot.rotation.x = on ? (red ? -0.3 : Math.sin(nz.pump * 18) * 0.35 - 0.1) : 0;
      }
      // ---- the aim line (the player's SKYD): nozzle -> landing point
      const me = boats[0], ok = !!(d.held && d.aim && d.land && me && me.cls);
      aimPts.visible = landRing.visible = ok;
      info.aim = ok;
      if (ok) {
        const g = sl.gunPos(me), z0 = sl.CFG.Z0, lz = d.land.hit ? 1.2 : 0, h0 = waves.height(g.x, g.y, t), h1 = waves.height(d.land.x, d.land.y, t);
        for (let i = 0; i < AIM_DOTS; i++) { const u = (i + 0.5) / AIM_DOTS; aimPos.setXYZ(i, g.x + (d.land.x - g.x) * u, h0 + (h1 - h0) * u + z0 + (lz - z0) * u, g.y + (d.land.y - g.y) * u); }
        aimPos.needsUpdate = true;
        const col = d.locked ? 0xbec8d7 : d.aim.ok ? 0x50eb96 : 0xff9a3d;
        info.aimColor = col; aimMat.color.setHex(col); landRing.material.color.setHex(col);
        landRing.position.set(d.land.x, h1 + 0.12, d.land.y); landRing.scale.set(0.9, 1, 0.9);
      }
    },
    dispose() {
      for (const rb of ribbons) { rb.mesh.geometry.dispose(); removeFrom(rb.mesh); }
      dropGeo.dispose(); aimGeo.dispose(); removeFrom(drops); removeFrom(aimPts);
      for (const r of rings) { r.mesh.material.dispose(); removeFrom(r.mesh); }
      landRing.material.dispose(); aimMat.dispose(); removeFrom(landRing);
      for (const n of nozzles) removeFrom(n.g);
      seen.clear(); removeFrom(group); kit.dispose();
    },
  };
}
