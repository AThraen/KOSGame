# Plan: 3D view for every sea mode and every boat class

Spec: `docs/superpowers/specs/2026-12-07-view3d-modes-design.md` (reviewed against the code, see its Appendix A). Section numbers below refer to that spec. Base plan and rules: `docs/superpowers/plans/2026-12-06-view3d-plan.md`.

## Rules for every step (preamble)

- Worktree `C:\Projects\KOSGame-view3d`, branch `view-3d`. Never push, merge to main, or tag.
- Headless only: `chromium.launch({headless:true, channel:'chrome'})`; no SwiftShader flags (they break Sky/Water). No visible windows.
- The game works fully offline and without a server. No new network calls except same-origin lazy loads. No `KOS.Track` from 3D.
- Reference photos in `C:\Projects\KOSGame-truescale\docs\reference\photos` are read-only appearance references: never copy, commit, ship, texture from or trace geometry from them. No file under `view3d/` or `tools/` may reference them. Geometry from OSM/true-map data and the game's own numbers; looks from procedural canvas textures. Never read `~/.config/kosgame/dataforsyningen.token`. OSM-derived data keeps ODbL attribution.
- Every user-visible string in `KOS.I18n`, DA and EN (3D strings in the `view3d.*` namespace of `js/ui/view3d.js`).
- After changing shipped files under `css/ js/ assets/ index.html` run `node tools/gen-precache.js` (`--check` must pass); keep `view3d/manifest.json` current.
- Run suites ONE AT A TIME. `smoke` about 11 min, `liverace` about 22 min: long timeouts or background plus wait. A slow suite that fails once in a way unrelated to the change is rerun once and reported.
- Bash heredocs collapse backslashes: use Write/Edit for regex and JSON.
- 2D stays identical (spec 11): extractions are preceded by a separate "capture golden fixture" commit; 3D never writes to the sim.
- Commit small logical commits; each message ends with exactly the two attribution lines the orchestrator gives (Co-Authored-By and Claude-Session).
- Final report of each step: what was done, suites run with results, what was NOT measured (real GPU, phone), deviations.

## Order

M1a -> M1b -> M1c -> M2a -> M2b -> M3 -> M4 -> M5 -> M6 -> M7 -> M8a -> M8b -> M9 -> M10 -> M11 -> M12. After each step the orchestrator runs the step's tests, then a reviewer agent checks the diff against the spec's acceptance criteria, the anti-goals (2.4) and 2D identity (11); at most 3 fix rounds. M1b, M7 and M12 get a second independent review; M2a, M2b, M3, M4 also a screenshot-review of `docs/screenshots/view3d-boats/`.

Slow-suite allocation: `liverace` only in M1b and M12 (the steps that edit `race.js`); `smoke` where a mode file changes; from M5 on every mode step also runs `node tools/smoke.js --no-shots --world=true` (plain smoke never reaches 3D, spec 11.5).

