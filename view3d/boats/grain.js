// KØS SEJL 3D - boats/grain.js: the cloth of a sail face (flat colour + a +-5 weave grain), made once per colour and copied into each sail texture.
// Shared by opti.js and kit.js (both build sail textures; the per-pixel noise loop cost 10 to 14 ms a sail on every model build, the agent spawn hitch of B4b).
const cache = new Map();
export function clothGrain(cloth) {
  let c = cache.get(cloth);
  if (c) return c;
  c = document.createElement('canvas'); c.width = 512; c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = cloth; g.fillRect(0, 0, 512, 512);
  const img = g.getImageData(0, 0, 512, 512);
  for (let i = 0; i < img.data.length; i += 4) { const n = (Math.random() - 0.5) * 10; img.data[i] += n; img.data[i + 1] += n; img.data[i + 2] += n; }
  g.putImageData(img, 0, 0);
  cache.set(cloth, c);
  return c;
}
