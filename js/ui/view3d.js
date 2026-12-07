// KØS SEJL — js/ui/view3d.js
// KOS.View3D: the always-loaded facade of the first-person 3D view (design: docs/superpowers/specs/2026-12-06-view3d-design.md).
// Classic script, imports nothing, costs nothing until a player taps 3D: the three.js bundle (view3d/index.js, a separate directory the
// service worker caches lazily; never precached) is imported on the first tap. A mode instance (sail.js) draws with
//   if (!KOS.View3D || !KOS.View3D.frame(alpha)) scene.render(alpha);
// and calls KOS.View3D.attach(inst, host) at the end of create(), KOS.View3D.detach() first thing in destroy(), KOS.View3D.resize() in onResize().
//   inst.view3dFeed() -> {venue, wind, boats, me, course, marks, state, assist, clsId, t, hud}   read only, no copies
// API: available() capable() eligible(host, activity) wanted() attach(inst, host) set(on) frame(alpha) detach() quality() resize() active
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
      err: { load: '3D kunne ikke hentes. Prøv igen, når du har net.', unsupported: 'Din enhed kan ikke vise 3D.' },
      hint: { slow: '3D kan være langsomt på denne enhed.' },
      cam: { cockpit: 'Cockpit', chase: 'Følg båden', tv: 'TV', aria: 'Skift kamera' },
      map: { aria: 'Kort', next: 'Næste mærke' },
      q: { lowered: 'Billedkvalitet sænket for at holde farten oppe.', back2d: 'Tilbage til 2D, 3D var for tungt.', high: 'Høj', med: 'Mellem', low: 'Lav', auto: 'Auto', now: 'Nu: {q}' },
      credit: { osm: '© OpenStreetMap-bidragydere' },
      settings: { quality: '3D-kvalitet', qualitySub: 'Auto prøver din enhed af første gang du åbner 3D og vælger selv. Høj giver det flotteste vand.', label: '3D-visning tilgængelig', sub: 'Slå fra for at skjule 3D-knappen helt. Slå til igen, hvis 3D blev slået fra, fordi det var for tungt.' },
      credits: { title: '3D-visning', body: 'Tegnet med three.js (MIT). Kort og bygninger: © OpenStreetMap-bidragydere (ODbL).' },
      compass: { n: 'N', e: 'Ø', s: 'S', w: 'V', aria: 'Kompas' },
      trim: { aria: 'Skødetrim' },
    },
  });
  KOS.I18n.add('en', {
    view3d: {
      btn: { on: '3D', off: '2D', aria: 'Switch between 2D and 3D' },
      loading: 'Loading 3D...',
      err: { load: 'Could not load 3D. Try again when you are online.', unsupported: 'Your device can not show 3D.' },
      hint: { slow: '3D may be slow on this device.' },
      cam: { cockpit: 'Cockpit', chase: 'Chase', tv: 'TV', aria: 'Change camera' },
      map: { aria: 'Map', next: 'Next mark' },
      q: { lowered: 'Picture quality lowered to keep it smooth.', back2d: 'Back to 2D, 3D was too heavy.', high: 'High', med: 'Medium', low: 'Low', auto: 'Auto', now: 'Now: {q}' },
      credit: { osm: '© OpenStreetMap contributors' },
      settings: { quality: '3D quality', qualitySub: 'Auto tests your device the first time you open 3D and chooses for itself. High gives the best-looking water.', label: '3D view available', sub: 'Turn off to hide the 3D button completely. Turn on again if 3D was switched off because it was too heavy.' },
      credits: { title: '3D view', body: 'Drawn with three.js (MIT). Map and buildings: © OpenStreetMap contributors (ODbL).' },
      compass: { n: 'N', e: 'E', s: 'S', w: 'W', aria: 'Compass' },
      trim: { aria: 'Sail trim' },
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
  let gaveUp = false;            // the FPS governor gave up on 3D (view3dQ = 'off' is remembered per device)
  let gl2 = null;                // cached WebGL2 probe
  let mod = null, loading = null; // the bundle module, and the in-flight import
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
  const perfLevel = () => (KOS.Perf && typeof KOS.Perf.level === 'number' ? KOS.Perf.level : 3);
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
    if (rememberedStep) { store.set('view3dQ', { preset: id, at: Date.now() }); return; }
    const r = stepRule(store.get('view3dStep', null), id, SESSION, Date.now());
    store.set('view3dStep', r.rec);
    if (r.remember) { rememberedStep = true; store.set('view3dQ', { preset: r.remember, at: Date.now() }); }
  };
  // can this device show 3D at all (Settings shows the switch only then): the gate without the player's choice, the session flags or Perf
  V.capable = function () {
    const http = !!root.location && /^https?:$/.test(root.location.protocol), tr = !!KOS.World && KOS.World.variant === 'true';
    return predicate({ protocol: http ? root.location.protocol : '', variant: tr ? 'true' : '', webgl2: http && tr && webgl2(), perfLevel: 3, deviceMemory: nav.deviceMemory, failed: false });
  };
  V.reenable = function () { gaveUp = false; store.set('view3dQ', null); store.set('view3dStep', null); syncButton(); };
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
  // v1: the Optimist in free sailing and in races (never a live race, which also covers the watch role); rings, clean-up, time trial and school levels get no button
  V.eligible = function (host, activity) {
    const a = activity || (host && host.activity) || {};
    if (!host || a.liveRace || host.live) return false;
    if (a.mode === 'race') return (a.boat || host.boat) === 'opti';
    return host.boat === 'opti' && a.mode === 'sail' && (a.params || {}).kind === 'free';
  };
  const settings = () => { try { return KOS.Storage.settings(); } catch (e) { return {}; } };
  V.wanted = function () { return settings().view3d === true; };
  const CAMS = ['cockpit', 'chase', 'tv'];
  V.cam = function () { const c = settings().view3dCam; return CAMS.indexOf(c) >= 0 ? c : 'cockpit'; };
  V.setCam = function (id) {
    if (CAMS.indexOf(id) < 0) return;
    try { KOS.Storage.saveSettings({ view3dCam: id }); } catch (e) { /* storage blocked */ }
    if (cur && cur.view) { try { cur.view.setCamera(id); } catch (e) { /* ignore */ } }
    camChip();
  };
  V.nextCam = function () { const next = CAMS[(CAMS.indexOf(V.cam()) + 1) % CAMS.length]; V.setCam(next); return next; };
  V.quality = function () { return cur && cur.view && cur.view.preset || plan(planEnv()).start; };
  // the preset a player can be told about now: the one in use, a manual choice, or a fresh probe result (null while Auto has still to probe)
  V.qualityNow = function () { if (cur && cur.view && V.active) return cur.view.preset; const p = plan(planEnv()); return p.start && !p.probe ? p.start : null; };
  Object.defineProperty(V, 'probing', { get() { return !!(cur && cur.probing); } });

  const toast = (key, kind) => { try { KOS.UI.toast(t(key), { kind: kind || 'info', icon: 'cube', ms: 4200 }); } catch (e) { /* optional */ } };
  const remember = on => { try { KOS.Storage.saveSettings({ view3d: !!on }); } catch (e) { /* storage blocked */ } };

  // ---------------------------------------------------------------- button / chip
  function syncButton() {
    const on = V.active;
    try { cur && cur.inst && cur.inst.ctrl && cur.inst.ctrl.highlight('view3d', on); } catch (e) { /* ignore */ }
    const btn = doc && doc.querySelector('.kc [data-btn="view3d"]');
    if (btn) btn.style.display = on || V.available() ? '' : 'none'; // given up on or switched off mid-session: the button goes away
    const b = btn && btn.querySelector('b');
    if (b) b.textContent = t(on ? 'view3d.btn.off' : 'view3d.btn.on'); // the button names where a tap takes you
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
  }
  // text for the player's float texts ("Mark 1 - 2nd", "Plane!") that the mode's floatText hands over while 3D is up (spec 11.2)
  V.text = function (str, color, x, y) { if (V.active && cur && cur.view && cur.view.text) { try { cur.view.text(str, color, x, y); } catch (e) { /* cosmetic */ } } };
  V.toggleMap = function () { if (V.active && cur && cur.view && cur.view.toggleMap) { try { return cur.view.toggleMap(); } catch (e) { /* cosmetic */ } } return null; };

  // ---------------------------------------------------------------- loading
  function load() {
    if (mod) return Promise.resolve(mod);
    if (!loading) {
      loading = import(new URL('../../view3d/index.js', SRC).href).then(m => { mod = m; return m; }, e => { loading = null; throw e; });
    }
    return loading;
  }

  function fail(reason, err) {
    failed = true; // this session only, never persisted
    if (root.console && err) console.warn('[KOS.View3D] ' + reason, err);
    close(true);
    toast(reason === 'load' ? 'view3d.err.load' : 'view3d.err.unsupported', 'warn');
  }

  V.attach = function (inst, host) {
    cur = { inst, host, view: null, canvas: null, chip: null, camChip: null, token: 0, boot: false };
    syncButton();
    if (V.wanted() && V.available()) { // the mode attaches only when it found itself eligible
      // remembered choice: the 2D canvas is never drawn first. frame() claims the frame (draws nothing) until the bundle is up or has failed
      cur.boot = true;
      const sp = doc.getElementById('screen-play'); if (sp) sp.classList.add('v3d');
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
    return load().then(m => {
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
          canvas, preset: pl.start, camera: V.cam(), preserveDrawingBuffer: !!root.__KOS_V3D_TEST, probe: probing,
          onProbe: id => {
            if (cur !== mine || !mine.probing) return;
            mine.probing = false;
            if (pl.mode === 'auto') store.set('view3dQ', { preset: id, at: Date.now() });
            const done = mine.resolve; mine.resolve = null;
            if (done) done(activate(mine, lvl));
          },
          // the FPS governor (quality.js) stepped down: remembered only by the two-sessions rule, never over a manual choice
          onQuality: id => { if (planEnv().manual === 'auto' && !hashQ()) V.noteStep(id); toast('view3d.q.lowered', 'info'); camChip(); },
          onGiveUp: reason => {
            if (reason === 'slow') { gaveUp = true; store.set('view3dQ', 'off'); } else failed = true; // too slow even at 'low': off on this device; a lost context: this session
            close(false); toast('view3d.q.back2d', 'info');
          },
        });
      } catch (e) { canvas.remove(); mine.canvas = null; fail('create', e); return false; }
      mine.view.resize();
      if (!probing) return activate(mine, lvl);
      mine.probing = true; mine.boot = false;
      const sp = doc.getElementById('screen-play'); if (sp) sp.classList.add('v3d');
      return new Promise(res => { mine.resolve = res; });
    }, e => { if (cur === mine) { chip(mine.host, false); fail('load', e); } return false; });
  };

  // the 3D view is up: chip gone, classes set, the choice remembered
  function activate(mine, lvl) {
    chip(mine.host, false);
    mine.boot = false; mine.probing = false;
    V.active = true;
    doc.body.classList.add('v3d-on');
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
    if (cur.camChip) { cur.camChip.remove(); cur.camChip = null; }
    const wasActive = V.active || !!cur.probing;
    cur.probing = false;
    if (cur.resolve) { const r = cur.resolve; cur.resolve = null; r(false); }
    if (cur.view) { try { cur.view.destroy(); } catch (e) { /* already gone */ } cur.view = null; }
    if (cur.canvas) { cur.canvas.remove(); cur.canvas = null; }
    V.active = false; V.drawMs = 0;
    doc.body.classList.remove('v3d-on');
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
      if (inst.boat && inst.scene.follow) inst.scene.follow(inst.boat);
      if (inst.onResize) inst.onResize(); else inst.scene.resize();
      inst.scene.render(0);
    } catch (e) { if (root.console) console.warn('[KOS.View3D] back to 2D', e); }
  }

  V.detach = function () { if (!cur) return; close(false); cur = null; };

  // called from the mode's render(): true when 3D drew this frame
  V.frame = function (alpha) {
    if (cur && cur.boot && !V.active) return true; // remembered 3D is still loading: draw nothing rather than the 2D map first
    if (!(V.active || (cur && cur.probing)) || !cur || !cur.view) return false;
    const t0 = root.performance.now();
    try { const r = cur.view.frame(alpha) !== false; V.drawMs = root.performance.now() - t0; return r; } catch (e) { fail('frame', e); return false; } // never reaches App's crash screen
  };
  V.resize = function () { if ((V.active || (cur && cur.probing)) && cur && cur.view) { try { cur.view.resize(); } catch (e) { fail('frame', e); } } };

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

  // C: camera, M: map (only while 3D is up); V is the mode's extra button, T the penalty turn, L the laylines
  if (doc && doc.addEventListener) {
    doc.addEventListener('keydown', ev => {
      if (!V.active || ev.repeat || ev.ctrlKey || ev.metaKey || ev.altKey) return;
      const tg = ev.target && ev.target.tagName;
      if (tg === 'INPUT' || tg === 'TEXTAREA') return;
      if (ev.key === 'c' || ev.key === 'C') { toast('view3d.cam.' + V.nextCam(), 'info'); }
      else if (ev.key === 'm' || ev.key === 'M') V.toggleMap();
    });
  }

  KOS.View3D = V;
})(typeof window !== 'undefined' ? window : globalThis);
