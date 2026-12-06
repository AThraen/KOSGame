#!/usr/bin/env node
// KØS SEJL — tools/bake-world.js
// Bakes the TRUE-SCALE map of Svanemøllebugten into js/core/world-true.js (KOS.WorldData.true).
// See docs/superpowers/specs/2026-12-06-true-scale-harbour-design.md (section 5). Plain node, no dependencies,
// deterministic (same input -> byte-identical output), never opens a window.
//
//   node tools/bake-world.js                bake from the best available source -> js/core/world-true.js
//   node tools/bake-world.js --source=osm   force the OSM cache (tools/data/osm/*.json, git-ignored)
//   node tools/bake-world.js --source=dfi   force Dataforsyningen/GeoDanmark (fails while token/layers are not active)
//   node tools/bake-world.js --probe        only test the Dataforsyningen token (HTTP status), then exit
//   node tools/bake-world.js --fetch        refresh the OSM cache over the world box (network, polite Overpass), then bake
//   node tools/bake-world.js --check        re-bake in memory and compare with the committed file (exit 1 on a diff;
//                                           prints a notice and exits 0 when no source cache is present)
//
// Pipeline: load source -> project to the game frame (js/core/geo.js, the SAME code the game runs) -> rasterise land at
// 1 m (coastline ring minus harbour water, ponds filled) -> trace + Douglas-Peucker -> overrides -> depth bands from the
// shoreline -> emit. Licensing: OSM-derived output is ODbL (header + meta.attribution carry the notice).
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const http = require('http');
const https = require('https');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'js', 'core', 'world-true.js');
const GEO_CFG = JSON.parse(fs.readFileSync(path.join(__dirname, 'world-geo.json'), 'utf8'));
const OVR = JSON.parse(fs.readFileSync(path.join(__dirname, 'world-overrides.json'), 'utf8'));
const DFI_CFG = JSON.parse(fs.readFileSync(path.join(__dirname, 'dfi-layers.json'), 'utf8'));
const OSM_DIR = process.env.KOS_OSM_DIR || path.join(__dirname, 'data', 'osm');
const argv = process.argv.slice(2);
const flag = (n) => argv.includes('--' + n);
const opt = (n) => { const a = argv.find(x => x.startsWith('--' + n + '=')); return a ? a.slice(n.length + 3) : null; };

// ----------------------------------------------------------------------------- engine pieces (geo + legacy club kit)
function loadCore() {
  const ctx = {};
  for (const f of ['kos', 'geo', 'world']) vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js', 'core', f + '.js'), 'utf8'), Object.assign(ctx, { console, globalThis: ctx }), { filename: f + '.js' });
  return ctx.KOS;
}
// the legacy world (variant 'legacy' is always what a fresh context gives) supplies the club kit placeholders
const KOS = (() => { const saved = process.env.KOS_WORLD; delete process.env.KOS_WORLD; try { return loadCore(); } finally { if (saved) process.env.KOS_WORLD = saved; } })();
const geo = KOS.Geo.make(GEO_CFG.origin);
const U = KOS.World.util;
const r1 = (n) => Math.round(n * 10) / 10;
const hd = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// ----------------------------------------------------------------------------- Dataforsyningen token (never logged)
function tokenPath() { return process.env.KOS_DFI_TOKEN_FILE || path.join(os.homedir(), '.config', 'kosgame', 'dataforsyningen.token'); }
function readToken() { try { return fs.readFileSync(tokenPath(), 'utf8').trim() || null; } catch (e) { return null; } }
function redact(text, token) { return token ? String(text).split(token).join('***') : String(text); }
// probe one endpoint: returns {ok, status}. Only host + path are ever printed.
function dfiProbe() {
  const token = readToken();
  if (!token) return Promise.resolve({ ok: false, status: 0, why: 'no token file' });
  const base = process.env.KOS_DFI_BASE ? new URL(process.env.KOS_DFI_BASE) : new URL('https://' + DFI_CFG.probe.host);
  const lib = base.protocol === 'http:' ? http : https;
  const p = DFI_CFG.probe.path + '?' + DFI_CFG.probe.query + '&token=' + encodeURIComponent(token);
  return new Promise((resolve) => {
    const req = lib.get({ host: base.hostname, port: base.port || undefined, path: p, timeout: 15000, headers: { 'User-Agent': 'kos-bake-world/1' } }, (res) => {
      res.resume(); res.on('end', () => resolve({ ok: res.statusCode >= 200 && res.statusCode < 300, status: res.statusCode, host: base.hostname, path: DFI_CFG.probe.path }));
    });
    req.on('timeout', () => { req.destroy(new Error('timeout')); });
    req.on('error', (e) => resolve({ ok: false, status: 0, why: redact(e.message, token) }));
  });
}

