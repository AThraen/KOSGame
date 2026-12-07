// KØS SEJL — js/core/racecourse.js
// KOS.RaceCourse: the geometry of a race course, with no UI, audio, DOM or scene in it (view-3d spec 6.1). js/modes/race.js calls build()
// and keeps every side effect; the 3D view reads the same course object.
//   KOS.RaceCourse.build({ P, cls, venue, rand, live, nBoats, wd, targetBeat?, world, routeTime }) -> course
//     P          race params (course 'wl'|'tri', laps, windKn, targetS, bias, venue ...), cls: boat class, venue: world.get(P.venue), wd: wind direction (rad)
//     rand       the caller's seeded rng. Used ONLY in the origin search loop (260 tries, two draws per try after the first, in that order);
//                the caller goes on to shuffle names and draw AI values with the same stream, so the draw order is a contract.
//     live       truthy for a live room (DSU courses, shared up-and-down axis); nBoats: boats on the line (sets the line length)
//     world      KOS.World (or a stand-in with get/isSolid/depthAt/inZone/anchor/tune); routeTime(cls, tws, windDir, pts) is REQUIRED
//                (race.js passes KOS.SailMode.routeTime): this module has no fallback, so a node caller cannot silently get another B.
//     targetBeat optional: use this beat length (m) instead of fitting one to P.targetS
//   KOS.RaceCourse.tracker(course, hooks) -> { track(b, px, py, ctx) -> events, reset(rc), mkRc(), setLeg(b, n), rank(boats, ctx) -> order }  (see tracker below)
//   course: up, right, at(u, r), nBoats, lineLen, B, O, originFallback, DSU, L, pin, com, line, nrm, sOf, mid, marks, m1, m2, m3, gateM, fpin, fcom,
//           seq, FL, sOfF, lpF, finDirFrom, finOk, ptOf, legLen, remAfter, legKind(i), roundR, collMarks, courseFor(f), park, okSpot, fits, startRow(i),
//           nextMarkIds(b), info() (what debug.courseInfo() returns)
(function (root) {
  'use strict';
  const KOS = root.KOS;
  const U = KOS.U;
  const TAU = Math.PI * 2;

  function build(o) {
    const { P, cls, venue, rand, nBoats, wd, world, routeTime } = o;
    const live = !!o.live, targetBeat = o.targetBeat;
    if (typeof routeTime !== 'function') throw new Error('KOS.RaceCourse.build: routeTime is required');
    const L = cls.length;
    const up = U.vec(wd), right = U.vec(wd + Math.PI / 2);
    const lineLen = Math.max(28, 1.9 * L * nBoats + 14);
    // beat length: scale so that a good boat sails the course in about targetS seconds
    // mark spots in (u = upwind, r = to the right) metres from the line centre. The leeward marks sit off the pin end,
    // clear of the start area.
    const side = (B) => -lineLen / 2 - Math.max(10, 3 * L) - 0.08 * B;
    const LAY = {
      // live up-and-down: windward and leeward mark share one axis (parallel to the wind), so the route reads as up and down, never as a triangle
      m1: B => [B, live && P.course === 'wl' && P.laps > 1 ? 0.6 * side(B) : 0],
      m2: B => P.course === 'tri' ? [0.5 * B, -0.75 * B] : [0.12 * B, side(B)],
      m3: B => P.course === 'tri' ? [0.1 * B, side(B)] : [-0.15 * B, side(B)],
    };
    // Live races follow the Dansk Sejlunion standard courses (dansksejlunion.dk, "Kapsejladsbanen"). u = upwind, r = to the right (so r < 0 is to port).
    //  op/ned: 1 on top, 1a just to port of it and a little below, gate 2s/2b above the line; start-1-1a-[2s/2b-1-1a]-finish, the finish is the start line (blue flags)
    //  trekant: 1 on top, 2 the wing mark to port, gate 3s/3b; start-1-2-3-[1-3]-finish, the finish is its own line ABOVE mark 1, crossed upwind
    const DSU = !!live || P.course === 'tri'; // single-player triangles sail the DSU trekant too (gate 3s/3b, own finish line); single-player W-L keeps its own layout
    const dsuLay = B => {
      const gw = Math.max(10 * L, 28), gu = Math.max(0.12 * B, 8 * L + 10), d1a = U.clamp(6 * L, 14, Math.max(14, 0.12 * B));
      // trekant in the DSU drawing's proportions (B = the beat to 1): 2 at 68 % up / 55 % to port, the gate centred 22 % up and 17 % wide,
      // the finish centred at 120 %. The floors are in boat lengths only, so a short course keeps its shape (fixed metres squashed it).
      if (P.course === 'tri') { const tw = Math.max(0.17 * B, 5 * L), tu = Math.max(0.22 * B, 4 * L + 6); return { m1: [B, 0], m2: [0.68 * B, -0.55 * B], gs: [tu, -tw / 2], gb: [tu, tw / 2], gm: [tu, 0], fin: [B + Math.max(0.2 * B, 4 * L + 8), 0] }; }
      return { m1: [B, 0], m1a: [B - 0.5 * d1a, -d1a], gs: [gu, -gw / 2], gb: [gu, gw / 2], gm: [gu, 0] };
    };
    function coursePts(B, O) {
      const at = (u, r) => ({ x: O.x + up.x * u + right.x * r, y: O.y + up.y * u + right.y * r });
      if (DSU) {
        const D = dsuLay(B), m1 = at(...D.m1), gm = at(...D.gm), pts = [at(-0.05 * B, 0), m1];
        if (P.course === 'tri') { pts.push(at(...D.m2), gm); for (let l = 1; l < P.laps; l++) pts.push(m1, gm); pts.push(at(...D.fin)); }
        else { pts.push(at(...D.m1a)); for (let l = 1; l < P.laps; l++) pts.push(gm, m1, at(...D.m1a)); pts.push(at(0, 0)); }
        return pts;
      }
      const m1 = at(...LAY.m1(B));
      const pts = [at(-0.05 * B, 0), m1];
      if (P.course === 'tri') {
        const m2 = at(...LAY.m2(B)), m3 = at(...LAY.m3(B));
        pts.push(m2, m3);
        for (let l = 1; l < P.laps; l++) pts.push(m1, m3);
        pts.push(at(0, 0));
      } else {
        const m2 = at(...LAY.m2(B));
        for (let l = 1; l < P.laps; l++) pts.push(m2, m1);
        pts.push(at(0, 0));
      }
      return pts;
    }
    const RT = routeTime;
    const t1 = RT(cls, P.windKn, wd, coursePts(100, { x: 0, y: 0 })), t2 = RT(cls, P.windKn, wd, coursePts(200, { x: 0, y: 0 }));
    const slope = (t2 - t1) / 100, icpt = t1 - slope * 100;
    const B = targetBeat > 0 ? targetBeat : U.clamp((P.targetS * 0.8 - icpt) / Math.max(0.05, slope), Math.max(world.tune('bay', 'minB'), 20 * L), world.tune('bay', 'maxB'));

    function okSpot(x, y, margin) {
      if (world.isSolid(venue, x, y)) return false;
      if (world.depthAt(venue, x, y) < (cls.draft || 1) + 0.6) return false;
      if (world.inZone(venue, x, y, 'swim')) return false;
      for (let i = 0; i < 8; i++) {
        const a = i / 8 * TAU, px = x + Math.cos(a) * margin, py = y + Math.sin(a) * margin;
        if (world.isSolid(venue, px, py) || world.inZone(venue, px, py, 'swim') || world.depthAt(venue, px, py) < (cls.draft || 1) + 0.3) return false;
      }
      return true;
    }
    function fits(O) {
      const at = (u, r) => ({ x: O.x + up.x * u + right.x * r, y: O.y + up.y * u + right.y * r });
      if (DSU) { const D = dsuLay(B); return [at(0, -lineLen / 2 - 10), at(0, lineLen / 2 + 10), at(-Math.max(40, 12 * L), 0), at(-20, -lineLen / 2), at(-20, lineLen / 2)].concat(Object.keys(D).map(k => at(...D[k]))).concat(D.fin ? [at(D.fin[0], D.fin[1] - lineLen / 2 - 10), at(D.fin[0], D.fin[1] + lineLen / 2 + 10)] : [], [at(B * 0.5, -0.7 * B), at(B * 0.5, 0.4 * B)]).every(p => okSpot(p.x, p.y, 12)); }
      const probes = [at(0, -lineLen / 2 - 10), at(0, lineLen / 2 + 10), at(B + 15, 0), at(-Math.max(40, 12 * L), 0), at(B * 0.5, -B * 0.4), at(B * 0.5, B * 0.4),
        at(B * 0.5, -0.7 * B), at(-20, -lineLen / 2), at(-20, lineLen / 2), at(...LAY.m2(B)), at(...LAY.m3(B))];
      return probes.every(p => okSpot(p.x, p.y, 12));
    }
    let O = null, originFallback = false; // originFallback: no fits() spot in 260 tries, the origin is the unchecked area centre (spec 6 sweep flag)
    const area = venue.courseArea || (P.venue === 'bay' ? world.anchor('bay', 'courseArea') : { x: venue.spawn.x, y: venue.spawn.y, r: 400 });
    for (let k = 0; k < 260 && !O; k++) {
      const rr = k === 0 ? 0 : area.r * Math.sqrt(rand()), a = rand() * TAU;
      const c = { x: area.x + Math.cos(a) * rr, y: area.y + Math.sin(a) * rr };
      const o = { x: c.x - up.x * B * 0.4, y: c.y - up.y * B * 0.4 };
      if (fits(o)) O = o;
    }
    if (!O) { originFallback = true; O = { x: area.x - up.x * B * 0.4, y: area.y - up.y * B * 0.4 }; }
    const at = (u, r) => ({ x: O.x + up.x * u + right.x * r, y: O.y + up.y * u + right.y * r });

    const bias = U.rad(P.bias || 0), h = lineLen / 2;
    const pin = Object.assign(at(h * Math.sin(bias), -h * Math.cos(bias)), { kind: 'pin', r: 0.9, id: 'pin', start: true, line: true }); // start: no mark-room here before the start (RRS 18.1)
    const com = Object.assign(at(-h * Math.sin(bias), h * Math.cos(bias)), { kind: 'committee', r: 3.4, id: 'committee', heading: wd, start: true, line: true }); // line: a line's end, the inside boat is the one on its side
    const line = { a: pin, b: com };
    let nrm = U.vec(U.bearing(pin, com) + Math.PI / 2);
    if (nrm.x * up.x + nrm.y * up.y < 0) nrm = { x: -nrm.x, y: -nrm.y };
    const sOf = (x, y) => (x - pin.x) * nrm.x + (y - pin.y) * nrm.y; // > 0 = course side
    const mid = { x: (pin.x + com.x) / 2, y: (pin.y + com.y) / 2 };
    let m1, marks, m2 = null, m3 = null, fpin = null, fcom = null, gateM = null;
    if (DSU) {
      const D = dsuLay(B), mk = (pt, o) => Object.assign(at(...pt), { kind: 'orange', r: 1.2 }, o);
      m1 = mk(D.m1, { round: 'port', label: '1', id: 'm1', upwind: true });
      marks = [m1];
      const g3 = P.course === 'tri' ? '3' : '2';
      const gs = mk(D.gs, { round: 'starboard', label: g3 + 's', id: 'g' + g3 + 's' }), gb = mk(D.gb, { round: 'port', label: g3 + 'b', id: 'g' + g3 + 'b' });
      gateM = Object.assign(at(...D.gm), { kind: 'gate', r: 1.2, label: g3 + 's/' + g3 + 'b', id: 'g' + g3, gate: [gs, gb] });
      if (P.course === 'tri') {
        m2 = mk(D.m2, { round: 'port', label: '2', id: 'm2' }); m3 = gateM;
        marks.push(m2, gs, gb);
        fpin = Object.assign(at(D.fin[0], D.fin[1] - h), { kind: 'finish', r: 0.9, id: 'fpin', line: true });
        fcom = Object.assign(at(D.fin[0], D.fin[1] + h), { kind: 'committee', r: 3.4, id: 'fcommittee', heading: wd, line: true });
      } else {
        marks.push(mk(D.m1a, { kind: 'yellow', round: 'port', label: '1a', id: 'm1a' }));
        if (P.laps > 1) { m2 = gateM; marks.push(gs, gb); }
      }
    } else {
      m1 = Object.assign(at(...LAY.m1(B)), { kind: 'orange', round: 'port', label: '1', r: 1.2, id: 'm1', upwind: true });
      marks = [m1];
      if (P.course === 'tri') {
        m2 = Object.assign(at(...LAY.m2(B)), { kind: 'orange', round: 'port', label: '2', r: 1.2, id: 'm2' });
        m3 = Object.assign(at(...LAY.m3(B)), { kind: 'orange', round: 'port', label: '3', r: 1.2, id: 'm3' });
        marks.push(m2, m3);
      } else if (P.laps > 1) {
        m2 = Object.assign(at(...LAY.m2(B)), { kind: 'orange', round: 'port', label: '2', r: 1.2, id: 'm2' });
        marks.push(m2);
      }
      }
    // the sequence every boat sails: start, marks..., finish (W-L finishes downwind through the line, triangle upwind)
    const seq = [{ type: 'start' }];
    if (DSU) {
      const m1a = marks.find(m => m.id === 'm1a');
      if (P.course === 'tri') { seq.push({ type: 'mark', m: m1 }, { type: 'mark', m: m2 }, { type: 'mark', m: gateM }); for (let l = 1; l < P.laps; l++) seq.push({ type: 'mark', m: m1 }, { type: 'mark', m: gateM }); }
      else { seq.push({ type: 'mark', m: m1 }, { type: 'mark', m: m1a }); for (let l = 1; l < P.laps; l++) seq.push({ type: 'mark', m: gateM }, { type: 'mark', m: m1 }, { type: 'mark', m: m1a }); }
    } else if (P.course === 'tri') { seq.push({ type: 'mark', m: m1 }, { type: 'mark', m: m2 }, { type: 'mark', m: m3 }); for (let l = 1; l < P.laps; l++) seq.push({ type: 'mark', m: m1 }, { type: 'mark', m: m3 }); }
    else { seq.push({ type: 'mark', m: m1 }); for (let l = 1; l < P.laps; l++) seq.push({ type: 'mark', m: m2 }, { type: 'mark', m: m1 }); }
    // the finish is crossed the way the boat arrives from the last mark: from the course side towards the start side ('down'); only a last
    // mark on the pre-start side would turn that round. (It used to be 'up' on the triangle: the last leg comes from the course side, so it never counted.)
    // Geometry only, never the course name: 'down' = the last mark is on the course side (cross towards the start side), 'up' = the other way round,
    // 'any' = the last leg runs nearly along the line (within ~15 degrees), so either direction counts once all marks are rounded.
    // the finish line: the start line, or (live triangle) its own line above mark 1
    const FL = fpin ? { a: fpin, b: fcom, nrm: up, mid: { x: (fpin.x + fcom.x) / 2, y: (fpin.y + fcom.y) / 2 }, sep: true } : { a: pin, b: com, nrm, mid, sep: false };
    const sOfF = (x, y) => (x - FL.a.x) * FL.nrm.x + (y - FL.a.y) * FL.nrm.y;
    const lpF = f => ({ x: U.lerp(FL.a.x, FL.b.x, f), y: U.lerp(FL.a.y, FL.b.y, f) });
    const finDirFrom = pt => { const sv = sOfF(pt.x, pt.y), dd = Math.hypot(pt.x - FL.mid.x, pt.y - FL.mid.y) || 1; return Math.abs(sv) / dd < 0.26 ? 'any' : sv > 0 ? 'down' : 'up'; };
    const finOk = (dir, a0, a1) => dir === 'any' ? (a0 >= 0 && a1 < 0) || (a0 <= 0 && a1 > 0) : dir === 'down' ? (a0 >= 0 && a1 < 0) : (a0 <= 0 && a1 > 0);
    { const lm = seq[seq.length - 1]; seq.push({ type: 'finish', dir: finDirFrom(lm.type === 'mark' ? lm.m : FL.mid) }); }
    const ptOf = it => it.type === 'mark' ? it.m : it.type === 'finish' ? FL.mid : mid;
    const legLen = seq.map((it, i) => i === 0 ? 0 : U.dist(ptOf(seq[i - 1]), ptOf(it)));
    const remAfter = seq.map((_, i) => legLen.slice(i + 1).reduce((a, b) => a + b, 0));
    function legKind(i) {
      const it = seq[i]; if (!it) return 'done';
      if (it.type === 'start') return 'start';
      const from = ptOf(seq[i - 1]), to = ptOf(it);
      const a = Math.abs(U.wrapPi(U.bearing(from, to) - wd));
      const k = a < U.rad(70) ? 'beat' : a > U.rad(150) ? 'run' : 'reach';
      return it.type === 'finish' && k === 'beat' ? 'beat' : k;
    }
    const zoneR = 3 * L;
    const roundR = Math.min(Math.max(22, 7 * L), 0.4 * B);
    const collMarks = marks.concat([pin, com], fpin ? [fpin, fcom] : []);
    const startRow = (i) => { // spread along below the line
      const f = (i + 0.5) / nBoats;
      const r = U.lerp(-lineLen * 0.55, lineLen * 0.55, f);
      const u = -Math.max(22, 7 * L) - (i % 2) * Math.max(8, 2.5 * L);
      return at(u, r);
    };
    // each boat aims at its own bit of the finish line, so the fleet doesn't pile up at the middle
    const courseFor = f => seq.map(it => it.type === 'mark' ? (it.m.gate ? (g => ({ x: g.x, y: g.y, round: g.round }))(it.m.gate[f < 0.5 ? 0 : 1]) : { x: it.m.x, y: it.m.y, round: it.m.round || 'port' }) : it.type === 'finish' ? { line: [lpF(Math.max(0.05, f - 0.12)), lpF(Math.min(0.95, f + 0.12))] } : { line: [pin, com] });
    let park = at(-Math.max(30, 8 * L), lineLen / 2 + Math.max(25, 5 * L)); // where finished boats wait (below the committee boat)
    if (!okSpot(park.x, park.y, 8)) park = at(-Math.max(30, 8 * L), -lineLen / 2 - Math.max(25, 5 * L));
    // the marks a boat is bound for next (RRS 18.1: mark-room only between boats heading for the same mark; a gate = both its marks)
    const nextMarkIds = b => {
      const it = b.rc && seq[b.rc.leg];
      if (!it) return null;
      if (it.type === 'mark') return it.m.gate ? it.m.gate.map(g => g.id) : [it.m.id];
      return it.type === 'finish' ? [FL.a.id, FL.b.id] : [pin.id, com.id];
    };
    const info = () => ({ kinds: seq.map((_, i) => legKind(i)), course: P.course, laps: P.laps, marks: marks.map(m => m.id), seq: seq.map(it => it.type === 'mark' ? it.m.id : it.type + (it.dir ? ':' + it.dir : '')) });
    return { params: P, L, DSU, up, right, at, nBoats, lineLen, B, O, originFallback, bias, pin, com, line, nrm, sOf, mid, marks, m1, m2, m3, gateM, fpin, fcom,
      seq, FL, sOfF, lpF, finDirFrom, finOk, ptOf, legLen, remAfter, legKind, roundR, collMarks, courseFor, park, okSpot, fits, startRow, nextMarkIds, info };
  }

  // Per-boat leg tracker (view-3d spec 6.2): the arithmetic of race.js track()/rank() with every side effect taken out. track() returns the
  // events in the order the old inline code reached them; race.js runs its effects from them AFTER the call, so this code must never read
  // state those effects change (S.fin, rc.place, rc.finT, LIVE, playerFinished): it reads only the boat, its rc and the course.
  //   ctx = { phase, raceT, hasAutopilot(b), helmLeg(b) (the helm's own leg count, null without a helm), helmFinished(b) (the helm judged
  //           the finish), isMe(b), meOnlyHullTest(b) (judge the whole hull for the OCS return), watch, live }
  //   events: {type:'started', b, t} {type:'leg', b, leg} {type:'ocsBack', b} {type:'markRounded', b, m} {type:'wrongSide', b, m}
  //           {type:'finishLine', b, ok, byLine} {type:'wrongFinish', b}
  const EMPTY = [];
  function tracker(course, hooks) {
    const { seq, sOf, sOfF, finOk, FL, pin, com, roundR, ptOf, remAfter, mid, L } = course;
    const turn = (hooks && hooks.TAU) || TAU;
    const mkRc = () => ({ leg: 0, wind: 0, minD: 1e9, prevB: null, ocs: false, started: false, finT: null, place: 0, rem: 0, pen: null, wrongTip: false, startT: null });
    const reset = rc => { rc.gp = null; rc.wind = 0; rc.minD = 1e9; rc.prevB = null; rc.wrongTip = false; };
    const setLeg = (b, n) => { b.rc.leg = n; if (b.plan) b.plan.leg = n; reset(b.rc); };
    function track(b, px, py, ctx) {
      const rc = b.rc;
      if (rc.finT != null) return EMPTY;
      const s0 = sOf(px, py), s1 = sOf(b.x, b.y);
      const crossed = U.segCross(px, py, b.x, b.y, pin.x, pin.y, com.x, com.y);
      const it = seq[rc.leg];
      if (ctx.phase === 'pre') return EMPTY;
      const ev = [];
      const hlLeg = ctx.helmLeg(b);
      if (hlLeg != null && !rc.ocs && hlLeg > rc.leg && hlLeg < seq.length && (rc.leg >= 1 || s1 > 0)) { // trust the AI helm's own rounding
        if (rc.leg === 0) { rc.started = true; rc.startT = ctx.raceT; }
        setLeg(b, hlLeg); ev.push({ type: 'leg', b, leg: hlLeg }); return ev;
      }
      if (it.type === 'start') {
        if (rc.ocs) {
          // our own boat is back only when the whole hull is on the pre-start side (the gun judged its bow; RRS 22.1 / 30.1);
          // the AI helms (and the autopilot) steer by the centre, so their tracker judges the centre as before
          let back = s1 < -0.3;
          if (ctx.meOnlyHullTest(b)) { const f = U.vec(b.heading, L / 2); back = Math.max(sOf(b.x + f.x, b.y + f.y), sOf(b.x - f.x, b.y - f.y)) < 0; }
          if (back) { rc.ocs = false; ev.push({ type: 'ocsBack', b }); }
          return ev;
        }
        if (crossed && s0 <= 0 && s1 > 0) {
          rc.started = true; rc.startT = ctx.raceT; setLeg(b, 1);
          ev.push({ type: 'started', b, t: ctx.raceT }, { type: 'leg', b, leg: 1 });
        }
        return ev;
      }
      if (it.type === 'finish') {
        const f0 = sOfF(px, py), f1 = sOfF(b.x, b.y), crossedF = U.segCross(px, py, b.x, b.y, FL.a.x, FL.a.y, FL.b.x, FL.b.y);
        const ok = finOk(it.dir, f0, f1);
        let fin = crossedF && ok;
        if (crossedF && !ok && ctx.isMe(b) && !ctx.hasAutopilot(b) && !ctx.watch) ev.push({ type: 'wrongFinish', b });
        if (!fin && ctx.helmFinished(b)) fin = true; // the AI helm judged it
        if (fin) ev.push({ type: 'finishLine', b, ok: crossedF && ok, byLine: crossedF && ok });
        return ev;
      }
      // a mark: winding number of the bearing mark→boat (string rule). Port rounding = anticlockwise = negative.
      const m = it.m, d = U.dist(b, m);
      if (m.gate) { // a gate: either mark counts, each rounded its own way (s = to starboard, b = to port) from inside the gate
        const gp = rc.gp || (rc.gp = m.gate.map(() => ({ prev: null, wind: 0, minD: 1e9 })));
        let done = false;
        m.gate.forEach((gk, k) => { const g = gp[k], bb2 = U.heading(b.x - gk.x, b.y - gk.y); if (g.prev != null) g.wind += U.wrapPi(bb2 - g.prev); g.prev = bb2; const dd = U.dist(b, gk); if (dd < g.minD) g.minD = dd; if (g.minD < roundR && g.wind * (gk.round === 'port' ? -1 : 1) > 2.2) done = true; });
        if (done) { setLeg(b, rc.leg + 1); ev.push({ type: 'leg', b, leg: rc.leg }, { type: 'markRounded', b, m }); }
        return ev;
      }
      const bb = U.heading(b.x - m.x, b.y - m.y);
      if (rc.prevB != null) rc.wind += U.wrapPi(bb - rc.prevB);
      rc.prevB = bb;
      if (d < rc.minD) rc.minD = d;
      if (rc.minD < roundR && rc.wind < -2.2) {
        setLeg(b, rc.leg + 1);
        ev.push({ type: 'leg', b, leg: rc.leg }, { type: 'markRounded', b, m });
      } else if (ctx.isMe(b) && rc.minD < roundR && rc.wind > 2.2 && !rc.wrongTip) { rc.wrongTip = true; ev.push({ type: 'wrongSide', b, m }); }
      return ev;
    }
    // ranks `boats` (SAME array identity every call: rc.rem is written on each boat, rc.place reordered in place; a live room's rc.place
    // overrides finished boats) and returns the order, nearest to the finish first
    function rank(boats, ctx) {
      const live = !!(ctx && ctx.live);
      for (const b of boats) {
        const rc = b.rc;
        if (rc.finT != null) { rc.rem = live ? -1e6 + rc.finT : -1e6 + rc.place; continue; }
        const it = seq[rc.leg];
        let d;
        if (it.type === 'start') d = U.dist(b, mid) + (rc.ocs ? 50 : 0);
        else d = U.dist(b, ptOf(it));
        rc.rem = d + remAfter[rc.leg] + (rc.pen ? (rc.pen.need - Math.abs(rc.pen.acc)) / turn * 3 * L : 0);
      }
      const order = boats.slice().sort((a, b) => a.rc.rem - b.rc.rem);
      order.forEach((b, i) => { if (live || b.rc.finT == null) b.rc.place = i + 1; });
      return order;
    }
    return { track, reset, mkRc, setLeg, rank };
  }

  KOS.RaceCourse = { build, tracker };
})(typeof window !== 'undefined' ? window : globalThis);
