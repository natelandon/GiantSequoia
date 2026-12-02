import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { N8AOPass } from 'n8ao';

// Screen-space god rays (GPU Gems 3, ch. 13 "Volumetric Light Scattering as a
// Post-Process"; the same radial-blur idea as the classic Shadertoy radial blur
// shaders). Our own implementation. To stay cheap it needs no extra scene
// render: the bright sky in the already-rendered HDR frame acts as the light
// source, and dark trunks/foliage in front of it naturally block it. Each
// pixel marches toward the sun's screen position accumulating that light.
const GodRaysShader = {
  uniforms: {
    tDiffuse: { value: null },
    uSun: { value: new THREE.Vector2(0.5, 0.5) },
    uStrength: { value: 0 },
    uAspect: { value: 1 },
    uThreshold: { value: 0.55 },
    uColor: { value: new THREE.Color(1.0, 0.86, 0.62) },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uSun; uniform float uStrength; uniform float uAspect; uniform float uThreshold; uniform vec3 uColor;
    varying vec2 vUv;
    void main() {
      vec4 base = texture2D(tDiffuse, vUv);
      if (uStrength <= 0.001) { gl_FragColor = base; return; }
      const int N = 32;
      vec2 delta = (vUv - uSun) * (0.9 / float(N));
      // Per-pixel dither hides the banding from using few samples.
      float dither = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
      vec2 uv = vUv - delta * dither;
      float illum = 1.0;
      vec3 acc = vec3(0.0);
      for (int i = 0; i < N; i++) {
        uv -= delta;
        vec2 cuv = clamp(uv, 0.0, 1.0);
        vec3 c = texture2D(tDiffuse, cuv).rgb;
        float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
        // Bright-pass: only sky-bright pixels emit, and only near the sun.
        vec3 s = min(c, vec3(2.5)) * smoothstep(uThreshold, uThreshold * 1.8, lum);
        float w = exp(-length((cuv - uSun) * vec2(uAspect, 1.0)) * 4.0);
        acc += s * w * illum;
        illum *= 0.94;
      }
      acc /= float(N);
      base.rgb += acc * uColor * uStrength;
      gl_FragColor = base;
    }`,
};

export function createPostFX(renderer, scene, camera, sunDir) {
  const size = new THREE.Vector2();
  renderer.getSize(size);
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType }));

  // Ambient occlusion: N8AO works from the depth buffer of the real render,
  // so alpha-tested leaf cards occlude correctly (GTAO's override material
  // would turn every card into a solid square). Settings favour speed.
  const ao = new N8AOPass(scene, camera, size.x, size.y);
  Object.assign(ao.configuration, {
    aoRadius: 2.5,
    distanceFalloff: 1.0,
    intensity: 2.2,
    aoSamples: 8,
    denoiseSamples: 4,
    denoiseRadius: 8,
    halfRes: true,
    gammaCorrection: false, // OutputPass does tone mapping + sRGB
  });
  composer.addPass(ao);

  const rays = new ShaderPass(GodRaysShader);
  composer.addPass(rays);
  // SMAA works in linear space, so it must run before OutputPass (tone mapping + sRGB).
  composer.addPass(new SMAAPass());
  composer.addPass(new OutputPass());

  const raysScale = { value: 1 }; // seasons.js lowers this at dusk/night
  const sunPos = new THREE.Vector3();
  const camDir = new THREE.Vector3();
  function render() {
    camera.getWorldDirection(camDir);
    const facing = camDir.dot(sunDir);
    const strength = THREE.MathUtils.smoothstep(facing, 0.05, 0.6) * 0.9 * raysScale.value;
    rays.enabled = strength > 0.001; // skip the pass entirely when facing away
    rays.uniforms.uStrength.value = strength;
    if (rays.enabled) {
      sunPos.copy(camera.position).addScaledVector(sunDir, 1000).project(camera);
      rays.uniforms.uSun.value.set(sunPos.x * 0.5 + 0.5, sunPos.y * 0.5 + 0.5);
      rays.uniforms.uAspect.value = camera.aspect;
    }
    composer.render();
  }

  function setSize(w, h) {
    composer.setSize(w, h);
  }

  setSize(size.x, size.y);
  return { render, setSize, composer, ao, raysScale };
}
