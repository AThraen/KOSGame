// KØS SEJL 3D - boats/kit.js: the shared boat kit of every non-Optimist model (modes spec 6.2). opti.js stays the reference model and does not import it.
//   loft(L, stations)            hull from a table of stations [{f, half, keel, sheer}] (f 0 = bow, 1 = stern): outer/inner skins, deck panels, sheer outline, water mask
//   sail(shape, opts)            a cambered, twisting four-corner sail (the Optimist's math generalised): luff on the mast, bubble and flog from rig.sailState, telltales, mast bend
//   jib(shape, opts)             the same cloth on a forestay with its own sheet angle (b.jibAng, b.jibLuffing)
//   kite(kind, areaM2, opts)     spinnaker / gennaker cloth patch (packed, full, collapsing)
//   crewFigure(opts)             an articulated figure (hips, torso, head, arms, legs) posed from rig.createBodyPoser points
//   numberTexture(text, ...)     the sail-number canvas texture (class letters + number, optional window panel); null when there is no DOM (node tests)
//   lowModel(spec)               (boats/lowmodel.js) lit hull with a pointed bow, a mast line and one sail triangle for far AI boats
//   buildPerson(kit, kind, opts)  (M4) a low-poly figure for the people layer: swimmer, coach, mob dummy, SUP, flamingo float, dock-hand
//   makeMaterials(colors)        one material set per model (so ghosting one boat never touches another)
//   buildDinghy(opts, M)         the builder every class model shares: tera/ilca (una rig), zest, feva (main + jib, crew figures, gennaker), 29er (trapeze, turtle), hboat, j70 (fin keel, coachroof,
//                                spinnaker pole / retractable bowsprit, rail crew); M is the class description
//   railBody(o) trapezePose(...) prism(...) finKeel(...) railBox(...)   keelboat and crew helpers (M3)
// Boat-local frame: origin mid-hull on the waterline, -Z = bow, +X = starboard, +Y = up.
import * as THREE from '../vendor/three.module.min.js';
import { lowModel } from './lowmodel.js';
import { clothGrain } from './grain.js';
import { stretch, hullPose, sailState, createCockpitBody, createBodyPoser, shoulderHand } from '../rig.js';
import { createSailor, looksFor, poseAnchors, newAnchors, newTargets, newPoseState, helmHike, railSit, crewSide, crossing, trapeze, bowHoist, floating, waveCoupling, lodFor, beyondCrew } from '../sailors/index.js';

// The classes whose crews are skinned sailors (R8a dinghies, R8b the 29er, hboat and j70, R8c the player's own body in first person too); the RIB and the Optimist build their own sailors (boats/rib.js, opti.js).
const SAILOR_CLASSES = { tera: 1, ilca: 1, zest: 1, feva: 1, '29er': 1, hboat: 1, j70: 1 };

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

// ------------------------------------------------------------------ materials
export function makeMaterials(colors) {
  colors = colors || {};
  const std = (color, roughness, extra) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness }, extra || {}));
  const m = {
    hull: std(colors.hull || '#ffffff', 0.35), interior: std(0xbfc4c2, 0.8), deck: std(colors.deck || '#eeeeee', 0.6, { side: THREE.DoubleSide }),
    sole: std(0xc8ccc6, 0.95), grey: std(0x7d8186, 0.6), wood: std(0xb07a45, 0.55), alu: std(0xc9ccd0, 0.35, { metalness: 0.8 }), black: std(0x1d1f22, 0.6),
    strap: std(0x23408a, 0.8), keel: std(0x2c3036, 0.6), rope: std(0xe8e2d0, 0.9), trim: std(colors.trim || '#1f5fbf', 0.5), blade: std(0x2e5f9e, 0.5), carbon: std(0x24272b, 0.5),
  };
  m.all = () => Object.keys(m).filter(k => k !== 'all').map(k => m[k]);
  return m;
}

/** Dispose every geometry, map and material below `root` and detach it. Sailor meshes (userData.sailor, sailors/index.js) are skipped: their geometry and materials are shared and refcounted, freed only by sailor.dispose(). */
export function disposeTree(root) {
  root.traverse(o => {
    if (o.userData && o.userData.sailor) return;
    if (o.geometry) o.geometry.dispose();
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { if (m.map) m.map.dispose(); m.dispose(); });
  });
  if (root.parent) root.parent.remove(root);
}

/** Ghost look: translucent, no depth write. The water mask (colorWrite false) is left alone, and so are sailor meshes (userData.sailor): they share materials with other boats' crews and are ghosted only through sailor.setGhost. */
export function ghostTree(root, on) {
  root.traverse(o => {
    if (o.userData && o.userData.sailor) return;
    if (o.isMesh && o.material && o.material.colorWrite !== false) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => { m.transparent = on; m.opacity = on ? 0.5 : 1; m.depthWrite = !on; m.needsUpdate = true; });
  });
}

// ------------------------------------------------------------------ hull loft
function hermite(pts, key, f) {
  const n = pts.length;
  if (f <= pts[0].f) return pts[0][key];
  if (f >= pts[n - 1].f) return pts[n - 1][key];
  let i = 0; while (i < n - 2 && f > pts[i + 1].f) i++;
  const a = pts[i], b = pts[i + 1], h = b.f - a.f, t = (f - a.f) / h;
  const slope = j => { const p = pts[Math.max(0, j - 1)], q = pts[Math.min(n - 1, j + 1)]; return q.f === p.f ? 0 : (q[key] - p[key]) / (q.f - p.f); };
  const m0 = slope(i) * h, m1 = slope(i + 1) * h, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * a[key] + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * b[key] + (t3 - t2) * m1;
}

/** loft(L, stations, { chine = 0.8 }) -> { halfAt, keelAt, sheerAt, zAt, outer(), inner(), deck(panels), outline(n), length, beam }. */
export function loft(L, stations, o) {
  const chineK = (o && o.chine) || 0.8, S = 32;
  const st = stations.slice().sort((a, b) => a.f - b.f);
  const halfAt = f => Math.max(0, hermite(st, 'half', f)), keelAt = f => hermite(st, 'keel', f), sheerAt = f => hermite(st, 'sheer', f);
  const zAt = f => -L / 2 + f * L;
  let beam = 0; for (let i = 0; i <= 64; i++) beam = Math.max(beam, halfAt(i / 64) * 2);
  const out = { halfAt, keelAt, sheerAt, zAt, length: L, beam };
  out.outer = () => hullGeometry(false);
  out.inner = () => hullGeometry(true);
  function hullGeometry(inner) {
    const pos = [];
    const tri = (a, b, c) => { if (!inner) pos.push(...a, ...c, ...b); else pos.push(...a, ...b, ...c); };
    const quad = (a, b, c, d) => { tri(a, b, c); tri(a, c, d); };
    for (let side = -1; side <= 1; side += 2) {
      for (let i = 0; i < S; i++) {
        const f0 = i / S, f1 = (i + 1) / S;
        const s0 = [side * halfAt(f0), sheerAt(f0), zAt(f0)], s1 = [side * halfAt(f1), sheerAt(f1), zAt(f1)];
        const c0 = [side * halfAt(f0) * chineK, keelAt(f0) + 0.025, zAt(f0)], c1 = [side * halfAt(f1) * chineK, keelAt(f1) + 0.025, zAt(f1)];
        const k0 = [0, keelAt(f0), zAt(f0)], k1 = [0, keelAt(f1), zAt(f1)];
        if (side > 0) { quad(s0, c0, c1, s1); quad(c0, k0, k1, c1); } else { quad(s0, s1, c1, c0); quad(c0, c1, k1, k0); }
      }
    }
    for (const f of [0, 1]) { // transoms (a pointed bow has none: zero-area triangles)
      const z = zAt(f), sgn = f === 0 ? 1 : -1, h = halfAt(f);
      const P = [[-h, sheerAt(f), z], [-h * chineK, keelAt(f) + 0.025, z], [0, keelAt(f), z], [h * chineK, keelAt(f) + 0.025, z], [h, sheerAt(f), z]];
      for (let i = 1; i < P.length - 1; i++) { if (sgn > 0) tri(P[0], P[i + 1], P[i]); else tri(P[0], P[i], P[i + 1]); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  }
  /** Deck panels [{f0, f1, w0, w1}]: strips of width w (a width >= the half beam covers the whole beam) along both sheers, slightly crowned. */
  out.deck = (panels, crown) => {
    crown = crown == null ? 0.025 : crown;
    const pos = [];
    for (const p of panels) {
      const n = Math.max(2, Math.ceil((p.f1 - p.f0) * 24));
      for (let i = 0; i < n; i++) {
        const fa = p.f0 + (p.f1 - p.f0) * i / n, fb = p.f0 + (p.f1 - p.f0) * (i + 1) / n;
        const wa = p.w0 + (p.w1 - p.w0) * i / n, wb = p.w0 + (p.w1 - p.w0) * (i + 1) / n;
        for (const side of [-1, 1]) {
          const pt = (f, w, inner) => { const h = halfAt(f), x = inner ? Math.max(0, h - w) : h; return [side * x, sheerAt(f) + 0.004 + crown * (1 - x / Math.max(h, 1e-3)), zAt(f)]; };
          const A = pt(fa, wa, false), B = pt(fb, wb, false), C = pt(fb, wb, true), D = pt(fa, wa, true);
          pos.push(...A, ...D, ...C, ...A, ...C, ...B);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return g;
  };
  /** The sheer outline polygon (water mask), counter-clockwise seen from above. */
  out.outline = (n = 28) => {
    const pts = [];
    for (let i = 0; i <= n; i++) { const f = i / n; pts.push(new THREE.Vector2(halfAt(f), zAt(f))); }
    for (let i = n; i >= 0; i--) { const f = i / n; pts.push(new THREE.Vector2(-halfAt(f), zAt(f))); }
    return pts;
  };
  /** A colourless mesh at sheer height that keeps the water out of the hull (render order 1, no colour write), like the Optimist's. */
  out.mask = y => {
    const m = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape(out.outline().map(p => new THREE.Vector2(p.x, -p.y)))).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ colorWrite: false }));
    m.position.y = y; m.renderOrder = 1; return m;
  };
  out.rail = (side, r, mat) => {
    const pts = [];
    for (let i = 0; i <= 24; i++) { const f = i / 24; pts.push(new THREE.Vector3(side * (halfAt(f) + 0.008), sheerAt(f) + 0.008, zAt(f))); }
    return new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 48, r, 6, false), mat);
  };
  return out;
}

