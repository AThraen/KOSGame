// KØS SEJL - view3d/moorings.js
// Boat scenery, step B1a (docs/superpowers/specs/2026-12-09-view3d-boat-scenery-design.md, sections 4 and 5.1-5.3).
// PURE ESM: no three.js, no Math.random / Date / performance (tests grep for them), no globals. Runs in the browser, in node tests and in tools/bake-view3d.js.
//
//   deriveSlots(World)            bake-time: PCA spine / finger clustering of the marina pontoons M1..M5 -> `marinaSlots` rows (what scenery-true.json stores)
//   slotsFromBaked(rows)          runtime: baked rows -> Slot records (spec 4)
//   placeMoorings(slots, preset)  seeded occupancy / kind / variant / lie; `preset` only thins by rank (never changes where a boat lies)
//   staticExclusions(family, W)   dock family only: conservative hide zones round every dockPlan stage point (derived from the jetty face data, no dock.js maths)
//   applyExclusions(moorings, ex) sets m.hidden from a list of exclusions (footprint inflated 0.6 m)
//
// Frames: game metres (x east, y south). Heading h in radians, 0 = north, forward = (sin h, -cos h) (the game's convention; three: rotation.y = -h).
// A box slot lies on one side of a spine: (ax, ay) is the outward unit normal, (x, y) the point on the spine edge at the box centre line, s the position
// along the pier. An alongside slot has (ax, ay) = unit axis ALONG the face, oriented so that the outward normal is (-ay, ax); (x, y) is the point on the face.
// Baked row: [row, hostId, ax, ay, [[s, x, y, gap, depth], ...]] (gap > 0: box row; gap = depth = 0: alongside row).

// ----------------------------------------------------------------------------- seeded randomness
/** 32-bit FNV-1a of a string (unsigned). Seeds are always strings like 'marina:M5-L:616': never the venue key, never a loop index. */
export function hashStr(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
/** Same generator as scenery.js (not imported there: that file pulls in three.js). */
export function mulberry32(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// ----------------------------------------------------------------------------- constants
export const FINGER_W = 0.8;        // m: a finger pontoon is about this wide
export const BOX_GAP_MIN = 3.5, BOX_GAP_MAX = 9;   // m between finger centres (the bake's filter)
export const ALONG_PITCH = 10, ALONG_CAP = 24, ALONG_MIN_EDGE = 12;
// pole berths (M1..M3 long edges, review of B1a): boats lie perpendicular to the face between mooring poles, like the combs M4 / M5 (a box slot: gap > 0)
export const POLE_PITCH = 4.5, POLE_GAP = 4.2, POLE_CAP = 130, POLE_MIN_EDGE = 30, POLE_FAIRWAY = 30, POLE_DEPTHS = [9, 7.5, 6.2];
// the unnamed marina piers (review of B2b): pole berths and alongside slots on the other pontoons that lie inside the basin, with their own caps (the named piers keep theirs)
export const EXTRA_BOX = { x0: -150, x1: 250, y0: 160, y1: 360 }, EXTRA_MIN_EDGE = 30, EXTRA_MIN_AREA = 60, EXTRA_POLE_CAP = 60, EXTRA_ALONG_CAP = 16, EXTRA_SKIP = ['A', 'C', 'D'];
export const ALONG_MAX_L = 9.0, ALONG_MAX_B = 3.2;  // largest hull an alongside slot takes
const ALONG_HALF_LEN = 4.7, ALONG_OUT0 = 0.25, ALONG_OUT1 = 3.8;   // the validated slot rectangle: +-4.7 m along, 0.25..3.8 m out from the face
const MIN_DEPTH = 1.8;              // m of water under a slot
const END_MARGIN = 0.5;             // box slot rectangle runs from the spine edge to depth - 0.5
const MOORED_FRAC_TABLE = { high: 1, med: 0.55, low: 0.28 };   // rank thresholds (spec 11); quality.js gets the column in B1b
export const MOORED_FRAC = MOORED_FRAC_TABLE;

/** Variant table (spec 7): L x B in metres. sloop: 4 sizes x 2 cover colours (variant = size * 2 + cover). */
export const VARIANTS = {
  sloop: [[6.4, 2.3], [7.6, 2.6], [8.6, 2.9], [9.4, 3.2]],
  motor: [[5.8, 2.2], [7.4, 2.7], [8.4, 2.9]],
  tender: [[4.0, 1.6]],
};
/** Cover palette weights of the sloops (boats/static.js COVER_PALETTE has the colours: navy, grey, sand, burgundy, forest, white, none = a plain hatch). Sums to 100. */
export const COVER_WEIGHTS = [30, 11, 10, 9, 9, 6, 25];
const HULLS_SAIL = [[0xf2f4f6, 30], [0xe6e2d6, 14], [0xe9dfbf, 10], [0xb9bec4, 12], [0x1f2f55, 12], [0x7a2323, 6], [0x1f4a31, 6], [0x8fb4d8, 10]];
const HULLS_MOTOR = [[0xf2f4f6, 50], [0xe9dfbf, 14], [0x1f2f55, 12], [0xa7adb3, 14], [0x1a1a1c, 2], [0x8fb4d8, 8]];

// ----------------------------------------------------------------------------- small geometry
const D2R = Math.PI / 180;
const r1 = v => Math.round(v * 10) / 10;
function pip(x, y, ring) { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
function bboxOf(ring) { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const p of ring) { if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0]; if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1]; } return { x0, y0, x1, y1 }; }
function distToRing(x, y, ring) {
  let best = 1e9;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[j], b = ring[i], dx = b[0] - a[0], dy = b[1] - a[1], l2 = dx * dx + dy * dy;
    let t = l2 ? ((x - a[0]) * dx + (y - a[1]) * dy) / l2 : 0; t = t < 0 ? 0 : t > 1 ? 1 : t;
    const d = Math.hypot(x - a[0] - t * dx, y - a[1] - t * dy); if (d < best) best = d;
  }
  return best;
}
const median = arr => arr.slice().sort((p, q) => p - q)[arr.length >> 1];

