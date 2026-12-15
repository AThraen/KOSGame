
**Live races (M12).** `race.js` is also the worked example of a mode that is **render-only** in 3D during a shared race (family `live`, `offer(host, activity, LIVE ? 'live' : 'race')`). The rules: (1) `update()` and everything live (sync, clock, rules, `applyRemotes`, `sendFin`) is untouched; only `render()`, the feed, eligibility and `view3dReturn2D` know about 3D. (2) `render(alpha)` applies the remote visual easing (`drawDx/drawDy`) around **both** drawers: `applyDraw(+); try { if (!(View3D && View3D.frame(alpha))) scene.render(alpha) } finally { applyDraw(-) }`. (3) Cameras: the feed's `cam.allow` filters the C key and the chip and `V.setCam` refuses a camera that is not allowed; live play is `['cockpit','chase']` (no TV, fairness), the watch role `['tv','chase']` with `default: 'tv'` and `cam.focus` (a getter: the leader, re-evaluated every 4 s, hysteresis 6 s; `cameras.js` cuts instead of flying when the followed boat changes). (4) The watch role has no `.kc` controls (`NOCTRL`): its 3D button is the round `v3d-chip-btn is-watch` chip, key `V` finds it in the play layer; `me` stays a hidden anchor (`me.hidden`), which `view3d/index.js` never models or prunes, `hud.js` and `minimap.js` draw no own-boat widgets for, and whose `hud.nextMark()` / `laylines()` return null. (5) `view3dReturn2D()`: watch restores `fitCourse()` (or `watchZoom()` plus the follow target when the follow toggle is on) because `scene.follow(inst.boat)` would target the hidden anchor; play follows `me`; both end with `onResize()` and `scene.render(0)`. (6) The facade never uses the boot-blank path when `host.live` is set: 2D draws until `V.active`, so a slow bundle cannot blank a race at the start gun. The 3D-on and 3D-off races must agree on standings, finish times and the `controls.rudder` trace (`tools/test-view3d-modes.js` part B, `V3D_ONLY_M12=1` runs only that block).
# Building a mode for KØS SEJL

A short, practical guide for mode builders. `SPEC.md` is the contract; this file shows how to use it.
**`js/modes/sail.js` is the reference implementation: copy its shape.** Read it once top to bottom before you start.
It is about 800 lines and covers every piece below.

## 0. What you own

| File | What goes in it |
|---|---|
| `js/modes/<mode>.js` | strings, activities and the mode (one file, already linked in `index.html`) |
| `css/modes/<mode>.css` | styles for your DOM overlays, all prefixed `.<mode>-` (already linked) |

Don't edit anyone else's files. If you find a real bug in a shared module, make the smallest possible edit and
report it. Don't add `<script>` tags, don't load files with fetch (the game must run from `file://`), and don't use
ES modules or libraries.

## 1. File skeleton (sea mode)

```js
// KØS SEJL — js/modes/race.js
(function (root) {
  const KOS = (root.KOS = root.KOS || {});
  const U = KOS.U;
  const t = (k, v) => KOS.t(k, v);

  // ---- 1. strings: Danish first, then English, under your own namespace
  KOS.I18n.add('da', { race: { intro: 'Klar til start! Kom over linjen lige når hornet lyder.', fx: { mark: 'Mærke rundet!' } } });
  KOS.I18n.add('en', { race: { intro: 'Ready to start! Cross the line just as the horn goes.', fx: { mark: 'Mark rounded!' } } });

  // ---- 2. activities (what the area screen lists)
  KOS.Activities.add([
    { id: 'race.club1', mode: 'race', area: 'race', order: 10, boat: 'opti', icon: 'trophy', minutes: 5, difficulty: 2,
      unlock: null,                                   // first in the area is always open
      title: { da: 'Klubmesterskab · Optimist', en: 'Club championship · Optimist' },
      desc: { da: 'Tre både, en kryds-læns-bane.', en: 'Three boats, a windward-leeward course.' },
      params: { windDeg: 225, windKn: 9, gust: 0.4, shift: 0.3, seed: 7, fleet: 5 } },
  ]);

  // ---- 3. the mode
  KOS.Modes.register('race', { kind: 'sea', create(host, activity) { return createRace(host, activity); } });

  function createRace(host, activity) {
    const P = Object.assign({ windDeg: 225, windKn: 9, gust: 0.4, shift: 0.3, seed: 1 }, activity.params);
    const venue = KOS.World.get('sound');
    const spawn = venue.spawn;
    const wind = KOS.Wind.create({ dir: U.rad(P.windDeg), speed: P.windKn, gust: P.gust, shift: P.shift, seed: P.seed,
      bounds: { x0: spawn.x - 300, y0: spawn.y - 300, x1: spawn.x + 300, y1: spawn.y + 300 } });
    const env = { wind, venue, assist: host.assist, t: 0 };
    const boat = KOS.Physics.createBoat(host.boat, { x: spawn.x, y: spawn.y, heading: spawn.heading, isPlayer: true,
      sailNo: 'DEN ' + ((host.profile && host.profile.sailNo) || 1), name: (host.profile && host.profile.name) || '' });
    let controls = KOS.Physics.controls();
    controls.autoTrim = host.assist !== 'pro';

    const scene = new KOS.SailScene(host.canvas, { venue, wind, boats: [boat], follow: boat, marks: [], lines: [] });
    const ctrl = KOS.Input.attach(host.layer, { layout: 'sail', spinnaker: boat.cls.hasSpinnaker !== 'none',
      hike: !boat.cls.keel && host.assist !== 'easy', autoTrim: controls.autoTrim, pauseButton: false });
    const hud = KOS.UI.hud(host.layer, ['wind', 'speed', 'timer']);
    const S = { phase: 'intro', time: 0, hudT: 0 };
    const onTack = e => { if (e.boat === boat) KOS.Audio.play('tack'); };
    KOS.Events.on('boat:tack', onTack);
    let cd = null;

    return {
      start() {
        KOS.UI.coach(t('race.intro'), { ms: 6000 });
        cd = KOS.UI.countdown(host.layer, 3, () => { cd = null; S.phase = 'go'; KOS.Audio.play('horn'); });
      },
      update(dt) {                                    // fixed KOS.DT steps; simulation time only
        env.t += dt; wind.update(dt);
        controls = KOS.Input.toControls(ctrl.state, boat, controls, dt);
        KOS.Physics.step(boat, controls, env, dt);
        KOS.Physics.collide([boat], venue);
        if (controls.autoTrim) ctrl.setSheet(boat.sheet);
        if (S.phase === 'go') S.time += dt;
        if ((S.hudT -= dt) <= 0) { S.hudT = 0.1;     // HUD at 10 Hz, not 60
          hud.update({ wind: { dir: boat.windDir, speed: boat.tws }, speed: U.kn(Math.abs(boat.speed)), timer: S.time * 1000 }); }
        if (S.phase === 'go' && S.time > 60) { S.phase = 'done';
          host.finish({ stars: 2, score: 1000, timeMs: S.time * 1000, success: true, stats: { tacks: boat.tacks } }); }
      },
      render(alpha) { scene.render(alpha); },          // once per animation frame
      destroy() {                                     // remove EVERYTHING you added
        KOS.Events.off('boat:tack', onTack);
        if (cd) cd.cancel();
        ctrl.detach(); hud.destroy(); scene.destroy();
        KOS.Audio.ambient(null); KOS.Audio.engine(null);
      },
      pause() { KOS.Audio.ambient(null); },            // the app stops calling update while paused
      resume() {},
      onResize() { scene.resize(); },
    };
  }
})(typeof window !== 'undefined' ? window : globalThis);
```

