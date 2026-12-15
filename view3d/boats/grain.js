// KØS SEJL 3D - boats/grain.js: the cloth of a sail face (flat colour + a +-5 weave grain), made once per colour and copied into each sail texture.
// Shared by opti.js and kit.js (both build sail textures). The grain is a 128 px tile of per-pixel noise repeated over the 512 px face: noise over all 262 144 pixels
// cost 10 to 14 ms the first time a colour was used (the agent spawn hitch of B4b); the tile is 16 384 pixels (about 0.5 ms) and white noise shows no repeat.
const cache = new Map(), TILE = 128;
export function clothGrain(cloth) {
  let c = cache.get(cloth);
  if (c) return c;
  const t = document.createElement('canvas'); t.width = TILE; t.height = TILE;
  const tg = t.getContext('2d');
  tg.fillStyle = cloth;
  const hex = /^#([0-9a-f]{6})$/i.exec(String(tg.fillStyle)), rgb = hex ? parseInt(hex[1], 16) : 0xf7f7f2;   // the canvas normalises any CSS colour to #rrggbb
  const img = tg.createImageData(TILE, TILE), d = img.data, R = rgb >> 16 & 255, G = rgb >> 8 & 255, B = rgb & 255;   // built directly: no pixel read-back from the canvas
  for (let i = 0; i < d.length; i += 4) { const n = (Math.random() - 0.5) * 10; d[i] = R + n; d[i + 1] = G + n; d[i + 2] = B + n; d[i + 3] = 255; }
  tg.putImageData(img, 0, 0);
  c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = g.createPattern(t, 'repeat'); g.fillRect(0, 0, 512, 512);
  cache.set(cloth, c);
  return c;
}
