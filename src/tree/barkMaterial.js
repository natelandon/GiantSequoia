import * as THREE from 'three';
import { fireUniforms } from '../fireUniforms.js';
import { NOISE2, NOISE3, RELIEF_NORMAL } from '../glsl.js';
import { seasonUniforms, SNOW_ON_TOP_GLSL } from '../seasonUniforms.js';

// ---------------------------------------------------------------------------
// Bark material. The shape of the bark (long, rounded, interlacing ridges
// between deep furrows, frayed into fibres) is computed in the shader, because
// no photo scan has furrows on the scale of a giant sequoia's. CC0 Metasequoia
// bark scans (Poly Haven) add the fine grain. Colours follow photos of the
// General Sherman Tree: cinnamon ridges, dark furrows, greyer weathered crests.
// ---------------------------------------------------------------------------

/**
 * Loads each bark scan once and shares it. Textures are shared (all users
 * tile 1:1 via their UVs); cloning before the images load would only trigger
 * "no image data" warnings.
 */
class BarkTextureLibrary {
  #loader = new THREE.TextureLoader();
  #cache = new Map();

  get(name, srgb = false) {
    if (!this.#cache.has(name)) {
      const t = this.#loader.load(`${import.meta.env.BASE_URL}textures/bark_${name}.jpg`);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.anisotropy = 8;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      this.#cache.set(name, t);
    }
    return this.#cache.get(name);
  }
}

const barkTextures = new BarkTextureLibrary();

// Optional fire-charring step: black bark up to uScorchH with a ragged edge.
const SCORCH_GLSL = /* glsl */ `// Fire charring: black bark up to uScorchH with a ragged edge.
          float edge = (noise3(vBarkPos * vec3(1.3, 0.35, 1.3)) - 0.5) * 4.0;
          float sc = uScorch * smoothstep(uScorchH + 0.5, uScorchH - 2.5, vBarkPos.y + edge);
          g = mix(g, vec3(0.018, 0.016, 0.015) * (0.5 + n2 * 0.5 + barkH * 0.6), sc);`;

// Bark relief. `barkPlates` is cellular noise: each cell is one plate of bark.
// p is in cells and `scale` is cells per texture repeat. Returns the distance
// to the nearest furrow, in texture repeats, so furrows keep an even width
// however long the plates are. `cross` narrows the furrows that run sideways:
// real bark splits up and down. Cells repeat every `period` columns, so the
// pattern joins up around the trunk.
const RELIEF_GLSL = /* glsl */ `
vec2 plateSite(vec2 c, float period) {
  c.x = mod(c.x, period);
  return 0.08 + 0.84 * vec2(hash2(c), hash2(c + 41.7));
}
float barkPlates(vec2 p, vec2 scale, float period, float cross) {
  vec2 i = floor(p), f = p - i, own = vec2(0.0), ownCell = vec2(0.0);
  float near = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)), d = g + plateSite(i + g, period) - f;
    if (dot(d, d) < near) { near = dot(d, d); own = d; ownCell = g; }
  }
  float best = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = ownCell + vec2(float(x), float(y));
    if (x == 0 && y == 0) continue;
    vec2 d = g + plateSite(i + g, period) - f, n = normalize(d - own);
    vec2 across = n * scale;
    float len = length(across), sideways = across.y / len;
    best = min(best, dot(0.5 * (own + d), n) / len * (1.0 + cross * sideways * sideways));
  }
  return best;
}
`;

/**
 * Options:
 *  - vertexColors: brightness per vertex; very dark vertices (the fire scar)
 *    are drawn as charred wood instead of bark
 *  - weathering: how grey the ridge crests are (0 = none)
 *  - tint: colour multiplier
 *  - burnable: chars in the fire simulation
 *  - wrap: texture repeats around the trunk, a whole number, so the ridges join up
 *  - relief: depth of the furrows in metres
 *  - furrows: how strongly the furrows show (1 = old trunk, less on smoother limbs)
 *  - snowyChar: snow also settles on charred wood (a fallen log, not a sheltered scar)
 *  - rooted: fallen duff covers the foot of the trunk where it meets the ground
 */
