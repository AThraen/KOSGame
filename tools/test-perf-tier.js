// Quality-tier governor test (KOS.Perf, js/ui/app.js), headless Chrome, never a window.
//   - desktop at normal speed keeps tier 3 and remembers nothing
//   - phone-sized touch viewport starts at guess tier 2
//   - #perf=N forces a tier (data-tier on <html>, no governor)
//   - a throttled CPU (CDP, 10x) while sailing steps the tier DOWN and remembers it (Storage perfTier); a fresh page then starts there
//   - setting lowFx=true caps the tier at 1
//   3D view (over tools/serve.js on http, file:// has no 3D button): #perf=0 hides the button, #perf=1/2/3 show it and View3D.quality() is low/med/high,
//     lowFx caps at low, ?world=legacy hides it, a CPU-throttled page steps the preset down and then returns to 2D (toasts), a second page in the
//     same profile starts lower, rAF loops stay as in 2D, 5 open/close cycles leave the same live WebGL context and rAF counts, the Settings switch
//     hides the button, the credits screen lists three.js and OSM
//   heat (phones, html[data-mobile]):
//   - a 120 Hz rAF clock is drawn at ~60 fps on a phone, every vsync on desktop
//   - paused: no rAF callbacks at all (game loop and input ramp loop parked); resume draws again
//   - 5 level starts/exits leave the same number of rAF loops while playing (no leaked loops)
//   - long active play on a phone lowers the tier ('heat', not remembered); decorative menu/pause motion is off on phones
const { chromium } = require('playwright');
const path = require('path');
const url = require('url');
const URL0 = url.pathToFileURL(path.resolve(__dirname, '..', 'index.html')).href;
let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.error('FAIL ' + msg); } else console.log('ok   ' + msg); };

