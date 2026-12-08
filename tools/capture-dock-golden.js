// KØS SEJL - tools/capture-dock-golden.js
// Captures the "before" truth of js/modes/dock.js (modes spec section 8, step M6): for every dock activity (11), every stage and every assist level, the target zone
// numbers the 2D drawTarget draws AT THE START OF THE STAGE (the berth tolerance box, the angle wedge, the chevrons, the buoy rings and arrow), and a hash of the whole
// 2D under-overlay (drawUnder: ropes, fenders, poles, cleats, target, buoy, gate, coach, ghost path) so the 2D look is pinned byte for byte.
// Output (deterministic, committed): tools/fixtures/dock-target-golden.json
// Headless Chrome over tools/serve.js; js/ is not touched. Usage: node tools/capture-dock-golden.js [--out=file] [--sea=0]
// The same capture runs in tools/test-view3d-modes.js against the refactored dock.js (require('./capture-dock-golden').capture): the result must equal the fixture byte for
// byte; `info` (inst.debug.stageTargets() of the instance, present only once it exists) must equal `drawn` within 1e-9. `info` is never written to the fixture.
//
// How it observes what dock.js keeps private (dock.js is NOT modified):
//   * the instance exposes `stages` (the resolved geometry) and `state` (S, S.si = stage index, S.phase); the perfect-helm autopilot (setAutopilot) plays the stages one after the
//     other with update(KOS.DT); the moment S.si changes (setupStage ran) or at the start of stage 0, the overlay drawUnder (scene.overlays[0]) is called with a recording 2D context.
//   * the target block is found in the recording: non-buoy stages = the translate(target.x, target.y) + rotate(heading) pair up to its restore (tolerance box from the first
//     rounded-rect path, the angle wedge from the arc of radius L*0.7, chevrons from the moveTo/lineTo pairs); buoy stages = the two arcs round the buoy and the dashed arrow.
//   * Math.random is a seeded stream; the page time is the fixed sim time (the overlay gets view.t = 1.25, mpp = 0.1).
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./serve');

const ROOT = path.resolve(__dirname, '..');
const SEA0 = process.argv.slice(2).includes('--sea=0') ? '#sea=0' : ''; // --sea=0: the page URL gets #sea=0 (KOS.Sea off, the pre-sea baseline)
const outArg = process.argv.slice(2).find(a => a.startsWith('--out='));
const OUT = outArg ? path.resolve(outArg.slice(6)) : path.join(ROOT, 'tools', 'fixtures', 'dock-target-golden.json');

const ACTS = ['dock.opti.jetty', 'dock.opti.leave', 'dock.opti.buoy', 'dock.zest.jetty', 'dock.zest.box', 'dock.zest.leave', 'dock.hboat.jetty', 'dock.hboat.buoy', 'dock.rib.pontoon', 'dock.rib.reverse', 'dock.rib.coach'];
const ASSISTS = ['easy', 'normal', 'pro'];

