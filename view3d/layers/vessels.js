// KØS SEJL 3D - layers/vessels.js: the `vessels` layer (modes spec 3.2 / 6.5): non-physics craft of a mode (rowschool traffic, nav ferries).
//   element { x, y, heading, speed, L, B, kind: 'motor'|'fish'|'ferry'|'ship', color?, name? }   live objects of the mode; game metres, radians, m/s
// One model per element (boats/vessels.js, built at its nominal size and scaled to the element's own L and B, rebuilt if kind, L or B change), a bow wave in the model and a stern wake from
// effects.createWake (big, scaled to B; none at the low preset). Running lights follow feed.night() (0 by day, and until M8a there is no night, so they stay off). Models are keyed by element identity.
import * as THREE from '../vendor/three.module.min.js';
import * as V from '../boats/vessels.js';
import { createWake } from '../effects.js';
import { syncList } from './host.js';
import { removeFrom } from './common.js';

export function create(_THREE, ctx) {
  const group = new THREE.Group();
  group.name = 'layer:vessels';
  ctx.scene.add(group);
  const state = { wm: new WeakMap(), live: [], gen: 0 };
  const wakeOf = (o, preset) => {
    const want = !preset || preset.wake !== 'none';
    if (want && !o.wake) o.wake = createWake(ctx.scene, o.waves, { big: true, scale: Math.max(0.6, o.view.B / 4) });
    else if (!want && o.wake) { o.wake.dispose(); o.wake = null; }
  };
  const make = el => {
    const view = V.build(THREE, { kind: el.kind, L: el.L, B: el.B, color: el.color });
    group.add(view.root);
    return { el, view, kind: el.kind, L: el.L, B: el.B, color: el.color, wake: null, waves: null };
  };
  const drop = o => { if (o.wake) { o.wake.dispose(); o.wake = null; } o.view.dispose(); removeFrom(o.view.root); };
  return {
    group,
    update(layer, t, dt, waves, feed) {
      const list = layer.list || [];
      for (const o of state.live) { const e = o.el; if (e.kind !== o.kind || e.L !== o.L || e.B !== o.B || e.color !== o.color) { drop(o); state.wm.delete(e); o.gen = -1; } }
      syncList(list, state, make, drop);
      const preset = ctx.quality ? ctx.quality() : null, night = feed && typeof feed.night === 'function' ? feed.night() : 0;
      for (const o of state.live) {
        const e = o.el, sp = e.speed || 0;
        o.waves = waves;
        o.view.update(e, dt || 0.016, { waves, t, night, foam: !preset || preset.wake !== 'none' });
        wakeOf(o, preset);
        if (o.wake) {
          const fx = Math.sin(e.heading || 0), fy = -Math.cos(e.heading || 0), hl = o.view.L / 2;
          o.wake.update(dt || 0.016, t, { x: e.x, z: e.y, heading: e.heading || 0, speed: Math.abs(sp), sternX: e.x - fx * hl, sternZ: e.y - fy * hl, size: 1 });
        }
      }
    },
    get count() { return state.live.length; },
    get live() { return state.live; },
    dispose() { for (const o of state.live) drop(o); state.live.length = 0; removeFrom(group); },
  };
}
