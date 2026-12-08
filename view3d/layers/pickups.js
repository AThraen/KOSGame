// KØS SEJL 3D - layers/pickups.js: the `pickups` layer (modes spec 3.2): things to collect that float and bob.
//   element { x, y, kind, taken?, ph?, rot?, r?, xm?, pop?, t?, state? }   live objects of the mode (sail S.items, rib gear items); game metres
//   kinds: ring (a lifebuoy ring: white torus, four red floats), present (wrapped box with a ribbon and a bow; colour index `xm` 0 red, 1 green, 2 gold; xm 'star' = the gold
//   finale: a bigger gold present with a gold star on top), bottle, can, bag, ball, crate, duck (the trash of the clean-up). A `ring` with an `xm` is drawn as a present (sail
//   keeps kind 'ring' in the xmas theme), the halloween hunt: pumpkin (ribbed orange body, stem, a carved face glowing on both sides, an orange glow sprite) and, for the Lucia night
//   sail, candle (a glass jar, a white candle, a flame cone that flickers, a gold glow sprite; the flame is still under reduced motion), the rib gear: paddle, bailer, fender, vest, cap, sponge (and the bottle). An unknown kind is a plain float, never an error.
//   state (rib gear): 'drift' floats; 'saved' pops for 0.5 s (t = seconds since it was picked up) like pop; 'lost' sinks and fades over 1.5 s (t = seconds since it ran aground).
//   taken: hidden. pop (0..0.5 s since pick-up) scales, lifts and fades the element; opts.popping makes the element's own `t` the pop (sail's S.pops: {kind, x, y, t, rot, xm}).
// Bobs on the waves at its own x, y, turns slowly. Objects are keyed by element identity (host.syncList); everything the layer built is freed by dispose().
import * as THREE from '../vendor/three.module.min.js';
import { syncList } from './host.js';
import { makeKit, removeFrom } from './common.js';
import { glowSprite } from '../effects.js';

const XM_COL = [0xff4d5e, 0x3fcf6e, 0xffd25e], XM_RIB = [0xffd25e, 0xffffff, 0xd8322f];
const TAU = Math.PI * 2;
const reduced = () => { try { return !!globalThis.KOS.Storage.settings().reducedMotion; } catch (e) { return false; } };