// ----------------------------------------------------------------------------- source adapters
// An adapter returns features already projected to the game frame:
//   {coastWays:[{id, closed, tags, pts}], water:[{id, tags, pts}], breakwaters:[{id, tags, pts, closed}], piers:[...],
//    beaches:[{id,pts}], parks:[{id,pts}], landmarks:[...], nodes:{id:{x,y,tags}}, coverage:{s,w,n,e}, source, sourceDate, attribution:[...] }
const P = (g) => g.map(p => { const q = geo.toGame(p.lat, p.lon); return [q.x, q.y]; });
const isClosed = (pts) => pts.length > 3 && hd(pts[0], pts[pts.length - 1]) < 0.05;
function loadOsm() {
  const rd = (n) => { const f = path.join(OSM_DIR, n + '.json'); if (!fs.existsSync(f)) throw new Error('OSM cache missing: ' + f + ' (copy raw Overpass files there, or run --fetch)'); return JSON.parse(fs.readFileSync(f, 'utf8')); };
  const coast = rd('coast'), marine = rd('marine'), lm = rd('landmarks'), green = rd('green');
  const F = { coastWays: [], water: [], breakwaters: [], piers: [], beaches: [], parks: [], landmarks: [], nodes: {}, source: 'osm', attribution: ['© OpenStreetMap contributors, ODbL 1.0 (openstreetmap.org/copyright)'] };
  const wayOf = (e) => ({ id: e.id, tags: e.tags || {}, pts: P(e.geometry) });
  for (const e of coast.elements) if (e.type === 'way' && e.geometry) { const w = wayOf(e); w.closed = isClosed(w.pts); F.coastWays.push(w); }
  for (const e of marine.elements) {
    const t = e.tags || {};
    if (e.type === 'relation') {
      if (t.natural === 'water') for (const m of e.members || []) if (m.role === 'outer' && m.geometry) { const pts = P(m.geometry); if (isClosed(pts)) F.water.push({ id: e.id + ':' + m.ref, tags: t, pts }); }
      continue;
    }
    if (!e.geometry) continue;
    const w = wayOf(e); w.closed = isClosed(w.pts);
    if (t.man_made === 'breakwater' || t.man_made === 'groyne') F.breakwaters.push(w);
    else if (t.man_made === 'pier') F.piers.push(w);
    else if (t.natural === 'water' || t.waterway === 'dock' || t['seamark:type'] === 'harbour_basin') { if (w.closed) F.water.push(w); }
  }
  for (const e of green.elements) {
    if (e.type !== 'way' || !e.geometry) continue;
    const t = e.tags || {}, w = wayOf(e); w.closed = isClosed(w.pts);
    if (!w.closed) continue;
    if (t.natural === 'beach') F.beaches.push(w); else if (t.leisure === 'park') F.parks.push(w);
  }
  for (const e of lm.elements) {
    if (e.type === 'node') { const q = geo.toGame(e.lat, e.lon); F.nodes[e.id] = { x: q.x, y: q.y, tags: e.tags || {} }; }
    else if (e.geometry) F.landmarks.push(wayOf(e));
  }
  // coverage actually fetched (build-scenery.js / --fetch use this box)
  F.coverage = { s: 55.700, w: 12.560, n: 55.740, e: 12.640 };
  F.sourceDate = String((coast.osm3s && coast.osm3s.timestamp_osm_base) || 'unknown').slice(0, 10); // from the data, not the file time: the bake must be reproducible
  return F;
}
function loadDfi() { throw new Error('dataforsyningen: layers are not configured/verified yet (tools/dfi-layers.json); use --source=osm'); }

