# Sea state and friendly sailors for the 3D view: implementation plan

Date: 2026-12-08. Branch `view-3d`, worktree `C:\Projects\KOSGame-view3d`. Spec: `docs/superpowers/specs/2026-12-08-view3d-seastate-sailors-design.md` (section numbers below refer to it; its Appendix A lists what the review changed). Base specs: `2026-12-06-view3d-design.md`, `2026-12-07-view3d-modes-design.md`.

## Rules for every step

- Headless only (Playwright `chromium.launch({ headless: true, channel: 'chrome' })`; SwiftShader flags break Sky/Water). The game works fully offline and without a server. No new network calls (no `fetch`, `XMLHttpRequest`, `WebSocket`, `sendBeacon`, URL `import()` in new code). No downloaded models, textures or assets: figures and textures are built in code. Never read `~/.config/kosgame/dataforsyningen.token`. Never push or merge to `main`, never tag.
- Kid safety and GDPR: no new personal data; the profile is read locally only; remote boats are drawn from `colors / sailNo` only.
- Every user-visible string needs `KOS.I18n` DA + EN (this work adds none).
- Run suites ONE AT A TIME (`node tools/run-tests.js <suite> ...`). `smoke` takes about 11 min and `liverace` about 22 min: run them in the background with a long timeout and wait. If a slow suite fails once in a way unrelated to the change, rerun once and report it.
- Bash heredocs collapse backslashes: use Write / Edit for regexes and JSON.
- Steps run **strictly in order, one builder at a time** (R3, R5, R7 and R8 all edit `view3d/quality.js`, `tools/test-view3d.js` and `tools/test-view3d-modes.js`; R4 and R8 both edit `view3d/rig.js`). Regenerate `sw.js` and `view3d/manifest.json` with `node tools/gen-precache.js` in every step that adds or removes a file.
- Commit small logical commits on `view-3d`; every message ends with exactly:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_018V3eGUb9BUcD86GgU6dBSv`

## Order

R1a -> R1b -> R2 (ends with the pinned baseline) -> R3a -> R3b -> R3c -> R4 -> R5 -> R6a -> R6b -> R7 -> R8a -> R8b -> R8c -> R8d -> R9.

---

## R1a - Sea core: model, tables, effect, bind, uniform-fetch `at`

**Plan section:** 2.1, 2.2, 2.5, 2.6, 2.7, 2.8, 6 (the pure `effect`).
**Goal:** `js/core/sea.js` with the formulas and API, with fetch fixed at one uniform value (`openF`); nothing consumes it yet.
**Files:** new `js/core/sea.js`; `tools/harness.js` (add `'sea'` to `CORE` after `world`); `index.html` (script after `world.js`); `sw.js` + `view3d/manifest.json` via `node tools/gen-precache.js`; new `tools/test-sea.js`; `tools/run-tests.js` (suite `sea`, header comment); `SPEC.md` (short "Sea state" subsection).
**Data shapes:** `sample { hs, dir, tp, lam, wind {hs, dir, tp, lam, fetch}, swell {hs, dir, tp, lam}, white, steep }`; `KOS.Sea.bind(wind, override?) -> sea | null` (non-enumerable `wind.sea`; null when `!KOS.Sea.enabled`); `sea.at(x, y, out?)` (allocation-free, clamps to the lattice); `sea.setOverride`, `sea.windKey`; `KOS.Sea.effect(cls, sample, heading, speedMs, out?) -> { f, loss, gain }` with `bMax(cls)` and `capLoss` of section 6; `setLive` / `live` slot (object setter only, no fetch); `fingerprint`; `enabled` (default true, `#sea=0` parsed when `location` exists).
**Instructions:**
1. Implement 2.2 literally (the 8-component table, `w_i`, `sig`, `A_i`, swell two components, `white`). No `Math.random`, `Date` or network API.
2. Implement the override (2.6, including `calm`, `swell: false`, seed-varied swell from `U.rng(U.hash('sea:' + seed))`) and the venue swell table (2.7; `harbor` is the open channel, `pier` is the basin).
3. Implement `effect` (section 6). `f` is continuous in phi, Hs, speed; bounds `[1 - capLoss, 1 + bMax]`.
4. Implement the live slot rules (2.8).
**Acceptance:** tests 1 (without fingerprint literal that depends on fetch: add it in R1b), 4, 4b, 5, 7, 8 of spec section 9 pass on `KOS_WORLD=legacy` and `true`; the 2.2 reference table holds to 5 % using the uniform fetch values of the table; `node tools/test-core.js` output identical to before.
**Tests:** `node tools/run-tests.js sea core world precache i18n` and `KOS_WORLD=true node tools/test-sea.js`.

