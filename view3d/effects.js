// KØS SEJL 3D - effects.js: foam wake (centre trail + two Kelvin arms) and bow spray (ported from the prototype). Both have dispose().
import * as THREE from './vendor/three.module.min.js';

function foamTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 128, 128);
  // fine bubbly foam: many tiny specks, a few lacy streaks along the trail
  for (let i = 0; i < 1400; i++) {
    const x = Math.random() * 128, y = Math.random() * 128, r = 0.3 + Math.random() * 1.1;
    g.fillStyle = `rgba(255,255,255,${0.15 + Math.random() * 0.5})`;
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
  }
  g.strokeStyle = 'rgba(255,255,255,0.35)';
  for (let i = 0; i < 40; i++) { const x = Math.random() * 128; g.lineWidth = 0.5 + Math.random(); g.beginPath(); g.moveTo(x, Math.random() * 128); g.lineTo(x + (Math.random() - 0.5) * 8, Math.random() * 128); g.stroke(); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export function createWake(scene, waves) {
  const N = 48;
  const hist = []; // {x, z, h (heading), v (speed m/s), age}
  const tex = foamTexture();
  const ribbons = [0, -1, 1].map(kind => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(N * 2 * 3), 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(N * 2 * 4), 4));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(N * 2 * 2), 2));
    const idx = [];
    for (let i = 0; i < N - 1; i++) { const a = i * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
    g.setIndex(idx);
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({
      map: tex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, fog: false,
    }));
    m.frustumCulled = false;
    m.renderOrder = 5;
    scene.add(m);
    return { kind, m, g };
  });
  let acc = 0, scroll = 0;
  const ARM = Math.tan(19.5 * Math.PI / 180);

  function update(dt, t, boatState) {
    const { x, z, heading, speed, sternX, sternZ } = boatState;
    acc += dt; scroll += dt * 0.05;
    for (const p of hist) p.age += dt;
    if (acc > 0.07) {
      acc = 0;
      hist.unshift({ x: sternX, z: sternZ, h: heading, v: Math.max(0, speed), age: 0 });
      if (hist.length > N) hist.pop();
    }
    for (const r of ribbons) {
      const pos = r.g.attributes.position, col = r.g.attributes.color, uv = r.g.attributes.uv;
      let dist = 0;
      for (let i = 0; i < N; i++) {
        const p = hist[Math.min(i, hist.length - 1)] || { x: sternX, z: sternZ, h: heading, v: 0, age: 0 };
        if (i > 0 && hist[i]) dist += Math.hypot(hist[i].x - hist[i - 1].x, hist[i].z - hist[i - 1].z);
        const rx = Math.cos(p.h), rz = Math.sin(p.h); // starboard unit vector for heading h (X = sin h, Z = -cos h forward)
        let cx = p.x, cz = p.z, w;
        const life = Math.max(0, 1 - p.age / 3.2);
        const strength = Math.min(1, p.v / 1.8);
        let a;
        if (r.kind === 0) { w = 0.32 + p.age * 0.16; a = 0.3 * life * strength; }
        else { const off = r.kind * (0.45 + dist * ARM); cx += rx * off; cz += rz * off; w = 0.08 + p.age * 0.1; a = 0.25 * life * life * strength; }
        if (i === N - 1 || !hist[i]) a = 0;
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
  return { update, dispose };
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
    // s: {bowX, bowY, bowZ, fwdX, fwdZ, rx, rz, speed, slam}
    const rate = Math.max(0, s.speed - 1.2) * 18 + s.slam * 120;
    let n = rate * dt + Math.random();
    while (n-- >= 1) {
      const side = Math.random() < 0.5 ? -1 : 1;
      const sp = 0.5 + Math.random() * 0.8 + s.slam * 1.5;
      emit(s.bowX + s.rx * side * 0.4, s.bowY, s.bowZ + s.rz * side * 0.4,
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
