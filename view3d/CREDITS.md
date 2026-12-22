# Credits for the 3D view (view3d/)

Shown to players on the Credits screen (`view3d.credits.*`, DA + EN). Nothing else is bundled.

## three.js (MIT)

`vendor/three.module.min.js`, `vendor/three.core.min.js`: three.js r187, https://threejs.org, Copyright 2010-2026 three.js authors.
Licence text: `vendor/LICENSE-three.txt`.

r187 does not publish minified files on npm. These two are the unmodified `build/three.module.js` and `build/three.core.js` from
`npm pack three@0.187.0`, minified with terser 5 (`--module --compress passes=2 --mangle`, licence banner kept). The doc comments that first pass left in were then removed
(2026-12-22: `terser --module --comments false`, no compress or mangle, so the code is only re-printed; the licence banner is put back on top). The ONLY source change
is the specifier in `three.module.js` (`./three.core.js` -> `./three.core.min.js`, 2 occurrences), so the minified pair imports itself.

`vendor/addons/Water.js`: three.js `examples/jsm/objects/Water.js` r187, identical to upstream except the import and one line exposing the mirror render target (`scope.mirrorTarget`, so ocean.js can dispose it).
`vendor/addons/Sky.js`: three.js `examples/jsm/objects/Sky.js` r187 with two small shader patches taken from the 3D spike
(horizon clamp below the water line; summer haze), each marked `[KOS patch]`.

Both addons import `from '../three.module.min.js'` instead of `from 'three'` (there is no import map): `[KOS patch]`, checked by
`tools/test-view3d.js` (no bare import specifiers anywhere under view3d/).

`vendor/waternormals.jpg`: three.js repository `examples/textures/waternormals.jpg` (r187 tag), MIT, the same file the 3D spike used. The water normal map of the reflection water (high and med).

## OpenStreetMap (ODbL)

Map and building data baked into `data/` is (c) OpenStreetMap contributors, Open Database Licence.
Every such file carries `meta.license` and `meta.attribution`; the in-game credit line is `view3d.credit.osm`.
The baked layer also holds the OSM building footprints (heights from OSM tags or a flagged area guess), the tree points sampled in OSM green areas, the three
Svanemølleværket chimneys and the far-skyline anchors (`tools/skyline-osm.json`: the positions of the Middelgrunden turbines, the forts and
Amager Bakke are approximations of OSM nodes, flagged `approx`, until an Overpass extract replaces them). No photograph was used.

## Not used

No Google imagery or anything traced from it. No photographs. No network calls: everything loads from this directory, same origin.

## Licence note

The ODbL share-alike and attribution duties apply to `data/scenery-true.json` (a derived database). Until the project decides how to license it, this branch (`view-3d`) and that file stay off `main`.
The raw OSM extracts used by `tools/bake-view3d.js` are not committed (`tools/data/osm/` is git-ignored).

## Club area (C1)

`club.js` draws the KØS club area (clubhouse, gear sheds, houses, dinghy park, sauna, flags, rock revetment, jetty and pier furniture) from the OSM-derived footprints in `data/scenery-true.json` and the KOS.World map. All textures are drawn at runtime on a canvas by code (boards, glass, asphalt, gravel, concrete, facades, flags); no image file was added and no photograph, screenshot or Google imagery was used, copied, textured from or traced.

## RIB, vessels, people and fixed items (M4; `boats/rib.js`, `boats/vessels.js`, `layers/vessels.js`, `people.js`, `fixed.js`)

All procedural and built in code: the RIB (two tapered tubes, strake, floor, console, outboard, 4.8 x 2.1 m from `KOS.Boats`), the motor / fishing / ferry / coaster vessels (nominal 7 x 2.6, 5.6 x 2.2, 60 x 13 and 70 x 12 m, scaled to the mode's own length and beam; the proportions are the builder's own rounded numbers), the people figures and the mooring poles, bollards, cleats, buoys and fenders. The "KØS n" lettering is a canvas texture drawn at runtime. No photograph, imagery or third-party model was used.

