import * as THREE from 'three';
import { fireUniforms as U } from '../fireUniforms.js';
import { NOISE2 } from '../glsl.js';
import { BillboardField } from './BillboardField.js';

const VERTEX = /* glsl */ `
  attribute vec4 aPos;   // emitter xyz, ignition distance
  attribute vec4 aShape; // size, rise height, seed, linger (m of front travel)
  uniform float uFront, uTime, uAmount;
  varying vec2 vUv; varying float vAlpha; varying float vLife; varying float vSeed;
  void main() {
    float age = (uFront - aPos.w) / aShape.w;
    float emitting = smoothstep(0.0, 0.1, age) * (1.0 - smoothstep(1.0, 2.2, age)); // ('active' is reserved in GLSL)
    float life = fract(uTime * 0.05 * (0.6 + aShape.z) + aShape.z * 7.0);
    vec3 p = aPos.xyz + vec3(life * aShape.y * 0.35, life * aShape.y, life * aShape.y * 0.12); // drifts downwind
    float size = aShape.x * (0.45 + life * 1.5);
    vec4 mv = viewMatrix * vec4(p, 1.0);
    mv.xy += position.xy * size;
    vAlpha = emitting * uAmount * smoothstep(0.0, 0.12, life) * (1.0 - life);
    vAlpha *= smoothstep(3.0, 15.0, -mv.z); // fade puffs right at the camera (overdraw)
    vLife = life; vSeed = aShape.z; vUv = uv;
    gl_Position = projectionMatrix * mv;
    if (vAlpha < 0.003) gl_Position = vec4(0.0, 0.0, -2.0, 1.0); // cull
  }`;

const FRAGMENT = /* glsl */ `
  uniform vec3 uColor; uniform float uTime;
  varying vec2 vUv; varying float vAlpha; varying float vLife; varying float vSeed;
  ${NOISE2}
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    float n = fbm2(vUv * 3.0 + vSeed * 11.0 + uTime * 0.04);
    float a = smoothstep(1.0, 0.0, r + (n - 0.5) * 0.9) * smoothstep(0.25, 0.7, n + 0.25) * vAlpha;
    if (a < 0.004) discard;
    // Young puffs are lit orange from the flames below.
    vec3 col = mix(uColor * vec3(2.2, 1.3, 0.7), uColor, smoothstep(0.0, 0.35, vLife)) * (0.75 + 0.5 * n);
    gl_FragColor = vec4(col, a);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/**
 * Smoke: soft billboards rising and drifting downwind from burning fuel,
 * lingering for a while after the front passes.
 * Items: {x, y, z, d, size, rise, seed, band}.
 */
export class SmokeField extends BillboardField {
  constructor({ scenario, items, color, amount, time }) {
    super({
      scenario,
      items,
      shapeOf: (f) => [f.size, f.rise, f.seed, f.band],
      quad: new THREE.PlaneGeometry(1, 1),
      material: new THREE.ShaderMaterial({
        uniforms: { uFront: U.uFront, uTime: time, uAmount: { value: amount }, uColor: { value: new THREE.Color(color) } },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
      }),
      renderOrder: 3,
    });
  }
}
