// KØS SEJL 3D - scenery.js (step S6: land, quay, islets, breakwaters, the bathing boardwalk, jetties, pontoons, slip, green)
// Builds the authoritative layer of the harbour from KOS.World (what physics and the 2D map use, so a later map edit flows into 3D) plus the
// small baked OSM layer (view3d/data/scenery-true.json: shore material cells, green polygons). Buildings, landmarks, lights and the
// skyline come in step S7.
//   createScenery({ World, venue, roles, baked, preset }) -> { group, update(camPos), setPreset(p), stats(), dispose() }
// Frame (spec 7.2): game (x, y) -> three (X = x, Z = y), heading h -> rotation.y = -h, water Y = 0, land top +0.9 m.
// Everything here is deterministic (no Math.random): a fixed seed and position hashes give the speckle.
import * as THREE from './vendor/three.module.min.js';

export const LAND_Y = 0.9;      // quay height above the water
export const WALL_Y0 = -0.6;    // quay wall foot
export const ROCK_CREST = 1.5;  // rock breakwater crest
export const MOLE_DECK = 1.0;   // bathing boardwalk deck
export const JETTY_DECK = 0.7;  // wooden jetty deck
export const PONTOON_TOP = 0.35;
export const GREEN_Y = LAND_Y + 0.1;

const COL = {
  land: 0x8b8880, islet: 0x8fa66a, quayWall: 0xd2cdc2, revet: 0x8a867f, rock: 0x9a968e, mole: 0xb4b0a8, pontoon: 0xdcdfe3,
  deck: 0xb89c7a, fascia: 0x5a4632, pile: 0x4a3a2a, rail: 0x6a523a, slip: 0xa9a69f,
  green: [0x8fb866, 0x628a4b, 0xe8dab0, 0xa6ad70],
};

// ---------------------------------------------------------------- small deterministic helpers
export function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const hash2 = (x, y) => { let h = Math.imul(Math.round(x * 4) | 0, 374761393) ^ Math.imul(Math.round(y * 4) | 0, 668265263); h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; };
const tint = (hex, k) => { const c = new THREE.Color(hex); c.r = Math.min(1, c.r * k); c.g = Math.min(1, c.g * k); c.b = Math.min(1, c.b * k); return c; };

/** Signed area in the (x, z) plane (positive = counter-clockwise with x right, z up). */
export function area(ring) { let s = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += ring[j][0] * ring[i][1] - ring[i][0] * ring[j][1]; return s / 2; }
const centroid = ring => { let x = 0, y = 0; for (const p of ring) { x += p[0]; y += p[1]; } return [x / ring.length, y / ring.length]; };

/** A ring without a repeated closing vertex and without consecutive duplicates. */
export function cleanRing(ring) {
  const out = [];
  for (const p of ring) { const q = out[out.length - 1]; if (!q || Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6) out.push([p[0], p[1]]); }
  while (out.length > 1 && Math.hypot(out[0][0] - out[out.length - 1][0], out[0][1] - out[out.length - 1][1]) < 1e-6) out.pop();
  return out;
}

/** Triangulate a ring (no holes) with three's earcut: returns [[i, j, k], ...]; falls back to a fan for a ring earcut rejects. */
export function triangulate(ring) {
  let idx = [];
  try { idx = THREE.ShapeUtils.triangulateShape(ring.map(p => new THREE.Vector2(p[0], p[1])), []); } catch (e) { idx = []; }
  if (!idx.length && ring.length >= 3) for (let i = 1; i < ring.length - 1; i++) idx.push([0, i, i + 1]);
  return idx;
}

/** Sum of the triangle areas of a triangulation (a test uses it against the ring's own area). */
export function triArea(ring, idx) { let s = 0; for (const t of idx) { const a = ring[t[0]], b = ring[t[1]], c = ring[t[2]]; s += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2; } return s; }

