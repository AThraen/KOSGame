// KØS SEJL 3D - sailors/body.js: the figure geometry (design spec 8.4). Everything is a loft of elliptical rings joined by quads with smooth normals; every vertex is bound to one or two
// bones with a weight (the blend is the ring nearest the joint, so elbows and knees bend smoothly). Vertex attribute `part` (0..7) picks the colour from the palette:
//   0 skin, 1 jacket, 2 trousers, 3 shoes and gloves, 4 headgear, 5 hair, 6 accent (zip, collar), 7 dark (eyes, mouth, chin strap, sunglasses).
// A part boundary never interpolates: every strip of quads has its own copy of its two ring rows (part constant over the strip) while the normals are welded across strips.
// All vertex data is built here from numbers; there are no assets. Triangle budgets: LOD0 <= 1800, LOD1 <= 600, LOD2 <= 160, first-person hands <= 90 (tested).
import * as THREE from '../vendor/three.module.min.js';
import { BI, PONY, restWorld, SPINE_AT, CHEST_AT } from './skeleton.js';

export const PART = { skin: 0, jacket: 1, trousers: 2, shoes: 3, gear: 4, hair: 5, accent: 6, dark: 7 };
export const HAIR_STYLES = ['short', 'long', 'curly', 'bun', 'cap'];
export const HEADGEAR = ['cap', 'bucket', 'helmet'];

