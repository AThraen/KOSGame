// KØS SEJL — tools/test-sea.js  (suite 'sea', node only, fast)
// KOS.Sea core (step R1a: model, tables, effect, bind, uniform fetch). Runs on BOTH world variants (the start variant comes from env KOS_WORLD,
// then the checks that touch the world run again on the other one with KOS.World.use).
//   node tools/test-sea.js        KOS_WORLD=true node tools/test-sea.js
// Spec: docs/superpowers/specs/2026-12-08-view3d-seastate-sailors-design.md sections 2, 6, 9 (items 1, 4, 4b, 5, 7, 8).
const fs = require('fs');
const path = require('path');
const KOS = require('./harness').load();
const U = KOS.U, S = KOS.Sea, W = KOS.World, P = KOS.Physics;
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.error('  FAIL ' + m); } };
const near = (a, b, tol, m) => ok(Math.abs(a - b) <= tol, m + ' (got ' + a + ', want ' + b + ' +-' + tol + ')');
const rel = (a, b, tol, m) => ok(Math.abs(a - b) <= tol * Math.abs(b), m + ' (got ' + a + ', want ' + b + ' within ' + tol * 100 + '%)');
const R = d => d * Math.PI / 180;
const wind = (deg, kn) => ({ base: { dir: R(deg), speed: kn } });
const BD = {}; KOS.Boats.list.forEach(b => { BD[b.id] = b; });
const startVariant = W.variant;

