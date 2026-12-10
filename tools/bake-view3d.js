#!/usr/bin/env node
// KØS SEJL — tools/bake-view3d.js
// Bakes the OSM-derived layer of the 3D view into view3d/data/scenery-true.json (design: docs/superpowers/specs/2026-12-06-view3d-design.md, 7.1).
// Plain node, no dependencies, deterministic (same input -> byte-identical output), never opens a window.
//
//   node tools/bake-view3d.js            bake -> view3d/data/scenery-true.json
//   node tools/bake-view3d.js --check    re-bake in memory and compare with the committed file (exit 1 on a diff;
//                                        prints SKIP and exits 0 when the OSM cache is missing, like bake-world.js --check)
//
// Input: the git-ignored OSM cache tools/data/osm/*.json (KOS_OSM_DIR overrides, as for bake-world.js) and the committed true world
// (js/core/world-true.js, read through KOS.World). Every coordinate goes through js/core/geo.js, the same transverse Mercator the game
// runs, so the baked file is already in game metres (x east, y south, 1 unit = 1 m) and needs no runtime fit.
//
// What it bakes: shore (which 50 m cells of the coast are quay/concrete, the rest is rock revetment), green (lawns, woods, beach, other
// green as flat polygons), buildings (footprint + height, dropped where they overlap water, a landmark or a start-area zone), the
// footprints of the landmark buildings (depth of the clubhouse etc.), trees (sampled in the green), the three Svanemølleværket chimneys,
// the two club sheds and the far skyline (tools/skyline-osm.json).
// It also bakes the marina mooring slots (marinaSlots, from view3d/moorings.js deriveSlots on the true world; design: docs/superpowers/specs/2026-12-09-view3d-boat-scenery-design.md, 5.1).
// Licensing: the output is an ODbL derived database ("_header" + meta.license + meta.attribution carry the notice). It stays off `main`.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'view3d', 'data', 'scenery-true.json');
const GEO_CFG = JSON.parse(fs.readFileSync(path.join(__dirname, 'world-geo.json'), 'utf8'));
const OSM_DIR = process.env.KOS_OSM_DIR || path.join(__dirname, 'data', 'osm');
const argv = process.argv.slice(2);
const flag = n => argv.includes('--' + n);

const NEEDED = ['coast', 'green', 'marine', 'landmarks', 'buildings-ne', 'buildings-nw', 'buildings-se', 'buildings-sw'];
const CELL = 50;              // m: shore material cells
const SIMPLIFY = 1.5;         // m: Douglas-Peucker tolerance for green rings
const MIN_AREA = 150;         // m2: smaller green polygons are dropped
const MIN_ON_LAND = 0.6;      // share of a green ring's vertices that must lie on the game's land (the OSM and game coasts differ by metres)

// ----------------------------------------------------------------------------- engine pieces: the true world and geo.js
function loadCore() {
  const ctx = {};
  for (const f of ['kos', 'geo', 'world-true', 'world']) vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js', 'core', f + '.js'), 'utf8'), Object.assign(ctx, { console, globalThis: ctx }), { filename: f + '.js' });
  ctx.KOS.World.use('true');
  return ctx.KOS;
}
const KOS = loadCore();
const geo = KOS.Geo.make(GEO_CFG.origin);
const BOX = GEO_CFG.box;
const venue = KOS.World.venues[KOS.World.ids[0]]; // venue.land is the whole world's land (mainland + islands) in every venue
const onLand = (x, y) => KOS.World.isLand(venue, x, y);

const read = n => JSON.parse(fs.readFileSync(path.join(OSM_DIR, n + '.json'), 'utf8'));
const proj = g => g.map(p => { const q = geo.toGame(p.lat, p.lon); return [q.x, q.y]; });
const cellOf = (x, y) => [Math.floor(x / CELL), Math.floor(y / CELL)];
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

