// KØS SEJL 3D - minimap.js (spec 11.3): the corner map. A plain 2D canvas, no three.js.
//   createMinimap({ layer, World, venue, course, tr, onTap }) -> { update(f, dt), toggle(), show(on), enlarge(), resize(), dispose(), el, debug }
// Placement (css/view3d.css): landscape = left edge, 125 px above the bottom (the steering pads and the tiller own the corner), portrait = top-left. North up. The water and land silhouette (venue.land, breakwaters, piers from KOS.World) is pre-rendered into an offscreen canvas for the
// current window: feed.mapWindow if the mode gives one, else the course box + 20 m in a race, else 300 m around the player (re-rendered when the player leaves the middle).
// On top, every frame: start and finish lines, marks, the zones (rings and discs of the feed's zones layer: the school's stop disc and target rings, drawn at least 3 px wide), the next mark (ring + dotted line), laylines (the mode's L toggle), AI dots by hull
// colour, the player arrow, a wind arrow and the N. Reads the feed only. The OSM credit is the view's (index.js), it covers this data too.
const TAU = Math.PI * 2;
const CACHE_PX = 512, ENLARGE_MS = 4000;
export const COLORS = { water: '#2d6a8f', land: '#d8cba0', islet: '#c9bd92', mole: '#8d9096', pier: '#b39a7c', line: '#ffa24a', fline: '#4a9bff' };

/** The window (game metres) a race map shows: the course box + 20 m, made square. Pure, tested. */
export function courseWindow(course, me) {
  const pts = [];
  for (const m of (course && course.marks) || []) pts.push(m);
  for (const k of ['pin', 'com', 'fpin', 'fcom']) if (course && course[k]) pts.push(course[k]);
  if (me) pts.push(me);
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const p of pts) { if (!p || !isFinite(p.x) || !isFinite(p.y)) continue; x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); }
  if (x0 > x1) return { cx: 0, cy: 0, half: 150 };
  const half = Math.max(60, Math.max(x1 - x0, y1 - y0) / 2 + 20);
  return { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, half };
}

/**
 * Which window the map shows (spec 5.1 / 3.1), by priority: feed.mapWindow {cx,cy,half} (a mode's chart box, dock basin, arena), then the course window
 * of a race, then 300 m around the player. Pure: returns `cur` itself while it is still right, else a new window tagged with its source.
 */
export function pickWindow(f, cur) {
  const mw = f && f.mapWindow, me = f && f.me;
  if (mw && isFinite(mw.cx) && isFinite(mw.cy) && isFinite(mw.half) && mw.half > 0) {
    if (cur && cur.src === 'feed' && cur.cx === mw.cx && cur.cy === mw.cy && cur.half === mw.half) return cur;
    return { cx: mw.cx, cy: mw.cy, half: mw.half, src: 'feed' };
  }
  if (f && f.course) {
    if (cur && cur.src === 'course' && cur.course === f.course) return cur; // the course box is fixed for the race (it was framed with the player at the start)
    return Object.assign(courseWindow(f.course, me), { src: 'course', course: f.course });
  }
  if (!me) return cur;
  if (cur && cur.src === 'free' && Math.abs(me.x - cur.cx) <= 60 && Math.abs(me.y - cur.cy) <= 60) return cur;
  return { cx: me.x, cy: me.y, half: 150, src: 'free' };
}

/** The two laylines of a mark: heading of a boat on each, the far end 600 m away. Same formula as the 2D scene (noGo + 4 deg). */
export function laylineEnds(mark, windDir, noGo) {
  const ang = (noGo || 45 * Math.PI / 180) + 4 * Math.PI / 180, out = [];
  for (const s of [-1, 1]) { const h = windDir + s * ang; out.push({ s, x: mark.x - Math.sin(h) * 600, y: mark.y + Math.cos(h) * 600 }); }
  return out;
}

