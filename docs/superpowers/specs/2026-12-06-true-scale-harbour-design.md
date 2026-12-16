# True-scale harbour: redraw Svanemøllebugten at 1:1

Date: 2026-12-06. Branch `true-scale` (worktree `C:\Projects\KOSGame-truescale`, from `main`).
Status: design. **Groundwork built (2026-12-06, branch `true-scale`):** geo frame (`js/core/geo.js`, `tools/world-geo.json`), data/variant split in `world.js` with `KOS.World.use()` and the `?world=true` flag, bake tool (`tools/bake-world.js`, OSM adapter, Dataforsyningen probe with token hygiene), generated `js/core/world-true.js` (coast, islands, mole, island breakwater, harbour outlines, marina piers, provisional depth bands; club kit are legacy placeholders), `world`/`worldbake` suites, `tools/world-compare.js` and `tools/world-shots.js` (review images in `true-scale-shots/`). This is spec steps 2 and 3 plus the flag. **Step 1 done (2026-12-06):** every harbour coordinate and distance in modes, hub and xmas is a named anchor/tune read (legacy values exactly, read lazily at activity start; the true variant carries them as placeholders), silent fallbacks are flags counted by the sweep baseline, the no-literals lint runs in `world` (24 allowlist entries left, each with a reason), SPEC.md and MODE-AUTHORING.md document the rules, and the `hubimg` hash is unchanged. **Step 4 (geometry) built (2026-12-06):** the real club jetties, berths, slip, club buildings, Svanemøllehavnen pontoons and the boardwalk tag are baked from OSM (section 5.6); **Step 6, dock only, built:** every dock activity has a true-map placement in the pier anchor `dockPlan` (section 5.7); the other modes' step 6 work is not started. Steps 5 and 7-11 are not started. Legacy output is byte-identical (hash-guarded in the `world` suite). Not for main while `meta.source === 'osm'` (section 7).
Inputs: `js/core/world.js`, the 3D spike georeference (`C:\Projects\KOSGame-3d\proto\3d\scenery\README.md`, `tools/build-scenery.js`), and a read-only dependency inventory of every consumer of `KOS.World`.

Calls marked **[designer call]** are my decisions. They can be overruled, but the plan assumes them. Section 13 lists the few questions only the user can answer.

Calls marked **[builder call]** were added in the pre-build review (2026-12-06): gaps, contradictions and missed dependencies found by reading the code, settled by the builder. Section 14 lists them in one place.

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