export function create(_THREE, ctx) {
  const kit = makeKit(THREE), group = new THREE.Group();
  group.name = 'layer:pickups';
  ctx.scene.add(group);
  const state = { wm: new WeakMap(), live: [], gen: 0 };
  const G = {
    torus: kit.geo('torus', () => new THREE.TorusGeometry(0.95, 0.27, 10, 28)),
    ball: kit.geo('ball', () => new THREE.SphereGeometry(1, 14, 10)),
    box: kit.geo('box', () => new THREE.BoxGeometry(1, 1, 1)),
    cyl: kit.geo('cyl', () => new THREE.CylinderGeometry(1, 1, 1, 14)),
    cone: kit.geo('cone', () => new THREE.ConeGeometry(1, 1, 10)),
    half: kit.geo('half', () => new THREE.SphereGeometry(1, 14, 8, 0, TAU, 0, Math.PI / 2)),
    star: kit.geo('star', () => { const sh = new THREE.Shape(); for (let i = 0; i < 10; i++) { const a = Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? 0.22 : 0.55; const x = Math.cos(a) * r, y = Math.sin(a) * r; if (i) sh.lineTo(x, y); else sh.moveTo(x, y); } sh.closePath(); const g = new THREE.ExtrudeGeometry(sh, { depth: 0.14, bevelEnabled: false }); g.translate(0, 0, -0.07); return g; }),
  };
  const part = (parent, geo, mat, sx, sy, sz, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.scale.set(sx, sy, sz); m.position.set(x, y, z); parent.add(m); return m; };
  const glow = (c, i) => kit.std(c, 0.5, { emissive: c, emissiveIntensity: i == null ? 0.18 : i });

  // every builder fills `g` in a unit about 1 m in radius and returns the scale factor per r (the element's own radius, game metres)
  function present(g, col, rib, big) {
    const k = big ? 1.35 : 1;
    part(g, G.box, glow(col, 0.2), 1.05 * k, 0.85 * k, 1.05 * k, 0, 0.35 * k, 0);
    part(g, G.box, kit.std(rib, 0.4), 1.09 * k, 0.87 * k, 0.2 * k, 0, 0.35 * k, 0);
    part(g, G.box, kit.std(rib, 0.4), 0.2 * k, 0.87 * k, 1.09 * k, 0, 0.35 * k, 0);
    part(g, G.ball, kit.std(rib, 0.4), 0.22 * k, 0.12 * k, 0.22 * k, 0.16 * k, 0.82 * k, 0);
    part(g, G.ball, kit.std(rib, 0.4), 0.22 * k, 0.12 * k, 0.22 * k, -0.16 * k, 0.82 * k, 0);
    return g;
  }
  const glowFor = (g, col, size, y) => { const sp = glowSprite(col, size); sp.position.y = y; sp.material.opacity = 0.55; g.add(sp); (g.userData.sprites || (g.userData.sprites = [])).push(sp); return sp; };
  function build(kind, el) {
    const g = new THREE.Group();
    let s = 0.75;
    if (kind === 'ring' && el.xm == null) {
      s = 0.62;
      const white = glow(0xffffff, 0.22), red = glow(0xe8281e, 0.25);
      const t = new THREE.Mesh(G.torus, white); t.rotation.x = Math.PI / 2; t.position.y = 0.12; g.add(t);
      for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4; part(g, G.ball, red, 0.3, 0.2, 0.3, Math.cos(a) * 0.95, 0.14, Math.sin(a) * 0.95); }
    } else if (kind === 'present' || kind === 'ring') {
      s = 0.62;
      const star = el.xm === 'star', i = star ? 2 : ((el.xm | 0) % 3 + 3) % 3;
      present(g, star ? 0xffd25e : XM_COL[i], star ? 0xd8322f : XM_RIB[i], star);
      if (star) { const m = new THREE.Mesh(G.star, glow(0xffd25e, 0.7)); m.scale.setScalar(1.5); m.position.y = 1.55; g.add(m); g.userData.spin = m; }
    } else if (kind === 'bottle') {
      const glass = kit.std(0x4fbf7a, 0.2, { transparent: true, opacity: 0.8, emissive: 0x2a8a52, emissiveIntensity: 0.25 });
      const b = part(g, G.cyl, glass, 0.22, 1.0, 0.22, 0, 0.18, 0); b.rotation.z = Math.PI / 2;
      const n = part(g, G.cyl, glass, 0.09, 0.45, 0.09, 0.72, 0.18, 0); n.rotation.z = Math.PI / 2;
      part(g, G.cyl, kit.std(0xe8e8e0, 0.5), 0.11, 0.1, 0.11, 0.97, 0.18, 0).rotation.z = Math.PI / 2;
    } else if (kind === 'pumpkin') { // a ribbed pumpkin: seven ellipsoids turned about the stem, a carved face glowing on both sides
      s = 0.8;
      const skin = kit.std(0xe8731c, 0.6, { emissive: 0xff7a1a, emissiveIntensity: 0.4 });
      for (let i = 0; i < 7; i++) part(g, G.ball, skin, 0.62, 0.72, 0.42, 0, 0.72, 0).rotation.y = i * Math.PI / 7;
      part(g, G.cyl, kit.std(0x4a6b2a, 0.8), 0.09, 0.3, 0.09, 0, 1.45, 0).rotation.z = 0.25;
      const face = kit.mat('pumpkinFace', () => new THREE.MeshBasicMaterial({ color: 0xffc94a, toneMapped: false }));
      for (const sg of [-1, 1]) { // front and back: the pumpkin turns slowly, a face is always in view
        for (const ex of [-0.22, 0.22]) part(g, G.box, face, 0.17, 0.17, 0.06, ex, 0.9, sg * 0.57).rotation.z = Math.PI / 4;
        part(g, G.box, face, 0.2, 0.1, 0.06, -0.26, 0.5, sg * 0.55); part(g, G.box, face, 0.2, 0.1, 0.06, 0, 0.44, sg * 0.57); part(g, G.box, face, 0.2, 0.1, 0.06, 0.26, 0.5, sg * 0.55);
      }
      glowFor(g, 0xff9a3a, 7, 0.8);
    } else if (kind === 'candle') { // a Lucia light: a glass jar round a white candle with a living flame
      s = 0.9;
      part(g, G.cyl, kit.std(0xffe3a0, 0.25, { transparent: true, opacity: 0.45, emissive: 0xffb347, emissiveIntensity: 0.5 }), 0.42, 0.75, 0.42, 0, 0.4, 0);
      part(g, G.cyl, kit.std(0x3a2a1a, 0.7), 0.46, 0.08, 0.46, 0, 0.04, 0);
      part(g, G.cyl, kit.std(0xf6efe0, 0.6, { emissive: 0xffd9a0, emissiveIntensity: 0.25 }), 0.16, 0.55, 0.16, 0, 0.42, 0);
      g.userData.flame = part(g, G.cone, kit.mat('candleFlame', () => new THREE.MeshBasicMaterial({ color: 0xffe9a0, toneMapped: false })), 0.11, 0.34, 0.11, 0, 0.88, 0);
      glowFor(g, 0xffd27a, 6, 0.9);
    } else if (kind === 'paddle') { // a wooden paddle with an orange blade and a black grip, lying along x
      const sh = part(g, G.cyl, kit.std(0xc98a4b, 0.6), 0.06, 1.7, 0.06, -0.4, 0.1, 0); sh.rotation.z = Math.PI / 2;
      part(g, G.box, glow(0xffb547, 0.15), 0.62, 0.05, 0.34, 0.75, 0.1, 0);
      part(g, G.box, kit.std(0x1d2433, 0.6), 0.28, 0.1, 0.1, -1.28, 0.1, 0);
    } else if (kind === 'bailer') { // the cut-off bottle scoop: a blue half-shell with a white handle
      const sh = part(g, G.half, kit.std(0x49c6f2, 0.35), 0.62, 0.4, 0.5, 0, 0.18, 0); sh.rotation.x = Math.PI;
      part(g, G.box, kit.std(0xffffff, 0.5), 0.5, 0.08, 0.22, 0.72, 0.16, 0);
    } else if (kind === 'fender') { // a white fender with two blue bands, floating on its side
      const f = part(g, G.cyl, kit.std(0xffffff, 0.45), 0.34, 1.7, 0.34, 0, 0.18, 0); f.rotation.z = Math.PI / 2;
      for (const x of [-0.5, 0.5]) { const b = part(g, G.cyl, kit.std(0x1a7fd4, 0.45), 0.355, 0.12, 0.355, x, 0.18, 0); b.rotation.z = Math.PI / 2; }
    } else if (kind === 'vest') { // an orange lifejacket floating flat: the body, a dark strap, two white tabs
      part(g, G.box, glow(0xff7a1a, 0.15), 1.4, 0.16, 1.2, 0, 0.1, 0);
      part(g, G.box, kit.std(0x1d2433, 0.7), 1.42, 0.18, 0.14, 0, 0.1, 0.2);
      for (const x of [-0.45, 0.45]) part(g, G.box, kit.std(0xe8eef5, 0.6), 0.2, 0.18, 0.24, x, 0.1, -0.4);
    } else if (kind === 'cap') { // a red cap: dome and peak
      part(g, G.half, kit.std(0xe8323c, 0.55), 0.6, 0.45, 0.6, 0, 0.12, 0);
      part(g, G.ball, kit.std(0xb8222b, 0.55), 0.42, 0.06, 0.35, 0.72, 0.14, 0);
    } else if (kind === 'sponge') { // a yellow sponge with a green scouring face
      part(g, G.box, kit.std(0xffd23a, 0.9), 1.1, 0.4, 0.8, 0, 0.14, 0);
      part(g, G.box, kit.std(0x3aa35b, 0.9), 1.12, 0.12, 0.82, 0, 0.26, 0);
    } else if (kind === 'can') {
      const alu = kit.std(0xc4c9cf, 0.3, { metalness: 0.6 });
      const c = part(g, G.cyl, alu, 0.3, 0.7, 0.3, 0, 0.1, 0); c.rotation.z = 1.2;
      const r = part(g, G.cyl, kit.std(0xd8222c, 0.5), 0.31, 0.22, 0.31, 0, 0.1, 0); r.rotation.z = 1.2;
    } else if (kind === 'bag') {
      part(g, G.ball, kit.std(0xf2f4f6, 0.4, { transparent: true, opacity: 0.78 }), 0.8, 0.22, 0.6, 0, 0.08, 0);
      part(g, G.ball, kit.std(0xe8ecee, 0.4, { transparent: true, opacity: 0.7 }), 0.4, 0.14, 0.3, 0.45, 0.14, 0.2);
    } else if (kind === 'ball') {
      part(g, G.half, kit.std(0xe8281e, 0.45), 0.55, 0.55, 0.55, 0, 0.25, 0);
      const w = part(g, G.half, kit.std(0xf4f4f0, 0.45), 0.55, 0.55, 0.55, 0, 0.25, 0); w.rotation.x = Math.PI;
    } else if (kind === 'crate') {
      part(g, G.box, kit.std(0x8a6a3c, 0.85), 0.95, 0.5, 0.75, 0, 0.12, 0);
      for (const dz of [-0.28, 0, 0.28]) part(g, G.box, kit.std(0x6b4f2a, 0.9), 0.99, 0.08, 0.1, 0, 0.4, dz);
    } else if (kind === 'duck') {
      const y = glow(0xffd21f, 0.2);
      part(g, G.ball, y, 0.5, 0.36, 0.38, 0, 0.12, 0);
      part(g, G.ball, y, 0.22, 0.22, 0.22, 0.36, 0.42, 0);
      part(g, G.cone, kit.std(0xff8a1a, 0.5), 0.09, 0.2, 0.09, 0.6, 0.42, 0).rotation.z = -Math.PI / 2;
    } else { // unknown kind: a plain float, so a mode that is ahead of this bundle still shows something
      part(g, G.ball, glow(0xffb547, 0.2), 0.45, 0.45, 0.45, 0, 0.1, 0);
    }
    return { g, s };
  }

  function make(el, popping) {
    const kind = el.kind === 'ring' && el.xm != null ? 'present' : el.kind;
    const { g, s } = build(kind, el);
    const o = { el, kind: el.kind, xm: el.xm, g, s, mats: null, base: null, popping: !!popping };
    if (popping || el.state != null) { // a popping element fades: its own copies of the materials
      o.mats = []; o.base = [];
      g.traverse(m => { if (m.isMesh) { m.material = m.material.clone(); m.material.transparent = true; o.mats.push(m.material); o.base.push(m.material.opacity); } });
    }
    group.add(g);
    return o;
  }
  const drop = o => { removeFrom(o.g); if (o.mats) for (const m of o.mats) m.dispose(); if (o.g.userData.sprites) for (const sp of o.g.userData.sprites) sp.material.dispose(); };

  return {
    group, kit,
    update(layer, t, dt, waves) {
      const list = layer.list || [], popping = !!(layer.opts && layer.opts.popping), calm = reduced();
      for (const o of state.live) if (o.el.kind !== o.kind || o.el.xm !== o.xm) { drop(o); state.wm.delete(o.el); o.gen = -1; }
      syncList(list, state, el => make(el, popping), drop);
      for (const o of state.live) {
        const el = o.el, g = o.g, ph = el.ph || 0;
        const lost = el.state === 'lost';
        const p = el.pop != null ? el.pop : el.state === 'saved' ? el.t : lost ? el.t / 3 : popping ? el.t : null;
        const a = p == null ? 0 : Math.min(1, Math.max(0, p / 0.5));
        const hide = p == null ? !!el.taken : a >= 1;
        g.visible = !hide;
        if (hide) continue;
        const s = o.s * (el.r || 1.1) * (lost ? 1 : 1 + a * 0.9) * (1 + 0.04 * Math.sin(t * 2.4 + ph));
        g.scale.setScalar(s);
        g.position.set(el.x, waves.height(el.x, el.y, t) + 0.05 + Math.sin(t * 1.9 + ph) * 0.05 * s + (lost ? -a * 0.25 : a * 3), el.y);
        g.rotation.set(Math.sin(t * 1.3 + ph) * 0.05, (el.rot || 0) + Math.sin(t * 0.7 + ph) * 0.3, Math.cos(t * 1.1 + ph) * 0.05, 'YXZ');
        if (g.userData.spin) g.userData.spin.rotation.y = t * 1.6;
        if (g.userData.flame) g.userData.flame.scale.set(0.11, calm ? 0.34 : 0.34 * (1 + 0.14 * Math.sin(t * 7 + ph * 3) + 0.06 * Math.sin(t * 11.3 + ph)), 0.11); // a flickering flame, still under reduced motion
        if (o.mats) for (let i = 0; i < o.mats.length; i++) o.mats[i].opacity = o.base[i] * (1 - a);
      }
    },
    /** The objects drawn now: [{ el, g }] (tests read this; `g.visible` false = taken or popped away). */
    get count() { return state.live.length; },
    get live() { return state.live; },
    dispose() { for (const o of state.live) drop(o); state.live.length = 0; removeFrom(group); kit.dispose(); },
  };
}
