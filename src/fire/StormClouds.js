import * as THREE from 'three';
import { NOISE2 } from '../glsl.js';

const CLOUD_HEIGHT = 230; // low thunderstorm base, in view from the grove
const SIZE = 5000;

/**
 * A dark thunderstorm cloud deck over the grove. The sky shader's own clouds
 * are always bright white, so the storm needs its own layer: a large
 * horizontal sheet of slate-grey cumulus (fbm noise), densest overhead and
 * fading toward the horizon, lit from inside by lightning flashes.
 */
export class StormClouds {
  constructor(time) {
    this.uniforms = { uTime: time, uStorm: { value: 0 }, uFlash: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        varying vec2 vXZ;
        void main() { vec4 w = modelMatrix * vec4(position, 1.0); vXZ = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */ `
        uniform float uTime, uStorm, uFlash;
        varying vec2 vXZ;
        ${NOISE2}
        void main() {
          vec2 p = vXZ * 0.0011 + vec2(uTime * 0.004, 0.0);
          // Big billows (low frequency) carved by finer detail: lumpy cumulus, not flat haze.
          float big = fbm2(p);
          float detail = fbm2(p * 3.1 + 7.0);
          float n = big * 0.7 + detail * 0.3;
          float cover = smoothstep(0.28, 0.5, n + uStorm * 0.2);
          float edge = 1.0 - smoothstep(1200.0, 2600.0, length(vXZ)); // thins toward the horizon
          float a = cover * edge * min(1.0, uStorm * 1.4);
          if (a < 0.01) discard;
          // Dark, rain-heavy undersides with paler billow edges.
          float shade = smoothstep(0.3, 0.75, detail + (big - 0.45) * 1.5);
          vec3 base = mix(vec3(0.05, 0.055, 0.07), vec3(0.3, 0.31, 0.35), shade);
          vec3 col = base + vec3(0.7, 0.75, 0.9) * uFlash * (0.4 + shade);  // lit from within by lightning
          gl_FragColor = vec4(col, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(SIZE, SIZE).rotateX(Math.PI / 2), mat);
    this.mesh.position.y = CLOUD_HEIGHT;
    this.mesh.renderOrder = 1;
    this.mesh.frustumCulled = false;
  }

  /** @param {{active:boolean, storm:number, flash:number}} state */
  apply({ active, storm, flash }) {
    this.mesh.visible = active && storm > 0.01;
    this.uniforms.uStorm.value = storm;
    this.uniforms.uFlash.value = flash;
  }
}
