// KØS SEJL 3D - skyline.js (step S7): the far ring beyond the baked buildings.
// Middelgrunden wind turbines (animated at the high preset only), Middelgrundsfort, Flakfortet, Trekroner, Amagerværket / CopenHill.
// Positions are baked from OSM-derived anchors (tools/skyline-osm.json) in game metres; nothing is read from photos.
// The shapes are coarse silhouettes. They are drawn unlit and unfogged in a colour already blended towards the haze with distance,
// because the scene fog (tuned for the harbour) would hide anything beyond a few kilometres completely.
//   createSkyline({ data, haze, preset }) -> { group, update(t), setPreset(p), stats(), dispose() }
import * as THREE from './vendor/three.module.min.js';

const FOG_K = 0.00034; // the scene's FogExp2 density (index.js), used only to pick how far to blend an item towards the haze

/** Colour of a far silhouette: its own tone, pulled towards the haze with distance (never fully: it must stay readable). */
export function farColour(tone, haze, dist) {
  const f = 1 - Math.exp(-Math.pow(dist * FOG_K * 0.55, 2)); // 0 near, 1 far
  const k = Math.min(0.78, Math.max(0.12, f));
  return new THREE.Color(tone).lerp(new THREE.Color(haze), k);
}

export function createSkyline({ data, haze, preset, origin }) {
  const group = new THREE.Group(); group.name = 'skyline';
  const own = [];
  const O = origin || { x: 0, y: 0 }; // distances are measured from the harbour centre
  const mk = (geo, col) => { own.push(geo); const m = new THREE.Mesh(geo, own[own.push(new THREE.MeshBasicMaterial({ color: col, fog: false })) - 1]); m.frustumCulled = true; group.add(m); return m; };
  const dist = (x, y) => Math.hypot(x - O.x, y - O.y);
  let rotors = null, blades = null, turbineN = 0, hub = 64, animate = false, turbs = [];
  const items = (data && data.items) || [];

  // ---- forts: low round islands with a darker top ring
  for (const it of items) {
    const c = farColour(0x6f7a73, haze, dist(it.x, it.y));
    if (it.kind === 'fort') {
      const m = mk(new THREE.CylinderGeometry(it.r * 0.82, it.r, it.h, 18), c); m.position.set(it.x, it.h / 2 - 1, it.y); m.name = 'fort-' + it.id;
      const top = mk(new THREE.CylinderGeometry(it.r * 0.6, it.r * 0.8, 2.5, 18), farColour(0x4f5a50, haze, dist(it.x, it.y))); top.position.set(it.x, it.h + 0.2, it.y); top.name = 'fort-top-' + it.id;
    } else if (it.kind === 'copenhill') { // the power plant with its ski slope: a long block whose roof falls from h to a third of h
      const L = it.w, d = it.d, h = it.h, sh = new THREE.Shape();
      sh.moveTo(0, 0); sh.lineTo(L, 0); sh.lineTo(L, h * 0.3); sh.lineTo(0, h); sh.closePath();
      const geo = new THREE.ExtrudeGeometry(sh, { depth: d, bevelEnabled: false });
      geo.translate(-L / 2, 0, -d / 2);
      const m = mk(geo, farColour(0x8d9a8a, haze, dist(it.x, it.y))); m.position.set(it.x, -1, it.y); m.rotation.y = -(it.rot || 0) * Math.PI / 180; m.name = 'copenhill';
    } else if (it.kind === 'stack') {
      const m = mk(new THREE.CylinderGeometry(it.r * 0.8, it.r, it.h, 10), farColour(0xcfd2d4, haze, dist(it.x, it.y))); m.position.set(it.x, it.h / 2 - 1, it.y); m.name = 'stack-' + it.id;
    }
  }

  // ---- Middelgrunden: tower + nacelle merged per turbine in one InstancedMesh each, rotors as 3 instanced blades per turbine
  const T = (data && data.turbines) || [];
  turbineN = T.length; hub = (data && data.hub) || 64;
  if (turbineN) {
    const tc = farColour(0xf1f2f0, haze, dist(T[Math.floor(turbineN / 2)][0], T[Math.floor(turbineN / 2)][1]));
    const tg = new THREE.CylinderGeometry(1.0, 2.0, hub, 8); tg.translate(0, hub / 2 - 1, 0);
    const ng = new THREE.BoxGeometry(3, 3, 8); ng.translate(0, hub + 0.5, 1);
    own.push(tg, ng);
    const tm = new THREE.MeshBasicMaterial({ color: tc, fog: false }); own.push(tm);
    const towers = new THREE.InstancedMesh(tg, tm, turbineN), nac = new THREE.InstancedMesh(ng, tm, turbineN);
    const bg = new THREE.BoxGeometry(1.5, ((data && data.rotor) || 76) / 2, 0.4); bg.translate(0, ((data && data.rotor) || 76) / 4, 0); own.push(bg);
    blades = new THREE.InstancedMesh(bg, tm, turbineN * 3);
    const M = new THREE.Matrix4();
    T.forEach((p, i) => { M.makeTranslation(p[0], 0, p[1]); towers.setMatrixAt(i, M); nac.setMatrixAt(i, M); });
    towers.name = 'turbine-towers'; nac.name = 'turbine-nacelles'; blades.name = 'turbine-blades';
    towers.frustumCulled = nac.frustumCulled = blades.frustumCulled = false; // instances span kilometres; the bounding sphere of the base geometry does not
    group.add(towers, nac, blades);
    turbs = T;
    rotors = { towers, nac };
  }
  const Mq = new THREE.Matrix4(), q = new THREE.Quaternion(), S = new THREE.Vector3(1, 1, 1), P = new THREE.Vector3();
  const AXIS = new THREE.Vector3(0, 0, 1), YAW = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI * 0.25, 0)), FWD = new THREE.Vector3(0, 0, 3.6).applyQuaternion(YAW), R = new THREE.Quaternion();
  /** Turn every rotor to angle a + its own phase (the turbines face a fixed south-westerly; the rotor sits in front of the nacelle). */
  function spin(a) {
    if (!blades) return;
    for (let i = 0; i < turbineN; i++) for (let k = 0; k < 3; k++) {
      q.copy(YAW).multiply(R.setFromAxisAngle(AXIS, a + i * 0.9 + k * Math.PI * 2 / 3));
      P.set(turbs[i][0] + FWD.x, hub + 0.5, turbs[i][1] + FWD.z);
      Mq.compose(P, q, S); blades.setMatrixAt(i * 3 + k, Mq);
    }
    blades.instanceMatrix.needsUpdate = true;
  }

  spin(0);
  function setPreset(p) {
    animate = !!p && p.skyline === 'animated';
    const showTurbines = !!p && p.id !== 'low';
    group.children.forEach(c => { if (c.name.startsWith('turbine-')) c.visible = showTurbines; });
  }
  function update(t) { if (animate && blades) spin(t * 0.9); }
  function stats() { return { turbines: turbineN, items: items.length, animated: animate }; }
  function dispose() { group.parent && group.parent.remove(group); for (const o of own) if (o && o.dispose) o.dispose(); group.traverse(o => { if (o.isInstancedMesh) o.dispose(); }); }
  setPreset(preset);
  return { group, update, setPreset, stats, dispose };
}
