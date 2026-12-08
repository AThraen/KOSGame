// KØS SEJL 3D - layers/marks.js: the `marks` layer (modes spec 3.2 / 7.2): marks a mode lays itself (sail time trial, school; later nav and rib marks).
//   element { x, y, kind, label?, light?, scale?, heading?, r?, taken?, drop? }   live objects of the mode (S.marks); game metres, heading radians
//   kinds: orange yellow pin committee finish (the race look, built by the very same code as a race: marks3d.js), port (red can) stbd (green cone) safe (red/white sphere)
//   cardN cardE cardS cardW (black/yellow bands, topmark of two cones) special (yellow, X topmark) isolated (black with red band, two spheres) swim (small yellow float)
//   drop: metres above its place (a mark dropped from a RIB's stern falls to 0), default 0.
//   scale: 1.6 is full size (the school pops a new mark in from 0 to 1.6); taken: hidden. label: a round white sprite on top (like a race mark). light: 'Fl W 3s' style text,
//   a lamp that blinks per lights.js parseLight while feed.night() is above 0.3 (by day the lamp is just a dim cap).
//   layer opts: { labels: false } draws no label sprite (nav: its labels are 2D text, a chip through View3D.text); { colors: { port: '#e8323c', ... } } overrides the hue of a kind (nav hands over its MARKCOL).
//   lightColor: a number or '#rrggbb' (read every frame, so a getter works): the colour the lamp lights up in (default warm white); nav's sector light shows the sector the boat is in.
// One group per element, keyed by element identity (host.syncList): added and removed at runtime as the mode drops marks. Committee boats lie as heading says.
import * as THREE from '../vendor/three.module.min.js';
import { std, labelTexture, flagMesh, buoyBody, committeeBoat, pinBuoy } from '../marks3d.js';
import { parseLight, lightLevel, reducedMotion } from '../lights.js';
import { syncList } from './host.js';
import { removeFrom } from './common.js';

const LIT = new THREE.Color(0xfff2c6), LAMP = new THREE.Color(); // LAMP: scratch, the lamp colour of the element in hand
const BASE = 1.25;      // the race mark size (marks3d.js: buoy(m, 1.25)); scale 1.6 maps to it
const FULL = 1.6;
const COL = { orange: 0xff6a13, yellow: 0xffd21f, finish: 0xffd21f, port: 0xd8222c, stbd: 0x1fa64a, safe: 0xe8281e, special: 0xffd21f, swim: 0xffc21a, isolated: 0x15171a, cardinal: 0x15171a, cardY: 0xffd21f };
export const KINDS = ['orange', 'yellow', 'pin', 'committee', 'finish', 'port', 'stbd', 'safe', 'cardN', 'cardE', 'cardS', 'cardW', 'special', 'isolated', 'swim'];

