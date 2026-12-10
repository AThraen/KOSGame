// B2a developer aid: close-ups of the static boat models that the contact sheets are too small to judge (open boats against an opaque water plane, fenders and rails from the berth side,
// outboards, windscreens, the Optimist on its trolley). Real WebGL, the shared tint patch compiles here.
// usage: node tools/view3d-static-closeups.js [outDir]   ->  r4-b2a-closeups-1.jpg, r4-b2a-closeups-2.jpg
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const OUT = process.argv[2] || path.join(ROOT, 'docs', 'superpowers', 'specs', 'view3d-shots');
// [id, label, camera offset from the model's bbox centre (x = berth side), target offset, tint, optional companion id (trolley)]
const SHOTS = [
  ['opti:0', 'opti: afloat, high bow quarter', [-1.6, 1.9, -2.2], [0, 0.1, 0], 0xffffff],
  ['opti:0', 'opti: afloat, eye height from the side', [3.2, 1.2, 0.4], [0, 0.2, 0], 0xffffff],
  ['tender:0', 'tender: stern quarter, high', [1.8, 2.0, 3.4], [0, 0.2, 0.6], 0xffffff],
  ['zest:0', 'zest: side, low', [3.4, 1.0, -0.6], [0, 0.3, 0], 0x1f2f55],
  ['sloop:2', 'sloop: dock view from the berth side (fenders)', [5.2, 1.6, -0.5], [0, 0.6, 0], 0xffffff],
  ['sloop:2', 'sloop: bow quarter (pulpit, furled genoa)', [2.6, 2.6, -6.6], [0, 0.8, -2.2], 0xffffff],
  ['sloop:6', 'sloop: stern quarter (pushpit)', [-3.0, 2.2, 6.4], [0, 0.8, 2.5], 0x1f2f55],
  ['hboat:0', 'H-boat: dock view from the berth side', [5.8, 1.6, 0.5], [0, 0.6, 0], 0xffffff],
  ['motor:0', 'motor 0: berth side, low (well, bimini, outboard)', [6.0, 1.7, 0.5], [0, 0.9, 0], 0xffffff],
  ['motor:0', 'motor 0: high stern quarter', [-2.6, 3.4, 4.6], [0, 0.6, 0.6], 0xffffff],
  ['motor:1', 'motor 1: bow quarter (windshield)', [3.0, 2.0, -6.4], [0, 0.7, -1.0], 0xffffff],
  ['motor:2', 'motor 2: high stern quarter', [-3.4, 3.4, 5.6], [0, 0.7, 0.8], 0x1c1c1e],
  ['rib:0', 'rib: high stern quarter', [-2.4, 2.8, 4.2], [0, 0.4, 0.6], 0x4a4d52],
  ['rib:1', 'rib: side, low', [5.0, 1.0, 0.4], [0, 0.4, 0], 0xe9742c],
  ['trolley:0', 'Optimist on its trolley, from the side (no bottom-paint triangle)', [3.4, 0.8, 0.6], [0, 0.1, 0.1], 0xffffff, 'opti:0'],
  ['rack:0', 'keel-up Optimist on the rack (no daggerboard fin)', [-2.8, 1.5, 1.8], [0, 0.8, 0], 0xffffff, 'opti:1'],
  ['motor:0', 'motor 0 far twin (bimini kept)', [-5.2, 3.0, 5.2], [0, 0.8, 0], 0xffffff, null, 'far'],
  ['rib:0', 'rib far twin (tube band)', [-3.2, 3.0, 4.4], [0, 0.4, 0.4], 0x4a4d52, null, 'far'],
];
(async () => {
  const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
  const { serve } = require(path.join(ROOT, 'tools', 'serve'));
  const srv = await serve({ port: 0 });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', e => console.error('pageerror', e.message));
  await page.goto(srv.url + 'manifest.webmanifest');
  const sheets = await page.evaluate(async shots => {
    const T = await import('/view3d/vendor/three.module.min.js'), S = await import('/view3d/boats/static.js');
    const COLS = 3, CW = 800, CH = 500, per = 9, out = [];
    for (let page = 0; page * per < shots.length; page++) {
      const list = shots.slice(page * per, page * per + per), rows = Math.ceil(list.length / COLS), W = COLS * CW, H = rows * CH;
      const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
      const r = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true }); r.setSize(W, H, false); r.setScissorTest(true); r.setPixelRatio(1);
      const scene = new T.Scene(); scene.background = new T.Color(0x9fb8c8);
      scene.add(new T.HemisphereLight(0xdfeaf5, 0x35566b, 1.1)); const sun = new T.DirectionalLight(0xfff2dc, 2.4); sun.position.set(-4, 7, 3); scene.add(sun);
      const water = new T.Mesh(new T.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ color: 0x1d5a78, roughness: 0.4 })); scene.add(water);   // opaque, at y 0: shows anything of a boat that is below the waterline
      const ground = new T.Mesh(new T.PlaneGeometry(80, 80).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ color: 0x7d8186, roughness: 0.9 })); scene.add(ground);
      const mat = S.makeMaterial();
      r.setScissor(0, 0, W, H); r.setViewport(0, 0, W, H); r.setClearColor(0x101418); r.clear();
      list.forEach((sh, i) => {
        const [id, label, co, to, tint, comp, lod] = sh, [kind, variant] = id.split(':'), g = S.buildVariant(kind, +variant), geo = lod === 'far' ? g.far : g.full;
        const land = kind === 'trolley' || kind === 'rack', gy = land ? S.GROUND_Y[kind] : 0;
        water.visible = !land; ground.visible = land; ground.position.y = gy;
        const mesh = new T.InstancedMesh(geo, mat, 1); mesh.setColorAt(0, new T.Color(tint)); scene.add(mesh);
        const extra = [];
        if (comp) { const [k2, v2] = comp.split(':'), o = S.buildVariant(k2, +v2), om = new T.InstancedMesh(o.full, mat, 1); om.setColorAt(0, new T.Color(0xffffff)); scene.add(om); extra.push([om, o]); }
        const cam = new T.PerspectiveCamera(40, CW / CH, 0.1, 200); cam.position.set(co[0], gy + co[1], co[2]); cam.lookAt(to[0], gy + to[1], to[2]);
        const x = (i % COLS) * CW, y = (rows - 1 - Math.floor(i / COLS)) * CH;
        r.setViewport(x, y, CW, CH); r.setScissor(x, y, CW, CH); r.render(scene, cam);
        for (const [m, o] of extra) { scene.remove(m); m.dispose(); o.full.dispose(); o.far.dispose(); }
        scene.remove(mesh); mesh.dispose(); g.full.dispose(); g.far.dispose();
      });
      const c2 = document.createElement('canvas'); c2.width = W; c2.height = H; const x2 = c2.getContext('2d'); x2.drawImage(canvas, 0, 0);
      x2.font = '16px sans-serif'; x2.fillStyle = '#fff'; x2.shadowColor = '#000'; x2.shadowBlur = 4;
      list.forEach((sh, i) => x2.fillText(sh[0] + '  ' + sh[1], (i % COLS) * CW + 8, Math.floor(i / COLS) * CH + 20));
      out.push(c2.toDataURL('image/jpeg', 0.88)); r.dispose();
    }
    return out;
  }, SHOTS);
  fs.mkdirSync(OUT, { recursive: true });
  sheets.forEach((u, i) => { const f = path.join(OUT, 'r4-b2a-closeups-' + (i + 1) + '.jpg'); fs.writeFileSync(f, Buffer.from(u.split(',')[1], 'base64')); console.log(f); });
  await browser.close(); await srv.close();
})().catch(e => { console.error(e); process.exit(1); });
