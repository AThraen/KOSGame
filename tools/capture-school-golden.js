// KØS SEJL - tools/capture-school-golden.js
// Captures the "before" truth of js/modes/school.js (modes spec section 8, step M5): for every lesson and every step, the first zone() and turn() of the step
// with the boat at fixed headings, and what the 2D drawZone / drawTurn made of them (sector headings, centre heading, inside test, point-of-sail label, turn arc).
// Output (deterministic, committed): tools/fixtures/school-zone-golden.json
// Headless Chrome over tools/serve.js; js/ is not touched. Usage: node tools/capture-school-golden.js [--out=file] [--sea=0]
// The same capture runs in tools/test-view3d-modes.js against the refactored school.js (require('./capture-school-golden').capture): the result must equal the fixture
// byte for byte, which pins the whole 2D overlay (hash) and drawZone / drawTurn (drawn); `info` (zoneInfo / turnInfo of the instance, present only once they exist)
// must equal `drawn` within 1e-9. `info` is never written to the fixture.
//
// How it observes what school.js keeps private (school.js is NOT modified):
//   * the instance exposes `lesson` (L.steps with zone() / turn() / enter() / exit()) and `state` (S); each step is entered in order (enter() only), then the step's
//     zone() and turn() are read at six fixed (heading, twa) poses of the boat. The overlay drawWorld (scene.overlays[0]) is called with a recording 2D context.
//   * S.step is swapped for a stand-in that carries only zone() and turn(), so the recording holds only drawZone then drawTurn (an arc each): sector = arc(a1, a2) with
//     h = a + pi/2, the centre arrow gives hm, the gradient colour gives `inside`, fillText gives the label; turn = arc(a0, a0 + sweep).
//   * `hash` is a sha1 of the recording of the real drawWorld (the real step, target ring, dummy and all) at that pose: it pins the whole 2D overlay.
//   * Math.random is a seeded stream (nothing in school.js uses it for the lesson geometry, the stream only guards).
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./serve');

const ROOT = path.resolve(__dirname, '..');
const SEA0 = process.argv.slice(2).includes('--sea=0') ? '#sea=0' : ''; // --sea=0: the page URL gets #sea=0 (KOS.Sea off, the pre-sea baseline)
const outArg = process.argv.slice(2).find(a => a.startsWith('--out='));
const OUT = outArg ? path.resolve(outArg.slice(6)) : path.join(ROOT, 'tools', 'fixtures', 'school-zone-golden.json');

const LESSONS = ['steer', 'beam', 'beat', 'tack', 'downwind', 'gybe', 'irons', 'trim', 'hike', 'mob', 'eight', 'triangle', 'feva', 'skiff', 'keel'];
const POSES = [[0, 1.4], [0.9, -1.4], [1.6, 0.5], [2.5, -2.0], [3.5, 2.8], [5.0, -0.6]]; // [boat.heading, boat.twa] radians