/** SAT overlap of two exclusion-shaped rectangles {x, y, hx, hy, rot} (hx along (cos rot, sin rot)). */
export function rectsIntersect(a, b) {
  const ca = Math.cos(a.rot), sa = Math.sin(a.rot), cb = Math.cos(b.rot), sb = Math.sin(b.rot);
  const dx = b.x - a.x, dy = b.y - a.y;
  const axes = [[ca, sa], [-sa, ca], [cb, sb], [-sb, cb]];
  for (const [ux, uy] of axes) {
    const ra = a.hx * Math.abs(ca * ux + sa * uy) + a.hy * Math.abs(-sa * ux + ca * uy);
    const rb = b.hx * Math.abs(cb * ux + sb * uy) + b.hy * Math.abs(-sb * ux + cb * uy);
    if (Math.abs(dx * ux + dy * uy) > ra + rb) return false;
  }
  return true;
}
function discHitsRect(d, r) {
  const c = Math.cos(r.rot), s = Math.sin(r.rot), dx = d.x - r.x, dy = d.y - r.y;
  const u = Math.abs(dx * c + dy * s), v = Math.abs(-dx * s + dy * c);
  const ex = Math.max(0, u - r.hx), ey = Math.max(0, v - r.hy);
  return ex * ex + ey * ey <= d.r * d.r;
}
/** Does a rectangle {x, y, hx, hy, rot} touch an exclusion ({type:'rect'|'disc'})? */
export function hitsExclusion(rect, ex) { return ex.type === 'disc' ? discHitsRect(ex, rect) : rectsIntersect(rect, ex); }

// ----------------------------------------------------------------------------- slot rectangles (the validated water area of a slot)
/** The rectangle a slot reserves, as {x, y, hx, hy, rot}: box = (gap - 1.0) wide, from the spine edge to depth - 0.5; alongside = 9.4 x 3.55 off the face. */
export function slotRect(s) {
  if (s.gap > 0) {
    const L = s.depth - END_MARGIN;
    return { type: 'rect', x: s.x + s.ax * L / 2, y: s.y + s.ay * L / 2, hx: L / 2, hy: (s.gap - 1.0) / 2, rot: Math.atan2(s.ay, s.ax) };
  }
  const ox = -s.ay, oy = s.ax, o = (ALONG_OUT0 + ALONG_OUT1) / 2;
  return { type: 'rect', x: s.x + ox * o, y: s.y + oy * o, hx: ALONG_HALF_LEN, hy: (ALONG_OUT1 - ALONG_OUT0) / 2, rot: Math.atan2(s.ay, s.ax) };
}
/** The hull of a mooring as a rectangle {x, y, hx, hy, rot} (hx = L / 2 along the bow). */
export function hullRect(m) { return { type: 'rect', x: m.x, y: m.y, hx: m.boat.L / 2, hy: m.boat.B / 2, rot: m.heading - Math.PI / 2 }; }

// ----------------------------------------------------------------------------- 5.1 slot derivation (bake time)
function canDerive(World) { return !!World && World.variant === 'true' && World.global && Array.isArray(World.global.piers); }

