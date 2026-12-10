// KØS SEJL 3D - club.js (C1: the KØS club area on Svaneknoppen, built procedurally and true to the real place)
// Geometry and positions come from the true map (KOS.World landmarks = OSM footprints, jetties, slip, breakwaters); the looks are hand-made
// procedural canvas textures and merged / instanced geometry. Nothing here reads, copies or traces a photograph.
//   createClub(ctx) -> { info, placements, setPreset(cur), update(camPos), dispose is handled by scenery (everything is `own`ed) }
// Frames: club frame (u, v) = along / across the clubhouse (rot degrees), v < 0 is the front (north, towards the slip and the water);
// game (x, y) -> three (X = x, Z = y); a Buf with `.m` set takes its coordinates in a local frame (x, y up, z) placed in the world.
import * as THREE from './vendor/three.module.min.js';
import { createStatics, GROUND_Y as SG } from './boats/static.js';

const UP = [0, 1, 0], DOWN = [0, -1, 0];
const GY = 0.1; // ground level in a frame whose y = 0 is BASE (land top - 0.1 m)
const mul = (a) => function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };

// ---------------------------------------------------------------- procedural textures (browser only: null without a document)
function canvasTex(w, h, draw, repeat) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  return t;
}
const clampTex = t => { if (t) t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; return t; };
const rgb = (r, g, b, a) => 'rgba(' + (r | 0) + ',' + (g | 0) + ',' + (b | 0) + ',' + (a === undefined ? 1 : a) + ')';

/** Black horizontal timber, one tile = 1.2 m (8 boards): dark gaps with a lit top edge, grain, knots, staggered butt joints, weathering. */
export function boardsTexture() {
  return canvasTex(256, 256, (g, w, h) => {
    const R = mul(21), n = 8, bh = h / n;
    for (let i = 0; i < n; i++) {
      const v = 34 + R() * 16, y0 = i * bh;
      g.fillStyle = rgb(v, v + 1, v + 4); g.fillRect(0, y0, w, bh);
      for (let k = 0; k < 14; k++) { const y = y0 + 3 + R() * (bh - 6); g.strokeStyle = rgb(R() > 0.5 ? 95 : 10, 95, 100, 0.07 + R() * 0.1); g.lineWidth = 1 + R(); g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + (R() - 0.5) * 3, w * 0.7, y + (R() - 0.5) * 3, w, y + (R() - 0.5) * 2); g.stroke(); }
      if (R() > 0.55) { const kx = R() * w, ky = y0 + bh * (0.3 + R() * 0.4); g.fillStyle = rgb(14, 14, 16, 0.7); g.beginPath(); g.ellipse(kx, ky, 3 + R() * 3, 1.6 + R(), 0, 0, 6.3); g.fill(); }
      const jx = R() * w; g.fillStyle = rgb(0, 0, 0, 0.55); g.fillRect(jx, y0, 1.5, bh);
      g.fillStyle = rgb(0, 0, 0, 0.95); g.fillRect(0, y0 + bh - 5, w, 5);
      g.fillStyle = rgb(150, 156, 164, 0.42); g.fillRect(0, y0, w, 2.5);
    }
    for (let k = 0; k < 160; k++) { g.fillStyle = rgb(110, 115, 120, 0.04 + R() * 0.05); g.fillRect(R() * w, R() * h, 6 + R() * 26, 1); }
  });
}
/** Board-and-batten black cladding for the gear sheds: vertical boards of 0.3 m with a slightly lighter batten over each joint. tile 1.2 m. */
export function battenTexture() {
  return canvasTex(256, 256, (g, w, h) => {
    const R = mul(33), n = 4, bw = w / n;
    for (let i = 0; i < n; i++) {
      const v = 36 + R() * 12, x0 = i * bw;
      g.fillStyle = rgb(v, v + 1, v + 3); g.fillRect(x0, 0, bw, h);
      for (let k = 0; k < 10; k++) { const x = x0 + 6 + R() * (bw - 12); g.strokeStyle = rgb(100, 104, 108, 0.06 + R() * 0.08); g.beginPath(); g.moveTo(x, 0); g.lineTo(x + (R() - 0.5) * 3, h); g.stroke(); }
      g.fillStyle = rgb(0, 0, 0, 0.8); g.fillRect(x0 - 3, 0, 6, h);
      g.fillStyle = rgb(62, 64, 68); g.fillRect(x0 - 2, 0, 4, h); g.fillStyle = rgb(110, 114, 120, 0.3); g.fillRect(x0 - 2, 0, 1, h);
    }
    for (let k = 0; k < 120; k++) { g.fillStyle = rgb(0, 0, 0, 0.05 + R() * 0.07); g.fillRect(R() * w, R() * h * 0.7, 1, 10 + R() * 40); }
  });
}
/** Dark standing-seam roof, tile 2 m (four seams). */
export function seamRoofTexture() {
  return canvasTex(128, 128, (g, w, h) => {
    const R = mul(5);
    g.fillStyle = rgb(52, 55, 59); g.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) { const x = i * w / 4; g.fillStyle = rgb(26, 28, 31); g.fillRect(x, 0, 3, h); g.fillStyle = rgb(96, 100, 106, 0.6); g.fillRect(x + 3, 0, 1, h); }
    for (let k = 0; k < 90; k++) { g.fillStyle = rgb(R() > 0.5 ? 90 : 20, 92, 96, 0.06 + R() * 0.07); g.fillRect(R() * w, R() * h, 1 + R() * 3, 3 + R() * 18); }
  });
}
/** Clay tile roof for the house gables, tile 2 m; the vertex colour tints it (red tile .. grey slate). */
export function tileRoofTexture() {
  return canvasTex(128, 128, (g, w, h) => {
    const R = mul(9);
    g.fillStyle = rgb(200, 200, 200); g.fillRect(0, 0, w, h);
    for (let r = 0; r < 14; r++) for (let c = 0; c < 8; c++) {
      const x = c * 16 + (r % 2) * 8, y = r * (h / 14), k = 168 + R() * 70;
      g.fillStyle = rgb(k, k, k); g.fillRect(x + 1, y + 1, 14, h / 14 - 1);
      g.fillStyle = rgb(0, 0, 0, 0.35); g.fillRect(x, y + h / 14 - 2, 16, 2);
    }
  });
}
/** Window glass, one pane (stretched over a pane): sky reflection that darkens downwards, a bright streak, a pale room with ceiling lights near the top. */
export function glassPaneTexture() {
  return canvasTex(128, 128, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#b4c9d8'); gr.addColorStop(0.35, '#6f8799'); gr.addColorStop(0.75, '#34434f'); gr.addColorStop(1, '#222b34');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = rgb(235, 240, 245, 0.55); for (let i = 0; i < 3; i++) g.fillRect(14 + i * 38, 10, 20, 3); // ceiling light fixtures seen through the glass
    g.fillStyle = rgb(20, 26, 32, 0.45); g.fillRect(0, h * 0.62, w, h * 0.38);
    g.fillStyle = rgb(255, 255, 255, 0.2); g.beginPath(); g.moveTo(8, 0); g.lineTo(46, 0); g.lineTo(18, h); g.lineTo(0, h); g.closePath(); g.fill();
    g.fillStyle = rgb(255, 255, 255, 0.1); g.beginPath(); g.moveTo(70, 0); g.lineTo(82, 0); g.lineTo(54, h); g.lineTo(42, h); g.closePath(); g.fill();
  });
}
/** Wooden fence boards, tile 1 m x 1 m: vertical weathered boards. */
export function fenceTexture() {
  return canvasTex(64, 64, (g, w, h) => {
    const R = mul(13), n = 8, bw = w / n;
    for (let i = 0; i < n; i++) {
      const k = 96 + R() * 40;
      g.fillStyle = rgb(k, k - 14, k - 32); g.fillRect(i * bw, 0, bw, h);
      g.fillStyle = rgb(24, 16, 10, 0.85); g.fillRect(i * bw, 0, 2, h);
      for (let j = 0; j < 4; j++) { g.strokeStyle = rgb(40, 30, 20, 0.2); g.beginPath(); g.moveTo(i * bw + R() * bw, 0); g.lineTo(i * bw + R() * bw, h); g.stroke(); }
    }
  });
}
/** Notice-board poster: white sheet with a tinted header band, text-like lines and a thin dark frame. */
export function posterTexture() {
  return canvasTex(64, 96, (g, w, h) => {
    const R = mul(23);
    g.fillStyle = rgb(236, 234, 226); g.fillRect(0, 0, w, h);
    g.fillStyle = rgb(42, 98, 168); g.fillRect(0, 0, w, 20);
    g.fillStyle = rgb(255, 255, 255, 0.9); g.fillRect(6, 7, 34, 5);
    for (let i = 0; i < 9; i++) { g.fillStyle = rgb(60, 62, 70, 0.75); g.fillRect(6, 28 + i * 7, 20 + R() * 34, 2.2); }
    g.fillStyle = rgb(200, 60, 50, 0.85); g.fillRect(40, 80, 18, 10);
    g.strokeStyle = rgb(30, 30, 34); g.lineWidth = 3; g.strokeRect(1, 1, w - 2, h - 2);
  });
}
/** Gravel, tile 6 m (256 px, 2 cm grains): warm grey crushed stone with low contrast, a few tyre-track and damp patches; the vertex colour warms or pales it. */
export function gravelTexture() {
  return canvasTex(256, 256, (g, w, h) => {
    const R = mul(77);
    g.fillStyle = rgb(146, 134, 118); g.fillRect(0, 0, w, h);
    for (let i = 0; i < 16000; i++) { const v = 108 + R() * 62, wr = R() * 14; g.fillStyle = rgb(v + wr, v + wr * 0.45, v - wr * 0.6, 0.8); g.fillRect(Math.floor(R() * w), Math.floor(R() * h), 1 + (R() > 0.85 ? 1 : 0), 1); }
    for (let i = 0; i < 40; i++) { g.fillStyle = rgb(70, 64, 56, 0.08 + R() * 0.06); g.beginPath(); g.ellipse(R() * w, R() * h, 6 + R() * 14, 3 + R() * 7, R() * 3, 0, 6.3); g.fill(); }
    for (let i = 0; i < 2; i++) { const y = 30 + R() * (h - 60); g.strokeStyle = rgb(86, 80, 70, 0.28); g.lineWidth = 5; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(w * 0.3, y + 12, w * 0.7, y - 12, w, y + 4); g.stroke(); g.beginPath(); g.moveTo(0, y + 14); g.bezierCurveTo(w * 0.3, y + 26, w * 0.7, y + 2, w, y + 18); g.stroke(); }
    for (let i = 0; i < 3; i++) { const x = R() * w, y = R() * h, gr = g.createRadialGradient(x, y, 2, x, y, 18 + R() * 12); gr.addColorStop(0, rgb(92, 92, 90, 0.5)); gr.addColorStop(1, rgb(92, 92, 90, 0)); g.fillStyle = gr; g.fillRect(x - 40, y - 40, 80, 80); }
  });
}
/** Dark asphalt, tile 8 m: fine grit, hairline cracks, a patched repair or two. */
export function asphaltTexture() {
  return canvasTex(128, 128, (g, w, h) => {
    const R = mul(61);
    g.fillStyle = rgb(98, 93, 86); g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1800; i++) { const v = 66 + R() * 50; g.fillStyle = rgb(v + 8, v + 3, v - 4, 0.5); g.fillRect(R() * w, R() * h, 1 + R() * 1.5, 1 + R() * 1.5); }
    g.strokeStyle = rgb(40, 40, 42, 0.5); g.lineWidth = 1; for (let i = 0; i < 4; i++) { let x = R() * w, y = R() * h; g.beginPath(); g.moveTo(x, y); for (let k = 0; k < 6; k++) { x += (R() - 0.3) * 18; y += (R() - 0.5) * 14; g.lineTo(x, y); } g.stroke(); }
    g.fillStyle = rgb(70, 70, 72, 0.35); g.fillRect(R() * 80, R() * 80, 24 + R() * 16, 14 + R() * 10);
  });
}
/** Do two oriented footprints {x, y, h (or heading: the long axis is (sin h, -cos h)), L, B} overlap, each grown by `m` on every side? (separating axis test) */
export function footClash(a, b, m) {
  const cs = (r, g) => { const h = r.h !== undefined ? r.h : r.heading, fx = Math.sin(h), fy = -Math.cos(h), rx = Math.cos(h), ry = Math.sin(h), l = r.L / 2 + g, w = r.B / 2 + g; return { ax: [[fx, fy], [rx, ry]], p: [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([i, j]) => [r.x + fx * i * l + rx * j * w, r.y + fy * i * l + ry * j * w]) }; };
  const A = cs(a, m / 2), B = cs(b, m / 2);
  for (const ax of [...A.ax, ...B.ax]) { const pr = c => { let lo = 1e9, hi = -1e9; for (const q of c.p) { const d = q[0] * ax[0] + q[1] * ax[1]; if (d < lo) lo = d; if (d > hi) hi = d; } return [lo, hi]; }, pa = pr(A), pb = pr(B); if (pa[1] < pb[0] || pb[1] < pa[0]) return false; }
  return true;
}
/** Concrete slipway slabs, tile 4 m (two slabs along the ramp): joint grooves, tyre-polished lanes, stains. */
export function concreteTexture() {
  return canvasTex(128, 128, (g, w, h) => {
    const R = mul(41);
    g.fillStyle = rgb(176, 174, 168); g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) { const v = 150 + R() * 50; g.fillStyle = rgb(v, v, v - 4, 0.35); g.fillRect(R() * w, R() * h, 1 + R() * 2, 1 + R() * 2); }
    for (let i = 0; i < 18; i++) { g.fillStyle = rgb(80, 84, 70, 0.05 + R() * 0.06); g.beginPath(); g.ellipse(R() * w, R() * h, 6 + R() * 16, 3 + R() * 8, R() * 3, 0, 6.3); g.fill(); }
    g.fillStyle = rgb(60, 60, 58, 0.7); g.fillRect(0, 0, w, 2); g.fillRect(0, h / 2, w, 2); g.fillRect(0, 0, 2, h);
    g.fillStyle = rgb(255, 255, 255, 0.18); g.fillRect(0, 2, w, 1); g.fillRect(0, h / 2 + 2, w, 1);
  });
}
/** The slipway slab, tile 4 m (u across the ramp, v down it): a transverse groove every 0.25 m with a light lip, fine speckle like the quay concrete, faint tyre-wear streaks along the ramp axis. */
export function rampTexture() {
  return canvasTex(128, 128, (g, w, h) => {
    const R = mul(57);
    g.fillStyle = rgb(176, 174, 168); g.fillRect(0, 0, w, h);
    for (let i = 0; i < 1500; i++) { const v = 148 + R() * 55; g.fillStyle = rgb(v, v, v - 4, 0.4); g.fillRect(R() * w, R() * h, 1 + R() * 2, 1 + R() * 1.5); }
    for (const x of [30, 34, 90, 94]) { g.fillStyle = rgb(70, 72, 64, 0.1); g.fillRect(x, 0, 3, h); }
    for (let i = 0; i < 12; i++) { g.fillStyle = rgb(80, 84, 70, 0.05 + R() * 0.05); g.beginPath(); g.ellipse(R() * w, R() * h, 5 + R() * 12, 3 + R() * 6, R() * 3, 0, 6.3); g.fill(); }
    for (let y = 0; y < h; y += 8) { g.fillStyle = rgb(60, 60, 58, 0.25); g.fillRect(0, y, w, 1); g.fillStyle = rgb(255, 255, 255, 0.12); g.fillRect(0, y + 1, w, 1); }
  });
}
/** Corrugated sheet metal (container / industrial shed), tile 2.4 m: 12 vertical ribs; the vertex colour paints it. */
export function corrugatedTexture() {
  return canvasTex(128, 64, (g, w, h) => {
    const n = 12;
    for (let i = 0; i < n; i++) { const x = i * w / n; const gr = g.createLinearGradient(x, 0, x + w / n, 0); gr.addColorStop(0, rgb(250, 250, 250)); gr.addColorStop(0.5, rgb(190, 190, 190)); gr.addColorStop(1, rgb(235, 235, 235)); g.fillStyle = gr; g.fillRect(x, 0, w / n, h); }
    g.fillStyle = rgb(0, 0, 0, 0.3); g.fillRect(0, 0, w, 2); g.fillRect(0, h - 3, w, 3);
  });
}
/** House facades, one floor = 3.2 m x 3.2 m with a pair of windows. kind: 'render' (plaster), 'brick', 'timber' (dark boards), 'metal'. White base so vertex colour tones it. */
export function facadeTexture(kind) {
  return canvasTex(128, 128, (g, w, h) => {
    const R = mul(100 + kind.length * 7);
    if (kind === 'brick') {
      g.fillStyle = rgb(206, 190, 178); g.fillRect(0, 0, w, h);
      for (let r = 0; r < 32; r++) for (let c = 0; c < 9; c++) { const x = c * 16 - (r % 2) * 8, k = 150 + R() * 100; g.fillStyle = rgb(k, k * 0.78, k * 0.68); g.fillRect(x + 1, r * 4, 14, 3); }
    } else if (kind === 'timber') {
      g.fillStyle = rgb(70, 66, 62); g.fillRect(0, 0, w, h);
      for (let c = 0; c < 8; c++) { const k = 120 + R() * 50; g.fillStyle = rgb(k, k - 6, k - 12); g.fillRect(c * 16 + 1, 0, 14, h); g.fillStyle = rgb(0, 0, 0, 0.25); g.fillRect(c * 16, 0, 2, h); }
    } else if (kind === 'metal') {
      for (let i = 0; i < 16; i++) { const k = 190 + (i % 2) * 50; g.fillStyle = rgb(k, k, k); g.fillRect(i * 8, 0, 8, h); }
    } else {
      g.fillStyle = rgb(246, 244, 240); g.fillRect(0, 0, w, h);
      for (let i = 0; i < 400; i++) { const k = 215 + R() * 40; g.fillStyle = rgb(k, k, k, 0.5); g.fillRect(R() * w, R() * h, 1 + R() * 2, 1 + R() * 2); }
    }
    g.fillStyle = rgb(0, 0, 0, 0.18); g.fillRect(0, h - 4, w, 4); // floor band shadow
    for (const wx of [18, 76]) { // two windows per floor
      g.fillStyle = rgb(60, 60, 62, 0.4); g.fillRect(wx - 3, 30, 40, 54);
      g.fillStyle = kind === 'metal' ? rgb(70, 70, 74) : rgb(232, 232, 230); g.fillRect(wx - 2, 31, 38, 52);
      const gr = g.createLinearGradient(0, 34, 0, 80); gr.addColorStop(0, '#8ea3b4'); gr.addColorStop(1, '#3a4856');
      g.fillStyle = gr; g.fillRect(wx + 1, 34, 32, 46);
      g.fillStyle = rgb(232, 232, 230); g.fillRect(wx + 16, 34, 2, 46); g.fillRect(wx + 1, 55, 32, 2);
      g.fillStyle = rgb(255, 255, 255, 0.2); g.beginPath(); g.moveTo(wx + 3, 34); g.lineTo(wx + 14, 34); g.lineTo(wx + 3, 56); g.closePath(); g.fill();
      g.fillStyle = rgb(0, 0, 0, 0.3); g.fillRect(wx - 3, 84, 40, 3);
    }
  });
}
/** A club sign: dark board, white lettering. */
export function clubSign(text, bg, fg, w2) {
  return clampTex(canvasTex(w2 || 512, 96, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.fillStyle = fg; g.font = '600 52px system-ui, "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, h / 2 + 3);
  }));
}
/** A white flag with the club's blue lettering (flagpoles). */
export function flagTexture() {
  return clampTex(canvasTex(192, 112, (g, w, h) => {
    g.fillStyle = '#f4f6f8'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#1b5fc4'; g.fillRect(0, 0, w, 10); g.fillRect(0, h - 10, w, 10);
    g.font = '800 54px system-ui, "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('KØS', w / 2, h / 2 + 2);
  }));
}
/** The tall blade ("beach") flag: white with blue lettering running up the flag. */
export function bladeTexture() {
  return clampTex(canvasTex(64, 256, (g, w, h) => {
    g.fillStyle = '#f2f5f8'; g.fillRect(0, 0, w, h);
    g.save(); g.translate(w / 2 + 4, h / 2); g.rotate(-Math.PI / 2); g.fillStyle = '#1b5fc4'; g.font = '700 30px system-ui, "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('KØS Sejlsport', 0, 0); g.restore();
    g.fillStyle = '#1b5fc4'; g.fillRect(0, 0, 5, h);
  }));
}
/** Parasol canopy gores (blue segments, slightly alternating). */
export function parasolTexture() {
  return canvasTex(128, 32, (g, w, h) => { for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? '#1c58c8' : '#2466dc'; g.fillRect(i * w / 8, 0, w / 8, h); } });
}

