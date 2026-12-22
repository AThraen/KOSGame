// KØS SEJL 3D - ocean.js
// Sky (Preetham, baked once into a cube map), a sum of gentle directional waves evaluated identically in JS (to rock the boats) and in
// the water shaders, and three water renderers picked by the quality preset (spec 13.2):
//   'reflect'  three.js Water.js (planar reflection pass, normal map) with the wave sum on top        (high 1024 px mirror, med 256 px)
//   'shader'   our own water shader, wave displacement + sky-gradient fresnel + sun glitter, no pass  (kept for tests; no preset uses it since Q1)
//   'flat'     the same shader on a coarse grid with a flat normal: animated colour only              (low)
// Game frame: x east, y south; 3D: X = x, Z = y, Y up. Cleaned up from the prototype (proto/3d/js/ocean.js, world.js).
import * as THREE from './vendor/three.module.min.js';
import { Sky } from './vendor/addons/Sky.js';
import { Water } from './vendor/addons/Water.js';
import { Waves, seaGLSL } from './waves.js';

export { Waves }; // the wave sum lives in waves.js; every import of it from here keeps working

export function sunDirection(azDeg, elDeg) {
  const A = THREE.MathUtils.degToRad(azDeg), E = THREE.MathUtils.degToRad(elDeg);
  return new THREE.Vector3(Math.sin(A) * Math.cos(E), Math.sin(E), -Math.cos(A) * Math.cos(E));
}

// ---------------------------------------------------------------- sky
/** The sky is baked once into a cube map used as the scene background: rendering the Sky box directly breaks in the water mirror pass. */
export const NIGHT_SUN_EL = -8; // the night preset (spec 7.3): the sun sits 8 degrees below the horizon
export function createSky(renderer, scene, sunDir, cubeSize, envIntensity, nightSunDir) {
  const sky = new Sky();
  sky.scale.setScalar(1000);
  const u = sky.material.uniforms;
  u.turbidity.value = 11;
  u.rayleigh.value = 0.45;
  if (u.cloudCoverage) { u.cloudCoverage.value = 0.32; u.cloudDensity.value = 0.5; }
  u.mieCoefficient.value = 0.0045;
  u.mieDirectionalG.value = 0.82;
  u.sunPosition.value.copy(sunDir);
  const bgScene = new THREE.Scene();
  bgScene.add(sky);
  const rt = new THREE.WebGLCubeRenderTarget(cubeSize, { type: THREE.HalfFloatType, generateMipmaps: false });
  const cam = new THREE.CubeCamera(1, 5000, rt);
  cam.update(renderer, bgScene);
  scene.background = rt.texture;
  // environment light from the sky without the scene in it (the prototype's PMREM, spike world.js): white sails and hulls read as white, not grey
  let envRt = null;
  const bakeEnv = sd => { // the sky's PMREM without the scene in it, for one sun direction
    const pmrem = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene(), sky2 = new Sky();
    sky2.scale.setScalar(1000);
    for (const k of ['turbidity', 'rayleigh', 'mieCoefficient', 'mieDirectionalG']) sky2.material.uniforms[k].value = u[k].value;
    sky2.material.uniforms.sunPosition.value.copy(sd);
    envScene.add(sky2);
    const seaGeo = new THREE.SphereGeometry(500, 32, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), seaMat = new THREE.MeshBasicMaterial({ color: 0x1d3a44, side: THREE.BackSide });
    envScene.add(new THREE.Mesh(seaGeo, seaMat)); // a dark-blue sea below the horizon: hull undersides are not lit by sky from below
    const rtE = pmrem.fromScene(envScene, 0.02);
    pmrem.dispose(); sky2.geometry.dispose(); sky2.material.dispose(); seaGeo.dispose(); seaMat.dispose();
    return rtE;
  };
  if (envIntensity > 0) {
    envRt = bakeEnv(sunDir);
    scene.environment = envRt.texture;
    scene.environmentIntensity = envIntensity;
  }
  // night: the same sky with the sun below the horizon, baked the first time it is asked for (a day-only session never pays for it); switching is a swap of two textures
  let nrt = null, nEnv = null, nightNow = false;
  const dayBg = rt.texture, dayEnv = envRt ? envRt.texture : null;
  function setNight(on) {
    on = !!on && !!nightSunDir;
    if (on === nightNow) return;
    nightNow = on;
    if (on && !nrt) {
      u.sunPosition.value.copy(nightSunDir);
      nrt = new THREE.WebGLCubeRenderTarget(cubeSize, { type: THREE.HalfFloatType, generateMipmaps: false });
      new THREE.CubeCamera(1, 5000, nrt).update(renderer, bgScene);
      u.sunPosition.value.copy(sunDir);
      if (envIntensity > 0) nEnv = bakeEnv(nightSunDir);
    }
    scene.background = on ? nrt.texture : dayBg;
    if (dayEnv) scene.environment = on ? nEnv.texture : dayEnv;
  }
  return { setNight, get night() { return nightNow; }, dispose() { rt.dispose(); if (envRt) envRt.dispose(); if (nrt) nrt.dispose(); if (nEnv) nEnv.dispose(); sky.geometry.dispose(); sky.material.dispose(); } };
}