// ----------------------------------------------------------------------------- geometry helpers
function polyArea(r) { let a = 0; for (let i = 0; i < r.length; i++) { const p = r[i], q = r[(i + 1) % r.length]; a += p[0] * q[1] - q[0] * p[1]; } return a / 2; }
function dpSeg(pts, i0, i1, keep, tolAt) {
  // iterative Douglas-Peucker on pts[i0..i1]
  const stack = [[i0, i1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b <= a + 1) continue;
    const A = pts[a], B = pts[b], dx = B[0] - A[0], dy = B[1] - A[1], L = Math.hypot(dx, dy);
    let md = -1, mi = -1;
    for (let i = a + 1; i < b; i++) {
      const d = L < 1e-9 ? hd(pts[i], A) : Math.abs((pts[i][0] - A[0]) * dy - (pts[i][1] - A[1]) * dx) / L;
      if (d > md) { md = d; mi = i; }
    }
    if (md > tolAt(pts[mi])) { keep[mi] = 1; stack.push([a, mi], [mi, b]); }
  }
}
function simplifyRing(ring, tolAt) {
  const n = ring.length; if (n < 5) return ring;
  let far = 0, fd = -1; for (let i = 1; i < n; i++) { const d = hd(ring[0], ring[i]); if (d > fd) { fd = d; far = i; } }
  const keep = new Uint8Array(n); keep[0] = 1; keep[far] = 1;
  dpSeg(ring, 0, far, keep, tolAt);
  const rest = ring.slice(far).concat([ring[0]]); const keep2 = new Uint8Array(rest.length); keep2[0] = 1; keep2[rest.length - 1] = 1;
  dpSeg(rest, 0, rest.length - 1, keep2, tolAt);
  const out = []; for (let i = 0; i < far; i++) if (keep[i]) out.push(ring[i]);
  for (let i = 0; i < rest.length - 1; i++) if (keep2[i]) out.push(rest[i]);
  return out;
}
const tolAt = (p) => (Math.hypot(p[0], p[1]) < 600 ? 1.5 : 4);

// ----------------------------------------------------------------------------- raster land
const B = GEO_CFG.box, CELL = GEO_CFG.cell || 1;
const NX = Math.round((B.x1 - B.x0) / CELL), NY = Math.round((B.y1 - B.y0) / CELL);
function fillPoly(grid, ring, val, W, H, ox, oy) {
  // scanline, even-odd, cell centres; grid is W x H covering [ox, ox+W*CELL] x [oy, oy+H*CELL]
  let ymin = Infinity, ymax = -Infinity;
  for (const p of ring) { if (p[1] < ymin) ymin = p[1]; if (p[1] > ymax) ymax = p[1]; }
  const j0 = Math.max(0, Math.floor((ymin - oy) / CELL)), j1 = Math.min(H - 1, Math.ceil((ymax - oy) / CELL));
  const xs = [];
  for (let j = j0; j <= j1; j++) {
    const y = oy + (j + 0.5) * CELL; xs.length = 0;
    for (let i = 0, n = ring.length; i < n; i++) {
      const a = ring[i], b = ring[(i + 1) % n];
      if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) xs.push(a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil((xs[k] - ox) / CELL - 0.5)), i1 = Math.min(W - 1, Math.floor((xs[k + 1] - ox) / CELL - 0.5));
      for (let i = i0; i <= i1; i++) grid[j * W + i] = val;
    }
  }
}
// boundary loops of mask==1 cells (land to the right, clockwise on screen). Returns rings of [x,y] in metres.
function traceLoops(mask, W, H, ox, oy) {
  const next = new Map(); // vertex key -> list of outgoing edges [toKey, dirCode]
  const key = (i, j) => j * (W + 1) + i;
  const at = (i, j) => (i < 0 || j < 0 || i >= W || j >= H ? 0 : mask[j * W + i]);
  const addE = (a, b, d) => { const l = next.get(a); if (l) l.push([b, d]); else next.set(a, [[b, d]]); };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    if (!mask[j * W + i]) continue;
    if (!at(i, j - 1)) addE(key(i, j), key(i + 1, j), 0);          // top, east
    if (!at(i + 1, j)) addE(key(i + 1, j), key(i + 1, j + 1), 1);  // right, south
    if (!at(i, j + 1)) addE(key(i + 1, j + 1), key(i, j + 1), 2);  // bottom, west
    if (!at(i - 1, j)) addE(key(i, j + 1), key(i, j), 3);          // left, north
  }
  const loops = [];
  for (const [k0, l0] of next) {
    while (l0.length) {
      const ring = []; let k = k0, e = l0.pop(), dir = e[1];
      let cur = e[0]; ring.push(k0);
      let guard = 0;
      while (cur !== k0 && guard++ < 1e8) {
        ring.push(cur);
        const l = next.get(cur); if (!l || !l.length) break;
        // prefer a right turn (keeps pinch points from joining separate land)
        let pick = 0;
        if (l.length > 1) { for (let q = 0; q < l.length; q++) if (((l[q][1] - dir + 4) % 4) === 1) { pick = q; break; } }
        e = l.splice(pick, 1)[0]; dir = e[1]; cur = e[0];
      }
      // to coordinates, drop collinear vertices
      const pts = ring.map(v => [ox + (v % (W + 1)) * CELL, oy + Math.floor(v / (W + 1)) * CELL]);
      const out = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[(i + pts.length - 1) % pts.length], b = pts[i], c = pts[(i + 1) % pts.length];
        if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) !== 0) out.push(b);
      }
      if (out.length >= 4) loops.push(out);
    }
  }
  return loops;
}
function floodWater(grid, W, H, seeds) {
  // 8-connected flood of water (0) cells from the seeds; returns Uint8 reached
  const seen = new Uint8Array(W * H), stack = [];
  const push = (i, j) => { if (i < 0 || j < 0 || i >= W || j >= H) return; const k = j * W + i; if (grid[k] || seen[k]) return; seen[k] = 1; stack.push(k); };
  for (const [i, j] of seeds) push(i, j);
  while (stack.length) {
    const k = stack.pop(), i = k % W, j = (k / W) | 0;
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) if (di || dj) push(i + di, j + dj);
  }
  return seen;
}

