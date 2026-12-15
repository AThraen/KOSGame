// KØS SEJL — js/ui/hub.js
// KOS.Hub: the illustrated, animated harbor map (Svanemøllebugten · Svaneknoppen · Kalkbrænderiløbet · Øresund).
//   KOS.Hub.mount(sectionEl)  build the screen into a section (idempotent; re-mount refreshes)
//   KOS.Hub.unmount()         tear down listeners/animations
//   KOS.Hub.refresh()         re-read stars / profile / language
//   KOS.Hub.areas             [{id, icon, color, minStars, anchor}], KOS.Hub.isAreaUnlocked(id), KOS.Hub.areaLockStars(id)
// The map is drawn from KOS.World geometry through a gentle "fisheye" projection centred on the club, so the
// little club basin is big and tappable while the far Sound is still on the map. Pins are HTML (constant size).
(function (root) {
  const KOS = (root.KOS = root.KOS || {});

  // ------------------------------------------------------------------ strings
  const STR = {
    da: {
      hub: {
        title: 'Havnekortet',
        loc: { club: 'Klubhuset', school: 'Sejlerskolen', bay: 'Bugten', race: 'Kapsejladsbanen', rules: 'Vigeregelskolen', nav: 'Sejlrenden', pier: 'Broen', rib: 'RIB-pontonen' },
        sub: { club: 'Rigning · knob · quiz', school: 'Lær at sejle', bay: 'Fri sejlads', race: 'Ude på Øresund', rules: 'Hvem skal vige?', nav: 'Mærker & søkort', pier: 'Læg til og fra', rib: 'Trænerbåd-missioner' },
        stars: '{have}/{max}',
        locked: 'Låst',
        needStars: '{n} ★',
        lockedToast: 'Saml {n} stjerner mere for at låse {name} op! ⭐',
        liveLockedTitle: 'Kapsejladsbanen er låst', liveLockedBody: 'Men du kan altid sejle Live-kapsejlads mod dine venner!', liveLockedGo: 'Live-kapsejlads',
        soon: 'Kommer snart',
        new: 'NY',
        garage: 'Sejlerpas',
        settings: 'Indstillinger',
        profile: 'Din profil',
        sailor: 'Sejler',
        hello: 'Ahoj, {name}!',
        totalStars: 'Stjerner i alt',
        next: 'Næste udfordring',
        play: 'Sejl!',
        hint: 'Træk i kortet for at kigge rundt · tryk på et sted',
        swipeTip: 'Swipe på kortet – der er flere steder at sejle!',
        zoomIn: 'Zoom ind', zoomOut: 'Zoom ud', recenter: 'Tilbage til klubben',
        places: 'Alle steder', placesTitle: 'Hvor vil du hen?', startHere: 'Start her', close: 'Luk',
        wind: 'Vind {w} fra {dir}',
        level: 'Niveau {n}', toNext: '{n} XP til næste niveau',
        rank: ['Ælling', 'Letmatros', 'Matros', 'Bådsmand', 'Styrmand', 'Skipper', 'Kaptajn', 'Admiral'],
        dirs: ['N', 'NØ', 'Ø', 'SØ', 'S', 'SV', 'V', 'NV'],
      },
    },
    en: {
      hub: {
        title: 'Harbour map',
        loc: { club: 'Clubhouse', school: 'Sailing School', bay: 'The Bay', race: 'Race Course', rules: 'Right-of-Way School', nav: 'The Channel', pier: 'The Pier', rib: 'RIB Pontoon' },
        sub: { club: 'Rigging · knots · quiz', school: 'Learn to sail', bay: 'Free sailing', race: 'Out on the Øresund', rules: 'Who gives way?', nav: 'Marks & charts', pier: 'Docking practice', rib: 'Coach-boat missions' },
        stars: '{have}/{max}',
        locked: 'Locked',
        needStars: '{n} ★',
        lockedToast: 'Collect {n} more stars to unlock {name}! ⭐',
        liveLockedTitle: 'The race course is locked', liveLockedBody: 'But you can always do Live racing against your friends!', liveLockedGo: 'Live racing',
        soon: 'Coming soon',
        new: 'NEW',
        garage: 'Sailing passport',
        settings: 'Settings',
        profile: 'Your profile',
        sailor: 'Sailor',
        hello: 'Ahoy, {name}!',
        totalStars: 'Total stars',
        next: 'Next challenge',
        play: 'Sail!',
        hint: 'Drag the map to look around · tap a place',
        swipeTip: 'Swipe the map – there are more places to sail!',
        zoomIn: 'Zoom in', zoomOut: 'Zoom out', recenter: 'Back to the club',
        places: 'All places', placesTitle: 'Where to?', startHere: 'Start here', close: 'Close',
        wind: 'Wind {w} from {dir}',
        level: 'Level {n}', toNext: '{n} XP to the next level',
        rank: ['Duckling', 'Deckhand', 'Sailor', 'Bosun', 'First Mate', 'Skipper', 'Captain', 'Admiral'],
        dirs: ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'],
      },
    },
  };
  // arrays are stored as indexed keys (hub.rank.0 …) by the flattening i18n
  function flatArrays(o) {
    const out = {};
    for (const k in o) {
      const v = o[k];
      if (Array.isArray(v)) v.forEach((s, i) => { out[k + '.' + i] = s; });
      else if (v && typeof v === 'object') out[k] = flatArrays(v);
      else out[k] = v;
    }
    return out;
  }
  if (KOS.I18n) { KOS.I18n.add('da', flatArrays(STR.da)); KOS.I18n.add('en', flatArrays(STR.en)); }
  function t(key, vars) {
    if (KOS.t) { const s = KOS.t(key, vars); if (s !== key) return s; }
    const lang = (KOS.I18n && KOS.I18n.lang) || 'da';
    let s = key.split('.').reduce((o, k) => (o && o[k] !== undefined ? o[k] : undefined), STR[lang] || STR.da);
    if (s === undefined) return key;
    return String(s).replace(/\{(\w+)\}/g, (m, k) => (vars && vars[k] !== undefined ? vars[k] : m));
  }
  const esc = (s) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  // ------------------------------------------------------------------ areas
  const ICONS = {
    club: '<path d="M3.5 11.2 12 4.5l8.5 6.7"/><path d="M5.5 10v9.5h13V10"/><path d="M10 19.5v-5h4v5"/><path d="M15.5 4.5v3"/>',
    school: '<path d="M2 9.5 12 5l10 4.5L12 14z"/><path d="M6 11.5v4.2c3.3 2.6 8.7 2.6 12 0v-4.2"/><path d="M22 9.5v5.5"/>',
    bay: '<path d="M12 3v14"/><path d="M12 4c4.2 3 6.4 7.6 6.4 12H12"/><path d="M10.6 6.5C8 9 6.4 12.4 6.4 16h4.2"/><path d="M3 18.5h18c-1 1.6-2.6 2.5-4.3 2.5H7.3C5.6 21 4 20.1 3 18.5z"/>',
    race: '<path d="M7.5 4h9v5a4.5 4.5 0 0 1-9 0z"/><path d="M7.5 6H4.5a3 3 0 0 0 3.3 4"/><path d="M16.5 6h3a3 3 0 0 1-3.3 4"/><path d="M12 13.5v3.5"/><path d="M8.5 20.5h7"/><path d="M9.5 17h5v3.5h-5z"/>',
    rules: '<path d="M12 3.2 21.5 19.5h-19z"/><path d="M12 9.5v4.5"/><path d="M12 16.8v.2"/>',
    nav: '<circle cx="12" cy="12" r="9"/><path d="m15.6 8.4-2.2 5-5 2.2 2.2-5z"/><path d="M12 3v1.8M12 19.2V21M3 12h1.8M19.2 12H21"/>',
    pier: '<circle cx="12" cy="5" r="2"/><path d="M12 7v13.5"/><path d="M8 10.5h8"/><path d="M4.8 13.5c.3 4.2 3.3 7 7.2 7s6.9-2.8 7.2-7"/><path d="m3 15.3 1.8-1.8 1.8 1.8M17.4 15.3l1.8-1.8 1.8 1.8"/>',
    rib: '<path d="M2.5 14.5h16.2l2.8-2.8"/><path d="M4 14.5 6 18h11.3c2 0 3.4-1.3 4.2-3.5"/><path d="M9.5 14.5v-4.5h4.2l2 4.5"/><path d="M11 10V6.8"/>',
    star: '<path d="m12 2.8 2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z"/>',
    gear: '<circle cx="12" cy="12" r="3.2"/><path d="M19.4 13.5a7.6 7.6 0 0 0 0-3l2-1.6-2-3.4-2.4 1a7.4 7.4 0 0 0-2.6-1.5L14 2.5h-4l-.4 2.5A7.4 7.4 0 0 0 7 6.5l-2.4-1-2 3.4 2 1.6a7.6 7.6 0 0 0 0 3l-2 1.6 2 3.4 2.4-1a7.4 7.4 0 0 0 2.6 1.5l.4 2.5h4l.4-2.5a7.4 7.4 0 0 0 2.6-1.5l2.4 1 2-3.4z"/>',
    passport: '<rect x="4.5" y="2.8" width="15" height="18.4" rx="2.2"/><circle cx="12" cy="10" r="3.4"/><path d="M8.5 16.8h7"/>',
    lock: '<rect x="5" y="10.5" width="14" height="10" rx="2.2"/><path d="M8 10.5V7.8a4 4 0 0 1 8 0v2.7"/>',
    list: '<path d="M8 6.5h12M8 12h12M8 17.5h12"/><path d="M4 6.5h.01M4 12h.01M4 17.5h.01"/>',
    plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>',
    home: '<path d="M12 3v3M12 18v3M3 12h3M18 12h3"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.3"/>',
    play: '<path d="M8 5.5v13l10.5-6.5z"/>',
  };
  const icon = (name, cls) => `<svg class="hub-ico ${cls || ''}" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name] || ICONS.bay}</svg>`;

  // hub map placement lives in the world data (KOS.World anchors 'hub.*'), read when the map is built, never at file load
  const HA = (name) => KOS.World.anchor('global', 'hub.' + name);
  // anchor = world point (m) the pin points at; off = pin offset in map px from the anchor (for crowded spots, hub.areaOff)
  const AREAS = [
    { id: 'club', icon: 'club', color: '#ff8a3d', minStars: 0, anchor: 'club', get off() { return HA('areaOff.club'); } },
    { id: 'pier', icon: 'pier', color: '#4aa8ff', minStars: 2, anchor: 'pier', get off() { return HA('areaOff.pier'); } },
    { id: 'rib', icon: 'rib', color: '#ff5a36', minStars: 20, anchor: 'rib', get off() { return HA('areaOff.rib'); } },
    { id: 'school', icon: 'school', color: '#2fd0c3', minStars: 0, anchor: 'school', get off() { return HA('areaOff.school'); } },
    { id: 'bay', icon: 'bay', color: '#3ee08f', minStars: 0, anchor: 'bay', get off() { return HA('areaOff.bay'); } },
    { id: 'rules', icon: 'rules', color: '#a77bff', minStars: 2, anchor: 'rules', get off() { return HA('areaOff.rules'); } },
    { id: 'nav', icon: 'nav', color: '#18c06a', minStars: 6, anchor: 'nav', get off() { return HA('areaOff.nav'); } },
    { id: 'race', icon: 'race', color: '#ffc845', minStars: 4, anchor: 'race', get off() { return HA('areaOff.race'); } },
  ];

  function totalStars() { try { return KOS.Storage ? KOS.Storage.totalStars() : 0; } catch (e) { return 0; } }
  function unlockAll() { try { return !!(KOS.Storage && KOS.Storage.settings().unlockAll); } catch (e) { return false; } }
  function areaLockStars(id) {
    const a = AREAS.find(q => q.id === id);
    if (!a || unlockAll()) return 0;
    return Math.max(0, a.minStars - totalStars());
  }
  function isAreaUnlocked(id) { return areaLockStars(id) === 0; }
  function areaStars(id) {
    if (KOS.Activities && KOS.Activities.areaStars) { try { return KOS.Activities.areaStars(id); } catch (e) { /* ignore */ } }
    return { have: 0, max: 0, count: 0 };
  }
  function areaHasNew(id) {
    if (!KOS.Activities || !KOS.Storage) return false;
    try {
      return KOS.Activities.byArea(id).some(a => KOS.Activities.isUnlocked(a.id) && !KOS.Storage.progress(a.id).plays);
    } catch (e) { return false; }
  }
  function firstLessonDone() {
    try { return !!(KOS.Storage && KOS.Storage.progress('school.steer').done); } catch (e) { return true; }
  }
  function nextActivity() {
    if (!KOS.Activities || !KOS.Storage) return null;
    try {
      if (KOS.App && KOS.App.suggest) return KOS.App.suggest();
      const all = KOS.Activities.list().filter(a => isAreaUnlocked(a.area) && KOS.Activities.isUnlocked(a.id));
      return all.find(a => !KOS.Storage.progress(a.id).plays) || all.find(a => KOS.Storage.progress(a.id).stars < 3) || null;
    } catch (e) { return null; }
  }

  // ------------------------------------------------------------------ projection (world m → map px)
  const MAP_W = 1800;
  let PROJ = null;
  function makeProj() {
    const F = HA('focus'), r0 = F.r0;
    const rect = HA('fitRect');
    const fx = (x, y) => {
      const dx = x - F.x, dy = y - F.y, r = Math.hypot(dx, dy);
      const k = r < 1e-6 ? 1 / r0 : Math.log(1 + r / r0) / r;
      return [dx * k, dy * k];
    };
    let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
    const corners = [[rect.x0, rect.y0], [rect.x1, rect.y0], [rect.x1, rect.y1], [rect.x0, rect.y1]];
    for (let i = 0; i < 4; i++) {
      const a = corners[i], b = corners[(i + 1) % 4];
      for (let s = 0; s <= 40; s++) {
        const q = fx(a[0] + (b[0] - a[0]) * s / 40, a[1] + (b[1] - a[1]) * s / 40);
        // use the inner envelope so the map edge never shows outside the drawn world
        bx0 = Math.min(bx0, q[0]); bx1 = Math.max(bx1, q[0]); by0 = Math.min(by0, q[1]); by1 = Math.max(by1, q[1]);
      }
    }
    // trim a bit so curved edges stay off-screen
    const tw = (bx1 - bx0) * 0.05, th = (by1 - by0) * 0.05;
    bx0 += tw; bx1 -= tw; by0 += th; by1 -= th;
    const sc = MAP_W / (bx1 - bx0);
    const p = (x, y) => { const q = fx(x, y); return [(q[0] - bx0) * sc, (q[1] - by0) * sc]; };
    const local = (x, y) => {
      const r = Math.hypot(x - F.x, y - F.y) || 1;
      return sc * Math.sqrt((Math.log(1 + r / r0) / r) * (1 / (r0 + r)));
    };
    return { p, local, W: MAP_W, H: Math.round((by1 - by0) * sc) };
  }
  function densify(poly, step, closed) {
    const out = [];
    const n = poly.length;
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const k = Math.max(1, Math.ceil(L / step));
      for (let s = 0; s < k; s++) out.push([a[0] + (b[0] - a[0]) * s / k, a[1] + (b[1] - a[1]) * s / k]);
    }
    if (!closed) out.push(poly[n - 1]);
    return out;
  }
  const f1 = (n) => Math.round(n * 10) / 10;
  function pathOf(poly, closed, step) {
    const pts = densify(poly, step || 40, closed !== false);
    let d = '';
    for (let i = 0; i < pts.length; i++) { const q = PROJ.p(pts[i][0], pts[i][1]); d += (i ? 'L' : 'M') + f1(q[0]) + ' ' + f1(q[1]); }
    return d + (closed !== false ? 'Z' : '');
  }
  function smoothPath(points, closed) {
    // Catmull-Rom → cubic Bézier through projected points
    const P = points.map(p => PROJ.p(p[0], p[1]));
    const n = P.length;
    const get = (i) => closed ? P[(i + n) % n] : P[Math.max(0, Math.min(n - 1, i))];
    let d = 'M' + f1(P[0][0]) + ' ' + f1(P[0][1]);
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const p0 = get(i - 1), p1 = get(i), p2 = get(i + 1), p3 = get(i + 2);
      const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
      const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
      d += 'C' + f1(c1[0]) + ' ' + f1(c1[1]) + ' ' + f1(c2[0]) + ' ' + f1(c2[1]) + ' ' + f1(p2[0]) + ' ' + f1(p2[1]);
    }
    return d + (closed ? 'Z' : '');
  }
  function loop(cx, cy, rx, ry, n, rot) {
    const out = [], a = (rot || 0) * Math.PI / 180;
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2, x = Math.cos(t) * rx, y = Math.sin(t) * ry;
      out.push([cx + x * Math.cos(a) - y * Math.sin(a), cy + x * Math.sin(a) + y * Math.cos(a)]);
    }
    return out;
  }

  // ------------------------------------------------------------------ the map SVG
  const DEPTH_STOPS = [[0.6, '#bff0f4'], [1.0, '#a6e6f1'], [1.6, '#8bdbef'], [2.0, '#7bd0ec'], [2.2, '#72c8ea'], [2.6, '#63bbe5'], [3.0, '#56aee0'], [3.5, '#4aa2da'], [5.2, '#3b88cc'], [7, '#3173be'], [9.5, '#2a60aa'], [12, '#234f95'], [13, '#1e4689']];
  function depthColor(d) { for (const s of DEPTH_STOPS) if (d <= s[0]) return s[1]; return DEPTH_STOPS[DEPTH_STOPS.length - 1][1]; }
  const BUOY_COL = { port: '#ff3b47', stbd: '#1fc46a', swim: '#ffd84a', special: '#ffd84a', cardN: '#ffd84a', cardE: '#ffd84a', cardS: '#ffd84a', cardW: '#ffd84a', isolated: '#ff3b47', safe: '#ff3b47' };

  // Map animations are SMIL, not CSS: Chrome promotes every CSS transform/opacity/filter animation inside the SVG to its
  // own GPU layer and splits the map around each one (~160 layers, ~20M px), which phones can't hold in tile memory -
  // the map flashed black whenever a drag started or ended. SMIL repaints in place, and pauseAnimations() freezes it.
  // style of the static art, embedded in the static svg so its hash (tools/render-hub.js) covers it
  const STATIC_CSS =
  ".hub-foam { fill: none; stroke: rgba(255, 255, 255, .55); stroke-width: 8; stroke-linejoin: round; }" +
  ".hub-foam2 { fill: none; stroke: rgba(255, 255, 255, .35); stroke-width: 16; stroke-linejoin: round; stroke-dasharray: 10 14; }" +
  ".hub-lane-chan { fill: none; stroke: rgba(255, 255, 255, .55); stroke-width: 2; stroke-dasharray: 9 7; }" +
  ".hub-lane-ferry { fill: none; stroke: rgba(238, 90, 170, .55); stroke-width: 2.4; stroke-dasharray: 2 6; stroke-linecap: round; }" +
  ".hub-zone-swim { fill: rgba(255, 216, 74, .14); stroke: rgba(255, 216, 74, .85); stroke-width: 1.6; stroke-dasharray: 5 4; }" +
  ".hub-zone-course { fill: rgba(255, 200, 69, .06); stroke: rgba(255, 220, 140, .5); stroke-width: 2; stroke-dasharray: 10 8; }" +
  ".hub-road { fill: none; stroke: rgba(255, 255, 255, .45); stroke-width: 3; stroke-linecap: round; }" +
  ".hub-rock { fill: #8f897c; stroke: #59544a; stroke-width: 1.2; stroke-dasharray: 2.5 1.5; }" +
  ".hub-pier { fill: #c79a62; stroke: #6b4a28; stroke-width: .8; }" +
  ".hub-pontoon { fill: #e8ebef; stroke: #6c7686; stroke-width: .8; }";
  const EASE = '.42 0 .58 1';
  // iPhone/iPad (and Safari on Mac): WebKit rasterises and composites the animated map far slower than Chromium (15-20 s to
  // show the old full-SVG hub on a current iPhone), so there the live layer only gets the boats' motion - no wobble, gull
  // flap, smoke or blinking lights. Elsewhere those stay.
  const IOS = (() => { try { const n = root.navigator; return /iPhone|iPad|iPod/.test(n.userAgent) || (n.platform === 'MacIntel' && n.maxTouchPoints > 1) || 'GestureEvent' in root; } catch (e) { return false; } })();
  // ambience (wobble, flap, smoke, blinking lights, clouds) only at the top quality tier (KOS.Perf, see app.js) and not on iOS
  let RICH = !IOS;
  // mouse/trackpad = desktop-class GPU: whole-map effects (wave drift, marching coast foam) run there, not on phones
  const FINE_POINTER = (() => { try { return root.matchMedia('(hover: hover) and (pointer: fine)').matches; } catch (e) { return false; } })();
  const BOB_S = `<animateTransform attributeName="transform" type="rotate" values="-3;3;-3" dur="2.6s" repeatCount="indefinite" calcMode="spline" keySplines="${EASE};${EASE}"/>`;
  const FLAP_S = `<animate attributeName="d" values="M-7 0Q-3.5 -4.5 0 0Q3.5 -4.5 7 0;M-7 1.2Q-3.5 -.4 0 1.2Q3.5 -.4 7 1.2;M-7 0Q-3.5 -4.5 0 0Q3.5 -4.5 7 0" dur="1s" begin="0s" repeatCount="indefinite" calcMode="spline" keySplines="${EASE};${EASE}"/>`;
  let BOB = '', FLAP = '';
  const setRich = () => { RICH = !IOS && !(KOS.Perf && KOS.Perf.level < 3); BOB = RICH ? BOB_S : ''; FLAP = RICH ? FLAP_S : ''; };
  const GLOW = `dur="3s" repeatCount="indefinite" keyTimes="0;.7;.8;1" calcMode="spline" keySplines="${EASE};${EASE};${EASE}"`;
  const flashDot = (q, t) => `<circle cx="${f1(q[0])}" cy="${f1(q[1])}" r="4.5" fill="#fff" opacity="0" pointer-events="none"><animate attributeName="opacity" values="0;.8;0" keyTimes="0;.9;.94" calcMode="discrete" dur="3s" begin="${t}s" repeatCount="indefinite"/></circle>`;
  function buildMap(mode) {
    setRich();
    mode = mode || 'full'; // 'static' = the pre-rendered base art, 'live' = the moving/interactive overlay, 'full' = both in one svg (#hubsvg=1)
    const S = mode !== 'live', L = mode !== 'static', FULL = mode === 'full';
    const W = KOS.World, G = W.global;
    PROJ = PROJ || makeProj();
    const P = PROJ;
    const out = [];
    let on = true; // sections below switch this so one pass builds either layer
    const push = (s) => { if (on) out.push(s); };
    push(`<svg class="hub-map${mode === 'live' ? ' hub-live' : ''}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${P.W} ${P.H}" width="${P.W}" height="${P.H}" preserveAspectRatio="none">`);
    if (S) push('<style>' + STATIC_CSS + '</style>');
    push(`<defs>
      <linearGradient id="hubSea" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#3d8fd0"/><stop offset="1" stop-color="#1b3f80"/></linearGradient>
      <linearGradient id="hubLand" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="#f6ecc4"/><stop offset="1" stop-color="#e9d9a2"/></linearGradient>
      <linearGradient id="hubPark" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#bfe08f"/><stop offset="1" stop-color="#a3cf78"/></linearGradient>
      <radialGradient id="hubCloud"><stop offset="0" stop-color="#0b1a3a" stop-opacity=".22"/><stop offset="1" stop-color="#0b1a3a" stop-opacity="0"/></radialGradient>
      <radialGradient id="hubGlow"><stop offset="0" stop-color="#fff6c8" stop-opacity=".95"/><stop offset=".4" stop-color="#ffe680" stop-opacity=".45"/><stop offset="1" stop-color="#ffe680" stop-opacity="0"/></radialGradient>
      <radialGradient id="hubSun" cx=".85" cy=".1" r=".9"><stop offset="0" stop-color="#ffd59a" stop-opacity=".35"/><stop offset=".5" stop-color="#ffb07a" stop-opacity=".08"/><stop offset="1" stop-color="#000" stop-opacity="0"/></radialGradient>
      ${S ? '<filter id="hubSoft" x="-5%" y="-5%" width="110%" height="110%"><feGaussianBlur stdDeviation="9"/></filter><filter id="hubShadow" x="-5%" y="-5%" width="110%" height="110%"><feDropShadow dx="0" dy="5" stdDeviation="5" flood-color="#0a2550" flood-opacity=".38"/></filter>' : ''}
      <pattern id="hubWaves" width="130" height="90" patternUnits="userSpaceOnUse">
        <path d="M6 14q7-6 14 0t14 0" fill="none" stroke="#fff" stroke-opacity=".13" stroke-width="2" stroke-linecap="round"/>
        <path d="M80 62q6-5 12 0t12 0" fill="none" stroke="#fff" stroke-opacity=".09" stroke-width="1.8" stroke-linecap="round"/>
      </pattern>
      <symbol id="hubSail" viewBox="-12 -12 24 24" overflow="visible">
        <ellipse cx="-1" cy="1.6" rx="8" ry="2.8" fill="#06264d" opacity=".22"/>
        <path d="M-12 0 l-6 -2.5 M-12 0 l-6 2.5" stroke="#fff" stroke-opacity=".55" stroke-width="1.2" fill="none" stroke-linecap="round"/>
        <path d="M-8 -2.6Q2 -3.6 8.5 0Q2 3.6 -8 2.6Z" fill="#fff" stroke="#24364f" stroke-width=".7"/>
        <path d="M1.5 0Q-2 6 -7.5 7.5L-6.8 0.3Z" fill="var(--sail,#fff)" stroke="#24364f" stroke-width=".6"/>
        <circle cx="1.5" cy="0" r=".9" fill="#24364f"/>
      </symbol>
      <symbol id="hubOpti" viewBox="-8 -8 16 16" overflow="visible">
        <ellipse cx="-.5" cy="1.2" rx="4.8" ry="2.2" fill="#06264d" opacity=".22"/>
        <path d="M-4.5 -2.2H3.6Q5 -2.2 5 0Q5 2.2 3.6 2.2H-4.5Z" fill="#fff" stroke="#24364f" stroke-width=".6"/>
        <path d="M1.4 0L-4 4.6L-4.6 0.4Z" fill="var(--sail,#ff8a3d)" stroke="#24364f" stroke-width=".5"/>
        <circle cx="-2.4" cy="-.6" r="1.1" fill="#ffcf4a"/>
      </symbol>
      <symbol id="hubRib" viewBox="-12 -8 24 16" overflow="visible">
        <path d="M-9 -2 L-20 -5 M-9 2 L-20 5" stroke="#fff" stroke-opacity=".75" stroke-width="1.6" fill="none" stroke-linecap="round"/>
        <path d="M-8 -3.6H4Q9 -3.6 9.5 0Q9 3.6 4 3.6H-8Z" fill="#ff7a1f" stroke="#1d1d1d" stroke-width="1.1"/>
        <rect x="-1.4" y="-1.6" width="3.4" height="3.2" rx=".8" fill="#ff9a4a" stroke="#222" stroke-width=".5"/>
        <path d="M-2 -1.1V1.1" stroke="#111" stroke-width=".6" stroke-linecap="round"/>
        <rect x="-10" y="-1.4" width="2.4" height="2.8" rx=".5" fill="#1d1d1d"/>
        <circle cx="-3.4" cy="0" r="1.1" fill="#ffd2a8"/>
      </symbol>
      <symbol id="hubFerry" viewBox="-30 -10 60 20" overflow="visible">
        <ellipse cx="0" cy="3" rx="30" ry="7" fill="#06264d" opacity=".2"/>
        <path d="M-28 -7H18Q30 -6 31 0Q30 6 18 7H-28Z" fill="#f4f6fa" stroke="#24364f" stroke-width="1"/>
        <rect x="-20" y="-4.5" width="28" height="9" rx="2" fill="#dfe6f0" stroke="#7d8ba0" stroke-width=".6"/>
        <rect x="-12" y="-2.6" width="6" height="5.2" rx="1" fill="#2d6bd0"/>
        <path d="M-34 -4l-8 -2M-34 4l-8 2" stroke="#fff" stroke-opacity=".6" stroke-width="2" stroke-linecap="round"/>
      </symbol>
      <symbol id="hubShip" viewBox="-40 -10 80 20" overflow="visible">
        <path d="M-38 -7H26Q38 -5 40 0Q38 5 26 7H-38Z" fill="#c2423a" stroke="#3a1714" stroke-width="1"/>
        <rect x="-30" y="-5" width="10" height="10" fill="#e8b84a"/><rect x="-18" y="-5" width="10" height="10" fill="#4a8be8"/><rect x="-6" y="-5" width="10" height="10" fill="#4ae8a0"/><rect x="6" y="-5" width="10" height="10" fill="#e8e8e8"/>
        <rect x="-37" y="-4" width="6" height="8" rx="1" fill="#f6f6f6"/>
      </symbol>
      <symbol id="hubGull" viewBox="-8 -5 16 10" overflow="visible">
        <path d="M-7 0Q-3.5 -4.5 0 0Q3.5 -4.5 7 0" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${FLAP}</path>
      </symbol>
      <symbol id="hubGullB" viewBox="-8 -5 16 10" overflow="visible">
        <path d="M-7 0Q-3.5 -4.5 0 0Q3.5 -4.5 7 0" fill="none" stroke="#fff" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${FLAP.replace('begin="0s"', 'begin="-.25s"')}</path>
      </symbol>
    </defs>`);
    on = S;
    push(`<rect width="${P.W}" height="${P.H}" fill="url(#hubSea)"/>`);
    // depth (soft painterly gradient)
    push('<g filter="url(#hubSoft)">');
    for (const z of G.depth) push(`<path d="${pathOf(z.poly, true, 60)}" fill="${depthColor(z.d)}"/>`);
    push('</g>');
    // wave pattern, drifting on desktop only: anything that moves over the whole sea repaints the whole map every
    // frame, and after a zoom a phone can't re-raster that fast enough (the bottom of the screen flashed black)
    push(`<g class="hub-waves"><rect x="-90" y="-56" width="${P.W + 180}" height="${P.H + 112}" fill="url(#hubWaves)"/>${FULL && FINE_POINTER ? '<animateTransform attributeName="transform" type="translate" from="0 0" to="130 90" dur="14s" repeatCount="indefinite"/>' : ''}</g>`);
    on = FULL; // sparkles: 92 SMIL animations, only in the dev svg
    {
      let s = 7;
      const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
      push('<g class="hub-sparkles">');
      for (let i = 0; i < 46; i++) {
        const x = -900 + r() * 5400, y = -3800 + r() * 3600;
        if (W.isLand('sound', x, y)) continue;
        const q = P.p(x, y);
        const b = `begin="${(-r() * 6).toFixed(2)}s" dur="6s" repeatCount="indefinite"`;
        push(`<path d="M${f1(q[0] - 7)} ${f1(q[1])}q3.5 -3.5 7 0t7 0"><animate attributeName="opacity" values="0;.55;.35;0" keyTimes="0;.4;.6;1" calcMode="spline" keySplines="${EASE};${EASE};${EASE}" ${b}/><animateTransform attributeName="transform" type="translate" values="-4 0;6 0;-4 0" keyTimes="0;.6;1" calcMode="spline" keySplines="${EASE};${EASE}" ${b}/></path>`);
      }
      push('</g>');
    }
    on = S;
    // lanes & zones
    for (const l of G.lanes) {
      const d = pathOf(l.points, false, 50);
      if (l.kind === 'ferry') push(`<path d="${d}" class="hub-lane-ferry"/>`);
      else push(`<path d="${d}" class="hub-lane-chan"/>`);
    }
    for (const z of G.zones) {
      if (z.kind === 'swim') push(`<path d="${pathOf(z.poly, true, 30)}" class="hub-zone-swim"/>`);
      if (z.kind === 'course') { const q = P.p(z.x, z.y), c = `${f1(q[0])} ${f1(q[1])}`; push(`<circle cx="${f1(q[0])}" cy="${f1(q[1])}" r="${f1(z.r * P.local(z.x, z.y))}" class="hub-zone-course">${FULL ? `<animateTransform attributeName="transform" type="rotate" from="0 ${c}" to="360 ${c}" dur="60s" repeatCount="indefinite"/>` : ''}</circle>`); }
    }
    // land: foam line, shadowed fill
    const coastD = [G.coast].concat(G.islands || []).map(r => pathOf(r, true, 30)).join(''); // true variant: islets are land too (legacy has none)
    push(`<path d="${coastD}" class="hub-foam"/>`);
    push(`<path d="${coastD}" class="hub-foam2"/>`);
    push(`<path d="${coastD}" fill="url(#hubLand)" filter="url(#hubShadow)"/>`);
    // land cover
    for (const l of G.landmarks) {
      if (l.kind === 'park' && l.poly) push(`<path d="${pathOf(l.poly, true, 25)}" fill="url(#hubPark)" opacity=".9"/>`);
      if (l.kind === 'beach' && l.poly) push(`<path d="${pathOf(l.poly, true, 20)}" fill="#ffe6a0"/>`);
    }
    // city blocks & little parks on a jittered grid (texture for the land, denser inland)
    {
      let sd = 11;
      const r = () => ((sd = (sd * 16807) % 2147483647) / 2147483647);
      const parks = G.landmarks.filter(l => (l.kind === 'park' || l.kind === 'beach' || l.kind === 'marina') && l.poly);
      const U = W.util;
      const blocks = [];
      for (let y = -1900; y <= 760; y += 64) {
        for (let x = -1300; x <= 4400; x += 72) {
          const jx = x + (r() - 0.5) * 22, jy = y + (r() - 0.5) * 18;
          if (!W.isLand('bay', jx, jy)) continue;
          if (jx > -160 && jx < 540 && jy > -130 && jy < 110) continue; // the club & Svaneknoppen park
          if (parks.some(p => U.pointInPoly(jx, jy, p.poly))) continue;
          const sh = U.polyNearest(jx, jy, G.coast).d;
          if (sh < 38) continue;
          const roll = r();
          if (roll < 0.08) continue;
          const q = P.p(jx, jy), k = P.local(jx, jy);
          const w = Math.max(3, (40 + r() * 14) * k), h = Math.max(2.5, (30 + r() * 12) * k);
          const park = roll < 0.2;
          const col = park ? '#a9d27e' : ['#e3d4b0', '#d9c9a4', '#e8dcc0', '#d6c2a8', '#cfd3d6'][Math.floor(r() * 5)];
          blocks.push(`<rect x="${f1(q[0] - w / 2)}" y="${f1(q[1] - h / 2)}" width="${f1(w)}" height="${f1(h)}" rx="${f1(Math.min(w, h) * 0.18)}" fill="${col}"${park ? '' : ' stroke="rgba(120,100,70,.18)" stroke-width=".6"'}/>`);
          if (park && w > 5) blocks.push(`<circle cx="${f1(q[0] - w * 0.2)}" cy="${f1(q[1])}" r="${f1(h * 0.28)}" fill="#7fb85a"/><circle cx="${f1(q[0] + w * 0.22)}" cy="${f1(q[1] - h * 0.1)}" r="${f1(h * 0.24)}" fill="#6fae4a"/>`);
        }
      }
      push('<g class="hub-city">' + blocks.join('') + '</g>');
    }
    // Nordhavn: a few extra green strips & roads for texture
    const roads = HA('roads');
    push(`<path d="${pathOf(roads[0], false, 40)}" class="hub-road"/>`);
    push(`<path d="${pathOf(roads[1], false, 40)}" class="hub-road"/>`);
    push(`<path d="${pathOf(roads[2], false, 50)}" class="hub-road"/>`);
    // buildings + trees (sorted north→south for overlap)
    const lm = G.landmarks.slice().sort((a, b) => a.y - b.y);
    for (const l of lm) {
      const q = P.p(l.x, l.y), k = P.local(l.x, l.y);
      if (l.kind === 'tree') {
        const r = Math.max(2.4, l.r * k * 1.6);
        push(`<circle cx="${f1(q[0] + r * 0.35)}" cy="${f1(q[1] + r * 0.45)}" r="${f1(r)}" fill="#3d6b2a" opacity=".35"/><circle cx="${f1(q[0])}" cy="${f1(q[1])}" r="${f1(r)}" fill="#6fae4a"/><circle cx="${f1(q[0] - r * 0.3)}" cy="${f1(q[1] - r * 0.3)}" r="${f1(r * 0.45)}" fill="#8fcb62"/>`);
      } else if (l.w && l.h && l.kind !== 'boatpark') {
        const w = Math.max(5, l.w * k * 1.2), h = Math.max(4, l.h * k * 1.2), rot = l.rot || 0;
        const tall = l.kind === 'tower' || l.kind === 'silo' ? Math.max(6, (l.floors || 6) * 1.5) : l.kind === 'powerstation' ? 10 : Math.max(2, (l.floors || 1) * 1.4);
        let roof = l.color || '#cfc7b8', side = '#8a7f70';
        if (l.kind === 'clubhouse') { roof = '#ff7a3d'; side = '#b8481c'; }
        if (l.kind === 'powerstation') { roof = '#b5523a'; side = '#7a2f1f'; }
        if (l.kind === 'tower') side = '#7d8796';
        if (l.kind === 'silo') { roof = '#e9e4da'; side = '#8f8a80'; }
        if (l.kind === 'container') { side = '#333'; }
        push(`<g transform="translate(${f1(q[0])} ${f1(q[1])}) rotate(${rot})">` +
          `<rect x="${f1(-w / 2 + tall * 0.25)}" y="${f1(-h / 2 + tall * 0.2)}" width="${f1(w)}" height="${f1(h)}" fill="#0a2550" opacity=".16"/>` +
          `<rect x="${f1(-w / 2)}" y="${f1(-h / 2 - tall)}" width="${f1(w)}" height="${f1(h + tall)}" rx="1.2" fill="${side}"/>` +
          `<rect x="${f1(-w / 2)}" y="${f1(-h / 2 - tall)}" width="${f1(w)}" height="${f1(h)}" rx="1.2" fill="${roof}" stroke="rgba(0,0,0,.18)" stroke-width=".6"/>` +
          (l.kind === 'tower' ? `<path d="M${f1(-w / 2 + 2)} ${f1(-h / 2 - tall + 3)}h${f1(w - 4)}" stroke="#fff" stroke-opacity=".5" stroke-width="1"/>` : '') +
          (l.kind === 'powerstation' ? `<rect x="${f1(w / 2 - 6)}" y="${f1(-h / 2 - tall - 22)}" width="4.5" height="24" fill="#a9452f"/>` : '') +
          '</g>');
        if (l.kind === 'powerstation' && RICH) { on = L; push(`<g class="hub-smoke" transform="translate(${f1(q[0] + w / 2 - 4)} ${f1(q[1] - h / 2 - tall - 24)})">${[[4, 0, 0, 0], [5, 4, -6, -1.6], [6, 9, -13, -3.2]].map(([r, x, y, t]) => {
          const b = `dur="5s" begin="${t}s" repeatCount="indefinite" calcMode="spline" keySplines="0 0 .58 1"`;
          return `<circle r="${r}" cx="${x}" cy="${y}"><animate attributeName="r" values="${r * 0.6};${r * 1.6}" ${b}/><animate attributeName="cx" values="${x};${x + 14}" ${b}/><animate attributeName="cy" values="${y};${y - 18}" ${b}/><animate attributeName="opacity" values=".7;0" ${b}/></circle>`;
        }).join('')}</g>`); on = S; }
      } else if (l.kind === 'boatpark') {
        push(`<g transform="translate(${f1(q[0])} ${f1(q[1])}) rotate(${l.rot || 0})">` + [0, 1, 2, 3].map(i => `<path d="M${-8 + i * 5} -5l2 0 0 10 -2 0z" fill="${['#fff', '#ff8a3d', '#fff', '#ffd84a'][i]}" stroke="#24364f" stroke-width=".4"/>`).join('') + '</g>');
      } else if (l.kind === 'crane') {
        push(`<g transform="translate(${f1(q[0])} ${f1(q[1])}) rotate(${l.rot})"><path d="M0 0h34" stroke="#d8473a" stroke-width="3"/><path d="M0 0h34" stroke="#fff" stroke-width="1" stroke-dasharray="3 3"/><rect x="-4" y="-4" width="8" height="8" fill="#d8473a"/></g>`);
      }
    }
    // breakwaters (rock) and piers (wood)
    for (const b of G.breakwaters) push(`<path d="${pathOf(b, true, 15)}" class="hub-rock"/>`);
    for (const p of G.piers) push(`<path d="${pathOf(p, true, 15)}" class="${p.kind === 'pontoon' || p.kind === 'gangway' ? 'hub-pontoon' : 'hub-pier'}"/>`);
    {
      const sl = G.landmarks.find(l => l.kind === 'slipway');
      if (sl) push(`<path d="${pathOf(sl.poly, true, 10)}" fill="#c9c6bd" stroke="#8b877c" stroke-width=".8"/>`);
    }
    // moored boats at berths + marina masts
    for (const b of G.berths) {
      const q = P.p(b.x, b.y), deg = b.heading * 180 / Math.PI - 90;
      const opti = b.len < 4;
      push(`<use href="#${opti ? 'hubOpti' : (b.jetty === 'C' ? 'hubRib' : 'hubSail')}" x="-8" y="-8" width="16" height="16" transform="translate(${f1(q[0])} ${f1(q[1])}) rotate(${f1(deg)}) scale(${opti ? 0.9 : 0.75})" style="--sail:${['#ff8a3d', '#fff', '#ffd84a', '#49c6f2'][b.id.charCodeAt(1) % 4]}"/>`);
    }
    {
      const r0 = (n) => (Math.sin(n * 12.9898) * 43758.5453) % 1;
      for (let i = 0; i < 5; i++) for (let j = 0; j < 11; j++) {
        const x = 180 + j * 26, y = 150 + i * 70 + (j % 2 ? 8 : -8);
        const q = P.p(x, y);
        push(`<rect x="${f1(q[0] - 2.4)}" y="${f1(q[1] - 1.2)}" width="4.8" height="2.4" rx="1.2" fill="${Math.abs(r0(i * 11 + j)) > 0.7 ? '#e9eef6' : '#fff'}" stroke="#4b5b72" stroke-width=".4"/>`);
      }
    }
    // buoys and lights
    for (const b of G.buoys) {
      const q = P.p(b.x, b.y);
      const lit = b.light ? ' hub-buoy-lit' : '';
      push(`<g class="hub-buoy${lit}" transform="translate(${f1(q[0])} ${f1(q[1])})"><circle r="4.4" fill="#06264d" opacity=".25" cy="1.4"/><circle r="3.4" fill="${BUOY_COL[b.kind] || '#f80'}" stroke="#16243a" stroke-width="1"/>${b.kind.startsWith('card') ? '<path d="M-3.4 0h6.8" stroke="#16243a" stroke-width="1.6"/>' : ''}</g>`);
      if (b.light && RICH) { on = L; push(flashDot(q, ((b.x * 7 + b.y * 3) % 3000 / 1000).toFixed(2))); on = S; }
    }
    for (const l of G.lights) {
      const q = P.p(l.x, l.y);
      if (RICH) { on = L; push(`<g transform="translate(${f1(q[0])} ${f1(q[1])})"><circle r="16" fill="url(#hubGlow)" opacity=".15"><animate attributeName="opacity" values=".15;.15;1;.15" ${GLOW}/></circle></g>`); on = S; }
      push(`<g transform="translate(${f1(q[0])} ${f1(q[1])})"><circle class="hub-lightglow" r="16" fill="url(#hubGlow)" opacity=".2"/><circle r="3" fill="#fff" stroke="#333" stroke-width="1"/></g>`);
    }
    // race marks on the course
    {
      const c = G.zones.find(z => z.kind === 'course');
      if (c) {
        const top = P.p(c.x, c.y - 420), bot = P.p(c.x - 40, c.y + 380), bot2 = P.p(c.x + 40, c.y + 380);
        push(`<path d="M${f1(bot[0])} ${f1(bot[1])}L${f1(bot2[0])} ${f1(bot2[1])}" stroke="#fff" stroke-width="1.5" stroke-dasharray="3 3"/>`);
        for (const m of [top, bot, bot2]) { if (RICH) { on = L; push(flashDot(m, 0)); on = S; } push(`<g class="hub-buoy hub-buoy-lit" transform="translate(${f1(m[0])} ${f1(m[1])})"><circle r="5" fill="#06264d" opacity=".25" cy="1.5"/><path d="M-4 2.5L0 -5.5L4 2.5Z" fill="#ff7a1f" stroke="#3a1a08" stroke-width="1"/></g>`); }
      }
    }
    // moving boats
    on = L;
    push('<g class="hub-boats">');
    const boat = (sym, pathPts, dur, opts) => {
      opts = opts || {};
      const d = opts.closed === false ? smoothPath(pathPts, false) : smoothPath(pathPts, true);
      const n = opts.n || 1;
      for (let i = 0; i < n; i++) {
        const begin = -((dur / n) * i + (opts.offset || 0));
        const sz = opts.size || 16;
        push(`<g class="hub-mover" data-kind="${opts.kind || 'boat'}" style="--sail:${(opts.sails || ['#fff'])[i % (opts.sails || ['#fff']).length]}"><use href="#${sym}" x="${-sz / 2}" y="${-sz / 2}" width="${sz}" height="${sz}">${BOB}</use>` +
          `<animateMotion dur="${dur}s" begin="${begin.toFixed(2)}s" repeatCount="indefinite" rotate="auto" path="${d}"/></g>`);
      }
    };
    const BO = HA('boats');
    const bp = pts => pts.map(p => Array.isArray(p) ? p : [chanX(p.cy) + p.dx, p.cy]);
    boat('hubOpti', loop(BO.opti.cx, BO.opti.cy, BO.opti.rx, BO.opti.ry, BO.opti.n, BO.opti.rot), 46, { n: 5, size: 22, sails: ['#ff8a3d', '#fff', '#ffd84a', '#ff5a6a', '#49c6f2'], kind: 'opti' });
    boat('hubSail', BO.sail1, 70, { n: 2, size: 28, sails: ['#fff', '#ffcf6a'] });
    // out of the basin through the gap east of the island breakwater, round the bay and back the same way
    boat('hubRib', BO.rib, 34, { size: 26, kind: 'rib' });
    boat('hubSail', bp(BO.harbour), 120, { n: 2, size: 28, sails: ['#fff', '#ff8a3d'] });
    boat('hubSail', BO.race, 60, { n: 6, size: 24, sails: ['#fff', '#ff8a3d', '#49c6f2', '#ffd84a', '#ff5a6a', '#3ee08f'], kind: 'race' });
    boat('hubSail', BO.sound, 110, { size: 30, sails: ['#fff'] });
    {
      const lane = G.lanes.find(l => l.kind === 'ferry');
      if (lane) {
        const pts = lane.points.concat(lane.points.slice(1, -1).reverse());
        push(`<g class="hub-mover" data-kind="ferry"><use href="#hubFerry" x="-36" y="-12" width="72" height="24">${BOB}</use><animateMotion dur="160s" begin="-30s" repeatCount="indefinite" rotate="auto" path="${smoothPath(pts, true)}"/></g>`);
      }
    }
    push(`<g class="hub-mover" data-kind="ship"><use href="#hubShip" x="-36" y="-9" width="72" height="18">${BOB}</use><animateMotion dur="200s" begin="-60s" repeatCount="indefinite" rotate="auto" path="${smoothPath(BO.ship, true)}"/></g>`);
    push('</g>');
    // gulls
    push('<g class="hub-gulls">');
    HA('gulls').forEach((pts, i) => {
      push(`<g class="hub-gull" data-kind="gull"><use href="#hubGull" x="-13" y="-8" width="26" height="16"/><animateMotion dur="${34 + i * 9}s" begin="${-i * 7}s" repeatCount="indefinite" rotate="auto" path="${smoothPath(pts, true)}"/></g>`);
      push(`<g class="hub-gull hub-gull-b" data-kind="gull"><use href="#hubGullB" x="-10" y="-6" width="20" height="12"/><animateMotion dur="${34 + i * 9}s" begin="${-i * 7 - 1.4}s" repeatCount="indefinite" rotate="auto" path="${smoothPath(pts, true)}"/></g>`);
    });
    push('</g>');
    on = S;
    // warm sunset glow
    push(`<rect width="${P.W}" height="${P.H}" fill="url(#hubSun)" pointer-events="none"/>`);
    on = L;
    // leader lines + anchor rings for pins (filled per pin)
    push('<g class="hub-anchors">');
    for (const a of AREAS) {
      const w = W.poi[a.anchor];
      const q = P.p(w.x, w.y);
      const px = q[0] + a.off[0], py = q[1] + a.off[1];
      if (a.off[0] || a.off[1]) push(`<path class="hub-leader" d="M${f1(q[0])} ${f1(q[1])}L${f1(px)} ${f1(py)}" style="--c:${a.color}"/>`);
      push(`<circle class="hub-anchor" data-area="${a.id}" cx="${f1(q[0])}" cy="${f1(q[1])}" r="6" style="--c:${a.color}"/>`);
    }
    push('</g>');
    push('</svg>');
    return out.join('');
  }
  // cloud shadows: big and always moving, so they live in their own SVG with CSS (GPU) animation, stacked above the
  // map and the place names - the compositor slides them without repainting anything and splits nothing off
  function buildClouds() {
    const P = PROJ, out = [], push = (s) => out.push(s);
    push(`<svg class="hub-map hub-fx" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${P.W} ${P.H}" width="${P.W}" height="${P.H}" preserveAspectRatio="none" aria-hidden="true">`);
    [[0.2, 0.3, 260, 120], [0.65, 0.15, 340, 150], [0.45, 0.7, 300, 120], [0.85, 0.55, 260, 110]].forEach((c, i) => {
      push(`<ellipse class="hub-cloud" style="animation-delay:${-i * 23}s" cx="${f1(c[0] * P.W)}" cy="${f1(c[1] * P.H)}" rx="${c[2]}" ry="${c[3]}" fill="url(#hubCloud)"/>`);
    });
    push('</svg>');
    return out.join('');
  }
  const chanX = (y) => KOS.World.chanX(y);

  // ------------------------------------------------------------------ lite mode (map stands still, base image only)
  // lowFx setting: null = automatic, true/false = the player's choice (settings screen). Automatic = reduced motion, a
  // remembered slow run (kos.hubLite, valid 30 days), a weak-looking device, or the game's frame governor already down.
  const LITE_KEY = 'hubLite', LITE_TTL = 30 * 864e5;
  const TIP_KEY = 'hubSwipeTip'; // one-time "swipe the map" trainer tip seen
  const lite = {
    setting() { try { const v = KOS.Storage.settings().lowFx; return v === true || v === false ? v : null; } catch (e) { return null; } },
    reduced() { try { return !!((KOS.Storage && KOS.Storage.settings().reducedMotion) || root.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (e) { return false; } },
    stored() { try { const v = KOS.Storage.get(LITE_KEY, null); return !!(v && v.on && Date.now() - v.at < LITE_TTL); } catch (e) { return false; } },
    weak() { try { const n = root.navigator; return (n.hardwareConcurrency > 0 && n.hardwareConcurrency <= 2) || (n.deviceMemory > 0 && n.deviceMemory <= 2) || !!(KOS.Perf && KOS.Perf.level <= 1); } catch (e) { return false; } },
    effective() { const m = lite.setting(); if (m !== null) return m; return lite.reduced() || lite.stored() || lite.weak(); },
    remember(why) { try { if (lite.setting() !== false) KOS.Storage.set(LITE_KEY, { on: true, at: Date.now(), why }); } catch (e) { /* ignore */ } },
    forget() { try { KOS.Storage.remove(LITE_KEY); } catch (e) { /* ignore */ } },
  };

  // ------------------------------------------------------------------ DOM / state
  let state = null;
  // pre-rendered static map: tools/render-hub.js (legacy: hub-map-*, true variant: hub-map-true-*; the true files are runtime-cached, not precached)
  const baseOf = () => (KOS.World && KOS.World.variant === 'true' ? 'assets/hub/hub-map-true' : 'assets/hub/hub-map');
  let mapCache = null, cloudsCache = null;
  const baseHtml = (small) => { const BASE = baseOf(); return `<picture><source type="image/webp" srcset="${BASE}-1x.webp 1x${small ? '' : ', ' + BASE + '-2x.webp 2x'}"><img class="hub-base" alt="" width="${PROJ.W}" height="${PROJ.H}" decoding="async" draggable="false" src="${BASE}-1x.jpg"></picture>`; };

  function pinHtml(a) {
    return `<button class="hub-pin" type="button" data-area="${a.id}" style="--c:${a.color}">
      <span class="hub-pin-ring"></span>
      <span class="hub-pin-badge">${icon(a.icon)}<span class="hub-pin-lock">${icon('lock')}</span></span>
      <span class="hub-pin-new"></span>
      <span class="hub-pin-start" hidden></span>
      <span class="hub-pin-label"><b class="hub-pin-name"></b><span class="hub-pin-stars">${icon('star', 'hub-star')}<span class="hub-pin-count"></span></span></span>
    </button>`;
  }

  // place names: HTML so they stay readable at every zoom (counter-scaled like the pins)
  function labelsHtml() {
    const out = [];
    for (const l of KOS.World.global.labels) {
      if (l.kind === 'depth' || l.kind === 'club' || l.size < 12) continue;
      const q = PROJ.p(l.x, l.y);
      const size = Math.max(11, Math.min(24, Math.sqrt(l.size) * 2.7));
      out.push(`<span class="hub-label hub-label-${l.kind}" style="left:${(q[0] / PROJ.W * 100).toFixed(3)}%;top:${(q[1] / PROJ.H * 100).toFixed(3)}%;font-size:${size.toFixed(1)}px;--rot:${l.rot ? Math.max(-80, Math.min(80, l.rot)) : 0}deg">${esc(l.text)}</span>`);
    }
    return out.join('');
  }

  function topHtml() {
    return `<header class="hub-top">
      <button class="hub-me hub-glass" type="button" data-act="profile">
        <span class="hub-avatar"></span><span class="hub-lvl" aria-hidden="true">1</span>
        <span class="hub-me-txt"><b class="hub-name"></b><small class="hub-rank"></small><span class="hub-xp"><i></i></span></span>
      </button>
      <div class="hub-top-right">
        <div class="hub-stars hub-glass" role="status">${icon('star', 'hub-star')}<b class="hub-stars-have">0</b><span class="hub-stars-max"></span></div>
        <button class="hub-btn hub-glass hub-livebtn" type="button" data-act="live" hidden>${icon('globe')}<span class="hub-btn-txt" data-k="live.title"></span></button>
        <button class="hub-btn hub-glass" type="button" data-act="garage">${icon('passport')}<span class="hub-btn-txt" data-k="hub.garage"></span></button>
        <button class="hub-btn hub-glass hub-btn-icon" type="button" data-act="settings">${icon('gear')}</button>
      </div>
    </header>`;
  }

  // ------------------------------------------------------------------ seasonal events (js/ui/season.js)
  // One promo pin per event that is on (EVENTS): a normal place pin (counter-scaled, kept on screen by fit()) that needs
  // no decorations around it, the same entry in "Alle steder", and a hello the first time(s) the hub opens.
  //   halloween: a pumpkin pin out in the bay where the level is sailed, while the activity exists (through 9 Nov)
  //   xmas:      the Julekalender pin out in the bay off the club (29 Nov - 6 Jan, js/ui/xmascal.js); its subline is the
  //              calendar's status. Listed first in "Alle steder" (first: true): it only lasts a few weeks.
  // Map decorations: only while 'halloween-deco' (through 31 Oct) or 'xmas-deco' (29 Nov - 6 Jan, XDECO) is open,
  // static (animated vectors on the panned map layer made Android flash).
  const HW_ID = 'halloween.hunt', HW_TOAST = 'hw2026Toast';
  const actGet = id => { try { return KOS.Activities && KOS.Activities.get(id); } catch (e) { return null; } };
  const XC = () => KOS.XmasCal;
  // at = world point (m); off = map px offset from it
  const EVENTS = [
    { id: 'halloween', color: '#ff8a1a', get at() { return HA('events.halloween'); }, get off() { return HA('events.halloween.off'); },
      on: () => !!(actGet(HW_ID) && KOS.Spooky),
      badge: () => KOS.Spooky.svg.pumpkin,
      name: () => t('halloween.pinName'), sub: () => t('halloween.pinSub'), aria: () => t('halloween.promo'),
      open: () => { if (KOS.App && KOS.App.play) KOS.App.play(HW_ID); },
      hello: () => {
        if (KOS.Storage.get(HW_TOAST, false)) return;
        KOS.Storage.set(HW_TOAST, true);
        KOS.UI.toast(t('halloween.toast'), { kind: 'info', icon: 'pumpkin', ms: 5000 });
      } },
    { id: 'xmas', color: '#e0392e', get at() { return HA('events.xmas'); }, get off() { return HA('events.xmas.off'); }, // out in the open bay between Bugten, Vigeregelskolen and Sejlerskolen's 'Start her': clear of every label down to 320 px (tools/test-xmas.js; css/xmas.css caps its label there)
      on: () => !!(XC() && XC().live() && KOS.XmasArt),
      badge: () => KOS.XmasArt.svg.gift,
      name: () => t('xcal.pin'), sub: () => XC().status(), aria: () => t('xcal.pin') + ' – ' + XC().status(),
      ready: () => XC().hasReady(),
      open: () => go('xmas'),
      hello: () => xmasHello(), first: true },
  ];
  const eventsOn = () => EVENTS.filter(e => { try { return e.on(); } catch (err) { return false; } });
  const eventById = id => EVENTS.find(e => e.id === id);
  function promoPinHtml() {
    return eventsOn().map(e => `<button class="hub-pin hub-pin-event hub-pin-ev-${e.id}" type="button" data-act="event" data-ev="${e.id}" style="--c:${e.color}">
      <span class="hub-pin-ring"></span>
      <span class="hub-pin-badge">${e.badge()}</span>
      <span class="hub-pin-label"><b class="hub-pin-name"></b><span class="hub-pin-stars"><span class="hub-pin-sub"></span></span></span>
    </button>`).join('');
  }
  // the Julekalender's hello: a one-time toast the first time the hub opens in the season (top of the screen), and
  // from 1 Dec, at most once a day, a Santa-hatted coach line at the bottom when today's door is ready - on the very first
  // visit both together, so a kid who opens the game on 1 Dec hears "Låge 1 er klar!" straight away. Stored in the
  // calendar's own state (seen.toast / seen.coachDay); coachDay is only marked when the coach actually shows.
  // The coach waits until the toast has gone (they never stack), a tap on it opens the calendar, and it keeps clear of
  // the pin it talks about: on wide screens it moves to the half without the pin, and if it still covers the pin the
  // map glides the pin clear of it (xmasPinClear).
  function xmasHello() {
    const X = KOS.Xmas, info = X.dayInfo(), R = state && state.root;
    let wait = 0;
    if (!X.seen('toast')) {
      X.markSeen('toast');
      KOS.UI.toast(t(info.phase === 'teaser' ? 'xcal.teaserToast' : 'xcal.toast'), { kind: 'info', icon: 'calendar', ms: 5000 });
      wait = 5400; // the toast's 5 s + its fade
    }
    const coach = () => {
      if (!state || state.root !== R || document.querySelector('.dialog-wrap')) return;
      const inf = X.dayInfo(), d0 = KOS.Season.now(), day = d0.getFullYear() + '-' + String(d0.getMonth() + 1).padStart(2, '0') + '-' + String(d0.getDate()).padStart(2, '0');
      if (inf.phase !== 'advent' || X.isOpen(inf.today) || X.seen('coachDay') === day || !KOS.UI.coach) return;
      if (document.querySelector('.coach, .seatbar')) return; // the first-visit swipe tip (or the live race's "Fortsæt live-løbet") goes first
      X.markSeen('coachDay', day);
      const d = X.door(inf.today);
      const co = state.xmasCoach = KOS.UI.coach(t('xcal.coachReady', { n: inf.today }), { pos: 'bottom', ms: 6500, coach: d.coach, avatar: XC().hatCoach(d.coach) });
      if (!co || !co.el) return;
      co.el.classList.add('coach-xmas');
      // wide screens: when the centred bubble would land on the pin, it moves to the other half (css/xmas.css)
      const pin = R.querySelector('.hub-pin-ev-xmas');
      if (pin && root.innerWidth >= 600) {
        const p = pin.getBoundingClientRect(), c = co.el.getBoundingClientRect(), pl = pin.querySelector('.hub-pin-label'), lr = pl ? pl.getBoundingClientRect() : p;
        const L = Math.min(p.left, lr.left), Rr = Math.max(p.right, lr.right), T = Math.min(p.top, lr.top), B = Math.max(p.bottom, lr.bottom);
        if (L < c.right && Rr > c.left && T < c.bottom && B > c.top) co.el.classList.add((L + Rr) / 2 < root.innerWidth / 2 ? 'coach-side-r' : 'coach-side-l');
      }
      co.el.addEventListener('click', () => { if (state && state.root === R && XC() && XC().live()) go('xmas'); });
      requestAnimationFrame(() => requestAnimationFrame(() => { try { xmasPinClear(co.el); } catch (e) { /* cosmetic */ } }));
    };
    if (!wait) { coach(); return; }
    const tm = setTimeout(coach, wait);
    state.listeners.push(() => clearTimeout(tm));
  }
  // The coach bubble can sit on the Julekalender pin it talks about (844x390): glide the map the least distance that
  // puts the pin (badge + label) beside or above the coach, whole on screen and clear of the top bar and the bottom
  // card. Nothing moves when the pin is already clear or no such shift exists (the map edge). A drag stops the glide.
  function xmasPinClear(coachEl) {
    const s = state, pin = s && s.root.querySelector('.hub-pin-ev-xmas');
    if (!pin || !coachEl || !coachEl.parentNode) return;
    const box = els => els.filter(Boolean).map(e => e.getBoundingClientRect()).filter(r => r.width).reduce((a, r) => a ?
      { left: Math.min(a.left, r.left), right: Math.max(a.right, r.right), top: Math.min(a.top, r.top), bottom: Math.max(a.bottom, r.bottom) } :
      { left: r.left, right: r.right, top: r.top, bottom: r.bottom }, null);
    const p = box([pin.querySelector('.hub-pin-badge'), pin.querySelector('.hub-pin-label')]);
    const c = box([coachEl.querySelector('.coach-avatar'), coachEl.querySelector('.coach-bubble')]);
    if (!p || !c) return;
    const pad = 10, over = (a, b, dx, dy) => a.left + dx < b.right + pad && a.right + dx > b.left - pad && a.top + dy < b.bottom + pad && a.bottom + dy > b.top - pad;
    if (!over(p, c, 0, 0)) return;
    const v = s.vp.getBoundingClientRect(), obst = [c];
    s.root.querySelectorAll('.hub-top .hub-glass, .hub-xmas > *, .hub-next, .hub-zoom button, .hub-compass').forEach(el => {
      if (el.hidden) return;
      const r = el.getBoundingClientRect();
      if (r.width) obst.push(r);
    });
    const vw = s.vp.clientWidth, vh = s.vp.clientHeight, w = PROJ.W * s.s, h = PROJ.H * s.s;
    const okX = dx => dx === 0 || (w > vw && s.tx + dx <= 0 && s.tx + dx >= vw - w);
    const okY = dy => dy === 0 || (h > vh && s.ty + dy <= 0 && s.ty + dy >= vh - h);
    const L = c.left - pad - 2 - p.right, Rt = c.right + pad + 2 - p.left, U = c.top - pad - 2 - p.bottom;
    const cand = [[L, 0], [Rt, 0], [0, U], [L, U], [Rt, U]]
      .filter(([dx, dy]) => okX(dx) && okY(dy) && p.left + dx >= v.left + 4 && p.right + dx <= v.right - 4 && p.top + dy >= v.top + 4 && p.bottom + dy <= v.bottom - 4 &&
        !obst.some(o => over(p, o, dx, dy)))
      .sort((a, b) => Math.hypot(a[0], a[1]) - Math.hypot(b[0], b[1]));
    if (!cand.length) return;
    const dx = cand[0][0], dy = cand[0][1], x0 = s.tx, y0 = s.ty;
    let reduced = false;
    try { reduced = !!(KOS.UI && KOS.UI.reduced && KOS.UI.reduced()); } catch (e) { /* ignore */ }
    if (reduced) { s.tx = x0 + dx; s.ty = y0 + dy; clamp(); apply(); return; }
    let stop = false;
    const cancel = () => { stop = true; };
    s.vp.addEventListener('pointerdown', cancel, { once: true });
    const t0 = performance.now(), T = 520;
    const step = tNow => {
      if (stop || state !== s) return;
      const k = Math.min(1, Math.max(0, (tNow - t0) / T)), e = 1 - Math.pow(1 - k, 3);
      s.tx = x0 + dx * e; s.ty = y0 + dy * e; clamp(); apply();
      if (k < 1) requestAnimationFrame(step); else s.vp.removeEventListener('pointerdown', cancel);
    };
    requestAnimationFrame(step);
  }
  // the hub's Christmas strip under the top bar: the "Nisse-jagt 3/24" chip and the God-mode "Testdato" pill
  function xmasBarHtml() {
    if (!XC()) return '';
    const inner = (XC().live() ? XC().chipHtml('hub-glass') : '') + XC().testPill('hub-glass');
    return inner ? `<div class="hub-xmas">${inner}</div>` : '';
  }
  // world points (m) + size in map px
  function decoHtml() {
    if (!KOS.Spooky || !(KOS.Season && KOS.Season.active('halloween-deco'))) return '';
    return '<div class="hub-deco" aria-hidden="true">' + HA('deco').map(d => {
      const q = PROJ.p(d[1], d[2]);
      return `<span class="hd hd-${d[0]}" style="left:${(q[0] / PROJ.W * 100).toFixed(3)}%;top:${(q[1] / PROJ.H * 100).toFixed(3)}%;width:${d[3]}px">${KOS.Spooky.svg[d[0]]}</span>`;
    }).join('') + '</div>';
  }

  // ---- the Christmas look (only while 'xmas-deco' is open, 29 Nov - 6 Jan). Static like DECO: firs, a snowman and
  // presents on land, fairy lights strung along both jetties, and the big tree near the jetty root showing the live
  // bauble state (re-rendered by refresh(), never animated: the map layer is panned). [kind, x, y, width in map px]
  // Every item sits clear of the pins' badges and labels at 320x568 .. 1280x800 (pins draw on top of this layer anyway).
  // hub.xtree = [x, y, width]: the big tree, on land just south of the jetties' root, in the only gap between the Broen, RIB and Klubhuset labels and the bottom bar from 320x568 to 1280x800: world point + width in map px
  // (--w: css/xmas.css draws it a bit smaller on the smallest screens, where it would reach the RIB label / the bottom bar)
  // fairy lights along the Opti jetty and the Long jetty (KOS.World PIERS 'A' and 'B': root, heading, length)
  const xmasDeco = () => !!(KOS.XmasArt && KOS.Season && KOS.Season.active('xmas-deco'));
  const pct = q => `left:${(q[0] / PROJ.W * 100).toFixed(3)}%;top:${(q[1] / PROJ.H * 100).toFixed(3)}%`;
  const xBaubles = () => (KOS.XmasCal && KOS.XmasCal.baubles ? KOS.XmasCal.baubles() : []);
  // a string of fairy lights in map px: a sagging wire between posts, a bulb every few px in four colours
  function xLightsSvg(run) {
    const a = run.hdg * Math.PI / 180, x0 = run.from[0], y0 = run.from[1];
    const pts = [];
    const at = d => PROJ.p(x0 + Math.sin(a) * d, y0 - Math.cos(a) * d), e0 = at(0), e1 = at(run.len);
    const n = Math.max(4, Math.round(Math.hypot(e1[0] - e0[0], e1[1] - e0[1]) / 9)); // a bulb every ~9 map px
    for (let i = 0; i <= n; i++) pts.push(at(run.len * i / n));
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const L = Math.min(...xs) - 8, T = Math.min(...ys) - 8, W = Math.max(...xs) - L + 8, H = Math.max(...ys) - T + 12;
    const C = ['#ff5a4f', '#ffd36a', '#5fd38a', '#7ec8ff'];
    let wire = '', bulbs = '';
    for (let i = 0; i < pts.length - 1; i++) {
      const p = [pts[i][0] - L, pts[i][1] - T], q = [pts[i + 1][0] - L, pts[i + 1][1] - T];
      const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2 + 3;
      wire += (i ? '' : 'M' + p[0].toFixed(1) + ' ' + p[1].toFixed(1)) + 'Q' + mx.toFixed(1) + ' ' + (my + 3).toFixed(1) + ' ' + q[0].toFixed(1) + ' ' + q[1].toFixed(1);
      bulbs += '<circle cx="' + mx.toFixed(1) + '" cy="' + (my + 1.6).toFixed(1) + '" r="3.4" fill="' + C[i % 4] + '"/><circle cx="' + mx.toFixed(1) + '" cy="' + (my + 1.6).toFixed(1) + '" r="6.5" fill="' + C[i % 4] + '" opacity=".28"/>';
    }
    return `<svg class="hx hx-lights" style="left:${L.toFixed(1)}px;top:${T.toFixed(1)}px;width:${W.toFixed(1)}px;height:${H.toFixed(1)}px" viewBox="0 0 ${W.toFixed(1)} ${H.toFixed(1)}" aria-hidden="true"><path d="${wire}" fill="none" stroke="#2a2f3d" stroke-width="1.4"/>${bulbs}</svg>`;
  }
  function xTreeHtml() { return KOS.XmasArt.tree(xBaubles(), { big: true }); }
  function xdecoHtml() {
    if (!xmasDeco()) return '';
    const A = KOS.XmasArt;
    return '<div class="hub-deco hub-xdeco" aria-hidden="true">' + HA('xdeco').map(d =>
      `<span class="hd hx-${d[0]}" style="${pct(PROJ.p(d[1], d[2]))};width:${d[3]}px">${d[0] === 'present' ? A.present(d[4]) : A[d[0]]()}</span>`).join('') +
      HA('xlights').map(xLightsSvg).join('') +
      `<span class="hd hx-bigtree" style="${pct(PROJ.p(HA('xtree')[0], HA('xtree')[1]))};--w:${HA('xtree')[2]}px">${xTreeHtml()}</span></div>`;
  }
  // the 12 hub elves (spot.at in js/ui/xmas.js): counter-scaled like the pins, so the tap target stays >= 44 px at
  // every zoom. A layer under the pins (never on a label or badge), each elf a small peek over a snowdrift (css/xmas.css).
  // Synced, not rebuilt: an elf that was just found keeps its hop-away animation.
  function syncHubElves() {
    const R = state && state.root, X = KOS.Xmas, XCal = XC();
    if (!R || !X || !XCal) return;
    let layer = R.querySelector('.hub-elves');
    const s = X.state();
    // out on open water (spot.water) an elf peeks over an ice floe, hat and eyes only; on land over a snowdrift
    const want = X.ELVES.filter(e => e.spot && e.spot.screen === 'hub' && e.spot.at && X.isElfVisible(e.n, null, s));
    if (!want.length && !layer) return;
    if (!layer) { layer = document.createElement('div'); layer.className = 'hub-elves'; R.querySelector('.hub-pins').before(layer); }
    layer.querySelectorAll('[data-xmas-elf]').forEach(b => { if (!b.classList.contains('is-found') && !want.some(e => e.n === +b.getAttribute('data-xmas-elf'))) b.remove(); });
    want.forEach(e => {
      if (layer.querySelector('[data-xmas-elf="' + e.n + '"]')) return;
      layer.insertAdjacentHTML('beforeend', XCal.elfHtml(e.n, pct(PROJ.p(e.spot.at[0], e.spot.at[1])), 'hub-elf' + (e.spot.water ? ' hub-elf-water' : '') + (e.spot.snug ? ' hub-elf-snug' : ''), s));
    });
  }

  function mount(sectionEl) {
    if (!sectionEl) sectionEl = typeof document !== 'undefined' && document.getElementById('screen-hub');
    if (!sectionEl) return;
    if (state && state.host === sectionEl && sectionEl.contains(state.root)) { refresh(); state.paused = false; return; }
    if (state) unmount();
    if (!KOS.World) { sectionEl.textContent = 'KOS.World missing'; return; }
    const mountT0 = performance.now();
    KOS.Diag && KOS.Diag.mark('hub mount start');
    const dev = /hubsvg=1/.test((root.location && root.location.hash) || ''); // dev: rebuild the full vector map instead of the image (the only vector path, both variants)
    const isLite = lite.effective();
    if (!mapCache) mapCache = buildMap(dev ? 'full' : 'live');
    setRich();
    if (!RICH || dev) cloudsCache = '';
    else if (!isLite && cloudsCache === null) cloudsCache = buildClouds();
    const rootEl = document.createElement('div');
    rootEl.className = 'hub' + (isLite ? ' hub-lite' : '');
    rootEl.innerHTML = `<h1 class="sr-only" data-k="hub.title"></h1><div class="hub-viewport"><div class="hub-stage" style="width:${PROJ.W}px;height:${PROJ.H}px">${dev ? '' : baseHtml(isLite)}${mapCache}<div class="hub-labels">${labelsHtml()}</div>${decoHtml()}${xdecoHtml()}${cloudsCache || ''}<div class="hub-pins">${AREAS.map(pinHtml).join('')}${promoPinHtml()}</div></div></div>
      ${topHtml()}${xmasBarHtml()}
      <div class="hub-zoom"><button type="button" class="hub-glass hub-places-btn" data-act="places">${icon('list')}</button><button type="button" class="hub-glass" data-act="zin">${icon('plus')}</button><button type="button" class="hub-glass" data-act="zout">${icon('minus')}</button><button type="button" class="hub-glass" data-act="home">${icon('home')}</button></div>
      <div class="hub-compass" aria-hidden="true"><svg viewBox="-30 -30 60 60"><circle r="27" fill="rgba(13,19,33,.55)" stroke="rgba(255,255,255,.25)"/><path d="M0 -24L5 0L0 4L-5 0Z" fill="#ff5a5a"/><path d="M0 24L5 0L0 -4L-5 0Z" fill="#e8eef8"/><text y="-12" text-anchor="middle" font-size="9" fill="#fff" font-weight="800" dy="-3">N</text></svg></div>
      <div class="hub-bottom"><div class="hub-next hub-glass" hidden><div class="hub-next-txt"><small data-k="hub.next"></small><b class="hub-next-title"></b></div><button type="button" class="hub-next-go" data-act="next">${icon('play')}<span data-k="hub.play"></span></button></div><div class="hub-hint" data-k="hub.hint"></div></div>`;
    KOS.Diag && KOS.Diag.mark('hub html built');
    sectionEl.classList.add('hub-host');
    sectionEl.innerHTML = '';
    sectionEl.appendChild(rootEl);
    const vp = rootEl.querySelector('.hub-viewport'), stage = rootEl.querySelector('.hub-stage');
    lastInv = ''; if (applyRaf) { cancelAnimationFrame(applyRaf); applyRaf = 0; }
    state = { host: sectionEl, root: rootEl, vp, stage, tx: 0, ty: 0, s: 1, min: 1, max: 4, pointers: new Map(), listeners: [], unsub: [] };
    // place pins
    for (const a of AREAS) {
      const w = KOS.World.poi[a.anchor];
      const q = PROJ.p(w.x, w.y);
      const el = rootEl.querySelector(`.hub-pin[data-area="${a.id}"]`);
      el.style.left = ((q[0] + a.off[0]) / PROJ.W * 100).toFixed(3) + '%';
      el.style.top = ((q[1] + a.off[1]) / PROJ.H * 100).toFixed(3) + '%';
    }
    rootEl.querySelectorAll('.hub-pin-event').forEach(evPin => {
      const ev = eventById(evPin.getAttribute('data-ev')), q = PROJ.p(ev.at.x, ev.at.y);
      evPin.style.left = ((q[0] + ev.off[0]) / PROJ.W * 100).toFixed(3) + '%';
      evPin.style.top = ((q[1] + ev.off[1]) / PROJ.H * 100).toFixed(3) + '%';
    });
    const reduce = lite.reduced();
    const mapSvg = () => rootEl.querySelector('svg.hub-map');
    const stopMap = () => { try { const m = mapSvg(); m && m.pauseAnimations(); } catch (e) { /* ignore */ } };
    const goLite = (why, remember) => {
      if (!state || state.root !== rootEl || rootEl.classList.contains('hub-lite')) return;
      rootEl.classList.add('hub-lite'); stopMap();
      state.liteWhy = why;
      KOS.Diag && KOS.Diag.mark('hub -> still map (' + why + ')');
      if (remember) lite.remember(why);
    };
    state.goLite = goLite;
    if (reduce) { rootEl.classList.add('hub-reduced'); stopMap(); }
    // the base image failed to load (offline cache miss, old file): fall back to the full vector map
    const baseImg = rootEl.querySelector('.hub-base');
    if (baseImg) baseImg.addEventListener('error', () => {
      if (!state || state.root !== rootEl) return;
      const m = mapSvg(); if (!m) return;
      const t = document.createElement('div'); t.innerHTML = buildMap('full'); m.replaceWith(t.firstChild);
      if (rootEl.classList.contains('hub-lite') || reduce) stopMap();
    });
    // SMIL parked until the first frames have been painted, and while the page is hidden
    if (reduce || isLite) stopMap();
    else {
      stopMap();
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (!state || state.root !== rootEl || rootEl.classList.contains('hub-lite') || rootEl.classList.contains('is-dragging') || document.hidden) return;
        try { mapSvg().unpauseAnimations(); } catch (e) { /* ignore */ }
      }));
    }
    {
      const onVis = () => {
        if (!state || state.root !== rootEl || rootEl.classList.contains('hub-lite') || rootEl.classList.contains('hub-reduced')) return;
        try { if (document.hidden) mapSvg().pauseAnimations(); else if (!rootEl.querySelector('.is-dragging')) mapSvg().unpauseAnimations(); } catch (e) { /* ignore */ }
      };
      document.addEventListener('visibilitychange', onVis);
      state.listeners.push(() => document.removeEventListener('visibilitychange', onVis));
    }
    // slow-device safety net: time the first painted frame and the frames of the first ~2 s. Too slow (first frame >
    // 1.5 s, median frame > 50 ms) -> lite mode now and remembered for the next visits; merely sluggish (mean > 24 ms)
    // -> lite for this visit only. Works off rAF timestamps, so tests can stub them.
    const probe = () => {
      if (reduce || !state || state.root !== rootEl) return;
      const jsMs = performance.now() - mountT0;
      let a = 0, last = 0, raf = 0; const ds = [];
      const stop = () => cancelAnimationFrame(raf);
      const onHide = () => { if (document.hidden) { stop(); document.removeEventListener('visibilitychange', onHide); } };
      document.addEventListener('visibilitychange', onHide);
      state.listeners.push(() => { stop(); document.removeEventListener('visibilitychange', onHide); });
      const tick = (now) => {
        if (!state || state.root !== rootEl || document.hidden) return;
        if (!a) { a = last = now; raf = requestAnimationFrame(tick); return; }
        const d = now - last; last = now;
        if (!ds.length) {
          state.firstFrameMs = Math.round(jsMs + d);
          if (state.firstFrameMs > 1500) { goLite('first-frame', true); return; }
        }
        ds.push(d);
        if (now - a < 2200 && ds.length < 40) { raf = requestAnimationFrame(tick); return; }
        const rest = ds.slice(1).sort((x, y) => x - y);
        if (!rest.length) return;
        const med = rest[rest.length >> 1], avg = rest.reduce((x, y) => x + y, 0) / rest.length;
        state.medianMs = Math.round(med);
        if (med > 50) goLite('frames', true);
        else if (avg > 24 && !(Math.abs(med - 33.3) <= 3 && rest[Math.floor(rest.length * 0.95)] - med <= 6) && !rootEl.classList.contains('hub-lite')) { goLite('frames-soft', false); if (KOS.Perf) KOS.Perf.level = Math.min(KOS.Perf.level, 2); }
      };
      raf = requestAnimationFrame(tick);
    };
    state.probe = probe;
    bindInput();
    rootEl.addEventListener('click', onClick);
    const on = (ev, fn) => { if (KOS.Events && KOS.Events.on) { KOS.Events.on(ev, fn); state.unsub.push(() => KOS.Events.off && KOS.Events.off(ev, fn)); } };
    ['progress', 'lang', 'profile', 'settings', 'activities:changed', 'badge', 'xmas'].forEach(ev => on(ev, refresh));
    const ro = () => fit(false);
    root.addEventListener('resize', ro);
    state.listeners.push(() => root.removeEventListener('resize', ro));
    refresh();
    fit(true);
    KOS.Diag && KOS.Diag.mark('hub mount end (JS done)');
    const hint = rootEl.querySelector('.hub-hint');
    const hideHint = () => hint && hint.classList.add('is-gone');
    const ht = setTimeout(hideHint, 7000);
    vp.addEventListener('pointerdown', hideHint, { once: true });
    state.listeners.push(() => clearTimeout(ht));
    // one-time trainer tip when some place is not fully on screen: the small hint above is hidden on phones (next card)
    // and in landscape. Shown until the first drag (or a tap on it), then never again (TIP_KEY).
    {
      const tt = setTimeout(() => {
        try {
          if (!state || state.root !== rootEl || KOS.Storage.get(TIP_KEY, false)) return;
          if (document.querySelector('.coach, .dialog-wrap, .seatbar')) return; // welcome/onboarding (or the live race's "Fortsæt live-løbet") first; try again next visit
          const vr = vp.getBoundingClientRect();
          const away = Array.from(rootEl.querySelectorAll('.hub-pin')).some(p => {
            const r = p.getBoundingClientRect();
            return r.left < vr.left || r.right > vr.right || r.top < vr.top || r.bottom > vr.bottom; // not fully on screen
          });
          if (!away || !KOS.UI || !KOS.UI.coach) return;
          const seen = () => { try { KOS.Storage.set(TIP_KEY, true); } catch (e) { /* ignore */ } };
          state.tip = KOS.UI.coach(t('hub.swipeTip'), { pos: 'bottom', ms: 0, coach: 'jesper', onClose: seen });
        } catch (e) { /* the tip is optional */ }
      }, 1200);
      state.listeners.push(() => { clearTimeout(tt); if (state.tip) state.tip.close(true); });
    }
    // seasonal events: their hello (a one-time toast, the calendar's daily coach line) shortly after the hub opens
    if (eventsOn().length) {
      const et = setTimeout(() => {
        if (!state || state.root !== rootEl || document.querySelector('.dialog-wrap')) return;
        eventsOn().forEach(e => { try { e.hello(); } catch (err) { /* optional */ } });
      }, 1800);
      state.listeners.push(() => { clearTimeout(et); if (state.xmasCoach) state.xmasCoach.close(true); });
    }
    {
      let shown = false;
      const show = (how) => {
        if (shown) return; shown = true;
        KOS.Diag && KOS.Diag.mark('hub map image ' + (how || 'decoded'));
        requestAnimationFrame(() => { if (state && state.root === rootEl) { rootEl.classList.add('hub-in'); KOS.Diag && KOS.Diag.mark('hub first frame'); probe(); } });
      };
      const bi = rootEl.querySelector('.hub-base');
      if (bi && bi.decode) { bi.decode().then(() => show('decoded'), () => show('decode failed')); const t = setTimeout(() => show('not decoded after 1.5 s'), 1500); state.listeners.push(() => clearTimeout(t)); }
      else show('(no decode API)');
    }
  }

  function unmount() {
    if (!state) return;
    clearTimeout(state.moveT);
    for (const off of state.listeners) off();
    for (const off of state.unsub) off();
    if (state.root && state.root.parentNode) state.root.parentNode.removeChild(state.root);
    if (state.host) state.host.classList.remove('hub-host');
    state = null;
  }

  // "Live-kapsejlads" is reachable from the hub whatever the progress (spec: live must always be reachable); only the status file decides
  function syncLive(R) {
    const M = KOS.MPStatus, b = R.querySelector('[data-act="live"]');
    if (!b || !M) return;
    const show = () => { b.hidden = !M.visible(); b.classList.toggle('is-closed', !b.hidden && (M.cached() || {}).mode === 'closed'); };
    show();
    if (!R.__liveAsked) { R.__liveAsked = true; M.refresh().then(show); }
  }
  function refresh() {
    if (!state) return;
    const R = state.root;
    R.querySelectorAll('[data-k]').forEach(el => { el.textContent = t(el.getAttribute('data-k')); });
    R.querySelector('[data-act="settings"]').setAttribute('aria-label', t('hub.settings'));
    R.querySelector('[data-act="live"]').setAttribute('aria-label', t('live.title'));
    syncLive(R);
    R.querySelector('[data-act="garage"]').setAttribute('aria-label', t('hub.garage'));
    R.querySelector('[data-act="zin"]').setAttribute('aria-label', t('hub.zoomIn'));
    R.querySelector('[data-act="zout"]').setAttribute('aria-label', t('hub.zoomOut'));
    R.querySelector('[data-act="home"]').setAttribute('aria-label', t('hub.recenter'));
    R.querySelector('[data-act="places"]').setAttribute('aria-label', t('hub.places'));
    R.querySelector('[data-act="places"]').setAttribute('title', t('hub.places'));
    R.querySelectorAll('.hub-pin-event').forEach(el => {
      const ev = eventById(el.getAttribute('data-ev'));
      el.querySelector('.hub-pin-name').textContent = ev.name();
      el.querySelector('.hub-pin-sub').textContent = ev.sub();
      el.setAttribute('aria-label', ev.aria());
      el.classList.toggle('is-ready', !!(ev.ready && ev.ready()));
    });
    const xt = R.querySelector('.hx-bigtree');
    if (xt) { const k = xBaubles().join(''); if (xt.dataset.b !== k) { xt.dataset.b = k; xt.innerHTML = xTreeHtml(); } }
    syncHubElves();
    const xb = R.querySelector('.hub-xmas');
    if (xb) { const nb = document.createElement('div'); nb.innerHTML = xmasBarHtml(); if (nb.firstChild) xb.replaceWith(nb.firstChild); else xb.remove(); }
    // profile
    let prof = null;
    try { prof = KOS.Storage && KOS.Storage.profile(); } catch (e) { /* ignore */ }
    const name = (prof && prof.name) || t('hub.sailor');
    R.querySelector('.hub-name').textContent = name;
    R.querySelector('[data-act="profile"]').setAttribute('aria-label', t('hub.profile') + ': ' + name);
    const av = R.querySelector('.hub-avatar');
    let avHtml = '';
    try { if (KOS.Sprites && KOS.Sprites.avatar && prof) avHtml = KOS.Sprites.avatar(prof) || ''; } catch (e) { avHtml = ''; }
    if (typeof avHtml !== 'string' || avHtml.indexOf('<') < 0) {
      const jacket = (prof && prof.avatar && prof.avatar.jacket) || '#ff7a3d';
      avHtml = `<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="20" fill="#2a3b5c"/><path d="M6 40c1-9 7-13 14-13s13 4 14 13z" fill="${esc(jacket)}"/><circle cx="20" cy="17" r="8" fill="#f2c7a0"/><path d="M12 15c0-6 4-9 8-9s8 3 8 9c-3-2-6-3-8-3s-5 1-8 3z" fill="#5a3a22"/><text x="20" y="38" text-anchor="middle" font-size="7" font-weight="900" fill="#fff">${esc(name.charAt(0).toUpperCase())}</text></svg>`;
    }
    av.innerHTML = avHtml;
    // xp / rank
    let xp = 0; try { xp = KOS.Storage ? KOS.Storage.xp() : 0; } catch (e) { /* ignore */ }
    // same ranks as the Sejlerpas (KOS.App.rankOf); fallback: 500 XP per level
    const rk = KOS.App && KOS.App.rankOf ? KOS.App.rankOf(xp) : { level: Math.floor(xp / 500) + 1, key: null, frac: (xp % 500) / 500, toNext: 500 - xp % 500 };
    const rank = rk.key ? t(rk.key) : t('hub.rank.' + Math.min(7, rk.level - 1));
    R.querySelector('.hub-rank').textContent = t('hub.level', { n: rk.level }) + ' · ' + rank;
    R.querySelector('.hub-xp i').style.width = (Math.max(0, Math.min(1, rk.frac)) * 100).toFixed(1) + '%';
    R.querySelector('.hub-lvl').textContent = rk.level;
    R.querySelector('.hub-xp').setAttribute('title', xp + ' XP' + (rk.toNext ? ' · ' + t('hub.toNext', { n: rk.toNext }) : ''));
    // stars
    const have = totalStars();
    let max = 0; try { max = KOS.Activities ? KOS.Activities.maxStars() : 0; } catch (e) { /* ignore */ }
    R.querySelector('.hub-stars-have').textContent = have;
    R.querySelector('.hub-stars-max').textContent = max ? '/' + max : '';
    R.querySelector('.hub-stars').setAttribute('aria-label', t('hub.totalStars') + ': ' + have);
    // pins
    const next = nextActivity();
    for (const a of AREAS) {
      const el = R.querySelector(`.hub-pin[data-area="${a.id}"]`);
      const st = areaStars(a.id), need = areaLockStars(a.id), locked = need > 0;
      el.querySelector('.hub-pin-name').textContent = t('hub.loc.' + a.id);
      const cnt = el.querySelector('.hub-pin-count');
      el.querySelector('.hub-pin-stars .hub-star').style.display = locked ? 'none' : '';
      if (locked) cnt.textContent = t('hub.needStars', { n: a.minStars });
      else if (st.count) cnt.textContent = t('hub.stars', st);
      else cnt.textContent = t('hub.sub.' + a.id);
      el.classList.toggle('is-locked', locked);
      el.classList.toggle('is-empty', !locked && !st.count);
      el.classList.toggle('is-done', !locked && st.count > 0 && st.have >= st.max);
      el.classList.toggle('is-next', !!(next && next.area === a.id));
      const isNew = !locked && areaHasNew(a.id);
      const nb = el.querySelector('.hub-pin-new');
      nb.textContent = isNew ? t('hub.new') : '';
      nb.hidden = !isNew;
      // first-timers: the sailing school is where to begin until the first lesson is done
      const sp = el.querySelector('.hub-pin-start');
      const startHere = a.id === 'school' && !locked && !firstLessonDone();
      sp.textContent = startHere ? t('hub.startHere') : '';
      sp.hidden = !startHere;
      el.classList.toggle('is-start', startHere);
      if (startHere) { nb.hidden = true; nb.textContent = ''; }
      el.setAttribute('aria-label', t('hub.loc.' + a.id) + (locked ? ' — ' + t('hub.locked') : st.count ? ' — ' + st.have + '/' + st.max + ' ★' : ''));
    }
    // next card
    const card = R.querySelector('.hub-next');
    if (next) {
      card.hidden = false;
      card.querySelector('.hub-next-title').textContent = (KOS.tt ? KOS.tt(next.title) : (next.title && (next.title.da || next.title.en))) || next.id;
      card.dataset.id = next.id;
    } else card.hidden = true;
  }

  // ------------------------------------------------------------------ pan / zoom
  // one style write per frame (pointermove can fire at 120+ Hz on phones); --inv only changes on zoom, and
  // rewriting it restyles every pin, which made the map flash while dragging on mobile
  let applyRaf = 0, lastInv = '';
  function applySoon() {
    if (applyRaf) return;
    applyRaf = requestAnimationFrame(() => { applyRaf = 0; apply(); });
  }
  function setTransform(s, promoted) {
    s.stage.style.transform = (promoted ? `translate3d(${s.tx.toFixed(1)}px, ${s.ty.toFixed(1)}px, 0)` : `translate(${s.tx.toFixed(1)}px, ${s.ty.toFixed(1)}px)`) + ` scale(${s.s.toFixed(4)})`;
  }
  function apply() {
    const s = state;
    if (!s || !s.stage) return;
    // the stage is only a promoted compositor layer while it moves (drag, pinch, zoom easing): kept permanently it is one
    // ~5400x4854 device-px layer on a 3x phone, which WebKit tiles and holds in memory. At rest it is drawn plain, crisp.
    if (!s.moving) { s.moving = true; s.stage.classList.add('is-moving'); }
    clearTimeout(s.moveT);
    s.moveT = setTimeout(() => { if (state !== s) return; s.moving = false; s.stage.classList.remove('is-moving'); setTransform(s, false); }, 700);
    setTransform(s, true);
    const inv = (1 / s.s).toFixed(3);
    if (inv !== lastInv) { lastInv = inv; s.stage.style.setProperty('--inv', inv); }
  }
  function clamp() {
    const s = state, vw = s.vp.clientWidth, vh = s.vp.clientHeight;
    s.s = Math.max(s.min, Math.min(s.max, s.s));
    const w = PROJ.W * s.s, h = PROJ.H * s.s;
    // keep a little room under the top bar
    const topPad = 0, botPad = 0;
    s.tx = w <= vw ? (vw - w) / 2 : Math.min(0, Math.max(vw - w, s.tx));
    s.ty = h <= vh ? (vh - h) / 2 : Math.min(topPad, Math.max(vh - h - botPad, s.ty));
  }
  function centerOn(wx, wy, scale, mapCoords) {
    const s = state, vw = s.vp.clientWidth, vh = s.vp.clientHeight;
    const q = mapCoords ? [wx, wy] : PROJ.p(wx, wy);
    if (scale) s.s = scale;
    s.tx = vw / 2 - q[0] * s.s;
    s.ty = vh * 0.5 - q[1] * s.s;
    clamp(); apply();
  }
  function fit(initial) {
    if (!state) return;
    const s = state, vw = s.vp.clientWidth || root.innerWidth, vh = s.vp.clientHeight || root.innerHeight;
    const cover = Math.max(vw / PROJ.W, vh / PROJ.H);
    const old = s.min;
    // true map, phone portrait: the box of every pin (map px, 90 css px margin) must fit between the top bar and the bottom
    // card (260 css px together); where cover is too large for that, the minimum zoom drops so the first view holds all the pins
    const portrait = vh > vw * 1.1;
    let box = null;
    if (portrait && KOS.World.variant === 'true') {
      // pins keep their size on screen, so their 90 css px margin (the widest pin element is ~130 px) is 90 / scale map px: the scale and the margin are solved together
      let sc = cover;
      for (let i = 0; i < 3; i++) {
        box = pinBox(90 / sc);
        sc = Math.min(vw / (box.x1 - box.x0), (vh - 260) / (box.y1 - box.y0));
      }
      s.min = Math.min(cover, sc);
    } else s.min = cover;
    s.max = Math.max(cover * 3.2, 1.6);
    if (initial && box) {
      // true map on a phone: the pins' box in the middle of the free band (40 css px above the screen's middle)
      const sc = s.min;
      centerOn((box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2 + 40 / sc, sc, true);
    } else if (initial) {
      // phones: zoom so the bay + channel fill the screen; desktop: show (nearly) the whole map
      // map-px framing: portrait shows the bay + club, landscape shows bay → Sound
      const club = PROJ.p(KOS.World.poi.club.x, KOS.World.poi.club.y), race = PROJ.p(KOS.World.poi.race.x, KOS.World.poi.race.y), bay = PROJ.p(-600, -700);
      const school = PROJ.p(KOS.World.poi.school.x, KOS.World.poi.school.y), bayPin = PROJ.p(KOS.World.poi.bay.x, KOS.World.poi.bay.y);
      const nav = PROJ.p(KOS.World.poi.nav.x, KOS.World.poi.nav.y);
      if (portrait) {
        const x0 = school[0] - 125, x1 = vw >= 600 ? nav[0] + 150 : club[0] + 250;
        const sc = Math.max(cover, vw / (x1 - x0));
        centerOn((x0 + x1) / 2, (bayPin[1] + club[1]) / 2 + 40 + 70 / sc, sc, true); // + keeps the club pin clear of the bottom card
      } else {
        const x0 = bay[0] - 40, x1 = race[0] + 140, y0 = race[1] - 70, y1 = club[1] + 210; // room for the top bar and the bottom card
        const sc = Math.max(cover, Math.min(vw / (x1 - x0), (vh - 70) / (y1 - y0)));
        centerOn((x0 + x1) / 2, (y0 + y1) / 2 - 35 / sc, sc, true);
      }
      // keep the place pins clear of the top bar and the bottom card. The free area comes from the real element rects,
      // then the shift that shows the most pins (and surely the suggested one, "Næste udfordring") wins.
      {
        const vr = s.vp.getBoundingClientRect();
        const top = vr.top + 8, bot = vr.bottom - 8, left = vr.left + 8, right = vr.right - 8;
        const R_ = s.root;
        // everything the pins must stay clear of: top bar cards, the next-challenge card, zoom buttons, compass
        const obst = [];
        R_.querySelectorAll('.hub-top .hub-glass, .hub-xmas > *, .hub-next, .hub-zoom button, .hub-compass').forEach(el => {
          if (el.hidden) return;
          const r = el.getBoundingClientRect();
          if (r.width && r.height) obst.push({ l: r.left - 4, r: r.right + 4, t: r.top - 4, b: r.bottom + 4 });
        });
        const pins = Array.from(R_.querySelectorAll('.hub-pin'));
        const rects = pins.map(el => el.getBoundingClientRect());
        const nextEl = R_.querySelector('.hub-pin.is-next');
        const nextI = nextEl ? pins.indexOf(nextEl) : -1;
        const vw_ = s.vp.clientWidth, vh_ = s.vp.clientHeight, w_ = PROJ.W * s.s, h_ = PROJ.H * s.s;
        const loX = w_ <= vw_ ? s.tx : vw_ - w_, hiX = w_ <= vw_ ? s.tx : 0, loY = h_ <= vh_ ? s.ty : vh_ - h_, hiY = h_ <= vh_ ? s.ty : 0;
        // same search as before, as plain loops over flat arrays (6561 shifts x pins x obstacles: the closure version cost ~250 ms on a phone)
        const np = rects.length, no = obst.length;
        const pl = new Float64Array(np), pr = new Float64Array(np), pt = new Float64Array(np), pb = new Float64Array(np);
        for (let i = 0; i < np; i++) { pl[i] = rects[i].left; pr[i] = rects[i].right; pt[i] = rects[i].top; pb[i] = rects[i].bottom; }
        let best = null;
        for (let dy = -320; dy <= 320; dy += 8) {
          const ay = Math.max(loY, Math.min(hiY, s.ty + dy)) - s.ty;
          for (let dx = -320; dx <= 320; dx += 8) {
            const ax = Math.max(loX, Math.min(hiX, s.tx + dx)) - s.tx;
            let n = 0, nextIn = false;
            for (let i = 0; i < np; i++) {
              const L_ = pl[i] + ax, R2 = pr[i] + ax, T_ = pt[i] + ay, B_ = pb[i] + ay;
              if (L_ < left || R2 > right || T_ < top || B_ > bot) continue;
              let hit = false;
              for (let k = 0; k < no; k++) { const o = obst[k]; if (L_ < o.r && R2 > o.l && T_ < o.b && B_ > o.t) { hit = true; break; } }
              if (hit) continue;
              n++; if (i === nextI) nextIn = true;
            }
            const score = n * 100 + (nextIn ? 150 : 0) - (Math.abs(ax) + Math.abs(ay)) * 0.05;
            if (!best || score > best.score) best = { score, ax, ay };
          }
        }
        if (best && (best.ax || best.ay)) { s.tx += best.ax; s.ty += best.ay; clamp(); apply(); }
      }
    } else {
      s.s = s.s * (s.min / (old || s.min));
      clamp(); apply();
    }
  }
  // the map-px box of every hub pin (anchor + offset), grown by M map px on each side
  function pinBox(M) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    AREAS.forEach(a => {
      const w = KOS.World.poi[a.anchor];
      if (!w) return;
      const q = PROJ.p(w.x, w.y), x = q[0] + a.off[0], y = q[1] + a.off[1];
      x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
    });
    return { x0: x0 - M, y0: y0 - M, x1: x1 + M, y1: y1 + M };
  }
  function zoomAt(f, cx, cy) {
    const s = state;
    const ns = Math.max(s.min, Math.min(s.max, s.s * f));
    const k = ns / s.s;
    s.tx = cx - (cx - s.tx) * k;
    s.ty = cy - (cy - s.ty) * k;
    s.s = ns;
    clamp(); apply();
  }
  function bindInput() {
    const s = state, vp = s.vp;
    let drag = null, pinch = null, moved = 0;
    // While a finger moves the map, freeze every animation inside the big map SVG (CSS + SMIL boats/gulls): each
    // animation frame forces the phone to re-rasterise the whole map layer while it is being dragged, which shows
    // as flashing on Android. They resume when the finger lifts.
    const frozenByUs = () => s.root.classList.contains('hub-reduced') || s.root.classList.contains('hub-lite');
    const freeze = on => {
      vp.classList.toggle('is-dragging', on);
      if (on && s.tip) { s.tip.close(); s.tip = null; } // the swipe tip has done its job
      const svg = s.root.querySelector('svg.hub-map');
      if (svg && !frozenByUs()) { try { if (on) svg.pauseAnimations(); else svg.unpauseAnimations(); } catch (e) { /* ignore */ } }
    };
    const local = (e) => { const r = vp.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
    const down = (e) => {
      if (e.button !== undefined && e.button > 0) return;
      s.pointers.set(e.pointerId, local(e));
      if (s.pointers.size === 1) { drag = { x: e.clientX, y: e.clientY, tx: s.tx, ty: s.ty }; moved = 0; }
      else if (s.pointers.size === 2) {
        const p = Array.from(s.pointers.values());
        pinch = { d: Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]), s: s.s, tx: s.tx, ty: s.ty, cx: (p[0][0] + p[1][0]) / 2, cy: (p[0][1] + p[1][1]) / 2 };
        drag = null; freeze(true);
      }
    };
    const move = (e) => {
      if (!s.pointers.has(e.pointerId)) return;
      s.pointers.set(e.pointerId, local(e));
      if (pinch && s.pointers.size >= 2) {
        const p = Array.from(s.pointers.values());
        const d = Math.hypot(p[0][0] - p[1][0], p[0][1] - p[1][1]);
        const cx = (p[0][0] + p[1][0]) / 2, cy = (p[0][1] + p[1][1]) / 2;
        const ns = Math.max(s.min, Math.min(s.max, pinch.s * d / (pinch.d || 1)));
        const k = ns / pinch.s;
        s.s = ns;
        s.tx = cx - (pinch.cx - pinch.tx) * k;
        s.ty = cy - (pinch.cy - pinch.ty) * k;
        moved = 99;
        clamp(); applySoon();
      } else if (drag) {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        moved = Math.max(moved, Math.hypot(dx, dy));
        if (moved > 6) {
          if (!vp.classList.contains('is-dragging')) freeze(true);
          s.tx = drag.tx + dx; s.ty = drag.ty + dy;
          clamp(); applySoon();
        }
      }
    };
    const up = (e) => {
      s.pointers.delete(e.pointerId);
      if (s.pointers.size < 2) pinch = null;
      if (s.pointers.size === 0) { drag = null; freeze(false); if (moved > 6) s.dragEndT = performance.now(); moved = 0; }
      else if (s.pointers.size === 1) { const p = Array.from(s.pointers.values())[0]; const r = vp.getBoundingClientRect(); drag = { x: p[0] + r.left, y: p[1] + r.top, tx: s.tx, ty: s.ty }; }
    };
    const wheel = (e) => {
      e.preventDefault();
      const p = local(e);
      zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0018)), p[0], p[1]);
    };
    const key = (e) => {
      if (!state || state.host.hidden) return;
      const st = 60;
      if (e.key === '+' || e.key === '=') zoomAt(1.25, vp.clientWidth / 2, vp.clientHeight / 2);
      else if (e.key === '-') zoomAt(0.8, vp.clientWidth / 2, vp.clientHeight / 2);
      else if (e.key === 'ArrowLeft') { s.tx += st; clamp(); apply(); }
      else if (e.key === 'ArrowRight') { s.tx -= st; clamp(); apply(); }
      else if (e.key === 'ArrowUp') { s.ty += st; clamp(); apply(); }
      else if (e.key === 'ArrowDown') { s.ty -= st; clamp(); apply(); }
      else return;
      e.preventDefault();
    };
    vp.addEventListener('pointerdown', down);
    root.addEventListener('pointermove', move);
    root.addEventListener('pointerup', up);
    root.addEventListener('pointercancel', up);
    vp.addEventListener('wheel', wheel, { passive: false });
    root.addEventListener('keydown', key);
    s.listeners.push(() => {
      vp.removeEventListener('pointerdown', down);
      root.removeEventListener('pointermove', move);
      root.removeEventListener('pointerup', up);
      root.removeEventListener('pointercancel', up);
      vp.removeEventListener('wheel', wheel);
      root.removeEventListener('keydown', key);
    });
  }

  // ------------------------------------------------------------------ clicks
  function sfx(name, o) { try { if (KOS.Audio && KOS.Audio.play) KOS.Audio.play(name, o); } catch (e) { /* ignore */ } }
  function go(screen, params) {
    if (KOS.App && KOS.App.show) KOS.App.show(screen, params);
    else if (KOS.Events && KOS.Events.emit) KOS.Events.emit('hub:navigate', { screen, params });
  }
  // the list of all places: always reachable, even when a pin is panned off screen
  const placeHtml = e => `<button type="button" class="hub-place hub-place-event hub-place-ev-${e.id}" data-act="event" data-ev="${e.id}" style="--c:${e.color}"><span class="hub-place-badge">${e.badge()}</span><span class="hub-place-txt"><b>${esc(e.name())}</b><small>${esc(e.sub())}</small></span></button>`;
  function togglePlaces(open) {
    if (!state) return;
    let box = state.root.querySelector('.hub-places');
    if (!open) { if (box) box.remove(); return; }
    if (box) return;
    const next = nextActivity();
    box = document.createElement('div');
    box.className = 'hub-places';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', t('hub.placesTitle'));
    box.innerHTML = `<div class="hub-places-in hub-glass"><h2>${esc(t('hub.placesTitle'))}</h2><div class="hub-places-grid">` +
      // the Julekalender first (it only lasts a few weeks); Halloween keeps its old place after the areas
      eventsOn().filter(e => e.first).map(placeHtml).join('') +
      AREAS.map(a => {
        const need = areaLockStars(a.id), st = areaStars(a.id);
        const sub = need > 0 ? t('hub.needStars', { n: a.minStars }) : st.count ? t('hub.stars', st) + ' ★' : t('hub.sub.' + a.id);
        return `<button type="button" class="hub-place${need > 0 ? ' is-locked' : ''}${next && next.area === a.id ? ' is-next' : ''}" data-area="${a.id}" style="--c:${a.color}"><span class="hub-place-badge">${icon(need > 0 ? 'lock' : a.icon)}</span><span class="hub-place-txt"><b>${esc(t('hub.loc.' + a.id))}</b><small>${esc(sub)}</small></span></button>`;
      }).join('') +
      eventsOn().filter(e => !e.first).map(placeHtml).join('') +
      `</div><button type="button" class="hub-places-close" data-act="places-close">${esc(t('hub.close'))}</button></div>`;
    state.root.appendChild(box);
    if (XC() && XC().dropElves) XC().dropElves('places', box);
    const first = box.querySelector('.hub-place.is-next') || box.querySelector('.hub-place');
    if (first && first.focus) first.focus();
  }
  function openArea(id, pin) {
    const need = areaLockStars(id);
    if (need > 0) {
      sfx('bump');
      if (pin) { pin.classList.remove('shake'); void pin.offsetWidth; pin.classList.add('shake'); }
      const msg = t('hub.lockedToast', { n: need, name: t('hub.loc.' + id) });
      // the race course is locked, but live racing never is: offer it right here (spec: live always reachable)
      if (id === 'race' && KOS.MPStatus && KOS.MPStatus.visible() && KOS.UI && KOS.UI.dialog) {
        KOS.UI.dialog({ icon: 'globe', title: t('hub.liveLockedTitle'), body: '<p>' + msg.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]) + '</p><p>' + t('hub.liveLockedBody') + '</p>',
          buttons: [{ labelKey: 'hub.close' }, { label: t('hub.liveLockedGo'), kind: 'primary', icon: 'globe', onClick: () => { KOS.MPStatus.open(); } }] });
        return;
      }
      if (KOS.UI && KOS.UI.toast) KOS.UI.toast(msg, { kind: 'info' });
      return;
    }
    sfx('tap');
    if (pin) pin.classList.add('is-pressed');
    setTimeout(() => { if (pin) pin.classList.remove('is-pressed'); go('area', { area: id }); }, 140);
  }
  function onClick(e) {
    if (!state) return;
    // swallow the click that ends a map drag
    if (state.dragEndT && performance.now() - state.dragEndT < 250 && state.vp.contains(e.target)) { state.dragEndT = 0; return; }
    const actEl = e.target.closest('[data-act]');
    if (actEl) {
      const act = actEl.getAttribute('data-act');
      const vp = state.vp;
      sfx('click');
      if (act === 'zin') zoomAt(1.35, vp.clientWidth / 2, vp.clientHeight / 2);
      else if (act === 'zout') zoomAt(1 / 1.35, vp.clientWidth / 2, vp.clientHeight / 2);
      else if (act === 'home') { state.stage.classList.add('is-easing'); centerOn(KOS.World.poi.club.x, KOS.World.poi.club.y - 200, Math.min(state.max, state.min * 1.8)); setTimeout(() => state && state.stage.classList.remove('is-easing'), 450); }
      else if (act === 'next') { const id = actEl.closest('.hub-next').dataset.id; if (id && KOS.App && KOS.App.play) KOS.App.play(id); else if (id) go('area', { area: KOS.Activities.get(id).area }); }
      else if (act === 'live') { if (KOS.MPStatus) KOS.MPStatus.open(); }
      else if (act === 'event') { const ev = eventById(actEl.getAttribute('data-ev')); if (ev && ev.on()) { if (actEl.classList.contains('hub-place')) togglePlaces(false); ev.open(); } }
      else if (act === 'xmas-elves') { if (KOS.XmasCal) KOS.XmasCal.gallery(); }
      else if (act === 'places') togglePlaces(true);
      else if (act === 'places-close') togglePlaces(false);
      else go(act);
      return;
    }
    const row = e.target.closest('.hub-place');
    if (row) { togglePlaces(false); openArea(row.getAttribute('data-area'), state.root.querySelector(`.hub-pin[data-area="${row.getAttribute('data-area')}"]`)); return; }
    if (e.target.classList && e.target.classList.contains('hub-places')) { togglePlaces(false); return; }
    const pin = e.target.closest('.hub-pin');
    if (pin) { openArea(pin.getAttribute('data-area'), pin); return; }
    const mover = e.target.closest('.hub-gull, .hub-mover');
    if (mover) {
      const kind = mover.getAttribute('data-kind');
      if (kind === 'gull') { sfx('gull', { pitch: 0.9 + Math.random() * 0.3 }); mover.classList.add('flee'); setTimeout(() => mover.classList.remove('flee'), 1600); }
      else if (kind === 'ferry' || kind === 'ship') sfx('hornLong');
      else if (kind === 'rib') sfx('hornShort');
      else sfx('whistle');
      mover.classList.remove('boing'); void mover.getBBox; mover.classList.add('boing');
      setTimeout(() => mover.classList.remove('boing'), 600);
    }
  }

  KOS.Hub = {
    mount, unmount, refresh,
    areas: AREAS.map(a => ({ id: a.id, icon: a.icon, color: a.color, minStars: a.minStars, anchor: KOS.World ? KOS.World.poi[a.anchor] : null })),
    isAreaUnlocked, areaLockStars,
    iconSvg: icon,
    get mounted() { return !!state; },
    justDragged: () => !!(state && state.dragEndT && performance.now() - state.dragEndT < 250),
    lite,
    get liteNow() { return !!(state && state.root.classList.contains('hub-lite')); },
    get probeInfo() { return state ? { firstFrameMs: state.firstFrameMs, medianMs: state.medianMs, why: state.liteWhy } : null; },
    staticSvg: () => buildMap('static'),
    _project: (x, y) => { PROJ = PROJ || makeProj(); return PROJ.p(x, y); },
  };
})(typeof window !== 'undefined' ? window : globalThis);
