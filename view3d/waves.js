// KØS SEJL 3D - waves.js
// The wave sum of the 3D view, from the sea state (spec 2025-12-08 seastate, sections 2.2 and 3). Pure JS, no three.js: the same arithmetic runs in
// the water shaders (seaGLSL) and here (Waves.height), so boats rock on exactly the surface that is drawn.
// Ten components: 8 wind sea (WAVE_TABLE.wind) and 2 swell (WAVE_TABLE.swell). Directions are radians FROM like wind.dir; a wave travels towards from + PI.
// Step R3a: the amplitudes come from ONE fetch value for the whole sea (the fetch at a reference point, default the venue origin); the fetch lattice
// textures (spatial variation) follow in R3b. Without KOS.Sea (node tests, plain { base } winds) the old uniform ocean is kept: the same seven
// components at their old amplitudes.
// Game frame: x east, y south; 3D: X = x, Z = y, Y up.

const G = 9.81;
const N = 10;
const NW = 8;

/** The numbers of spec 2.2. Wind sea: wavelength m, table amplitude m, direction offset deg from the travel direction, phase rad.
 *  Swell: amplitude per metre of swell Hs, wavelength as a multiple of lamS0 = 1.56 TpS^2, offset deg, phase rad (builder's choice). */
export const WAVE_TABLE = Object.freeze({
  wind: Object.freeze({
    lam: Object.freeze([40, 26, 13, 8.5, 5.6, 3.7, 2.4, 1.6]),
    a: Object.freeze([0.10, 0.1105, 0.119, 0.085, 0.054, 0.034, 0.020, 0.012]),
    off: Object.freeze([0, 12, -8, 28, -33, 47, -20, 65]),
    ph: Object.freeze([0.9, 0.3, 1.7, 4.1, 2.2, 5.3, 0.9, 3.3]),
  }),
  swell: Object.freeze({
    a: Object.freeze([0.303, 0.182]),
    lamK: Object.freeze([1, 0.72]),
    off: Object.freeze([0, 14]),
    ph: Object.freeze([2.6, 5.0]),
  }),
  steepCap: 0.28,
});

export const SEA_UNIFORM_NAMES = Object.freeze(['waveA', 'waveB', 'seaP', 'seaQ', 'wTime', 'camPos']);

