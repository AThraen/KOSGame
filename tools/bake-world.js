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
//   node tools/bake-world.js --fetch-club   (re)fetch tools/data/osm/club.json: buildings + slipways around the club and marina (one polite Overpass call)
//   node tools/bake-world.js --fetch-pre-tunnel   (re)fetch tools/data/osm/coast-pre-tunnel.json: the OSM coastline as of 2023-06-01 (Overpass attic, one polite call)
//   node tools/bake-world.js --derive-restore     print the carve polygons that restore the water the Nordhavn-tunnel construction sites turned into land
//                                           (old-coast water inside overrides.tunnelSites); paste them into overrides.carve (spec 5.8)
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
  // club.json (step 4): buildings + slipways around the club and the marina, game box CLUB_BOX (see --fetch-club)
  F.buildings = []; F.slipways = [];
  {
    const cl = rd('club');
    for (const e of cl.elements) {
      const t = e.tags || {};
      if (e.type === 'node') { const q = geo.toGame(e.lat, e.lon); F.nodes[e.id] = { x: q.x, y: q.y, tags: t }; continue; }
      if (!e.geometry) continue;
      const w = wayOf(e); w.closed = isClosed(w.pts);
      if (t.building && w.closed) F.buildings.push(w); else if (t.leisure === 'slipway' || t.man_made === 'slipway') F.slipways.push(w);
    }
  }
  // coverage actually fetched (build-scenery.js / --fetch use this box)
  F.coverage = { s: 55.700, w: 12.560, n: 55.740, e: 12.640 };
  F.sourceDate = String((coast.osm3s && coast.osm3s.timestamp_osm_base) || 'unknown').slice(0, 10); // from the data, not the file time: the bake must be reproducible
  return F;
}
function loadDfi() { throw new Error('dataforsyningen: layers are not configured/verified yet (tools/dfi-layers.json); use --source=osm'); }

// one polite Overpass call for tools/data/osm/club.json: buildings + slipways in the club/marina game box (OSM, ODbL; cache is git-ignored)
const CLUB_BOX = { x0: -250, y0: -200, x1: 450, y1: 450 };
function fetchClub() {
  const a = geo.toLatLon(CLUB_BOX.x0, CLUB_BOX.y1), b = geo.toLatLon(CLUB_BOX.x1, CLUB_BOX.y0);
  const bb = [a.lat, a.lon, b.lat, b.lon].map(v => v.toFixed(4)).join(',');
  const q = '[out:json][timeout:60];(way["building"](' + bb + ');way["leisure"="slipway"](' + bb + ');way["man_made"="slipway"](' + bb + ');node["leisure"="slipway"](' + bb + '););out geom;';
  const body = 'data=' + encodeURIComponent(q);
  return new Promise((resolve, reject) => {
    const req = https.request({ host: 'overpass-api.de', path: '/api/interpreter', method: 'POST', timeout: 90000, headers: { 'User-Agent': 'kos-bake-world/1 (hobby sailing game, one request)', 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) } }, (res) => {
      const chunks = []; res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const txt = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode !== 200) return reject(new Error('overpass HTTP ' + res.statusCode));
        JSON.parse(txt); fs.mkdirSync(OSM_DIR, { recursive: true }); fs.writeFileSync(path.join(OSM_DIR, 'club.json'), txt); resolve(txt.length);
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout'))); req.on('error', reject); req.end(body);
  });
}

