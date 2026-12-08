// KØS SEJL — tools/capture-racecourse-golden.js
// Captures the "before" truth of js/modes/race.js (view-3d plan S1, spec 6.3): course geometry for a grid of parameters and the
// leg tracker's behaviour on scripted boat paths. Output (deterministic, committed, byte-identical on every run):
//   tools/fixtures/racecourse-golden.json   one case per parameter set (marks, pin/com/fpin/fcom, seq, kinds, B, O, ...)
//   tools/fixtures/racetrack-golden.json    tracker walks: per scenario the (leg, started, ocs, finT, place) after each step
// Headless Chrome only, over tools/serve.js, nothing in js/ is touched. Usage: node tools/capture-racecourse-golden.js [--out=dir] [--quick] [--sea=0]
//
// How it observes what race.js keeps private (race.js is NOT modified):
//   * everything in inst.debug.* is used as it is: marks, pin, com, seq, originFallback, fl, cb, courseInfo, walk, crossFinish, setLeg
//     (state S is the instance's `state`, the boat the instance's `boat`).
//   * B, O, roundR, lineLen, legLen, remAfter, zoneR, DSU are plain locals of createRace with no debug key. The static server serves
//     race.js with ONE getter spliced in (debug.__g, in memory only, via serve() opts.transform; the file on disk is untouched).
//   * the course RNG: race.js does `rand = U.rng(seed*7919+3)`. The page wraps KOS.U.rng so the stream created for that seed logs every
//     value it hands out (values unchanged). KOS.Wind.create is the first call after the course is built (before the names shuffle and the
//     AI draws at race.js l.511-514), so the log length at that moment is `buildDraws` and log[buildDraws .. +8] are "the first 8
//     rand() values after build" (they are the names-shuffle draws). The AI boats' sailNo ('DEN ' + (100 + floor(rand()*899))) is
//     recorded too, and the capture cross-checks it against the log.
//   * live races: the real lobby passes host.live = KOS.MP.liveFacade(session). The capture feeds the REAL liveFacade a stub session
//     (grid, cfg, ids, a frozen clock, no socket); createRace only reads grid/cfg/myId/countdownS for the geometry.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./serve');

const ROOT = path.resolve(__dirname, '..');
const argv = process.argv.slice(2);
const SEA0 = argv.includes('--sea=0') ? '#sea=0' : ''; // --sea=0: the page URL gets #sea=0 (KOS.Sea off, the pre-sea baseline)
const QUICK = argv.includes('--quick');
const outArg = argv.find(a => a.startsWith('--out='));
const OUT = outArg ? path.resolve(outArg.slice(6)) : path.join(ROOT, 'tools', 'fixtures');

// ---------------------------------------------------------------------------------------------------- case grid
const BASE = { course: 'wl', laps: 1, fleet: 5, windDeg: 220, windKn: 8, targetS: 160, venue: 'sound', seed: 3, bias: 0, boat: 'opti' };
const VALUES = {
  laps: [1, 2, 3], fleet: [1, 5, 11], windDeg: [0, 90, 220, 310], windKn: [4, 8, 14], targetS: [120, 160, 300],
  seed: [1, 2, 3, 4, 5, 6], bias: [0, 8, -8], boat: ['opti', 'j70'], venue: ['bay', 'sound'], course: ['wl', 'tri'],
};
const LIVE_KEYS = ['laps', 'fleet', 'windDeg', 'windKn', 'seed', 'boat']; // what a live room config can vary (liveParams: no targetS, bias 0)
// deterministic LCG, so the "random" combinations never change between runs
function lcg(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }
function buildCases() {
  const cases = [];
  const seen = new Set();
  const add = (live, o) => {
    const p = Object.assign({}, BASE, o);
    if (live) { p.targetS = 150 + (p.laps - 1) * 70; p.bias = 0; } // liveParams()
    const id = (live ? 'live' : 'off') + ':' + Object.keys(BASE).map(k => k + '=' + p[k]).join(',');
    if (seen.has(id)) return;
    seen.add(id); cases.push({ id, live, p });
  };
  for (const live of [false, true]) {
    const keys = live ? LIVE_KEYS : ['laps', 'fleet', 'windDeg', 'windKn', 'targetS', 'seed', 'bias', 'boat'];
    // one factor at a time, each against both courses and both venues
    for (const course of VALUES.course) for (const venue of VALUES.venue) {
      add(live, { course, venue });
      for (const k of keys) for (const v of VALUES[k]) add(live, { course, venue, [k]: v });
    }
    // seeded random combinations over the whole grid
    const rnd = lcg(live ? 20261206 : 6120261);
    const pick = a => a[Math.floor(rnd() * a.length)];
    for (let i = 0; i < (live ? 60 : 120); i++) {
      const o = {};
      for (const k of Object.keys(VALUES)) o[k] = pick(VALUES[k]);
      add(live, o);
    }
  }
  return QUICK ? cases.filter((_, i) => i % 12 === 0) : cases;
}

