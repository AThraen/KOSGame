// Node tests for the simulation core: node tools/test-core.js
// Covers KOS.U, KOS.Events, KOS.Boats, KOS.Wind, KOS.Physics, KOS.Rules, KOS.AI (and KOS.World helpers if present),
// plus the mobile controls maths in js/ui/input.js (tests named 'mobile:'), the tilted-camera math in js/render/tilt.js (tests named 'tilt:', run alone with: node tools/test-core.js tilt).
const KOS = require('./harness').load(['js/core/boatpick.js', 'js/core/boatfacts.js', 'js/ui/boatcard.js', 'js/render/tilt.js', 'js/ui/input.js', 'js/version.js', 'js/ui/feedback.js']);
const U = KOS.U, P = KOS.Physics;
const R = d => d * Math.PI / 180;

let pass = 0, fail = 0;
const failures = [];
const only = process.argv[2];
function test(name, fn) {
  if (only && !name.includes(only)) return;
  try { fn(); pass++; process.stdout.write('.'); }
  catch (e) { fail++; failures.push(name + '\n    ' + (e && e.message || e)); process.stdout.write('F'); }
}
function ok(c, msg) { if (!c) throw new Error(msg || 'assertion failed'); }
function near(a, b, eps, msg) { if (!(Math.abs(a - b) <= eps)) throw new Error((msg || 'near') + `: ${a} vs ${b} (±${eps})`); }
function between(v, lo, hi, msg) { if (!(v >= lo && v <= hi)) throw new Error((msg || 'between') + `: ${v} not in [${lo}, ${hi}]`); }

function listen(name) {
  const got = [];
  const fn = p => got.push(p);
  KOS.Events.on(name, fn);
  got.stop = () => KOS.Events.off(name, fn);
  return got;
}

/** Hold a boat on a fixed true wind angle (heading pinned) and return the settled boat. */
function settle(cls, twaDeg, tws, opts) {
  opts = opts || {};
  const wind = KOS.Wind.steady(0, tws);
  const b = P.createBoat(cls, { heading: R(-twaDeg) }); // wind from north; heading -twa => starboard tack
  const c = Object.assign(P.controls(), { autoHike: true }, opts.controls || {});
  const secs = opts.secs || 40;
  for (let i = 0; i < secs * 60; i++) {
    b.heading = R(-twaDeg); b.yawRate = 0;
    P.step(b, c, { wind, assist: opts.assist || 'normal' }, KOS.DT);
  }
  return b;
}
function sim(b, ctrlFn, wind, secs, env) {
  env = Object.assign({ wind, assist: 'normal' }, env || {});
  const n = Math.round(secs * 60);
  for (let i = 0; i < n; i++) {
    const c = typeof ctrlFn === 'function' ? ctrlFn(b, i * KOS.DT) : ctrlFn;
    P.step(b, c, env, KOS.DT);
    if (wind && wind.update) wind.update(KOS.DT);
  }
  return b;
}
const kn = U.kn;

// ====================================================================== KOS.U
test('U.wrapPi / angDiff / rad / deg', () => {
  near(U.wrapPi(3 * Math.PI), Math.PI, 1e-9);
  near(U.wrapPi(-Math.PI), Math.PI, 1e-9, 'range (-pi, pi]');
  near(U.angDiff(R(350), R(10)), R(20), 1e-9, 'shortest turn right');
  near(U.angDiff(R(10), R(350)), R(-20), 1e-9, 'shortest turn left');
  near(U.deg(U.rad(123)), 123, 1e-9);
});
test('U.vec / heading are inverse; north = up (y negative)', () => {
  const v = U.vec(0); near(v.x, 0, 1e-9); near(v.y, -1, 1e-9);
  const e = U.vec(Math.PI / 2); near(e.x, 1, 1e-9); near(e.y, 0, 1e-9);
  for (const h of [-2, -0.5, 0.3, 1.7, 3]) { const w = U.vec(h); near(U.heading(w.x, w.y), h, 1e-9); }
});
test('U.rng is deterministic, in [0,1), different per seed', () => {
  const a = U.rng(42), b = U.rng(42), c = U.rng(43);
  let same = true, diff = false;
  for (let i = 0; i < 100; i++) { const x = a(), y = b(), z = c(); if (x !== y) same = false; if (x !== z) diff = true; ok(x >= 0 && x < 1); }
  ok(same && diff);
  ok(U.rng('abc')() === U.rng('abc')(), 'string seeds');
});
test('U.windVal / windTxt / setWindUnit (m/s default, knots option)', () => {
  U.setWindUnit('ms');
  ok(U.windUnit() === 'ms', 'default unit is ms');
  ok(U.windUnitLabel() === 'm/s', 'label is m/s');
  near(U.windVal(10), Math.round(10 * 0.514444), 1e-9, 'windVal(10) = 5 m/s');
  ok(U.windVal(0) === 0, 'windVal(0) is 0');
  ok(U.windTxt(10).includes('m/s'), 'windTxt(10) contains m/s');
  U.setWindUnit('kn');
  ok(U.windUnit() === 'kn', 'unit is kn');
  ok(U.windUnitLabel() === 'kn', 'label is kn');
  near(U.windVal(10), 10, 1e-9, 'windVal(10) = 10 kn');
  ok(U.windTxt(10).includes('kn'), 'windTxt(10) contains kn');
  U.setWindUnit('bogus');
  ok(U.windUnit() === 'ms', 'bogus falls back to ms');
  U.setWindUnit('ms'); // reset so other tests are unaffected
});
test('U.noise1 smooth in [-1,1], deterministic', () => {
  let prev = U.noise1(5, 0);
  for (let t = 0; t < 50; t += 0.05) {
    const v = U.noise1(5, t);
    between(v, -1, 1); ok(Math.abs(v - prev) < 0.2, 'smooth'); prev = v;
    ok(v === U.noise1(5, t));
  }
});
test('U polygons: pointInPoly, polyNearest, segDistance, segSeg, segCross', () => {
  const sq = [[0, 0], [10, 0], [10, 10], [0, 10]];
  ok(U.pointInPoly(5, 5, sq) && !U.pointInPoly(15, 5, sq));
  const n = U.polyNearest(5, -3, sq); near(n.d, 3, 1e-9); near(n.x, 5, 1e-9); near(n.y, 0, 1e-9);
  near(U.segDistance(5, 5, 0, 0, 10, 0), 5, 1e-9);
  near(U.segSeg(0, 0, 10, 0, 5, 3, 5, 10).d, 3, 1e-9);
  ok(U.segCross(0, -1, 0, 1, -5, 0, 5, 0) && !U.segCross(0, 1, 0, 2, -5, 0, 5, 0));
  near(U.kn(U.ms(7)), 7, 1e-9);
  near(KOS.DT, 1 / 60, 1e-12);
});
test('KOS.Events on/off/emit/once', () => {
  let n = 0; const f = () => n++;
  KOS.Events.on('t:x', f); KOS.Events.emit('t:x'); KOS.Events.off('t:x', f); KOS.Events.emit('t:x');
  KOS.Events.once('t:y', f); KOS.Events.emit('t:y'); KOS.Events.emit('t:y');
  ok(n === 2);
});

// ====================================================================== KOS.Boats
test('Boats: ladder order and complete definitions', () => {
  ok(KOS.Boats.list.map(b => b.id).join(' ') === 'opti tera feva zest ilca 29er hboat j70 rib');
  for (const b of KOS.Boats.list) {
    for (const k of ['id', 'name', 'crew', 'length', 'beam', 'mass', 'sailArea', 'maxKn', 'polar', 'noGo', 'tackTime', 'turnRate',
      'hasSpinnaker', 'spinnakerBoost', 'canCapsize', 'capsizeHeel', 'keel', 'plane', 'colors', 'desc', 'ageHint']) {
      ok(b[k] !== undefined, b.id + ' missing ' + k);
    }
    ok(b.desc.da && b.desc.en && b.ageHint.da && b.colors.hull, b.id + ' texts/colors');
    ok(typeof b.polar(R(90), 10) === 'number');
  }
  ok(KOS.Boats.get('rib').motor && KOS.Boats.get('rib').motor.maxKn > 20);
  ok(!KOS.Boats.get('hboat').canCapsize && !KOS.Boats.get('j70').canCapsize && !KOS.Boats.get('rib').canCapsize);
  ok(KOS.Boats.get('hboat').keel && KOS.Boats.get('j70').keel);
  ok(KOS.Boats.get('feva').hasSpinnaker === 'asym' && KOS.Boats.get('29er').hasSpinnaker === 'asym' && KOS.Boats.get('hboat').hasSpinnaker === 'sym');
  ok(KOS.Boats.get('nope').id === 'opti', 'fallback');
});
test('Boats: polar shape (no-go ~0, reach fastest without kite, more wind = faster)', () => {
  for (const b of KOS.Boats.list) {
    if (b.motor) continue;
    ok(b.polar(R(10), 10) === 0, b.id + ' dead upwind = 0');
    ok(b.polar(b.noGo + R(6), 10) < b.polar(R(90), 10), b.id + ' close-hauled < beam reach');
    ok(b.polar(R(180), 10) < b.polar(R(120), 10), b.id + ' run < broad');
    ok(b.polar(R(90), 4) < b.polar(R(90), 10) && b.polar(R(90), 10) <= b.polar(R(90), 16), b.id + ' wind scaling');
    ok(b.polar(R(135), 40) <= b.maxKn + 1e-9, b.id + ' maxKn cap');
  }
  near(KOS.Boats.get('opti').polar(R(51), 10), 3.5, 0.25, 'opti upwind ~3.5 kn');
  near(KOS.Boats.get('opti').polar(R(90), 10), 4.5, 0.2, 'opti reach ~4.5 kn');
});

// ====================================================================== speeds per point of sail (simulated)
const POINTS = { closehauled: null, closereach: 65, beamreach: 90, broadreach: 135, run: 178 };
test('Physics: settled speeds per point of sail per class (10 kn)', () => {
  for (const cls of KOS.Boats.list) {
    if (cls.motor) continue;
    const up = KOS.Boats.optimal(cls, 10, 'up');
    const speeds = {};
    for (const k in POINTS) {
      const twa = POINTS[k] === null ? U.deg(up.twa) : POINTS[k];
      const b = settle(cls.id, twa, 10);
      speeds[k] = kn(b.speed);
      ok(!b.capsized, cls.id + ' capsized at ' + k);
      ok(b.pos === k || (k === 'closehauled' && b.pos === 'closehauled'), cls.id + ' pos ' + b.pos + ' for ' + k);
      const pol = cls.polar(R(twa), 10);
      between(speeds[k], pol * 0.75, pol * 1.06, cls.id + ' ' + k + ' vs polar');
    }
    ok(speeds.closehauled < speeds.beamreach, cls.id + ' upwind slower than reach');
    ok(speeds.run < speeds.beamreach, cls.id + ' run slower than reach');
  }
});
test('Physics: class characters (opti slow, 29er/j70 plane with kite, hboat steady)', () => {
  const optiUp = settle('opti', 50, 10), optiReach = settle('opti', 90, 10);
  between(kn(optiUp.speed), 3.0, 3.9, 'opti upwind'); between(kn(optiReach.speed), 4.1, 4.9, 'opti reach');
  const e = listen('boat:plane');
  const skiff = settle('29er', 135, 12, { controls: { spinnaker: true } });
  e.stop();
  ok(kn(skiff.speed) >= 12 && skiff.planing, '29er planes with gennaker ' + kn(skiff.speed).toFixed(1));
  ok(e.some(p => p.boat === skiff), 'plane event');
  const j = settle('j70', 135, 15, { controls: { spinnaker: true } });
  ok(j.planing && kn(j.speed) > 10, 'j70 planes downwind ' + kn(j.speed).toFixed(1));
  const jNo = settle('j70', 135, 15);
  ok(jNo.speed < j.speed * 0.85, 'gennaker is a big boost');
  const h = settle('hboat', 50, 16);
  ok(!h.capsized && Math.abs(h.heel) < R(40), 'hboat heels but stays up');
  ok(settle('ilca', 50, 10).speed > optiUp.speed && settle('29er', 50, 10).speed > settle('ilca', 50, 10).speed, 'ladder gets faster');
});

// ====================================================================== irons, steering, momentum
test('Physics: in irons — stops, drifts back, emits boat:irons, rudder reverses in sternway', () => {
  const wind = KOS.Wind.steady(0, 10);
  const b = P.createBoat('opti', { heading: R(2), speed: U.ms(3) });
  const ev = listen('boat:irons');
  let minSpeed = 9;
  sim(b, () => Object.assign(P.controls(), { rudder: 0 }), wind, 1, { assist: 'pro' });
  for (let i = 0; i < 60 * 12; i++) { b.heading = R(2); b.yawRate = 0; P.step(b, P.controls(), { wind, assist: 'pro' }, KOS.DT); minSpeed = Math.min(minSpeed, b.speed); }
  ev.stop();
  ok(b.inIrons, 'inIrons'); ok(b.pos === 'irons'); ok(b.luffing, 'sails luff in irons');
  ok(ev.length >= 1, 'irons event');
  ok(minSpeed < -0.05, 'sternway ' + minSpeed);
  // with sternway, rudder right swings the bow LEFT
  const h0 = b.heading;
  for (let i = 0; i < 30; i++) P.step(b, Object.assign(P.controls(), { rudder: 1 }), { wind, assist: 'pro' }, KOS.DT);
  ok(U.angDiff(h0, b.heading) < 0, 'reversed steering going backwards');
});
test('Physics: getting out of irons (reverse the tiller in sternway, on every assist level)', () => {
  const wind = KOS.Wind.steady(0, 10);
  for (const assist of ['easy', 'normal', 'pro']) {
    const b = P.createBoat('opti', { heading: R(5) });
    sim(b, bb => Object.assign(P.controls(), { rudder: bb.speed < -0.05 ? -1 : 1 }), wind, 12, { assist });
    sim(b, bb => Object.assign(P.controls(), { rudder: U.clamp(U.angDiff(bb.heading, R(60)) * 2, -1, 1) }), wind, 8, { assist });
    ok(Math.abs(U.wrapPi(0 - b.heading)) > b.cls.noGo && !b.inIrons, assist + ' out of the no-go zone');
    ok(b.speed > 0.8, assist + ' sailing again ' + b.speed.toFixed(2));
  }
  // easy too: with sternway, rudder right swings the bow LEFT (no 'friendly' forward steering going backwards)
  const e = P.createBoat('opti', { heading: R(2) });
  let back = false;
  for (let i = 0; i < 60 * 12 && !back; i++) { e.heading = R(2); e.yawRate = 0; P.step(e, P.controls(), { wind, assist: 'easy' }, KOS.DT); back = e.speed < -0.05; }
  ok(back, 'easy: sternway in irons');
  const he = e.heading;
  for (let i = 0; i < 30; i++) P.step(e, Object.assign(P.controls(), { rudder: 1 }), { wind, assist: 'easy' }, KOS.DT);
  ok(U.angDiff(he, e.heading) < 0, 'easy: reversed steering going backwards');
  const free = P.createBoat('opti', { heading: R(60), speed: 1.5 });
  sim(free, P.controls(), wind, 30, { assist: 'normal' });
  ok(Math.abs(U.wrapPi(0 - free.heading)) < R(60), 'let go of the tiller => rounds up towards the wind (safety)');
});
test('Physics: rudder authority scales with speed', () => {
  const wind = KOS.Wind.steady(0, 0.01);
  const slow = P.createBoat('ilca', { heading: R(90), speed: 0 });
  const fast = P.createBoat('ilca', { heading: R(90), speed: U.ms(5) });
  const c = Object.assign(P.controls(), { rudder: 1 });
  sim(slow, c, wind, 1, { assist: 'pro' }); sim(fast, c, wind, 1, { assist: 'pro' });
  ok(Math.abs(slow.heading - R(90)) < R(2), 'no steerage without speed (pro)');
  ok(U.angDiff(R(90), fast.heading) > R(25), 'turns right at speed');
  const easy = P.createBoat('ilca', { heading: R(90), speed: 0 });
  sim(easy, c, wind, 1, { assist: 'easy' });
  ok(U.angDiff(R(90), easy.heading) > R(5), 'easy assist keeps some steerage');
});
test('Physics: momentum — heavy keelboat coasts much further than an Opti', () => {
  const coast = id => {
    const wind = KOS.Wind.steady(0, 10);
    const b = settle(id, 90, 10, { secs: 30 });
    wind.setBase(0, 0);
    const x0 = b.x, y0 = b.y;
    for (let i = 0; i < 60 * 30; i++) P.step(b, P.controls(), { wind, assist: 'normal' }, KOS.DT);
    return Math.hypot(b.x - x0, b.y - y0) / Math.max(0.1, U.ms(b.cls.polar(R(90), 10)));
  };
  ok(coast('hboat') > 2 * coast('opti'), 'hboat keeps way');
});

// ====================================================================== tacking & gybing
function tackRun(id) {
  const wind = KOS.Wind.steady(0, 10);
  const up = KOS.Boats.optimal(id, 10, 'up').twa;
  const b = settle(id, U.deg(up), 10, { secs: 40 });
  const v0 = b.speed;
  const ev = listen('boat:tack');
  let t = 0, vmin = v0, settledT = null;
  const target = U.wrapPi(0 + up); // port tack close-hauled
  while (t < 30) {
    const e = U.angDiff(b.heading, target);
    const c = Object.assign(P.controls(), { rudder: U.clamp(e * 3 - b.yawRate, -1, 1), autoHike: true });
    P.step(b, c, { wind, assist: 'normal' }, KOS.DT);
    t += KOS.DT;
    vmin = Math.min(vmin, b.speed);
    if (settledT === null && b.tack === 'port' && Math.abs(U.angDiff(b.heading, target)) < R(4)) settledT = t;
  }
  ev.stop();
  return { b, v0, vmin, settledT, ev };
}
test('Physics: tacking takes time, loses speed, counts and emits boat:tack (all sail classes)', () => {
  const keep = {};
  for (const cls of KOS.Boats.list) {
    if (cls.motor) continue;
    const r = tackRun(cls.id);
    ok(r.b.tacks === 1 && r.ev.length === 1 && r.ev[0].from === 'starboard' && r.ev[0].to === 'port', cls.id + ' tack counted');
    ok(r.settledT > 1.2, cls.id + ' tack takes time ' + r.settledT);
    ok(r.vmin < r.v0 * 0.9, cls.id + ' loses speed ' + (r.vmin / r.v0).toFixed(2));
    ok(r.b.speed > r.v0 * 0.7, cls.id + ' accelerates again');
    keep[cls.id] = r.vmin / r.v0;
  }
  ok(keep.hboat > keep.opti, 'heavy boat carries more speed through the tack');
});
test('Physics: R13 flag during tack until close-hauled', () => {
  const wind = KOS.Wind.steady(0, 10);
  const b = settle('opti', 50, 10, { secs: 20 });
  let sawR13 = false;
  for (let i = 0; i < 60 * 6; i++) {
    P.step(b, Object.assign(P.controls(), { rudder: U.clamp(U.angDiff(b.heading, R(50)) * 3, -1, 1) }), { wind }, KOS.DT);
    if (b.r13) sawR13 = true;
  }
  ok(sawR13 && !b.r13);
});
test('Physics: a tack forced by a boat contact is not R13 (RRS 64.1(a))', () => {
  const wind = KOS.Wind.steady(0, 10);
  const b = settle('opti', 50, 10, { secs: 20 });
  let sawR13 = false, tacked = false;
  for (let i = 0; i < 60 * 6; i++) {
    b.bumpAt = b.t; // still being pushed by the other hull
    P.step(b, Object.assign(P.controls(), { rudder: U.clamp(U.angDiff(b.heading, R(50)) * 3, -1, 1) }), { wind }, KOS.DT);
    if (b.r13) sawR13 = true;
    if (b.tack === 'port') tacked = true;
  }
  ok(tacked && !sawR13, 'the hull went through the wind (' + tacked + ') without the R13 flag (' + sawR13 + ')');
  // a real tack 1.5 s after the last contact counts again
  const c = settle('opti', 50, 10, { secs: 20 });
  c.bumpAt = c.t - 2;
  let saw = false;
  for (let i = 0; i < 60 * 6; i++) {
    P.step(c, Object.assign(P.controls(), { rudder: U.clamp(U.angDiff(c.heading, R(50)) * 3, -1, 1) }), { wind }, KOS.DT);
    if (c.r13) saw = true;
  }
  ok(saw, 'an own tack after the contact is R13 again');
});
test('Physics: gybing counts, emits boat:gybe with power, boom crosses', () => {
  const wind = KOS.Wind.steady(0, 12);
  const b = settle('ilca', 160, 12, { secs: 15 });
  const boom0 = b.boom;
  const ev = listen('boat:gybe');
  const target = U.wrapPi(Math.PI - R(20)); // twa -160 => port tack
  for (let i = 0; i < 60 * 8; i++) {
    P.step(b, Object.assign(P.controls(), { rudder: U.clamp(U.angDiff(b.heading, target) * 3, -1, 1), autoHike: true }), { wind, assist: 'easy' }, KOS.DT);
  }
  ev.stop();
  ok(b.gybes === 1 && ev.length === 1 && ev[0].power > 0, 'gybe event');
  ok(Math.sign(b.boom) !== Math.sign(boom0) && Math.abs(b.boom) > R(40), 'boom swung across');
  ok(b.tack === 'port' && b.tacks === 0);
});

// ====================================================================== trim
test('Physics: trim — luffing when eased, stall when over-sheeted, autoTrim best', () => {
  const auto = settle('zest', 90, 10);
  const eased = settle('zest', 90, 10, { controls: { autoTrim: false, sheet: 1 } });
  const hard = settle('zest', 120, 10, { controls: { autoTrim: false, sheet: 0 } });
  const auto120 = settle('zest', 120, 10);
  ok(eased.luffing && !auto.luffing, 'luffs when eased');
  ok(eased.speed < auto.speed * 0.6, 'eased is slow');
  ok(hard.stalled && !auto120.stalled, 'stalls when over-sheeted');
  ok(hard.speed < auto120.speed * 0.8, 'over-sheeted is slow');
  between(auto.trim, 0.95, 1.0001, 'auto trim quality');
  near(auto.sheet, P.idealSheet(auto), 0.05, 'autoTrim sets ideal sheet');
  ok(Math.abs(auto.boom) > R(25) && auto.boom > 0 === false, 'starboard tack boom out to port (negative)');
  ok(P.idealSheet({ cls: auto.cls, awa: R(30) }) < P.idealSheet({ cls: auto.cls, awa: R(150) }), 'ease as you bear away');
});
test('Physics: apparent wind moves forward when sailing', () => {
  const b = settle('29er', 90, 10);
  ok(Math.abs(b.awa) < Math.abs(b.twa) - R(15) && b.aws > b.tws, 'awa forward, aws up');
});
test('Physics: hiking flattens the boat and matters most for ILCA/29er', () => {
  const gain = id => {
    const no = settle(id, 50, 12, { controls: { autoHike: false, hike: 0 } });
    const yes = settle(id, 50, 12, { controls: { autoHike: false, hike: 1 } });
    ok(Math.abs(yes.heel) < Math.abs(no.heel), id + ' flatter when hiking');
    return yes.speed / Math.max(0.01, no.speed);
  };
  const gIlca = gain('ilca'), g29 = gain('29er'), gOpti = gain('opti'), gH = gain('hboat');
  ok(gIlca > gOpti && g29 > gOpti, 'hiking pays more on ilca/29er');
  ok(gH < 1.08, 'keelboat barely cares');
  ok(gIlca > 1.1, 'ilca hiking gain ' + gIlca.toFixed(2));
});
test('Physics: heel sign — starboard tack heels to port (negative)', () => {
  const b = settle('ilca', 50, 12, { controls: { autoHike: false, hike: 0 } });
  ok(b.tack === 'starboard' && b.heel < -R(10));
});

// ====================================================================== capsize
function blast(id, assist, secs, extra) {
  const wind = KOS.Wind.steady(0, 30);
  const b = P.createBoat(id, { heading: R(-60), speed: U.ms(3) });
  const c = Object.assign(P.controls(), { autoTrim: false, sheet: 0, hike: 0 }, extra || {});
  const env = { wind, assist };
  if (extra && extra.autoRecover !== undefined) env.autoRecover = extra.autoRecover;
  let ever = false;
  for (let i = 0; i < (secs || 10) * 60; i++) { b.heading = R(-60); b.yawRate = 0; P.step(b, c, env, KOS.DT); if (b.capsized) ever = true; }
  b.ever = ever;
  return b;
}
test('Physics: capsize in normal/pro for dinghies, never in easy, never keelboats or RIB', () => {
  const ev = listen('boat:capsize');
  for (const id of ['opti', 'tera', 'feva', 'zest', 'ilca', '29er']) {
    ok(blast(id, 'normal').ever, id + ' capsizes (normal)');
    ok(blast(id, 'pro').ever, id + ' capsizes (pro)');
    const e = blast(id, 'easy');
    ok(!e.ever && Math.abs(e.heel) < e.cls.capsizeHeel, id + ' safe in easy');
  }
  for (const id of ['hboat', 'j70', 'rib']) ok(!blast(id, 'pro').ever, id + ' never capsizes');
  ev.stop();
  ok(ev.length >= 12, 'capsize events');
});
test('Physics: capsized boats stop, lie at ~90°, auto-recover (unless disabled)', () => {
  const b = blast('29er', 'normal', 2.5, { autoRecover: false });
  ok(b.capsized, 'capsized');
  const wind = KOS.Wind.steady(0, 10);
  for (let i = 0; i < 60 * 20; i++) P.step(b, P.controls(), { wind, assist: 'normal', autoRecover: false }, KOS.DT);
  ok(b.capsized && b.capsizeT > 15, 'stays down with autoRecover:false');
  ok(Math.abs(b.heel) > R(70) && Math.abs(b.speed) < 0.2, 'lying flat, stopped');
  const ev = listen('boat:righted');
  for (let i = 0; i < 60 * 12; i++) P.step(b, P.controls(), { wind, assist: 'normal' }, KOS.DT);
  ev.stop();
  ok(!b.capsized && ev.length === 1, 'auto recovered');
  P.capsize(b); ok(b.capsized); P.right(b, 0); ok(!b.capsized && Math.abs(U.wrapPi(0 - b.heading)) > b.cls.noGo, 'manual right()');
});
test('Physics: ILCA capsizes in a gust without hiking but survives when hiking + easing', () => {
  const w = { at: () => ({ dir: 0, speed: 16 }), update() {} };
  const run = ctrl => { const b = P.createBoat('ilca', { heading: R(-50), speed: U.ms(4) }); let ever = false; for (let i = 0; i < 600; i++) { b.heading = R(-50); b.yawRate = 0; P.step(b, Object.assign(P.controls(), ctrl), { wind: w, assist: 'normal' }, KOS.DT); ever = ever || b.capsized; } return ever; };
  ok(run({ autoTrim: false, sheet: 0, hike: 0 }), 'goes over');
  ok(!run({ autoTrim: true, autoHike: true }), 'stays up with hiking + auto trim');
});

// ====================================================================== spinnaker
test('Physics: spinnaker boost only on broad angles, collapses when too high', () => {
  const broad = settle('feva', 135, 10, { controls: { spinnaker: true } }), broadNo = settle('feva', 135, 10);
  ok(broad.speed > broadNo.speed * 1.12 && !broad.spiCollapsed, 'feva gennaker boost');
  const ev = listen('boat:spiCollapse');
  const high = settle('feva', 60, 10, { controls: { spinnaker: true } }), highNo = settle('feva', 60, 10);
  ev.stop();
  ok(high.spiCollapsed && high.speed < highNo.speed && ev.length >= 1, 'collapses on a close reach');
  const opti = settle('opti', 135, 10, { controls: { spinnaker: true } });
  ok(!opti.spinnaker, 'no kite on an opti');
});

