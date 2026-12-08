// KØS SEJL - tools/capture-rib-golden.js
// Captures the "before" truth of the towline drawing in js/modes/rib.js (modes spec section 8, step M7): for a scripted tow of 3 dinghies on the line, at 6 times, for every
// assist level, the inputs drawRopes() reads (the leader's stern, each dinghy's bow, ropeL, tension, the snap load) and what the 2D code drew: per rope the end points A and B,
// the quadratic control point (mid, with the 70 Hz jitter of a strained line), the colour class, whether the slack dot was drawn, and a hash of the WHOLE 2D world overlay
// (slow zone, ropes, extras, mission draw) so the 2D look is pinned byte for byte. A foul (knot) case is part of the script.
// Output (deterministic, committed): tools/fixtures/rib-rope-golden.json
// Headless Chrome over tools/serve.js; js/ is not touched. Usage: node tools/capture-rib-golden.js [--out=file] [--sea=0]
// The same capture runs in tools/test-view3d-modes.js against the refactored rib.js (require('./capture-rib-golden').capture): the result must equal the fixture byte for byte.
//
// How it observes what rib.js keeps private (rib.js is NOT modified by this capture):
//   * the instance exposes boat, optis, chain and state (S); the script puts the first 3 optis on the line (state 'tow'), poses the RIB and the dinghies and sets ropeL and
//     tension by hand (no sim step: the numbers are exactly the script's), then calls the world overlay (scene.overlays[0]) with a recording 2D context.
//   * the rope strokes are found in the recording: per rope three quadraticCurveTo calls (shadow, line, blue dashes) after one moveTo(A); the colour is the second strokeStyle.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./serve');

const ROOT = path.resolve(__dirname, '..');
const SEA0 = process.argv.slice(2).includes('--sea=0') ? '#sea=0' : ''; // --sea=0: the page URL gets #sea=0 (KOS.Sea off, the pre-sea baseline)
const outArg = process.argv.slice(2).find(a => a.startsWith('--out='));
const OUT = outArg ? path.resolve(outArg.slice(6)) : path.join(ROOT, 'tools', 'fixtures', 'rib-rope-golden.json');

const ASSISTS = ['easy', 'normal', 'pro'];
const SNAP = { easy: 1700, normal: 1150, pro: 900 }; // AST[assist].snap in rib.js (recorded here as an input; the test compares it with the instance)
const TENSION = [0, 140, 640, 1040, 1500, 2300]; // times 0.55..1.35 of the dinghies down the line: q from 0 to clamped 1 for every assist

