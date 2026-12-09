// KØS SEJL 3D - waves.js
// The wave sum of the 3D view, from the sea state (spec 2025-12-08 seastate, sections 2.2 and 3). Pure JS, no three.js at load: the same arithmetic runs in
// the water shaders (seaGLSL) and here (Waves.height), so boats rock on exactly the surface that is drawn.
// Ten components: 8 wind sea (WAVE_TABLE.wind) and 2 swell (WAVE_TABLE.swell). Directions are radians FROM like wind.dir; a wave travels towards from + PI.
// Spatial variation (step R3b, spec 3.2): the amplitude of every component comes from the sea formulas at the point, fed by two RGBA32F lattice
// textures seaA / seaB (R = fetch of wind sector s0 / s0 + 1 in km, G = swell exposure; 40 m cells). The shader reads NEAREST texels with texelFetch and
// does the bilinear itself (four fetches per texture); height() does the same sums in the same order on the same Float32 arrays. Until the sea has
// computed its lattice the textures are 1 x 1 (the fetch at a reference point, the old R3a behaviour); the swap to the real lattice is the only jump.
// Sector blend: seaA is the wind sector below the (visual) wind direction, seaB the one above, u = 0..1 between them. When the visual direction crosses a
// boundary seaB becomes seaA, a new seaB is uploaded, and u restarts at 0, so the shader sees the same lattice before and after.
// Visual smoothing (spec 3.3): the wind speed, k, swell Hs, swell direction and the sector position ease towards the sea's truth (4 s growth, 8 s decay).
// The wave directions of the wind sea follow the same eased sector position (a turning wind rotates the sea over seconds instead of at once).
// Without KOS.Sea (node tests, plain { base } winds) the old uniform ocean is kept: the same seven components at their old amplitudes.
// Game frame: x east, y south; 3D: X = x, Z = y, Y up.

const G = 9.81;
const N = 10;
const NW = 8;
const NSEC = 16;
const TWO_PI = 2 * Math.PI;
const TAU_UP = 4, TAU_DOWN = 8; // visual easing time constants (s)
const VIS_STEEP = 0.18; // W1: steepness cap a*k of the visually gained components (the spec cap, 0.28, stays for the real sea)
const SHORT_LAM = 6; // reduced motion halves the components shorter than this (m)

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
    lamK: Object.freeze([1, 0.87]),
    off: Object.freeze([-8, 11]),
    ph: Object.freeze([2.6, 5.0]),
  }),
  steepCap: 0.28,
});

export const SEA_UNIFORM_NAMES = Object.freeze(['waveA', 'waveB', 'seaGrid', 'seaU', 'seaO', 'seaS', 'seaA', 'seaB', 'wTime', 'camPos']);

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
  hsS *= 0.55 + 0.45 * smooth(0.04, 0.3, hw); // W2 round 3: a sheltered harbour (almost no wind sea of its own) keeps about half the swell: calm water, not a rolling sheen (the GLSL seaAmps does the same)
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

/** The shared GLSL chunk (vertex and fragment).
 *  waveHS(p, fadeK) = vec3(height, dh/dx, dh/dz) of the ten-component sum; waveHSFE(p, fadeK, fe) is the same with the lattice values fe = seaFE(p) handed in
 *  (a fragment shader may take them from a vertex varying instead of fetching again); seaFE(p) = (fetch m, swell exposure), bilinear in the lattice.
 *  Uniforms: waveA[N] = (dir.x, dir.z, k, a_table), waveB[N] = (omega, phase, system, lam), seaA / seaB (RGBA32F lattice: R fetch km of sector s0 / s0 + 1, G exposure),
 *  seaGrid = (x0, z0, 1/cell, nx), seaU = (u, wind m/s, k*gain, shelter), seaO = (open fetch m, hsCap m, swell Hs before exposure, legacy flag),
 *  seaS = (short-wave scale (reduced motion), white cap, -, -), wTime, camPos.
 *  The sea parameters (F', HsW, Tp, lp, w_i, sig, A_i) are computed once per call, not per component. */
