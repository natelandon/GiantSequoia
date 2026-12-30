import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, smoothstep, lerp } from './util.js';
import { terrainHeight } from './terrain.js';
import { makeFoliageTextures } from './foliage.js';
import { fireUniforms } from './fireUniforms.js';
import { seasonUniforms } from './seasonUniforms.js';
import { NOISE2 } from './glsl.js';

// ---------------------------------------------------------------------------
// Background white firs as impostors.
//
// A detailed fir (trunk plus hundreds of drooping boughs) is drawn once at
// start-up into two pictures: its colour and its surface directions. Every fir
// in the forest is then a single camera-facing quad lit with those pictures,
// so it responds to the real sun, moon and sky like a solid tree, for two
// triangles each.
// ---------------------------------------------------------------------------
const MODEL_H = 40; // modelled height in metres; instances scale from this
const PICTURE_W = 15; // world-space width / height captured in the pictures
const PICTURE_H = 42.5;
const PICTURE_PX = [640, 1792];
const BASE = 0.5; // m of the picture below the foot of the tree

const V = (x, y, z) => new THREE.Vector3(x, y, z);

/**
 * Boughs, in whorls up the trunk as on real firs: long and drooping low down,
 * short and rising at the top. Each is a strip bent along its length and
 * folded down at the sides. Vertex colours darken the inside of the crown.
 */