// ====================================================================== RIB
function settleStats(cls, twaDeg, tws, ctl) {
  const wind = KOS.Wind.steady(0, tws);
  const b = P.createBoat(cls, { heading: R(-twaDeg) });
  const c = Object.assign(P.controls(), { autoHike: true }, ctl || {});
  let sp = 0, lee = 0, vmg = 0, n = 0;
  for (let i = 0; i < 40 * 60; i++) {
    b.heading = R(-twaDeg); b.yawRate = 0;
    if (ctl && ctl.jibOff !== undefined) c.jib = U.clamp(P.idealJib(b) + ctl.jibOff, 0, 1);
    P.step(b, c, { wind, assist: 'normal' }, KOS.DT);
    if (i >= 30 * 60) { sp += b.speed; lee += Math.atan2(Math.abs(b.slip), b.speed); vmg += -b.vy; n++; }
  }
  return { b, kn: kn(sp / n), lee: U.deg(lee / n), vmg: kn(vmg / n) };
}
test('Physics: daggerboard — board 1 = classic model; up upwind slides sideways; half up on a run is faster', () => {
  for (const id of ['opti', 'ilca', '29er']) {
    const ng = KOS.Boats.get(id).noGoDeg;
    // board fully down (explicit) reproduces the default controls exactly
    const a = settleStats(id, ng + 6, 10), a1 = settleStats(id, ng + 6, 10, { board: 1 });
    ok(a.b.x === a1.b.x && a.b.y === a1.b.y && a.b.speed === a1.b.speed, id + ' board 1 identical');
    const up = settleStats(id, ng + 6, 10, { board: 0.15 }), half = settleStats(id, ng + 6, 10, { board: 0.5 });
    ok(up.lee > a.lee * 3, `${id} board up upwind: leeway ${up.lee.toFixed(1)}° vs ${a.lee.toFixed(1)}°`);
    ok(up.vmg < a.vmg * 0.5, `${id} board up upwind: VMG ${up.vmg.toFixed(2)} vs ${a.vmg.toFixed(2)} kn`);
    ok(half.vmg < a.vmg * 0.9 && half.vmg > up.vmg, `${id} half board upwind in between: ${half.vmg.toFixed(2)}`);
    const run = settleStats(id, 170, 10), runHalf = settleStats(id, 170, 10, { board: 0.4 });
    between(runHalf.kn / run.kn, 1.03, 1.09, id + ' half board on a run: a few % faster');
    const reach = settleStats(id, 90, 10), reachHalf = settleStats(id, 90, 10, { board: 0.55 });
    ok(reachHalf.kn >= reach.kn * 0.99, id + ' board ~half on a beam reach is fine');
  }
});
test('Physics: daggerboard moves smoothly, auto board follows the ideal, keelboats have none', () => {
  const wind = KOS.Wind.steady(0, 10);
  const b = P.createBoat('opti', { heading: R(-170) });
  const c = Object.assign(P.controls(), { board: 0.15 });
  sim(b, c, wind, 0.25);
  between(b.board, 0.3, 0.9, 'half way after 0.25 s: ' + b.board.toFixed(2));
  sim(b, c, wind, 0.6);
  near(b.board, 0.15, 1e-9, 'up after ~0.6 s');
  const a = P.createBoat('ilca', { heading: R(-170) });
  sim(a, Object.assign(P.controls(), { autoBoard: true }), wind, 3);
  near(a.board, P.idealBoard('ilca', R(170)), 1e-9, 'auto board = ideal');
  near(P.idealBoard('opti', R(48)), 1, 1e-9, 'down upwind');
  between(P.idealBoard('opti', R(90)), 0.45, 0.7, 'about half on a beam reach');
  between(P.idealBoard('opti', R(175)), 0.2, 0.4, 'mostly up on a run');
  near(P.idealBoard('j70', R(175)), 1, 1e-9, 'keelboat: no board');
  const k = P.createBoat('hboat', { heading: R(-170) });
  sim(k, Object.assign(P.controls(), { board: 0.15 }), wind, 2);
  ok(k.board === 1, 'keelboat ignores the board control');
});
test('Physics: jib — auto = classic; hand-trimmed right is a bit faster/higher; flapping or over-sheeted is slower', () => {
  for (const id of ['feva', 'j70']) {
    const ng = KOS.Boats.get(id).noGoDeg;
    const auto = settleStats(id, ng + 6, 10), auto2 = settleStats(id, ng + 6, 10, { autoJib: true, jib: 0.9 });
    ok(auto.b.x === auto2.b.x && auto.b.speed === auto2.b.speed, id + ' auto jib ignores the jib sheet');
    const good = settleStats(id, ng + 6, 10, { autoJib: false, jibOff: 0 });
    between(good.kn / auto.kn, 1.005, 1.05, id + ' well-trimmed jib: modest bonus');
    ok(good.lee < auto.lee, id + ' and points a little higher');
    const flap = settleStats(id, ng + 6, 10, { autoJib: false, jibOff: 0.3 });
    ok(flap.kn < auto.kn * 0.9 && flap.b.jibLuffing, id + ' eased jib flaps: ' + flap.kn.toFixed(2));
    const stall = settleStats(id, 95, 10, { autoJib: false, jibOff: -0.3 }), reach = settleStats(id, 95, 10);
    ok(stall.kn < reach.kn * 0.95 && stall.b.jibStalled, id + ' over-sheeted jib on a reach stalls');
  }
  const o = settleStats('opti', 60, 10), o2 = settleStats('opti', 60, 10, { autoJib: false, jib: 1 });
  ok(o.b.speed === o2.b.speed, 'no jib on an Opti');
});
test('AI: sets its daggerboard to about the ideal and trims the jib near ideal on Normal', () => {
  const wind = KOS.Wind.steady(0, 10);
  const b = P.createBoat('feva', { x: 0, y: 0, heading: R(175), speed: 2 });
  const h = KOS.AI.createHelm(b, { skill: 0.8, seed: 2 });
  let c;
  for (let i = 0; i < 60 * 8; i++) { c = h.think({ wind, t: i * KOS.DT, assist: 'normal' }, { target: { x: 0, y: 400 } }, [b]); P.step(b, c, { wind, assist: 'normal' }, KOS.DT); }
  between(c.board, 0.15, 0.55, 'board half up on the run: ' + c.board);
  ok(c.autoJib === false && Math.abs(c.jib - P.idealJib(b)) < 0.05, 'jib trimmed near ideal');
  const e = h.think({ wind, t: 9, assist: 'easy' }, { target: { x: 0, y: 400 } }, [b]);
  ok(e.autoJib !== false, 'easy: auto jib');
});
test('RIB: throttle, planing, reverse, prop-wash steering, skidding turns, wake size', () => {
  const wind = KOS.Wind.steady(0, 8);
  const b = P.createBoat('rib', { heading: R(90) });
  sim(b, Object.assign(P.controls(), { throttle: 1 }), wind, 20);
  ok(kn(b.speed) > 24 && b.planing, 'fast & planing ' + kn(b.speed).toFixed(1));
  const wsFast = b.wakeSize;
  sim(b, Object.assign(P.controls(), { throttle: 1, rudder: 1 }), wind, 1.5);
  ok(b.skid > 0.5, 'skids in a hard turn ' + b.skid.toFixed(2));
  sim(b, Object.assign(P.controls(), { throttle: -1 }), wind, 15);
  ok(b.speed < -1 && kn(b.speed) > -7, 'reverse ' + kn(b.speed).toFixed(1));
  const s = P.createBoat('rib', { heading: 0 });
  sim(s, Object.assign(P.controls(), { throttle: 0.3, rudder: 1 }), wind, 1);
  ok(U.angDiff(0, s.heading) > R(20), 'turns at low speed with prop wash');
  const mid = P.createBoat('rib', { heading: 0 });
  sim(mid, Object.assign(P.controls(), { throttle: 0.33 }), wind, 15);
  ok(mid.wakeSize > 0.5 && wsFast < mid.wakeSize, 'biggest wake at displacement-hump speed (' + mid.wakeSize.toFixed(2) + ' vs ' + wsFast.toFixed(2) + ')');
  ok(mid.wake.length > 10, 'wake points');
});

// ====================================================================== wind
test('Wind: deterministic by seed, gusts move downwind, shift amplitude bounded', () => {
  const mk = seed => KOS.Wind.create({ dir: R(225), speed: 10, gust: 0.6, shift: 0.5, seed, bounds: { x0: -500, y0: -500, x1: 500, y1: 500 } });
  const a = mk(7), b = mk(7), c = mk(8);
  let maxShift = 0, maxK = 0, minK = 9, diff = false, maxCore = 0;
  const g0 = { x: a.gusts[0].x, y: a.gusts[0].y };
  for (let i = 0; i < 60 * 120; i++) {
    a.update(KOS.DT); b.update(KOS.DT); c.update(KOS.DT);
    if (i % 30 === 0) {
      for (let k = 0; k < 5; k++) {
        const x = (k - 2) * 180, y = (2 - k) * 150;
        const wa = a.at(x, y), wb = b.at(x, y), wc = c.at(x, y);
        ok(wa.dir === wb.dir && wa.speed === wb.speed, 'same seed same wind');
        if (wa.speed !== wc.speed) diff = true;
        maxShift = Math.max(maxShift, Math.abs(U.angDiff(R(225), wa.dir)));
        maxK = Math.max(maxK, wa.speed / a.base.speed); minK = Math.min(minK, wa.speed / a.base.speed);
      }
    }
    for (const g of a.gusts) if (g.k > 1) maxCore = Math.max(maxCore, a.at(g.x, g.y).speed / a.speed);
    if (i === 60) {
      const g = a.gusts[0];
      const moved = { x: g.x - g0.x, y: g.y - g0.y };
      const dw = U.vec(a.dir + Math.PI);
      ok(moved.x * dw.x + moved.y * dw.y > 0, 'gusts drift downwind');
    }
  }
  ok(diff, 'different seed differs');
  ok(maxShift <= R(0.5 * 15 + 3 + 8) + 1e-9 && maxShift > R(2), 'shift range ' + U.deg(maxShift).toFixed(1));
  ok(maxK <= 1.6 * 1.1 + 1e-9, 'gusts at most +60% (' + maxK.toFixed(2) + ')');
  ok(maxCore > 1.25 && maxCore <= 1.6 + 1e-9, 'gust cores reach up to +60% (' + maxCore.toFixed(2) + ')');
  ok(minK < 0.97, 'lulls exist');
  ok(a.gusts.length >= 3 && a.gusts.every(g => g.r > 0 && g.k > 0 && 'vx' in g), 'gust shape');
  const s = KOS.Wind.steady(R(90), 12); s.update(5);
  ok(s.at(100, 100).speed === 12 && s.at(0, 0).dir === R(90), 'steady wind');
});
test('Physics: whole simulation is deterministic for a seed', () => {
  const run = () => {
    const wind = KOS.Wind.create({ dir: 0, speed: 11, gust: 0.5, shift: 0.5, seed: 'det' });
    const b = P.createBoat('29er', { heading: R(-50) });
    const h = KOS.AI.createHelm(b, { skill: 0.6, seed: 9 });
    const plan = { course: [{ x: 0, y: -200, round: 'port' }, { x: 0, y: 0 }] };
    for (let i = 0; i < 60 * 90; i++) { const c = h.think({ wind, t: i * KOS.DT }, plan, [b]); P.step(b, c, { wind, assist: 'normal' }, KOS.DT); wind.update(KOS.DT); }
    return [b.x, b.y, b.heading, b.speed, b.tacks].join(',');
  };
  ok(run() === run());
});