/** Spine frame of a pontoon polygon: origin o at the root centre line, d = along, n = right-hand normal (R = +n, L = -n), wid, plus the vertices in (s, v). */
function spineOf(World, venue, poly, jetty) {
  let ox, oy, h;
  if (jetty) { ox = jetty.x; oy = jetty.y; h = jetty.hdg * D2R; } else {
    let cx = 0, cy = 0; for (const p of poly) { cx += p[0]; cy += p[1]; } cx /= poly.length; cy /= poly.length;
    let sxx = 0, syy = 0, sxy = 0; for (const p of poly) { const x = p[0] - cx, y = p[1] - cy; sxx += x * x; syy += y * y; sxy += x * y; }
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy); let dx = Math.cos(th), dy = Math.sin(th);
    let smin = 1e9, smax = -1e9; for (const p of poly) { const s = (p[0] - cx) * dx + (p[1] - cy) * dy; if (s < smin) smin = s; if (s > smax) smax = s; }
    // the root is the end whose continuation reaches land first (a pontoon starts at the quay); no land either way: the end with the smaller y
    const reach = (sx, sy, ux, uy) => { for (let k = 2; k <= 60; k += 2) if (World.isLand(venue, sx + ux * k, sy + uy * k)) return k; return 1e9; };
    const kA = reach(cx + dx * smin, cy + dy * smin, -dx, -dy), kB = reach(cx + dx * smax, cy + dy * smax, dx, dy);
    if (kB < kA || (kA === kB && dy > 0)) { dx = -dx; dy = -dy; smin = -smax; }
    ox = cx + dx * smin; oy = cy + dy * smin; h = Math.atan2(dx, -dy);
  }
  const d = [Math.sin(h), -Math.cos(h)], n = [Math.cos(h), Math.sin(h)];
  const sv = poly.map(p => ({ s: (p[0] - ox) * d[0] + (p[1] - oy) * d[1], v: (p[0] - ox) * n[0] + (p[1] - oy) * n[1] }));
  const near = sv.filter(q => Math.abs(q.v) < 2.1), left = near.map(q => q.v).filter(v => v < 0), right = near.map(q => q.v).filter(v => v >= 0);
  if (!left.length || !right.length) return null;
  const v0 = median(left), v1 = median(right), cv = (v0 + v1) / 2;
  for (const q of sv) q.v -= cv;
  return { ox: ox + n[0] * cv, oy: oy + n[1] * cv, d, n, wid: v1 - v0, sv };
}

function boxRows(World, venue, id, poly, jetty, G, bbs) {
  const sp = spineOf(World, venue, poly, jetty); if (!sp) return [];
  const rows = [];
  for (const sg of [-1, 1]) {
    const fv = sp.sv.map(q => ({ s: q.s, v: q.v * sg })).filter(q => q.v > sp.wid / 2 + 2.5).sort((a, b) => a.s - b.s);
    const fingers = [];
    for (const q of fv) { const f = fingers[fingers.length - 1]; if (f && q.s - f.s1 < 1.2) { f.s1 = q.s; f.n++; f.vmax = Math.max(f.vmax, q.v); f.sum += q.s; } else fingers.push({ s0: q.s, s1: q.s, n: 1, vmax: q.v, sum: q.s }); }
    if (fingers.length < 3) continue;
    const fc = fingers.map(f => (f.s0 + f.s1) / 2);
    const fingerLen = median(fingers.map(f => f.vmax)) - sp.wid / 2, depth = fingerLen + 1.0;
    const nx = sp.n[0] * sg, ny = sp.n[1] * sg, row = id + '-' + (sg > 0 ? 'R' : 'L'), out = [];
    for (let i = 0; i + 1 < fc.length; i++) {
      const pitch = fc[i + 1] - fc[i]; if (pitch < BOX_GAP_MIN || pitch > BOX_GAP_MAX) continue;
      const s = (fc[i] + fc[i + 1]) / 2, gap = pitch - FINGER_W;
      const x = sp.ox + sp.d[0] * s + nx * sp.wid / 2, y = sp.oy + sp.d[1] * s + ny * sp.wid / 2;
      const slot = { x, y, ax: nx, ay: ny, gap, depth };
      if (!rectClear(World, venue, slotRect(slot), G, bbs, id)) continue;
      // the mouth must not run into another pontoon system (a box whose mouth is within 3 m of another pier is dropped)
      const mx = x + nx * depth, my = y + ny * depth;
      let bad = false;
      for (let k = 0; k < G.piers.length && !bad; k++) {
        const q = G.piers[k]; if (q.id === id) continue;
        const b = bbs[k]; if (mx < b.x0 - 3 || mx > b.x1 + 3 || my < b.y0 - 3 || my > b.y1 + 3) continue;
        if (pip(mx, my, q) || distToRing(mx, my, q) < 3) bad = true;
      }
      if (bad) continue;
      out.push([r1(s), r1(x), r1(y), r1(gap), r1(depth)]);
    }
    if (out.length) rows.push([row, id, +nx.toFixed(4), +ny.toFixed(4), out]);
  }
  return rows;
}

/** The nine sample points of a rectangle (corners, edge midpoints, centre) are water, >= 1.8 m deep and in no pier polygon (the host's own polygon is not tested along the inboard edge, where the finger roots widen). */
function rectClear(World, venue, r, G, bbs, host) {
  const c = Math.cos(r.rot), s = Math.sin(r.rot);
  for (let iu = -1; iu <= 1; iu++) for (let iv = -1; iv <= 1; iv++) {
    const u = iu * r.hx, v = iv * r.hy, x = r.x + u * c - v * s, y = r.y + u * s + v * c;
    if (World.isLand(venue, x, y) || World.depthAt(venue, x, y) < MIN_DEPTH) return false;
    for (let k = 0; k < G.piers.length; k++) { const b = bbs[k]; if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1 && pip(x, y, G.piers[k]) && !(iu === -1 && G.piers[k].id === host)) return false; }
  }
  return true;
}