// ----------------------------------------------------------------------------- bake
function chainWays(ways) {
  // join open ways end-to-start into chains (exact vertex match within 0.05 m)
  const pool = ways.map(w => w.pts.slice()), chains = [];
  const same = (a, b) => hd(a, b) < 0.05;
  while (pool.length) {
    let c = pool.pop(), grew = true;
    while (grew) {
      grew = false;
      for (let i = 0; i < pool.length; i++) {
        const w = pool[i];
        if (same(c[c.length - 1], w[0])) { c = c.concat(w.slice(1)); pool.splice(i, 1); grew = true; break; }
        if (same(w[w.length - 1], c[0])) { c = w.concat(c.slice(1)); pool.splice(i, 1); grew = true; break; }
      }
    }
    chains.push(c);
  }
  return chains;
}

function bake(F) {
  const warn = [];
  // 1. land ring from the coastline: the open chain with land on its LEFT (north-up) is closed far to the west (land side)
  const openWays = F.coastWays.filter(w => !w.closed), closedWays = F.coastWays.filter(w => w.closed);
  const chains = chainWays(openWays).sort((a, b) => b.length - a.length);
  const rings = closedWays.map(w => w.pts.slice(0, -1)).filter(r => Math.abs(polyArea(r)) > 400);
  let mainChain = null;
  for (const c of chains) { if (hd(c[0], c[c.length - 1]) < 0.05) rings.push(c.slice(0, -1)); else if (!mainChain) mainChain = c; }
  const W = NX, H = NY, ox = B.x0, oy = B.y0;
  const land = new Uint8Array(W * H);
  if (mainChain) {
    const s = mainChain[0], e = mainChain[mainChain.length - 1], far = Math.min(B.x0, s[0], e[0]) - 20000;
    fillPoly(land, mainChain.concat([[far, e[1]], [far, s[1]]]), 1, W, H, ox, oy);
  } else warn.push('no open coast chain: mainland missing');
  // other open chains (e.g. Lynetteholm, whose coastline leaves and re-enters the cache south of the box): close them with a
  // straight chord when that chord stays outside the world box, and fill them only if they wind with land on the left
  // (OSM rule; in this y-south frame that is a negative shoelace area). Anything else is reported, never silently dropped.
  const outBox = (p) => p[0] < B.x0 || p[0] > B.x1 || p[1] < B.y0 || p[1] > B.y1;
  for (const c of chains) {
    if (c === mainChain || hd(c[0], c[c.length - 1]) < 0.05 || c.every(outBox)) continue;
    const s = c[0], e = c[c.length - 1];
    let chordOut = true; for (let t = 0; t <= 200; t++) if (!outBox([s[0] + (e[0] - s[0]) * t / 200, s[1] + (e[1] - s[1]) * t / 200])) { chordOut = false; break; }
    if (chordOut && polyArea(c) < 0) fillPoly(land, c, 1, W, H, ox, oy);
    else warn.push('open coast chain of ' + c.length + ' points (' + Math.round(s[0]) + ',' + Math.round(s[1]) + ' .. ' + Math.round(e[0]) + ',' + Math.round(e[1]) + ') not used: its closing chord crosses the world box or it does not wind land-left');
  }
  for (const r of rings) fillPoly(land, r, 1, W, H, ox, oy);
  // 2. carve harbour water
  const carve = F.water.map(w => w.pts).concat((OVR.carve || []).map(c => c.poly));
  for (const r of carve) fillPoly(land, r, 0, W, H, ox, oy);
  // 3. keep only sea-connected water (fills ponds, lakes, closed docks): seeds = border water + the override seeds
  const seeds = [];
  for (let i = 0; i < W; i++) { seeds.push([i, 0], [i, H - 1]); }
  for (let j = 0; j < H; j++) { seeds.push([0, j], [W - 1, j]); }
  for (const s of OVR.seaSeeds || []) seeds.push([Math.floor((s[0] - ox) / CELL), Math.floor((s[1] - oy) / CELL)]);
  const sea = floodWater(land, W, H, seeds);
  for (let k = 0; k < W * H; k++) if (!land[k] && !sea[k]) land[k] = 1;
  for (const f of OVR.fillLand || []) fillPoly(land, f.poly, 1, W, H, ox, oy);
  // 4. trace, simplify, classify (mainland = loop containing the club corner, others = islands >= 400 m2)
  const loops = traceLoops(land, W, H, ox, oy).map(r => simplifyRing(r, tolAt).map(p => [r1(p[0]), r1(p[1])]));
  let coast = null; const islands = [];
  const inside = (x, y, r) => U.pointInPoly(x, y, r);
  for (const r of loops.sort((a, b) => Math.abs(polyArea(b)) - Math.abs(polyArea(a)))) {
    if (!coast && inside(-8, 18, r)) { coast = r; continue; }
    if (Math.abs(polyArea(r)) >= 400) islands.push(r);
  }
  if (!coast) throw new Error('bake: no mainland ring contains the club corner (-8,18)');
  // 5. depth bands from the shoreline (distance transform, 3-4 chamfer, play area only)
  const DB = OVR.depthBox; const dw = Math.round((DB.x1 - DB.x0) / CELL), dh = Math.round((DB.y1 - DB.y0) / CELL);
  const dist = new Uint16Array(dw * dh).fill(65000);
  const gi0 = Math.round((DB.x0 - ox) / CELL), gj0 = Math.round((DB.y0 - oy) / CELL);
  for (let j = 0; j < dh; j++) for (let i = 0; i < dw; i++) { const gi = gi0 + i, gj = gj0 + j; if (gi >= 0 && gj >= 0 && gi < W && gj < H && land[gj * W + gi]) dist[j * dw + i] = 0; }
  const rel = (i, j, v) => (i < 0 || j < 0 || i >= dw || j >= dh ? 65000 : dist[j * dw + i] + v);
  for (let j = 0; j < dh; j++) for (let i = 0; i < dw; i++) { const k = j * dw + i; dist[k] = Math.min(dist[k], rel(i - 1, j, 3), rel(i, j - 1, 3), rel(i - 1, j - 1, 4), rel(i + 1, j - 1, 4)); }
  for (let j = dh - 1; j >= 0; j--) for (let i = dw - 1; i >= 0; i--) { const k = j * dw + i; dist[k] = Math.min(dist[k], rel(i + 1, j, 3), rel(i, j + 1, 3), rel(i + 1, j + 1, 4), rel(i - 1, j + 1, 4)); }
  const depth = [];
  // bands are authored in painter's order (last wins): 'near' = water within dist m of land, 'far' = water farther than dist m
  for (const bd of OVR.depthBands || []) {
    const mask = new Uint8Array(dw * dh), lim = bd.dist * 3;
    if (bd.mode === 'far') { for (let k = 0; k < dw * dh; k++) mask[k] = dist[k] > lim ? 1 : 0; } else { for (let k = 0; k < dw * dh; k++) mask[k] = dist[k] <= lim ? 1 : 0; }
    let n = 0;
    for (const r of traceLoops(mask, dw, dh, DB.x0, DB.y0)) {
      if (Math.abs(polyArea(r)) < 400) continue;
      const sr = simplifyRing(r, () => bd.tol || 4).map(p => [r1(p[0]), r1(p[1])]);
      if (sr.length >= 4) depth.push({ id: bd.id + (n ? '-' + n : ''), d: bd.d, poly: sr }), n++;
    }
  }
  // 6. breakwaters from the source (closed = area, open = widened line); ids/kinds/names from the overrides
  const breakwaters = [];
  const inBox = (pts) => pts.some(p => p[0] >= B.x0 && p[0] <= B.x1 && p[1] >= B.y0 && p[1] <= B.y1);
  for (const w of F.breakwaters.slice().sort((a, b) => a.id - b.id)) {
    if (!inBox(w.pts)) continue;
    const ov = (OVR.breakwaterNames || {})[String(w.id)];
    let poly = w.closed ? w.pts.slice(0, -1) : U.strip(w.pts, 10, true);
    if (w.closed && Math.abs(polyArea(poly)) < 30) poly = U.strip(w.pts, 10, true);
    poly = simplifyRing(poly, tolAt).map(p => [r1(p[0]), r1(p[1])]);
    if (poly.length < 3) continue;
    breakwaters.push({ id: ov ? ov.id : 'bw' + w.id, kind: ov ? ov.kind : 'mole', name: ov ? ov.name : (w.tags.name || undefined), poly });
  }
  // 6b. widened strips along source coast vertices (thin moles that the 1 m raster cannot hold, spec 5.1 step 4: >= 6 m)
  for (const st of OVR.coastStrips || []) {
    const w = F.coastWays.find(c => c.id === st.way);
    if (!w) { warn.push('strip ' + st.id + ': coast way ' + st.way + ' not in source'); continue; }
    breakwaters.push({ id: st.id, kind: st.kind, name: st.name, poly: U.strip(w.pts.slice(st.from, st.to + 1), st.width, true).map(p => [r1(p[0]), r1(p[1])]) });
  }
  // 7. piers (marina pontoons etc.) from the source; club jetties come from the placeholders below
  const piers = [];
  for (const w of F.piers.slice().sort((a, b) => a.id - b.id)) {
    if (!inBox(w.pts)) continue;
    const near = w.pts.some(p => Math.hypot(p[0], p[1]) < 1300);
    if (!near) continue;
    let poly = w.closed ? w.pts.slice(0, -1) : U.strip(w.pts, 2.4, false);
    if (w.closed && Math.abs(polyArea(poly)) < 6) poly = U.strip(w.pts, 2.4, false);
    poly = poly.map(p => [r1(p[0]), r1(p[1])]);
    if (poly.length >= 3) piers.push({ id: 'P' + w.id, kind: 'jetty', poly });
  }
  // 8. club kit placeholders (legacy values, re-seated on the pinned club corner: identical coordinates), see overrides
  const LG = KOS.World.global;
  const jetties = LG.jetties.map(j => Object.assign({}, j));
  const clubPiers = LG.piers.filter(p => /^(A|B|C|A-head|C-gangway)$/.test(p.id)).map(p => ({ id: p.id, kind: p.kind, name: p.name, poly: p.map(q => q.slice()) }));
  const clubLm = LG.landmarks.filter(l => ['clubhouse', 'flagpole', 'boatpark', 'container', 'slipway', 'gangway'].includes(l.kind) || (l.kind === 'building' && l.name === 'Bådhal')).map(l => {
    const o = Object.assign({}, l); if (l.kind === 'gangway') { delete o.poly; o.polyOf = 'C-gangway'; } return o;
  });
  // 9. real landmarks, lights, labels, beaches, parks (geo-anchored in the overrides or taken from the source)
  const landmarks = clubLm.slice();
  for (const w of F.beaches) { const c = centroid(w.pts); if (Math.hypot(c[0] + 300, c[1] + 600) < 1100 && Math.abs(polyArea(w.pts)) > 1500) landmarks.push({ kind: 'beach', x: r1(c[0]), y: r1(c[1]), poly: simplifyRing(w.pts.slice(0, -1), tolAt).map(p => [r1(p[0]), r1(p[1])]) }); }
  for (const w of F.parks) { const c = centroid(w.pts); if (Math.hypot(c[0], c[1] + 400) < 1400 && Math.abs(polyArea(w.pts)) > 8000) landmarks.push({ kind: 'park', x: r1(c[0]), y: r1(c[1]), poly: simplifyRing(w.pts.slice(0, -1), tolAt).map(p => [r1(p[0]), r1(p[1])]) }); }
  const chim = F.landmarks.filter(w => w.tags.man_made === 'chimney' && w.tags.height === '102');
  if (chim.length) { const cs = chim.map(w => centroid(w.pts)); const cx = cs.reduce((s, c) => s + c[0], 0) / cs.length, cy = cs.reduce((s, c) => s + c[1], 0) / cs.length; landmarks.push({ kind: 'powerstation', x: r1(cx), y: r1(cy), w: 90, h: 50, rot: 0, name: 'Svanemølleværket' }); }
  for (const w of F.landmarks.filter(w => w.tags.man_made === 'silo' || w.tags.building === 'silo')) { const c = centroid(w.pts), bb = U.bboxOf(w.pts); landmarks.push({ kind: 'silo', x: r1(c[0]), y: r1(c[1]), w: r1(bb.x1 - bb.x0), h: r1(bb.y1 - bb.y0), floors: 17, name: 'The Silo' }); }
  const lights = [];
  for (const L of OVR.lights || []) {
    let x, y;
    if (L.osmNode) { const n = F.nodes[L.osmNode]; if (!n) { warn.push('light ' + L.id + ': osm node ' + L.osmNode + ' not in source'); continue; } x = n.x; y = n.y; } else { const q = geo.toGame(L.lat, L.lon); x = q.x; y = q.y; }
    lights.push({ id: L.id, x: r1(x), y: r1(y), light: L.light, color: L.color, name: L.name });
    if (L.lighthouse) landmarks.push({ kind: 'lighthouse', x: r1(x), y: r1(y), light: L.light, color: L.color });
  }
  const labels = (OVR.labels || []).map(l => { const o = { x: l.x, y: l.y, text: l.text, size: l.size, kind: l.kind }; if (l.rot) o.rot = l.rot; if (l.lat != null) { const q = geo.toGame(l.lat, l.lon); o.x = r1(q.x); o.y = r1(q.y); } return o; });
  for (const z of OVR.depthPolys || []) depth.push({ id: z.id, d: z.d, poly: z.poly });
  // 10. venues (game metres, authored against the baked coast in the overrides) + poi
  const venues = OVR.venues.map(v => JSON.parse(JSON.stringify(v)));
  // named anchors/tune (spec 4.3): until the true values are authored (steps 6-7) the true variant carries the LEGACY values as
  // placeholders, copied from the legacy world; an entry in the overrides (anchors / venue.anchors / venue.tune) wins per top-level key
  const clone = (o) => JSON.parse(JSON.stringify(o || {}));
  const anchors = Object.assign(clone(KOS.World.anchors), clone(OVR.anchors));
  for (const v of venues) {
    const lv = KOS.World.get(v.id);
    v.anchors = Object.assign(clone(lv && lv.anchors), v.anchors || {});
    v.tune = Object.assign(clone(lv && lv.tune), v.tune || {});
  }
  // 11. override sanity: every override feature must touch water/land as intended (warnings only)
  for (const j of jetties) { if (!U.pointInPoly(j.x, j.y, coast)) warn.push('placeholder jetty ' + j.id + ' root is not on land'); }
  const placeholderBerths = LG.berths.map(b => Object.assign({}, b));
  return {
    meta: {
      source: F.source, sourceDate: F.sourceDate, attribution: F.attribution.slice(),
      geo: { origin: GEO_CFG.origin, convergenceDeg: +(geo.g * 180 / Math.PI).toFixed(4), scale: +geo.k.toFixed(6), pin: GEO_CFG.pin },
      coverage: F.coverage, box: B, cell: CELL,
      license: F.source === 'osm' ? 'ODbL 1.0 (derived database); (c) OpenStreetMap contributors; https://www.openstreetmap.org/copyright' : 'see attribution',
      placeholders: 'jetties/berths/slip/club landmarks are the legacy values (step 3 of the spec); depth, buoys, lanes, zones are not yet true',
      warnings: warn,
    },
    coast, islands, breakwaters, piers: clubPiers.concat(piers), depth, defaultDepth: 3.5,
    buoys: [], lights, lanes: [], zones: [],
    landmarks, labels, berths: placeholderBerths, slip: Object.assign({}, LG.slip), jetties, venues,
    poi: OVR.poi, anchors,
  };
}
function centroid(pts) { let x = 0, y = 0; const n = pts.length - 1 || 1; for (let i = 0; i < n; i++) { x += pts[i][0]; y += pts[i][1]; } return [x / n, y / n]; }