**`kind: 'dom'` modes** (rigging, knots, quiz, capsize) get `host.layer` only; `host.canvas` is `null`. Build your
UI as DOM/SVG inside `host.layer`. `update(dt)` and `render()` are still called, so use them for timers and animations.

## 2. The host (what the app gives you)

`host = {canvas, ctx2d, layer, activity, params, assist, settings, profile, boat, finish(result), quit(), setPaused(b), isPaused()}`

- `host.boat` is the activity's `boat` or, if that is null, the player's chosen boat from the Sejlerpas.
- `host.assist` is `'easy' | 'normal' | 'pro'`. Make easy really easy: auto-trim, no capsize, generous stars and hints.
- **Pause belongs to the app.** It owns the pause button (top-left), Esc/P and tab hiding. Don't handle those keys,
  and pass `pauseButton: false` to `KOS.Input.attach`. Call `host.setPaused(true)` if your mode needs to pause.
- If `create()` or `update()` throws, the app shows a friendly "something went wrong" dialog. The smoke test fails on it.
- Deep link for quick testing: `index.html#play=<activityId>` (also `#screen=hub`, `#area=bay`).

## 3. Activities

```js
{ id: '<mode>.<name>', mode, area, order, boat, icon, minutes, difficulty /*1..5*/, unlock, title: {da,en}, desc: {da,en}, params }
```
- `area` is one of `club school bay race rules nav pier rib`. Within an area the list is sorted by `order`.
- `unlock`: `null` (open), `{after: 'race.club1'}` (finish that one first) or `{stars: 12}` (total stars).
  The first activity in each area is always open. The settings switch "Lås alt op" (`unlockAll`) opens everything.
- Boat-specific activities lock by the Sejlerpas ladder: `unlock: {stars: KOS.App.BOAT_STARS[boatId]}`
  (opti 0, tera 6, feva 15, zest 0, ilca 40, 29er 55, hboat 70, j70 90, rib 20). sail.js does this for its
  "Fri sejlads" list.
- `icon` is any `KOS.UI.iconSvg` name: `sail boat rib trophy flag buoy compass anchor knot school rules quiz
  life whistle timer star trash wind map clock gauge medal ...` (see `ICONS` in `js/ui/ui.js`).
- Titles and descriptions are inline `{da, en}` (the app uses `KOS.tt`). Everything else goes through `KOS.t`.

## 4. Scene (sea modes)

```js
const scene = new KOS.SailScene(host.canvas, {tilt: host.tilt, tiltAuto: host.tiltAuto, venue, wind, boats, follow: boat, marks, lines,
  showWindArrow: true, showNoGo: false, showLaylines: false, laylineTarget: mark, night: 0, showLanes: false});
```
- **Camera:** `follow(boat)` gives a smooth follow with look-ahead and auto zoom. Use `scene.setZoom(mul)` to tune it.
  sail.js `applyZoom()` sets about `(34 + 5 × boat length)` m across the screen, which is a good gameplay distance.
  `scene.fit({x0,y0,x1,y1})` frames a whole course (call `follow(boat)` again afterwards), and `scene.fixedZoom = z`
  forces a zoom (sail.js starts zoomed out, then sets `null` to ease in). Use `scene.shake(0.3)` for impacts.
- **Marks:** `scene.marks = [{x, y, kind: 'orange'|'yellow'|'pin'|'committee'|'gate'|'finish', label, round: 'port'|'starboard', heading}]`.
  Rounding arrows are drawn from `round`. Pass the same array (plus `r`) to `KOS.Physics.collide(boats, venue, marks)`
  so boats bump into them.
- **Lines:** `scene.lines = [{a, b, kind: 'start'|'finish'|'layline'|'path'}]`. You can mutate `a`/`b` live; sail.js
  moves a dotted `path` line from the boat to the next target in easy assist.
- **Overlays:** `scene.addOverlay(fn)` draws in world space, in meters (`fn(ctx, scene)`, `scene.mpp` = meters per pixel,
  `scene.view` = visible world rect for culling, `scene.t` = render time). `scene.addOverlay(fn, {screen: true})` draws in
  screen pixels (`scene.worldToScreen(x, y)`). sail.js uses a world overlay for rings and trash (a minimum size of
  `13 * mpp` keeps them readable) and a screen overlay for the edge-of-screen target arrow. Copy `drawTargetArrow`.
