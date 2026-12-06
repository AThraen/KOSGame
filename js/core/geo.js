// KØS SEJL — js/core/geo.js
// Exact geodesy for the true-scale harbour: ETRS89 / UTM zone 32N (EPSG:25832) <-> lat/lon, and the game frame.
// Plain math (Krüger series, GRS80), no library. The bake tool (tools/bake-world.js) require()s this same file,
// so bake time and runtime agree to the millimetre.
//
// Game frame: x east, y SOUTH, north up (true north), 1 unit = 1 ground metre, origin = a fixed lat/lon.
//   dE = E - E0 ; dN = N - N0 ; gx = (cos g dE + sin g dN)/k ; gy = (sin g dE - cos g dN)/k
//   g = meridian convergence at the origin, k = UTM point scale at the origin.
//
// KOS.Geo.make({lat, lon}) -> {origin, g, k, toGame(lat,lon)->{x,y}, toLatLon(x,y)->{lat,lon}, toUTM, fromUTM}
(function (root) {
  const KOS = (root.KOS = root.KOS || {});
  const D2R = Math.PI / 180;
  // GRS80
  const A = 6378137, F = 1 / 298.257222101, K0 = 0.9996, FE = 500000, LON0 = 9 * D2R;
  const n = F / (2 - F);
  const A_ = (A / (1 + n)) * (1 + n * n / 4 + n ** 4 / 64);
  const alpha = [n / 2 - 2 * n * n / 3 + 5 * n ** 3 / 16, 13 * n * n / 48 - 3 * n ** 3 / 5, 61 * n ** 3 / 240];
  const beta = [n / 2 - 2 * n * n / 3 + 37 * n ** 3 / 96, n * n / 48 + n ** 3 / 15, 17 * n ** 3 / 480];
  const delta = [2 * n - 2 * n * n / 3 - 2 * n ** 3, 7 * n * n / 3 - 8 * n ** 3 / 5, 56 * n ** 3 / 15];
  const e = Math.sqrt(F * (2 - F));

  // lat/lon (deg) -> {E, N, g (rad), k}
  function toUTM(lat, lon) {
    const phi = lat * D2R, lam = lon * D2R - LON0;
    const t = Math.sinh(Math.atanh(Math.sin(phi)) - e * Math.atanh(e * Math.sin(phi)));
    const xi_ = Math.atan2(t, Math.cos(lam));
    const eta_ = Math.atanh(Math.sin(lam) / Math.sqrt(1 + t * t));
    let xi = xi_, eta = eta_, p = 1, q = 0;
    for (let j = 1; j <= 3; j++) {
      xi += alpha[j - 1] * Math.sin(2 * j * xi_) * Math.cosh(2 * j * eta_);
      eta += alpha[j - 1] * Math.cos(2 * j * xi_) * Math.sinh(2 * j * eta_);
      p += 2 * j * alpha[j - 1] * Math.cos(2 * j * xi_) * Math.cosh(2 * j * eta_);
      q += 2 * j * alpha[j - 1] * Math.sin(2 * j * xi_) * Math.sinh(2 * j * eta_);
    }
    const E = FE + K0 * A_ * eta, N = K0 * A_ * xi;
    const g = Math.atan(t / Math.sqrt(1 + t * t) * Math.tan(lam)) + Math.atan2(q, p);
    const sinphi = Math.sin(phi), tau = Math.tan(phi);
    const k = K0 * (A_ / A) * Math.sqrt(p * p + q * q) * Math.sqrt(1 + tau * tau) * Math.sqrt(1 - e * e * sinphi * sinphi) / Math.sqrt(t * t + Math.cos(lam) ** 2);
    return { E, N, g, k };
  }
  function fromUTM(E, N) {
    const xi = N / (K0 * A_), eta = (E - FE) / (K0 * A_);
    let xi_ = xi, eta_ = eta;
    for (let j = 1; j <= 3; j++) {
      xi_ -= beta[j - 1] * Math.sin(2 * j * xi) * Math.cosh(2 * j * eta);
      eta_ -= beta[j - 1] * Math.cos(2 * j * xi) * Math.sinh(2 * j * eta);
    }
    const chi = Math.asin(Math.sin(xi_) / Math.cosh(eta_));
    let phi = chi;
    for (let j = 1; j <= 3; j++) phi += delta[j - 1] * Math.sin(2 * j * chi);
    const lam = Math.atan2(Math.sinh(eta_), Math.cos(xi_));
    return { lat: phi / D2R, lon: (lam + LON0) / D2R };
  }

  function make(origin) {
    const o = toUTM(origin.lat, origin.lon);
    const g = o.g, k = o.k, cg = Math.cos(g), sg = Math.sin(g);
    function toGame(lat, lon) {
      const u = toUTM(lat, lon);
      const dE = u.E - o.E, dN = u.N - o.N;
      return { x: (cg * dE + sg * dN) / k, y: (sg * dE - cg * dN) / k };
    }
    function toLatLon(x, y) {
      // inverse of the rotation: dE = k (cg x + sg y), dN = k (sg x - cg y)
      return fromUTM(o.E + k * (cg * x + sg * y), o.N + k * (sg * x - cg * y));
    }
    return { origin: { lat: origin.lat, lon: origin.lon }, g, k, E0: o.E, N0: o.N, toGame, toLatLon, toUTM, fromUTM };
  }

  KOS.Geo = { make, toUTM, fromUTM };
  if (typeof module !== 'undefined' && module.exports) module.exports = KOS.Geo;
})(typeof window !== 'undefined' ? window : globalThis);
