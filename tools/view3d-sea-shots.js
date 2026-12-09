// R3c review shots (developer aid): the 3D sea at five states, high quality, headless Chrome.
//   r3-seas-harbour / bay / sound / storm (22 kn, k 1.25) / swell-cross (wind sea from 225, swell from 330)
// and (R5) the 2D top-down water at three of them: r3-seas-2d-harbour / sound / storm.png (taken first, in the 2D game view, before the 3D toggle).
// Output: docs/superpowers/specs/view3d-shots/r3-seas-<name>.jpg and one metrics line per shot: mean |Waves.height| (m, 400 points around the eye)
// and the luminance variance of the water band of the frame. The harbour < bay < Sound < storm ordering is asserted (exit code 1 when it fails).
// usage: node tools/view3d-sea-shots.js [outDir] [--preset=high]
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const args = process.argv.slice(2), flag = (k, d) => { const a = args.find(x => x.startsWith('--' + k + '=')); return a ? a.slice(k.length + 3) : d; };
const OUT = args.find(a => !a.startsWith('--')) || path.join(ROOT, 'docs', 'superpowers', 'specs', 'view3d-shots');
const PRESET = flag('preset', 'high');
const ONLY = flag('only', ''); // developer aid: --only=storm,bay renders just those shots (no 2D shots, no cross-sea checks)
const DRY = args.includes('--dry'); // measure only: leave the committed jpgs alone (they change only when the look does)

// where: an anchor lookup resolved in the page; wind: knots and the direction it blows FROM (degrees); venue = the KOS.Sea venue row; ov = extra sea override
const SHOTS = [
  { name: 'harbour', where: 'harbour', venue: 'harbor', kn: 8, deg: 0, ov: {} },
  { name: 'bay', where: 'bay', venue: 'bay', kn: 12, deg: 0, ov: {} },
  { name: 'sound', where: 'sound', venue: 'sound', kn: 14, deg: 0, ov: {} },
  { name: 'storm', where: 'sound', venue: 'sound', kn: 22, deg: 0, ov: { k: 1.25 }, dark: 0.7 },
  { name: 'swell-cross', where: 'sound', venue: 'sound', kn: 13, deg: 225, ov: { swell: { fromDeg: 330, hs: 0.9, tp: 6.5 } } },
];