// ------------------------------------------------------------------ the builder
export function builder() {
  const pos = [], part = [], si = [], sw = [], idx = [], wkey = [];
  let nkey = 0;
  const nrm = new Map(); // welding key -> accumulated face normal
  const vert = (p, pt, b0, b1, w, key) => {
    const i = pos.length / 3;
    pos.push(p[0], p[1], p[2]); part.push(pt); si.push(b0, b1, 0, 0); sw.push(1 - w, w, 0, 0); wkey.push(key);
    return i;
  };
  const tri = (a, b, c) => {
    idx.push(a, b, c);
    const ax = pos[a * 3], ay = pos[a * 3 + 1], az = pos[a * 3 + 2];
    const ux = pos[b * 3] - ax, uy = pos[b * 3 + 1] - ay, uz = pos[b * 3 + 2] - az, vx = pos[c * 3] - ax, vy = pos[c * 3 + 1] - ay, vz = pos[c * 3 + 2] - az;
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const v of [a, b, c]) { const k = wkey[v]; let t = nrm.get(k); if (!t) { t = [0, 0, 0]; nrm.set(k, t); } t[0] += n[0]; t[1] += n[1]; t[2] += n[2]; }
  };
  const B = {
    get tris() { return idx.length / 3; },
    /**
     * A tube of rings. axis 'y': each ring lies in XZ (r = [along X, along Z]), axis 'z': in XY. rings: [{ c: [x, y, z], r: [a, b], b0, b1, w }], w = the weight of b1 (default b1 = b0).
     * o = { n segments, parts: the part of each strip (or one number), capA / capB: apex offset along the axis beyond the first / last ring (undefined or null = open), capPartA / capPartB }.
     * The winding is outward whichever way the rings run along the axis.
     */
    loft(axis, rings, o) {
      const n = o.n, strips = rings.length - 1, base = nkey; nkey += rings.length * n + 2;
      const ai = axis === 'y' ? 1 : 2;
      const flip = rings[rings.length - 1].c[ai] < rings[0].c[ai];
      const rev = (axis === 'y') !== flip;
      const bb = r => (r.b1 == null ? r.b0 : r.b1);
      const P = (r, k) => { const t = 2 * Math.PI * k / n, ca = Math.cos(t) * r.r[0], sb = Math.sin(t) * r.r[1]; return axis === 'y' ? [r.c[0] + ca, r.c[1], r.c[2] + sb] : [r.c[0] + ca, r.c[1] + sb, r.c[2]]; };
      const partOf = j => (Array.isArray(o.parts) ? o.parts[j] : (o.parts == null ? 0 : o.parts));
      for (let j = 0; j < strips; j++) {
        const pt = partOf(j), A = [], V = [], r0 = rings[j], r1 = rings[j + 1];
        for (let k = 0; k < n; k++) {
          A.push(vert(P(r0, k), pt, r0.b0, bb(r0), r0.w || 0, base + j * n + k));
          V.push(vert(P(r1, k), pt, r1.b0, bb(r1), r1.w || 0, base + (j + 1) * n + k));
        }
        for (let k = 0; k < n; k++) {
          const k2 = (k + 1) % n;
          if (rev) { tri(A[k], V[k], A[k2]); tri(A[k2], V[k], V[k2]); } else { tri(A[k], A[k2], V[k]); tri(A[k2], V[k2], V[k]); }
        }
      }
      const cap = (r, off, key, at, pt) => {
        const apex = vert(axis === 'y' ? [r.c[0], r.c[1] + off, r.c[2]] : [r.c[0], r.c[1], r.c[2] + off], pt, r.b0, bb(r), r.w || 0, key), ring = [];
        for (let k = 0; k < n; k++) ring.push(vert(P(r, k), pt, r.b0, bb(r), r.w || 0, base + at * n + k));
        const low = (at === 0) !== flip, a = axis === 'y' ? low : !low; // outward = away from the tube along the axis
        for (let k = 0; k < n; k++) { const k2 = (k + 1) % n; if (a) tri(ring[k], ring[k2], apex); else tri(ring[k2], ring[k], apex); }
      };
      if (o.capA != null) cap(rings[0], o.capA, base + rings.length * n, 0, o.capPartA == null ? partOf(0) : o.capPartA);
      if (o.capB != null) cap(rings[rings.length - 1], o.capB, base + rings.length * n + 1, rings.length - 1, o.capPartB == null ? partOf(strips - 1) : o.capPartB);
    },
    /** A grid of points (rows of columns) as quads. ws (optional) = per-row weights { b0, b1, w } else `bone`. flip reverses the winding. */
    grid(pts, pt, bone, flip, ws) {
      const key0 = nkey; nkey += pts.length * pts[0].length;
      const V = pts.map((row, r) => row.map((p, c) => { const w = ws ? ws[r] : null; return w ? vert(p, pt, w.b0, w.b1, w.w, key0 + r * row.length + c) : vert(p, pt, bone, bone, 0, key0 + r * row.length + c); }));
      for (let r = 0; r < pts.length - 1; r++) for (let c = 0; c < pts[0].length - 1; c++) {
        const a = V[r][c], b = V[r][c + 1], d = V[r + 1][c], e = V[r + 1][c + 1];
        if (!flip) { tri(a, d, b); tri(b, d, e); } else { tri(a, b, d); tri(b, e, d); }
      }
    },
    finish() {
      const g = new THREE.BufferGeometry(), n = new Float32Array(pos.length);
      for (let i = 0; i < wkey.length; i++) {
        const t = nrm.get(wkey[i]) || [0, 1, 0], l = Math.hypot(t[0], t[1], t[2]) || 1;
        n[i * 3] = t[0] / l; n[i * 3 + 1] = t[1] / l; n[i * 3 + 2] = t[2] / l;
      }
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pos), 3));
      g.setAttribute('normal', new THREE.BufferAttribute(n, 3));
      g.setAttribute('part', new THREE.BufferAttribute(new Float32Array(part), 1));
      g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(si), 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(new Float32Array(sw), 4));
      g.setIndex(idx);
      g.computeBoundingSphere();
      g.userData.triangles = idx.length / 3;
      if (this.capPeak) g.userData.capPeak = this.capPeak; // the peak's two rows (capPeakRows), for the tests
      return g;
    },
  };
  return B;
}

