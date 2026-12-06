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
