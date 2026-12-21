// KØS SEJL 3D - windmark.js: the 3D wind indicators (the 2D view's wind arrow and "VIND 4 m/s" pill, plus a masthead windex).
//   createWindMark({ scene, tr, windTxt }) -> { update(c), dispose(), debug }
//     c = { screen (() => { rect: the canvas box, cover: the DOM boxes to keep the label off }, or none), me, model (the player's BoatView, or null), camera, cam ('cockpit'|'chase'|'tv'), waves, t, dt, wind (the feed's wind), on (false: the 2D setting hides the arrow), layers (the feed's layers: the active ring and disc zones of the zones layer are kept clear of), next (the feed's next mark / target beacon {x, y} or null) }
// 1. The arrow: a flat arrow floating just above the water on the windward side of the player's boat, pointing downwind (the true wind at the boat, refreshed 5 times a second),
//    longer and more opaque with more wind, with a billboard pill "VIND x m/s" (the same text as the 2D pill: KOS.U.windTxt). It is placed against the CAMERA (ahead of the boat, to the
//    windward side of the view, inside the picture on a portrait phone too) and eased towards that spot, so it follows the boat smoothly and never sits on it or behind the camera.
//    It also keeps clear of the screen's own cards (c.screen(): the canvas box and the DOM boxes of the HUD, the mode's cards and the controls, read 4 times a second): a spot whose label
//    would land under one (or off the picture) moves to the first clear spot of a few nearer the camera or the middle (CAND), and a label that is still covered fades out with its arrow
//    (the docking speed card sat over it).
// 2. The windex: a small two-plane vane on the masthead of the player's boat (a child of the model, so it heels with the mast) that points along the APPARENT wind (me.awa).
// Three draw calls (arrow, label, windex). Allocates nothing per frame (the label canvas is redrawn only when its text changes; wind.at() runs 5 times a second).
import * as THREE from './vendor/three.module.min.js';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const HALF_PI = Math.PI / 2, LEAN = 0.95; // the arrow leans 54 degrees off the water towards the camera
// masthead height and mast position (boat-local metres) of the classes (the rig rows of boats/*.js); other classes: from the hull length
const MAST = { opti: [2.36, -0.8], tera: [3.4, -0.72], feva: [4.9, -0.6], zest: [4.6, -0.55], ilca: [4.9, -0.93], '29er': [6.0, -0.8], hboat: [9.5, -1.45], j70: [9.4, -0.95] };

/** The arrow shape along +X, unit length, in the XZ plane: a dark outline arrow under a white one; per-vertex RGBA, the tail fades. Returns a BufferGeometry. */
function arrowGeometry() {
  const pos = [], col = [];
  const tri = (a, b, c, y, rgba) => { for (const p of [a, b, c]) { pos.push(p[0], y, p[1]); col.push(rgba(p[0])); } };
  const shape = (g, y, rgb, a0) => { // g: half-width of the shaft, h: half-width of the head, x of the head's base 0.55
    const sh = 0.55 * g[0], hd = 0.5 * g[1];
    const rgba = x => [rgb[0], rgb[1], rgb[2], a0 + (1 - a0) * clamp((x + 0.5) / 1, 0, 1)]; // the tail fades to a0
    // shaft x -0.5..0.15, head 0.15..0.5 (tip)
    tri([-0.5, -sh], [0.15, -sh], [0.15, sh], y, rgba); tri([-0.5, -sh], [0.15, sh], [-0.5, sh], y, rgba);
    tri([0.15, -hd], [0.5, 0], [0.15, hd], y, rgba);
  };
  shape([0.2, 0.6], 0, [0.03, 0.08, 0.2], 0.9);          // outline: wider
  shape([0.13, 0.46], 0.012, [0.92, 0.97, 1], 0.75);           // the arrow itself
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col.flat(), 4));
  return g;
}