const COMPASS = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];   // game y is south
/** Outward-facing edges of a polygon with open water outside: [{ i, base, len, ux, uy, nx, ny }] (base = perimeter position of the edge start). */
function waterEdges(World, venue, poly, minLen) {
  const out = []; let perim = 0; const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy), base = perim; perim += len;
    if (len < minLen) continue;
    const ux = dx / len, uy = dy / len, ox = uy, oy = -ux, mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    let nx, ny;
    if (pip(mx - ox * 0.5, my - oy * 0.5, poly) && !pip(mx + ox * 1.0, my + oy * 1.0, poly)) { nx = ox; ny = oy; }
    else if (pip(mx + ox * 0.5, my + oy * 0.5, poly) && !pip(mx - ox * 1.0, my - oy * 1.0, poly)) { nx = -ox; ny = -oy; }
    else continue;
    if (World.isLand(venue, mx + nx * 1.5, my + ny * 1.5) || World.isLand(venue, mx + nx * 3, my + ny * 3)) continue;
    out.push({ i, base, len, a, ux, uy, nx, ny });
  }
  return out;
}
const compassOf = (nx, ny) => COMPASS[((Math.round(Math.atan2(ny, nx) / (Math.PI / 4)) % 8) + 8) % 8];

/** Pole berth candidates of one pier: every long water edge, one box slot per POLE_PITCH, depth 9 (then 7.5, 6.2 where it is shallower or crowded). */
function poleRows(World, venue, id, poly, G, bbs) {
  const cand = [];
  for (const e of waterEdges(World, venue, poly, POLE_MIN_EDGE)) {
    const cnt = Math.floor((e.len - 1.0) / POLE_PITCH), start = (e.len - cnt * POLE_PITCH) / 2 + POLE_PITCH / 2, comp = compassOf(e.nx, e.ny);
    for (let k = 0; k < cnt; k++) {
      const t = start + k * POLE_PITCH, x = r1(e.a[0] + e.ux * t), y = r1(e.a[1] + e.uy * t), ax = +e.nx.toFixed(4), ay = +e.ny.toFixed(4);
      for (const depth of POLE_DEPTHS) {
        const slot = { x, y, ax, ay, gap: r1(POLE_GAP), depth };
        if (rectClear(World, venue, slotRect(slot), G, bbs, id)) { cand.push({ s: e.base + t, x, y, ax, ay, gap: slot.gap, depth, comp, edge: e.i, host: id }); break; }
      }
    }
  }
  return cand;
}

function alongsideRows(World, venue, id, poly, G, bbs) {
  const cand = [];   // [s, x, y, ax, ay, row]
  let perim = 0;
  const n = poly.length;
  for (let i = 0; i < n; i++) {
    const a = poly[i], b = poly[(i + 1) % n], dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy);
    const base = perim; perim += len;
    if (len < ALONG_MIN_EDGE || len >= POLE_MIN_EDGE) continue;   // long edges carry pole berths
    const ux = dx / len, uy = dy / len, ox = uy, oy = -ux;   // candidate outward normal
    const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2;
    let out;
    if (pip(mx - ox * 0.5, my - oy * 0.5, poly) && !pip(mx + ox * 1.0, my + oy * 1.0, poly)) out = [ox, oy];
    else if (pip(mx + ox * 0.5, my + oy * 0.5, poly) && !pip(mx - ox * 1.0, my - oy * 1.0, poly)) out = [-ox, -oy];
    else continue;
    if (World.isLand(venue, mx + out[0] * 1.5, my + out[1] * 1.5) || World.isLand(venue, mx + out[0] * 3, my + out[1] * 3)) continue;   // water on the outer side within 3 m
    const ax = out[1], ay = -out[0];   // outward = (-ay, ax)
    const cnt = Math.floor((len - 1.0) / ALONG_PITCH), start = (len - cnt * ALONG_PITCH) / 2 + ALONG_PITCH / 2;
    const comp = COMPASS[((Math.round(Math.atan2(out[1], out[0]) / (Math.PI / 4)) % 8) + 8) % 8];
    for (let k = 0; k < cnt; k++) {
      const t = start + k * ALONG_PITCH, x = a[0] + ux * t, y = a[1] + uy * t;
      cand.push({ s: base + t, x, y, ax, ay, comp, edge: i });
    }
  }
  return cand.filter(c => {
    const slot = { x: r1(c.x), y: r1(c.y), ax: +c.ax.toFixed(4), ay: +c.ay.toFixed(4), gap: 0, depth: 0 };
    return rectClear(World, venue, slotRect(slot), G, bbs, id);
  });
}

