# True-scale harbour: redraw Svanemøllebugten at 1:1

Date: 2026-12-06. Branch `true-scale` (worktree `C:\Projects\KOSGame-truescale`, from `main`).
Status: design, not yet built.
Inputs: `js/core/world.js`, the 3D spike georeference (`C:\Projects\KOSGame-3d\proto\3d\scenery\README.md`, `tools/build-scenery.js`), and a read-only dependency inventory of every consumer of `KOS.World`.

Calls marked **[designer call]** are my decisions. They can be overruled, but the plan assumes them. Section 13 lists the few questions only the user can answer.

---

## 1. Intent and why

`js/core/world.js` is a hand-traced, stylised map of Svanemøllebugten in "metres". The 3D spike georeferenced it against OpenStreetMap and found:

- The club basin, the island breakwater and Badestrandens mole are drawn about **2x real size** (similarity fit scale 1.973, rotation 1.58 deg, RMS residual about 45 m around the basin). The basin is about 560 m wide in the game and about 280 m in reality. The island is 190 m vs 80 m, and the mole 290 m vs 105 m.
- The error is not uniform. It is about 2.0 E-W around the basin, about 1.5 N-S toward Tuborg and the marina entrance, and the Nordhavn side is mostly invented. The forfyr light is 450 m off and the Færgehavn Nord breakwater tip is 380 m off. The Silo is really about 1.1 km south of the club, not on Færgehavn Nord. Tuborg Havn is several hundred metres from where the game draws it.

The user chose to redraw the harbour **at true scale** so that the 2D game and the 3D view share one accurate map. Real buildings, photos from the water, weather at the real spot, and later a GPS "where am I" all then line up without per-feature fudging.

Boats are already 1:1 (Opti 2.31 m, H-boat 8.28 m). Only the water and land around them are wrong. So this is a map change, not a physics change.

## 2. Goals, non-goals, anti-goals

**Goals**
1. One world frame where 1 game unit = 1 metre on the ground, with a documented, tested lat/lon <-> game transform.
2. Coast, moles, breakwaters, harbour outlines and landmarks baked by a repeatable tool from source data, plus a small hand-authored overrides file for gameplay details.
3. Every existing activity works on the new map: courses, docking, rowing school, RIB, sail school, nav, Soslag, seasonal events, quiz/nav, hub, live races.
4. Mode code stops holding world coordinates. Modes read named anchors from `KOS.World`, so the next geometry change only touches data.
5. Old and new maps coexist behind a flag until the switch, and the test suite stays green at every step.

**Non-goals**
- Photo-real 2D rendering, orthophoto draping, or 3D in the main game. The 3D spike stays a spike.
- Real bathymetry to the decimetre. Depth stays a gameplay layer that is plausible against the chart (see 5.4).
- Modelling all ~40 piers of Svanemøllehavnen, or Hellerup/Tuborg in detail. They get outline accuracy, not berth accuracy.
- Changing physics, AI, boats, the hit()/depthAt() API, or the venue shape in `SPEC.md`.

**Anti-goals (must not happen)**
- Breaking any existing activity, or leaving one silently degraded (for example marks quietly falling back onto land).
- Making the basin or bay **feel cramped for kids**. The real basin is about 280 m across, which is about 120 Opti lengths. That is roomy in reality, but only if the camera and the activity distances are re-tuned to the real size, not left at 2x values.
- Making the 2D game depend on the network, a token, or the 3D view. 2D stays the default, and it works offline from precached files only.
- Shipping OSM-derived geometry without a licensing decision (see 7).
- Putting the Dataforsyningen token anywhere in the repo, logs, commits, test output or reports.

## 3. Coordinate system

**Source CRS:** ETRS89 / UTM zone 32N (EPSG:25832). That is the native CRS of GeoDanmark and DHM. OSM data (WGS84 lat/lon) is projected into it in the baking tool. WGS84 and ETRS89 differ by less than 1 m here, which is ignored.

