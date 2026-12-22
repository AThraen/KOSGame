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

// ---- 2b. variant pick order and the test-site default (js/core/world.js variantFor / defaultVariantFor, pure)
{
  const vf = W.variantFor, dv = W.defaultVariantFor;
  ok(dv('athraen.github.io') === 'true', 'host default: the GitHub Pages test site (*.github.io) defaults to true');
  ok(dv('spil.kossejlsport.dk') === 'legacy' && dv('localhost') === 'legacy' && dv('') === 'legacy' && dv(undefined) === 'legacy', 'host default: production, localhost, empty and missing hosts stay legacy');
  ok(dv('github.io.example.com') === 'legacy' && dv('evilgithub.io') === 'legacy' && dv('notgithub.io') === 'legacy', 'host default: only a real .github.io suffix counts');
  ok(dv('ATHRAEN.GitHub.io') === 'true', 'host default: case-insensitive');
  ok(vf({ host: 'athraen.github.io', hasTrue: true }) === 'true', 'pick: test host with no other setting -> true');
  ok(vf({ host: 'spil.kossejlsport.dk', hasTrue: true }) === 'legacy', 'pick: production host -> legacy');
  ok(vf({ host: 'localhost', hasTrue: true }) === 'legacy' && vf({ hasTrue: true }) === 'legacy', 'pick: localhost and file:// (no host) -> legacy');
  ok(vf({ host: 'athraen.github.io', hasTrue: false }) === 'legacy', 'pick: no true data loaded -> legacy even on the test host');
  // URL beats storage beats the host default
  ok(vf({ search: '?world=legacy', host: 'athraen.github.io', hasTrue: true }) === 'legacy', 'pick: ?world=legacy beats the test-host default');
  ok(vf({ search: '?x=1&world=true', host: 'spil.kossejlsport.dk', hasTrue: true }) === 'true', 'pick: ?world=true beats the production default');
  ok(vf({ search: '?world=true', stored: 'legacy', host: 'athraen.github.io', hasTrue: true }) === 'true', 'pick: URL beats localStorage');
  ok(vf({ stored: 'legacy', host: 'athraen.github.io', hasTrue: true }) === 'legacy', 'pick: localStorage kos.world=legacy beats the test-host default');
  ok(vf({ stored: 'true', host: 'spil.kossejlsport.dk', hasTrue: true }) === 'true', 'pick: localStorage kos.world=true beats the production default');
  ok(vf({ env: 'legacy', search: '?world=true', hasTrue: true }) === 'legacy', 'pick: node env KOS_WORLD beats the URL');
  ok(vf({ search: '?world=trueish', host: 'spil.kossejlsport.dk', hasTrue: true }) === 'legacy', 'pick: a longer value is not a match (?world=trueish)');
  ok(vf({ stored: 'banana', host: 'athraen.github.io', hasTrue: true }) === 'true', 'pick: an invalid stored value is ignored (falls to the host default)');
  ok(vf({ search: '?world=bogus', host: 'athraen.github.io', hasTrue: true }) === 'true', 'pick: an invalid URL value is ignored');
  ok(vf() === 'legacy', 'pick: no arguments -> legacy');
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
  ok(W.ids.join() === 'bay,pier,harbor,sound', 'venue ids ' + W.ids.join());
  trueHarbourChecks(W, KOS, T);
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

// ---- 3a. true harbour geometry (spec step 4): club jetties, berths, slip, club buildings, marina pontoons, boardwalk, mooring buoys
function trueHarbourChecks(W, KOS, T) {
  const g = W.global, U = W.util, pip = U.pointInPoly;
  const onLand = (x, y) => pip(x, y, g.coast) || g.islands.some(r => pip(x, y, r));
  const solidAt = (x, y) => W.isSolid(W.get('pier'), x, y);
  const rect = (cx, cy, len, beam, hdgRad) => U.rectAt(cx, cy, len, beam, hdgRad * 180 / Math.PI - 90);
  const samples = (r) => { const out = r.slice(); for (let i = 0; i <= 6; i++) for (let j = 0; j <= 2; j++) { const a = i / 6, b = j / 2; out.push([ (r[0][0] * (1 - a) + r[1][0] * a) * (1 - b) + (r[3][0] * (1 - a) + r[2][0] * a) * b, (r[0][1] * (1 - a) + r[1][1] * a) * (1 - b) + (r[3][1] * (1 - a) + r[2][1] * a) * b ]); } return out; };
  const inPoly = (r, p) => pip(p[0], p[1], r);
  const segX = (a, b, c, d) => { const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0; };
  const overlap = (A, B) => { for (const p of A) if (inPoly(B, p)) return true; for (const p of B) if (inPoly(A, p)) return true; for (let i = 0; i < A.length; i++) for (let j = 0; j < B.length; j++) if (segX(A[i], A[(i + 1) % A.length], B[j], B[(j + 1) % B.length])) return true; return false; };
  const pierOf = (id) => g.piers.find(p => p.id === id);
  // jetties
  ok(g.jetties.map(j => j.id).join() === 'A,C,M5', 'true jetties are A (dinghy jetty), C (RIB jetty) and M5 (marina box row): ' + g.jetties.map(j => j.id).join());
  ok(!g.jetties.some(j => j.id === 'B') && !g.piers.some(p => p.id === 'B'), 'Langbroen (B) does not exist on the true map');
  ok(g.piers.some(p => p.id === 'D') && !g.jetties.some(j => j.id === 'D') && !g.berths.some(b => b.jetty === 'D'), 'D (not the club\'s) is solid scenery: a pier, but no face and no berths');
  const insidePt = (poly) => { const bb = U.bboxOf(poly); for (let x = bb.x0; x <= bb.x1; x += 0.25) for (let y = bb.y0; y <= bb.y1; y += 0.25) if (pip(x, y, poly) && !pip(x, y, g.coast)) return [x, y]; return null; };
  { const q = insidePt(pierOf('D')); ok(q && solidAt(q[0], q[1]), 'D is solid for hit()'); }
  for (const j of g.jetties.filter(q => q.id !== 'M5')) {
    ok(j.name && j.name.da && j.name.en, 'jetty ' + j.id + ' has da/en names');
    ok(pip(j.x, j.y, g.coast), 'jetty ' + j.id + ' root is on land');
    const hr = j.hdg * Math.PI / 180, d = [Math.sin(hr), -Math.cos(hr)], tip = [j.x + d[0] * j.len, j.y + d[1] * j.len];
    ok(!onLand(tip[0], tip[1]), 'jetty ' + j.id + ' tip is in the water');
    const poly = pierOf(j.id); let worst = 0;
    for (let s = 2; s < j.len - 0.5; s += 0.5) { const x = j.x + d[0] * s, y = j.y + d[1] * s; worst = Math.max(worst, pip(x, y, poly) ? 0 : U.polyNearest(x, y, poly).d); }
    ok(worst < 1.2, 'jetty ' + j.id + ' dock face follows the real OSM polygon (centreline strays at most ' + worst.toFixed(2) + ' m)');
    ok(j.wid >= 1.5 && j.wid <= 5 && j.len >= 15 && j.len <= 40, 'jetty ' + j.id + ' dimensions are boat-scale (len ' + j.len + ', wid ' + j.wid + ')');
  }
  ok(Math.abs(g.jetties[0].len - 17.6) < 3 && g.jetties[1].len > 22, 'A is the short straight dinghy jetty, C the longer RIB jetty');
  // berths
  const ids = g.berths.map(b => b.id); ok(new Set(ids).size === ids.length && ids.every(i => /^[AC]\d+$/.test(i)), 'berth ids are unique A1.. / C1..');
  ok(g.berths.filter(b => b.jetty === 'A').length >= 4 && g.berths.filter(b => b.jetty === 'C').length >= 2, 'berths on both club jetties (A ' + g.berths.filter(b => b.jetty === 'A').length + ', C ' + g.berths.filter(b => b.jetty === 'C').length + ')');
  const hulls = g.berths.map(b => rect(b.x, b.y, b.len, b.beam, b.heading));
  g.berths.forEach((b, i) => {
    const j = g.jetties.find(q => q.id === b.jetty); ok(!!j && Math.abs(b.heading - j.hdg * Math.PI / 180) < 0.01, 'berth ' + b.id + ' bow points out along its jetty');
    ok(samples(hulls[i]).every(p => !onLand(p[0], p[1])), 'berth ' + b.id + ' hull is entirely in water');
    ok(!g.piers.some(p => overlap(hulls[i], p)), 'berth ' + b.id + ' hull does not touch any pier');
    for (let k = i + 1; k < hulls.length; k++) if (overlap(hulls[i], hulls[k])) ok(false, 'berth hulls ' + b.id + ' and ' + g.berths[k].id + ' overlap');
  });
  ok(g.berths.every(b => W.depthAt(W.get('pier'), b.x, b.y) >= 0.8), 'every berth is >= 0.8 m deep');
  // slipway
  { const sl = g.slip, n = [Math.sin(sl.heading), -Math.cos(sl.heading)], rib = KOS.Boats.get('rib');
    ok(!onLand(sl.x, sl.y) && !solidAt(sl.x, sl.y), 'slip point is at the water edge, not on land');
    ok(onLand(sl.x - n[0] * 3, sl.y - n[1] * 3) && !onLand(sl.x + n[0] * 6, sl.y + n[1] * 6), 'slip heading points from the land into the water');
    const L = rib ? rib.length : 5, c = [sl.x + n[0] * (3.2 + L / 2), sl.y + n[1] * (3.2 + L / 2)], hull = rect(c[0], c[1], L, rib ? rib.beam : 2.2, sl.heading + Math.PI);
    ok(samples(hull).every(p => !onLand(p[0], p[1])) && !g.piers.some(p => overlap(hull, p)), 'the RIB that picks the coach up at the slip floats clear of land and of every pier');
    const ramp = g.landmarks.find(l => l.kind === 'slipway'); ok(ramp && ramp.poly && ramp.poly.length === 4, 'slipway ramp polygon present');
    const rc = ramp.poly.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0]); ok(onLand(rc[0], rc[1]) && Math.hypot(rc[0] - sl.x, rc[1] - sl.y) < 12, 'ramp runs inland from the slip point');
    ok(Math.hypot(sl.x - (-1), sl.y - 8) < 8, 'slip is within 8 m of the OSM slipway node (-1, 8)');
  }
  // buildings
  { const lm = g.landmarks, club = lm.find(l => l.kind === 'clubhouse'), sheds = lm.filter(l => l.role === 'gearshed'), bl = lm.filter(l => l.kind === 'building' || l.kind === 'clubhouse');
    ok(club && club.w > 30 && club.w < 45 && club.h > 7 && club.h < 14 && club.floors === 2 && club.osm === 216625910, 'clubhouse is the real ~36 m footprint (' + (club && club.w) + ' x ' + (club && club.h) + ')');
    ok(sheds.length === 2, 'two gear sheds');
    ok(bl.length >= 20 && bl.every(l => l.osm && l.w > 0 && l.h > 0 && l.w >= l.h && l.rot > -90 && l.rot <= 90), 'building landmarks are OSM footprints as oriented rectangles (' + bl.length + ')');
    ok(bl.every(l => onLand(l.x, l.y)), 'every building stands on land');
    ok(['flagpole', 'boatpark', 'container', 'gangway'].every(k => !lm.some(l => l.kind === k)) && !lm.some(l => l.name === 'Bådhal'), 'no invented legacy club props on the true map');
    ok(Math.hypot(club.x - 60, club.y - 60) < 40, 'the real clubhouse is near the legacy (60, 60) position'); }
  // marina
  { const T2 = KOS.WorldData.true.meta.club;
    for (const id of ['M1', 'M2', 'M3', 'M4', 'M5']) { const p = pierOf(id); ok(p && p.length >= 4, 'marina pontoon system ' + id + ' exists'); const c = p.reduce((a, q) => [a[0] + q[0] / p.length, a[1] + q[1] / p.length], [0, 0]); ok(!onLand(c[0], c[1]) && c[0] > -160 && c[0] < 300 && c[1] > 100 && c[1] < 470, id + ' lies in the Svanemøllehavnen basin'); }
    ok(T2.marinaPiersInBasin >= 30, 'marina basin carries all OSM pontoons (' + T2.marinaPiersInBasin + ')');
    ok(g.piers.every(p => p.length >= 3 && p.length <= 260), 'pier polygons are sensibly simplified (<= 260 points)');
    const m5 = g.jetties.find(j => j.id === 'M5'), bx = m5 && m5.box;
    ok(bx && bx.guess === true && bx.side === 'L' && bx.slots.length >= 10 && bx.pitch >= 5 && bx.pitch <= 8, 'box-berth row M5 (a documented GUESS) has >= 10 slots at a 5-8 m pitch');
    if (bx) { const hr = m5.hdg * Math.PI / 180, d = [Math.sin(hr), -Math.cos(hr)], n = [Math.cos(hr), Math.sin(hr)];
      ok(bx.slots.every(s => { const x = m5.x + d[0] * s - n[0] * (m5.wid / 2 + 2.5), y = m5.y + d[1] * s - n[1] * (m5.wid / 2 + 2.5); return !onLand(x, y) && !g.piers.some(p => pip(x, y, p)); }), 'every box slot is open water between two fingers'); }
    // cross-check against the OSM cache when it is present (git-ignored): every pier way in the basin is in the baked data
    const mf = path.join(__dirname, 'data', 'osm', 'marine.json');
    if (fs.existsSync(mf)) {
      const cfg = JSON.parse(fs.readFileSync(path.join(__dirname, 'world-geo.json'), 'utf8')), geo = KOS.Geo.make(cfg.origin), marine = JSON.parse(fs.readFileSync(mf, 'utf8')), ovr = JSON.parse(fs.readFileSync(path.join(__dirname, 'world-overrides.json'), 'utf8'));
      let n = 0, miss = [];
      for (const e of marine.elements) { const t = e.tags || {}; if (t.man_made !== 'pier' || !e.geometry) continue; const c = e.geometry.reduce((a, p) => { const q = geo.toGame(p.lat, p.lon); return [a[0] + q.x / e.geometry.length, a[1] + q.y / e.geometry.length]; }, [0, 0]); if (!(c[0] > -160 && c[0] < 300 && c[1] > 100 && c[1] < 470)) continue; n++;
        const id = (ovr.marinaPiers || {})[String(e.id)] || 'P' + e.id; if (!pierOf(id)) miss.push(e.id); }
      ok(n >= 30 && miss.length === 0, 'all ' + n + ' OSM marina pier ways are in the baked data' + (miss.length ? ' (missing ' + miss.join() + ')' : ''));
    }
  }
  // boardwalk
  { const mole = g.breakwaters.find(b => b.id === 'mole'); ok(mole && mole.style === 'boardwalk', 'the bathing pier (mole) carries style "boardwalk" and stays a solid breakwater');
    const q = insidePt(mole); ok(q && W.isSolid(W.get('bay'), q[0], q[1]), 'mole is solid for hit()'); }
  // mooring buoys (provisional depth: step 5 re-authors it)
  { const mb = W.get('pier').anchors.mooringBuoys, pv = W.get('pier');
    ok(mb.length === 2 && mb.every(b => !onLand(b.x, b.y) && !solidAt(b.x, b.y)), 'both mooring buoys are in open water');
    ok(g.piers.every(p => U.polyNearest(mb[1].x, mb[1].y, p).d > 25), 'H-boat mooring buoy is clear of every jetty (> 25 m)');
    ok(g.piers.every(p => U.polyNearest(mb[0].x, mb[0].y, p).d > 15) && g.breakwaters.every(p => U.polyNearest(mb[0].x, mb[0].y, p).d > 12), 'Optimist buoy is clear of the jetties and the breakwater');
    ok(W.nearestShore(pv, mb[1].x, mb[1].y).d > 30 && W.depthAt(pv, mb[1].x, mb[1].y) >= 1.5, 'H-boat buoy is inshore in the bay, off the shore, with the provisional depth >= 1.5 m (' + W.depthAt(pv, mb[1].x, mb[1].y) + ')'); }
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
  // authored for the true map since the placeholders: pier.mooringBuoys / dockPlan (steps 4, 6), bay.courseArea / playArea / schoolCentre / freeSpawn and the global nav table (sea-start fixes, see section 3e) and the hub elf spots xmas.hide
  const SKIP = { pier: ['mooringBuoys', 'dockPlan'], bay: ['courseArea', 'playArea', 'schoolCentre', 'freeSpawn'] };
  const noAuth = (id) => { const a = Object.assign({}, W.get(id).anchors); for (const k of SKIP[id] || []) delete a[k]; return canon([a, W.get(id).tune]); };
  const noNav = () => { const a = JSON.parse(JSON.stringify(W.anchors)); delete a.nav; delete a.rib; delete a.hub.areaOff.pier; delete a.hub.areaOff.rules; delete a.hub.events.xmas; delete a.hub.boats; delete a.hub.roads; delete a.xmas; return canon(a); }; // + the hub pins re-authored for the true map (pier / rules offsets, events.xmas) and the hub elf spots (xmas.hide)
  const truNoB = {}; for (const id of W.ids) truNoB[id] = SKIP[id] ? noAuth(id) : tru[id]; const truG = noNav();
  W.use('legacy'); const legNoB = {}; for (const id of W.ids) legNoB[id] = SKIP[id] ? noAuth(id) : leg[id]; const legG = noNav();
  ok(legG === truG && W.ids.every(id => legNoB[id] === truNoB[id]), 'true variant carries the legacy anchors/tune as placeholders (until the true values are authored; step 4 re-authored pier.mooringBuoys, step 6 pier.dockPlan, the sea-start fixes bay.courseArea/playArea/schoolCentre/freeSpawn, nav, the hub pier / rules / xmas pins the xmas.hide elf spots, hub.boats / hub.roads, rib.coach)');
  W.use('true'); ok(canon(W.get('pier').anchors.mooringBuoys) !== canon([{ x: -30, y: -50 }, { x: -60, y: -40 }]), 'true mooring buoys differ from the legacy ones'); W.use('legacy');
  W.use('legacy');
}

