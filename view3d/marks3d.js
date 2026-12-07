// KØS SEJL 3D - marks3d.js: the race marks, start and finish lines, committee boats and the next-mark beacon.
//   createMarks3d(scene, feed) -> { update(t, waves, wind, nextMark), items, dispose() }
//   The builders (std, labelTexture, flagMesh, buoyBody, buoy, committeeBoat, pinBuoy) are exported: the `marks` layer (layers/marks.js, M5) builds the mode-laid marks of
//   sail time trials and the school with the very same code, so a race looks as it did.
// Reads the KOS.RaceCourse object directly (spec 6.5): course.marks (every buoy incl. both gate buoys), course.pin / com (start line),
// course.fpin / fcom (a separate finish line, DSU triangle). No race logic is replicated: positions are the course's own numbers
// (object.position = (m.x, y, m.y), x east, y south), the committee boats lie head to wind (com.heading), the beacon follows hud.nextMark().
// Ported from the prototype's race/marks3d.js.
import * as THREE from './vendor/three.module.min.js';

export const std = (c, o = {}) => new THREE.MeshStandardMaterial(Object.assign({ color: c, roughness: 0.5 }, o));

export function labelTexture(text, bg = '#ffffff', fg = '#111') {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.beginPath(); g.arc(64, 64, 60, 0, 7); g.fill();
  g.lineWidth = 6; g.strokeStyle = '#ff6a13'; g.stroke();
  g.fillStyle = fg; g.font = 'bold 66px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 64, 70, 110);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}

export function flagMesh(color, w = 0.9, h = 0.6) {
  const g = new THREE.Group();
  const pl = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
  pl.position.x = w / 2; g.add(pl);
  return g;
}

/** The race buoy in any colour (the shared builder): drum with a domed top and a white band, size `scale`. */
export function buoyBody(col, scale = 1) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.55 * scale, 0.7 * scale, 1.5 * scale, 20), std(col, { emissive: col, emissiveIntensity: 0.12 }));
  body.position.y = 0.45 * scale; g.add(body);
  const top = new THREE.Mesh(new THREE.SphereGeometry(0.55 * scale, 20, 8, 0, Math.PI * 2, 0, Math.PI / 2), body.material);
  top.position.y = 1.2 * scale; top.scale.y = 0.55; g.add(top);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.64 * scale, 0.66 * scale, 0.16 * scale, 20), std(0xffffff));
  band.position.y = 0.55 * scale; g.add(band);
  return g;
}

export function buoy(m, scale = 1) {
  return buoyBody(m.kind === 'yellow' || m.kind === 'finish' ? 0xffd21f : 0xff6a13, scale);
}

export function committeeBoat(finish) {
  const g = new THREE.Group();
  const hullShape = new THREE.Shape();
  hullShape.moveTo(0, -4.2); hullShape.quadraticCurveTo(1.7, -1.5, 1.45, 2.2); hullShape.lineTo(-1.45, 2.2); hullShape.quadraticCurveTo(-1.7, -1.5, 0, -4.2);
  const hg = new THREE.ExtrudeGeometry(hullShape, { depth: 1.25, bevelEnabled: false });
  hg.rotateX(Math.PI / 2); hg.translate(0, 0.55, 0);
  g.add(new THREE.Mesh(hg, [std(0xf2f2f0), std(0xe9ebea)]));
  const stripe = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.14, 6.2), std(finish ? 0x0b5fd0 : 0xc8102e)); stripe.position.set(0, 0.1, -0.5); g.add(stripe);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(2.1, 1.3, 2.6), std(0xf6f6f2)); cabin.position.set(0, 1.2, 0.7); g.add(cabin);
  const win = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.45, 2.0), std(0x1b2a3a, { roughness: 0.2 })); win.position.set(0, 1.35, 0.7); g.add(win);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.1, 2.8), std(0xdfe3e6)); roof.position.set(0, 1.9, 0.7); g.add(roof);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 4.2, 8), std(0xcfd3d6)); mast.position.set(0, 3.9, 0.9); g.add(mast);
  const f1 = flagMesh(finish ? 0x0b5fd0 : 0xffffff, 1.1, 0.75), f2 = flagMesh(finish ? 0x0b5fd0 : 0x1a5fd4, 1.1, 0.75);
  f1.position.set(0.0, 5.7, 0.9); f2.position.set(0.0, 4.8, 0.9); g.add(f1, f2);
  g.userData.flags = [f1, f2];
  return g;
}

export function pinBuoy(finish) {
  const g = buoy({ kind: 'pin' }, 0.9);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.4, 6), std(0xcfd3d6)); pole.position.y = 2.2; g.add(pole);
  const f = flagMesh(finish ? 0x0b5fd0 : 0xff6a13, 0.9, 0.6); f.position.set(0, 3.1, 0); g.add(f);
  g.userData.flags = [f];
  return g;
}

