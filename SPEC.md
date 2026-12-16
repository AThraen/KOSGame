# KØS SEJL — game spec (binding contract)

A sailing game for **KØS Sejlsport**, a youth sailing club on **Svaneknoppen** (Svanemøllehavnen, Copenhagen, Øresund).
Players are 8–26 (plus some adults). They play at home in winter. The game follows the club's boat ladder:
**Optimist → Tera → Feva → Zest → ILCA → 29er → H-boat → J70**, plus the club's **RIB** coach boats.

This file is the contract between modules. Parallel builders rely on the names and shapes below. If you must change
a contract, change it here too and keep backwards compatibility.

Reference material in `docs/reference/`:
- `chart-overview.webp`: nautical chart of the area. The club is on **Svaneknoppen** (red cross), the point between
  **Svanemøllebugten** (shallow bay to the west, 1.6–3.5 m, yellow swim-zone marks "Y" along the beach) and
  **Kalkbrænderiløbet**. To the north is the beach mole ("Badestrandens mole, Fl W 3s"), to the north-east
  **Færgehavn Nord**, **Skudeløbet**, **Stubben** and the open **Øresund** (5–13 m). Cardinal/lateral marks: red = port,
  green = starboard (IALA A, Denmark).
- `chart-svaneknoppen-pier.webp`: close-up of the club's pier: a big bay (1.6 m) closed by rock breakwaters ("Obstn"),
  a curved island breakwater, small jetties at the club near "Svane…".
- `spangame-title.png`, `spangame-ingame.png`: the visual style to follow (from our sister game SPAN).
- Mood photo (described, not on disk): a young sailor hiking out on a white keelboat at sunset, pastel orange/lilac sky,
  grey-blue choppy water, Nordhavn's modern apartment towers on the horizon. That is the mood for backgrounds.
- Club RIB photo (described): the KØS coach boats are **bright orange "Tornado" RIBs** with a black rubbing strake
  along the tube, a rope grab-line, **"KØS" in a black rounded box on the bow**, an orange centre console with a steering
  wheel and a stainless grab rail, a black **Mercury** outboard (draw it as a generic black outboard, no brand). Kids drive
  them and tow other RIBs/dinghies on a line. Harbor backdrop: forest of sailboat masts, wooden pier, rusty steel sheet
  piling, glassy office blocks and an old red-brick power station. Overcast grey sky. Orange = the club's signature colour.

## Hard rules

- **Plain HTML + CSS + JS. No build step, no framework, no runtime deps.** Classic `<script>` files, all attaching to
  one global `KOS`. Must work from `file://` (no ES modules, no fetch of local JSON) and from http (PWA).
- Every file is wrapped: `(function (root) { const KOS = (root.KOS = root.KOS || {}); ... })(typeof window !== 'undefined' ? window : globalThis);`
- **`js/core/*` is pure logic**: no DOM, no `Math.random` (use `KOS.U.rng(seed)`), no wall clock. Loads in Node via
  `tools/harness.js` for tests.
- **Danish is the default language, English the second.** Every user-visible string goes through `KOS.t(key, vars)`.
  Each module registers its own strings in its own file: `KOS.I18n.add('da', {...}); KOS.I18n.add('en', {...});`
  Keys are namespaced by module (`race.start.title`). Danish should be natural, kid-friendly, and use real Danish
  sailing words (bagbord, styrbord, krydse, slå, bom/jibbe, luv, læ, kryds, slør, læns, halvvind, skøde, rorpind, sværd,
  hænge ud, kæntre, mærke, kapsejlads, startlinje, sejlrende...).
- Graphics: **SVG** (hand-authored, inline or generated strings) drawn as DOM or rasterised to canvas. Painterly
  backgrounds generated with ComfyUI live in `assets/bg/`. No external images or fonts from the network.
- Sound: synthesised with Web Audio in `js/ui/audio.js` (no audio files needed).
- Responsive: phone portrait + landscape, tablet, desktop. Touch, mouse and keyboard. Minimum touch target 44 px.
  Respect safe-area insets. No page scroll during play.
- PWA: `manifest.webmanifest`, `sw.js` precaching every game file (generated list via `node tools/gen-precache.js`),
  installable, fully offline after first visit.
- **Never open visible windows** (browsers etc.). All browser checks are headless Playwright (`node tools/shot.js`).
- Every agent: don't touch files owned by another module except where this spec says so. Don't `git commit` unless
  your task says to.

## Look & feel (SPAN style)

- Full-window scene with **glassy dark panels** (`rgba(13,19,33,.7)` + backdrop blur, 1px white-12% border, 16 px
  radius), **orange gradient primary buttons** (`#ffc65c → #ff7a3d`, dark text), rounded bold display font
  (system `ui-rounded`/"Segoe UI Variable Display"), big friendly title with a warm gradient and a hard drop shadow.
- Painterly backgrounds (ComfyUI) behind menus: Øresund at sunset, Nordhavn skyline, the club pier, winter harbor.
- In-game water is top-down, stylised: layered blues by depth (like the chart: shallow = lighter cyan, deep =
  deep blue), animated wave crests, darker **gust patches** moving downwind, white **wakes**, splash particles.
- Boats are top-down SVG with **sails that swing with the boom**, luff (flutter) when eased too far, fill when
  trimmed, sailors that **hike out** in gusts, a spinnaker/gennaker that pops open. Juicy animations: bobbing,
  spray, camera ease, confetti on wins, stars that bounce in.
- Tokens in `css/style.css` `:root` (see SPAN): `--primary #ffb547`, `--primary-2 #ff7a3d`, `--blue #49c6f2`,
  `--good #3ee08f`, `--bad #ff4d5e`, `--star #ffd25e`, plus nautical: `--port #e8323c` (red), `--stbd #18a957` (green),
  `--sea-deep #2b6cb0`, `--sea-shallow #7fc4f0`, `--land #fff4b8` (chart yellow).

## Coordinates & units

- World units are **meters**. `x` grows east, `y` grows **south** (screen down). North is up.
- Headings are **radians**, `0` = north, increasing **clockwise**. `KOS.U.vec(h) = {x: Math.sin(h), y: -Math.cos(h)}`.
- Wind direction is where the wind comes **FROM** (meteorological), radians, same convention. Data/authoring may use
  degrees (`windDeg: 225`); convert with `KOS.U.rad()`.
- Speeds inside physics are m/s; display knots (`KOS.U.kn(ms)`, 1 kn = 0.5144 m/s).
- Wind speed is shown in **m/s by default** (setting `windUnit`: 'ms'|'kn'); internal wind stays knots. Use `KOS.U.windTxt(kn[, long])` / `windVal(kn[, dec])` for every user-visible wind speed (HUD wind, scene pill, race cards). Boat speed and RIB zone limits always stay in knots.
- `twa` (true wind angle) on a boat is signed in radians, range (−π, π]: **positive = wind over the starboard side =
  starboard tack**, negative = port tack.
- Fixed simulation step `KOS.DT = 1/60` s.

## Load order (index.html)

```
js/core/kos.js        KOS.U (math, angles, rng, lerp, clamp, poly helpers), KOS.DT, KOS.Events (tiny bus)
js/core/i18n.js       KOS.I18n, KOS.t
js/core/boats.js      KOS.Boats
js/core/wind.js       KOS.Wind
js/core/physics.js    KOS.Physics
js/core/rules.js      KOS.Rules
js/core/ai.js         KOS.AI
js/core/world.js      KOS.World
js/core/activities.js KOS.Activities, KOS.Modes
js/render/sprites.js  KOS.Sprites
js/render/spooky.js   KOS.Spooky (Halloween sprites: pumpkin, ghost boat, hub SVG props; seasonal)
js/render/effects.js  KOS.Effects
js/render/water.js    KOS.Water
js/render/scene.js    KOS.SailScene
js/ui/storage.js      KOS.Storage
js/ui/season.js       KOS.Season (date windows for seasonal events, #halloween=1|0|auto)
js/ui/audio.js        KOS.Audio
js/ui/input.js        KOS.Input
js/ui/sailaids.js     KOS.SailAids (daggerboard + jib controls/tips shared by sail, race, nav)
js/ui/ui.js           KOS.UI (toasts, dialogs, HUD, coach bubbles, results)
js/ui/hub.js          KOS.Hub (the harbor map screen)
js/ui/track.js        KOS.Track (anonymous Matomo stats, see Analytics)
js/ui/app.js          KOS.App (screens, router, loop, settings, profile)
js/ui/history.js      KOS.Nav (browser / Android / iOS back button -> the app's own back action)
js/modes/sail.js      free sail (reference mode)
js/modes/school.js    sailing school lessons
js/modes/race.js      races
js/modes/rowschool.js right-of-way school
js/modes/nav.js       navigation & buoyage
js/modes/dock.js      docking / undocking (sail and RIB)
js/modes/rib.js       RIB coach-boat missions
js/modes/rigging.js   rig / unrig mini-game
js/modes/knots.js     knot tying mini-game
js/modes/capsize.js   capsize recovery mini-game
js/modes/quiz.js      sailing quiz
js/modes/shed.js      tidy-the-shed mini-game (Træner Peter)
js/modes/halloween.js seasonal: "Græskarjagt i mørket" (only while KOS.Season 'halloween' is open)
js/main.js            boot (runs right after the scripts above: init + title screen; sets KOS.Boot)
js/modes-ready.js     last script: every mode ran -> KOS.Boot.modesReady()
```
The 13 `js/modes/*.js` scripts are `defer`red (they download in parallel with the core scripts but run after `main.js`),
so the title is interactive without waiting for the ~1 MB of mode code. Until `KOS.modesReady`, `App.show()` holds back
every screen except the title (a tap on Spil waits for it); `<html class="booted">` is set when the modes are ready
(`title-ready` earlier). Mode stylesheets are linked `media="print" onload="this.media='all'"` so they do not block render.
CSS: `css/style.css` (tokens, shell, buttons, screens), `css/game.css` (HUD, touch controls, results),
`css/hub.css`, and one `css/modes/<mode>.css` per mode (only if needed). `index.html` already links them all.

## Module contracts

### KOS.U (core/kos.js)
`clamp, lerp, wrapPi(a) → (−π,π], angDiff(a,b), rad(deg), deg(rad), vec(h), len(x,y), dist(a,b), rng(seed) → fn()→[0,1)`
(mulberry32), `kn(ms)`, `ms(kn)`, `pointInPoly(x,y,poly)`, `segDistance`, `polyNearest(x,y,poly) → {x,y,d}`,
`smoothstep`, `noise1(seed,t)` (smooth value noise). `KOS.Events.on/off/emit`.
Implemented notes: `angDiff(a, b) = wrapPi(b − a)` = the signed turn from heading a to heading b (+ = turn right).
`noise1`/`noise2` return [−1, 1]. Extras: `heading(dx,dy)` (inverse of vec), `bearing(a,b)`, `segNearest`, `segSeg`,
`segCross`, `side`, `polyBounds/polyArea/polyCentroid`, `approach(dt,tau)`, `hash`, `rng(seed).range/int/pick/sign`, `Events.once`.

