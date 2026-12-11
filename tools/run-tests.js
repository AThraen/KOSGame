// KØS SEJL — runs the test suites one after another and prints a summary. Never opens a window.
//
//   node tools/run-tests.js              core + world + precache (fast, Node-only)
//   node tools/run-tests.js all          all suites (i18n, mobile + smoke use headless Chrome)
//   node tools/run-tests.js <name> ...   only the named suites: core, sea, racecourse, view3d, view3dmodes, view3dphone, view3dbake, world, worldsea, worldbake, precache, i18n, back, xmas, mobile, liveserver, livestate, livefoul, liveclient, liverace, livereconnect, smoke
//
// Exit code: 0 all good, 1 a suite failed, 2 unknown suite name.
// A suite whose script file does not exist is reported as SKIP (not a failure).
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

const SUITES = {
  core: { script: 'tools/test-core.js', args: [] },
  sea: { script: 'tools/test-sea.js', args: [] },
  world: { script: 'tools/test-world.js', args: [] },
  worldbake: { script: 'tools/bake-world.js', args: ['--check'] },
  view3dbake: { script: 'tools/bake-view3d.js', args: ['--check'] },
  precache: { script: 'tools/gen-precache.js', args: ['--check'] },
  i18n: { script: 'tools/check-i18n.js', args: [] },
  hubimg: { script: 'tools/render-hub.js', args: ['--check'] },
  xmas: { script: 'tools/test-xmas.js', args: [] },
  hublite: { script: 'tools/test-hub-lite.js', args: [] },
  back: { script: 'tools/test-back.js', args: [] },
  view3d: { script: 'tools/test-view3d.js', args: [] },
  view3dmodes: { script: 'tools/test-view3d-modes.js', args: [] },
  view3dphone: { script: 'tools/test-view3d-phone.js', args: [] },
  worldsea: { script: 'tools/test-world-sea.js', args: [] },
  perftier: { script: 'tools/test-perf-tier.js', args: [] },
  mobile: { script: 'tools/test-mobile.js', args: [] },
  racecourse: { script: 'tools/test-racecourse.js', args: [] },
  liveserver: { script: 'tools/test-live-server.js', args: [] },
  livestate: { script: 'tools/test-live-state.js', args: [] },
  livefoul: { script: 'tools/test-live-foul.js', args: [] },
  liveclient: { script: 'tools/test-live-client.js', args: [] },
  liverace: { script: 'tools/test-live-race.js', args: [] },
  livereconnect: { script: 'tools/test-live-reconnect.js', args: [] },
  smoke: { script: 'tools/smoke.js', args: ['--no-shots'] },
};
const NAMES = Object.keys(SUITES);
const DEFAULT = ['core', 'world', 'precache'];

const argv = process.argv.slice(2);
let selected;
if (argv.length === 0) selected = DEFAULT;
else if (argv.length === 1 && argv[0] === 'all') selected = NAMES;
else selected = argv;

const unknown = selected.filter(n => !SUITES[n]);
if (unknown.length) {
  console.error('Unknown suite' + (unknown.length > 1 ? 's' : '') + ': ' + unknown.join(', '));
  console.error('Valid suites: ' + NAMES.join(', '));
  process.exit(2);
}

const results = [];
for (const name of selected) {
  const s = SUITES[name];
  if (!fs.existsSync(path.join(ROOT, s.script))) {
    console.log('\n== ' + name + ' — SKIP (' + s.script + ' not found)');
    results.push({ name, status: 'SKIP', secs: 0 });
    continue;
  }
  console.log('\n== ' + name + ' — node ' + s.script + (s.args.length ? ' ' + s.args.join(' ') : ''));
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [s.script, ...s.args], { stdio: 'inherit', cwd: ROOT });
  const secs = (Date.now() - t0) / 1000;
  results.push({ name, status: r.status === 0 ? 'PASS' : 'FAIL', secs });
}

const wName = Math.max(5, ...results.map(r => r.name.length));
const wStatus = Math.max(4, ...results.map(r => r.status.length));
console.log('');
console.log('Summary');
console.log('  ' + 'suite'.padEnd(wName) + '  ' + 'status'.padEnd(wStatus) + '  seconds');
for (const r of results) {
  console.log('  ' + r.name.padEnd(wName) + '  ' + r.status.padEnd(wStatus) + '  ' + r.secs.toFixed(1));
}
const failed = results.filter(r => r.status === 'FAIL').length;
const skipped = results.filter(r => r.status === 'SKIP').length;
const passed = results.length - failed - skipped;
console.log('  ' + passed + ' passed, ' + failed + ' failed' + (skipped ? ', ' + skipped + ' skipped' : ''));
process.exit(failed ? 1 : 0);
