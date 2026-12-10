// KØS SEJL 3D - boatpolicy.js
// Boat scenery policy (design spec 2026-12-09-view3d-boat-scenery-design.md, 5.3 runtime layer, 8.4, 9). Pure ESM: no three.js, no DOM, no Math.random / Date / performance.
//   policyFor(feed, preset, out?)           the per-family table 9.1 merged with feed.scenery (9.3) -> Policy (reuses `out` when given: no allocation)
//   createKeepClear() / collectKeepClear(feed, out, cx?, cy?)   the 2 Hz keep-clear discs of 9.2 into a preallocated array of 96 (out.n = count)
//   trafficBlocked(policy, feed, x, y)      the race rule: course box + 250 m, 300 m of the start line, 120 m of any boat
//   hideStatics(statics, feed, discs, out)  the 2 Hz runtime hide test of 5.3 / 8.4 for every static boat (marina, club afloat, buoy boats)
// Steady state allocates nothing: scratch pools are module level and fixed size.

import { PRESETS } from './quality.js';

export const FAMILIES = ['sail', 'race', 'live', 'school', 'rowschool', 'dock', 'rib', 'nav', 'soslag', 'halloween'];
export const MAX_DISCS = 96;
const POOL = 1024;                       // candidate discs gathered before the nearest 96 are kept
export const R_ME = 70, R_ME_RACE = 110, R_BOAT = 45, R_MARK = 70, R_LINE = 90, R_ITEM = 60, ZONE_PAD = 40, MAP_K = 1.3;
export const RACE_BOX_PAD = 250, RACE_START_R = 300, RACE_BOAT_R = 120, BOX_DISCS_MAX = 24;
export const GUARD_PAD = 2, HYST = 1, FOOT_PAD = 0.6;   // player guard 0.5 L + 0.5 playerL + 2 m; un-hide only 1 m beyond; static footprints are inflated by 0.6 m (as hiddenByExclusions)

// anchor discs of the RIB mission (js/core/world.js anchors rib.home / rib.jettyRoot), game metres: a static boat never rests on them
export const ANCHORS = [{ x: -84, y: -8, r: 13 }, { x: -31, y: 45, r: 13 }];

// ----------------------------------------------------------------------------- 9.1 the table
// moored (marina) | club: park | slip (ramp + afloat) | jetties (jetty C RIBs) | buoys (buoy boats) | traffic
const T = (moored, park, slip, jetties, buoys, traffic) => ({ moored, park, slip, jetties, buoys, traffic });
export const TABLE = {
  sail: T(true, true, true, true, true, true),
  race: T(true, true, true, true, true, true),      // traffic only outside the course (policy.keep)
  live: T(true, true, true, true, true, false),
  school: T(true, true, true, true, true, false),
  rowschool: T(true, true, false, true, false, false),
  dock: T(true, true, false, false, false, false),  // plus the static dock exclusions of moorings.staticExclusions('dock', World)
  rib: T(true, true, true, false, true, true),
  nav: T(true, true, true, true, true, false),
  soslag: T(true, true, true, true, true, false),
  halloween: T(true, true, true, true, true, false),
};
const EMPTY = [];

function presetOf(preset) { return typeof preset === 'string' ? (PRESETS[preset] || PRESETS.low) : (preset || PRESETS.high); }
function ovBool(v, d) { return typeof v === 'boolean' ? v : d; }

/** Builds a fresh Policy object (use once, then pass it back as `out`). */
export function createPolicy() {
  return { family: 'sail', moored: true, club: { park: true, slip: true, jetties: true, buoys: true }, traffic: false, exclude: EMPTY, clear: null,
    keep: { on: false, x0: 0, y0: 0, x1: 0, y1: 0, ax: 0, ay: 0, bx: 0, by: 0, startR: RACE_START_R, boatR: RACE_BOAT_R } };
}