function area(r) { let s = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) s += r[j][0] * r[i][1] - r[i][0] * r[j][1]; return s / 2; }
function dpSimplify(pts, tol) { // Douglas-Peucker on an open polyline
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let dm = 0, im = -1; const A = pts[a], B = pts[b], dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy);
    for (let i = a + 1; i < b; i++) {
      const d = L ? Math.abs((pts[i][0] - A[0]) * dy - (pts[i][1] - A[1]) * dx) / L : Math.hypot(pts[i][0] - A[0], pts[i][1] - A[1]);
      if (d > dm) { dm = d; im = i; }
    }
    if (dm > tol && im > 0) { keep[im] = 1; stack.push([a, im], [im, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}
function simplifyRing(ring, tol) { // ring without the closing duplicate; split at the two farthest apart vertices so DP has stable ends
  let ia = 0, ib = 0, best = -1;
  for (let i = 0; i < ring.length; i++) { const d = Math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]); if (d > best) { best = d; ib = i; } }
  const r = ring.slice(ib).concat(ring.slice(0, ib)); // start at the vertex farthest from vertex 0
  let ic = 0; best = -1;
  for (let i = 0; i < r.length; i++) { const d = Math.hypot(r[i][0] - r[0][0], r[i][1] - r[0][1]); if (d > best) { best = d; ic = i; } }
  ia = 0;
  const h1 = dpSimplify(r.slice(ia, ic + 1), tol), h2 = dpSimplify(r.slice(ic).concat([r[0]]), tol);
  return h1.slice(0, -1).concat(h2.slice(0, -1));
}

// ----------------------------------------------------------------------------- S7 layers: buildings, landmark footprints, trees, chimneys, club sheds, skyline
const G = KOS.World.global;
const PIERS = G.piers || [];
const pip = (x, y, ring) => { let c = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const a = ring[i], b = ring[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
const centroidOf = r => { let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return [x / r.length, y / r.length]; };
const DIRS8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7071, 0.7071], [-0.7071, 0.7071], [0.7071, -0.7071], [-0.7071, -0.7071]];
/** In the water by more than `t` metres: the point and its eight neighbours at distance t are all off the game's land. */
const deepWater = (x, y, t) => !onLand(x, y) && DIRS8.every(d => !onLand(x + d[0] * t, y + d[1] * t));
const WATER_TOL = 2.5;        // the bake is a little stricter than the 3 m the test allows (rounding to 0.1 m must not flip a building)
const inPier = (x, y) => PIERS.some(p => pip(x, y, p));
const hash = id => { let h = Math.imul(Number(id) % 2147483647 | 0, 2654435761); h ^= h >>> 15; h = Math.imul(h, 2246822519); h ^= h >>> 13; return (h >>> 0) / 4294967296; };
const numTag = v => { const n = parseFloat(String(v).replace(',', '.')); return Number.isFinite(n) ? n : null; };
const SMALL = new Set(['garage', 'garages', 'shed', 'carport', 'roof', 'kiosk', 'hut', 'cabin', 'boathouse', 'greenhouse', 'service', 'toilets', 'static_caravan']);
const LOW = new Set(['house', 'detached', 'semidetached_house', 'terrace', 'residential', 'bungalow']);

/** Building height: OSM `height`, else building:levels * 3.2, else a deterministic guess from the building type and footprint area. */
function heightOf(t, areaM2, id) {
  const h = numTag(t.height); if (h && h > 0) return { h, guess: 0 };
  const lv = numTag(t['building:levels']); if (lv && lv > 0) return { h: lv * 3.2 + (t['roof:levels'] ? 1.5 : 0), guess: 0 };
  const b = t.building || 'yes'; let g;
  if (SMALL.has(b)) g = 3.2;
  else if (LOW.has(b)) g = 7;
  else if (b === 'apartments') g = 15;
  else if (b === 'industrial' || b === 'warehouse' || b === 'retail' || b === 'hangar') g = 9;
  else if (b === 'commercial' || b === 'office') g = 14;
  else g = areaM2 < 40 ? 3.5 : areaM2 < 120 ? 6.5 : areaM2 < 400 ? 10.5 : areaM2 < 1500 ? 15 : 19;
  g += (Math.floor(hash(id) * 5) - 2) * 0.5;
  return { h: Math.max(2.5, g), guess: 1 };
}
const q2 = h => Math.round(h * 2) / 2;

