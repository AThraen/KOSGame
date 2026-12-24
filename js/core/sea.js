// KØS SEJL — js/core/sea.js
// KOS.Sea: the shared, deterministic, offline sea state (wave height, direction, period, swell) and the gentle speed effect.
// Pure logic: no DOM, no clock, no randomness, no network. Loads in Node via tools/harness.js (after world.js).
// Spec: docs/superpowers/specs/2026-12-08-view3d-seastate-sailors-design.md sections 2 and 6.
//
//   const sea = KOS.Sea.bind(wind, override?)   hang the mission's sea on the wind object (non-enumerable wind.sea); null when !KOS.Sea.enabled
//                                     (override.fair: bind even when switched off; live races use it so #sea=0 cannot change one boat)
//   sea.at(x, y, out?) -> sample                 allocation-free with `out`; clamps to the lattice
//     sample = { hs, dir, tp, lam, wind: {hs, dir, tp, lam, fetch}, swell: {hs, dir, tp, lam}, white, steep }
//     (hs m, dir radians FROM like wind.dir, tp s, lam m, fetch m)
//   sea.amplitudes(x, y, out?) -> Float64Array(10)  the component amplitudes A_i (0..7 wind sea, 8..9 swell) for the 3D water
//   sea.setOverride(patch), sea.windKey (changes when the sea changes), sea.params()
//   sea.warm(sector?, budgetMs?, now?) pre-computes a sector of the fetch lattice (or the two sectors + swell exposure this sea needs), time-sliced
//     when a ms clock is given (now, or KOS.Sea.setTimer); true when done.  sea.field() -> null until warm, then the lattice for the 3D water:
//     { x0, y0, cell, nx, ny, key, fetchA, fetchB, u, swellE, params }   (x0, y0 = lattice corner; cell centres at x0 + (i + 0.5) cell)
//   sea.layers() -> { x0, y0, cell, nx, ny, id, sector(s), exposure() } the raw sector / exposure arrays (null until computed) for the 3D water's own blend
//   KOS.Sea.effect(cls, sample, heading, speedMs, out?) -> { f, loss, gain }   the speed factor (section 6)
//   KOS.Sea.refFactor(wind, cls, x?, y?) -> mean f over 16 headings (par times; 1 without a bound sea)
//   KOS.Sea.refFactorAlong(wind, cls, pts) -> refFactor averaged over a route's points (what the par times use)
//   KOS.Sea.setLive(obj|null) / KOS.Sea.live, KOS.Sea.setClock(fn)              the Open-Meteo Marine slot (interface only, no fetch)
//   KOS.Sea.fingerprint(variant?)  KOS.Sea.enabled (default true; #sea=0 in the page URL turns it off)
//   KOS.Sea.raster() / lattice() / solidAt() / fetchAt() / exposureAt() / probeRay() / reset() / EDGE_KM   geometry, for the tests and the 3D bundle
//
// Fetch (spec 2.3, step R1b). On first use per world (KOS.World.variant + KOS.World.venues identity) the coast polygon, islands, de-duplicated
// breakwaters and quay piers are rasterised into 8 m cells over the coast box padded with 600 m of water (scanline fill + one-cell edge dilation;
// a 24 m max-pooled copy serves the long rays). Effective fetch lives on a 40 m lattice over the venue bounds + 400 m: 16 sectors x 5 rays
// (-30..+30 degrees, cos^2 weights), 8 m steps for 400 m then 24 m pooled steps, lazily memoised per (variant, sector) in Float32Arrays
// (NaN = not computed). The ray directions are the literal SIN48 / COS48 table and the raster is stepped on the integer grid (one cell per
// step along the dominant axis): no trigonometry in the ray stepping. A ray that leaves the raster adds EDGE_KM[variant][sector] km of open sea.
// Swell exposure E (2.4): 3 rays (-12, 0, +12 degrees around the swell direction quantised to 7.5 degrees), smoothstep(120, 2500, open
// distance), 5 km cap, one lattice per swell direction. The 'shelter' override scales E as well as the fetch (E' = 1 + (E - 1) shelter).
//
// TUNING (R1b). EDGE_KM (km of open sea beyond the raster edge per wind sector N, NNE, NE, ENE, E, ESE, SE; the other nine sectors are 0
// because land lies there) was fitted per variant against 10 kn winds, no swell, shelter 1 (peak = maximum over the 16 sector directions):
//   legacy 12, 6, 5, 4, 3, 2, 1   Sound 0.49 m (N, F 15.4 km), bay school centre 0.35, bay race area 0.34, club basin 0.08 (W, F 0.4 km)
//   true   14, 8, 6, 4, 3, 2, 1   Sound 0.49 m (N, F 15.6 km), bay school centre 0.37, bay race area 0.38, club basin 0.21 (NNE, F 2.9 km)
// The Sound is on target (~0.5 m). The bay peak (NNE / NE, where it really is open) is 0.34-0.38 m instead of 0.2-0.3: every other direction is
// 0.07-0.2. The orderings basin <= bay <= Sound at all 16 directions would break below that (the bay's raster fetch towards NE is longer than
// the Sound's; only the edge km lift the Sound above it). The legacy basin is geometry-limited (0.08 at W), the true basin is open to NNE
// (0.21). Exposure E: legacy basin 0.0, true basin 0.27-0.41, bay 0.4-1.0, Sound 1.0; the legacy harbor channel is aligned with the default
// 25 degree swell (E about 1.0, so its swell is 0.10 m). tools/test-sea.js holds the measured thresholds.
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
  let ambScratch = null;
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
    const Es = 1 + (E - 1) * P.shelter; // shelter 0 ignores the map for the swell too
    let hsS = P.swellHs * P.swellK * Es;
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

  /** Mean speed factor over 16 headings at one point (default: the origin, the course centre in game coordinates) at half the class top speed:
   *  the factor for par times (R6). 1 when no sea is bound to `wind` or the sea is off. */
  let refSample = null;
  function refFactor(wind, cls, x, y) {
    const se = wind && wind.sea;
    if (!se || (!Sea.enabled && !se.fair) || !cls) return 1;
    const smp = se.at(x || 0, y || 0, refSample || (refSample = makeSample()));
    const sp = U.ms((cls.maxKn || 6) * 0.5), o = { f: 1, loss: 0, gain: 0 };
    let sum = 0;
    for (let k = 0; k < 16; k++) sum += effect(cls, smp, k * Math.PI / 8, sp, o).f;
    return sum / 16;
  }
  /** refFactor averaged over a route's points ({x,y}[]): the sea differs a lot between the sheltered harbour and open water. 1 when no sea. */
  function refFactorAlong(wind, cls, pts) {
    if (!pts || !pts.length) return refFactor(wind, cls, 0, 0);
    let s = 0, n = 0;
    for (const p of pts) if (p && isFinite(p.x) && isFinite(p.y)) { s += refFactor(wind, cls, p.x, p.y); n++; }
    return n ? s / n : 1;
  }

  // ---------------------------------------------------------------- live data slot (spec 2.8, interface only)
  let live = null, liveVer = 0, clock = null;
  /** Days since 1970-01-01 -> ms for an ISO 8601 UTC time ('2026-12-08T14:00' or with seconds / Z); NaN when unparsable. */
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

  // ---------------------------------------------------------------- the solid raster, the fetch lattice, the rays (spec 2.3, 2.4)
  const CELL = 8, POOL = 3, LAT = 40, PAD = 600, NEAR = 400, NSEC = 16, SWELL_CAP = 5000;
  // 48 ray directions, 7.5 degrees apart, from north (k = 0) clockwise: written down, not computed, so every JS engine steps the
  // same cells. The unit vector of direction k is (SIN48[k], -COS48[k]) (x east, y south, like KOS.U.vec). A sector s (22.5 degrees)
  // uses k = 3 s + {-4, -2, 0, 2, 4} (-30, -15, 0, +15, +30 degrees).
  const SIN48 = [
    0.0, 0.130526192, 0.258819045, 0.382683432, 0.5, 0.608761429, 0.707106781, 0.79335334,
    0.866025404, 0.923879533, 0.965925826, 0.991444861, 1.0, 0.991444861, 0.965925826, 0.923879533,
    0.866025404, 0.79335334, 0.707106781, 0.608761429, 0.5, 0.382683432, 0.258819045, 0.130526192,
    0.0, -0.130526192, -0.258819045, -0.382683432, -0.5, -0.608761429, -0.707106781, -0.79335334,
    -0.866025404, -0.923879533, -0.965925826, -0.991444861, -1.0, -0.991444861, -0.965925826, -0.923879533,
    -0.866025404, -0.79335334, -0.707106781, -0.608761429, -0.5, -0.382683432, -0.258819045, -0.130526192];
  const COS48 = [
    1.0, 0.991444861, 0.965925826, 0.923879533, 0.866025404, 0.79335334, 0.707106781, 0.608761429,
    0.5, 0.382683432, 0.258819045, 0.130526192, 0.0, -0.130526192, -0.258819045, -0.382683432,
    -0.5, -0.608761429, -0.707106781, -0.79335334, -0.866025404, -0.923879533, -0.965925826, -0.991444861,
    -1.0, -0.991444861, -0.965925826, -0.923879533, -0.866025404, -0.79335334, -0.707106781, -0.608761429,
    -0.5, -0.382683432, -0.258819045, -0.130526192, 0.0, 0.130526192, 0.258819045, 0.382683432,
    0.5, 0.608761429, 0.707106781, 0.79335334, 0.866025404, 0.923879533, 0.965925826, 0.991444861];
  const RAY_STEP = [-4, -2, 0, 2, 4];
  const RAY_W = [0.75, 0.933012702, 1.0, 0.933012702, 0.75]; // cos^2 of -30, -15, 0, 15, 30 degrees
  const RAY_WSUM = 4.366025404;
  const SIN12 = 0.207911691, COS12 = 0.978147601;            // the swell exposure rays are the swell direction and +-12 degrees

  // Open sea beyond the raster edge in km, per variant and wind sector (N, NNE, NE, ENE, E, ESE, SE, SSE, S, SSW, SW, WSW, W, WNW, NW, NNW):
  // the Sound opens to the north and east, land lies elsewhere. Tuned in R1b (see the file header); the raster edge sits in very
  // different places on the two maps, hence one row per variant.
  const EDGE_KM = {
    legacy: [12, 6, 5, 4, 3, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    true: [14, 8, 6, 4, 3, 2, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  };
  function edgeM(variant, sector) { const t = EDGE_KM[variant]; return t ? t[sector] * 1000 : 0; }

  let timer = null; // optional pacing clock for warm(): scheduling only, it never feeds a value (set by the 3D bundle)

  function polyBox(p) {
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (let i = 0; i < p.length; i++) { const q = p[i]; if (q[0] < a) a = q[0]; if (q[0] > c) c = q[0]; if (q[1] < b) b = q[1]; if (q[1] > d) d = q[1]; }
    return [a, b, c, d];
  }

  /** Mark the 3 x 3 cells around every sample (4 m) of an edge: the one-cell dilation that keeps a thin wall closed. */
  function dilateEdge(R, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay, n = Math.ceil(Math.sqrt(dx * dx + dy * dy) / 4) || 1, nx = R.nx, ny = R.ny, m = R.solid;
    for (let t = 0; t <= n; t++) {
      const cx = Math.floor((ax + dx * t / n - R.x0) / CELL), cy = Math.floor((ay + dy * t / n - R.y0) / CELL);
      for (let j = cy - 1; j <= cy + 1; j++) {
        if (j < 0 || j >= ny) continue;
        for (let i = cx - 1; i <= cx + 1; i++) if (i >= 0 && i < nx) m[j * nx + i] = 1;
      }
    }
  }
  /** Even-odd scanline fill at cell-centre rows, then the edge dilation. */
  function fillPoly(R, p) {
    const n = p.length, nx = R.nx, ny = R.ny, m = R.solid, bb = polyBox(p);
    let j0 = Math.floor((bb[1] - R.y0) / CELL), j1 = Math.floor((bb[3] - R.y0) / CELL);
    if (j0 < 0) j0 = 0; if (j1 > ny - 1) j1 = ny - 1;
    const xs = [];
    for (let j = j0; j <= j1; j++) {
      const yc = R.y0 + (j + 0.5) * CELL;
      xs.length = 0;
      for (let i = 0, k = n - 1; i < n; k = i++) {
        const a = p[k], b = p[i];
        if ((a[1] <= yc) !== (b[1] <= yc)) xs.push(a[0] + (yc - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
      }
      xs.sort((u, v) => u - v);
      for (let q = 0; q + 1 < xs.length; q += 2) {
        let i0 = Math.ceil((xs[q] - R.x0) / CELL - 0.5), i1 = Math.ceil((xs[q + 1] - R.x0) / CELL - 0.5) - 1;
        if (i0 < 0) i0 = 0; if (i1 > nx - 1) i1 = nx - 1;
        for (let i = i0; i <= i1; i++) m[j * nx + i] = 1;
      }
    }
    for (let i = 0, k = n - 1; i < n; k = i++) dilateEdge(R, p[k][0], p[k][1], p[i][0], p[i][1]);
  }

  /** The solid raster of the current world: coast, islands, breakwaters (once each, by identity), quay piers. */
  function buildRaster(W) {
    const seen = new Set(), land = [], solids = [];
    for (const id of Object.keys(W.venues)) {
      const v = W.venues[id];
      for (const p of v.land || []) if (!seen.has(p)) { seen.add(p); land.push(p); solids.push(p); }
      for (const p of v.breakwaters || []) if (!seen.has(p)) { seen.add(p); solids.push(p); }
      for (const p of v.piers || []) if (p.kind === 'quay' && !seen.has(p)) { seen.add(p); solids.push(p); }
    }
    let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity;
    for (const p of land.length ? land : solids) { const q = polyBox(p); if (q[0] < a) a = q[0]; if (q[1] < b) b = q[1]; if (q[2] > c) c = q[2]; if (q[3] > d) d = q[3]; }
    if (!isFinite(a)) return null;
    const x0 = a - PAD, y0 = b - PAD, step = CELL * POOL;
    const nx = Math.ceil((c + PAD - x0) / step) * POOL, ny = Math.ceil((d + PAD - y0) / step) * POOL;
    const R = { x0, y0, nx, ny, solid: new Uint8Array(nx * ny), pooled: null, px: nx / POOL, py: ny / POOL, polys: solids.length };
    for (const p of solids) fillPoly(R, p);
    const px = R.px, py = R.py, pooled = new Uint8Array(px * py), m = R.solid;
    for (let j = 0; j < ny; j++) for (let i = 0, row = j * nx, prow = ((j / POOL) | 0) * px; i < nx; i++) if (m[row + i]) pooled[prow + ((i / POOL) | 0)] = 1;
    R.pooled = pooled;
    return R;
  }

  let rayExit = false; // set by castRay: the ray left (or started outside) the raster
  /** Open distance in m from (sx, sy) along the unit vector (ux, uy): 8 m cells for 400 m, then 24 m pooled cells, until a solid
   *  cell, the raster edge (rayExit) or `cap`. Integer-grid stepping: one cell per step along the dominant axis. */
  function castRay(R, sx, sy, ux, uy, cap) {
    rayExit = false;
    const nx = R.nx, ny = R.ny;
    let px = (sx - R.x0) / CELL, py = (sy - R.y0) / CELL;
    const ax = ux < 0 ? -ux : ux, ay = uy < 0 ? -uy : uy, mx = ax > ay ? ax : ay;
    if (!(px >= 0 && px < nx && py >= 0 && py < ny)) {
      // outside the raster: open water; the way to the raster edge if it comes back in, else 0
      rayExit = true;
      const bx = R.x0 + nx * CELL, by = R.y0 + ny * CELL;
      let t0 = 0, t1 = Infinity;
      if (ux === 0) { if (sx < R.x0 || sx > bx) return 0; } else {
        let a = (R.x0 - sx) / ux, b = (bx - sx) / ux; if (a > b) { const t = a; a = b; b = t; }
        if (a > t0) t0 = a; if (b < t1) t1 = b;
      }
      if (uy === 0) { if (sy < R.y0 || sy > by) return 0; } else {
        let a = (R.y0 - sy) / uy, b = (by - sy) / uy; if (a > b) { const t = a; a = b; b = t; }
        if (a > t0) t0 = a; if (b < t1) t1 = b;
      }
      return t0 <= t1 && t1 > 0 ? t0 : 0;
    }
    const dpx = ux / mx, dpy = uy / mx, len1 = CELL / mx, n1 = Math.ceil(NEAR / len1), m = R.solid;
    for (let s = 1; s <= n1; s++) {
      const fx = px + s * dpx, fy = py + s * dpy;
      if (fx < 0 || fx >= nx || fy < 0 || fy >= ny) { rayExit = true; return s * len1; }
      if (m[(fy | 0) * nx + (fx | 0)] !== 0) return s * len1;
    }
    const d1 = n1 * len1;
    if (d1 >= cap) return cap;
    const len2 = len1 * POOL, qx = (sx + ux * d1 - R.x0) / (CELL * POOL), qy = (sy + uy * d1 - R.y0) / (CELL * POOL), pw = R.px, ph = R.py, pm = R.pooled;
    const n2 = cap === Infinity ? Infinity : Math.ceil((cap - d1) / len2);
    for (let s = 1; s <= n2; s++) {
      const fx = qx + s * dpx, fy = qy + s * dpy;
      if (fx < 0 || fx >= pw || fy < 0 || fy >= ph) { rayExit = true; return d1 + s * len2; }
      if (pm[(fy | 0) * pw + (fx | 0)] !== 0) return d1 + s * len2;
    }
    return cap;
  }

  // ---- the per-world context: raster, lattice and the lazily filled fetch / exposure arrays
  let ctx = null;
  function context() {
    const W = KOS.World;
    if (!W || !W.venues) return null;
    if (ctx && ctx.venues === W.venues && ctx.variant === W.variant) return ctx;
    ctx = null;
    const R = buildRaster(W);
    if (!R) return null;
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const id of Object.keys(W.venues)) {
      const b = W.venues[id].bounds;
      if (!b) continue;
      if (b.x0 < x0) x0 = b.x0; if (b.y0 < y0) y0 = b.y0; if (b.x1 > x1) x1 = b.x1; if (b.y1 > y1) y1 = b.y1;
    }
    if (!isFinite(x0)) return null;
    x0 -= 400; y0 -= 400; x1 += 400; y1 += 400;
    const nx = Math.ceil((x1 - x0) / LAT), ny = Math.ceil((y1 - y0) / LAT), n = nx * ny;
    ctx = {
      venues: W.venues, variant: W.variant, R, x0, y0, x1: x0 + nx * LAT, y1: y0 + ny * LAT, cell: LAT, nx, ny, n,
      sec: new Array(NSEC).fill(null), secJob: new Array(NSEC).fill(null), exp: new Array(SIN48.length).fill(null), expJob: new Array(SIN48.length).fill(null), ones: null,
    };
    return ctx;
  }
  function isSolid(R, x, y) {
    const i = Math.floor((x - R.x0) / CELL), j = Math.floor((y - R.y0) / CELL);
    return i >= 0 && i < R.nx && j >= 0 && j < R.ny && R.solid[j * R.nx + i] !== 0;
  }
  const centreX = (c, idx) => c.x0 + ((idx % c.nx) + 0.5) * LAT;
  const centreY = (c, idx) => c.y0 + (((idx / c.nx) | 0) + 0.5) * LAT;

  /** Effective fetch (m) of a lattice cell for a wind sector: the cos^2-weighted mean of 5 rays; 0 on a solid cell. */
  function fetchCell(c, idx, sec) {
    const sx = centreX(c, idx), sy = centreY(c, idx);
    if (isSolid(c.R, sx, sy)) return 0;
    const edge = edgeM(c.variant, sec);
    let sum = 0;
    for (let r = 0; r < 5; r++) {
      const k = (3 * sec + RAY_STEP[r] + 48) % 48;
      let d = castRay(c.R, sx, sy, SIN48[k], -COS48[k], Infinity);
      if (rayExit) d += edge;
      sum += RAY_W[r] * d;
    }
    return sum / RAY_WSUM;
  }
  /** Swell exposure of a lattice cell for the swell direction k0 (table index): the mean of smoothstep(120, 2500, open distance) of 3 rays. */
  function exposureCell(c, idx, k0) {
    const sx = centreX(c, idx), sy = centreY(c, idx);
    if (isSolid(c.R, sx, sy)) return 0;
    const ux = SIN48[k0], uy = -COS48[k0], edge = edgeM(c.variant, Math.round(k0 / 3) % NSEC);
    let sum = 0;
    for (let r = -1; r <= 1; r++) {
      const sn = r * SIN12, vx = ux * COS12 - uy * sn, vy = uy * COS12 + ux * sn;
      let d = castRay(c.R, sx, sy, vx, vy, SWELL_CAP);
      if (rayExit) d = Math.min(SWELL_CAP, d + edge);
      sum += U.smoothstep(120, 2500, d);
    }
    return sum / 3;
  }
  const TWO_PI = 2 * Math.PI;
  function norm2Pi(a) { return a - TWO_PI * Math.floor(a / TWO_PI); }
  function sectorArr(c, s) { return c.sec[s] || (c.sec[s] = new Float32Array(c.n).fill(NaN)); }
  function expArr(c, k) { return c.exp[k] || (c.exp[k] = new Float32Array(c.n).fill(NaN)); }
  const dirIndex = dir => Math.round(norm2Pi(dir) / (TWO_PI / SIN48.length)) % SIN48.length;

  /** The lattice corner cells and weights of a query (clamped to the lattice: outside it the edge cell is returned). */
  const corner = { i: 0, w00: 0, w10: 0, w01: 0, w11: 0 };
  function locate(c, x, y) {
    let gx = (x - c.x0) / LAT - 0.5, gy = (y - c.y0) / LAT - 0.5;
    gx = gx < 0 ? 0 : gx > c.nx - 1 ? c.nx - 1 : gx; gy = gy < 0 ? 0 : gy > c.ny - 1 ? c.ny - 1 : gy;
    let i0 = gx | 0, j0 = gy | 0;
    if (i0 > c.nx - 2) i0 = c.nx - 2; if (j0 > c.ny - 2) j0 = c.ny - 2;
    const fx = gx - i0, fy = gy - j0;
    corner.i = j0 * c.nx + i0;
    corner.w00 = (1 - fx) * (1 - fy); corner.w10 = fx * (1 - fy); corner.w01 = (1 - fx) * fy; corner.w11 = fx * fy;
  }
  function cellF(c, arr, sec, idx) { let v = arr[idx]; if (v !== v) { arr[idx] = fetchCell(c, idx, sec); v = arr[idx]; } return v; } // read back: the Float32 rounding must not depend on cold or warm
  function cellE(c, arr, k0, idx) { let v = arr[idx]; if (v !== v) { arr[idx] = exposureCell(c, idx, k0); v = arr[idx]; } return v; }
  /** F(x, y, wind dir): bilinear in the lattice of lerp(fetch[s0], fetch[s1], u), metres. */
  function fetchAt(c, x, y, dirRad) {
    const f16 = norm2Pi(dirRad) / TWO_PI * NSEC, fl = Math.floor(f16), u = f16 - fl, s0 = fl % NSEC, s1 = (s0 + 1) % NSEC;
    const A = sectorArr(c, s0), B = u === 0 ? A : sectorArr(c, s1), n = c.nx;
    locate(c, x, y);
    const i00 = corner.i, w00 = corner.w00, w10 = corner.w10, w01 = corner.w01, w11 = corner.w11;
    // the per-corner blend, inlined (hot: no closure per call); same arithmetic in the same order as before
    let q00 = cellF(c, A, s0, i00), q10 = cellF(c, A, s0, i00 + 1), q01 = cellF(c, A, s0, i00 + n), q11 = cellF(c, A, s0, i00 + n + 1);
    if (u !== 0) {
      q00 = q00 + (cellF(c, B, s1, i00) - q00) * u; q10 = q10 + (cellF(c, B, s1, i00 + 1) - q10) * u;
      q01 = q01 + (cellF(c, B, s1, i00 + n) - q01) * u; q11 = q11 + (cellF(c, B, s1, i00 + n + 1) - q11) * u;
    }
    return w00 * q00 + w10 * q10 + w01 * q01 + w11 * q11;
  }
  /** Swell exposure E(x, y) 0..1 for a swell direction (rad FROM, quantised to the 7.5 degree table). */
  function exposureAt(c, x, y, swellDirRad) {
    const k0 = dirIndex(swellDirRad), A = expArr(c, k0), n = c.nx;
    locate(c, x, y);
    const i00 = corner.i;
    return corner.w00 * cellE(c, A, k0, i00) + corner.w10 * cellE(c, A, k0, i00 + 1) + corner.w01 * cellE(c, A, k0, i00 + n) + corner.w11 * cellE(c, A, k0, i00 + n + 1);
  }

  /** Fill (part of) an array job, one lattice row at a time; true when complete. `now` / `deadline` only pace the slicing. */
  function runJob(c, job, now, deadline) {
    const arr = job.arr, n = c.n;
    while (job.next < n) {
      const end = Math.min(n, job.next + c.nx);
      for (let i = job.next; i < end; i++) if (arr[i] !== arr[i]) arr[i] = job.kind === 0 ? fetchCell(c, i, job.id) : exposureCell(c, i, job.id);
      job.next = end;
      if (now && job.next < n && now() >= deadline) break;
    }
    return job.next >= n;
  }
  function jobOf(c, kind, id) {
    const list = kind === 0 ? c.secJob : c.expJob;
    return list[id] || (list[id] = { kind, id, arr: kind === 0 ? sectorArr(c, id) : expArr(c, id), next: 0 });
  }
  function jobDone(c, kind, id) { const j = (kind === 0 ? c.secJob : c.expJob)[id]; return !!j && j.next >= c.n; }

  // ---------------------------------------------------------------- bind
  // a == b as String(a) == String(b) would say (the old string cache key): numbers by value, NaN equal to NaN, anything else by its string
  function sameKey(a, b) {
    if (a === b) return true;
    if (typeof a === 'number' && typeof b === 'number') return a !== a && b !== b;
    return String(a) === String(b);
  }
  function bind(wind, override) {
    // override.fair (live races): every boat must see the same sea, so #sea=0 on one client cannot switch it off there
    if (!wind || (!Sea.enabled && !(override && override.fair))) return null;
    let ov = Object.assign({}, override || {});
    let ver = 0, P = null, pDir = 0, pSpeed = 0, pVer = 0, pLv = 0, pLive = false;

    function useLive() { return !!(ov.live && live && Sea.enabled && liveFresh()); }
    const fair = !!ov.fair;
    function params() {
      const ul = useLive();
      // the cache key, compared field by field (no string per call): equal exactly when the old string key was equal
      const d = wind.base.dir, sp = wind.base.speed, lv = ul ? liveVer : 0;
      if (!P || !sameKey(d, pDir) || !sameKey(sp, pSpeed) || ver !== pVer || lv !== pLv || ul !== pLive) {
        P = resolve(wind, ov, ul); pDir = d; pSpeed = sp; pVer = ver; pLv = lv; pLive = ul;
      }
      return P;
    }
    const sea = {
      override: ov, fair,
      at(x, y, out) {
        const o = out || makeSample();
        const p = params();
        let F = p.openF, E = 1;
        if (p.shelter > 0) {
          const c = context();
          if (c) {
            F = fetchAt(c, x, y, p.dir);
            if (p.swellHs * p.swellK > 0) E = exposureAt(c, x, y, p.swellDir);
          }
        }
        return evalSample(p, F, E, o);
      },
      amplitudes(x, y, out) { return amplitudesOf(sea.at(x, y, scratch), out); },
      setOverride(patch) {
        ov = Object.assign({}, ov, patch || {});
        sea.override = ov; ver++; P = null;
        return sea;
      },
      params() { return params(); },
      /** Pre-compute (a slice of) the lattice: a sector (0..15), or when omitted the two sectors and the swell exposure this sea needs now.
       *  budgetMs / now pace the slicing (now: a ms clock, e.g. performance.now.bind(performance); without one the work is done at once).
       *  Returns true when everything asked for is complete. */
      warm(sector, budgetMs, now) {
        const c = context();
        if (!c) return true;
        const clk = typeof now === 'function' ? now : timer;
        const deadline = clk && isFinite(budgetMs) ? clk() + Math.max(0, budgetMs) : Infinity;
        const tick = clk && deadline !== Infinity ? clk : null;
        if (typeof sector === 'number') return runJob(c, jobOf(c, 0, ((sector % NSEC) + NSEC) % NSEC), tick, deadline);
        const p = params(), f16 = norm2Pi(p.dir) / TWO_PI * NSEC, s0 = Math.floor(f16) % NSEC;
        let done = runJob(c, jobOf(c, 0, s0), tick, deadline);
        if (done) done = runJob(c, jobOf(c, 0, (s0 + 1) % NSEC), tick, deadline);
        if (done && p.swellHs * p.swellK > 0) done = runJob(c, jobOf(c, 1, dirIndex(p.swellDir)), tick, deadline);
        return done;
      },
      /** The lattice for the 3D water (read-only, owned by the sea); null until warm() has computed what this sea needs. */
      field() {
        const c = context();
        if (!c) return null;
        const p = params(), f16 = norm2Pi(p.dir) / TWO_PI * NSEC, fl = Math.floor(f16), s0 = fl % NSEC, s1 = (s0 + 1) % NSEC, u = f16 - fl;
        const wantE = p.swellHs * p.swellK > 0, k0 = dirIndex(p.swellDir);
        if (!jobDone(c, 0, s0) || (u !== 0 && !jobDone(c, 0, s1)) || (wantE && !jobDone(c, 1, k0))) return null;
        if (fld && fld.c === c && fld.s0 === s0 && fld.u === u && fld.k0 === (wantE ? k0 : -1) && fld.p === p) return fld.out;
        if (!c.ones) c.ones = new Float32Array(c.n).fill(1);
        const out = {
          x0: c.x0, y0: c.y0, cell: LAT, nx: c.nx, ny: c.ny, key: c.variant + ':' + s0 + ':' + u.toFixed(4) + ':' + (wantE ? k0 : 'x') + ':' + sea.windKey,
          fetchA: c.sec[s0], fetchB: u === 0 ? c.sec[s0] : c.sec[s1], u, swellE: wantE ? c.exp[k0] : c.ones,
          params: { windKn: p.windKn, k: p.k, shelter: p.shelter, openF: p.openF, gain: p.gain, swellHs: p.swellHs, swellDir: p.swellDir, swellTp: p.swellTp, swellK: p.swellK, hsCap: p.hsCap },
        };
        fld = { c, s0, u, k0: wantE ? k0 : -1, p, out };
        return out;
      },
      /** The raw lattice for the 3D water's own sector blend (read-only arrays owned by the sea): { x0, y0, cell, nx, ny, id,
       *  sector(s) -> Float32Array | null (null until that sector is computed), exposure() -> Float32Array | null (all ones when this sea has no swell;
       *  null until computed) }. null without a world. `id` changes when the world (variant / venues) is rebuilt. */
      layers() {
        const c = context();
        if (!c) return null;
        return {
          x0: c.x0, y0: c.y0, cell: LAT, nx: c.nx, ny: c.ny, id: c,
          sector(s) { s = ((s % NSEC) + NSEC) % NSEC; return jobDone(c, 0, s) ? c.sec[s] : null; },
          exposure() {
            const p = params();
            if (!(p.swellHs * p.swellK > 0)) { if (!c.ones) c.ones = new Float32Array(c.n).fill(1); return c.ones; }
            const k0 = dirIndex(p.swellDir);
            return jobDone(c, 1, k0) ? c.exp[k0] : null;
          },
        };
      },
      get windKey() {
        const b = wind.base, ul = useLive();
        return b.dir.toFixed(4) + ':' + b.speed.toFixed(3) + ':' + ver + (ul ? ':L' + liveVer : '');
      },
    };
    const scratch = makeSample();
    let fld = null;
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
    bind, effect, refFactor, refFactorAlong, setLive, setClock, fingerprint,
    get live() { return live; },
    bMax: bMaxOf, capLoss: capLossOf,
    // data for the 3D water and the tests
    GAIN, HS_CAP, G, NW, LAM, AMP, OFF, PHASE, VENUE_SWELL,
    SWELL: { a0: SW_A0, a1: SW_A1, lamRatio1: SW_L1, off1Deg: SW_OFF1 },
    windHs, peakPeriod, evalSample, amplitudesOf, makeSample, parseIso,
    /** Ambient wave loudness 0..1 for KOS.Audio.ambient({waves}): clamp(hs / 1.2) of the sea bound to `wind` at (x, y); `fallback` when none is bound (#sea=0). */
    ambientWaves(wind, x, y, fallback) {
      const s = wind && wind.sea;
      if (!s || !(x === x) || !(y === y)) return fallback;
      return U.clamp(s.at(x, y, ambScratch || (ambScratch = makeSample())).hs / 1.2, 0, 1);
    },
    // geometry (tests, the 3D bundle): the solid raster and the lattice of the current world, built lazily
    setTimer(fn) { timer = typeof fn === 'function' ? fn : null; },
    reset() { ctx = null; },
    EDGE_KM, SIN48, COS48, CELL, LAT, PAD,
    raster() { const c = context(); return c ? c.R : null; },
    lattice() { const c = context(); return c ? { x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1, cell: LAT, nx: c.nx, ny: c.ny } : null; },
    solidAt(x, y) { const c = context(); return !!c && isSolid(c.R, x, y); },
    fetchAt(x, y, windDirRad) { const c = context(); return c ? fetchAt(c, x, y, windDirRad) : 0; },
    exposureAt(x, y, swellDirRad) { const c = context(); return c ? exposureAt(c, x, y, swellDirRad) : 1; },
    // one fetch ray, for the tests: open distance in m along compass direction table index k (7.5 degree steps), and whether it left the raster
    probeRay(x, y, k, cap) { const c = context(); if (!c) return null; const d = castRay(c.R, x, y, SIN48[k], -COS48[k], cap === undefined ? Infinity : cap); return { d, exit: rayExit }; },
  };
  try {
    if (root.location && root.location.hash && /[#&]sea=0(?![0-9])/.test(root.location.hash)) Sea.enabled = false;
  } catch (e) { /* no location: stay enabled */ }
  KOS.Sea = Sea;
})(typeof window !== 'undefined' ? window : globalThis);