const polyArea = ring => { let a = 0; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) a += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]); return Math.abs(a) / 2; };
/** The unnamed pontoons of the basin (not M1..M5, not the club / dock jetties): inside EXTRA_BOX, at least 60 m2 and one edge of 30 m, in id order. */
export function extraPiers(G) {
  const out = [];
  for (const p of G.piers) {
    if (/^M[1-5]$/.test(p.id) || EXTRA_SKIP.includes(p.id) || (G.jetties || []).some(j => j.id === p.id)) continue;
    const b = bboxOf(p); if (b.x0 < EXTRA_BOX.x0 || b.x1 > EXTRA_BOX.x1 || b.y0 < EXTRA_BOX.y0 || b.y1 > EXTRA_BOX.y1) continue;
    if (polyArea(p) < EXTRA_MIN_AREA) continue;
    let longest = 0; for (let i = 0, j = p.length - 1; i < p.length; j = i++) longest = Math.max(longest, Math.hypot(p[i][0] - p[j][0], p[i][1] - p[j][1]));
    if (longest < EXTRA_MIN_EDGE) continue;   // a pole berth row needs a long edge
    out.push(p);
  }
  return out;
}
const evenPick = (list, cap) => { if (list.length <= cap) return list; const out = []; for (let i = 0; i < cap; i++) out.push(list[Math.floor((i + 0.5) * list.length / cap)]); return out; };

/**
 * Derive every marina slot of the true world. Returns the baked rows ([row, hostId, ax, ay, [[s, x, y, gap, depth], ...]]), M1..M5 in id order,
 * box rows first per pier. Off (returns []) unless World.variant === 'true'. Deterministic: same world, same bytes.
 */
export function deriveSlots(World) {
  if (!canDerive(World)) return [];
  const G = World.global, venue = World.get(World.ids[0]);
  const bbs = G.piers.map(bboxOf);
  const rows = [];
  const byId = id => G.piers.find(p => p.id === id);
  const jet = id => (G.jetties || []).find(j => j.id === id);
  // box slots: M4, M5
  for (const id of ['M4', 'M5']) { const p = byId(id); if (p) rows.push(...boxRows(World, venue, id, p, jet(id), G, bbs)); }
  const fixed = rows.flatMap(r => r[4].map(q => slotRect({ x: q[1], y: q[2], ax: r[2], ay: r[3], gap: q[3], depth: q[4] })));   // M4 / M5 box rectangles
  const used = new Map(), groups = new Map();
  const add = (c, withGap) => {
    const key = c.host + '-' + c.comp + '#' + c.edge + (withGap ? 'p' : 'a');
    if (!groups.has(key)) groups.set(key, { host: c.host, comp: c.comp, ax: c.ax, ay: c.ay, list: [] });
    groups.get(key).list.push([r1(c.s), r1(c.x), r1(c.y), withGap ? c.gap : 0, withGap ? c.depth : 0]);
  };
  // pole berths: M1..M3 long edges (boxes perpendicular to the face). No overlap with a kept rectangle; facing rows of different piers keep POLE_FAIRWAY m between the mouths
  const poles = [];
  for (const id of ['M1', 'M2', 'M3']) { const p = byId(id); if (p) poles.push(...poleRows(World, venue, id, p, G, bbs)); }
  const keptRects = fixed.slice(), keptPoles = [];
  for (const c of poles) {
    const rc = slotRect(c);
    if (keptRects.some(k => rectsIntersect(rc, k))) continue;
    const mx = c.x + c.ax * c.depth, my = c.y + c.ay * c.depth;
    if (keptPoles.some(k => k.host !== c.host && k.ax * c.ax + k.ay * c.ay < -0.7 && Math.hypot(k.x + k.ax * k.depth - mx, k.y + k.ay * k.depth - my) < POLE_FAIRWAY)) continue;
    keptRects.push(rc); keptPoles.push(c);
  }
  let polePick = keptPoles;
  if (keptPoles.length > POLE_CAP) { polePick = []; for (let i = 0; i < POLE_CAP; i++) polePick.push(keptPoles[Math.floor((i + 0.5) * keptPoles.length / POLE_CAP)]); }
  for (const c of polePick) add(c, true);
  // the unnamed piers of the basin: the same pole berth rules (no overlap with a kept rectangle, a fairway between facing rows of different piers), their own cap
  const extra = extraPiers(G), xPoles = [];
  for (const p of extra) {
    for (const c of poleRows(World, venue, p.id, p, G, bbs)) {
      const rc = slotRect(c);
      if (keptRects.some(k => rectsIntersect(rc, k))) continue;
      const mx = c.x + c.ax * c.depth, my = c.y + c.ay * c.depth;
      if (keptPoles.some(k => k.host !== c.host && k.ax * c.ax + k.ay * c.ay < -0.7 && Math.hypot(k.x + k.ax * k.depth - mx, k.y + k.ay * k.depth - my) < POLE_FAIRWAY)) continue;
      keptRects.push(rc); keptPoles.push(c); xPoles.push(c);
    }
  }
  for (const c of evenPick(xPoles, EXTRA_POLE_CAP)) add(c, true);
  // alongside slots: the short knee / end edges of M1..M3, capped at 24 in total, thinned evenly
  const all = [];
  for (const id of ['M1', 'M2', 'M3']) { const p = byId(id); if (p) for (const c of alongsideRows(World, venue, id, p, G, bbs)) { c.host = id; all.push(c); } }
  const kept = [];
  for (const c of all) {
    const slot = { x: r1(c.x), y: r1(c.y), ax: +c.ax.toFixed(4), ay: +c.ay.toFixed(4), gap: 0, depth: 0 }, rc = slotRect(slot);
    if (keptRects.every(k => !rectsIntersect(rc, k)) && kept.every(k => !rectsIntersect(rc, k.rect))) { c.rect = rc; kept.push(c); }
  }
  let pick = kept;
  if (kept.length > ALONG_CAP) { pick = []; for (let i = 0; i < ALONG_CAP; i++) pick.push(kept[Math.floor((i + 0.5) * kept.length / ALONG_CAP)]); }
  for (const c of pick) add(c, false);
  const xAlong = [];
  for (const p of extra) for (const c of alongsideRows(World, venue, p.id, p, G, bbs)) {
    c.host = p.id; const slot = { x: r1(c.x), y: r1(c.y), ax: +c.ax.toFixed(4), ay: +c.ay.toFixed(4), gap: 0, depth: 0 }, rc = slotRect(slot);
    if (keptRects.every(k => !rectsIntersect(rc, k)) && kept.every(k => !rectsIntersect(rc, k.rect)) && xAlong.every(k => !rectsIntersect(rc, k.rect))) { c.rect = rc; xAlong.push(c); }
  }
  for (const c of evenPick(xAlong, EXTRA_ALONG_CAP)) add(c, false);
  for (const g of groups.values()) {
    const base = g.host + '-' + g.comp, k = (used.get(base) || 0) + 1; used.set(base, k);
    rows.push([k === 1 ? base : base + k, g.host, +g.ax.toFixed(4), +g.ay.toFixed(4), g.list]);
  }
  return rows;
}