// ---------------------------------------------------------------- water
/** Polar grid: dense under the camera, rings growing geometrically to the horizon. XY plane (rotate -PI/2 like PlaneGeometry). */
function polarGrid(rings, segs, r0, r1) {
  const pos = [0, 0, 0];
  const idx = [];
  const q = Math.pow(r1 / r0, 1 / (rings - 1));
  for (let i = 0; i < rings; i++) {
    const r = r0 * Math.pow(q, i);
    for (let j = 0; j < segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      pos.push(Math.cos(a) * r, Math.sin(a) * r, 0);
    }
  }
  for (let j = 0; j < segs; j++) idx.push(0, 1 + j, 1 + ((j + 1) % segs));
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < segs; j++) {
      const a = 1 + i * segs + j, b = 1 + i * segs + ((j + 1) % segs);
      const c = a + segs, d = b + segs;
      idx.push(a, c, b, b, c, d);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(pos.length).map((_, k) => (k % 3 === 2 ? 1 : 0)), 3));
  g.setIndex(idx);
  return g;
}

/** A tileable 128x128 tangent-space normal map from a few sine ripples (no image file to ship): r = x, g = y, b = up. */
function ripples() {
  const S = 128, data = new Uint8Array(S * S * 4);
  const comps = [[3, 2, 1.0, 0.4], [-2, 5, 0.7, 2.1], [6, -3, 0.5, 4.0], [5, 7, 0.35, 1.3], [-9, 4, 0.25, 5.2]]; // kx, ky (integer: tileable), amp, phase
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const u = i / S * 2 * Math.PI, v = j / S * 2 * Math.PI;
      let dx = 0, dy = 0;
      for (const [kx, ky, a, p] of comps) { const c = a * Math.cos(kx * u + ky * v + p); dx += c * kx; dy += c * ky; }
      let nx = -dx * 0.045, ny = -dy * 0.045, nz = 1;
      const l = Math.hypot(nx, ny, nz); nx /= l; ny /= l; nz /= l;
      const o = (j * S + i) * 4;
      data[o] = (nx * 0.5 + 0.5) * 255; data[o + 1] = (ny * 0.5 + 0.5) * 255; data[o + 2] = (nz * 0.5 + 0.5) * 255; data[o + 3] = 255;
    }
  }
  const t = new THREE.DataTexture(data, S, S, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

// The prototype's water normal map (three.js examples/textures/waternormals.jpg, MIT; view3d/CREDITS.md). It loads once per page; waters built
// before it arrives (or when it cannot be fetched offline) start on the procedural ripples above and are swapped over when it lands.
let jpgNormals = null, jpgTried = false, ripple = null;
const waiting = new Set();
function loadNormalsJpg() {
  if (jpgTried) return;
  jpgTried = true;
  new THREE.TextureLoader().load(new URL('./vendor/waternormals.jpg', import.meta.url).href, t => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; t.needsUpdate = true;
    jpgNormals = t;
    for (const swap of waiting) swap(t);
    waiting.clear();
  }, undefined, () => { jpgTried = false; waiting.clear(); }); // offline and not cached: stay on the ripples, try again at the next water
}
/** A closed view lets go of the shared normal maps: three.js hangs a dispose listener of every renderer that uploaded a texture on it, so
 *  without this each closed renderer stays reachable through these module-level textures. The textures themselves stay (no new download):
 *  the next view uploads them again. */