/** The windex: crossed vertical and horizontal vanes along +X (the way the wind comes FROM: the red pointer), a white fan behind it. Unit length. */
function windexGeometry() {
  const pos = [], col = [];
  const RED = [1, 0.18, 0.2], WHITE = [1, 1, 1];
  const tri = (a, b, c, rgb) => { for (const p of [a, b, c]) { pos.push(p[0], p[1], p[2]); col.push(rgb[0], rgb[1], rgb[2]); } };
  for (const plane of [0, 1]) { // 0: vertical fin (x, y), 1: horizontal (x, z)
    const P = (x, w) => (plane === 0 ? [x, w, 0] : [x, 0, w]);
    tri(P(0.5, 0), P(0, 0.1), P(0, -0.1), RED);                 // the pointer
    tri(P(0, 0.1), P(-0.5, 0.3), P(-0.5, -0.3), WHITE); tri(P(0, 0.1), P(-0.5, -0.3), P(0, -0.1), WHITE); // the tail fan
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

// where the arrow stays clear of: an active zone (ring or disc of 2..25 m, the lesson's stop disc, a target ring) by its radius + KEEP, and the next-mark beacon by KEEP. Moves the point (x, z) outwards, along the line from
// the zone's centre (or sideways when it sits on the centre), into _x, _z. No allocation.
const KEEP = 6;
let _x = 0, _z = 0;
function pushOut(ex, ez, R, rx, rz) {
  const dx = _x - ex, dz = _z - ez, d = Math.hypot(dx, dz);
  if (d >= R) return;
  if (d > 0.05) { const k = R / d; _x = ex + dx * k; _z = ez + dz * k; } else { _x = ex + rx * R; _z = ez + rz * R; }
}
// the screen boxes (CSS px) to keep the label off, and the label's box at a spot: a projected centre and a half-size from the pill's world size at that distance
const COVER_EVERY = 0.25, FADE_RATE = 4;
// the spots tried when the first one is covered: [share of the distance ahead, share of the sideways offset (negative: the leeward side of the view)]; windward first, then
// leeward, then nearer the camera (below the boat on a portrait phone)
const CAND = [[0.8, 1], [0.8, 0.7], [0.6, 0.8], [0.6, 0.5], [1, 0.6], [1.3, 0.7], [1, 0.35], [1.3, 0.35], [1, -0.8], [0.8, -1], [1.3, -0.6], [0.6, -1], [0.45, 0.5], [0.35, 0.3], [0.35, -0.3]];
const _p = new THREE.Vector3();
function labelHit(x, y, z, sc, camera, cv) {
  _p.set(x, y, z).project(camera);
  if (_p.z > 1 || _p.z < -1) return false;
  const r = cv.rect, cx = r.left + (_p.x + 1) / 2 * r.width, cy = r.top + (1 - _p.y) / 2 * r.height;
  const d = Math.max(0.5, Math.hypot(x - camera.position.x, y - camera.position.y, z - camera.position.z));
  const pxm = r.height / 2 / (d * Math.tan(camera.fov * Math.PI / 360)); // CSS px per metre at that distance
  const hw = 1.4 * sc * pxm, hh = 0.35 * sc * pxm;
  if (cx - hw < r.left + 6 || cx + hw > r.right - 6 || cy - hh < r.top + 6 || cy + hh > r.bottom - 6) return true; // off the picture counts as covered
  const bs = cv.boxes;
  for (let i = 0; i < bs.length; i++) { const b = bs[i]; if (cx - hw < b.right && cx + hw > b.left && cy - hh < b.bottom && cy + hh > b.top) return true; }
  return false;
}
function clearOfZones(c, x, z, rx, rz, bx, bz) { // bx, bz given: a zone the boat is already inside is left out (the spots tried when the first is under a card)
  _x = x; _z = z;
  const ls = c.layers;
  if (ls) for (let i = 0; i < ls.length; i++) {
    const ly = ls[i]; if (!ly || ly.type !== 'zones') continue;
    const l = ly.list; if (!l) continue;
    for (let j = 0; j < l.length; j++) {
      const e = l[j];
      if (!e || e.active === false || (e.type !== 'ring' && e.type !== 'disc') || !(e.r >= 2 && e.r <= 25) || !isFinite(e.x) || !isFinite(e.y)) continue;
      if (bx !== undefined && Math.hypot(bx - e.x, bz - e.y) < e.r + KEEP) continue;
      pushOut(e.x, e.y, e.r + KEEP, rx, rz);
    }
  }
  const n = c.next;
  if (n && isFinite(n.x) && isFinite(n.y)) pushOut(n.x, n.y, KEEP, rx, rz);
}

export function createWindMark({ scene, tr, windTxt }) {
  const doc = typeof document !== 'undefined' ? document : null;
  const group = new THREE.Group(); group.name = 'windmark'; group.visible = false;
  // ---- the arrow
  const arrowMat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide });
  arrowMat.forceSinglePass = true; // one draw call, not a back-face and a front-face pass
  const arrowGeo = arrowGeometry();
  const arrow = new THREE.Mesh(arrowGeo, arrowMat); arrow.name = 'wind-arrow'; arrow.frustumCulled = false; arrow.renderOrder = 4;
  group.add(arrow);
  // ---- the label pill
  const labelGeo = new THREE.PlaneGeometry(1, 1); // a billboard of our own (a Sprite shares one geometry, which the mirror trick below must not touch)
  let canvas = null, g2 = null, tex = null, sprite = null, labelText = '';
  if (doc) {
    canvas = doc.createElement('canvas'); canvas.width = 320; canvas.height = 80; g2 = canvas.getContext('2d');
    tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
    sprite = new THREE.Mesh(labelGeo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, fog: false, toneMapped: false }));
    sprite.name = 'wind-label'; sprite.renderOrder = 6; sprite.frustumCulled = false;
    group.add(sprite);
  }
  function paint(str) {
    labelText = str;
    if (!g2) return;
    const W = canvas.width, H = canvas.height;
    g2.clearRect(0, 0, W, H);
    g2.fillStyle = 'rgba(13,19,33,0.72)'; g2.beginPath(); g2.roundRect ? g2.roundRect(4, 8, W - 8, H - 16, 28) : g2.rect(4, 8, W - 8, H - 16); g2.fill();
    g2.lineWidth = 3; g2.strokeStyle = 'rgba(73,198,242,0.9)'; g2.stroke();
    g2.fillStyle = '#fff'; g2.font = '800 38px system-ui,sans-serif'; g2.textAlign = 'center'; g2.textBaseline = 'middle';
    g2.fillText(str, W / 2, H / 2 + 2);
    tex.needsUpdate = true;
  }
  scene.add(group);
  // ---- the windex
  const vaneGeo = windexGeometry();
  const vaneMat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, fog: false, toneMapped: false });
  const vane = new THREE.Mesh(vaneGeo, vaneMat); vane.name = 'windex'; vane.frustumCulled = false;
  const pivot = new THREE.Group(); pivot.name = 'windex-pivot'; pivot.add(vane); pivot.visible = false;
  let parent = null, mainCam = null;
  // the water mirror pass draws the scene a second time: these meshes skip it (a negative draw range is no draw call at all (renderBufferDirect returns early)), so they cost one draw call each
  const mirrorSkip = geo => (r, sc, cam) => { geo.setDrawRange(0, cam === mainCam ? Infinity : -1); };
  arrow.onBeforeRender = mirrorSkip(arrowGeo); vane.onBeforeRender = mirrorSkip(vaneGeo); if (sprite) sprite.onBeforeRender = mirrorSkip(labelGeo);

  // ---- state (all numbers: nothing is allocated in update())
  const cover = { at: -1, rect: null, boxes: [] };
  function coverNow(c) {
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now()) / 1000;
    if (now - cover.at >= COVER_EVERY || now < cover.at) { cover.at = now; const s = c.screen ? c.screen() : null; cover.rect = s ? s.rect : null; cover.boxes = s && s.cover ? s.cover : []; }
    return cover;
  }
  const S = { fade: 1, covered: false, pulled: 0, lean: 1, x: 0, z: 0, ready: false, side: 1, dir: 0, speed: 0, dirT: -1, len: 5, shown: false, fx: 1, fz: 0 };
  const debug = { arrow, sprite, pivot, vane, group, get state() { return S; }, get label() { return labelText; } };

  function update(c) {
    const me = c.me, model = c.model, on = c.on !== false;
    const live = !!(me && !me.hidden && model);
    // ---- the windex: on the player's boat, a child of its root
    const cls = me && me.cls, id = cls && cls.id;
    const mast = live && !(cls && cls.motor) && id !== 'rib' ? (MAST[id] || [0.5 + ((cls && cls.length) || 3.5) * 1.15, -0.2 * ((cls && cls.length) || 3.5)]) : null;
    if (mast && on) {
      if (parent !== model.root) { if (parent) parent.remove(pivot); parent = model.root; parent.add(pivot); }
      const s = Math.max(0.75, mast[0] * 0.2);
      pivot.position.set(0, mast[0] + 0.12 * s, mast[1]);
      pivot.scale.set(s, s, s);
      pivot.rotation.y = HALF_PI - me.awa; // +X (the pointer) towards where the apparent wind comes FROM
      pivot.visible = true;
    } else pivot.visible = false;
    // ---- the arrow
    if (!live || !on) { group.visible = false; S.shown = false; return; }
    const w = c.wind, dt = c.dt;
    if (S.dirT < 0 || c.t - S.dirT > 0.2 || c.t < S.dirT) { // the local wind (gusts and bend), 5 times a second
      S.dirT = c.t;
      let q = null;
      if (w && w.at) { try { q = w.at(me.x, me.y); } catch (e) { q = null; } }
      if (q) { S.dir = q.dir; S.speed = q.speed; } else { S.dir = w && w.dir != null ? w.dir : w && w.base ? w.base.dir : 0; S.speed = w && w.speed != null ? w.speed : w && w.base ? w.base.speed : 8; }
    }
    const camera = c.camera; mainCam = camera; const e = camera.matrixWorld.elements;
    let fx = -e[8], fz = -e[10]; const fl = Math.hypot(fx, fz);
    if (fl > 1e-3) { fx /= fl; fz /= fl; } else { fx = Math.sin(me.heading); fz = -Math.cos(me.heading); }
    const rx = -fz, rz = fx;                                            // the view's right, on the water
    const dx = -Math.sin(S.dir), dz = Math.cos(S.dir);                  // downwind
    const ux = -dx, uz = -dz;                                           // upwind
    const dr = rx * ux + rz * uz;
    if (!S.ready || dr * S.side < -0.25) S.side = dr >= 0 ? 1 : -1;     // the windward side of the view, with some hysteresis
    const Lb = (me.cls && me.cls.length) || 2.5, cock = c.cam === 'cockpit';
    const len = clamp(Lb * 1.1 + 0.22 * S.speed, 3, 12) * (cock ? 0.8 : 1) * clamp((camera.aspect || 1) * 1.6, 0.65, 1);
    S.len += (len - S.len) * (1 - Math.exp(-(dt || 0.016) * 2));
    const L = S.len;
    // where the camera sees the boat, and how wide the picture is there
    const bx = me.x, bz = me.y;
    const cxp = camera.position.x, czp = camera.position.z;
    const db = Math.max(1.5, (bx - cxp) * fx + (bz - czp) * fz);
    const ahead = cock ? 4 + Lb * 0.8 : Math.max(3, Lb * (camera.aspect < 1 ? 2 : 1.3));
    const df = db + ahead;
    const th = Math.tan(camera.fov * Math.PI / 360) * (camera.aspect || 1);          // tan of the half horizontal field of view
    const clear = Lb * 0.8 + L * 0.3 + 1.0;                                            // keep the boat out of the arrow's way
    let lat = Math.max(df * th * (cock ? 0.5 : 0.55), cock ? 0 : clear * 0.8);
    // the target centre: ahead of the camera by df, to the windward side by lat
    let tx = cxp + fx * df + rx * lat * S.side, tz = czp + fz * df + rz * lat * S.side;
    // never on the boat: if the arrow's segment passes nearer than `clear`, push the centre sideways, away from the boat
    {
      const px = tx - bx, pz = tz - bz, al = px * dx + pz * dz, qx = px - al * dx, qz = pz - al * dz, ql = Math.hypot(qx, qz);
      const over = Math.abs(al) <= L / 2 ? 0 : Math.abs(al) - L / 2, d = Math.hypot(ql, over);
      if (d < clear) { const k = (clear - d) / (ql > 0.05 ? ql : 1); if (ql > 0.05) { tx += qx * k; tz += qz * k; } else { tx += rx * S.side * (clear - d); tz += rz * S.side * (clear - d); } }
    }
    // and clear of the lesson's target zone and the next-mark beacon (the stop disc sat under the arrow); once more after the boat rule, so the zone wins
    clearOfZones(c, tx, tz, rx * S.side, rz * S.side); tx = _x; tz = _z;
    {
      const px = tx - bx, pz = tz - bz, al = px * dx + pz * dz, qx = px - al * dx, qz = pz - al * dz, ql = Math.hypot(qx, qz);
      const over = Math.abs(al) <= L / 2 ? 0 : Math.abs(al) - L / 2, d = Math.hypot(ql, over);
      if (d < clear && ql > 0.05) { const k = (clear - d) / ql; tx += qx * k; tz += qz * k; clearOfZones(c, tx, tz, rx * S.side, rz * S.side); tx = _x; tz = _z; }
    }
    // off the screen's cards: the label's spot pulled in towards the boat's windward side (low and near the middle of the picture) until it is clear
    const cv = coverNow(c), yL = 0.6 + 0.3 * L * Math.sin(LEAN) * 0.5 + 0.3 * L * 0.45, scOf = (x, z) => clamp(Math.hypot(x - cxp, z - czp) / 11, 0.8, 2.6) * (camera.aspect < 1 ? 0.8 : 1);
    S.pulled = 0;
    if (cv.rect && labelHit(tx, yL + 0.5 * scOf(tx, tz), tz, scOf(tx, tz), camera, cv)) {
      S.pulled = -1;
      for (let i = 0; i < CAND.length; i++) {
        const d2 = Math.max(3, df * CAND[i][0]), l2 = lat * CAND[i][1];
        clearOfZones(c, cxp + fx * d2 + rx * l2 * S.side, czp + fz * d2 + rz * l2 * S.side, rx * S.side, rz * S.side, bx, bz);
        if (Math.hypot(_x - bx, _z - bz) < clear) continue;                     // on the boat
        const sc = scOf(_x, _z);
        if (!labelHit(_x, yL + 0.5 * sc, _z, sc, camera, cv)) { tx = _x; tz = _z; S.pulled = i + 1; break; }
      }
    }
    if (!S.ready || Math.hypot(tx - S.x, tz - S.z) > 40) { S.x = tx; S.z = tz; } else { const k = 1 - Math.exp(-(dt || 0.016) * 3); S.x += (tx - S.x) * k; S.z += (tz - S.z) * k; }
    S.ready = true;
    const y = (c.waves ? c.waves.height(S.x, S.z, c.t) : 0) + 0.6 + 0.3 * L * Math.sin(LEAN) * 0.5;
    group.visible = true; S.shown = true;
    arrow.position.set(S.x, y, S.z);
    const yaw = Math.atan2(-dz, dx);
    arrow.rotation.order = 'YXZ'; arrow.rotation.y = yaw;                // +X -> downwind
    // lean the flat arrow towards the camera (about its own axis) so it reads from a low eye; the sign follows the side the camera is on
    const sd = (cxp - S.x) * Math.sin(yaw) + (czp - S.z) * Math.cos(yaw);
    if (Math.abs(sd) > 0.5) S.lean = sd > 0 ? 1 : -1;
    arrow.rotation.x = S.lean * LEAN;
    arrow.scale.set(L, 1, L);
    S.fx = dx; S.fz = dz;
    // still under a card where it is now (on its way, or nowhere clear): the arrow and its label fade out, and back in when clear
    { const sc = scOf(S.x, S.z); S.covered = !!(cv.rect && cv.boxes.length) && labelHit(S.x, y + 0.3 * L * 0.45 + 0.5 * sc, S.z, sc, camera, cv); }
    S.fade = clamp(S.fade + clamp((S.covered ? 0 : 1) - S.fade, -(dt || 0.016) * FADE_RATE, (dt || 0.016) * FADE_RATE), 0, 1);
    arrowMat.opacity = (0.55 + 0.4 * clamp(S.speed / 14, 0, 1)) * S.fade;
    group.visible = S.fade > 0.01;
    // the label, beyond the arrow's head and a little up; its size follows the distance so it reads on a phone too
    const str = tr('ui.hud.wind').toUpperCase() + ' ' + windTxt(S.speed);
    if (str !== labelText) paint(str);
    if (sprite) {
      const dist = Math.hypot(S.x - cxp, y - camera.position.y, S.z - czp), sc = clamp(dist / 11, 0.8, 2.6) * (camera.aspect < 1 ? 0.8 : 1);
      sprite.position.set(S.x, y + 0.3 * L * 0.45 + 0.5 * sc, S.z); sprite.quaternion.copy(camera.quaternion);
      sprite.scale.set(2.8 * sc, 0.7 * sc, 1); sprite.material.opacity = S.fade;
    }
  }

  function dispose() {
    if (parent) { parent.remove(pivot); parent = null; }
    scene.remove(group);
    arrowGeo.dispose(); labelGeo.dispose(); arrowMat.dispose(); vaneGeo.dispose(); vaneMat.dispose();
    if (sprite) { sprite.material.dispose(); }
    if (tex) tex.dispose();
    canvas = null; g2 = null; sprite = null; tex = null;
  }
  return { update, dispose, debug };
}