- **Tilted view (Skrå visning):** pass `tilt: host.tilt, tiltAuto: host.tiltAuto` to the scene. When `scene._tilt` is non-null
  (null whenever the view is flat, so test it, never assume) the world transform is squashed vertically by `scene.kY` and everything
  on the ground (rings, zones, lines, ground lettering) squashes with it. Write overlays so they work both ways:
  - `scene.worldToScreen` / `screenToWorld` already include the tilt (exact inverse), so edge arrows and tap-to-world need no change.
  - `scene.project(x, y, z)` gives the screen px of a world point `z` metres above the water (clear a mast with it, `z = mastH`).
  - Text, badges and glyphs must not be squashed: under `if (scene._tilt)` call `scene.upright(ctx, x, y, z)` inside a `save()/restore()`.
    It resets the transform to screen-aligned CSS px at the projected point, so draw in px there (font `15px`, no `* mpp`).
    `scene.pill(ctx, x, y, text, {dy, z})` does this itself (`dy` stays in px). With tilt off keep your old code path untouched.
  - Conversions of a screen-Y offset in px to metres divide by `Z * scene.kY` (`kY` is exactly 1 when flat), as in rowschool/dock framing.
  - Things with height that must sort against the boats (a post, a mast, a committee boat) register `scene.props.push({x, y, draw(ctx, scene, tilt)})`;
    props are only iterated when tilted, depth-sorted with boats and marks, and drawn with the world transform. See the race committee boat.
  - `scene.fit()` already accounts for the squash. Never rely on the chase cam (`#chase=1` dev flag); `biasY` is 0 in the user build.
- **Effects:** `scene.effects.text(x, y, 'Vending!', {color, size})`, `.stars(x, y, n)`, `.confetti(x, y, n)`,
  `.splash(x, y, k)`, `.ripple(x, y, r, life)`, `.spray(...)`. Wakes, bow spray, heel, sail flutter, hiking crew and
  spinnaker pop are automatic.
- **Wind:** keep `bounds` small (about 600 m) around the action and call `wind.recenter(boat.x, boat.y)` every couple
  of seconds (sail.js does it every 2 s). Gust patches only show and work inside that area, and they are the
  best-looking thing on the water. Use `KOS.Wind.steady(dir, kn)` for tutorials that need no gusts.
- **More boats:** `KOS.AI.createHelm(boat, {skill, seed}).think(env, plan, boats) → controls` each step, then
  `KOS.Physics.step` and one `KOS.Physics.collide(allBoats, venue, marks)`. Plans: `{target}`, `{course: [...]}` or
  `{start: {line, t0}}` (see SPEC). `KOS.Rules.monitor()` flags fouls.
- **Race course geometry** lives in `KOS.RaceCourse.build({P, cls, venue, rand, live, nBoats, wd, world, routeTime})` (`js/core/racecourse.js`, no UI, audio or DOM): marks, start/finish lines, sequence, leg lengths, AI course points. `routeTime` is required (pass `KOS.SailMode.routeTime`) and `rand` is consumed only by the origin search, so the caller keeps drawing from the same stream afterwards. `node tools/run-tests.js racecourse` checks it against `tools/fixtures/racecourse-golden.json`.
- **Physics events** go to everyone, so **filter on your boat**: `boat:tack`, `boat:gybe`, `boat:irons`, `boat:heelWarn`,
  `boat:plane`, `boat:ground`, `boat:capsize`, `boat:righted`, `boat:collide`. Always `KOS.Events.off` them in `destroy`.
  The scene already adds splashes and shake for ground, collide and capsize.

**Bind the sea.** Right after `KOS.Wind.create` add one line: `KOS.Sea.bind(wind, Object.assign({ venue: P.venue || venue.id, seed: P.seed }, P.sea));` (race.js adds `{ live: false }` last: shared params only, never the live-data slot). It hangs the mission's deterministic sea on `wind.sea`; the 3D water, the 2D water and ambient audio, the physics (the gentle speed effect, `boat.seaF`) and the 3D boat motion read it, a mode that binds nothing keeps factor 1 and the old 2D water (rowschool is deliberately unbound; the 3D view then binds a visual-only sea itself). An activity tunes its sea with `params.sea` (`k`, `shelter`, `swell`, `swellK`, `hsCap`, see SPEC.md KOS.Sea), e.g. `{ k: 0.6, swellK: 0.5 }` for learners. `#sea=0` in the URL turns the sea off (`bind` returns null).

## 5. Input

```js
const ctrl = KOS.Input.attach(host.layer, {layout: 'sail'|'rib'|'none', spinnaker, spinnakerKind: 'spi'|'gennaker',
  hike, autoTrim, pauseButton: false, extraButtons: [{id: 'horn', icon: 'whistle', labelKey: 'race.btn.horn'}]});
ctrl.on('horn', () => ...);                 // extra buttons also get number keys 1-9
controls = KOS.Input.toControls(ctrl.state, boat, controls, dt);   // every update: smooth rudder, sheet, hike, spi, throttle
```
- With auto-trim on, mirror the boat's sheet onto the slider: `ctrl.setSheet(boat.sheet)`. With manual trim, show the
  green zone: `ctrl.setIdealSheet(KOS.Physics.idealSheet(boat), 0.07)` (sail.js `hudTick`).
- To teach a control, call `ctrl.highlight('hike', true)`; `setEnabled(id, false)` greys a control out.
- Keyboard: arrows or WASD steer and sheet (throttle for the RIB), Space hikes, E toggles the spinnaker, Enter/F is the action.
- For dom modes use `layout: 'none'` or no Input at all, plus normal DOM buttons of at least 44 px.

## 6. HUD, coach, feedback