function smooth(e0, e1, x) {
  if (e0 === e1) return x < e0 ? 0 : 1;
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Pure formula of spec 2.2: the ten component amplitudes (m) for p = { U: wind m/s, kGain: k * gain, Fp: effective fetch m, hsS: swell Hs m (after exposure), hsCap: m }.
 *  `out` (Float64Array(10), optional) is filled and returned. Allocation-free with `out`. */
export function seaAmp(p, out) {
  const A = out || new Float64Array(N);
  const U = Math.max(0.5, p.U), Fp = p.Fp;
  let hw = Math.min(0.0016 * U * Math.sqrt(Fp / G), 0.21 * U * U / G) * p.kGain;
  const tp = Math.min(9, Math.max(1, (U / (3.5 * G)) * Math.pow(G * Fp / (U * U), 0.33)));
  const lp = 1.56 * tp * tp;
  let hsS = p.hsS;
  const hs = Math.sqrt(hw * hw + hsS * hsS);
  if (hs > p.hsCap) { const c = p.hsCap / hs; hw *= c; hsS *= c; }
  const T = WAVE_TABLE.wind;
  let sum = 0;
  for (let i = 0; i < NW; i++) { const q = T.a[i] * (1 - smooth(1.0, 2.2, T.lam[i] / lp)); sum += q * q; }
  const sig = Math.sqrt(0.5 * sum) + 1e-9;
  for (let i = 0; i < NW; i++) {
    const w = 1 - smooth(1.0, 2.2, T.lam[i] / lp), k = 2 * Math.PI / T.lam[i];
    A[i] = Math.min(T.a[i] * w * hw / (4 * sig), WAVE_TABLE.steepCap / k);
  }
  A[NW] = WAVE_TABLE.swell.a[0] * hsS;
  A[NW + 1] = WAVE_TABLE.swell.a[1] * hsS;
  return A;
}

/** The shared GLSL chunk (vertex and fragment): waveHS(p, fadeK) = vec3(height, dh/dx, dh/dz) of the ten-component sum.
 *  Uniforms: waveA[N] = (dir.x, dir.z, k, a_table), waveB[N] = (omega, phase, system, lam), seaP = (U m/s, k*gain, uniform fetch F' m, hsCap m),
 *  seaQ = (swell Hs after exposure, legacy flag (1: waveA.w are the amplitudes themselves), -, -), wTime, camPos.
 *  The sea parameters (F', HsW, Tp, lp, w_i, sig, A_i) are computed once per call, not per component. */
export function seaGLSL(n) {
  n = n || N;
  return /* glsl */`
  uniform vec4 waveA[${n}];
  uniform vec4 waveB[${n}];
  uniform vec4 seaP;
  uniform vec4 seaQ;
  uniform float wTime;
  uniform vec3 camPos;
  // the ten component amplitudes (spec 2.2) for the sea parameters at this point
  void seaAmps(out float A[${n}]) {
    if (seaQ.y > 0.5) { for (int i = 0; i < ${n}; i++) A[i] = waveA[i].w; return; }
    float U = max(0.5, seaP.x), Fp = seaP.z;
    float hw = min(0.0016 * U * sqrt(Fp / 9.81), 0.21 * U * U / 9.81) * seaP.y;
    float tp = clamp((U / (3.5 * 9.81)) * pow(9.81 * Fp / (U * U), 0.33), 1.0, 9.0);
    float lp = 1.56 * tp * tp;
    float hsS = seaQ.x;
    float hs = sqrt(hw * hw + hsS * hsS);
    if (hs > seaP.w) { float c = seaP.w / hs; hw *= c; hsS *= c; }
    float w[${NW}];
    float sum = 0.0;
    for (int i = 0; i < ${NW}; i++) { w[i] = 1.0 - smoothstep(1.0, 2.2, waveB[i].w / lp); float q = waveA[i].w * w[i]; sum += q * q; }
    float sig = sqrt(0.5 * sum) + 1e-9;
    for (int i = 0; i < ${NW}; i++) A[i] = min(waveA[i].w * w[i] * hw / (4.0 * sig), 0.28 / waveA[i].z);
    for (int i = ${NW}; i < ${n}; i++) A[i] = waveA[i].w * hsS;
  }
  // height and slope (dh/dx, dh/dz) of the wave sum
  vec3 waveHS(vec2 p, float fadeK) {
    float A[${n}];
    seaAmps(A);
    vec3 r = vec3(0.0);
    for (int i = 0; i < ${n}; i++) {
      vec4 a = waveA[i];
      float ph = a.z * dot(a.xy, p) - waveB[i].x * wTime + waveB[i].y;
      float amp = A[i] * fadeK;
      r.x += amp * sin(ph);
      float c = amp * a.z * cos(ph);
      r.y += c * a.x;
      r.z += c * a.y;
    }
    return r;
  }
`;
}

const CELL = 40; // the amplitude memo cell (m): the fetch lattice cell of the sea

export class Waves {
  /** sea: the mission's KOS.Sea sea (wind.sea) or null; wind: the wind object, used only when there is no sea (the old uniform ocean). */
  constructor(sea, wind) {
    this.a = new Float32Array(N * 4); // dir.x, dir.z, k, a_table
    this.b = new Float32Array(N * 4); // omega, phase, system, lam
    this.seaP = new Float32Array(4);
    this.seaQ = new Float32Array(4);
    this.amp0 = new Float64Array(N); // the amplitudes of the uniform fetch
    this.legacy = false;
    this.sea = null; this.wind = null; this.key = null;
    this.rx = 0; this.rz = 0; // reference point of the uniform fetch
    this.ver = 0;
    this._pp = { U: 1, kGain: 1, Fp: 1, hsS: 0, hsCap: 2.5 };
    this._ss = null;
    this._cx = NaN; this._cz = NaN; this._cv = -1; this._memo = new Float64Array(N);
    this._h = new Float64Array(N);
    this.setSea(sea, wind);
  }

  /** Replace the sea (and, without one, the plain wind { base: { dir, speed } }). */
  setSea(sea, wind) {
    this.sea = sea && sea.params ? sea : null;
    this.wind = wind || this.wind;
    this._refresh();
  }

  /** The point whose fetch stands for the whole sea until the lattice textures arrive (R3b): the player's start, say. */
  setReference(x, z) { this.rx = x; this.rz = z; this._refresh(); }

  /** Eases visual parameters over time (R3b adds the smoothing); today it follows a change of the sea (windKey). */
  update(dt) {
    if (this.sea && this.sea.windKey !== this.key) this._refresh();
  }

  _refresh() {
    const sea = this.sea, T = WAVE_TABLE, a = this.a;
    this.ver++;
    if (sea) {
      const P = sea.params();
      if (!this._ss) this._ss = { wind: { fetch: 0 } };
      let Fp = P.openF;
      try { const s = sea.at(this.rx, this.rz, this._ss); if (s && s.wind) Fp = s.wind.fetch; } catch (e) { /* keep the open-water fetch */ }
      let E = 1;
      const S = globalThis.KOS && globalThis.KOS.Sea;
      if (S && S.exposureAt && P.shelter > 0) { try { E = S.exposureAt(this.rx, this.rz, P.swellDir); } catch (e) { E = 1; } }
      const hsS = P.swellHs * P.swellK * (1 + (E - 1) * P.shelter);
      this.seaP.set([P.U, P.k * P.gain, Fp, P.hsCap]);
      this.seaQ.set([hsS, 0, 0, 0]);
      const pp = this._pp; pp.U = P.U; pp.kGain = P.k * P.gain; pp.Fp = Fp; pp.hsS = hsS; pp.hsCap = P.hsCap;
      seaAmp(pp, this.amp0);
      this._table(P.dir + Math.PI, P.swellDir + Math.PI, 1.56 * P.swellTp * P.swellTp);
      this.legacy = false;
      this.key = sea.windKey;
    } else {
      // the old uniform ocean: components 1..7 at their old amplitudes (table amplitude x breeze), nothing else
      const w = this.wind && this.wind.base ? this.wind.base : { dir: 0, speed: 10 };
      const s = Math.min(1.6, Math.max(0.35, w.speed / 9));
      this._table(w.dir + Math.PI, w.dir + Math.PI, 1);
      this.seaP.set([1, 1, 1, 2.5]);
      this.seaQ.set([0, 1, 0, 0]);
      for (let i = 0; i < N; i++) { const v = i >= 1 && i < NW ? T.wind.a[i] * s : 0; this.amp0[i] = v; a[i * 4 + 3] = v; }
      this.legacy = true;
      this.key = null;
    }
    this._cv = -1;
  }

  _table(travelW, travelS, lamS0) {
    const T = WAVE_TABLE, a = this.a, b = this.b;
    for (let i = 0; i < N; i++) {
      const sw = i >= NW, j = i - NW;
      const ang = (sw ? travelS : travelW) + (sw ? T.swell.off[j] : T.wind.off[i]) * Math.PI / 180;
      const lam = sw ? lamS0 * T.swell.lamK[j] : T.wind.lam[i];
      const k = 2 * Math.PI / lam;
      a[i * 4] = Math.sin(ang); a[i * 4 + 1] = -Math.cos(ang); a[i * 4 + 2] = k;
      a[i * 4 + 3] = sw ? T.swell.a[j] : T.wind.a[i];
      b[i * 4] = Math.sqrt(G * k); b[i * 4 + 1] = sw ? T.swell.ph[j] : T.wind.ph[i]; b[i * 4 + 2] = sw ? 1 : 0; b[i * 4 + 3] = lam;
    }
  }

  /** The ten component amplitudes at a point (out: Float64Array(10), allocated when omitted). A last-cell memo makes the nine hull samples of a boat,
   *  and height() in general, share one evaluation while they stay in the same 40 m cell. The result is valid until the next ampAt() call when `out` is omitted. */
  ampAt(x, z, out) {
    const o = out || this._h;
    const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
    if (cx !== this._cx || cz !== this._cz || this._cv !== this.ver) {
      // R3a: one fetch for the whole sea; R3b reads the lattice here
      const m = this._memo;
      for (let i = 0; i < N; i++) m[i] = this.amp0[i];
      this._cx = cx; this._cz = cz; this._cv = this.ver;
    }
    const m = this._memo;
    for (let i = 0; i < N; i++) o[i] = m[i];
    return o;
  }

  /** Water height (m) at world X, Z and time t. */
  height(x, z, t) {
    const A = this.ampAt(x, z, this._h), a = this.a, b = this.b;
    let h = 0;
    for (let i = 0; i < N; i++) {
      const o = i * 4;
      h += A[i] * Math.sin(a[o + 2] * (a[o] * x + a[o + 1] * z) - b[o] * t + b[o + 1]);
    }
    return h;
  }

  /** Sea state at a point for sprays, wake size, sounds: out = { hs, white, dir } (dir radians FROM). Allocation-free with `out`. */
  sample(x, z, out) {
    const o = out || { hs: 0, white: 0, dir: 0 };
    if (this.sea) {
      if (!this._ss2) this._ss2 = { hs: 0, dir: 0, white: 0, wind: { fetch: 0 }, swell: {} };
      const s = this.sea.at(x, z, this._ss2);
      o.hs = s.hs; o.white = s.white; o.dir = s.dir;
    } else {
      let q = 0;
      for (let i = 0; i < NW; i++) q += this.amp0[i] * this.amp0[i];
      o.hs = 4 * Math.sqrt(0.5 * q); o.white = 0; o.dir = this.wind && this.wind.base ? this.wind.base.dir : 0;
    }
    return o;
  }
}
