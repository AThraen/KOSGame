// KØS SEJL 3D - quality.js
// The preset table (design spec 13.2) and the mapping from KOS.Perf.level. The FPS governor logic (spec 13.3) comes in step S5;
// S4 defines the table, the hooks the rest of the bundle reads, and the "may only go down" rule.
// sailors: the distances (m) up to which a figure has LOD 0 / 1 / 2 (design spec 8.8; sailors/index.js lodFor); at low only the player's own figure is drawn (LOD 1). Beyond lod2 the boat's own lod model has no crew.
// boats (boat scenery, design spec 2026-12-09 section 11): moored {frac = rank threshold, near / cull / rock = LOD, cull and rocking distances in m}, club {trolley / rack / slip boats, RIBs, buoy boats, cull m},
//   agents {max alive, crewed = models with crew, lod2 m, wakes}, caps {drawCalls (scenery), agentCalls (the agents: the measured worst case of the merged models + 15 percent, spec 11), triangles (whole scene, worst pose), cpuMs (median per update), spawnMs (one agent)}. Starting caps: B2b / B5 measure and tighten them.
// Entries the S4 scene does not use yet (shadows, buildings, trees, wake, ai) are carried so later steps only fill in rendering.

export const ORDER = ['high', 'med', 'low'];

export const PRESETS = {
  high: { id: 'high', dprCap: 2, water: 'reflect', foam: 'noise', reflectRes: 1, shadows: 1024, far: 12000, buildingsKm: 4, trees: 1500, skyline: 'animated', wake: 'ribbon+sprites', aiDetail: 'full', aiMax: 99, antialias: true, skyCube: 1024, fps: 60, sailors: { lod0: 30, lod1: 80, lod2: 160 }, boats: { moored: { frac: 1, near: 150, cull: 650, rock: 140 }, club: { trolley: 64, rack: 30, slip: 5, ribs: 3, buoy: 2, cull: 700 }, agents: { max: 7, crewed: 3, lod2: 160, wakes: 4 }, caps: { drawCalls: 60, triangles: 130000, cpuMs: 0.6, spawnMs: 8, agentCalls: 75 } } },
  med: { id: 'med', dprCap: 1.25, dprCapMobile: 2, water: 'reflect', foam: 'noise', reflectRes: 0.25, shadows: 0, far: 6000, buildingsKm: 2.5, trees: 600, skyline: 'static', wake: 'ribbon', aiDetail: 'lod120', aiMax: 99, antialias: false, skyCube: 512, fps: 45, sailors: { lod0: 15, lod1: 50, lod2: 120 }, boats: { moored: { frac: 0.55, near: 100, cull: 380, rock: 70 }, club: { trolley: 34, rack: 14, slip: 3, ribs: 2, buoy: 2, cull: 350 }, agents: { max: 3, crewed: 1, lod2: 120, wakes: 3 }, caps: { drawCalls: 34, triangles: 55000, cpuMs: 0.35, spawnMs: 7, agentCalls: 31 } } },
  low: { id: 'low', dprCap: 1, water: 'flat', foam: 'tint', reflectRes: 0, shadows: 0, far: 2500, buildingsKm: 1, trees: 0, skyline: 'ring', wake: 'none', aiDetail: 'low', aiMax: 6, antialias: false, skyCube: 256, fps: 30, sailors: { lod0: 0, lod1: 0, lod2: 0 }, boats: { moored: { frac: 0.28, near: 0, cull: 220, rock: 0 }, club: { trolley: 14, rack: 0, slip: 1, ribs: 1, buoy: 1, cull: 200 }, agents: { max: 2, crewed: 0, lod2: 0, wakes: 0 }, caps: { drawCalls: 14, triangles: 11000, cpuMs: 0.12, spawnMs: 5, agentCalls: 12 } } },
};

/** KOS.Perf.level 3/2/1 -> high/med/low; 0 (and anything else) has no 3D. Since Q1 only phones use this as a cap (js/ui/view3d.js plan()); desktops are capped by level 0 and lowFx alone. */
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

// ---------------------------------------------------------------- the GPU probe (Q1)
// The first 3D open (and a remembered probe older than PROBE.maxAgeDays, and a pick of Auto in Settings) renders the real scene at the
// highest allowed preset for PROBE.frames frames behind the Loading chip and picks the preset from the frame intervals.
export const PROBE = { skip: 6, frames: 45, maxMs: 5000, minFrames: 10, maxAgeDays: 14, okMean: 1.25, okP90: 1.8 };
// rough cost of each preset relative to high (reflection pass + shadows + dpr): the probe measures one preset and scales to the cheaper ones
export const COST = { high: 1, med: 0.6, low: 0.3 };

/** median and 90th percentile of a list of frame intervals (ms). */
export function stats(ms) {
  const s = ms.slice().sort((a, b) => a - b);
  return { n: s.length, med: s.length ? s[s.length >> 1] : 0, p90: s.length ? s[Math.min(s.length - 1, Math.floor(s.length * 0.9))] : 0 };
}