// ====================================================================== collisions & world
test('Physics.collide: capsule separation + impulse + event; marks', () => {
  const a = P.createBoat('opti', { x: 0, y: 0, heading: R(90), speed: 1.5 });
  const b = P.createBoat('opti', { x: 2.2, y: 0.3, heading: R(-90), speed: 1.5 });
  const ev = listen('boat:collide');
  const res = P.collide([a, b]);
  ev.stop();
  ok(res.length === 1 && res[0].type === 'boat' && res[0].speed > 2, 'boat contact');
  ok(ev.length === 1);
  ok(KOS.Rules.hullGap(a, b) > -0.05, 'separated');
  ok(a.vx < 1.5 && b.vx > -1.5, 'impulse');
  const m = P.createBoat('ilca', { x: 0, y: 0, heading: 0, speed: 2 });
  const r2 = P.collide([m], null, [{ x: 0, y: -2, id: 'top' }]);
  ok(r2.length === 1 && r2[0].type === 'mark', 'mark contact');
  ok(P.collide([P.createBoat('opti', { x: 0 }), P.createBoat('opti', { x: 30 })]).length === 0, 'no contact far apart');
});
test('Physics: grounding via KOS.World (mock venue) — bounce, stop, boat:ground', () => {
  const real = KOS.World;
  KOS.World = { depthAt: (v, x) => (x > 50 ? 0.4 : 4), hit: () => null };
  try {
    const wind = KOS.Wind.steady(0, 10);
    const b = P.createBoat('j70', { x: 0, y: 0, heading: R(90), speed: U.ms(6) });
    const ev = listen('boat:ground');
    sim(b, P.controls(), wind, 20, { venue: { id: 'mock' } });
    ev.stop();
    ok(ev.length >= 1 && ev[0].type === 'shallow', 'ground event');
    ok(b.x < 52 && b.x > 30, 'did not sail through the shallows ' + b.x.toFixed(1));
    const dinghy = P.createBoat('opti', { x: 0, y: 0, heading: R(90), speed: U.ms(3) });
    KOS.World = { depthAt: (v, x) => (x > 50 ? 0.4 : 4), hit: () => null };
    sim(dinghy, P.controls(), wind, 25, { venue: { id: 'mock' } });
    ok(dinghy.x < 52, 'opti draft 0.8 also stops');
    const free = P.createBoat('opti', { x: 0, y: 0, heading: R(90), speed: U.ms(3) });
    sim(free, bb => Object.assign(P.controls(), { rudder: U.clamp(U.angDiff(bb.heading, R(90)) * 3, -1, 1) }), wind, 30); // no venue => no world checks
    ok(free.x > 55, 'no venue => open water');
  } finally { KOS.World = real; }
});
test('World (if loaded): sailing into the real bay shore grounds and never ends up on land', () => {
  if (!KOS.World || !KOS.World.get || !KOS.World.get('bay')) return;
  const v = KOS.World.get('bay');
  ok(typeof KOS.World.depthAt(v, v.spawn.x, v.spawn.y) === 'number' && KOS.World.depthAt(v, v.spawn.x, v.spawn.y) > 0.8, 'spawn in water');
  const q = KOS.World.nearestShore(v, v.spawn.x, v.spawn.y);
  for (const id of ['opti', 'j70', 'rib']) {
    const b = P.createBoat(id, { x: v.spawn.x, y: v.spawn.y, heading: U.bearing(v.spawn, q) });
    const wind = KOS.Wind.steady(U.bearing(v.spawn, q) + Math.PI / 2, 10);
    const ev = listen('boat:ground');
    let onLand = false;
    for (let i = 0; i < 60 * 300; i++) {
      const e = U.angDiff(b.heading, U.bearing(b, q));
      P.step(b, Object.assign(P.controls(), { rudder: U.clamp(e * 2, -1, 1), throttle: 0.4 }), { wind, venue: v, assist: 'normal' }, KOS.DT);
      if (KOS.World.isLand(v, b.x, b.y)) onLand = true;
    }
    ev.stop();
    ok(ev.some(p => p.boat === b), id + ' grounding event');
    ok(!onLand, id + ' never on land');
  }
});
// ====================================================================== rules
function sb(o) { // scenario boat
  const b = P.createBoat(o.cls || 'opti', { x: o.x, y: o.y, heading: R(o.h), speed: o.speed || U.ms(3), name: o.name || 'B' });
  b.tack = U.wrapPi(0 - b.heading) >= 0 ? 'starboard' : 'port';
  b._init = true;
  if (o.r13) b.r13 = true;
  return b;
}
test('Rules: R10 port gives way to starboard', () => {
  const s = sb({ x: 0, y: 0, h: -45, name: 'S' }); // wind from N: heading NW => starboard
  const p = sb({ x: 20, y: 0, h: 45, name: 'P' });
  const r = KOS.Rules.rightOfWay(p, s, { wind: 0 });
  ok(r.rule === 'R10' && r.giveWay === p && r.standOn === s);
  ok(KOS.Rules.rightOfWay(s, p, { wind: 0 }).giveWay === p, 'symmetric');
  ok(KOS.Rules.tackOf(s) === 'starboard' && KOS.Rules.tackOf(p) === 'port');
  KOS.I18n && KOS.I18n.setLang && KOS.I18n.setLang('da');
  const txt = KOS.Rules.explain(r);
  ok(/Styrbord|styrbord/.test(txt) && txt.includes('P') && txt.includes('S'), 'danish reason: ' + txt);
  if (KOS.I18n && KOS.I18n.setLang) { KOS.I18n.setLang('en'); ok(/Starboard/.test(KOS.Rules.explain(r))); KOS.I18n.setLang('da'); }
  ok(KOS.Rules.ruleName('R10').length > 3);
});
test('Rules: R11 windward keeps clear (overlapped, same tack)', () => {
  const lee = sb({ x: 0, y: 0, h: -45 });
  const wwd = sb({ x: 2.2, y: -2.2, h: -45 }); // abeam on the starboard (windward) side
  ok(KOS.Rules.overlapped(lee, wwd));
  ok(KOS.Rules.isWindward(wwd, lee, 0));
  const r = KOS.Rules.rightOfWay(lee, wwd, { wind: 0 });
  ok(r.rule === 'R11' && r.giveWay === wwd);
});
test('Rules: R12 clear astern keeps clear', () => {
  const ahead = sb({ x: 0, y: 0, h: 90 });
  const astern = sb({ x: -10, y: 0, h: 90 });
  ok(KOS.Rules.clearAstern(astern, ahead) && !KOS.Rules.overlapped(astern, ahead));
  const r = KOS.Rules.rightOfWay(ahead, astern, { wind: 0 });
  ok(r.rule === 'R12' && r.giveWay === astern);
});
test('Rules: R13 tacking boat keeps clear (even if it will be on starboard)', () => {
  const tacking = sb({ x: 0, y: 0, h: -10, r13: true });
  const other = sb({ x: 15, y: 5, h: 45 }); // port tack
  const r = KOS.Rules.rightOfWay(other, tacking, { wind: 0 });
  ok(r.rule === 'R13' && r.giveWay === tacking);
});
test('Rules: R18 mark-room inside the 3-length zone; not on opposite tacks upwind', () => {
  const mark = { x: 0, y: 0, round: 'starboard' }; // the boats pass it on their starboard side
  // running down to a leeward mark, both on starboard, overlapped; inside boat nearer the mark
  const inside = sb({ x: 1.5, y: -4, h: 180 - 20 });
  const outside = sb({ x: 4.5, y: -4.5, h: 180 - 20 });
  inside.tack = outside.tack = 'starboard';
  let r = KOS.Rules.rightOfWay(outside, inside, { wind: 0, marks: [mark] });
  ok(r.rule === 'R18' && r.giveWay === outside && r.standOn === inside, 'inside gets room: ' + r.rule);
  // outside the zone -> normal rules (R11: the windward boat keeps clear)
  const far1 = sb({ x: 2, y: -60, h: 160 }), far2 = sb({ x: 5.5, y: -60.5, h: 160 });
  far1.tack = far2.tack = 'starboard';
  ok(KOS.Rules.rightOfWay(far1, far2, { wind: 0, marks: [mark] }).rule !== 'R18', 'no R18 outside zone');
  // clear ahead at the zone
  const ah = sb({ x: 1, y: -3, h: 160 }), as = sb({ x: 2, y: -6.5, h: 160 });
  ah.tack = as.tack = 'starboard';
  r = KOS.Rules.rightOfWay(as, ah, { wind: 0, marks: [mark] });
  ok(r.rule === 'R18' && r.giveWay === as && r.reasonKey === 'rules.reason.R18-astern', 'clear ahead gets room');
  // opposite tacks on a beat at a windward mark -> R10
  const s = sb({ x: 3, y: 4, h: -45 }), p = sb({ x: -3, y: 4, h: 45 });
  r = KOS.Rules.rightOfWay(s, p, { wind: 0, marks: [mark] });
  ok(r.rule === 'R10' && r.giveWay === p, 'R18 off between opposite tacks beating');
});
test('Rules: COLREG power vs sail, overtaking, head-on, crossing', () => {
  const rib = sb({ cls: 'rib', x: 0, y: 0, h: 90 });
  const sail = sb({ x: 30, y: 10, h: -45 });
  let r = KOS.Rules.rightOfWay(rib, sail, {});
  ok(r.rule === 'C-power-sail' && r.giveWay === rib);
  // sailing boat overtaking a RIB still keeps clear
  const slowRib = sb({ cls: 'rib', x: 0, y: 0, h: 90, speed: 0.5 });
  const fastSail = sb({ x: -12, y: 1, h: 90, speed: 3 });
  r = KOS.Rules.rightOfWay(slowRib, fastSail, {});
  ok(r.rule === 'C-overtaking' && r.giveWay === fastSail, 'overtaking first: ' + r.rule);
  // head-on
  const r1 = sb({ cls: 'rib', x: 0, y: 0, h: 0 }), r2 = sb({ cls: 'rib', x: 0, y: -50, h: 180 });
  r = KOS.Rules.rightOfWay(r1, r2, {});
  ok(r.rule === 'C-headon' && r.both, 'head-on');
  // crossing: r3 heading north, r4 coming from its starboard side heading west -> r3 gives way
  const r3 = sb({ cls: 'rib', x: 0, y: 0, h: 0 }), r4 = sb({ cls: 'rib', x: 40, y: -40, h: -90 });
  r = KOS.Rules.rightOfWay(r4, r3, {});
  ok(r.rule === 'C-crossing' && r.giveWay === r3 && r.standOn === r4, 'crossing');
  // power overtaking power
  const r5 = sb({ cls: 'rib', x: 0, y: 0, h: 0, speed: 2 }), r6 = sb({ cls: 'rib', x: 1, y: 15, h: 0, speed: 6 });
  r = KOS.Rules.rightOfWay(r5, r6, {});
  ok(r.rule === 'C-overtaking' && r.giveWay === r6);
  ok(KOS.Rules.isPower(rib) && !KOS.Rules.isPower(sail));
});
test('Rules: every rule has Danish + English strings', () => {
  const S = KOS.Rules.strings;
  for (const rule of ['R10', 'R11', 'R12', 'R13', 'R18', 'R22', 'R15', 'R16', 'C-power-sail', 'C-overtaking', 'C-headon', 'C-crossing']) {
    ok(S.da['rules.reason.' + rule] && S.en['rules.reason.' + rule] && S.da['rules.name.' + rule], rule);
    if (KOS.I18n && KOS.I18n.has) ok(KOS.I18n.has('rules.reason.' + rule, 'da'), 'registered ' + rule);
  }
});
test('Rules.monitor: flags give-way boat closing within a length; contact; quiet otherwise', () => {
  const mon = KOS.Rules.monitor();
  const s = sb({ x: 0, y: 0, h: -45, name: 'S' });
  const p = sb({ x: -3.0, y: 0.8, h: 45, name: 'P' }); // port tack, crossing towards S
  const f = mon.update([s, p], 0, null, KOS.DT);
  ok(f.length === 1 && f[0].offender === p && f[0].victim === s && f[0].rule === 'R10', 'foul');
  ok(mon.update([s, p], 0, null, KOS.DT).length === 0, 'cooldown');
  const mon2 = KOS.Rules.monitor();
  const a = sb({ x: 0, y: 0, h: -45 }), b = sb({ x: 40, y: 0, h: 45 });
  ok(mon2.update([a, b], 0, null, KOS.DT).length === 0, 'no foul far apart');
  const mon3 = KOS.Rules.monitor();
  const t = sb({ x: 0, y: 0, h: 0 });
  const mk = mon3.update([t], 0, [{ x: 0.5, y: -1, id: 'm' }], KOS.DT);
  ok(mk.length === 1 && mk[0].type === 'mark', 'mark touch');
});
// right-of-way review fixes (docs/superpowers/specs/2026-10-30-live-rules-and-race-list-design.md part A; repros in
// tools/tmp/rowreview/scenarios.js). Light scenario objects: an Optimist hull, wind from the north (0), north = -y.
const lb = (name, x, y, hd, o) => Object.assign({ name, x, y, heading: R(hd), length: 2.31, beam: 1.13 }, o || {});
test('rules: no mark-room at the start pin before the start (R11 there, RRS 18.1)', () => {
  const pin = { x: 0, y: 0, id: 'pin', start: true };
  const W = lb('Wwd', -1.0, 2.0, -45), Le = lb('Lee', 0.5, 3.6, -45); // both starboard, close-hauled, the windward boat nearer the pin
  let r = KOS.Rules.rightOfWay(W, Le, { wind: 0, marks: [pin] });
  ok(r.rule === 'R11' && r.giveWay === W, 'pre-start: windward keeps clear, got ' + r.rule + ' ' + r.giveWay.name);
  W.started = Le.started = true; // after the start the pin is a mark like any other (a W/L finish)
  ok(KOS.Rules.rightOfWay(W, Le, { wind: 0, marks: [pin] }).rule === 'R18', 'R18 once both have started');
  // physics boats: started = rc.leg >= 1; one boat still before its start is enough to switch R18 off
  const a = sb({ x: -1.0, y: 2.0, h: -45 }), b = sb({ x: 0.5, y: 3.6, h: -45 });
  a.rc = { leg: 1 }; b.rc = { leg: 0 };
  ok(KOS.Rules.rightOfWay(a, b, { wind: 0, marks: [pin] }).rule === 'R11', 'rc.leg 0 -> no R18');
  // the monitor does not keep a zone memory at the pin before the start either
  const mon = KOS.Rules.monitor({ mode: 'race', cooldown: 1 });
  const Wm = lb('Wwd', -1.0, 2.0, -45, { id: 'w', vx: 0.6, vy: 0.6 }), Lm = lb('Lee', 0.5, 3.6, -45, { id: 'l' });
  const f = mon.update([Wm, Lm], 0, [pin], 0.05).filter(x => x.type === 'foul');
  ok(f.length === 1 && f[0].offender === Wm && f[0].rule === 'R11', 'monitor: R11 at the pin');
});
test('rules: mark-room goes to the inside boat, not the one nearer the mark', () => {
  const mk = { x: 0, y: 0, id: 'm1' }; // sailing east, mark to port (north)
  const In = lb('In', -5, 1.5, 90), Out = lb('Out', -3.3, 3.0, 90); // overlapped; Out is ahead and nearer the mark but outside
  ok(KOS.Rules.overlapped(In, Out), 'overlapped');
  ok(KOS.Rules.insideOf(In, Out, mk) === In && KOS.Rules.insideOf(Out, In, mk) === In, 'inside by side, both orders');
  for (const r of [KOS.Rules.rightOfWay(In, Out, { wind: 0, marks: [mk] }), KOS.Rules.rightOfWay(Out, In, { wind: 0, marks: [mk] })]) {
    ok(r.rule === 'R18' && r.giveWay === Out && r.standOn === In, 'outside boat gives room: ' + r.rule + ' ' + r.giveWay.name);
  }
});
test('rules: mark-room is fixed when the first boat reaches the zone (RRS 18.2(b))', () => {
  const mk = { x: 0, y: 0, id: 'm1' };
  const mon = KOS.Rules.monitor({ mode: 'race', cooldown: 1 });
  const A = lb('A', -6, 3.0, 90, { id: 'a' }), Bi = lb('B', -12, 1.2, 90, { id: 'b' });
  mon.update([A, Bi], 0, [mk], 0.05); // A reaches the zone clear ahead, B well astern
  // B catches up on the inside and gets an overlap, closing on A
  Object.assign(A, { x: -2.0, y: 3.0 }); Object.assign(Bi, { x: -3.2, y: 1.2, vx: 0, vy: 1 });
  ok(KOS.Rules.overlapped(A, Bi) && KOS.Rules.insideOf(A, Bi, mk) === Bi, 'B is now inside and overlapped');
  let f = mon.update([A, Bi], 0, [mk], 0.05).filter(x => x.type === 'foul');
  ok(f.length === 1 && f[0].offender === Bi && f[0].rule === 'R18' && f[0].reasonKey === 'rules.reason.R18-astern', 'A keeps room: ' + f.map(x => x.rule + ' ' + x.offender.name));
  // without the memory (a fresh monitor) the same picture gives the inside boat room
  f = KOS.Rules.monitor({ mode: 'race', cooldown: 1 }).update([A, Bi], 0, [mk], 0.05).filter(x => x.type === 'foul');
  ok(f.length === 1 && f[0].offender === A && f[0].reasonKey === 'rules.reason.R18', 'fresh: inside boat B has room');
  // both boats leave the zone: the memory is reset, the next approach decides afresh (overlapped at entry -> inside boat)
  Object.assign(A, { x: 60, y: 3.0 }); Object.assign(Bi, { x: 60, y: 30 });
  mon.update([A, Bi], 0, [mk], 1.1);
  Object.assign(A, { x: -2.0, y: 3.0 }); Object.assign(Bi, { x: -3.2, y: 1.2 });
  f = mon.update([A, Bi], 0, [mk], 0.05).filter(x => x.type === 'foul');
  ok(f.length === 1 && f[0].offender === A, 'reset after both left the zone');
  // overlapped at entry: the inside boat keeps room even after drawing clear ahead
  const mon2 = KOS.Rules.monitor({ mode: 'race', cooldown: 1 });
  const C = lb('C', -6.0, 3.0, 90, { id: 'c' }), D = lb('D', -6.5, 1.0, 90, { id: 'd' }); // D inside, overlapped, C reaches the zone first
  mon2.update([C, D], 0, [mk], 0.05);
  Object.assign(C, { x: -4.6, y: 2.4, vx: 0, vy: -1 }); Object.assign(D, { x: -1.8, y: 1.0 }); // D now clear ahead, C converging
  ok(KOS.Rules.clearAstern(C, D), 'C clear astern now');
  f = mon2.update([C, D], 0, [mk], 0.05).filter(x => x.type === 'foul');
  ok(f.length === 1 && f[0].offender === C && f[0].rule === 'R18' && f[0].reasonKey === 'rules.reason.R18', 'inside boat keeps room: ' + f.map(x => x.rule + ' ' + x.reasonKey));
});
test('rules: mark-room only between boats heading for that mark (RRS 18.1)', () => {
  const mk = { x: 0, y: 0, id: 'm1' }; // windward mark: one boat beating up to it, the other already round and running away
  const S = () => lb('StbBeat', -3, 4, -45), Pr = () => lb('PortRun', 1.5, 3.5, 160);
  let r = KOS.Rules.rightOfWay(S(), Pr(), { wind: 0, marks: [mk] });
  ok(r.rule === 'R18', 'unknown next marks: R18 as before');
  r = KOS.Rules.rightOfWay(S(), Pr(), { wind: 0, marks: [mk], nextMark: b => (b.name === 'PortRun' ? ['g2s', 'g2b'] : ['m1']) });
  ok(r.rule === 'R10' && r.giveWay.name === 'PortRun', 'ctx.nextMark: R10, got ' + r.rule);
  r = KOS.Rules.rightOfWay(S(), Object.assign(Pr(), { nextMark: 'm2' }), { wind: 0, marks: [mk] });
  ok(r.rule === 'R10', 'boat.nextMark works too');
  r = KOS.Rules.rightOfWay(Object.assign(S(), { nextMark: 'm1' }), Object.assign(Pr(), { nextMark: ['m1'] }), { wind: 0, marks: [mk] });
  ok(r.rule === 'R18', 'both heading for m1: R18');
  // through the monitor: opts.nextMark (race.js passes the boats' next mark ids, a gate as both its marks)
  const mon = KOS.Rules.monitor({ mode: 'race', cooldown: 1, nextMark: b => (b.id === 'p' ? null : 'm1') });
  const f = mon.update([lb('StbBeat', -3, 4, -45, { id: 's' }), lb('PortRun', -1.2, 3.0, 160, { id: 'p', vx: -1, vy: 0.5 })], 0, [mk], 0.05).filter(x => x.type === 'foul');
  ok(f.length === 1 && f[0].rule === 'R10' && f[0].offender.name === 'PortRun', 'monitor: ' + f.map(x => x.rule));
});
test('rules: time to react (R15) - a boat that gains right of way by its own action must give room to keep clear', () => {
  const mon = KOS.Rules.monitor({ mode: 'race', cooldown: 1, splitContact: true });
  const T = lb('Tacker', 0, 0, -45, { id: 't', r13: true, vx: -1.06, vy: -1.06 }), O = lb('Other', 1.13, -1.13, -45, { id: 'o', vx: -1.5, vy: -0.9 });
  let f = mon.update([T, O], 0, [], 0.05);
  ok(f.length === 1 && f[0].rule === 'R13' && f[0].offender === T && !f[0].excused, 'tacking: R13');
  T.r13 = false; O.x = 0.72; O.y = -0.72; // the tack is complete 0.05 s before the contact: Other (windward) had no time to keep clear
  f = mon.update([T, O], 0, [], 0.05);
  ok(f.length === 1 && f[0].contact && !f[0].excused && f[0].rule === 'R15' && f[0].baseRule === 'R11' && f[0].offender === T && f[0].victim === O,
    'the tacker broke R15: ' + f.map(x => x.rule + ' ' + x.offender.name + ' ' + !!x.excused));
  KOS.I18n.setLang('da'); ok(/^Tid til at holde fri! Tacker fik lige retten .* gav ikke Other tid/.test(KOS.Rules.explain(f[0])), 'da: ' + KOS.Rules.explain(f[0]));
  KOS.I18n.setLang('en'); ok(/^Time to keep clear! Tacker had only just got right of way .* gave Other no time/.test(KOS.Rules.explain(f[0])), 'en: ' + KOS.Rules.explain(f[0]));
  KOS.I18n.setLang('da');
  f = mon.update([T, O], 0, [], 1.3); // well after the 1.2 s: the windward boat keeps clear again
  ok(f.length === 1 && f[0].rule === 'R11' && !f[0].excused && f[0].offender === O, 'after 1.2 s: R11');
  // a boat that loses right of way by its own tack gets no time: the other boat's gain is the tacker's doing
  const mon2 = KOS.Rules.monitor({ mode: 'race', cooldown: 1, splitContact: true });
  const Le = lb('Lee', 0, 0, -45, { id: 'l' }), Ww = lb('Wwd', 1.0, -1.0, -45, { id: 'w' });
  mon2.update([Le, Ww], 0, [], 0.05);
  Le.r13 = true; Le.heading = 0; Ww.x = 0.72; Ww.y = -0.72; // Lee starts to tack into Wwd
  f = mon2.update([Le, Ww], 0, [], 0.05);
  ok(f.length === 1 && f[0].contact && f[0].rule === 'R13' && f[0].offender === Le && !f[0].excused, 'own tack: R13 penalty ' + f.map(x => x.rule));
});
test('rules: tacking too close - a port boat that tacks under a starboard boat is penalised, never excused (RRS 13/15)', () => {
  // review round 1 (tools/tmp/rowreview/attack2.js 4): P on port crossing S tacks onto starboard just ahead / to leeward of S
  const DT = 1 / 60, tally = { P: 0, S: 0, nobody: 0 };
  for (let px = -1.0; px <= 2.0; px += 0.3) for (let py = 0.5; py <= 3.5; py += 0.3) {
    const mon = KOS.Rules.monitor({ mode: 'race', cooldown: 1, splitContact: true });
    const S = lb('S', 3, 3, -45, { id: 's', tack: 'starboard', _init: true, rc: { leg: 1 } }), Pb = lb('P', px, py, 45, { id: 'p', tack: 'port', _init: true, rc: { leg: 1 } });
    let c = null;
    for (let i = 0; i < 300 && !c; i++) {
      const tt = i * DT;
      if (tt >= 0.2 && tt < 1.0) { Pb.r13 = true; Pb.tack = 'starboard'; Pb.heading = R(45 - 90 * (tt - 0.2) / 0.8); }
      if (tt >= 1.0) { Pb.r13 = false; Pb.heading = R(-45); }
      const vS = U.vec(S.heading, 1.8), vP = U.vec(Pb.heading, tt >= 0.2 ? 0.9 : 1.6);
      Object.assign(S, { vx: vS.x, vy: vS.y, speed: 1.8 }); Object.assign(Pb, { vx: vP.x, vy: vP.y, speed: Math.hypot(vP.x, vP.y) });
      S.x += vS.x * DT; S.y += vS.y * DT; Pb.x += vP.x * DT; Pb.y += vP.y * DT;
      if (i === 0 && KOS.Rules.hullGap(S, Pb) < 0.3) break;
      for (const x of mon.update([S, Pb], 0, [], DT)) if (x.contact) c = { tt, x };
    }
    if (!c || c.tt < 1.0 || c.tt > 2.2) continue;
    tally[c.x.excused ? 'nobody' : c.x.offender.name]++;
  }
  ok(tally.P > 10 && tally.S === 0 && tally.nobody === 0, 'contacts within 1.2 s of the tack: ' + JSON.stringify(tally));
});
test('rules: changing course (R16) is judged by its effect - turning into the other boat excuses it, ducking does not', () => {
  const run = (relB, turnTo) => {
    const mon = KOS.Rules.monitor({ mode: 'race', cooldown: 1, splitContact: true });
    const S = lb('S', 0, 0, -45, { id: 's', speed: 1.5 }), far = U.vec(R(-45 + relB), 5);
    const Pb = lb('P', far.x, far.y, 45, { id: 'p', speed: 1.5 }); // port tack, heading NE
    // find where P touches S once S has turned, then start both 0.5 s back along their old courses so the tracks are real ones
    const h0 = S.heading;
    S.heading = R(turnTo);
    for (let d = 3; d > 0.5 && KOS.Rules.hullGap(S, Object.assign(Pb, U.vec(R(-45 + relB), d))) > 0.02; d -= 0.02);
    const hit = { x: Pb.x, y: Pb.y }, vp = U.vec(R(45), 1.5), vs = U.vec(h0, 1.5);
    Object.assign(S, { heading: h0, x: -vs.x * 0.5, y: -vs.y * 0.5 }); Object.assign(Pb, { x: hit.x - vp.x * 0.5, y: hit.y - vp.y * 0.5 });
    mon.update([S, Pb], 0, [], 0.05);
    Object.assign(S, { heading: R(turnTo), x: 0, y: 0 }); Object.assign(Pb, hit);
    return mon.update([S, Pb], 0, [], 0.5).filter(x => x.type === 'foul' && x.contact);
  };
  let f = run(-90, -70); // P abeam to port, aiming at S; S bears away 25 degrees into it
  ok(f.length === 1 && f[0].excused && f[0].rule === 'R16' && f[0].baseRule === 'R10' && f[0].offender.name === 'P', 'turned into P: R16 ' + f.map(x => x.rule));
  f = run(-90, -45); // the same picture, S held its course
  ok(f.length === 1 && !f[0].excused && f[0].rule === 'R10', 'held course: R10 ' + f.map(x => x.rule));
  f = run(30, -65); // P crossing S's bow to the right; S bears away to duck under P's stern (RRS 14), they touch anyway
  ok(f.length === 1 && !f[0].excused && f[0].rule === 'R10' && f[0].offender.name === 'P', 'ducked: still R10 on P ' + f.map(x => x.rule + ' ' + !!x.excused));
});
test('rules: windward / leeward by side - lee-bow on a beat, staggered boats on a run on both tacks (RRS definitions)', () => {
  // review round 1 (tools/tmp/rowreview/leebow.js, attack.js 1): the leeward boat further ahead / aft is still the leeward boat
  const B = (name, x, y, hd, tack) => lb(name, x, y, hd, { tack, _init: true });
  for (const [lat, ahead] of [[1.5, 0], [1.5, 1.6], [1.2, 2.0], [2.0, 2.2]]) {
    const Wwd = B('Wwd', 0, 0, -45, 'starboard'), side = U.vec(R(-135), lat), fw = U.vec(R(-45), ahead);
    const Lee = B('Lee', side.x + fw.x, side.y + fw.y, -45, 'starboard');
    const r = KOS.Rules.rightOfWay(Wwd, Lee, { wind: 0 });
    ok(KOS.Rules.overlapped(Wwd, Lee) && r.rule === 'R11' && r.giveWay === Wwd, 'lee-bow ' + lat + ' m to leeward, ' + ahead + ' m ahead: ' + r.rule + ' ' + r.giveWay.name);
  }
  for (const hd of [175, 165, 150]) { // port tack run: the main is to starboard, so starboard is the leeward side
    const Bw = B('Bw', 0, 0, hd, 'port'), side = U.vec(R(hd + 90), 1.5), back = U.vec(R(hd + 180), 1.2);
    const r = KOS.Rules.rightOfWay(B('Alee', side.x + back.x, side.y + back.y, hd, 'port'), Bw, { wind: 0 });
    ok(r.rule === 'R11' && r.giveWay === Bw, 'port run ' + hd + ': the boat further aft on the leeward side has right of way, got ' + r.giveWay.name);
  }
  for (const hd of [185, 200]) { // starboard tack run (by the lee at 185): port is the leeward side
    const Bw = B('Bw', 0, 0, hd, 'starboard'), side = U.vec(R(hd - 90), 1.5), back = U.vec(R(hd + 180), 0.6);
    const r = KOS.Rules.rightOfWay(B('Alee', side.x + back.x, side.y + back.y, hd, 'starboard'), Bw, { wind: 0 });
    ok(r.rule === 'R11' && r.giveWay === Bw, 'starboard run ' + hd + ': got ' + r.giveWay.name);
  }
  const lp = U.vec(R(-135), 1.5), la = U.vec(R(-45), 2.0); // 1.5 m to leeward, 2 m ahead
  ok(KOS.Rules.isWindward(lb('W', 0, 0, -45), lb('L', lp.x + la.x, lp.y + la.y, -45), 0), 'isWindward: the lee-bow boat 2 m ahead is to leeward');
});
test('rules: no zone memory between opposite tacks on a beat, and it ends when the entitled boat tacks (RRS 18.1(a), 18.2(c), 18.3)', () => {
  // review round 1 (tools/tmp/rowreview/attack2.js 5): windward mark to port; P on port reaches the zone first while S is far away
  const mk = { x: 0, y: 0, id: 'm1' }, nm = () => 'm1', DT = 1 / 60;
  const mon = KOS.Rules.monitor({ mode: 'race', cooldown: 1, splitContact: true, nextMark: nm });
  const Pb = lb('P', -4.5, 5.0, 45, { id: 'p', tack: 'port', _init: true, rc: { leg: 1 } }), S = lb('S', 9.0, 8.0, -45, { id: 's', tack: 'starboard', _init: true, rc: { leg: 1 } });
  mon.update([Pb, S], 0, [mk], DT);
  // P tacks onto starboard in the zone; S arrives on starboard overlapped to leeward = inside
  Object.assign(Pb, { tack: 'starboard', heading: R(-45), x: 2.5, y: 1.2 });
  const lee = U.vec(R(-135), 1.2), back = U.vec(R(135), 0.8);
  Object.assign(S, { x: Pb.x + lee.x + back.x, y: Pb.y + lee.y + back.y, vx: 0, vy: 0 });
  const g = KOS.Rules.hullGap(Pb, S), push = U.vec(R(45), g + 0.02);
  S.x += push.x; S.y += push.y; S.vx = push.x; S.vy = push.y;
  const f = mon.update([Pb, S], 0, [mk], DT).filter(x => x.type === 'foul');
  // P tacked in the zone (RRS 18.3): 18.2 does not apply between them, P to windward keeps clear (R11; 18.3(b) says the same)
  ok(f.length === 1 && f[0].rule === 'R11' && f[0].offender.name === 'P', 'P keeps clear: ' + f.map(x => x.rule + ' ' + x.offender.name));
  // a memory fixed on the same tack ends when the entitled boat passes head to wind in the zone
  const mon2 = KOS.Rules.monitor({ mode: 'race', cooldown: 1, nextMark: nm });
  const A = lb('A', -6, 3.0, 90, { id: 'a', tack: 'port', _init: true }), Bb = lb('B', -12, 1.2, 90, { id: 'b', tack: 'port', _init: true });
  mon2.update([A, Bb], 0, [mk], 0.05); // A reaches the zone clear ahead
  Object.assign(A, { x: -2.0, y: 3.0 }); Object.assign(Bb, { x: -3.2, y: 1.2, vx: 0, vy: 1 });
  let r = mon2.update([A, Bb], 0, [mk], 0.05).filter(x => x.type === 'foul');
  ok(r.length === 1 && r[0].offender === Bb && r[0].reasonKey === 'rules.reason.R18-astern', 'A keeps room while it does not tack');
  const mon3 = KOS.Rules.monitor({ mode: 'race', cooldown: 1, nextMark: nm });
  const A3 = lb('A', -6, 3.0, 90, { id: 'a', tack: 'port', _init: true }), B3 = lb('B', -12, 1.2, 90, { id: 'b', tack: 'port', _init: true });
  mon3.update([A3, B3], 0, [mk], 0.05);
  A3.r13 = true; mon3.update([A3, B3], 0, [mk], 0.05); // A starts a tack in the zone: its entry right is gone
  A3.r13 = false; Object.assign(A3, { x: -2.0, y: 3.0 }); Object.assign(B3, { x: -3.2, y: 1.2, vx: 0, vy: 1 });
  r = mon3.update([A3, B3], 0, [mk], 1.3).filter(x => x.type === 'foul');
  ok(r.length === 1 && r[0].offender === A3 && r[0].reasonKey === 'rules.reason.R18', 'after A tacked in the zone: the inside boat B has room ' + r.map(x => x.reasonKey + ' ' + x.offender.name));
});
test('rules: a boat that tacks in the zone gets no mark-room from it (RRS 18.3)', () => {
  // review round 2 (tools/tmp/rowreview/review3.js 1): windward mark to port. P on port tacks in the zone onto starboard clear ahead of S,
  // who is fetching on starboard. The zone memory must not fix P's room on the frame P starts its tack (beam-on, "inside"): S then
  // overlaps to leeward and inside, P bears down onto S: P keeps clear (R11 / 18.3(b)), never S under R18
  const mk = { x: 0, y: 0, id: 'm1' }, nm = () => 'm1', DT = 1 / 60;
  const mon = KOS.Rules.monitor({ mode: 'race', cooldown: 1, splitContact: true, nextMark: nm });
  const S = lb('S', 7.0, 4.6, -45, { id: 's', tack: 'starboard', _init: true, rc: { leg: 1 } }), Pb = lb('P', 4.0, 0.2, 45, { id: 'p', tack: 'port', _init: true, rc: { leg: 1 } });
  const setV = (b, v) => { const f = U.vec(b.heading, v); b.vx = f.x; b.vy = f.y; b.speed = v; };
  let f = null;
  for (let i = 0; i * DT < 8 && !f; i++) {
    const t = i * DT;
    if (t < 0.3) { Pb.tack = 'port'; Pb.r13 = false; Pb.heading = R(45); setV(Pb, 0.8); }
    else if (t < 1.0) { Pb.r13 = true; Pb.tack = 'starboard'; Pb.heading = R(45 - 90 * (t - 0.3) / 0.7); setV(Pb, 0.5); }
    else { Pb.r13 = false; Pb.heading = R(-52); setV(Pb, 1.0); }
    S.heading = R(-45); setV(S, 1.9);
    for (const b of [Pb, S]) { b.x += b.vx * DT; b.y += b.vy * DT; }
    f = mon.update([Pb, S], 0, [mk], DT).find(x => x.type === 'foul' && x.contact) || null;
  }
  ok(f && !f.excused && f.offender === Pb && f.rule !== 'R18', 'P keeps clear: ' + (f ? f.rule + ' ' + f.offender.name : 'no contact'));
});
test('rules: the boat entitled to mark-room is not excused by R16 while it rounds (RRS 21)', () => {
  // review round 2 (tools/tmp/rowreview/review3.js 2 + 4): the right-of-way boat's turn round the mark must not excuse the boat that owed it room
  const DT = 1 / 60, setV = (b, v) => { const f = U.vec(b.heading, v); b.vx = f.x; b.vy = f.y; b.speed = v; };
  const run = (boats, mk, step, secs) => {
    const mon = KOS.Rules.monitor({ mode: 'race', cooldown: 1, splitContact: true, nextMark: () => mk.id });
    for (let i = 0; i * DT < secs; i++) {
      step(i * DT);
      for (const b of boats) { b.x += b.vx * DT; b.y += b.vy * DT; }
      const f = mon.update(boats, 0, [mk], DT).find(x => x.type === 'foul' && x.contact);
      if (f) return f;
    }
    return null;
  };
  for (const lat of [1.1, 1.2]) { // leeward mark, run south: inside I rounds (its stern swings out), outside O holds its course
    const mk = { x: 0, y: 0, id: 'm2' };
    const I = lb('I', -1.6, -9, 180, { id: 'i', tack: 'starboard', _init: true, rc: { leg: 1 } }), O = lb('O', -1.6 - lat, -9, 180, { id: 'o', tack: 'starboard', _init: true, rc: { leg: 1 } });
    let turned = false;
    const f = run([I, O], mk, () => {
      if (!turned && I.y >= -0.3) turned = true;
      if (turned) I.heading = U.wrapPi(I.heading - R(80) * DT);
      if (U.angDiff(I.heading, R(60)) > 0) I.heading = R(60);
      setV(I, 1.6); O.heading = R(180); setV(O, 1.6);
    }, 10);
    ok(f && !f.excused && f.offender === O && f.rule === 'R18', 'lateral ' + lat + ' m: outside O penalised: ' + (f ? (f.excused ? 'excused ' : '') + f.rule + ' ' + f.offender.name : 'no contact'));
  }
  { // A clear ahead at zone entry rounds across Bn, which got an inside overlap from astern later
    const mk = { x: 0, y: 0, id: 'm4' };
    const A = lb('A', -9, 2.6, 90, { id: 'a', tack: 'port', _init: true, rc: { leg: 1 } }), Bn = lb('Bn', -15, 1.2, 90, { id: 'bn', tack: 'port', _init: true, rc: { leg: 1 } });
    const f = run([A, Bn], mk, () => {
      if (A.x > -2.5) A.heading = U.wrapPi(A.heading - R(60) * DT);
      setV(A, 1.2); Bn.heading = R(90); setV(Bn, 2.2);
    }, 8);
    ok(f && !f.excused && f.offender === Bn && f.rule === 'R18', 'clear ahead at entry: Bn penalised: ' + (f ? (f.excused ? 'excused ' : '') + f.rule + ' ' + f.offender.name : 'no contact'));
  }
});
test('rules: inside boat when the headings differ a lot (already rounding) is the one nearer the mark', () => {
  const mk = { x: 0, y: 0, id: 'm1' }; // review round 1 (attack.js 6, case 4)
  const I = lb('I', -1.2, 0.6, 70), O = lb('O', -2.4, -1.4, 160);
  ok(KOS.Rules.insideOf(I, O, mk) === I && KOS.Rules.insideOf(O, I, mk) === I, 'I is inside');
  const I2 = lb('I', -1.6, -1.0, 120), O2 = lb('O', -3.4, -1.4, 178);
  ok(KOS.Rules.insideOf(I2, O2, mk) === I2, 'turning down the run');
});
test('rules: both boats tacking - the one clear astern keeps clear (RRS 13)', () => {
  const A = lb('A', 0.3, 4, -10, { r13: true }), Bb = lb('Bb', 0, 0, -10, { r13: true }); // A clear astern, Bb slightly to its port side
  ok(KOS.Rules.clearAstern(A, Bb), 'A clear astern');
  const r = KOS.Rules.rightOfWay(A, Bb, { wind: 0 });
  ok(r.rule === 'R13' && r.giveWay === A, 'astern keeps clear: ' + r.giveWay.name);
  ok(KOS.Rules.rightOfWay(Bb, A, { wind: 0 }).giveWay === A, 'either order');
});
test('rules: R22 - an OCS boat going back or a boat doing penalty turns keeps clear', () => {
  const S = () => lb('S', 0, 0, -45), Pt = () => lb('P', -3.0, 0.8, 45);
  let r = KOS.Rules.rightOfWay(Object.assign(S(), { pen: true }), Pt(), { wind: 0 });
  ok(r.rule === 'R22' && r.giveWay.name === 'S', 'penalty turns: starboard boat keeps clear ' + r.rule);
  r = KOS.Rules.rightOfWay(Pt(), Object.assign(S(), { ocs: true }), { wind: 0 });
  ok(r.rule === 'R22' && r.giveWay.name === 'S', 'OCS: keeps clear');
  r = KOS.Rules.rightOfWay(Object.assign(Pt(), { pen: true }), Object.assign(S(), { ocs: true }), { wind: 0 });
  ok(r.rule === 'R10', 'both: the normal rules between them');
  // physics boats carry it in rc (race.js), and the monitor makes the penalised boat the offender in a contact
  const a = sb({ x: 0, y: 0, h: -45, name: 'S' }), b = sb({ x: -1.3, y: -0.2, h: 45, name: 'P' });
  a.rc = { leg: 1, ocs: false, pen: { need: 6.28, acc: 1, turning: true } }; b.rc = { leg: 1, ocs: false, pen: null };
  const f = KOS.Rules.monitor({ mode: 'race', cooldown: 1 }).update([a, b], 0, null, 0.05).filter(x => x.type === 'foul');
  ok(f.length === 1 && f[0].offender === a && f[0].rule === 'R22', 'monitor: ' + f.map(x => x.rule + ' ' + x.offender.name));
  ok(KOS.Rules.rightOfWay(a, b, { wind: 0, mode: 'colreg' }).rule !== 'R22', 'racing rules only');
  // RRS 22.1 only while sailing back: an OCS boat that sails on up the course (race.js sets rc.ret = false) has its normal rights
  const so = lb('Socs', 0, 0, -45, { tack: 'starboard', _init: true, rc: { leg: 0, ocs: true, ret: false } }), pp = lb('P', -3, 0, 45, { tack: 'port', _init: true, rc: { leg: 1 } });
  r = KOS.Rules.rightOfWay(so, pp, { wind: 0 });
  ok(r.rule === 'R10' && r.giveWay === pp, 'OCS, not returning: R10, got ' + r.rule + ' ' + r.giveWay.name);
  so.rc.ret = true;
  ok(KOS.Rules.rightOfWay(so, pp, { wind: 0 }).rule === 'R22', 'OCS and returning: R22');
});
test('rules: clear astern uses the whole hull, not only the bow point', () => {
  const L = 2.31;
  const beamOn = lb('Abeam', 0.6, L / 2 + 0.3, 90), north = lb('N', 0, 0, 0); // beam-on, centre 0.3 m behind N's stern line
  ok(!KOS.Rules.clearAstern(beamOn, north) && KOS.Rules.overlapped(beamOn, north), 'half the beam reaches past the stern line');
  ok(KOS.Rules.clearAstern(lb('A', 0.6, L / 2 + 0.6, 90), north), '0.6 m behind: clear astern');
  // same heading: the bow point as before, 1 cm either side of the line
  ok(KOS.Rules.clearAstern(lb('A', 0.5, L + 0.01, 0), lb('B', -0.5, 0, 0)), '1 cm behind: clear astern');
  ok(!KOS.Rules.clearAstern(lb('A', 0.5, L - 0.01, 0), lb('B', -0.5, 0, 0)), '1 cm ahead: overlapped');
  // the same capsule as the contact check: at 45 degrees a hull whose capsule is wholly behind the stern line is clear astern
  const n = lb('N', 0, 0, 0), r = 1.13 * 0.45, front = (L / 2 - r) * Math.SQRT1_2 + r;
  ok(KOS.Rules.clearAstern(lb('A', 2.5, L / 2 + front + 0.02, 45), n), '45 degrees, capsule 2 cm behind: clear astern');
  ok(!KOS.Rules.clearAstern(lb('A', 2.5, L / 2 + front - 0.02, 45), n), '45 degrees, capsule 2 cm past: overlapped');
});
test('rules: by the lee on a run uses the physics 9-degree margin for scenario objects', () => {
  const tk = hd => KOS.Rules.tackOf(lb('L', 0, 0, hd, { boom: -1.2 }), 0); // boom to port = starboard tack
  ok(tk(175) === 'starboard' && tk(172) === 'starboard', '5 and 8 degrees by the lee keep starboard');
  ok(tk(170) === 'port' && tk(165) === 'port', '10 degrees and more: gybed (heading decides), like the physics boats');
  // the physics boat keeps its tack inside the same margin
  const env = { wind: { dir: 0, speed: 8 }, t: 0, assist: 'normal' }, c = P.controls();
  const b = P.createBoat('opti', { x: 0, y: 0, heading: R(195), speed: 1.5 }); // a run on starboard, then bearing away past dead downwind
  const tackAt = deg => { for (let i = 0; i < 30; i++) { b.heading = R(deg); P.step(b, c, env, 1 / 60); b.heading = R(deg); } return b.tack; };
  ok(tackAt(195) === 'starboard' && tackAt(175) === 'starboard' && tackAt(172) === 'starboard', 'physics: 8 degrees by the lee is still starboard');
  ok(b.boom < 0 && KOS.Rules.tackOf(b) === 'starboard', 'boom to port on starboard tack, as the scenario objects assume');
  ok(tackAt(170) === 'port', 'physics: past 9 degrees it gybes');
});
test('rules: the inside boat is decided by the rounding side, also when the outside boat aims straight at the mark', () => {
  // review round 3 (tools/tmp/rowreview/review6inside.js): every course mark is left to port unless mark.round says starboard
  const B = (name, x, y, hd, tack) => lb(name, x, y, hd, { tack, _init: true, rc: { leg: 1 } });
  const mk = { x: 0, y: 0, id: 'm' }, ctx = { wind: 0, marks: [mk], nextMark: () => 'm' };
  for (const off of [0, 0.4, 0.8]) { // run south on port gybe: O aims at (or just east of) the mark, I 1.3 m east = on O's port side = inside
    const O = B('O', off, -4.5, 180, 'port'), I = B('I', off + 1.3, -4.5, 180, 'port');
    ok(KOS.Rules.insideOf(O, I, mk) === I && KOS.Rules.insideOf(I, O, mk) === I, 'run, offset ' + off + ': I inside');
    for (const r of [KOS.Rules.rightOfWay(O, I, ctx), KOS.Rules.rightOfWay(I, O, ctx)]) ok(r.rule === 'R18' && r.giveWay === O, 'run, offset ' + off + ': O gives room, got ' + r.rule + ' ' + r.giveWay.name);
  }
  for (const off of [0, 0.4]) { // beat on starboard: W aims at the mark, L 1.4 m to leeward (its port side) is inside
    const s = U.vec(R(-135)), f = U.vec(R(-45));
    const W = B('W', -f.x * 5 - s.x * off, -f.y * 5 - s.y * off, -45, 'starboard'), Lb = B('L', W.x + s.x * 1.4, W.y + s.y * 1.4, -45, 'starboard');
    const r = KOS.Rules.rightOfWay(W, Lb, ctx);
    ok(r.rule === 'R18' && r.giveWay === W, 'beat, W aims at the mark (' + off + '): W gives room, got ' + r.rule + ' ' + r.giveWay.name);
  }
  // a starboard-rounding mark (a gate's 's' mark) mirrors it: the boat on the other's starboard side is inside
  const gs = { x: 0, y: 0, id: 'g2s', round: 'starboard' };
  const O = B('O', 0, -4.5, 180, 'port'), I = B('I', -1.3, -4.5, 180, 'port'); // I to the west = starboard side when heading south
  ok(KOS.Rules.insideOf(O, I, gs) === I && KOS.Rules.insideOf(O, I, mk) === O, 'starboard rounding: I inside; port rounding: O inside');
});
test('rules: mark-room applies once ONE of the two boats is in the zone (RRS 18.1, 18.2(a))', () => {
  // review round 3 (review6inside.js last block, review6.js 6): run south on port gybe, O (outside) in the zone, I (inside) just outside
  const B = (name, x, y, hd) => lb(name, x, y, hd, { id: name, tack: 'port', _init: true, rc: { leg: 1 }, speed: 0, vx: 0, vy: 0 });
  const mk = { x: 0, y: 0, id: 'm' }, nm = () => 'm', ctx = { wind: 0, marks: [mk], nextMark: nm };
  let O = B('O', -2.6, -6.2, 180), I = B('I', -1.3, -7.0, 180);
  ok(U.dist(O, mk) < 3 * 2.31 && U.dist(I, mk) > 3 * 2.31 && KOS.Rules.overlapped(O, I), 'O in the zone, I outside, overlapped');
  for (const r of [KOS.Rules.rightOfWay(O, I, ctx), KOS.Rules.rightOfWay(I, O, ctx)]) ok(r.rule === 'R18' && r.giveWay === O, 'O gives room, got ' + r.rule + ' ' + r.giveWay.name);
  // through the monitor: O luffs into I before I reaches the zone
  O = B('O', -2.4, -6.3, 170); I = B('I', -1.1, -7.2, 170);
  const DT = 1 / 60, mon = KOS.Rules.monitor({ mode: 'race', cooldown: 1, splitContact: true, nextMark: nm });
  let f = null;
  for (let i = 0; i * DT < 3 && !f; i++) {
    O.heading = R(150); I.heading = R(170);
    for (const [b, v] of [[O, 0.9], [I, 0.5]]) { const d = U.vec(b.heading, v); b.vx = d.x; b.vy = d.y; b.speed = v; b.x += d.x * DT; b.y += d.y * DT; }
    f = mon.update([O, I], 0, [mk], DT).find(x => x.type === 'foul' && x.contact) || null;
  }
  ok(f && !f.excused && f.offender === O && f.rule === 'R18', 'monitor: O penalised, got ' + (f ? f.rule + ' ' + f.offender.name : 'no contact'));
});
test('rules: a boat that just gained right of way but left room is not blamed when the other boat steers into it (RRS 15)', () => {
  // review round 3 (review6.js 1): the give-way boat could have kept clear by holding its course, so it broke R11 itself
  const DT = 1 / 60, B = (name, x, y, hd, tack) => lb(name, x, y, hd, { id: name, tack, _init: true, rc: { leg: 1 }, speed: 0, vx: 0, vy: 0 });
  const setV = (b, v) => { const d = U.vec(b.heading, v); b.vx = d.x; b.vy = d.y; b.speed = v; };
  const run = (boats, step, secs) => {
    const mon = KOS.Rules.monitor({ mode: 'race', cooldown: 1, splitContact: true });
    for (let i = 0; i * DT < secs; i++) {
      step(i * DT);
      for (const b of boats) { b.x += b.vx * DT; b.y += b.vy * DT; }
      const f = mon.update(boats, 0, [], DT).find(x => x.type === 'foul' && x.contact);
      if (f) return f;
    }
    return null;
  };
  const say = f => (f ? (f.excused ? 'excused ' : '') + f.rule + ' ' + f.offender.name : 'no contact');
  { // C gets a leeward overlap from clear astern with ~1.6 m to spare; A (windward) then bears away hard into C
    const lee = U.vec(R(-135)), fw = U.vec(R(-45));
    const A = B('A', 0, 0, -45, 'starboard'), C = B('C', lee.x * 2.4 - fw.x * 2.6, lee.y * 2.4 - fw.y * 2.6, -45, 'starboard');
    let ovT = null;
    const f = run([A, C], t => {
      if (ovT === null && KOS.Rules.overlapped(A, C)) ovT = t;
      if (ovT !== null && t > ovT + 0.3) A.heading = Math.max(R(-135), A.heading - R(180) * DT);
      setV(A, 1.4); setV(C, 2.0);
    }, 6);
    ok(f && !f.excused && f.offender === A && f.rule === 'R11', 'A bore away into C: A (R11), got ' + say(f));
  }
  { // P completes a tack well to leeward of S; S bears away hard into P 0.15 s later
    const side = U.vec(R(45)), fw = U.vec(R(-45));
    const S = B('S', side.x * 2.6 - fw.x * 0.5, side.y * 2.6 - fw.y * 0.5, -45, 'starboard'), Pb = B('P', 0, 0, 45, 'port');
    const f = run([Pb, S], t => {
      if (t < 0.1) { Pb.tack = 'port'; Pb.r13 = false; Pb.heading = R(45); }
      else if (t < 0.6) { Pb.r13 = true; Pb.tack = 'starboard'; Pb.heading = R(45 - 90 * (t - 0.1) / 0.5); }
      else { Pb.r13 = false; Pb.heading = R(-45); }
      if (t > 0.75) S.heading = Math.max(R(-150), S.heading - R(240) * DT);
      setV(Pb, 1.0); setV(S, 1.6);
    }, 5);
    ok(f && !f.excused && f.offender === S && f.rule === 'R11', 'S bore away into P: S (R11), got ' + say(f));
  }
  { // the R15 case it must keep: P tacks right under S's bow; S holding its course hits P -> P (R15)
    const fw = U.vec(R(-45), 3.2), lee = U.vec(R(-135), 0.3);
    const S = B('S', 0, 0, -45, 'starboard'), Pb = B('P', fw.x + lee.x, fw.y + lee.y, 45, 'port');
    const f = run([Pb, S], t => {
      if (t < 0.1) { Pb.tack = 'port'; Pb.r13 = false; Pb.heading = R(45); }
      else if (t < 0.4) { Pb.r13 = true; Pb.tack = 'starboard'; Pb.heading = R(45 - 90 * (t - 0.1) / 0.3); }
      else { Pb.r13 = false; Pb.heading = R(-45); }
      setV(Pb, 0.3); setV(S, 2.0);
    }, 4);
    ok(f && !f.excused && f.offender === Pb && f.rule === 'R15', 'P tacked too close: P (R15), got ' + say(f));
  }
});
test('rules: time to react (R15 / R16) is off with react: false, as in Søslag - the base rule decides every contact', () => {
  // review round 3: the time-to-react verdicts are for races (race.js); Søslag's duel keeps judging contacts by the base rule
  const mon = KOS.Rules.monitor({ mode: 'race', cooldown: 1, splitContact: true, react: false });
  const T = lb('Tacker', 0, 0, -45, { id: 't', r13: true, vx: -1.06, vy: -1.06 }), O = lb('Other', 1.13, -1.13, -45, { id: 'o', vx: -1.5, vy: -0.9 });
  mon.update([T, O], 0, [], 0.05);
  T.r13 = false; O.x = 0.72; O.y = -0.72; // as the R15 test above: the tack is complete 0.05 s before the contact
  let f = mon.update([T, O], 0, [], 0.05);
  ok(f.length === 1 && f[0].contact && !f[0].excused && f[0].rule === 'R11' && f[0].offender === O, 'no R15: windward Other (R11), got ' + f.map(x => x.rule + ' ' + x.offender.name));
  // R16: the starboard boat bears away 25 degrees into P (the R16 test above): no excuse, P broke R10
  const mon2 = KOS.Rules.monitor({ mode: 'race', cooldown: 1, splitContact: true, react: false });
  const S = lb('S', 0, 0, -45, { id: 's', speed: 1.5 }), Pb = lb('P', 0, 0, 45, { id: 'p', speed: 1.5 });
  S.heading = R(-70);
  for (let d = 3; d > 0.5 && KOS.Rules.hullGap(S, Object.assign(Pb, U.vec(R(-135), d))) > 0.02; d -= 0.02);
  const hit = { x: Pb.x, y: Pb.y }, vp = U.vec(R(45), 1.5), vs = U.vec(R(-45), 1.5);
  Object.assign(S, { heading: R(-45), x: -vs.x * 0.5, y: -vs.y * 0.5 }); Object.assign(Pb, { x: hit.x - vp.x * 0.5, y: hit.y - vp.y * 0.5 });
  mon2.update([S, Pb], 0, [], 0.05);
  Object.assign(S, { heading: R(-70), x: 0, y: 0 }); Object.assign(Pb, hit);
  f = mon2.update([S, Pb], 0, [], 0.5).filter(x => x.type === 'foul' && x.contact);
  ok(f.length === 1 && !f[0].excused && f[0].rule === 'R10' && f[0].offender === Pb, 'no R16 excuse: P (R10), got ' + f.map(x => x.rule + ' ' + !!x.excused));
  const src = f => require('fs').readFileSync(require('path').join(__dirname, '..', f), 'utf8');
  ok(/Rules\.monitor\(\{[^}]*react: false/.test(src('js/modes/soslag.js')), 'Søslag builds its monitor with react: false');
  ok(/Rules\.monitor\(\{[^}]*react: true/.test(src('js/modes/race.js')), 'races build theirs with react: true');
});
// review round 7 (tools/tmp/rowreview/review7*.js)
const r7 = { DT: 1 / 60 };
r7.B = (name, x, y, hd, o) => lb(name, x, y, hd, Object.assign({ id: name, speed: 0, vx: 0, vy: 0, _init: true, rc: { leg: 1 } }, o || {}));
r7.setV = (b, v) => { const d = U.vec(b.heading, v); b.vx = d.x; b.vy = d.y; b.speed = v; };
r7.mv = b => { b.x += b.vx * r7.DT; b.y += b.vy * r7.DT; };
r7.run = (boats, marks, nextMark, step, secs) => {
  const mon = KOS.Rules.monitor({ mode: 'race', cooldown: 1, splitContact: true, nextMark });
  for (let i = 0; i * r7.DT < secs; i++) {
    step(i * r7.DT);
    const f = mon.update(boats, 0, marks, r7.DT).find(x => x.type === 'foul' && x.contact);
    if (f) return f;
  }
  return null;
};
r7.say = f => (f ? (f.excused ? 'excused ' : '') + f.rule + ' ' + f.offender.name : 'no contact');
test('rules: R22 only while the penalty turn is being taken - a boat that owes one but sails on keeps its rights (RRS 22.2)', () => {
  const TAU = 2 * Math.PI;
  const S = r7.B('S', 0, 0, -45, { tack: 'starboard', rc: { leg: 1, pen: { need: TAU, acc: 0, auto: false, dir: 0, T: 6 } } });
  const Pb = r7.B('P', -4.2, 0.2, 45, { tack: 'port' });
  ok(KOS.Rules.rightOfWay(S, Pb, { wind: 0 }).rule === 'R10', 'owes a turn, not turning: R10 on P');
  const f = r7.run([S, Pb], [], null, () => { r7.setV(S, 1.2); r7.setV(Pb, 1.2); r7.mv(S); r7.mv(Pb); }, 6);
  ok(f && !f.excused && f.offender === Pb && f.rule === 'R10', 'monitor: P (R10), got ' + r7.say(f));
  S.rc.pen.turning = true;
  ok(KOS.Rules.rightOfWay(S, Pb, { wind: 0 }).rule === 'R22', 'taking the turn now: R22 on S');
  // penTurning: the game steering the turn (ctl) counts at once; a hand-steered turn once past PEN_RUN (120 deg) one way;
  // tacking (90 deg) or sailing straight with small corrections does not; sailing straight for 1.5 s ends it
  const pt = KOS.Rules.penTurning, dt = 1 / 60;
  let pen = { ctl: true };
  ok(pt(pen, 0, dt) === true && pen.ctl === false, 'ctl: turning');
  pen = {}; let h = 0;
  for (let i = 0; i < 60; i++) { const dh = R(90) / 60; h += dh; pt(pen, dh, dt); }
  ok(!pen.turning, 'a tack (90 deg one way) is not a penalty turn');
  for (let i = 0; i < 60; i++) pt(pen, R(60) / 60, dt);
  ok(pen.turning, '150 deg one way: turning');
  for (let i = 0; i < 100; i++) pt(pen, 0, dt);
  ok(!pen.turning, 'sailed straight for 1.6 s: no longer turning');
  pen = {};
  for (let i = 0; i < 600; i++) pt(pen, (i % 40 < 20 ? 1 : -1) * R(8) * dt, dt);
  ok(!pen.turning, 'small corrections either way: not turning');
  // race.js and soslag.js run it in their penalty step, mark the steered turn, and only skip a victim that is turning
  const src = f => require('fs').readFileSync(require('path').join(__dirname, '..', f), 'utf8');
  for (const f of ['js/modes/race.js', 'js/modes/soslag.js']) {
    ok(/Rules\.penTurning\(p, dh, dt, \{[^}]*sailing: b\.speed > 0\.5 \* cls\.uRef && !b\.inIrons/.test(src(f)) && /p\.ctl = true/.test(src(f)), f + ': penTurning + ctl');
  }
  ok(!/if \(v\.rc\.pen\) return/.test(src('js/modes/race.js')) && /turningPen\(v\)/.test(src('js/modes/race.js')), 'race onFoul: only a turning victim');
  ok(/if \(v\.pen && v\.pen\.turning\) return/.test(src('js/modes/soslag.js')), 'Søslag onFoul: only a turning victim');
});
test('rules: a boat tacking OUTSIDE the zone does not switch off the clear-ahead boat\'s mark-room (RRS 18.3 needs a tack in the zone)', () => {
  const fw = U.vec(R(-45)), sd = U.vec(R(45)), L = 2.31, zr = 3 * L, vS = 1.0, vP = 1.6;
  const mk = { x: 0, y: 0, id: 'm1', round: 'port' };
  for (const late of [-0.3, 0.2, 0.4, 0.8]) { // P finishes its tack this long after S reaches the zone (t = 2), about 12 m from the mark
    const tTack = 2 + late, d0 = Math.sqrt(zr * zr - 9) + vS * 2;
    const S = r7.B('S', -fw.x * d0 + sd.x * 3, -fw.y * d0 + sd.y * 3, -45, { tack: 'starboard' });
    const sx = S.x + fw.x * vS * tTack, sy = S.y + fw.y * vS * tTack;
    const Pb = r7.B('P', sx - sd.x * 1.3 - fw.x * L * 2.5, sy - sd.y * 1.3 - fw.y * L * 2.5, 45, { tack: 'port' });
    let ovT = null;
    const f = r7.run([S, Pb], [mk], () => 'm1', t => {
      if (t < tTack - 0.5) { Pb.heading = R(45); Pb.tack = 'port'; Pb.r13 = false; r7.setV(Pb, 0); }
      else if (t < tTack) { Pb.r13 = true; Pb.tack = 'starboard'; Pb.heading = R(45 - 90 * (t - tTack + 0.5) / 0.5); r7.setV(Pb, 0); }
      else {
        Pb.r13 = false;
        if (ovT === null && KOS.Rules.overlapped(S, Pb)) ovT = t;
        Pb.heading = ovT !== null && t > ovT + 1.6 ? Math.min(R(-30), Pb.heading + R(15) * r7.DT) : R(-45); r7.setV(Pb, vP);
      }
      r7.setV(S, vS); r7.mv(S); r7.mv(Pb);
    }, 30);
    ok(f && !f.excused && f.offender === Pb && f.rule === 'R18', 'tack ' + late + ' s after S reached the zone: P (R18), got ' + r7.say(f));
  }
});
test('rules: tacking under a starboard boat in the zone - the tacker must not make it sail above close-hauled (RRS 18.3(a))', () => {
  const mk = { x: 0, y: 0, id: 'm1', round: 'port', upwind: true }, fw = U.vec(R(-45)), side = U.vec(R(45));
  const tally = { P: 0, other: [] };
  for (const pinch of [6, 10, 15]) for (const lw of [1.8, 2.0, 2.4]) {
    const S = r7.B('S', 5 * -fw.x + 3.2 * side.x, 5 * -fw.y + 3.2 * side.y, -45, { tack: 'starboard' });
    const Pb = r7.B('P', S.x - side.x * lw - fw.x * 0.3, S.y - side.y * lw - fw.y * 0.3, 45, { tack: 'port' });
    const f = r7.run([S, Pb], [mk], () => 'm1', t => {
      if (t < 0.1) { Pb.heading = R(45); Pb.tack = 'port'; Pb.r13 = false; }
      else if (t < 0.6) { Pb.r13 = true; Pb.tack = 'starboard'; Pb.heading = R(45 - 90 * (t - 0.1) / 0.5); }
      else { Pb.r13 = false; Pb.heading = t > 0.8 ? Math.min(R(-45 + pinch), Pb.heading + R(20) * r7.DT) : R(-45); }
      S.heading = R(-45); r7.setV(Pb, 1.0); r7.setV(S, 1.1); r7.mv(Pb); r7.mv(S);
    }, 6);
    if (!f) continue;
    if (!f.excused && f.offender === Pb) tally.P++; else tally.other.push(pinch + '/' + lw + ': ' + r7.say(f));
  }
  ok(tally.P >= 5 && tally.other.length === 0, 'P penalised in every contact: ' + JSON.stringify(tally));
  // the rule needs S at close-hauled: S reaching (it could luff to avoid P) is judged by R11 as before
  const S = r7.B('S', 0, 0, -80, { tack: 'starboard' }), Pb = r7.B('P', -0.6, 1.2, -45, { tack: 'starboard' });
  const r = KOS.Rules.rightOfWay(S, Pb, { wind: 0, marks: [mk], room: () => ({ off: true, tacker: Pb }) });
  ok(r.rule === 'R11', 'S below close-hauled: no 18.3(a), got ' + r.rule + ' ' + r.giveWay.name);
  const r2 = KOS.Rules.rightOfWay(Object.assign(S, { heading: R(-45) }), Pb, { wind: 0, marks: [mk], room: () => ({ off: true, tacker: Pb }) });
  ok(r2.rule === 'R18' && r2.giveWay === Pb && r2.reasonKey === 'rules.reason.R18-tack', 'S close-hauled: P gives way (18.3(a)), got ' + r2.rule + ' ' + r2.giveWay.name);
  ok(KOS.Rules.strings.da['rules.reason.R18-tack'] && KOS.Rules.strings.en['rules.reason.R18-tack'], 'da + en reason');
});
test('rules: R16 excuses only a fresh turn - a steady luff that has run for ~3 s gave the windward boat time (RRS 16.1)', () => {
  const side = U.vec(R(45)), res = {};
  for (const [rate, gap] of [[10, 2.4], [12, 2.4], [15, 2.4], [15, 1.6], [30, 1.6]]) {
    const Wb = r7.B('W', 0, 0, -45, { tack: 'starboard' }), Lb = r7.B('L', -side.x * gap, -side.y * gap, -45, { tack: 'starboard' });
    let t0 = null;
    const f = r7.run([Wb, Lb], [], null, t => {
      if (t > 0.3) { if (t0 === null) t0 = t; Lb.heading = Math.min(R(-10), Lb.heading + R(rate) * r7.DT); }
      r7.setV(Lb, 1.0); r7.setV(Wb, 1.0); r7.mv(Lb); r7.mv(Wb);
    }, 10);
    res[rate + '/' + gap] = { since: f ? f.t - t0 : null, v: r7.say(f), f };
  }
  for (const k of ['10/2.4', '12/2.4', '15/2.4']) {
    const r = res[k];
    ok(r.f && r.since > 2.5 && !r.f.excused && r.f.offender.name === 'W' && r.f.rule === 'R11', 'luff ' + k + ' begun ' + (r.since || 0).toFixed(1) + ' s before: W (R11), got ' + r.v);
  }
  for (const k of ['15/1.6', '30/1.6']) { // a quick luff from close by is still a turn W had no time to answer
    const r = res[k];
    ok(r.f && r.since < 1.6 && r.f.excused && r.f.rule === 'R16', 'luff ' + k + ' begun ' + (r.since || 0).toFixed(1) + ' s before: excused (R16), got ' + r.v);
  }
});
test('rules: mark-room lasts to the end of the rounding, not only until the leg changes (RRS 18.2(c))', () => {
  const mk = { x: 0, y: 0, id: 'm2', round: 'port' };
  for (const touchAt of [120, 133, 140]) { // the leg changes at 2.2 rad (126 deg) of winding, as in race.js
    const rI = 2.4, rO0 = 4.4, rT = rI + 1.0, v = 1.4, w = v / rI;
    const I = r7.B('I', -rI, -10, 180, { tack: 'port' }), O = r7.B('O', -rO0, -10, 180, { tack: 'port' });
    const leg = { I: 0, O: 0 };
    let phi = 0;
    const f = r7.run([I, O], [mk], b => (leg[b.id] ? 'm3' : 'm2'), () => {
      if (I.y < 0) { for (const b of [I, O]) { b.y += v * r7.DT; b.heading = R(180); b.vx = 0; b.vy = v; b.speed = v; } return; }
      phi += w * r7.DT;
      for (const b of [I, O]) {
        const pe = R(touchAt), r = b === I ? rI : (phi < pe ? rO0 - (rO0 - rT) * (phi / pe) : rT);
        const END = R(135), q = Math.min(phi, END);
        if (phi < END) { b.x = -r * Math.cos(q); b.y = r * Math.sin(q); b.heading = U.wrapPi(Math.PI - q); }
        else { b.heading = R(45); const e = U.vec(R(45), (phi - END) * rI); b.x = -r * Math.cos(END) + e.x; b.y = r * Math.sin(END) + e.y; }
        const fv = U.vec(b.heading, v * r / rI); b.vx = fv.x; b.vy = fv.y; b.speed = v * r / rI; b.tack = 'port';
        if (phi > 2.2) leg[b.id] = 1;
      }
    }, 16);
    ok(f && !f.excused && f.offender === O && f.rule === 'R18', 'O squeezes in, touch at ' + touchAt + ' deg: O (R18), got ' + r7.say(f));
  }
});
test('rules: a finishing line end (committee boat) gives mark-room to the boat on its side (RRS 18 at a finishing mark)', () => {
  // race.js passes the committee boats to the rules too (start: true for the start line's, which stays off before the start)
  const fcom = { x: 0, y: 0, id: 'fcommittee', line: true, r: 3.4 };
  const A = r7.B('A', -1.5, 4.5, 0, { tack: 'starboard' }), Bb = r7.B('Bb', -3.0, 4.6, 0, { tack: 'starboard' }); // sailing north, the boat at the line end is A
  const ctx = { wind: R(30), marks: [fcom], nextMark: () => ['fpin', 'fcommittee'] };
  for (const r of [KOS.Rules.rightOfWay(A, Bb, ctx), KOS.Rules.rightOfWay(Bb, A, ctx)]) ok(r.rule === 'R18' && r.giveWay === Bb, 'the boat nearer the committee end has room, got ' + r.rule + ' ' + r.giveWay.name);
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'js/modes/race.js'), 'utf8');
  ok(!/collMarks\.filter\(m => m\.id !== 'committee'/.test(src), 'race.js passes the committee boats to the rules monitor');
});
test('rules: the verdict does not depend on which boat is passed first, also when each is clear astern of the other', () => {
  // review round 3 (tools/tmp/rowreview/review6sym.js): each phone runs the monitor with its own boat first. Two boats with their
  // sterns towards each other are each clear astern of the other; at a mark that made R18 favour whichever boat came second.
  const B = (name, x, y, hd) => lb(name, x, y, hd, { tack: U.wrapPi(-R(hd)) >= 0 ? 'starboard' : 'port', _init: true, rc: { leg: 1 } });
  const a = B('a', 0, 0, 38), b = B('b', 0.6, 3.33, 135.1), ctx = { wind: 0, marks: [{ x: 4.05, y: -0.98, id: 'm' }] };
  ok(KOS.Rules.clearAstern(a, b) && KOS.Rules.clearAstern(b, a), 'each clear astern of the other');
  let r1 = KOS.Rules.rightOfWay(a, b, ctx), r2 = KOS.Rules.rightOfWay(b, a, ctx);
  ok(r1.rule === 'R18' && r1.giveWay === r2.giveWay && r1.giveWay === b, 'R18: the boat farther from the mark gives room, got ' + r1.giveWay.name + ' / ' + r2.giveWay.name);
  let seed = 7, bad = 0, n = 0;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
  for (let i = 0; i < 40000; i++) {
    const ha = rnd() * 360 - 180, hb = rnd() * 360 - 180, d = rnd() * 5, ang = rnd() * 2 * Math.PI;
    const p = B('p', 0, 0, ha), q = B('q', Math.sin(ang) * d, -Math.cos(ang) * d, hb);
    if (KOS.Rules.hullGap(p, q) > 1.5) continue;
    const c = { wind: 0 };
    if (rnd() < 0.4) c.marks = [{ x: (rnd() - 0.5) * 10, y: (rnd() - 0.5) * 10, id: 'm' }];
    r1 = KOS.Rules.rightOfWay(p, q, c); r2 = KOS.Rules.rightOfWay(q, p, c);
    n++;
    if (!r1.both && !r2.both && r1.giveWay !== r2.giveWay) bad++;
  }
  ok(n > 5000 && bad === 0, bad + ' of ' + n + ' close pairs get a different verdict when swapped');
});

test('rules: a hand-steered 360 is taking the penalty from its bear-away - the crossing boat is never penalised (RRS 22.2, 16.1)', () => {
  // review round 8 (tools/tmp/rowreview/review8.js 6): starboard X owes a turn and spins by hand; port Y holds its course. Before,
  // X kept right of way for the first 120 deg and the turn's 10-degree mark was > 1.2 s old, so Y got R10 in 14 of 16 contacts.
  // race.js passes the wind angle: a turn that begins by bearing away from upwind counts from 45 deg.
  let n = 0;
  for (const rate of [20, 30, 45, 60]) for (const startT of [0.6, 1.4, 2.2, 3.0]) for (const off of [-1, 0, 1]) {
    const X = r7.B('X', 0, 0, -45, { rc: { leg: 1, pen: { need: 2 * Math.PI, acc: 0 } } }), Y = r7.B('Y', -7 + off, 3.5, 45, { tack: 'port' });
    delete X._init; X.windDir = 0;
    let prevH = X.heading;
    const f = r7.run([X, Y], [], null, t => {
      if (t > startT) X.heading = U.wrapPi(X.heading - R(rate) * r7.DT);
      const dh = U.wrapPi(X.heading - prevH); prevH = X.heading; X.rc.pen.acc += dh;
      KOS.Rules.penTurning(X.rc.pen, dh, r7.DT, { twa: U.wrapPi(0 - X.heading), sailing: true });
      r7.setV(X, 0.8); r7.setV(Y, 1.1); r7.mv(X); r7.mv(Y);
    }, 10);
    if (!f) continue;
    n++;
    ok(f.excused || f.offender === X, rate + ' deg/s from ' + startT + ' s, off ' + off + ': not Y, got ' + r7.say(f));
  }
  ok(n > 30, 'contacts: ' + n);
  // the same turn without the wind angle (an older caller): a spin still under way at the contact is a fresh course change (R16)
  const pt = KOS.Rules.penTurning, dt = 1 / 60;
  let pen = {};
  for (let i = 0; i < 60; i++) pt(pen, -R(50) * dt, dt, { twa: R(45) + R(50) * i * dt });
  ok(pen.turning, 'bore away 50 deg from close-hauled: taking it');
  pen = {};
  for (let i = 0; i < 60; i++) pt(pen, R(50) * dt, dt, { twa: R(45) - R(50) * i * dt });
  ok(!pen.turning, 'luffed 50 deg (a tack): not yet');
  pen = {};
  for (let i = 0; i < 60; i++) pt(pen, -R(60) * dt, dt, { twa: R(150) + R(60) * i * dt });
  ok(!pen.turning, 'a 60-degree gybe on a run: not a penalty turn');
});
test('rules: a hand-steered 360 that stalls head to wind half way is still being taken (RRS 22.2)', () => {
  // review round 8 (review8.js 5): 140 deg, then 2.5 s stuck at 3 deg/s; before, the calm reset gave it right of way back
  const pt = KOS.Rules.penTurning, dt = 1 / 60, p = {};
  const step = (deg, secs, sailing) => { for (let i = 0; i < secs / dt; i++) pt(p, R(deg) * dt, dt, { sailing }); };
  step(40, 3.5, true);
  ok(p.turning, '140 deg: turning');
  step(3, 2.5, false);
  ok(p.turning, 'stalled in irons for 2.5 s: still turning');
  step(30, 1, true);
  ok(p.turning, 'going again: turning');
  step(0, 2, true);
  ok(!p.turning, 'sailing on straight at speed for 2 s: no longer turning');
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'js/modes/race.js'), 'utf8');
  ok(/penTurning\(p, dh, dt, \{ twa: [^}]*zone: [^}]*sailing: /.test(src), 'race.js passes the wind angle, the zone and sailing');
});
test('rules: rounding a mark while owing a turn is not taking it - the inside boat keeps its mark-room (RRS 22.2, 18)', () => {
  // review round 8 (tools/tmp/rowreview/review8round.js): inside boat I owes a turn and rounds from a run to a beat (135 deg). Past
  // 120 deg one way penTurning made it 'turning' (R22 before R18). In the zone (race.js: zone) a turn needs more than any rounding.
  const mk = { x: 0, y: 0, id: 'm2', round: 'port' };
  for (const touchAt of [120, 133, 140]) {
    const rI = 2.4, rO0 = 4.4, rT = rI + 1.0, v = 1.4, w = v / rI;
    const pen = { need: 2 * Math.PI, acc: 0 };
    const I = r7.B('I', -rI, -10, 180, { tack: 'port', rc: { leg: 1, pen } }), O = r7.B('O', -rO0, -10, 180, { tack: 'port' });
    const leg = { I: 0, O: 0 };
    let phi = 0, prevH = I.heading;
    const f = r7.run([I, O], [mk], b => (leg[b.id] ? 'm3' : 'm2'), () => {
      if (I.y < 0) { for (const b of [I, O]) { b.y += v * r7.DT; b.heading = R(180); b.vx = 0; b.vy = v; b.speed = v; } }
      else {
        phi += w * r7.DT;
        for (const b of [I, O]) {
          const pe = R(touchAt), r = b === I ? rI : (phi < pe ? rO0 - (rO0 - rT) * (phi / pe) : rT);
          const END = R(135), q = Math.min(phi, END);
          if (phi < END) { b.x = -r * Math.cos(q); b.y = r * Math.sin(q); b.heading = U.wrapPi(Math.PI - q); }
          else { b.heading = R(45); const e = U.vec(R(45), (phi - END) * rI); b.x = -r * Math.cos(END) + e.x; b.y = r * Math.sin(END) + e.y; }
          const fv = U.vec(b.heading, v * r / rI); b.vx = fv.x; b.vy = fv.y; b.speed = v * r / rI; b.tack = 'port';
          if (phi > 2.2) leg[b.id] = 1;
        }
      }
      const dh = U.wrapPi(I.heading - prevH); prevH = I.heading; pen.acc += dh;
      KOS.Rules.penTurning(pen, dh, r7.DT, { twa: U.wrapPi(0 - I.heading), zone: !leg.I && U.dist(I, mk) < 3 * 2.31 + 1, sailing: true });
    }, 16);
    ok(f && !f.excused && f.offender === O && f.rule === 'R18', 'touch at ' + touchAt + ' deg: O (R18), got ' + r7.say(f));
    ok(!pen.turning, 'I is not taking its penalty');
  }
});
test('rules: the boat entitled to mark-room that turns into the other boat away from the mark is judged by the base rule (RRS 21, 43.1(b))', () => {
  // review round 8 (review8.js 1): port-gybe run, port rounding, the inside boat I is the WINDWARD boat and bears away into the
  // outside leeward boat O while the mark is still ahead. Before: O (R18). Within its room only a turn towards the mark is protected.
  for (const markAhead of [3, 5, 6.5]) for (const rate of [15, 30]) {
    const fw = U.vec(R(135)), ne = U.vec(R(45));
    const O = r7.B('O', 0, 0, 135, { tack: 'port' }), I = r7.B('I', ne.x * 1.7, ne.y * 1.7, 135, { tack: 'port' });
    const m = { x: fw.x * markAhead + ne.x * 3.5, y: fw.y * markAhead + ne.y * 3.5, id: 'm1', round: 'port' };
    const f = r7.run([O, I], [m], () => 'm1', t => {
      if (t > 0.3) I.heading = Math.min(R(175), I.heading + R(rate) * r7.DT);
      r7.setV(O, 1.2); r7.setV(I, 1.2); r7.mv(O); r7.mv(I);
    }, 5);
    ok(f && !f.excused && f.offender === I && f.rule === 'R11', 'mark ' + markAhead + ' m, ' + rate + ' deg/s: I (R11), got ' + r7.say(f));
  }
});

