import * as THREE from 'three';

// Shared shader uniforms for seasons. Foliage, bark, ground and the fir
// impostors read these; seasons.js writes them. No material swaps needed.
export const seasonUniforms = {
  uSnow: { value: 0 }, // 0 = none, 1 = full winter cover
  uFoliageTint: { value: new THREE.Color(1, 1, 1) },
  uGroundTint: { value: new THREE.Color(1, 1, 1) },
  uWet: { value: 0 }, // meltwater-darkened, shinier ground
};

// GLSL: snow settles on surfaces facing up. `normal` is the view-space
// normal, so world-up is brought into view space with viewMatrix.
export const SNOW_ON_TOP_GLSL = (strength = '0.85') => `
{
  vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
  float snowCover = uSnow * smoothstep(0.15, 0.65, dot(normal, upV));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.92, 0.95), snowCover * ${strength});
  roughnessFactor = mix(roughnessFactor, 0.8, snowCover);
}`;
