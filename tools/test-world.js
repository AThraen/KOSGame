// KØS SEJL — tools/test-world.js  (suite 'world', node only, fast)
// Geo frame, variant flag, legacy-unchanged guard, true-variant structure, token hygiene of the bake tool.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn } = require('child_process');
const ROOT = path.resolve(__dirname, '..');
delete process.env.KOS_WORLD; // the default must be legacy
const KOS = require('./harness').load();
const W = KOS.World, G = KOS.Geo;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.error('  FAIL ' + m); } };
const near = (a, b, tol, m) => ok(Math.abs(a - b) <= tol, m + ' (got ' + a + ', want ' + b + ' +-' + tol + ')');

// ---- 1. geo (js/core/geo.js)
{
  const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'world-geo.json'), 'utf8'));
  const geo = G.make(cfg.origin);
  near(geo.g * 180 / Math.PI, 2.966, 0.01, 'meridian convergence at the origin (deg)');
  near(geo.k, 1.00022, 0.00001, 'UTM point scale at the origin');
  const o = geo.toGame(cfg.origin.lat, cfg.origin.lon); near(o.x, 0, 1e-6, 'origin x'); near(o.y, 0, 1e-6, 'origin y');
  // round trip at the world corners, < 1 mm
  const b = cfg.box;
  let worst = 0;
  for (const [x, y] of [[b.x0, b.y0], [b.x1, b.y0], [b.x0, b.y1], [b.x1, b.y1], [0, 0], [-8, 18], [1234.5, -987.6]]) {
    const ll = geo.toLatLon(x, y), q = geo.toGame(ll.lat, ll.lon);
    worst = Math.max(worst, Math.hypot(q.x - x, q.y - y));
  }
  ok(worst < 0.001, 'round trip game -> lat/lon -> game under 1 mm at the world corners (worst ' + worst.toExponential(2) + ' m)');
  // pin: the club-corner coast vertex keeps its legacy game position (-8, 18)
  const c = geo.toGame(cfg.pin.lat, cfg.pin.lon);
  near(c.x, cfg.pin.game[0], 0.01, 'pinned club corner x'); near(c.y, cfg.pin.game[1], 0.01, 'pinned club corner y');
  // true north: a point due north of the origin maps to x ~ 0, y ~ -d (game y is south)
  const n = geo.toGame(cfg.origin.lat + 0.01, cfg.origin.lon);
  near(n.x, 0, 1, 'due north of the origin has x ~ 0'); near(n.y, -1111.9, 3, 'due north 0.01 deg = about 1112 m');
  // independent reference: Snyder / Redfearn series for UTM (GRS80), different code path, pinned for the club corner
  function redfearn(latDeg, lonDeg) {
    const a = 6378137, f = 1 / 298.257222101, k0 = 0.9996, e2 = f * (2 - f), ep2 = e2 / (1 - e2);
    const phi = latDeg * Math.PI / 180, lam0 = 9 * Math.PI / 180, dl = lonDeg * Math.PI / 180 - lam0;
    const N = a / Math.sqrt(1 - e2 * Math.sin(phi) ** 2), T = Math.tan(phi) ** 2, C = ep2 * Math.cos(phi) ** 2, A = dl * Math.cos(phi);
    const M = a * ((1 - e2 / 4 - 3 * e2 ** 2 / 64 - 5 * e2 ** 3 / 256) * phi - (3 * e2 / 8 + 3 * e2 ** 2 / 32 + 45 * e2 ** 3 / 1024) * Math.sin(2 * phi) + (15 * e2 ** 2 / 256 + 45 * e2 ** 3 / 1024) * Math.sin(4 * phi) - (35 * e2 ** 3 / 3072) * Math.sin(6 * phi));
    const E = 500000 + k0 * N * (A + (1 - T + C) * A ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5 / 120);
    const Nn = k0 * (M + N * Math.tan(phi) * (A * A / 2 + (5 - T + 9 * C + 4 * C * C) * A ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6 / 720));
    return { E, N: Nn };
  }
  const u = G.toUTM(cfg.pin.lat, cfg.pin.lon), r = redfearn(cfg.pin.lat, cfg.pin.lon);
  near(u.E, r.E, 0.01, 'UTM32 easting vs independent Redfearn series (club corner)'); near(u.N, r.N, 0.01, 'UTM32 northing vs independent Redfearn series (club corner)');
  // pinned value (computed once from the Redfearn series above): club corner E 725335.44 N 6180540.66
  near(u.E, 725335.44, 0.02, 'pinned UTM32 easting of the club corner'); near(u.N, 6180540.66, 0.02, 'pinned UTM32 northing of the club corner');
  // runtime geo on the true variant is the same transform as the bake's
  W.use('true'); ok(W.geo && Math.abs(W.geo.toGame(cfg.pin.lat, cfg.pin.lon).x + 8) < 0.01, 'KOS.World.geo is live on the true variant'); W.use('legacy');
  ok(W.geo === null, 'KOS.World.geo is null on legacy (its frame is not georeferenced)');
}