// spec 5.8: the OSM coastline of 2023-06-01, i.e. BEFORE contributors redrew it around the Nordhavn-tunnel construction sites
// (landuse=construction ways in overrides.tunnelSites: the cofferdam is temporary, the harbour is permanent). One polite Overpass attic call.
const PRE_TUNNEL = { file: 'coast-pre-tunnel.json', date: '2023-06-01' };
function fetchPreTunnel() {
  const a = geo.toLatLon(-300, 600), b = geo.toLatLon(500, -150);
  const bb = [a.lat, a.lon, b.lat, b.lon].map(v => v.toFixed(4)).join(',');
  const q = '[out:json][timeout:90][date:"' + PRE_TUNNEL.date + 'T00:00:00Z"];(way["natural"="coastline"](' + bb + '););out geom;';
  return new Promise((resolve, reject) => {
    const req = https.request({ host: 'overpass-api.de', path: '/api/interpreter', method: 'POST', timeout: 100000, headers: { 'User-Agent': 'kos-bake-world/1 (hobby sailing game, one request)', 'Content-Type': 'application/x-www-form-urlencoded' } }, (res) => {
      const chunks = []; res.on('data', c => chunks.push(c));
      res.on('end', () => {
        const txt = Buffer.concat(chunks).toString('utf8');
        if (res.statusCode !== 200) return reject(new Error('overpass HTTP ' + res.statusCode + ' (busy? retry later with a longer wait)'));
        JSON.parse(txt); fs.mkdirSync(OSM_DIR, { recursive: true }); fs.writeFileSync(path.join(OSM_DIR, PRE_TUNNEL.file), txt); resolve(txt.length);
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout'))); req.on('error', reject); req.end('data=' + encodeURIComponent(q));
  });
}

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

// water that the tunnel construction sites hide: inside each site (dilated by 2 m) the water that the 2023 coastline encloses.
// The old coastline is only a partial chain in the cache, so it is used as a WALL: its cells are rasterised at 0.5 m steps (8-connected,
// so a 4-connected flood cannot cross it) and the water is flooded from the site's seed points (known open water inside the site)
// without leaving the dilated site. Returns carve polygons (rings, metres) for overrides.carve. Offline once coast-pre-tunnel.json is cached.
function deriveRestore() {
  const f = path.join(OSM_DIR, PRE_TUNNEL.file);
  if (!fs.existsSync(f)) throw new Error('missing ' + f + ' (run --fetch-pre-tunnel)');
  const old = JSON.parse(fs.readFileSync(f, 'utf8'));
  const W = NX, H = NY, ox = B.x0, oy = B.y0, wall = new Uint8Array(W * H);
  const cell = (p) => [Math.floor((p[0] - ox) / CELL), Math.floor((p[1] - oy) / CELL)];
  for (const e of old.elements) {
    if (e.type !== 'way' || !e.geometry) continue;
    const pts = P(e.geometry);
    for (let i = 0; i + 1 < pts.length; i++) {
      const a = pts[i], b = pts[i + 1], n = Math.max(1, Math.ceil(hd(a, b) / (CELL * 0.5)));
      for (let t = 0; t <= n; t++) { const c = cell([a[0] + (b[0] - a[0]) * t / n, a[1] + (b[1] - a[1]) * t / n]); if (c[0] >= 0 && c[1] >= 0 && c[0] < W && c[1] < H) wall[c[1] * W + c[0]] = 1; }
    }
  }
  const D = 2, grown = new Uint8Array(W * H), seeds = [];
  for (const st of OVR.tunnelSites || []) {
    const site = new Uint8Array(W * H); fillPoly(site, st.poly, 1, W, H, ox, oy);
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) if (site[j * W + i]) for (let dj = -D; dj <= D; dj++) for (let di = -D; di <= D; di++) { const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < W && b < H) grown[b * W + a] = 1; }
    for (const sd of st.seeds || []) seeds.push(cell(sd));
  }
  const mask = new Uint8Array(W * H), stack = [];
  for (const s of seeds) { const k = s[1] * W + s[0]; if (grown[k] && !wall[k] && !mask[k]) { mask[k] = 1; stack.push(k); } }
  while (stack.length) {
    const k = stack.pop(), i = k % W, j = (k - i) / W;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= W || b >= H) continue;
      const q = b * W + a; if (grown[q] && !wall[q] && !mask[q]) { mask[q] = 1; stack.push(q); }
    }
  }
  const out = [];
  for (const r of traceLoops(mask, W, H, ox, oy)) { if (Math.abs(polyArea(r)) < 100) continue; out.push(simplifyRing(r, () => 1.2).map(p => [r1(p[0]), r1(p[1])])); }
  return out;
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
  // 2. carve harbour water (+ the land strip OSM draws for a thin mole: the coast way runs out along one side and back along the other)
  const stripLine = (st) => {
    const w = F.coastWays.find(c => c.id === st.way);
    if (!w) return null;
    let line = w.pts.slice(st.from, st.to + 1);
    if (st.mid) {                                                                         // centre line of the OSM land strip: halfway to the way's return side
      const side = w.pts.slice(st.mid.from, st.mid.to + 1);
      const near = (p) => {
        let b = null, bd = 1e9;
        for (let i = 0; i + 1 < side.length; i++) {
          const ax = side[i][0], ay = side[i][1], dx = side[i + 1][0] - ax, dy = side[i + 1][1] - ay, L = dx * dx + dy * dy;
          const t = L > 0 ? Math.max(0, Math.min(1, ((p[0] - ax) * dx + (p[1] - ay) * dy) / L)) : 0, q = [ax + dx * t, ay + dy * t], d = hd(p, q);
          if (d < bd) { bd = d; b = q; }
        }
        return { q: b, d: bd };
      };
      line = line.map(p => { const n = near(p); return n.d <= st.mid.maxGap ? [(p[0] + n.q[0]) / 2, (p[1] + n.q[1]) / 2] : p; });
    }
    return line;
  };
  const stripCarve = [];
  for (const st of OVR.coastStrips || []) if (st.carve) { const line = stripLine(st); if (line) stripCarve.push(U.strip(line.slice(st.carve.from), st.carve.width, true)); }
  const carve = F.water.map(w => w.pts).concat((OVR.carve || []).map(c => c.poly), stripCarve);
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
    const line = stripLine(st);
    if (!line) { warn.push('strip ' + st.id + ': coast way ' + st.way + ' not in source'); continue; }
    breakwaters.push({ id: st.id, kind: st.kind, name: st.name, style: st.style, poly: U.strip(line, st.width, true).map(p => [r1(p[0]), r1(p[1])]) });
  }
  // 7. piers from the source. Club jetties (overrides.clubJetties) and the five marina pontoon systems (overrides.marinaPiers) get
  //    their game ids; every other pier keeps 'P<osm id>'. All keep the real OSM polygon.
  const clubCfg = {}; for (const c of OVR.clubJetties || []) clubCfg[c.osm] = c;
  const piers = [], pierWays = {};
  for (const w of F.piers.slice().sort((a, b) => a.id - b.id)) {
    if (!inBox(w.pts)) continue;
    const near = w.pts.some(p => Math.hypot(p[0], p[1]) < 1300);
    if (!near) continue;
    let poly = w.closed ? w.pts.slice(0, -1) : U.strip(w.pts, 2.4, false);
    if (w.closed && Math.abs(polyArea(poly)) < 6) poly = U.strip(w.pts, 2.4, false);
    poly = poly.map(p => [r1(p[0]), r1(p[1])]);
    if (poly.length < 3) continue;
    const cc = clubCfg[w.id], mid = (OVR.marinaPiers || {})[String(w.id)];
    const rec = { id: cc ? cc.id : (mid || 'P' + w.id), kind: cc ? cc.kind : 'jetty', poly };
    if (cc && cc.name) rec.name = cc.name;
    piers.push(rec); pierWays[w.id] = rec;
  }
  for (const c of OVR.clubJetties || []) if (!pierWays[c.osm]) warn.push('club jetty ' + c.id + ': OSM way ' + c.osm + ' not in source');
  for (const [wid, id] of Object.entries(OVR.marinaPiers || {})) if (!pierWays[wid]) warn.push('marina pier ' + id + ': OSM way ' + wid + ' not in source');

  // 8. club kit (step 4): jetty descriptors fitted to the real pier polygons, berths on them, the slipway, the club buildings.
  //    Everything is derived from OSM geometry; the overrides only choose WHICH ways play which role (and why).
  const pip = U.pointInPoly;
  const onLand = (x, y) => pip(x, y, coast) || islands.some(r => pip(x, y, r));
  const dir = (h) => [Math.sin(h * Math.PI / 180), -Math.cos(h * Math.PI / 180)];       // heading in degrees, 0 = north
  const nrm = (h) => [Math.cos(h * Math.PI / 180), Math.sin(h * Math.PI / 180)];        // right-hand normal
  const pca = (pts) => {
    let mx = 0, my = 0; for (const p of pts) { mx += p[0]; my += p[1]; } mx /= pts.length; my /= pts.length;
    let sxx = 0, syy = 0, sxy = 0; for (const p of pts) { const dx = p[0] - mx, dy = p[1] - my; sxx += dx * dx; syy += dy * dy; sxy += dx * dy; }
    const th = 0.5 * Math.atan2(2 * sxy, sxx - syy); return { cx: mx, cy: my, ux: Math.cos(th), uy: Math.sin(th) };
  };
  // rectangle-ish overlap between two polygons (vertex containment or edge crossing); used for berth hulls vs piers
  const segX = (a, b, c, d) => { const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0; };
  const overlap = (A, Bp) => {
    for (const p of A) if (pip(p[0], p[1], Bp)) return true;
    for (const p of Bp) if (pip(p[0], p[1], A)) return true;
    for (let i = 0; i < A.length; i++) for (let j = 0; j < Bp.length; j++) if (segX(A[i], A[(i + 1) % A.length], Bp[j], Bp[(j + 1) % Bp.length])) return true;
    return false;
  };
  // fit {x, y (root, 1 m inland of the shoreline), hdg, len, wid} to the water part of a pier polygon (PCA axis; wid = lateral extent of the
  // water vertices, so a boat laid against the face never overlaps the real polygon; the root end is the end nearer the coast)
  const jettyDesc = (cfg, poly) => {
    let pts = cfg.fit ? cfg.fit.map(i => poly[i]) : poly;
    const wv = pts.filter(p => !onLand(p[0], p[1])); if (wv.length >= 3) pts = wv;
    const a = pca(pts); let ux = a.ux, uy = a.uy;
    const us = pts.map(p => (p[0] - a.cx) * ux + (p[1] - a.cy) * uy), u0 = Math.min.apply(null, us), u1 = Math.max.apply(null, us);
    const e0 = [a.cx + ux * u0, a.cy + uy * u0], e1 = [a.cx + ux * u1, a.cy + uy * u1];
    const dist = (e) => { let b = 1e9; for (let i = 0, j = coast.length - 1; i < coast.length; j = i++) { const ax = coast[j][0], ay = coast[j][1], dx = coast[i][0] - ax, dy = coast[i][1] - ay, L = dx * dx + dy * dy; let t = L > 0 ? ((e[0] - ax) * dx + (e[1] - ay) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); b = Math.min(b, Math.hypot(ax + dx * t - e[0], ay + dy * t - e[1])); } return b; };
    if (dist(e1) < dist(e0)) { ux = -ux; uy = -uy; }                                      // axis now points from the coast end to the free end
    const vs = pts.map(p => -(p[0] - a.cx) * uy + (p[1] - a.cy) * ux), v0 = Math.min.apply(null, vs), v1 = Math.max.apply(null, vs), vm = (v0 + v1) / 2;
    const ps = pts.map(p => (p[0] - a.cx) * ux + (p[1] - a.cy) * uy), tipS = Math.max.apply(null, ps);
    const ox = a.cx - uy * vm, oy2 = a.cy + ux * vm;                                      // centreline origin (lateral offset removed)
    let rootS, shoreS = 1;
    if (cfg.noShore) { rootS = Math.min.apply(null, ps); shoreS = 0; }                    // free-standing pontoon: root = its end nearer the coast
    else { let s0 = tipS; while (s0 > tipS - 60 && !onLand(ox + ux * s0, oy2 + uy * s0)) s0 -= 0.05; rootS = s0 - 1; }   // first land walking from the tip inwards, 1 m inland of the shoreline
    const hdg = Math.atan2(ux, -uy) * 180 / Math.PI;
    return { x: r1(ox + ux * rootS), y: r1(oy2 + uy * rootS), hdg: r1(hdg), len: r1(tipS - rootS), wid: r1(v1 - v0), shoreS };
  };
  // berths alongside a jetty: bow out, hull len x beam, centred `off` from the centreline, first slot where the whole hull is water and
  // clear of every pier (the jetty's own polygon included); next slot one hull length + 0.4 m further
  const allPierPolys = piers.map(p => p.poly), placed = [];
  const mkBerths = (j, cfg, names) => {
    const out = [], sides = cfg.sides || ['R', 'L'], d = dir(j.hdg), n = nrm(j.hdg), h = j.hdg * Math.PI / 180;
    const slots = { R: [], L: [] };
    for (const side of sides) {
      const sg = side === 'R' ? 1 : -1; let s = j.shoreS + (cfg.headMargin == null ? 0.6 : cfg.headMargin) + cfg.len / 2;
      while (s + cfg.len / 2 <= j.len - (cfg.tipMargin == null ? 0.3 : cfg.tipMargin) && slots[side].length < (cfg.max || 99)) {
        let ok = null;
        for (let off = j.wid / 2 + cfg.beam / 2 + 0.25; off < j.wid / 2 + cfg.beam / 2 + 2.2; off += 0.1) {
          const cx = j.x + d[0] * s + n[0] * off * sg, cy = j.y + d[1] * s + n[1] * off * sg, hull = U.rectAt(cx, cy, cfg.len, cfg.beam, j.hdg - 90);
          const wet = hull.every(p => !onLand(p[0], p[1])) && !onLand(cx, cy);
          if (wet && !allPierPolys.some(pp => overlap(hull, pp)) && !placed.some(pp => overlap(hull, pp))) { ok = { x: r2(cx), y: r2(cy), off: r2(off), hull }; break; }
        }
        if (ok) { slots[side].push({ s: r2(s), x: ok.x, y: ok.y }); placed.push(ok.hull); s += cfg.len + 0.4; } else s += 0.2;
      }
    }
    const n2 = Math.max(slots.R.length, slots.L.length);
    for (let i = 0; i < n2; i++) for (const side of ['R', 'L']) {
      const sl = slots[side][i]; if (!sl) continue;
      out.push({ id: '', name: names[out.length % names.length], jetty: j.id, x: sl.x, y: sl.y, heading: +h.toFixed(4), len: cfg.len, beam: cfg.beam, side: side === 'R' ? 'port' : 'starboard' });
    }
    return out;
  };
  const r2 = (n) => Math.round(n * 100) / 100;
  const jetties = [], berths = [];
  for (const c of OVR.clubJetties || []) {
    const rec = pierWays[c.osm]; if (!rec || c.scenery) continue;
    const j = Object.assign({ id: c.id }, jettyDesc(c, rec.poly), { name: c.name, kind: c.kind });
    if (!onLand(j.x, j.y)) warn.push('club jetty ' + c.id + ': fitted root is not on land');
    jetties.push(j);
    if (c.berths) { const bs = mkBerths(j, c.berths, c.berths.names); const cnt = {}; for (const b of bs) { cnt[c.id] = (cnt[c.id] || 0) + 1; b.id = c.id + cnt[c.id]; } berths.push.apply(berths, bs); }
  }
  // the marina box-berth row (a GUESS, see the overrides): the spine of one comb pontoon as a dock face, plus the box slots between its fingers
  if (OVR.boxRow) {
    const br = OVR.boxRow, rec = pierWays[Object.keys(OVR.marinaPiers).find(k => OVR.marinaPiers[k] === br.pier)];
    if (rec) {
      const spine = jettyDesc({ noShore: true }, rec.poly), h = spine.hdg, d = dir(h), n = nrm(h), sg = br.side === 'R' ? 1 : -1;
      // jettyDesc measures wid over all vertices (the fingers): re-measure the spine from the vertices close to the axis
      const near = rec.poly.map(p => ({ s: (p[0] - spine.x) * d[0] + (p[1] - spine.y) * d[1], v: (p[0] - spine.x) * n[0] + (p[1] - spine.y) * n[1] })).filter(q => Math.abs(q.v) < 2.1);
      const med = (arr) => arr.slice().sort((p, q) => p - q)[arr.length >> 1], v0 = med(near.map(q => q.v).filter(v => v < 0)), v1 = med(near.map(q => q.v).filter(v => v >= 0));   // spine edges = median of the vertices on each side
      const sp = Object.assign({}, spine, { id: br.pier, x: r1(spine.x + n[0] * (v0 + v1) / 2), y: r1(spine.y + n[1] * (v0 + v1) / 2), wid: r1(v1 - v0), kind: 'jetty', shoreS: 0 });
      // spine root: the polygon's end nearest the coast was chosen by jettyDesc and moved 1 m inland; the spine here starts at that end
      const fv = rec.poly.map(p => ({ s: (p[0] - sp.x) * d[0] + (p[1] - sp.y) * d[1], v: ((p[0] - sp.x) * n[0] + (p[1] - sp.y) * n[1]) * sg })).filter(q => q.v > sp.wid / 2 + 3);
      fv.sort((a, b) => a.s - b.s);
      const fingers = []; for (const q of fv) { const f = fingers[fingers.length - 1]; if (f && q.s - f.s1 < 1.2) { f.s1 = q.s; f.n++; f.vmax = Math.max(f.vmax, q.v); f.sum += q.s; } else fingers.push({ s0: q.s, s1: q.s, n: 1, vmax: q.v, sum: q.s }); }
      const fc = fingers.map(f => (f.s0 + f.s1) / 2), slots = [], gaps = [];
      for (let i = 0; i + 1 < fc.length; i++) { const g = fc[i + 1] - fc[i]; if (g >= 3.5 && g <= 9) { slots.push(r1((fc[i] + fc[i + 1]) / 2)); gaps.push(g); } }
      gaps.sort((a, b) => a - b);
      sp.box = { side: br.side, guess: true, fingerLen: r1(med(fingers.map(f => f.vmax)) - sp.wid / 2), pitch: r1(gaps[gaps.length >> 1] || 0), slots };
      jetties.push(sp);
    } else warn.push('boxRow: marina pier ' + br.pier + ' not in source');
  }
  // slipway: the OSM node sits on the root of the dinghy jetty, so the ramp is centred on the override point (shore gap between jetties A and D);
  // heading = outward normal of the coast there (towards the water); the ramp polygon is a rectangle running inland from the shoreline
  let slip, slipPoly;
  {
    const S = OVR.slip, nd = F.nodes[S.osmNode];
    if (!nd) warn.push('slip: OSM node ' + S.osmNode + ' not in source');
    let best = { d: 1e9 }; for (let i = 0, j = coast.length - 1; i < coast.length; j = i++) { const ax = coast[j][0], ay = coast[j][1], dx = coast[i][0] - ax, dy = coast[i][1] - ay, L = dx * dx + dy * dy; let t = L > 0 ? ((S.at[0] - ax) * dx + (S.at[1] - ay) * dy) / L : 0; t = Math.max(0, Math.min(1, t)); const qx = ax + dx * t, qy = ay + dy * t, dd = Math.hypot(qx - S.at[0], qy - S.at[1]); if (dd < best.d) best = { d: dd, qx, qy, tx: dx / Math.sqrt(L), ty: dy / Math.sqrt(L) }; }
    let nx = best.ty, ny = -best.tx; if (onLand(best.qx + nx * 3, best.qy + ny * 3)) { nx = -nx; ny = -ny; }
    const hdg = Math.atan2(nx, -ny);
    slip = { x: r1(best.qx + nx * 0.6), y: r1(best.qy + ny * 0.6), heading: +hdg.toFixed(4) };
    slipPoly = U.rectFrom(best.qx - nx * S.rampLen, best.qy - ny * S.rampLen, hdg * 180 / Math.PI, S.rampLen + 0.4, S.rampWid).map(p => [r1(p[0]), r1(p[1])]);
    slip.snapped = r1(best.d);
  }
  // club buildings and the other buildings on Svaneknoppen: oriented bounding rectangle of each real footprint (the renderer draws w x h x rot)
  const hull2 = (pts) => { pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]); const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]); const lo = [], up = []; for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop(); lo.push(p); } for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 0) up.pop(); up.push(p); } up.pop(); lo.pop(); return lo.concat(up); };
  const obb = (pts) => {
    const H = hull2(pts); let best = null;
    for (let i = 0; i < H.length; i++) {
      const a = H[i], b = H[(i + 1) % H.length], th = Math.atan2(b[1] - a[1], b[0] - a[0]), c = Math.cos(th), s = Math.sin(th);
      let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      for (const p of H) { const u = p[0] * c + p[1] * s, v = -p[0] * s + p[1] * c; x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); }
      const area = (x1 - x0) * (y1 - y0);
      if (!best || area < best.area - 1e-9) best = { area, th, c, s, x0, x1, y0, y1 };
    }
    let w = best.x1 - best.x0, h = best.y1 - best.y0, th = best.th;
    const mu = (best.x0 + best.x1) / 2, mv = (best.y0 + best.y1) / 2;
    if (h > w) { const t = w; w = h; h = t; th += Math.PI / 2; }
    let rot = th * 180 / Math.PI; while (rot > 90) rot -= 180; while (rot <= -90) rot += 180;
    return { x: r1(mu * best.c - mv * best.s), y: r1(mu * best.s + mv * best.c), w: r1(w), h: r1(h), rot: r1(rot) };
  };
  const clubLm = [];
  const bById = {}; for (const b of F.buildings) bById[b.id] = b;
  const claimed = {};
  for (const cb of OVR.clubBuildings || []) {
    const b = bById[cb.osm]; if (!b) { warn.push('club building ' + cb.osm + ' not in source'); continue; }
    claimed[cb.osm] = 1;
    const o = Object.assign({ kind: cb.kind }, obb(b.pts.slice(0, -1)));
    if (cb.name) o.name = cb.name; if (cb.color) o.color = cb.color; if (cb.floors) o.floors = cb.floors; o.osm = cb.osm; if (cb.role) o.role = cb.role;
    clubLm.push(o);
  }
  const bx = OVR.buildingBox; let nOther = 0;
  for (const b of F.buildings.slice().sort((p, q) => p.id - q.id)) {
    if (claimed[b.id]) continue;
    const c = centroid(b.pts); if (c[0] < bx.x0 || c[0] > bx.x1 || c[1] < bx.y0 || c[1] > bx.y1) continue;
    const o = obb(b.pts.slice(0, -1)); if (o.w * o.h < 12) continue;
    clubLm.push(Object.assign({ kind: 'building', osm: b.id }, o)); nOther++;
  }
  clubLm.push({ kind: 'slipway', poly: slipPoly, heading: slip.heading, x: slip.x, y: slip.y });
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
  for (const j of jetties) { if (j.shoreS && !onLand(j.x, j.y)) warn.push('jetty ' + j.id + ' root is not on land'); }
  const marinaN = piers.filter(p => /^M[1-5]$/.test(p.id)).length, marinaAll = piers.filter(p => { const c = centroid(p.poly.concat([p.poly[0]])); return c[0] > -160 && c[0] < 300 && c[1] > 100 && c[1] < 470; }).length;
  return {
    meta: {
      source: F.source, sourceDate: F.sourceDate, attribution: F.attribution.slice(),
      geo: { origin: GEO_CFG.origin, convergenceDeg: +(geo.g * 180 / Math.PI).toFixed(4), scale: +geo.k.toFixed(6), pin: GEO_CFG.pin },
      coverage: F.coverage, box: B, cell: CELL,
      license: F.source === 'osm' ? 'ODbL 1.0 (derived database); (c) OpenStreetMap contributors; https://www.openstreetmap.org/copyright' : 'see attribution',
      placeholders: 'depth, buoys, lanes, zones and the anchors tables are not yet true (steps 5-7 of the spec); club jetties, berths, slip, club buildings and the marina pontoons are real (step 4)',
      club: { jetties: jetties.map(j => j.id), berths: berths.length, buildings: clubLm.filter(l => l.kind !== 'slipway').length, otherBuildings: nOther, marinaPontoonSystems: marinaN, marinaPiersInBasin: marinaAll, slipSnapM: slip.snapped },
      warnings: warn,
    },
    coast, islands, breakwaters, piers, depth, defaultDepth: 3.5,
    buoys: [], lights, lanes: [], zones: [],
    landmarks, labels, berths, slip: { x: slip.x, y: slip.y, heading: slip.heading }, jetties, venues,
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
    ? '// DATA LICENCE: derived from OpenStreetMap data, (c) OpenStreetMap contributors, licensed under the Open Database Licence (ODbL 1.0),\n// https://www.openstreetmap.org/copyright . This file is a derived database and stays under ODbL. The test site (*.github.io) defaults to variant \'true\' (js/core/world.js\n// defaultVariantFor); production (spil.kossejlsport.dk) keeps \'legacy\' while meta.source === \'osm\' and tools/world-geo.json has\n// odblAccepted:false (spec section 7 and 4.2).\n'
    : '// DATA LICENCE: see meta.attribution.\n';
  return '// GENERATED by tools/bake-world.js from ' + data.meta.source + ' data. DO NOT EDIT. Re-run: node tools/bake-world.js\n' + lic +
    '// KOS.WorldData.true: the 1:1 georeferenced map of Svanemøllebugten (units = ground metres, x east, y south, north up). Selected by\n' +
    '// KOS.World.variantFor (js/core/world.js): ?world=true, then localStorage kos.world, then the test-site default (*.github.io).\n' +
    '(function (root) {\n  const KOS = (root.KOS = root.KOS || {});\n  KOS.WorldData = KOS.WorldData || {};\n  KOS.WorldData.true = ' + JSON.stringify(sortKeys(data)) + ';\n})(typeof window !== \'undefined\' ? window : globalThis);\n';
}

// ----------------------------------------------------------------------------- main
async function main() {
  if (flag('probe')) {
    const r = await dfiProbe();
    console.log(r.ok ? 'dataforsyningen: token OK (HTTP ' + r.status + ')' : 'dataforsyningen: token missing or not active (' + (r.status ? 'HTTP ' + r.status : r.why) + ')');
    return r.ok ? 0 : 1;
  }
  if (flag('fetch-pre-tunnel')) { const n = await fetchPreTunnel(); console.log(PRE_TUNNEL.file + ' refreshed (' + n + ' bytes)'); }
  if (flag('derive-restore')) { console.log(JSON.stringify(deriveRestore())); return 0; }
  if (flag('fetch-club')) { const n = await fetchClub(); console.log('club.json refreshed (' + n + ' bytes)'); }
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