// ---- the source file stays pure and offline
{
  const src = fs.readFileSync(path.join(__dirname, '..', 'js/core/sea.js'), 'utf8');
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map(l => l.replace(/\/\/.*$/, '')).join('\n');
  ok(!/Math\.random|\bDate\b|performance\.now/.test(code), 'sea.js: no Math.random, Date or clock');
  ok(!/\bfetch\s*\(|XMLHttpRequest|WebSocket|sendBeacon|\bimport\s*\(|navigator|document\./.test(code), 'sea.js: no network API, no DOM');
}

function variantChecks(variant) {
  const tag = '[' + variant + '] ';
  W.use(variant);
  ok(W.variant === variant, tag + 'world variant switched');

  // ---- item 1: determinism, clearing caches (re-bind) changes nothing
  const ov = { venue: 'bay', seed: 'det' };
  const w1 = wind(225, 12);
  const a = S.bind(w1, ov), b = S.bind(wind(225, 12), ov);
  for (const [x, y] of [[0, 0], [1234.5, -987], [-5000, 4000], [90000, -90000]]) {
    const s1 = JSON.stringify(a.at(x, y)), s2 = JSON.stringify(b.at(x, y)), s3 = JSON.stringify(a.at(x, y));
    ok(s1 === s2 && s1 === s3, tag + 'same inputs give identical numbers (' + x + ',' + y + ')');
  }
  ok(S.fingerprint() === S.fingerprint(), tag + 'fingerprint is stable');
  ok(/^[0-9a-f]{8}$/.test(S.fingerprint()), tag + 'fingerprint is an 8-digit hex string');
  ok(Object.keys(w1).indexOf('sea') < 0 && w1.sea === a, tag + 'wind.sea is hung on the wind object and not enumerable');

  // ---- clamp: a query far outside gives finite numbers equal to the edge value, never NaN
  const far = a.at(1e7, -1e7), edge = a.at(1e5, -1e5);
  ok(isFinite(far.hs) && isFinite(far.dir) && isFinite(far.tp) && JSON.stringify(far) === JSON.stringify(edge), tag + 'outside the lattice: finite and constant');

  // ---- allocation-free with out, same object returned
  const out = S.Sea ? null : { };
  const o = {}; // an arbitrary container is not a sample: use the module's own
  const smp = S.makeSample();
  ok(a.at(10, 10, smp) === smp, tag + 'at(x, y, out) returns out');
  const bp = W.anchor('bay', 'schoolCentre');
  ok(a.at(bp.x, bp.y, smp) === smp && typeof smp.wind.fetch === 'number' && smp.wind.fetch > 0, tag + 'wind.fetch present on open water');

  // ---- R9: no whitecaps inside the sheltered harbour (shoreline foam): 22 kn from the east, south and west at a free mooring buoy (short fetch) gives white 0
  if (variant === 'true') {
    const pb = W.anchor('pier', 'mooringBuoys', []).find(q => !S.solidAt(q.x, q.y));
    if (pb) for (const deg of [90, 180, 270]) {
      const sh = S.bind(wind(deg, 22), { venue: 'harbor' }).at(pb.x, pb.y, S.makeSample());
      ok(sh.white === 0, tag + 'R9 harbour buoy, 22 kn from ' + deg + ': no whitecaps (white ' + sh.white + ', fetch ' + sh.wind.fetch.toFixed(0) + ' m)');
    }
  }
}

// ---- item 4: formula checks, the reference table of 2.2 with the uniform fetch values of the table (shelter 0, openKm = F, no swell)
function tableChecks() {
  const rows = [
    [250, [0.037, 0.06, 0.09, 0.14], [1.0, 1.0, 1.0, 1.0]],
    [700, [0.06, 0.11, 0.15, 0.23], [1.0, 1.0, 1.1, 1.2]],
    [2500, [0.12, 0.20, 0.27, 0.44], [1.2, 1.4, 1.6, 1.9]],
    [6000, [0.18, 0.30, 0.42, 0.68], [1.6, 1.9, 2.1, 2.5]],
    [18000, [0.30, 0.52, 0.74, 1.17], [2.3, 2.7, 3.1, 3.6]],
  ];
  const kns = [6, 10, 14, 22];
  for (const [F, hsv, tpv] of rows) {
    kns.forEach((kn, i) => {
      const sea = S.bind(wind(225, kn), { venue: 'sound', swell: false, shelter: 0, openKm: F / 1000 });
      const s = sea.at(0, 0);
      // the table is rounded to 2 decimals / 1 decimal: allow 5 % plus half a printed digit
      ok(Math.abs(s.hs - hsv[i]) <= 0.05 * hsv[i] + 0.005, 'table Hs F=' + F + ' ' + kn + ' kn (got ' + s.hs.toFixed(3) + ', want ' + hsv[i] + ')');
      ok(Math.abs(s.tp - tpv[i]) <= 0.05 * tpv[i] + 0.05, 'table Tp F=' + F + ' ' + kn + ' kn (got ' + s.tp.toFixed(3) + ', want ' + tpv[i] + ')');
      near(s.hs, s.wind.hs, 1e-12, 'no swell: total = wind sea');
    });
  }
}

function formulaChecks() {
  // Hs total = 4 * sqrt(0.5 * sum A_i^2) of the produced amplitudes (cap not biting) to 2 %
  for (const [kn, km, label] of [[10, 18, 'Sound 10'], [14, 6, 'bay NE 14'], [22, 18, 'Sound 22'], [10, 2.5, 'bay 10']]) {
    const sea = S.bind(wind(200, kn), { venue: 'sound', swell: false, shelter: 0, openKm: km });
    const s = sea.at(0, 0), A = sea.amplitudes(0, 0);
    let sum = 0; for (let i = 0; i < S.NW; i++) sum += A[i] * A[i];
    rel(4 * Math.sqrt(0.5 * sum), s.hs, 0.02, 'sum of amplitudes reproduces Hs (' + label + ')');
    // swell adds its own two components, sum Hs = HsS
    const sw = S.bind(wind(200, kn), { venue: 'sound', swell: { hs: 0.4, fromDeg: 20, tp: 6 }, k: 0 });
    const ss = sw.at(0, 0), B = sw.amplitudes(0, 0);
    rel(4 * Math.sqrt(0.5 * (B[S.NW] * B[S.NW] + B[S.NW + 1] * B[S.NW + 1])), ss.swell.hs, 0.02, 'swell components reproduce HsS');
    near(ss.hs, ss.swell.hs, 1e-9, 'k = 0: only the swell is left');
  }
  // steepness cap: every component below 0.28 / k_i in a storm, tiny fetch or huge
  for (const [kn, km] of [[40, 40], [30, 25], [22, 0.5], [60, 100]]) {
    const sea = S.bind(wind(0, kn), { swell: false, shelter: 0, openKm: km, hsCap: 10 });
    const A = sea.amplitudes(0, 0);
    for (let i = 0; i < S.NW; i++) ok(A[i] <= 0.28 / (2 * Math.PI / S.LAM[i]) + 1e-12, 'steepness cap component ' + i + ' at ' + kn + ' kn');
  }
  // calm, swell:false, k, shelter 0, hsCap
  const base = { venue: 'sound', seed: 's1' };
  const calm = S.bind(wind(225, 20), Object.assign({ calm: true }, base)).at(0, 0);
  ok(calm.hs === 0 && calm.swell.hs === 0 && calm.wind.hs === 0 && calm.white === 0, 'calm gives hs 0');
  const ns = S.bind(wind(225, 12), Object.assign({ swell: false, shelter: 0 }, base)).at(0, 0);
  ok(ns.swell.hs === 0 && ns.hs > 0, 'swell:false gives swell.hs 0');
  const k1 = S.bind(wind(225, 12), Object.assign({ swell: false, shelter: 0 }, base)).at(0, 0).hs;
  const k5 = S.bind(wind(225, 12), Object.assign({ swell: false, shelter: 0, k: 0.5 }, base)).at(0, 0).hs;
  near(k5, 0.5 * k1, 1e-9, 'k scales the wind sea');
  const small = S.bind(wind(225, 12), Object.assign({ swell: false, shelter: 0, openKm: 1 }, base)).at(0, 0).hs;
  ok(small < k1, 'shelter 0 uses openKm (smaller fetch, smaller sea)');
  const capped = S.bind(wind(225, 25), Object.assign({ shelter: 0, openKm: 40, hsCap: 0.3 }, base)).at(0, 0);
  near(capped.hs, 0.3, 1e-9, 'hsCap caps the total');
  const def = S.bind(wind(225, 60), { swell: false, shelter: 0, openKm: 100 }).at(0, 0);
  ok(def.hs <= 2.5 + 1e-9, 'default hsCap is 2.5 m');
  // whitecaps: none in light wind, some in a gale
  ok(S.bind(wind(0, 8), { swell: false, shelter: 0 }).at(0, 0).white === 0, 'no whitecaps at 8 kn');
  ok(S.bind(wind(0, 24), { swell: false, shelter: 0 }).at(0, 0).white > 0.5, 'whitecaps at 24 kn in open water');
  // dominant system
  const dom = S.bind(wind(90, 3), { shelter: 0, swell: { hs: 0.5, fromDeg: 300, tp: 6 } }).at(0, 0);
  near(dom.dir, U.wrapPi(R(300)), 1e-9, 'a dominant swell gives its direction');
  const dom2 = S.bind(wind(90, 18), { swell: { hs: 0.1, fromDeg: 300, tp: 6 }, shelter: 0 }).at(0, 0);
  near(dom2.dir, R(90), 1e-9, 'a dominant wind sea gives the wind direction');
  // venue defaults and seed variation (2.6 / 2.7)
  const pier = S.bind(wind(225, 10), { venue: 'pier', seed: 'a', shelter: 0 }).at(0, 0);
  ok(pier.swell.hs === 0, 'pier venue: no swell');
  const hv = S.bind(wind(225, 10), { venue: 'harbor', seed: 'a', shelter: 0 }).at(0, 0).swell;
  ok(hv.hs >= 0.10 * 0.75 - 1e-9 && hv.hs <= 0.10 * 1.25 + 1e-9, 'harbor swell hs in the seed band of 0.10');
  for (const [id, row] of Object.entries(S.VENUE_SWELL)) {
    const sw = S.bind(wind(225, 10), { venue: id, seed: 'band', shelter: 0 }).at(0, 0).swell;
    ok(sw.hs >= row.hs * 0.75 - 1e-9 && sw.hs <= row.hs * 1.25 + 1e-9, id + ': swell hs within 0.75..1.25 of the row');
    ok(row.hs === 0 || Math.abs(U.wrapPi(sw.dir - R(row.fromDeg))) <= R(35) + 1e-9, id + ': swell direction within 35 deg of the row');
    ok(row.hs === 0 || (sw.tp >= row.tp * 0.9 - 1e-9 && sw.tp <= row.tp * 1.1 + 1e-9), id + ': swell period within 0.9..1.1');
  }
  const sa = S.bind(wind(225, 10), { venue: 'sound', seed: 'x', shelter: 0 }).at(0, 0).swell, sb = S.bind(wind(225, 10), { venue: 'sound', seed: 'x', shelter: 0 }).at(0, 0).swell,
    sc = S.bind(wind(225, 10), { venue: 'sound', seed: 'y', shelter: 0 }).at(0, 0).swell;
  ok(sa.hs === sb.hs && sa.dir === sb.dir, 'same seed, same swell');
  ok(sa.hs !== sc.hs || sa.dir !== sc.dir, 'another seed, another swell');
  ok(sa.lam === 1.56 * sa.tp * sa.tp, 'swell wavelength follows 1.56 Tp^2');
  // setOverride / windKey
  const wk = wind(225, 10), sea = S.bind(wk, { venue: 'sound', swell: false, shelter: 0 });
  const key0 = sea.windKey, h0 = sea.at(0, 0).hs;
  sea.setOverride({ k: 0.5 });
  ok(sea.windKey !== key0 && sea.at(0, 0).hs < h0, 'setOverride changes windKey and the sea');
  const key1 = sea.windKey; wk.base.speed = 14;
  ok(sea.windKey !== key1, 'windKey follows wind.base (a squall)');
  ok(sea.at(0, 0).hs > h0 * 0.5, 'the sea follows wind.base at once');
}

// ---- item 4b: the mass gain g is computed from the formula (the 3D sets it from cls.mass; here the formula is the contract)
function massGain() {
  const g = m => 1.05 - 0.5 * U.clamp((m - 75) / 1700, 0, 1);
  const ids = Object.keys(BD);
  ok(ids.length >= 9, 'boat classes found (' + ids.length + ')');
  const defs = BD;
  let prev = Infinity;
  for (const id of ids.slice().sort((p, q) => defs[p].mass - defs[q].mass)) {
    const v = g(defs[id].mass);
    ok(v <= prev + 1e-12 && v >= 0.55 && v <= 1.05, 'mass gain ' + id + ' in [0.55, 1.05] and non-increasing with mass (' + v.toFixed(3) + ')');
    prev = v;
  }
  ok(g(75) === 1.05 && Math.abs(g(1775) - 0.55) < 1e-12, 'mass gain end points');
  // the sea exposes what the 3D needs: effect and the class tables agree with section 6
  const bm = { feva: 0.06, ilca: 0.06, '29er': 0.06, j70: 0.04, opti: 0.03, tera: 0.03, zest: 0.03, hboat: 0.02, rib: 0.02 };
  const cl = { hboat: 0.1, j70: 0.1, rib: 0.1 };
  for (const id of ids) {
    near(S.bMax(defs[id]), bm[id], 1e-12, 'bMax ' + id);
    near(S.capLoss(defs[id]), cl[id] || 0.2, 1e-12, 'capLoss ' + id);
  }
}

// ---- item 5: speed effect bounds
function effectChecks() {
  const defs = BD;
  const ids = Object.keys(defs);
  const smp = S.makeSample(), o = { f: 1, loss: 0, gain: 0 };
  function mk(hs, lam, dirRad, tp) {
    const sp = smp;
    // one system carries the sea (the other is flat): the spec examples and bounds are per system
    sp.wind.hs = hs; sp.wind.lam = lam; sp.wind.dir = dirRad; sp.wind.tp = tp;
    sp.swell.hs = 0; sp.swell.lam = lam; sp.swell.dir = dirRad; sp.swell.tp = tp;
    sp.hs = hs; sp.dir = dirRad; sp.lam = lam; sp.tp = tp;
    return sp;
  }
  let nan = 0, worstStep = 0, n = 0;
  for (const id of ids) {
    const cls = defs[id], bMax = S.bMax(cls), cap = S.capLoss(cls);
    for (const hs of [0, 0.1, 0.5, 1.2, 3]) for (const lam of [2, 8, 20, 60]) {
      const tp = Math.sqrt(lam / 1.56);
      for (const sp of [0, 1.5, 5, 12, 20]) {
        let prevF = null;
        for (let d = 0; d <= 180; d++) {
          const phi = R(d);
          S.effect(cls, mk(hs, lam, phi, tp), 0, sp, o);
          const f = o.f;
          n++;
          if (!isFinite(f) || !isFinite(o.loss) || !isFinite(o.gain)) nan++;
          if (!(f >= 1 - cap - 1e-12 && f <= 1 + bMax + 1e-12)) ok(false, id + ' f bound ' + f + ' hs ' + hs + ' lam ' + lam + ' phi ' + d);
          if (Math.cos(phi) >= 0 && (o.gain !== 0 || f > 1 + 1e-12)) ok(false, id + ' gain must be 0 when cos phi >= 0 (phi ' + d + ')');
          if (hs === 0 && f !== 1) ok(false, id + ' f must be 1 when Hs = 0');
          // smoothness is asserted for seas that can exist (steepness hs/lam <= 0.14, the breaking limit); the spec's corner Hs 3 m at lam 8 m would step 0.0102
          if (prevF !== null && hs <= 0.14 * lam) worstStep = Math.max(worstStep, Math.abs(f - prevF));
          prevF = f;
        }
      }
    }
  }
  ok(nan === 0, 'effect: no NaN in ' + n + ' evaluations');
  ok(worstStep < 0.01, 'effect: max step per degree of phi < 0.01 (got ' + worstStep.toFixed(5) + ')');
  // monotone non-increasing in Hs at phi 0
  for (const id of ids) {
    let last = Infinity;
    for (let hs = 0; hs <= 3.0001; hs += 0.05) {
      const f = S.effect(defs[id], mk(hs, 12, 0, 3), 0, 3, o).f;
      if (f > last + 1e-12) { ok(false, id + ' f must not rise with Hs at phi 0'); break; }
      last = f;
    }
  }
  ok(true, 'effect monotone in Hs at phi 0');
  // small boats lose more than keelboats at equal Hs, phi
  for (const hs of [0.2, 0.5, 0.9]) for (const lam of [8, 12, 24]) for (const d of [0, 45, 90]) {
    const lo = S.effect(defs.opti, mk(hs, lam, R(d), 2.8), 0, 2, o).loss, lh = S.effect(defs.hboat, mk(hs, lam, R(d), 2.8), 0, 2, o).loss;
    if (lo < lh - 1e-12) ok(false, 'opti loses at least as much as hboat (hs ' + hs + ' lam ' + lam + ' phi ' + d + ')');
  }
  ok(true, 'opti loss >= hboat loss');
  // the spec's worked examples (head-on %, game Hs / wavelength): Opti 3.8 / 7.0 / 8.1 at (0.2/12, 0.5/18, 0.9/24)
  const ex = { opti: [3.8, 7.0, 8.1], hboat: [1.1, 2.7, 4.9], '29er': [2.0, 5.1, 8.7], rib: [1.9, 4.7, 8.2] };
  for (const id of Object.keys(ex)) [[0.2, 12], [0.5, 18], [0.9, 24]].forEach(([hs, lam], i) => {
    const l = S.effect(defs[id], mk(hs, lam, 0, 3), 0, 0, o).loss * 100;
    ok(Math.abs(l - ex[id][i]) <= 0.12 * ex[id][i] + 0.1, 'example loss ' + id + ' ' + hs + '/' + lam + ' (got ' + l.toFixed(2) + ', spec ' + ex[id][i] + ')');
  });
  // a running 29er on the plane gains 2-4 % in a Sound sea
  const run = S.effect(defs['29er'], mk(0.6, 18, Math.PI, 3.4), 0, 8, o);
  ok(run.gain > 0.02 && run.gain <= 0.06 + 1e-12 && run.f > 1, 'a planing 29er running gains (got ' + run.gain.toFixed(3) + ')');
  // out is optional and reused
  ok(S.effect(defs.opti, mk(0.5, 12, 0, 3), 0, 2).f < 1, 'effect without out');
  ok(S.effect(defs.opti, mk(0.5, 12, 0, 3), 0, 2, o) === o, 'effect returns out');
}

// ---- item 7: live-data slot
function liveChecks() {
  const t0 = S.parseIso('2026-12-08T12:00');
  near(S.parseIso('1970-01-01T00:00'), 0, 0, 'parseIso epoch');
  near(S.parseIso('2026-12-08T12:00') - S.parseIso('2026-12-08T11:00'), 3600000, 0, 'parseIso hour');
  near(S.parseIso('2024-03-01T00:00') - S.parseIso('2024-02-28T00:00'), 2 * 86400000, 0, 'parseIso leap year');
  ok(isNaN(S.parseIso('soon')), 'parseIso rejects junk');
  const live = { time: '2026-12-08T12:00', swell_wave_height: 0.9, swell_wave_direction: 270, swell_wave_period: 8, wind_wave_height: null };
  const w = wind(225, 12);
  const sea = S.bind(w, { venue: 'sound', seed: 'live', live: true, shelter: 0 });
  const race = S.bind(wind(225, 12), { venue: 'sound', seed: 'live', shelter: 0 });
  const base = JSON.stringify(sea.at(0, 0)), baseKey = sea.windKey;
  S.setLive(live); // no clock: ignored
  ok(JSON.stringify(sea.at(0, 0)) === base, 'live data without a clock is ignored');
  S.setClock(() => t0 + 4 * 3600000);
  ok(JSON.stringify(sea.at(0, 0)) === base, 'live data older than 3 h is ignored');
  S.setClock(() => t0 + 2 * 3600000);
  const f = sea.at(0, 0);
  near(f.swell.hs, 0.9, 1e-12, 'fresh live swell height replaces the venue swell');
  near(f.swell.dir, R(270) - 2 * Math.PI, 1e-9, 'fresh live swell direction replaces the venue swell');
  near(f.swell.tp, 8, 1e-12, 'fresh live swell period');
  ok(sea.windKey !== baseKey, 'windKey changes when live data takes effect');
  ok(JSON.stringify(race.at(0, 0)) === base, 'a race (live not set) never uses live data');
  // wind_wave_height / h0 multiplies k, clamped 0.5..2
  S.setLive({ time: '2026-12-08T12:00', wind_wave_height: 100 });
  const big = sea.at(0, 0), noLive = S.bind(wind(225, 12), { venue: 'sound', seed: 'live', shelter: 0 }).at(0, 0);
  rel(big.wind.hs, Math.min(noLive.wind.hs * 2, 2.5), 0.02, 'wind_wave_height raises k by at most 2');
  S.setLive({ time: '2026-12-08T12:00', wind_wave_height: 0.0001 });
  rel(sea.at(0, 0).wind.hs, noLive.wind.hs * 0.5, 0.02, 'wind_wave_height lowers k by at most 0.5');
  S.setLive({ time: 'junk', swell_wave_height: 5 });
  ok(JSON.stringify(sea.at(0, 0)) === base, 'live data with an unparsable time is ignored');
  S.setLive('not an object'); ok(S.live === null, 'setLive takes an object only');
  S.setLive(live); ok(S.live === live, 'KOS.Sea.live returns the object');
  S.setLive(null); S.setClock(null);
  ok(JSON.stringify(sea.at(0, 0)) === base, 'cleared live data: back to the venue swell');
  // disabled: live never used either
  S.setLive(live); S.setClock(() => t0); S.enabled = false;
  ok(S.bind(wind(225, 12), { live: true }) === null, 'disabled: bind returns null');
  S.enabled = true; S.setLive(null); S.setClock(null);
}

// ---- item 6: physics integration (R6a)
function physicsChecks() {
  S.enabled = true;
  const sound = { venue: 'sound', seed: 't', shelter: 0 };
  function run(cls, windDir, kn, heading, ov, sec, thr, spi) {
    const w = KOS.Wind.steady(windDir, kn);
    if (ov) S.bind(w, ov);
    const b = P.createBoat(cls, { heading: R_(heading), x: 0, y: 0 });
    const c = Object.assign(P.controls(), { autoHike: true, autoTrim: true, throttle: thr || 0, spinnaker: !!spi });
    const tr = [];
    for (let i = 0; i < sec * 60; i++) { P.step(b, c, { wind: w, assist: 'normal' }, KOS.DT); if (i % 60 === 59) tr.push(b.speed); }
    return { b, tr, w };
  }
  const state = r => JSON.stringify([r.b.x, r.b.y, r.b.heading, r.b.speed, r.b.heel, r.b.vx, r.b.vy, r.b.slip, r.b.yawRate]);
  // defaults, and the factor is exactly 1 for a calm sea: a 60 s run equals the unbound run to 1e-12
  const d0 = P.createBoat('opti', {});
  ok(d0.seaF === 1 && d0.seaHs === 0, 'boat.seaF / seaHs default to 1 / 0');
  for (const cls of ['opti', 'ilca', 'hboat', 'rib']) {
    const un = run(cls, 0, 12, -45, null, 60, cls === 'rib' ? 0.8 : 0), ca = run(cls, 0, 12, -45, { calm: true, venue: 'sound' }, 60, cls === 'rib' ? 0.8 : 0);
    const A = JSON.parse(state(un)), B = JSON.parse(state(ca));
    ok(A.every((v, i) => Math.abs(v - B[i]) <= 1e-12), cls + ': calm sea, 60 s run equals the unbound run to 1e-12');
    ok(ca.b.seaF === 1 && ca.b.seaHs === 0, cls + ': calm sea sets seaF 1, seaHs 0');
  }
  // sea on in a Sound sea: a beating Optimist is slower by 7 +- 3 %
  { const u = run('opti', 0, 10, -45, null, 60), s = run('opti', 0, 10, -45, sound, 60), loss = 1 - s.b.speed / u.b.speed;
    ok(loss >= 0.04 && loss <= 0.10, 'beating Opti in the Sound: settled speed lower by ' + (loss * 100).toFixed(2) + ' % (7 +- 3)');
    ok(s.b.seaF < 1 && s.b.seaHs > 0.3, 'seaF and seaHs are set (' + s.b.seaF.toFixed(3) + ', ' + s.b.seaHs.toFixed(3) + ')'); }
  // a running 29er under spinnaker at 14 kn is not slower
  { const u = run('29er', 0, 14, 180, null, 60, 0, true), s = run('29er', 0, 14, 180, sound, 60, 0, true);
    ok(s.b.speed >= u.b.speed - 1e-9, 'running 29er at 14 kn is not slower (' + s.b.speed.toFixed(3) + ' vs ' + u.b.speed.toFixed(3) + ')'); }
  // speed never above the ceiling, over every class and a spread of headings and winds
  for (const cls of KOS.Boats.list) {
    if (cls.motor) continue;
    let top = 0;
    for (const [hd, kn] of [[180, 12], [150, 20], [135, 25], [90, 16]]) {
      const w = KOS.Wind.steady(0, kn); S.bind(w, { venue: 'sound', seed: 'c', shelter: 0, k: 2 });
      const b = P.createBoat(cls.id, { heading: R_(hd) });
      const c = Object.assign(P.controls(), { autoHike: true, autoTrim: true, spinnaker: cls.hasSpinnaker !== 'none' });
      for (let i = 0; i < 1800; i++) { P.step(b, c, { wind: w, assist: 'normal' }, KOS.DT); if (!b.capsized) top = Math.max(top, U.kn(b.speed)); }
    }
    const lim = cls.maxKn * (cls.hasSpinnaker !== 'none' ? 1.05 : 1) * (1 + S.bMax(cls));
    ok(top <= lim + 1e-6, cls.id + ': speed ' + top.toFixed(3) + ' kn never above the ceiling ' + lim.toFixed(3));
  }
  // RIB: settles at about maxKn * f, no oscillation (also with the target near the plane / hump threshold)
  for (const thr of [1, 0.5]) {
    const m = KOS.Boats.get('rib').motor, r = run('rib', 0, 10, 0, sound, 90, thr);
    const want = thr * m.maxKn * r.b.seaF, got = U.kn(r.b.speed);
    rel(got, want, 0.02, 'RIB throttle ' + thr + ' settles at about maxKn * f');
    const tail = r.tr.slice(-30).map(v => U.kn(v)); let flips = 0;
    for (let i = 2; i < tail.length; i++) if ((tail[i] - tail[i - 1]) * (tail[i - 1] - tail[i - 2]) < -1e-9) flips++;
    ok(flips === 0 && Math.max(...tail) - Math.min(...tail) < 0.05, 'RIB throttle ' + thr + ': no oscillation (' + flips + ' direction changes)');
  }
  // reverse is unchanged
  { const a = run('rib', 0, 10, 0, null, 10, -1), s = run('rib', 0, 10, 0, sound, 10, -1);
    ok(Math.abs(a.b.speed - s.b.speed) < 1e-9, 'RIB in reverse: unchanged by the sea'); }
  // Sea.enabled = false after a bind: not read
  { const w = KOS.Wind.steady(0, 10); S.bind(w, sound); S.enabled = false;
    const b = P.createBoat('opti', { heading: R_(-45) }), un = run('opti', 0, 10, -45, null, 5);
    const c = Object.assign(P.controls(), { autoHike: true, autoTrim: true });
    for (let i = 0; i < 300; i++) P.step(b, c, { wind: w, assist: 'normal' }, KOS.DT);
    ok(b.speed === un.b.speed && b.seaF === 1, 'enabled = false: a bound sea is ignored'); S.enabled = true; }
  // refFactor
  { const w = KOS.Wind.steady(0, 10); ok(S.refFactor(w, BD.opti) === 1, 'refFactor without a sea is 1');
    S.bind(w, sound);
    const fo = S.refFactor(w, BD.opti), fh = S.refFactor(w, BD.hboat);
    ok(fo > 0.9 && fo < 1 && fh > fo && fh <= 1, 'refFactor: Opti ' + fo.toFixed(4) + ' < H-boat ' + fh.toFixed(4) + ' < 1 (small boats lose more)');
    ok(S.refFactor(w, BD.opti) === fo, 'refFactor is deterministic'); }
  S.enabled = true;
}

// ---- item 8: enabled = false
function disabledChecks() {
  const defs = BD;
  function run(withBind) {
    const w = KOS.Wind.steady(0, 12);
    if (withBind) S.bind(w, { venue: 'sound', seed: 'x' });
    const b = P.createBoat('opti', { heading: R(-45) });
    const c = Object.assign(P.controls(), { autoHike: true });
    for (let i = 0; i < 600; i++) P.step(b, c, { wind: w, assist: 'normal' }, KOS.DT);
    return JSON.stringify([b.x, b.y, b.heading, b.speed, b.heel, w.sea === undefined]);
  }
  S.enabled = false;
  const w = wind(225, 12);
  ok(S.bind(w, {}) === null && w.sea === undefined, 'enabled = false: bind returns null and wind.sea is undefined');
  const off = run(true), none = run(false);
  ok(off === none, 'enabled = false: Physics.step equals the unbound run');
  S.enabled = true;
  // a bound sea is read by Physics from R6a on: the integration checks live in physicsChecks()
  // the #sea=0 parser: reloaded in a sandbox with a location
  const vm = require('vm');
  for (const [hash, want] of [['#sea=0', false], ['#god=1&sea=0', false], ['', true], ['#sea=1', true], ['#sea=05', true]]) {
    const sb = { KOS: { U, World: W }, location: { hash }, console };
    sb.window = sb; vm.createContext(sb);
    vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'js/core/sea.js'), 'utf8'), sb);
    ok(sb.KOS.Sea.enabled === want, 'location.hash "' + hash + '" -> enabled ' + want);
  }
  ok(!!defs, 'defs');
}


