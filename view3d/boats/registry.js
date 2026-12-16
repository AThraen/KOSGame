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
  return attachNavLights(THREE, agent ? mergeAgent(THREE, view) : view, b, { agent }); // + setNight(n): the navigation lights (M8a); agents get the one-draw-call cloud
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
