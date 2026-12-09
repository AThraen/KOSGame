// Sailor review shots and checks (R7, design spec 8.4 / 8.5): renders the new skinned sailors in headless Chrome (real GL, no window) and checks the figures on the pixels.
//   docs/screenshots/view3d-sailors/r3-sailor-builds.jpg   a turntable of the three builds (kid, youth, adult), four views each (front, three-quarter, side, back), at rest
//   docs/screenshots/view3d-sailors/r3-sailor-looks.jpg    the five hair styles and the three headgear, front and back
//   docs/screenshots/view3d-sailors/r3-sailor-poses.jpg    helmHike and railSit through the IK, from the side and the back
// Checks (exit code 1 on a failure):
//   palettes   three figures with three different palettes drawn by ONE shader program: the jacket pixels read back carry each palette's dominant colour (the step-0 spike of R7, kept as a test)
//   draw calls one draw call per figure (renderer.info.render.calls), one program for all of them, no more than one material per distinct palette
//   joints     every silhouette (rest pose, a hiking pose, arms raised) is ONE connected blob: no gap at the shoulders, elbows, wrists, hips, knees, ankles or neck
//   no network no request leaves the page except same-origin file loads; no model or texture file is requested
//   rib        (R8c) docs/superpowers/specs/view3d-shots/r3-rib-stand-planing.jpg, r3-rib-sit.jpg, r3-rib-cockpit.jpg: the RIB driver standing at the wheel while planing, sitting on the bolster seat, and the cockpit camera's view of the hands
//   boats      (R8b) docs/superpowers/specs/view3d-shots/r3-29er-trapeze.jpg, r3-hboat-rail.jpg, r3-j70-bow.jpg: the real game boats in 3D with the crew on the wire, on the rail, hoisting at the mast
// usage: node tools/view3d-sailor-shots.js [outDir]
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const SHOTS = path.join(ROOT, 'docs', 'superpowers', 'specs', 'view3d-shots'); // the R8d close-ups and the boat shots
const OLD_FLEET = { high: [695, 950, 1212], med: [461, 768, 280] }; // draw calls of the 11-boat J/70 fleet at 20 / 70 / 140 m before R8d (measured on the R8c tree)
const OUT = process.argv.slice(2).find(a => !a.startsWith('--')) || path.join(ROOT, 'docs', 'screenshots', 'view3d-sailors');

