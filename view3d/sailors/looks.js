// KØS SEJL 3D - sailors/looks.js: who looks like what (design spec 8.6). Pure: looksFor({ cls, index, isPlayer, profile, seed, sailNo, trim, colors }) -> Look. No DOM, no storage, no clock, no Math.random:
// the same inputs give the same figure on every device and in every session. The player's own look comes from the profile (age, avatar), everybody else's from a seeded pick:
// seed = hash(sailNo + ':' + cls + ':' + index). NPC palettes come from a table of 48 ids per age group so a fleet's crews fall into few materials.
// A Look = { cls, index, isPlayer, build ('kid'|'youth'|'adult'), hAnchor, scale, H, hairStyle, gear ('cap'|'bucket'|'helmet'|null), shorts, glasses, palette: [8 colours as '#rrggbb'], key }.
// palette order = the vertex `part` of body.js: skin, jacket, trousers, shoes and gloves, headgear, hair, accent, dark.

export const SKIN = ['#ffdfc4', '#f6c39f', '#e0a37a', '#c68154', '#8d5a36', '#5c3a24']; // = KOS.UI.AVATAR.skin
export const SKIN_NPC = ['#e8b48f', '#dfa57c', '#cf9468', '#b27a4e', '#8d5a36', '#5c3a24']; // the AI crews' tones: the same six, the two palest a touch warmer so a face never reads as a white oval in the sun
export const HAIR = ['#2b1d14', '#5a3720', '#8a4b2a', '#c9772f', '#e8c170', '#f3e3b0', '#b8b8c0', '#ff6f91', '#4fa3ff']; // = AVATAR.hair
export const JACKET = ['#ff7a3d', '#ffb547', '#e8323c', '#18a957', '#49c6f2', '#2b6cb0', '#7b5cff', '#ff6f91', '#1d2433', '#f5f5f5']; // = AVATAR.jacket (kids)
export const JACKET_ADULT = ['#1d2a44', '#b02a2e', '#1c1f24', '#6b7480', '#e8741c']; // navy, red, black, grey, orange
export const TROUSERS = ['#23304a', '#1c1f24', '#5b6670', '#8a7f66', '#24566a'];
export const SHOES = ['#f2f2ee', '#1f2226'];
export const HELMET = ['#f2f2ee', '#1f2226', '#d9363e'];
export const HIVIS = ['#e6e817', '#ff7a1a'];
export const NEUTRAL_CAP = ['#f4f4f0', '#2b3f6b', '#d2d6da'];
export const DARK = '#14161a', WETSUIT = '#1c1f24', DEFAULT_TRIM = '#1f5fbf';
export const HAIR_STYLES = ['short', 'long', 'curly', 'bun', 'cap'];

/** Per class: the builds it accepts (the first is the default), the figure height per crew number (the anchor height H_anchor, spec 8.3) and the clothing. */
export const CLASSES = {
  opti: { builds: ['kid', 'youth'], H: [1.30], gear: 'cap|helmet' },
  tera: { builds: ['kid', 'youth'], H: [1.45], gear: 'cap|helmet' },
  feva: { builds: ['youth'], H: [1.50, 1.55], gear: 'cap|helmet' },
  zest: { builds: ['youth'], H: [1.50, 1.50], gear: 'cap|helmet' },
  ilca: { builds: ['youth'], H: [1.70], gear: 'cap?', shorts: true },
  '29er': { builds: ['youth'], H: [1.70, 1.75], gear: 'helmet', wetsuit: true },
  hboat: { builds: ['adult', 'youth'], H: [1.75, 1.75, 1.75], gear: 'cap', grey: [0] },
  j70: { builds: ['adult', 'youth'], H: [1.75, 1.75, 1.75, 1.75], gear: 'cap|helmet' },
  rib: { builds: ['adult', 'youth'], H: [1.78], gear: 'cap', glasses: true, hiviz: true },
  generic: { builds: ['youth', 'adult'], H: [1.6], gear: 'cap' },
};
const ORDER = ['kid', 'youth', 'adult'];
const AGE = { '8-10': { build: 'kid', scale: 0.92 }, '11-13': { build: 'youth', scale: 0.96 }, '14-17': { build: 'youth', scale: 1.04 }, '18+': { build: 'adult', scale: 1.08 } };
export const SCALE_MIN = 0.88, SCALE_MAX = 1.12;

// ------------------------------------------------------------------ hashing
/** FNV-1a 32 bit of a string. */
export function hash(s) { s = String(s); let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); } return h >>> 0; }
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const pick = (r, arr) => arr[Math.min(arr.length - 1, Math.floor(r() * arr.length))];
const hex = c => (typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c) ? c.toLowerCase() : null);

/** The NPC palette table: 48 ids per age group (skin x jacket x trousers x hair x shoes), fixed and deterministic. */
export const NPC_PALETTES = 48;
export function npcPalette(id, adult) {
  const i = ((id % NPC_PALETTES) + NPC_PALETTES) % NPC_PALETTES, a = i % 6, b = (i / 6) | 0, J = adult ? JACKET_ADULT : JACKET;
  return { skin: SKIN_NPC[a], jacket: J[(a * 3 + b * 7) % J.length], trousers: TROUSERS[(a + b) % TROUSERS.length], hair: HAIR[(a * 5 + b * 3 + 1) % 7], shoes: SHOES[(a + b) % 2] };
}