// ---------------------------------------------------------------- pure helpers (exported for the data tests)
/** Club frame of a landmark: origin, axes (u along its width, v across), and u/v <-> world conversions. */
export function clubFrame(l) {
  const r = (l.rot || 0) * Math.PI / 180, U = [Math.cos(r), Math.sin(r)], V = [-Math.sin(r), Math.cos(r)];
  return { x: l.x, y: l.y, rot: l.rot || 0, U, V, world: (u, v) => [l.x + u * U[0] + v * V[0], l.y + u * U[1] + v * V[1]], local: (x, y) => { const dx = x - l.x, dy = y - l.y; return [dx * U[0] + dy * U[1], dx * V[0] + dy * V[1]]; } };
}
export function pointInOrientedRect(x, y, l, depth, pad) {
  const f = clubFrame(l), [u, v] = f.local(x, y); return Math.abs(u) <= l.w / 2 + (pad || 0) && Math.abs(v) <= depth / 2 + (pad || 0);
}

// ---------------------------------------------------------------- the club
export function createClub(ctx) {
  const { Buf, tint, hash2, own, group, G, World, venue, baked, depthOf, heightOfBuilding, BASE, LAND_Y, isQuay, lands, slipData, pierData, jettyIds } = ctx;
  const WHITE = new THREE.Color(1, 1, 1);
  const C = h => new THREE.Color(h);
  const matStd = o => own(new THREE.MeshStandardMaterial(o));
  const stdMat = o => matStd(Object.assign({ vertexColors: true, roughness: 0.9 }, o));
  const lm = ctx.lmBaked || {};
  const info = { clubhouse: null, sheds: [], annexes: [], houses: 0, dinghies: 0, rocks: 0, props: 0 };
  const placements = []; // {kind, x, z, water}: where things stand (the tests check that nothing new stands in water)
  const tiered = []; // {obj, tier: 'detail' | 'prop'}: low hides both, med shows props only near the club
  const counted = []; // {mesh, total, high, med}: instance count by preset, nearest first
  const tex = {
    boards: own(boardsTexture()), batten: own(battenTexture()), seam: own(seamRoofTexture()), tile: own(tileRoofTexture()), glass: own(glassPaneTexture()), fence: own(fenceTexture()),
    gravel: own(gravelTexture()), asphalt: own(asphaltTexture()), corr: own(corrugatedTexture()), plank: ctx.plank, concrete: own(concreteTexture()), poster: own(posterTexture()), parasol: own(parasolTexture()),
    fac: { render: own(facadeTexture('render')), brick: own(facadeTexture('brick')), timber: own(facadeTexture('timber')), metal: own(facadeTexture('metal')) },
  };
  const M4 = new THREE.Matrix4(), Q4 = new THREE.Quaternion(), E4 = new THREE.Euler(), S4 = new THREE.Vector3(1, 1, 1), P4 = new THREE.Vector3();
  /** A Matrix4 placing a local frame (y up) at world (x, y0, z) turned `rot` degrees (the landmark convention). */
  const frameM = (x, z, rotDeg, y0) => new THREE.Matrix4().makeRotationY(-(rotDeg || 0) * Math.PI / 180).setPosition(x, y0 === undefined ? BASE : y0, z);
  const mk = (buf, mat, name, tier, parent) => { if (!buf.tris) return null; const m = new THREE.Mesh(own(buf.geometry()), mat); m.name = name; (parent || group).add(m); if (tier) tiered.push({ obj: m, tier }); return m; };
  const frameBox = (b, x0, x1, y0, y1, z0, z1, col, bottom) => { // a 6-sided untextured box
    b.quad([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], UP, col);
    if (bottom) b.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], DOWN, col);
    b.quad([x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0], [0, 0, -1], col); b.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], col);
    b.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], col); b.quad([x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0], [1, 0, 0], col);
  };
  /** A flag cloth quad drawn on both sides, each reading correctly (u mirrored on the back). */
  const two = (buf, a, b, c, d, n, col, ua, ub, uc, ud) => { buf.quad(a, b, c, d, n, col, ua, ub, uc, ud); buf.quad(a, b, c, d, [-n[0], -n[1], -n[2]], col, [1 - ua[0], ua[1]], [1 - ub[0], ub[1]], [1 - uc[0], uc[1]], [1 - ud[0], ud[1]]); };
  const cyl = (b, x, z, y0, y1, r, seg, col, cap) => { // an upright prism, flat shaded
    for (let i = 0; i < seg; i++) {
      const a0 = i / seg * 6.2832, a1 = (i + 1) / seg * 6.2832, am = (a0 + a1) / 2, p0 = [x + Math.cos(a0) * r, z + Math.sin(a0) * r], p1 = [x + Math.cos(a1) * r, z + Math.sin(a1) * r];
      b.quad([p0[0], y0, p0[1]], [p1[0], y0, p1[1]], [p1[0], y1, p1[1]], [p0[0], y1, p0[1]], [Math.cos(am), 0, Math.sin(am)], col);
      if (cap) b.tri([x, y1, z], [p0[0], y1, p0[1]], [p1[0], y1, p1[1]], UP, col, col, col);
    }
  };
  /** A wall of a local box with uv in metres (u along the wall, v up) over `tile` metres; pass `vTile` for a different vertical period. */
  const wallQ = (b, a, c, y0, y1, want, col, tile, vTile, uOff) => {
    const L = Math.hypot(c[0] - a[0], c[1] - a[1]), vt = vTile || tile, u0 = uOff || 0;
    b.quad([a[0], y0, a[1]], [c[0], y0, c[1]], [c[0], y1, c[1]], [a[0], y1, a[1]], want, col, [u0, y0 / vt], [u0 + L / tile, y0 / vt], [u0 + L / tile, y1 / vt], [u0, y1 / vt]);
  };
  const boxWalls = (b, x0, x1, z0, z1, y0, y1, col, tile, vTile, skip) => {
    const Cn = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], want = [[0, 0, -1], [1, 0, 0], [0, 0, 1], [-1, 0, 0]], nm = ['n', 'e', 's', 'w'];
    for (let i = 0; i < 4; i++) if (!skip || !skip.includes(nm[i])) wallQ(b, Cn[i], Cn[(i + 1) % 4], y0, y1, want[i], col, tile, vTile);
  };
  /** A pane (glass/sign) on a vertical local plane z = const, facing `dir` (-1 north/front, +1 south/back): u runs to the viewer's right. */
  const facePane = (b, xa, xb, z, y0, y1, dir, col) => {
    const uA = dir < 0 ? 1 : 0, uB = dir < 0 ? 0 : 1, c = col || WHITE;
    b.quad([xa, y0, z], [xb, y0, z], [xb, y1, z], [xa, y1, z], [0, 0, dir], c, [uA, 0], [uB, 0], [uB, 1], [uA, 1]);
  };
  /** A framed window unit on the front (dir -1) or back (dir +1) wall plane z: glass pane + frame bars + mullions. */
  const windowUnit = (glass, frame, xa, xb, y0, y1, zWall, dir, cols, col, fw) => {
    const f = fw || 0.07, zf = zWall + dir * 0.09, zg = zWall + dir * 0.03, z0 = Math.min(zWall, zf), z1 = Math.max(zWall, zf);
    facePane(glass, xa + f, xb - f, zg, y0 + f, y1 - f, dir);
    frameBox(frame, xa, xb, y0, y0 + f, z0, z1, col); frameBox(frame, xa, xb, y1 - f, y1, z0, z1, col);
    for (let i = 0; i <= cols; i++) { const x = xa + (xb - xa) * i / cols; frameBox(frame, x - f / 2 - (i === 0 ? f / 2 : 0) * 0, x + f / 2, y0, y1, z0, z1, col); }
    frameBox(frame, xb - f, xb, y0, y1, z0, z1, col);
    const so = zWall + dir * 0.16; frameBox(frame, xa - 0.06, xb + 0.06, y0 - 0.07, y0 + 0.0, Math.min(zWall, so), Math.max(zWall, so), C(0x8a8f94)); // projecting sill
  };

  // ======================================================================= clubhouse
  function clubhouse(l) {
    const W = l.w, D = depthOf(l), H = l.h, h1 = 4.6, wing = Math.min(12, W * 0.3), xm = -W / 2 + wing, x0 = -W / 2, x1 = W / 2, z0 = -D / 2, z1 = D / 2;
    const g = new THREE.Group(); g.name = 'clubhouse'; g.position.set(l.x, BASE, l.y); g.rotation.y = -(l.rot || 0) * Math.PI / 180; group.add(g);
    const body = new Buf(true), roof = new Buf(false), deckB = new Buf(true), steel = new Buf(false), glassB = new Buf(true), frames = new Buf(false), signB = new Buf(true), glass = new Buf(false), trim = new Buf(false), glM = new Buf(true);
    const dark = C(0x232528), coping = C(0x3b3e42), steelC = C(0x59616a), frameC = C(0x5b6168), surround = C(0x8c9094);
    const fx = f => x1 - f * W; // front fraction (viewer's left = +x) -> local x
    boxWalls(body, xm, x1, z0, z1, 0, H, WHITE, 1.2); boxWalls(body, x0, xm, z0, z1, 0, h1, WHITE, 1.2);
    // walls of the main block above the wing (end wall at xm) are inside; the wing roof is the terrace floor
    roof.quad([xm, H, z0], [x1, H, z0], [x1, H, z1], [xm, H, z1], UP, dark);
    for (const [a, b, c, d] of [[xm, x1, z0 - 0.06, z0 + 0.25], [xm, x1, z1 - 0.25, z1 + 0.06], [x1 - 0.25, x1 + 0.06, z0, z1], [xm, xm + 0.25, z0, z1]]) frameBox(trim, a, b, H - 0.15, H + 0.3, c, d, coping); // parapet with a pale coping
    for (const [vx, vz] of [[fx(0.2), z0 + D * 0.4], [fx(0.5), z0 + D * 0.55]]) { frameBox(trim, vx, vx + 1.1, H + 0.0, H + 0.8, vz, vz + 0.9, C(0x6a6e72)); } // roof vents
    cyl(steel, fx(0.33), z0 + D * 0.7, H, H + 1.4, 0.18, 8, steelC, true);
    // terrace floor: planks across the walk
    const ty = h1 + 0.02;
    deckB.quad([x0, ty, z0], [xm, ty, z0], [xm, ty, z1], [x0, ty, z1], UP, WHITE, [0, x0 / 3], [0, xm / 3], [1, xm / 3], [1, x0 / 3]);
    // glass balustrade between steel posts (front, back, outer end); the corner above the stair stays open
    const run = (ax, az, bx, bz) => {
      const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / 1.8));
      for (let i = 0; i <= n; i++) { const t = i / n, px = ax + (bx - ax) * t, pz = az + (bz - az) * t; frameBox(steel, px - 0.035, px + 0.035, h1, h1 + 1.18, pz - 0.035, pz + 0.035, steelC); }
      const dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz), nx = -dz / L, nz = dx / L;
      glass.quad([ax, h1 + 0.1, az], [bx, h1 + 0.1, bz], [bx, h1 + 1.08, bz], [ax, h1 + 1.08, az], [nx, 0, nz], C(0x7fc4de));
      frameBox(steel, Math.min(ax, bx) - 0.03, Math.max(ax, bx) + 0.03, h1 + 1.1, h1 + 1.18, Math.min(az, bz) - 0.03, Math.max(az, bz) + 0.03, steelC);
    };
    run(x0, z0 + 0.03, xm, z0 + 0.03); run(x0, z1 - 0.03, xm, z1 - 0.03); run(x0 + 0.03, z0 + 0.03, x0 + 0.03, z1 - 1.8);
    // terrace furniture: tables, chairs, three parasols (instanced, props)
    const tables = [[fx(0.78), z0 + D * 0.3], [fx(0.855), z0 + D * 0.66], [fx(0.935), z0 + D * 0.32]], parasolAt = tables.map(t => [t[0], t[1]]);
    // external steel stair on the outer end of the wing, climbing towards the back to the terrace corner
    const steps = 26, rise = h1 / steps, run0 = z0 + 0.4, tread = Math.min(0.3, (D - 3.4) / steps), sx0 = x0 - 1.5, sx1 = x0 - 0.3;
    for (let k = 0; k < steps; k++) { const zz = run0 + k * tread; frameBox(steel, sx0, sx1, k * rise + rise - 0.06, k * rise + rise, zz, zz + tread, steelC); frameBox(steel, sx0, sx1, k * rise, k * rise + 0.04, zz + tread - 0.05, zz + tread, C(0x3c4147)); }
    const zTop = run0 + steps * tread;
    frameBox(steel, sx0, sx1, h1 - 0.06, h1, zTop, zTop + 1.2, steelC); frameBox(steel, sx1, x0, h1 - 0.06, h1, zTop + 0.4, zTop + 1.2, steelC);
    for (const sx of [sx0, sx1 - 0.06]) {
      const q0 = [sx, 0, run0], q1 = [sx, h1, zTop], sxs = sx + 0.06;
      steel.quad([sx, 0, run0], [sx, h1, zTop], [sx, h1 + 0.5, zTop], [sx, 0.5, run0], [sx < x0 - 0.9 ? -1 : 1, 0, 0], C(0x474d54)); // side panel
      steel.quad([sx, 0.5, run0], [sx, h1 + 0.5, zTop], [sx, h1 + 0.55, zTop], [sx, 0.55, run0], [0, 1, 0], steelC);
      steel.quad([q0[0], 1.0, q0[2]], [q1[0], h1 + 1.0, q1[2]], [sxs, h1 + 1.0, q1[2]], [sxs, 1.0, q0[2]], UP, steelC);
      for (let k = 0; k <= steps; k += 3) frameBox(steel, sx, sx + 0.05, k * rise, k * rise + 1.0, run0 + k * tread, run0 + k * tread + 0.05, steelC);
    }
    // glazing. Front (north, local -z): ground-floor door groups, the wide first-floor band in its grey surround, two tall narrow windows; back: band again
    const gz = z0, bz = z1, band = [fx(0.60), fx(0.395)];
    windowUnit(glassB, frames, fx(0.42), fx(0.31), 0.1, 3.05, gz, -1, 3, frameC); windowUnit(glassB, frames, fx(0.775), fx(0.655), 0.1, 3.05, gz, -1, 3, frameC);
    windowUnit(glassB, frames, band[0], band[1], 5.9, 9.0, gz, -1, 4, frameC, 0.09);
    for (const [a, b] of [[0.12, 0.15], [0.2, 0.235]]) windowUnit(glassB, frames, fx(b), fx(a), 5.4, 8.6, gz, -1, 1, frameC);
    for (const [a, b] of [[0.04, 0.08], [0.09, 0.13]]) windowUnit(glassB, frames, fx(b), fx(a), 0.9, 2.9, gz, -1, 1, frameC);
    frameBox(frames, fx(0.20), fx(0.185), 0.0, 3.1, gz - 0.06, gz, C(0x15171a)); // service opening, dark
    for (const [xa, xb] of [[fx(0.42), fx(0.31)], [fx(0.775), fx(0.655)]]) { const hx = xa + (xb - xa) * 0.52; frameBox(steel, hx - 0.025, hx + 0.025, 1.0, 1.9, gz - 0.16, gz - 0.11, C(0xc4c8cc)); }
    frameBox(trim, band[0] - 0.3, band[1] + 0.3, 5.6, 5.9, gz - 0.3, gz, surround); frameBox(trim, band[0] - 0.3, band[1] + 0.3, 9.0, 9.3, gz - 0.3, gz, surround);
    frameBox(trim, band[0] - 0.3, band[0], 5.6, 9.3, gz - 0.3, gz, surround); frameBox(trim, band[1], band[1] + 0.3, 5.6, 9.3, gz - 0.3, gz, surround);
    const nb = Math.max(4, Math.round((x1 - 2.5 - (xm + 2)) / 3));
    for (let i = 0; i < nb; i++) { const a = (xm + 2) + (x1 - 2.5 - xm - 2) * i / nb + 0.15, b = (xm + 2) + (x1 - 2.5 - xm - 2) * (i + 1) / nb - 0.15; windowUnit(glassB, frames, a, b, 5.6, 9.0, bz, 1, 2, frameC); }
    windowUnit(glassB, frames, xm + 4, xm + 7, 0.9, 2.9, bz, 1, 2, frameC); windowUnit(glassB, frames, xm + 12, xm + 15, 0.9, 2.9, bz, 1, 2, frameC);
    frameBox(frames, xm + 9, xm + 10.4, 0.0, 2.6, bz, bz + 0.07, C(0x30343a));
    facePane(signB, fx(0.415), fx(0.285), gz - 0.12, 3.5, 4.35, -1);
    const bodyM = stdMat({ map: tex.boards, roughness: 0.95, bumpMap: tex.boards, bumpScale: 2.2 }); bodyM.side = THREE.DoubleSide;
    mk(body, bodyM, 'clubhouse-walls', null, g);
    mk(roof, stdMat({ roughness: 1 }), 'clubhouse-roof', null, g);
    mk(trim, stdMat({ roughness: 0.8 }), 'clubhouse-trim', 'detail', g);
    mk(deckB, matStd({ map: tex.plank, roughness: 0.9 }), 'clubhouse-terrace', null, g);
    mk(steel, stdMat({ roughness: 0.5, metalness: 0.55 }), 'clubhouse-steel', 'detail', g);
    mk(glass, matStd({ vertexColors: true, color: 0xffffff, transparent: true, opacity: 0.42, roughness: 0.05, metalness: 0.1, side: THREE.DoubleSide, depthWrite: false }), 'clubhouse-balustrade', 'detail', g);
    const gm = stdMat({ map: tex.glass, roughness: 0.12, metalness: 0.35 }); gm.side = THREE.DoubleSide; gm.polygonOffset = true; gm.polygonOffsetFactor = -2; gm.polygonOffsetUnits = -2;
    mk(glassB, gm, 'clubhouse-windows', null, g);
    mk(frames, stdMat({ roughness: 0.45, metalness: 0.5 }), 'clubhouse-frames', null, g);
    const sm = stdMat({ map: own(clubSign('KØS Sejlsport', '#16181c', '#eef1f4')), roughness: 0.55 }); sm.side = THREE.DoubleSide; mk(signB, sm, 'clubhouse-sign', null, g);
    // instanced terrace dressing (local frame of the clubhouse group)
    const tableG = new Buf(false), chairG = new Buf(false), poleG = new Buf(false);
    cyl(tableG, 0, 0, 0.7, 0.74, 0.55, 12, C(0xe6e8ea), true); cyl(tableG, 0, 0, 0, 0.7, 0.04, 6, C(0x777c82), false);
    frameBox(chairG, -0.22, 0.22, 0.42, 0.48, -0.22, 0.22, C(0x3f342b)); frameBox(chairG, -0.22, 0.22, 0.48, 0.95, 0.18, 0.22, C(0x3f342b)); for (const [cx, cz] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) frameBox(chairG, cx - 0.02, cx + 0.02, 0, 0.42, cz - 0.02, cz + 0.02, C(0x2c2620));
    cyl(poleG, 0, 0, 0, 2.5, 0.04, 6, C(0xdde1e4), false);
    const canopyG = own(new THREE.ConeGeometry(2.0, 0.7, 16, 1, true)); canopyG.translate(0, 2.5 + 0.3, 0);
    const mkI = (geo, mat, n, name, tier) => { const im = new THREE.InstancedMesh(own(geo), mat, n); im.name = name; im.userData.cull = true; g.add(im); if (tier) tiered.push({ obj: im, tier }); return im; };
    const tI = mkI(tableG.geometry(), stdMat({ roughness: 0.6 }), tables.length, 'terrace-tables', 'fine');
    tables.forEach((t, k) => { M4.makeTranslation(t[0], h1 + 0.02, t[1]); tI.setMatrixAt(k, M4); });
    const chairs = []; tables.forEach((t, k) => { for (let c = 0; c < 4; c++) { const a = c * 1.5708 + k * 0.7; chairs.push([t[0] + Math.cos(a) * 0.85, t[1] + Math.sin(a) * 0.85, -a - 1.5708]); } });
    const cI = mkI(chairG.geometry(), stdMat({ roughness: 0.8 }), chairs.length, 'terrace-chairs', 'fine');
    chairs.forEach((c, k) => { M4.makeRotationY(c[2]).setPosition(c[0], h1 + 0.02, c[1]); cI.setMatrixAt(k, M4); });
    const pI = mkI(poleG.geometry(), stdMat({ roughness: 0.5 }), parasolAt.length, 'parasol-pole', 'fine'), aI = mkI(canopyG, matStd({ map: tex.parasol, color: 0xffffff, roughness: 0.7, side: THREE.DoubleSide }), parasolAt.length, 'parasol', 'prop');
    parasolAt.forEach((p, k) => { M4.makeTranslation(p[0], h1 + 0.02, p[1]); pI.setMatrixAt(k, M4); aI.setMatrixAt(k, M4); });
    for (const im of [tI, cI, pI, aI]) im.instanceMatrix.needsUpdate = true;
    info.clubhouse = { x: l.x, y: l.y, w: W, d: D, h: H, rot: l.rot, floors: l.floors || 2, parasols: parasolAt.length, chairs: chairs.length };
    return g;
  }

  // ======================================================================= shared merged buffers for sheds and houses (world placement through Buf.m)
  const B = {
    batten: new Buf(true), seamRoof: new Buf(true), trim: new Buf(false), steel: new Buf(false), glass: new Buf(true), signs: [], wood: new Buf(true), fence: new Buf(true),
    gravel: new Buf(true), concrete: new Buf(true), marks: new Buf(false),
    fac: { render: new Buf(true), brick: new Buf(true), timber: new Buf(true), metal: new Buf(true) }, tileRoof: new Buf(true), flatRoof: new Buf(false), door: new Buf(false),
    rings: [], posters: new Buf(true), clutter: new Buf(false),
  };

  /** A gable roof along local x over [x0,x1] x [z0,z1], eave and ridge heights, overhang o; walls get the gable triangles (uv on the wall's own texture). */
  function gableRoof(roofB, wallB, x0, x1, z0, z1, eave, ridge, o, rc, wallCol, tile, vTile, tileRoof, uvRoof) {
    const rt = uvRoof || 2;
    const sl = Math.hypot(ridge - eave, (z1 - z0) / 2 + o), len = x1 - x0 + 2 * o;
    for (const s of [-1, 1]) {
      const zE = s < 0 ? z0 - o : z1 + o, nz = s * (ridge - eave) / sl, ny = ((z1 - z0) / 2 + o) / sl;
      roofB.quad([x0 - o, eave - 0.12 * ny, zE], [x1 + o, eave - 0.12 * ny, zE], [x1 + o, ridge, (z0 + z1) / 2], [x0 - o, ridge, (z0 + z1) / 2], [0, ny, nz], rc, [0, 0], [len / rt, 0], [len / rt, sl / rt], [0, sl / rt]);
      frameBox(ctxTrim(), x0 - o, x1 + o, eave - 0.24, eave - 0.1, zE - (s < 0 ? 0.02 : -0.02) - 0.05, zE + 0.05, C(0x1b1c1e)); // fascia board
      frameBox(ctxTrim(), x0 - o, x1 + o, eave - 0.3, eave - 0.2, zE + s * 0.02 - 0.06, zE + s * 0.02 + 0.06, C(0x6a6e72)); // gutter
    }
    frameBox(ctxTrim(), x0 - o, x1 + o, ridge - 0.03, ridge + 0.1, (z0 + z1) / 2 - 0.14, (z0 + z1) / 2 + 0.14, C(0x16171a)); // ridge cap
    for (const x of [x0, x1]) { // gable end triangles: the wall texture continues up, uv in metres
      const sgn = x === x0 ? -1 : 1, D = z1 - z0;
      wallB.tri([x, eave, z0], [x, eave, z1], [x, ridge, (z0 + z1) / 2], [sgn, 0, 0], wallCol, wallCol, wallCol, [0, eave / (vTile || tile)], [D / tile, eave / (vTile || tile)], [D / tile / 2, ridge / (vTile || tile)]);
    }
  }
  let curTrim = B.trim; const ctxTrim = () => curTrim;

  // ======================================================================= gear sheds
  /** A black timber gear shed in its own local frame: vertical board-and-batten walls, dark standing-seam gable roof, doors, notice boards, downpipe. */
  function shed(l, o) {
    const W = l.w, D = depthOf(l), x0 = -W / 2, x1 = W / 2, z0 = -D / 2, z1 = D / 2, h = Math.max(3, heightOfBuilding(l)), eave = Math.max(2.4, h * 0.62), ridge = Math.max(h, eave + 1.2);
    const m = frameM(l.x, l.y, l.rot);
    B.batten.m = m; B.seamRoof.m = m; B.trim.m = m; B.glass.m = m; B.posters.m = m; B.steel.m = m; B.clutter.m = m; B.signs.forEach(s => { s.buf.m = m; });
    const wallB = B.batten, roofB = B.seamRoof, trim = B.trim;
    const bc = tint(0xffffff, 0.95 + 0.1 * hash2(l.x, l.y));
    boxWalls(wallB, x0, x1, z0, z1, 0, eave, bc, 1.2, 1.2);
    curTrim = trim; gableRoof(roofB, wallB, x0, x1, z0, z1, eave, ridge, 0.4, C(0xffffff), bc, 1.2, 1.2, null, 2);
    // plinth
    frameBox(trim, x0 - 0.02, x1 + 0.02, 0, 0.22, z0 - 0.02, z1 + 0.02, C(0x35373a));
    // doors: a big double door in the +x gable end (or a single door), a small side window
    const doorW = o.big ? 2.8 : 1.1, doorH = o.big ? 2.5 : 2.0, dz = o.big ? 0 : z1 - 1.3;
    const door = (xe, zc, dw, dh, sgn) => { // a door in the x = xe end wall, facing sgn (+1 / -1)
      frameBox(trim, xe - (sgn < 0 ? 0.1 : 0), xe + (sgn > 0 ? 0.1 : 0), 0.1, dh + 0.12, zc - dw / 2 - 0.1, zc + dw / 2 + 0.1, C(0x1e2022));
      trim.quad([xe + sgn * 0.11, 0.1, zc - dw / 2], [xe + sgn * 0.11, 0.1, zc + dw / 2], [xe + sgn * 0.11, dh, zc + dw / 2], [xe + sgn * 0.11, dh, zc - dw / 2], [sgn, 0, 0], C(0x2a2d31));
      frameBox(trim, xe + sgn * 0.11 - 0.02, xe + sgn * 0.11 + 0.02, 0.9, 1.0, zc + dw / 2 - 0.35, zc + dw / 2 - 0.1, C(0x9aa0a6));
    };
    door(x1, o.big ? 0 : dz, doorW, doorH, 1);
    if (o.big) door(x0, 0, 2.4, 2.4, -1);
    windowUnit(B.glass, trim, x0 + W * 0.58, x0 + W * 0.58 + 0.9, 1.1, 1.9, z1, 1, 2, C(0x202225), 0.05);
    // notice boards, life rings and the KØS sign on the front long wall (-z) and the -x gable end
    if (o.sign) {
      const sb = B.signs.find(s => s.name === 'shed'); sb.buf.m = m;
      sb.buf.quad([x0 - 0.03, 2.55, -0.9 + 0.0], [x0 - 0.03, 2.55, 0.9], [x0 - 0.03, 3.05, 0.9], [x0 - 0.03, 3.05, -0.9], [-1, 0, 0], WHITE, [0, 0], [1, 0], [1, 1], [0, 1]);
      for (let i = 0; i < 3; i++) { const px = x0 + 1.4 + i * 1.3, cols = [0x2a62a8, 0x5c7fb2, 0x2d6fae]; B.posters.quad([px, 1.1, z1 + 0.025], [px + 0.9, 1.1, z1 + 0.025], [px + 0.9, 2.0, z1 + 0.025], [px, 2.0, z1 + 0.025], [0, 0, 1], C([0xffffff, 0xe8eef8, 0xf4f0e6][i]), [0, 0], [1, 0], [1, 1], [0, 1]); }
      for (let i = 0; i < 2; i++) o.rings.push({ x: x1 - 1.0 - i * 0.7, y: 1.5, z: z1 + 0.05, m, rot: 0 });
      for (const sz of [-1.45, 1.45]) o.rings.push({ x: x0 - 0.07, y: 2.55, z: sz, m, rot: -Math.PI / 2 }); // flanking the KØS sign on the gable end
    }
    // clutter at the door: a pallet stack, a hose coil, a crate and a sail bag
    { const cl = B.clutter, pal = (px, pz, y0) => { for (const dz2 of [-0.35, 0, 0.35]) frameBox(cl, px - 0.6, px + 0.6, y0 + 0.1, y0 + 0.14, pz + dz2 - 0.07, pz + dz2 + 0.07, C(0x9a8264)); for (const dx2 of [-0.5, 0, 0.5]) frameBox(cl, px + dx2 - 0.06, px + dx2 + 0.06, y0, y0 + 0.1, pz - 0.4, pz + 0.4, C(0x7d6a50)); };
      const sd = o.big ? 2.4 : 0.0, zc = o.big ? 0 : dz; pal(x1 + 0.9, zc + sd + 0.2, 0); pal(x1 + 0.9, zc + sd + 0.2, 0.14); if (o.big) pal(x1 + 0.9, zc - sd - 0.2, 0);
      cyl(cl, x1 + 0.8, zc - (o.big ? 1.9 : 1.35), 0, 0.2, 0.4, 10, C(0x2f5a3a), true);
      frameBox(cl, x1 + 0.5, x1 + 1.1, 0, 0.42, zc + (o.big ? -2.9 : 1.2), zc + (o.big ? -2.4 : 1.7), C(0x2a62a8)); frameBox(cl, x1 + 0.45, x1 + 0.95, 0, 0.5, zc + (o.big ? 2.9 : -1.9), zc + (o.big ? 3.7 : -1.2), C(0xd8d2c0)); }
    // downpipe at the -x end of the long wall
    cyl(trim, x0 + 0.5, z1 + 0.1, 0.1, eave - 0.1, 0.045, 6, C(0x3a3d40), false);
    return { W, D, h: ridge };
  }
  const shedList = (() => {
    const gear = (G.landmarks || []).filter(l => l.kind === 'building' && l.role === 'gearshed' && lm[l.osm]);
    if (gear.length) return gear;
    const ids = new Set(((baked && baked.club && baked.club.sheds) || []).filter(id => lm[id]));
    return (G.landmarks || []).filter(l => l.kind === 'building' && ids.has(l.osm));
  })();
  const shedIds = new Set(shedList.map(l => l.osm));

  // ======================================================================= houses (the other Svaneknoppen buildings)
  const HOUSE_STYLE = ['render', 'brick', 'render', 'timber', 'metal', 'render', 'brick'];
  const RENDER_TONES = [0xece6d8, 0xdcd6c6, 0xd1d8d9, 0xe9d9ad, 0xc9c2b4, 0xf0eadc];
  const BRICK_TONES = [0xd9a590, 0xc98f7a, 0xdcb3a0];
  const cornB = new Buf(true);
  /** A shipping-container style box (corrugated sheet metal in a flat colour, darker corner posts, doors on one end). */
  function container(l) {
    let W = l.w, D = depthOf(l), rot = l.rot || 0; if (D > W * 1.05) { [W, D] = [D, W]; rot += 90; }
    const H = heightOfBuilding(l), m = frameM(l.x, l.y, rot), x0 = -W / 2, x1 = W / 2, z0 = -D / 2, z1 = D / 2;
    const cols = [0x3f6a4d, 0x2e5a8a, 0x8a3a2e, 0x6d737a, 0xb08a3a], c = tint(cols[Math.floor(hash2(l.x, l.y) * 99) % cols.length], 1);
    cornB.m = m; B.trim.m = m; B.door.m = m;
    boxWalls(cornB, x0, x1, z0, z1, 0.1, H, c, 2.4, 2.4);
    cornB.quad([x0, H, z0], [x1, H, z0], [x1, H, z1], [x0, H, z1], UP, tint(0xffffff, 0.8), [0, 0], [W / 2.4, 0], [W / 2.4, D / 2.4], [0, D / 2.4]);
    for (const px of [x0, x1]) for (const pz of [z0, z1]) frameBox(B.trim, px - 0.06, px + 0.06, 0, H + 0.05, pz - 0.06, pz + 0.06, C(0x2a2d30));
    for (const dz of [-0.35, 0.35]) B.door.quad([x1 + 0.02, 0.4, dz * D * 0.5 - 0.5], [x1 + 0.02, 0.4, dz * D * 0.5 + 0.5], [x1 + 0.02, H - 0.3, dz * D * 0.5 + 0.5], [x1 + 0.02, H - 0.3, dz * D * 0.5 - 0.5], [1, 0, 0], tint(0x000000 + c.getHex(), 0.7));
    info.houses++; info.containers = (info.containers || 0) + 1;
  }
  function house(l, annex) {
    let W = l.w, D = depthOf(l), rot = l.rot || 0;
    if (D > W * 1.05) { [W, D] = [D, W]; rot += 90; }
    const H = heightOfBuilding(l), floors = Math.max(1, Math.round(H / 3.2)), r = hash2(l.x, l.y), r2 = hash2(l.y, l.x);
    const style = annex ? 'timber' : (H < 3.4 ? 'timber' : HOUSE_STYLE[Math.floor(r * 100) % HOUSE_STYLE.length]);
    const wb = B.fac[style], tn = style === 'brick' ? BRICK_TONES : style === 'metal' ? [0xd5d9dc, 0xc7cdd1, 0xb4bcc2] : style === 'timber' ? [0xb9b0a6, 0x9a928a, 0xa6a39d] : RENDER_TONES;
    const col = tint(tn[Math.floor(r2 * tn.length) % tn.length], 0.94 + 0.12 * r);
    const m = frameM(l.x, l.y, rot); wb.m = m; B.tileRoof.m = m; B.flatRoof.m = m; B.trim.m = m; B.door.m = m; B.glass.m = m;
    const x0 = -W / 2, x1 = W / 2, z0 = -D / 2, z1 = D / 2, vt = H / floors;
    const pitched = H >= 5 && !annex && style !== 'metal' && r > 0.15, eave = pitched ? Math.max(H * 0.7, H - D * 0.22) : H;
    boxWalls(wb, x0, x1, z0, z1, 0, eave, col, 3.2, vt);
    frameBox(B.trim, x0 - 0.03, x1 + 0.03, 0, 0.45, z0 - 0.03, z1 + 0.03, C(0x77736c)); // plinth
    if (pitched) {
      const rc = style === 'brick' ? tint(0xb24a3a, 0.9 + 0.2 * r2) : tint([0x6e5c52, 0x5a5f66, 0xa24a3a][Math.floor(r * 3)], 1);
      const ridge = H;
      gableRoof(B.tileRoof, wb, x0, x1, z0, z1, eave, ridge, 0.35, rc, col, 3.2, vt, true, 2);
      info.houses++;
      if (r2 > 0.4) { const cx = x0 + W * (0.25 + 0.5 * r), cz = z0 + D * 0.3; frameBox(B.trim, cx, cx + 0.6, eave - 0.4, ridge + 0.9, cz, cz + 0.6, C(0x8c6a58)); }
    } else if (H < 3.6) { // low shed: mono-pitch roof with a pale-edge fascia
      const t = H + 0.55; B.flatRoof.quad([x0 - 0.25, H, z0 - 0.25], [x1 + 0.25, H, z0 - 0.25], [x1 + 0.25, t, z1 + 0.25], [x0 - 0.25, t, z1 + 0.25], [0, 1, -0.2], C(0x3a3d41));
      frameBox(B.trim, x0 - 0.25, x1 + 0.25, H - 0.1, H + 0.0, z0 - 0.25, z0 - 0.2, C(0x25272a));
      boxWalls(wb, x0, x1, z1 - 0.001, z1, H, t, col, 3.2, vt, ['n', 'e', 'w']);
      info.houses++;
    } else { // flat roof with a parapet
      B.flatRoof.quad([x0, H, z0], [x1, H, z0], [x1, H, z1], [x0, H, z1], UP, C(0x4a4c50));
      for (const [a, b, c, d] of [[x0, x1, z0, z0 + 0.25], [x0, x1, z1 - 0.25, z1], [x0, x0 + 0.25, z0, z1], [x1 - 0.25, x1, z0, z1]]) frameBox(B.trim, a - 0.05, b + 0.05, H, H + 0.5, c - 0.05, d + 0.05, C(0xa8aaab));
      info.houses++;
    }
    // front door with a small canopy on the +z wall, steps
    const dx = x0 + W * (0.2 + 0.6 * hash2(l.x * 3, l.y)), dc = [0x3a4a5c, 0x5a3b30, 0x2f3b34, 0x4a4d52][Math.floor(r * 4) % 4];
    B.door.quad([dx, 0.45, z1 + 0.02], [dx + 1.1, 0.45, z1 + 0.02], [dx + 1.1, Math.min(2.3, H - 0.4), z1 + 0.02], [dx, Math.min(2.3, H - 0.4), z1 + 0.02], [0, 0, 1], C(dc));
    frameBox(B.trim, dx - 0.15, dx + 1.25, Math.min(2.4, H - 0.3), Math.min(2.4, H - 0.3) + 0.12, z1, z1 + 0.7, C(0x4b4e52));
    frameBox(B.trim, dx - 0.1, dx + 1.2, 0, 0.45, z1, z1 + 0.5, C(0x8d8a84));
    if (style === 'metal' || annex) { // roller door in a gable wall
      const rz = z0 + D * 0.5; B.door.quad([x1 + 0.03, 0.2, rz - 1.4], [x1 + 0.03, 0.2, rz + 1.4], [x1 + 0.03, Math.min(2.8, H - 0.4), rz + 1.4], [x1 + 0.03, Math.min(2.8, H - 0.4), rz - 1.4], [1, 0, 0], C(0x5b6670));
    }
  }

  // ======================================================================= club area layout (the club frame of the clubhouse)
  const club = (G.landmarks || []).find(l => l.kind === 'clubhouse');
  const F = club ? clubFrame(club) : null;
  const isLand = (x, y) => World.isLand(venue, x, y);
  const landR = (x, y, r) => isLand(x, y) && [[r, 0], [-r, 0], [0, r], [0, -r]].every(d => isLand(x + d[0], y + d[1]));
  const GROUND_Y = LAND_Y + 0.03;
  const house3 = () => (G.landmarks || []).filter(l => l.kind === 'building' && !shedIds.has(l.osm));

  if (club) clubhouse(club);
  // sheds (merged)
  B.signs.push({ name: 'shed', buf: new Buf(true) });
  const P = { steel: new Buf(false), paint: new Buf(false), blades: new Buf(true) }; // shared merged props (fewer draw calls)
  const ringList = [];
  const shedMeta = shedList.map(l => ({ l, area: l.w * depthOf(l) }));
  const smallest = shedMeta.slice().sort((a, b) => a.area - b.area)[0];
  for (const s of shedMeta) {
    const big = s !== smallest, res = shed(s.l, { big, sign: !big, rings: ringList });
    info.sheds.push({ x: s.l.x, y: s.l.y, w: s.l.w, d: depthOf(s.l), osm: s.l.osm || 0, h: res.h, sign: !big });
  }
  if (!shedList.length && club) { // an old data file without footprints: two fixed boxes at the club anchor offsets
    [[-6.5, -28, true], [7.7, -31.1, false]].forEach(([dx, dy, s]) => { const l = { x: club.x + dx, y: club.y + dy, w: 10.5, rot: club.rot, osm: 0, h: 4.6 }; const res = shed(l, { big: !s, sign: s, rings: ringList }); info.sheds.push({ x: l.x, y: l.y, w: l.w, d: depthOf(l), osm: 0, h: res.h, sign: s }); });
  }
  // the third, identical shed beside them (OSM 380184500 sits in the club's shed row): same black timber, annex roof
  const annexIds = new Set((((baked && baked.club && baked.club.sheds) || []).filter(id => !shedIds.has(id))));
  for (const l of house3()) {
    if (annexIds.has(l.osm)) { shed(l, { big: false, sign: false, rings: [] }); info.annexes.push({ x: l.x, y: l.y, osm: l.osm }); }
    else if (l.w < 9 && heightOfBuilding(l) <= 3.6) container(l);
    else house(l, false);
  }
  const mkBuf = (buf, mat, name, tier) => mk(buf, mat, name, tier);
  const seamM = stdMat({ map: tex.seam, roughness: 0.7 }); seamM.side = THREE.DoubleSide;
  const batM = stdMat({ map: tex.batten, roughness: 0.95, bumpMap: tex.batten, bumpScale: 2 }); batM.side = THREE.DoubleSide;
  mkBuf(B.clutter, stdMat({ roughness: 0.9 }), 'shed-clutter', 'prop');
  mkBuf(B.batten, batM, 'shed-walls'); mkBuf(B.seamRoof, seamM, 'shed-roof');
  const shedSign = mkBuf(B.signs[0].buf, (() => { const s = stdMat({ map: own(clubSign('KØS Sejlsport', '#14161a', '#f1f3f5')), roughness: 0.6 }); s.side = THREE.DoubleSide; return s; })(), 'shed-sign');
  mkBuf(B.posters, (() => { const s = stdMat({ map: tex.poster, roughness: 0.7 }); s.side = THREE.DoubleSide; return s; })(), 'shed-posters', 'fine');
  for (const k of ['render', 'brick', 'timber', 'metal']) { const mt = stdMat({ map: tex.fac[k], roughness: 0.92 }); mt.side = THREE.DoubleSide; mkBuf(B.fac[k], mt, 'house-' + k); }
  { const mt = stdMat({ map: tex.corr, roughness: 0.6, metalness: 0.35 }); mt.side = THREE.DoubleSide; mkBuf(cornB, mt, 'club-containers'); }
  { const mt = stdMat({ map: tex.tile, roughness: 0.85 }); mt.side = THREE.DoubleSide; mkBuf(B.tileRoof, mt, 'house-roof'); }
  mkBuf(B.flatRoof, (() => { const s = stdMat({ roughness: 1 }); s.side = THREE.DoubleSide; return s; })(), 'house-flatroof');
  mkBuf(B.door, stdMat({ roughness: 0.7 }), 'house-doors', 'detail');
  { const gm2 = stdMat({ map: tex.glass, roughness: 0.15, metalness: 0.3 }); gm2.side = THREE.DoubleSide; mkBuf(B.glass, gm2, 'shed-windows'); }
  mkBuf(B.trim, (() => { const s = stdMat({ roughness: 0.8 }); s.side = THREE.DoubleSide; return s; })(), 'club-trim', 'detail');

  // ======================================================================= life rings (instanced): sheds, jetties, pier
  const ringGeo = own(new THREE.TorusGeometry(0.27, 0.075, 6, 14));
  const ringsAll = [];
  for (const r of ringList) ringsAll.push({ p: [r.x, r.y, r.z], m: r.m, wall: true, ry: r.rot || 0 });
  // ======================================================================= the dinghy park, fence, gravel, sauna, flags, bikes, rocks, jetty and pier furniture
  let addDinghies = null;
  if (F) {
    // gravel parking in front of the clubhouse and the sandy yard beside the slip
    const gravel = new Buf(true), gtile = 6;
    const patch = (b, poly, col) => { // fan from the first vertex over a convex polygon given in club (u,v)
      const pts = poly.map(p => F.world(p[0], p[1]));
      for (let i = 1; i + 1 < pts.length; i++) b.tri([pts[0][0], GROUND_Y + 0.01, pts[0][1]], [pts[i][0], GROUND_Y + 0.01, pts[i][1]], [pts[i + 1][0], GROUND_Y + 0.01, pts[i + 1][1]], UP, col, col, col, [pts[0][0] / gtile, pts[0][1] / gtile], [pts[i][0] / gtile, pts[i][1] / gtile], [pts[i + 1][0] / gtile, pts[i + 1][1] / gtile]);
    };
    const halfD = depthOf(club) / 2;
    { // darker asphalt over the paved apron around the club: 3 m cells in the club frame that lie wholly on land (the pavement edge keeps its light kerb strip)
      const ab = new Buf(true), at8 = 8, cs = 3, fine = 0.5, y1 = LAND_Y + 0.012;
      const cell = (u, v, sz, r) => { // one quad of side sz (club frame) if it lies wholly on land; false when it does not
        const c = [[u, v], [u + sz, v], [u + sz, v + sz], [u, v + sz]].map(p => F.world(p[0], p[1])); if (!c.every(p => landR(p[0], p[1], r))) return false;
        const cc = tint(0xffe9d2, 0.95 + 0.05 * hash2(u, v)); // warm: the cool sky light otherwise reads it blue-grey
        ab.quad([c[0][0], y1, c[0][1]], [c[1][0], y1, c[1][1]], [c[2][0], y1, c[2][1]], [c[3][0], y1, c[3][1]], UP, cc, [c[0][0] / at8, c[0][1] / at8], [c[1][0] / at8, c[1][1] / at8], [c[2][0] / at8, c[2][1] / at8], [c[3][0] / at8, c[3][1] / at8]); return true;
      };
      for (let u = -66; u < 78; u += cs) for (let v = -52; v < -3; v += cs) { // coarse cells inside, 0.5 m cells along the pavement edge (no visible stair-steps)
        if (cell(u, v, cs, 0.9)) continue;
        for (let a = 0; a < cs; a += fine) for (let b = 0; b < cs; b += fine) cell(u + a, v + b, fine, 0.45);
      }
      mk(ab, stdMat({ map: tex.asphalt, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }), 'club-asphalt', null);
    }
    patch(gravel, [[-5, -halfD - 15], [27, -halfD - 15], [27, -halfD - 0.4], [-5, -halfD - 0.4]], tint(0xf6e8d2, 1));
    const gm = stdMat({ map: tex.gravel, roughness: 1, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    mk(gravel, gm, 'club-gravel', null);

    // dinghy park: north of the shed row (v ~ -29), a wooden fence on the south side, rows of dinghies on trolleys with masts
    const park = { u0: -22, u1: 24, v0: -47, v1: -33 };
    const slots = [], rows = 4, pitchU = 2.75, pitchV = 2.65;
    for (let rI = 0; rI < rows; rI++) for (let u = park.u0 + 1.6; u <= park.u1 - 1.2;) {   // the boats lie nose to tail along u: a Zest (3.9 m) takes a longer step than an Optimist (review: its bow and stern ran into the neighbours)
      const v = park.v0 + 1.6 + rI * pitchV, [x, y] = F.world(u, v), j = hash2(x, y), zest = j > 0.78;
      const step = zest ? 4.2 : pitchU; u += step;
      if (!landR(x, y, 1.6) || j < 0.1) continue; // a few gaps
      slots.push({ u: u - step, v, x, y, j, zest });
    }
    // ---- the boats (B3): boats/static.js models, one merged geometry per variant (hull + fittings), trolleys and racks as pieces; the shared tint material
    const statics = createStatics(); own({ dispose: () => statics.dispose() });
    const boatSlots = info.boatSlots = { statics: [], moorings: [], racks: [], groups: ['park', 'slipRamp'], park: { u0: park.u0, u1: park.u1, v0: park.v0, v1: park.v1 } };
    const ZERO = new Float32Array(16); ZERO[15] = 1;
    /** A hideable static boat or rack: `parts` = the instances it owns ({mesh, idx, base}); setHidden writes a zero-scale matrix (or the base one back) and flags the mesh. */
    const staticRec = (grp, id, x, y, heading, L, B) => {
      const rec = { id, grp, x, y, heading, L, B, boat: { L, B }, parts: [], hidden: false,
        setHidden(h) { h = !!h; if (h === rec.hidden) return; rec.hidden = h; for (const p of rec.parts) { p.mesh.instanceMatrix.array.set(h ? ZERO : p.base, p.idx * 16); p.mesh.instanceMatrix.needsUpdate = true; } } };
      boatSlots.statics.push(rec); return rec;
    };
    const attach = (rec, mesh, idx) => { rec.parts.push({ mesh, idx, base: Float32Array.from(mesh.instanceMatrix.array.subarray(idx * 16, idx * 16 + 16)) }); };
    // sort nearest the clubhouse first so the preset's count keeps the useful ones
    slots.sort((a, b) => Math.hypot(a.x - club.x, a.y - club.y) - Math.hypot(b.x - club.x, b.y - club.y));
    // white / pale hulls with the odd blue or red accent (a park of club boats is mostly white from above)
    const HULL = [0xf2f4f6, 0xe9ecef, 0xf5f5f0, 0xe4e8ec, 0xf2f4f6, 0xdfe8f0, 0xf2f4f6, 0xeceff2, 0xd8e4f2, 0xf2f4f6, 0xe9ecef, 0xcfdcec];
    const hullColor = j => j > 0.955 ? 0x2d6fd0 : j > 0.915 ? 0xd23a2c : HULL[Math.floor(j * 977) % HULL.length];
    boatSlots.hullColor = hullColor;
    const EY = new THREE.Euler(0, 0, 0, 'YXZ'), TROLLEY_Y = -SG.trolley;   // the hull origin stands this far above the ground on a trolley (the wheels reach -0.43 below it)
    /** Registers an InstancedMesh of the boats: shared material, white tint unless colours are given, thinned by preset through `ord` (indices into the source list, increasing). */
    const instMesh = (kind, variant, name, n, colors) => {
      const im = new THREE.InstancedMesh(statics.full(kind, variant), statics.material, n);
      im.name = name; im.userData.cull = true; im.castShadow = false; im.receiveShadow = false;
      for (let k = 0; k < n; k++) im.setColorAt(k, colors ? colors[k] : WHITE);
      group.add(im); tiered.push({ obj: im, tier: 'prop' });
      return im;
    };
    const finish = im => { im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; };
    /** Instanced boats on trolleys for a list of {x, y, j, zest, yaw?, gy?}: Optimists (rigged: mast + furled sail, or covered) and Zests, each on a trolley; name suffix keeps the meshes apart;
     *  opts.grp is the policy group of the hideable records ('park' or 'slipRamp'). */
    addDinghies = (list, suffix, high, med, opts) => {
      const yawOf = s => (s.yaw !== undefined ? s.yaw : -club.rot * Math.PI / 180 + 1.5708 + (s.j - 0.5) * 0.12);
      { // B3 review: no two static footprints overlap (a Zest is 3.9 m long, longer than the row pitch): greedy in list order against the boats and racks already placed and the ones kept so far
        const keep = [], fpOf = s => ({ x: s.x, y: s.y, h: -yawOf(s), L: s.zest ? 3.9 : 2.6, B: s.zest ? 1.5 : 1.3 });
        for (const s of list) { const f = fpOf(s); if (boatSlots.statics.some(r => footClash(f, r, 0.02)) || keep.some(k => footClash(f, fpOf(k), 0.02))) continue; keep.push(s); }
        list.length = 0; for (const k of keep) list.push(k);
      }
      if (!list.length) return;
      const grp = (opts && opts.grp) || 'park', N = list.length;
      const kindOf = s => (s.zest ? 'zest' : hash2(s.x * 1.7, s.y * 0.3) < 0.35 ? 'fit' : 'opti');
      const sets = { opti: [], fit: [], zest: [] };
      list.forEach((s, k) => sets[kindOf(s)].push(k));
      const defs = { opti: ['opti', 0, 'dinghies-opti'], fit: ['opti', 2, 'dinghies-opti-fit'], zest: ['zest', 0, 'dinghies-zest'] };
      const trol = instMesh('trolley', 0, 'dinghy-trolleys' + suffix, N, null);
      const meshes = [], recs = list.map((s, k) => {
        const yaw = yawOf(s);
        const rec = staticRec(grp, grp + ':' + suffix + k, s.x, s.y, -yaw, s.zest ? 3.9 : 2.6, s.zest ? 1.5 : 1.3); rec.zest = !!s.zest; rec.ground = s.gy !== undefined ? s.gy : BASE + GY;
        return rec;
      });
      const cols = {}; for (const key in sets) cols[key] = sets[key].map(k => C(hullColor(list[k].j)));
      for (const key in sets) {
        if (!sets[key].length) continue;
        const [kind, variant, nm] = defs[key], im = instMesh(kind, variant, nm + suffix, sets[key].length, cols[key]);
        sets[key].forEach((k, q) => {
          const s = list[k], yaw = -recs[k].heading, gy = recs[k].ground + TROLLEY_Y;
          EY.set(s.pitch || 0, yaw, 0); Q4.setFromEuler(EY); P4.set(s.x, gy, s.y); S4.set(1, 1, 1); M4.compose(P4, Q4, S4); im.setMatrixAt(q, M4);
          attach(recs[k], im, q);
        });
        finish(im); meshes.push({ mesh: im, ord: sets[key] });
      }
      list.forEach((s, k) => {
        const yaw = -recs[k].heading, gy = recs[k].ground + TROLLEY_Y;
        EY.set(s.pitch || 0, yaw, 0); Q4.setFromEuler(EY); P4.set(s.x, gy, s.y); S4.set(s.zest ? 1.2 : 1, 1, s.zest ? 1.5 : 1); M4.compose(P4, Q4, S4); trol.setMatrixAt(k, M4); trol.setColorAt(k, WHITE);
        attach(recs[k], trol, k);
        placements.push({ kind: 'dinghy', x: s.x, z: s.y });
      });
      finish(trol); meshes.push({ mesh: trol, ord: list.map((s, k) => k) });
      for (const m of meshes) counted.push({ mesh: m.mesh, total: m.ord.length, ord: m.ord, of: N, high: high || 1, med: med || 0.5 });
      info.dinghies += N;
    };
    // ---- two steel racks of keel-up Optimists along the park's fence side (3 tiers, 8 m, 5 boats a tier); they replace only the trolley slots they would collide with
    {
      const RACK_BAYS = 5, BAY = 1.6, TIER = 0.7, TIERS = 3, RL = RACK_BAYS * BAY, RD = 2.5, vR = park.v1 - 1.9;
      const ux = F.world(1, 0), u0w = F.world(0, 0), uvx = ux[0] - u0w[0], uvz = ux[1] - u0w[1], yawR = Math.atan2(-uvz, uvx);   // local +X along the club's u axis
      const racks = [];
      for (const uc of [-11.5, 5.5]) {
        const cs = [[-RL / 2, -RD / 2], [RL / 2, -RD / 2], [RL / 2, RD / 2], [-RL / 2, RD / 2]].map(p => F.world(uc + p[0], vR + p[1]));
        if (cs.every(p => landR(p[0], p[1], 0.4))) racks.push({ u: uc, v: vR, c: F.world(uc, vR) });
      }
      for (let i = slots.length - 1; i >= 0; i--) { const s = slots[i]; if (racks.some(r => Math.abs(s.u - r.u) < RL / 2 + 1.5 && Math.abs(s.v - r.v) < RD / 2 + 1.5)) { slots.splice(i, 1); } }
      const nUnits = racks.length * TIERS * RACK_BAYS;
      if (nUnits) {
        const rackM = instMesh('rack', 0, 'dinghy-racks', nUnits, null), boatC = [];
        const rm = [];
        racks.forEach((r, ri) => {
          const rec = staticRec('park', 'rack:' + ri, r.c[0], r.c[1], Math.PI / 2 - yawR, RL, RD); rec.rack = true;
          boatSlots.racks.push({ x: r.c[0], y: r.c[1], u: r.u, v: r.v, L: RL, D: RD, tiers: TIERS, bays: RACK_BAYS, rec });
          rm.push({ rec, ri });
        });
        const hullCols = []; let ci = 0;
        for (const { ri } of rm) for (let t = 0; t < TIERS; t++) for (let b = 0; b < RACK_BAYS; b++) hullCols.push(C(hullColor(hash2(ri * 31 + t * 7 + 1.3, b * 5 + 0.7))));
        const boatM = instMesh('opti', 1, 'dinghy-racks-boats', nUnits, hullCols);
        let k = 0;
        for (const { rec, ri } of rm) {
          const r = racks[ri];
          for (let t = 0; t < TIERS; t++) for (let b = 0; b < RACK_BAYS; b++, k++) {
            const [x, y] = F.world(r.u + (b - (RACK_BAYS - 1) / 2) * BAY, r.v), jit = (hash2(x * 3.1, y * 2.3) - 0.5) * 0.05;
            E4.set(0, yawR, 0); Q4.setFromEuler(E4); P4.set(x, BASE + GY + t * TIER, y); S4.set(BAY / 1.32, TIER / 0.6, 1); M4.compose(P4, Q4, S4); rackM.setMatrixAt(k, M4); attach(rec, rackM, k);
            E4.set(0, yawR + jit, 0); Q4.setFromEuler(E4); P4.set(x, BASE + GY + t * TIER + 0.07, y); S4.set(1, 1, 1); M4.compose(P4, Q4, S4); boatM.setMatrixAt(k, M4); attach(rec, boatM, k);
            placements.push({ kind: 'dinghy', x, z: y });
          }
        }
        finish(rackM); finish(boatM);
        const ord = Array.from({ length: nUnits }, (_, i) => i);
        counted.push({ mesh: rackM, total: nUnits, ord, of: nUnits, high: 1, med: 14 / 30 }); counted.push({ mesh: boatM, total: nUnits, ord, of: nUnits, high: 1, med: 14 / 30 });
        info.racks = racks.length; info.rackBoats = nUnits;
      }
    }
    addDinghies(slots, '');

    // fence: wooden board panels on posts with concrete block feet along the south and west sides of the park (the shed side)
    const fenceB = new Buf(true), fpost = P.paint, fb = (u0, v0, u1, v1) => {
      const a = F.world(u0, v0), b = F.world(u1, v1), L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 2.4)), dx = (b[0] - a[0]) / L, dz = (b[1] - a[1]) / L, nx = dz, nz = -dx;
      const rail = (p0, p1, y0, y1, col) => { for (const s of [1, -1]) fpost.quad([p0[0] + nx * 0.075 * s, y0, p0[1] + nz * 0.075 * s], [p1[0] + nx * 0.075 * s, y0, p1[1] + nz * 0.075 * s], [p1[0] + nx * 0.075 * s, y1, p1[1] + nz * 0.075 * s], [p0[0] + nx * 0.075 * s, y1, p0[1] + nz * 0.075 * s], [nx * s, 0, nz * s], col); fpost.quad([p0[0] - nx * 0.075, y1, p0[1] - nz * 0.075], [p1[0] - nx * 0.075, y1, p1[1] - nz * 0.075], [p1[0] + nx * 0.075, y1, p1[1] + nz * 0.075], [p0[0] + nx * 0.075, y1, p0[1] + nz * 0.075], UP, col); };
      for (let i = 0; i < n; i++) {
        const p0 = [a[0] + dx * L * i / n, a[1] + dz * L * i / n], p1 = [a[0] + dx * L * (i + 1) / n, a[1] + dz * L * (i + 1) / n];
        if (!landR((p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2, 0.8)) continue;
        const yb = LAND_Y + 0.15, yt = LAND_Y + 1.45, k = 0.9 + 0.2 * hash2(p0[0], p0[1]);
        for (const s of [1, -1]) fenceB.quad([p0[0] + nx * 0.03 * s, yb, p0[1] + nz * 0.03 * s], [p1[0] + nx * 0.03 * s, yb, p1[1] + nz * 0.03 * s], [p1[0] + nx * 0.03 * s, yt, p1[1] + nz * 0.03 * s], [p0[0] + nx * 0.03 * s, yt, p0[1] + nz * 0.03 * s], [nx * s, 0, nz * s], tint(0xffffff, k), [0, 0], [L / n, 0], [L / n, 1.3], [0, 1.3]);
        rail(p0, p1, yb + 0.22, yb + 0.34, C(0x4c3e30)); rail(p0, p1, yt - 0.34, yt - 0.22, C(0x4c3e30)); rail(p0, p1, yt, yt + 0.09, C(0x5d4b3a)); // two cross rails and a top cap rail
        frameBox(fpost, p0[0] - 0.08, p0[0] + 0.08, yb - 0.1, yt + 0.22, p0[1] - 0.08, p0[1] + 0.08, C(0x554535));
        frameBox(fpost, p0[0] - 0.11, p0[0] + 0.11, yt + 0.22, yt + 0.27, p0[1] - 0.11, p0[1] + 0.11, C(0x3a2f25)); // post cap
        if (i % 2 === 0) frameBox(fpost, p0[0] - 0.35, p0[0] + 0.35, LAND_Y, LAND_Y + 0.38, p0[1] - 0.2, p0[1] + 0.2, C(0xa6a49e)); // concrete block feet
        placements.push({ kind: 'fence', x: p0[0], z: p0[1] });
      }
    };
    fb(park.u0, park.v1 + 0.5, park.u1, park.v1 + 0.5); fb(park.u0, park.v0 - 0.5, park.u0, park.v1 + 0.5); fb(park.u1, park.v0 - 0.5, park.u1, park.v1 + 0.5);
    mk(fenceB, (() => { const s = stdMat({ map: tex.fence, roughness: 0.95 }); s.side = THREE.DoubleSide; return s; })(), 'club-fence', 'prop');

    // flagpoles with club flags (two tall poles by the shed row, a small one at the slip), beach flags by the slip and the parking
    const poleB = P.steel, flagB = new Buf(true), bladeB = P.blades, wind = Math.PI * 0.75;
    const flagpole = (x, y, h, big) => {
      if (!landR(x, y, 0.8)) return;
      cyl(poleB, x, y, LAND_Y, LAND_Y + h, big ? 0.07 : 0.045, 8, C(0xdfe3e6), true); cyl(poleB, x, y, LAND_Y + h, LAND_Y + h + 0.16, 0.1, 8, C(0xd6b63a), true);
      const L = big ? 2.6 : 1.5, Hh = L * 0.62, dx = Math.cos(wind), dz = Math.sin(wind), top = LAND_Y + h - 0.12;
      const segs = 5;
      for (let i = 0; i < segs; i++) { const t0 = i / segs, t1 = (i + 1) / segs, w0 = Math.sin(t0 * 5) * 0.1 * t0, w1 = Math.sin(t1 * 5) * 0.1 * t1, nx = -dz, nz = dx;
        const p = (t, w, hh) => [x + dx * L * t + nx * w, top - hh, y + dz * L * t + nz * w];
        two(flagB, p(t0, w0, Hh), p(t1, w1, Hh), p(t1, w1, 0), p(t0, w0, 0), [nx, 0, nz], WHITE, [t0, 0], [t1, 0], [t1, 1], [t0, 1]); }
      placements.push({ kind: 'flagpole', x, z: y });
    };
    for (const [u, v, h, big] of [[-3.5, -23.5, 9, true], [11, -24.5, 8, true], [-22, -12, 6, false]]) { const [x, y] = F.world(u, v); flagpole(x, y, h, big); }
    const blade = (x, y, lean) => {
      if (!landR(x, y, 0.8)) return;
      const h = 3.2, tw = 0.62, dx = Math.cos(wind + lean), dz = Math.sin(wind + lean);
      cyl(poleB, x, y, LAND_Y, LAND_Y + h, 0.025, 5, C(0x30343a), false);
      const nx = -dz, nz = dx; // flag plane contains the pole axis and the downwind direction
      const top = LAND_Y + h, bot = LAND_Y + 0.55, W0 = tw;
      for (let i = 0; i < 6; i++) { const t0 = i / 6, t1 = (i + 1) / 6, y0 = bot + (top - bot) * t0, y1 = bot + (top - bot) * t1, w0 = W0 * (1 - 0.35 * t0) * 0.5 + 0.05, w1 = W0 * (1 - 0.35 * t1) * 0.5 + 0.05; // a teardrop that tapers to the top
        two(bladeB, [x + dx * 0.0, y0, y + dz * 0.0], [x + dx * w0 * 2, y0, y + dz * w0 * 2], [x + dx * w1 * 2, y1, y + dz * w1 * 2], [x, y1, y], [nx, 0, nz], WHITE, [0, t0], [1, t0], [1, t1], [0, t1]); }
      placements.push({ kind: 'beachflag', x, z: y });
    };
    if (club) {
      for (const [u, v, ln] of [[10.5, -halfD - 1.2, 0.2], [-1.5, -halfD - 1.0, -0.2]]) { const [x, y] = F.world(u, v); blade(x, y, ln); }
    }
    mk(flagB, (() => { const s = stdMat({ map: own(flagTexture()), roughness: 0.8 }); return s; })(), 'club-flags', 'prop');

    // bicycles and the low steel rail in front of the clubhouse door groups
    const bikeG = new Buf(false), bc = C(0x2b2e33);
    for (const sx of [-0.55, 0.55]) for (let a = 0; a < 12; a++) { const a0 = a * 0.5236, a1 = (a + 1) * 0.5236; bikeG.quad([0.0, 0.34 + Math.sin(a0) * 0.34, sx + Math.cos(a0) * 0.34], [0.0, 0.34 + Math.sin(a1) * 0.34, sx + Math.cos(a1) * 0.34], [0.03, 0.34 + Math.sin(a1) * 0.34, sx + Math.cos(a1) * 0.34], [0.03, 0.34 + Math.sin(a0) * 0.34, sx + Math.cos(a0) * 0.34], [1, 0, 0], C(0x15161a)); }
    frameBox(bikeG, 0, 0.03, 0.34, 0.9, -0.55, 0.0, bc); frameBox(bikeG, 0, 0.03, 0.66, 0.72, -0.55, 0.5, bc); frameBox(bikeG, -0.2, 0.2, 0.9, 0.94, -0.62, -0.5, bc); frameBox(bikeG, -0.2, 0.2, 0.96, 1.04, 0.5, 0.6, bc);
    const bikes = [[-6.5, -halfD - 0.9, 0.2], [-5.9, -halfD - 0.9, 0.0], [-5.3, -halfD - 0.9, 0.3], [13.2, -halfD - 0.9, 0.1], [13.8, -halfD - 0.9, 0.3], [-1.0, -halfD - 1.0, 0.0]];
    const bikeI = new THREE.InstancedMesh(own(bikeG.geometry()), stdMat({ roughness: 0.5, metalness: 0.3 }), bikes.length); bikeI.name = 'bikes'; bikeI.frustumCulled = false;
    bikes.forEach(([u, v, jj], k) => { const [x, y] = F.world(u, v); E4.set(0, -club.rot * Math.PI / 180 + (k % 2 ? 0.0 : 0.15) + jj, 0); Q4.setFromEuler(E4); P4.set(x, BASE + GY, y); S4.set(1, 1, 1); M4.compose(P4, Q4, S4); bikeI.setMatrixAt(k, M4); bikeI.setColorAt(k, C([0xc7d22a, 0x8a8e94, 0x2a6fd0, 0xd04a2a, 0x2b2e33, 0x6a6e74][k % 6])); placements.push({ kind: 'bike', x, z: y }); });
    bikeI.instanceMatrix.needsUpdate = true; group.add(bikeI); tiered.push({ obj: bikeI, tier: 'fine' }); own(bikeI.material);
    // parked cars on the gravel in front of the clubhouse (two simple shapes, nose to the building, instanced)
    {
      const carG = new Buf(false), body = WHITE, glassC = C(0x1d242b), tyre = C(0x141416), cl = 4.3, cw = 1.8;
      frameBox(carG, -cl / 2, cl / 2, 0.32, 0.86, -cw / 2, cw / 2, body); // lower body
      frameBox(carG, -cl / 2 + 0.05, cl / 2 - 0.05, 0.2, 0.34, -cw / 2 + 0.05, cw / 2 - 0.05, C(0x24262a)); // sill / bumpers
      carG.quad([-1.05, 0.86, -0.8], [0.95, 0.86, -0.8], [0.45, 1.4, -0.72], [-0.7, 1.4, -0.72], [0, 0, -1], glassC); carG.quad([-1.05, 0.86, 0.8], [0.95, 0.86, 0.8], [0.45, 1.4, 0.72], [-0.7, 1.4, 0.72], [0, 0, 1], glassC); // cabin side glass
      carG.quad([0.95, 0.86, -0.8], [0.95, 0.86, 0.8], [0.45, 1.4, 0.72], [0.45, 1.4, -0.72], [0.8, 0.5, 0], glassC); carG.quad([-1.05, 0.86, -0.8], [-1.05, 0.86, 0.8], [-0.7, 1.4, 0.72], [-0.7, 1.4, -0.72], [-0.8, 0.5, 0], glassC); // windscreen / rear window
      carG.quad([-0.7, 1.4, -0.72], [0.45, 1.4, -0.72], [0.45, 1.4, 0.72], [-0.7, 1.4, 0.72], UP, body);
      for (const sz of [-1, 1]) for (const wx of [-1.35, 1.3]) for (let a = 0; a < 10; a++) { const a0 = a * 0.6283, a1 = (a + 1) * 0.6283, zz = sz * (cw / 2 + 0.01); carG.tri([wx, 0.33, zz], [wx + Math.cos(a0) * 0.33, 0.33 + Math.sin(a0) * 0.33, zz], [wx + Math.cos(a1) * 0.33, 0.33 + Math.sin(a1) * 0.33, zz], [0, 0, sz], tyre, tyre, tyre); }
      const cars = [[2.6, -halfD - 6.2, 0.04, 0xb9bec4], [5.4, -halfD - 6.4, -0.05, 0x1f3f6b], [17.5, -halfD - 8.6, 0.03, 0x8b2a25], [21.2, -halfD - 12.4, 3.1, 0xd9dbd8]];
      const carI = new THREE.InstancedMesh(own(carG.geometry()), stdMat({ roughness: 0.35, metalness: 0.45 }), cars.length); carI.name = 'club-cars'; carI.userData.cull = true;
      cars.forEach(([u, v, jj, col], k) => { const [x, y] = F.world(u, v); E4.set(0, -club.rot * Math.PI / 180 - 1.5708 + jj, 0); Q4.setFromEuler(E4); P4.set(x, BASE + GY, y); S4.set(1, 1, 1); M4.compose(P4, Q4, S4); carI.setMatrixAt(k, M4); carI.setColorAt(k, C(col)); placements.push({ kind: 'car', x, z: y }); });
      carI.instanceMatrix.needsUpdate = true; if (carI.instanceColor) carI.instanceColor.needsUpdate = true; group.add(carI); tiered.push({ obj: carI, tier: 'prop' }); own(carI.material);
    }
    const rail = P.steel, rc2 = C(0x7a8087);
    for (const [ua, ub] of [[-9.0, -3.0], [8.5, 16.0]]) { const n = Math.round((ub - ua) / 1.4); for (let i = 0; i <= n; i++) { const [x, y] = F.world(ua + (ub - ua) * i / n, -halfD - 1.5); frameBox(rail, x - 0.025, x + 0.025, LAND_Y, LAND_Y + 0.7, y - 0.025, y + 0.025, rc2); }
      const a = F.world(ua, -halfD - 1.5), b = F.world(ub, -halfD - 1.5); for (const hh of [0.35, 0.68]) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]), dx = (b[0] - a[0]) / L * 0.0, nz = 0.02; rail.quad([a[0], LAND_Y + hh, a[1] - 0.02], [b[0], LAND_Y + hh, b[1] - 0.02], [b[0], LAND_Y + hh + 0.04, b[1] - 0.02], [a[0], LAND_Y + hh + 0.04, a[1] - 0.02], [0, 0, -1], rc2); rail.quad([a[0], LAND_Y + hh + 0.04, a[1] - 0.02], [b[0], LAND_Y + hh + 0.04, b[1] - 0.02], [b[0], LAND_Y + hh + 0.04, a[1] + 0.02], [a[0], LAND_Y + hh + 0.04, a[1] + 0.02], UP, rc2); } }
  }

  // ---- slip area: the barrel sauna, picnic tables, dinghy trolleys, beach flags (a gravel yard left of the ramp, looking down it)
  if (slipData && slipData.ring) {
    const { ring, hd } = slipData, dx = Math.sin(hd), dz = -Math.cos(hd), lx = dz, lz = -dx, ts = ring.map(p => p[0] * dx + p[1] * dz), t0 = Math.min(...ts), t1 = Math.max(...ts);
    const top = ring.filter((p, i) => ts[i] < t0 + (t1 - t0) * 0.5).reduce((a, p) => [a[0] + p[0] / 2, a[1] + p[1] / 2], [0, 0]);
    const RAMP_PITCH = -(slipData.slope || 0.073), rampY = slipData.rampY || (() => LAND_Y);   // surface height s metres down the drawn slab from its head
    info.slip = { slope: slipData.slope, top, dx, dz, lx, lz, rampY, aCoast: slipData.aCoast, ext: slipData.ext };
    const at = (a, b) => [top[0] + lx * a - dx * b, top[1] + lz * a - dz * b]; // a to the left of the ramp, b back from its top
    // sandy gravel yard
    const yardB = new Buf(true), yq = [at(5.5, -2), at(19, -2), at(19, 13), at(5.5, 13)].filter(Boolean), yt = 6;
    const y0 = GROUND_Y + 0.012;
    if (yq.every(p => landR(p[0], p[1], 0.5))) { yardB.quad([yq[0][0], y0, yq[0][1]], [yq[1][0], y0, yq[1][1]], [yq[2][0], y0, yq[2][1]], [yq[3][0], y0, yq[3][1]], UP, tint(0xe9ddc6, 1), [yq[0][0] / yt, yq[0][1] / yt], [yq[1][0] / yt, yq[1][1] / yt], [yq[2][0] / yt, yq[2][1] / yt], [yq[3][0] / yt, yq[3][1] / yt]); }
    mk(yardB, stdMat({ map: tex.gravel, roughness: 1, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }), 'club-yard', null);
    const sx = at(11, 5), sauna = new Buf(false), sa = Math.atan2(dz, dx);
    if (landR(sx[0], sx[1], 2)) {
      // a barrel sauna: timber staves in mixed dark tones with steel hoops, timber end caps (glazed door on the deck end, small window at the back), chimney, plank deck and steps, timber cradles
      const L = 3.6, R = 1.3, seg = 20, cy = LAND_Y + 0.62 + R, A = [Math.cos(sa + 1.5708), Math.sin(sa + 1.5708)], N = [Math.cos(sa), Math.sin(sa)], RS = mul(9);
      const pt = (a, s, r) => [sx[0] + A[0] * s + N[0] * Math.cos(a) * (r || R), cy + Math.sin(a) * (r || R), sx[1] + A[1] * s + N[1] * Math.cos(a) * (r || R)];
      const woods = [0x7a5c3e, 0x62492f, 0x8a6a46, 0x55432f, 0x6d5a45, 0x5c4630];
      for (let i = 0; i < seg; i++) {
        const a0 = i / seg * 6.2832, a1 = (i + 1) / seg * 6.2832, am = (a0 + a1) / 2, n = [N[0] * Math.cos(am), Math.sin(am), N[1] * Math.cos(am)], k = C(woods[(i * 7 + (i % 3)) % woods.length]);
        sauna.quad(pt(a0, -L / 2), pt(a0, L / 2), pt(a1, L / 2), pt(a1, -L / 2), n, k);
        for (const sh of [-0.38, -0.12, 0.12, 0.38]) { const q0 = pt(a0, sh * L, R + 0.025), q1 = pt(a1, sh * L, R + 0.025), q2 = pt(a1, sh * L + 0.07, R + 0.025), q3 = pt(a0, sh * L + 0.07, R + 0.025); sauna.quad(q0, q1, q2, q3, n, C(0x6a7077)); } // steel hoops
      }
      const ob = (cx, cz, hu, hv, y0, y1, col) => { // an oriented box: half extent hu along the barrel axis, hv along the ramp direction
        const c = (i, j) => [cx + A[0] * hu * i + N[0] * hv * j, cz + A[1] * hu * i + N[1] * hv * j], q = [c(-1, -1), c(1, -1), c(1, 1), c(-1, 1)];
        sauna.quad([q[0][0], y1, q[0][1]], [q[1][0], y1, q[1][1]], [q[2][0], y1, q[2][1]], [q[3][0], y1, q[3][1]], UP, col);
        [[0, 1, [0, -1]], [1, 2, [1, 0]], [2, 3, [0, 1]], [3, 0, [-1, 0]]].forEach(([i, j, w]) => sauna.quad([q[i][0], y0, q[i][1]], [q[j][0], y0, q[j][1]], [q[j][0], y1, q[j][1]], [q[i][0], y1, q[i][1]], [A[0] * w[0] + N[0] * w[1], 0, A[1] * w[0] + N[1] * w[1]], col));
      };
      for (const s of [-1, 1]) { // end caps: vertical boards (a fan of quads) with the door / window
        const c = pt(0, s * L / 2, 0), wd = C(s > 0 ? 0x70583c : 0x624c34), nrm = [A[0] * s, 0, A[1] * s];
        for (let i = 0; i < seg; i++) { const a0 = i / seg * 6.2832, a1 = (i + 1) / seg * 6.2832; sauna.tri([c[0], cy, c[2]], pt(a0, s * L / 2), pt(a1, s * L / 2), nrm, wd, wd, wd); }
        const bw = 0.16, off = 0.012; for (let bx = -R + 0.1; bx < R - 0.05; bx += bw) { const hh = Math.sqrt(Math.max(0, R * R - bx * bx)) - 0.04; const p0 = [c[0] + N[0] * bx + A[0] * s * off, cy - hh, c[2] + N[1] * bx + A[1] * s * off], p1 = [p0[0], cy + hh, p0[2]]; const pe = [p0[0] + N[0] * 0.02, cy - hh, p0[2] + N[1] * 0.02], pf = [pe[0], cy + hh, pe[2]]; sauna.quad(p0, pe, pf, p1, nrm, C(0x1e1913)); } // board gaps
        if (s > 0) { // glazed door and frame
          const d0 = -0.42, d1 = 0.42, yb = LAND_Y + 0.55, yt = cy + 0.5, f = (u, y) => [c[0] + N[0] * u + A[0] * (0.03), y, c[2] + N[1] * u + A[1] * 0.03];
          sauna.quad(f(d0 - 0.07, yb), f(d1 + 0.07, yb), f(d1 + 0.07, yt + 0.07), f(d0 - 0.07, yt + 0.07), nrm, C(0x241d17));
          const g2 = (u, y) => [c[0] + N[0] * u + A[0] * 0.045, y, c[2] + N[1] * u + A[1] * 0.045];
          sauna.quad(g2(d0, yb + 0.1), g2(d1, yb + 0.1), g2(d1, yt - 0.1), g2(d0, yt - 0.1), nrm, C(0x7fa0b6));
          sauna.quad(g2(-0.02, yb + 0.1), g2(0.02, yb + 0.1), g2(0.02, yt - 0.1), g2(-0.02, yt - 0.1), nrm, C(0x241d17)); // mullion
          sauna.quad(g2(0.28, cy - 0.15), g2(0.35, cy - 0.15), g2(0.35, cy + 0.1), g2(0.28, cy + 0.1), nrm, C(0xc9ccd0)); // handle
        } else { const g2 = (u, y) => [c[0] + N[0] * u + A[0] * -0.045, y, c[2] + N[1] * u + A[1] * -0.045]; sauna.quad(g2(-0.3, cy - 0.2), g2(0.3, cy - 0.2), g2(0.3, cy + 0.35), g2(-0.3, cy + 0.35), nrm, C(0x7fa0b6)); }
      }
      cyl(sauna, sx[0] - A[0] * 0.9 + N[0] * 0.15, sx[1] - A[1] * 0.9 + N[1] * 0.15, cy + R - 0.15, cy + R + 0.95, 0.1, 8, C(0x2a2c30), true); cyl(sauna, sx[0] - A[0] * 0.9 + N[0] * 0.15, sx[1] - A[1] * 0.9 + N[1] * 0.15, cy + R + 0.95, cy + R + 1.02, 0.15, 8, C(0x1a1b1e), true); // chimney with a cap
      const deckC = [sx[0] + A[0] * (L / 2 + 1.0), sx[1] + A[1] * (L / 2 + 1.0)], dy = LAND_Y + 0.45;
      ob(deckC[0], deckC[1], 1.0, 1.35, LAND_Y, dy, C(0x8f7653)); // plank deck
      for (let i = 0; i < 11; i++) { const t = -1.3 + i * 0.26, c1 = [deckC[0] + N[0] * t, deckC[1] + N[1] * t]; sauna.quad([c1[0] - A[0], dy + 0.004, c1[1] - A[1]], [c1[0] + A[0], dy + 0.004, c1[1] + A[1]], [c1[0] + A[0] + N[0] * 0.02, dy + 0.004, c1[1] + A[1] + N[1] * 0.02], [c1[0] - A[0] + N[0] * 0.02, dy + 0.004, c1[1] - A[1] + N[1] * 0.02], UP, C(0x4a3c2c)); } // joints between the planks
      ob(sx[0] + A[0] * (L / 2 + 2.25), sx[1] + A[1] * (L / 2 + 2.25), 0.3, 0.8, LAND_Y, LAND_Y + 0.22, C(0x7f6848)); // step
      for (const s of [-1, 1]) ob(sx[0] + A[0] * s * L * 0.34, sx[1] + A[1] * s * L * 0.34, 0.14, 1.0, LAND_Y, cy - R * 0.7, C(0x4a4036)); // timber cradles
      ob(sx[0], sx[1], L / 2 + 0.1, 0.25, LAND_Y, LAND_Y + 0.62, C(0x4a4036)); // the skid beam under the barrel
      placements.push({ kind: 'sauna', x: sx[0], z: sx[1] });
    }
    mk(sauna, (() => { const s = stdMat({ roughness: 0.9 }); s.side = THREE.DoubleSide; return s; })(), 'club-sauna', 'prop');
    // picnic tables and a few empty dinghy trolleys beside the sauna and along the ramp top
    const wood = P.paint, wc = C(0x8a6e50);
    for (const [a, b, yaw] of [[7.5, 8.5, 0.2], [14.5, 8.5, -0.1]]) {
      const p = at(a, b); if (!landR(p[0], p[1], 1.4)) continue; const c = Math.cos(yaw + sa), s2 = Math.sin(yaw + sa);
      const T = (lu, lv) => [p[0] + c * lu - s2 * lv, p[1] + s2 * lu + c * lv];
      for (const [u0, u1, v0, v1, y0, y1] of [[-1.0, 1.0, -0.4, 0.4, 0.74, 0.8], [-1.0, 1.0, -0.95, -0.55, 0.43, 0.47], [-1.0, 1.0, 0.55, 0.95, 0.43, 0.47]]) { const a0 = T(u0, v0), a1 = T(u1, v1); wood.quad([a0[0], LAND_Y + y1, a0[1]], [T(u1, v0)[0], LAND_Y + y1, T(u1, v0)[1]], [a1[0], LAND_Y + y1, a1[1]], [T(u0, v1)[0], LAND_Y + y1, T(u0, v1)[1]], UP, wc); for (const [uu, vv] of [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]) { const q = T(uu, vv); wood.quad([q[0], LAND_Y + y0, q[1]], [q[0] + 0.03, LAND_Y + y1, q[1]], [q[0] + 0.03, LAND_Y + y1, q[1] + 0.03], [q[0], LAND_Y + y0, q[1] + 0.03], [0, 0, 1], wc); } }
      cyl(wood, T(-0.8, 0)[0], T(-0.8, 0)[1], LAND_Y, LAND_Y + 0.74, 0.04, 5, C(0x5a4630), false); cyl(wood, T(0.8, 0)[0], T(0.8, 0)[1], LAND_Y, LAND_Y + 0.74, 0.04, 5, C(0x5a4630), false);
      placements.push({ kind: 'table', x: p[0], z: p[1] });
    }
    { // dinghies on trolleys parked at the head of the ramp (the same instanced boats as the park; the clash filter drops any that would stand in a park row or a rack)
      const list = [];
      for (const [a, b, yaw] of [[3.8, 8, 0.3], [7.8, 13, 1.2], [-6, 12, -0.5], [-6, 5.5, 0.9]]) {
        const p = at(a, b); if (!landR(p[0], p[1], 1.9)) continue;
        list.push({ x: p[0], y: p[1], j: hash2(p[0], p[1]), zest: false, yaw });
      }
      if (addDinghies) { addDinghies(list, '-slip', 1, 1); for (const q of list) placements.push({ kind: 'trolley', x: q.x, z: q.y }); }
    }
    { // boats on and at the ramp (B3): two dinghies on trolleys on the slab at its water end (dry, bow to the water), a rigged dinghy half in the water at its foot and one rigged dinghy afloat alongside (the last two are moorings of the boat scenery)
      // the slab is cut into the quay and slopes down to the water: the two trolley boats stand on it (ground height rampY(s), pitched with it), the shore edge is found along the ramp axis
      const Lr = t1 - t0, pt = (lat, s) => at(lat, -s), ramp = [];
      let sEdge = 0; for (let s = 0; s < Lr + 12; s += 0.1) { const q = pt(0, s); if (!isLand(q[0], q[1])) break; sEdge = s; }
      for (const [lat, s, yw] of [[0.2, 2.4, 0.04], [-0.3, 6.0, -0.05]]) { const p = pt(lat, s); if (s > sEdge - 0.5 || !landR(p[0], p[1], 1.1)) continue; ramp.push({ x: p[0], y: p[1], j: hash2(p[0], p[1]), zest: false, yaw: -hd + yw, gy: rampY(s), pitch: RAMP_PITCH, s }); }
      if (addDinghies) { addDinghies(ramp, '-ramp', 1, 1, { grp: 'slipRamp' }); for (const q of ramp) placements.push({ kind: 'trolley', x: q.x, z: q.y }); }
      const bsl = info.boatSlots || (info.boatSlots = { statics: [], moorings: [], racks: [] });
      const piers = G.piers || [], inPoly = (x, y, poly) => { let c = false; for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) { const a = poly[i], b = poly[j]; if ((a[1] > y) !== (b[1] > y) && x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]) c = !c; } return c; };
      const onPier = (x, y) => piers.some(poly => poly && poly.length > 2 && inPoly(x, y, poly));
      const rect = (x, y, h, L, B) => { const fx = Math.sin(h), fy = -Math.cos(h), rx = Math.cos(h), ry = Math.sin(h); for (const a of [-L / 2 - 0.5, 0, L / 2 + 0.5]) for (const b of [-B / 2 - 0.5, 0, B / 2 + 0.5]) { const qx = x + fx * a + rx * b, qy = y + fy * a + ry * b; if (isLand(qx, qy) || onPier(qx, qy)) return false; } return true; };   // the hull plus half a metre all round is open water: not land, not a pontoon
      let half = null, afloat = null;
      for (let s = Math.max(sEdge + 0.6, (LAND_Y + 0.01 + 0.05) / (slipData.slope || 0.073)); s < sEdge + 9 && !half; s += 0.25) { const p = pt(0, s); if (rect(p[0], p[1], hd, 2.6, 1.3)) half = { x: p[0], y: p[1], s }; }   // on the slab where it dips under the water line
      for (let s = sEdge - 0.5; s < sEdge + 7 && !afloat; s += 0.5) for (const lat of [3.4, -3.4, 4.2, -4.2, 5, -5, 6, -6]) { const p = pt(lat, s); if (!afloat && rect(p[0], p[1], hd + 0.12, 2.6, 1.3) && (!half || Math.hypot(p[0] - half.x, p[1] - half.y) > 3.4)) afloat = { x: p[0], y: p[1] }; }
      // the dinghy that sits on its trolley half in the water: the rigged hull is drawn, the trolley (wheels and rails) is under the water line and not modelled (one draw call less)
      if (half) bsl.moorings.push({ id: 'slip-half-boat', grp: 'slip', idx: 1, kind: 'opti', variant: 0, L: 2.31, B: 1.13, x: half.x, y: half.y, heading: hd, hull: 0xf2f4f6, g: 0.7 });
      if (afloat) bsl.moorings.push({ id: 'slip-afloat', grp: 'slip', idx: 0, kind: 'opti', variant: 0, L: 2.31, B: 1.13, x: afloat.x, y: afloat.y, heading: hd + 0.12, hull: 0xdfe8f0, g: 0.9 });
      info.slipBoats = ramp.length + (half ? 1 : 0) + (afloat ? 1 : 0);
    }
    // two blade flags and a trolley rack at the ramp
    // (reuses the shared flag buffers by drawing small extra meshes)
    const flagB2 = P.blades, pole2 = P.steel;
    for (const [a, b] of [[3.2, 2.5], [-3.8, 2.0], [8.6, 1.0]]) {
      const p = at(a, b); if (!landR(p[0], p[1], 0.8)) continue; const h = 3.0, w = Math.PI * 0.75, ddx = Math.cos(w), ddz = Math.sin(w), nx = -ddz, nz = ddx;
      cyl(pole2, p[0], p[1], LAND_Y, LAND_Y + h, 0.025, 5, C(0x30343a), false);
      for (let i = 0; i < 6; i++) { const t0b = i / 6, t1b = (i + 1) / 6, yA = LAND_Y + 0.6 + (h - 0.6) * t0b, yB = LAND_Y + 0.6 + (h - 0.6) * t1b, wa = 0.6 * (1 - 0.35 * t0b), wb = 0.6 * (1 - 0.35 * t1b);
        two(flagB2, [p[0], yA, p[1]], [p[0] + ddx * wa, yA, p[1] + ddz * wa], [p[0] + ddx * wb, yB, p[1] + ddz * wb], [p[0], yB, p[1]], [nx, 0, nz], WHITE, [0, t0b], [1, t0b], [1, t1b], [0, t1b]); }
      placements.push({ kind: 'beachflag', x: p[0], z: p[1] });
    }
    // (the sides of the ramp are retaining walls of the slip mesh in scenery.js, where the slab is cut into the quay)
    // road markings: red no-bicycle rings on the asphalt beside the ramp top
    const marks = new Buf(false), red = C(0xc7352b);
    for (const [a, b] of [[-9, 4], [1, -3.5], [-4, -8]]) { const p = at(a, b); if (!landR(p[0], p[1], 1.0) || (Math.abs(a) < 2.8 && b < 1)) continue; const R2 = 0.85, seg = 20;   // (not on the slab)
      for (let i = 0; i < seg; i++) { const a0 = i / seg * 6.2832, a1 = (i + 1) / seg * 6.2832; marks.quad([p[0] + Math.cos(a0) * (R2 - 0.1), GROUND_Y + 0.02, p[1] + Math.sin(a0) * (R2 - 0.1)], [p[0] + Math.cos(a0) * R2, GROUND_Y + 0.02, p[1] + Math.sin(a0) * R2], [p[0] + Math.cos(a1) * R2, GROUND_Y + 0.02, p[1] + Math.sin(a1) * R2], [p[0] + Math.cos(a1) * (R2 - 0.1), GROUND_Y + 0.02, p[1] + Math.sin(a1) * (R2 - 0.1)], UP, red); }
      const d = 0.62; marks.quad([p[0] - d, GROUND_Y + 0.02, p[1] - 0.06], [p[0] + d, GROUND_Y + 0.02, p[1] - 0.06], [p[0] + d, GROUND_Y + 0.02, p[1] + 0.06], [p[0] - d, GROUND_Y + 0.02, p[1] + 0.06], UP, red); }
    mk(marks, stdMat({ roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -5, polygonOffsetUnits: -5 }), 'club-markings', 'fine');
  }

  // ======================================================================= jetties A / C / D: planks edging, bollards, mooring posts, ladders, life rings, lamps
  {
    const bits = P.paint, steel = P.steel, ringsJ = [], lampsJ = [], JD = ctx.JETTY_DECK;
    const bollardG = [];
    for (const j of G.jetties || []) {
      if (j.box || !jettyIds.has(j.id)) continue;
      const h = j.hdg * Math.PI / 180, dx = Math.sin(h), dz = -Math.cos(h), nx = -dz, nz = dx, hw = j.wid / 2;
      const P = (t, s, y) => [j.x + dx * t + nx * s, y, j.y + dz * t + nz * s];
      // edge rubbing boards both sides and a transverse end board
      for (const s of [-1, 1]) { const a = P(0, s * (hw - 0.05), JD + 0.01), b = P(j.len, s * (hw - 0.05), JD + 0.01); bits.quad([a[0] - nx * 0.05, JD + 0.1, a[2] - nz * 0.05], [b[0] - nx * 0.05, JD + 0.1, b[2] - nz * 0.05], [b[0] + nx * 0.05, JD + 0.1, b[2] + nz * 0.05], [a[0] + nx * 0.05, JD + 0.1, a[2] + nz * 0.05], UP, C(0x4a3a2a)); bits.quad([a[0] + nx * s * 0.05, JD + 0.0, a[2] + nz * s * 0.05], [b[0] + nx * s * 0.05, JD + 0.0, b[2] + nz * s * 0.05], [b[0] + nx * s * 0.05, JD + 0.1, b[2] + nz * s * 0.05], [a[0] + nx * s * 0.05, JD + 0.1, a[2] + nz * s * 0.05], [nx * s, 0, nz * s], C(0x4a3a2a)); }
      // mooring posts (black capped) every ~5 m on alternating sides, bollards between
      const n = Math.max(2, Math.round(j.len / 5));
      for (let k = 1; k <= n; k++) for (const s of [-1, 1]) { if ((k + (s > 0 ? 1 : 0)) % 2) continue; const p = P(j.len * k / n - 0.4, s * (hw - 0.12), 0); cyl(bits, p[0], p[2], JD, JD + 1.0, 0.07, 6, C(0x2e2a26), true); cyl(bits, p[0], p[2], JD + 1.0, JD + 1.08, 0.09, 6, C(0x15161a), true); placements.push({ kind: 'jetty-post', x: p[0], z: p[2], water: true }); }
      for (let k = 0; k < n; k++) { const p = P(j.len * (k + 0.5) / n, hw - 0.2, 0); cyl(bits, p[0], p[2], JD, JD + 0.22, 0.06, 6, C(0x23262b), true); }
      // steel ladder at the outer end (down the side), life ring post a third along, lamp at the end
      for (const s of [1]) { const p = P(j.len - 0.8, s * (hw + 0.02), 0); for (const o of [-0.18, 0.18]) { const px = p[0] + dx * o, pz = p[2] + dz * o; frameBox(steel, px - 0.015, px + 0.015, -1.2, JD + 0.9, pz - 0.015, pz + 0.015, C(0xb4bbc2)); } for (let r = 0; r < 7; r++) { const yy = JD - 0.1 - r * 0.28; frameBox(steel, p[0] - dx * 0.18 - 0.012, p[0] + dx * 0.18 + 0.012, yy, yy + 0.025, p[2] - dz * 0.18 - 0.012, p[2] + dz * 0.18 + 0.012, C(0xb4bbc2)); } placements.push({ kind: 'ladder', x: p[0], z: p[2], water: true }); }
      { const p = P(j.len * 0.38, -(hw - 0.22), 0); cyl(bits, p[0], p[2], JD, JD + 1.5, 0.045, 5, C(0xe9ebed), true); frameBox(bits, p[0] - 0.22, p[0] + 0.22, JD + 1.2, JD + 1.5, p[2] - 0.05, p[2] + 0.05, C(0xffffff)); ringsJ.push([p[0], JD + 1.38, p[2], Math.atan2(nx, nz)]); }
      { const p = P(j.len - 0.35, -(hw - 0.25), 0); cyl(bits, p[0], p[2], JD, JD + 2.6, 0.04, 6, C(0x2b2e33), true); frameBox(bits, p[0] - 0.14, p[0] + 0.14, JD + 2.6, JD + 2.68, p[2] - 0.14, p[2] + 0.14, C(0x1b1c1e)); lampsJ.push([p[0], JD + 2.5, p[2]]); }
    }
    for (const l of ringsJ) ringsAll.push({ p: [l[0], l[1], l[2]], yaw: l[3], jetty: true });
    if (lampsJ.length) { const lg = own(new THREE.SphereGeometry(0.15, 8, 6)), li = new THREE.InstancedMesh(lg, matStd({ color: 0xfff1c9, emissive: 0xffe6a0, emissiveIntensity: 0.9 }), lampsJ.length); lampsJ.forEach((p, k) => { M4.makeTranslation(p[0], p[1], p[2]); li.setMatrixAt(k, M4); }); li.name = 'jetty-lamps'; li.userData.cull = true; group.add(li); tiered.push({ obj: li, tier: 'fine' }); own(li.material); }
  }

  // ======================================================================= bathing pier extras: backrest slats, bench, steel ladders, life rings, lamp arms
  if (pierData && pierData.cl) {
    const { cl, W, southSign, deckY } = pierData, nrm = i => { const a = cl[Math.max(0, i - 1)], b = cl[Math.min(cl.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return [-dz / l * southSign, dx / l * southSign, dx / l, dz / l]; };
    const slat = new Buf(false), bench = P.paint, steel = P.steel, wc = C(0x7b6248), wc2 = C(0x6a523a), len = [0];
    for (let i = 1; i < cl.length; i++) len.push(len[i - 1] + Math.hypot(cl[i][0] - cl[i - 1][0], cl[i][1] - cl[i - 1][1]));
    const total = len[len.length - 1];
    const at = s => { let i = 1; while (i < cl.length - 1 && len[i] < s) i++; const t = (s - len[i - 1]) / ((len[i] - len[i - 1]) || 1), a = cl[i - 1], b = cl[i], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return [a[0] + dx * t, a[1] + dz * t, dx / l, dz / l]; };
    const seg = 1.2, nS = Math.floor(total / seg);
    for (let k = 0; k < nS; k++) { // backrest slats and bench seat in 1.2 m pieces along the south edge
      const p0 = at(k * seg), p1 = at((k + 1) * seg - 0.04), off = W / 2 - 0.1;
      const q = p => [p[0] + (-p[3] * southSign) * off, p[1] + (p[2] * southSign) * off], a = q(p0), b = q(p1), nx = -p0[3] * southSign, nz = p0[2] * southSign;
      for (const [y0, y1] of [[0.55, 0.69], [0.74, 0.88], [0.93, 1.07]]) slat.quad([a[0] + nx * 0.05, deckY + y0, a[1] + nz * 0.05], [b[0] + nx * 0.05, deckY + y0, b[1] + nz * 0.05], [b[0] + nx * 0.05, deckY + y1, b[1] + nz * 0.05], [a[0] + nx * 0.05, deckY + y1, a[1] + nz * 0.05], [nx, 0, nz], wc);
      for (const [y0, y1] of [[0.55, 0.69], [0.74, 0.88], [0.93, 1.07]]) slat.quad([a[0] - nx * 0.05, deckY + y0, a[1] - nz * 0.05], [b[0] - nx * 0.05, deckY + y0, b[1] - nz * 0.05], [b[0] - nx * 0.05, deckY + y1, b[1] - nz * 0.05], [a[0] - nx * 0.05, deckY + y1, a[1] - nz * 0.05], [-nx, 0, -nz], wc);
      if (k % 3 !== 2) { const c = [a[0] - nx * 0.55, a[1] - nz * 0.55], d = [b[0] - nx * 0.55, b[1] - nz * 0.55]; bench.quad([a[0] - nx * 0.05, deckY + 0.46, a[1] - nz * 0.05], [b[0] - nx * 0.05, deckY + 0.46, b[1] - nz * 0.05], [d[0], deckY + 0.46, d[1]], [c[0], deckY + 0.46, c[1]], UP, wc2); bench.quad([c[0], deckY + 0.38, c[1]], [d[0], deckY + 0.38, d[1]], [d[0], deckY + 0.46, d[1]], [c[0], deckY + 0.46, c[1]], [-nx, 0, -nz], wc2); }
      placements.push({ kind: 'pier-slat', x: a[0], z: a[1], water: true });
    }
    const northOff = -southSign;
    const ladderAt = [total * 0.12, total * 0.4, total * 0.68, total * 0.94], ringAt = [total * 0.25, total * 0.55, total * 0.82];
    for (const s of ladderAt) { const p = at(s), px = p[0] + (-p[3] * northOff) * (W / 2 + 0.03), pz = p[1] + (p[2] * northOff) * (W / 2 + 0.03);
      for (const o of [-0.2, 0.2]) { const cx = px + p[2] * o, cz = pz + p[3] * o; frameBox(steel, cx - 0.017, cx + 0.017, -1.4, deckY + 0.95, cz - 0.017, cz + 0.017, C(0xb9c0c6)); }
      for (let r = 0; r < 8; r++) { const yy = deckY - 0.15 - r * 0.28; frameBox(steel, px - p[2] * 0.2 - 0.012, px + p[2] * 0.2 + 0.012, yy, yy + 0.026, pz - p[3] * 0.2 - 0.012, pz + p[3] * 0.2 + 0.012, C(0xb9c0c6)); }
      placements.push({ kind: 'pier-ladder', x: px, z: pz, water: true }); }
    for (const s of ringAt) { const p = at(s), px = p[0] + (-p[3] * northOff) * (W / 2 - 0.2), pz = p[1] + (p[2] * northOff) * (W / 2 - 0.2); cyl(steel, px, pz, deckY, deckY + 1.5, 0.04, 6, C(0xe9ebed), true); frameBox(steel, px - 0.24, px + 0.24, deckY + 1.15, deckY + 1.5, pz - 0.04, pz + 0.04, C(0xffffff)); ringsAll.push({ p: [px, deckY + 1.33, pz], yaw: Math.atan2(p[3] * northOff, -p[2] * northOff), pier: true }); placements.push({ kind: 'pier-ring', x: px, z: pz, water: true }); }
    // lamp arms: a horizontal bar leaning over the walkway on each light pole (the heads are scenery's emissive spheres)
    mk(slat, stdMat({ roughness: 0.9 }), 'pier-backrest', 'detail');
  }

  mk(P.steel, stdMat({ roughness: 0.45, metalness: 0.6 }), 'club-steel', 'prop'); mk(P.paint, stdMat({ roughness: 0.9 }), 'club-props', 'prop');
  mk(P.blades, stdMat({ map: own(bladeTexture()), roughness: 0.8 }), 'club-blades', 'prop');
  // life rings (red/white torus, instanced), wall-mounted on the shed (local frames) or standing in their holder
  {
    const rg = ringGeo, rm = matStd({ color: 0xd8321f, roughness: 0.6 }), im = new THREE.InstancedMesh(rg, rm, Math.max(1, ringsAll.length));
    im.name = 'life-rings'; im.userData.cull = true;
    ringsAll.forEach((r, k) => {
      if (r.wall) { P4.set(r.p[0], r.p[1], r.p[2]); P4.applyMatrix4(r.m); E4.set(0, (r.m ? new THREE.Euler().setFromRotationMatrix(r.m).y : 0) + (r.ry || 0), 0); Q4.setFromEuler(E4); }
      else { P4.set(r.p[0], r.p[1], r.p[2]); E4.set(0, r.yaw || 0, 0); Q4.setFromEuler(E4); }
      M4.compose(P4, Q4, S4.set(1, 1, 1)); im.setMatrixAt(k, M4); im.setColorAt(k, C(k % 2 ? 0xd8321f : 0xf2f2f2));
    });
    im.count = ringsAll.length; im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true;
    if (ringsAll.length) { group.add(im); tiered.push({ obj: im, tier: 'fine' }); own(rm); }
    info.lifeRings = ringsAll.length;
  }

  // ======================================================================= rock revetment along the non-quay land edges near the club, and extra stones on the island breakwater
  {
    const stones = [], R = mul(4711), center = club ? [club.x, club.y] : [0, 0], stripG = new Buf(true), stripV = new Buf(false);
    for (let li = 0; li < lands.length; li++) {
      const poly = lands[li]; if (li > 0 || (poly.kind && poly.kind !== 'coast')) continue; // the mainland only
      const ring = ctx.cleanRing(poly), sgn = ctx.area(ring);
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i], b = ring[(i + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]); if (L < 1) continue;
        const mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2; if (Math.hypot(mx - center[0], my - center[1]) > 230 + L / 2 || isQuay(mx, my)) continue;
        const n = ctx.outward(ring, a, b, sgn), steps = Math.max(1, Math.floor(L / 3.2));
        if (Math.hypot(mx - center[0], my - center[1]) < 110) { // a gravel strip and a grass verge behind the stones
          const ps = (d) => [[a[0] + n[0] * d, a[1] + n[1] * d], [b[0] + n[0] * d, b[1] + n[1] * d]], ok = d => ps(d).every(q => isLand(q[0], q[1]) && isLand(q[0] - n[0] * 0.6, q[1] - n[1] * 0.6));
          const band = (buf, d0, d1, y, col, uv) => { if (!ok(d0) || !ok(d1)) return; const q0 = ps(d0), q1 = ps(d1); buf.quad([q0[0][0], y, q0[0][1]], [q0[1][0], y, q0[1][1]], [q1[1][0], y, q1[1][1]], [q1[0][0], y, q1[0][1]], UP, col, uv ? [q0[0][0] / 6, q0[0][1] / 6] : undefined, uv ? [q0[1][0] / 6, q0[1][1] / 6] : undefined, uv ? [q1[1][0] / 6, q1[1][1] / 6] : undefined, uv ? [q1[0][0] / 6, q1[0][1] / 6] : undefined); };
          band(stripG, -0.1, -2.6, GROUND_Y + 0.016, tint(0xdcd2c0, 0.95 + 0.1 * hash2(a[0], a[1])), true); band(stripV, -2.6, -4.4, GROUND_Y + 0.016, tint(0x6f8a4a, 0.85 + 0.3 * hash2(b[0], b[1])), false);
        }
        for (let s = 0; s < steps; s++) for (const d of [0.1, 0.8]) {
          const t = (s + R()) / steps, px = a[0] + (b[0] - a[0]) * t + n[0] * d, pz = a[1] + (b[1] - a[1]) * t + n[1] * d, sz = ([0.55, 0.9, 1.3][Math.floor(R() * 2.99)]) * (0.85 + R() * 0.3);
          if (Math.hypot(px - center[0], pz - center[1]) > 230 || ![[2, 0], [-2, 0], [0, 2], [0, -2], [1.4, 1.4], [-1.4, 1.4], [1.4, -1.4], [-1.4, -1.4]].some(q => isLand(px + q[0], pz + q[1]))) continue;
          stones.push({ x: px, z: pz, y: LAND_Y - (LAND_Y + 0.6) * Math.min(1, d / 1.1) + sz * 0.25, s: sz, r: R() * 6.28, dc: Math.hypot(px - center[0], pz - center[1]) });
        }
      }
    }
    const bws = G.breakwaters || [], roles = ctx.roles;
    bws.forEach((poly, i) => { // the island breakwater: a denser double row of big stones on the crest and flanks
      if (!roles || !roles[i] || roles[i].role !== 'island') return;
      const ring = ctx.cleanRing(poly), sgn = ctx.area(ring);
      for (let k = 0; k < ring.length; k++) {
        const a = ring[k], b = ring[(k + 1) % ring.length], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = ctx.outward(ring, a, b, sgn), steps = Math.max(1, Math.floor(L / 1.3));
        for (let s = 0; s < steps; s++) for (const d of [-0.6, 0.3, -1.6, -2.6, -3.6]) { const t = (s + R()) / steps, sz = ([0.5, 0.85, 1.25][Math.floor(R() * 2.99)]) * (0.85 + R() * 0.3); stones.push({ x: a[0] + (b[0] - a[0]) * t + n[0] * d, z: a[1] + (b[1] - a[1]) * t + n[1] * d, y: ctx.ROCK_CREST - 0.15 - (d > 0 ? 0.35 : 0) + sz * 0.2, s: sz, r: R() * 6.28, dc: -1 + Math.hypot(a[0] - center[0], a[1] - center[1]) * 0.0001, isle: true, inner: d < -1 }); }
      }
    });
    mk(stripG, stdMat({ map: tex.gravel, roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 'club-shore-gravel', null); mk(stripV, stdMat({ roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), 'club-shore-grass', null);
    stones.sort((p, q) => p.dc - q.dc);
    const rockGeo = detail => { // an angular boulder: a coarse icosahedron with strongly displaced corners, flat shaded (non-indexed), darker and wetter towards the foot
      const g0 = new THREE.IcosahedronGeometry(1, detail), pa0 = g0.attributes.position, RR = mul(99 + detail), disp = new Map();
      for (let i = 0; i < pa0.count; i++) { const key = pa0.getX(i).toFixed(3) + ',' + pa0.getY(i).toFixed(3) + ',' + pa0.getZ(i).toFixed(3); if (!disp.has(key)) disp.set(key, [0.72 + RR() * 0.5, 0.75 + RR() * 0.4, 0.72 + RR() * 0.5]); const d = disp.get(key); pa0.setXYZ(i, pa0.getX(i) * d[0], pa0.getY(i) * d[1] * 0.7, pa0.getZ(i) * d[2]); }
      const geo = g0.index ? g0.toNonIndexed() : g0, pa = geo.attributes.position, cs = [];
      for (let i = 0; i < pa.count; i++) { const y0 = pa.getY(i), t = y0 < -0.2 ? 0.4 : 0.8 + 0.2 * (y0 + 0.2) / 0.9; cs.push(t, t, t); }
      geo.setAttribute('color', new THREE.Float32BufferAttribute(cs, 3)); geo.computeVertexNormals(); return own(geo); // flat normals: every face reads as a cut stone face
    };
    const isNear = s => s.isle ? !s.inner : s.dc < 80, near = stones.filter(isNear), far = stones.filter(s => !isNear(s));
    for (const [list, det, name] of [[near, 1, 'club-rocks'], [far, 0, 'club-rocks-far']]) {
      if (!list.length) continue;
      const im = new THREE.InstancedMesh(rockGeo(det), matStd({ vertexColors: true, roughness: 0.95 }), list.length); im.name = name; im.userData.cull = true;
      list.forEach((s, k) => { E4.set((R() - 0.5) * 0.9, s.r, (R() - 0.5) * 0.9); Q4.setFromEuler(E4); P4.set(s.x, s.y, s.z); S4.set(s.s * (1.0 + 0.4 * R()), s.s * 0.85, s.s * (0.85 + 0.3 * R())); M4.compose(P4, Q4, S4); im.setMatrixAt(k, M4); { const q = hash2(s.z, s.x), pal = [0x8f8c86, 0x7c7870, 0x9b8c7a, 0x6f6962, 0x857a6c, 0xa09a90, 0x77726a, 0x8a7662]; im.setColorAt(k, tint(pal[Math.floor(q * 997) % pal.length], 0.8 + 0.35 * hash2(s.x, s.z) - (q > 0.9 ? 0.15 : 0))); } placements.push({ kind: 'rock', x: s.x, z: s.z, water: true }); });
      im.instanceMatrix.needsUpdate = true; if (im.instanceColor) im.instanceColor.needsUpdate = true; group.add(im); own(im.material);
      tiered.push({ obj: im, tier: 'prop' }); counted.push({ mesh: im, total: list.length, high: 1, med: name === 'club-rocks' ? 0.6 : 0.4 });
      info.rocks += list.length;
    }
  }

  // ======================================================================= RIBs at jetty C and the two mooring buoys (B3): slot lists for the boat scenery (info.boatSlots.moorings), drawn there
  {
    const bsl = info.boatSlots || (info.boatSlots = { statics: [], moorings: [], racks: [] });
    const berths = ((venue && venue.berths) || G.berths || []).filter(b => b.jetty === 'C').sort((a, b) => (a.id < b.id ? -1 : 1));
    // priority: the coach RIB first (3 at high, 2 at med, 1 at low), the standard RIBs next, the last berth only when everything is shown
    const ORDER = { C3: 0, C1: 1, C2: 2, C4: 3 }, TUBE = { C1: 0xe6e8ea, C2: 0xe6e8ea, C3: 0xd9532c, C4: 0x2c4a7a };
    berths.forEach((b, i) => {
      const coach = b.id === 'C3', L = coach ? 6.0 : 4.8, B = coach ? 2.3 : 2.1, slack = (hash2(b.x, b.y) - 0.5) * 0.04;
      bsl.moorings.push({ id: 'rib-' + b.id, grp: 'jetties', idx: ORDER[b.id] !== undefined ? ORDER[b.id] : 4 + i, kind: 'rib', variant: coach ? 1 : 0, L, B, x: b.x, y: b.y, heading: b.heading + slack, hull: TUBE[b.id] || 0xe6e8ea, g: 0.55, berth: b.id });
    });
    let buoys = []; try { buoys = (World.hasAnchor && !World.hasAnchor('pier', 'mooringBuoys')) ? [] : (World.anchor('pier', 'mooringBuoys') || []); } catch (e) { buoys = []; }
    // buoy 1: the H-boat (white hull, mast and boom covered); buoy 0: a small keelboat with its cover on (an Optimist is never left on a swing mooring). Both lie head to wind (boatscenery.js swings them); the float stays on the buoy
    const BUOYBOATS = [{ i: 1, id: 'hboat', kind: 'hboat', variant: 0, L: 8.28, B: 2.18, hull: 0xf2f4f6, idx: 0 }, { i: 0, id: 'sloop', kind: 'sloop', variant: 0, L: 6.4, B: 2.3, hull: 0xd8e4f2, idx: 1 }];
    for (const bb of BUOYBOATS) {
      const b = buoys[bb.i]; if (!b) continue;
      const back = bb.L / 2 + 1.0;
      bsl.moorings.push({ id: 'buoy-' + bb.i + '-' + bb.id, grp: 'buoy', idx: bb.idx, kind: bb.kind, variant: bb.variant, L: bb.L, B: bb.B, x: b.x, y: b.y, heading: 0, hull: bb.hull, g: 0.55, buoy: { x: b.x, y: b.y }, back, swing: true });
      bsl.moorings.push({ id: 'buoy-' + bb.i + '-float', grp: 'buoy', idx: bb.idx, kind: 'buoy', variant: 0, L: 0.8, B: 0.8, x: b.x, y: b.y, heading: 0, hull: 0xe8602a, g: 0.9, buoy: { x: b.x, y: b.y }, back: 0, swing: true, float: true });
    }
    info.ribs = berths.length; info.buoyBoats = BUOYBOATS.filter(bb => buoys[bb.i]).length;
  }

  // ======================================================================= presets
  let cur = ctx.preset || { id: 'high' };
  const ctr = club ? new THREE.Vector3(club.x, 0, club.y) : new THREE.Vector3();
  function setPreset(p) {
    cur = p || cur;
    const hi = cur.id === 'high', med = cur.id === 'med';
    for (const t of tiered) t.obj.visible = t.tier === 'detail' ? cur.id !== 'low' : t.tier === 'fine' ? hi && nearOk : (hi || (med && nearOk));
    for (const c of counted) { const f = hi ? c.high : med ? c.med : 0; if (c.ord) { const cut = Math.ceil(c.of * f); let n = 0; while (n < c.ord.length && c.ord[n] < cut) n++; c.mesh.count = n; } else c.mesh.count = Math.ceil(c.total * f); }
  }
  let nearOk = true, camNear = null;
  /** Tiers: 'detail' (everything but low), 'prop' (small props: high within 700 m, medium within 150 m, low none), 'fine' (the smallest: high within 700 m only). */
  function update(camPos) {
    if (!camPos) return;
    const d = Math.hypot(camPos.x - ctr.x, camPos.z - ctr.z), hi = cur.id === 'high', med = cur.id === 'med';
    const ok = hi ? d < 700 : med ? d < 150 : false;
    if (ok === nearOk && camNear !== null) return;
    nearOk = ok; camNear = d;
    for (const t of tiered) if (t.tier === 'prop') t.obj.visible = ok; else if (t.tier === 'fine') t.obj.visible = ok && hi;
  }
  group.traverse(o => { if (o.isInstancedMesh && o.userData.cull) o.computeBoundingSphere(); }); // instanced meshes are frustum-culled by the bounds of all their instances
  setPreset(cur);
  info.parts = tiered.length;
  return { info, placements, setPreset, update, house3 };
}