export function create(_THREE, ctx) {
  const group = new THREE.Group();
  group.name = 'layer:marks';
  ctx.scene.add(group);
  const state = { wm: new WeakMap(), live: [], gen: 0 };
  const textures = new Map();
  const tex = text => { let t = textures.get(text); if (!t) { t = labelTexture(text); textures.set(text, t); } return t; };
  let opts = null; // the layer's opts of the update in progress (make() runs inside syncList)
  const hue = k => { const c = opts && opts.colors && opts.colors[k]; return c != null ? new THREE.Color(c).getHex() : COL[k]; };
  const mats = new Set(), geos = new Set(); // shared by every mark of this layer: freed once, in dispose()
  const own = (o, set) => { set.add(o); return o; };
  const cone = (r, h, col, up) => { const m = new THREE.Mesh(own(new THREE.ConeGeometry(r, h, 14), geos), own(std(col), mats)); if (!up) m.rotation.x = Math.PI; return m; };
  const sphere = (r, col) => new THREE.Mesh(own(new THREE.SphereGeometry(r, 14, 10), geos), own(std(col), mats));
  const band = (r, h, col, y) => { const m = new THREE.Mesh(own(new THREE.CylinderGeometry(r, r, h, 16), geos), own(std(col), mats)); m.position.y = y; return m; };

  // a navigation-mark body of the given kind (lateral, safe water, cardinal, special, isolated); the topmark sits above the drum
  function navBuoy(kind, k) {
    const g = new THREE.Group();
    const drum = (col, shape) => {
      const geo = shape === 'can' ? new THREE.CylinderGeometry(0.6 * k, 0.6 * k, 1.5 * k, 20) : shape === 'cone' ? new THREE.CylinderGeometry(0.15 * k, 0.78 * k, 1.5 * k, 20) : new THREE.CylinderGeometry(0.55 * k, 0.7 * k, 1.5 * k, 20);
      const m = new THREE.Mesh(own(geo, geos), own(std(col, { emissive: col, emissiveIntensity: 0.1 }), mats)); m.position.y = 0.45 * k; g.add(m); return m;
    };
    if (kind === 'port') drum(hue('port'), 'can');
    else if (kind === 'stbd') drum(hue('stbd'), 'cone');
    else if (kind === 'safe') { // safe water: a white sphere with a red band round its middle and a red ball on top
      const m = sphere(0.85 * k, 0xf4f4f0); m.position.y = 0.5 * k; g.add(m);
      g.add(band(0.84 * k, 0.32 * k, hue('safe'), 0.5 * k));
      const t = sphere(0.22 * k, hue('safe')); t.position.y = 1.7 * k; g.add(t);
    }
    else if (kind === 'special') { drum(hue('special')); const x = new THREE.Group(); const a = new THREE.Mesh(own(new THREE.BoxGeometry(0.1 * k, 0.9 * k, 0.1 * k), geos), own(std(hue('special')), mats)); a.rotation.z = Math.PI / 4; const b = a.clone(); b.rotation.z = -Math.PI / 4; x.add(a, b); x.position.y = 1.9 * k; g.add(x); }
    else if (kind === 'isolated') { drum(hue('isolated')); g.add(band(0.66 * k, 0.3 * k, 0xd8222c, 0.5 * k)); const a = sphere(0.22 * k, hue('isolated')), b = sphere(0.22 * k, hue('isolated')); a.position.y = 1.75 * k; b.position.y = 2.25 * k; g.add(a, b); }
    else if (kind === 'swim') { const m = sphere(0.42 * k, hue('swim')); m.position.y = 0.2 * k; g.add(m); }
    else { // cardinal: black drum with yellow band(s) by quadrant, topmark of two cones
      const blk = hue('cardinal'), y = hue('cardY');
      drum(blk);
      if (kind === 'cardN') g.add(band(0.66 * k, 0.55 * k, y, 0.7 * k));
      else if (kind === 'cardS') g.add(band(0.66 * k, 0.55 * k, y, 0.2 * k));
      else if (kind === 'cardE') { g.add(band(0.66 * k, 0.3 * k, y, 0.45 * k)); const b2 = band(0.66 * k, 0.3 * k, y, 0.45 * k); b2.position.y = 0.95 * k; g.add(b2); }
      else { g.add(band(0.66 * k, 0.45 * k, y, 0.2 * k)); g.add(band(0.66 * k, 0.45 * k, y, 0.8 * k)); }
      const up = (yy, upwards) => { const c = cone(0.28 * k, 0.4 * k, blk, upwards); c.position.y = yy; g.add(c); };
      if (kind === 'cardN') { up(1.9 * k, true); up(2.3 * k, true); } else if (kind === 'cardS') { up(1.9 * k, false); up(2.3 * k, false); }
      else if (kind === 'cardE') { up(1.9 * k, true); up(2.3 * k, false); } else { up(1.9 * k, false); up(2.3 * k, true); }
    }
    return g;
  }

  function make(el) {
    const kind = el.kind || 'orange';
    let obj;
    if (kind === 'committee') obj = committeeBoat(false);
    else if (kind === 'pin') obj = pinBuoy(false);
    else if (kind === 'orange' || kind === 'yellow' || kind === 'finish') obj = buoyBody(COL[kind], BASE);
    else obj = navBuoy(kind, BASE);
    obj.traverse(o => { if (o.isMesh) o.castShadow = true; });
    const o = { el, kind, obj, flags: obj.userData.flags || [], label: null, sprite: null, lamp: null, glow: null, ch: null, phase: (state.live.length * 2.399) % 6.28, scale: -1 };
    if (el.label && kind !== 'committee' && kind !== 'pin' && !(opts && opts.labels === false)) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex(String(el.label)), depthWrite: false, fog: false }));
      sp.scale.set(1.2, 1.2, 1); sp.position.y = 2.9; obj.add(sp); o.sprite = sp; o.label = el.label;
    }
    if (el.light) {
      o.ch = parseLight(el.light);
      const lamp = sphere(0.18, 0xfff2c6); lamp.material = own(new THREE.MeshBasicMaterial({ color: 0x4a4636 }), mats); lamp.position.y = 2.6; obj.add(lamp); o.lamp = lamp;
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ color: 0xfff2c6, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
      glow.scale.set(2.2, 2.2, 1); glow.position.y = 2.6; obj.add(glow); o.glow = glow; mats.add(glow.material);
    }
    group.add(obj);
    return o;
  }
  const drop = o => { // what only this mark owned (the race builders make their own geometry and materials) is freed now
    removeFrom(o.obj);
    o.obj.traverse(m => { if (m.geometry && !m.isSprite && !geos.has(m.geometry)) m.geometry.dispose(); if (m.material) for (const x of (Array.isArray(m.material) ? m.material : [m.material])) if (!mats.has(x)) x.dispose(); });
  };

  return {
    group,
    update(layer, t, dt, waves, feed) {
      const list = layer.list || [];
      opts = layer.opts || null;
      for (const o of state.live) if ((o.el.kind || 'orange') !== o.kind || (o.label !== (o.el.label && o.kind !== 'committee' && o.kind !== 'pin' && !(opts && opts.labels === false) ? o.el.label : null))) { drop(o); state.wm.delete(o.el); o.gen = -1; }
      syncList(list, state, make, drop);
      const wd = feed && feed.wind ? (feed.wind.dir != null ? feed.wind.dir : feed.wind.base.dir) : 0;
      const night = feed && typeof feed.night === 'function' ? feed.night() : 0, red = night > 0.3 && reducedMotion();
      for (const o of state.live) {
        const el = o.el, ob = o.obj;
        const sc = el.scale != null ? el.scale / FULL : 1;
        ob.visible = !el.taken && sc > 0.001;
        if (!ob.visible) continue;
        if (o.scale !== sc) { ob.scale.setScalar(sc); o.scale = sc; }
        const y = waves.height(el.x, el.y, t);
        if (o.kind === 'committee') {
          ob.position.set(el.x, y - 0.2, el.y); ob.rotation.set(Math.cos(t * 0.7 + o.phase) * 0.03, -(el.heading || 0), Math.sin(t * 0.9 + o.phase) * 0.03, 'YXZ');
        } else {
          ob.position.set(el.x, y - 0.35 * sc + (el.drop || 0), el.y); ob.rotation.set(Math.cos(t * 1.1 + o.phase) * 0.07, 0, Math.sin(t * 1.3 + o.phase) * 0.07);
        }
        for (const f of o.flags) f.rotation.y = -Math.PI / 2 - wd - ob.rotation.y + Math.sin(t * 6 + o.phase) * 0.12; // streams downwind
        if (o.lamp) {
          const lv = night > 0.3 ? lightLevel(o.ch, t + o.phase, red) : 0; // 0..1: hard on/off, or the reduced-motion fade / the held 50 percent of a quick light (lights.js)
          if (el.lightColor != null) { LAMP.set(el.lightColor); o.glow.material.color.copy(LAMP); } else LAMP.copy(LIT);
          o.lamp.material.color.setHex(0x4a4636).lerp(LAMP, lv);
          o.glow.material.opacity = 0.9 * lv;
        }
      }
    },
    /** The marks drawn now: [{ el, kind, obj }] (tests read this). */
    get count() { return state.live.length; },
    get live() { return state.live; },
    dispose() {
      for (const o of state.live) drop(o);
      state.live.length = 0; removeFrom(group);
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      for (const t of textures.values()) t.dispose();
      textures.clear();
    },
  };
}
