// KØS SEJL - tools/capture-soslag-golden.js
// Captures the "before" truth of the stream end in js/modes/soslag.js (modes spec section 8, step M10): endPoint(j, tgt), the closure-local function that flies the oldest parcel of a
// stream on for one launch interval (or less, to the water or the crew) and leaves the end point in the scratch jet SJ. A seeded duel (activity soslag.duel1, seed 11, the test autopilot
// shooting) runs 20 s of duel time; every 0.5 s, for each boat and each run of the stream (SL.streamJets / streamRunEnd, as drawStreams does), the oldest jet is fed to endPoint and the case
// records the input jet, the target boat (x, y, heading), the wind samples endPoint read (in call order: a stub wind replays them in node) and the outputs (t and the whole scratch jet).
// Output (deterministic, committed): tools/fixtures/soslag-streamend-golden.json
// Headless Chrome over tools/serve.js. This capture needs the temporary debug.endPoint hook of the fixture-only commit; after the extraction the hook calls KOS.Soslag.streamEnd.
// (The default map, not ?world=true: on the true map the autopilot duel drifts 340 m apart and nobody shoots in 20 s.)
// Usage: node tools/capture-soslag-golden.js [--out=file] [--sea=0]
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./serve');

const ROOT = path.resolve(__dirname, '..');
const SEA0 = process.argv.slice(2).includes('--sea=0') ? '#sea=0' : ''; // --sea=0: the page URL gets #sea=0 (KOS.Sea off, the pre-sea baseline)
const outArg = process.argv.slice(2).find(a => a.startsWith('--out='));
const OUT = outArg ? path.resolve(outArg.slice(6)) : path.join(ROOT, 'tools', 'fixtures', 'soslag-streamend-golden.json');

/** Runs the capture in a fresh context of `browser` against baseUrl; returns { cases, errs, steps }. */
async function capture(browser, baseUrl) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    await ctx.addInitScript(() => { let s = 11111; Math.random = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    await page.goto(baseUrl + SEA0);
    await page.waitForFunction(() => window.KOS && KOS.App && KOS.Perf, null, { timeout: 20000 });
    const out = await page.evaluate(() => {
      KOS.Storage.saveProfile({ name: 'P', sailNo: '1' });
      KOS.Storage.set('boat', 'hboat');
      KOS.Storage.saveSettings({ sound: false, unlockAll: true, assist: 'normal' });
      const act = KOS.Activities.get('soslag.duel1'); act.params.seed = 11;
      KOS.App.play('soslag.duel1', { force: true });
      cancelAnimationFrame(KOS.App.run.raf);
      const inst = KOS.App.run.inst, S = inst.state, SL = KOS.Soslag;
      KOS.App.run.host.finish = () => {};
      inst.setAutopilot(true);
      inst.skipIntro();
      const [me, opp] = inst.boats, buf = [[], []], cases = [];
      const cp = j => ({ x: j.x, y: j.y, z: j.z, vx: j.vx, vy: j.vy, vz: j.vz, age: j.age });
      let steps = 0;
      while (!(S.phase === 'duel' && S.clock >= 20) && steps < 60 * 60) {
        inst.update(KOS.DT); steps++;
        if (S.phase !== 'duel' || steps % 30) continue;
        for (let bi = 0; bi < 2; bi++) {
          const b = bi ? opp : me, tgt = bi ? me : opp, n = SL.streamJets(S.pool, b, buf[bi]);
          for (let i0 = 0; i0 < n;) {
            const i1 = SL.streamRunEnd(buf[bi], n, i0), old = buf[bi][i1 - 1];
            const input = cp(old), tg = { x: tgt.x, y: tgt.y, heading: tgt.heading };
            const r = inst.debug.endPoint(old, tgt);
            cases.push({ step: steps, boat: bi, j: input, tgt: tg, wind: r.wind, t: r.t, end: { x: r.x, y: r.y, z: r.z, vx: r.vx, vy: r.vy, vz: r.vz, px: r.px, py: r.py, pz: r.pz, age: r.age }, after: cp(old) });
            i0 = i1;
          }
        }
      }
      return { cases, steps, clock: S.clock, hits: S.hits, oppHits: S.oppHits, fired: S.fired };
    });
    return { cases: out.cases, errs, steps: out.steps, info: out };
  } finally {
    await ctx.close();
  }
}

module.exports = { capture };

if (require.main === module) (async () => {
  const srv = await serve({ port: 0 });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const r = await capture(browser, srv.url);
    if (r.errs.length) { console.error('page errors:\n' + r.errs.slice(0, 5).join('\n')); process.exit(1); }
    if (r.cases.length < 10) { console.error(JSON.stringify(Object.assign({}, r.info, { cases: 0 }))); console.error('too few stream cases (need 10): ' + r.cases.length); process.exit(1); }
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify({ seed: 11, every: 30, cases: r.cases }) + '\n');
    const ends = r.cases.filter(c => c.end.z === 0).length;
    console.log('wrote ' + path.relative(ROOT, OUT) + ': ' + r.cases.length + ' cases (' + ends + ' end on the water), steps ' + r.steps + ', fired ' + r.info.fired + ', hits ' + r.info.hits + '/' + r.info.oppHits);
  } finally {
    await browser.close();
    await srv.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
