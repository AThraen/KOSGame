// KØS SEJL 3D - hud.js (spec 11.2): the 3D-only HUD additions, DOM and 2D canvas in the mode's layer (no three.js drawing here).
//   createHud({ layer, tr }) -> { update(f, dt, camera), resize(), text(str, color), dispose(), debug }
// The mode's own DOM HUD, race panel, penalty card, coach and on-screen controls are the same DOM over either canvas (spec 11.1). This adds:
//   the compass ribbon (north up, wind marker, next-mark bearing tick, no-go wedge when the mode's assist says so, and the school's two guides from feed.hud.extra():
//   a wedge for the heading sector the lesson wants (green while the boat is inside, white outside) and a gold marker where the turn arrow ends, with a chevron the way to turn),
//   the sail trim indicator (assist easy|normal: the boom against KOS.Physics.idealBoom, the sheet against KOS.Physics.idealSheet),
//   the off-screen next-mark arrow (screen edge, replaces the 2D drawTargetArrow), and the float texts of the mode's floatText.
// Reads the feed only. All elements have pointer-events none, so a touch on them reaches the layer.
const TAU = Math.PI * 2;
const SPAN = 110 * Math.PI / 180; // the ribbon shows 110 deg
const wrapPi = a => { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; };

export function createHud({ layer, tr }) {
  const doc = layer.ownerDocument;
  const root = doc.createElement('div');
  root.className = 'v3d-hud';
  const mk = (tag, cls, parent) => { const e = doc.createElement(tag); e.className = cls; (parent || root).appendChild(e); return e; };
  const ribbon = mk('canvas', 'v3d-compass');
  ribbon.setAttribute('role', 'img'); ribbon.setAttribute('aria-label', tr('view3d.compass.aria'));
  const trim = mk('canvas', 'v3d-trim');
  trim.setAttribute('role', 'img'); trim.setAttribute('aria-label', tr('view3d.trim.aria'));
  const arrow = mk('div', 'v3d-arrow'); arrow.style.display = 'none';
  const arrowTip = mk('i', 'v3d-arrow-tip', arrow), arrowTxt = mk('b', 'v3d-arrow-txt', arrow);
  layer.appendChild(root);
  const rg = ribbon.getContext('2d'), tg = trim.getContext('2d');
  let W = 0, H = 0, dpr = 1, frameN = 0, texts = 0, lastTrim = '', destroyed = false;
  const state = { arrow: false, noGoWedge: false, trimShown: false, trimGood: null, markBearing: null, sector: null, turn: null };
  let ribbonAria = '', ribbonKey = '', LW = 1, LH = 1;
  // styles are written only when they change: a write in the frame followed by a size read (the next frame's) forces a style and layout pass on phones (perf review 2026-12-22)
  const setSt = (el, k, val) => { if (el.style[k] !== val) el.style[k] = val; };

  function resize() {
    if (destroyed) return;
    const lw = layer.clientWidth || 360;
    LW = lw || 1; LH = layer.clientHeight || 1; ribbonKey = ''; // the arrow places itself on the cached size: no layout read in the frame
    const phoneRow = !!(doc.body && doc.body.classList.contains('phone-ui') && doc.body.classList.contains('mode-sea')) && (layer.clientHeight || 0) > lw; // phone portrait: the ribbon shares its row with the goals chip (css/view3d.css)
    W = phoneRow ? Math.round(Math.max(170, Math.min(340, lw - 168))) : Math.round(Math.max(200, Math.min(340, lw * 0.62))); H = 30;
    dpr = Math.min((doc.defaultView && doc.defaultView.devicePixelRatio) || 1, 2);
    ribbon.style.width = W + 'px'; ribbon.style.height = H + 'px';
    ribbon.width = Math.round(W * dpr); ribbon.height = Math.round(H * dpr);
    trim.style.width = trim.style.height = '64px'; trim.width = trim.height = Math.round(64 * dpr);
    lastTrim = '';
  }
  resize();

  const xOf = (bearing, heading) => W / 2 + wrapPi(bearing - heading) * (W / SPAN);
  const bearingTo = (me, p) => Math.atan2(p.x - me.x, -(p.y - me.y)); // the game's heading convention: 0 north (-y), clockwise

  // the ribbon's ticks and labels, drawn once into a strip that runs from -SPAN/2 to 360 deg + SPAN/2 (a margin each side for the labels), so that any heading's view is
  // one contiguous slice, across 0/360 too: while the boat turns, a redraw is one blit instead of a dozen ticks and five texts with their font changes (perf review 2026-12-22).
  // Drawn again when the size, the DPR or the language (the N E S W letters) changes. lab = the four letters, joined. The slice starts on a whole device pixel, so a tick
  // can sit up to half a device pixel from where the old per-frame drawing put it.
  let lab = '', strip = null, stripKey = '';
  function tickStrip(labels) {
    const key = W + ':' + H + ':' + dpr + ':' + labels;
    if (strip && stripKey === key) return strip;
    stripKey = key;
    const k = W / SPAN, b0 = -SPAN / 2 - 24 / k, b1 = TAU + SPAN / 2 + 24 / k;
    const c = strip ? strip.c : doc.createElement('canvas');
    c.width = Math.ceil((b1 - b0) * k * dpr) + 2; c.height = ribbon.height; // a size write clears the canvas and its state
    const g = c.getContext('2d', { willReadFrequently: true }); // a CPU strip: a GPU one made each blit a GPU read-back (3-25 ms) whenever the ribbon's canvas itself was on the CPU
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const [ln, le, ls, lw] = labels.split('\u0001'), card = { 0: ln, 90: le, 180: ls, 270: lw };
    g.fillStyle = '#fff'; g.strokeStyle = 'rgba(255,255,255,.8)'; g.font = '700 11px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    for (let d = Math.ceil(b0 * 180 / Math.PI / 10) * 10; d * Math.PI / 180 <= b1; d += 10) {
      const x = (d * Math.PI / 180 - b0) * k, dd = ((d % 360) + 360) % 360, major = dd % 30 === 0;
      g.lineWidth = 1; g.beginPath(); g.moveTo(x, H); g.lineTo(x, H - (major ? 9 : 5)); g.stroke();
      if (card[dd] != null) { g.fillStyle = dd === 0 ? '#ff7a7a' : '#fff'; g.font = '800 13px system-ui,sans-serif'; g.fillText(card[dd], x, 14); }
      else if (major) { g.fillStyle = 'rgba(255,255,255,.75)'; g.font = '600 10px system-ui,sans-serif'; g.fillText(String(dd), x, 14); }
    }
    strip = { c, b0 };
    return strip;
  }

  function drawRibbon(f) {
    const me = f.me, g = rg, hd = me.heading;
    // the feed is read once a redraw: the key below and the drawing share it
    const wd = f.wind.dir != null ? f.wind.dir : f.wind.base.dir, ng = f.hud && f.hud.noGo ? f.hud.noGo() : false;
    const nm = f.hud && f.hud.nextMark ? f.hud.nextMark() : null, ex = f.hud && f.hud.extra ? f.hud.extra() : null;
    { // nothing on the ribbon moved by a quarter pixel (heading, wind, next mark, the lesson's guides, the language): keep the last drawing
      const q = a => Math.round(a * (W / SPAN) * 4);
      lab = tr('view3d.compass.n') + '\u0001' + tr('view3d.compass.e') + '\u0001' + tr('view3d.compass.s') + '\u0001' + tr('view3d.compass.w');
      const key = lab + ',' + q(hd) + ',' + q(wd) + ',' + (nm ? q(bearingTo(me, nm)) : '-') + ',' + !!ng + ',' +
        (ex && ex.sector ? q(ex.sector.h1) + ':' + q(ex.sector.h2) + ':' + !!ex.sector.inside : '-') + ',' + (ex && ex.turn ? q(ex.turn.to) + ':' + ex.turn.dir : '-');
      if (key === ribbonKey) return;
      ribbonKey = key;
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    g.fillStyle = 'rgba(13,19,33,.58)'; g.fillRect(0, 0, W, H);
    // the no-go wedge: the arc of headings the boat cannot sail, centred on where the wind comes from
    state.noGoWedge = !!ng;
    if (ng) {
      const half = (me.cls && me.cls.noGo) || 0.8;
      g.fillStyle = 'rgba(232,50,60,.42)';
      const x0 = wrapPi(wd - half - hd) * (W / SPAN) + W / 2;
      g.fillRect(Math.max(0, x0), 0, Math.max(0, Math.min(W, x0 + half * 2 * (W / SPAN)) - Math.max(0, x0)), H);
    }
    // the mode's extra guides (school): feed.hud.extra() -> { sector: { h1, h2, inside }|null, turn: { to, dir }|null }, headings in radians
    const sec = ex && ex.sector, tn = ex && ex.turn;
    state.sector = null; state.turn = null;
    if (sec) {
      const d = wrapPi(sec.h2 - sec.h1), px = W / SPAN, cx = W / 2 + wrapPi(sec.h1 + d / 2 - hd) * px, hw = Math.abs(d) / 2 * px;
      const x0 = Math.max(0, cx - hw), x1 = Math.min(W, cx + hw), col = sec.inside ? '62,224,143' : '255,255,255';
      state.sector = { inside: !!sec.inside, visible: x1 > x0, x0, x1 };
      if (x1 > x0) { g.fillStyle = 'rgba(' + col + ',' + (sec.inside ? 0.5 : 0.3) + ')'; g.fillRect(x0, 0, x1 - x0, H); g.fillStyle = 'rgba(' + col + ',0.95)'; g.fillRect(x0, H - 3, x1 - x0, 3); }
      else { // out of view: an edge chevron towards it
        g.fillStyle = 'rgba(' + col + ',0.9)'; const left = cx < W / 2, ex0 = left ? 3 : W - 3;
        g.beginPath(); g.moveTo(ex0, H / 2); g.lineTo(ex0 + (left ? 8 : -8), H / 2 - 7); g.lineTo(ex0 + (left ? 8 : -8), H / 2 + 7); g.closePath(); g.fill();
      }
    }
    // ticks every 10 deg; N E S W and a number every 30: a slice of the pre-drawn strip, one blit pixel for pixel (the source x is whole device pixels)
    const st = tickStrip(lab);
    g.drawImage(st.c, Math.round(((((hd % TAU) + TAU) % TAU) - SPAN / 2 - st.b0) * (W / SPAN) * dpr), 0, ribbon.width, ribbon.height, 0, 0, ribbon.width / dpr, ribbon.height / dpr);
    // the wind: a blue marker where it comes from (clamped to the edge when it is out of view)
    const wx = Math.max(7, Math.min(W - 7, xOf(wd, hd)));
    g.fillStyle = '#49c6f2'; g.beginPath(); g.moveTo(wx - 6, 1); g.lineTo(wx + 6, 1); g.lineTo(wx, 10); g.closePath(); g.fill();
    // the next mark's bearing tick
    state.markBearing = nm ? bearingTo(me, nm) : null;
    if (nm) {
      const mx = Math.max(5, Math.min(W - 5, xOf(state.markBearing, hd)));
      g.strokeStyle = '#ffe14a'; g.lineWidth = 3; g.beginPath(); g.moveTo(mx, 2); g.lineTo(mx, H - 2); g.stroke();
    }
    // the turn the lesson asks for: a gold marker where the turn ends, chevrons from the heading pointer towards it in the turning direction
    if (tn) {
      const rel = wrapPi(tn.to - hd), tx = Math.max(6, Math.min(W - 6, W / 2 + rel * (W / SPAN))), dir = tn.dir || Math.sign(rel) || 1;
      state.turn = { to: tn.to, dir, x: tx };
      g.fillStyle = '#ffd65e'; g.strokeStyle = '#ffd65e'; g.lineWidth = 2;
      g.beginPath(); g.moveTo(tx, H - 1); g.lineTo(tx - 6, H - 11); g.lineTo(tx + 6, H - 11); g.closePath(); g.fill();
      g.beginPath(); g.moveTo(tx, 2); g.lineTo(tx, H - 11); g.stroke();
      for (let i = 1; i <= 2; i++) { const cx = W / 2 + dir * (10 + i * 9); if (cx > 6 && cx < W - 6) { g.beginPath(); g.moveTo(cx - dir * 4, H / 2 - 6); g.lineTo(cx + dir * 3, H / 2); g.lineTo(cx - dir * 4, H / 2 + 6); g.stroke(); } }
    }
    const aria = tr('view3d.compass.aria') + (state.sector ? ', ' + tr('view3d.compass.sector') : '') + (state.turn ? ', ' + tr('view3d.compass.turn') : '');
    if (aria !== ribbonAria) { ribbonAria = aria; ribbon.setAttribute('aria-label', aria); }
    // the heading pointer
    g.fillStyle = '#fff'; g.beginPath(); g.moveTo(W / 2 - 5, 0); g.lineTo(W / 2 + 5, 0); g.lineTo(W / 2, 7); g.closePath(); g.fill();
  }

  function drawTrim(f) {
    const me = f.me, P = globalThis.KOS && globalThis.KOS.Physics;
    const show = (f.assist === 'easy' || f.assist === 'normal') && P && P.idealBoom && me.cls && f.clsId !== 'x';
    setSt(trim, 'display', show ? '' : 'none');
    state.trimShown = !!show;
    if (!show) return;
    const side = me.boom < 0 ? -1 : me.boom > 0 ? 1 : (me.awa > 0 ? -1 : 1);
    const ideal = P.idealBoom(me.cls, Math.abs(me.awa)) * side, sheetIdeal = P.idealSheet ? P.idealSheet(me) : me.sheet;
    const d = me.sheet - sheetIdeal, good = !me.inIrons && Math.abs(d) < 0.08;
    state.trimGood = good;
    const key = Math.round(me.boom * 50) + ':' + Math.round(ideal * 50) + ':' + good + ':' + me.inIrons;
    if (key === lastTrim) return;
    lastTrim = key;
    const g = tg, S = 64;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, S, S);
    g.fillStyle = 'rgba(13,19,33,.58)'; g.beginPath(); g.arc(S / 2, S / 2, S / 2 - 1, 0, TAU); g.fill();
    g.lineWidth = 3; g.strokeStyle = me.inIrons ? '#ff9a3d' : good ? '#3ee08f' : '#ffd25e'; g.stroke();
    g.save(); g.translate(S / 2, 16);
    g.fillStyle = 'rgba(255,255,255,.35)'; g.beginPath(); g.ellipse(0, 12, 6, 17, 0, 0, TAU); g.fill(); // the hull, bow up
    const L = 28;
    g.strokeStyle = 'rgba(255,255,255,.4)'; g.lineWidth = 1.5; g.setLineDash([2, 3]); // the ideal boom: a ghost line and a dot at its end
    g.beginPath(); g.moveTo(0, 6); g.lineTo(Math.sin(ideal) * L, 6 + Math.cos(ideal) * L); g.stroke(); g.setLineDash([]);
    g.fillStyle = '#3ee08f'; g.beginPath(); g.arc(Math.sin(ideal) * L, 6 + Math.cos(ideal) * L, 3.2, 0, TAU); g.fill();
    g.strokeStyle = '#fff'; g.lineWidth = 3; g.lineCap = 'round'; // the real boom
    g.beginPath(); g.moveTo(0, 6); g.lineTo(Math.sin(me.boom) * L, 6 + Math.cos(me.boom) * L); g.stroke();
    g.restore();
  }

  const v = { x: 0, y: 0, z: 0 };
  function drawArrow(f, camera) {
    const nm = f.hud && f.hud.nextMark ? f.hud.nextMark() : null;
    if (!nm || !camera) { setSt(arrow, 'display', 'none'); state.arrow = false; return; }
    const lw = LW, lh = LH;
    // camera space: x right, y up, -z ahead
    const e = camera.matrixWorldInverse.elements;
    const px = nm.x, py = 1.2, pz = nm.y;
    v.x = e[0] * px + e[4] * py + e[8] * pz + e[12]; v.y = e[1] * px + e[5] * py + e[9] * pz + e[13]; v.z = e[2] * px + e[6] * py + e[10] * pz + e[14];
    const front = v.z < -0.05;
    const th = Math.tan(camera.fov * Math.PI / 360);
    // behind the camera: on the side to turn to (camera x keeps its sign behind the camera too), in the upper part of the picture (the controls fill the bottom), pointing straight
    // that way; the old flip of x drew a mark behind-right at the top-left (user report 2026-12-21)
    let nx = front ? v.x / (-v.z * th * camera.aspect) : (v.x >= 0 ? 1 : -1), ny = front ? v.y / (-v.z * th) : 0.7;
    if (front && Math.abs(nx) < 0.9 && Math.abs(ny) < 0.85) { setSt(arrow, 'display', 'none'); state.arrow = false; return; } // on screen: the beacon marks it
    state.arrowSide = nx >= 0 ? 1 : -1; state.arrowBehind = !front;
    const k = Math.max(Math.abs(nx) / 0.86, Math.abs(ny) / 0.78) || 1;
    nx /= k; ny /= k;
    const sx = (nx * 0.5 + 0.5) * lw, sy = (0.5 - ny * 0.5) * lh;
    const rot = front ? Math.atan2(-ny * lh, nx * lw) : (nx >= 0 ? 0 : Math.PI);
    setSt(arrow, 'display', ''); state.arrow = true;
    setSt(arrow, 'transform', 'translate(' + Math.round(sx) + 'px, ' + Math.round(sy) + 'px)');
    setSt(arrowTip, 'transform', 'rotate(' + rot.toFixed(2) + 'rad)');
    const me = f.me, d = Math.round(Math.hypot(nm.x - me.x, nm.y - me.y));
    if (arrowTxt.textContent !== d + ' m') arrowTxt.textContent = d + ' m';
  }

  // a hidden anchor (live watch, M12) is nobody's boat: the ribbon, the trim dial and the next-mark arrow are the player's own instruments and stay hidden; the float texts stay
  let ownHidden = false;
  function update(f, dt, camera) {
    if (destroyed) return;
    const noOwn = !!(f.me && f.me.hidden);
    if (noOwn !== ownHidden) { ownHidden = noOwn; ribbon.style.display = noOwn ? 'none' : ''; if (noOwn) { trim.style.display = 'none'; arrow.style.display = 'none'; } }
    if (noOwn) { state.arrow = false; state.trimShown = false; state.noGoWedge = false; state.markBearing = null; state.sector = null; state.turn = null; return; }
    frameN++;
    if (frameN % 2 === 0) { drawRibbon(f); drawTrim(f); }
    drawArrow(f, camera);
  }

  // a brief label near the screen centre (the mode's float text); at most three at once, each gone after 1.6 s
  function text(str, color) {
    if (destroyed || !str) return;
    const e = doc.createElement('div');
    e.className = 'v3d-float'; e.textContent = str; e.style.color = color || '#fff';
    e.style.top = (34 + texts * 6) + '%';
    root.appendChild(e); texts++;
    while (root.querySelectorAll('.v3d-float').length > 3) root.querySelector('.v3d-float').remove();
    setTimeout(() => { e.remove(); texts = Math.max(0, texts - 1); }, 1600);
  }

  function dispose() { destroyed = true; root.remove(); strip = null; }
  return { update, resize, text, dispose, root, debug: { state, get compass() { return ribbon; }, get trim() { return trim; }, get arrow() { return arrow; } } };
}