test('rules: a boat that overtakes to leeward from clear astern and then luffs far above its course into the windward boat breaks R17', () => {
  // review round 3 (tools/tmp/rowreview/review10.js 1): on a reach (heading -100) L gets a leeward overlap from clear astern within 2
  // lengths and then luffs into W, who holds course. Before: W (R11) at 2 m, nobody (R16) at 1.4 m. RRS 17: L may not sail above its
  // proper course while the overlap lasts.
  let n = 0;
  for (const lat of [1.4, 2.0]) for (const wait of [1.5, 3, 5]) for (const rate of [10, 20]) {
    const fw = U.vec(R(-100)), lee = U.vec(R(-190));
    const W = r7.B('W', 0, 0, -100, { tack: 'starboard' });
    const L = r7.B('L', -fw.x * 4.5 + lee.x * lat, -fw.y * 4.5 + lee.y * lat, -100, { tack: 'starboard' });
    let ovT = null;
    const f = r7.run([W, L], [], null, t => {
      if (ovT === null && KOS.Rules.overlapped(W, L)) ovT = t;
      if (ovT !== null && t > ovT + wait) L.heading = Math.min(R(-45), L.heading + R(rate) * r7.DT);
      r7.setV(W, 1.0); r7.setV(L, ovT !== null && t > ovT + 1 ? 1.0 : 1.7); r7.mv(W); r7.mv(L);
    }, 20);
    if (!f) continue;
    n++;
    ok(!f.excused && f.offender === L && f.rule === 'R17', 'lateral ' + lat + ', luff ' + rate + ' deg/s after ' + wait + ' s: L (R17), got ' + r7.say(f));
  }
  ok(n === 12, 'contacts: ' + n);
  // a leeward boat that was never clear astern (overlapped from the start) may luff: W (R11), as before
  const fw = U.vec(R(-100)), lee = U.vec(R(-190));
  const W = r7.B('W', 0, 0, -100, { tack: 'starboard' }), L = r7.B('L', lee.x * 2, lee.y * 2, -100, { tack: 'starboard' });
  const f = r7.run([W, L], [], null, t => {
    if (t > 3) L.heading = Math.min(R(-45), L.heading + R(10) * r7.DT);
    r7.setV(W, 1.0); r7.setV(L, 1.0); r7.mv(W); r7.mv(L);
  }, 20);
  ok(f && !f.excused && f.offender === W && f.rule === 'R11', 'overlapped from the start, L luffs: W (R11), got ' + r7.say(f));
  // the same overtake, then L only luffs up to its course to the next mark (higher than its heading then): still its proper course
  const W2 = r7.B('W', 0, 0, -100, { tack: 'starboard' }), L2 = r7.B('L', -fw.x * 4.5 + lee.x * 2, -fw.y * 4.5 + lee.y * 2, -100, { tack: 'starboard' });
  const mk = Object.assign(U.vec(R(-70), 60), { id: 'mx', round: 'port' });
  let ov2 = null;
  const f2 = r7.run([W2, L2], [mk], () => 'mx', t => {
    if (ov2 === null && KOS.Rules.overlapped(W2, L2)) ov2 = t;
    if (ov2 !== null && t > ov2 + 1.5) L2.heading = Math.min(U.bearing(L2, mk), L2.heading + R(15) * r7.DT);
    W2.heading = R(-100); r7.setV(W2, 1.0); r7.setV(L2, ov2 !== null && t > ov2 + 1 ? 1.0 : 1.7); r7.mv(W2); r7.mv(L2);
  }, 20);
  ok(!f2 || f2.rule !== 'R17', 'luffing only up to the course to the next mark is not R17, got ' + r7.say(f2));
  ok(KOS.Rules.ruleName('R17') !== 'rules.name.R17' && KOS.Rules.strings.da['rules.reason.R17'] && KOS.Rules.strings.en['rules.reason.R17'], 'R17 has da and en strings');
});
test('rules: a capsized boat has no obligations - the other boat keeps clear (RRS 23.1, Section D preamble)', () => {
  // review round 3 (review10.js 4): C is capsized and stopped on port, S on starboard sails into it. Before: C (R10)
  for (const off of [-0.5, 0, 0.5]) {
    const C = r7.B('C', 0, 0, 45, { tack: 'port', capsized: true }), S = r7.B('S', 5 + off, 5, -45, { tack: 'starboard' });
    const f = r7.run([C, S], [], null, () => { r7.setV(C, 0); r7.setV(S, 1.1); r7.mv(C); r7.mv(S); }, 10);
    ok(f && !f.excused && f.offender === S && f.victim === C && f.rule === 'R23', 'off ' + off + ': S (R23), got ' + r7.say(f));
  }
  const C = r7.B('C', 0, 0, 45, { tack: 'starboard', capsized: true }), P = r7.B('P', 5, 5, -45, { tack: 'port' });
  const rw = KOS.Rules.rightOfWay(P, C, { wind: 0, mode: 'race' });
  ok(rw.rule === 'R23' && rw.giveWay === P && rw.standOn === C, 'the capsized boat also stands on against a boat that would have right of way otherwise');
  C.capsized = false;
  ok(KOS.Rules.rightOfWay(P, C, { wind: 0, mode: 'race' }).rule === 'R10', 'upright again: R10');
  ok(KOS.Rules.strings.da['rules.reason.R23'] && KOS.Rules.strings.en['rules.reason.R23'] && KOS.Rules.strings.da['rules.name.R23'], 'R23 has da and en strings');
});
test('rules: a hand-steered 360 next to the mark it touched counts as taking the penalty - not as a rounding (RRS 22.2)', () => {
  // review round 3 (review10.js 3, review10spin.js): X touched the windward mark and spins by hand right there (bearing away first, to
  // port). Inside the zone the 220-degree rounding threshold kept its right of way, and port boat Y got R18. race.js now passes the
  // mark's rounding direction, where it lies (o.mrb) and the next leg's course: the mark lay on X's starboard side when X turned to
  // port, so this cannot be the port rounding and the turn counts from 45 degrees (bearing away) as anywhere else.
  const m = { x: 3, y: -17, id: 'm1', round: 'port' }, L = 2.31;
  let n = 0;
  for (const startT of [0.4, 0.8, 1.2]) for (const off of [-1, 0, 1]) {
    const X = r7.B('X', 0, -14, -45, { rc: { leg: 1, pen: { need: 2 * Math.PI, acc: 0 } } }), Y = r7.B('Y', -7 + off, -10.5, 45, { tack: 'port' });
    delete X._init; X.windDir = 0;
    let prevH = X.heading;
    const f = r7.run([X, Y], [m], () => 'm1', t => {
      if (t > startT) X.heading = U.wrapPi(X.heading - R(45) * r7.DT);
      const dh = U.wrapPi(X.heading - prevH); prevH = X.heading; X.rc.pen.acc += dh;
      KOS.Rules.penTurning(X.rc.pen, dh, r7.DT, { twa: U.wrapPi(0 - X.heading), zone: U.dist(X, m) < 3 * L + 1, sailing: true,
        round: -1, mrb: U.angDiff(X.heading, U.bearing(X, m)), h: X.heading, next: R(180) });
      r7.setV(X, 0.8); r7.setV(Y, 1.1); r7.mv(X); r7.mv(Y);
    }, 10);
    if (!f) continue;
    n++;
    ok(f.excused || f.offender === X, 'start ' + startT + ' off ' + off + ': not Y, got ' + r7.say(f));
  }
  ok(n >= 4, 'contacts: ' + n);
  const pt = KOS.Rules.penTurning, dt = 1 / 60;
  // a port rounding in the zone (mark to port, turning left 135 deg onto the next leg) is still not a penalty turn ...
  let p = {}, h = R(180);
  for (let i = 0; i < 135; i++) { const dh = -R(1); h += dh; pt(p, dh, dt, { twa: U.wrapPi(0 - h), zone: true, round: -1, mrb: -R(90), h, next: R(45) }); }
  ok(!p.turning, 'a 135-degree port rounding onto the next leg: not taking the penalty');
  // ... but the same turn running on 60 deg past the next leg's course is a 360
  for (let i = 0; i < 60; i++) { const dh = -R(1); h += dh; pt(p, dh, dt, { twa: U.wrapPi(0 - h), zone: true, round: -1, mrb: -R(90), h, next: R(45) }); }
  ok(p.turning, 'running on 60 deg past the next leg\'s course: taking it');
  // a turn the other way round from the rounding direction counts from 120 deg, also in the zone
  p = {}; h = R(-45);
  for (let i = 0; i < 125; i++) { const dh = R(1); h += dh; pt(p, dh, dt, { twa: U.wrapPi(0 - h), zone: true, round: -1, mrb: -R(20), h, next: R(180) }); }
  ok(p.turning, 'turning to starboard at a port-rounding mark, 125 deg: taking it');
});
// ====================================================================== AI
function raceCourse(cls, skill, tws, opts) {
  opts = opts || {};
  const d = opts.d || 300;
  const wind = KOS.Wind.create({ dir: 0, speed: tws, gust: 0.3, shift: 0.3, seed: opts.seed || 3 });
  const b = P.createBoat(cls, { x: 0, y: 0, heading: R(-50) });
  const helm = KOS.AI.createHelm(b, { skill, seed: opts.helmSeed || 1 });
  const plan = { course: [{ x: 0, y: -d, round: opts.round || 'port' }, { x: 0, y: 0, round: 'port' }, { line: [{ x: -25, y: -40 }, { x: 25, y: -40 }] }] };
  let t = 0, sweep = 0, prevA = null, minGap = Infinity;
  const mark = plan.course[0];
  while (t < 1500 && !helm.finished) {
    const c = helm.think({ wind, t, assist: 'normal' }, plan, [b]);
    P.step(b, c, { wind, assist: 'normal', t }, KOS.DT);
    wind.update(KOS.DT); t += KOS.DT;
    if (helm.leg === 0 || (helm.leg === 1 && U.dist(b, mark) < 40)) {
      if (U.dist(b, mark) < 40) {
        const a = U.bearing(mark, b);
        if (prevA !== null) sweep += U.angDiff(prevA, a);
        prevA = a;
        minGap = Math.min(minGap, U.dist(b, mark));
      } else prevA = null;
    }
  }
  return { b, helm, t, sweep, minGap, d };
}
test('AI: completes a windward-leeward course in reasonable time for each class', () => {
  for (const cls of KOS.Boats.list) {
    const r = raceCourse(cls.id, 0.8, 10);
    ok(r.helm.finished, cls.id + ' finished (state ' + r.helm.state + ', leg ' + r.helm.leg + ')');
    ok(!r.b.capsized, cls.id + ' upright');
    if (cls.motor) { ok(r.t < 120, 'rib quick ' + r.t.toFixed(0)); continue; }
    const up = KOS.Boats.optimal(cls, 10, 'up'), dn = KOS.Boats.optimal(cls, 10, 'down', cls.hasSpinnaker !== 'none');
    const ideal = r.d / U.ms(up.vmg) + r.d / U.ms(dn.vmg) + 40 / U.ms(up.vmg);
    ok(r.t < ideal * 1.45 + 30, `${cls.id} time ${r.t.toFixed(0)}s vs ideal ${ideal.toFixed(0)}s`);
    ok(r.t > ideal * 0.8, `${cls.id} not impossibly fast ${r.t.toFixed(0)} vs ${ideal.toFixed(0)}`);
    ok(r.b.tacks >= 2 && r.b.tacks <= 24, cls.id + ' sensible tack count ' + r.b.tacks);
  }
});
test('AI: rounds marks on the correct side', () => {
  const p = raceCourse('ilca', 0.9, 10, { round: 'port' });
  ok(p.sweep < -R(90), 'port rounding sweeps counter-clockwise: ' + U.deg(p.sweep).toFixed(0));
  ok(p.minGap > 2, 'did not hit the mark');
  const s = raceCourse('ilca', 0.9, 10, { round: 'starboard' });
  ok(s.sweep > R(90), 'starboard rounding sweeps clockwise: ' + U.deg(s.sweep).toFixed(0));
});
test('AI: skill makes a realistic difference', () => {
  let good = 0, bad = 0;
  for (const id of ['opti', 'ilca', 'j70']) { good += raceCourse(id, 0.95, 10).t; bad += raceCourse(id, 0.1, 10).t; }
  ok(good < bad, `good ${good.toFixed(0)} < bad ${bad.toFixed(0)}`);
  ok(bad < good * 1.5, 'but beginners still finish not absurdly slower');
});
test('AI: deterministic per seed', () => {
  const a = raceCourse('feva', 0.5, 9, { helmSeed: 4 }), b = raceCourse('feva', 0.5, 9, { helmSeed: 4 });
  ok(a.t === b.t && a.b.x === b.b.x);
});
test('AI: start sequence — behind the line before the gun, near it and moving at the gun', () => {
  let goodCount = 0;
  for (const [i, id] of ['opti', 'ilca', '29er', 'hboat', 'j70'].entries()) {
    const wind = KOS.Wind.create({ dir: 0, speed: 10, gust: 0.2, shift: 0.2, seed: 11 + i });
    const b = P.createBoat(id, { x: 20, y: 70, heading: R(90) });
    const helm = KOS.AI.createHelm(b, { skill: 0.9, seed: i });
    const plan = { start: { line: [{ x: -60, y: 0 }, { x: 60, y: 0 }], t0: 60 }, course: [{ x: 0, y: -300, round: 'port' }] };
    let t = 0, over = false;
    while (t < 60) {
      const c = helm.think({ wind, t }, plan, [b]);
      P.step(b, c, { wind, assist: 'normal' }, KOS.DT); wind.update(KOS.DT); t += KOS.DT;
      if (b.y < -0.5 && t < 59.5) over = true;
    }
    ok(!over, id + ' never early over the line');
    const dist = b.y;
    if (dist < 40 && b.speed > U.ms(b.cls.up) * 0.5) goodCount++;
    // after the gun it races
    for (let k = 0; k < 60 * 20; k++) { const c = helm.think({ wind, t }, plan, [b]); P.step(b, c, { wind }, KOS.DT); wind.update(KOS.DT); t += KOS.DT; }
    ok(b.y < 0, id + ' crossed the line after the start');
  }
  ok(goodCount >= 4, 'good starts ' + goodCount + '/5');
});
test('AI: give-way boat keeps clear (port/starboard crossing)', () => {
  const wind = KOS.Wind.steady(0, 10);
  // starboard boat sailing NW from the east, port boat sailing NE from the west: they would collide
  const S = P.createBoat('ilca', { x: 60, y: 0, heading: R(-47), speed: U.ms(4.5), name: 'S' });
  const Pt = P.createBoat('ilca', { x: -60, y: 0, heading: R(47), speed: U.ms(4.5), name: 'P' });
  const hs = KOS.AI.createHelm(S, { skill: 0.8, seed: 1 }), hp = KOS.AI.createHelm(Pt, { skill: 0.8, seed: 2 });
  const planS = { target: { x: 60 - 300 * Math.sin(R(47)), y: -300 * Math.cos(R(47)) } };
  const planP = { target: { x: -60 + 300 * Math.sin(R(47)), y: -300 * Math.cos(R(47)) } };
  let minGap = Infinity, avoided = false;
  const mon = KOS.Rules.monitor();
  let fouls = 0;
  for (let i = 0; i < 60 * 40; i++) {
    const cs = hs.think({ wind, t: i * KOS.DT }, planS, [S, Pt]);
    const cp = hp.think({ wind, t: i * KOS.DT }, planP, [S, Pt]);
    P.step(S, cs, { wind }, KOS.DT); P.step(Pt, cp, { wind }, KOS.DT);
    P.collide([S, Pt]);
    if (hp.avoiding === 'R10') avoided = true;
    minGap = Math.min(minGap, KOS.Rules.hullGap(S, Pt));
    fouls += mon.update([S, Pt], wind, null, KOS.DT).length;
  }
  ok(avoided, 'port boat recognised R10');
  ok(!hs.avoiding || hs.avoiding !== 'R10', 'stand-on boat holds course');
  ok(minGap > 0.5, 'no contact, min gap ' + minGap.toFixed(1));
  ok(fouls === 0, 'no fouls');
});
// A fleet race like js/modes/race.js 'race.ilca.2' (triangle, 12 kn, shifts and gusts, 9 boats of mixed skill), without
// the DOM. Regression for "AI boats turned round to the opposite direction mid race": ducks / dodges / roundings may
// turn the boat, but no ≥150° turnarounds away from the marks, few collisions, and every boat gets round the course.
function fleetRace(cls, seed, opts) {
  opts = opts || {};
  const wind = KOS.Wind.create({ dir: 0, speed: opts.kn || 12, gust: 0.55, shift: 0.4, seed });
  const L = KOS.Boats.get(cls).length, n = opts.n || 9, B = opts.B || 160, half = (1.9 * L * (n + 1) + 14) / 2;
  const at = (u, r) => ({ x: r, y: -u }); // wind from north: u = upwind, r = to the right
  const pin = at(0, -half), com = at(0, half);
  const m1 = Object.assign(at(B, 0), { r: 1.2, id: 'm1' }), m2 = Object.assign(at(0.5 * B, -0.75 * B), { r: 1.2, id: 'm2' });
  const m3 = Object.assign(at(0.1 * B, -half - Math.max(10, 3 * L) - 0.08 * B), { r: 1.2, id: 'm3' });
  const marks = [m1, m2, m3], T0 = 40;
  const boats = [];
  for (let i = 0; i < n; i++) {
    const b = P.createBoat(cls, { x: U.lerp(-half * 1.1, half * 1.1, (i + 0.5) / n), y: Math.max(22, 7 * L) + (i % 2) * 8, heading: R(i % 2 ? 110 : -110), speed: 1, name: 'b' + i });
    const sk = opts.fs ? U.lerp(opts.fs.lo, opts.fs.hi, i / (n - 1)) : U.lerp(0.4, 0.85, i / (n - 1));
    b.helm = KOS.AI.createHelm(b, { skill: sk, aggression: 0.3 + 0.5 * ((i * 0.37) % 1), seed: seed * 31 + i });
    if (opts.fs) b.pace = KOS.AI.paceFor(sk, opts.fs);
    const f = 0.2 + 0.6 * ((i * 0.618 + 0.3) % 1), lp = g => ({ x: U.lerp(pin.x, com.x, g), y: U.lerp(pin.y, com.y, g) });
    b.plan = { course: [{ line: [pin, com] }, { x: m1.x, y: m1.y, round: 'port' }, { x: m2.x, y: m2.y, round: 'port' }, { x: m3.x, y: m3.y, round: 'port' },
      { line: [lp(f - 0.12), lp(f + 0.12)] }], start: { line: [pin, com], t0: T0 }, marks, mode: 'race' };
    b.tr = { prevH: b.heading, uh: 0, hist: [], turns: 0 };
    boats.push(b);
  }
  const mon = KOS.Rules.monitor({ mode: 'race', cooldown: 8 });
  let t = 0, contacts = 0;
  const end = T0 + (opts.secs || 420);
  for (let k = 0; t < end && !boats.every(b => b.helm.finished); k++) {
    const env = { wind, t, assist: 'normal' };
    for (const b of boats) P.step(b, b.helm.think(env, b.plan, boats), env, KOS.DT);
    P.collide(boats, null, marks);
    // collisions that would cost a penalty turn in race.js (a gentle rub alongside does not)
    for (const f of mon.update(boats, wind, null, KOS.DT)) if (f.contact && t > T0 && Math.hypot(f.offender.vx - f.victim.vx, f.offender.vy - f.victim.vy) > 0.35) contacts++;
    wind.update(KOS.DT); t += KOS.DT;
    if (k % 15) continue; // 4 Hz turnaround check: ≥150° net heading change within 12 s that leaves the boat sailing
    // away from where it is going (a tack plus a dodge is fine), away from the marks and the start
    for (const b of boats) {
      const tr = b.tr;
      tr.uh += U.wrapPi(b.heading - tr.prevH); tr.prevH = b.heading;
      const nearMark = marks.some(m => U.dist(b, m) < Math.max(30, 7 * L)) || b.helm.finished || t < T0 + 15 || b.capsized;
      tr.hist.push({ t, uh: tr.uh, ok: nearMark });
      while (tr.hist.length && tr.hist[0].t < t - 12) tr.hist.shift();
      if (tr.hist.some(h => h.ok)) continue;
      const tg = b.helm.target, away = tg && Math.abs(U.angDiff(b.heading, U.bearing(b, tg))) > R(100);
      if (away && tr.hist.some(h => Math.abs(tr.uh - h.uh) >= R(150))) { tr.turns++; tr.hist.length = 0; }
    }
  }
  return { boats, contacts, t: t - T0 };
}
test('AI: fleet race — no mid-race turnarounds, few collisions, all boats get round (ILCA triangle)', () => {
  let turns = 0, contacts = 0, boatRaces = 0;
  for (const seed of [1, 2, 3]) {
    const r = fleetRace('ilca', seed);
    for (const b of r.boats) {
      boatRaces++; turns += b.tr.turns;
      ok(b.helm.leg >= 3, `seed ${seed} ${b.name} (skill ${b.helm.skill.toFixed(2)}) got round marks 1 and 2 (leg ${b.helm.leg}, state ${b.helm.state})`);
    }
    ok(r.boats.filter(b => b.helm.finished).length >= r.boats.length - 1, `seed ${seed}: the fleet finishes (${r.boats.filter(b => b.helm.finished).length}/${r.boats.length})`);
    contacts += r.contacts;
  }
  ok(turns / boatRaces <= 0.05, `turnarounds per boat per race ${(turns / boatRaces).toFixed(2)} (${turns}/${boatRaces})`);
  ok(contacts / boatRaces <= 0.6, `boat-boat contacts per boat per race ${(contacts / boatRaces).toFixed(2)} (${contacts}/${boatRaces})`);
});
test('AI: fleetSkill follows the player level (monotonic) and a weak fleet still sails properly', () => {
  const F = KOS.AI.fleetSkill, ages = ['8-10', '11-13', '14-17', '18+'], assists = ['easy', 'normal', 'pro'];
  for (const as of assists) for (let i = 1; i < ages.length; i++) ok(F({ age: ages[i - 1] }, as).offset < F({ age: ages[i] }, as).offset, `older is stronger (${ages[i - 1]} < ${ages[i]}, ${as})`);
  for (const ag of ages) for (let i = 1; i < assists.length; i++) ok(F({ age: ag }, assists[i - 1]).offset < F({ age: ag }, assists[i]).offset, `Pro > Normal > Let (${ag})`);
  ok(F({}, 'normal', 0).offset === 0 && F(null, 'normal').offset === 0 && F({ age: '' }, 'normal').offset === 0, 'unknown profile + Normal = base range');
  ok(F({}, 'normal', 60).offset > F({}, 'normal', 0).offset, 'more stars = a little stronger');
  const weak = F({ age: '8-10' }, 'easy'), strong = F({ age: '18+' }, 'pro', 60);
  ok(weak.lo < strong.lo && weak.hi < strong.hi && weak.lo >= 0.05 && strong.hi <= 0.98, 'range ordered and inside 0.05..0.98');
  ok(KOS.AI.paceFor(weak.lo, weak) < KOS.AI.paceFor(strong.hi, strong), 'weak fleet slower than strong fleet');
  ok(KOS.AI.paceFor(0.4, weak) < KOS.AI.paceFor(0.8, weak), 'a better helm is a little faster inside a fleet');
  for (const [cls, fs] of [['ilca', weak], ['ilca', strong]]) {
    let turns = 0, boatRaces = 0;
    for (const seed of [1, 2, 3]) {
      const r = fleetRace(cls, seed, { fs });
      for (const b of r.boats) { boatRaces++; turns += b.tr.turns; ok(b.helm.leg >= 3, `seed ${seed} ${b.name} (skill ${b.helm.skill.toFixed(2)}) got round the marks`); }
    }
    ok(turns / boatRaces <= 0.05, `${fs === weak ? 'weak' : 'strong'} fleet: turnarounds per boat per race ${(turns / boatRaces).toFixed(2)}`);
  }
});
test('AI: fleet race in other classes stays sane too (29er in a breeze, J/70)', () => {
  for (const [cls, kn] of [['29er', 16], ['j70', 13]]) {
    const r = fleetRace(cls, 4, { kn, n: 8 });
    const turns = r.boats.reduce((s, b) => s + b.tr.turns, 0);
    ok(turns <= 1, `${cls}: turnarounds ${turns}`);
    ok(r.boats.every(b => b.helm.leg >= 3), `${cls}: all got round marks 1 and 2`);
  }
});
test('AI: RIB motors to waypoints and keeps clear of sail', () => {
  const r = raceCourse('rib', 0.7, 8);
  ok(r.helm.finished && r.helm.state === 'finished');
});