/** Oriented extent of a ring in a frame rotated by rotDeg (u along (cos, sin) in game x,y): {u0,u1,v0,v1}. */
function extent(ring, rotDeg) {
  const a = rotDeg * Math.PI / 180, c = Math.cos(a), s = Math.sin(a);
  let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
  for (const p of ring) { const u = p[0] * c + p[1] * s, v = -p[0] * s + p[1] * c; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  return { u0, u1, v0, v1 };
}
const encRing = pts => { const out = []; let px = 0, py = 0; for (const p of pts) { const x = Math.round(p[0] * 10), y = Math.round(p[1] * 10); out.push(x - px, y - py); px = x; py = y; } return out; };

function bakeS7(greenRings) {
  // --- every OSM building way (closed, deduplicated by id; multipolygon relations carry no geometry in the cache and are skipped)
  const ways = new Map();
  for (const f of ['buildings-ne', 'buildings-nw', 'buildings-se', 'buildings-sw']) {
    for (const e of read(f).elements) {
      if (e.type !== 'way' || !e.geometry || ways.has(e.id)) continue;
      let pts = proj(e.geometry);
      if (pts.length < 4 || Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) > 0.05) continue;
      pts = pts.slice(0, -1);
      ways.set(e.id, { id: e.id, tags: e.tags || {}, pts });
    }
  }
  const ids = [...ways.keys()].sort((a, b) => a - b);

  // --- landmark footprints (authoritative layer): centre, orientation, width, depth (from the OSM way of the landmark's osm id, else w * 0.5)
  const lmk = [], lm = {};
  for (const l of G.landmarks) {
    if (!['clubhouse', 'building', 'powerstation', 'silo'].includes(l.kind) || !l.w) continue;
    const way = l.osm && ways.get(l.osm);
    let depth = l.w * 0.5;
    if (way) { const e = extent(way.pts, l.rot || 0); depth = e.v1 - e.v0; }
    if (l.kind === 'silo') depth = l.w;
    const r = Math.sqrt(l.w * depth / Math.PI);
    lmk.push({ x: l.x, y: l.y, r, osm: l.osm || 0 });
    if (way) {
      const hh = heightOf(way.tags, Math.abs(area(way.pts)), way.id);
      lm[l.osm] = { h: q2(hh.h), g: hh.guess, r: encRing(way.pts) };
    }
  }
  const lmIds = new Set(lmk.map(l => l.osm).filter(Boolean));

  // --- 2D start-area zones: the course-area circle and every world zone
  const zones = [];
  const ca = venue.courseArea || (venue.anchors && venue.anchors.courseArea); if (ca) zones.push({ x: ca.x, y: ca.y, r: ca.r });
  for (const z of venue.zones || []) zones.push(z);
  const inZone = (x, y) => zones.some(z => z.poly ? pip(x, y, z.poly) : Math.hypot(x - z.x, y - z.y) <= z.r);

  // --- the baked buildings
  const rows = [], kept = [];
  const st = { osmWays: ids.length, dropped: { outside: 0, tiny: 0, landmark: 0, water: 0, zone: 0 } };
  for (const id of ids) {
    const w = ways.get(id);
    const c = centroidOf(w.pts);
    if (c[0] < BOX.x0 || c[0] > BOX.x1 || c[1] < BOX.y0 || c[1] > BOX.y1) { st.dropped.outside++; continue; }
    let pts = simplifyRing(w.pts.map(p => [clamp(p[0], BOX.x0, BOX.x1), clamp(p[1], BOX.y0, BOX.y1)]), 0.4);
    const a = Math.abs(area(pts));
    if (pts.length < 3 || a < 12) { st.dropped.tiny++; continue; }
    if (lmIds.has(id) || lmk.some(l => Math.hypot(c[0] - l.x, c[1] - l.y) < l.r)) { st.dropped.landmark++; continue; }
    if (inZone(c[0], c[1])) { st.dropped.zone++; continue; }
    if (!inPier(c[0], c[1])) {
      let wet = false;
      for (let i = 0; i < pts.length && !wet; i++) {
        const p = pts[i], n = pts[(i + 1) % pts.length];
        wet = deepWater(p[0], p[1], WATER_TOL) || deepWater((p[0] + n[0]) / 2, (p[1] + n[1]) / 2, WATER_TOL);
      }
      if (wet || deepWater(c[0], c[1], WATER_TOL)) { st.dropped.water++; continue; }
    }
    const hh = heightOf(w.tags, a, id);
    // clockwise or not does not matter at runtime; keep the source order. 0.1 m rounding happens in encRing.
    rows.push([Math.round(q2(hh.h) * 2) * 2 + hh.guess].concat(encRing(pts)));
    kept.push({ pts, c });
    if (hh.guess) st.guessed = (st.guessed || 0) + 1;
  }
  st.kept = rows.length;

  // --- trees: a jittered grid inside lawn (22 m) and wood (7 m) rings, on land, not inside a building; nearest to the harbour first, capped at 1500
  const bcell = new Map();
  kept.forEach((b, i) => { const k = Math.floor(b.c[0] / 100) + ',' + Math.floor(b.c[1] / 100); if (!bcell.has(k)) bcell.set(k, []); bcell.get(k).push(i); });
  const inBuilding = (x, y) => { const cx = Math.floor(x / 100), cy = Math.floor(y / 100); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const k of bcell.get((cx + i) + ',' + (cy + j)) || []) if (pip(x, y, kept[k].pts)) return true; return false; };
  const cand = [];
  for (const r of greenRings) {
    if (r.kind > 1) continue;
    const sp = r.kind === 1 ? 7 : 22; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
    for (const p of r.pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    for (let gx = Math.floor(x0 / sp); gx <= Math.ceil(x1 / sp); gx++) for (let gy = Math.floor(y0 / sp); gy <= Math.ceil(y1 / sp); gy++) {
      const x = (gx + 0.15 + 0.7 * hash(gx * 7919 + gy * 104729 + 1)) * sp, y = (gy + 0.15 + 0.7 * hash(gx * 15485863 + gy * 32452843 + 2)) * sp;
      if (!pip(x, y, r.pts) || !onLand(x, y) || inBuilding(x, y) || lmk.some(l => Math.hypot(x - l.x, y - l.y) < l.r + 2)) continue;
      cand.push([x, y]);
    }
  }
  const dd = p => Math.hypot(p[0] - 40, p[1] - 0);
  cand.sort((a, b) => dd(a) - dd(b) || a[0] - b[0] || a[1] - b[1]);
  const seen = new Set(), trees = [];
  for (const p of cand) { const k = Math.round(p[0] * 10) + ',' + Math.round(p[1] * 10); if (seen.has(k)) continue; seen.add(k); trees.push(Math.round(p[0] * 10), Math.round(p[1] * 10)); if (trees.length >= 3000) break; }
  st.trees = trees.length / 2; st.treeCandidates = cand.length;

  // --- chimneys: the Svanemølleværket stacks (within 250 m of the powerstation landmark), the tallest three; height = OSM height, fallback 102 m
  const ps = G.landmarks.find(l => l.kind === 'powerstation');
  const chim = [];
  for (const e of read('landmarks').elements) {
    const t = e.tags || {}; if (t.man_made !== 'chimney') continue;
    const pts = e.geometry ? proj(e.geometry) : (() => { const q = geo.toGame(e.lat, e.lon); return [[q.x, q.y]]; })();
    const c = centroidOf(pts);
    if (Math.hypot(c[0] - ps.x, c[1] - ps.y) > 250) continue;
    let r = numTag(t.diameter) ? numTag(t.diameter) / 2 : 0;
    if (!r && pts.length > 3) r = pts.reduce((s, p) => s + Math.hypot(p[0] - c[0], p[1] - c[1]), 0) / pts.length;
    chim.push({ id: e.id, x: +c[0].toFixed(1), y: +c[1].toFixed(1), h: numTag(t.height) || 102, r: +(r || 2.25).toFixed(2), minH: numTag(t.min_height) || 0 });
  }
  chim.sort((a, b) => b.h - a.h || a.id - b.id);
  const chimneys = chim.slice(0, 3);

  // --- the two club sheds: the two low building landmarks nearest the clubhouse (the dinghy park sheds), drawn black with gable roofs
  const club = G.landmarks.find(l => l.kind === 'clubhouse');
  const sheds = G.landmarks.filter(l => l.kind === 'building' && l.osm && lm[l.osm] && Math.hypot(l.x - club.x, l.y - club.y) < 45 && l.w >= 8 && l.w <= 14 && l.h <= 6)
    .sort((a, b) => Math.hypot(a.x - club.x, a.y - club.y) - Math.hypot(b.x - club.x, b.y - club.y) || a.osm - b.osm).slice(0, 2).map(l => l.osm);

  // --- the far skyline: positions from the OSM nodes listed in tools/skyline-osm.json, through geo.js
  const SK = JSON.parse(fs.readFileSync(path.join(__dirname, 'skyline-osm.json'), 'utf8'));
  const a0 = geo.toGame(SK.turbines.from.lat, SK.turbines.from.lon), a1 = geo.toGame(SK.turbines.to.lat, SK.turbines.to.lon);
  const turbines = [];
  for (let i = 0; i < SK.turbines.count; i++) {
    const t = i / (SK.turbines.count - 1), x = a0.x + (a1.x - a0.x) * t, y = a0.y + (a1.y - a0.y) * t, dx = a1.x - a0.x, dy = a1.y - a0.y, L = Math.hypot(dx, dy);
    const nx = dy / L, ny = -dx / L, side = nx > 0 ? 1 : -1, bulge = 4 * t * (1 - t) * SK.turbines.bulgeEastM * side; // bulge towards the east
    turbines.push([Math.round(x + nx * bulge), Math.round(y + ny * bulge)]);
  }
  const items = SK.items.map(it => { const q = geo.toGame(it.lat, it.lon); const o = { id: it.id, kind: it.kind, x: Math.round(q.x), y: Math.round(q.y) }; for (const k of ['r', 'h', 'w', 'd', 'rot']) if (it[k] !== undefined) o[k] = it[k]; return o; });
  const skyline = { approx: !!SK.approx, hub: SK.turbines.hub, rotor: SK.turbines.rotor, turbines, items };

  return { buildings: rows, lm, club: { sheds }, trees: trees.slice(0, 3000), chimneys, skyline, stats: st };
}

