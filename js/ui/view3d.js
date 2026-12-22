// KØS SEJL — js/ui/view3d.js
// KOS.View3D: the always-loaded facade of the first-person 3D view (design: docs/superpowers/specs/2026-12-06-view3d-design.md).
// Classic script, imports nothing, costs nothing until a player taps 3D: the three.js bundle (view3d/index.js, a separate directory the
// service worker caches lazily; never precached) is imported on the first tap. A mode instance (sail.js) draws with
//   if (!KOS.View3D || !KOS.View3D.frame(alpha)) scene.render(alpha);
// and calls KOS.View3D.attach(inst, host) at the end of create(), KOS.View3D.detach() first thing in destroy(), KOS.View3D.resize() in onResize().
//   inst.view3dFeed() -> {venue, wind, boats, me, course, marks, state, assist, clsId, t, hud}   read only, no copies
// Family (view3d modes spec 3.3/4.3): a mode calls `const o = KOS.View3D.offer(host, activity, 'sail')` BEFORE building its controls (o.on, o.extraButton,
//      o.menuItem, o.bind(ctrl)); offer() remembers the family against the host object, and attach(inst, host) reads it back from there (no third argument;
//      the feed's `family` field is the fallback). The remembered 'start in 3D' choice is settings.view3dBy[family].
// API: available() capable() eligible(host, activity, family) hasModel(id) offer(host, activity, family) wanted(family) attach(inst, host) set(on) frame(alpha) detach() quality() resize() active
//      plan(env) (pure: which preset a session starts at, and whether the GPU probe runs)   stepRule(rec, to, sess, now) (pure: when a step-down is remembered)
//      noteStep(id) setQuality(v) (Settings: Auto / high / med / low)   probing   quality() (the preset in use or the one a session would start at)
//      reenable() (Settings switch on again) drawMs (cost of the last 3D draw; app.js subtracts it from the work it hands to govern())
//      predicate(env) (pure, for tests)   cam()/setCam(id)   warm (offline warm-up state)
// A failure of any kind (load, WebGL, an exception while drawing) closes 3D, falls back to 2D, makes available() false for the rest of
// the session and is never persisted: 2D is unaffected by construction.
(function (root) {
  const KOS = (root.KOS = root.KOS || {});
  const t = (k, v) => KOS.t(k, v);
  const doc = root.document;
  // captured at load: the bundle URL is relative to this script (works on a GitHub Pages subpath)
  const SRC = doc && doc.currentScript && doc.currentScript.src || '';

  KOS.I18n.add('da', {
    view3d: {
      btn: { on: '3D', off: '2D', aria: 'Skift mellem 2D og 3D' },
      loading: 'Henter 3D...',
      err: { load: '3D kunne ikke hentes. Prøv igen, når du har net.', unsupported: 'Din enhed kan ikke vise 3D.', lost: '3D stoppede. Tilbage til 2D.' },
      hint: { slow: '3D kan være langsomt på denne enhed.' },
      cam: { cockpit: 'Cockpit', chase: 'Følg båden', tv: 'TV', aria: 'Skift kamera' },
      gyro: { on: 'Drej telefonen for at kigge rundt. Dobbelttryk for at se lige frem.', denied: 'Telefonen gav ikke lov til at bruge bevægelsessensoren.', none: 'Denne enhed har ingen bevægelsessensor.' },
      map: { aria: 'Kort', next: 'Næste mærke' },
      q: { lowered: 'Billedkvalitet sænket for at holde farten oppe.', back2d: 'Tilbage til 2D, 3D var for tungt.', high: 'Høj', med: 'Mellem', low: 'Lav', auto: 'Auto', now: 'Nu: {q}' },
      credit: { osm: '© OpenStreetMap-bidragydere' },
      settings: { quality: '3D-kvalitet', qualitySub: 'Auto prøver din enhed af første gang du åbner 3D og vælger selv. Høj giver det flotteste vand.', label: '3D-visning tilgængelig', sub: 'Slå fra for at skjule 3D-knappen helt. Slå til igen, hvis 3D blev slået fra, fordi det var for tungt.' },
      credits: { title: '3D-visning', body: 'Tegnet med three.js (MIT). Kort og bygninger: © OpenStreetMap-bidragydere (ODbL).' },
      compass: { n: 'N', e: 'Ø', s: 'S', w: 'V', aria: 'Kompas', sector: 'sejl i det grønne felt', turn: 'drej mod det gule mærke' },
      trim: { aria: 'Skødetrim' },
      suspend: { rowschool: 'Spørgsmålet vises i 2D. 3D kommer tilbage, når du har svaret.' },
      // why 3D is greyed out in the ⋯ menu (Visning)
      why: { web: 'Åbn spillet fra nettet for at bruge 3D.', map: '3D kræver det rigtige kort (ikke det gamle kort).', webgl: 'Din enhed kan ikke tegne 3D (WebGL2 mangler).', off: '3D er slået fra i Indstillinger.', failed: '3D kunne ikke starte. Prøv igen senere.', weak: 'Din enhed er for svag til 3D.', activity: 'Ikke med denne øvelse eller båd.' },
    },
  });
  KOS.I18n.add('en', {
    view3d: {
      btn: { on: '3D', off: '2D', aria: 'Switch between 2D and 3D' },
      loading: 'Loading 3D...',
      err: { load: 'Could not load 3D. Try again when you are online.', unsupported: 'Your device can not show 3D.', lost: '3D stopped. Back to 2D.' },
      hint: { slow: '3D may be slow on this device.' },
      cam: { cockpit: 'Cockpit', chase: 'Chase', tv: 'TV', aria: 'Change camera' },
      gyro: { on: 'Turn the phone to look around. Double-tap to look straight ahead.', denied: 'The phone did not allow the motion sensor.', none: 'This device has no motion sensor.' },
      map: { aria: 'Map', next: 'Next mark' },
      q: { lowered: 'Picture quality lowered to keep it smooth.', back2d: 'Back to 2D, 3D was too heavy.', high: 'High', med: 'Medium', low: 'Low', auto: 'Auto', now: 'Now: {q}' },
      credit: { osm: '© OpenStreetMap contributors' },
      settings: { quality: '3D quality', qualitySub: 'Auto tests your device the first time you open 3D and chooses for itself. High gives the best-looking water.', label: '3D view available', sub: 'Turn off to hide the 3D button completely. Turn on again if 3D was switched off because it was too heavy.' },
      credits: { title: '3D view', body: 'Drawn with three.js (MIT). Map and buildings: © OpenStreetMap contributors (ODbL).' },
      compass: { n: 'N', e: 'E', s: 'S', w: 'W', aria: 'Compass', sector: 'sail in the green sector', turn: 'turn towards the gold marker' },
      trim: { aria: 'Sail trim' },
      suspend: { rowschool: 'The question is shown in 2D. 3D comes back when you have answered.' },
      why: { web: 'Open the game from the web to use 3D.', map: '3D needs the true-scale map (not the legacy map).', webgl: 'Your device cannot draw 3D (WebGL2 is missing).', off: '3D is switched off in Settings.', failed: '3D could not start. Try again later.', weak: 'Your device is too weak for 3D.', activity: 'Not with this activity or boat.' },
    },
  });

  // the whole gate, pure so a node test can walk its truth table (spec 5.3 / 13.1)
  function predicate(e) {
    return !!(/^https?:$/.test(e.protocol || '') && e.variant === 'true' && e.webgl2 && e.perfLevel >= 1 &&
      !(e.deviceMemory && e.deviceMemory <= 2) && !e.failed);
  }
  const RANK = { high: 3, med: 2, low: 1 };
  const presetFor = lvl => (lvl >= 3 ? 'high' : lvl === 2 ? 'med' : lvl === 1 ? 'low' : null);

  let failed = false;            // a failed load / draw this session: never persisted
  let sharpMem = null;           // {id, dpr}: the sharpness rung the governor settled on this session (quality.js DPR_RUNGS); a page load starts sharp again
  let gyroWant = false;          // look by moving the phone (⋯ menu, cockpit camera): off by default, kept for this session only; the readings never leave the device
  let gaveUp = false;            // the FPS governor gave up on 3D this session (view3dQ = 'off' is remembered per device after two sessions, V.noteGiveUp)
  let gl2 = null;                // cached WebGL2 probe
  const BOOT_MAX = 8000; // ms a remembered 3D may hold the first frames while it loads
  let mod = null, loading = null, loadTry = 0; // the bundle module, the in-flight import, failed imports so far (a retry asks for a fresh entry: the browser remembers a failed module URL)
  let cur = null;                // {inst, host, view, canvas, preset, sceneEl, token}
  let warmed = false, warmWait = false;
  const V = {
    active: false,
    drawMs: 0,
    warm: { state: 'idle', n: 0 },
    predicate,
  };

  function webgl2() {
    if (gl2 === null) {
      gl2 = false;
      try {
        const c = doc.createElement('canvas'), g = c.getContext('webgl2');
        if (g) { gl2 = true; const x = g.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); } // do not keep a spare context alive
      } catch (e) { gl2 = false; }
    }
    return gl2;
  }
  // A remembered 2D tier of 0 never hides 3D on a desktop (older builds could store one judged on 3D-era frames); only #perf=0 or a phone does.
  const perfLevel = () => {
    const P = KOS.Perf, l = P && typeof P.level === 'number' ? P.level : 3;
    return l < 1 && P && !P.mobile && P.forced === null ? 1 : l;
  };
  const nav = root.navigator || {};

  const store = { get: (k, d) => { try { return KOS.Storage.get(k, d); } catch (e) { return d; } }, set: (k, v) => { try { KOS.Storage.set(k, v); } catch (e) { /* storage blocked */ } } };
  const DAY = 86400000, MAX_AGE = 14 * DAY;
  const isPreset = v => v === 'high' || v === 'med' || v === 'low';
  const lowerOf = (x, y) => (RANK[x] <= RANK[y] ? x : y);
  // the remembered result of the last probe: {preset, at}; the old plain-string form (S5) is junk now and makes the next open probe again
  const storedQ = () => { const v = store.get('view3dQ', null); return v && typeof v === 'object' && isPreset(v.preset) && +v.at > 0 ? v : null; };
  // How a session picks its preset (Q1), pure so a node test can walk it. env = {level (KOS.Perf.level), lowFx, mobile, manual ('auto'|preset),
  // forced (#v3dq=preset, for tests and screenshots), stored ({preset, at}|null), now}. 2D Perf.level no longer caps 3D on a desktop (only 0 = no 3D);
  // lowFx caps at low; a phone starts from its own mapping, at most med. A manual or forced choice is used as-is (apart from that cap).
  // Auto: a fresh remembered probe result is used, anything else (none, older than 14 days, a future date) probes again at the cap.
  function plan(e) {
    if (!(e.level >= 1)) return { start: null, probe: false, mode: 'none' };
    const capAuto = e.lowFx ? 'low' : e.mobile ? lowerOf('med', presetFor(e.level)) : 'high';
    const capManual = e.lowFx ? 'low' : 'high';
    if (isPreset(e.forced)) return { start: lowerOf(capManual, e.forced), probe: false, mode: 'forced' };
    if (isPreset(e.manual)) return { start: lowerOf(capManual, e.manual), probe: false, mode: 'manual' };
    const q = e.stored, age = q ? (e.now || 0) - q.at : 0;
    if (q && isPreset(q.preset) && age < MAX_AGE && age > -DAY) return { start: lowerOf(capAuto, q.preset), probe: false, mode: 'auto' };
    return { start: capAuto, probe: capAuto !== 'low', mode: 'auto' };
  }
  // A step-down by the FPS governor is remembered only when it happens in two separate sessions (a one-off dip, a busy tab, a background
  // download must not make a fast machine worse for good). rec = {to, sess, at} of the earlier one-off step, or null.
  // Returns {rec: what to store, remember: preset to remember as view3dQ (or null)}.
  function stepRule(rec, to, sess, now) {
    if (rec && rec.sess !== sess && now - rec.at < MAX_AGE && isPreset(rec.to)) return { rec: null, remember: lowerOf(rec.to, to) };
    return { rec: { to: rec && rec.sess === sess ? lowerOf(rec.to, to) : to, sess, at: now }, remember: null };
  }
  const SESSION = String(Date.now()) + ':' + Math.random().toString(36).slice(2, 8);
  let rememberedStep = false; // this session already made a step permanent: later steps just follow
  const hashQ = () => { try { const m = /[#&]v3dq=(high|med|low)\b/.exec(root.location.hash || ''); return m ? m[1] : null; } catch (e) { return null; } };
  const planEnv = () => {
    const st = settings();
    return { level: perfLevel(), lowFx: st.lowFx === true, mobile: !!(KOS.Perf && KOS.Perf.mobile), manual: isPreset(st.view3dQuality) ? st.view3dQuality : 'auto', forced: hashQ(), stored: storedQ(), now: Date.now() };
  };
  V.plan = plan; V.stepRule = stepRule;
  V.noteStep = function (id) {
    if (rememberedStep) { store.set('view3dQ', { preset: id, at: Date.now() - MAX_AGE + DAY }); return; }
    const r = stepRule(store.get('view3dStep', null), id, SESSION, Date.now());
    store.set('view3dStep', r.rec);
    if (r.remember) { rememberedStep = true; store.set('view3dQ', { preset: r.remember, at: Date.now() - MAX_AGE + DAY }); } // for a day only: then the next open measures again (two slow evenings must not cost two weeks)
  };
  // the governor raised the preset again and it held: the slow spell is over, so nothing of it is remembered
  V.noteHeld = function (id) { rememberedStep = false; store.set('view3dStep', null); store.set('view3dQ', { preset: id, at: Date.now() }); };
  // can this device show 3D at all (Settings shows the switch only then): the gate without the player's choice, the session flags or Perf
  V.capable = function () {
    const http = !!root.location && /^https?:$/.test(root.location.protocol), tr = !!KOS.World && KOS.World.variant === 'true';
    return predicate({ protocol: http ? root.location.protocol : '', variant: tr ? 'true' : '', webgl2: http && tr && webgl2(), perfLevel: 3, deviceMemory: nav.deviceMemory, failed: false });
  };
  // The governor gave up even at 'low'. Like a step-down, this is remembered for good (view3dQ = 'off') only when it happens in two separate
  // sessions: one hot phone or one background spike must not switch 3D off on the device. The first time it is off for this session, and
  // the next session starts at 'low' (for a day) instead of probing from the top again.
  V.noteGiveUp = function () {
    const p = store.get('view3dSlow', null), now = Date.now(), age = p ? now - (+p.at || 0) : 0;
    if (p && p.sess !== SESSION && age < MAX_AGE && age > -DAY) { store.set('view3dQ', 'off'); store.set('view3dSlow', null); return true; }
    store.set('view3dSlow', { sess: SESSION, at: now });
    if (store.get('view3dQ', null) !== 'off') store.set('view3dQ', { preset: 'low', at: now - MAX_AGE + DAY });
    return false;
  };
  V.reenable = function () { gaveUp = false; store.set('view3dQ', null); store.set('view3dStep', null); store.set('view3dSlow', null); syncButton(); };
  // Settings changed the 3D quality: Auto forgets the last probe (the next open probes again); a manual choice applies to an open 3D view at once
  V.setQuality = function (v) {
    if (v === 'auto' && store.get('view3dQ', null) !== 'off') { store.set('view3dQ', null); store.set('view3dStep', null); rememberedStep = false; }
    if (cur && cur.view && V.active && isPreset(v)) { const p = plan(planEnv()); if (p.start) { try { cur.view.setQuality(p.start); } catch (e) { /* ignore */ } camChip(); } }
  };
  V.available = function () {
    if (failed || gaveUp || !root.location || !/^https?:$/.test(root.location.protocol)) return false;
    if (!KOS.World || KOS.World.variant !== 'true') return false;
    if (perfLevel() < 1 || (nav.deviceMemory && nav.deviceMemory <= 2)) return false;
    if (settings().view3dOn === false || store.get('view3dQ', null) === 'off') return false;
    return predicate({ protocol: root.location.protocol, variant: KOS.World.variant, webgl2: webgl2(), perfLevel: perfLevel(), deviceMemory: nav.deviceMemory, failed });
  };
  // The whole eligibility table (view3d modes spec 10), pure: per family AND kind. A family is false until the step that draws its items; live (play and watch, M12)
  // is the family 'live' and only that. hasModel is static (a build-time list, never the lazy registry whose has() means "loaded"): every class step adds its id here with its model file (M2a: tera, ilca; M2b: zest, feva; M3: 29er, hboat, j70; M4: rib).
  const MODELS = ['opti', 'tera', 'ilca', 'zest', 'feva', '29er', 'hboat', 'j70', 'rib'];
  const FAMILY = { sail: { modes: ['sail'], kinds: ['free', 'rings', 'cleanup', 'timetrial'] }, race: { modes: ['race'] }, school: { modes: ['school'] }, dock: { modes: ['dock'] }, rib: { modes: ['rib'] }, halloween: { modes: ['halloween'] }, nav: { modes: ['nav'] }, soslag: { modes: ['soslag'] }, rowschool: { modes: ['rowschool'] }, live: { modes: ['race'] } };
  V.busy = () => !!(V.active || (cur && (cur.probing || cur.boot || cur.chip)));
  V.hasModel = id => MODELS.indexOf(id) >= 0;
  V.eligible = function (host, activity, family) {
    const a = activity || (host && host.activity) || {};
    if (!host) return false;
    if (!!(a.liveRace || host.live) !== (family === 'live')) return false; // a live race (play or watch) is the family 'live' and nothing else, and 'live' is never a single-player family (M12)
    const key = family || a.mode, f = Object.prototype.hasOwnProperty.call(FAMILY, key) ? FAMILY[key] : null;
    if (!f || f.modes.indexOf(a.mode) < 0) return false;
    if (f.kinds && f.kinds.indexOf((a.params || {}).kind) < 0) return false;
    let id = key === 'rib' ? 'rib' : (a.boat || host.boat); // the RIB missions are always the RIB (their feed adds the dinghies)
    if (key === 'live') { const lb = host.live && host.live.cfg && host.live.cfg.boat; id = lb && KOS.Boats && KOS.Boats.get && KOS.Boats.get(lb) ? lb : 'opti'; } // the room's class (race.js wantBoat), whatever the player's own boat is // the RIB missions are always the RIB (their feed adds the dinghies)
    if (key === 'rowschool') id = 'zest'; // any scenario: the player sails a dinghy (a Zest unless the player's own class fits) or the RIB, whatever the player's own boat is (rowschool.js prepare)
    if (key === 'soslag') id = 'hboat'; // the duel is always sailed in two H-boats, whatever the player's own boat is (soslag.js clsId)
    if (key === 'nav' && id === 'rib') id = 'opti'; // nav is a sailing lesson: the mode sails an Optimist (the H-boat on depth) when the player's own boat is the RIB (nav.js)
    if (id === 'rib' && key !== 'sail' && key !== 'dock' && key !== 'rib') return false; // M4: the RIB model is shown in sail free-sail; M6 opens it for dock; M7 for the RIB missions
    return V.hasModel(id);
  };
  const settings = () => { try { return KOS.Storage.settings(); } catch (e) { return {}; } };
  const FAMS = new WeakMap(); // family of each host object, set by offer() and read by attach()
  const curFamily = () => (cur && cur.family) || null;
  V.wanted = function (family) { const f = family || curFamily(), by = settings().view3dBy; return !!f && !!by && by[f] === true; };
  const CAMS = ['cockpit', 'chase', 'tv'];
  const feedOf = () => { try { return cur && cur.inst && cur.inst.view3dFeed ? cur.inst.view3dFeed() : null; } catch (e) { return null; } };
  // the cameras this run offers, in cycle order (feed.cam.allow filters the C key and the chip)
  const allowed = f => { const al = f && f.cam && Array.isArray(f.cam.allow) ? CAMS.filter(c => f.cam.allow.indexOf(c) >= 0) : CAMS; return al.length ? al : CAMS; };
  // an upright phone starts free sailing and races in the chase view (the phone layout is made for it: the boat above the thumb controls, water ahead); a pick the player made for the family wins
  const upright = () => { try { return document.body.classList.contains('phone-ui') && root.innerHeight > root.innerWidth; } catch (e) { return false; } };
  // stored per-family pick > feed.cam.default > the phone's chase > 'cockpit' (sail and race also read the legacy single view3dCam); always one of the allowed cameras
  V.cam = function () {
    const f = feedOf(), al = allowed(f), fam = curFamily(), st = settings();
    const mine = fam && st.view3dCamBy && st.view3dCamBy[fam];
    const rib = f && f.me && f.me.cls && f.me.cls.id === 'rib' ? 'chase' : null; // a RIB (M4) starts in the chase view (from the helm the hull is hardly seen); a pick the player made for this family still wins
    const ph = (fam === 'sail' || fam === 'race') && (!st.view3dCam || st.view3dCam === 'cockpit') && upright() ? 'chase' : null; // 'cockpit' is also the stored default of the legacy field, so it is no pick
    let c = mine || (f && f.cam && f.cam.default) || rib || ph || ((fam === 'sail' || fam === 'race' || !fam) ? st.view3dCam : null) || 'cockpit';
    if (CAMS.indexOf(c) < 0) c = 'cockpit';
    return al.indexOf(c) >= 0 ? c : (f && f.cam && al.indexOf(f.cam.default) >= 0 ? f.cam.default : al[0]);
  };
  V.setCam = function (id) {
    if (CAMS.indexOf(id) < 0 || allowed(feedOf()).indexOf(id) < 0) return; // a camera the run does not offer (live play has no TV, the big screen no cockpit) is never taken or stored
    const fam = curFamily();
    try {
      const patch = {};
      if (fam) patch.view3dCamBy = Object.assign({}, settings().view3dCamBy, { [fam]: id });
      if (!fam || fam === 'sail' || fam === 'race') patch.view3dCam = id; // an older build on a synced device keeps its camera
      KOS.Storage.saveSettings(patch);
    } catch (e) { /* storage blocked */ }
    if (cur && cur.view) { try { cur.view.setCamera(id); } catch (e) { /* ignore */ } }
    camChip();
  };
  // The ⋯ menu's Visning / Kamera rows (js/ui/app.js). why: null when 3D can be chosen, else the key suffix of view3d.why.* (the first reason that applies).
  V.reason = function (host, activity) {
    const http = !!root.location && /^https?:$/.test(root.location.protocol);
    if (!http) return 'web';
    if (!KOS.World || KOS.World.variant !== 'true') return 'map';
    if (!webgl2()) return 'webgl';
    if (settings().view3dOn === false) return 'off';
    if (failed) return 'failed';
    if (gaveUp || store.get('view3dQ', null) === 'off' || perfLevel() < 1 || (nav.deviceMemory && nav.deviceMemory <= 2)) return 'weak';
    const fam = host && FAMS.get(host);
    if (!fam || !V.eligible(host, activity, fam)) return 'activity';
    return null;
  };
  /** The game waits (app.js runs no step) while a remembered 3D view is still loading: nothing is on screen yet. Never in a live race. */
  V.holding = () => !!(cur && cur.boot && !cur.live && !V.active);
  V.pending = () => !!(cur && (cur.boot || cur.chip || cur.probing));
  V.menuState = function (host, activity) {
    const why = V.reason(host, activity), is3d = !!(V.active || V.pending());
    return { is3d, why, cams: is3d ? allowed(feedOf()) : [], cam: V.cam(), map: is3d ? V.mapOn() : null, gyro: is3d && V.gyroAvail() && V.cam() === 'cockpit' ? V.gyroOn() : null };
  };
  // look by moving the phone: offered on phones with a motion API in the cockpit camera. setGyro(true) must run inside the tap (iOS asks for permission there).
  V.gyroAvail = () => { try { return doc.body.classList.contains('phone-ui') && typeof root.DeviceOrientationEvent !== 'undefined' && root.isSecureContext !== false; } catch (e) { return false; } };
  V.gyroOn = () => gyroWant;
  V.setGyro = function (on) {
    const view = cur && cur.view;
    if (!on) { gyroWant = false; if (view && view.setGyro) view.setGyro(false); return Promise.resolve(false); }
    const DOE = root.DeviceOrientationEvent, ask = DOE && typeof DOE.requestPermission === 'function' ? DOE.requestPermission() : Promise.resolve('granted');
    return Promise.resolve(ask).then(r => {
      if (r !== 'granted') { gyroWant = false; toast('view3d.gyro.denied', 'warn'); return false; }
      gyroWant = true; const v = cur && cur.view; if (v && v.setGyro) v.setGyro(true); toast('view3d.gyro.on', 'info');
      // a browser with the API but no sensor (a desktop, some tablets) never sends a reading: turn it off again and say so
      setTimeout(() => { const w = cur && cur.view; if (gyroWant && w && w.gyroOn && !w.gyroReadings) { V.setGyro(false); toast('view3d.gyro.none', 'warn'); } }, 1500);
      return true;
    }, () => { gyroWant = false; toast('view3d.gyro.denied', 'warn'); return false; });
  };
  // Visning in the ⋯ menu: a flat choice (Ovenfra / Skrå / Auto = settings.tilt off / on / auto) switches 3D off for this family and is remembered like any 3D choice
  V.leave3d = function () { if (cur && (V.active || V.pending())) V.set(false); else remember(false); };
  V.nextCam = function () { const al = allowed(feedOf()); const next = al[(al.indexOf(V.cam()) + 1) % al.length]; V.setCam(next); return next; };
  V.quality = function () { return cur && cur.view && cur.view.preset || plan(planEnv()).start; };
  // the preset a player can be told about now: the one in use, a manual choice, or a fresh probe result (null while Auto has still to probe)
  V.qualityNow = function () { if (cur && cur.view && V.active) return cur.view.preset; const p = plan(planEnv()); return p.start && !p.probe ? p.start : null; };
  Object.defineProperty(V, 'probing', { get() { return !!(cur && cur.probing); } });

  const toast = (key, kind) => { try { KOS.UI.toast(t(key), { kind: kind || 'info', icon: 'cube', ms: 4200 }); } catch (e) { /* optional */ } };
  // the ONE writer of the remembered choice (activate() and set(false) go through it; close() writes nothing: a mode ending must not forget the choice).
  // Writes view3dBy[family]; the legacy boolean view3d only for sail and race, so an older build on a synced device keeps working.
  const remember = on => {
    const fam = curFamily();
    if (!fam) return;
    try {
      const patch = { view3dBy: Object.assign({}, settings().view3dBy, { [fam]: !!on }) };
      if (fam === 'sail' || fam === 'race') patch.view3d = !!on;
      KOS.Storage.saveSettings(patch);
    } catch (e) { /* storage blocked */ }
  };
  // The button offer a mode asks for instead of copy-pasting the hooks (spec 3.3). Call it before KOS.Input.attach; put extraButton LAST in extraButtons.
  const toggle = () => V.set(!V.active);
  V.offer = function (host, activity, family) {
    if (host && typeof host === 'object') FAMS.set(host, family);
    return {
      on: !!(V.available() && V.eligible(host, activity, family)),
      extraButton: { id: 'view3d', icon: 'cube', labelKey: 'view3d.btn.aria', key: 'V' },
      menuItem: { id: 'view3d', icon: 'cube', labelKey: 'view3d.btn.aria', show: () => V.available(), on: () => V.active, run: toggle },
      bind(ctrl) { ctrl.on('view3d', toggle); },
    };
  };

  // ---------------------------------------------------------------- button / chip
  function syncButton() {
    const on = V.active;
    try { cur && cur.inst && cur.inst.ctrl && cur.inst.ctrl.highlight('view3d', on); } catch (e) { /* ignore */ }
    const btn = doc && doc.querySelector('#play-layer [data-btn="view3d"]'); // the .kc button, or rowschool's round chip
    if (btn) btn.style.display = on || V.available() ? '' : 'none'; // given up on or switched off mid-session: the button goes away
    const b = btn && btn.querySelector('b');
    if (b && doc.body) b.textContent = t(doc.body.hasAttribute('data-v3d') ? 'view3d.btn.off' : 'view3d.btn.on'); // the button names where a tap takes you (reads body[data-v3d], set while a 3D session is up, also while it is suspended)
  }
  function chip(host, on) {
    if (!on) { if (cur && cur.chip) { cur.chip.remove(); cur.chip = null; } return; }
    const el = doc.createElement('div');
    el.className = 'v3d-chip'; el.setAttribute('role', 'status'); el.textContent = t('view3d.loading');
    host.layer.appendChild(el);
    if (cur) cur.chip = el;
  }

  // the camera chip (spec 10): a small pill at the bottom centre while 3D is up; a tap cycles cockpit > chase > TV
  function camChip() {
    if (!cur) return;
    if (!V.active) { if (cur.camChip) { cur.camChip.remove(); cur.camChip = null; } return; }
    if (!cur.camChip) {
      const b = doc.createElement('button');
      b.type = 'button'; b.className = 'v3d-camchip';
      b.setAttribute('aria-label', t('view3d.cam.aria'));
      b.addEventListener('pointerdown', e => e.stopPropagation());
      b.addEventListener('click', () => { const n = V.nextCam(); toast('view3d.cam.' + n, 'info'); });
      cur.host.layer.appendChild(b);
      cur.camChip = b;
    }
    const q = cur.view && cur.view.preset;
    cur.camChip.textContent = t('view3d.cam.' + V.cam()) + (q ? ' · ' + t('view3d.q.' + q) : ''); // camera name and the 3D quality in use
    // a phone: only a notice, for about 2 s after the 3D view opens or the camera or quality changes (the camera is chosen in the ⋯ menu); the desktop keeps the chip (no menu there)
    if (doc.body.classList.contains('phone-ui')) {
      cur.camChip.classList.remove('v3d-off');
      clearTimeout(cur.camChipT);
      const mine = cur.camChip;
      cur.camChipT = setTimeout(() => mine.classList.add('v3d-off'), 2000);
    }
  }
  // text for the player's float texts ("Mark 1 - 2nd", "Plane!") that the mode's floatText hands over while 3D is up (spec 11.2)
  V.text = function (str, color, x, y) { if (V.active && cur && cur.view && cur.view.text) { try { cur.view.text(str, color, x, y); } catch (e) { /* cosmetic */ } } };
  // is the corner map showing (the ••• menu's Kort row); false until the view exists
  V.mapOn = function () { if (cur && cur.view && cur.view.mapOn) { try { return !!cur.view.mapOn(); } catch (e) { /* cosmetic */ } } return false; };
  V.toggleMap = function () { if (V.active && cur && cur.view && cur.view.toggleMap) { try { return cur.view.toggleMap(); } catch (e) { /* cosmetic */ } } return null; };

  // ---------------------------------------------------------------- loading
  function load() {
    if (mod) return Promise.resolve(mod);
    if (!loading) {
      const u = new URL('../../view3d/index.js', SRC); if (loadTry) u.searchParams.set('r', String(loadTry));
      loading = import(u.href).then(m => { mod = m; return m; }, e => { loading = null; loadTry++; throw e; });
    }
    return loading;
  }

  function fail(reason, err) {
    if (reason !== 'load') failed = true; // this session only, never persisted. A failed download is not: the button stays, and the next tap tries again (online again)
    if (root.console && err) console.warn('[KOS.View3D] ' + reason, err);
    close(true);
    toast(reason === 'load' ? 'view3d.err.load' : 'view3d.err.unsupported', 'warn');
  }

  // The family comes from offer() (stored against the host); the feed's own `family` is the fallback; 'sail' the last resort.
  V.attach = function (inst, host) {
    let fam = host && FAMS.get(host);
    if (!fam) { try { const f = inst.view3dFeed && inst.view3dFeed(); fam = f && f.family; } catch (e) { /* ignore */ } }
    cur = { inst, host, family: fam || 'sail', view: null, canvas: null, chip: null, camChip: null, token: 0, boot: false, suspended: false, live: !!(host && host.live) };
    syncButton();
    if (V.wanted(cur.family) && V.available()) { // the mode attaches only when it found itself eligible
      // remembered choice: the 2D canvas is never drawn first. frame() claims the frame (draws nothing) until the bundle is up or has failed.
      // Never in a live race (M12): there 2D keeps drawing until V.active, so a slow or failed load can not blank a race.
      if (!cur.live) {
        cur.boot = true;
        const sp = doc.getElementById('screen-play'); if (sp) sp.classList.add('v3d');
        // a slow download (club Wi-Fi after an update) must not hold the game on an empty screen: after BOOT_MAX the 2D map draws and play goes on, 3D keeps loading behind the chip
        const mine = cur; setTimeout(() => { if (cur === mine && mine.boot && !V.active && !mine.probing) { mine.boot = false; const s2 = doc.getElementById('screen-play'); if (s2) s2.classList.remove('v3d'); back2d(); } }, BOOT_MAX);
      }
      V.set(true);
    }
  };

  V.set = function (on) {
    if (!cur) return Promise.resolve(false);
    if (!on) { remember(false); close(false); return Promise.resolve(false); }
    if (V.active || cur.chip) return Promise.resolve(V.active);
    if (!V.available()) { toast('view3d.err.unsupported', 'warn'); return Promise.resolve(false); }
    const mine = cur, token = ++mine.token;
    chip(mine.host, true);
    // the models this run needs are loaded BEFORE create() (create is synchronous): feed.classes, else the classes of feed.boats
    const pre = m => {
      if (typeof m.preload !== 'function') return m;
      let ids = [];
      try {
        const f = mine.inst.view3dFeed();
        ids = f && Array.isArray(f.classes) ? f.classes : ((f && f.boats) || []).map(b => b && b.cls && b.cls.id);
      } catch (e) { /* the generic model stands in */ }
      ids = ids.filter((x, i) => x && ids.indexOf(x) === i);
      return Promise.resolve(m.preload(ids)).then(() => m, () => m); // a class that will not load falls back to the generic model
    };
    return load().then(pre).then(m => {
      if (cur !== mine || mine.token !== token) return false; // the mode ended (or the player tapped 2D) while we loaded
      const canvas = doc.createElement('canvas');
      canvas.id = 'view3d-canvas';
      const gc = doc.getElementById('game-canvas');
      gc.parentNode.insertBefore(canvas, gc.nextSibling);
      mine.canvas = canvas;
      const lvl = perfLevel(), pl = plan(planEnv());
      if (!pl.start) { canvas.remove(); mine.canvas = null; chip(mine.host, false); mine.boot = false; toast('view3d.err.unsupported', 'warn'); return false; }
      // the GPU probe (Q1): the first frames at the highest allowed preset decide; the Loading chip stays up until then and the 3D canvas shows
      const probing = pl.probe && !(root.__KOS_V3D_TEST && !root.__KOS_V3D_PROBE);
      try {
        mine.view = m.create(mine.host, () => mine.inst.view3dFeed(), {
          canvas, preset: pl.start, camera: V.cam(),
          windArrow: () => { const sc = mine.inst && mine.inst.scene; return !sc || sc.showWindArrow !== false; }, // the 2D setting: a mode that hides its wind arrow hides the 3D one
          preserveDrawingBuffer: !!root.__KOS_V3D_TEST, probe: probing,
          sharp: sharpMem && sharpMem.id === pl.start ? sharpMem.dpr : undefined,
          onSharp: (id, dpr) => { sharpMem = { id, dpr }; },
          onProbe: id => {
            if (cur !== mine || !mine.probing) return;
            mine.probing = false;
            if (pl.mode === 'auto') store.set('view3dQ', { preset: id, at: Date.now() });
            const done = mine.resolve; mine.resolve = null;
            if (done) done(activate(mine, lvl));
          },
          // the FPS governor (quality.js) stepped down: remembered only by the two-sessions rule, never over a manual choice
          onQuality: id => { if (planEnv().manual === 'auto' && !hashQ()) V.noteStep(id); toast('view3d.q.lowered', 'info'); camChip(); },
          onRaise: KOS.Perf && KOS.Perf.mobile ? null : () => camChip(),
          onHeld: id => { if (planEnv().manual === 'auto' && !hashQ()) V.noteHeld(id); },
          onGiveUp: reason => {
            if (reason === 'slow') { gaveUp = true; if (!hashQ()) V.noteGiveUp(); } else failed = true; // too slow even at 'low': off this session (on the device after a second session); a lost context: this session
            close(false); toast(reason === 'context' ? 'view3d.err.lost' : 'view3d.q.back2d', 'info');
          },
        });
      } catch (e) { canvas.remove(); mine.canvas = null; fail('create', e); return false; }
      mine.view.resize();
      if (gyroWant && mine.view.setGyro) mine.view.setGyro(true); // permission was given earlier this session
      // the shaders link in the background while the Loading chip shows (and the 2D map, unless 3D was remembered); the canvas stays hidden until its first frame
      canvas.style.visibility = 'hidden';
      const ready = () => {
        if (cur !== mine || mine.token !== token || !mine.view) return false; // closed while it was preparing: close() has destroyed the view
        canvas.style.visibility = '';
        mine.view.resize();
        if (!probing) { const up = activate(mine, lvl); V.frame(1); return up && V.active; } // drawn at once: behind an open menu the game is paused and no frame would come
        mine.probing = true; mine.boot = false;
        const sp = doc.getElementById('screen-play'); if (sp) sp.classList.add('v3d');
        return new Promise(res => { mine.resolve = res; });
      };
      return Promise.resolve(mine.view.prepare ? mine.view.prepare() : true).then(ready, e => { if (cur === mine && mine.token === token) fail('create', e); return false; });
    }, e => { if (cur === mine && mine.token === token) { chip(mine.host, false); fail('load', e); } return false; }); // a load the player already cancelled (tapped 2D) fails quietly
  };

  // the 3D view is up: chip gone, classes set, the choice remembered
  function activate(mine, lvl) {
    chip(mine.host, false);
    mine.boot = false; mine.probing = false;
    V.active = true;
    mine.suspended = false;
    doc.body.setAttribute('data-v3d', 'on');
    const sp = doc.getElementById('screen-play'); if (sp) sp.classList.add('v3d');
    remember(true);
    syncButton();
    camChip();
    if (lvl === 1 && !V.slowHinted) { V.slowHinted = true; toast('view3d.hint.slow', 'info'); }
    warm();
    return true;
  }

  // first successful open: ask the service worker to fetch every file under view3d/ into its own cache, so 3D also works offline
  // when the first open was at another quality preset (spec 15 point 5). Same-origin only, never at install or start-up.
  function warm() {
    if (warmed) return;
    const sw = nav.serviceWorker;
    if (!sw) return;
    if (!sw.controller) { // first visit: the worker does not control this page yet; warm once it claims us
      if (!warmWait) { warmWait = true; sw.addEventListener('controllerchange', () => { if (sw.controller) warm(); }, { once: true }); }
      return;
    }
    warmed = true;
    V.warm.state = 'running';
    sw.addEventListener('message', function onMsg(ev) {
      const d = ev.data || {};
      if (d.type !== 'view3d-warm') return;
      V.warm = { state: d.ok ? 'done' : 'error', n: d.n || 0, missed: d.missed || 0 };
      sw.removeEventListener('message', onMsg);
    });
    try { sw.controller.postMessage({ type: 'view3d-warm' }); } catch (e) { V.warm.state = 'error'; }
  }

  // ---------------------------------------------------------------- closing
  function close(failedOut) {
    if (!cur) return;
    cur.token++; // cancels a load in flight
    cur.boot = false;
    chip(cur.host, false);
    if (cur.camChip) { clearTimeout(cur.camChipT); cur.camChip.remove(); cur.camChip = null; }
    const wasActive = V.active || !!cur.probing;
    cur.probing = false;
    if (cur.resolve) { const r = cur.resolve; cur.resolve = null; r(false); }
    if (cur.view) { try { cur.view.destroy(); } catch (e) { /* already gone */ } cur.view = null; }
    if (cur.canvas) { cur.canvas.remove(); cur.canvas = null; }
    V.active = false; V.drawMs = 0;
    cur.suspended = false;
    doc.body.removeAttribute('data-v3d');
    const sp = doc.getElementById('screen-play'); if (sp) sp.classList.remove('v3d');
    if (wasActive) back2d();
    syncButton();
  }
  // the 2D scene did not run while 3D was up: snap its follow target to the player, size it (the app governor may have changed
  // Perf.level, and a hidden canvas had no size), and draw one frame before the canvas shows again
  function back2d() {
    const inst = cur && cur.inst;
    if (!inst || !inst.scene) return;
    try {
      if (inst.view3dReturn2D) inst.view3dReturn2D(); // the mode knows where its own 2D camera belongs (dock, rowschool, soslag, race watch)
      else if (inst.boat && inst.scene.follow) inst.scene.follow(inst.boat);
      if (inst.onResize) inst.onResize(); else inst.scene.resize(); // every path ends with a resize and one drawn frame
      inst.scene.render(0);
    } catch (e) { if (root.console) console.warn('[KOS.View3D] back to 2D', e); }
  }
  // feed.suspend (spec 4.4): 3D hands the frame to 2D without closing. The v3d class goes (so #game-canvas shows), body[data-v3d] says 'suspended' (css hides
  // the WebGL canvas and every 3D overlay: ribbon, minimap, camera chip, credit), and the 2D scene gets a valid camera. Resume re-adds the class, no reload.
  const suspendTold = {};
  function suspend(on) {
    if (!cur || cur.suspended === on) return;
    cur.suspended = on;
    const sp = doc.getElementById('screen-play');
    if (on) {
      if (sp) sp.classList.remove('v3d');
      doc.body.setAttribute('data-v3d', 'suspended');
      const sk = 'view3d.suspend.' + cur.family;
      if (!suspendTold[cur.family] && KOS.I18n && KOS.I18n.has && KOS.I18n.has(sk)) { suspendTold[cur.family] = true; toast(sk, 'info'); } // once per session: why the button reads 2D for a moment
      back2d();
    } else {
      if (sp) sp.classList.add('v3d');
      doc.body.setAttribute('data-v3d', 'on');
      try { cur.view.resize(); } catch (e) { /* next frame retries */ }
    }
  }

  V.detach = function () { if (!cur) return; close(false); cur = null; };

  // called from the mode's render(): true when 3D drew this frame
  V.frame = function (alpha) {
    if (V.holding()) return true; // remembered 3D is still loading: draw nothing rather than the 2D map first (never in a live race)
    if (!(V.active || (cur && cur.probing)) || !cur || !cur.view) return false;
    if (V.active) { const f = feedOf(); if (f && f.suspend) { suspend(true); return false; } if (cur.suspended) suspend(false); }
    const t0 = root.performance.now();
    try { const r = cur.view.frame(alpha) !== false; V.drawMs = root.performance.now() - t0; return r; } catch (e) { fail('frame', e); return false; } // never reaches App's crash screen
  };
  V.resize = function () { if (cur && cur.suspended) return; if ((V.active || (cur && cur.probing)) && cur && cur.view) { try { cur.view.resize(); } catch (e) { fail('frame', e); } } };

  // the app governor steps Perf.level: level 0 returns to 2D. Since Q1 a lower level no longer lowers the 3D preset on a desktop (3D has its own
  // quality choice and governor); a phone in Auto still follows it down (heat), and a manual or forced choice is never touched
  if (KOS.Events && KOS.Events.on) {
    KOS.Events.on('perf:tier', e => {
      if (!V.active || !cur || !cur.view) return;
      const lvl = e && e.level, next = presetFor(lvl);
      if (!next) { close(false); toast('view3d.q.back2d', 'info'); return; }
      const env = planEnv();
      if (!env.mobile || env.manual !== 'auto' || env.forced) return;
      if (RANK[next] < RANK[cur.view.preset]) { cur.view.setQuality(next); toast('view3d.q.lowered', 'info'); camChip(); }
    });
  }

  // C: camera (only while 3D is up). M (the 3D minimap) is handled with the 2D keys in app.js, so one press does one thing; V is the mode's extra button, T the penalty turn, L the laylines
  if (doc && doc.addEventListener) {
    doc.addEventListener('keydown', ev => {
      if (!V.active || (cur && cur.suspended) || ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const tg = ev.target && ev.target.tagName;
      if (tg === 'INPUT' || tg === 'TEXTAREA') return;
      if (ev.key === 'c' || ev.key === 'C') { toast('view3d.cam.' + V.nextCam(), 'info'); }
    });
  }

  KOS.View3D = V;
})(typeof window !== 'undefined' ? window : globalThis);