export function seaGLSL(n) {
  n = n || N;
  return /* glsl */`
  uniform vec4 waveA[${n}];
  uniform vec4 waveB[${n}];
  uniform vec4 seaGrid;
  uniform vec4 seaU;
  uniform vec4 seaO;
  uniform vec4 seaS;
  uniform sampler2D seaA;
  uniform sampler2D seaB;
  uniform float wTime;
  uniform vec3 camPos;
  float seaFoot = 0.0; // W1: the size (m) of one pixel (fragment) or one grid cell (vertex) here: components shorter than about 3 of these are faded out, they only alias into moire rings (0 = none faded: the JS height())
  vec2 seaSwellG = vec2(0.0); // W1: and its slope (dh/dx, dh/dz): the shader tilts the shading normal a little extra with it so the long bands show at grazing angles
  float seaSwellH = 0.0; // W1: the swell's own height at the last waveHSFE point (m, the water shader shades the long bands with it)
  // (fetch m, swell exposure) at a point: NEAREST texels, the bilinear and the sector blend done by hand (JS: Waves.ampAt, same order)
  vec2 seaFE(vec2 p) {
    ivec2 ts = textureSize(seaA, 0);
    float gx = (p.x - seaGrid.x) * seaGrid.z - 0.5;
    float gy = (p.y - seaGrid.y) * seaGrid.z - 0.5;
    gx = clamp(gx, 0.0, float(ts.x - 1));
    gy = clamp(gy, 0.0, float(ts.y - 1));
    int i0 = min(int(floor(gx)), max(ts.x - 2, 0));
    int j0 = min(int(floor(gy)), max(ts.y - 2, 0));
    float fx = gx - float(i0), fy = gy - float(j0);
    int i1 = min(i0 + 1, ts.x - 1), j1 = min(j0 + 1, ts.y - 1);
    vec4 a00 = texelFetch(seaA, ivec2(i0, j0), 0), a10 = texelFetch(seaA, ivec2(i1, j0), 0);
    vec4 a01 = texelFetch(seaA, ivec2(i0, j1), 0), a11 = texelFetch(seaA, ivec2(i1, j1), 0);
    vec4 b00 = texelFetch(seaB, ivec2(i0, j0), 0), b10 = texelFetch(seaB, ivec2(i1, j0), 0);
    vec4 b01 = texelFetch(seaB, ivec2(i0, j1), 0), b11 = texelFetch(seaB, ivec2(i1, j1), 0);
    float u = seaU.x;
    vec2 c00 = a00.xy + (b00.xy - a00.xy) * u, c10 = a10.xy + (b10.xy - a10.xy) * u;
    vec2 c01 = a01.xy + (b01.xy - a01.xy) * u, c11 = a11.xy + (b11.xy - a11.xy) * u;
    float w00 = (1.0 - fx) * (1.0 - fy), w10 = fx * (1.0 - fy), w01 = (1.0 - fx) * fy, w11 = fx * fy;
    vec2 fe = w00 * c00 + w10 * c10 + w01 * c01 + w11 * c11;
    return vec2(fe.x * 1000.0, fe.y);
  }
  // the ten component amplitudes (spec 2.2) for the sea parameters at a point with lattice values fe
  void seaAmps(vec2 fe, out float A[${n}]) {
    if (seaO.w > 0.5) { for (int i = 0; i < ${n}; i++) A[i] = waveA[i].w * (waveB[i].w < ${SHORT_LAM}.0 ? seaS.x : 1.0); return; }
    float U = max(0.5, seaU.y);
    float Fp = seaO.x + (fe.x - seaO.x) * seaU.w;
    float Es = 1.0 + (fe.y - 1.0) * seaU.w;
    float hw = min(0.0016 * U * sqrt(Fp / 9.81), 0.21 * U * U / 9.81) * seaU.z;
    float tp = clamp((U / (3.5 * 9.81)) * pow(9.81 * Fp / (U * U), 0.33), 1.0, 9.0);
    float lp = 1.56 * tp * tp;
    float hsS = seaO.z * Es;
    float hs = sqrt(hw * hw + hsS * hsS);
    if (hs > seaO.y) { float c = seaO.y / hs; hw *= c; hsS *= c; }
    hsS *= 0.55 + 0.45 * smoothstep(0.04, 0.3, hw); // W2 round 3: the harbour openness mask (same as seaAmp in JS)
    float w[${NW}];
    float sum = 0.0;
    for (int i = 0; i < ${NW}; i++) { w[i] = 1.0 - smoothstep(1.0, 2.2, waveB[i].w / lp); float q = waveA[i].w * w[i]; sum += q * q; }
    float sig = sqrt(0.5 * sum) + 1e-9;
    for (int i = 0; i < ${NW}; i++) A[i] = min(waveA[i].w * w[i] * hw / (4.0 * sig), 0.28 / waveA[i].z) * (waveB[i].w < ${SHORT_LAM}.0 ? seaS.x : 1.0);
    for (int i = ${NW}; i < ${n}; i++) A[i] = waveA[i].w * hsS;
    // the view's visual gain (W1): seaS.z wind sea (full for wavelengths above 12 m, none below 3 m: the short chop keeps its real size), seaS.w swell, capped by a steepness of ${VIS_STEEP}; 1 (the default) leaves the spec amplitudes alone
    if (seaS.z != 1.0 || seaS.w != 1.0) for (int i = 0; i < ${n}; i++) A[i] = min(A[i] * (i < ${NW} ? 1.0 + (seaS.z - 1.0) * smoothstep(3.0, 12.0, waveB[i].w) : seaS.w), ${VIS_STEEP} / waveA[i].z);
  }
  // whitecap amount and local significant height at a point (spec 2.2 / 3.5): white = smoothstep(11, 20, kn) * smoothstep(0.15, 0.6, HsW), scaled by seaS.y (reduced motion 0.5); the old uniform ocean has none
  vec2 seaWhite(vec2 fe) {
    if (seaO.w > 0.5) return vec2(0.0, 0.5);
    float U = max(0.5, seaU.y);
    float Fp = seaO.x + (fe.x - seaO.x) * seaU.w;
    float Es = 1.0 + (fe.y - 1.0) * seaU.w;
    float hw = min(0.0016 * U * sqrt(Fp / 9.81), 0.21 * U * U / 9.81) * seaU.z;
    float hsS = seaO.z * Es;
    float hs = sqrt(hw * hw + hsS * hsS);
    if (hs > seaO.y) { float c = seaO.y / hs; hw *= c; hs = seaO.y; }
    return vec2(smoothstep(11.0, 20.0, U * 1.9438) * smoothstep(0.15, 0.6, hw) * seaS.y, hs);
  }
  // height and slope (dh/dx, dh/dz) of the wave sum, lattice values given
  vec3 waveHSFE(vec2 p, float fadeK, vec2 fe) {
    float A[${n}];
    seaAmps(fe, A);
    vec3 r = vec3(0.0);
    float sw = 0.0;
    vec2 sg = vec2(0.0);
    for (int i = 0; i < ${n}; i++) {
      vec4 a = waveA[i];
      float ph = a.z * dot(a.xy, p) - waveB[i].x * wTime + waveB[i].y;
      float amp = A[i] * fadeK * (1.0 - smoothstep(0.12, 0.45, seaFoot / waveB[i].w));
      float sh = amp * sin(ph);
      r.x += sh;
      if (i >= ${NW}) sw += sh;
      float c = amp * a.z * cos(ph);
      r.y += c * a.x;
      r.z += c * a.y;
      if (i >= ${NW}) sg += vec2(c * a.x, c * a.y);
    }
    seaSwellH = sw;
    seaSwellG = sg;
    return r;
  }
  vec3 waveHS(vec2 p, float fadeK) { return waveHSFE(p, fadeK, seaFE(p)); }
`;
}

