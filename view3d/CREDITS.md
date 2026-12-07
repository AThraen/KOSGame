# Credits for the 3D view (view3d/)

Shown to players on the Credits screen (`view3d.credits.*`, DA + EN). Nothing else is bundled.

## three.js (MIT)

`vendor/three.module.min.js`, `vendor/three.core.min.js`: three.js r187, https://threejs.org, Copyright 2010-2026 three.js authors.
Licence text: `vendor/LICENSE-three.txt`.

r187 does not publish minified files on npm. These two are the unmodified `build/three.module.js` and `build/three.core.js` from
`npm pack three@0.187.0`, minified with terser 5 (`--module --compress passes=2 --mangle`, licence banner kept). The ONLY source change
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

## Boat models (M2a: tera, ilca; `boats/kit.js`, `boats/classes.json`)

Procedural, built in code from `KOS.Boats` (length, beam, sail area, colours) and the sail number. No photographs, no imagery and no third-party models were used.
The **mast heights and boom lengths are the builder's own rounded values**, not published class figures: Tera mast 3.4 m / boom 2.1 m, ILCA mast 4.9 m / boom 2.9 m, Zest mast 4.6 m / boom 2.3 m, Feva mast 4.9 m / boom 2.5 m
(Optimist 2.36 m / 2.0 m, from the earlier model). The sail outlines are fitted so each cloth has the game's own sail area (`cls.sailArea` split by `jibShare` into main and jib, the Feva gennaker 1.0 x `sailArea`; within 8 percent, asserted by
`tools/test-view3d-modes.js`); the hull stations, deck widths and body poses are likewise the builder's own approximations (the eye points follow the spec table 5.1).
