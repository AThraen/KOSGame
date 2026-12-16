// KØS SEJL 3D - boats/rib.js: the club's RIB (modes spec 6.5): two tapered orange tubes (colors.tube) joined at the bow, a black strake, a GRP hull and a non-skid floor, a console with a wheel and a throttle lever,
// a small windscreen, a 50-60 hp outboard on the transom whose leg tilts up while b.throttle < 0 (reverse) and trims out while planing, a bow handle and a towing post, and "KØS <n>" on both tubes (from b.sailNo).
// L 4.8 x B 2.1 come from KOS.Boats. Pose: heel from b.heel, the hull rides the waves (rig.hullPose) and pitches up by min(0.16, knots / 28 * 0.25) rad while planing; the eye rises 0.1 m when planing.
// The wake (effects.createWake with big:true, a prop-wash patch) and the bow spray from both tubes are drawn by index.js from the same numbers. Dims and rig row are mirrored in classes.json.
// The helm is a skinned sailor (sailors/, R8c): ribStand while planing or above 6 kn, ribSit on the bolster seat behind the console when stopped (blend 0.8 s), looking back at the wake in reverse; for the player the body is on
// layer 1 (the chase camera) and a small hands mesh on layer 0 (the cockpit camera). The console stands 0.15 m taller than before so a standing adult reaches the wheel. view.head (the eye) is the table's and does not move with the pose.
// Boat-local frame: origin mid-hull on the waterline, -Z = bow, +X = starboard, +Y = up. Reads only physics fields (x y heading speed heel throttle planing rudder colors sailNo capsized) and nothing mode-added.
import * as THREE from '../vendor/three.module.min.js';
import { hullPose, createSailorBody } from '../rig.js';
import { looksFor, ribDrive, lodFor, beyondCrew } from '../sailors/index.js';
import { disposeTree, ghostTree } from './kit.js';

export const dims = { length: 4.8, beam: 2.1 };

/** The row of classes.json for this class (the data the tests read). */
export const ROW = {
  mast: 0, boom: 0, boomY: 0, mastZ: 0, sail: null, jib: null, kite: null, motor: true,
  crew: [{ role: 'helm', seat: 'behind the console', hike: 'none' }],
  eye: { h0: [0, 1.55, 0.35], h1: [0, 1.55, 0.35] },
};

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const KN = 1.943844; // knots per m/s
const R_TUBE = 0.27, HALF_L = 2.4, HALF_B = 1.05, TUBE_Y = 0.36;
/** Where the helm stands and sits (boat-local metres): the floor top, the console lift, the standing z, the bolster seat top. */
export const FLOOR_Y = 0.2, CON_Y = 0.15, STAND_Z = 0.6, SEAT = [0, 0.7, 0.78];
/** The tube centre line: x offset (each side) and tube radius at f (0 = bow tip, 1 = stern), with a rounded closed end at both ends. */
export function tubeAt(f) {
  const cap = Math.min(1, Math.sqrt(Math.min(f, 1 - f) / 0.035));
  return { x: (HALF_B - R_TUBE) * Math.pow(sm(0, 0.55, f), 0.85), r: R_TUBE * (0.5 + 0.5 * sm(0, 0.5, f)) * cap, y: TUBE_Y + 0.12 * Math.pow(1 - f, 3), z: -HALF_L + f * 2 * HALF_L };
}
/** Planing pitch (radians, bow up) from the speed in m/s: min(0.16, knots / 28 * 0.25). */
export function planePitch(speedMs) { return Math.min(0.16, Math.abs(speedMs) * KN / 28 * 0.25); }

