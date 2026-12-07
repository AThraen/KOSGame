// KØS SEJL 3D - layers/people.js: the `people` layer (modes spec 3.2 / 6.5). One low-poly figure per element of layer.list, keyed by element identity (host.syncList).
//   element { x, y, kind: 'swimmer'|'coach'|'mob'|'sup'|'flamingo'|'dockhand', heading, cap?, ph, state?, z? }   x, y game metres, heading radians, cap = colour (cap, shirt or float),
//   ph = phase (seconds) for the bob and the strokes, state = 'swim'|'tread'|'paddle'|'wave'|'catch'..., z = standing height of coach and dockhand (default 0.9, the quay top),
//   lift = metres a floating figure is raised out of the water (the rescue's sailor climbing the board), default 0
// Floating kinds ride the waves at their own x, y; standing kinds do not. The figures follow their live element every frame (position, heading, cap). Nothing is copied.
import * as THREE from '../vendor/three.module.min.js';
import { buildPerson } from '../boats/kit.js';
import { syncList } from './host.js';
import { ride, applyRide, makeKit, removeFrom } from './common.js';

const FLOATING = { swimmer: [0.5, 0.2], mob: [0.3, 0.3], sup: [1.5, 0.35], flamingo: [0.7, 0.5] };
const DRAFT = { swimmer: 0, mob: -0.42, sup: 0.04, flamingo: 0.05 }; // height of the figure origin above the water

export function create(_THREE, ctx) {
  const kit = makeKit(THREE), group = new THREE.Group();
  group.name = 'layer:people';
  ctx.scene.add(group);
  const state = { wm: new WeakMap(), live: [], gen: 0 };
  const make = el => { const fig = buildPerson(kit, el.kind, { cap: el.cap, skin: el.skin, board: el.board }); group.add(fig.group); return { el, fig, kind: el.kind, cap: el.cap, st: { y: 0, pitch: 0, roll: 0 }, init: false }; };
  const drop = o => removeFrom(o.fig.group);
  let last = -1;
  return {
    group, kit,
    update(layer, t, dt, waves) {
      const list = layer.list || [];
      // an element whose kind or colour changed is rebuilt (the WeakMap entry is replaced)
      for (let i = 0; i < state.live.length; i++) { const o = state.live[i]; if (o.el.kind !== o.kind || o.el.cap !== o.cap) { drop(o); state.wm.delete(o.el); o.gen = -1; } }
      syncList(list, state, make, drop);
      const k = last < 0 ? 1 : 1 - Math.exp(-Math.min(dt || 0.016, 0.1) / 0.2);
      last = t;
      for (const o of state.live) {
        const el = o.el, g = o.fig.group, fl = FLOATING[el.kind], hd = el.heading || 0;
        if (fl) {
          ride(o.st, waves, el.x, el.y, hd, t, fl[0], fl[1]);
          if (el.kind === 'swimmer') { o.st.pitch *= 0.3; o.st.roll *= 0.3; }
          if (!o.init) { g.position.y = o.st.y; g.rotation.set(o.st.pitch, -hd, o.st.roll, 'YXZ'); o.init = true; }
          applyRide(g, o.st, el.x, el.y, hd, DRAFT[el.kind] + (el.lift || 0) + (el.kind === 'swimmer' ? Math.sin(t * 1.8 + (el.ph || 0)) * 0.025 : 0), k);
        } else { g.position.set(el.x, el.z != null ? el.z : 0.9, el.y); g.rotation.set(0, -hd, 0); }
        o.fig.update(el, t);
      }
    },
    /** The figures drawn now (tests read this). */
    get count() { return state.live.length; },
    get live() { return state.live; },
    dispose() { for (const o of state.live) drop(o); state.live.length = 0; removeFrom(group); kit.dispose(); },
  };
}
