// KØS SEJL 3D - boats/navlights.js: the navigation lights every boat carries at night (modes spec 7.3, M8a): red to port, green to starboard, white at the stern, and a white
// masthead / steaming light on the RIB and the keelboats. Added to a finished model by registry.make (the models themselves know nothing about it).
//   attachNavLights(THREE, view, boat) -> view      adds view.setNight(n): the lights show while n > 0.3 and are off (the group invisible: no draw call, no triangle) otherwise
// The lights of one boat are one additive point cloud with the glow texture (effects.glowTexture): one draw call per boat, never a real PointLight. Positions are boat-local (x starboard, y up, z aft; the bow points to -z).
import { glowTexture } from '../effects.js';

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
  // all the lamps of one boat in ONE point cloud (one draw call): a glow texture per point, the colour per vertex, the size of the side lights
  // (the masthead is a little bigger in the spots, not here). Before, each lamp was a sphere and a sprite: 6 to 10 draw calls per agent at night.
  const spots = navLightSpots(boat);
  const pos = new Float32Array(spots.length * 3), col = new Float32Array(spots.length * 3);
  spots.forEach((sp, i) => {
    pos.set([sp.x, sp.y, sp.z], i * 3);
    const c = new THREE.Color(COL[sp.c]); col.set([c.r, c.g, c.b], i * 3);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({ map: glowTexture(), vertexColors: true, size: spots[0].size, sizeAttenuation: true, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false });
  const pts = new THREE.Points(geo, mat); pts.name = 'navlight-points'; pts.frustumCulled = false; pts.renderOrder = 6;
  const group = new THREE.Group(); group.name = 'navlights'; group.visible = false;
  group.add(pts);
  view.root.add(group);
  view.navLights = group;
  view.setNight = n => { group.visible = n > 0.3; };
  return view;
}