// tracker scenarios are run on these courses (offline wl, offline tri = the DSU single-player trekant, live wl, live tri)
const TRACK_COURSES = [
  { id: 'off-wl1', live: false, p: { course: 'wl', laps: 1, fleet: 3, windDeg: 220, windKn: 8, targetS: 160, venue: 'sound', seed: 3, bias: 0, boat: 'opti' } },
  { id: 'off-wl2', live: false, p: { course: 'wl', laps: 2, fleet: 3, windDeg: 90, windKn: 8, targetS: 160, venue: 'sound', seed: 4, bias: 8, boat: 'opti' } },
  { id: 'off-tri2', live: false, p: { course: 'tri', laps: 2, fleet: 3, windDeg: 0, windKn: 8, targetS: 160, venue: 'sound', seed: 5, bias: -8, boat: 'opti' } },
  { id: 'live-wl2', live: true, p: { course: 'wl', laps: 2, fleet: 3, windDeg: 310, windKn: 8, targetS: 220, venue: 'sound', seed: 6, bias: 0, boat: 'opti' } },
  { id: 'live-tri2', live: true, p: { course: 'tri', laps: 2, fleet: 3, windDeg: 220, windKn: 8, targetS: 220, venue: 'sound', seed: 2, bias: 0, boat: 'opti' } },
];

// ---------------------------------------------------------------------------------------------------- in-page helpers (a string, shared by both captures)
const PAGE_LIB = `(() => {
  if (window.__gold) return;
  const G = window.__gold = {};
  const origRng = KOS.U.rng;
  G.rec = null;
  KOS.U.rng = function (seed) {
    const f = origRng.apply(this, arguments);
    if (!G.rec || G.rec.f || seed !== G.rec.seed) return f;
    G.rec.f = true;
    return function () { const v = f(); G.rec.log.push(v); return v; };
  };
  const origWind = KOS.Wind.create;
  KOS.Wind.create = function () { if (G.rec && G.rec.buildDraws == null) G.rec.buildDraws = G.rec.log.length; return origWind.apply(this, arguments); };
  G.mk = m => ({ id: m.id, kind: m.kind, label: m.label === undefined ? null : m.label, round: m.round === undefined ? null : m.round, x: m.x, y: m.y, r: m.r,
    gate: m.gate ? m.gate.map(g => g.id) : null, upwind: !!m.upwind, heading: m.heading === undefined ? null : m.heading, line: !!m.line, start: !!m.start });
  G.session = (p, n) => ({
    cfg: { venue: p.venue, course: p.course, laps: p.laps, windDeg: p.windDeg, windKn: p.windKn, seed: p.seed, gust: 0, shift: 0, boat: p.boat, countdownS: 20, pen: true, contact: true, help: 'normal' },
    grid: Array.from({ length: n }, (_, i) => ({ id: i, name: 'P' + i, color: '#e8323c', slot: i })), id: 0, T0: 1000000, code: 'GOLD', state: 'ok', away: false, phase: 'race',
    room: { hostId: 0, hostRole: 'sail', players: [] }, offset: 0, rtt: 0, clk: {}, finishAt: 0,
    serverNow: () => 1000000, send() {}, on() { return () => {}; }, leave() {}, detach() {}, keepFin() { return false; }, retryNow() {}, rematch() {}, hostEnd() {}, hostAbort() {}, hostLobby() {}, kick() {},
  });
  // start a race instance for a case, synchronously (no animation frame can run until the caller returns)
  G.open = (c) => {
    const p = c.p;
    const id = 'race.' + p.boat + '.1';
    const act = KOS.Activities.get(id);
    if (!act) throw new Error('no activity ' + id);
    G.rec = { seed: (p.seed || 1) * 7919 + 3, f: false, log: [], buildDraws: null };
    const opts = { force: true };
    let actId = id;
    if (c.live) { actId = 'race.live'; opts.live = KOS.MP.liveFacade(G.session(p, p.fleet)); }
    else act.params = Object.assign({}, act.params, { series: p.boat, venue: p.venue, course: p.course, laps: p.laps, fleet: p.fleet, windDeg: p.windDeg, windKn: p.windKn,
      gust: 0.4, shift: 0.3, bias: p.bias, targetS: p.targetS, seed: p.seed });
    if (!KOS.App.play(actId, opts)) throw new Error('play refused');
    const inst = KOS.App.run && KOS.App.run.inst;
    if (!inst || !inst.debug) throw new Error('no race instance');
    return inst;
  };
})();`;

