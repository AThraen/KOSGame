// KØS SEJL 3D - cameras.js (spec 10): cockpit, chase and TV cameras, look-drag, the water clamp and the FOV by aspect.
//   createCameras({ camera, waves, isLand(x, y), reduced() }) -> { mode, setMode(id), update(dt, ctx), beginLook(), lookBy(dx, dy), endLook(), setGyro(yaw, pitch), state, dispose }
//   update(dt, ctx): ctx = { me, model (the BoatView of the followed boat), t, windDir (the direction the wind comes FROM, rad), course, phase,
//                            focus (boat to follow, default me; the cockpit camera is the player's own eye only), frame() -> {x,y,duel?} (optional, blended 0.4 into the TV vantage; duel: true takes the midpoint with the followed boat and backs the vantage off by their distance),
//                            force ('cockpit'|'chase'|'tv'|null overrides the chosen mode) }
// Pure view code: reads the feed, moves the three.js camera, never writes back. Game axes: x east, y south (three z), heading h points to (sin h, -cos h).
import * as THREE from './vendor/three.module.min.js';

export const IDS = ['cockpit', 'chase', 'tv'];
export const NEAR = { cockpit: 0.08, chase: 0.35, tv: 1.2 };
export const LOOK_YAW = 110 * Math.PI / 180, LOOK_PITCH = 35 * Math.PI / 180, SNAP_AFTER = 3; // spec 10
export const MIN_ABOVE_WATER = 0.9, MIN_ABOVE_WATER_RIB = 1.3, OPTI_L = 2.31, RIB_FAST = 3; // a RIB faster than 3 m/s (or planing) throws spray: the camera rises
export const FRAME_BLEND = 0.4;
export const DUEL_BACK = 0.8, DUEL_MIN = 10, DUEL_UP = 0.1; // a frame() with duel: true (soslag) is the midpoint of the two boats; the TV vantage backs off by 0.8 x their distance + 10 m and rises 0.1 m per metre of it

/** Chase camera, anchored on the Optimist (spec 5.1): distance behind, height above and look-ahead for a followed boat of length L (m). */
export function chaseFor(L) {
  const l = isFinite(L) && L > 0 ? L : OPTI_L;
  return { dist: clamp(6 + 2.3 * (l - OPTI_L), 6, 1.8 * l + 4), height: 2.2 + 0.35 * Math.max(0, l - OPTI_L), ahead: l / 6 };
}
export const ROLL_GAIN = 0.6, ROLL_GAIN_REDUCED = 0.25;
export const TV_EVERY = 20, TV_DIST = 25;

/** Portrait phones (aspect under about 0.95): the chase camera sits further back and higher and tips down, so the boat stands in the upper middle of the screen, over the thumb controls,
 *  with water ahead of it. 0 at aspect >= 0.95, 1 at aspect <= 0.7 (a phone is 0.45 to 0.6). */
export const CHASE_PORTRAIT = { dist: 1.25, height: 1.4, pitch: 15 * Math.PI / 180 };
export function portraitK(aspect) { return isFinite(aspect) ? clamp((0.95 - aspect) / 0.25, 0, 1) : 0; }

/** FOV by aspect (spec 10): portrait 88, wide 76, ultrawide 66. */
export function fovFor(aspect) { return aspect < 1 ? 88 : aspect > 1.9 ? 66 : 76; }
/** The next camera in the C-key cycle. */
export function nextId(id) { return IDS[(IDS.indexOf(id) + 1) % IDS.length]; }

const wrapPi = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
// TV vantage candidates, relative to the direction the wind comes from: windward first, then the sides, then downwind
const TV_ANGLES = [0, 0.9, -0.9, 1.57, -1.57, 2.3, -2.3, Math.PI];