// ----------------------------------------------------------------------------- emit
function sortKeys(o) {
  if (Array.isArray(o)) return o.map(sortKeys);
  if (o && typeof o === 'object') { const r = {}; for (const k of Object.keys(o).sort()) if (o[k] !== undefined) r[k] = sortKeys(o[k]); return r; }
  return o;
}
function emit(data) {
  const lic = data.meta.source === 'osm'
    ? '// DATA LICENCE: derived from OpenStreetMap data, (c) OpenStreetMap contributors, licensed under the Open Database Licence (ODbL 1.0),\n// https://www.openstreetmap.org/copyright . This file is a derived database and stays under ODbL. Do NOT make variant \'true\' the default\n// while meta.source === \'osm\' unless tools/world-geo.json has odblAccepted:true (spec section 7).\n'
    : '// DATA LICENCE: see meta.attribution.\n';
  return '// GENERATED by tools/bake-world.js from ' + data.meta.source + ' data. DO NOT EDIT. Re-run: node tools/bake-world.js\n' + lic +
    '// KOS.WorldData.true: the 1:1 georeferenced map of Svanemøllebugten (units = ground metres, x east, y south, north up). Selected by ?world=true.\n' +
    '(function (root) {\n  const KOS = (root.KOS = root.KOS || {});\n  KOS.WorldData = KOS.WorldData || {};\n  KOS.WorldData.true = ' + JSON.stringify(sortKeys(data)) + ';\n})(typeof window !== \'undefined\' ? window : globalThis);\n';
}

