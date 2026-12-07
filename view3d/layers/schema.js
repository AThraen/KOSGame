// KØS SEJL 3D - layers/schema.js: pure validation of one feed layer (spec 3.2). No three.js, no DOM: node-testable.
//   validateLayer(layer) -> { ok: true } | { ok: false, error: string }
// A layer is { key, type, list | data, opts }: `key` a non-empty string unique in the feed, `type` a lower-case word naming
// view3d/layers/<type>.js, `list` the mode's own live array (never copied), `data` an object for layers that are not a list, `opts` optional.
const TYPE_RE = /^[a-z][a-z0-9]*$/;

export function validateLayer(layer) {
  if (!layer || typeof layer !== 'object') return { ok: false, error: 'layer is not an object' };
  if (typeof layer.key !== 'string' || !layer.key) return { ok: false, error: 'layer.key must be a non-empty string' };
  if (typeof layer.type !== 'string' || !TYPE_RE.test(layer.type)) return { ok: false, error: 'layer.type must be a lower-case word' };
  if (layer.list != null && !Array.isArray(layer.list)) return { ok: false, error: 'layer.list must be an array' };
  if (layer.data != null && typeof layer.data !== 'object') return { ok: false, error: 'layer.data must be an object' };
  if (layer.opts != null && typeof layer.opts !== 'object') return { ok: false, error: 'layer.opts must be an object' };
  return { ok: true };
}
