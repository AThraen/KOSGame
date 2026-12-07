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