// ---------------------------------------------------------------- vertex buffer builder
class Buf {
  constructor(uv) { this.p = []; this.n = []; this.c = []; this.u = uv ? [] : null; this.tris = 0; }
  /** A triangle whose front side faces `want` (a unit-ish vector); the winding is fixed here so callers never think about it. */
  tri(a, b, c, want, ca, cb, cc, ua, ub, uc) {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    const l = Math.hypot(nx, ny, nz); if (l < 1e-9) return;
    if (nx * want[0] + ny * want[1] + nz * want[2] < 0) { [b, c] = [c, b]; [cb, cc] = [cc, cb]; if (ub) [ub, uc] = [uc, ub]; }
    const col = [ca, cb || ca, cc || ca];
    [a, b, c].forEach((v, i) => {
      this.p.push(v[0], v[1], v[2]); this.n.push(want[0], want[1], want[2]);
      const k = col[i]; this.c.push(k.r, k.g, k.b);
      if (this.u) { const q = [ua, ub, uc][i] || [0, 0]; this.u.push(q[0], q[1]); }
    });
    this.tris++;
  }
  quad(a, b, c, d, want, col, ua, ub, uc, ud) { this.tri(a, b, c, want, col, col, col, ua, ub, uc); this.tri(a, c, d, want, col, col, col, ua, uc, ud); }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    if (this.u) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.computeBoundingSphere();
    return g;
  }
}

const UP = [0, 1, 0];

/** Flat top of a ring at height y (earcut). `uvScale` adds planar uvs (x / uvScale, z / uvScale). */
function flatTop(buf, ring, y, color, uvScale) {
  const idx = triangulate(ring);
  for (const t of idx) {
    const v = t.map(i => [ring[i][0], y, ring[i][1]]);
    const c = typeof color === 'function' ? color(v) : color;
    const uv = uvScale ? v.map(q => [q[0] / uvScale, q[2] / uvScale]) : [];
    buf.tri(v[0], v[1], v[2], UP, c, c, c, uv[0], uv[1], uv[2]);
  }
}

/** Outward unit normal (in x, z) of ring edge a->b: the water side of a land polygon, the outside of a prism. */
function outward(ring, a, b, sgn) { const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return sgn > 0 ? [dz / l, -dx / l] : [-dz / l, dx / l]; }

/** Vertical prism (top flat at y1, walls down to y0) of a ring. */
function prism(buf, ring, y0, y1, colorFn) {
  const sgn = area(ring);
  flatTop(buf, ring, y1, p => colorFn(p[0][0], p[0][2], 'top'));
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i], b = ring[(i + 1) % ring.length], n = outward(ring, a, b, sgn), want = [n[0], 0, n[1]];
    const c = colorFn((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, 'side');
    buf.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], want, c);
  }
}

// ---------------------------------------------------------------- baked layer helpers (pure, exported for the data tests)
/** Decode scenery-true.json `green`: [[kind, x0, y0, dx1, dy1, ...] (dm integers, first vertex absolute)] -> [{kind, ring:[[x,y]...]}] in metres. */
export function decodeGreen(green) {
  return (green || []).map(r => {
    const ring = []; let x = 0, y = 0;
    for (let i = 1; i + 1 < r.length; i += 2) { x += r[i]; y += r[i + 1]; ring.push([x / 10, y / 10]); }
    return { kind: r[0], ring };
  });
}

/** Is a point on a stretch of coast with a concrete/wood quay (a baked 50 m shore cell) rather than rock revetment? */
export function quayLookup(baked) {
  const set = new Set(), cell = (baked && baked.shore && baked.shore.cell) || 50;
  if (baked && baked.shore) for (const c of baked.shore.quay) set.add(c[0] + ',' + c[1]);
  return (x, y) => set.has(Math.floor(x / cell) + ',' + Math.floor(y / cell));
}

/**
 * Centre line of a World.util.strip(pts, w, cap) polygon: [L0..L(m-1), capEnd, R(m-1)..R0, capStart] -> m centre points.
 * (The bathing mole is a widened line in the world data: the boardwalk is drawn along the line, the polygon stays the collision shape.)
 */