function boughGeometry(rng, spread) {
  const pos = [], nrm = [], uv = [], col = [], idx = [];
  const SEGS = 5, ACROSS = [-1, -0.45, 0, 0.45, 1];
  const start = MODEL_H * lerp(0.07, 0.17, rng());
  const phase = rng() * 6.28;
  for (let y = start; y < MODEL_H - 0.3; y += lerp(0.62, 0.32, y / MODEL_H) * (0.8 + rng() * 0.4)) {
    const k = (MODEL_H - y) / (MODEL_H - start); // 1 at the lowest bough, 0 at the tip
    // Gaps and bulges give each tree its own outline.
    const lumpy = 0.84 + 0.24 * Math.sin(y * 0.9 + phase) * Math.sin(y * 0.37 + phase * 2);
    const reach = (0.35 + MODEL_H * spread * Math.pow(k, 0.78) * smoothstep(1.12, 0.86, k)) * lumpy;
    const count = 5 + Math.round(3 * k), turn = rng() * 6.28;
    for (let j = 0; j < count; j++) {
      if (rng() < 0.13) continue; // broken or missing
      const az = turn + ((j + (rng() - 0.5) * 0.7) / count) * Math.PI * 2;
      const out = V(Math.cos(az), 0, Math.sin(az)), side = V(-out.z, 0, out.x);
      const L = reach * (0.55 + rng() * 0.62), W = 0.2 + L * (0.25 + rng() * 0.1);
      const pitch = lerp(0.75, -0.3, Math.pow(k, 0.5)) + (rng() - 0.5) * 0.5;
      const roll = (rng() - 0.5) * 0.9;
      const light = (0.82 + rng() * 0.36) * lerp(1.08, 0.72, k), warm = rng() * 0.1;
      const base = pos.length / 3;
      for (let i = 0; i <= SEGS; i++) {
        const t = i / SEGS;
        const p = out.clone().multiplyScalar(L * t).add(V(0, y + L * (Math.sin(pitch) * t - 0.32 * t * (1 - t) * k + 0.1 * t * t * k), 0));
        for (const a of ACROSS) {
          const w = a * W;
          pos.push(p.x + side.x * w, p.y + roll * w - Math.abs(a) ** 1.4 * W * 0.55, p.z + side.z * w);
          const n = out.clone().multiplyScalar(0.35 + 0.5 * t).addScaledVector(side, a * 0.55).add(V(0, 0.85, 0)).normalize();
          nrm.push(n.x, n.y, n.z);
          uv.push(a * 0.5 + 0.5, t);
          const shade = lerp(0.2, 1, smoothstep(0.05, 0.95, (L * t) / (reach * 1.05))) * (1 - 0.25 * Math.abs(a)) * light;
          col.push(shade * (1 + warm), shade, shade * (1 - warm));
        }
      }
      const n = ACROSS.length;
      for (let i = 0; i < SEGS; i++) {
        for (let a = 0; a < n - 1; a++) {
          const q = base + i * n + a;
          idx.push(q, q + n, q + 1, q + 1, q + n, q + n + 1);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [name, data, size] of [['position', pos, 3], ['normal', nrm, 3], ['uv', uv, 2], ['color', col, 3]]) g.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
  g.setIndex(idx);
  return g;
}

/** Grey, slightly crooked trunk with the broken stubs of dead lower branches. */
function trunkGeometry(rng) {
  const parts = [new THREE.CylinderGeometry(0.05, 0.62, MODEL_H, 14, 24).translate(0, MODEL_H / 2, 0)];
  for (let i = 0; i < 26; i++) {
    const len = 0.5 + rng() * 1.5, az = rng() * 6.28;
    parts.push(new THREE.CylinderGeometry(0.015, 0.05, len, 5).translate(0, len / 2, 0).rotateZ(-1.75 + rng() * 0.3).rotateY(az).translate(0, 2 + rng() * 9, 0));
  }
  const g = mergeGeometries(parts);
  const p = g.attributes.position, col = [];
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    // Root flare at the foot; furrowed grey bark, darkest inside the crown.
    const flare = 1 + 0.6 * Math.exp(-y / 0.5);
    p.setX(i, p.getX(i) * flare + 0.1 * Math.sin(y * 0.22));
    p.setZ(i, p.getZ(i) * flare);
    const k = (0.75 + rng() * 0.5) * lerp(1, 0.4, smoothstep(3, 12, y));
    col.push(0.082 * k, 0.062 * k, 0.047 * k);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Draws one fir's colour and surface directions into two textures. */
function takePictures(renderer, seed, spread) {
  const rng = mulberry32(seed);
  const material = (map) => new THREE.ShaderMaterial({
    uniforms: { map: { value: map }, uTextured: { value: map ? 1 : 0 }, uDirections: { value: 0 } },
    vertexColors: true,
    side: THREE.DoubleSide,
    vertexShader: `varying vec2 vUv; varying vec3 vN; varying vec3 vC;
      void main() { vUv = uv; vN = normal; vC = color.rgb; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform sampler2D map; uniform float uTextured, uDirections; varying vec2 vUv; varying vec3 vN; varying vec3 vC;
      void main() {
        vec4 t = mix(vec4(1.0), texture2D(map, vUv), uTextured);
        if (t.a < 0.38) discard;
        gl_FragColor = vec4(mix(t.rgb * vC, normalize(vN) * 0.5 + 0.5, uDirections), 1.0);
      }`,
  });
  const scene = new THREE.Scene();
  const boughs = new THREE.Mesh(boughGeometry(rng, spread), material(makeFoliageTextures('fir', 17).map));
  const trunk = new THREE.Mesh(trunkGeometry(rng), material(null));
  scene.add(boughs, trunk);
  const cam = new THREE.OrthographicCamera(-PICTURE_W / 2, PICTURE_W / 2, PICTURE_H - BASE, -BASE, -100, 100);
  cam.position.set(0, 0, 50);

  const prevTarget = renderer.getRenderTarget();
  const prevColor = renderer.getClearColor(new THREE.Color());
  const prevAlpha = renderer.getClearAlpha();
  const take = (directions) => {
    const rt = new THREE.WebGLRenderTarget(...PICTURE_PX, { type: directions ? THREE.UnsignedByteType : THREE.HalfFloatType, samples: 4 });
    rt.texture.generateMipmaps = true;
    rt.texture.minFilter = THREE.LinearMipmapLinearFilter;
    rt.texture.anisotropy = 4;
    for (const o of [boughs, trunk]) o.material.uniforms.uDirections.value = directions;
    renderer.setClearColor(0x000000, 0); // see "empty background" in the billboard shader
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(scene, cam);
    return rt.texture;
  };
  const pictures = { map: take(0), directions: take(1) };
  renderer.setRenderTarget(prevTarget);
  renderer.setClearColor(prevColor, prevAlpha);
  for (const o of [boughs, trunk]) { o.geometry.dispose(); o.material.dispose(); }
  return pictures;
}

function makeBillboardMaterial({ map, directions }, burnable = false) {
  const mat = new THREE.MeshStandardMaterial({ map, alphaTest: 0.4, roughness: 1 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uSnow: seasonUniforms.uSnow, uFoliageTint: seasonUniforms.uFoliageTint, uDirections: { value: directions } });
    if (burnable) Object.assign(shader.uniforms, { uFront: fireUniforms.uFront, uSource: fireUniforms.uSource });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vToCam;\nvarying float vMirror;\n${burnable ? 'uniform float uFront;\nuniform vec2 uSource;\nvarying float vBurn;' : ''}`)
      // Half the trees use the mirror image, so neighbours rarely match.
      .replace('#include <uv_vertex>', `#include <uv_vertex>
      vMirror = fract(dot(instanceMatrix[3].xz, vec2(0.37, 0.73))) < 0.5 ? -1.0 : 1.0;
      vMapUv.x = 0.5 + (vMapUv.x - 0.5) * vMirror;`)
      // Turn each quad about its vertical axis to face the camera, keeping the tree upright.
      .replace(
        '#include <project_vertex>',
        `vec3 iPos = instanceMatrix[3].xyz;
        vToCam = cameraPosition - iPos;
        vToCam.y = 0.0;
        vToCam = normalize(vToCam);
        vec3 wp = iPos + vec3(vToCam.z, 0.0, -vToCam.x) * transformed.x * length(instanceMatrix[0].xyz) + vec3(0.0, transformed.y * length(instanceMatrix[1].xyz), 0.0);
        vec4 mvPosition = viewMatrix * vec4(wp, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        ${burnable ? 'vBurn = clamp((uFront - distance(iPos.xz, uSource)) / 14.0, 0.0, 1.0);' : ''}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uSnow;\nuniform vec3 uFoliageTint;\nuniform sampler2D uDirections;\nvarying vec3 vToCam;\nvarying float vMirror;\n${burnable ? 'varying float vBurn;' : ''}\n${NOISE2}`)
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        // Empty background is black and transparent, so dividing by coverage
        // recovers the true colour at the edges instead of a dark halo.
        diffuseColor.rgb /= max(texture2D(map, vMapUv).a, 0.05);
        // Averaging in the smaller mip levels thins out the boughs; restore them.
        vec2 texel = fwidth(vMapUv) * vec2(${PICTURE_PX.map((n) => n.toFixed(1)).join(', ')});
        diffuseColor.a *= 1.0 + 0.3 * max(0.0, log2(max(texel.x, texel.y)));
        diffuseColor.rgb *= uFoliageTint;
        // Which way the foliage faces, in world space.
        vec4 toward = texture2D(uDirections, vMapUv);
        vec3 facing = toward.xyz / max(toward.a, 0.05) * 2.0 - 1.0;
        // The picture is too small for bark up close, so draw it here: ridges
        // running up the trunk (the only part redder than it is green).
        float bark = step(diffuseColor.g * 1.1, diffuseColor.r) * step(abs(vMapUv.x - 0.5), 0.06);
        float px = fwidth(vMapUv.y) * ${PICTURE_H.toFixed(1)}; // metres per pixel
        if (bark > 0.0 && px < 0.12) {
          vec2 at = vec2(atan(facing.x, max(facing.z, 0.05)) * 0.6 * vMirror + vToCam.x * 3.0, vMapUv.y * ${PICTURE_H.toFixed(1)});
          float ridge = abs(noise2(vec2(at.x * 19.0 + noise2(at * vec2(5.0, 2.2)) * 2.0, at.y * 1.5)) * 2.0 - 1.0);
          float split = abs(noise2(vec2(at.x * 43.0 + ridge * 2.0, at.y * 5.0) + 9.0) * 2.0 - 1.0);
          float flakes = noise2(at * vec2(48.0, 13.0));
          float tone = mix(0.5, 1.25, smoothstep(0.0, 0.5, ridge)) * mix(0.72, 1.08, smoothstep(0.0, 0.3, split)) * (0.72 + 0.56 * flakes);
          diffuseColor.rgb *= mix(tone, 1.0, smoothstep(0.02, 0.12, px)) * vec3(1.05, 0.97, 0.86);
        }
        facing = normalize(vec3(vToCam.z, 0.0, -vToCam.x) * facing.x * vMirror + vec3(0.0, facing.y, 0.0) + vToCam * facing.z);
        float snowy = uSnow <= 0.0 ? 0.0 : uSnow * smoothstep(0.55, 1.0, facing.y + (noise2(vMapUv * vec2(75.0, 260.0)) - 0.5) * 0.9)
          * smoothstep(0.01, 0.045, diffuseColor.g); // little reaches the dark inside of the crown
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.8, 0.83, 0.88), snowy * 0.85);
        ${burnable ? `// Ladder fuels: blacken as the front reaches them, then burn away.
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02), smoothstep(0.05, 0.5, vBurn));
        // Foliage burns away, leaving a thin charred snag (centre strip of the picture).
        bool snag = abs(vMapUv.x - 0.5) < 0.031 && vMapUv.y < 0.6;
        if (vBurn > 0.6 + (1.0 - vMapUv.y) * 0.3 && !snag) discard;` : ''}`,
      )
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(facing, 0.0)).xyz);')
      .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor *= 0.3; material.specularColorBlended *= 0.3; material.specularF90 *= 0.3;');
  };
  mat.customProgramCacheKey = () => `fir-billboard-${burnable}`;
  return mat;
}

