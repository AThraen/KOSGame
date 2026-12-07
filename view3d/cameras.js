// KØS SEJL 3D - cameras.js (spec 10): cockpit, chase and TV cameras, look-drag, the water clamp and the FOV by aspect.
//   createCameras({ camera, waves, isLand(x, y), reduced() }) -> { mode, setMode(id), update(dt, ctx), beginLook(), lookBy(dx, dy), endLook(), state, dispose }
//   update(dt, ctx): ctx = { me, model (the player's BoatView), t, windDir (the direction the wind comes FROM, rad), course, phase }
// Pure view code: reads the feed, moves the three.js camera, never writes back. Game axes: x east, y south (three z), heading h points to (sin h, -cos h).
import * as THREE from './vendor/three.module.min.js';

export const IDS = ['cockpit', 'chase', 'tv'];
export const NEAR = { cockpit: 0.08, chase: 0.35, tv: 1.2 };
export const LOOK_YAW = 110 * Math.PI / 180, LOOK_PITCH = 35 * Math.PI / 180, SNAP_AFTER = 3; // spec 10
export const MIN_ABOVE_WATER = 0.9;
export const ROLL_GAIN = 0.6, ROLL_GAIN_REDUCED = 0.25;
export const TV_EVERY = 20, TV_DIST = 25;

/** FOV by aspect (spec 10): portrait 88, wide 76, ultrawide 66. */
export function fovFor(aspect) { return aspect < 1 ? 88 : aspect > 1.9 ? 66 : 76; }
/** The next camera in the C-key cycle. */
export function nextId(id) { return IDS[(IDS.indexOf(id) + 1) % IDS.length]; }

const wrapPi = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
// TV vantage candidates, relative to the direction the wind comes from: windward first, then the sides, then downwind
const TV_ANGLES = [0, 0.9, -0.9, 1.57, -1.57, 2.3, -2.3, Math.PI];