/** An ellipsoid (or the cut from latitude phi0 to phi1, 0 = the top pole) as a loft of N rings at the middle of N equal bands, closed to the poles by fans. c centre, r radii [x, y, z]. */
function ellipsoid(B, c, r, o) {
  const N = o.rings, p0 = o.phi0 == null ? 0 : o.phi0, p1 = o.phi1 == null ? Math.PI : o.phi1, bone = o.bone, b1 = o.b1 == null ? bone : o.b1, w = o.w || 0, rings = [];
  for (let i = 0; i < N; i++) {
    const ph = p0 + (p1 - p0) * (i + 0.5) / N, sph = Math.sin(ph);
    rings.push({ c: [c[0], c[1] + r[1] * Math.cos(ph), c[2] + (o.zShift || 0) * (i + 0.5) / N], r: [r[0] * sph, r[2] * sph], b0: bone, b1, w });
  }
  const top = r[1] * (Math.cos(p0) - Math.cos(p0 + (p1 - p0) * 0.5 / N)), bot = r[1] * (Math.cos(p1) - Math.cos(p0 + (p1 - p0) * (N - 0.5) / N));
  B.loft('y', rings, { n: o.n, parts: o.part, capA: top, capB: o.open ? null : bot });
}

// ------------------------------------------------------------------ the figure
const lerp = (a, b, t) => a + (b - a) * t;
const interp = (tab, t) => { // tab: [[t, ...values]] ascending
  if (t <= tab[0][0]) return tab[0].slice(1);
  for (let i = 0; i < tab.length - 1; i++) if (t <= tab[i + 1][0]) { const u = (t - tab[i][0]) / (tab[i + 1][0] - tab[i][0]); return tab[i].slice(1).map((v, k) => lerp(v, tab[i + 1][k + 1], u)); }
  return tab[tab.length - 1].slice(1);
};

/**
 * The geometry of one figure. bd = a build (skeleton.BUILDS), o = { hair, gear, shorts, glasses, lod, hands }. LOD 0 / 1 / 2, or the first-person hands (forearms and mittens only).
 * Rest pose, boat-frame axes, feet on y = 0. The skeleton is skeleton.createSkeleton(bd, hair === 'long'). o.hair 'cap' = no hair mesh; gear null = bare head.
 */
