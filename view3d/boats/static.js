// KØS SEJL 3D - boats/static.js: the cheap static boat models of the boat scenery (docs/superpowers/specs/2026-12-09-view3d-boat-scenery-design.md, section 7).
// Everything is built in code from plain BufferGeometry: no textures, no downloaded models. Every variant is ONE merged geometry (hull + fittings) with
//   position, normal (flat, unit), color (fixed vertex colour, linear) and tintMask (1 on hull and cabin-top vertices, 0 on mast, boom, covers, windows, fenders, ...),
// so that one InstancedMesh per (variant, LOD) can be tinted per instance: tintPatch() mixes instanceColor into the vertex colour by tintMask.
// Boat-local frame: -Z is the bow, +Y up, waterline at y 0, the hull skirt reaches 0.1 m below it (the boat never shows a gap while it rocks).
// Each variant has a `full` geometry (what a person at 30-150 m sees) and a `far` twin (<= 60 triangles: hull prism, mast stick, cabin box).
//
//   VARIANTS                         the table: { id, kind, variant, L, B, cap } (cap = triangle budget of the full twin)
//   buildVariant(kind, variant)      -> { full, far, L, B, tris, farTris }   (geometries are tracked: liveCounts())
//   createStatics()                  -> a lazy cache { get(kind, variant), full(...), far(...), material, dispose(), stats() } (dispose is idempotent)
//   mergeFar(list)                   -> { geometry, ranges } one merged far geometry for a list of { kind, variant } (draw ranges per entry)
//   makeMaterial() / tintPatch(m)    the shared vertex-colour material and the onBeforeCompile patch (instanceColor mixed by tintMask)
//   liveCounts()                     { geometries, materials } created here and not yet disposed (the build / dispose tests compare it with the baseline)
import * as THREE from '../vendor/three.module.min.js';

// ----------------------------------------------------------------------------- variant table (spec 7)
export const SLOOP_SIZES = [[6.4, 2.3], [7.6, 2.6], [8.6, 2.9], [9.4, 3.2]];
export const COVER_COLORS = [0x1f2f55, 0x5f7260];   // navy, grey-green (sloop variant = size * 2 + cover): the colours baked into the geometry (tests, contact sheets)
/** The per-instance cover palette of the sloops (review of B2b: every cover was the same navy). tintMask 2 marks cover vertices; the instance picks an entry by the fraction bits of instanceColor.r
 *  (encodeCover): navy about 30 %, grey, sand, burgundy, forest green, white, and 25 % of the sloops with no cover (a plain white hatch). Weights sum to 100. */
export const COVER_PALETTE = [[0x1f2f55, 30], [0x6d7378, 11], [0xcdbf9a, 10], [0x6b1f2a, 9], [0x1f4a31, 9], [0xe9ecef, 6], [0xe2e4e6, 25]];
/** Fold the palette index (0..7) into a linear hull colour channel: the channel keeps its 8-bit value to within 1/255, the index sits in the 3 fraction bits of channel * 255. */
export function encodeCover(r, idx) { return (Math.floor(r * 255) + (idx + 0.5) / 8) / 255; }
export const MOTOR_SIZES = [[5.8, 2.2], [7.4, 2.7], [8.4, 2.9]];
export const DIMS = {
  tender: [4.0, 1.6], opti: [2.31, 1.13], zest: [3.5, 1.42], hboat: [8.28, 2.18], rib0: [4.8, 2.1], rib1: [6.0, 2.3],
};
export const VARIANTS = [];
SLOOP_SIZES.forEach((d, s) => [0, 1].forEach(c => VARIANTS.push({ id: 'sloop:' + (s * 2 + c), kind: 'sloop', variant: s * 2 + c, L: d[0], B: d[1], cap: 520 })));
MOTOR_SIZES.forEach((d, i) => VARIANTS.push({ id: 'motor:' + i, kind: 'motor', variant: i, L: d[0], B: d[1], cap: 480 }));
VARIANTS.push({ id: 'tender:0', kind: 'tender', variant: 0, L: 4.0, B: 1.6, cap: 140 });
VARIANTS.push({ id: 'opti:0', kind: 'opti', variant: 0, L: 2.31, B: 1.13, cap: 240 });   // upright, on a trolley or afloat, sail furled on the boom
VARIANTS.push({ id: 'opti:1', kind: 'opti', variant: 1, L: 2.31, B: 1.13, cap: 240 });   // keel up on a rack (gunwale at y 0.6 where the rack beams are)
VARIANTS.push({ id: 'opti:2', kind: 'opti', variant: 2, L: 2.31, B: 1.13, cap: 240 });   // upright with a canvas cover over the cockpit and no mast (a boat on a trolley or a buoy, B3)
VARIANTS.push({ id: 'zest:0', kind: 'zest', variant: 0, L: 3.5, B: 1.42, cap: 220 });
VARIANTS.push({ id: 'rib:0', kind: 'rib', variant: 0, L: 4.8, B: 2.1, cap: 400 });
VARIANTS.push({ id: 'rib:1', kind: 'rib', variant: 1, L: 6.0, B: 2.3, cap: 400 });
VARIANTS.push({ id: 'hboat:0', kind: 'hboat', variant: 0, L: 8.28, B: 2.18, cap: 450 });
// pieces with no L x B contract (nominal size only): the dinghy trolley, the rack, one fender, the mooring buoy (float + pennant)
VARIANTS.push({ id: 'trolley:0', kind: 'trolley', variant: 0, L: 2.0, B: 1.0, cap: 160, free: true });
VARIANTS.push({ id: 'rack:0', kind: 'rack', variant: 0, L: 2.6, B: 1.3, cap: 120, free: true });
VARIANTS.push({ id: 'fender:0', kind: 'fender', variant: 0, L: 0.15, B: 0.15, cap: 24, free: true });
VARIANTS.push({ id: 'buoy:0', kind: 'buoy', variant: 0, L: 0.8, B: 0.8, cap: 120, free: true });
export const FAR_CAP = 60;
/** The lowest point of the land pieces, i.e. the ground they stand on (the table position is the model origin): the trolley's wheels reach -0.43, so an Optimist on a trolley
 *  is placed with its origin 0.43 m above the ground; the rack stands with its feet at 0 and the keel-up Optimist (opti:1) sits on its beams at y 0.6. */
export const GROUND_Y = { trolley: -0.43, rack: 0 };

// ----------------------------------------------------------------------------- tracking (geometry / material counts for the dispose tests)
const live = { geometries: 0, materials: 0 };
export function liveCounts() { return { geometries: live.geometries, materials: live.materials }; }
function track(obj, key) {
  live[key]++;
  let done = false; obj.addEventListener('dispose', () => { if (!done) { done = true; live[key]--; } });
  return obj;
}

// ----------------------------------------------------------------------------- colours (linear, through THREE.Color so they match instanceColor)
const _c = new THREE.Color(), COL = {};
function rgb(hex) { return COL[hex] || (COL[hex] = (_c.setHex(hex), [_c.r, _c.g, _c.b])); }
const WHITE = rgb(0xffffff), ANTIFOUL = rgb(0x7f7c78), DECK = rgb(0xcfc9bb), TEAK = rgb(0x8d7a5c), GLASS = rgb(0x5f7f98), DARK = rgb(0x24272b), WIRE = rgb(0xb8bcc0);
const ALU = rgb(0xb4b9be), RUBBER = rgb(0x2b2b2d), FENDER = rgb(0xdfe6ee), ENGINE = rgb(0x6a7077), SAILCLOTH = rgb(0xe8e4d8), CANVAS = rgb(0x1f2f55), SEAT = rgb(0xd7d2c4);

