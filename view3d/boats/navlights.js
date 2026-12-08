// KØS SEJL 3D - boats/navlights.js: the navigation lights every boat carries at night (modes spec 7.3, M8a): red to port, green to starboard, white at the stern, and a white
// masthead / steaming light on the RIB and the keelboats. Added to a finished model by registry.make (the models themselves know nothing about it).
//   attachNavLights(THREE, view, boat) -> view      adds view.setNight(n): the lights show while n > 0.3 and are off (the group invisible: no draw call, no triangle) otherwise
// Each light is a small emissive sphere plus an additive glow sprite (effects.glowSprite): never a real PointLight. Positions are boat-local (x starboard, y up, z aft; the bow points to -z).
import { glowSprite } from '../effects.js';

const COL = { r: 0xff2a2a, g: 0x28ff55, w: 0xfff4d6 };
const MASTHEAD = { hboat: 9.5, j70: 9.4 }; // the keelboats' mast tops (classes.json)

/** Where the lights go for a boat of this class: [{ c: 'r'|'g'|'w', x, y, z, size }] (pure; tools/test-view3d-modes.js reads it). */
export function navLightSpots(boat) {
  const cls = (boat && boat.cls) || {}, L = cls.length || 2.5, B = cls.beam || 1, rib = !!cls.motor, keel = !!cls.keel;
  const y = keel ? 0.95 : rib ? 0.8 : 0.45, big = keel || rib, sz = big ? 1.5 : 0.95;
  const spots = [
    { c: 'r', x: -B * 0.42, y, z: -L * 0.3, size: sz }, { c: 'g', x: B * 0.42, y, z: -L * 0.3, size: sz },
    { c: 'w', x: 0, y: y + (keel ? 0.55 : 0.1), z: L * 0.46, size: sz },
  ];
  if (big) spots.push({ c: 'w', x: 0, y: keel ? (MASTHEAD[cls.id] || L * 1.2) : 2.35, z: keel ? -L * 0.12 : -L * 0.05, size: sz * 1.2 });
  return spots;
}

export function attachNavLights(THREE, view, boat) {
  if (!view || !view.root || view.setNight) return view;
  const group = new THREE.Group(); group.name = 'navlights'; group.visible = false;
  const mats = {};
  for (const sp of navLightSpots(boat)) {
    const m = mats[sp.c] || (mats[sp.c] = new THREE.MeshBasicMaterial({ color: COL[sp.c], toneMapped: false, fog: false }));
    const core = new THREE.Mesh(new THREE.SphereGeometry(sp.size * 0.055, 8, 6), m); core.position.set(sp.x, sp.y, sp.z); core.name = 'navlight-' + sp.c;
    const glow = glowSprite(COL[sp.c], sp.size); glow.position.copy(core.position); glow.material.opacity = 0.85; glow.name = 'navglow-' + sp.c; glow.frustumCulled = false;
    group.add(core, glow);
  }
  view.root.add(group);
  view.navLights = group;
  view.setNight = n => { group.visible = n > 0.3; };
  return view;
}