function wrapPi(a) { return a - TWO_PI * Math.round(a / TWO_PI); }
function norm2Pi(a) { return a - TWO_PI * Math.floor(a / TWO_PI); }
function wrapSec(d) { return d - NSEC * Math.round(d / NSEC); }
function easeTo(v, t, dt) { const tau = t > v ? TAU_UP : TAU_DOWN; const r = t + (v - t) * Math.exp(-dt / tau); return Math.abs(r - t) < 1e-6 * (1 + Math.abs(t)) ? t : r; }

let latCount = 0;
function newLat(nx, ny, x0, z0, id) {
  const n = nx * ny;
  return { nx, ny, x0, z0, id, a: new Float32Array(n * 4), b: new Float32Array(n * 4), bi: 0, srcE: null, dirty: true, dimId: ++latCount };
}

export class Waves {
  /** sea: the mission's KOS.Sea sea (wind.sea) or null; wind: the wind object, used only when there is no sea (the old uniform ocean). */
  constructor(sea, wind) {
    this.a = new Float32Array(N * 4); // dir.x, dir.z, k, a_table
    this.b = new Float32Array(N * 4); // omega, phase, system, lam
    this.seaGrid = new Float32Array(4);
    this.seaU = new Float32Array(4);
    this.seaO = new Float32Array(4);
    this.seaS = new Float32Array(4);
    this.uniforms = { // the uniform holders every water material shares (wTime and camPos stay per material)
      waveA: { value: this.a }, waveB: { value: this.b }, seaGrid: { value: this.seaGrid }, seaU: { value: this.seaU }, seaO: { value: this.seaO }, seaS: { value: this.seaS },
      seaA: { value: null }, seaB: { value: null },
    };
    this.amp0 = new Float64Array(N); // the old uniform ocean's amplitudes (no sea)
    this.legacy = false;
    this.gainW = 1; this.gainS = 1; // visual gains of the wind sea and the swell (W1, setVisualGain): the view draws and floats on the same exaggerated surface
    this.sea = null; this.wind = null; this.key = null;
    this.rx = 0; this.rz = 0; // reference point of the 1 x 1 fallback fetch
    this.ver = 0;
    this.reducedFn = null; this.red = false;
    this.now = typeof performance !== 'undefined' && performance.now ? performance.now.bind(performance) : null;
    this.warmMs = 2; // time slice per frame for the sea's lattice (spec 2.3)
    this._pp = { U: 1, kGain: 1, Fp: 1, hsS: 0, hsCap: 2.5 };
    this._ss = null;
    this._h = new Float64Array(N);
    this._sc = new Float64Array(N).fill(1);
    this._mF = NaN; this._mE = NaN; this._mV = -1; this._memo = new Float64Array(N);
    this.vis = { U: 1, kg: 1, sh: 0, sd: 0, vf: 0 }; // the visual (eased) wind m/s, k * gain, swell Hs, swell direction, wind direction in sectors (unwrapped)
    this.lat = newLat(1, 1, 0, 0, null);
    this._need = true;
    this._tex = null; this._THREE = null; this._texDim = -1;
    this.setSea(sea, wind);
  }