- `KOS.UI.hud(layer, items)`: built-in items `wind speed pos timer place lap score heel tack penalty`. Add your own with
  `{id, icon, labelKey}` and fill them through `hud.update({custom: {id: html}})`. Update at about 10 Hz. Call
  `hud.destroy()` in destroy. The HUD sits top-centre and the app's pause button top-left; put extra panels under them
  (see `.sail-goals` in `css/modes/sail.css`, including the phone portrait and landscape media queries).
- `KOS.UI.coach(text, {ms})`: Coach Søs speech bubble, one at a time. Keep each line short and kind, and show each tip
  once per run (sail.js `tip()`). In landscape on phones the bubble moves up under the HUD automatically.
- `KOS.UI.countdown(layer, 3, onDone)` gives "3-2-1-Sejl!" and returns `{cancel()}`. `KOS.UI.toast(text, {kind, icon})`.
- Sounds: `KOS.Audio.play(name, {vol, pitch})` with names `click tap whoosh tack gybe flap luff splash spray crash bump
  horn hornShort hornLong whistle bell gull countdown go win lose star coin pop rigClick rope zip knot cheer gear`.
  Loops: `KOS.Audio.ambient({wind, waves, harbor})` (refresh every 0.5 s, `null` to stop), `KOS.Audio.engine(throttle|null)`.
  Stop the loops in `pause()` and `destroy()`. Wrap audio calls in try/catch or check `KOS.Audio`, because sound is optional.
- Juice checklist: floating text and stars on every success, `coin`/`pop` with rising pitch for combos,
  `scene.shake` on bumps, confetti on finish, and a short 1–2 s pause on the water before `host.finish` so the moment lands.

## 7. Results and stars

```js
host.finish({stars /*0..3*/, score, timeMs, success, stats: {...}, msgKey, msgVars});
```
- Call it **once**. The app saves progress, gives XP (stars × 100 plus bonuses), awards badges and shows the results screen.
- `stats` keys get their label from `ui.stat.<key>` if that string exists (`tacks gybes distance` ...), otherwise the key
  itself is looked up, so use full keys like `'race.stat.place'` for your own (sail.js `prefixStats`).
- Stars must be fair for **every boat class and assist level**. Don't hard-code seconds: compute a reference time from
  the boats' polars. `KOS.SailMode.routeTime(cls, tws, windDir, points)` and `KOS.SailMode.starsFor(ratio, assist)`
  are shared helpers for this. Then run `tools/autoplay.js` with a fast and a slow boat to check the numbers.