export function createCameras({ camera, waves, isLand, reduced }) {
  let mode = 'cockpit';
  const st = { lookYaw: 0, lookPitch: 0, gyroYaw: 0, gyroPitch: 0, dragging: false, idle: 0, chaseYaw: null, tvAng: null, tvDist: TV_DIST, tvT: 1e9, reduced: false, redT: 0, clampedUp: 0 };
  const euler = new THREE.Euler(0, 0, 0, 'YXZ'), tmp = new THREE.Vector3(), aim = new THREE.Vector3(), tvPos = new THREE.Vector3();
  let tvReady = false, aimReady = false, lastEff = null, lastSubj = null;

  function setMode(id) {
    if (!IDS.includes(id)) return mode;
    mode = id;
    camera.near = NEAR[id];
    camera.updateProjectionMatrix();
    tvReady = false; aimReady = false; st.chaseYaw = null; st.tvT = 1e9; lastEff = null; // update() re-applies the near plane of the camera actually in use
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
    const subj = ctx.focus || me; // the boat the camera follows
    // the cockpit is the player's own eye: following someone else turns it into the chase; a mode can force a camera
    let eff = ctx.force && IDS.includes(ctx.force) ? ctx.force : mode;
    if (eff === 'cockpit' && subj !== me) eff = 'chase';
    if (subj !== lastSubj) { // the followed boat changed (live watch: the leader changed): cut to it, no fly-over of the fleet
      if (lastSubj) { tvReady = false; aimReady = false; st.chaseYaw = null; st.tvT = 1e9; }
      lastSubj = subj;
    }
    if (eff !== lastEff) {
      if (lastEff) { tvReady = false; aimReady = false; st.chaseYaw = null; st.tvT = 1e9; }
      lastEff = eff; camera.near = NEAR[eff]; camera.updateProjectionMatrix();
    }
    st.redT -= dt;
    if (st.redT <= 0) { st.redT = 1; try { st.reduced = !!(reduced && reduced()); } catch (e) { st.reduced = false; } }
    // look-drag snaps back to centre after 3 s without a drag
    if (!st.dragging) {
      st.idle += dt;
      if (st.idle > SNAP_AFTER) { const k = Math.exp(-dt * 4); st.lookYaw *= k; st.lookPitch *= k; if (Math.abs(st.lookYaw) < 1e-4) st.lookYaw = 0; if (Math.abs(st.lookPitch) < 1e-4) st.lookPitch = 0; }
    }
    const root = model.root, heave = model.pose ? model.pose.heave : 0;
    if (eff === 'cockpit') {
      tmp.copy(model.head); root.localToWorld(tmp);
      if (model.cockpitLift) tmp.y += model.cockpitLift * clamp((Math.cos(root.rotation.z) - 0.3) / 0.4, 0, 1); // a crew sits right in front of the helm: look over their heads (not when capsized: the eye stays with the swimmer)
      const g = st.reduced ? ROLL_GAIN_REDUCED : ROLL_GAIN;
      // look = the drag plus the phone's own turn (gyro.js, opt-in): the sum stays inside the look-drag limits
      const ly = clamp(st.lookYaw + st.gyroYaw, -LOOK_YAW, LOOK_YAW), lp = clamp(st.lookPitch + st.gyroPitch, -LOOK_PITCH, LOOK_PITCH);
      euler.set(root.rotation.x * g + lp, -me.heading - ly, root.rotation.z * g, 'YXZ');
      camera.position.copy(tmp);
      camera.quaternion.setFromEuler(euler);
    } else if (eff === 'chase') {
      const ch = chaseFor(subj.cls && subj.cls.length), pk = portraitK(camera.aspect);
      ch.dist *= 1 + (CHASE_PORTRAIT.dist - 1) * pk; ch.height *= 1 + (CHASE_PORTRAIT.height - 1) * pk;
      if (st.chaseYaw == null) st.chaseYaw = subj.heading;
      st.chaseYaw += wrapPi(subj.heading - st.chaseYaw) * (1 - Math.exp(-dt * 3));
      const yw = st.chaseYaw + st.lookYaw, sn = Math.sin(yw), cs = -Math.cos(yw);
      camera.position.set(subj.x - sn * ch.dist, heave + ch.height, subj.y - cs * ch.dist);
      aim.set(subj.x + Math.sin(subj.heading) * ch.ahead, heave + 0.7 + st.lookPitch * 4, subj.y - Math.cos(subj.heading) * ch.ahead);
      camera.lookAt(aim);
      if (pk > 0) camera.rotateX(-CHASE_PORTRAIT.pitch * pk); // tip down: the boat rises in the frame (no roll is added, the horizon stays level)
    } else {
      const wd = ctx.windDir || 0;
      st.tvT += dt;
      if (st.tvT >= TV_EVERY || (st.tvAng != null && !tvOk(subj, st.tvAng, st.tvDist, wd))) { st.tvT = 0; chooseTv(subj, wd); }
      // the framed point: the followed boat, or (a mode's frame(): target ring, berth, opponent) 0.4 of the way to that point
      let cx = subj.x, cy = subj.y, span = 0;
      if (typeof ctx.frame === 'function') {
        let fp = null; try { fp = ctx.frame(); } catch (e) { fp = null; }
        if (fp && isFinite(fp.x) && isFinite(fp.y)) {
          if (fp.duel) { cx = (cx + fp.x) / 2; cy = (cy + fp.y) / 2; span = Math.hypot(fp.x - subj.x, fp.y - subj.y); } // the duel camera (soslag): the midpoint of the two boats, backed off by their distance
          else { cx = cx * (1 - FRAME_BLEND) + fp.x * FRAME_BLEND; cy = cy * (1 - FRAME_BLEND) + fp.y * FRAME_BLEND; }
        }
      }
      let dx, dy, h;
      if (st.tvAng == null) { dx = -Math.sin(subj.heading); dy = Math.cos(subj.heading); h = 3; tmp.set(cx + dx * 8, heave + h, cy + dy * 8); }
      else { dx = Math.sin(wd + st.tvAng); dy = -Math.cos(wd + st.tvAng); const dd = Math.max(st.tvDist, span * DUEL_BACK + DUEL_MIN); tmp.set(cx + dx * dd, heave + 6 + span * DUEL_UP, cy + dy * dd); }
      if (!tvReady) { tvPos.copy(tmp); tvReady = true; } else tvPos.lerp(tmp, 1 - Math.exp(-dt * 1.2));
      camera.position.copy(tvPos);
      // before the start the start line is framed with the boat; afterwards the boat
      let ax = cx, ay = cy;
      if (ctx.phase === 'pre' && ctx.course && ctx.course.mid) { ax = cx * 0.6 + ctx.course.mid.x * 0.4; ay = cy * 0.6 + ctx.course.mid.y * 0.4; }
      tmp.set(ax, heave + 1, ay);
      if (!aimReady) { aim.copy(tmp); aimReady = true; } else aim.lerp(tmp, 1 - Math.exp(-dt * 3));
      camera.lookAt(aim);
    }
    // never under the sea (spec 10): the eye stays at least 0.9 m above the wave surface under it
    // a RIB at speed raises the floor to 1.3 m so the eye is never in its own spray
    const fast = subj.cls && subj.cls.id === 'rib' && (subj.planing || Math.abs(subj.speed || 0) > RIB_FAST);
    const floor = waves.height(camera.position.x, camera.position.z, t) + (fast ? MIN_ABOVE_WATER_RIB : MIN_ABOVE_WATER);
    if (camera.position.y < floor) { camera.position.y = floor; st.clampedUp++; }
  }

  function beginLook() { st.dragging = true; st.idle = 0; }
  function lookBy(dx, dy) {
    st.lookYaw = clamp(st.lookYaw + dx * 0.0045, -LOOK_YAW, LOOK_YAW);
    st.lookPitch = clamp(st.lookPitch - dy * 0.003, -LOOK_PITCH, LOOK_PITCH);
    st.idle = 0;
  }
  function endLook() { st.dragging = false; st.idle = 0; }
  /** The phone's turn from its baseline (gyro.js look, rad; yaw > 0 = right). Only the cockpit camera uses it; 0, 0 = off. */
  function setGyro(yaw, pitch) { st.gyroYaw = isFinite(yaw) ? yaw : 0; st.gyroPitch = isFinite(pitch) ? pitch : 0; }

  setMode('cockpit');
  return { get mode() { return mode; }, setMode, update, beginLook, lookBy, endLook, setGyro, state: st, dispose() { /* nothing is held */ } };
}