/**
 * The scenery policy of a feed under a preset (id or object). `traffic` is false (off) or the agent cap (a number > 0). Reads feed.family (absent = sail; an unknown
 * string = sail) and feed.scenery = { moored?, traffic?: bool|number, club?: { park?, slip?, jetties?, buoys? } } (9.3). Race: fills policy.keep from feed.course.
 * `exclude` stays the empty list here; the part sets it from moorings.staticExclusions(policy.family, World) (dock only). Allocation-free when `out` is given.
 */
export function policyFor(feed, preset, out) {
  const P = presetOf(preset), B = P.boats || PRESETS.high.boats, o = out || createPolicy();
  const fam = feed && TABLE[feed.family] ? feed.family : 'sail', t = TABLE[fam], ov = feed && feed.scenery;
  o.family = fam;
  const frac = B.moored.frac;
  o.moored = frac > 0 && ovBool(ov && ov.moored, t.moored);
  const c = ov && ov.club, k = o.club;
  k.park = ovBool(c && c.park, t.park); k.slip = ovBool(c && c.slip, t.slip); k.jetties = ovBool(c && c.jetties, t.jetties); k.buoys = ovBool(c && c.buoys, t.buoys);
  const cap = B.agents.max;
  let tr = t.traffic ? cap : false;
  if (ov && ov.traffic !== undefined) tr = ov.traffic === true ? cap : typeof ov.traffic === 'number' ? (ov.traffic > 0 ? Math.min(cap, ov.traffic) : false) : false;
  o.traffic = cap > 0 ? tr : false;
  o.exclude = EMPTY; o.clear = null;
  const kp = o.keep; kp.on = false;
  if (fam === 'race' && feed.course) boxOf(feed.course, kp);
  return o;
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let u = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0; u = u < 0 ? 0 : u > 1 ? 1 : u;
  return Math.hypot(px - (ax + u * dx), py - (ay + u * dy));
}

/** Race rule (9.1): may NOT place / keep a scenery boat at (x, y)? Inside the course box + 250 m, within 300 m of the start line or 120 m of any feed boat. Other families: false. */
export function trafficBlocked(policy, feed, x, y) {
  const kp = policy.keep;
  if (kp.on) {
    if (x >= kp.x0 && x <= kp.x1 && y >= kp.y0 && y <= kp.y1) return true;
    if (segDist(x, y, kp.ax, kp.ay, kp.bx, kp.by) < kp.startR) return true;
  }
  if (policy.family === 'race' && feed && feed.boats) { const bs = feed.boats; for (let i = 0; i < bs.length; i++) { const b = bs[i]; if (Math.hypot(x - b.x, y - b.y) < kp.boatR) return true; } }
  return false;
}

// ----------------------------------------------------------------------------- 9.2 keep-clear collector
const CX = new Float64Array(POOL), CY = new Float64Array(POOL), CR = new Float64Array(POOL), CT = new Uint8Array(POOL), KEY = new Float64Array(POOL), SEL = new Float64Array(POOL);
let nc = 0;
function add(x, y, r, t) { if (nc < POOL && x === x && y === y) { CX[nc] = x; CY[nc] = y; CR[nc] = r; CT[nc] = t; nc++; } }

/** The preallocated discs: an array of 96 {x, y, r, t} plus `n` (the live count). t = 1: traffic only (the player's and other boats' discs, the race box): statics ignore them (their own footprint / guard tests cover that). */
export function createKeepClear() { const a = []; for (let i = 0; i < MAX_DISCS; i++) a.push({ x: 0, y: 0, r: 0, t: 0 }); a.n = 0; return a; }

function polyR(pts) {   // circumscribed circle of a polygon (bbox centre): returns radius, centre in _px / _py
  let x0 = 1e18, y0 = 1e18, x1 = -1e18, y1 = -1e18;
  for (let i = 0; i < pts.length; i++) { const p = pts[i]; if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y; }
  _px = (x0 + x1) / 2; _py = (y0 + y1) / 2; let r = 0;
  for (let i = 0; i < pts.length; i++) { const d = Math.hypot(pts[i].x - _px, pts[i].y - _py); if (d > r) r = d; }
  return r;
}
let _px = 0, _py = 0;