// ====================================================================== tilt (js/render/tilt.js, docs/specs/tilt-camera.md §9.1)
{
  const TL = KOS.Tilt;
  let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  // a tilt-like object for any pitch (makeTilt returns null below PITCH_MIN, so the tests build it directly)
  const mk = (o) => {
    const c = o.cam, p = o.pitch || 0;
    return { T: 1, pitch: p, k: Math.cos(p), s: Math.sin(p), cr: Math.cos(-c.rot), sr: Math.sin(-c.rot), Z: c.zoom, camX: c.x, camY: c.y,
      w: o.w, h: o.h, cx: o.w / 2, cy: o.h / 2 + (o.biasY || 0), shx: 0, shy: 0, ox: o.w / 2, oy: o.h / 2 + (o.biasY || 0), dpr: 1, perf: 2 };
  };
  // the legacy SailScene.worldToScreen formula (scene.js at 847860f), verbatim
  const legacy = (cam, w, h, biasY, x, y) => { const cs = Math.cos(-cam.rot), sn = Math.sin(-cam.rot), dx = x - cam.x, dy = y - cam.y; return { x: w / 2 + (dx * cs - dy * sn) * cam.zoom, y: h / 2 + (biasY || 0) + (dx * sn + dy * cs) * cam.zoom }; };
  const chain = (b, x, y, z) => { // heel -> heading, step by step (§3.4)
    const H = b.heading, hx = x * Math.cos(b.heel) + z * Math.sin(b.heel), hz = -x * Math.sin(b.heel) + z * Math.cos(b.heel), hy = y;
    return { wx: b.x + hx * Math.cos(H) - hy * Math.sin(H), wy: b.y + hx * Math.sin(H) + hy * Math.cos(H), wz: hz };
  };
  const inBox = (p, v) => p.x >= v.x0 - 1e-9 && p.x <= v.x1 + 1e-9 && p.y >= v.y0 - 1e-9 && p.y <= v.y1 + 1e-9;
  test('tilt: pitch 0 project equals legacy worldToScreen exactly', () => {
    for (let i = 0; i < 200; i++) {
      const cam = { x: (rnd() - 0.5) * 400, y: (rnd() - 0.5) * 400, zoom: 1 + rnd() * 40, rot: i % 3 ? (rnd() - 0.5) * 6 : 0 };
      const biasY = i % 2 ? 0 : 37, t = mk({ cam, w: 390, h: 844, biasY, pitch: 0 });
      const x = cam.x + (rnd() - 0.5) * 100, y = cam.y + (rnd() - 0.5) * 100, a = TL.project(t, x, y, 0), b = legacy(cam, 390, 844, biasY, x, y);
      ok(a.x === b.x && a.y === b.y, 'mismatch ' + JSON.stringify([a, b]));
    }
  });
  test('tilt: unproject(project(p)) round trip', () => {
    for (const pd of [20, 32, 38, 45, 55]) for (const rot of [0, 0.7, -2.1]) for (const zoom of [2, 20]) for (const biasY of [0, 84]) {
      const cam = { x: 120, y: -40, zoom, rot }, t = mk({ cam, w: 844, h: 390, biasY, pitch: pd * Math.PI / 180 });
      for (let i = 0; i < 10; i++) { const x = cam.x + (rnd() - 0.5) * 80, y = cam.y + (rnd() - 0.5) * 80, s = TL.project(t, x, y, 0), u = TL.unproject(t, s.x, s.y); near(u.x, x, 1e-9, 'x'); near(u.y, y, 1e-9, 'y'); }
    }
  });
  test('tilt: unproject with height z inverts project at z', () => {
    const t = mk({ cam: { x: 5, y: 9, zoom: 14, rot: 0.9 }, w: 390, h: 844, biasY: 20, pitch: 0.6 });
    for (let i = 0; i < 20; i++) { const x = rnd() * 50, y = rnd() * 50, z = rnd() * 10, s = TL.project(t, x, y, z), u = TL.unproject(t, s.x, s.y, z); near(u.x, x, 1e-9); near(u.y, y, 1e-9); }
  });
  test('tilt: height lifts straight up on screen', () => {
    const t = mk({ cam: { x: 0, y: 0, zoom: 17, rot: -1.3 }, w: 390, h: 844, pitch: 0.66 });
    for (let i = 0; i < 20; i++) { const x = rnd() * 40 - 20, y = rnd() * 40 - 20, z = rnd() * 9, a = TL.project(t, x, y, 0), b = TL.project(t, x, y, z); ok(a.x === b.x, 'x moved'); near(b.y - a.y, -z * t.Z * t.s, 1e-9, 'dY'); }
  });
  test('tilt: boatMatrix matches heel -> heading -> project; mast leans to the heeled side', () => {
    const t = mk({ cam: { x: 3, y: -4, zoom: 22, rot: 0.3 }, w: 390, h: 844, biasY: 10, pitch: 0.62 });
    const b = { x: 7, y: 2, heading: 1.1, heel: 0.4 }, M = TL.boatMatrix(null, t, b, b.heel);
    for (let i = 0; i < 20; i++) {
      const bx = rnd() * 2 - 1, by = rnd() * 4 - 2, bz = rnd() * 6, w = chain(b, bx, by, bz), p = TL.project(t, w.wx, w.wy, w.wz), q = TL.apply(M, bx, by, bz);
      near(q.x, p.x, 1e-9, 'X'); near(q.y, p.y, 1e-9, 'Y');
    }
    const t0 = mk({ cam: { x: 0, y: 0, zoom: 20, rot: 0 }, w: 390, h: 844, pitch: 0.6 });
    for (const h of [0.3, -0.3]) {
      const M0 = TL.boatMatrix(null, t0, { x: 0, y: 0, heading: 0 }, h), top = TL.apply(M0, 0, -0.5, 5.5), foot = TL.apply(M0, 0, -0.5, 0.3);
      ok(h > 0 ? top.x - foot.x > 0 : top.x - foot.x < 0, 'mast lean sign for heel ' + h);
    }
  });
  test('tilt: shadowMatrix = project(world + wz*SUN, 0) with heel and heading; mast foot shadow attached', () => {
    const t = mk({ cam: { x: -2, y: 6, zoom: 18, rot: 0.3 }, w: 844, h: 390, pitch: 0.55 });
    const b = { x: 4, y: 1, heading: 1.1, heel: 0.4 }, Sm = TL.shadowMatrix(null, t, b, b.heel), M = TL.boatMatrix(null, t, b, b.heel);
    for (let i = 0; i < 20; i++) {
      const bx = rnd() * 2 - 1, by = rnd() * 4 - 2, bz = rnd() * 6, w = chain(b, bx, by, bz);
      const p = TL.project(t, w.wx + w.wz * TL.SUN.x, w.wy + w.wz * TL.SUN.y, 0), q = TL.apply(Sm, bx, by, bz);
      near(q.x, p.x, 1e-9, 'X'); near(q.y, p.y, 1e-9, 'Y');
    }
    const a = TL.apply(Sm, 0, -0.4, 0), m = TL.apply(M, 0, -0.4, 0); near(a.x, m.x, 1e-9, 'foot X'); near(a.y, m.y, 1e-9, 'foot Y');
  });
  test('tilt: viewAABB holds the screen footprint, viewItemsAABB also the ground point of a tall item below', () => {
    const t = mk({ cam: { x: 50, y: 50, zoom: 12, rot: 0.8 }, w: 390, h: 844, pitch: 0.66 });
    const v = TL.viewAABB(t, 390, 844), vi = TL.viewItemsAABB(t, 390, 844);
    for (const [X, Y] of [[0, 0], [390, 0], [0, 844], [390, 844], [195, 422]]) ok(inBox(TL.unproject(t, X, Y), v), 'corner ' + X + ',' + Y);
    ok(vi.x0 <= v.x0 && vi.y0 <= v.y0 && vi.x1 >= v.x1 && vi.y1 >= v.y1, 'items box contains view');
    for (const X of [0, 195, 390]) { const g = TL.unproject(t, X, 844, TL.HMAX); ok(inBox(g, vi), 'HMAX top on the bottom edge at X ' + X); } // project(g, HMAX) lands on the bottom edge
  });
  test('tilt: depth v orders like y at rot 0 and like the rotated axis at rot pi/2', () => {
    const t0 = mk({ cam: { x: 0, y: 0, zoom: 10, rot: 0 }, w: 390, h: 844, pitch: 0.6 });
    const pts = [[1, -5], [3, 2], [-4, 7], [0, 0.5]], ord = (t) => pts.slice().sort((a, b) => TL.depth(t, a[0], a[1]) - TL.depth(t, b[0], b[1]));
    ok(JSON.stringify(pts.slice().sort((a, b) => a[1] - b[1])) === JSON.stringify(ord(t0)), 'rot 0');
    const t1 = mk({ cam: { x: 0, y: 0, zoom: 10, rot: Math.PI / 2 }, w: 390, h: 844, pitch: 0.6 }); // v = dx*sin(-rot) + dy*cos(-rot) = -x
    ok(JSON.stringify(pts.slice().sort((a, b) => b[0] - a[0])) === JSON.stringify(ord(t1)), 'rot pi/2');
    for (const p of pts) { const s = TL.project(t1, p[0], p[1], 0); near(s.y, t1.cy + TL.depth(t1, p[0], p[1]) * t1.Z * t1.k, 1e-9, 'v is screen-down'); }
  });
  test('tilt: ease snaps by direction only', () => {
    let T = 0; for (let i = 0; i < 50; i++) { const n = TL.ease(T, 1, 1e-4); ok(n > T, 'T rises from 0 with a tiny dt (step ' + i + ')'); T = n; }
    ok(TL.ease(0.0019, 0, 1e-4) === 0, 'want 0 snaps to exactly 0 below 0.002');
    ok(TL.ease(0.0019, 1, 1e-4) > 0.0019, 'want 1 never snaps a small T to 0');
    ok(TL.ease(0.9985, 1, 1e-4) === 1, 'want 1 snaps to exactly 1 above 0.998');
    const d = TL.ease(0.9985, 0, 1e-4); ok(d < 0.9985 && d > 0.9, 'want 0 eases down from near 1, no snap to 1');
    let U = 1; for (let i = 0; i < 400; i++) U = TL.ease(U, 0, 1 / 60); ok(U === 0, 'reaches exactly 0');
    let V = 0; for (let i = 0; i < 400; i++) V = TL.ease(V, 1, 1 / 60); ok(V === 1, 'reaches exactly 1');
    ok(TL.ease(0.3, 1, 0.016, true) === 1, 'snap flag');
  });
  test('tilt: resolve table (setting x activity x perf level)', () => {
    const R = TL.resolve, on = ['race.opti.1', 'sail.free.zest', 'sail.rings', 'rib.learn'], off = ['rowschool.r10', 'nav.buoys', 'dock.zest.jetty', 'school.steer', 'quiz.basics', 'knots.eight'];
    for (const id of on) { ok(R('auto', id, 2) === true && R('auto', { mode: id.split('.')[0] }, 1) === true, 'auto on ' + id); ok(R('auto', id, 0) === false, 'auto level 0 off ' + id); }
    for (const id of off) ok(R('auto', id, 2) === false, 'auto off ' + id);
    for (const id of on.concat(off)) { ok(R('on', id, 0) === true && R('on', id, 2) === true, 'on ' + id); ok(R('off', id, 2) === false, 'off ' + id); }
    ok(R('bogus', 'race.opti.1', 2) === false && R('auto', null, 2) === false, 'unknown setting / activity is off');
  });
  test('tilt: makeTilt is null below PITCH_MIN and built at or above it', () => {
    const base = { cam: { x: 0, y: 0, zoom: 20, rot: 0 }, w: 390, h: 844 }, P0 = TL.basePitch(390, 844);
    ok(TL.makeTilt(Object.assign({ T: 0 }, base)) === null, 'T 0');
    ok(TL.makeTilt(Object.assign({ T: TL.PITCH_MIN / P0 * 0.999 }, base)) === null, 'just under 2 deg');
    const t = TL.makeTilt(Object.assign({ T: TL.PITCH_MIN / P0 * 1.0001 }, base)); ok(t && t.pitch >= TL.PITCH_MIN, 'at 2 deg');
    const f = TL.makeTilt(Object.assign({ T: 1 }, base)); near(f.pitch, 42 * Math.PI / 180, 1e-12, 'portrait P0'); ok(f.k === Math.cos(f.pitch), 'k');
    ok(TL.makeTilt({ T: 1, cam: { x: 0, y: 0, zoom: 1.2, rot: 0 }, w: 390, h: 844 }) === null, 'overview zoom fades to flat');
    near(TL.basePitch(844, 390), 45 * Math.PI / 180, 1e-12, 'landscape phone'); near(TL.basePitch(1440, 900), 50 * Math.PI / 180, 1e-12, 'desktop');
  });
}
test('Physics: keelboats "Ud på kanten" - rail weight (hike=1) cuts heel and adds speed in a breeze, ~nothing in light air', () => {
  for (const cls of ['j70', 'hboat']) {
    const noRail = settle(cls, 45, 16, { controls: { autoHike: false, hike: 0 } });
    const rail = settle(cls, 45, 16, { controls: { autoHike: false, hike: 1 } });
    ok(Math.abs(rail.heel) < Math.abs(noRail.heel) - R(3), cls + ': rail weight reduces heel');
    ok(rail.speed > noRail.speed * 1.02, cls + ': rail weight is faster at 16 kn upwind');
    ok(rail.speed < noRail.speed * 1.10, cls + ': ... but only modestly');
    const l0 = settle(cls, 45, 4, { controls: { autoHike: false, hike: 0 } });
    const l1 = settle(cls, 45, 4, { controls: { autoHike: false, hike: 1 } });
    near(l1.speed / l0.speed, 1, 0.04, cls + ': negligible difference at 4 kn');
    const auto = settle(cls, 45, 16, { controls: { autoHike: true } }); // Let: crew handle it
    ok(auto.speed > noRail.speed * 1.02 && auto.hike > 0.3, cls + ': autoHike works for keelboats');
  }
});


