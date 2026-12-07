// KØS SEJL — node tools/test-racecourse.js
// KOS.RaceCourse.build() (js/core/racecourse.js) against tools/fixtures/racecourse-golden.json, which tools/capture-racecourse-golden.js
// recorded from the UNMODIFIED race.js in headless Chrome (view-3d spec 6.3). Numbers within 1e-9, ids / kinds / order exact, plus the
// number of rand() draws the build used and the first 8 draws after it (the names shuffle then the AI draws continue the same stream).
// routeTime: the real KOS.SailMode.routeTime. js/modes/sail.js loads in node with a stub KOS.Modes (it only registers itself), so the
// test uses the very function race.js passes in the browser; the golden B values prove it is the same (a 1.5 m/s fallback gives other B).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const ROOT = path.resolve(__dirname, '..');
delete process.env.KOS_WORLD;
const KOS = require('./harness').load();
KOS.Modes = KOS.Modes || { register() {} };
if (!KOS.SailMode) vm.runInThisContext(fs.readFileSync(path.join(ROOT, 'js/modes/sail.js'), 'utf8'), { filename: 'js/modes/sail.js' });
const U = KOS.U, W = KOS.World;
const gold = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/fixtures/racecourse-golden.json'), 'utf8'));

let pass = 0, fail = 0;
const failures = [];
function test(name, fn) {
  try { fn(); pass++; process.stdout.write('.'); } catch (e) { fail++; failures.push(name + '\n    ' + (e && e.message || e)); process.stdout.write('F'); }
}
const EPS = 1e-9;
function same(a, b, where) {
  if (typeof a === 'number' && typeof b === 'number') { if (!(Math.abs(a - b) <= EPS)) throw new Error(where + ': ' + a + ' vs ' + b); return; }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) throw new Error(where + ': array ' + JSON.stringify(a) + ' vs ' + JSON.stringify(b));
    a.forEach((v, i) => same(v, b[i], where + '[' + i + ']')); return;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const ka = Object.keys(a).sort(), kb = Object.keys(b).sort();
    if (ka.join() !== kb.join()) throw new Error(where + ': keys ' + ka + ' vs ' + kb);
    ka.forEach(k => same(a[k], b[k], where + '.' + k)); return;
  }
  if (a !== b) throw new Error(where + ': ' + JSON.stringify(a) + ' vs ' + JSON.stringify(b));
}
const mk = m => ({ id: m.id, kind: m.kind, label: m.label === undefined ? null : m.label, round: m.round === undefined ? null : m.round, x: m.x, y: m.y, r: m.r,
  gate: m.gate ? m.gate.map(g => g.id) : null, upwind: !!m.upwind, heading: m.heading === undefined ? null : m.heading, line: !!m.line, start: !!m.start });

// the same race params race.js assembles (defaults + the activity's params); a live room's gust/shift are 0 in the capture
function runCase(c) {
  const p = c.params;
  const P = Object.assign({ series: 'opti', race: 1, races: 1, venue: 'sound', course: 'wl', laps: 1, fleet: 5, windDeg: 220, windKn: 8, gust: 0.4, shift: 0.3, bias: 0, targetS: 160, seed: 7 },
    { series: p.boat, venue: p.venue, course: p.course, laps: p.laps, fleet: p.fleet, windDeg: p.windDeg, windKn: p.windKn, gust: c.live ? 0 : 0.4, shift: c.live ? 0 : 0.3, bias: p.bias, targetS: p.targetS, seed: p.seed });
  const venue = W.get(P.venue || 'sound');
  const raw = U.rng((P.seed || 1) * 7919 + 3);
  let draws = 0;
  const rand = () => { draws++; return raw(); };
  const cls = KOS.Boats.get(p.boat);
  const nBoats = c.live ? Math.max(1, p.fleet) : P.fleet + 1;
  const wd = U.rad(P.windDeg);
  const course = KOS.RaceCourse.build({ P, cls, venue, rand, live: c.live, nBoats, wd, world: W, routeTime: KOS.SailMode.routeTime });
  const buildDraws = draws;
  const rand8 = []; for (let i = 0; i < 8; i++) rand8.push(rand());
  return { course, cls, buildDraws, rand8 };
}
function compare(c) {
  const { course: C, cls, buildDraws, rand8 } = runCase(c);
  const id = c.id;
  const fl = C.FL;
  const seqMarks = [];
  C.seq.forEach(it => { if (it.type === 'mark' && !C.marks.includes(it.m) && !seqMarks.some(m => m.id === it.m.id)) seqMarks.push(mk(it.m)); });
  const got = {
    marks: C.marks.map(mk), seqMarks, pin: mk(C.pin), com: mk(C.com), fpin: fl.sep ? mk(fl.a) : null, fcom: fl.sep ? mk(fl.b) : null,
    fl: { sep: fl.sep, nrm: fl.nrm, mid: fl.mid },
    seq: C.seq.map(it => it.type === 'mark' ? 'm:' + it.m.id : it.type === 'finish' ? 'finish:' + it.dir : it.type),
    kinds: C.info().kinds, courseIds: C.info().marks, courseSeq: C.info().seq,
    B: C.B, O: C.O, originFallback: C.originFallback, roundR: C.roundR, lineLen: C.lineLen, legLen: C.legLen, remAfter: C.remAfter, zoneR: 3 * cls.length, DSU: C.DSU,
    buildDraws, rand8,
  };
  for (const k of Object.keys(got)) same(got[k], c[k], id + ' ' + k);
}