// ----------------------------------------------------------------------------- accumulator: flat-shaded triangles with colour and tint mask
class Acc {
  constructor() { this.p = []; this.c = []; this.m = []; this.cr = []; this.nor = null; this.crease = 35; }   // crease: smoothing angle (degrees) for tintMask-1 triangles; nor (optional): normals kept as they are (mergeFar)
  get tris() { return this.p.length / 9; }
  /** One triangle. `ref` (optional) is a point inside the solid: the winding is chosen so that the normal points away from it (toward it with `inward`). */
  tri(a, b, c, col, tm, ref, inward) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    if (nx * nx + ny * ny + nz * nz < 1e-12) return;
    const cx = (a[0] + b[0] + c[0]) / 3, cy = (a[1] + b[1] + c[1]) / 3, cz = (a[2] + b[2] + c[2]) / 3;
    if (ref) { const d = nx * (cx - ref[0]) + ny * (cy - ref[1]) + nz * (cz - ref[2]); if (inward ? d > 0 : d < 0) { const t = b; b = c; c = t; } }
    const k = typeof col === 'function' ? col(cx, cy, cz) : col;
    this.p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
    for (let i = 0; i < 3; i++) { this.c.push(k[0], k[1], k[2]); this.m.push(tm); }
    this.cr.push(tm === 1 ? Math.cos(this.crease * Math.PI / 180) : 2);   // 2: never smoothed (fittings stay crisp)
  }
  /** A thin strip a-b (+ dz in z) seen from both sides: shrouds. */
  strip(a, b, dz, col, tm) {
    const A = a, B = b, C = [b[0], b[1], b[2] + dz], D = [a[0], a[1], a[2] + dz];
    this.tri(A, B, C, col, tm); this.tri(A, C, D, col, tm); this.tri(A, C, B, col, tm); this.tri(A, D, C, col, tm);
  }
  quad(a, b, c, d, col, tm, ref, inward) { this.tri(a, b, c, col, tm, ref, inward); this.tri(a, c, d, col, tm, ref, inward); }
  /** A thin strip seen from both sides (rails, stays, flags): no reference point, both windings. */
  ribbon(a, b, h, col, tm) {
    const A = a, B = b, C = [b[0], b[1] + h, b[2]], D = [a[0], a[1] + h, a[2]];
    this.tri(A, B, C, col, tm); this.tri(A, C, D, col, tm); this.tri(A, C, B, col, tm); this.tri(A, D, C, col, tm);
  }
  box(x0, y0, z0, x1, y1, z1, col, tm, noBottom) {
    const P = [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], r = [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2];
    for (const f of [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [3, 2, 6, 7], [4, 5, 1, 0]]) { if (noBottom && f[0] === 4 && f[1] === 5) continue; this.quad(P[f[0]], P[f[1]], P[f[2]], P[f[3]], col, tm, r); }
  }
  /** Skin between two rings of equal length (open or closed). */
  skin(A, B, closed, col, tm, inward) {
    const n = A.length, cA = centroid(A), cB = centroid(B), r = [(cA[0] + cB[0]) / 2, (cA[1] + cB[1]) / 2, (cA[2] + cB[2]) / 2], last = closed ? n : n - 1;
    for (let j = 0; j < last; j++) { const k = (j + 1) % n; this.quad(A[j], A[k], B[k], B[j], col, tm, r, inward); }
  }
  /** A fan over a ring (an end cap). */
  cap(R, col, tm, inward, ref) {
    const r = ref || centroid(R);
    for (let j = 1; j < R.length - 1; j++) this.tri(R[0], R[j], R[j + 1], col, tm, r, inward);
  }
  /** An n-sided tube from p0 (radius r0) to p1 (radius r1), optional end caps. */
  tube(p0, p1, r0, r1, n, col, tm, caps) {
    const ax = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], l = Math.hypot(ax[0], ax[1], ax[2]) || 1, w = [ax[0] / l, ax[1] / l, ax[2] / l];
    const h = Math.abs(w[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    let ux = w[1] * h[2] - w[2] * h[1], uy = w[2] * h[0] - w[0] * h[2], uz = w[0] * h[1] - w[1] * h[0]; const ul = Math.hypot(ux, uy, uz); ux /= ul; uy /= ul; uz /= ul;
    const vx = w[1] * uz - w[2] * uy, vy = w[2] * ux - w[0] * uz, vz = w[0] * uy - w[1] * ux;
    const ring = (p, r) => { const o = []; for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, c = Math.cos(a) * r, s = Math.sin(a) * r; o.push([p[0] + ux * c + vx * s, p[1] + uy * c + vy * s, p[2] + uz * c + vz * s]); } return o; };
    const A = ring(p0, r0), B = ring(p1, r1);
    this.skin(A, B, true, col, tm);
    if (caps) { this.cap(A, col, tm, false, p1); this.cap(B, col, tm, false, p0); }   // the end caps face away from the tube
  }
  /** Apply fn to every vertex; `flip` swaps the winding (a mirroring transform). */
  transform(fn, flip) {
    const q = [0, 0, 0];
    for (let i = 0; i < this.p.length; i += 3) { q[0] = this.p[i]; q[1] = this.p[i + 1]; q[2] = this.p[i + 2]; fn(q); this.p[i] = q[0]; this.p[i + 1] = q[1]; this.p[i + 2] = q[2]; }
    if (flip) for (let t = 0; t < this.p.length; t += 9) for (let k = 0; k < 3; k++) { const a = this.p[t + 3 + k]; this.p[t + 3 + k] = this.p[t + 6 + k]; this.p[t + 6 + k] = a; }
  }
  geometry() {
    const g = new THREE.BufferGeometry(), n = this.p.length / 9, nor = new Float32Array(this.p.length), p = this.p;
    if (this.nor && this.nor.length === p.length) nor.set(this.nor);
    else {
      const fn = new Float32Array(n * 3), fa = new Float32Array(n);
      let zlo = Infinity, zhi = -Infinity;
      for (let i = 2; i < p.length; i += 3) { if (p[i] < zlo) zlo = p[i]; if (p[i] > zhi) zhi = p[i]; }
      const bowZ = zlo + 0.15 * (zhi - zlo);   // the stem region: a vertex on the centreline there is a hard crease (the two sides never average across it)
      for (let t = 0; t < n; t++) {
        const o = t * 9, ux = p[o + 3] - p[o], uy = p[o + 4] - p[o + 1], uz = p[o + 5] - p[o + 2], vx = p[o + 6] - p[o], vy = p[o + 7] - p[o + 1], vz = p[o + 8] - p[o + 2];
        let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; fa[t] = l / 2; nx /= l; ny /= l; nz /= l;
        fn[t * 3] = nx; fn[t * 3 + 1] = ny; fn[t * 3 + 2] = nz;
        for (let k = 0; k < 3; k++) { nor[o + k * 3] = nx; nor[o + k * 3 + 1] = ny; nor[o + k * 3 + 2] = nz; }
      }
      // creased normals: a tintMask-1 vertex averages (weighted by triangle area, so sliver triangles at the stem do not smear) the face normals of the
      // tintMask-1 triangles at its position that lie within the crease angle (smooth hull curves; deck edge, chine, transom and stem stay crisp).
      const at = new Map(), key = o => Math.round(p[o] * 1e4) + ',' + Math.round(p[o + 1] * 1e4) + ',' + Math.round(p[o + 2] * 1e4);
      for (let t = 0; t < n; t++) if (this.cr[t] <= 1) for (let k = 0; k < 3; k++) { const kk = key(t * 9 + k * 3), l = at.get(kk); if (l) l.push(t); else at.set(kk, [t]); }
      for (let t = 0; t < n; t++) {
        if (!(this.cr[t] <= 1)) continue;
        for (let k = 0; k < 3; k++) {
          const o = t * 9 + k * 3, l = at.get(key(o)); if (l.length < 2) continue;
          const stem = Math.abs(p[o]) < 2e-4 && p[o + 2] < bowZ, sgn = Math.sign(fn[t * 3]);
          let sx = 0, sy = 0, sz = 0;
          for (const u of l) {
            const d = fn[t * 3] * fn[u * 3] + fn[t * 3 + 1] * fn[u * 3 + 1] + fn[t * 3 + 2] * fn[u * 3 + 2];
            if (d <= this.cr[t]) continue;
            if (stem && u !== t && Math.abs(fn[u * 3]) > 1e-3 && Math.abs(fn[t * 3]) > 1e-3 && Math.sign(fn[u * 3]) !== sgn) continue;
            const w = fa[u]; sx += fn[u * 3] * w; sy += fn[u * 3 + 1] * w; sz += fn[u * 3 + 2] * w;
          }
          const ll = Math.hypot(sx, sy, sz); if (ll < 1e-9) continue;
          nor[o] = sx / ll; nor[o + 1] = sy / ll; nor[o + 2] = sz / ll;
        }
      }
    }
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(p), 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(this.c), 3));
    g.setAttribute('tintMask', new THREE.Float32BufferAttribute(new Float32Array(this.m), 1));
    g.computeBoundingBox(); g.computeBoundingSphere();
    return track(g, 'geometries');
  }
}
function centroid(R) { let x = 0, y = 0, z = 0; for (const p of R) { x += p[0]; y += p[1]; z += p[2]; } const n = R.length; return [x / n, y / n, z / n]; }
const hullCol = (cx, cy) => (cy < -0.005 ? ANTIFOUL : WHITE);   // below the waterline: the dark bottom paint (still tinted by the hull colour, so a dark mix)
const lerp = (a, b, t) => a + (b - a) * t;
const FLOOR_Y = 0.04;   // the lowest the inside of an open boat goes (above the waterline: the boats float with the water plane at y 0)
/** Piecewise-linear value of key at f over stations st = [{ f, ... }]. */
function at(st, key, f) {
  if (f <= st[0].f) return st[0][key];
  for (let i = 1; i < st.length; i++) if (f <= st[i].f) return lerp(st[i - 1][key], st[i][key], (f - st[i - 1].f) / (st[i].f - st[i - 1].f || 1));
  return st[st.length - 1][key];
}

