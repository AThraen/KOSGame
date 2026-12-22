// Before/after probe for the compass ribbon (view3d/hud.js) and the sail vertex code (view3d/boats/opti.js, kit.js). Headless Chrome only, never a window.
//   node tools/probe-hud-sail.js [base=view-3d] [--dsf=2] [--reps=7] [--out=dir]
// The "before" files are `git show <base>:<path>`, served next to the working files as *.before.js. CPU throttled 4x, phone viewport 390x844.
//   1. ribbon look: before and after drawn at 18 headings (across 0/360, with and without the school's guides), max channel difference per case and a contact sheet
//      (before | after | difference x4) written to <out>/ribbon-sheet-<dsf>x.png
//   2. ribbon cost: the HUD in a requestAnimationFrame loop while the boat turns (~0.5 rad/s, so every redraw is a real one); CPU profile, time inside drawRibbon
//      (self + children: the canvas calls), median of the reps, per frame (the ribbon redraws every 2nd frame)
//   3. sail: before and after built from the same random seed and driven through the same 40 sail states: every position, normal and matrix compared with Object.is;
//      then a CPU profile of 1500 Optimist updateSail calls: self time of opti.js per call (one boat, one frame)
const http = require('http'), fs = require('fs'), path = require('path'), { execSync } = require('child_process');
const { chromium } = require('playwright');
const ROOT = path.resolve(__dirname, '..');
const opt = (n, d) => { const a = process.argv.find(x => x.startsWith('--' + n + '=')); return a ? a.split('=')[1] : d; };
const BASE = process.argv.slice(2).find(a => !a.startsWith('--')) || 'view-3d', DSF = +opt('dsf', 2), REPS = +opt('reps', 7), OUT = path.resolve(opt('out', path.join(ROOT, 'tools', 'tmp')));
const T = { 'view3d.compass.n': 'N', 'view3d.compass.e': 'Ø', 'view3d.compass.s': 'S', 'view3d.compass.w': 'V' };

const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, 'http://x').pathname).slice(1);
  let buf;
  try {
    if (rel === 'probe.html') buf = Buffer.from('<!doctype html><html><body style="margin:0;background:#345"></body></html>');
    else if (rel.endsWith('.before.js')) buf = execSync('git show ' + BASE + ':' + rel.replace('.before.js', '.js'), { cwd: ROOT, maxBuffer: 1 << 26 });
    else buf = fs.readFileSync(path.join(ROOT, rel));
  } catch (e) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': rel.endsWith('.js') ? 'text/javascript' : 'text/html' }); res.end(buf);
});
const median = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
// CPU profile -> ms of samples under a function named fn (stack walk) or self time of frames whose url matches re
function profTime(profile, { fn, urlRe }) {
  const byId = new Map(profile.nodes.map(n => [n.id, n])), parent = new Map();
  for (const n of profile.nodes) for (const c of n.children || []) parent.set(c, n.id);
  let us = 0;
  for (let i = 0; i < profile.samples.length; i++) {
    const dt = profile.timeDeltas[i + 1] || 0;
    if (urlRe) { if (urlRe.test(byId.get(profile.samples[i]).callFrame.url)) us += dt; continue; }
    for (let id = profile.samples[i]; id != null; id = parent.get(id)) if (byId.get(id).callFrame.functionName === fn) { us += dt; break; }
  }
  return us / 1000;
}