// ---- 2. legacy is unchanged (hash of every venue's data, recorded from main before the data/engine split)
function legacyHash() {
  const ser = JSON.stringify({ ids: W.ids, v: W.ids.map(i => { const v = W.venues[i]; return [v.id, v.land, v.piers.map(p => [p.id, p.kind, p.name, p]), v.breakwaters.map(p => [p.id, p.kind, p.name, p]), v.depth, v.buoys, v.lights, v.labels, v.berths, v.slip, v.spawn, v.landmarks, v.lanes, v.zones, v.courseArea, v.info, v.bounds]; }), poi: W.poi, g: Object.keys(W.global).filter(k => k !== 'islands').map(k => W.global[k]) });
  return crypto.createHash('sha1').update(ser).digest('hex') + ' ' + ser.length;
}
{
  const LEGACY = '0aab4b1306b0c54dead3db1b5468dca42a0d0b39 116425';
  ok(W.variant === 'legacy', 'default variant is legacy');
  ok(legacyHash() === LEGACY, 'legacy world data is byte-identical to main (' + legacyHash() + ')');
  const same = W; W.use('true'); ok(KOS.World === same && W.variant === 'true', 'use("true") switches on the same KOS.World object'); W.use('legacy');
  ok(W.variant === 'legacy' && legacyHash() === LEGACY, 'use("legacy") restores the legacy world exactly');
  ok(typeof W.chanX === 'function' && W.chanX(0) === 610, 'chanX kept');
}

