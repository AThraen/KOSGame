// KØS SEJL 3D - layers/zones.js: the `zones` layer (modes spec 3.2): flat translucent decals on the water: target rings, stop discs, boxes, headings sectors, polygons.
//   element { type: 'ring'|'disc'|'sector'|'box'|'poly'|'arc', x, y, r | w, h, rot, color, dash?, fill?, active?, pulse?, h1?, h2?, pts? }   live objects of the mode; game metres, radians
//   ring: a rim of radius r (dash: broken); disc: a filled disc (rim too); sector: a fan from heading h1 to h2 (shorter way round) of radius r;
//   box: w x h rectangle (rim: rim width in m, default 0.16) turned by rot (rim, dashed when dash, and fill when fill): a berth tolerance box and a hull-shaped outline in dock; poly: pts [{x, y}] (rim, dashed when dash, and fill when fill).
//   arc: a progress arc of radius r from heading h1 clockwise over `sweep` rad (rim width el.rim; rebuilt when the sweep changes by 0.05 rad); ring and disc take el.rim too.
//   color: '#rrggbb' or a number; fill: opacity of the fill 0..1 (disc default 0.3); pulse: the zone breathes (+-6 percent at 5 rad/s); grow: 0..1 scales the whole shape (a progress ring that fills up, no rebuild); active === false hides it.
// The decals follow the waves vertex by vertex (the water is displaced), sit just above the surface and never write depth (polygonOffset, depthWrite false), so a boat is drawn over them.
// A change in shape (r, w, h, dash, fill, points) rebuilds the geometry; a moved zone only rewrites vertex heights. Keyed by element identity (host.syncList).
// Readable from a low camera (a phone's chase view): a ring or disc of r 2..90 m also gets a rim of chunky floats (one InstancedMesh per zone, 0.3-0.5 m above the water, riding the waves, unlit, fog:false,
//   alternating the zone colour and a light tint; a dashed zone floats in pairs), and `label` (a string, e.g. the school's STOP) shows as a billboard pill over the centre. el.buoys === false opts a zone out.
//   The floats and labels live in a second group (layer:zones-buoys), never in o.meshes, so the decal meshes stay exactly the rim and the fill.
//   A label never sits under a coach bubble: ctx.screen() gives the canvas box and the DOM boxes to keep clear of (read 4 times a second); a pill that would be covered fades out, and back in when the bubble is gone (FADE_RATE per second).
import * as THREE from '../vendor/three.module.min.js';
import { syncList } from './host.js';
import { removeFrom } from './common.js';

const TAU = Math.PI * 2, LIFT = 0.1, RIM = 0.16, CELL = 40, BUOY_MIN_R = 2, BUOY_MAX_R = 90, FADE_RATE = 6, COVER_EVERY = 0.25;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const buoyOk = el => (el.type === 'ring' || el.type === 'disc') && el.r >= BUOY_MIN_R && el.r <= BUOY_MAX_R && el.buoys !== false;
// the floats are rebuilt only when this changes (a ring that breathes in radius keeps its floats and moves them)
const buoyKeyOf = el => (buoyOk(el) ? Math.round(el.r / 1.5) + '|' + !!el.dash + '|' + el.color : '');