export function createMinimap({ layer, World, venue, course, me, tr, onTap }) {
  const doc = layer.ownerDocument;
  const el = doc.createElement('canvas');
  el.className = 'v3d-map';
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', tr ? tr('view3d.map.aria') : 'Map');
  layer.appendChild(el);
  const g = el.getContext('2d');
  const cache = doc.createElement('canvas'); cache.width = cache.height = CACHE_PX;
  const cg = cache.getContext('2d');
  let win = null, visible = true, big = 0, size = 0, dpr = 1, destroyed = false, lastNext = null, renders = 0;
  const G = (World && World.global) || {};
  const polys = { land: ((venue && venue.land) || [G.coast].concat(G.islands || [])).filter(Boolean), bw: G.breakwaters || [], piers: G.piers || [] };

  function drawPoly(c, poly, fill, s) {
    if (!poly || poly.length < 3) return;
    c.beginPath();
    for (let i = 0; i < poly.length; i++) { const p = poly[i], x = (p[0] - win.cx) * s + CACHE_PX / 2, y = (p[1] - win.cy) * s + CACHE_PX / 2; if (i) c.lineTo(x, y); else c.moveTo(x, y); }
    c.closePath(); c.fillStyle = fill; c.fill();
  }
  function renderCache() {
    renders++;
    const s = CACHE_PX / (win.half * 2);
    cg.fillStyle = COLORS.water; cg.fillRect(0, 0, CACHE_PX, CACHE_PX);
    polys.land.forEach((p, i) => drawPoly(cg, p, i === 0 ? COLORS.land : COLORS.islet, s));
    for (const p of polys.bw) drawPoly(cg, p, COLORS.mole, s);
    for (const p of polys.piers) drawPoly(cg, p, COLORS.pier, s);
  }
  function setWindow(w) { win = w; renderCache(); }
  if (course) setWindow(pickWindow({ course, me }, null));

  function resize() {
    if (destroyed) return;
    const vw = Math.max(1, layer.clientWidth || (doc.defaultView && doc.defaultView.innerWidth) || 1), vh = Math.max(1, layer.clientHeight || (doc.defaultView && doc.defaultView.innerHeight) || 1);
    const short = Math.min(vw, vh);
    const phone = !!(doc.body && doc.body.classList.contains('phone-ui')); // a phone's map is a little bigger (its 1/3 of the width reads on a 600 m window) and sits low on the left, clear of the rail, the sheet and the HUD
    size = Math.round(Math.max(88, Math.min(short * (big ? 0.6 : phone ? 0.3 : 0.22), big ? 520 : phone ? 150 : 200)));
    dpr = Math.min((doc.defaultView && doc.defaultView.devicePixelRatio) || 1, 2);
    el.style.width = el.style.height = size + 'px';
    el.width = el.height = Math.round(size * dpr);
    el.classList.toggle('v3d-map-big', !!big);
    el.classList.toggle('v3d-map-portrait', vh > vw);
    el.classList.toggle('v3d-map-phone', phone);
  }

  function enlarge() {
    big = ENLARGE_MS;
    resize();
  }
  el.addEventListener('pointerdown', e => { e.stopPropagation(); if (e.cancelable) e.preventDefault(); if (big) { big = 0; resize(); } else enlarge(); if (onTap) onTap(); });
  function show(on) { visible = !!on; el.style.display = visible ? '' : 'none'; return visible; }
  function toggle() { return show(!visible); }
  show(true);
  resize();

  function update(f, dt) {
    if (destroyed || !visible) return;
    if (big > 0) { big -= dt * 1000; if (big <= 0) { big = 0; resize(); } }
    const me = f.me;
    const nw = pickWindow(f, win);
    if (nw !== win && nw) setWindow(nw);
    if (!win) return;
    const S = size * dpr, s = S / (win.half * 2);
    const X = x => (x - win.cx) * s + S / 2, Y = y => (y - win.cy) * s + S / 2;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, S, S);
    g.save();
    g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 1, 0, TAU); // a round map: the window's corners do not show
    g.clip();
    g.drawImage(cache, 0, 0, S, S);
    const u = Math.max(1, S / 160); // line / dot unit
    const c = f.course;
    // the start and finish lines
    if (c) {
      g.lineWidth = 2 * u; g.lineCap = 'round';
      g.strokeStyle = COLORS.line; g.beginPath(); g.moveTo(X(c.pin.x), Y(c.pin.y)); g.lineTo(X(c.com.x), Y(c.com.y)); g.stroke();
      if (c.fpin) { g.strokeStyle = COLORS.fline; g.beginPath(); g.moveTo(X(c.fpin.x), Y(c.fpin.y)); g.lineTo(X(c.fcom.x), Y(c.fcom.y)); g.stroke(); }
    }
    const next = f.hud && f.hud.nextMark ? f.hud.nextMark() : null;
    lastNext = next ? { x: next.x, y: next.y, leg: next.leg, label: next.label } : null;
    // laylines (the mode's L toggle; only while a beat is being sailed)
    const ll = f.hud && f.hud.laylines ? f.hud.laylines() : null;
    if (ll && f.wind) {
      const wd = f.wind.dir != null ? f.wind.dir : f.wind.base.dir;
      g.setLineDash([6 * u, 5 * u]); g.lineWidth = 1.5 * u;
      for (const e of laylineEnds(ll, wd, me.cls && me.cls.noGo)) { g.strokeStyle = e.s > 0 ? 'rgba(24,169,87,.85)' : 'rgba(232,50,60,.85)'; g.beginPath(); g.moveTo(X(ll.x), Y(ll.y)); g.lineTo(X(e.x), Y(e.y)); g.stroke(); }
      g.setLineDash([]);
    }
    // marks
    for (const m of (c && c.marks) || []) {
      const yellow = m.kind === 'yellow' || m.kind === 'finish';
      g.fillStyle = yellow ? '#ffd21f' : '#ff6a13'; g.strokeStyle = '#fff'; g.lineWidth = 1 * u;
      g.beginPath(); g.arc(X(m.x), Y(m.y), 2.6 * u, 0, TAU); g.fill(); g.stroke();
    }
    // the feed's zones layer: target rings (dashed) and filled discs, at least a few pixels wide so a 9 m ring still shows on a 600 m map
    if (f.layers) for (const ly of f.layers) {
      if (!ly || ly.type !== 'zones' || !ly.list) continue;
      for (const e of ly.list) {
        if (!e || e.active === false || (e.type !== 'ring' && e.type !== 'disc') || !(e.r > 0) || !isFinite(e.x) || !isFinite(e.y) || e.r > win.half) continue;
        const col = typeof e.color === 'number' ? '#' + e.color.toString(16).padStart(6, '0') : (e.color || '#ffb547'), rr = Math.max(3.2 * u, e.r * s) * (e.pulse ? 1 + 0.08 * Math.sin((f.t || 0) * 5) : 1);
        g.beginPath(); g.arc(X(e.x), Y(e.y), rr, 0, TAU);
        if (e.type === 'disc') { g.globalAlpha = 0.35; g.fillStyle = col; g.fill(); g.globalAlpha = 1; }
        g.strokeStyle = col; g.lineWidth = 1.8 * u; if (e.dash) g.setLineDash([3 * u, 2.5 * u]); g.stroke(); g.setLineDash([]);
      }
    }
    // the next mark: highlighted, with a dotted line from the player
    if (next) {
      g.setLineDash([2 * u, 3 * u]); g.lineWidth = 1.4 * u; g.strokeStyle = '#ffe14a';
      g.beginPath(); g.moveTo(X(me.x), Y(me.y)); g.lineTo(X(next.x), Y(next.y)); g.stroke(); g.setLineDash([]);
      const pulse = 1 + 0.2 * Math.sin((f.t || 0) * 5);
      g.lineWidth = 2 * u; g.beginPath(); g.arc(X(next.x), Y(next.y), 5.5 * u * pulse, 0, TAU); g.stroke();
    }
    // AI boats by hull colour
    for (const b of f.boats) {
      if (b === me || b.hidden) continue;
      g.fillStyle = (b.colors && b.colors.hull) || '#ffffff'; g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 1 * u;
      g.beginPath(); g.arc(X(b.x), Y(b.y), 2.4 * u, 0, TAU); g.fill(); g.stroke();
    }
    // the player: an arrow along the heading (a hidden anchor, the live watch, is nobody's boat)
    if (!me.hidden) {
      g.save(); g.translate(X(me.x), Y(me.y)); g.rotate(me.heading);
      g.beginPath(); g.moveTo(0, -5.5 * u); g.lineTo(3.6 * u, 4 * u); g.lineTo(0, 2 * u); g.lineTo(-3.6 * u, 4 * u); g.closePath();
      g.fillStyle = '#fff'; g.fill(); g.lineWidth = 1.2 * u; g.strokeStyle = '#0d1321'; g.stroke(); g.restore();
    }
    g.restore();
    // the rim, the wind arrow (points downwind, drawn at the top rim) and N
    g.lineWidth = 2 * dpr; g.strokeStyle = 'rgba(255,255,255,.75)'; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 1, 0, TAU); g.stroke();
    const wd = f.wind ? (f.wind.dir != null ? f.wind.dir : f.wind.base.dir) : 0;
    g.save(); g.translate(S - 14 * u, 14 * u); g.rotate(wd + Math.PI);
    g.beginPath(); g.moveTo(0, -7 * u); g.lineTo(4 * u, 1 * u); g.lineTo(1.2 * u, 1 * u); g.lineTo(1.2 * u, 7 * u); g.lineTo(-1.2 * u, 7 * u); g.lineTo(-1.2 * u, 1 * u); g.lineTo(-4 * u, 1 * u); g.closePath();
    g.fillStyle = 'rgba(255,255,255,.95)'; g.fill(); g.strokeStyle = 'rgba(13,19,33,.8)'; g.lineWidth = 1 * u; g.stroke(); g.restore();
    g.fillStyle = '#fff'; g.font = 'bold ' + Math.round(9 * u) + 'px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.strokeStyle = 'rgba(13,19,33,.85)'; g.lineWidth = 2 * u; g.strokeText(tr ? tr('view3d.compass.n') : 'N', 14 * u, 12 * u); g.fillText(tr ? tr('view3d.compass.n') : 'N', 14 * u, 12 * u);
  }

  function dispose() { destroyed = true; el.remove(); }
  return {
    update, toggle, show, enlarge, resize, dispose, el,
    get visible() { return visible; },
    debug: { get next() { return lastNext; }, get big() { return big > 0; }, get size() { return size; }, get renders() { return renders; }, get window() { return win; } },
  };
}