(async () => {
  const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
  const { serve } = require(path.join(ROOT, 'tools', 'serve'));
  const srv = await serve({ port: 0 });
  fs.mkdirSync(OUT, { recursive: true }); fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 960 } });
  let bad = 0;
  const reqs = [];
  page.on('request', r => reqs.push(r.url()));
  page.on('pageerror', e => { bad++; console.error('pageerror', e.message); });
  page.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) { bad++; console.error('console.error', m.text()); } });
  const ok = (c, msg) => { if (!c) { bad++; console.error('FAIL ' + msg); } else console.log('ok   ' + msg); };
  await page.goto(srv.url + 'manifest.webmanifest');
  const R = await page.evaluate(async origin => {
    const THREE = await import(origin + '/view3d/vendor/three.module.min.js');
    const S = await import(origin + '/view3d/sailors/index.js');
    const { OPTI_BODY, createBodyPoser } = await import(origin + '/view3d/rig.js');
    const W = 1200, H = 900, COLS = 4, ROWS = 3, CW = W / COLS, CH = H / ROWS;
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H; cv.id = 'cv'; cv.style.cssText = 'position:fixed;left:0;top:0';
    document.body.style.margin = '0'; document.body.appendChild(cv);
    const renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, preserveDrawingBuffer: true });
    renderer.setPixelRatio(1); renderer.setSize(W, H, false); renderer.setScissorTest(true);
    const scene = new THREE.Scene(); scene.background = new THREE.Color(0xc9d6e2);
    scene.add(new THREE.HemisphereLight(0xffffff, 0x6a7886, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(2, 4, 3); scene.add(sun);
    const cam = new THREE.PerspectiveCamera(30, CW / CH, 0.1, 50);
    const out = { checks: {} };
    const quality = { shadows: 0, sailors: { lod0: 30, lod1: 80, lod2: 160 } };

    // looks for the three builds: a kid (opti), a youth (29er) and an adult (hboat), with chosen palettes so the colours differ clearly
    const mk = (cls, idx, over) => { const l = S.looksFor({ cls, index: idx, sailNo: '777' }); return Object.assign(l, over, { palette: over && over.palette ? over.palette : l.palette }); };
    const PAL = (skin, jacket, trousers, gear, hair, accent) => [skin, jacket, trousers, '#222222', gear, hair, accent, '#14161a'];
    const looks = [
      mk('opti', 0, { hairStyle: 'short', gear: 'bucket', palette: PAL('#f6c39f', '#e8323c', '#23304a', '#1f5fbf', '#5a3720', '#1f5fbf') }),
      mk('29er', 0, { hairStyle: 'long', gear: 'cap', palette: PAL('#c68154', '#18a957', '#1c1f24', '#f4f4f0', '#2b1d14', '#18a957') }),
      mk('hboat', 0, { hairStyle: 'curly', gear: 'cap', palette: PAL('#ffdfc4', '#2b6cb0', '#5b6670', '#2b3f6b', '#b8b8c0', '#2b6cb0') }),
    ];
    const sailors = looks.map(l => S.createSailor({ look: l, quality, firstPerson: false }));
    sailors.forEach(s => { s.group.visible = false; scene.add(s.group); });
    const info = renderer.info;

    function view(s, k, azi, pose) { // camera orbit round the figure: azi 0 = from the front (the figure faces -Z)
      const hgt = s.look.H, cx = s.group.position.x, tz = 0.0;
      const d = hgt * 2.35, a = azi * Math.PI / 180;
      cam.position.set(-Math.sin(a) * d, hgt * 0.55, -Math.cos(a) * d);
      cam.lookAt(0, hgt * 0.5, 0);
      cam.updateMatrixWorld(true);
    }
    const cell = (c, r) => { renderer.setViewport(c * CW, H - (r + 1) * CH, CW, CH); renderer.setScissor(c * CW, H - (r + 1) * CH, CW, CH); };
    const AZ = [0, 40, 90, 180];
    const flat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const gl = renderer.getContext();
    function components(rowCells) { // silhouette connectivity of one cell (white on black): the number of blobs of at least 40 pixels
      const px = new Uint8Array(CW * CH * 4);
      gl.readPixels(rowCells.x, rowCells.y, CW, CH, gl.RGBA, gl.UNSIGNED_BYTE, px);
      const on = new Uint8Array(CW * CH), seen = new Uint8Array(CW * CH);
      for (let i = 0; i < CW * CH; i++) on[i] = px[i * 4] > 128 ? 1 : 0;
      const sizes = [], st = [];
      for (let i = 0; i < CW * CH; i++) {
        if (!on[i] || seen[i]) continue;
        let n = 0; st.push(i); seen[i] = 1;
        while (st.length) {
          const p = st.pop(); n++; const x = p % CW, y = (p / CW) | 0;
          for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
            const nx = x + dx, ny = y + dy; if (nx < 0 || ny < 0 || nx >= CW || ny >= CH) continue; const q = ny * CW + nx;
            if (on[q] && !seen[q]) { seen[q] = 1; st.push(q); }
          }
        }
        sizes.push(n);
      }
      return sizes.filter(n => n >= 40);
    }
    function silhouettes(list, label) { // list: [{ s, az }] one cell each; returns the blob counts
      const res = [];
      scene.overrideMaterial = flat; scene.background = new THREE.Color(0x000000);
      renderer.setClearColor(0x000000, 1);
      list.forEach((it, i) => {
        sailors.forEach(x => { x.group.visible = false; }); it.s.group.visible = true;
        const c = i % COLS, r = (i / COLS) | 0; cell(c, r); renderer.setClearColor(0x000000, 1); renderer.clear(); view(it.s, i, it.az);
        renderer.render(scene, cam);
        res.push({ label: label + ' ' + it.name + ' az' + it.az, blobs: components({ x: c * CW, y: H - (r + 1) * CH }) });
      });
      scene.overrideMaterial = null; scene.background = new THREE.Color(0xc9d6e2);
      return res;
    }
    const T = S.newTargets;
    const restPose = s => { // the rest pose: bones at their rest transforms (nothing posed yet) -- bring the figure back by resetting bone transforms
      for (const b of s.skeleton.list) { b.quaternion.identity(); b.position.fromArray(s.skeleton.off[b.name]); }
      s.group.updateMatrixWorld(true);
    };

    // ---- 1. the turntable of the three builds (rest pose): the colour sheet, then the silhouette pass
    sailors.forEach(restPose);
    const sheet = (list, rowsLabel) => {
      renderer.setClearColor(0xc9d6e2, 1);
      list.forEach((it, i) => {
        sailors.forEach(x => { x.group.visible = false; }); it.s.group.visible = true;
        const c = i % COLS, r = (i / COLS) | 0; cell(c, r); renderer.clear(); view(it.s, i, it.az); renderer.render(scene, cam);
      });
    };
    const cells = []; sailors.forEach((s, r) => AZ.forEach(az => cells.push({ s, az, name: s.look.build })));
    out.rest = silhouettes(cells, 'rest');
    renderer.setScissorTest(true);
    sheet(cells);
    out.sheet1 = cv.toDataURL('image/jpeg', 0.88);
    // draw calls: one figure alone = one call; all three visible = three calls; one program
    sailors.forEach(x => { x.group.visible = true; x.group.position.x = 0; });
    renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H); renderer.render(scene, cam);
    out.calls = info.render.calls; out.programs = info.programs.filter(p => /kos-sailor-v1/.test(p.cacheKey)).length; out.tris = info.render.triangles;
    renderer.setScissorTest(true);
    sailors.forEach(x => { x.group.visible = false; });

    // ---- 2. palettes through one program: the jacket pixel of each figure carries its palette's dominant colour
    {
      sailors.forEach((x, i) => { x.group.visible = true; x.group.position.set((i - 1) * 0.9, 0, 0); });
      cam.position.set(0, 1.0, -4.5); cam.lookAt(0, 0.9, 0); cam.updateMatrixWorld(true); cam.fov = 40; cam.aspect = W / H; cam.updateProjectionMatrix();
      renderer.setScissorTest(false); renderer.setViewport(0, 0, W, H); renderer.setClearColor(0xc9d6e2, 1); renderer.clear(); renderer.render(scene, cam);
      out.palettes = sailors.map((x, i) => {
        const bd = S.BUILDS[x.look.build], v = new THREE.Vector3(x.group.position.x + bd.sw * 0.55 * x.scale, 0, 0);
        const jacketY = x.look.H * 0.62; v.y = jacketY; v.project(cam);
        const px = new Uint8Array(4); gl.readPixels(Math.round((v.x + 1) / 2 * W), Math.round((v.y + 1) / 2 * H), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        return { jacket: x.look.palette[1], px: Array.from(px.slice(0, 3)) };
      });
      sailors.forEach(x => { x.group.visible = false; x.group.position.set(0, 0, 0); });
      cam.fov = 30; cam.aspect = CW / CH; cam.updateProjectionMatrix(); renderer.setScissorTest(true);
    }

    // ---- 3. the hair styles and the headgear (front and back)
    {
      const ls = []; const base = S.looksFor({ cls: 'hboat', index: 1, sailNo: '5' });
      const hairs = ['short', 'long', 'curly', 'bun', 'cap'], gears = [null, 'cap', 'bucket', 'helmet'];
      const items = [];
      hairs.forEach((h, i) => { const l = Object.assign({}, base, { build: 'youth', H: 1.55, hairStyle: h, gear: h === 'cap' ? 'cap' : null, palette: base.palette.slice() }); items.push(l); });
      gears.slice(1).forEach(g => items.push(Object.assign({}, base, { build: 'youth', H: 1.55, hairStyle: 'short', gear: g, palette: base.palette.slice() })));
      const ss = items.map(l => { const s = S.createSailor({ look: l, quality, firstPerson: false }); scene.add(s.group); s.group.visible = false; return s; });
      renderer.setScissorTest(true); renderer.setClearColor(0xc9d6e2, 1);
      const W2 = 1200, cellsL = [];
      // eight figures: two rows of four views each (front / back) -> use 4 columns x 3 rows = 12 cells: five hair styles + three headgear = 8 figures, front and back = 16: two sheets joined vertically in one canvas
      const place = [];
      ss.forEach((s, i) => { place.push({ s, az: 0 }); place.push({ s, az: 180 }); });
      // 16 cells on a 4 x 4 grid: shrink the viewport rows
      const ROWS2 = 4, CH2 = H / ROWS2;
      renderer.setClearColor(0xc9d6e2, 1); renderer.setScissorTest(false); renderer.clear(); renderer.setScissorTest(true);
      place.forEach((it, i) => {
        ss.forEach(x => { x.group.visible = false; }); it.s.group.visible = true;
        const c = i % COLS, r = (i / COLS) | 0; renderer.setViewport(c * CW, H - (r + 1) * CH2, CW, CH2); renderer.setScissor(c * CW, H - (r + 1) * CH2, CW, CH2);
        const hgt = it.s.look.H, d = hgt * 1.3, a = it.az * Math.PI / 180;
        cam.aspect = CW / CH2; cam.fov = 26; cam.updateProjectionMatrix();
        cam.position.set(-Math.sin(a) * d, hgt * 0.86, -Math.cos(a) * d); cam.lookAt(0, hgt * 0.86, 0); cam.updateMatrixWorld(true);
        renderer.render(scene, cam);
      });
      out.sheet2 = cv.toDataURL('image/jpeg', 0.88);
      ss.forEach(s => s.dispose());
      cam.aspect = CW / CH; cam.fov = 30; cam.updateProjectionMatrix();
    }

    // ---- 4. poses through the IK: helmHike (opti anchors) from the side and the back, railSit; silhouettes of the posed figures too
    {
      const posed = [];
      const run = (s, kind, spec, vw, boat, R) => {
        const poser = createBodyPoser(spec), A = S.newAnchors(), Tg = S.newTargets(), st = S.newPoseState();
        let p; for (let i = 0; i < 60; i++) p = poser.pose(boat, 0.05);
        const view = Object.assign({ poser: p }, vw); S.poseAnchors(boat, view, R, A);
        for (let i = 0; i < 80; i++) { S.poseFor(kind, A, boat, s.look, Tg, st, 0.05); s.setPose(Tg, 0.05); }
        s.group.updateMatrixWorld(true);
        return { A, Tg };
      };
      const hl = mk('opti', 0, { hairStyle: 'long', gear: 'bucket', palette: PAL('#f6c39f', '#ff7a3d', '#23304a', '#1f5fbf', '#8a4b2a', '#1f5fbf') });
      const h1 = S.createSailor({ look: hl, quality, firstPerson: false }); scene.add(h1.group);
      run(h1, 'helmHike', OPTI_BODY, { tiller: { y: 0.38, z: 1.0, len: 0.75 } }, { tack: 'starboard', hike: 1, rudder: 0.1, boom: -0.4, heel: 0.15 }, { boom: 1.4, boomY: 0.6, mastZ: -0.3 });
      h1.group.visible = false;
      // an arms-up and a hiking pose for the silhouette check of the other builds: a generic pose built from numbers
      const generic = (s, up) => {
        const Tg = S.newTargets(), H = s.look.H;
        Object.assign(Tg.hip, { x: 0, y: H * 0.5, z: 0 }); Object.assign(Tg.head, { x: 0, y: H * 0.92, z: -0.02 });
        Tg.handOn[0] = Tg.handOn[1] = true;
        Object.assign(Tg.hand[0], { x: -0.25, y: up ? H * 1.15 : H * 0.55, z: -0.3 }); Object.assign(Tg.hand[1], { x: 0.25, y: up ? H * 1.15 : H * 0.6, z: -0.2 });
        Object.assign(Tg.foot[0], { x: -0.12, y: 0, z: -0.1 }); Object.assign(Tg.foot[1], { x: 0.12, y: 0.04, z: 0.1 });
        Object.assign(Tg.knee[0], { x: -0.14, y: H * 0.28, z: -0.35 }); Object.assign(Tg.knee[1], { x: 0.14, y: H * 0.28, z: -0.2 }); Tg.kneeOn[0] = Tg.kneeOn[1] = true;
        for (let i = 0; i < 40; i++) s.setPose(Tg, 0.05);
        s.group.updateMatrixWorld(true);
      };
      const pc = [];
      sailors.forEach(s => { generic(s, true); AZ.forEach(az => pc.push({ s, az, name: s.look.build + ' arms-up' })); });
      out.up = silhouettes(pc, 'up');
      const pc2 = [];
      sailors.forEach(s => { generic(s, false); AZ.forEach(az => pc2.push({ s, az, name: s.look.build + ' reach' })); });
      out.reach = silhouettes(pc2, 'reach');
      // the poses sheet: helmHike (side, back), railSit (side, back) for the hboat helm
      const hb = S.looksFor({ cls: 'hboat', index: 0, sailNo: '9' });
      const h2 = S.createSailor({ look: hb, quality, firstPerson: false }); scene.add(h2.group); h2.group.visible = false;
      const railBodySpec = { head: { x: 0.55, dx: 0.2, y: 1.55, dy: -0.1, z: 1.45, dz: 0.05 }, hip: { x: 0.75, dx: 0.05, y: 0.74, dy: 0, z: 1.5 }, sheet: { x: 0.28, dx: 0.05, y: 1.05, z: 1.1 }, tiller: { x: 0.28, dx: 0.1, y: 0.98, z: 1.85 }, knee: [[0.45, 0.86, 1.2], [0.45, 0.86, 1.4]], foot: [[0.25, 0.3, 1.14], [0.25, 0.3, 1.34]], hipOff: [[0, 0, -0.1], [0, 0, 0.12]], shF: [-0.12, -0.3, -0.12], shA: [-0.02, -0.3, 0.18], vest: [0.05, -0.38, 0.02], lean: [0.2, 0.15], duck: 0.3 };
      const r2 = run(h2, 'railSit', railBodySpec, { tiller: { y: 0.88, z: 3.7, len: 1.6 } }, { tack: 'starboard', hike: 0.6, rudder: -0.05, boom: -0.3, heel: 0.2 }, { boom: 3.4, boomY: 1.5, mastZ: -1.45 });
      const items = [{ s: h1, az: 90, hip: [0.56, 0.36, 0.42] }, { s: h1, az: 180, hip: [0.56, 0.36, 0.42] }, { s: h2, az: 90, hip: [0.75, 0.74, 1.5] }, { s: h2, az: 180, hip: [0.75, 0.74, 1.5] }];
      renderer.setScissorTest(false); renderer.setClearColor(0xc9d6e2, 1); renderer.clear(); renderer.setScissorTest(true);
      items.forEach((it, i) => {
        sailors.forEach(x => { x.group.visible = false; }); h1.group.visible = it.s === h1; h2.group.visible = it.s === h2;
        const c = i % 2, r = (i / 2) | 0, vw = W / 2, vh = H / 2;
        renderer.setViewport(c * vw, H - (r + 1) * vh, vw, vh); renderer.setScissor(c * vw, H - (r + 1) * vh, vw, vh);
        cam.aspect = vw / vh; cam.fov = 30; cam.updateProjectionMatrix();
        const d = it.s.look.H * 2.6, hx = it.hip[0], hz = it.hip[2], hy = it.s.look.H * 0.45;
        if (it.az === 90) cam.position.set(hx + d, hy + 0.2, hz); else cam.position.set(hx, hy + 0.2, hz + d);
        cam.lookAt(hx, hy, hz); cam.updateMatrixWorld(true);
        renderer.render(scene, cam);
      });
      out.sheet3 = cv.toDataURL('image/jpeg', 0.88);
      h1.dispose(); h2.dispose();
    }
    sailors.forEach(s => s.dispose());
    out.stats = S.cacheStats();
    return out;
  }, srv.url.replace(/\/$/, ''));

  const save = (name, url) => fs.writeFileSync(path.join(OUT, name), Buffer.from(url.split(',')[1], 'base64'));
  save('r3-sailor-builds.jpg', R.sheet1); save('r3-sailor-looks.jpg', R.sheet2); save('r3-sailor-poses.jpg', R.sheet3);
  console.log('wrote ' + path.join(OUT, 'r3-sailor-builds.jpg'));

  // palettes through one program: the jacket pixel's dominant channel matches the palette's
  const dom = hex => { const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)); return c.indexOf(Math.max(...c)); };
  const hexOf = p => p.map(v => v.toString(16).padStart(2, '0')).join('');
  R.palettes.forEach((p, i) => ok(dom(p.jacket) === p.px.indexOf(Math.max(...p.px)) && Math.max(...p.px) > 40, 'palette ' + i + ': jacket ' + p.jacket + ' reads back as rgb(' + p.px.join(',') + ')'));
  ok(new Set(R.palettes.map(p => p.px.join(','))).size === 3, 'three palettes give three different jacket pixels');
  ok(R.calls === 3, 'draw calls: three figures draw in three calls (' + R.calls + ')');
  ok(R.programs === 1, 'one shader program for all palettes (' + R.programs + ')');
  for (const k of ['rest', 'up', 'reach']) {
    const bl = R[k].filter(c => c.blobs.length !== 1);
    ok(bl.length === 0 && R[k].length === 12, 'joints (' + k + '): all ' + R[k].length + ' silhouettes are one connected blob' + (bl.length ? '; broken: ' + bl.map(c => c.label + ' ' + JSON.stringify(c.blobs)).join(' | ') : ''));
  }
  ok(R.stats.geometries === 0 && R.stats.materials === 0 && R.stats.geometryRefs === 0 && R.stats.materialRefs === 0, 'caches refcount to zero after every figure is disposed ' + JSON.stringify(R.stats));
  const foreign = reqs.filter(u => !u.startsWith(srv.url) && !u.startsWith('data:') && !u.startsWith('blob:'));
  const assets = reqs.filter(u => /\.(glb|gltf|fbx|obj|png|jpe?g|webp|hdr|ktx2?)(\?|$)/i.test(u));
  ok(foreign.length === 0, 'no request left the origin' + (foreign.length ? ': ' + foreign.slice(0, 3).join(' ') : ''));
  ok(assets.length === 0, 'no model or texture file was requested' + (assets.length ? ': ' + assets.join(' ') : ''));
  // the in-page helpers, installed once per page: place the camera, render, and measure
  const HELPERS = () => {
    window.__shot = {
      helm(b) { const m = window.__v3dView.debug.views.get(b).model, v = m.head.clone(); m.root.updateMatrixWorld(true); m.root.localToWorld(v); return v; },
      stats(d) { const info = d.renderer.info; info.autoReset = false; info.reset(); d.renderer.render(d.scene, d.camera); const o = { calls: info.render.calls, tris: info.render.triangles }; info.autoReset = true; return o; },
      crewTris(d) { let n = 0, figs = 0; d.scene.traverse(o => { if (o.isSkinnedMesh && o.userData.sailor && o.geometry.index) { let vis = true; for (let p = o; p; p = p.parent) if (!p.visible) { vis = false; break; } if (vis && d.camera.layers.test(o.layers)) { n += o.geometry.index.count / 3; figs++; } } }); return { tris: n, figs }; },
      lum(cv) { const t = document.createElement('canvas'); t.width = 64; t.height = 36; const g = t.getContext('2d'); g.drawImage(cv, 0, 0, 64, 36); const px = g.getImageData(0, 0, 64, 36).data; let s = 0; for (let i = 0; i < px.length; i += 4) s += (px[i] + px[i + 1] + px[i + 2]) / 3; return Math.round(s / (px.length / 4)); },
      jacket(cv, hex) { // pixels of the middle 50 x 70 percent of the picture whose chromaticity is near the jacket's (and not dark): the count
        const w = 320, h = 180, t = document.createElement('canvas'); t.width = w; t.height = h; const g = t.getContext('2d'); g.drawImage(cv, 0, 0, w, h);
        const x0 = w * 0.25, y0 = h * 0.15, x1 = w * 0.75, y1 = h * 0.85, px = g.getImageData(x0, y0, x1 - x0, y1 - y0).data;
        const c = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)), cs = c[0] + c[1] + c[2], ch = c.map(v => v / cs);
        let n = 0; for (let i = 0; i < px.length; i += 4) { const s = px[i] + px[i + 1] + px[i + 2]; if (s < 90) continue; const d = Math.hypot(px[i] / s - ch[0], px[i + 1] / s - ch[1], px[i + 2] / s - ch[2]); if (d < 0.15) n++; } return n;
      },
      skeletonBox(d, sailor) { // the screen-space box of the figure's bones: [width, height] in pixels
        const cam = d.camera, cv = d.renderer.domElement, V = cam.position.clone(); let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
        sailor.group.updateMatrixWorld(true);
        for (const bn of sailor.skeleton.list) { bn.getWorldPosition(V); V.project(cam); const px = (V.x + 1) / 2 * cv.width, py = (1 - V.y) / 2 * cv.height; x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); }
        return [x1 - x0, y1 - y0];
      },
    };
  };
  // ---- 5. the sailors in the real boats (R8b): the game itself in 3D, one shot each: the 29er crew on the trapeze, the H-boat crew on the rail, the J/70 bow person hoisting the kite
  //   r3-29er-trapeze.jpg  r3-hboat-rail.jpg  r3-j70-bow.jpg    asserted: the file is not empty, not black, not blown out; the crew are skinned sailors; the pose weight / hoist travel are what the shot is about
  const boatShots = [
    { cls: '29er', file: 'r3-29er-trapeze.jpg', hike: 1, spi: false, need: 'trapW', cam: (b, L, f, r, sg) => ({ x: b.x + f.x * 3.4 + sg * r.x * 3.6, y: b.y + f.y * 3.4 + sg * r.y * 3.6, eye: 1.5, th: 0.9, fov: 54, side: 1.0 }) },
    { cls: 'hboat', file: 'r3-hboat-rail.jpg', hike: 1, spi: false, need: 'rail', cam: (b, L, f, r, sg) => ({ x: b.x + sg * r.x * 6.2 - f.x * 1.0, y: b.y + sg * r.y * 6.2 - f.y * 1.0, eye: 1.6, th: 0.9, fov: 54 }) },
    { cls: 'j70', file: 'r3-j70-bow.jpg', hike: 0.6, spi: true, need: 'hoist', cam: (b, L, f, r, sg) => ({ x: b.x + f.x * 2.6 + sg * r.x * 3.4, y: b.y + f.y * 2.6 + sg * r.y * 3.4, eye: 1.7, th: 1.2, fov: 58, ahead: 1.4 }) },
  ];
  // R8c: the RIB (free sailing as the RIB): the driver standing at the wheel on the plane, sitting on the bolster seat when stopped; the cockpit camera sees the hands and not the torso
  boatShots.push(
    { cls: 'rib', file: 'r3-rib-stand-planing.jpg', need: 'stand', set: b => { b.speed = 9; b.planing = true; b.throttle = 0.8; b.rudder = 0.3; b.yawRate = 0.3; }, cam: (b, L, f, r) => ({ x: b.x - f.x * 3.2 + r.x * 2.6, y: b.y - f.y * 3.2 + r.y * 2.6, eye: 1.9, th: 1.3, fov: 52, ahead: -0.5 }) },
    { cls: 'rib', file: 'r3-rib-sit.jpg', need: 'sit', set: b => { b.speed = 0; b.planing = false; b.throttle = 0; b.rudder = 0; b.yawRate = 0; }, cam: (b, L, f, r) => ({ x: b.x - f.x * 3.0 + r.x * 2.4, y: b.y - f.y * 3.0 + r.y * 2.4, eye: 1.7, th: 1.0, fov: 52, ahead: -0.5 }) },
    { cls: 'rib', file: 'r3-rib-cockpit.jpg', need: 'cockpit', cockpit: true, set: b => { b.speed = 0; b.planing = false; b.throttle = 0; b.rudder = 0.4; b.yawRate = 0; }, cam: () => ({}) },
  );
  for (const S of boatShots) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
    const pg = await ctx.newPage();
    pg.on('pageerror', e => { bad++; console.error('pageerror', e.message); });
    pg.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) { bad++; console.error('console.error', m.text()); } });
    const preq = []; pg.on('request', r => preq.push(r.url()));
    await pg.goto(srv.url + '?world=true#perf=3&v3dq=high');
    await pg.waitForFunction(() => window.KOS && KOS.App && KOS.View3D, null, { timeout: 20000 });
    await pg.evaluate(c => { KOS.Storage.saveProfile({ name: 'P', sailNo: '1' }); KOS.Storage.saveSettings({ sound: false, unlockAll: true }); KOS.App.play('sail.free.' + c, { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro(); }, S.cls);
    await pg.waitForTimeout(500);
    await pg.evaluate(() => KOS.View3D.set(true));
    await pg.waitForFunction(() => KOS.View3D.active, null, { timeout: 30000 });
    await pg.waitForFunction(() => window.__v3dView && window.__v3dView.debug.sceneryReady, null, { timeout: 30000 });
    await pg.waitForTimeout(1200);
    await pg.evaluate(HELPERS);
    const m = await pg.evaluate(async S => {
      const v = window.__v3dView, d = v.debug, b = KOS.App.run.inst.boat, L = b.cls.length;
      const fx = Math.sin(b.heading), fy = -Math.cos(b.heading), rx = -fy, ry = fx, sg = b.tack === 'starboard' ? 1 : -1;
      KOS.View3D.setCam(S.cockpit ? 'cockpit' : 'chase');
      const setFn = S.set ? new Function('return ' + S.set)() : null;
      const camFn = new Function('return ' + S.cam)();
      const mv = d.views.get(b), model = mv && mv.model;
      const sailors = model.info.sailors, figs = model.info.sailorFigs ? model.info.sailorFigs() : [];
      const out = { sailors: sailors.length, skinned: sailors.every(s => s.mesh.isSkinnedMesh), n: 0, trapW: 0, hoist: 0, hand: 0 };
      for (let i = 0; i < 600; i++) {
        await new Promise(r => requestAnimationFrame(r));
        if (setFn) setFn(b); else { b.hike = S.hike; b.speed = Math.min(b.speed, 0.2); }
        if (S.spi) b.spinnaker = true;
        const k = camFn(b, L, { x: fx, y: fy }, { x: rx, y: ry }, sg);
        if (!S.cockpit) d.setPose({ x: k.x, y: k.y, eye: k.eye, tx: b.x + fx * (k.ahead || 0) + sg * rx * (k.side || 0), ty: b.y + fy * (k.ahead || 0) + sg * ry * (k.side || 0), th: k.th, fov: k.fov });
        KOS.View3D.frame(0.5);
        out.n = i; const last = figs[figs.length - 1]; out.trapW = last ? last.A.trapW : 0; out.hoist = last ? last.A.hoist : 0; // the player is the helm (first-person body): the figures are the crew, the last one is the trapeze crew / the bow person
        if (model.info.standW) out.standW = model.info.standW();
        if (i > 60 && (S.need === 'trapW' ? out.trapW > 0.99 : S.need === 'hoist' ? out.hoist > 0.95 : S.need === 'stand' ? out.standW > 0.99 : S.need === 'sit' ? out.standW < 0.01 : true)) break;
      }
      for (let i = 0; i < 12; i++) { await new Promise(r => requestAnimationFrame(r)); if (setFn) setFn(b); else b.hike = S.hike; if (S.spi) b.spinnaker = true; KOS.View3D.frame(0.5); out.hoist = figs[figs.length - 1] ? figs[figs.length - 1].A.hoist : 0; }
      out.hand = Math.max(...figs.map(f => f.err || 0)); if (model.info.helm) out.hand = Math.max(out.hand, model.info.helm.err);
      out.standW = model.info.standW ? model.info.standW() : 0; out.sail = model.info.sailor ? 1 : 0;
      const cv = document.getElementById('view3d-canvas'), t = document.createElement('canvas'); t.width = 64; t.height = 36;
      const g = t.getContext('2d'); g.drawImage(cv, 0, 0, 64, 36); const px = g.getImageData(0, 0, 64, 36).data; let s = 0;
      for (let i = 0; i < px.length; i += 4) s += (px[i] + px[i + 1] + px[i + 2]) / 3;
      out.lum = Math.round(s / (px.length / 4)); out.box = model.info.sailor && S.need === 'stand' ? window.__shot.skeletonBox(d, model.info.sailor) : null; out.url = cv.toDataURL('image/jpeg', 0.9);
      return out;
    }, { cls: S.cls, hike: S.hike, spi: S.spi, need: S.need, cam: S.cam.toString(), set: S.set ? S.set.toString() : null, cockpit: !!S.cockpit });
    fs.writeFileSync(path.join(SHOTS, S.file), Buffer.from(m.url.split(',')[1], 'base64'));
    ok(fs.statSync(path.join(SHOTS, S.file)).size > 20000 && m.lum > 25 && m.lum < 235, S.file + ': written, not empty, not black, not blown out (luminance ' + m.lum + ')');
    if (S.cls !== 'rib') ok(m.sailors >= 1 && m.skinned, S.cls + ' shot: the crew beside the player are skinned sailors (' + m.sailors + ')');
    else ok(m.sail === 1 && m.hand < 0.04, S.file + ': the driver is a skinned sailor and the hands reach the wheel and the throttle (error ' + (m.hand * 100).toFixed(2) + ' cm)');
    if (S.need === 'stand') ok(m.box && m.box[1] > m.box[0], S.file + ': the standing driver is taller than wide on the picture (skeleton box ' + (m.box ? m.box.map(v => Math.round(v)).join(' x ') : '?') + ' px)');
    if (S.need === 'stand') ok(m.standW > 0.99, S.file + ': the driver stands while planing (stand weight ' + m.standW.toFixed(2) + ')');
    if (S.need === 'sit') ok(m.standW < 0.01, S.file + ': the driver sits on the bolster seat when stopped (stand weight ' + m.standW.toFixed(2) + ')');
    if (S.need === 'trapW') ok(m.trapW > 0.99, S.file + ': the crew hangs on the wire (weight ' + m.trapW.toFixed(2) + ')');
    if (S.need === 'hoist') ok(m.hoist > 0.9, S.file + ': the bow person is at the mast hauling the halyard (hoist ' + m.hoist.toFixed(2) + ')');
    const foreign2 = preq.filter(u => !u.startsWith(srv.url) && !u.startsWith('data:') && !u.startsWith('blob:'));
    ok(foreign2.length === 0, S.file + ': no request left the origin');
    await ctx.close();
  }
  // ---- 6. (R8d) every class close up: r3-<class>-behind.jpg (2.4 m behind the helm, 1.4 m above the water) and r3-<class>-side.jpg (abeam, 3 m), plus the manoeuvre shots (r3-opti-tack, r3-feva-tack) and the fleet LOD shot.
  //   asserted per shot: not empty / black / blown out, the jacket colour of the figure is found in the middle of the picture (chromaticity histogram), the metrics line (draw calls, triangles) is under the budget; the standing RIB driver's
  //   projected skeleton is taller than wide; the fleet shot: crew triangles of an 11-boat J/70 fleet <= 45 000 (high) / 20 000 (med) at every distance, draw calls at or below the old numbers.
  const BUDGET = { calls: 330, tris: 650000 };            // one boat in the harbour scene (measured high-preset numbers plus a reserve)
  const FLEET_CREW_TRIS = { high: 45000, med: 20000 };     // design 8.8
  const PLAY = async (cls, q, fleet) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
    const pg = await ctx.newPage();
    pg.on('pageerror', e => { bad++; console.error('pageerror', e.message); });
    pg.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) { bad++; console.error('console.error', m.text()); } });
    const preq = []; pg.on('request', r => preq.push(r.url()));
    await pg.goto(srv.url + '?world=true#perf=3&v3dq=' + q);
    await pg.waitForFunction(() => window.KOS && KOS.App && KOS.View3D, null, { timeout: 20000 });
    await pg.evaluate(async o => {
      KOS.Storage.saveProfile({ name: 'P', sailNo: '1', age: '14-17', avatar: { skin: '#f6c39f', hair: '#2b1d14', jacket: '#d000d0', style: 'short' } });
      KOS.Storage.saveSettings({ sound: false, unlockAll: true });
      const id = o.fleet ? 'race.' + o.cls + '.1' : 'sail.free.' + o.cls;
      if (o.fleet) KOS.Activities.get(id).params.fleet = 10;
      KOS.App.play(id, { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro();
      await new Promise(r => setTimeout(r, 500));
      KOS.View3D.set(true);
      for (let k = 0; k < 600 && !KOS.View3D.active; k++) await new Promise(r => setTimeout(r, 50));
    }, { cls, fleet: !!fleet });
    await pg.waitForFunction(() => window.__v3dView && window.__v3dView.debug.sceneryReady, null, { timeout: 30000 });
    await pg.waitForTimeout(1200);
    return { pg, ctx, preq };
  };
  const classShots = [];
  for (const cls of ['opti', 'tera', 'feva', 'zest', 'ilca', '29er', 'hboat', 'j70', 'rib']) classShots.push(cls);
  const shotMetrics = [];
  for (const cls of classShots) {
    const { pg, ctx, preq } = await PLAY(cls, 'high');
    await pg.evaluate(HELPERS);
    const want = ['behind', 'side'].concat(cls === 'opti' || cls === 'feva' ? ['tack'] : []);
    for (const kind of want) {
      const m = await pg.evaluate(async o => {
        const d = window.__v3dView.debug, b = KOS.App.run.inst.boat, S = window.__shot, model = d.views.get(b).model;
        KOS.View3D.setCam('chase');
        const hold = () => { if (o.cls === 'rib') { b.speed = 0; b.planing = false; b.throttle = 0; b.rudder = 0; b.yawRate = 0; } else { b.hike = 0.8; b.speed = Math.min(b.speed, 1.0); } };
        const cams = (b, H) => {
          const f = { x: Math.sin(b.heading), y: -Math.cos(b.heading) }, r = { x: -f.y, y: f.x }, sg = b.tack === 'starboard' ? 1 : -1, base = model.root.position.y;
          if (o.kind === 'side') return { x: H.x + sg * r.x * 3, y: H.z + sg * r.y * 3, eye: base + 0.8, tx: H.x, ty: H.z, th: H.y - 0.25, fov: 52 };
          if (o.kind === 'tack') return { x: H.x - f.x * 2.2 + sg * r.x * 1.6, y: H.z - f.y * 2.2 + sg * r.y * 1.6, eye: base + 1.5, tx: H.x, ty: H.z, th: H.y - 0.3, fov: 52 };
          return { x: H.x - f.x * 2.4, y: H.z - f.y * 2.4, eye: base + 1.4, tx: H.x, ty: H.z, th: H.y - 0.2, fov: 52 };
        };
        const crossW = () => { const fs = model.info.sailorFigs ? model.info.sailorFigs() : []; let w = 0; for (const f of fs) w = Math.max(w, f.st.cw || 0); if (model.info.helm) w = Math.max(w, model.info.helm.st.cw || 0); if (model.info.cockpitSt) w = Math.max(w, model.info.cockpitSt.cw || 0); return w; };
        let tackSide = b.tack, cwMax = 0;
        if (o.kind === 'tack') KOS.App.run.paused = true; // the game loop stands still: only this loop updates the model, so the flipped tack is not overwritten by the physics
        for (let i = 0; i < 700; i++) {
          await new Promise(r => requestAnimationFrame(r));
          hold();
          if (o.kind === 'tack') { if (i === 40) { tackSide = b.tack === 'starboard' ? 'port' : 'starboard'; } if (i >= 40) { b.tack = tackSide; b.maneuverT = 1; b.boom = (tackSide === 'starboard' ? -1 : 1) * 0.35; } }
          const H = S.helm(b); d.setPose(cams(b, H)); KOS.View3D.frame(0.5);
          const cw = crossW(); cwMax = Math.max(cwMax, cw);
          if (o.kind === 'tack' ? (i > 41 && cw > 0.85) : i > 90) break;
        }
        const out = S.stats(d); out.lum = S.lum(d.renderer.domElement); out.cw = cwMax;
        out.jacket = S.jacket(d.renderer.domElement, model.info.playerLook ? model.info.playerLook.palette[1] : '#d000d0'); out.jhex = model.info.playerLook ? model.info.playerLook.palette[1] : null;
        out.url = d.renderer.domElement.toDataURL('image/jpeg', 0.9);
        return out;
      }, { cls, kind });
      const file = 'r3-' + cls + '-' + (kind === 'tack' ? 'tack' : kind) + '.jpg';
      fs.writeFileSync(path.join(SHOTS, file), Buffer.from(m.url.split(',')[1], 'base64'));
      shotMetrics.push(file + ' ' + m.calls + ' calls ' + m.tris + ' tris lum ' + m.lum + ' jacket ' + m.jhex + ' px ' + m.jacket);
      ok(fs.statSync(path.join(SHOTS, file)).size > 20000 && m.lum > 25 && m.lum < 235, file + ': written, not empty, not black, not blown out (luminance ' + m.lum + ')');
      ok(m.jacket >= 25, file + ': the jacket colour ' + m.jhex + ' is found in the middle of the picture (' + m.jacket + ' px)');
      ok(m.calls <= BUDGET.calls && m.tris <= BUDGET.tris, file + ': metrics under budget (' + m.calls + ' calls <= ' + BUDGET.calls + ', ' + m.tris + ' triangles <= ' + BUDGET.tris + ')');
      if (kind === 'tack') ok(m.cw > 0.85, file + ': the crossing pose is on (weight ' + m.cw.toFixed(2) + ')');
    }
    const foreign3 = preq.filter(u => !u.startsWith(srv.url) && !u.startsWith('data:') && !u.startsWith('blob:'));
    ok(foreign3.length === 0, cls + ' close-ups: no request left the origin');
    await ctx.close();
  }
  console.log(shotMetrics.join('\n'));
  // ---- 7. r3-fleet-lod.jpg: an 11-boat J/70 fleet (the player and 10 AI) seen from three distances (near, middle, far) at high; the crew triangles and the draw calls are measured at high and at med
  const fleetOld = OLD_FLEET;
  for (const q of ['high', 'med']) {
    const { pg, ctx } = await PLAY('j70', q, true);
    await pg.evaluate(HELPERS);
    const r = await pg.evaluate(async () => {
      const d = window.__v3dView.debug, inst = KOS.App.run.inst, S = window.__shot, bs = inst.boats;
      for (let k = 0; k < 120; k++) { await new Promise(q => requestAnimationFrame(q)); KOS.View3D.frame(0.5); }
      let cx = 0, cy = 0; for (const b of bs) { cx += b.x; cy += b.y; } cx /= bs.length; cy /= bs.length;
      let spread = 0; for (const b of bs) spread = Math.max(spread, Math.hypot(b.x - cx, b.y - cy));
      const out = { boats: bs.length, spread, shots: [] };
      for (const dist of [20, 70, 140]) {
        d.setPose({ x: cx, y: cy + dist, eye: 4 + dist * 0.15, tx: cx, ty: cy, th: 0.8, fov: 50 });
        for (let k = 0; k < 6; k++) { await new Promise(q => requestAnimationFrame(q)); KOS.View3D.frame(0.5); }
        const st = S.stats(d), c = S.crewTris(d);
        out.shots.push({ dist, calls: st.calls, tris: st.tris, crew: c.tris, figs: c.figs, url: d.renderer.domElement.toDataURL('image/jpeg', 0.9), lum: S.lum(d.renderer.domElement) });
      }
      // the camera at the fleet's own chase view (what a player sees in a start): the default camera, no override
      d.setPose(null); for (let k = 0; k < 10; k++) { await new Promise(q => requestAnimationFrame(q)); KOS.View3D.frame(0.5); }
      const st = S.stats(d), c = S.crewTris(d); out.chase = { calls: st.calls, tris: st.tris, crew: c.tris, figs: c.figs };
      return out;
    });
    r.shots.forEach(s => console.log('fleet ' + q + ' ' + s.dist + ' m: ' + s.calls + ' calls, ' + s.tris + ' tris, crew ' + s.crew + ' tris in ' + s.figs + ' figures'));
    console.log('fleet ' + q + ' chase: ' + r.chase.calls + ' calls, crew ' + r.chase.crew + ' tris in ' + r.chase.figs + ' figures');
    ok(r.boats === 11, 'fleet ' + q + ': 11 boats (' + r.boats + ', spread ' + r.spread.toFixed(0) + ' m)');
    ok(r.shots.every(s => s.crew <= FLEET_CREW_TRIS[q]) && r.chase.crew <= FLEET_CREW_TRIS[q], 'fleet ' + q + ': crew triangles at 20 / 70 / 140 m and in the chase view are ' + r.shots.map(s => s.crew).join(' / ') + ' / ' + r.chase.crew + ', all <= ' + FLEET_CREW_TRIS[q]);
    ok(r.shots.every((s, i) => s.calls <= fleetOld[q][i]), 'fleet ' + q + ': draw calls ' + r.shots.map(s => s.calls).join(' / ') + ' at or below the old numbers ' + fleetOld[q].join(' / '));
    ok(r.shots.every(s => s.lum > 25 && s.lum < 235), 'fleet ' + q + ': the three views are not black or blown out (' + r.shots.map(s => s.lum).join(' / ') + ')');
    if (q === 'high') {
      const url = await pg.evaluate(async srcs => {
        const imgs = await Promise.all(srcs.map(s => new Promise(res => { const im = new Image(); im.onload = () => res(im); im.src = s; })));
        const c = document.createElement('canvas'); c.width = 1920; c.height = 360; const g = c.getContext('2d');
        imgs.forEach((im, i) => g.drawImage(im, i * 640, 0, 640, 360));
        return c.toDataURL('image/jpeg', 0.9);
      }, r.shots.map(s => s.url));
      fs.writeFileSync(path.join(SHOTS, 'r3-fleet-lod.jpg'), Buffer.from(url.split(',')[1], 'base64'));
      ok(fs.statSync(path.join(SHOTS, 'r3-fleet-lod.jpg')).size > 20000, 'r3-fleet-lod.jpg written');
    }
    await ctx.close();
  }
  await browser.close(); await srv.close();
  if (bad) { console.error(bad + ' check(s) failed'); process.exit(1); }
  console.log('view3d-sailor-shots passed');
})().catch(e => { console.error(e); process.exit(1); });