/** Runs the capture in a fresh context of `browser` against baseUrl; returns { cases, errs }. */
async function capture(browser, baseUrl) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    await ctx.addInitScript(() => { let s = 13579; Math.random = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    await page.goto(baseUrl + SEA0);
    await page.waitForFunction(() => window.KOS && KOS.App && KOS.Perf, null, { timeout: 20000 });
    const out = await page.evaluate(async ({ ASSISTS, SNAP, TENSION }) => {
      const sha = async s => { const b = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); };
      const recorder = () => {
        const log = [], raw = [];
        const fmt = v => (typeof v === 'number' ? String(v) : typeof v === 'string' ? JSON.stringify(v) : typeof v === 'boolean' ? String(v) : Array.isArray(v) ? '[' + v.map(fmt).join(',') + ']' : v && v.__grad ? 'G' : String(v));
        const grad = () => new Proxy({ __grad: true }, { get(t, k) { if (k === '__grad') return true; return (...a) => { log.push('g.' + String(k) + '(' + a.map(fmt).join(',') + ')'); }; } });
        const ctx2 = new Proxy({}, {
          get(t, k) {
            if (k === 'canvas') return { width: 800, height: 600 };
            if (k === 'createRadialGradient' || k === 'createLinearGradient') return (...a) => { log.push(String(k) + '(' + a.map(fmt).join(',') + ')'); return grad(); };
            if (k === 'measureText') return () => ({ width: 10 });
            if (k in t) return t[k];
            return (...a) => { log.push(String(k) + '(' + a.map(fmt).join(',') + ')'); raw.push([String(k), a]); };
          },
          set(t, k, v) { t[k] = v; log.push('.' + String(k) + '=' + fmt(v)); raw.push(['=' + String(k), [v]]); return true; },
        });
        return { ctx: ctx2, log, raw };
      };
      const cases = [];
      for (const assist of ASSISTS) {
        KOS.Storage.saveProfile({ name: 'P', sailNo: '1' });
        KOS.Storage.saveSettings({ sound: false, unlockAll: true, assist });
        KOS.App.play('rib.tow', { force: true });
        cancelAnimationFrame(KOS.App.run.raf);
        const inst = KOS.App.run.inst, S = inst.state, sc = inst.scene, boat = inst.boat, P = KOS.Physics;
        KOS.App.run.host.finish = () => {};
        inst.skipIntro();
        const draw = sc.overlays[0];
        const three = inst.optis.slice(0, 3);
        for (const o of three) { o.state = 'tow'; inst.chain.push(o); }
        for (let k = 0; k < 6; k++) {
          boat.x = 50 + k * 3; boat.y = -80 + k * 2; boat.heading = 0.4 + 0.25 * k;
          S.foul = k === 5 && assist === 'easy' ? 'tangle' : null; S.fixT = 0.4;
          const inputs = [];
          three.forEach((o, i) => {
            const lead = i ? three[i - 1] : boat, st = P.stern(lead), hd = lead.heading, gap = (i ? 4.5 : 7) * (0.7 + 0.12 * k + 0.05 * i) + 0.8;
            o.heading = hd + 0.2 * (i % 2 ? -1 : 1) * (k % 3); o.vx = o.vy = 0;
            // the dinghy's bow sits `gap` metres behind the leader's stern, a little off the line
            const bx = st.x - Math.sin(hd) * gap + Math.cos(hd) * 0.6 * (i % 2 ? -1 : 1), by = st.y + Math.cos(hd) * gap + Math.sin(hd) * 0.6 * (i % 2 ? -1 : 1);
            const bw = P.bow({ x: 0, y: 0, heading: o.heading, cls: o.cls });
            o.x = bx - bw.x; o.y = by - bw.y;
            o.tension = TENSION[k] * (0.55 + 0.4 * i);
            if (k === 0 && i === 0) delete o.ropeL; else o.ropeL = i ? 4.5 : 7;
            const bo = P.bow(o);
            inputs.push({ lead: { x: st.x, y: st.y }, bow: { x: bo.x, y: bo.y }, ropeL: o.ropeL == null ? null : o.ropeL, tension: o.tension, snap: SNAP[assist], i });
          });
          const view = Object.create(sc);
          view.mpp = 0.1; view.t = 0.37 * k + 0.11; view.view = { x0: -1e5, y0: -1e5, x1: 1e5, y1: 1e5 };
          const rg = recorder(); draw(rg.ctx, view);
          const raw = rg.raw, drawn = [];
          let mv = null, ropeIdx = 0;
          for (let j = 0; j < raw.length; j++) {
            const r = raw[j];
            if (r[0] === 'moveTo') mv = r[1];
            if (r[0] !== 'quadraticCurveTo') continue;
            if (ropeIdx++ % 3) continue; // three strokes per rope; the first one carries the numbers
            let col = null;
            for (let q = j + 1; q < raw.length && !col; q++) if (raw[q][0] === "=strokeStyle") col = raw[q][1][0];
            // the slack dot (an arc at the control point) comes after the three strokes, before the next moveTo
            let dot = null, moves = 0;
            for (let q = j + 1; q < raw.length; q++) {
              if (raw[q][0] === 'moveTo' && ++moves > 2) break; // the 2nd and 3rd stroke each start with a moveTo; the next one belongs to the next rope or a later part
              if (raw[q][0] === 'arc' && raw[q][1][0] === r[1][0] && raw[q][1][1] === r[1][1]) { dot = { x: raw[q][1][0], y: raw[q][1][1] }; break; }
            }
            drawn.push({ A: { x: mv[0], y: mv[1] }, B: { x: r[1][2], y: r[1][3] }, ctrl: { x: r[1][0], y: r[1][1] }, col, dot });
          }
          const rh = recorder(); draw(rh.ctx, view);
          cases.push({ assist, k, t: view.t, foul: S.foul, boat: { x: boat.x, y: boat.y, heading: boat.heading }, inputs, drawn, hash: await sha(rh.log.join('\n')), info: inst.debug && inst.debug.ropeGeom ? JSON.parse(JSON.stringify(inst.debug.ropeGeom())) : undefined });
        }
      }
      return cases;
    }, { ASSISTS, SNAP, TENSION });
    return { cases: out, errs };
  } finally {
    await ctx.close();
  }
}

module.exports = { capture, ASSISTS, SNAP, TENSION };

if (require.main === module) (async () => {
  const srv = await serve({ port: 0 });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const r = await capture(browser, srv.url + '?world=true');
    if (r.errs.length) { console.error('page errors:\n' + r.errs.slice(0, 5).join('\n')); process.exit(1); }
    const bad = r.cases.filter(c => c.drawn.length !== 3 || c.drawn.some(d => !d.col));
    if (bad.length) { console.error('rope strokes not found in ' + bad.length + ' cases: ' + JSON.stringify(bad[0]).slice(0, 400)); process.exit(1); }
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify({ assists: ASSISTS, cases: r.cases.map(c => { const d = Object.assign({}, c); delete d.info; return d; }) }) + '\n'); // info (ropeGeom of the refactored code) is never written
    const cols = {}; r.cases.forEach(c => c.drawn.forEach(d => { cols[d.col] = (cols[d.col] || 0) + 1; }));
    console.log('wrote ' + path.relative(ROOT, OUT) + ': ' + r.cases.length + ' cases, ' + r.cases.length * 3 + ' ropes, colours ' + JSON.stringify(cols) + ', ' + r.cases.reduce((n, c) => n + c.drawn.filter(d => d.dot).length, 0) + ' with the slack dot');
  } finally {
    await browser.close();
    await srv.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
