import * as THREE from 'three';
import { mulberry32, clamp } from './util.js';
import { fireUniforms } from './fireUniforms.js';
import { seasonUniforms, SNOW_ON_TOP_GLSL } from './seasonUniforms.js';
import { FoliageTextureFactory, ALPHA_TEST } from './foliage/FoliageTextureFactory.js';

// Shared uniforms so every foliage material sways and glows together.
export const foliageUniforms = {
  uTime: { value: 0 },
  uSunDirView: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Color(1.0, 0.92, 0.75) },
  uWind: { value: 1 },
};

const textureFactory = new FoliageTextureFactory();

/** Returns { map, normalMap } for 'sequoia', 'fir', 'whitethorn' or 'manzanita' foliage (cached per kind and seed). */
export function makeFoliageTextures(kind = 'sequoia', seed = 3) {
  return textureFactory.get(kind, seed);
}

// ---------------------------------------------------------------------------
// Clump geometry: many small cards on the surface of an ellipsoid, each
// facing outward with a random roll. Normals point out from the clump
// centre (the "fluffy tree" technique), so a clump shades like a soft
// volume rather than as flat paper, and a vertex-colour term darkens the
// underside and core (cheap self-shadowing / ambient occlusion).
// ---------------------------------------------------------------------------
const geoCache = new Map();
export function makeClumpGeometry(cards = 28, seed = 1) {
  const key = `${cards}-${seed}`;
  if (geoCache.has(key)) return geoCache.get(key);
  const rng = mulberry32(seed);
  const pos = [], nrm = [], uv = [], col = [], idx = [];
  const zAxis = new THREE.Vector3(0, 0, 1);
  const q = new THREE.Quaternion(), roll = new THREE.Quaternion();
  const corners = [[-0.5, -0.5, 0, 0], [0.5, -0.5, 1, 0], [0.5, 0.5, 1, 1], [-0.5, 0.5, 0, 1]];
  for (let k = 0; k < cards; k++) {
    // Points spread over the sphere, biased upward (foliage grows to the light).
    const yv = Math.min(1, -0.55 + rng() * 1.55);
    const th = rng() * Math.PI * 2;
    const rxz = Math.sqrt(Math.max(0, 1 - yv * yv));
    const dir = new THREE.Vector3(Math.cos(th) * rxz, yv, Math.sin(th) * rxz).normalize();
    const center = dir.clone().multiplyScalar(0.35 + rng() * 0.35);
    // Card faces outward but tilted, so clumps don't look like spiky balls.
    const facing = dir.clone().lerp(new THREE.Vector3(rng() - 0.5, rng() - 0.5, rng() - 0.5), 0.45).normalize();
    q.setFromUnitVectors(zAxis, facing);
    roll.setFromAxisAngle(facing, rng() * Math.PI * 2);
    q.premultiply(roll);
    // Fewer cards -> larger cards, so clumps keep the same coverage.
    const size = (0.75 + rng() * 0.5) * Math.sqrt(28 / cards) * 0.85;
    const flip = rng() < 0.5;
    const base = pos.length / 3;
    for (const [cx, cy, u, v] of corners) {
      const p = new THREE.Vector3(cx * size, cy * size, 0).applyQuaternion(q).add(center);
      pos.push(p.x, p.y, p.z);
      const n = p.clone().add(new THREE.Vector3(0, 0.25, 0)).normalize();
      nrm.push(n.x, n.y, n.z);
      uv.push(flip ? 1 - u : u, v);
      // Darker toward the core and underside.
      const ao = clamp(0.3 + p.length() * 0.5 + p.y * 0.34, 0.2, 1.1);
      col.push(ao, ao, ao);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  // No tangent attribute: three.js derives tangents for the normal map from
  // screen-space UV derivatives, which works for arbitrarily oriented cards.
  geoCache.set(key, g);
  return g;
}

// ---------------------------------------------------------------------------
// Material: MeshStandardMaterial plus
//  - light transmitted through backlit leaves (warm glow when looking toward the sun)
//  - wrap lighting on the spherical normals so shaded sides aren't dead black
//  - gentle wind sway, stronger at the clump's outer edge
//  - optional crown-fire burn (main tree only)
// ---------------------------------------------------------------------------

// Crown fire climbs from the lower crown upward; each clump goes
// green -> scorched orange-brown -> charred -> consumed.
const CROWN_BURN_GLSL = /* glsl */ `{
  float local = clamp(uCrownBurn * 1.9 - (vBurnH - 38.0) / 47.0 * 0.55 - vBurnSeed * 0.45, 0.0, 1.0);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.40, 0.19, 0.06), smoothstep(0.0, 0.35, local));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.025), smoothstep(0.55, 0.85, local));
  if (local > 0.9) discard;
}`;

export function makeFoliageMaterial({ map, normalMap }, { translucency = 0.8, sway = 1, detail = true, burnable = false } = {}) {
  const mat = new THREE.MeshStandardMaterial({
    map,
    // Normal map only for near, high-detail foliage (costly on distant trees).
    normalMap: detail ? normalMap : null,
    normalScale: new THREE.Vector2(0.8, 0.8),
    alphaTest: ALPHA_TEST,
    side: THREE.DoubleSide,
    vertexColors: true,
    roughness: 0.92,
    metalness: 0,
  });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, foliageUniforms, { uTranslucency: { value: translucency }, uSway: { value: sway } });
    if (burnable) shader.uniforms.uCrownBurn = fireUniforms.uCrownBurn;
    Object.assign(shader.uniforms, { uSnow: seasonUniforms.uSnow, uFoliageTint: seasonUniforms.uFoliageTint });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uWind;\nuniform float uSway;' + (burnable ? '\nvarying float vBurnSeed;\nvarying float vBurnH;' : ''))
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 iPos = instanceMatrix[3].xyz;
        #else
          vec3 iPos = vec3(0.0);
        #endif
        float edge = length(position);
        float ph = dot(iPos, vec3(0.13, 0.07, 0.11));
        float gust = 0.6 + 0.4 * sin(uTime * 0.35 + iPos.x * 0.02);
        transformed.x += sin(uTime * 1.6 + ph + position.y * 2.0) * 0.035 * edge * gust * uWind * uSway;
        transformed.z += cos(uTime * 1.25 + ph * 1.3 + position.x * 2.0) * 0.03 * edge * gust * uWind * uSway;
        transformed.y += sin(uTime * 2.1 + ph * 0.7) * 0.012 * edge * uWind * uSway;
        ${burnable ? 'vBurnSeed = fract(sin(dot(iPos, vec3(12.9898, 78.233, 37.719))) * 43758.5453); vBurnH = iPos.y;' : ''}`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        '#include <common>\nuniform vec3 uSunDirView;\nuniform vec3 uSunColor;\nuniform float uTranslucency;\nuniform float uSnow;\nuniform vec3 uFoliageTint;' +
          (burnable ? '\nuniform float uCrownBurn;\nvarying float vBurnSeed;\nvarying float vBurnH;' : ''),
      )
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + SNOW_ON_TOP_GLSL('0.8'))
      // Season tint after any crown-fire colouring.
      .replace('#include <map_fragment>', `#include <map_fragment>\n${burnable ? CROWN_BURN_GLSL : ''}\ndiffuseColor.rgb *= uFoliageTint;`)
      .replace(
        '#include <opaque_fragment>',
        `{
          vec3 V = normalize(vViewPosition);
          // Transmission: strongest when looking toward the sun through the leaves.
          float back = pow(clamp(dot(-V, uSunDirView), 0.0, 1.0), 3.0);
          // Thin outer leaves transmit more than the dense core (vertex AO ~ depth).
          float thin = smoothstep(0.5, 1.0, vColor.r);
          outgoingLight += diffuseColor.rgb * uSunColor * back * uTranslucency * (0.35 + 0.65 * thin);
          // Wrap term: soft skylight on the side facing away from the sun.
          float wrap = clamp(dot(normal, uSunDirView) * 0.5 + 0.5, 0.0, 1.0);
          outgoingLight += diffuseColor.rgb * vec3(0.05, 0.07, 0.06) * wrap;
        }
        #include <opaque_fragment>`,
      );
  };
  // Translucency and sway are uniforms; only `burnable` changes the shader code (`detail` changes defines itself).
  mat.customProgramCacheKey = () => `foliage-${burnable}`;
  return mat;
}

