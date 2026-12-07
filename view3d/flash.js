// KØS SEJL 3D - flash.js: the squall's lightning as a RAMPED burst (modes spec 7.3, the photosensitivity rule). Pure: no three.js, no DOM, node-testable.
//   createFlash(reduced) -> { step(dt, raw) -> level 0..1, level }
//     reduced   () => boolean, read on every step: settings().reducedMotion
//     raw       the mode's own flash value (rib storm: S.flash, 1 or 1.4 the moment lightning strikes, then 2.5 per second down): only a JUMP up starts a burst
// The rules this keeps (a test samples them): a burst rises over RISE seconds and falls over FALL (never a one-frame peak: a step moves at most a quarter of the way up),
// at most 3 bursts per second (a strike within 1/3 s of the last burst's start is dropped), and under reduced motion no flash at all in the sense of the rule: a soft swell
// (peak 40 percent, at least 300 ms to rise, 700 ms to fall) instead of a flash.
export const RULES = { maxPerSecond: 3, rise: 0.12, fall: 0.35, riseReduced: 0.4, fallReduced: 0.7, peakReduced: 0.4 };

export function createFlash(reduced) {
  let level = 0, peak = 0, phase = 'idle', prev = 0, clock = 0, lastStart = -1e9;
  return {
    step(dt, raw) {
      const red = !!(reduced && reduced());
      const d = Math.min(Math.max(dt || 0, 0), RULES.rise / 4); // a long frame (a slow device, a hidden tab) must not make a one-step jump: a quarter of the rise at most
      clock += d;
      raw = raw || 0;
      if (raw - prev > 0.2 && clock - lastStart >= 1 / RULES.maxPerSecond) {
        lastStart = clock; phase = 'rise';
        peak = Math.min(1, raw) * (red ? RULES.peakReduced : 1);
      }
      prev = raw;
      if (phase === 'rise') {
        level += d / (red ? RULES.riseReduced : RULES.rise) * peak;
        if (level >= peak) { level = peak; phase = 'fall'; }
      } else if (phase === 'fall') {
        level -= d / (red ? RULES.fallReduced : RULES.fall) * peak;
        if (level <= 0) { level = 0; phase = 'idle'; }
      }
      return level;
    },
    get level() { return level; },
  };
}