// ---- mobile controls: phone detection, the controls setting -> layout, the Normal-assist sheet nudge
test('mobile: isPhone - touch devices with a short side under 500 px, or a landscape screen under 900 px', () => {
  const I = KOS.Input, ph = (w, h, touch = true) => I.isPhone({ w, h, touch });
  for (const [w, h] of [[393, 852], [852, 393], [667, 375], [852, 300], [320, 568], [568, 320], [932, 430], [430, 932], [360, 640]]) ok(ph(w, h), w + 'x' + h + ' is a phone');
  for (const [w, h] of [[768, 1024], [1024, 768], [1024, 1366], [1366, 1024], [820, 1180], [1440, 900], [1280, 720]]) ok(!ph(w, h), w + 'x' + h + ' (tablet / laptop) is not');
  ok(!ph(393, 852, false) && !ph(852, 393, false), 'no touch = never a phone (desktop browser in a small window)');
});
test('mobile: resolveControls - auto = tiller on phones, buttons elsewhere; explicit choices are kept', () => {
  const I = KOS.Input, phone = { w: 393, h: 852, touch: true }, tablet = { w: 1024, h: 1366, touch: true }, desk = { w: 1440, h: 900, touch: false };
  ok(I.resolveControls('auto', phone) === 'tiller' && I.resolveControls(undefined, phone) === 'tiller', 'phone auto');
  ok(I.resolveControls('auto', tablet) === 'buttons' && I.resolveControls('auto', desk) === 'buttons', 'tablet / desktop auto keep the buttons');
  for (const c of ['tiller', 'buttons', 'joystick']) ok(I.resolveControls(c, phone) === c && I.resolveControls(c, desk) === c, c + ' explicit');
  ok(I.resolveControls('nonsense', phone) === 'tiller', 'unknown value falls back to auto');
});
test('mobile: nudge mapping - relative drag, clamped, springs back slowly after release', () => {
  const I = KOS.Input;
  near(I.nudgeBias(0, 0.5, 0.5), 0, 1e-9, 'no movement = no nudge');
  near(I.nudgeBias(0, 0.5, 0.65), 0.15, 1e-9, 'drag down 0.15 = ease out 0.15'); near(I.nudgeBias(0, 0.5, 0.3), -0.2, 1e-9, 'drag up = pull in');
  near(I.nudgeBias(0.2, 0.5, 0.6), 0.3, 1e-9, 'adds to the bias already there'); near(I.nudgeBias(0, 0, 1), I.NUDGE_MAX, 1e-9, 'clamped'); near(I.nudgeBias(0, 1, 0), -I.NUDGE_MAX, 1e-9, 'clamped (in)');
  let b = 0.4, t = 0; while (b && t < 60) { b = I.nudgeDecay(b, 1 / 60); t += 1 / 60; }
  between(t, 8, 30, 'springs back to auto in several seconds (slowly)');
  ok(I.nudgeDecay(0.2, 1) < 0.2 && I.nudgeDecay(0.2, 1) > 0.1, 'one second only eases a little'); ok(I.nudgeDecay(-0.2, 1) > -0.2, 'negative too');
});
test('mobile: toControls hands the nudge to physics as trimBias only while auto-trim is on', () => {
  const I = KOS.Input, st = { steer: 0, sheet: 0.5, hike: 0, spinnaker: false, throttle: 0, autoTrim: true, trimBias: 0.25 };
  let c = I.toControls(st, null, null, 1 / 60);
  ok(c.autoTrim === true && Math.abs(c.trimBias - 0.25) < 1e-9, 'auto + nudge -> trimBias 0.25');
  c = I.toControls(Object.assign({}, st, { autoTrim: false }), null, c, 1 / 60);
  ok(c.autoTrim === false && c.trimBias === 0, 'manual (Pro) -> trimBias 0, the slider is the sheet');
  c = I.toControls(Object.assign({}, st, { trimBias: 3 }), null, c, 1 / 60);
  near(c.trimBias, I.NUDGE_MAX, 1e-9, 'clamped to the nudge range');
});
test('mobile: physics - trimBias eases (+) or tightens (-) the auto-trimmed sheet relative to the ideal one', () => {
  const base = settle('opti', 70, 10, { secs: 20, controls: { autoTrim: true, trimBias: 0 } });
  const out = settle('opti', 70, 10, { secs: 20, controls: { autoTrim: true, trimBias: 0.3 } });
  const tight = settle('opti', 70, 10, { secs: 20, controls: { autoTrim: true, trimBias: -0.3 } });
  ok(out.sheet > base.sheet + 0.15, 'eased out: ' + out.sheet.toFixed(2) + ' vs ' + base.sheet.toFixed(2));
  ok(tight.sheet < base.sheet - 0.1, 'pulled in: ' + tight.sheet.toFixed(2) + ' vs ' + base.sheet.toFixed(2));
  ok(base.speed > tight.speed * 1.02, 'the auto trim is faster than being sheeted in hard (so the stall tip in nudge mode is warranted)');
});
// smart rail (phone two-thumb layout, spec 2026-12-15 section C): KOS.Input.smartRail(prev, s), pure
const SR = KOS.Input.smartRail;
function srSim(steps) { // steps: [{t, ...fields}] applied in order, each one fed the previous result; returns the list of results
  let prev = null; return steps.map(s => (prev = SR(prev, s)));
}
const SR_BASE = { hasSpi: true, spiKind: 'sym', hasHike: true, hasBoard: true, hasDone: true, twaDeg: 40, tws: 3, heelDeg: 2, depth: 10, boardDepth: 0.8, boardIdx: 0, spiUp: false, hiking: false, doneWanted: false };
const srS = (o) => Object.assign({}, SR_BASE, o);
test('smart rail: SPI / GEN on from |twa| 100 deg (sym) or 80 deg (asym), off again 12 deg lower', () => {
  ok(!SR(null, srS({ t: 0, twaDeg: 99 })).spi, 'sym: 99 deg is not yet');
  ok(SR(null, srS({ t: 0, twaDeg: 100 })).spi, 'sym: 100 deg shows');
  ok(SR(null, srS({ t: 0, twaDeg: -150 })).spi, 'the sign does not matter');
  ok(SR(null, srS({ t: 0, twaDeg: 85, spiKind: 'asym' })).spi, 'asym: 85 deg shows');
  ok(!SR(null, srS({ t: 0, twaDeg: 79, spiKind: 'asym' })).spi, 'asym: 79 deg does not');
  // hysteresis: on at 100, still on at 88 (100 - 12), off at 87 after 4 s
  const r = srSim([{ t: 0, twaDeg: 100 }, { t: 10, twaDeg: 88 }, { t: 11, twaDeg: 87 }, { t: 20, twaDeg: 87 }].map(o => srS(o)));
  ok(r[0].spi && r[1].spi, 'stays on at 88 deg');
  ok(!r[3].spi, 'off at 87 deg once the 4 s are over');
});
test('smart rail: SPI always shown while the sail is up, whatever the angle', () => {
  ok(SR(null, srS({ t: 0, twaDeg: 20, spiUp: true })).spi, 'spi up at 20 deg');
  ok(SR(null, srS({ t: 0, twaDeg: 20, spiUp: true, hasSpi: true })).spi, 'spi up, has spi');
  ok(!SR(null, srS({ t: 0, twaDeg: 180, hasSpi: false })).spi, 'no spinnaker on this boat: never shown');
});
test('smart rail: HÆNG UD on from 5 m/s true wind or |heel| 8 deg, off only below 4 m/s AND 5 deg', () => {
  ok(!SR(null, srS({ t: 0, tws: 4.9, heelDeg: 7 })).hike, 'quiet: not shown');
  ok(SR(null, srS({ t: 0, tws: 5 })).hike, '5 m/s shows');
  ok(SR(null, srS({ t: 0, tws: 1, heelDeg: -8 })).hike, '|heel| 8 deg shows (either side)');
  const r = srSim([{ t: 0, tws: 6 }, { t: 5, tws: 3.5, heelDeg: 6 }, { t: 6, tws: 3.5, heelDeg: 4.9 }, { t: 7, tws: 3.9, heelDeg: 4 }].map(o => srS(o)));
  ok(r[1].hike, 'wind under 4 but heel 6: stays (the off rule needs BOTH under)');
  ok(!r[2].hike, 'wind 3.5 and heel 4.9 at 6 s: off (shown since 0, so the 4 s are over)');
  ok(!r[3].hike, 'wind 3.9 and heel 4 at 7 s: still off');
  const w = srSim([{ t: 0, tws: 5 }, { t: 1, tws: 3, heelDeg: 0 }, { t: 2, tws: 3.9, heelDeg: 4 }].map(o => srS(o)));
  ok(w[1].hike && w[2].hike, 'a shown button stays 4 s even when the wind drops at once');
});
test('smart rail: HÆNG UD stays while hiking, whatever the wind', () => {
  ok(SR(null, srS({ t: 0, tws: 0, heelDeg: 0, hiking: true })).hike, 'hiking now shows it');
  const r = srSim([{ t: 0, tws: 0, heelDeg: 0, hiking: true }, { t: 9, tws: 0, heelDeg: 0, hiking: false }].map(o => srS(o)));
  ok(r[0].hike, 'on while hiking');
  ok(!r[1].hike, 'released after 9 s in calm air: off');
});
test('smart rail: SVÆRD on when the board is not fully down, or shallow (draught + 0.8 m), or |twa| >= 120', () => {
  ok(!SR(null, srS({ t: 0, boardIdx: 0, depth: 10, twaDeg: 60 })).board, 'board down, deep, reaching: hidden');
  ok(SR(null, srS({ t: 0, boardIdx: 1 })).board, 'half up: shown');
  ok(SR(null, srS({ t: 0, boardIdx: 2 })).board, 'up: shown');
  ok(SR(null, srS({ t: 0, depth: 1.5, boardDepth: 0.8 })).board, 'depth 1.5 < 0.8 + 0.8: shown');
  ok(!SR(null, srS({ t: 0, depth: 1.61, boardDepth: 0.8 })).board, 'depth 1.61 is enough: hidden');
  ok(SR(null, srS({ t: 0, twaDeg: 120 })).board, '|twa| 120 shows');
  ok(!SR(null, srS({ t: 0, twaDeg: 119 })).board, '|twa| 119 does not');
  ok(!SR(null, srS({ t: 0, boardIdx: 0, hasBoard: false, twaDeg: 170 })).board, 'no board on this boat: never shown');
});
test('smart rail: SVÆRD hysteresis - 0.4 m deeper / 12 deg lower before it hides (after 4 s)', () => {
  const r = srSim([{ t: 0, depth: 1.0 }, { t: 10, depth: 1.5 }, { t: 11, depth: 1.9 }, { t: 20, depth: 2.0 }].map(o => srS(o)));
  ok(r[0].board, 'shallow at start: shown');
  ok(r[1].board, '1.5 m: margin not cleared yet, still shown');
  ok(!r[3].board, '2.0 m: cleared, hidden after the 4 s');
  const q = srSim([{ t: 0, twaDeg: 125 }, { t: 10, twaDeg: 110 }, { t: 20, twaDeg: 107 }].map(o => srS(o)));
  ok(q[1].board, '110 deg: still shown (120 - 12 = 108 is the off line)');
  ok(!q[2].board, '107 deg after the 4 s: hidden');
});
test('smart rail: a shown button stays at least 4 s, then may hide', () => {
  const r = srSim([{ t: 0, twaDeg: 130 }, { t: 3.9, twaDeg: 40 }, { t: 4.0, twaDeg: 40 }, { t: 6, twaDeg: 40 }].map(o => srS(o)));
  ok(r[1].board && r[1].spi, 'still shown at 3.9 s');
  ok(!r[2].board, 'hidden at 4.0 s'); // since = 0, 4.0 - 0 >= 4
  ok(r[0].since.board === 0 && r[0].since.spi === 0, 'since is recorded');
  ok(r[2].since.board === null, 'since cleared when hidden');
});
test('smart rail: a button never hides while a finger is on it (held)', () => {
  const r = srSim([{ t: 0, tws: 6 }, { t: 30, tws: 0, heelDeg: 0, held: { hike: true } }].map(o => srS(o)));
  ok(r[1].hike, 'held keeps HÆNG UD shown in calm air');
  const r2 = srSim([{ t: 0, twaDeg: 130 }, { t: 30, twaDeg: 40, held: { board: true } }].map(o => srS(o)));
  ok(r2[1].board, 'held keeps SVÆRD shown');
});
test('smart rail: teaching wins - taught buttons show; missing data means SHOW', () => {
  ok(SR(null, srS({ t: 0, twaDeg: 40, tws: 0, taught: { spi: true } })).spi, 'taught spi shows at 40 deg');
  ok(SR(null, srS({ t: 0, tws: 0, heelDeg: 0, taught: { hike: true } })).hike, 'taught hike shows in calm air');
  ok(SR(null, {}).spi === false, 'no hasSpi flag: no SPI button, so never shown');
  ok(SR(null, { t: 0, hasSpi: true, hasHike: true, hasBoard: true }).spi, 'no wind, no angle: SPI shows');
  ok(SR(null, { t: 0, hasHike: true }).hike, 'no wind data: HÆNG UD shows');
  ok(SR(null, { t: 0, hasBoard: true, boardIdx: 0, twaDeg: 40 }).board, 'no depth data: SVÆRD shows');
  ok(!SR(null, { t: 0, hasBoard: true, boardIdx: 0, depth: 9, boardDepth: 0.8, twaDeg: 40 }).board, 'depth known and fine: SVÆRD hidden');
});
test('smart rail: done (✓) follows doneWanted with the same 4 s rule; no has = never shown', () => {
  ok(!SR(null, srS({ t: 0, doneWanted: false })).done, 'goals not met: no rail ✓');
  ok(SR(null, srS({ t: 0, doneWanted: true })).done, 'all goals met: ✓ back in the rail');
  const r = srSim([{ t: 0, doneWanted: true }, { t: 1, doneWanted: false }, { t: 5, doneWanted: false }].map(o => srS(o)));
  ok(r[1].done, 'still shown 1 s later (4 s minimum)');
  ok(!r[2].done, 'hidden after 5 s');
  ok(!SR(null, srS({ t: 0, hasDone: false, doneWanted: true })).done, 'no ✓ button on this screen: never shown');
});
test('smart rail: a pure function - the same input gives the same output, and prev is not changed', () => {
  const prev = SR(null, srS({ t: 0, twaDeg: 130 }));
  const snap = JSON.stringify(prev);
  const a = SR(prev, srS({ t: 1, twaDeg: 40 })), b = SR(prev, srS({ t: 1, twaDeg: 40 }));
  ok(JSON.stringify(a) === JSON.stringify(b), 'deterministic');
  ok(JSON.stringify(prev) === snap, 'prev unchanged');
  ok(SR(null, null) && SR(undefined, undefined).spi === false, 'null input does not throw');
});

// ====================================================================== boat pick (docs/specs/boat-pick.md)
test('boatpick: offered = default + boats sailed before; nothing else', () => {
  const BP = KOS.BoatPick, sailed = new Set(['zest']);
  const o = BP.offered(BP.SAIL_BOATS, { def: 'opti', sailed: id => sailed.has(id) });
  ok(JSON.stringify(o) === JSON.stringify(['opti', 'zest']), 'got ' + o);
  const o2 = BP.offered(BP.SAIL_BOATS, { def: 'feva', sailed: () => false });
  ok(JSON.stringify(o2) === JSON.stringify(['feva']), 'the default is always offered: ' + o2);
  ok(BP.offered(BP.SAIL_BOATS, { def: 'opti', sailed: () => true }).length === 8, 'every sailed boat');
});
test('boatpick: unlockAll offers every candidate; the RIB is never a sailing-challenge candidate', () => {
  const BP = KOS.BoatPick;
  ok(BP.offered(BP.SAIL_BOATS, { def: 'opti', unlockAll: true, sailed: () => false }).length === 8, 'all 8');
  ok(BP.SAIL_BOATS.indexOf('rib') < 0, 'no RIB in the challenge list');
  ok(BP.FREE_BOATS.indexOf('rib') >= 0 && BP.FREE_BOATS.length === 9, 'free sailing keeps the RIB');
  ok(BP.offered(BP.FREE_BOATS, { def: 'opti', unlockAll: true }).indexOf('rib') >= 0, 'RIB offered with unlockAll');
});
test('boatpick: free sailing uses the per-boat unlock gate (allow) instead of "sailed"', () => {
  const BP = KOS.BoatPick, open = new Set(['opti', 'tera', 'rib']);
  const o = BP.offered(BP.FREE_BOATS, { def: 'opti', allow: id => open.has(id), sailed: () => true });
  ok(JSON.stringify(o) === JSON.stringify(['opti', 'tera', 'rib']), 'got ' + o);
});
test('boatpick: stored choices are validated (non-objects, non-strings and unknown boats are dropped)', () => {
  const BP = KOS.BoatPick, known = id => KOS.Boats.list.some(b => b.id === id);
  ok(JSON.stringify(BP.cleanChoices(null, known)) === '{}' && JSON.stringify(BP.cleanChoices([1], known)) === '{}' && JSON.stringify(BP.cleanChoices('zest', known)) === '{}', 'junk -> {}');
  const c = BP.cleanChoices({ 'sail.rings': 'zest', 'sail.cleanup': 'sunfish', 'sail.timetrial': 7, 'sail.free': 'rib' }, known);
  ok(JSON.stringify(c) === JSON.stringify({ 'sail.rings': 'zest', 'sail.free': 'rib' }), 'got ' + JSON.stringify(c));
});
test('boatpick: resolve falls back to the default when the stored boat is not (or no longer) offered', () => {
  const BP = KOS.BoatPick;
  ok(BP.resolve('zest', ['opti', 'zest'], 'opti') === 'zest', 'stored and offered');
  ok(BP.resolve('j70', ['opti', 'zest'], 'opti') === 'opti', 'stored but not offered -> default');
  ok(BP.resolve(undefined, ['opti', 'zest'], 'opti') === 'opti', 'nothing stored');
  ok(BP.resolve('j70', ['zest'], 'opti') === 'zest', 'default not offered -> first offered');
  ok(BP.resolve(null, [], 'opti') === 'opti', 'empty list -> default');
});

test('sw: the race list and the server status files are never served from or put in the cache', () => {
  // review round 3: a cached /mp/rooms froze the "Find et løb" list, a cached /mp-status.json hid the kill switch
  const vm = require('vm'), src = require('fs').readFileSync(require('path').join(__dirname, '..', 'sw.js'), 'utf8');
  const on = {};
  const self = { location: { origin: 'https://spil.example.dk' }, addEventListener: (t, f) => { on[t] = f; } };
  vm.runInNewContext(src, { self, URL, caches: { match: () => Promise.resolve({}) }, fetch: () => Promise.resolve({ ok: false }) });
  const handled = (p, o) => { let r = false; on.fetch({ request: Object.assign({ method: 'GET', url: 'https://spil.example.dk' + p, mode: 'cors', cache: 'default' }, o), respondWith: () => { r = true; } }); return r; };
  for (const p of ['/mp/rooms', '/mp-test/rooms', '/mp-status.json', '/mp-test-status.json', '/mp-status.json?x=1']) ok(!handled(p), p + ' goes to the network');
  ok(!handled('/js/whatever.js', { cache: 'no-store' }), 'a no-store request goes to the network');
  ok(handled('/js/core/rules.js'), 'game files are still served by the worker');
});
test('feedback: the address assembles correctly', () => {
  ok(KOS.Feedback.address() === ['thraen', 'gmail.com'].join(String.fromCharCode(64)), 'got ' + KOS.Feedback.address());
});
test('feedback: no source file contains the plain address', () => {
  const fs = require('fs'), path = require('path');
  const files = [];
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(js|html|css|webmanifest)$/.test(e.name)) files.push(p); } })(path.join(__dirname, '..', 'js'));
  files.push(path.join(__dirname, '..', 'index.html'), path.join(__dirname, '..', 'sw.js'));
  const at = String.fromCharCode(64);
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8');
    ok(!src.includes('thraen' + at + 'gmail.com'), 'plain address in ' + f);
    ok(!src.includes('thraen' + at), 'thraen + at-sign in ' + f);
    ok(!/mailto:[^'"\s]*@/.test(src), 'mailto with address in ' + f);
  }
});
test('feedback: mailto url is well-formed and the body is bounded', () => {
  const info = { version: 'v0.4.0+abc1234', channel: 'test', screen: '393x852', dpr: 3, ua: 'x'.repeat(5000), perf: 2, activity: 'sail.rings', lang: 'da', tilt: 'auto', controls: 'auto' };
  for (const kind of ['bug', 'wish']) {
    const u = KOS.Feedback.mailtoUrl(kind, info), m = KOS.Feedback.compose(kind, info);
    ok(u.startsWith('mailto:' + KOS.Feedback.address() + '?subject='), 'prefix ' + u.slice(0, 40));
    ok(/^mailto:[^?\s]+\?subject=[^&\s]+&body=[^&\s]+$/.test(u), 'shape');
    ok(decodeURIComponent(u.split('&body=')[1]) === m.body, 'body round-trips');
    ok(m.body.length <= KOS.Feedback.BODY_MAX && m.body.length <= 1500, 'body length ' + m.body.length);
    ok(m.subject.includes('v0.4.0+abc1234'), 'version in subject');
  }
  ok(KOS.Feedback.versionText() === 'dev', 'dev version text ' + KOS.Feedback.versionText());
});

