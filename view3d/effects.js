// KØS SEJL 3D - effects.js: foam wake (centre trail + two Kelvin arms) and bow spray (ported from the prototype). Both have dispose().
import * as THREE from './vendor/three.module.min.js';

function foamTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128);
  // fine bubbly foam: soft specks and blobs (W2 round 2: larger and fainter, so a calm-water trail reads as a smooth light band, not grey grain)
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * 128, y = Math.random() * 128, r = 0.6 + Math.random() * 1.5;
    g.fillStyle = `rgba(255,255,255,${0.1 + Math.random() * 0.3})`;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  g.strokeStyle = 'rgba(255,255,255,0.35)';
  for (let i = 0; i < 30; i++) { const x = Math.random() * 128, y = Math.random() * 128, r = 2 + Math.random() * 5; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(x - r, y - r, 2 * r, 2 * r); } // soft low-contrast foam blobs; no hairline streaks (they ran as rain-on-glass lines down the trail)
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// opts.big (M4: the RIB and other power craft): wider arms, a longer trail (life 4.6 s, 64 samples) and a prop-wash patch behind the stern (kind 2, shown while boatState.wash > 0).
// opts.scale multiplies every width (a 60 m ferry draws a bigger wake than a dinghy). boatState.size (default 1) widens the arms and the centre trail of that moment's samples (a planing RIB).
const sstep = (e0, e1, x) => { const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
export function createWake(scene, waves, opts) {
  opts = opts || {};
  const big = !!opts.big, scale = opts.scale || 1;
  const dk = big ? 2.5 : 1, N = big ? 64 : 48, NW = 14, LIFE = big ? 4.6 : 3.2;
  const hist = []; // {x, z, h (heading), v (speed m/s), age, s (size)}
  const tex = foamTexture();
  const ribbons = (big ? [0, -1, 1, 2] : [0, -1, 1]).map(kind => {
    const n = kind === 2 ? NW : N;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(n * 2 * 3), 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(n * 2 * 4), 4));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2 * 2), 2));
    const idx = [];
    for (let i = 0; i < n - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      map: tex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false,
    }));
    m.frustumCulled = false;
    m.renderOrder = 5;
    scene.add(m);
    return { kind, m, g, n };
  });
  let acc = 0, scroll = 0, spread = 0; // spread: the widest lateral reach of the arms in the last update (a test and debug read-out)
  const ARM = Math.tan(19.5 * Math.PI / 180);

  function update(dt, t, boatState) {
    const { x, z, heading, speed, sternX, sternZ } = boatState;
    const size = boatState.size == null ? 1 : boatState.size, wash = boatState.wash || 0;
    acc += dt; scroll += dt * 0.05;
    for (const p of hist) p.age += dt;
    if (acc > 0.07) {
      acc = 0;
      hist.unshift({ x: sternX, z: sternZ, h: heading, v: Math.max(0, speed), age: 0, s: size });
      if (hist.length > N) hist.pop();
    }
    spread = 0;
    for (const r of ribbons) {
      const pos = r.g.attributes.position, col = r.g.attributes.color, uv = r.g.attributes.uv;
      let dist = 0;
      for (let i = 0; i < r.n; i++) {
        const p = hist[Math.min(i, hist.length - 1)] || { x: sternX, z: sternZ, h: heading, v: 0, age: 0, s: size };
        if (i > 0 && hist[i]) dist += Math.hypot(hist[i].x - hist[i - 1].x, hist[i].z - hist[i - 1].z);
        const rx = Math.cos(p.h), rz = Math.sin(p.h); // starboard unit vector for heading h (X = sin h, Z = -cos h forward)
        let cx = p.x, cz = p.z, w;
        const life = Math.max(0, 1 - p.age / LIFE);
        const strength = Math.min(1, p.v / 1.8);
        const sz = scale * (big ? 1.5 * p.s : 1);
        let a;
        const fadeTrail = 1 - sstep(3 * dk, 9 * dk, dist), fadeArm = 1 - sstep(5 * dk, 14 * dk, dist); // W2: the wake dies out within about 3 hull lengths of the transom (a dinghy's trail 3-9 m, the arms 5-14 m), not as a fan to the bottom of the frame
        if (r.kind === 0) { w = (0.32 + p.age * 0.16) * sz; a = 0.17 * life * strength * fadeTrail; }
        else if (r.kind === 2) { w = (0.3 + i * 0.05) * scale * (0.7 + 0.3 * size); a = 0.6 * wash * Math.max(0, 1 - i / NW); } // churned water right behind the transom
        else { const off = r.kind * (0.45 * sz + dist * ARM * (big ? 1.1 + 0.4 * (p.s - 1) : 1)); cx += rx * off; cz += rz * off; w = (0.08 + p.age * 0.1) * sz; a = 0.25 * life * life * strength * fadeArm; if (hist[i] && i < r.n - 1 && a > 0.004) spread = Math.max(spread, Math.abs(off) + w); }
        if (i === r.n - 1 || !hist[i]) a = 0;
        const y = waves.height(cx, cz, t) + 0.02;
        pos.setXYZ(i * 2, cx - rx * w, y, cz - rz * w);
        pos.setXYZ(i * 2 + 1, cx + rx * w, y, cz + rz * w);
        for (const k of [0, 1]) col.setXYZW(i * 2 + k, 0.85, 0.9, 0.92, a);
        uv.setXY(i * 2, 0, dist * 0.8 + scroll); uv.setXY(i * 2 + 1, w * 2.2, dist * 0.8 + scroll);
      }
      pos.needsUpdate = col.needsUpdate = uv.needsUpdate = true;
    }
  }
  function dispose() { for (const r of ribbons) { scene.remove(r.m); r.g.dispose(); r.m.material.dispose(); } tex.dispose(); }
  return { update, dispose, big, get spread() { return spread; }, ribbons };
}

