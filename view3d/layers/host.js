// KØS SEJL 3D - layers/host.js: the layer host (spec 3.2). Keeps one instance per layer key, reconciles the feed's layers every frame.
//   createLayerHost({ THREE, scene, ctx, warn, load }) -> { update(layers, t, dt, waves, feed), dispose(), instances, size }
//     layers  feed.layers: an array of { key, type, list|data, opts } (or undefined). Read only, never copied.
//     warn    called once per unknown type / invalid layer (index.js passes console.warn in tests only, nothing in production)
//     load    (type) -> Promise<module>; default: a same-origin dynamic import of ./<type>.js
// A layer type is a module exporting create(THREE, ctx) -> { update(layer, t, dt, waves, feed), dispose() }.
// A key that leaves the feed is disposed on that frame. A key whose type changes is disposed and rebuilt. Unknown types are ignored.
// Instances use syncList() to add and remove one drawn object per list element (a WeakMap by element identity, no per-frame allocation).
import { validateLayer } from './schema.js';

/** Dev-only layer: a small box at every {x, y} of the list (the host's own test and the way to see the plumbing work). */
const TEST_TYPE = {
  create(THREE, ctx) {
    const geo = new THREE.BoxGeometry(1, 1, 1), mat = new THREE.MeshBasicMaterial({ color: 0xff00ff });
    const group = new THREE.Group();
    ctx.scene.add(group);
    const state = { wm: new WeakMap(), live: [], gen: 0 };
    return {
      group,
      update(layer) {
        syncList(layer.list || [], state, el => { const m = new THREE.Mesh(geo, mat); group.add(m); return { m, el }; }, o => group.remove(o.m));
        for (const o of state.live) o.m.position.set(o.el.x, 0.5, o.el.y);
      },
      dispose() { for (const o of state.live) group.remove(o.m); state.live.length = 0; ctx.scene.remove(group); geo.dispose(); mat.dispose(); },
    };
  },
};

/**
 * Reconcile the drawn objects with a live list. state = { wm: WeakMap, live: [], gen: 0 }. make(el) -> obj (gets .gen set here), drop(obj).
 * Objects of elements that left the list are dropped. Returns state.live (the objects, in list order of first sight).
 */
export function syncList(list, state, make, drop) {
  const g = ++state.gen;
  for (let i = 0; i < list.length; i++) {
    const el = list[i];
    if (el == null || typeof el !== 'object') continue;
    let o = state.wm.get(el);
    if (!o) { o = make(el); state.wm.set(el, o); state.live.push(o); }
    o.gen = g;
  }
  let w = 0;
  for (let i = 0; i < state.live.length; i++) {
    const o = state.live[i];
    if (o.gen === g) state.live[w++] = o; else { if (o.el) state.wm.delete(o.el); drop(o); } // forget the element too: the same object may come back (the school's one target ring)
  }
  state.live.length = w;
  return state.live;
}

export function createLayerHost({ THREE, scene, ctx, warn, load }) {
  const instances = new Map(); // key -> { type, inst }
  const types = new Map([['test', TEST_TYPE]]); // type -> module, or 'loading' / 'bad'
  const warned = new Set();
  let dead = false;
  const say = msg => { if (warn && !warned.has(msg)) { warned.add(msg); warn(msg); } };
  const fetchType = load || (type => import('./' + type + '.js'));
  const hostCtx = Object.assign({ THREE, scene }, ctx);

  function typeOf(type) {
    const have = types.get(type);
    if (have === 'loading' || have === 'bad') return null;
    if (have) return have;
    types.set(type, 'loading');
    Promise.resolve().then(() => fetchType(type)).then(mod => {
      if (dead) return;
      if (mod && typeof mod.create === 'function') types.set(type, mod); else { types.set(type, 'bad'); say('[view3d] layer type "' + type + '" has no create()'); }
    }, () => { types.set(type, 'bad'); say('[view3d] unknown layer type "' + type + '" ignored'); });
    return null;
  }

  function drop(key) {
    const rec = instances.get(key);
    if (!rec) return;
    instances.delete(key);
    try { rec.inst.dispose(); } catch (e) { say('[view3d] layer "' + key + '" dispose failed: ' + e); }
  }

  const seen = new Set();
  function update(layers, t, dt, waves, feed) {
    if (dead) return;
    seen.clear();
    if (layers) {
      for (let i = 0; i < layers.length; i++) {
        const layer = layers[i], v = validateLayer(layer);
        if (!v.ok) { say('[view3d] layer ignored: ' + v.error); continue; }
        seen.add(layer.key);
        let rec = instances.get(layer.key);
        if (rec && rec.type !== layer.type) { drop(layer.key); rec = null; }
        if (!rec) {
          const mod = typeOf(layer.type);
          if (!mod) continue; // unknown or still loading: retried next frame, ignored for good once it failed
          rec = { type: layer.type, inst: mod.create(THREE, hostCtx) };
          instances.set(layer.key, rec);
        }
        rec.inst.update(layer, t, dt, waves, feed);
      }
    }
    for (const key of [...instances.keys()]) if (!seen.has(key)) drop(key);
  }

  function dispose() {
    for (const key of [...instances.keys()]) drop(key);
    dead = true;
  }

  return { update, dispose, instances, get size() { return instances.size; } };
}