// ------------------------------------------------------------------ textures
/** The sail face: cloth, panel seams, tapes, class stripe, the nation letters and number from "DEN 123", an optional window panel. null without a DOM. */
export function numberTexture(text, trim, back, o) {
  if (typeof document === 'undefined') return null;
  o = o || {};
  const raw = String(text == null ? '' : text).trim(), sm = /^([A-Za-z]{1,3})\s+(\S+)$/.exec(raw);
  const nat = sm ? sm[1].toUpperCase() : 'DEN', num = sm ? sm[2] : raw;
  const c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  g.drawImage(clothGrain(o.cloth || '#f7f7f2'), 0, 0);   // the cloth and its grain: built once per colour (per-pixel noise on every sail cost ~10 ms a sail, the agent spawn hitch of B4b)
  g.strokeStyle = 'rgba(150,150,140,0.55)'; g.lineWidth = 2.5;
  for (let k = 1; k < 7; k++) { const y = 512 - k * 72; g.beginPath(); g.moveTo(0, y + 18); g.lineTo(512, y - 10); g.stroke(); }
  g.fillStyle = 'rgba(200,200,190,0.9)'; g.fillRect(0, 0, 10, 512);
  g.fillStyle = 'rgba(225,225,215,1)';
  g.beginPath(); g.moveTo(0, 512); g.lineTo(90, 512); g.lineTo(0, 420); g.fill();
  g.beginPath(); g.moveTo(512, 512); g.lineTo(430, 512); g.lineTo(512, 440); g.fill();
  if (o.window) { // clear window panel (a light, slightly blue film with a stitched border)
    g.fillStyle = 'rgba(190,214,228,0.9)'; g.fillRect(185, 350, 150, 80);
    g.strokeStyle = 'rgba(120,130,140,0.9)'; g.lineWidth = 3; g.strokeRect(185, 350, 150, 80);
  }
  if (o.battens) { // sail battens: pale pockets from the leech inwards
    g.strokeStyle = 'rgba(120,120,112,0.75)'; g.lineWidth = 7; g.lineCap = 'round';
    for (let k = 0; k < o.battens; k++) { const y = 150 + k * (330 / o.battens); g.beginPath(); g.moveTo(506, y + 12); g.lineTo(380, y); g.stroke(); }
  }
  if (o.headPanel) { // a coloured head panel with a white X (J/70)
    g.fillStyle = trim; g.fillRect(0, 0, 512, 100);
    g.strokeStyle = '#ffffff'; g.lineWidth = 14; g.lineCap = 'butt';
    g.beginPath(); g.moveTo(206, 14); g.lineTo(306, 88); g.moveTo(306, 14); g.lineTo(206, 88); g.stroke();
  } else { g.fillStyle = trim; g.globalAlpha = 0.85; g.fillRect(o.bandX || 150, o.bandY || 70, 150, 20); g.globalAlpha = 1; }
  if (o.badge) { g.fillStyle = trim; g.beginPath(); g.moveTo(256, 110); g.lineTo(290, 170); g.lineTo(222, 170); g.closePath(); g.fill(); }
  g.fillStyle = '#16233a'; g.font = 'bold 64px Arial, sans-serif'; g.textAlign = 'center';
  const ny = o.numY == null ? 220 : o.numY;
  if (o.plain) { /* a jib carries no sail number */ }
  else if (back) { g.save(); g.translate(512, 0); g.scale(-1, 1); g.fillText(nat, 262, ny + 80); g.fillText(num, 262, ny + 150); g.restore(); }
  else { g.fillText(nat, 250, ny); g.fillText(num, 250, ny + 70); }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}

function telltaleMesh(color) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6 * 2 * 3), 3));
  const idx = [];
  for (let i = 0; i < 5; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  g.setIndex(idx);
  const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
  m.frustumCulled = false;
  return m;
}

// ------------------------------------------------------------------ sails
/** Area of a sail outline {tack, clew, peak, throat} (each [chord, height]): the flat quadrilateral the cloth fills. */
export function polyArea(C) {
  const P = [C.tack, C.clew, C.peak, C.throat];
  let a = 0;
  for (let i = 0; i < 4; i++) { const p = P[i], q = P[(i + 1) % 4]; a += p[0] * q[1] - q[0] * p[1]; }
  return Math.abs(a) / 2;
}

/** The corners of a sail from a class row: foot (boom length used), luff (throat height above the boom), headX/headH (the peak). */
export function cornersOf(r) {
  return { tack: [0.02, 0], clew: [r.foot, r.clewH == null ? 0.02 : r.clewH], peak: [r.headX, r.headH], throat: [0.02, r.luff] };
}

/**
 * sail(C, { mastZ, boomY, depth = 1, bend, rake = 0, cloth, accent, sailNo, window, low, tells, number, flatColor })
 *   -> { meshes, geo, mats, corners, area, update(st, t, boomAngle), point(s, t, out), tellMeshes, dispose() }
 * st = rig.sailState(b) (boom, luff, flog, side, depth, awaLocal, aws, stall). The vertex math is the Optimist's (twist, depth profile, luff bubble, flog).
 * bend(y) -> z offset of the mast at height y (boat-local), applied to the luff region. rake: luff leans aft by `rake` m per m of height (jibs).
 */
export function sail(C, o) {
  o = o || {};
  const NU = o.low ? 12 : 18, NV = o.low ? 10 : 16;
  const geo = new THREE.PlaneGeometry(1, 1, NU, NV);
  const mk = back => {
    const map = numberTexture(o.sailNo, o.accent || '#1f5fbf', back, { window: o.window, cloth: o.cloth, badge: o.badge, numY: o.numY, plain: o.plain, battens: o.battens, headPanel: o.headPanel });
    const m = new THREE.MeshStandardMaterial({ map, side: back ? THREE.BackSide : THREE.FrontSide, color: map ? 0xd2d1ca : (o.cloth || 0xf2f2ea), roughness: 0.9, emissive: 0xfff6e0, emissiveIntensity: 0.02 });
    return m;
  };
  const mats = [mk(false), mk(true)];
  const front = new THREE.Mesh(geo, mats[0]), backM = new THREE.Mesh(geo, mats[1]);
  for (const m of [front, backM]) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; }
  const mastZ = o.mastZ || 0, boomY = o.boomY || 0, rake = o.rake || 0, bend = o.bend || null;
  const H = C.peak[1], pos = geo.attributes.position;
  const v3 = new THREE.Vector3(), p1 = new THREE.Vector3();
  let state = { boom: 0, luff: 0, flog: 0, depth: 0.1, side: 1, t: 0, awaLocal: 0, aws: 0, stall: 0 };
  const chordLen = t => C.clew[0] + (C.peak[0] - C.clew[0]) * t;
  const depthK = o.depth == null ? 1 : o.depth;
  const TK0 = C.tack[0], TK1 = C.tack[1], CL0 = C.clew[0], CL1 = C.clew[1], TH0 = C.throat[0], TH1 = C.throat[1], PK0 = C.peak[0], PK1 = C.peak[1];
  function point(s, t, out) {
    const bot0 = TK0 + (CL0 - TK0) * s, bot1 = TK1 + (CL1 - TK1) * s, top0 = TH0 + (PK0 - TH0) * s, top1 = TH1 + (PK1 - TH1) * s; // scalars: no arrays per vertex (perf review 2026-12-22)
    const chord = bot0 + (top0 - bot0) * t, h = bot1 + (top1 - bot1) * t, ht = h / H;
    const { boom, luff, flog, side, t: time } = state;
    const twist = side * (0.06 + 0.12 * (1 - Math.min(1, Math.abs(boom) / 1.2))) * ht * ht;
    const th = boom + twist, frac = s;
    const prof = 4 * frac * (1 - frac) * (1 - 0.25 * frac);
    const vprof = 0.75 + 0.5 * Math.sin(Math.PI * Math.min(1, t * 1.1));
    let off = side * state.depth * depthK * prof * vprof * chordLen(t);
    off -= side * Math.exp(-frac * 5) * luff * 0.09 * (0.6 + 0.4 * Math.sin(time * 18 - frac * 14 + t * 6));
    if (flog > 0) off += flog * 0.12 * Math.sin(time * 13 - frac * 9 + t * 4) * Math.sin(Math.PI * frac) * (0.4 + 0.6 * ht);
    const cs = Math.cos(th), sn = Math.sin(th);
    const y = boomY + h;
    out.set(chord * sn + off * cs, y, mastZ + chord * cs - off * sn + h * rake + (bend ? bend(y) * Math.pow(1 - s, 1.5) : 0));
    return out;
  }
  // the grid's own terms of point() (they hang on s or t only), made once
  const G = (() => {
    const n = (NU + 1) * (NV + 1), col = () => new Float64Array(NU + 1), row = () => new Float64Array(NV + 1);
    const g = { chord: new Float64Array(n), h: new Float64Array(n), ht: new Float64Array(n), prof: col(), ex: col(), f14: col(), f9: col(), spf: col(), pw: col(), vprof: row(), cl: row(), t6: row(), t4: row() };
    for (let ix = 0; ix <= NU; ix++) {
      const frac = ix / NU;
      g.prof[ix] = 4 * frac * (1 - frac) * (1 - 0.25 * frac); g.ex[ix] = Math.exp(-frac * 5); g.f14[ix] = frac * 14; g.f9[ix] = frac * 9; g.spf[ix] = Math.sin(Math.PI * frac); g.pw[ix] = Math.pow(1 - frac, 1.5);
    }
    for (let iy = 0, i = 0; iy <= NV; iy++) {
      const t = 1 - iy / NV;
      g.vprof[iy] = 0.75 + 0.5 * Math.sin(Math.PI * Math.min(1, t * 1.1)); g.cl[iy] = chordLen(t); g.t6[iy] = t * 6; g.t4[iy] = t * 4;
      for (let ix = 0; ix <= NU; ix++, i++) {
        const s = ix / NU, bot0 = TK0 + (CL0 - TK0) * s, bot1 = TK1 + (CL1 - TK1) * s, top0 = TH0 + (PK0 - TH0) * s, top1 = TH1 + (PK1 - TH1) * s;
        g.chord[i] = bot0 + (top0 - bot0) * t; g.h[i] = bot1 + (top1 - bot1) * t; g.ht[i] = g.h[i] / H;
      }
    }
    return g;
  })();
  // telltales (red starboard face, green port face), near the luff and on the leech; the masthead streamer belongs to the model
  const tellMeshes = [];
  if (o.tells) for (const [s, t] of [[0.22, 0.3], [0.22, 0.55], [0.2, 0.78], [0.97, 0.5]]) for (const face of [1, -1]) tellMeshes.push({ s, t, face, m: telltaleMesh(face > 0 ? 0xd62828 : 0x1f9d3a), ph: Math.random() * 10 });
  const ahead = new THREE.Vector3(), nrm = new THREE.Vector3(), tBase = new THREE.Vector3();
  function updateTells(st, t) {
    const flowAft = 1 - st.luff;
    for (const tt of tellMeshes) {
      const base = tBase.copy(point(tt.s, tt.t, v3));
      ahead.copy(point(Math.min(1, tt.s + 0.05), tt.t, p1)).sub(base).normalize();
      base.add(nrm.set(Math.cos(st.boom), 0, -Math.sin(st.boom)).multiplyScalar(tt.face * 0.012));
      const windward = tt.face !== st.side;
      let lift = 0;
      if (tt.s < 0.5) lift = windward ? st.luff : st.stall; else lift = st.stall * 0.7;
      lift = Math.min(1, lift + st.flog * 0.8 + (st.aws < 1.5 ? 0.8 : 0));
      const arr = tt.m.geometry.attributes.position;
      let px = base.x, py = base.y, pz = base.z;
      const seg = 0.035;
      for (let k = 0; k <= 5; k++) {
        const wob = Math.sin(t * (9 + lift * 12) + tt.ph + k * 1.3) * (0.15 + lift * 1.6) * (k / 5);
        const dirx = ahead.x * (1 - lift * 0.6), dirz = ahead.z * (1 - lift * 0.6);
        const curl = lift * Math.sin(t * 5 + tt.ph + k) * 0.9;
        const dx = dirx * Math.cos(wob) - dirz * Math.sin(wob), dz = dirx * Math.sin(wob) + dirz * Math.cos(wob);
        if (k > 0) { px += dx * seg * flowAft + dx * seg * (1 - flowAft); py += (-0.15 + curl) * seg; pz += dz * seg; }
        arr.setXYZ(k * 2, px, py + 0.006, pz); arr.setXYZ(k * 2 + 1, px, py - 0.006, pz);
      }
      arr.needsUpdate = true;
    }
  }
  function update(st, t) {
    state = st; state.t = t;
    // point()'s own sums over the grid, with the grid-only terms from G and the frame-only terms made once: the same numbers, bit for bit (perf review 2026-12-22)
    const { boom, luff, flog, side, t: time } = state;
    const sideA = side * (0.06 + 0.12 * (1 - Math.min(1, Math.abs(boom) / 1.2))), sdk = side * state.depth * depthK, a18 = time * 18, a13 = time * 13, fl = flog * 0.12;
    const arr = pos.array;
    for (let iy = 0, i = 0; iy <= NV; iy++) {
      const vp = G.vprof[iy], cl = G.cl[iy], t6 = G.t6[iy], t4 = G.t4[iy];
      for (let ix = 0; ix <= NU; ix++, i++) {
        const chord = G.chord[i], h = G.h[i], ht = G.ht[i];
        const th = boom + sideA * ht * ht;
        let off = sdk * G.prof[ix] * vp * cl;
        off -= side * G.ex[ix] * luff * 0.09 * (0.6 + 0.4 * Math.sin(a18 - G.f14[ix] + t6));
        if (flog > 0) off += fl * Math.sin(a13 - G.f9[ix] + t4) * G.spf[ix] * (0.4 + 0.6 * ht);
        const cs = Math.cos(th), sn = Math.sin(th), y = boomY + h;
        arr[i * 3] = chord * sn + off * cs; arr[i * 3 + 1] = y; arr[i * 3 + 2] = mastZ + chord * cs - off * sn + h * rake + (bend ? bend(y) * G.pw[ix] : 0);
      }
    }
    pos.needsUpdate = true; geo.computeVertexNormals(); geo.computeBoundingSphere();
    if (tellMeshes.length) updateTells(st, t);
  }
  /** Surface area of the cloth mesh as it is now (the test's measure of "modelled area"). */
  function meshArea() {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), idx = geo.index; let s = 0;
    for (let i = 0; i < idx.count; i += 3) { a.fromBufferAttribute(pos, idx.getX(i)); b.fromBufferAttribute(pos, idx.getX(i + 1)); c.fromBufferAttribute(pos, idx.getX(i + 2)); s += b.sub(a).cross(c.sub(a)).length() / 2; }
    return s;
  }
  const api = { meshes: [front, backM], geo, mats, corners: C, area: polyArea(C), update, point, tellMeshes, meshArea, setNumber(text) { mats.forEach((m, i) => { if (m.map) m.map.dispose(); m.map = numberTexture(text, o.accent || '#1f5fbf', i === 1, { window: o.window, cloth: o.cloth, badge: o.badge, numY: o.numY, plain: o.plain, battens: o.battens, headPanel: o.headPanel }); m.needsUpdate = true; }); } };
  return api;
}

