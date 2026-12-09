// Round 3 contact sheets (developer aid): composes the committed shots into docs/superpowers/specs/view3d-shots/r3-final-*.jpg, headless Chrome, no network.
//   r3-final-boats.jpg   every boat class from behind, from the side and (S1) from ahead and above, where the hiking lean can be judged
//   r3-final-fleet.jpg   the fleet start (LOD) next to the 2D view in strong wind
//   r3-final-seas.jpg    calm harbour, bay and Sound waves in strong wind (3D), and the 2D water in strong wind (harbour, Sound, storm)
// The inputs are the r3-*.jpg/png shots written by view3d-boat-shots.js, view3d-sea-shots.js and view3d-sailor-shots.js.
// usage: node tools/view3d-contact-sheet.js
const path = require('path');
const fs = require('fs');
const ROOT = path.resolve(__dirname, '..');
const DIR = path.join(ROOT, 'docs', 'superpowers', 'specs', 'view3d-shots');

const classes = ['opti', 'tera', 'feva', 'zest', 'ilca', '29er', 'hboat', 'j70', 'rib'];
const SHEETS = [
  { name: 'boats', cols: 6, tile: 320, items: [].concat(...classes.map(c => [[c + ' from behind', 'r3-' + c + '-behind.jpg'], [c + ' from the side', 'r3-' + c + '-side.jpg']].concat(c === 'rib' ? [] : [[c + ' hiking, from ahead and above', 's1-' + c + '-quarter.jpg']]))) },
  { name: 'fleet', cols: 2, tile: 640, items: [['fleet start (3D, LOD)', 'r3-fleet-lod.jpg'], ['2D view, strong wind (Sound, 22 kn)', 'r3-seas-2d-storm.png']] },
  { name: 'seas', cols: 3, tile: 520, items: [
    ['calm harbour (8 kn)', 'r3-seas-harbour.jpg'], ['bay (12 kn)', 'r3-seas-bay.jpg'], ['Sound (14 kn)', 'r3-seas-sound.jpg'],
    ['Sound storm (22 kn)', 'r3-seas-storm.jpg'], ['cross swell', 'r3-seas-swell-cross.jpg'], ['2D water, Sound storm', 'r3-seas-2d-storm.png'],
    ['chase: Sound (14 kn)', 'r3-seas-chase-sound.jpg'], ['chase: storm (22 kn)', 'r3-seas-chase-storm.jpg'], ['chase: cross swell', 'r3-seas-chase-swell-cross.jpg'],
  ] },
];

(async () => {
  const { chromium } = require(path.join(ROOT, 'node_modules', 'playwright'));
  const browser = await chromium.launch({ headless: true, channel: 'chrome' });
  for (const s of SHEETS) {
    const rows = Math.ceil(s.items.length / s.cols), th = Math.round(s.tile * 9 / 16), cellH = th + 22;
    const W = s.cols * s.tile, H = rows * cellH;
    const html = '<body style="margin:0;background:#111;font:13px sans-serif;color:#eee"><div style="display:grid;grid-template-columns:repeat(' + s.cols + ',' + s.tile + 'px)">' +
      s.items.map(([label, f]) => {
        if (!fs.existsSync(path.join(DIR, f))) throw new Error('missing shot ' + f);
        return '<div style="height:' + cellH + 'px"><img src="file:///' + path.join(DIR, f).replace(/\\/g, '/') + '" style="width:' + s.tile + 'px;height:' + th + 'px;object-fit:cover;display:block"><div style="padding:2px 6px">' + label + '</div></div>';
      }).join('') + '</div></body>';
    const page = await browser.newPage({ viewport: { width: W, height: H } });
    const tmp = path.join(DIR, '_sheet.html');
    fs.writeFileSync(tmp, html);
    await page.goto('file:///' + tmp.replace(/\\/g, '/'));
    await page.waitForFunction(() => [...document.images].every(i => i.complete));
    const out = path.join(DIR, 'r3-final-' + s.name + '.jpg');
    await page.screenshot({ path: out, type: 'jpeg', quality: 82 });
    fs.unlinkSync(tmp);
    await page.close();
    console.log('wrote', path.relative(ROOT, out), W + 'x' + H);
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });
