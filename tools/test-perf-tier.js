// Quality-tier governor test (KOS.Perf, js/ui/app.js), headless Chrome, never a window.
//   - desktop at normal speed keeps tier 3 and remembers nothing
//   - phone-sized touch viewport starts at guess tier 2
//   - #perf=N forces a tier (data-tier on <html>, no governor)
//   - a throttled CPU (CDP, 10x) while sailing steps the tier DOWN and remembers it (Storage perfTier); a fresh page then starts there
//   - setting lowFx=true caps the tier at 1
//   3D view (over tools/serve.js on http, file:// has no 3D button): #perf=0 hides the button, #perf=1/2/3 show it and (Q1) a desktop still starts at high
//     (the 2D level no longer caps 3D), lowFx caps at low, Settings 3D quality Auto/High/Medium/Low, the GPU probe (first open, 14-day re-probe, Auto forgets),
//     manual choice honoured, a one-off governor step-down not remembered but the same step in a second session is, ?world=legacy hides it, a CPU-throttled page steps the preset down and then returns to 2D (toasts), a second page in the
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
    // Q1: on a desktop the 2D Perf.level no longer decides the 3D preset (3D has its own probe and governor); only level 0 (no 3D) matters
    for (const [lvl, want] of [[0, null], [1, 'high'], [2, 'high'], [3, 'high']]) {
      const c = await openH(DESK, '#perf=' + lvl);
      const r = await probe(c.page);
      ok(lvl === 0 ? !r.btn && !r.avail : r.btn && r.q === want, '#perf=' + lvl + (lvl === 0 ? ' hides the 3D button' : ' shows the 3D button, a desktop still starts at ' + want + ' (quality() =' + ' (' + JSON.stringify(r) + ')'));
      await c.ctx.close();
    }
    let c = await openH(DESK, '', { lowFx: true });
    let r = await probe(c.page);
    ok(r.btn && r.q === 'low', 'lowFx=true caps the 3D preset at low (' + JSON.stringify(r) + ')');
    await c.ctx.close();
    // Bug: the 2D governor judged frames while 3D was up, stepped Perf.level to 0 and locked 3D out ("Din enhed kan ikke vise 3D") after turning it off
    c = await openH(DESK, '');
    await sail(c.page, 700);
    await tapOn(c.page);
    await c.page.evaluate(() => { const i = KOS.App.run.inst, rd = i.render; window.__rdOrig = rd; i.render = function () { const t = performance.now(); while (performance.now() - t < 45) { /* a heavy 3D frame */ } return rd.apply(this, arguments); }; });
    await c.page.waitForTimeout(6000);
    r = await c.page.evaluate(() => ({ level: KOS.Perf.level, saved: KOS.Storage.get('perfTier', null), active: KOS.View3D.active, avail: KOS.View3D.available(), buf: KOS.Perf.buf.length }));
    ok(r.level === 3 && r.saved === null && r.buf === 0, 'long slow-frame 3D session: the 2D governor neither steps nor remembers a tier (' + JSON.stringify(r) + ')');
    await c.page.evaluate(() => { KOS.App.run.inst.render = window.__rdOrig; });
    if (r.active) {
      await tapOff(c.page);
      r = await c.page.evaluate(() => ({ btn: !!document.querySelector('.kc [data-btn="view3d"]'), avail: KOS.View3D.available(), level: KOS.Perf.level, buf: KOS.Perf.buf.length }));
      ok(r.btn && r.avail && r.level === 3, 'after the heavy 3D session 3D is still available and the 2D window starts empty (' + JSON.stringify(r) + ')');
      await tapOn(c.page);
      ok(await c.page.evaluate(() => KOS.View3D.active), '3D turns on again after being turned off');
    }
    await c.ctx.close();
    // already-damaged device: a desktop with a perfTier 0 saved by the old governor (no v:2 marker) must still get 3D, and the entry is dropped
    c = await openH(DESK, '', null);
    await c.page.evaluate(() => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true }); KOS.Storage.set('perfTier', { level: 0, at: Date.now() }); });
    await c.page.reload();
    await c.page.waitForFunction(() => window.KOS && KOS.App && KOS.Perf && KOS.View3D, null, { timeout: 20000 });
    r = await c.page.evaluate(() => ({ level: KOS.Perf.level, saved: KOS.Storage.get('perfTier', null), avail: KOS.View3D.available() }));
    ok(r.level === 2 && r.saved === null && r.avail, 'a legacy perfTier 0 (no v:2 marker) is dropped, starts at 2 (not 3) and 3D stays available (' + JSON.stringify(r) + ')');
    await c.page.evaluate(() => KOS.Storage.set('perfTier', { level: 0, at: Date.now(), v: 2 }));
    await c.page.evaluate(() => { KOS.Perf.level = 0; });
    ok(await c.page.evaluate(() => KOS.View3D.available()), 'even a genuine remembered tier 0 does not hide 3D on a desktop (only #perf=0 does)');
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

    // Settings: "3D quality" Auto / High / Medium / Low, Auto by default (DA + EN); the chip shows the quality in use
    {
      c = await openH(DESK, '#perf=3');
      await c.page.evaluate(() => KOS.App.show('settings'));
      await c.page.waitForSelector('[data-k="view3dQuality"]');
      const seg = await c.page.evaluate(() => [...document.querySelectorAll('[data-k="view3dQuality"]')].map(b => b.getAttribute('data-v') + ':' + b.getAttribute('aria-checked') + ':' + b.textContent.trim()).join(' '));
      ok(seg === 'auto:true:Auto high:false:Høj med:false:Mellem low:false:Lav', 'Settings: 3D-kvalitet Auto (selected) / Høj / Mellem / Lav (' + seg + ')');
      await c.page.evaluate(() => { KOS.Storage.saveSettings({ lang: 'en' }); KOS.I18n.setLang('en'); }); await c.page.evaluate(() => KOS.App.show('settings'));
      await c.page.waitForSelector('[data-k="view3dQuality"]');
      ok(await c.page.evaluate(() => [...document.querySelectorAll('[data-k="view3dQuality"]')].map(b => b.textContent.trim()).join() === 'Auto,High,Medium,Low' && /3D quality/.test(document.querySelector('.panel-col').textContent)), 'Settings: the English labels are Auto, High, Medium, Low');
      await c.page.evaluate(() => { KOS.Storage.saveSettings({ lang: 'da' }); KOS.I18n.setLang('da'); }); await c.page.evaluate(() => KOS.App.show('settings'));
      await c.page.waitForSelector('[data-k="view3dQuality"]');
      await c.page.click('[data-k="view3dQuality"][data-v="med"]');
      ok(await c.page.evaluate(() => KOS.Storage.settings().view3dQuality === 'med' && KOS.View3D.quality() === 'med'), 'Settings: picking Medium is stored and quality() follows at once');
      await c.page.click('[data-k="view3dQuality"][data-v="auto"]');
      ok(await c.page.evaluate(() => KOS.Storage.settings().view3dQuality === 'auto'), 'Settings: Auto is selectable again');
      await c.ctx.close();
    }

    // Q1 e2e: the real GPU probe (no test flag). First open probes behind the Loading chip and remembers {preset, at}; a second open does not probe again;
    // a result older than 14 days probes again; Auto in Settings forgets it; the chip names the quality in use
    {
      const ctx = await browser.newContext(DESK);
      const o = await openH(ctx, '#perf=3'), pg = o.page;
      await sail(pg, 600);
      const seen = [];
      await pg.evaluate(() => { window.__probeSeen = []; const f = KOS.View3D.frame; KOS.View3D.frame = function (a) { if (KOS.View3D.probing) { const c = document.querySelector('.v3d-chip'); window.__probeSeen.push(!!c && !KOS.View3D.active); } return f.call(this, a); }; });
      ok(await pg.evaluate(() => KOS.Storage.get('view3dQ', null) === null), 'a never-probed profile has no view3dQ');
      await pg.click(BTN);
      await pg.waitForFunction(() => KOS.View3D.active, null, { timeout: 40000 });
      const st = await pg.evaluate(() => ({ q: KOS.Storage.get('view3dQ', null), now: Date.now(), preset: KOS.View3D.quality(), chip: !!document.querySelector('.v3d-chip'), seen: window.__probeSeen, camchip: document.querySelector('.v3d-camchip') && document.querySelector('.v3d-camchip').textContent, step: KOS.Storage.get('view3dStep', null) }));
      ok(st.q && ['high', 'med', 'low'].includes(st.q.preset) && Math.abs(st.q.at - st.now) < 60000 && st.preset === st.q.preset, 'the first 3D open ran the probe and remembered {preset, at} (' + JSON.stringify(st.q) + ', in use ' + st.preset + ')');
      ok(st.seen.length >= 40 && st.seen.every(Boolean) && !st.chip, 'the probe drew ' + st.seen.length + ' frames of the real scene while the Loading chip was up; the chip is gone afterwards');
      ok(st.q.preset === 'high', 'the probe picks high on the headless runner (' + st.q.preset + ')');
      ok(/ · (Høj|Mellem|Lav)$/.test(st.camchip || ''), 'the camera chip names the quality in use (' + st.camchip + ')');
      ok(st.step === null, 'a probe is not a step-down: nothing noted in view3dStep');
      await tapOff(pg);
      // second open in the same page: remembered, no probe
      await pg.evaluate(() => { window.__probeSeen = []; });
      await tapOn(pg);
      ok(await pg.evaluate(() => window.__probeSeen.length === 0 && KOS.View3D.quality() === KOS.Storage.get('view3dQ', null).preset), 'a second open uses the remembered result without probing');
      await tapOff(pg);
      // 14 days old: probes again and the stamp is fresh
      await pg.evaluate(() => KOS.Storage.set('view3dQ', { preset: 'low', at: Date.now() - 15 * 86400000 }));
      ok(await pg.evaluate(() => KOS.View3D.quality() === 'high'), 'a result older than 14 days is not used (a desktop is back at high, probing)');
      await pg.evaluate(() => { window.__probeSeen = []; });
      await tapOn(pg);
      const again = await pg.evaluate(() => ({ seen: window.__probeSeen.length, q: KOS.Storage.get('view3dQ', null), now: Date.now() }));
      ok(again.seen >= 40 && again.q && again.now - again.q.at < 60000, 'a result older than 14 days probes again and is re-stamped (' + again.seen + ' frames)');
      await tapOff(pg);
      // Auto in Settings forgets the remembered result
      await pg.evaluate(() => KOS.Storage.set('view3dQ', { preset: 'low', at: Date.now() }));
      await pg.evaluate(() => KOS.App.run.host.quit()); await pg.waitForTimeout(300);
      await pg.evaluate(() => KOS.App.show('settings')); await pg.waitForSelector('[data-k="view3dQuality"]');
      await pg.click('[data-k="view3dQuality"][data-v="high"]'); await pg.click('[data-k="view3dQuality"][data-v="auto"]');
      ok(await pg.evaluate(() => KOS.Storage.get('view3dQ', null) === null), 'choosing Auto in Settings forgets the remembered probe (the next open probes again)');
      // a hidden-tab style gap is not a step: governor reset; (covered in quality.js truth tables)
      await ctx.close();
    }

    // Q1: a manual choice is used as-is, never probed, never overwritten by the governor's step-down; a forced #v3dq hook does the same
    {
      const ctx = await browser.newContext(DESK);
      const o = await openH(ctx, '#perf=3', { view3dQuality: 'med' }), pg = o.page;
      await pg.evaluate(() => { window.__toasts = []; const T = KOS.UI.toast; KOS.UI.toast = function (m) { window.__toasts.push(String(m)); return T.apply(this, arguments); }; });
      await sail(pg, 600);
      const cdp = await ctx.newCDPSession(pg);
      await tapOn(pg);
      ok(await pg.evaluate(() => KOS.View3D.quality() === 'med' && KOS.Storage.get('view3dQ', null) === null), 'manual Medium: the 3D view opens at med without a probe, nothing remembered');
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 20 });
      const t0 = Date.now(); let lowered = false;
      while (Date.now() - t0 < 60000) {
        await pg.waitForTimeout(500);
        const s = await pg.evaluate(() => ({ q: KOS.View3D.quality(), active: KOS.View3D.active, toasts: window.__toasts }));
        if (s.toasts.includes('Billedkvalitet sænket for at holde farten oppe.') && s.q === 'low') { lowered = true; break; }
        if (!s.active) break;
      }
      const e = await pg.evaluate(() => ({ q: KOS.Storage.get('view3dQ', null), step: KOS.Storage.get('view3dStep', null), manual: KOS.Storage.settings().view3dQuality }));
      ok(lowered, 'a manual choice may still step down for the session under sustained slowness (toast shown)');
      ok(e.step === null && e.manual === 'med' && (e.q === null || e.q === 'off'), 'the governor never overwrites a manual choice (view3dQ ' + JSON.stringify(e.q) + ', view3dStep ' + JSON.stringify(e.step) + ', setting ' + e.manual + ')');
      await ctx.close();
      const c2 = await openH(DESK, '#perf=2&v3dq=low', { view3dQuality: 'high' });
      ok(await c2.page.evaluate(() => KOS.View3D.quality() === 'low'), '#v3dq=low forces low over a manual High and the 2D level');
      await c2.ctx.close();
      const c3 = await openH(DESK, '#perf=3', { view3dQuality: 'high', lowFx: true });
      ok(await c3.page.evaluate(() => KOS.View3D.quality() === 'low'), 'lowFx caps even a manual High at low');
      await c3.ctx.close();
    }

    // Q1: the governor steps down on sustained slowness; ONE session's step-down is NOT remembered, the same step in a SECOND session is;
    // the floor (too slow even at low) returns to 2D, remembered as off
    {
      const ctx = await browser.newContext(DESK);
      const o = await openH(ctx, '#perf=3'), pg = o.page;
      await pg.evaluate(() => { window.__toasts = []; const T = KOS.UI.toast; KOS.UI.toast = function (m) { window.__toasts.push(String(m)); return T.apply(this, arguments); }; });
      const cdp = await ctx.newCDPSession(pg);
      await sail(pg, 600);
      await tapOn(pg);
      const probed = await pg.evaluate(() => KOS.Storage.get('view3dQ', null));
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 20 });
      const t0 = Date.now();
      let stepped = null, second = null;
      while (Date.now() - t0 < 90000) {
        await pg.waitForTimeout(500);
        const st = await pg.evaluate(() => ({ active: KOS.View3D.active, q: KOS.View3D.quality(), mem: KOS.Storage.get('view3dQ', null), step: KOS.Storage.get('view3dStep', null) }));
        if (!stepped && st.step && st.active) {
          stepped = Object.assign({ at: Date.now() - t0 }, st);
          const p2 = await openH(ctx, '#perf=3', null); // a separate session in the same profile (it is not throttled: a fresh CDP rate applies per page)
          second = await p2.page.evaluate(() => KOS.View3D.quality());
          await p2.page.close();
        }
        if (!st.active) break;
      }
      const end = await pg.evaluate(() => ({ active: KOS.View3D.active, avail: KOS.View3D.available(), saved: KOS.Storage.get('view3dQ', null), toasts: window.__toasts, btn: !!document.querySelector('.kc [data-btn="view3d"]' ) && getComputedStyle(document.querySelector('.kc [data-btn="view3d"]')).display !== 'none', run: KOS.App.run.running, vis: getComputedStyle(document.getElementById('game-canvas')).visibility }));
      ok(stepped && stepped.mem && stepped.mem.preset === probed.preset && end.toasts.includes('Billedkvalitet sænket for at holde farten oppe.'), 'throttled page: the preset steps down with the view3d.q.lowered toast, but the probe result stays (one-off step not remembered: ' + JSON.stringify(stepped) + ')');
      ok(stepped && stepped.step && stepped.step.to !== 'high', 'the one-off step is only noted in view3dStep (' + JSON.stringify(stepped && stepped.step) + ')');
      ok(second === probed.preset, 'a second session starts at the probe result, not the one-off step (' + second + ')');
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
      ok(await p3.page.evaluate(() => KOS.View3D.available() && KOS.Storage.get('view3dQ', null) === null && KOS.Storage.get('view3dStep', null) === null), 'turning the Settings switch on again clears view3dQ = off and any noted step');
      await ctx.close();
    }

    // Q1: the same step in two separate sessions is remembered (noteStep is what the governor's onQuality calls)
    {
      const ctx = await browser.newContext(DESK);
      const a = await openH(ctx, '#perf=3');
      await a.page.evaluate(() => KOS.Storage.set('view3dQ', { preset: 'high', at: Date.now() }));
      await a.page.evaluate(() => KOS.View3D.noteStep('med'));
      ok(await a.page.evaluate(() => KOS.Storage.get('view3dQ', null).preset === 'high' && KOS.Storage.get('view3dStep', null).to === 'med'), 'session 1: a step to med is noted, view3dQ still high');
      await a.page.evaluate(() => KOS.View3D.noteStep('med'));
      ok(await a.page.evaluate(() => KOS.Storage.get('view3dQ', null).preset === 'high'), 'session 1 again: the same session never makes it permanent');
      const b = await openH(ctx, '#perf=3', null);
      ok(await b.page.evaluate(() => KOS.View3D.quality() === 'high'), 'session 2 starts at high before it steps');
      await b.page.evaluate(() => KOS.View3D.noteStep('med'));
      ok(await b.page.evaluate(() => { const q = KOS.Storage.get('view3dQ', null); return q.preset === 'med' && KOS.Storage.get('view3dStep', null) === null; }), 'session 2: the same step in a separate session is remembered (view3dQ = med)');
      const c4 = await openH(ctx, '#perf=3', null);
      ok(await c4.page.evaluate(() => KOS.View3D.quality() === 'med'), 'session 3 starts at med');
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
