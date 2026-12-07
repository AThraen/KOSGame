// KØS SEJL 3D - lights.js: light characters ('Fl W 3s', 'Iso R 2s', 'Oc ...'), shared by the scenery (S7) and the marks layer (modes spec 3.2, 7.3). Pure, no three.js, no DOM.
//   parseLight(text) -> { kind: 'steady'|'Fl'|'Iso'|'Oc', period, on }   seconds
//   lightOn(ch, t) -> bool
/** Light character text ('Fl W 3s', 'Iso R 2s', 'Oc ...') -> {kind, period, on} seconds; anything else (or 'F') is steady. */
export function parseLight(text) {
  const m = /\b(Fl|Iso|Oc)\b.*?(\d+(?:\.\d+)?)\s*s\b/i.exec(String(text || ''));
  if (!m) return { kind: 'steady', period: 0, on: 0 };
  const kind = m[1].toLowerCase() === 'iso' ? 'Iso' : m[1].toLowerCase() === 'oc' ? 'Oc' : 'Fl', period = parseFloat(m[2]);
  if (!(period > 0)) return { kind: 'steady', period: 0, on: 0 };
  const on = kind === 'Fl' ? Math.min(1, period * 0.2) : kind === 'Iso' ? period / 2 : period - Math.min(1.5, period * 0.25);
  return { kind, period, on: +on.toFixed(3) };
}
/** Is a light with this character lit at time t (seconds)? */
export function lightOn(ch, t) { return ch.kind === 'steady' || (((t % ch.period) + ch.period) % ch.period) < ch.on; }