// ----------------------------------------------------------------------------- hulls
/** The ring of one station: n points from the port sheer round the keel to the starboard sheer (bil < 1: a round bilge, > 1: a vee). */
function ring(L, B, s, n, bil, sheerOff, wl) {
  const z = -L / 2 + s.f * L, half = s.w * B / 2, o = [];
  if (wl && n % 2) {   // a waterline vertex on each side, exactly at y 0 (a keel above the water collapses the part below it): the bottom paint then changes along a horizontal edge
    const m = (n - 1) / 2, sh = s.sh - (sheerOff || 0), t0 = s.k >= 0 ? 0 : Math.min(1, -s.k / (sh - s.k)), below = m >= 4 ? 2 : 1;
    const tAt = i => (i <= m - below ? 1 - (1 - t0) * i / (m - below) : t0 * (m - i) / below);   // i 0 = sheer, m = keel
    for (let j = 0; j < n; j++) { const i = j <= m ? j : n - 1 - j, t = tAt(i); o.push([(j < m ? -1 : j > m ? 1 : 0) * half * Math.pow(t, bil), s.k + (sh - s.k) * t, z]); }
    return o;
  }
  const d = n % 2 ? 0 : 1 / (n - 1);   // an even ring has no keel point: its two middle points merge on the keel line (the zero-area panel is dropped)
  for (let j = 0; j < n; j++) { const u = -1 + 2 * j / (n - 1), t = Math.max(0, Math.abs(u) - d) / (1 - d); o.push([Math.sign(u) * half * Math.pow(t, bil), s.k + (s.sh - (sheerOff || 0) - s.k) * t, z]); }
  return o;
}
/** An end cap of a symmetric ring as a strip of quads (left point j with right point n-1-j): the waterline vertices make a horizontal colour edge. dz = +1 faces aft (transom), -1 faces forward. */
function capStrip(A, R, col, tm, dz) {
  const n = R.length, ref = [0, centroid(R)[1], R[0][2] - dz];
  for (let j = 0; j < (n - 1) >> 1; j++) { const t0 = A.tris; A.quad(R[j], R[j + 1], R[n - 2 - j], R[n - 1 - j], col, tm, ref); for (let t = t0; t < A.tris; t++) A.cr[t] = 2; }   // an end cap is crisp: never averaged with the hull skin
}
/** A closed lofted hull (outside only) with a deck; returns the rings. `deckSkip` [f0, f1]: no deck between those stations (a cockpit well the caller builds). */
function solidHull(A, o) {
  const rings = o.st.map(s => ring(o.L, o.B, s, o.n, o.bil, 0, true));
  for (let i = 0; i < rings.length - 1; i++) A.skin(rings[i], rings[i + 1], false, hullCol, 1);
  capStrip(A, rings[rings.length - 1], hullCol, 1, 1);   // the transom
  if (rings[0][0][0] !== 0 || rings[0][o.n - 1][0] !== 0) capStrip(A, rings[0], hullCol, 1, -1);   // a blunt bow
  if (o.deck) for (let i = 0; i < rings.length - 1; i++) {
    const a = rings[i], b = rings[i + 1], n = o.n - 1, sk = o.deckSkip;
    if (sk && o.st[i].f >= sk[0] - 1e-6 && o.st[i + 1].f <= sk[1] + 1e-6) continue;
    A.quad(a[0], a[n], b[n], b[0], DECK, 0, centroid(a));
  }
  return rings;
}
/** An open boat (dinghy, tender): outside, inside (thickness t), the gunwale rim, both end caps. */
function openHull(A, o) {
  const t = o.t || 0.05, outer = o.st.map(s => ring(o.L, o.B, s, o.n, o.bil));
  const white = () => WHITE;   // dinghies are painted all over: no bottom paint line
  // the inner skin keeps its keel line at y >= FLOOR_Y (the outside skin's keel, -0.06 .. -0.09, must not drive the inside: an opaque water plane at y 0 would show a blue strip through the boat)
  const inner = o.st.map(s => ring(o.L, o.B, { f: s.f, w: Math.max(0, s.w - 2 * t / (o.B / 2)), k: Math.max(s.k + t, FLOOR_Y), sh: s.sh }, o.n, o.bil));
  // the inner transom panels sit one plate thickness inside the outer ones (never coplanar: no z-fighting from inside)
  for (const p of inner[0]) p[2] += t;
  for (const p of inner[inner.length - 1]) p[2] -= t;
  for (let i = 0; i < outer.length - 1; i++) { A.skin(outer[i], outer[i + 1], false, white, 1); A.skin(inner[i], inner[i + 1], false, o.inside || DECK, 1, true); }
  const n = o.n - 1, last = outer.length - 1;
  for (const e of [0, last]) {
    const mo = centroid(outer[Math.floor(outer.length / 2)]), mi = centroid(inner[Math.floor(inner.length / 2)]);
    A.cap(outer[e], white, 1, false, mo);
    A.cap(inner[e], o.inside || DECK, 1, true, mi);
    A.quad(outer[e][0], outer[e][n], inner[e][n], inner[e][0], white, 1, centroid(outer[e]));   // the transom top
  }
  for (let i = 0; i < last; i++) for (const side of [0, n]) A.quad(outer[i][side], outer[i + 1][side], inner[i + 1][side], inner[i][side], white, 1, centroid(outer[i]));   // the gunwale
  return { outer, inner };
}

// ----------------------------------------------------------------------------- the fittings shared by several kinds
function fender(A, x, y, z, len, r) {   // a pale cylinder (default 0.19 x 0.55 m) centred on y
  const l = (len || 0.55) / 2, rr = r || 0.095;
  A.tube([x, y + l, z], [x, y - l, z], rr, rr, 6, FENDER, 0, true);
}
/** One fender per side (the keelboats and motor boats: either finger may be the berth, an instance cannot be mirrored); FENDER_SIDE (+x) is the side of a single berth-side set. A 0.5 m tube of 0.1 m radius on a dark lanyard from the sheer, leaning so its bottom lies against the topsides (which curve in below the sheer): the top 0.05 m under the sheer, the bottom at least 0.3 m above the water (the tilted end disc dips 0.04 m below its centre). */
export const FENDER_SIDE = 1;
const LANYARD = rgb(0x2b2b2d);
function berthFenders(A, fs, half, deckY, hz, both) {   // both: a hull that lies against either finger of its box (the marina mirrors nothing: an instance cannot flip its winding)
  const f = fs[0], r = 0.1;
  const top = deckY(f) - 0.05, bot = Math.max(0.34, top - 0.5), hw = half(f), z = hz(f);
  for (const sd of both ? [1, -1] : [FENDER_SIDE]) {
    const xt = sd * (hw * 0.99 + r * 0.9), xb = sd * (hw * 0.9 + r * 0.9);   // leaning in at the bottom: it touches the hull at its own height
    A.tube([xt, top, z], [xb, bot, z], r, r, 6, FENDER, 0, true);
    const lx = sd * (hw * 0.99 + 0.02), ly = deckY(f);   // the lanyard up to the rail
    A.tri([lx, ly, z - 0.012], [xt, top, z - 0.012], [xt, top, z + 0.012], LANYARD, 0); A.tri([lx, ly, z - 0.012], [xt, top, z + 0.012], [xt, top, z - 0.012], LANYARD, 0);
  }
}
/** A closed rail loop (bow pulpit / stern pushpit): a ribbon along the points at rail height with a stanchion tube down to the deck at every point. */
function railLoop(A, pts, deckY, h) {
  for (let i = 0; i < pts.length - 1; i++) { const a = pts[i], b = pts[i + 1]; A.ribbon([a[0], deckY(a[3]) + h, a[2]], [b[0], deckY(b[3]) + h, b[2]], 0.025, ALU, 0); }
  for (const p of pts) A.tube([p[0], deckY(p[3]), p[2]], [p[0], deckY(p[3]) + h, p[2]], 0.013, 0.013, 3, ALU, 0);
}
function mast(A, x, z, y0, y1, r, n) { A.tube([x, y0, z], [x, y1, z], r, r * 0.55, n || 6, ALU, 0); }
/** A slightly tapered box (w0 x d0 at y0, w1 x d1 at y1, centred on cx, cz). */
function frustum(A, cx, cz, y0, y1, w0, d0, w1, d1, col, tm, noBottom) {
  const P = [[cx - w0 / 2, y0, cz - d0 / 2], [cx + w0 / 2, y0, cz - d0 / 2], [cx + w1 / 2, y1, cz - d1 / 2], [cx - w1 / 2, y1, cz - d1 / 2], [cx - w0 / 2, y0, cz + d0 / 2], [cx + w0 / 2, y0, cz + d0 / 2], [cx + w1 / 2, y1, cz + d1 / 2], [cx - w1 / 2, y1, cz + d1 / 2]], r = [cx, (y0 + y1) / 2, cz];
  for (const q of [[0, 1, 2, 3], [5, 4, 7, 6], [4, 0, 3, 7], [1, 5, 6, 2], [3, 2, 6, 7], [4, 5, 1, 0]]) { if (noBottom && q[0] === 4 && q[1] === 5) continue; A.quad(P[q[0]], P[q[1]], P[q[2]], P[q[3]], col, tm, r); }
}
export const OUTBOARD_OVERHANG = 0.32;   // an outboard hangs this far aft of the transom (the hull is that much shorter so the model still measures L)
/** An outboard hung aft of the transom (z, top y of the transom): a tapered cowl (0.35 x 0.4 x 0.3 m, white top) whose bottom is level with the transom top, and a slim leg with a gearcase down to y -0.3. */
function outboard(A, z, yTop, w) {
  const cz = z + 0.17, cw = w || 0.35;
  const tw = cw * 0.8, td = 0.24;
  frustum(A, 0, cz, yTop, yTop + 0.4, cw, 0.3, tw, td, ENGINE, 0, true);   // the cowl
  A.quad([-tw / 2, yTop + 0.4, cz - td / 2], [tw / 2, yTop + 0.4, cz - td / 2], [tw / 2, yTop + 0.4, cz + td / 2], [-tw / 2, yTop + 0.4, cz + td / 2], WHITE, 0, [0, yTop, cz]);   // its white top
  A.tube([0, yTop, cz], [0, -0.2, cz], 0.04, 0.04, 3, ENGINE, 0);   // the leg
  A.tube([0, -0.2, cz], [0, -0.3, cz], 0.06, 0.05, 3, ENGINE, 0);   // the gearcase
}

