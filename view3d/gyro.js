// KØS SEJL 3D - gyro.js: look around in the cockpit camera by turning the phone (opt-in, ⋯ menu "Se med telefonen").
//   lookFrom(alpha, beta, gamma, screenDeg) -> { yaw, pitch } (rad): where the phone's back camera points. yaw grows to the LEFT (counter-clockwise
//                                             seen from above, like alpha), pitch grows upwards; null when the reading is incomplete.
//   createGyro({ cfg }) -> { feed(alpha, beta, gamma, screenDeg, dtS), recentre(), look: { yaw, pitch } (the cameras' units: yaw > 0 = look right) }
// The view turns by how far the phone has turned from a baseline, and the baseline follows the phone slowly (GYRO.yawTau / pitchTau), so a
// player who slumps on the sofa or turns the chair ends up looking ahead again. Readings never leave the device. Pure: no DOM, no three.js.

export const GYRO = {
  yawTau: 12,     // s: the baseline follows the phone's heading with this time constant (a slow re-centre)
  pitchTau: 6,    // s: and its tilt faster (how a phone is held drifts more than where the player faces)
  flatDeg: 65,    // the phone this close to flat (screen up or down): its heading is meaningless, the yaw holds still
  maxYaw: 110 * Math.PI / 180, maxPitch: 35 * Math.PI / 180, // the same limits as look-drag (cameras.js LOOK_YAW / LOOK_PITCH)
  gain: 1,        // 1: the view turns exactly as much as the phone
};
const D2R = Math.PI / 180;
const wrap = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

/**
 * The direction the phone's back camera points, from a W3C deviceorientation reading (Z-X'-Y'' intrinsic: alpha about the earth's up axis,
 * beta about the device's x, gamma about its y). Forward = the device's -z axis (out of its back), the same whether the phone is held upright
 * or sideways: the screen rotation (screen.orientation.angle) only spins the picture about that axis, so it is accepted and not needed.
 */
export function lookFrom(alpha, beta, gamma, screenDeg) {
  if (!(Number.isFinite(alpha) && Number.isFinite(beta) && Number.isFinite(gamma))) return null; // (a missing reading is null, and isFinite(null) is true)
  const a = alpha * D2R, b = beta * D2R, g = gamma * D2R;
  const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
  // R = Rz(a) * Rx(b) * Ry(g) (earth frame: x east, y north, z up); the device's -z axis in earth coordinates is -(third column of R)
  const fx = -(ca * sg + sa * sb * cg), fy = -(sa * sg - ca * sb * cg), fz = -(cb * cg);
  void screenDeg; // the back camera's direction does not depend on the screen rotation; kept in the signature for callers and tests
  const h = Math.hypot(fx, fy);
  return { yaw: Math.atan2(-fx, fy), pitch: Math.atan2(fz, h), flat: Math.abs(Math.atan2(fz, h)) > GYRO.flatDeg * D2R };
}

export function createGyro(o) {
  const C = Object.assign({}, GYRO, (o && o.cfg) || {});
  let base = null, last = null;
  const look = { yaw: 0, pitch: 0 };
  function feed(alpha, beta, gamma, screenDeg, dt) {
    const f = lookFrom(alpha, beta, gamma, screenDeg);
    if (!f) return look;
    if (!base) base = { yaw: f.yaw, pitch: f.pitch };
    const yaw = f.flat && last ? last.yaw : f.yaw; // a phone lying flat: hold the heading
    last = { yaw, pitch: f.pitch };
    const s = Math.max(0, Math.min(1, dt || 0));
    base.yaw = wrap(base.yaw + wrap(yaw - base.yaw) * (1 - Math.exp(-s / C.yawTau)));
    base.pitch += (f.pitch - base.pitch) * (1 - Math.exp(-s / C.pitchTau));
    look.yaw = clamp(-wrap(yaw - base.yaw) * C.gain, -C.maxYaw, C.maxYaw); // alpha grows to the left; the cameras' yaw grows to the right
    look.pitch = clamp((f.pitch - base.pitch) * C.gain, -C.maxPitch, C.maxPitch);
    return look;
  }
  function recentre() { base = last ? { yaw: last.yaw, pitch: last.pitch } : null; look.yaw = 0; look.pitch = 0; }
  return { feed, recentre, look };
}