/** Runs the capture in a fresh context of `browser` against baseUrl; returns { cases, errs }. */
async function capture(browser, baseUrl) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    await ctx.addInitScript(() => { let s = 24681; Math.random = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    await page.goto(baseUrl + SEA0);
    await page.waitForFunction(() => window.KOS && KOS.App && KOS.Perf, null, { timeout: 20000 });
    const out = await page.evaluate(async ({ ACTS, ASSISTS }) => {
      const sha = async s => { const b = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); };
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
      const snap = async (c, inst, draw, view) => {
        const S = inst.state, sg = inst.stages[S.si], tg = sg.target, L = inst.boat.cls.length, B = inst.boat.cls.beam;
        c.stage = S.si; c.kind = sg.kind; c.target = { x: tg.x, y: tg.y, heading: tg.heading, side: tg.side, type: tg.type };
        c.boat = { x: inst.boat.x, y: inst.boat.y, heading: inst.boat.heading };
        c.dims = { L, B }; c.tol = { pos: inst.debug.tolPos(), ang: inst.debug.tolAng() };
        const rg = recorder(); draw(rg.ctx, view);
        const raw = rg.raw;
        c.drawn = null;
        if (sg.kind === 'buoy') {
          const arcs = []; raw.forEach((r, i) => { if (r[0] === 'arc' && r[1][0] === sg.buoy.x && r[1][1] === sg.buoy.y) arcs.push(i); });
          if (arcs.length >= 2) {
            const j = arcs[1];
            let k = j + 1; while (k < raw.length && raw[k][0] !== 'moveTo') k++;
            const a = raw[k][1], b = raw[k + 1][1];
            c.drawn = { kind: 'buoy', fillR: raw[arcs[0]][1][2], rimR: raw[j][1][2], arrow: { a: { x: a[0], y: a[1] }, b: { x: b[0], y: b[1] } } };
          }
        } else if (sg.kind !== 'leave') {
          let i0 = -1; raw.forEach((r, i) => { if (i0 < 0 && r[0] === 'translate' && r[1][0] === tg.x && r[1][1] === tg.y && raw[i + 1] && raw[i + 1][0] === 'rotate' && raw[i + 1][1][0] === tg.heading) i0 = i; });
          if (i0 >= 0) {
            let i1 = i0; while (i1 < raw.length && raw[i1][0] !== 'restore') i1++;
            const blk = raw.slice(i0 + 2, i1);
            const mt = blk.find(r => r[0] === 'moveTo'), ats = blk.filter(r => r[0] === 'arcTo').slice(0, 4);
            const rad = ats[0][1][4], x = mt[1][0] - rad, y = mt[1][1], w = ats[0][1][0] - x, h = ats[1][1][3] - y;
            const wedge = blk.find(r => r[0] === 'arc')[1];
            // chevron(s): the polylines after the wedge (moveTo, lineTo, lineTo) - one for a berth, two for a stern berth
            const wi = blk.findIndex(r => r[0] === 'arc'), poly = [];
            for (let q = wi; q < blk.length; q++) if (blk[q][0] === 'moveTo') poly.push([[blk[q][1][0], blk[q][1][1]], [blk[q + 1][1][0], blk[q + 1][1][1]], [blk[q + 2][1][0], blk[q + 2][1][1]]]);
            const chev = poly;
            c.drawn = { kind: 'box', rect: { x, y, w, h, r: rad }, wedge: { r: wedge[2], a0: wedge[3], a1: wedge[4] }, chevron: chev[0] || null, rev: chev[1] || null };
          }
        }
        const rr = recorder(); draw(rr.ctx, view);
        c.hash = await sha(rr.log.join('\n'));
        if (typeof inst.debug.stageTargets === 'function') c.info = inst.debug.stageTargets(view.t)[S.si].zones;
        cases.push(c);
      };
      for (const id of ACTS) {
        for (const assist of ASSISTS) {
          KOS.Storage.saveProfile({ name: 'P', sailNo: '1' });
          KOS.Storage.saveSettings({ sound: false, unlockAll: true, assist });
          KOS.App.play(id, { force: true });
          cancelAnimationFrame(KOS.App.run.raf);
          const inst = KOS.App.run.inst, S = inst.state, sc = inst.scene;
          KOS.App.run.host.finish = () => {};
          inst.skipIntro(); inst.setAutopilot(true);
          const draw = sc.overlays[0], view = Object.create(sc); view.mpp = 0.1; view.t = 1.25;
          let si = -1, guard = 0;
          while (S.phase !== 'done' && guard++ < 60 * 900) {
            if (S.si !== si && S.phase === 'go') { si = S.si; await snap({ act: id, assist }, inst, draw, view); }
            inst.update(KOS.DT);
          }
          if (S.phase !== 'done') cases.push({ act: id, assist, stuck: S.si });
        }
      }
      return cases;
    }, { ACTS, ASSISTS });
    return { cases: out, errs };
  } finally {
    await ctx.close();
  }
}

module.exports = { capture, ACTS, ASSISTS };

if (require.main === module) (async () => {
  const srv = await serve({ port: 0 });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const r = await capture(browser, srv.url + '?world=true'), errs = r.errs, out = r.cases.map(c => { const d = Object.assign({}, c); delete d.info; return d; });
    if (errs.length) { console.error('page errors:\n' + errs.slice(0, 5).join('\n')); process.exit(1); }
    const stuck = out.filter(c => c.stuck != null);
    if (stuck.length) { console.error('autopilot did not finish: ' + JSON.stringify(stuck)); process.exit(1); }
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify({ acts: ACTS, assists: ASSISTS, cases: out }) + '\n');
    const by = {}; out.forEach(c => { by[c.kind] = (by[c.kind] || 0) + 1; });
    console.log('wrote ' + path.relative(ROOT, OUT) + ': ' + out.length + ' cases ' + JSON.stringify(by) + ', ' + out.filter(c => c.drawn).length + ' with a drawn target');
  } finally {
    await browser.close();
    await srv.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