/** One instanced mesh of fir quads. trees: [{ x, y?, z, h, wide?, tint? }] */
function firMesh(trees, material) {
  const quad = new THREE.PlaneGeometry(PICTURE_W, PICTURE_H).translate(0, PICTURE_H / 2 - BASE, 0);
  const mesh = new THREE.InstancedMesh(quad, material, trees.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
  trees.forEach(({ x, y = 0, z, h, wide = 1, tint = [1, 1, 1] }, i) => {
    const s = h / MODEL_H;
    mesh.setMatrixAt(i, m.compose(V(x, y, z), q, V(s * wide, s, s)));
    mesh.setColorAt(i, col.setRGB(...tint));
  });
  mesh.frustumCulled = false; // vertices are moved in the shader
  return mesh;
}

let pictures = null;

/**
 * Extra firs (young "ladder fuel" thickets for the fire simulation), reusing
 * the pictures taken by addForest(). trees: [{ x, z, h }]
 */
export function makeFirBillboards(trees, { burnable = false } = {}) {
  // Young trees are bushier for their height, and a little brighter.
  return firMesh(trees.map((t) => ({ ...t, wide: 1.5, tint: [1.1, 1.15, 1.0] })), makeBillboardMaterial(pictures[0], burnable));
}

/** The surrounding forest: tall firs out to ~1.3 km, with saplings beneath the nearer ones. */
export function addForest(scene, renderer) {
  const rng = mulberry32(99);
  const trees = [];
  // Keep the view from the default camera mostly open, and stop at the treeline.
  const allowed = (x, z) => !(z > 10 && Math.abs(x - z * 0.68) < 70 && Math.hypot(x, z) < 260) && terrainHeight(x, z) <= 520;
  let tries = 0;
  while (trees.length < 900 && tries++ < 20000) {
    const a = rng() * Math.PI * 2;
    const d = 55 + Math.pow(rng(), 1.15) * 1250;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (allowed(x, z)) trees.push({ x, z, h: 30 + rng() * 25, v: Math.floor(rng() * 3) });
  }
  // Fill in the slopes: evenly spread from the edge of the grove outward.
  const slopes = mulberry32(58);
  for (let n = 0; n < 9000; n++) {
    const a = slopes() * Math.PI * 2, d = Math.sqrt(0.035 + slopes() * 0.965) * 1300;
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    if (allowed(x, z)) trees.push({ x, z, h: 26 + slopes() * 24, v: Math.floor(slopes() * 3) });
  }
  const look = mulberry32(7);
  const near = trees.filter((t) => Math.hypot(t.x, t.z) < 320);
  for (const t of near) {
    for (let i = Math.floor(look() * 4); i > 0; i--) {
      const a = look() * 6.28, d = 2.5 + look() * 9;
      const x = t.x + Math.cos(a) * d, z = t.z + Math.sin(a) * d;
      if (allowed(x, z) && Math.hypot(x, z) > 50) trees.push({ x, z, h: 2.5 + look() ** 2 * 14, v: Math.floor(look() * 3), young: true });
    }
  }
  for (const t of trees) {
    const l = 0.8 + look() * 0.4, warm = look() * 0.14 - 0.04;
    t.y = terrainHeight(t.x, t.z) - (t.young ? 0.1 : 0.4);
    t.wide = (t.young ? 1.45 : 0.9) + look() * 0.35;
    t.tint = [l * (1 + warm), l, l * (1 - warm)];
  }
  // Drawn nearest first, so firs hidden behind others are rejected early.
  trees.sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z));
  pictures = [0.12, 0.135, 0.15].map((spread, i) => takePictures(renderer, 31 + i, spread));
  pictures.forEach((p, v) => scene.add(firMesh(trees.filter((t) => t.v === v), makeBillboardMaterial(p))));
  return trees.length;
}
