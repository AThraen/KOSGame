// KØS SEJL — js/core/sea.js
// KOS.Sea: the shared, deterministic, offline sea state (wave height, direction, period, swell) and the gentle speed effect.
// Pure logic: no DOM, no wall clock, no Math.random, no network. Loads in Node via tools/harness.js (after world.js).
// Spec: docs/superpowers/specs/2026-12-08-view3d-seastate-sailors-design.md sections 2 and 6.
//
//   const sea = KOS.Sea.bind(wind, override?)   hang the mission's sea on the wind object (non-enumerable wind.sea); null when !KOS.Sea.enabled
//   sea.at(x, y, out?) -> sample                 allocation-free with `out`; clamps to the lattice
//     sample = { hs, dir, tp, lam, wind: {hs, dir, tp, lam, fetch}, swell: {hs, dir, tp, lam}, white, steep }
//     (hs m, dir radians FROM like wind.dir, tp s, lam m, fetch m)
//   sea.amplitudes(x, y, out?) -> Float64Array(10)  the component amplitudes A_i (0..7 wind sea, 8..9 swell) for the 3D water
//   sea.setOverride(patch), sea.windKey (changes when the sea changes), sea.params(), sea.field() (null until the lattice exists)
//   KOS.Sea.effect(cls, sample, heading, speedMs, out?) -> { f, loss, gain }   the speed factor (section 6)
//   KOS.Sea.setLive(obj|null) / KOS.Sea.live, KOS.Sea.setClock(fn)              the Open-Meteo Marine slot (interface only, no fetch)
//   KOS.Sea.fingerprint(variant?)  KOS.Sea.enabled (default true; #sea=0 in the page URL turns it off)
//
// Fetch in this step: ONE uniform value (the override's openKm); the coast-derived lattice replaces it later (the F argument of
// evalSample below is the only place that changes).
(function (root) {
  const KOS = (root.KOS = root.KOS || {});
  const U = KOS.U;
  const G = 9.81;
  const GAIN = 1.5;           // game look (spec 2.2): the SMB formulas times 1.5
  const HS_CAP = 2.5;
  const OPEN_KM = 12;
  const LIVE_MAX_AGE_MS = 3 * 3600 * 1000;

  // Wind-sea table (spec 2.2): wavelength m, table amplitude m, direction offset deg from the travel direction, phase rad.
  const LAM = [40, 26, 13, 8.5, 5.6, 3.7, 2.4, 1.6];
  const AMP = [0.10, 0.1105, 0.119, 0.085, 0.054, 0.034, 0.020, 0.012];
  const OFF = [0, 12, -8, 28, -33, 47, -20, 65];
  const PHASE = [0.9, 0.3, 1.7, 4.1, 2.2, 5.3, 0.9, 3.3];
  const NW = LAM.length;
  const KW = LAM.map(l => 2 * Math.PI / l);
  const SW_A0 = 0.303, SW_A1 = 0.182, SW_L1 = 0.72, SW_OFF1 = 14; // swell: two components (spec 2.2)
  const STEEP_CAP = 0.28;

  // Swell defaults per venue (spec 2.7): open-water reference.
  const VENUE_SWELL = {
    pier: { hs: 0, fromDeg: 0, tp: 5 },
    harbor: { hs: 0.10, fromDeg: 25, tp: 4.5 },
    bay: { hs: 0.22, fromDeg: 20, tp: 5.0 },
    sound: { hs: 0.35, fromDeg: 15, tp: 5.5 },
  };
  const DEFAULT_VENUE = 'sound';

  // ---------------------------------------------------------------- pure formulas
  function makeSample() {
    return { hs: 0, dir: 0, tp: 1, lam: 1.56, wind: { hs: 0, dir: 0, tp: 1, lam: 1.56, fetch: 0 }, swell: { hs: 0, dir: 0, tp: 1, lam: 1.56 }, white: 0, steep: 0 };
  }

  /** Wind-sea significant height, uncapped, for effective fetch F' (m), wind U (m/s), scale kg = k * GAIN. */
  function windHs(Uw, Fp, kg) {
    return Math.min(0.0016 * Uw * Math.sqrt(Fp / G), 0.21 * Uw * Uw / G) * kg;
  }
  function peakPeriod(Uw, Fp) {
    return U.clamp((Uw / (3.5 * G)) * Math.pow(G * Fp / (Uw * Uw), 0.33), 1.0, 9.0);
  }

  /** Evaluate the model for a resolved parameter set P at effective-fetch input F (m) and swell exposure E (0..1). */
  function evalSample(P, F, E, out) {
    const Fp = P.openF + (F - P.openF) * P.shelter;
    let hw = windHs(P.U, Fp, P.k * GAIN);
    const tp = peakPeriod(P.U, Fp);
    const lp = 1.56 * tp * tp;
    let hsS = P.swellHs * P.swellK * E;
    let hs = Math.sqrt(hw * hw + hsS * hsS);
    if (hs > P.hsCap) { const c = P.hsCap / hs; hw *= c; hsS *= c; hs = P.hsCap; }
    const w = out.wind, s = out.swell;
    w.hs = hw; w.dir = P.dir; w.tp = tp; w.lam = lp; w.fetch = Fp;
    s.hs = hsS; s.dir = P.swellDir; s.tp = P.swellTp; s.lam = 1.56 * P.swellTp * P.swellTp;
    out.hs = hs;
    const swellDom = hsS > hw;
    const d = swellDom ? s : w;
    out.dir = d.dir; out.tp = d.tp; out.lam = d.lam;
    out.steep = hs > 0 ? d.hs / d.lam : 0;
    out.white = U.smoothstep(11, 20, P.windKn) * U.smoothstep(0.15, 0.6, hw);
    return out;
  }

  /** The ten component amplitudes (8 wind sea + 2 swell) for a sample (spec 2.2: w_i, sig, A_i with the steepness cap). */
  function amplitudesOf(sample, out) {
    const A = out || new Float64Array(NW + 2);
    const lp = sample.wind.lam, hw = sample.wind.hs;
    let sum = 0;
    const wi = amplitudesOf.w || (amplitudesOf.w = new Float64Array(NW));
    for (let i = 0; i < NW; i++) {
      wi[i] = 1 - U.smoothstep(1.0, 2.2, LAM[i] / lp);
      const q = AMP[i] * wi[i];
      sum += q * q;
    }
    const sig = Math.sqrt(0.5 * sum) + 1e-9;
    for (let i = 0; i < NW; i++) A[i] = Math.min(AMP[i] * wi[i] * hw / (4 * sig), STEEP_CAP / KW[i]);
    A[NW] = SW_A0 * sample.swell.hs;
    A[NW + 1] = SW_A1 * sample.swell.hs;
    return A;
  }

  // ---------------------------------------------------------------- the speed effect (section 6)
  function bMaxOf(cls) {
    switch (cls && cls.id) {
      case 'feva': case 'ilca': case '29er': return 0.06;
      case 'j70': return 0.04;
      case 'hboat': case 'rib': return 0.02;
      default: return 0.03;
    }
  }
  function capLossOf(cls) {
    const id = cls && cls.id;
    return id === 'hboat' || id === 'j70' || id === 'rib' ? 0.10 : 0.20;
  }
  function systemTerms(L, hs, lam, dir, tp, heading, bMax) {
    // returns resistance s and surf term through the module scratch (s_j, surf_j)
    const phi = U.wrapPi(dir - heading);
    const c = Math.cos(phi), sn = Math.sin(phi);
    const a = Math.max(0, c) + 0.25 * sn * sn;
    const q = lam / L;
    const r = U.smoothstep(0.5, 1.2, q) * (1 - 0.6 * U.smoothstep(4, 12, q));
    tmp.s = a * r * hs / L;
    const head = Math.max(0, -c);
    const cw = 1.56 * tp;
    tmp.surf = bMax * head * head * U.smoothstep(0.45, 0.9, cw > 0 ? tmp.speed / cw : 0) * U.clamp(hs / 0.6, 0, 1);
  }
  const tmp = { s: 0, surf: 0, speed: 0 };
  function effect(cls, sample, heading, speedMs, out) {
    const o = out || { f: 1, loss: 0, gain: 0 };
    const L = cls.length > 0 ? cls.length : 4;
    const bMax = bMaxOf(cls), capLoss = capLossOf(cls);
    tmp.speed = speedMs > 0 ? speedMs : 0;
    const w = sample.wind, s = sample.swell;
    systemTerms(L, w.hs, w.lam, w.dir, w.tp, heading, bMax);
    const sw = tmp.s, gw = tmp.surf;
    systemTerms(L, s.hs, s.lam, s.dir, s.tp, heading, bMax);
    const ss = tmp.s, gs = tmp.surf;
    const loss = U.clamp(0.45 * Math.sqrt(sw * sw + ss * ss), 0, capLoss);
    const gain = U.clamp(Math.max(gw, gs), 0, bMax);
    o.loss = loss; o.gain = gain; o.f = 1 - loss + gain;
    return o;
  }

  // ---------------------------------------------------------------- live data slot (spec 2.8, interface only)
  let live = null, liveVer = 0, clock = null;
  /** Days since 1970-01-01 -> ms for an ISO 8601 UTC time ('2026-12-08T14:00' or with seconds / Z); NaN when unparsable. No Date. */
  function parseIso(t) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(String(t));
    if (!m) return NaN;
    const y0 = +m[1], mo = +m[2], d = +m[3];
    const y = mo <= 2 ? y0 - 1 : y0;
    const era = Math.floor(y / 400), yoe = y - era * 400;
    const doy = Math.floor((153 * (mo + (mo > 2 ? -3 : 9)) + 2) / 5) + d - 1;
    const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
    const days = era * 146097 + doe - 719468;
    return ((days * 24 + (+m[4] || 0)) * 60 + (+m[5] || 0)) * 60000 + (+m[6] || 0) * 1000;
  }
  function liveFresh() {
    if (!live || typeof clock !== 'function') return false;
    const t = parseIso(live.time), now = clock();
    return isFinite(t) && isFinite(now) && now - t <= LIVE_MAX_AGE_MS;
  }
  const num = v => (typeof v === 'number' && isFinite(v) ? v : null);

  // ---------------------------------------------------------------- parameter resolution
  function resolve(wind, ov, useLive) {
    const base = wind.base || { dir: 0, speed: 10 };
    const venueId = VENUE_SWELL[ov.venue] ? ov.venue : DEFAULT_VENUE;
    const row = VENUE_SWELL[venueId];
    const calm = !!ov.calm;
    let k = calm ? 0 : num(ov.k) !== null ? ov.k : 1;
    const shelter = U.clamp(num(ov.shelter) !== null ? ov.shelter : 1, 0, 1);
    const openF = (num(ov.openKm) !== null && ov.openKm > 0 ? ov.openKm : OPEN_KM) * 1000;
    const swellK = num(ov.swellK) !== null ? ov.swellK : 1;
    const hsCap = num(ov.hsCap) !== null && ov.hsCap > 0 ? ov.hsCap : HS_CAP;
    const windKn = Math.max(0, base.speed);
    const Uw = Math.max(0.5, U.ms(windKn));
    // swell: false / calm = none; own object; otherwise the venue row varied by the seed
    let sHs, sDirDeg, sTp;
    if (calm || ov.swell === false) { sHs = 0; sDirDeg = row.fromDeg; sTp = row.tp; }
    else {
      const o = ov.swell && typeof ov.swell === 'object' ? ov.swell : null;
      const r = U.rng(U.hash('sea:' + (ov.seed === undefined || ov.seed === null ? '' : ov.seed)));
      const r1 = r(), r2 = r(), r3 = r();
      sHs = row.hs * (0.75 + 0.5 * r1);
      sDirDeg = row.fromDeg + 70 * (r2 - 0.5);
      sTp = row.tp * (0.9 + 0.2 * r3);
      if (o) {
        if (num(o.hs) !== null) sHs = o.hs;
        if (num(o.fromDeg) !== null) sDirDeg = o.fromDeg;
        if (num(o.tp) !== null && o.tp > 0) sTp = o.tp;
      }
    }
    if (useLive && !calm) {
      if (ov.swell !== false) {
        if (num(live.swell_wave_height) !== null) sHs = Math.max(0, live.swell_wave_height);
        if (num(live.swell_wave_direction) !== null) sDirDeg = live.swell_wave_direction;
        if (num(live.swell_wave_period) !== null && live.swell_wave_period > 0) sTp = live.swell_wave_period;
      }
      if (num(live.wind_wave_height) !== null) {
        const h0 = windHs(Uw, openF, GAIN);
        k *= U.clamp(h0 > 1e-6 ? live.wind_wave_height / h0 : 1, 0.5, 2);
      }
    }
    return {
      dir: base.dir, windKn, U: Uw, k, shelter, openF, gain: GAIN, hsCap, venue: venueId, live: !!useLive,
      swellHs: Math.max(0, sHs), swellDir: U.wrapPi(U.rad(sDirDeg)), swellTp: sTp, swellK,
    };
  }

  // ---------------------------------------------------------------- the lattice (clamp target)
  // Queries outside the venue union (+400 m) are clamped to it, so the sea outside is the edge value, never NaN.
  let latKey = null, lat = null;
  function lattice() {
    const W = KOS.World;
    if (!W || !W.venues) return null;
    if (lat && latKey === W.venues && lat.variant === W.variant) return lat;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const id of Object.keys(W.venues)) {
      const b = W.venues[id].bounds;
      if (!b) continue;
      if (b.x0 < x0) x0 = b.x0; if (b.y0 < y0) y0 = b.y0; if (b.x1 > x1) x1 = b.x1; if (b.y1 > y1) y1 = b.y1;
    }
    latKey = W.venues;
    lat = isFinite(x0) ? { variant: W.variant, x0: x0 - 400, y0: y0 - 400, x1: x1 + 400, y1: y1 + 400, cell: 40 } : null;
    return lat;
  }

  // ---------------------------------------------------------------- bind
  function bind(wind, override) {
    if (!Sea.enabled || !wind) return null;
    let ov = Object.assign({}, override || {});
    let ver = 0, P = null, pKey = '', pLive = false;

    function useLive() { return !!(ov.live && live && Sea.enabled && liveFresh()); }
    function params() {
      const ul = useLive();
      const key = wind.base.dir + ':' + wind.base.speed + ':' + ver + ':' + (ul ? liveVer : 0);
      if (!P || key !== pKey || ul !== pLive) { P = resolve(wind, ov, ul); pKey = key; pLive = ul; }
      return P;
    }
    const sea = {
      override: ov,
      at(x, y, out) {
        const o = out || makeSample();
        const L = lattice();
        if (L) { x = x < L.x0 ? L.x0 : x > L.x1 ? L.x1 : x; y = y < L.y0 ? L.y0 : y > L.y1 ? L.y1 : y; }
        const p = params();
        return evalSample(p, p.openF, 1, o); // uniform fetch (the lattice comes later)
      },
      amplitudes(x, y, out) { return amplitudesOf(sea.at(x, y, scratch), out); },
      setOverride(patch) {
        ov = Object.assign({}, ov, patch || {});
        sea.override = ov; ver++; P = null;
        return sea;
      },
      params() { return params(); },
      field() { return null; },
      get windKey() {
        const b = wind.base, ul = useLive();
        return b.dir.toFixed(4) + ':' + b.speed.toFixed(3) + ':' + ver + (ul ? ':L' + liveVer : '');
      },
    };
    const scratch = makeSample();
    Object.defineProperty(wind, 'sea', { value: sea, writable: true, configurable: true, enumerable: false });
    return sea;
  }

  function setLive(obj) {
    live = obj && typeof obj === 'object' ? obj : null;
    liveVer++;
    return live;
  }
  function setClock(fn) { clock = typeof fn === 'function' ? fn : null; liveVer++; }

  /** A stable string of 64 sampled points (8 x 8 grid, two winds), for the cross-device equality tests. */
  function fingerprint(variant) {
    const W = KOS.World;
    const prev = W && W.variant;
    if (variant && W && W.use && variant !== prev) W.use(variant);
    let h = 2166136261 >>> 0;
    const w = { base: { dir: U.rad(225), speed: 12 } };
    const was = Sea.enabled; Sea.enabled = true;
    const sea = bind(w, { venue: 'sound', seed: 'fingerprint' });
    const o = makeSample();
    for (let j = 0; j < 8; j++) {
      for (let i = 0; i < 8; i++) {
        if (j === 4 && i === 0) { w.base.dir = U.rad(100); w.base.speed = 7; }
        sea.at(-3500 + i * 1000, -3500 + j * 1000, o);
        const s = [o.hs, o.dir, o.tp, o.wind.fetch, o.swell.hs, o.white].map(v => v.toFixed(5)).join(',');
        for (let c = 0; c < s.length; c++) { h ^= s.charCodeAt(c); h = Math.imul(h, 16777619) >>> 0; }
      }
    }
    delete w.sea; Sea.enabled = was;
    if (variant && W && W.use && variant !== prev) W.use(prev);
    return ('00000000' + h.toString(16)).slice(-8);
  }

  const Sea = {
    enabled: true,
    bind, effect, setLive, setClock, fingerprint,
    get live() { return live; },
    bMax: bMaxOf, capLoss: capLossOf,
    // data for the 3D water and the tests
    GAIN, HS_CAP, G, NW, LAM, AMP, OFF, PHASE, VENUE_SWELL,
    SWELL: { a0: SW_A0, a1: SW_A1, lamRatio1: SW_L1, off1Deg: SW_OFF1 },
    windHs, peakPeriod, evalSample, amplitudesOf, makeSample, parseIso,
  };
  try {
    if (root.location && root.location.hash && /[#&]sea=0(?![0-9])/.test(root.location.hash)) Sea.enabled = false;
  } catch (e) { /* no location: stay enabled */ }
  KOS.Sea = Sea;
})(typeof window !== 'undefined' ? window : globalThis);