// ---- 3. true variant structure
{
  const T = KOS.WorldData.true;
  ok(T && T.meta && T.meta.source, 'KOS.WorldData.true present with meta.source');
  ok(T.meta.source !== 'osm' || !KOS.World.variant || W.variant === 'legacy', 'default stays legacy while meta.source is osm (ODbL gate)');
  const txt = fs.readFileSync(path.join(ROOT, 'js', 'core', 'world-true.js'), 'utf8');
  ok(txt.length < 150 * 1024, 'world-true.js under the 150 KB budget (' + (txt.length / 1024).toFixed(1) + ' KB)');
  ok(T.meta.source !== 'osm' || /ODbL/.test(txt.slice(0, 700)), 'OSM-derived world-true.js carries the ODbL header');
  ok(T.meta.attribution.length > 0, 'meta.attribution present');
  W.use('true');
  const g = W.global, U = W.util;
  ok(U.pointInPoly(-8, 18, g.coast) && U.pointInPoly(60, 60, g.coast), 'club corner and club house are on the mainland');
  ok(!U.pointInPoly(-100, -300, g.coast), 'open bay is water');
  ok(g.islands.length >= 1, 'islands present (' + g.islands.length + ')');
  for (const id of ['island', 'mole']) ok(g.breakwaters.some(b => b.id === id), 'breakwater ' + id + ' exists');
  for (const id of ['A', 'B', 'C']) ok(g.jetties.some(j => j.id === id), 'jetty ' + id + ' placeholder exists');
  ok(W.ids.join() === 'bay,pier,harbor,sound', 'venue ids ' + W.ids.join());
  for (const id of W.ids) {
    const v = W.get(id), s = v.spawn;
    ok(!W.isSolid(v, s.x, s.y) && W.depthAt(v, s.x, s.y) >= 0.8, 'true ' + id + ' spawn is water >= 0.8 m (depth ' + W.depthAt(v, s.x, s.y) + ')');
    ok(v.bounds.x1 > v.bounds.x0 && v.bounds.y1 > v.bounds.y0, id + ' bounds sane');
  }
  const sd = W.get('sound'); ok(W.nearestShore(sd, sd.courseArea.x, sd.courseArea.y).d >= 600 && W.depthAt(sd, sd.courseArea.x, sd.courseArea.y) >= 5.2, 'sound course circle centre is >= 600 m from land in >= 5.2 m');
  // every venue's bounds inside the covered area (spec 6): coverage lat/lon box -> game
  const cv = T.meta.coverage, geo = W.geo;
  const corners = [[cv.s, cv.w], [cv.s, cv.e], [cv.n, cv.w], [cv.n, cv.e]].map(p => geo.toGame(p[0], p[1]));
  const cx0 = Math.max(corners[0].x, corners[2].x), cx1 = Math.min(corners[1].x, corners[3].x), cy0 = Math.max(corners[2].y, corners[3].y), cy1 = Math.min(corners[0].y, corners[1].y);
  for (const id of W.ids) { const b = W.get(id).bounds; ok(b.x0 >= cx0 && b.x1 <= cx1 && b.y0 >= cy0 && b.y1 <= cy1, id + ' bounds lie inside the source coverage'); }
  // hit() shape
  const h = W.hit('bay', -8, 18, 2, 1);
  ok(h && h.type === 'land' && 'nx' in h && 'ny' in h && 'depth' in h && 'd' in h, 'hit() on the true land returns the usual shape');
  ok(W.hit('bay', -60, -300, 2, 1) === null, 'hit() in open water is null');
  // the real basin is about 280 m wide, the legacy one 560 m: sanity of the scale (west wall to island breakwater, along y = -40)
  let xw = null; for (let x = -400; x < 0; x += 1) if (!W.isLand('pier', x, -40)) { xw = x; break; }
  ok(xw !== null && xw > -330 && xw < -240, 'club basin west wall at y=-40 is at x ~ ' + xw + ' (legacy -556)');
  W.use('legacy');
}

