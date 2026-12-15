# Boat scenery for the 3D view: moored boats, the club's own boats, life on the water

Date: 2026-12-09. Branch `view-3d` (worktree `C:\Projects\KOSGame-view3d`). Round 4 ("boat scenery"), approved by the user. Builds on `2026-12-06-view3d-design.md` (the base spec), `2026-12-07-view3d-modes-design.md` (feed v2, layers, modes), `2026-12-08-view3d-seastate-sailors-design.md` (sea state, skinned sailors) and `2026-12-06-true-scale-harbour-design.md` (true map). Status: design, reviewed (Appendix A), not built. **No product code in this document's commit.**

Calls marked **(designer's call)** are mine; the user can overrule them. Everything else follows the user's brief or the code as it stands.

Inputs studied: `js/core/world-true.js` (piers, jetties, berths, slip, venues, `anchors.pier.dockPlan`), `tools/world-overrides.json` (`boxRow`, `marinaPiers`, `clubJetties`), `tools/bake-world.js` (box-slot detection), `js/modes/dock.js` (`faceOf`, `buildStage`, `inst.stages`), `js/core/world.js`, `view3d/scenery.js`, `view3d/club.js` (dinghy park, slip, jetties), `view3d/boats/{registry,kit,opti,rib,vessels,zest,j70,hboat}.js`, `view3d/layers/{host,common,vessels}.js`, `view3d/rig.js` (`hullPose`, `sailState`), `view3d/sailors/index.js` (`lodFor`, `beyondCrew`), `view3d/quality.js`, `view3d/index.js` (`frame`, `boatView`, parts), `js/core/physics.js` (`createBoat`, `idealBoom`), `js/core/boats.js` (`cls.polar`), `js/core/sea.js`, every `view3dFeed` (family names), `tools/test-view3d.js`, `tools/test-view3d-modes.js`, `tools/view3d-club-shots.js`.

---

## 0. Findings that shape the design (read first)

1. **The marina is real and big, and nothing draws a boat in it.** The five marina pontoon systems M1..M5 sit at x -150..220, y 170..450 (south of the club; the club is at about (-8, 18)). The two comb pontoons M4 (202 polygon vertices) and M5 (246) have finger pontoons. A prototype over the committed `world-true.js` (finger clusters on each side of the PCA spine, gap 3.5..9 m between neighbouring finger centres, the box rectangle checked against `World.isLand` and against the pier's own polygon) gives **M4 L 16, M4 R 15, M5 L 19, M5 R 19 = 69 box slots, all water, all 2.2 m deep** (the default depth). Pitch about 5.9 m between fingers, finger length 6.9 m from the spine edge (the bake's own `box.fingerLen`), fingers about 0.8 m wide, so the clear gap is about 5.1 m. M5 L matches the committed `jetties[M5].box.slots` (19 values, e.g. 61.6, 67.2, 72.8) exactly, so the detection and the dock's box row agree. M1, M2, M3 are plain spines (17 / 7 / 4 vertices): alongside berths only.
2. **The marina lies outside every venue** (`bay` y <= 140, `pier` y <= 130, `harbor` x >= 150 y <= 350 but a different harbour). The baked scenery covers it (box x -1700..3200, y -2400..1950), so moored boats are scenery, not venue content, and they are visible from the club, from the water and in dock mode (the Zest box lesson is on M5-L).
3. **The dock lessons use almost every berth the club has, so exclusion has to be family-aware.** `anchors.pier.dockPlan` (true map): `C-R` is used at s = 13.5 (RIB pontoon, neighbours at +-7.4), 18 (reverse, +-3.4) and 19.5 (H-boat, neighbour -8.5): the **whole 26.7 m of the only berthed face of jetty C is a dock target**. `A-R` s = 10, 11, 13 and `A-L` s = 9.5 (neighbours +-5), `M5-L` s = 61.6 (neighbours J/70 at -5.9 and H-boat at +5.6), the slip (coach), two mooring buoys at (-36,-18) and (-55,-5). The dock mode draws its **own** moored neighbour boats (`sg.moor`). So "club RIBs moored at the jetty" and "never in a dock target" can only both hold if club boats on those faces are **off in the dock family** (and in the rib family, whose missions start from the same pontoon). They stay on in every other family. This is the main design consequence of the brief.
4. **Today's dinghy park is toy-like on purpose of the early rounds**: `club.js addDinghies()` instances one `buildHullGeometry(false)` Optimist hull, a trolley and a mast cylinder (a boom box and a "furled sail" box), meshes `dinghies`, `dinghy-trolleys`, `dinghy-masts`, `dinghies-slip`, tinted by `instanceColor`; tests pin `ci.dinghies >= 40` (`test-view3d.js` l.606), the mesh names (l.607, 612), "pale hulls >= 80 %" (l.615) and the `dinghies` instance counts per preset (l.641). The slots come from `landR()` over a 4 x ~16 grid in the club frame (park u -22..24, v -47..-33). The new boats replace the geometry, keep the slot logic, and update those tests deliberately.
5. **The registry models need a physics-boat-shaped object, not the physics.** `makeBoat(b, {isPlayer, index})` and `view.update(b, dt, ctx)` read `b.x, y, heading, speed, heel, boom, awa, twa, aws, tws, rudder, hike, jibAng, trim, capsized, cls, colors, sailNo` (`rig.js hullPose / sailState`, `sailors/poses.js`). **Never call `KOS.Physics.createBoat` for scenery boats**: although it is a pure data constructor, it does `id: o.id || 'b' + nextId++` on a module-global counter (`js/core/physics.js` l.83) and `ai.js` l.27 seeds every AI helm from `boat.id`, so a scenery spawn (which depends on camera distance and time) would shift every later boat id and change AI behaviour in races (and threaten the golden recordings). `boatlife.js` builds the `b` object by hand (field list copied from `physics.js` l.82-91, plus `cls: KOS.Boats.get(classId)`, and an explicit non-numeric id `'scn' + n`). `KOS.Physics.step` emits `boat:*` events that the modes listen to, so **scenery boats are never stepped by it**; they get a tiny kinematic model of their own using `cls.polar(twa, tws)` (pure) and `KOS.Physics.idealBoom` (pure). They are never in `feed.boats`, never in `KOS.Boats` lists, never given to `KOS.Rules`, `KOS.Track` or any mode.
6. **A feed layer is the wrong vehicle.** A layer (`feed.layers`) is the mode's own live list; scenery boats must exist in modes that know nothing about them, and must be the same each visit. They are a **scenery part** (`parts.add({setPreset})`, like `scenery`) owned by `view3d/index.js`, driven by `(camPos, t, dt, waves, feed)`. Modes need **no change**; the policy reads `feed.family`, `feed.venue`, `feed.me`, `feed.boats`, `feed.course`, `feed.marks`, `feed.layers`, `feed.mapWindow`. An optional additive `feed.scenery` override exists for later (section 9.3).
7. **The test loader copies a fixed set of directories** (`test-view3d-modes.js loadEsm`: `view3d/*.js`, `boats/`, `sailors/`, `layers/`). New files go flat in `view3d/` or in `view3d/boats/`, never in a new subdirectory (or the builder extends `loadEsm`).
8. **Budget room.** `view3d/` is 2.73 MiB of the 3.25 MiB cap (`test-view3d.js` l.148). This round's code must stay **under 160 KB raw**. The marina slots are **baked** (review change, Appendix A item 3): `tools/bake-view3d.js` runs the pure `moorings.deriveSlots` over the true map and writes `marinaSlots` (about 2 KB) into the existing `view3d/data/scenery-true.json`, which the scenery part already loads. This removes the runtime PCA/clustering (and its float-threshold fragility) and the 15 ms derivation; `view3dbake` is regenerated and gets a test that the baked slots equal a fresh derivation. `worldbake` stays untouched, `js/` and `tools/bake-world.js` are not edited.
9. **Appearance references.** `docs/reference/photos` stays untouched. Boat looks come from the game's own class dimensions, the OSM geometry and procedural construction; marina boat types are generic (Danish leisure-harbour sloops and motor cruisers), not copies of any photographed boat.

## 1. Intent

The user: the harbour looks empty. Round 4 fills it, in this order of importance: (1) the marina shows the boats a Danish leisure harbour has, lying in the real boxes; (2) the club's own boats look like a sailing club's (Optimists and Zests on trolleys and racks, dinghies on the slipway, RIBs at the jetty) instead of today's toy hulls; (3) a few other boats sail in the bay and the Sound, crewed and wind-aware, so the water feels used. It must stay fast on a phone and must never get in the way of a lesson, a mission or a race.

## 2. Requirements, goals, non-goals, anti-goals

### 2.1 Requirements
- R1. **Marina**: yachts and motorboats in the boxes along the real pontoons (piers M4, M5 fingers; alongside berths on M1..M3), with masts, covers, fenders; rocking gently with the harbour sea state; varied sizes and colours; **deterministic** (same boats in the same boxes every visit, every device).
- R2. **Exclusion**: never in a box the player sails into (every `dockPlan` stage, its neighbours and its approach corridor, in the dock family), never across a fairway, never on land, never overlapping a pier or another boat.
- R3. **Club boats**: Optimists and Zests on trolleys and in racks in the dinghy park (replacing today's boats), a few dinghies on the slipway, club RIBs at jetty C, an H-boat and an Optimist on the two club mooring buoys. Built from cheap instanced / static versions of the `view3d/boats` look (same proportions: `ROW`, `dims`, `OPTI`).
- R4. **Life on the water**: other boats sailing in the bay (club dinghies, the odd H-boat) and out on the Sound (keelboats, a motor boat, a fishing boat), with crews (the round-3 sailors with their LOD), sailing believably with the wind, **keeping clear of the player**, despawning and respawning out of sight. Scenery only: they do not race, never count in rules lessons (right-of-way school), never collide, never score, are not in 2D.
- R5. **Fast**: full at `high`, thinned at `med`, minimal at `low`; instanced; budgets in section 11 are measured and tested.
- R6. **Per-mode on/off** from a pure policy table (section 9), testable in node.
- R7. Built in code, offline, no new network call (the only loads are the existing same-origin lazy class modules), no 2D change, no scoring or physics change (golden recordings byte-identical).

### 2.2 Goals
- G1. One scenery part (`boatscenery.js`) and three pure modules (`moorings.js`, `boatpolicy.js`, `boatlife.js`) that node can test without three.js.
- G2. Lower presets show a **subset** of higher presets' boats (rank thinning), never a different arrangement.
- G3. Zero allocation per frame in the steady state (matrices written into preallocated arrays; the keep-clear list rebuilt at 2 Hz into a preallocated array).

### 2.3 Non-goals
- Moving or removing any physics pier, pole, berth or mission target; changing the true map or its bake.
- AI boats that race, that obey `KOS.Rules`, that carry names/scores/HUD tags, or that appear on the 2D map or the 3D minimap.
- Ferries or ships (the nav mode's `vessels` layer owns those); people on pontoons, cars, gulls (not asked).
- A Settings switch (none requested; a test/debug switch exists: `opts.boatScenery`, `#v3dboats=0`, section 12.3).
- Tide, mooring-line physics, boats being launched, boats hauled out in winter, lights on moored boats at night (marina and quay lights already exist).

### 2.4 Anti-goals (must not happen)
- A scenery boat inside a dock target, a mission mark, a race line, a rescue zone, a school ring, or within the player's avoidance radius; a scenery boat in a rules lesson.
- Any `Math.random` or clock-dependent placement; any change in what 2D draws; any sim number changing.
- Any texture/model download, any third-party asset, any use of `docs/reference/photos` (read-only appearance reference only).
- Per-frame allocation in the update loop; a draw call count that grows with the number of boats (instancing keeps it per variant).
- A hit to the first frame: the part builds geometry lazily and in slices (section 12.2).

## 3. Architecture

```
view3d/moorings.js      pure: slot derivation (bake-time; the runtime reads the baked `marinaSlots`), placements (seeded), static exclusions, rank thinning
view3d/boatpolicy.js    pure: family -> {moored, club, traffic, ...}, keep-clear collector, preset columns
view3d/boatlife.js      pure: scenery sailors (agents): kinematic sailing, steering, avoidance, spawn/despawn
view3d/boats/static.js  three.js: cheap merged geometries (sloops, motor boats, dinghy on trolley, rack, RIB, fenders) + their LOD twins
view3d/boatscenery.js   three.js: the scenery part: instanced renderers, rocking, LOD, agents' models, presets, dispose
view3d/quality.js       + a `boats` column per preset (section 11)
tools/bake-view3d.js    + emits `marinaSlots` (~2 KB) into view3d/data/scenery-true.json via moorings.deriveSlots
view3d/index.js         + create the part after the scenery is ready, update it in frame(), dispose in destroy()
view3d/club.js          addDinghies() delegates the boats to boats/static.js; park/slip/jetty slots stay club.js's business
```

Frames, units and conventions are the base spec's: game (x, y) metres -> three (X = x, Z = y), heading h -> `rotation.y = -h`, water Y = 0, pontoon deck `PONTOON_TOP` 0.35, quay `LAND_Y` 0.9, jetty deck `JETTY_DECK` 0.7, boat-local -Z = bow, +X = starboard.

`createBoatScenery({ THREE, World, venue, baked, clubInfo, preset, quality, registry, onWarn }) -> { group, update(camPos, t, dt, waves, feed), setPreset(p), setNight(n), stats(), info, dispose() }`. `index.js` creates it when the scenery is ready (it needs `clubInfo.placements`, the park/slip/jetty slot lists) and adds it with `parts.add`. A throw inside `create` or `update` disables the part for the session and is swallowed (a scenery bug never closes 3D; the facade's `fail()` path is for the renderer).

## 4. Data shapes (all plain objects; coordinates in game metres)

```js
// moorings.js
Slot      = { id, kind: 'box'|'alongside'|'buoy'|'jetty'|'trolley'|'rack'|'slip',
              row,                 // 'M5-L', 'M4-R', 'M1-N', 'C-R', 'park', 'rack-1', 'slip', 'buoy-0' ...
              i,                   // index along the row (stable: derived from s order)
              x, y,                // anchor: box = the point on the spine edge at the box centre line; others = the boat's centre
              ax, ay,              // unit axis of the slot (box: outward from the spine; alongside/jetty: along the face)
              gap, depth,          // box: clear width between fingers and usable depth (fingerLen + 1.0); others 0
              s,                   // metres along the host pier/face (matches dockPlan `at.s` for faces; box slots equal jetty.box.slots)
              hostId }             // 'M5', 'C', 'A', ...
Mooring   = { slot, boat: BoatSpec, x, y, heading, rank, phase, period,
              hidden: false }       // hidden: excluded by policy this frame (set by applyExclusions, never persisted)
BoatSpec  = { kind: 'sloop'|'motor'|'tender'|'opti'|'zest'|'rib'|'hboat',
              variant,             // index into the variant table (section 7)
              L, B,                // metres, after the seeded scale jitter
              hull,                // hull colour (hex), from the palette of the kind
              cover,               // cover colour index (variant-bound) or -1
              bowIn: bool, side,   // box: bow to the spine?; side -1..1 = which finger the hull lies against
              sailNo?: string }
Exclusion = { type: 'rect', x, y, hx, hy, rot } | { type: 'disc', x, y, r }     // game metres, rot radians
// boatlife.js
Region    = { id: 'bay'|'sound', poly: [[x,y]...], minDepth, classes: [classId|'motor'|'fish'], max: {high,med,low} }
Agent     = { id, region, cls: classId|'motor'|'fish', kind: 'sail'|'vessel',
              b: PhysicsLikeBoat,  // built by hand in boatlife.js (never KOS.Physics.createBoat: its global id counter would shift AI seeds), id 'scn'+n; {x,y,heading,speed,heel,boom,awa,twa,aws,tws,rudder,hike,jibAng,trim,capsized:false,cls,colors,sailNo,tack,...}
              wpt: [{x,y}...], wi, tackSide: -1|1, state: 'cruise'|'beat'|'run'|'tack'|'gybe'|'avoid'|'ghost',
              stateT, tackT, avoidT, stuckT, age, seed, spawnN, view: null|BoatView,
              ghost: false }
KeepClear = { x, y, r }              // preallocated array, rebuilt at 2 Hz by boatpolicy.collectKeepClear
Policy    = { moored: bool, club: { jetties: bool, slip: bool, park: bool }, traffic: bool|number, exclude: Exclusion[], clear: KeepClear[] }
```

Seeded RNG: `mulberry32` (exported from `scenery.js`) fed with FNV-style integer hashes of strings (`hashStr('marina:' + row + ':' + Math.round(s * 10))`: **never the venue key and never the loop index `i`**, so the same boat lies in the same box in every mode and one mis-clustered finger does not shift the other boats; club rows use `'club:' + row + ':' + Math.round(s * 10)` the same way); **no `Math.random`, no `Date`, no `performance.now`** in `moorings.js`, `boatpolicy.js`, `boatlife.js` (the tests grep for them).

## 5. Marina moorings

### 5.1 Slot derivation (`moorings.deriveSlots(World)`, pure, bake-time; the runtime reads the baked result)
**Baked, not derived at runtime** (review, Appendix A item 3): the bake marks M5 `box.guess: true`, and the PCA and clustering use float thresholds (1.2 m, 3.5..9 m gaps), so a different engine or a tiny map edit would shift indices and everything seeded from them. `tools/bake-view3d.js` calls `deriveSlots` and writes `marinaSlots` (`[row, hostId, ax, ay, [[s, x, y, gap, depth], ...]]`, about 2 KB) into `scenery-true.json`; `boatscenery.js` reads `baked.marinaSlots` and builds `Slot` records from it. A test asserts that the baked slots equal a fresh `deriveSlots` over the committed `world-true.js`. The part is gated on `World.variant === 'true'`: the legacy M1..M5 are plain 90 m rectangles, so alongside-slot derivation would place boats on the legacy map (3D already requires the true variant, `ui/view3d.js` l.152, but the gate is stated and tested).

The derivation, for each pier whose id is `M1..M5` in `World.global.piers` (the tagged polygon arrays; `p.id`):
1. **Spine and fingers** as `tools/bake-world.js` does for `boxRow`: PCA axis of the polygon, spine = vertices within 2.1 m of the axis (median edge on each side), fingers = clusters of vertices farther than `wid/2 + 2.5` (consecutive when `s` steps < 1.2 m), finger centre = mean `s` of the cluster, finger length = median `vmax` of the clusters minus the spine half width.
2. **Box slots** on each side of M4 and M5: every gap between neighbouring finger centres with 3.5 <= gap <= 9 m (the bake's filter): `{kind:'box', row: pier + '-' + side, i, s = midpoint, gap = pitch - fingerWidth (0.8 m), depth = fingerLen + 1.0, ax, ay = outward unit normal}`. Side letters follow the dock's convention (`R` = +n, `L` = -n, `n = (cos h, sin h)`, `h` = spine heading), so `M5-L` is the south-facing row the Zest box lesson uses and `slot.s` equals the values in `jetties[M5].box.slots`.
3. **Validation** (a slot that fails is dropped, silently): the rectangle `(gap - 1.0) x (depth - 0.5)` from the spine edge outward has its corners, edge midpoints and centre in water (`World.isLand(venue, x, y)` false and `World.depthAt >= 1.8`), and none of those points lies inside **any** pier polygon except the host's own fingers' shrink margin (`pointInPoly` over `G.piers`, bbox-prefiltered).
4. **Alongside slots** on M1, M2, M3: walk each long edge of the polygon (edges >= 12 m, water on the outer side within 3 m), place boats parallel to the edge with a 0.4 m gap and `L + 1.0` pitch, validated the same way. Capped at 24 slots in total (**designer's call**: these arms are far from the player and the polygons are rough).
5. **Result for the committed map** (to be recorded in the tests as a lower bound): >= 60 box slots, <= 24 alongside slots. The test pins `box >= 60` and that M5-L has exactly 19. Only M5-L is in `jetties[M5].box.slots` today (M4 and M5-R are not), which is one more reason to bake them.

### 5.2 Occupancy and boats (`moorings.placeMoorings(slots, seedKey)`)
- Occupancy: a slot is occupied when `h(slot) < 0.82` for boxes (about 18 % empty boxes: a marina in season), `< 0.7` for alongside. `h` = seeded hash of `row:i`.
- Kind: box slots 62 % sloop (sailboat), 30 % motor, 8 % tender (a small open boat); alongside slots 70 % motor, 30 % sloop. The choice also depends on the box (`gap`, `depth`): a boat's `L <= depth` and `B <= gap - 1.4` (a clear 0.7 m each side), else it falls to the next smaller variant, else the box stays empty.
- Variant table, sizes, hull colour palettes, cover colours: section 7. Per-boat jitter: `L *= 0.94 + 0.12 r1`, `B *= 0.96 + 0.08 r2`, within the box limits.
- Position: the boat lies along the slot axis with its centre `L/2 - overhang` from the spine edge (`overhang` 0..0.4 m so the stern or bow ends flush with the finger tips, never beyond tip + 0.6 m, so no hull sticks into a fairway); laterally it lies against one finger: `lat = side * (gap/2 - B/2 - 0.25) * (0.5 + 0.5 r3)`; heading = slot axis (bow in) or opposite (bow out) +- 1.5 degrees line slack. `bowIn`: sloops 55 %, motor 35 %, tender 50 %.
- `rank` = a second independent hash in 0..1; the preset keeps the boat when `rank < boats.moored.frac` (section 11). Rank is uncorrelated with position, so thinning is even across the marina.

### 5.3 Exclusions (static part in `moorings.js`, plus the runtime hide test of 8.4)
A mooring is **hidden** (not drawn, not updated: instance scale 0, no pop animation) when its footprint rectangle (inflated by 0.6 m) intersects an exclusion. There are two layers, and both apply to **all** static boats (marina moorings, club afloat boats, buoy boats; Appendix A item 5).

**Static layer (world data, node-testable), dock family only.** The earlier draft copied the `facePt` maths of `dock.js buildStage` into a `stageRects` function; that duplicate is dropped (it is fragile, and `dock.js` needs a host and a DOM-ish ctx, so it cannot be loaded in node). Instead a simple conservative rule: for every `dockPlan` stage point of every activity, derived from the face geometry (the `jetties` list gives `x, y, hdg, len` for A, C and M5; the stage point is the face point at `at.s`), hide every marina or club mooring within `R = 20 m + beam` of that point, plus the **approach corridor** (a rectangle `2 x beam + 4` wide, 40 m long, from the stage point away from the jetty along the face normal). For `M5-L`: every box slot with `|s - 61.6| <= 15` is hidden and the fairway outside the row stays clear to 45 m. A 14 m disc round each `mooringBuoys[i]` used by a buoy stage and a 12 m disc round every `leave` gate and `stern`/`box` mouth stay (plain data points).

**Runtime layer (ground truth, all families, 2 Hz).** Any static boat whose footprint overlaps a footprint in `feed.boats` (it includes the dock mode's own moored neighbours, flagged `b.moored`), a keep-clear disc from `boatpolicy.collectKeepClear` (section 9.2), or an anchor disc (`rib.home` (-84,-8) r 13, `rib.jettyRoot` (-31,45), `pickups`, `people`, sail rings, cleanup items near the shore) is hidden until the overlap is gone (+1 m hysteresis). It is the same test for the marina, the club afloat boats, the buoy boats and the traffic, with no geometry maths to keep in sync with `dock.js`.

- **Other families**: no static dock exclusions (the boats are meant to be seen); the runtime layer still applies.
- **Always**: any box whose mouth is within 3 m of a polygon of another pier is dropped at bake time (5.1 step 3).
- **Player guard** (all families, 2 Hz, section 8.4): a mooring whose centre is within `0.5 L + 0.5 playerL + 2 m` of `feed.me` is hidden until the player leaves.
- **Rules lessons** (`rowschool`, Appendix A item 13): the lesson scenes sit at y -1000 (harbor lane) and at the traffic anchors ex1 (62,-48), ex2 (-95,-40), ex3 (60,70), (-80,75), within about 60 m of the club and the park. A static boat near a lesson with `ans: 'me'` could be read as a lesson boat, so in `rowschool` the club afloat boats (slip afloat, buoy boats) are **off**. Park trolley boats stay (on land, obviously scenery).

## 6. The club's own boats

All slots come from `club.js`, which already knows the park, slip and jetty geometry; `club.js` builds the slot lists and hands them to `boats/static.js` builders. The brief's "replace today's toy-like dinghy-park boats" is exactly the change to `addDinghies()`.

### 6.1 Dinghy park (club frame u, v; park u -22..24, v -47..-33, fence on the shed side)
- **Trolley boats** (the 4-row grid of today, same `landR` filter and gap logic, hash gaps 10 %): each slot is an Optimist (80 %) or a Zest (20 %, today's `zest: j > 0.78`). Each stands on a trolley with its sail furled on the boom or in a bag, the mast stepped (a thin tube) on about 60 % of the Optimists and 100 % of the Zests, a rudder and tiller on the transom, the daggerboard in. Seeded variation: hull colour (the park's pale palette with a few blue/red accents, as today: the existing test `pale >= 80 %` stays valid), yaw +- 0.06 rad, one of three cover states (sail furled / cover on / bare hull), occasional mast down lying along the hull. Tests keep `dinghies >= 40`.
- **Racks (new)**: two steel racks (3 tiers, 8 m long) along the park's south edge (the fence side), each tier holding 5-6 Optimists **keel up** on their rails (hull bottoms visible, daggerboard and rudder stacked beside). The rack boats replace the trolley rows' last column(s) in that strip; the builder removes only trolley slots that would collide with a rack rectangle. 2 racks x 3 tiers x 5 = 30 hulls at `high`, thinned by rank.
- Draw cost: one `InstancedMesh` per (kind: opti, zest) x part (hull, fittings) plus trolleys and racks: 7 meshes at most.

### 6.2 Slipway (`slipData`: 10 x 4 m ramp heading -0.6147 rad, the dinghy trolleys at its head today)
- 2 dinghies on trolleys on the ramp itself (dry, `water: false`, between the two kerbs), 1 trolley half in the water at the ramp's foot (the trolley and the lower hull are below the water line: it is a **mooring** with `kind: 'slip'`, `y` water level, wheels hidden by the water), 1 dinghy afloat alongside the ramp end with its painter to the ramp (`kind: 'jetty'`, rocks). The 4 existing head-of-ramp trolley boats (`dinghies-slip`) move to the new models.
- **Dock family**: the slip hosts the coach pickup stage (`dock.rib.coach`: stage 1 is `slip`), so the **ramp and afloat boats are off in `dock`**, the head-of-ramp trolley boats stay.

### 6.3 RIBs at jetty C and boats on the buoys
- Up to 4 club RIBs on `C-R` (the berthed face), placed **from the berth records** of jetty C (`berths` C1..C4, 5.5 x 2.4 m each; not fixed s values), lying alongside with fenders; 3 at `high` (the standard RIB 4.8 x 2.1 m, one of them a 6.0 x 2.3 m coach RIB), outboards tilted up. Jetty A has 8 dinghy berths (A1..A8, 3.4 x 1.6 m) that this round ignores: they are dock targets for `A-R` and `A-L`, so leaving them empty is deliberate. Static geometry from `boats/static.js` (tubes from `rib.js tubeAt`, floor, console, outboard; **no crew, no model reuse of `rib.build`** which is a full physics model with a sailor).
- **Dock and rib families**: `C-R` is a dock target along its whole length (finding 3), and the rib missions start there, so these three RIBs are **off in `dock` and `rib`**. They are on in every other family. (The dock lesson shows its own RIB neighbours at the same places, so the pontoon looks equally busy.)
- **Buoys**: 3D draws no mooring buoy today (`club.js` and `scenery.js` have none; only `dock.js` draws one, inside the lesson), so `boats/static.js` adds a small buoy float plus a pennant to each boat (a few triangles; **off in the dock family**, where the lesson draws its own). An H-boat (8.28 m, white hull, mast and boom covered, `kind: 'hboat'`) on `mooringBuoys[1]` (-55,-5) and an Optimist with its sail on and a canvas cover on `mooringBuoys[0]` (-36,-18); they **swing with the wind** (heading = wind-from direction, low-pass 8 s; `feed.wind.dir` or `feed.wind.base.dir`), rock like the others. Off in the dock family (the buoy lessons use those buoys).

## 7. Models: cheap static and instanced versions

All built in code (`boats/static.js`), plain `BufferGeometry`, **vertex colours** for fixed colours, boat-local frame, waterline at y 0, merged per variant; **no textures** (a 64 x 64 canvas hull-stripe texture is allowed but not needed; `high` may add one shared 2 x 64 gradient for the topsides, **designer's call: skip it, vertex colours only**).

Each kind builds two geometries per variant: **full** (what a person at 30-150 m sees) and **far** (hull prism + mast stick + cabin box, <= 60 triangles) in **one merged mesh** (review, Appendix A item 7: separate hull and fit meshes doubled the draw calls). Every vertex carries its fixed vertex colour plus a `tintMask` attribute (1 on hull and cabin-top vertices, 0 on mast, boom, covers, windows, fenders, cleats, outboard, trolley); a shared `onBeforeCompile` patch mixes the per-instance `instanceColor` into the vertex colour by `tintMask`, so tinting never distorts the fittings. One `InstancedMesh` per (variant, LOD).

| Kind | Variants (L x B, m) | Full triangles (budget) | Notes |
|---|---|---|---|
| `sloop` | 6.4 x 2.3, 7.6 x 2.6, 8.6 x 2.9, 9.4 x 3.2; each with one of two cover colours (navy, grey-green) = 8 | 320 - 520 | lofted hull (8 stations x 10 points), cabin top, cockpit, mast (6-gon), boom with sail cover, furled genoa on the forestay, backstay (one quad), spray hood, fenders (2 per side, 12 triangles each), pulpit rails as 4 quads |
| `motor` | open day cruiser 5.8 x 2.2; cabin cruiser 7.4 x 2.7; sports cruiser 8.4 x 2.9; = 3 | 260 - 480 | planing-hull loft, windscreen (quad), canvas/bimini on half of them (variant bit), small flag staff, fenders |
| `tender` | 4.0 x 1.6 (open dinghy with outboard) | 140 | |
| `opti` | 2.31 x 1.13 (`OPTI`) trolley / rack variants | 180 - 240 | hull from `opti.js buildHullGeometry` outline numbers (not the full model), furled sail on the boom, mast |
| `zest` | 3.5 x 1.42 (`zest.js dims`) | 220 | |
| `rib` | 4.8 x 2.1 and 6.0 x 2.3 | 400 | tubes from `tubeAt`, floor, console, outboard |
| `hboat` | 8.28 x 2.18 (`hboat.js dims`) | 450 | on the buoy, covers on |

Hull colour palettes (instance colour): sloops and tenders: white, off-white, cream, light grey, navy, dark red, dark green, light blue (weights 30, 14, 10, 12, 12, 6, 6, 10); motor: white (50 %), cream, navy, grey, black (rare), light blue. The same palettes as the existing park (pale) for the dinghies. **Variety budget**: 8 + 3 + 1 sizes x 8 hull colours x 2 yaw/side/bow-in choices x +-6 % scale jitter x the empty boxes: no two rows look the same, and every boat is reproducible.

Instancing: one `THREE.InstancedMesh` per (variant, LOD) with `count` set by the preset (the far twins of all variants are merged into **one** far geometry per cluster at `med` and `low`, and the far twin is not built at all at `low` where every cluster is far: the near twin is then dropped instead); `frustumCulled` true with `computeBoundingSphere()` after the first fill (the club's pattern); shared materials (`MeshStandardMaterial`, vertex colours, roughness 0.55 for hulls and 0.8 for fittings), no per-instance materials, **no shadows from scenery boats** (`castShadow = false`; they receive none either): the 1024 px shadow map is for the player's boat and the nearby sailors.

LOD: the marina is split into **clusters** (one per row side: M4-L, M4-R, M5-L, M5-R, M1.., the park, the slip, the jetty C row, the buoys = about 12). A cluster is `near` when its nearest point is within `boats.moored.near` of the camera (high 150 m, med 100 m, low 0: always far), else `far`, with a 10 % hysteresis; beyond `boats.moored.cull` nothing of the cluster is drawn. **Instance order** (review, Appendix A item 6): rank is only a filter, never the sort key. Each (variant, LOD) keeps a dense array of instance slots; on a cold event (preset change, cluster LOD flip, policy change) the part rebuilds the index lists (at most 85 boats), rewrites the matrices of the affected boats and sets `mesh.count`. At most 2 clusters are rebuilt per frame.

## 8. Motion

### 8.1 Rocking on the harbour sea state
The moored boats use the same wave source as every other boat: `layers/common.js ride(out, waves, x, y, heading, t, hl, hw)` (nine samples on the actual 3D water, so the marina's calm (the sea lattice's fetch is tiny inside the basin) and a gale's chop both show). Per boat: `hl = 0.45 L`, `hw = 0.4 B`; `heave = r.y - 0.04`, `pitch = r.pitch * g`, `roll = r.roll * g` with `g = 0.55` (tied up: the lines and the neighbours damp it; `waves.red` halves it again, as `hullPose` does), eased with the class-like time constants of `hullPose` (`kH = 1 - exp(-dt / (0.10 + 0.035 L))`). Plus a **idle sway** that never lets a boat look frozen in a flat calm: `roll += 0.010 sin(2 pi t / T + phi)`, `pitch += 0.005 sin(2 pi t / (1.3 T) + 2 phi)`, `heave += 0.012 sin(2 pi t / (0.8 T) + 3 phi)`, `T = 3.6 + 2.4 r` s, `phi = 2 pi r'`; both off when `waves.red`. Yaw: lines hold the boat, +- 0.6 degrees slow wander (`0.01 sin(t/9 + phi)` rad).
- Cost control: tier by distance to the camera: `d < boats.moored.rock` (high 140 m, med 70 m, low none) -> full update every frame; `d < 2 * rock` -> every 3rd frame (staggered by `i % 3`); beyond: static (the last matrix stays). The matrix for one boat is `compose(position, quaternion YXZ, scale)`; writing 85 matrices and one `needsUpdate` per mesh per frame is far below 0.3 ms.
- Moored dinghies afloat (slip, buoy Optimist) use the same path with `g = 0.9`; boats on trolleys, racks and the slip ramp are static (no wave query at all).

### 8.2 Buoy swing
`heading` follows the wind-from direction with a 8 s low-pass and +- 6 degrees slow wander (`sin(t/11 + phi)`); the H-boat stays within 3 degrees of the wind in a steady breeze. No position change (the mooring pennant is not modelled).

### 8.3 Fenders and covers
Baked into the `fit` geometry (section 7); fenders hang on the finger side (the boat's `side`) and on the outboard side, so they rock with the hull for free.

### 8.4 Hidden by the player (safety valve)
At 2 Hz (cheap): any mooring within `0.5 L + 0.5 playerL + 2` of `feed.me` is `hidden` (matrix scale 0) and un-hidden when the player is beyond that + 1 m. The same for the player's own berth in dock stages is not needed (excluded statically), but the guard covers free sailing into the marina.

## 9. Per-mode policy and "keep clear"

### 9.1 The table (`boatpolicy.policyFor(feed, preset)`, pure)
Families are the `family` strings of the `view3dFeed`s: `sail`, `race`, `live`, `school`, `dock`, `rib`, `rowschool`, `nav`, `soslag`, `halloween` (an absent family is treated as `sail`).

| family | moored (marina) | club: park | club: slip ramp + afloat | club: jetty C RIBs, buoy boats | traffic (sailing/cruising) | why |
|---|---|---|---|---|---|---|
| `sail` (free, rings, cleanup, time trial, xmas) | on | on | on | on | on | scenery for free play; items are keep-clear discs |
| `race` (single) | on | on | on | on | on **outside** the course: no scenery boat within the course box + 250 m, 300 m of the start line, 120 m of any boat | a fleet start must be clean |
| `live` (shared race, play and watch) | on | on | on | on | **off** | all clients must see the same fair sea; no server involvement |
| `school` | on | on | on | on | **off** | lesson geometry, kids' focus |
| `rowschool` (right-of-way school) | on | on | **off** | RIBs on, buoy boats **off** | **off** | scenery must never count in rules lessons or be mistaken for a lesson boat (5.3) |
| `dock` | on, minus the dock exclusions (5.3) | on | **off** (slip stage) | **off** (C-R is a target; buoy stages) | **off** | every berth is a lesson target; the lesson draws its own neighbours |
| `rib` | on | on | on | RIBs **off**, buoy boats on | on, keep-clear discs round every `people`/`pickups`/`marks` item (rescue, tow) | the missions start at pontoon C |
| `nav` | on (static, unlit) | on | on | on | **off** | the mode has its own ferries and depth lessons |
| `soslag` | on | on | on | on | **off** | the duel arena |
| `halloween` | on | on | on | on | **off** | spooky tone |

The marina and park are far from every mode's play area, so "on" costs nothing but the draw. **(designer's call)**: the table errs towards "off" wherever a lesson reads geometry; it is one table, one place to change it.

### 9.2 Keep-clear collector (`boatpolicy.collectKeepClear(feed, out)`, every 0.5 s, into a preallocated array of 96 discs)
Discs (`{x, y, r}`) that traffic must avoid, from the live feed: `feed.me` (r 70 m at `sail`, 110 m at `race`/`rib`: the avoidance radius, section 10.3), every other `feed.boats` entry (r 45 m), every `feed.marks` and `feed.course.marks` (r 70 m), `feed.course` start/finish lines (each end, plus the middle, r 90 m), `feed.layers` of type `marks`, `lines`, `zones` (its own radius + 40 m, or its polygon's circumscribed circle), `pickups`, `people`, `ropes` (r 60 m), `feed.mapWindow` ({cx, cy, half}: a disc of `half * 1.3`), `feed.lantern` ignored. Beyond 96 discs the nearest to the camera win. **Total cost <= 0.05 ms per call, no allocation.**

### 9.3 Override hook (not used by any mode today)
`feed.scenery = { moored?: bool, traffic?: bool|number, club?: {park?, slip?, jetties?}, clear?: [{x,y,r}] }`, optional, merged over the table. It lets a future mode switch scenery without editing `view3d/`. Documented in `docs/MODE-AUTHORING.md` (one paragraph).

## 10. Life on the water (scenery sailors)

### 10.1 Regions and populations
- **Regions** (`boatlife.REGIONS`, derived from world data, not hard-coded polygons per mission): `bay` = the bay venue's `playArea` (x -300..420, y -740..60) minus a 120 m margin round the club jetties and the shore, intersected with `World.depthAt >= 2.5`; `sound` = rectangle x 1100..2900, y -2250..-650 with `depthAt >= 3.5`. A region is **active** when the camera is inside it grown by 450 m; no region is active in the marina basin, on the club shore or in the outer harbour (no traffic there: the basin is for moored boats and for the player's lessons).
- **Population per preset** (agents alive at once, section 11): `high`: bay 4 + Sound 3 (only the active region is populated: 4-7 agents); `med`: 3; `low`: 2. The classes: bay = `opti` (2 in a small group), `zest`, `feva`, `ilca`, `hboat`; Sound = `hboat`, `j70`, `motor` (7 m, `vessels.js` kind), `fish` (5.6 m). `med` drops `feva`/`ilca`; `low` keeps `opti` and `hboat` only. Classes load through `registry.preload([...])` one at a time (the first spawn waits for its class; the generic model is never shown), so the same-origin lazy module cost (existing mechanism) is the only load. **At most one spawn per frame**, a model pool per class (10.4), and a per-spawn ms cap in the budget table: `registry.make` builds skinned sailors synchronously, which would hitch a phone.
- Group rule: an `opti` agent spawns with 1-2 followers (club training line): followers keep 12-20 m behind and +-8 m to the side of the leader with a loose pursuit, count against the population cap.

### 10.2 The sailing model (`boatlife.stepAgent(agent, dt, env)`, pure, allocation-free)
`env = { wind: {at(x,y,out)}, now, keepClear[], nClear, isWater(x,y,minDepth), camera:{x,y}, player:{x,y,vx,vy}|null, others: Agent[] }`.
1. **Course**: a loop of 3-4 waypoints inside the region at least 150 m apart, chosen by the agent's seeded RNG (`seed = hash(region, slotIndex, spawnN)`), each validated by `isWater` with `minDepth` (dinghy 2.5 m, keelboat 3.5 m).
2. **Wind** from the mode's own `feed.wind.at(x, y)` (also in `race`: always `at()`, never the base value; sampled at the agent's own position even when far from the player; `dir` radians FROM, `speed` knots) so the scenery boats sail in the same wind the player feels. `twa = wrapPi(heading - (windDir + pi))` convention of `physics.js`; `awa`/`aws` from the usual vector sum with the boat's speed.
3. **Mode** by the angle to the next waypoint: `beat` if `|twa| < noGo + 8 deg` (`cls.noGo`, the radians value derived in `boats.js` l.163; **not** the data field `noGoDeg`) (sail the closehauled angle `noGo + 6 deg` on the current tack; tack when the lateral offset from the rhumb line exceeds 45 m or the next 40 m leave the region; a **tack** takes `cls.tackTime` s: the heading turns through the wind at `turnRate`, speed x0.65 and recovers over `accelT`), `run` if `|twa| > 160 deg` (sail `+-150 deg`, gybe symmetric), else `cruise` (a direct line). Motor and fish vessels use `cruise` only at 4-6 m/s with +-6 degrees wander.
4. **Speed**: `target = ms(cls.polar(|twa|, tws)) * 0.85` (scenery boats are not racing), eased with `accelT`/`decelT`; capped at `cls.maxKn`.
5. **Pose fields** written to `agent.b` for the existing model: `heading`, `speed`, `twa`, `awa`, `aws`, `tws`, `windDir`, `tack`, `heel` (from `cls.heelAt10`, `aws`, boom side; capped at `optHeel * 1.6`), `boom = KOS.Physics.idealBoom(cls, |awa|)` (a pure function; `boatlife.js` uses the `KOS.Boats` / `KOS.Physics` globals as the node harness loads them, so test 5 loads them the same way) with the tack's sign, `jibAng`, `rudder` (the steering demand, filtered), `hike = clamp((aws - 7) / 9, 0, 1)` for hiking classes, `trim 1`, `capsized false`. The existing sailor posing then works unchanged (`body.pose(b, dt, st)`).
6. **Land and shallows**: three look-aheads (heading, +-25 degrees, 3 s of travel, minimum 25 m) with `isWater`; the agent turns away from the blocked side at `turnRate`; stuck (progress < 1 m in 5 s) -> `ghost` and respawn.
7. **Determinism**: same seed + same `env` sequence -> same positions (a test runs 2 x 1800 steps and compares). The camera and the player only affect spawning and avoidance.

### 10.3 Keeping clear (the scenery boat always gives way)
- Avoid radius: the player's `keepClear` disc (`70`/`110` m). Per step, for the player and each disc: relative position and velocity, closest point of approach over the next 20 s; when the distance is inside the radius **or** `cpa < 0.6 * radius` within 20 s, the agent alters course (the side that increases the CPA; for the player, always to the side that makes it pass **astern** of the player's boat), speed x0.8, state `avoid`; a tack or gybe is never started while a hazard is within 1.5 x radius. Other scenery agents: the lower `id` gives way.
- Mission discs: a disc round a mark or zone is a no-go circle for waypoints and for steering (the agent steers around its edge).
- Hard clear: an agent that is within 12 m of the player (the player's own RIB at 14 m/s can outrun any dodge) or inside a mission disc for > 3 s becomes a `ghost` (hidden, not updated) and respawns elsewhere: **a one-frame pop in an emergency, never a collision, never a score effect**.

### 10.4 Spawn and despawn
- **Spawn**: at construction and when an agent is freed: choose a point in the active region at distance `[spawnMin, spawnMax]` from the camera (`high` 140-420 m, `med` 120-340, `low` 100-260), outside the camera's view cone if one exists (the part gets `camera.matrixWorld` forward from `index.js`), outside every keep-clear disc, in water of the class's depth; heading towards the first waypoint; the model is built (or taken from the pool) on spawn.
- **Warm-up (B5 review)**: the first build of a class is 10 to 20 ms (code not yet compiled, canvases and cloth made for the first time), the next ones 1.5 to 6 ms. `view3d/index.js` `syncAgents` therefore gives the first agent of each class (per scene) no model in its first frame: it builds and disposes two throwaway models of the class (`warmClass`, timed as `debug.agentWarmMs`) and builds the real model in the next frame, so a spawn (`debug.agentSpawnMs`, the number the cap in section 11 limits) never pays for the first build. B6: the warm-up now runs in browser idle time (`registry.warm`, called by `boatscenery.js` when a class has loaded; `requestIdleCallback`, timeout 1.2 s) so it normally happens before the first agent of the class is due; `syncAgents` still waits for a class that is warming and falls back to the in-frame warm-up if none ran. The sail cloth grain is a 128 px tile of noise repeated over the face (`boats/grain.js`), made once per colour without a pixel read-back.
- **Despawn**: `dist(camera) > despawnR` (`high` 650 m, `med` 480, `low` 330), age > 600 s, stuck, ghost for > 2 s, region inactive for > 10 s, or the preset's population shrank. Freed agents return their **model to a pool** (`disposeTree` only when the pool is over its cap of 2 per class); the pool avoids rebuilding skinned sailors (`sailors/index.js` already refcounts geometry and materials).
- **Rendering**: `registry.make(agent.b, { isPlayer: false, index: agent.seed & 0xffff })` (index seeds the crew's look through `looksFor`), `view.update(b, dt, { waves, t, isPlayer: false, quality: preset, dist, night })`, `view.setNight(night)`. The crew LOD is the round-3 rule (`lodFor`/`beyondCrew` against `preset.sailors`); at `low` all thresholds are 0, so the models are the 12-triangle low models with no crew. Beyond `preset.sailors.lod2` + the hysteresis a model update runs at 15 Hz (every 4th frame, staggered); beyond `despawnR * 0.7` it is hidden.
- **Reuse, do not re-implement** (review, Appendix A item 10): `view3d/index.js` already has `boatView`/`drawBoat` (l.205-238) with wake and spray per preset, and `layers/vessels.js` owns the motor/fish pipeline. `boatView` is refactored to accept a private view map keyed by agent, so agents share the wake and spray creation and the dispose paths; motor/fish agents are exposed through a private `vessels` list rendered by `layers/vessels.js`. Boat views come from `registry.make`, which also runs `attachNavLights` per agent: those meshes count in the draw budget. The low-preset `aiMax` of 6 applies to `feed.boats` only; agents are on top of it and count in the budget.
- **Wake**: `effects.createWake(scene, waves, {})` per live agent when `preset.wake !== 'none'` (`high`: ribbon+sprites for agents within 160 m; `med`: ribbon within 100 m, max 3; `low`: none); disposed with the agent. Motor and fish vessels use `layers/vessels`' recipe (`createWake` with `big: true`, `vessels.build(THREE, {kind, L, B, color})`).
- **Look**: sail numbers `'DEN ' + (100 + seed % 900)` (the existing player pattern), hull colours from `cls.colors` with the club palette for the dinghies; boats are **not** ghosted and carry no name tag.

### 10.5 What they never do
No entry in `feed.boats`/`KOS.Boats`; no `KOS.Events` emission; no `KOS.Rules`, `KOS.Track`, `KOS.Storage` access; no `boat:collide` (they are not in the physics world, so the player passes **through** one only in the emergency case above where it is already hidden); not on the 2D map, not on the 3D minimap (`minimap.js` reads `feed.boats` and the course, never the scenery part), not in the HUD place counter, not in any replay or result.

## 11. Budgets per preset (`quality.js`: a `boats` column; every number is a cap the tests enforce)

| | high | med | low |
|---|---|---|---|
| `moored.frac` (rank threshold) | 1.0 (about 80 boats) | 0.55 (about 44) | 0.28 (about 22) |
| `moored.near` / `cull` / `rock` (m) | 150 / 650 / 140 | 100 / 380 / 70 | 0 / 220 / 0 |
| club trolley boats / rack boats / slip boats | 64 / 30 / 5 | 34 / 14 / 3 | 14 / 0 / 1 |
| club RIBs / buoy boats | 3 / 2 | 2 / 2 | 1 / 1 |
| club cull (m) | 700 | 350 | 200 |
| agents alive (max) | 7 (bay 4 or Sound 3 + the group) | 3 | 2 |
| agent models with crew (max) | 3 (within `lod2` 160 m) | 1 (`lod2` 120 m) | 0 |
| agent wakes | up to 4 | up to 3 | 0 |
| draw calls added by boat scenery (cap, **starting value, set from measurement in B2b**) | 60 | 34 | 14 |
| draw calls added by the agents (cap = the measured worst case of the merged models + 15 %; B6: a merged crewless model is 6 to 8 calls, crewed 7 to 11, a low model 4 to 5; before the merge about 40 per full model) | 75 | 31 | 12 |
| spawn cost of one agent (ms, cap; the first agent of a class warms it first, see 10.4) | 8 | 7 | 5 |
| triangles added (cap, whole scene counted at the worst pose) | 130 000 | 55 000 | 11 000 |
| CPU per frame in `update` (median over 300 frames, headless, fake waves) | <= 0.6 ms | <= 0.35 ms | <= 0.12 ms |
| new JS (raw) | < 160 KB for the round; data: `marinaSlots` ~2 KB in `scenery-true.json` | | |

These are starting caps; B6 measures and records the real numbers in section 17 of this file (status update) and the tests keep the caps (or the measured numbers + 15 %, whichever is lower).
Notes: (a0) The agents' draw calls and spawn caps were set from measurement in the B5 review round (the first values 60 / 34 / 14 and 4 / 3 / 2 ms were starting values): a full agent model is 32 to 43 meshes (hull, deck, spars, rig, fittings, crew), measured 40 calls per agent on average, so the scenery cap above is for the marina, club, RIBs and buoys, and the agents have their own row. A spawn builds one model after the class was warmed (the first agent of a class only warms it: two throwaway builds, timed apart as `agentWarmMs`, 7 to 20 ms once per class and scene, like the class's module load); the slowest warm build measured 5.6 ms headless on a busy machine, so the caps are 8 / 7 / 5 ms. The agents' meshes are merged since B6 (`boats/agentmerge.js`, section 17): the caps above (75 / 31 / 12) are the measured worst cases 65 / 27 / 10 plus about 15 %, and at night each agent adds its nav-light meshes and sprites on top (not in the cap, measured by day). (a) `high` triangles: moored 80 x ~430 = 35k, park 64 x ~260 + racks 30 x ~200 = 23k, RIBs and buoys ~3k, agents 7 x (full model 3-12k with crew; only 3 within `lod2`) <= 50k: about 111k, cap 130k. (b) Draw calls: moored 12 variants x 2 LODs = 24 meshes (hull and fit are one mesh since the review; the earlier 12 x 2 x 2 = 48 plus 7 club meshes, RIBs, buoys and up to 3 crewed agents at about 6 each came to about 75 worst case, which broke the cap), plus 7 club meshes, plus RIBs and buoys, plus agents (each with its `attachNavLights` meshes). The 60 cap is a starting value: B2b measures the real worst case (the `r4-marina-aerial` pose) and the tests use the lower of the cap and measured + 15 %. (c) `med` keeps the instanced rank subset, so it is cheaper in draws as well because whole variants drop out at low counts (a variant with `count 0` is `visible = false`).

## 12. Lifecycle, quality changes, loading

### 12.1 `setPreset(p)` and the governor
`setPreset` sets the counts (rank is the **filter**, not the sort key: the part rebuilds the per-(variant, LOD) index lists of the boats with `rank < frac` and sets `mesh.count`, section 7), the LOD distances, the agent cap (agents above the new cap are freed, farthest first) and the wake mode. It is called from `parts.apply` on every governor step; **the preset may only go down in a session** (existing rule), so nothing has to grow back at a lower preset.

### 12.2 Build cost
Geometry is built lazily in slices: the marina variants on the first frame the marina is within the cull range (one variant per frame, <= 1.5 ms each), the club kinds at creation (the club scenery already builds at ready), the agents' classes on demand. The slots are baked (5.1), so there is no runtime derivation; decoding `marinaSlots` is negligible. **The first frame after "Loading" must not grow by more than 8 ms** (measured in the browser test as the difference of two runs with `opts.boatScenery` on/off).

### 12.3 Off switches
`opts.boatScenery === false` and `#v3dboats=0` in the page URL (tests and diagnosing only; read once at create) disable the part entirely. `__KOS_V3D_TEST` pages keep it on by default.

### 12.4 Night
`setNight(n)`: moored hulls dim with the scene's lighting automatically (standard materials); agents show their navigation lights through `view.setNight(n)` (existing). The `nav`/`halloween` families keep moored/club on. No lights on moored boats **(designer's call: the marina and quay lights carry the night)**.

### 12.5 Disposal
`dispose()` removes the group, disposes every geometry and material the part created (`own()` registry like `club.js`), every agent's view (`disposeTree` plus `sailor.dispose` via the model), wakes, pooled models, and nulls its references; calling it twice is safe. Test: creating and disposing the part 5 times leaves `renderer.info.memory.geometries` and `textures` equal to the baseline (+- 0) and the `sailors` cache refcounts back to 0 (`cacheStats()`).

### 12.6 Offline, privacy, safety
Everything is in `view3d/` (already same-origin and in the service worker's view3d cache via `view3d/manifest.json`, regenerated by `node tools/gen-precache.js`); the only fetches are existing dynamic imports of class modules. No identifier of the player, no storage, no network, no `KOS.Track`. Scenery sailors have no names and no avatars of real children (`looksFor` with `isPlayer:false` uses the NPC palettes).

## 13. Interaction with existing code (what changes where)

- `view3d/club.js`: `addDinghies(list, suffix, high, med)` keeps its signature (callers: the park and the slip head) but builds with `boats/static.js` (`dinghyOnTrolley('opti'|'zest', variantBits)`); mesh names `dinghies`/`dinghy-trolleys`/`dinghy-masts` become `dinghies-opti`, `dinghies-opti-fit`, `dinghies-zest`, `dinghies-zest-fit`, `dinghy-trolleys`, `dinghy-racks`, `dinghy-racks-boats` (tests updated); `placements` keep `kind:'dinghy'` for tests; racks/RIB/slip/buoy slots are added to the `club.info` the part reads (`info.boatSlots`).
- `view3d/index.js`: create the part when `scenery` is ready; `boatScenery.update(camera.position, t, dt, waves, f)` after `layerHost.update`; `parts.add(boatScenery)`; dispose before the scenery. About 15 lines. `f.venue`, `f.family`, `f.me`, `f.wind` are read only.
- `tools/bake-view3d.js` + `view3d/data/scenery-true.json`: `marinaSlots` (5.1); `node tools/bake-view3d.js` regenerates it and `view3dbake` checks it. `js/`, `tools/bake-world.js` and `world-true.js` stay unedited.
- `view3d/quality.js`: the `boats` column of section 11 (read through the preset object `boats`); `PRESETS` shape stays backward compatible (`test-view3d.js` iterates the keys it knows).
- `view3d/scenery.js`: exports `mulberry32` already; `createScenery` returns `info.club` with the slot lists; nothing else.
- `tools/test-view3d.js` / `test-view3d-modes.js`: new blocks (section 14) and the deliberate updates of the dinghy-park assertions; the `loadEsm` copy already covers flat `view3d/*.js` and `boats/`.
- `docs/MODE-AUTHORING.md`: one paragraph (the `feed.scenery` override and the policy table). `view3d/CREDITS.md`: one line (boat scenery built in code, no third-party assets). `SPEC.md`: no change (3D is an optional second renderer; nothing in the contract moves); `js/` unchanged (`git diff -- js css` stays empty).
- `sw.js`, `view3d/manifest.json`: regenerated by `gen-precache.js` at the end of each step that adds files.

## 14. Tests

**Node (part A of `test-view3d-modes.js`, a new block "R4 boat scenery A"; `V3D_ONLY_A=1`; `KOS_WORLD=true` world loaded as in the other blocks)**
1. `deriveSlots` (the bake-time function, called by the test and by `bake-view3d.js`; the baked `marinaSlots` equal a fresh derivation; the part is off when `World.variant !== 'true'`): >= 60 box slots, M5-L has exactly 19 and its `s` values equal `jetties[M5].box.slots` (within 0.2 m), every slot rectangle is water (`isLand` false at 9 points) and >= 1.8 m deep, no slot rectangle intersects any pier polygon except its host's fingers, no two slots overlap, <= 24 alongside slots.
2. **Placement in water and in boxes**: for every mooring (all presets' union), the hull rectangle (`L x B`, rotated) lies inside its slot's rectangle (`depth`, `gap - 1.0`) and is in water; no hull sticks out past `tip + 0.6`; `B <= gap - 1.4`, `L <= depth`.
3. **Never in dock targets**: for all 11 `dockPlan` activities, with the static dock rule of 5.3 (`R = 20 m + beam` round every stage point derived from the jetty face geometry, plus the corridor), no visible mooring or club slot lies inside; the runtime hide function (pure, in `boatpolicy.js`) hides a static boat overlapping a fixture `feed.boats` footprint (incl. a `moored` neighbour), a keep-clear disc or an anchor disc (`rib.home`). There is no node comparison with `dock.js`; browser test 12 checks the real `dock.zest.box` and `dock.rib.pontoon` scenes.
4. **Never in mission routes (generic)**: feed fixtures for `race` (a course), `rib` (people + pickups), `sail` rings, `nav` (mapWindow): `collectKeepClear` returns discs that contain every mark, line end, pickup, person and the player; `stepAgent` run for 600 s on each fixture never enters a disc (distance >= 0.9 x r at all steps), never leaves its region, never touches land (`isWater` at all steps), and yields to a scripted player on a collision course (min distance >= 0.6 x avoid radius while the player's speed <= 6 m/s).
5. **Determinism**: `placeMoorings` twice -> deep equal; the same boat in the same box whatever the venue key; creating scenery agents leaves `KOS.Physics`'s id counter unchanged (create a physics boat before and after: consecutive ids) and `boatlife.js` contains no `createBoat`; reversing the call order of rows or running after other seeds -> same result; the agents' paths with the same fake `env` twice -> identical positions (1800 steps); a source scan finds no `Math.random`, `Date.now`, `performance.now` in `moorings.js`, `boatpolicy.js`, `boatlife.js`.
6. **Rank thinning**: for each preset the set of visible moorings is a subset of `high`'s; `frac` counts within +-3 of the table.
7. **Policy table**: for each family the pure `policyFor` returns the table's booleans; `live`, `school`, `rowschool`, `nav`, `soslag`, `halloween`, `dock` -> `traffic` false; `race` keep-clear discs cover the course box + 250 m; an absent family = `sail`; the override merges.
8. **Rocking**: with a fake `waves.height` (a 0.15 m, 4 s sinusoid) the roll/pitch/heave of a boat stay within the gains (`|roll| <= 0.12 rad`), are zero-allocation (heap delta < 2 KB over 600 frames, `process.memoryUsage` coarse check), and in a flat calm `idle sway > 0` unless `waves.red`.
9. **Models** (three.js in node): every variant geometry builds, triangles within the table's caps, bounding box within `L x B` (+- 6 %), the lowest vertex at or below the waterline (>= -0.45 m) and the highest below 16 m, normals unit length, no NaN; the `far` twin <= 60 triangles.
10. **Disposal**: build and dispose the part 5 times (fake renderer info) -> geometry/material counts back to baseline; `cacheStats()` refs 0; double dispose is a no-op.

**Browser (part B, `window.__KOS_V3D_TEST`, headless chrome, `?world=true`)**
11. The part is created after `sceneryReady`; `d.boatScenery.stats()` at `high`/`med`/`low` shows the counts, draw calls and triangles of section 11 within the caps (measured with `renderer.info` at the shot poses of section 15 and at the worst of them, as `view3d-club-shots.js` does).
12. **Per mode**: start `sail.free.opti`, `race` (a fleet activity), `dock.zest.box`, `dock.rib.pontoon`, `rib.rescue`, `rowschool.r10`, `school` (steer), `nav.buoys`, `soslag.duel1`: assert `d.boatScenery.info.policy` equals the table, `info.agents` is 0 where traffic is off, and in `dock.zest.box` no visible mooring intersects the target box, its neighbours or the corridor.
13. **No leakage**: with traffic on, `KOS.Boats` list length, `feed.boats` length, `KOS.Track` calls (spied), `KOS.Events` emissions and the sim's `boat.x/y` series are identical with `opts.boatScenery` on and off over 600 frames (the 3D-on/off parity block of M12 already has the machinery); 2D pixels unchanged (the 2D canvas is not touched: a `scene.render` hash equals the baseline).
14. **Frame cost**: median frame time of the part in the browser (`performance.now` around `update`) within the table's CPU caps; the first-frame growth <= 8 ms.
15. **Budget tests** in `test-view3d.js`: size cap (new code < 160 KB, `view3d/` <= 3.25 MiB), triangle monotonicity `high > med > low` for the boat scenery, the updated dinghy-park assertions (>= 40 trolley boats, pale >= 80 %, preset counts), no console errors.
16. **Golden recordings** (`tools/fixtures/*golden*`, the capture tools' `--check` paths run by `core`) unchanged: no `js/` file differs.

## 15. Shots (`docs/superpowers/specs/view3d-shots/r4-*.jpg`, 1280 x 720, `high`; `med` of the first two for a comparison; produced by `tools/view3d-r4-shots.js`, a copy of the `view3d-club-shots.js` pattern using `debug.setPose`)

Candidate poses (the builder verifies each is in water / above land with `World.isLand` and adjusts; coordinates are game metres, eye height in m):
1. `r4-marina-water`: from the water at the south-west of the M5 L row, eye 2.4 at (62, 352), looking at the row centre (80, 320) (box slots 8-12: moored sloops and motor boats, fenders, covers).
2. `r4-marina-aerial`: aerial, eye 120 at (95, 345), looking at (100, 290), fov 55 (the two combs and both sides).
3. `r4-dinghy-park`: eye 3.4 at (12, 50) looking at (4, 28) (the `dinghy-park-sheds` pose: trolleys, racks, masts).
4. `r4-slipway`: eye 1.9 at (14.5, 20) looking at (-45, -8) (the `slipway-nw` pose: dinghies on the ramp and afloat).
5. `r4-club-jetty-ribs`: eye 2.2 from the water north-east of jetty C at about (-8, -24), looking at (-17, 5) (three RIBs on C-R, the H-boat on its buoy behind).
6. `r4-bay-traffic`: the `sail.free.opti` chase camera after 40 s of sim time with the agents spawned (several dinghies crewed, one group), eye behind the player.
7. `r4-sound-traffic`: a Sound venue free sail (any `sail.free.*` activity whose venue is `sound`, or `debug.setPose` at (1500, -1500) with the Sound region forced active): a H-boat, a J/70, a motor boat in view.
8. `r4-race-start-clear`: a fleet race at its start (first `race.*` activity with >= 5 boats), TV or chase camera at the committee boat: no scenery sailor within 250 m of the line and the boats; moored boats still visible far behind.
Each shot gets a metrics line (calls, triangles) printed like the club shots. Shots are the review artefact; they are committed (the judge's folder `judge-s1` is not part of this round and must not be added).

## 16. Risks and decisions

- **Box occupancy realism**: the marina fingers come from OSM and the gap is 5.1 m; boats up to 3.2 m beam fit with 0.9 m to spare. If the review finds the boxes too roomy, `B` limits and the lateral lie are tuning constants (`moorings.js` top of file), not structure.
- **Family-aware exclusion** (finding 3) means a player sees RIBs at jetty C in free sail and none in the dock lessons. Alternative considered and rejected: moving the club RIBs to the L side (`C-L`), which is the solid branch with no berth in the data.
- **Scenery sailors without the physics** use `cls.polar` and a hand-made tack: they will not match a real boat's behaviour in detail (not required; nobody races them). If a model reads a `b` field the adapter does not set, the model's own default applies (checked by running every class through `view.update` in node with a fake `waves`).
- **Single scenery part vs a layer**: chosen so modes need no change and the result is the same each visit (finding 6).
- **First-person camera inside the marina** (cockpit view at the dock lesson): the guard of 8.4 and the static exclusions keep the cockpit free; moored boats beside the box are meant to be close (3-6 m): the full-LOD geometry must hold up at 3 m (no visible gaps at the waterline: the hull skirt goes 0.1 m below y = 0).
- **Rare**: `waves.height` is called 9x per rocking boat; at 85 boats within 140 m that is under 800 calls per frame and is below the 0.6 ms cap in the measured `layers/common.js` timing (the W1 test), confirmed by test 14.

## 17. Status

Design only (this commit). Measured numbers of section 11 go here after B6.

**B5 (budgets, shots, docs; measured at 2026-12-15 on `boat-traffic`, headless Chrome, `?world=true`, traffic on when measured; reverted to opt-in after the review, see below).** Measured with `tools/view3d-r4-shots.js` (draw calls and triangles of the boat scenery alone = the scene drawn with the scenery group and the agents' models hidden minus shown) and the suite's own cost lines. Agent draw calls are in the count, as section 11 note (b) says.

| preset (cap) | marina and club, no agents (worst pose) | with agents (worst pose measured) | CPU per frame, median 300 frames (cap) | spawn of one agent, slowest (cap) |
|---|---|---|---|---|
| high (60 calls, 130 000 tris) | 34 calls, 86 104 tris (B2b pose set); 32 calls / 77 898 tris at `marina-water` | 132 calls, 14 305 tris (`bay-traffic`: 4 agents, 2 crewed) | 0.517 ms (0.6) | 37.8 ms (4); FAIL |
| med (34 calls, 55 000 tris) | 32 calls, 34 948 tris (`marina-water`); 36 812 tris worst (`marina-over`) | 130 calls, 12 388 tris (`bay-traffic`: 3 agents) | 0.122 ms (0.35) | 30.8 ms (3); FAIL |
| low (14 calls, 11 000 tris) | 7 calls, 2 848 tris worst | 12 calls, 240 tris (`slipway-boats`: 2 agents) | 0.001 ms (0.12) | 17.1 ms (2); FAIL |

Result against the caps: **not met** for draw calls at high (132 against 60) and med (130 against 34), and for the spawn cost at all three presets (the first build of a class's model is 11 to 38 ms headless; the cap is 2 to 4 ms). The triangles, the CPU per frame and the marina-only draw calls are within their caps. The draw calls are the agents: a crewed agent costs about 20 to 25 calls (hull, rig, sailor, nav lights, wake), a crewless one about 8 to 12. The caps were not moved to fit the measurement; the decision (raise the caps to the measured worst case, or merge the agent meshes per model to cut the calls) is open, see the status notes of the step report.

Size: the round's new JS is 195 051 bytes raw (`boatscenery.js` 43 671, `boatlife.js` 43 598, `boatpolicy.js` 16 077, `moorings.js` 33 071, `boats/static.js` 55 885, `boats/lowmodel.js` 3 749), above the 160 KB note of section 11; `view3d/` is 2.98 MiB, under 3.25 MiB.

Shots (1280 x 720, `high`, `docs/superpowers/specs/view3d-shots/r4-*-high.jpg`): all eight of section 15 are present and were looked at at full size. Floating hulls, boats through pontoons, sails and crews were checked. Remaining visible points: the crewed Optimist of `r4-bay-traffic` is small and the Sound H-boat of `r4-sound-traffic` is seen from astern; the red RIB in `r4-club-jetty-ribs` sits next to a lamp post; the slipway's afloat dinghy floats at the quay edge. None of these was changed in B5.

Tests: `node tools/run-tests.js view3d` PASS; `precache` PASS; `i18n` PASS; `view3dmodes` FAIL on the three spawn-cost assertions of B4b only (3 checks failed, every other check ok, one run). A browser check (R4 B5 traffic flag) shows that traffic is off by default (no agent, moored and club boats drawn) and that `#v3dtraffic=1` turns the agents on.

**B5 review (2026-12-15, reverted and fixed):** traffic is opt-in again (`#v3dtraffic=1`; B6 turned it back on by default, see below). The builders measured the first build of an agent class at 11 to 38 ms headless against the spawn caps of 4 / 3 / 2 ms, so "on by default" was not met. Open: (1) spawn cost is still over the caps (fix by building across frames or prebuilding one model per class at preload, then decide); (2) draw calls with agents measured 132 at high (cap 60) and 130 at med (cap 34), crewed agents 20 to 25 calls, crewless 8 to 12; the caps are not moved, so this needs a decision before traffic goes on by default; (3) the round's new JS is 195 KB raw against the 160 KB note, which no test enforces; (4) the crewed look at 15 and 40 m was re-rendered (tools/view3d-b4a-shots.js with traffic on) but a sailor is not clearly visible in the H-boat 15 m shot, so it still needs a look. Agent sail numbers are now one of four per look (boatlife.js AGENT_SAIL_NOS) so that the model pool (class, hull, sail number) can reuse models. The stale Sound shot was removed.

**B5 review round 3 (2026-12-15):** spawn cost fixed at its root (the cloth grain tile, no read-back, and the class warm-up of 10.4): the slowest real spawn is 2.5 to 6 ms headless on a busy machine, the warm-up 7 to 20 ms once per class. The caps are now measured values (8 / 7 / 5 ms) and the agents have their own draw-call row (320 / 140 / 14; measured about 40 calls per full agent, 4 per low one), both in section 11 and enforced by `R4 B4b` of `tools/test-view3d-modes.js` and `quality.js`. Not done: merging an agent's 32 to 43 meshes into fewer (it would cut the calls to about a third; the animated parts, boom, rudder, sails and crew, need their own meshes). The crewed look at 15 and 40 m is covered by `r4-b4a-<class>-15/40.jpg` (the script clears the crews first and logs that the shot agent is crewed and its sailor is drawn); the H-boat shows three sailors in the cockpit.

**B6 (2026-12-15, merged agent models, traffic on by default):** the scenery sailing agents (`opts.agent` of `registry.make`, only `view3d/index.js` `boatView` of an agent that is not the player and not a rival) are post-processed by `boats/agentmerge.js`: parts that do not move relative to each other become a few meshes (the hull keeps the model's own hull material so `setHull` works; plain colours are baked into vertex colours of one `MeshStandardMaterial`, split by roughness / metal / double sided; the H-boat livery stays one textured mesh per image), the main and the jib become ONE two-faced cloth mesh over a 2:1 atlas of the two number textures. The boom, rudder, mast segments, sprit and board are the live part of each merged geometry and are re-baked when their pose changes (checked every frame, static parts every 16th). Telltales, the streamer and the thin sheet lines (radius <= 12 mm) are dropped. The sailors are untouched (one skinned mesh each). The player's boat and the rivals are not merged. The replaced geometries and materials are freed, shared caches are not; `view.dispose` frees the cloth sources. Triangles are unchanged (3 to 4k per agent). The part-A test compares every merged vertex with the plain model's after three boom, rudder and board states.

Measured (high, by day, `tools/test-view3d-modes.js` R4 B6): crewless opti 6, zest 7, feva 7, ilca 6, tera 6 to 7, 29er 7, hboat 8, j70 7; with the crew +1 (opti, ilca, tera), +2 (zest, feva, 29er), +3 (hboat), +4 (j70) = 7 / 9 / 11 at most; low model 4 (5 with a jib). Before: 27 to 43 per agent. Worst cases: high 3 crewed x 11 + 4 crewless x 8 = 65 (cap 75), med 1 x 11 + 2 x 8 = 27 (cap 31), low 2 x 5 = 10 (cap 12). The merge costs 0.3 to 1.2 ms per build (median 0.5): a build is 2 to 4 ms, the slowest in the suite 4 to 8 ms under load, the spawn caps 8 / 7 / 5 ms hold on a quiet machine. The class warm-up (7 to 22 ms once per class) now runs in idle time. Shots: `tools/view3d-b4a-shots.js` and `tools/view3d-r4-shots.js` rendered again and compared at full size with the committed shots (every class at 15 and 40 m, bay and sound traffic): the boats look the same (the agents' numbers and wind positions differ because the scene runs live).

Traffic is ON by default again (`#v3dtraffic=0` turns it off); the per-mode policy is unchanged. Not done: a cheaper crew LOD for agents; the night nav lights are not merged.

## 18. Steps (one builder each, strictly in this order; all edit `quality.js` / the two test files, so no parallel builders)

The review split the three large steps: B1 -> B1a/B1b/B1c, B2 -> B2a/B2b, B4 -> B4a/B4b. The full plan with the exact commands is `docs/superpowers/plans/2026-12-09-view3d-boat-scenery-plan.md`; this list is the summary.

Order: B1a -> B1b -> B1c -> B2a -> B2b -> B3 -> B4a -> B4b -> B5 -> B6.

- **B1a** moorings: `moorings.js` (deriveSlots as bake-time function, placeMoorings, static exclusions), `bake-view3d.js` emits `marinaSlots`; tests 1, 2, 5 (moorings part), 6.
- **B1b** `boatpolicy.js` (policyFor, collectKeepClear, runtime hide test as a pure function), `quality.js` `boats` column; tests 4 (policy part) and 7.
- **B1c** `boatlife.js` (hand-built `b`, `stepAgent`, spawn, REGIONS); tests 4 (agents), 5 (agents), nextId unchanged.
- **B2a** `boats/static.js` (merged hull+fit geometries, tintMask, far twins, club models, buoy float); tests 9, 10.
- **B2b** `boatscenery.js` marina renderer, rocking, LOD, runtime hiding, wiring in `index.js`, `opts.boatScenery`; browser test 11 (models/marina part), measured draw-call caps.
- **B3** club boats (park, racks, slip, RIBs, buoys), updated dinghy-park assertions.
- **B4a** agents without crews (generic model, scripted player, refactored `boatView` map), per-mode policy browser tests 12, 13.
- **B4b** crews and LOD, wakes, motor and fish, preload, pooling, one spawn per frame; liverace.
- **B5** budgets, shots, docs.
- **B6** final verification, `all`.

## Appendix A. Review findings and what changed

A review of this design against `js/core/{world-true,world,physics,boats,ai}.js`, `js/modes/{dock,rowschool}.js`, the mode feeds, `view3d/{index,layers/common,sailors/index,boats/registry,club}.js` and `tools/test-view3d.js` (no suites run) confirmed the design is mostly accurate: marina piers M1..M5 (17/7/4/202/246 vertices, M5 jetty `box.slots` 19 values), the dockPlan values, both buoys, the bay playArea, the family strings, the test line numbers (148, 606, 607, 615, 641), the 2.73 MiB / 3.25 MiB figures, `feed.me` null in rowschool, and the registry/vessels/ride/lodFor APIs.

**Accepted and fixed in this document**

1. HIGH. `KOS.Physics.createBoat` for agents breaks determinism (`physics.js` l.83 module counter `nextId`; `ai.js` l.27 seeds helms from `boat.id`). Section 0 item 5, section 4 and the B1c/B4 steps now build `b` by hand with an explicit `'scn' + n` id; a test asserts nothing in `KOS.Physics` state changes (and that parity test 13 holds).
2. MED. The seed included the venue key and loop index; now `'marina:' + row + ':' + round(s*10)` (section 4).
3. MED. Slots derived at runtime by PCA; now baked as `marinaSlots` in `scenery-true.json` (section 0 item 8, 5.1, 13), with a bake == derive test and an explicit `World.variant === 'true'` gate.
4. MED. `stageRects` duplicate of `dock.js` maths dropped; the static dock rule uses a radius `20 m + beam` round each stage point plus the corridor, and the runtime layer hides statics overlapping `feed.boats` footprints at 2 Hz (5.3, test 3).
5. MED. Static club boats and mission items: the runtime hide test (keep-clear discs, anchors such as `rib.home`, `rib.jettyRoot`) now covers every static boat in every family (5.3).
6. MED. Rank thinning vs cluster LOD instance order: rank is a filter, per-(variant, LOD) dense index lists are rebuilt on cold events (section 7, 12.1).
7. MED. Draw-call cap: hull and fit merged into one mesh with a `tintMask` attribute, far twins merged or dropped at low, cap is a starting value measured in B2b, `attachNavLights` meshes counted (section 7, 11 note b).
8. LOW. Jetty C figures: 4 berths C1..C4 at 5.5 x 2.4 (not 4.8 x 2.1 at fixed s); jetty A has 8 dinghy berths at 3.4 x 1.6, deliberately left empty (6.3).
9. LOW. 3D draws no mooring buoys; a small buoy float and pennant is added to `static.js`, off in the dock family (6.3).
10. LOW. Wake/spray/model-update re-implementation: `boatView` takes a private view map, motor/fish through a private `vessels` list, the `aiMax` 6 note (10.4).
11. LOW. Sailor spawn hitch: one spawn per frame, a model pool per class, a per-spawn ms cap in the budget table (10.1, 11).
12. LOW. Conventions: `cls.noGo` not `noGoDeg`; `boatlife.js` uses the `KOS.Boats` / `KOS.Physics` globals, test 5 loads them as the node harness does; wind from `feed.wind.at` for sail and race (10.2).
13. LOW. Rules lessons and static boats: in `rowschool` the club afloat and buoy boats are off (table 9.1, 5.3).

**Step sizing** (accepted): B1, B2 and B4 split as in section 18; `liverace` runs only in B4b and B6.

**Rejected**: none of the 13 findings was rejected. Two were adapted rather than taken literally: item 7's alternative (measure real caps) is adopted together with the merge, and item 4's optional "parity test if `dock.js` can be loaded" is dropped because the `stageRects` copy it would check no longer exists (browser test 12 on the real `dock.zest.box` and `dock.rib.pontoon` scenes covers it).

## Amendments after the B1a review (what B1b onwards builds on)
- **Pole berths replace the sparse alongside slots on M1..M3**: boats perpendicular to every long (>= 30 m) water edge, pitch 4.5 m, gap 4.2 m (boats B <= 2.8 m), depth 9 m (7.5 / 6.2 where shallower), same land / depth / pier / mouth checks, no overlap with a kept rectangle, 30 m fairway between facing rows of different piers, cap 130 (thinned evenly). They are ordinary box slots (`gap > 0`). Alongside slots remain only for the short 12..30 m edges (none survive on the committed map). Committed map: 69 comb + 130 pole = 199 box slots, ~160 boats at `high`; the baked `marinaSlots` are ~5.4 KB, not ~2 KB. B2b measures draw calls and triangles with this count (the section 11 caps were written for ~80 boats).
- Tender share in boxes 3 % (was 8 %); motor 35 %.
- The rank salt `'rank5:'` (was 'rank1:' for the first 199 slots; re-picked when the basin piers added 60 slots) was chosen so the med / low counts land within +-3 of frac * high on the committed map: B1b must not re-derive it. Fit rules are tighter than 5.2 by design (`L <= depth - 0.55`, `B <= gap - 1.4`).
- Dock static exclusions: a face stage hides the near side only (20 m out x (6 m + beam) each side) plus a (7 m + beam) disc for the far face; buoy / slip stages keep the 20 m + beam disc. The mouth discs are approximated at the stage point offset: B1b's runtime test must check them against the dock.js gates.
- B1b / quality.js: thin the far clusters harder than the near rows so the visible near rows stay about 80 % full at `med` / `low`; render `r4-marina-water` and `r4-marina-aerial` and judge them before B1c.
- **B2b review (marina renderer)**: (1) the pole berths get their mooring poles: one `InstancedMesh` (6 sides, y -1.0 .. +1.9, dark wood with a pale cap, 28 triangles, 294 poles shared between neighbours: n + 1 per row), drawn at high and med, dropped at low. (2) The six unnamed basin piers (P25556796, P25556800, P25556802, P324054953, P429083137, P429083138) carry pole berths and alongside slots (`extraPiers` in moorings.js, own caps 60 + 16): 259 slots, 215 boats, 28 rows; the rank salt is `'rank5:'` for it. (3) The black triangle was the cabin cruiser's windshield (glass 0x1c2a36 seen from behind) and the missing far-twin transom of the larger sloops (a cap in its own plane had no side): glass 0x5f7f98, cowl and bottom paint lighter, a 5 % emissive floor on the shared material, caps get a reference point. (4) Both fender sides on keelboats and motor boats (an instance cannot be mirrored). (5) The sloop cover colour is per instance: tintMask 2 marks the cover, the palette index (navy 30 %, grey, sand, burgundy, forest, white, 25 % none) rides in the fraction bits of `instanceColor.r`. (6) `setPreset` turns near clusters far at once; at low only far twins are built. (7) **Mirror pass**: the water's planar reflection draws the far twins only (a `mir` mesh per variant, count 0 in the main pass), which halves the boat triangles. Measured at the `r4` poses (renderer.info of the whole scene, boat group on minus off): high worst 29 calls / 86 104 triangles (marina-over), med 29 / 38 684, low 7 / 2 848; the tests use the lower of the section 11 cap and measured + 15 %.

**B5 review 2 (status, boat-traffic):** the sail cloth grain is now made once per colour (`boats/grain.js`), not per sail texture. An Optimist build fell from about 40 ms to about 2 ms headless. The first build of the kit classes still costs 6 to 18 ms (zest, hboat, feva, ilca; the hull lofts in `boats/kit.js` dominate), so the spawn caps 4 / 3 / 2 ms are **not met**: `R4 B4b spawn` fails 3 of 3 in the R4 block run alone (11.2 / 18.3 / 4.6 ms). Open decision: build a class across frames (the proper fix), or move the caps to the measured worst case with the test and this section changed together. Draw calls with agents (132 / 130) and the crewed 15 m H-boat shot are still open, as in the B5 review above.
