// KØS SEJL - tools/capture-nav-rocks-golden.js
// Captures the "before" truth of the rock scatter in js/modes/nav.js (modes spec section 8, step M9): the rocks `rockCache` builds at create() time from every shoal that has a `rocks`
// count (seeded `U.rng(si*13+3)` per shoal, l.1063-1080) and `drawWorld` paints. rockCache is private to the closure, so the capture reads what the unmodified 2D code DREW: it opens
// every nav activity, calls the world overlay with a recording 2D context and a view that covers everything, and keeps the ellipses painted with the rock fill (#7c7366): x, y, r (x radius)
// and rot, in drawing order (= rockCache order, shoal by shoal). The shoals themselves (poly, d, rocks, reef) are read from the instance state, so a test can run the extracted
// rockPoints(shoal, si) over them and compare.
// Output (deterministic, committed): tools/fixtures/nav-rocks-golden.json
// Headless Chrome over tools/serve.js; js/ is not touched. Usage: node tools/capture-nav-rocks-golden.js [--out=file] [--sea=0]
// The same capture runs in tools/test-view3d-modes.js against the refactored nav.js (require('./capture-nav-rocks-golden').capture): the result must equal the fixture.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');
const { serve } = require('./serve');

const ROOT = path.resolve(__dirname, '..');
const SEA0 = process.argv.slice(2).includes('--sea=0') ? '#sea=0' : ''; // --sea=0: the page URL gets #sea=0 (KOS.Sea off, the pre-sea baseline)
const outArg = process.argv.slice(2).find(a => a.startsWith('--out='));
const OUT = outArg ? path.resolve(outArg.slice(6)) : path.join(ROOT, 'tools', 'fixtures', 'nav-rocks-golden.json');
const KINDS = ['buoys', 'channel', 'swim', 'cardinal', 'compass', 'night', 'depth', 'ferry'];
const ASSISTS = ['easy', 'normal', 'pro'];

/** Runs the capture in a fresh context of `browser` against baseUrl; returns { cases, errs }. */
async function capture(browser, baseUrl) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  try {
    await ctx.addInitScript(() => { let s = 24680; Math.random = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; });
    const page = await ctx.newPage();
    const errs = [];
    page.on('pageerror', e => errs.push(e.message));
    await page.goto(baseUrl + SEA0);
    await page.waitForFunction(() => window.KOS && KOS.App && KOS.Perf, null, { timeout: 20000 });
    const cases = await page.evaluate(async ({ KINDS, ASSISTS }) => {
      const recorder = () => {
        const raw = [];
        const ctx2 = new Proxy({}, {
          get(t, k) {
            if (k === 'canvas') return { width: 800, height: 600 };
            if (k === 'createRadialGradient' || k === 'createLinearGradient') return () => new Proxy({}, { get: () => () => {} });
            if (k === 'measureText') return () => ({ width: 10 });
            if (k in t) return t[k];
            return (...a) => { raw.push([String(k), a, t.fillStyle]); };
          },
          set(t, k, v) { t[k] = v; return true; },
        });
        return { ctx: ctx2, raw };
      };
      const out = [];
      for (const kind of KINDS) for (const assist of ASSISTS) {
        KOS.Storage.saveProfile({ name: 'P', sailNo: '1' });
        KOS.Storage.saveSettings({ sound: false, unlockAll: true, assist });
        KOS.App.play('nav.' + kind, { force: true });
        cancelAnimationFrame(KOS.App.run.raf);
        const inst = KOS.App.run.inst, S = inst.state, sc = inst.scene;
        KOS.App.run.host.finish = () => {};
        inst.skipIntro && inst.skipIntro();
        const draw = sc.overlays[0];
        const view = Object.create(sc);
        view.mpp = 0.1; view.t = 0.5; view.view = { x0: -1e5, y0: -1e5, x1: 1e5, y1: 1e5 };
        const rg = recorder(); draw(rg.ctx, view);
        const rocks = rg.raw.filter(r => r[0] === 'ellipse' && r[2] === '#7c7366').map(r => ({ x: r[1][0], y: r[1][1], r: r[1][2], rot: r[1][4] }));
        out.push({
          id: 'nav.' + kind, assist,
          shoals: S.shoals.map((s, si) => ({ si, poly: s.poly, d: s.d, rocks: s.rocks || 0, reef: !!s.reef, sand: !!s.sand })),
          rocks,
        });
        try { KOS.App.quit && KOS.App.quit(); } catch (e) { /* ignore */ }
      }
      return out;
    }, { KINDS, ASSISTS });
    return { cases, errs };
  } finally {
    await ctx.close();
  }
}

module.exports = { capture, KINDS, ASSISTS };

if (require.main === module) (async () => {
  const srv = await serve({ port: 0 });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    const r = await capture(browser, srv.url + '?world=true');
    if (r.errs.length) { console.error('page errors:\n' + r.errs.slice(0, 5).join('\n')); process.exit(1); }
    const want = c => c.shoals.reduce((n, s) => n + s.rocks, 0);
    // drawing hides the rocks only on `depth` + pro; every other case must have drawn exactly the rocks the shoals ask for
    const bad = r.cases.filter(c => !(c.id === 'nav.depth' && c.assist === 'pro') && c.rocks.length !== want(c));
    if (bad.length) { console.error('rock count mismatch in ' + bad.map(c => c.id + '/' + c.assist + ' ' + c.rocks.length + '!=' + want(c)).join(', ')); process.exit(1); }
    fs.mkdirSync(path.dirname(OUT), { recursive: true });
    fs.writeFileSync(OUT, JSON.stringify({ kinds: KINDS, assists: ASSISTS, cases: r.cases }) + '\n');
    const summ = {}; r.cases.forEach(c => { summ[c.id + '/' + c.assist] = c.rocks.length; });
    console.log('wrote ' + path.relative(ROOT, OUT) + ': ' + r.cases.length + ' cases; rocks per case ' + JSON.stringify(summ));
  } finally {
    await browser.close();
    await srv.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