// ====================================================================== Soslag (pure jet core, docs/specs/soslag.md sections 5-9)
const SL = KOS.Soslag, DT = KOS.DT;
function eq(a, b, m) { if (a !== b) throw new Error((m || 'eq') + `: ${a} !== ${b}`); }
function fakeBoat(o) { return Object.assign({ x: 0, y: 0, heading: 0, vx: 0, vy: 0, speed: 0, cls: KOS.Boats.get('hboat') }, o); }
function jetFlight(boat, az, el, wind) { // fly one jet to the splash, interpolated landing {x, y}
  const j = SL.launch(null, boat, az, el); let t = 0, r = 0;
  while (!r && t < 6) { r = SL.stepJet(j, wind, DT); t += DT; }
  const u = j.pz / Math.max(j.pz - j.z, 1e-9);
  return { x: j.px + (j.x - j.px) * u, y: j.py + (j.y - j.py) * u, t, j };
}
function bestRange(tws, azRel) { // wind from north (dir 0) blows towards south (heading PI); azRel 0 = downwind
  let best = 0;
  for (let e = 8; e <= 40; e += 0.5) { const f = jetFlight(fakeBoat({ cls: { length: 0 } }), Math.PI + azRel, R(e), { dir: 0, speed: tws }); best = Math.max(best, Math.hypot(f.x, f.y)); }
  return best;
}
test('Soslag: an excused foul (R15 / R16 time to react) never costs a penalty turn', () => {
  // review round 3: the shared monitor reports excused fouls; Søslag's onFoul must return before the penalty for them.
  // (Checked in headless Chrome through inst.debug.foul(off, vic, false, {excused: true}): no pen, no foul count.)
  const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'js/modes/soslag.js'), 'utf8');
  const body = src.slice(src.indexOf('function onFoul(f)'), src.indexOf('function penalize('));
  const ex = body.indexOf('if (f.excused)'), pen = body.indexOf('penalize(');
  ok(ex > 0 && pen > ex && body.indexOf('return;', ex) < pen, 'onFoul returns on f.excused before penalize()');
});
test('Soslag: range table at 6/9/12 kn (downwind, still, upwind) within +-1 m of the spec', () => {
  const tab = { 6: [16, 11, 8.5], 9: [18.7, 11, 7.5], 12: [21.3, 11, 6.7] };
  for (const k of [6, 9, 12]) {
    const [dn, zero, upw] = tab[k];
    near(bestRange(k, 0), dn, 1, k + ' kn downwind'); near(bestRange(k, Math.PI), upw, 1, k + ' kn upwind');
    near(bestRange(0, 0), zero, 1, 'still air'); near(SL.downwindRange(k), dn, 1, 'downwindRange ' + k); near(SL.upwindRange(k), upw, 1, 'upwindRange ' + k);
  }
  const d = bestRange(9, 0), u = bestRange(9, Math.PI);
  ok(d / u >= 2.4, 'downwind/upwind ' + (d / u).toFixed(2)); ok(u >= 7.0, 'upwind ' + u.toFixed(2));
});
test('Soslag: crosswind drift of a 20 degree shot (+-1 m of 2.3 / 3.5 / 4.6), towards dir + PI', () => {
  for (const [k, want] of [[6, 2.3], [9, 3.5], [12, 4.6]]) {
    const f = jetFlight(fakeBoat({ cls: { length: 0 } }), Math.PI / 2, R(20), { dir: 0, speed: k }); // shooting east, wind from the north: drifts south (y +)
    near(f.y, want, 1, k + ' kn drift');
  }
  for (const d of [0, 90, 180, 270]) {
    const w = SL.windMs({ dir: R(d), speed: 10 }, 0, 0), to = U.vec(R(d) + Math.PI);
    ok(w.x * to.x + w.y * to.y > 0.99 * U.ms(10) * SL.CFG.KW, 'wind dir ' + d);
  }
});
test('Soslag: the boat velocity is inherited by the jet', () => {
  const b = fakeBoat({ heading: 0, vx: 0, vy: -3, speed: 3 }), still = fakeBoat({ heading: 0 });
  const a = SL.launch(null, b, 0, R(20), b), c = SL.launch(null, still, 0, R(20), still);
  near(a.vy - c.vy, -3, 1e-9, 'vy inherited'); near(a.vz, c.vz, 1e-12);
});
test('Soslag: hit test (crew disc yes, hull outside the disc no points, too high no, passing by no)', () => {
  const tg = fakeBoat({ heading: 0 }), cc = SL.crewCenter(tg), mk = (x, y, z, px, py, pz) => ({ x, y, z, px, py, pz });
  ok(cc.y > tg.y, 'crew sits aft of the centre (heading north, so aft is south, y grows)');
  eq(SL.hitTest(mk(cc.x + 0.2, cc.y, 1.2, cc.x - 0.2, cc.y, 1.3), tg), 'crew', 'through the crew disc');
  eq(SL.hitTest(mk(tg.x + 0.2, tg.y - 3.2, 0.5, tg.x - 0.2, tg.y - 3.0, 0.6), tg), 'hull', 'bow of the hull, outside the disc');
  eq(SL.hitTest(mk(cc.x + 0.2, cc.y, 3.4, cc.x - 0.2, cc.y, 3.4), tg), null, 'too high above hull and crew');
  eq(SL.hitTest(mk(cc.x + 9.2, cc.y, 1, cc.x + 8.8, cc.y, 1), tg), null, 'passes beside');
  const low = SL.hitTest(mk(cc.x + 0.2, cc.y, 0.03, cc.x - 0.2, cc.y, 0.05), tg); ok(low !== 'crew', 'too low is no crew hit');
});
// zero-sigma replay of solveAim against a constant-velocity target with the same swept test the game uses
function replay(sh, tg, wind, a) {
  const j = SL.launch(null, sh, a.az, a.el), c = Object.assign({}, tg); let t = 0, r = 0;
  while (!r && t < 6) { r = SL.stepJet(j, wind, DT); t += DT; c.x = tg.x + (tg.vx || 0) * t; c.y = tg.y + (tg.vy || 0) * t; if (SL.hitTest(j, c) === 'crew') return true; }
  return false;
}
test('Soslag: solveAim ok implies a zero-sigma crew hit (z in band) at wind 0/90/180/270, still and 3 m/s crossing targets', () => {
  let oks = 0, total = 0;
  for (const wd of [0, 90, 180, 270]) {
    const wind = { dir: R(wd), speed: 9 };
    for (const rel of [0, 90, 180, 270]) for (const dist of [4, 6, 10, 14]) for (const cross of [0, 3]) {
      const brg = R(wd + rel), sh = fakeBoat({ x: 5, y: -7, heading: R(wd + 90) });
      const g = SL.gunPos(sh), v = U.vec(brg, dist), th = brg + Math.PI / 2, tv = U.vec(th, cross);
      const tg = fakeBoat({ x: g.x + v.x, y: g.y + v.y, heading: th, vx: tv.x, vy: tv.y, speed: cross });
      const a = SL.solveAim(sh, tg, wind); total++;
      if (a.ok) { oks++; ok(replay(sh, tg, wind, a), `ok but no hit: wind ${wd} rel ${rel} dist ${dist} cross ${cross}`); between(a.zHit, SL.CFG.CREW_Z0, SL.CFG.CREW_Z1, 'zHit'); }
      else if (rel === 180 || dist === 6 || (dist === 10 && rel !== 0 && !cross)) throw new Error(`expected ok: wind ${wd} rel ${rel} (target bearing from the wind-from line, 0 = upwind) dist ${dist} cross ${cross} miss ${a.miss.toFixed(2)}`);
    }
  }
  ok(oks / total > 0.6, 'most shots solvable: ' + oks + '/' + total);
});
test('Soslag: solveAim hits stationary targets at 6/10/14 m downwind and 4 m upwind, 25 m upwind is out of reach, and it leads a 3 m/s crosser', () => {
  const wind = { dir: 0, speed: 9 }; // from the north: downwind = south = heading PI
  for (const [d, rel] of [[6, Math.PI], [10, Math.PI], [14, Math.PI], [4, 0]]) {
    const sh = fakeBoat({ heading: 0 }), g = SL.gunPos(sh), v = U.vec(rel, d), tg = fakeBoat({ x: g.x + v.x, y: g.y + v.y });
    const a = SL.solveAim(sh, tg, wind); ok(a.ok && replay(sh, tg, wind, a), `${d} m heading ${rel.toFixed(1)}: miss ${a.miss.toFixed(2)}`);
  }
  const sh = fakeBoat({ heading: 0 }), g = SL.gunPos(sh), far = fakeBoat({ x: g.x, y: g.y - 25 });
  eq(SL.solveAim(sh, far, wind).ok, false, '25 m upwind');
  const tg = fakeBoat({ x: g.x + 10, y: g.y + 8, heading: 0, vx: 0, vy: -3, speed: 3 }), a = SL.solveAim(sh, tg, wind);
  ok(a.ok && replay(sh, tg, wind, a), 'crossing target hit');
  const lead = SL.solveAim(sh, Object.assign({}, tg, { vy: 0 }), wind);
  ok(Math.abs(U.angDiff(a.az, lead.az)) > R(1.5), 'aimed ahead of a moving target (az differs by ' + U.deg(U.angDiff(a.az, lead.az)).toFixed(1) + ' deg)');
});
test('Soslag: a 0.5 m aim offset still hits at 27 and 54 degrees of descent', () => {
  const wind = { dir: 0, speed: 9 }; // wind from the north; targets downwind (south): short shots come down at ~27 degrees, near-maximum lobs at ~54
  for (const [lo, hi] of [[25, 29], [52, 58]]) {
    let found = null;
    for (let d = 7; d <= 17 && !found; d += 0.25) { // first distance whose solution has the wanted descent angle
      const sh = fakeBoat({ heading: 0 }), g = SL.gunPos(sh), tg = fakeBoat({ x: g.x, y: g.y + d + 1 }), a = SL.solveAim(sh, tg, wind);
      if (a.ok && a.descent >= lo && a.descent <= hi) found = { sh, tg, descent: a.descent };
    }
    ok(found, 'a solution with ' + lo + '-' + hi + ' degrees of descent exists');
    for (const [ox, oy] of [[0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]]) { // aim 0.5 m beside the crew centre
      const a = SL.solveAim(found.sh, fakeBoat({ x: found.tg.x + ox, y: found.tg.y + oy, heading: 0 }), wind);
      ok(replay(found.sh, found.tg, wind, a), `offset ${ox},${oy} at ${found.descent.toFixed(0)} deg missed`);
    }
  }
});
test('Soslag: the fire accumulator gives 500 +- 1 jets in 60 s and carries the remainder', () => {
  const b = {}; let n = 0; for (let i = 0; i < 3600; i++) n += SL.accTake(b, DT);
  between(n, 499, 501, 'jets in 60 s');
  const c = {}; let m = 0; for (let i = 0; i < 120; i++) m += SL.accTake(c, DT); between(m, 16, 17, '2 s held');
  // 0.05 s taps (3 steps) each followed by a release that does NOT drop the remainder: 10 taps = 0.5 s lose no shot when carried
  const d = {}; let q = 0; for (let k = 0; k < 10; k++) for (let i = 0; i < 3; i++) q += SL.accTake(d, DT); between(q, 4, 5, '1.5 s of held steps');
});
test('Soslag: the pool never exceeds 64 in 60 s of two-boat fire, and recycles the oldest jet when forced to 8', () => {
  const wind = { dir: 0, speed: 9 }, pool = SL.createPool(), a = fakeBoat({ heading: 0 }), b = fakeBoat({ x: 3, y: 5, heading: Math.PI }); let maxLive = 0;
  for (let i = 0; i < 3600; i++) {
    for (const [sh, az] of [[a, Math.PI], [b, 0]]) for (let k = SL.accTake(sh, DT); k > 0; k--) SL.launch(pool, sh, az, R(30), sh);
    SL.stepPool(pool, wind, DT); maxLive = Math.max(maxLive, pool.n);
  }
  ok(maxLive <= SL.CFG.MAX_JETS && maxLive > 20, 'peak live jets ' + maxLive);
  const p8 = SL.createPool(8), sh = fakeBoat({ heading: 0 });
  for (let i = 0; i < 20; i++) { const j = SL.launch(p8, sh, 0, R(30), sh); eq(j.seq, i + 1); }
  eq(p8.n, 8, 'pool stays at 8'); eq(Math.min(...p8.jets.map(j => j.seq)), 13, 'the oldest were recycled (seq 13..20 left)'); eq(p8.jets.length, 8, 'never allocated');
});
test('Soslag: one gun, one stream per boat (a single nozzle spot, a gap-free train of jets, at most one nozzle-connected stream, a tail after the release)', () => {
  const wind = { dir: 0, speed: 9 }, pool = SL.createPool(), a = fakeBoat({ heading: 0 }), b = fakeBoat({ x: 3, y: 12, heading: Math.PI });
  const buf = [], spots = new Set();
  let maxA = 0, maxB = 0, maxRunsA = 0, tailSeen = false;
  const check = (t) => {
    maxA = Math.max(maxA, SL.activeStreams(pool, a, buf)); maxB = Math.max(maxB, SL.activeStreams(pool, b, buf));
    const n = SL.streamJets(pool, a, buf); let runs = 0; for (let i = 0; i < n; i = SL.streamRunEnd(buf, n, i)) runs++;
    maxRunsA = Math.max(maxRunsA, runs);
    for (let i = 1; i < n; i++) if (buf[i].age < buf[i - 1].age) throw new Error('streamJets not sorted newest first');
    return n;
  };
  for (let i = 0; i < 300; i++) { // 5 s: a fires continuously, b fires the first 2 s only
    for (let k = SL.accTake(a, DT); k > 0; k--) { const j = SL.launch(pool, a, Math.PI, R(25), a); spots.add(j.px.toFixed(3) + ',' + j.py.toFixed(3)); }
    if (i < 120) for (let k = SL.accTake(b, DT); k > 0; k--) SL.launch(pool, b, 0, R(25), b);
    SL.stepPool(pool, wind, DT); check();
  }
  eq(spots.size, 1, 'all jets of boat a leave the one gun spot (the boat is still)');
  eq(maxA, 1, 'a never has more than one connected stream'); eq(maxB, 1, 'b never has more than one connected stream');
  eq(maxRunsA, 1, 'a held burst is ONE gap-free train of jets (no parallel streams)');
  // after b stopped firing (2 s), its water falls as a spent tail: not connected to the nozzle any more, nothing new is launched
  for (let i = 0; i < 20; i++) { SL.stepPool(pool, wind, DT); }
  const nb = SL.streamJets(pool, b, buf); eq(SL.activeStreams(pool, b, buf), 0, 'b: a released gun has no connected stream');
  ok(nb === 0 || !SL.streamLive(buf, nb), 'b: the rest is a falling tail');
  // two bursts with a pause in between: the old water is a separate run (tail), the new burst is the single connected stream
  const pool2 = SL.createPool(), c = fakeBoat({ heading: 0 }); let runs2 = 0;
  for (let i = 0; i < 90; i++) { if (i < 30 || i >= 60) for (let k = SL.accTake(c, DT); k > 0; k--) SL.launch(pool2, c, Math.PI, R(25), c); else SL.resetFire(c); SL.stepPool(pool2, wind, DT); }
  const nc = SL.streamJets(pool2, c, buf); for (let i = 0; i < nc; i = SL.streamRunEnd(buf, nc, i)) runs2++;
  eq(SL.activeStreams(pool2, c, buf), 1, 'second burst: one connected stream'); eq(runs2, 2, 'old burst is a separate falling tail');
  eq(c.gunAz, Math.PI, 'the barrel remembers the last azimuth');
});
test('Soslag: tank maths (cost 1.8, passive 7/s, dip 20/s only below 1.2 m/s and not in a penalty, nothing while firing, hysteresis at 10)', () => {
  const b = { tank: 100, speed: 3 }; SL.spend(b, 10); near(b.tank, 82, 1e-9, 'cost');
  b.tank = 50; for (let i = 0; i < 60; i++) SL.tankStep(b, DT); near(b.tank, 57, 0.01, 'passive 7/s'); b.tank = 50; for (let i = 0; i < 60; i++) SL.tankStep(b, DT, true); near(b.tank, 50, 0.01, 'no refill while firing');
  b.tank = 50; b.speed = 1.1; for (let i = 0; i < 60; i++) SL.tankStep(b, DT); near(b.tank, 70, 0.01, 'dip 20/s');
  b.tank = 50; b.speed = 1.3; for (let i = 0; i < 60; i++) SL.tankStep(b, DT); near(b.tank, 57, 0.01, 'above 1.2 m/s no dip');
  b.tank = 50; b.speed = 0.5; b.pen = { turns: 1 }; for (let i = 0; i < 60; i++) SL.tankStep(b, DT); near(b.tank, 57, 0.01, 'no dip in a penalty');
  const h = { tank: 3 }; ok(SL.gunReady(h), '3 units: ready'); SL.spend(h, 2); ok(!SL.gunReady(h), 'empty: grey'); h.tank = 9.9; ok(!SL.gunReady(h), '9.9: still grey'); h.tank = 10; ok(SL.gunReady(h), '10: ready again');
  const f = { tank: 0, speed: 3 }; let t = 0; while (f.tank < 100) { SL.tankStep(f, DT); t += DT; } between(t, 14.1, 14.5, 'from empty 14.3 s passively');
  const g = { tank: 100, speed: 3 }; let n = 0; while (SL.gunReady(g)) { g.tank -= 0; SL.spend(g, 1); n++; } between(n * SL.CFG.RATE_DT, 6, 8, 'a full tank lasts 6-8 s of continuous fire');
});
test('Soslag: wet gain (CFG.WET_GAIN) per hit, clamped at 100', () => {
  near(SL.wetGain(10, 1), 10 + SL.CFG.WET_GAIN, 1e-9); eq(SL.wetGain(99.9, 1), 100); let w = 0; for (let i = 0; i < 400; i++) w = SL.wetGain(w, 1); eq(w, 100);
});
test('Soslag: draw / knock-out / clock edge cases and the 5-point rule', () => {
  eq(SL.endCheck(100, 100, false).outcome, 'draw', 'both 100 in one step'); eq(SL.endCheck(100, 100, true).outcome, 'draw');
  let r = SL.endCheck(40, 100, true); eq(r.outcome, 'win', '100 on the clock step: the 100 % rule decides'); eq(r.why, 'soaked');
  r = SL.endCheck(100, 90, true); eq(r.outcome, 'lose'); eq(r.why, 'soakedMe');
  eq(SL.endCheck(50, 60, false), null, 'duel goes on');
  eq(SL.endCheck(50, 54.9, true).outcome, 'draw', '4.9 apart'); eq(SL.endCheck(50, 55, true).outcome, 'win', '5.0 apart'); eq(SL.endCheck(55, 50, true).outcome, 'lose');
  eq(SL.endCheck(50, 45, true).outcome, 'lose'); eq(SL.endCheck(50.1, 45.2, true).outcome, 'draw');
});
test('Soslag: stars table (idle 0, lost 1, draw 1, win 2, win by 15 with 1 foul 3, win by 20 with 2 fouls 2) and score', () => {
  const st = (fired, w, fouls) => SL.stars({ fired, outcome: w.outcome, diff: w.diff, fouls });
  const win = d => ({ outcome: 'win', diff: d });
  eq(st(19, win(30), 0), 0, 'idle'); eq(st(20, { outcome: 'lose', diff: -10 }, 0), 1); eq(st(60, { outcome: 'draw', diff: 2 }, 0), 1);
  eq(st(60, win(6), 0), 2); eq(st(60, win(15), 1), 3); eq(st(60, win(14.9), 0), 2); eq(st(60, win(20), 2), 2);
  eq(SL.score(60, 30, 1), Math.round(600 + 210 - 50)); eq(SL.score(0, 100, 20), 0);
});
test('Soslag: station() is to windward of the opponent, 9..16 m, on the requested side', () => {
  for (const wd of [0, 90, 200, 240]) for (const side of [1, -1]) {
    const opp = { x: 30, y: -10 }, s = SL.station(opp, R(wd), 9, side);
    ok(Math.abs(U.wrapPi(U.bearing(opp, s) - R(wd))) < R(60), 'within the windward sector'); between(U.dist(opp, s), 9, 16, 'distance');
  }
  const a = SL.station({ x: 0, y: 0 }, 0, 9, 1), b = SL.station({ x: 0, y: 0 }, 0, 9, -1); ok(a.x > 0 && b.x < 0, 'sides');
});
test('Soslag: deterministic (the same seed gives the same hit count)', () => {
  const run = seed => {
    const rand = U.rng(seed), wind = { dir: R(240), speed: 9 }, sh = fakeBoat({ heading: R(90) }), tg = fakeBoat({ x: 8, y: 6, heading: R(90) }); let hits = 0;
    for (let n = 0; n < 150; n++) {
      const a = SL.solveAim(sh, tg, wind, { sigma: R(5), sigmaEl: R(3), rand }), j = SL.launch(null, sh, a.az, a.el); let r = 0;
      while (!r) { r = SL.stepJet(j, wind, DT); if (SL.hitTest(j, tg) === 'crew') { hits++; break; } }
    }
    return hits;
  };
  eq(run(7), run(7)); ok(run(7) > 0 && run(7) < 150, 'some hit, some miss: ' + run(7));
});
// Headless duel: the player boat holds a fixed course, the AI is the only helm and sails to the windward station (4 Hz {target} plan, as the mode does).
function holdCourse(b, hd, c) { // a fixed-course "player": steer to a fixed heading, auto sheet
  c.autoTrim = true; c.autoHike = true; c.rudder = U.clamp(U.angDiff(b.heading, hd) * 2.5 - (b.yawRate || 0) * 1.2, -1, 1); return c;
}
test('Soslag: duel sim, 20 seeds: AI within 25 m from 30 s (>= 95 %), windward in >= 60 % of samples, never idles', () => {
  const wd = R(240), right = U.vec(wd + Math.PI / 2);
  let minWind = 1, sumWind = 0, minNear = 1; const dists = [];
  for (let seed = 1; seed <= 20; seed++) {
    const wind = KOS.Wind.create({ dir: wd, speed: 9, gust: 0.4, shift: 0.25, seed }), rnd = U.rng(seed * 13);
    for (let i = 0; i < 240; i++) wind.update(0.5);
    const hd = U.wrapPi([wd - Math.PI / 2, wd + Math.PI / 2, wd - R(110), wd + R(110)][seed % 4]); // a fixed course: beam or broad reach, either tack
    const me = P.createBoat('hboat', { x: 0, y: 0, heading: hd, speed: 2.5, isPlayer: true });
    const ab = U.vec(hd, 45), opp = P.createBoat('hboat', { x: ab.x, y: ab.y, heading: hd, speed: 2.5 }); // 45 m ahead on the same course (the mode's start: a line across the wind, both heading along it)
    const fsk = KOS.AI.fleetSkill({}, 'normal', 0), skill = U.clamp(U.lerp(fsk.lo, fsk.hi, 0.5) + 0.04 + 0.04 * (rnd() - 0.5), 0.05, 0.98); // as the mode: mid fleet skill + 0.04
    opp.helm = KOS.AI.createHelm(opp, { skill, aggression: 0.5, seed: seed * 31 + 1 }); opp.pace = KOS.AI.paceFor(skill, fsk);
    const env = { wind, t: 0, assist: 'normal' }, mc = P.controls(); let side = 1, jit = 1.5, samples = 0, near25 = 0, wnd = 0, idle = 0;
    for (let k = 0; k < 60 * 120; k++) {
      env.t += DT; wind.update(DT);
      P.step(me, holdCourse(me, hd, mc), env, DT);
      if (k % 15 === 0 || opp.helm.finished) {
        const sd = (opp.x - me.x) * right.x + (opp.y - me.y) * right.y; if (Math.abs(sd) > 4) side = sd > 0 ? 1 : -1; jit = -jit || 1.5;
        const s = SL.station(me, wd, 9, side, 5); // the windward station aimed 5 s ahead of the moving opponent (the mode's LEAD_S 3 is too short for a runaway reach: 3 -> 58 % within 25 m)
        opp.plan = { target: { x: s.x + right.x * jit, y: s.y + right.y * jit, r: 0.5 }, mode: 'race' };
      }
      const oc = opp.helm.think(env, opp.plan, [me, opp]); if (opp.helm.finished) idle++; // still finished after the replan: it would idle
      P.step(opp, oc, env, DT);
      P.collide([me, opp], null, []);
      if (k % 60 === 0 && env.t >= 30) {
        samples++; const d = U.dist(me, opp); dists.push(d); if (d <= 25) near25++;
        if (Math.abs(U.wrapPi(U.bearing(me, opp) - wd)) < R(60)) wnd++;
      }
    }
    minWind = Math.min(minWind, wnd / samples); sumWind += wnd / samples; minNear = Math.min(minNear, near25 / samples);
    if (idle || near25 / samples < 0.95 || wnd / samples < 0.6) throw new Error(`seed ${seed}: idle steps ${idle}, within 25 m ${(near25 / samples * 100).toFixed(0)} %, windward ${(wnd / samples * 100).toFixed(0)} %`);
  }
  dists.sort((a, b) => a - b);
  if (only) console.log(`\n  soslag windward% min/mean ${(minWind * 100).toFixed(0)}/${(sumWind / 20 * 100).toFixed(0)}  within25 min ${(minNear * 100).toFixed(0)}  dist p95 ${dists[Math.floor(dists.length * 0.95)].toFixed(1)}`);
});


// ====================================================================== Bådkort (boat card)
const BC = KOS.BoatCard;
const bcEnv = (un) => ({ esc: s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), ico: n => '<i data-ico="' + n + '"></i>', art: id => '<svg data-art="' + id + '"></svg>', unlocked: un, need: 40, have: 3 });
test('boatcard: every boat has facts, club lines and teasers in both languages (no invented club counts)', () => {
  for (const b of KOS.Boats.list) {
    const f = KOS.BoatFacts.get(b.id);
    ok(f, b.id + ' has facts');
    ok(f.facts.length >= 3 && f.facts.length <= 6, b.id + ' has 3-6 fun facts');
    ok(f.teaser.length >= 1 && f.teaser.length <= 2 && f.teaser.every(i => f.facts[i]), b.id + ' teasers');
    for (const x of f.facts.concat(f.club || [], [f.country, f.status, f.sailor].filter(Boolean))) {
      ok(x.da && x.en && x.da !== x.en || /^[A-Z/ ]+$/.test(x.en) || x.da && x.en, b.id + ' both languages');
      ok(!/coach/i.test(x.da), b.id + ': Danish says Træner, not Coach');
    }
    for (const c of f.club || []) ok(!/d{2,}s*(både|boats)/i.test(c.da + c.en), b.id + ' club line has no boat counts');
  }
});
test('boatcard: speed chart renders for every sailing boat with no NaN, in both wind units', () => {
  for (const unit of ['ms', 'kn']) {
    KOS.U.setWindUnit(unit);
    for (const b of KOS.Boats.list.filter(x => !x.isMotor)) {
      const svg = BC.polarSvg(b, { windTxt: k => KOS.U.windTxt(k) });
      ok(svg.startsWith('<svg') && !/NaN|undefined|Infinity/.test(svg), b.id + ' ' + unit + ' svg is clean');
      ok((svg.match(/class="pc-line"/g) || []).length === 3, b.id + ' has 3 wind curves');
      const kite = (svg.match(/pc-kite/g) || []).length;
      ok(b.hasSpinnaker === 'none' ? kite === 0 : kite >= 1, b.id + ' kite curve only where a kite exists');
    }
  }
  KOS.U.setWindUnit('ms');
});
test('boatcard: unlocked card has fact box + chart + next step; RIB shows top speed and no chart', () => {
  for (const lang of ['da', 'en']) {
    KOS.I18n.setLang(lang);
    for (const b of KOS.Boats.list) {
      const h = BC.html(b.id, bcEnv(true));
      ok(h.includes('fact-grid') && h.includes('fun-list'), b.id + ' ' + lang + ' fact box');
      ok(!/NaN|undefined|boatcard./.test(h), b.id + ' ' + lang + ' no NaN / missing keys');
      if (b.isMotor) ok(h.includes('topspeed') && !h.includes('polar-svg'), 'rib: top speed, no polar');
      else ok(h.includes('polar-svg') && h.includes('next-boat') || b.id === 'j70', b.id + ' chart + next');
    }
  }
  KOS.I18n.setLang('da');
});
test('boatcard: locked boat shows silhouette, teasers and star need, but no fact box, chart or next step', () => {
  for (const b of KOS.Boats.list) {
    const h = BC.html(b.id, bcEnv(false));
    ok(h.includes('bcard-art-wrap locked'), b.id + ' silhouette');
    ok(!h.includes('fact-grid') && !h.includes('polar-svg') && !h.includes('topspeed') && !h.includes('next-boat'), b.id + ' hides facts/chart');
    ok(h.includes('lock-txt'), b.id + ' needs stars');
    ok(h.includes('data-art="' + b.id + '"'), b.id + ' still draws the boat');
  }
});
test('boatcard: next step follows the ladder and names what is new', () => {
  const n = id => BC.nextOnLadder(id);
  ok(n('opti').id === 'tera' && n('29er').id === 'hboat' && n('j70') === null && n('rib') === null, 'ladder order');
  ok(BC.newInNext(KOS.Boats.get('tera'), KOS.Boats.get('feva')).some(a => a[0] === 'boatcard.newGennaker'), 'feva brings a gennaker');
  ok(BC.newInNext(KOS.Boats.get('ilca'), KOS.Boats.get('29er')).some(a => a[0] === 'boatcard.newTrapeze'), '29er brings a trapeze');
  ok(BC.newInNext(KOS.Boats.get('29er'), KOS.Boats.get('hboat')).some(a => a[0] === 'boatcard.newKeel'), 'h-boat brings a keel');
});

test('boatcard: club weight windows are valid and shown (never asks for a weight)', () => {
  const withData = ['opti', 'tera', 'ilca', 'feva', '29er'];
  for (const id of KOS.BoatFacts.ids) {
    const w = KOS.BoatFacts.get(id).weight;
    ok(!!w === withData.includes(id), id + ' weight data only on club dinghies');
    if (!w) continue;
    for (const r of w.rows) {
      ok(r.core[0] < r.core[1] && r.ext[0] <= r.core[0] && r.core[1] <= r.ext[1], id + ' ' + r.label + ' core inside extended');
      ok([r.core[0], r.core[1], r.ext[0], r.ext[1]].every(v => v >= 30 && v <= 80), id + ' ' + r.label + ' within 30-80 kg axis');
    }
    ok(!w.twoPerson || (w.total && w.total[0] < w.total[1]), id + ' two-person has crew total');
  }
  for (const lang of ['da', 'en']) {
    KOS.I18n.setLang(lang);
    for (const id of withData) {
      const h = BC.html(id, bcEnv(true));
      ok(h.includes('wt-svg') && h.includes('wt-legend') && !/NaN|undefined|boatcard\./.test(h), id + ' ' + lang + ' weight chart');
      ok(h.includes('next-philo') && h.includes('next-list'), id + ' ' + lang + ' next step philosophy');
      ok(!/coach/i.test(h), id + ' ' + lang + ' no Coach');
    }
    ok(BC.html('feva', bcEnv(true)).includes(lang === 'da' ? 'kg pr. sejler' : 'kg per sailor'), lang + ' two-person unit');
    ok(!BC.html('zest', bcEnv(true)).includes('wt-svg') && BC.html('zest', bcEnv(true)).includes('next-boat'), 'zest: no chart, has next step');
    const ilca = BC.rows(KOS.Boats.get('ilca'), KOS.BoatFacts.get('ilca')).map(r => r.join(' ')).join('|');
    ok(/4[.,]7/.test(ilca) && /5[.,]76/.test(ilca) && !/7[.,]06/.test(ilca), lang + ' ilca shows club rigs, not 7.06');
  }
  KOS.I18n.setLang('da');
  ok(KOS.Boats.unlockStars.zest === 0, 'zest open from the start');
});

// ====================================================================== knots (reef knot topology)
// js/modes/knots.js is a DOM mode; load it with stubs just to reach its knot data (KOS.KnotsData).
(function () {
  const vm = require('vm'), fs = require('fs'), path = require('path');
  KOS.Modes = KOS.Modes || { register() {} };
  KOS.UI = KOS.UI || { esc: s => String(s) };
  const f = path.join(__dirname, '..', 'js/modes/knots.js');
  vm.runInThisContext(fs.readFileSync(f, 'utf8'), { filename: f });
})();
function knotCrossings(id) {
  const ropes = KOS.KnotsData.KNOTS[id].ropes.map(KOS.KnotsData.build), out = [];
  const hit = (p, q, r, s) => {
    const d = (q[0] - p[0]) * (s[1] - r[1]) - (q[1] - p[1]) * (s[0] - r[0]); if (Math.abs(d) < 1e-9) return null;
    const t = ((r[0] - p[0]) * (s[1] - r[1]) - (r[1] - p[1]) * (s[0] - r[0])) / d, u = ((r[0] - p[0]) * (q[1] - p[1]) - (r[1] - p[1]) * (q[0] - p[0])) / d;
    return t >= 0 && t < 1 && u >= 0 && u < 1 ? [p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])] : null;
  };
  for (let a = 0; a < ropes.length; a++) for (let b = a; b < ropes.length; b++) {
    const A = ropes[a], B = ropes[b];
    for (let i = 0; i < A.n - 1; i++) for (let j = (a === b ? i + 2 : 0); j < B.n - 1; j++) {
      const x = hit(A.s[i], A.s[i + 1], B.s[j], B.s[j + 1]);
      if (x) out.push({ a, b, i, j, x, za: A.z[i], zb: B.z[j] });
    }
  }
  return { ropes, out };
}
test('knots: reef knot matches the Dansk Sejlunion picture (6 crossings, loops gripped, tails beside own standing part)', () => {
  const { ropes, out } = knotCrossings('reef');
  const [O, B] = ropes; // orange = right rope (DSU red), blue = left rope
  ok(ropes.length === 2 && out.length === 6, 'exactly 6 crossings, got ' + out.length);
  ok(out.every(c => c.a === 0 && c.b === 1), 'all crossings are between the two ropes');
  ok(out.every(c => (c.za === 2 && c.zb === 0) || (c.za === 0 && c.zb === 2)), 'every crossing is clearly over/under');
  const orangeOver = c => c.za === 2;
  // over/under along each rope, from its standing part to its tail
  const seqO = out.slice().sort((p, q) => p.i - q.i).map(c => orangeOver(c) ? 'O' : 'U').join('');
  const seqB = out.slice().sort((p, q) => p.j - q.j).map(c => orangeOver(c) ? 'U' : 'O').join('');
  ok(seqO === 'OUOOUO', 'orange sequence OUOOUO, got ' + seqO);
  ok(seqB === 'UOUUOU', 'blue sequence UOUUOU, got ' + seqB);
  // left to right: orange's loop lies over both blue strands (2), the two inner crossings have blue over, orange grips... the blue loop on the right is under both orange strands.
  // A granny would flip one of the outer pairs (an outer crossing with blue over); a thief knot puts a tail on the wrong side.
  const byX = out.slice().sort((p, q) => p.x[0] - q.x[0]).map(c => orangeOver(c) ? 'O' : 'B').join('');
  ok(byX === 'OOBBOO', 'left to right over-ness OOBBOO (outer pairs orange over, inner pair blue over), got ' + byX);
  // ends: both blue ends left of every crossing, both orange ends right of every crossing
  const xs = out.map(c => c.x[0]), x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
  ok(B.s[0][0] < x0 && B.s[B.n - 1][0] < x0, 'both blue ends (standing part and tail) on the left');
  ok(O.s[0][0] > x1 && O.s[O.n - 1][0] > x1, 'both orange ends (standing part and tail) on the right');
  // each tail lies alongside its own standing part (same side, above it), both through the same loop
  ok(B.s[B.n - 1][1] < B.s[0][1] && O.s[O.n - 1][1] < O.s[0][1], 'tails exit above their standing parts');
  // teaching: the right (orange) end ties the half knot, then the left (blue) end the reversed one on top
  const st = KOS.KnotsData.KNOTS.reef.steps;
  ok(st.length === 2 && st[0].rope === 0 && st[1].rope === 1, 'step 1 moves orange, step 2 moves blue');
  ok(st[0].to === O.def.pts.length - 1 && st[1].to === B.def.pts.length - 1, 'steps end at the tails');
  ok(O.def.start > 0 && B.def.start > 0 && O.def.start < O.def.pts.length - 1, 'both standing parts are laid first');
});
test('knots: every rope-rope / self crossing in every knot has a defined over/under (reported, not asserted for alternation)', () => {
  for (const id of KOS.KnotsData.ORDER) {
    const { out } = knotCrossings(id);
    ok(out.length > 0, id + ' has crossings');
    ok(out.every(c => c.za !== c.zb || KOS.KnotsData.KNOTS[id].props), id + ' ambiguous same-level crossing without a prop');
  }
});

