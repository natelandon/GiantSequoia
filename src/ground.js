import * as THREE from 'three';
import { buildTerrainGeometry, TERRAIN_COLOR_GLSL } from './terrain.js';
import { fireUniforms } from './fireUniforms.js';
import { seasonUniforms } from './seasonUniforms.js';
import { NOISE2, RELIEF_NORMAL } from './glsl.js';
import { makeLitterTexture, LITTER_TILE } from './litterTexture.js';
import { FLOOR_MAP_HALF } from './floorLayout.js';
import { mulberry32 } from './util.js';

// ---------------------------------------------------------------------------
// The ground: a deep carpet of needles, sprigs and twigs, worn through to
// stony granite soil in places, with grassy patches. The far slopes are forest,
// then granite and snow (see terrain.js). The soil is the CC0 "Forest Ground
// 04" scan (Poly Haven); the litter is painted (litterTexture.js).
// ---------------------------------------------------------------------------

// Four noises for the price of one texture read. noises(p) is smooth like
// noise2; cellRandom(id) gives four random numbers for a whole-numbered cell.
const NOISE_PX = 256;
const FAST_NOISE = /* glsl */ `
uniform sampler2D uNoise;
vec4 cellRandom(vec2 id) { return textureLod(uNoise, (id + 0.5) / ${NOISE_PX}.0, 0.0); }
vec4 noises(vec2 p) {
  vec2 i = floor(p), f = p - i;
  return cellRandom(i + f * f * (3.0 - 2.0 * f));
}`;