// ----------------------------------------------------------------------------- bake
const GREEN_KIND = (t) => {
  if (t.leisure === 'park' || t.leisure === 'garden' || ['grass', 'village_green', 'recreation_ground', 'meadow'].includes(t.landuse)) return 0; // lawn
  if (t.natural === 'wood' || t.natural === 'scrub' || t.landuse === 'forest') return 1;                                                       // woodland
  if (t.natural === 'beach') return 2;                                                                                                      // sand
  if (t.landuse === 'allotments' || t.landuse === 'cemetery') return 3;                                                                       // other green
  return -1; // pitches, playgrounds, fences: not green
};

/** view3d/moorings.js is browser ESM (the directory has no package.json): import it from a data: URL so node needs no flags and no scratch copy. */
async function loadMoorings() {
  return import('data:text/javascript;base64,' + Buffer.from(fs.readFileSync(path.join(ROOT, 'view3d', 'moorings.js'))).toString('base64'));
}

function bake(Moorings) {
  const coast = read('coast'), marine = read('marine'), green = read('green');
  const stamp = e => String((e.osm3s && e.osm3s.timestamp_osm_base) || 'unknown').slice(0, 10);
  const stamps = [coast, marine, green].map(stamp).sort();

  // shore: 50 m cells next to marina structures (pontoon/pier ways, marina and slipway outlines) get a concrete/wood quay; the rest of the coast is rock revetment
  const cells = new Set();
  const mark = (x, y) => { const [cx, cy] = cellOf(x, y); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) cells.add((cx + i) + ',' + (cy + j)); };
  for (const e of marine.elements) {
    const t = e.tags || {};
    const isMarine = t.man_made === 'pier' || t.leisure === 'marina' || t.leisure === 'slipway' || t['seamark:type'] === 'harbour';
    if (!isMarine || !e.geometry) continue;
    for (const p of proj(e.geometry)) if (p[0] >= BOX.x0 && p[0] <= BOX.x1 && p[1] >= BOX.y0 && p[1] <= BOX.y1) mark(p[0], p[1]);
  }
  const quay = [...cells].map(s => s.split(',').map(Number)).sort((a, b) => a[0] - b[0] || a[1] - b[1]);

  // green polygons: closed ways and the outer rings of multipolygon relations
  const rings = [];
  const take = (id, t, geom) => {
    const kind = GREEN_KIND(t);
    if (kind < 0 || !geom) return;
    let pts = proj(geom);
    if (pts.length < 4 || Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) > 0.05) return; // not closed
    pts = pts.slice(0, -1).map(p => [clamp(p[0], BOX.x0, BOX.x1), clamp(p[1], BOX.y0, BOX.y1)]);
    pts = simplifyRing(pts, SIMPLIFY);
    if (pts.length < 3 || Math.abs(area(pts)) < MIN_AREA) return;
    const on = pts.filter(p => onLand(p[0], p[1])).length / pts.length;
    if (on < MIN_ON_LAND) return;
    rings.push({ kind, id, pts });
  };
  for (const e of green.elements) {
    if (e.type === 'way') take(e.id, e.tags || {}, e.geometry);
    else if (e.type === 'relation') for (const m of e.members || []) if (m.role === 'outer' && m.geometry) take(e.id + ':' + m.ref, e.tags || {}, m.geometry);
  }
  rings.sort((a, b) => a.kind - b.kind || (String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0));
  // dm integers, first vertex absolute, then deltas: [kind, x0, y0, dx1, dy1, ...] (compact, exact to the 0.1 m rounding)
  const enc = rings.map(r => {
    const out = [r.kind]; let px = 0, py = 0;
    for (const p of r.pts) { const x = Math.round(p[0] * 10), y = Math.round(p[1] * 10); out.push(x - px, y - py); px = x; py = y; }
    return out;
  });
  const counts = [0, 0, 0, 0]; for (const r of rings) counts[r.kind]++;
  const S7 = bakeS7(rings);
  const marinaSlots = Moorings.deriveSlots(KOS.World);
  const slotCount = { box: 0, alongside: 0 };
  for (const r of marinaSlots) slotCount[r[4].length && r[4][0][3] > 0 ? 'box' : 'alongside'] += r[4].length;

  return {
    _header: 'Contains information from OpenStreetMap, made available under the Open Database License (ODbL) 1.0. © OpenStreetMap contributors. https://www.openstreetmap.org/copyright . This file is a derived database; it stays off the main branch (see the design spec, ODbL decision).',
    meta: {
      generator: 'tools/bake-view3d.js',
      version: 1,
      license: 'ODbL 1.0 (derived database); (c) OpenStreetMap contributors; https://www.openstreetmap.org/copyright',
      attribution: ['© OpenStreetMap contributors, ODbL 1.0 (openstreetmap.org/copyright)'],
      source: 'osm',
      sourceDate: stamps[stamps.length - 1],
      coverage: { osm: { s: 55.700, w: 12.560, n: 55.740, e: 12.640 }, game: { x0: BOX.x0, x1: BOX.x1, y0: BOX.y0, y1: BOX.y1 }, note: 'beyond the covered area only the horizon ring is drawn' },
      frame: 'game metres: x east, y south, north up; coordinates are integer decimetres (0.1 m), the first vertex of a ring absolute, the rest deltas',
      geo: { origin: GEO_CFG.origin },
      green: { kinds: ['lawn', 'wood', 'beach', 'other'], count: counts, simplifyM: SIMPLIFY, minAreaM2: MIN_AREA },
      buildings: S7.stats,
      marinaSlots: { rows: marinaSlots.map(r => r[0]), box: slotCount.box, alongside: slotCount.alongside, note: 'marinaSlots: [row, hostId, ax, ay, [[s, x, y, gap, depth], ...]] game metres, from view3d/moorings.js deriveSlots; box rows: (ax, ay) outward normal, gap > 0; alongside rows: (ax, ay) axis along the face (outward normal = (-ay, ax)), gap = depth = 0' },
      rows: 'buildings: [height*2*2 + guess, x0, y0, dx1, dy1, ...] (height in 0.5 m steps, guess = 1 when the height is an area guess); lm: landmark building footprints keyed by OSM id; trees: [x, y, ...] in dm, nearest to the harbour first',
    },
    shore: { cell: CELL, quay },
    green: enc,
    marinaSlots,
    buildings: S7.buildings, lm: S7.lm, club: S7.club, trees: S7.trees, chimneys: S7.chimneys, skyline: S7.skyline,
  };
}

