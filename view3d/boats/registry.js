// KØS SEJL 3D - boats/registry.js: the plug-in point for boat models (spec 9).
//   register(classId, { build(THREE, opts) -> BoatView, dims })     get(classId) -> the definition, falling back to 'generic'
// BoatView = { root, update(b, dt, ctx), head, tiller, setHull(color), setSailNo(text), setGhost(on), dispose() }; ctx = { waves, t, isPlayer, quality, dist }.
import * as THREE from '../vendor/three.module.min.js';
import * as opti from './opti.js';
import * as generic from './generic.js';

const defs = new Map();
export function register(classId, def) { defs.set(classId, def); return def; }
export function get(classId) { return defs.get(classId) || defs.get('generic'); }
export function has(classId) { return defs.has(classId); }
/** Build a model for a physics boat (its class id is b.cls.id); the generic model stands in when the class has none. */
export function make(b, opts) { return get(b.cls && b.cls.id).build(THREE, Object.assign({ boat: b }, opts)); }

register('generic', generic);
register('opti', opti);