## R1b - Sea core: solid raster, lattice, sectors, exposure, tuning

**Plan section:** 2.3, 2.4, 9 items 2, 3, 1 (fingerprint).
**Files:** `js/core/sea.js`, `tools/test-sea.js`.
**Instructions:**
1. Solid raster of the coast polygon, islands, de-duplicated breakwaters and `kind === 'quay'` piers at 8 m cells over the coast bounding box **padded with 600 m of water**; scanline fill plus one-cell edge dilation; 24 m max-pooled copy for long rays.
2. 40 m lattice over venue bounds + 400 m; solid cell centre has `F = 0`; `at()` clamps outside the lattice to the edge cell; a ray starting outside the raster is open water (length to the raster edge if it re-enters, else 0, plus `EDGE_KM`).
3. 16 sectors x 5 rays (-30, -15, 0, +15, +30 degrees), cos^2-weighted mean. The ray directions are a **literal table** (sin/cos rounded to 1e-9 in the file); the raster is stepped on the integer grid. 8 m steps for 400 m, then 24 m on the pooled mask. Lazy memoisation in a `Float32Array` per (variant, sector), NaN = not computed. `warm(sector, budgetMs)` for time slicing.
4. `EDGE_KM` is a **per-variant** table (starting values in 2.3). Sector blend, swell exposure `E` (3 rays, 5 km cap), `field()` (null until warm), cache invalidation by variant string and `KOS.World.venues` identity.
5. **Tuning step:** tune `EDGE_KM` per variant until the Sound at 10 kn is about 0.5 m, the bay 0.2-0.3, the club basin (a named point in the `pier` venue) about 0.06; check on the legacy map that the basin is enclosed by its 4 breakwaters; check that the `harbor` channel `E` is small enough for the 0.10 m swell default. **This step produces the numeric thresholds** of test 2 (`harbour <= x * Sound`, bay range, basin `F` bound, on both maps) and writes them into `tools/test-sea.js`; the test asserts only ordering plus the 2.2 Hs reference table on named points beyond those tuned numbers. Document the tuned values in the file's comment.
6. Add the `fingerprint` literal.
**Acceptance:** section 9 items 1-3 pass on both maps; ordering holds for all 16 directions; probes behind each breakwater give small `F`; timings of 2.3 hold; `world` suite (including `tools/world-literals.js`) passes.
**Tests:** `node tools/run-tests.js sea core world worldsea worldbake precache i18n`; `KOS_WORLD=true node tools/test-sea.js`.

## R2 - Bind the sea in eight modes, overrides, `--sea=0` in the tools, and the pinned baseline