// ----------------------------------------------------------------------------- baked data -> Slot records
/** Slot records (spec 4) from the baked rows. Order: rows as baked, then ascending s (`i` = index in the row). */
export function slotsFromBaked(rows) {
  const out = [];
  for (const r of rows || []) {
    const [row, hostId, ax, ay, list] = r;
    list.forEach((q, i) => out.push({ id: row + ':' + i, kind: q[3] > 0 ? 'box' : 'alongside', row, i, x: q[1], y: q[2], ax, ay, gap: q[3], depth: q[4], s: q[0], hostId }));
  }
  return out;
}

// ----------------------------------------------------------------------------- 5.2 placement
function wpick(table, r) { let sum = 0; for (const t of table) sum += t[1]; let x = r * sum; for (const t of table) { x -= t[1]; if (x < 0) return t[0]; } return table[table.length - 1][0]; }
const hash01 = s => mulberry32(hashStr(s))();

/** The moored fraction (rank threshold) of a preset: a number, a name ('high' | 'med' | 'low'), {frac} or {boats: {moored: {frac}}}; undefined/null = everything. */
export function mooredFrac(preset) {
  if (preset == null) return 1;
  if (typeof preset === 'number') return preset;
  if (typeof preset === 'string') return MOORED_FRAC_TABLE[preset] != null ? MOORED_FRAC_TABLE[preset] : 1;
  if (typeof preset.frac === 'number') return preset.frac;
  if (preset.boats && preset.boats.moored && typeof preset.boats.moored.frac === 'number') return preset.boats.moored.frac;
  if (preset.moored && typeof preset.moored.frac === 'number') return preset.moored.frac;
  return 1;
}

/** Seed key of a slot: 'marina:<row>:<round(s*10)>' (never the venue, never the loop index). */
export const slotSeed = slot => 'marina:' + slot.row + ':' + Math.round(slot.s * 10);