// ------------------------------------------------------------------ the profile reader
function readProfile(p) {
  try {
    if (typeof p === 'function') p = p();
    if (!p || typeof p !== 'object') return null;
    const age = typeof p.age === 'string' ? p.age : '', av = p.avatar && typeof p.avatar === 'object' ? p.avatar : null;
    return {
      age, boatColor: hex(p.boatColor), sailNo: p.sailNo == null ? null : String(p.sailNo),
      skin: av ? hex(av.skin) : null, hair: av ? hex(av.hair) : null, jacket: av ? hex(av.jacket) : null, style: av && HAIR_STYLES.includes(av.style) ? av.style : null,
    };
  } catch (e) { return null; } // a throwing KOS.Storage.profile(): fall back to the seeded look
}

function resolveBuild(allowed, want) {
  if (!want || allowed.includes(want)) return want && allowed.includes(want) ? want : allowed[0];
  let best = allowed[0], bd = 9;
  for (const b of allowed) { const d = Math.abs(ORDER.indexOf(b) - ORDER.indexOf(want)); if (d < bd) { bd = d; best = b; } }
  return best;
}

/**
 * The look of one crew member. cls = the class id ('opti' ...), index = the crew number on the boat (0 = helm), isPlayer + profile = the player's own (profile may be a profile object, a function
 * returning one (KOS.Storage.profile, may throw) or null), seed = a number or string (default hash(sailNo + ':' + cls + ':' + index)), trim = the boat's trim colour (accent and, for caps, the headgear colour).
 */
export function looksFor(o) {
  o = o || {};
  const cls = typeof o.cls === 'string' ? o.cls : (o.cls && o.cls.id) || 'generic', index = o.index | 0, C = CLASSES[cls] || CLASSES.generic;
  const prof = o.isPlayer ? readProfile(o.profile) : null;
  const sailNo = o.sailNo != null ? o.sailNo : (prof && prof.sailNo != null ? prof.sailNo : '');
  const seed = o.seed != null ? (typeof o.seed === 'number' ? o.seed >>> 0 : hash(o.seed)) : hash(sailNo + ':' + cls + ':' + index);
  const r = rng(seed ^ 0x9e3779b9);
  const trim = hex(o.trim) || (o.colors && hex(o.colors.trim)) || (prof && prof.boatColor) || DEFAULT_TRIM;
  const nCrew = C.H.length, anchor = C.H[Math.min(index, nCrew - 1)];
  // build and size
  let build = C.builds[0], scale = 1 + (r() - 0.5) * 0.1; // NPC variety +-5 %
  if (prof) {
    const a = AGE[prof.age];
    if (a) { build = resolveBuild(C.builds, a.build); scale = a.scale; } else scale = 1;
  } else if (C.builds.length > 1 && cls !== 'hboat' && cls !== 'j70' && cls !== 'rib' && r() < 0.15) build = C.builds[1]; // an occasional youth in a kids' boat
  scale = Math.min(SCALE_MAX, Math.max(SCALE_MIN, scale));
  const adult = build === 'adult';
  // palette
  const np = npcPalette(seed % NPC_PALETTES, adult);
  let skin = np.skin, hairCol = np.hair, jacket = np.jacket;
  if (C.hiviz) jacket = pick(r, HIVIS);
  if (cls === 'hboat' && C.grey && C.grey.includes(index)) hairCol = '#b8b8c0';
  if (prof) { if (prof.skin) skin = prof.skin; if (prof.hair) hairCol = prof.hair; if (prof.jacket && !C.hiviz) jacket = prof.jacket; }
  const trousers = C.wetsuit ? WETSUIT : np.trousers;
  // hair style and headgear
  let hairStyle = pick(r, ['short', 'short', 'long', 'curly', 'bun']);
  if (adult && hairStyle === 'bun') hairStyle = 'short';
  let gear = C.gear === 'cap?' ? (r() < 0.5 ? 'cap' : null) : C.gear === 'cap|helmet' ? (r() < 0.5 ? 'cap' : 'helmet') : C.gear;
  if (prof && prof.style) {
    hairStyle = prof.style;
    if (prof.style === 'cap' && gear !== 'helmet') gear = 'cap';
  }
  if (cls === 'rib') hairStyle = hairStyle === 'bun' ? 'short' : hairStyle;
  const gearCol = gear === 'helmet' ? pick(r, HELMET) : gear === 'bucket' || index === 0 || (prof && prof.boatColor) ? trim : pick(r, NEUTRAL_CAP); // caps: the helm wears the boat's colour, the crew a neutral one
  const palette = [skin, jacket, trousers, np.shoes, gearCol, hairCol, trim, DARK];
  return {
    cls, index, isPlayer: !!o.isPlayer, build, hAnchor: anchor, scale, H: anchor * scale, hairStyle, gear, shorts: !!C.shorts, glasses: !!C.glasses,
    palette, key: palette.join(','), seed,
  };
}

/** The geometry key of a look: the figure geometry depends on build, hair style, headgear, shorts and glasses only (never on colours or size). */
export function geometryKey(look) { return [look.build, look.hairStyle, look.gear || 'none', look.shorts ? 's' : 't', look.glasses ? 'g' : '-'].join('|'); }