**Plan section:** 2.6, 2.10, 10 step 1.
**Files:** `js/modes/sail.js`, `race.js`, `school.js`, `nav.js`, `rib.js`, `dock.js`, `halloween.js`, `soslag.js` (one line after `KOS.Wind.create`, plus the `params.sea` rows of 2.6); **not** `rowschool.js` (it has no `KOS.Wind.create`: it uses `KOS.Wind.steady`, stays unbound); `view3d/index.js` (guarded fallback bind, below); `docs/MODE-AUTHORING.md`; `SPEC.md` (activity param `sea`); every `tools/capture-*-golden.js` and `tools/tilt-golden.js` (a `--sea=0` argument appending `#sea=0` to the page URL).
**Instructions:**
1. `KOS.Sea.bind(wind, Object.assign({ venue: P.venue || venue.id, seed: P.seed }, P.sea))` in the eight modes. `race.js` binds from the shared params only with `live: false`.
2. Add the overrides of the 2.6 table (rib.storm, nav Sound lessons, school, sail.heavy, halloween, xmas).
3. `view3d/index.js` must call `KOS.Sea.bind` as a fallback only behind `globalThis.KOS && KOS.Sea && KOS.Sea.enabled`; otherwise old uniform behaviour (node tests use plain `{ base }` winds). No visible change yet.
4. Nothing reads the sea yet: byte-identical behaviour.
5. **Baseline (do it last, in this step):** record the R2 commit sha; run every capture tool with `--out=` to a temp dir and diff against the committed fixtures (all equal); create the base worktree `git worktree add ../KOSGame-base <sha>` and save `tilt-golden` output as `base.txt` (and the capture outputs) outside the repo (e.g. next to the worktree); write the sha and file paths into the R2 commit message. R5 and R6b reuse them.
**Acceptance:** a headless-Chrome check (in the style of `tools/tilt-golden.js`, or added to the smoke suite) iterates one activity per mode (eight modes) and reads `KOS.App.run.inst.scene.wind.sea` after create (not runnable in Node); race seas are not live; rowschool has no sea; existing suites pass unchanged; captures equal committed fixtures.
**Tests:** `node tools/run-tests.js core sea racecourse view3d view3dmodes precache i18n`; then `node tools/run-tests.js smoke` (background, about 11 min).

## R3a - 3D waves: `waves.js`, 10-component shader with uniform fetch, parity

**Plan section:** 3.1, 3.2 (uniform part), 3.4.
**Files:** new `view3d/waves.js`; `view3d/ocean.js` (re-export `Waves`, shader chunk from `seaGLSL`); `view3d/index.js` (l.128 `new Waves(sea)`, l.309 `sea.windKey`, per-frame `update`); `tools/test-view3d.js` (parity test); manifest.
**Data shapes:** `Waves(sea)`, `setSea`, `update(dt)`, `height(x, z, t)` (signature unchanged), `sample(x, z, out)`, `ampAt(x, z, out)` with a last-cell memo; `WAVE_TABLE`, `seaGLSL(N)`, `SEA_UNIFORM_NAMES`; `waveA[10]`, `waveB[10]` as `vec4` (A = dir.x, dir.z, k, a_table; B = omega, phase, system, lam).
**Instructions:** implement `seaAmp(p)` as a pure function matching 2.2; N = 10; the shader reads `params` with ONE uniform fetch value (no lattice yet; the textures come in R3b); keep `fadeK`. Fragment: compute `sig / w_i` once per fragment, not per component. Guard `KOS.Sea` absence (old uniform ocean).
**Acceptance:** GL parity test on 64 points x 3 times within 2e-3 m (or SKIP printed when `EXT_color_buffer_float` is missing, with the node-side `seaAmp` literal-table check still running); all `waves.height` callers unchanged; presets high / med / low render without GL errors.
**Tests:** `node tools/run-tests.js view3d view3dmodes view3dbake precache perftier`.

## R3b - 3D waves: lattice textures, sector blend, continuity

