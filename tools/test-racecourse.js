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

console.log('\n' + pass + ' passed, ' + fail + ' failed');
if (failures.length) { console.log(failures.join('\n')); process.exit(1); }
