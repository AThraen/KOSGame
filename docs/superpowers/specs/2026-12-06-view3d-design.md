# First-person 3D view (Optimist first)

Date: 2026-12-06. Branch `view-3d` (worktree `C:\Projects\KOSGame-view3d`, branched from `true-scale`).
Status: design, no product code yet. Builders implement the STEPS in section 15, in order.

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
4. Scenery is **generated from the true-scale world data** (coast, moles, jetties A/C/D, clubhouse and buildings, marina pontoons, landmarks such as Svanemølleværket, Nordhavn, horizon).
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
- Other boat classes in 3D (the plug-in point exists, only the Optimist ships; section 9).
- Live multiplayer races and the big-screen "Kun vært" watch role in 3D **(designer's call: v1 excludes them; the live path adds network timing risk and the host view has no own boat. The feed API does not prevent adding them later)**.
- Other modes (rowing, RIB, dock, nav, soslag) in 3D.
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
- three.js r187 (the version the prototype was built on) **(designer's call: keep r187, do not chase newer; patches to `Sky.js` from the prototype are carried over and marked `[KOS patch]`)**.
- Tiers: `KOS.Perf.level` 0..3 (`js/ui/app.js` ~l.1004-1040; `lowFx` setting caps at 1, `#perf=N` forces in tests).
- i18n: `KOS.I18n.add('da'|'en', {...})` blocks, checked by `tools/check-i18n.js`.
- The no-literals lint and the byte-identical legacy output guard in the `world` suite must keep passing; this work does not touch `world.js` data.
- Kid safety: no accounts, no analytics events specific to 3D beyond the existing `KOS.Track` opt-in plumbing, which **(designer's call)** we do not call from 3D at all.

## 4. Decision: the 3D button on the legacy map (designer's call)

**Hide the 3D button when `KOS.World.variant !== 'true'`.** Do not build scenery from legacy data.

Why: the legacy map is ~2x too big around the basin and the Nordhavn side is invented; the prototype proved that scenery cannot be placed correctly on it with one transform (its own README lists the "known gaps"). Building a legacy scenery path would be a second, permanently wrong pipeline that dies when the true map becomes the default (the true-scale spec's section 4.2 switch). Hiding the button costs nothing today (3D is only reachable on `?world=true` builds, which is where this branch lives anyway) and keeps one scenery pipeline. The gate is one predicate, `KOS.View3D.available()`, tested in step 6.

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

What the 2D `SailScene` still does while 3D is active: it keeps being updated (cheap) so switching back is instant, but `scene.render()` is skipped and `#game-canvas` is hidden (`display:none`) so there is no double drawing. 2D-only canvas decorations (spray, stars, confetti, float text, target arrow, lost arrow, laylines) do not show in 3D; section 12 says what replaces each.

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
| `view3d/vendor/three.module.min.js`, `three.core.min.js` | three.js r187, **minified** builds from `npm pack three@0.187.0`, unmodified. |
| `view3d/vendor/addons/Sky.js`, `Water.js` | The two addons the prototype uses (Sky with the prototype's marked patches). Only these two. |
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

Tools: `tools/bake-view3d.js` (bakes `scenery-true.json` from the OSM cache `tools/data/osm/*.json` that `bake-world.js` already uses, plus `KOS.World.geo` from `js/core/geo.js`; deterministic; `--check` mode like `bake-world.js`), `tools/test-racecourse.js`, `tools/test-view3d.js` (headless smoke), and edits to `tools/test-perf-tier.js`, `tools/gen-precache.js`, `tools/run-tests.js`.

### 5.3 Public APIs

```js
// js/ui/view3d.js  (classic script, always loaded, ~no cost)
KOS.View3D = {
  available(),            // true only if: protocol http(s) && KOS.World.variant==='true' && WebGL2 && Perf.level>=1 && !deviceMemory<=2 && not blocked by a failed load this session
  wanted(),               // the remembered choice: Storage.settings().view3d === true
  eligible(host, activity)// boat is 'opti' && mode is 'sail' (free or any sail activity with a sea) or 'race' && !host.live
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
  hud: { nextMark(): {x,y,label,leg,kind}|null, place(), raceT() },  // thin getters on the existing mode logic
});
```

`KOS.RaceCourse` is in section 6.1. The 3D bundle's `create()` is the only thing that touches three.js.

### 5.4 Lazy loader and mount/unmount inside the screen flow

- **Open**: `View3D.set(true)` -> if the bundle is not loaded, show a small "Loading 3D..." chip (the 2D keeps running) -> `import('../../view3d/index.js')` (relative to the loader script via `import.meta`-free `new URL('../../view3d/index.js', document.currentScript.src)` captured at load time) -> `create(host, feed)`. On success: insert `<canvas id="view3d-canvas">` right after `#game-canvas`, hide `#game-canvas`, add class `v3d` on `#screen-play`, persist `view3d:true`.
- **Failure** (offline and never cached, blocked, WebGL context creation fails, exceptions in `create`): remove the chip, stay in 2D, show a toast `view3d.err.load` once, set `available()` false for the session, never persist. 2D is unaffected by construction.
- **Close** (user taps 2D, or the FPS governor gives up, or context lost twice): `destroy()` disposes geometries/materials/textures/renderer (`renderer.dispose()`, `forceContextLoss()`), removes the canvas, unhides `#game-canvas`, calls `scene.resize()`.
- **Mode exit** (`inst.destroy()` -> `KOS.View3D.detach()`): same dispose path. The loaded JS stays in memory (no re-download), the GPU resources are freed. Starting a new sail/race with the remembered choice re-creates the view (no flash: 3D comes up while the intro card is showing; the 2D canvas is never drawn first when `wanted()`).
- **Pause / resume** (`KOS.App` pause overlay): the mode already stops calling `render`; the 3D view needs nothing. On `visibilitychange` hidden, `frame` is not called. A `webglcontextlost` handler pauses drawing and calls `preventDefault`; `webglcontextrestored` rebuilds via `create` (designer's call: simplest, rare).
- **Resize / orientation**: `onResize` of the mode calls `View3D.resize()`; camera FOV follows aspect (prototype: portrait 88, wide 76, ultrawide 66).
- **Tilt (Skrå visning)**: that setting is a 2D rendering option. It has no effect in 3D; with 3D active the 2D scene's tilt state is left alone.

### 5.5 The 3D button
- A round button in the HUD strip, label from `view3d.btn.on/off` ("3D" / "2D"), icon from the existing icon set (add a `cube` icon next to the others in `js/ui/ui.js` only if no suitable one exists; otherwise text "3D"). Desktop: always visible next to the other round buttons. Portrait phones: the existing `host.menuItems` mechanism (`{id, icon, labelKey, show, on, run}`, `ui.js` ~l.449) carries it in the "..." menu, same as `ff` and `layl` in race.js.
- Hotkey **V** (not used by `KOS.Input`; builder greps `input.js` first). `C` cycles cameras only while in 3D.
- Visible only if `View3D.available() && View3D.eligible(host, activity)`.
- Decision (designer's call): **only the Optimist** gets the button in v1. Other classes in free sail/race show no button.

### 5.6 Data flow per frame
`App loop -> inst.update(dt)` (sim, unchanged) `-> inst.render(alpha)`. In `render`: `if (!KOS.View3D || !KOS.View3D.frame(alpha)) scene.render(alpha);` `View3D.frame` calls the bundle's `frame`, which (1) reads `feed()`, (2) interpolates boat poses with `alpha`, (3) poses hulls on waves, sails from physics state, (4) updates camera, (5) updates minimap and 3D-only HUD bits, (6) `renderer.render`. The bundle holds **no simulation state** and never writes to the feed.

## 6. The `race.js` extraction (detailed)

### 6.1 What moves and the new module

`js/modes/race.js` (2208 lines) mixes: (a) course geometry, (b) per-boat leg tracking, (c) ranking, (d) live networking, penalties, fouls, UI. Only (a)-(c) become UI-free. (d) stays in `race.js` and calls the module.

New `js/core/racecourse.js`, `KOS.RaceCourse`:

```js
KOS.RaceCourse = {
  // Pure geometry. Consumes the caller's rng in EXACTLY the order race.js does today.
  build({ P, cls, venue, rand, live, nBoats, wd, targetBeat?, world }) -> course,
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
`ctx` carries what race.js knows and the module must not: `{phase, raceT, hasAutopilot(b), helmLeg(b), isMe(b), meOnlyHullTest}`. The `trust the helm` shortcut (`hl.leg > rc.leg`) and the "our boat is back only when the whole hull is on the pre-start side" branch are expressed as ctx callbacks, not copied conditionals. `race.js`'s `track(b,px,py)` becomes: call the tracker, then `for (const e of events) handle(e)` where `handle` runs the exact side effects that used to sit inline (`setLeg`, `startBonus`, `sfx`, `say`, `tip`, `finished`, `markRounded`). Order of effects within one call is preserved (events are emitted in the same order the inline code reached them).

### 6.3 Keeping 2D byte/behaviour-identical (the contract)
1. **RNG order is the contract.** `build()` takes `rand` from the caller and uses it only in the origin search loop; the caller keeps shuffling names with the *same* `rand` afterwards. Same draws, same order, same results.
2. **Golden course fixtures, taken BEFORE the refactor** (step 1 first commit): a node script that loads core through `tools/harness.js`, runs the *old* `createRace` geometry through `debug.courseInfo()` plus the marks' coordinates, for a grid of params: course `wl|tri`, laps 1..3, fleet 1/5/11, windDeg 0/90/220/310, windKn 4/8/14, targetS 120/160/300, venues `bay`/`sound`, seeds 1..6, live grid vs offline, bias 0/+8/-8, both map variants. Output `tools/fixtures/racecourse-golden.json` (marks with id/kind/label/round/x/y, pin/com/fpin/fcom, `seq`, `kinds`, `B`, `O`, `originFallback`, `roundR`, `lineLen`). Committed. This is the "before" truth.
3. **Tracker golden walks**: scripted boat paths (start-line crossing from the right and wrong side, OCS and return, port rounding of each mark, wrong-way rounding, gate rounding via each gate mark, finish crossing right/wrong direction, `any` direction) replayed through the old `debug.walk/crossFinish/setLeg` hooks. Fixture `tools/fixtures/racetrack-golden.json` records `(leg, started, ocs, finT, place)` after each step. Committed with the old results.
4. `tools/test-racecourse.js` (new suite `racecourse`): (a) `build()` equals the fixtures exactly (deep equal on numbers with 1e-9 tolerance, ids and orders exact); (b) tracker walks equal; (c) `rank()` order equals a brute-force recomputation; (d) module loads in node with no `window`/DOM/`document`, and `racecourse.js` contains no reference to `KOS.UI`, `KOS.Audio`, `document`, `host`, `scene` (grep assertion).
5. **Existing suites are the behavioural backstop**: `core`, `world`, `liveserver`, `livestate`, `livefoul`, `liveclient`, `liverace`, `livereconnect`, `smoke` must pass untouched (live races use the same code path; their golden timing would break on any drift). `liverace` was just fixed for the DSU single-player triangle layout; the fixture grid includes it.
6. No changes to `race.js` HUD DOM, CSS class names, i18n keys, `debug.*` hooks (they now delegate to the module and keep their signatures), or the instance's returned shape.

### 6.4 What `sail.js` free sailing needs
Free sail has no race course. `view3dFeed().course` is `null` and `marks`/goals in `sail.js` (S.course, S.goals for school levels) are exposed through `feed.marks = [{x,y,kind,label}]` (read from `S`). No extraction needed in `sail.js` beyond the feed and the render `if`. Where a sail activity does have marks (levels), 3D draws them with the same `marks3d.js`.

### 6.5 3D reading the course
`marks3d.js` takes `course.marks`, `course.pin/com/fpin/fcom`, `course.seq` and `course.legKind` directly: buoys (orange/yellow, gate pairs), start/finish lines (drawn as a thin line on the water plus the committee boat and pin buoy), the committee boat model (prototype `marks3d.js`). The next-mark indicator reads `feed.hud.nextMark()` which is `seq[me.rc.leg]` resolved via `course.ptOf`. This is why the prototype's replica can be deleted: it only existed to get these numbers.

## 7. Scenery from the world data

### 7.1 Sources (two layers, both in the true game frame: x east, y south, 1 unit = 1 m; mapping to three.js axes in 7.2)
1. **Authoritative, from `KOS.World` at runtime** (what physics and the 2D map use): `coast` (332 pts), `islands`, `breakwaters` (24: island breakwater, moles, harbour breakwaters), `piers` (100, marina pontoons and jetties), `jetties` A/C/D (with `hdg`, `len`, `wid`), `berths` (12), `slip`, `landmarks` (32: clubhouse, building, slipway, beach, powerstation, silo, lighthouse; each with `x,y,w,h,rot,floors`), `lights` (5), `depth` bands, `labels`. The scene reads these through the `KOS.World` API (`KOS.World.global` / `venue`) so a later map edit flows into 3D.
2. **Baked, OSM-derived, offline**: `view3d/data/scenery-true.json` made by `tools/bake-view3d.js`: building footprints with heights (from OSM `height`, else `building:levels * 3.2 m`, else a deterministic footprint-area guess, marked `guess:true`), green areas, tree points (sampled inside parks, capped), the three Svanemølleværket chimneys (position, height ~ OSM or 110 m, **(designer's call: use the OSM height tag when present, else 110 m)**), Nordhavn/Tuborg/Hellerup building mass, a coarse ring of **far skyline** (Middelgrunden turbines, Middelgrundsfort and Flakfortet, Trekroner, Amagerværket/CopenHill as simple extruded silhouettes, from the reference overview notes; positions from OSM nodes, not from photos). Coordinates go through `KOS.World.geo.toGame` / `js/core/geo.js` at **bake time** (the same transverse Mercator the true world uses), so the baked file is already in game metres and needs no runtime fit. Buildings that overlap an authoritative `landmarks` building (clubhouse, powerstation) are dropped from the baked layer to avoid doubles (match by `osm` id, else centroid distance < footprint radius).

Raw material: the OSM Overpass dumps the spike committed in `scenery/raw` (buildings-ne/nw/se/sw, green, landmarks, marine, coast) are copied into `tools/data/osm/` (git-ignored, like `bake-world.js`'s cache) by the builder; bake is deterministic and offline. The world box differs from the spike's (see true-scale spec "OSM cache coverage"): skyline beyond the covered bbox is simply absent; the horizon ring (7.4) fills the gap.

### 7.2 Frame and units
Three.js is y-up. Mapping **(designer's call, same as the prototype so its code ports)**: game `(x, y)` -> three `(x, h, z)` with `X = x`, `Z = y`, `Y = height above sea level`. Because game y is south and three's `+Z` is towards the viewer, heading `h` (radians, 0 = north, clockwise) maps to `rotation.y = -h`. All distances are metres. Water level `Y = 0`; land top `Y = +0.9 m` (quay height; the prototype used 1.0).

### 7.3 Feature -> geometry table

| World feature | 3D geometry | Height / material | Notes |
|---|---|---|---|
| `coast` polygon(s) (land) | Flat land mesh: `ShapeGeometry` from the land polygon minus water, triangulated (earcut is inside three core `ShapeUtils`) | top 0.9 m; mid-grey asphalt/gravel colour, slight vertex-colour noise | Land is "everything not water", built once from the coast chains + `islands` as holes/islets. |
| Shoreline edge | Quay wall: vertical strip from -0.6 to +0.9 m along coast; rock revetment (rough dark grey) on the Nordhavn/spit sides, concrete/wood on the marina | `MeshStandardMaterial` flat-shaded | Material chosen per coast segment tag from the baked data (`revetment` default). |
| `islands` (small) | extruded grass/rock islets | 0.9 m | |
| `breakwaters` (island breakwater, Badestrandens mole, harbour breakwaters) | Extruded polygon: rock mound (low, rough) for `island`/harbour breakwaters; the **bathing mole is a curved wooden boardwalk** (from the reference notes: wooden deck, backrest rail on the south side, steel ladders, life rings, lamp posts) | rock 1.5 m crest; boardwalk deck 1.0 m, rail 1.0 m above | Boardwalk uses a plank texture drawn on canvas at runtime. Posts every ~12 m as instanced meshes. |
| `jetties` A/C/D (`x,y,hdg,len,wid`) + `berths` | Wooden jetty decks (long thin boxes, plank texture) on piles (instanced thin cylinders every 3 m) | deck 0.7 m above water | Berth markers: nothing (the dinghies are not modelled at berths in v1). |
| `piers` (marina pontoons, 100) | Floating pontoon boxes, 0.35 m above water, finger piers merged by id into one mesh per ~20 | light grey, 0.35 m | Instanced `BoxGeometry`; at medium/low only those within the draw distance. |
| `slip` | Concrete ramp quad sloping from +0.9 to -0.3 m | concrete | Heading from `slip.heading`. |
| `landmarks` `clubhouse` | **KØS clubhouse**: 2 storeys, black horizontal timber cladding, flat roof, wide first-floor window band, roof terrace with glass balustrade and blue parasols, external steel stair on the right (reference notes) | `w,h,rot` from landmark, `floors:2`, `h:10.9` | Procedural, canvas-drawn cladding texture (dark with horizontal seams), blue terrace parasols as 3 small cones. The two black gable-roof sheds in the dinghy park next to it (smaller one with a KØS sign) are drawn from the baked data if present, else two fixed boxes at the club anchor offsets. |
| `landmarks` `building` | Extruded box with window texture (the prototype's `windowTexture`, canvas) | `h` from landmark | Roof flat, slight colour variance by id hash. |
| `landmarks` `powerstation` + the three chimneys | **Svanemølleværket**: the boiler house block + **three chimneys** (tall cylinders with dark/white banding, red aviation light blinking at the top) | chimney height 110 m (or baked) | Always drawn (all presets, never culled) because they are the horizon marker for the kids. |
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
A one-line credit "© OpenStreetMap contributors" (link text only, no network) is rendered in a corner of the 3D HUD **whenever the baked layer is drawn** (every preset), `pointer-events:none`, readable, in DA and EN (`view3d.credit.osm`). The Credits screen (`screen-credits`) gets a "3D" entry listing three.js (MIT) and OSM (ODbL), via `view3d/CREDITS.md` text copied to the screen's i18n strings. `view3d/data/scenery-true.json` carries `meta.license` and `meta.attribution`. A test asserts the credit element exists and is visible in the 3D smoke.

### 7.6 Legacy/true consistency check
A node test (`world`-style, in `test-view3d.js` part A, no browser) builds the scenery *data layer* (not meshes) for the true variant and asserts: every landmark and every jetty/pier is inside the world box; the clubhouse centroid is within 1 m of `KOS.World.global.landmarks[clubhouse]`; no baked building overlaps water (point-in-coast test, tolerance 3 m) except piers; no baked building centroid is inside the 2D start-area zones (`courseArea`). This is what "3D and 2D always agree" means in test form.

## 8. Simulation, state and the 3D view
Boats come from `feed.boats` (every `KOS.Physics` boat: player, AI, finished-and-parked). Hull pose is *visual*: heave/pitch/roll from `waves.height` (prototype `hullPose`), heel from `b.heel`, sail from `sailState(b)` (physics `boom`, `awa`, `aws`, luff, stall). None of it feeds back. Capsized boats rotate onto their side (`b.capsized`), hidden boats (`b.hidden`) are skipped, ghost boats drawn at 50% opacity at high/med, skipped at low.

## 9. Boat models and the plug-in point for other boat types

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
- **Sail trim indicator**: a mini sail with the ideal-trim marker (reuses `KOS.SailAids` data: `me.sheet`, `P.idealBoom`); only in assists `easy|normal`.
- **Next-mark arrow**: a screen-space arrow at the edge when the mark is off-screen (replaces the 2D `drawTargetArrow`), plus a 3D beacon above the target mark (a tall translucent column, high/med).
- **Laylines**: drawn on the minimap only (`L` toggles `S.laylines` exactly as 2D). In 3D water they are off (designer's call: lines on water are hard to make readable).
- **No-go zone** indicator: wind-wedge in the compass ribbon when `S.showNoGo` logic says so (read `Math.abs(me.twa) < cls.noGo + 0.12`).
- Float texts (+ "Mark 1 · 2nd", "Plane!"): `KOS.View3D` offers `fx.text(str, color)` that the mode's `floatText` calls when 3D is active; it shows a brief DOM label near the screen centre. Stars/confetti: skipped (sounds and haptics still fire).
- Countdown and flags: already in the race panel DOM.

### 11.3 Minimap (corner HUD)
`view3d/minimap.js`: a 2D canvas, bottom-left on landscape (bottom-right is the sheet control on phones) and top-left on portrait **(designer's call)**, ~22 % of the short screen side, tap to enlarge to 60 % for 4 s, `M` toggles. Contents, all from existing data: water/land silhouette from `KOS.World` (coast, islands, breakwaters, piers; pre-rendered once into an offscreen canvas for the current view window), course marks and gate, start/finish lines (`course`), player arrow rotated to heading, AI dots coloured by hull, next-mark indicator (highlighted mark + a dotted line to it), wind arrow, optional laylines (`S.laylines`). Rotation: **north-up** (designer's call; head-up confuses on small maps). Window: course bounding box + 20 m (as `cb` in race.js), or 150 m around the player in free sail.

## 12. Input
Identical to 2D by construction: `KOS.Input.attach(host.layer, ...)` is the mode's own and stays attached; keyboard (A/D/arrows steer, W/S sheet, tiller key `T` mode via `KOS.Input` options and `ctrl`), touch layouts (two-thumb tiller), and tilt steering are untouched. The 3D view adds only: `V` (toggle 3D), `C` (camera), `M` (map), look-drag (section 10). The tiller-key behaviour is whatever `input.js` does (tested: step 5 runs the existing tiller keyboard test in 3D mode and checks `controls.rudder` responds identically via `feed`).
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
Rolling mean of `frame` times over 2 s. If the mean is above the preset's budget by 25 % for 3 s: step the preset down one level and flash a small toast `view3d.q.lowered`; wait 5 s before judging again; remember the lowered level in `Storage` (`view3dQ`, per device) so the next session starts there. If `low` is also below 24 fps for 4 s: auto-return to 2D with the toast `view3d.q.back2d`, set `view3dQ = 'off'`, and hide the button for this session (the player can force it from Settings: a "3D view" switch, default on). A hidden tab / paused game resets the window. Also: `KOS.Perf` heat logic (phones, `html[data-mobile]`) already lowers tier on long play; the preset follows.
Rendering is driven by the game's own loop (`render(alpha)`), which is already capped to ~60 fps on phones by the existing heat limiter, so 3D adds no extra rAF loop (the perf test counts rAF loops: must still be 1).

### 13.4 Settings (small)
`Storage.settings()` gains `view3d` (bool, the remembered choice, default false) and `view3dCam`. A Settings switch "3D view available" (default on) lets a parent turn the 3D button off entirely. Default storage keys follow `storage.js` conventions.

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

1. `gen-precache.js` is **not** taught to scan `view3d/` (it scans `css`, `js`, `assets` only). A precache test asserts no path starting with `view3d/` is in `PRECACHE`, and that `js/ui/view3d.js`, `js/core/racecourse.js`, `css/view3d.css` **are**. The precache size grows by only those small files (< 20 KB).
2. New cache `kos-view3d-<V3>` where `V3` = a 12-char hash of every file under `view3d/` computed by `gen-precache.js` and written into `sw.js` as `const V3 = '...'` inside the generated block (so a changed 3D file gives a new cache; unchanged 3D files survive game-only updates because the cache name is stable).
3. `fetch` handler: for same-origin GETs whose path contains `/view3d/`: cache-first from `kos-view3d-<V3>`, else network, then `put` into that cache. Works offline after the first open. Everything else is untouched.
4. `activate` deletes old `kos-sejl-*` (as now) **and** old `kos-view3d-*` whose name differs from the current.
5. The loader never preloads or `link rel=prefetch`es the bundle. An optional "Download 3D for offline" button is a non-goal.
6. `?query` cache-busting params are ignored (`ignoreSearch:true`, as today).
7. The service-worker test (`precache` suite and an http check in `test-view3d.js`): open 3D once online, then `context.setOffline(true)`, reload, open 3D again, assert it draws. Also: a never-opened profile has no `kos-view3d-*` cache.

Footprint: raw three.js minified (`three.core.min.js` + `three.module.min.js`) + Sky + Water + our modules + `scenery-true.json`. **Target <= 1.5 MB raw on disk, ~400 KB over the wire gzipped** (the prototype's unminified vendor dir was 2.1 MB). Step 2 measures and the test `view3d size` fails above 1.6 MB (designer's call: tolerance 6 % over the stated budget so a three.js patch does not break the build; anything beyond that needs the user's say).

## 16. Testing strategy (overview; per step in section 17)
- `racecourse` suite (node): golden fixtures, tracker walks, no-UI grep. New entry in `tools/run-tests.js` (`racecourse: tools/test-racecourse.js`).
- `view3d` suite: part A node (scenery data layer, i18n key parity, gating predicate, no-three-import in install files, size budget); part B headless Chrome over `tools/serve.js`, `chromium.launch({headless:true, channel:'chrome'})`, **no SwiftShader flags**: boots `?world=true`, starts `sail.free.opti`, taps 3D, asserts the canvas exists, renders >= 30 non-blank frames (`readPixels` / `toDataURL` variance, not all one colour), the credit is visible, no `console.error`/`pageerror`/failed request; then starts a short race vs AI (`race` activity, `inst.setAutopilot(true)`, `inst.skipIntro()`, `debug.jump`), sails to a mark with the minimap drawing, toggles back to 2D, asserts the 2D canvas draws again, and the sim state (`me.rc.leg`, `S.raceT`) never stopped advancing across the toggles. Offline re-open is the last case.
- `perftier` suite (extended): gating test (section 17 step 6).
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

## 18. Implementation steps

Each step is one builder agent's job. A builder works in `C:\Projects\KOSGame-view3d`, never pushes/merges/tags, commits with the two trailer lines the project uses, runs `node tools/gen-precache.js` after changing shipped files, and ends with the listed suites green. Steps are strictly ordered; step N+1 may rely on N.

### Step 1: Extract the UI-free race course and tracker
**Goal.** `KOS.RaceCourse` exists; `race.js` uses it; 2D behaviour is identical.
**Files.** NEW `js/core/racecourse.js`, `tools/test-racecourse.js`, `tools/fixtures/racecourse-golden.json`, `tools/fixtures/racetrack-golden.json`, `tools/capture-racecourse-golden.js` (run once on the OLD code; kept for provenance); EDIT `js/modes/race.js`, `index.html` (script tag after `rules.js`), `tools/harness.js` (`CORE`), `tools/run-tests.js` (suite `racecourse`), `docs/MODE-AUTHORING.md` (one paragraph: "course geometry lives in `KOS.RaceCourse`").
**Do.** (1) FIRST commit alone: the capture script and fixtures from the unmodified `race.js`. (2) Create the module per section 6.1-6.2, moving code verbatim. (3) `race.js` calls it; side effects stay via the event list. (4) Keep `debug.*` hooks and instance shape.
**Acceptance.** `build()` and tracker equal the fixtures; the module loads in node without a DOM; the no-UI grep passes; `race.js` shrinks by roughly the moved lines; no change in any i18n key, CSS class, or `debug` signature.
**Suites.** `racecourse`, `core`, `world`, `liveserver`, `livestate`, `livefoul`, `liveclient`, `liverace`, `livereconnect`, `smoke`, `precache`, `i18n`.

### Step 2: Vendor three.js, lazy loader, service worker cache, empty 3D view
**Goal.** Tapping 3D (on `?world=true`, Optimist, free sail) lazy-loads three.js and shows sky + water + a placeholder boat; tapping 2D returns. Offline after first open.
**Files.** NEW `view3d/vendor/**` (minified three r187 core+module, Sky, Water, LICENSE), `view3d/index.js` (skeleton: renderer, camera, Sky, shader water, resize, destroy), `view3d/ocean.js`, `view3d/CREDITS.md`, `js/ui/view3d.js` (facade, loader, button, settings keys, strings DA+EN), `css/view3d.css`; EDIT `index.html`, `js/modes/sail.js` (feed + render `if` + attach/detach + menu item), `js/ui/storage.js` (settings defaults `view3d:false`, `view3dCam`, `view3dQ`), `sw.js` and `tools/gen-precache.js` (V3 hash, `kos-view3d-*` cache and fetch rule, `view3d/` excluded), `tools/run-tests.js` (suite `view3d`), NEW `tools/test-view3d.js` (cases: loader on demand, no `view3d/` requests before the first tap, canvas non-blank, back to 2D, offline re-open, size budget, no `file://` button).
**Acceptance.** Never-opened profile makes zero `/view3d/` requests (asserted via `page.on('request')`); first open loads and draws; offline reopen works; precache lists no `view3d/` path; sim kept advancing through toggles; no console errors; size report printed (and <= 1.6 MB).
**Suites.** `view3d`, `precache`, `smoke`, `i18n`, `perftier`, `core`.

### Step 3: Scenery from the true world data
**Goal.** The Svanemøllebugten scenery in 3D: land, quays, moles incl. the wooden boardwalk, jetties A/C/D, marina pontoons, clubhouse, buildings, three chimneys, horizon ring, lights.
**Files.** NEW `tools/bake-view3d.js` (+ `--check`), `view3d/data/scenery-true.json`, `view3d/scenery.js`; EDIT `view3d/index.js` (adds the scenery), `tools/run-tests.js` (suite `view3dbake`: `bake-view3d.js --check`, SKIP when no OSM cache like `worldbake`).
**Do.** Section 7 verbatim: authoritative layer from `KOS.World`, baked layer through `js/core/geo.js` at bake time, chunking and culling, window texture, plank texture, instanced piles/trees, chimney warning light, light characters. Use the reference photos only to judge the look; commit none of them and trace nothing from them.
**Acceptance.** Scenery data-layer consistency tests pass (7.6); the bake is deterministic (`--check`); screenshot set `docs/superpowers/specs/view3d-shots/*.jpg` from the club, the mole, the marina entrance, the Nordhavn side, and "towards Svanemølleværket", each a visibly correct headless render (builder reviews against the notes); the credit line shows; JSON <= 350 KB.
**Suites.** `view3d`, `view3dbake`, `world`, `worldbake`, `smoke`.

### Step 4: Boats, rig, marks, lines, and the race feed
**Goal.** Optimists (player, AI) on the waves with physics-driven sails; marks, gate, start/finish lines, committee boats; `race.js` feeds the view.
**Files.** NEW `view3d/boats/{registry,opti,generic}.js`, `view3d/rig.js`, `view3d/marks3d.js`; EDIT `view3d/index.js`, `js/modes/race.js` (feed, render `if`, attach/detach, menu item), `js/ui/view3d.js` (eligible for `race`, not live).
**Acceptance.** In a single-player triangle vs 4 AI, with the autopilot, boats move, sails follow `boom`/`awa`, marks match `course.marks` positions exactly (asserted by reading three object positions vs feed), finishing boats park, hidden boats skipped, a boat of another class gets no button, a live race gets no button.
**Suites.** `view3d`, `racecourse`, `liverace`, `smoke`, `core`.

### Step 5: Cameras, 3D HUD additions, minimap, input
**Goal.** Cockpit/chase/TV with look-drag, compass ribbon, trim indicator, next-mark arrow/beacon, minimap with next-mark indicator; controls verified identical.
**Files.** NEW `view3d/cameras.js`, `view3d/minimap.js`; EDIT `view3d/index.js`, `js/ui/view3d.js` (V/C/M keys, camera chip), `css/view3d.css`, `js/modes/race.js` and `sail.js` (`hud` getters in the feed; `floatText` hook).
**Acceptance.** All three cameras produce non-blank distinct frames; camera never below water; look-drag on a touch context does not move the rudder and a drag on `.kc` does not move the camera; tiller key and keyboard steering give the same `controls.rudder` trace in 2D and 3D for a scripted input (test); minimap shows the marks and a highlighted next mark that advances when a mark is rounded (test via `debug.setLeg`); credit visible.
**Suites.** `view3d`, `mobile`, `smoke`, `i18n`, `racecourse`.

### Step 6: Quality presets, perf gating, FPS fallback, settings, credits screen
**Goal.** Section 13 complete.
**Files.** NEW `view3d/quality.js`; EDIT `view3d/index.js`, `view3d/ocean.js`, `view3d/scenery.js` (preset-dependent paths), `js/ui/view3d.js` (gating predicate, remembered quality, auto-return), `js/ui/app.js` (Settings switch, credits screen entry), `tools/test-perf-tier.js`.
**Acceptance (the new perftier cases).** `#perf=0` hides the button; `#perf=1/2/3` show it and map to `low/med/high` (`KOS.View3D.quality()`); `lowFx=true` caps at low; a legacy-map page (`?world=legacy`) hides it; a 10x CPU-throttled page steps the preset down then returns to 2D with the toast, and a second page in the same profile starts lower; rAF loop count stays 1 with 3D open (no extra loop); disposal: opening and closing 3D five times leaves the same number of WebGL contexts and rAF loops (no leaks); Settings switch off hides the button.
**Suites.** `perftier`, `view3d`, `mobile`, `smoke`, `i18n`.

### Step 7: Integration polish across free sail and race flows
**Goal.** Every state of the two modes looks right in 3D: intro card, countdown/start gun, penalty turns, finish and results, pause, rotate, remembered choice, mid-race toggle, restart, `ff` skip.
**Files.** `view3d/index.js`, `view3d/cameras.js`, `js/ui/view3d.js`, `css/view3d.css`, `js/modes/race.js`/`sail.js` (only the feed/hook lines).
**Acceptance.** Scripted run: start race with the remembered 3D choice (no 2D flash: the 2D canvas is never drawn, asserted by a draw counter), toggle at start gun, at a mark, during a penalty, after finish; results screen shows normally; Restart/leave disposes (context count). `race.js` HUD DOM identical in 2D to before (snapshot compare of the existing DOM test where one exists). No regression in `liverace`.
**Suites.** `view3d`, `racecourse`, `liverace`, `livereconnect`, `smoke`, `mobile`, `perftier`.

### Step 8: End-to-end tests, docs, final review pass
**Goal.** The acceptance suite and documentation are complete; known gaps are written down.
**Files.** `tools/test-view3d.js` (full smoke: free sail, short race vs AI to the first mark, camera cycle, minimap, toggle back, offline reopen, console clean, credit visible), `tools/run-tests.js` (`all` includes the new suites), `SPEC.md` (a "3D view" section: the toggle, `KOS.View3D`, the feed, the cache), `docs/MODE-AUTHORING.md` ("how to make a mode 3D-capable": expose `view3dFeed`, add the render `if`, add `view3d` eligibility), `docs/ARCHITECTURE.md`, `README.md` (3D toggle and `?world=true` note), `view3d/CREDITS.md`, `docs/superpowers/specs/2026-12-06-view3d-design.md` (status line, deviations).
**Acceptance.** `node tools/run-tests.js all` green on this branch; the report lists what was not measured on a real GPU/phone, the size numbers, and the open question list (live races in 3D, other boat classes, time-of-day, weather tint).
**Suites.** all.

### Review / fix loop (for the orchestrating workflow)
After each step the orchestrator runs the listed suites itself, then a **separate reviewer agent** reads the diff against this document (acceptance criteria literally) and against the Anti-goals in section 2.4. Findings go back to a fix agent with the failing criteria quoted; repeat until clean (cap 3 rounds, then escalate to the user). Steps 1 and 2 are the highest risk (race rules, caching) and get a second, independent review.

## 19. Open points for the user (not blocking)
1. Live multiplayer races in 3D (v1 excludes them, section 2.3).
2. H-boat and other classes in 3D (plug-in point exists, section 9).
3. Time of day / Open-Meteo weather (issue #27) tinting sky and fog.
4. The ODbL decision for OSM-derived data (true-scale spec section 7): until answered, this branch and the baked scenery stay off main.
5. Whether to offer an explicit "download 3D for offline" button.