// a rim made of flat quads along 2-point segments [[x0,z0,x1,z1], ...] of width w; returns base xz pairs and indices
function rimGeometry(segs, w) {
  const xz = [], idx = [];
  for (const [x0, z0, x1, z1] of segs) {
    const dx = x1 - x0, dz = z1 - z0, len = Math.hypot(dx, dz) || 1, nx = -dz / len * w / 2, nz = dx / len * w / 2, b = xz.length / 2;
    xz.push(x0 - nx, z0 - nz, x0 + nx, z0 + nz, x1 + nx, z1 + nz, x1 - nx, z1 - nz);
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  return { xz, idx };
}
// the segments of a closed outline c [[x, z], ...]; dash: pieces of about 0.55 m, every other one left out
function outlineSegs(c, dash) {
  const s = [];
  for (let i = 0; i < c.length; i++) {
    const a = c[i], b = c[(i + 1) % c.length];
    if (!dash) { s.push([a[0], a[1], b[0], b[1]]); continue; }
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(2, Math.round(len / 0.55));
    for (let k = 0; k < n; k += 2) { const t0 = k / n, t1 = Math.min(1, (k + 1.04) / n); s.push([a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0, a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1]); }
  }
  return s;
}
function circleSegs(r, n, dash) { const s = []; for (let i = 0; i < n; i++) { if (dash && i % 2) continue; const a0 = i / n * TAU, a1 = (i + 1.04) / n * TAU; s.push([Math.cos(a0) * r, Math.sin(a0) * r, Math.cos(a1) * r, Math.sin(a1) * r]); } return s; }
function fanGeometry(cx, cz, pts) { const xz = [cx, cz], idx = []; for (const p of pts) xz.push(p[0], p[1]); for (let i = 1; i + 1 < xz.length / 2; i++) idx.push(0, i, i + 1); return { xz, idx }; }

/** The shapes of an element: { rim: {xz, idx}|null, fill: {xz, idx}|null, fillOpacity } in element-local game metres (poly: absolute). */
export function shapeOf(el, nSeg) {
  const type = el.type;
  let rim = null, fill = null, fo = 0;
  const f = el.fill === true ? 0.3 : typeof el.fill === 'number' ? el.fill : type === 'disc' ? 0.3 : 0;
  if (type === 'ring' || type === 'disc') {
    const r = Math.max(0.2, el.r || 1), n = nSeg || Math.max(16, Math.min(96, Math.round(r * 4) * 2));
    const rw = el.rim || RIM;
    rim = rimGeometry(circleSegs(r - rw / 2, n, !!el.dash), rw);
    if (f > 0) { const p = []; for (let i = 0; i < n; i++) { const a = i / n * TAU; p.push([Math.cos(a) * r, Math.sin(a) * r]); } p.push(p[0]); fill = fanGeometry(0, 0, p); }
  } else if (type === 'arc') { // a progress arc of a ring: from heading h1 clockwise over `sweep` radians (0..2 PI), rim width el.rim (the penalty-turn ring of soslag)
    const r = Math.max(0.2, el.r || 1), rw = el.rim || RIM, h1 = el.h1 || 0, sw = Math.max(0, Math.min(TAU, el.sweep || 0)), n = Math.max(1, Math.round(sw / TAU * 64)), segs = [];
    for (let i = 0; i < n && sw > 1e-3; i++) { const a0 = h1 + sw * i / n, a1 = h1 + sw * (i + 1) / n, q = r - rw / 2; segs.push([Math.sin(a0) * q, -Math.cos(a0) * q, Math.sin(a1) * q, -Math.cos(a1) * q]); }
    rim = segs.length ? rimGeometry(segs, rw) : null;
  } else if (type === 'sector') {
    const r = Math.max(0.2, el.r || 1), h1 = el.h1 || 0;
    let d = Math.atan2(Math.sin((el.h2 || 0) - h1), Math.cos((el.h2 || 0) - h1));
    const n = Math.max(2, Math.min(48, Math.round(Math.abs(d) / TAU * 96) + 2)), p = [];
    for (let i = 0; i <= n; i++) { const h = h1 + d * i / n; p.push([Math.sin(h) * r, -Math.cos(h) * r]); }
    const segs = []; for (let i = 0; i < n; i++) segs.push([p[i][0], p[i][1], p[i + 1][0], p[i + 1][1]]);
    // a long wedge (nav's sector light: 700 m) is cut into rings of at most CELL metres: the decal only follows the waves at its vertices
    const nr = Math.max(1, Math.ceil(r / CELL));
    for (const q of [p[0], p[n]]) for (let j = 0; j < nr; j++) segs.push([q[0] * j / nr, q[1] * j / nr, q[0] * (j + 1) / nr, q[1] * (j + 1) / nr]);
    rim = rimGeometry(segs, RIM);
    if (nr > 1) {
      const xz = [], idx = [], row = n + 1;
      for (let j = 1; j <= nr; j++) for (let i = 0; i <= n; i++) xz.push(p[i][0] * j / nr, p[i][1] * j / nr);
      xz.push(0, 0); const c0 = xz.length / 2 - 1; // the apex is the last vertex
      for (let i = 0; i < n; i++) idx.push(c0, i, i + 1);
      for (let j = 1; j < nr; j++) for (let i = 0; i < n; i++) { const a0 = (j - 1) * row + i, b0 = a0 + 1, d0 = a0 + row, e0 = d0 + 1; idx.push(a0, b0, e0, a0, e0, d0); }
      fill = { xz, idx };
    } else fill = fanGeometry(0, 0, p);
    fo = f || 0.25;
  } else if (type === 'box') {
    const w = (el.w || 1) / 2, h = (el.h || 1) / 2, c = [[-w, -h], [w, -h], [w, h], [-w, h]];
    // a big box (nav's ferry lane: 2300 x 280 m) is cut into cells of at most CELL metres, because the decal only follows the waves at its vertices
    const nx = Math.max(1, Math.ceil(w * 2 / CELL)), ny = Math.max(1, Math.ceil(h * 2 / CELL));
    if (nx * ny > 1 && !el.dash) {
      const segs = [];
      for (let i = 0; i < nx; i++) { const x0 = -w + w * 2 * i / nx, x1 = -w + w * 2 * (i + 1) / nx; segs.push([x0, -h, x1, -h], [x1, h, x0, h]); }
      for (let j = 0; j < ny; j++) { const y0 = -h + h * 2 * j / ny, y1 = -h + h * 2 * (j + 1) / ny; segs.push([w, y0, w, y1], [-w, y1, -w, y0]); }
      rim = rimGeometry(segs, el.rim || RIM);
    } else rim = rimGeometry(outlineSegs(c, !!el.dash), el.rim || RIM);
    if (f > 0) {
      if (nx * ny > 1) {
        const xz = [], idx = [];
        for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) xz.push(-w + w * 2 * i / nx, -h + h * 2 * j / ny);
        for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, d = a + nx + 1, e = d + 1; idx.push(a, b, e, a, e, d); }
        fill = { xz, idx };
      } else fill = { xz: c.flat(), idx: [0, 1, 2, 0, 2, 3] };
    }
  } else if (type === 'poly' && el.pts && el.pts.length > 2) {
    const c = el.pts.map(p => [p.x, p.y]);
    rim = rimGeometry(outlineSegs(c, !!el.dash), RIM);
    if (f > 0) { const tri = THREE.ShapeUtils.triangulateShape(el.pts.map(p => new THREE.Vector2(p.x, p.y)), []); fill = { xz: c.flat(), idx: tri.flat() }; }
  }
  return { rim, fill, fillOpacity: fill ? (fo || f) : 0 };
}
const keyOf = el => [el.type, el.color, el.r, el.w, el.h, el.h1, el.h2, el.rim, el.sweep == null ? '' : Math.round(el.sweep * 20), !!el.dash, el.fill, el.pts ? el.pts.length + ':' + el.pts.reduce((s, p) => s + p.x * 3 + p.y * 7, 0).toFixed(2) : ''].join('|');

