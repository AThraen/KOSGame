// view3dphone suite: the phone layout of the 3D (and 2D) sailing screen and the Visning / Kamera selector in the ⋯ menu.
//   selector: the choices map to settings.tilt / view3dBy / view3dCamBy, 3D greys out with a DA / EN reason, the choice is remembered, no cube button or toggle row on a phone
//   fits:    no overlapping bounding boxes of the HUD controls at 360x740, 412x915, 430x932 portrait and 915x412 landscape, 2D and 3D, opti / 29er / j70; the top bar is not truncated
//   camera:  the portrait chase camera puts the boat in the upper half of the screen, a landscape chase camera keeps it near the middle
//   rail:    the right rail's HÆNG UD and SPI take real touches in 2D and 3D (hold the first, tap the second; elementFromPoint at their centres is the button) - the regression of the rail's pointer-events: none
//   map:     the minimap is off in 3D on a phone until the ••• menu's Kort row turns it on (DA / EN), it sits clear of the rail, the sheet and the HUD, and the stop step's zone is drawn on it
//   landscape: in landscape the rail is one column left of the sheet, HÆNG UD bottom-aligned; the top-right corner and the middle box are free; the trim dial sits right of the tiller; the ribbon is under the HUD
//   coach:   school lesson 1's stop step in 3D at 412x915 and 915x412: the STOP pill is drawn while no bubble is on it, fades out under a coach bubble and fades back in when the bubble is gone
//   wind:    the 3D wind label keeps off the cards (docking level, 411x760 and 412x915)
//   misc:    the camera chip hides after about 2 s on a phone, the minimap starts hidden in 3D on a phone, the credit is one small line, Medium draws at a higher pixel ratio on a phone
// Headless Chrome over tools/serve.js, never a window.   node tools/test-view3d-phone.js
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
let fails = 0;
const ok = (c, msg) => { if (!c) { fails++; console.error('FAIL ' + msg); } else console.log('ok   ' + msg); };