/** The cruising keelboat: sloop (cabin, hood, pulpit) and H-boat (open cockpit with a cover). */
function keelboat(o) {
  const A = new Acc(), L = o.L, B = o.B, fb = o.fb, k = -0.1, ct = o.coverTm || 0;   // ct 2 (sloops): the cover takes its colour from the instance (COVER_PALETTE)
  const st = [[0, 0, 1.22, fb * 0.4], [0.1, 0.5, 1.1, -0.02], [0.25, 0.86, 1.03, k], [0.42, 1, 1, k], [0.6, 1, 0.98, k], [0.78, 0.93, 0.97, k], [0.92, 0.84, 0.97, k], [1, 0.78, 0.98, k]]
    .map(r => ({ f: r[0], w: r[1], sh: fb * r[2], k: r[3] }));
  const hz = f => -L / 2 + f * L, half = f => at(st, 'w', f) * B / 2, deckY = f => at(st, 'sh', f);
  solidHull(A, { L, B, st, n: 11, bil: 0.62, deck: true });
  const f0 = o.cabin.f0, f1 = o.cabin.f1, hb0 = half(f0) * 0.72, hb1 = half(f1) * 0.72, yb0 = deckY(f0), yb1 = deckY(f1), top = o.cabin.h;
  const cab = (f, hb, yb, tp) => { const z = hz(f); return [[-hb, yb, z], [-hb * 0.78, yb + tp, z], [hb * 0.78, yb + tp, z], [hb, yb, z]]; };
  const c0 = cab(f0, hb0, yb0, top), c1 = cab(f1, hb1, yb1, top * 0.92);
  A.skin(c0, c1, false, WHITE, 1); A.cap(c0, WHITE, 1); A.cap(c1, WHITE, 1);
  if (o.windows) {
    const sq = (side, s0, s1, ta, tb) => {   // a window quad on the slanted cabin side (ta, tb: fractions of the length, s0, s1: fractions of the height)
      const pt = (t, s) => { const f = lerp(f0, f1, t), hb = lerp(hb0, hb1, t), hh = lerp(top, top * 0.92, t), yb = lerp(yb0, yb1, t); return [side * (hb - (hb - hb * 0.78) * s + 0.035), yb + hh * s, hz(f)]; };
      A.quad(pt(ta, s0), pt(tb, s0), pt(tb, s1), pt(ta, s1), GLASS, 0, [0, yb0 + top * 0.5, hz((f0 + f1) / 2)]);
    };
    for (const side of [-1, 1]) { sq(side, 0.3, 0.8, 0.12, 0.42); sq(side, 0.3, 0.8, 0.55, 0.85); }
  }
  const mz = hz(o.mastF), mTop = o.mastH, bz = hz(f1) + 0.2;
  if (o.hood) A.box(-hb1 * 0.7, yb1 + top * 0.5, hz(f1) - 0.55, hb1 * 0.7, yb1 + top * 0.5 + 0.28, hz(f1) + 0.05, o.cover, ct);
  if (o.pulpit) {   // bow pulpit and stern pushpit: closed U loops on stanchions (never a loose rail)
    const pt = (f, k, x) => [x * half(f) * k, 0, hz(f), f];
    railLoop(A, [pt(0.14, 0.8, -1), pt(0.05, 0.8, -1), pt(0.05, 0.8, 1), pt(0.14, 0.8, 1)], deckY, 0.5);
    railLoop(A, [pt(0.88, 0.88, -1), pt(0.98, 0.88, -1), pt(0.98, 0.88, 1), pt(0.88, 0.88, 1)], deckY, 0.5);
  }
  // cockpit: a dark teak floor between the cabin and the transom, coamings along it
  const cf0 = o.cockpitF0 === undefined ? f1 + 0.02 : o.cockpitF0, cf1 = 0.9, cy = deckY(cf0) + 0.012;
  if (o.coverCockpit) A.box(-half(cf0) * 0.78, deckY(cf0), hz(cf0), half(cf0) * 0.78, deckY(cf0) + 0.22, hz(cf1), o.cover, 0);
  else {
    A.quad([-half(cf0) * 0.62, cy, hz(cf0)], [half(cf0) * 0.62, cy, hz(cf0)], [half(cf1) * 0.62, cy, hz(cf1)], [-half(cf1) * 0.62, cy, hz(cf1)], TEAK, 0, [0, cy - 1, hz(cf0)]);
    for (const side of [-1, 1]) A.box(side * half(cf0) * 0.7 - 0.03, cy, hz(cf0), side * half(cf0) * 0.7 + 0.03, cy + 0.2, hz(cf1), SEAT, 0);
  }
  mast(A, 0, mz, deckY(o.mastF), mTop, 0.05, 6);
  // boom with its sail cover, over the cockpit
  A.box(-0.03, deckY(0.6) + 0.62, mz + 0.1, 0.03, deckY(0.6) + 0.68, hz(0.97) - 0.05, ALU, 0);
  A.box(-0.08, deckY(0.6) + 0.52, mz + 0.15, 0.08, deckY(0.6) + 0.66, hz(0.97) - 0.1, o.cover, ct);
  // furled genoa on the forestay, the backstay
  { const a = [0, deckY(0.04) + 0.3, hz(0.035)], b = [0, mTop * 0.93, mz - 0.1];   // the furled sail: sailcloth, thinner than the mast, tapering to the head; a short cover-colour strip at the tack
    A.tube(a, b, 0.04, 0.012, 6, SAILCLOTH, 0);
    A.tube(a, [a[0], lerp(a[1], b[1], 0.14), lerp(a[2], b[2], 0.14)], 0.043, 0.037, 6, o.cover, ct); }
  for (const side of [-1, 1]) A.strip([0, mTop * 0.86, mz], [side * half(0.4) * 0.92, deckY(0.4) + 0.02, mz], 0.025, ALU, 0);   // a shroud each side
  A.tri([0, mTop, mz], [0, deckY(0.99) + 0.3, hz(0.99)], [0, mTop - 0.04, mz], ALU, 0); A.tri([0, mTop, mz], [0, mTop - 0.04, mz], [0, deckY(0.99) + 0.3, hz(0.99)], ALU, 0);
  berthFenders(A, [0.38, 0.62], half, deckY, hz, true);   // fenders on both sides (either finger)
  void bz;
  return A;
}

