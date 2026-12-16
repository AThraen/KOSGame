// KØS SEJL — tools/true-walk.js  (headless Chrome, never a window)
// A walk-through of the TRUE map (?world=true) as a player on the test site would meet it.
//
//   node tools/true-walk.js                  both viewports (412x915 touch, 1280x800): hub, every area, every activity, the Julekalender elves
//   node tools/true-walk.js --only=<prefix>  activities whose id starts with <prefix> (hub, areas and elves still run)
//   node tools/true-walk.js --secs=3         seconds of play per activity (default 3)
//   node tools/true-walk.js --legacy         the same walk on the legacy map (comparison)
//   node tools/true-walk.js --no-acts        hub, areas and elves only
//
// Hub and areas: page errors, console errors, failed requests, KOS.World.misses (silent anchor fallbacks), the
// hub's pins and elves, every area screen.
// Activities: each id is played with KOS.App.play(id, {force: true}) on a fresh profile with everything unlocked, the intro is
// skipped, the start (.sc-go) is pressed, the mode's autopilot is switched on where it has one, the activity runs for --secs
// and is quit. Per activity it reports: page/console errors, a crashed mode, KOS.World.misses added, a start position that is
// outside every venue, on land (solid), or in water shallower than the boat's draft + 0.3 m, any {x, y} marks or targets
// (arrays of points in inst.debug / inst.state) that sit on land, and originFallback (racecourse: no origin fits).
// Julekalender (date override #god=1&date=2026-12-20, every door opened): every hidden hub elf is inside the hub viewport (an elf off the first view is panned to, as a swipe does),
// its centre is hit by the elf button itself (not a pin, badge, bar or label), and the rendered elves equal the visible ones.
// Exit code 1 when any check fails. Halloween (28 Oct) ids are walked in a second pass with that date.
const { chromium } = require('playwright');
const { serve } = require('./serve');

const ARGS = process.argv.slice(2);
const opt = (n, d) => { const a = ARGS.find(x => x.startsWith('--' + n + '=')); return a ? a.split('=')[1] : d; };
const flag = n => ARGS.includes('--' + n);
const ONLY = opt('only', '');
const SECS = +opt('secs', 3);
const WORLD = flag('legacy') ? 'legacy' : 'true';
const VIEWPORTS = [
  { name: '412x915 touch', w: 412, h: 915, mobile: true },
  { name: '1280x800', w: 1280, h: 800, mobile: false },
];
const DATES = ['2026-12-20', '2026-10-28'];

const problems = [];   // {where, text}
const report = [];     // one line per activity / check, for the summary
const log = (...a) => console.log(...a);
const bad = (where, text) => { problems.push({ where, text }); log('  FAIL ' + where + ': ' + text); };

async function newPage(browser, vp) {
  const ctx = await browser.newContext({
    viewport: { width: vp.w, height: vp.h }, deviceScaleFactor: 1,
    hasTouch: vp.mobile, isMobile: vp.mobile, serviceWorkers: 'block',
  });
  const page = await ctx.newPage();
  page.__errors = [];
  const rec = (kind, msg) => page.__errors.push(kind + ': ' + String(msg).slice(0, 400));
  page.on('console', m => { if (m.type() === 'error') rec('console.error', m.text()); });
  page.on('pageerror', e => rec('pageerror', (e && (e.stack || e.message)) || String(e)));
  page.on('requestfailed', r => { const f = r.failure(); if (f && /ERR_ABORTED/.test(f.errorText)) return; rec('requestfailed', r.url() + ' ' + (f ? f.errorText : '')); });
  page.on('response', r => { if (r.status() >= 400) rec('http ' + r.status(), r.url()); });
  return { ctx, page };
}

async function boot(page, base, date) {
  const hash = date ? '#god=1&date=' + date : '';
  await page.goto(base + '/?world=' + WORLD + hash);
  await page.waitForFunction(() => document.documentElement.classList.contains('booted') && window.KOS && KOS.App && KOS.World, null, { timeout: 20000 });
  await page.evaluate(() => {
    KOS.Storage.saveProfile({ name: 'Walk', age: '10-12', sailNo: '123', boatColor: '#ff7a3d' });
    KOS.Storage.saveSettings({ unlockAll: true, sound: false, music: false, lang: 'da' });
    KOS.I18n.setLang('da');
  });
}

// the errors collected since the last take(), as strings
function take(page) { const e = page.__errors.slice(); page.__errors.length = 0; return e; }

async function hubPass(page, label) {
  const info = await page.evaluate(() => {
    KOS.App.show('hub', {});
    return new Promise(res => setTimeout(() => {
      const pins = Array.from(document.querySelectorAll('.hub-pins .hub-pin')).length;
      res({ variant: KOS.World.variant, misses: KOS.World.misses.slice(), pins });
    }, 900));
  });
  if (info.variant !== WORLD) bad(label + ' hub', 'page runs the ' + info.variant + ' world, not ' + WORLD);
  for (const m of info.misses) bad(label + ' hub', 'anchor fallback recorded: ' + JSON.stringify(m));
  for (const e of take(page)) bad(label + ' hub', e);
  report.push(label + ' hub: pins ' + info.pins + ', misses ' + info.misses.length);
  const areas = await page.evaluate(() => KOS.Activities.areas());
  for (const a of areas) {
    await page.evaluate(a => KOS.App.show('area', { area: a }), a);
    await page.waitForTimeout(300);
    for (const e of take(page)) bad(label + ' area ' + a, e);
  }
  report.push(label + ' areas: ' + areas.length + ' walked');
  // the other map variant of the same hub is not walked here; English once to catch string gaps on the true map
  await page.evaluate(() => { KOS.Storage.saveSettings({ lang: 'en' }); KOS.I18n.setLang('en'); KOS.App.show('hub', {}); });
  await page.waitForTimeout(500);
  for (const e of take(page)) bad(label + ' hub en', e);
  await page.evaluate(() => { KOS.Storage.saveSettings({ lang: 'da' }); KOS.I18n.setLang('da'); });
}

async function elfPass(page, label) {
  const r = await page.evaluate(() => {
    for (let i = 1; i <= 24; i++) KOS.Xmas.openDoor(i);
    KOS.App.show('hub', {});
    return new Promise(res => setTimeout(() => {
      const vp = document.querySelector('.hub-viewport');
      const V = vp ? vp.getBoundingClientRect() : { left: 0, top: 0, right: innerWidth, bottom: innerHeight };
      const s = KOS.Xmas.state();
      const hidden = KOS.Xmas.ELVES.filter(e => e.spot && e.spot.screen === 'hub' && KOS.Xmas.isElfVisible(e.n, null, s));
      const els = Array.from(document.querySelectorAll('.hub-elves [data-xmas-elf]'));
      const rendered = els.map(b => +b.getAttribute('data-xmas-elf'));
      const measure = b => {
        const R = b.getBoundingClientRect(), n = +b.getAttribute('data-xmas-elf');
        const cx = R.left + R.width / 2, cy = R.top + R.height / 2;
        const top = document.elementFromPoint(cx, cy);
        const hitOwn = !!top && !!top.closest && top.closest('[data-xmas-elf="' + n + '"]') === b;
        const under = top && top.closest ? (top.closest('.hub-pin, .hub-badge, .hub-next, .hub-zoom, .hub-compass, .hub-top, .hub-xbar') || null) : null;
        const inView = R.left >= V.left && R.right <= V.right && R.top >= V.top && R.bottom <= V.bottom;
        const sp = KOS.Xmas.ELVES[n - 1].spot; return { n, spot: sp.id || sp.screen, at: sp.at ? sp.at.join(',') : '-', rect: [Math.round(R.left), Math.round(R.top), Math.round(R.right), Math.round(R.bottom)], inView, hitOwn, w: Math.round(R.width), h: Math.round(R.height), blocker: hitOwn ? null : (top ? (top.className && top.className.baseVal === undefined ? String(top.className) : (top.tagName + '.' + (top.className.baseVal || top.className))) : 'none'), under: under ? String(under.className.baseVal || under.className) : null };
      };
      // the hunt design: an elf off the first view is reached by panning (a swipe; the swipe tip tells a phone player), then it must be fully on screen and tappable
      const firsts = els.map(measure);   // all measured on the first view, before any pan moves the map
      const out = els.map((b, i) => {
        const first = firsts[i];
        if (first.inView && first.hitOwn) return first;
        const sp = KOS.Xmas.ELVES[first.n - 1].spot;
        KOS.Hub.panTo(sp.at[0], sp.at[1]);
        const after = measure(b);
        after.panned = true; after.firstRect = first.rect.join(',');
        return after;
      });
      const missing = hidden.map(e => e.n).filter(n => rendered.indexOf(n) < 0);
      res({ hidden: hidden.map(e => e.n), rendered, missing, out, vp: [Math.round(V.width), Math.round(V.height)] });
    }, 900));
  });
  report.push(label + ' elves: ' + r.hidden.length + ' hidden on the hub, ' + r.rendered.length + ' rendered, viewport ' + r.vp.join('x'));
  if (r.missing.length) bad(label + ' elves', 'not rendered: ' + r.missing.join(','));
  for (const e of r.out) {
    report.push(label + ' elf ' + e.n + ' ' + e.spot + ' at ' + e.at + ' rect ' + e.rect.join(',') + ' ' + (e.panned ? 'off the first view (' + e.firstRect + '), after a pan: ' : '') + (e.inView ? 'in view' : 'OUT') + (e.hitOwn ? ' tappable' : ' covered'));
    if (!e.inView) bad(label + ' elf ' + e.n, 'not fully on screen (' + e.w + 'x' + e.h + ')');
    if (!e.hitOwn) bad(label + ' elf ' + e.n, 'centre is covered by ' + e.blocker + (e.under ? ' (' + e.under + ')' : ''));
    if (e.w < 44 || e.h < 44) report.push(label + ' elf ' + e.n + ' tap target ' + e.w + 'x' + e.h + ' px (under 44)');
  }
  for (const e of take(page)) bad(label + ' elves', e);
}