export function stripCentreline(poly) {
  const m = (poly.length - 2) / 2;
  if (!Number.isInteger(m) || m < 2) return null;
  const out = [];
  for (let i = 0; i < m; i++) { const a = poly[i], b = poly[2 * m - i]; out.push([(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]); }
  return out;
}

/** Group pier polygons by the 50 m grid cell of their centroid (never by id). Returns [{key, cx, cz, polys:[ring...]}] sorted by key. */
export function groupPiers(piers, skipIds, cell) {
  cell = cell || 50;
  const cells = new Map();
  for (const p of piers) {
    if (skipIds && skipIds.has(p.id)) continue;
    const c = centroid(p), key = Math.floor(c[0] / cell) + ',' + Math.floor(c[1] / cell);
    if (!cells.has(key)) cells.set(key, { key, polys: [] });
    cells.get(key).polys.push(p);
  }
  return [...cells.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
}

// ---------------------------------------------------------------- textures (browser only; the node data tests never ask for them)
function canvasTexture(w, h, draw, repeat) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  return t;
}
/** Planks running across the walk: one board = 0.5 m of walkway (v), seams, grain and a few darker boards. */
export function plankTexture() {
  return canvasTexture(128, 256, (g, w, h) => {
    const R = mulberry32(7), boards = 8, bh = h / boards;
    for (let i = 0; i < boards; i++) {
      const k = 150 + Math.floor(R() * 50), warm = Math.floor(R() * 16);
      g.fillStyle = 'rgb(' + (k + warm) + ',' + (k - 22) + ',' + (k - 52) + ')'; g.fillRect(0, i * bh, w, bh);
      g.strokeStyle = 'rgba(70,45,25,0.22)'; g.lineWidth = 1;
      for (let j = 0; j < 7; j++) { const y = i * bh + R() * bh; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + (R() - 0.5) * 3); g.stroke(); }
      g.fillStyle = 'rgba(40,25,12,0.55)'; g.fillRect(0, i * bh, w, 2);
    }
    g.fillStyle = 'rgba(40,25,12,0.35)'; g.fillRect(0, 0, 3, h); g.fillRect(w - 3, 0, 3, h);
  });
}
/** Speckled asphalt / gravel for the quay surface, tiled every 8 m. */
export function groundTexture() {
  return canvasTexture(128, 128, (g, w, h) => {
    g.fillStyle = '#8d8a83'; g.fillRect(0, 0, w, h);
    const R = mulberry32(11);
    for (let i = 0; i < 1400; i++) { const v = 100 + Math.floor(R() * 90); g.fillStyle = 'rgba(' + v + ',' + (v - 2) + ',' + (v - 8) + ',0.5)'; g.fillRect(R() * w, R() * h, 1 + R() * 2, 1 + R() * 2); }
    g.strokeStyle = 'rgba(60,58,54,0.18)'; for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(R() * w, 0); g.lineTo(R() * w, h); g.stroke(); }
  });
}

