// pwa: regenerates the precache list + version inside sw.js (between the PRECACHE markers).
// Usage: node tools/gen-precache.js          rewrite sw.js
//        node tools/gen-precache.js --check  exit 1 if sw.js is stale (list or version)
//        node tools/gen-precache.js --list   print the list
// view3d/ (the lazy 3D bundle) is deliberately NOT scanned or precached: it gets its own hash V3 (written into the generated block of sw.js
// as `const V3`, it names the cache kos-view3d-<V3>) and a file list view3d/manifest.json that the service worker uses to warm that cache
// after the first 3D open. A 3D-only change changes V3 and the sw.js bytes (the browser installs the new worker) but NOT VERSION.
// Every run also reports the precache size (what a first visit downloads for offline play).
// Scans the repo for the shipped game: index.html, manifest.webmanifest, css/, js/, assets/.
// Excludes tools/, node_modules/, .worktrees/, .git/, .github/, docs (.md/.txt) and dotfiles.
// The version is a hash of every precached file (plus sw.js's own logic), so any shipped change
// gives a new cache name -> the service worker updates and the "new version" toast appears.
// Run it after changing any game file (the Pages workflow also runs it before deploying).
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const ROOT = path.resolve(__dirname, '..');
const SW = path.join(ROOT, 'sw.js');
const TOP_FILES = ['index.html', 'manifest.webmanifest'];
const DIRS = ['css', 'js', 'assets'];
const SKIP_DIRS = new Set(['tools', 'node_modules', '.worktrees', '.git', '.github']);
const SKIP_EXT = new Set(['.md', '.txt', '.map', '.psd', '.xcf', '.log']);
// runtime-cached, not in the install precache (sw.js caches each on first use), so the first visit and every update stay smaller:
//   - the true-variant hub images (~0.6 MB, only the test site's default map uses them)
//   - the Halloween backgrounds (~0.75 MB, a week a year)
//   - hub-map-1x.jpg (~0.25 MB, the fallback for browsers without WebP; both WebP sizes stay, the browser picks one by screen density)
//   - og-image.jpg (link previews only, fetched by other sites, never by the game)
const RUNTIME_ONLY = /^assets\/(hub\/hub-map-true|hub\/hub-map-1x\.jpg$|bg\/[a-z-]+-halloween\.jpg$|og-image\.jpg$)/;
const TEXT_EXT = new Set(['.html', '.css', '.js', '.json', '.svg', '.webmanifest']);
const RE = /\/\/ <precache>[\s\S]*?\/\/ <\/precache>/;
const lf = s => s.split('\r\n').join('\n');