(async () => {
  const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
  const { serve } = require(path.join(ROOT, 'tools', 'serve'));
  const srv = await serve({ port: 0 });
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
  const page = await ctx.newPage(); // the main (3D) page: created before the 2D page only so the error hooks below cover both
  const errs = [];
  page.on('pageerror', e => { errs.push(e.message); console.error('pageerror', e.message); });
  page.on('console', m => { if (m.type() === 'error') { errs.push(m.text()); console.error('console.error', m.text()); } });
  { // 2D water shots (R5) on their own page: the sea overrides set here must not leak into the 3D measurements below (the visual sea eases slowly)
    const p2 = await ctx.newPage();
    await p2.goto(srv.url + '?world=true#perf=3');
    await p2.waitForFunction(() => window.KOS && KOS.App, null, { timeout: 20000 });
    await p2.evaluate(() => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true }); KOS.App.play('sail.free.opti', { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); });
    await p2.waitForTimeout(500);
    for (const S of SHOTS.filter(x => ['harbour', 'sound', 'storm'].includes(x.name) && !ONLY)) {
      await p2.evaluate(({ S }) => {
        const inst = KOS.App.run.inst, wind = inst.scene.wind, W = KOS.World;
        wind.setBase(S.deg * Math.PI / 180, S.kn);
        wind.sea.setOverride(Object.assign({ venue: S.venue, k: 1, swell: undefined }, S.ov));
        const at = S.where === 'harbour' ? (W.anchor('pier', 'mooringBuoys', []).find(p => !KOS.Sea.solidAt(p.x, p.y)) || W.venues.pier.spawn)
          : (W.venues.sound.courseArea || W.anchor('sound', 'courseArea', null));
        inst.boat.x = at.x; inst.boat.y = at.y; inst.boat.speed = 0;
      }, { S });
      await p2.waitForTimeout(4000); // the 0.6 s ease and the lattice
      const cv = await p2.$('#game-canvas, canvas');
      await cv.screenshot({ path: path.join(OUT, 'r3-seas-2d-' + S.name + '.png') });
    }
    await p2.close();
  }
  await page.goto(srv.url + '?world=true#perf=3&v3dq=' + PRESET);
  await page.waitForFunction(() => window.KOS && KOS.App && KOS.View3D, null, { timeout: 20000 });
  await page.evaluate(() => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true }); KOS.App.play('sail.free.opti', { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); });
  await page.waitForTimeout(500);
  await page.click('.kc [data-btn="view3d"]');
  await page.waitForFunction(() => KOS.View3D.active, null, { timeout: 30000 });
  await page.waitForFunction(() => window.__v3dView && window.__v3dView.debug.sceneryReady, null, { timeout: 30000 });
  const rows = [];
  for (const S of SHOTS.filter(x => !ONLY || ONLY.split(',').includes(x.name))) {
    await page.evaluate(({ S }) => {
      const wind = KOS.App.run.inst.scene.wind, W = KOS.World;
      wind.setBase(S.deg * Math.PI / 180, S.kn);
      wind.sea.setOverride(Object.assign({ venue: S.venue, k: 1, swell: undefined }, S.ov));
    }, { S });
    const m = await page.evaluate(async ({ S }) => {
      const W = KOS.World, d = window.__v3dView.debug;
      const at = S.where === 'harbour' ? (W.anchor('pier', 'mooringBuoys', []).find(p => !KOS.Sea.solidAt(p.x, p.y)) || W.venues.pier.spawn)
        : S.where === 'bay' ? (W.anchor('bay', 'schoolCentre', null) || W.anchor('bay', 'courseArea'))
          : (W.venues.sound.courseArea || W.anchor('sound', 'courseArea', null));
      const waves = d.waves, c = document.getElementById('view3d-canvas'), p = document.createElement('canvas'); p.width = 320; p.height = 180;
      const g = p.getContext('2d', { willReadFrequently: true });
      // the shot is taken first (look 20, away from the afternoon sun); the numbers then come from four looks 90 degrees apart over a flat sky with the scenery hidden: reflected clouds, buildings and
      // the jetty would otherwise decide the luminance variance (sharp mirror images dominate a calm harbour), and the water's own shading is what is being compared
      const THREE = await import('/view3d/vendor/three.module.min.js'), bg0 = d.scene.background, flat = new THREE.Color(0x6f95bf);
      KOS.App.run.inst.boat.x = at.x + 600; KOS.App.run.inst.boat.y = at.y; // the boat stays out of the pose shots (its own chase shots follow)
      const looks = [20, 110, 200, 290], vars = [], brights = []; let url = '', puddle = 0, hs = 0, realBright = 0, realVar = 0, grain = 0;
      // W1: grain = high-pass luminance energy at FULL resolution (pixel minus its 3x3 box mean, mean square) over the water band below the horizon: TV-static water scores high, smooth water low
      const hpc = document.createElement('canvas'); hpc.width = 1280; hpc.height = 200; const hg = hpc.getContext('2d', { willReadFrequently: true });
      const hpEnergy = cv => { hg.drawImage(cv, 0, 470, 1280, 200, 0, 0, 1280, 200); const px = hg.getImageData(0, 0, 1280, 200).data, Lm = new Float32Array(1280 * 200); for (let q = 0; q < Lm.length; q++) Lm[q] = px[q * 4] * 0.3 + px[q * 4 + 1] * 0.59 + px[q * 4 + 2] * 0.11; let e = 0, n = 0; for (let y = 1; y < 199; y++) for (let x = 1; x < 1279; x++) { let m = 0; for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) m += Lm[(y + j) * 1280 + x + i]; const dv = Lm[y * 1280 + x] - m / 9; e += dv * dv; n++; } return e / n; };
      for (let li = 0; li < looks.length; li++) {
        const a = looks[li] * Math.PI / 180, fx = Math.sin(a), fy = -Math.cos(a);
        if (!li) { const fd = KOS.App.run.inst.view3dFeed(); Object.defineProperty(fd, 'sky', { configurable: true, get: () => S.dark ? { dark: S.dark, flash: 0 } : null }); } // the storm shot is under a darkened sky (feed.sky), as the RIB storm mission draws it
        d.setPose({ x: at.x, y: at.y, eye: 2.6, tx: at.x + fx * 120, ty: at.y + fy * 120, th: 0.4, fov: 62 });
        for (let i = 0; i < (li ? 6 : 90); i++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(li ? 0.05 : 0.5); } // the visual sea eases over ~10 s of game time; the lattice arrives meanwhile
        if (!li) { for (let i = 0; i < 80; i++) waves.update(0.25); for (let i = 0; i < 3; i++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.05); } } // W1: settle the visual sea (the wind and sea ease in game time, which the frames above do not advance), so every shot shows the sea state it names
        if (!li) { const t = KOS.App.run.inst.state.time || 0; let n = 0; for (let i = 0; i < 20; i++) for (let j = 0; j < 20; j++) { hs += Math.abs(waves.height(at.x + (i - 10) * 7, at.y + (j - 10) * 7, t)); n++; } hs /= n; }
        window.__v3dView.frame(0.05); g.drawImage(c, 0, 0, 320, 180);
        if (!li) { /* W2 round 3: the widest clean white puddle: the longest horizontal run (full-resolution px of a 1280 frame) of bright, uniform water pixels below the horizon; a cloud's mirror image must be cut into glints */ const fc = document.createElement('canvas'); fc.width = c.width; fc.height = c.height; const fx = fc.getContext('2d', { willReadFrequently: true }); fx.drawImage(c, 0, 0); const sc = c.width / 1280, fd = fx.getImageData(0, Math.round(370 * sc), c.width, c.height - Math.round(370 * sc)).data, fw = c.width, fh = c.height - Math.round(370 * sc); for (let y = 0; y < fh; y += 2) { let run = 0, prev = -1; for (let x = 0; x < fw; x++) { const o = (y * fw + x) * 4, l = fd[o] * 0.3 + fd[o + 1] * 0.59 + fd[o + 2] * 0.11; if (l > 170 && (prev < 0 || Math.abs(l - prev) < 14)) { run++; if (run / sc > puddle) puddle = run / sc; } else run = 0; prev = l; } } }
        if (!li) { const px0 = g.getImageData(0, 90, 320, 90).data; let b0 = 0, s0 = 0, q0 = 0; for (let q = 0; q < 320 * 90; q++) { const l = px0[q * 4] * 0.3 + px0[q * 4 + 1] * 0.59 + px0[q * 4 + 2] * 0.11; if (l > 150) b0++; s0 += l; q0 += l * l; } realBright = b0 / 28800; realVar = q0 / 28800 - (s0 / 28800) * (s0 / 28800); }
        if (!li) { url = c.toDataURL('image/jpeg', 0.9); if (S.dark) Object.defineProperty(KOS.App.run.inst.view3dFeed(), 'sky', { configurable: true, get: () => null }); /* the numbers are taken in daylight: the storm's dark sky would dim the foam it is meant to measure */ d.scenery.group.visible = false; d.scene.background = flat; for (let i = 0; i < 3; i++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.05); } window.__v3dView.frame(0.05); g.drawImage(c, 0, 0, 320, 180); grain = hpEnergy(c); }
        const W0 = 320, H0 = 80, px = g.getImageData(0, 100, W0, H0).data; // the lower half minus a margin below the horizon: water only
        const L = new Float32Array(W0 * H0); for (let q = 0; q < L.length; q++) L[q] = px[q * 4] * 0.3 + px[q * 4 + 1] * 0.59 + px[q * 4 + 2] * 0.11;
        let k = 0, bright = 0, sm = 0, sq = 0;
        for (let q = 0; q < L.length; q++) { const l = L[q]; k++; sm += l; sq += l * l; if (l > 150) bright++; }
        vars.push(sq / k - (sm / k) * (sm / k)); brights.push(bright / k); // lumVar: the variance of the luminance over the water band
      }
      d.scenery.group.visible = true; d.scene.background = bg0;
      // W1: the swell must read as long bands in a view a player can have: a 20 m eye looking into the swell (oblique, the scenery hidden over a flat sky so only the water's own shading counts). The luminance of the middle columns is resampled
      // to a uniform ground distance (40..320 m, flat-earth: s = eye / tan(depression below the horizon)), detrended (quadratic) and windowed; its strongest wavelength between 25 and 120 m must sit at the swell's (about 66 m)
      let swellPeak = 0;
      if (S.ov && S.ov.swell) {
        const a = S.ov.swell.fromDeg * Math.PI / 180, H = 20, T31 = Math.tan(31 * Math.PI / 180), pitch = Math.atan((H - 0.4) / 120);
        d.scenery.group.visible = false; d.scene.background = flat;
        d.setPose({ x: at.x, y: at.y, eye: H, tx: at.x + Math.sin(a) * 120, ty: at.y - Math.cos(a) * 120, th: 0.4, fov: 62 });
        for (let i = 0; i < 8; i++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.05); }
        window.__v3dView.frame(0.05); g.drawImage(c, 0, 0, 320, 180);
        const px = g.getImageData(0, 0, 320, 180).data, rowL = new Float64Array(180);
        for (let r = 0; r < 180; r++) { let sm = 0; for (let q = 100; q < 220; q++) { const o = (r * 320 + q) * 4; sm += px[o] * 0.3 + px[o + 1] * 0.59 + px[o + 2] * 0.11; } rowL[r] = sm / 120; }
        const NS = 280, prof = new Float64Array(NS);
        for (let i = 0; i < NS; i++) { const s0 = 40 + i, row = 90 + 90 * Math.tan(Math.atan(H / s0) - pitch) / T31 - 0.5, r0 = Math.min(178, Math.max(0, Math.floor(row))), f = Math.min(1, Math.max(0, row - r0)); prof[i] = rowL[r0] * (1 - f) + rowL[r0 + 1] * f; }
        const xs = Array.from(prof, (_, i) => i / (NS - 1) * 2 - 1); let c0 = 0, c1 = 0, c2 = 0, d0 = 0, d1 = 0, d2 = 0, s2 = 0, s3 = 0, s4 = 0; // least-squares quadratic by the normal equations
        for (let i = 0; i < NS; i++) { const x = xs[i], y = prof[i]; c0 += 1; c1 += x; s2 += x * x; s3 += x * x * x; s4 += x ** 4; d0 += y; d1 += x * y; d2 += x * x * y; }
        const M = [[c0, c1, s2], [c1, s2, s3], [s2, s3, s4]], rhs = [d0, d1, d2], det3 = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]), D = det3(M);
        const co = [0, 1, 2].map(k => det3(M.map((row, i) => row.map((v, j) => (j === k ? rhs[i] : v)))) / D);
        const res = prof.map((y, i) => y - (co[0] + co[1] * xs[i] + co[2] * xs[i] * xs[i])); let best = 0;
        for (let lam = 25; lam <= 120; lam += 1) { let re = 0, im = 0; for (let i = 0; i < NS; i++) { const ph = 2 * Math.PI * i / lam, w = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (NS - 1)); re += res[i] * w * Math.cos(ph); im += res[i] * w * Math.sin(ph); } const pw = re * re + im * im; if (pw > best) { best = pw; swellPeak = lam; } }
        d.scenery.group.visible = true; d.scene.background = bg0;
      }
      // W1: foam must not paint whole faces from the views a player really has: a 5 m eye looking down 30 degrees (scenery hidden, flat sky, daylight), and the chase camera below
      let bright5 = 0;
      { d.scenery.group.visible = false; d.scene.background = flat; const a5 = 20 * Math.PI / 180; d.setPose({ x: at.x, y: at.y, eye: 5, tx: at.x + Math.sin(a5) * 8.66, ty: at.y - Math.cos(a5) * 8.66, th: 0, fov: 62 });
        for (let i = 0; i < 8; i++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.05); } window.__v3dView.frame(0.05); g.drawImage(c, 0, 0, 320, 180);
        const px5 = g.getImageData(0, 0, 320, 180).data; let b5 = 0; for (let q = 0; q < 320 * 180; q++) if (px5[q * 4] * 0.3 + px5[q * 4 + 1] * 0.59 + px5[q * 4 + 2] * 0.11 > 180) b5++; bright5 = b5 / 57600; d.scenery.group.visible = true; d.scene.background = bg0; }
      // W1: the chase view with the boat in the sea (the pose shots above hide the boat): the boat goes to the spot, the camera back to the game's own, and the crest-to-trough height at the boat is measured over a minute
      const inst = KOS.App.run.inst; if (S.dark) Object.defineProperty(inst.view3dFeed(), 'sky', { configurable: true, get: () => ({ dark: S.dark, flash: 0 }) }); inst.boat.x = at.x; inst.boat.y = at.y; inst.boat.speed = 0; d.setPose(null); window.__v3dView.setCamera('chase');
      for (let i = 0; i < 40; i++) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.05); }
      inst.boat.speed = 2.5; { const t0 = performance.now(); while (performance.now() - t0 < 1800) { await new Promise(r => requestAnimationFrame(r)); KOS.View3D.frame(0.05); } } // the chase shot is of a boat under way (wake, the reflection riding with it), not one parked
      window.__v3dView.frame(0.05); g.drawImage(c, 0, 0, 320, 180); const pxc = g.getImageData(0, 90, 320, 90).data; let bc = 0; for (let q = 0; q < 320 * 90; q++) if (pxc[q * 4] * 0.3 + pxc[q * 4 + 1] * 0.59 + pxc[q * 4 + 2] * 0.11 > 215) bc++; const brightChase = bc / 28800; let pr = 0, pg = 0, pb = 0; for (let q = 0; q < 320 * 45; q++) { const o = (320 * 45 + q) * 4; pr += pxc[o]; pg += pxc[o + 1]; pb += pxc[o + 2]; } const tint = { r: pr / 14400, g: pg / 14400, b: pb / 14400 }; /* the foreground band of the chase frame: the mean water colour (W2 review: sea-blue, never olive) */ /* W2 round 2: the column below the hull (full-resolution rows 470-620, x 570-630 of the 1280 x 720 frame): the boat's reflection must be broken by ripples, not a clean mirror; mean |row-to-row luminance step| there (a coherent vertical mirror scores low) */ const full = document.createElement('canvas'); full.width = c.width; full.height = c.height; const fg = full.getContext('2d', { willReadFrequently: true }); fg.drawImage(c, 0, 0); const sx = c.width / 1280, sy = c.height / 720, colW = Math.max(2, Math.round(60 * sx)), colH = Math.round(150 * sy), cd = fg.getImageData(Math.round(570 * sx), Math.round(470 * sy), colW, colH).data; const sd = [fg.getImageData(Math.round(470 * sx), Math.round(470 * sy), colW, colH).data, fg.getImageData(Math.round(670 * sx), Math.round(470 * sy), colW, colH).data], meanL = d0 => { let q = 0; for (let i = 0; i < d0.length; i += 4) q += d0[i] * 0.3 + d0[i + 1] * 0.59 + d0[i + 2] * 0.11; return q / (d0.length / 4); }; const colDiff = Math.abs(meanL(cd) - (meanL(sd[0]) + meanL(sd[1])) / 2); let colStep = 0; for (let y = 1; y < colH; y++) for (let x = 0; x < colW; x++) { const o = (y * colW + x) * 4, q = ((y - 1) * colW + x) * 4; colStep += Math.abs((cd[o] * 0.3 + cd[o + 1] * 0.59 + cd[o + 2] * 0.11) - (cd[q] * 0.3 + cd[q + 1] * 0.59 + cd[q + 2] * 0.11)); } colStep /= (colH - 1) * colW; const chaseUrl = c.toDataURL('image/jpeg', 0.9); window.__v3dView.setCamera('cockpit'); inst.boat.speed = 0;
      // W1: the hull sits on the drawn surface: the nine hull samples of layers/common.js ride() (an Optimist-sized hull, 2.3 x 1.1 m) over a minute; the worst the water stands above the least-squares hull plane at a sample point (m)
      let hull = 0; { const SZ = [-1, -0.5, 0, 0.5, 1, -0.5, -0.5, 0.5, 0.5], SX = [0, 0, 0, 0, 0, -1, 1, -1, 1], hl = 1.15, hw = 0.55; let szz = 0, sxx = 0; for (let i = 0; i < 9; i++) { szz += (SZ[i] * hl) ** 2; sxx += (SX[i] * hw) ** 2; }
        for (let q = 0; q < 240; q++) { const t = q * 0.25, hs = []; let sh = 0, sz = 0, sx = 0; for (let i = 0; i < 9; i++) { const z = SZ[i] * hl, a = SX[i] * hw, h = waves.height(at.x + a, at.y + z, t); hs.push(h); sh += h; sz += z * h; sx += a * h; } const m = sh / 9; for (let i = 0; i < 9; i++) { const plane = m + sz / szz * (SZ[i] * hl) + sx / sxx * (SX[i] * hw); hull = Math.max(hull, hs[i] - plane); } } }
      let hmin = 1e9, hmax = -1e9; for (let q = 0; q < 960; q++) { const hh = waves.height(at.x, at.y, q * 0.0625); hmin = Math.min(hmin, hh); hmax = Math.max(hmax, hh); }
      const mean = a => a.reduce((x, y) => x + y, 0) / a.length;
      Object.defineProperty(KOS.App.run.inst.view3dFeed(), 'sky', { configurable: true, value: null, writable: true }); window.__v3dView.frame(0.05);
      return { hull, meanH: hs, lumVar: mean(vars), bright: mean(brights), realBright, realVar, grain, bright5, brightChase, tint, colStep, colDiff, puddle, white: waves.sample(at.x, at.y, null).white, url, chaseUrl, c2t: hmax - hmin, swellPeak };
    }, { S });
    if (!DRY) fs.writeFileSync(path.join(OUT, 'r3-seas-' + S.name + '.jpg'), Buffer.from(m.url.split(',')[1], 'base64'));
    if (!DRY) fs.writeFileSync(path.join(OUT, 'r3-seas-chase-' + S.name + '.jpg'), Buffer.from(m.chaseUrl.split(',')[1], 'base64'));
    console.log('  column below the hull ' + S.name + ': mean row step ' + m.colStep.toFixed(2) + ', mean luminance difference to the columns either side ' + m.colDiff.toFixed(1) + '; widest clean white puddle ' + m.puddle.toFixed(0) + ' px');
    console.log('  foreground tint (chase) ' + S.name + ': rgb ' + m.tint.r.toFixed(0) + ',' + m.tint.g.toFixed(0) + ',' + m.tint.b.toFixed(0));
    rows.push({ name: S.name, colStep: m.colStep, colDiff: m.colDiff, puddle: m.puddle, tint: m.tint, grain: m.grain, bright5: m.bright5, brightChase: m.brightChase, hull: m.hull, swellPeak: m.swellPeak, c2t: m.c2t, bright: m.bright, meanH: m.meanH, lumVar: m.lumVar, realBright: m.realBright, realVar: m.realVar });
    console.log(S.name.padEnd(12), 'mean|h| ' + m.meanH.toFixed(3) + ' m', 'lum var ' + m.lumVar.toFixed(1), 'bright ' + (m.bright * 100).toFixed(2) + '%', 'crest-trough at the boat ' + m.c2t.toFixed(2) + ' m', 'hull misfit ' + (m.hull * 100).toFixed(1) + ' cm', m.swellPeak ? 'swell luminance peak ' + m.swellPeak + ' m' : '', 'white ' + m.white.toFixed(2), 'grain ' + m.grain.toFixed(1), 'bright(5 m, 30 deg down) ' + (m.bright5 * 100).toFixed(1) + '%', 'bright(chase) ' + (m.brightChase * 100).toFixed(1) + '%', '| real scene: bright ' + (m.realBright * 100).toFixed(2) + '%', 'lum var ' + m.realVar.toFixed(1));
  }
  await browser.close(); await srv.close();
  if (ONLY) { console.log('(--only run: checks skipped)'); return; }
  const v = n => rows.find(r => r.name === n);
  let bad = [];
  for (const key of ['meanH', 'lumVar']) {
    const o = ['harbour', 'bay', 'sound', 'storm'].map(n => v(n)[key]);
    // the luminance variance of the Bay and the Sound is within the run-to-run noise of the sea's phases (the Sound's extra size is height, not slope, and the variance mostly measures slope): they may differ by 30 % either way (the shallow bay also carries the depth tint's gradient), mean|h| is strict
    const tol = key === 'lumVar' ? 0.7 : 1;
    if (!(o[0] < o[1] && o[1] * tol < o[2] && o[2] < o[3])) bad.push(key + ' not ordered: ' + o.map(x => x.toFixed(3)).join(' < '));
  }
  // W1: the storm has real whitecaps: over the flat sky its water band holds at least 2 % bright pixels (foam), the calmer seas almost none (reflected clouds in the real scene decide the real-scene variance, so that number is only printed)
  if (!(v('storm').bright > 0.001 && v('storm').bright > 5 * Math.max(v('harbour').bright, v('bay').bright, 0.0002))) bad.push('storm whitecaps: bright fraction ' + (v('storm').bright * 100).toFixed(2) + ' % (want > 0.1 % of pixels over 150 of 255 and > 5 x the calm seas: small broken crest patches at a grazing 2.6 m eye)');
  // W1 upper bounds (the checks above reward exaggeration): the sea must stay plausible against a 2.3 m Optimist and a 2.6 m eye
  if (v('sound').meanH > 0.25) bad.push('Sound mean|h| ' + v('sound').meanH.toFixed(3) + ' m > 0.25');
  if (v('storm').meanH > 0.5) bad.push('storm mean|h| ' + v('storm').meanH.toFixed(3) + ' m > 0.5');
  if (v('sound').c2t > 1.6) bad.push('Sound crest-to-trough at the boat ' + v('sound').c2t.toFixed(2) + ' m > 1.6');
  if (v('storm').c2t > 2.8) bad.push('storm crest-to-trough at the boat ' + v('storm').c2t.toFixed(2) + ' m > 2.8');
  if (v('harbour').c2t > 0.5) bad.push('harbour crest-to-trough ' + v('harbour').c2t.toFixed(2) + ' m > 0.5');
  // W1: the same in the real frame under the dark sky (foam must not be crushed by it): foam pixels brighter than 180 of 255 in the water rows, well above what the Sound shows
  if (!(v('storm').realBright > 0.0025)) bad.push('storm whitecaps in the real dark-sky frame: ' + (v('storm').realBright * 100).toFixed(2) + ' % bright pixels (want > 0.25 %; the Sound is not compared: the crisp reflections of the round-2 look brighten it too)');
  for (const r of rows) { if (['bay', 'sound', 'storm'].includes(r.name)) { const lum = 0.3 * r.tint.r + 0.59 * r.tint.g + 0.11 * r.tint.b; if (!(r.tint.b >= r.tint.r + 15 && lum >= (r.name === 'storm' ? 55 : 75))) bad.push(r.name + ' chase foreground water is not sea-blue: rgb ' + r.tint.r.toFixed(0) + ',' + r.tint.g.toFixed(0) + ',' + r.tint.b.toFixed(0) + ' (want B >= R + 15 and luminance >= 75, 55 under the dark storm sky; olive reads as land)'); } if (r.bright5 > 0.12) bad.push(r.name + ' bright fraction from a 5 m eye looking down 30 deg ' + (r.bright5 * 100).toFixed(1) + ' % > 12 %'); if (r.brightChase > 0.25) bad.push(r.name + ' bright fraction in the chase view ' + (r.brightChase * 100).toFixed(1) + ' % > 25 %'); }
  // W2 round 3: no oily mirror under the boat in the Bay and the Sound: the mean luminance of the column below the hull stays within 12 of the columns either side (a smooth dark or bright wedge, such as an upside-down sail, fails; the first W2 scored 16, runs of the current look 2-10); the row-step metric is printed only (too noisy to guard)
  for (const n of ['bay', 'sound']) if (!(v(n).colDiff <= 12)) bad.push(n + ' the column below the hull is a coherent mirror wedge: mean luminance differs ' + v(n).colDiff.toFixed(1) + ' from the columns either side (> 12)');
  // W2 round 3: no clean white cloud puddles at the 2.6 m eye in the open seas: the widest run of bright uniform water pixels stays under 140 px of 1280 (runs of this look 35-115, the review's frames 160 and more; calm harbour water may mirror a cloud in streaks and is not held to it)
  for (const n of ['bay', 'sound', 'storm']) if (!(v(n).puddle < 140)) bad.push(n + ' clean white cloud puddle ' + v(n).puddle.toFixed(0) + ' px wide >= 140');
  // W2: the crisp ripple glints of the round-2 look (bee1b23: the bay scores about 29 here) are wanted; what is not wanted is TV static, so the grain stays below 45 in every sea and the sheltered harbour is calmer than the open bay
  { for (const r of rows) if (r.grain > 45) bad.push(r.name + ' grain (high-pass energy) ' + r.grain.toFixed(1) + ' > 45'); if (!(v('harbour').grain < v('bay').grain)) bad.push('harbour grain ' + v('harbour').grain.toFixed(1) + ' not below the bay ' + v('bay').grain.toFixed(1)); }
  if (v('storm').bright > 0.12) bad.push('storm bright fraction ' + (v('storm').bright * 100).toFixed(2) + ' % > 12 % (foam must not paint whole faces)');
  if (!(v('swell-cross').swellPeak >= 45 && v('swell-cross').swellPeak <= 80)) bad.push('swell luminance spectrum peaks at ' + v('swell-cross').swellPeak + ' m (want 45-80 m: the swell wavelength is about 66 m at tp 6.5 s)');
  // W1: the boat sits on the surface that is drawn: the water never stands more than 22 cm (the hull's draught is of that order; the short chop below the hull's length cannot be followed by any plane) above the hull's least-squares plane at any of the nine hull samples, in any of the five seas
  for (const r of rows) if (r.hull > 0.22) bad.push(r.name + ' hull misfit ' + (r.hull * 100).toFixed(1) + ' cm > 22 cm');
  if (errs.length) bad.push(errs.length + ' console errors');
  if (bad.length) { console.error('FAIL: ' + bad.join('; ')); process.exit(1); }
  console.log('ok: mean height and luminance variance ordered harbour < bay < Sound < storm');
})().catch(e => { console.error(e); process.exit(1); });
