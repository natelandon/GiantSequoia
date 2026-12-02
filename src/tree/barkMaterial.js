import * as THREE from 'three';
import { fireUniforms } from '../fireUniforms.js';
import { NOISE3 } from '../glsl.js';
import { seasonUniforms, SNOW_ON_TOP_GLSL } from '../seasonUniforms.js';

// ---------------------------------------------------------------------------
// Bark material: CC0 Metasequoia bark scans (Poly Haven) regraded in the
// shader to giant sequoia's cinnamon-orange, with grey weathered patches on
// the ridges, matching photos of the General Sherman Tree.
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
          g = mix(g, vec3(0.018, 0.016, 0.015) * (0.6 + n2), sc);`;

export function makeBarkMaterial({ vertexColors = false, weathering = 0.55, tint = null, burnable = false } = {}) {
  const mat = new THREE.MeshStandardMaterial({
    map: barkTextures.get('diff', true),
    normalMap: barkTextures.get('nor_gl'),
    normalScale: new THREE.Vector2(1.8, 1.8),
    roughnessMap: barkTextures.get('rough'),
    aoMap: barkTextures.get('ao'),
    aoMapIntensity: 1,
    roughness: 1,
    vertexColors,
  });
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uWeather = { value: weathering };
    shader.uniforms.uTint = { value: tint ?? new THREE.Color(1, 1, 1) };
    if (burnable) Object.assign(shader.uniforms, { uScorchH: fireUniforms.uScorchH, uScorch: fireUniforms.uScorch });
    shader.uniforms.uSnow = seasonUniforms.uSnow;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBarkPos;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBarkPos = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vBarkPos;\nuniform float uWeather;\nuniform vec3 uTint;\nuniform float uSnow;\n${burnable ? 'uniform float uScorchH;\nuniform float uScorch;' : ''}\n${NOISE3}`)
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          float L = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
          float n1 = noise3(vBarkPos * vec3(0.8, 0.22, 0.8));
          float n2 = noise3(vBarkPos * vec3(3.1, 0.7, 3.1));
          vec3 deep = vec3(0.06, 0.022, 0.011);
          vec3 cinn = mix(vec3(0.40, 0.12, 0.035), vec3(0.66, 0.26, 0.09), n2);
          vec3 g = mix(deep, cinn, smoothstep(0.01, 0.2, L));
          // Grey, sun-bleached bark on ridge tops, in vertical streaky patches.
          float w = smoothstep(0.62, 0.9, n1 + n2 * 0.35) * smoothstep(0.1, 0.28, L) * uWeather * 0.75;
          g = mix(g, vec3(0.30, 0.27, 0.26) * (0.7 + L * 3.0), w);
          ${burnable ? SCORCH_GLSL : ''}
          diffuseColor.rgb = g * uTint;
        }`,
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + SNOW_ON_TOP_GLSL('0.9'));
  };
  // Weathering and tint are uniforms; only `burnable` changes the shader code.
  mat.customProgramCacheKey = () => `bark-${burnable}`;
  return mat;
}