// ---- 3b. named anchors and tune values (spec 4.3): API, structure on both variants, missing-anchor behaviour
{
  const isPt = (p) => Array.isArray(p) ? p.length >= 2 && p.every(Number.isFinite) : p && Number.isFinite(p.x) && Number.isFinite(p.y);
  const plain = (o, path) => { // anchors are plain data: no functions, no NaN, no cycles
    if (o === null || ['string', 'boolean'].includes(typeof o)) return true;
    if (typeof o === 'number') return Number.isFinite(o);
    if (Array.isArray(o)) return o.every((v, i) => plain(v, path + '[' + i + ']'));
    if (typeof o === 'object') return Object.keys(o).every(k => plain(o[k], path + '.' + k));
    return false;
  };
  const canon = (o) => JSON.stringify(o, (k, v) => (v && typeof v === 'object' && !Array.isArray(v)) ? Object.keys(v).sort().reduce((r, kk) => (r[kk] = v[kk], r), {}) : v); // key order is not significant (the bake sorts keys)
  W.use('legacy');
  const legPt = {}; for (const id of W.ids) for (const k of Object.keys(W.get(id).anchors)) legPt[id + '.' + k] = canon(W.get(id).anchors[k]);
  for (const variant of ['legacy', 'true']) {
    W.use(variant);
    const tag = variant + ': ';
    ok(W.anchors && typeof W.anchors === 'object' && !Array.isArray(W.anchors), tag + 'KOS.World.anchors is an object');
    ok(plain(W.anchors, 'anchors'), tag + 'global anchors are plain data');
    ok(Object.isFrozen(W.anchors), tag + 'global anchors are frozen (read-only)');
    for (const id of W.ids) {
      const v = W.get(id);
      ok(v.anchors && typeof v.anchors === 'object' && v.tune && typeof v.tune === 'object', tag + id + ' has anchors and tune tables');
      ok(plain(v.anchors, id) && plain(v.tune, id), tag + id + ' anchors/tune are plain data');
      ok(Object.isFrozen(v.anchors) && Object.isFrozen(v.tune), tag + id + ' anchors/tune are frozen');
      // any anchor that is a point must be water (spec 6 anchor sanity), unless marked onLand; checked for the entries that look like points
      for (const k of Object.keys(v.anchors)) {
        const a = v.anchors[k];
        if (a && typeof a === 'object' && !Array.isArray(a) && isPt(a) && !a.onLand && !(variant === 'true' && legPt[id + '.' + k] === canon(a))) ok(!W.isSolid(v, a.x, a.y), tag + id + '.' + k + ' point is not solid');
      }
    }
    // API behaviour
    const m0 = W.misses.length;
    let threw = null; try { W.anchor('bay', '__no_such_anchor__'); } catch (e) { threw = e; }
    ok(threw && /missing anchor "bay.__no_such_anchor__"/.test(threw.message) && threw.message.includes(variant), tag + 'a missing anchor throws a clear error');
    threw = null; try { W.tune('pier', 'nope'); } catch (e) { threw = e; }
    ok(threw && /missing tune "pier.nope"/.test(threw.message), tag + 'a missing tune value throws');
    threw = null; try { W.anchor('nowhere', 'x'); } catch (e) { threw = e; }
    ok(threw && /missing anchor "nowhere.x"/.test(threw.message), tag + 'an unknown venue throws, not a TypeError');
    ok(W.misses.length === m0, tag + 'a throw is not recorded as a fallback');
    const fb = { x: 1, y: 2 };
    ok(W.anchor('bay', '__no_such_anchor__', fb) === fb && W.misses.length === m0 + 1 && W.misses[m0].name === '__no_such_anchor__' && W.misses[m0].variant === variant, tag + 'a fallback is returned AND recorded in KOS.World.misses (silent fallbacks are flagged)');
    ok(W.tune('bay', 'nope', 0) === 0 && W.misses.length === m0 + 2, tag + 'a falsy fallback (0) is honoured and recorded');
    ok(W.hasAnchor('bay', '__no_such_anchor__') === false && W.hasAnchor('global', 'a.b.c') === false, tag + 'hasAnchor is false for missing names');
    W.misses.length = 0;
  }
  // dotted names, global scope and venue objects resolve on an injected table (the real tables are empty until the mode commits fill them)
  W.use('legacy');
  const gT = W.anchors, bT = W.get('bay').anchors, tT = W.get('bay').tune;
  W.anchors = { channel: { p: [1, 2], hw: 40 }, hub: { focus: { x: 5, y: 6 } } }; W.get('bay').anchors = { swim: { spawn: { x: 3, y: 4 } } }; W.get('bay').tune = { maxB: 240 };
  ok(W.anchor('global', 'channel.hw') === 40 && W.anchor(null, 'hub.focus').y === 6, 'dotted names resolve in the global scope');
  ok(W.anchor('bay', 'swim.spawn').x === 3 && W.anchor(W.get('bay'), 'swim.spawn').y === 4, 'dotted names resolve on a venue (id or object)');
  ok(W.tune('bay', 'maxB') === 240 && W.hasAnchor('bay', 'swim.spawn') && W.hasAnchor('global', 'channel.p'), 'tune and hasAnchor read the same tables');
  W.anchors = gT; W.get('bay').anchors = bT; W.get('bay').tune = tT; W.misses.length = 0;
  // use() swaps the tables in place and clears the miss log
  W.anchor('bay', 'zz', 1); ok(W.misses.length === 1, 'miss recorded before use()');
  const wsame = W; W.use('true'); ok(KOS.World === wsame && W.misses.length === 0 && W.anchors !== gT, 'use() swaps anchors in place and clears the miss log'); W.use('legacy');
  ok(legacyHash() === '0aab4b1306b0c54dead3db1b5468dca42a0d0b39 116425', 'adding anchors/tune left the legacy map hash unchanged');
  // the true variant keeps the same anchor/tune values as legacy until the true ones are authored (placeholder rule, step 1)
  const leg = {}, tru = {};
  W.use('legacy'); leg.g = canon(W.anchors); for (const id of W.ids) leg[id] = canon([W.get(id).anchors, W.get(id).tune]);
  W.use('true'); tru.g = canon(W.anchors); for (const id of W.ids) tru[id] = canon([W.get(id).anchors, W.get(id).tune]);
  ok(leg.g === tru.g && W.ids.every(id => leg[id] === tru[id]), 'true variant carries the legacy anchors/tune as placeholders (until the true values are authored)');
  W.use('legacy');
}