/** The best preset (at or below probed) whose scaled median and p90 fit its fps budget; 'low' when none does. */
export function decideProbe(ms, probed) {
  const st = stats(ms), from = ORDER.indexOf(probed) >= 0 ? probed : 'high';
  if (!st.n) return from;
  for (let i = ORDER.indexOf(from); i < ORDER.length; i++) {
    const id = ORDER[i], k = COST[id] / COST[from], b = 1000 / PRESETS[id].fps;
    if (st.med * k <= b * PROBE.okMean && st.p90 * k <= b * PROBE.okP90) return id;
  }
  return 'low';
}

/** Feeds frame intervals; add(ms) returns the decided preset id once enough frames were seen (and null before). reset() = hidden tab. */
export function createProbe(probed, cfg) {
  const C = Object.assign({}, PROBE, cfg || {});
  let seen = 0, T = 0, buf = [], done = false;
  const reset = () => { seen = 0; T = 0; buf = []; };
  function add(ms) {
    if (done || !(ms > 0)) return null;
    if (ms >= GOV.gapMs) { reset(); return null; }
    seen++; T += ms;
    if (seen > C.skip) buf.push(ms); // the first frames pay for shader compiles and texture uploads
    if (buf.length >= C.frames || (T >= C.maxMs && buf.length >= C.minFrames)) { done = true; return decideProbe(buf, probed); }
    return null;
  }
  return { add, reset, get done() { return done; } };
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
  raiseFps: 55,       // a stepped-down view that holds this rate ...
  raiseMs: 20000,     // ... for this long goes one preset up again (never above the one it was opened at)
  heldMs: 60000,      // a raise that lasts this long was right (onHeld); one that does not was wrong: the next try waits 3 times as long,
  raiseTries: 2,      // and after this many wrong ones the view stays where it is
  gapMs: 1000,        // an interval this long was a hidden tab / pause, not a slow frame: the window starts over
};

/**
 * The FPS governor (spec 13.3), pure and clock-free: the caller feeds tick(intervalMs) once per drawn frame; time is the sum of the
 * intervals. onStep(nextId) / onGiveUp() are called at most once per decision. reset() = hidden tab / pause.
 * A slow spell (another program, a background download) is not for good: with onRaise the governor steps up again, see GOV.raise*.
 */
export function createGovernor({ preset, onStep, onGiveUp, onRaise, onHeld, cfg }) {
  const C = Object.assign({}, GOV, cfg || {});
  let id = preset, T = 0, coolUntil = C.cooldownMs, done = false;
  let buf = [], sum = 0, overSince = -1, floorSince = -1, goodSince = -1;
  let max = preset, raisedAt = -1, raiseWait = C.raiseMs, wrong = 0;
  const reset = () => { buf = []; sum = 0; overSince = -1; floorSince = -1; goodSince = -1; };
  function tick(ms) {
    if (done || !(ms > 0)) return;
    if (ms >= C.gapMs) { reset(); coolUntil = Math.max(coolUntil, T + C.cooldownMs / 2); return; }
    T += ms; buf.push([T, ms]); sum += ms;
    while (buf.length && buf[0][0] <= T - C.windowMs) sum -= buf.shift()[1];
    if (T < coolUntil || T - buf[0][0] < C.windowMs * 0.6) { overSince = -1; floorSince = -1; return; } // not enough fresh frames yet
    const mean = sum / buf.length, budget = 1000 / (PRESETS[id] || PRESETS.low).fps;
    if (raisedAt >= 0 && T - raisedAt >= C.heldMs) { raisedAt = -1; wrong = 0; raiseWait = C.raiseMs; onHeld && onHeld(id); }
    if (onRaise && wrong < C.raiseTries && ORDER.indexOf(id) > ORDER.indexOf(max) && mean <= 1000 / C.raiseFps) {
      if (goodSince < 0) goodSince = T;
      if (T - goodSince >= raiseWait) { id = ORDER[ORDER.indexOf(id) - 1]; raisedAt = T; coolUntil = T + C.cooldownMs; reset(); onRaise(id); return; }
    } else goodSince = -1;
    if (id === 'low') {
      if (mean > 1000 / C.floorFps) { if (floorSince < 0) floorSince = T; if (T - floorSince >= C.floorMs) { done = true; onGiveUp && onGiveUp(); } } else floorSince = -1;
      return;
    }
    if (mean > budget * C.overBudget) {
      if (overSince < 0) overSince = T;
      if (T - overSince >= C.overMs) { const next = stepDown(id); id = next; if (raisedAt >= 0) { raisedAt = -1; wrong++; raiseWait *= 3; } coolUntil = T + C.cooldownMs; reset(); onStep && onStep(next); }
    } else overSince = -1;
  }
  return { tick, reset, get preset() { return id; }, get max() { return max; }, set max(v) { max = v; }, set preset(v) { id = max = v; raisedAt = -1; wrong = 0; raiseWait = C.raiseMs; coolUntil = T + C.cooldownMs; reset(); } };
}