**Game frame (unchanged convention):** x east, y **south**, north up, 1 unit = 1 m. Origin (0,0) = the root of KØS's main jetty (jetty "B" in world.js) at Svaneknoppen. Keeping this origin keeps `poi.club`, the clubhouse and the hub art anchored, and keeps the meaning of every "relative to the club" offset.

**Origin [designer call]:** provisionally lat 55.71808 N, lon 12.58798 E. This is the inverse of the spike's similarity fit at game (0,0), so it is only good to about 30 m. Step 3 pins it to the actual jetty-root vertex in the source data. The value is then frozen in `tools/world-geo.json` and never changed again, because changing it moves the whole world.

**Transform UTM32 -> game (bake time, exact):**
```
dE = E - E0 ; dN = N - N0                  (E0,N0 = UTM of the origin)
gx =  ( cos g * dE - sin g * dN) / k0
gy = -( sin g * dE + cos g * dN) / k0
```
- `g` is the meridian convergence at the origin. At 12.588 E and 55.718 N, 3.59 deg east of the zone's central meridian, this is about +2.96 deg. Rotating by `g` makes game "up" true north rather than UTM grid north. **[designer call]** We use true north, because wind directions (Open-Meteo, issue #27) and compass headings in the game are true.
- `k0` is the UTM point scale factor at the origin (about 1.00022). Dividing by it makes a game metre a ground metre. Over the 6 km world the remaining error is below 0.05 %.
- Both constants are computed by the tool from the origin and stored in `tools/world-geo.json` with the origin.