export function createSpray(scene) {
  const N = 160;
  const g = new THREE.BufferGeometry();
  const P = new Float32Array(N * 3), V = new Float32Array(N * 3), L = new Float32Array(N);
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const cg = c.getContext('2d'); const gr = cg.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); cg.fillStyle = gr; cg.fillRect(0, 0, 32, 32);
  const m = new THREE.Points(g, new THREE.PointsMaterial({ size: 0.05, map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false, opacity: 0.8, fog: false }));
  m.frustumCulled = false;
  scene.add(m);
  let next = 0;
  for (let i = 0; i < N; i++) P[i * 3 + 1] = -100;
  function emit(x, y, z, vx, vy, vz) {
    const i = next; next = (next + 1) % N;
    P.set([x, y, z], i * 3); V.set([vx, vy, vz], i * 3); L[i] = 0.6 + Math.random() * 0.4;
  }
  function update(dt, s) {
    // s: {bowX, bowY, bowZ, fwdX, fwdZ, rx, rz, speed, slam, spread (lateral offset of the two emitters, default 0.4: a RIB passes the offset of its two bow tubes), back (metres aft of the bow, default 0)}
    const spreadX = s.spread == null ? 0.4 : s.spread, back = s.back || 0;
    const rate = Math.max(0, s.speed - 1.2) * 18 + s.slam * 120 + (s.white > 0 ? s.white * 25 : 0); // R3c: whitecap sea (wind-gated white 0..1) adds a steady toss of spray at the bow
    let n = rate * dt + Math.random();
    while (n-- >= 1) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const sp = 0.5 + Math.random() * 0.8 + s.slam * 1.5;
      emit(s.bowX - s.fwdX * back + s.rx * side * spreadX, s.bowY, s.bowZ - s.fwdZ * back + s.rz * side * spreadX,
        s.rx * side * sp + s.fwdX * s.speed * 0.6, 0.6 + Math.random() * 1.2 + s.slam * 1.5, s.rz * side * sp + s.fwdZ * s.speed * 0.6);
    }
    for (let i = 0; i < N; i++) {
      if (L[i] <= 0) { P[i * 3 + 1] = -100; continue; }
      L[i] -= dt; V[i * 3 + 1] -= 9.8 * dt;
      P[i * 3] += V[i * 3] * dt; P[i * 3 + 1] += V[i * 3 + 1] * dt; P[i * 3 + 2] += V[i * 3 + 2] * dt;
    }
    g.attributes.position.needsUpdate = true;
  }
  function dispose() { scene.remove(m); g.dispose(); m.material.map.dispose(); m.material.dispose(); }
  return { update, dispose };
}

// ---------------------------------------------------------------- glow sprites (M8a night preset: lights are an emissive lamp plus an additive glow sprite, never a real PointLight)
let glowTex = null;
/** One shared soft radial glow (a canvas, no file); null without a DOM (the node tests). */
export function glowTexture() {
  if (glowTex || typeof document === 'undefined') return glowTex;
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.18, 'rgba(255,255,255,0.7)'); gr.addColorStop(0.5, 'rgba(255,255,255,0.18)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c); glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}
/** An additive glow sprite of `size` metres in `color` (hex), opacity 0 until the caller sets it; its own material (the shared texture is never disposed with it). */
export function glowSprite(color, size) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false }));
  sp.scale.set(size, size, 1); sp.renderOrder = 6;
  return sp;
}
