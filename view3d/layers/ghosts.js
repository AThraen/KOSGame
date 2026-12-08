// KØS SEJL 3D - layers/ghosts.js: the `ghosts` layer (modes spec 3.2 / 9.9): translucent sheet ghosts that glide over the water (the halloween hunt's "ghost boats").
//   element { x, y, h, cool? }   game metres, h = heading in radians (the way the ghost floats; its face looks that way), cool > 0 = just touched (the ghost dims while it rests)
//   opts    { boo }              the mode's S.booT: > 0 for 0.9 s after a ghost was touched. A jump from 0 to above 0 starts one burst: a purple glow round the touched ghost
//                                (the one with the biggest `cool`), a PointLight at high only, the ghost's own emissive glow at every preset.
// Not boat models: a lathe-turned sheet (dome head, a hem that ripples), two eyes that glow, a faint blue halo. The burst is RAMPED by flash.js (the photosensitivity rule of the
// modes spec 7.3): it rises over 0.12 s, falls over 0.35 s, never twice within 1/3 s, and under reduced motion it is a soft swell (peak 40 percent, at least 300 ms each way).
// The hem ripple and the bob stop under reduced motion. Everything built (geometries, materials, the light) is freed by dispose().
import * as THREE from '../vendor/three.module.min.js';
import { syncList } from './host.js';
import { makeKit, removeFrom } from './common.js';
import { glowSprite } from '../effects.js';
import { createFlash } from '../flash.js';

const reduced = () => { try { return !!globalThis.KOS.Storage.settings().reducedMotion; } catch (e) { return false; } };
const PURPLE = 0xa05bff, SEG = 24;
// profile of the sheet, bottom to top (radius, height) in metres: a wide hem, a soft waist, the dome of the head
const PROFILE = [[0.98, 0], [1.02, 0.28], [0.9, 0.8], [0.74, 1.4], [0.6, 1.9], [0.55, 2.25], [0.5, 2.55], [0.38, 2.82], [0.2, 2.98], [0, 3.04]];