**Origin pin [builder call]:** there is no "jetty-root vertex" in the source data (OSM and GeoDanmark have the coast, not KØS's jetties), and in world.js jetty B's root is at (8, 10), not at (0, 0). The legacy (0, 0) is a land point just behind the club corner, whose coast vertex is at game (-8, 18). So the pin is: **the club-corner coast vertex keeps its legacy game position (-8, 18)**. With the OSM vertex (coast way 1453116005 v41, 55.7181219 N, 12.5878019 E, from the spike README) the origin is that point moved 8 m east and 18 m north: about **55.71828 N, 12.58793 E** (the tool computes it exactly through the transform below). Jetty roots A/B/C then keep their legacy coordinates relative to the corner, and the overrides only nudge them if the true shoreline direction demands it. The origin is frozen from the OSM vertex in step 3 and is **not** re-pinned when Dataforsyningen data arrives: a metre or two of difference between the sources is absorbed by the jetty overrides, not by moving the world.

**Transform UTM32 -> game (bake time, exact):**
```
dE = E - E0 ; dN = N - N0                  (E0,N0 = UTM of the origin)
gx =  ( cos g * dE + sin g * dN) / k
gy =  ( sin g * dE - cos g * dN) / k
```
- `g` is the meridian convergence at the origin. At 12.588 E and 55.718 N, 3.59 deg east of the zone's central meridian, this is about +2.96 deg. Rotating by `g` makes game "up" true north rather than UTM grid north. **[designer call]** We use true north, because wind directions (Open-Meteo, issue #27) and compass headings in the game are true.
- **[builder call] Sign fixed.** The first draft had `gx = cos g*dE - sin g*dN`, which rotates the wrong way: a point due true north of the origin (grid offset `dE = -d sin g, dN = d cos g`, since grid north is east of true north here) must map to `gx = 0, gy = -d`. The formula above does; the old one gave `gx = -d sin 2g` (about 10 % of the distance sideways).
- `k` is the UTM **point** scale factor at the origin (about 1.00022; not the zone's central scale `k0 = 0.9996`, renamed to avoid the clash). Dividing by it makes a game metre a ground metre. Over the 6 km world the remaining error is below 0.05 %.
- Both constants are computed by the tool from the origin and stored in `tools/world-geo.json` with the origin.

**Transform lat/lon <-> game (runtime) [builder call: exact, shared code]:** `KOS.World.geo = {origin:{lat,lon}, toGame(lat,lon) -> {x,y}, toLatLon(x,y) -> {lat,lon}}`. The first draft used a local tangent plane and promised 0.5 m agreement with the bake at the world corners. That cannot hold: with `cos(lat0)` fixed, the east-west scale is off by about 0.1 % at y = -5000 (about 7 m at x = 6000), and the true-north direction itself turns by about 0.08 deg across the world (another about 7 m). So instead the transverse Mercator forward/inverse (Krüger series, about 80 lines of plain math, no library) lives in a new `js/core/geo.js`, loaded by the game and `require`d by `tools/bake-world.js`. Bake and runtime then run the same code and agree to the millimetre. Tests: round trip lat/lon -> game -> lat/lon under 1 mm at the world corners; one reference point (UTM32 of a known coordinate) computed once by an independent implementation (pyproj if available on the machine, else a second published series) and pinned in the test with its source noted. Consumers: weather (issue #27; on the server-v2 branch `js/net/weather.js` hardcodes `latitude=55.72&longitude=12.58` and does not read the world yet; it switches to `KOS.World.geo.origin` when both branches are on main), the 3D view, and a future GPS feature.

**World extent:** roughly x -2500..+6000, y -5000..+1500 (Hellerup to beyond Stubben, the power station and The Silo to the south). The bake clips to this box.

**OSM cache coverage [builder call]:** the spike's cache was fetched for lat 55.700-55.740, lon 12.560-12.640, which is only about x -1750..+3260, y -2430..+1990 in this frame. The north-east of the world box (the open Sound, Stubben, the `sound` venue) is outside it. `--fetch --source=osm` uses the world box (plus 300 m) as its bounding box, with the same polite Overpass pattern as `build-scenery.js` (a few bbox requests, 5 s apart, no personal data). Until a refetch, the bake treats uncovered area as open water, prints a warning, and records `meta.coverage` (the bbox actually covered) so the `world` suite can assert that every venue's bounds lie inside it.

## 4. World data structure and the flag

### 4.1 Split data from engine
- `js/core/world.js` keeps the engine: geometry helpers, makeVenue, isLand/isSolid/depthAt/hit/nearestShore/inZone/clearPath, and the `KOS.World` export. The public API and the `hit()` return shape stay byte-compatible.
- `js/core/world-legacy.js` holds today's literal arrays, moved verbatim, plus the legacy anchors (4.3). It registers `KOS.WorldData.legacy = {...}`.
- `js/core/world-true.js` is **generated** by the bake tool from source data plus overrides. It registers `KOS.WorldData.true = {...}` and carries `meta: {source, sourceDate, attribution[], geo}`.
- Both data files are plain scripts in `index.html` and in the precache. Budget: `world-true.js` under 150 KB unminified. Offline is guaranteed because both are precached.
- **Load order [builder call]:** `geo.js`, `world-legacy.js`, `world-true.js`, then `world.js` (the engine reads `KOS.WorldData` and builds venues for the chosen variant at load). The same order goes into `index.html` and into `CORE` in `tools/harness.js` (node tests load core through it, not through index.html). `gen-precache.js` picks the new files up by itself (it scans `js/`); run it after each step that adds or changes a shipped file.

### 4.2 Variant selection (feature flag)
- `KOS.World.variant` is `'legacy'` or `'true'`, chosen once at load by the pure rule `KOS.World.variantFor({env, search, stored, host, hasTrue})`: URL `?world=true` / `?world=legacy`, then `localStorage['kos.world']`, then the host default `KOS.World.defaultVariantFor(host)`.
- **Host default (test-site switch):** `'true'` when `location.hostname` ends in `.github.io` (the GitHub Pages test site, https://athraen.github.io/KOSGame/), otherwise `'legacy'`. Production (spil.kossejlsport.dk), `file://`, localhost and node stay `'legacy'`. Production may only get the host default `'true'` once `tools/world-geo.json` has `odblAccepted: true` (the ODbL gate of section 7; that flag is the user's call and is not set by code). `variantFor` only returns `'true'` when `KOS.WorldData.true` is loaded.
- Players on the test site now land on the true map, so the hub (`assets/hub/hub-map-true-*` base images, runtime-cached), the credits screen (OSM credit) and live races (a joiner on another map gets a DA/EN stop message with a reload button) follow the variant too. The host's variant travels in the race config as `cfg.world`; MAP GUARD CAVEAT: server/lib/protocol.js sanitizeCfg() copies only the fields it knows, so `cfg.world` is dropped by the server today. Until the server forwards `world` (a whitelist entry, not done here: server/ is out of scope), every room reads as legacy, and a true-map joiner is held. Do not make `true` the test default with live races in use before that change. The protocol number is unchanged.
- `KOS.World.use(variant)` rebuilds venues for tools and tests in node, so one process can test both variants. In the browser the variant is fixed per page load: a reload is required. **[designer call]** Hot-swapping mid-session is not worth the cache invalidation in scene and hub.
- There is no settings UI before the switch. The flag is for the developer and the user to test.
- **Node [builder call]:** there is no URL or localStorage in node, so the order there is the env var `KOS_WORLD`, then the default. `use(variant)` replaces `venues`, `ids`, `global`, `poi`, `anchors`, `chanX`, `geo` and `variant` **on the same `KOS.World` object** (it does not create a new one), so code holding `KOS.World` keeps working.
- **Lazy reads [builder call]:** several modes capture world values when their IIFE loads: nav.js `AXIS` (line 256), rib.js `PARK` (267), rowschool.js `OPEN`/`HARB` (267-268), soslag.js `DEFAULT_AREA` (94), sail.js `BAY_AREA` (204). After step 1 every anchor is read inside the builder (at activity start), never at module load; otherwise `use()` in one node process tests the wrong map.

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
| `xmas.hide{<id>: [x,y]}` **[builder call]** (not one `xmas.at`: there are 12 hub hiding spots in world metres) | xmas.js:90-132 `at:[...]` for jetty, harbour, school, club, bay, pier, rib, race, sea, shed, rules, rescue |
| `hub.events{halloween, xmas}` | hub.js:620, 630 event pin `at` |
| `tune` per venue: `{maxB, ringR, chainStep, shoreMargin, lessonScale}` | race.js:374 (B 65..480), sail.js:432 ring radius, margins 12/22 m |
| **[builder call] missed in the first inventory:** | |
| `sound.open` (deep open-water point; defaults to `sound` venue `courseArea` centre) | rowschool.js:267 `OPEN`, 387, 399 `{3750,-2000}`; rib.js:851 fallback; `dojo.js:189` `OPEN` on the `winter-dojo` branch (not in this worktree; migrate when it lands) |
| `rowschool.sh2` (ship scenario on the ferry lane) | rowschool.js:319 `{2600,-2270}` |
| `rowschool.traffic[]` | rowschool.js:324-335: background boats with **absolute** world `at` (line 486 uses `sp.at` as-is), e.g. `{62,-48}`, `{-46,-50}`, `{-95,-40}`, `{60,70}`, `{-80,75}` |
| `nav.sound{spawns[], legs}` | nav.js:510, 529-530, 541 sound mission spawns `{3480,-1440}` ... (literals today, they do not "move with the venue" by themselves) |
| `rib.spots{tow[], buoys[], rescue[]}` | rib.js:697, 748, 1110 spot lists, rib.js:515 jetty root |

Rules:
- An anchor is plain data. Modes keep their own fallback only where a fallback already exists, and it is read from the legacy anchors, not a copied literal.
- Anchors that are pure offsets from the map (for example rib rings) may be authored in a local frame (`{frame:'island', u, v}`) and resolved by the engine. That way, moving the island moves the rings. **[designer call]** Use this only where it saves real re-authoring (rib route around the island, nav channel gates already use `AXIS.at(s,off)`).
- `KOS.World.poi` stays the same shape and comes from the variant.
- **No-literals lint [builder call]:** the `world` suite greps `js/modes/*.js`, `js/ui/hub.js` and `js/ui/xmas.js` for world-coordinate literals (pairs with a 3+ digit component, `x:`/`y:` pairs outside local frames) with a short allowlist for local-frame numbers (halloween ghost loops, knots, shed, canvas layout). This keeps step 1 honest and catches literals added later (for example by the winter branches).
- `SPEC.md`'s venue shape gains `anchors`/`tune` and `KOS.World` gains `geo`/`variant`/`use`. These are additive, so the non-goal "no change to the venue shape" holds; SPEC.md and `docs/MODE-AUTHORING.md` document them in step 1 (authors read anchors, never coordinates), not only at the switch.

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
   **[builder call] Islands:** the real coast data has islands in the box (Trekroner, Nordø, Kronløbsøen in the OSM cache). They become extra polygons in `venue.land` (the engine already loops over `v.land`, and scene.js draws every entry), exported as `global.islands` next to `global.coast` (still the mainland ring only). hub.js draws only `G.coast` today (line 367), so it also draws `G.islands`. Islands smaller than 400 m2 are dropped.
4. **Simplify** with Douglas-Peucker: tolerance 1.5 m within 600 m of the origin (the play area), 4 m elsewhere. Then drop features thinner than 6 m, or widen them to 6 m, because hit() samples the depth gradient at +/-6 m. **[designer call]** for the tolerances.
   **[builder call]** The 6 m minimum applies only to source breakwater/mole polygons. Piers, jetties and pontoons (2-6 m wide, mostly from overrides) are exempt: hit() treats them as solid polygons through `nearestIn`, and the +/-6 m gradient sampling only concerns depth bands (see the 12 m band rule in 8).
5. **Apply overrides** from `tools/world-overrides.json` (5.3).
6. **Derive** the depth layer (5.4), marks, lanes, zones and anchors that are computed from geometry (for example the channel axis fitted to the two channel banks).
7. **Emit** `js/core/world-true.js` with sorted keys, coordinates rounded to 0.1 m, a header saying "GENERATED by tools/bake-world.js, do not edit", and the `meta.attribution` list. The same input must give byte-identical output.

### 5.2 Sources and the token
- **Dataforsyningen adapter (`dfi`)**, the intended shipping source: GeoDanmark features via the OGC API Features / WFS endpoint (Kyst/coastline, Havn/Mole/Bølgebryder, Bygning for landmark footprints) in EPSG:25832, and optionally DHM Terræn/Overflade sampled at landmark footprints for heights (used by 3D, ignored by 2D). Cached raw responses go to `tools/data/dfi/` (git-ignored). The baked output is committed, the raw cache is not.
- **Token handling:** the tool reads `%USERPROFILE%\.config\kosgame\dataforsyningen.token` at runtime (`os.homedir()`), or `KOS_DFI_TOKEN_FILE` to override the path. It never logs the URL with the token (it logs only host and path), never writes it into the cache file names or contents, and redacts it from any error text. With no file, or a 401/403, it prints `dataforsyningen: token missing or not active (HTTP 403), falling back to OSM cache` and continues with `osm` unless `--source=dfi` was forced. Today the token returns 403 everywhere, so the tool must work fully on the fallback.
- **OSM adapter (`osm`)**, for prototyping: reads the cached Overpass responses. **[designer call]** Copy the needed raw files (`coast.json`, `marine.json`, `landmarks.json`, `green.json`) from `C:\Projects\KOSGame-3d\proto\3d\scenery\raw\` into a git-ignored `tools/data/osm/` once, so this worktree does not depend on the spike worktree at bake time. `--fetch` with `osm` uses the same polite bounding-box Overpass queries as `build-scenery.js`.
- `meta.source` records which adapter produced the committed file. A test (6) fails if `meta.source === 'osm'` on the default variant (see 7).
- **[builder call] dfi layer config:** the exact GeoDanmark service names and feature types cannot be checked while the token returns 403, so they are not hard-coded. `tools/dfi-layers.json` (committed, no secrets) maps feature class -> `{host, path, typeName, filter}` plus the attribution string. Until it is filled in and verified, the `dfi` adapter only probes one endpoint (to report 403 vs OK) and falls back. Whoever activates the token fills in the file; nothing else changes. If GeoDanmark vectors turn out to live on Datafordeleren (`services.datafordeler.dk`, separate credentials) rather than behind the Dataforsyningen token, the same config carries that host, and the credential file path follows the same rules (read at runtime, never logged).
- **[builder call] Token test:** the fake-token test (section 11) runs the adapter against a local stub HTTP server answering 403, with `KOS_DFI_TOKEN_FILE` pointing at a temp file holding a random marker, and asserts the marker is absent from stdout, stderr, the cache directory and the baked file. The real token file is never read by tests.

### 5.3 Hand-tuned overrides (`tools/world-overrides.json`)
These are authored in game metres and win over source data:
- **Club jetties A/B/C, berths, slip, slipway polygon, clubhouse, flagpole, sheds, containers, boat park.** They keep their ids, kinds, widths and lengths (boat-scale; see 13 Q2), and are re-seated on the true club corner. Dock mode faces (`A-R`, `B-L` ...) and every `{face, s}` berth in dock.js stay valid as long as `len`, `wid` and `gap` are unchanged. *Superseded by the user decisions of 2026-12-06 and section 5.6: the true map uses the real OSM jetties (A = Jollebroen, C = RIB-broen, D = Badebroen scenery, no Langbroen B, no T-head), real buildings and a guessed slip; dock placements are per map in the `dockPlan` anchor (5.7).*
- **Svanemøllehavnen pontoons M1-M5**, re-placed inside the true marina basin as a simplified 5-pontoon layout (non-goal: all 40 piers). The hub's moored-boat grid follows them. *Superseded by 5.6: all 33 OSM piers in the basin are baked; M1-M5 keep their ids.*
- **Gameplay depth polygons** (5.4), buoys/marks, lights, lanes, zones, labels and the anchors table for the true variant.
- **Narrow-feature fixes:** a minimum channel water width for the 18 m sand + 8 m foam strip in scene.js (land edge strip may be narrowed per polygon via `poly.edge = 'quay'` to draw a 2 m quay edge instead of sand). **[designer call]** Add that one optional renderer flag rather than hand-widening real channels.
  **[builder call] Correction:** scene.js (lines 395-400) strokes the sand and foam **clipped to the land polygon**, so the strip sits 9 m (sand) and 4 m (foam) inside the land and never narrows the water; no minimum channel width is needed. What is wrong at true scale is cosmetic: every quay and harbour wall gets a 9 m beach. And a per-polygon `poly.edge` flag cannot work on the one mainland ring, which has beach and quay on the same polygon. So the overrides carry `quays: [{id, points:[[x,y]...]}]` polylines along walled shores (marina, channel, Nordhavn, club frontage), and scene.js draws a 2 m quay edge over the sand along them. Data plus about 10 renderer lines; the hub may ignore it.
- Every override entry has a `why` string. The tool warns when an override no longer touches source geometry (for example a jetty root that is now on land).

### 5.4 Depth
There is no open bathymetry at gameplay resolution for the basin. Depth stays a hand-authored, painter's-order layer, re-drawn on the true coast:
- The tool generates the soft bands (bay30, bay26, bay22, bay20, beach16, beach10, beach06) as **offsets from the true shoreline** (distance-from-coast contours, then simplified). The offset distances are in overrides, so they are tunable.
- Hand-authored polygons: `basin` (1.6 m, closed by mole and island), channels `kalk/kalkInner/skude/faerge` (6.5/6.5/4.0 m along the true channels), `marina` 2.6, `stone`, the Stubben shoals and the wreck, all with today's ids and depths. The user-facing strings ("1,6 m", "1,6-3,5 m") stay true.
- Sound polygons sound5..sound13 are re-anchored to the true Nordhavn outer coast. **[designer call]** The `sound` venue moves to the real water off Stubben (real Stubben/Nordhavn position from the source), keeping its shape: course circle r 650 in >= 5.2 m water, at least 600 m from any land.
  **[builder call]** Neither the OSM cache nor world.js has a source feature named Stubben (the legacy Stubben shoals, the wreck and their cardinal marks are hand-placed). So "real position" means: if the source has a named Stubben shoal or seamark, centre on it; otherwise place the `sound` venue by the rule above in the nearest open water north-east of the real Nordhavn coast, and keep the Stubben shoals, the wreck and their marks as gameplay features in the same positions **relative to the venue centre**, so sound courses, nav missions and their marks keep their geometry.
- If Danmarks Dybdemodel becomes available through the token, it is a later, optional input for the open-sound bands only.

### 5.5 Landmarks and scatter
- **[builder call]** Badestrandens mole is, per the user's reference photos (`docs/reference/photos/README.md`, local only), a curved **wooden boardwalk** on piles, not a rock mole. It stays a solid breakwater polygon with id `mole` (boats cannot pass, the basin stays closed, consumers keep working). An optional `style: 'boardwalk'` tag is carried in the data for a later renderer change; it is not part of this spec's scope.
- Real positions for: Svanemølleværket (hall plus chimneys, south of the club, about 485 m to the chimneys), The Silo (Orientkaj, about 1.1 km south; outside most venues, hub only), Tuborg Havn and Hellerup Havn (outline plus label), the lighthouses at the true light positions, and the Nordhavn towers and cranes where the source has them.
- City-block and tree scatter: the areas are re-specified in the true frame inside the overrides, still seeded `rng(7)` with the same draw order. The scatter re-rolls once; that is expected and re-renders the hub image at the switch.

### 5.6 Club kit on the true map (step 4, built; user decisions of 2026-12-06)
All geometry below is OSM (cache `tools/data/osm`, with the new git-ignored `club.json`: buildings and slipways, fetched by `bake-world.js --fetch-club`). The overrides only choose which OSM way plays which role (each with a `why`). Reference photos were used to identify, never to trace.
- **Jetties (as seen from the slipway, looking out):** MIDDLE = OSM way 609539128 = id `A`, **Jollebroen / Dinghy jetty** (the club's dinghy jetty: Optimist/Zest alongside and leaving; narrow walkway then a ~3 m head, 17.6 m long, face width 3.7 m; 8 Optimist berths A1-A8). LEFT = 609539129 = id `C`, **RIB-broen / RIB jetty** (RIBs, sometimes dinghies, the occasional H-boat/J70 stop; 26.7 m arm heading NW with a short SW branch that stays solid scenery; faces only on the R side, 4 RIB berths C1-C4; "about 2 m deep" is a step 5 depth job). RIGHT = 609539127 = id `D`, **Badebroen / Swim jetty**: not the club's, solid scenery, no face, no berths, no exercises. A fourth OSM pier, 609539126 at (60, -19), stays a generic solid `P609539126` (**confirmed by the user on 2026-12-06 not to be the club's**). Faces `A-R`, `A-L`, `C-R`, `C-L` work with `dock.js` unchanged (the fitted `{x, y, hdg, len, wid}` descriptors follow the real polygons: width is the lateral extent of the water part, so a hull laid against a face never overlaps the real pier). The T-head (`A-T`), the `gap` pontoon and the gangway of the legacy kit do not exist on the true map.
- **Langbroen (B) is dropped.** Its exercises move (step 6, dock.js): Zest alongside/leave -> `A`; H-boat alongside -> `C` (R side). `A` is only ~13 m of water, so `s` values and neighbour offsets are re-authored there, not copied.
- **Box berths (Zest box) move to Svanemøllehavnen.** The row is still a **GUESS** (no survey), but refined by the user on 2026-12-06: the club's J70s lie "inside the larger harbour (Svanemøllehavnen), all the way inside, fairly close to the club house, but on the other side". Reading: innermost = farthest from the marina entrance (lights marinaN/marinaS), across the water from Svaneknoppen. Only the two comb pontoons (OSM 25556798 "02" = M4, OSM 25556809 "01" = M5) have real finger geometry; M5 is the inner one (about 260 m from the entrance against about 210 m for M4), so the row is the **south-facing finger row of M5** (`M5-L`; the north face looks into the narrow channel towards M4). The previous guess M4 was the comb nearest the entrance. `jetties[M5]` is the comb spine as a dock face with `box: {side: 'L', guess: true, fingerLen, pitch, slots[]}`: 19 slots between the real fingers at about a 6 m pitch. Replace once the club names the exact pontoon.
- **H-boat mooring buoy:** `pier.mooringBuoys[1]` is an inshore bay position clear of every jetty (about 28 m from the RIB jetty tip, over 50 m from the shore); `[0]` (Optimist) sits about 25 m off the jetty tips. Depth there is still the placeholder 1.6 m; step 5 must keep >= 2.0 m at `[1]`.
- **Slip:** OSM has only a node (-1, 8) and it sits on the root of jetty `A`. The slip point is moved to the shore gap between `A` and `D` (3.2, 5.2), heading = outward coast normal (about -35 deg), the ramp is a 10 x 4 m rectangle running inland (a documented guess; OSM has no ramp polygon).
- **Buildings:** the clubhouse is the long two-storey OSM building 216625910 (36 x 11 m, 2 floors), the gear sheds are 175866993 (small, nearest the slipway) and 380184504 (the larger one next to it; best guess among a row of similar buildings), plus 21 other Svaneknoppen footprints, all as oriented rectangles (`x, y, w, h, rot`, the renderer's shape) with the OSM id. The legacy placeholders (Bådhal, containers, boat park, flagpole) are not on the true map. OSM names a small building 175841570 "KØS sejlklub"; it is kept as a plain footprint (the long building matches the clubhouse photo and the legacy position).
- **Marina:** every OSM pier in the basin is baked (33), the five main systems keep the ids `M1`-`M5` (M1 north-west spine, M2/M3 arms, M4/M5 comb pontoons 02/01); the others stay `P<osm id>`. Nothing is re-simplified: the comb polygons keep their fingers (about 200-250 points each).
- **Bathing pier:** the `mole` breakwater carries `style: 'boardwalk'` (passed through `fromBaked`, no renderer change yet); still solid, id unchanged.
- **Names (accepted for now by the user, 2026-12-06):** A "Jollebroen" / "Dinghy jetty", C "RIB-broen" / "RIB jetty", D "Badebroen" / "Swim jetty". Legacy names stay on the legacy map.

### 5.7 Dock activities on the true map (step 6, dock only; built)
The placement of every dock activity is the pier anchor `dockPlan` (id -> `{params:{windRel|windDeg}, stages, text?}`): legacy values in `world.js`, true values in the overrides; `js/modes/dock.js` holds no face, distance or wind literal any more. A stage may carry `runUp` (m) to shorten the approach distance. `text` re-words a title/description that named a jetty that does not exist on the true map; the "next task" hint names the jetty from the world data.
| activity | legacy | true map | notes / fit |
|---|---|---|---|
| dock.opti.jetty | A-T head, wind 0 | A-R s=11, bow to shore, wind 0 | Opti 2.3 m on a 17.6 m face |
| dock.opti.leave | B-L s=30 | A-R s=10 bow out, two Optimist neighbours at +-3.6, windRel -70 (blows off the jetty), gate 16/16 | all hulls within the face, gate in open water |
| dock.opti.buoy | buoy 0, 270 | buoy 0 (-36,-18), wind 315 | wind changed so the approach clears the island breakwater |
| dock.zest.jetty | B-L s=32 | A-L s=9.5 bow to shore, Optimist neighbours at -5.3 and +4.9, windRel 15 | Zest 3.5 m + two Optimists = 3.5 + 2 x 2.3 on 17.6 m; windRel 20 -> 15 (20 has no clear approach) |
| dock.zest.box | B-L s=50 | M5-L slot s=61.6 (marina box row, innermost comb, GUESS), J70 (ds -5.9) and H-boat (ds +5.6) in the neighbouring slots, windRel 60 | slot gap about 5.6-5.9 m between real fingers, poles 2.4 m apart; windRel 55 -> 60; open water to the south-west, sweep of windRel -120..120 (10 deg steps) over every slot found a safe start and a clear straight run for all |
| dock.zest.leave | B-L s=32 | A-R s=10, Feva ahead and Optimist astern, windRel 0 (back the sail), gate 16/16 | |
| dock.hboat.jetty | B-L s=44 | C-R s=19.5 bow out, RIB astern, windRel -15 | H-boat 8.3 m on the 26.7 m arm near the tip (widest lane to A); needs >= 2.0 m depth here (step 5) |
| dock.hboat.buoy | buoy 1, 30 | buoy 1 (-55,-5) inshore, wind 30 | step 5 must keep >= 2.0 m at the buoy |
| dock.rib.pontoon | C-L s=22 | C-R s=13.5 bow to shore, RIBs at +-7.4, wind 250 | |
| dock.rib.reverse | C-L s=22 | C-R s=18 stern first, RIBs at +-3.4, wind 220 | berth near the tip, where the lane is widest |
| dock.rib.coach | slip then A-T | slip (run-up 24 m, the default start would cut across the tip of A) then A-R s=13 | |
Autopilot caveat: the test bot steers straight to a lead point behind the berth and ignores piers, so "autoplay finished" proves the level is completable, not that the line is sailable. Sailability was judged from the drawn layouts (`node tools/world-dock-shots.js`) and the world suite (`dockPlan` section: hulls in water, within the face, gates and approach lines clear).

### 5.8 Open water north of the marina, old west basin and hook harbour (H1; built)
**Symptom.** The baked map had a 60-100 m band of LAND between the south quay of the Svaneknoppen spit and the marina pontoons, the old west basin (floating platform) was land, and the small hook harbour at the spit's east tip was land with only a narrow channel beside it (overlay-bay.png before this step).
**Cause.** Not the bake logic: the current OSM data. In late 2025/2026 contributors redrew `natural=coastline` (ways 1453116006/1453116004/1453116008, replacing the long way 284919412) around the temporary construction site of the Nordhavn tunnel (`landuse=construction`, ways 1207882090 and 1227145770, note "Byggeplads til Nordhavnstunnellen", opening 2027/2028). The cofferdam turns the harbour water inside the site into land. OSM's own roads and buildings show it is wrong for a permanent map: the quay promenade (footway 380184509) and the club buildings lie where the old quay was, 60-100 m north of the new coast line.
**Fix.** The OSM coastline as of 2023-06-01 (Overpass attic, before the redraw) is the "earlier version": `tools/bake-world.js --fetch-pre-tunnel` caches it as `tools/data/osm/coast-pre-tunnel.json`, and `--derive-restore` prints the water it encloses inside the two sites (`overrides.tunnelSites`, +2 m; the old chain is only a partial way, so it is used as a wall and flooded from seed points). The result is committed as one explicit, flagged override polygon, `overrides.carve[tunnel-site-water]` (override: true, with its `why`), so a normal bake needs neither network nor the attic file. Everything else comes from the current OSM (Nordhavn, Lynetteholm...). No photo geometry was used; the aerial photo was only a diagnostic to see that the pre-redraw coast fits the real quay, hook basin and pontoons.
**Result.** Marina water reaches the spit's south quay, the old basin and the hook harbour are water again (the hook basin now opens south into the marina), the spit is its real ~70-90 m wide. Piers, pontoon ids M1-M5, the M5-L box row and all dock plans are unchanged (water only grew); legacy is byte-identical. Known remaining inaccuracies (data, not bake): the old basin's west shore is the 2023 OSM line, which includes about 25 m of the green embankment; the Nordhavn quay east of the marina lies about 15 m west of the real quay; the old OSM line also keeps a small curved sliver south of the hook arm. Regenerated: overlay-bay.png, overlay-world.png, step4-marina-after.png (+ before), dock-true-zest.box.png (unchanged: the stage was already in water).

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
- **Geo test (inside `world`):** runtime `geo` vs bake UTM agree within 0.5 m. Control points from the spike README (moleHead, islandW/E, marina entrance, forfyr, faergeTip) land within 10 m of the true-variant features. **[builder call]** With the shared `geo.js` (section 3) agreement is exact by construction; the test asserts the round trip and the pinned reference point instead.
- **[builder call] Route lengths and star times:** the sweep also records, per activity, the course/route length (sum of leg lengths) on both variants. Every activity whose stars depend on time (race `targetS`, sail time trial and collecting games, rib and nav missions, school `par`) is listed with its legacy/true length ratio. A ratio outside 0.85..1.15 needs either anchors that restore the distance (preferred in open water) or re-derived thresholds, before that mode's step-6 commit. Otherwise stars quietly get twice as easy.
- **[builder call] Registration:** `world` (node, `tools/test-world.js`) and `worldbake` (node, `tools/bake-world.js --check`) are added to `SUITES` in `tools/run-tests.js`, and `world` joins the default `core + precache` set (it is node only and fast). The `--world=true` runs of browser suites: `run-tests.js` passes `KOS_WORLD` through the environment, and each browser test script appends `?world=<value>` to the URL it opens when `KOS_WORLD` is set. So `KOS_WORLD=true node tools/run-tests.js xmas` works without new suite names.

Changed:
- `tools/world-preview.js`: the literal asserts become anchor-based (for example "basin probe" = `anchors.probe.basin`), runs per variant, and writes before/after PNGs for review.
- `tools/test-core.js` 'sailing into the real bay shore grounds' runs for both variants.
- `hubimg` / `precache`: the pre-rendered hub images stay for the legacy variant until the switch. Under `?world=true` the hub draws the static map live (the existing non-image path), so no second image set is needed. At the switch the images are re-rendered for the true variant. **[builder call]** The existing non-image path is the `#hubsvg=1` full-vector mode (hub.js:825); `?world=true` turns it on. It is slow on old iPhones (the reason the images exist), which is acceptable for a test flag. `render-hub.js --check` hashes the static SVG **markup** (render-hub.js:30), not code, so the step-1 gate "hash unchanged" is exact: any literal-to-anchor slip that moves a pixel changes the hash.
- `xmas`, `hublite`, `mobile`, `smoke`: unchanged scripts. They additionally run once with `?world=true` (via `KOS_WORLD=true`, see Registration above) from step **7** on. **[builder call]** The first draft said "step 8" here and "step 7" in section 9; step 7 (hub under the flag) is where they start.
- `liverace`, `liveclient`, `livestate`, `liveserver`: run on both variants from step **8** (the first draft said step 9, which is the user playtest). The course-layout tests read marks from the world. **[builder call]** Both `bay` **and** `sound` change: live races can be set to either venue (lobby.js:202, protocol.js:40), and the `sound` venue moves (5.4).

## 7. Licensing and attribution

| source | licence | ships? | attribution |
|---|---|---|---|
| OpenStreetMap (Overpass cache) | ODbL 1.0 | prototype only, by default | "© OpenStreetMap contributors", openstreetmap.org/copyright |
| Dataforsyningen / GeoDanmark (coast, harbour, buildings) | Danish free geodata terms (commercial use and redistribution allowed, attribution required) | yes, intended | "Indeholder data fra Styrelsen for Dataforsyning og Infrastruktur, GeoDanmark" (check the exact current wording when the token is activated) |
| DHM (heights, 3D only) | same terms | 3D only | same plus "Danmarks Højdemodel" |
| Open-Meteo (weather, existing) | CC BY 4.0 | already ships | existing credit |

ODbL implications if OSM geometry ships: `world-true.js` would be a **derivative database** that is distributed with the game. We would have to (a) offer that file (and the overrides that modify it) under ODbL, (b) show the OSM credit in the game, and (c) state it in the repo. The rendered map on screen is a "produced work" and only needs the credit, but the coordinates themselves ship in a JS file, so (a) applies. The engine code is not affected. Hand-authored overrides that are not derived from OSM can stay ours, but jetties re-seated by reference to an OSM coast are arguably derived. **[designer call]** That is why the plan avoids mixing: the default variant may only switch to `true` once `meta.source === 'dfi'`, unless the user explicitly answers Q1 with "accept ODbL for the world data file".

Attribution plan: `meta.attribution` from the baked file is rendered in the existing credits screen (`App.show('credits')`, js/ui/app.js:1621) when the variant is `true`. It is also added to `README.md` and `docs/CREDITS` for the data, and to the 3D spike as today. Both languages, via `KOS.I18n`.
**[builder call]** The credits renderer is at `js/ui/app.js:1639` (`renderers.credits`). There is no `docs/CREDITS` file, so the data credit goes into the existing `## Credits` section of `README.md`. The Danish agency was renamed: the 3D spike README already uses "Klimadatastyrelsen" (formerly Styrelsen for Dataforsyning og Infrastruktur). The exact wording is taken from dataforsyningen.dk when the token works and stored in `tools/dfi-layers.json`, not guessed now.

**[builder call] ODbL while prototyping:** the repo is on GitHub, and once a branch is merged to main, every precached file ships to players, the unused true variant included. So:
- From its first commit, an OSM-derived `world-true.js` carries an ODbL header (the database is under ODbL 1.0, "© OpenStreetMap contributors", link) and `meta.attribution`, so even a pushed branch is compliant.
- Steps 1-2 contain no OSM data and may merge to main on their own. Steps 3+ do not merge to main while `meta.source === 'osm'`, until Q1 is answered (or the data is re-baked from `dfi`).
- The waiver for Q1 (b), if given, is recorded as `"odblAccepted": true` in `tools/world-geo.json`, and the `meta.source` test reads it.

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
  **[builder call] Correction:** the boats' apparent size while sailing comes from `baseZoom()` (scene.js:122, boat length and speed only), so it does not change with the map. `fitZoom()` (scene.js:150) is the overview zoom and the **zoom-out limit**. Shrinking the bounds makes the overview show the true basin or bay and stops the player zooming out past it. The renderer flag is the `quays` polylines from 5.3, not `poly.edge`.
- **world venues:** bounds, spawns, labelMin/labelMax re-checked so labels do not drop out. The `nowake` zone is redrawn on the true basin.
- **Live races (lobby.js, mp.js, server/lib/protocol.js):** marks are computed per client from seed + world, so mixed variants would desync. Superseded for the test site: instead of disabling live play, the host puts `world: KOS.World.variant` in its race config (`cfg.world`), and a joiner on the other map is held before the race with a DA/EN message and a button that reloads the same invite link with `?world=`. A room without the field counts as legacy (older client). At the switch, bump `PROTOCOL_VERSION` and `CLIENT_LEVEL_NOW` to 3 and `KOS.MP.LEVEL` to 3, so old clients get 'old'.
- **Leaderboards / personal bests (server-v2 branch, not in this worktree):** keys for bay-bound activities get a world version suffix at the switch (see Q3).
- **[builder call] Protocol level:** "bump to 3" means the next free level at switch time. Every branch has `PROTOCOL_VERSION = 2` and `CLIENT_LEVEL_NOW = 2` today; if something else takes 3 first, use 4.
- **[builder call] Branch interplay:** `server-v2` (not in main) changes `js/modes/sail.js` (+54 lines), adds `js/net/weather.js` (hardcoded lat/lon) and the leaderboards (`js/core/boards.js`, `js/net/board.js`). Step 1 rewrites sail.js literals, so it is done on main as planned, and whichever lands second rebases (the step-1 sail.js diff is small and mechanical). `winter-dojo` adds `js/modes/dojo.js` with a `{3750,-2000}` `OPEN` literal on the `sound` venue; it moves to `anchors.sound.open` when it lands, and the no-literals lint flags it. Versioned leaderboard keys (Q3) are applied to whatever board code is on main at the switch.

## 9. Step order (each step leaves all suites green)

1. **Anchors on legacy, no visible change.** Add `anchors`/`tune`/venue extras holding today's values, and replace every literal in modes and hub with anchor reads. Expose silent fallbacks as flags. Add the `world` suite (structure, anchors, sweep baseline) for legacy. Gate: all suites green, and the `hubimg` hash unchanged (if the hash covers code rather than output, re-render once and confirm the pixels are identical). **[builder call]** It covers the output (the static SVG markup), so "hash unchanged" is the gate as written, with no re-render. Also in step 1: the no-literals lint, the lazy-read rule (4.2), and the SPEC.md / MODE-AUTHORING.md anchor docs.
2. **Split data from engine.** Move the arrays to `world-legacy.js` and add the variant loader and `KOS.World.use()`. `world.js` contains no coordinates. Update the precache. Gate: same as 1.
3. **Geo frame and bake skeleton.** `tools/world-geo.json` (origin pinned to the jetty-root vertex; **[builder call]** in practice the club-corner vertex at (-8, 18), see 3), `js/core/geo.js` and runtime `KOS.World.geo` plus the agreement test, a copy of the OSM cache into git-ignored `tools/data/osm/` and a refetch over the full world box (3, coverage), and `bake-world.js` with the `dfi` adapter (token from file, 403 fallback) and the `osm` adapter. It bakes coast, moles, island and harbour outlines only, into `world-true.js` with the legacy anchors as placeholders. The flag works but the true variant is not yet playable. The `world` suite runs only structure checks for `true`.
4. **True harbour geometry.** Overrides for the jetties, slip, club buildings, marina pontoons and narrow-edge flags. world-preview before/after PNGs reviewed. The structure and berth tests pass for `true`.
5. **True depth, marks, lanes, zones, landmarks, labels.** Depth bands from the shoreline, the moved `sound` venue, lights and buoys at true positions, the swim zone on the true beach, landmarks at true positions, and the re-specified scatter. world-preview asserts per variant.
6. **True anchors and tuning, mode by mode.** Do race/soslag, then sail, school, dock, rib, nav, rowschool, halloween/xmas. One commit per mode. In each, the sweep for that mode reaches zero unchecked fallbacks on `true` and does not get worse on `legacy`. `test-core` runs on both.
7. **Hub under the flag.** Per-variant hub anchors and pin offsets, live-drawn static map under `?world=true`, and browser suites with `--world=true` (xmas, hublite, mobile, smoke, one at a time).
8. **Live races and credits.** The lobby guard for non-legacy variants, credits from `meta.attribution`, and live suites on both variants.
9. **Playtest gate (user).** The user plays `?world=true` on phone and desktop. Only feel issues are fixed here.
10. **Switch.** Requires `meta.source === 'dfi'` or the Q1 waiver. **[builder call]** Not between 1 and 24 December: the Christmas calendar (issue #6) hides characters at 12 hub positions in world metres (xmas.js:90-132), and the switch moves them all. They are re-authored as `xmas.hide` true anchors and checked by the `xmas` suite before the next December. Set the default variant to `true`, bump the protocol and client level to 3, remove the lobby guard, re-render the hub images (`node tools/render-hub.js`), run `node tools/gen-precache.js`, version the leaderboard keys, and update `SPEC.md`, `docs/MODE-AUTHORING.md` and the world.js header (units, georeference, attribution). Full suite run, sequentially.
11. **Remove legacy (one release later).** Delete `world-legacy.js`, the legacy anchors, the variant code paths and the legacy sweep baseline. `?world=legacy` stops working.

Steps 1-2 are useful on their own even if the redraw stalls: they make geometry a data-only concern.

## 10. Expected sizes (true variant, for orientation; the bake decides)

Basin about 280 m E-W. Island breakwater about 80 m. Badestrand mole about 105 m, head about 210 m from the club. Tuborg Havn about 800 m north of the club. Svanemølleværket chimneys about 485 m south. Kalkbrænderiløbet: the forfyr is about 250 m east and 375 m north of where world.js has it. The bay between the beach and Svaneknoppen is about 500-600 m wide.

## 11. Risks

- **Bay too small for current race/lesson geometry.** Mitigation: per-venue `tune`, the sweep with zero-fallback gate, and re-tuned star targets.
- **The basin feels cramped or empty on screen.** Mitigation: boat size on screen is already boat-relative (`baseZoom`); venue bounds shrink so the overview and zoom-out limit match the true water; playtest gate 9. The jetties stay boat-scale, so the basin will look busier than today. That is reality, but it is checked in playtest.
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

   Note on Q3 **[builder call]:** "keep sound activities" holds because the `sound` venue keeps its courses, shoals and marks relative to its centre when it moves (5.4), so sound times stay comparable.

## 14. Pre-build review: builder calls (2026-12-06)

These are settled in the sections above. Each is marked **[builder call]** where it applies.

1. **Transform sign (3):** the UTM -> game rotation had the convergence sign backwards. Fixed and checked against a due-north and a due-east test point.
2. **Runtime geo (3):** the tangent-plane approximation cannot meet 0.5 m at the world corners (error about 7 m). Replaced by one shared transverse Mercator in `js/core/geo.js`, used by both the bake and the game.
3. **Origin pin (3):** no jetty vertex exists in the source data. The club-corner coast vertex keeps its legacy position (-8, 18), which gives an origin of about 55.71828 N, 12.58793 E, frozen from OSM and not re-pinned for `dfi`.
4. **OSM coverage (3):** the cached bbox covers only about x -1750..3260, y -2430..1990. Refetch over the world box, and record `meta.coverage`.
5. **Load order, node selection, `use()` in place, lazy anchor reads (4.1, 4.2):** includes `tools/harness.js` `CORE` and the `KOS_WORLD` env var.
6. **Anchor inventory gaps (4.3):** 12 xmas hiding spots (not one), hub event pins, rowschool `OPEN`/`sh2`/absolute traffic `at`, nav sound spawns, more rib spot lists, and `dojo.js` on `winter-dojo`. Plus a no-literals lint and step-1 SPEC/MODE-AUTHORING docs.
7. **Islands (5.1):** extra `land` polygons and `global.islands`. The hub draws them.
8. **Minimum feature width (5.1):** applies to source breakwaters only, not to piers.
9. **dfi layer config and token test (5.2):** `tools/dfi-layers.json`, the Datafordeler caveat, and a stub-server leak test that never reads the real token.
10. **Sand strip (5.3):** it is clipped inside the land and never narrows water. Quay edges are drawn as `quays` polylines rather than a per-polygon flag.
11. **Stubben (5.4):** no named source feature exists, so the venue is placed by rule and keeps its internal layout.
12. **Bathing pier (5.5):** a wooden boardwalk in reality. It stays a solid `mole`, with an optional style tag.
13. **Tests (6):** route-length and star-time ratio report, suite registration, a `KOS_WORLD` passthrough, step numbers fixed (7, 8), live tests cover `sound` too, and the `hubimg` hash is output-based.
14. **Licensing in practice (7):** an ODbL header from the first commit, no merge to main of OSM-derived data before Q1, credits in `README.md` (there is no `docs/CREDITS`), and the agency name checked at activation.
15. **scene.js (8):** `fitZoom` is the overview zoom and zoom-out limit, not boat size.
16. **Protocol and branches (8):** use the next free protocol level, plus rebase notes for `server-v2` (sail.js, weather.js, boards) and `winter-dojo`.
17. **Switch timing (9):** not during the Christmas calendar, 1-24 December.
18. **Git-ignored cache:** step 3 adds `tools/data/` to `.gitignore` (the raw OSM and dfi caches). `gen-precache.js` already skips `tools/`.