  /** Replace the sea (and, without one, the plain wind { base: { dir, speed } }). A different sea starts at its truth; the same sea retargets and eases. */
  setSea(sea, wind) {
    const next = sea && sea.params ? sea : null;
    const fresh = next !== this.sea;
    this.sea = next;
    this.wind = wind || this.wind;
    if (fresh) this._reset(); else this.key = null;
    this._need = true;
    this._refresh();
  }

  /** The point whose fetch stands for the whole sea until the lattice has been computed: the player's start, say. */
  setReference(x, z) { this.rx = x; this.rz = z; if (this.sea && !this.lat.id) { this._fallback(); this._refresh(); } }

  /** Visual gain (W1): the wind sea amplitudes are multiplied by gw and the swell's by gs (steepness a*k capped at 0.18), in height() and in the shaders alike. The spec numbers
   *  (Hs, KOS.Sea amplitudes) are real-sea values, a pleasant sailing sea at 14 kn is only 0.35 m high; the view exaggerates them. Not applied without a sea. */
  setVisualGain(gw, gs) { this.gainW = gw; this.gainS = gs; this._mV = -1; this._refresh(); }

  /** Reduced motion source: a function returning true / false, read every update(). */
  setReducedSource(fn) { this.reducedFn = typeof fn === 'function' ? fn : null; }