export function buildFigure(bd, o) {
  o = o || {};
  const lod = o.lod || 0, hair = o.hair || 'short', gear = o.gear || null, shorts = !!o.shorts;
  const W = restWorld(bd), B = builder(), f = bd.H / 1.75, P = PART, hw = bd.sw, T = bd.torso, pel = W.pelvis, hd = bd.head;
  const hi = lod === 0;
  const nL = hi ? 8 : 6, nT = hi ? 10 : 6, nH = hi ? 14 : 6;
  const Cy = W.head[1] + 0.5 * hd, HR = [0.36 * hd, 0.5 * hd, 0.42 * hd]; // head centre and radii

  if (o.hands) { handsOnly(B, bd, W, f); return B.finish(); }
  if (lod === 2) { lowFigure(B, bd, W, f, o, Cy, HR); return B.finish(); }

  const wTorso = t => {
    if (t <= 0) return { b0: BI.pelvis, w: 0 };
    if (t < SPINE_AT) return { b0: BI.pelvis, b1: BI.spine, w: t / SPINE_AT };
    if (t < CHEST_AT) return { b0: BI.spine, b1: BI.chest, w: (t - SPINE_AT) / (CHEST_AT - SPINE_AT) };
    return { b0: BI.chest, w: 0 };
  };
  // ---- torso and life jacket: [height fraction of the torso, half-width / hw, half-depth / hw, part of the strip above]
  const TORSO = hi
    ? [[-0.2, 0.66, 0.46, 2], [-0.03, 0.74, 0.5, 2], [0.0, 0.8, 0.6, 1], [0.22, 0.78, 0.56, 1], [0.5, 0.82, 0.6, 1], [0.76, 0.92, 0.62, 1], [0.95, 0.9, 0.55, 6], [1.02, 0.5, 0.4, 6], [1.08, 0.32, 0.3, 6]]
    : [[-0.2, 0.66, 0.46, 2], [0.0, 0.8, 0.6, 1], [0.45, 0.82, 0.6, 1], [0.9, 0.9, 0.58, 6], [1.06, 0.36, 0.3, 6]];
  {
    const rings = TORSO.map(s => Object.assign({ c: [0, pel[1] + s[0] * T, 0], r: [s[1] * hw, s[2] * hw] }, wTorso(Math.max(0, s[0]))));
    const parts = TORSO.slice(0, -1).map(s => s[3]);
    B.loft('y', rings, { n: nT, parts, capA: -0.01, capB: 0.01, capPartA: 2, capPartB: 6 });
    if (hi) { // the front zip: a thin accent stripe down the jacket, welded to the same bones
      const ts = [0.02, 0.2, 0.45, 0.7, 0.93], rows = [], ws = [];
      for (const t of ts) { const [rx, rz] = interp(TORSO.map(s => [s[0], s[1], s[2]]), t), z = -rz * hw - 0.002; rows.push([[-0.045 * hw, pel[1] + t * T, z], [0.045 * hw, pel[1] + t * T, z]]); const w = wTorso(t); ws.push({ b0: w.b0, b1: w.b1 == null ? w.b0 : w.b1, w: w.w }); }
      B.grid(rows, P.accent, 0, false, ws);
    }
  }
  // ---- neck and head
  {
    const r = 0.27 * hw;
    B.loft('y', [{ c: [0, pel[1] + T, 0], r: [r, r], b0: BI.neck }, { c: [0, W.head[1], 0], r: [r * 0.95, r * 0.95], b0: BI.neck, b1: BI.head, w: 0.5 }, { c: [0, Cy, 0], r: [r * 0.9, r * 0.9], b0: BI.head }],
      { n: hi ? 8 : 6, parts: 0, capB: 0 });
    ellipsoid(B, [0, Cy, 0], HR, { n: nH, rings: hi ? 8 : 4, bone: BI.head, part: P.skin });
    if (hi) {
      const surf = (x, y) => -HR[2] * Math.sqrt(Math.max(0.05, 1 - (x / HR[0]) ** 2 - ((y - Cy) / HR[1]) ** 2)); // front of the head at (x, y)
      for (const sx of [-1, 1]) {
        const ex = sx * 0.2 * hd, ey = Cy + 0.06 * hd;
        ellipsoid(B, [ex, ey, surf(ex, ey) + 0.012 * hd], [0.062 * hd, 0.08 * hd, 0.034 * hd], { n: 6, rings: 3, bone: BI.head, part: P.dark }); // the eyes (big, friendly)
        // the eyebrows: a short raised ribbon over each eye, in the hair colour (the dark colour for a bald-looking cap)
        const bx = sx * 0.2 * hd, by = Cy + 0.06 * hd + 0.135 * hd, br = [];
        for (let i = 0; i < 3; i++) { const u = (i - 1), x = bx + u * 0.05 * hd, y = by + (sx * u) * 0.012 * hd; br.push([x, y, surf(x, y) - 0.004 * hd, y - 0.028 * hd, surf(x, y - 0.028 * hd) - 0.004 * hd]); }
        B.grid([br.map(c => [c[0], c[1], c[2]]), br.map(c => [c[0], c[3], c[4]])], P.hair, BI.head, true);
        ellipsoid(B, [sx * 0.365 * hd, Cy - 0.03 * hd, -0.02 * hd], [0.03 * hd, 0.065 * hd, 0.05 * hd], { n: 6, rings: 3, bone: BI.head, part: P.skin }); // the ears: small, rounded, in skin colour, just in front of the hair edge
      }
      ellipsoid(B, [0, Cy - 0.06 * hd, surf(0, Cy - 0.06 * hd) + 0.005 * hd], [0.07 * hd, 0.08 * hd, 0.07 * hd], { n: 5, rings: 2, bone: BI.head, part: P.skin }); // the nose
      const sm = []; // the smile: a curved ribbon, two rows, wide and clearly upturned
      for (let i = 0; i < 7; i++) { const u = (i - 3) / 3, x = u * 0.15 * hd, y = Cy - 0.2 * hd + 0.07 * hd * u * u; sm.push([x, y, surf(x, y) - 0.002 * hd, y - 0.022 * hd, surf(x, y - 0.022 * hd) - 0.002 * hd]); }
      B.grid([sm.map(s => [s[0], s[1], s[2]]), sm.map(s => [s[0], s[3], s[4]])], P.dark, BI.head, true);
      if (o.glasses) { const g = []; for (let i = 0; i < 7; i++) { const x = (i - 3) * 0.1 * hd, y = Cy + 0.08 * hd; g.push([[x, y + 0.05 * hd, surf(x, y + 0.05 * hd) - 0.006 * hd], [x, y - 0.05 * hd, surf(x, y - 0.05 * hd) - 0.006 * hd]]); } B.grid([g.map(c => c[0]), g.map(c => c[1])], P.dark, BI.head, true); }
    }
  }
  // ---- hair and headgear
  hairAndGear(B, bd, W, o, hi, nH, Cy, HR);
  // ---- arms (sleeves), mittens, legs, shoes
  const limbs = (sx, S) => {
    const U = bd.upper, F = bd.fore, wx = W['upperArm' + S][0], wy = W['upperArm' + S][1], rr = [0.044, 0.058, 0.05, 0.043, 0.04, 0.034].map(v => v * f);
    const ys = [0.045, 0, -0.5 * U, -U, -U - 0.5 * F, -U - F];
    const arm = (hi ? [0, 1, 2, 3, 4, 5] : [1, 3, 5]).map(i => {
      const y = ys[i], bw = i < 3 ? { b0: BI['upperArm' + S] } : i === 3 ? { b0: BI['upperArm' + S], b1: BI['foreArm' + S], w: 0.5 } : i === 4 ? { b0: BI['foreArm' + S] } : { b0: BI['foreArm' + S], b1: BI['hand' + S], w: 0.5 };
      return Object.assign({ c: [wx, wy + y, W['upperArm' + S][2]], r: [rr[i] * (i === 0 ? 1 : 1), rr[i] * 0.95] }, bw);
    });
    B.loft('y', arm, { n: nL, parts: 1, capA: 0.02 * f });
    // mitten (a rounded block) and thumb, one bone; the wrist ring of the sleeve is shared by position
    const h = bd.hand, gy = wy - U - F, gl = [[0, 0.034, 0.03], [0.35, 0.05, 0.026], [0.75, 0.048, 0.024], [1.0, 0.03, 0.018]];
    const mit = gl.map((g, i) => Object.assign({ c: [wx, gy - g[0] * h, W['upperArm' + S][2]], r: [g[1] * f, g[2] * f] }, i === 0 ? { b0: BI['foreArm' + S], b1: BI['hand' + S], w: 0.5 } : { b0: BI['hand' + S] }));
    B.loft('y', hi ? mit : [mit[0], mit[2], mit[3]], { n: hi ? 8 : 5, parts: 3, capB: -0.02 * f });
    if (hi) ellipsoid(B, [wx - sx * 0.036 * f, gy - 0.3 * h, W['upperArm' + S][2] - 0.022 * f], [0.015 * f, 0.034 * f, 0.016 * f], { n: 5, rings: 2, bone: BI['hand' + S], part: P.shoes });
    // leg
    const th = bd.thigh, sh = bd.shin, hx = W['thigh' + S][0], hy = W['thigh' + S][1], lr = [0.09, 0.085, 0.078, 0.066, 0.058, 0.055, 0.045, 0.036].map(v => v * f);
    const ly = [0.03, 0, -0.25 * th, -0.6 * th, -th, -th - 0.3 * sh, -th - 0.65 * sh, -th - sh];
    const lw = i => (i < 4 ? { b0: BI['thigh' + S] } : i === 4 ? { b0: BI['thigh' + S], b1: BI['shin' + S], w: 0.5 } : i < 7 ? { b0: BI['shin' + S] } : { b0: BI['shin' + S], b1: BI['foot' + S], w: 0.5 });
    const li = hi ? [0, 1, 2, 3, 4, 5, 6, 7] : [1, 4, 7];
    B.loft('y', li.map(i => Object.assign({ c: [hx, hy + ly[i], W['thigh' + S][2]], r: [lr[i], lr[i]] }, lw(i))), { n: nL, parts: shorts ? (hi ? [2, 2, 2, 0, 0, 0, 0] : [2, 0]) : 2, capA: 0.0, capB: 0.0, capPartB: shorts ? 0 : 2 });
    // shoe
    const fx = hx, fy = hy - th - sh, a = bd.ankle, shoe = [[-0.17, 0.3, 0.034], [-0.1, 0.45, 0.046], [0.0, 0.6, 0.048], [0.06, 0.55, 0.04]];
    B.loft('z', (hi ? shoe : [shoe[0], shoe[2], shoe[3]]).map(s => ({ c: [fx, fy - a + s[1] * a, W['foot' + S][2] + s[0] * f], r: [s[2] * f, s[1] * a], b0: BI['foot' + S] })), { n: hi ? 8 : 5, parts: 3, capA: -0.03 * f, capB: 0.015 * f });
  };
  limbs(-1, 'L'); limbs(1, 'R');
  return B.finish();
}

