# Sea state (wave height, direction, swell) and friendly sailors for the 3D view

Date: 2026-12-08. Branch `view-3d` (worktree `C:\Projects\KOSGame-view3d`). Builds on `2026-12-06-view3d-design.md` (the base spec) and `2026-12-07-view3d-modes-design.md` (the modes spec). Status: **implemented (R1a-R9, 2026-12-09, branch `view-3d`); final verification 2026-12-09: all 24 suites pass in one run of `node tools/run-tests.js all`, contact sheets in `view3d-shots/r3-final-*.jpg`**; deviations and the open points are in section 14, the notes for the server-v2 merge in section 11 and 14.

Calls marked **(designer's call)** are decisions I made; the user can overrule them. Everything else is a requirement from the user or from the agreed scope.

The user's request: "can we support different wave-heights? and directions? Also, the player character (when viewing from behind - or other sailors in their boats) looks very funny." The user's choices: (a) waves driven by wind + place (fetch / shelter) + a separate swell; (b) waves affect looks AND give a gentle feel (small speed effect, same in 2D and 3D); (c) sailors in a friendly low-poly style.

Inputs studied for this document: `view3d/ocean.js` (Waves, the two water shaders), `view3d/index.js` (Waves created ~l.128, updated ~l.309, `poseBoat`), `view3d/rig.js` (`hullPose`, `createBodyPoser`, `createCockpitBody`), `view3d/layers/common.js` (`ride`), `view3d/boats/kit.js` (`crewFigure`, `buildDinghy`, `buildPerson`, `railBody`, `trapezePose`), `boats/opti.js`, `boats/rib.js`, `boats/hboat.js`, `boats/feva.js`, `boats/registry.js`, `boats/vessels.js`, `view3d/quality.js`, `js/ui/view3d.js`, `js/core/physics.js` (`stepSail`, `stepMotor`, `step`), `js/core/boats.js`, `js/core/wind.js`, `js/core/world.js` + `world-true.js` (coast, islands, breakwaters, piers, venues), `js/render/water.js`, `js/render/effects.js`, the modes' wind setup (`sail`, `race`, `school`, `nav`, `rib`, `dock`, `halloween`, `soslag`, `rowschool`), `js/ui/storage.js` + `js/ui/app.js` (the profile), `tools/run-tests.js`, `tools/harness.js`, every `tools/capture-*-golden.js`, `tools/tilt-golden.js`, `tools/test-core.js` (how physics is tested).

---

## 0. Findings that shape the design (read first)

1. **Today's waves are one global look.** `Waves` is 7 directional sines, direction and size set once from `feed.wind.base` (dir, kn): `s = clamp(kn/9, 0.35, 1.6)`, amplitude x `s` x 1.7. The sum has a significant height of about **0.55 m at 9 kn anywhere**: the harbour basin and the open Sound look the same. The 3D boats ride them (`hullPose`, 5 samples at fixed +-1 m / +-0.5 m, whatever the boat size), the 2D view draws two scrolling crest layers whose alpha follows only wind speed. Physics knows nothing about waves.
2. **JS and shader already share the wave sum by uniform arrays** (`waveA`, `waveB`): `Waves.a/b` are uploaded as is. That is the seam to keep. The shader applies a distance fade (`fadeK`) that JS does not; that stays.
3. **Many callers use `waves.height(x, z, t)`** (marks, lines, zones, pickups, jets, ghosts, depth, fog layers, cameras' floor, `ride`). Its signature must not change. Spatially varying amplitude is hidden behind it.
4. **The land data is one shared global frame.** Every venue (`bay`, `pier`, `harbor`, `sound`) uses the same `D.coast` polygon (+ islands), so the legacy and true maps each have ONE coast for all venues; breakwaters and piers are filtered per venue window (same array objects, so identity de-duplicates them). Fetch can therefore be computed once per map, not per venue. The legacy and true maps differ (`KOS.World.variant`), so the cache is keyed by variant.
5. **Every mode builds the same trio** `wind = KOS.Wind.create(...)`, `env = { wind, venue, assist, t }`, scene / feed with the same `wind` object (`sail`, `race`, `school`, `nav`, `rib`, `dock`, `halloween`, `soslag`: eight modes. `rowschool` has no `KOS.Wind.create`: its scripted rules-school sims use `KOS.Wind.steady` (rowschool.js l.396, 413, 544, 858, 908) and reassign `scene.wind` per plan, so it stays unbound on purpose, see 2.10). The `wind` object travels to physics (`env.wind`), to the 2D scene (`scene.wind`) and to the 3D feed (`feed.wind`). **Hanging the sea state on the wind object (`KOS.Sea.bind(wind, ...)`) is the one-line hook that reaches all three consumers** without touching constructors.
6. **Physics tests call `Physics.step(b, c, { wind, assist })` with no sea.** An opt-in sea (absent = factor 1) leaves every existing core test byte-identical.
7. **The "AI recordings / goldens" that physics can move** are fewer than they sound (full list and procedure in section 10): `soslag-streamend-golden.json` (a seeded 20 s duel, boats are stepped by `Physics.step`) and `dock-target-golden.json` (an autopilot plays the stages; the 2D overlay hash can contain the boat path) are the real ones. `racecourse-golden`, `racetrack-golden`, `rib-rope-golden`, `school-zone-golden`, `nav-rocks-golden` do not step physics (geometry and scripted poses) and must stay byte-identical, which is itself a check. `tools/tilt-golden.js` hashes 2D canvas pixels (base vs HEAD) and WILL change because the 2D water changes (section 7).
8. **The profile already has what the sailor needs**: `age` ('8-10', '11-13', '14-17', '18+'), `avatar { skin, hair, jacket, style }` (palettes in `KOS.UI.AVATAR`, style = short | long | curly | cap | bun), `boatColor`, `sailNo`. No new personal data is needed. Other players in a live race expose only `colors`, `name`, `sailNo` (already in the boat object): remote sailors are drawn from those, never from a remote profile.
9. **`crewFigure` is cylinders and spheres** (a tapered cylinder per limb and for the torso, a sphere head, a half-sphere cap). Seen from behind that is a tube with a ball and flat sticks. That, not the pose, is what looks funny. The pose data (`createBodyPoser` points) is good and is tested (`crewOf(i).head`, crouch, trapeze, hoist); it stays as the anchor source and a new body is hung on it.
10. **`view3d/` is 2 705 338 bytes = 2.58 MiB, budget 3.25 MiB** (`test-view3d.js` part A divides by 1048576, so the unit is MiB). The sailor code and a bigger wave shader fit (estimated +0.12 MiB). The budget is raised to 3.5 MiB only if a step measures that the total exceeds 3.25 MiB (about +0.6 MiB of sailors); otherwise it stays.

---

## 1. Goals, non-goals, hard rules

**Goals**
- G1 A shared, deterministic, offline **sea state** (height, direction, period) at any map point, from wind + fetch (shelter) + a separate swell, with per-mission overrides and a slot for real Open-Meteo Marine data (no network now).
- G2 **3D waves from the sea state**: harbours calm, bay moderate, open Sound biggest, a crossing swell, whitecaps in strong wind; JS `height()` and the shader identical.
- G3 **Boats pitch, roll and slam on the waves the player sees**, scaled by boat size and mass, all classes, NPCs and vessels.
- G4 A **gentle speed effect**, bounded, **the same code in 2D and 3D** (it lives in `KOS.Physics`).
- G5 **2D water shows the sea state** (denser chop, whitecaps).
- G6 **New friendly low-poly sailors** on a skeleton, built in code, good from behind and from the side; kids in youth classes, adults in keelboats and the RIB; the player's sailor from the profile; deterministic crews for the others; LOD so big fleets stay fast.

**Non-goals**
- No wave physics beyond the statistical effect: no per-wave surfing phase, no capsize from waves (capsize stays a function of wind and heel). **(designer's call)** A capsize driven by a wave would be un-fair across devices and un-explainable to a child.
- No tide, current, or time-of-day sea. No refraction or diffraction model (shelter is a fetch number). No breaking waves on shoals.
- No new personal data, no new screen. No new Danish / English strings are required (a HUD wave read-out is deliberately NOT added; see open points).
- Real Open-Meteo Marine data is not fetched in this round.

**Hard rules (from the brief, restated because they shape the design)**
- Headless only; the game works fully offline and without a server; **no new network call** (the Open-Meteo hook is an interface slot, `fetch` appears nowhere in the new code and a test greps for it).
- No downloaded characters, textures or models: figures and textures are code (geometry builders, vertex data, a procedural look).
- Live races stay fair: the sea state and the speed effect are pure functions of data every device has (shared wind params, map, position, heading, class). The live server runs no physics and is not touched.
- Never push or merge to `main`, never tag. Commit small logical commits on `view-3d`; every message ends with exactly:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_018V3eGUb9BUcD86GgU6dBSv`.

---

## 2. The sea state module `KOS.Sea` (core, shared, offline)

### 2.1 Files and loading

- New `js/core/sea.js` (pure logic, no DOM, no wall clock, no `Math.random`; loads in Node through `tools/harness.js`). Load order: after `world.js`, before `soslag.js`: add `'sea'` to `CORE` in `tools/harness.js`, a `<script>` in `index.html` right after `world.js`, an entry in `sw.js` PRECACHE (regenerate with `node tools/gen-precache.js`).
- New data in the same file (small tables only): wave table, venue swell defaults, edge fetch table.
- The 3D bundle imports nothing from it; it reads `globalThis.KOS.Sea` like it reads `KOS.World`.
- Dev kill switch for the golden procedure: `KOS.Sea.enabled` (default true; `#sea=0` in the page URL, like `#god=1`, and `KOS.Sea.enabled = false` in Node). The capture tools and `tools/tilt-golden.js` navigate by URL and `js/` is not touched by the tools, so they get a `--sea=0` argument that appends `#sea=0` (R2). When false, `bind()` does nothing, so every consumer takes its old path and everything is byte-identical to before this work. This is how step R6 proves "nothing else moved".

### 2.2 The model (all formulas are the spec; JS, shader and tests use these exactly)

Units: metres, seconds, knots for wind. `g = 9.81`. Directions are **radians FROM** (0 = north, clockwise), the convention of `wind.dir`, `boat.twa` and `Physics`. A wave "travels towards" `from + PI`.

Inputs at point (x, y): the **mean** wind of the mission (`wind.base.dir`, `wind.base.speed`; never the gusts, so the sea is smooth and every device agrees), the effective fetch `F` (2.3), the swell exposure `E` (2.4), the mission override (2.6).

```
U   = max(0.5, windKn * 0.514444)                       // m/s
F'  = openF + (F - openF) * shelter                      // shelter 1 = geometry, 0 = open water (override), openF = openKm*1000
HsW = min(0.0016 * U * sqrt(F'/g), 0.21 * U*U/g) * k * GAIN      // wind-sea significant height
Tp  = clamp( (U / (3.5*g)) * pow(g*F'/(U*U), 0.33), 1.0, 9.0 )   // peak period, s
lp  = 1.56 * Tp*Tp                                       // peak wavelength, m (deep water)
HsS = swellHs * swellK * E                               // swell significant height
Hs  = sqrt(HsW*HsW + HsS*HsS), capped at hsCap (default 2.5)
```

`GAIN = 1.5` **(designer's call)**: the SMB fetch formulas are for real seas; the game's reference look (today's 0.55 m at 9 kn) and a child's sense of "waves" want about 1.5 x. With it the open Sound at 10 kn is 0.52 m (today's look), and the harbour basin stays at 0.05 m. `k` (wind-sea scale) and `hsCap` default 1 and 2.5.

Reference values (game Hs in m, after GAIN; period s) for a wind of 6 / 10 / 14 / 22 kn:

| place (effective fetch) | 6 kn | 10 kn | 14 kn | 22 kn |
|---|---|---|---|---|
| harbour basin (250 m) | 0.03 / 1.0 | 0.06 / 1.0 | 0.09 / 1.0 | 0.14 / 1.0 |
| harbour mouth (700 m) | 0.06 / 1.0 | 0.11 / 1.0 | 0.15 / 1.1 | 0.23 / 1.2 |
| bay (2.5 km) | 0.12 / 1.2 | 0.20 / 1.4 | 0.27 / 1.6 | 0.44 / 1.9 |
| bay open to the NE (6 km) | 0.18 / 1.6 | 0.30 / 1.9 | 0.42 / 2.1 | 0.68 / 2.5 |
| Sound (18 km) | 0.30 / 2.3 | 0.52 / 2.7 | 0.74 / 3.1 | 1.17 / 3.6 |

**Spectral shape (the part that makes harbours chop and the Sound roll).** The wind sea is the existing seven components plus one longer one, as a fixed table of wavelengths and relative amplitudes (so the phase `k*x - w*t` stays valid everywhere; only amplitudes vary in space):

```
i : 0     1     2     3     4     5     6     7        (wind sea)
lam: 40    26    13    8.5   5.6   3.7   2.4   1.6     m
a  : 0.10  0.1105 0.119 0.085 0.054 0.034 0.020 0.012   m   (table amplitude; i=1..7 are today's A x 1.7)
off: 0     12    -8    28    -33   47    -20   65       deg offset from the travel direction (today's table, 0 for the new one)
ph : 0.9   0.3   1.7   4.1   2.2   5.3   0.9   3.3      rad
```
(The phases and offsets of components 1..7 are today's `spec` rows; the long component's are new numbers of the builder's choice, listed in the code.)

```
w_i  = 1 - smoothstep(1.0, 2.2, lam_i / lp)              // components much longer than the peak are not generated here
sig  = sqrt( 0.5 * sum_i (a_i * w_i)^2 ) + 1e-9
A_i  = min( a_i * w_i * HsW / (4*sig),  0.28 / k_i )    // k_i = 2*PI/lam_i ; the cap keeps every component below steepness 0.28
```
So the total wind-sea Hs equals `HsW` while the harbour (lp ~ 1.6 m) keeps only the 1.6 m and part of the 2.4 m ripple, the bay (lp 3-6 m) the short chop, and the Sound (lp 12-28 m) all eight.

**Swell**, a separate system, two components with its own direction and period:
```
lamS_0 = 1.56 * TpS^2        amplitude 0.303 * HsS, direction offset 0 deg
lamS_1 = 0.72 * lamS_0       amplitude 0.182 * HsS, direction offset +14 deg
```
(0.303 and 0.182 are 0.404 x 0.75 and 0.404 x 0.45: they make the two-component sum have significant height `HsS`.) The swell wavelengths are fixed by the swell's period per mission (they are uniforms, not per-vertex), so they are the same everywhere.

Whitecap amount (used by 3D and 2D): `white = smoothstep(11, 20, windKn) * smoothstep(0.15, 0.6, HsW)` (Beaufort 4 onset, and only where the sea is big enough to break).

Dominant wave direction for a point: the wind sea's direction is the wind's; the swell's is its own; `sample.dir` is the direction of the larger of the two.

### 2.3 Fetch: computed once per map from the coast data, cached, deterministic

- **Solid raster.** On first use, for the current `KOS.World.variant`, rasterise the coast polygon, its islands, every breakwater polygon (de-duplicated by array identity across `KOS.World.venues`) and piers with `kind === 'quay'`, into a byte mask of **8 m cells** over the bounding box of the coast polygon (about 1075 x 975 cells = 1.0 MB). Rasterisation is a scanline polygon fill plus a one-cell dilation of the polygon edges, so a 8-10 m wide breakwater cannot vanish. A second **24 m max-pooled** copy of the mask is kept for long rays so a thin wall cannot be stepped over.
- **Lattice.** Effective fetch is stored on a **40 m lattice** over the union of the venue bounds + 400 m (about 140 x 125 cells at the time of writing). A lattice cell centre that is solid has `F = 0`.
- **Per-sector fetch.** Directions are quantised to **16 sectors** (22.5 degrees). `fetch(cell, sector)` is the cos^2-weighted mean of 5 rays at -30, -15, 0, +15, +30 degrees from the sector direction (towards where the wind comes FROM). A ray steps 8 m for the first 400 m, then 24 m on the pooled mask, until it hits a solid cell (the ray's length is its fetch) or leaves the raster (then `EDGE_KM[variant][sector]` of open sea beyond the map edge is added: the Sound opens to the north and east; values are design numbers in a **per-variant** data table, because the raster edge sits in very different places per map; starting values N 35, NNE 30, NE 25, ENE 18, E 12, ESE 9, SE 8, others 0 because land lies there; they are tuned in R1b and documented in the file). Measured coast bounding boxes: legacy x -3200..5400, y -4600..3200 (8.6 x 7.8 km); true map x -1700..3200, y -2400..1950 (4.9 x 4.35 km). **The raster is padded with 600 m of water on every side** (so the lattice, which is the venue bounds + 400 m, never pokes outside it: on the true map the Sound reaches y -2350 and +400 m is -2750, beyond the coast box). A ray that starts outside the raster is treated as open water: its length is the distance to the raster edge along the ray if it re-enters it, else 0, plus `EDGE_KM`. **Determinism of the rays:** the 16 x 5 ray directions are a literal table (sin/cos rounded to 1e-9 and written into the file, not computed with `Math.sin/cos`), and the raster is stepped on the integer grid (a ray advances in integer cell steps along its dominant axis), so a grazing ray cannot flip a cell on another JS engine.
- **Lazy and cached.** `fetch(cell, sector)` is computed on demand and memoised in a `Float32Array` per (variant, sector) (NaN = not yet). A physics query touches only the cells under the boats (5 rays x ~200 steps once per cell); the 3D water asks for whole sectors (`sea.field()`, 2.5) and fills them in time-sliced rows (2 ms per frame budget) at 3D attach and when the wind direction approaches a new sector; the first frames use a venue-wide default fetch until the sector is ready, which is acceptable because they are visual only.
- **Outside the lattice.** Boats can leave the lattice (venue bounds + 400 m). `at()` clamps the query point to the edge cell, so the sea outside is the edge value, never NaN and never a different function.
- **Blend.** `F(x, y, dir)` = bilinear in the lattice (4 cells) of `lerp(fetch[s0], fetch[s1], u)`, `sector = dir/(2*PI)*16`, `s0 = floor`, `s1 = s0 + 1 (mod 16)`, `u = frac`. Fetch (metres) is blended, never Hs, so Hs and Tp stay smooth functions of position and wind direction. Physics, the 2D water and the 3D water all read this same function.
- **Cache invalidation.** Keyed by `KOS.World.variant`; `KOS.World.use(v)` (tests) rebuilds the venues, so every `at()` compares the cached variant string and the `KOS.World.venues` object identity with the current ones (cheap) and drops the caches on a mismatch.
- **Budget.** Solid raster <= 60 ms on a desktop (built once, lazily, at the first `bind`; it is not time-sliced because it runs once, and in the browser the 3D bundle loads asynchronously around it), one sector over the whole lattice <= 80 ms desktop / 250 ms phone (time-sliced in 3D), one physics query <= 20 microseconds once the cell is warm.

### 2.4 Swell exposure (shelter from the swell)

`E(x, y)` in 0..1 is how open the point is towards where the swell comes from: the mean of 3 rays (-12, 0, +12 degrees from the swell direction) of `smoothstep(120, 2500, openDistance)` using the same solid raster and a 5 km ray cap. Because the swell direction is fixed per mission (2.6), `E` is a single lattice (one more `Float32Array`), computed lazily like a sector and stored in the same cache. A harbour basin behind its breakwaters gets `E` of about 0.0-0.1, the bay 0.5-0.8, the open Sound 1.

### 2.5 API and data shapes

```js
KOS.Sea.bind(wind, override?)  -> sea     // creates the mission's sea and hangs it on the wind object (non-enumerable wind.sea); returns it. No-op (returns null) when !KOS.Sea.enabled.
sea.at(x, y, out?)             -> sample  // allocation-free when `out` is passed; clamps x, y to the lattice (2.3)
sea.setOverride(patch)                    // missions that change the weather (rib storm)
sea.windKey                               // string 'dir:kn:override-version', changes when the sea changes (3D uses it to re-upload)
sea.field()                               // for the 3D water: the lattice the shader samples (below)
KOS.Sea.effect(cls, sample, heading, speedMs, out?) -> { f, loss, gain }   // the speed factor, section 6 (pure)
KOS.Sea.refFactor(wind, cls)              // mean factor over headings at the sea's reference point, for par times (R6)
KOS.Sea.setLive(obj|null) / KOS.Sea.live  // the Open-Meteo Marine slot (2.8)
KOS.Sea.fingerprint(variant?)             // a stable string of 64 sampled points, for the cross-device equality tests
```

`sample` (all numbers; `out` is reused):
```
{ hs, dir, tp, lam,             // total significant height (m), dominant direction FROM (rad), its period (s) and wavelength (m)
  wind:  { hs, dir, tp, lam, fetch },   // the wind sea: dir = wind.base.dir, fetch = effective fetch (m)
  swell: { hs, dir, tp, lam },          // the swell after exposure
  white,                                // whitecap amount 0..1
  steep }                               // hs / lam of the dominant system, for slam and sprays
```

`field()` (read-only, owned by the sea):
```
{ x0, y0, cell /*40*/, nx, ny, key,
  fetchA: Float32Array(nx*ny), fetchB: Float32Array(nx*ny), u,    // the two adjacent wind sectors and the blend weight
  swellE: Float32Array(nx*ny),
  params: { windKn, k, shelter, openF, gain, swellHs, swellDir, swellTp, swellK, hsCap } }   // everything the formulas need
```
`field()` returns `null` until the sectors are computed; the 3D water then uses `params` with a uniform fetch.

### 2.6 Per-mission override

An activity may carry `params.sea` (all fields optional):
```js
sea: {
  venue: 'sound',            // picks the swell default row (2.7); filled by the mode from P.venue when absent
  k: 1,                      // wind-sea scale: 0 flat .. 1 normal .. 1.4 storm
  shelter: 1,                // 1 = use the map's shelter, 0 = ignore it (everywhere is open water of openKm fetch)
  openKm: 12,                // the fetch used by shelter 0
  swell: { hs: 0.3, fromDeg: 20, tp: 5.5 } | false,   // own swell; false = none; absent = the venue default, varied by the seed (below)
  swellK: 1,                 // scale after the geometry exposure
  hsCap: 2.5,                // metres
  calm: false,               // shorthand for k 0 + swell false (used by tests; no shipped mission needs it)
  live: false                // true = may use the live-data slot (2.8); races never set it
}
```
Unset swell: `hs = venueRow.hs * (0.75 + 0.5 * r1)`, `fromDeg = venueRow.fromDeg + 70 * (r2 - 0.5)`, `tp = venueRow.tp * (0.9 + 0.2 * r3)` with `r1..r3` from `U.rng(U.hash('sea:' + seed))` where `seed` is the activity seed: each mission has its own crossing swell, identical on every device.

**Recommended overrides per mission** (set in each mode's activity table; unlisted = default):

| mission | override | why |
|---|---|---|
| `rib.storm` | `{ k: 1.25, shelter: 0.6, swell: { hs: 0.5, fromDeg: 300, tp: 6 } }` | the squall: the wind ramps with `setBase`, the sea follows; even the bay gets lumpy |
| `rib.marks` (sound) | default | open Sound |
| `nav.cardinal / compass / depth / ferry` (Sound lessons) | `{ swell: { hs: 0.45, fromDeg: 35, tp: 6 } }` | the open Sound reads as open sea; the boat rolls visibly on a cross swell |
| `nav.buoys / channel / night` (harbour) | default | glassy basin, a little chop at the mouth |
| `school.*` (steering lessons) | `{ k: 0.6, swellK: 0.5 }` | a learner's first lessons are not disturbed |
| `sail.heavy` (22.5 kn) | `{ k: 1.1 }` | the "hard weather" chapter looks the part |
| `race.*` (clubs, Sound) | default, `live: false` | fair |
| `halloween / xmas` | `{ k: 0.7 }` | night and Lucia are calm and pretty |
| `rowschool` | (none: stays unbound) | it has no `KOS.Wind.create`; no sea means factor 1 and the old 2D water path, which is exactly calm, so its scripted rules scenarios keep their outcomes. `calm` stays an override for tests only |

### 2.7 Swell defaults per venue (open-water reference; geometry exposure `E` then shelters it)

| venue | hs m | from deg | tp s | note |
|---|---|---|---|---|
| `pier` (the club basin, enclosed by its breakwaters: R1b checks this on the legacy map) | 0 | - | - | glass |
| `harbor` (Kalkbraenderiloebet channel, legacy bounds x 120..1500, y -1640..560) | 0.10 | 25 | 4.5 | **open water**, not the club basin: the 0.10 m default relies entirely on the exposure `E` to be small, and R1b checks that |
| `bay` (Svanemoellebugten) | 0.22 | 20 | 5.0 | open to the north-east |
| `sound` (Oeresund off Stubben) | 0.35 | 15 | 5.5 | the Sound's northern fetch |

Wavelength follows `1.56 * Tp^2` (bay swell 39 m, Sound swell 47 m). The swell direction is NNE-ish by default so it **crosses** the typical SW-W wind sea at a large angle (the user's "crossing" wish); seeds vary it by +-35 degrees.

### 2.8 The Open-Meteo Marine slot (interface only, no fetch)

`KOS.Sea.setLive(obj)` accepts an object that mirrors Open-Meteo Marine variable names (current or hourly, one time step), so the future wiring is a copy of the response:
```js
{ time: 'ISO 8601',
  wave_height, wave_direction, wave_period,                         // combined
  wind_wave_height, wind_wave_direction, wind_wave_period,
  swell_wave_height, swell_wave_direction, swell_wave_period }      // m, degrees FROM (meteorological), s; any may be null
```
Rules: it is used only when the mission's override has `live: true` AND the data is younger than 3 h (`time`) AND `KOS.Sea.enabled`; races, time trials and every golden-bearing mode never set `live`. When used: `swell_*` replaces the venue swell; `wind_wave_height / h0` multiplies `k` (clamped 0.5..2, where `h0` is what the model gives for the open fetch and the live wind), so the Sound is as big as the real Sound. **Where the data comes from is not this round's job**: the server-v2 branch holds the live weather client (kos-api, same-origin); when the branches meet it calls `KOS.Sea.setLive(...)`. Kid safety: the coordinates would be the fixed Svanemoellehavnen position, never the child's. A test asserts `js/core/sea.js` and everything under `view3d/` added in this work contains no `fetch(`, `XMLHttpRequest`, `WebSocket`, `sendBeacon` or dynamic `import(` of a URL.

### 2.9 Determinism and fairness

- The sample is a pure function of `(variant, wind.base.dir, wind.base.speed, override, x, y)`; the only state is caches that are pure memoisation. No `t`, no `dt`, no gusts, no local settings, no `KOS.Perf` tier, no profile.
- Live races: `bind` is called from the shared activity params and seed only (never from local settings or profile). `race.js` builds one `env` that is also used by remote dead-reckoning (`Physics.step(b, REMOTE_CTL, env)`), so remote boats get the same effect as local ones. Every client binds the same; remote boats are stepped with the same env. The `liverace` suite gets a fingerprint-equality check (R6).
- Floating point: the formulas use `+ - * /`, `sqrt`, `pow`, `smoothstep`; the physics already depends on `Math.sin / cos` in the same way, so cross-engine last-bit differences are the same class of risk the live protocol already reconciles. The fetch rays are the exception that would matter more (a flipped cell moves fetch by hundreds of metres), so they use the literal direction table and integer-grid stepping of 2.3. The 3D uses the same numbers but is not part of fairness.
- The sea reacts to `wind.base` the moment it changes (a squall); the smoothing is in the 3D view only (section 3).

### 2.10 Hooking it into the modes (R2)

One line after the wind is created, in every mode that has one:
```js
KOS.Sea.bind(wind, Object.assign({ venue: P.venue || venue.id, seed: P.seed }, P.sea));
```
`sail`, `race`, `school`, `nav`, `rib`, `dock`, `halloween`, `soslag` (eight modes; `rowschool` is deliberately left unbound, see 2.6). The physics reads `env.sea || (env.wind && env.wind.sea)`, the 2D water reads `wind.sea`, the 3D feed already carries `wind`. `rib.js`'s `wind.setBase(...)` needs no change (the sea reads the live base). Modes that bind nothing (future modes, tests) behave exactly as today: no speed effect, 2D water as before, and the 3D view binds a visual-only sea itself so it never shows the old uniform ocean (`view3d/index.js` calls `KOS.Sea.bind(feed.wind, {...})` when `feed.wind.sea` is absent and `globalThis.KOS && KOS.Sea && KOS.Sea.enabled`; otherwise it falls back to the old uniform ocean. The node view3d and view3dmodes tests build fake feeds with plain `{ base }` winds and may run without `KOS.Sea`, so the guard is required. For rowschool this binding is visual only: physics never reads it).

---

## 3. 3D waves from the sea state

### 3.1 Structure

- Move `Waves` out of `ocean.js` into **`view3d/waves.js`** (`ocean.js` re-exports it; every import keeps working). It exports `Waves`, `WAVE_TABLE` (the numbers of 2.2), `seaGLSL(N)` (the shared GLSL chunk), and `SEA_UNIFORM_NAMES`.
- `new Waves(sea)` (was `(windDirFrom, windKn)`). `waves.setSea(sea)` replaces `waves.set(dir, kn)`. `waves.update(dt)` eases visual parameters (below). `waves.height(x, z, t)` and the allocation-free `waves.sample(x, z, out)` (hs, white, dir; for sprays, wake size, sounds) keep the callers' signatures. **`waves.ampAt(x, z, out)`** computes the ten component amplitudes `A_i` for a point and memoises them per lattice cell (last-cell memo): `height()` calls it, and `hullPose` / `ride` (9 samples per boat, hundreds of calls per frame) pass hull points that mostly fall in the same cell, so they share one amplitude set instead of re-evaluating the sea nine times.
- Components N = 10: 8 wind sea + 2 swell. `waveA[10]`, `waveB[10]` stay uniform arrays (`vec4`): A = `(dir.x, dir.z, k, a_table)`, B = `(omega, phase, system, lam)`; `system` 0 = wind sea, 1 = swell. `omega = sqrt(g*k)` (deep-water dispersion, as today).

### 3.2 Spatial variation without seams

The amplitude of each component is `A_i(p)` from the formulas of 2.2, evaluated **per vertex** (and once per fragment for the normal) from the sea lattice: the shader samples two `RGBA32F` textures `seaA` and `seaB` (R = fetch of sector s0 / s1 in km, G = swell exposure; B, A spare) with `NEAREST` filtering and does the **bilinear itself with four `texelFetch`es per texture** (eight per vertex) (`texelFetch` is core in WebGL2; no `OES_texture_float_linear` is needed, so it works on phones). Uniforms: `seaGrid = (x0, z0, 1/cell, nx)`, `seaU = (u, windMs, k*GAIN, shelter)`, `seaO = (openF, hsCap, swellHs*swellK, swellDirX)`, `seaS = (swellDirZ, lamS0, lamS1, white-gain)`.

- The fragment shader needs the same bilinear for the normal (8 fetches) unless the vertex stage passes the interpolated amplitude scale as a varying (R3a decides by measurement; either way `sig / w_i` is computed once per fragment, not per component). Both lattice samples are `NEAREST` texels combined with explicit weights, so JS (`Float32Array`, same arithmetic order) and GLSL agree to float precision. The component loop is: compute `F'` -> `HsW`, `Tp`, `lp`, `w_i`, `sig`, `A_i`, then `sum A_i * sin(k_i * dot(dir_i, p) - omega_i * t + phase_i)`.
- The mask has no discontinuities: bilinear (C0) over 40 m, and the amplitude changes by at most `Hs/80 m` per metre, far below the wave slope, so the surface cannot tear. Phase never depends on position (only amplitude does).
- Sector blending: when the wind direction crosses a sector boundary the textures are not swapped abruptly: `seaA` is always the sector below and `seaB` the one above the current direction and `u` moves 0 -> 1; when `s0` advances, `seaB` becomes `seaA` and a new `seaB` is uploaded (a `texSubImage` of 17k x 4 floats, 280 KB) while `u` is 0, so there is no visible event. The uniform fallback (no lattice yet) uses `params` with one fetch for everywhere.
- Distance: the existing `fadeK` (120..700 m) keeps multiplying the amplitude of the displacement and a second fade (200..2500 m) the normal. Unchanged.

### 3.3 Visual smoothing (visual only)

`waves.update(dt)` eases `windMs`, `k`, `swellHs`, `swellDir` and `u` with time constants 4 s (growth) and 8 s (decay) so a squall's `setBase` jump (+16 kn at once in `rib.storm`) builds visually over a few seconds while the physics factor follows the instant truth. Under `settings.reducedMotion`, amplitudes of all components with `lam < 6 m` are scaled 0.5 and `white` is held at <= 0.5.

### 3.4 JS / shader parity (a hard requirement, with a test)

`Waves.height(x, z, t)` evaluates exactly 3.2 in JS with the same `fadeK = 1` (the JS has no distance fade; the parity test passes `fadeK = 1` to the shader). Parity test (R3, in `tools/test-view3d.js` part B, real GL in headless Chrome): render a 64 x 1 `FloatType` render target with a `ShaderMaterial` that includes `seaGLSL` and writes `waveHS(p).x` for 64 test points (a grid across the harbour mouth, the bay, the Sound, with three wind directions and a swell) at three times; `readRenderTargetPixels`; compare to `Waves.height` with tolerance 2e-3 m. If `EXT_color_buffer_float` is missing the test prints SKIP (and a node-side check of the pure formula function `seaAmp(p)` against a literal table still runs). A second, node-only test checks C0 continuity: sample along a 3 km line at 0.25 m steps, `max |dh| <= 0.01 m` per step at t fixed, and across a lattice cell and a sector blend.

### 3.5 Whitecaps and foam per preset

`white` (2.2) is passed as `seaS.w`. In the reflect shader (high, med) the existing `crest = clamp(hs.x * 4 + 0.3, 0, 1)` scatter term is kept and a foam term is added:
`foam = white_local * smoothstep(0.45, 0.9, h / (0.45 * Hs_local + 0.02))` where `h` is the wave height at the fragment; at **high** it is broken up by the existing normal-map noise (`noise.x`), at **med** it is the plain threshold (cheaper, no extra fetch), added to `diffuseLight` (white, 0.9). At **low** (`flat` shader: no displacement, no normals) there is no per-fragment foam; the base colour is lightened by `0.06 + 0.1 * white` and a slow sine shimmer. Preset table gets `foam: 'noise' | 'plain' | 'tint'` in `quality.js`. Boats still ride the real `Waves.height` at every preset (as today), so at low a boat rocks on waves it does not draw; the swell is the thing visible in its motion.

### 3.6 Other 3D consumers

- `view3d/index.js` l.128: `waves = new Waves(sea)` with `sea = feed.wind.sea || KOS.Sea.bind(feed.wind, {...})`; l.309: `windKey` becomes `sea.windKey`; on change `waves.setSea(sea)`.
- `view3d/marks3d.js`, layers, cameras: unchanged (they call `height`). The camera floor `height + 0.9` still holds because amplitudes are bounded (2.5 m cap).
- `view3d/effects.js` bow spray: `rate` gets `+ white * 25` near a bow in strong wind; wake ribbon unchanged.
- Audio (2D and 3D share `KOS.Audio.ambient({waves})`): the modes' `waves` argument (0..1) is replaced by `clamp(sea.at(boat).hs / 1.2, 0, 1)` in R5 so the ambient sea sound follows the real sea (harbour quiet).

---

## 4. Boat motion on the waves (pitch, roll, heave, slam)

Replaces the body of `rig.hullPose` and `layers/common.ride`; both keep their signatures.

**Sampling over the real hull** (all nine samples go through `waves.ampAt`, 3.1). `hl = 0.45 * L`, `hw = 0.4 * B` from `b.cls.length / beam` (layers: the `hl, hw` they already take). Nine samples: centreline at `z = -hl, -hl/2, 0, +hl/2, +hl` and the four corners `(+-hw, -hl/2)`, `(+-hw, +hl/2)`. A least-squares plane through them gives `heave = mean`, `pitch = atan( sum(z_i h_i) / sum(z_i^2) )`, `roll = atan( sum(x_i h_i) / sum(x_i^2) )`. For a hull longer than the wave the plane averages the wave out (a keelboat on a 6 m chop barely pitches), for a hull shorter than the wave it follows the slope (an Opti on a 12 m chop rides it). That is the physical behaviour; today's fixed +-1 m samples cannot do it.

**Response gains (mass).** `g = 1.05 - 0.5 * clamp((mass - 75) / 1700, 0, 1)` multiplies pitch and roll (computed from `cls.mass`: Opti 1.05, Tera 1.047, Zest about 1.03, J/70 0.75, H-boat 0.566; the other classes follow the formula, tests compute from the formula and never use literals). Time constants: `tau_heave = 0.10 + 0.035 * L`, `tau_angle = 0.16 + 0.05 * L` (Opti 0.18 / 0.28 s as today, H-boat 0.39 / 0.57 s). Today's `-0.06` waterline offset and the capsize sink stay. Under `reducedMotion` the gains are halved.

**Heave** adds a bounded vertical acceleration term used by the sailors' knees (4.6): `st.heaveAcc` (m/s^2, low-passed).

**Slam.** `slam` (0..1, consumed today by spray: `rate = ... + slam * 120`) becomes: the vertical speed of the **bow point relative to the water surface** `vb = d/dt( y_bow - height(bow) )`; when the bow drops into a trough faster than `0.12 * sqrt(g * L)` m/s while the boat has speed, `slam = clamp((-vb - thr) / (0.25 * sqrt(g*L)), 0, 1) * min(1, speed / 1.5)`; a slam also gives a short pitch kick `-0.05 * slam` rad decaying in 0.25 s, a spray burst, and (RIB, planing) the existing `planePitch` is unchanged. The thresholds scale with `sqrt(L)`, so a 2.3 m Opti spray-slaps in a short 0.4 m chop and a 8 m H-boat only in storm seas, and neither slams in the harbour (Hs 0.06).

**Vessels and layers.** `ride()` already takes `hl, hw`; `vessels.js` passes the ferry / ship / fishing / motor boat sizes, the larger the hull the smaller the motion by the same plane fit (a 60 m ferry sees a 12 m wave as a ripple). Swimmers, pickups, marks, ghosts use `ride` with their small `hl, hw` as today.

---

## 5. The sea feeds the render: summary of what each consumer reads

| consumer | reads | from |
|---|---|---|
| physics (2D and 3D) | `sea.at(boat) -> Sea.effect` | `env.sea || env.wind.sea` |
| 2D water | `sea.at(view centre)` (hs, white, dir, swell, tp) | `scene.wind.sea` |
| 3D water + boats + layers | `Waves` built from the sea lattice | `feed.wind.sea` |
| ambient audio | `hs` | the mode's own `ambient()` call |

All four read the same object, so they cannot disagree.

---

## 6. The gentle speed effect (same code in 2D and 3D)

**Where it lives and plugs in.** `KOS.Sea.effect(cls, sample, heading, speedMs, out)` is pure (core). `js/core/physics.js`:
- `stepSail`, just after `if (boat.maneuverT > 0) tKn *= 0.92;` and before `if (boat.pace) ...` add
  `const se = env.sea || (env.wind && env.wind.sea); if (se) { const e = Sea.effect(cls, se.at(boat.x, boat.y, tmp), boat.heading, boat.speed, eff); tKn *= e.f; tKn = Math.min(tKn, cls.maxKn * (cls.hasSpinnaker !== 'none' ? 1.05 : 1) * (1 + bMax(cls))); boat.seaF = e.f; boat.seaHs = tmp.hs; }`
  Line 327 already clamps `tKn` to `cls.maxKn * (spi ? 1.05 : 1)` (the kite never lifts a boat beyond its class ceiling). The re-clamp must therefore be `cls.maxKn * (spi ? 1.05 : 1) * (1 + bMax)`, exactly the section 6 bound: a tighter `1.03` would truncate the ILCA surf boost (bMax 0.06) and a looser one would let Opti, Tera and Zest exceed today's ceiling.
- `stepMotor`: compute the effect `e` FIRST (before the target is formed: `e.f` is not defined anywhere in that function today), then `const target = (T >= 0 ? T * maxF : T * maxR) * (T > 0 ? e.f : 1)` (a RIB pushing into chop loses a little; reverse unchanged). Mind the branches: at full throttle with `target < u` (speed above the new, lower target) the code falls into the coast/brake (drag) branch, not the thrust branch, so the speed settles at about `maxKn * f` from above. A RIB test asserts that the settled speed is about `maxKn * f` and does not oscillate around the plane/hump threshold.
- `boat.seaF` and `boat.seaHs` are new read-only fields (default 1 and 0 for boats without a sea) for sprays, tests and the 3D slam scaling. They are not part of the live-race wire format.
Because the one function is called by `Physics.step`, **every mode in 2D and 3D, AI boats, remote dead-reckoning and the autopilots get the identical effect.** A boat in a mode without a bound sea gets none.

**The formula.** `phi = wrapPi(sample_dir_j - heading)` is the angle between the boat's heading and the direction system `j` comes FROM (`0` = head on, `PI` = running with it). For each system `j` in {wind sea, swell}:
```
a_j  = max(0, cos phi_j) + 0.25 * sin^2 phi_j                  // 1 head-on, 0.25 beam, 0 following
r_j  = smoothstep(0.5, 1.2, lam_j / L) * (1 - 0.6 * smoothstep(4, 12, lam_j / L))   // short ripples skim, medium waves resist, long swell lifts
s_j  = a_j * r_j * Hs_j / L                                    // L = cls.length
loss = clamp( 0.45 * sqrt(s_wind^2 + s_swell^2),  0,  capLoss )     // energies add
capLoss = 0.20 dinghies, 0.10 keelboats (hboat, j70) and the RIB
```
Surf (gentle, statistical, no wave phase):
```
c_j    = 1.56 * Tp_j                                            // wave speed, m/s
surf_j = bMax * max(0, -cos phi_j)^2 * smoothstep(0.45, 0.9, speedMs / c_j) * clamp(Hs_j / 0.6, 0, 1)
gain   = clamp(max(surf_wind, surf_swell), 0, bMax)
bMax   = 0.06 planing dinghies (feva, ilca, 29er), 0.04 j70, 0.03 other dinghies, 0.02 hboat and RIB
f      = 1 - loss + gain,   f in [1 - capLoss, 1 + bMax]
```
Examples (head-on, % loss; game Hs m / wavelength m): Opti 3.8 / 7.0 / 8.1 at (0.2/12, 0.5/18, 0.9/24); H-boat 1.1 / 2.7 / 4.9; 29er 2.0 / 5.1 / 8.7; RIB 1.9 / 4.7 / 8.2. In the Sound at 10 kn (Hs 0.52) an Optimist beating loses about 7 %, a J/70 3 %; in the harbour (Hs < 0.1) under 1 %; running in the Sound a 29er on the plane gains 2-4 % when `speed / c > 0.7`. "Small boats lose more, keelboats less, a little surf downwind, bounded and smooth" holds by construction, and `f` is continuous in `phi`, `Hs` and `speed` (no steps).

**Par times and stars.** `routeTime` (sail time trial `S.ref`, nav, race reference) uses `cls.polar` and ignores the sea, so on a rough day the same stars get a few percent harder. R6 measures (autopilot, 3 classes, time trial and a club race) with and without the sea and, if the median time worsens by more than 3 %, multiplies those references by `KOS.Sea.refFactor(wind, cls)` (the mean `f` over headings at the course centre, about 0.96-0.99). The measurement and the decision are part of R6's acceptance.

---

## 7. 2D visuals (`js/render/water.js`)

Today: two crest layers (m = 30, 64) whose alpha follows only `wspd`, a whitecap layer when `wspd > 13` at tier 3. New (all read `wind.sea.at(view centre)`, eased over 0.6 s so panning does not pop; absent sea = today's code path untouched, which keeps `#sea=0` byte-identical):
- **Chop density and strength** follow the wind-sea Hs: layer alpha `clamp(0.04 + 0.5 * hsW / 0.6, 0.02, 0.5)` replaces `0.14 + wspd / 45`; **the wind-sea crest layer keeps tile scale 30 and the second crest layer 64** (`tools/test-live-race.js` section 12 spies `CanvasPattern.setTransform` for the layer whose scale has `hypot == 30/256` and asserts its direction is within 10 degrees of the wind; changing that scale would blind the spy), and the wavelength shows through **alpha and drift speed only** (a harbour is a faint, slowly drifting ripple, the Sound stronger and faster). If a later step still wants a wavelength-dependent scale it must, in the same commit, change the spy to match a tagged layer (`scene.water.layers[0]`, an exposed debug array) instead of the scale; the existing drift speed (`sp`) is kept but uses the wave celerity `1.56 * Tp * 0.4` so short chop drifts slowly.
- **Direction**: layers already turn with `wdir`; they keep the wind-sea direction (= the wind). A third layer is added for the **swell**: the same tile with `m3 = clamp(lamS * 0.9, 36, 90)` (floored at 36 or more so it can never equal the wind-sea layer's 30 and be picked up by the live-race spy when the swell crosses at another direction; `water.waveDir` stays the wind direction), rotated to the swell direction, alpha `clamp(0.35 * hsS / 0.4, 0, 0.3)`, drifting at the swell's celerity (`0.4 * 1.56 * TpS`, same integrator as the others). Two crossing crest patterns are what shows "swell crossing the wind waves" from above.
- **Whitecaps**: the existing `capTile` layer's alpha becomes `clamp(white, 0, 0.6)` (not `wspd > 13`), and it appears at tier >= 2 when `white > 0.25` (was tier 3 only); tier 1 keeps one layer as today. Sparkle count scales with `hs`.
- **Zoom factor** `zf` (the visible-only-when-zoomed-in fade) is kept.
- Harbour basins therefore show almost no chop, which is the 2D twin of the calm 3D water.
- `tools/tilt-golden.js` pixel hashes change by design (R5): the re-baseline procedure is in 10. `tilt-golden` and the capture tools get `--sea=0` (R2) so the "sea off" path can be proven byte-identical. R5 runs `liverace` (22 min, background) and `livestate` because of the live-race water spy above.

---

## 8. The new sailors

### 8.1 Why a skeleton, why not cylinders

The funny look from behind is: a tube torso, a ball head with a half-ball cap, thin sticks, no neck, no shoulders, no hands, no hair. A friendly figure needs a **silhouette** (shoulder yoke, neck, rounded head, a bulky life jacket, mittened hands, shoes) and **smooth joints**. Both come from a skinned mesh. **(designer's call)** One `THREE.SkinnedMesh` per figure, one shared material, one draw call, driven by a 19-bone skeleton built in code; the existing pose data (`createBodyPoser` points) is kept as the anchors the skeleton is solved to (4.5).

### 8.2 Module layout (new, lazy-loaded with the 3D bundle)

```
view3d/sailors/index.js    createSailor(opts) -> Sailor ; the cache of shared geometries / the shared material
view3d/sailors/skeleton.js bone names, rest pose, the proportion tables, createSkeleton(build) -> { bones, skeleton }
view3d/sailors/body.js     geometry builders (loft of elliptical rings): body, head variants, hair, headgear, per LOD
view3d/sailors/looks.js    pure: looksFor({ cls, index, isPlayer, profile, seed }) -> Look ; palettes ; class tables
view3d/sailors/ik.js       two-bone IK, spine bend, look-at, all allocation-free
view3d/sailors/poses.js    the pose library: poseFor(kind, anchors, boatState, look) -> targets
```
`kit.js` `crewFigure`, the `buildDinghy` crew code and `rig.createCockpitBody` are replaced by this module (R8); `opti.js` and `rib.js` own bodies likewise. `buildPerson`'s standing kinds (coach, dock-hand, SUP rider) may reuse the figure in R8 if the budget allows (optional; they are not sailors).

### 8.3 Skeleton (19 bones) and proportions

Bones (parent -> child): `pelvis` (root, at the hip anchor) -> `spine` -> `chest` -> `neck` -> `head`; `chest` -> `clavL/R` -> `upperArmL/R` -> `foreArmL/R` -> `handL/R`; `pelvis` -> `thighL/R` -> `shinL/R` -> `footL/R`. Boat-local frame as today (-Z bow, +X starboard, +Y up). A figure is built at a `build` (lengths in metres; rest pose is standing, arms along the sides, facing -Z):

| build | height H | head h | neck | pelvis->shoulder | upper arm | forearm | hand | thigh | shin | shoulder half-width |
|---|---|---|---|---|---|---|---|---|---|---|
| kid (8-10) | 1.30 | 0.20 | 0.05 | 0.40 | 0.20 | 0.17 | 0.09 | 0.28 | 0.27 | 0.13 |
| youth (11-17) | 1.55 | 0.22 | 0.06 | 0.47 | 0.26 | 0.22 | 0.10 | 0.38 | 0.37 | 0.17 |
| adult (18+) | 1.75 | 0.23 | 0.07 | 0.53 | 0.30 | 0.25 | 0.10 | 0.43 | 0.42 | 0.20 |

Kids get the larger head ratio (friendly, cartoon proportion). Sections are elliptical (torso 0.30 x 0.18 m at the chest for an adult, scaled by H).

**Fitting the anchors.** Each class's body spec was authored for one figure height `H_anchor` (Opti 1.30, Tera 1.45, Zest 1.50, Feva 1.50 / 1.55, ILCA 1.70, 29er 1.70 / 1.75, H-boat 1.75, J/70 1.75, RIB 1.78). A figure is the build's proportions scaled to **`H_anchor * clamp(ageScale, 0.88, 1.12)`**; the player's age (and the NPC variety) moves the size within +-12 % and the proportions class (head ratio, limb ratios) across kid / youth / adult, so an 18+ player in an Optimist is a long-legged youth-sized figure, not a giant, and the hands still reach the tiller. **Allowed builds per class (the reverse clash is also defined):** opti and tera accept kid or youth only (an 18+ profile gets the youth build); feva, zest, ilca and 29er accept youth (and a kid profile is promoted to youth in them); hboat, j70 and rib accept youth or adult (a kid profile of 8-10 playing an H-boat, J/70 or RIB gets the youth build, never the large-head kid proportions at 1.6 m). IK allows a **6 % bone stretch**, then clamps the end effector (a hand never detaches by more than 4 cm: tested).

### 8.4 Mesh construction (smooth, low poly, in code)

Everything is a **loft**: a list of rings (centre, ellipse radii, rotation) joined by quads with smooth normals, closed by a cap; joints are covered by overlapping rounded ring ends, and every vertex is bound to 1-2 bones with weights (the blend zone is the ring nearest the joint, so elbows and knees bend smoothly, which a rigid segmented mesh cannot do).
- **Torso + life jacket** (part 1): 9 rings from the crotch to the neck: hips 0.30 wide, waist, chest with a bulky buoyancy collar (the life jacket is thicker than the body by 0.03 m and has shoulder straps), a front zip stripe (part 6, accent) and a side strap; a high collar ring behind the neck so the back view reads as a life jacket.
- **Head** (part 0 skin): an ellipsoid of 12 x 8 segments, a small nose bump (a squashed sphere, 20 triangles), ears (2 x 8), two dark eyes and a smile line as part 7 (only at LOD0). Friendly: large eyes, no mouth detail beyond a curve, no uncanny features.
- **Hair** (part 5): style from the avatar: `short` (a cap of hair), `long` (a ponytail on its own bone `pony` child of `head`, swinging with heading changes and heel; this is what makes the back view charming), `curly` (a cluster of 9 spheres), `bun` (a sphere on top), `cap` (no hair mesh; the cap). Hair colour from the avatar.
- **Headgear** (part 4): `cap` (a rounded crown + a peak with a bend), `bucketHat` (kids: a crown and a drooping brim), `helmet` (a smooth dome + ear guards + a chin strap line, the 29er and, optionally, J/70 crew). One geometry per (build, headgear, hairStyle) is cached.
- **Arms and legs**: tapered 6-ring lofts (upper arm + forearm bend at the elbow joint ring; thigh + shin at the knee); sleeve and trouser parts are part 1 / part 2 (long sailing trousers for most, hiking shorts for the ILCA, a wetsuit look for the 29er in part 3 dark).
- **Hands**: a mitten (a rounded block + a thumb, 40 triangles, part 3 gloves or part 0 skin) with ONE bone each: the grip is the bone's orientation (wrapped round the tiller extension or the sheet), no finger bones **(designer's call: cartoon mittens read better than five poorly-posed fingers at this size)**.
- **Shoes** (part 3): rounded sailing shoes, feet under the strap.
- Harness (29er crew): a part 6 loop at the waist with a hook; the existing `trapWire` ends at the hook point.
- **Triangle budgets per figure:** LOD0 <= 1800, LOD1 <= 600 (6 radial segments, no face, no ears, hair as one blob), LOD2 <= 160 (head icosphere + torso capsule + two limb blobs on the same skeleton, 4 bones used).

### 8.5 Materials and colours (one shared material, per-figure colours)

- **Design: one material per distinct palette, one shared program.** A `MeshStandardMaterial` (roughness 0.7) patched by `onBeforeCompile` with a constant `customProgramCacheKey`, vertex attribute `part` (float 0..7: skin, jacket, trousers, shoes/gloves, headgear, hair, accent, dark). `onBeforeCompile` adds `attribute float part; varying float vPart;` and multiplies the diffuse by `uPart[int(vPart + 0.5)]` (a `uniform vec3 uPart[8]`) whose value is a constant per material. Materials are cached by palette key and refcounted. Why not one shared material with per-object uniforms: in three, `material.uniformsNeedUpdate` re-uploads per-object uniforms for `ShaderMaterial` only; for a patched `MeshStandardMaterial` the uniforms are uploaded when the bound material changes, so consecutive figures sharing one material would all get the first figure's colours. One program (constant cache key) keeps compile cost at one; materials differ only by uniform values.
- **Palette quantisation keeps the cache small.** NPC palettes are drawn from a small table (skin 6 x jacket 10 x trousers 5 is quantised for NPCs to a fixed list of about 48 `palette ids`, plus the player's own), so a fleet's crews fall into at most about 60 cached materials; an 11-boat J/70 fleet (44 unique crews) therefore shares materials. A spike at the start of R7 renders three figures with different palettes and reads the pixels back to prove it. **Alternative if the spike fails:** bake the palette into a per-figure vertex-colour attribute copy (one geometry attribute copy per figure, shared position/skin data).
- **The shared-geometry sailors are tagged `userData.sailor = true`** and `kit.js` `ghostTree(root, on)` and `disposeTree(root)` skip them (both helpers traverse everything under a boat root: `ghostTree` would make every crew translucent once one boat is ghosted, and `disposeTree` would free the shared geometry cache other boats still use). Ghosting and disposal of a sailor go only through `sailor.setGhost` and `sailor.dispose` (refcounted).
- `castShadow = true` (high). The player's figure casts on its own boat as today.
- **Skin tones** from `KOS.UI.AVATAR.skin` (6), **hair** from `AVATAR.hair` (9), **jacket** from `AVATAR.jacket` (10) for kids; adults use a darker set (navy, red, black, grey, orange). Trousers from 5 (navy 0x23304a, black 0x1c1f24, grey 0x5b6670, khaki 0x8a7f66, teal 0x24566a), shoes 2, caps 8 (the boat's trim colour and a few neutrals).
- Ghost mode (`setGhost`; "ghost" here means `b.ghost` boats, the Halloween ghost layer and replay ghosts, not a sailor-specific feature): the palette material is cloned once as the ghost material (transparent 0.5, `depthWrite false`); the wet look (soslag): `setWet(k)` multiplies the palette by the wet tint (the same 0.7 x k blend to 0x10264a as today), monotone in `k`.

### 8.6 Who looks like what

`looksFor({ cls, index, isPlayer, profile, seed })` is a pure function:

| class | crew -> build (anchor H) | headgear | clothing |
|---|---|---|---|
| opti | helm: kid (1.30) | bucket hat in the boat's trim colour | life jacket, long trousers |
| tera | kid (1.45) | cap | life jacket |
| feva | helm youth (1.50), crew youth (1.55) | cap | life jackets |
| zest | youth (1.50) x 2 | cap | life jackets |
| ilca | youth / young adult (1.70) | cap or none | thin jacket, hiking shorts |
| 29er | youth (1.70, 1.75) | helmet | wetsuit look + trapeze harness |
| hboat | adults (1.75) x 3, one with grey hair | cap | sailing jackets, life jackets |
| j70 | adults (1.75) x 4 | cap or helmet | sailing jackets |
| rib | adult driver (1.78) | cap, sunglasses | hi-vis life jacket (yellow or orange) |

- **Player** (`isPlayer` and `profile`): `age` -> build and +-12 % scale ('8-10' kid, 0.92; '11-13' youth, 0.96; '14-17' youth, 1.04; '18+' adult, 1.08, all clamped by the class); `avatar.skin`, `avatar.hair`, `avatar.style` -> skin, hair colour, hair style (`style === 'cap'` forces a cap over the class default; a helmet class always wears the helmet and the `long` ponytail or `bun` still show); `avatar.jacket` -> life-jacket colour; `boatColor` -> headgear colour. These all exist today; nothing is stored or sent.
- `looksFor` must accept a profile with `age: ''` and `avatar: null` (live tests build such profiles) and a throwing `KOS.Storage.profile()` (it falls back to the seeded look).
- **Everyone else (AI, remote players, ghosts, vessels)**: `seed = hash(sailNo + ':' + cls.id + ':' + index)` -> a deterministic pick from the palettes and a build jitter (+-5 % scale). The same boat looks the same on every device and every session. Remote players are drawn from their boat `colors` and `sailNo` only.
- Hull trim colour (`col.trim`) tints accents so the crew matches its boat, as the vest does today.

### 8.7 The pose library (anchors -> skeleton)

Input every frame: the `createBodyPoser` points (`head` = eye point, `hip`, `hipA[2]`, `knee[2]`, `foot[2]`, `shF`, `shA`, `sheetHand`, `tillerHand`, `vestPos`, `vestLean`, `hike`, `side`, `sg`) already mutated by `shiftPose` / `trapezePose` / hoist for crew; the boat state `b` (`maneuverT`, `heel`, `boom`, `tack`, `speed`, `throttle`, `rudder`, `capsized`, `planing`, `spinnaker`); the hull motion (`pitch`, `roll`, `heaveAcc`, `slam`, section 4). Output: bone rotations. The pose is a layered function; the layers are the **named poses**:

| pose | classes | what it does |
|---|---|---|
| `helmHike` | opti, tera, zest, feva, ilca helm | hip out over the gunwale, back arched `0.25 * hike` rad, feet under the strap (foot anchors), thighs on the deck edge; back hand on the tiller extension (forearm angle follows `b.rudder`), front hand holds the mainsheet and pumps with luffing (`1 - b.trim`); head turned to the sail / windward telltale / ahead by a slow look cycle |
| `crewSide` | feva / zest crew, 29er crew in the boat | seated on the side deck, leaning out, both hands on the jib sheet (`b.jibAng`), looks at the jib then ahead |
| `trapeze` | 29er crew | the existing `trapezePose` anchors (feet on the gunwale, body out `1.3 u`), the arms reach up to the wire grip, harness hook on the wire; body counter-leans with the hull roll |
| `railSit` | hboat helm / jibman / third, j70 crew | seated on the windward side deck, torso upright leaning out `hike`, legs inside with feet on the sole (anchors), hands on the lifeline / jib sheet / tiller extension; head cycles between the jib and ahead |
| `bowHoist` | j70 bow, feva crew while `b.spinnaker` hoists | the existing hoist movement forward (`st.fwd`), kneeling on the foredeck, both hands up at the halyard |
| `crossing` | every class | while the poser's `|sideF| < 0.9` (mid-tack or gybe): torso bent forward 35 degrees, knees flexed 40, head ducked under the boom (existing `duck`), near hand up on the boom (a point 0.45 along the boom from the `boom` angle and `R.boomY`), the other hand on the gunwale; blend in 0.2 s, out 0.3 s |
| `floating` | capsized and turtle (`b.capsized`) | existing `floatCrew` positions; a life-jacketed float pose: head and shoulders above the water, torso leaning back, arms on the hull, feet kicking (the water hides the legs) |
| `ribStand` | rib driver, planing or speed > 6 kn | feet apart (x +-0.18), knees flexed 8 degrees + `0.8 * heaveAcc / g` (max 25), hips drop on a slam, torso leaning into the corner (`yawRate`), left hand on the wheel, right hand on the throttle, head along the heading; in reverse (`throttle < -0.05`) the head turns 150 degrees back to look at the wake |
| `ribSit` | rib driver, `|speed| < 1.5 m/s` and `|throttle| < 0.15` | on the bolster seat behind the console (a small seat is added to `rib.js`, R8), knees apart, hands on the wheel and the console, relaxed; blend 0.8 s between sit and stand |
| `outboardSit` | `vessels` `motor` / `fish` kinds (optional) | seated aft, one hand on the outboard tiller, head forward |

**Anchor contract (R7 delivers it, R8 consumes it).** `createBodyPoser` provides only `head, hip, hipA, knee, foot, shF, shA, sheetHand, tillerHand, vestLean, hike, side, sg`, and crew figures today use `tillerHand` as a generic second hand. The poses need hand and foot targets that do not exist yet, so R7 adds an explicit `anchors` object (`poseAnchors(b, view, R, out)`, allocation-free) and every pose lists its targets and their source:

| target | used by | source |
|---|---|---|
| `tillerEnd` (hand) | helmHike, railSit helm, outboardSit | tiller extension end from the rudder angle (`b.rudder`) and the class tiller length |
| `sheetHand` (hand) | helmHike, railSit | `poser.sheetHand` (mainsheet block) |
| `jibClew` (hand, hand) | crewSide, railSit jibman | jib clew point from `jibSt` and `b.jibAng` (the angle exists in physics, the point does not: computed in `anchors`) |
| `boomHand` | crossing | a point 0.45 along the boom from `b.boom` and `R.boomY` (the rig constants are `R.boomY` in `kit.js`, not `ROW.boomY`) |
| `trapGrip`, `trapHook` | trapeze | the `trapWire` hook point and the wire grip at head height above it, from `trapezePose` |
| `lifeline` | railSit | the rail line of `railBody` |
| `wheel`, `throttle` | ribStand, ribSit | `rib.js` `wheel` mesh position and a throttle point beside it |
| `halyard` | bowHoist | the mast foot point at hand height plus the hoist travel `st.fwd` |
| `foot[2]`, `knee[2]`, `hipA` | all | the poser points, unchanged |

Tests assert that each pose's targets are finite and that the hand-to-target error is <= 0.04 m.

**Wave coupling (the sea in the body, R8):** hull roll / pitch rotate the boat group already, so every crew member moves with the boat; additionally the chest counter-rotates `0.35 * roll` and the head `0.5 * (pitch, roll)` so a sailor keeps looking at the horizon; knees flex with `heaveAcc`; on a slam the shoulders drop 3 cm. Scaled by `g` (4) so a keelboat crew sits solid. Under `reducedMotion` these couplings are halved.

**IK (ik.js).** Allocation-free analytic two-bone IK per limb: target = anchor (hand or foot), pole = the anchor's knee point for legs and an outward-back-down direction for elbows; bone lengths from the build, 6 % stretch allowed then clamped; hip->head spine bent in two segments (waist, chest) to the head anchor minus the neck offset, with `vestLean` and the hike arch; head look-at with yaw +-70 degrees and pitch +-35 degrees and 0.25 s smoothing. Update rate: LOD0 every frame, LOD1 30 Hz, LOD2 15 Hz.

**The player's own body (first person).** Today the cockpit camera shows only gloves; vest, arms and head are on layer 1 (chase only). New: the figure's `SkinnedMesh` is on **layer 1**; a second, tiny `SkinnedMesh` (forearms and hands only, 90 triangles) bound to the same skeleton is on **layer 0** for the player so the hands (and a sleeve) are in the cockpit view exactly as today. `view.head` (the eye) is unchanged.

### 8.8 LOD, presets and budgets

The distance is the existing `ctx.dist`; the player's figure ignores distance (always LOD0 at high / med, LOD1 at low).

| preset | LOD0 (full face) | LOD1 | LOD2 | beyond |
|---|---|---|---|---|
| high | <= 30 m | <= 80 m | <= 160 m | boat's own `lod` model (no crew) |
| med | <= 15 m | <= 50 m | <= 120 m | as above (the `lod120` boundary) |
| low | player only (LOD1) | none | none | no crew on AI (the `low` boat model) |

`quality.js` gets `sailors: { lod0: 30, lod1: 80, lod2: 160 }` per preset. **Budgets:** one draw call per drawn figure (two for the player); crew triangles in the main pass <= 45 000 at high and <= 20 000 at med in an 11-boat J/70 fleet (44 figures, mixed LOD); geometry and material shared (7 geometries per build x headgear x hair combination, cached and refcounted, freed on `dispose`). Because the old figure was about 10 meshes, the **draw-call count of crowded scenes goes down**; the existing `M3` "fleet within 25 % of base draw calls" test is one-sided and stays valid.

### 8.9 What does not change

`rig.createBodyPoser`, `railBody`, `trapezePose`, `view.crewOf(i)` (points tests read; `rib.js` returns a fixed point and `opti.js` has its own capsule `sailorG`: both semantic contracts are kept), `info.figures`, `info.crew`, `info.crewGroups`, the class body specs, the hoist / tack / trapeze behaviour, the player's eye point and the cockpit view. `setCrewMood('wet')` is re-implemented through `sailor.setWet`.

---

## 9. Tests

All run headless. Slow suites one at a time.

**Sea (new suite `sea`: `tools/test-sea.js`, node, harness core, both variants via `KOS_WORLD`).**
1. Determinism: the same `(variant, wind, override, x, y)` gives identical numbers twice, after clearing caches, and `KOS.Sea.fingerprint()` is stable (a literal checked into the test); no `Math.random`, no `Date`, no `fetch` in `js/core/sea.js`. The network grep also covers the changed lines in `js/modes/` (diff-based, or the new `KOS.Sea.bind` lines).
2. Fetch shelter ordering, 12 kn, all 16 wind directions, both maps: `Hs(basin) <= Hs(bay race area) <= Hs(Sound centre)`, where the basin is a named point in the `pier` venue (the club basin; the `harbor` venue is the open Kalkbraenderiloebet channel, not a basin) and the bay and Sound points are named venue anchors with fallbacks listed in the test. Only the ordering and the Hs reference table of 2.2 on those named points are asserted by hand-written numbers; any numeric threshold between them (`harbour <= 0.35 * Sound`, `bay in [0.35, 0.85] * Sound`, `F < 600 m`, on BOTH maps) is **produced by R1b's tuning step** from the tuned `EDGE_KM` and written into the test, never guessed in advance. R1b also checks on the legacy map that the club basin really is enclosed by its four breakwaters.
3. Fetch properties: a point on land has `F = 0`; fetch is non-negative, finite, never exceeds `sum(ray length) + edge km`; moving a point upwind along the wind increases `F` monotonically in open water; rotating the wind by one sector changes `F` by a bounded amount (smoothness); a query outside the lattice equals the edge-cell value; the harbour basin bound is the tuned one of item 2.
4. Formula checks: the table of 2.2 (reference Hs / Tp) to 5 %; `Hs` totals equal `4 * sqrt(0.5 * sum A_i^2)` of the produced amplitudes to 2 %; steepness cap holds; swell exposure of the basin <= 0.15 and of the Sound centre >= 0.9; `calm` gives `hs = 0`; `swell: false` gives `swell.hs = 0`; overrides `k`, `shelter 0`, `hsCap`.
4b. Mass gain `g` is computed from the formula `1.05 - 0.5 * clamp((mass - 75) / 1700, 0, 1)` in the test, never from literals.
5. Speed effect bounds (all 9 classes, `Hs` 0..3 m, `lam` 2..60 m, `phi` 0..PI in 1-degree steps, speeds 0..20 m/s): `f in [1 - capLoss, 1 + bMax]`; `gain == 0` whenever `cos phi >= 0` (so `f <= 1` there); `f == 1` when `Hs == 0`; monotone non-increasing in `Hs` at `phi = 0`; `loss(opti) >= loss(hboat)` at equal `Hs`, `phi`; max step per degree of `phi` < 0.01; no NaN.
6. Physics integration: with no sea the **existing `test-core.js` physics tests are byte-identical** (run unchanged); with `{ calm: true }` bound, a 60 s run equals the unbound run to 1e-12 (the factor is exactly 1); with the Sound sea a beating Optimist's settled speed is lower than calm by `7 +- 3 %`, a running 29er at 14 kn is not lower; `boat.seaF`, `boat.seaHs` are set; a RIB at full throttle settles at about `maxKn * f` without oscillating at the plane/hump threshold; the speed never exceeds `cls.maxKn * (spi ? 1.05 : 1) * (1 + bMax)`.
7. Live-data slot: stale (> 3 h) data is ignored; fresh data changes the swell and `k` only when `live: true`; a race override never uses it.
8. `#sea=0` / `enabled = false`: `bind` returns null, `wind.sea` is undefined, `Physics.step` equals the pre-work result (compare with a stored literal path).

**3D (existing suites extended).**
- `view3d` part A: the budget line stays 3.25 MiB unless a step measures that it is exceeded, then 3.5 MiB (the test reports MiB); `waves.js` and `sailors/*` are imported only relatively; no `fetch(` in the new files; the sw / manifest invariants (`gen-precache`).
- `view3d` part B (GL): the JS / shader parity test and the continuity test of 3.4; the water draws at high, med, low with a harbour sea and a storm sea without GL errors; whitecaps appear (a pixel-statistics check on a rendered storm frame: bright-pixel fraction at `white = 1` > 3 x the calm frame).
- `world` (`tools/world-literals.js`): `sea.js` adds numeric constants and venue-id tables, so `world` runs after R1a and R1b.
- `view3dmodes`: `hullPose` for each class on a synthetic wave field: the nine-point plane fit equals the analytic plane on a planar wave (1e-6); an Opti pitches more than an H-boat on the same 12 m wave; no pitch in `hs = 0`; the slam is 0 at rest and > 0 for a bow dropping faster than the threshold; `ride()` unchanged signature (layers still pass); reduced motion halves the angles.
- Sailors, existing tests that read figure internals and must be migrated deliberately in R8 (with a `sailor.palette()` accessor and a `.color`-based material traversal kept working, or rewritten): `tools/test-view3d-modes.js` `wetLook` (l.1399-1410), the orange-material check (l.1842), the material traversal (l.3254), ghost opacity (l.1237), the Optimist `sailorG` / `setCrewMood` test (l.2554-2568), the Halloween eyes test (l.2843); plus a grep of `crewGroups`, `cockpitBody`, `vestColor`, `.vest`, `.parts`.
- Sailors (new in `view3dmodes`, node + real three.js): every class x {AI, player} x {upwind, reach, run} x {hike 0, 0.5, 1} x {tacking, gybing, hoist, trap, capsized} poses without NaN; every bone length within 6 % of rest; hand-to-anchor error <= 0.04 m for the default builds on every class pose; looks deterministic (same seed same look, different seeds differ, profile mapping table); LOD triangle budgets (LOD0 <= 1800, LOD1 <= 600, LOD2 <= 160); one draw call per figure (two for the player); shared geometry cache refcounts to zero after `dispose`; ghosting one boat leaves every other boat's sailors opaque and disposing one boat leaves other boats' sailors drawable (the `userData.sailor` skip in `ghostTree` / `disposeTree`); the material cache stays under about 60 for an 11-boat J/70 fleet; allowed build per class (8.3); `crewOf(i).head` tests of the modes spec still pass unchanged; the wet look is monotone and `setWet(0)` restores the exact palette; ghost opacity; the cockpit camera (layer 0 only) sees hands and not the torso, the chase camera sees the torso.
- Headless-Chrome check (in the style of `tools/tilt-golden.js` and the capture tools, or in the smoke suite) that, for one activity per mode (eight modes), reads `KOS.App.run.inst.scene.wind.sea` after create (modes need a DOM, a canvas and `KOS.App.run`, so this cannot run in Node).
- e2e / visual (new `tools/view3d-sailor-shots.js`, headless Chrome, the `poseOverride` camera of `view3d/index.js`): for **every class** (opti, tera, feva, zest, ilca, 29er, hboat, j70, rib) close-ups at high, written to `docs/superpowers/specs/view3d-shots/`:
  - `r3-<class>-behind.jpg` camera 2.4 m behind the helm and 1.4 m above, looking at the helm's back;
  - `r3-<class>-side.jpg` camera abeam at 3 m, level with the cockpit;
  - plus `r3-opti-tack.jpg`, `r3-feva-tack.jpg` (crossing), `r3-29er-trapeze.jpg`, `r3-hboat-rail.jpg`, `r3-j70-bow.jpg`, `r3-rib-stand-planing.jpg`, `r3-rib-sit.jpg`, `r3-fleet-lod.jpg` (an 11-boat fleet at three distances).
  The shots are for a human, but the tool asserts: not empty / black / blown out (the `view3d-boat-shots.js` rule), the jacket colour of the figure is found in the crop (a colour-histogram check), the crop's silhouette is taller than wide for a standing figure, and the metrics line (draw calls, triangles) is under the budgets.
- e2e / visual (new `tools/view3d-sea-shots.js`): `r3-seas-harbour.jpg`, `r3-seas-bay.jpg`, `r3-seas-sound.jpg`, `r3-seas-storm.jpg` (22 kn, k 1.25), `r3-seas-swell-cross.jpg` (wind sea from 225 degrees, swell from 330), the same pose and camera at high; and `r3-seas-2d-*.png` of the 2D water for harbour / Sound / storm. Assertion: mean wave-height statistics sampled from `Waves.height` over the frame are ordered harbour < bay < Sound < storm, and the rendered luminance variance is ordered too.

**Existing suites guarding what is touched** (named per step below): `core`, `sea`, `world`, `worldsea`, `worldbake`, `racecourse`, `view3d`, `view3dmodes`, `view3dbake`, `perftier`, `precache`, `i18n`, `mobile`, `smoke`, the live suites, `back`, `xmas`.

---

## 10. Golden re-record procedure (one dedicated step, R6)

**What can move** (from the code reading, to be confirmed in step 1 below):

| artefact | steps physics? | expectation |
|---|---|---|
| `tools/fixtures/soslag-streamend-golden.json` | yes (seeded duel, autopilot, `Physics.step`) | changes: boats move 1-4 % differently, every case after the first seconds |
| `tools/fixtures/dock-target-golden.json` | yes (autopilot plays the stages; overlay hash includes the ghost path / boat) | may change (harbour is calm: expect tiny numeric changes, a changed hash) |
| `tools/fixtures/racecourse-golden.json`, `racetrack-golden.json` | no (geometry from polar, scripted boat paths into the tracker) | **must be byte-identical** |
| `tools/fixtures/rib-rope-golden.json` | no (scripted tow, no sim step) | **must be byte-identical** (the hash covers the 2D overlay: slow zone, ropes, extras, mission draw; not the water) |
| `tools/fixtures/school-zone-golden.json`, `nav-rocks-golden.json` | no | **must be byte-identical** |
| `tools/tilt-golden.js` (2D canvas sha1, base vs HEAD) | renders the 2D water | changes by design (R5 water, R6 positions); the baseline is a commit, not a file: **the base worktree is created at the end of R2 (before R5), pinned by sha, and `base.txt` and the capture outputs are saved then** |
| `test-core` AI runs (`ai.js` plans, `env` without sea) | no sea bound | unchanged |

**Procedure (in R6, in this order, never mixed with other changes):**
1. **Baseline proof (done at the end of R2, reused in R5 and R6b).** The baseline is the R2 commit, which contains no 2D water change and no speed effect (a baseline taken after R5 would already contain the R5 water change, so R5's own `#sea=0` acceptance would have nothing to compare against). At the end of R2 run every capture tool to a temp dir (`--out=`) and diff against the committed fixture: all equal (proves the captures are deterministic on this machine). Capture `tilt-golden` as `base.txt` using a worktree at that sha (`git worktree add ../KOSGame-base <sha>`; `--root=`) and record the sha and `base.txt` in the R2 commit message or a note file. R5 and R6b reuse them.
2. **Kill-switch proof.** Implement the speed effect. With `KOS.Sea.enabled = false` / `#sea=0`: rerun every capture, `node tools/test-core.js`, and the `tilt-golden` against `base.txt`: **everything byte-identical**. This proves the change is only the sea.
3. **Re-record.** With the sea on, rerun the captures into a temp dir. Expect exactly the table above: the "must be byte-identical" files still equal (otherwise STOP and find the leak: a mode binding a sea where it should not, or a shared function changed); `soslag-streamend` and `dock-target` differ.
4. **Explain every diff before accepting it.** For `soslag-streamend`: print per case the max positional difference of the output jet and the boats' speed ratio; every case's speed ratio must lie in `[0.80, 1.06]` (the bounds of section 6; a head-on beat in the Sound is lower, a run higher), the direction of the change must match the sign of `cos(phi)` for that boat and heading, and case 0 is checked rather than assumed: with boats at rest `speed = 0` the surf term is 0, but the loss depends on `Hs` and not on speed, so a boat that already has speed at t = 0 will differ. Case 0 is expected equal only if the boats are stationary and `tKn * f` does not change `speed` in the first steps; the step reports whatever it finds and the explanation must cover it. For `dock-target`: the stage target numbers (box, wedge, chevrons, buoy) must be byte-equal (they are geometry), and only the overlay hash may differ and only through the ghost path / boat position; show the max position delta (< 0.5 m after the stage). For `tilt-golden`: for each changed activity, render the frame once with the sea off and once on and show the difference image is confined to the water layers (crest layers, whitecaps) and boat positions; write the explanation list in the commit message.
5. **One commit**: "Goldens re-recorded for the sea state (R6)" containing only the changed fixtures and the numeric explanation (counts, max deltas, bounds met). Never accept a diff that has no explanation.
6. **AI and par times.** Run the autopilot time trial and a club race for opti, ilca, hboat with and without the sea; record median time ratios; apply `refFactor` to `routeTime` only if the median worsens > 3 % (6, last paragraph); re-run the same measurement to show the stars are unchanged.

---

## 11. Risks and mitigations

| risk | mitigation |
|---|---|
| Raster edge and lattice differ per map | per-variant `EDGE_KM`, a 600 m water pad, edge-cell clamp (2.3) |
| Fetch raster misses a thin breakwater | dilated edges + the 24 m max-pooled mask for long rays; a test places probes behind each breakwater and expects `F` small |
| First-use cost (raster + sector) hitches a phone | lazy, built at the 3D attach / first bind off the first frame; sectors time-sliced; physics only warms visited cells; the numbers in 2.3 are a test with a generous bound |
| Shader cost (10 sines + 8 texel fetches per vertex, 1 per fragment) | the vertex count is unchanged (48 k at high); the fetches are per vertex only; med / low unchanged in vertex count; `perftier` and the governor (`gov`) already step the preset down; measured in R3 |
| JS and shader drift | one table, one formula, a GL readback parity test and a continuity test; a SKIP only when the GPU lacks float render targets |
| Surf and loss make races "unfair" across classes | bounded to -20 % / -10 % / +6 %, all classes use the same function; every device and the AI get the same; `liverace` fingerprint test |
| Par times / stars feel harder | measured in R6; `refFactor` if needed |
| Skinned figures and the planar mirror (water reflection) | the mirror pass re-renders the scene: `onBeforeRender` runs there as well; the fallback material cache exists; a shot at high checks the reflection of the sailors |
| Per-object uniforms break shared-program caching | one material per distinct palette (quantised NPC palettes, at most about 60 materials), same program through a constant `customProgramCacheKey`; the uniform array is fixed size 8; an R7 pixel read-back spike proves it |
| `ghostTree` / `disposeTree` act on shared sailor parts | sailor meshes carry `userData.sailor`, both helpers skip them, `sailor.setGhost` / `sailor.dispose` do the work |
| Live race server plausibility checks | at the server-v2 merge check kos-api for lower bounds on race times: the surf boost allows 6 % above polar, and the slow-down shifts leaderboard times by 3-8 % in the Sound, so old personal bests get harder to beat (noted in R9; applying `refFactor` to personal-best comparison is not planned) |
| Per-boat sea queries cost | `waves.ampAt` last-cell memo (3.1) |
| Anchors fixed, figure sizes vary | scale limited to +-12 % and IK tolerance 6 %, test: hand error <= 4 cm |
| Old tests read `crewFigure` internals (`crewGroups`, material colours, `cockpitBody`) | `info.crewGroups` and `info.cockpitBody` stay (groups holding the skinned meshes); `wetLook` moves to `setWet`; the tests that traverse materials are migrated deliberately in R8 (list in section 9) |
| Bundle size | budget raised to 3.5 MB in the step that adds the code; geometry is generated at runtime, not shipped |
| Kids' privacy | no new data; the sailor reads the existing profile locally and never sends it; remote players are drawn from `colors / name / sailNo` only |
| Flicker and photosensitivity | whitecaps are static-density foam modulated by wave height at wave speed (no flashing); reduced motion halves foam and motion |

---

## 12. Open points for the user (not blocking)

1. **HUD wave read-out.** A small "waves 0.4 m" chip is easy but needs DA + EN strings and a place on a crowded HUD; not included. **(designer's call: leave out until asked.)**
2. **GAIN 1.5** makes the Sound at 10 kn about today's look; if it feels too gentle or rough it is one constant.
3. **Surf and loss caps** (20 / 10 / 6 %): the user asked for "gentle"; if a rough day should matter more in the hard-weather chapter, raise `capLoss` there through an override rather than globally.
4. **Sailor hair and faces.** Friendly cartoon features are specified (big eyes, a smile line); if the user prefers faceless figures, drop the part 7 geometry (a one-line change).
5. **Reusing the figure for the coach / dock-hand / SUP rider** (`people` layer) is optional in R8.

(R9 note: none of these five was asked for during the build; every default stands. The 3D bundle is 2.71 MB raw against the 3.25 MB budget, so the 3.5 MB raise was not needed.)

---

## 13. Implementation steps

The ordered steps, with files, data shapes, acceptance and test commands, are in `docs/superpowers/plans/2026-12-08-view3d-seastate-sailors-plan.md`. Order, strictly sequential with one builder (R3, R5, R7, R8 all edit `quality.js` and the two view3d test files; R4 and R8 both edit `rig.js`):

R1a (model, tables, `effect`, `bind`, uniform-fetch `at`) -> R1b (raster, lattice, sectors, exposure, tuning) -> R2 (bind eight modes, overrides, `--sea=0` in the tools, pinned baseline worktree and `base.txt`) -> R3a (waves.js, 10-component shader, parity) -> R3b (lattice textures, sector blend, continuity) -> R3c (foam per preset, spray, shots) -> R4 (boat motion) -> R5 (2D water, audio; runs `liverace` and `livestate`) -> R6a (physics, kill-switch proof, integration tests) -> R6b (golden re-record, explanations, `refFactor` decision; runs `livereconnect`, `liverace`, `smoke`) -> R7 (sailor core, palette spike, anchor contract) -> R8a (dinghy crews, helmHike, crewSide, crossing, test migration) -> R8b (trapeze, railSit, bowHoist, floating, wet) -> R8c (Opti body, RIB driver and seat, first-person layer split) -> R8d (LOD, wave coupling, shots) -> R9.

---

## 14. Status after R9 (2026-12-09)

**Implemented:** sea state core (`js/core/sea.js`), ten-component 3D waves with fetch lattice and whitecaps, boat motion on the wave plane, 2D water and audio, the gentle speed effect in physics (same in 2D and 3D), skinned friendly sailors for every class, the RIB and the Optimist, profile look for the player, LOD and wave coupling. All sea modes bind the sea (rowschool deliberately not).

**Integration fixes in R9.** (1) The sailor was missing from the planar reflection: `Water.js` builds its mirror camera with the default layer mask and the player's body is on layer 1; the mirror camera now copies the camera's layer mask (`[KOS patch]` in `vendor/addons/Water.js`). (2) Foam at the shoreline: checked, whitecaps are gated by the fetch-limited wind sea height, so a harbour berth with the wind blowing off the quay (or from the sheltered quarters) has white = 0 and only a berth open to a long fetch in 22 kn or more shows foam; no code change, a test now pins white = 0 for the sheltered harbour quarters. (3) A figure left behind after a dock stage change: a test now counts the skinned sailors in the scene after a stage change and requires every one to sit under a drawn boat.

**For the server-v2 merge (do not forget).** (a) `kos-api` plausibility checks on race times: the surf boost allows up to 6 % above polar, so a lower bound on race time that assumes polar speed as the ceiling can reject a legal surf run. (b) The slow-down shifts leaderboard times by 3-8 % in the Sound (small boats most), so old personal bests become harder to beat; `KOS.Sea.refFactor` exists but is deliberately not applied to personal-best comparison. Decide at the merge whether old bests keep (they will stand as hard targets) or leaderboards are split by a physics version. (c) `KOS.Sea.setLive` is the Open-Meteo Marine slot: no fetch exists in this branch, the server-v2 weather client calls it.

**Deviations.** None from the sea design in substance. The view3d budget stays 3.25 MB (measured 2.71 MB). Applying `refFactor` to personal bests was not adopted (Appendix B).

---

## Appendix A. Review resolution (2026-12-08)

Verified against the code and applied to this document: B1 (live-race water spy; section 7), B2 (palette material design; 8.5), B3 (`ghostTree` / `disposeTree`; 8.5, R7), rowschool unbound (0, 2.6, 2.10; `rowschool.js` l.396, 413, 544, 858, 908 use `KOS.Wind.steady`; confirmed), no Node `KOS.Activities` test (section 9, headless Chrome), physics re-clamp (`1.05 / 1.0` at physics.js l.327; confirmed), `stepMotor` `e.f` (section 6), mass gains (4), venue ids and thresholds (2.7, 9 item 2), per-variant `EDGE_KM`, raster pad, edge clamp (2.3), `R.boomY` (8.7), MiB budget (0; measured 2 705 338 bytes = 2.58 MiB), poser anchors (8.7), build versus class (8.3), `waves.ampAt` (3.1), guarded fallback bind (2.10), "ghost" meaning (8.5), fragment fetch count (3.2), literal ray table and integer-grid stepping (2.3), bind from shared params (2.9), `--sea=0` in the tools and the pinned baseline (2.1, section 10), soslag case 0 (section 10), tests to migrate (section 9), `world` suite (section 9), grep scope (section 9 item 1), server-v2 plausibility note (section 11, R9), and the re-split into 16 sequential steps (section 13, plan).

## Appendix B. Review points not adopted as proposed

- **"Keep the 30 m crest layer's scale and vary only alpha and speed" versus "update the spy to a tagged layer".** Both were offered; the plan adopts the first (no change to `test-live-race.js` needed) and keeps the tagged-layer spy as the documented alternative. The swell floor is 36 (the review said "36 or more").
- **Raising the view3d budget to 3.5.** Not adopted as a fixed change: the budget stays 3.25 MiB unless a step measures an overrun (the review itself said it is not needed below about +0.6 MiB).
- **Applying `refFactor` to personal-best comparison** ("optional" in the review). Not adopted this round: the effect on old personal bests is documented for the server-v2 merge (R9) instead.
- **`ROW.boomY` (nit).** Accepted as a wording fix only; the spec's `ROW.boomY` mention now says `R.boomY`.
- **Exact-equality claim for soslag case 0.** Not defended as a promise; replaced by "checked, and explained whatever the result" (section 10), because the review's reasoning (loss depends on `Hs`, not speed) is correct and the claim cannot be guaranteed in advance.
- **"The test thresholds are guesses until `EDGE_KM` is tuned".** Adopted in substance: thresholds are produced by R1b's tuning; the 2.2 Hs reference table stays as the hand-written check. Nothing was rejected outright.