// ---- 3b2. dock plan (spec step 6): every dock activity has a placement on both maps; on the true map it fits physically
{
  const src = fs.readFileSync(path.join(ROOT, 'js', 'modes', 'dock.js'), 'utf8');
  const ids = [...src.matchAll(/\bid: '(dock\.[a-z.]+)'/g)].map(m => m[1]).filter((v, i, a) => a.indexOf(v) === i);
  ok(ids.length === 11, 'dock.js defines 11 dock activities (' + ids.length + ')');
  const R = Math.PI / 180, vec = (h, k) => ({ x: Math.sin(h) * k, y: -Math.cos(h) * k });
  const faceOf = (jets, id) => { const [jid, side] = id.split('-'), j = jets.find(q => q.id === jid); if (!j) return null; const h = j.hdg * R, d = vec(h, 1), nR = { x: Math.cos(h), y: Math.sin(h) };
    if (side === 'T') { const c = { x: j.x + d.x * j.len, y: j.y + d.y * j.len }; return { p0: { x: c.x + d.x * 1.2 - nR.x * 7, y: c.y + d.y * 1.2 - nR.y * 7 }, dir: nR, n: d, hdg: h + Math.PI / 2, len: 14, wid: 2.4, side }; }
    const sg = side === 'R' ? 1 : -1; return { p0: { x: j.x + nR.x * sg * j.wid / 2, y: j.y + nR.y * sg * j.wid / 2 }, dir: d, n: { x: nR.x * sg, y: nR.y * sg }, hdg: h, len: j.len + (j.gap || 0), wid: j.wid, side, jetty: j }; };
  const facePt = (f, s, o) => ({ x: f.p0.x + f.dir.x * s + f.n.x * o, y: f.p0.y + f.dir.y * s + f.n.y * o });
  for (const variant of ['legacy', 'true']) {
    W.use(variant);
    const pv = W.get('pier'), plan = W.anchor('pier', 'dockPlan'), jets = W.global.jetties, U = W.util, pip = U.pointInPoly;
    const wet = (p) => !W.isSolid(pv, p.x, p.y) && !pip(p.x, p.y, W.global.coast) && !W.global.islands.some(r => pip(p.x, p.y, r));
    const hullWet = (c, h, len, beam, draft) => { const f = vec(h, 1), r = { x: Math.cos(h), y: Math.sin(h) }; let n = 0;   // the keel needs draft + 0.1 m of water at all 9 sample points
      for (const [a, b] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1], [-1, -1], [1, -1], [-1, 1], [1, 1]]) { const p = { x: c.x + r.x * a * beam / 2 + f.x * -b * len / 2, y: c.y + r.y * a * beam / 2 + f.y * -b * len / 2 }; if (!wet(p) || W.depthAt(pv, p.x, p.y) < draft + 0.1) n++; } return n; };
    ok(ids.every(id => plan[id] && plan[id].stages && plan[id].stages.length && plan[id].params), variant + ': every dock activity has a dockPlan entry with stages and wind params');
    ok(Object.keys(plan).every(id => ids.includes(id)), variant + ': dockPlan has no entries for unknown activities');
    const mb = W.anchor('pier', 'mooringBuoys');
    for (const id of ids) {
      const P = plan[id], boat = KOS.Boats.get(id.split('.')[1] === 'rib' ? 'rib' : id.split('.')[1] === 'hboat' ? 'hboat' : id.split('.')[1]);
      ok(boat && (P.params.windRel != null) !== (P.params.windDeg != null), variant + ' ' + id + ': exactly one of windRel / windDeg');
      for (const sg of P.stages) {
        ok(['dock', 'box', 'stern', 'buoy', 'slip', 'leave'].includes(sg.kind), variant + ' ' + id + ': known stage kind ' + sg.kind);
        if (sg.kind === 'buoy') { ok(sg.buoy.i >= 0 && sg.buoy.i < mb.length, variant + ' ' + id + ': buoy index exists'); const b = mb[sg.buoy.i]; ok(wet(b) && W.depthAt(pv, b.x, b.y) >= boat.draft + 0.3, variant + ' ' + id + ': buoy in water deep enough'); continue; }
        if (sg.kind === 'slip') continue;
        const f = faceOf(jets, sg.at.face), L = boat.length, B = boat.beam;
        ok(!!f && sg.at.face.split('-').length === 2, variant + ' ' + id + ': face ' + sg.at.face + ' exists (jetty id without a hyphen)');
        if (!f) continue;
        let c, h;
        if (sg.kind === 'dock' || sg.kind === 'leave') { const bow = sg.at.bow == null ? 1 : sg.at.bow; h = f.hdg + (bow < 0 ? Math.PI : 0); c = facePt(f, sg.at.s, B / 2 + 0.32); ok(sg.at.s - L / 2 >= 0 && sg.at.s + L / 2 <= f.len, variant + ' ' + id + ': the boat (' + L + ' m) lies within the face (' + f.len.toFixed(1) + ' m)'); }
        else { h = Math.atan2(f.n.x, -f.n.y) + (sg.kind === 'stern' ? 0 : Math.PI); c = facePt(f, sg.at.s, sg.kind === 'stern' ? L / 2 + B * 0.4 + 0.15 : L / 2 + 0.55); }
        ok(hullWet(c, h, L, B, boat.draft) === 0, variant + ' ' + id + ': target hull is in water, clear of every pier and deep enough');
        for (const nb of sg.neighbors || []) { const nc = KOS.Boats.get(nb.cls); const q = sg.kind === 'box' || sg.kind === 'stern' ? facePt(f, sg.at.s + nb.ds, nc.length / 2 + 0.55) : facePt(f, sg.at.s + nb.ds, nc.beam / 2 + 0.32);
          ok(hullWet(q, h, nc.length, nc.beam, nc.draft) === 0, variant + ' ' + id + ': neighbour ' + nb.cls + ' at ds ' + nb.ds + ' floats clear of every pier');
          if (sg.kind === 'dock' || sg.kind === 'leave') { const s1 = sg.at.s + nb.ds; ok(s1 - nc.length / 2 >= 0 && s1 + nc.length / 2 <= f.len, variant + ' ' + id + ': neighbour ' + nb.cls + ' lies within the face'); } }
        if ((sg.neighbors || []).length && (sg.kind === 'dock' || sg.kind === 'leave')) { const spans = [[sg.at.s - L / 2, sg.at.s + L / 2]].concat(sg.neighbors.map(nb => { const nc = KOS.Boats.get(nb.cls); return [sg.at.s + nb.ds - nc.length / 2, sg.at.s + nb.ds + nc.length / 2]; })).sort((a, b) => a[0] - b[0]);
          ok(spans.every((q, i) => !i || q[0] - spans[i - 1][1] >= 0.4), variant + ' ' + id + ': boats along the face leave at least 0.4 m between hulls'); }
        if (sg.kind === 'leave') { const g = sg.gate, gc = { x: c.x + f.dir.x * g.u + f.n.x * g.v, y: c.y + f.dir.y * g.u + f.n.y * g.v }; ok(wet(gc) && W.clearPath(pv, c, gc, 1.5), variant + ' ' + id + ': the leave gate is in open water with a clear way out'); }
        if (sg.kind === 'box' && variant === 'true') { const bx = f.jetty && f.jetty.box; ok(!!bx && bx.side === f.side, variant + ' ' + id + ': box berths exist on that face');
          if (bx && bx.slots) { ok(bx.slots.some(s => Math.abs(s - sg.at.s) < 0.15), variant + ' ' + id + ': the berth is a real slot between two fingers'); ok(sg.neighbors.every(nb => bx.slots.some(s => Math.abs(s - sg.at.s - nb.ds) < 0.15)), variant + ' ' + id + ': the neighbours lie in the neighbouring slots'); } }
      }
    }
    if (variant === 'true') {
      const faces = [].concat(...ids.map(id => plan[id].stages.map(sg => sg.at && sg.at.face).filter(Boolean)));
      ok(!faces.some(x => /^B-|^A-T$/.test(x)), 'true: no stage uses the dropped Langbroen (B) or the legacy T-head');
      ok(plan['dock.opti.jetty'].stages[0].at.face.startsWith('A-') && plan['dock.zest.jetty'].stages[0].at.face.startsWith('A-') && plan['dock.zest.leave'].stages[0].at.face.startsWith('A-') && plan['dock.opti.leave'].stages[0].at.face.startsWith('A-'), 'true: Opti/Zest alongside and leave use the dinghy jetty (A)');
      ok(plan['dock.hboat.jetty'].stages[0].at.face.startsWith('C-') && plan['dock.rib.pontoon'].stages[0].at.face.startsWith('C-') && plan['dock.rib.reverse'].stages[0].at.face.startsWith('C-'), 'true: H-boat alongside and the RIB berths use the RIB jetty (C)');
      ok(plan['dock.zest.box'].stages[0].at.face === 'M5-L', 'true: the Zest box berth is the marina box row (M5-L)');
      ok(plan['dock.hboat.buoy'].stages[0].buoy.i === 1 && plan['dock.opti.buoy'].stages[0].buoy.i === 0, 'true: the buoy exercises use the two (re-authored) mooring buoys');
      ok(plan['dock.rib.coach'].stages[1].at.face.startsWith('A-'), 'true: the coach is delivered to the head of the dinghy jetty');
      ok(Object.values(plan).filter(p => p.text).length >= 5, 'true: activity texts that named Langbroen / Optibroen / RIB-pontonen are re-worded');
    }
  }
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

