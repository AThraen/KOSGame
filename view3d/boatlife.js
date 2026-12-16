// KØS SEJL 3D - boatlife.js
// Boat scenery, life on the water (design spec 2026-12-09-view3d-boat-scenery-design.md, 4 Agent, 10.1-10.4). Pure ESM: no three.js, no DOM, no Math.random / Date / performance, never
// KOS.Physics.createBoat (its global id counter would shift the AI seeds). Uses the KOS.Boats / KOS.Physics globals (cls, polar, idealBoom) like the other view3d modules.
//   REGIONS, makeIsWater(World)               the two regions (bay, Sound) and the water test the part hands to stepAgent
//   regionActive / classesFor / popFor        10.1: when a region is populated, with which classes, how many
//   createAgent(opts) / createGroup(opts, n)  the agent record with a hand-built physics-like `b`; createGroup adds the Optimist training line followers
//   stepAgent(agent, dt, env)                 10.2 / 10.3: the kinematic sailing model, allocation-free in steady state
//   spawnPoint(spec, env, out)                10.4: a point in the distance band, outside the view cone and the keep-clear discs, in water of the class's depth
//   shouldDespawn(agent, env, presetId, index, cap)   10.4: why an agent should be freed (a reason string) or null
//   createModelPool / poolTake / poolPut      10.4: a model pool per class (cap 2), put returns the model to dispose when over the cap
// env = { wind: {at(x, y, out) -> {dir, speed}}, isWater(x, y, minDepth), keepClear: [{x, y, r}], nClear, camera: {x, y}, forward?: {x, y}, player: {x, y, vx, vy, r?}|null,
//         others: Agent[], nOthers?, regionActive?: bool, now? }. Wind: radians FROM, knots (the physics convention). Game metres, heading radians (0 = -y), y down.

import { hashStr } from './moorings.js';

const PI = Math.PI, TAU = PI * 2, D2R = PI / 180;
export const SPEED_K = 0.85;          // scenery boats are not racing
export const KT = 0.514444;           // m/s per knot
export const WPT_MIN_DIST = 150, WPT_MARGIN = 40, WPT_REACH = 30, MAX_WPT = 4;
export const CORRIDOR = 45;           // m: lateral offset from the rhumb line that makes a beat / run tack or gybe
export const STUCK_T = 5, STUCK_D = 1;
export const HARD_CLEAR_R = 12, DISC_GHOST_T = 3, DISC_GHOST_FRAC = 0.92;
export const AVOID_HOLD = 6, AVOID_H = 40, RANK_H = 60;            // s: CPA horizon
export const R_PLAYER = 70, R_AGENT = 30;
export const SPAWN_BAND = { high: [140, 420], med: [120, 340], low: [100, 260] };
export const DESPAWN_R = { high: 650, med: 480, low: 330 };
export const MAX_AGE = 600, GHOST_FREE_T = 2, INACTIVE_T = 10, VIEW_CONE = 55 * D2R, ACTIVE_GROW = 450;
export const MIN_DEPTH = { opti: 2.5, zest: 2.5, feva: 2.5, ilca: 2.5, tera: 2.5, hboat: 3.5, j70: 3.5, '29er': 2.5, motor: 3.5, fish: 3.5 };

// ----------------------------------------------------------------------------- 10.1 regions
// bay: the bay play area x -300..420, y -740..60 intersected with depth >= 2.5; sound: x 1100..2900, y -2250..-650 with depth >= 3.5. Both are water-filtered by env.isWater at run time.
// margin: the shore / club-jetty margin of the bay (spec 120 m), applied to waypoints and spawn points as a half-margin ring test (soft: see waypointOk).
const rectPoly = (x0, y0, x1, y1) => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
export const REGIONS = {
  bay: { id: 'bay', x0: -300, y0: -740, x1: 420, y1: 60, poly: rectPoly(-300, -740, 420, 60), minDepth: 2.5, margin: 120, classes: ['opti', 'zest', 'feva', 'ilca', 'hboat'], max: { high: 4, med: 3, low: 2 } },
  sound: { id: 'sound', x0: 1100, y0: -2250, x1: 2900, y1: -650, poly: rectPoly(1100, -2250, 2900, -650), minDepth: 3.5, margin: 60, classes: ['hboat', 'j70', 'motor', 'fish'], max: { high: 3, med: 3, low: 2 } },
};
export const REGION_IDS = ['bay', 'sound'];

/** The water test of a region: not land and depth >= minDepth (World = the loaded KOS.World, venue = its id, default the first). */
export function makeIsWater(World, venueId) {
  const v = World.get(venueId || World.ids[0]);
  return (x, y, minDepth) => !World.isLand(v, x, y) && World.depthAt(v, x, y) >= (minDepth || 0);
}

export function inRect(r, x, y) { return x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1; }
/** A region is active when the camera is inside it grown by 450 m. */
export function regionActive(region, cx, cy) {
  const r = typeof region === 'string' ? REGIONS[region] : region;
  return !!r && cx >= r.x0 - ACTIVE_GROW && cx <= r.x1 + ACTIVE_GROW && cy >= r.y0 - ACTIVE_GROW && cy <= r.y1 + ACTIVE_GROW;
}
/** Classes of a region under a preset: med drops feva / ilca; low keeps opti and hboat only. */
export function classesFor(region, presetId) {
  const r = typeof region === 'string' ? REGIONS[region] : region;
  const out = [];
  for (const c of r.classes) {
    if (presetId === 'med' && (c === 'feva' || c === 'ilca')) continue;
    if (presetId === 'low' && c !== 'opti' && c !== 'hboat') continue;
    out.push(c);
  }
  return out;
}
/** Agents alive at once in a region under a preset (the part further caps the total with quality.js boats.agents.max). */
export function popFor(region, presetId) {
  const r = typeof region === 'string' ? REGIONS[region] : region;
  return r.max[presetId] !== undefined ? r.max[presetId] : r.max.low;
}