**Transform lat/lon <-> game (runtime, approximate):** `KOS.World.geo = {origin:{lat,lon}, toGame(lat,lon) -> {x,y}, toLatLon(x,y) -> {lat,lon}}`. It uses a local tangent plane (`x = (lon-lon0)*cos(lat0)*R*pi/180`, `y = -(lat-lat0)*R*pi/180`, with WGS84 radii of curvature at lat0). That needs no projection library in the game. A tool test asserts that runtime geo and the bake-time UTM path agree within 0.5 m at every corner of the world bounds. Consumers: weather (issue #27, already uses the club position), the 3D view, and a future GPS feature.

**World extent:** roughly x -2500..+6000, y -5000..+1500 (Hellerup to beyond Stubben, the power station and The Silo to the south). The bake clips to this box.

## 4. World data structure and the flag

### 4.1 Split data from engine
- `js/core/world.js` keeps the engine: geometry helpers, makeVenue, isLand/isSolid/depthAt/hit/nearestShore/inZone/clearPath, and the `KOS.World` export. The public API and the `hit()` return shape stay byte-compatible.
- `js/core/world-legacy.js` holds today's literal arrays, moved verbatim, plus the legacy anchors (4.3). It registers `KOS.WorldData.legacy = {...}`.
- `js/core/world-true.js` is **generated** by the bake tool from source data plus overrides. It registers `KOS.WorldData.true = {...}` and carries `meta: {source, sourceDate, attribution[], geo}`.
- Both data files are plain scripts in `index.html` and in the precache. Budget: `world-true.js` under 150 KB unminified. Offline is guaranteed because both are precached.

### 4.2 Variant selection (feature flag)
- `KOS.World.variant` is `'legacy'` or `'true'`, chosen once at load: URL `?world=true` / `?world=legacy`, then `localStorage['kos.world']`, then the default. The default is `'legacy'` until the switch step.
- `KOS.World.use(variant)` rebuilds venues for tools and tests in node, so one process can test both variants. In the browser the variant is fixed per page load: a reload is required. **[designer call]** Hot-swapping mid-session is not worth the cache invalidation in scene and hub.
- There is no settings UI before the switch. The flag is for the developer and the user to test.

### 4.3 Named anchors (replaces literals in modes)
Each data variant exports an `anchors` table and per-venue extras, exposed as `KOS.World.anchors` and `venue.*`:

| anchor | replaces (today's literal) |
|---|---|
| `channel: {p:[x,y], u:[ux,uy], hw, s0}` + `chanX(y)` kept as a derived helper | `chanX` 610-0.36y copies in nav.js:257-258, hub.js:500/547 |
| `jetties` (already `global.jetties`), `jettyRoot(id)` | rib.js:515 `{-31,45}`, hub.js:766 XLIGHTS roots |
| `slip` (already `global.slip`) | dock.js:340 fallback |
| `lights.marinaN/marinaS` by id | nav.js:466-467 mG/mR |
| `bay.courseArea {x,y,r}` (on venue `bay`) | race.js:394, soslag.js:94 `{-290,-640,r260}` |
| `bay.playArea` (polygon) | sail.js:204 BAY_AREA box, sail.js:371 fallback y range |
| `bay.freeSpawn {x,y,heading}` | sail.js:257 `{-46,-64,300}` |
| `bay.schoolCentre` | school.js:379 `{-80,-700}` |
| `pier.mooringBuoys [{x,y,windDeg}]` | dock.js:154,178 |
| `rib.park, rib.home, rib.slow, rib.route, rib.rings, rib.spots, rib.waveBand, rib.target, rib.rescueLine` | rib.js:267-290, 570, 611-616, 748, 811, 935, 1046 |
| `nav.swim {spawn, gates, rings, swimmers}`, `nav.night`, `nav.channelSpawn` | nav.js:466, 486, 498-507 |
| `rowschool.harb`, `rowschool.kalkY [y1,y2]` | rowschool.js:267-268, 316, 327 |
| `halloween.centre` (defaults to bay spawn) | halloween.js:124-140 |
| `hub.*`: `focus, fitPoint, marinaGrid, roads[], boatLoops{}, decos{}, events{}, areaOffsets{}` | hub.js:119-126, 161-190, 368-410, 456, 496-514, 586-632, 740-766, 1141 |
| `xmas.at` | xmas.js:106 |
| `tune` per venue: `{maxB, ringR, chainStep, shoreMargin, lessonScale}` | race.js:374 (B 65..480), sail.js:432 ring radius, margins 12/22 m |

Rules:
- An anchor is plain data. Modes keep their own fallback only where a fallback already exists, and it is read from the legacy anchors, not a copied literal.
- Anchors that are pure offsets from the map (for example rib rings) may be authored in a local frame (`{frame:'island', u, v}`) and resolved by the engine. That way, moving the island moves the rings. **[designer call]** Use this only where it saves real re-authoring (rib route around the island, nav channel gates already use `AXIS.at(s,off)`).
- `KOS.World.poi` stays the same shape and comes from the variant.

## 5. Data pipeline

### 5.1 Tool
`tools/bake-world.js` is plain node with no new dependencies, deterministic, and never opens a window. Usage:

```
node tools/bake-world.js                  # bake from best available source -> js/core/world-true.js
node tools/bake-world.js --source=osm     # force OSM cache
node tools/bake-world.js --source=dfi     # force Dataforsyningen (fails if token missing or not active)
node tools/bake-world.js --fetch          # refresh the source cache (network), then bake
node tools/bake-world.js --check          # re-bake in memory, compare with the committed file (test suite 'worldbake')
```

Stages:
1. **Load source** through an adapter returning GeoJSON-like features in UTM32: `coast`, `breakwater`, `pier/quay`, `harbourBasin`, `beach`, `park`, `landmark` (chimney, silo, lighthouse), `building` (only for named landmarks and the city scatter mask).
2. **Project** with `world-geo.json` (section 3).
3. **Clip** to the world box, then **assemble** one mainland coast ring (keeping the single-`COAST`-polygon contract), with breakwaters and moles as separate polygons with stable ids.
4. **Simplify** with Douglas-Peucker: tolerance 1.5 m within 600 m of the origin (the play area), 4 m elsewhere. Then drop features thinner than 6 m, or widen them to 6 m, because hit() samples the depth gradient at +/-6 m. **[designer call]** for the tolerances.
5. **Apply overrides** from `tools/world-overrides.json` (5.3).
6. **Derive** the depth layer (5.4), marks, lanes, zones and anchors that are computed from geometry (for example the channel axis fitted to the two channel banks).
7. **Emit** `js/core/world-true.js` with sorted keys, coordinates rounded to 0.1 m, a header saying "GENERATED by tools/bake-world.js, do not edit", and the `meta.attribution` list. The same input must give byte-identical output.

### 5.2 Sources and the token
- **Dataforsyningen adapter (`dfi`)**, the intended shipping source: GeoDanmark features via the OGC API Features / WFS endpoint (Kyst/coastline, Havn/Mole/Bølgebryder, Bygning for landmark footprints) in EPSG:25832, and optionally DHM Terræn/Overflade sampled at landmark footprints for heights (used by 3D, ignored by 2D). Cached raw responses go to `tools/data/dfi/` (git-ignored). The baked output is committed, the raw cache is not.
- **Token handling:** the tool reads `%USERPROFILE%\.config\kosgame\dataforsyningen.token` at runtime (`os.homedir()`), or `KOS_DFI_TOKEN_FILE` to override the path. It never logs the URL with the token (it logs only host and path), never writes it into the cache file names or contents, and redacts it from any error text. With no file, or a 401/403, it prints `dataforsyningen: token missing or not active (HTTP 403), falling back to OSM cache` and continues with `osm` unless `--source=dfi` was forced. Today the token returns 403 everywhere, so the tool must work fully on the fallback.
- **OSM adapter (`osm`)**, for prototyping: reads the cached Overpass responses. **[designer call]** Copy the needed raw files (`coast.json`, `marine.json`, `landmarks.json`, `green.json`) from `C:\Projects\KOSGame-3d\proto\3d\scenery\raw\` into a git-ignored `tools/data/osm/` once, so this worktree does not depend on the spike worktree at bake time. `--fetch` with `osm` uses the same polite bounding-box Overpass queries as `build-scenery.js`.
- `meta.source` records which adapter produced the committed file. A test (6) fails if `meta.source === 'osm'` on the default variant (see 7).

### 5.3 Hand-tuned overrides (`tools/world-overrides.json`)
These are authored in game metres and win over source data:
- **Club jetties A/B/C, berths, slip, slipway polygon, clubhouse, flagpole, sheds, containers, boat park.** They keep their ids, kinds, widths and lengths (boat-scale; see 13 Q2), and are re-seated on the true club corner. Dock mode faces (`A-R`, `B-L` ...) and every `{face, s}` berth in dock.js stay valid as long as `len`, `wid` and `gap` are unchanged.
- **Svanemøllehavnen pontoons M1-M5**, re-placed inside the true marina basin as a simplified 5-pontoon layout (non-goal: all 40 piers). The hub's moored-boat grid follows them.
- **Gameplay depth polygons** (5.4), buoys/marks, lights, lanes, zones, labels and the anchors table for the true variant.
- **Narrow-feature fixes:** a minimum channel water width for the 18 m sand + 8 m foam strip in scene.js (land edge strip may be narrowed per polygon via `poly.edge = 'quay'` to draw a 2 m quay edge instead of sand). **[designer call]** Add that one optional renderer flag rather than hand-widening real channels.
- Every override entry has a `why` string. The tool warns when an override no longer touches source geometry (for example a jetty root that is now on land).

### 5.4 Depth
There is no open bathymetry at gameplay resolution for the basin. Depth stays a hand-authored, painter's-order layer, re-drawn on the true coast:
- The tool generates the soft bands (bay30, bay26, bay22, bay20, beach16, beach10, beach06) as **offsets from the true shoreline** (distance-from-coast contours, then simplified). The offset distances are in overrides, so they are tunable.
- Hand-authored polygons: `basin` (1.6 m, closed by mole and island), channels `kalk/kalkInner/skude/faerge` (6.5/6.5/4.0 m along the true channels), `marina` 2.6, `stone`, the Stubben shoals and the wreck, all with today's ids and depths. The user-facing strings ("1,6 m", "1,6-3,5 m") stay true.
- Sound polygons sound5..sound13 are re-anchored to the true Nordhavn outer coast. **[designer call]** The `sound` venue moves to the real water off Stubben (real Stubben/Nordhavn position from the source), keeping its shape: course circle r 650 in >= 5.2 m water, at least 600 m from any land.
- If Danmarks Dybdemodel becomes available through the token, it is a later, optional input for the open-sound bands only.

### 5.5 Landmarks and scatter
- Real positions for: Svanemølleværket (hall plus chimneys, south of the club, about 485 m to the chimneys), The Silo (Orientkaj, about 1.1 km south; outside most venues, hub only), Tuborg Havn and Hellerup Havn (outline plus label), the lighthouses at the true light positions, and the Nordhavn towers and cranes where the source has them.
- City-block and tree scatter: the areas are re-specified in the true frame inside the overrides, still seeded `rng(7)` with the same draw order. The scatter re-rolls once; that is expected and re-renders the hub image at the switch.

## 6. Tests

Everything runs headless, one browser suite at a time.

New:
- **`world` suite (`tools/test-world.js`, node only):** runs for **both** variants via `KOS.World.use()`:
  - The structure contract: every id/kind consumers look up exists (`mole`, `island`, `A`, `B`, `C`, `A-head`, `C-gangway`, `ferry-quay`, `M1-5`, lanes `kalk/skude/ferry` with >= 7 ferry points, zones `swim/nowake/course`, lights `marinaN/marinaS/mole/forfyr`), and the `hit()` shape.
  - Anchor sanity: every anchor point is water at >= draft+0.3 for the stated class and outside the swim zone, unless marked `onLand`.
  - Every berth hull rectangle is fully in water and does not overlap a neighbour. Each spawn is water >= 0.8 m. Every buoy is in water.
  - **Placement sweep:** for each mode builder (race bay/sound x classes x `wl/tri` x wind 200..250 x seeds 0..19; soslag arena; sail rings/cleanup/timetrial/free; school lessons; dock stages x boats; rib missions; nav missions; halloween; rowschool frames), count fallback paths (`fallback:true`, chain fallback, unchecked origin, school `ahead()` unchecked branch, dock `+100` candidates). Legacy records today's counts as a baseline that must not get worse. The true variant must reach **zero** unchecked fallbacks before the switch.
  - Builders that have silent fallbacks today (race.js:399, sail.js chain/buildFree) get a returned `fallback` flag so the sweep can see them. This changes no behaviour.
- **`worldbake` suite:** `bake-world.js --check` (the committed file equals a fresh bake from the committed overrides and the cached source; skipped with a notice when no cache is present).
- **Geo test (inside `world`):** runtime `geo` vs bake UTM agree within 0.5 m. Control points from the spike README (moleHead, islandW/E, marina entrance, forfyr, faergeTip) land within 10 m of the true-variant features.

Changed:
- `tools/world-preview.js`: the literal asserts become anchor-based (for example "basin probe" = `anchors.probe.basin`), runs per variant, and writes before/after PNGs for review.
- `tools/test-core.js` 'sailing into the real bay shore grounds' runs for both variants.
- `hubimg` / `precache`: the pre-rendered hub images stay for the legacy variant until the switch. Under `?world=true` the hub draws the static map live (the existing non-image path), so no second image set is needed. At the switch the images are re-rendered for the true variant.
- `xmas`, `hublite`, `mobile`, `smoke`: unchanged scripts. They additionally run once with `?world=true` (a `--world=true` arg) from step 8 on.
- `liverace`, `liveclient`, `livestate`, `liveserver`: run on both variants from step 9. The course-layout tests read marks from the world, so only `bay` changes.

## 7. Licensing and attribution

| source | licence | ships? | attribution |
|---|---|---|---|
| OpenStreetMap (Overpass cache) | ODbL 1.0 | prototype only, by default | "© OpenStreetMap contributors", openstreetmap.org/copyright |
| Dataforsyningen / GeoDanmark (coast, harbour, buildings) | Danish free geodata terms (commercial use and redistribution allowed, attribution required) | yes, intended | "Indeholder data fra Styrelsen for Dataforsyning og Infrastruktur, GeoDanmark" (check the exact current wording when the token is activated) |
| DHM (heights, 3D only) | same terms | 3D only | same plus "Danmarks Højdemodel" |
| Open-Meteo (weather, existing) | CC BY 4.0 | already ships | existing credit |

ODbL implications if OSM geometry ships: `world-true.js` would be a **derivative database** that is distributed with the game. We would have to (a) offer that file (and the overrides that modify it) under ODbL, (b) show the OSM credit in the game, and (c) state it in the repo. The rendered map on screen is a "produced work" and only needs the credit, but the coordinates themselves ship in a JS file, so (a) applies. The engine code is not affected. Hand-authored overrides that are not derived from OSM can stay ours, but jetties re-seated by reference to an OSM coast are arguably derived. **[designer call]** That is why the plan avoids mixing: the default variant may only switch to `true` once `meta.source === 'dfi'`, unless the user explicitly answers Q1 with "accept ODbL for the world data file".

Attribution plan: `meta.attribution` from the baked file is rendered in the existing credits screen (`App.show('credits')`, js/ui/app.js:1621) when the variant is `true`. It is also added to `README.md` and `docs/CREDITS` for the data, and to the 3D spike as today. Both languages, via `KOS.I18n`.

## 8. Migration of dependent modes

Engine-level (no change): physics.js, ai.js and activities.js only use the `KOS.World` API with boat-relative distances. Keep the API stable. Note: depth bands thinner than about 12 m make noisy shallow normals (`hit()` samples at +/-6 m, `depthSmooth` at 12 m), so the bake enforces band widths of at least 12 m in the play area.

Per mode. All literals move to anchors in step 1. True-variant values and tuning follow in steps 6-8.

- **race.js / soslag.js:** `courseArea` from venue `bay`. Add `venue.tune.maxB` for bay (expected about 220-260 m, set by the sweep) and a live-bay fleet cap if the sweep demands it. When fits() fails, return `fallback:true` and let the caller pick the next seed before taking an unchecked origin. Opti series `targetS` is re-tuned against the new maxB so stars stay reachable.
- **sail.js:** `playArea` polygon replaces the box. Ring radius, chain steps and shore margin come from `venue.tune`. **[designer call]** Keep the item counts and shrink distances first, and only drop counts if the sweep still fails. The timetrial course gets a fit check (try both wing sides, then scale `up/wing` down to 70 %).
- **school.js:** `schoolCentre` anchor, and lesson spans multiplied by `tune.lessonScale` so the +/-240 m footprint fits the real bay. Coach lines that name places are re-read with `check-school-i18n`.
- **dock.js:** mooring buoys from anchors. Jetty faces unchanged (overrides keep the dimensions). The approach-start sweep must find a candidate without the +100 penalty for every stage, class and assist combination.
- **rib.js:** park, home, slow zone, route, rings, rescue spots, wave band and line from anchors. The route around the island is authored in the island frame. 105 m line and spans come from `tune`.
- **nav.js:** channel missions use `anchors.channel` (point, unit vector, half-width) with no private 0.36. Gate count and spacing are derived from the true channel length (gates every 70-130 m from `s0`). Entrance lights come from `lights.marinaN/S`. The swim mission comes from `nav.swim` anchors on the true beach. Sound missions move with the `sound` venue, and the `ferry` lane keeps >= 7 points.
- **rowschool.js:** `harb` and `kalkY` anchors. The `kalk` lane must span both y values, and its width must still let a 110x20 m ferry meet a dinghy (the real Kalkbrænderiløbet is about 100 m navigable; if narrower, the scenario's lateral offsets come from `lane.width`).
- **halloween.js / xmas.js:** `halloween.centre`, ghost loops and fog patches checked against land in the sweep; `xmas.at` anchor.
- **hub.js:** every world literal goes to `anchors.hub`. Fisheye focus/r0 and the fit point are per variant. The area/event pin offsets are per variant and re-tuned until `xmas` clearance passes at 320x568, 390x844 and 1280x800 in da and en. The marina grid follows M1-M5. Roads and boat loops are re-routed on the true land and water.
- **scene.js:** `venue.bounds` for `pier` (about 250x180 m) and `bay` shrink to the true basin and bay, so `fitZoom` keeps boats the same apparent size. The optional `poly.edge` flag is from 5.3.
- **world venues:** bounds, spawns, labelMin/labelMax re-checked so labels do not drop out. The `nowake` zone is redrawn on the true basin.
- **Live races (lobby.js, mp.js, server/lib/protocol.js):** marks are computed per client from seed + world, so mixed variants would desync. Before the switch, the lobby disables live play when `KOS.World.variant !== 'legacy'` (a short note, both languages). **[designer call]** That is cheaper than a per-room world field. At the switch, bump `PROTOCOL_VERSION` and `CLIENT_LEVEL_NOW` to 3 and `KOS.MP.LEVEL` to 3, so old clients get 'old'.
- **Leaderboards / personal bests (server-v2 branch, not in this worktree):** keys for bay-bound activities get a world version suffix at the switch (see Q3).

## 9. Step order (each step leaves all suites green)

1. **Anchors on legacy, no visible change.** Add `anchors`/`tune`/venue extras holding today's values, and replace every literal in modes and hub with anchor reads. Expose silent fallbacks as flags. Add the `world` suite (structure, anchors, sweep baseline) for legacy. Gate: all suites green, and the `hubimg` hash unchanged (if the hash covers code rather than output, re-render once and confirm the pixels are identical).
2. **Split data from engine.** Move the arrays to `world-legacy.js` and add the variant loader and `KOS.World.use()`. `world.js` contains no coordinates. Update the precache. Gate: same as 1.
3. **Geo frame and bake skeleton.** `tools/world-geo.json` (origin pinned to the jetty-root vertex), runtime `KOS.World.geo` plus the agreement test, and `bake-world.js` with the `dfi` adapter (token from file, 403 fallback) and the `osm` adapter. It bakes coast, moles, island and harbour outlines only, into `world-true.js` with the legacy anchors as placeholders. The flag works but the true variant is not yet playable. The `world` suite runs only structure checks for `true`.
4. **True harbour geometry.** Overrides for the jetties, slip, club buildings, marina pontoons and narrow-edge flags. world-preview before/after PNGs reviewed. The structure and berth tests pass for `true`.
5. **True depth, marks, lanes, zones, landmarks, labels.** Depth bands from the shoreline, the moved `sound` venue, lights and buoys at true positions, the swim zone on the true beach, landmarks at true positions, and the re-specified scatter. world-preview asserts per variant.
6. **True anchors and tuning, mode by mode.** Do race/soslag, then sail, school, dock, rib, nav, rowschool, halloween/xmas. One commit per mode. In each, the sweep for that mode reaches zero unchecked fallbacks on `true` and does not get worse on `legacy`. `test-core` runs on both.
7. **Hub under the flag.** Per-variant hub anchors and pin offsets, live-drawn static map under `?world=true`, and browser suites with `--world=true` (xmas, hublite, mobile, smoke, one at a time).
8. **Live races and credits.** The lobby guard for non-legacy variants, credits from `meta.attribution`, and live suites on both variants.
9. **Playtest gate (user).** The user plays `?world=true` on phone and desktop. Only feel issues are fixed here.
10. **Switch.** Requires `meta.source === 'dfi'` or the Q1 waiver. Set the default variant to `true`, bump the protocol and client level to 3, remove the lobby guard, re-render the hub images (`node tools/render-hub.js`), run `node tools/gen-precache.js`, version the leaderboard keys, and update `SPEC.md`, `docs/MODE-AUTHORING.md` and the world.js header (units, georeference, attribution). Full suite run, sequentially.
11. **Remove legacy (one release later).** Delete `world-legacy.js`, the legacy anchors, the variant code paths and the legacy sweep baseline. `?world=legacy` stops working.

Steps 1-2 are useful on their own even if the redraw stalls: they make geometry a data-only concern.

## 10. Expected sizes (true variant, for orientation; the bake decides)

Basin about 280 m E-W. Island breakwater about 80 m. Badestrand mole about 105 m, head about 210 m from the club. Tuborg Havn about 800 m north of the club. Svanemølleværket chimneys about 485 m south. Kalkbrænderiløbet: the forfyr is about 250 m east and 375 m north of where world.js has it. The bay between the beach and Svaneknoppen is about 500-600 m wide.

## 11. Risks

- **Bay too small for current race/lesson geometry.** Mitigation: per-venue `tune`, the sweep with zero-fallback gate, and re-tuned star targets.
- **The basin feels cramped or empty on screen.** Mitigation: venue bounds shrink so `fitZoom` keeps boat size, and playtest gate 9. The jetties stay boat-scale, so the basin will look busier than today. That is reality, but it is checked in playtest.
- **Jetties re-seated on the true corner collide with the true island or revetments.** Mitigation: the berth hull test and the dock approach sweep. Q2 decides between today's layout and the real layout.
- **Live-race desync between variants.** Mitigation: the lobby guard before the switch and the protocol bump at the switch.
- **ODbL contamination.** Mitigation: the `meta.source` gate on the default variant, OSM raw data git-ignored, and Q1.
- **The token stays 403.** Mitigation: everything up to step 9 works on OSM. Only step 10 is blocked (or waived by Q1).
- **Hub pin collisions** from the fisheye clustering near a smaller basin. Mitigation: per-variant offsets and the xmas clearance test.
- **Lost personal bests / leaderboard comparability.** Mitigation: versioned keys (Q3).
- **Size or perf:** two data files loaded. Mitigation: the 150 KB budget, and legacy removed in step 11.
- **Token leak.** Mitigation: read from file only, redacted logging, and a unit test that feeds a fake token and asserts it never appears in stdout, stderr or the cache.

## 12. What is not decided here (left to implementation, within this spec)
Exact simplification tolerances, depth band offsets, `tune` values, pin offsets and gate spacing are set by the sweep and the preview images, not by this document.

## 13. Open questions for the user

1. **OSM fallback for shipping.** If the Dataforsyningen token is still 403 when the true map is ready, do we (a) wait, so the switch is blocked on Danish data, or (b) ship OSM-derived geometry and accept that `world-true.js` is published under ODbL with an "© OpenStreetMap contributors" credit?
2. **Club jetties.** Keep today's A/B/C layout (same lengths, re-seated on the true corner, so dock mode is unchanged), or redraw the real KØS jetties from orthophoto/photos (more accurate, but dock stages need re-authoring)? Default if unanswered: keep today's layout.
3. **Old bests.** At the switch, may bay-bound personal bests and leaderboard entries (rings, cleanup, time trial, Opti championship, dock stages) be reset or archived, since times on the true map are not comparable? Default if unanswered: archive and start fresh for bay activities, and keep sound activities.