function makeNoiseTexture() {
  const rng = mulberry32(99), data = new Uint8Array(NOISE_PX * NOISE_PX * 4).map(() => rng() * 256);
  const t = new THREE.DataTexture(data, NOISE_PX, NOISE_PX);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** @param {FloorLayout} layout  where the grass, rocks and logs are */
export function addGround(scene, layout) {
  const soil = new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}textures/ground_diff.jpg`);
  soil.wrapS = soil.wrapT = THREE.RepeatWrapping;
  soil.anisotropy = 8;
  soil.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshStandardMaterial({ map: soil, roughness: 0.95 });
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, fireUniforms, seasonUniforms, { uLitter: { value: makeLitterTexture() }, uFloorMap: { value: layout.makeMap() }, uNoise: { value: makeNoiseTexture() } });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGround;\nvarying float vHeight;\nvarying float vUpness;')
      // Terrain is built in world x/z: vGround = (x, -z) keeps the old plane convention.
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGround = vec2(position.x, -position.z);\nvHeight = position.y;\nvUpness = normal.y;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vGround;
        varying float vHeight;
        varying float vUpness;
        uniform float uFireOn, uFront, uBand, uAshAge, uFuel, uSnow, uWet;
        uniform vec3 uGroundTint, uFoliageTint;
        uniform vec2 uSource;
        uniform sampler2D uLitter, uFloorMap;
        ${NOISE2}
        ${FAST_NOISE}
        ${RELIEF_NORMAL}`)
      .replace(
        '#include <map_fragment>',
        `float groundH = 0.0, litterH = 0.5;
        if (dot(vGround, vGround) < 250000.0) { // beyond this it is all forest: see terrain.js
          vec2 g = vGround;
          float px = length(fwidth(g)); // metres per pixel
          vec4 patchy = noises(g * 0.32), small = noises(g * 1.2);
          // Two copies of the litter at different angles and sizes, mixed in
          // patches, so the repeat never shows.
          vec4 a = texture2D(uLitter, g / ${LITTER_TILE.toFixed(2)});
          vec4 b = texture2D(uLitter, mat2(0.819, 0.574, -0.574, 0.819) * g / ${(LITTER_TILE * 1.37).toFixed(2)} + 0.37);
          vec4 litter = mix(a, b, smoothstep(0.42, 0.58, patchy.r + (a.a - b.a) * 0.3));
          litterH = litter.a;
          vec3 earth = texture2D(map, g / 4.7).rgb;
          float broad = noises(g * 0.045).r * 0.6 + noises(g * 0.13 + 7.0).g * 0.4;
          float mid = noises(g * 0.5).b * 0.6 + small.r * 0.4;
          float fine = noises(g * 4.0).r;
          vec2 floorUv = vec2(g.x, -g.y) / ${(FLOOR_MAP_HALF * 2).toFixed(1)} + 0.5;
          // Ragged outlines for the grassy patches.
          vec2 ragged = floorUv + (patchy.gb - 0.5) * 0.034 + (small.gb - 0.5) * 0.012;
          vec2 spots = vec2(texture2D(uFloorMap, ragged).r, texture2D(uFloorMap, floorUv).g) * step(abs(floorUv.x - 0.5), 0.499) * step(abs(floorUv.y - 0.5), 0.499);

          // Litter is deepest under the big tree and thins to bare soil in patches.
          float deep = smoothstep(34.0, 10.0, length(g));
          float bare = smoothstep(0.55, 0.78, broad * 0.75 + mid * 0.3 + (0.5 - litter.a) * 0.35) * (1.0 - 0.85 * deep) * 0.85;
          vec3 duff = litter.rgb * mix(vec3(0.72, 0.69, 0.68), vec3(1.26, 1.23, 1.08), mid * 0.65 + broad * 0.35);
          duff *= vec3(0.93, 1.04, 0.95);
          duff = mix(duff, duff * vec3(1.08, 0.98, 0.86), deep);
          vec3 soilC = earth * mix(vec3(1.0, 0.86, 0.72), vec3(1.45, 1.27, 1.08), fine * 0.5 + mid * 0.5);
          diffuseColor.rgb = mix(duff, soilC, bare);
          // Short green growth between the grass tufts, and moss-dark damp hollows.
          float green = smoothstep(0.2, 0.95, spots.r * (0.35 + 0.8 * mid) - 0.05 + (fine - 0.5) * 0.35) * smoothstep(0.85, 0.4, litter.a);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.105, 0.125, 0.036) * (0.6 + 0.8 * fine) * uFoliageTint, green * 0.48);
          diffuseColor.rgb *= 1.0 - 0.6 * spots.g; // shade under rocks, logs and shrubs
          diffuseColor.rgb *= mix(0.75, 1.1, mix(litter.a, 0.55, bare)); // gaps between the needles are dark
          diffuseColor.rgb *= uGroundTint * (1.0 - 0.3 * uWet);
          // Relief: the litter itself, over low mounds and hollows. Whatever is
          // smaller than a pixel fades out instead of shimmering.
          groundH = mix(litter.a, 0.3 + 0.25 * fine, bare) * 0.007 * smoothstep(0.02, 0.004, px)
            + (px < 0.9 ? (noise2(g * 0.6) * 0.09 + noise2(g * 3.1) * 0.035) * smoothstep(0.9, 0.2, px) : 0.0);
        }`,
      )
      .replace('#include <normal_fragment_maps>', 'normal = reliefNormal(-vViewPosition, normal, groundH * (1.0 - 0.6 * uSnow));')
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.7, uWet);
        ${TERRAIN_COLOR_GLSL}
        if (uSnow > 0.001) {
          vec2 sp = vec2(vGround.x, -vGround.y);
          float drift = noise2(sp * 0.06) * 0.55 + noise2(sp * 0.5) * 0.3 + noise2(sp * 3.0) * 0.15;
          float cover = smoothstep(1.0 - uSnow, 1.12 - uSnow, drift + uSnow * 0.25);
          // "Tree well": less snow right around the giant's trunk.
          cover *= mix(0.15, 1.0, smoothstep(6.0, 13.0, length(sp)));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.88, 0.92) * (0.92 + 0.08 * drift), cover);
          roughnessFactor = mix(roughnessFactor, 0.85, cover);
        }
        if (uFireOn > 0.5) {
          vec2 wp = vec2(vGround.x, -vGround.y);      // ground plane local -> world xz
          float since = uFront - distance(wp, uSource); // metres since the front passed
          float area = smoothstep(112.0, 96.0, length(wp)); // fire is simulated near the tree
          float burnt = smoothstep(0.0, 3.0, since) * area;
          float n = noise2(wp * 0.35) * 0.6 + noise2(wp * 1.7) * 0.4;
          // Thick unburned litter (decades of fuel) before a megafire.
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.7, 0.55, 0.4), uFuel * (1.0 - burnt) * area);
          vec3 charC = vec3(0.026, 0.021, 0.016) * (0.6 + 0.8 * n);
          vec3 ashC = vec3(0.17, 0.125, 0.08) * (0.55 + 0.7 * n) * (0.45 + 1.1 * litterH); // warm grey-brown ash, char showing through
          float weather = clamp(uAshAge * 0.8 + smoothstep(0.0, 70.0, since) * 0.25, 0.0, 0.85) * smoothstep(0.25, 0.6, n + 0.2);
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(charC, ashC, weather), burnt);
          // Glowing embers just behind the front.
          float ember = burnt * (1.0 - smoothstep(0.0, uBand * 0.8, since)) * smoothstep(0.6, 0.85, n);
          totalEmissiveRadiance += vec3(1.0, 0.3, 0.05) * ember * 1.6;
          // Ash and char are matte: no sky sheen.
          roughnessFactor = mix(roughnessFactor, 1.0, burnt);
        }`,
      )
      // Loose litter has almost no sheen (wet spring ground keeps some).
      .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
        {
          float sheen = mix(0.3, 0.5, uWet);
          material.specularColor *= sheen; material.specularColorBlended *= sheen; material.specularF90 *= sheen;
        }`);
  };
  // Sierra Nevada terrain: flat around the tree, hills, then granite peaks.
  const ground = new THREE.Mesh(buildTerrainGeometry(), mat);
  ground.receiveShadow = true;
  ground.renderOrder = 1; // after the trees, so ground hidden behind them is never shaded
  // Deeper soil, seen when the ground turns see-through to show the roots.
  const subsoil = new THREE.Mesh(new THREE.CircleGeometry(1500, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x9c7a58 }));
  subsoil.position.y = -9;
  subsoil.visible = false;
  ground.userData.subsoil = subsoil;
  ground.add(subsoil);
  scene.add(ground);
  return ground;
}