// activity pass: one page, every id once. Returns the ids walked.
async function actPass(page, label, date, done) {
  const ids = await page.evaluate(() => KOS.Activities.list().map(a => a.id));
  const todo = ids.filter(id => !done.has(id) && (!ONLY || id.indexOf(ONLY) === 0));
  log('  ' + label + ' ' + date + ': ' + todo.length + ' activities');
  for (const id of todo) {
    done.add(id);
    const before = await page.evaluate(() => KOS.World.misses.length);
    const r = await page.evaluate(id => {
      const a = KOS.Activities.get(id);
      if (!a) return { refused: 'no such activity (not live on this date?)' };
      if (!KOS.Modes.get(a.mode)) return { refused: 'mode "' + a.mode + '" is not registered' };
      if (!KOS.App.play(id, { force: true })) return { refused: 'App.play refused' };
      return { ok: true };
    }, id);
    if (r.refused) { bad(label + ' ' + id, r.refused); take(page); continue; }
    await page.waitForTimeout(350);
    await page.evaluate(() => { const g = document.querySelector('.sc-go'); if (g) g.click(); });
    await page.waitForTimeout(150);
    // the mode's test hooks: skip the intro, autopilot where there is one (an idle player otherwise)
    const start = await page.evaluate(() => {
      const inst = KOS.App.run.inst;
      if (!inst) return { none: true };
      try { if (inst.skipIntro) inst.skipIntro(); } catch (e) { return { hookError: String(e.message) }; }
      try { if (inst.setAutopilot) inst.setAutopilot(true); } catch (e) { return { hookError: String(e.message) }; }
      const b = inst.boat || inst.me || null;
      const venueAt = (x, y) => { // the venue whose bounds hold the point (page-side: this body is serialised into the page)
        for (const id of KOS.World.ids) { const bb = KOS.World.get(id).bounds; if (x >= bb.x0 && x <= bb.x1 && y >= bb.y0 && y <= bb.y1) return id; }
        return null;
      };
      const out = { autopilot: !!inst.setAutopilot, originFallback: !!(inst.debug && inst.debug.originFallback) };
      if (b && isFinite(b.x) && isFinite(b.y)) {
        const v = venueAt(b.x, b.y);
        const draft = (b.cls && b.cls.draft) || 0.8;
        out.boat = { x: Math.round(b.x), y: Math.round(b.y), venue: v, draft };
        if (!v) out.boat.issue = 'outside every venue';
        else {
          const V = KOS.World.get(v);
          if (KOS.World.isSolid(V, b.x, b.y)) out.boat.issue = 'start on land (solid)';
          else { const d = KOS.World.depthAt(V, b.x, b.y); out.boat.depth = +d.toFixed(2); if (d < draft + 0.3) out.boat.issue = 'start in water ' + d.toFixed(2) + ' m, shallower than draft ' + draft + ' + 0.3'; }
        }
      }
      // marks / targets / buoys the mode set up: arrays of points at the top level of debug or state
      const pts = [];
      for (const src of [inst.debug, inst.state]) {
        if (!src || typeof src !== 'object') continue;
        for (const k of Object.keys(src)) {
          let arr; try { arr = src[k]; } catch (e) { continue; }
          if (!Array.isArray(arr) || k === '_ls' || k === 'fog') continue; // _ls: nav light sources (harbour lights stand on mole heads), fog: drifting decoration, neither is a target
          arr.slice(0, 80).forEach((p, i) => {
            if (p && typeof p === 'object' && isFinite(p.x) && isFinite(p.y)) {
              const v = venueAt(p.x, p.y);
              if (v && KOS.World.isSolid(KOS.World.get(v), p.x, p.y)) pts.push(k + '[' + i + '] (' + Math.round(p.x) + ',' + Math.round(p.y) + ')');
            }
          });
        }
      }
      out.onLand = pts;
      return out;
    }, id);
    if (start.none) bad(label + ' ' + id, 'no mode instance after play');
    if (start.hookError) bad(label + ' ' + id, 'test hook threw: ' + start.hookError);
    if (start.boat && start.boat.issue) bad(label + ' ' + id, start.boat.issue + ' at (' + start.boat.x + ',' + start.boat.y + ')' + (start.boat.venue ? ' venue ' + start.boat.venue : ''));
    if (start.onLand && start.onLand.length) bad(label + ' ' + id, 'marks/targets on land: ' + start.onLand.slice(0, 6).join(' ') + (start.onLand.length > 6 ? ' (+' + (start.onLand.length - 6) + ')' : ''));
    if (start.originFallback) bad(label + ' ' + id, 'originFallback: no origin fits the racecourse (the area centre is used)');
    await page.waitForTimeout(SECS * 1000);
    const st = await page.evaluate(() => ({ cur: KOS.App.cur, failed: !!KOS.App.run.failed, paused: !!KOS.App.run.paused, boat: (KOS.App.run.inst && (KOS.App.run.inst.boat || KOS.App.run.inst.me)) ? (() => { const b = KOS.App.run.inst.boat || KOS.App.run.inst.me; return { x: b.x, y: b.y }; })() : null }));
    if (st.failed) bad(label + ' ' + id, 'mode crashed');
    if (st.cur !== 'play' && st.cur !== 'results') bad(label + ' ' + id, 'left the play screen (' + st.cur + ')');
    const errs = take(page);
    for (const e of errs) bad(label + ' ' + id, e);
    const added = (await page.evaluate(() => KOS.World.misses.length)) - before;
    if (added > 0) {
      const ms = await page.evaluate(n => KOS.World.misses.slice(n), before);
      bad(label + ' ' + id, 'KOS.World.misses +' + added + ': ' + JSON.stringify(ms).slice(0, 300));
    }
    report.push(label + ' ' + id + ': ' + (start.boat ? (start.boat.venue || '-') + ' (' + start.boat.x + ',' + start.boat.y + ')' + (start.boat.depth != null ? ' ' + start.boat.depth + ' m' : '') : 'no boat') + (start.autopilot ? ' autopilot' : '') + (errs.length || added ? ' ISSUES' : ''));
    await page.evaluate(() => { if (KOS.App.cur === 'play' && KOS.App.run.host) KOS.App.run.host.quit(); });
    await page.waitForTimeout(200);
    take(page);
  }
  return todo.length;
}