**Plan section:** 3.2, 3.3, 3.4 (continuity).
**Files:** `view3d/waves.js`, `view3d/ocean.js`, `tools/test-view3d.js`.
**Instructions:** `RGBA32F` `DataTexture`s `seaA`, `seaB` from `sea.field()` (NEAREST, four `texelFetch` per texture, bilinear in the shader; JS does the same arithmetic order); sector blend with `seaB` swap while `u` = 0 and `texSubImage` uploads; 1x1 fallback while `field()` is null; time-sliced `sea.warm`; visual smoothing of `windMs`, `k`, `swellHs`, `swellDir`, `u` (4 s growth / 8 s decay); `reducedMotion` halves short components. Decide by measurement whether the fragment does its own 8 fetches or takes a vertex varying.
**Acceptance:** parity holds with the lattice on three wind directions across harbour, bay, Sound; node continuity test: `max |dh| <= 0.01 m` per 0.25 m step along a 3 km line, across a lattice cell and a sector blend; no seams.
**Tests:** `node tools/run-tests.js view3d view3dmodes view3dbake precache perftier worldsea`.

## R3c - 3D waves: foam per preset, spray, sea shots

**Plan section:** 3.5, 3.6.
**Files:** `view3d/ocean.js` (foam), `view3d/quality.js` (`foam: 'noise' | 'plain' | 'tint'` per preset), `view3d/effects.js` (bow spray `+ white * 25`), new `tools/view3d-sea-shots.js` (3D shots; 2D shots arrive in R5), `docs/superpowers/specs/view3d-shots/r3-seas-*.jpg`, `tools/test-view3d.js` (storm pixel test), budget line (MiB; raise to 3.5 only if exceeded).
**Instructions:** foam term at high (noise-broken) and med (plain); low tints; keep reduced-motion halving; shots harbour / bay / Sound / storm / swell-cross at high.
**Acceptance:** shot ordering assertion (mean wave height from `Waves.height` and rendered luminance variance ordered harbour < bay < Sound < storm); bright-pixel fraction at `white = 1` > 3x the calm frame; no GL errors on all presets; `perftier` unchanged.
**Tests:** `node tools/run-tests.js view3d view3dmodes view3dbake precache perftier worldsea`; `node tools/view3d-sea-shots.js`.

## R4 - Boat motion on the waves

**Plan section:** 4.
**Files:** `view3d/rig.js` (`hullPose`), `view3d/layers/common.js` (`ride`), `view3d/layers/vessels.js` and `view3d/boats/vessels.js` (real `hl, hw`), `view3d/effects.js` (spray from `slam`), `tools/test-view3d-modes.js`.
**Instructions:** nine samples through `waves.ampAt`; least-squares plane (heave / pitch / roll); `g = 1.05 - 0.5 * clamp((mass - 75) / 1700, 0, 1)` from `cls.mass`; `tau_heave`, `tau_angle`; `heaveAcc` (low-passed); the slam of section 4 with pitch kick; reduced motion halves the gains; keep every returned field and both signatures.
**Acceptance:** plane fit equals the analytic plane on a planar wave (1e-6); an Opti pitches more than an H-boat on the same 12 m wave (gains from the formula, no literals); no pitch at `hs = 0`; slam 0 at rest; no NaN at `dt` 0.001 and 0.1; existing M2-M4 pose tests unchanged; Opti vs H-boat shots.
**Tests:** `node tools/run-tests.js view3dmodes view3d perftier`; `node tools/view3d-sea-shots.js`.

## R5 - 2D water shows the sea; sea-driven ambient audio