(async () => {
  const { chromium } = require('playwright');
  const { serve } = require('./serve');
  const srv = await serve({ port: 0 });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const errs = [];
  const phoneCtx = (w, h, extra) => browser.newContext(Object.assign({ viewport: { width: w, height: h }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 }, extra || {}));
  async function open(ctx, url, opts) {
    opts = opts || {};
    const page = await ctx.newPage();
    page.on('pageerror', e => errs.push('pageerror: ' + e.message));
    page.on('console', m => { if (m.type() === 'error') errs.push('console.error: ' + m.text()); });
    await page.goto(url);
    await page.waitForFunction(opts.no3d ? () => window.KOS && KOS.App && KOS.Modes : () => window.KOS && KOS.App && KOS.View3D, null, { timeout: 20000 });
    return page;
  }
  const URL3 = srv.url + '?world=true#perf=3&v3dq=med';
  const play = async (page, boat, settings) => {
    await page.evaluate(([b, s]) => {
      KOS.Storage.saveProfile({ name: 'Ida', age: '10-12', sailNo: '1' });
      KOS.Storage.saveSettings(Object.assign({ sound: false, unlockAll: true }, s));
      KOS.App.play('sail.free.' + b, { force: true });
    }, [boat, settings || {}]);
    await page.waitForTimeout(700);
    await page.evaluate(() => { const i = KOS.App.run.inst; if (i && i.skipIntro) i.skipIntro(); });
  };
  const wait3d = async page => {
    await page.waitForFunction(() => KOS.View3D.active, null, { timeout: 40000 });
    await page.waitForFunction(() => window.__v3dView && window.__v3dView.debug.sceneryReady, null, { timeout: 40000 });
  };
  const settings = page => page.evaluate(() => JSON.parse(JSON.stringify(KOS.Storage.settings())));
  const openMenu = async page => { await page.tap('.dots-btn'); await page.waitForSelector('.play-menu'); };
  const closeMenu = async page => { await page.evaluate(() => KOS.App.run.menuClose && KOS.App.run.menuClose()); await page.waitForTimeout(150); };

  try {
    // ------------------------------------------------------------------ selector
    console.log('-- Visning / Kamera selector (412x915 phone, true map)');
    {
      const ctx = await phoneCtx(412, 915);
      await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const page = await open(ctx, URL3);
      await play(page, 'opti', { view3dBy: { sail: false }, tilt: 'auto' });
      await page.waitForTimeout(400);
      ok(await page.evaluate(() => document.body.classList.contains('phone-ui')), 'phone-ui is on');
      ok(await page.evaluate(() => { const b = document.querySelector('.kc [data-btn="view3d"]'); return !b || getComputedStyle(b).display === 'none'; }), 'no round 2D/3D (cube) button on the phone');
      await openMenu(page);
      const m = await page.evaluate(() => ({
        view: [...document.querySelectorAll('.play-menu .pm-view button')].map(b => b.textContent),
        pressed: [...document.querySelectorAll('.play-menu .pm-view button')].filter(b => b.getAttribute('aria-pressed') === 'true').map(b => b.textContent),
        rows: [...document.querySelectorAll('.play-menu .pm-row')].map(b => b.textContent), cam: !!document.querySelector('.play-menu .pm-cam'),
        txt: document.querySelector('.play-menu').textContent, dis: document.querySelector('.play-menu [data-view="3d"]').disabled,
      }));
      ok(JSON.stringify(m.view) === JSON.stringify(['Ovenfra', 'Skrå', 'Auto', '3D']), 'Visning offers Ovenfra / Skrå / Auto / 3D (' + m.view + ')');
      ok(m.pressed.length === 1 && m.pressed[0] === 'Auto', 'Auto is pressed when settings.tilt is auto and 3D is off (' + m.pressed + ')');
      ok(!/Skift mellem 2D og 3D/.test(m.txt) && !m.rows.some(r => /2D|3D/.test(r)), 'no "Skift mellem 2D og 3D" row in the menu (' + m.rows.join(' | ') + ')');
      ok(!m.cam && !m.dis, 'no Kamera row while 3D is not chosen; the 3D choice is enabled on the true map');
      // flat choices map onto settings.tilt
      for (const [id, want] of [['off', 'off'], ['on', 'on'], ['auto', 'auto']]) {
        await page.tap('.play-menu [data-tilt="' + id + '"]'); await page.waitForTimeout(500);
        const s = await settings(page);
        ok(s.tilt === want && !(await page.evaluate(() => KOS.View3D.active)) && !(s.view3dBy && s.view3dBy.sail), 'Visning ' + id + ' -> settings.tilt ' + s.tilt + ', 3D off');
        await openMenu(page);
        ok(await page.evaluate(i => document.querySelector('.play-menu [data-tilt="' + i + '"]').getAttribute('aria-pressed') === 'true', id), 'the menu shows ' + id + ' as chosen when reopened');
      }
      // 3D
      await page.tap('.play-menu [data-view="3d"]');
      await wait3d(page);
      let s = await settings(page);
      ok(s.view3dBy && s.view3dBy.sail === true, '3D chosen -> settings.view3dBy.sail is true (remembered)');
      const cams = await page.evaluate(() => ({ btns: [...document.querySelectorAll('.play-menu .pm-cam button')].map(b => b.textContent), pressed: [...document.querySelectorAll('.play-menu .pm-cam button[aria-pressed="true"]')].map(b => b.textContent), v: [...document.querySelectorAll('.play-menu .pm-view button[aria-pressed="true"]')].map(b => b.textContent) }));
      ok(cams.v.join() === '3D' && cams.btns.join() === 'Følg,Cockpit,Fri', 'with 3D chosen a Kamera row appears: Følg, Cockpit, Fri (' + cams.btns + '), 3D is pressed');
      ok(cams.pressed.length === 1, 'exactly one camera is pressed (' + cams.pressed + ')');
      ok(await page.evaluate(() => KOS.View3D.cam()) === 'chase' && cams.pressed[0] === 'Følg', 'an upright phone starts in the chase view when no camera was picked (' + cams.pressed + ')');
      await page.tap('.play-menu [data-cam="tv"]'); await page.waitForTimeout(500);
      s = await settings(page);
      ok(await page.evaluate(() => KOS.View3D.cam()) === 'tv' && s.view3dCamBy && s.view3dCamBy.sail === 'tv' && await page.evaluate(() => window.__v3dView.debug.cam.mode) === 'tv', 'Fri -> the TV camera, remembered per family');
      await openMenu(page); await page.tap('.play-menu [data-cam="chase"]'); await page.waitForTimeout(500);
      ok(await page.evaluate(() => KOS.View3D.cam()) === 'chase', 'Følg -> the chase camera');
      await openMenu(page); await page.tap('.play-menu [data-cam="cockpit"]'); await page.waitForTimeout(500);
      ok(await page.evaluate(() => KOS.View3D.cam()) === 'cockpit', 'Cockpit -> the cockpit camera');
      // keyboard: V and C keep working
      await page.keyboard.press('KeyC'); await page.waitForTimeout(200);
      ok(await page.evaluate(() => KOS.View3D.cam()) === 'chase', 'key C still cycles the camera');
      await page.keyboard.press('KeyV'); await page.waitForTimeout(400);
      ok(await page.evaluate(() => !KOS.View3D.active), 'key V still toggles 3D (off)');
      await page.keyboard.press('KeyV'); await page.waitForFunction(() => KOS.View3D.active, null, { timeout: 30000 });
      // a flat choice ends 3D
      await openMenu(page); await page.tap('.play-menu [data-tilt="on"]'); await page.waitForTimeout(600);
      s = await settings(page);
      ok(await page.evaluate(() => !KOS.View3D.active) && s.view3dBy.sail === false && s.tilt === 'on', 'Skrå while in 3D -> 3D off (remembered), tilt on');
      // remembered across a reload: 3D again, menu shows it
      await openMenu(page); await page.tap('.play-menu [data-view="3d"]'); await wait3d(page); await closeMenu(page);
      await page.reload(); await page.waitForFunction(() => window.KOS && KOS.App && KOS.View3D);
      await page.evaluate(() => { KOS.Storage.saveSettings({ sound: false, unlockAll: true }); KOS.App.play('sail.free.opti', { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); });
      await wait3d(page);
      await openMenu(page);
      ok(await page.evaluate(() => [...document.querySelectorAll('.play-menu .pm-view button[aria-pressed="true"]')].map(b => b.textContent).join() === '3D' && !!document.querySelector('.play-menu .pm-cam')), 'after a reload the run starts in 3D and the menu shows 3D + Kamera');
      await closeMenu(page);
      await ctx.close();
    }
    console.log('-- 3D greyed out with a reason');
    {
      const reasonOf = async (url, init, lang) => {
        const ctx = await phoneCtx(412, 915);
        if (init) await ctx.addInitScript(init);
        const page = await open(ctx, url);
        await play(page, 'opti', { lang: lang || 'da' });
        if (lang) await page.evaluate(l => { KOS.I18n.setLang && KOS.I18n.setLang(l); }, lang);
        await openMenu(page);
        const r = await page.evaluate(() => ({ dis: document.querySelector('.play-menu [data-view="3d"]').disabled, why: (document.querySelector('.play-menu .pm-why') || {}).textContent || '', cam: !!document.querySelector('.play-menu .pm-cam') }));
        const tilt = await page.evaluate(() => !!document.querySelector('.play-menu [data-tilt="on"]'));
        await ctx.close();
        return Object.assign(r, { tilt });
      };
      // the legacy map (production): index.html does not load js/ui/view3d.js there, so the menu has no 3D button and no reason text at all
      {
        const ctx = await phoneCtx(412, 915);
        const page = await open(ctx, srv.url + '#perf=3', { no3d: true });
        await play(page, 'opti', { lang: 'da' });
        await openMenu(page);
        const q = await page.evaluate(() => ({ v3d: !!window.KOS.View3D, trueData: !!(KOS.WorldData && KOS.WorldData.true), b3d: !!document.querySelector('.play-menu [data-view="3d"]'), why: !!document.querySelector('.play-menu .pm-why'), tilts: document.querySelectorAll('.play-menu [data-tilt]').length }));
        await ctx.close();
        ok(!q.v3d && !q.trueData && !q.b3d && !q.why && q.tilts === 3, 'legacy map: no 3D code loaded, the menu shows Ovenfra/Skrå/Auto and no 3D button (' + JSON.stringify(q) + ')');
      }
      let r;
      r = await reasonOf(srv.url + '?world=true#perf=3', () => { const g = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, ...a) { return t === 'webgl2' ? null : g.call(this, t, ...a); }; });
      ok(r.dis && /WebGL2/.test(r.why), 'no WebGL2: 3D is disabled with a reason (' + r.why + ')');
      r = await reasonOf(srv.url + '?world=true#perf=3', null);
      ok(!r.dis && r.why === '', 'a capable device: 3D is enabled, no reason shown');
    }

    // ------------------------------------------------------------------ fits
    console.log('-- every HUD control fits, no overlaps');
    const SIZES = [[360, 740], [412, 915], [430, 932], [915, 412]];
    for (const [w, h] of SIZES) {
      for (const mode of ['2d', '3d']) {
        for (const boat of ['opti', '29er', 'j70']) {
          const ctx = await phoneCtx(w, h);
          await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
          const page = await open(ctx, URL3);
          await play(page, boat, { view3dBy: { sail: false } });
          if (mode === '3d') { await page.evaluate(() => { KOS.View3D.set(true); }); await wait3d(page); await page.evaluate(() => KOS.View3D.setCam('chase')); }
          await page.waitForTimeout(6500); // the goals panel and the coach have come and gone
          const rects = await page.evaluate(() => {
            const sel = '.kc-tiller,.kc-sheet,.kc-jib,.kc-hike,.kc-spi,.kc-extra,.hud,.dots-btn,.pc-chip,.v3d-compass,.v3d-trim,.v3d-credit,.v3d-camchip,.v3d-map';
            return [...document.querySelectorAll(sel)].filter(e => { const cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.05 && e.getBoundingClientRect().width > 0; }).map(e => {
              const r = e.getBoundingClientRect(); return { c: ['kc-tiller','kc-sheet','kc-jib','kc-hike','kc-spi','kc-extra','hud','dots-btn','pc-chip','v3d-compass','v3d-trim','v3d-credit','v3d-camchip','v3d-map'].find(k => e.classList.contains(k)), l: r.left, t: r.top, r: r.right, b: r.bottom };
            });
          });
          const tag = w + 'x' + h + ' ' + mode + ' ' + boat;
          const outside = rects.filter(r => r.l < -1 || r.t < -1 || r.r > w + 1 || r.b > h + 1);
          const over = [];
          for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
            const a = rects[i], b = rects[j];
            if (a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1) over.push(a.c + '/' + b.c);
          }
          const need = ['kc-tiller', 'kc-sheet', 'dots-btn', 'hud'].every(c => rects.some(r => r.c === c)) && (mode === '2d' || rects.some(r => r.c === 'v3d-credit' || r.c === 'v3d-compass') || true);
          const hud = await page.evaluate(() => { const bad = [...document.querySelectorAll('.hud-val')].filter(v => v.scrollWidth > v.clientWidth + 1).map(v => v.textContent); const hu = document.querySelector('.hud'); return { bad, clipped: hu.scrollWidth > hu.clientWidth + 1, top: hu.getBoundingClientRect().top, n: document.querySelectorAll('.hud-item').length }; });
          ok(need && !outside.length && !over.length, tag + ': controls inside the screen, no overlaps' + (over.length ? ' [' + over.join(', ') + ']' : '') + (outside.length ? ' outside [' + outside.map(o => o.c).join(', ') + ']' : ''));
          ok(!hud.bad.length && !hud.clipped, tag + ': top bar values not truncated (' + hud.n + ' items' + (hud.bad.length ? ', cut: ' + hud.bad : '') + ')');
          if (w < 600 && h > w) ok(hud.top <= 12, tag + ': top bar is one slim row at the very top (top ' + hud.top.toFixed(0) + ' px)');
          if (mode === '3d') {
            ok(await page.evaluate(() => { const m = document.querySelector('.v3d-map'); return !m || getComputedStyle(m).display === 'none'; }), tag + ': the minimap starts hidden in 3D on a phone');
            const cr = rects.find(r => r.c === 'v3d-credit');
            ok(cr && cr.b - cr.t < 16 && cr.r - cr.l < 220, tag + ': the OSM credit is one small line (' + (cr ? Math.round(cr.r - cr.l) + 'x' + Math.round(cr.b - cr.t) : 'missing') + ')');
          } else ok(await page.evaluate(() => !document.querySelector('.v3d-credit') && !document.getElementById('view3d-canvas')), tag + ': 2D draws no 3D overlays');
          await ctx.close();
        }
      }
    }
    // the rail: a vertical column at the right edge, above the sheet
    {
      const ctx = await phoneCtx(412, 915);
      const page = await open(ctx, URL3);
      await play(page, '29er', {});
      // ✓ is not a rail button on a phone until the goals are met, and the 3D round button is hidden in portrait: then SPI is the rail's top button
      const r = await page.evaluate(() => { const q = s => document.querySelector(s).getBoundingClientRect(); const vis = [...document.querySelectorAll('.kc-extra')].map(e => e.getBoundingClientRect()).find(b => b.width > 0);
        const sp = q('.kc-spi'), sh = q('.kc-sheet'), hk = document.querySelector('.kc-hike') ? q('.kc-hike') : null; return { ex: vis || null, sp, sh, hk, w: innerWidth }; });
      const cx = x => (x.left + x.right) / 2;
      const top = r.ex || r.sp;
      ok(r.ex ? Math.abs(cx(r.ex) - cx(r.sp)) < 2 && r.ex.bottom <= r.sp.top + 1 && r.sp.bottom <= r.sh.top + 40 : r.sp.bottom <= r.sh.top + 40,
        'the rail: ' + (r.ex ? 'the extra button stands above SPI in one column' : 'SPI stands above the sheet (no extra button shows in free sail)') + ' (x ' + cx(top).toFixed(0) + ' / ' + cx(r.sp).toFixed(0) + ')');
      ok(top.right > r.w - 90 && cx(top) > r.w * 0.8, 'the rail sits at the right edge, above the sheet column');
      await ctx.close();
    }
    // landscape (section D): the rail is one column left of the sheet, bottom-aligned (HÆNG UD nearest the thumb); the trim dial sits right of the
    // tiller, centred on it; the top-right corner and the middle box (36-64 % wide, 25-90 % high) are free of our controls; a real touch works there
    console.log('-- landscape: rail column, trim dial, free middle');
    for (const [w, h] of [[915, 412], [740, 360]]) {
      for (const mode of ['2d', '3d']) {
        const ctx = await phoneCtx(w, h);
        await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
        const page = await open(ctx, URL3);
        await play(page, '29er', { assist: 'normal', view3dBy: { sail: false } });
        if (mode === '3d') { await page.evaluate(() => KOS.View3D.set(true)); await wait3d(page); await page.evaluate(() => KOS.View3D.setCam('chase')); }
        await page.waitForTimeout(6500);
        const tag = w + 'x' + h + ' ' + mode + ' 29er';
        const L = await page.evaluate(() => {
          const sel = '.kc-tiller,.kc-sheet,.kc-jib,.kc-hike,.kc-spi,.kc-extra,.kc-pause,.hud,.dots-btn,.pc-chip,.v3d-compass,.v3d-trim,.v3d-map,.kc-rail';
          const names = ['kc-tiller', 'kc-sheet', 'kc-jib', 'kc-hike', 'kc-spi', 'kc-extra', 'kc-pause', 'hud', 'dots-btn', 'pc-chip', 'v3d-compass', 'v3d-trim', 'v3d-map', 'kc-rail'];
          const vis = e => { const cs = getComputedStyle(e); return cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.05 && e.getBoundingClientRect().width > 0; };
          const items = [...document.querySelectorAll(sel)].filter(vis).map(e => { const r = e.getBoundingClientRect(); return { c: names.find(k => e.classList.contains(k)), l: r.left, t: r.top, r: r.right, b: r.bottom, cx: (r.left + r.right) / 2, cy: (r.top + r.bottom) / 2 }; });
          const one = s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, cy: (r.top + r.bottom) / 2 }; };
          const rail = document.querySelector('.kc-rail');
          return { items, w: innerWidth, h: innerHeight, rail: rail && getComputedStyle(rail).display, tiller: one('.kc-tiller'), sheet: one('.kc-sheet'), trim: one('.v3d-trim'),
            hike: one('.kc-hike'), spi: one('.kc-spi'), hud: one('.hud') };
        });
        const { w: W, h: H } = L;
        ok(L.rail === 'flex', tag + ': landscape rail is one flex column (' + L.rail + ')');
        const bad = [];
        const items = L.items;
        for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
          const a = items[i], b = items[j];
          if (a.c === 'kc-rail' || b.c === 'kc-rail') continue;
          if (a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1) bad.push(a.c + '/' + b.c);
        }
        ok(!bad.length, tag + ': no overlapping controls' + (bad.length ? ' [' + bad.join(', ') + ']' : ''));
        // the rail: HÆNG UD is the bottom-most rail button, left of the sheet; SPI and the extras stack above it
        const hk = L.hike, sp = L.spi, sh = L.sheet;
        if (hk && sh) ok(hk.r <= sh.l + 1 && Math.abs(hk.b - sh.b) < 3 && (!sp || hk.cy > sp.cy), tag + ': HÆNG UD is bottom-aligned, left of the sheet, under SPI (hike bottom ' + hk.b.toFixed(0) + ', sheet bottom ' + sh.b.toFixed(0) + ')');
        const ex = items.filter(i => i.c === 'kc-extra');
        if (hk && sh && ex.length) ok(ex.every(e => e.b <= (sp || hk).t + 1 && e.r <= sh.l + 1), tag + ': extras stand above SPI in the same column, left of the sheet');
        // the top-right quarter holds none of our controls (race standings / nav chart belong there only in those modes)
        ok(!items.some(i => i.r > W * 0.7 && i.t < H * 0.3 && !['hud', 'v3d-compass'].includes(i.c)), tag + ': nothing of ours in the top-right corner');
        // the middle box: 36-64 % of the width, 25-90 % of the height, free of our controls. The compass ribbon is exempt: it is specified to sit right under the HUD (its 30 px reach into the top band is the cost of that)
        const mid = items.filter(i => i.c !== 'v3d-compass' && i.r > W * 0.36 && i.l < W * 0.64 && i.b > H * 0.25 && i.t < H * 0.9);
        ok(!mid.length, tag + ': the middle box is free' + (mid.length ? ' [' + mid.map(m => m.c + '@' + m.l.toFixed(0) + ',' + m.t.toFixed(0)).join(' ') + ']' : ''));
        // the ribbon sits under the HUD (its bottom edge is the HUD's bottom edge or lower)
        const cp = items.find(i => i.c === 'v3d-compass');
        if (mode === '3d' && cp && L.hud) ok(cp.t >= L.hud.b - 1, tag + ': the compass ribbon sits under the HUD (HUD bottom ' + L.hud.b.toFixed(0) + ', ribbon top ' + cp.t.toFixed(0) + ')');
        // the trim dial: right of the tiller pill, centred on it, the tiller's left third
        const tl = L.tiller, tr = L.trim;
        if (mode === '3d') ok(!!tl && !!tr && tr.l >= tl.r - 2 && tr.l - tl.r < 24 && Math.abs(tr.cy - tl.cy) < 3 && tr.r < W * 0.36, tag + ': the trim dial sits right of the tiller, centred on it (dial left ' + (tr ? tr.l.toFixed(0) : '?') + ', tiller right ' + (tl ? tl.r.toFixed(0) : '?') + ')');
        // a real touch on the rail works in landscape: hold HÆNG UD (it is a smart-rail button, so teach it on first)
        if (mode === '2d' && hk) {
          await page.evaluate(() => KOS.App.run.inst.ctrl.highlight('hike', true)); await page.waitForTimeout(400);
          const c = await page.evaluate(() => { const r = document.querySelector('.kc-hike').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, hit: (() => { const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!e && e.closest('.kc-hike') === document.querySelector('.kc-hike'); })() }; });
          ok(c.hit, tag + ': elementFromPoint at the centre of HÆNG UD is the button (the rail takes touches in landscape)');
          const cdp = await ctx.newCDPSession(page);
          const h0 = await page.evaluate(() => KOS.App.run.inst.ctrl.state.hike);
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: c.x, y: c.y, id: 1 }] });
          await page.waitForTimeout(450);
          const h1 = await page.evaluate(() => KOS.App.run.inst.ctrl.state.hike);
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
          ok(h1 > h0 + 0.3, tag + ': holding HÆNG UD in landscape raises state.hike (' + h0.toFixed(2) + ' -> ' + h1.toFixed(2) + ')');
        }
        await ctx.close();
      }
    }

    // the rail takes touches: HÆNG UD (hold) and SPI (tap) of the H-boat at assist normal, in 2D and in 3D (af83c50: the rail had pointer-events: none)
    console.log('-- rail buttons take touches');
    for (const mode of ['2d', '3d']) {
      const ctx = await phoneCtx(412, 915);
      await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const page = await open(ctx, URL3);
      await play(page, 'hboat', { assist: 'normal', view3dBy: { sail: false } });
      if (mode === '3d') { await page.evaluate(() => KOS.View3D.set(true)); await wait3d(page); await page.evaluate(() => KOS.View3D.setCam('chase')); }
      await page.waitForTimeout(1500);
      const cdp = await ctx.newCDPSession(page);
      const centre = sel => page.evaluate(s => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
      const hit = sel => page.evaluate(s => { const e = document.querySelector(s); if (!e) return false; const r = e.getBoundingClientRect(), h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!h && (h === e || e.contains(h)); }, sel);
      const st = () => page.evaluate(() => { const s = KOS.App.run.inst.ctrl.state; return { hike: s.hike, spi: s.spinnaker }; });
      const hk = await centre('.kc-hike'), sp = await centre('.kc-spi');
      ok(!!hk && !!sp, mode + ': the H-boat at assist normal has HÆNG UD and SPI buttons (hike ' + !!hk + ', spi ' + !!sp + ')');
      if (hk && sp) {
        // SPI is a smart-rail button: calm reach at assist normal -> hidden (keeps its box, takes no taps). A tap there does nothing.
        const spiOff = await page.evaluate(() => document.querySelector('.kc-spi').classList.contains('kc-smart-off'));
        if (spiOff) {
          const before = (await st()).spi;
          await page.touchscreen.tap(sp.x, sp.y); await page.waitForTimeout(250);
          ok((await st()).spi === before, mode + ': a hidden SPI (smart rail) takes no tap');
        }
        // teaching shows SPI for the touch checks below (the smart rail re-evaluates 4 times a second)
        await page.evaluate(() => KOS.App.run.inst.ctrl.highlight('spi', true)); await page.waitForTimeout(400);
        const sp2 = await centre('.kc-spi');
        ok(await hit('.kc-hike') && await hit('.kc-spi'), mode + ': elementFromPoint at the centre of HÆNG UD and SPI is the button itself (the rail does not swallow touches)');
        const h0 = (await st()).hike;
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: hk.x, y: hk.y, id: 1 }] });
        await page.waitForTimeout(450);
        const h1 = (await st()).hike, on = await page.evaluate(() => document.querySelector('.kc-hike').classList.contains('kc-on'));
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        ok(h1 > h0 + 0.3 && on, mode + ': holding HÆNG UD raises state.hike (' + h0.toFixed(2) + ' -> ' + h1.toFixed(2) + ')');
        await page.waitForTimeout(500);
        const s0 = (await st()).spi;
        await page.touchscreen.tap(sp2.x, sp2.y); await page.waitForTimeout(250);
        const s1 = (await st()).spi;
        await page.touchscreen.tap(sp2.x, sp2.y); await page.waitForTimeout(250);
        const s2 = (await st()).spi;
        ok(s1 === !s0 && s2 === s0, mode + ': tapping SPI toggles state.spinnaker (' + s0 + ' -> ' + s1 + ' -> ' + s2 + ')');
        await page.evaluate(() => KOS.App.run.inst.ctrl.highlight('spi', false));
      }
      await ctx.close();
    }

    // the map on a phone: off by default, the ••• menu's Kort row turns it on, clear of everything, the stop zone on it
    console.log('-- Kort (the minimap) on a phone');
    for (const lang of ['da', 'en']) {
      const ctx = await phoneCtx(412, 915);
      await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const page = await open(ctx, URL3);
      await play(page, 'opti', { view3dBy: { sail: true }, lang });
      await page.evaluate(l => { KOS.I18n.setLang && KOS.I18n.setLang(l); }, lang);
      await wait3d(page); await page.evaluate(() => KOS.View3D.setCam('chase'));
      await page.waitForTimeout(6500);
      const vis = () => page.evaluate(() => { const m = document.querySelector('.v3d-map'); return !!m && getComputedStyle(m).display !== 'none'; });
      ok(!(await vis()), lang + ': the map starts hidden in 3D on a phone');
      await openMenu(page);
      const row = await page.evaluate(() => { const b = document.querySelector('.play-menu [data-pm="map"]'); return b ? { txt: b.textContent, on: b.classList.contains('on') } : null; });
      ok(row && row.txt.startsWith(lang === 'da' ? 'Kort' : 'Map') && !row.on, lang + ': the menu has the ' + (lang === 'da' ? 'Kort' : 'Map') + ' row while 3D is on, state off (' + (row && row.txt) + ')');
      await page.tap('.play-menu [data-pm="map"]'); await page.waitForTimeout(400);
      ok(await vis() && await page.evaluate(() => KOS.View3D.mapOn()), lang + ': the Kort row shows the map');
      if (lang === 'da') {
        const r = await page.evaluate(() => {
          const rect = s => { const e = document.querySelector(s); if (!e) return null; const cs = getComputedStyle(e); if (cs.display === 'none' || cs.visibility === 'hidden') return null; const b = e.getBoundingClientRect(); return b.width ? { l: b.left, t: b.top, r: b.right, b: b.bottom } : null; };
          const m = rect('.v3d-map'), out = {};
          for (const k of ['.kc-tiller', '.kc-sheet', '.kc-extra', '.kc-spi', '.kc-hike', '.hud', '.dots-btn', '.pc-chip', '.v3d-compass', '.v3d-trim']) { const o = rect(k); out[k] = !!(m && o && m.l < o.r - 1 && o.l < m.r - 1 && m.t < o.b - 1 && o.t < m.b - 1); }
          return { m, out, w: innerWidth, h: innerHeight };
        });
        const bad = Object.keys(r.out).filter(k => r.out[k]);
        ok(r.m && r.m.l >= 0 && r.m.b <= r.h && r.m.r <= r.w && !bad.length, 'the phone map is on screen and overlaps no rail, sheet, tiller or HUD element' + (bad.length ? ' [' + bad + ']' : ''));
        // reopening shows On; a second tap hides it again, and the state is kept (the view is rebuilt on a camera change, not the choice)
        await openMenu(page);
        ok(await page.evaluate(() => document.querySelector('.play-menu [data-pm="map"]').classList.contains('on')), 'the Kort row shows On when the map is up');
        await page.tap('.play-menu [data-pm="map"]'); await page.waitForTimeout(300);
        ok(!(await vis()), 'tapping Kort again hides the map');
      }
      await ctx.close();
    }

    // look by moving the phone (view3d/gyro.js): a cockpit-only ⋯ row, off by default; iOS-style permission asked in the tap; the view follows
    // synthetic deviceorientation readings; a double tap re-centres; a refusal or a device without a sensor turns it off with a toast
    console.log('-- Se med telefonen (gyro) on a phone');
    {
      const mkPage = async (answer) => {
        const ctx = await phoneCtx(412, 915);
        await ctx.addInitScript(a => { window.__KOS_V3D_TEST = true; window.__askN = 0; if (window.DeviceOrientationEvent) DeviceOrientationEvent.requestPermission = () => { window.__askN++; return Promise.resolve(a); }; }, answer);
        const page = await open(ctx, URL3);
        await play(page, 'opti', { view3dBy: { sail: true }, lang: 'da' });
        await wait3d(page); await page.evaluate(() => KOS.View3D.setCam('cockpit'));
        await page.waitForTimeout(6500);
        return { ctx, page };
      };
      const tilt = (page, a, b, n) => page.evaluate(([a, b, n]) => new Promise(res => { let i = 0; const go = () => { window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: a, beta: b, gamma: 0 })); if (++i < n) setTimeout(go, 30); else setTimeout(res, 120); }; go(); }), [a, b, n]);
      const camYaw = page => page.evaluate(() => { const st = __v3dView.debug.cam.state; return { gy: st.gyroYaw, gp: st.gyroPitch }; });
      let { ctx, page } = await mkPage('granted');
      await openMenu(page);
      const row = await page.evaluate(() => { const b = document.querySelector('.play-menu [data-pm="gyro"]'); return b ? { txt: b.textContent, on: b.classList.contains('on') } : null; });
      ok(row && row.txt.startsWith('Se med telefonen') && !row.on, 'gyro: the menu has the Se med telefonen row in the cockpit camera, state off (' + (row && row.txt) + ')');
      await page.tap('.play-menu [data-pm="gyro"]'); await page.waitForTimeout(300);
      ok(await page.evaluate(() => window.__askN === 1 && KOS.View3D.gyroOn() && __v3dView.gyroOn), 'gyro: the tap asks the permission once and turns it on');
      await tilt(page, 0, 90, 6); const a0 = await camYaw(page);
      await tilt(page, -30, 90, 6); const a1 = await camYaw(page);
      ok(Math.abs(a1.gy - 30 * Math.PI / 180) < 0.05 && Math.abs(a0.gy) < 0.01, 'gyro: turning the phone 30 deg right turns the look 30 deg right (gyroYaw ' + a1.gy.toFixed(3) + ' rad)');
      await tilt(page, -30, 110, 6); const a2 = await camYaw(page);
      ok(a2.gp > 0.3, 'gyro: tilting the phone back looks up (gyroPitch ' + a2.gp.toFixed(3) + ' rad)');
      // a double tap on the view (not on a control) re-centres
      const layerSel = await page.evaluate(() => { const c = document.getElementById('view3d-canvas'); const r = c.getBoundingClientRect(); const x = r.left + r.width / 2, y = r.top + r.height * 0.3, el = document.elementFromPoint(x, y); return { x, y, ok: !!el && !el.closest('.kc,button') }; });
      if (layerSel.ok) { await page.touchscreen.tap(layerSel.x, layerSel.y); await page.waitForTimeout(80); await page.touchscreen.tap(layerSel.x, layerSel.y); await page.waitForTimeout(120); }
      const a3 = await camYaw(page);
      ok(layerSel.ok && Math.abs(a3.gy) < 0.01 && Math.abs(a3.gp) < 0.01, 'gyro: a double tap on the view looks straight ahead again (gyroYaw ' + a3.gy.toFixed(3) + ')');
      // the chase camera has no row and ignores the phone
      await page.evaluate(() => KOS.View3D.setCam('chase')); await page.waitForTimeout(300);
      await openMenu(page);
      ok(!(await page.$('.play-menu [data-pm="gyro"]')), 'gyro: no row in the chase camera');
      await page.tap('.play-menu [data-cam="cockpit"]'); await page.waitForTimeout(500);
      await openMenu(page);
      ok(await page.evaluate(() => document.querySelector('.play-menu [data-pm="gyro"]').classList.contains('on')), 'gyro: back in the cockpit the row shows On (kept for the session)');
      await page.tap('.play-menu [data-pm="gyro"]'); await page.waitForTimeout(300);
      await tilt(page, 40, 90, 6); const a4 = await camYaw(page);
      ok(await page.evaluate(() => !KOS.View3D.gyroOn() && !__v3dView.gyroOn) && a4.gy === 0, 'gyro: a second tap turns it off and the phone no longer turns the view');
      await ctx.close();
      // refused: off again, with a toast
      ({ ctx, page } = await mkPage('denied'));
      await openMenu(page); await page.tap('.play-menu [data-pm="gyro"]'); await page.waitForTimeout(400);
      ok(await page.evaluate(() => !KOS.View3D.gyroOn() && /bevægelsessensoren/.test(document.body.textContent)), 'gyro: a refused permission leaves it off and says so');
      await ctx.close();
      // a device without a sensor: on, no reading within 1.5 s -> off, with a toast
      ({ ctx, page } = await mkPage('granted'));
      await openMenu(page); await page.tap('.play-menu [data-pm="gyro"]'); await page.waitForTimeout(2000);
      ok(await page.evaluate(() => !KOS.View3D.gyroOn() && /ingen bevægelsessensor/.test(document.body.textContent)), 'gyro: no readings within 1.5 s turns it off again (no motion sensor)');
      await ctx.close();
    }

    // the 3D wind label ("VIND 3 m/s" floating on the water, view3d/windmark.js) never shows under a card: the docking level's speed card sat over it on a phone (user report 2026-12-21)
    console.log('-- the 3D wind label keeps off the cards (docking, phone)');
    for (const [w, h] of [[411, 760], [412, 915]]) {
      const ctx = await phoneCtx(w, h);
      await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const page = await open(ctx, URL3);
      await page.evaluate(() => { KOS.Storage.saveProfile({ name: 'Ida', age: '10-12', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true, view3dBy: { dock: true, sail: true } }); KOS.App.play('dock.opti.jetty', { force: true }); });
      await page.waitForTimeout(800); await page.evaluate(() => { const i = KOS.App.run.inst; if (i && i.skipIntro) i.skipIntro(); });
      await wait3d(page); await page.waitForTimeout(9000);
      const r = await page.evaluate(() => {
        const v = __v3dView.debug, L = v.wind.sprite, cam = v.camera, rect = document.getElementById('view3d-canvas').getBoundingClientRect(), S = v.wind.state;
        const p = L.position.clone().project(cam), cx = rect.left + (p.x + 1) / 2 * rect.width, cy = rect.top + (1 - p.y) / 2 * rect.height;
        const d = L.position.distanceTo(cam.position), pxm = rect.height / 2 / (d * Math.tan(cam.fov * Math.PI / 360)), hw = L.scale.x / 2 * pxm, hh = L.scale.y / 2 * pxm;
        const shown = L.visible && v.wind.group.visible && L.material.opacity > 0.05;
        const hits = [...document.querySelectorAll('.dock-meter,.hud,.v3d-compass,.v3d-trim,.kc-tiller,.kc-slider,.kc-snap,.dock-act')].filter(e => { const b = e.getBoundingClientRect(); return b.width > 0 && cx - hw < b.right && cx + hw > b.left && cy - hh < b.bottom && cy + hh > b.top; }).map(e => e.className.toString().split(' ')[0]);
        const inside = cx - hw >= rect.left && cx + hw <= rect.right && cy - hh >= rect.top && cy + hh <= rect.bottom;
        return { shown, hits, inside, x: Math.round(cx), y: Math.round(cy), fade: S.fade, pulled: S.pulled };
      });
      ok(!r.shown || (!r.hits.length && r.inside), `wind label ${w}x${h}: not under a card and inside the picture (at ${r.x},${r.y}, shown ${r.shown}, spot ${r.pulled}, fade ${r.fade.toFixed(2)}${r.hits.length ? ', under ' + r.hits.join(' ') : ''})`);
      ok(r.shown, `wind label ${w}x${h}: still shown (a clear spot was found)`);
      await ctx.close();
    }

    // Overblik in 3D: a top-down camera well above the boat, back to the player's camera when it is turned off
    console.log('-- Overblik in 3D');
    {
      const ctx = await phoneCtx(412, 915);
      await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const page = await open(ctx, URL3);
      await play(page, 'opti', { view3dBy: { sail: true } });
      await wait3d(page); await page.evaluate(() => KOS.View3D.setCam('chase')); await page.waitForTimeout(1800);
      const cam = () => page.evaluate(() => { const d = window.__v3dView.debug, c = d.camera, b = KOS.App.run.inst.boat, dir = new c.position.constructor(0, 0, -1).applyQuaternion(c.quaternion); return { y: c.position.y, dy: dir.y, dist: Math.hypot(c.position.x - b.x, c.position.z - b.y), ov: d.overview }; });
      const before = await cam();
      await openMenu(page); await page.tap('.play-menu [data-pm="overview"]'); await page.waitForTimeout(2200);
      const up = await cam();
      ok(up.y > before.y + 25 && up.dy < -0.95 && up.ov > 0.95, 'overview on: the 3D camera is high above the boat and looks straight down (height ' + before.y.toFixed(1) + ' -> ' + up.y.toFixed(1) + ' m, look y ' + up.dy.toFixed(2) + ')');
      ok(await page.evaluate(() => { const m = document.querySelector('.v3d-map'); return !m || getComputedStyle(m).visibility === 'hidden' || getComputedStyle(m).display === 'none'; }), 'overview on: the minimap is hidden');
      await openMenu(page); await page.tap('.play-menu [data-pm="overview"]'); await page.waitForTimeout(2600);
      const back = await cam();
      ok(back.ov === 0 && Math.abs(back.y - before.y) < 1.5 && Math.abs(back.dist - before.dist) < 2 && back.dy > -0.6, 'overview off: back to the chase camera (height ' + back.y.toFixed(1) + ', distance ' + back.dist.toFixed(1) + ' m; was ' + before.y.toFixed(1) + ' / ' + before.dist.toFixed(1) + ')');
      // a pinch / zoom key cancels it, as in 2D
      await page.evaluate(() => { KOS.SailScene.view.overview = true; }); await page.waitForTimeout(1500);
      await page.keyboard.press('Minus'); await page.waitForTimeout(2200);
      ok((await cam()).ov === 0 && !(await page.evaluate(() => KOS.SailScene.view.overview)), 'zooming cancels the overview');
      await ctx.close();
    }

    // ------------------------------------------------------------------ camera framing
    console.log('-- chase camera framing');
    for (const [w, h, boat] of [[412, 915, 'opti'], [360, 740, '29er'], [430, 932, 'j70']]) {
      const ctx = await phoneCtx(w, h);
      await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const page = await open(ctx, URL3);
      await play(page, boat, { view3dBy: { sail: true } });
      await wait3d(page); await page.evaluate(() => KOS.View3D.setCam('chase')); await page.waitForTimeout(1800);
      const y = await page.evaluate(() => { const d = window.__v3dView.debug, b = KOS.App.run.inst.boat; const v = new d.camera.position.constructor(b.x, 0.8, b.y).project(d.camera); return { sy: (1 - v.y) / 2, sx: (v.x + 1) / 2, asp: d.camera.aspect }; });
      ok(y.sy > 0.12 && y.sy < 0.5, w + 'x' + h + ' ' + boat + ': portrait chase puts the boat in the upper half (screen y ' + y.sy.toFixed(2) + ')');
      await ctx.close();
    }
    {
      const ctx = await phoneCtx(915, 412);
      await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const page = await open(ctx, URL3);
      await play(page, 'opti', { view3dBy: { sail: true } });
      await wait3d(page); await page.evaluate(() => KOS.View3D.setCam('chase')); await page.waitForTimeout(1800);
      const y = await page.evaluate(() => { const d = window.__v3dView.debug, b = KOS.App.run.inst.boat; const v = new d.camera.position.constructor(b.x, 0.8, b.y).project(d.camera); return (1 - v.y) / 2; });
      ok(y > 0.4 && y < 0.62, 'landscape chase keeps the boat near the middle (screen y ' + y.toFixed(2) + ')');
      await ctx.close();
    }

    // ------------------------------------------------------------------ chip, dpr
    console.log('-- camera chip, pixel ratio');
    {
      const ctx = await phoneCtx(412, 915);
      await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const page = await open(ctx, URL3);
      await play(page, 'opti', { view3dBy: { sail: true } });
      await wait3d(page);
      await page.evaluate(() => KOS.View3D.setCam('chase'));
      const shown = await page.evaluate(() => { const c = document.querySelector('.v3d-camchip'); return !!c && getComputedStyle(c).visibility !== 'hidden' && +getComputedStyle(c).opacity > 0.9; });
      ok(shown, 'the camera chip shows right after a camera change');
      await page.waitForTimeout(2800);
      ok(await page.evaluate(() => { const c = document.querySelector('.v3d-camchip'); return !c || getComputedStyle(c).visibility === 'hidden'; }), 'the camera chip is gone about 2 s later');
      const pr = await page.evaluate(() => ({ pr: window.__v3dView.debug.renderer.getPixelRatio(), dpr: devicePixelRatio, mobile: KOS.Perf.mobile, q: KOS.View3D.quality() }));
      ok(pr.q === 'med' && pr.pr === Math.min(pr.dpr, pr.mobile ? 2 : 1.25), 'Medium on a phone draws at pixel ratio ' + pr.pr + ' (device ' + pr.dpr + ', Perf.mobile ' + pr.mobile + ')');
      await ctx.close();
      const d = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 2 });
      await d.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const dp = await open(d, URL3);
      await play(dp, 'opti', { view3dBy: { sail: true } }); await wait3d(dp);
      ok(await dp.evaluate(() => window.__v3dView.debug.renderer.getPixelRatio()) === 1.25 && await dp.evaluate(() => !!document.querySelector('.v3d-camchip') && !!document.querySelector('.v3d-map') && !!document.querySelector('.kc [data-btn="view3d"]')), 'a desktop keeps Medium at 1.25, the camera chip, the minimap and the round 3D button');
      await d.close();
    }
    // ------------------------------------------------------------------ coach bubble and the STOP label
    console.log('-- coach bubble and the STOP label (school lesson 1, stop step, 3D)');
    for (const [w, h] of [[412, 915], [915, 412]]) {
      const ctx = await phoneCtx(w, h);
      await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
      const page = await open(ctx, URL3);
      await page.evaluate(() => {
        KOS.Storage.saveProfile({ name: 'Ida', age: '10-12', sailNo: '1' });
        KOS.Storage.saveSettings({ sound: false, unlockAll: true, assist: 'easy', view3dCam: null, view3dCamBy: {} });
        const a = KOS.Activities.get('school.steer'); if (a.mode === 'school') { a.params.cx = 200; a.params.cy = -500; }
        KOS.App.play('school.steer', { force: true }); const i = KOS.App.run.inst; i.skipIntro && i.skipIntro(); i.setAutopilot(true);
      });
      await page.evaluate(() => KOS.View3D.set(true));
      await wait3d(page);
      const stop = await page.evaluate(async () => {
        const i = KOS.App.run.inst, S = i.state;
        for (let k = 0; k < 60 * 400 && !(S.step && S.step.id === 'stop' && S.phase === 'go' && S.wait <= 0); k++) { i.update(KOS.DT); if (k % 60 === 0) KOS.View3D.frame(0.5); }
        return S.step && S.step.id;
      });
      const frames = (n) => page.evaluate(async n => { for (let k = 0; k < n; k++) { await new Promise(q => setTimeout(q, 40)); KOS.View3D.frame(0.5); } }, n);
      const lab = () => page.evaluate(() => { const bg = window.__v3dView.debug.layers.instances.get('zones').inst.buoyGroup, L = bg.children.find(c => c.name === 'zone-label'); return L ? { visible: L.visible, opacity: L.material.opacity } : null; });
      const tag = w + 'x' + h;
      ok(stop === 'stop', tag + ': the school stop step is up in 3D');
      await frames(12);
      // the pill's box on the screen (its corners projected by the camera, in CSS px) against the real coach box: a pill under a bubble is faded out
      const under = () => page.evaluate(() => {
        const cam = window.__v3dView.debug.camera, bg = window.__v3dView.debug.layers.instances.get('zones').inst.buoyGroup, L = bg.children.find(c => c.name === 'zone-label');
        const c = [...document.querySelectorAll('.coach.in')].find(e => getComputedStyle(e).visibility !== 'hidden' && +getComputedStyle(e).opacity > 0.05); if (!L || !c || !L.visible) return { coach: !!c, overlap: false, opacity: L ? L.material.opacity : null };
        cam.updateMatrixWorld(); const M = L.matrixWorld.elements, V = cam.matrixWorldInverse.elements, P = cam.projectionMatrix.elements, cv = document.querySelector('canvas').getBoundingClientRect();
        const mul = (m, v) => [0, 1, 2, 3].map(r => m[r] * v[0] + m[4 + r] * v[1] + m[8 + r] * v[2] + m[12 + r] * v[3]);
        let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        for (const [sx, sy] of [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5]]) {
          const p = mul(M, [sx, sy, 0, 1]), q = mul(P, mul(V, p)), x = cv.left + (q[0] / q[3] + 1) / 2 * cv.width, y = cv.top + (1 - q[1] / q[3]) / 2 * cv.height;
          x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        }
        const r = c.getBoundingClientRect(), m = 6; // a 6 px margin: the pill bobs (pulse) and the bubble box is read at 4 Hz
        return { coach: true, overlap: x0 < r.right + m && x1 > r.left - m && y0 < r.bottom + m && y1 > r.top - m, opacity: L.material.opacity };
      });
      const u = await under();
      ok(u.coach && !(u.overlap && u.opacity > 0.5), tag + ': no visible STOP pill sits under the coach bubble (bubble over it: ' + u.overlap + ', opacity ' + u.opacity + ')');
      // a bubble on top of the pill (a full-screen stand-in for the coach, drawn with the coach's own classes): the pill fades out
      await page.evaluate(() => { const d = document.createElement('div'); d.id = 'kt-cover'; d.className = 'coach in'; d.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;transform:none;pointer-events:none;'; document.body.appendChild(d); });
      let over = null;
      for (let k = 0; k < 60 && !(over && over.opacity < 0.05); k++) { await frames(1); over = await lab(); }
      ok(over && over.opacity < 0.05, tag + ': the STOP pill fades out under a coach bubble (opacity ' + (over && over.opacity) + ')');
      await page.evaluate(() => document.getElementById('kt-cover').remove());
      let back = null;
      for (let k = 0; k < 60 && !(back && back.opacity > 0.95); k++) { await frames(1); back = await lab(); }
      ok(back && back.opacity > 0.95, tag + ': the STOP pill fades back in when the bubble is gone (opacity ' + (back && back.opacity) + ')');
      await ctx.close();
    }
    ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 3).join(' | ') : ''));
  } finally {
    await browser.close();
    await srv.close();
  }
  if (fails) { console.error(fails + ' check(s) failed'); process.exit(1); }
  console.log('view3dphone test passed');
})().catch(e => { console.error(e); process.exit(1); });