export function createCameras({ camera, waves, isLand, reduced }) {
  let mode = 'cockpit';
  const st = { lookYaw: 0, lookPitch: 0, dragging: false, idle: 0, chaseYaw: null, tvAng: null, tvDist: TV_DIST, tvT: 1e9, reduced: false, redT: 0, clampedUp: 0 };
  const euler = new THREE.Euler(0, 0, 0, 'YXZ'), tmp = new THREE.Vector3(), aim = new THREE.Vector3(), tvPos = new THREE.Vector3();
  let tvReady = false, aimReady = false;

  function setMode(id) {
    if (!IDS.includes(id)) return mode;
    mode = id;
    camera.near = NEAR[id];
    camera.updateProjectionMatrix();
    tvReady = false; aimReady = false; st.chaseYaw = null; st.tvT = 1e9;
    return mode;
  }

  const landAt = (x, y) => { try { return !!isLand(x, y); } catch (e) { return false; } };
  // a vantage is good when neither it nor the point half way to the boat is on land
  function tvOk(me, ang, dist, wd) {
    const dx = Math.sin(wd + ang), dy = -Math.cos(wd + ang);
    return !landAt(me.x + dx * dist, me.y + dy * dist) && !landAt(me.x + dx * dist * 0.5, me.y + dy * dist * 0.5) && !landAt(me.x + dx * dist * 1.25, me.y + dy * dist * 1.25);
  }
  function chooseTv(me, wd) {
    for (const dist of [TV_DIST, 15, 8]) {
      for (const a of TV_ANGLES) if (tvOk(me, a, dist, wd)) { st.tvAng = a; st.tvDist = dist; return; }
    }
    st.tvAng = null; // boxed in by land: fall back to the chase position
  }

  function update(dt, ctx) {
    const { me, model, t } = ctx;
    st.redT -= dt;
    if (st.redT <= 0) { st.redT = 1; try { st.reduced = !!(reduced && reduced()); } catch (e) { st.reduced = false; } }
    // look-drag snaps back to centre after 3 s without a drag
    if (!st.dragging) {
      st.idle += dt;
      if (st.idle > SNAP_AFTER) { const k = Math.exp(-dt * 4); st.lookYaw *= k; st.lookPitch *= k; if (Math.abs(st.lookYaw) < 1e-4) st.lookYaw = 0; if (Math.abs(st.lookPitch) < 1e-4) st.lookPitch = 0; }
    }
    const root = model.root, heave = model.pose ? model.pose.heave : 0;
    if (mode === 'cockpit') {
      tmp.copy(model.head); root.localToWorld(tmp);
      const g = st.reduced ? ROLL_GAIN_REDUCED : ROLL_GAIN;
      euler.set(root.rotation.x * g + st.lookPitch, -me.heading - st.lookYaw, root.rotation.z * g, 'YXZ');
      camera.position.copy(tmp);
      camera.quaternion.setFromEuler(euler);
    } else if (mode === 'chase') {
      if (st.chaseYaw == null) st.chaseYaw = me.heading;
      st.chaseYaw += wrapPi(me.heading - st.chaseYaw) * (1 - Math.exp(-dt * 3));
      const yw = st.chaseYaw + st.lookYaw, sn = Math.sin(yw), cs = -Math.cos(yw);
      camera.position.set(me.x - sn * 6, heave + 2.2, me.y - cs * 6);
      aim.set(me.x + Math.sin(me.heading) * 2, heave + 0.7 + st.lookPitch * 4, me.y - Math.cos(me.heading) * 2);
      camera.lookAt(aim);
    } else {
      const wd = ctx.windDir || 0;
      st.tvT += dt;
      if (st.tvT >= TV_EVERY || (st.tvAng != null && !tvOk(me, st.tvAng, st.tvDist, wd))) { st.tvT = 0; chooseTv(me, wd); }
      let dx, dy, h;
      if (st.tvAng == null) { dx = -Math.sin(me.heading); dy = Math.cos(me.heading); h = 3; tmp.set(me.x + dx * 8, heave + h, me.y + dy * 8); }
      else { dx = Math.sin(wd + st.tvAng); dy = -Math.cos(wd + st.tvAng); tmp.set(me.x + dx * st.tvDist, heave + 6, me.y + dy * st.tvDist); }
      if (!tvReady) { tvPos.copy(tmp); tvReady = true; } else tvPos.lerp(tmp, 1 - Math.exp(-dt * 1.2));
      camera.position.copy(tvPos);
      // before the start the start line is framed with the boat; afterwards the boat
      let ax = me.x, ay = me.y;
      if (ctx.phase === 'pre' && ctx.course && ctx.course.mid) { ax = me.x * 0.6 + ctx.course.mid.x * 0.4; ay = me.y * 0.6 + ctx.course.mid.y * 0.4; }
      tmp.set(ax, heave + 1, ay);
      if (!aimReady) { aim.copy(tmp); aimReady = true; } else aim.lerp(tmp, 1 - Math.exp(-dt * 3));
      camera.lookAt(aim);
    }
    // never under the sea (spec 10): the eye stays at least 0.9 m above the wave surface under it
    const floor = waves.height(camera.position.x, camera.position.z, t) + MIN_ABOVE_WATER;
    if (camera.position.y < floor) { camera.position.y = floor; st.clampedUp++; }
  }

  function beginLook() { st.dragging = true; st.idle = 0; }
  function lookBy(dx, dy) {
    st.lookYaw = clamp(st.lookYaw + dx * 0.0045, -LOOK_YAW, LOOK_YAW);
    st.lookPitch = clamp(st.lookPitch - dy * 0.003, -LOOK_PITCH, LOOK_PITCH);
    st.idle = 0;
  }
  function endLook() { st.dragging = false; st.idle = 0; }

  setMode('cockpit');
  return { get mode() { return mode; }, setMode, update, beginLook, lookBy, endLook, state: st, dispose() { /* nothing is held */ } };
}