async function open(browser, opts, hash, pre) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.on('pageerror', e => { fails++; console.error('PAGEERR', e.message); });
  await page.goto(URL0 + (hash || ''));
  await page.waitForFunction(() => window.KOS && KOS.App && KOS.Perf, null, { timeout: 20000 });
  await page.evaluate(p => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings(Object.assign({ sound: false, unlockAll: true }, p || {})); }, pre);
  return { ctx, page };
}
const sail = async (page, ms) => {
  await page.evaluate(() => { KOS.App.play('sail.free.opti', { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); });
  await page.waitForTimeout(ms);
  return page.evaluate(() => ({ level: KOS.Perf.level, why: KOS.Perf.why, tier: document.documentElement.getAttribute('data-tier'), saved: KOS.Storage.get('perfTier', null) }));
};
const PHONE = { viewport: { width: 393, height: 852 }, deviceScaleFactor: 3, hasTouch: true, isMobile: true };
const DESK = { viewport: { width: 1280, height: 800 } };

// ====================================================================== 3D view cases (http)
async function view3dCases(browser) {
  const { serve } = require('./serve');
  const srv = await serve({ port: 0 });
  const BASE = srv.url + '?world=true';
  const BTN = '.kc [data-btn="view3d"]';
  const openH = async (ctxOrOpts, hash, pre, base) => {
    const own = !ctxOrOpts.newPage;
    const ctx = own ? await browser.newContext(ctxOrOpts) : ctxOrOpts;
    const page = await ctx.newPage();
    page.on('pageerror', e => { fails++; console.error('PAGEERR', e.message); });
    await page.goto((base || BASE) + (hash || ''));
    await page.waitForFunction(() => window.KOS && KOS.App && KOS.Perf && KOS.View3D, null, { timeout: 20000 });
    if (pre !== null) await page.evaluate(p => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings(Object.assign({ sound: false, unlockAll: true }, p || {})); }, pre);
    return { ctx, page };
  };
  const probe = async page => { await sail(page, 700); return page.evaluate(() => ({ btn: !!document.querySelector('.kc [data-btn="view3d"]'), q: KOS.View3D.quality(), avail: KOS.View3D.available() })); };
  const tapOn = async page => { await page.click(BTN); await page.waitForFunction(() => KOS.View3D.active, null, { timeout: 30000 }); };
  const tapOff = async page => { await page.click(BTN); await page.waitForFunction(() => !KOS.View3D.active, null, { timeout: 10000 }); };
  try {
    for (const [lvl, want] of [[0, null], [1, 'low'], [2, 'med'], [3, 'high']]) {
      const c = await openH(DESK, '#perf=' + lvl);
      const r = await probe(c.page);
      ok(lvl === 0 ? !r.btn && !r.avail : r.btn && r.q === want, '#perf=' + lvl + (lvl === 0 ? ' hides the 3D button' : ' shows the 3D button, quality() = ' + want + ' (' + JSON.stringify(r) + ')'));
      await c.ctx.close();
    }
    let c = await openH(DESK, '', { lowFx: true });
    let r = await probe(c.page);
    ok(r.btn && r.q === 'low', 'lowFx=true caps the 3D preset at low (' + JSON.stringify(r) + ')');
    await c.ctx.close();
    c = await openH(DESK, '#perf=3', null, srv.url + '?world=legacy');
    await c.page.evaluate(() => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true }); });
    r = await probe(c.page);
    ok(!r.btn && !r.avail, '?world=legacy hides the 3D button (' + JSON.stringify(r) + ')');
    await c.ctx.close();

    // Settings switch off hides the button; credits list three.js and OSM
    c = await openH(DESK, '#perf=3');
    await c.page.evaluate(() => KOS.App.show('settings'));
    await c.page.waitForSelector('[data-k="view3dOn"]');
    ok(await c.page.evaluate(() => document.querySelector('[data-k="view3dOn"]').getAttribute('aria-checked') === 'true'), 'Settings: the "3D view available" switch is on by default');
    await c.page.click('[data-k="view3dOn"]');
    ok(await c.page.evaluate(() => KOS.Storage.settings().view3dOn === false && !KOS.View3D.available()), 'Settings: switching it off makes 3D unavailable');
    r = await probe(c.page);
    ok(!r.btn, 'Settings switch off: no 3D button when sailing (' + JSON.stringify(r) + ')');
    await c.page.evaluate(() => { KOS.App.run.host.quit(); });
    await c.page.waitForTimeout(300);
    await c.page.evaluate(() => KOS.App.show('credits'));
    await c.page.waitForSelector('.credits-3d');
    const cr = await c.page.evaluate(() => document.querySelector('.credits-3d').textContent);
    ok(/three\.js/.test(cr) && /OpenStreetMap/.test(cr), 'the credits screen lists three.js and OpenStreetMap (' + cr + ')');
    await c.page.evaluate(() => KOS.App.show('settings'));
    await c.page.waitForSelector('[data-k="view3dOn"]');
    await c.page.click('[data-k="view3dOn"]');
    r = await probe(c.page);
    ok(r.btn, 'Settings switch back on: the 3D button is back (' + JSON.stringify(r) + ')');
    await c.ctx.close();

    // rAF loops and WebGL contexts over five open/close cycles
    {
      const ctx = await browser.newContext(DESK);
      await ctx.addInitScript(() => {
        const o = window.requestAnimationFrame.bind(window); window.__rafN = 0;
        window.requestAnimationFrame = cb => o(t => { window.__rafN++; cb(t); });
        window.__ctxs = [];
        const g = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (type, a) { const x = g.call(this, type, a); if (x && /webgl/.test(type)) window.__ctxs.push(x); return x; };
      });
      const o = await openH(ctx, '#perf=3');
      const pg = o.page;
      const live = () => pg.evaluate(() => window.__ctxs.filter(x => !x.isContextLost()).length);
      const perFrame = () => pg.evaluate(() => new Promise(res => { const R = KOS.App.run, d0 = R.drawn, n0 = window.__rafN; setTimeout(() => res((window.__rafN - n0) / Math.max(1, R.drawn - d0)), 1000); }));
      await sail(pg, 600);
      const base = await perFrame();
      const open = [], shut = [], liveOpen = [], liveShut = [];
      for (let i = 0; i < 5; i++) {
        await tapOn(pg); await pg.waitForTimeout(300);
        open.push(await perFrame()); liveOpen.push(await live());
        await tapOff(pg); await pg.waitForTimeout(300);
        shut.push(await perFrame()); liveShut.push(await live());
      }
      const fmt = a => a.map(n => +n.toFixed(2)).join(', ');
      ok(open.every(n => n <= base + 0.3) && shut.every(n => n <= base + 0.3) && Math.abs(open[4] - open[0]) < 0.3, 'rAF loop count unchanged by 3D and by 5 open/close cycles (2D ' + base.toFixed(2) + ', 3D open ' + fmt(open) + ', closed ' + fmt(shut) + ' callbacks per frame)');
      ok(liveOpen.every(n => n === 1) && liveShut.every(n => n === 0), 'one live WebGL context while 3D is open, none after closing, over 5 cycles (open ' + liveOpen + ', closed ' + liveShut + ')');
      await ctx.close();
    }

    // CPU-throttled page: the governor lowers the preset (toast), remembers it, a second page starts lower, then 3D returns to 2D (toast)
    {
      const ctx = await browser.newContext(DESK);
      const o = await openH(ctx, '#perf=3');
      const pg = o.page;
      await pg.evaluate(() => { window.__toasts = []; const T = KOS.UI.toast; KOS.UI.toast = function (m) { window.__toasts.push(String(m)); return T.apply(this, arguments); }; });
      const cdp = await ctx.newCDPSession(pg);
      await sail(pg, 600);
      await tapOn(pg);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 20 });
      const t0 = Date.now();
      let lowered = null, second = null;
      while (Date.now() - t0 < 90000) {
        await pg.waitForTimeout(500);
        const st = await pg.evaluate(() => ({ active: KOS.View3D.active, q: KOS.View3D.quality(), saved: KOS.Storage.get('view3dQ', null) }));
        if (!lowered && st.saved && st.saved !== 'off' && st.active) {
          lowered = Object.assign({ at: Date.now() - t0 }, st);
          const p2 = await openH(ctx, '#perf=3', null);
          second = await p2.page.evaluate(() => KOS.View3D.quality());
          await p2.page.close();
        }
        if (!st.active) break;
      }
      const end = await pg.evaluate(() => ({ active: KOS.View3D.active, avail: KOS.View3D.available(), saved: KOS.Storage.get('view3dQ', null), toasts: window.__toasts, btn: !!document.querySelector('.kc [data-btn="view3d"]' ) && getComputedStyle(document.querySelector('.kc [data-btn="view3d"]')).display !== 'none', run: KOS.App.run.running, vis: getComputedStyle(document.getElementById('game-canvas')).visibility }));
      ok(lowered && lowered.saved !== 'high' && end.toasts.includes('Billedkvalitet sænket for at holde farten oppe.'), 'throttled page: the preset steps down with the view3d.q.lowered toast and is remembered (' + JSON.stringify(lowered) + ')');
      ok(second && second !== 'high' && second === lowered.saved, 'a second page in the same profile starts at the lowered preset (' + second + ')');
      ok(!end.active && end.saved === 'off' && !end.avail && !end.btn && end.run && end.vis === 'visible' && end.toasts.includes('Tilbage til 2D, 3D var for tungt.'), 'throttled page: at low it returns to 2D with the view3d.q.back2d toast, view3dQ = off, button hidden (' + JSON.stringify(end) + ')');
      // a new session in the same profile: 'off' keeps the button away
      const p3 = await openH(ctx, '#perf=3', null);
      r = await probe(p3.page);
      ok(!r.btn && !r.avail, 'view3dQ = off: a later session has no 3D button (' + JSON.stringify(r) + ')');
      await p3.page.evaluate(() => { KOS.App.show('settings'); });
      await p3.page.waitForSelector('[data-k="view3dOn"]');
      await p3.page.evaluate(() => KOS.Storage.saveSettings({ view3dOn: false }));
      await p3.page.evaluate(() => { KOS.App.show('settings'); });
      await p3.page.click('[data-k="view3dOn"]');
      ok(await p3.page.evaluate(() => KOS.View3D.available() && KOS.Storage.get('view3dQ', null) === null), 'turning the Settings switch on again clears view3dQ = off');
      await ctx.close();
    }
  } finally {
    await srv.close();
  }
}