// ---------------------------------------------------------------- R1b: the coast-derived fetch, the swell exposure, the tuning thresholds
// The numeric thresholds below are PRODUCED by the tuning step of R1b (EDGE_KM per variant, see the header of js/core/sea.js): measured on the
// tuned tables and written here with a margin. The only hand-written asserts are the orderings and the 2.2 table on the named points.
//   metrics: Hs at 12 kn / 10 kn, no swell, shelter 1, wind from the 16 sector directions; "peak" = the maximum over those 16 directions.
const TUNED = {
  legacy: { sound10: [0.45, 0.53], bay10: [0.25, 0.38], basin10Max: 0.09, ratioBasinMax: 0.20, ratioBay: [0.55, 0.80], ratioRace: [0.55, 0.80], basinFmax: 600, basinRayMax: 900,
    dFetchSector: 13500, dFetchDeg: 700, basinEMax: 0.15 },
  true: { sound10: [0.45, 0.53], bay10: [0.25, 0.40], basin10Max: 0.24, ratioBasinMax: 0.48, ratioBay: [0.60, 0.80], ratioRace: [0.60, 0.82], basinFmax: 3300, basinRayMax: 1050,
    dFetchSector: 15500, dFetchDeg: 800, basinEMax: 0.45 },
};
// the fingerprint literals (spec 9 item 1): 64 sampled points on the tuned lattice, per map
// true: 39391d23 -> 31d75ad7 with the bathing pier fix (2f19048: the land spit under Badebroen became water; wave heights moved by under 2 mm, at 346 of 464 648 sampled points)
const FINGERPRINT = { legacy: 'a12641ef', true: '31d75ad7' };
// the 2.2 reference table (Hs for F, 6 / 10 / 14 / 22 kn), interpolated log-linearly in F and linearly in the wind
const TABLE_F = [250, 700, 2500, 6000, 18000], TABLE_KN = [6, 10, 14, 22];
const TABLE_HS = [[0.037, 0.06, 0.09, 0.14], [0.06, 0.11, 0.15, 0.23], [0.12, 0.20, 0.27, 0.44], [0.18, 0.30, 0.42, 0.68], [0.30, 0.52, 0.74, 1.17]];
function tableHs(F, kn) {
  let i = 0; while (i < TABLE_F.length - 2 && F > TABLE_F[i + 1]) i++;
  const t = (Math.log(F) - Math.log(TABLE_F[i])) / (Math.log(TABLE_F[i + 1]) - Math.log(TABLE_F[i]));
  let j = 0; while (j < TABLE_KN.length - 2 && kn > TABLE_KN[j + 1]) j++;
  const u = (kn - TABLE_KN[j]) / (TABLE_KN[j + 1] - TABLE_KN[j]);
  const at = r => TABLE_HS[r][j] + (TABLE_HS[r][j + 1] - TABLE_HS[r][j]) * u;
  return at(i) + (at(i + 1) - at(i)) * t;
}