/** A jib: the same cloth hanging from the forestay at (0, tackY, stayZ); its sheet angle is b.jibAng (sign by side). */
export function jib(C, o) { return sail(C, Object.assign({ tells: false, depth: 0.9 }, o)); }

/** Spinnaker (`sym`) or gennaker (`asym`) cloth: a triangular patch of 14 x 10 vertices. dims(kind, area) -> { foot, luff } sized so the cloth area is areaM2. */
export function kiteDims(kind, areaM2, ratio) {
  const r = ratio || (kind === 'sym' ? 1.0 : 2.0), foot = Math.sqrt(areaM2 * 2 / r); // triangle area = foot * luff / 2
  return { foot, luff: r * foot };
}
/**
 * kite(kind, areaM2, { color, roach }) -> { mesh, update(corners, state, t, side), flatArea(corners), dims, area, dispose() }
 * roach (optional { leech, foot } as fractions of the edge length): the leech and the foot bow out of the corner triangle in its own plane, so a big cloth (the J/70 gennaker,
 * the H-boat spinnaker) needs a smaller triangle; flatArea(corners) is the planar area of the cloth (roach included, no inflation) the tests and the builder fit to the sail area.
 */
export function kite(kind, areaM2, o) {
  o = o || {};
  const NU = 14, NV = 10, geo = new THREE.PlaneGeometry(1, 1, NU, NV), pos = geo.attributes.position;
  const mat = new THREE.MeshStandardMaterial({ color: o.color || 0xe04030, side: THREE.DoubleSide, roughness: 0.8, emissive: o.color || 0xe04030, emissiveIntensity: 0.05 });
  const mesh = new THREE.Mesh(geo, mat); mesh.frustumCulled = false; mesh.visible = false;
  const d = kiteDims(kind, areaM2, o.ratio), a = new THREE.Vector3(), nrm = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3(), p = new THREE.Vector3();
  const rL = (o.roach && o.roach.leech) || 0, rF = (o.roach && o.roach.foot) || 0;
  const nL = new THREE.Vector3(), nF = new THREE.Vector3(), dl = new THREE.Vector3();
  let lenL = 0, lenF = 0;
  function prep(c) {
    e1.subVectors(c.clew, c.tack); e2.subVectors(c.head, c.tack);
    if (!(rL || rF)) return;
    dl.subVectors(e2, e1); lenL = dl.length(); lenF = e1.length();
    const dn = dl.clone().normalize(), fn = e1.clone().normalize();
    nL.copy(e1).add(e2).multiplyScalar(0.5); nL.addScaledVector(dn, -nL.dot(dn)).normalize(); // away from the tack, in the cloth plane
    nF.copy(e2).negate(); nF.addScaledVector(fn, -nF.dot(fn)).normalize();                     // away from the head
  }
  // the planar point of the cloth at (u, v): v 0 at the foot, 1 at the head
  function planar(c, u, v, out) {
    out.copy(c.tack).addScaledVector(e1, u * (1 - v)).addScaledVector(e2, v);
    if (rL) out.addScaledVector(nL, rL * lenL * Math.sin(Math.PI * v) * u * u);
    if (rF) out.addScaledVector(nF, rF * lenF * Math.sin(Math.PI * u) * (1 - v) * (1 - v));
    return out;
  }
  const grid = []; for (let i = 0; i < (NU + 1) * (NV + 1); i++) grid.push(new THREE.Vector3());
  const ta = new THREE.Vector3(), tb = new THREE.Vector3();
  /** Planar cloth area of the corners (roach included, no inflation). */
  function flatArea(c) {
    prep(c);
    for (let iy = 0; iy <= NV; iy++) for (let ix = 0; ix <= NU; ix++) planar(c, ix / NU, 1 - iy / NV, grid[iy * (NU + 1) + ix]);
    let s = 0;
    for (let iy = 0; iy < NV; iy++) for (let ix = 0; ix < NU; ix++) {
      const g0 = grid[iy * (NU + 1) + ix], g1 = grid[iy * (NU + 1) + ix + 1], g2 = grid[(iy + 1) * (NU + 1) + ix], g3 = grid[(iy + 1) * (NU + 1) + ix + 1];
      s += ta.subVectors(g1, g0).cross(tb.subVectors(g2, g0)).length() / 2 + ta.subVectors(g1, g3).cross(tb.subVectors(g2, g3)).length() / 2;
    }
    return s;
  }
  /** update({tack, clew, head}, state 'packed'|'full'|'collapsing', t, side): corners in boat-local metres; side +1 flies to starboard. */
  function update(c, state, t, side) {
    mesh.visible = state !== 'packed';
    if (!mesh.visible) return;
    prep(c);
    nrm.crossVectors(e1, e2).normalize().multiplyScalar(side || 1);
    const bulge = state === 'full' ? 0.28 * d.foot : 0.07 * d.foot;
    for (let iy = 0; iy <= NV; iy++) for (let ix = 0; ix <= NU; ix++) {
      const u = ix / NU, v = 1 - iy / NV; // v 0 at the foot, 1 at the head
      planar(c, u, v, p);
      let b = bulge * Math.sin(Math.PI * Math.min(1, u * 1.0)) * Math.sin(Math.PI * Math.min(1, v * 0.95 + 0.04));
      if (state === 'collapsing') { b = b * 0.4 + 0.12 * Math.sin(t * 9 + u * 11 + v * 7) * Math.sin(Math.PI * v); p.y -= 0.25 * v * (0.5 + 0.5 * Math.sin(t * 3 + u * 5)); }
      a.copy(nrm).multiplyScalar(b);
      pos.setXYZ(iy * (NU + 1) + ix, p.x + a.x, p.y + a.y, p.z + a.z);
    }
    pos.needsUpdate = true; geo.computeVertexNormals(); geo.computeBoundingSphere();
  }
  return { mesh, update, flatArea, dims: d, area: areaM2, dispose() { geo.dispose(); mat.dispose(); } };
}

// ------------------------------------------------------------------ crew
/** An articulated figure. setPose(p) takes the points of rig.createBodyPoser (head = the eye point, hip, hipA, knee, foot, shF, shA, sheetHand, tillerHand, vestLean). */
export function crewFigure(o) {
  o = o || {};
  const g = new THREE.Group();
  const vest = new THREE.MeshStandardMaterial({ color: o.vest || 0xe8462e, roughness: 0.7 }), leg = new THREE.MeshStandardMaterial({ color: o.legs || 0x23304a, roughness: 0.85 });
  const skin = new THREE.MeshStandardMaterial({ color: o.skin || 0xe2b48f, roughness: 0.7 }), cap = new THREE.MeshStandardMaterial({ color: o.cap || 0x1b2f5c, roughness: 0.6 });
  const limb = (r, mat) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.85, 1, 8), mat); m.castShadow = true; g.add(m); return m; };
  const thighs = [limb(0.07, leg), limb(0.07, leg)], shins = [limb(0.055, leg), limb(0.055, leg)], arms = [limb(0.04, vest), limb(0.04, vest)];
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.13, 1, 10), vest); torso.castShadow = true; g.add(torso);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), skin), hat = new THREE.Mesh(new THREE.SphereGeometry(0.108, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), cap);
  g.add(head, hat);
  const A = new THREE.Vector3(), B = new THREE.Vector3();
  function setPose(p) {
    for (let i = 0; i < 2; i++) { stretch(thighs[i], p.hipA[i], p.knee[i]); stretch(shins[i], p.knee[i], p.foot[i]); }
    stretch(arms[0], p.shF, p.sheetHand); stretch(arms[1], p.shA, p.tillerHand);
    A.copy(p.hip).setY(p.hip.y + 0.04); B.copy(p.head).add({ x: 0, y: -0.22, z: 0 });
    stretch(torso, A, B);
    head.position.copy(p.head).add(A.set(0, 0.0, 0)); hat.position.copy(p.head).add(A.set(0, 0.015, 0));
  }
  return { group: g, setPose, dispose() { disposeTree(g); } };
}

// ------------------------------------------------------------------ low model
// the low model lives in lowmodel.js (the Optimist uses it without loading this file)
export { lowModel };

