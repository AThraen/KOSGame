// KØS SEJL 3D - lights.js: light characters ('Fl W 3s', 'Iso R 2s', 'Oc ...', 'Q', 'VQ', 'Q(3) 10s', 'Q(6)+LFl 15s', 'LFl 10s'), shared by the scenery (S7), the marks layer (modes spec 3.2, 7.3)
// and the boats' navigation lights. Pure, no three.js, no DOM.
//   parseLight(text) -> { kind: 'steady'|'Fl'|'Iso'|'Oc'|'Q', period, on, ... }   seconds
//   lightOn(ch, t) -> bool                    the hard on/off state (what the node tests of M5 read)
//   lightLevel(ch, t, reduced) -> 0..1        the drawn brightness: hard on/off normally; under reduced motion no flash at all (spec 7.3, the photosensitivity rule):
//                                             Q / VQ / UQ are held at 50 percent, the slow lights (Fl, Iso, Oc) fade with a ramp of at least 300 ms
//   reducedMotion() -> bool                   KOS.Storage.settings().reducedMotion, false when there is no storage
// The rate cap (at most 3 flashes per second, whatever the text asks for) is kept here: no period is shorter than MIN_PERIOD, and UQ (4 per second) is slowed to it.
export const RULES = { maxPerSecond: 3, minPeriod: 0.34, ramp: 0.3, heldReduced: 0.5 };

/** Light character text -> {kind, period, on} seconds; anything else (or 'F') is steady. Q family: {kind:'Q', period, on, sub, n, lfl} (sub = one quick flash cycle, n = flashes in a group, 0 = continuous). */
export function parseLight(text) {
  const s = String(text || '');
  const pm = /(\d+(?:\.\d+)?)\s*s\b/i.exec(s), per = pm ? parseFloat(pm[1]) : 0;
  const q = /\b(UQ|VQ|Q)\b(?:\((\d+)\))?(\+LFl)?/.exec(s);
  if (q) {
    const sub = Math.max(RULES.minPeriod, q[1] === 'Q' ? 1 : q[1] === 'VQ' ? 0.5 : 0.25), n = q[2] ? parseInt(q[2], 10) : 0, lfl = !!q[3];
    if (!n) return { kind: 'Q', period: sub, on: +(sub / 2).toFixed(3), sub, n: 0, lfl: false };
    return { kind: 'Q', period: Math.max(per, n * sub + (lfl ? 2.6 : 0.5)), on: +(sub / 2).toFixed(3), sub, n, lfl };
  }
  if (/\bLFl\b/.test(s) && per > 0) { const p = Math.max(per, RULES.minPeriod); return { kind: 'Fl', period: p, on: +Math.min(2, p * 0.4).toFixed(3) }; }
  const m = /\b(Fl|Iso|Oc)\b.*?(\d+(?:\.\d+)?)\s*s\b/i.exec(s);
  if (!m) return { kind: 'steady', period: 0, on: 0 };
  const kind = m[1].toLowerCase() === 'iso' ? 'Iso' : m[1].toLowerCase() === 'oc' ? 'Oc' : 'Fl', period0 = parseFloat(m[2]);
  if (!(period0 > 0)) return { kind: 'steady', period: 0, on: 0 };
  const period = Math.max(period0, RULES.minPeriod);
  const on = kind === 'Fl' ? Math.min(1, period * 0.2) : kind === 'Iso' ? period / 2 : period - Math.min(1.5, period * 0.25);
  return { kind, period, on: +on.toFixed(3) };
}
const phase = (ch, t) => ((t % ch.period) + ch.period) % ch.period;
/** Is a light with this character lit at time t (seconds)? */
export function lightOn(ch, t) {
  if (ch.kind === 'steady') return true;
  const p = phase(ch, t);
  if (ch.kind === 'Q' && ch.n) {
    if (p < ch.n * ch.sub) return (p % ch.sub) < ch.sub / 2;
    return !!ch.lfl && p >= ch.n * ch.sub + 0.5 && p < ch.n * ch.sub + 2.5;
  }
  return p < ch.on;
}
const smooth = x => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
// a bump of width w starting at x = 0 (0 outside), rising and falling over RULES.ramp (or half the width when that is shorter)
function bump(x, w) {
  if (x < 0 || x >= w) return 0;
  const r = Math.min(RULES.ramp, w / 2);
  return x < r ? smooth(x / r) : x > w - r ? smooth((w - x) / r) : 1;
}
// the slow lights under reduced motion: the on-window of Fl / Iso (the dark window of Oc) becomes a fade of at least 2 x RULES.ramp wide; a window shorter than that is widened
// around its middle and its depth scaled down, so no step is ever faster than a 300 ms ramp
function soft(ch, p) {
  const oc = ch.kind === 'Oc', width = oc ? ch.period - ch.on : ch.on, start = oc ? ch.on : 0;
  const w = Math.max(width, 2 * RULES.ramp), a = Math.min(1, Math.max(0.35, width / (2 * RULES.ramp))), x0 = start - (w - width) / 2;
  let m = 0;
  for (let k = -1; k <= 1; k++) m = Math.max(m, bump(p - x0 + k * ch.period, w));
  return oc ? 1 - a * m : a * m;
}
/** The brightness 0..1 of a light at time t. reduced: no flash (spec 7.3); slow lights ramp, quick lights are held at 50 percent. */
export function lightLevel(ch, t, reduced) {
  if (ch.kind === 'steady') return 1;
  if (!reduced) return lightOn(ch, t) ? 1 : 0;
  if (ch.kind === 'Q') return RULES.heldReduced;
  return soft(ch, phase(ch, t));
}
/** KOS.Storage.settings().reducedMotion (false without storage). */
export function reducedMotion() { try { return !!globalThis.KOS.Storage.settings().reducedMotion; } catch (e) { return false; } }