function tubeGeometry(side) {
  const S = 28, SEG = 14, pos = [], idx = [];
  for (let i = 0; i <= S; i++) {
    const t = tubeAt(i / S);
    for (let k = 0; k < SEG; k++) { const a = k / SEG * Math.PI * 2; pos.push(side * t.x + Math.cos(a) * t.r, t.y + Math.sin(a) * t.r, t.z); }
  }
  for (let i = 0; i < S; i++) for (let k = 0; k < SEG; k++) {
    const a = i * SEG + k, b = i * SEG + (k + 1) % SEG, c = (i + 1) * SEG + k, d = (i + 1) * SEG + (k + 1) % SEG;
    idx.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** A plan outline (hull, strake, floor, water mask): the tube centre line widened by `grow`, from f0 (bow side) to the transom. */
function planShape(grow, f0) {
  const pts = [], N = 22;
  for (let i = 0; i <= N; i++) { const f = f0 + (1 - f0) * i / N, t = tubeAt(Math.max(f, 0.001)); pts.push([Math.max(0.0, t.x + grow * (f < 0.02 ? 0 : 1)), t.z + (i === N ? -0.04 : 0)]); }
  const sh = new THREE.Shape();
  sh.moveTo(0, -pts[0][1]);
  for (const p of pts) sh.lineTo(p[0], -p[1]);
  for (let i = pts.length - 1; i >= 0; i--) sh.lineTo(-pts[i][0], -pts[i][1]);
  sh.closePath();
  return sh;
}
function slab(shape, y0, h) { const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false }); g.rotateX(-Math.PI / 2); g.translate(0, y0, 0); return g; }

function labelOf(sailNo) { const m = /(\d+)\s*$/.exec(String(sailNo == null ? '' : sailNo)); return 'KØS ' + (m ? m[1] : '1'); }
function labelTexture(text) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = 256; c.height = 96;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 96);
  g.fillStyle = '#101214'; g.font = 'bold 62px Arial, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 128, 52);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