// ---- 3c. no-literals lint (spec 4.3 / 6 / 14.6): world coordinates in the shipped modes/ui/render files must come from anchors
{
  const L = require('./world-literals.js');
  const allow = L.loadAllow();
  const r = L.check(L.scan(allow.exemptFiles), allow);
  ok(r.over.length === 0, 'no new world-coordinate literals outside tools/world-literals-allow.json' + (r.over.length ? ': ' + r.over.slice(0, 8).map(o => o.file + ':' + o.lines.join(',') + ' ' + o.snippet).join(' | ') + (r.over.length > 8 ? ' ... (+' + (r.over.length - 8) + ')' : '') + ' (read an anchor via KOS.World.anchor(), or, if it is a local-frame/non-coordinate number, add an allowlist entry with a reason)' : ''));
  ok(r.stale.length === 0, 'allowlist has no stale entries (shrink tools/world-literals-allow.json when literals move to anchors)' + (r.stale.length ? ': ' + r.stale.slice(0, 8).map(o => o.file + ' ' + o.snippet + ' (allowed ' + o.allowed + ', found ' + o.found + ')').join(' | ') : ''));
  ok(allow.entries.every(e => e.file && e.rule && e.snippet && e.count > 0), 'allowlist entries are well formed');
  ok(Object.keys(allow.exemptFiles).every(f => fs.existsSync(path.join(ROOT, f)) && allow.exemptFiles[f].length > 10), 'every exempt file exists and has a reason');
  ok(allow.entries.filter(e => e.reason).every(e => e.reason.length > 10), 'justified entries carry a reason');
  // scanner self-test: it must see the literal shapes it is meant to catch
  const sample = ['const A = { x: -46, y: -64 };', 'const B = [3750, -2000];', 'const C = { x0: -560, y0: -960, x1: 420, y1: 60 };', 'const D = 610 - 0.36 * y;', 'const E = { x: P.cx != null ? P.cx : -80, y: 5 };', 'const F = { x: 0, y: 0 };  // origin', '// { x: 123, y: 456 } in a comment', 'const G = [1, 2];'].join('\n');
  const hits = L.scanText('sample.js', sample);
  const rules = hits.map(h => h.rule + ':' + h.snippet);
  ok(rules.includes('P1:x: -46, y: -64') && rules.includes('P2:[3750, -2000]') && rules.some(s => s.startsWith('P4:x0')) && rules.some(s => s.startsWith('P3:')) && rules.some(s => s.startsWith('P5:x: P.cx')), 'lint self-test: pairs, arrays, boxes, channel constant and ternary defaults are caught (' + rules.join(' | ') + ')');
  ok(!rules.some(s => s.includes('123') || s.includes('x: 0, y: 0') || s.includes('[1, 2]')), 'lint self-test: comments, (0, 0) and small arrays are not hits');
}

