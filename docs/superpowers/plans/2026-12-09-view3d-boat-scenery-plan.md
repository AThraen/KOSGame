# Boat scenery for the 3D view: implementation plan

Date: 2026-12-09. Branch `view-3d`, worktree `C:\Projects\KOSGame-view3d`. Spec: `docs/superpowers/specs/2026-12-09-view3d-boat-scenery-design.md` (section numbers below refer to it; its Appendix A lists what the review changed). Base specs: `2026-12-06-view3d-design.md`, `2026-12-07-view3d-modes-design.md`, `2026-12-08-view3d-seastate-sailors-design.md`, `2026-12-06-true-scale-harbour-design.md`.

## Rules for every step

- Headless only (Playwright `chromium.launch({ headless: true, channel: 'chrome' })`; SwiftShader flags break Sky/Water). The game works fully offline and without a server. No new network calls (only same-origin lazy loads of class modules). No downloaded models, textures or third-party assets: build everything in code. `C:\Projects\KOSGame-truescale\docs\reference\photos` is a READ-ONLY appearance reference (many are Google imagery): never copy, commit, texture from or trace them. Never read `~/.config/kosgame/dataforsyningen.token`. Never push or merge to `main`, never tag.
- Kid safety and GDPR: no new personal data, no storage, no `KOS.Track`; scenery sailors have no names. Every user-visible string needs `KOS.I18n` DA + EN (this work adds none; `node tools/run-tests.js i18n` stays green).
- No physics or `js/` change: golden recordings stay byte-identical (`git diff <commit before B1a> -- js css` empty). **Never call `KOS.Physics.createBoat` for scenery** (module-global id counter feeds AI seeds); build the `b` object by hand with id `'scn' + n`.
- Run test suites ONE AT A TIME (`node tools/run-tests.js <suites>`; `all` runs every suite). `smoke` ~11 min, `liverace` ~22 min, `view3dmodes` ~15 min: long timeouts or background and wait. If a slow suite fails once in a way unrelated to the change, rerun once and report it.
- Bash heredocs collapse backslashes: use Write / Edit for regexes and JSON.
- Steps run **strictly in order, one builder at a time** (they all edit `view3d/quality.js`, `tools/test-view3d.js` and `tools/test-view3d-modes.js`). The test loader (`test-view3d-modes.js loadEsm`) copies `view3d/*.js`, `boats/`, `sailors/`, `layers/`: new files go flat in `view3d/` or in `view3d/boats/`. Regenerate `sw.js` and `view3d/manifest.json` with `node tools/gen-precache.js` in every step that adds or removes a file. Do not add the pre-existing untracked `docs/superpowers/specs/view3d-shots/judge-s1/`.
- Pure modules (`moorings.js`, `boatpolicy.js`, `boatlife.js`): ESM, no three.js import, no `Math.random` / `Date` / `performance.now` (tests grep for them), allocation-free steady state. Seeded RNG = `mulberry32` + an FNV string hash exported from `moorings.js` (do not import `scenery.js`, which imports three).
- Commit small logical commits on `view-3d`; every message ends with exactly:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`
  `Claude-Session: https://claude.ai/code/session_018V3eGUb9BUcD86GgU6dBSv`

## Order

B1a -> B1b -> B1c -> B2a -> B2b -> B3 -> B4a -> B4b -> B5 -> B6. `liverace` runs only in B4b and B6.

---

## B1a - Moorings: baked slots, seeded placement, static exclusions