function addLine(a, b, r) { if (a && b) { add(a.x, a.y, r, 0); add(b.x, b.y, r, 0); add((a.x + b.x) / 2, (a.y + b.y) / 2, r, 0); } }

function addLayer(l) {
  const list = l && l.list; if (!list || !list.length) return;
  const ty = l.type;
  for (let i = 0; i < list.length; i++) {
    const e = list[i]; if (!e) continue;
    if (ty === 'marks') add(e.x, e.y, R_MARK, 0);
    else if (ty === 'lines') { if (e.pts && e.pts.length) { const n = e.pts.length; add(e.pts[0].x, e.pts[0].y, R_LINE, 0); add(e.pts[n - 1].x, e.pts[n - 1].y, R_LINE, 0); add(e.pts[n >> 1].x, e.pts[n >> 1].y, R_LINE, 0); } else addLine(e.a, e.b, R_LINE); }
    else if (ty === 'zones') {
      if (e.type === 'poly' && e.pts && e.pts.length) { const r = polyR(e.pts); add(_px, _py, r + ZONE_PAD, 0); }
      else if (e.type === 'box') add(e.x, e.y, Math.hypot(e.w || 0, e.h || 0) / 2 + ZONE_PAD, 0);
      else add(e.x, e.y, (e.r || 30) + ZONE_PAD, 0);
    } else if (ty === 'pickups') { if (!e.taken) add(e.x, e.y, R_ITEM, 0); }
    else if (ty === 'people') add(e.x, e.y, R_ITEM, 0);
    else if (ty === 'ropes') { if (e.a && e.b) add((e.a.x + e.b.x) / 2, (e.a.y + e.b.y) / 2, R_ITEM, 0); }
  }
}

function addRaceBox(kp) {   // tile the expanded course box with discs that cover it exactly (<= 24 discs)
  const w = kp.x1 - kp.x0, h = kp.y1 - kp.y0; if (!(w > 0 && h > 0)) return;
  const c = Math.max(300, Math.sqrt(w * h / BOX_DISCS_MAX));
  let nx = Math.ceil(w / c), ny = Math.ceil(h / c);
  while (nx * ny > BOX_DISCS_MAX) { if (nx >= ny) nx--; else ny--; }
  const cw = w / nx, ch = h / ny, r = Math.hypot(cw, ch) / 2 + 1;
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) add(kp.x0 + (i + 0.5) * cw, kp.y0 + (j + 0.5) * ch, r, 1);
}

/**
 * Collects the keep-clear discs of 9.2 into `out` (from createKeepClear()), returns the count (also out.n): feed.me r 70 (r 110 at race / rib), every other feed.boats entry r 45, marks r 70
 * (feed.marks and feed.course.marks once), start / finish line ends + middle r 90, layers marks / lines / zones (+ 40 m) / pickups / people / ropes r 60, the mapWindow disc half * 1.3,
 * feed.scenery.clear, and at the race family the course box + 250 m as tiled discs. Beyond 96 the discs nearest to (cx, cy) win (default: the player). No allocation.
 */