for (const variant of ['true', 'legacy']) {
  const cases = gold.variants[variant];
  test(variant + ': golden has cases and none errored', () => {
    if (!cases || cases.length < 300) throw new Error('only ' + (cases && cases.length) + ' cases');
    const bad = cases.filter(c => c.error); if (bad.length) throw new Error(bad.length + ' errored: ' + bad[0].error);
  });
  test(variant + ': build() equals the golden course for all ' + (cases ? cases.length : 0) + ' cases', () => {
    W.use(variant);
    try {
      const errs = [];
      for (const c of cases) { try { compare(c); } catch (e) { errs.push(e.message); if (errs.length >= 5) break; } }
      if (errs.length) throw new Error(errs.length + '+ cases differ, first: ' + errs.join(' | '));
    } finally { W.use('legacy'); }
  });
}
test('routeTime is required (no silent 1.5 m/s fallback in the module)', () => {
  const P = { course: 'wl', laps: 1, windKn: 8, targetS: 160, venue: 'sound', seed: 1, bias: 0 };
  let thrown = false;
  try { KOS.RaceCourse.build({ P, cls: KOS.Boats.get('opti'), venue: W.get('sound'), rand: U.rng(1), live: false, nBoats: 6, wd: 0, world: W }); } catch (e) { thrown = /routeTime/.test(e.message); }
  if (!thrown) throw new Error('build() without routeTime must throw');
});
test('targetBeat overrides the fitted beat length', () => {
  const P = { course: 'wl', laps: 1, windKn: 8, targetS: 160, venue: 'sound', seed: 1, bias: 0 };
  const C = KOS.RaceCourse.build({ P, cls: KOS.Boats.get('opti'), venue: W.get('sound'), rand: U.rng(1), live: false, nBoats: 6, wd: 0, world: W, targetBeat: 123, routeTime: KOS.SailMode.routeTime });
  if (C.B !== 123) throw new Error('B ' + C.B);
});
test('racecourse.js has no UI, audio, DOM or scene reference', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/core/racecourse.js'), 'utf8').split('\n').filter(l => !/^\s*\/\//.test(l) && !/typeof window/.test(l)).join('\n'); // comments and the IIFE's global lookup are fine
  for (const re of [/KOS\.UI\b/, /KOS\.Audio\b/, /\bdocument\b/, /\bwindow\b/, /\bhost\b/, /\bscene\b/i, /KOS\.World\b/, /KOS\.SailMode\b/]) {
    if (re.test(src)) throw new Error('racecourse.js mentions ' + re);
  }
});
test('race.js builds its course through KOS.RaceCourse', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/modes/race.js'), 'utf8');
  if (!/KOS\.RaceCourse\.build\(/.test(src)) throw new Error('no build call');
  if (/function dsuLay|const LAY =|function coursePts/.test(src)) throw new Error('geometry still in race.js');
});