/** A curved decal on the outer flank of one tube, along z (the straight part), text reading towards the bow on the starboard side and the stern on the port side. */
function decalGeometry(side, z0, len) {
  const NU = 8, NV = 4, arc = 1.15, pos = [], uv = [], idx = [], r = R_TUBE + 0.004;
  for (let iu = 0; iu <= NU; iu++) for (let iv = 0; iv <= NV; iv++) {
    const z = z0 + len * iu / NU, a = -arc / 2 + arc * iv / NV;
    pos.push(side * ((HALF_B - R_TUBE) + Math.cos(a) * r), TUBE_Y + Math.sin(a) * r, z);
    uv.push(side > 0 ? 1 - iu / NU : iu / NU, iv / NV);
  }
  for (let iu = 0; iu < NU; iu++) for (let iv = 0; iv < NV; iv++) { const a = iu * (NV + 1) + iv, b = a + 1, c = a + NV + 1, d = c + 1; idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** build(THREE, opts) -> BoatView (registry contract). opts.boat is the physics boat; opts.isPlayer: the helm's body is hidden from the cockpit camera (layer 1), the hands show. */
export function build(_THREE, opts) {
  opts = opts || {};
  const b0 = opts.boat || {}, cls = b0.cls || {}, isPlayer = !!opts.isPlayer;
  const col = Object.assign({}, cls.colors || {}, b0.colors || {});
  const L = cls.length || dims.length, B = cls.beam || dims.beam;
  const root = new THREE.Group(), boat = new THREE.Group();
  root.add(boat); root.rotation.order = 'YXZ';
  const std = (color, rough, extra) => new THREE.MeshStandardMaterial(Object.assign({ color, roughness: rough }, extra || {}));
  const M = {
    tube: std(col.tube || col.hull || '#ff7a1a', 0.5), strake: std(col.strake || '#141414', 0.6), hull: std(0xd5d9dc, 0.5), floor: std(0x6a6f74, 0.9), dark: std(0x25282c, 0.55),
    console: std(0x3a3f45, 0.6), steel: std(0xc9ccd0, 0.3, { metalness: 0.8 }), black: std(0x1b1d20, 0.6), glass: std(0x9fd0e6, 0.15, { transparent: true, opacity: 0.35, depthWrite: false }),
    seat: std(0x2a2d31, 0.8),
  };
  const add = (parent, geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };
  // hull, strake, floor, transom
  const tubes = [-1, 1].map(s => { const m = new THREE.Mesh(tubeGeometry(s), M.tube); m.castShadow = m.receiveShadow = true; boat.add(m); return m; });
  add(boat, slab(planShape(0, 0.12), -0.1, 0.22), M.hull, 0, 0, 0);
  add(boat, slab(planShape(0.04, 0.14), 0.1, 0.07), M.strake, 0, 0, 0);
  const floor = add(boat, slab(planShape(0, 0.2), 0.17, 0.03), M.floor, 0, 0, 0); floor.receiveShadow = true;
  add(boat, new THREE.BoxGeometry(1.64, 0.5, 0.08), M.hull, 0, 0.36, HALF_L - 0.06);
  const mask = new THREE.Mesh(new THREE.ShapeGeometry(planShape(0, 0.08)).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ colorWrite: false })); // keeps the water out of the floor, like the dinghies
  mask.position.y = 0.3; mask.renderOrder = 1; boat.add(mask);
  // console: body, dash, windscreen, grab rail, wheel (follows b.rudder), throttle lever (follows b.throttle)
  const con = new THREE.Group(); con.position.y = CON_Y; boat.add(con);
  add(con, new THREE.BoxGeometry(0.62, 0.62 + CON_Y, 0.55), M.console, 0, 0.5 - CON_Y / 2, -0.05);
  add(con, new THREE.BoxGeometry(0.64, 0.05, 0.5), M.dark, 0, 0.83, -0.07).rotation.x = 0.18;
  const screen = add(con, new THREE.BoxGeometry(0.6, 0.3, 0.015), M.glass, 0, 1.0, -0.28); screen.rotation.x = -0.35;
  for (const s of [-1, 1]) add(con, new THREE.CylinderGeometry(0.012, 0.012, 0.32, 6), M.black, s * 0.3, 1.0, -0.28).rotation.x = -0.35;
  add(con, new THREE.TorusGeometry(0.1, 0.012, 6, 10, Math.PI), M.steel, 0, 1.17, -0.31).rotation.x = -0.35;
  const wheelTilt = new THREE.Group(); wheelTilt.position.set(0, 0.93, 0.26); wheelTilt.rotation.x = -0.6; con.add(wheelTilt);
  const wheel = new THREE.Group(); wheelTilt.add(wheel);
  wheel.add(new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.016, 6, 16), M.black));
  for (let i = 0; i < 3; i++) { const sp = add(wheel, new THREE.BoxGeometry(0.3, 0.012, 0.012), M.black, 0, 0, 0); sp.rotation.z = i * Math.PI / 3; }
  const lever = new THREE.Group(); lever.position.set(0.3, 0.86, 0.12); con.add(lever);
  add(lever, new THREE.CylinderGeometry(0.012, 0.012, 0.2, 6), M.steel, 0, 0.1, 0);
  add(lever, new THREE.SphereGeometry(0.03, 8, 6), M.black, 0, 0.21, 0);
  // the helm's bolster seat behind the console: a pedestal and a padded top (a small rounded box), top at SEAT[1]
  const seat = new THREE.Group(); seat.position.set(0, 0, SEAT[2]); boat.add(seat);
  add(seat, new THREE.CylinderGeometry(0.05, 0.06, SEAT[1] - 0.08 - FLOOR_Y, 8), M.dark, 0, (SEAT[1] - 0.08 + FLOOR_Y) / 2, 0);
  const pad = add(seat, new THREE.BoxGeometry(0.24, 0.08, 0.3), M.seat, 0, SEAT[1] - 0.04, 0); pad.castShadow = true;
  add(seat, new THREE.BoxGeometry(0.24, 0.05, 0.07), M.seat, 0, SEAT[1] + 0.005, 0.13); // the bolster's raised back edge
  // bow handle and towing post
  add(boat, new THREE.TorusGeometry(0.1, 0.014, 6, 10, Math.PI), M.steel, 0, 0.53, -HALF_L + 0.2).rotation.z = 0;
  add(boat, new THREE.CylinderGeometry(0.04, 0.045, 0.5, 8), M.steel, 0, 0.45, -1.15);
  add(boat, new THREE.TorusGeometry(0.06, 0.012, 6, 10), M.steel, 0, 0.7, -1.15).rotation.x = Math.PI / 2;
  // outboard: pivot on the transom top; the foot swings aft and up when tilted
  const engine = new THREE.Group(); engine.position.set(0, 0.55, HALF_L + 0.02); boat.add(engine);
  add(engine, new THREE.BoxGeometry(0.3, 0.26, 0.1), M.dark, 0, -0.04, -0.06);
  add(engine, new THREE.BoxGeometry(0.34, 0.34, 0.5), M.dark, 0, 0.25, 0.14);
  add(engine, new THREE.BoxGeometry(0.34, 0.09, 0.5), M.tube, 0, 0.45, 0.14);
  add(engine, new THREE.BoxGeometry(0.14, 0.72, 0.26), M.dark, 0, -0.4, 0.14);
  add(engine, new THREE.BoxGeometry(0.4, 0.02, 0.34), M.dark, 0, -0.66, 0.2);
  add(engine, new THREE.CylinderGeometry(0.075, 0.075, 0.42, 10), M.dark, 0, -0.78, 0.2).rotation.x = Math.PI / 2;
  const prop = new THREE.Group(); prop.position.set(0, -0.78, 0.43); engine.add(prop);
  prop.add(new THREE.Mesh(new THREE.TorusGeometry(0.14, 0.014, 6, 14), M.steel)); // the propeller shroud
  for (let i = 0; i < 3; i++) { const bl = add(prop, new THREE.BoxGeometry(0.26, 0.05, 0.012), M.steel, 0, 0, 0); bl.rotation.z = i * Math.PI / 3; }
  // the helm: a skinned sailor (R8c); the head is the eye point of the table (unchanged), the pose its own
  const head = new THREE.Vector3(ROW.eye.h0[0], ROW.eye.h0[1], ROW.eye.h0[2]);
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const wheelC = [wheelTilt.position.x, wheelTilt.position.y + CON_Y, wheelTilt.position.z], leverC = [lever.position.x, lever.position.y + CON_Y, lever.position.z];
  const aview = { poser: null, rib: { wheel: wheelC, lever: leverC, seat: SEAT, floorY: FLOOR_Y, standZ: STAND_Z } };
  const look = looksFor({ cls: 'rib', index: 0, isPlayer, profile: isPlayer && opts.sailor ? opts.sailor.profile : null, sailNo: b0.sailNo, trim: col.tube });
  const helm = createSailorBody(boat, null, { look, firstPerson: isPlayer, aview, R: null, role: 'helm', solve: ribDrive });
  const sailor = helm.sailor, body = helm.body;
  // "KØS n" on both tubes
  let label = labelOf(b0.sailNo), labelTex = labelTexture(label), decals = [];
  const decalMat = labelTex ? new THREE.MeshBasicMaterial({ map: labelTex, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }) : null;
  if (decalMat) for (const s of [-1, 1]) { const d = new THREE.Mesh(decalGeometry(s, 0.55, 1.5), decalMat); boat.add(d); decals.push(d); }
  // far AI: a box
  const lod = new THREE.Group();
  lod.add(new THREE.Mesh(new THREE.BoxGeometry(B * 0.9, 0.5, L), new THREE.MeshLambertMaterial({ color: col.tube || '#ff7a1a' })));
  lod.children[0].position.y = 0.3;
  const lodEng = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.6, 0.4), new THREE.MeshLambertMaterial({ color: 0x25282c })); lodEng.position.set(0, 0.4, HALF_L + 0.2); lod.add(lodEng);
  lod.visible = false; root.add(lod);

  let ghostOn = false, planeK = 0, pitchX = 0, tilt = 0, propRot = 0, lastNo = b0.sailNo, wheelRot = 0, thr = 0;
  const view = {
    root, pose: null, head, tiller: wheel, isPlayer, lod: false, ghost: false, slam: 0, info: null,
    setHull(c) { M.tube.color.set(c); lod.children[0].material.color.set(c); },
    setSailNo(text) {
      label = labelOf(text);
      if (!decalMat) return;
      const old = decalMat.map; decalMat.map = labelTex = labelTexture(label); decalMat.needsUpdate = true; if (old) old.dispose();
    },
    setGhost(on) {
      if (on === ghostOn) return; ghostOn = on; view.ghost = on; ghostTree(root, on); sailor.setGhost(on);
      M.glass.transparent = true; M.glass.opacity = on ? 0.18 : 0.35; M.glass.depthWrite = false;
      if (decalMat) { decalMat.transparent = true; decalMat.opacity = on ? 0.5 : 1; decalMat.depthWrite = false; }
    },
    crewOf(i) { return i === 0 ? { head, hip: V(0, 0.98, 0.37), side: 0 } : null; },
    /** 'wet' (0..100) darkens the helm's clothes; a RIB has no swamped or capsized look (cosmetic hook of the registry contract). */
    setCrewMood(mood, w) { sailor.setWet(mood === 'wet' ? clamp((w || 0) / 100, 0, 1) : 0); },
    update(b, dt, ctx) {
      const st = hullPose(ctx.waves, b, view, dt, ctx.t);
      view.slam = st.slam;
      const low = !isPlayer && (ctx.quality.aiDetail === 'low' || (ctx.quality.aiDetail === 'lod120' && ctx.dist > 120) || beyondCrew(ctx.dist, ctx.quality, view.lod));
      if (low !== view.lod) { view.lod = low; lod.visible = low; boat.visible = !low; }
      const k = 1 - Math.exp(-dt / 0.35);
      const planing = !!b.planing && !b.capsized;
      planeK += ((planing ? 1 : 0) - planeK) * k;
      pitchX += ((planing ? planePitch(b.speed) : 0) - pitchX) * k;
      root.rotation.x += pitchX; // the bow rides up while planing (smoothed), on top of the wave pitch hullPose set
      root.position.y += 0.05 * planeK;
      head.y = ROW.eye.h0[1] + 0.1 * planeK;
      if (low) { if (!isPlayer) sailor.setLod(3); return; }
      { const lv = !isPlayer && ctx.quality && ctx.quality.crew === false ? 3 : lodFor(ctx.dist || 0, ctx.quality, isPlayer); sailor.setLod(lv); sailor.mesh.castShadow = !!(ctx.quality && ctx.quality.shadows); }
      helm.pose(b, dt, st);
      thr += ((b.throttle || 0) - thr) * (1 - Math.exp(-dt / 0.12));
      // engine: tilts up in reverse, trims out a little when planing; the propeller turns with the throttle
      const wantTilt = (b.throttle || 0) < -0.05 ? 0.9 : planeK > 0.5 ? 0.1 : 0;
      tilt += (wantTilt - tilt) * (1 - Math.exp(-dt / 0.3));
      engine.rotation.x = -tilt;
      propRot += (b.throttle || 0) * 24 * dt; prop.rotation.z = propRot;
      wheelRot += (-(b.rudder || 0) * 2.4 - wheelRot) * (1 - Math.exp(-dt / 0.12)); wheel.rotation.z = wheelRot;
      lever.rotation.x = -thr * 0.7;
      if (b.sailNo !== lastNo) { lastNo = b.sailNo; view.setSailNo(b.sailNo); }
    },
    dispose() { helm.dispose(); disposeTree(root); if (labelTex) labelTex.dispose(); },
  };
  tubes[0].geometry.computeBoundingBox(); tubes[1].geometry.computeBoundingBox();
  const bb0 = tubes[0].geometry.boundingBox, bb1 = tubes[1].geometry.boundingBox;
  view.info = {
    id: 'rib', length: Math.max(bb0.max.z, bb1.max.z) - Math.min(bb0.min.z, bb1.min.z), beam: Math.max(bb0.max.x, bb1.max.x) - Math.min(bb0.min.x, bb1.min.x),
    tubes, tubeMaterial: M.tube, strakeMaterial: M.strake, engine, engineTilt: () => tilt, prop, wheel, lever, console: con, windscreen: screen, decals, label: () => label, planeK: () => planeK, pitch: () => pitchX,
    crew: ROW.crew.length, figures: 1, rootGroup: boat, body, gloves: [], mask, seat, sailor, sailors: isPlayer ? [] : [sailor], look, playerLook: isPlayer ? look : null, cockpitBody: isPlayer ? body : null, helm, standW: () => (helm.st.sw == null ? 0 : helm.st.sw), anchors: aview.rib,
  };
  return view;
}