/**
 * The peak of a cap (S1): rows[0] is its inner edge, the vertices of the dome's lower rim over the front arc (-60 .. +60 degrees of yaw: the same y and radii, the same azimuth steps as the dome's own ring, so there is no gap
 * between the crown and the brim); rows[1] is the outer edge, 0.34 head heights further forward and tipped down 10 degrees. top = the dome's apex, r = the head radii; hi = lod 0 (12 segments, 4 rings), else 6 and 2.
 */
export function capPeakRows(hd, top, r, hi) {
  const [rx, ry, rz] = r, n = hi ? 12 : 6, N = hi ? 4 : 2, ph = Math.PI * 0.38 * (N - 0.5) / N, y = top[1] + ry * 1.04 * Math.cos(ph), sp = Math.sin(ph), rows = [[], []], L = 0.34 * hd, drop = L * Math.sin(10 * Math.PI / 180);
  for (let k = 0; k < n; k++) {
    const t = 2 * Math.PI * k / n, a = ((t - 1.5 * Math.PI + 3 * Math.PI) % (2 * Math.PI)) - Math.PI; // yaw off the front (t = 270 degrees is straight ahead: z = -1)
    if (Math.abs(a) > Math.PI / 3 + 1e-6) continue;
    const x = Math.cos(t) * rx * 1.1 * sp, z = top[2] + Math.sin(t) * rz * 1.1 * sp;
    rows[0].push([x, y, z]); rows[1].push([x * 1.08, y - drop, z - L * Math.cos(a)]);
  }
  return rows;
}