export function createMarks3d(scene, feed) {
  const course = feed.course, group = new THREE.Group();
  group.name = 'marks3d';
  scene.add(group);
  const items = []; // {obj, x, z, kind, id}: the test reads these against course.marks
  const add = (obj, m, kind) => {
    obj.position.set(m.x, 0, m.y); group.add(obj);
    obj.traverse(o => { if (o.isMesh) o.castShadow = true; });
    items.push({ obj, x: m.x, z: m.y, kind, id: m.id, phase: (items.length * 2.399) % 6.28, m });
    return obj;
  };
  const textures = [];
  for (const m of course.marks) {
    const b = buoy(m, 1.25);
    const tex = labelTexture(m.label || ''); textures.push(tex);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, fog: false }));
    sp.scale.set(1.2, 1.2, 1); sp.position.y = 2.9; b.add(sp);
    add(b, m, 'mark');
  }
  add(pinBuoy(false), course.pin, 'pin');
  const com = committeeBoat(false); com.rotation.y = -(course.com.heading || 0); add(com, course.com, 'committee');
  if (course.fpin) {
    add(pinBuoy(true), course.fpin, 'pin');
    const fc = committeeBoat(true); fc.rotation.y = -(course.fcom.heading || 0); add(fc, course.fcom, 'committee');
  }
  // the lines on the water: a floating rope of tiny buoys (a thin plane would fight the water shader)
  const ropes = [];
  const rope = (a, b, col) => {
    const n = Math.max(2, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 3));
    const m = new THREE.InstancedMesh(new THREE.SphereGeometry(0.1, 6, 4), new THREE.MeshBasicMaterial({ color: col }), n + 1);
    m.frustumCulled = false; m.userData.rope = { a, b, n };
    group.add(m); ropes.push(m); return m;
  };
  rope(course.pin, course.com, 0xffa24a);
  if (course.fpin) rope(course.fpin, course.fcom, 0x4a9bff);

  // the "next mark" beacon: a bobbing arrow, a faint tall beam and a mark-room zone ring on the water
  const zoneR = (course.L || 2.31) * 3;
  const beaconMat = new THREE.MeshBasicMaterial({ color: 0xffe14a, transparent: true, opacity: 0.95, depthTest: false, fog: false });
  const beamMat = new THREE.MeshBasicMaterial({ color: 0xffe14a, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
  const ringMat = new THREE.MeshBasicMaterial({ color: 0xffe14a, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false, fog: false });
  const beacon = new THREE.Group();
  const cone = new THREE.Mesh(new THREE.ConeGeometry(0.9, 1.9, 4), beaconMat); cone.rotation.x = Math.PI; cone.position.y = 5.6; cone.renderOrder = 20; beacon.add(cone);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 70, 8, 1, true), beamMat); beam.position.y = 35; beacon.add(beam);
  const ring = new THREE.Mesh(new THREE.RingGeometry(zoneR - 0.12, zoneR, 48), ringMat); ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06; ring.renderOrder = 6; beacon.add(ring);
  beacon.visible = false; group.add(beacon);

  const m4 = new THREE.Matrix4();
  /** update(t, waves, windDir, next): next = feed.hud.nextMark() ({x, y, kind} or null) */
  function update(t, waves, windDir, next) {
    for (const it of items) {
      const o = it.obj, y = waves.height(it.x, it.z, t);
      if (it.kind === 'committee') {
        o.position.y = y - 0.2; o.rotation.z = Math.sin(t * 0.9 + it.phase) * 0.03; o.rotation.x = Math.cos(t * 0.7 + it.phase) * 0.03;
      } else {
        o.position.y = y - 0.35; o.rotation.z = Math.sin(t * 1.3 + it.phase) * 0.07; o.rotation.x = Math.cos(t * 1.1 + it.phase) * 0.07;
      }
      for (const f of (o.userData.flags || [])) f.rotation.y = -Math.PI / 2 - (windDir || 0) - o.rotation.y + Math.sin(t * 6 + it.phase) * 0.12; // streams downwind
    }
    for (const r of ropes) {
      const { a, b, n } = r.userData.rope;
      for (let i = 0; i <= n; i++) { const k = i / n, x = a.x + (b.x - a.x) * k, z = a.y + (b.y - a.y) * k; m4.setPosition(x, waves.height(x, z, t) + 0.02, z); r.setMatrixAt(i, m4); }
      r.instanceMatrix.needsUpdate = true;
    }
    beacon.visible = !!next;
    if (next) {
      beacon.position.set(next.x, waves.height(next.x, next.y, t), next.y);
      cone.position.y = 5.4 + Math.sin(t * 2.4) * 0.35; cone.rotation.y = t * 1.5;
      ring.visible = next.kind !== 'start' && next.kind !== 'finish' && next.kind !== 'gate';
    }
  }

  function dispose() {
    group.traverse(o => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose());
    });
    textures.forEach(t => t.dispose());
    scene.remove(group);
  }
  return { update, items, dispose, group, beacon };
}
