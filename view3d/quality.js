// KØS SEJL 3D - quality.js
// The preset table (design spec 13.2) and the mapping from KOS.Perf.level. The FPS governor logic (spec 13.3) comes in step S5;
// S4 defines the table, the hooks the rest of the bundle reads, and the "may only go down" rule.
// Entries the S4 scene does not use yet (shadows, buildings, trees, wake, ai) are carried so later steps only fill in rendering.

export const ORDER = ['high', 'med', 'low'];

export const PRESETS = {
  high: { id: 'high', dprCap: 2, water: 'reflect', reflectRes: 0.5, shadows: 1024, far: 12000, buildingsKm: 4, trees: 1500, skyline: 'animated', wake: 'ribbon+sprites', aiDetail: 'full', aiMax: 99, antialias: true, skyCube: 1024, fps: 60 },
  med: { id: 'med', dprCap: 1.5, water: 'shader', reflectRes: 0, shadows: 0, far: 6000, buildingsKm: 2.5, trees: 600, skyline: 'static', wake: 'ribbon', aiDetail: 'lod120', aiMax: 99, antialias: false, skyCube: 512, fps: 45 },
  low: { id: 'low', dprCap: 1, water: 'flat', reflectRes: 0, shadows: 0, far: 2500, buildingsKm: 1, trees: 0, skyline: 'ring', wake: 'none', aiDetail: 'low', aiMax: 6, antialias: false, skyCube: 256, fps: 30 },
};

/** KOS.Perf.level 3/2/1 -> high/med/low; 0 (and anything else) has no 3D. */
export function presetForLevel(level) {
  return level >= 3 ? 'high' : level === 2 ? 'med' : level === 1 ? 'low' : null;
}

/** The preset may only go down during a session: returns the lower (cheaper) of the two ids. */
export function lowerOf(a, b) {
  return ORDER.indexOf(a) >= ORDER.indexOf(b) ? a : b;
}

/** Look a preset up by id; unknown ids fall back to 'low'. */
export function setPreset(id) {
  return PRESETS[id] || PRESETS.low;
}

/** A stored per-device preset id ('high'|'med'|'low') or null; 'off' and junk are not presets. */
export function storedPreset(v) { return v === 'high' || v === 'med' || v === 'low' ? v : null; }

/** The preset a session starts at: the Perf-level mapping, lowered to what an earlier session remembered (spec 13.3). */
export function startPreset(level, stored) {
  const base = presetForLevel(level) || 'low', s = storedPreset(stored);
  return s ? lowerOf(base, s) : base;
}

/** The next cheaper preset id, or null at the bottom. */
export function stepDown(id) { const i = ORDER.indexOf(id); return i >= 0 && i < ORDER.length - 1 ? ORDER[i + 1] : null; }

/**
 * Scenery plugs in here: a part is {setPreset(preset)} and is told the new preset on every change (S6-S8 add trees, buildings, shadows,
 * wake, AI detail, each reading its own column of PRESETS). add() applies the current preset to the new part at once.
 */
export function createParts(initial) {
  const parts = [];
  let cur = initial;
  return {
    add(part) { parts.push(part); if (part.setPreset) part.setPreset(cur); return part; },
    remove(part) { const i = parts.indexOf(part); if (i >= 0) parts.splice(i, 1); },
    apply(preset) { cur = preset; for (const p of parts) if (p.setPreset) p.setPreset(preset); },
  };
}

export const GOV = {
  windowMs: 2000,     // rolling mean of frame intervals
  overBudget: 1.25,   // mean above budget * 1.25 ...
  overMs: 3000,       // ... for this long steps down one preset
  cooldownMs: 5000,   // quiet time after opening and after each step
  floorFps: 24,       // 'low' below this ...
  floorMs: 4000,      // ... for this long gives up on 3D
  gapMs: 1000,        // an interval this long was a hidden tab / pause, not a slow frame: the window starts over
};

/**
 * The FPS governor (spec 13.3), pure and clock-free: the caller feeds tick(intervalMs) once per drawn frame; time is the sum of the
 * intervals. onStep(nextId) / onGiveUp() are called at most once per decision. reset() = hidden tab / pause.
 */
export function createGovernor({ preset, onStep, onGiveUp, cfg }) {
  const C = Object.assign({}, GOV, cfg || {});
  let id = preset, T = 0, coolUntil = C.cooldownMs, done = false;
  let buf = [], sum = 0, overSince = -1, floorSince = -1;
  const reset = () => { buf = []; sum = 0; overSince = -1; floorSince = -1; };
  function tick(ms) {
    if (done || !(ms > 0)) return;
    if (ms >= C.gapMs) { reset(); coolUntil = Math.max(coolUntil, T + C.cooldownMs / 2); return; }
    T += ms; buf.push([T, ms]); sum += ms;
    while (buf.length && buf[0][0] <= T - C.windowMs) sum -= buf.shift()[1];
    if (T < coolUntil || T - buf[0][0] < C.windowMs * 0.6) { overSince = -1; floorSince = -1; return; } // not enough fresh frames yet
    const mean = sum / buf.length, budget = 1000 / (PRESETS[id] || PRESETS.low).fps;
    if (id === 'low') {
      if (mean > 1000 / C.floorFps) { if (floorSince < 0) floorSince = T; if (T - floorSince >= C.floorMs) { done = true; onGiveUp && onGiveUp(); } } else floorSince = -1;
      return;
    }
    if (mean > budget * C.overBudget) {
      if (overSince < 0) overSince = T;
      if (T - overSince >= C.overMs) { const next = stepDown(id); id = next; coolUntil = T + C.cooldownMs; reset(); onStep && onStep(next); }
    } else overSince = -1;
  }
  return { tick, reset, get preset() { return id; }, set preset(v) { id = v; coolUntil = T + C.cooldownMs; reset(); } };
}