/** The motor boats: open day cruiser (0, outboard), cabin cruiser (1), sports cruiser (2). The open ones have a cockpit well 0.4 m below the sheer with a gunwale rim. */
function motorboat(o) {
  const A = new Acc(), B = o.B, v = o.variant, ovh = v === 0 ? OUTBOARD_OVERHANG : 0, L = o.L - ovh, fb = 0.1 * o.L + 0.1, k = -0.1;   // L: the hull (an outboard hangs behind it, together they measure o.L)
  const st = [[0, 0, 1.25, fb * 0.35], [0.12, 0.55, 1.1, -0.04], [0.3, 0.9, 1.02, k], [0.5, 1, 1, k], [0.7, 1, 0.98, k], [0.88, 0.98, 0.97, k], [1, 0.95, 0.97, k]]
    .map(r => ({ f: r[0], w: r[1], sh: fb * r[2], k: r[3] }));
  const hz = f => -L / 2 + f * L, half = f => at(st, 'w', f) * B / 2, deckY = f => at(st, 'sh', f);
  const well = v !== 1, WD = 0.4, xe = f => half(f) - 0.12;   // the cockpit well: stations 0.5 .. 0.88, 0.12 m side decks
  const rings = solidHull(A, { L, B, st, n: 9, bil: 0.8, deck: true, deckSkip: well ? [0.5, 0.88] : null });
  const xh = (i, y) => { const R = rings[i]; for (let j = 4; j < 8; j++) if (y <= R[j + 1][1] + 1e-9) return lerp(R[j][0], R[j + 1][0], (y - R[j][1]) / (R[j + 1][1] - R[j][1] || 1)); return R[8][0]; };   // the hull's outside half-width at height y
  const fy = f => deckY(f) - WD, xf = i => Math.max(0.2, xh(i, fy(st[i].f)) - 0.05);   // the floor stops inside the V hull (it must never show outside it)
  if (well) {
    const fs = [0.5, 0.7, 0.88], si = [3, 4, 5], dz = f => hz(f);
    for (let i = 0; i < 2; i++) {
      const fa = fs[i], fc = fs[i + 1], mz = (dz(fa) + dz(fc)) / 2, ref = [0, deckY(fa) - WD / 2, mz];
      for (const sd of [-1, 1]) {
        A.quad([sd * half(fa), deckY(fa), dz(fa)], [sd * half(fc), deckY(fc), dz(fc)], [sd * xe(fc), deckY(fc), dz(fc)], [sd * xe(fa), deckY(fa), dz(fa)], WHITE, 1, [0, deckY(fa) - 1, mz]);   // the gunwale rim
        A.quad([sd * xe(fa), deckY(fa), dz(fa)], [sd * xe(fc), deckY(fc), dz(fc)], [sd * xf(si[i + 1]), fy(fc), dz(fc)], [sd * xf(si[i]), fy(fa), dz(fa)], WHITE, 1, ref, true);   // the coaming follows the hull down to the floor, facing the well
      }
      A.quad([-xf(si[i]), fy(fa), dz(fa)], [xf(si[i]), fy(fa), dz(fa)], [xf(si[i + 1]), fy(fc), dz(fc)], [-xf(si[i + 1]), fy(fc), dz(fc)], TEAK, 0, [0, fy(fa) - 1, mz]);   // the floor
    }
    for (const [f, dir, i] of [[0.5, 1, 3], [0.88, -1, 5]]) A.quad([-xe(f), deckY(f), dz(f)], [xe(f), deckY(f), dz(f)], [xf(i), fy(f), dz(f)], [-xf(i), fy(f), dz(f)], WHITE, 1, [0, deckY(f) - WD / 2, dz(f) + dir], true);   // the well's front and aft walls
  }
  const bim = v !== 1, cabF = v === 0 ? null : v === 1 ? [0.18, 0.62] : [0.2, 0.5];
  if (cabF) {
    const [f0, f1] = cabF, h = v === 1 ? 0.78 : 0.5, hb0 = half(f0) * 0.78, hb1 = half(f1) * 0.78, c = (f, hb, hh) => [[-hb, deckY(f), hz(f)], [-hb * 0.8, deckY(f) + hh, hz(f)], [hb * 0.8, deckY(f) + hh, hz(f)], [hb, deckY(f), hz(f)]];
    const r0 = c(f0, hb0, h * 0.8), r1 = c(f1, hb1, h);
    A.skin(r0, r1, false, WHITE, 1); A.cap(r0, WHITE, 1, false, centroid(r1)); A.cap(r1, WHITE, 1, false, centroid(r0));
    for (const side of [-1, 1]) {   // side windows
      const pt = (t, s) => { const f = lerp(f0, f1, t), hh = lerp(h * 0.8, h, t), hb = lerp(hb0, hb1, t); return [side * (hb - hb * 0.2 * s + 0.035), deckY(f) + hh * s, hz(f)]; };
      A.quad(pt(0.15, 0.35), pt(0.85, 0.35), pt(0.85, 0.85), pt(0.15, 0.85), GLASS, 0, [0, deckY(0.4) + h * 0.5, hz(0.4)]);
    }
    if (v === 1) {   // the cabin's forward face is the (raked) windshield: a glass quad on the front, inset in a white frame
      const w0 = r0[3][0] * 0.86, w1 = r0[2][0] - 0.07, y0 = deckY(f0) + 0.14, y1 = r0[2][1] - 0.07;
      A.quad([-w0, y0, hz(f0) - 0.015], [w0, y0, hz(f0) - 0.015], [w1, y1, hz(f0) - 0.015], [-w1, y1, hz(f0) - 0.015], GLASS, 0, [0, deckY(f0) + 0.3, hz(f0) + 1]);
    }
  }
  if (v !== 1) {   // the console and a raked, aluminium-framed windscreen (v0: on the deck ahead of the well; v2: the helm station in the well behind the cabin)
    const wf = v === 2 ? 0.5 : 0.4, wz = hz(wf), wy = deckY(wf), ww = half(wf) * 0.7, base = v === 2 ? wy - WD : wy;
    A.box(-0.35, base, wz + 0.05, 0.35, wy + 0.2, wz + 0.55, WHITE, 1);
    const y0 = wy + 0.2, y1 = y0 + 0.38, z0 = wz + 0.08, z1 = z0 + 0.14;
    const P = [[-ww, y0, z0], [ww, y0, z0], [ww, y1, z1], [-ww, y1, z1]];
    A.tri(P[0], P[1], P[2], GLASS, 0); A.tri(P[0], P[2], P[3], GLASS, 0); A.tri(P[0], P[2], P[1], GLASS, 0); A.tri(P[0], P[3], P[2], GLASS, 0);
    A.box(-ww, y1 - 0.02, z1 - 0.02, ww, y1 + 0.02, z1 + 0.02, ALU, 0);
    for (const sd of [-1, 1]) A.tube([sd * ww, y0, z0], [sd * ww, y1, z1], 0.016, 0.016, 3, ALU, 0);
  }
  for (const f of [0.66, 0.84]) { const y = well ? fy(f) : deckY(f), w = well ? xf(f < 0.7 ? 4 : 5) * 0.85 : half(f) * 0.6; A.box(-w, y, hz(f), w, y + 0.3, hz(f) + 0.35, SEAT, 0); }   // seats (in the well when there is one)
  if (bim) {   // a canvas top on four thin legs over the cockpit
    const z0 = hz(0.58), z1 = hz(0.88), y = deckY(0.7) + 1.55, bx = Math.min(half(0.58), half(0.7), half(0.88)) * 0.9 - 0.04;   // never wider than 0.9 x the narrowest beam under it
    A.box(-bx - 0.04, y, z0, bx + 0.04, y + 0.04, z1, CANVAS, 0);
    for (const side of [-1, 1]) for (const [zz, ff] of [[z0, 0.58], [z1, 0.88]]) A.tube([side * bx, deckY(ff), zz], [side * bx, y, zz], 0.02, 0.02, 3, ALU, 0);
  }
  if (v === 0) outboard(A, hz(1), deckY(1), 0.35);
  // flag staff and the Dannebrog (red, white Nordic cross) at the stern
  { const fy = deckY(0.98) + 0.78, fz = hz(0.98), RED = rgb(0xd8283a);
    A.tube([0, deckY(0.98), fz], [0, deckY(0.98) + 0.9, fz], 0.015, 0.012, 4, ALU, 0);
    A.ribbon([0, fy, fz], [0, fy, fz - 0.25], 0.13, RED, 0);
    for (const sx of [-1, 1]) { const x = sx * 0.004, ref = [-sx, fy, fz];
      A.quad([x, fy, fz - 0.09], [x, fy, fz - 0.12], [x, fy + 0.13, fz - 0.12], [x, fy + 0.13, fz - 0.09], WHITE, 0, ref);   // the cross, on both faces of the flag
      A.quad([x, fy + 0.05, fz], [x, fy + 0.05, fz - 0.25], [x, fy + 0.08, fz - 0.25], [x, fy + 0.08, fz], WHITE, 0, ref);
    } }
  berthFenders(A, [0.35, 0.62], half, deckY, hz, true);
  if (ovh) A.transform(p => { p[2] -= ovh / 2; });   // hull + outboard centred on the model origin
  return A;
}

const OPTI_ST = [[0, 0.345, 0.3, 0.15], [0.12, 0.515, 0.3, 0.02], [0.4, 0.565, 0.3, -0.07], [0.7, 0.55, 0.31, -0.09], [1, 0.465, 0.335, -0.06]];
/** Opti numbers of opti.js (halfBeam / keelY / sheerY), sampled at five stations. */
function dinghyStations(table, B) { return table.map(r => ({ f: r[0], w: r[1] / (B / 2), sh: r[2], k: r[3] })); }

function tenderBoat(o) {
  const A = new Acc(), L = o.L - OUTBOARD_OVERHANG, B = o.B;   // the hull; the outboard hangs behind it
  const st = [[0, 0.55, 0.62, 0.2], [0.15, 0.85, 0.58, -0.02], [0.5, 1, 0.55, -0.1], [0.85, 0.95, 0.56, -0.1], [1, 0.82, 0.57, -0.06]].map(r => ({ f: r[0], w: r[1], sh: r[2] * 0.85, k: r[3] }));
  openHull(A, { L, B, st, n: 6, bil: 0.7, t: 0.05, inside: rgb(0xc4bfb2) });
  A.box(-B * 0.42, 0.2, -0.15, B * 0.42, 0.26, 0.15, rgb(0xb18d5e), 0, true);   // a thwart
  A.box(-B * 0.42, 0.2, L * 0.3, B * 0.42, 0.26, L * 0.3 + 0.28, rgb(0xb18d5e), 0, true);
  outboard(A, L / 2, st[st.length - 1].sh, 0.32);
  A.transform(p => { p[2] -= OUTBOARD_OVERHANG / 2; });
  return A;
}