// Depth material so foliage casts leafy (not square) shadows.
const depthCache = new Map();
export function makeFoliageDepthMaterial(map) {
  if (!depthCache.has(map)) {
    depthCache.set(map, new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map, alphaTest: ALPHA_TEST }));
  }
  return depthCache.get(map);
}

/**
 * items: [{ p: Vector3, s: number, sy?: number, tint?: number }]
 * Builds an InstancedMesh of foliage clumps with natural colour variation.
 */
export function makeFoliageMesh(items, { textures, material, rng, cards = 30, hue = [0.17, 0.28], light = [0.92, 1.4], sat = 0.35, shadows = true }) {
  const geo = makeClumpGeometry(cards, cards);
  const mesh = new THREE.InstancedMesh(geo, material, items.length);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), col = new THREE.Color();
  const white = new THREE.Color(1, 1, 1);
  items.forEach((it, i) => {
    e.set((rng() - 0.5) * 0.3, rng() * Math.PI * 2, (rng() - 0.5) * 0.3);
    q.setFromEuler(e);
    m.compose(it.p, q, new THREE.Vector3(it.s, it.s * (it.sy ?? 0.75), it.s));
    mesh.setMatrixAt(i, m);
    const l = (light[0] + rng() * (light[1] - light[0])) * (it.tint ?? 1);
    // Mostly neutral (the texture carries the colour), nudged yellow-green or blue-green.
    col.setHSL(hue[0] + rng() * (hue[1] - hue[0]), sat, 0.5).lerp(white, 0.6).multiplyScalar(l);
    mesh.setColorAt(i, col);
  });
  mesh.castShadow = shadows;
  mesh.receiveShadow = shadows;
  mesh.customDepthMaterial = makeFoliageDepthMaterial(textures.map);
  return mesh;
}
