// KØS SEJL — js/core/world.js
// KOS.World: the geography of Svanemøllebugten, Svaneknoppen, Kalkbrænderiløbet and the Øresund off Stubben.
//
// All venues share ONE global frame so they are consistent with each other:
//   units = meters, x grows east, y grows SOUTH, north is up.
//   Origin (0, 0) = the root of KØS's main jetty at Svaneknoppen (the club corner of the 1.6 m basin).
// A venue is a window (bounds) into that shared world plus venue-specific spawn/details.
// Traced loosely (stylised) from docs/reference/chart-overview.webp and chart-svaneknoppen-pier.webp.
//
// Venue shape (SPEC.md):
//   {id, name:{da,en}, bounds:{x0,y0,x1,y1}, land:[poly], piers:[poly], breakwaters:[poly],
//    depth:[{poly, d}]  (painter's order: the LAST polygon containing a point wins; else defaultDepth),
//    defaultDepth, buoys:[{id, kind, x, y, light, name?}], labels:[{x, y, text, size /*m*/, rot? /*deg*/, kind?}],
//    berths:[{id, name:{da,en}, jetty, x, y, heading, len, beam, side}], slip:{x, y, heading}, spawn:{x, y, heading},
//    landmarks:[{kind, x, y, ...}],
//    // extras:
//    lights:[{id, x, y, light, color, name}], lanes:[{id, kind:'channel'|'ferry'|'fairway', width, points:[[x,y]..]}],
//    zones:[{id, kind:'swim'|'course'|'nowake', poly? | x,y,r}], courseArea?:{x, y, r}}
// Polygons are arrays of [x, y]. Pier/breakwater polygons carry optional non-enumerable-ish props
// (`poly.id`, `poly.kind`, `poly.name`) – they are still plain arrays for renderers.
//
// Landmark kinds (for the renderer): clubhouse {w,h,rot,name}, flagpole, building {w,h,rot,color,floors},
// tower {w,h,rot,floors,color} (Nordhavn apartment towers), silo {w,h}, powerstation {w,h,rot},
// tree {r}, beach {poly}, park {poly}, boatpark {w,h,rot}, slipway {poly, heading}, marina {poly},
// container {w,h,rot}, lighthouse {light, color}, crane {rot}, gangway {poly}.
//
// Helpers: isLand(v,x,y), depthAt(v,x,y), hit(v,x,y,r[,draft]) → {type,nx,ny,depth,d}|null, get(id),
//          nearestShore(v,x,y), inZone(v,x,y,kind), project helpers for maps.
(function (root) {
  const KOS = (root.KOS = root.KOS || {});

  // ------------------------------------------------------------------ local math (self-contained)
  const D2R = Math.PI / 180;
  function pointInPoly(x, y, poly) {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  // inlined segment projection: called per land/pier polygon every physics step, so no [x, y] array per segment (garbage)
  function polyNearest(x, y, poly) {
    let bx = 0, by = 0, bd = Infinity;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const ax = poly[j][0], ay = poly[j][1], dx = poly[i][0] - ax, dy = poly[i][1] - ay, L = dx * dx + dy * dy;
      let t = L > 0 ? ((x - ax) * dx + (y - ay) * dy) / L : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = ax + dx * t, qy = ay + dy * t, d = (qx - x) * (qx - x) + (qy - y) * (qy - y);
      if (d < bd) { bd = d; bx = qx; by = qy; }
    }
    return { x: bx, y: by, d: Math.sqrt(bd) };
  }
  function bboxOf(poly) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of poly) {
      if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
      if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
    }
    return { x0, y0, x1, y1 };
  }
  function tag(poly, props) {
    for (const k in props) Object.defineProperty(poly, k, { value: props[k], enumerable: false, writable: true, configurable: true });
    return poly;
  }
  // polygon around a polyline, `w` wide, centred on it, with flat-ish rounded caps
  function strip(pts, w, cap) {
    const h = w / 2, L = [], R = [];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
      let dx = b[0] - a[0], dy = b[1] - a[1];
      const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
      L.push([+(p[0] + dy * h).toFixed(1), +(p[1] - dx * h).toFixed(1)]);
      R.push([+(p[0] - dy * h).toFixed(1), +(p[1] + dx * h).toFixed(1)]);
    }
    const out = L.slice();
    if (cap) {
      const p = pts[pts.length - 1], q = pts[pts.length - 2];
      const l = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1;
      out.push([+(p[0] + (p[0] - q[0]) / l * h).toFixed(1), +(p[1] + (p[1] - q[1]) / l * h).toFixed(1)]);
    }
    for (let i = R.length - 1; i >= 0; i--) out.push(R[i]);
    if (cap) {
      const p = pts[0], q = pts[1];
      const l = Math.hypot(p[0] - q[0], p[1] - q[1]) || 1;
      out.push([+(p[0] + (p[0] - q[0]) / l * h).toFixed(1), +(p[1] + (p[1] - q[1]) / l * h).toFixed(1)]);
    }
    return out;
  }
  // rectangle from a root point, heading in degrees (0 = north, clockwise), length along heading, width across
  function rectFrom(x, y, hdg, len, wid) {
    const h = hdg * D2R, dx = Math.sin(h), dy = -Math.cos(h), nx = Math.cos(h), ny = Math.sin(h), w = wid / 2;
    const r = (v) => +v.toFixed(2);
    return [[r(x - nx * w), r(y - ny * w)], [r(x - nx * w + dx * len), r(y - ny * w + dy * len)],
      [r(x + nx * w + dx * len), r(y + ny * w + dy * len)], [r(x + nx * w), r(y + ny * w)]];
  }
  function rectAt(cx, cy, w, h, rotDeg) {
    const a = (rotDeg || 0) * D2R, c = Math.cos(a), s = Math.sin(a);
    return [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]].map(p => [+(cx + p[0] * c - p[1] * s).toFixed(1), +(cy + p[0] * s + p[1] * c).toFixed(1)]);
  }
  function ellipse(cx, cy, rx, ry, rotDeg, n) {
    n = n || 28;
    const a = (rotDeg || 0) * D2R, c = Math.cos(a), s = Math.sin(a), out = [];
    for (let i = 0; i < n; i++) {
      const t = (i / n) * Math.PI * 2;
      // slightly wobbly so shoals look natural
      const k = 1 + 0.08 * Math.sin(t * 3 + cx * 0.01) + 0.05 * Math.cos(t * 5 + cy * 0.01);
      const ex = Math.cos(t) * rx * k, ey = Math.sin(t) * ry * k;
      out.push([+(cx + ex * c - ey * s).toFixed(1), +(cy + ex * s + ey * c).toFixed(1)]);
    }
    return out;
  }
  // organic edges for depth contours: densify, then nudge each point with smooth sines (deterministic)
  function wobble(poly, amp, step, seed) {
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]), k = Math.max(1, Math.ceil(L / step));
      for (let s = 0; s < k; s++) {
        const x = a[0] + (b[0] - a[0]) * s / k, y = a[1] + (b[1] - a[1]) * s / k;
        out.push([
          +(x + amp * Math.sin(y * 0.0031 + seed) + amp * 0.5 * Math.sin(y * 0.0093 + x * 0.002 + seed * 2)).toFixed(1),
          +(y + amp * Math.cos(x * 0.0027 + seed) + amp * 0.5 * Math.cos(x * 0.011 - y * 0.002 + seed)).toFixed(1),
        ]);
      }
    }
    return out;
  }
  // tiny deterministic rng for scattering trees/buildings (core: no Math.random)
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // ------------------------------------------------------------------ shared geography
  // Kalkbrænderiløbet axis: runs from Svaneknoppen NNE (~20°) out to sea.
  const chanX = (y) => 610 - 0.36 * y; // centreline x at a given y (for y <= 110)

  // The mainland: ONE coast polygon (Hellerup → Tuborg Havn → beach → club basin → Svaneknoppen →
  // Svanemøllehavnen (inlet) → Kalkbrænderiløbet (inlet) → Nordhavn (Terminal 13) → Færgehavn Nord (marina basin) →