/** Runs the capture in a fresh context of `browser` against baseUrl; returns { cases, errs }. */
async function capture(browser, baseUrl) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    await ctx.addInitScript(() => { let s = 12345; Math.random = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    await page.goto(baseUrl + SEA0);
    await page.waitForFunction(() => window.KOS && KOS.App && KOS.Perf, null, { timeout: 20000 });
    const out = await page.evaluate(async ({ LESSONS, POSES }) => {
      const sha = async s => { const b = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); };
      // a recording 2D context: every call and every property write goes into `log` as text
      const recorder = () => {
        const log = [], raw = [];
        const fmt = v => (typeof v === 'number' ? String(v) : typeof v === 'string' ? JSON.stringify(v) : typeof v === 'boolean' ? String(v) : Array.isArray(v) ? '[' + v.map(fmt).join(',') + ']' : v && v.__grad ? 'G' : String(v));
        const grad = () => new Proxy({ __grad: true }, { get(t, k) { if (k === '__grad') return true; return (...a) => { log.push('g.' + String(k) + '(' + a.map(fmt).join(',') + ')'); raw.push(['g.' + String(k), a]); }; } });
        const ctx2 = new Proxy({}, {
          get(t, k) {
            if (k === 'canvas') return { width: 800, height: 600 };
            if (k === 'createRadialGradient' || k === 'createLinearGradient') return (...a) => { log.push(String(k) + '(' + a.map(fmt).join(',') + ')'); raw.push([String(k), a]); return grad(); };
            if (k === 'measureText') return () => ({ width: 10 });
            if (k in t) return t[k];
            return (...a) => { log.push(String(k) + '(' + a.map(fmt).join(',') + ')'); raw.push([String(k), a]); };
          },
          set(t, k, v) { t[k] = v; log.push('.' + String(k) + '=' + fmt(v)); raw.push(['=' + String(k), [v]]); return true; },
        });
        return { ctx: ctx2, log, raw };
      };
      const cases = [];
      for (const lesson of LESSONS) {
        for (const assist of ['easy', 'normal']) {
          KOS.Storage.saveProfile({ name: 'P', sailNo: '1' });
          KOS.Storage.saveSettings({ sound: false, unlockAll: true, assist });
          KOS.App.play('school.' + lesson, { force: true });
          const inst = KOS.App.run.inst;
          const S = inst.state, L = inst.lesson, boat = inst.boat, sc = inst.scene;
          S.phase = 'go'; S.wait = 0;
          const draw = sc.overlays[0];
          const view = Object.create(sc); view.mpp = 0.1; view.t = 1.25;
          for (let i = 0; i < L.steps.length; i++) {
            const s = L.steps[i];
            if (S.step && S.step.exit && S.step !== s) S.step.exit();
            S.idx = i; S.step = s; s.p = 0; s.trk = 0; s.trkT = 0; s.v = 0;
            if (s.enter) s.enter();
            for (const [heading, twa] of POSES) {
              boat.heading = heading; boat.twa = twa;
              const z = s.zone ? s.zone() : null, tr = s.turn ? s.turn() : null;
              const c = { lesson, assist, step: i, stepId: s.id, boat: { heading, twa }, zone: z ? { lo: z.lo, hi: z.hi, side: z.side } : null, turn: tr ? { to: tr.to, dir: tr.dir } : null, drawn: { zone: null, turn: null } };
              // only the ghosts: a stand-in step that carries zone() and turn(), no dummy
              const saveStep = S.step, saveDummy = S.dummy;
              S.step = { zone: s.zone ? () => s.zone() : undefined, turn: s.turn ? () => s.turn() : undefined }; S.dummy = null;
              const rg = recorder(); draw(rg.ctx, view);
              S.step = saveStep; S.dummy = saveDummy;
              const arcs = rg.raw.filter(r => r[0] === 'arc').map(r => r[1]);
              let k = 0;
              if (z) {
                const a1 = arcs[0][3], a2 = arcs[0][4];
                const mv = rg.raw.filter(r => r[0] === 'moveTo' && (r[1][0] !== 0 || r[1][1] !== 0))[0][1];
                const col = rg.raw.filter(r => r[0] === 'g.addColorStop')[1][1][1];
                const lab = rg.raw.filter(r => r[0] === 'fillText')[0][1][0];
                c.drawn.zone = { h1: a1 + Math.PI / 2, h2: a2 + Math.PI / 2, hm: Math.atan2(mv[0], -mv[1]), inside: col.indexOf('62,224,143') >= 0, label: lab };
                k = 2;
              }
              if (tr && arcs[k]) c.drawn.turn = { a0: arcs[k][3], sweep: arcs[k][4] - arcs[k][3] };
              // the whole real overlay
              const rr = recorder(); draw(rr.ctx, view);
              c.hash = await sha(rr.log.join('\n'));
              if (typeof inst.zoneInfo === 'function') c.info = { zone: z ? inst.zoneInfo(z) : null, turn: tr ? inst.turnInfo(tr) : null };
              cases.push(c);
            }
          }
        }
      }
      return cases;
    }, { LESSONS, POSES });
    return { cases: out, errs };
  } finally {
    await ctx.close();
  }
}

module.exports = { capture, LESSONS, POSES };

if (require.main === module) (async () => {
  const srv = await serve({ port: 0 });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const r = await capture(browser, srv.url), errs = r.errs, out = r.cases.map(c => { const d = Object.assign({}, c); delete d.info; return d; });
    if (errs.length) { console.error('page errors:\n' + errs.slice(0, 5).join('\n')); process.exit(1); }
    const withZone = out.filter(c => c.zone).length, withTurn = out.filter(c => c.turn).length;
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify({ poses: POSES, cases: out }) + '\n');
    console.log('wrote ' + path.relative(ROOT, OUT) + ': ' + out.length + ' cases, ' + withZone + ' with a zone, ' + withTurn + ' with a turn, ' + out.filter(c => c.drawn.zone).length + ' zones drawn, ' + out.filter(c => c.drawn.turn).length + ' turns drawn');
  } finally {
    await browser.close();
    await srv.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