### KOS.I18n (core/i18n.js)
`KOS.I18n.add(lang, dict)`, `KOS.I18n.setLang('da'|'en')`, `KOS.I18n.lang`, `KOS.t(key, vars)` with `{name}`
interpolation, falls back to `en` then the key. `KOS.tt(obj)` picks `obj[lang] || obj.en || obj.da` for inline
`{da, en}` objects (used by activity data). `data-i18n="key"` attributes are filled by `KOS.I18n.apply(rootEl)`.

### KOS.Boats (core/boats.js)
`KOS.Boats.list` (ordered ladder) and `KOS.Boats.get(id)`. Ids: `opti tera feva zest ilca 29er hboat j70 rib`.
Each: `{id, name, crew, length, beam, mass, sailArea, maxKn, polar(twaAbsRad, twsKn) → target knots,
 noGo (rad, half-angle), tackTime (s), turnRate, hasSpinnaker ('none'|'asym'|'sym'), spinnakerBoost, canCapsize,
 capsizeHeel, keel (bool), plane (kn at which it planes, or 0), colors: {hull, deck, sail}, desc: {da,en},
 ageHint: {da,en}, motor (rib only): {maxKn, accel}}`.
Implemented extras: `hasBoard` (daggerboard/centreboard dinghies: opti tera feva zest ilca 29er), `hasJib` + `jibShare`
(boats with a jib: feva zest 29er hboat j70; jibShare = the jib's part of the drive, 0.3–0.35).
Make the characters distinct: Opti slow & forgiving, Tera tiny & tippy, Feva 2-person with gennaker, Zest
stable trainer, ILCA physical single-hander (hiking matters a lot), 29er fast skiff that planes and capsizes easily
(sym-asym gennaker, trapeze), H-boat keelboat (can't capsize, heavy, steady), J70 sporty keelboat with gennaker
that planes downwind, RIB motor boat.

### KOS.Wind (core/wind.js)
`KOS.Wind.create({dir, speed /*kn*/, gust /*0..1*/, shift /*0..1*/, seed, bounds})` → wind object:
`wind.update(dt)`, `wind.t`, `wind.at(x, y) → {dir, speed /*kn*/}` (deterministic for a seed), `wind.base → {dir, speed}`,
`wind.gusts → [{x, y, r, k /*speed multiplier*/, vx, vy}]` (moving patches; renderer draws them),
`wind.dir`, `wind.speed`. Shifts oscillate the direction ±(shift·15°) slowly; gusts add up to +60 % locally.
Implemented extras: `wind.setBase(dir, speed)`, `wind.toVec(x, y)`, `wind.recenter(x, y)` (moves the gust area, same size, to
follow the action: keep `bounds` ~600 m around the play area and recenter on the player every ~2 s, see `js/modes/sail.js`).

### KOS.Sea (core/sea.js)
The shared, deterministic, offline sea state; spec `docs/superpowers/specs/2026-12-08-view3d-seastate-sailors-design.md`. Pure (no DOM, clock, `Math.random` or network).
`KOS.Sea.bind(wind, override?)` hangs the mission's sea on the wind object (non-enumerable `wind.sea`); it returns null when `KOS.Sea.enabled` is false (default true; `#sea=0` in the URL turns it off).
`sea.at(x, y, out?)` → `{hs, dir, tp, lam, wind: {hs, dir, tp, lam, fetch}, swell: {hs, dir, tp, lam}, white, steep}` (metres, radians FROM, seconds), allocation-free with `out`, from the mean wind (never gusts), the fetch and a separate swell.
`sea.setOverride(patch)`, `sea.windKey`, `sea.amplitudes(x, y)` (the ten component amplitudes for the 3D water). Override fields, all optional: `venue, seed, k, shelter, openKm, swell {hs, fromDeg, tp} | false, swellK, hsCap, calm, live`.
`KOS.Sea.effect(cls, sample, heading, speedMs, out?)` → `{f, loss, gain}`: the gentle speed factor, `f` in `[1 - capLoss, 1 + bMax]`; a loss heading into waves (more for small boats), a small surf gain running with them.
`KOS.Sea.setLive(obj|null)` is the Open-Meteo Marine slot (interface only, nothing is fetched): used only with `override.live` and data younger than 3 h by the clock given to `KOS.Sea.setClock(fn)`.
Fetch comes from the coast: a solid raster (8 m cells, coast + islands + breakwaters + quays, padded 600 m) and a 40 m lattice over the venue bounds + 400 m give an effective fetch per wind sector (16 sectors x 5 rays, literal direction table, `EDGE_KM` per map for the open sea beyond the raster) and a swell exposure `E`; `sea.warm()` / `sea.field()` expose it to the 3D water. Query points outside the lattice take the edge cell. `shelter: 0` ignores the geometry for fetch and swell. Consumers: the eight bound modes (below), `KOS.Physics` (speed effect, see below), the 2D water and ambient audio, and the 3D water, boat motion and sailors (see "3D view").
Activity param `sea` (optional object, the `override` of `bind`, see the fields above): every sea mode (sail, race, school, nav, rib, dock, halloween, soslag) binds `Object.assign({ venue: P.venue || venue.id, seed: P.seed }, P.sea)` right after `KOS.Wind.create`; race.js forces `live: false`; rowschool does not bind. Shipped overrides: `rib.storm` `{k:1.25, shelter:0.6, swell:{hs:0.5, fromDeg:300, tp:6}}`, nav Sound lessons `{swell:{hs:0.45, fromDeg:35, tp:6}}`, `school.*` `{k:0.6, swellK:0.5}`, `sail.heavy.*` `{k:1.1}`, halloween / xmas `{k:0.7}`. Headless check: `node tools/check-sea-bind.js [--sea=0]`. The golden capture tools take `--sea=0` (appends `#sea=0` to the page URL).

### KOS.Physics (core/physics.js)
- `KOS.Physics.createBoat(classId, {x, y, heading, sailNo, name, colors, isPlayer, crewNames})` → boat:
  `{id, cls (boat def), x, y, heading, vx, vy, speed /*m/s along heading*/, yawRate, heel /*rad, + = leaning to starboard*/,
  twa, tws, awa, tack ('port'|'starboard'), pos ('irons'|'closehauled'|'closereach'|'beamreach'|'broadreach'|'run'),
  boom /*rad rel. to centerline, signed; + = boom out to starboard*/, sheet, trim /*0..1 quality*/, luffing, stalled,
  inIrons, hike, spinnaker, capsized, capsizeT, planing, wake: [], distanceSailed, tacks, gybes, t}`.
- `KOS.Physics.controls()` → default controls `{rudder: 0 /*-1 left..1 right*/, sheet: 0.5 /*0 = sheeted hard in, 1 = fully eased*/,
  hike: 0 /*0..1*/, spinnaker: false, throttle: 0 /*-1..1 RIB*/, autoTrim: true, autoHike: false}`.
- `KOS.Physics.step(boat, controls, env, dt)` where `env = {wind, venue, assist: 'easy'|'normal'|'pro', t}`.
  Applies apparent wind, polar target speed × trim efficiency × heel penalty × gust, momentum (heavy boats keep way),
  no-go zone (speed bleeds, `inIrons`), rudder turning that needs speed (and works in reverse when going backwards),
  tacks/gybes (counted, emit events `boat:tack`, `boat:gybe`), luffing when over-eased, stall when over-sheeted,
  heel from wind × sheet minus hiking; capsize when heel exceeds `capsizeHeel` (not in `easy` assist, never keelboats);
  `autoTrim` sets the ideal sheet for the current awa. RIB: throttle/rudder motor model with wake, no sails.
  Shallow water / land collisions via `KOS.World` (bounce + stop + `boat:ground` event).
- `KOS.Physics.collide(boats, venue)` → `[{type:'boat'|'shore'|'mark'|'pier', a, b, speed}]` with simple circle/capsule
  separation (boats as capsules of their length/beam).
- `KOS.Physics.idealSheet(boat)`, `KOS.Physics.vmg(boat, targetDir)`, `KOS.Physics.laylines(...)` helpers.
- Events are emitted via `KOS.Events.emit(name, payload)`.
- Implemented extras: control `trimBias` (added to auto-trim, + = ease); `env.autoRecover` (default true: a capsized dinghy
  rights itself after `cls.recoverTime` s, ×1.5 in pro; set false and call `KOS.Physics.right(boat, windDir)` from the capsize
  mini-game). Extra boat fields: `aws, windDir, slip, power, targetKn, spiCollapsed, r13` (tacking, for R13), `maneuverT,
  grounded, depower, wakeSize` (RIB 0..1, biggest at displacement-hump speed), `skid` (RIB), `throttle, rudder`.
  `wake` = `[{x, y, t, s, h, w}]` (stern points, last 5 s). Events: `boat:tack`/`boat:gybe {boat, from, to, power?}`,
  `boat:capsize`, `boat:righted`, `boat:irons`, `boat:plane`, `boat:spiCollapse`, `boat:heelWarn {boat, k}`,
  `boat:ground {boat, type, speed, depth}`, `boat:collide {type, a, b, speed, x, y}`. `collide(boats, venue, marks)` takes
  optional race marks `[{x, y, r?, id?}]`. Helpers: `laylines(mark, windDir, cls, tws, {down, spi, length})` →
  `{twa, headings: {starboard, port}, starboard: {a, b}, port: {a, b}}`, `optimal(cls, tws, 'up'|'down', spi)` → `{twa, speed, vmg}`
  (same as `KOS.Boats.optimal`), `neededHike(boat)`, `pointOfSail(twaAbs, cls)`, `capsize(boat)`, `right(boat, windDir)`,
  `tow(a, b, len, dt)` (rope from a's stern to b's bow), `bow(boat)`, `stern(boat)`. Boat defs also carry `draft, recoverTime,
  trapeze, heelAt10, hikeRight, spiFactor(twaAbs)`. `KOS.Wind.steady(dir, kn)` = constant wind. Easy assist: no capsize, some
  steerage even when stopped, no reversed steering in sternway (normal/pro: realistic).
- **Daggerboard** (`cls.hasBoard`): controls `board` (0..1 wanted position, 1 = fully down, default) or `autoBoard: true`
  (follows `idealBoard`); `boat.board` moves there at 1.4/s (Ned → Op ≈ 0.6 s). Board 1 is exactly the classic model.
  Less board: leeway × up to ~7 (scaled by sail power, so mostly upwind) and a drive loss `0.55·(need − board)²` below the
  board the angle needs (`need` 1 up to 55° TWA, 0.55 at 100°, 0.25 from 145°); less wetted area gives up to +7 % speed
  from a reach to a run; right up (< 0.3) on a run she rolls a little and loses ~1 %. Measured (Opti, 10 kn): close-hauled
  board 1 / 0.5 / 0.15 → VMG 2.0 / 1.6 / 0.6 kn, leeway 4° / 8° / 24°; run 170° → 3.59 / 3.77 / 3.75 kn.
  Helpers `idealBoard(cls, twaAbs)` (1 upwind, ~0.55 beam reach, 0.3 on a run; always 1 without a board) and
  `boardFactor(board, twaAbs)` (speed multiplier).
- **Jib** (`cls.hasJib`): controls `autoJib` (default true = the crew trims it with the main: exactly the classic model) and
  `jib` (0..1 sheet, same scale as the main sheet; used when `autoJib === false`). Boat fields `jib, jibAng` (signed, for
  drawing), `jibManual, jibTrim, jibLuffing` (eased too far: it flaps, up to −27 % speed), `jibStalled` (over-sheeted).
  Trimmed right by hand (within ~0.05 of `idealJib(boat)`): +2.5 % speed and 15 % less leeway upwind (telltales streaming).

### KOS.Rules (core/rules.js)
Racing Rules of Sailing Part 2 (simplified) and the basic collision rules (COLREGs) for navigation.
- `KOS.Rules.rightOfWay(a, b, ctx)` → `{standOn, giveWay, rule, reasonKey}` where rule is one of `'R10'` (port/starboard),
  `'R11'` (windward/leeward, overlapped same tack), `'R12'` (clear astern), `'R13'` (while tacking), `'R18'` (mark-room,
  needs `ctx.marks` and the zone = 3 lengths), `'C-power-sail'` (power gives way to sail), `'C-overtaking'`,
  `'C-headon'` (power vs power: both turn to starboard), `'C-crossing'` (power: give way to the one on your starboard side).
  `reasonKey` is an i18n key with a kid-friendly explanation (rules.js registers these strings).
  Implemented: results also carry `reasonVars {give, stand}` (boat names; "Du"/"You" for `isPlayer`); `C-headon` returns
  `{standOn: null, giveWay: a, both: true}`. `ctx = {wind (object or dir rad), marks, zone (lengths, default 3), mode: 'race'|'colreg'}`.
  Extras: `explain(result)` → localized text, `ruleName(rule)`, `overtaking(a, b)`, `hullGap(a, b)`, `isPower(b)`. The monitor also
  reports mark touches `{type: 'mark', rule: 'R31'}`. Scenario boats may be plain objects `{x, y, heading, length?, tack?, r13?,
  isPower?, speed?, name?}`.
- `KOS.Rules.overlapped(a, b)`, `KOS.Rules.isWindward(a, b, wind)`, `KOS.Rules.clearAstern(a, b)`, `KOS.Rules.tackOf(boat)`.
- `KOS.Rules.monitor()` → object with `update(boats, wind, marks, dt) → [{type:'foul', offender, victim, rule}]` that
  flags contact or "had to take avoiding action" situations (distance < 1 boat length while the give-way boat closes in).

### KOS.AI (core/ai.js)
`KOS.AI.createHelm(boat, {skill /*0..1*/, aggression, seed})` → `helm.think(env, plan, others) → controls`.
`plan` is `{target: {x, y}}` or `{course: [{x, y, round: 'port'|'starboard'}], leg}`; sails to waypoints, tacks
on laylines when upwind, gybes downwind, keeps clear when it is the give-way boat (uses `KOS.Rules`), does start
sequences when `plan.start = {line: [p1, p2], t0}` (holds back, accelerates at the gun). Deterministic per seed.
Race fleet strength follows the player level: `KOS.AI.fleetSkill(profile, assist, stars)` returns `{offset, lo, hi}`, the skill range
of the fleet (base 0.37-0.79 shifted by `offset`; boat i of n gets the i-th step plus a little noise, so a fleet always has weak and
strong boats). `offset` = age group (8-10 -0.14, 11-13 -0.05, 14-17 0, 18+ +0.03, unknown 0) + assist (Let -0.10, Normal 0, Pro +0.05)
+ progression (total stars, 0..+0.02 at 60 stars). Lower skill means sloppier trim, pinching, later tacks and slower reactions, and
`KOS.AI.paceFor(skill, fleet)` sets `boat.pace`, a speed factor (physics multiplies target speed by it) of about 0.94 for the
youngest/Let fleet up to about 1.05 for the oldest/Pro fleet. Never broken navigation: no turnarounds at any level.
Implemented: course items may also be `{line: [p1, p2]}` (finish/gate, must be crossed) or `{x, y, r?}` without `round`
(pass within r). `env.t` drives the start clock. Helm state: `helm.leg, helm.finished, helm.finishT, helm.target, helm.avoiding`
(rule id), `helm.ocs` (over early at the gun → dips back; `plan.start.recall = false` disables), `helm.state`
('prestart'|'beat'|'reach'|'run'|'build'|'avoid'|'irons'|'ocs'|'finished'|'motor'|'capsized'). A numeric `plan.leg` jumps the
helm to that leg. RIB helms motor to waypoints and alter course to starboard when giving way.

### KOS.World (core/world.js)
Venues traced (approximately, stylised) from the chart. `KOS.World.venues` keyed by id:
- `bay` — Svanemøllebugten + Svaneknoppen pier and club jetties (training area, ~700 × 900 m).
- `pier` — close-up of the club pier: jetties with berths, breakwaters, curved island breakwater, slipway, RIB pontoon.
- `harbor` — Svanemøllehavnen entrance + Kalkbrænderiløbet channel with lateral marks (navigation).
- `sound` — open Øresund north-east of Nordhavn (Stubben, Skudeløbet), deep water: race area, big course space.
Each venue: `{id, name: {da,en}, bounds: {x0, y0, x1, y1}, land: [poly], piers: [poly], breakwaters: [poly],
 depth: [{poly, d}] (deepest last wins, default depth), buoys: [{id, kind, x, y, light}], labels: [{x, y, text, size}],
 berths: [{id, x, y, heading, len, beam, side}], slip: {x, y, heading}, spawn: {x, y, heading}, landmarks: [{kind, x, y, ...}]}`.
`kind` for buoys: `port stbd cardN cardE cardS cardW special swim isolated safe mark-orange mark-yellow`.
Helpers: `KOS.World.isLand(v, x, y)`, `KOS.World.depthAt(v, x, y)`, `KOS.World.hit(v, x, y, r) → {type, nx, ny, depth}`,
`KOS.World.get(id)`. Polygons are arrays of `[x, y]`.
Anchors (true-scale step 1, additive): each venue has `anchors` and `tune` tables (today `bay`: courseArea, playArea, freeSpawn, schoolCentre / minB, maxB, chainFallbackY0, ringMin, ringSpan, lessonScale; `pier`: mooringBuoys, windBox, dockPlan = where each dock activity happens: stages with face/s/bow/neighbours/gate/buoy and the wind angle, optional re-worded title/desc; a stage may carry `runUp`), and `KOS.World.anchors` holds the global ones (slipFallback, sound.*, xmas.*, rib.*, nav.*, rowschool.*, hub.*). Read them with `KOS.World.anchor(scope, 'dotted.name'[, fallback])`, `KOS.World.tune(scope, name[, fallback])`, `KOS.World.hasAnchor()`; a missing one throws, a passed fallback is recorded in `KOS.World.misses`. `KOS.World.variant` / `use(variant)` / `geo` select and describe the data variant (`legacy` default, `true` behind `?world=true`).
Anchor rules (binding from true-scale step 1): modes, `ui/hub.js` and `ui/xmas.js` hold no harbour coordinates or harbour
distances. Each one is a named anchor or tune value in the world data: legacy values in `world.js` (`LEGACY_DATA.anchors`,
`LEGACY_VENUE_DEFS`), the true variant in the generated `world-true.js`, where `tools/bake-world.js` copies the legacy values
as placeholders until `tools/world-overrides.json` authors true ones (re-bake after changing legacy anchors). Read anchors
**when an activity or screen starts, never at file load**: `use()` swaps the data in place on the same `KOS.World` object.
Anchors are deep-frozen (copy before mutating); headings in anchors are degrees. A mode keeps a fallback only where one
already existed, and that fallback is itself an anchor, never a copied literal. Silent fallbacks (no valid spot found) are
exposed as flags on the instance or its debug object so the `world` sweep counts them; the flags change no behaviour.
Boat-relative or per-call constants (margins, spans in boat lengths, colours, screen px) are not anchors. The `world` suite's
no-literals lint (`tools/world-literals.js`) fails on a new coordinate literal not in `tools/world-literals-allow.json`
(every entry carries a reason).

### KOS.Activities & KOS.Modes (core/activities.js)
- `KOS.Modes.register(id, {kind: 'sea'|'dom', create(host, activity) → instance})`.
- Instance: `{start(), update(dt), render(alpha), destroy(), onResize?(), pause?(), resume?()}`.
  `update` is called at fixed `KOS.DT` steps, `render` once per animation frame.
- `host` = `{canvas, ctx2d, layer /*DOM div over the canvas for HUD/overlays*/, finish(result), quit(),
  setPaused(bool), assist, settings}`. `kind: 'dom'` modes get a `layer` only (canvas hidden).
- `result` = `{stars /*0..3*/, score, timeMs, success: bool, stats: {...}, titleKey?, msgKey?, msgVars?}`.
  The app shows the results screen (retry / next / back to the map), saves progress and awards XP.
- `KOS.Activities.add(defOrArray)`: `{id, mode, area, boat, order, title: {da,en}, desc: {da,en}, icon, params,
  unlock: {stars: n} | {after: id} | null, minutes, difficulty: 1..5, season?}`. `area` ∈ hub areas below.
- `season: '<window id>'` (optional) = a seasonal activity: `get` / `list` / `isUnlocked` / `maxStars` ignore it while
  `KOS.Season.active(id)` is false (core asks through `Activities.setSeasonSource(fn)`, set by js/ui/season.js; default closed).
  Stars it earned stay in the save (`Storage.totalStars`) after the event; never assume `get(id)` of a stored id is non-null.
- `KOS.Activities.list(filter)`, `.get(id)`, `.isUnlocked(id)`, `.next(id)`, `.byArea(area)`.
- Hub areas (`area`): `club` (clubhouse: rigging, knots, quiz, capsize, shed), `school` (sailing school in the bay),
  `bay` (free sail), `race` (race course out in the Sound), `rules` (right-of-way school), `nav` (harbor channel /
  navigation), `pier` (docking), `rib` (RIB pontoon / coach missions).

### KOS.Storage (ui/storage.js)
localStorage behind try/catch, key prefix `kos.`. `get(k, def)`, `set(k, v)`, `settings()` / `saveSettings(s)`
(`{lang, sound, music, volume, assist: 'easy'|'normal'|'pro', controls: 'auto'|'buttons'|'joystick', unlockAll, reducedMotion, windUnit: 'ms'|'kn', tilt: 'auto'|'on'|'off'}`; `tilt` = Skrå visning, the tilted camera, default `auto`: on for race, free sail and RIB, off for school, rowschool, nav and dock; the in-game button or key `V` overrides it for one run, `M` (overview) forces flat; see docs/specs/tilt-camera.md),
`profile()` / `saveProfile(p)` (`{name, avatar: {skin, hair, jacket}, sailNo, boatColor, createdAt}`),
`progress(id)` → `{stars, best, plays, done}`, `record(id, result)` → `{newBest, starsGained}`, `totalStars()`, `xp()`,
`badges()` / `award(badgeId)`.

### KOS.Audio (ui/audio.js)
`KOS.Audio.unlock()` (on first gesture), `play(name, {vol, pitch, pan})`. Names: `click tap whoosh tack gybe flap
luff splash spray crash bump horn hornShort hornLong whistle bell gull countdown go win lose star coin pop
rigClick rope zip knot cheer`. Continuous: `ambient({wind /*kn*/, waves /*0..1*/, harbor /*0..1*/})`,
`engine(throttle /*-1..1*/ | null)`, `music('menu'|'race'|'calm'|null)` (gentle generative loop, off by default
if `settings.music` false). `setVolume(v)`, `mute(bool)`.

### KOS.Input (ui/input.js)
`KOS.Input.attach(layer, {layout: 'sail'|'rib'|'none', spinnaker, hike, autoTrim, extraButtons: [{id, icon, labelKey}]})`
→ `ctrl` with `ctrl.state` = `{steer /*-1..1*/, sheet /*0..1*/, sheetDelta, hike, spinnaker, throttle, action}`,
`ctrl.on(evt, fn)` for `action`, `pause`, button ids; `ctrl.detach()`.
Keyboard: ←/→ or A/D steer, ↑/↓ or W/S sheet in/out (throttle for RIB), Space hike (hold), E spinnaker toggle,
Enter/F action, P/Esc pause. Touch: big left/right tiller pads (bottom-left / bottom-right in portrait, sides in
landscape), a vertical sheet slider, a HIKE hold button, SPI button; optional virtual joystick. Mouse works on all.
`KOS.Input.toControls(state, boat, prevControls)` → physics controls (steer → rudder smoothing).
Implemented extras: `opts.board` adds a compact **Sværd** button to the extras (cycles Ned → Halvt → Op = `state.board`
1 / 0.5 / 0.15, key **B**, event `board`, `ctrl.showBoard(actual)` paints the icon at the boat's real board position);
`opts.jib` adds a narrow **Fok** slider left of the sheet slider with its own AUTO (`state.jib`, `state.autoJib`, keys **Q / Z**
or **Shift+↑/↓**, events `jib`, `autojib`, `ctrl.setJib`, `setIdealJib`, `setAutoJib`). With the board button the portrait
extras form a row along the top edge. `toControls` copies `board`, `jib`, `autoJib`.
**KOS.SailAids** (ui/sailaids.js) wires both into a sea mode: `inputOpts(cls, assist)` → `{board, jib, autoJib}` for attach
(shown on Normal/Pro only; the jib starts on AUTO on Normal, by hand on Pro), `create({ctrl, boat, assist, coach})` →
`apply(controls)` (Easy: `autoBoard` + auto jib) and `tick(dt, sailing)` (syncs the button/slider; once per session the
Træner says "Prøv at hive sværdet halvt op på læns …" after 4 s on a run (TWA > 140°) with the board down, "Sværdet ned,
når du krydser …" after 3 s close-hauled with it up, and "Fokken blafrer – hal den lidt ind!" after 2.5 s of a flapping
jib), `keys()` (keyboard hint for the intro). Used by sail.js, race.js and nav.js; the Sailing School keeps the board down
and the jib automatic. AI helms (`KOS.AI`) set `board` to `idealBoard` ± a skill-based error and, on Normal/Pro, trim the
jib by hand near `idealJib` (Easy: auto), so races stay fair.

### KOS.UI (ui/ui.js)
`toast(text, {kind, ms})`, `dialog({titleKey|title, body (html), buttons: [{labelKey, kind, onClick}]})`,
`coach(text, {avatar, ms, pos})` (speech bubble from cartoons of the real KØS coaches Jesper (default), Ida (Sailing School, Opti and Tera activities), Storm (racing), Nicolas (H-boat, rules school), Marius (RIB, youth dinghies), Maria (J70 sailing and racing, navigation), Anton (J70 docking and rigging) and Peter (the shed: he keeps it tidy and yells, funny-grumpy, when it gets messy)),
`hud(layer, items)` → `{update(data), el}` with items `wind speed pos timer place lap score heel tack penalty`,
`countdown(layer, seconds, onDone)`, `stars(n)` (svg html), `confetti()`, `iconSvg(name)`, `results(result, activity)`.
Implemented: `coachClose()` closes the current coach bubble (the app calls it on pause and finish). During play a coach bubble
ignores touches (it closes by itself) unless it was opened with `ms: 0` / `tapToClose`; on sea modes it sits under the touch
controls and, on portrait phones, left of the sheet slider and above HIKE. Modes don't need their own coach workarounds.
`opts.mood`: `happy` (default) `wow` `oops` `yell` (shouting mouth, angry brows, red cheeks; the bubble gets `coach-yell`: a red
edge and a shaking avatar, styled in css/modes/shed.css; no shaking with reduced motion). `opts.coach` picks a coach for one bubble.

### KOS.SailScene (render/scene.js)
`new KOS.SailScene(canvas, {venue, wind, boats, marks, follow, zoom, showWindArrow, showLaylines, showNoGo})`:
`render(alpha)`, `camera {x, y, zoom, rot}`, `follow(boat)`, `worldToScreen`, `screenToWorld`, `shake(k)`,
`addOverlay(fn(ctx, scene))` / `removeOverlay(fn)` for mode-specific drawing (course lines, ghost paths, arrows,
highlight rings), `marks` = `[{x, y, kind: 'orange'|'yellow'|'pin'|'committee'|'gate'|'finish', label, round}]`,
`lines` = `[{a, b, kind: 'start'|'finish'|'layline'|'path'}]`, `resize()`, `effects` (KOS.Effects instance).
Draws: water (KOS.Water) with depth shading, gusts, waves; land (chart yellow with stylised buildings/trees/beach);
piers and breakwaters (rocks); buoys (proper IALA shapes, top marks, light flashes); boats (KOS.Sprites) with wakes,
spray, heel, sails and crew; wind arrow; no-go wedge and laylines when enabled.

### KOS.Sprites (render/sprites.js)
SVG generators returning SVG strings and cached canvases: `boat(clsId, {colors, sailNo})` (hull top view),
`sail(clsId, kind 'main'|'jib'|'spi')` drawn procedurally with `drawBoat(ctx, boat, opts)` (hull, crew posture by
hike, boom & sail angle, luff flutter, spinnaker), `buoy(kind)`, `mark(kind)`, `icon(name)`, `avatar(profile)`,
`boatCard(clsId)` (side-view SVG used in menus, garage and rigging), `rib()`.
Mainsheet: from near the boom end to the stern by default; a class in `GEO` may set `sheetAt` (fraction of the boom from
the mast) and `sheetTo` (s along the hull, 0 bow..1 stern). The Opti uses `sheetAt: 0.5, sheetTo: 0.56`: mid-boom down to
a block on the floor in front of the sailor, drawn in the flat and the tilted view (issue #29). The rigging side view has
the same `sheetAt` in its own per-class `CFG`.

### KOS.App (ui/app.js)
Screens (DOM sections in index.html): `title`, `hub`, `area` (activity list for an area), `play`, `results`,
`settings`, `profile`, `garage` (boat ladder / "Sejlerpas"), `credits`.
`KOS.App.show(screen, params)`, `KOS.App.play(activityId)`, `KOS.App.back()`. Main loop with fixed step and
pause on `visibilitychange`.
**Back button (`KOS.Nav`, js/ui/history.js).** The browser / Android hardware / iOS swipe back never leaves the game mid-way.
KOS.Nav keeps one same-URL history entry (`history.state.kosNav = index`; hash and query untouched) per back step the app
is away from the bare title: screens on `KOS.App.stack`, each open `KOS.UI.dialog` (`KOS.UI.dialogCount()`, event `dialog`),
the hub's place list, a live-lobby sub view. Deeper: `pushState`; shallower (closed by its own button): a guarded `history.go(-n)`.
A back popstate does ONE app back action: close the top dismissable dialog / the place list; in a run toggle the pause card
(live race: the leave card, the race keeps running), never quit; a live lobby with a session or live results asks "Forlad løbet?"
first; any other screen clicks its own header back button (else `App.back()`). At the title with nothing open the depth is 0,
so back leaves the site. Forward only re-syncs. A reload on a deep entry walks back to the page's own entry. Anything that
replaces history state must keep `history.state` (see mpstatus.js). Tests: `tools/test-back.js` (suite `back`).
`credits` (Om spillet) names the author ("Idé og udvikling: Allan Thraen", a volunteer project for KØS Sejlsport) and, like `settings`, shows the build version (`KOS.BUILD`, js/version.js, stamped by the deploy workflow: `dev` / `v0.4.0` on prod / `<tag>+<sha>` on test) and a feedback block (`KOS.Feedback`, js/ui/feedback.js): "Rapportér en fejl" / "Ønsk en funktion" open a prefilled `mailto:` (version, screen, perf tier, activity, language, settings), "Vis adresse" reveals the address with a copy button. The address is scrambled in source and only assembled on a click (no harvestable literal, no network). Handles the PWA install prompt and update toast.
Implemented: `KOS.App.suggest()` → the activity a player should do next (curated beginner path `KOS.App.PATH`, then the easiest
unfinished unlocked activity) — used by the hub's "Næste udfordring" card. `KOS.App.rankOf(xp)` → `{level, key, frac, toNext}`
(shared by the hub top bar and the Sejlerpas). `KOS.App.BADGES` / `addBadges(defs)`: badge definitions; milestones are checked
after every finished activity, and badges a mode awards with `KOS.Storage.award(id)` during play are shown on the results
screen (medal strip + sound). First run: profile → hub → Jesper welcome dialog → `school.steer`.

**Hub map rendering (performance).** The static art of the harbour map (sea, depth, land, ~1,700 city blocks, coast with
blur/drop-shadow, piers, moored boats, buoys, sun glow) is NOT drawn live: it is pre-rendered to `assets/hub/hub-map-1x.webp`,
`-2x.webp` and `-1x.jpg` (fallback) and shown as an `<img>` base. A 480 KB / 3,500-node filtered SVG took 15-20 s to paint on
a current iPhone (WebKit). Only the interactive/moving bits stay live SVG on top (`buildMap('live')`: boats, gulls, pin anchors,
~212 nodes, 27 SMIL animations on iOS, no SVG filters anywhere), plus HTML pins and labels.
- Edit the art in `js/ui/hub.js` (`buildMap`, `STATIC_CSS`, world data). While editing, open the game with `#hubsvg=1`: it
  rebuilds the full vector map (no image).
- Regenerate the images after any change to the static art: `node tools/render-hub.js` (headless Chrome; `--q=0.86` webp quality),
  then `node tools/gen-precache.js`. `hub-map.json` stores a hash of the static markup; `node tools/render-hub.js --check`
  (suite `hubimg` of `tools/run-tests.js`) fails if the art changed but the images were not regenerated.
- True map (`?world=true`, the test-site default): the hub base images are `assets/hub/hub-map-true-1x.webp`, `-2x.webp`,
  `-1x.jpg` and `hub-map-true.json`. `gen-precache.js` lists them in `RUNTIME_ONLY`: they are not in the install precache, and
  `sw.js` caches them on first use. Regenerate them with `render-hub.js` as for the legacy set. On phones (412x915, 320x568) the default hub view is the bay and the club and cuts off some true-map pins (Broen, Klubhuset, Kapsejladsbanen) and most Julekalender elves. Decision: pan-and-hint, not re-authored offsets. The first-visit swipe tip (`hub.swipeTip`, shown when any pin is not fully on screen) tells the player to swipe, every elf is reached by panning (`KOS.Hub.panTo`), and shrinking the first view to fit every pin was tried and dropped because the true-map pins then overlap (suite `xmas`). `tools/true-walk.js` reports the framing, pans to every elf that is off the first view and requires it fully on screen and tappable after the pan.
- Lite mode (`KOS.Hub.lite`): map animations stopped, no clouds, 1x image, only the next-challenge pin moves. Automatic when
  reduced motion is on, when a previous visit was slow (`kos.hubLite`, 30 days), when the device looks weak (<= 2 cores,
  deviceMemory <= 2, `KOS.Perf.level` <= 1), or at runtime when the first painted frame takes > 1.5 s or the median frame in
  the first 2 s is > 50 ms (then it is remembered). Setting `lowFx` (null = automatic, true/false = player's choice;
  "Spar på telefonen" in Settings) overrides it. On iOS/Safari the live layer only animates boat motion (no wobble, gull flap,
  smoke, blinking lights). Tests: `tools/test-hub-lite.js` (suite `hublite`).
`KOS.Perf.level` is the quality tier (3 full .. 0 minimal) decided in one place, the governor in `js/ui/app.js`: start tier
guess (iOS/Safari and small touch screens 2, else 3) or the remembered one (`perfTier`), stepped down fast / up slowly from
measured frame times; `#perf=0..3` forces a tier; setting `lowFx` caps it at 1. What each tier drops: docs/ARCHITECTURE.md §9.

## 3D view (KOS.View3D, view3d/)
An optional first-person 3D view of the SAME sailing, behind the same mode instance. Design: `docs/superpowers/specs/2026-12-06-view3d-design.md`.
- **Where.** Every sea mode and every boat class with a model (modes spec `docs/superpowers/specs/2026-12-07-view3d-modes-design.md`: sail, race, school, dock, RIB missions, nav, soslag, halloween, rowschool), and since M12 **live races** (play and the big-screen watch role, see below). Never the screen-only modes (capsize, knots, quiz, rigging, shed).
  Needs http(s), the true-scale map (`KOS.World.variant === 'true'`), WebGL2, `KOS.Perf.level >= 1`, device memory above 2 GB, and Settings "3D view available" on.
  From `file://` the button is absent: the game is 2D only there.
- **Sail challenges and the school (M5).** Sail kinds `free`, `rings`, `cleanup`, `timetrial` (and the Julekalender presents) and every school lesson can run in 3D (family `sail` and `school`; the RIB never in the school). Rings, presents and trash are floating props that vanish with a pop when collected; time-trial marks and lines and the school's marks, guide lines and target rings are laid on the water; the school's heading sector and turn arrow show as a wedge and a gold marker on the compass ribbon. 3D only reads the mode: the simulation is identical with 3D off or on (checked by a trace test).
- **Phone layout (view-3d branch).** On a phone (`body.phone-ui`): the round 3D button and the portrait-menu toggle row are gone; the ⋯ menu has one segmented **Visning / View**: Ovenfra · Skrå · Auto · 3D (the first three are `settings.tilt` off / on / auto, 3D is `view3dBy[family]`; any flat choice ends 3D and is remembered). With 3D chosen a second row **Kamera / Camera** (Følg = chase · Cockpit · Fri = TV, only the cameras the run offers) replaces the on-screen camera chip; the chip is only a ~2 s notice on a phone (keys V and C still work). 3D is greyed out with a short DA/EN reason (`view3d.why.*`: no web, legacy map, no WebGL2, switched off, failed, too weak, not with this activity or boat). The desktop has no ⋯ menu, so it keeps its round 3D button, camera chip and minimap. No minimap in 3D on a phone. **Right rail** (the portrait two-thumb layout, 2D and 3D): HÆNG UD, SPI and the extra buttons (✓, SVÆRD, penalty turn) stand in one vertical column at the right edge above the sheet (`.kc-rail`, column-reverse, wraps to a second column on a very short phone; landscape keeps its own placement, the rail is `display: contents` there). Top bar: one slim row at the very top, smaller type, no icons but the wind dial, nothing shrinks or is cut. Chase camera in portrait (aspect under 0.95): 1.25x further back, 1.4x higher, tipped down 15 degrees, so the boat stands in the upper middle with water ahead (cockpit unchanged). Coach in 3D: opaque, under the compass ribbon, fades out after about 4.5 s. OSM credit: one 10 px line at the very bottom-left edge. Medium on a phone renders at pixel ratio 2 (`dprCapMobile`). Test: `node tools/test-view3d-phone.js`; shots: `node tools/view3d-phone-shots.js`.
- **Button.** A round "3D"/"2D" button (key `V`; item in the portrait menu; on a phone see above, only the desktop keeps the round button). The choice is remembered **per family** (`settings.view3dBy` = `{sail, race, school, dock, rib, rowschool, nav, soslag, halloween, live: boolean}`, camera per family in
  `settings.view3dCamBy`; both synced with the other settings, unknown keys and wrong types dropped on load). Absent `view3dBy` is seeded in memory from the legacy boolean
  `settings.view3d` for `sail` and `race` only (never written on read), and that boolean is still written for those two families so an older build keeps working; every other family
  starts in 2D until the player taps 3D there once. A remembered 3D run starts
  straight in 3D (the 2D scene is never drawn first; never in a live race, where 2D draws until 3D is running). Eligibility is a pure table per family and kind (spec section 10; `live` is the family of a live race). Toggling is allowed at any moment (countdown, start gun, marks, penalty turns, after the finish);
  nothing in the simulation depends on which view is up. Results, pause, rotate, restart and leaving work as in 2D; leaving or restarting disposes the view
  (one WebGL context at most, none after leaving).
- **Facade.** `KOS.View3D` (`js/ui/view3d.js`, always loaded, tiny): `available() eligible(host, activity, family) hasModel(id) offer(host, activity, family) wanted(family) set(on) attach(inst, host) detach() frame(alpha) resize() quality()
  cam() setCam(id) active`. `feed.suspend` makes `frame()` return false and shows 2D for now (`body[data-v3d]` = `on` | `suspended`). A mode draws with `if (!KOS.View3D || !KOS.View3D.frame(alpha)) scene.render(alpha)`, calls `attach` at the end of `create()`, `detach`
  first in `destroy()`, `resize` in `onResize()`, and exposes `inst.view3dFeed()` (read-only references: venue, wind, boats, me, course, marks, state, assist, clsId, t, hud).
- **Bundle.** `view3d/` (three.js r187 vendored and minified, scenery, boats, cameras, HUD, minimap) is NOT precached: it is imported on the first tap, cached by the
  service worker in its own `kos-view3d-*` cache and warmed once so 3D also works offline after the first open. No network call other than same-origin loads.
- **Live races (M12, render-only).** Family `live`, its own remembered choice (`view3dBy.live`, never seeded: a single-player 3D choice does not open 3D in an official race). **Play:** the round 3D button in the live race, cameras cockpit and chase only (no TV: a view of the fleet in your own race would be an advantage over 2D cockpit play); the room's class needs a model. **Watch** (the big screen): a round 3D chip bottom left (key `V`, portrait-menu item on phones), cameras TV (default) and chase only, the camera follows the leading boat (re-evaluated every 4 s, it moves on only when another boat leads by more than 6 s, the board's own gap estimate; it cuts to the new boat), the leader board stays, no own-boat ribbon, trim dial or next-mark arrow; the hidden anchor boat is never modelled and leaving 3D restores the fit camera (or the leader follow). 3D adds no network call, no protocol change and never touches `update()`, the clock, the sync or the rules: the remote boats are drawn with the same visual easing as in 2D, and the 3D bundle never blanks the screen (2D keeps drawing until it is up, first open and remembered open alike; a reload or reconnect mid race resumes in 3D). Same standings, finish times and `controls.rudder` trace with 3D on or off (`view3dmodes` part B, two live races on a local server).
- **Cameras.** cockpit (default), chase, TV; `C` or the camera chip cycles; look-drag on the background never steers. **HUD.** compass ribbon, trim indicator,
  next-mark arrow and beacon, no-go wedge, float texts; corner minimap (`M`).
- **Quality (Q1).** The 3D view has its own quality choice, Settings "3D-kvalitet / 3D quality": Auto (default) / Høj / Mellem / Lav. Auto runs a GPU probe on the first 3D open (about 50 frames of the real scene at high behind the Loading chip; a phone probes from med) and remembers `{preset, at}` in `view3dQ`; the result is used for 14 days, then (and when the player picks Auto) the probe runs again. A manual choice is used as-is. The 2D `KOS.Perf.level` no longer caps 3D on a desktop: only level 0 (no 3D) and `lowFx` (cap low). The FPS governor steps down on sustained slowness; a step-down is remembered only when it happens in two separate sessions (`view3dStep`), never over a manual choice; below 24 fps at low it returns to 2D (remembered as off). The camera chip shows the quality in use. `#v3dq=high|med|low` forces a preset (tests, screenshots). high = Water.js reflection (1024 px mirror), sky environment light, sun shadow box, MSAA; med = the same reflection water at 256 px, lower dpr, no shadows; low = flat shader water.
- **Failure.** Any load, WebGL or draw failure closes 3D, returns to 2D for the rest of the session and is never persisted; a lost WebGL context keeps 3D as the
  active view and rebuilds on restore (a second loss returns to 2D).
- **Data and credits.** Scenery is generated from `KOS.World` plus the baked OSM layer `view3d/data/scenery-true.json` (ODbL, (c) OpenStreetMap contributors; the credit
  line is on screen whenever it is drawn and on the Credits screen). Until the ODbL question is settled this branch and that file stay off `main`.
- **Waves (sea state, R3-R5).** The 3D water draws the bound `KOS.Sea`: a ten-component wave sum (8 wind sea + 2 swell), the same arithmetic in the shader (`view3d/waves.js` `seaGLSL`) and in JS (`Waves.height`), so boats ride exactly the surface that is drawn. Fetch and swell exposure vary over the harbour through two lattice textures (40 m cells); the visual sea eases towards the sea's truth (4 s up, 8 s down). Whitecaps (foam) are static-density, modulated by wave height at wave speed, gated by wind (starts about 11 kn, never inside a sheltered harbour), per quality preset, halved under reduced motion; bow spray follows the sea's white. The 2D water and the ambient audio read the same sea. A mode that binds no sea (rowschool) gets a visual-only sea from the 3D view.
- **Boat motion.** Each hull rides a nine-sample plane of the wave surface (pitch, roll, heave) with a class time constant and a mass gain (heavy boats ride smoother); `heaveAcc` and slams feed spray and the crews. The planar reflection (high / med) shows the same layers as the camera, so the player's own body is mirrored too.
- **Speed effect (the same in 2D and 3D).** `KOS.Physics` stepSail / stepMotor multiply thrust by `KOS.Sea.effect`: a loss heading into waves (up to 20 % for small boats at the cap, scaled by Hs and boat size), a small surf gain running with them (at most 6 % above polar), `boat.seaF` / `boat.seaHs` expose it. The factor is gentle by design: in the Sound it slows an upwind boat about 3-8 %. `#sea=0` restores the old numbers exactly (the goldens are captured with it).
- **Sailors (R7-R8).** Boats are crewed by friendly low-poly skinned figures built in code (loft body, one draw call, palette materials, IK to the tiller, sheets, wheel and throttle; no downloaded model or texture). The player's figure takes its look from the profile (age group and avatar: skin, hair, jacket) and the profile is read locally and never sent; every other crew is a seeded pick from the sail number, class and index (same on every device). Poses: hike, crossing and tack, trapeze (29er), rail sitting, bow hoist, floating crew (hboat, J/70), RIB stand / sit / drive, Optimist body, helmsman on motor and fish vessels. Wave coupling: chest and head counter-rotate, knees follow `heaveAcc`, a slam drops the shoulders (halved under reduced motion). LOD by distance and preset (low draws only the player and the nearest boats' own low models); crew triangles stay under 45 000 (high) / 20 000 (med) in an 11-boat fleet. In the cockpit camera the body is on layer 1 and only small hands show.
- **Tests.** `node tools/run-tests.js view3d view3dbake racecourse` (data layer in node, then headless Chrome end to end: lazy load, scenery shots, boats and marks,
  cameras, controls identical in 2D and 3D, HUD and minimap, every race state, offline reopen).

## Progression

- Stars 0–3 per activity. XP = stars × 100 + bonuses. Badges ("mærker") for milestones (first race win, 10 tacks,
  first capsize recovery, all knots, perfect docking, rules master, navigator...).
- **Sejlerpas** (sailing passport): boats unlock by total stars: opti 0, tera 6, feva 15, zest 0, ilca 40,
  29er 55, hboat 70, j70 90, rib 20. (user 2026-10-15: the RS Zest is open from the start, 0 stars, as the boat you sail with a parent; the ladder order is otherwise unchanged. Zest school lessons still follow their own lesson chain.) `settings.unlockAll` (coach/parent switch) unlocks everything.
  Tapping a boat opens its **Bådkort** (screen `boatcard`, `js/ui/boatcard.js` + `js/core/boatfacts.js`): big picture, fact box, 3-5 sourced fun facts,
  "I KØS" lines (only from Club facts), a speed half-circle from the polar (6/12/18 kn wind in the wind unit setting), and the next boat on the ladder.
  Locked boats show a silhouette, the name, 1-2 teaser facts and the star need only. RIB: top speed instead of a chart.
- Within an area, activities unlock by `unlock` rules; the first activity of each area is always open.
- Assist levels: **Let** (easy: auto-trim, no capsize, ghost hints, generous scoring; daggerboard and jib automatic),
  **Normal** (+ Sværd button and Fok slider, jib on AUTO), **Pro** (manual trim incl. the jib, capsize, penalty turns,
  stricter stars). Default `easy` for new profiles; the profile asks age range.

## Content plan (each mode registers its own activities)

- `school` — Sejlerskole: steering & stopping, points of sail (halvvind, kryds, slør, læns), tacking, gybing,
  getting out of irons, hiking in gusts, man-overboard pick-up, "sail the figure-8", per boat lessons.
- `bay` — Free sail in Svanemøllebugten with collectibles (rings, gulls, floating bottles of trash to clean up),
  any unlocked boat, time trials around the bay.
  **Hård vind / Strong wind** (`sail.heavy.<boat>`, one card next to free sailing, same boat picker and goals): free sailing
  in 10–14 m/s (base 22.5 kn ≈ 11.6 m/s, `gust` 0.45, shifts 0.35) with gusts that show as dark patches. Unlocks at 30 stars
  (and the boat's own Sejlerpas stars; `unlockAll` opens all); the RIB is not offered. Goals: distance, 2 tacks, and 60 s
  without capsizing (dinghies) or 2 gybes (keelboats). The trainer intro gives heavy-weather tips (ease the sheet in gusts,
  bear away, hike hard, stay with the boat if you capsize). Capsizing only happens in Normal/Pro, as everywhere.
- `race` — Kapsejlads: proper start sequence (5-4-1-0 with flags & horns: P flag, class flag), windward-leeward and
  triangle courses, AI fleets of the same class, gusts and shifts, mark rounding, penalty turns (720 / 360), protests
  shown as replays, championship series per boat class ("Klubmesterskab", "DM", "Optimist Holland Cup"-style fun names).
- `rules` — Vigeregler: interactive scenarios ("who must give way?" then sail it out), port/starboard, windward/leeward,
  overtaking, tacking, mark-room, power vs sail, ferries and big ships (stay out of the channel).
- `nav` — Navigation: IALA A lateral and cardinal marks, follow the channel out of Svanemøllehavnen, light characters
  at night ("Fl W 3s"), swim zones (yellow marks — stay out!), chart reading, compass course legs, depth (don't ground).
- `pier` — Docking / undocking at the club pier under sail and with the RIB, in different wind directions: approach on
  a close reach, luff up to stop, line handling timing, points for gentle touch and position.
- `rib` — RIB missions: tow a line of Optimists home, rescue a capsized dinghy, lay out race marks at GPS spots,
  follow the fleet as coach, "keep the wake low near the jetties" speed limits.
- `club` — Clubhouse mini-games: **rigging/unrigging** each class the KØS way (see "Club facts ... rigging" below):
  drag each part onto its glowing spot (or tap + "Sæt på", or hold a card and drag in any direction, or the keyboard); a
  ghost-finger demo shows the drag at the start (static hint with reduced motion). A kid sailor stands next to the boat
  (dinghies: holding the trolley handle; keelboats: on the pontoon). Rigging starts with the **life jacket gate**, then dinghies: land jobs → the
  launch (the kid backs the boat down the slipway stern first and hops in) → in-water jobs with the boat afloat at the foot
  of the slipway → the boat turns and sails off. Keelboats: pontoon jobs → step aboard, leave. At the gate the tray shows one
  "Redningsvest" card with its target on the kid (Træner: "Først af alt: redningsvesten på – før du går ned til broen
  eller bådene. Det er regel nummer ét!"); the player drags it on (or tap + "Tag den på" / Enter) and only then the jobs
  open up. It is not a job (not in "Opgaver x/y", never a mistake); the finger demo shows it if the player has not
  dragged anything yet. Where the boom is its own job (Tera, Zest, ILCA, Feva) the sail's foot hangs loose until it is on.
  Unrigging is the exact reverse (in-water jobs, the boat pulled up the slipway, land jobs, rinse, roll the sail; the life
  jacket comes off at the very end). Exceptions: Tera / Zest roll the sail round the mast and carry it to the shed; the
  Optimist's sail is never rolled: its rig (mast, sail and boom) is lifted out and carried to the shed as it is ("Bær
  riggen i skuret"), and its unrigging decoy is "Rul sejlet" instead of "Fold sejlet". **knots** (trace the rope: pælestik/bowline,
  ottetalsknob/figure-8, råbåndsknob/reef knot, dobbelt halvstik/clove hitch, klampe/cleat), **capsize recovery**
  (timing mini-game on the centreboard), **quiz** (rules, parts of the boat, weather, safety, knots).
  **shed** ("Ryd op i skuret", Træner Peter): the inside of the club's shed with labelled places (Redningsveste, Våddragter,
  Sejl, Master (Tera / Zest masts with the sail rolled round them), Bomme, Ror og sværd, Tovværk, a crate for Sjækler og
  blokke, Glemt-kassen, Skrald). A kid in the doorway tosses gear onto the floor at a rising pace; the player drags each thing
  to its place (or taps it, then the place; or ←/→ + Enter twice). Wrong place = it bounces back, a mistake and penalty
  seconds; a tangled rope is coiled with two taps first. The mess meter (HUD "Rod") counts things on the floor: at 75 % or when
  one thing has lain too long Peter pops in and yells (`mood: 'yell'`, a whistle, the shed shakes; a "Skæld ud" each), and
  more than the limit = fail. Stars by mistakes and scoldings. Activities `shed.tidy` (14 things), `shed.rush` (22, masts,
  booms and tangled ropes), `shed.regatta` (30, starts messy, the whole team comes in at once now and then). It reuses
  `KOS.RigKit` (rigging.js: the ghost-finger demo and the kid) and rigging's float/sparkle CSS.

## Seasonal events (KOS.Season, js/ui/season.js)

`KOS.Season.active(id[, date])` checks a local-time calendar window (inclusive days) in `KOS.Season.WINDOWS`:
`halloween` 2026-10-24 .. 2026-11-09 (the level `halloween.hunt` + its hub promo pin) and `halloween-deco` 2026-10-24 ..
2026-10-31 (all decorative art; gone from 1 Nov 00:00). Override per group: `#halloween=1` / `#halloween=0` force both on / off,
`#halloween=auto` clears it (stored in `localStorage['kos.season.halloween']`, like God mode); tests use `KOS.Season.force` /
`KOS.Season.now`. `KOS.Season.mark()` (at load and on every `App.show`) sets `<html class="season-<id>">`; css/halloween.css
hangs everything off those classes (painted `assets/bg/*-halloween.jpg` backgrounds, title tint and bats, cobwebs). The hub adds
static map props in the deco window (no animation on the panned map: Android flashing) and, in the level window, a pumpkin place
pin "Græskarjagt i mørket / Kun til 9. nov." at world (-25, -355) (also in "Alle steder"), plus a one-time toast
(`kos.hw2026Toast`). Orange race marks get a floating jack-o'-lantern (flat view, deco window).
**Halloween level** (`js/modes/halloween.js`, area `event` = not a hub area, no unlock, excluded from "Næste udfordring"): night
sailing in the bay in an Optimist (9 kn SW, steady), 10 glowing pumpkins on a ring across the wind, 3 slow ghost boats on fixed
loops (+10 s per touch, purple "BUUH!" flash), lantern circle and fog drawn like nav.js drawNight; ends when all are collected or
after 6 min. Stars: all pumpkins = 3 (time incl. penalties <= 330/300/260 s Let/Normal/Pro and <= 2 ghosts) else 2; >= 85 % = 2
(<= 1 ghost) or 1; >= 30 % = 1; less = 0. Tests: `node tools/test-core.js season`. Removing it later: delete those files, the
windows, the `season-*` CSS and the index.html/sw.js entries.

## Analytics (Matomo)

`js/ui/track.js` (`KOS.Track`) loads Matomo (matomo.bering.codeart.dk, site 13) on the first real event: cookieless, honours Do-Not-Track, never sends
names or other personal data. It is a no-op on localhost/127.x, `file:`, headless/automated browsers (`navigator.webdriver`, HeadlessChrome) and in God
mode, so tests never touch the network. `sw.js` ignores cross-origin requests, so matomo.js/php are never cached. Everything is try/catch: blocked
or offline changes nothing. Screen changes are virtual page views on real-looking paths (Matomo drops `#...`): `/kort`, `/profil`, `/sejlerpas`,
`/indstillinger`, `/om-spillet`, `/start`, one per area (`/sejlerskolen`, `/klubhuset`, `/fri-sejlads`, `/kapsejlads`, `/vigeregler`, `/navigation`,
`/havnemanoevrer`, `/rib-missioner`), activities as `/<area>/<activity id>` and `/<area>/<activity id>/resultat`; titles are fixed Danish
(`KØS SEJL / Sejlerskolen / Styr og stop`), with `setReferrerUrl` to the previous screen. No cookies: `disableCookies` is set before any hit. Events (category / action / name [value]):
Activity start|finish|time (s), Boat sailed|chosen, Settings lang|sound|music|assist|controls|reducedMotion|tilt|unlockAll, View overview|zoom|tilt,
Install offered|accepted|dismissed, Onboarding profile-created|start-first-lesson, Controls board|jib <activity id> (first use per
activity, from the `controls:use` bus event that KOS.SailAids emits). Game code hooks the `KOS.Events` bus (`screen`, `play:start`,
`play:finish`, `settings`) plus a few direct `KOS.Track.event` calls in app.js.
Matomo User ID = a random per-device player id (`P-` + 6 chars, localStorage `kos.pid`, never derived from the name). Custom dimensions
(ids in `DIM` in track.js, must match the ones created in Matomo): visit scope 1 age band, 2 boat; action scope 3 activities completed,
4 total stars, 5 player level. They are set before every page view and event.

## Testing

- `node tools/test-core.js` — Node tests for core (physics sanity per class: speeds by point of sail, irons, tacking,
  capsize rules, determinism; rules scenarios; world helpers; AI finishes a course).
- `node tools/smoke.js` — headless Chrome: boot, visit every screen, start every activity for a few seconds with
  simulated input, fail on any console error / uncaught exception; screenshots at phone/tablet/desktop sizes into
  `docs/screenshots/` (gitignored `shot*.png` are scratch).
- `node tools/gen-precache.js --check` must pass before finishing.
- `node tools/run-tests.js world worldbake hubimg` — node only: world structure and anchors for both variants, the
  no-literals lint and the placement sweep against `tools/world-sweep-baseline.json`; `bake-world.js --check` (the generated
  true variant equals a fresh bake); `render-hub.js --check` (hub image hash: a literal-to-anchor slip that moves a pixel
  changes it).
- `node tools/test-back.js` — headless Chrome: the back button (KOS.Nav) through screens, dialogs, the place list and a run's pause card.
- Mode builders: read `docs/MODE-AUTHORING.md` (skeleton, wiring, testing). Helpers: `node tools/playshot.js <id> [WxH]
  [ms] [keys]` (one headless screenshot), `node tools/autoplay.js <id> [boat] [assist]` (fast-forward a level to its result
  using the mode's optional `setAutopilot`/`skipIntro` test hooks), `node tools/smoke.js --only=<mode>`.

## Wishlist (from the club, 2026-10-06 — not built yet)

- **Docking: box berths ("bås").** Box-berth docking between mooring poles, bow or stern to the pier. Takes the wind
  into account: catch the windward pole, line on, then go forward. Plus leaving a box berth.
- **RIB drive-on docks.** The club's RIBs park on drive-on floating docks: line up straight, keep enough throttle to
  slide up onto the dock, cut the engine at the right moment. Too slow = slides back; too fast/crooked = bump/scrape.
- **Man-overboard (MOB) drills** for the RIB, J70 and H-boat (the dinghy MOB lesson already exists in `school`):
  shout + point + throw the lifebuoy (timing), keep eyes on the person, return manoeuvre (RIB: wide turn, approach
  upwind/into the current, engine in neutral near the person; keelboats: quick-stop / figure-8, approach on a close
  reach and stop to windward of the person), pick-up alongside. Score by time, distance kept, and safe approach.
- **Physics tuning (club feedback 2026-10-06):**
  - *H-boat shoots head to wind.* In reality it carries way for several boat lengths when luffing up. Free sail already
    does this; the docking mode's extra "luff brake" on Let/Normal (dock.js ~line 681) stops it far too fast. Keep that
    brake for dinghies, make it very light for keelboats, and adjust the docking tips. Confirm with the user which
    activity they saw it in.
  - *J70 is a speed monster.* It should plane easily with the gennaker and reach 15–20 kn downwind. Measured now
    (best angle, kite up): 10.5 kn @12 kn TWS, 12.7 @16, 14.9 @20, 17.4 @25. Target roughly 11–12 (planing) @12,
    15–16 @16, 17–18 @20, 19–20 @25 (maxKn 19–20).
- **Sail controls (agreed with the user 2026-10-06):** the jib stays automatic, following the main sheet. Gennaker/spinnaker
  hoist and drop stay manual (SPI button / E). On the Let level, add a coach prompt for when to hoist and drop
  ("Sæt gennakeren!" / "Tag den ned!"), plus a warning when it is about to collapse. A separate gennaker sheet for Pro
  only if the older racers ask for it.
- **J70 tuning (agreed):** keep the current top speeds (already above ORC; see docs/reference/polars.md), make it plane
  more easily in 12–16 kn, add surfing bursts in gusts, and add strong-wind J70 races. H-boat: raise the strong-wind
  downwind cap to the ORC 8–10 kn and trim its upwind speed to about 5.0 kn in 10 kn.
- **Capsizing on advanced levels (user 2026-10-06):** today dinghies capsize only on Normal/Pro assist and auto-right
  after `recoverTime` (3–6 s, x1.5 Pro); new players start on Let and never capsize. Plan: activity flag
  `params.capsize: true` on strong-wind lessons/races (ILCA, 29er, Feva, later championship races) enables capsizing
  even on Let, shown as a "Kæntringsrisiko!" badge on the card; beginner levels stay capsize-free. When capsized at
  sea, run a short inline version of the clubhouse capsize mini-game (free the sheet → climb on the daggerboard with a
  timing meter → bail) instead of the timer: good timing = back sailing sooner; 29er can turtle in very strong wind.
  Add Tera and Zest to the capsize mini-game, and a sailing-school lesson "stay upright in gusts / get back up".
- **Heavy weather + reefing (user 2026-10-06):** today the windiest activities are ~13 kn (most 7–10) and no boat can
  reduce sail. Plan: a late-unlocked "Hårdt vejr" chapter at 16–25 kn with strong gusts, bigger waves/spray, a
  "Kuling-varsel" card, capsizing on even at Let. Teach depowering (hike, ease in gusts, feather), safe gybes / the
  "chicken gybe" (tack round instead), and when to reef or head home. Sail area: **Reb** button for H-boat (slab reef in
  the main, optional smaller jib; must luff up and slow down, takes seconds with crew animation) and Zest (KØS Zests
  reef by rotating the mast twice so the sail rolls around it: a two-step "Rul masten" action, about 25 % less sail); ILCA chooses rig on land (ILCA 4/6/7 = smaller sail for lighter sailors / strong wind);
  J70: gennaker stays down; Optimist: no reef → go home early or call the coach RIB. Physics: less sail = less power
  and heel, slower in light wind, so reefing too early or too late both cost.
- **Hiking everywhere + crew commands (user 2026-10-06):** the HIKE button is hidden on Let (free sail/race/nav), for
  keelboats always, in dock and rowschool, and in most school lessons. Plan: show it for every dinghy and keelboat in
  all sea modes; on Let auto-hike stays but pressing adds a bonus; keelboats "Ud på kanten!" (BUILT for J70+H-boat on Normal/Pro in sail/race/nav: rail weight, small heel
  reduction), 29er "Trapez ud!". Advanced levels add crew commands, unlocked along the boat ladder with a coach
  intro the first time: "Klar til at vende?" → "Ro fra!" (2-person boats: good timing = smoother tack), "Klar til at
  bomme?" → "Bom!" (+ chicken gybe in strong wind), "Sæt gennaker!" / "Tag den ned!", "Træk kickeren!" / "Cunningham!"
  (depower: ILCA, 29er, J70), "Reb!" (H-boat, Zest if confirmed), "Mand over bord!" (keelboats, RIB). Beginners only see
  steer, sheet and hike.
- **J70 crew & trimming (user 2026-10-06: "J70 has multiple trimming options and commands"):** player = helm,
  commanding a crew of three; commands as quick buttons, crew sprites act them out, timing rewarded.
  Main: mainsheet + traveller (power/pointing), kicker + cunningham (depower). Jib: sheet + lead in/out (pointing).
  Gennaker/bow: "Bovspryd ud!", "Hejs!", sheet trim (ease until the luff curls), "Skift!" in gybes, "Tag ned!".
  Crew weight: rail upwind, forward in light air, aft when planing. Let = crew auto-trims, player gives big calls;
  Pro = player trims one sail or rotates positions. Lighter version for H-boat (main, jib, spinnaker, rail);
  two-person version for Feva/29er. ASK the club which J70 commands/controls and Danish words they use before building.
- **Club facts (user 2026-10-07):** KØS J70s are kept rigged (rudder + halyards on) and lie **inside Svanemøllehavnen,
  south of the clubhouse**, not at the club pier: J70 docking/undocking and race departures should start there
  (world venue 'harbor'). H-boats: red topsides with "KØS Sejlsport", white deck, rudder/tiller/halyards kept on.
- **Club facts (user 2026-10-08, rigging - the club's answers, authoritative):**
  - The life jacket is not a rigging job, but the player puts it on the sailor at the gate as the very FIRST thing,
    before going anywhere near the pontoon or the boats (user 2026-10-11: always first at KØS; the jobs are locked until
    it is on); it comes off automatically at the very end of unrigging.
  - Tera / Zest: the boom is not stored with the mast and sail - it is fitted after the mast is stepped (gooseneck +
    clew/outhaul); unrigging takes it off before the sail is rolled round the mast.
  - Dinghies: rudder and daggerboard are put IN the boat on land ("Læg ror og sværd i båden") and only fitted / lowered
    afloat; the boat is pushed in stern first. Unrigging = reverse, except RS Tera and RS Zest: the sail is rolled round
    the mast and the whole mast with sail goes to the shed (their last job).
  - Optimist: land: mast with sail and boom (one part) → sprit + sprit halyard → mast lock → kicker ("bomnedhal"), rudder +
    board in the boat. Water: clip the mainsheet to the boom, lower the board, fit the rudder. Mainsheet rope, painter
    and bailer live in the boat (not jobs). No paddle at all in the game's Opti (user 2026-10-08); the Opti decoy part
    is a gennaker.
  - Optimist (club trainer, GitHub issue #29, 2026-10): the mainsheet is NOT at the aft end of the boom (as on Tera, Feva
    and ILCA) but fastened to the middle of the boom, in front of the sailor, and led down to a block on the floor. The
    sail is never rolled: it stays tied on the mast, and the mast with the sail (and boom) is carried out of and into the
    shed as one unit. Unrigging: everything off in reverse, rinse, then lift the rig out and carry it to the shed.
  - RS Tera: mast and sail are one component (stepped together) → boom → outhaul, kicker, painter, rudder + board in the
    boat. Water: mainsheet, board, rudder.
  - RS Feva: mast, shrouds and bowsprit stay up all season; NO forestay, NO gennaker sock. Land: hoist the main (locked at
    the top) and the jib (tack tied down), cunningham, boom, kicker, mainsheet, jib sheets, gennaker (tied to the bowsprit,
    halyard, downhaul, sheets). Water: board, rudder.
  - RS Zest: has a jib, tied to the mast before the mast (one component with the sail) is raised; no shrouds/forestay
    jobs. Land: jib on mast → raise the mast → boom → kicker, outhaul. Water: mainsheet, rudder, kick-up board.
  - ILCA: join the two mast sections → pull the sail's sleeve over the mast → step mast with sail (order fixed) → boom →
    outhaul, kicker, cunningham → mainsheet. Water: board, rudder.
  - 29er: wings, mast, shrouds, forestay, trapeze, boom and bowsprit are part of the boat. Land: hoist the main → jib →
    sheets → gennaker. Water: daggerboard and rudder.
  - H-boat: the full rig stays on all season; pontoon jobs: cover off, jib sheets + main, jib, cast off, fenders in
    (confirmed, no outboard / boat hook / bilge job).
  - J/70: rudder, tiller, halyards and bowsprit stay on; the jib lives furled on the forestay inside a sock. Jobs: cover
    off, sock off the jib ("Tag strømpen af fokken"), jib sheets, hoist the main, unfurl the jib ("Rul fokken ud"),
    gennaker ready, cast off, fenders in; unrigging furls the jib and puts the sock back on. Confirmed (club 2026-10-08): the main is hoisted at the pontoon,
    and there is a gennaker besides the furled headsail.
  - RS Tera / RS Zest: the mast with its sail rolled round it lives in the club's shed (skuret) between sessions.
- **Club facts (fleet sheet, source: KØS Sejlsport, "Vores jolleflåde" (club handout, 2026-10); only the data is transcribed, the handout has photos of club sailors and is NOT in the repo):**
  - Intro: in sailing it is mainly the sailors' weight that decides which dinghy is optimal. The windows are guidance, not exact.
    In strong wind a smaller sail is better, in light wind a larger one. Club dinghies: Optimist, RS Tera (Sport & Pro), ILCA (4 & 6),
    RS Feva, 29er; plus the RS Zest as an introduction boat. The club does NOT sail ILCA 7.
  - Weight windows, kg per sailor. Kerne (core) = optimal competitive weight. Udvidet zone (extended) = most sailors are inside it,
    technique still dominates. Randzone (edge) = ±2.5 kg outside the extended zone: works, costs a little speed, especially with
    poor ergonomics. Bar ends read off the chart to the nearest kg:
    | Boat | Sail m² | Core | Extended | Edge |
    |---|---|---|---|---|
    | Optimist | 3.3 | 38–48 | 30–50 | to 52.5 |
    | RS Tera Sport | 3.7 | 38–45 | 34–50 | 31.5–52.5 |
    | RS Tera Pro | 4.8 | 45–55 | 40–60 | 37.5–62.5 |
    | ILCA 4 | 4.7 | 50–57 | 45–60 | 42.5–62.5 |
    | ILCA 6 | 5.76 | 62–72 | 58–75 | 55.5–77.5 |
    | RS Feva (two-person, kg per sailor, crew total 85–110 kg) | 6.4 | 45–52 | 43–55 | 40.5–57.5 |
    | 29er (two-person, trapeze, kg per sailor, crew total 110–135 kg) | 10.8 | 58–64 | 55–68 | 52.5–70.5 |
  - PROGRESSION: sailing a new type of dinghy can be fun, but it is not a sign that sailing skills are developing. Sailing the SAME
    dinghy better/faster across a wide range of conditions is progression. It is better to choose a dinghy that 3–4 others sail on the
    water, so you can sail against and learn from them, than to be the only one in a class.
  - Introduction boats (aim: introduce sailing and dinghies in safe conditions and a wider weather window until the sailor is
    confident): RS Zest = stable beginner boat, with or without jib, room for an instructor/adult plus two kids. Optimist: half sail
    or mast raiser = less power on a familiar hull. RS Tera: a storm sail keeps the boat manageable above-normal wind. RS Feva: always
    sailed by two; a storm sail makes the first trips manageable.
  - (user 2026-10-15) The Optimist is still THE boat for the youngest and the club's main intro boat. The RS Zest is used in the classes for
    micro-sailors ("mikrosejlere"), where the youngest kids sail together with a parent; great for that. The Zest is not a step after the
    Feva (the unlock ladder is a separate decision, unchanged).
  - Boat card (Bådkort) shows these: weight chart (never asks for a player's weight), club rig areas (ILCA 4.7 / 5.76, Tera Sport 3.7 /
    Pro 4.8, Feva 6.4 and 29er 10.8 are the club's figures), and a "Næste trin" chosen by weight window plus the progression line. Game
    physics (`boats.js` sailArea) is unchanged.
- **Club boat photos (user 2026-10-07, described, not on disk).** What the real KØS boats look like:
  - **29er:** white hull, clear/white mylar main + jib with **red-orange leech tape and batten pockets**, red "29er"
    logo at the head, sail number **DEN 63**; **purple asymmetric spinnaker** (game today: pink/navy/white). Crew of two
    in dark wetsuits, trapezing. Backdrop: grey overcast Øresund, red-brick power station with three tall thin white
    chimneys on the shore.
  - **RS Feva:** white hull with a **red-white-blue band at the transom** (boat name "STORM" on the side); grey mylar
    main and white jib with **lime-yellow panels**, pink "RS Feva" logo; **yellow gennaker** (game today: red/yellow/white).
    Two kids, blue life jackets.
  - **ILCA:** white hulls and sails, **red "ILCA" logo**, red sail numbers (e.g. 221362, 219042 DEN), **blue patch at
    the clew/tack**. Launched from a grey wooden floating pontoon; rock breakwater and white apartment blocks behind.
    Sailors in blue wetsuits, one green helmet.
  - **Optimist:** white hull, white sail with **blue** Optimist logo and blue sail number (DEN 8445); sailor in a
    blue life jacket. Nordhavn towers on the horizon, deep-blue choppy water, big cumulus.
  - **J70:** white hull with **bow number "48"** and name **"Julia"** at the stern quarter; main with a **red head
    panel with a big white X** and the J/70 logo; white jib with grey stripes; 4–5 kids in life jackets in the cockpit.
    Backdrop: white Nordhavn apartment blocks and a red tower crane.
  - **H-boat (photo 2):** red topsides with white "KØS Sejlsport", white deck and cabin top, cream sails, red "H"
    logo and navy **DEN 123** on the main, Danish flag on the stern; 3 kids in life jackets.
  - **RIBs (photo 2):** orange tubes with a **dark grey non-slip top** and black rubbing strake, black "KØS" box on the
    bow, orange console with a black front panel, wheel, stainless rail, black outboard; they carry **yellow
    inflatable sausage marks**. Moored at a grey concrete floating pontoon in front of a rock breakwater
    (Nordhavn towers behind). Visiting coach RIBs are grey with a race number board ("COACH RIB 20").