// ------------------------------------------------------------------ keelboat parts (M3)
/** A tapered block (the coachroof): width wb x length lb at the bottom, wt x lt at the top, height h; centred on x = 0, z = 0, base at y = 0. Flat shaded. */
export function prism(wb, wt, lb, lt, h) {
  const B = [[-wb / 2, 0, -lb / 2], [wb / 2, 0, -lb / 2], [wb / 2, 0, lb / 2], [-wb / 2, 0, lb / 2]], T = [[-wt / 2, h, -lt / 2], [wt / 2, h, -lt / 2], [wt / 2, h, lt / 2], [-wt / 2, h, lt / 2]];
  const pos = [], quad = (a, b, c, d) => pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  quad(T[3], T[2], T[1], T[0]); // top
  quad(B[0], B[1], T[1], T[0]); // fore
  quad(B[2], B[3], T[3], T[2]); // aft
  quad(B[1], B[2], T[2], T[1]); // starboard
  quad(B[3], B[0], T[0], T[3]); // port
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** A fin keel hanging from y = top: a swept, tapered fin (root chord c0 at the top, tip chord c1 at -draft, tip swept aft by `sweep`) of thickness `thick`, with an optional bulb. z0 = front of the root. */
export function finKeel(o, mat, bulbMat) {
  const g = new THREE.Group(), top = o.top == null ? -0.2 : o.top, draft = o.draft;
  const sh = new THREE.Shape();
  sh.moveTo(0, top); sh.lineTo(o.c0, top); sh.lineTo(o.sweep + o.c1, -draft); sh.lineTo(o.sweep, -draft); sh.closePath();
  const fg = new THREE.ExtrudeGeometry(sh, { depth: o.thick, bevelEnabled: false });
  fg.translate(0, 0, -o.thick / 2); fg.rotateY(-Math.PI / 2); // along the boat = z, thickness = x
  const fin = new THREE.Mesh(fg, mat); fin.position.z = o.z0; fin.castShadow = true; g.add(fin);
  if (o.bulb) {
    const bg = new THREE.CapsuleGeometry(o.bulb.r, o.bulb.len, 4, 10); bg.rotateX(Math.PI / 2);
    const bulb = new THREE.Mesh(bg, bulbMat || mat); bulb.position.set(0, -draft - o.bulb.r * 0.4, o.z0 + o.sweep + o.c1 / 2); g.add(bulb);
  }
  return g;
}

/** A thin box from (x0, z0) to (x1, z1) at height y (coamings, grab rails): thickness t, height h. */
/**
 * The lifelines of a keelboat as ONE mesh (one draw call): per side a taut wire at height y, x = +-x from z0 to z1 on a stanchion at each end and one in the middle (the deck edge at y0). Merged by hand
 * (no BufferGeometryUtils): thin boxes for the wire, thin boxes for the stanchions.
 */
export function lifelines(rail, y0, mat) {
  const pos = [], nor = [], idx = [];
  const box = (cx, cy, cz, sx, sy, sz) => {
    const g = new THREE.BoxGeometry(sx, sy, sz), p = g.attributes.position, n = g.attributes.normal, base = pos.length / 3;
    for (let i = 0; i < p.count; i++) { pos.push(p.getX(i) + cx, p.getY(i) + cy, p.getZ(i) + cz); nor.push(n.getX(i), n.getY(i), n.getZ(i)); }
    for (const k of g.index.array) idx.push(base + k);
    g.dispose();
  };
  for (const sd of [-1, 1]) {
    box(sd * rail.x, rail.y, (rail.z0 + rail.z1) / 2, 0.01, 0.01, rail.z1 - rail.z0);
    for (const z of [rail.z0, (rail.z0 + rail.z1) / 2, rail.z1]) box(sd * rail.x, (y0 + rail.y) / 2, z, 0.014, rail.y - y0, 0.014);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setIndex(idx);
  const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.name = 'lifelines';
  return m;
}

export function railBox(x0, z0, x1, z1, y, h, t, mat) {
  const len = Math.hypot(x1 - x0, z1 - z0), m = new THREE.Mesh(new THREE.BoxGeometry(t, h, len), mat);
  m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2); m.rotation.y = Math.atan2(x1 - x0, z1 - z0); m.castShadow = true;
  return m;
}

// ------------------------------------------------------------------ crew body specs (M3)
const BODY_COMMON = { hipOff: [[0, 0, -0.1], [0, 0, 0.12]], shF: [-0.12, -0.3, -0.12], shA: [-0.02, -0.3, 0.18], vest: [0.05, -0.38, 0.02], lean: [0.3, 0.5], duck: 0.3 };
/**
 * Rail-crew helper: a body spec (the shape rig.createBodyPoser takes) for a person sitting on the windward side deck at `z`, legs hanging into the cockpit.
 * o = { hipX, hipY, z, hipDx, hipDy (extra at full hike), headX, headY, headZ, headDx, headDy, headDz, soleY, sheet, tiller, kind, hoistZ }; x is multiplied by the side.
 */
export function railBody(o) {
  const hz = o.z, sole = o.soleY == null ? 0.1 : o.soleY, kx = o.hipX - 0.3, ky = o.hipY + 0.12;
  return Object.assign({
    head: { x: o.headX == null ? o.hipX - 0.15 : o.headX, dx: o.headDx || 0, y: o.headY == null ? o.hipY + 0.8 : o.headY, dy: o.headDy || 0, z: o.headZ == null ? hz : o.headZ, dz: o.headDz || 0 },
    hip: { x: o.hipX, dx: o.hipDx || 0, y: o.hipY, dy: o.hipDy || 0, z: hz },
    sheet: o.sheet || { x: o.hipX - 0.55, dx: 0.05, y: o.hipY + 0.32, z: hz - 0.3 },
    tiller: o.tiller || { x: o.hipX - 0.5, dx: 0.05, y: o.hipY + 0.28, z: hz - 0.3 },
    knee: [[kx, ky, hz - 0.3], [kx, ky, hz - 0.1]],
    foot: [[kx - 0.2, sole, hz - 0.36], [kx - 0.2, sole, hz - 0.16]],
    kind: o.kind || 'rail', hoistZ: o.hoistZ,
  }, BODY_COMMON);
}

/**
 * railSitBody(o): a keelboat crew member sitting ON THE WINDWARD RAIL (S1): the seat bone on the deck edge (hull half beam hb and sheer sy at z), the torso leaning out with the hike (l0 .. l1 degrees),
 * in light wind the legs inside in the cockpit (knees up, feet on the sole), hiking the legs hang over the side behind the lifelines (shins down the topside). o = { hb, sy, z, D (hip-to-eye, m), hipIn (0.12),
 * seat (0.1), l0 (0), l1 (28), hipDx, sole (the cockpit floor y), sheet, tiller, kind, hoistZ }; x is multiplied by the side.
 */
export function railSitBody(o) {
  const hx = o.hb - (o.hipIn == null ? 0.12 : o.hipIn), hy = o.sy + (o.seat == null ? 0.1 : o.seat), z = o.z, sole = o.sole == null ? 0.2 : o.sole, D = o.D, l0 = (o.l0 || 0) * Math.PI / 180, l1 = (o.l1 == null ? 28 : o.l1) * Math.PI / 180;
  const knee0 = [[hx - 0.3, hy + 0.12, z - 0.25], [hx - 0.34, hy + 0.12, z - 0.05]], foot0 = [[hx - 0.56, sole, z - 0.3], [hx - 0.6, sole, z - 0.1]];
  const knee1 = [[o.hb + 0.14, hy + 0.02, z - 0.15], [o.hb + 0.16, hy + 0.02, z + 0.05]], foot1 = [[o.hb + 0.2, o.sy - 0.3, z - 0.22], [o.hb + 0.24, o.sy - 0.32, z - 0.02]];
  const d = (p, q) => p.map((v, i) => [q[i][0] - v[0], q[i][1] - v[1], q[i][2] - v[2]]);
  const g = { hx, hy, hdx: o.hipDx == null ? 0.04 : o.hipDx, hdy: -0.01, z, D, l0, l1 };
  return Object.assign({
    head: { x: hx + D * Math.sin(l0), dx: D * (Math.sin(l1) - Math.sin(l0)), y: hy + D * Math.cos(l0), dy: D * (Math.cos(l1) - Math.cos(l0)), z: z, dz: 0.05 },
    hip: { x: hx, dx: o.hipDx == null ? 0.04 : o.hipDx, y: hy, dy: -0.01, z },
    // S1 (review 2): the hands hang from the shoulder, low and in front of the hips (the sheet at lap height forward of the seat, the tiller beside the hip), never up at the chest or the face
    sheet: o.sheet || shoulderHand(g, 0.58, 56, 0.7, 32, -0.28), tiller: o.tiller || shoulderHand(g, 0.54, 62, 0.66, 38, -0.04),
    knee: knee0, foot: foot0, kneeD: d(knee0, knee1), footD: d(foot0, foot1),
    kind: o.kind || 'rail', hoistZ: o.hoistZ, dip: o.dip == null ? 0.1 : o.dip,
  }, BODY_COMMON);
}

const smooth01 = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/**
 * Trapeze pose (29er crew): blends the in-boat pose `p` (rig.createBodyPoser points, mutated) towards the figure standing on the rail, hanging from the wire.
 * u = b.hike x ramp (0 = clipped off and in the boat, 1 = fully out); the body stands on the gunwale edge (feet at x = hb - 0.05) with straight legs and a straight body 70 - 48 * u degrees above horizontal (22 at full hike). s = the side (+1 starboard).
 * `roll` (the hull's roll about its axis, radians): the body counter-leans against it about the feet (0.8 of it, weighted by the pose weight) so that in the world the crew keeps hanging out level while the hull heels.
 * Returns the weight; `hook` (a Vector3) is set to the harness hook point (boat-local) for the wire.
 */
export function trapezePose(p, u, hb, z, s, hook, roll) {
  const w = smooth01(0, 0.3, u);
  // S1: standing on the gunwale with the legs straight, the body straight from the ankle to the shoulder and nearly horizontal (22 degrees above horizontal at u = 1, steeper and standing more upright at lower hike: 46 at 0.5): the feet at the sheer edge, the hip well outboard of the hull outline
  const D = p.head.distanceTo(p.hip), Lg = 1.15 * D, th = (70 - 48 * u) * Math.PI / 180, cx = Math.cos(th), cy = Math.sin(th), fx = hb - 0.05, fy = 0.4;
  const T = {
    head: [s * (fx + (Lg + D) * cx), fy + (Lg + D) * cy, z + 0.05], hip: [s * (fx + Lg * cx), fy + Lg * cy, z],
    kneeA: [s * (fx + 0.5 * Lg * cx), fy + 0.5 * Lg * cy + 0.06 + 0.3 * (1 - u), z - 0.1 - 0.15 * (1 - u)], kneeB: [s * (fx + 0.5 * Lg * cx), fy + 0.5 * Lg * cy + 0.06 + 0.3 * (1 - u), z + 0.12 - 0.15 * (1 - u)],
    footA: [s * fx, fy, z - 0.1], footB: [s * fx, fy, z + 0.12],
  };
  const lerpTo = (v, t) => v.set(v.x + (t[0] - v.x) * w, v.y + (t[1] - v.y) * w, v.z + (t[2] - v.z) * w);
  lerpTo(p.head, T.head); lerpTo(p.hip, T.hip);
  lerpTo(p.knee[0], T.kneeA); lerpTo(p.knee[1], T.kneeB); lerpTo(p.foot[0], T.footA); lerpTo(p.foot[1], T.footB);
  for (let i = 0; i < 2; i++) p.hipA[i].set(p.hip.x, p.hip.y, p.hip.z + (i ? 0.12 : -0.1));
  const sx = -s * 0.12 * w;
  p.shF.set(p.head.x + sx, p.head.y - 0.12 - 0.1 * (1 - w), p.head.z - 0.12); p.shA.set(p.head.x + sx, p.head.y - 0.12 - 0.1 * (1 - w), p.head.z + 0.12);
  lerpTo(p.sheetHand, [p.hip.x - s * 0.3, p.hip.y + 0.28, z - 0.2]); lerpTo(p.tillerHand, [p.hip.x - s * 0.25, p.hip.y + 0.25, z + 0.1]);
  if (roll) { // counter-lean about the middle of the feet (rotation in the x-y plane by -0.8 x roll x w)
    const ph = -0.8 * clamp(roll, -0.7, 0.7) * w, c = Math.cos(ph), sn = Math.sin(ph), px = (p.foot[0].x + p.foot[1].x) / 2, py = (p.foot[0].y + p.foot[1].y) / 2;
    const rot = v => { const dx = v.x - px, dy = v.y - py; v.x = px + dx * c - dy * sn; v.y = py + dx * sn + dy * c; };
    rot(p.head); rot(p.hip); rot(p.knee[0]); rot(p.knee[1]); rot(p.hipA[0]); rot(p.hipA[1]); rot(p.shF); rot(p.shA); rot(p.sheetHand); rot(p.tillerHand);
  }
  p.vestPos.copy(p.head);
  hook.set(p.hip.x + (p.head.x - p.hip.x) * 0.4, p.hip.y + (p.head.y - p.hip.y) * 0.4 + 0.04, p.hip.z + (p.head.z - p.hip.z) * 0.4); // the harness hook: on the belly, 0.4 of the way from the hip to the neck, a little above the line
  return w;
}

// ------------------------------------------------------------------ the dinghy / small keelboat builder
/**
 * M = { id, L, B, stations, deck: [panels], crown, row: the classes.json row, body: class body spec (the helm), tillerLen, rudderH, boardLen, bend(b) -> amplitude, details(ctx), ... }
 * Crew: M.crew2 (one extra figure, M2b) or M.crews = [body spec + kind] (kind 'deck' | 'hoist' (goes to the bow to hoist) | 'rail' | 'trap' (on the trapeze wire when cls.trapeze)).
 * Keelboats (M3): M.keel = { z0, c0, c1, sweep, thick, bulb } (a fin below the waterline, no daggerboard), M.coachroof, M.coamings, M.keelboat (never lies down; sails flog at the heel limit),
 * M.rudderZ / bladeY / rudderChord (a spade rudder under the hull), M.shrTop (shroud height as a fraction of the mast), M.backstay, M.kiteE1 / kiteCap / kiteRoach, M.poleLen (symmetric kite), M.turtle.
 * opts = { boat, isPlayer, index } as registry.make gives them. Returns the BoatView (modes spec 6.1).
 */
// How far the cockpit camera stands above the helm's own eyes (m) in a boat with a crew: the crew sit 0.5 to 0.8 m straight ahead of the helm and would fill a phone screen.
export const COCKPIT_LIFT = { keel: 0.6, dinghy: 0.45 };
export function buildDinghy(opts, M) {
  opts = opts || {};
  const b0 = opts.boat || {}, cls = b0.cls || {}, isPlayer = !!opts.isPlayer;
  const col = Object.assign({}, cls.colors || {}, b0.colors || {});
  const L = cls.length || M.L, B = cls.beam || M.B, R = M.row;
  const hullDef = loft(L, M.stations(L, B));
  const mats = makeMaterials(col);
  const root = new THREE.Group(), boat = new THREE.Group();
  root.add(boat); root.rotation.order = 'YXZ';
  const hullOut = new THREE.Mesh(hullDef.outer(), mats.hull), hullIn = new THREE.Mesh(hullDef.inner(), mats.interior);
  hullOut.castShadow = hullOut.receiveShadow = true; hullIn.receiveShadow = true;
  const deck = new THREE.Mesh(hullDef.deck(M.deck, M.crown), mats.deck); deck.receiveShadow = true; deck.castShadow = true;
  boat.add(hullOut, hullIn, deck);
  for (const side of [-1, 1]) { const rl = hullDef.rail(side, 0.018, mats.trim); rl.castShadow = true; boat.add(rl); }
  const sole = new THREE.Mesh(new THREE.PlaneGeometry(M.soleW || 0.6, M.soleL || 1.4), mats.sole);
  sole.rotation.x = -Math.PI / 2; sole.position.set(0, M.soleY == null ? -0.06 : M.soleY, M.soleZ || 0.2); sole.receiveShadow = true; boat.add(sole);
  const mask = hullDef.mask(Math.max(hullDef.sheerAt(0.5), 0.2) - 0.01); boat.add(mask);
  // centreboard case + board (b.board lowers and raises the blade); a keelboat has a fin below the waterline instead
  let boardMesh = null, keelFin = null;
  if (M.keel) {
    keelFin = finKeel(Object.assign({ draft: cls.draft || 1.3 }, M.keel), mats.keel, mats.keel); boat.add(keelFin);
  } else {
    const caseM = new THREE.Mesh(new THREE.BoxGeometry(0.07, M.caseH || 0.34, M.caseL || 0.42), mats.interior);
    caseM.position.set(0, (M.caseH || 0.34) / 2 - 0.1, M.caseZ == null ? -0.12 : M.caseZ); caseM.castShadow = true; boat.add(caseM);
    boardMesh = new THREE.Mesh(new THREE.BoxGeometry(0.02, 1, 0.3), mats.blade);
    boardMesh.position.set(0, -0.1, caseM.position.z); boat.add(boardMesh);
  }
  const boardLen = M.boardLen || 0.7;
  // rudder + tiller (a spade rudder under the hull for keelboats, hung on the transom otherwise)
  const stern = hullDef.zAt(1), rudderPivot = new THREE.Group(); rudderPivot.position.set(0, 0, M.rudderZ == null ? stern + 0.04 : M.rudderZ); boat.add(rudderPivot);
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.022, M.rudderH || 0.85, M.rudderChord || 0.2), mats.blade); blade.position.set(0, M.bladeY == null ? -0.15 : M.bladeY, M.rudderZ == null ? 0.06 : 0); rudderPivot.add(blade);
  const tl = M.tillerLen || 0.75;
  const tiller = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.03, tl), mats.wood); tiller.position.set(0, M.tillerY || 0.36, -tl / 2 + 0.05); tiller.rotation.x = -0.05; tiller.castShadow = true; rudderPivot.add(tiller);
  const tillerEnd = new THREE.Object3D(); tillerEnd.position.set(0, (M.tillerY || 0.36) + 0.02, -tl + 0.1); rudderPivot.add(tillerEnd);
  const ext = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 1, 8), mats.black), extGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1, 8), mats.black);
  ext.castShadow = true; boat.add(ext, extGrip);
  // coachroof and cockpit coamings (keelboats)
  if (M.coachroof) {
    const C = M.coachroof, y0 = hullDef.sheerAt(0.5) + 0.02;
    const roof = new THREE.Mesh(prism(C.w0, C.w1, C.l0, C.l1, C.h), mats.deck); roof.position.set(0, y0, C.z); roof.castShadow = roof.receiveShadow = true; boat.add(roof);
    const hatch = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.035, 0.5), mats.grey); hatch.position.set(0, y0 + C.h + 0.01, C.z + C.l1 * 0.12); boat.add(hatch);
    const tilt = Math.atan2((C.w0 - C.w1) / 2, C.h);
    for (const side of [-1, 1]) {
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.012, C.h * 0.4, C.l0 * 0.5), mats.black); // one long cabin window per side
      win.position.set(side * ((C.w0 + C.w1) / 4 + 0.003), y0 + C.h * 0.55, C.z); win.rotation.z = -side * tilt; boat.add(win);
    }
  }
  if (M.coamings) {
    const C = M.coamings, y = hullDef.sheerAt((C.f0 + C.f1) / 2) + (C.h || 0.2) / 2 + 0.02;
    for (const side of [-1, 1]) boat.add(railBox(side * (hullDef.halfAt(C.f0) - C.w0), hullDef.zAt(C.f0), side * (hullDef.halfAt(C.f1) - C.w1), hullDef.zAt(C.f1), y, C.h || 0.2, 0.04, mats.carbon));
    boat.add(railBox(-(hullDef.halfAt(C.f0) - C.w0), hullDef.zAt(C.f0), hullDef.halfAt(C.f0) - C.w0, hullDef.zAt(C.f0), y, C.h || 0.2, 0.04, mats.carbon)); // the bridge deck bulkhead
  }
  // mast (bent when the class says so), boom
  const mastTop = R.mast, mastZ = R.mastZ, boomY = R.boomY, boomLen = R.boom;
  const NS = M.bend ? 8 : 1;
  const mastSegs = [];
  for (let i = 0; i < NS; i++) { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.024, 1, 10), mats.alu); m.castShadow = true; boat.add(m); mastSegs.push(m); }
  let bendAmp = 0;
  const bendFn = M.bend ? (y => { const h = clamp((y - 0.1) / (mastTop - 0.1), 0, 1); return bendAmp * (-Math.sin(Math.PI * h) + 0.5 * h * h); }) : null;
  const boomPivot = new THREE.Group(); boomPivot.position.set(0, boomY, mastZ); boat.add(boomPivot);
  const boomM = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, boomLen, 10), mats.alu);
  boomM.rotation.x = Math.PI / 2; boomM.position.set(0, 0, boomLen / 2); boomM.castShadow = true; boomPivot.add(boomM);
  const sheetParts = [0, 1, 2].map(() => { const s = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 1, 5), mats.rope); boat.add(s); return s; });
  const block = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), mats.black); const blockPos = new THREE.Vector3(0, M.blockY == null ? -0.03 : M.blockY, M.blockZ || 0.35); block.position.copy(blockPos); boat.add(block);
  // the sail
  const C = cornersOf(R.sail);
  const SAIL = sail(C, { mastZ, boomY, bend: bendFn, sailNo: b0.sailNo, accent: col.trim, cloth: col.sail && typeof col.sail === 'string' ? col.sail : '#f7f7f2', window: !!M.window, badge: !!M.badge, battens: M.battens, headPanel: !!M.headPanel, low: !isPlayer, tells: isPlayer, numY: M.numY });
  SAIL.meshes.forEach(m => boat.add(m));
  for (const t of SAIL.tellMeshes) boat.add(t.m);
  const streamer = telltaleMesh(0xff4b2b); boat.add(streamer);
  // sloop rig (M2b): a jib on the forestay with its own sheet, forestay and shrouds
  let JIB = null, jibSheet = null;
  const jibSt = { boom: 0, luff: 0, flog: 0, depth: 0.1, side: 1, t: 0, awaLocal: 0, aws: 0, stall: 0 };
  const wire = (a, b) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 1, 5), mats.alu); stretch(m, a, b); boat.add(m); return m; };
  if (R.jib) {
    const JR = R.jib;
    JIB = jib(cornersOf(JR), { mastZ: JR.stayZ, boomY: JR.tackY, rake: JR.rake, plain: true, accent: col.trim, cloth: col.sail && typeof col.sail === 'string' ? col.sail : '#f7f7f2', low: !isPlayer });
    JIB.meshes.forEach(m => boat.add(m));
    wire(new THREE.Vector3(0, JR.tackY - 0.02, JR.stayZ), new THREE.Vector3(0, JR.tackY + JR.luff + 0.2, JR.stayZ + (JR.luff + 0.2) * JR.rake));
    const hx = hullDef.halfAt(0.42), hy = mastTop * (M.shrTop || 0.7);
    for (const side of [-1, 1]) wire(new THREE.Vector3(side * hx, hullDef.sheerAt(0.42) + 0.01, mastZ + 0.12), new THREE.Vector3(0, hy, mastZ));
    if (M.backstay) wire(new THREE.Vector3(0, mastTop, mastZ), new THREE.Vector3(0, hullDef.sheerAt(1) + 0.05, stern - 0.05));
    jibSheet = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 1, 5), mats.rope); jibSheet.visible = false; boat.add(jibSheet);
  }
  // trapeze (29er, only when cls.trapeze): one wire from the hounds (0.72 x mast) to the harness hook of the crew on the windward rail
  const TRAP = !!M.trapeze && (cls.trapeze == null ? true : !!cls.trapeze);
  let trapWire = null;
  const hounds = new THREE.Vector3(0, mastTop * 0.72, mastZ), hook = new THREE.Vector3(), trapHB = hullDef.halfAt(0.55);
  if (TRAP) { trapWire = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 1, 5), mats.alu); trapWire.visible = false; boat.add(trapWire); }
  // the kite: a gennaker on a (telescoping) bowsprit, or a symmetric spinnaker on a pole; hidden in its bag on the foredeck while b.spinnaker is false
  let KITE = null, sprit = null, bag = null, kiteSheet = null, kiteState = 'packed', spritExt = 0, kiteSide = -1, kiteAcc = 1, kiteArea = 0, kScale = 0;
  const KR = R.kite, SYM = !!KR && KR.kind === 'sym';
  const kTack = new THREE.Vector3(), kClew = new THREE.Vector3(), kHead = new THREE.Vector3(), kE1 = new THREE.Vector3(), kE2 = new THREE.Vector3(), kBase = new THREE.Vector3(), kEnd = new THREE.Vector3();
  const KE = M.kiteE1 || [2.9, 0.2, 1.0], poleLen = M.poleLen || 2.3;
  if (KR) {
    KITE = kite(KR.kind, KR.area, { color: M.kiteColor || 0xffd400, roach: M.kiteRoach });
    KITE.mesh.castShadow = true; boat.add(KITE.mesh);
    sprit = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1, 8), mats.carbon); sprit.castShadow = true; boat.add(sprit);
    if (SYM) kBase.set(0, M.poleY || 1.35, mastZ - 0.08); else kBase.set(0, hullDef.sheerAt(0.04) + 0.09, hullDef.zAt(0) + 0.45);
    bag = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.12, 0.3), new THREE.MeshStandardMaterial({ color: M.kiteColor || 0xffd400, roughness: 0.9 }));
    bag.position.set(0, hullDef.sheerAt(0.2) + 0.07, hullDef.zAt(0.2)); boat.add(bag);
    kiteSheet = new THREE.Mesh(new THREE.CylinderGeometry(0.005, 0.005, 1, 5), mats.rope); kiteSheet.visible = false; boat.add(kiteSheet);
    if (M.kiteRoach) { // a roached cloth: fit the corner triangle so the cloth the size of the game's kite area (bisection on the clew reach, fully extended, flying to port)
      const tk = new THREE.Vector3(), hd = new THREE.Vector3(0.1, mastTop - 0.25, mastZ - 0.15), cw = new THREE.Vector3();
      if (SYM) tk.set(0.95, kBase.y + 0.12, kBase.z - poleLen); else tk.set(0, kBase.y, kBase.z - 0.1 - (KR.sprit || 0.9));
      let lo = 0.2, hi = 4;
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2; cw.set(tk.x - KE[0] * mid, tk.y + KE[1] * mid, tk.z + KE[2] * mid);
        if (KITE.flatArea({ tack: tk, clew: cw, head: hd }) < KR.area) lo = mid; else hi = mid;
      }
      kScale = (lo + hi) / 2;
    }
  }
  const extra = M.details ? M.details({ THREE, boat, mats, hull: hullDef, L, B, col, isPlayer }) : null;
  if (M.rail) boat.add(lifelines(M.rail, hullDef.sheerAt(0.5), mats.alu)); // the crew's hand rail (poseAnchors lifeline)
  // crew: the helm is the player's own body (first person) or a figure; the others are figures that follow the tack, crouch in a manoeuvre, hoist, or hang on the trapeze
  const spec = Object.assign({}, M.body, { vestColor: col.trim, showHead: true });
  const poser = isPlayer ? null : createBodyPoser(spec);
  const useSailors = !!SAILOR_CLASSES[M.id];
  const tillerInfo = { y: (M.tillerY || 0.36) + 0.02, z: rudderPivot.position.z, len: tl };
  const jibA = { boom: 0 };
  // the anchor source of the poses (sailors/poses.js poseAnchors): the trapeze wire, the lifeline, the mast foot (the deck at the mast: the bow person kneels there to hoist) and the weights
  const mastF = (mastZ - hullDef.zAt(0)) / ((hullDef.zAt(1) - hullDef.zAt(0)) || 1);
  const aview = { poser: null, tiller: tillerInfo, jibSt: jibA, hoist: 0, floatW: 0, trap: TRAP ? { hook, hounds, w: 0 } : null, rail: M.rail ? { x: M.rail.x, y: M.rail.y } : null, mastFoot: [0, hullDef.sheerAt(clamp(mastF, 0, 1)), mastZ] };
  /** A sailor-backed crew member with the crewFigure interface: group, setPose(p, b, dt, hoist), dispose. The pose by class and place: the helm hikes (helmHike) on a dinghy and sits on the rail (railSit) on a keelboat;
   *  the crew of a keelboat sit on the rail (railSit: jib trimmer, then third), a dinghy's crew sit on the side deck (crewSide); a 'trap' crew hangs from the wire (trapeze); a 'hoist' crew goes to the mast and kneels
   *  there while the kite goes up (bowHoist over the class's own pose). crossing is a layer over all of them, floating a second one (the turtle). */
  function sailorFig(index, role, kind) {
    const look = looksFor({ cls: M.id, index, isPlayer: false, sailNo: b0.sailNo, trim: col.trim });
    const sailor = createSailor({ look, firstPerson: false }), A = newAnchors(), T = newTargets(), st = newPoseState();
    const keel = !!M.keelboat, solve = role === 'helm' ? (keel ? railSit : helmHike) : kind === 'trap' ? trapeze : kind === 'hoist' ? bowHoist : (keel ? railSit : crewSide);
    if (role === 'helm') st.role = 'helm'; else if (keel) st.role = index === 1 ? 'jib' : 'third';
    st.base = keel ? 'railSit' : 'crewSide';
    boat.add(sailor.group);
    return {
      group: sailor.group, sailor, look, T, A, st, err: 0, solve,
      setPose(p, b, dt, hoist) {
        if (!sailor.group.visible) return;
        aview.poser = p; aview.hoist = hoist || 0; aview.floatW = floatW; if (aview.trap) aview.trap.w = kind === 'trap' ? trapW : 0;
        poseAnchors(b, aview, R, A); solve(T, A, b, look, st, dt); crossing(T, A, b, look, st, dt); if (floatW > 0) floating(T, A, b, look, st, dt); waveCoupling(T, A, b, look, st, dt);
        this.err = sailor.setPose(T, dt);
      },
      dispose() { sailor.dispose(); },
    };
  }
  const fig = isPlayer ? null : (useSailors ? sailorFig(0, 'helm', 'helm') : crewFigure({ vest: col.trim, cap: col.trim }));
  if (fig && !fig.sailor) boat.add(fig.group);
  const playerLook = isPlayer && useSailors ? looksFor({ cls: M.id, index: 0, isPlayer: true, profile: opts.sailor && opts.sailor.profile, sailNo: b0.sailNo, trim: col.trim }) : null; // the player's own look
  // the player's own body: a skinned sailor (R8c) whose body is on layer 1 (the chase camera) and whose forearms and mittens are a second mesh on layer 0 (the cockpit camera); the old cylinder body for a kit boat without sailors
  const cockpit = isPlayer ? createCockpitBody(boat, spec, playerLook ? { look: playerLook, firstPerson: true, aview, R, role: 'helm', base: M.keelboat ? 'railSit' : 'crewSide', solve: M.keelboat ? railSit : helmHike } : null) : null;
  const CAPS = [0xf4f4f0, 0x2b3f6b, 0xd2d6da], SKINS = [0xd9a58a, 0xe2b48f, 0xb98563];
  const crewSpecs = M.crews || (M.crew2 ? [Object.assign({ kind: KR ? 'hoist' : 'deck' }, M.crew2)] : []);
  const extras = crewSpecs.map((cs, i) => {
    const e = { spec: cs, poser: createBodyPoser(cs), fig: useSailors ? sailorFig(i + 1, 'crew', cs.kind) : crewFigure({ vest: col.trim, cap: CAPS[i % 3], skin: SKINS[i % 3] }), st: { crouch: 0, fwd: 0, hoistT: 0, spi: false, trap: 1 }, pose: null };
    if (!e.fig.sailor) boat.add(e.fig.group);
    return e;
  });
  const shiftPose = (p, k, dy, dz) => {
    const pts = [p.head, p.hip, p.sheetHand, p.tillerHand, p.shF, p.shA, p.vestPos, ...p.hipA, ...p.knee, ...p.foot];
    for (const v of pts) { v.x *= k; v.y += dy; v.z += dz; }
    return p;
  };
  let trapW = 0, floatW = 0;
  function crewPose(e, b, dt) {
    const p = e.poser.pose(b, dt), st = e.st, kind = e.spec.kind;
    st.crouch += ((b.maneuverT > 0 ? 1 : 0) - st.crouch) * (1 - Math.exp(-dt / 0.25));
    if (kind === 'trap' && TRAP) { // in and out over 1.1 s: in while the manoeuvre runs, back out after it
      st.trap += clamp((b.maneuverT > 0 ? 0 : 1) - st.trap, -dt / 1.1, dt / 1.1);
      trapW = trapezePose(p, (b.hike || 0) * st.trap, trapHB, e.spec.hip.z, p.side >= 0 ? 1 : -1, hook, turtleK > 0.02 ? 0 : root.rotation.z);
      p.trapU = (b.hike || 0) * st.trap;
    }
    if (kind === 'hoist' && KR) {
      if (b.spinnaker && !st.spi) st.hoistT = M.hoistS || 3.2;
      st.spi = !!b.spinnaker; st.hoistT = Math.max(0, st.hoistT - dt);
      st.fwd += ((st.hoistT > 0 ? 1 : 0) - st.fwd) * (1 - Math.exp(-dt / 0.4));
    }
    return shiftPose(p, 1 - 0.65 * st.fwd, -0.14 * st.crouch - 0.05 * st.fwd, -(e.spec.hoistZ || M.hoistZ || 0.9) * st.fwd);
  }
  const lod = lowModel({ L, B, color: col.hull || '#ffffff', sailH: mastTop - 0.1, sailLen: boomLen * 0.9, mastZ, hullH: M.lowH, hasJib: !!JIB });
  lod.visible = false; root.add(lod);
  const head = new THREE.Vector3(spec.head.x, spec.head.y, spec.head.z);
  const handA = new THREE.Vector3(), handB = new THREE.Vector3(), p1 = new THREE.Vector3(), p2 = new THREE.Vector3(), v3 = new THREE.Vector3();
  let lastPose = null, ghostOn = false, turtleK = 0, maxHeelFlog = false;
  const heelLimit = M.keelboat ? (cls.maxHeel || 38) * Math.PI / 180 : 0;

  // the turtle (29er, Feva; visual only): the capsized hull rolls on to its back and the crew float beside it with their heads in the water
  const wl = (wx, wy, z, out, a) => out.set(Math.cos(a) * wx + Math.sin(a) * wy, -Math.sin(a) * wx + Math.cos(a) * wy, z);
  const FLOAT_LIFT = 0.21;
  function floatCrew(p, idx, wgt) {
    // the offsets are metres above the surface: a capsized hull rides FLOAT_LIFT below the wave (hullPose: 0.06 + 0.15), so the crew's head (the eye point) floats 0.22 m above the water (the neck at the surface, as in a lifejacket) and the hip, knees and feet hang below it
    const a = root.rotation.z, wx = (idx % 2 ? -1 : 1) * (hullDef.halfAt(0.5) + 0.45 + 0.05 * idx), sx = wx > 0 ? 1 : -1, Y = FLOAT_LIFT;
    const tgt = (list, wy, dx, z) => list.forEach((v, i) => { wl(wx + (dx || 0) * (i ? 1 : -1), wy, z + (i ? 0.12 : -0.1), v2, a); v.lerp(v2, wgt); });
    const v2 = floatTmp;
    tgt([p.head], Y + 0.22, 0, p.head.z); tgt([p.hip], Y - 0.36, 0, p.head.z); tgt(p.hipA, Y - 0.36, 0, p.head.z); tgt(p.knee, Y - 0.75, 0.05, p.head.z); tgt(p.foot, Y - 1.1, 0.08, p.head.z);
    tgt([p.shF, p.shA], Y + 0.02, 0.15, p.head.z); tgt([p.sheetHand, p.tillerHand], Y + 0.04, 0.28 * sx, p.head.z); p.vestPos.copy(p.head);
  }
  const floatTmp = new THREE.Vector3();

  function updateRig(b, t, hand) {
    const st = sailState(b);
    if (heelLimit && Math.abs(b.heel || 0) > heelLimit * 0.93) { maxHeelFlog = true; st.flog = Math.max(st.flog, 0.85); st.luff = Math.max(st.luff, 0.4); } else maxHeelFlog = false;
    bendAmp = M.bend ? M.bend(b, st) : 0;
    // mast: straight or in segments along the bent line
    for (let i = 0; i < NS; i++) {
      const y0 = -0.02 + (mastTop + 0.02) * i / NS, y1 = -0.02 + (mastTop + 0.02) * (i + 1) / NS;
      p1.set(0, y0, mastZ + (bendFn ? bendFn(y0) : 0)); p2.set(0, y1, mastZ + (bendFn ? bendFn(y1) : 0));
      stretch(mastSegs[i], p1, p2);
    }
    boomPivot.rotation.y = st.boom;
    boomPivot.position.z = mastZ + (bendFn ? bendFn(boomY) : 0);
    SAIL.update(st, t);
    // masthead streamer
    { const arr = streamer.geometry.attributes.position, a = st.awaLocal, fx = -Math.sin(a), fz = Math.cos(a);
      let px = 0, py = mastTop + 0.02, pz = mastZ + (bendFn ? bendFn(mastTop) : 0);
      for (let k = 0; k <= 5; k++) {
        const w = Math.sin(t * 11 + k * 1.1) * 0.25 * (k / 5);
        if (k > 0) { px += (fx * Math.cos(w) - fz * Math.sin(w)) * 0.06; pz += (fx * Math.sin(w) + fz * Math.cos(w)) * 0.06; py -= 0.004 * (st.aws < 2 ? 4 : 1); }
        arr.setXYZ(k * 2, px, py + 0.012, pz); arr.setXYZ(k * 2 + 1, px, py - 0.012, pz);
      }
      arr.needsUpdate = true; }
    // mainsheet: boom -> floor block -> hand (or a cleat for the AI figure)
    const bf = boomLen * 0.72;
    p1.set(Math.sin(st.boom) * bf, boomY - 0.02, mastZ + Math.cos(st.boom) * bf);
    stretch(sheetParts[0], p1, blockPos);
    if (hand) { stretch(sheetParts[1], blockPos, hand.sheet); sheetParts[1].visible = true; } else sheetParts[1].visible = false;
    sheetParts[2].visible = false;
    // daggerboard
    if (boardMesh) {
      const bd = b.board == null ? 1 : clamp(b.board, 0, 1);
      boardMesh.visible = bd > 0.04; boardMesh.scale.y = boardLen * Math.max(0.05, bd); boardMesh.position.y = -0.1 - boardLen * Math.max(0.05, bd) / 2;
    }
    return st;
  }
  function updateHelm(rudder, hand, side) {
    rudderPivot.rotation.y = rudder * 0.55;
    tillerEnd.getWorldPosition(handA); boat.worldToLocal(handA);
    if (hand) handB.copy(hand.tiller); else handB.set(handA.x + 0.35 * (side > 0 ? -1 : 1), handA.y + 0.25, handA.z - 0.4);
    stretch(ext, handA, handB);
    p1.copy(handA).lerp(handB, 0.82); stretch(extGrip, p1, handB);
  }
  function updateCrew2(b, st, t, dt) {
    let h2 = null, wireOn = false;
    trapW = 0;
    if (JIB) { const sd = Math.abs(b.jibAng || 0) > 0.03 ? Math.sign(b.jibAng) : st.side; jibA.boom = b.jibLuffing ? -sd * 0.1 : (b.jibAng || 0); } // the jib angle the crew's hands follow (this frame's, as updateSloop sets it)
    for (let i = 0; i < extras.length; i++) {
      const e = extras[i];
      e.pose = crewPose(e, b, dt);
      if (turtleK > 0.02) floatCrew(e.pose, i + 1, smooth01(0.2, 0.9, turtleK));
      e.fig.setPose(e.pose, b, dt, e.st.fwd);
      if (i === 0) h2 = e.pose.sheetHand;
      if (TRAP && e.spec.kind === 'trap' && turtleK < 0.02 && trapW > 0.04) wireOn = true;
    }
    if (trapWire) { trapWire.visible = wireOn; if (wireOn) stretch(trapWire, hounds, hook); }
    if (JIB || KITE) updateSloop(b, st, t, dt, h2);
  }
  /** Jib cloth and sheet, bowsprit or pole and the kite (AI cloth at 20 Hz). st = sailState(b); hand2 = the first extra crew's sheet hand or null. */
  function updateSloop(b, st, t, dt, hand2) {
    if (JIB) {
      const lu = !!b.jibLuffing, ja = b.jibAng || 0, sd = Math.abs(ja) > 0.03 ? Math.sign(ja) : st.side;
      if (lu) Object.assign(jibSt, { boom: -sd * 0.1, luff: 0.9, flog: 0.85, side: -sd, depth: 0.03 }); // backed and flogging
      else Object.assign(jibSt, { boom: ja, luff: 0, flog: (b.capsized || maxHeelFlog) ? st.flog : 0, side: sd, depth: st.depth * 0.9 });
      Object.assign(jibSt, { awaLocal: st.awaLocal, aws: st.aws, stall: b.jibStalled ? 1 : 0 });
      JIB.update(jibSt, t);
      if (hand2) { JIB.point(1, 0, v3); stretch(jibSheet, v3, hand2); jibSheet.visible = true; } else jibSheet.visible = false;
    }
    if (KITE) {
      const on = !!b.spinnaker;
      kiteState = !on ? 'packed' : b.spiCollapsed ? 'collapsing' : 'full';
      spritExt += ((on ? 1 : 0) - spritExt) * (1 - Math.exp(-dt / 0.45));
      const want = b.tack === 'starboard' ? -1 : 1; // flies to leeward: wind over the starboard side means the kite is to port (-x)
      kiteSide += (want - kiteSide) * (1 - Math.exp(-dt / 0.5));
      bag.visible = !on;
      if (SYM) { // pole to windward and forward of the mast, the sheet to leeward
        const ext = Math.max(0.15, spritExt);
        kTack.set(-kiteSide * 0.95 * ext, kBase.y + 0.12 * ext, kBase.z - poleLen * ext);
        stretch(sprit, kBase, kTack);
      } else {
        kTack.set(0, kBase.y, kBase.z - 0.1 - spritExt * (KR.sprit || 0.9));
        stretch(sprit, kBase, kTack);
      }
      kHead.set(kiteSide * 0.1, mastTop - 0.25, mastZ - 0.15);
      kiteAcc += dt;
      if (isPlayer || kiteAcc >= 0.05 || kiteState !== 'full') {
        kiteAcc = 0;
        kE2.subVectors(kHead, kTack);
        if (kScale) { kE1.set(kiteSide * KE[0] * kScale, KE[1] * kScale, KE[2] * kScale); kClew.copy(kTack).add(kE1); kiteArea = KITE.flatArea({ tack: kTack, clew: kClew, head: kHead }); }
        else {
          kE1.set(kiteSide * KE[0], KE[1], KE[2]);
          const a0 = kE1.clone().cross(kE2).length() / 2;
          if (a0 > 1e-6) kE1.multiplyScalar(Math.min(M.kiteCap || 1.4, KR.area / a0));
          kClew.copy(kTack).add(kE1);
          kiteArea = kE1.clone().cross(kE2).length() / 2;
        }
        KITE.update({ tack: kTack, clew: kClew, head: kHead }, kiteState, t, -(Math.sign(kiteSide) || 1));
      }
      if (kiteState !== 'packed') { stretch(kiteSheet, kClew, p1.set(0, 0.3, 0.55)); kiteSheet.visible = true; } else kiteSheet.visible = false;
    }
  }
  const sailors = [fig, ...extras.map(e => e.fig)].filter(f => f && f.sailor).map(f => f.sailor);
  const view = {
    root, pose: null, head, cockpitLift: !extras.length ? 0 : M.keelboat ? COCKPIT_LIFT.keel : COCKPIT_LIFT.dinghy, tiller: tillerEnd, isPlayer, lod: false, ghost: false, slam: 0, info: null,
    setHull(c) { mats.hull.color.set(c); lod.children[0].material.color.set(c); },
    setSailNo(text) { SAIL.setNumber(text); },
    setGhost(on) { if (on === ghostOn) return; ghostOn = on; view.ghost = on; ghostTree(root, on); sailors.forEach(sl => sl.setGhost(on)); },
    /** 'wet' (the Soslag wet meter 0..100) darkens the sailors' clothes through sailor.setWet; every other mood is dry. The sailor-less kit boats have no swamped look. */
    setCrewMood(mood, w) { const k = mood === 'wet' ? clamp((w || 0) / 100, 0, 1) : 0; view.wet = k * 100; sailors.forEach(sl => sl.setWet(k)); if (cockpit && cockpit.sailor) cockpit.sailor.setWet(k); },
    /** The pose points of the last frame: 0 = the helm, 1.. = the other crew; null before the first frame. */
    crewOf(i) { return i === 0 ? lastPose : (extras[i - 1] && extras[i - 1].pose) || null; },
    update(b, dt, ctx) {
      if (heelLimit && (b.capsized || Math.abs(b.heel || 0) > heelLimit)) b = Object.assign({}, b, { capsized: false, heel: clamp(b.heel || 0, -heelLimit, heelLimit) }); // a keelboat never lies down
      const st = hullPose(ctx.waves, b, view, dt, ctx.t), hull = st; // hull: the hull motion (the cockpit and crew poses read it); st is shadowed by the rig state below
      view.slam = st.slam; aview.wave = hull;
      if (heelLimit) view.root.rotation.z = clamp(view.root.rotation.z, -heelLimit - 0.06, heelLimit + 0.06);
      if (M.turtle && !isPlayer) { // the player's own boat keeps the lying-on-its-side camera
        const want = b.capsized && (b.capsizeT || 0) > (cls.recoverTime || 0) * 0.5 ? 1 : 0;
        turtleK += clamp(want - turtleK, -dt / 1.2, dt / 1.2);
        if (turtleK > 0) view.root.rotation.z += (-(Math.sign(b.heel) || 1) * 170 * Math.PI / 180 - view.root.rotation.z) * smooth01(0, 1, turtleK);
      }
      floatW = turtleK > 0.02 ? smooth01(0.2, 0.9, turtleK) : 0;
      const low = !isPlayer && (ctx.quality.aiDetail === 'low' || (ctx.quality.aiDetail === 'lod120' && ctx.dist > 120) || beyondCrew(ctx.dist, ctx.quality, view.lod));
      if (low !== view.lod) { view.lod = low; lod.visible = low; boat.visible = !low; }
      if (low) { lod.userData.setBoom(b.boom || 0); for (const sl of sailors) sl.setLod(3); return; }
      const t = ctx.t;
      if (sailors.length) { const lv = ctx.quality && ctx.quality.crew === false ? 3 : lodFor(ctx.dist || 0, ctx.quality, false), sh = !!(ctx.quality && ctx.quality.shadows); for (const sl of sailors) { sl.setLod(lv); sl.mesh.castShadow = sh; } }
      if (cockpit) {
        const sp = cockpit.pose(b, dt, hull); head.copy(sp.head); lastPose = sp;
        const st = updateRig(b, t, { sheet: sp.sheetHand });
        updateHelm(b.rudder || 0, { tiller: sp.tillerHand }, sp.sg);
        updateCrew2(b, st, t, dt);
      } else {
        const sp = poser.pose(b, dt); lastPose = sp;
        if (turtleK > 0.02) floatCrew(sp, 0, smooth01(0.2, 0.9, turtleK));
        fig.setPose(sp, b, dt, 0);
        const st = updateRig(b, t, { sheet: sp.sheetHand });
        updateHelm(b.rudder || 0, { tiller: sp.tillerHand }, sp.sg);
        updateCrew2(b, st, t, dt);
      }
      if (extra && extra.update) extra.update(b, t);
    },
    dispose() { if (cockpit) cockpit.dispose(); if (fig) fig.dispose(); extras.forEach(e => e.fig.dispose()); disposeTree(root); },
  };
  // measured facts for the tests: hull length and beam from the loft, sail areas from the cloth outline
  hullOut.geometry.computeBoundingBox();
  const bb = hullOut.geometry.boundingBox;
  view.info = { id: M.id, length: bb.max.z - bb.min.z, beam: bb.max.x - bb.min.x, mainArea: SAIL.area, jibArea: JIB ? JIB.area : 0, meshArea: () => { SAIL.update(Object.assign(sailState0(), {}), 0); return SAIL.meshArea(); }, jibMeshArea: () => { if (!JIB) return 0; JIB.update(sailState0(), 0); return JIB.meshArea(); }, mastTop, boomLen, sail: SAIL, jib: JIB, board: boardMesh,
    crew: R.crew.length, figures: (fig ? 1 : 0) + extras.length, sailors, playerLook, sailorFigs: () => [fig, ...extras.map(e => e.fig)].filter(f => f && f.sailor), kite: KITE, kiteArea: KR ? KR.area : 0, kiteKind: KR ? KR.kind : null, kiteState: () => kiteState, kiteFlatArea: () => kiteArea, kiteBag: bag, sprit, jibMesh: JIB ? JIB.meshes[0] : null,
    cockpitSailor: cockpit && cockpit.sailor ? cockpit.sailor : null, cockpitSt: cockpit && cockpit.st ? cockpit.st : null, trapeze: TRAP, trapWire, crewGroups: [fig && fig.group, ...extras.map(e => e.fig.group)].filter(Boolean), cockpitBody: cockpit ? cockpit.body : null, mats, keel: keelFin, rudder: blade, coachroof: !!M.coachroof, turtle: () => turtleK, heelLimit, rootGroup: boat, maxHeelFlog: () => maxHeelFlog };
  return view;
}
// A neutral sail state (boom on the centreline, no wind): the flat cloth, for measuring the modelled area.
export function sailState0() { return { boom: 0, luff: 0, flog: 0, depth: 0, side: 1, t: 0, awaLocal: 0, aws: 0, stall: 0 }; }