function hairAndGear(B, bd, W, o, hi, nH, Cy, HR) {
  const P = PART, hd = bd.head, gear = o.gear || null, hair = o.hair || 'short', hb = BI.head;
  const [rx, ry, rz] = HR, hairCol = P.hair, gp = P.gear;
  if (gear) {
    const top = [0, Cy + 0.04 * hd, 0.01 * hd];
    if (gear === 'cap') {
      ellipsoid(B, top, [rx * 1.1, ry * 1.04, rz * 1.1], { n: hi ? 12 : 6, rings: hi ? 4 : 2, phi0: 0, phi1: Math.PI * 0.38, bone: hb, part: gp, open: true });
      const rows = B.capPeak = capPeakRows(hd, top, [rx, ry, rz], hi); // the peak starts ON the dome's lower rim over the front arc and tips down from there
      B.grid(rows, gp, hb, true); if (hi) B.grid(rows, gp, hb, false);
    } else if (gear === 'bucket') {
      ellipsoid(B, top, [rx * 1.1, ry * 1.04, rz * 1.1], { n: hi ? 10 : 6, rings: hi ? 4 : 2, phi0: 0, phi1: Math.PI * 0.42, bone: hb, part: gp, open: true });
      const y0 = top[1] + ry * 1.04 * Math.cos(Math.PI * 0.42), r0 = Math.sin(Math.PI * 0.42);
      const rg = [[1.0, 0, 1.0], [1.5, -0.06 * hd, 1.5], [1.55, -0.08 * hd, 1.55], [1.1, -0.01 * hd, 1.1]].map(s => ({ c: [0, y0 + s[1], top[2]], r: [rx * 1.1 * r0 * s[0], rz * 1.1 * r0 * s[2]], b0: hb }));
      B.loft('y', rg, { n: hi ? 10 : 6, parts: gp });
    } else { // helmet
      ellipsoid(B, top, [rx * 1.14, ry * 1.08, rz * 1.14], { n: hi ? 12 : 6, rings: hi ? 5 : 3, phi0: 0, phi1: Math.PI * 0.44, bone: hb, part: gp, open: true });
      if (hi) {
        for (const sx of [-1, 1]) {
          ellipsoid(B, [sx * 0.42 * hd, Cy - 0.01 * hd, 0.03 * hd], [0.05 * hd, 0.1 * hd, 0.09 * hd], { n: 6, rings: 2, bone: hb, part: gp });
          B.grid([[[sx * 0.4 * hd, Cy - 0.08 * hd, 0.0], [sx * 0.4 * hd + 0.012 * hd, Cy - 0.08 * hd, 0.0]], [[sx * 0.24 * hd, Cy - 0.5 * hd, -0.1 * hd], [sx * 0.24 * hd + 0.012 * hd, Cy - 0.5 * hd, -0.1 * hd]]], P.dark, hb, sx > 0);
        }
      }
    }
  }
  if (hair === 'cap') return;
  const hc = [0, Cy + 0.03 * hd, 0.05 * hd], hr = [rx * 1.06, ry * 1.06, rz * 1.03];
  if (hair === 'long' || hair === 'short' || hair === 'bun') {
    if (!gear && hair !== 'cap') ellipsoid(B, hc, hr, { n: hi ? 10 : 6, rings: hi ? 4 : 2, phi0: 0, phi1: Math.PI * 0.62, bone: hb, part: hairCol, open: true });
    else {
      // the hair that shows under a cap or helmet: a volume that wraps the back and the sides of the skull from the ears back (never in front of the face or over the cheeks) down to the nape, a little larger than the head
      ellipsoid(B, [0, Cy + 0.0 * hd, 0.3 * rz], [rx * 1.07, ry * 0.7, rz * 0.9], { n: hi ? 12 : 6, rings: hi ? 4 : 2, bone: hb, part: hairCol });
      if (hi && gear === 'cap') ellipsoid(B, [0, Cy + 0.17 * hd, -rz * 0.86], [0.26 * hd, 0.05 * hd, 0.07 * hd], { n: 6, rings: 2, bone: hb, part: hairCol }); // a fringe under the peak
    }
  }
  if (hair === 'long') { // the ponytail on its own bone: hangs from the back of the head
    const pw = restWorld(bd).pony, L = 1.1 * hd, rr = [0.1, 0.12, 0.1, 0.075, 0.04].map(v => v * hd * 1.2);
    B.loft('y', rr.map((r, i) => ({ c: [pw[0], pw[1] - L * i / 4, pw[2]], r: [r, r], b0: PONY })).slice(0, hi ? 5 : 3), { n: hi ? 6 : 4, parts: hairCol, capA: 0.0, capB: -0.03 * hd });
  } else if (hair === 'bun') {
    ellipsoid(B, [0, Cy + 0.5 * ry + 0.2 * hd, 0.2 * hd], [0.3 * hd, 0.26 * hd, 0.3 * hd], { n: hi ? 6 : 5, rings: hi ? 3 : 2, bone: hb, part: hairCol });
  } else if (hair === 'curly' && hi) {
    const cr = [0.26 * hd, 0.24 * hd, 0.26 * hd];
    if (!gear) {
      ellipsoid(B, [0, Cy + 0.5 * ry, 0.02 * hd], cr, { n: 5, rings: 2, bone: hb, part: hairCol });
      for (let i = 0; i < 8; i++) { const a = (i - 3.5) * 0.7; ellipsoid(B, [Math.sin(a) * rx * 0.95, Cy + 0.38 * ry, Math.cos(a) * rz * 0.9 + 0.02 * hd], cr, { n: 5, rings: 2, bone: hb, part: hairCol }); } // a wreath over the top and round the back (never the face)
    } else for (let i = 0; i < 5; i++) { const a = (i - 2) * 0.62; ellipsoid(B, [Math.sin(a) * rx * 1.0, Cy - 0.12 * ry, Math.cos(a) * rz * 1.0], cr, { n: 5, rings: 2, bone: hb, part: hairCol }); }
  } else if (hair === 'curly' && !gear) {
    ellipsoid(B, hc, [rx * 1.14, ry * 1.12, rz * 1.1], { n: 6, rings: 3, phi0: 0, phi1: Math.PI * 0.7, bone: hb, part: hairCol, open: true });
  }
}