function optiBoat(o) {
  const A = new Acc(), L = 2.31, B = 1.13, st = dinghyStations(OPTI_ST, B);
  if (o.variant === 1) { optiKeelUp(A, L, B, st); return A; }
  openHull(A, { L, B, st, n: 6, bil: 0.75, t: 0.03, inside: rgb(0xd6d1c2) });
  if (o.variant === 2) { frustum(A, 0, 0.08, 0.26, 0.46, 1.16, 2.1, 0.78, 1.7, rgb(0x3d5675), 0, true); return A; }   // the cover: a tapered canvas tent tied over the gunwales
  A.box(-0.5, 0.26, -0.8 - 0.07, 0.5, 0.3, -0.8 + 0.07, rgb(0xb18d5e), 0);   // the thwart at the mast
  if (o.variant === 0) {
    mast(A, 0, -0.8, 0.02, 2.36, 0.022, 6);
    A.box(-0.025, 0.62, -0.8, 0.025, 0.66, 1.1, ALU, 0);   // the boom
    A.tube([0, 0.7, -0.78], [0, 0.7, 0.9], 0.07, 0.06, 6, SAILCLOTH, 0);   // the sail furled on the boom
  }
  return A;
}
/** The keel-up Optimist on the rack: the outside shell of the upright hull mirrored about the gunwale plane (y -> 0.93 - y, gunwale at y 0.6 .. 0.65) with the flat chined bottom
 *  (bottom half-width 0.8 of the beam), both ends closed and ONE downward-facing lid at the gunwale. The inside skin is gone (nobody sees it). */
function optiKeelUp(A, L, B, st) {
  const rings = st.map(s => {
    const z = -L / 2 + s.f * L, hw = s.w * B / 2, wb = hw * 0.8, ys = 0.93 - s.sh, yk = 0.93 - s.k;
    return [[-hw, ys, z], [-wb, yk, z], [wb, yk, z], [hw, ys, z]];
  });
  const inside = rgb(0xd6d1c2);
  for (let i = 0; i < rings.length - 1; i++) {
    A.skin(rings[i], rings[i + 1], false, hullCol, 1);
    const a = rings[i], b = rings[i + 1];
    A.quad(a[0], a[3], b[3], b[0], inside, 1, centroid(a));   // the lid at the gunwale faces down (the reference point is inside the hull, above it)
  }
  const mid = centroid(rings[Math.floor(rings.length / 2)]);
  A.cap(rings[0], hullCol, 1, false, mid);
  A.cap(rings[rings.length - 1], hullCol, 1, false, mid);
  A.box(-0.013, 0.93 - st[2].k - 0.012, -0.15, 0.013, 0.93 - st[2].k + 0.006, 0.25, DARK, 0);   // the daggerboard slot, flush (stored boats have the board out)
}

function zestBoat(o) {
  void o;
  const A = new Acc(), L = 3.5, B = 1.42;
  const st = [[0, 0.3 * 0.71, 0.48, 0.18], [0.05, 0.3 * 0.71, 0.45, 0.12], [0.3, 0.9 * 0.71, 0.36, -0.03], [0.5, 0.71, 0.33, -0.1], [0.7, 0.98 * 0.71, 0.33, -0.1], [0.88, 0.9 * 0.71, 0.35, -0.06], [1, 0.8 * 0.71, 0.37, -0.02]];
  openHull(A, { L, B, st: st.map(r => ({ f: r[0], w: r[1] / 0.71, sh: r[2], k: r[3] })), n: 6, bil: 0.7, t: 0.04, inside: rgb(0xd6d1c2) });
  A.box(-0.55, 0.3, -0.35, 0.55, 0.34, -0.15, rgb(0xcfcabd), 0);   // centre case top
  mast(A, 0, -0.55, 0.02, 4.6, 0.03, 6);
  A.box(-0.03, 0.75, -0.55, 0.03, 0.8, 1.6, ALU, 0);   // the boom
  A.tube([0, 0.86, -0.5], [0, 0.86, 1.45], 0.09, 0.08, 6, SAILCLOTH, 0);   // the main furled on the boom
  A.tube([0, 0.5, -1.62], [0, 4.5, -0.55], 0.007, 0.007, 4, WIRE, 0);   // the forestay: a thin wire (the jib is taken off a boat parked on its trolley)
  return A;
}

function ribBoat(o) {
  const A = new Acc(), B = o.B, L = o.L - OUTBOARD_OVERHANG, sz = L / 4.8, sx = B / 2.1;   // L: the hull and tubes; the outboard hangs behind
  A.crease = 65;   // 6-gon tubes: smooth round
  const sm = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const tubeAt = f => {   // rib.js tubeAt, scaled to L x B; near the bow the two tubes are one rounded nose (they touch, and never get thinner than 0.1)
    const cap = Math.min(1, Math.sqrt(Math.min(f, 1 - f) / 0.035));
    let r = 0.27 * (0.5 + 0.5 * sm(0, 0.5, f)) * cap * sx, x = (1.05 - 0.27) * Math.pow(sm(0, 0.55, f), 0.85) * sx;
    if (f < 0.3) { r = Math.max(r, 0.11 * sx * (1 - sm(0.12, 0.3, f) * 0.3)); if (f < 0.12) x = Math.max(x, r * 0.9); }
    return { x, r, y: 0.36 + 0.12 * Math.pow(1 - f, 3), z: (-2.4 + f * 4.8) * sz };
  };
  const fs = [0.03, 0.1, 0.25, 0.42, 0.6, 0.78, 0.92, 0.985];
  const nose = []; { const t = tubeAt(0.03), r = t.r * 0.8; for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; nose.push([Math.cos(a) * r, t.y + 0.05 + Math.sin(a) * r, -L / 2]); } }   // the shared nose ring both tubes skin into
  for (const side of [-1, 1]) {   // the two tubes, 6-gon rings
    const rings = fs.map(f => { const t = tubeAt(f), r = []; for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; r.push([side * t.x + Math.cos(a) * t.r, t.y + Math.sin(a) * t.r, t.z]); } return r; });
    A.skin(nose, rings[0], true, WHITE, 1);
    for (let i = 0; i < rings.length - 1; i++) A.skin(rings[i], rings[i + 1], true, WHITE, 1);
    A.cap(rings[rings.length - 1], WHITE, 1, false, centroid(rings[rings.length - 2]));
  }
  A.cap(nose, WHITE, 1, false, [0, nose[0][1], nose[0][2] + 0.3]);
  const hf = [0.06, 0.1, 0.25, 0.42, 0.6, 0.78, 0.92, 0.985];   // the V bottom starts behind the tube nose (no keel needle ahead of it)
  const hull = hf.map(f => { const t = tubeAt(f), x = Math.max(0.25 * sx, t.x + t.r * 0.2); return [[-x, 0.12, t.z], [0, -0.1, t.z], [x, 0.12, t.z]]; });   // skirt at y -0.1
  for (let i = 0; i < hull.length - 1; i++) A.skin(hull[i], hull[i + 1], false, ANTIFOUL, 1);
  A.cap(hull[0], ANTIFOUL, 1, false, centroid(hull[1]));
  for (let i = 0; i < hull.length - 1; i++) { const a = hull[i], b = hull[i + 1]; A.quad([a[0][0], 0.24, a[0][2]], [a[2][0], 0.24, a[0][2]], [b[2][0], 0.24, b[0][2]], [b[0][0], 0.24, b[0][2]], rgb(0x9a9d9f), 0, [0, 0, a[0][2]]); }   // the floor
  const cz = 0.2 * sz;
  A.box(-0.3 * sx, 0.24, cz, 0.3 * sx, 0.78, cz + 0.5, rgb(0xd4d7da), 0);   // console: light grey
  A.ribbon([-0.22 * sx, 0.78, cz + 0.02], [0.22 * sx, 0.78, cz + 0.02], 0.3, GLASS, 0);   // the small tinted screen
  for (const sd of [-1, 1]) { A.tube([sd * 0.1, 0.24, cz + 0.9], [sd * 0.1, 0.42, cz + 0.9], 0.02, 0.02, 3, ALU, 0); A.tube([sd * 0.1, 0.24, cz + 1.3], [sd * 0.1, 0.42, cz + 1.3], 0.02, 0.02, 3, ALU, 0); }   // the jockey seat's aluminium frame
  A.box(-0.22, 0.42, cz + 0.78, 0.22, 0.56, cz + 1.42, rgb(0x6b7075), 0);   // its grey cushion
  A.box(-0.5 * sx, 0.24, L / 2 - 0.08, 0.5 * sx, 0.5, L / 2 - 0.02, ALU, 0);   // the transom board
  outboard(A, L / 2, 0.5, 0.34);
  A.transform(p => { p[2] -= OUTBOARD_OVERHANG / 2; });
  return A;
}

function trolley() {
  const A = new Acc();
  for (const s of [-1, 1]) {
    A.box(s * 0.36 - 0.03, -0.2, -0.95, s * 0.36 + 0.03, -0.12, 0.8, ALU, 0);   // the rails (top at y -0.12, under the Optimist keel at -0.1)
    A.tube([s * 0.5, -0.26, 0.25], [s * 0.42, -0.26, 0.25], 0.17, 0.17, 12, RUBBER, 0, true);   // the wheels
  }
  for (const z of [-0.6, 0.3]) A.box(-0.38, -0.21, z - 0.03, 0.38, -0.13, z + 0.03, ALU, 0);
  A.box(-0.39, -0.2, 0.77, 0.39, -0.13, 0.83, ALU, 0);   // the handle bar joining both rails
  A.box(-0.025, -0.2, 0.83, 0.025, -0.15, 1.0, ALU, 0);   // the drawbar
  return A;
}