export function create(_THREE, ctx) {
  const kit = makeKit(THREE), group = new THREE.Group();
  group.name = 'layer:ghosts';
  ctx.scene.add(group);
  const state = { wm: new WeakMap(), live: [], gen: 0 };
  const sheetGeo = () => new THREE.LatheGeometry(PROFILE.map(p => new THREE.Vector2(p[0], p[1])), SEG);
  const eyeGeo = kit.geo('eye', () => new THREE.SphereGeometry(1, 10, 8));
  const eyeMat = kit.mat('eye', () => new THREE.MeshBasicMaterial({ color: 0xc8f6ff, toneMapped: false }));
  const mouthMat = kit.mat('mouth', () => new THREE.MeshBasicMaterial({ color: 0x0b1020 }));
  const flash = createFlash(reduced);
  const preset = () => { try { return ctx.quality ? ctx.quality() : null; } catch (e) { return null; } };
  let light = null, burst = null, target = null, level = 0;
  const burstSprite = glowSprite(PURPLE, 16); burstSprite.name = 'boo-glow'; burstSprite.visible = false; group.add(burstSprite);

  function make(el) {
    const g = new THREE.Group();
    const geo = sheetGeo(), base = Float32Array.from(geo.attributes.position.array);
    const mat = new THREE.MeshStandardMaterial({ color: 0xdfe8ff, roughness: 0.9, emissive: 0x7fa8ff, emissiveIntensity: 0.5, transparent: true, opacity: 0.55, side: THREE.DoubleSide, depthWrite: false });
    const body = new THREE.Mesh(geo, mat); body.renderOrder = 4; g.add(body);
    for (const sx of [-1, 1]) { const e = new THREE.Mesh(eyeGeo, eyeMat); e.scale.set(0.11, 0.16, 0.08); e.position.set(sx * 0.21, 2.38, -0.52); g.add(e); }
    const mouth = new THREE.Mesh(eyeGeo, mouthMat); mouth.scale.set(0.12, 0.2, 0.06); mouth.position.set(0, 2.0, -0.57); g.add(mouth);
    const halo = glowSprite(0x96beff, 9); halo.position.y = 1.6; g.add(halo);
    group.add(g);
    return { el, g, geo, base, mat, halo, init: false };
  }
  const drop = o => { removeFrom(o.g); o.geo.dispose(); o.mat.dispose(); o.halo.material.dispose(); };

  return {
    group, kit,
    update(layer, t, dt, waves) {
      const list = layer.list || [], opts = layer.opts || {}, calm = reduced(), tm = calm ? 0 : t;
      syncList(list, state, make, drop);
      // the touched ghost: the one that rests longest (cool is set to 6 s at a hit, then counts down)
      let hot = null;
      for (const o of state.live) if (o.el.cool > 0 && (!hot || o.el.cool > hot.el.cool)) hot = o;
      const raw = opts.boo > 0 ? 1 : 0;
      level = flash.step(dt, raw);
      if (raw && hot) target = hot;
      const p = preset();
      for (const o of state.live) {
        const el = o.el, g = o.g, ph = el.x * 0.37 + el.y * 0.21;
        const rest = el.cool > 0, hit = level > 0 && o === target;
        const y = waves.height(el.x, el.y, t) + 0.35 + (calm ? 0 : Math.sin(tm * 1.6 + ph) * 0.18);
        g.position.set(el.x, y, el.y);
        g.rotation.set(0, -(el.h || 0), calm ? 0 : Math.sin(tm * 0.9 + ph) * 0.06, 'YXZ');
        o.mat.opacity = rest ? 0.3 : 0.55;
        o.mat.emissiveIntensity = (rest ? 0.25 : 0.5) + (hit ? 1.4 * level : 0);
        if (hit) o.mat.emissive.setHex(PURPLE); else if (o.mat.emissive.getHex() !== 0x7fa8ff) o.mat.emissive.setHex(0x7fa8ff);
        o.halo.material.opacity = rest ? 0.1 : 0.28;
        // the hem ripples (a travelling wave on the lowest rows, nothing above 0.9 m); still under reduced motion
        const pos = o.geo.attributes.position, arr = pos.array, b = o.base;
        for (let i = 0; i < arr.length; i += 3) {
          const hy = b[i + 1];
          if (hy > 0.9) continue;
          const a = Math.atan2(b[i + 2], b[i]);
          arr[i + 1] = hy + (calm ? 0 : Math.sin(a * 5 + tm * 3 + ph) * 0.14 * (1 - hy / 0.9));
        }
        pos.needsUpdate = true;
      }
      // the burst: a purple glow sprite round the touched ghost at every preset, a PointLight at high only (built with the layer, kept at intensity 0 between bursts so the lights count never changes and nothing recompiles)
      const showing = level > 0 && target && state.wm.has(target.el);
      burstSprite.visible = !!showing;
      if (showing) {
        burstSprite.position.set(target.g.position.x, target.g.position.y + 1.5, target.g.position.z);
        burstSprite.material.opacity = 0.75 * level;
      }
      if (p && p.id === 'high') {
        if (!light) { light = new THREE.PointLight(PURPLE, 0, 34, 2); light.name = 'boo-light'; group.add(light); }
        if (light) { light.intensity = 140 * level; if (showing) light.position.set(target.g.position.x, target.g.position.y + 1.5, target.g.position.z); }
      } else if (light) light.intensity = 0;
      burst = level;
    },
    /** The ghosts drawn now: [{ el, g, mat }] (tests read this). */
    get count() { return state.live.length; },
    get live() { return state.live; },
    /** The burst: { level 0..1 (the ramped value), light (PointLight intensity, 0 without one), target (the element) }. */
    get burst() { return { level: burst || 0, light: light ? light.intensity : 0, hasLight: !!light, target: target ? target.el : null }; },
    dispose() {
      for (const o of state.live) drop(o);
      state.live.length = 0;
      if (light) { removeFrom(light); light.dispose && light.dispose(); }
      removeFrom(burstSprite); burstSprite.material.dispose();
      removeFrom(group); kit.dispose();
    },
  };
}
