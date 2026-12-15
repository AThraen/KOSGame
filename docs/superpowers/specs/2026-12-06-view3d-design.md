# First-person 3D view (Optimist first)

Date: 2026-12-06. Branch `view-3d` (worktree `C:\Projects\KOSGame-view3d`, branched from `true-scale`).
Status: design reviewed by a builder-check; amendments folded in (section 20 lists them, section 21 the rejected findings). **Status (2026-12-08): implemented, steps S1-S10 complete on this branch; round 2 (harbour fix, quality Q1, KØS club area, 3D in all sea modes M1-M12 incl. live races) done and verified by the full suite (22/22) on view-3d; round 3 (sea state, 3D waves, speed effect, new sailors) added and verified by the full suite (24/24, 2026-12-09)** (deviations in section 22). Builders implemented the STEPS in section 18 (detail in `docs/superpowers/plans/2026-12-06-view3d-plan.md`), in order.

Calls marked **(designer's call)** are decisions I made; the user can overrule them. Everything else is a requirement from the user or the requester (section 2.1).

Inputs studied: the throwaway prototype `C:\Projects\KOSGame-3d` (branch `proto-3d`, `proto/3d/**`, read-only), this worktree (`index.html`, `js/core/*`, `js/modes/race.js`, `sail.js`, `js/ui/app.js`, `input.js`, `ui.js`, `js/render/scene.js`, `sw.js`, `tools/gen-precache.js`, `tools/run-tests.js`, `tools/test-perf-tier.js`, `tools/smoke.js`, `tools/serve.js`, `SPEC.md`, `docs/MODE-AUTHORING.md`), the true-scale spec `2026-12-06-true-scale-harbour-design.md`, and the git-ignored reference photos in `C:\Projects\KOSGame-truescale\docs\reference\photos` (appearance notes only; nothing from them is committed or traced).

---

## 1. Intent and why

The user played the prototype ("prototype looks awesome"): a first-person Optimist in three.js on the real game physics. They want it in the game as an **alternate way to look at the same sailing**, with a corner map and accurate scenery. A kid should be able to tap "3D" while sailing or racing, feel the boat from the cockpit, and tap back to the familiar 2D map at any moment, mid-race, without losing anything.

Why this shape (the prototype's weaknesses become the design's rules):
- The prototype **replicated** the race course and leg tracker (`proto/3d/js/race/sim.js`) because `createRace()` in `js/modes/race.js` is welded to the UI. A replica drifts from the real rules. So: extract the course and the leg tracker into a UI-free module that 2D and 3D both read (section 6). Nothing replicated ships.
- The prototype fitted OSM scenery to the **legacy, 2x too big** map with a similarity transform (scale 1.97, residuals 16-77 m, far worse towards Nordhavn). The true-scale branch gives a 1:1 georeferenced world (`KOS.World.variant === 'true'`, `KOS.World.geo`). Scenery is therefore generated from the same data the physics and the 2D map use, so 2D and 3D always agree.
- The prototype loaded three.js as a page of its own. The game must stay offline-first, light on weak phones and a 2D game first. So three.js is vendored, lazy, runtime-cached, and tier-gated.

## 2. Requirements, goals, non-goals, anti-goals

### 2.1 Requirements (decided by the user / requester)
1. An optional **"3D" toggle** when sailing an Optimist in **free sailing** and in **races** (including single-player races vs AI). 2D is the default and the game works fully without 3D. The player's choice is remembered.
2. **Same simulation underneath.** Physics, wind, AI, marks, rules, scoring unchanged. 3D is only a different renderer + camera + HUD.
3. **No duplicated race logic.** `race.js` is split so course geometry and race state are a UI-free module consumed by both views.
4. Scenery is **generated from the true-scale world data** (coast, moles, jetties A/C/M4, clubhouse and buildings, marina pontoons, landmarks such as Svanemølleværket, Nordhavn, horizon).
5. Cameras: **cockpit** (first person), **chase**, **TV**. Corner **minimap HUD** with next-mark indicator. Essential sailing HUD (speed, wind, heading/sail trim, race position/timer) reusing existing HUD logic.
6. **Controls identical to 2D** (keyboard, touch, tilt), including tiller-key behaviour.
7. three.js **vendored** (no CDN), **lazy-loaded** on first 3D open, **not in the install precache**, runtime-cached by the service worker after first use so it works offline later. Budget about 1-1.5 MB. Players who never open 3D never download it.
8. **Gated by perf tiers.** Weak devices hide the button or get a low preset. Quality presets and an FPS fallback.
9. DA + EN for every string. Kid-safe, **no new network calls, no data collection**.
10. **OSM (ODbL) attribution** visible wherever OSM-derived scenery shows.
11. Tests: headless 3D smoke (`channel:'chrome'`), unit tests for the extracted course module proving 2D is behaviour-identical, precache test updated, perf-tier gating test.
12. Hard project rules: headless only (never a visible window; SwiftShader flags break three.js Sky/Water, so no `--use-gl=swiftshader`-style flags, use `chromium.launch({headless:true, channel:'chrome'})`); works without any server; never push/merge/tag; never commit Google imagery or geometry traced from it; never read or print `~/.config/kosgame/dataforsyningen.token`.

### 2.2 Goals
- One extra renderer that plugs into the existing mode instances, so every mode feature (HUD, input, coaching, rules, penalties, results) keeps working in 3D with zero reimplementation.
- A scene that reads as Svanemøllebugten from the water: the club, the moles, the marina, the three chimneys, Nordhavn, the skyline.
- 60 fps on a mid phone at the medium preset; graceful degradation below that.

### 2.3 Non-goals
- Other boat classes in 3D (the plug-in point exists, only the Optimist ships; section 9). **Superseded by the modes spec (`2026-12-07-view3d-modes-design.md`, M2-M4): all nine classes ship.**
- Live multiplayer races and the big-screen "Kun vært" watch role in 3D **(designer's call: v1 excludes them; the live path adds network timing risk and the host view has no own boat. The feed API does not prevent adding them later)**. **Superseded by modes spec 9.10 (M12): live play and watch are built as render-only 3D, family `live`.**
- Other modes (rowing, RIB, dock, nav, soslag) in 3D. **Superseded by the modes spec (M5-M11): every sea mode is built.**
- Photo-real textures, vegetation detail, HDRI skies, reflections of buildings in water, rain/night rendering (the day sky only; Open-Meteo weather from issue #27 may tint the sky/fog colour only if cheap, otherwise it is ignored).
- A build step. The repo stays plain static files.

### 2.4 Anti-goals (must not happen)
- Anything in the 2D game or its start-up path depending on three.js, on `view3d/`, on a network call, or on the true map.
- A second implementation of marks, legs, rounding, start line, finish, ranking, penalties.
- Players who never tap 3D downloading three.js, or the install precache growing.
- 3D making a weak phone hot or janky (it must back off or return to 2D by itself).
- OSM-derived scenery reaching `main` before the licensing question on the true-scale branch is answered. **This branch stays off main** until then; the baked scenery file carries the ODbL header and `meta.license`, like `world-true.js`.
- Any Google imagery or geometry traced from it in the repo; the reference photos are only read by builders to judge the look.

## 3. Constraints
- Plain JS, classic scripts, `KOS.*` IIFEs for everything that ships in the install. The lazy 3D bundle is **ES modules** (three.js is ESM only) **(designer's call)**.
- ES module `import()` needs http(s). The game itself also runs from `file://` (the smoke and perf tests do). So **3D is unavailable on `file://`**: the button is hidden (`location.protocol` not `http:`/`https:`). The 3D tests serve the repo with `tools/serve.js`.
- three.js r187 (the version the prototype was built on) **(designer's call: keep r187, do not chase newer; any real patches to `Sky.js` found by diffing the prototype against upstream are carried over and marked `[KOS patch]`; see 5.2)**.
- Tiers: `KOS.Perf.level` 0..3 (`js/ui/app.js` ~l.1004-1040; `lowFx` setting caps at 1, `#perf=N` forces in tests).
- i18n: `KOS.I18n.add('da'|'en', {...})` blocks, checked by `tools/check-i18n.js`.
- The no-literals lint and the byte-identical legacy output guard in the `world` suite must keep passing; this work does not touch `world.js` data.
- Kid safety: no accounts, no analytics events specific to 3D beyond the existing `KOS.Track` opt-in plumbing, which **(designer's call)** we do not call from 3D at all.

## 4. Decision: the 3D button on the legacy map (designer's call)

**Hide the 3D button when `KOS.World.variant !== 'true'`.** Do not build scenery from legacy data.

Why: the legacy map is ~2x too big around the basin and the Nordhavn side is invented; the prototype proved that scenery cannot be placed correctly on it with one transform (its own README lists the "known gaps"). Building a legacy scenery path would be a second, permanently wrong pipeline that dies when the true map becomes the default (the true-scale spec's section 4.2 switch). Hiding the button costs nothing today (3D is only reachable on `?world=true` builds, which is where this branch lives anyway) and keeps one scenery pipeline. The gate is one predicate, `KOS.View3D.available()`, tested in plan S5.

## 5. Architecture

### 5.1 The idea: a second renderer behind the mode instance (designer's call)

The mode instances (`sail.js`, `race.js`) already own everything except the pixels: simulation (`simStep`), input (`KOS.Input.attach(host.layer, ...)`), HUD DOM (`KOS.UI.hud(host.layer, ...)`), the flag/standings panel, coach text, sounds and the 2D `KOS.SailScene` that draws on `#game-canvas`. The 3D view does **not** replace the mode. It **mounts next to the 2D canvas** and takes over *drawing only*:

```
 simulation (mode instance: physics, wind, AI, rules, tracker)        unchanged
        |  state, read-only, every frame
        v
 view feed  (inst.view3dFeed(): boats, me, wind, venue, course, state)  new, ~40 lines per mode
        |
   +----+----------------------------+
   |                                 |
 2D: KOS.SailScene.render(alpha)   3D: KOS.View3D.frame(feed, alpha)    one `if` in each mode's render()
 on #game-canvas                   on #view3d-canvas (WebGL)
        \_________________ HUD DOM, input layer, coach, panel: shared, on top of either canvas
```

Consequences: the HUD, panel, penalties card, intro card, coaching, sounds, haptics, results, `ctrl` (all controls) and tilt input are **the same code and DOM in both views**. Switching 2D <-> 3D mid-race is just flipping which canvas is drawn; nothing is torn down.

What the 2D `SailScene` does while 3D is active **(amended, review A12)**: nothing. `SailScene` has no separate update; camera follow, zoom and the effects clock all run inside `scene.render()`, so skipping it freezes them. `scene.render()` is skipped and `#game-canvas` is hidden so there is no double drawing. On switching back, `View3D` snaps the scene's follow target to the player, calls `scene.resize()` once and renders one frame before showing the canvas (the app governor may have changed `Perf.level` meanwhile, and a hidden canvas has `clientWidth` 0) 2D-only canvas decorations (spray, stars, confetti, float text, target arrow, lost arrow, laylines) do not show in 3D; section 11 says what replaces each.

### 5.2 Files (all new unless marked)

Installed with the game (precached, small, classic scripts):

| File | What |
|---|---|
| `js/core/racecourse.js` | **UI-free** `KOS.RaceCourse` (section 6). Node-testable. |
| `js/ui/view3d.js` | `KOS.View3D` facade: `available()`, `enabled()`, `set(on)`, `open(feed)`/`close()`, lazy loader, strings (DA+EN), toggle button, quality memory, FPS governor glue. ~250 lines. Imports nothing. |
| `css/view3d.css` | `#view3d-canvas`, the 3D toggle button, minimap and HUD additions, credit line. Loaded with `media="print" onload` like the mode CSS. |
| `index.html` (edit) | `racecourse.js` after `rules.js`; `view3d.js` after `app.js`; the stylesheet. No three.js reference. |
| `js/modes/race.js`, `js/modes/sail.js` (edit) | Use `KOS.RaceCourse`; add `view3dFeed()`, the render `if`, the 3D button item (section 5.5). |
| `tools/harness.js` (edit) | `racecourse.js` in the `CORE` list so node tests load it. |

Lazy, **not** in the install precache (top-level directory `view3d/`, which `gen-precache.js` does not scan because it scans only `css`, `js`, `assets` **(designer's call: a directory outside the scanned set makes "not precached" structural)**):

| File | What |
|---|---|
| `view3d/vendor/three.module.min.js`, `three.core.min.js` | three.js r187, **minified** builds from `npm pack three@0.187.0`, unmodified (the builder confirms `build/three.module.min.js` imports `./three.core.min.js`; the prototype's vendor files are the UNMINIFIED names, 2.1 MB, so its import paths do not carry over). |
| `view3d/vendor/addons/Sky.js`, `Water.js` | The two addons the prototype uses. Only these two. **(amended, review A15/A16)** The `[KOS patch]` marker the earlier text claimed is NOT present in the prototype's Sky.js: the builder diffs the prototype's Sky.js against `npm pack three@0.187.0` and marks any real differences `[KOS patch]`. Both files have `from 'three'` rewritten to `./three.module.min.js` (also `[KOS patch]`). |
| `view3d/vendor/LICENSE-three.txt` | MIT text. |
| `view3d/index.js` | `export function create(host, feed, opts)`: builds the renderer/scene/cameras/minimap, returns `{frame(alpha), resize(), setCamera(id), setQuality(preset), destroy()}`. |
| `view3d/scenery.js` | World data + baked scenery -> three.js geometry (section 7). |
| `view3d/ocean.js` | Sky + Water + waves (`height(x,y,t)` for hull pose). From the prototype's `ocean.js`, cleaned. |
| `view3d/boats/opti.js`, `boats/generic.js`, `boats/registry.js` | Boat models and the plug-in registry (section 9). |
| `view3d/rig.js` | Hull-on-waves pose, sail state, cockpit body. From the prototype's `race/rig.js`. |
| `view3d/marks3d.js` | Marks, gate, start/finish lines, committee boats. |
| `view3d/cameras.js` | Cockpit / chase / TV / look-around. |
| `view3d/minimap.js` | The corner map (2D canvas, section 11.3). |
| `view3d/quality.js` | Presets and the FPS governor (section 13). |
| `view3d/data/scenery-true.json` | Baked OSM scenery in true game metres, ODbL header in `meta`. Budget 350 KB (the prototype's was 254 KB). |
| `view3d/CREDITS.md` | Licences (three.js MIT, OSM ODbL, nothing else). |
| `view3d/data/roles.json` | Index -> role table for the 24 `breakwaters` (section 20.2). |
| `view3d/manifest.json` | List of every file under `view3d/` (generated by `gen-precache.js`), used to warm the offline cache (section 15, point 5). |

Tools: `tools/bake-view3d.js` (bakes `scenery-true.json` from the OSM cache `tools/data/osm/*.json` that `bake-world.js` already uses, plus `KOS.World.geo` from `js/core/geo.js`; deterministic; `--check` mode like `bake-world.js`), `tools/test-racecourse.js`, `tools/test-view3d.js` (headless smoke), and edits to `tools/test-perf-tier.js`, `tools/gen-precache.js`, `tools/run-tests.js`.

### 5.3 Public APIs

```js
// js/ui/view3d.js  (classic script, always loaded, ~no cost)
KOS.View3D = {
  available(),            // true only if: protocol http(s) && KOS.World.variant==='true' && WebGL2 && Perf.level>=1 && !(navigator.deviceMemory && navigator.deviceMemory <= 2) && not blocked by a failed load this session
  wanted(),               // the remembered choice: Storage.settings().view3d === true
  eligible(host, activity)// boat is 'opti' && (sail with P.kind==='free' || race && !host.live) **(amended, review B7/B8: rings, cleanup, timetrial, school levels get no 3D button in v1; ring and pickup meshes are not built)**
  attach(inst, host),     // called by a mode after it built its instance: adds the toggle, restores the remembered choice
  set(on),                // switch the attached instance's view (loads the bundle the first time)
  active,                 // bool
  frame(alpha),           // called from the mode's render(); false when 3D is not drawing this frame
  detach(),               // called from the mode's destroy()
  quality()               // current preset id: 'high'|'med'|'low'
};

// the feed a mode instance exposes (read-only, no copies, no methods that mutate the sim)
inst.view3dFeed = () => ({
  venue,                  // KOS.World venue
  wind,                   // KOS.Wind instance (dir, speed, at(x,y))
  boats,                  // array of KOS.Physics boats incl. the player's `me`
  me,                     // the player's boat
  course: course || null, // KOS.RaceCourse object (races) or a small free-sail pseudo course (null marks)
  state,                  // the mode's S: { phase:'pre'|'race'|'finish'|..., clock, raceT, place, ... } (read-only)
  assist, clsId, t: env.t,
  marks: [],              // {x,y,kind,label}; races: from course.marks; free sail: [] **(added, review B7)**
  hud: { nextMark(): {x,y,label,leg,kind}|null, place(), raceT() },  // thin getters on the existing mode logic; sail.js has no such structure yet and gets a minimal one
  // NOTE (review A11): `inst` already returns `boat`/`boats` (not `me`); the feed adds `me` as an alias. Ideal boom is `KOS.Physics.idealBoom(cls, awaAbs)` (the `P` in race.js is the params object). Sail state fields `boom/awa/aws` are boat fields maintained by physics.js.
});
```

`KOS.RaceCourse` is in section 6.1. The 3D bundle's `create()` is the only thing that touches three.js.

### 5.4 Lazy loader and mount/unmount inside the screen flow

- **Open**: `View3D.set(true)` -> if the bundle is not loaded, show a small "Loading 3D..." chip (the 2D keeps running) -> `import(url)` where `url = new URL('../../view3d/index.js', document.currentScript.src).href` captured at load time **(amended, review B3: no `<importmap>`; the vendored `Sky.js` and `Water.js` have `from 'three'` rewritten to the relative `./three.module.min.js` as a documented `[KOS patch]`, and a node test asserts there is no bare specifier anywhere under `view3d/**`)** -> `create(host, feed)`. On success: insert `<canvas id="view3d-canvas">` right after `#game-canvas`, hide `#game-canvas`, add class `v3d` on `#screen-play`, persist `view3d:true`.
- **Frame-path containment (amended, review B14)**: `app.js` wraps `inst.update/render` in try/catch -> `crash(e)`. `View3D.frame` therefore wraps the bundle call in its own try/catch; on any exception it closes 3D, falls back to 2D, sets `available()` false for the session and shows the error toast. A three.js exception must never reach the crash screen.
- **Failure** (offline and never cached, blocked, WebGL context creation fails, exceptions in `create`): remove the chip, stay in 2D, show a toast `view3d.err.load` once, set `available()` false for the session, never persist. 2D is unaffected by construction.
- **Close** (user taps 2D, or the FPS governor gives up, or context lost twice): `destroy()` disposes geometries/materials/textures/renderer (`renderer.dispose()`, `forceContextLoss()`), removes the canvas, unhides `#game-canvas`, calls `scene.resize()`.
- **Mode exit** (`inst.destroy()` -> `KOS.View3D.detach()`): same dispose path. The loaded JS stays in memory (no re-download), the GPU resources are freed. Starting a new sail/race with the remembered choice re-creates the view (no flash: 3D comes up while the intro card is showing; the 2D canvas is never drawn first when `wanted()`).
- **Pause / resume** (`KOS.App` pause overlay): the mode already stops calling `render`; the 3D view needs nothing. On `visibilitychange` hidden, `frame` is not called. A `webglcontextlost` handler pauses drawing and calls `preventDefault`; `webglcontextrestored` rebuilds via `create` (designer's call: simplest, rare).
- **Resize / orientation (amended, review B15)**: `race.js` `onResize` calls `scene.resize()` and `sail.js` has its own; both are edited to also call `View3D.resize()`; camera FOV follows aspect (prototype: portrait 88, wide 76, ultrawide 66).
- **Canvas visibility (amended, review B6)**: `css/game.css` drives `#game-canvas` (hidden unless `body.mode-sea[data-screen=play]` or `body.results-over-sea`, blurred/dimmed on results). `#view3d-canvas` gets the same rules in `css/view3d.css`: visibility, `z-index:1`, `touch-action:none`, the results blur, hidden on any screen change, so it never shows over the hub or results.
- **Tilt (Skrå visning)**: that setting is a 2D rendering option. It has no effect in 3D; with 3D active the 2D scene's tilt state is left alone.

### 5.5 The 3D button
- A round button in the HUD strip, label from `view3d.btn.on/off` ("3D" / "2D"), icon from the existing icon set (add a `cube` icon next to the others in `js/ui/ui.js` only if no suitable one exists; otherwise text "3D"). **(amended, review A7/B5)** The button is wired exactly like `ff` and `layl` in race.js (l.599-613): an `extraButtons` entry `{id:'view3d', icon, labelKey:'view3d.btn.aria', key:'V'}` passed to `KOS.Input` (desktop and landscape round buttons; hidden by CSS in portrait) **plus** a `host.menuItems` entry (`{id, icon, labelKey, show, on, run}`) for the portrait play/pause menu (the menu code is `js/ui/app.js` ~l.449-475, portrait only). `race.js` already creates `host.menuItems` (l.613); **`sail.js` has none and must create it** (and an `extraButtons` array; today it has `done` only for `kind:'free'`). Acceptance asserts both the round button and the menu item. The 3D button state (`3D`/`2D` label) updates through `on()`.
- Hotkeys **V** (toggle), **C** (camera, only while in 3D), **M** (map). Existing extra-button keys are G, L and T and `KEYMAP` is A/D/W/S/arrows/Space/E/Enter/F/P/Esc/B/Q/Z/N, so V, C, M are free, but extra-button matching is case-insensitive and window-level: the V key is therefore handled by the extraButton `key` only, and C and M by one `document` keydown listener in `view3d.js` that ignores events whose target is INPUT or TEXTAREA and only acts while 3D is active.
- Visible only if `View3D.available() && View3D.eligible(host, activity)`.
- Decision (designer's call): **only the Optimist** gets the button in v1. Other classes in free sail/race show no button.

### 5.6 Data flow per frame
`App loop -> inst.update(dt)` (sim, unchanged) `-> inst.render(alpha)`. In `render`: `if (!KOS.View3D || !KOS.View3D.frame(alpha)) scene.render(alpha);` (see 5.1 for what happens on switching back) `View3D.frame` calls the bundle's `frame`, which (1) reads `feed()`, (2) interpolates boat poses with `alpha`, (3) poses hulls on waves, sails from physics state, (4) updates camera, (5) updates minimap and 3D-only HUD bits, (6) `renderer.render`. The bundle holds **no simulation state** and never writes to the feed.

## 6. The `race.js` extraction (detailed)

### 6.1 What moves and the new module

`js/modes/race.js` (2208 lines) mixes: (a) course geometry, (b) per-boat leg tracking, (c) ranking, (d) live networking, penalties, fouls, UI. Only (a)-(c) become UI-free. (d) stays in `race.js` and calls the module.

New `js/core/racecourse.js`, `KOS.RaceCourse`:

```js
KOS.RaceCourse = {
  // Pure geometry. Consumes the caller's rng in EXACTLY the order race.js does today.
  build({ P, cls, venue, rand, live, nBoats, wd, targetBeat?, world, routeTime }) -> course,   // routeTime REQUIRED (review A9): race.js passes KOS.SailMode.routeTime (js/modes/sail.js l.916); a node-loaded module has no SailMode and would silently take the 1.5 m/s fallback at race.js l.371 and produce a different B and course geometry
  // Per-boat leg tracker
  tracker(course, hooks) -> { track(b, px, py, ctx), reset(rc), mkRc() , rank(boats, ctx) }
};
// course = {
//   params:{course,laps,windDeg,...}, DSU, L, lineLen, B (beat), O (origin), originFallback,
//   up, right, at(u,r), pin, com, line, nrm, mid, sOf(x,y), bias,
//   marks[], m1, m2, m3, gateM, fpin, fcom,        // same objects/ids/labels/kinds as today
//   seq[],            // [{type:'start'}|{type:'mark',m}|{type:'finish',dir}]
//   FL, sOfF, lpF, finDirFrom, finOk,
//   ptOf, legLen[], remAfter[], legKind(i),
//   roundR, collMarks[], courseFor(f), parkSpot(okSpot),   // AI course points, finished-boat park
//   startRow(i), okSpot(x,y,margin), fits(O),
//   nextMarkIds(b),   // RRS 18.1 helper, reads b.rc.leg
//   info(),           // the object `debug.courseInfo()` returns today (kinds, course, laps, marks, seq)
// }
```

**Moves into `js/core/racecourse.js` (copied verbatim, then parameterised)**: `dsuLay`, `LAY`, `coursePts`, the beat-length fit (`RT`, `t1/t2`, `B`), `okSpot`, `fits`, origin search loop (260 tries, `rand` draws `rr`/`a`), `pin/com/line/nrm/sOf/mid`, mark construction (DSU `tri`/`wl`, non-DSU), `seq`, `FL`/`sOfF`/`lpF`/`finDirFrom`/`finOk`, `ptOf/legLen/remAfter/legKind`, `roundR`, `collMarks`, `courseFor`, `park`, `nextMarkIds`, and the **tracking math** of `track()` (start-line crossing, OCS return test, finish crossing + direction, string-rule winding number for marks and gates, wrong-way detection), and the arithmetic of `rank()`.

**Stays in `race.js`**: everything with a side effect or UI: `startBonus`, `markRounded` (sounds, float text, stars), `finished()` bookkeeping that touches `S`, `LIVE`, `sendFin`, `playerFinished`, penalty turns (`penalize`, `penStep`, `penControls`, `addPen`), fouls, live sync, signals/flags, `hudTick`, HUD/panel/board painting, results, coach tips.

### 6.2 How the tracker keeps side effects out
`tracker.track(b, px, py, ctx)` returns a small **event list** instead of calling sound/UI functions:
`[{type:'started', b}, {type:'ocsBack', b}, {type:'markRounded', b, m}, {type:'wrongSide', b, m}, {type:'finishLine', b, ok}, {type:'wrongFinish', b}, {type:'leg', b, leg}]`.
`ctx` carries what race.js knows and the module must not **(amended, review B2)**: `{phase, raceT, hasAutopilot(b), helmLeg(b), isMe(b), meOnlyHullTest}` where `hasAutopilot` replaces the closure `autopilot`, `phase` is `S.phase`, `raceT` is `env.t`-based, `WATCH`/`LIVE` become `ctx.watch`/`ctx.live` flags, and `S.wrongFinT`/`tip` stay in race.js (handled from the events). `setLeg` stays inside the module and the event order is preserved: gate and `markRounded` branches read `me.rc.leg` AFTER `setLeg`, and `finished(b)` mutates `S.fin`, `rc.place`, `LIVE` and `playerFinished` synchronously, so the tracker must never read state its handlers mutate within the same call (review C3). `rank()` must be called with the SAME `boats` array identity since it reorders `rc.place` in place and LIVE has `b.rc.place` overrides (review C4). AI creation consumes `rand()` after `build()` (race.js l.511-514: sailNo, skill, aggression), so the golden fixture also records the first N `rand()` values after `build()` The `trust the helm` shortcut (`hl.leg > rc.leg`) and the "our boat is back only when the whole hull is on the pre-start side" branch are expressed as ctx callbacks, not copied conditionals. `race.js`'s `track(b,px,py)` becomes: call the tracker, then `for (const e of events) handle(e)` where `handle` runs the exact side effects that used to sit inline (`setLeg`, `startBonus`, `sfx`, `say`, `tip`, `finished`, `markRounded`). Order of effects within one call is preserved (events are emitted in the same order the inline code reached them).

### 6.3 Keeping 2D byte/behaviour-identical (the contract)
1. **RNG order is the contract.** `build()` takes `rand` from the caller and uses it only in the origin search loop; the caller keeps shuffling names with the *same* `rand` afterwards. Same draws, same order, same results.
2. **Golden course fixtures, taken BEFORE the refactor** (plan S1, committed alone) **(amended, review A10)**: `createRace` needs a DOM host, `SailScene`, `KOS.UI` and `KOS.App`, and `debug.courseInfo()` returns no coordinates, so a node script on `tools/harness.js` cannot run it. The capture script is Playwright headless (`chromium.launch({headless:true, channel:'chrome'})`) over `tools/serve.js` (as `test-perf-tier.js` does; `file://` is also fine for 2D), uses `KOS.App.play(id,{force:true})` and reads `inst.debug.marks/pin/com/line/fl/seq/originFallback/...` (the builder lists the real `debug` keys first), for for a grid of params: course `wl|tri`, laps 1..3, fleet 1/5/11, windDeg 0/90/220/310, windKn 4/8/14, targetS 120/160/300, venues `bay`/`sound`, seeds 1..6, live grid vs offline, bias 0/+8/-8, both map variants. Output `tools/fixtures/racecourse-golden.json` (marks with id/kind/label/round/x/y, pin/com/fpin/fcom, `seq`, `kinds`, `B`, `O`, `originFallback`, `roundR`, `lineLen`, plus the first 8 post-build `rand()` values). Committed. This is the "before" truth.
3. **Tracker golden walks**: scripted boat paths (start-line crossing from the right and wrong side, OCS and return, port rounding of each mark, wrong-way rounding, gate rounding via each gate mark, finish crossing right/wrong direction, `any` direction) replayed through the old `debug.walk/crossFinish/setLeg` hooks (browser-only, so also captured via Playwright), including one single call that finishes (leg -> finish -> place) (review C3). Fixture `tools/fixtures/racetrack-golden.json` records `(leg, started, ocs, finT, place)` after each step. Committed with the old results.
4. `tools/test-racecourse.js` (new suite `racecourse`): (a) `build()` equals the fixtures exactly (deep equal on numbers with 1e-9 tolerance, ids and orders exact); (b) tracker walks equal; (c) `rank()` order equals a brute-force recomputation; (d) module loads in node with no `window`/DOM/`document` and `build()` is given `routeTime` by the test as race.js does, and `racecourse.js` contains no reference to `KOS.UI`, `KOS.Audio`, `document`, `host`, `scene` (grep assertion).
5. **Existing suites are the behavioural backstop**: `core`, `world`, `liveserver`, `livestate`, `livefoul`, `liveclient`, `liverace`, `livereconnect`, `smoke` must pass untouched (live races use the same code path; their golden timing would break on any drift). `liverace` was just fixed for the DSU single-player triangle layout; the fixture grid includes it.
6. No changes to `race.js` HUD DOM, CSS class names, i18n keys, `debug.*` hooks (they now delegate to the module and keep their signatures), or the instance's returned shape.

### 6.4 What `sail.js` free sailing needs
Free sail has no race course. `view3dFeed().course` is `null` and `feed.marks` is `[]` **(amended, review B7/B8)**. `sail.js` has no `view3dFeed`, `hud`, `course` or `host.menuItems` structure to copy and `S.course/goals` differ by `P.kind` (`free|rings|cleanup|timetrial`), so v1 offers 3D only for `kind:'free'` and races; rings, cleanup pickups, timetrial marks and school levels are not drawn and get no button **(designer's call)**. `sail.js` needs the feed, a minimal `hud`, the render `if`, an `extraButtons` entry and a `host.menuItems` array.

### 6.5 3D reading the course
`marks3d.js` takes `course.marks`, `course.pin/com/fpin/fcom`, `course.seq` and `course.legKind` directly: buoys (orange/yellow, gate pairs), start/finish lines (drawn as a thin line on the water plus the committee boat and pin buoy), the committee boat model (prototype `marks3d.js`). The next-mark indicator reads `feed.hud.nextMark()` which is `seq[me.rc.leg]` resolved via `course.ptOf`. This is why the prototype's replica can be deleted: it only existed to get these numbers.

## 7. Scenery from the world data

### 7.1 Sources (two layers, both in the true game frame: x east, y south, 1 unit = 1 m; mapping to three.js axes in 7.2)
1. **Authoritative, from `KOS.World` at runtime** (what physics and the 2D map use): `coast` (332 pts), `islands`, `breakwaters` (24: island breakwater, moles, harbour breakwaters), `piers` (100, marina pontoons and jetties), `jetties` A/C/M4 (ids read from data; with `hdg`, `len`, `wid`), `berths` (12), `slip`, `landmarks` (32: clubhouse, building, slipway, beach, powerstation, silo, lighthouse; each with `x,y,w,h,rot,floors`), `lights` (5), `depth` bands, `labels`. The scene reads these through the `KOS.World` API (`KOS.World.global` / `venue`) so a later map edit flows into 3D.
2. **Baked, OSM-derived, offline**: `view3d/data/scenery-true.json` made by `tools/bake-view3d.js`: building footprints with heights (from OSM `height`, else `building:levels * 3.2 m`, else a deterministic footprint-area guess, marked `guess:true`), green areas, tree points (sampled inside parks, capped), the three Svanemølleværket chimneys **(amended, review A5)**: `landmarks.json` holds 5 `man_made=chimney` nodes with heights 52, 40 and 102 (the 102 m one has `min_height:42`); they are not game landmarks. The bake selects the Svanemølleværket stacks by position (within 250 m of the powerstation landmark at (18,541)) and keeps the tallest three; height = OSM `height`, fallback 102 m **(designer's call)**, Nordhavn/Tuborg/Hellerup building mass, a coarse ring of **far skyline** (Middelgrunden turbines, Middelgrundsfort and Flakfortet, Trekroner, Amagerværket/CopenHill as simple extruded silhouettes, from the reference overview notes; positions from OSM nodes, not from photos). Coordinates go through `KOS.World.geo.toGame` / `js/core/geo.js` at **bake time** (the same transverse Mercator the true world uses), so the baked file is already in game metres and needs no runtime fit. Buildings that overlap an authoritative `landmarks` building (clubhouse, powerstation) are dropped from the baked layer to avoid doubles (match by `osm` id, else centroid distance < footprint radius).

Raw material **(amended, review B1)**: `tools/data/osm/` is git-ignored and absent in this worktree. Nine files are needed: `club.json`, `coast.json`, `green.json`, `landmarks.json`, `marine.json` from `C:\Projects\KOSGame-truescale\tools\data\osm\`, and `buildings-ne.json`, `buildings-nw.json`, `buildings-se.json`, `buildings-sw.json` (2.7 MB, ~3300 buildings) from `C:\Projects\KOSGame-3d\proto\3d\scenery\raw\`. The builder copies them into `tools/data/osm/` (`bake-world.js` honours `KOS_OSM_DIR`); bake is deterministic and offline. `view3dbake --check` SKIPs when the files are missing, like `worldbake`. The OSM bbox is s55.700 w12.560 n55.740 e12.640 while the true world box is x -1700..3200, y -2400..1950; the part of the box outside the bbox has no baked buildings and is covered by the horizon ring The world box differs from the spike's (see true-scale spec "OSM cache coverage"): skyline beyond the covered bbox is simply absent; the horizon ring (7.4) fills the gap.

### 7.2 Frame and units
Three.js is y-up. Mapping **(designer's call, same as the prototype so its code ports)**: game `(x, y)` -> three `(x, h, z)` with `X = x`, `Z = y`, `Y = height above sea level`. Because game y is south and three's `+Z` is towards the viewer, heading `h` (radians, 0 = north, clockwise) maps to `rotation.y = -h`. All distances are metres. Water level `Y = 0`; land top `Y = +0.9 m` (quay height; the prototype used 1.0).

### 7.3 Feature -> geometry table

| World feature | 3D geometry | Height / material | Notes |
|---|---|---|---|
| `coast` polygon(s) (land) | Flat land mesh: `ShapeGeometry`, triangulated (earcut is inside three core `ShapeUtils`), **built from `venue.land` / `KOS.World.isLand`, not from the raw `coast` array** **(amended, review A6)**; `coast` is one flat array of 332 points and the world code already closes the chains against the box, so a builder must not re-derive that | top 0.9 m; mid-grey asphalt/gravel colour, slight vertex-colour noise | Land is `venue.land` (already closed against the world box) with `islands` as extra islets. |
| Shoreline edge | Quay wall: vertical strip from -0.6 to +0.9 m along coast; rock revetment (rough dark grey) on the Nordhavn/spit sides, concrete/wood on the marina | `MeshStandardMaterial` flat-shaded | Material chosen per coast segment tag from the baked data (`revetment` default). |
| `islands` (small) | extruded grass/rock islets | 0.9 m | |
| `breakwaters` (24 bare polygons, no id/kind; role from `view3d/data/roles.json`, section 20.2) | Extruded polygon: rock mound (low, rough) for `island`/harbour breakwaters; the **bathing mole is a curved wooden boardwalk** (from the reference notes: wooden deck, backrest rail on the south side, steel ladders, life rings, lamp posts) | rock 1.5 m crest; boardwalk deck 1.0 m, rail 1.0 m above | Boardwalk uses a plank texture drawn on canvas at runtime. Posts every ~12 m as instanced meshes. |
| `jetties` A/C/M4 (`x,y,hdg,len,wid`, ids from `KOS.World.global.jetties`) + `berths` | Wooden jetty decks (long thin boxes, plank texture) on piles (instanced thin cylinders every 3 m) | deck 0.7 m above water | Berth markers: nothing (the dinghies are not modelled at berths in v1). |
| `piers` (100 bare polygons `[[x,y],...]`, no id) | Floating pontoon boxes, 0.35 m above water, merged by **spatial chunk (50 m grid cell of the centroid)**, not by id **(amended, review A3)** | light grey, 0.35 m | Instanced `BoxGeometry`; at medium/low only those within the draw distance. |
| `slip` | Concrete ramp quad sloping from +0.9 to -0.3 m | concrete | Heading from `slip.heading`. |
| `landmarks` `clubhouse` | **KØS clubhouse**: 2 storeys, black horizontal timber cladding, flat roof, wide first-floor window band, roof terrace with glass balustrade and blue parasols, external steel stair on the right (reference notes) | landmark fields: `w` = footprint width, `h` = building HEIGHT (10.9 m), `rot` in degrees, `floors:2`; there is no depth field: depth = from the baked OSM way for the landmark's `osm` id (216625910 for the clubhouse), else `w*0.5` **(amended, review A4)** | Procedural, canvas-drawn cladding texture (dark with horizontal seams), blue terrace parasols as 3 small cones. The two black gable-roof sheds in the dinghy park next to it (smaller one with a KØS sign) are drawn from the baked data if present, else two fixed boxes at the club anchor offsets. |
| `landmarks` `building` | Extruded box with window texture (the prototype's `windowTexture`, canvas) | `h` = building height from landmark; footprint depth as for the clubhouse (OSM way, else `w*0.5`) | Roof flat, slight colour variance by id hash. |
| `landmarks` `powerstation` + the three chimneys | **Svanemølleværket**: the boiler house block + **three chimneys** (tall cylinders with dark/white banding, red aviation light blinking at the top) | chimney height 102 m (or baked, 7.1) | Always drawn (all presets, never culled) because they are the horizon marker for the kids. |
| `landmarks` `silo` | Large grey cylinder block at its true true-world position | `h` from landmark | Only visible from the south end; fine. |
| `landmarks` `lighthouse`, `lights` (5) | Small tower / spar with the real light character (`light: 'Fl W 3s'`, colour W/R/G) animated as an emissive blink + point light off at low preset | tower 6-9 m | Parse the `Fl`/`Iso`/`Oc` text into period and on-time; unknown -> steady. |
| `landmarks` `slipway`, `beach` | Slipway: ramp (see `slip`); beach: sand-coloured land patch (Svanemøllestranden) | | |
| `depth` bands | **Not drawn as geometry.** Used only to tint the water: deeper = darker (a 1-D lookup texture sampled by world xz in the water shader at high/med; flat colour at low) | | Keeps shallow/deep consistent with 2D without an extra mesh. |
| Baked buildings (OSM) | Chunked (500 m grid) merged extrusions, window texture atlas, per-chunk draw-range culling; roofs flat | heights per 7.1; ~3300 buildings, ~250 KB | One `BufferGeometry` per chunk, vertex colours; no per-building objects. |
| Baked green + trees | Green patches (flat, +0.95 m); trees as **instanced** low-poly cones/spheres (cap 1500 high / 600 med / 0 low) | | Park cap by preset. |
| Far skyline / horizon | Fixed ring: Middelgrunden turbines (animated slow blades, instanced, high only), Middelgrundsfort/Flakfortet low shapes, Trekroner, Amagerværket/CopenHill, Hellerup/Tuborg brick towers (reference notes: brick towers seen from the water), Nordhavn skyline | Coarse extrusions with fog fade | Beyond the baked bbox this is the only land. Sea-level horizon: a large dark-blue disc plus Sky's haze (prototype's patched Sky). |
| Nordhavn | Real geometry from the baked OSM layer: Skudehavnen curved breakwaters, the Nordhavn spit, the Østersøvej revetment side. Appearance notes: rock revetment, mooring posts, no-swimming sign (not modelled). | | If the baked bbox misses part, the horizon ring covers it. |
| Hellerup / Tuborg | Baked buildings + Tuborg Havn breakwater from `breakwaters`; brick towers from the baked layer (extruded, brick-tint) | | |
| `labels` | **Not drawn** in 3D (the minimap carries names). | | Avoids floating text clutter. |

### 7.4 Sky, water, light
- Sky: three's `Sky` (patched as in the prototype) + a directional sun at a fixed pleasant angle (azimuth/elevation constant, **(designer's call: no time-of-day in v1)**, a `?sun=az,el` debug param stays), hemisphere fill, fog (`FogExp2`) tuned to the draw distance of the preset.
- Water: preset-dependent (section 13): `Water.js` with reflection at high, a cheap shader (normal map + fresnel + sky colour, no reflection pass) at medium, a flat-shaded plane with moving normal-less colour at low. Wave height function `waves.height(x,z,t)` (sum of 3-4 sines) used by hulls, the camera and wakes at all presets.
- Wake/spray: a short ribbon trail per boat and a few sprites, high/med only (prototype `effects.js`).

### 7.5 Credits and attribution
A one-line credit "© OpenStreetMap contributors" (link text only, no network) is rendered in a corner of the 3D HUD **whenever the baked layer is drawn** (every preset), `pointer-events:none`, readable, in DA and EN (`view3d.credit.osm`). The Credits screen (`app.js` `renderers.credits`, ~l.1639) gets a "3D" entry listing three.js (MIT) and OSM (ODbL) from the `view3d.credits.*` i18n strings (the text of `view3d/CREDITS.md`). **(designer's call, review B17)** The entry is static text registered by the always-loaded `view3d.js`, so it shows even for players who never opened 3D; it is hidden when `View3D.available()` is false. `view3d/data/scenery-true.json` carries `meta.license` and `meta.attribution`. A test asserts the credit element exists and is visible in the 3D smoke.

### 7.6 Legacy/true consistency check
A node test (`world`-style, in `test-view3d.js` part A, no browser) builds the scenery *data layer* (not meshes) for the true variant and asserts: every landmark and every jetty/pier is inside the world box; the clubhouse centroid is within 1 m of `KOS.World.global.landmarks[clubhouse]`; no baked building overlaps water (point-in-coast test, tolerance 3 m) except piers; no baked building centroid is inside the 2D start-area zones (`courseArea`). This is what "3D and 2D always agree" means in test form.

## 8. Simulation, state and the 3D view
Boats come from `feed.boats` (every `KOS.Physics` boat: player, AI, finished-and-parked). Hull pose is *visual*: heave/pitch/roll from `waves.height` (prototype `hullPose`), heel from `b.heel`, sail from `sailState(b)` (physics `boom`, `awa`, `aws`, luff, stall). None of it feeds back. Capsized boats rotate onto their side (`b.capsized`), hidden boats (`b.hidden`) are skipped, ghost boats drawn at 50% opacity at high/med, skipped at low.

## 9. Boat models and the plug-in point for other boat types

> **Superseded by the modes spec (`2026-12-07-view3d-modes-design.md`, sections 5-6 and M2-M4):** all nine classes have a model (`boats/kit.js` shared kit, lazy class files), the registry is loaded on demand (`preload`), and a feed can name its classes (`feed.classes`). The text below describes the S8 Optimist-only state.

- `view3d/boats/registry.js`: `register(classId, { build(THREE, opts) -> BoatView, dims })`, `get(classId)` falls back to `generic`.
- `BoatView = { root: Object3D, update(b, dt, ctx), head: Vector3 (cockpit eye, local), tiller, setHull(color), setSailNo(text), dispose() }`. `ctx = {waves, t, isPlayer, quality}`.
- `opti.js` ports the prototype's procedural Optimist (`js/boat.js`: LOA 2.31 m, beam 1.13 m, sprit rig, sail ~3.3 m2, sailor, daggerboard, rudder), hull colour from `b.colors.hull`, sail number texture from `b.sailNo` drawn to canvas, the player's cockpit body (legs, arms, gloves, vest) per `createCockpitBody`.
- `generic.js`: a parametric hull from `KOS.Boats` class dims (`length`, `beam`, `crew`, `hasSpinnaker`, `keel`) + one mast + one triangular sail. Not shown in v1 (the button is hidden for other classes), but it exists so adding "H-boat in 3D" later is: write `boats/hboat.js`, `register('hboat', ...)`, and add `'hboat'` to `View3D.eligible`'s list. No other file changes. **(designer's call)**
- LOD: AI boats beyond 120 m use a 6-triangle billboard-ish low model at med/low; instanced hull+sail for > 8 boats on low.

## 10. Cameras
Taken from the prototype (`race/main.js` `applyCam`), cycled by `C` / on-screen camera chip (cycle button next to the 3D button when 3D is active):
- **Cockpit** (default): camera at the sailor's eye (`BoatView.head`), near 0.08, follows heading + hull roll damped to ~60 % so it is comfortable (heel visible but not nauseating, **(designer's call: roll gain 0.6, reduce-motion setting => 0.25)**). Drag to look around (yaw +-110 deg, pitch +-35 deg), snaps back after 3 s of no drag (`lookYaw` decay).
- **Chase**: 6 m behind, 2.2 m up, damped yaw, looks at the boat; near 0.35.
- **TV**: fixed vantage that follows the player from the side of the course (picks a point 25 m to windward/side of the player, re-chosen every 20 s to avoid land), near 1.2; during the pre-start also frames the start line.
- Camera height is clamped above `waves.height + 0.9` so it never dips under the sea.
- FOV by aspect (portrait 88 / wide 76 / ultrawide 66).
- Look input: mouse drag on empty layer background and touch drag **only when the touch begins outside `.kc` controls and the tiller/sheet fields** (the same `closest('.kc,...')` test `race.js`'s wheel handler uses); the builder verifies against `input.js` pointer plumbing (l.310-440) that the look handler does not capture pointers the controls own (it listens in the capture-free bubbling phase on `host.layer`, ignores events whose target is inside `.kc`).
- Per-camera preference remembered in `settings.view3dCam` ('cockpit' default).

## 11. HUD

### 11.1 Reuse (nothing re-implemented)
The mode's DOM HUD (`KOS.UI.hud`: wind, speed, timer, place), the race flag/standings panel, penalty card, coach tips, intro card, results, sail aids and the on-screen controls are the **same DOM on top of either canvas**. They need only two CSS tweaks under `#screen-play.v3d`: a translucent backing where the 2D sea used to give contrast, and the target-arrow replacement below.

### 11.2 3D-only additions (small DOM/canvas layer `view3d/hud.js` is folded into `index.js`)
- **Compass / heading ribbon** at the top (north up, wind direction marker, next-mark bearing tick). Heading and AWA come from `me`.
- **Sail trim indicator**: a mini sail with the ideal-trim marker (reuses `KOS.SailAids` data: `me.sheet`, `KOS.Physics.idealBoom(cls, awaAbs)`); only in assists `easy|normal`.
- **Next-mark arrow**: a screen-space arrow at the edge when the mark is off-screen (replaces the 2D `drawTargetArrow`), plus a 3D beacon above the target mark (a tall translucent column, high/med).
- **Laylines**: drawn on the minimap only (`L` toggles `S.laylines` exactly as 2D). In 3D water they are off (designer's call: lines on water are hard to make readable).
- **No-go zone** indicator: wind-wedge in the compass ribbon when the same condition race.js uses for `scene.showNoGo` (l.1723: `assist==='easy' && (Math.abs(me.twa) < cls.noGo + 0.12 || me.inIrons)`) is true; `showNoGo` is a field of the 2D scene, not of `S`.
- Float texts (+ "Mark 1 · 2nd", "Plane!"): `KOS.View3D` offers `fx.text(str, color)` that the mode's `floatText` calls when 3D is active; it shows a brief DOM label near the screen centre. Stars/confetti: skipped (sounds and haptics still fire).
- Countdown and flags: already in the race panel DOM.

### 11.3 Minimap (corner HUD)
`view3d/minimap.js`: a 2D canvas, bottom-left on landscape (bottom-right is the sheet control on phones) and top-left on portrait **(designer's call)**, ~22 % of the short screen side, tap to enlarge to 60 % for 4 s, `M` toggles. Contents, all from existing data: water/land silhouette from `KOS.World` (coast, islands, breakwaters, piers; pre-rendered once into an offscreen canvas for the current view window), course marks and gate, start/finish lines (`course`), player arrow rotated to heading, AI dots coloured by hull, next-mark indicator (highlighted mark + a dotted line to it), wind arrow, optional laylines (`S.laylines`). Rotation: **north-up** (designer's call; head-up confuses on small maps). Window: course bounding box + 20 m (as `cb` in race.js), or 150 m around the player in free sail.

## 12. Input
Identical to 2D by construction: `KOS.Input.attach(host.layer, ...)` is the mode's own and stays attached; keyboard (A/D/arrows steer, W/S sheet), touch layouts (two-thumb layout and the 'tiller' touch layout, `input.js` ~l.134), and tilt steering are untouched. (`T` is the penalty-turn extra button in race.js, not a tiller key; amended, review A8.) The 3D view adds only: `V` (toggle 3D, via extraButton), `C` (camera), `M` (map), look-drag (section 10). Tested: keyboard steering plus the touch tiller give the same `controls.rudder` trace in 2D and 3D for a scripted input.
Tilt devices: `tilt.js`/device orientation feed `KOS.Input` as today. Nothing 3D-specific.

## 13. Quality presets and perf gating

### 13.1 Mapping from `KOS.Perf.level` (designer's call)

| Perf level | 3D preset | Button |
|---|---|---|
| 3 (full) | `high` | shown |
| 2 (phones' guess, no ambient extras) | `med` | shown |
| 1 (lowFx / throttled) | `low` | shown, with a "may be slow on this device" hint on first open |
| 0 (minimal) | none | **hidden** |
| `deviceMemory <= 2`, no WebGL2, `file://`, legacy map | none | **hidden** |

The preset may only go *down* during a session (see 13.3). The governor's tier changes (`Perf.level` stepping down because of heat or slowness) re-map the preset live.

### 13.1b Q1 amendment: own quality choice, GPU probe, closer-to-prototype medium (supersedes the table above for desktops)
User feedback after S10: high water looks great, but a desktop got a lower preset because the 2D `Perf.level` (which steps down and remembers `perfTier`) and the remembered `view3dQ` both capped 3D. Now:

- `js/ui/view3d.js` `plan(env)` (pure): level 0 = no 3D; `lowFx` caps at low; a phone (`Perf.mobile`) starts from at most med and its level mapping; otherwise the cap is high whatever the 2D level. Manual (Settings `view3dQuality` = high/med/low, default `auto`) or forced (`#v3dq=`) is used as-is below that cap. Auto uses a fresh `view3dQ = {preset, at}` (under 14 days), else probes.
- Probe (`quality.js` `createProbe`/`decideProbe`): the first 6 frames are skipped (shader compiles), the next 45 frame intervals decide: the best preset whose scaled median (x1.25) and p90 (x1.8) fit its fps budget, with relative costs high 1 / med 0.6 / low 0.3. Gaps of a second or more (hidden tab) restart it. The Loading chip stays up meanwhile.
- The governor still steps down; a step is only noted (`view3dStep`) and becomes `view3dQ` when a second, separate session steps too (`stepRule`). The below-24-fps floor still returns to 2D. A manual choice is never overwritten.
- Presets: high mirror 1024 px (was 512, the prototype's 1024), med = reflection water with a 256 px mirror at dpr 1.25 (was the no-pass shader), low unchanged. high also gets the prototype's normal map (`vendor/waternormals.jpg`, MIT), the sky PMREM as environment light with gentler direct light, and the sun shadow box (the `shadows: 1024` column was never rendered before).

### 13.2 Preset table

| Setting | high | med | low |
|---|---|---|---|
| Pixel ratio cap | min(dpr, 2) | min(dpr, 1.5) | 1.0 |
| Water | `Water.js` with reflection (render target 0.5x), normal-map, depth tint | shader water, no reflection pass | flat-shaded plane, animated colour only |
| Shadows | one directional shadow map 1024, 80 m box around the player, boats and rig cast | off | off |
| Draw distance (camera far) | 12000 m (fog hides the far end) | 6000 m | 2500 m |
| Buildings | all chunks within 4 km, chimneys always | within 2.5 km, chimneys always | within 1 km, chimneys always, simple box LOD |
| Trees | 1500 instances | 600 | 0 |
| Far skyline ring + turbines blades | yes, animated | yes, static | ring only |
| Wake/spray | ribbon + sprites | ribbon | none |
| AI boat detail | full | full within 120 m, low model beyond | low model, max 6 drawn |
| Antialias | MSAA 4x if the device supports it | off | off |
| Target frame budget | 60 fps | 45-60 fps | 30 fps |

### 13.3 FPS fallback (`view3d/quality.js`)
Rolling mean of `frame` times over 2 s. If the mean is above the preset's budget by 25 % for 3 s: step the preset down one level and flash a small toast `view3d.q.lowered`; wait 5 s before judging again; remember the lowered level in `Storage` (its own key `view3dQ`, per device, see 13.4) so the next session starts there. If `low` is also below 24 fps for 4 s: auto-return to 2D with the toast `view3d.q.back2d`, set `view3dQ = 'off'`, and hide the button for this session (the player can force it from Settings: a "3D view" switch, default on). A hidden tab / paused game resets the window. Also: `KOS.Perf` heat logic (phones, `html[data-mobile]`) already lowers tier on long play; the preset follows.
**One governor in 3D (amended, review A14/C6):** `KOS.Perf` `govern(dt, work)` (app.js ~l.1051) counts the render cost, so 3D frames would feed the app governor and `Perf.level` could drop to 0 while 3D is open, with two governors fighting. Decision **(designer's call)**: while 3D is active, `quality.js` owns frame-cost control; the app governor still runs, but a `Perf.level` drop is mapped to a preset step down, and a drop to 0 triggers the auto-return to 2D with the `view3d.q.back2d` toast. The 3D draw is excluded from the `work` measurement passed to `govern()` where the loop allows it (the builder reads app.js ~l.1105-1119 and picks the least invasive hook).
Rendering is driven by the game's own loop (`render(alpha)`), which is already capped to ~60 fps on phones by the existing heat limiter, so 3D adds no extra rAF loop (the perf test counts rAF loops: must still be 1).

### 13.4 Settings (small)
`Storage.settings()` gains `view3d` (bool, the remembered choice, default false) and `view3dCam`. `view3dQ` is **not** in the settings blob **(amended, review B16)**: device sync (#35) may sync settings, and the quality is per device, so it lives under its own `Storage.get/set` key like `perfTier`. A Settings switch "3D view available" (default on) lets a parent turn the 3D button off entirely. Default storage keys follow `storage.js` conventions.

## 14. Strings (DA + EN) — `js/ui/view3d.js` registers all of them with `KOS.I18n.add`

| Key | DA | EN |
|---|---|---|
| `view3d.btn.on` | 3D | 3D |
| `view3d.btn.off` | 2D | 2D |
| `view3d.btn.aria` | Skift mellem 2D og 3D | Switch between 2D and 3D |
| `view3d.loading` | Henter 3D... | Loading 3D... |
| `view3d.err.load` | 3D kunne ikke hentes. Prøv igen, når du har net. | Could not load 3D. Try again when you are online. |
| `view3d.err.unsupported` | Din enhed kan ikke vise 3D. | Your device can not show 3D. |
| `view3d.hint.slow` | 3D kan være langsomt på denne enhed. | 3D may be slow on this device. |
| `view3d.cam.cockpit` / `.chase` / `.tv` | Cockpit / Følg båden / TV | Cockpit / Chase / TV |
| `view3d.cam.aria` | Skift kamera | Change camera |
| `view3d.map.aria` | Kort | Map |
| `view3d.map.next` | Næste mærke | Next mark |
| `view3d.q.lowered` | Billedkvalitet sænket for at holde farten oppe. | Picture quality lowered to keep it smooth. |
| `view3d.q.back2d` | Tilbage til 2D, 3D var for tungt. | Back to 2D, 3D was too heavy. |
| `view3d.credit.osm` | © OpenStreetMap-bidragydere | © OpenStreetMap contributors |
| `view3d.settings.label` | 3D-visning | 3D view |
| `view3d.settings.sub` | Vis 3D-knappen når du sejler Optimist. | Show the 3D button when you sail an Optimist. |
| `view3d.credits.title` | 3D-visning | 3D view |
| `view3d.credits.body` | Tegnet med three.js (MIT). Kort og bygninger: © OpenStreetMap-bidragydere (ODbL). | Drawn with three.js (MIT). Map and buildings: © OpenStreetMap contributors (ODbL). |
| `view3d.compass.n` | N | N |
| `view3d.fx.*` | none (reuses `race.fx.*`, `sail.fx.*`) | |

`tools/check-i18n.js` must pass; the loader holds all of them so the error strings exist before the bundle does.

## 15. Service worker and caching strategy

Current `sw.js`: precache list + versioned cache `kos-sejl-<VERSION>`, cache-first, same-origin misses are runtime-cached **into the same versioned cache** (which `activate` deletes on every new version). Using that for three.js would re-download ~1 MB at every app update. So (designer's call):

0. **(amended, review C1: deploy)** `.github/workflows/pages.yml` l.75 does `cp -r index.html sw.js manifest.webmanifest css js assets _site/` and only those are published, so `view3d/` would 404 in production. Add `view3d` to that `cp` (the rsync of `_site/` then carries it) and add a CI step/test asserting `_site/view3d` exists. `gen-precache.js` still skips it. Because of ODbL (D2) the deploy `cp` of `view3d/data/scenery-true.json` must stay off `main` until the licence is decided: `test-view3d.js` asserts `meta.license` and `meta.attribution` are present, and the final report says so (same constraint and header pattern as `js/core/world-true.js`).
1. `gen-precache.js` is **not** taught to scan `view3d/` (it scans `css`, `js`, `assets` only). Assertions live in `tools/test-view3d.js` part A **(amended, review B13; the `precache` suite is only `gen-precache.js --check`)**: no path starting with `view3d/` is in `PRECACHE`, and `js/ui/view3d.js`, `js/core/racecourse.js`, `css/view3d.css` **are**. The precache size grows by only those small files (< 20 KB).
2. New cache `kos-view3d-<V3>` where `V3` = a 12-char hash of every file under `view3d/` computed by `gen-precache.js` and written into `sw.js` as `const V3 = '...'` inside the generated block (so a changed 3D file gives a new cache; unchanged 3D files survive game-only updates because the cache name is stable). `--check` compares V3 too. A 3D-only change changes the `sw.js` bytes (the browser installs a new SW) but not `VERSION`, so there is no "new version" toast; this is acceptable and stated here (review C2).
3. `fetch` handler: this branch comes BEFORE the generic runtime-cache branch (otherwise misses are copied into `kos-sejl-VERSION` and deleted at every update). For same-origin GETs whose `url.pathname` contains `/view3d/` (works on a GH Pages subpath): cache-first from `kos-view3d-<V3>`, else network, then `put` into that cache. Works offline after the first open. Everything else is untouched.
4. `activate` deletes old `kos-sejl-*` (as now) **and** old `kos-view3d-*` whose name differs from the current.
5. The loader never preloads or `link rel=prefetch`es the bundle at install or start-up. **(amended, review B4: offline completeness)** The SW caches only what was fetched, and preset-dependent paths (high-preset water reflection, turbines, shadows, textures) may not be exercised on the first open (e.g. first open at `low`, later `#perf=3`). So `view3d/manifest.json` lists every file under `view3d/` (generated by `gen-precache.js`), and on the first successful `View3D.set(true)` the loader posts a message to the SW, which fetches the whole list into the `kos-view3d-*` cache. Still lazy (never at install) and no change for players who never tap 3D. An optional "Download 3D for offline" button is a non-goal.
6. `?query` cache-busting params are ignored (`ignoreSearch:true`, as today).
7. The service-worker test (an http check in `test-view3d.js`): open 3D once online at `#perf=1`, wait for the warm-up message to finish, then `context.setOffline(true)`, reload, open 3D again, reload at `#perf=3` while offline and assert it still draws. Also: a never-opened profile has no `kos-view3d-*` cache.

Footprint: raw three.js minified (`three.core.min.js` + `three.module.min.js`) + Sky + Water + our modules + `scenery-true.json`. **Target <= 1.5 MB raw on disk, ~400 KB over the wire gzipped** (the prototype's unminified vendor dir was 2.1 MB). Plan S4 measures and the test `view3d size` fails above 1.6 MB (designer's call: tolerance 6 % over the stated budget so a three.js patch does not break the build; anything beyond that needs the user's say).

## 16. Testing strategy (overview; per step in section 18 and the plan)
- `racecourse` suite (node): golden fixtures, tracker walks, no-UI grep. New entry in `tools/run-tests.js` (`racecourse: tools/test-racecourse.js`).
- `view3d` suite: part A node (scenery data layer, i18n key parity, gating predicate, no-three-import in install files, size budget); part B headless Chrome over `tools/serve.js`, `chromium.launch({headless:true, channel:'chrome'})`, **no SwiftShader flags**: boots `?world=true`, starts `sail.free.opti`, taps 3D, asserts the canvas exists, renders >= 30 non-blank frames (**amended, review B11:** the renderer is created with `preserveDrawingBuffer:true` only when `?v3dtest=1`/test hook is set, or the test reads pixels synchronously right after `frame()`; variance of a `readPixels` sample, not all one colour). 3D tests force `#perf=N` so the app governor does not move the level under SwiftShader (review B12), and never copy the `--enable-gpu-rasterization --ignore-gpu-blocklist` flags of `tools/perf.js` (review D5), the credit is visible, no `console.error`/`pageerror`/failed request; then starts a short race vs AI (`race` activity, `inst.setAutopilot(true)`, `inst.skipIntro()`, `debug.jump`), sails to a mark with the minimap drawing, toggles back to 2D, asserts the 2D canvas draws again, and the sim state (`me.rc.leg`, `S.raceT`) never stopped advancing across the toggles. Offline re-open is the last case.
- `perftier` suite (extended): gating test (plan S5). **(review B12)** `test-perf-tier.js` runs from `file://` where the button is hidden, so the new cases use an http variant of `open()` over `tools/serve.js`.
- `precache` suite (extended): section 15.
- `smoke`, `core`, `world`, `i18n`, `liverace` etc. unchanged and must still pass. `hubimg`/`worldbake` unaffected.
- No perf numbers from SwiftShader are trusted. The report of each builder includes a note of what was *not* measured on a real GPU.

## 17. Risks and mitigations
| Risk | Mitigation |
|---|---|
| Refactor drifts 2D behaviour (race rules) | Golden fixtures captured **before** touching race.js; RNG-order rule; live suites as backstop; step 1 lands alone. |
| Weak phones overheat | Tier gate, presets, FPS governor, auto-return to 2D, button hidden at tier 0. |
| three.js size / offline | Minified vendor, only Sky+Water, separate stable cache, size test. |
| Baked data not covering the true world box (OSM cache bbox) | Horizon ring; `meta.coverage` assertion; documented gap. |
| ODbL on main | Branch stays off main; license header; credit visible; flagged in the final report. |
| Water.js reflection cost / SwiftShader | Medium preset has no reflection pass; tests never rely on high-preset fps. |
| Look-drag conflicts with touch controls | Only on background, never on `.kc`; tested on a touch context. |
| Context loss on phones | Handlers rebuild; worst case return to 2D. |
| `import()` from a classic script and `file://` | Button hidden off http(s); tests use serve. |
| The `ff` skip-ahead in races (5 steps per frame) | The view only draws the last state; no interpolation across steps. |
| Free sail in `sail.js` has a different state shape than `race.js` | The feed abstracts it; `course:null` supported. |
| Winter/xmas/halloween seasonal 2D art | Not shown in 3D (non-goal); documented. |
| Two governors (Perf and quality.js) fight | One owner in 3D (13.3). |
| Deploy omits `view3d/` / ships ODbL data to main | `pages.yml` change in plan S4; licence guard test (section 15, point 0). |
| Appearance notes from reference photos leak into the repo | `test-view3d.js` asserts no file under `view3d/` or `tools/` references `docs/reference/photos`; builders copy no pixel or tracing (review D3). |

## 18. Implementation steps

Each step is one builder agent's job. Full briefs (files, APIs, acceptance, exact test commands, dependencies) are in `docs/superpowers/plans/2026-12-06-view3d-plan.md`; this section is the ordered index. **(Amended: the review split the old steps 1, 3, 4, 5 and moved quality earlier, so numbering changed.)** Builders work in `C:\Projects\KOSGame-view3d`, never push/merge/tag, commit with the two trailer lines, run `node tools/gen-precache.js` after changing shipped files, and end with the listed suites green. Smoke (~11 min) and liverace (~22 min) are required only on steps touching race/sail code or the screen flow, and at the end.

| Id | Step | Old step |
|---|---|---|
| S1 | Golden fixtures of the old course and tracker (Playwright capture, committed alone) | 1a |
| S2 | `KOS.RaceCourse.build()` extraction, `routeTime` injected, harness, suite `racecourse` | 1b |
| S3 | Tracker, events and `rank()` extraction | 1c |
| S4 | 3D shell: vendor three, loader, SW cache + warm manifest, deploy `cp`, sail.js button, CSS visibility, error containment | 2 |
| S5 | Quality presets, FPS governor, perf gating, settings, credits (before the heavy scenery so cost is tunable) | 6, moved early |
| S6 | Scenery A: data roles, bake pipeline, land, quay, coast, moles, jetties, piers, slip | 3a |
| S7 | Scenery B and C: clubhouse, landmarks, lights, baked buildings, chimneys, skyline, reference shots plus a screenshot reviewer | 3b, 3c |
| S8 | Boats, rig, marks, lines, race feed and race button | 4 |
| S9 | Cameras, input, 3D HUD, minimap | 5 |
| S10 | Integration polish, end-to-end tests, docs, final all-suites | 7, 8 |

### Review / fix loop (for the orchestrating workflow)
After each step the orchestrator runs the listed suites itself, then a **separate reviewer agent** reads the diff against this document (acceptance criteria literally) and against the Anti-goals in section 2.4. Findings go back to a fix agent with the failing criteria quoted; repeat until clean (cap 3 rounds, then escalate to the user). Steps S1-S3 and S4 are the highest risk (race rules, caching) and get a second, independent review. S7 also gets a screenshot-reviewer agent (section 20.4).

## 19. Open points for the user (not blocking)
> **Superseded by the modes spec (M1-M12):** points 1 (live races in 3D: built in M12, render-only, family `live`, opt-in) and 2 (other classes: all nine ship) are answered; the open points that remain are 3-5 and the modes spec section 14.

1. Live multiplayer races in 3D (v1 excludes them, section 2.3). **Done in M12.**
2. H-boat and other classes in 3D (plug-in point exists, section 9). **Done in M3.**
3. Time of day / Open-Meteo weather (issue #27) tinting sky and fog.
4. The ODbL decision for OSM-derived data (true-scale spec section 7): until answered, this branch and the baked scenery stay off main.
5. Whether to offer an explicit "download 3D for offline" button.


## 20. Review amendments (builder-check, folded into the sections above)

Every finding below was verified against the code (`js/modes/race.js`, `sail.js`, `js/ui/app.js`, `.github/workflows/pages.yml`, `KOS.World.global` under `KOS_WORLD=true`) before being applied.

### 20.1 Corrections to claims about existing code
A1 section cross-references renumbered. A2 jetties are A, C, M4. A3 `piers` and `breakwaters` are bare polygons. A4 landmark `h` is height. A5 chimneys. A6 `venue.land`. A7/B5 button wiring. A8 `T` is the penalty-turn button. A9 `routeTime` injected. A10 Playwright capture. A11 feed fields and `KOS.Physics.idealBoom`. A12 no separate 2D update. A13 `deviceMemory` precedence. A14 one governor. A15/A16/B3 vendor and specifiers. All applied inline (each says "amended, review Xn").

### 20.2 Breakwater roles (review A3, designer's call)
`tools/world-overrides.json` and `bake-world.js` do not tag the 24 breakwater polygons. A small committed table `view3d/data/roles.json` maps polygon index -> `{role:'island'|'harbour'|'mole'|'bathing', cx, cy}`. A node test (in `test-view3d.js` part A) asserts the table has exactly 24 entries and that each polygon's centroid is within 1 m of the stored `cx, cy`, so a map edit that reorders polygons fails loudly. Roles are decided by the S6 builder from centroid positions and the true-scale spec's anchors (the bathing mole is the curved boardwalk at the Svanemollestranden side; the island breakwater is the detached one). `bake-world.js` is NOT changed (it would risk the byte-identical `world` suite).

### 20.3 Step ordering and sizes
The review recommended a decisions-only "step 0" (cross-references, role table, wiring decisions). Those decisions are now in this document, so there is no separate step 0. Quality presets (old step 6) moved ahead of the scenery (S5) so scenery cost is tunable once presets exist. `quality.js` hooks are defined in S4.

### 20.4 Acceptance criteria that were not testable (review B11, designer's call)
- Scenery "visibly correct": five fixed camera poses (club, mole, marina entrance, Nordhavn side, towards Svanemolleværket) are rendered headless; the test asserts landmark presence (for example the three chimney tops project inside the frame from the club pose, the clubhouse centroid projects inside the frame from the mole pose) and a non-uniform pixel region; screenshots are committed and a separate reviewer agent looks at them against the appearance notes and returns pass/fail with reasons.
- "60 fps on a mid phone" stays a goal, not a gate.

### 20.5 Other decisions
- Credit text on the Credits screen is static and always present when 3D is available (B17).
- `view3dbake --check` SKIPs without the OSM files (B1).
- Part-A node tests assert: no bare import specifiers under `view3d/**`; no reference to `docs/reference/photos` under `view3d/` or `tools/`; `meta.license` present (D2, D3).
- Open-Meteo weather tint stays a non-goal: it would be a new network call (D4).
- Informational items (D1, D6, C5, C7, C8) need no spec change; see section 21.

## 21. Appendix: findings not applied

| Finding | Reason |
|---|---|
| C5 (CSS flash on first 3D open) | Valid note but no change: `css/view3d.css` is in the precache and loads at start with the same `media=print onload` pattern as the mode CSS; the first 3D open waits for the bundle anyway. |
| C7 (liverace/smoke/livereconnect run on file://, never see 3D) | Informational; confirms the only risk is the S1-S3 refactor, which is covered. |
| C8 (no precache size test) | Informational; the ~20 KB growth is small and not worth a new test. The `view3d size` test (1.6 MB) already covers the lazy part. |
| D1 (first open ever needs network) | Already handled by the load-error toast; no defect. |
| D4 (no new network calls) | Compliant, no change. |
| D6 (branch base is `true-scale`, not `server-v2`) | Informational; the spec already says branched from `true-scale`. KOS.Sync, leaderboards and weather are not in this tree, so nothing in this feature may rely on them. |
| B11 "60 fps untestable" (as a request to change criteria) | Applied only as "keep as a non-gate"; no separate change. |

## 22. Deviations found while building (S10)

- **Remembered 3D no longer draws 2D first.** `KOS.View3D.frame()` claims the frame (draws nothing) while a remembered 3D choice is still loading, and the `v3d` class hides the 2D canvas at once; a failed load drops the claim and 2D resumes. Asserted by a draw counter on `scene.render`.
- **Context-loss test hook.** `debug.restoreContext()` keeps the `WEBGL_lose_context` extension (`getExtension` returns null while the context is lost). After a restore the rebuild disposes resources of the dead context, which logs WebGL warnings (not errors) once; harmless and rare.
- `ff` (5 sim steps per update) never draws more than once per frame: the app loop calls `render` once per rAF, so "draw only the last state" holds without a change.
- Not built at S10, built later by the modes spec: live races in 3D (M12), other boat classes (M2-M4). Still open: time of day, weather tint (issue #27), an explicit "download 3D for offline" button. The ODbL decision keeps this branch and `view3d/data/scenery-true.json` off `main`.

- **M12 (modes spec 9.10): live races in 3D.** Remembered-open in a live race never uses the boot-blank path (2D draws until 3D is up, even when `view3dBy.live` is set); the first-open and remembered-open claims above hold for every family except `live`. `V.setCam` refuses a camera the feed does not allow. The followed boat of the camera rig changing (the leader in a live watch) cuts instead of flying over the fleet. `hud.js` and `minimap.js` draw no own-boat widgets for a hidden anchor `me`.

## 23. C1: the realistic KØS club area (`view3d/club.js`)

User feedback: "the clubhouse and sheds are not very pretty. We need the club-area to look very true to real world." The boxes of S7 are replaced by one module, `club.js`, called from `scenery.js` after the landmarks (the old `clubhouse()`, `shed()` and `plainBuilding()` are gone).

**What is built (all procedural; nothing comes from a photograph).** Positions and sizes are the true-map ones: the OSM footprints of the clubhouse (216625910), the two gear sheds (175866993, 380184504: found by the landmark `role: 'gearshed'`, the smaller carries the sign), the third shed of the row (380184500) and every other Svaneknoppen building, the jetties A and C, the slip, the island breakwater and the bathing boardwalk centre line. Looks:
- *Clubhouse*: black horizontal board texture with board lines, knots and butt joints (1.2 m tile); dark flat roof with a coping; the wide first-floor window band in a grey surround with four sections and mullions; two tall narrow windows; ground-floor glass door groups with frames and handles; the name board; the one-storey wing with the roof terrace (plank deck, glass balustrade on steel posts, three large blue parasols with tables and chairs) and the external steel stair (treads, side panels, rails, posts); roof vents; a quieter south side. Window glass is one procedural pane texture (sky reflection, lit ceiling fixtures).
- *Gear sheds*: vertical board-and-batten black cladding, dark standing-seam gable roofs with fascia, doors, a window, notice boards, a downpipe; the smaller one has the "KØS Sejlsport" board on its gable and two life rings.
- *Other buildings*: facades by style (plaster, brick, dark timber, metal) with a window tile per floor, a plinth, a door with a canopy, pitched tile / slate roofs or parapet flat roofs or a low mono-pitch roof; shipping-container boxes (corrugated, flat colour) for the smallest ones.
- *Dinghy park*: wooden fence panels on posts with concrete block feet, 49 dinghies (the Optimist hull of `boats/opti.js` as one instanced mesh, a few scaled 1.1 as Zests) on instanced trolleys with masts and lashed booms, three flagpoles with club flags, blade ("beach") flags at the clubhouse and the slip.
- *Surfaces*: asphalt apron (dark, cracked, 3 m cells inside the quay edge), gravel parking in front of the clubhouse, a sandy gravel yard beside the slip, the slip as slab-textured concrete that darkens and greens towards the water with kerbs, red no-bicycle markings.
- *Slip yard*: barrel sauna (charcoal, glazed end door, chimney), picnic tables, loose trolleys.
- *Shore*: instanced revetment rocks along the non-quay land edges within 230 m of the club (nearest 120 m as 80-triangle boulders, the rest as 20-triangle ones, darker towards the foot) and a dense double-to-quintuple row on the island breakwater.
- *Jetties A and C*: edge boards, black-capped mooring posts, bollards, a steel ladder at the end, a life-ring post, a lamp.
- *Bathing boardwalk*: slatted backrest and bench along the south rail, steel ladders on the north edge, life-ring posts. (Its light poles stay the S6 ones.)

**Presets (13.2).** Three tiers: `detail` (hidden at low), `prop` (small props: high within 700 m, medium within 150 m of the club, none at low) and `fine` (the smallest: chairs, tables, bikes, rail, markings, life rings, jetty lamps, shed posters, parasol poles; high only). Dinghy and rock instance counts: high all, med 50-60 %, low none (low keeps the textured boxes: walls, roofs, windows). Meshes are merged by material (the 20 houses are 9 draw calls, all small steel / paint props two) and instanced meshes are frustum-culled by the bounds of their instances.

**Budget.** The club adds about 55 objects; in the browser (main pass + water mirror) the frame at high costs +10 to +46 draw calls and about +100 k scenery triangles (205 k -> 305 k) against the S7 scene, measured on the same fixed poses (`tools/view3d-club-shots.js` prints calls and triangles; numbers in the C1 commit message and the report). The `view3d/` size stays under the existing 2.5 MiB cap (2.29 MiB), so the cap is not raised.

**Known gaps.** The bathing pier (fixed): OSM draws Badebroen as a ~4 m land spit (the coast way runs out along its south side and back along the north side), and the `mole` coast strip followed only the south side, so the deck stood ~2 m off the spit and a grey strip showed beside the planks. `tools/world-overrides.json` now centres the strip on the middle of the spit (`coastStrips.mole.mid`) and carves the spit to water (`carve`), so the boardwalk stands in the sea. Cars, people and vegetation on the revetment are not modelled. Signs carry only the club name.