// ----------------------------------------------------------------------------- small maths (no KOS.U dependency, no allocation)
function wrapPi(a) { a %= TAU; return a > PI ? a - TAU : a < -PI ? a + TAU : a; }
function clamp(v, lo, hi) { return v < lo ? lo : v > hi ? hi : v; }
function approach(dt, tau) { return tau <= 0 ? 1 : 1 - Math.exp(-dt / tau); }
/** mulberry32 stepped on the agent's own state `rs` (an integer field): no closure per agent. */
function rnd(a) { let t = (a.rs = (a.rs + 0x6D2B79F5) | 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }
function rndH(h) { let t = (h.s = (h.s + 0x6D2B79F5) | 0); t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }

// ----------------------------------------------------------------------------- vessels (motor, fish): non-sailing craft, same agent record
export const VESSELS = {
  motor: { id: 'motor', name: 'Motor boat', length: 7, beam: 2.4, mass: 2200, maxKn: 12, crew: 0, noGo: 0, turnRate: 0.5, uRef: 3, accelT: 3.5, decelT: 4.5, tackTime: 0, heelAt10: 0, hikeRight: 0, optHeel: 0, hasJib: false, isMotor: true, keel: false, colors: { hull: '#f2f2f2', deck: '#c8ccd2', sail: '#f2f2f2', trim: '#1f4e79' }, kn: [4, 6] },
  fish: { id: 'fish', name: 'Fishing boat', length: 5.6, beam: 2.1, mass: 1500, maxKn: 10, crew: 0, noGo: 0, turnRate: 0.45, uRef: 3, accelT: 3.5, decelT: 4.5, tackTime: 0, heelAt10: 0, hikeRight: 0, optHeel: 0, hasJib: false, isMotor: true, keel: false, colors: { hull: '#2d6a8f', deck: '#d9d2c0', sail: '#2d6a8f', trim: '#e8e1cf' }, kn: [3.9, 5.6] },
};
const DINGHY_HULLS = ['#ffffff', '#f6c400', '#e3262e', '#1a5fb4', '#2ec27e', '#f57900'];   // club palette for the Optimists (the training boats are bright)
/** The hulls of the other sailing agents (Zest, Feva, ILCA, H-boat, J70): mostly white, some navy, dark green and a deep red (no lighter than #7a1e22), as on the Sound. */
const AGENT_SAIL_NOS = 4;   // the agents' sail numbers are one of four (see createAgent): a small set, so pooled models of one look can be reused
const CLUB_HULLS = ['#f4f4ef', '#f4f4ef', '#ecebe4', '#f4f4ef', '#ecebe4', '#f0efe8', '#1f3550', '#23443a', '#7a1e22', '#1f3550'];

// ----------------------------------------------------------------------------- the agent record
let _nextN = 1;   // only used when opts.n is not given; ids never touch KOS.Physics's counter
/**
 * createAgent({ classId, region = 'bay', n, slot = 0, x, y, heading, group }) -> Agent (spec 4). `b` is built by hand with the field list of physics.js createBoat plus `cls`;
 * id 'scn' + n. seed = hash(region, slot, n). Motor and fish are kind 'vessel' with a pseudo class. The course is picked on the first stepAgent (it needs env.isWater).
 */
export function createAgent(o) {
  o = o || {};
  const region = o.region || 'bay', classId = o.classId || 'opti', n = o.n !== undefined ? o.n : _nextN++;
  const K = globalThis.KOS, vessel = !!VESSELS[classId];
  const cls = vessel ? VESSELS[classId] : K.Boats.get(classId);
  const seed = hashStr(region + ':' + (o.slot || 0) + ':' + n);
  const id = 'scn' + n;
  const hull = vessel || cls.id === 'rib' ? undefined : cls.id === 'opti' ? DINGHY_HULLS[(seed >>> 3) % DINGHY_HULLS.length] : CLUB_HULLS[(seed >>> 3) % CLUB_HULLS.length];
  const b = {
    id, cls, classId: cls.id,
    x: o.x || 0, y: o.y || 0, heading: o.heading || 0,
    vx: 0, vy: 0, speed: 0, slip: 0, yawRate: 0,
    heel: 0, twa: 0, tws: 0, awa: 0, aws: 0, windDir: 0,
    tack: 'starboard', pos: 'beamreach',
    boom: 0, sheet: 0.5, trim: 1, luffing: false, stalled: false, inIrons: false, hike: 0,
    spinnaker: false, spiCollapsed: false, capsized: false, capsizeT: 0, capsizeSide: 0, planing: false,
    wake: [], distanceSailed: 0, tacks: 0, gybes: 0, t: 0,
    sailNo: 'DEN ' + (101 + 11 * (seed % AGENT_SAIL_NOS)), name: cls.name,   // four sail numbers per look: the sail number is baked into the sail texture, so the model pool (class, hull, sail number) only hits when the numbers repeat (B5 review)
    colors: Object.assign({}, cls.colors, hull ? { hull } : {}),
    isPlayer: false, crewNames: [],
    rudder: 0, throttle: 0, power: 0, targetKn: 0, seaF: 1, seaHs: 0,
    grounded: false, groundT: 0, r13: false, maneuverT: 0, wakeSize: 0, skid: 0, depower: 0,
    board: 1, jib: 0.5, jibAng: 0, jibManual: false, jibTrim: 1, jibLuffing: false, jibStalled: false,
    _init: false, _wakeT: 0, _warnT: 0, _groundCd: 0,
  };
  const wpt = [];
  for (let i = 0; i < MAX_WPT; i++) wpt.push({ x: 0, y: 0 });
  const rs = seed | 0;
  const a = {
    id, n, region, cls: cls.id, kind: vessel ? 'vessel' : 'sail', c: cls, b,
    wpt, wn: 0, wi: 0, tackSide: 1, mode: 'cruise', state: 'cruise',
    stateT: 0, tackT: 0, avoidT: 0, stuckT: 0, age: 0, seed, spawnN: n, view: null, ghost: false, keep: false,
    // private (plain numbers; the record never grows after creation)
    rs, minDepth: MIN_DEPTH[cls.id] || 2.5, ghostT: 0, inactiveT: 0, discT: 0, manT: 99, avoidSide: 0, avoidH: 0, avoidDec: 0, landSide: 1, hD: 0, holdH: 0, holdT: 0, fT: 0, farT: 0, fhPrev: 0,
    legX: 0, legY: 0, stuckX: 0, stuckY: 0, vcruise: 0, wander: 0, group: o.group || 0, leader: null, fBack: 0, fSide: 0, ghostWhy: '',
    crewOn: false, wakeOn: false,   // set by pickNearest each frame (B4b): the crew is drawn, the wake is drawn
  };
  if (vessel) a.vcruise = cls.kn[0] + (cls.kn[1] - cls.kn[0]) * rnd(a);
  a.wander = rnd(a) * TAU;
  b.speed = 0;
  return a;
}

/** An Optimist training line: leader + `nFollow` (1-2) followers 12-20 m behind and +-8 m to the side, loose pursuit. Returns [leader, ...followers]; ids scn(n), scn(n+1) ... */
export function createGroup(o, nFollow) {
  const lead = createAgent(o), out = [lead];
  const rsH = { s: lead.seed };
  for (let i = 0; i < (nFollow || 0); i++) {
    const f = createAgent(Object.assign({}, o, { n: lead.n + 1 + i, group: lead.n + 1, x: (o.x || 0) - 16, y: (o.y || 0) + 4 * (i + 1) }));
    lead.group = lead.n + 1;
    f.leader = lead; f.fBack = 12 + 8 * rndH(rsH); f.fSide = (rndH(rsH) * 16 - 8);
    out.push(f);
  }
  return out;
}

// ----------------------------------------------------------------------------- environment helpers (module scratch: no allocation)
const _w = { dir: 0, speed: 0 };
let _cpaT = 0;
/** Closest point of approach of a hazard at relative position (rx, ry) with relative velocity (rvx, rvy) over [0, H] s; the time goes to _cpaT. */
function cpa(rx, ry, rvx, rvy, H) {
  const v2 = rvx * rvx + rvy * rvy;
  let t = v2 > 1e-6 ? -(rx * rvx + ry * rvy) / v2 : 0;
  t = t < 0 ? 0 : t > H ? H : t; _cpaT = t;
  const cx = rx + rvx * t, cy = ry + rvy * t;
  return Math.sqrt(cx * cx + cy * cy);
}

function okPoint(a, env, x, y) {
  const r = REGIONS[a.region];
  return x >= r.x0 && x <= r.x1 && y >= r.y0 && y <= r.y1 && env.isWater(x, y, a.minDepth);
}
/** Waypoint candidate: in the region, water of the class's depth, not near a disc (+40 m), not inside the player's reach, and a half-margin ring of water round it (soft: dropped on later tries). */
function waypointOk(a, env, x, y, soft) {
  if (!okPoint(a, env, x, y)) return false;
  const nC = env.nClear | 0, kc = env.keepClear, pl = env.player;
  for (let i = 0; i < nC; i++) {
    const d = kc[i];
    if (pl && Math.abs(d.x - pl.x) < 0.5 && Math.abs(d.y - pl.y) < 0.5) continue;
    const dx = x - d.x, dy = y - d.y, rr = d.r + WPT_MARGIN;
    if (dx * dx + dy * dy < rr * rr) return false;
  }
  if (pl) { const dx = x - pl.x, dy = y - pl.y, rr = (pl.r || R_PLAYER) + 20; if (dx * dx + dy * dy < rr * rr) return false; }   // not a mark the boat could only reach by dodging the player
  if (soft) return true;
  const m = REGIONS[a.region].margin * 0.5;
  return okPoint(a, env, x + m, y) && okPoint(a, env, x - m, y) && okPoint(a, env, x, y + m) && okPoint(a, env, x, y - m);
}
/** Picks waypoint slot k: >= 150 m from the previous waypoint (and from the boat), validated; the seeded RNG only. Falls back to relaxed tries, then to the boat's own spot. */
function pickWaypoint(a, env, k) {
  const r = REGIONS[a.region], b = a.b, w = a.wpt[k];
  const mx = a.c.keel ? Math.min(250, 0.2 * (r.x1 - r.x0)) : 0, my = a.c.keel ? Math.min(250, 0.2 * (r.y1 - r.y0)) : 0;   // keelboats stay well inside the region: their beats are not squeezed against its invisible edge
  const prev = k > 0 ? a.wpt[k - 1] : a.wn > 0 ? a.wpt[a.wn - 1] : b;
  for (let tries = 0; tries < 24; tries++) {
    const soft = tries >= 12;
    const x = r.x0 + mx + (r.x1 - r.x0 - 2 * mx) * rnd(a), y = r.y0 + my + (r.y1 - r.y0 - 2 * my) * rnd(a);
    const dp = Math.hypot(x - prev.x, y - prev.y), db = Math.hypot(x - b.x, y - b.y);
    if (dp < WPT_MIN_DIST * (tries < 18 ? 1 : 0.6) || db < WPT_MIN_DIST * 0.6) continue;
    if (!waypointOk(a, env, x, y, soft)) continue;
    w.x = x; w.y = y; return true;
  }
  w.x = b.x; w.y = b.y; return false;
}
function initCourse(a, env) {
  const n = 3 + ((rnd(a) * 2) | 0);             // 3 or 4
  for (let i = 0; i < n; i++) pickWaypoint(a, env, i);   // each relative to the one before (wn is still 0 here: slot 0 is measured from the boat)
  a.wn = n;
  a.wi = 0; a.legX = a.b.x; a.legY = a.b.y;
  const b = a.b;
  if (!b._init) {   // first heading: a sailable one towards the first waypoint (never head to wind), under way at 80 % of the target speed (a follower: the leader's heading and speed)
    b._init = true;
    const ld = a.leader && !a.leader.ghost ? a.leader : null;
    let h = Math.atan2(a.wpt[0].x - b.x, -(a.wpt[0].y - b.y)), sp;
    if (a.kind === 'vessel') sp = a.vcruise * 0.9;
    else {
      const wf = env.wind.at(b.x, b.y, _w) || _w, dir = wf.dir, ng = a.c.noGo + 6 * D2R, tw = wrapPi(dir - h);
      if (Math.abs(tw) < ng) h = dir - (tw !== 0 ? Math.sign(tw) : 1) * ng;
      sp = Math.min(a.c.polar(Math.abs(wrapPi(dir - h)), wf.speed > 0 ? wf.speed : 0), a.c.maxKn) * KT * SPEED_K * 0.8;
    }
    if (ld) { h = ld.b.heading; sp = ld.b.speed; }
    if (a.kind !== 'vessel') { const wf2 = env.wind.at(b.x, b.y, _w) || _w; a.tackSide = wrapPi(wf2.dir - h) >= 0 ? 1 : -1; }   // the side it is already on
    b.heading = h; b.speed = sp; b.vx = Math.sin(h) * sp; b.vy = -Math.cos(h) * sp;
  }
  a.stuckX = b.x; a.stuckY = b.y;
}

// ----------------------------------------------------------------------------- stepping
function ghostify(a, why) { a.ghost = true; a.state = 'ghost'; a.ghostT = 0; a.ghostWhy = why; a.b.speed = 0; }

function sideSign(b) { return b.tack === 'starboard' ? 1 : -1; }

/** Writes the pose fields the existing model reads (10.2 item 5). */
function poseSail(a, dt, tws, dir) {
  const b = a.b, cls = a.c, twa = wrapPi(dir - b.heading), sp = b.speed;
  b.windDir = dir; b.tws = tws; b.twa = twa;
  const prevTack = b.tack;
  b.tack = twa >= 0 ? 'starboard' : 'port';
  const s = sideSign(b), twsMs = tws * KT;
  const fx = Math.sin(dir) * twsMs + Math.sin(b.heading) * sp, fy = -Math.cos(dir) * twsMs - Math.cos(b.heading) * sp;
  const awsMs = Math.sqrt(fx * fx + fy * fy);
  b.aws = awsMs / KT;
  b.awa = awsMs > 0.05 ? wrapPi(Math.atan2(fx, -fy) - b.heading) : twa;
  const aAwa = Math.abs(b.awa);
  b.vx = Math.sin(b.heading) * sp; b.vy = -Math.cos(b.heading) * sp;
  const ib = globalThis.KOS.Physics.idealBoom(cls, aAwa);
  const boomT = -s * ib, swing = 4.5 * dt;
  b.boom += clamp((boomT - b.boom) * approach(dt, 0.1), -swing, swing);
  if (prevTack !== b.tack && Math.abs(twa) < PI / 2) b.tacks++;
  else if (prevTack !== b.tack) b.gybes++;
  b.sheet = clamp((ib - 0.087) / ((cls.boomMax || 85) * D2R - 0.087), 0, 1);
  const hike = cls.hikeRight > 0 ? clamp((b.aws - 7) / 9, 0, 1) : 0;
  b.hike += (hike - b.hike) * approach(dt, 0.3);
  // the physics.js shape: dynamic pressure x lift ramp x cos(boom angle), so a run (boom out at 80+ degrees) sails nearly upright and a close-hauled boat heels most
  const lt = clamp((aAwa - 0.14) / (0.49 - 0.14), 0, 1), lift = lt * lt * (3 - 2 * lt);
  const p = Math.min(1.5, (b.aws / 10) * (b.aws / 10)) * lift * Math.cos(Math.min(ib, 1.553));
  const maxH = Math.max(cls.optHeel, 4) * 1.6;
  const raw = Math.max(0, cls.heelAt10 * p - cls.hikeRight * b.hike * 0.9);
  // a boat that is hiked / reefed holds about optHeel (tanh), plus a small gust wobble that fades with the power; maxH is only a safety clamp
  const heelDeg = clamp(cls.optHeel * Math.tanh(raw / cls.optHeel) + 1.5 * Math.min(1, p) * Math.sin(a.age * 0.7 + a.wander), 0, maxH);
  const heelT = -s * heelDeg * D2R * (cls.keel ? 1 : 0.8);
  b.heel += (heelT - b.heel) * approach(dt, cls.keel ? 0.6 : 0.3);
  b.jibAng += ((cls.hasJib ? -s * Math.min(ib, aAwa) * 0.72 : 0) - b.jibAng) * approach(dt, 0.12);
  b.trim = 1; b.capsized = false; b.luffing = false; b.stalled = false; b.inIrons = false; b.maneuverT = a.tackT > 0 ? a.tackT : 0;
  b.pos = aAwa < 0.9 ? 'closehauled' : aAwa < 1.9 ? 'beamreach' : 'run';
}

// hazard scratch (set by hazardScan)
let _hazBias = 0, _hazNear = false, _hazPlayerNear = false, _hazScore = 1e9, _hzDir = 0, _hzNg = 0, _hzTws = 0, _hzEnv = null, _hazAct = false, _rimSet = false, _rimH = 0;

/** Scans the player, the keep-clear discs and the lower-id scenery agents (10.3). Sets _hazBias (the turn to take, radians, 0 = none), _hazNear (a hazard within 1.5 x radius). */
function considerHazard(a, hx, hy, hvx, hvy, R, thr, isPlayer, pdx, pdy) {
  const b = a.b, sp = b.speed;
  const rx = hx - b.x, ry = hy - b.y, d = Math.sqrt(rx * rx + ry * ry);
  if (d < 1.5 * R) _hazNear = true;
  const bvx = Math.sin(b.heading) * sp, bvy = -Math.cos(b.heading) * sp;
  const c0 = cpa(rx, ry, hvx - bvx, hvy - bvy, R === R_AGENT ? 25 : AVOID_H);   // a slow dinghy pair is looked at 25 s ahead, the player and the discs 40 s
  if (d >= R && c0 >= thr * R) return;
  if (!isPlayer && hvx === 0 && hvy === 0 && R !== R_AGENT && d < R * 1.06 && !_rimSet) { _rimSet = true; _rimH = Math.atan2(-rx, ry); }   // already on the rim of a mission disc: straight out
  const sev = Math.min(d, c0) / R;
  if (sev >= _hazScore) return;
  _hazScore = sev;
  if (isPlayer) _hazPlayerNear = true;
  // candidate turns: the side that increases the CPA (for the player: the side that passes astern of the player's boat)
  let best = 0, bestS = -1e9;
  for (let k = 0; k < 1 + 2 * CAND.length; k++) {
    const ang = k === 0 ? 0 : (k & 1 ? 1 : -1) * CAND[(k - 1) >> 1] * D2R;   // 0 (hold the course), then +-25 / 50 / 80 / 110 / 150 / 180 degrees
    let h = b.heading + ang;
    if (_hzNg > 0) { const tw = wrapPi(_hzDir - h); if (Math.abs(tw) < _hzNg) h = _hzDir - a.tackSide * _hzNg; }   // a heading inside the no-go zone cannot be sailed (the boat's own side: it never crosses the wind outside a tack)
    const cs = _hzNg > 0 ? Math.max(0.3, Math.min(a.c.polar(Math.abs(wrapPi(_hzDir - h)), _hzTws), a.c.maxKn) * KT * SPEED_K * 0.8) : Math.max(sp, 1);   // the speed that heading would really give
    const cvx = Math.sin(h) * cs, cvy = -Math.cos(h) * cs;
    const c = cpa(rx, ry, hvx - cvx, hvy - cvy, RANK_H);
    let s = 3 * Math.min(c / R, 1.0);   // the CPA dominates up to 1 R; beyond that (and between equals) the other terms decide: then the other terms decide
    if (!okPoint(a, _hzEnv, b.x + Math.sin(h) * Math.max(90, 3 * cs), b.y - Math.cos(h) * Math.max(90, 3 * cs))) s -= 3;   // land that way
    if (a.avoidT > 0 && Math.abs(wrapPi(h - a.avoidH)) < 0.2) s += 0.6;   // soft commitment to the heading taken: no flip-flop
    if (isPlayer) {   // along the player's heading at the closest approach: negative = the agent is astern of the player there
      const t = _cpaT, ax = b.x + cvx * t - (hx + hvx * t), ay = b.y + cvy * t - (hy + hvy * t);
      s += (ax * pdx + ay * pdy) < 0 && c >= 0.8 * R ? 0.8 : 0;
    }
    if (s > bestS) { bestS = s; best = ang; }
  }
  _hazBias = best; _hazAct = true;
}
const CAND = [25, 50, 80, 110, 150, 180];

/** The avoidance heading while a hazard is active: decided afresh every 2 s as an ABSOLUTE heading (relative turns flap), held in between; the side taken is remembered. */
function decide(a, dt) {
  if (_rimSet) { a.avoidH = _rimH; a.avoidDec = 0; a.avoidT = AVOID_HOLD; return _rimH; }
  if (a.avoidDec <= 0 || a.avoidT <= 0) { a.avoidH = a.b.heading + _hazBias; a.avoidDec = _hazPlayerNear ? 5 : 2; if (_hazBias !== 0) a.avoidSide = _hazBias > 0 ? 1 : -1; }
  a.avoidT = AVOID_HOLD;
  return a.avoidH;
}
function hazardScan(a, env, dir, ng, tws) {
  _hzEnv = env; _hzTws = tws;
  _hazBias = 0; _hazAct = false; _rimSet = false; _hazNear = false; _hazPlayerNear = false; _hazScore = 1e9; _hzDir = dir; _hzNg = ng > 0 ? ng + 3 * D2R : 0;
  const pl = env.player, nC = env.nClear | 0, kc = env.keepClear;
  if (pl) {
    const pvx = pl.vx || 0, pvy = pl.vy || 0, ps = Math.sqrt(pvx * pvx + pvy * pvy);
    const R = (pl.r || R_PLAYER) * (ps < 0.3 ? 0.5 : 1);   // a player at rest is passed at half the distance: no dodging back and forth round a boat that goes nowhere (hard clear still frees 12 m)
    considerHazard(a, pl.x, pl.y, pvx, pvy, R, 1.1, true, ps > 0.1 ? pvx / ps : 0, ps > 0.1 ? pvy / ps : 1);
  }
  for (let i = 0; i < nC; i++) {
    const d = kc[i];
    if (pl && Math.abs(d.x - pl.x) < 0.5 && Math.abs(d.y - pl.y) < 0.5) continue;   // the player's own disc is the avoid radius above
    considerHazard(a, d.x, d.y, 0, 0, d.r, 1.12, false, 0, 0);
  }
  const others = env.others, nO = env.nOthers !== undefined ? env.nOthers : others ? others.length : 0;
  for (let i = 0; i < nO; i++) {
    const o = others[i];
    if (o === a || o.ghost || !o.b) continue;
    if (a.group && o.group === a.group) continue;      // the training line keeps its own company
    if (a.n > o.n) continue;                          // the lower id gives way: only the lower number steers clear of the higher
    considerHazard(a, o.b.x, o.b.y, o.b.vx, o.b.vy, R_AGENT, 0.8, false, 0, 0);
  }
  _hzEnv = null;   // only for the scan: a module variable that keeps the last env would keep the whole closed 3D view in memory (about 22 MB)
}

/** Land look-ahead: three probes (heading, +-25 degrees) of max(25, 3 s of travel). Returns bit 1 = centre blocked, 2 = left (-25), 4 = right (+25). */
function lookAhead(a, env, extra) {
  const b = a.b, L = Math.max(25, 3 * b.speed) + (extra || 0), h = b.heading;
  let m = 0;
  if (!okPoint(a, env, b.x + Math.sin(h) * L, b.y - Math.cos(h) * L)) m |= 1;
  if (!okPoint(a, env, b.x + Math.sin(h - 0.436) * L, b.y - Math.cos(h - 0.436) * L)) m |= 2;
  if (!okPoint(a, env, b.x + Math.sin(h + 0.436) * L, b.y - Math.cos(h + 0.436) * L)) m |= 4;
  return m;
}

let _fhOff = 0, _fhFail = false, _urgent = false;   // _urgent: a collision is imminent, the one case where a boat may swing across the wind without a tack (emergency)
const FH_OFFS = [0.52, 1.05, 1.57, 2.27];   // 30 / 60 / 90 / 130 degrees
/** Land and shallows: the wanted heading hD if three probes (hD, +-20 degrees; max(25, 3 s of travel)) are water, else the nearest heading to it that is (searched on both sides, the side taken is remembered).
 *  Decided on the WANTED heading, not the current one, so a boat between a shore and a disc does not flap. _fhOff = how far it moved (0 = not at all). */
function freeHeading(a, env, hD, dir, ng) {
  const b = a.b, L = Math.max(25, 3 * b.speed) + 10;
  let bestH = hD, bestN = -1;
  const twaCur = ng > 0 ? wrapPi(dir - b.heading) : 0;
  _fhOff = 0; _fhFail = false;
  for (let k = 0; k < 9; k++) {
    const off = k === 0 ? 0 : ((k & 1) === 1 ? a.landSide : -a.landSide) * FH_OFFS[(k - 1) >> 1];
    let h = hD + off;
    if (ng > 0) {
      let tw = wrapPi(dir - h);
      if (Math.abs(tw) < ng + 3 * D2R) h = dir - a.tackSide * (ng + 3 * D2R);   // the boat's own side
      else if (Math.abs(tw) > 165 * D2R) h = dir - (tw > 0 ? 1 : -1) * 165 * D2R;   // not dead downwind
      tw = wrapPi(dir - h);
      if (tw * twaCur < 0 && !_urgent) continue;   // a heading on the other side of the wind is not on offer outside a tack / gybe
    }
    let n = 0;
    if (okPoint(a, env, b.x + Math.sin(h) * L, b.y - Math.cos(h) * L)) n++;
    if (okPoint(a, env, b.x + Math.sin(h - 0.35) * L, b.y - Math.cos(h - 0.35) * L)) n++;
    if (okPoint(a, env, b.x + Math.sin(h + 0.35) * L, b.y - Math.cos(h + 0.35) * L)) n++;
    if (k === 0 && n === 3) return hD;
    if (n === 3 || n * 4 - k > bestN) { if (n === 3) { if (off !== 0) a.landSide = off > 0 ? 1 : -1; _fhOff = off < 0 ? -off : off; return h; } bestN = n * 4 - k; bestH = h; _fhOff = off < 0 ? -off : off; }
  }
  _fhFail = true;   // no heading with three free probes on this tack
  return bestH;
}

/** Three probes at max(25, 3 s) + 10 m (heading, +-20 degrees) plus one just ahead: true when all are water inside the region. */
function clearAhead(a, env, h) {
  const b = a.b, L = Math.max(25, 3 * b.speed) + 10;
  return okPoint(a, env, b.x + Math.sin(h) * 5, b.y - Math.cos(h) * 5) && okPoint(a, env, b.x + Math.sin(h) * L, b.y - Math.cos(h) * L) && okPoint(a, env, b.x + Math.sin(h - 0.35) * L, b.y - Math.cos(h - 0.35) * L) && okPoint(a, env, b.x + Math.sin(h + 0.35) * L, b.y - Math.cos(h + 0.35) * L);
}

function beginManeuver(a, kind, dir) {
  const cls = a.c;
  a.state = kind; a.stateT = 0; a.tackT = kind === 'tack' ? cls.tackTime : cls.tackTime * 0.6;
  a.tackSide = -a.tackSide; a.manT = 0;
  a.legX = a.b.x; a.legY = a.b.y;
  void dir;
}

/** Keeps a heading out of the no-go zone (keeps the side it is already on). */
function clampNoGo(a, hD, dir) {
  const ng = a.c.noGo + 3 * D2R;
  let tw = wrapPi(dir - hD);
  if (Math.abs(tw) < ng) return dir - a.tackSide * ng;   // the side the boat is on, never the other one
  return hD;
}

function stepVesselCore(a, dt, env) {
  const b = a.b, cls = a.c;
  // target
  let tx, ty;
  if (a.leader && !a.leader.ghost) { tx = a.leader.b.x; ty = a.leader.b.y; } else { tx = a.wpt[a.wi].x; ty = a.wpt[a.wi].y; }
  const dx = tx - b.x, dy = ty - b.y;
  if (!a.leader && dx * dx + dy * dy < WPT_REACH * WPT_REACH * 4) { pickWaypoint(a, env, a.wi); a.wi = (a.wi + 1) % a.wn; a.legX = b.x; a.legY = b.y; }
  let hD = Math.atan2(dx, -dy) + 0.1 * Math.sin(a.age * 0.35 + a.wander);   // +-6 degrees wander
  if (a.avoidDec > 0) a.avoidDec -= dt;
  hazardScan(a, env, 0, 0, 0);
  let speedK = 1;
  if (_hazAct) { hD = decide(a, dt); a.state = 'avoid'; speedK = _hazScore < 0.7 ? 0.55 : 0.8; }
  else if (a.avoidT > 0) { a.avoidT -= dt; hD = b.heading; speedK = 0.9; } else if (a.state === 'avoid') a.state = 'cruise';
  hD = freeHeading(a, env, hD, 0, 0); if (_fhOff !== 0) speedK = Math.min(speedK, 0.7);
  const err = wrapPi(hD - b.heading), maxT = cls.turnRate * 0.6 * dt * (0.4 + 0.6 * Math.min(1, b.speed / cls.uRef));
  b.heading = wrapPi(b.heading + clamp(err, -maxT, maxT));
  b.rudder += (clamp(err / 0.5, -1, 1) - b.rudder) * approach(dt, 0.4);
  const tgt = a.vcruise * speedK;
  b.speed += (tgt - b.speed) * approach(dt, tgt > b.speed ? cls.accelT : cls.decelT);
  b.vx = Math.sin(b.heading) * b.speed; b.vy = -Math.cos(b.heading) * b.speed;
  b.heel = 0; b.boom = 0; b.twa = 0; b.awa = 0; b.tws = 0; b.aws = 0;
}

function stepSailCore(a, dt, env) {
  _urgent = false;
  const b = a.b, cls = a.c, wf = env.wind.at(b.x, b.y, _w) || _w;
  const dir = wf.dir, tws = wf.speed > 0 ? wf.speed : 0;
  const twa = wrapPi(dir - b.heading), ang = Math.abs(twa);
  // target: the next waypoint, or the leader's slot for a follower
  let tx, ty, slotD = 0;
  const ld = a.leader && !a.leader.ghost ? a.leader : null;
  if (ld) {
    const lh = ld.b.heading, fx = Math.sin(lh), fy = -Math.cos(lh);
    tx = ld.b.x - fx * a.fBack + Math.cos(lh) * a.fSide; ty = ld.b.y - fy * a.fBack + Math.sin(lh) * a.fSide;
    slotD = Math.hypot(tx - b.x, ty - b.y);
    if (okPoint(a, env, tx + ld.b.vx * 3.5, ty + ld.b.vy * 3.5)) { tx += ld.b.vx * 3.5; ty += ld.b.vy * 3.5; }   // steer to where the slot will be, not to where it is (no slalom behind the leader)
    // a slot behind a shore (the line to it runs into land, or the heading had to bend, for > 3 s): follow the leader's own course (water, validated) until the slot is reachable again; a follower > 80 m behind for 20 s leaves the group
    { const L = Math.max(25, 3 * b.speed) + 15, sd = slotD > 1 ? slotD : 1, px = b.x + (tx - b.x) / sd * L, py = b.y + (ty - b.y) / sd * L;
      if (!okPoint(a, env, px, py) || a.fhPrev > 0) a.fT += dt; else a.fT = a.fT > 2 * dt ? a.fT - 2 * dt : 0;
      if (slotD > 80) a.farT += dt; else a.farT = 0; }
    if (a.farT > 20) { a.leader = null; a.wn = 0; a.fT = 0; a.farT = 0; initCourse(a, env); return stepSailCore(a, dt, env); }   // its own course at once: with wn = 0 the next waypoint index would be NaN
    if (a.fT > 3 && ld.wn > 0) { tx = ld.wpt[ld.wi].x; ty = ld.wpt[ld.wi].y; }
  } else { tx = a.wpt[a.wi].x; ty = a.wpt[a.wi].y; }
  let dx = tx - b.x, dy = ty - b.y;
  const pl = env.player, dd = dx * dx + dy * dy;
  if (!ld && (dd < WPT_REACH * WPT_REACH || (pl && dd < 250 * 250 && Math.hypot(tx - pl.x, ty - pl.y) < (pl.r || R_PLAYER)))) {   // reached, or the player has come to sit on it: the next one
    pickWaypoint(a, env, a.wi); a.wi = (a.wi + 1) % a.wn; a.legX = b.x; a.legY = b.y;
    tx = a.wpt[a.wi].x; ty = a.wpt[a.wi].y; dx = tx - b.x; dy = ty - b.y;
  }
  const dist = ld ? slotD : Math.sqrt(dx * dx + dy * dy);
  const bearing = ld && slotD < 6 && a.fT <= 3 ? ld.b.heading : Math.atan2(dx, -dy);   // a follower inside its slot deadband holds the leader's heading; speed closes the gap
  const tb = Math.abs(wrapPi(dir - bearing));
  // mode with hysteresis
  const ng = cls.noGo;
  if (tws < 0.5) a.mode = 'cruise';
  else if (a.mode === 'beat') { if (tb > ng + 14 * D2R) a.mode = tb > 160 * D2R ? 'run' : 'cruise'; }
  else if (a.mode === 'run') { if (tb < 152 * D2R) a.mode = tb < ng + 8 * D2R ? 'beat' : 'cruise'; }
  else if (tb < ng + 8 * D2R) a.mode = 'beat'; else if (tb > 160 * D2R) a.mode = 'run';
  if (a.state === 'cruise' || a.state === 'beat' || a.state === 'run' || a.state === 'avoid') { if (a.state !== 'avoid') a.state = a.mode; }
  a.stateT += dt; a.manT += dt; if (a.avoidDec > 0) a.avoidDec -= dt;
  hazardScan(a, env, dir, ng, tws);
  const la = lookAhead(a, env, 15);
  const canMan = !_hazNear && a.manT > (cls.keel ? 45 : 15) && tws > 0.5 && (b.speed > cls.uRef * 0.6 || a.stuckT > 2);      // 15 s between tacks / gybes, except to get off a lee shore (canLand)
  const pinned = a.stuckT > 2 && b.speed < 0.4;      // pinned against a shore / the region edge: the only way out is a tack, even next to a hazard (as is a boat on the rim of a mission disc whose way out lies across the wind: _rimSet)
  const canLand = (!_hazNear || pinned || _rimSet) && a.manT > (pinned ? 6 : 12) && tws > 0.5 && (b.speed > cls.uRef * 0.6 || pinned);   // never begin a tack without way on: it would end in irons
  // lateral offset from the rhumb line (leg start -> target)
  let lat = 0;
  { const lx = tx - a.legX, ly = ty - a.legY, ll = Math.sqrt(lx * lx + ly * ly) || 1; lat = (lx * (b.y - a.legY) - ly * (b.x - a.legX)) / ll; }
  const vlat = (-(ty - a.legY) * b.vx + (tx - a.legX) * b.vy);   // sign of the lateral velocity (same cross-product frame as lat)
  let hD = bearing, speedK = 1;
  if (a.state === 'tack' || a.state === 'gybe') {
    const twaD = a.tackSide * (a.state === 'tack' ? ng + 6 * D2R : 150 * D2R);
    hD = dir - twaD;
    speedK = a.state === 'tack' ? 0.65 : 0.85;
    if ((a.stateT >= a.tackT && Math.abs(wrapPi(hD - b.heading)) < 0.12) || a.stateT > a.tackT * 3 + 6) { a.state = a.mode; a.stateT = 0; a.tackT = 0; }
  } else {
    if (a.mode === 'beat') {
      hD = dir - a.tackSide * (ng + 6 * D2R);
      if ((canMan && Math.abs(lat) > CORRIDOR && lat * vlat > 0) || (canLand && (la & 1))) beginManeuver(a, 'tack', dir);
    } else if (a.mode === 'run') {
      hD = dir - a.tackSide * 150 * D2R;
      if ((canMan && Math.abs(lat) > CORRIDOR && lat * vlat > 0) || (canLand && (la & 1))) beginManeuver(a, 'gybe', dir);
    } else { hD = bearing; a.tackSide = twa >= 0 ? 1 : -1; }
    // hazards (10.3): turn to the side that opens the CPA, slow down; hold the new course a moment after
    if (_hazAct) { hD = decide(a, dt); a.state = 'avoid'; speedK = _hazScore < 0.7 ? 0.55 : 0.8; }
    else if (a.avoidT > 0) { a.avoidT -= dt; hD = b.heading; speedK = 0.9; if (a.avoidT <= 0 && a.state === 'avoid') a.state = a.mode; }
    else if (a.state === 'avoid') a.state = a.mode;
    // land and shallows: turn away from the blocked side
    if (a.state !== 'tack' && a.state !== 'gybe') {
      _urgent = _hazAct && _hazScore < 0.8;
      // sticky detour: a heading that had to be bent round land / shallows is kept for 4 s, so the bow does not flip between the wanted bearing and the detour every few seconds
      const hW = hD;   // the wanted heading before any detour is applied
      if (a.holdT > 0) { a.holdT -= dt; if (!_hazAct && a.avoidT <= 0) hD = a.holdH; }
      if (ng > 0) hD = clampNoGo(a, hD, dir);
      hD = freeHeading(a, env, hD, dir, ng); if (_fhOff !== 0) { speedK = Math.min(speedK, 0.75); if (a.holdT <= 0) { a.holdH = hD; a.holdT = 4; } else a.holdH = hD; }
      // nothing free on this tack: commit to the other one (a proper tack / gybe, land comes first)
      if (_fhFail && ng > 0 && canLand && a.state !== 'tack' && a.state !== 'gybe') beginManeuver(a, Math.abs(twa) < PI / 2 ? 'tack' : 'gybe', dir);
      // never swing through the wind outside a tack / gybe: a turn that would cross the no-go cone or dead downwind stops at its edge on the current side; runs stay within 165 degrees
      if (ng > 0 && a.state !== 'tack' && a.state !== 'gybe' && !_urgent) {
        const sc = twa !== 0 ? (twa > 0 ? 1 : -1) : a.tackSide, twaD = wrapPi(dir - hD), u = twa + wrapPi(twaD - twa);
        const hD0 = hD;
        if (twa * u < 0) {
          if (Math.abs(twaD) < PI / 2 || Math.abs(twa) < PI / 2) hD = dir - sc * (ng + 3 * D2R); else hD = dir - sc * 165 * D2R;
        }
        else if (Math.abs(u) > PI || Math.abs(twaD) > 165 * D2R) hD = dir - sc * 165 * D2R;
        // the wanted heading lies across the wind (a cruise leg, a follower's slot): that takes a proper tack / gybe, not a boat parked at the edge of the no-go zone or on a 165 degree run
        { const uW = twa + wrapPi(wrapPi(dir - hW) - twa);
          if ((twa * uW < 0 || Math.abs(uW) > PI) && (canMan || (_rimSet && canLand)) && (a.mode === 'cruise' || ld || _rimSet)) beginManeuver(a, Math.abs(twa) < PI / 2 ? 'tack' : 'gybe', dir); }
        if (hD !== hD0 && a.holdT <= 0 && cls.keel) { a.holdH = hD; a.holdT = 3; }   // the clamped heading is kept for 3 s too, keelboats only (no sawing along the edge of the no-go zone)
        // the clamped heading runs into land / the region edge while the wanted one was free: the only way out is a proper tack or gybe
        if (hD !== hD0 && canLand && !clearAhead(a, env, hD)) beginManeuver(a, Math.abs(twa) < PI / 2 ? 'tack' : 'gybe', dir);
      }
    }
  }
  // in irons (head to wind and nearly stopped): fall off to the closer side before anything else, the bow is blown off (physics.js does the same)
  const inMan = (a.state === 'tack' || a.state === 'gybe');   // a manoeuvre that has begun is finished (its own timeout, tackT x 3 + 6 s, bounds it): irons would blow the bow back and the next tack would begin 6 s later
  const irons = !inMan && ng > 0 && ang < ng && b.speed < cls.uRef * 0.7 && tws > 1;
  if (irons) { const sd = twa !== 0 ? (twa > 0 ? 1 : -1) : a.tackSide; hD = dir - sd * (ng + 8 * D2R); a.tackSide = sd; }
  // steering
  const err = wrapPi(hD - b.heading);
  let turn = cls.turnRate * 0.7 * dt * (irons ? 1 : 0.4 + 0.6 * Math.min(1, b.speed / cls.uRef));
  if (ld && turn > 0.26 * dt) turn = 0.26 * dt;   // a follower turns at most 15 deg/s
  b.heading = wrapPi(b.heading + clamp(err, -turn, turn));
  b.rudder += (clamp(err / 0.5, -1, 1) - b.rudder) * approach(dt, 0.35);
  // speed: polar x 0.85 eased; a follower keeps its slot
  let tgtMs = cls.polar(Math.abs(wrapPi(dir - b.heading)), tws) * KT * SPEED_K;
  const cap = cls.maxKn * KT; if (tgtMs > cap) tgtMs = cap;
  if (ng > 0 && ang < ng - 2 * D2R && a.state !== 'tack' && a.state !== 'gybe' && !_urgent) tgtMs = 0;   // head to wind outside a tack: no way on
  if (ld) tgtMs *= clamp(0.82 + (dist - 14) / 60, 0.7, 1.18);
  tgtMs *= speedK;
  b.speed += (tgtMs - b.speed) * approach(dt, tgtMs > b.speed ? cls.accelT : cls.decelT);
  a.fhPrev = a.state === 'tack' || a.state === 'gybe' ? 0 : _fhOff;
  poseSail(a, dt, tws, dir);
}

/**
 * Advances one agent by dt (s). Allocation-free in steady state. Returns the agent. Ghosts only count their ghost time. See the header for `env`.
 * Order: course init, hard clear (player within 12 m, > 3 s in a mission disc), steering, then the move, which is refused (the boat stays) when it would leave the region or reach land.
 */
export function stepAgent(a, dt, env) {
  if (a.ghost) { a.ghostT += dt; return a; }
  const b = a.b;
  a.age += dt; b.t += dt;
  if (env.regionActive === false) a.inactiveT += dt; else a.inactiveT = 0;
  if (a.leader && a.leader.ghost) { a.leader = null; a.wn = 0; }
  if (a.wn === 0) initCourse(a, env);
  // hard clear (10.3): the player's own RIB can outrun any dodge
  const pl = env.player;
  if (pl && Math.hypot(pl.x - b.x, pl.y - b.y) < HARD_CLEAR_R) { ghostify(a, 'player'); return a; }
  { const nC = env.nClear | 0, kc = env.keepClear; let inside = false;
    for (let i = 0; i < nC; i++) {
      const d = kc[i];
      if (pl && Math.abs(d.x - pl.x) < 0.5 && Math.abs(d.y - pl.y) < 0.5) continue;
      const dd = Math.hypot(b.x - d.x, b.y - d.y);
      if (dd < d.r) inside = true;
      if (dd < d.r * DISC_GHOST_FRAC) { ghostify(a, 'disc'); return a; }
    }
    if (inside) { a.discT += dt; if (a.discT > DISC_GHOST_T) { ghostify(a, 'disc'); return a; } } else a.discT = 0; }
  if (a.kind === 'vessel') stepVesselCore(a, dt, env); else stepSailCore(a, dt, env);
  // move; refuse a step onto land or out of the region (the boat stays, so it can never be on land)
  const nx = b.x + b.vx * dt, ny = b.y + b.vy * dt;
  if (okPoint(a, env, nx, ny)) { b.distanceSailed += Math.hypot(nx - b.x, ny - b.y); b.x = nx; b.y = ny; }
  else { b.speed *= 0.5; b.vx = 0; b.vy = 0; }
  // stuck: progress < 1 m in 5 s -> ghost
  a.stuckT += dt;
  if (a.stuckT >= STUCK_T) {
    if (Math.hypot(b.x - a.stuckX, b.y - a.stuckY) < STUCK_D && a.state !== 'tack' && a.state !== 'gybe') { ghostify(a, 'stuck'); return a; }   // a tack in progress is bounded (tackT x 3 + 6 s)
    a.stuckT = 0; a.stuckX = b.x; a.stuckY = b.y;
  }
  return a;
}

// ----------------------------------------------------------------------------- 10.4 spawn / despawn
/**
 * Chooses a spawn point for `spec` = { region, classId, preset: 'high'|'med'|'low', rng: {s} } (rng state advanced): a candidate at a distance in the preset's band from env.camera,
 * inside the region, outside the view cone (env.forward = the camera's forward on the water plane, optional), outside every keep-clear disc (+30 m) and the player's reach,
 * in water of the class's depth. Writes out.x / out.y / out.heading (a heading to somewhere sensible: across the region centre) and returns true, or false after 24 tries.
 */
export function spawnPoint(spec, env, out) {
  const reg = REGIONS[spec.region], band = SPAWN_BAND[spec.preset] || SPAWN_BAND.low, minD = MIN_DEPTH[spec.classId] || 2.5;
  const cam = env.camera, fw = env.forward, nC = env.nClear | 0, kc = env.keepClear, pl = env.player;
  const fl = fw ? Math.hypot(fw.x, fw.y) : 0;
  for (let tries = 0; tries < 24; tries++) {
    const ang = rndH(spec.rng) * TAU, dist = band[0] + (band[1] - band[0]) * rndH(spec.rng);
    const dx = Math.sin(ang), dy = -Math.cos(ang), x = cam.x + dx * dist, y = cam.y + dy * dist;
    if (x < reg.x0 || x > reg.x1 || y < reg.y0 || y > reg.y1) continue;
    if (fl > 0.01 && (dx * fw.x + dy * fw.y) / fl > Math.cos(VIEW_CONE)) continue;       // inside the view cone
    if (!env.isWater(x, y, minD) || !env.isWater(x + 40, y, minD) || !env.isWater(x - 40, y, minD) || !env.isWater(x, y + 40, minD) || !env.isWater(x, y - 40, minD)) continue;   // open water round it, not a pocket
    let bad = false;
    for (let i = 0; i < nC && !bad; i++) { const d = kc[i]; if (Math.hypot(x - d.x, y - d.y) < d.r + 30) bad = true; }
    if (bad) continue;
    if (pl && Math.hypot(x - pl.x, y - pl.y) < (pl.r || R_PLAYER) + 30) continue;
    out.x = x; out.y = y;
    out.heading = Math.atan2((reg.x0 + reg.x1) / 2 - x, -((reg.y0 + reg.y1) / 2 - y));
    return true;
  }
  return false;
}

/** Why an agent should be freed (a reason string) or null: too far (preset despawn radius), age > 600 s, stuck / ghost for > 2 s, region inactive > 10 s, the population shrank (index >= cap). A kept agent (a test or tool hook, `keep`) is exempt from the last two: its owner removes it. */
export function shouldDespawn(a, env, presetId, index, cap) {
  const cam = env.camera;
  if (a.ghost && (a.ghostT > GHOST_FREE_T || a.ghostWhy === 'stuck')) return 'ghost';
  if (a.ghost) return null;
  if (Math.hypot(a.b.x - cam.x, a.b.y - cam.y) > (DESPAWN_R[presetId] || DESPAWN_R.low)) return 'far';
  if (a.age > MAX_AGE) return 'age';
  if (a.inactiveT > INACTIVE_T && !a.keep) return 'inactive';
  if (cap !== undefined && index >= cap && !a.keep) return 'shrink';
  return null;
}

// ----------------------------------------------------------------------------- model pool (10.4): a pool per class, cap 2; put() returns the model to dispose when over the cap
export const POOL_CAP = 2;
export function createModelPool(cap) { return { cap: cap || POOL_CAP, by: {} }; }
export function poolTake(pool, key) { const l = pool.by[key]; return l && l.length ? l.pop() : null; }
export function poolPut(pool, key, model) {
  const l = pool.by[key] || (pool.by[key] = []);
  if (l.length >= pool.cap) return model;
  l.push(model); return null;
}
export function poolCount(pool, key) { const l = pool.by[key]; return l ? l.length : 0; }

// ----------------------------------------------------------------------------- who gets a crew / a wake this frame (B4b, spec 10.4, 11): the nearest K sailing agents within `enter` m;
// a kept one stays while it is within `stay` m (hysteresis: no pop at the edge). Sets a[key] (boolean). Allocation-free; vessels and ghosts never get one.
export function pickNearest(list, cx, cy, key, K, enter, stay) {
  let on = 0;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    const keep = a[key] && a.kind === 'sail' && !a.ghost && on < K && Math.hypot(a.b.x - cx, a.b.y - cy) <= stay;
    a[key] = keep; if (keep) on++;
  }
  while (on < K) {
    let best = null, bd = enter;
    for (let i = 0; i < list.length; i++) {
      const a = list[i]; if (a[key] || a.kind !== 'sail' || a.ghost) continue;
      const d = Math.hypot(a.b.x - cx, a.b.y - cy); if (d <= bd) { bd = d; best = a; }
    }
    if (!best) break;
    best[key] = true; on++;
  }
  return on;
}
