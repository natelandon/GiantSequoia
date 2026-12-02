import * as THREE from 'three';
import { mulberry32 } from '../util.js';
import { DEG } from './solar.js';

const MAX_PARTICLES = 6000, BOX = 140, HEIGHT = 70;

/**
 * Falling snow / drifting pollen / shed foliage, around the camera's focus.
 * One Points cloud whose draw range, colour, fall speed and flutter are set
 * per season; the box wraps around the camera focus so it never runs out.
 */
export class Precipitation {
  constructor() {
    const rng = mulberry32(12);
    const pos = new Float32Array(MAX_PARTICLES * 3), seed = new Float32Array(MAX_PARTICLES);
    for (let i = 0; i < MAX_PARTICLES; i++) {
      pos.set([rng() * BOX, rng() * HEIGHT, rng() * BOX], i * 3);
      seed[i] = rng();
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uFall: { value: 1 },
        uColor: { value: new THREE.Color() }, uSize: { value: 0.06 }, uScale: { value: 500 }, uOpacity: { value: 0 },
        uFlutter: { value: 1 },
      },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        uniform float uTime, uFall, uSize, uScale, uFlutter;
        uniform vec3 uCenter;
        varying float vFade;
        const float BOX = ${BOX.toFixed(1)}, HEIGHT = ${HEIGHT.toFixed(1)};
        void main() {
          vec3 p = position;
          p.y = mod(p.y - uTime * uFall * (0.7 + aSeed * 0.6), HEIGHT);
          p.x += sin(uTime * 0.7 + aSeed * 40.0) * 1.2 * uFlutter + uTime * 0.6;
          p.z += cos(uTime * 0.5 + aSeed * 27.0) * 1.2 * uFlutter;
          // Wrap the box around the camera focus so particles never run out.
          vec3 local = mod(p.xyz - vec3(uCenter.x, 0.0, uCenter.z), vec3(BOX, 1e6, BOX)) - vec3(BOX * 0.5, 0.0, BOX * 0.5);
          vec3 world = vec3(uCenter.x + local.x, p.y, uCenter.z + local.z);
          vec4 mv = viewMatrix * vec4(world, 1.0);
          gl_PointSize = clamp(uSize * uScale / -mv.z, 1.0, 9.0);
          vFade = smoothstep(0.0, 6.0, p.y) * smoothstep(HEIGHT, HEIGHT - 8.0, p.y);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor; uniform float uOpacity;
        varying float vFade;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float a = smoothstep(0.25, 0.1, dot(c, c)) * uOpacity * vFade;
          if (a < 0.02) discard;
          gl_FragColor = vec4(uColor, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
    });
    this.object = new THREE.Points(geo, mat);
    this.object.frustumCulled = false;
    this.object.renderOrder = 4;
    this.uniforms = mat.uniforms;
  }

  /** @param {{ kind: string, color: number, count: number, fall: number, size: number } | null} spec  null = none */
  configure(spec) {
    const u = this.uniforms;
    this.object.visible = !!spec;
    if (!spec) return;
    this.object.geometry.setDrawRange(0, spec.count);
    u.uColor.value.set(spec.color);
    u.uFall.value = spec.fall;
    u.uSize.value = spec.size;
    u.uFlutter.value = spec.kind === 'snow' ? 0.6 : 1.4;
  }

  /** Particles dim (but stay visible) at night. */
  setDaylight(daylight) {
    this.uniforms.uOpacity.value = 0.55 + 0.45 * daylight;
  }

  /** Per frame: animate, follow the camera focus, and size points for the viewport. */
  update(elapsed, focus, camera, viewportHeight) {
    const u = this.uniforms;
    u.uTime.value = elapsed;
    u.uCenter.value.copy(focus);
    u.uScale.value = viewportHeight / 2 / Math.tan((camera.fov * DEG) / 2);
  }
}