## M1a. Pruning, preload plumbing, layer host
- Spec: 3.2, 3.4, 3.5, 7.1.
- Files: `view3d/index.js`, `view3d/boats/registry.js`, `view3d/ocean.js`, `tools/test-view3d.js` (cap 3.25 MiB only), new `view3d/layers/schema.js`, `view3d/layers/host.js`.
- Do: dispose views of boats not in `f.boats` except `me` (a hidden anchor gets no visible model; camera model falls back to `cam.focus`'s view); read `f.venue` every call (depth tint, isLand); layer host reconciling `f.layers` by `key` with disposal of removed layers and elements, unknown types ignored, dev-only `test` layer; `registry.preload(ids)` (dynamic import), `has()` = loaded, `loaded()`, generic fallback; `create()` does not await.
- Accept: removed boat disposed within one frame (geometry count back to baseline); hidden `me` never pruned or shown; removed layer/element disposed; existing `view3d` suite passes apart from the cap.
- Tests: `node tools/run-tests.js core racecourse view3d perftier i18n precache`.

## M1b. Storage, facade, sail and race migration
- Spec: 3.3, 4, 10.
- Files: `js/ui/view3d.js`, `js/ui/storage.js`, `css/view3d.css`, `js/modes/sail.js`, `js/modes/race.js`, `docs/MODE-AUTHORING.md`, `SPEC.md`.
- Do: `view3dBy`/`view3dCamBy` normalised and synced (legacy boolean seeds sail+race on read, never written on read); `offer(host, activity, family)` stores the family for `attach`; `remember/activate/close/set` all per family (legacy boolean only for sail/race); `eligible()` pure table per family and kind (`sail:{kinds:['free']}`, race, others false, live false) with a static `hasModel`; suspend sequence (CSS hide selector `#screen-play.v3d ~ #game-canvas` only, label from a separate body class, hide overlays, back2d sequence, resume); `view3dReturn2D` hook; every back2d ends with `onResize()` and `render(0)`; `await m.preload(feed.classes)` in `V.set`'s `load().then` before `create`; migrate sail and race to `offer()`, add family/classes, remove the `clsId === 'opti'` clause; cache `layers`/`boats`.
- Accept: sail free and race (Opti) unchanged; button last in `extraButtons`, race G/L/T order unchanged; truth tables for `eligible()` and `view3dBy`; legacy `view3d:true` boots 3D in sail and race only; suspend test feed hides WebGL, shows 2D and hides overlays, resumes without reload.
- Tests: `node tools/run-tests.js core racecourse view3d perftier i18n precache`, then `smoke`, then `liverace`.

## M1c. Cameras, minimap window, suite skeleton
- Spec: 5.1, 12.1.
- Files: `view3d/cameras.js`, `view3d/index.js`, `view3d/minimap.js`, `tools/run-tests.js`, new `tools/test-view3d-modes.js`.
- Do: chase `dist = clamp(6 + 2.3*(L-2.31), 6, 1.8*L+4)`, `height = 2.2 + 0.35*max(0, L-2.31)`; ctx `{me, model, course, phase, focus, frame, force}` (cockpit only when `focus` is the own boat); RIB clamp 1.3; minimap `mapWindow` priority; suite `view3dmodes` part A (and part B skeleton).
- Accept: `test-view3d.js` chase assertions (6 and 2.2) unmodified and green; H-boat 18.9 m; hull share within 30 percent.
- Tests: `node tools/run-tests.js core racecourse view3d view3dmodes perftier i18n precache`.

## M2a. Boat kit, lazy loading, tera, ilca
- Spec: 5.1, 6.1-6.4.
- Files: new `view3d/boats/kit.js`, `tera.js`, `ilca.js`, `classes.json` (registered classes only), `tools/view3d-boat-shots.js`; edit `registry.js`, `rig.js` (`createCockpitBody(group, spec)`), `js/ui/view3d.js` (static `hasModel`), tests.
- Accept: both classes run in sail free and a race in 3D; dims within 3 percent, sail area within 8 percent; eye heights per table; Opti unchanged (head/hand points for 20 random states); a player with only Optis never requests `tera.js`; mast/boom numbers noted as the builder's own in `view3d/CREDITS.md`.
- Tests: core racecourse view3d view3dmodes perftier i18n precache view3dbake, then `smoke`.

## M2b. Zest, Feva
- Spec: 6.2, 6.3. Files: new `zest.js`, `feva.js`; edit `kit.js` (gennaker), `classes.json`, `hasModel`, tests, shots.
- Accept: as M2a plus gennaker only when `b.spinnaker`, collapses with `spiCollapsed`, crew counts equal `KOS.Boats.crew`.
- Tests: core view3d view3dmodes perftier i18n precache view3dbake.

## M3. 29er, H-boat, J/70
- Spec: 6.3. Files: new `skiff29.js`, `hboat.js`, `j70.js`; edit `kit.js`, `rig.js`, `classes.json` (all nine rows == `KOS.Boats.ids`), `hasModel`, `tools/test-view3d.js` l.90 (keep the generic-fallback assertion valid while hboat is lazy), tests, shots.
- Accept: all eight sailing classes in race (11-boat fleets within the draw budget); crews 29er 2, hboat 3, j70 4; trapeze only on `cls.trapeze`; kite kind matches `hasSpinnaker`; `canCapsize:false` never lays down.
- Tests: core view3d view3dmodes perftier i18n precache view3dbake.

## M4. RIB, vessels, people layers
- Spec: 3.2, 6.5. Files: new `boats/rib.js`, `boats/vessels.js`, `layers/vessels.js`, `people.js`, `fixed.js`, `common.js`; edit `effects.js`, `index.js`, `kit.js`, `js/ui/view3d.js` (rib allowed for sail kind `free` only), tests, shots.
- Accept: RIB in sail free-sail in 3D, plane pitch, wide wake, reverse tilt; vessels scale to `L x B`; no leaks over 3 restarts; `moored/water/pose` optional.
- Tests: core view3d view3dmodes perftier i18n precache view3dbake.

## M5. Marks, lines, pickups, zones; sail kinds and school
- Spec: 7.2, 8, 9.1, 9.3. Files: new `layers/marks.js`, `lines.js`, `pickups.js`, `zones.js`, `view3d/lights.js`; edit `marks3d.js`, `hud.js`, `sail.js`, `school.js`, `js/ui/view3d.js` (sail kinds widened, school on), fixture `tools/fixtures/school-zone-golden.json` (own commit first).
- Accept: layer counts equal mode arrays; pickups pop; race visuals unchanged; fixture equality; trace equality (same URL `?world=true`, 3D off vs on) for the listed activities; 2D->3D->2D camera test.
- Tests: core racecourse view3d view3dmodes world perftier i18n precache view3dbake, then `smoke`, then `node tools/smoke.js --no-shots --world=true`.

## M6. Dock
- Spec: 8, 9.4. Files: new `layers/ropes.js`; edit `dock.js` (`offer`, feed, `view3dReturn2D`, `targetZones`, `ropeShape`, `debug.stageTargets`), `view3d.js`, `zones.js`, fixture `dock-target-golden.json` first.
- Accept: 11 activities in 3D with chase; neighbours pruned at the next stage; rope layer follows `S.rope/S.rope2`; berths on decks within 0.6 m; fixture + trace equality; camera round trip.
- Tests: as M5 (smoke, then smoke --world=true).

## M7. RIB mode
- Spec: 8, 9.5. Files: `rib.js` (`offer`, feed, `ropeGeom`), `view3d.js`, `setCrewMood`, `zones.js`, `index.js` (sky `dark/flash`), fixture `rib-rope-golden.json` first.
- Accept: 7 missions run 20 s in 3D; towline per `ropeGeom`; storm flash obeys the photosensitivity rule; fixture + trace equality.
- Tests: as M5.

## M8a. Night preset
- Spec: 7.3. Files: `ocean.js`, `index.js`, `scenery.js`, `boats/*.js` (nav lights), `lights.js`, tests.
- Accept: preset behaviour per quality level; `night()` 0 pixel-identical (calls/triangles equal, mean colour); flash-rate (max 3/s) and reduced-motion test.
- Tests: core view3d view3dmodes perftier i18n precache view3dbake.

## M8b. Fog, ghosts, halloween, Lucia
- Spec: 9.9. Files: new `layers/fog.js`, `ghosts.js`; edit `halloween.js`, `view3d.js`.
- Accept: layer counts equal `S.pumpkins/S.ghosts/S.fog`; lantern follows boat; trace equality; camera round trip.
- Tests: as M5.

## M9. Nav
- Spec: 8, 9.6. Files: `nav.js` (`offer`, feed, `mapWindow`, `night`, `rockPoints`), `view3d.js`, `layers/marks.js`, `zones.js`, new `layers/depth.js`, `ocean.js`, fixture `nav-rocks-golden.json` first.
- Accept: all 8 kinds in 3D; counts equal `S.marks/S.swimmers/S.ferries`; rocks match fixture; night blink per `light`; trace equality.
- Tests: as M5.

## M10. Soslag
- Spec: 8, 9.8. Files: new `layers/jets.js`; `js/core/soslag.js` (`streamEnd`), `soslag.js` (`offer`, feed, `view3dReturn2D`), `hboat.js` (wet), `cameras.js` (duel), `view3d.js`; fixture `soslag-streamend-golden.json` first (temporary `endPoint` export).
- Accept: jets follow `pool.n`; stream end == golden 1e-9; `camUpdate` keeps running so `cam.force` fires; seeded trace identical.
- Tests: as M5.

## M11. Rowschool
- Spec: 4.2, 4.4, 9.7. Files: `rowschool.js` (`offer` chip, feed, `suspend`, phase-dependent `boats`, `view3dReturn2D`), `js/ui/app.js` l.503 (V query matches the chip), `view3d.js`, `css/view3d.css`.
- Accept: ask phase draws no WebGL frame and shows 2D without 3D overlays; explain/sail in 3D; V toggles 3D; vessel lengths equal `n.L`; `validate()` parity; trace equality.
- Tests: as M5.

## M12. Live play and watch, docs, final run
- Spec: 9.10. Files: `race.js` (render wrap, `offer`, watch focus, `view3dReturn2D`), `view3d.js` (live eligibility, no boot-blank in live, live cams cockpit/chase), `cameras.js`, `hud.js`, tests part B, docs.
- Accept: 3D live context equals 2D standings/finish/`controls.rudder`; watcher follows the leader (tv/chase) and leaving 3D restores the fit camera; hidden anchor never modelled; six live suites unchanged; `all` green.
- Tests: `node tools/run-tests.js view3d view3dmodes liveserver livestate livefoul liveclient`, `liverace`, `livereconnect`, `smoke`, `node tools/smoke.js --no-shots --world=true`, `node tools/run-tests.js all`.