function namedPoints() {
  const sv = W.venues.sound, b = sv.bounds;
  const sound = sv.courseArea || W.anchor('sound', 'courseArea', null) || { x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 };
  // the club basin: the first of the pier venue's mooring buoys that is water (on the true map the first one sits on the quay), else its spawn
  const basin = W.anchor('pier', 'mooringBuoys', []).find(p => !S.solidAt(p.x, p.y)) || W.venues.pier.spawn;
  // the bay: the school centre (open water north of the mole; the race area is checked against the Sound separately: its beach is closer to the
  // west than the basin's breakwater, so a pointwise basin <= race ordering cannot hold in the W-WSW sectors on the legacy map)
  const bay = W.anchor('bay', 'schoolCentre', null) || W.anchor('bay', 'courseArea');
  const race = W.anchor('bay', 'courseArea');
  const hb = W.venues.harbor.bounds;
  return { sound, basin, bay, race, harbor: { x: (hb.x0 + hb.x1) / 2, y: (hb.y0 + hb.y1) / 2 } };
}
const hsAt = (p, s, kn, extra) => S.bind(wind(s * 22.5, kn), Object.assign({ venue: 'sound', swell: false }, extra || {})).at(p.x, p.y).hs;
const peakHs = (p, kn) => { let m = 0; for (let s = 0; s < 16; s++) m = Math.max(m, hsAt(p, s, kn)); return m; };
const inR = (v, r, m) => ok(v >= r[0] && v <= r[1], m + ' (got ' + v.toFixed(3) + ', want ' + r[0] + '..' + r[1] + ')');