## Boat models (M2a: tera, ilca; M2b: zest, feva; M3: 29er, H-boat, J/70; `boats/kit.js`, `boats/classes.json`)

Procedural, built in code from `KOS.Boats` (length, beam, sail area, colours) and the sail number. No photographs, no imagery and no third-party models were used.
The **mast heights and boom lengths are the builder's own rounded values**, not published class figures: Tera mast 3.4 m / boom 2.1 m, ILCA mast 4.9 m / boom 2.9 m, Zest mast 4.6 m / boom 2.3 m, Feva mast 4.9 m / boom 2.5 m, 29er mast 6.0 m / boom 3.1 m, H-boat mast 9.5 m / boom 3.4 m, J/70 mast 9.4 m / boom 3.4 m
(Optimist 2.36 m / 2.0 m, from the earlier model). The sail outlines are fitted so each cloth has the game's own sail area (`cls.sailArea` split by `jibShare` into main and jib, the Feva and 29er gennakers 1.0 x `sailArea`, the H-boat spinnaker 1.1 x and the J/70 gennaker 1.7 x (the two big cloths are roached, so the corner triangle is smaller than the cloth); within 8 percent, asserted by
`tools/test-view3d-modes.js`); the hull stations, deck widths and body poses are likewise the builder's own approximations (the eye points follow the spec table 5.1). The keel fins, bulbs, spade rudders, coachroofs, coamings, trapeze wire and crew poses of the 29er, H-boat and J/70 are likewise drawn from the builder's own numbers; no photograph, imagery or third-party model was used.

## Sea state, waves and sailors (R1-R9; `js/core/sea.js`, `waves.js`, `sailors/`)

No third-party asset was added: no model, texture, image, font or sound. The sailors are skinned loft figures generated in code (`sailors/body.js`, `skeleton.js`, `ik.js`, `poses.js`, `looks.js`); palettes and looks are the builder's own tables (the skin, hair and jacket colours are the game's own avatar palette). Figure sizes and poses are the builder's own approximations.
The wave and fetch relations in `js/core/sea.js` and `waves.js` are standard published fetch-limited wind-sea relations, written out from memory as the builder's own rounded formulas (not copied from any source file): the JONSWAP / SPM-style fetch-limited growth `Hs = 0.0016 U sqrt(F / g)` capped at the fully developed `Hs = 0.21 U^2 / g`, the deep-water dispersion relation `L = g T^2 / (2 pi)`, and a Pierson-Moskowitz style peak period. Constants were tuned to the Svanemøllehavnen / Øresund situation by the builder (`GAIN`, per-venue `EDGE_KM`) and could not be checked against the sources during the build (no network): they are cited here, not reproduced. The fetch raster is derived from the game's own `KOS.World` (itself OSM-derived, ODbL, see above). No weather data is fetched: the Open-Meteo Marine hook (`KOS.Sea.setLive`) is an empty interface slot.
`vendor/addons/Water.js` gained one more marked patch in R9 (`mirrorCamera.layers.mask = camera.layers.mask`, so the planar reflection also shows the player's body on layer 1).

## The club's boats (B3; `club.js`, `boats/static.js`)

The Optimists, Zests, trolleys, steel racks, RIBs, the small keelboat and the H-boat of the club area are built in code (`boats/static.js`) from the builder's own rounded dimensions. No photograph, imagery, texture or third-party model was used; the reference photographs of the club are appearance references only and nothing was copied or traced from them.

## Scenery sailors (B4a-B5; `view3d/boatlife.js`, `boatscenery.js`)

The sailing agents of the bay and the Sound are built in code from `KOS.Boats` class dimensions and the sail number (no photograph, no imagery, no third-party model). Their hull, rig and crew figures reuse the procedural models of the classes above.
