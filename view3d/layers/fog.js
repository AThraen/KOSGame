// KØS SEJL 3D - layers/fog.js: the `fog` layer (modes spec 3.2): low drifting banks of mist (the halloween and Lucia nights).
//   element { x, y, r, a }   game metres: centre, radius, strength 0..~0.2 (the mode's S.fog; the elements themselves never move)
//   opts    { dx, dy, wrap, color }   drift in metres per second (the mode's own wind drift), wrap = the period (m) the banks repeat in round the player
//           (the 2D night wraps its banks round the boat every 360 m), color = hex (lilac for Halloween, blue-white for Lucia)
// Each bank is three additive soft sprites at 0.8, 1.7 and 2.7 m, wide and low (a bank is a few metres thick however wide it is). They are drawn without scene fog (the dark
// night fog would swallow an additive sprite) and sit on the water: the water hides their lower half. Under reduced motion the banks stand still (the mode's own 2D rule).
// Everything the layer built (sprite materials) is freed by dispose(); the shared glow texture is not.
import * as THREE from '../vendor/three.module.min.js';
import { syncList } from './host.js';
import { removeFrom } from './common.js';
import { glowSprite } from '../effects.js';

const BANDS = [0.8, 1.7, 2.7];
const reduced = () => { try { return !!globalThis.KOS.Storage.settings().reducedMotion; } catch (e) { return false; } };

export function create(_THREE, ctx) {
  const group = new THREE.Group();
  group.name = 'layer:fog';
  ctx.scene.add(group);
  const state = { wm: new WeakMap(), live: [], gen: 0 };
  const make = el => {
    const sprites = BANDS.map(() => { const s = glowSprite(0xcdc3ff, 1); s.name = 'fog'; s.renderOrder = 5; s.frustumCulled = false; group.add(s); return s; });
    return { el, sprites, col: -1 };
  };
  const drop = o => { for (const s of o.sprites) { removeFrom(s); s.material.dispose(); } };
  const wrapAround = (v, c, w) => c + ((((v - c) + w / 2) % w) + w) % w - w / 2;
  return {
    group,
    update(layer, t, dt, waves, feed) {
      const opts = layer.opts || {}, tm = reduced() ? 0 : t, w = opts.wrap > 0 ? opts.wrap : 0, me = feed && feed.me;
      const col = opts.color != null ? opts.color : 0xcdc3ff, ox = (opts.dx || 0) * tm, oy = (opts.dy || 0) * tm;
      syncList(layer.list || [], state, make, drop);
      for (const o of state.live) {
        const el = o.el;
        let x = el.x + ox, y = el.y + oy;
        if (w && me) { x = wrapAround(x, me.x, w); y = wrapAround(y, me.y, w); }
        const wide = 2.2 * (el.r || 50), thick = Math.min(12, Math.max(5, (el.r || 50) * 0.14));
        for (let i = 0; i < BANDS.length; i++) {
          const s = o.sprites[i], sway = tm ? Math.sin(tm * 0.15 + el.x * 0.05 + i) * 0.04 : 0;
          if (o.col !== col) s.material.color.set(col);
          s.position.set(x, BANDS[i] + (waves ? waves.height(x, y, t) : 0) * 0.3, y);
          s.scale.set(wide * (1 + sway), thick, 1);
          s.material.opacity = Math.min(1, (el.a || 0.12) * 1.1);
        }
        o.col = col;
      }
    },
    /** The banks drawn now: [{ el, sprites }] (tests read this). */
    get count() { return state.live.length; },
    get live() { return state.live; },
    dispose() { for (const o of state.live) drop(o); state.live.length = 0; removeFrom(group); },
  };
}
