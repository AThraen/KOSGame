// KØS SEJL — tools/world-literals.js
// The no-literals lint (true-scale spec 4.3 / 6 / 14.6): finds coordinate-like numeric literals in the shipped files that must
// read the harbour from KOS.World anchors/tune, and compares them with tools/world-literals-allow.json.
//   node tools/world-literals.js            print every hit grouped by file
//   node tools/world-literals.js --seed     rewrite the allowlist from the current hits (keeps group/reason/note of existing entries)
// What counts as a hit (comments are blanked first):
//   P1  an object pair  x: N, y: N  or  y: N, x: N   (any size, but not (0, 0): the spec's "x:/y: pairs outside local frames")
//   P2  an array pair/triple  [N, N]  or  [N, N, N]   with a 3+ digit component (a world metre value)
//   P3  the channel line constant 610 (the chanX copies: 610 - 0.36 * y)
//   P4  box literals  x0: N / y0: N / x1: N / y1: N
//   P5  a single x:/y: of 3+ digits, or a default after a ternary  (x: cond ? a : -80)
// The allowlist is keyed by file + rule + matched snippet with a count, so line numbers may drift. A stale entry (count above the
// real number of hits) also fails: each later mode commit must SHRINK the list for its files, to zero or to entries that carry a
// `reason` (a justified non-coordinate: local frame, canvas drawing, colour). Whole files that only hold canvas/colour numbers are
// listed under `exemptFiles` with a reason; they are not scanned.
const fs = require('fs');
const path = require('path');
const ROOT = path.resolve(__dirname, '..');
const ALLOW = path.join(__dirname, 'world-literals-allow.json');

