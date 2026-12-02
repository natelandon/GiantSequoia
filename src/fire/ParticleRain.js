import * as THREE from 'three';
import { range } from '../util.js';

/**
 * Point particles released from the crown (falling seeds, rising embers).
 * Subclasses supply the GLSL motion snippet, which offsets `p` and sets
 * `vVis`, and map the fire state onto their uniforms in `apply(state)`.
 */
class ParticleRain {
  /**
   * @param {THREE.Vector3[]} starts  release points
   * @param {() => number} rng
   * @param {object} o
   * @param {string} o.motion   GLSL: move `p`, set `vVis`
   * @param {number} o.color
   * @param {number} o.size     world size (m)
   * @param {boolean} [o.additive]  glowing (additive) rather than opaque
   * @param {{value: number}} o.time  shared clock uniform
   */
  constructor(starts, rng, { motion, color, size, additive = false, time }) {
    const geo = new THREE.BufferGeometry();
    const a = new Float32Array(starts.length * 3), p = new Float32Array(starts.length * 4);
    starts.forEach((s, i) => {
      a.set([s.x, s.y, s.z], i * 3);
      p.set([rng() * 25, 0.8 + rng() * 1.2, rng(), 0.6 + rng() * 0.8], i * 4); // delay, fall speed, seed, size
    });
    geo.setAttribute('position', new THREE.BufferAttribute(a, 3));
    geo.setAttribute('aP', new THREE.BufferAttribute(p, 4));
    this.uniforms = {
      uT: { value: 0 }, uTime: time, uOpacity: { value: 0 }, uScale: { value: 500 },
      uSize: { value: size }, uColor: { value: new THREE.Color(color) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        attribute vec4 aP;
        uniform float uT, uTime, uOpacity, uScale, uSize;
        varying float vVis;
        void main() {
          vec3 p = position;
          ${motion}
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = max(1.5, aP.w * uSize * uScale / -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vVis;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          if (vVis < 0.05 || dot(c, c) > 0.25) discard;
          gl_FragColor = vec4(uColor * ${additive ? 'vVis * 3.0' : '1.0'}, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: additive,
      depthWrite: !additive,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.mesh = new THREE.Points(geo, mat);
    this.mesh.frustumCulled = false;
  }

  /** Point sizes are in pixels, so they depend on the viewport. */
  setPixelScale(scale) {
    this.uniforms.uScale.value = scale;
  }
}

/** Winged seeds released by the heat, spinning and fluttering to the ground. */
export class SeedRain extends ParticleRain {
  static #MOTION = /* glsl */ `
    float tt = max(uT - aP.x, 0.0);
    p.y = max(position.y - tt * aP.y, 0.03);
    float falling = step(0.05, p.y - 0.03);
    // Winged seeds spin and flutter as they fall.
    p.x += sin(tt * 1.9 + aP.z * 30.0) * 0.9 * falling + min(tt, position.y / aP.y) * 0.25;
    p.z += cos(tt * 1.6 + aP.z * 21.0) * 0.9 * falling;
    vVis = uOpacity * step(0.001, tt);`;

  constructor(starts, rng, time) {
    super(starts, rng, { motion: SeedRain.#MOTION, color: 0xc9a46c, size: 0.12, time });
    this.total = starts.length;
  }

  /** A heavy rain after a ground fire; few survive a crown fire. */
  apply({ mega, t }) {
    this.mesh.geometry.setDrawRange(0, mega ? 260 : this.total);
    this.uniforms.uT.value = range(t, 0.46, 0.68) * 70;
    this.uniforms.uOpacity.value = t > 0.46 ? 1 - range(t, 0.76, 0.86) : 0;
  }
}

/** Glowing embers lofted from the burning crown (megafire only). */
export class EmberRise extends ParticleRain {
  static #MOTION = /* glsl */ `
    float life = fract(uTime * 0.22 * (0.6 + aP.z) + aP.z * 13.0);
    p += vec3(sin(aP.z * 40.0 + life * 6.0) * 3.0 + life * 10.0, life * 30.0, cos(aP.z * 23.0 + life * 5.0) * 3.0);
    vVis = uOpacity * (1.0 - life) * step(0.5, fract(aP.z * 7.0 + uTime * 4.0) + 0.3);`;

  constructor(starts, rng, time) {
    super(starts, rng, { motion: EmberRise.#MOTION, color: 0xff7a1a, size: 0.25, additive: true, time });
  }

  apply({ mega, t }) {
    this.mesh.visible = mega;
    this.uniforms.uOpacity.value = mega ? range(t, 0.36, 0.42) * (1 - range(t, 0.6, 0.7)) : 0;
  }
}
