// KØS SEJL 3D - boats/registry.js: the plug-in point for boat models (spec 9).
//   register(classId, { build(THREE, opts) -> BoatView, dims })     get(classId) -> the definition, falling back to 'generic'
//   has(classId) -> true when the class is LOADED       loaded() -> the loaded class ids       preload(ids) -> Promise (resolves when every id is loaded)
// BoatView = { root, update(b, dt, ctx), head, tiller, setHull(color), setSailNo(text), setGhost(on), dispose(), setNight(n) (added here: navigation lights above 0.3) }; ctx = { waves, t, isPlayer, quality, dist, night }.
// Only 'opti' and 'generic' are static; every other class is a lazy module (declare(classId, file) names its file, loaded with a dynamic import).
import * as THREE from '../vendor/three.module.min.js';
import * as opti from './opti.js';
import * as generic from './generic.js';
import { attachNavLights } from './navlights.js';
import { mergeAgent } from './agentmerge.js';
import { mergeMeshes } from '../meshmerge.js';

const defs = new Map();
const files = new Map();    // classId -> module file (relative to this directory) for lazy classes
const loading = new Map();  // classId -> Promise
export function register(classId, def) { defs.set(classId, def); return def; }
export function get(classId) { return defs.get(classId) || defs.get('generic'); }
export function has(classId) { return defs.has(classId); }
export function loaded() { return [...defs.keys()]; }
/** Name the module file of a lazy class, e.g. declare('tera', 'tera.js'). A module exports `dims` and `build` (it is registered as is). */
export function declare(classId, file) { files.set(classId, file); }
/** Load the given classes (ids already loaded or without a declared file resolve at once; a failed import is not fatal: the class stays generic). */
export function preload(ids) {
  const jobs = [];
  for (const id of ids || []) {
    if (!id || defs.has(id)) continue;
    const file = files.get(id);
    if (!file) continue;
    if (!loading.has(id)) {
      loading.set(id, import('./' + file).then(mod => { register(id, mod); }, e => { if (typeof console !== 'undefined') console.warn('[view3d] boat class ' + id + ' not loaded', e); }).then(() => { loading.delete(id); }));
    }
    jobs.push(loading.get(id));
  }
  return Promise.all(jobs).then(() => undefined);
}
/** Build a model for a physics boat (its class id is b.cls.id). Synchronous: the generic model stands in for a class that is not loaded (a preload is requested). opts.agent (the scenery's sailing agents, never the player or a rival): the parts are merged into a few meshes (agentmerge.js). */
export function make(b, opts) {
  const id = b.cls && b.cls.id;
  if (id && !defs.has(id) && files.has(id)) preload([id]);
  const view = get(id).build(THREE, Object.assign({ boat: b }, opts));
  const agent = !!(opts && opts.agent);
  return attachNavLights(THREE, agent ? mergeAgent(THREE, view) : opts && opts.merge ? mergeModel(view) : view, b, { agent }); // + setNight(n): the navigation lights (M8a); agents get the one-draw-call cloud
}

/** A unit cylinder or box that the model stretches between two points every frame (sheets, mast segments, the daggerboard): never merged, it would be baked again every frame. */
function stretched(o) {
  const g = o.geometry, p = g && g.parameters;
  if (!p || p.height !== 1) return false;
  if (g.type === 'CylinderGeometry') return o.position.lengthSq() === 0 && o.scale.x === 1 && o.scale.y === 1 && o.scale.z === 1;
  return g.type === 'BoxGeometry';
}
/** opts.merge (the feed's boats on the low preset, perf review 2026-12-22): the model's plain meshes are merged per parent and look (meshmerge.js): the same picture in fewer draw calls.
 *  The sailors and the parts the model stretches every frame stay as they are; the merge follows the model after each update and is freed with it. */
function mergeModel(view) {
  const h = mergeMeshes(THREE, view.root, { stop: o => !!(o.userData && o.userData.sailor) || o.name === 'sailor', skip: stretched, noShadows: true });
  if (!h) return view;
  const update = view.update, dispose = view.dispose;
  view.update = function (b, dt, ctx) { update.call(view, b, dt, ctx); h.sync(); };
  view.dispose = function () { dispose.call(view); h.dispose(); for (const m of h.sources) { m.geometry.dispose(); m.material.dispose(); } };
  view.lowMerge = h;
  return view;
}

register('generic', generic);
// lazy classes (M2a: tera, ilca; M2b: zest, feva; M3: 29er, hboat, j70; M4: rib, vessels); a player with only Optimists never requests these files
declare('tera', 'tera.js');
declare('ilca', 'ilca.js');
declare('zest', 'zest.js');
declare('feva', 'feva.js');
declare('29er', 'skiff29.js');
declare('hboat', 'hboat.js');
declare('j70', 'j70.js');
declare('rib', 'rib.js');            // M4: the club RIB (a motor boat)
declare('vessels', 'vessels.js');    // M4: motor, fish, ferry and ship models for the vessels layer (not a boat class: preload(['vessels']) just fetches the file)
register('opti', opti);