function rack() {
  const A = new Acc();
  for (const z of [-0.65, 0.65]) {
    for (const s of [-1, 1]) A.box(s * 0.62 - 0.04, 0, z - 0.04, s * 0.62 + 0.04, 0.6, z + 0.04, ALU, 0);   // uprights
    A.box(-0.66, 0.52, z - 0.05, 0.66, 0.6, z + 0.05, rgb(0x7a6a52), 0);   // the cross beam the gunwales rest on
  }
  for (const s of [-1, 1]) A.box(s * 0.62 - 0.03, 0.12, -0.65, s * 0.62 + 0.03, 0.18, 0.65, ALU, 0);   // long bars
  return A;
}

function fenderOnly() { const A = new Acc(); fender(A, 0, 0, 0); return A; }

function buoyPiece() {
  const A = new Acc(), R = 0.4, cy = 0.05, rings = []; A.crease = 55;
  for (let i = 0; i <= 6; i++) { const a = -Math.PI / 2 + i / 6 * Math.PI, r = Math.max(0.0, Math.cos(a)) * R, y = cy + Math.sin(a) * R, o = []; for (let j = 0; j < 8; j++) { const b = j / 8 * Math.PI * 2; o.push([Math.cos(b) * r, y, Math.sin(b) * r]); } rings.push(o); }
  for (let i = 0; i < 6; i++) A.skin(rings[i], rings[i + 1], true, rgb(0xe8602a), 1);
  A.tube([0, cy + R * 0.9, 0], [0, cy + R + 0.4, 0], 0.025, 0.02, 4, ALU, 0, true);   // a short pick-up stick (a plain mooring buoy: no flag)
  A.tube([0, 0.08, 0.3], [0, 0.02, 1.0], 0.03, 0.03, 4, rgb(0xd9d3c3), 0, true);   // the pennant (a pale rope), +Z: the buoy is placed with the boat's heading and the bow lies 1.0 m behind it
  return A;
}

// ----------------------------------------------------------------------------- far twins: hull prism + mast stick + cabin box, <= 60 triangles
function farBoat(o) {
  const A = new Acc(), L = o.L - (o.ovh || 0), B = o.B, fb = o.fb, k = -0.1, top = o.top || DECK, topTm = o.top ? 1 : 0, hc = o.anti === false ? () => WHITE : hullCol;   // top: the colour of the lid (open boats: their inside colour, tinted like the hull)
  const st = [[0, o.bow || 0, 1.2], [0.4, 1, 1], [0.8, 0.92, 0.98], [1, 0.8, 0.98]].map(r => ({ f: r[0], w: r[1], sh: fb * r[2], k }));
  const hull = st.map(s => { const z = -L / 2 + s.f * L, h = s.w * B / 2; return [[-h, s.sh, z], [-h * 0.55, k, z], [h * 0.55, k, z], [h, s.sh, z]]; });
  for (let i = 0; i < hull.length - 1; i++) {
    A.skin(hull[i], hull[i + 1], false, hc, 1); const a = hull[i], b = hull[i + 1];
    if (o.band) {   // an open boat with tubes (RIB): the two sheer strips take the tint (the tubes), the lid between them the floor grey
      const w = o.band, up = [0, a[0][1] + 1, a[0][2]];
      A.quad(a[0], [a[0][0] + w, a[0][1], a[0][2]], [b[0][0] + w, b[0][1], b[0][2]], b[0], WHITE, 1, [0, a[0][1] - 1, a[0][2]]); A.quad([a[3][0] - w, a[3][1], a[3][2]], a[3], b[3], [b[3][0] - w, b[3][1], b[3][2]], WHITE, 1, [0, a[0][1] - 1, a[0][2]]);
      A.quad([a[0][0] + w, a[0][1], a[0][2]], [a[3][0] - w, a[3][1], a[3][2]], [b[3][0] - w, b[3][1], b[3][2]], [b[0][0] + w, b[0][1], b[0][2]], top, 0, [0, a[0][1] - 1, a[0][2]]); void up;
    } else A.quad(a[0], a[3], b[3], b[0], top, topTm, centroid(a));
  }
  A.cap(hull[3], hc, 1, false, centroid(hull[2]));   // the transom faces aft (a reference point inside the hull: a cap in its own plane has no side)
  if (o.bow && !o.band) A.cap(hull[0], hc, 1, false, centroid(hull[1]));   // the RIB nose is the tubes (60 triangle budget)
  if (o.cabin) {
    const z0 = -L / 2 + o.cabin[0] * L, z1 = -L / 2 + o.cabin[1] * L, h = o.cabin[2], y = fb, w0 = B * 0.3, w1 = B * 0.34;
    const r0 = [[-w0, y, z0], [-w0 * 0.8, y + h, z0], [w0 * 0.8, y + h, z0], [w0, y, z0]], r1 = [[-w1, y, z1], [-w1 * 0.8, y + h, z1], [w1 * 0.8, y + h, z1], [w1, y, z1]];
    A.skin(r0, r1, false, WHITE, 1); A.cap(r0, WHITE, 1); A.cap(r1, WHITE, 1);
  }
  if (o.console) A.box(-B * 0.14, fb, o.console[0], B * 0.14, fb + 0.45, o.console[1], rgb(0x2b3138), 0);
  if (o.mast) A.tube([0, fb, -L / 2 + o.mast[0] * L], [0, o.mast[1], -L / 2 + o.mast[0] * L], 0.04, 0.025, 3, ALU, 0);
  if (o.bimini) {   // the canvas top, the largest silhouette feature of the open motor boats, on one leg
    const y = fb + 1.55, z0 = -L / 2 + 0.58 * L, z1 = -L / 2 + 0.88 * L, bx = B * 0.34;
    A.quad([-bx, y, z0], [bx, y, z0], [bx, y, z1], [-bx, y, z1], CANVAS, 0, [0, y - 1, (z0 + z1) / 2]); A.quad([-bx, y, z0], [-bx, y, z1], [bx, y, z1], [bx, y, z0], CANVAS, 0, [0, y + 1, (z0 + z1) / 2]);
    A.tube([bx, fb, z1], [bx, y, z1], 0.03, 0.03, 3, ALU, 0);
  }
  if (o.rig) {   // the two dark marks of the full model, so the LOD switch does not lose them: the boom with its cover and the furled genoa
    const mz = -L / 2 + o.mast[0] * L, by = fb + 0.62;
    A.box(-0.08, by, mz + 0.15, 0.08, by + 0.14, L / 2 - 0.15, o.rig, o.rigTm || 0);
    const a = [0, fb + 0.3, -L / 2 + 0.035 * L], b = [0, o.mast[1] * 0.93, mz - 0.1], w = 0.06;
    for (const [p, q] of [[a, b]]) { const P = [[-w, p[1], p[2]], [w, p[1], p[2]], [0.0, q[1], q[2]]]; A.tri(P[0], P[1], P[2], SAILCLOTH, 0); A.tri(P[0], P[2], P[1], SAILCLOTH, 0); }
  }
  if (o.ovh) { A.box(-0.17, fb, L / 2, 0.17, fb + 0.4, L / 2 + o.ovh, ENGINE, 0, true); A.transform(p => { p[2] -= o.ovh / 2; }); }   // the outboard cowl, so the far twin measures L like the full one
  return A;
}

