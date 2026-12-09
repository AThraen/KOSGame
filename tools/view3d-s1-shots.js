// S1 sailor pose shots (developer aid + the committed s1-* / r3-* class shots): headless Chrome, the real game in 3D, one class per page.
//   node tools/view3d-s1-shots.js --cls opti,29er --kinds side,behind,light,strong,tack,gybe --out <dir>
// kinds: behind / side (hike 0.8, as r3-<class>-behind/-side), light (5 kn: hike 0, side view), strong (18 kn: hike 1, side view), quarter (hike 1, from the windward forward quarter and above: lean and legs readable), back (hike 1, behind), tack (opti, feva: mid-tack), gybe (same, mid-gybe),
//        front (3/4 face view, hike 0.8), cockpit-less. Files: r3-<cls>-behind.jpg r3-<cls>-side.jpg s1-<cls>-light.jpg s1-<cls>-strong.jpg r3-<cls>-tack.jpg s1-<cls>-front.jpg
// The wind is set on the shot only through b.hike (the physics' hike is wind-driven: 5 kn gives about 0, 18 kn full hike) so the shot is deterministic.
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const CLS = arg('cls', 'opti,tera,feva,zest,ilca,29er,hboat,j70,rib').split(',');
const KINDS = arg('kinds', 'behind,side').split(',');
const OUT = arg('out', path.join(ROOT, 'docs', 'superpowers', 'specs', 'view3d-shots'));
const AGE = arg('age', '14-17'), HAIR = arg('style', 'short'), SKIN = arg('skin', '#f6c39f');