// ----------------------------------------------------------------------------- main
async function main() {
  if (flag('probe')) {
    const r = await dfiProbe();
    console.log(r.ok ? 'dataforsyningen: token OK (HTTP ' + r.status + ')' : 'dataforsyningen: token missing or not active (' + (r.status ? 'HTTP ' + r.status : r.why) + ')');
    return r.ok ? 0 : 1;
  }
  if (flag('fetch')) { console.log('--fetch: not run in this build (the OSM cache was copied from the 3D spike). See spec 3 "OSM cache coverage"; use the same polite Overpass pattern as the spike\'s tools/build-scenery.js over the world box + 300 m.'); }
  let src = opt('source');
  if (!src) src = DFI_CFG.verified ? 'dfi' : 'osm';
  let F;
  if (src === 'dfi') {
    const pr = await dfiProbe();
    if (!pr.ok) {
      const msg = 'dataforsyningen: token missing or not active (' + (pr.status ? 'HTTP ' + pr.status : pr.why) + ')';
      if (opt('source') === 'dfi') { console.error(msg); return 1; }
      console.log(msg + ', falling back to OSM cache'); F = loadOsm();
    } else F = loadDfi();
  } else if (src === 'osm') {
    if (flag('check') && !fs.existsSync(path.join(OSM_DIR, 'coast.json'))) { console.log('worldbake: SKIP (no OSM cache in ' + path.relative(ROOT, OSM_DIR) + ')'); return 0; }
    F = loadOsm();
  } else { console.error('unknown --source=' + src); return 2; }
  const data = bake(F);
  const text = emit(data);
  if (flag('check')) {
    const cur = fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8') : '';
    if (cur === text) { console.log('worldbake: OK (' + text.length + ' bytes, source ' + data.meta.source + ')'); return 0; }
    console.error('worldbake: FAIL - js/core/world-true.js differs from a fresh bake (' + cur.length + ' vs ' + text.length + ' bytes). Re-run: node tools/bake-world.js');
    return 1;
  }
  fs.writeFileSync(OUT, text);
  console.log('world-true.js: ' + (text.length / 1024).toFixed(1) + ' KB, source ' + data.meta.source + ', coast ' + data.coast.length + ' pts, islands ' + data.islands.length + ', breakwaters ' + data.breakwaters.length + ', piers ' + data.piers.length + ', depth ' + data.depth.length + ', landmarks ' + data.landmarks.length);
  for (const w of data.meta.warnings) console.log('  warning: ' + w);
  return 0;
}
main().then(c => process.exit(c), e => { console.error(redact(e.stack || e.message, readToken())); process.exit(1); });