// ---- tracker: the S1 racetrack-golden walks replayed in node against KOS.RaceCourse.tracker (the old debug.walk/crossFinish/setLeg path)
const tgold = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/fixtures/racetrack-golden.json'), 'utf8'));
// what race.js does for the events a walk can produce: finished() (finT = raceT, place = order of finishing); the sound/tip effects are not state
function replay(tc, sc) {
  const c = { id: tc.id, live: tc.live, params: tc.params };
  const { course } = runCase(c);
  const g = tc.geometry;
  const tr = KOS.RaceCourse.tracker(course, { TAU: Math.PI * 2 });
  const me = { x: g.startPos.x, y: g.startPos.y, heading: g.hullHeading, rc: tr.mkRc() };
  me.rc.ocs = !!(sc.init && sc.init.ocs);
  const upv = { x: Math.sin(g.wd), y: -Math.cos(g.wd) };
  let nrmS = { x: -(g.com.y - g.pin.y), y: g.com.x - g.pin.x }; { const l = Math.hypot(nrmS.x, nrmS.y); nrmS = { x: nrmS.x / l, y: nrmS.y / l }; if (nrmS.x * upv.x + nrmS.y * upv.y < 0) nrmS = { x: -nrmS.x, y: -nrmS.y }; }
  const mid = { x: (g.pin.x + g.com.x) / 2, y: (g.pin.y + g.com.y) / 2 };
  const ocsAt = s => { me.x = mid.x + nrmS.x * s; me.y = mid.y + nrmS.y * s; };
  if (sc.name === 'start-ocs-and-return') ocsAt(3); else if (sc.name === 'start-ocs-far-return') ocsAt(5);
  const fin = [];
  const raceT = 0;
  const ctx = { phase: 'race', raceT, watch: false, live: !!tc.live, hasAutopilot: () => false, helmLeg: () => null, helmFinished: () => false, isMe: b => b === me, meOnlyHullTest: b => b === me };
  const seen = [];
  const track = (px, py) => {
    const ev = tr.track(me, px, py, ctx);
    for (const e of ev) { seen.push(e.type); if (e.type === 'finishLine') { me.rc.byLine = e.byLine; me.rc.finT = raceT; fin.push(me); me.rc.place = fin.length; } }
  };
  const out = [];
  for (const st of sc.steps) {
    let ret = null;
    if (st.op === 'walk') { for (const q of st.args.pts) { const px = me.x, py = me.y; me.x = q.x; me.y = q.y; track(px, py); } ret = me.rc.leg; }
    else if (st.op === 'crossFinish') { const a = st.args, px = me.x, py = me.y; me.x = a.x1; me.y = a.y1; track(a.x0, a.y0); me.x = px; me.y = py; ret = me.rc.finT != null; }
    else if (st.op === 'setLeg') tr.setLeg(me, st.args.n);
    else if (st.op === 'dir') course.seq[course.seq.length - 1].dir = st.args.dir;
    else throw new Error('op ' + st.op);
    const rc = me.rc;
    out.push({ ret, state: { leg: rc.leg, started: !!rc.started, ocs: !!rc.ocs, finT: rc.finT, place: rc.place } });
  }
  return { out, seen };
}
for (const variant of ['true', 'legacy']) {
  const tcs = tgold.variants[variant];
  test(variant + ': tracker walks equal the golden (' + (tcs ? tcs.reduce((n, t) => n + t.scenarios.length, 0) : 0) + ' scenarios, incl. the single finishing call)', () => {
    if (!tcs || tcs.length < 5) throw new Error('no tracker golden');
    W.use(variant);
    const all = new Set();
    try {
      let steps = 0;
      for (const tc of tcs) {
        for (const sc of tc.scenarios) {
          if (sc.error) throw new Error(tc.id + ' ' + sc.name + ' errored in the golden: ' + sc.error);
          const { out, seen } = replay(tc, sc);
          seen.forEach(s => all.add(s));
          sc.steps.forEach((st, i) => { steps++; same(out[i].ret, st.ret, tc.id + ' ' + sc.name + ' #' + i + ' ret'); same(out[i].state, st.state, tc.id + ' ' + sc.name + ' #' + i + ' state'); });
        }
      }
      for (const need of ['started', 'leg', 'ocsBack', 'markRounded', 'wrongSide', 'finishLine', 'wrongFinish']) if (!all.has(need)) throw new Error('walks never produced a ' + need + ' event');
      if (steps < 500) throw new Error('only ' + steps + ' steps');
    } finally { W.use('legacy'); }
  });
}
test('tracker: the single finishing call yields markRounded events then finishLine, in order, and nothing after the finish', () => {
  W.use('true');
  try {
    const tc = tgold.variants.true.find(t => t.id === 'off-wl1'), sc = tc.scenarios.find(s => s.name === 'full-course-single-call');
    const { seen, out } = replay(tc, sc);
    const iFin = seen.indexOf('finishLine');
    if (iFin < 0 || seen.lastIndexOf('markRounded') > iFin || seen.indexOf('started') > seen.indexOf('markRounded')) throw new Error(seen.join());
    if (seen.slice(iFin + 1).some(x => x !== 'finishLine' && x !== 'wrongFinish') || out[out.length - 1].state.place !== 1) throw new Error('after finish: ' + seen.slice(iFin).join());
  } finally { W.use('legacy'); }
});
test('tracker: trust-the-helm and helm-judged finish go through ctx callbacks', () => {
  const { course } = runCase(tgold.variants.legacy[0] ? { id: 'x', live: false, params: tgold.variants.legacy[0].params } : null);
  const tr = KOS.RaceCourse.tracker(course);
  const b = { x: course.mid.x, y: course.mid.y + 30, heading: 0, rc: tr.mkRc(), plan: { leg: 0 } };
  const base = { phase: 'race', raceT: 5, watch: false, live: false, hasAutopilot: () => false, isMe: () => false, meOnlyHullTest: () => false, helmFinished: () => false };
  let ev = tr.track(b, b.x, b.y + 1, Object.assign({}, base, { helmLeg: () => 2 }));
  if (b.rc.leg !== 2 || b.plan.leg !== 2 || !b.rc.started || b.rc.startT !== 5 || ev.length !== 1 || ev[0].type !== 'leg') throw new Error('trust helm: ' + JSON.stringify([b.rc.leg, ev.map(e => e.type)]));
  tr.setLeg(b, course.seq.length - 1);
  ev = tr.track(b, b.x, b.y, Object.assign({}, base, { helmLeg: () => null, helmFinished: () => true }));
  if (ev.length !== 1 || ev[0].type !== 'finishLine' || ev[0].byLine !== false) throw new Error('helm finish: ' + JSON.stringify(ev.map(e => e.type)));
  const pre = tr.track(b, b.x, b.y, Object.assign({}, base, { helmLeg: () => null, phase: "pre" }));
  if (pre.length) throw new Error('events before the gun');
});
// ---- rank() against a brute-force recomputation
test('rank() equals a brute-force recomputation (offline and live, finished boats, penalties, ocs)', () => {
  const { course: C } = runCase({ id: 'r', live: false, params: { boat: 'opti', venue: 'sound', course: 'wl', laps: 2, fleet: 8, windDeg: 220, windKn: 8, targetS: 160, seed: 3, bias: 0 } });
  const TAU = Math.PI * 2, tr = KOS.RaceCourse.tracker(C, { TAU });
  const rng = U.rng(99);
  for (let trial = 0; trial < 200; trial++) {
    const live = trial % 2 === 1;
    const boats = [];
    for (let i = 0; i < 9; i++) {
      const rc = tr.mkRc();
      rc.leg = Math.floor(rng() * C.seq.length);
      if (rng() < 0.2) rc.ocs = true;
      if (rng() < 0.2) rc.pen = { need: TAU * 2, acc: rng() * 3 };
      if (rng() < 0.15) { rc.finT = rng() * 300; rc.place = 1 + Math.floor(rng() * 9); }
      boats.push({ id: i, x: C.mid.x + (rng() - 0.5) * 2000, y: C.mid.y + (rng() - 0.5) * 2000, rc });
    }
    const before = boats.slice();
    const rems = boats.map(b => {
      const rc = b.rc;
      if (rc.finT != null) return live ? -1e6 + rc.finT : -1e6 + rc.place;
      const it = C.seq[rc.leg];
      const tgt = it.type === 'start' ? C.mid : it.type === 'finish' ? C.FL.mid : it.m;
      let d = Math.hypot(b.x - tgt.x, b.y - tgt.y) + (it.type === 'start' && rc.ocs ? 50 : 0);
      let rest = 0; for (let k = rc.leg + 1; k < C.seq.length; k++) { const a = C.seq[k - 1], z = C.seq[k]; const pa = a.type === 'mark' ? a.m : a.type === 'finish' ? C.FL.mid : C.mid, pz = z.type === 'mark' ? z.m : z.type === 'finish' ? C.FL.mid : C.mid; rest += Math.hypot(pa.x - pz.x, pa.y - pz.y); }
      return d + rest + (rc.pen ? (rc.pen.need - Math.abs(rc.pen.acc)) / TAU * 3 * C.L : 0);
    });
    const finBefore = boats.map(b => b.rc.finT != null), placeBefore = boats.map(b => b.rc.place);
    const order = tr.rank(boats, { live });
    boats.forEach((b, i) => { if (Math.abs(b.rc.rem - rems[i]) > 1e-6) throw new Error('rem ' + b.rc.rem + ' vs ' + rems[i]); });
    const exp = boats.map((b, i) => ({ b, i })).sort((p, q) => rems[p.i] - rems[q.i] || p.i - q.i);
    exp.forEach((e, k) => { if (order[k] !== e.b) throw new Error('order differs at ' + k); });
    boats.forEach((b, i) => { const place = 1 + rems.filter((r, j) => r < rems[i] || (r === rems[i] && j < i)).length; const want = live || !finBefore[i] ? place : placeBefore[i]; if (b.rc.place !== want) throw new Error('place ' + b.rc.place + ' vs ' + want); });
    boats.forEach((b, i) => { if (b !== before[i]) throw new Error('input array reordered'); });
  }
});
test('race.js drives the tracker (no inline track/rank arithmetic left)', () => {
  const src = fs.readFileSync(path.join(ROOT, 'js/modes/race.js'), 'utf8');
  if (!/RaceCourse\.tracker\(/.test(src) || !/tracker\.track\(/.test(src) || !/tracker\.rank\(/.test(src)) throw new Error('tracker not used');
  if (/winding number of the bearing|U\.segCross\(px, py/.test(src)) throw new Error('track arithmetic still in race.js');
});

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (failures.length) { console.log(failures.join('\n')); process.exit(1); }