/** First-person hands: forearms and mittens only (about 80 triangles), bound to the same skeleton. */
function handsOnly(B, bd, W, f) {
  const U = bd.upper, F = bd.fore, h = bd.hand;
  for (const [S, sx] of [['L', -1], ['R', 1]]) {
    const wx = W['upperArm' + S][0], wy = W['upperArm' + S][1], z = W['upperArm' + S][2], gy = wy - U - F;
    B.loft('y', [{ c: [wx, wy - U, z], r: [0.043 * f, 0.041 * f], b0: BI['foreArm' + S] }, { c: [wx, gy, z], r: [0.034 * f, 0.032 * f], b0: BI['foreArm' + S], b1: BI['hand' + S], w: 0.5 }], { n: 5, parts: 1, capA: 0.0 });
    B.loft('y', [{ c: [wx, gy, z], r: [0.034 * f, 0.03 * f], b0: BI['foreArm' + S], b1: BI['hand' + S], w: 0.5 }, { c: [wx, gy - 0.35 * h, z], r: [0.05 * f, 0.026 * f], b0: BI['hand' + S] }, { c: [wx, gy - h, z], r: [0.03 * f, 0.018 * f], b0: BI['hand' + S] }], { n: 5, parts: 3, capB: -0.02 * f });
  }
}