export function collectKeepClear(feed, out, cx, cy) {
  nc = 0;
  const me = feed && feed.me, fam = feed && feed.family;
  if (cx === undefined) { cx = me ? me.x : 0; cy = me ? me.y : 0; }
  if (feed) {
    if (me) add(me.x, me.y, fam === 'race' || fam === 'rib' ? R_ME_RACE : R_ME, 1);
    const bs = feed.boats; if (bs) for (let i = 0; i < bs.length; i++) { const b = bs[i]; if (b !== me && b) add(b.x, b.y, R_BOAT, 1); }
    const co = feed.course, ms = feed.marks;
    if (ms) for (let i = 0; i < ms.length; i++) add(ms[i].x, ms[i].y, R_MARK, 0);
    if (co) {
      if (co.marks && co.marks !== ms) for (let i = 0; i < co.marks.length; i++) add(co.marks[i].x, co.marks[i].y, R_MARK, 0);
      addLine(co.pin, co.com, R_LINE); if (co.fpin) addLine(co.fpin, co.fcom, R_LINE);
    }
    const ls = feed.layers; if (ls) for (let i = 0; i < ls.length; i++) addLayer(ls[i]);
    const mw = feed.mapWindow; if (mw && mw.half > 0) add(mw.cx, mw.cy, mw.half * MAP_K, 0);
    const sc = feed.scenery && feed.scenery.clear; if (sc) for (let i = 0; i < sc.length; i++) add(sc[i].x, sc[i].y, sc[i].r, 0);
    if (fam === 'race' && co) { const kp = _kp; kp.on = false; boxOf(co, kp); if (kp.on) addRaceBox(kp); }
  }
  let n = nc;
  if (n <= out.length) { for (let i = 0; i < n; i++) put(out[i], i); }
  else {   // keep the out.length discs nearest the camera (distance to the rim): quickselect the cut-off, take everything below it, then ties
    for (let i = 0; i < n; i++) { const d = Math.hypot(CX[i] - cx, CY[i] - cy) - CR[i]; KEY[i] = d; SEL[i] = d; }
    const cap = out.length, th = nth(SEL, n, cap - 1);
    let m = 0;
    for (let i = 0; i < n && m < cap; i++) if (KEY[i] < th) put(out[m++], i);
    for (let i = 0; i < n && m < cap; i++) if (KEY[i] === th) put(out[m++], i);
    n = m;
  }
  out.n = n;
  return n;
}
const _kp = { on: false, x0: 0, y0: 0, x1: 0, y1: 0, ax: 0, ay: 0, bx: 0, by: 0 };
function ext(kp, x, y, first) { if (first) { kp.x0 = kp.x1 = x; kp.y0 = kp.y1 = y; } else { if (x < kp.x0) kp.x0 = x; if (x > kp.x1) kp.x1 = x; if (y < kp.y0) kp.y0 = y; if (y > kp.y1) kp.y1 = y; } }
/** Course box + 250 m (every mark, the line ends) and the start line (pin to committee boat) into kp; kp.on stays false when the course has no points. */
function boxOf(co, kp) {
  let first = true;
  const pts = co.collMarks || co.marks;
  if (pts) for (let i = 0; i < pts.length; i++) { ext(kp, pts[i].x, pts[i].y, first); first = false; }
  if (co.pin && co.com) { kp.ax = co.pin.x; kp.ay = co.pin.y; kp.bx = co.com.x; kp.by = co.com.y; ext(kp, kp.ax, kp.ay, first); first = false; ext(kp, kp.bx, kp.by, false); }
  if (!first) { kp.x0 -= RACE_BOX_PAD; kp.y0 -= RACE_BOX_PAD; kp.x1 += RACE_BOX_PAD; kp.y1 += RACE_BOX_PAD; kp.on = true; }
}
function put(d, i) { d.x = CX[i]; d.y = CY[i]; d.r = CR[i]; d.t = CT[i]; }
function nth(a, n, k) {   // k-th smallest of a[0..n) (in place, iterative quickselect)
  let lo = 0, hi = n - 1;
  while (lo < hi) {
    const p = a[(lo + hi) >> 1]; let i = lo, j = hi;
    while (i <= j) { while (a[i] < p) i++; while (a[j] > p) j--; if (i <= j) { const t = a[i]; a[i] = a[j]; a[j] = t; i++; j--; } }
    if (k <= j) hi = j; else if (k >= i) lo = i; else return a[k];
  }
  return a[k];
}