// ---- 3e. true-map sea activities start in water (regression: school lessons aground on the beach, nav.channel into the quay, soslag.duel1 on land)
// Anchor level (node, fast); the e2e that really starts every school / soslag / nav / sail activity is tools/test-world-sea.js (suite 'worldsea').
{
  W.use('true');
  const bay = W.get('bay'), har = W.get('harbor');
  const wet = (v, x, y, draft) => !W.isSolid(v, x, y) && !W.hit(v, x, y, 1.5, draft) && W.depthAt(v, x, y) >= (draft || 1) + 0.3;
  const ring = (v, c, r, draft) => { for (let a = 0; a < 360; a += 15) for (const k of [0.25, 0.5, 0.75, 1]) if (!wet(v, c.x + Math.cos(a * Math.PI / 180) * r * k, c.y + Math.sin(a * Math.PI / 180) * r * k, draft)) return false; return wet(v, c.x, c.y, draft); };
  const inB = (v, x, y, m) => x > v.bounds.x0 + m && x < v.bounds.x1 - m && y > v.bounds.y0 + m && y < v.bounds.y1 - m;
  const SC = W.anchor('bay', 'schoolCentre'), CA = W.anchor('bay', 'courseArea'), PA = W.anchor('bay', 'playArea');
  ok(inB(bay, SC.x, SC.y, 60) && ring(bay, SC, 200, 1.2), 'true bay.schoolCentre: inside the bay bounds, all water within 200 m (every school lesson spans < ~170 m)');
  ok(ring(bay, CA, CA.r, 1.2) && inB(bay, CA.x - CA.r, CA.y - CA.r, 0) && inB(bay, CA.x + CA.r, CA.y + CA.r, 0), 'true bay.courseArea: an all-water circle inside the bay bounds');
  ok(PA.x0 >= bay.bounds.x0 && PA.x1 <= bay.bounds.x1 && PA.y0 >= bay.bounds.y0 && PA.y1 <= bay.bounds.y1, 'true bay.playArea lies inside the bay bounds');
  { // the hub's decorative boats sail on water all the way (Catmull-Rom through the route points, like js/ui/hub.js smoothPath)
    const B = W.anchor('global', 'hub.boats'), G = W.global, dry = [G.coast].concat(G.islands || []), o = B.opti, a = o.rot * Math.PI / 180, opti = [];
    for (let i = 0; i < o.n; i++) { const t = i / o.n * 2 * Math.PI, x = Math.cos(t) * o.rx, y = Math.sin(t) * o.ry; opti.push([o.cx + x * Math.cos(a) - y * Math.sin(a), o.cy + x * Math.sin(a) + y * Math.cos(a)]); }
    for (const [id, P] of [['opti', opti]].concat(['sail1', 'rib', 'harbour', 'race', 'sound'].map(k => [k, B[k].map(p => Array.isArray(p) ? p : [W.chanX(p.cy) + p.dx, p.cy])]))) {
      let bad = 0; const n = P.length, g = i => P[(i + n) % n];
      for (let i = 0; i < n; i++) for (let k = 0; k < 20; k++) { const t = k / 20, c = [0, 1].map(d => { const p0 = g(i - 1)[d], p1 = g(i)[d], p2 = g(i + 1)[d], p3 = g(i + 2)[d]; return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t); }); if (dry.some(r => W.util.pointInPoly(c[0], c[1], r))) bad++; }
      ok(bad === 0, 'true hub: the ' + id + ' boats stay on water (' + bad + ' of ' + n * 20 + ' points on land)');
    }
  }
  const fs0 = W.anchor('bay', 'freeSpawn'); ok(wet(bay, fs0.x, fs0.y, 1.2) && inB(bay, fs0.x, fs0.y, 0), 'true bay.freeSpawn is water');
  const NA = n => W.anchor('global', 'nav.' + n);
  const cs = NA('channelSpawn'); ok(ring(har, cs, 30, 1.2), 'true nav.channelSpawn: water with room (30 m) to manoeuvre');
  const mg = NA('marinaGate'); ok(wet(har, mg.g.x, mg.g.y, 1) && wet(har, mg.r.x, mg.r.y, 1) && wet(har, (mg.g.x + mg.r.x) / 2, (mg.g.y + mg.r.y) / 2, 1.2), 'true nav.marinaGate: both buoys and the passage between them are water');
  const ch = NA('channel'), cu = Math.hypot(ch.ux, ch.uy), axis = (s, o) => ({ x: (ch.x0 != null ? ch.x0 : W.chanX(ch.y0)) + ch.ux / cu * s + (-ch.uy / cu) * o, y: ch.y0 + ch.uy / cu * s + (ch.ux / cu) * o });
  let chOk = true; for (const [s, hw] of [[64, 30], [170, 30], [262, 0], [95, 28], [185, 28], [275, 28], [160, 28], [230, 28], [300, 28], [370, 28], [430, 0]]) for (const o of hw ? [-hw, 0, hw] : [0]) { const q = axis(s, o); if (!wet(har, q.x, q.y, 1)) { chOk = false; console.error('  channel axis s=' + s + ' off=' + o + ' (' + q.x.toFixed(0) + ',' + q.y.toFixed(0) + ') is not water'); } }
  ok(chOk, 'true nav.channel axis: every channel / buoys / night gate, the safe-water buoy and the buoys start are water');
  const sw = NA('swim'); let swOk = sw.spawn && ring(bay, sw.spawn, 30, 1.2);
  const pts = [].concat(sw.gates.reduce((a, g) => a.concat([g.a, g.b, g.aim]), []), [sw.finish.a, sw.finish.b, sw.finish.aim], sw.rings, [sw.flamingo], sw.sups);
  for (const q of pts) if (!wet(bay, q.x, q.y, 1.2)) { swOk = false; console.error('  nav.swim point (' + q.x + ',' + q.y + ') is not water'); }
  ok(swOk, 'true nav.swim: spawn, gates, finish, rings, sups and flamingo are all water');
  W.use('legacy');
}

