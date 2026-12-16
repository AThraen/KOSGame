// KØS SEJL 3D - boats/navlights.js: the navigation lights every boat carries at night (modes spec 7.3, M8a): red to port, green to starboard, white at the stern, and a white
// masthead / steaming light on the RIB and the keelboats. Added to a finished model by registry.make (the models themselves know nothing about it).
//   attachNavLights(THREE, view, boat, opts) -> view      adds view.setNight(n): the lights show while n > 0.3 and are off (the group invisible: no draw call, no triangle) otherwise
//   opts.agent (the scenery's sailing agents only): the lamps of the boat are ONE additive point cloud (one draw call per agent, the agent caps depend on it).
//   Otherwise (the player's boat and the race rivals, which must look as they always did): each lamp is a small emissive sphere plus an additive glow sprite (effects.glowSprite).
// The lights are never a real PointLight. Positions are boat-local (x starboard, y up, z aft; the bow points to -z).
import { glowTexture, glowSprite } from '../effects.js';

const COL = { r: 0xff2a2a, g: 0x28ff55, w: 0xfff4d6 };
const MASTHEAD = { hboat: 9.5, j70: 9.4 }; // the keelboats' mast tops (classes.json)
// a point's size is in pixels at 1 m: gl_PointSize = size * (height / 2) / depth, a sprite of s metres is s * (height / 2) / (depth * tan(fov / 2)),
// so the point size that matches a sprite of s metres is s / tan(fov / 2). The camera's typical fov is 76 degrees (cameras.js fovFor).
export const POINT_PER_METRE = 1 / Math.tan(38 * Math.PI / 180);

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

/** The vertex shader of a point cloud with a size per point: the built-in PointsMaterial shader with `gl_PointSize = size` replaced by the per-point attribute aSize. Pure string work. */
export function pointSizeShader(src) {
  if (!src.includes('void main() {') || !src.includes('gl_PointSize = size;')) throw new Error('navlights: the points shader has changed');
  return src.replace('void main() {', 'attribute float aSize;\nvoid main() {').replace('gl_PointSize = size;', 'gl_PointSize = aSize;');
}

export function attachNavLights(THREE, view, boat, opts) {
  if (!view || !view.root || view.setNight) return view;
  const group = new THREE.Group(); group.name = 'navlights'; group.visible = false;
  if (opts && opts.agent) attachCloud(THREE, group, boat); else attachLamps(THREE, group, boat);
  view.root.add(group);
  view.navLights = group;
  view.setNight = n => { group.visible = n > 0.3; };
  return view;
}

// the player's boat and the rivals: a bright core and a glow sprite per lamp (the look they have always had)
function attachLamps(THREE, group, boat) {
  const mats = {};
  for (const sp of navLightSpots(boat)) {
    const m = mats[sp.c] || (mats[sp.c] = new THREE.MeshBasicMaterial({ color: COL[sp.c], toneMapped: false, fog: false }));
    const core = new THREE.Mesh(new THREE.SphereGeometry(sp.size * 0.055, 8, 6), m); core.position.set(sp.x, sp.y, sp.z); core.name = 'navlight-' + sp.c;
    const glow = glowSprite(COL[sp.c], sp.size); glow.position.copy(core.position); glow.material.opacity = 0.85; glow.name = 'navglow-' + sp.c; glow.frustumCulled = false;
    group.add(core, glow);
  }
}

// an agent: all the lamps of one boat in ONE point cloud (one draw call): a glow texture per point, the colour per vertex, the size per point (the masthead is bigger)
function attachCloud(THREE, group, boat) {
  const spots = navLightSpots(boat);
  const pos = new Float32Array(spots.length * 3), col = new Float32Array(spots.length * 3), size = new Float32Array(spots.length);
  spots.forEach((sp, i) => {
    pos.set([sp.x, sp.y, sp.z], i * 3);
    const c = new THREE.Color(COL[sp.c]); col.set([c.r, c.g, c.b], i * 3);
    size[i] = sp.size * POINT_PER_METRE;
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  const mat = new THREE.PointsMaterial({ map: glowTexture(), vertexColors: true, size: 1, sizeAttenuation: true, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false });
  mat.onBeforeCompile = sh => { sh.vertexShader = pointSizeShader(sh.vertexShader); };
  const pts = new THREE.Points(geo, mat); pts.name = 'navlight-points'; pts.frustumCulled = false; pts.renderOrder = 6;
  group.add(pts);
}