(async () => {
  await new Promise(r => server.listen(0, r));
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'chrome', args: ['--enable-gpu-rasterization', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: DSF, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  page.on('pageerror', e => console.error('pageerror', e.message));
  await page.goto('http://localhost:' + server.address().port + '/probe.html');
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  console.log('base ' + BASE + ', DPR ' + DSF + ', CPU 4x');

  // ---------------------------------------------------------------- 1. ribbon look
  const look = await page.evaluate(async T => {
    const A = await import('/view3d/hud.before.js'), B = await import('/view3d/hud.js'), tr = k => T[k] || k, D = Math.PI / 180;
    const mkLayer = () => { const l = document.createElement('div'); l.style.cssText = 'position:absolute;left:0;top:0;width:390px;height:844px'; document.body.appendChild(l); return l; };
    const ha = A.createHud({ layer: mkLayer(), tr }), hb = B.createHud({ layer: mkLayer(), tr });
    const cases = [0, 0.3, 4.9, 30, 44.6, 90, 179.5, 180, 180.2, 270, 300, 354.8, 359.9, -0.2, -55, 725.3].map(h => ({ h, ex: null, ng: false }));
    cases.push({ h: 350, ex: { sector: { h1: 340 * D, h2: 20 * D, inside: true }, turn: { to: 25 * D, dir: 1 } }, ng: true });
    cases.push({ h: 10, ex: { sector: { h1: 200 * D, h2: 230 * D, inside: false }, turn: { to: 300 * D, dir: -1 } }, ng: true });
    const rows = [];
    for (const c of cases) {
      const f = { me: { heading: c.h * D, x: 0, y: 0, cls: { noGo: 0.8 } }, wind: { dir: (c.h + 25) * D }, assist: 'hard', clsId: 'opti',
        hud: { nextMark: () => ({ x: Math.sin((c.h - 30) * D) * 100, y: -Math.cos((c.h - 30) * D) * 100 }), noGo: () => c.ng, extra: () => c.ex } };
      for (const h of [ha, hb]) { h.update(f, 0.016, null); h.update(f, 0.016, null); }
      const ca = ha.debug.compass, cb = hb.debug.compass;
      const da = ca.getContext('2d').getImageData(0, 0, ca.width, ca.height).data, db = cb.getContext('2d').getImageData(0, 0, cb.width, cb.height).data;
      let mx = 0, n = 0;
      for (let i = 0; i < da.length; i++) { const d = Math.abs(da[i] - db[i]); if (d > mx) mx = d; if (d > 48) n++; }
      rows.push({ h: c.h, extra: !!c.ex, mx, n, a: ca.toDataURL(), b: cb.toDataURL(), w: ca.width, hh: ca.height });
    }
    const w = rows[0].w, hh = rows[0].hh, sheet = document.createElement('canvas');
    sheet.width = w * 3 + 20; sheet.height = rows.length * (hh + 6);
    const sg = sheet.getContext('2d'); sg.fillStyle = '#345'; sg.fillRect(0, 0, sheet.width, sheet.height);
    const load = src => new Promise(r => { const im = new Image(); im.onload = () => r(im); im.src = src; });
    for (let i = 0; i < rows.length; i++) {
      const ia = await load(rows[i].a), ib = await load(rows[i].b), y = i * (hh + 6);
      sg.drawImage(ia, 0, y); sg.drawImage(ib, w + 10, y);
      const t = document.createElement('canvas'); t.width = w; t.height = hh; const tg = t.getContext('2d', { willReadFrequently: true });
      tg.drawImage(ia, 0, 0); const pa = tg.getImageData(0, 0, w, hh); tg.clearRect(0, 0, w, hh); tg.drawImage(ib, 0, 0); const pb = tg.getImageData(0, 0, w, hh);
      for (let k = 0; k < pa.data.length; k += 4) { for (let q = 0; q < 3; q++) pa.data[k + q] = Math.min(255, Math.abs(pa.data[k + q] - pb.data[k + q]) * 4); pa.data[k + 3] = 255; }
      tg.putImageData(pa, 0, 0); sg.drawImage(t, 2 * w + 20, y);
    }
    ha.dispose(); hb.dispose();
    return { sheet: sheet.toDataURL(), rows: rows.map(r => ({ h: r.h, extra: r.extra, mx: r.mx, n: r.n })) };
  }, T);
  const sheetFile = path.join(OUT, 'ribbon-sheet-' + DSF + 'x.png');
  fs.writeFileSync(sheetFile, Buffer.from(look.sheet.split(',')[1], 'base64'));
  console.log('\n1. ribbon look, before vs after (device pixels): max channel difference, channels off by more than 48');
  for (const r of look.rows) console.log('  heading ' + String(r.h).padStart(6) + (r.extra ? ' +guides' : '        ') + '  ' + String(r.mx).padStart(3) + '  ' + r.n);
  console.log('  contact sheet: ' + sheetFile);

  // ---------------------------------------------------------------- 2. ribbon cost while turning
  await page.evaluate(async T => {
    window.__hud = { before: await import('/view3d/hud.before.js'), after: await import('/view3d/hud.js') };
    window.__turn = (v, frames) => new Promise(res => {
      const l = document.createElement('div'); l.style.cssText = 'position:absolute;left:0;top:0;width:390px;height:844px'; document.body.appendChild(l);
      const hud = window.__hud[v].createHud({ layer: l, tr: k => T[k] || k });
      const f = { me: { heading: 0, x: 0, y: 0, cls: { noGo: 0.8 } }, wind: { dir: 0.4 }, assist: 'hard', clsId: 'opti', hud: { nextMark: () => ({ x: 40, y: -80 }), noGo: () => true, extra: () => null } };
      let n = 0;
      const step = () => { f.me.heading += 0.0085; hud.update(f, 0.016, null); if (++n < frames) requestAnimationFrame(step); else { hud.dispose(); l.remove(); res(); } };
      requestAnimationFrame(step);
    });
  }, T);
  await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 50 });
  const FR = 600, rib = { before: [], after: [] };
  for (let rep = 0; rep < REPS; rep++) for (const v of ['before', 'after']) {
    await cdp.send('Profiler.start'); await page.evaluate(([v, n]) => window.__turn(v, n), [v, FR]); const { profile } = await cdp.send('Profiler.stop');
    rib[v].push(profTime(profile, { fn: 'drawRibbon' }) / FR);
  }
  console.log('\n2. ribbon while turning: ms per frame inside drawRibbon (self + canvas calls), ' + REPS + ' reps');
  for (const v of ['before', 'after']) console.log('  ' + v.padEnd(7) + rib[v].map(x => x.toFixed(3)).join(' ') + '   median ' + median(rib[v]).toFixed(3));

  // ---------------------------------------------------------------- 3. sail: identical output, then cost
  const same = await page.evaluate(async () => {
    let seed = 1; const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const R0 = Math.random, states = [];
    for (let i = 0; i < 40; i++) states.push({ boom: -1.2 + i * 0.06, luff: (i % 7) / 6, flog: (i % 5) / 4 * 0.9, depth: 0.06 + (i % 3) * 0.02, side: i % 2 ? 1 : -1, awaLocal: -2 + i * 0.1, aws: 1 + (i % 9), stall: (i % 4) / 3 });
    const dump = root => { const a = []; root.traverse(o => { if (o.geometry && o.geometry.attributes.position) { a.push(Array.from(o.geometry.attributes.position.array)); if (o.geometry.attributes.normal) a.push(Array.from(o.geometry.attributes.normal.array)); } if (o.isMesh) a.push(o.matrix.elements.slice(), o.position.toArray(), o.quaternion.toArray(), o.scale.toArray()); }); return a; };
    const run = (o, upd) => states.map((s, i) => { upd(Object.assign({}, s), 1.7 + i * 0.37); o.updateMatrixWorld(true); return dump(o); });
    const eq = (x, y) => JSON.stringify(x.map(s => s.map(a => a.map(v => Object.is(v, -0) ? '-0' : v)))) === JSON.stringify(y.map(s => s.map(a => a.map(v => Object.is(v, -0) ? '-0' : v))));
    const OA = await import('/view3d/boats/opti.before.js'), OB = await import('/view3d/boats/opti.js');
    OA.buildOptimist({}); OB.buildOptimist({}); // shared module caches (cloth grain) filled before the seeded builds
    seed = 1; Math.random = rnd; const oa = OA.buildOptimist({}); seed = 1; const ob = OB.buildOptimist({}); Math.random = R0;
    window.__opti = { before: oa, after: ob, states };
    const KA = await import('/view3d/boats/kit.before.js'), KB = await import('/view3d/boats/kit.js'), { Group } = await import('/view3d/vendor/three.module.min.js');
    const row = { foot: 2.6, luff: 4.4, headX: 0.25, headH: 5.0 }, o = { tells: true, mastZ: -0.6, boomY: 0.8, rake: 0.02, bend: y => 0.01 * y * y };
    KA.sail(KA.cornersOf(row), o); KB.sail(KB.cornersOf(row), o);
    seed = 7; Math.random = rnd; const ka = KA.sail(KA.cornersOf(row), o); seed = 7; const kb = KB.sail(KB.cornersOf(row), o); Math.random = R0;
    const ga = new Group(), gb = new Group(); ga.add(...ka.meshes, ...ka.tellMeshes.map(t => t.m)); gb.add(...kb.meshes, ...kb.tellMeshes.map(t => t.m));
    return { opti: eq(run(oa.root, (s, t) => oa.updateSail(s, t, null)), run(ob.root, (s, t) => ob.updateSail(s, t, null))), kit: eq(run(ga, (s, t) => ka.update(s, t)), run(gb, (s, t) => kb.update(s, t))) };
  });
  console.log('\n3. sail output identical over 40 states (positions, normals, telltales, sprit, sheet): opti ' + same.opti + ', kit ' + same.kit);
  const sail = { before: [], after: [] }, SN = 1500;
  for (let rep = 0; rep < Math.min(REPS, 4); rep++) for (const v of ['before', 'after']) {
    await cdp.send('Profiler.start');
    await page.evaluate(([v, N]) => { const o = window.__opti[v], st = window.__opti.states; for (let i = 0; i < N; i++) o.updateSail(Object.assign({}, st[i % st.length]), i * 0.033, null); }, [v, SN]);
    const { profile } = await cdp.send('Profiler.stop');
    sail[v].push(profTime(profile, { urlRe: /boats\/opti(\.before)?\.js$/ }) / SN);
  }
  console.log('  Optimist updateSail, self time of opti.js per call (one boat, one frame)');
  for (const v of ['before', 'after']) console.log('  ' + v.padEnd(7) + sail[v].map(x => x.toFixed(3)).join(' ') + '   median ' + median(sail[v]).toFixed(3));
  await browser.close(); server.close();
  if (!same.opti || !same.kit) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