(async () => {
  const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
  const { serve } = require(path.join(ROOT, 'tools', 'serve'));
  const srv = await serve({ port: 0 });
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  let bad = 0;
  for (const cls of CLS) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    await ctx.addInitScript(() => { window.__KOS_V3D_TEST = true; });
    const pg = await ctx.newPage();
    pg.on('pageerror', e => { bad++; console.error('pageerror', e.message); });
    pg.on('console', m => { if (m.type() === 'error' && !/404/.test(m.text())) { bad++; console.error('console.error', m.text()); } });
    await pg.goto(srv.url + '?world=true#perf=3&v3dq=high');
    await pg.waitForFunction(() => window.KOS && KOS.App && KOS.View3D, null, { timeout: 20000 });
    await pg.evaluate(async o => {
      KOS.Storage.saveProfile({ name: 'P', sailNo: '1', age: o.age, avatar: { skin: o.skin, hair: '#5a3720', jacket: '#d000d0', style: o.style } });
      KOS.Storage.saveSettings({ sound: false, unlockAll: true });
      KOS.App.play('sail.free.' + o.cls, { force: true }); const i = KOS.App.run.inst; i && i.skipIntro && i.skipIntro();
      await new Promise(r => setTimeout(r, 500));
      KOS.View3D.set(true);
      for (let k = 0; k < 600 && !KOS.View3D.active; k++) await new Promise(r => setTimeout(r, 50));
    }, { cls, age: AGE, skin: SKIN, style: HAIR });
    await pg.waitForFunction(() => window.__v3dView && window.__v3dView.debug.sceneryReady, null, { timeout: 30000 });
    await pg.waitForTimeout(1200);
    await pg.evaluate(() => {
      window.__shot = { helm(b) { const m = window.__v3dView.debug.views.get(b).model, v = m.head.clone(); m.root.updateMatrixWorld(true); m.root.localToWorld(v); return v; } };
    });
    for (const kind of KINDS) {
      const m = await pg.evaluate(async o => {
        const d = window.__v3dView.debug, b = KOS.App.run.inst.boat, S = window.__shot, model = d.views.get(b).model;
        KOS.View3D.setCam('chase');
        const hike = o.kind === 'light' ? 0 : o.kind === 'strong' || o.kind === 'lee' || o.kind === 'trapeze' || o.kind === 'rail' || o.kind === 'quarter' || o.kind === 'back' || o.kind === 'trapside' ? 1 : o.kind === 'bow' ? 0.6 : 0.8, heelRad = o.kind === 'light' ? 0.05 : o.kind === 'strong' || o.kind === 'lee' || o.kind === 'quarter' || o.kind === 'back' || o.kind === 'trapside' ? 0.12 : 0.1, man = o.kind === 'tack' || o.kind === 'gybe';
        const hold = () => { if (o.cls === 'rib') { b.speed = 0; b.planing = false; b.throttle = 0; b.rudder = 0; b.yawRate = 0; } else { b.hike = hike; b.speed = Math.min(b.speed, o.kind === 'light' ? 0.6 : 1.0); if (o.kind === 'bow') b.spinnaker = true; if (!man) b.heel = -(b.tack === 'starboard' ? 1 : -1) * heelRad; } };
        const dist = { opti: 3, tera: 3, zest: 3.4, feva: 3.4, ilca: 3.2, '29er': 5, hboat: 6, j70: 5.4, rib: 4 }[o.cls] || 3;
        const cams = (b, H) => {
          const f = { x: Math.sin(b.heading), y: -Math.cos(b.heading) }, r = { x: -f.y, y: f.x }, sg = b.tack === 'starboard' ? 1 : -1, base = model.root.position.y;
          if (o.kind === 'side' || o.kind === 'light' || o.kind === 'strong') { const k = o.cls === 'hboat' || o.cls === 'j70' ? 1 : 0; return { x: H.x + sg * r.x * dist, y: H.z + sg * r.y * dist, eye: base + 0.8 + k * 0.6, tx: H.x - f.x * k * 0.6, ty: H.z - f.y * k * 0.6, th: H.y - 0.25, fov: 52 }; }
          if (o.kind === 'lee') { const k = o.cls === 'hboat' || o.cls === 'j70' ? 1 : 0; return { x: H.x - sg * r.x * dist * 1.1, y: H.z - sg * r.y * dist * 1.1, eye: base + 0.55 + k * 0.5, tx: H.x - f.x * k * 0.6, ty: H.z - f.y * k * 0.6, th: H.y - 0.2, fov: 50 }; }
          if (o.kind === 'close') return { x: H.x - f.x * 1.1 - sg * r.x * 0.2, y: H.z - f.y * 1.1 - sg * r.y * 0.2, eye: H.y + 0.1, tx: H.x, ty: H.z, th: H.y - 0.15, fov: 40 };
          if (o.kind === 'prof') return { x: H.x + sg * r.x * 0.8 - f.x * 0.1, y: H.z + sg * r.y * 0.8 - f.y * 0.1, eye: H.y + 0.02, tx: H.x, ty: H.z, th: H.y - 0.04, fov: 30 };
          if (o.kind === 'face') return { x: H.x + f.x * 0.75 + sg * r.x * 0.35, y: H.z + f.y * 0.75 + sg * r.y * 0.35, eye: H.y + 0.02, tx: H.x, ty: H.z, th: H.y - 0.05, fov: 32 };
          if (o.kind === 'trapeze') return { x: b.x + f.x * 3.4 + sg * r.x * 3.6, y: b.y + f.y * 3.4 + sg * r.y * 3.6, eye: 1.5, tx: b.x + sg * r.x * 1.0, ty: b.y + sg * r.y * 1.0, th: 0.9, fov: 54 };
          if (o.kind === 'rail') return { x: b.x + sg * r.x * 6.2 - f.x * 1.0, y: b.y + sg * r.y * 6.2 - f.y * 1.0, eye: 1.6, tx: b.x, ty: b.y, th: 0.9, fov: 54 };
          if (o.kind === 'bow') return { x: b.x + f.x * 2.6 + sg * r.x * 3.4, y: b.y + f.y * 2.6 + sg * r.y * 3.4, eye: 1.7, tx: b.x + f.x * 1.4, ty: b.y + f.y * 1.4, th: 1.2, fov: 58 };
          if (o.kind === 'quarter') { const k = o.cls === 'hboat' || o.cls === 'j70' ? 1.8 : 1; return { x: H.x + f.x * 2.2 * k + sg * r.x * 1.8 * k, y: H.z + f.y * 2.2 * k + sg * r.y * 1.8 * k, eye: base + 2.5 * (k > 1 ? 1.2 : 1), tx: H.x, ty: H.z, th: H.y - 0.3, fov: 46 }; }
          if (o.kind === 'back') return { x: H.x - f.x * 2.4 * (o.cls === 'hboat' || o.cls === 'j70' ? 1.8 : 1), y: H.z - f.y * 2.4 * (o.cls === 'hboat' || o.cls === 'j70' ? 1.8 : 1), eye: base + 1.4, tx: H.x, ty: H.z, th: H.y - 0.2, fov: 52 };
          if (o.kind === 'trapside') { const c = Math.cos(Math.PI / 6), sn = Math.sin(Math.PI / 6), dd = 5.2; return { x: b.x + sg * r.x * dd * c + f.x * dd * sn, y: b.y + sg * r.y * dd * c + f.y * dd * sn, eye: base + 1.1, tx: b.x + sg * r.x * 1.2, ty: b.y + sg * r.y * 1.2, th: 0.8, fov: 50 }; } // 30 degrees forward of the beam, level with the crew
          if (o.kind === 'top') return { x: H.x + 0.01, y: H.z + 0.01, eye: base + 4.5, tx: H.x, ty: H.z, th: 0, fov: 40 };
          if (o.kind === 'front') return { x: H.x + f.x * 1.9 + sg * r.x * 1.1, y: H.z + f.y * 1.9 + sg * r.y * 1.1, eye: base + 1.3, tx: H.x, ty: H.z, th: H.y - 0.05, fov: 40 };
          if (o.kind === 'tack' || o.kind === 'gybe') return { x: H.x - f.x * 2.2 + sg * r.x * 1.6, y: H.z - f.y * 2.2 + sg * r.y * 1.6, eye: base + 1.5, tx: H.x, ty: H.z, th: H.y - 0.3, fov: 52 };
          return { x: H.x - f.x * 2.4, y: H.z - f.y * 2.4, eye: base + 1.4, tx: H.x, ty: H.z, th: H.y - 0.2, fov: 52 };
        };
        const crossW = () => { const fs = model.info.sailorFigs ? model.info.sailorFigs() : []; let w = 0; for (const f of fs) w = Math.max(w, f.st.cw || 0); if (model.info.helm) w = Math.max(w, model.info.helm.st.cw || 0); if (model.info.cockpitSt) w = Math.max(w, model.info.cockpitSt.cw || 0); return w; };
        let tackSide = b.tack, cwMax = 0;
        if (man) KOS.App.run.paused = true;
        for (let i = 0; i < 700; i++) {
          await new Promise(r => requestAnimationFrame(r));
          hold();
          if (man) { if (i === 40) tackSide = b.tack === 'starboard' ? 'port' : 'starboard'; if (i >= 40) { b.tack = tackSide; b.maneuverT = 1; b.boom = (tackSide === 'starboard' ? -1 : 1) * (o.kind === 'gybe' ? 0.9 : 0.35); } }
          const H = S.helm(b); d.setPose(cams(b, H)); KOS.View3D.frame(0.5);
          const cw = crossW(); cwMax = Math.max(cwMax, cw);
          const fgs = model.info.sailorFigs ? model.info.sailorFigs() : [], last = fgs[fgs.length - 1];
          if (man ? (i > 41 && cw > o.cw) : o.kind === 'trapeze' || o.kind === 'trapside' || (o.cls === '29er' && ['strong', 'lee', 'quarter', 'back'].includes(o.kind)) ? (i > 60 && last && last.A.trapW > 0.99) : o.kind === 'bow' ? (i > 60 && last && last.A.hoist > 0.95) : i > 110) break;
        }
        if (man) KOS.App.run.paused = false;
        return { url: d.renderer.domElement.toDataURL('image/jpeg', 0.92), cw: cwMax };
      }, { cls, kind, cw: arg('cw', '0.85') * 1 });
      const name = kind === 'trapeze' ? 'r3-29er-trapeze.jpg' : kind === 'rail' ? 'r3-hboat-rail.jpg' : kind === 'bow' ? 'r3-j70-bow.jpg' : ['light', 'strong', 'lee', 'front', 'top', 'close', 'face', 'quarter', 'back', 'prof', 'trapside'].includes(kind) ? 's1-' + cls + '-' + kind + '.jpg' : 'r3-' + cls + '-' + kind + '.jpg';
      fs.writeFileSync(path.join(OUT, name), Buffer.from(m.url.split(',')[1], 'base64'));
      console.log('wrote ' + name + (kind === 'tack' || kind === 'gybe' ? ' cw ' + m.cw.toFixed(2) : ''));
    }
    await ctx.close();
  }
  await browser.close(); await srv.close();
  if (bad) { console.error(bad + ' error(s)'); process.exit(1); }
})().catch(e => { console.error(e); process.exit(1); });