  /** Hands three.js over (this module does not import it): creates the DataTextures seaA / seaB inside `uniforms`. Returns the shared uniform holders. */
  attach(THREE) {
    this._THREE = THREE; this._texDim = -1;
    this._syncTex();
    return this.uniforms;
  }

  dispose() {
    if (this._tex) { this._tex.a.dispose(); this._tex.b.dispose(); this._tex = null; }
    this.uniforms.seaA.value = null; this.uniforms.seaB.value = null; this._texDim = -1;
  }

  /** Per frame: eases the visual sea towards the truth (4 s growth, 8 s decay), keeps the lattice and the sector blend fed (time-sliced), uploads textures. */
  update(dt) {
    dt = Math.min(0.25, Math.max(0, dt || 0));
    let changed = false, red = false;
    if (this.reducedFn) { try { red = !!this.reducedFn(); } catch (e) { red = false; } }
    if (red !== this.red) { this.red = red; changed = true; }
    const sea = this.sea;
    if (sea) {
      const P = sea.params();
      if (sea.windKey !== this.key) {
        this.key = sea.windKey; changed = true; this._need = true;
        if (!this.lat.id) this._fallback();
      }
      if (this._ease(P, dt)) { changed = true; this._need = true; }
      if ((this._need || !this.lat.id) && this._lattice(P)) changed = true;
    }
    if (changed) this._refresh();
    this._syncTex();
  }

  _reset() {
    const sea = this.sea;
    this.lat = newLat(1, 1, 0, 0, null);
    this.key = sea ? sea.windKey : null;
    if (sea) {
      const P = sea.params(), v = this.vis;
      v.U = P.U; v.kg = P.k * P.gain; v.sh = P.swellHs * P.swellK; v.sd = P.swellDir; v.vf = norm2Pi(P.dir) / TWO_PI * NSEC;
      this._fallback();
    }
  }

  /** The 1 x 1 lattice: the fetch (pre-shelter, so that the shader's shelter formula gives the sea's own value) and exposure at the reference point. */
  _fallback() {
    const sea = this.sea, P = sea.params(), l = this.lat;
    if (!this._ss) this._ss = { wind: { fetch: 0 } };
    let Fp = P.openF;
    try { const s = sea.at(this.rx, this.rz, this._ss); if (s && s.wind) Fp = s.wind.fetch; } catch (e) { /* keep the open-water fetch */ }
    const F = P.shelter > 1e-6 ? P.openF + (Fp - P.openF) / P.shelter : P.openF;
    let E = 1;
    const S = globalThis.KOS && globalThis.KOS.Sea;
    if (S && S.exposureAt && P.shelter > 0) { try { E = S.exposureAt(this.rx, this.rz, P.swellDir); } catch (e) { E = 1; } }
    l.a[0] = F * 0.001; l.a[1] = E; l.b[0] = F * 0.001; l.b[1] = E; l.dirty = true;
  }

