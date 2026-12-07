// KØS SEJL 3D - scenery.js (S6: land, quay, islets, breakwaters, the bathing boardwalk, jetties, pontoons, slip, green; S7: clubhouse, sheds,
// landmarks, chimneys, lights, baked OSM buildings, trees, far skyline via skyline.js)
// Builds the authoritative layer of the harbour from KOS.World (what physics and the 2D map use, so a later map edit flows into 3D) plus the
// baked OSM layer (view3d/data/scenery-true.json: shore material cells, green polygons, buildings, trees, chimneys, skyline).
//   createScenery({ World, venue, roles, baked, preset }) -> { group, update(camPos, t), setPreset(p), stats(), dispose(), info }
// Frame (spec 7.2): game (x, y) -> three (X = x, Z = y), heading h -> rotation.y = -h, water Y = 0, land top +0.9 m.
// Everything here is deterministic (no Math.random): a fixed seed and position hashes give the speckle.
import * as THREE from './vendor/three.module.min.js';
import { createSkyline } from './skyline.js';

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

// ---------------------------------------------------------------- S7 pure helpers (exported for the data tests)
/** Light character text ('Fl W 3s', 'Iso R 2s', 'Oc ...') -> {kind, period, on} seconds; anything else (or 'F') is steady. */
export function parseLight(text) {
  const m = /\b(Fl|Iso|Oc)\b.*?(\d+(?:\.\d+)?)\s*s\b/i.exec(String(text || ''));
  if (!m) return { kind: 'steady', period: 0, on: 0 };
  const kind = m[1].toLowerCase() === 'iso' ? 'Iso' : m[1].toLowerCase() === 'oc' ? 'Oc' : 'Fl', period = parseFloat(m[2]);
  if (!(period > 0)) return { kind: 'steady', period: 0, on: 0 };
  const on = kind === 'Fl' ? Math.min(1, period * 0.2) : kind === 'Iso' ? period / 2 : period - Math.min(1.5, period * 0.25);
  return { kind, period, on: +on.toFixed(3) };
}
/** Is a light with this character lit at time t (seconds)? */
export function lightOn(ch, t) { return ch.kind === 'steady' || (((t % ch.period) + ch.period) % ch.period) < ch.on; }