// ----------------------------------------------------------------------------- the public builders
function specOf(kind, variant) {
  const v = VARIANTS.find(r => r.kind === kind && r.variant === variant);
  if (!v) throw new Error('static.js: no variant ' + kind + ':' + variant);
  return v;
}
function fullAcc(v) {
  switch (v.kind) {
    case 'sloop': { const size = v.variant >> 1, cover = rgb(COVER_COLORS[v.variant & 1]); const L = v.L; return keelboat({ L, B: v.B, fb: 0.09 * L + 0.06, cabin: { f0: 0.25, f1: 0.55, h: 0.42 }, windows: true, hood: true, pulpit: true, cover, coverTm: 2, mastF: 0.38, mastH: 1.2 * L + 1 + size * 0.0 }); }
    case 'hboat': return keelboat({ L: v.L, B: v.B, fb: 0.62, cabin: { f0: 0.26, f1: 0.42, h: 0.3 }, windows: false, hood: false, pulpit: false, coverCockpit: true, cockpitF0: 0.46, cover: rgb(0x1f2f55), mastF: 0.3, mastH: 9.4 });
    case 'motor': return motorboat({ L: v.L, B: v.B, variant: v.variant });
    case 'tender': return tenderBoat({ L: v.L, B: v.B });
    case 'opti': return optiBoat({ variant: v.variant });
    case 'zest': return zestBoat({});
    case 'rib': return ribBoat({ L: v.L, B: v.B });
    case 'trolley': return trolley();
    case 'rack': return rack();
    case 'fender': return fenderOnly();
    default: return buoyPiece();
  }
}
function farAcc(v) {
  const L = v.L, B = v.B;
  switch (v.kind) {
    case 'sloop': return farBoat({ L, B, fb: 0.09 * L + 0.06, cabin: [0.25, 0.55, 0.42], mast: [0.38, 1.2 * L + 1], rig: rgb(COVER_COLORS[v.variant & 1]), rigTm: 2 });
    case 'hboat': return farBoat({ L, B, fb: 0.62, cabin: [0.26, 0.42, 0.3], mast: [0.3, 9.4] });
    case 'motor': return farBoat({ L, B, fb: 0.1 * L + 0.1, cabin: v.variant === 0 ? null : [0.2, 0.55, 0.6], ovh: v.variant === 0 ? OUTBOARD_OVERHANG : 0, bimini: v.variant !== 1 });
    case 'tender': return farBoat({ L, B, fb: 0.5, bow: 0.55, top: rgb(0xc4bfb2), ovh: OUTBOARD_OVERHANG, anti: false });
    case 'opti': { const A = farBoat({ L, B, fb: 0.3, bow: 0.6, top: v.variant === 2 ? rgb(0x3d5675) : rgb(0xd6d1c2), anti: false, mast: v.variant === 0 ? [0.2, 2.36] : null }); if (v.variant === 1) A.transform(p => { p[1] = 0.93 - p[1]; }, true); return A; }
    case 'zest': return farBoat({ L, B, fb: 0.35, bow: 0.4, top: rgb(0xd6d1c2), anti: false, mast: [0.2, 4.6] });
    case 'rib': return farBoat({ L, B, fb: 0.62, bow: 0.3, top: rgb(0x9a9d9f), band: 0.36, ovh: OUTBOARD_OVERHANG, console: [L * 0.2 - L / 2 + 0.0, L * 0.2 - L / 2 + 0.5] });
    default: { const A = new Acc(); const g = fullAcc(v); A.p = g.p.slice(0, 54 * 3); A.c = g.c.slice(0, 54 * 3); A.m = g.m.slice(0, 54 * 3); return A; }
  }
}
/** The far twin of a free piece: the buoy a 6-sided dome, the rack its two cross beams and two long bars, the trolley its two rails, the fender its bounding box. */
function farFree(v) {
  const A = new Acc();
  if (v.kind === 'buoy') {
    const R = [[0.4, 0], [0.33, 0.22], [0.17, 0.38]].map(r => { const o = []; for (let j = 0; j < 6; j++) { const b = j / 6 * Math.PI * 2; o.push([Math.cos(b) * r[0], r[1], Math.sin(b) * r[0]]); } return o; }), col = rgb(0xe8602a);
    A.crease = 55; A.skin(R[0], R[1], true, col, 1); A.skin(R[1], R[2], true, col, 1); A.cap(R[2], col, 1, false, [0, 0, 0]);
    return A;
  }
  if (v.kind === 'rack') {
    for (const z of [-0.65, 0.65]) A.box(-0.66, 0.52, z - 0.05, 0.66, 0.6, z + 0.05, ALU, 0);
    for (const s of [-1, 1]) A.box(s * 0.62 - 0.03, 0.12, -0.65, s * 0.62 + 0.03, 0.18, 0.65, ALU, 0);
    return A;
  }
  if (v.kind === 'trolley') { for (const s of [-1, 1]) A.box(s * 0.36 - 0.03, -0.43, -0.95, s * 0.36 + 0.03, -0.12, 0.8, ALU, 0); return A; }
  const g = fullAcc(v); let x0 = 1e9, y0 = 1e9, z0 = 1e9, x1 = -1e9, y1 = -1e9, z1 = -1e9;
  for (let i = 0; i < g.p.length; i += 3) { x0 = Math.min(x0, g.p[i]); x1 = Math.max(x1, g.p[i]); y0 = Math.min(y0, g.p[i + 1]); y1 = Math.max(y1, g.p[i + 1]); z0 = Math.min(z0, g.p[i + 2]); z1 = Math.max(z1, g.p[i + 2]); }
  A.box(x0, y0, z0, x1, y1, z1, ALU, 0);
  return A;
}

/** Build one variant: { full, far, L, B, tris, farTris }. The caller owns (and disposes) both geometries. */
export function buildFar(kind, variant) { const v = specOf(kind, variant); return (v.free ? farFree(v) : farAcc(v)).geometry(); }
export function buildVariant(kind, variant, into, only) {   // into / only: the lazy cache fills one twin of an existing entry
  const v = specOf(kind, variant), e = into || { id: v.id, kind, variant, L: v.L, B: v.B, cap: v.cap, full: null, far: null, tris: 0, farTris: 0 };
  if (!e.full && only !== 'far') { const fa = fullAcc(v); e.full = fa.geometry(); e.tris = fa.tris; }
  if (!e.far && only !== 'full') { const ra = v.free ? farFree(v) : farAcc(v); e.far = ra.geometry(); e.farTris = ra.tris; }
  return e;
}

/** Merge geometries (same attributes) into one with a draw range per entry: the far twins of a cluster share one mesh. The sources are left alone. */
export function mergeFar(list, kit) {
  const A = new Acc(), ranges = []; A.nor = [];
  for (const e of list) {
    const g = kit ? kit.get(e.kind, e.variant).far : buildFar(e.kind, e.variant), start = A.p.length / 3;
    const p = g.getAttribute('position').array, c = g.getAttribute('color').array, m = g.getAttribute('tintMask').array, nr = g.getAttribute('normal').array;
    for (let i = 0; i < p.length; i++) { A.p.push(p[i]); A.nor.push(nr[i]); }
    for (let i = 0; i < c.length; i++) A.c.push(c[i]);
    for (let i = 0; i < m.length; i++) A.m.push(m[i]);
    ranges.push({ kind: e.kind, variant: e.variant, start, count: p.length / 3 });
    if (!kit) g.dispose();
  }
  return { geometry: A.geometry(), ranges, tris: A.tris };
}

// ----------------------------------------------------------------------------- the shared material and the tint patch
/** Mix instanceColor into the vertex colour by tintMask (1 on hull and cabin top) and pick the roughness by it (hull 0.55, fittings 0.8). */
const COVER_GLSL = (() => { const f = x => x.toFixed(5), c = new THREE.Color(), L = []; for (const e of COVER_PALETTE) { c.setHex(e[0]); L.push('vec3( ' + f(c.r) + ', ' + f(c.g) + ', ' + f(c.b) + ' )'); } L.push(L[L.length - 1]); return 'const vec3 KOS_COVERS[8] = vec3[8]( ' + L.join(', ') + ' );'; })();
export function tintPatch(material) {
  material.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float tintMask;\nvarying float vTint;\n' + COVER_GLSL)
      .replace('#include <color_vertex>', [
        '#include <color_vertex>',
        'vTint = tintMask > 1.5 ? 0.0 : tintMask;',
        '#ifdef USE_INSTANCING_COLOR',
        '  vColor.rgb = color.rgb * mix( vec3( 1.0 ), instanceColor.rgb, min( tintMask, 1.0 ) );',
        '  if ( tintMask > 1.5 ) vColor.rgb = KOS_COVERS[ int( floor( fract( instanceColor.r * 255.0 ) * 8.0 ) ) ];',
        '#endif'].join('\n'));
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vTint;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix( 0.8, 0.55, vTint );')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * 0.05;');   // a floor of light: a face turned from the sun and the sky never goes black
  };
  material.customProgramCacheKey = () => 'kos-static-tint';
  return material;
}
export function makeMaterial() {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.0 });
  m.name = 'static-boats'; m.castShadow = false;
  return track(tintPatch(m), 'materials');
}

// ----------------------------------------------------------------------------- the lazy cache
/** createStatics() -> { get(kind, variant) -> { full, far, ... }, material, stats(), dispose() }. Variants build on first use; dispose frees everything (idempotent). */
export function createStatics() {
  const cache = new Map(); let material = null, disposed = false;
  return {
    get(kind, variant) {   // both twins
      if (disposed) throw new Error('static.js: disposed');
      const key = kind + ':' + variant; let e = cache.get(key);
      if (!e || !e.full || !e.far) { const b = buildVariant(kind, variant, e); e = b; cache.set(key, e); }
      return e;
    },
    /** One twin only (a preset that never draws the full model does not build it). */
    full(kind, variant) { return this.part(kind, variant, 'full'); },
    far(kind, variant) { return this.part(kind, variant, 'far'); },
    part(kind, variant, which) {
      if (disposed) throw new Error('static.js: disposed');
      const key = kind + ':' + variant; let e = cache.get(key);
      if (!e || !e[which]) { e = buildVariant(kind, variant, e, which); cache.set(key, e); }
      return e[which];
    },
    get material() { if (disposed) throw new Error('static.js: disposed'); return material || (material = makeMaterial()); },
    stats() { let tris = 0, geos = 0; for (const e of cache.values()) { tris += e.tris + e.farTris; geos += (e.full ? 1 : 0) + (e.far ? 1 : 0); } return { variants: cache.size, geometries: geos, materials: material ? 1 : 0, tris }; },
    dispose() {
      if (disposed) return; disposed = true;
      for (const e of cache.values()) { if (e.full) e.full.dispose(); if (e.far) e.far.dispose(); }
      cache.clear(); if (material) { material.dispose(); material = null; }
    },
  };
}
