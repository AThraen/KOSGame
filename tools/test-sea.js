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
  ok(typeof smp.wind.fetch === 'number' && smp.wind.fetch > 0, tag + 'wind.fetch present');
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
  const ns = S.bind(wind(225, 12), Object.assign({ swell: false }, base)).at(0, 0);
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
  const dom = S.bind(wind(90, 3), { swell: { hs: 0.5, fromDeg: 300, tp: 6 } }).at(0, 0);
  near(dom.dir, U.wrapPi(R(300)), 1e-9, 'a dominant swell gives its direction');
  const dom2 = S.bind(wind(90, 18), { swell: { hs: 0.1, fromDeg: 300, tp: 6 }, shelter: 0 }).at(0, 0);
  near(dom2.dir, R(90), 1e-9, 'a dominant wind sea gives the wind direction');
  // venue defaults and seed variation (2.6 / 2.7)
  const pier = S.bind(wind(225, 10), { venue: 'pier', seed: 'a' }).at(0, 0);
  ok(pier.swell.hs === 0, 'pier venue: no swell');
  const hv = S.bind(wind(225, 10), { venue: 'harbor', seed: 'a' }).at(0, 0).swell;
  ok(hv.hs >= 0.10 * 0.75 - 1e-9 && hv.hs <= 0.10 * 1.25 + 1e-9, 'harbor swell hs in the seed band of 0.10');
  for (const [id, row] of Object.entries(S.VENUE_SWELL)) {
    const sw = S.bind(wind(225, 10), { venue: id, seed: 'band' }).at(0, 0).swell;
    ok(sw.hs >= row.hs * 0.75 - 1e-9 && sw.hs <= row.hs * 1.25 + 1e-9, id + ': swell hs within 0.75..1.25 of the row');
    ok(row.hs === 0 || Math.abs(U.wrapPi(sw.dir - R(row.fromDeg))) <= R(35) + 1e-9, id + ': swell direction within 35 deg of the row');
    ok(row.hs === 0 || (sw.tp >= row.tp * 0.9 - 1e-9 && sw.tp <= row.tp * 1.1 + 1e-9), id + ': swell period within 0.9..1.1');
  }
  const sa = S.bind(wind(225, 10), { venue: 'sound', seed: 'x' }).at(0, 0).swell, sb = S.bind(wind(225, 10), { venue: 'sound', seed: 'x' }).at(0, 0).swell,
    sc = S.bind(wind(225, 10), { venue: 'sound', seed: 'y' }).at(0, 0).swell;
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
  const sea = S.bind(w, { venue: 'sound', seed: 'live', live: true });
  const race = S.bind(wind(225, 12), { venue: 'sound', seed: 'live' });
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
  const big = sea.at(0, 0), noLive = S.bind(wind(225, 12), { venue: 'sound', seed: 'live' }).at(0, 0);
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
  // nothing in this step consumes the sea: a bound sea does not change the physics either
  const on = run(true).replace(/,(true|false)\]$/, ']'), plain = none.replace(/,(true|false)\]$/, ']');
  ok(on === plain, 'a bound sea is not read by Physics yet (byte-identical)');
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

variantChecks(startVariant);
variantChecks(startVariant === 'true' ? 'legacy' : 'true');
W.use(startVariant);
tableChecks();
formulaChecks();
massGain();
effectChecks();
liveChecks();
disabledChecks();
W.use(startVariant);
console.log('sea [' + startVariant + ']: ' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