// ------------------------------------------------------------------ people (M4; layers/people.js)
const SKINS3 = [0xd9a58a, 0xe2b48f, 0xb98563];
/**
 * A low-poly person for the `people` layer (modes spec 3.2 / 6.5): procedural, no faces, built from the shared geometries of `kit` (a layers/common.js makeKit) so a figure
 * owns nothing: removing its group frees it. kind: swimmer | coach | mob | sup | flamingo | dockhand. o = { cap (cap / shirt colour), skin (index), board (SUP board colour) }.
 * Origin: the waterline for floating kinds (the layer rides it on the waves), the feet for standing kinds (coach, dockhand). Forward is -Z.
 * Returns { group, update(el, t), kind }; update animates from el.ph (phase) and el.state ('swim' | 'tread' | 'wave' | 'catch' ...).
 */
export function buildPerson(kit, kind, o) {
  o = o || {};
  const group = new THREE.Group();
  const geo = {
    head: kit.geo('p.head', () => new THREE.SphereGeometry(0.1, 10, 8)),
    cap: kit.geo('p.cap', () => new THREE.SphereGeometry(0.108, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2)),
    limb: kit.geo('p.limb', () => new THREE.CylinderGeometry(0.05, 0.042, 1, 8)),
    torso: kit.geo('p.torso', () => new THREE.CylinderGeometry(0.17, 0.14, 1, 10)),
    ball: kit.geo('p.ball', () => new THREE.SphereGeometry(0.5, 10, 8)),
    box: kit.geo('p.box', () => new THREE.BoxGeometry(1, 1, 1)),
    cone: kit.geo('p.cone', () => new THREE.ConeGeometry(0.5, 1, 8)),
  };
  const skin = kit.std(SKINS3[(o.skin | 0) % 3 < 0 ? 0 : (o.skin | 0) % 3], 0.7), trousers = kit.std(0x23304a, 0.85);
  const accent = kit.std(o.cap == null ? 0x1b2f5c : o.cap, 0.6);
  const mesh = (g, m) => { const x = new THREE.Mesh(g, m); group.add(x); return x; };
  const limb = m => mesh(geo.limb, m);
  const V = (x, y, z) => new THREE.Vector3(x, y, z), tmp = new THREE.Vector3();
  const head = (x, y, z, capped) => { const h = mesh(geo.head, skin); h.position.set(x, y, z); if (capped) { const c = mesh(geo.cap, accent); c.position.set(x, y + 0.012, z); } return h; };
  let upd = () => {};

  if (kind === 'coach' || kind === 'dockhand') { // standing: legs, torso, head, two arms; a coach in a dark jacket and cap, a dock-hand in a yellow hi-vis vest
    const jacket = kit.std(kind === 'dockhand' ? 0xf2d21b : (o.cap == null ? 0x2b3f6b : o.cap), 0.7);
    const legs = [limb(trousers), limb(trousers)], arms = [limb(jacket), limb(jacket)];
    const torso = mesh(geo.torso, jacket);
    stretch(legs[0], V(-0.09, 0.95, 0), V(-0.09, 0.02, 0)); stretch(legs[1], V(0.09, 0.95, 0), V(0.09, 0.02, 0));
    stretch(torso, V(0, 0.95, 0), V(0, 1.47, 0));
    head(0, 1.6, 0, true);
    const sh = [V(-0.21, 1.42, 0), V(0.21, 1.42, 0)];
    upd = (el, t) => {
      const ph = (el.ph || 0) + t, st = el.state;
      // the right arm waves overhead while 'wave' (dock-hand: come in), both reach forward while 'catch' (take the line); otherwise the arms hang a little forward
      if (st === 'wave') tmp.set(0.34, 1.78 + Math.sin(ph * 6) * 0.08, 0.02); else if (st === 'catch') tmp.set(0.2, 1.2, -0.45); else tmp.set(0.27, 0.72, -0.05);
      stretch(arms[1], sh[1], tmp);
      if (st === 'catch') tmp.set(-0.2, 1.2, -0.45); else tmp.set(-0.27, 0.72, -0.05 + (kind === 'coach' ? 0.1 * Math.sin(ph * 0.8) : 0));
      stretch(arms[0], sh[0], tmp);
    };
  } else if (kind === 'swimmer') { // head and a cap above the water, the back just breaking it, arms in a crawl while swimming
    const body = mesh(geo.ball, kit.std(0xe8462e, 0.75)); body.scale.set(0.36, 0.2, 0.85); body.position.set(0, -0.04, 0.05);
    head(0, 0.03, -0.5, true);
    const arms = [limb(skin), limb(skin)];
    upd = (el, t) => {
      const ph = (el.ph || 0) + t, swim = el.state === 'swim' || el.state == null;
      for (let i = 0; i < 2; i++) {
        const a = ph * (swim ? 4.5 : 1.6) + i * Math.PI, lift = Math.max(0, Math.sin(a));
        const sx = i ? 0.2 : -0.2;
        tmp.set(sx * 1.1, swim ? -0.05 + 0.3 * lift : -0.12, swim ? -0.35 - 0.45 * Math.cos(a) : -0.35);
        stretch(arms[i], V(sx, -0.02, -0.3), tmp);
      }
      body.rotation.z = Math.sin(ph * 4.5) * (swim ? 0.12 : 0.03);
    };
  } else if (kind === 'mob') { // the man-overboard dummy: an orange vest, head and arms flung out, riding half under the water
    const vest = kit.std(0xff6a00, 0.6), torso = mesh(geo.torso, vest), arms = [limb(vest), limb(vest)];
    stretch(torso, V(0, -0.3, 0), V(0, 0.28, 0)); torso.scale.x = torso.scale.z = 1.05;
    head(0, 0.42, 0, false);
    const collar = mesh(geo.ball, kit.std(0xffffff, 0.6)); collar.scale.set(0.36, 0.1, 0.3); collar.position.set(0, 0.3, 0);
    stretch(arms[0], V(-0.2, 0.22, 0), V(-0.55, 0.02, -0.1)); stretch(arms[1], V(0.2, 0.22, 0), V(0.55, 0.02, -0.1));
    upd = (el, t) => { const ph = (el.ph || 0) + t; group.rotation.z = Math.sin(ph * 1.3) * 0.08; };
  } else if (kind === 'sup') { // a stand-up paddle board with a rider, paddle in both hands
    const board = mesh(geo.box, kit.std(o.board == null ? 0xf4f4ee : o.board, 0.45)); board.scale.set(0.76, 0.11, 3.2); board.position.set(0, 0.0, 0);
    const nose = mesh(geo.cone, kit.std(o.board == null ? 0xf4f4ee : o.board, 0.45)); nose.scale.set(0.76, 0.5, 0.11); nose.rotation.x = -Math.PI / 2; nose.position.set(0, 0, -1.78);
    const stripe = mesh(geo.box, accent); stripe.scale.set(0.2, 0.115, 2.4); stripe.position.set(0, 0.002, 0);
    const shirt = kit.std(o.cap == null ? 0x1b9ad6 : o.cap, 0.7), legs = [limb(trousers), limb(trousers)], arms = [limb(shirt), limb(shirt)];
    const torso = mesh(geo.torso, shirt), shaft = mesh(geo.limb, kit.std(0x2a2d31, 0.5)), blade = mesh(geo.box, kit.std(0xe8462e, 0.6));
    shaft.scale.set(0.5, 1, 0.5); blade.scale.set(0.2, 0.42, 0.03);
    stretch(legs[0], V(-0.12, 0.92, 0.0), V(-0.2, 0.06, 0.18)); stretch(legs[1], V(0.12, 0.92, 0.0), V(0.2, 0.06, -0.18));
    stretch(torso, V(0, 0.92, 0), V(0, 1.4, 0));
    head(0, 1.54, 0, true);
    upd = (el, t) => {
      const ph = (el.ph || 0) + t, st = el.state === 'paddle' || el.state == null, k = st ? Math.sin(ph * 1.5) : 0;
      const hand0 = V(0.3, 1.45, -0.05), hand1 = V(0.2, 1.0, -0.05 - 0.05 * k);
      const tip = V(0.34, -0.02, -0.55 + 0.9 * (0.5 + 0.5 * k)); // the blade swings back and forth beside the board
      stretch(arms[0], V(0.2, 1.38, 0), hand0); stretch(arms[1], V(-0.2, 1.38, 0), hand1);
      stretch(shaft, V(0.3, 1.55, -0.1), tip); blade.position.copy(tip); blade.position.y += 0.1; blade.rotation.x = -0.4 * k;
    };
  } else if (kind === 'flamingo') { // a pink pool float: body, S-neck, head with an orange beak, tail
    const pink = kit.std(o.cap == null ? 0xff7fb0 : o.cap, 0.55), beak = kit.std(0xff8a1a, 0.6);
    const body = mesh(geo.ball, pink); body.scale.set(0.95, 0.5, 1.25); body.position.set(0, 0.12, 0.05);
    const ring = mesh(geo.ball, kit.std(0xffffff, 0.55)); ring.scale.set(0.72, 0.12, 1.0); ring.position.set(0, 0.0, 0.05);
    const n1 = limb(pink), n2 = limb(pink); n1.scale.set(1.2, 1, 1.2); n2.scale.set(1.0, 1, 1.0);
    stretch(n1, V(0, 0.3, -0.5), V(0, 0.82, -0.62)); stretch(n2, V(0, 0.82, -0.62), V(0, 1.18, -0.7));
    const hd = mesh(geo.ball, pink); hd.scale.set(0.26, 0.24, 0.3); hd.position.set(0, 1.24, -0.74);
    const bk = mesh(geo.cone, beak); bk.scale.set(0.12, 0.26, 0.12); bk.rotation.x = -Math.PI / 2; bk.rotation.z = 0; bk.position.set(0, 1.2, -0.95);
    const tail = mesh(geo.cone, pink); tail.scale.set(0.3, 0.45, 0.2); tail.rotation.x = Math.PI / 2; tail.position.set(0, 0.2, 0.75);
    for (const s of [-1, 1]) { const w = mesh(geo.ball, pink); w.scale.set(0.1, 0.34, 0.6); w.position.set(s * 0.46, 0.3, 0.1); w.rotation.z = s * 0.35; }
    upd = (el, t) => { const ph = (el.ph || 0) + t; group.rotation.y = Math.sin(ph * 0.4) * 0.05; };
  } else throw new Error('buildPerson: unknown kind ' + kind);
  return { group, update: upd, kind };
}