**Spec:** 4, 5.1-5.3, 14 tests 1, 2, 5 (moorings part), 6.
**Files:** new `view3d/moorings.js`; edit `tools/bake-view3d.js` (emit `marinaSlots`), regenerated `view3d/data/scenery-true.json`; edit `tools/test-view3d-modes.js` (new block "R4 boat scenery A", `V3D_ONLY_A=1`).
**Instructions:**
1. `deriveSlots(World)` (pure, bake-time): the PCA spine/finger clustering of 5.1 for M1..M5, box slots on M4 and M5 each side (3.5..9 m gap filter), alongside slots on M1..M3 (cap 24), validation by `World.isLand`, `depthAt >= 1.8` and pier-polygon overlap. Export `mulberry32`, `hashStr`.
2. `tools/bake-view3d.js` loads `moorings.js` (dynamic import), runs `deriveSlots` on the true world, writes `marinaSlots` (`[row, hostId, ax, ay, [[s, x, y, gap, depth], ...]]`, about 2 KB) into `scenery-true.json`; `--check` (view3dbake) must fail when it differs from a fresh bake. Run `node tools/bake-view3d.js` once and commit the json.
3. `slotsFromBaked(marinaSlots)` builds `Slot` records; `placeMoorings(slots, preset)` with seeds `hashStr('marina:' + row + ':' + round(s*10))` only (never the venue key or loop index); occupancy 0.82/0.7, kind mix, variant fit (`L <= depth`, `B <= gap - 1.4`), jitter, lateral lie, `rank` as a second independent hash (5.2).
4. `staticExclusions(family, World)`: the dock-family rule of 5.3 (radius `20 m + beam` round each `dockPlan` stage point derived from the jetty face geometry, plus the 40 m corridor, `M5-L` `|s - 61.6| <= 15`, buoy and gate discs). **No copy of `dock.js` maths.** Gate everything on `World.variant === 'true'`.
**Acceptance:** >= 60 box slots, M5-L exactly 19 and equal (within 0.2 m) to `jetties[M5].box.slots`, <= 24 alongside, all slots in water and >= 1.8 m deep, no overlaps; hull rectangles inside their slot rectangles; placement identical for any venue key and call order; baked == fresh derivation; no dock exclusion violated for all 11 plans; each preset's visible set is a subset of `high`'s with `frac` counts within +-3. Print slot counts. `js/`, `css/`, `tools/bake-world.js`, `tools/world-overrides.json` have no diff.
**Tests:** `V3D_ONLY_A=1 node tools/test-view3d-modes.js`, `node tools/run-tests.js view3dbake worldbake core`, `node tools/run-tests.js view3d`.

## B1b - Policy, keep-clear and the runtime hide test

**Spec:** 5.3 (runtime layer), 8.4, 9, 11, 14 tests 3, 4 (policy part), 7.
**Files:** new `view3d/boatpolicy.js`; edit `view3d/quality.js` (the `boats` column of section 11, `PRESETS` shape backward compatible); edit `tools/test-view3d-modes.js`.
**Instructions:** `policyFor(feed, preset)` implementing table 9.1 (families `sail race live school rowschool dock rib nav soslag halloween`; absent = `sail`; `feed.scenery` override merge; rowschool: club afloat and buoy boats off). `collectKeepClear(feed, out)` into a preallocated 96-disc array (9.2). `hideStatics(statics, feed, discs, out)`: pure 2 Hz test that hides any static boat whose footprint overlaps a `feed.boats` footprint (incl. `b.moored`), a keep-clear disc, an anchor disc (`rib.home`, `rib.jettyRoot`, pickups, people, rings) or the player guard (`0.5 L + 0.5 playerL + 2 m`), with +1 m hysteresis.
**Acceptance:** policy booleans equal the table for every family; `live school rowschool nav soslag halloween dock` -> `traffic` false; race discs cover the course box + 250 m; discs contain every mark, line end, pickup, person and the player in fixtures for race, rib, sail rings, nav; hide test behaves on fixtures (moored neighbour, `rib.home`); no allocation in steady state (coarse heap check); `view3d` size and preset tests pass.
**Tests:** `V3D_ONLY_A=1 node tools/test-view3d-modes.js`, `node tools/run-tests.js view3d`.

## B1c - Scenery sailors: pure agent model

**Spec:** 4 (Agent), 10.1-10.4, 12 (conventions), 14 tests 4 (agents), 5 (agents).
**Files:** new `view3d/boatlife.js`; edit `tools/test-view3d-modes.js`.
**Instructions:** `REGIONS` (bay, sound), `createAgent` (hand-built `b`: copy the field list of `physics.js` l.82-91 plus `cls: KOS.Boats.get(id)`, id `'scn' + n`; use `cls.noGo`, not `noGoDeg`), `stepAgent(agent, dt, env)` (waypoint loop, `beat/run/cruise`, tack/gybe, `cls.polar` speed x0.85, pose fields, `KOS.Physics.idealBoom`, look-aheads, stuck -> ghost), CPA avoidance (always astern of the player), hard clear and ghost, `spawnPoint`, `shouldDespawn`, pool helpers, group followers. Wind only from `env.wind.at(x, y, out)`. Load `KOS.Boats`/`KOS.Physics` globals in the test as the node harness does.
**Acceptance:** 600 s simulated per fixture (race, rib, sail rings, nav): never inside a disc (>= 0.9 r), never outside its region, never on land, yields to a scripted player (min distance >= 0.6 x radius at <= 6 m/s); two runs of 1800 steps give identical positions; creating agents leaves the physics id counter unchanged (a `createBoat` before and after gives consecutive ids); `boatlife.js` has no `createBoat`, `Math.random`, `Date`, `performance`.
**Tests:** `V3D_ONLY_A=1 node tools/test-view3d-modes.js`, `node tools/run-tests.js view3d core`.