// Skudehavnen (marina inside the outer spit) → Nordhavn north coast). Nordhavn traced from satellite (user 2026-10-07).
  const COAST = [
    [-3200, -4600], [-700, -4600], [-690, -2600], [-660, -1760],
    // Tuborg Havn block
    [-420, -1790], [-80, -1770], [80, -1720], [130, -1560], [110, -1420], [30, -1320], [-160, -1180], [-380, -1090], [-520, -1060],
    // Svanemøllestranden (the beach)
    [-548, -980], [-566, -860], [-578, -720], [-576, -580], [-568, -450], [-562, -350],
    // basin west wall (rock revetment), south of the beach mole
    [-560, -250], [-558, -100], [-556, 40], [-548, 120], [-526, 152], [-490, 165],
    // basin south shore
    [-380, 166], [-250, 162], [-130, 152],
    // diagonal shore up to the club corner (slipway here)
    [-80, 100], [-40, 55], [-8, 18],
    // Svaneknoppen north shore (club frontage, then rock revetment to the point)
    [40, -6], [110, -34], [170, -56], [250, -80], [330, -98], [420, -115], [470, -110], [505, -82], [522, -35], [525, 30], [522, 78],
    // Svanemøllehavnen marina (inlet from the east)
    [470, 92], [300, 96], [160, 104], [150, 200], [146, 350], [150, 480], [300, 490], [470, 486], [478, 300], [480, 150], [526, 138],
    // Kalkbrænderiløbet inner channel, west bank going south
    [552, 160], [565, 300], [578, 500], [585, 800], [590, 1300],
    // across the channel's southern end and up the Nordhavn side (east bank)
    [712, 1300], [712, 800], [706, 400], [702, 160], [706, 40],
    [chanX(-100) + 100, -100], [chanX(-190) + 100, -190],
    // Terminal 13 and its north quay; north of it the Færgehavn Nord marina basin, behind a curved breakwater
    [846, -300], [880, -322], [1000, -318], [1270, -304], [1290, -130], [1600, -112], [1900, -108],
    // east side of the basin, then the Skudehavnen land going north
    [1916, -330], [1700, -560], [1484, -800], [1520, -1040], [1546, -1262],
    // Skudehavnen marina (opens north-west, sheltered by the long outer spit)
    [1574, -1290], [1800, -1160], [2090, -990], [2120, -1030], [1830, -1250], [1650, -1440],
    // spit tip, the outer coast running south-east, then on to Københavns Nord Vinkelfyr → east coast
    [1630, -1510], [1700, -1500], [1800, -1404], [2090, -1244], [2360, -1036], [2700, -1010], [3100, -1010],
    [3400, -1080], [3620, -1142], [3720, -1122], [3900, -962], [4200, -700], [4600, -380],
    [5400, 120], [5400, 3200], [-3200, 3200],
  ].map(p => [+p[0].toFixed(1), +p[1].toFixed(1)]);
  tag(COAST, { id: 'coast', kind: 'coast' });

  // Badestrandens mole (rock mole with the Fl W 3s light at its head)
  const MOLE_LINE = [[-564, -352], [-480, -383], [-390, -408], [-300, -424], [-286, -424]];
  // The curved island breakwater NE of the jetties (banana bulging north)
  const ISLAND_LINE = [[-34, -92], [6, -112], [56, -129], [106, -140], [150, -142]];

  const BREAKWATERS = [
    tag(strip(MOLE_LINE, 11, true), { id: 'mole', kind: 'mole', name: 'Badestrandens mole' }),
    tag(strip(ISLAND_LINE, 16, true), { id: 'island', kind: 'island', name: 'Øbølgebryder' }),
    // rock revetments ("Obstn") along the basin and Svaneknoppen
    tag(strip([[-562, -340], [-560, -250], [-558, -100], [-556, 40], [-548, 120], [-526, 152], [-490, 165]], 9), { id: 'rev-w', kind: 'revetment' }),
    tag(strip([[-490, 165], [-380, 166], [-250, 162], [-130, 152], [-92, 113]], 9), { id: 'rev-s', kind: 'revetment' }),
    tag(strip([[44, -8], [110, -34], [170, -56], [250, -80], [330, -98], [420, -115], [470, -110], [505, -82], [522, -35], [525, 30], [522, 76]], 8), { id: 'rev-n', kind: 'revetment' }),
    // Svanemøllehavnen moles; Færgehavn Nord: curved breakwater off Terminal 13 + the short one from Skudehavnen
    tag(strip([[480, 300], [480, 150], [530, 136]], 8), { id: 'marina-s', kind: 'mole' }),
    tag(strip([[884, -316], [960, -430], [1060, -556], [1170, -640], [1276, -680]], 10), { id: 'faerge-w', kind: 'mole', name: 'Færgehavn Nord' }),
    tag(strip([[1250, -750], [1360, -792], [1490, -806]], 10), { id: 'faerge-n', kind: 'mole', name: 'Færgehavn Nord' }),
  ];

  // --- club jetties (heading in deg, 0 = north). Roots on the club corner.
  const JETTIES = [
    { id: 'A', name: { da: 'Optibroen', en: 'Opti jetty' }, x: -30, y: 44, hdg: -40, len: 40, wid: 2.4, kind: 'jetty' },
    { id: 'B', name: { da: 'Langbroen', en: 'Long jetty' }, x: 8, y: 10, hdg: -25, len: 60, wid: 2.6, kind: 'jetty' },
    { id: 'C', name: { da: 'RIB-pontonen', en: 'RIB pontoon' }, x: 62, y: -10, hdg: -15, len: 32, wid: 4, kind: 'pontoon', gap: 6 },
  ];
  const PIERS = [];
  for (const j of JETTIES) {
    const h = j.hdg * D2R;
    const sx = j.x + Math.sin(h) * (j.gap || 0), sy = j.y - Math.cos(h) * (j.gap || 0);
    PIERS.push(tag(rectFrom(sx, sy, j.hdg, j.len, j.wid), { id: j.id, kind: j.kind, name: j.name }));
    if (j.gap) PIERS.push(tag(rectFrom(j.x - Math.sin(h) * 4, j.y + Math.cos(h) * 4, j.hdg, j.gap + 4.5, 1.4), { id: j.id + '-gangway', kind: 'gangway' }));
  }
  // T-head on the Opti jetty
  {
    const j = JETTIES[0], h = j.hdg * D2R;
    const tx = j.x + Math.sin(h) * j.len, ty = j.y - Math.cos(h) * j.len;
    PIERS.push(tag(rectAt(tx, ty, 14, 2.4, j.hdg), { id: 'A-head', kind: 'jetty' }));
  }
  // Marina pontoons in Svanemøllehavnen (decorative + collidable)
  for (let i = 0; i < 5; i++) {
    const y = 150 + i * 70;
    PIERS.push(tag(rectFrom(160, y, 90, 250, 2.2), { id: 'M' + (i + 1), kind: 'jetty' }));
  }
  // ferry quay on Terminal 13's channel side
  PIERS.push(tag(rectFrom(772, -180, 31.7, 120, 6), { id: 'ferry-quay', kind: 'quay' }));
  // Færgehavn Nord marina: slanted pontoons off the Terminal 13 quay, straight ones off the south quay
  for (let i = 0; i < 3; i++) PIERS.push(tag(rectFrom(1090 + i * 70, -318, 32, 220, 2.4), { id: 'FN' + (i + 1), kind: 'jetty' }));
  for (let i = 0; i < 6; i++) PIERS.push(tag(rectFrom(1360 + i * 90, -126, 0, i < 5 ? 290 - i * 10 : 190, 2.4), { id: 'FN' + (i + 4), kind: 'jetty' }));
  // Skudehavnen: short pontoons off the inner shore
  for (let i = 0; i < 6; i++) { const t = 0.12 + i * 0.14; PIERS.push(tag(rectFrom(1574 + 516 * t, -1290 + 300 * t, 30, 70, 2), { id: 'SK' + (i + 1), kind: 'jetty' })); }

  // Berths: alongside the jetties, bow pointing out from the shore. side = boat side that faces the jetty.
  const BERTH_DEF = [
    ['A', 13, 'R', { da: 'Måge', en: 'Gull' }, 3.4, 1.6], ['A', 13, 'L', { da: 'Terne', en: 'Tern' }, 3.4, 1.6],
    ['A', 27, 'R', { da: 'Ælling', en: 'Duckling' }, 3.4, 1.6], ['A', 27, 'L', { da: 'Krabbe', en: 'Crab' }, 3.4, 1.6],
    ['B', 18, 'R', { da: 'Skarv', en: 'Cormorant' }, 6, 2.2], ['B', 18, 'L', { da: 'Hejre', en: 'Heron' }, 6, 2.2],
    ['B', 40, 'R', { da: 'Svane', en: 'Swan' }, 8, 2.8], ['B', 40, 'L', { da: 'Ederfugl', en: 'Eider' }, 8, 2.8],
    ['C', 16, 'R', { da: 'Sæl', en: 'Seal' }, 5.5, 2.4], ['C', 16, 'L', { da: 'Marsvin', en: 'Porpoise' }, 5.5, 2.4],
  ];
  const BERTHS = BERTH_DEF.map((b, i) => {
    const j = JETTIES.find(q => q.id === b[0]);
    const h = j.hdg * D2R, dx = Math.sin(h), dy = -Math.cos(h), nx = Math.cos(h), ny = Math.sin(h);
    const sgn = b[2] === 'R' ? 1 : -1;
    const off = j.wid / 2 + b[5] / 2 + 0.25;
    const along = (j.gap || 0) + b[1];
    return {
      id: b[0] + (Math.floor(i % 4 / 2) + 1) + b[2], name: b[3], jetty: j.id,
      x: +(j.x + dx * along + nx * off * sgn).toFixed(2), y: +(j.y + dy * along + ny * off * sgn).toFixed(2),
      heading: +h.toFixed(4), len: b[4], beam: b[5], side: sgn > 0 ? 'port' : 'starboard',
    };
  });
  // nicer ids: A1, A2 ... per jetty
  { const count = {}; for (const b of BERTHS) { count[b.jetty] = (count[b.jetty] || 0) + 1; b.id = b.jetty + count[b.jetty]; } }

  const SLIP = { x: -64, y: 74, heading: +(-40 * D2R).toFixed(4) };
  const SLIP_POLY = rectFrom(-44, 98, -40, 34, 7);

  // --- depth: painter's order, last containing polygon wins
  const DEPTH_DEFAULT = 3.5;
  const DEPTH = [
    // the open Sound, getting deeper to the north-east
    { id: 'sound5', d: 5.2, poly: wobble([[200, -4800], [6000, -4800], [6000, 0], [4400, -450], [3700, -1000], [2400, -480], [1300, -1050], [950, -1300], [500, -1700], [200, -2400]], 90, 160, 1) },
    { id: 'sound7', d: 7, poly: wobble([[1500, -4800], [6000, -4800], [6000, -300], [3800, -1350], [3000, -1150], [2000, -1100], [1600, -1600], [1300, -2600]], 120, 160, 2) },
    { id: 'sound9', d: 9.5, poly: wobble([[2400, -4800], [6000, -4800], [6000, -600], [3900, -1700], [3200, -1700], [2700, -2000]], 140, 160, 3) },
    { id: 'sound12', d: 12, poly: wobble([[3300, -4800], [6000, -4800], [6000, -1000], [4200, -2200], [3600, -2600]], 140, 160, 4) },
    { id: 'sound13', d: 13, poly: wobble([[4000, -4800], [6000, -4800], [6000, -1500], [4400, -3000]], 140, 160, 5) },
    // Stubben shoals
    { id: 'stubbenS', d: 4.6, poly: ellipse(2350, -1500, 430, 250, -15) },
    { id: 'stubbenS2', d: 3.7, poly: ellipse(2360, -1500, 240, 130, -15) },
    { id: 'stubbenN', d: 5.0, poly: ellipse(2450, -2850, 520, 320, -30) },
    { id: 'stubbenN2', d: 4.3, poly: ellipse(2460, -2850, 290, 170, -30) },
    { id: 'wreck', d: 2.4, poly: ellipse(1760, -2450, 18, 10, 30, 10) },
    // Svanemøllebugten: 3.5 m in the east, shoaling towards the beach and the club basin
    { id: 'bay30', d: 3.0, poly: wobble([[-700, -1150], [200, -1250], [250, -800], [380, -450], [420, -200], [470, -120], [470, 400], [-700, 400]], 30, 60, 6) },
    { id: 'bay26', d: 2.6, poly: wobble([[-700, -1100], [-120, -1100], [-40, -700], [40, -420], [150, -200], [300, -140], [300, 0], [300, 400], [-700, 400]], 22, 50, 7) },
    { id: 'bay22', d: 2.2, poly: wobble([[-700, -1080], [-300, -1080], [-260, -700], [-150, -450], [-100, -300], [0, -160], [80, -120], [80, 40], [80, 400], [-700, 400]], 16, 40, 8) },
    { id: 'bay20', d: 2.0, poly: [[-700, -470], [-130, -470], [-120, -300], [-80, -150], [-20, -70], [60, -50], [60, 40], [60, 400], [-700, 400]] },
    { id: 'basin', d: 1.6, poly: [[-700, -436], [-186, -436], [-182, -320], [-150, -155], [-85, -55], [-12, 14], [20, 400], [-700, 400]] },
    { id: 'beach16', d: 1.6, poly: [[-700, -1070], [-400, -1062], [-410, -440], [-700, -440]] },
    { id: 'beach10', d: 1.0, poly: [[-700, -1060], [-500, -1044], [-512, -440], [-700, -440]] },
    { id: 'beach06', d: 0.6, poly: [[-700, -1040], [-534, -1030], [-546, -440], [-700, -440]] },
    { id: 'stone', d: 0.7, poly: ellipse(290, -700, 14, 10, 20, 12) },
    // dredged channels and harbours (the outer harbour off Nordhavn first, so the channels paint over it)
    { id: 'outer', d: 5.5, poly: [[770, -300], [884, -320], [1276, -690], [1490, -810], [1560, -1300], [1640, -1560], [1000, -1560], [760, -700]] },
    { id: 'kalk', d: 6.5, poly: strip([[chanX(110), 110], [chanX(-1460), -1460]], 120) },
    { id: 'kalkInner', d: 6.5, poly: [[590, 1300], [712, 1300], [712, 60], [585, 60]] },
    { id: 'skude', d: 6.5, poly: strip([[1096, -1440], [1350, -2100], [1700, -3300], [1760, -3800]], 150) },
    { id: 'faerge', d: 4.0, poly: [[880, -322], [1280, -310], [1290, -120], [1910, -105], [1920, -330], [1490, -806], [1250, -760], [884, -330]] },
    { id: 'skudehavn', d: 3.0, poly: [[1560, -1300], [2100, -985], [2130, -1040], [1650, -1460]] },
    { id: 'marina', d: 2.6, poly: [[140, 86], [534, 86], [534, 500], [140, 500]] },
  ];

  // --- buoys / marks (IALA A, Denmark; direction of buoyage = inbound, i.e. southward into Copenhagen:
  // going IN you keep red to port (east side here) and green to starboard (west side here)).
  const BUOYS = [];
  // yellow swim-zone marks along Svanemøllestranden
  for (let i = 0; i < 7; i++) BUOYS.push({ id: 'Y' + (i + 1), kind: 'swim', x: -455 + (i % 2) * 4, y: -1000 + i * 92, light: null });
  BUOYS.push({ id: 'Y8', kind: 'swim', x: -380, y: -436, light: null });
  // Kalkbrænderiløbet laterals, numbered from seaward
  [-1400, -1000, -650, -300, 24].forEach((y, i) => {
    const c = chanX(y);
    BUOYS.push({ id: 'G' + (i * 2 + 1), kind: 'stbd', x: +(c - 58).toFixed(1), y, light: 'Fl G 3s', name: 'Kalkbrænderiløbet' });
    BUOYS.push({ id: 'R' + (i * 2 + 2), kind: 'port', x: +(c + 58).toFixed(1), y, light: 'Fl R 3s', name: 'Kalkbrænderiløbet' });
  });
  // Skudeløbet laterals (numbered from seaward = the north end)
  [[1650, -3130, 0.28, -0.96], [1480, -2550, 0.28, -0.96], [1250, -1850, 0.364, -0.931]].forEach((p, i) => {
    const nx = -p[3], ny = p[2]; // right-hand normal of the outbound direction = east side
    BUOYS.push({ id: 'SG' + (i * 2 + 1), kind: 'stbd', x: +(p[0] - nx * 78).toFixed(1), y: +(p[1] - ny * 78).toFixed(1), light: 'Fl G 4s', name: 'Skudeløbet' });
    BUOYS.push({ id: 'SR' + (i * 2 + 2), kind: 'port', x: +(p[0] + nx * 78).toFixed(1), y: +(p[1] + ny * 78).toFixed(1), light: 'Fl R 4s', name: 'Skudeløbet' });
  });
  BUOYS.push(
    { id: 'E-stenen', kind: 'cardE', x: 312, y: -700, light: 'Q(3) 10s', name: 'Stenen' },
    { id: 'N-skude', kind: 'cardN', x: 1640, y: -1590, light: 'Q', name: 'Skudehavnen' },
    { id: 'SAFE', kind: 'safe', x: 1010, y: -1560, light: 'LFl 10s', name: 'Kalkbrænderiløbet' },
    { id: 'W-stubben', kind: 'cardW', x: 1880, y: -1530, light: 'Q(9) 15s', name: 'Stubben' },
    { id: 'E-stubben', kind: 'cardE', x: 2830, y: -1420, light: 'Q(3) 10s', name: 'Stubben' },
    { id: 'S-stubbenN', kind: 'cardS', x: 2560, y: -2470, light: 'Q(6)+LFl 15s', name: 'Stubben Nord' },
    { id: 'N-stubbenN', kind: 'cardN', x: 2420, y: -3250, light: 'Q', name: 'Stubben Nord' },
    { id: 'WRECK', kind: 'isolated', x: 1760, y: -2450, light: 'Fl(2) 5s', name: 'Vraget' },
    { id: 'SP1', kind: 'special', x: -210, y: -458, light: 'Fl Y 5s', name: 'Kapsejladsmærke' },
    { id: 'SP2', kind: 'special', x: 300, y: -330, light: 'Fl Y 5s', name: 'Kapsejladsmærke' },
  );

  const LIGHTS = [
    { id: 'mole', x: -288, y: -424, light: 'Fl W 3s', color: 'W', name: 'Badestrandens mole' },
    { id: 'marinaN', x: 522, y: 78, light: 'Fl G 3s', color: 'G', name: 'Svanemøllehavnen' },
    { id: 'marinaS', x: 528, y: 138, light: 'Fl R 3s', color: 'R', name: 'Svanemøllehavnen' },
    { id: 'forfyr', x: 712, y: 46, light: 'Iso R 2s', color: 'R', name: 'Kalkbrænderihavnen Forfyr' },
    { id: 'faerge', x: 1276, y: -680, light: 'Fl R 4s', color: 'R', name: 'Færgehavn Nord' },
    { id: 'faergeN', x: 1250, y: -750, light: 'Fl G 4s', color: 'G', name: 'Færgehavn Nord' },
    { id: 'vinkel', x: 3640, y: -1150, light: 'Iso WRG 4s', color: 'W', name: 'Københavns Nord Vinkelfyr' },
  ];

  const LANES = [
    { id: 'kalk', kind: 'channel', width: 120, points: [[640, 900], [chanX(100), 100], [chanX(-1460), -1460]], name: 'Kalkbrænderiløbet' },
    { id: 'skude', kind: 'channel', width: 150, points: [[1096, -1440], [1350, -2100], [1700, -3300]], name: 'Skudeløbet' },
    { id: 'ferry', kind: 'ferry', width: 140, points: [[790, -240], [chanX(-650), -650], [chanX(-1300), -1300], [1250, -1600], [2000, -2150], [3000, -2350], [3200, -3700]], name: 'Færgerute' },
  ];

  const ZONES = [
    { id: 'swim', kind: 'swim', poly: [[-575, -1030], [-450, -1030], [-450, -436], [-562, -360]] },
    { id: 'nowake', kind: 'nowake', poly: [[-140, -160], [200, -160], [200, 60], [-140, 160]] },
    { id: 'course', kind: 'course', x: 3750, y: -2000, r: 650 },
  ];

  // --- landmarks for the renderer
  const LANDMARKS = [];
  const add = (o) => (LANDMARKS.push(o), o);
  // the club
  add({ kind: 'clubhouse', x: 60, y: 60, w: 34, h: 14, rot: -22, name: 'KØS' }); // the real KØS house, SW of the boat hall
  add({ kind: 'flagpole', x: 34, y: 16, flag: 'dk' });
  add({ kind: 'boatpark', x: -6, y: 64, w: 30, h: 18, rot: -40 });
  add({ kind: 'container', x: 140, y: 6, w: 12, h: 5, rot: -22, color: '#e8762b' });
  add({ kind: 'container', x: 150, y: 14, w: 12, h: 5, rot: -22, color: '#3a7bd5' });
  add({ kind: 'building', x: 96, y: 22, w: 26, h: 12, rot: -22, color: '#c9c3b6', floors: 1, name: 'Bådhal' });
  add({ kind: 'slipway', poly: SLIP_POLY, heading: SLIP.heading, x: SLIP.x, y: SLIP.y });
  add({ kind: 'gangway', poly: PIERS.find(p => p.id === 'C-gangway') || null, x: 62, y: -10 });
  add({ kind: 'lighthouse', x: -288, y: -424, light: 'Fl W 3s', color: 'W' });
  add({ kind: 'lighthouse', x: 3640, y: -1150, light: 'Iso WRG 4s', color: 'W' });
  add({ kind: 'lighthouse', x: 1276, y: -680, light: 'Fl R 4s', color: 'R' });
  // the beach + park behind it
  add({ kind: 'beach', x: -585, y: -680, poly: [[-548, -980], [-566, -860], [-578, -720], [-576, -580], [-568, -450], [-562, -360], [-602, -360], [-610, -450], [-618, -580], [-620, -720], [-608, -860], [-590, -985]] });
  add({ kind: 'park', x: -660, y: -680, poly: [[-602, -1040], [-590, -985], [-608, -860], [-620, -720], [-618, -580], [-610, -450], [-604, -360], [-760, -340], [-780, -1040]] });
  add({ kind: 'park', x: 450, y: -20, poly: [[410, -96], [470, -95], [500, -60], [505, 30], [410, 40]] });
  [[195, 10, 46, 18, '#cfc7b8'], [252, -18, 38, 16, '#b8b2a6'], [318, -42, 40, 18, '#c9a18a'], [372, 6, 50, 20, '#a9b4bd'], [250, 56, 60, 16, '#cfc7b8']]
    .forEach(b => add({ kind: 'building', x: b[0], y: b[1], w: b[2], h: b[3], rot: -15, floors: 1, color: b[4] }));
  add({ kind: 'marina', x: 310, y: 290, poly: [[150, 104], [470, 92], [478, 486], [150, 480]] });
  add({ kind: 'powerstation', x: 40, y: 320, w: 90, h: 50, rot: 0, name: 'Svanemølleværket' });
  // Nordhavn: apartment towers, the silo, warehouses, cranes
  const towers = [[1050, -200, 40, 22, 9], [1180, -230, 30, 30, 12], [1960, -420, 44, 20, 10], [2100, -640, 26, 26, 14], [2250, -820, 50, 24, 8],
    [1750, -980, 34, 22, 6], [2450, -900, 46, 24, 9], [2700, -850, 30, 30, 13], [2950, -860, 44, 22, 10], [1000, -120, 40, 26, 7], [880, 20, 36, 24, 8]];
  towers.forEach((t, i) => add({ kind: 'tower', x: t[0], y: t[1], w: t[2], h: t[3], floors: t[4], rot: -20, color: ['#d9d4cc', '#b9c6d4', '#e2c9a6', '#c5ccd6'][i % 4] }));
  add({ kind: 'silo', x: 1450, y: -50, w: 28, h: 22, floors: 17, name: 'The Silo' });
  add({ kind: 'crane', x: 1220, y: -262, rot: 30 });
  add({ kind: 'crane', x: 1160, y: -160, rot: -40 });
  {
    const r = rng(7);
    // city blocks: Østerbro behind the beach & marina, Nordhavn warehouses
    const areas = [[-1100, -1700, -760, 300, 26], [-250, 180, 120, 700, 10], [740, 120, 1400, 900, 14], [1930, -700, 2400, -250, 10], [1500, -1200, 2000, -850, 12], [2300, -1000, 3400, -700, 14], [2500, -500, 3500, 300, 16], [-560, -1700, 40, -1300, 10]];
    for (const a of areas) {
      for (let i = 0; i < a[4]; i++) {
        const x = a[0] + r() * (a[2] - a[0]), y = a[1] + r() * (a[3] - a[1]);
        if (!pointInPoly(x, y, COAST)) continue;
        add({ kind: 'building', x: +x.toFixed(0), y: +y.toFixed(0), w: +(24 + r() * 50).toFixed(0), h: +(14 + r() * 30).toFixed(0), rot: [-20, 0, -20, 25][i % 4], floors: 1 + Math.floor(r() * 5), color: ['#cfc7b8', '#b8b2a6', '#c9a18a', '#a9b4bd'][i % 4] });
      }
    }
    // trees: Svanemølle park behind the beach, Svaneknoppen, along the club
    const treeAreas = [[-760, -1040, -612, -360, 46], [400, -80, 500, 40, 8], [-120, 120, 120, 180, 12], [-60, 40, 30, 120, 6], [1950, -560, 2400, -400, 12]];
    for (const a of treeAreas) {
      for (let i = 0; i < a[4]; i++) {
        const x = a[0] + r() * (a[2] - a[0]), y = a[1] + r() * (a[3] - a[1]);
        if (!pointInPoly(x, y, COAST)) continue;
        // keep trees off the beach sand and the club buildings
        if (x > -612 && x < -540 && y < -350) continue;
        if (pointInPoly(x, y, SLIP_POLY) || LANDMARKS.some(l => l.w && Math.hypot(l.x - x, l.y - y) < Math.max(l.w, l.h) * 0.6 + 8)) continue;
        if (Math.hypot(x + 50, y - 90) < 30) continue; // slipway approach
        add({ kind: 'tree', x: +x.toFixed(0), y: +y.toFixed(0), r: +(4 + r() * 6).toFixed(1) });
      }
    }
  }

  const LABELS = [
    { x: -120, y: -930, text: 'Svanemøllebugten', size: 34, kind: 'water' },
    { x: -660, y: -720, text: 'Svanemøllestranden', size: 18, rot: -88, kind: 'land' },
    { x: -420, y: -460, text: 'Badestrandens mole', size: 11, rot: -14, kind: 'land' },
    { x: 290, y: -40, text: 'Svaneknoppen', size: 18, rot: -12, kind: 'land' },
    { x: 60, y: 82, text: 'KØS', size: 12, kind: 'club' },
    { x: -320, y: -120, text: '1,6', size: 14, kind: 'depth' },
    { x: 150, y: -260, text: '2,4', size: 14, kind: 'depth' },
    { x: 360, y: -460, text: '3,4', size: 14, kind: 'depth' },
    { x: 310, y: 300, text: 'Svanemøllehavnen', size: 20, kind: 'water' },
    { x: 820, y: -760, text: 'Kalkbrænderiløbet', size: 18, rot: 70, kind: 'water' },
    { x: 1500, y: -400, text: 'Færgehavn Nord', size: 16, kind: 'water' },
    { x: 2350, y: -560, text: 'Nordhavn', size: 44, kind: 'land' },
    { x: 1760, y: -1080, text: 'Skudehavnen', size: 14, kind: 'land' },
    { x: -260, y: -1500, text: 'Tuborg Havn', size: 22, kind: 'land' },
    { x: -1000, y: -900, text: 'Hellerup', size: 30, kind: 'land' },
    { x: 2360, y: -1500, text: 'Stubben', size: 24, kind: 'water' },
    { x: 2450, y: -2860, text: 'Stubben', size: 26, kind: 'water' },
    { x: 1380, y: -2500, text: 'Skudeløbet', size: 22, rot: -74, kind: 'water' },
    { x: 3300, y: -3100, text: 'Øresund', size: 80, kind: 'water' },
    { x: 3640, y: -1210, text: 'Vinkelfyr', size: 16, kind: 'land' },
  ];

  // ------------------------------------------------------------------ venues
  function intersects(b, bb, pad) {
    return !(bb.x1 < b.x0 - pad || bb.x0 > b.x1 + pad || bb.y1 < b.y0 - pad || bb.y0 > b.y1 + pad);
  }
  function inBounds(b, x, y, pad) { return x >= b.x0 - pad && x <= b.x1 + pad && y >= b.y0 - pad && y <= b.y1 + pad; }

  function makeVenue(def, D) {
    const b = def.bounds, pad = def.pad || 250;
    const keep = (poly) => intersects(b, bboxOf(poly), pad);
    const v = {
      id: def.id, name: def.name, bounds: b, defaultDepth: D.defaultDepth,
      land: [D.coast].concat(D.islands || []),
      piers: D.piers.filter(keep),
      breakwaters: D.breakwaters.filter(keep),
      depth: D.depth.filter(z => keep(z.poly)).map(z => ({ id: z.id, d: z.d, poly: z.poly })),
      buoys: D.buoys.filter(o => inBounds(b, o.x, o.y, 40)).map(o => Object.assign({}, o)),
      lights: D.lights.filter(o => inBounds(b, o.x, o.y, 40)),
      labels: D.labels.filter(o => inBounds(b, o.x, o.y, 0) && (!def.labelMax || o.size <= def.labelMax) && (!def.labelMin || o.size >= def.labelMin || o.kind === 'club')),
      berths: D.berths.filter(o => inBounds(b, o.x, o.y, 0)),
      slip: inBounds(b, D.slip.x, D.slip.y, 0) ? Object.assign({}, D.slip) : null,
      spawn: def.spawn,
      landmarks: D.landmarks.filter(o => inBounds(b, o.x, o.y, 120)),
      lanes: D.lanes.filter(l => keep(l.points)),
      zones: D.zones.filter(z => (z.poly ? keep(z.poly) : inBounds(b, z.x, z.y, z.r))),
      courseArea: def.courseArea || null,
      info: def.info || null,
      // named anchors / tuning values of this venue (spec 4.3): plain data, read through KOS.World.anchor() / KOS.World.tune()
      anchors: def.anchors || {}, tune: def.tune || {},
    };
    for (const k of ['land', 'piers', 'breakwaters']) for (const p of v[k]) if (!p._bb) Object.defineProperty(p, '_bb', { value: bboxOf(p), enumerable: false });
    for (const z of v.depth) Object.defineProperty(z, '_bb', { value: bboxOf(z.poly), enumerable: false });
    return v;
  }

  const LEGACY_VENUE_DEFS = [
    {
      id: 'bay', name: { da: 'Svanemøllebugten', en: 'Svanemølle Bay' },
      bounds: { x0: -620, y0: -1060, x1: 560, y1: 220 },
      spawn: { x: -150, y: -230, heading: +(35 * D2R).toFixed(4) },
      labelMin: 11,
      // named anchors / tune (spec 4.3): the bay's race/soslag course area is an anchor, NOT venue.courseArea (that would change the legacy hash and other readers)
      anchors: { courseArea: { x: -290, y: -640, r: 260 },
        playArea: { x0: -560, y0: -960, x1: 420, y1: 60 },          // sail: where items and courses may go
        freeSpawn: { x: -46, y: -64, heading: 300 },                  // sail free start off the KOS jetties (heading in degrees)
        schoolCentre: { x: -80, y: -700 } },                          // sailing school area, open water north of the mole
      tune: { minB: 65, maxB: 480, chainFallbackY0: -700, ringMin: 70, ringSpan: 220, lessonScale: 1 },
      info: { da: 'Lavt, beskyttet vand (1,6–3,5 m) mellem stranden og Svaneknoppen. Hold dig ude af badezonen!', en: 'Shallow, sheltered water (1.6–3.5 m) between the beach and Svaneknoppen. Keep out of the swim zone!' },
    },
    {
      id: 'pier', name: { da: 'Klubbens bro', en: 'The club pier' },
      bounds: { x0: -260, y0: -200, x1: 220, y1: 140 }, pad: 150,
      spawn: { x: -70, y: -70, heading: +(140 * D2R).toFixed(4) },
      labelMax: 20,
      anchors: { mooringBuoys: [{ x: -30, y: -50 }, { x: -60, y: -40 }],   // dock: the two mooring buoys (Optimist / H-boat)
        windBox: { x0: -320, y0: -340, x1: 280, y1: 260 },                  // dock: wind field box
        // dock: where each dock activity happens (faces of the jetties above; s = m along the face, bow +1 out / -1 to shore; buoy.i indexes
        // mooringBuoys; params.windRel = deg relative to the first target heading, windDeg = absolute 'from' direction)
        dockPlan: {
          'dock.opti.jetty': { params: { windRel: 0 }, stages: [{ kind: 'dock', at: { face: 'A-T', s: 4, bow: -1 } }] },
          'dock.opti.leave': { params: { windRel: 70 }, stages: [{ kind: 'leave', at: { face: 'B-L', s: 30, bow: 1 }, gate: { u: 10, v: 26 }, neighbors: [{ cls: 'opti', ds: 3.6 }, { cls: 'opti', ds: -3.6 }] }] },
          'dock.opti.buoy': { params: { windDeg: 270 }, stages: [{ kind: 'buoy', buoy: { i: 0 } }] },
          'dock.zest.jetty': { params: { windRel: 20 }, stages: [{ kind: 'dock', at: { face: 'B-L', s: 32, bow: 1 }, neighbors: [{ cls: 'zest', ds: 6.2 }, { cls: 'feva', ds: -6.4 }] }] },
          'dock.zest.box': { params: { windRel: 55 }, stages: [{ kind: 'box', at: { face: 'B-L', s: 50 }, neighbors: [{ cls: 'zest', ds: 2.6 }, { cls: 'zest', ds: -2.6 }] }] },
          'dock.zest.leave': { params: { windRel: 0 }, stages: [{ kind: 'leave', at: { face: 'B-L', s: 32, bow: 1 }, gate: { u: 8, v: 24 }, neighbors: [{ cls: 'zest', ds: 4.6 }, { cls: 'feva', ds: -4.8 }] }] },
          'dock.hboat.jetty': { params: { windRel: -15 }, stages: [{ kind: 'dock', at: { face: 'B-L', s: 44, bow: 1 }, neighbors: [{ cls: 'hboat', ds: 10.4 }] }] },
          'dock.hboat.buoy': { params: { windDeg: 30 }, stages: [{ kind: 'buoy', buoy: { i: 1 } }] },
          'dock.rib.pontoon': { params: { windDeg: 250 }, stages: [{ kind: 'dock', at: { face: 'C-L', s: 22, bow: -1 }, neighbors: [{ cls: 'rib', ds: 7.4 }, { cls: 'rib', ds: -7.4 }] }] },
          'dock.rib.reverse': { params: { windDeg: 220 }, stages: [{ kind: 'stern', at: { face: 'C-L', s: 22 }, neighbors: [{ cls: 'rib', ds: 3.4 }, { cls: 'rib', ds: -3.4 }] }] },
          'dock.rib.coach': { params: { windDeg: 290 }, stages: [{ kind: 'slip' }, { kind: 'dock', at: { face: 'A-T', s: 10, bow: 1 }, neighbors: [] }] },
        } },
      info: { da: 'Bassinet ved KØS: 1,6 m dybt, lukket af stenmoler og øbølgebryderen.', en: 'The KØS basin: 1.6 m deep, closed by rock breakwaters and the island breakwater.' },
    },
    {
      id: 'harbor', name: { da: 'Kalkbrænderiløbet', en: 'Kalkbrænderiløbet channel' },
      bounds: { x0: 120, y0: -1640, x1: 1500, y1: 560 },
      spawn: { x: 560, y: 110, heading: +(80 * D2R).toFixed(4) },
      labelMin: 12,
      info: { da: 'Sejlrenden ind til Svanemøllehavnen. Rød om bagbord, grøn om styrbord, når du sejler IND.', en: 'The channel into Svanemøllehavnen. Red to port, green to starboard when sailing IN.' },
    },
    {
      id: 'sound', name: { da: 'Øresund ved Stubben', en: 'The Øresund off Stubben' },
      bounds: { x0: 1100, y0: -3700, x1: 4400, y1: -600 },
      spawn: { x: 3750, y: -1600, heading: 0 },
      courseArea: { x: 3750, y: -2000, r: 650 },
      labelMin: 16,
      info: { da: 'Åbent vand, 5–13 m dybt. Pas på Stubbens grunde og færgeruten.', en: 'Open water, 5–13 m deep. Watch out for the Stubben shallows and the ferry route.' },
    },
  ];

  // ------------------------------------------------------------------ data variants
  // 'legacy' = the hand-traced, stylised map above.
  // 'true'   = the 1:1 georeferenced map baked by tools/bake-world.js into js/core/world-true.js (KOS.WorldData.true).
  // Chosen once at load by variantFor(): URL ?world=true|legacy, then localStorage['kos.world'] (node: env KOS_WORLD first),
  // then the host default: 'true' on the test site (hostname ends in .github.io), 'legacy' everywhere else (production,
  // file://, localhost, node). The host default is only a default: the production site stays 'legacy' until the ODbL gate in
  // tools/world-geo.json is open (spec section 4.2 and 7). KOS.World.use(variant) rebuilds the venues on the same KOS.World object.
  function urlWorld(search) {
    const m = /[?&]world=(true|legacy)(?![a-z])/.exec(search || '');
    return m ? m[1] : null;
  }
  // pure: the host default, testable in node. Only GitHub Pages hosts (the test site) get 'true' by default.
  function defaultVariantFor(host) {
    return typeof host === 'string' && /\.github\.io$/i.test(host) ? 'true' : 'legacy';
  }
  // pure: the variant for one page load. o = {env, search, stored, host, hasTrue}; hasTrue = the true data is loaded.
  function variantFor(o) {
    o = o || {};
    const ok = v => (v === 'true' || v === 'legacy' ? v : null);
    const v = ok(o.env) || ok(urlWorld(o.search)) || ok(o.stored) || defaultVariantFor(o.host);
    return v === 'true' && o.hasTrue ? 'true' : 'legacy';
  }
  const LEGACY_DATA = {
    coast: COAST, islands: [], breakwaters: BREAKWATERS, piers: PIERS, depth: DEPTH, defaultDepth: DEPTH_DEFAULT, buoys: BUOYS, lights: LIGHTS,
    lanes: LANES, zones: ZONES, landmarks: LANDMARKS, labels: LABELS, berths: BERTHS, slip: SLIP, jetties: JETTIES, venues: LEGACY_VENUE_DEFS,
    // global (not venue-bound) anchors: channel, hub.*, xmas.*, rib.*, nav.*, rowschool.*, halloween.*, sound.* (spec 4.3). Empty-but-valid until the step-1 mode commits fill it with today's values.
    anchors: {
      slipFallback: { x: -64, y: 74, heading: -40 },                      // dock: slip target when the venue has no slip (heading in degrees)
      sound: { open: { x: 3750, y: -2000 } },
      // xmas: where the 12 hub elves hide, world metres (ui/xmas.js reads them lazily, per elf spot)
      xmas: { hide: {
        jetty: [-360, 120], harbour: [510, -110], school: [-604, -54], club: [69, 90], bay: [-443, -812], pier: [-453, -425],
        rib: [330, -230], race: [4137, -1469], sea: [1010, -1558], shed: [450, 30], rules: [300, -727], rescue: [-545, -560],
      } },
      // rib: the coach-boat missions (modes/rib.js). Positions are world metres; park.h is a heading in degrees.
      rib: {
        park: { x: 52.6, y: -30.2, h: -15, len: 7.2, wid: 3.4 },            // the RIB pontoon box (west side of pontoon C)
        home: { x: -84, y: -8, r: 13 },                                     // the Opti jetty home spot
        slow: [[-118, 12], [-92, -66], [-10, -84], [90, -74], [118, -40], [60, 0], [-40, 60], [-98, 62]], // slow zone round the jetties
        box: { x0: -300, y0: -300, x1: 300, y1: 300 },                      // wind field box
        jettyRoot: { x: -31, y: 45 },                                       // berths(): root of the Opti jetty
        route: [{ x: -78, y: -72 }, { x: -100, y: -135 }, { x: 22, y: -64 }, { x: 140, y: -90 }, { x: 180, y: -175 }, { x: -60, y: -40 }], // bot waypoints round the shore
        rings: { s1: { x: 15, y: -52 }, s3: { x: -88, y: -92 }, s5: { x: -175, y: -330 }, s2: { x: -265, y: -250 }, s6: { x: -30, y: -68 } }, // learn-to-drive rings
        spots: {
          tow: [[-220, -300], [-262, -342], [-305, -305], [-250, -392], [-322, -372], [-200, -362]],
          rescue: [{ x: -230, y: -290 }, { x: -140, y: -470 }, { x: -320, y: -520 }],
          gear: [{ t: 0, x: -470, y: -215 }, { t: 18, x: -455, y: -70 }, { t: 36, x: -490, y: -295 }, { t: 54, x: -400, y: -150 }],
          storm: [[-170, -170], [-250, -215], [-130, -250], [-290, -150], [-200, -300], [-90, -200]],
        },
        rescueTarget: { x: -60, y: -120, r: 10 },                           // where a righted dinghy sails off to
        coach: { start: { x: -225, y: -470 }, line: 105 },                  // coach-boat line: start mark and its length upwind (m)
      },
      // nav: the navigation lessons (modes/nav.js)
      nav: {
        channel: { y0: 60, ux: 0.36, uy: -1 },                              // Kalkbrænderiløbet axis: origin at chanX(y0), outward unit vector (before normalising)
        marinaGate: { g: { x: 521, y: 84 }, r: { x: 526, y: 132 } },        // the marina entrance green / red marks
        channelSpawn: { x: 440, y: 115, heading: 90 },                      // heading in degrees
        night: { gates: [275, 185, 95] },                                   // night mission: gate positions along the channel axis (m)
        swim: {
          spawn: { x: -398, y: -505, heading: -8 },
          gateY: [-610, -720, -830], gateX: [-452, -180], gateAimX: -428,
          finish: { a: { x: -447, y: -930 }, b: { x: -385, y: -930 }, aim: { x: -425, y: -930 } },
          ringX: -441, ringY0: -560,
          swimBox: { x: -535, y: -980, w: 72, h: 500 },
          sups: [{ x: -500, y: -700 }, { x: -480, y: -860 }], flamingo: { x: -470, y: -560 },
        },
        sound: {
          cardinal: { spawn: { x: 3480, y: -1440, heading: -10 }, finish: { x: 3920, y: -1990 },
            marks: [{ k: 'W', x: 3480, y: -1560 }, { k: 'N', x: 3590, y: -1660 }, { k: 'E', x: 3700, y: -1790 }, { k: 'S', x: 3830, y: -1900 }] },
          compass: { spawn: { x: 3500, y: -1500, heading: 0 }, legs: [[0, 130], [70, 120], [330, 110], [150, 120]] }, // legs: [course deg, length m]
          depth: { spawn: { x: 3450, y: -1420, heading: 10 },
            route: [{ x: 3450, y: -1420 }, { x: 3470, y: -1565 }, { x: 3595, y: -1655 }, { x: 3560, y: -1785 }, { x: 3690, y: -1905 }],
            blobBox: { x: 3320, y: -2010, w: 520, h: 650 }, sandBox: { x: 3360, y: -1960, w: 440, h: 560 } },
          ferryFallback: { a: { x: 2000, y: -2150 }, b: { x: 3000, y: -2350 } }, // used only when a venue has no ferry lane
          ferrySlots: [[-420, 1], [700, 1], [1020, -1], [-160, -1]],        // [position along the lane (m), direction]
        },
      },                               // rowschool: open-water scenario origin (Øresund)
      rowschool: {
        harb: { x: 480, y: -1050 },                                         // harbour-channel scenario origin
        sh2: { x: 2600, y: -2270 },                                         // ferry-draught scenario origin
        kalkY: [-1000, -800],                                               // harbour-channel scenarios (sh1, ex2): y of the conflict point on the 'kalk' lane
        kalkC: [{ x: 4, y: 0 }, { x: -8, y: 0 }],                           // their conflict point in the lane frame
        traffic: { ex1: [{ x: 62, y: -48 }, { x: -46, y: -50 }], ex2: [{ x: -95, y: -40 }], ex3: [{ x: 60, y: 70 }, { x: -80, y: 75 }] }, // fixed traffic boats (world metres)
      },
      // hub: the home-screen map (ui/hub.js). World metres unless noted; read lazily when the map is built.
      hub: {
        areaOff: { club: [125, -32], pier: [-130, -60], rib: [70, -150], school: [0, -90], bay: [0, 0], rules: [0, 0], nav: [0, 0], race: [-90, 80] }, // pin offset from its poi, MAP PX
        focus: { x: 0, y: -350, r0: 320 },                                  // fisheye focus (m) and its inner radius
        fitRect: { x0: -1100, y0: -3600, x1: 5000, y1: 700 },               // world rectangle the map shows
        roads: [[[740, 600], [790, -120], [900, -290], [1240, -280]], [[-800, 900], [-700, -300], [-720, -1800]], [[1560, -1180], [1640, -760], [2350, -500], [3600, -1080]]], // Nordhavn vector roads
        events: { halloween: { x: -25, y: -355, off: [0, 0] }, xmas: { x: 60, y: 60, off: [-105, -485] } }, // promo pins (off in map px)
        boats: {
          opti: { cx: -320, cy: -170, rx: 150, ry: 95, n: 14, rot: -10 },   // Optimist loop (ellipse)
          sail1: [[-300, -900], [-120, -760], [-40, -560], [-180, -480], [-340, -560], [-380, -760]],
          rib: [[64, -48], [120, -78], [200, -108], [230, -200], [180, -320], [330, -330], [390, -240], [300, -170], [215, -125], [140, -95], [90, -68]],
          // harbour loop: [x, y], or { cy, dx } = a point beside the channel axis: x = chanX(cy) + dx, y = cy
          harbour: [[470, 110], [560, 60], { cy: -400, dx: -25 }, { cy: -1100, dx: -25 }, [1300, -1900], [1600, -3000], [1250, -2600], [900, -1700], { cy: -700, dx: 25 }, { cy: -100, dx: 25 }, [500, 120]],
          race: [[3750, -1580], [3600, -2000], [3750, -2420], [3900, -2000]],
          sound: [[2200, -2000], [2800, -2300], [3200, -3000], [2900, -3400], [2200, -3200], [1900, -2500]],
          ship: [[4600, -500], [4300, -2000], [4100, -4300], [4400, -4300], [4650, -2000], [4800, -500]],
        },
        gulls: [[[-500, -300], [200, -700], [900, -400], [400, 0]], [[0, -1100], [700, -1300], [1100, -900], [300, -800]], [[2500, -1200], [3300, -1600], [3000, -2400], [2300, -1900]], [[-300, -600], [-100, -100], [-500, 50], [-650, -500]]],
        deco: [ // halloween decorations: [kind, x, y, width in map px]
          ['pumpkin', 70, 48, 40], ['pumpkin', 30, 72, 30], ['pumpkin', 4, -44, 34], ['pumpkin', 50, -54, 30], ['pumpkin', -22, -6, 28],
          ['pumpkin', 300, 268, 34], ['pumpkin', -282, -434, 34], ['pumpkin', 332, 300, 26], ['pumpkin', 905, -330, 30],
          ['ghost', -80, -570, 56], ['ghost', 175, -330, 46],
          ['bat', 130, -130, 70], ['bat', 185, -185, 46], ['bat', -240, -430, 50], ['bat', 560, -900, 64], ['bat', 630, -860, 42], ['bat', -470, -900, 56],
        ],
        xdeco: [ // christmas decorations: [kind, x, y, width in map px(, present colour)]
          ['fir', -44, 104, 30], ['fir', 34, 124, 24], ['fir', 66, 200, 28], ['fir', 420, -25, 34], ['fir', 460, 20, 26], ['fir', 390, 35, 22],
          ['fir', -380, 260, 30], ['fir', -230, 320, 24], ['fir', -590, -820, 30], ['fir', -600, -640, 26], ['fir', -610, -470, 32],
          ['fir', 1000, 120, 28], ['fir', 1150, -60, 24], ['fir', 1350, -650, 30], ['fir', 1322, -820, 26],
          ['snowman', 313, 93, 30], ['snowman', -470, 160, 26],
          ['present', -14, 103, 15, 'red'], ['present', 24, 100, 13, 'gold'], ['present', 12, 108, 14, 'green'],
        ],
        xtree: [4, 93, 90],                                                 // the big tree: world point + width in map px
        xlights: [{ from: [-30, 44], hdg: -40, len: 40 }, { from: [8, 10], hdg: -25, len: 60 }], // fairy lights along the two jetties
      },
    },
    poi: {
      club: { x: 60, y: 60 }, pier: { x: 10, y: -30 }, rib: { x: 56, y: -40 }, school: { x: -300, y: -150 },
      bay: { x: -290, y: -640 }, rules: { x: 200, y: -560 }, nav: { x: chanX(-700), y: -700 }, race: { x: 3750, y: -2000 },
      mole: { x: -288, y: -424 }, marina: { x: 310, y: 290 }, ferry: { x: 790, y: -240 }, stubben: { x: 2350, y: -1500 },
    },
  };
  // the baked file stores plain arrays; give polygons their id/kind/name tags and rebuild the same shape as LEGACY_DATA
  function fromBaked(T) {
    const tagged = (list) => list.map(o => tag(o.poly.slice(), { id: o.id, kind: o.kind, name: o.name, style: o.style }));
    const coast = tag(T.coast.map(p => p.slice()), { id: 'coast', kind: 'coast' });
    const islands = (T.islands || []).map((r, i) => tag(r.map(p => p.slice()), { id: 'islet' + (i + 1), kind: 'islet' }));
    const jetties = T.jetties;
    const piers = tagged(T.piers);
    return {
      coast, islands, breakwaters: tagged(T.breakwaters), piers, depth: T.depth, defaultDepth: T.defaultDepth, buoys: T.buoys, lights: T.lights,
      lanes: T.lanes, zones: T.zones, landmarks: T.landmarks.map(l => (l.polyOf ? Object.assign({}, l, { poly: (piers.find(p => p.id === l.polyOf) || {}).poly || null }) : l)),
      labels: T.labels, berths: T.berths, slip: T.slip, jetties, venues: T.venues, poi: T.poi, anchors: T.anchors || {},
    };
  }
  function deepFreeze(o) {
    if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const k of Object.keys(o)) deepFreeze(o[k]); }
    return o;
  }
  function buildSet(variant) {
    const T = KOS.WorldData && KOS.WorldData.true;
    const D = variant === 'true' && T ? fromBaked(T) : LEGACY_DATA;
    const vs = {};
    for (const def of D.venues) vs[def.id] = makeVenue(def, D);
    // anchors are read-only data: freeze so a mode that mutates one in place fails loudly instead of corrupting the map
    deepFreeze(D.anchors); for (const id of Object.keys(vs)) { deepFreeze(vs[id].anchors); deepFreeze(vs[id].tune); }
    return { D, venues: vs };
  }
  function pickVariant() {
    let env = null, search = '', host = '', stored = null;
    try {
      if (typeof process !== 'undefined' && process.env && process.env.KOS_WORLD) env = process.env.KOS_WORLD;
      if (root.location) { search = root.location.search || ''; host = root.location.hostname || ''; }
      if (root.localStorage) stored = root.localStorage.getItem('kos.world');
    } catch (e) { /* storage blocked: default */ }
    return variantFor({ env, search, stored, host, hasTrue: !!(KOS.WorldData && KOS.WorldData.true) });
  }
  let variant = pickVariant();
  let cur = buildSet(variant);
  let venues = cur.venues;

  // ------------------------------------------------------------------ helpers
  function getV(v) { return typeof v === 'string' ? venues[v] : v; }
  function inBB(bb, x, y, r) { return x >= bb.x0 - r && x <= bb.x1 + r && y >= bb.y0 - r && y <= bb.y1 + r; }

  function isLand(v, x, y) {
    v = getV(v); if (!v) return false;
    for (const p of v.land) if (inBB(p._bb || bboxOf(p), x, y, 0) && pointInPoly(x, y, p)) return true;
    return false;
  }
  function isSolid(v, x, y) {
    v = getV(v); if (!v) return false;
    if (isLand(v, x, y)) return true;
    for (const k of ['breakwaters', 'piers']) for (const p of v[k]) if (inBB(p._bb || bboxOf(p), x, y, 0) && pointInPoly(x, y, p)) return true;
    return false;
  }
  // depth lookups are hot (physics, AI and rendering ask every step for every boat): memoise per venue on a 0.25 m grid
  function depthAt(v, x, y) {
    v = getV(v); if (!v) return DEPTH_DEFAULT;
    const kx = Math.round(x * 4), ky = Math.round(y * 4);
    if (kx > -2e6 && kx < 2e6 && ky > -2e6 && ky < 2e6) {
      let c = v._dcache;
      if (!c || c.size > 250000) { c = new Map(); Object.defineProperty(v, '_dcache', { value: c, enumerable: false, writable: true, configurable: true }); }
      const key = kx * 4000003 + ky;
      let d = c.get(key);
      if (d === undefined) { d = depthRaw(v, kx / 4, ky / 4); c.set(key, d); }
      return d;
    }
    return depthRaw(v, x, y);
  }
  function depthRaw(v, x, y) {
    if (isLand(v, x, y)) return 0;
    let d = v.defaultDepth;
    for (const z of v.depth) if (inBB(z._bb || bboxOf(z.poly), x, y, 0) && pointInPoly(x, y, z.poly)) d = z.d;
    return d;
  }
  // smooth depth (bilinear blend of samples) for nicer shading / gentle grounding
  function depthSmooth(v, x, y, s) {
    s = s || 12;
    return (depthAt(v, x - s, y - s) + depthAt(v, x + s, y - s) + depthAt(v, x - s, y + s) + depthAt(v, x + s, y + s) + 2 * depthAt(v, x, y)) / 6;
  }
  // Built once per polygon, lazily, for polygons with more than EG_MIN vertices: the polygon's padded bbox is cut into EG_CELL m cells and
  // every cell lists (ascending) the edges i (from vertex i-1 to vertex i, as pointInPoly / polyNearest walk them) that may pass through it.
  // The lists are a conservative superset (padded by EG_PAD, far above float error), so the lookups below test the exact same edges with the
  // exact same arithmetic as the brute-force loops: results are bit-identical (tools/test-world.js compares them at random points).
  const EG_MIN = 24, EG_CELL = 32, EG_PAD = 0.01;
  let egOn = true;
  function edgeGrid(p) {
    if (p._eg !== undefined) return p._eg;
    let g = null;
    if (p.length > EG_MIN) {
      const bb = p._bb || bboxOf(p), cs = EG_CELL;
      const x0 = bb.x0 - 1, y0 = bb.y0 - 1;
      const cols = Math.floor((bb.x1 + 1 - x0) / cs) + 1, rows = Math.floor((bb.y1 + 1 - y0) / cs) + 1;
      const lists = new Array(cols * rows);
      const half = cs * Math.SQRT1_2 + EG_PAD; // a point of the edge inside a cell is at most the half diagonal from the cell centre
      for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
        const ax = p[j][0], ay = p[j][1], bx = p[i][0], by = p[i][1], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
        const c0 = Math.max(0, Math.floor((Math.min(ax, bx) - EG_PAD - x0) / cs)), c1 = Math.min(cols - 1, Math.floor((Math.max(ax, bx) + EG_PAD - x0) / cs));
        const r0 = Math.max(0, Math.floor((Math.min(ay, by) - EG_PAD - y0) / cs)), r1 = Math.min(rows - 1, Math.floor((Math.max(ay, by) + EG_PAD - y0) / cs));
        for (let rr = r0; rr <= r1; rr++) for (let cc = c0; cc <= c1; cc++) {
          const cx = x0 + (cc + 0.5) * cs, cy = y0 + (rr + 0.5) * cs;
          let t = L > 0 ? ((cx - ax) * dx + (cy - ay) * dy) / L : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          if (Math.hypot(ax + dx * t - cx, ay + dy * t - cy) > half) continue;
          const k = rr * cols + cc;
          (lists[k] || (lists[k] = [])).push(i);
        }
      }
      g = { x0, y0, cols, rows, lists, seen: new Uint32Array(p.length), stamp: 0 };
    }
    Object.defineProperty(p, '_eg', { value: g, enumerable: false, writable: true, configurable: true });
    return g;
  }
  function egStamp(g) { if (++g.stamp === 0xffffffff) { g.seen.fill(0); g.stamp = 1; } return g.stamp; }
  // pointInPoly through the grid: the ray test counts the edges crossing the row of (x, y) to the right of x, so only that row of cells,
  // from the column of x on, can hold them. Same test, same edges (each once): the same parity.
  function egInside(p, g, x, y) {
    const row = Math.floor((y - g.y0) / EG_CELL);
    if (!(row >= 0 && row < g.rows)) return false;
    let col = Math.floor((x - g.x0) / EG_CELL);
    if (col < 0) col = 0;
    const st = egStamp(g), seen = g.seen, n = p.length;
    let inside = false;
    for (let k = row * g.cols + col, end = (row + 1) * g.cols; k < end; k++) {
      const L = g.lists[k];
      if (!L) continue;
      for (let m = 0; m < L.length; m++) {
        const i = L[m];
        if (seen[i] === st) continue;
        seen[i] = st;
        const j = i === 0 ? n - 1 : i - 1;
        const xi = p[i][0], yi = p[i][1], xj = p[j][0], yj = p[j][1];
        if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
      }
    }
    return inside;
  }
  // polyNearest without the result object: writes NQ.x / NQ.y / NQ.d
  const NQ = { x: 0, y: 0, d: Infinity };
  function polyNearestQ(x, y, poly) {
    let bx = 0, by = 0, bd = Infinity;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const ax = poly[j][0], ay = poly[j][1], dx = poly[i][0] - ax, dy = poly[i][1] - ay, L = dx * dx + dy * dy;
      let t = L > 0 ? ((x - ax) * dx + (y - ay) * dy) / L : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const qx = ax + dx * t, qy = ay + dy * t, d = (qx - x) * (qx - x) + (qy - y) * (qy - y);
      if (d < bd) { bd = d; bx = qx; by = qy; }
    }
    NQ.x = bx; NQ.y = by; NQ.d = Math.sqrt(bd);
  }
  // the nearest edge point among the edges in the cells within r (+pad) of (x, y): when it is nearer than r it is the polygon's nearest point
  // (every edge nearer than r is listed there, ties included, and ties go to the lowest edge index as in polyNearest). Returns that test.
  function egNearest(p, g, x, y, r) {
    const cs = EG_CELL;
    const c0 = Math.max(0, Math.floor((x - r - EG_PAD - g.x0) / cs)), c1 = Math.min(g.cols - 1, Math.floor((x + r + EG_PAD - g.x0) / cs));
    const r0 = Math.max(0, Math.floor((y - r - EG_PAD - g.y0) / cs)), r1 = Math.min(g.rows - 1, Math.floor((y + r + EG_PAD - g.y0) / cs));
    if (!(c0 <= c1 && r0 <= r1)) return false;
    const st = egStamp(g), seen = g.seen, n = p.length;
    let bx = 0, by = 0, bd = Infinity, bi = n;
    for (let rr = r0; rr <= r1; rr++) for (let cc = c0; cc <= c1; cc++) {
      const L = g.lists[rr * g.cols + cc];
      if (!L) continue;
      for (let m = 0; m < L.length; m++) {
        const i = L[m];
        if (seen[i] === st) continue;
        seen[i] = st;
        const j = i === 0 ? n - 1 : i - 1;
        const ax = p[j][0], ay = p[j][1], dx = p[i][0] - ax, dy = p[i][1] - ay, Ls = dx * dx + dy * dy;
        let t = Ls > 0 ? ((x - ax) * dx + (y - ay) * dy) / Ls : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const qx = ax + dx * t, qy = ay + dy * t, d = (qx - x) * (qx - x) + (qy - y) * (qy - y);
        if (d < bd || (d === bd && i < bi)) { bd = d; bx = qx; by = qy; bi = i; }
      }
    }
    const dd = Math.sqrt(bd);
    if (!(dd < r)) return false;
    NQ.x = bx; NQ.y = by; NQ.d = dd;
    return true;
  }
  function nearestIn(list, x, y, r, type, best) {
    for (let k = 0; k < list.length; k++) {
      const p = list[k];
      if (!inBB(p._bb || bboxOf(p), x, y, r)) continue;
      const g = egOn ? edgeGrid(p) : null;
      let inside;
      if (g) {
        inside = egInside(p, g, x, y);
        if (!egNearest(p, g, x, y, r)) {
          if (!inside) continue; // no edge nearer than r, and outside: polyNearest's d >= r
          polyNearestQ(x, y, p); // inside, far from the shore: the true nearest edge may lie anywhere
        }
      } else {
        inside = pointInPoly(x, y, p);
        polyNearestQ(x, y, p);
        if (!inside && NQ.d >= r) continue;
      }
      const qx = NQ.x, qy = NQ.y, qd = NQ.d;
      const pen = inside ? r + qd : r - qd;
      if (!best || pen > best.pen) {
        let nx = x - qx, ny = y - qy;
        const l = Math.hypot(nx, ny) || 1;
        nx /= l; ny /= l;
        if (inside) { nx = -nx; ny = -ny; }
        best = { type, nx, ny, pen, d: inside ? -qd : qd, px: qx, py: qy, id: p.id || null, kind: p.kind || type };
      }
    }
    return best;
  }
  // hit(v, x, y, r[, draft[, {buoys}]]) → null or {type: 'land'|'breakwater'|'pier'|'buoy'|'shallow', nx, ny (push-out normal), depth, pen, d}
  function hit(v, x, y, r, draft, opts) {
    v = getV(v); if (!v) return null;
    r = r || 1;
    let best = null;
    best = nearestIn(v.land, x, y, r, 'land', best);
    best = nearestIn(v.breakwaters, x, y, r, 'breakwater', best);
    best = nearestIn(v.piers, x, y, r, 'pier', best);
    // buoys are NOT solid here (KOS.Physics.collide handles marks); pass opts.buoys = true to include them
    if (!best && opts && opts.buoys) {
      for (const bu of v.buoys) {
        const dx = x - bu.x, dy = y - bu.y, d = Math.hypot(dx, dy), rr = r + 0.8;
        if (d < rr) { best = { type: 'buoy', nx: dx / (d || 1), ny: dy / (d || 1), pen: rr - d, d, id: bu.id, kind: bu.kind }; break; }
      }
    }
    const depth = depthAt(v, x, y);
    if (best) { best.depth = depth; return best; }
    if (draft && depth < draft) {
      // normal = towards deeper water (sampled gradient)
      const s = 6;
      let gx = depthAt(v, x + s, y) - depthAt(v, x - s, y), gy = depthAt(v, x, y + s) - depthAt(v, x, y - s);
      if (!gx && !gy) { const q = nearestShore(v, x, y); gx = x - q.x; gy = y - q.y; }
      const l = Math.hypot(gx, gy) || 1;
      return { type: 'shallow', nx: gx / l, ny: gy / l, depth, pen: draft - depth, d: 0 };
    }
    return null;
  }
  function nearestShore(v, x, y) {
    v = getV(v);
    let best = { x, y, d: Infinity };
    for (const p of v.land) { const q = polyNearest(x, y, p); if (q.d < best.d) best = q; }
    return best;
  }
  function inZone(v, x, y, kind) {
    v = getV(v);
    for (const z of v.zones) {
      if (kind && z.kind !== kind) continue;
      if (z.poly ? pointInPoly(x, y, z.poly) : Math.hypot(x - z.x, y - z.y) < z.r) return z;
    }
    return null;
  }
  // is a straight path clear of land/breakwaters/piers (sampled)?
  function clearPath(v, a, b, step) {
    v = getV(v); step = step || 5;
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
    for (let i = 0; i <= n; i++) { const t = i / n; if (isSolid(v, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)) return false; }
    return true;
  }

  // ------------------------------------------------------------------ named anchors and tune values (true-scale spec 4.3)
  // anchor(scope, name[, fallback])  scope = venue id or venue object (that venue's anchors) or 'global' / null (W.anchors).
  // name may be dotted ('mooringBuoys', 'swim.spawn'). A missing anchor THROWS, unless a fallback is passed: then the fallback is
  // returned and the miss is recorded in W.misses ({kind, scope, name, variant}) so tests (the 'world' suite sweep) see every
  // silent fallback. Modes must call this when an activity starts, never at module load (use() swaps the data in place).
  const misses = [];
  function dig(table, name) {
    let o = table;
    for (const k of String(name).split('.')) { if (o == null || typeof o !== 'object' || !Object.prototype.hasOwnProperty.call(o, k)) return undefined; o = o[k]; }
    return o;
  }
  function tableOf(scope, kind) {
    if (scope == null || scope === 'global') return W.anchors; // (a global tune value lives in the same table)
    const v = getV(scope);
    return v ? v[kind === 'tune' ? 'tune' : 'anchors'] : undefined;
  }
  function lookupNamed(kind, scope, name, fallback) {
    const t = tableOf(scope, kind), val = t === undefined ? undefined : dig(t, name);
    if (val !== undefined) return val;
    const sc = scope == null ? 'global' : (typeof scope === 'string' ? scope : scope.id);
    if (arguments.length >= 4 && fallback !== undefined) { misses.push({ kind, scope: sc, name, variant: W.variant }); return fallback; }
    throw new Error('KOS.World.' + kind + ': missing ' + kind + ' "' + sc + '.' + name + '" on the ' + W.variant + ' world');
  }
  function anchor(scope, name, fallback) { return arguments.length >= 3 ? lookupNamed('anchor', scope, name, fallback) : lookupNamed('anchor', scope, name); }
  function tune(scope, name, fallback) { return arguments.length >= 3 ? lookupNamed('tune', scope, name, fallback) : lookupNamed('tune', scope, name); }
  function hasAnchor(scope, name) { const t = tableOf(scope, 'anchor'); return t !== undefined && dig(t, name) !== undefined; }

  const W = (KOS.World = {
    variant,
    variantFor, defaultVariantFor, // pure rules (tests: the pick order and the host default)
    venues,
    ids: Object.keys(venues),
    get(id) { return W.venues[id] || null; },
    isLand, isSolid, depthAt, depthSmooth, hit, nearestShore, inZone, clearPath,
    // the whole shared world (for the hub map and previews)
    global: null, poi: null, geo: null,
    anchor, tune, hasAnchor, anchors: null, misses,
    chanX, // legacy channel axis (the true variant gets a channel anchor in a later step)
    util: { pointInPoly, polyNearest, bboxOf, strip, rectFrom, rectAt, ellipse },
    // tests: hit() through the edge grid (default) or the brute-force loops (false), to prove they agree
    _edgeGrid(on) { if (arguments.length) egOn = !!on; return egOn; },
    // rebuild the venues for another variant on this same object (tools/tests; browsers reload instead)
    use(next) {
      variant = next === 'true' && KOS.WorldData && KOS.WorldData.true ? 'true' : 'legacy';
      cur = buildSet(variant); venues = cur.venues;
      const D = cur.D;
      W.variant = variant; W.venues = venues; W.ids = Object.keys(venues);
      W.global = { coast: D.coast, islands: D.islands, breakwaters: D.breakwaters, piers: D.piers, depth: D.depth, defaultDepth: D.defaultDepth, buoys: D.buoys, lights: D.lights, lanes: D.lanes, zones: D.zones, landmarks: D.landmarks, labels: D.labels, berths: D.berths, slip: D.slip, jetties: D.jetties };
      // points of interest in world meters (used by the hub map pins and by modes for camera intros)
      W.poi = D.poi;
      W.anchors = D.anchors; misses.length = 0;
      W.geo = variant === 'true' && KOS.Geo ? KOS.Geo.make(KOS.WorldData.true.meta.geo.origin) : null;
      return W;
    },
  });
  W.use(variant);
})(typeof window !== 'undefined' ? window : globalThis);
