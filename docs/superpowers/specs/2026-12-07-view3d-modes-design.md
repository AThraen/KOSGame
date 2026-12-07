# 3D view for every sea mode and every boat type

Date: 2026-12-07. Branch `view-3d` (worktree `C:\Projects\KOSGame-view3d`). Builds on `2026-12-06-view3d-design.md` (called "the base spec" below; its steps S1-S10 are done, its section 22 lists the deviations, section 23 the club area). Status: design, no product code. Builders implement the STEPS in section 15 (M1..M12), in order.

Calls marked **(designer's call)** are decisions I made; the user can overrule them. Everything else is a requirement from the user or the requester.

Inputs studied: `view3d/index.js`, `cameras.js`, `hud.js`, `minimap.js`, `marks3d.js`, `rig.js`, `effects.js`, `scenery.js` (light parser), `boats/registry.js`, `boats/opti.js`, `boats/generic.js`; `js/ui/view3d.js`; the view3d hooks in `js/modes/race.js` and `js/modes/sail.js`; `js/core/racecourse.js` and the golden-fixture tests; `docs/MODE-AUTHORING.md` (3D section); `js/core/boats.js`, `physics.js` (boat fields), `soslag.js`, `world.js`; and every sea mode: `sail.js`, `school.js`, `dock.js`, `rib.js`, `rowschool.js`, `nav.js`, `soslag.js`, `halloween.js`, `race.js` (single player, live play, live watch), plus `capsize.js`, `app.js` (`kind: 'sea'|'dom'`), `input.js` (extra buttons) and the `tools/` suites.

---

## 0. Findings that change the brief (read first)

The request text and the code disagree in four places. The design follows the code.

1. **`rowschool` is not a rowing mode.** It is "Vigeregelskolen": right-of-way scenarios (ask who must give way, explain with a replay, then sail it). There are no rowing boats and no oars anywhere in the code (grep of `js/` finds none). What it needs in 3D is *traffic*: the player's boat (any sail class or the RIB), sailing and RIB NPCs, and four **non-physics power vessels** (`motor` 7 x 2.6 m, `fish` 5.6 x 2.2 m, `ferry` 60 x 13 m, `ship` 70 x 12 m; table `KIND` at `rowschool.js` l.352). So the "rowing boat with oars animated from a stroke state" requested in the brief is **not built**; the four power vessels are built instead (M4). If a rowing mode is added later, the plug-in point (registry + layer types) already takes it.
2. **`soslag` is a water-gun duel, not a rescue.** Two H-boats shoot water jets at each other's crews inside an arena ring. There is no person in the water. The jets are already 2.5D (`x, y, z, vx, vy, vz` in `KOS.Soslag` pools), which is what 3D needs. The "person in water + gear" items of the brief map to three other places: the **school** man-overboard lesson (`S.dummy`), the **RIB** rescue mission (capsized Optimists with the sailor beside the boat) and the RIB **gear** mission (paddles, bailers, ...). Each is specified in its own mode section.
3. **`capsize` is a DOM scene** (`kind: 'dom'`, no `KOS.SailScene`, no physics boat). It is not a sea scene and gets no 3D (section 9.11). Capsized physics boats in the sea modes (`b.capsized`) are already posed on their side by `rig.js hullPose` and stay so.
4. **The 3D loop never forgets a boat.** `view3d/index.js frame()` keeps a `views` Map keyed by boat and only hides views of boats *that are still in `feed.boats`*; a boat that leaves the feed (dock stages replace the moored boats; the RIB tow chain; rowschool scenarios) would stay visible as a stale model and leak GPU memory. M1 adds pruning. Also: `marks3d` is built once from `feed.course` (race only); the permanent `venue.buoys` and `venue.zones` are **empty** in the true map (printed: bay/pier/harbor/sound all 0 buoys, 0 zones), so every buoy a mode shows is laid by the mode itself; `race.js` l.444 hard-codes `clsId === 'opti'` next to `eligible()`; `View3D.eligible()` is Opti-only; the `view3d` remembered choice is one global boolean.

Screen-only modes confirmed: `knots`, `quiz`, `rigging`, `shed` are `kind: 'dom'`, have no water, and get no 3D. `capsize` likewise. All nine remaining sea modes get 3D: `sail` (all kinds), `race` (single, live play, live watch), `school`, `dock`, `rib`, `rowschool`, `nav`, `soslag`, `halloween` (incl. the Lucia theme, same mode).

---

## 1. Intent

The user: "of course this should also be an option in the other modes - not just race or free sailing". A kid who likes the cockpit view should be able to tap 3D in the docking lesson, the RIB, the school, the night navigation, and in every boat they own, not only the Optimist.

Scope in one line: **same game, same state, same HUD, a second renderer** (base spec 5.1), now for every sea mode and every class in `KOS.Boats.list` (opti, tera, feva, zest, ilca, 29er, hboat, j70, rib) plus the four traffic vessels of rowschool.

## 2. Requirements, goals, non-goals, anti-goals

### 2.1 Requirements
- R1. 3D is an option (round 3D/2D button, key V, portrait-menu item) in every sea mode of section 0, for every boat class the mode can run. Never mandatory; 2D stays the default.
- R2. Every class has a recognisable 3D model with a rig (sails, jib, spinnaker/gennaker where the class has one **and physics exposes it**, hiking/trapeze/keelboat crew, RIB with outboard and wake), proportions from real class dimensions, colours and sail numbers from the game data, plugged in through `view3d/boats/registry.js`.
- R3. Per mode: its `view3dFeed`, its mode-specific 3D items, what logic must be split from drawing, the cameras, the reused HUD, eligibility, tests (sections 9 and 12).
- R4. Map: 3D stays **true map + http only** (base spec 5.3 gate unchanged).
- R5. 2D behaviour stays byte/behaviour-identical (section 11).
- R6. Live races: decide whether render-only 3D is safe (section 9.10: yes, with conditions, last step).

### 2.2 Goals
- G1. One small, additive feed protocol (section 3), so a new mode is ~30 lines in the mode plus, at most, one new layer renderer in `view3d/`.
- G2. Per-class model modules load lazily, so a player who only ever uses the Opti never downloads the other eight.
- G3. A mode's own HUD, panels, coach, results, input and sounds are untouched and shared by both views (base spec 11.1).

### 2.3 Non-goals
- A rowing mode, oars (section 0.1). Swimming animation of people (people in water are floating heads with caps and a small bobbing body; no limbs).
- Live race 3D that changes the protocol, the clock, or the server. Any new network call. Any save-format change other than one additive settings key.
- Replacing 2D course-reading modes' teaching overlays one-to-one (school ghost arcs, rowschool ask-phase arrows): they get a 3D equivalent where it helps and **suspend to 2D** where 2D is the better teaching view (rowschool ask/explain, section 9.7).
- Real physics changes. 3D never writes to the sim.
- Time of day across the whole game (issue #27 weather): this spec adds only a fixed **night preset** that three activities need (nav night, halloween, Lucia). It is a per-activity constant, not a clock.
- Snow, rain, fireworks. Cosmetic particles other than spray/wake/jets/fog patches.

### 2.4 Anti-goals (must not happen)
- A change in what 2D draws or in any sim number (golden fixtures, section 11).
- three.js, `view3d/` or the true map on the 2D start-up path; any non-same-origin request; any `KOS.Track` call from 3D.
- Anything under `view3d/` or `tools/` referring to `docs/reference/photos` or tracing geometry from them. Geometry comes from OSM/true-map data and from the game's own numbers; looks from procedural canvas textures. (Class dimensions come from the game's `KOS.Boats` table and published class rules, never from photos.)
- A mode crash caused by 3D. The facade already contains every failure and falls back to 2D (`fail()`); new code stays behind it.
- A global "3D on" preference silently turning 3D on in a mode the player never tried it in (section 4.3).

## 3. Architecture additions (all additive; the base spec's feed keeps working)

### 3.1 Feed v2

Base feed (unchanged): `{venue, wind, boats, me, course, marks, state, assist, clsId, t, hud:{nextMark, place, raceT, noGo, laylines}}`. Live references, never copies. v2 adds optional fields. A mode that does not return them behaves exactly as today.

```js
inst.view3dFeed() -> {
  ...base fields...,
  family: 'sail'|'race'|'school'|'dock'|'rib'|'rowschool'|'nav'|'soslag'|'halloween',   // remembered-choice key (4.3)
  classes: ['opti','zest', ...],        // every boat class id that can appear during this run: models are preloaded before the first frame (6.2)
  boats: [...],                         // may change identity between calls (dock stages); the view prunes (3.4)
  layers: [ { type, ...live data } ],   // mode-specific items (3.2); array may change identity; each layer has a stable `key`
  cam: { default: 'chase', allow: ['cockpit','chase','tv'], focus: boatOrNull, force: 'tv'|null },  // 5.2
  suspend: false | true,                // true: 3D hands the frame back to 2D for now (rowschool ask phase); the facade toggles the canvases (4.4)
  mapWindow: { cx, cy, half } | null,   // minimap window when there is no course (nav chart box, dock basin, arena)
  night: () => 0..1,                    // 0 = day (default, absent), 1 = night preset (7.3)
  hud: { ...base, extra: () => ({ ...mode-specific read-outs for the 3D compass ribbon, optional }) },
}
```

`me` stays the player's physics boat (HUD, camera, sails). Watch role: `me` is the hidden anchor boat and `cam.focus` names the boat to follow (section 9.10).

### 3.2 Layers: one vocabulary, live references

A **layer** is `{key, type, list|data, opts}` where `list` is the mode's own live array (e.g. `S.items`, `S.marks`, `chain`) so nothing is copied or allocated per frame. `view3d/layers/<type>.js` exports `create(THREE, ctx) -> { update(layer, t, dt, waves, feed), dispose() }`. The view keeps a `Map<key, instance>`; a layer that disappears from the feed is disposed (same pruning rule as boats); an element that disappears from `list` is removed (renderers key their meshes by element identity in a `WeakMap`). Unknown layer types are ignored (a console warning in tests), so adding a mode never breaks an older bundle.

Vocabulary (each type is one small file; shared geometry helpers in `view3d/layers/common.js`):

| type | Element fields (from the mode, live) | Drawn as | Used by |
|---|---|---|---|
| `marks` | `{x,y,kind,label?,light?,scale?,heading?,r?,taken?}` kinds: `orange yellow pin committee finish port stbd safe cardN cardE cardS cardW special isolated swim` | Buoys (extends `marks3d.buoy`), pin/committee boats, IALA-A lateral cans (red port) and cones (green starboard), safe-water sphere (red/white), cardinal topmarks (N two cones up, E base to base, S down, W point to point; black/yellow bands), `light` text blinks (parser exported from `scenery.js parseLight` into `view3d/lights.js`) | sail timetrial, school, nav, rib marks, race (stays on `marks3d`, M1 only routes it through the same buoy builder) |
| `lines` | `{a:{x,y}, b:{x,y}, kind:'start'|'finish'|'path'|'gate'}` | Thin foam-white / orange / blue line on the water with end buoys; `path` (the 2D easy-assist ghost route) is a dotted line of small floats, assist easy only | sail timetrial, school, nav |
| `pickups` | `{x,y,kind,taken,ph,rot,pop?,xm?}` kinds `ring present bottle can bag ball crate duck pumpkin candle paddle bailer ...` | A floating, bobbing prop per kind (ring = torus of foam with four coloured floats; present = box with ribbon, colour `xm`; trash kinds = small procedural meshes; pumpkin = ribbed sphere with an emissive face; candle = jar with flame sprite). `taken` hides; `pop` (0..0.5) scales and fades | sail rings/cleanup/xmas, rib gear, halloween, nav swim rings |
| `zones` | `{type:'ring'|'disc'|'sector'|'box'|'poly', x,y,r|w,h,rot, color, dash?, active?, fill?}` | Flat translucent decals just above the water (`polygonOffset`, `depthWrite:false`), optional dashed rim; target rings, stop rings, park box, arena ring, slow zone, school heading sectors | school, rib, dock targets, soslag arena |
| `ropes` | `{a:{x,y,z?}, b:{x,y,z?}, slack, tension?, color?}` | A catenary/sagging ribbon between two points (a tube of 6 segments sampled with the same sag formula the 2D code uses, section 8) | rib towline, dock lines |
| `people` | `{x,y,kind:'swimmer'|'coach'|'mob'|'sup'|'flamingo'|'dockhand', heading, cap?, ph, state?}` | Low-poly figures: swimmer = head with cap and a bobbing torso under the waterline; coach = standing figure; mob dummy = orange vest + head; SUP = board + standing figure; flamingo = pool float | nav swim, school MOB, dock slip coach, rib rescue |
| `fixed` | `{x,y,z?,kind:'pole'|'bollard'|'cleat'|'mooringBuoy'|'fender', heading?}` | Mooring poles (black capped), cleats, mooring buoy with eye, fenders on hulls | dock |
| `vessels` | non-physics craft `{x,y,heading,speed,L,B,kind:'motor'|'fish'|'ferry'|'ship',color,name}` | Models from `boats/vessels.js` (6.5), wake by speed | rowschool, nav ferries |
| `jets` | a `KOS.Soslag` pool (`pool.jets`) plus the two boats | A hose ribbon per boat from the pool's parcels, droplets, splash rings, wet-crew tint (9.8) | soslag |
| `fog` | `{x,y,r,a}` | Low additive sprites at 0.6-3 m, drifting | halloween |
| `ghosts` | `{x,y,h}` | Translucent sheet-ghost figures (not boat models) with emissive eyes | halloween |
| `depth` | `{poly,d,sand}` shoals | Sand-coloured patch decals under the water surface and a tint request (7.1); the venue copy in the feed already carries them for the physics | nav depth |

Why a vocabulary and not mode-specific code in `view3d/`: the 3D bundle stays one directory with no knowledge of any mode's state, and the mode owns the one place (its feed) where it says what is on the water. This is the same split the base spec chose for boats.

### 3.3 `KOS.View3D` facade changes (`js/ui/view3d.js`, still classic, imports nothing)

- **`offer(host, activity, family) -> {on, extraButton, menuItem, bind(ctrl)}`**: the one helper every mode calls instead of copy-pasting the five hooks. `on` = `available() && eligible(host, activity, family)`; `extraButton` is `{id:'view3d', icon:'cube', labelKey:'view3d.btn.aria', key:'V'}` (appended **last** in `extraButtons`, so the Digit1-9 bindings of existing extra buttons do not shift, `input.js` l.625); `menuItem` is the portrait-menu entry; `bind(ctrl)` registers `ctrl.on('view3d', ...)`. `sail.js` and `race.js` are migrated to it in M1 (their behaviour does not change; the old inline code is deleted, not kept).
- **`eligible(host, activity, family)`** becomes a table (section 10), pure and tested. The Opti-only line and `race.js` l.444's `clsId === 'opti'` are removed.
- **`set(on)` writes the remembered choice per family** (4.3).
- **`frame(alpha)`**: `if (feed.suspend) return false` before drawing; the facade then shows the 2D canvas for that frame and toggles the `v3d` class (4.4).
- **`cam()`** resolves: stored per-family choice > `feed.cam.default` > `'cockpit'`; `feed.cam.allow` filters the C-key cycle (the camera chip shows only allowed cameras).
- **Optional instance hook `inst.view3dReturn2D()`**: called by `back2d()` instead of the generic `scene.follow(inst.boat)` when present. Needed by dock (`scene.follow(cam)` proxy), rowschool (`camT` proxy) and soslag (follow/fit cameras), where "follow the boat" is wrong (4.4).

### 3.4 `view3d/index.js` changes
- **Pruning.** After posing, every `views` entry whose boat is not in `f.boats` is disposed and deleted. Also dispose their wake/spray.
- **Feed-driven classes.** `create()` reads `feed().classes` (fallback: the classes of `feed().boats`) and awaits `registry.preload(ids)` before the first frame; the "Loading 3D" chip already covers the wait. A boat of an unloaded class (should not happen) draws the generic model for that frame and triggers a preload.
- **Layers** (3.2), **night** (7.3), **camera hints** (5), **minimap window** (`feed.mapWindow` before `course`, then 300 m around the player as today).
- **Venue changes.** The scenery is built once from the venue the feed has at `create()`. All venues share one global frame and `makeVenue` copies the same coast/islands/breakwaters (`world.js` l.425-445), so **scenery is venue-independent**; only `isLand` queries (camera TV vantage) and the water depth tint read the venue. M1 makes both read `feed().venue` every call (they already do for `isLand`), and the depth tint reads the *current* venue so nav's shoal copy and dock's basin show correctly. A node test asserts the scenery data layer is identical for all four venues.
- **Coverage.** The baked scenery covers game x -1700..3200, y -2400..1950 (meta.coverage). That includes bay, pier, harbor and the near half of the sound venue (races at the sound start near x 3750 are partly past the east edge); beyond it only the horizon ring is drawn, as in base spec 7.3. Nothing to do; the credit line stays on.

### 3.5 Size and loading budget
`view3d/` is capped at 2.5 MiB raw by `test-view3d.js` and sits at 2.29 MiB. Eight more class models, the vessels and the layers will not fit in 0.2 MiB. **(designer's call)** raise the cap to **3.25 MiB** in M1 (the directory is never precached and is fetched lazily; the cap exists to catch accidents, not to protect installs) and make every class module and every layer module a **dynamic `import()`** so the cost to a player is only what their run uses. `tools/gen-precache.js` keeps `view3d/` outside the install precache and the `view3d/manifest.json` warm list simply grows (the warm step fetches every file, once, after the first successful 3D open).

## 4. Facade behaviour decisions

### 4.1 Eligibility (summary; full table in section 10)
Available = base gate (http, true map, WebGL2, Perf level >= 1, memory > 2 GB, Settings switch). Eligible = the mode+kind+class is in the table **and** the class has a registered model. Live play is eligible only when the viewer's own device has 3D available and the player has opted in per family (9.10). A class with no registered model (impossible after M3) never shows the button; the generic model is a development fallback only.

### 4.2 Button placement
`extraButtons` entry in modes with `layout: 'sail'` or `'rib'` (sail, race, school, dock, rib, nav, soslag, halloween: all have `.kc` controls). **rowschool uses `layout: 'none'`**: it has no `.kc`, so M11 gives it a small round 3D chip in its own HUD corner (class `v3d-chip-btn`, `css/view3d.css`) plus the portrait-menu item and key V; the builder checks that `input.js` does not render extra buttons for `layout:'none'` before deciding between chip and `extraButtons`. Portrait phones get the `host.menuItems` entry as in race/sail today (`app.js` l.449 shows mode items only in portrait); every mode that adds the button also sets `host.menuItems` via `offer().menuItem`.

### 4.3 Remembered choice: per family, default off **(designer's call)**
Today `settings.view3d` is one boolean: "start in 3D". With nine families that would put a kid who left 3D on in a race straight into a navigation exam in 3D without asking. New additive settings key `view3dBy: { sail?: bool, race?: bool, ... }`. Rules: `wanted(family)` reads `view3dBy[family]`; when `view3dBy` is absent the legacy boolean seeds **only** `sail` and `race` (the two families that already had 3D), so nothing changes for existing players; every new family starts in 2D until the player taps 3D there once. `set(on)` writes `view3dBy[family]`. `settings` sync (`KOS.Storage`, device sync) carries the map like any other key; `view3dQ` (quality) stays device-local and unsynced. Storage `loadSettings` normalises: only booleans for known family ids.

### 4.4 Suspend and return-to-2D
`feed.suspend === true` (rowschool ask/explain, section 9.7) makes `View3D.frame()` return false: the mode draws its own 2D scene on `#game-canvas` while the WebGL canvas is hidden (`v3d` class removed, `body.v3d-on` kept so the button still reads "2D"). When `suspend` turns false the facade re-adds the class and 3D resumes with no reload. `back2d()` (leaving 3D by tap or by suspend) calls `inst.view3dReturn2D()` when the mode provides it, else the current follow/resize/render-one-frame sequence.

## 5. Cameras

### 5.1 Per-class eye points and chase distance
Cockpit eye point is the model's `view.head` (boat-local metres above the waterline, -Z bow, +X starboard). Baselines at hike 0; the pose function moves them with `b.hike` and the tack side like `createCockpitBody` does for the Optimist (shift to windward, drop when hiking, duck during a tack):

| Class | Helm position | `head` (x, y, z) at hike 0 | At full hike | Notes |
|---|---|---|---|---|
| opti | sits on the thwart | 0.42 side, 0.95, +0.42 | existing | unchanged (`createCockpitBody`) |
| tera | sits on the side deck | 0.45, 1.00, +0.55 | 0.78, 0.82, +0.60 | |
| ilca | hikes from the windward deck, hiking strap | 0.50, 1.10, +0.70 | 1.05, 0.85, +0.75 | helm only, mainsheet in hand, tiller extension |
| zest | helm aft on the side deck | 0.50, 1.05, +0.95 | 0.85, 0.90, +1.00 | crew forward, jib sheet |
| feva | helm aft | 0.50, 1.05, +0.95 | 0.88, 0.88, +1.00 | crew on the other end of the thwart |
| 29er | helm hiking at the aft rail | 0.60, 1.15, +1.10 | 1.20, 0.80, +1.15 | crew on the trapeze wire |
| hboat | helm on the cockpit seat / windward coaming | 0.55, 1.55, +1.45 | 0.75, 1.45, +1.50 | keelboat, hike barely moves it |
| j70 | helm on the windward rail aft | 0.70, 1.45, +1.55 | 0.85, 1.35, +1.60 | |
| rib | stands/sits behind the console | 0.0, 1.55, +0.35 | n/a | `b.planing` raises pitch; eye rises 0.1 m when planing |

Chase camera: base spec 10 is 6 m behind and 2.2 m up for a 2.3 m Optimist. It becomes `dist = clamp(2.6 * L, 6, 1.8 * L + 4)` and `height = max(2.2, 0.35 * L + 1.4)` (Optimist unchanged at 6.0 m and 2.2 m; H-boat 18.9 m back and 4.3 m up; RIB 12.5 m and 3.1 m), the look-at point moves forward by `L / 6`, and the hull keeps about the same share of the screen at every size. `NEAR` per camera is unchanged. The water clamp (`MIN_ABOVE_WATER` 0.9) stays; a RIB at speed raises it to 1.3 so the camera never sits in its own spray.

TV camera: unchanged (windward/side vantage, re-chosen every 20 s, never on land); in modes without a course it frames the player plus `cam.focus` (a target ring, the dock berth, the opponent) instead of the start line: `feed.cam.frame` is an optional `() => {x,y}` the TV camera blends with `me` at 0.4.

### 5.2 Per-mode default camera and allowed cameras
| Family | Default | Allowed | Why |
|---|---|---|---|
| sail, race, halloween, soslag | cockpit | all | as today |
| school | cockpit | all | lessons are about feeling points of sail |
| dock | chase | chase, tv, cockpit | berthing needs to see the hull and the jetty edge; cockpit hides both |
| rib | chase | chase, cockpit, tv | towing needs the line and the dinghies behind |
| nav | cockpit | all | lights and buoys are seen best from the helm; chart is the minimap |
| rowschool | tv | tv, chase, cockpit | situations are read from outside; cockpit allowed in the "sail it" phase |
| live watch | tv | tv, chase | no own boat |

The default applies only until the player picks a camera in that family; the pick is stored as `view3dCamBy[family]` (additive, same rules as 4.3); `settings.view3dCam` remains the fallback for families without a pick and is what sail/race keep using.

## 6. Boats

### 6.1 Contract (extends base spec 9, nothing removed)
`registry.register(classId, def)` with `def = { build(THREE, opts) -> BoatView, dims, preload? }`. `BoatView` as today: `{root, update(b, dt, ctx), head, tiller, setHull, setSailNo, setGhost, dispose, pose, slam}` plus two optional members: `crewOf(i)` (so a mode can ask for the helm pose) and `setCrewMood(state)` (cosmetic: 'normal'|'swamped'|'capsized'; used by rib rescue). New in `registry.js`: `preload(ids) -> Promise` using dynamic `import('./' + file)` per class (`tera.js`, `ilca.js`, `zest.js`, `feva.js`, `skiff29.js`, `hboat.js`, `j70.js`, `rib.js`, `vessels.js`), `has()`, `loaded()`, and the generic fallback while loading. `opti.js` stays as is (it is the reference model and is statically imported); the base spec's `make(b, opts)` keeps its signature.

`ctx` gains `{ night, crewPose }`; nothing else changes. Boats read **only** physics fields: `x y heading speed heel boom awa aws twa tack hike rudder jib jibAng board spinnaker spiCollapsed capsized planing throttle power wakeSize colors sailNo name crewNames moored swamp(water)`. (Live remote boats get the same fields from the local `KOS.Physics.step` plus the sender's x/y/heading/heel/capsized, `race.js applyRemotes`.)

### 6.2 Shared kit: `view3d/boats/kit.js` (new, statically imported by every non-Opti model, ~12 KB)
- `loft(stations)`: a hull from a small table of stations `[{f, half, keel, sheer}]` (the same idea as `opti.js halfBeam/keelY/sheerY`) with an inner liner and a water-mask polygon (`hullOutline`) so the surface never pokes through the cockpit; keelboats additionally get a coachroof and a keel fin below the waterline (visible only when the hull rolls).
- `sail(shape, camber)`: a cambered, twisting triangular/quad sail from the Optimist's code path generalised: luff on the mast, leech flutter from `sailState().flog`, `luff` shaking, `depth` camber, telltales; `jib(...)` with its own sheet angle `b.jibAng`, backing when `b.jibLuffing`; mainsail battens on keelboats.
- `kite(kind, areaM2)`: spinnaker (symmetric, `hboat`) and gennaker (asymmetric, `feva`, `29er`, `j70`) as a 14 x 10 vertex cloth patch. State: `b.spinnaker` false = packed (not drawn; a bag on the foredeck for the 29er/Feva/J70 bow area), true and not `spiCollapsed` = full (inflated bulge, flying forward and to leeward of the bow), true and `spiCollapsed` = collapsing (vertex noise, folds, half deflated). Flying side follows `b.tack` (asymmetric: from a pole/bowsprit to windward of the forestay; symmetric: pole to windward, sheet to leeward). Kite colours: Feva yellow gennaker (`colors.trim` lime hull stripe), 29er purple/red, J/70 white/red head panel with a white X (the game's own colour notes in `boats.js`).
- `crewFigure(opts)`: a simple articulated figure (hips, torso, head with helmet or cap, upper/lower arms and legs from `stretch()` cylinders, buoyancy-vest colour from the class `trim`) used for AI crews and for every crew member of the player's boat except the helm's own body in cockpit view, which uses a generalised `createCockpitBody(group, pose)` (see 6.4).
- `numberTexture(text, trim, back)`: the Optimist sail-number canvas texture generalised (class letter + number; J/70 "X" head panel; hull/bow numbers on the RIB tube).
- Detail tiers like Opti: `ctx.quality.aiDetail`: `'full' | 'lod120' | 'low'`; every model has a `lowModel` (hull box + one sail triangle, under 40 triangles), used for AI beyond 120 m at med/low and for every AI at low. Flat-shaded materials, no textures except numbers and a procedural non-skid deck canvas.

### 6.3 The nine classes: dimensions, rigs, crew

Every number below is checked by a test against `KOS.Boats` (`length`, `beam`, `sailArea`, `crew`, `hasSpinnaker`, `hasJib`, `jibShare`, `trapeze`, `keel`, `motor`) and against the rig table (section 12.2). Mast heights and boom lengths are **approximate published class values** (rounded; the builder adjusts the luff/foot so that the modelled sail area matches `cls.sailArea * (1 - jibShare)` and `cls.sailArea * jibShare` within 8 percent; the game's sail areas are the contract, not the brochure). No photographs are consulted.

| id | Hull (L x B, game) | Rig modelled | Mast above deck (approx) | Boom (approx) | Kite | Crew and poses |
|---|---|---|---|---|---|---|
| opti | 2.31 x 1.13 (done) | sprit-rigged main | 2.36 (done) | 2.0 (done) | none | existing |
| tera | 2.87 x 1.22 | una (cat) rig, one-piece sail, rounded pram bow | 3.4 | 2.1 | none | 1 sailor, sits on the side deck, hikes with the strap; tiller extension |
| feva | 3.64 x 1.42 | Bermudan main + self-tacking-style jib (jib sheet from `b.jibAng`) | 4.9 | 2.5 | asymmetric gennaker, bowsprit that telescopes out when `b.spinnaker` (area about 1.0 x sailArea) | 2: helm aft, crew forward on the opposite end of the thwart; both hike; crew moves to the bow to hoist when the kite goes up |
| zest | 3.50 x 1.42 | Bermudan main + jib, wide stable hull, self-bailers | 4.6 | 2.3 | none (`hasSpinnaker: 'none'`) | 2 seated on the side decks, helm aft, crew forward |
| ilca | 4.23 x 1.39 | una rig, two-piece mast with bend, sail with a clear window panel | 4.9 | 2.9 | none | 1 sailor hiking hard from the windward deck, feet under the strap, mainsheet and tiller-extension in hand; `b.hike` drives the lean out to 1.05 m |
| 29er | 4.45 x 1.77 | Bermudan main + jib, tall rig, skiff hull with wide wings | 6.0 | 3.1 | asymmetric gennaker on a retractable carbon pole (about 1.0 x sailArea) | 2: helm hiking aft; **crew on the trapeze**: a wire from the hounds to a harness hook; body leaning out about 1.3 m beyond the gunwale, feet on the rail; `b.hike` 0 = crew in the boat (clipped off), 1 = fully out; during a tack the crew comes in and out over 1.1 s |
| hboat | 8.28 x 2.18 | masthead sloop: main + jib (jibShare 0.35), fin keel + spade rudder (below water), small cabin top, lifelines none, cockpit with coamings | 9.5 | 3.4 | symmetric spinnaker on a pole (about 1.1 x sailArea) | 3: helmsman at the tiller aft, one on the jib sheets, one amidships; the two crew sit on the windward side deck / coaming (heel is 18-38 deg, so they lean out ~0.5 m, no trapeze) |
| j70 | 6.93 x 2.25 | masthead sloop, tall mast, big roach main, jib, retractable bowsprit | 9.4 | 3.4 | large asymmetric gennaker (about 1.7 x sailArea, `spinnakerBoost` 1.3) | 4: helm aft on the windward rail with tiller extension, main trimmer, jib trimmer, bow person; crew sit along the windward side deck; the bow person goes forward downwind and works the kite |
| rib | 4.8 x 2.1 | motor, see 6.5 | n/a | n/a | n/a | helm (and optional coach passenger) behind a console |

Sail numbers/colours: hull from `b.colors.hull`, deck `colors.deck`, sail cloth `colors.sail`, trim/tape `colors.trim`; the number texture reads `b.sailNo` (the same string 2D prints on the sail). Races give each AI boat its own colour already.

Capsize and turtle: `b.capsized` lays any dinghy on its side (existing `hullPose`); the 29er and Feva additionally get a "turtle" variant when `capsizeT` exceeds the class `recoverTime * 0.5` (the physics has no inverted state; this is a visual-only extension: roll to 170 deg, mast pointing down, crew heads in the water beside the hull). Keelboats (`canCapsize: false`) never capsize; at maximum heel their sails flog.

Sail-state mapping for new rigs reuses `rig.sailState(b)` (boom, luff, flog, depth, stall). Jib: `b.jib`, `b.jibAng`, `b.jibLuffing`, `b.jibStalled`. Daggerboard `b.board` (0..1) lowers/raises the visible board in dinghy cockpits (cosmetic, Opti has this already).

### 6.4 Player's body per class
`createCockpitBody(group, spec)` is generalised: `spec = { seat, hip, legs, handsAt: {sheet, tiller|wheel}, hikeLean, trapeze? }` per class table. First person shows legs, gloves and arm sleeves (layer 1 stays hidden from the cockpit camera as today). The helm of a two-crew boat is the player; the other crew are `crewFigure`s whose poses follow `b.hike`, `b.tack`, `b.spinnaker` and `b.maneuverT` (a two-second "crew changes sides" animation after tack/gybe). Crew `crewNames` from the physics boat label nothing in 3D (no text over heads; names stay on the 2D/panel side).

### 6.5 RIB, power vessels, people
`view3d/boats/rib.js`: orange tubes (`colors.tube`) of two tapered sausages joined at the bow, black strake, a GRP floor, a console with a wheel and throttle lever, a small windscreen, a 50-60 hp outboard on the transom with a propeller shroud (the leg tilts in `b.throttle < 0` and trims with `b.planing`), a bow handle and towing post, "KØS 1" on the tube from `b.sailNo`. Pose: heel from `b.heel`, pitch up by `min(0.16, speed/28 * 0.25)` while planing; the wake system (existing `effects.createWake`) gets `ctx.big = true` for the RIB (wider arms, longer trail) and a prop-wash patch behind the stern while `b.throttle != 0`; the existing spray emitter fires from both bow tubes at speed. Engine sound is untouched (mode's `KOS.Audio.engine`).

`view3d/boats/vessels.js` (non-physics craft from `rowschool` and `nav` ferries, fed through the `vessels` layer): four models by `kind`: **motor** (7 m open day-cruiser, cabin forward, colour from `color`), **fish** (5.6 m clinker fishing boat, wheelhouse aft, nets on the foredeck), **ferry** (60 m Øresund-style double-ended passenger/vehicle ferry: white hull, blue funnel band, car deck, bridge at both ends), **ship** (70 m coaster: dark hull, white superstructure aft, two cranes). Bow wave and wake by `speed`; running lights at night (red port, green starboard, white masthead, white stern). Dimensions come from the mode's own `L` and `B` (rowschool `KIND` table, nav `S.ferries` 110 x 20 m), so the model is scaled to the data.

`view3d/layers/people.js`: swimmers (head, cap colour from `cap`, torso bobbing at the waterline), SUPs, the flamingo float, coach and dock-hand standing figures, the MOB dummy (orange vest). Procedural, low-poly, no faces.

## 7. World-level additions

### 7.1 Water tint by venue depth
`ocean.js` already tints by `depthAt`. M1 makes the lookup read the feed's current venue (not the one at creation) and re-bake the 1-D lookup when the venue object changes; nav's shoal copy and dock's basin then show.

### 7.2 Mode-laid marks
`marks3d.js` currently builds once from `feed.course`. M5 splits its buoy/committee/line builders out as `view3d/layers/marks.js` and `lines.js` (the race path calls the same builders, so the race look is pixel-for-pixel unchanged, asserted by a draw-call-and-triangle count test on the same fixed pose), and the `marks` layer handles add/remove at runtime (school drops marks, rib lays marks, nav builds all its marks up front).

### 7.3 Night preset (needed by nav night, halloween, Lucia)
`feed.night()` returns 0..1 (nav `night` kind: constant 1; halloween and Lucia: 1; others: absent). At night: sun elevation -8 deg (Sky renders dusk to dark), sun light intensity x0.05, hemisphere x0.25 with a blue tint, fog colour dark blue and denser, a faint moon directional light (x0.18) so hulls keep some shape, a **star field** (800 `Points`, high/med only), the water's sun reflection replaced by a soft moon streak, **lights**: every `marks` element with `light` text blinks per `parseLight` (period, on-time) with an emissive lamp plus an additive glow sprite (no real PointLights, any preset); boats carry **navigation lights** (red port, green starboard, white stern; class `rib` and keelboats also a white masthead/steaming light) driven by `night > 0.3`; the scenery's lights (`scenery.js` lights, chimney aviation lights) get a glow sprite; building windows use the lit variant of the window texture. A **lantern light** (`ctx.lantern`: radius 24 m, warm, one `PointLight` at high/med, a glow sprite + vignette at low) follows the player boat in halloween/Lucia (the 2D "lantern circle"). Mapping to presets: high = everything; med = no stars, one PointLight; low = no stars, no PointLight, sprites only. Reduced-motion stops blinking only for `Q`/`VQ`-type fast flashes by holding them at 50 percent (a safety courtesy to photosensitive players, same spirit as `reducedMotion`); `Fl 3s`-class slow flashes keep blinking.

## 8. Logic that must be split from drawing (and how 2D stays identical)

Same approach as race.js (base spec 6): behaviour stays in the mode; a small **pure** helper is extracted, the 2D drawing code is changed to call it with **no change in numbers**, a **golden fixture** is captured from the old code BEFORE the edit (committed alone), and a node/Playwright test proves equality after. The rule of thumb: 3D reads state; only *geometry that today exists solely inside a `draw*` function* is extracted.

| Mode | What is extracted | Why | Fixture |
|---|---|---|---|
| `rib.js` | `ropeGeom(chain, boat, AS)` -> `[{A, B, mid:{x,y}, sag, slack, q}]` from `drawRopes` (stern/bow points, `slack`, `sag = sqrt(slack*L)*0.42*(+-1)`, tension fraction `q`, the 70 Hz jitter amplitude as a value) | The 3D tow rope needs the same sag/tension colour without re-deriving it | Capture, in Playwright, `ropeGeom` inputs and the (A,B,mid,q) the old code computed for a scripted tow of 3 dinghies at 6 times |
| `school.js` | `zoneInfo(z)` -> `{h1,h2,hm,inside,key}` (sector headings, `inside` test with `tol`, point-of-sail key) and `turnInfo(tr)` -> `{a0, sweep}` from `drawZone`/`drawTurn` | 3D shows the heading sector as a compass-ribbon wedge and a floating arc; it needs `inside` and `key` | Capture for each lesson the first `zone()` and `turn()` of each step with the boat at fixed headings |
| `dock.js` | `targetZones(sg)` -> the tolerance rectangles/ellipses `drawTarget` draws (alongside, box, stern, buoy), and `ropeShape(r)` (state, tip point, retract factor) from `drawRope` | 3D draws the berth outline decal and animates the thrown line from the same numbers | Capture per dock activity the zone numbers at stage start |
| `soslag.js` + `js/core/soslag.js` | `KOS.Soslag.streamEnd(j, wind, target)` from `endPoint()` (the stream's flown-on end point and its time) | 3D stream end and impact placement | Seeded sim (seed 11, 20 s), record `endPoint` outputs every 0.5 s with the old function, assert the new core function returns equal values (1e-9) |
| `nav.js` | `lightCharacter(text)` (already pure in `scenery.js parseLight`; moved to `view3d/lights.js`; nav keeps its own phase calculation for the sector colour, which is state, not drawing) | one parser for scenery and marks | `parseLight` truth table from the current scenery tests, unchanged |
| `rowschool.js` | none (NPC vessels are plain `{x,y,heading,speed,L,B,kind,color}` objects already; replay/ask phases are state) | | |
| `halloween.js`, `sail.js` (all kinds), `rib.js` (missions) | none: items are plain arrays (`S.pumpkins`, `S.items`, `optis`, `items`) | | |
| `race.js` | none for single-player; live play/watch need only the feed (9.10) | | existing `racecourse`, golden fixtures remain the guard |

Every extraction step is a **pure refactor commit** inside the step that needs it, preceded in the same step by a separate "capture fixture" commit. 2D equality is then proved by: the fixture-equality test, `node tools/run-tests.js core` (physics unchanged), and `smoke` (every activity starts and runs headless). If a fixture cannot be captured faithfully the extraction is dropped and 3D recomputes the geometry itself in `view3d/` (a documented duplicate guarded by a numeric test), never by editing 2D numbers.

## 9. Per mode

For each mode: eligibility, `view3dFeed`, 3D items (layers), splits (section 8), cameras, HUD reuse, tests. Common to all: the mode adds `const v3 = KOS.View3D && KOS.View3D.offer(host, activity, family)` near its `ctrl` creation, appends `v3.extraButton` last, `host.menuItems = (host.menuItems || []).concat(v3.menuItem)`, `v3.bind(ctrl)`, `render(alpha) { if (!KOS.View3D || !KOS.View3D.frame(alpha)) { ...its 2D draw... } }`, `KOS.View3D.attach(inst, host)` at the end of `create()` when `v3.on`, `detach()` first in `destroy()`, `resize()` in `onResize()`, and `KOS.View3D.text(...)` in its `floatText`. Common feed fields: `venue wind boats me state assist clsId t family classes` as in 3.1.

### 9.1 `sail.js` (kinds `free`, `rings`, `cleanup`, `timetrial`; presents/xmas variants of rings; heavy free-sail; RIB free-sail)
- **Eligible:** all four kinds, every class including `rib` (sail free-sail RIB exists, `isRib`). `P.theme === 'xmas'` rings too.
- **Feed:** extend the existing `view3dFeed`. `boats: [boat]`; `family: 'sail'`; `classes: [clsId]`; layers per kind:
  - `free`: none (course null, as today). Goals panel is DOM and unchanged.
  - `rings`: one `pickups` layer on `S.items` (kind `ring`, or `present` with colour `xm` for xmas; the xmas finale `star: true` item is a present with a gold star topper); `pop` drives the collect animation (the `S.pops` list becomes a second `pickups` layer with `taken:true` + `pop`); `S.combo` stays HUD.
  - `cleanup`: `pickups` on `S.items` with kinds `bottle can bag ball crate duck` (small floating meshes, `rot`, bob).
  - `timetrial`: `marks` layer from `S.marks` (m1, m2 orange, pin, committee boat with `heading`), `lines` layer from `S.lines` (start/finish line; the easy-assist `pathLine`); `hud.nextMark()` from `S.course[S.leg]` (`type:'mark'` -> `m`; `type:'line'` -> the line midpoint, `kind:'start'|'finish'`).
  - `hud.noGo()` for easy assist reads the same condition as the 2D target arrow; `hud.laylines()` null.
- **Items:** the pickups table in 3.2; xmas snow is a non-goal.
- **Splits:** none. `drawItems` is pure drawing of arrays that exist in `S`.
- **Cameras:** default cockpit; for `rib` free-sail default chase (`cam.default` from the class).
- **HUD reuse:** count, timer, goals, coach, intro card unchanged; trim indicator only when `!isRib`; 3D target arrow replaces `drawTargetArrow` using `target()` (sail's existing function returning `{x,y,color}`): `feed.hud.nextMark()` returns it for pickups too (label null).
- **Tests:** extend `test-view3d-modes`: for each kind, start the activity in 3D, advance, assert layer element count equals `S.items.length` (live reference), collect one item through the autopilot hook and assert the 3D element hides, 2D state identical at 0 and 600 steps with and without 3D (the same scripted-input trace as the base suite).

### 9.2 `race.js` single player (series `opti tera feva zest ilca 29er hboat j70`, all courses, both venues)
- **Eligible:** every class with a model, not live. Remove the `clsId === 'opti'` clause at l.444.
- **Feed:** exists; add `family: 'race'`, `classes: [clsId]` (all AI boats are the player's class). Nothing else.
- **Items:** course marks, lines, committee boats as today. Fleets of up to 11 boats of one class share one geometry per class (instanced hull+sail at `low`); wake/spray emitters follow the existing preset caps (`aiMax`).
- **Splits:** none (the RaceCourse extraction already happened).
- **Cameras:** default cockpit; TV frames the start line before the gun (existing). Chase scales with the class (5.1).
- **HUD:** as today (race panel, penalty card, board are the mode's DOM).
- **Tests:** per class: the S8-style acceptance (marks at `course.marks` positions, sails follow `boom/awa`, finishing boats park, hidden boats skipped), a ghost boat is translucent at med/high only, the keelboats/J70 never capsize visually, and the trapeze crew is out on the 29er when `hike = 1`.

### 9.3 `school.js` (lessons `steer`, ..., triangle, figure-of-eight, man overboard, ...)
- **Eligible:** all lessons, boat = the lesson's class (any sailing class; the RIB never, `school.js` l.381 forces a sailing class).
- **Feed:** `boats:[boat]`, `family:'school'`, `classes:[clsId]`; layers: `marks` on `S.marks` (live: `mark()`/`dropMark()` add and remove), `lines` on `scene.lines`/`L.lines`, `zones` for the current step's `target()` (ring `dashed` for passing, `stop:true` = green filled disc, label dropped in 3D) and for the MOB `S.dummy` a `people` element `kind:'mob'` with the target ring. The step's `zone()` (heading sector) and `turn()` (turn arc) go to the **compass ribbon**: `hud.extra()` returns `{sector:{lo,hi,side,inside,key}, turn:{to,dir}}` from the extracted `zoneInfo/turnInfo`; `hud.js` draws a green wedge on the ribbon (inside = green) and a gold arc marker; no world-space fan in 3D (it is unreadable from a cockpit).
- **Splits:** `zoneInfo`, `turnInfo` (section 8). `drawEight` (figure-of-eight guide): the guide is `L.guide === 'eight'` with a geometry computed in `drawEight`; M5 reads the lesson's `eight` marks only if they exist as data, otherwise renders the eight as a dotted `lines` path built from the same constants through an extracted `eightPath()`; the builder decides after reading `drawEight` and records which in the step report.
- **Cameras:** default cockpit.
- **HUD:** the school card, step panel, coach Ida, praise flashes are the mode's DOM. The 2D `drawScreen` overlays (edge arrows) are replaced by the 3D off-screen arrow fed from `target()`.
- **Tests:** for three lessons (steer, a point-of-sail one, MOB) the 3D layer set matches the 2D state at step boundaries; `zoneInfo`/`turnInfo` fixture equality; the MOB dummy element exists and moves with `S.dummy`.

### 9.4 `dock.js` (stages `dock`, `box`, `stern`, `buoy`, `slip`, `leave`; venue `pier`; Optimist, Zest, H-boat, RIB; neighbours opti/zest/feva/hboat/rib)
- **Eligible:** all dock activities, boat from the activity (opti, zest, hboat, rib), true map only. The dock plan is already true-map (step 6 of the true-scale spec, `dockPlan` in `world.js`/overrides).
- **Feed:** `boats: [boat].concat(moored)` computed per call (moored boats are re-created at every `setupStage`; M1 pruning disposes the old models), `family:'dock'`, `classes` = the player's class plus every neighbour class of every stage (known up front from `stages[].moor[].cls`, so models preload), `cam: {default:'chase'}`, `mapWindow` = the basin bounds (`venue.bounds`, ~480 x 340 m is too wide: the plan's stage target +/- 70 m), layers:
  - `fixed`: `poles` (box-berth poles, `{x,y,kind:'pole'}`), `cleat`s (`sg.cleat`, `sg.cleat2`), the mooring buoy (`sg.buoy`, kind `mooringBuoy`, with a pick-up loop that the boat hook animates when `S.step==='hook'`), and `fender` entries on both the player (`fenders(ctx, boat, side, S.fenderHit)`, side = `sg.target.side`) and the moored hulls (not on RIBs, as in 2D).
  - `ropes`: the moored boats' two lines each (2D `drawUnder` `rope()` from `local(side*beam*0.42, +-len*0.3)` to the jetty cleat points, sag 0.3), the player's `S.rope` and `S.rope2` with their states (`fly` thrown, `made`, `retract`); 3D animates the throw from the same `r.t` fraction (extracted `ropeShape`).
  - `zones`: the berth target outline and tolerance decal (extracted `targetZones`), shown only in easy and normal assist as in 2D; the ghost approach path (`easy`) as a `lines` `path`; the gate line for `leave` stages.
  - `people`: the coach on the slip stage (`S.coach.state` `wait|wade|aboard`) as a standing figure wading to the RIB; an optional dock-hand at the cleat on easy.
  - Crash gulls and splats stay 2D-only; `View3D.text()` handles the float texts; a crash plays a short white splash ring in 3D at the bump point (`S.splats` read-only).
- **Real jetties and the box row:** the stage targets come from `faceOf(face)`/`facePt(f, s, off)` of `dock.js`, which read `KOS.World.global.jetties` (ids A, C, M5 in the true map) and the berth comb: the same data `scenery.js`/`club.js` use for the jetty decks (`deckIds`). Neighbour boats are placed from `sg.moor[i].pose` and lie *at* those decks. Test: every stage target point (alongside, box, stern, buoy, slip) lies within 0.6 m of a drawn deck edge or, for the buoy, in open water; and no moored hull overlaps a deck polygon (node test on `sceneryData` plus `dockPlan`).
- **Splits:** `targetZones`, `ropeShape` (section 8).
- **Cameras:** default chase, so the hull and the jetty edge are both visible; the DOM speed meter, distance and the big action button (Kast tovet / Tag bøjen / Hop om bord) are unchanged. The chase look-at blends toward the berth target within 4 hull lengths (`cam.frame`).
- **HUD:** dock meter, warn banner, action button, coach: DOM, shared.
- **Tests:** per stage kind one 3D run (autopilot hook): neighbour models exist for each `moor` entry and are pruned at the next stage; the rope layer count matches `S.rope/S.rope2` states; the berth-on-deck geometry test above; fixture equality for `targetZones`.

### 9.5 `rib.js` (missions `learn`, `tow`, `rescue`, `marks`, `coach`, `gear`, `storm`; venues bay, sound; player `rib`; AI/NPC optis)
- **Eligible:** all missions, always the RIB.
- **Feed:** `boats: [boat].concat(optis, fleet)` (dynamic: the arrays change as dinghies join the chain or reach home; hidden ones skipped via `hidden`), `family:'rib'`, `classes: ['rib','opti']`, `cam:{default:'chase'}`, layers:
  - `ropes`: the towline (`ropeGeom(chain, boat, AS)`: lead stern to next bow, `slack`, `sag`, tension colour white/amber/red, tangle knot when `S.foul`), `drawRopes` extracted.
  - `zones`: the slow zone polygon (`SLOW` anchor, bay only) as a translucent amber area with a dashed rim, the `PARK` box (green), the `HOME` ring, the GPS targets of `marks`, the red wake-warning pulse when `S.overT > 0.15`, the hold rings (`drawHoldRing`: `S.holdT / fix` progress as a growing ring), the glow ring on free dinghies waiting for a tow (`o.state === 'free'`).
  - `marks`: `fleet`/`marks` (race marks laid by the player: the falling mark (`falling`) is a mark with a `drop` height animation), the committee boat.
  - `pickups`: `items` (gear: paddle, bailer, ... `kind`, `rot`, drift) with the 2D `state` (`drift|taken`).
  - `people`: **rescue**: for each capsized opti (`o.capsized`) a sailor in the water beside the hull (`kind:'mob'` styled as a kid in a vest, `heading` by the boat) and during `hold` the sailor climbing the board (a simple raise animation keyed on `S.holdT`); `swamp`: `o.water` renders as water sloshing in the hull (`BoatView.setCrewMood('swamped')` sinks it by `0.18 * water` and tints the interior blue).
  - Storm: `night` stays 0, but `feed.sky` (extension of `feed.night`) carries `{dark: S.time/T, flash: S.flash}` so the sky darkens toward the squall, the squall flash is a one-frame light burst (the 2D `thunderT`), wind-streaked water via the existing wave amplitude (`waves.set` on `wind.base`, which the squall already raises); no new asset.
- **Splits:** `ropeGeom` (section 8). Missions' `draw`/`drawScreen` closures stay 2D.
- **Cameras:** chase default; cockpit is the helm at the console; TV frames the RIB plus the nearest target (`cam.frame` = `M.target()`).
- **HUD:** mission card, step text, gas/throttle controls, `HJÆLP OP` button, minimap: shared. The minimap uses `mapWindow` (the mission area) when there is no course.
- **Tests:** tow mission: the rope layer has one element per chain link with `slack>0` when the chain is slack and `q` crosses the colour thresholds under load; rescue: capsized dinghy -> sailor element; storm: sky `dark` follows `S.time/T`; RIB model pose: pitch up when planing; fixture equality for `ropeGeom`.

### 9.6 `nav.js` (kinds `buoys`, `channel`, `swim`, `cardinal`, `compass`, `night`, `depth`, `ferry`; venues harbor, sound, bay)
- **Eligible:** all kinds, the player's sailing class (the RIB maps to opti/hboat inside the mode, `nav.js` l.304).
- **Feed:** `venue` is the mode's **modified copy** (extra shoal depths, hidden lateral buoys), which is what the water tint reads (7.1); `family:'nav'`, `classes: [clsId]`, `mapWindow = S.chart` (the chart box already computed by `chartBounds()`), `night: () => (kind === 'night' ? 1 : 0)`, layers:
  - `marks` on `S.marks` with their `kind` and `light`: red cans, green cones, safe-water spheres, yellow special/swim buoys, the four cardinals with topmarks (`cardN..cardW`), finish buoys; labels (`m.label`: "Rød om bagbord" style text) are **not** drawn in 3D except as a compact DOM chip near the next mark through `View3D.text`; lights blink at night (7.3).
  - `lines`: finish line(s) (`kind:'finish'`) and the easy-assist `pathLine`.
  - `zones`: the sector light's white corridor (`S.sector`) as a soft white wedge on the water at night plus the real sector lamp colour (white/red/green from `S.sectorCol`, state already computed by the mode), the `wp` waypoints (hidden in `compass` kind, never drawn), the swim zone edge when a `swim` step exists.
  - `people`: `S.swimmers` (26 heads with caps, the two SUPs, the flamingo), moving as in 2D.
  - `vessels`: `S.ferries` (110 x 20 m, `x y h v name`) as ferry models with running lights; the 2D `showLanes` ferry route is a `zones` box.
  - `depth`: `S.shoals` (sand patches) and the soundings text on the chart (minimap only); rocks `S.rocks` as small dark rock meshes (`kind depth`).
- **Splits:** none beyond moving `parseLight` (section 8). The mode's own light-phase code (`beepT`, `sectorT`) is state and untouched.
- **Cameras:** cockpit default; at night the player's helm sees marks first; the DOM chart (`panels.chart`), compass card, echo sounder, briefing/quiz cards are shared. The quiz card for "learn the lights" is a 2D DOM card and works unchanged over 3D.
- **HUD:** 3D compass ribbon is the nav compass in spirit; both exist (the DOM compass is kept: it shows the course target).
- **Tests:** per kind: the right layer types exist; a `night` run turns `night()` to 1 and a marker blinks with the parsed period (sample lamp intensity over 12 s of sim time); `ferry` run: ferry model length equals `S.ferries[i].L`; gate crossing in 3D still triggers the same events (2D state identical with/without 3D).

### 9.7 `rowschool.js` (scenarios `r10a`, ..., power/sail/ferry/ship; phases `ask`, `explain`, `sail`)
- **Eligible:** all scenarios. The player's class is `sailCls` (any sailing class, default zest) or `rib` (power scenarios); NPCs include `sail` (physics), `rib` (physics), and four non-physics vessels.
- **Feed:** `family:'rowschool'`, `classes` = the scenario's player class + NPC classes (known from `plan.pCls`, `plan.npcs`), `cam:{default:'tv', force: S.phase !== 'sail' ? 'tv' : null}`, **`suspend: S.phase === 'ask' || S.phase === 'boot'`** (the ask phase is a tap-a-boat quiz whose 2D course arrows and role tags are the teaching content and whose tap targets are 2D hit areas; 3D is not offered while it is on screen, the 3D button reads "2D" and a toast says why once). Explain (replay) and sail phases draw in 3D. `boats: sim.boats()` (player + physics NPCs; array changes per scenario), layers: `vessels` for the non-physics NPCs (`n.o` with `isPower`), `marks` for `plan.marksW` (orange course marks), `zones` for the "3 boat lengths" zone ring around the focus boat (`zone`), the goal ring and, in explain, a dashed path of the replay trail (`S.view.trails`) as `lines`; `mapWindow` = the scenario frame (`F.C0` +/- 160 m). `view3dReturn2D()` sets `camT` back to the scenario framing (`scene.follow(camT)` is rowschool's own).
- **Splits:** none.
- **Cameras:** TV by default (the whole situation visible); `sail` phase allows cockpit/chase with the same `me` as 2D `v.player`. TV `cam.frame` = midpoint of player and focus NPC (`sim.focus()`).
- **HUD:** question card, explain card, role strip ("DU SKAL VIGE"), fail card, countdown: shared DOM. The 2D world labels (tags above boats) are replaced in 3D by a small DOM role chip (`View3D.text`) near the player (`DIG`, `VIGER`, `HOLDER KURS`), not above NPCs.
- **Tests:** suspend toggles the canvases during ask (no WebGL frames while suspended: draw counter) and resumes; a scenario with each vessel kind renders its model with length equal to `n.L`; the replay run in 3D reaches the same `S.view` end state as 2D (validate() hook exists and is run once in 3D).

### 9.8 `soslag.js` (two H-boats, water guns, arena)
- **Eligible:** always (class `hboat`, fixed).
- **Feed:** `boats: [me, opp]`, `family:'soslag'`, `classes:['hboat']`, `mapWindow` = the arena (`O`, `AR + 10`), layers: `zones` (the arena ring: dashed, orange when `S.out`; the penalty-turn ring around a boat that owes one with its progress arc), `jets` (`S.pool`, both boats, `S.held`, `S.aim`, `S.land`, `S.locked`), plus the wet look: `me.wet`/`opp.wet` (0..100) tints the crew's shirts and oilskin from dry to dark blue and darkens the cockpit (`BoatView.setCrewMood('wet', w)`; for hboat the three crew figures are the target of the jets, `SL.crewCenter(b)` is the cockpit disc).
- **3D jets:** one **hose ribbon per boat** drawn from `SL.streamJets(pool, owner, out)` parcels (same runs and ordering as 2D), a quad-strip with width following parcel age (thick at the nozzle, thin and fading toward the end), plus 1-3 droplet points per parcel by preset (the 2D `dropCount`), the stream end from `KOS.Soslag.streamEnd` (extracted), splash rings on the water (`pool.onEnd` is a mode-side callback: the 3D side reads `S.fxImpacts`-style live data only if the mode keeps it; otherwise it detects `jet.z <= 0` end by `live` flipping to false between frames). The aim line while SKYD is held is a dotted ribbon gun to `S.land` (green hits crew, orange short, grey locked). The nozzle is a small brass fitting at `gunPos(b)` on a bow-side stand; the gun pump handle animates while `S.firing`.
- **Splits:** `KOS.Soslag.streamEnd` (section 8); everything else is existing pure core (`streamJets`, `streamRunEnd`, `streamLive`, `hitTest`).
- **Cameras:** cockpit default (the opponent seen over the bow is the game); a **duel camera** replaces TV in this family: `cam.frame` blends `me` and `opp` midpoints (the 2D `camUpdate` follow/fit logic stays in the mode; its `S.cam` value is exposed as `feed.cam.force: S.cam === 'fit' ? 'tv' : null` so a fit moment frames both boats from the side). `view3dReturn2D()` calls the mode's `followMe()` so 2D resumes following `me`, and `camUpdate()` still runs each 2D frame only.
- **HUD:** the wet-bar panel, tank meter, penalty text, countdown, fire button (extra button: Space or K), opponent arrow (2D `drawOppArrow`): the arrow is replaced by the 3D off-screen arrow fed from `hud.nextMark()` returning the opponent position.
- **Tests:** firing in 3D (autopilot or scripted `S.held`) makes the jets layer count follow `pool.n`; the hose ribbon first vertex is at `gunPos`; stream end fixture equality; `me.wet` 0 -> 80 changes the crew colour monotonically; the sim trace (seeded duel, 30 s) is byte-identical with and without 3D.

### 9.9 `halloween.js` (hunt) and the Lucia theme (`theme:'lucia'`, same mode)
- **Eligible:** both, the Optimist, true map only; the activities only exist in their season windows (`KOS.Season`), the 3D button is a mode feature and follows.
- **Feed:** `family:'halloween'`, `classes:['opti']`, `night: () => 1`, `lantern: {r: 24, color: lucia ? warm gold : orange}`, layers: `pickups` on `S.pumpkins` (`pumpkin` kind, or `candle` for Lucia: the existing `taken` and `pop`), `ghosts` on `S.ghosts` (`x y h`, translucent sheet ghosts; touched ghost flash = a purple point light burst `S.booT`), `fog` on `S.fog`. Without ghosts for Lucia (`S.ghosts` is empty). 2D `drawScreen` darkness is replaced by the night preset (7.3); the "BUUH!" DOM flash is shared.
- **Splits:** none (arrays already exist).
- **Cameras:** cockpit; the lantern follows the boat.
- **Tests:** pumpkin layer equals `S.pumpkins`, `night()` 1 -> star field present at high only, ghost count equals `S.ghosts.length` (0 in Lucia).

### 9.10 `race.js` live: play and watch (render-only, no protocol change)
**Decision: yes, 3D can be offered safely in live play and in the watch role, as render-only, behind the same facade, in the last step (M12), opt-in per family (`view3dBy.race` already seeded by the legacy boolean; live uses its own key `live` so a player's single-player 3D choice does not put them in 3D during an official live race unasked).**

Why it is safe, from the code: (1) `render()` is the only place 2D draws and it already wraps remotes with `drawDx/drawDy` easing; (2) sim, rules, contact, sync (`applyRemotes`, `LIVE.serverNow`, `sendFin`) run in `update()` and never read what is drawn; (3) remote boats are real `KOS.Physics` boats whose `x y heading speed heel capsized tack` come from the sender and whose sail state (`boom awa aws`) comes from the local physics step with `REMOTE_CTL` (`race.js` l.1023-1058), so 3D has every field it needs; (4) 3D adds no network calls (same-origin lazy load only, already the rule) and no `KOS.Track`; (5) a failed 3D load/draw already falls back to 2D with no persistent effect.

What the step must do and prove:
- Move `drawDx/drawDy` easing around the 3D call too: `render(alpha)` becomes `applyDraw(+); try { if (!(View3D && View3D.frame(alpha))) scene.render(alpha) } finally { applyDraw(-) }` (the easing is applied exactly as today for 2D).
- Eligibility: `a.liveRace || host.live` is no longer a blanket false: `eligible()` returns true for live **play** when the class has a model and `view3dBy.live === true` or the player taps it; **watch** (`LIVE.role === 'watch'`) gets 3D with cameras `tv` and `chase` only and `feed.cam.focus` = the leading boat (re-evaluated every 4 s, hysteresis: switch when another boat leads by more than 6 s), `feed.me` stays the hidden anchor boat so `hud.*` and the minimap work as in 2D; no cockpit camera and no 3D "own boat" for the watcher.
- No fast-forward and no sim-time change: 3D never alters `dt`; the app governor's `drawMs` handling already subtracts 3D cost.
- Offline-first, kid safety: the 3D bundle may be fetched mid-race only from the same origin; if it is not cached and the connection is slow, the facade shows the Loading chip while 2D is *not* drawn only when the remembered 3D choice booted the view; in live races a first-time 3D open keeps 2D drawing until the bundle is ready (a `liveSafe` flag: `frame()` returns false until `mod` is loaded in a live race) so a slow fetch can never blank the screen at a start gun.
- Wake lock, reconnect and the `ghost`/`hidden` states are untouched; ghost boats are 50 percent translucent as in single-player; a `lost` remote (grey, frozen) is a ghost.
- Guards: `liverace`, `livereconnect`, `liveserver`, `livestate`, `livefoul`, `liveclient` must pass unchanged (they do not enable 3D; a new 3D live test enables it in two contexts and asserts equal standings and equal `controls.rudder` traces).

Fairness: 3D gives no information 2D lacks (laylines are off in 3D water; the next-mark arrow equals the 2D target arrow), and cockpit 3D shows less of the fleet than 2D, so there is no competitive advantage; the host's `cfg.help === 'locked'` already pins assist, and the 3D HUD honours `assist`.

### 9.11 `capsize.js` and the screen-only modes
No 3D. `capsize` is a DOM puzzle seen from astern with no sea state to show; the capsized *sailing* boats in the sea modes already render on their side and (new) turtle (6.3). `knots`, `quiz`, `rigging`, `shed`: `kind: 'dom'`, nothing to draw. `eligible()` returns false for them by mode name; `offer()` is simply never called.

## 10. Eligibility rules (complete, pure `View3D.eligible(host, activity, family)`)

| Family / mode | Condition (all must hold besides the base `available()` gate) |
|---|---|
| sail | `a.mode === 'sail'`, any kind (`free rings cleanup timetrial`, xmas rings), class has a model (all nine after M4) |
| race | `a.mode === 'race'`, class has a model; live play and watch only after M12 and only with a model for the live class |
| school | `a.mode === 'school'` (sailing class from the lesson) |
| dock | `a.mode === 'dock'` (class opti, zest, hboat, rib) |
| rib | `a.mode === 'rib'` |
| nav | `a.mode === 'nav'` |
| soslag | `a.mode === 'soslag'` |
| halloween | `a.mode === 'halloween'` (both themes) |
| rowschool | `a.mode === 'rowschool'` |
| capsize, knots, quiz, rigging, shed | never |

A table keyed `FAMILY = {sail:{modes:['sail']}, race:{modes:['race']}, ...}` plus `hasModel(classId)`; the builder keeps the truth-table test of `predicate()` and adds one for `eligible()` (every mode x every class x live flags). Settings "3D view available" and `view3dOn:false` hide every button as before.

## 11. Keeping 2D byte/behaviour-identical (the contract)

1. **No sim writes from 3D**, ever: the feed returns live references and 3D never assigns to them (a dev-mode `Proxy`-free guard test: hash `JSON.stringify(boats, keys)` of the state before and after a 3D `frame()`).
2. **Mode edits are additive and guarded**: the `offer/render/attach/detach/resize` hooks, the feed function, and the fixtures-guarded pure extractions of section 8. Nothing else in a mode changes; `draw*` functions keep drawing the same pixels (their inputs come from the extracted helper with identical numbers).
3. **Golden fixtures taken before each extraction** (captured in the same step, committed alone), equality asserted after (section 8).
4. **A 2D/3D trace equality test** per mode (new suite `view3dmodes`): run the activity headless on `file://` (2D only) and on http with 3D on, with the same seed and the same scripted input and the autopilot hook, and compare `state` snapshots (positions rounded to 1e-6, phase, score, tips fired) at fixed sim times. Sim time is driven by `update(dt)` not wall clock, so equality is exact.
5. **`smoke` runs the legacy map** where 3D is unavailable and therefore guards that every mode still starts and runs with the new feed code present but inactive; `smoke --world=true` is added to the final M12 run for the true-map 2D path.
6. **`core`, `racecourse`, `world`, `perftier`, `i18n`, `precache`, `view3dbake`** stay green at every step.
7. New strings (DA + EN) only in `js/ui/view3d.js`'s `view3d.*` namespace (`view3d.suspend.rowschool`, `view3d.cam.focus`, `view3d.btn.chip`, etc.). No change to any existing key.

## 12. Tests (overview; each step lists exact commands)

### 12.1 New suites and files
- `tools/test-view3d-modes.js`, suite `view3dmodes` (added to `tools/run-tests.js` in M1): (A) node tests (no browser): `eligible()` truth table, `offer()` outputs, layer-schema validators (`validateLayer(feed)` pure function exported from `view3d/layers/schema.js`), class dims vs `KOS.Boats`, rig area vs `sailArea`, eye-height table, chase formulas, `view3dBy` normalisation, scenery venue-independence, dock-berths-on-decks; (B) Playwright (headless, `channel:'chrome'`, http via `tools/serve.js`, `window.__KOS_V3D_TEST`): per-mode start, 3D on, layer counts, camera defaults, suspend, return to 2D, the 2D/3D trace equality; (C) draw-cost budget per mode and preset (triangles and calls printed, bounds asserted generously: a mode never exceeds its base race scene by more than 25 percent calls).
- `tools/view3d-boat-shots.js`: fixed poses of every class at high and med (side, three-quarter, cockpit) written to `docs/screenshots/view3d-boats/` for the human review (not asserted pixel-by-pixel, which is brittle; asserted non-empty, non-black, and within a luminance band).
- `tools/test-view3d.js` keeps its sections; the size cap changes (3.5).
- Golden fixtures under `tools/fixtures/`: `rib-rope-golden.json`, `school-zone-golden.json`, `dock-target-golden.json`, `soslag-streamend-golden.json`.

### 12.2 Rig table checked by tests
`view3d/boats/classes.json` (new, tiny, data only): per class `{ mast, boom, luff, foot, jibLuff, jibFoot, kite:{kind, area}, crew:[...pose specs], eye:{x,y,z, hikeY...}}`; the node test asserts `0.92 <= modelledArea / (sailArea * share) <= 1.08` per sail and that class ids equal `KOS.Boats.ids` (adding a class to the game fails the test until it has a row).

## 13. Risks and mitigations

| Risk | Mitigation |
|---|---|
| Frame cost with 11 boats of a bigger class, crews, kites | Shared geometry per class, instancing at low, `aiMax` caps, LOD to a 40-triangle model beyond 120 m, kite cloth updated at 20 Hz for AI, full rate only for the player's boat; budget test (12.1 C). |
| Model look never "done" | The step brief limits each class to a stated list of parts; the human reviews `view3d-boat-shots`; a polish pass is outside these steps. |
| Modes' item arrays change identity | Layers key by `key`; elements by identity in a `WeakMap`; disposal on removal; test that the Map sizes return to baseline after a mode restart (no leak). |
| Remembered choice surprising players | Per-family, default off (4.3). |
| Rowschool taps and 3D | Suspend (4.4), no raycasting. |
| Live 3D at the start gun | `liveSafe` first-open rule (9.10), opt-in key, no sim change; the six live suites unchanged; new two-context test. |
| Night readability for kids | Lights large, glow sprites, moon fill so hulls remain visible; lantern in halloween; reduced-motion flash cap. |
| The 2.5 MiB cap | Raised to 3.25 MiB with per-class lazy `import()` (3.5). |
| Duplicated geometry (2D vs 3D) drifting | Extractions with fixtures (section 8); where not extracted, a numeric test. |
| Features cut from `view3d/` by an OSM/ODbL decision | Unchanged: this branch stays off `main` while `meta.source === 'osm'`. |

## 14. Open points for the user (not blocking)
1. Rowing: there is no rowing mode today (section 0.1). If one is planned, tell me its stroke state and I will add a `rowboat` model and an oar animation as one more registry entry.
2. Live races in 3D (section 9.10) are designed render-only and opt-in; confirm you want them in the club's real race evenings (a safe default is "watch only first").
3. Snow/weather: Lucia, Christmas rings and the Open-Meteo weather (issue #27) would all use a general time-of-day; this spec only adds a night constant.
4. Whether a **fixed rack of club boats** (the `Optimist` instanced fleet already at the club) should show the new classes at the dinghy park (Zests are present as a few scaled Optis; Fevas, an ILCA, a 29er could follow).
5. A "photo review" of the boat shots by someone who knows the real boats is the only way to judge likeness; the shots tool is provided in M2/M3.

## 15. Implementation steps

Each step is one builder agent's job. Builders work in `C:\Projects\KOSGame-view3d`, never push/merge/tag, run `node tools/gen-precache.js` after changing shipped files under `css/ js/ assets/ index.html` (`--check` must pass), keep `view3d/manifest.json` current (`gen-precache.js` writes it), write DA and EN strings, and follow the rules preamble of `docs/superpowers/plans/2026-12-06-view3d-plan.md` (headless only, no photo use, no token read, one suite at a time, rerun a slow suite once if it fails in a way unrelated to the change, bash heredocs collapse backslashes so use Write/Edit for regex and JSON). Commit small logical commits; each message ends with exactly the two attribution lines the orchestrator gives (the session attribution of this run: `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>` and `Claude-Session: https://claude.ai/code/session_018V3eGUb9BUcD86GgU6dBSv`). Slow suites: `smoke` about 11 min, `liverace` about 22 min: long timeouts or background plus wait, never in parallel. Final report of each step: what was done, suites run with results, what was NOT measured (real GPU, phone), deviations.

Order and dependencies (boats before the modes that need them): M1 -> M2 -> M3 -> M4 -> M5 -> M6 -> M7 -> M8 -> M9 -> M10 -> M11 -> M12. M5 needs M2/M3 (class models for school lessons). M6 (dock) needs M2, M3, M4 (neighbour classes and the RIB). M7 needs M4. M8 and M9 share the night preset (built in M8). M11 needs M4 (vessels). M12 needs everything.

| Id | Step | Slow suites |
|---|---|---|
| M1 | Feed v2, layers framework, facade (`offer`, families, per-family choice, suspend, return hook), pruning, size cap, eligibility table, `view3dmodes` suite | smoke, liverace |
| M2 | Boat kit, lazy loading, tera, ilca, zest, feva; sail and race enabled for them | smoke, liverace |
| M3 | 29er (trapeze, gennaker), hboat, j70 (crews, kites); all sailing classes in sail and race | none |
| M4 | RIB model, power vessels, people; vessels/people/fixed layers | none |
| M5 | Mode-laid marks and pickups layers; sail kinds (rings, cleanup, timetrial, xmas) and school | smoke |
| M6 | Dock | smoke |
| M7 | RIB mode | smoke |
| M8 | Night preset, lights, fog and ghosts layers; halloween and Lucia | smoke |
| M9 | Nav | smoke |
| M10 | Soslag | smoke |
| M11 | Rowschool | smoke |
| M12 | Live play and watch render-only, docs, final `all` | smoke, liverace, livereconnect, all |

---

### M1. Feed v2, layers framework, facade generalisation

**Goal.** The additive infrastructure of sections 3 and 4, with sail (Optimist free sailing) and race (Optimist) migrated to it and behaving exactly as before. No new boat, no new mode yet.
**Dependencies.** None (base spec S1-S10 done).
**Files.** EDIT `js/ui/view3d.js` (`offer`, `eligible(host, activity, family)` table, per-family `wanted/set`, `cam()` resolution, `frame()` suspend, `back2d()` hook, strings), `js/ui/storage.js` (`view3dBy`, `view3dCamBy`, normalisation, sync), `view3d/index.js` (pruning, `classes` preload call site, layer host, `mapWindow`, venue read each call), `view3d/boats/registry.js` (`preload`, `has`, `loaded`; dynamic-import plumbing, still only `opti` and `generic`), `view3d/cameras.js` (chase formulas, `cam.frame`, `cam.focus`, RIB clamp hook), `view3d/minimap.js` (`mapWindow`), `view3d/ocean.js` (depth lookup from the current venue), `js/modes/sail.js`, `js/modes/race.js` (migrate to `offer`, remove the `clsId === 'opti'` clause at l.444, add `family`, `classes`), `css/view3d.css` (chip button class), `tools/run-tests.js` (suite `view3dmodes`), `tools/test-view3d.js` (cap 3.25 MiB), NEW `tools/test-view3d-modes.js` (parts A and B skeleton), NEW `view3d/layers/schema.js` (pure `validateLayer`), NEW `view3d/layers/host.js` (the Map/WeakMap lifecycle, dispose on removal, unknown types ignored), `docs/MODE-AUTHORING.md` (3D section rewritten around `offer` and layers), `SPEC.md` (3D section: families, per-family choice).
**Instructions.**
1. `storage.js`: add `view3dBy` and `view3dCamBy` (objects of known family ids to boolean / camera id); loader drops unknown keys and wrong types; when `view3dBy` is absent seed `{sail: legacy, race: legacy}` once on read (never write on read); both keys are synced like other settings, `view3dQ` unchanged.
2. `view3d.js`: implement `offer()` per 3.3 and 4.2; `eligible()` as the pure table of section 10 for families `sail` and `race` only in this step (other families return false until their step flips them on), live always false until M12; `wanted(family)`; `set(on)` writes `view3dBy[family]` (and keeps writing the legacy `view3d` boolean for `sail`/`race` so an older build on a synced device keeps working); `cam()` per 5.2; `frame()` honours `feed.suspend` with the class toggling of 4.4; `back2d()` calls `inst.view3dReturn2D` when present.
3. `index.js`: after posing, dispose views of boats not in `f.boats`; read `f.venue` each call for the depth tint and `isLand`; build the layer host from `f.layers` (each frame: reconcile keys, call `update`); `preload(f.classes || classes of boats)` before `activate`; `mapWindow` priority (feed field, then course window, then 300 m).
4. `cameras.js`: chase `dist/height` formulas (5.1) parameterised by `me.cls.length`; `cam.frame` blend for TV; `cam.focus` target; `cam.force`; the RIB water clamp 1.3.
5. `sail.js` and `race.js`: replace the inline five hooks with `offer()`; `sail.js` keeps exactly its extra buttons order with the 3D button last; add `family`/`classes` to both feeds. **No other change in either file.**
6. `view3d/layers/*`: only `schema.js`, `host.js`; no renderer yet. A dev-only `test` layer type (`box` at x,y) used by the test to prove reconcile/dispose.
7. Raise the cap; add the `view3dmodes` suite to `run-tests.js`.
**Acceptance.**
- Sail free (Opti) and Race (Opti) in 3D look and behave as before (the existing `view3d` suite passes unmodified apart from the cap), the button is last in `extraButtons`, Digit bindings of other extra buttons unchanged (race `G`, `L`, `T` index order asserted).
- A boat removed from the feed is disposed within one frame (views Map size and `renderer.info.memory.geometries` return to baseline in the test); a layer removed from the feed is disposed; an element removed from a layer's list is removed.
- `eligible()` truth table (modes x classes x live) as specified; `view3dBy` normalisation table; a player with legacy `view3d: true` boots 3D in sail and race and 2D in a family the table later enables.
- Suspend: a test feed with `suspend: true` makes `frame()` return false, hides the WebGL canvas, keeps `body.v3d-on`; returns to 3D without reload.
- Chase `dist` and `height` per the formulas for 2.3 m, 4.5 m and 8.3 m boats; the projected hull length (a projected-bounds assert on a 16:9 view) is within 30 percent of the Optimist's share of the frame for every class.
- 2D unchanged: `smoke` and `liverace` green.
**Tests.** `node tools/run-tests.js core racecourse view3d view3dmodes perftier i18n precache` then `node tools/run-tests.js smoke` then `node tools/run-tests.js liverace` (one at a time).

### M2. Boat kit and the first four classes: tera, ilca, zest, feva

**Goal.** `view3d/boats/kit.js`, lazy per-class loading, and models for tera, ilca, zest, feva with their rigs, crews, eye points, jib, gennaker (feva), hiking poses, capsized poses, number textures, low models; sail and race become eligible for these four classes.
**Dependencies.** M1.
**Files.** NEW `view3d/boats/kit.js`, `tera.js`, `ilca.js`, `zest.js`, `feva.js`, `classes.json` (all nine rows, sections 5.1, 6.3, 12.2); EDIT `view3d/boats/registry.js` (register lazy files), `view3d/rig.js` (generalised `createCockpitBody(group, spec)`; Opti behaviour unchanged, asserted), `js/ui/view3d.js` (`hasModel`), `tools/test-view3d-modes.js` (class tests), NEW `tools/view3d-boat-shots.js`.
**Instructions.**
1. Kit per 6.2: `loft`, `sail`, `jib`, `kite` (gennaker only used by feva here), `crewFigure`, `numberTexture`, `lowModel`, shared materials, dispose helper. Port the Optimist's sail twist/flog math, do not change `opti.js` apart from calling shared helpers if (and only if) the shots tool shows no difference; otherwise leave it.
2. Models per the table in 6.3 (hull outline from the game's L x B, mast, boom, sail areas matched to `cls.sailArea` within 8 percent, daggerboard per `hasBoard`, rudder + tiller or tiller extension, self-bailers on zest, ILCA mast bend and window panel, Feva bowsprit and gennaker bag). Colours from `b.colors`. `b.board` lowers/raises the visible board. Crew: ilca helm hiking; zest/feva helm + crew figures posed from `hike`, `tack`, `maneuverT`, `spinnaker`.
3. Kite: states `packed`, `full`, `collapsed` per `b.spinnaker` and `b.spiCollapsed`; flies to the tack's leeward side; AI at 20 Hz.
4. `createCockpitBody` takes a class spec; add the four specs; Opti spec equals today's constants (test compares the produced head/hand points to the old function for 20 random states).
5. Registry: `preload()` imports `tera.js` etc. on demand; `has('tera')` true after load; generic while loading.
6. `hasModel` true for the five dinghy classes (opti + these four); race.js/sail.js need no further change (M1 removed the clause).
7. `view3d-boat-shots.js`: side, three-quarter, cockpit poses for each class at high and med.
**Acceptance.** For each of the four classes: runs in sail free and in a race (autopilot, 5 AI) in 3D without console errors; model length/beam within 3 percent of `KOS.Boats`; modelled sail areas within 8 percent; cockpit eye at the table height at hike 0 and moves as specified at hike 1; gennaker shows only when `b.spinnaker` and collapses when `spiCollapsed`; capsized boat on its side; sail number readable from the class string; the Opti model and its test results unchanged; `view3d` bundle size <= 3.25 MiB; a player with only Optis never requests `tera.js` (network log assert).
**Tests.** `node tools/run-tests.js core racecourse view3d view3dmodes perftier i18n precache view3dbake` then `node tools/run-tests.js smoke` then `node tools/run-tests.js liverace`.

### M3. The 29er, H-boat and J/70

**Goal.** Trapeze skiff and the two keelboats with multi-person crews and kites; every sailing class now has a model; sail and race eligible for all eight sailing classes.
**Dependencies.** M2.
**Files.** NEW `view3d/boats/skiff29.js`, `hboat.js`, `j70.js`; EDIT `view3d/boats/kit.js` (trapeze wire/harness, keel fin, coachroof, lifeless rail crew pose helper, symmetric kite and pole, retractable bowsprit), `view3d/rig.js` (cockpit specs), `tools/test-view3d-modes.js`, `tools/view3d-boat-shots.js`.
**Instructions.**
1. 29er: skiff hull with wings, tall rig, retractable pole, **trapeze**: wire from the hounds (`mast * 0.72`), harness hook, crew figure rotated about the hook so the body leans `1.3 * b.hike` metres out, feet on the rail; tack/gybe in-and-out over 1.1 s from `maneuverT`; turtle variant (6.3).
2. H-boat: fin keel (below water, visible when rolled), spade rudder, coachroof and cockpit with coamings, masthead sloop, symmetric spinnaker + pole, three crew (helm tiller aft, jib trimmer, one amidships) leaning to windward at `heel`. No capsize (no `capsized` branch needed beyond flogging).
3. J/70: bowsprit, big-roach main, tall mast, large gennaker (1.7 x), four crew along the windward side deck, bow person forward when `b.spinnaker`.
4. Eye points per 5.1, per-class `head` shifts with `hike`.
5. Keelboat heel: `hullPose` roll already uses `b.heel`; assert the crew follows the deck (they are children of the boat group).
**Acceptance.** All eight sailing classes appear in race (11-boat fleets of 29er and J/70 hold the frame budget: calls and triangles within the 25 percent budget of M1's reference), crew counts equal `KOS.Boats.crew` (29er 2, hboat 3, j70 4), trapeze only on `cls.trapeze`, kites match `hasSpinnaker` kind (asym vs sym), `canCapsize:false` classes never lay down, sail areas within 8 percent, shot files exist.
**Tests.** `node tools/run-tests.js core view3d view3dmodes perftier i18n precache view3dbake` (no mode file changed; slow suites not required).

### M4. RIB, power vessels and people; vessels, people and fixed layers

**Goal.** The motor boat model with outboard and wake, the four traffic vessels, the people figures, and the `vessels`, `people`, `fixed` layer renderers (no mode uses them yet except through tests).
**Dependencies.** M1 (layers), M2 (kit).
**Files.** NEW `view3d/boats/rib.js`, `view3d/boats/vessels.js`, `view3d/layers/vessels.js`, `people.js`, `fixed.js`, `common.js`; EDIT `view3d/effects.js` (`createWake` options `big`, prop-wash), `view3d/index.js` (RIB pitch from planing, spray tubes), `view3d/boats/kit.js` (people figures), `tools/test-view3d-modes.js`, `tools/view3d-boat-shots.js`.
**Instructions.** As 6.5. RIB eligible in sail free-sail (flip the family table: `hasModel('rib')`). Layer renderers per 3.2 for `vessels`, `people`, `fixed` (poles, cleats, mooring buoy with eye, fenders). Vessel running lights read `feed.night()` (a no-op until M8). Wake size from `speed`.
**Acceptance.** RIB visible in sail free-sail (RIB) in 3D, planes (pitch up, wake wider than a dinghy's) above `motor.planeKn`; engine tilt in reverse; vessel models scale to their `L x B`; people elements follow their live objects; `fixed` elements disposed on removal; no leaks (renderer memory baseline after 3 restarts).
**Tests.** `node tools/run-tests.js core view3d view3dmodes perftier i18n precache view3dbake` (sail.js untouched except the eligibility table in `view3d.js`; no slow suites).

### M5. Mode-laid marks and pickups; sail kinds and school

**Goal.** `marks`, `lines`, `pickups`, `zones` layers; 3D for sail `rings`, `cleanup`, `timetrial` (incl. xmas) and all school lessons.
**Dependencies.** M1, M2, M3, M4.
**Files.** NEW `view3d/layers/marks.js`, `lines.js`, `pickups.js`, `zones.js`, `view3d/lights.js` (moved `parseLight` and blink maths; `scenery.js` imports it, behaviour unchanged, tested); EDIT `view3d/marks3d.js` (uses the shared buoy builder, race look unchanged), `view3d/hud.js` (`hud.extra()` sector wedge and turn marker on the ribbon), `js/modes/sail.js` (feed layers per kind), `js/modes/school.js` (`offer`, feed, `view3dReturn2D` not needed, extraction of `zoneInfo`, `turnInfo`, optionally `eightPath`), `js/ui/view3d.js` (families `sail` all kinds, `school`), strings, tests, fixtures `tools/fixtures/school-zone-golden.json` (captured first, own commit).
**Instructions.** Layers per 3.2 and 7.2; sail per 9.1; school per 9.3. First commit: capture the school fixtures from the unmodified code. Then the pure extraction; then 3D. `hud.nextMark()` for pickup kinds returns `target()` with `label:null`. Keep `scene.render` untouched in both modes (only the `frame` `if`).
**Acceptance.** Each sail kind and three school lessons start in 3D; layer element counts equal the mode arrays; collected pickups vanish with the pop animation; timetrial marks equal `S.marks` positions; lessons' sector wedge appears on the ribbon and turns green when `inside`; race visuals unchanged (same fixed-pose calls/triangles as before the marks refactor); school fixture equality; 2D/3D trace equality for `sail.rings.*`, `sail.cleanup.*`, `sail.timetrial.*`, `school.steer`, the MOB lesson.
**Tests.** `node tools/run-tests.js core racecourse view3d view3dmodes world perftier i18n precache view3dbake` then `node tools/run-tests.js smoke`.

### M6. Dock

**Goal.** Docking in 3D: berths, neighbours, poles, ropes, fenders, buoy, slip coach, chase default camera.
**Dependencies.** M2, M3, M4, M5 (zones, lines, fixed, ropes basics).
**Files.** NEW `view3d/layers/ropes.js`; EDIT `js/modes/dock.js` (`offer`, feed, `view3dReturn2D`, extraction `targetZones`, `ropeShape`), `js/ui/view3d.js` (family `dock`), `view3d/layers/zones.js` (box decals), fixtures `tools/fixtures/dock-target-golden.json` (own commit first), tests incl. the berth-on-deck node test.
**Instructions.** Per 9.4. The feed must not allocate per frame beyond one small array of boats (cache by stage index). The berth test uses `faceOf`/`facePt` through a debug hook `inst.debug.stageTargets()` (add it, guarded like other debug hooks) so the test reads the real numbers without re-deriving them.
**Acceptance.** Every dock activity (11 ids) starts in 3D with chase camera; neighbour models of the right classes lie at their `sg.moor` poses and are pruned at the next stage; rope layer follows `S.rope/S.rope2` states; mooring buoy visible for buoy stages; slip coach visible; berth targets on drawn decks within 0.6 m; 2D unchanged (fixture equality + trace equality for three activities incl. `dock.zest.box` and `dock.rib.reverse`).
**Tests.** `node tools/run-tests.js core view3d view3dmodes world perftier i18n precache view3dbake` then `node tools/run-tests.js smoke`.

### M7. RIB mode

**Goal.** All seven RIB missions in 3D.
**Dependencies.** M4, M5, M6 (ropes layer).
**Files.** EDIT `js/modes/rib.js` (`offer`, feed, extraction `ropeGeom`), `js/ui/view3d.js` (family `rib`), `view3d/boats/opti.js` (swamped/capsized crew mood hooks) or the kit, `view3d/layers/zones.js` (slow-zone polygon, hold rings), `view3d/index.js` (sky `dark/flash` extension), fixture `tools/fixtures/rib-rope-golden.json` (own commit first), tests.
**Instructions.** Per 9.5. Capsized dinghies with the sailor in the water; swamp sinking; storm sky; coach fleet of AI optis (`fleet`) as normal boats; `cam.frame` from `M.target()`.
**Acceptance.** Each mission starts and runs 20 s of autopilot in 3D; towline sag/colour follow `ropeGeom`; slow zone polygon matches `SLOW` vertices (test reads the layer geometry); gear items follow `items`; storm sky darkens with `S.time/T`; 2D unchanged (fixture + trace equality for `rib.tow`, `rib.rescue`, `rib.storm`).
**Tests.** `node tools/run-tests.js core view3d view3dmodes world perftier i18n precache view3dbake` then `node tools/run-tests.js smoke`.

### M8. Night preset, fog and ghosts; halloween and Lucia

**Goal.** The night preset (7.3), blinking lights, nav lights on boats, lantern; the `fog` and `ghosts` layers; halloween and Lucia in 3D.
**Dependencies.** M5 (marks, pickups, lights.js).
**Files.** EDIT `view3d/ocean.js`, `view3d/index.js` (night uniforms, star field, moon light, lantern), `view3d/scenery.js` (glow sprites on lights, lit windows variant), `view3d/boats/*.js` (nav light sprites keyed by `ctx.night`), NEW `view3d/layers/fog.js`, `ghosts.js`; EDIT `js/modes/halloween.js` (`offer`, feed), `js/ui/view3d.js` (family `halloween`), tests.
**Instructions.** Per 7.3 and 9.9. Presets: stars high only, PointLight high/med only. Reduced-motion flash rule. Night adds no new network request and no new texture file (canvas only).
**Acceptance.** Halloween and Lucia start in 3D at night; pumpkins/candles equal `S.pumpkins`; ghosts equal `S.ghosts` (0 for Lucia); lights blink with parsed periods (sample test); lantern follows the boat; `night()` 0 leaves every existing 3D scene pixel-identical in the fixed-pose shots (calls/triangles equal and a mean-colour tolerance); low preset has no PointLight; 2D unchanged (trace equality `halloween.hunt`, `xmas.lucia` when active via the date-override link).
**Tests.** `node tools/run-tests.js core view3d view3dmodes perftier i18n precache view3dbake` then `node tools/run-tests.js smoke`.

### M9. Nav

**Goal.** All eight nav kinds in 3D.
**Dependencies.** M8 (night, lights), M4 (vessels, people), M5.
**Files.** EDIT `js/modes/nav.js` (`offer`, feed with `mapWindow`, `night`), `js/ui/view3d.js` (family `nav`), `view3d/layers/marks.js` (lateral cans/cones, safe water, cardinals with topmarks and colour bands), `zones.js` (sector wedge), new `view3d/layers/depth.js`, `view3d/ocean.js` (shoal tint from the venue copy), tests.
**Instructions.** Per 9.6. IALA-A forms: red can to port, green cone to starboard when entering, red-white safe-water sphere, yellow special, cardinals with their two-cone topmarks and black/yellow bands; the mode's own colours (`MARKCOL`) are the contract for hue.
**Acceptance.** Every kind starts in 3D; marks equal `S.marks`; swimmers equal `S.swimmers`; ferries equal `S.ferries` with length `L`; night kind blinks lights per `light` text; depth kind shows shoal patches and the 2D grounding events fire identically; 2D unchanged (trace equality for `nav.buoys`, `nav.swim`, `nav.night`, `nav.depth`).
**Tests.** `node tools/run-tests.js core view3d view3dmodes world perftier i18n precache view3dbake` then `node tools/run-tests.js smoke`.

### M10. Soslag

**Goal.** The water-gun duel in 3D.
**Dependencies.** M3 (hboat), M5 (zones).
**Files.** NEW `view3d/layers/jets.js`; EDIT `js/core/soslag.js` (`streamEnd`), `js/modes/soslag.js` (`offer`, feed, `view3dReturn2D`, use `streamEnd` in `endPoint`), `view3d/boats/hboat.js` (`setCrewMood('wet', w)`), `view3d/cameras.js` (duel camera `cam.force`), `js/ui/view3d.js` (family `soslag`), fixture `tools/fixtures/soslag-streamend-golden.json` (own commit first), tests.
**Instructions.** Per 9.8. The mode's 2D `camUpdate` runs only on the 2D path (guarded in `render`); `view3dReturn2D` restores follow.
**Acceptance.** A scripted duel (seed 11) in 3D: jets layer count follows `pool.n`; hose first vertex at `gunPos`; stream end equals the golden to 1e-9; wet tint monotone; arena ring matches `O`, `AR`; penalty ring shows for a boat with `pen`; the seeded 30 s sim trace is byte-identical with and without 3D.
**Tests.** `node tools/run-tests.js core view3d view3dmodes perftier i18n precache view3dbake` then `node tools/run-tests.js smoke`.

### M11. Rowschool

**Goal.** The right-of-way school in 3D (explain and sail phases), with traffic vessels.
**Dependencies.** M4 (vessels), M5 (marks, zones, lines), M3.
**Files.** EDIT `js/modes/rowschool.js` (`offer` chip or extra button, feed with `suspend`, `view3dReturn2D`, per-scenario `classes`), `js/ui/view3d.js` (family `rowschool`, strings `view3d.suspend.rowschool`), `css/view3d.css` (chip button), tests.
**Instructions.** Per 9.7 and 4.2 (verify `layout:'none'` first and pick chip vs extra button). Suspend during `ask`/`boot`; auto-resume; the replay and sail phases in 3D; vessel layer from non-physics NPCs; role chip via `View3D.text`.
**Acceptance.** One scenario per vessel kind (`ps1` motor, fishing, ferry, ship, and a sail/sail one) in 3D; ask phase draws no WebGL frame (draw counter); explain and sail phases do; vessel lengths equal `n.L`; the `validate()` hook run once with 3D on reaches the same pass/fail list; 2D unchanged (trace equality for `rowschool.r10` and one power scenario).
**Tests.** `node tools/run-tests.js core view3d view3dmodes world perftier i18n precache view3dbake` then `node tools/run-tests.js smoke`.

### M12. Live play and watch (render-only), docs, final run

**Goal.** Section 9.10, then the documentation and the full run.
**Dependencies.** M1-M11.
**Files.** EDIT `js/modes/race.js` (`render` with the draw-easing wrap, `offer` for live, watch `cam.focus` leader logic in the feed), `js/ui/view3d.js` (live eligibility, `liveSafe` first-open rule, `view3dBy.live`), `view3d/cameras.js` (`focus`), `view3d/hud.js` (watch: no own-boat widgets), NEW or EXTENDED `tools/test-view3d-live.js` folded into `tools/test-view3d-modes.js` part B (two contexts), `SPEC.md`, `docs/MODE-AUTHORING.md` (final), `docs/superpowers/specs/2026-12-06-view3d-design.md` (a "Superseded by" note on sections 2.3, 9, 19: other classes and live now built; deviations section 22 updated), this spec (status line), `tools/run-tests.js` (nothing new).
**Instructions.** Per 9.10 exactly. Do not touch `update()` or any live code outside `render()`, the feed and the eligibility. After the code, run the whole suite once; add `smoke --world=true` (true-map 2D) to the run; write the status line "implemented".
**Acceptance.** Two live contexts (player and watcher) in a seeded live race: 3D on in the player's context yields the same standings, finish times and `controls.rudder` trace as the 2D context within the existing live-suite tolerances; the watcher in 3D follows the leader with only tv/chase cameras and shows the board; a first-time 3D open in a live race keeps 2D drawing until the bundle is ready; a reconnect with 3D on resumes (`livereconnect`); all six live suites pass unchanged; `node tools/run-tests.js all` is green (every suite listed in `tools/run-tests.js`); docs updated.
**Tests.** `node tools/run-tests.js view3d view3dmodes liveserver livestate livefoul liveclient`, then `node tools/run-tests.js liverace`, then `node tools/run-tests.js livereconnect`, then `node tools/run-tests.js smoke`, then `node tools/smoke.js --no-shots --world=true`, then finally `node tools/run-tests.js all` (the last command is the gate; run slow suites in the background and wait).

### Review / fix loop (for the orchestrating workflow)
After each step the orchestrator runs the listed suites itself, then a separate reviewer agent reads the diff against this document (acceptance criteria literally), the anti-goals (2.4) and the 2D-identity contract (11). Findings go back to a fix agent with the failing criteria quoted; repeat until clean (cap 3 rounds, then escalate to the user). M1 (infrastructure touching sail and race), M7 (extractions) and M12 (live) get a second, independent review. M2, M3, M4 also get a screenshot-review agent reading `docs/screenshots/view3d-boats/` for obvious defects (missing parts, wrong colours, floating crew), not for likeness.
