import * as THREE from 'three';
import { fireUniforms as U } from '../fireUniforms.js';
import { NOISE2 } from '../glsl.js';
import { BillboardField } from './BillboardField.js';

const VERTEX = /* glsl */ `
  attribute vec4 aPos;   // xyz, ignition distance from source
  attribute vec4 aShape; // height, width, seed, burn band (m)
  uniform float uFront, uTime, uIntensity;
  varying vec2 vUv; varying float vSeed; varying float vInt;
  void main() {
    float age = (uFront - aPos.w) / aShape.w;
    float on = smoothstep(0.0, 0.08, age) * (1.0 - smoothstep(0.55, 1.0, age));
    vInt = on * uIntensity; vSeed = aShape.z; vUv = uv;
    float h = aShape.x * (0.8 + 0.3 * sin(uTime * 3.1 + aShape.z * 20.0)) * mix(0.3, 1.0, on);
    vec3 toCam = cameraPosition - aPos.xyz; toCam.y = 0.0; toCam = normalize(toCam);
    vec3 right = vec3(toCam.z, 0.0, -toCam.x);
    vec3 wp = aPos.xyz + right * position.x * aShape.y + vec3(0.0, position.y * h, 0.0);
    if (vInt < 0.002) wp = aPos.xyz; // collapse inactive flames: no fill cost
    gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
  }`;

const FRAGMENT = /* glsl */ `
  uniform float uTime;
  varying vec2 vUv; varying float vSeed; varying float vInt;
  ${NOISE2}
  void main() {
    vec2 uv = vUv;
    // Several licking tongues: noise scrolls upward and splits the flame.
    float n = fbm2(vec2(uv.x * 3.0 + vSeed * 9.0, uv.y * 2.2 - uTime * 2.4 - vSeed * 17.0));
    float n2 = noise2(vec2(uv.x * 7.0 + vSeed * 3.0, uv.y * 4.0 - uTime * 3.5));
    float x = (uv.x - 0.5) * 2.0 + (n - 0.5) * 1.3 * uv.y;
    float width = mix(0.95, 0.05, pow(uv.y, 0.7)) * (0.7 + 0.6 * n2);
    float body = 1.0 - smoothstep(width * 0.25, width, abs(x));
    float tip = smoothstep(0.95, 0.15, uv.y + (n - 0.5) * 0.9);
    float a = body * tip * smoothstep(0.0, 0.06, uv.y);
    if (a < 0.03) discard;
    float core = (1.0 - smoothstep(0.0, 0.35, abs(x))) * (1.0 - smoothstep(0.0, 0.45, uv.y));
    vec3 col = mix(vec3(1.0, 0.55, 0.14), vec3(0.95, 0.22, 0.03), smoothstep(0.15, 0.7, uv.y));
    col = mix(col, vec3(0.35, 0.05, 0.01), smoothstep(0.7, 1.0, uv.y));
    col += vec3(0.35, 0.3, 0.15) * core; // hot yellow core near the fuel
    gl_FragColor = vec4(col * a * vInt * 1.5, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

/**
 * Flames: camera-facing quads with a procedural flame shader. Each flame
 * lights when the front reaches it and dies back after its burn band.
 * Items: {x, y, z, d, h (height), w (width), seed, band}.
 */
export class FlameField extends BillboardField {
  constructor({ scenario, items, intensity, time }) {
    super({
      scenario,
      items,
      shapeOf: (f) => [f.h, f.w, f.seed, f.band],
      quad: new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0), // base at the fuel
      material: new THREE.ShaderMaterial({
        uniforms: { uFront: U.uFront, uTime: time, uIntensity: { value: intensity } },
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      }),
      renderOrder: 2,
    });
  }
}