// ---- 3f. the collision edge grid (W.hit) gives bit-identical results to the brute-force loops, on both maps: every field of the result,
// compared with Object.is, at points on vertices, on edges, near the shore, on cell borders and anywhere in the venue, for small to large radii
{
  let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) >>> 0) / 4294967296;
  const same = (a, b) => {
    if (a === null || b === null) return a === b;
    for (const k of new Set(Object.keys(a).concat(Object.keys(b)))) if (typeof a[k] === 'number' ? !Object.is(a[k], b[k]) : a[k] !== b[k]) return false;
    return true;
  };
  for (const variant of ['legacy', 'true']) {
    W.use(variant);
    let n = 0, bad = 0, solid = 0, gridded = 0;
    for (const id of W.ids) {
      const v = W.venues[id], polys = [].concat(v.land, v.breakwaters, v.piers), pts = [];
      gridded += polys.filter(p => p.length > 24).length;
      for (const p of polys) for (let i = 0; i < p.length; i += (p.length > 60 ? 2 : 1)) {
        const a = p[i], b = p[(i + 1) % p.length], t = rnd();
        pts.push([a[0], a[1]], [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], [a[0] + (rnd() - 0.5) * 12, a[1] + (rnd() - 0.5) * 12]);
        pts.push([Math.round(a[0] / 32) * 32, a[1] + (rnd() - 0.5) * 4], [a[0] + (rnd() - 0.5) * 4, Math.round(a[1] / 32) * 32 - 1e-9]);
      }
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of polys) for (const q of p) { x0 = Math.min(x0, q[0]); y0 = Math.min(y0, q[1]); x1 = Math.max(x1, q[0]); y1 = Math.max(y1, q[1]); }
      for (let k = 0; k < 1500; k++) pts.push([x0 - 50 + rnd() * (x1 - x0 + 100), y0 - 50 + rnd() * (y1 - y0 + 100)]);
      for (const [x, y] of pts) for (const r of [0.4, 1.2, 3, 8, 40]) {
        W._edgeGrid(false); const A = W.hit(v, x, y, r, 0.8);
        W._edgeGrid(true); const B = W.hit(v, x, y, r, 0.8);
        n++; if (A && A.type !== 'shallow') solid++;
        if (!same(A, B)) { bad++; if (bad <= 3) console.error('  edge grid differs: ' + variant + ' ' + id + ' (' + x + ', ' + y + ') r ' + r + ' brute ' + JSON.stringify(A) + ' grid ' + JSON.stringify(B)); }
      }
    }
    ok(gridded > 0, variant + ': some polygons use the edge grid (' + gridded + ')');
    ok(solid > n / 10, variant + ': the sample hits land / piers / breakwaters often (' + solid + ' of ' + n + ')');
    ok(bad === 0, variant + ': W.hit through the edge grid equals the brute-force answer at ' + n + ' queries (' + bad + ' differ)');
  }
  W._edgeGrid(true);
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