export function releaseShared() {
  try { if (jpgNormals) jpgNormals.dispose(); if (ripple) ripple.dispose(); } catch (e) { /* already gone */ }
}
/** The normal map for a new reflection water: the jpg once it has landed, the ripples until then. */
function waterNormals() {
  loadNormalsJpg();
  if (jpgNormals) return jpgNormals;
  return ripple || (ripple = ripples());
}

// R3b: the fragment stage needs the lattice values (fetch, exposure) for the normal. SEA_VARY = false: it fetches the eight texels itself (exact, no varying);
// true: it takes the vertex stage's bilinear result as a varying (cheaper per pixel, interpolated over the triangle). Measured (headless Chrome, 1920 x 1080, 40-frame medians with a readPixels sync): high 5.4-5.6 ms with the fragment fetch vs 5.2-5.3 ms with the varying, med 4.7-4.9 vs 4.6-4.8: within 5 %, so the exact eight-fetch version stays (no interpolation error at the far rings).
const SEA_VARY = false;
const SEA_VAR_DECL = SEA_VARY ? 'varying vec2 vSeaFE;\n' : '';
const WAVE_GLSL = seaGLSL(10) + SEA_VAR_DECL;
const FE_VERTEX = SEA_VARY ? 'vec2 fe = seaFE(wp.xz); vSeaFE = fe;' : 'vec2 fe = seaFE(wp.xz);';
const feFragment = p => SEA_VARY ? 'vSeaFE' : 'seaFE(' + p + ')';