// ---- 3d. placement-sweep baseline (spec 6): silent fallback sites per mode must not get worse; anchor misses must stay at zero
{
  const base = JSON.parse(fs.readFileSync(path.join(__dirname, 'world-sweep-baseline.json'), 'utf8')).legacy;
  W.use('legacy');
  const counts = {};
  for (const s of base.sites) {
    const src = fs.readFileSync(path.join(ROOT, s.file), 'utf8');
    const n = s.count === 0 && s.re === '^$' ? 0 : (src.match(new RegExp(s.re, 'g')) || []).length;
    counts[s.mode] = (counts[s.mode] || 0) + (s.flagged ? 0 : n);
    ok(n <= s.count, 'sweep baseline: ' + s.mode + ' ' + s.kind + ' sites ' + n + ' <= baseline ' + s.count + (n > s.count ? ' (a NEW unchecked fallback: make it checked or flag it)' : ''));
    if (n < s.count) console.log('  note: sweep baseline for ' + s.mode + ' "' + s.kind + '" improved (' + n + ' < ' + s.count + '): update tools/world-sweep-baseline.json');
  }
  ok(W.misses.length === base.anchorMisses, 'sweep baseline: anchor fallbacks recorded on legacy = ' + base.anchorMisses + ' (got ' + W.misses.length + ')');
  console.log('  sweep baseline (legacy, unchecked fallback sites per mode): ' + Object.keys(counts).map(k => k + '=' + counts[k]).join(' '));
}

// ---- 4. token hygiene: a fake token must never reach stdout, stderr, the cache dir or the baked file
function run(args, env) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(__dirname, 'bake-world.js'), ...args], { cwd: ROOT, env: Object.assign({}, process.env, env) });
    let out = '', err = ''; p.stdout.on('data', d => (out += d)); p.stderr.on('data', d => (err += d));
    p.on('close', code => resolve({ code, out, err }));
  });
}
async function tokenTests() {
  const marker = 'TESTMARKER' + crypto.randomBytes(8).toString('hex');
  const tf = path.join(os.tmpdir(), 'kos-fake-token-' + process.pid + '.txt'); fs.writeFileSync(tf, marker + '\n');
  let seenUrl = '';
  const srv = http.createServer((req, res) => { seenUrl = req.url; res.statusCode = 403; res.end('Forbidden ' + req.url); });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const env = { KOS_DFI_TOKEN_FILE: tf, KOS_DFI_BASE: 'http://127.0.0.1:' + srv.address().port };
  const before = fs.readFileSync(path.join(ROOT, 'js', 'core', 'world-true.js'), 'utf8');
  const a = await run(['--probe'], env);
  ok(a.code === 1 && /token missing or not active \(HTTP 403\)/.test(a.out), '--probe reports HTTP 403 and exits 1');
  ok(seenUrl.includes(marker), '(sanity) the stub did receive the token');
  const b = await run(['--source=dfi'], env);
  ok(b.code === 1 && /HTTP 403/.test(b.err + b.out), '--source=dfi fails when the token is not active');
  const c = await run(['--check'], env); // default source = osm (dfi layers not verified): no network, token never read
  ok(c.code === 0 || c.code === 1, '--check runs');
  for (const [n, s] of [['probe stdout', a.out], ['probe stderr', a.err], ['dfi stdout', b.out], ['dfi stderr', b.err], ['check stdout', c.out], ['check stderr', c.err]]) ok(!s.includes(marker), 'token marker absent from ' + n);
  ok(!fs.readFileSync(path.join(ROOT, 'js', 'core', 'world-true.js'), 'utf8').includes(marker) && before === fs.readFileSync(path.join(ROOT, 'js', 'core', 'world-true.js'), 'utf8'), 'token marker absent from the baked file and the file is untouched');
  const cache = path.join(__dirname, 'data', 'dfi'); ok(!fs.existsSync(cache) || !fs.readdirSync(cache).some(f => f.includes(marker) || fs.readFileSync(path.join(cache, f), 'utf8').includes(marker)), 'token marker absent from the dfi cache dir');
  srv.close(); fs.unlinkSync(tf);
}
tokenTests().then(() => {
  console.log('\n' + pass + ' passed, ' + fail + ' failed');
  process.exit(fail ? 1 : 0);
});