/** LOD2: a head, a torso, two leg blobs, two arm blobs (about 130 triangles), the same skeleton, only five bones used. */
function lowFigure(B, bd, W, f, o, Cy, HR) {
  const P = PART, hw = bd.sw, T = bd.torso, pel = W.pelvis;
  ellipsoid(B, [0, Cy, 0], HR, { n: 5, rings: 3, bone: BI.head, part: P.skin });
  if (o.gear) ellipsoid(B, [0, Cy + 0.04 * bd.head, 0], [HR[0] * 1.1, HR[1] * 1.04, HR[2] * 1.1], { n: 5, rings: 1, phi0: 0, phi1: Math.PI * 0.5, bone: BI.head, part: P.gear, open: true });
  else if ((o.hair || 'short') !== 'cap') ellipsoid(B, [0, Cy + 0.03 * bd.head, 0.05 * bd.head], [HR[0] * 1.06, HR[1] * 1.06, HR[2] * 1.03], { n: 5, rings: 1, phi0: 0, phi1: Math.PI * 0.6, bone: BI.head, part: P.hair, open: true });
  B.loft('y', [{ c: [0, pel[1] - 0.1 * T, 0], r: [0.7 * hw, 0.5 * hw], b0: BI.pelvis }, { c: [0, pel[1] + 0.5 * T, 0], r: [0.85 * hw, 0.6 * hw], b0: BI.spine, b1: BI.chest, w: 0.5 }, { c: [0, pel[1] + 1.02 * T, 0], r: [0.5 * hw, 0.4 * hw], b0: BI.chest }], { n: 4, parts: 1, capA: 0, capB: 0 });
  for (const [S, sx] of [['L', -1], ['R', 1]]) {
    const t = W['thigh' + S], a = W['upperArm' + S], r = 0.07 * f;
    B.loft('y', [{ c: [t[0], t[1], t[2]], r: [r, r], b0: BI['thigh' + S] }, { c: [t[0], t[1] - bd.thigh, t[2]], r: [r * 0.8, r * 0.8], b0: BI['shin' + S] }, { c: [t[0], t[1] - bd.thigh - bd.shin, t[2]], r: [r * 0.6, r * 0.7], b0: BI['foot' + S] }], { n: 3, parts: 2, capA: 0, capB: 0 });
    B.loft('y', [{ c: [a[0], a[1], a[2]], r: [0.055 * f, 0.055 * f], b0: BI['upperArm' + S] }, { c: [a[0], a[1] - bd.upper, a[2]], r: [0.045 * f, 0.045 * f], b0: BI['foreArm' + S] }, { c: [a[0], a[1] - bd.upper - bd.fore, a[2]], r: [0.04 * f, 0.04 * f], b0: BI['hand' + S] }], { n: 3, parts: 1, capA: 0, capB: 0 });
  }
}