**Plan section:** 7, 3.6 (audio).
**Files:** `js/render/water.js`, `js/render/effects.js`, the modes' `KOS.Audio.ambient({ waves })` calls, `tools/view3d-sea-shots.js` (2D shots), `tools/test-live-race.js` only if a tagged-layer spy is chosen (below).
**Instructions:** read `wind.sea` (absent = today's path untouched, so `#sea=0` is byte-identical). The wind-sea crest layer **keeps tile scale 30** (second layer 64): vary only alpha and drift speed with `hsW` and `Tp`. The swell layer is `m3 = clamp(lamS * 0.9, 36, 90)` (never equal to 30), keeps `water.waveDir` = wind direction. Whitecap layer alpha `clamp(white, 0, 0.6)`, tier >= 2 when `white > 0.25`. Ease 0.6 s.
**Acceptance:** with `--sea=0` / `#sea=0`, `tilt-golden` equals the R2 `base.txt`; with the sea on, changed hashes are explained (difference image confined to the water layers) in the commit message; 2D shots harbour (almost smooth), Sound, storm (whitecaps); `liverace` section 12 (the `30/256` spy, wind-direction check) passes.
**Tests:** `node tools/run-tests.js core mobile perftier view3d view3dmodes livestate`; then in the background `node tools/run-tests.js liverace` (about 22 min); `node tools/tilt-golden.js --sea=0` vs `base.txt`.

## R6a - Speed effect in physics + kill-switch proof + integration tests

**Plan section:** 6, 10 steps 2-3.
**Files:** `js/core/physics.js` (`stepSail`, `stepMotor`), `js/core/sea.js` (`refFactor`), `tools/test-sea.js` (item 6), `tools/test-live-race.js` (fingerprint equality).
**Instructions:** in `stepSail` after `if (boat.maneuverT > 0) tKn *= 0.92;`: `tKn *= e.f` then re-clamp to `cls.maxKn * (spi ? 1.05 : 1) * (1 + bMax)` (line 327 already clamps to `1.05` / `1.0`; do NOT use 1.03 / 1.08). In `stepMotor` compute `e` before forming `target` (`e.f` does not exist there today), `target *= e.f` only for `T > 0`; note full throttle with `target < u` falls into the coast/brake branch. New read-only fields `boat.seaF` (default 1), `boat.seaHs` (default 0).
**Acceptance:** with `KOS.Sea.enabled = false` / `#sea=0`: every capture tool with `--sea=0`, `node tools/test-core.js` and `tilt-golden --sea=0` vs `base.txt` are byte-identical; with `{ calm: true }` a 60 s run equals the unbound run to 1e-12; a beating Opti in the Sound is slower by 7 +- 3 %; a running 29er at 14 kn is not slower; a RIB settles at about `maxKn * f` without oscillation; the "must be byte-identical" fixtures (racecourse, racetrack, rib-rope, school-zone, nav-rocks) are still equal with the sea on; liverace fingerprint equality between two pages.
**Tests:** `node tools/run-tests.js core sea racecourse livestate livefoul liveclient livereconnect liveserver`; capture tools with `--sea=0` and `--out=`.

## R6b - Golden re-record, explanations, par times

**Plan section:** 10 steps 4-6, 6 (par times).
**Files:** `tools/fixtures/soslag-streamend-golden.json`, `tools/fixtures/dock-target-golden.json` (only those, one commit), `js/modes/sail.js` / `race.js` / `nav.js` (`refFactor` only if measured), notes in the commit message.
**Instructions:** rerun the captures with the sea on into a temp dir; the identical set must stay equal (otherwise stop and find the leak). Explain every diff: soslag per case max positional diff and speed ratio in `[0.80, 1.06]`, direction matches `sign(cos phi)`; **case 0 is checked, not assumed equal** (loss depends on `Hs`, not speed). dock-target: stage target numbers byte-equal, only the overlay hash may differ, max position delta < 0.5 m. tilt-golden: sea off vs on difference image confined to the water layers and boat positions. One commit "Goldens re-recorded for the sea state (R6)". Then autopilot time trial and club race for opti, ilca, hboat with and without the sea; apply `refFactor` to par times only if the median worsens more than 3 %, and show the stars unchanged. `refFactor` on personal-best comparison is not part of this round.
**Acceptance:** as in 10 step 4-6; `livereconnect` passes; `liverace` and `smoke` pass.
**Tests:** `node tools/run-tests.js core sea racecourse livestate livefoul liveclient livereconnect liveserver`; then one at a time in the background `node tools/run-tests.js smoke` and `node tools/run-tests.js liverace`.

## R7 - Sailor core: skeleton, lofts, looks, IK, LOD, anchor contract

**Plan section:** 8.1-8.5, 8.7 (anchor contract, IK), 8.8.
**Files:** new `view3d/sailors/index.js, skeleton.js, body.js, looks.js, ik.js, poses.js` (poses: data structure, `helmHike`, `railSit` only); `view3d/boats/kit.js` (`ghostTree` / `disposeTree` skip `userData.sailor`; `crewFigure` stays); `view3d/quality.js` (`sailors` thresholds); `tools/test-view3d-modes.js`; new `tools/view3d-sailor-shots.js`.
**Instructions:**
0. **Spike first:** render three figures with three different palettes in headless Chrome and read the pixels back to prove per-palette colours work with one program. Design (8.5): one `MeshStandardMaterial` per distinct palette, constant `customProgramCacheKey`, palette-keyed refcounted cache; NPC palettes quantised to a small table (cache <= about 60 materials for an 11-boat J/70 fleet). If the spike fails, bake the palette into a per-figure vertex-colour attribute copy.
1. Lofts, skinning (19 bones), five hair styles, three headgear, LOD0-2 geometry; all vertex data from code.
2. `createSailor({ look, quality })` returns `{ group, mesh, handsMesh, setPose(targets, dt), setLod(n), setGhost(on), setWet(k), palette(), dispose() }`. Sailor meshes carry `userData.sailor = true`; `ghostTree` and `disposeTree` in `kit.js` skip them.
3. `looksFor({ cls, index, isPlayer, profile, seed })` pure: accepts `age: ''`, `avatar: null`, a throwing profile source; allowed builds per class (opti, tera: kid / youth; feva, zest, ilca, 29er: youth; hboat, j70, rib: youth / adult).
4. **Anchor contract:** `poseAnchors(b, view, R, out)` allocation-free, with the targets and sources of the table in 8.7 (`tillerEnd`, `jibClew`, `boomHand` using `R.boomY`, `trapGrip` / `trapHook`, `lifeline`, `wheel`, `throttle`, `halyard`).
5. Keep old `crewFigure` untouched.
**Acceptance:** LOD0 <= 1800, LOD1 <= 600, LOD2 <= 160 triangles; IK within 6 % stretch on reachable and unreachable grids; one draw call per figure; looks deterministic; ghosting one boat leaves another boat's sailors opaque and disposing one leaves the other's geometry usable; shared caches refcount to zero; no network, no assets; turntable shot `r3-sailor-builds.jpg`; `view3d` size within budget (MiB).
**Tests:** `node tools/run-tests.js view3dmodes view3d precache`; `node tools/view3d-sailor-shots.js`.

## R8a - Sailors in dinghies: kit crews, helmHike, crewSide, crossing, test migration

**Plan section:** 8.6, 8.7 (`helmHike`, `crewSide`, `crossing`), 8.9.
**Files:** `view3d/boats/kit.js` (`buildDinghy` crews, update), `view3d/sailors/poses.js`, `view3d/index.js` (`opts.sailor = { profile }` from guarded `KOS.Storage.profile()`), `tools/test-view3d-modes.js` (migrate tests that read figure internals: `wetLook` l.1399-1410, orange material l.1842, material traversal l.3254, ghost opacity l.1237, the Halloween eyes test l.2843; grep `crewGroups`, `cockpitBody`, `vestColor`, `.vest`, `.parts`).
**Instructions:** hook the poser output to `sailor.setPose` for feva, zest, tera, ilca; keep `crewOf(i)`, `info.figures`, `info.crew`, `info.crewGroups`; seeded looks for AI / remote (from `colors / sailNo` only); player look from profile; re-implement `setCrewMood('wet')` through `setWet`; keep `sailor.palette()` and `.color`-based traversal working or rewrite the tests deliberately.
**Acceptance:** `crewOf(i).head` tests unchanged; hand error <= 0.04 m; no NaN across class x hike x maneuver grid; migrated tests pass.
**Tests:** `node tools/run-tests.js view3dmodes view3d view3dbake precache perftier`.

## R8b - Trapeze, railSit, bowHoist, floating, wet

**Plan section:** 8.7 (`trapeze`, `railSit`, `bowHoist`, `floating`).
**Files:** `view3d/sailors/poses.js`, `view3d/boats/kit.js`, `view3d/boats/hboat.js` (`wetLook` -> `setWet`), `view3d/boats/feva.js` as needed, tests.
**Instructions:** 29er trapeze (wire grip and hook anchors), hboat / j70 railSit, j70 bow and feva spinnaker hoist, capsized floating pose, wet look monotone with `setWet(0)` restoring the exact palette.
**Acceptance:** shots `r3-29er-trapeze`, `r3-hboat-rail`, `r3-j70-bow`; hand error <= 0.04 m; floating crew above water.
**Tests:** `node tools/run-tests.js view3dmodes view3d view3dbake perftier`; `node tools/view3d-sailor-shots.js`.

## R8c - Opti own body, RIB driver and seat, first-person layer split

**Plan section:** 8.7 (`ribStand`, `ribSit`, first person), 8.9.
**Files:** `view3d/boats/opti.js`, `view3d/boats/rib.js` (driver, `wheel`, bolster seat), `view3d/rig.js` (`createCockpitBody` -> sailor wrapper; layer split: body on layer 1, small hands mesh on layer 0), tests.
**Instructions:** keep both `crewOf` contracts (rib fixed point, opti `sailorG`); `view.head` unchanged; cockpit camera sees hands and not the torso, chase camera sees the torso; RIB stand / sit blend 0.8 s, reverse turns the head.
**Acceptance:** cockpit and chase visibility tests; RIB shots standing planing and sitting; `view.crewOf` tests unchanged.
**Tests:** `node tools/run-tests.js view3dmodes view3d view3dbake perftier precache`.

## R8d - LOD, wave coupling, vessels, shots

**Plan section:** 8.7 (wave coupling), 8.8.
**Files:** `view3d/boats/kit.js`, `view3d/quality.js`, `view3d/boats/vessels.js` (optional `outboardSit`), `tools/view3d-sailor-shots.js`, shots.
**Instructions:** LOD by `ctx.dist` and preset (player ignores distance); chest and head counter-rotation, knee flex from `heaveAcc`, slam shoulder drop, scaled by `g`, halved under `reducedMotion`; shoot all 18 `r3-<class>-behind/side.jpg` plus tack, trapeze, rail, bow, RIB and `r3-fleet-lod.jpg`; asserts (jacket colour in crop, silhouette taller than wide, metrics under budget).
**Acceptance:** crew triangles <= 45 000 (high) / 20 000 (med) in an 11-boat J/70 fleet; draw calls at or below old numbers; all shots exist.
**Tests:** `node tools/run-tests.js view3dmodes view3d view3dbake perftier precache`; then in the background `node tools/run-tests.js smoke`; `node tools/view3d-sailor-shots.js`.

## R9 - Integration, docs, budgets, full run

**Files:** `SPEC.md`, `README.md`, `docs/MODE-AUTHORING.md` (check), the spec status line, `view3d/CREDITS.md` (no new third-party assets; fetch-limited wave relations cited), `tools/view3d-final-shots.js`, manifest / `sw.js`.
**Instructions:** fix integration bugs (sailor in the planar reflection, foam at the shoreline, a figure left after a `dock` stage change); note the open points of spec section 12 for the user; **note for the server-v2 merge:** check kos-api plausibility checks on race times (the surf boost allows 6 % above polar), and that the slow-down shifts leaderboard times 3-8 % in the Sound so old personal bests become harder to beat; grep for no `fetch(` in new code, no downloaded assets (git diff stat), no secrets; verify the hard rules.
**Acceptance:** `node tools/run-tests.js all` passes (background, long timeout; one-off unrelated slow-suite failure rerun once and reported); every shot exists; commits small and each ends with the two required lines; nothing pushed, no tag.
**Tests:** `node tools/run-tests.js all`.