async function walkViewport(browser, base, vp) {
  const label = '[' + vp.name + ']';
  log('\n== ' + label + ' ' + base + ' world=' + WORLD);
  // hub and areas on a fresh page (the first hub show is the default view a player meets; the hub keeps its pan afterwards)
  const hub = await newPage(browser, vp);
  await boot(hub.page, base, DATES[0]);
  for (const e of take(hub.page)) bad(label + ' boot', e);
  await hubPass(hub.page, label);
  await hub.ctx.close();
  // elves: their own fresh page, 20 Dec with every door open, so the first hub show is the default view again
  const elf = await newPage(browser, vp);
  await boot(elf.page, base, DATES[0]);
  await elfPass(elf.page, label);
  await elf.ctx.close();
  if (flag('no-acts')) return;
  // activities: one fresh page per date (20 Dec lists the Julekalender ids, 28 Oct the Halloween ids)
  const done = new Set();
  for (const d of DATES) {
    const c = await newPage(browser, vp);
    await boot(c.page, base, d);
    await actPass(c.page, label, d, done);
    await c.ctx.close();
  }
}

(async () => {
  const srv = await serve({ port: 0 });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  try {
    for (const vp of VIEWPORTS) await walkViewport(browser, srv.url.replace(/\/$/, ''), vp);
  } finally {
    await browser.close();
    await srv.close();
  }
  log('\nSummary');
  for (const line of report) log('  ' + line);
  log('');
  if (problems.length) {
    log(problems.length + ' problem(s):');
    for (const p of problems) log('  - ' + p.where + ': ' + p.text);
    process.exit(1);
  }
  log('true-walk: PASS (' + report.length + ' checks, no problems)');
})().catch(e => { console.error(e); process.exit(1); });