/** Decode scenery-true.json `buildings`: [h*2*2 + guess, x0, y0, dx1, dy1, ...] (dm) -> [{h, guess, ring, cx, cy}] in metres. */
export function decodeBuildings(rows) {
  return (rows || []).map(r => {
    const ring = []; let x = 0, y = 0, sx = 0, sy = 0;
    for (let i = 1; i + 1 < r.length; i += 2) { x += r[i]; y += r[i + 1]; ring.push([x / 10, y / 10]); sx += x / 10; sy += y / 10; }
    return { h: (r[0] >> 1) / 2, guess: r[0] & 1, ring, cx: sx / ring.length, cy: sy / ring.length };
  });
}
/** Group decoded buildings by a square grid cell of their centroid (500 m): [{key, i, j, list}] sorted by key, each list tallest first. */
export function chunkBuildings(blds, cell) {
  cell = cell || 500;
  const m = new Map();
  for (const b of blds) { const i = Math.floor(b.cx / cell), j = Math.floor(b.cy / cell), k = i + ',' + j; if (!m.has(k)) m.set(k, { key: k, i, j, list: [] }); m.get(k).list.push(b); }
  const out = [...m.values()].sort((a, b) => a.i - b.i || a.j - b.j);
  for (const c of out) c.list.sort((a, b) => b.h - a.h || a.cx - b.cx || a.cy - b.cy);
  return out;
}
/** Footprint depth of a landmark building: the extent of its baked OSM way across the landmark's own direction, else w * 0.5. */
export function landmarkDepth(entry, l) {
  if (!entry || !entry.r) return l.w * 0.5;
  const a = (l.rot || 0) * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  let v0 = 1e9, v1 = -1e9, x = 0, y = 0;
  for (let i = 0; i + 1 < entry.r.length; i += 2) { x += entry.r[i]; y += entry.r[i + 1]; const v = (-x * s + y * c) / 10; v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  return v1 > v0 ? v1 - v0 : l.w * 0.5;
}
/** Tree points: the baked flat dm list -> [[x, y]] metres. */
export function decodeTrees(flat) { const out = []; for (let i = 0; i + 1 < (flat || []).length; i += 2) out.push([flat[i] / 10, flat[i + 1] / 10]); return out; }

// ---------------------------------------------------------------- S7 textures (browser only)
/** Black horizontal timber cladding, one tile = 1.2 m x 1.2 m (eight boards), dark with seams and a faint grain. */
export function claddingTexture() {
  return canvasTexture(128, 128, (g, w, h) => {
    const R = mulberry32(21), n = 8, bh = h / n;
    for (let i = 0; i < n; i++) {
      const v = 50 + Math.floor(R() * 14);
      g.fillStyle = 'rgb(' + v + ',' + (v + 1) + ',' + (v + 3) + ')'; g.fillRect(0, i * bh, w, bh);
      g.fillStyle = 'rgba(0,0,0,0.8)'; g.fillRect(0, i * bh, w, 2);
      g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, i * bh + 2, w, 1);
      g.strokeStyle = 'rgba(0,0,0,0.25)'; for (let k = 0; k < 4; k++) { const y = i * bh + 3 + R() * (bh - 4); g.beginPath(); g.moveTo(0, y); g.lineTo(w, y + (R() - 0.5) * 2); g.stroke(); }
    }
  });
}
/** Generic facade tile (3.2 m x 3.2 m = one floor, one window); the wall is white so the vertex colour carries the brick/plaster tone. */
export function windowTexture() {
  return canvasTexture(64, 64, (g, w, h) => {
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(0,0,0,0.10)'; g.fillRect(0, h - 5, w, 5);             // floor band
    g.fillStyle = '#d9dde0'; g.fillRect(14, 14, 36, 34);                       // frame
    const gr = g.createLinearGradient(0, 16, 0, 46); gr.addColorStop(0, '#6f8394'); gr.addColorStop(1, '#2f3c49');
    g.fillStyle = gr; g.fillRect(17, 17, 30, 28);
    g.fillStyle = '#d9dde0'; g.fillRect(31, 17, 2, 28);
    g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(14, 48, 36, 2);               // sill shadow
  });
}
/** A window / glazed-door pane: dark glass with a pale reflection stripe, frame and two mullions (stretched over one pane). */
export function glassTexture() {
  return canvasTexture(128, 64, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#7f93a3'); gr.addColorStop(0.5, '#3f4f5d'); gr.addColorStop(1, '#222c36');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.beginPath(); g.moveTo(10, 0); g.lineTo(38, 0); g.lineTo(18, h); g.lineTo(0, h); g.closePath(); g.fill();
    g.fillStyle = '#b9bec3'; g.fillRect(0, 0, w, 4); g.fillRect(0, h - 4, w, 4); g.fillRect(0, 0, 4, h); g.fillRect(w - 4, 0, 4, h); g.fillRect(w / 3 - 1, 0, 3, h); g.fillRect(2 * w / 3 - 1, 0, 3, h);
  });
}
/** A plain sign board with centred text (no repeat). */
export function signTexture(text, bg, fg) {
  const t = canvasTexture(256, 64, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h); g.strokeStyle = fg; g.lineWidth = 3; g.strokeRect(3, 3, w - 6, h - 6);
    g.fillStyle = fg; g.font = 'bold 34px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 2);
  });
  if (t) { t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; }
  return t;
}
/** Chimney banding: one tile = 34 m (white above, a warm grey below), repeated up the stack. */
export function bandTexture() {
  return canvasTexture(8, 64, (g, w, h) => { g.fillStyle = '#eeece6'; g.fillRect(0, 0, w, h * 0.55); g.fillStyle = '#7d7770'; g.fillRect(0, h * 0.55, w, h * 0.45); });
}
/** Silo concrete: vertical panel seams and a few horizontal joints (tile 4 m). */
export function siloTexture() {
  return canvasTexture(64, 64, (g, w, h) => {
    g.fillStyle = '#c3c5c2'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(60,62,60,0.35)'; g.fillRect(0, 0, 2, h); g.fillRect(0, 0, w, 2); g.fillRect(w / 2, 0, 1, h);
    const R = mulberry32(5); for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(' + (R() > 0.5 ? '255,255,255' : '0,0,0') + ',0.05)'; g.fillRect(R() * w, R() * h, 2 + R() * 6, 1 + R() * 4); }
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

  // =========================================================================================== S7: landmarks, lights, buildings, trees, skyline
  const WHITE = new THREE.Color(1, 1, 1), HAZE_COL = 0xb7c9d6;
  const lmBaked = (baked && baked.lm) || {};
  const info = { clubhouse: null, chimneys: [], powerstation: null, sheds: [], landmarks: 0, lights: [], buildingCount: 0 };
  const blinkers = []; // {fn(t)}: lamps animated by update(camPos, t)
  const pointLights = [];
  const cladTex = own(claddingTexture()), winTex = own(windowTexture()), glassTex = own(glassTexture()), bandTex = own(bandTexture());
  if (bandTex) bandTex.repeat.set(1, 1);
  const stdMat = o => matStd(Object.assign({ vertexColors: true, roughness: 0.9 }, o));

  const localGroup = (name, x, z, rotDeg, y) => { const g = new THREE.Group(); g.name = name; g.position.set(x, y, z); g.rotation.y = -(rotDeg || 0) * Math.PI / 180; group.add(g); return g; };
  const addMesh = (parent, buf, mat, name) => { if (!buf.tris) return null; const m = new THREE.Mesh(own(buf.geometry()), mat); m.name = name; parent.add(m); return m; };
  /** The four walls of a local axis-aligned box (x, z), texture tile = `tile` metres; skip = wall letters to leave out (n z0, e x1, s z1, w x0). */
  function walls(buf, x0, x1, z0, z1, y0, y1, col, tile, skip) {
    const C = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], want = [[0, -1], [1, 0], [0, 1], [-1, 0]], names = ['n', 'e', 's', 'w'];
    for (let i = 0; i < 4; i++) {
      if (skip && skip.includes(names[i])) continue;
      const a = C[i], b = C[(i + 1) % 4], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      buf.quad([a[0], y0, a[1]], [b[0], y0, b[1]], [b[0], y1, b[1]], [a[0], y1, a[1]], [want[i][0], 0, want[i][1]], col, [0, y0 / tile], [L / tile, y0 / tile], [L / tile, y1 / tile], [0, y1 / tile]);
    }
  }
  const roofTop = (buf, x0, x1, z0, z1, y, col) => buf.quad([x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], UP, col, [0.03, 0.03], [0.03, 0.03], [0.03, 0.03], [0.03, 0.03]);
  /** A box of any size as walls + top (a bar, a post, a step). */
  const slab = (buf, x0, x1, z0, z1, y0, y1, col) => { walls(buf, x0, x1, z0, z1, y0, y1, col, 4); roofTop(buf, x0, x1, z0, z1, y1, col); };
  /** A glass / sign pane on a vertical local plane: z = const facing `dir` (+1 south, -1 north) over x0..x1, y0..y1. */
  const pane = (buf, x0, x1, z, y0, y1, dir) => buf.quad([x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], [0, 0, dir], WHITE, [0, 0], [1, 0], [1, 1], [0, 1]);

  const depthOf = l => landmarkDepth(lmBaked[l.osm], l);
  const heightOfBuilding = l => { const e = lmBaked[l.osm]; return Math.max(3, e && e.h ? e.h : (l.h || 6)); };
  const BASE = LAND_Y - 0.1;

  // ---- the KØS clubhouse (reference notes): two storeys, black horizontal timber, flat roof, first-floor window band, a one-storey wing at the
  // right whose roof is the terrace (glass balustrade, three blue parasols) reached by an external steel stair; glass doors at ground level.
  // Local frame: x along the long side (rot degrees), z across; the front faces north (-z), so "right" is -x.
  function clubhouse(l) {
    const W = l.w, D = depthOf(l), H = l.h, h1 = 4.6, wing = Math.min(12, W * 0.3), xm = -W / 2 + wing, x0 = -W / 2, x1 = W / 2, z0 = -D / 2, z1 = D / 2;
    const g = localGroup('clubhouse', l.x, l.y, l.rot, BASE);
    const body = new Buf(true), deckB = new Buf(true), steel = new Buf(false), glassB = new Buf(true), signB = new Buf(true);
    walls(body, xm, x1, z0, z1, 0, H, WHITE, 1.2);
    walls(body, x0, xm, z0, z1, 0, h1, WHITE, 1.2);
    const roof = new Buf(false), dark = new THREE.Color(0x26282b);
    roofTop(roof, xm, x1, z0, z1, H, dark);
    for (const [a, b, c, d] of [[xm, x1, z0, z0 + 0.3], [xm, x1, z1 - 0.3, z1], [x1 - 0.3, x1, z0, z1], [xm, xm + 0.3, z0, z1]]) slab(roof, a, b, c, d, H, H + 0.4, dark); // parapet
    // terrace deck on the wing roof: planks run across the walk
    deckB.quad([x0, h1 + 0.02, z0], [xm, h1 + 0.02, z0], [xm, h1 + 0.02, z1], [x0, h1 + 0.02, z1], UP, WHITE, [0, (x0) / 4], [0, xm / 4], [1, xm / 4], [1, x0 / 4]);
    // glass balustrade: panels between steel posts on the front, back and outer end; the corner above the stair stays open
    const glass = new Buf(false), gc = new THREE.Color(0xa9cfe2), steelC = new THREE.Color(0x5c636b);
    const run = (ax, az, bx, bz) => {
      const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 2));
      for (let i = 0; i <= n; i++) { const t = i / n, px = ax + (bx - ax) * t, pz = az + (bz - az) * t; slab(steel, px - 0.04, px + 0.04, pz - 0.04, pz + 0.04, h1, h1 + 1.15, steelC); }
      const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz), nx = -dz / L, nz = dx / L;
      glass.quad([ax, h1 + 0.1, az], [bx, h1 + 0.1, bz], [bx, h1 + 1.05, bz], [ax, h1 + 1.05, az], [nx, 0, nz], gc);
      slab(steel, Math.min(ax, bx) - 0.03, Math.max(ax, bx) + 0.03, Math.min(az, bz) - 0.03, Math.max(az, bz) + 0.03, h1 + 1.1, h1 + 1.18, steelC);
    };
    run(x0, z0, xm, z0); run(x0, z1, xm, z1); run(x0, z0, x0, z1 - 1.8);
    // three blue parasols
    const pm = [], cones = [];
    for (let i = 0; i < 3; i++) { const px = x0 + wing * (0.2 + 0.3 * i), pz = z0 + D * (i === 1 ? 0.62 : 0.4); pm.push([px, pz]); cones.push([px, pz]); }
    // external steel stair on the outer end of the wing: 26 treads rising 4.6 m towards the back, landing at the terrace corner
    const steps = 26, rise = h1 / steps, run0 = z0 + 0.4, tread = Math.min(0.3, (D - 3.4) / steps), sx0 = x0 - 1.5, sx1 = x0 - 0.3;
    for (let k = 0; k < steps; k++) { const zz = run0 + k * tread; slab(steel, sx0, sx1, zz, zz + tread, k * rise + rise - 0.05, k * rise + rise, steelC); }
    const zTop = run0 + steps * tread;
    slab(steel, sx0, sx1, zTop, zTop + 1.2, h1 - 0.05, h1, steelC); slab(steel, sx1, x0, zTop + 0.4, zTop + 1.2, h1 - 0.05, h1, steelC);
    for (const sx of [sx0, sx1 - 0.08]) { // stringers and handrails as thin sloped slabs (quads)
      const q0 = [sx, 0, run0], q1 = [sx, h1, zTop];
      steel.quad(q0, q1, [q1[0] + 0.08, q1[1], q1[2]], [q0[0] + 0.08, q0[1], q0[2]], [-1, 0, 0], steelC);
      steel.quad([q0[0], 1.0, q0[2]], [q1[0], h1 + 1.0, q1[2]], [q1[0] + 0.06, h1 + 1.0, q1[2]], [q0[0] + 0.06, 1.0, q0[2]], [-1, 0, 0], steelC);
      for (let k = 0; k <= steps; k += 5) slab(steel, sx, sx + 0.06, run0 + k * tread, run0 + k * tread + 0.06, k * rise, k * rise + 1.0, steelC);
    }
    // glazing: ground-floor glass doors and windows, the first-floor window band, a name board over the doors (front, north) and a quieter back
    const gz = z0 - 0.04, bz = z1 + 0.04;
    pane(glassB, xm + 5.2, xm + 8.0, gz, 0.15, 3.1, -1); pane(glassB, xm + 8.4, xm + 11.2, gz, 0.15, 3.1, -1);
    pane(glassB, xm + 13.5, xm + 16.0, gz, 0.9, 3.0, -1); pane(glassB, xm + 16.6, xm + 19.4, gz, 0.9, 3.0, -1);
    pane(glassB, x0 + 2.5, x0 + 5.0, gz, 0.9, 3.0, -1); pane(glassB, x0 + 5.6, x0 + 8.0, gz, 0.9, 3.0, -1);
    const bx0 = xm + 2.0, bx1 = x1 - 2.5, np = Math.max(4, Math.round((bx1 - bx0) / 2.6));
    for (let i = 0; i < np; i++) { const a = bx0 + (bx1 - bx0) * i / np + 0.1, b = bx0 + (bx1 - bx0) * (i + 1) / np - 0.1; pane(glassB, a, b, gz, 5.7, 8.9, -1); pane(glassB, a, b, bz, 5.7, 8.9, 1); }
    pane(glassB, x0 + 1, x0 + 3.2, gz, 1.0, 2.8, -1);
    pane(signB, xm + 5.2, xm + 11.2, gz - 0.02, 3.4, 4.2, -1);
    const bodyM = stdMat({ map: cladTex, roughness: 0.95 }); bodyM.side = THREE.DoubleSide;
    addMesh(g, body, bodyM, 'clubhouse-walls');
    addMesh(g, roof, stdMat({ roughness: 1 }), 'clubhouse-roof');
    addMesh(g, deckB, matStd({ map: plank, roughness: 0.9 }), 'clubhouse-terrace');
    addMesh(g, steel, stdMat({ roughness: 0.55, metalness: 0.5 }), 'clubhouse-steel');
    const glM = matStd({ color: 0xa9cfe2, transparent: true, opacity: 0.3, roughness: 0.08, side: THREE.DoubleSide, depthWrite: false });
    addMesh(g, glass, glM, 'clubhouse-balustrade');
    const gm = stdMat({ map: glassTex, roughness: 0.2, metalness: 0.2 }); gm.side = THREE.DoubleSide; gm.polygonOffset = true; gm.polygonOffsetFactor = -2; gm.polygonOffsetUnits = -2;
    addMesh(g, glassB, gm, 'clubhouse-windows');
    const st = own(signTexture('KØS Sejlsport', '#14161a', '#e9ecef'));
    const sm = stdMat({ map: st, roughness: 0.6 }); sm.side = THREE.DoubleSide; addMesh(g, signB, sm, 'clubhouse-sign');
    // parasols: pole + blue cone
    const poleG = own(new THREE.CylinderGeometry(0.04, 0.04, 2.4, 6)), coneG = own(new THREE.ConeGeometry(1.5, 0.55, 12, 1, true));
    const poleM = matStd({ color: 0xd8dde0, roughness: 0.5 }), coneM = matStd({ color: 0x1b5fc4, roughness: 0.7, side: THREE.DoubleSide });
    for (const [px, pz] of pm) {
      const pole = new THREE.Mesh(poleG, poleM); pole.position.set(px, h1 + 1.2, pz); pole.name = 'parasol-pole';
      const cone = new THREE.Mesh(coneG, coneM); cone.position.set(px, h1 + 2.65, pz); cone.name = 'parasol';
      g.add(pole, cone);
    }
    info.clubhouse = { x: l.x, y: l.y, w: W, d: D, h: H, rot: l.rot, floors: l.floors || 2, parasols: pm.length };
  }

  // ---- two black timber sheds with dark gable roofs (the dinghy park); the smaller one carries the KØS sign and a life ring
  function shed(l, withSign) {
    const W = l.w, D = depthOf(l), eave = 2.5, ridge = 4.4, g = localGroup('shed-' + (l.osm || 'fixed'), l.x, l.y, l.rot, BASE);
    const body = new Buf(true), roof = new Buf(false), rc = new THREE.Color(0x2a2c30), x0 = -W / 2, x1 = W / 2, z0 = -D / 2, z1 = D / 2;
    walls(body, x0, x1, z0, z1, 0, eave, WHITE, 1.2);
    for (const x of [x0, x1]) body.tri([x, eave, z0], [x, eave, z1], [x, ridge, 0], [x === x0 ? -1 : 1, 0, 0], WHITE, WHITE, WHITE, [0, 0], [D / 1.2, 0], [D / 2.4, 0.8]);
    const o = 0.35;
    roof.quad([x0 - o, eave - 0.1, z0 - o], [x1 + o, eave - 0.1, z0 - o], [x1 + o, ridge, 0], [x0 - o, ridge, 0], [0, 0.7, -0.7], rc);
    roof.quad([x0 - o, eave - 0.1, z1 + o], [x1 + o, eave - 0.1, z1 + o], [x1 + o, ridge, 0], [x0 - o, ridge, 0], [0, 0.7, 0.7], rc);
    const bm = stdMat({ map: cladTex, roughness: 0.95 }); bm.side = THREE.DoubleSide;
    addMesh(g, body, bm, 'shed-walls'); const rm = stdMat({ roughness: 1 }); rm.side = THREE.DoubleSide; addMesh(g, roof, rm, 'shed-roof');
    if (withSign) {
      const sb = new Buf(true); pane(sb, -1.6, 1.6, z0 - 0.03, 1.5, 2.1, -1);
      const sm = stdMat({ map: own(signTexture('KØS', '#1b5fc4', '#ffffff')), roughness: 0.6 }); sm.side = THREE.DoubleSide; addMesh(g, sb, sm, 'shed-sign');
      const ring = new THREE.Mesh(own(new THREE.TorusGeometry(0.28, 0.08, 6, 14)), matStd({ color: 0xd8321f, roughness: 0.6 })); ring.position.set(x1 - 1.5, 1.3, z0 - 0.08); ring.name = 'life-ring'; g.add(ring);
    }
    info.sheds.push({ x: l.x, y: l.y, w: W, d: D, osm: l.osm || 0 });
  }

  // ---- a plain building landmark: an extruded box with a window texture, colour varied by id
  const PALETTE = [0xcdb48a, 0xd8d2c4, 0xb9b2a6, 0xa65c45, 0xc8c4ba, 0xd9c9a0];
  function plainBuilding(l) {
    const W = l.w, D = depthOf(l), H = heightOfBuilding(l), g = localGroup('building-' + l.osm, l.x, l.y, l.rot, BASE);
    const b = new Buf(true), c = tint(PALETTE[Math.floor(hash2(l.x, l.y) * PALETTE.length)], 1);
    walls(b, -W / 2, W / 2, -D / 2, D / 2, 0, H, c, 3.2); roofTop(b, -W / 2, W / 2, -D / 2, D / 2, H, tint(0x6e6a64, 1));
    addMesh(g, b, stdMat({ map: winTex, roughness: 0.9 }), 'building');
  }

  // ---- Svanemølleværket: a brick boiler house and turbine hall and the three banded chimneys with blinking red lights (always drawn)
  function powerstation(l) {
    const W = l.w, D = W * 0.5, minH = Math.max(0, ...((baked && baked.chimneys) || []).map(c => c.minH || 0));
    const H = minH || l.h || 42, g = localGroup('powerstation', l.x, l.y, l.rot || 0, BASE);
    const b = new Buf(true), brick = new THREE.Color(0xb8664a), brick2 = new THREE.Color(0xc2a58d);
    walls(b, -W / 2, W / 2, -D / 2, D / 2, 0, H, brick, 3.2); roofTop(b, -W / 2, W / 2, -D / 2, D / 2, H, new THREE.Color(0x5d5a56));
    walls(b, -W / 2 - 38, -W / 2, -D / 2 + 6, D / 2 - 6, 0, H * 0.55, brick2, 3.2); roofTop(b, -W / 2 - 38, -W / 2, -D / 2 + 6, D / 2 - 6, H * 0.55, new THREE.Color(0x5d5a56));
    addMesh(g, b, stdMat({ map: winTex, roughness: 0.9 }), 'powerstation-hall');
    info.powerstation = { x: l.x, y: l.y, w: W, d: D, h: H };
  }
  function chimney(c) {
    const h = c.h, r = c.r || 2.25, tex = bandTex ? bandTex : null;
    if (tex) { tex.repeat.set(1, Math.max(1, h / 34)); }
    const geo = own(new THREE.CylinderGeometry(r * 0.75, r, h, 14, 1, false)), m = matStd({ map: tex, color: tex ? 0xffffff : 0xdad7d0, roughness: 0.7 });
    const mesh2 = new THREE.Mesh(geo, m); mesh2.position.set(c.x, LAND_Y + h / 2 - 0.2, c.y); mesh2.name = 'chimney'; mesh2.frustumCulled = false; group.add(mesh2);
    lamp(c.x, LAND_Y + h + 0.6, c.y, 0.55, 0xff2a1f, { kind: 'Fl', period: 1.6, on: 0.8 }, 'chimney-light', 0.0, false);
    info.chimneys.push({ x: c.x, y: c.y, h, top: LAND_Y + h });
  }

  /** A blinking lamp (emissive sphere, optionally with a point light): pushes its blinker. Never culled when `always`. */
  function lamp(x, y, z, r, colour, ch, name, phase, withLight) {
    const m = new THREE.MeshBasicMaterial({ color: colour, toneMapped: false, fog: false }); own(m);
    const s = new THREE.Mesh(own(new THREE.SphereGeometry(r, 10, 8)), m); s.position.set(x, y, z); s.name = name; s.frustumCulled = false; group.add(s);
    const lit = new THREE.Color(colour), dim = new THREE.Color(colour).multiplyScalar(0.12);
    let pl = null;
    if (withLight) { pl = new THREE.PointLight(colour, 0, 70, 2); pl.position.set(x, y + 0.3, z); pl.name = name + '-pl'; group.add(pl); pointLights.push(pl); }
    blinkers.push({ name, ch, phase: phase || 0, fn(t) { const on = lightOn(ch, t + this.phase); m.color.copy(on ? lit : dim); if (pl) pl.intensity = on ? 220 : 0; return on; } });
    return s;
  }

  // ---- the lights of the harbour (KOS.World.global.lights): a tower or spar with the real character; the lighthouse landmarks are the taller ones
  for (const lt of G.lights || []) {
    const ch = parseLight(lt.light), col = { W: 0xfff2c6, R: 0xff3b30, G: 0x35d06a }[lt.color] || 0xfff2c6, paint = { W: 0xe9e6dd, R: 0xb83a32, G: 0x2f8a4d }[lt.color] || 0xe9e6dd;
    const tall = (G.landmarks || []).some(l => l.kind === 'lighthouse' && Math.hypot(l.x - lt.x, l.y - lt.y) < 12), hgt = tall ? 8 : 5;
    const geo = own(new THREE.CylinderGeometry(tall ? 0.45 : 0.28, tall ? 0.7 : 0.4, hgt + 1.2, 10)); geo.translate(0, (hgt + 1.2) / 2 - 1.2, 0);
    const tm = new THREE.Mesh(geo, matStd({ color: paint, roughness: 0.8 })); tm.position.set(lt.x, MOLE_DECK, lt.y); tm.name = 'light-tower-' + lt.id; group.add(tm);
    const band = new THREE.Mesh(own(new THREE.CylinderGeometry(tall ? 0.62 : 0.4, tall ? 0.62 : 0.4, 0.5, 10)), matStd({ color: 0x23272b, roughness: 0.8 })); band.position.set(lt.x, MOLE_DECK + hgt - 1.6, lt.y); band.name = 'light-band'; group.add(band);
    lamp(lt.x, MOLE_DECK + hgt + 0.5, lt.y, tall ? 0.6 : 0.45, col, ch, 'light-' + lt.id, hash2(lt.x, lt.y) * ch.period, true);
    info.lights.push({ id: lt.id, x: lt.x, y: lt.y, kind: ch.kind, period: ch.period, on: ch.on, h: hgt });
  }
  // lighthouse landmarks that no light of the table covers get a plain tower
  for (const l of G.landmarks || []) {
    if (l.kind !== 'lighthouse' || (G.lights || []).some(lt => Math.hypot(l.x - lt.x, l.y - lt.y) < 12)) continue;
    const geo = own(new THREE.CylinderGeometry(0.5, 0.8, 9, 10)); geo.translate(0, 4.5 - 1, 0);
    const tm = new THREE.Mesh(geo, matStd({ color: 0xe9e6dd, roughness: 0.8 })); tm.position.set(l.x, MOLE_DECK, l.y); tm.name = 'lighthouse'; group.add(tm);
  }

  // ---- landmarks by kind
  {
    const shedIds = new Set(((baked && baked.club && baked.club.sheds) || []).filter(id => lmBaked[id]));
    for (const l of G.landmarks || []) {
      if (l.kind === 'clubhouse') { clubhouse(l); info.landmarks++; }
      else if (l.kind === 'powerstation') { powerstation(l); info.landmarks++; }
      else if (l.kind === 'building') { if (shedIds.has(l.osm)) shed(l, l.osm === [...shedIds][0]); else plainBuilding(l); info.landmarks++; }
      else if (l.kind === 'silo') {
        const r = l.w / 2, h = l.w > 10 ? (l.floors || 17) * 4 : 20, geo = own(new THREE.CylinderGeometry(r, r, h, 20));
        const st = own(siloTexture()); if (st) st.repeat.set(Math.round(r * 6.28 / 4), Math.max(1, Math.round(h / 4)));
        const m = new THREE.Mesh(geo, matStd({ map: st, color: st ? 0xffffff : 0xb4b6b4, roughness: 0.85 })); m.position.set(l.x, LAND_Y + h / 2 - 0.2, l.y); m.name = 'silo'; group.add(m); info.landmarks++;
      } else if (l.kind === 'beach') { // sand: the land cells within 40 m (5 m grid), so the patch never floats over water
        const b = new Buf(false);
        for (let gx = -40; gx < 40; gx += 5) for (let gz = -40; gz < 40; gz += 5) {
          const xs = [l.x + gx, l.x + gx + 5], zs = [l.y + gz, l.y + gz + 5];
          if (Math.hypot(gx + 2.5, gz + 2.5) > 40 || !xs.every(x => zs.every(z => World.isLand(venue, x, z)))) continue;
          b.quad([xs[0], GREEN_Y + 0.03, zs[0]], [xs[1], GREEN_Y + 0.03, zs[0]], [xs[1], GREEN_Y + 0.03, zs[1]], [xs[0], GREEN_Y + 0.03, zs[1]], UP, tint(0xe3d3a4, 0.94 + 0.12 * hash2(xs[0], zs[0])));
        }
        if (b.tris) { const sm = matStd({ vertexColors: true, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }); mesh(b.geometry(), sm, 'beach'); }
      }
    }
    // fallback: no baked club sheds (an old data file) -> two fixed boxes at the club anchor offsets
    if (!info.sheds.length) {
      const club = (G.landmarks || []).find(l => l.kind === 'clubhouse');
      if (club) [[-6.5, -28, true], [7.7, -31.1, false]].forEach(([dx, dy, s]) => shed({ x: club.x + dx, y: club.y + dy, w: 10.5, rot: club.rot, osm: 0 }, s));
    }
  }
  for (const c of (baked && baked.chimneys) || []) chimney(c);

  // ---- baked buildings: 500 m chunks, one merged BufferGeometry each (vertex colours + window tile), tallest first so a draw range keeps the skyline
  const bchunks = []; // {mesh, x, z, r, all, tall}
  {
    const blds = decodeBuildings(baked && baked.buildings), mat = stdMat({ map: winTex, roughness: 0.92 });
    info.buildingCount = blds.length;
    const HELLERUP = (b) => b.cy < -900 && b.cx < 700 && b.h >= 16;
    const pick = (b) => {
      if (HELLERUP(b)) return tint(0xa9573f, 0.9 + 0.2 * hash2(b.cx, b.cy));
      const r = hash2(b.cx, b.cy); return tint(PALETTE[Math.floor(r * PALETTE.length) % PALETTE.length], 0.9 + 0.2 * hash2(b.cy, b.cx));
    };
    for (const ch of chunkBuildings(blds, 500)) {
      const buf = new Buf(true); let tallV = 0, seenShort = false;
      for (const b of ch.list) {
        if (!seenShort && b.h < 14) { seenShort = true; tallV = buf.tris * 3; }
        const ring = b.ring, col = pick(b), roofC = tint(0x6c6862, 0.85 + 0.3 * hash2(b.cx * 3, b.cy)), sgn = area(ring), top = LAND_Y + b.h, base = LAND_Y - 0.3;
        for (let i = 0; i < ring.length; i++) {
          const a = ring[i], c = ring[(i + 1) % ring.length], L = Math.hypot(c[0] - a[0], c[1] - a[1]); if (L < 0.05) continue;
          const n = outward(ring, a, c, sgn), v1 = (top - base) / 3.2, s0 = hash2(a[0], a[1]), cc = tint(col.getHex(), 0.88 + 0.12 * Math.abs(n[0]));
          buf.quad([a[0], base, a[1]], [c[0], base, c[1]], [c[0], top, c[1]], [a[0], top, a[1]], [n[0], 0, n[1]], cc, [s0, 0], [s0 + L / 3.2, 0], [s0 + L / 3.2, v1], [s0, v1]);
        }
        const idx = triangulate(ring);
        for (const t of idx) { const v = t.map(i => [ring[i][0], top, ring[i][1]]); buf.tri(v[0], v[1], v[2], UP, roofC, roofC, roofC, [0.03, 0.03], [0.03, 0.03], [0.03, 0.03]); }
      }
      if (!seenShort) tallV = buf.tris * 3;
      const geo = buf.geometry(), m = new THREE.Mesh(own(geo), mat); m.name = 'buildings ' + ch.key; group.add(m);
      const s = geo.boundingSphere; bchunks.push({ mesh: m, x: s.center.x, z: s.center.z, r: s.radius, all: buf.tris * 3, tall: tallV });
    }
  }

  // ---- trees: instanced trunks and canopies, the baked list nearest-the-harbour first so the preset cap keeps the useful ones
  const trees = decodeTrees(baked && baked.trees).slice(0, 1500);
  let treeMeshes = [];
  if (trees.length) {
    const cg = own(new THREE.IcosahedronGeometry(1, 0)), tg = own(new THREE.CylinderGeometry(0.12, 0.18, 1.6, 5));
    const canopy = new THREE.InstancedMesh(cg, matStd({ roughness: 1, flatShading: true }), trees.length), trunk = new THREE.InstancedMesh(tg, matStd({ color: 0x4a3a2a, roughness: 1 }), trees.length);
    canopy.name = 'tree-canopies'; trunk.name = 'tree-trunks';
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), E = new THREE.Euler(), S = new THREE.Vector3(), P = new THREE.Vector3();
    trees.forEach(([x, y], k) => {
      const h = hash2(x, y), sz = 1.5 + 1.5 * h;
      E.set(0, h * 6.28, 0); Q.setFromEuler(E);
      S.set(sz, sz * 1.25, sz); P.set(x, GREEN_Y + 1.5 + sz * 1.1, y); M.compose(P, Q, S); canopy.setMatrixAt(k, M);
      S.set(1, 1, 1); P.set(x, GREEN_Y + 0.8, y); M.compose(P, Q, S); trunk.setMatrixAt(k, M);
      canopy.setColorAt(k, tint(h > 0.55 ? 0x4f8a3a : 0x6aa04a, 0.8 + 0.4 * hash2(y, x)));
    });
    canopy.instanceMatrix.needsUpdate = true; if (canopy.instanceColor) canopy.instanceColor.needsUpdate = true; trunk.instanceMatrix.needsUpdate = true;
    canopy.frustumCulled = trunk.frustumCulled = false;
    group.add(canopy, trunk); own(canopy.material); own(trunk.material); treeMeshes = [canopy, trunk];
  }

  // ---- the far skyline ring (skyline.js)
  const skyline = baked && baked.skyline ? createSkyline({ data: baked.skyline, haze: HAZE_COL, preset: cur, origin: { x: 0, y: -100 } }) : null;
  if (skyline) group.add(skyline.group);

  function setPreset(p) {
    cur = p || cur;
    const frac = cur.id === 'high' ? 1 : cur.id === 'med' ? 0.5 : 0;
    for (const b of boulders) b.mesh.count = Math.ceil(b.total * frac);
    const cap = Math.min(trees.length, cur.trees === undefined ? 1500 : cur.trees);
    for (const m of treeMeshes) { m.count = cap; m.visible = cap > 0; }
    for (const pl of pointLights) pl.visible = cur.id !== 'low';
    if (skyline) skyline.setPreset(cur);
    update(null);
  }
  const cam = new THREE.Vector3();
  /** Distance culling of the pier chunks by the preset's range (spec 13.2 `buildingsKm`): outside it nothing is drawn. */
  function update(camPos, t) {
    if (camPos) cam.copy(camPos);
    const range = (cur.buildingsKm || 4) * 1000;
    for (const c of chunks) c.mesh.visible = Math.hypot(cam.x - c.x, cam.z - c.z) < range + c.r;
    // building chunks: out of range nothing; beyond 55 % of the range only the tall buildings (the draw range keeps the skyline)
    for (const c of bchunks) {
      const d = Math.hypot(cam.x - c.x, cam.z - c.z);
      c.mesh.visible = d < range + c.r;
      c.mesh.geometry.setDrawRange(0, d - c.r > range * 0.55 ? c.tall : c.all);
    }
    if (t !== undefined) { for (const b of blinkers) b.fn(t); if (skyline) skyline.update(t); }
  }
  setPreset(cur);

  function stats() {
    let tris = 0, meshes = 0, inst = 0;
    group.traverse(o => { if (o.isMesh) { meshes++; const g = o.geometry, n = g.index ? g.index.count : g.attributes.position.count; tris += (n / 3) * (o.isInstancedMesh ? o.count : 1); if (o.isInstancedMesh) inst += o.count; } });
    return { meshes, triangles: Math.round(tris), instances: inst, pierChunks: chunks.length, greenRings, jetties: [...deckIds], buildings: info.buildingCount, buildingChunks: bchunks.length, trees: treeMeshes.length ? treeMeshes[0].count : 0, lights: info.lights.length, chimneys: info.chimneys.length, skyline: skyline ? skyline.stats() : null };
  }
  function dispose() {
    if (skyline) skyline.dispose();
    group.parent && group.parent.remove(group);
    for (const d of disposables) if (d && d.dispose) d.dispose();
    group.traverse(o => { if (o.isInstancedMesh) o.dispose(); });
  }
  return { group, update, setPreset, stats, dispose, info, buildingChunks: bchunks };
}