export function makeBarkMaterial({ vertexColors = false, weathering = 0.55, tint = null, burnable = false, wrap = 1, relief = 0.025, furrows = 0.5, rooted = false, snowyChar = false } = {}) {
  const mat = new THREE.MeshStandardMaterial({
    map: barkTextures.get('diff', true),
    normalMap: barkTextures.get('nor_gl'),
    normalScale: new THREE.Vector2(0.9, 0.9),
    roughnessMap: barkTextures.get('rough'),
    aoMap: barkTextures.get('ao'),
    aoMapIntensity: 1,
    roughness: 1,
    vertexColors,
  });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uWeather: { value: weathering }, uTint: { value: tint ?? new THREE.Color(1, 1, 1) },
      uWrap: { value: wrap }, uRelief: { value: relief }, uFurrows: { value: furrows }, uSnow: seasonUniforms.uSnow,
    });
    if (burnable) Object.assign(shader.uniforms, { uScorchH: fireUniforms.uScorchH, uScorch: fireUniforms.uScorch });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBarkPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBarkPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vBarkPos;\nuniform float uWeather, uWrap, uRelief, uFurrows;\nuniform vec3 uTint;\nuniform float uSnow;\n${burnable ? 'uniform float uScorchH;\nuniform float uScorch;' : ''}\n${NOISE2}\n${NOISE3}\n${RELIEF_GLSL}\n${RELIEF_NORMAL}`)
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        float barkH, charred = 0.0;
        {
          float L = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          float n1 = noise3(vBarkPos * vec3(0.8, 0.22, 0.8));
          float n2 = noise3(vBarkPos * vec3(3.1, 0.7, 3.1));
          // Main ridges (a third of a metre wide, several metres long) that
          // wander and merge, split by smaller cracks and frayed into fibres.
          // Detail too small to see at this distance is skipped, to save time.
          float px = fwidth(vMapUv.x) + fwidth(vMapUv.y) * 0.2;
          vec2 fray = px < 0.06 ? vec2(noise2(vMapUv * vec2(60.0, 9.0)) + 0.6 * noise2(vMapUv * vec2(150.0, 24.0)) - 0.8, 0.0) * 0.022 : vec2(0.0);
          vec2 uvB = vMapUv + fray + vec2(noise3(vBarkPos * vec3(0.9, 0.55, 0.9)) - 0.5, 0.0) * 0.2;
          float big = px < 0.2 ? barkPlates(uvB * vec2(6.0, 0.6), vec2(6.0, 0.6), uWrap * 6.0, 6.0) : 1.0;
          float small = px < 0.05 ? barkPlates(uvB * vec2(17.0, 3.1), vec2(17.0, 3.1), uWrap * 17.0, 3.0) : 1.0;
          // Furrows run deep in places and close up in others.
          float ridge = mix(0.08 + 0.75 * smoothstep(0.35, 0.8, noise3(vBarkPos * vec3(2.3, 0.6, 2.3) + 9.0)), 1.0, smoothstep(0.0, 0.05, big));
          float crack = mix(0.25 + 0.7 * n2, 1.0, smoothstep(0.0, 0.016, small));
          float fibre = px < 0.01 ? noise2(uvB * vec2(95.0, 7.0)) * 0.6 + noise2(uvB * vec2(210.0, 16.0)) * 0.4 : 0.5;
          // Detail smaller than a pixel fades to its average instead of shimmering.
          ridge = mix(ridge, 0.8, smoothstep(0.06, 0.2, px));
          crack = mix(crack, 0.85, smoothstep(0.015, 0.05, px));
          fibre = mix(fibre, 0.5, smoothstep(0.003, 0.01, px));
          if (px < 0.0012) fibre += (noise2(uvB * vec2(760.0, 60.0)) - 0.5) * 0.5 * smoothstep(0.0012, 0.0004, px);
          ridge = mix(0.9, ridge, uFurrows);
          barkH = ridge * (0.55 + 0.3 * crack + 0.15 * fibre);
          // The scan's pale lichen would read as paint drips on this scale: keep only its grain.
          float grain = clamp(L / 0.05, 0.55, 1.45);
          vec3 deep = vec3(0.045, 0.017, 0.009);
          vec3 cinn = mix(vec3(0.235, 0.071, 0.027), vec3(0.365, 0.132, 0.056), n2);
          vec3 g = mix(deep, cinn, smoothstep(0.2, 0.92, barkH)) * mix(1.0, grain, 0.75) * (0.7 + 0.6 * fibre);
          // Sun-bleached, greyer crests in tall patches.
          float w = smoothstep(0.55, 0.95, n1 + n2 * 0.35) * smoothstep(0.55, 0.9, barkH) * uWeather;
          g = mix(g, vec3(0.255, 0.185, 0.145) * grain, w * 0.7);
          ${burnable ? SCORCH_GLSL : ''}
          diffuseColor.rgb = g * uTint;
          ${rooted ? `// Needle duff banked against the foot of the trunk.
          float bank = smoothstep(0.75, 0.05, vBarkPos.y + (n2 - 0.5) * 0.7 + (barkH - 0.5) * 0.5);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.115, 0.062, 0.038) * (0.6 + 0.8 * noise2(vBarkPos.xz * 23.0 + vBarkPos.y * 17.0)), bank);
          barkH = mix(barkH, 0.5, bank);` : ''}
        }`,
      )
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = reliefNormal(-vViewPosition, normal, barkH * uRelief);')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + SNOW_ON_TOP_GLSL(snowyChar ? '0.9' : '0.9 * (1.0 - charred)'))
      // Bark is a mass of fibres: almost no sheen, least of all in the furrows.
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        {
          float sheen = 0.45 * barkH * (1.0 - 0.75 * charred);
          material.specularColor *= sheen; material.specularColorBlended *= sheen; material.specularF90 *= sheen;
        }`);
    if (vertexColors) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <color_fragment>',
        `{
          // Charred wood in the fire scar: burnt to blocky charcoal, browner where it has weathered.
          charred = 1.0 - smoothstep(0.12, 0.6, vColor.r + (barkH - 0.5) * 0.3);
          float pxC = fwidth(vMapUv.x) + fwidth(vMapUv.y) * 0.3;
          diffuseColor.rgb *= vColor.rgb;
          if (charred > 0.0) {
            vec2 uvC = vMapUv + (vec2(noise2(vMapUv * vec2(30.0, 9.0)), noise2(vMapUv * vec2(14.0, 30.0) + 5.0)) - 0.5) * vec2(0.05, 0.09);
            float cell = barkPlates(uvC * vec2(13.0, 5.0), vec2(13.0, 5.0), uWrap * 13.0, 0.0);
            float block = mix(0.6, 1.0, smoothstep(0.0, 0.016, cell));
            block = mix(block, 0.8, smoothstep(0.02, 0.06, pxC));
            float old = noise3(vBarkPos * vec3(1.6, 0.3, 1.6)) * 0.7 + noise2(vMapUv * vec2(40.0, 4.0)) * 0.3;
            vec3 coal = mix(vec3(0.017, 0.0135, 0.011), vec3(0.062, 0.035, 0.022), smoothstep(0.42, 0.8, old)) * (0.45 + 0.7 * block);
            diffuseColor.rgb = mix(diffuseColor.rgb, coal, charred);
            barkH = mix(barkH, 0.2 + 0.2 * block + 0.5 * old, charred);
          }
        }`,
      );
    }
  };
  // The other options are uniforms; these change the shader code.
  mat.customProgramCacheKey = () => `bark-${burnable}-${vertexColors}-${rooted}-${snowyChar}`;
  return mat;
}