/** Place one slot's boat (or null for an empty slot). All random draws are taken up front in a fixed order, so no branch shifts a later draw. */
function placeOne(slot) {
  const seed = slotSeed(slot), R = mulberry32(hashStr(seed));
  const rOcc = R(), rKind = R(), rVar = R(), rL = R(), rB = R(), rLat = R(), rSide = R(), rOver = R(), rBow = R(), rSlack = R(), rHull = R(), rPhase = R(), rPeriod = R(), rCover = R();   // rCover last: it never moves an older draw
  const rank = hash01('rank5:' + seed);   // salt picked (rank1 for the 199 slots of B1a, rank5 since the basin piers) so that the med / low fractions land within +-3 of frac * high on the committed map (an independent hash: binomial noise is ~4 boats)
  const box = slot.gap > 0;
  if (rOcc >= (box ? 0.82 : 0.7)) return null;
  let kind;
  if (box) kind = rKind < 0.62 ? 'sloop' : rKind < 0.97 ? 'motor' : 'tender'; else kind = rKind < 0.7 ? 'motor' : 'sloop';
  const maxL = box ? slot.depth - 0.55 : ALONG_MAX_L, maxB = box ? slot.gap - 1.4 : ALONG_MAX_B;
  // variant: seeded size; if it does not fit fall to the next smaller one of the kind, then to the tender, else the slot stays empty
  const fits = v => v[0] <= maxL && v[1] <= maxB;
  const sizes = VARIANTS[kind];
  let si = Math.min(sizes.length - 1, Math.floor(rVar * sizes.length));
  while (si >= 0 && !fits(sizes[si])) si--;
  if (si < 0) { kind = 'tender'; si = 0; if (!fits(VARIANTS.tender[0])) return null; }
  const base = VARIANTS[kind][si];
  let L = Math.min(base[0] * (0.94 + 0.12 * rL), maxL), B = Math.min(base[1] * (0.96 + 0.08 * rB), maxB);
  L = Math.round(L * 100) / 100; B = Math.round(B * 100) / 100;
  const variant = kind === 'sloop' ? si * 2 + (rHull < 0.5 ? 0 : 1) : si;   // sloops: size * 2 + cover colour
  const hull = wpick(kind === 'motor' ? HULLS_MOTOR : HULLS_SAIL, (rHull * 7.31) % 1);
  const cover = kind === 'sloop' ? variant & 1 : -1;
  const bowP = kind === 'sloop' ? 0.55 : kind === 'motor' ? 0.35 : 0.5;
  const slack = (rSlack * 2 - 1) * 1.5 * D2R;
  let x, y, heading, bowIn = false, side = 0;
  if (box) {
    bowIn = rBow < bowP;
    const sgn = rSide < 0.5 ? -1 : 1; side = sgn * (0.5 + 0.5 * rLat);
    const limit = slot.depth - 0.55;   // inside the validated rectangle (depth - 0.5): never past the finger tips + 0.45 m
    const e = Math.max(0, Math.min(0.1 + 0.4 * rOver, limit - L));   // inboard end, metres from the spine edge
    const latMax = Math.max(0, slot.gap / 2 - B / 2 - 0.5 - 0.13);   // stay inside the validated rectangle even with the line slack
    const lat = side * latMax, pxv = -slot.ay, pyv = slot.ax;
    x = slot.x + slot.ax * (e + L / 2) + pxv * lat; y = slot.y + slot.ay * (e + L / 2) + pyv * lat;
    const dx = bowIn ? -slot.ax : slot.ax, dy = bowIn ? -slot.ay : slot.ay;
    heading = Math.atan2(dx, -dy) + slack;
  } else {
    side = (rSide < 0.5 ? -1 : 1) * rLat;
    const ox = -slot.ay, oy = slot.ax, off = 0.4 + B / 2;
    const along = (rOver * 2 - 1) * Math.max(0, ALONG_HALF_LEN - L / 2 - 0.15 - B / 2 * Math.sin(Math.abs(slack)) - 0.1);
    x = slot.x + ox * off + slot.ax * along; y = slot.y + oy * off + slot.ay * along;
    const fw = rBow < 0.5 ? 1 : -1;
    heading = Math.atan2(slot.ax * fw, -slot.ay * fw) + slack;
    bowIn = false;
  }
  let cov = -1; if (kind === 'sloop') { let x = rCover * 100; cov = COVER_WEIGHTS.length - 1; for (let i = 0; i < COVER_WEIGHTS.length; i++) { x -= COVER_WEIGHTS[i]; if (x < 0) { cov = i; break; } } }
  const boat = { kind, variant, L, B, hull, cover, cov, bowIn, side };
  return { slot, boat, x, y, heading, rank, phase: rPhase * Math.PI * 2, period: 3 + 3 * rPeriod, hidden: false };
}

/**
 * Moorings of a slot list. Every boat depends only on its own slot (row + round(s * 10)); `preset` thins by rank (kept when rank < frac) and never moves a boat.
 * Rank is a second, independent hash in 0..1.
 */
export function placeMoorings(slots, preset) {
  const frac = mooredFrac(preset), out = [];
  for (const slot of slots || []) { const m = placeOne(slot); if (m && m.rank < frac) out.push(m); }
  return out;
}

// ----------------------------------------------------------------------------- 5.3 static exclusions (dock family)
const BEAM = { opti: 1.13, zest: 1.42, rib: 2.1, hboat: 2.18 };   // beam of the boat the activity gives the player (m)
const BEAM_DEFAULT = 2.2;
const NEAR_HALF = 6, FAR_R = 7, STAGE_R = 20, CORRIDOR_LEN = 40, BUOY_R = 14, MOUTH_R = 12, M5L_S = 61.6, M5L_HALF = 15, M5L_FAIRWAY = 45;

function anchorOf(World, name) { try { return World.hasAnchor && !World.hasAnchor('pier', name) ? null : World.anchor('pier', name); } catch (e) { return null; } }