// ----------------------------------------------------------------------------- 5.3 / 8.4 the runtime hide test
function rectRect(ax, ay, ahx, ahy, ar, bx, by, bhx, bhy, br) {   // SAT over the four axes, no allocation
  const ca = Math.cos(ar), sa = Math.sin(ar), cb = Math.cos(br), sb = Math.sin(br), dx = bx - ax, dy = by - ay;
  for (let k = 0; k < 4; k++) {
    const ux = k === 0 ? ca : k === 1 ? -sa : k === 2 ? cb : -sb, uy = k === 0 ? sa : k === 1 ? ca : k === 2 ? sb : cb;
    const ra = ahx * Math.abs(ca * ux + sa * uy) + ahy * Math.abs(-sa * ux + ca * uy);
    const rb = bhx * Math.abs(cb * ux + sb * uy) + bhy * Math.abs(-sb * ux + cb * uy);
    if (Math.abs(dx * ux + dy * uy) > ra + rb) return false;
  }
  return true;
}
function discRect(dx0, dy0, dr, x, y, hx, hy, rot) {
  const c = Math.cos(rot), s = Math.sin(rot), dx = dx0 - x, dy = dy0 - y;
  const u = Math.abs(dx * c + dy * s), v = Math.abs(-dx * s + dy * c);
  const ex = Math.max(0, u - hx), ey = Math.max(0, v - hy);
  return ex * ex + ey * ey <= dr * dr;
}
const sL = s => (s.boat ? s.boat.L : s.L), sB = s => (s.boat ? s.boat.B : s.B);

/**
 * Hides static boats (marina moorings {boat:{L,B}, x, y, heading} or plain {x, y, heading, L, B}) at 2 Hz. out[i] (an Array or Uint8Array of >= statics.length) is the hidden flag
 * (1 / 0) and doubles as the hysteresis memory: a hidden boat stays hidden until the overlap is gone by 1 m. A static is hidden when its footprint (+ 0.6 m) overlaps a feed.boats footprint
 * (incl. b.moored neighbours), a keep-clear disc of `discs` (the traffic-only ones, t = 1, are skipped), an anchor disc (ANCHORS, pickups, people), or the player guard
 * (0.5 L + 0.5 playerL + 2 m from feed.me). Returns the number hidden. No allocation.
 */
export function hideStatics(statics, feed, discs, out) {
  const n = statics.length, bs = feed && feed.boats, me = feed && feed.me, ls = feed && feed.layers;
  let count = 0;
  for (let i = 0; i < n; i++) {
    const s = statics[i], was = out[i] === 1, h = was ? HYST : 0;
    const L = sL(s), B = sB(s), rot = s.heading - Math.PI / 2, hx = L / 2 + FOOT_PAD + h, hy = B / 2 + FOOT_PAD + h, x = s.x, y = s.y;
    let hid = false;
    if (me) { const pl = me.cls ? me.cls.length : (me.L || 4); if (Math.hypot(x - me.x, y - me.y) < 0.5 * L + 0.5 * pl + GUARD_PAD + h) hid = true; }
    if (!hid && bs) for (let j = 0; j < bs.length && !hid; j++) {
      const b = bs[j]; if (!b || b.hidden) continue;
      const bl = b.cls ? b.cls.length : (b.L || 4), bb = b.cls ? b.cls.beam : (b.B || 1.5);
      if (Math.hypot(x - b.x, y - b.y) < (L + bl) / 2 + 3 && rectRect(x, y, hx, hy, rot, b.x, b.y, bl / 2, bb / 2, (b.heading || 0) - Math.PI / 2)) hid = true;
    }
    if (!hid && discs) for (let j = 0, m = discs.n === undefined ? discs.length : discs.n; j < m && !hid; j++) { const d = discs[j]; if (!d.t && discRect(d.x, d.y, d.r, x, y, hx, hy, rot)) hid = true; }
    if (!hid) for (let j = 0; j < ANCHORS.length && !hid; j++) { const a = ANCHORS[j]; if (discRect(a.x, a.y, a.r + h, x, y, hx, hy, rot)) hid = true; }
    if (!hid && ls) for (let k = 0; k < ls.length && !hid; k++) {
      const l = ls[k], ty = l && l.type; if ((ty !== 'pickups' && ty !== 'people') || !l.list) continue;
      for (let j = 0; j < l.list.length && !hid; j++) { const e = l.list[j]; if (!e || e.taken) continue; const r = ty === 'pickups' ? Math.max(6, (e.r || 0) + 3) : 6; if (discRect(e.x, e.y, r + h, x, y, hx, hy, rot)) hid = true; }
    }
    out[i] = hid ? 1 : 0; if (hid) count++;
  }
  return count;
}