- Quitting from the pause menu needs nothing from you: the app calls `destroy()`.
- A mode with its own result data (soslag's wet bars) puts it in `result.soslag`; the app keeps the whole result in `KOS.App.run.lastResult`, so the mode can decorate the results card from there. A mode badge is a `BADGES` entry plus a `give(...)` line in `evalBadges` (`app.js`), gated on `a.mode`; `node tools/check-badges.js` must pass. See `js/modes/soslag.js` and `docs/specs/soslag.md`.

## 8. Strings (i18n)

- Register `da` and `en` in your file under your namespace (`race.*`). Danish comes first and must be natural and
  kid-friendly, using real sailing words: bagbord, styrbord, krydse, slå (en vending), bomme (en bomning), luv, læ,
  halvvind, slør, læns, skøde (hal ind / fier ud), rorpind, sværd, hænge ud, kæntre, mærke, startlinje, sejlrende.
- Use `{name}` placeholders, e.g. `KOS.t('race.place', {n: 2})`. Never build sentences by gluing words together.
- Shared strings exist in `common.*` and `ui.*` (port/starboard, kn, OK, ...). Check with `KOS.I18n.has(key)`.

### Making a mode 3D-capable (optional)

`KOS.View3D` (see SPEC.md "3D view") can draw any sea mode that keeps its state in plain objects. A mode opts in with five small hooks, all guarded so the
mode still works without `KOS.View3D` (a live race is the family `live`, see the end of this section):
1. **Offer.** Before building the controls: `const o3d = KOS.View3D ? KOS.View3D.offer(host, activity, 'sail') : null; const v3d = !!(o3d && o3d.on);` (the third argument is the
   mode's **family**: `sail race school dock rib rowschool nav soslag halloween live`). `offer()` remembers the family against the `host` object and `attach(inst, host)` reads it back from
   there (the choice made in M1b: no third argument to `attach`; the feed's `family` field is the fallback). `on` = `available()` and `eligible(host, activity, family)`. Only when
   `v3d`: put `o3d.extraButton` **last** in `extraButtons` (the Digit1-9 bindings of the other extra buttons must not shift), call `o3d.bind(ctrl)`, and add `o3d.menuItem` to
   `host.menuItems` for portrait phones. To make a new mode or class eligible, edit the `FAMILY` table (per family **and kind**) or the static `MODELS` list in `js/ui/view3d.js`;
   every family not in the table is false, and a live race (`host.live` / `activity.liveRace`) is true **only** for the family `live` (M12).
2. **Feed.** `inst.view3dFeed()` returns live references, never copies: `{venue, wind, boats, me, course?, marks?, state, assist, clsId, t, family, classes:[classId...], layers?, cam?, suspend?, hud:{nextMark(), place(), raceT(), noGo(), laylines()}}`.
   `view3dFeed()` is called several times per frame: return one cached object and cache its `boats` / `layers` arrays (rebuild only when their source changes). `feed.classes` is
   what the facade preloads before the first frame (fallback: the classes of `feed.boats`). `feed.suspend = true` hands the frame back to 2D without ending the session
   (the facade hides the 3D canvas and overlays, calls the optional `inst.view3dReturn2D()` or the generic follow/resize/render(0) path; false again resumes). `feed.cam` =
   `{default, allow:[...]}` picks the default camera and filters the C key and camera chip; the player's own pick is stored per family (`settings.view3dCamBy`).
   Boats need the physics fields `x y heading boom awa aws heel speed capsized hidden ghost colors sailNo`. `course` is a `KOS.RaceCourse` object when the mode has marks.
3. **Render.** `render(alpha) { if (!KOS.View3D || !KOS.View3D.frame(alpha)) scene.render(alpha); }`. `frame` returns true when 3D drew (or is still loading a remembered 3D choice), so the 2D
   scene is skipped; it never throws.
4. **Lifecycle.** `KOS.View3D.attach(inst, host)` at the end of `create()` (only when `v3d`), `KOS.View3D.detach()` as the first line of `destroy()`, `KOS.View3D.resize()` in `onResize()`.
   Float texts: also call `KOS.View3D.text(str, color, x, y)` while `KOS.View3D.active`.
5. **Nothing else.** The 3D view never writes to the mode's state; input, HUD DOM, coach and results stay the mode's own. A different boat class needs a model: a lazy file `view3d/boats/<id>.js` (exports `dims`, `build`, built on `boats/kit.js`; see `tera.js`),
   `declare('<id>', '<id>.js')` in `registry.js`, a row in `boats/classes.json`, and the id in the static `MODELS` list of `js/ui/view3d.js` (M2a: tera, ilca; M2b: zest, feva; M3: 29er in `skiff29.js`, hboat, j70, so all eight sailing classes; M4: the RIB in `rib.js`, shown in sail free-sail and (M6) in dock, and a RIB starts in the chase camera; the rib mode opens it in M7, family `rib`). `generic.js` stands in while a class loads. Test with `tools/test-view3d.js` (http only; 3D does not run from `file://`).

**Layers (M4).** Items that are not boats go in `feed.layers`, each `{key, type, list, opts?}` where `list` is the mode's own live array (never copied; the view keeps one drawn object per element, by identity, and drops it when the element leaves the list).
M4 draws three types (more arrive with M5-M10): `vessels` `{x, y, heading, speed, L, B, kind: 'motor'|'fish'|'ferry'|'ship', color?}` (models scaled to `L` x `B`, bow wave and stern wake by `speed`, running lights from `feed.night()`),
`people` `{x, y, kind: 'swimmer'|'coach'|'mob'|'sup'|'flamingo'|'dockhand', heading, cap?, ph, state?, z?}` and `fixed` `{x, y, z?, kind: 'pole'|'bollard'|'cleat'|'mooringBuoy'|'fender', heading?}`. Keep `key` stable and cache the `layers` array like `boats`.

**Marks, lines, pickups, zones (M5).** Four more layer types, each a lazy file `view3d/layers/<type>.js`:
- `marks` `{x, y, kind, label?, light?, scale?, heading?, taken?}`: kinds `orange yellow pin committee finish` (built by the race's own builders in `marks3d.js`, so a race looks as before) and `port stbd safe cardN/E/S/W special isolated swim`. `scale` 1.6 is full size (the school pops a new mark in from 0); `light: 'Fl W 3s'` blinks at night (`view3d/lights.js`, the parser the scenery shares). Add and remove marks in your own array at runtime.
- `lines` `{a: {x, y}, b: {x, y}, kind: 'start'|'finish'|'path'|'gate'}` or `{pts: [{x, y}...], kind}`: a rope of floats like a race line; change `kind` live (start to finish) and move `a` / `b` live (the easy-assist path).
- `pickups` `{x, y, kind, taken, ph, rot, r, xm?}`: `ring` (a ring with an `xm` colour is a present, `'star'` the finale), `bottle can bag ball crate duck`. `taken` hides it; with `opts: {popping: true}` the element's own `t` (0..0.5 s) is the collect pop (scale, lift, fade): sail passes `S.pops` as a second layer.
- `zones` `{type: 'ring'|'disc'|'sector'|'box'|'poly', x, y, r | w h rot | h1 h2 | pts, color, dash?, fill?, pulse?, active?}`: flat decals that follow the waves; keep one element object and update its fields.
Where the 2D drawing code holds geometry that exists only inside a `draw*` function, extract a pure helper first and capture a golden fixture BEFORE the edit (see `tools/capture-school-golden.js`: `school.js` now has `zoneInfo`, `turnInfo`, `eightPath`). The school's heading sector and turn arrow are not drawn in the world in 3D; `feed.hud.extra()` returns `{sector: {h1, h2, inside, key}|null, turn: {to, dir}|null}` and the compass ribbon draws a green (inside) or white wedge and a gold marker. `feed.hud.nextMark()` for a pickup hunt returns the nearest target with `label: null`.

**Ropes and the dock (M6).** `ropes` `{a: {x, y, z?}, b: {x, y, z?}, slack, tension?, color?, coil?}` is a sagging tube between two live points (the 2D formula: a quadratic curve whose control point hangs `slack` below the middle; negative slack arches up; `coil` adds a small coil at `b`; `tension` 0..1 warms the colour). The `zones` layer's `box` and `poly` can be `dash`ed.
`dock.js` is the worked example of a mode with several stages: `feed.boats` is rebuilt once per stage (`build3d`, the moored neighbours are re-created at every `setupStage`, the view prunes the old models), `feed.classes` lists the player's class and every neighbour class of every stage (preloaded before the first frame),
`feed.cam = {default: 'chase', frame()}`, `feed.mapWindow` is the stage target +/- 70 m, and the layers (`fixed` poles, cleats, mooring buoy, fenders; `ropes`; `zones`; `lines` gate and approach path; `people` coach) are refreshed once per sim tick, not per call. `targetZones(sg, pulse)` and `ropeShape(r)` are the pure helpers extracted from `drawTarget` / `drawRope`
(golden: `tools/fixtures/dock-target-golden.json`, `tools/capture-dock-golden.js`); `inst.debug.stageTargets(t)` lists every stage's geometry without playing it. A mode whose 2D camera follows a proxy implements `inst.view3dReturn2D()` (`scene.follow(cam); camera(true); onResize(); scene.render(0)`).
Deck heights: jetties A and C are decks 0.7 m up, the marina pontoon 0.35 m (`view3d/scenery.js` `JETTY_DECK`, `PONTOON_TOP`); `dock.js` repeats the two numbers and a test keeps them equal.

**Boats of the club (B3).** The club's own boats (the dinghy park on trolleys, two keel-up racks, the slip boats, the RIBs on jetty C, a keelboat and the H-boat on the mooring buoys) follow a per-family policy in `view3d/boatpolicy.js`: `club: { park, slip, jetties, buoys }` (`sail` and most families show all four; `dock` shows the park only, so the slip, the RIBs and the buoy boats are off and every static boat inside a dock exclusion is hidden; `rib` hides the RIBs; `rowschool` hides the boats afloat at the slip and on the buoys). A mode overrides it with `feed.scenery = { club: { park?, slip?, jetties?, buoys? } }` (booleans). Static club boats (trolleys, racks, ramp) are never drawn by the boat scenery: `club.js` owns the meshes and the scenery only hides or shows them (policy, exclusions and the 2 Hz test against the player and the AI boats). The slots are listed in `scenery.info.club.boatSlots` (`statics`, `moorings`, `racks`); no two static footprints overlap (`footClash` in `club.js`).

**Sailing agents of the bay and the Sound (B4a-B5).** The scenery sailors (`view3d/boatlife.js`, wired by `boatscenery.js`) are other boats that sail in the bay and the Sound around the player, with crews and wakes on the nearest ones. They are opt-in again (`#v3dtraffic=1`): the first build of an agent class is over the spawn caps (spec section 11, B5 review), so the default stays off until that is fixed. Where the player turns them on, they appear for every family where the policy allows them (`boatpolicy.js` `TABLE`, the `traffic` column: `sail` and `race` yes, `rib` yes; `live school rowschool dock nav soslag halloween` no). A mode can override the policy with `feed.scenery = { moored?, traffic?: bool | number, club?: { park?, slip?, jetties?, buoys? } }` (for example `traffic: 3` caps the agents at three); a race keeps every agent 250 m clear of the course and 300 m clear of the start line. The agents are never in `feed.boats`, never in `KOS.Boats`, never send events or `KOS.Track` calls, and never create a physics boat. Players turn them on with `#v3dtraffic=1`; without it the moored and club boats show and no sailing agent is drawn. `#v3dboats=0` turns the whole boat scenery off.

**RIB missions (M7).** `rib.js` is the worked example of a mode with a towline, rings and weather. `ropeGeom(chain, boat, AS, out)` is the pure rope curve the 2D `drawRopes` and the `ropes` layer both use (optional `mid` on a rope element is that curve's control point; golden `tools/fixtures/rib-rope-golden.json`, `tools/capture-rib-golden.js`). `feed.classes` is `['rib','opti']`, boats are `[boat].concat(optis, fleet)`, `feed.cam = {default: 'chase', frame: M.target()}`. Layers: `ropes`, `zones` (slow-zone poly = the SLOW vertices, bull-eyes, hold ring with `grow`, lee sectors), `marks` (`drop` = the fall from the stern), `pickups` (gear on the live `items` array; `state` saved/lost pops or sinks), `people` (`lift` = climbing aboard). A boat with a `water` field gets `setCrewMood` (swamped sinks 0.18 x water and turns blue; capsized lies down). `feed.sky = {dark, flash}` darkens the sky, light and haze; `view3d/flash.js` ramps lightning (rise 0.12 s, fall 0.35 s, at most 3 bursts a second, and a soft 0.4 swell under `reducedMotion`), so a mode may feed raw `flash` pulses. `inst.debug.refresh3d()` rebuilds the feed after a test pokes the state.

**Night, ghosts and fog (M8b).** `halloween.js` (the pumpkin hunt and the Lucia theme, one mode) is the worked example of a night mode. `feed.night = () => 1` turns on the night preset (sun -8 deg, stars at high, nav lights, window lights) and `feed.lantern = {r: 24, color}` adds the lantern that follows the player's boat (orange, warm gold for Lucia); the 2D `drawScreen` darkness is simply not used in 3D. Layers: `pickups` on `S.pumpkins` (elements carry `kind`: `pumpkin` or, for Lucia, `candle`; a glow sprite each, the candle flame flickers unless reduced motion), `ghosts` on `S.ghosts` `{x, y, h, cool}` (translucent sheet figures with glowing eyes, not boat models; `opts.boo` is a getter for `S.booT`; a rise of it starts one purple burst that `view3d/flash.js` ramps: 0.12 s up, 0.35 s down, at most 3 a second, a soft swell of at most 40 percent under reduced motion; the burst is a glow sprite at every preset and a PointLight at high only), `fog` on `S.fog` `{x, y, r, a}` (three low additive sprites per bank; `opts {dx, dy, wrap, color}` repeat the 2D drift, still under reduced motion). The Lucia run has an empty `S.ghosts`. The shared `BUUH!` flash is the mode's own DOM element and stays as it is.

**Night (M8a).** A mode that wants the night preset (nav night, halloween, Lucia) adds `night: () => 0..1` to its feed (absent or 0 = day; a 0 feed draws the day scene exactly as before). Above 0 the view lowers the sun to -8 degrees (the dusk sky is baked the first time it is needed), sun x0.05, hemisphere x0.25 and blue, dark denser fog, a moon light x0.18, a moon streak on the water, a lit variant of the window tile and a glow sprite on every harbour light; above 0.3 every boat carries its navigation lights (red port, green starboard, white stern, plus a masthead light on the RIB and the keelboats; `view3d/boats/navlights.js`) and every `marks` element with `light` text blinks per `view3d/lights.js` (`Fl`, `Iso`, `Oc`, `LFl`, `Q`, `VQ`, `Q(3) 10s`, `Q(6)+LFl 15s`). `feed.lantern = {r: 24, color}` adds the warm lantern that follows the player's boat (one PointLight at high and med, a glow sprite plus a vignette at low). Presets: high everything (800 stars); med no stars and the lantern is the only PointLight (the harbour lights' own PointLights are off at night); low no stars and no PointLight at all.
Photosensitivity rule (all flashes): nothing flashes more than 3 times a second (no period is shorter than 0.34 s; UQ is slowed to it); under `reducedMotion` `Q` / `VQ` lights are held at 50 percent and slower lights fade over at least 300 ms (`lights.lightLevel(ch, t, reduced)`), and bursts (`flash.js`) become a soft swell. A mode that adds a flash of its own routes it through `flash.js` and tests it by sampling.
**Nav (M9).** `nav.js` (family `nav`, all eight kinds, any sailing class; a RIB player sails the mode's Optimist or H-boat) is the worked example of a mode that lays a whole chart. The feed hands over the mode's **venue copy** (the one the physics grounds on; on `depth` + Pro the scene's copy without the shoals, so the water tint does not give them away), `mapWindow` = the chart box `S.chart` as `{cx, cy, half}`, `night: () => (kind === 'night' ? 1 : 0)` and seven layers: `depth` on `S.shoals` (`opts.rocks` = `rockCache`, `opts.hidden`), `zones` (the three sector wedges of the sector light, white / red / green, the live one stronger; the swim zone edge; the ferry lane as one 2300 x 280 m box), `lines` (the scene's finish and path lines), `marks` on `S.marks` (`opts.labels:false`, `opts.colors` = the mode's `MARKCOL`), `sector` (one `marks` element, the sector lamp: `lightColor` is a getter on `S.sectorCol`), `people` on `S.swimmers` and `vessels` on `S.ferries`. New element fields, all additive: swimmers carry `kind` (`swimmer`, `sup`, `flamingo`) and `heading`; ferries carry `kind:'ferry'` plus `heading` and `speed` getters over `h` and `v`. Mark labels are 2D text: 3D draws none, the first mark of the next gate gives a compact chip through `View3D.text` (Easy only), and every `floatText` of the mode is forwarded the same way. Two layer facts a mode author needs: the `depth` layer lays sand (`sand: true`) or green-grey decals just **above** the water (the water is opaque, anything laid under it is invisible) and subdivides them until no edge is longer than 9 m so they follow the waves, and the `zones` layer cuts a box or sector bigger than 40 m into 40 m cells for the same reason. The rocks are `rockPoints(shoal, si)` (also `KOS.NavMode.rockPoints`), extracted from the old `rockCache` build and guarded by `tools/fixtures/nav-rocks-golden.json` (captured by `tools/capture-nav-rocks-golden.js` from the unmodified code: 8 kinds x 3 assists; only `channel`, `buoys`, `night` (52 rocks) and `cardinal` (36) have rocks, `depth` has sand shoals and none). `S.rocks` is an unused empty array: never read it. The world variant's venues have no `swim` zone, so the swim edge only shows where the venue has one.
**Soslag (M10).** `soslag.js` (family `soslag`, always two H-boats whatever the player's own boat is) is the worked example of a mode with its own 2.5D particles. `KOS.Soslag.streamEnd(j, wind, target)` (core, golden `tools/fixtures/soslag-streamend-golden.json`, 1e-9) flies a stream's oldest parcel on and leaves the end point in the shared scratch jet `KOS.Soslag.SJ`; the 2D hose and the 3D ribbon both read it. The feed has two layers: `zones` (the arena ring at `O`, `AR`, orange while `S.out`; per boat a penalty ring and a progress `arc` element: `{type:'arc', r, h1, sweep}`, active while `b.pen`) and `jets` (`data` = `{pool: S.pool, boats: [me, opp], wind, held, aim, land, locked}`: one cross-quad hose ribbon per boat from `streamJets` runs, 1-3 droplets per parcel, splash rings found from a jet's `live` flipping to false (there is no impact event), brass nozzle at `gunPos`, the dotted aim line). `boat.wet` (0..100) reaches the view generically: `view3d/index.js` calls `setCrewMood('wet', b.wet)` on a boat that has `wet` and no `water`, and `boats/hboat.js` darkens the crew's clothes and the cockpit. `cam: { default: 'cockpit', frame() -> {x, y, duel: true}, get force() { return S.cam === 'fit' ? 'tv' : null } }`: the TV camera takes the midpoint of the two boats and backs off by their distance; `camUpdate()` keeps running every frame in `render()` because it is what toggles `S.cam`. `view3dReturn2D()` calls `followMe()`. On the true map the `bay` venue finds no water arena for the 2D mode (it falls back to a spot on land and the boats get thrown out); the tests use the venue `pier` (`params.venue`), which has a real one.

## 9. Rules of thumb

- Simulation state lives in your instance and moves only in `update(dt)`. Don't use wall-clock time or `setTimeout` for
  gameplay, because both keep running while the game is paused. Use `KOS.U.rng(seed)` for anything random, so a level
  plays the same every time.
- Start every challenge inside the venue's water. Check spots with `KOS.World.isSolid`, `depthAt(v, x, y) > draft + 0.3`
  and `inZone(v, x, y, 'swim')` (sail.js `okSpot`). Mind the swim zone along Svanemøllestranden.
- Never write a harbour coordinate or distance in a mode. Read it from the world: `KOS.World.anchor(venueId|'global', 'name.path'[, fallback])` and `KOS.World.tune(venueId, 'name')`, **when the activity starts**, not at file load (`KOS.World.use()` swaps the data in place, so a load-time capture tests the wrong map). A missing anchor throws; a fallback you pass is returned and logged in `KOS.World.misses`. Anchors are frozen plain data: copy an array or box before you change it. Headings in anchors are degrees (convert with `KOS.U.rad`). To add an anchor, put today's value in `js/core/world.js` (`LEGACY_DATA.anchors` for global ones, the venue's `anchors`/`tune` in `LEGACY_VENUE_DEFS`), not in a field the legacy hash covers, then run `node tools/bake-world.js` so `world-true.js` gets it as a placeholder, and `node tools/gen-precache.js`. If your builder can fail to find a valid spot and falls back, expose that as a flag (`fallback: true`, `debug.<name>`) so the `world` sweep can count it. Margins, spans in boat lengths, screen px and colours are not anchors. `node tools/run-tests.js world` fails on a new coordinate literal (`tools/world-literals.js`, allowlist `tools/world-literals-allow.json`) and on a new unchecked fallback (`tools/world-sweep-baseline.json`).
- Per-map placement tables: a mode whose activities sit at different places on different maps keeps the activity list and scoring in the mode and reads the placement from one anchor keyed by activity id (the dock mode: `KOS.World.anchor('pier', 'dockPlan')[activity.id]` = `{params, stages, text?}`). Resolve it in `create()`, not at load. A title/description that names a place goes in the plan's `text`, read through a getter on the activity record (see `js/modes/dock.js`).
- Show the player where to go: an edge arrow with the distance, a pulsing ring on the next mark, and a coach line at the start.
- Phones first: check 390×844 and 844×390. Keep the centre of the screen (the boat) free of panels.
- `destroy()` must leave nothing behind: DOM, listeners (KOS.Events, window, layer), audio loops, timers.

## 10. Testing (all headless, never a visible window)

```bash
node tools/smoke.js --only=race            # boots, visits every screen, runs each race.* activity ~3 s with keys,
                                           # pause/resume, results; fails on any console error. Screenshots → docs/screenshots/
node tools/smoke.js --only=race --no-shots # quicker
node tools/playshot.js race.club1 390x844 7000 "ArrowLeft:600,Space:400"   # one screenshot after some input → shot-play-*.png
node tools/autoplay.js race.club1 29er normal   # fast-forward to the end (needs inst.setAutopilot / skipIntro hooks)
node tools/smoke.js --no-shots --only=race   # also runs the light "file-tilt" pass (Skrå visning on); --no-tilt skips it
node tools/tilt-check.js --fit             # tilted course fit: every course corner inside the screen at 390x844 and 844x390
node tools/test-core.js                    # core physics/rules/AI tests (run them if you touched js/core)
node tools/gen-precache.js                 # after adding or renaming files (the orchestrator runs it before commits)
```
**Look at your screenshots** with the Read tool at phone and desktop sizes. Most bugs show up there: panels covering the
boat, text that is too small, things off screen. The optional test hooks are worth the ten lines they take: expose
`setAutopilot(on)` (let `KOS.AI.createHelm` drive the player's boat, as in sail.js) and `skipIntro()` on your instance.

## 11. Done checklist

- [ ] Activities show in the right hub area with Danish and English titles, sensible order, unlocks and minutes.
- [ ] Every activity can be finished, and `tools/autoplay.js` (or a manual playshot run) proves it.
- [ ] Stars are fair for slow and fast boats and for every assist level. Easy is forgiving.
- [ ] Phone portrait and landscape, tablet and desktop all look right (screenshots checked).
- [ ] Touch, keyboard and mouse all work. Pause, resume and quit leave nothing behind.
- [ ] `node tools/smoke.js --only=<mode>` passes with zero console errors.

**Rowschool (M11).** `rowschool.js` (family `rowschool`, any scenario, whatever the player's own boat is) is the worked example of a mode with **no `.kc` controls** (`layout: 'none'`) and a **suspended phase**. (1) Button: there is no extra-button row, so the offer's round chip (`<button class="v3d-chip-btn" data-btn="view3d">`, css/view3d.css, top-right of the play layer, hidden on portrait phones where the `host.menuItems` entry from `offer().menuItem` takes over) calls `o3d.menuItem.run()`; the facade's `syncButton()` finds it through `#play-layer [data-btn="view3d"]` and keeps its label (3D / 2D). Key V: `app.js` leaves the tilt toggle alone while `#play-layer [data-btn="view3d"]` exists, and the mode's own `onKey` toggles 3D. (2) Suspend: `feed.suspend` is `S.phase === 'ask' || S.phase === 'boot'` (the tap-a-boat quiz is 2D teaching content); the facade runs the 4.4 sequence (2D canvas visible, 3D overlays hidden, no WebGL frame, one toast `view3d.suspend.rowschool`) and resumes by itself when the phase changes. (3) `boats` come from `S.view` (the live sim, or the replay sim `S.rep` in explain: the identity changes at the phase change and pruning disposes the old views); everything else is cached per sim in `sim.v3d` (`boats`, `layers`, `lines`), nothing allocates per call. Layers: `vessels` (the non-physics craft; `n.o` carries `L` and `B` so the model is scaled to `n.L x n.B`; the RIB NPC is a physics boat and is modelled as one), `marks` (`plan.marksW`), `zones` (3-length rings round the marks and the focus boat, the goal ring, red danger rings on `n.near`, the ferry corridor box) and `lines` (the replay trail as one polyline per boat in explain, the ghost path while sailing; the list is refilled when the phase or `S.showPath` changes). `classes` is the union over every scenario of the activity, from the scenario specs (no plan is built for it). Camera: `cam {default:'tv', frame() -> {x,y,duel:true} (the focus boat), force: phase !== 'sail' ? 'tv' : null}`. Float texts of `scene.effects.text` (role changes, "watch out", the fail title) also go to `KOS.View3D.text`. `view3dReturn2D()` re-runs `framing(0)`, snaps `scene.follow(camT)` (rowschool follows its own proxy, not a boat) and ends with `onResize()` and `render(0)`. The question card animates over wall time and the camera frames around its box, so a trace test must switch CSS animation off (tests do). The baked true map has no lanes yet (`lanes: []`), so `frameOf()` falls back, like nav.js, to the Kalkbrænderiløbet axis (`KOS.World.chanX`) and the sound ferry fallback line (before this the ferry and ship scenarios crashed on the true map); a real baked lane wins as soon as there is one.