// the data/engine files that legitimately hold coordinates
const SKIP = new Set(['js/core/world.js', 'js/core/world-true.js', 'js/core/geo.js', 'js/core/i18n.js', 'js/version.js']);
function files(exempt) {
  const out = [];
  for (const d of ['js/modes', 'js/ui', 'js/render', 'js/net', 'js/core']) {
    for (const f of fs.readdirSync(path.join(ROOT, d)).sort()) { const p = d + '/' + f; if (f.endsWith('.js') && !SKIP.has(p) && !(exempt && exempt[p])) out.push(p); }
  }
  for (const p of ['js/main.js', 'js/modes-ready.js']) if (!(exempt && exempt[p])) out.push(p);
  return out;
}
// (0, 0) is the local origin of a frame, not a world position
const notOrigin = (m) => !/^\w+\s*:\s*-?0(?:\.0+)?\s*,\s*\w+\s*:\s*-?0(?:\.0+)?$/.test(m);
const RES = [
  ['P1', /\bx\s*:\s*-?\d+(?:\.\d+)?\s*,\s*y\s*:\s*-?\d+(?:\.\d+)?/g, notOrigin],
  ['P1', /\by\s*:\s*-?\d+(?:\.\d+)?\s*,\s*x\s*:\s*-?\d+(?:\.\d+)?/g, notOrigin],
  ['P2', /\[\s*-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?(?:\s*,\s*-?\d+(?:\.\d+)?)?\s*\]/g, (m) => /\d{3}/.test(m.replace(/\.\d+/g, ''))],
  ['P3', /\b610\b/g],
  ['P4', /\b[xy][01]\s*:\s*-?\d+(?:\.\d+)?/g],
  ['P5', /\b[xy]\s*:\s*-?\d{3,}(?:\.\d+)?\b/g],
  ['P5', /\b[xy]\s*:[^,;{}]*\?[^,;{}]*:\s*-?\d{2,}(?:\.\d+)?\s*(?=[,}])/g],
];
// blank out // and /* */ comments so prose numbers do not count
function strip(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).split('\n').map((l) => {
    let q = null;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (q) { if (c === '\\') i++; else if (c === q) q = null; }
      else if (c === '"' || c === "'" || c === '`') q = c;
      else if (c === '/' && l[i + 1] === '/') return l.slice(0, i);
    }
    return l;
  }).join('\n');
}
function scan(exempt) {
  let hits = [];
  for (const f of files(exempt)) hits = hits.concat(scanText(f, fs.readFileSync(path.join(ROOT, f), 'utf8')));
  return hits;
}
function scanText(f, text) {
  const hits = []; // {file, line, rule, snippet}
  {
    const lines = strip(text).split('\n');
    lines.forEach((ln, i) => {
      const ms = [];
      for (const [rule, re, pred] of RES) {
        re.lastIndex = 0; let m;
        while ((m = re.exec(ln))) { if (!pred || pred(m[0])) ms.push({ rule, a: m.index, b: m.index + m[0].length, text: m[0] }); if (m[0].length === 0) re.lastIndex++; }
      }
      // a match wholly inside a longer match (for example the y: of an x/y pair) is one hit, not two
      for (const m of ms) {
        if (ms.some((o) => o !== m && o.a <= m.a && o.b >= m.b && (o.b - o.a > m.b - m.a || (o.b - o.a === m.b - m.a && o.rule < m.rule)))) continue;
        hits.push({ file: f, line: i + 1, rule: m.rule, snippet: m.text.replace(/\s+/g, ' ') });
      }
    });
  }
  return hits;
}
const key = (e) => e.file + '\u0000' + e.rule + '\u0000' + e.snippet;
function tally(hits) {
  const t = new Map();
  for (const h of hits) { const e = t.get(key(h)) || { file: h.file, rule: h.rule, snippet: h.snippet, count: 0, lines: [] }; e.count++; e.lines.push(h.line); t.set(key(h), e); }
  return [...t.values()];
}
function loadAllow() { return JSON.parse(fs.readFileSync(ALLOW, 'utf8')); }
// over: hits not in the allowlist (or above their count); stale: allowlist entries above the real count
function check(hits, allow) {
  const real = tally(hits), over = [], stale = [];
  const am = new Map(allow.entries.map((e) => [key(e), e]));
  const rm = new Map(real.map((e) => [key(e), e]));
  for (const r of real) { const a = am.get(key(r)); if (!a || a.count < r.count) over.push({ file: r.file, snippet: r.snippet, rule: r.rule, lines: r.lines, allowed: a ? a.count : 0, found: r.count }); }
  for (const a of allow.entries) { const r = rm.get(key(a)); if (!r || r.count < a.count) stale.push({ file: a.file, snippet: a.snippet, allowed: a.count, found: r ? r.count : 0 }); }
  return { over, stale, total: hits.length, allowedTotal: allow.entries.reduce((s, e) => s + e.count, 0) };
}
module.exports = { scan, scanText, tally, check, loadAllow, files, ALLOW };

if (require.main === module) {
  const allow = fs.existsSync(ALLOW) ? loadAllow() : { exemptFiles: {}, entries: [] };
  const hits = scan(allow.exemptFiles);
  if (process.argv.includes('--seed')) {
    const om = new Map(allow.entries.map((e) => [key(e), e]));
    const entries = tally(hits).map((e) => { const o = om.get(key(e)) || {}; const r = { file: e.file, rule: e.rule, snippet: e.snippet, count: e.count }; for (const k of ['group', 'reason', 'note']) if (o[k]) r[k] = o[k]; return r; });
    const out = { _comment: 'Allowlist of the no-literals lint (tools/world-literals.js). Seeded with every hit of true-scale step 1. An entry without a reason is a world literal that still has to become a KOS.World anchor/tune read; an entry with a reason is a justified non-coordinate. Each mode commit removes the entries of its files; the lint fails on new hits AND on stale entries. exemptFiles are not scanned (canvas drawings, colours, audio).', exemptFiles: allow.exemptFiles, entries };
    fs.writeFileSync(ALLOW, JSON.stringify(out, null, 1) + '\n');
    console.log('seeded ' + entries.length + ' entries, ' + hits.length + ' hits');
  } else {
    const byFile = {}; for (const h of hits) (byFile[h.file] = byFile[h.file] || []).push(h);
    for (const f of Object.keys(byFile)) { console.log(f + ' (' + byFile[f].length + ')'); for (const h of byFile[f]) console.log('  ' + h.line + ' ' + h.rule + ' ' + h.snippet); }
    console.log(hits.length + ' hits');
  }
}