// ---------------------------------------------------------------- the scenery
export function createScenery({ World, venue, roles, baked, preset }) {
  const group = new THREE.Group(); group.name = 'scenery';
  const disposables = [];
  const own = o => { disposables.push(o); return o; };
  const matStd = (opts) => own(new THREE.MeshStandardMaterial(opts));
  const G = World.global;
  const isQuay = quayLookup(baked);
  const plank = own(plankTexture()), ground = own(groundTexture());
  const chunks = [];   // distance-culled pier chunks: {mesh, x, z, r}
  const boulders = []; // {mesh, total} fraction by preset
  let cur = preset || { buildingsKm: 4, trees: 1500 };

  function mesh(geo, mat, name) { own(geo); const m = new THREE.Mesh(geo, mat); m.name = name; group.add(m); return m; }

  // ---- land (venue.land: the mainland ring closed against the world box, then the islets) and the quay wall around it
  const lands = (venue && venue.land) || [G.coast].concat(G.islands || []);
  {
    const main = new Buf(true), isl = new Buf(true), wall = new Buf(false);
    lands.forEach((poly, li) => {
      const ring = cleanRing(poly), islet = li > 0 || (poly.kind && poly.kind !== 'coast');
      if (ring.length < 3) return;
      flatTop(islet ? isl : main, ring, LAND_Y, islet ? tint(COL.islet, 1) : new THREE.Color(1, 1, 1), 8); // the quay surface takes its colour from the ground texture
      const sgn = area(ring);
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length];
        const onBox = (v) => v[0] <= -1699.5 || v[0] >= 3199.5 || v[1] <= -2399.5 || v[1] >= 1949.5; // edges closing the coast against the world box have no wall
        if (onBox(a) && onBox(b) && (Math.abs(a[0] - b[0]) < 0.5 || Math.abs(a[1] - b[1]) < 0.5)) continue;
        const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = outward(ring, a, b, sgn), steps = Math.max(1, Math.ceil(L / 12));
        const quay = !islet && isQuay((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
        for (let s = 0; s < steps; s++) {
          const t0 = s / steps, t1 = (s + 1) / steps;
          const p0 = [a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0], p1 = [a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1];
          const k = 0.85 + 0.3 * hash2((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2);
          if (quay) {
            const c = tint(COL.quayWall, k), want = [n[0], 0, n[1]];
            wall.quad([p0[0], WALL_Y0, p0[1]], [p1[0], WALL_Y0, p1[1]], [p1[0], LAND_Y, p1[1]], [p0[0], LAND_Y, p0[1]], want, c);
          } else { // rock revetment: a slope, its foot pushed 1.1 m out into the water
            const c = tint(COL.revet, k), d = 1.1, f0 = [p0[0] + n[0] * d, WALL_Y0, p0[1] + n[1] * d], f1 = [p1[0] + n[0] * d, WALL_Y0, p1[1] + n[1] * d];
            const want = [n[0] * 0.8, 0.6, n[1] * 0.8];
            wall.quad(f0, f1, [p1[0], LAND_Y, p1[1]], [p0[0], LAND_Y, p0[1]], want, c);
          }
        }
      }
    });
    const lm = matStd({ map: ground, vertexColors: true, roughness: 1 });
    mesh(main.geometry(), lm, 'land');
    if (isl.tris) mesh(isl.geometry(), matStd({ vertexColors: true, roughness: 1 }), 'islets');
    const wm = matStd({ vertexColors: true, roughness: 1, flatShading: true });
    wm.side = THREE.DoubleSide;
    mesh(wall.geometry(), wm, 'quay-wall');
  }

  // ---- green (baked OSM): flat patches just above the land
  let greenRings = 0;
  if (baked && baked.green) {
    const b = new Buf(false);
    for (const g of decodeGreen(baked.green)) {
      const ring = cleanRing(g.ring); if (ring.length < 3) continue;
      const base = COL.green[g.kind] || COL.green[0];
      flatTop(b, ring, GREEN_Y, p => tint(base, 0.9 + 0.2 * hash2(p[0][0], p[0][2])));
      greenRings++;
    }
    const gm = matStd({ vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    mesh(b.geometry(), gm, 'green');
  }

  // ---- breakwaters by role (view3d/data/roles.json, index -> role)
  const bws = G.breakwaters || [];
  {
    const rock = new Buf(false), mole = new Buf(false), stones = [];
    let bathing = null;
    bws.forEach((poly, i) => {
      const role = roles && roles[i] ? roles[i].role : 'harbour';
      const ring = cleanRing(poly);
      if (role === 'bathing') { bathing = poly; return; }
      const dark = role === 'mole' ? COL.mole : COL.rock;
      prism(role === 'mole' ? mole : rock, ring, -1.0, ROCK_CREST, (x, z, kind) => tint(dark, (kind === 'top' ? 1.0 : 0.82) * (0.85 + 0.3 * hash2(x, z))));
      // boulders along the outline
      const R = mulberry32(1000 + i);
      for (let k = 0; k < ring.length; k++) {
        const a = ring[k], b = ring[(k + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.floor(L / 4));
        for (let s = 0; s < n; s++) { const t = (s + R()) / n; stones.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 0.55 + R() * 0.7, R() * 6.28, role === 'mole' ? 0.9 : 0.8]); }
      }
    });
    const rm = matStd({ vertexColors: true, roughness: 1, flatShading: true }); rm.side = THREE.DoubleSide;
    if (rock.tris) mesh(rock.geometry(), rm, 'breakwaters-rock');
    if (mole.tris) mesh(mole.geometry(), rm, 'breakwaters-mole');
    if (stones.length) {
      const geo = own(new THREE.IcosahedronGeometry(1, 0)), im = new THREE.InstancedMesh(geo, matStd({ roughness: 1, flatShading: true }), stones.length);
      im.name = 'boulders'; const M = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), S = new THREE.Vector3(), P = new THREE.Vector3();
      stones.forEach((s, k) => { e.set(s[3] * 0.3, s[3], s[3] * 0.2); q.setFromEuler(e); S.set(s[2], s[2] * 0.7, s[2]); P.set(s[0], ROCK_CREST - 0.2 + (hash2(s[0], s[1]) - 0.5) * 0.3, s[1]); M.compose(P, q, S); im.setMatrixAt(k, M); im.setColorAt(k, tint(0xa09c94, 0.75 + 0.5 * hash2(s[1], s[0]))); });
      im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
      group.add(im); boulders.push({ mesh: im, total: stones.length }); own(im.material);
    }
    if (bathing) boardwalk(bathing);
  }

  // ---- the bathing mole: a curved wooden boardwalk on piles (the world polygon is the 8 m collision strip; the walk follows its centre line)
  function boardwalk(poly) {
    const cl = stripCentreline(poly);
    if (!cl) { // not a strip shape: fall back to a plain wooden prism so something is there
      const b = new Buf(false); prism(b, cleanRing(poly), -1.0, MOLE_DECK, (x, z) => tint(COL.deck, 0.9 + 0.2 * hash2(x, z))); mesh(b.geometry(), matStd({ vertexColors: true, roughness: 0.9 }), 'boardwalk');
      return;
    }
    const W = 3.6;
    const southSign = (() => { // rail on the south (larger y) side: which side of the centre line is it?
      const pr = cl[Math.min(cl.length - 1, Math.floor(cl.length / 2) + 1)], pl = cl[Math.max(0, Math.floor(cl.length / 2) - 1)];
      const dx = pr[0] - pl[0], dz = pr[1] - pl[1], l = Math.hypot(dx, dz) || 1;
      return (dx / l) > 0 ? 1 : -1; // left normal (-dz, dx)/l has y-component dx/l: positive dx puts the left side to the south
    })();
    deck(cl, W, MOLE_DECK, 'boardwalk');
    // rail on the south side: two bars and uprights every ~2.4 m
    const nrm = i => { const a = cl[Math.max(0, i - 1)], b = cl[Math.min(cl.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return [-dz / l * southSign, dx / l * southSign]; };
    const rail = new Buf(false), rc = tint(COL.rail, 1);
    const side = i => { const n = nrm(i); return [cl[i][0] + n[0] * (W / 2 - 0.1), cl[i][1] + n[1] * (W / 2 - 0.1)]; };
    for (let i = 0; i + 1 < cl.length; i++) {
      const a = side(i), b = side(i + 1);
      for (const [h, th] of [[MOLE_DECK + 0.95, 0.1], [MOLE_DECK + 0.5, 0.07]]) bar(rail, a, b, h, th, rc);
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 2.4));
      for (let s = 0; s <= n; s++) { if (i > 0 && s === 0) continue; const t = s / n; upright(rail, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, MOLE_DECK, MOLE_DECK + 1.0, 0.09, rc); }
    }
    mesh(rail.geometry(), matStd({ vertexColors: true, roughness: 0.85 }), 'boardwalk-rail');
    // piles every ~12 m on both edges, lamp posts every ~48 m
    const piles = [], lamps = [], len = [0];
    for (let i = 1; i < cl.length; i++) len.push(len[i - 1] + Math.hypot(cl[i][0] - cl[i - 1][0], cl[i][1] - cl[i - 1][1]));
    const total = len[len.length - 1], count = Math.max(2, Math.round(total / 12));
    const at = s => { let i = 1; while (i < cl.length - 1 && len[i] < s) i++; const t = (s - len[i - 1]) / ((len[i] - len[i - 1]) || 1), a = cl[i - 1], b = cl[i], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return [a[0] + dx * t, a[1] + dz * t, -dz / l, dx / l]; };
    for (let k = 0; k <= count; k++) { const p = at(total * k / count); for (const sd of [-1, 1]) piles.push([p[0] + p[2] * sd * (W / 2 - 0.2), p[1] + p[3] * sd * (W / 2 - 0.2)]); }
    for (let k = 1; k < Math.max(2, Math.round(total / 48)); k++) { const p = at(total * k / Math.max(2, Math.round(total / 48))); lamps.push([p[0] - p[2] * southSign * (W / 2 - 0.2), p[1] - p[3] * southSign * (W / 2 - 0.2)]); }
    instancedPiles(piles, 0.16, -1.8, MOLE_DECK, 'boardwalk-posts');
    if (lamps.length) { // lamp posts: thin dark pole + small emissive head
      const pole = own(new THREE.CylinderGeometry(0.05, 0.06, 3.0, 6)), head = own(new THREE.SphereGeometry(0.16, 8, 6));
      const pm = new THREE.InstancedMesh(pole, matStd({ color: 0x2a2a2c, roughness: 0.6 }), lamps.length), hm = new THREE.InstancedMesh(head, matStd({ color: 0xfff1c9, emissive: 0xffe6a0, emissiveIntensity: 0.9 }), lamps.length);
      const M = new THREE.Matrix4(); lamps.forEach((p, k) => { M.makeTranslation(p[0], MOLE_DECK + 1.5, p[1]); pm.setMatrixAt(k, M); M.makeTranslation(p[0], MOLE_DECK + 3.05, p[1]); hm.setMatrixAt(k, M); });
      pm.name = 'lamp-poles'; hm.name = 'lamp-heads'; group.add(pm, hm); own(pm.material); own(hm.material);
    }
  }

  /** Planked deck along a centre line (width w, top at y): top ribbon with plank uvs + a dark fascia on both edges. */
  function deck(cl, w, y, name) {
    const top = new Buf(true), fas = new Buf(false), fc = tint(COL.fascia, 1), dc = new THREE.Color(1, 1, 1);
    let s = 0; const L = [], R = [];
    for (let i = 0; i < cl.length; i++) {
      const a = cl[Math.max(0, i - 1)], b = cl[Math.min(cl.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
      if (i) s += Math.hypot(cl[i][0] - cl[i - 1][0], cl[i][1] - cl[i - 1][1]);
      L.push([cl[i][0] + nx * w / 2, cl[i][1] + nz * w / 2, s]); R.push([cl[i][0] - nx * w / 2, cl[i][1] - nz * w / 2, s]);
    }
    for (let i = 0; i + 1 < cl.length; i++) {
      const a = L[i], b = L[i + 1], c = R[i + 1], d = R[i], v0 = a[2] / 2, v1 = b[2] / 2;
      top.quad([a[0], y, a[1]], [b[0], y, b[1]], [c[0], y, c[1]], [d[0], y, d[1]], UP, dc, [0, v0], [0, v1], [1, v1], [1, v0]);
      for (const E of [L, R]) {
        const p = E[i], q = E[i + 1];
        // outward = away from the centre line
        const wantOut = [(p[0] - cl[i][0]) , 0, (p[1] - cl[i][1])]; const wl = Math.hypot(wantOut[0], wantOut[2]) || 1; wantOut[0] /= wl; wantOut[2] /= wl;
        fas.quad([p[0], y - 0.3, p[1]], [q[0], y - 0.3, q[1]], [q[0], y, q[1]], [p[0], y, p[1]], wantOut, fc);
      }
    }
    const dm = matStd({ map: plank, vertexColors: true, roughness: 0.9 });
    mesh(top.geometry(), dm, name + '-deck');
    const fm = matStd({ vertexColors: true, roughness: 0.95 }); fm.side = THREE.DoubleSide;
    mesh(fas.geometry(), fm, name + '-fascia');
  }

  function bar(buf, a, b, y, th, col) { // a thin horizontal bar between two points
    const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l * th / 2, nz = dx / l * th / 2;
    const p = [[a[0] + nx, a[1] + nz], [b[0] + nx, b[1] + nz], [b[0] - nx, b[1] - nz], [a[0] - nx, a[1] - nz]];
    buf.quad([p[0][0], y + th / 2, p[0][1]], [p[1][0], y + th / 2, p[1][1]], [p[2][0], y + th / 2, p[2][1]], [p[3][0], y + th / 2, p[3][1]], UP, col);
    for (let k = 0; k < 4; k++) { const u = p[k], v = p[(k + 1) % 4], ex = v[0] - u[0], ez = v[1] - u[1], el = Math.hypot(ex, ez) || 1; buf.quad([u[0], y - th / 2, u[1]], [v[0], y - th / 2, v[1]], [v[0], y + th / 2, v[1]], [u[0], y + th / 2, u[1]], [ez / el, 0, -ex / el], col); }
  }
  function upright(buf, x, z, y0, y1, r, col) { // a square post
    const c = [[x - r, z - r], [x + r, z - r], [x + r, z + r], [x - r, z + r]];
    buf.quad([c[0][0], y1, c[0][1]], [c[1][0], y1, c[1][1]], [c[2][0], y1, c[2][1]], [c[3][0], y1, c[3][1]], UP, col);
    for (let k = 0; k < 4; k++) { const u = c[k], v = c[(k + 1) % 4], ex = v[0] - u[0], ez = v[1] - u[1], el = Math.hypot(ex, ez) || 1; buf.quad([u[0], y0, u[1]], [v[0], y0, v[1]], [v[0], y1, v[1]], [u[0], y1, u[1]], [ez / el, 0, -ex / el], col); }
  }
  function instancedPiles(pts, radius, y0, y1, name) {
    if (!pts.length) return;
    const geo = own(new THREE.CylinderGeometry(radius, radius * 1.1, y1 - y0, 8)), im = new THREE.InstancedMesh(geo, matStd({ color: COL.pile, roughness: 1 }), pts.length);
    const M = new THREE.Matrix4(); pts.forEach((p, k) => { M.makeTranslation(p[0], (y0 + y1) / 2, p[1]); im.setMatrixAt(k, M); });
    im.name = name; group.add(im); own(im.material);
  }

  // ---- wooden jetties (A, C ...): decks on instanced piles. A jetty with a `box` (the marina comb M5) is a floating pontoon: its pier polygon draws it.
  const deckIds = new Set();
  for (const j of G.jetties || []) {
    if (j.box) continue;
    deckIds.add(j.id);
    const h = j.hdg * Math.PI / 180, dx = Math.sin(h), dz = -Math.cos(h);
    deck([[j.x, j.y], [j.x + dx * j.len, j.y + dz * j.len]], j.wid, JETTY_DECK, 'jetty-' + j.id);
    const piles = [], n = Math.max(2, Math.round(j.len / 3));
    for (let k = 0; k <= n; k++) for (const sd of [-1, 1]) { const t = j.len * k / n; piles.push([j.x + dx * t - dz * sd * (j.wid / 2 - 0.15), j.y + dz * t + dx * sd * (j.wid / 2 - 0.15)]); }
    instancedPiles(piles, 0.09, -1.6, JETTY_DECK + 0.1, 'jetty-' + j.id + '-piles');
  }

  // ---- pontoons: the piers' polygons merged by 50 m chunk of the centroid
  for (const cell of groupPiers(G.piers || [], deckIds, 50)) {
    const b = new Buf(false);
    for (const poly of cell.polys) { const ring = cleanRing(poly); if (ring.length >= 3) prism(b, ring, -0.25, PONTOON_TOP, (x, z, k) => tint(COL.pontoon, (k === 'top' ? 1.0 : 0.8) * (0.93 + 0.14 * hash2(x, z)))); }
    if (!b.tris) continue;
    const pm = matStd({ vertexColors: true, roughness: 0.8 }); pm.side = THREE.DoubleSide;
    const m = mesh(b.geometry(), pm, 'pontoons ' + cell.key), s = m.geometry.boundingSphere;
    chunks.push({ mesh: m, x: s.center.x, z: s.center.z, r: s.radius });
  }

  // ---- slip: a concrete ramp from the quay edge down into the water (the slipway landmark's polygon, else a rectangle from `slip`)
  {
    const lmk = (G.landmarks || []).find(l => l.kind === 'slipway' && l.poly);
    const sl = G.slip || null;
    let ring = lmk ? lmk.poly.map(p => [p[0], p[1]]) : null, hd = lmk ? lmk.heading : sl && sl.heading;
    if (!ring && sl) { const h = sl.heading, dx = Math.sin(h), dz = -Math.cos(h), nx = -dz, nz = dx; ring = [[sl.x - nx * 2, sl.y - nz * 2], [sl.x + nx * 2, sl.y + nz * 2], [sl.x + nx * 2 - dx * 10, sl.y + nz * 2 - dz * 10], [sl.x - nx * 2 - dx * 10, sl.y - nz * 2 - dz * 10]]; hd = h; }
    if (ring && hd !== undefined) {
      ring = cleanRing(ring);
      const dx = Math.sin(hd), dz = -Math.cos(hd); // heading points down the ramp, into the water
      const ts = ring.map(p => p[0] * dx + p[1] * dz), t0 = Math.min(...ts), t1 = Math.max(...ts);
      const b = new Buf(false), c = tint(COL.slip, 1);
      for (const t of triangulate(ring)) { const v = t.map(i => [ring[i][0], 0.03 + LAND_Y - (LAND_Y + 0.3) * ((ts[i] - t0) / ((t1 - t0) || 1)), ring[i][1]]); b.tri(v[0], v[1], v[2], UP, c); }
      const sm = matStd({ vertexColors: true, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }); sm.side = THREE.DoubleSide;
      mesh(b.geometry(), sm, 'slip');
    }
  }

  function setPreset(p) {
    cur = p || cur;
    const frac = cur.id === 'high' ? 1 : cur.id === 'med' ? 0.5 : 0;
    for (const b of boulders) b.mesh.count = Math.ceil(b.total * frac);
    update(null);
  }
  const cam = new THREE.Vector3();
  /** Distance culling of the pier chunks by the preset's range (spec 13.2 `buildingsKm`): outside it nothing is drawn. */
  function update(camPos) {
    if (camPos) cam.copy(camPos);
    const range = (cur.buildingsKm || 4) * 1000;
    for (const c of chunks) c.mesh.visible = Math.hypot(cam.x - c.x, cam.z - c.z) < range + c.r;
  }
  setPreset(cur);

  function stats() {
    let tris = 0, meshes = 0, inst = 0;
    group.traverse(o => { if (o.isMesh) { meshes++; const g = o.geometry, n = g.index ? g.index.count : g.attributes.position.count; tris += (n / 3) * (o.isInstancedMesh ? o.count : 1); if (o.isInstancedMesh) inst += o.count; } });
    return { meshes, triangles: Math.round(tris), instances: inst, pierChunks: chunks.length, greenRings, jetties: [...deckIds] };
  }
  function dispose() {
    group.parent && group.parent.remove(group);
    for (const d of disposables) if (d && d.dispose) d.dispose();
    group.traverse(o => { if (o.isInstancedMesh) o.dispose(); });
  }
  return { group, update, setPreset, stats, dispose };
}