## B2a - Static models

**Spec:** 7, 14 tests 9, 10 (geometry part).
**Files:** new `view3d/boats/static.js`; edit `tools/test-view3d-modes.js`; regenerate precache.
**Instructions:** builders for `sloop` (4 sizes x 2 cover colours), `motor` (3), `tender`, `opti`, `zest`, `rib`, `hboat`, trolley, rack, fenders, mooring buoy float + pennant. Each variant is ONE merged `BufferGeometry` (hull + fittings) with vertex colours plus a `tintMask` attribute (1 on hull/cabin top) and a shared `onBeforeCompile` patch that mixes `instanceColor` by `tintMask`. Full and far (<= 60 triangles) twins; the far twins can be merged into one geometry. No textures, hull skirt 0.1 m below y = 0.
**Acceptance:** every variant builds; triangles within the table's caps; bounding box within `L x B` +- 6 %; lowest vertex >= -0.45, highest < 16 m; unit normals, no NaN; build/dispose x5 leaves geometry/material counts at baseline.
**Tests:** `V3D_ONLY_A=1 node tools/test-view3d-modes.js`, `node tools/run-tests.js view3d precache`.

## B2b - Marina renderer and wiring

**Spec:** 3, 7 (LOD, instance order), 8.1-8.3, 8.4, 12, 14 test 11 (marina part).
**Files:** new `view3d/boatscenery.js`; edit `view3d/index.js` (create after scenery ready, `update` after `layerHost.update`, `parts.add`, dispose, `opts.boatScenery`, `#v3dboats=0`); edit tests; regenerate precache.
**Instructions:** read `baked.marinaSlots`, place moorings, one `InstancedMesh` per (variant, LOD); **rank is a filter, not a sort key**: per-(variant, LOD) dense index lists rebuilt on cold events (preset change, cluster LOD flip, policy change), `count` set from them, at most 2 clusters per frame; rocking through `layers/common.js ride` with the 8.1 gains, idle sway, tiers by distance; apply `boatpolicy` (static layer + 2 Hz runtime hide) and the player guard; `setPreset` (down only), `setNight`, `stats`, `info`, `dispose` (double dispose safe); crash-safe (try/catch, disable on first throw). Marina variants build lazily one per frame. `agents` stub only. No shadows.
**Acceptance:** at `?world=true` the marina shows boats in boxes (`r4-marina-water`, `r4-marina-aerial` poses saved to a scratch dir); create/dispose x5 leaves `renderer.info.memory` at baseline; first-frame growth <= 8 ms; **measure the real draw calls and triangles at the worst (aerial) pose and record them** (the section 11 caps are starting values; tests use the lower of cap and measured + 15 %); steady-state frame update allocation-free.
**Tests:** `V3D_ONLY_A=1 node tools/test-view3d-modes.js`, `node tools/run-tests.js view3d precache`, then (background) `node tools/run-tests.js view3dmodes`.

## B3 - The club's boats

**Spec:** 6, 13, 14 (club assertions), 15 test updates.
**Files:** edit `view3d/club.js`, `view3d/boatscenery.js`, `tools/test-view3d.js` (l.606-641 dinghy assertions), `tools/test-view3d-modes.js`.
**Instructions:** `addDinghies` builds with `boats/static.js` (mesh names `dinghies-opti`, `dinghies-zest`, `dinghy-trolleys`, `dinghy-racks`, ... , tests updated deliberately; keep `placements` `kind:'dinghy'`/`'trolley'`); two racks of keel-up Optimists; slip boats (2 on the ramp, 1 trolley half in water, 1 afloat); RIBs placed from jetty C berth records C1..C4 (not fixed s values), 3 at `high`; H-boat and Optimist on the two mooring buoys with swing, buoy float + pennant; afloat boats are moorings (rocking, g per 8.1), trolley/rack/ramp boats static. Policy: dock family: slip afloat, RIBs, buoy boats and buoy floats off; rib family: RIBs off; rowschool: afloat and buoy boats off; all pass through the 2 Hz runtime hide test. Jetty A berths stay empty.
**Acceptance:** `r4-dinghy-park`, `r4-slipway`, `r4-club-jetty-ribs` poses look like a club; trolley boats >= 40, pale >= 80 %, preset counts; no club boat in water except slip/jetty/buoy ones; no slot inside a dock exclusion for the dock family.
**Tests:** `V3D_ONLY_A=1 node tools/test-view3d-modes.js`, `node tools/run-tests.js view3d`, then (background) `node tools/run-tests.js view3dmodes`.