function emit(d) {
  const row = a => '[' + a.map(x => JSON.stringify(x)).join(',') + ']';
  const L = ['{', ' "_header": ' + JSON.stringify(d._header) + ',', ' "meta": ' + JSON.stringify(d.meta) + ','];
  L.push(' "shore": {"cell":' + d.shore.cell + ',"quay":[' + d.shore.quay.map(row).join(',') + ']},');
  L.push(' "green": [');
  d.green.forEach((r, i) => L.push('  ' + row(r) + (i < d.green.length - 1 ? ',' : '')));
  L.push(' ],');
  L.push(' "buildings": [');
  d.buildings.forEach((r, i) => L.push('  ' + row(r) + (i < d.buildings.length - 1 ? ',' : '')));
  L.push(' ],');
  L.push(' "lm": {' + Object.keys(d.lm).sort((a, b) => a - b).map(k => JSON.stringify(k) + ':' + JSON.stringify(d.lm[k])).join(',') + '},');
  L.push(' "club": ' + JSON.stringify(d.club) + ',');
  L.push(' "chimneys": ' + JSON.stringify(d.chimneys) + ',');
  L.push(' "skyline": ' + JSON.stringify(d.skyline) + ',');
  L.push(' "marinaSlots": [');
  d.marinaSlots.forEach((r, i) => L.push('  ' + row(r) + (i < d.marinaSlots.length - 1 ? ',' : '')));
  L.push(' ],');
  L.push(' "trees": [' + d.trees.join(',') + ']');
  L.push('}', '');
  return L.join('\n');
}