function walk(rel, out) {
  const abs = path.join(ROOT, rel);
  for (const ent of fs.readdirSync(abs, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) {
    if (ent.name.startsWith('.')) continue;
    const r = rel + '/' + ent.name;
    if (ent.isDirectory()) { if (!SKIP_DIRS.has(ent.name)) walk(r, out); }
    else if (ent.isFile() && !SKIP_EXT.has(path.extname(ent.name).toLowerCase()) && !RUNTIME_ONLY.test(r)) out.push(r);
  }
  return out;
}

// text files hash with LF line endings so a Windows checkout (autocrlf) and CI agree on the version
function bytes(f) {
  const buf = fs.readFileSync(path.join(ROOT, f));
  return TEXT_EXT.has(path.extname(f).toLowerCase()) ? lf(buf.toString('utf8')) : buf;
}

// every file under view3d/ except the manifest (which lists the others and carries the hash, so it cannot be part of it)
const V3_DIR = 'view3d';
const V3_MANIFEST = V3_DIR + '/manifest.json';
const V3_TEXT = new Set([...TEXT_EXT, '.md', '.txt']);
function v3files() {
  if (!fs.existsSync(path.join(ROOT, V3_DIR))) return [];
  const out = [];
  (function w(rel) {
    for (const ent of fs.readdirSync(path.join(ROOT, rel), { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : 1)) {
      if (ent.name.startsWith('.')) continue;
      const r = rel + '/' + ent.name;
      if (ent.isDirectory()) w(r); else if (ent.isFile() && r !== V3_MANIFEST) out.push(r);
    }
  })(V3_DIR);
  return out;
}
function v3bytes(f) {
  const buf = fs.readFileSync(path.join(ROOT, f));
  return V3_TEXT.has(path.extname(f).toLowerCase()) ? lf(buf.toString('utf8')) : buf;
}
function v3info() {
  const files = v3files();
  const h = crypto.createHash('sha256');
  for (const f of files) { h.update(f + '\0'); h.update(v3bytes(f)); }
  const bytes = files.reduce((n, f) => n + fs.statSync(path.join(ROOT, f)).size, 0);
  return { files, v3: files.length ? h.digest('hex').slice(0, 12) : 'none', bytes };
}
const manifestText = (v3, files) => JSON.stringify({ v3, files: files.map(f => f.slice(V3_DIR.length + 1)) }, null, 1) + '\n';

function collect() {
  const files = TOP_FILES.filter(f => fs.existsSync(path.join(ROOT, f)));
  for (const d of DIRS) if (fs.existsSync(path.join(ROOT, d))) walk(d, files);
  const h = crypto.createHash('sha256');
  for (const f of files) { h.update(f + '\0'); h.update(bytes(f)); }
  // the worker's own logic counts too (minus the generated block, which holds the version itself)
  if (fs.existsSync(SW)) h.update(lf(fs.readFileSync(SW, 'utf8')).replace(RE, ''));
  const bytesTotal = files.reduce((n, f) => n + fs.statSync(path.join(ROOT, f)).size, 0);
  const v = v3info();
  return { files, version: h.digest('hex').slice(0, 12), bytes: bytesTotal, v3: v.v3, v3files: v.files, v3bytes: v.bytes };
}

function block({ files, version, v3 }) {
  return '// <precache> generated by tools/gen-precache.js - do not edit by hand\n' +
    "const VERSION = '" + version + "';\n" +
    "const V3 = '" + v3 + "';\n" +
    'const PRECACHE = [\n' + files.map(f => "  '" + f + "',").join('\n') + '\n];\n' +
    '// </precache>';
}

const mb = b => (b / 1048576).toFixed(2) + ' MB';

function main() {
  const arg = process.argv[2] || '';
  const data = collect();
  if (arg === '--list') { console.log(data.files.join('\n')); return; }
  const src = fs.readFileSync(SW, 'utf8');
  if (!RE.test(src)) { console.error('sw.js has no // <precache> ... // </precache> block'); process.exit(2); }
  const next = src.replace(RE, () => block(data));
  const mf = path.join(ROOT, V3_MANIFEST), mtext = data.v3files.length ? manifestText(data.v3, data.v3files) : null;
  const mstale = mtext !== null && (!fs.existsSync(mf) || lf(fs.readFileSync(mf, 'utf8')) !== mtext);
  const v3msg = 'view3d ' + data.v3files.length + ' files, ' + mb(data.v3bytes) + ', V3 ' + data.v3 + ', lazy (not precached)';
  if (arg === '--check') {
    if (lf(next) !== lf(src) || mstale) { console.error('sw.js precache / V3 / view3d manifest is STALE - run: node tools/gen-precache.js'); process.exit(1); }
    console.log('sw.js precache up to date (' + data.files.length + ' files, ' + mb(data.bytes) + ', version ' + data.version + '; ' + v3msg + ')');
    return;
  }
  if (mstale) fs.writeFileSync(mf, mtext);
  if (next !== src) fs.writeFileSync(SW, next);
  console.log((next !== src ? 'updated' : 'unchanged') + ' sw.js: ' + data.files.length + ' files, ' + mb(data.bytes) + ', version ' + data.version + '; ' + v3msg);
}
if (require.main === module) main();
module.exports = { collect, RE, V3_MANIFEST };
