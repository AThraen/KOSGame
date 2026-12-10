// B2a developer aid: contact sheets of the static boat models (boats/static.js), one panel per variant, a 1.8 m person box for scale, real WebGL (the shared tint patch compiles here).
//   r4-b2a-sheet-full-high.jpg   full twins from above, bow quarter      r4-b2a-sheet-full-low.jpg   full twins at 1.7 m eye height
//   r4-b2a-sheet-far-high.jpg    far twins, same view                    r4-b2a-sheet-far-low.jpg    far twins, low
// usage: node tools/view3d-static-sheet.js [outDir]
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const OUT = process.argv[2] || path.join(ROOT, 'docs', 'superpowers', 'specs', 'view3d-shots');
(async () => {
  const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
  const { serve } = require(path.join(ROOT, 'tools', 'serve'));
  const srv = await serve({ port: 0 });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  page.on('pageerror', e => console.error('pageerror', e.message));
  page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') console.error('console', m.text().slice(0, 300)); });
  await page.goto(srv.url + 'manifest.webmanifest');
  const sheets = await page.evaluate(async () => {
    const T = await import('/view3d/vendor/three.module.min.js'), S = await import('/view3d/boats/static.js');
    const COLS = 6, CW = 400, CH = 300, rows = Math.ceil(S.VARIANTS.length / COLS), W = COLS * CW, H = rows * CH;
    const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
    const r = new T.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
    r.setSize(W, H, false); r.setScissorTest(true); r.setPixelRatio(1);
    const scene = new T.Scene(); scene.background = new T.Color(0x9fb8c8);
    scene.add(new T.HemisphereLight(0xdfeaf5, 0x35566b, 1.1));
    const sun = new T.DirectionalLight(0xfff2dc, 2.4); sun.position.set(-4, 7, 3); scene.add(sun);
    const water = new T.Mesh(new T.PlaneGeometry(60, 60).rotateX(-Math.PI / 2), new T.MeshStandardMaterial({ color: 0x1d5a78, roughness: 0.4 })); scene.add(water);
    const person = new T.Mesh(new T.BoxGeometry(0.5, 1.8, 0.3).translate(0, 0.9, 0), new T.MeshStandardMaterial({ color: 0xd04040 })); scene.add(person);
    const mat = S.makeMaterial(), tints = [0xffffff, 0xe8d9b8, 0xc9d8e8, 0xf2c9c9];
    const out = {};
    for (const lod of ['full', 'far']) for (const view of ['high', 'low']) {
      r.setScissor(0, 0, W, H); r.setViewport(0, 0, W, H); r.setClearColor(0x101418); r.clear();
      S.VARIANTS.forEach((v, i) => {
        const g = S.buildVariant(v.kind, v.variant), geo = lod === 'full' ? g.full : g.far;
        const mesh = new T.InstancedMesh(geo, mat, 1); mesh.setColorAt(0, new T.Color(tints[i % 4])); mesh.instanceMatrix.needsUpdate = true; mesh.instanceColor.needsUpdate = true;
        const land = v.kind === 'trolley' || v.kind === 'rack';
        const gy = land ? (S.GROUND_Y[v.kind] || 0) : 0; water.position.y = gy - (land ? 0 : 0.0);
        const gnd = land ? gy : 0, big = Math.max(v.L, v.B, v.kind === 'sloop' || v.kind === 'hboat' ? v.L * 0.75 : 0);
        geo.computeBoundingBox(); const bb = geo.boundingBox, mid = new T.Vector3((bb.min.x + bb.max.x) / 2, (bb.min.y + bb.max.y) / 2, (bb.min.z + bb.max.z) / 2), ext = Math.max(bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z, 1);
        scene.add(mesh);
        person.position.set(v.B / 2 + 0.7, gnd, v.L * 0.1);
        const cam = new T.PerspectiveCamera(35, CW / CH, 0.1, 200), d = ext * 1.9 + 1.5;
        if (view === 'high') { cam.position.set(mid.x - d * 0.55, mid.y + d * 0.55, mid.z - d * 0.8); cam.lookAt(mid.x, mid.y - ext * 0.05, mid.z); }
        else { cam.position.set(mid.x - d * 0.75, gnd + 1.7, mid.z - d * 0.65); cam.lookAt(mid.x, Math.max(mid.y * 0.8, 0.8), mid.z); }
        const x = (i % COLS) * CW, y = (rows - 1 - Math.floor(i / COLS)) * CH;
        r.setViewport(x, y, CW, CH); r.setScissor(x, y, CW, CH); r.render(scene, cam);
        scene.remove(mesh); mesh.dispose(); g.full.dispose(); g.far.dispose(); void big;
      });
      // labels onto a 2D copy
      const c2 = document.createElement('canvas'); c2.width = W; c2.height = H; const x2 = c2.getContext('2d'); x2.drawImage(canvas, 0, 0);
      x2.font = '14px sans-serif'; x2.fillStyle = '#fff'; x2.shadowColor = '#000'; x2.shadowBlur = 4;
      S.VARIANTS.forEach((v, i) => x2.fillText(v.id + '  ' + lod + '  ' + v.L + ' x ' + v.B + ' m  (person 1.8 m)', (i % COLS) * CW + 8, Math.floor(i / COLS) * CH + 18));
      out[lod + '-' + view] = c2.toDataURL('image/jpeg', 0.88);
    }
    return out;
  });
  fs.mkdirSync(OUT, { recursive: true });
  for (const [k, u] of Object.entries(sheets)) { const f = path.join(OUT, 'r4-b2a-sheet-' + k + '.jpg'); fs.writeFileSync(f, Buffer.from(u.split(',')[1], 'base64')); console.log(f); }
  await browser.close(); await srv.close();
})().catch(e => { console.error(e); process.exit(1); });