// ---------------------------------------------------------------------------------------------------- page functions
function capCases(cases) {
  const G = window.__gold;
  const out = [];
  for (const c of cases) {
    try {
      const inst = G.open(c);
      const d = inst.debug, g = d.__g, fl = d.fl, ci = d.courseInfo();
      const rec = G.rec;
      const marks = d.marks.map(G.mk);
      const seqMarks = [];
      d.seq.forEach(it => { if (it.type === 'mark' && !d.marks.includes(it.m) && !seqMarks.some(m => m.id === it.m.id)) seqMarks.push(G.mk(it.m)); });
      const bd = rec.buildDraws;
      const ai = inst.boats.filter(b => !b.isPlayer && !b.remote).map(b => b.sailNo);
      // the AI draws (sailNo, skill, aggression per boat) are the last 3*n draws; the names shuffle sits between the build and them
      const shuffleDraws = rec.log.length - bd - 3 * ai.length;
      ai.forEach((no, i) => { const v = rec.log[bd + shuffleDraws + 3 * i]; if (shuffleDraws < 0 || no !== 'DEN ' + (100 + Math.floor(v * 899))) throw new Error('rand log does not explain the AI sailNo ' + no + ' (draw ' + (bd + shuffleDraws + 3 * i) + ' of ' + rec.log.length + ')'); });
      out.push({
        id: c.id, live: c.live, params: c.p, error: null,
        marks, seqMarks, pin: G.mk(d.pin), com: G.mk(d.com),
        fpin: fl.sep ? G.mk(fl.a) : null, fcom: fl.sep ? G.mk(fl.b) : null,
        fl: { sep: fl.sep, nrm: fl.nrm, mid: fl.mid },
        seq: d.seq.map(it => it.type === 'mark' ? 'm:' + it.m.id : it.type === 'finish' ? 'finish:' + it.dir : it.type),
        kinds: ci.kinds, courseIds: ci.marks, courseSeq: ci.seq,
        B: g.B, O: g.O, originFallback: d.originFallback, roundR: g.roundR, lineLen: g.lineLen, legLen: g.legLen, remAfter: g.remAfter, zoneR: g.zoneR, DSU: g.DSU,
        cb: d.cb, nBoats: inst.boats.length,
        buildDraws: bd, totalDraws: rec.log.length, rand8: rec.log.slice(bd, bd + 8), aiSailNo: ai,
      });
    } catch (e) { out.push({ id: c.id, live: c.live, params: c.p, error: String(e && e.message || e) }); }
  }
  return out;
}

