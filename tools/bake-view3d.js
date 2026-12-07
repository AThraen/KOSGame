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
// What step S6 bakes: shore (which 50 m cells of the coast are quay/concrete, the rest is rock revetment) and green (lawns, woods,
// beach, other green as flat polygons). Step S7 extends this file with buildings, trees, chimneys and the far skyline.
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

const NEEDED = ['coast', 'green', 'marine'];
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

// ----------------------------------------------------------------------------- bake
const GREEN_KIND = (t) => {
  if (t.leisure === 'park' || t.leisure === 'garden' || ['grass', 'village_green', 'recreation_ground', 'meadow'].includes(t.landuse)) return 0; // lawn
  if (t.natural === 'wood' || t.natural === 'scrub' || t.landuse === 'forest') return 1;                                                       // woodland
  if (t.natural === 'beach') return 2;                                                                                                      // sand
  if (t.landuse === 'allotments' || t.landuse === 'cemetery') return 3;                                                                       // other green
  return -1; // pitches, playgrounds, fences: not green
};

function bake() {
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
    },
    shore: { cell: CELL, quay },
    green: enc,
  };
}

function emit(d) {
  const row = a => '[' + a.map(x => JSON.stringify(x)).join(',') + ']';
  const L = ['{', ' "_header": ' + JSON.stringify(d._header) + ',', ' "meta": ' + JSON.stringify(d.meta) + ','];
  L.push(' "shore": {"cell":' + d.shore.cell + ',"quay":[' + d.shore.quay.map(row).join(',') + ']},');
  L.push(' "green": [');
  d.green.forEach((r, i) => L.push('  ' + row(r) + (i < d.green.length - 1 ? ',' : '')));
  L.push(' ]', '}', '');
  return L.join('\n');
}

function main() {
  const missing = NEEDED.filter(n => !fs.existsSync(path.join(OSM_DIR, n + '.json')));
  if (missing.length) {
    if (flag('check')) { console.log('view3dbake: SKIP (OSM cache incomplete in ' + path.relative(ROOT, OSM_DIR) + ': missing ' + missing.join(', ') + ')'); return 0; }
    console.error('OSM cache missing: ' + missing.map(n => path.join(OSM_DIR, n + '.json')).join(', ')); return 1;
  }
  const data = bake(), text = emit(data);
  if (flag('check')) {
    const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    if (cur === text) { console.log('view3dbake: OK (' + text.length + ' bytes, ' + data.green.length + ' green rings, ' + data.shore.quay.length + ' quay cells)'); return 0; }
    console.error('view3dbake: FAIL - view3d/data/scenery-true.json differs from a fresh bake (' + cur.length + ' vs ' + text.length + ' bytes). Re-run: node tools/bake-view3d.js');
    return 1;
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true });
  fs.writeFileSync(OUT, text);
  console.log('scenery-true.json: ' + (text.length / 1024).toFixed(1) + ' KB, green rings ' + data.green.length + ' (' + data.meta.green.count.join('/') + '), quay cells ' + data.shore.quay.length);
  return 0;
}
process.exit(main());