/** Stage points of every dockPlan activity, from the jetty face data: [{ id, kind, x, y, nx, ny, beam }] (nx, ny = outward unit normal; buoy stages use (0, 0)). */
export function dockStagePoints(World) {
  if (!canDerive(World)) return [];
  const G = World.global, plans = anchorOf(World, 'dockPlan') || {}, buoys = anchorOf(World, 'mooringBuoys') || [], out = [];
  for (const id of Object.keys(plans).sort()) {
    const beam = BEAM[id.split('.')[1]] || BEAM_DEFAULT;
    for (const st of plans[id].stages || []) {
      if (st.at && st.at.face) {
        const [jid, sd] = st.at.face.split('-'), j = (G.jetties || []).find(q => q.id === jid); if (!j) continue;
        const h = j.hdg * D2R, d = [Math.sin(h), -Math.cos(h)], n = [Math.cos(h), Math.sin(h)], sg = sd === 'R' ? 1 : -1;
        out.push({ id, kind: st.kind, x: j.x + d[0] * st.at.s + n[0] * sg * j.wid / 2, y: j.y + d[1] * st.at.s + n[1] * sg * j.wid / 2, nx: n[0] * sg, ny: n[1] * sg, beam, gate: st.gate || null, face: st.at.face, s: st.at.s });
      } else if (st.buoy && buoys[st.buoy.i]) out.push({ id, kind: st.kind, x: buoys[st.buoy.i].x, y: buoys[st.buoy.i].y, nx: 0, ny: 0, beam, gate: null });
      else if (st.kind === 'slip' && G.slip) out.push({ id, kind: st.kind, x: G.slip.x, y: G.slip.y, nx: 0, ny: 0, beam, gate: null });
    }
  }
  return out;
}

/**
 * World-data exclusions for a family (spec 5.3, static layer): only for 'dock' on the true world, otherwise []. Hide every marina or club mooring within
 * 20 m + beam of each buoy / slip stage point and, at a face stage, in the near-side block of 20 m out x 6 m + beam each side (review: the far face keeps its boats beyond a 7 m + beam disc), the 40 m approach corridor (2 * beam + 4 wide) along the face normal, the M5-L fairway rows with |s - 61.6| <= 15
 * (out to 45 m), a 14 m disc at each mooring buoy and a 12 m disc at the leave gates / stern and box mouths. No dock.js maths.
 */
export function staticExclusions(family, World) {
  if (family !== 'dock' || !canDerive(World)) return [];
  const G = World.global, ex = [], pts = dockStagePoints(World);
  for (const p of pts) {
    if (p.nx || p.ny) {
      // a face stage: the near side keeps a 20 m x (2 * (6 m + beam)) block out from the face (the target box and about one box each side), the far face only a small disc
      ex.push({ type: 'rect', x: r1(p.x + p.nx * STAGE_R / 2), y: r1(p.y + p.ny * STAGE_R / 2), hx: STAGE_R / 2, hy: NEAR_HALF + p.beam, rot: Math.atan2(p.ny, p.nx) });
      ex.push({ type: 'disc', x: r1(p.x), y: r1(p.y), r: FAR_R + p.beam });
    } else ex.push({ type: 'disc', x: r1(p.x), y: r1(p.y), r: STAGE_R + p.beam });
    if (p.nx || p.ny) {
      ex.push({ type: 'rect', x: r1(p.x + p.nx * CORRIDOR_LEN / 2), y: r1(p.y + p.ny * CORRIDOR_LEN / 2), hx: CORRIDOR_LEN / 2, hy: p.beam + 2, rot: Math.atan2(p.ny, p.nx) });
      if (p.kind === 'leave' || p.kind === 'stern' || p.kind === 'box') {
        const reach = p.gate ? Math.max(p.gate.u || 0, p.gate.v || 0) : 0;   // gate offsets are not documented here: the mouth disc sits that far out along the normal
        ex.push({ type: 'disc', x: r1(p.x + p.nx * reach), y: r1(p.y + p.ny * reach), r: MOUTH_R });
      }
    }
  }
  const buoys = anchorOf(World, 'mooringBuoys') || [];
  for (const b of buoys) ex.push({ type: 'disc', x: b.x, y: b.y, r: BUOY_R });
  const m5 = (G.jetties || []).find(j => j.id === 'M5');
  if (m5 && m5.box) {
    const h = m5.hdg * D2R, d = [Math.sin(h), -Math.cos(h)], n = [Math.cos(h), Math.sin(h)], sg = m5.box.side === 'R' ? 1 : -1;
    const cx = m5.x + d[0] * M5L_S + n[0] * sg * (m5.wid / 2 + M5L_FAIRWAY / 2), cy = m5.y + d[1] * M5L_S + n[1] * sg * (m5.wid / 2 + M5L_FAIRWAY / 2);
    ex.push({ type: 'rect', x: r1(cx), y: r1(cy), hx: M5L_HALF, hy: M5L_FAIRWAY / 2, rot: Math.atan2(d[1], d[0]) });
  }
  return ex;
}

/** Is the mooring's footprint (inflated by 0.6 m) inside any exclusion? */
export function hiddenByExclusions(m, exclusions) {
  const r = hullRect(m); r.hx += 0.6; r.hy += 0.6;
  for (const e of exclusions) if (hitsExclusion(r, e)) return true;
  return false;
}
/** Sets `hidden` on every mooring from the exclusion list (never persisted); returns the number hidden. */
export function applyExclusions(moorings, exclusions) {
  let n = 0;
  for (const m of moorings) { m.hidden = hiddenByExclusions(m, exclusions); if (m.hidden) n++; }
  return n;
}