function reflectWater(waves, sunDir, normals, textureSize, wantJpg, foamMode) {
  const geo = polarGrid(190, 256, 0.25, 16000);
  const water = new Water(geo, {
    textureWidth: textureSize, textureHeight: textureSize,
    waterNormals: normals, sunDirection: sunDir.clone(), sunColor: 0xfff1dc, waterColor: 0x125468, distortionScale: 5.5, fog: true,
  });
  water.rotation.x = -Math.PI / 2;
  const m = water.material;
  m.uniforms.size.value = 28;
  Object.assign(m.uniforms, waves.attach(THREE)); // waveA, waveB, seaGrid, seaU, seaO, seaS, seaA, seaB: shared with every water material of these waves
  m.uniforms.wTime = { value: 0 };
  m.uniforms.camPos = { value: new THREE.Vector3() };
  m.uniforms.boatXZ = { value: new THREE.Vector2(1e6, 1e6) }; // the boat the grid follows: near it the reflection distortion stays small
  m.vertexShader = m.vertexShader
    .replace('#include <common>', '#include <common>\n' + WAVE_GLSL)
    .replace(
      /mirrorCoord = modelMatrix \* vec4\( position, 1\.0 \);[\s\S]*?gl_Position = projectionMatrix \* mvPosition;/,
      `vec4 wp = modelMatrix * vec4( position, 1.0 );
        vec4 wp0 = wp; // the undisplaced point: the mirror is looked up there, so a reflection stays under the thing it belongs to
        float dist = length(wp.xz - camPos.xz);
        float fadeK = 1.0 - smoothstep(120.0, 700.0, dist);
        ${FE_VERTEX}
        seaFoot = 0.06 * length( position.xy ); // the polar grid's ring spacing: waves shorter than a few cells would alias into rings
        wp.y += waveHSFE(wp.xz, fadeK, fe).x;
        worldPosition = wp;
        mirrorCoord = textureMatrix * wp0;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;`
    );
  m.fragmentShader = m.fragmentShader
    .replace('#include <common>', '#include <common>\nuniform vec2 boatXZ;\n' + WAVE_GLSL)
    .replace(
      'vec4 noise = getNoise( worldPosition.xz * size );',
      // W2: the round-2 look (bee1b23): one ripple tile of the normal map, strong, so the mirror is broken up into crisp glints. The local wind sea (rk) sets how fine and how strong:
      // a sheltered harbour gets finer, weaker ripples (still glinting, a mirror only below about 2 kn), the bay is bee1b23 exactly, the Sound and a storm are stronger.
      `vec2 wxz = worldPosition.xz;
        float dist0 = length(wxz - camPos.xz);
        vec2 feF = ${feFragment('worldPosition.xz')};
        float hwL = seaO.w > 0.5 ? 0.3 : min( 0.0016 * max( 0.5, seaU.y ) * sqrt( ( seaO.x + ( feF.x - seaO.x ) * seaU.w ) / 9.81 ), 0.21 * max( 0.5, seaU.y ) * max( 0.5, seaU.y ) / 9.81 ) * seaU.z; // the local wind sea (m)
        float rk = seaO.w > 0.5 ? 1.0 : mix( 0.3, 1.0, smoothstep( 0.04, 0.3, hwL ) ) * ( 1.0 + 0.45 * smoothstep( 0.3, 1.1, hwL ) ) * mix( 0.25, 1.0, smoothstep( 0.5, 1.5, seaU.y ) );
        float fineK = seaO.w > 0.5 ? 1.0 : mix( 1.7, 1.0, smoothstep( 0.04, 0.3, hwL ) ); // finer ripples in the shelter
        float grazing = smoothstep( 0.0, 0.5, 1.0 - clamp( normalize( camPos - worldPosition.xyz ).y, 0.0, 1.0 ) ); // W2 round 2: at a grazing view the ripple cells stretch along the view direction into sky-coloured streaks: a second, finer octave is blended in there (blended, not re-tiled: no rings) so the reflection breaks into cells again
        vec4 noise = getNoise( wxz * size * fineK );
        noise = mix( noise, 0.5 * ( noise + getNoise( wxz * size * fineK * 2.3 + vec2( 0.37, 0.61 ) ) ) * 1.35, ( 0.7 + 0.3 * smoothstep( 0.5, 1.0, grazing ) ) * grazing );
        vec4 patchN = getNoise( wxz * size * 0.3 + vec2( 5.1, 2.7 ) ); // W2 round 3: broken-patch noise for foam and the far reflection (cells of a few metres)
        float patchV = ( patchN.x + 0.8 * patchN.y ) * 9.0;
        float distBoat = length( wxz - boatXZ );`
    )
    .replace(
      'vec3 surfaceNormal = normalize( noise.xzy * vec3( 1.5, 1.0, 1.5 ) );',
      `float fpx = length( fwidth( wxz ) ); // metres per pixel
        seaFoot = fpx; // components finer than the pixel footprint only alias
        vec3 hs = waveHSFE(worldPosition.xz, 1.0 - smoothstep(200.0, 2500.0, dist0), feF);
        vec2 wh = seaWhite(feF);
        float nk = mix(1.0, 0.18, smoothstep(25.0, 700.0, dist0)); // bee1b23: the ripples fade out towards the horizon
        vec2 windG = hs.yz - seaSwellG;
        vec2 tilt = ( windG * 1.6 + seaSwellG * 3.0 ) * ( seaO.w > 0.5 ? 1.0 : mix( 0.3, 1.0, smoothstep( 0.04, 0.3, hwL ) ) ); // the long swell tilts the shading a little extra: gentle undulation; a sheltered harbour keeps only a fraction of it (calm, finely glinting)
        vec3 surfaceNormal = normalize( vec3( noise.x * 2.4 * nk * rk - tilt.x, 1.0, noise.y * 2.4 * nk * rk - tilt.y ) );`
    )
    .replace(
      'vec2 distortion = surfaceNormal.xz * ( 0.001 + 1.0 / distance ) * distortionScale;',
      `float nearBoatX = mix( 0.25, 1.0, smoothstep( 5.0, 26.0, length( wxz - boatXZ ) ) ); // W2 round 2: the boat rides the displaced wave but its mirror image comes from the flat plane: sideways the distortion stays small right around it (no loose fragments beside the hull), vertically it keeps breaking the reflection into ripple bands
        float nearBoatV = 1.0 - smoothstep( 5.0, 40.0, distBoat );
        vec2 distLim = vec2( 0.045 * nearBoatX, 0.045 + 0.04 * clamp( rk - 0.8, 0.0, 0.6 ) * nearBoatV ) * clamp( rk, 0.35, 1.4 ); // bee1b23 limit scaled by the local sea (a calm harbour distorts less, never a perfect mirror); round 3: the vertical limit grows with the chop near the boat, so a sail's mirror image is cut into bands
        vec2 distortion = surfaceNormal.xz * ( 0.001 + 1.0 / distance ) * distortionScale;
        float dmag = length( distortion ); // round 3: in the 20-120 m band the ripple distortion has a floor (0.06 x the local sea) and a higher limit, so a cloud's mirror image is cut into glints instead of a clean white puddle
        float farBand = smoothstep( 1.5, 8.0, dist0 ) * ( 1.0 - smoothstep( 120.0, 300.0, dist0 ) );
        float farFloor = 0.06 * clamp( rk, 0.5, 1.4 );
        distortion *= mix( 1.0, max( dmag, farFloor ) / max( dmag, 1e-4 ), farBand );
        distLim = mix( distLim, max( distLim, vec2( farFloor ) ), farBand );
        distortion = clamp( distortion, -distLim, distLim );`
    )
    .replace(
      'vec3 reflectionSample = vec3( texture2D( mirrorSampler, mirrorCoord.xy / mirrorCoord.w + distortion ) );',
      `vec3 reflectionSample = vec3( texture2D( mirrorSampler, clamp( mirrorCoord.xy / mirrorCoord.w + distortion, vec2( 0.002 ), vec2( 0.998 ) ) ) );
        // choppy water: around the boat the planar reflection blends towards a plain sky tone (never a dark upside-down sail, never a clean mirror image); the open sea keeps its full reflection
        reflectionSample = mix( reflectionSample, vec3( 0.34, 0.5, 0.74 ), smoothstep( 0.6, 1.1, rk ) * nearBoatV * 0.85 );
        // far reflections get a high-frequency ripple mask: each cloud's mirror image is cut into glints and streaks
        reflectionSample *= 1.0 - 0.6 * farBand * ( 1.0 - smoothstep( -0.35, 0.45, 3.0 * ( noise.x + 0.8 * noise.y ) ) ) * clamp( rk, 0.4, 1.2 ) * smoothstep( 0.3, 0.75, dot( reflectionSample, vec3( 0.3, 0.59, 0.11 ) ) ); // only the bright mirror images (clouds) are cut: the blue sky reflection keeps its glints`
    )
    .replace(
      'vec3 scatter = max( 0.0, dot( surfaceNormal, eyeDirection ) ) * waterColor;',
      `vec3 scatter = max( 0.0, dot( surfaceNormal, eyeDirection ) ) * waterColor * vec3( 0.8, 1.0, 1.25 ); // W2 review: a blue-teal body, never olive
        float crest = clamp(hs.x * 4.0 + 0.3, 0.0, 1.0);
        scatter += waterColor * vec3(0.25, 0.55, 0.45) * crest * max(0.0, dot(normalize(vec3(-sunDirection.x, 0.4, -sunDirection.z)), eyeDirection) * -1.0 + 0.6);
        scatter *= 1.0 + clamp( seaSwellH * 1.2, -0.4, 0.4 ); // bee1b23 scatter; the long swell bands read as light crests and dark troughs
        // whitecaps (R3c, spec 3.5; W1: broken crest tops on the downwind face): foam where the local wave is above about 1.7 standard deviations of the (visual) local sea, scaled by the wind-gated white amount
        vec2 wdir = waveA[1].xy;
        float crestK = hs.x / (0.25 * wh.y * ( seaO.w > 0.5 ? 1.0 : seaS.z ) + 0.01);
        float front = smoothstep( 0.10, -0.12, dot( hs.yz, wdir ) );
        float foam = smoothstep( 0.22, 0.55, wh.x ) * smoothstep( mix( 1.2, 0.85, smoothstep( 0.6, 1.0, wh.x ) ), 1.85, crestK ) * front * (1.0 - smoothstep(300.0, 2500.0, dist0)); // a narrow band at the crest tip, not the whole face
        ${foamMode === 'noise' ? `vec2 wacr = vec2( -wdir.y, wdir.x );
        vec2 fp = vec2( dot( worldPosition.xz, wdir ), dot( worldPosition.xz, wacr ) );
        vec4 fn1 = getNoise( vec2( ( fp.x - wTime * 3.2 ) * 18.0, fp.y * 34.0 ) ); // breaking crests: fine across, longer along the travel direction
        vec4 fn2 = getNoise( vec2( ( fp.x - wTime * 2.0 ) * 1.0, fp.y * 5.0 ) ); // streaks of spindrift trailing downwind of the crests
        float nearFade = smoothstep( 3.0, 12.0, dist0 ); // no magnified noise right under the eye (it fanned out as rays)
        float brk = mix( 0.15, 1.0, smoothstep( 0.1, 0.9, clamp( 3.0 * ( fn1.x + 0.8 * fn1.y ) + 0.55, 0.0, 1.0 ) ) ); // lacy, soft opacity: no hard-edged holes
        float strk = smoothstep( 0.45, 0.75, 3.0 * ( fn2.y + 0.5 * fn2.x ) + 0.55 ) * smoothstep( 1.3, 1.9, crestK );
        foam = foam * brk + smoothstep( 0.22, 0.55, wh.x ) * mix( 0.2, 0.3, smoothstep( 0.6, 1.0, wh.x ) ) * strk * nearFade * smoothstep( 0.4, 0.7, 3.0 * fn1.y + 0.55 ) * (1.0 - smoothstep(300.0, 1500.0, dist0));
        foam *= mix( 0.35, 1.0, nearFade );
        foam *= mix( 1.0, smoothstep( 0.2, 0.5, fn2.x + 0.5 ), smoothstep( 120.0, 260.0, dist0 ) ); // far crests break up into separate patches (no long pale band)` : ''}
        // round 3: whitecaps are separate short breaking crests with dark water between them: a patch threshold on the crest foam (cells of a few metres, about 35 % coverage at storm level), the foam fading out along each patch
        foam *= smoothstep( 0.2, 0.8, patchV + 0.95 ) * ( 0.65 + 0.35 * smoothstep( 0.0, 1.5, patchV ) );
        // contact wash: choppy water breaks against the hull in a ragged ring of foam where it meets the surface
        float wash = smoothstep( 0.9, 1.0, rk ) * ( 1.0 - smoothstep( 0.0, 0.3, abs( distBoat - 1.25 ) ) ) * smoothstep( 0.4, 1.4, patchV + 0.2 * sin( wTime * 3.0 + wxz.x * 5.0 ) );
        foam = clamp( max( foam, wash * 0.4 ), 0.0, 1.0 );`
    )
    .replace('sunColor * diffuseLight * 0.3', 'sunColor * vec3( 0.7, 0.95, 1.1 ) * diffuseLight * 0.3') // the sun-lit face reads cool, not khaki
    .replace(
      'vec3 outgoingLight = albedo;',
      `albedo = mix(albedo, vec3(1.7), foam * 0.8); // 1.75: the renderer exposure (about 0.5) brings the foam down to a soft white (never a pure white sheet)
        vec3 outgoingLight = albedo;`
    );
  m.needsUpdate = true;
  const swapNormals = t => { m.uniforms.normalSampler.value = t; };
  if (wantJpg && !jpgNormals) wantJpg(swapNormals);
  water.update = (t, cam, centre) => {
    m.uniforms.time.value = t * 0.55;
    m.uniforms.wTime.value = t;
    m.uniforms.camPos.value.copy(cam);
    m.uniforms.boatXZ.value.set(centre.x, centre.z);
    water.position.x = Math.round(centre.x / 0.5) * 0.5; // the grid follows the boat (snapped so the far rings do not swim)
    water.position.z = Math.round(centre.z / 0.5) * 0.5;
  };
  water.dispose = () => { waiting.delete(swapNormals); geo.dispose(); if (water.mirrorTarget) water.mirrorTarget.dispose(); const n = m.uniforms.normalSampler.value; if (n && n !== jpgNormals && n !== ripple && n.dispose) n.dispose(); m.dispose(); };
  return water;
}

function shaderWater(waves, sunDir, flat, fog, foamMode) {
  const geo = flat ? polarGrid(60, 64, 0.5, 16000) : polarGrid(120, 128, 0.35, 16000);
  // foam: 'tint' (flat: no per-fragment height) lightens the colour by 0.06 + 0.1 * white with a slow shimmer; otherwise the plain height threshold (tests)
  const foamBlock = foamMode === 'tint'
    ? 'vec2 wh = seaWhite( vec2( seaO.x, 1.0 ) ); col += vec3( 0.06 + 0.1 * wh.x ) * ( 0.85 + 0.15 * sin( wTime * 0.7 + vW.x * 0.013 + vW.z * 0.011 ) ) * ( 1.0 - fres );'
    : 'vec3 hs2 = waveHSFE( vW.xz, 1.0 - smoothstep( 200.0, 2500.0, d ), ' + feFragment('vW.xz') + ' ); vec2 wh = seaWhite( ' + feFragment('vW.xz') + ' ); float foam = wh.x * smoothstep( 0.45, 0.9, hs2.x / ( 0.45 * wh.y + 0.02 ) ) * ( 1.0 - smoothstep( 300.0, 2500.0, d ) ); col = mix( col, vec3( 0.9 ), clamp( foam, 0.0, 1.0 ) * 0.85 );';
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      ...waves.attach(THREE), wTime: { value: 0 }, camPos: { value: new THREE.Vector3() },
      sunDir: { value: sunDir.clone() }, sunCol: { value: new THREE.Color(1.0, 0.95, 0.85) }, flatMode: { value: flat ? 1 : 0 },
      deep: { value: new THREE.Color(0x103f42) }, horizon: { value: new THREE.Color(0xb7c9d6) }, zenith: { value: new THREE.Color(0x4d86b8) },
      fogColor: { value: fog.color.clone() }, fogDensity: { value: fog.density },
    },
    vertexShader: /* glsl */`
      ${WAVE_GLSL}
      uniform float flatMode;
      varying vec3 vW;
      void main() {
        vec4 wp = modelMatrix * vec4( position, 1.0 );
        if ( flatMode < 0.5 ) {
          float fadeK = 1.0 - smoothstep( 120.0, 700.0, length( wp.xz - camPos.xz ) );
          ${FE_VERTEX}
          wp.y += waveHSFE( wp.xz, fadeK, fe ).x;
        }
        vW = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */`
      ${WAVE_GLSL}
      uniform float flatMode;
      uniform vec3 sunDir, sunCol, deep, horizon, zenith, fogColor;
      uniform float fogDensity;
      varying vec3 vW;
      void main() {
        vec3 v = normalize( camPos - vW );
        float d = length( camPos - vW );
        vec3 n = vec3( 0.0, 1.0, 0.0 );
        if ( flatMode < 0.5 ) {
          vec3 hs = waveHSFE( vW.xz, 1.0 - smoothstep( 200.0, 2500.0, d ), ${feFragment('vW.xz')} );
          n = normalize( vec3( -hs.y * 1.6, 1.0, -hs.z * 1.6 ) );
        }
        vec3 r = reflect( -v, n );
        float fres = 0.03 + 0.97 * pow( 1.0 - max( dot( n, v ), 0.0 ), 5.0 );
        vec3 sky = mix( horizon, zenith, pow( clamp( r.y, 0.0, 1.0 ), 0.5 ) );
        vec3 col = mix( deep * ( 0.8 + 0.2 * sin( wTime * 0.5 + vW.x * 0.01 ) ), sky, fres );
        if ( flatMode < 0.5 ) col += sunCol * pow( max( dot( r, sunDir ), 0.0 ), 220.0 ) * 1.4;
        float f = 1.0 - exp( -pow( d * fogDensity, 2.0 ) );
        col = mix( col, fogColor, clamp( f, 0.0, 1.0 ) );
        ${foamBlock}
        col *= 2.2; // the renderer's exposure (0.5, tuned for the lit scene) would leave this unlit shader dark
        gl_FragColor = vec4( col, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.rotation.x = -Math.PI / 2;
  mesh.frustumCulled = false;
  mesh.update = (t, cam, centre) => {
    mat.uniforms.wTime.value = t;
    mat.uniforms.camPos.value.copy(cam);
    mesh.position.x = Math.round(centre.x / 0.5) * 0.5;
    mesh.position.z = Math.round(centre.z / 0.5) * 0.5;
  };
  mesh.dispose = () => { geo.dispose(); mat.dispose(); };
  return mesh;
}

function createWater({ waves, sunDir, preset, fog, normals }) {
  const w = preset.water === 'reflect'
    ? reflectWater(waves, sunDir, normals || waterNormals(), Math.max(128, 1024 * (preset.reflectRes || 0.5) | 0), normals ? null : fn => { waiting.add(fn); }, preset.foam || 'plain')
    : shaderWater(waves, sunDir, preset.water === 'flat', fog, preset.foam || 'tint');
  w.renderOrder = 2;
  return w;
}

// Depth tint (spec 7.1): the water colour near the player follows the depth of the feed's CURRENT venue. A 1-D lookup (depth -> tint amount) is
// baked per venue object and re-baked whenever the feed hands over a different one (nav's shoal copy, dock's basin); deep water keeps the base colour exactly.
const RAMP_N = 32, SHALLOW = 0x3f8f84, TINT_EVERY = 6;
function bakeRamp(W, venue) {
  let top = 0; // deepest sampled point of the venue's coverage (clamped): the ramp spans 0..top
  if (W && W.depthAt) for (let i = 0; i < 12; i++) for (let j = 0; j < 12; j++) { const d = W.depthAt(venue, -1700 + i * 400, -2400 + j * 400); if (d > top) top = d; }
  const scale = Math.max(4, Math.min(20, top || 8)), ramp = new Float32Array(RAMP_N);
  for (let i = 0; i < RAMP_N; i++) { const x = Math.min(1, Math.max(0, (i / (RAMP_N - 1) * scale - 0.5) / (scale * 0.5))); ramp[i] = 1 - x * x * (3 - 2 * x); }
  return { scale, ramp };
}

/** opts: {waves, sunDir, preset, fog: THREE.FogExp2}. Returns an object3D with update(t, camPos, centre), setVenue(venue) and dispose(). */
export function createOcean(o) {
  const w = createWater(o);
  const mat = w.material, col = mat.uniforms.waterColor ? mat.uniforms.waterColor.value : mat.uniforms.deep.value;
  const base = col.clone(), shallow = new THREE.Color(SHALLOW), mix = new THREE.Color().copy(base);
  const daySun = (mat.uniforms.sunDirection || mat.uniforms.sunDir).value.clone(); let nightDark = false;
  let venue = null, baked = null, k = 0, kt = 0, n = 0;
  const upd = w.update;
  w.setVenue = v => { if (v && v !== venue) { venue = v; baked = null; } }; // a different venue object: re-bake the lookup on the next update
  w.tintAmount = () => k;
  // a darkening sky (feed.sky, index.js applySky): the flat/shader water copies the fog at creation, so the storm hands it the live fog and the dark amount k 0..1; the mirror water reflects the scene itself
  const U = mat.uniforms, hz0 = U.horizon ? U.horizon.value.clone() : null, zn0 = U.zenith ? U.zenith.value.clone() : null, stormZen = new THREE.Color(0x39424e);
  const nightZen = new THREE.Color(0x070d1c), moonCol = new THREE.Color(0xaebfe8), sunCol0 = U.sunColor ? U.sunColor.value.clone() : new THREE.Color(1.0, 0.95, 0.85);
  let nightK = 0;
  w.setSky = (fog, dark, night) => {
    nightK = night || 0;
    if (U.fogColor) { U.fogColor.value.copy(fog.color); U.fogDensity.value = fog.density; }
    if (hz0) U.horizon.value.copy(hz0).lerp(fog.color, dark > 0 ? 1 : nightK);
    if (zn0) U.zenith.value.copy(zn0).lerp(stormZen, dark).lerp(nightZen, nightK);
  };
  /** The night preset (spec 7.3): the water's sun reflection becomes a soft moon streak (the light direction moves to the moon, its colour dims to pale blue), the colour darkens. */
  w.setNight = (k, moonDir) => {
    nightK = k || 0;
    const sd = U.sunDirection || U.sunDir; // the mirror water and the shader water name it differently
    if (sd && moonDir) sd.value.copy(k > 0 ? moonDir : daySun);
    const sc = U.sunColor || U.sunCol;
    if (sc) sc.value.copy(sunCol0).lerp(moonCol, k > 0 ? 1 : 0).multiplyScalar(k > 0 ? 0.35 : 1);
  };
  w.update = (t, cam, centre) => {
    upd(t, cam, centre);
    const W = globalThis.KOS && globalThis.KOS.World;
    if (venue && W && W.depthAt) {
      if (!baked) { baked = bakeRamp(W, venue); n = 0; }
      if (n++ % TINT_EVERY === 0) { let d = W.depthAt(venue, centre.x, centre.z); if (!(d >= 0)) d = 0; const f = Math.min(1, Math.max(0, d / baked.scale)) * (RAMP_N - 1), i = Math.min(RAMP_N - 2, f | 0); kt = baked.ramp[i] + (baked.ramp[i + 1] - baked.ramp[i]) * (f - i); }
    } else kt = 0;
    let dirty = false;
    if (Math.abs(kt - k) > 1e-3) { k += (kt - k) * 0.15; mix.copy(base).lerp(shallow, k * 0.6); dirty = true; }
    if (nightK > 0 || nightDark) { nightDark = nightK > 0; dirty = true; } // the night water is darker; 0 puts the day colour back exactly
    if (dirty) { col.copy(mix); if (nightK > 0) col.multiplyScalar(1 - 0.5 * nightK); }
  };
  return w;
}