// scripted tracker scenarios for one course; every scenario starts a fresh race. Returns the geometry used and [{name, steps}].
function capTrack(tc) {
  const G = window.__gold;
  const U = KOS.U;
  const res = { id: tc.id, live: tc.live, params: tc.p, scenarios: [] };
  const vec = (a, r) => ({ x: Math.sin(a) * (r === undefined ? 1 : r), y: -Math.cos(a) * (r === undefined ? 1 : r) });
  const fresh = () => {
    const inst = G.open(tc);
    inst.state.phase = 'race'; // the tracker ignores everything before the gun
    return inst;
  };
  const st = inst => { const rc = inst.boat.rc; return { leg: rc.leg, started: !!rc.started, ocs: !!rc.ocs, finT: rc.finT, place: rc.place }; };
  const run = (name, setup, fn) => {
    const sc = { name, steps: [], error: null };
    try {
      const inst = fresh();
      if (setup) setup(inst);
      const d = inst.debug;
      const step = (op, args) => {
        let ret;
        if (op === 'walk') ret = d.walk(args.pts);
        else if (op === 'crossFinish') ret = d.crossFinish(args.x0, args.y0, args.x1, args.y1);
        else if (op === 'setLeg') d.setLeg(args.n);
        else if (op === 'dir') d.seq[d.seq.length - 1].dir = args.dir;
        else throw new Error('op ' + op);
        sc.steps.push({ op, args, ret: ret === undefined ? null : ret, state: st(inst) });
      };
      sc.init = { ocs: !!inst.boat.rc.ocs };
      fn(inst, step);
    } catch (e) { sc.error = String(e && e.message || e); }
    res.scenarios.push(sc);
  };
  // geometry of this course (read once from a fresh instance)
  let geo;
  {
    const inst = fresh(), d = inst.debug, g = d.__g, fl = d.fl;
    geo = { pin: G.mk(d.pin), com: G.mk(d.com), O: g.O, roundR: g.roundR, lineLen: g.lineLen, B: g.B, wd: U.rad(tc.p.windDeg),
      boatLen: inst.boat.len || (inst.boat.cls && inst.boat.cls.length) || (inst.boat.type && inst.boat.type.length) || null,
      seq: d.seq.map(it => it.type === 'mark' ? 'm:' + it.m.id : it.type === 'finish' ? 'finish:' + it.dir : it.type), startPos: { x: inst.boat.x, y: inst.boat.y }, hullHeading: inst.boat.heading,
      marks: d.marks.map(G.mk), fl: { sep: fl.sep, a: G.mk(fl.a), b: G.mk(fl.b), nrm: fl.nrm, mid: fl.mid } };
    geo.gates = d.seq.map(it => it.type === 'mark' && it.m.gate ? it.m.gate.map(G.mk).concat([G.mk(it.m)]) : null);
    if (!geo.boatLen) throw new Error('boat length not found');
  }
  res.geometry = geo;
  const wd = geo.wd, upv = vec(wd);
  const pinP = geo.pin, comP = geo.com, mid = { x: (pinP.x + comP.x) / 2, y: (pinP.y + comP.y) / 2 };
  const nrmS = (() => { let n = { x: -(comP.y - pinP.y), y: comP.x - pinP.x }; const l = Math.hypot(n.x, n.y); n = { x: n.x / l, y: n.y / l }; return n.x * upv.x + n.y * upv.y < 0 ? { x: -n.x, y: -n.y } : n; })();
  const onSide = (s, along) => ({ x: mid.x + nrmS.x * s + (comP.x - pinP.x) / geo.lineLen * along, y: mid.y + nrmS.y * s + (comP.y - pinP.y) / geo.lineLen * along });
  const L = geo.boatLen;
  const R = geo.roundR;
  const nSeq = geo.seq.length, finLeg = nSeq - 1;
  const markOf = (leg) => { const nm = geo.seq[leg]; if (!nm || nm.indexOf('m:') !== 0) return null; const id = nm.slice(2); return geo.marks.find(m => m.id === id) || (geo.gates[leg] && geo.gates[leg].find(m => m.id === id)); };
  // an arc around centre c (radius rad) from bearing a0, sweeping `sweep` radians (negative = port rounding = anticlockwise), n steps
  const arc = (c, a0, sweep, n, rad) => { const pts = []; for (let k = 0; k <= n; k++) { const a = a0 + sweep * k / n; const v = vec(a, rad); pts.push({ x: c.x + v.x, y: c.y + v.y }); } return pts; };
  const chunks = (pts, n) => { const o = []; for (let i = 0; i < pts.length; i += n) o.push(pts.slice(i, i + n)); return o; };
  const bearingTo = (c, p) => Math.atan2(p.x - c.x, -(p.y - c.y)); // bearing from c towards p (0 = north, clockwise)

  // ---- the start line
  const preP = onSide(-20, 0), postP = onSide(20, 0), preFar = onSide(-30, 0);
  const aroundPin = [onSide(-20, -geo.lineLen), onSide(20, -geo.lineLen)]; // out round the pin end, onto the course side, no crossing
  run('start-right-side', null, (inst, step) => {
    step('walk', { pts: [preP] });
    step('walk', { pts: [postP] }); // pre-start -> course side through the line: started, leg 1
  });
  run('start-wrong-side', null, (inst, step) => {
    step('walk', { pts: [preP] });
    step('walk', { pts: aroundPin }); // round the end: no crossing, still leg 0
    step('walk', { pts: [onSide(20, 0)] });
    step('walk', { pts: [preP] }); // course side -> pre-start: not a start
    step('walk', { pts: [onSide(20, 4)] }); // and now properly
  });
  // OCS: the gun found the boat over the line (placed there without tracking; ocs is set as signals() would)
  const ocsSetup = s0 => inst => { const q = onSide(s0, 0); inst.boat.x = q.x; inst.boat.y = q.y; inst.boat.rc.ocs = true; };
  run('start-ocs-and-return', ocsSetup(3), (inst, step) => {
    step('walk', { pts: [postP] }); // sailing on over the line while OCS: nothing counts
    step('walk', { pts: [onSide(0.1, 0)] }); // bow still over
    step('walk', { pts: [onSide(-0.1, 0)] }); // centre just back, hull not (the player's whole-hull rule)
    step('walk', { pts: [onSide(-L, 0)] }); // whole hull back: OCS cleared
    step('walk', { pts: [onSide(20, 3)] }); // and now a real start
  });
  run('start-ocs-far-return', ocsSetup(5), (inst, step) => {
    step('walk', { pts: [preFar] });
    step('walk', { pts: [onSide(10, 5)] });
  });
  // ---- each mark: port rounding (right), starboard rounding (wrong way), every gate mark
  for (let leg = 1; leg < finLeg; leg++) {
    const m = markOf(leg);
    if (!m) continue;
    const base = 'leg' + leg + '-' + m.id;
    const prevPt = markOf(leg - 1) || mid;
    const approach = bearingTo(m, prevPt);
    if (m.gate) {
      const marksG = geo.gates[leg].filter(g => g.id !== m.id);
      for (const gk of marksG) {
        const a0 = bearingTo(gk, mid);
        const sw = (gk.round === 'port' ? -1 : 1) * 5.2;
        const go = (nm, sweep, n, rad) => run(base + '-gate-' + gk.id + nm, null, (inst, step) => { step('setLeg', { n: leg }); chunks(arc(gk, a0, sweep, n, rad), 9).forEach(pts => step('walk', { pts })); });
        go('-right', sw, 24, 0.5 * R);
        go('-wrong', -sw, 24, 0.5 * R);
        go('-short', sw * 0.3, 8, 0.5 * R); // not enough winding
        go('-wide', sw, 24, 1.6 * R); // outside roundR
      }
    } else {
      const go = (nm, sweep, n, rad) => run(base + nm, null, (inst, step) => { step('setLeg', { n: leg }); chunks(arc(m, approach, sweep, n, rad), 9).forEach(pts => step('walk', { pts })); });
      go('-port', -5.2, 24, 0.5 * R);
      go('-wrong-way', 5.2, 24, 0.5 * R);
      go('-port-short', -1.2, 8, 0.5 * R);
      go('-port-wide', -5.2, 24, 1.6 * R);
      // wrong way first (the tip), then the right way round: the winding is cumulative, so what the tracker does with a reversal is part of the truth
      run(base + '-wrong-then-port', null, (inst, step) => {
        step('setLeg', { n: leg });
        chunks(arc(m, approach, 5.2, 24, 0.5 * R), 9).forEach(pts => step('walk', { pts }));
        chunks(arc(m, approach + 5.2, -10.4, 48, 0.5 * R), 12).forEach(pts => step('walk', { pts }));
      });
    }
  }
  // ---- the finish: natural direction, then forced the other way and 'any' (the real seq item's dir is overwritten in place)
  const F = geo.fl, fm = F.mid, fnrm = F.nrm, fa = F.a, fb = F.b;
  const flen = Math.hypot(fb.x - fa.x, fb.y - fa.y), fdir = { x: (fb.x - fa.x) / flen, y: (fb.y - fa.y) / flen };
  const fp = (s, along) => ({ x: fm.x + fnrm.x * s + fdir.x * (along || 0), y: fm.y + fnrm.y * s + fdir.y * (along || 0) });
  const cross = (step, from, to) => step('crossFinish', { x0: from.x, y0: from.y, x1: to.x, y1: to.y });
  const natural = geo.seq[finLeg].slice('finish:'.length);
  for (const dirName of [natural, natural === 'down' ? 'up' : 'down', 'any']) {
    const forced = dirName !== natural;
    const tag = 'finish-' + dirName + (forced ? '-forced' : '-natural');
    run(tag + '-from-course-side', null, (inst, step) => { if (forced) step('dir', { dir: dirName }); step('setLeg', { n: finLeg }); cross(step, fp(15, 3), fp(-15, 3)); });
    run(tag + '-from-start-side', null, (inst, step) => { if (forced) step('dir', { dir: dirName }); step('setLeg', { n: finLeg }); cross(step, fp(-15, -3), fp(15, -3)); });
    run(tag + '-wrong-then-right', null, (inst, step) => {
      if (forced) step('dir', { dir: dirName });
      step('setLeg', { n: finLeg });
      const A = fp(15, 3), B2 = fp(-15, 3);
      if (dirName === 'down') { cross(step, B2, A); cross(step, A, B2); } else if (dirName === 'up') { cross(step, A, B2); cross(step, B2, A); } else { cross(step, A, B2); }
    });
  }
  run('finish-miss-beside-line', null, (inst, step) => { step('setLeg', { n: finLeg }); cross(step, fp(15, flen), fp(-15, flen)); });
  run('finish-before-marks-ignored', null, (inst, step) => { cross(step, fp(15, 3), fp(-15, 3)); }); // leg 0: a finish crossing means nothing
  // ---- ONE call that sails the whole course: start, port-round every mark (the port mark at a gate), finish
  run('full-course-single-call', null, (inst, step) => {
    const pts = [preP, postP];
    let from = mid;
    for (let leg = 1; leg < finLeg; leg++) {
      let m = markOf(leg);
      if (!m) continue;
      if (m.gate) m = geo.gates[leg].find(g => g.round === 'port');
      arc(m, bearingTo(m, from), -5.2, 24, 0.5 * R).forEach(q => pts.push(q));
      from = m;
    }
    const down = natural === 'down';
    pts.push(down ? fp(15, 3) : fp(-15, 3), down ? fp(-15, 3) : fp(15, 3));
    step('walk', { pts });
  });
  run('finish-then-more-walk', null, (inst, step) => { // a finished boat ignores further tracking
    const down = natural === 'down';
    step('setLeg', { n: finLeg });
    step('walk', { pts: [down ? fp(15, 3) : fp(-15, 3), down ? fp(-15, 3) : fp(15, 3)] });
    step('walk', { pts: [down ? fp(15, 3) : fp(-15, 3), down ? fp(-15, 3) : fp(15, 3)] });
    step('setLeg', { n: 1 });
  });
  return res;
}