## B4a - Agents in 3D (no crews)

**Spec:** 9, 10.4-10.5, 14 tests 12, 13.
**Files:** edit `view3d/boatscenery.js`, `view3d/index.js` (`boatView` takes a private view map keyed by agent; pass camera forward), `view3d/layers/vessels.js` only if needed for a private list; tests.
**Instructions:** wire `boatlife` into the part: 2 Hz keep-clear collection, region activation, spawn (at most one per frame, outside the view cone), despawn, one class preloaded at a time (never the generic model on screen), models through `registry.make` with a plain (crewless) look first, scripted-player test hook; reuse `boatView`/wake creation via the refactor; count `attachNavLights` meshes. Private `vessels` list for motor/fish. No `KOS.Events` emission, no agent reachable from `feed.boats`/`KOS.Boats`.
**Acceptance:** `rowschool school live dock nav soslag halloween` have `info.agents === 0`; no scenery sailor within 250 m of a race line; browser test 12 on `sail.free.opti`, a fleet `race`, `dock.zest.box` (no visible mooring in target/neighbours/corridor), `dock.rib.pontoon`, `rib.rescue`, `rowschool.r10`, `school`, `nav.buoys`, `soslag.duel1`; test 13: `KOS.Boats`, `feed.boats`, `KOS.Track` spy, `KOS.Events` emissions and the sim's `boat.x/y` series are identical with the part on and off over 600 frames, and the physics id counter is unchanged; an agent passes astern of a scripted player at >= 0.6 x radius.
**Tests:** `V3D_ONLY_A=1 node tools/test-view3d-modes.js`, `node tools/run-tests.js view3d`, then (background) `node tools/run-tests.js view3dmodes`.

## B4b - Crews, LOD, wakes, pooling; liverace

**Spec:** 10.1, 10.4, 11 (agent rows), 12.5.
**Files:** edit `view3d/boatscenery.js`, `view3d/index.js`, tests.
**Instructions:** crews via the round-3 `lodFor`/`beyondCrew` against `preset.sailors` (max 3 crewed at `high`, 1 at `med`, 0 at `low`); 15 Hz model updates beyond `lod2`; wakes per preset (4/3/0); population caps (7/3/2), `feed.scenery` override; per-class model pool (cap 2, `disposeTree` over the cap); per-spawn ms cap; `low` keeps only `opti` and `hboat`; disposal returns `cacheStats()` refs to 0.
**Acceptance:** `r4-bay-traffic` and `r4-sound-traffic` show crewed boats sailing with the wind (heel, boom, hiking); spawn cost within the table; create/dispose x5 leaves counts at baseline; draw calls with 3 crewed agents + marina still within the measured cap.
**Tests:** `V3D_ONLY_A=1 node tools/test-view3d-modes.js`, `node tools/run-tests.js view3d`, `node tools/run-tests.js view3dmodes` (background), then `node tools/run-tests.js liverace` (background, ~22 min).

## B5 - Budgets, shots, docs

**Spec:** 11, 14 tests 11, 14, 15, 15 shots.
**Files:** new `tools/view3d-r4-shots.js`; new `docs/superpowers/specs/view3d-shots/r4-*.jpg` (8 shots, `high`; `med` for the first two); edit `tools/test-view3d.js`, `tools/test-view3d-modes.js`, `docs/MODE-AUTHORING.md` (`feed.scenery` paragraph + policy table), `view3d/CREDITS.md` (one line), spec section 17 (measured numbers); regenerate precache.
**Instructions:** measure draw calls, triangles, CPU per frame and spawn ms at each pose and preset; set test caps per section 11 note; look at every shot at full size and fix floating hulls, boats through pontoons, wrong sail side, masts into fairways, crews backwards; re-render.
**Acceptance:** all eight shots present, `r4-race-start-clear` shows no scenery sailor near the line; measured budgets within caps; size cap (`view3d/` <= 3.25 MiB, new code < 160 KB) and tests green.
**Tests:** `node tools/view3d-r4-shots.js`, `node tools/run-tests.js view3d`, `node tools/run-tests.js view3dmodes` (background), `node tools/run-tests.js precache i18n`.

## B6 - Final verification

**Files:** none expected (fixes only, small commits); update spec section 17.
**Instructions:** run the whole matrix once, one suite at a time; confirm `git diff <commit before B1a> -- js css` is empty; confirm size caps; reread the anti-goals of 2.4 against shots and tests. Report slow-suite reruns.
**Acceptance:** every suite green including the golden `--check` paths in `core`.
**Tests:** `node tools/run-tests.js all` (background, long timeout, ~50+ min).