  /** Eases the visual parameters; true when anything moved. */
  _ease(P, dt) {
    const v = this.vis;
    const nU = easeTo(v.U, P.U, dt), nK = easeTo(v.kg, P.k * P.gain, dt), nS = easeTo(v.sh, P.swellHs * P.swellK, dt);
    const ek = 1 - Math.exp(-dt / TAU_UP);
    const tf = v.vf + wrapSec(norm2Pi(P.dir) / TWO_PI * NSEC - v.vf); // the target direction on the circle nearest the visual one
    let nd = v.sd + wrapPi(P.swellDir - v.sd) * ek, nf = v.vf + (tf - v.vf) * ek;
    if (Math.abs(wrapPi(P.swellDir - nd)) < 1e-6) nd = P.swellDir;
    if (Math.abs(tf - nf) < 1e-5) nf = tf;
    const ch = nU !== v.U || nK !== v.kg || nS !== v.sh || nd !== v.sd || nf !== v.vf;
    v.U = nU; v.kg = nK; v.sh = nS; v.sd = nd; v.vf = nf;
    return ch;
  }

  /** Builds the real lattice and feeds the sector blend, time-sliced; true when the textures' content changed. */
  _lattice(P) {
    const sea = this.sea;
    if (typeof sea.layers !== 'function' || !(P.shelter > 0)) { this._need = false; return false; }
    const L = sea.layers();
    if (!L) return false;
    const now = this.now, t0 = now ? now() : 0;
    const warm = s => { // one warm call with what is left of the frame's slice; false when it is not complete (slice spent or more to do)
      const left = now ? this.warmMs - (now() - t0) : Infinity;
      if (left <= 0) return false;
      return s === undefined ? sea.warm(undefined, left, now || undefined) : sea.warm(s, left, now || undefined);
    };
    const v = this.vis;
    let lat = this.lat, changed = false;
    if (lat.id !== L.id) { // the fallback, or a rebuilt world: the real lattice appears once the sectors around the visual direction and the exposure exist
      const bi = Math.floor(v.vf);
      let sA = L.sector(bi), sB = L.sector(bi + 1), E = L.exposure();
      if (!sA) { warm(bi); sA = L.sector(bi); }
      if (sA && !sB) { warm(bi + 1); sB = L.sector(bi + 1); }
      if (sA && sB && !E) { warm(); E = L.exposure(); }
      if (!sA || !sB || !E) return false;
      lat = newLat(L.nx, L.ny, L.x0, L.y0, L.id);
      lat.bi = bi;
      this._fillR(lat.a, sA); this._fillR(lat.b, sB); this._fillG(lat, E);
      this.lat = lat;
      return true;
    }
    // the swell exposure follows the sea's swell direction (quantised; it changes only with a mission's override)
    const E = L.exposure();
    let settled = true;
    if (E && E !== lat.srcE) { this._fillG(lat, E); changed = true; } else if (!E) { warm(); settled = false; }
    // the sector blend: a boundary is crossed only when the sector beyond is ready; A takes B's content, B a new sector, u restarts at 0 (mirrored backwards)
    while (v.vf >= lat.bi + 1) {
      const nb = L.sector(lat.bi + 2);
      if (!nb) { v.vf = lat.bi + 1; warm(lat.bi + 2); settled = false; break; }
      lat.a.set(lat.b); this._fillR(lat.b, nb); lat.bi++; lat.dirty = true; changed = true;
    }
    while (v.vf < lat.bi) {
      const nb = L.sector(lat.bi - 1);
      if (!nb) { v.vf = lat.bi; warm(lat.bi - 1); settled = false; break; }
      lat.b.set(lat.a); this._fillR(lat.a, nb); lat.bi--; lat.dirty = true; changed = true;
    }
    // look ahead towards the target so the next sectors are warm before the blend needs them
    const d = wrapSec(norm2Pi(P.dir) / TWO_PI * NSEC - v.vf);
    if (Math.abs(d) > 1e-5) {
      settled = false;
      const steps = Math.min(4, Math.ceil(Math.abs(d)));
      for (let k = 1; k <= steps; k++) { const s = d > 0 ? lat.bi + 1 + k : lat.bi - k; if (!L.sector(s) && !warm(s)) break; }
    }
    if (settled) this._need = false;
    return changed;
  }