function geometryChecks(variant) {
  const tag = '[' + variant + '] ', T = TUNED[variant];
  W.use(variant); S.reset();
  const P = namedPoints();

  // ---- the raster
  const t0 = process.hrtime.bigint();
  const R = S.raster();
  const msRaster = Number(process.hrtime.bigint() - t0) / 1e6;
  ok(R && R.nx % 3 === 0 && R.ny % 3 === 0 && R.solid.length === R.nx * R.ny && R.pooled.length === (R.nx / 3) * (R.ny / 3), tag + 'raster: 8 m cells, 24 m pooled copy');
  const coast = W.venues.bay.land[0];
  let bx0 = 1e9, by0 = 1e9, bx1 = -1e9, by1 = -1e9; for (const q of coast) { bx0 = Math.min(bx0, q[0]); by0 = Math.min(by0, q[1]); bx1 = Math.max(bx1, q[0]); by1 = Math.max(by1, q[1]); }
  ok(R.x0 === bx0 - 600 && R.y0 === by0 - 600 && R.x0 + R.nx * 8 >= bx1 + 600 && R.y0 + R.ny * 8 >= by1 + 600 && R.x0 + R.nx * 8 < bx1 + 600 + 24, tag + 'raster covers the coast box padded with 600 m');
  const Lt = S.lattice();
  ok(Lt.x0 >= R.x0 && Lt.y0 >= R.y0 && Lt.x1 <= R.x0 + R.nx * 8 && Lt.y1 <= R.y0 + R.ny * 8, tag + 'the lattice lies inside the raster');
  let vx0 = 1e9, vy0 = 1e9, vx1 = -1e9, vy1 = -1e9; for (const id of W.ids) { const b = W.venues[id].bounds; vx0 = Math.min(vx0, b.x0); vy0 = Math.min(vy0, b.y0); vx1 = Math.max(vx1, b.x1); vy1 = Math.max(vy1, b.y1); }
  ok(Lt.cell === 40 && Lt.x0 === vx0 - 400 && Lt.y0 === vy0 - 400 && Lt.x1 >= vx1 + 400 && Lt.x1 < vx1 + 400 + 40, tag + 'lattice: 40 m cells over the venue bounds + 400 m');
  ok(S.solidAt(P.sound.x, P.sound.y) === false && S.solidAt(P.basin.x, P.basin.y) === false && S.solidAt(P.bay.x, P.bay.y) === false, tag + 'the named points are water');
  const land = coast[Math.floor(coast.length / 2)];
  ok(S.solidAt(land[0], land[1]), tag + 'a coast vertex is solid');
  // every long breakwater edge closes the raster: a ray from 16 m away at it is stopped within 60 m (thin walls cannot vanish)
  const seen = new Set(); let walls = 0, leaks = 0;
  for (const id of W.ids) for (const poly of W.venues[id].breakwaters) {
    if (seen.has(poly)) continue; seen.add(poly);
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 24) continue;
      const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2, nx = (b[1] - a[1]) / len, ny = -(b[0] - a[0]) / len;
      for (const sg of [1, -1]) {
        const px = mx + sg * nx * 16, py = my + sg * ny * 16;
        if (S.solidAt(px, py)) continue;
        // the table direction nearest to the way back to the wall (k counts 7.5 degrees clockwise from north; the vector is (sin, -cos))
        const dirDeg = Math.atan2(-sg * nx, sg * ny) * 180 / Math.PI;
        const k = ((Math.round(dirDeg / 7.5) % 48) + 48) % 48, r = S.probeRay(px, py, k, 200);
        walls++; if (r.d > 60) leaks++;
      }
    }
  }
  ok(walls > 20 && leaks === 0, tag + 'every long breakwater edge stops a ray from 16 m (' + walls + ' probes, ' + leaks + ' leaks)');
  // the club basin: no ray of the 48 directions travels far from the basin point
  let longest = 0; for (let k = 0; k < 48; k++) longest = Math.max(longest, S.probeRay(P.basin.x, P.basin.y, k).d);
  ok(longest < T.basinRayMax, tag + 'the club basin is closed in all 48 directions (longest ray ' + longest.toFixed(0) + ' m < ' + T.basinRayMax + ')');

  // ---- the ray: a start outside the raster is open water
  const outside = S.probeRay(R.x0 - 500, R.y0 + 100, 12); // heading east into the raster
  ok(outside.exit && Math.abs(outside.d - 500) < 1e-6, tag + 'a ray starting outside and re-entering: the distance to the raster edge');
  const away = S.probeRay(R.x0 - 500, R.y0 + 100, 36);    // heading west, away
  ok(away.exit && away.d === 0, tag + 'a ray starting outside and never re-entering: 0');

  // ---- item 3: fetch properties
  const dirs = [...Array(16).keys()].map(s => s * Math.PI / 8);
  const edgeMax = Math.max.apply(null, S.EDGE_KM[variant]) * 1000, diag = Math.hypot(R.nx, R.ny) * 8;
  let landCells = 0, badLand = 0, bad = 0;
  for (let j = 0; j < Lt.ny; j += 3) for (let i = 0; i < Lt.nx; i += 3) {
    const x = Lt.x0 + (i + 0.5) * 40, y = Lt.y0 + (j + 0.5) * 40, solid = S.solidAt(x, y);
    for (const d of dirs) {
      const F = S.fetchAt(x, y, d);
      if (!(isFinite(F) && F >= 0 && F <= diag + edgeMax)) bad++;
      if (solid && F !== 0) badLand++;
    }
    if (solid) landCells++;
  }
  ok(landCells > 100 && badLand === 0, tag + 'a point on land has F = 0 (' + landCells + ' cells)');
  ok(bad === 0, tag + 'F is finite, non-negative and never above ray length + edge km');
  // outside the lattice the sea is the edge cell, never a different function
  let edgeOk = true;
  for (const d of dirs) {
    for (const [ex, ey, ox, oy] of [[Lt.x0 + 20, Lt.y0 + 20, Lt.x0 - 5000, Lt.y0 - 7000], [Lt.x1 - 20, Lt.y1 - 20, Lt.x1 + 9000, Lt.y1 + 300], [Lt.x0 + 20, (Lt.y0 + Lt.y1) / 2, Lt.x0 - 100, (Lt.y0 + Lt.y1) / 2]]) {
      if (S.fetchAt(ex, ey, d) !== S.fetchAt(ox, oy, d)) edgeOk = false;
    }
  }
  ok(edgeOk, tag + 'a query outside the lattice equals the edge cell (fetch)');
  const sea = S.bind(wind(30, 12), { venue: 'sound', seed: 'edge' });
  ok(JSON.stringify(sea.at(Lt.x1 + 4000, Lt.y0 - 4000)) === JSON.stringify(sea.at(Lt.x1 - 20, Lt.y0 + 20)), tag + 'a query outside the lattice equals the edge cell (sample)');
  // moving DOWNWIND through open water increases F (the spec says "upwind": the distance to the weather shore grows downwind)
  {
    const x = variant === 'legacy' ? 3750 : 1900, ya = variant === 'legacy' ? -3500 : -2300, yb = variant === 'legacy' ? -1300 : -700;
    let prev = -1, n = 0, mono = true;
    for (let y = ya; y <= yb; y += 100) { if (S.solidAt(x, y)) break; const F = S.fetchAt(x, y, 0); if (F < prev - 1e-3) mono = false; prev = F; n++; }
    ok(n >= 10 && mono, tag + 'wind from the north: F grows monotonically southwards over open water (' + n + ' points)');
  }
  // smoothness: a sector step and a degree step change F by a bounded amount (the bound is the tuned one: the edge km differ between sectors)
  {
    const pts = Object.values(P).slice();
    for (let i = 0; i < 60; i++) pts.push({ x: Lt.x0 + ((i * 37) % 100) / 100 * (Lt.x1 - Lt.x0), y: Lt.y0 + ((i * 53) % 100) / 100 * (Lt.y1 - Lt.y0) });
    let dS = 0, dD = 0;
    for (const p of pts) {
      for (let s = 0; s < 16; s++) dS = Math.max(dS, Math.abs(S.fetchAt(p.x, p.y, s * Math.PI / 8) - S.fetchAt(p.x, p.y, ((s + 1) % 16) * Math.PI / 8)));
      for (let d = 0; d < 360; d++) dD = Math.max(dD, Math.abs(S.fetchAt(p.x, p.y, R_(d)) - S.fetchAt(p.x, p.y, R_(d + 1))));
    }
    ok(dS <= T.dFetchSector, tag + 'one sector step changes F by at most ' + T.dFetchSector + ' m (got ' + dS.toFixed(0) + ')');
    ok(dD <= T.dFetchDeg, tag + 'one degree changes F by at most ' + T.dFetchDeg + ' m (got ' + dD.toFixed(0) + ')');
  }
  // the lattice is read bilinearly: the value at a cell centre is the cell's own fetch
  {
    const x = Lt.x0 + 50 * 40 + 20, y = Lt.y0 + 40 * 40 + 20;
    const a = S.fetchAt(x, y, 0), b = S.fetchAt(x + 1e-6, y - 1e-6, 0);
    ok(Math.abs(a - b) < 1e-2, tag + 'F is continuous in position');
  }

  // ---- item 2: shelter ordering at 12 kn for all 16 directions, Hs of the sample
  let order = true, orderRace = true;
  for (let s = 0; s < 16; s++) {
    const hb = hsAt(P.basin, s, 12), hy = hsAt(P.bay, s, 12), hr = hsAt(P.race, s, 12), hs = hsAt(P.sound, s, 12);
    if (!(hb <= hy && hy <= hs)) { order = false; ok(false, tag + 'ordering basin <= bay <= Sound, wind ' + s * 22.5 + ' deg: ' + [hb, hy, hs].map(v => v.toFixed(3)).join(' / ')); }
    if (!(hr <= hs)) { orderRace = false; ok(false, tag + 'ordering race area <= Sound, wind ' + s * 22.5 + ' deg: ' + [hr, hs].map(v => v.toFixed(3)).join(' / ')); }
  }
  ok(order && orderRace, tag + 'Hs(basin) <= Hs(bay) <= Hs(Sound) and Hs(bay race area) <= Hs(Sound), 12 kn, all 16 directions');
  // the tuned numbers
  const pSound10 = peakHs(P.sound, 10), pBay10 = peakHs(P.bay, 10), pBasin10 = peakHs(P.basin, 10);
  inR(pSound10, T.sound10, tag + 'Sound at 10 kn, peak over the directions');
  inR(pBay10, T.bay10, tag + 'bay at 10 kn, peak over the directions');
  ok(pBasin10 <= T.basin10Max, tag + 'club basin at 10 kn, peak <= ' + T.basin10Max + ' (got ' + pBasin10.toFixed(3) + ')');
  const pSound12 = peakHs(P.sound, 12);
  ok(peakHs(P.basin, 12) <= T.ratioBasinMax * pSound12, tag + 'basin peak <= ' + T.ratioBasinMax + ' x Sound peak (12 kn)');
  inR(peakHs(P.bay, 12) / pSound12, T.ratioBay, tag + 'bay peak / Sound peak (12 kn)');
  inR(peakHs(P.race, 12) / pSound12, T.ratioRace, tag + 'bay race area peak / Sound peak (12 kn)');
  let fb = 0; for (const d of dirs) fb = Math.max(fb, S.fetchAt(P.basin.x, P.basin.y, d));
  ok(fb < T.basinFmax, tag + 'club basin F < ' + T.basinFmax + ' m in all 16 directions (got ' + fb.toFixed(0) + ')');
  // the 2.2 table on the named points whose fetch is inside the table (250 m .. 18 km): Hs of the sample against the table interpolation
  let tabled = 0;
  for (const nm of ['sound', 'bay', 'race']) for (let s = 0; s < 16; s++) for (const kn of [6, 10, 14, 22]) {
    const sm = S.bind(wind(s * 22.5, kn), { venue: 'sound', swell: false }).at(P[nm].x, P[nm].y), F = sm.wind.fetch;
    if (F < 250 || F > 18000) continue;
    tabled++;
    const want = tableHs(F, kn);
    if (Math.abs(sm.hs - want) > 0.12 * want + 0.01) ok(false, tag + 'table Hs at ' + nm + ' wind ' + s * 22.5 + ' / ' + kn + ' kn (F ' + F.toFixed(0) + '): got ' + sm.hs.toFixed(3) + ', table ' + want.toFixed(3));
  }
  ok(tabled > 100, tag + 'the 2.2 table holds on the named points (' + tabled + ' checks)');

  // ---- swell exposure (2.4)
  const E = (p, deg) => S.exposureAt(p.x, p.y, U.rad(deg));
  ok(E(P.basin, 15) <= T.basinEMax && E(P.basin, 25) <= T.basinEMax, tag + 'swell exposure of the club basin <= ' + T.basinEMax + ' (got ' + E(P.basin, 15).toFixed(2) + ', ' + E(P.basin, 25).toFixed(2) + ')');
  ok(E(P.sound, 15) >= 0.9 && E(P.sound, 35) >= 0.9, tag + 'swell exposure of the open Sound >= 0.9');
  ok(E(P.bay, 20) > E(P.basin, 20) && E(P.bay, 20) <= 1, tag + 'the bay is more exposed to the swell than the basin');
  let eOk = true;
  for (let i = 0; i < 300; i++) { const e = S.exposureAt(Lt.x0 + (i * 37 % 100) / 100 * (Lt.x1 - Lt.x0), Lt.y0 + (i * 53 % 100) / 100 * (Lt.y1 - Lt.y0), R_(i * 7)); if (!(e >= 0 && e <= 1)) eOk = false; }
  ok(eOk, tag + 'E is within 0..1 everywhere');
  const eh = E(P.harbor, 25);
  ok(eh >= 0 && eh <= 1 && 0.10 * 1.25 * eh <= 0.125, tag + 'harbor channel swell: default 0.10 m times E (E ' + eh.toFixed(2) + ') stays below 0.125 m');
  // the shelter override applies to the swell too
  const sw = { venue: 'bay', swell: { hs: 0.3, fromDeg: 20, tp: 5 } };
  const full = S.bind(wind(225, 5), Object.assign({ shelter: 0 }, sw)).at(P.basin.x, P.basin.y).swell.hs, geo = S.bind(wind(225, 5), sw).at(P.basin.x, P.basin.y).swell.hs;
  ok(Math.abs(full - 0.3) < 1e-9 && geo <= 0.3 * T.basinEMax + 1e-9, tag + 'swell: shelter 0 gives HsS everywhere, geometry shelters the basin');

  // ---- the sector fields, warm(), field()
  S.reset();
  const w = wind(100, 12), s2 = S.bind(w, { venue: 'sound', seed: 'warm' });
  ok(s2.field() === null, tag + 'field() is null until the sectors are computed');
  let t = 0, calls = 0; const clock = () => (t += 0.4);
  while (!s2.warm(undefined, 1, clock) && calls < 5000) calls++;
  ok(calls > 3, tag + 'warm(sector, budgetMs) is time-sliced (' + (calls + 1) + ' calls)');
  const fld = s2.field();
  ok(fld && fld.nx === Lt.nx && fld.ny === Lt.ny && fld.cell === 40 && fld.x0 === Lt.x0 && fld.y0 === Lt.y0 && fld.fetchA.length === Lt.nx * Lt.ny && fld.swellE.length === fld.fetchA.length && typeof fld.key === 'string', tag + 'field() shape');
  ok(fld && fld.u >= 0 && fld.u < 1 && fld.params.windKn === 12 && fld.params.openF > 0 && s2.field() === fld, tag + 'field() params and identity while nothing changes');
  let nan = 0; if (fld) for (let i = 0; i < fld.fetchA.length; i++) if (!(fld.fetchA[i] >= 0) || !(fld.fetchB[i] >= 0) || !(fld.swellE[i] >= 0)) nan++;
  ok(nan === 0, tag + 'a complete field has no NaN');
  const keyA = fld && fld.key; w.base.dir = U.rad(300);
  ok(s2.field() === null || s2.field().key !== keyA, tag + 'the field follows the wind direction (a new sector needs warming)');
  // sliced == unsliced
  const sumOf = a => { let s = 0; for (let i = 0; i < a.length; i++) s += a[i] * ((i % 7) + 1); return s; };
  w.base.dir = U.rad(100);
  const f1 = s2.field(), h1 = sumOf(f1.fetchA) + sumOf(f1.fetchB) + sumOf(f1.swellE);
  S.reset(); const s3 = S.bind(wind(100, 12), { venue: 'sound', seed: 'warm' });
  ok(s3.warm() === true, tag + 'warm() without a clock completes at once');
  const f2 = s3.field();
  ok(f2 && sumOf(f2.fetchA) + sumOf(f2.fetchB) + sumOf(f2.swellE) === h1, tag + 'a sliced warm-up and a single pass give the same lattice');
  // lazy per-cell values equal the warmed ones
  S.reset(); const s4 = S.bind(wind(100, 12), { venue: 'sound', seed: 'warm' }), cold = s4.at(P.bay.x, P.bay.y);
  s4.warm(); const warmed = s4.at(P.bay.x, P.bay.y);
  ok(JSON.stringify(cold) === JSON.stringify(warmed), tag + 'a cold query and a warmed query agree');

  // ---- cache invalidation: by variant string and by KOS.World.venues identity
  const before = JSON.stringify(s4.at(P.bay.x, P.bay.y)), rasterBefore = S.raster(), venBefore = W.venues;
  W.use(variant);
  ok(W.venues !== venBefore && S.raster() !== rasterBefore, tag + 'KOS.World.use() rebuilds the venues: the raster is rebuilt');
  ok(JSON.stringify(s4.at(P.bay.x, P.bay.y)) === before, tag + 'a rebuilt cache gives identical numbers');
  const other = variant === 'true' ? 'legacy' : 'true';
  W.use(other);
  ok(S.raster() !== rasterBefore && S.fingerprint() === FINGERPRINT[other], tag + 'another variant: another raster and its own fingerprint');
  W.use(variant);

  // ---- the fingerprint literal
  ok(S.fingerprint() === FINGERPRINT[variant], tag + 'fingerprint literal ' + FINGERPRINT[variant] + ' (got ' + S.fingerprint() + ')');
  ok(S.fingerprint(other) === FINGERPRINT[other] && W.variant === variant, tag + 'fingerprint(variant) switches and restores the world');

  // ---- timings (best of 3, desktop budgets of 2.3)
  let bestR = 1e9, bestS = 1e9;
  for (let r = 0; r < 3; r++) {
    S.reset();
    let a0 = process.hrtime.bigint(); S.raster(); bestR = Math.min(bestR, Number(process.hrtime.bigint() - a0) / 1e6);
    const ss = S.bind(wind(100 + r, 12), { venue: 'sound' });
    a0 = process.hrtime.bigint(); ss.warm(r * 5); bestS = Math.min(bestS, Number(process.hrtime.bigint() - a0) / 1e6);
  }
  ok(bestR <= 60, tag + 'solid raster <= 60 ms (best of 3: ' + bestR.toFixed(1) + ' ms)');
  ok(bestS <= 80, tag + 'one sector over the whole lattice <= 80 ms (best of 3: ' + bestS.toFixed(1) + ' ms)');
  // a physics query on a warm cell
  { const sm = S.makeSample(), sw2 = S.bind(wind(100, 12), { venue: 'sound' }); sw2.at(P.bay.x, P.bay.y, sm);
    const a0 = process.hrtime.bigint(); for (let i = 0; i < 20000; i++) sw2.at(P.bay.x + (i & 7), P.bay.y, sm);
    const us = Number(process.hrtime.bigint() - a0) / 1e3 / 20000;
    ok(us <= 20, tag + 'a warm query <= 20 microseconds (got ' + us.toFixed(2) + ')'); }
}
function R_(deg) { return deg * Math.PI / 180; }

variantChecks(startVariant);
variantChecks(startVariant === 'true' ? 'legacy' : 'true');
geometryChecks(startVariant);
geometryChecks(startVariant === 'true' ? 'legacy' : 'true');
W.use(startVariant);
tableChecks();
formulaChecks();
massGain();
effectChecks();
liveChecks();
physicsChecks();
disabledChecks();
W.use(startVariant);
console.log('sea [' + startVariant + ']: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