(async () => {
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  if (process.env.ONLY_V3D) { await view3dCases(browser); await browser.close(); process.exit(fails ? 1 : 0); } // quick loop while working on the 3D cases
  let c = await open(browser, DESK);
  let r = await sail(c.page, 5000);
  ok(r.level === 3 && !r.saved, 'desktop at normal speed stays at tier 3, nothing remembered (' + JSON.stringify(r) + ')');
  await c.ctx.close();

  c = await open(browser, PHONE);
  ok(await c.page.evaluate(() => KOS.Perf.level === 2 && KOS.Perf.guess === 2), 'phone-sized touch screen starts at guess tier 2');
  await c.ctx.close();

  for (const t of [0, 1, 2, 3]) {
    c = await open(browser, PHONE, '#perf=' + t);
    r = await sail(c.page, 1500);
    ok(r.level === t && r.tier === String(t) && !r.saved, '#perf=' + t + ' forces tier ' + t);
    await c.ctx.close();
  }

  // throttled CPU: governor steps down and remembers; a second page in the same profile starts lower
  const ctx = await browser.newContext(PHONE);
  let page = await ctx.newPage();
  page.on('pageerror', e => { fails++; console.error('PAGEERR', e.message); });
  await page.goto(URL0);
  await page.waitForFunction(() => window.KOS && KOS.App && KOS.Perf);
  await page.evaluate(() => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true }); });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 12 });
  r = await sail(page, 9000);
  ok(r.level < 2 && r.why === 'slow' && r.saved && r.saved.level === r.level, 'slow frames step the tier down and remember it (' + JSON.stringify(r) + ')');
  const lvl = r.level;
  const saved = await page.evaluate(() => localStorage.getItem('kos.perfTier') || Object.keys(localStorage).join(','));
  const page2 = await ctx.newPage();
  await page2.goto(URL0);
  await page2.waitForFunction(() => window.KOS && KOS.Perf);
  ok(await page2.evaluate(l => KOS.Perf.level === l, lvl), 'a new session starts at the remembered tier ' + lvl + ' (' + saved + ')');
  await ctx.close();

  // stubbed frame clocks (the governor reads rAF timestamps): steady 33 ms = 30 fps cap -> stays; jittery 33-90 ms -> steps down
  for (const [name, step, expectDown] of [['steady 33 ms (30 fps cap)', '33.3', false], ['jittery 33-90 ms', '33 + Math.random() * 57', true]]) {
    c = await open(browser, DESK);
    await c.page.evaluate(step => {
      const orig = window.requestAnimationFrame.bind(window); let t = 1000, lastReal = -1;
      window.requestAnimationFrame = cb => orig(real => { if (real !== lastReal) { lastReal = real; t += eval(step); } cb(t); }); // one fake tick per real frame
    }, step);
    r = await sail(c.page, 6000);
    ok(expectDown ? r.level < 3 && r.why === 'slow' : r.level === 3 && !r.why, name + (expectDown ? ' steps the tier down' : ' does not step down') + ' (' + JSON.stringify({ level: r.level, why: r.why }) + ')');
    await c.ctx.close();
  }

  // ---- heat
  const RAF_COUNT = () => { const o = window.requestAnimationFrame.bind(window); window.__rafN = 0; window.requestAnimationFrame = cb => o(t => { window.__rafN++; cb(t); }); };
  c = await open(browser, PHONE);
  ok(await c.page.evaluate(() => document.documentElement.hasAttribute('data-mobile') && KOS.Perf.mobile), 'phone: html[data-mobile]');
  await c.ctx.close();
  c = await open(browser, DESK);
  ok(await c.page.evaluate(() => !document.documentElement.hasAttribute('data-mobile') && !KOS.Perf.mobile), 'desktop: no data-mobile');
  await c.ctx.close();

  for (const [name, opts, lo, hi] of [['phone', PHONE, 0.4, 0.62], ['desktop', DESK, 0.95, 1.01]]) {
    c = await open(browser, opts, '#perf=3');
    await c.page.evaluate(() => {
      const orig = window.requestAnimationFrame.bind(window); let t = 1000, lastReal = -1; window.__ticks = 0;
      window.requestAnimationFrame = cb => orig(real => { if (real !== lastReal) { lastReal = real; t += 1000 / 120; window.__ticks++; } cb(t); });
    });
    await sail(c.page, 1500);
    r = await c.page.evaluate(() => new Promise(res => { const R = KOS.App.run, d0 = R.drawn, k0 = window.__ticks; setTimeout(() => res((R.drawn - d0) / Math.max(1, window.__ticks - k0)), 1500); }));
    ok(r >= lo && r <= hi, name + ': 120 Hz clock -> drawn/vsync ' + r.toFixed(2) + ' (want ' + lo + '..' + hi + ')');
    await c.ctx.close();
  }

  {
    const ctx2 = await browser.newContext(PHONE); await ctx2.addInitScript(RAF_COUNT);
    const pg = await ctx2.newPage(); pg.on('pageerror', e => { fails++; console.error('PAGEERR', e.message); });
    await pg.goto(URL0 + '#perf=2'); await pg.waitForFunction(() => window.KOS && KOS.App && KOS.Perf);
    await pg.evaluate(() => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true }); });
    // rAF callbacks per drawn game frame while sailing (game loop + input ramp loop = 2)
    const perFrame = () => pg.evaluate(() => new Promise(res => { const R = KOS.App.run, d0 = R.drawn, n0 = window.__rafN; setTimeout(() => res((window.__rafN - n0) / Math.max(1, R.drawn - d0)), 1000); }));
    const loops = [];
    for (let i = 0; i < 5; i++) {
      await sail(pg, 600); loops.push(await perFrame());
      await pg.evaluate(() => KOS.App.run.host.quit()); await pg.waitForTimeout(200);
    }
    ok(loops.every(n => n < 2.6) && loops[4] <= loops[0] + 0.3, '5 level starts/exits keep the same rAF loops per frame (' + loops.map(n => n.toFixed(2)).join(', ') + ')');
    await sail(pg, 600);
    await pg.evaluate(() => KOS.App.setPaused(true)); await pg.waitForTimeout(300);
    const paused = await pg.evaluate(() => new Promise(res => { const n0 = window.__rafN; setTimeout(() => res(window.__rafN - n0), 1000); }));
    ok(paused === 0, 'paused: no rAF callbacks (' + paused + ' in 1 s)');
    const ps = await pg.evaluate(() => getComputedStyle(document.querySelector('.pause-coach')).animationName);
    ok(ps === 'none', 'phone: the pause-card trainer holds still (' + ps + ')');
    await pg.evaluate(() => KOS.App.setPaused(false));
    const d = await pg.evaluate(() => new Promise(res => { const d0 = KOS.App.run.drawn; setTimeout(() => res(KOS.App.run.drawn - d0), 500); }));
    ok(d > 5, 'resume draws again (' + d + ' frames in 0.5 s)');
    await pg.evaluate(() => KOS.App.run.host.quit()); await pg.waitForTimeout(300);
    const kb = await pg.evaluate(() => { const e = document.querySelector('.mbg-photo'); return e ? getComputedStyle(e).animationName : 'missing'; });
    ok(kb === 'none', 'phone: menu photo stands still (' + kb + ')');
    await ctx2.close();
  }

  { // long active play on a phone: the tier ceiling drops ('heat'), the remembered tier is not touched
    c = await open(browser, PHONE);
    await c.page.evaluate(() => { KOS.Storage.set('perfTier', { level: 3, at: Date.now() }); KOS.Perf.level = 3; KOS.Perf.playMs = 5 * 60000; });
    r = await sail(c.page, 4000);
    ok(r.level === 2 && r.why === 'heat' && r.saved && r.saved.level === 3, '5 min of play on a phone: tier 3 -> 2 (heat), remembered tier kept (' + JSON.stringify(r) + ')');
    await c.ctx.close();
  }

  c = await open(browser, DESK, '', { lowFx: true });
  r = await sail(c.page, 1500);
  ok(r.level <= 1, 'lowFx=true caps the tier at 1 (' + r.level + ')');
  await c.ctx.close();

  await view3dCases(browser);

  await browser.close();
  if (fails) { console.error(fails + ' check(s) failed'); process.exit(1); }
  console.log('perf tier test passed');
})().catch(e => { console.error(e); process.exit(1); });