  _fillR(dst, src) { for (let i = 0, n = src.length; i < n; i++) dst[i * 4] = src[i] * 0.001; }
  _fillG(lat, E) {
    const a = lat.a, b = lat.b;
    for (let i = 0, n = E.length; i < n; i++) { a[i * 4 + 1] = E[i]; b[i * 4 + 1] = E[i]; }
    lat.srcE = E; lat.dirty = true;
  }

  /** Recomputes the component table, the uniform vectors and the JS-side scales from the visual state; bumps ver. */
  _refresh() {
    const sea = this.sea, T = WAVE_TABLE, a = this.a, S = this.seaS, lat = this.lat;
    this.ver++;
    this.seaGrid[0] = lat.x0; this.seaGrid[1] = lat.z0; this.seaGrid[2] = 1 / 40; this.seaGrid[3] = lat.nx;
    const short = this.red ? 0.5 : 1;
    S[0] = short; S[1] = this.red ? 0.5 : 1; S[2] = this.gainW; S[3] = this.gainS;
    if (sea) {
      const P = sea.params(), v = this.vis;
      const u = lat.id ? Math.min(1, Math.max(0, v.vf - lat.bi)) : 0;
      this.seaU[0] = u; this.seaU[1] = v.U; this.seaU[2] = v.kg; this.seaU[3] = P.shelter;
      this.seaO[0] = P.openF; this.seaO[1] = P.hsCap; this.seaO[2] = v.sh; this.seaO[3] = 0;
      this._table(v.vf * (TWO_PI / NSEC) + Math.PI, v.sd + Math.PI, 1.56 * P.swellTp * P.swellTp);
      this.legacy = false;
    } else {
      // the old uniform ocean: components 1..7 at their old amplitudes (table amplitude x breeze), nothing else
      const w = this.wind && this.wind.base ? this.wind.base : { dir: 0, speed: 10 };
      const s = Math.min(1.6, Math.max(0.35, w.speed / 9));
      this._table(w.dir + Math.PI, w.dir + Math.PI, 1);
      this.seaU[0] = 0; this.seaU[1] = 1; this.seaU[2] = 1; this.seaU[3] = 1;
      this.seaO[0] = 1; this.seaO[1] = 2.5; this.seaO[2] = 0; this.seaO[3] = 1;
      for (let i = 0; i < N; i++) { const val = i >= 1 && i < NW ? T.wind.a[i] * s : 0; this.amp0[i] = val; a[i * 4 + 3] = val; }
      this.legacy = true;
      this.key = null;
    }
    for (let i = 0; i < N; i++) this._sc[i] = this.b[i * 4 + 3] < SHORT_LAM ? short : 1;
    this._mV = -1;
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

  /** Creates or refreshes the DataTextures (needs attach(THREE)). */
  _syncTex() {
    const THREE = this._THREE, lat = this.lat;
    if (!THREE) return;
    if (this._texDim !== lat.dimId) {
      if (this._tex) { this._tex.a.dispose(); this._tex.b.dispose(); }
      const mk = data => { const t = new THREE.DataTexture(data, lat.nx, lat.ny, THREE.RGBAFormat, THREE.FloatType); t.minFilter = THREE.NearestFilter; t.magFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true; return t; };
      this._tex = { a: mk(lat.a), b: mk(lat.b) };
      this.uniforms.seaA.value = this._tex.a; this.uniforms.seaB.value = this._tex.b;
      this._texDim = lat.dimId; lat.dirty = false;
    } else if (lat.dirty) {
      this._tex.a.needsUpdate = true; this._tex.b.needsUpdate = true; lat.dirty = false;
    }
  }

  /** The ten component amplitudes at a point (out: Float64Array(10), allocated when omitted): the lattice bilinear and sector blend of the shader in the
   *  same order, then the formulas of 2.2. A one-entry memo on (fetch, exposure) lets equal values (open water, a boat's nine hull samples in one flat patch)
   *  share one evaluation; a per-cell memo of the amplitudes themselves would be discontinuous at cell borders (the amplitude varies within a cell).
   *  The result is valid until the next ampAt() call when `out` is omitted. */
  ampAt(x, z, out) {
    const o = out || this._h, sc = this._sc;
    if (this.legacy) { const m = this.amp0; for (let i = 0; i < N; i++) o[i] = m[i] * sc[i]; return o; }
    const L = this.lat, g = this.seaGrid, nx = L.nx, ny = L.ny, A = L.a, B = L.b, u = this.seaU[0];
    let gx = (x - g[0]) * g[2] - 0.5, gy = (z - g[1]) * g[2] - 0.5;
    gx = gx < 0 ? 0 : gx > nx - 1 ? nx - 1 : gx; gy = gy < 0 ? 0 : gy > ny - 1 ? ny - 1 : gy;
    const i0 = Math.min(Math.floor(gx), Math.max(nx - 2, 0)), j0 = Math.min(Math.floor(gy), Math.max(ny - 2, 0));
    const fx = gx - i0, fy = gy - j0, i1 = Math.min(i0 + 1, nx - 1), j1 = Math.min(j0 + 1, ny - 1);
    const k00 = (j0 * nx + i0) * 4, k10 = (j0 * nx + i1) * 4, k01 = (j1 * nx + i0) * 4, k11 = (j1 * nx + i1) * 4;
    const c00 = A[k00] + (B[k00] - A[k00]) * u, c10 = A[k10] + (B[k10] - A[k10]) * u, c01 = A[k01] + (B[k01] - A[k01]) * u, c11 = A[k11] + (B[k11] - A[k11]) * u;
    const e00 = A[k00 + 1] + (B[k00 + 1] - A[k00 + 1]) * u, e10 = A[k10 + 1] + (B[k10 + 1] - A[k10 + 1]) * u;
    const e01 = A[k01 + 1] + (B[k01 + 1] - A[k01 + 1]) * u, e11 = A[k11 + 1] + (B[k11 + 1] - A[k11 + 1]) * u;
    const w00 = (1 - fx) * (1 - fy), w10 = fx * (1 - fy), w01 = (1 - fx) * fy, w11 = fx * fy;
    const F = (w00 * c00 + w10 * c10 + w01 * c01 + w11 * c11) * 1000, E = w00 * e00 + w10 * e10 + w01 * e01 + w11 * e11;
    const m = this._memo;
    if (F !== this._mF || E !== this._mE || this._mV !== this.ver) {
      const U = this.seaU, O = this.seaO, pp = this._pp;
      pp.U = U[1]; pp.kGain = U[2]; pp.Fp = O[0] + (F - O[0]) * U[3]; pp.hsS = O[2] * (1 + (E - 1) * U[3]); pp.hsCap = O[1];
      seaAmp(pp, m);
      for (let i = 0; i < N; i++) m[i] *= sc[i];
      if (this.gainW !== 1 || this.gainS !== 1) { const a = this.a; for (let i = 0; i < N; i++) m[i] = Math.min(m[i] * (i < NW ? 1 + (this.gainW - 1) * smooth(3, 12, this.b[i * 4 + 3]) : this.gainS), VIS_STEEP / a[i * 4 + 2]); }
      this._mF = F; this._mE = E; this._mV = this.ver;
    }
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
      o.hs = s.hs; o.white = this.red ? Math.min(s.white, 0.5) : s.white; o.dir = s.dir;
    } else {
      let q = 0;
      for (let i = 0; i < NW; i++) q += this.amp0[i] * this.amp0[i];
      o.hs = 4 * Math.sqrt(0.5 * q); o.white = 0; o.dir = this.wind && this.wind.base ? this.wind.base.dir : 0;
    }
    return o;
  }
}