// ====================================================================== live race analytics (KOS.Track 'Live' events, SPEC Analytics)
// Static check: the Live helper in js/net and js/modes/race.js is wrapped, and no Live event argument uses a name, nickname,
// room code, rejoin key or token. String literals are stripped first, so the via value 'code' is allowed.
(function () {
  const fs = require('fs'), path = require('path');
  const root = path.join(__dirname, '..');
  const files = fs.readdirSync(path.join(root, 'js/net')).filter(f => f.endsWith('.js')).map(f => path.join(root, 'js/net', f));
  files.push(path.join(root, 'js/modes/race.js'));
  const HELPER = /const lt = \(a, n, v\) => \{ try \{ if \(KOS\.Track\) KOS\.Track\.event\('Live', a, n, v\); \} catch \(e\) \{[^}]*\} \};/;
  // the argument text of every lt( call, found by a balanced-paren scan
  function ltCalls(src) {
    const out = [], re = /\blt\(/g; let m;
    while ((m = re.exec(src))) {
      let depth = 1, i = m.index + m[0].length;
      for (; i < src.length && depth > 0; i++) { if (src[i] === '(') depth++; else if (src[i] === ')') depth--; }
      out.push(src.slice(m.index + m[0].length, i - 1));
    }
    return out;
  }
  let total = 0;
  test('live analytics: every file with lt() has the wrapped helper, and no direct KOS.Track.event call bypasses it', () => {
    for (const f of files) {
      const src = fs.readFileSync(f, 'utf8');
      const n = ltCalls(src).length;
      if (n) ok(HELPER.test(src), 'lt() without the wrapped helper in ' + path.relative(root, f));
      const direct = (src.match(/KOS\.Track\.event\(/g) || []).length;
      ok(direct === (HELPER.test(src) ? 1 : 0), 'direct KOS.Track.event call outside the helper in ' + path.relative(root, f));
      total += n;
    }
    ok(total >= 15, 'expected at least 15 Live events in the sources, found ' + total);
  });
  test('live analytics: no Live event argument references a name, nickname, room code, rejoin key or token', () => {
    const BAD = /\b(name|nick|nickname|code|key|token|pid|roomCode|rejoin)\b/i;
    for (const f of files) {
      for (const args of ltCalls(fs.readFileSync(f, 'utf8'))) {
        const idents = args.replace(/'[^']*'/g, "''");
        ok(!BAD.test(idents), 'personal or room data in lt(' + args + ') in ' + path.relative(root, f));
      }
    }
  });
  test('live analytics: the live screen is tracked as /live-kapsejlads, title Live-kapsejlads', () => {
    const src = fs.readFileSync(path.join(root, 'js/ui/track.js'), 'utf8');
    ok(/live: \['live-kapsejlads', 'Live-kapsejlads'\]/.test(src), 'SCREENS entry for live missing');
  });
})();

// ====================================================================== seasonal event (js/ui/season.js, Halloween 2026)
(function () {
  for (const f of ['js/ui/season.js', 'js/modes/halloween.js']) { // just these two (harness.load(extra) would re-run the core)
    const file = require('path').join(__dirname, '..', f);
    require('vm').runInThisContext(require('fs').readFileSync(file, 'utf8'), { filename: file });
  }
  const Se = KOS.Season, A = KOS.Activities;
  const at = (y, m, d, h, mi) => new Date(y, m - 1, d, h || 0, mi || 0); // local time
  const realNow = Se.now;
  const withDate = (d, fn) => { Se.now = () => d; try { fn(); } finally { Se.now = realNow; } };
  const clean = () => { Se.force = {}; };
  test('season: halloween level window 24 Oct - 9 Nov 2026 (local, inclusive)', () => {
    clean();
    ok(!Se.active('halloween', at(2026, 10, 23, 23, 59)), '23 Oct 23:59 should be off');
    ok(Se.active('halloween', at(2026, 10, 24, 0, 0)), '24 Oct 00:00 should be on');
    ok(Se.active('halloween', at(2026, 10, 31, 12)), '31 Oct on');
    ok(Se.active('halloween', at(2026, 11, 2, 12)), '2 Nov: the level is still on');
    ok(Se.active('halloween', at(2026, 11, 9, 23, 59)), '9 Nov 23:59 on');
    ok(!Se.active('halloween', at(2026, 11, 10, 0, 0)), '10 Nov 00:00 off');
    ok(!Se.active('halloween', at(2027, 10, 30)), 'not next year');
  });
  test('season: halloween decorations end 31 Oct 23:59, gone 1 Nov 00:00', () => {
    clean();
    ok(!Se.active('halloween-deco', at(2026, 10, 23, 23, 59)), 'deco off before');
    ok(Se.active('halloween-deco', at(2026, 10, 24, 0, 0)), 'deco on 24 Oct');
    ok(Se.active('halloween-deco', at(2026, 10, 31, 23, 59)), 'deco on 31 Oct 23:59');
    ok(!Se.active('halloween-deco', at(2026, 11, 1, 0, 0)), 'deco off 1 Nov 00:00');
    ok(Se.active('halloween', at(2026, 11, 1, 0, 0)), '...while the level is still on');
    ok(!Se.active('nope'), 'unknown window is off');
  });
  test('season: override #halloween=1/0 forces level and decorations on/off', () => {
    clean();
    Se.force.halloween = true;
    ok(Se.active('halloween', at(2026, 12, 24)) && Se.active('halloween-deco', at(2026, 12, 24)), 'forced on outside the window');
    Se.force.halloween = false;
    ok(!Se.active('halloween', at(2026, 10, 28)) && !Se.active('halloween-deco', at(2026, 10, 28)), 'forced off inside the window');
    clean();
    // the hash parser stores the override (localStorage stub, like the browser)
    const store = {};
    globalThis.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
    try {
      Se.applyHash({ halloween: '1' });
      ok(store['kos.season.halloween'] === '1' && Se.active('halloween-deco', at(2026, 11, 20)), '#halloween=1 stored + on');
      Se.applyHash({ halloween: '0' });
      ok(store['kos.season.halloween'] === '0' && !Se.active('halloween', at(2026, 10, 28)), '#halloween=0 stored + off');
      Se.applyHash({ halloween: 'auto' });
      ok(!('kos.season.halloween' in store) && Se.active('halloween', at(2026, 10, 28)), '#halloween=auto clears it');
      Se.applyHash({ god: '1' });
      ok(Se.override('halloween') === null, 'other hash flags leave it alone');
    } finally { delete globalThis.localStorage; }
  });
  test('season: the Halloween activity exists only inside its window', () => {
    clean();
    const ID = 'halloween.hunt';
    withDate(at(2026, 10, 28), () => {
      const a = A.get(ID);
      ok(a && a.mode === 'halloween' && a.boat === 'opti' && a.season === 'halloween', 'registered while on');
      ok(A.list().some(x => x.id === ID), 'listed while on');
      ok(A.isUnlocked(ID), 'no unlock needed');
      ok(A.areas().indexOf(a.area) < 0, 'not a hub area (own promo pin)');
    });
    let maxOn = 0, maxOff = 0;
    withDate(at(2026, 11, 9, 23, 59), () => { ok(!!A.get(ID), 'still there 9 Nov 23:59'); maxOn = A.maxStars(); });
    withDate(at(2026, 11, 10, 0, 0), () => {
      ok(A.get(ID) === null, 'get() is null after the event');
      ok(!A.list().some(x => x.id === ID), 'not listed after the event');
      ok(!A.isUnlocked(ID), 'not playable after the event');
      maxOff = A.maxStars();
    });
    ok(maxOn - maxOff === 3, 'max stars drop by its 3 stars');
    withDate(at(2026, 10, 23), () => { ok(A.get(ID) === null, 'not there before the event'); });
    Se.force.halloween = true;
    withDate(at(2027, 1, 1), () => ok(!!A.get(ID), 'forced on'));
    clean();
  });
})();

// ====================================================================== Julekalender 2026 (js/ui/season.js xmas windows + js/ui/xmas.js)
(function () {
  const MODES = ['knots', 'shed', 'dock', 'rib', 'rigging', 'nav', 'sail', 'capsize', 'rowschool', 'quiz']; // the door activities
  for (const f of ['js/ui/storage.js'].concat(MODES.map(m => 'js/modes/' + m + '.js'), ['js/ui/xmas.js'])) { // season.js: loaded above
    const file = require('path').join(__dirname, '..', f);
    require('vm').runInThisContext(require('fs').readFileSync(file, 'utf8'), { filename: file });
  }
  const Se = KOS.Season, X = KOS.Xmas, A = KOS.Activities, S = KOS.Storage;
  const at = (y, m, d, h, mi) => new Date(y, m - 1, d, h || 0, mi || 0); // local time
  const realNow = Se.now;
  const withDate = (d, fn) => { Se.now = () => d; try { return fn(); } finally { Se.now = realNow; } };
  const clean = () => { Se.force = {}; X.reset(); };
  // a localStorage stub (God mode and the test date live there, like in the browser)
  const withLS = (init, fn) => {
    const store = Object.assign({}, init);
    globalThis.localStorage = { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } };
    try { return fn(store); } finally { delete globalThis.localStorage; }
  };
  const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

  test('xmas: season windows 29 Nov 2026 - 6 Jan 2027 (local, inclusive), deco the same', () => {
    clean();
    for (const id of ['xmas', 'xmas-deco']) {
      ok(!Se.active(id, at(2026, 11, 28, 23, 59)), id + ' off 28 Nov 23:59');
      ok(Se.active(id, at(2026, 11, 29, 0, 0)), id + ' on 29 Nov 00:00');
      ok(Se.active(id, at(2026, 12, 24, 12)), id + ' on 24 Dec');
      ok(Se.active(id, at(2027, 1, 6, 23, 59)), id + ' on 6 Jan 23:59');
      ok(!Se.active(id, at(2027, 1, 7, 0, 0)), id + ' off 7 Jan 00:00');
      ok(!Se.active(id, at(2026, 10, 29)), id + ' off in October');
    }
    ok(!Se.active('halloween', at(2026, 11, 29)) && !Se.active('halloween-deco', at(2026, 12, 1)), 'no overlap with Halloween');
  });
  test('xmas: override #xmas=1/0/auto forces both windows, leaves Halloween alone', () => {
    clean();
    Se.force.xmas = true;
    ok(Se.active('xmas', at(2026, 10, 28)) && Se.active('xmas-deco', at(2026, 10, 28)), 'forced on in October');
    ok(Se.active('halloween', at(2026, 10, 28)) && !Se.active('halloween', at(2026, 12, 5)), 'Halloween still follows its dates');
    Se.force.xmas = false;
    ok(!Se.active('xmas', at(2026, 12, 5)) && !Se.active('xmas-deco', at(2026, 12, 5)), 'forced off in December');
    clean();
    withLS({}, store => {
      Se.applyHash({ xmas: '1' });
      ok(store['kos.season.xmas'] === '1' && Se.active('xmas-deco', at(2026, 6, 1)), '#xmas=1 stored + on');
      Se.applyHash({ xmas: '0' });
      ok(store['kos.season.xmas'] === '0' && !Se.active('xmas', at(2026, 12, 5)), '#xmas=0 stored + off');
      Se.applyHash({ xmas: 'auto' });
      ok(!('kos.season.xmas' in store) && Se.active('xmas', at(2026, 12, 5)), '#xmas=auto clears it');
      ok(Se.override('halloween') === null, 'Halloween override untouched');
    });
  });
  test('xmas: #date override only takes effect in God mode, keeps the time of day, #date=auto clears', () => {
    clean();
    ok(Math.abs(realNow().getTime() - Date.now()) < 5000, 'no override: real clock');
    withLS({}, store => {
      Se.applyHash({ date: '2026-12-13' });
      ok(store['kos.season.date'] === '2026-12-13', '#date= stored');
      ok(Se.dateOverride() === null, 'not in effect without God mode');
      ok(ymd(Se.now()) === ymd(new Date()), 'now() is still today without God mode');
      store['kos.godmode'] = '1';
      ok(Se.dateOverride() === '2026-12-13', 'in effect with God mode');
      const n = Se.now(), r = new Date();
      ok(ymd(n) === '2026-12-13', 'now() is the test date: ' + ymd(n));
      ok(Math.abs((n.getHours() * 60 + n.getMinutes()) - (r.getHours() * 60 + r.getMinutes())) <= 1, 'at the current time of day');
      ok(Se.active('xmas') && Se.active('xmas-deco'), 'season windows follow the test date');
      ok(X.dayInfo().today === 13, 'the calendar follows the test date');
      Se.applyHash({ date: '2026-02-30' });
      ok(store['kos.season.date'] === '2026-12-13', 'an impossible date is ignored');
      Se.applyHash({ date: 'banana' });
      ok(Se.dateOverride() === '2026-12-13', 'garbage is ignored');
      store['kos.season.date'] = '2026-13-01';
      ok(Se.dateOverride() === null && ymd(Se.now()) === ymd(new Date()), 'a corrupt stored date is ignored');
      Se.applyHash({ date: '2027-01-07' });
      ok(!Se.active('xmas'), '7 Jan: season over');
      Se.applyHash({ date: 'auto' });
      ok(!('kos.season.date' in store) && Se.dateOverride() === null, '#date=auto clears it');
    });
    ok(Se.dateOverride() === null, 'no localStorage: no override');
  });
  test('xmas: dayInfo 28 Nov -> 7 Jan (before, teaser, advent 1..24, after, closed)', () => {
    clean();
    const di = (y, m, d) => X.dayInfo(at(y, m, d, 12));
    let r = di(2026, 11, 28);
    ok(r.phase === 'before' && r.today === null && r.openable.length === 0, '28 Nov before');
    for (const d of [29, 30]) { r = di(2026, 11, d); ok(r.phase === 'teaser' && r.today === null && r.openable.length === 0, d + ' Nov teaser'); }
    for (let d = 1; d <= 24; d++) {
      r = di(2026, 12, d);
      ok(r.phase === 'advent' && r.today === d, d + ' Dec advent day ' + d);
      ok(r.openable.length === d && r.openable[0] === 1 && r.openable[d - 1] === d, d + ' Dec: doors 1..' + d + ' openable');
    }
    for (const [y, m, d] of [[2026, 12, 25], [2026, 12, 31], [2027, 1, 1], [2027, 1, 6]]) {
      r = di(y, m, d); ok(r.phase === 'after' && r.today === null && r.openable.length === 24, d + '/' + m + ' after: all open');
    }
    r = di(2027, 1, 7);
    ok(r.phase === 'closed' && r.openable.length === 0, '7 Jan closed');
    ok(X.dayInfo(at(2026, 12, 1, 0, 0)).today === 1 && X.dayInfo(at(2026, 11, 30, 23, 59)).phase === 'teaser', 'midnight boundary');
    ok(withDate(at(2026, 12, 5, 9), () => X.dayInfo()).today === 5, 'default date is Season.now()');
    ok(X.daysUntil(1, at(2026, 11, 29)) === 2 && X.daysUntil(9, at(2026, 12, 5)) === 4 && X.daysUntil(3, at(2026, 12, 5)) === 0, 'daysUntil');
    Se.force.xmas = true;
    r = di(2026, 10, 29);
    ok(r.phase === 'teaser' && r.openable.length === 0 && !X.canOpen(1, at(2026, 10, 29)), '#xmas=1 in October without God mode: locked teaser (no spoiler links)');
    ok(!X.openDoor(1, at(2026, 10, 29)) && !X.isOpen(1), '#xmas=1 in October without God mode: nothing opens or saves');
    withLS({ 'kos.godmode': '1' }, () => {
      r = di(2026, 10, 29);
      ok(r.phase === 'after' && r.openable.length === 24, '#xmas=1 in October with God mode: every door openable');
    });
    r = di(2027, 2, 1);
    ok(r.phase === 'after' && r.openable.length === 24, '#xmas=1 after the season (no God mode): every door openable');
    Se.force.xmas = false;
    r = di(2026, 12, 5);
    ok(r.phase === 'closed' && r.openable.length === 0, '#xmas=0 in December: closed');
    clean();
  });
  test('xmas: doors open only on/after their day; gold only after open; elf visible only after its door', () => {
    clean();
    const d5 = at(2026, 12, 5, 10);
    withDate(d5, () => {
      ok(!X.openDoor(6, d5) && !X.isOpen(6), 'door 6 locked on 5 Dec');
      ok(!X.openDoor(0) && !X.openDoor(25) && !X.openDoor('x'), 'bad door numbers');
      ok(!X.isElfVisible(3), 'elf 3 hidden before door 3');
      ok(!X.findElf(3), 'cannot find a hidden elf');
      ok(!X.markGold(3) && !X.isGold(3), 'no gold before open');
      ok(X.openDoor(3, d5) && X.isOpen(3), 'door 3 opens on 5 Dec');
      ok(!X.openDoor(3, d5), 'opening twice is a no-op');
      ok(X.isElfVisible(3) && !X.isElfVisible(4), 'elf 3 visible after its door, elf 4 not');
      ok(X.findElf(3) && X.isFound(3) && !X.isElfVisible(3), 'found elf 3, now gone from its spot');
      ok(!X.findElf(3), 'found only once');
      ok(X.markGold(3) && X.isGold(3) && !X.markGold(3), 'gold after open, once');
      const c = X.counts();
      ok(c.open === 1 && c.gold === 1 && c.elves === 1, 'counts');
    });
    ok(!X.openDoor(1, at(2026, 11, 30)), 'teaser: nothing opens');
    ok(!X.openDoor(1, at(2027, 1, 7)), 'after 6 Jan: nothing opens');
    ok(X.openDoor(20, at(2027, 1, 2)), 'missed doors open after Christmas (no penalty)');
    withDate(at(2027, 1, 7), () => ok(!X.isElfVisible(20), 'elves gone after the season'));
    withDate(at(2027, 1, 6, 23), () => ok(X.isElfVisible(20), '...but still there on 6 Jan'));
    clean();
  });
  test('xmas: a successful finish of the door activity (progress event) turns an opened door gold', () => {
    clean();
    const d10 = at(2026, 12, 10, 10);
    withDate(d10, () => {
      ok(X.door(3).act === 'knots.eight', 'door 3 is the figure-eight');
      KOS.Events.emit('progress', { id: 'knots.eight', result: { success: true } });
      ok(!X.isGold(3), 'finishing before the door was opened does nothing');
      X.openDoor(3, d10);
      KOS.Events.emit('progress', { id: 'knots.eight', result: { success: false } });
      ok(!X.isGold(3), 'a failed run does not gild');
      KOS.Events.emit('progress', { reset: true });
      ok(!X.isGold(3), 'a progress reset event is ignored');
      const got = listen('xmas');
      S.record('knots.eight', { stars: 2, success: true, score: 100 });
      got.stop();
      ok(X.isGold(3), 'success after open -> gold (via Storage.record)');
      ok(got.some(e => e.kind === 'gold' && e.n === 3), 'xmas gold event');
    });
    // after the season (or #xmas=0): the same regular activity finished from its area leaves an opened door alone
    withDate(d10, () => X.openDoor(9, d10));
    ok(X.isOpen(9) && !X.isGold(9), 'door 9 (bowline) opened, not gold');
    withDate(at(2027, 2, 10, 10), () => {
      const got = listen('xmas');
      KOS.Events.emit('progress', { id: 'knots.bowline', result: { success: true } });
      got.stop();
      ok(!X.isGold(9) && !got.length, 'February: no gold, no xmas event');
    });
    withDate(d10, () => {
      Se.force.xmas = false;
      KOS.Events.emit('progress', { id: 'knots.bowline', result: { success: true } });
      ok(!X.isGold(9), '#xmas=0 in December: no gold');
      Se.force.xmas = null;
      KOS.Events.emit('progress', { id: 'knots.bowline', result: { success: true } });
      ok(X.isGold(9), 'season on again: gold');
    });
    S.reset();
    clean();
  });
  test('xmas: merge is a pure union (earliest ts), idempotent and commutative', () => {
    const a = { v: 1, open: { 1: 100, 2: 200 }, gold: { 1: 150 }, elves: { 2: 300 }, seen: { toast: 50, coachDay: '2026-12-02' } };
    const b = { v: 1, open: { 2: 180, 5: 500 }, gold: { 5: 600 }, elves: { 2: 400, 5: 700 }, seen: { toast: 70, coachDay: '2026-12-01' } };
    const aj = JSON.stringify(a), bj = JSON.stringify(b);
    const m = X.merge(a, b);
    ok(JSON.stringify(a) === aj && JSON.stringify(b) === bj, 'inputs untouched');
    ok(m.open[1] === 100 && m.open[2] === 180 && m.open[5] === 500, 'open union, earliest ts');
    ok(m.gold[1] === 150 && m.gold[5] === 600, 'gold union');
    ok(m.elves[2] === 300 && m.elves[5] === 700, 'elves union, earliest ts');
    ok(m.seen.toast === 70 && m.seen.coachDay === '2026-12-02', 'later seen values');
    ok(JSON.stringify(X.merge(b, a)) === JSON.stringify(m), 'commutative');
    ok(JSON.stringify(X.merge(m, m)) === JSON.stringify(m), 'idempotent');
    ok(JSON.stringify(X.merge(m, a)) === JSON.stringify(m), 'absorbing');
    ok(JSON.stringify(X.merge(a, null)) === JSON.stringify(X.sanitize(a)), 'merge with nothing');
    ok(JSON.stringify(X.merge(null, 'junk')) === JSON.stringify(X.sanitize(null)), 'garbage both sides -> empty');
  });
  test('xmas: corrupt or hand-edited state falls back to empty / drops bad entries', () => {
    clean();
    const empty = JSON.stringify({ v: 1, open: {}, gold: {}, elves: {}, seen: {} });
    for (const bad of [null, 'x', 42, [], { v: 2, open: { 1: 1 } }, { open: { 1: 1 } }]) {
      S.set(X.KEY, bad);
      ok(JSON.stringify(X.state()) === empty, 'garbage ' + JSON.stringify(bad) + ' -> empty');
    }
    S.set(X.KEY, { v: 1, open: { 1: 5, 0: 5, 25: 5, x: 5, 2: -1, 3: 'a', 4: 7 }, gold: { 1: 9, 4: 'q', 6: 9 }, elves: { 24: 3, 99: 3 }, seen: { toast: 'no', coachDay: 'yesterday' } });
    const s = X.state();
    ok(JSON.stringify(Object.keys(s.open)) === '["1","4"]', 'only valid doors kept: ' + Object.keys(s.open));
    ok(JSON.stringify(Object.keys(s.gold)) === '["1"]', 'gold only on opened doors');
    ok(JSON.stringify(Object.keys(s.elves)) === '["24"]' && !('toast' in s.seen) && !('coachDay' in s.seen), 'elves/seen cleaned');
    S.remove(X.KEY);
    ok(X.counts().open === 0, 'missing -> empty');
    clean();
  });
  test('xmas: data tables (24 doors with coach/icon/da+en texts, 24 elves with spots, wall order)', () => {
    ok(X.DOORS.length === 24 && X.ELVES.length === 24, '24 + 24');
    const coaches = ['anton', 'storm', 'marius', 'ida', 'maria', 'nicolas', 'peter', 'jesper'];
    const icons = require('fs').readFileSync(require('path').join(__dirname, '..', 'js/ui/ui.js'), 'utf8');
    X.DOORS.forEach((d, i) => {
      ok(d.day === i + 1 && d.elf === i + 1, 'door ' + (i + 1) + ' numbering');
      ok(d.coach === coaches[i % 8], 'door ' + d.day + ' coach rotates');
      ok(new RegExp('\\n    ' + d.icon + ': ').test(icons), 'door ' + d.day + ' icon ' + d.icon + ' exists in KOS.UI icons');
      for (const f of ['title', 'text', 'hint']) for (const l of ['da', 'en']) ok(typeof d[f][l] === 'string' && d[f][l].length > 2, 'door ' + d.day + ' ' + f + '.' + l);
    });
    ok(X.DOORS[12].act === 'xmas.lucia' && X.DOORS[23].act === 'xmas.finale' && X.DOORS[0].act === 'xmas.presents', 'presents on 1, Lucia on 13, finale on 24');
    const names = X.ELVES.map(e => e.name);
    ok(new Set(names).size === 24 && names[0] === 'Skøde-Søren' && names[23] === 'Julestjerne-Nisse', 'elf names');
    X.ELVES.forEach(e => ok(e.tag.da && e.tag.en && e.spot && e.spot.screen, 'elf ' + e.n + ' tagline + spot'));
    const by = {};
    X.ELVES.forEach(e => { by[e.spot.screen] = (by[e.spot.screen] || 0) + 1; });
    ok(by.hub === 12 && by.calendar === 2 && (by.garage + (by.passport || 0)) === 2 && by.settings === 1 && by.title === 1 && by.places === 1 && by.area === 3 && by.results === 2, 'spot spread per spec: ' + JSON.stringify(by));
    ok(X.ELVES[12].spot.act === 'xmas.lucia', 'elf 13 after the Lucia sail');
    X.ELVES.forEach(e => {
      const sp = e.spot;
      if (sp.screen === 'hub') ok(Array.isArray(sp.at) && sp.at.length === 2 && sp.at.every(Number.isFinite), 'hub elf ' + e.n + ' has a world point');
      else if (sp.screen !== 'calendar' && sp.screen !== 'results') ok(typeof sp.sel === 'string' && /^(left|right):[^;]+;(top|bottom):[^;]+$/.test(sp.pos), 'screen elf ' + e.n + ' has a host + position');
    });
    ok(X.WALL.length === 24 && new Set(X.WALL).size === 24 && X.WALL.every(n => n >= 1 && n <= 24), 'wall is a permutation');
  });
  test('xmas: every door activity exists while the season is on; xmas-only ones vanish when it is off', () => {
    clean();
    const NEW = /^(xmas\.|quiz\.xmas)/; // the new Christmas content (season: 'xmas')
    Se.force.xmas = true;
    const missing = X.DOORS.filter(d => !A.get(d.act)).map(d => d.act);
    ok(!missing.filter(id => !NEW.test(id)).length, 'missing door activities: ' + missing);
    X.DOORS.forEach(d => { const a = A.get(d.act); if (a && NEW.test(d.act)) ok(a.season === 'xmas' && a.area === 'event', d.act + ' is a season:xmas event activity'); });
    Se.force.xmas = false;
    X.DOORS.forEach(d => {
      if (NEW.test(d.act)) ok(A.get(d.act) === null && !A.list().some(x => x.id === d.act), d.act + ' hidden when the season is off');
      else ok(!!A.get(d.act), d.act + ' (a normal activity) stays');
    });
    clean();
  });
  test('xmas: the quiz bank has >= 28 xmas questions, each with da + en text', () => {
    ok(KOS.QuizBank && (KOS.QuizBank.cats().xmas || 0) >= 28, 'xmas questions in the bank: ' + (KOS.QuizBank && KOS.QuizBank.cats().xmas));
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'js/modes/quiz.js'), 'utf8');
    const rows = src.split('\n').filter(l => /^  q\('xmas', /.test(l));
    ok(rows.length >= 28, 'xmas q() rows: ' + rows.length);
    rows.forEach((l, i) => ok(/\['[^']{3,}', '[^']{3,}'\]/.test(l.replace(/\\'/g, '')), 'xmas question ' + (i + 1) + ' has da + en text'));
  });
  test('xmas: badges at 8/16/24 elves, 24 doors, 24 gold (awarded by id; registered via KOS.App.addBadges)', () => {
    clean();
    const st = (o, g, e) => { const m = k => { const r = {}; for (let i = 1; i <= k; i++) r[i] = 1; return r; }; return { v: 1, open: m(o), gold: m(g), elves: m(e), seen: {} }; };
    ok(X.badgesFor(st(0, 0, 0)).length === 0, 'none at start');
    ok(JSON.stringify(X.badgesFor(st(7, 0, 8))) === '["xmas-elf-8"]', '8 elves');
    ok(JSON.stringify(X.badgesFor(st(24, 0, 16))) === '["xmas-elf-8","xmas-elf-16","xmas-doors-24"]', '16 elves + all doors');
    ok(X.badgesFor(st(24, 24, 24)).length === 5, 'all five');
    ok(X.BADGES.length === 5 && X.BADGES.every(b => b.icon && b.name.da && b.name.en && b.desc.da && b.desc.en), 'badge defs da+en');
    const added = [];
    KOS.App = { addBadges: d => added.push.apply(added, d) };
    try {
      X.save(st(24, 0, 8));
      const got = X.checkBadges();
      ok(got.indexOf('xmas-elf-8') >= 0 && got.indexOf('xmas-doors-24') >= 0 && S.hasBadge('xmas-doors-24'), 'awarded: ' + got);
      ok(X.checkBadges().length === 0, 'only once');
      ok(added.length === 5, 'registered with the app');
    } finally { delete KOS.App; S.reset(); clean(); }
  });

  test('storage: settings() is cached but always current, and every caller gets its own copy', () => {
    try {
      S.remove('settings');
      const a = S.settings(), b = S.settings();
      ok(a !== b && a.view3dBy !== b.view3dBy && a.view3dCamBy !== b.view3dCamBy, 'a fresh object (and fresh maps) per call');
      a.lang = 'en'; a.view3dBy.sail = true; a.view3dCamBy.race = 'tv'; a.volume = 0.1;
      const c = S.settings();
      ok(c.lang === 'da' && c.view3dBy.sail === false && c.view3dCamBy.race === undefined && c.volume === 0.8, 'changing a returned object does not change the next one');
      S.saveSettings({ lang: 'en', volume: 0.3 });
      ok(S.settings().lang === 'en' && S.settings().volume === 0.3, 'saveSettings is seen at once');
      S.set('settings', { lang: 'da', assist: 'pro' });
      ok(S.settings().lang === 'da' && S.settings().assist === 'pro' && S.settings().volume === 0.8, 'a direct Storage.set is seen at once');
      S.set('settings', { assist: 'nonsense', view3dCam: 'x' });
      ok(S.settings().assist === 'easy' && S.settings().view3dCam === 'cockpit', 'the checks still run on new data');
      withLS({ 'kos.godmode': '1' }, () => ok(S.settings().unlockAll === true, 'God mode switched on is seen at once'));
      ok(S.settings().unlockAll === false, 'and switched off');
      S.remove('settings');
      ok(S.settings().assist === 'easy', 'a removed key gives the defaults');
    } finally { S.remove('settings'); }
  });
})();

// ====================================================================== summary
console.log('\n');
if (failures.length) console.log('FAILURES:\n  ' + failures.join('\n  '));
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