export function create(_THREE, ctx) {
  const group = new THREE.Group();
  group.name = 'layer:zones';
  ctx.scene.add(group);
  const state = { wm: new WeakMap(), live: [], gen: 0 };
  const matCache = new Map();
  const matOf = (col, op) => { const key = col + ':' + op; let m = matCache.get(key); if (!m) { m = new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: op, side: THREE.DoubleSide, depthWrite: false, fog: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }); matCache.set(key, m); } return m; };
  const buoyGroup = new THREE.Group();
  buoyGroup.name = 'layer:zones-buoys';
  ctx.scene.add(buoyGroup);
  const buoyGeo = new THREE.SphereGeometry(1, 8, 6);
  const buoyMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, toneMapped: false });
  const labelGeo = new THREE.PlaneGeometry(1, 1), labelCache = new Map(), white = new THREE.Color(0xffffff);
  const colorOf = c => new THREE.Color(c == null ? 0xffb547 : c).getHex();

  function meshOf(sh, mat, spin) {
    const n = sh.xz.length / 2, g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setIndex(sh.idx);
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = false; m.renderOrder = 6; m.userData.base = Float32Array.from(sh.xz); m.userData.spin = spin;
    group.add(m);
    return m;
  }
  function build(o) {
    for (const m of o.meshes) { removeFrom(m); m.geometry.dispose(); }
    o.meshes = [];
    const el = o.el, col = colorOf(el.color), sh = shapeOf(el);
    o.key = keyOf(el);
    if (sh.fill) o.meshes.push(meshOf(sh.fill, matOf(col, sh.fillOpacity), false));
    if (sh.rim) o.meshes.push(meshOf(sh.rim, matOf(col, 0.9), !!el.dash && (el.type === 'ring' || el.type === 'disc'))); // only a round rim crawls; a dashed box or outline stays put
  }
  function dropBuoy(o) { if (o.buoy) { removeFrom(o.buoy.mesh); o.buoy.mesh.dispose(); o.buoy = null; } }
  function buildBuoy(o) {
    dropBuoy(o);
    const el = o.el; o.bkey = buoyKeyOf(el);
    if (!o.bkey) return;
    const r = el.r, rad = clamp(0.18 + 0.025 * r, 0.26, 0.5), N = Math.max(8, Math.round(TAU * r / (rad * 3.2) / 4) * 4), ang = [];
    for (let i = 0; i < N; i++) if (!(el.dash && (i >> 1) & 1)) ang.push(i / N * TAU);
    const mesh = new THREE.InstancedMesh(buoyGeo, buoyMat, ang.length), base = new THREE.Color(colorOf(el.color)), alt = base.clone().lerp(white, 0.55);
    for (let j = 0; j < ang.length; j++) mesh.setColorAt(j, j & 1 ? alt : base);
    mesh.instanceColor.needsUpdate = true;
    mesh.frustumCulled = false; mesh.renderOrder = 7; mesh.name = 'zone-floats';
    buoyGroup.add(mesh);
    o.buoy = { mesh, ang: Float32Array.from(ang), rad, hy: rad * 0.85 };
  }
  // the screen box of the pill, in CSS px: its four corners projected (the billboard quad is already placed this frame)
  const corner = new THREE.Vector3(), CORNERS = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]];
  function labelBox(L, cam, rect) {
    cam.updateMatrixWorld(); L.updateMatrixWorld(true);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const c of CORNERS) {
      corner.set(c[0], c[1], 0).applyMatrix4(L.matrixWorld).project(cam);
      const x = rect.left + (corner.x + 1) / 2 * rect.width, y = rect.top + (1 - corner.y) / 2 * rect.height;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
    }
    return { left: x0, top: y0, right: x1, bottom: y1 };
  }
  const boxHit = (a, bs) => bs.some(b => a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top);
  // the coach boxes and the canvas box, refreshed at most every COVER_EVERY s of wall time (reading the DOM every frame would force layout)
  const cover = { at: -1, rect: null, boxes: [] };
  function coverNow() {
    const now = performance.now() / 1000;
    if (now - cover.at >= COVER_EVERY || now < cover.at) { cover.at = now; const s = ctx.screen ? ctx.screen() : null; cover.rect = s ? s.rect : null; cover.boxes = s && s.cover ? s.cover : []; }
    return cover;
  }
  function labelMat(text, col) {
    const key = text + '|' + col; let rec = labelCache.get(key);
    if (!rec) {
      const cv = document.createElement('canvas'); cv.width = 320; cv.height = 112; const g = cv.getContext('2d');
      g.fillStyle = 'rgba(13,19,33,0.78)'; g.beginPath(); g.roundRect ? g.roundRect(6, 8, 308, 96, 40) : g.rect(6, 8, 308, 96); g.fill();
      g.lineWidth = 7; g.strokeStyle = '#' + new THREE.Color(col).getHexString(); g.stroke();
      g.fillStyle = '#fff'; g.font = '900 58px system-ui,sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 160, 58);
      const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      rec = { tex, mat: new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, fog: false, toneMapped: false }) };
      labelCache.set(key, rec);
    }
    return rec.mat;
  }
  // each pill has its own material (a clone of the cached one): its opacity is the pill's fade
  function dropLabel(o) { if (o.label) { removeFrom(o.label); o.label.material.dispose(); o.label = null; } }
  const make = el => { const o = { el, key: '', meshes: [], buoy: null, bkey: '', label: null, ltext: '', lcol: 0, fade: 1 }; build(o); buildBuoy(o); return o; };
  const drop = o => { for (const m of o.meshes) { removeFrom(m); m.geometry.dispose(); } o.meshes.length = 0; dropBuoy(o); dropLabel(o); };

  return {
    group,
    update(layer, t, dt, waves) {
      const list = layer.list || [], cam = ctx.camera ? ctx.camera() : null;
      syncList(list, state, make, drop);
      for (const o of state.live) {
        const el = o.el;
        if (keyOf(el) !== o.key) build(o);
        const on = el.active !== false;
        const k = (el.pulse ? 1 + 0.06 * Math.sin(t * 5) : 1) * (el.grow != null ? Math.max(0.01, el.grow) : 1), ox = el.type === 'poly' ? 0 : el.x, oy = el.type === 'poly' ? 0 : el.y;
        const rot = el.type === 'box' ? (el.rot || 0) : 0; // a turn from +x (east) towards +z (south): the game's clockwise heading sense
        for (const m of o.meshes) {
          m.visible = on;
          if (!on) continue;
          const b = m.userData.base, pos = m.geometry.attributes.position, a = rot + (m.userData.spin ? -t * 0.25 : 0), c = Math.cos(a), s = Math.sin(a);
          for (let i = 0; i < b.length / 2; i++) {
            const bx = b[i * 2], bz = b[i * 2 + 1], wx = ox + (bx * c - bz * s) * k, wz = oy + (bx * s + bz * c) * k;
            pos.setXYZ(i, wx, waves.height(wx, wz, t) + LIFT, wz);
          }
          pos.needsUpdate = true;
        }
        // the floats
        if (buoyKeyOf(el) !== o.bkey) buildBuoy(o);
        const bu = o.buoy;
        if (bu) {
          bu.mesh.visible = on;
          if (on) {
            const arr = bu.mesh.instanceMatrix.array, n = bu.ang.length, spin = el.dash ? -t * 0.25 : 0, sc = clamp(k, 0.3, 1), sx = bu.rad * sc, sy = bu.hy * sc * (el.pulse ? 1 + 0.15 * Math.sin(t * 5) : 1), rr = el.r * k;
            for (let j = 0; j < n; j++) {
              const a = bu.ang[j] + spin, wx = ox + Math.cos(a) * rr, wz = oy + Math.sin(a) * rr, i = j * 16;
              arr[i] = sx; arr[i + 5] = sy; arr[i + 10] = sx; arr[i + 12] = wx; arr[i + 13] = waves.height(wx, wz, t) + sy * 0.5; arr[i + 14] = wz; arr[i + 15] = 1;
            }
            bu.mesh.instanceMatrix.needsUpdate = true;
          }
        }
        // the label: a billboard pill over the centre
        if (el.label && typeof document !== 'undefined') {
          const col = colorOf(el.color);
          if (!o.label) { o.label = new THREE.Mesh(labelGeo, labelMat(el.label, col).clone()); o.label.renderOrder = 8; o.label.frustumCulled = false; o.label.name = 'zone-label'; buoyGroup.add(o.label); o.ltext = el.label; o.lcol = col; }
          else if (o.ltext !== el.label || o.lcol !== col) { o.label.material.dispose(); o.label.material = labelMat(el.label, col).clone(); o.ltext = el.label; o.lcol = col; }
          const L = o.label; L.visible = on;
          if (on) {
            const lx = ox, lz = oy, ly = waves.height(lx, lz, t) + 3;
            let w = 4;
            if (cam) { w = clamp(Math.hypot(lx - cam.position.x, ly - cam.position.y, lz - cam.position.z) * 0.17, 3, 11); L.quaternion.copy(cam.quaternion); }
            w = Math.min(w, Math.max(3, el.r * 1.6));
            L.position.set(lx, ly + 0.08 * w * (el.pulse ? 0.5 + 0.5 * Math.sin(t * 5) : 0), lz); L.scale.set(w, w * 0.35, 1);
            // a coach bubble on top of the pill: the pill fades out (the bubble's text carries the rule), and back in when it is gone
            const cv = coverNow();
            const hide = !!cam && !!cv.rect && cv.boxes.length > 0 && boxHit(labelBox(L, cam, cv.rect), cv.boxes);
            o.fade = clamp(o.fade + clamp((hide ? 0 : 1) - o.fade, -dt * FADE_RATE, dt * FADE_RATE), 0, 1);
            L.material.opacity = o.fade; L.visible = o.fade > 0.01;
          }
        } else if (o.label) { o.label.visible = false; }
      }
    },
    get count() { return state.live.length; },
    get live() { return state.live; },
    buoyGroup,
    dispose() { for (const o of state.live) drop(o); state.live.length = 0; removeFrom(group); removeFrom(buoyGroup); buoyGeo.dispose(); buoyMat.dispose(); labelGeo.dispose(); for (const r of labelCache.values()) { r.mat.dispose(); r.tex.dispose(); } labelCache.clear(); for (const m of matCache.values()) m.dispose(); matCache.clear(); },
  };
}