async function main() {
  const missing = NEEDED.filter(n => !fs.existsSync(path.join(OSM_DIR, n + '.json')));
  if (missing.length) {
    if (flag('check')) { console.log('view3dbake: SKIP (OSM cache incomplete in ' + path.relative(ROOT, OSM_DIR) + ': missing ' + missing.join(', ') + ')'); return 0; }
    console.error('OSM cache missing: ' + missing.map(n => path.join(OSM_DIR, n + '.json')).join(', ')); return 1;
  }
  const data = bake(await loadMoorings()), text = emit(data);
  if (flag('check')) {
    const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    if (cur === text) { console.log('view3dbake: OK (' + text.length + ' bytes, ' + data.green.length + ' green rings, ' + data.buildings.length + ' buildings, ' + data.trees.length / 2 + ' trees, ' + data.shore.quay.length + ' quay cells)'); return 0; }
    console.error('view3dbake: FAIL - view3d/data/scenery-true.json differs from a fresh bake (' + cur.length + ' vs ' + text.length + ' bytes). Re-run: node tools/bake-view3d.js');
    return 1;
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, text);
  console.log('scenery-true.json: ' + (text.length / 1024).toFixed(1) + ' KB, green rings ' + data.green.length + ' (' + data.meta.green.count.join('/') + '), quay cells ' + data.shore.quay.length + ', buildings ' + data.buildings.length + ', trees ' + data.trees.length / 2 + ', marina slots ' + data.meta.marinaSlots.box + ' box / ' + data.meta.marinaSlots.alongside + ' alongside');
  return 0;
}
main().then(code => process.exit(code), e => { console.error(e); process.exit(1); });