// ---------------------------------------------------------------------------------------------------- driver
const line = o => JSON.stringify(o);

async function main() {
  const web = await serve({
    port: 0,
    transform(rel, buf) {
      if (rel !== 'js/modes/race.js') return null;
      const anchor = 'get seq() { return seq; }, get originFallback()';
      const s = buf.toString('utf8');
      if (!s.includes(anchor)) throw new Error('race.js: debug anchor not found, update capture-racecourse-golden.js');
      return Buffer.from(s.replace(anchor, 'get __g() { return { B, O, roundR, lineLen, legLen, remAfter, zoneR, DSU }; }, ' + anchor), 'utf8');
    },
  });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const cases = buildCases();
  const golden = {}, track = {};
  let errs = 0;
  for (const variant of ['true', 'legacy']) {
    const ctx = await browser.newContext({ viewport: { width: 900, height: 700 }, serviceWorkers: 'block' });
    const page = await ctx.newPage();
    page.on('pageerror', e => { errs++; console.error('PAGEERR', e.message); });
    page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) { errs++; console.error('CONSOLE', m.text()); } });
    await page.goto(web.url + '?world=' + variant + SEA0);
    await page.waitForFunction(() => window.KOS && KOS.modesReady && KOS.App && KOS.MPStatus, null, { timeout: 30000 });
    await page.evaluate(() => { KOS.Storage.saveProfile({ name: 'Gold', sailNo: '7', avatar: null }); KOS.Storage.saveSettings({ sound: false, music: false, reducedMotion: true, unlockAll: true, assist: 'easy' }); });
    await page.evaluate(() => KOS.MPStatus.load());
    await page.evaluate(PAGE_LIB);
    const out = [];
    for (let i = 0; i < cases.length; i += 20) out.push(...await page.evaluate(`(${capCases.toString()})(${JSON.stringify(cases.slice(i, i + 20))})`));
    const bad = out.filter(c => c.error);
    if (bad.length) { errs += bad.length; console.error(variant + ': ' + bad.length + ' case errors, first: ' + bad[0].id + ' -> ' + bad[0].error); }
    golden[variant] = out;
    const tr = [];
    for (const tc of TRACK_COURSES) tr.push(await page.evaluate(`(${capTrack.toString()})(${JSON.stringify(tc)})`));
    const tbad = tr.reduce((n, t) => n + t.scenarios.filter(s => s.error).length, 0);
    if (tbad) { errs += tbad; console.error(variant + ': ' + tbad + ' scenario errors, first: ' + JSON.stringify(tr.map(t => t.scenarios.find(s => s.error)).find(Boolean))); }
    track[variant] = tr;
    console.log(variant + ': ' + out.length + ' course cases; tracker scenarios ' + tr.map(t => t.id + ':' + t.scenarios.length).join(' '));
    await ctx.close();
  }
  await browser.close();
  await web.close();
  if (errs) { console.error('capture had ' + errs + ' errors, not writing fixtures'); process.exit(1); }
  fs.mkdirSync(OUT, { recursive: true });
  const note = 'Captured from the UNMODIFIED js/modes/race.js by tools/capture-racecourse-golden.js. Do not edit by hand.';
  const gfile = path.join(OUT, 'racecourse-golden.json'), tfile = path.join(OUT, 'racetrack-golden.json');
  const head = { note, schema: 1, base: BASE, values: VALUES, liveKeys: LIVE_KEYS };
  fs.writeFileSync(gfile, '{\n' + Object.keys(head).map(k => JSON.stringify(k) + ': ' + line(head[k]) + ',\n').join('') + '"variants": {\n' +
    Object.keys(golden).map(v => JSON.stringify(v) + ': [\n' + golden[v].map(line).join(',\n') + '\n]').join(',\n') + '\n}\n}\n');
  fs.writeFileSync(tfile, '{\n"note": ' + JSON.stringify(note) + ',\n"schema": 1,\n"variants": {\n' +
    Object.keys(track).map(v => JSON.stringify(v) + ': [\n' + track[v].map(line).join(',\n') + '\n]').join(',\n') + '\n}\n}\n');
  console.log('wrote ' + gfile + ' and ' + tfile + ' (' + cases.length + ' cases per map variant)');
}
main().catch(e => { console.error(e); process.exit(1); });
