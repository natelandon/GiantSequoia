import * as THREE from 'three';
import { noise3, smoothstep } from './util.js';

// ---------------------------------------------------------------------------
// Sierra Nevada terrain around the grove.
//
// Giant sequoias grow on the western slope of the Sierra Nevada at about
// 1,400–2,150 m, in a landscape of forested ridges below granite peaks. The
// ground is flat within ~110 m of the tree (the fire, roots, seedlings and
// props all live there), rolls into forested hills beyond, and rises to a
// granite range with snowfields 1–3 km away. The high crest sits behind the
// grove as seen from the default view, so it fills the background.
//
// World axes: +x east, -z north, +y up (metres).
// ---------------------------------------------------------------------------

export const FLAT_RADIUS = 110;
export const WORLD_RADIUS = 3600;
const BEHIND = new THREE.Vector2(-0.7, -0.7).normalize(); // away from the default camera

function fbm(x, z, octaves = 4) {
  let v = 0, a = 0.5, f = 1;
  for (let i = 0; i < octaves; i++) {
    v += a * noise3(x * f, 0.37 * i, z * f);
    f *= 2.03;
    a *= 0.5;
  }
  return v; // about -1..1
}

/** Ridged noise for sharp granite crests: 0..1, peaks along ridge lines. */
function ridged(x, z) {
  let v = 0, a = 0.55, f = 1;
  for (let i = 0; i < 4; i++) {
    const n = 1 - Math.abs(noise3(x * f, 5.1 + i, z * f));
    v += a * n * n;
    f *= 2.1;
    a *= 0.5;
  }
  return v;
}

/** Ground height (m) at world x, z. */
export function terrainHeight(x, z) {
  const d = Math.hypot(x, z);
  if (d <= FLAT_RADIUS) return 0;
  const behind = Math.max(0, (x * BEHIND.x + z * BEHIND.y) / d); // 0 in front .. 1 behind
  // Rolling, forested hills (gentler on the camera side so they don't block the view).
  const hills = smoothstep(FLAT_RADIUS, 420, d) * (14 + 30 * fbm(x * 0.004, z * 0.004)) * (0.35 + 0.65 * behind);
  // A long rise toward the crest behind the grove.
  const rise = smoothstep(300, 1600, d) * behind * 260;
  // The granite range: ridged peaks, highest behind, lower foothills elsewhere.
  const range = smoothstep(1000, 2600, d) * (260 + 700 * behind) * (0.55 + 0.6 * ridged(x * 0.0011, z * 0.0011));
  return Math.max(0, hills + rise + range);
}

/**
 * Polar grid: dense near the tree, coarse far away (rings spaced by a power
 * curve), so the whole 3.6 km world costs ~42k triangles.
 */
export function buildTerrainGeometry({ rings = 110, segments = 192 } = {}) {
  const pos = [], uv = [], idx = [];
  const UV_SCALE = 1 / 1800; // keeps the forest-floor texture at its previous scale
  pos.push(0, 0, 0);
  uv.push(0.5, 0.5);
  for (let i = 1; i <= rings; i++) {
    const r = WORLD_RADIUS * Math.pow(i / rings, 2.2);
    for (let j = 0; j < segments; j++) {
      const a = (j / segments) * Math.PI * 2;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      pos.push(x, terrainHeight(x, z), z);
      uv.push(0.5 + x * UV_SCALE, 0.5 - z * UV_SCALE);
    }
  }
  for (let j = 0; j < segments; j++) idx.push(0, 1 + ((j + 1) % segments), 1 + j);
  for (let i = 1; i < rings; i++) {
    const a0 = 1 + (i - 1) * segments, a1 = 1 + i * segments;
    for (let j = 0; j < segments; j++) {
      const j1 = (j + 1) % segments;
      idx.push(a0 + j, a0 + j1, a1 + j, a1 + j, a0 + j1, a1 + j1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Ground-shader GLSL: forest, granite and snow on the far slopes by height. */
export const TERRAIN_COLOR_GLSL = `
{
  float dist = length(vGround);
  if (dist > 125.0) {
  float n = noises(vGround * 0.01).r * 0.6 + noises(vGround * 0.05).g * 0.4;
  float far = smoothstep(190.0, 420.0, dist + (n - 0.5) * 120.0); // forest floor gives way to forested slopes
  // Montane conifer forest clothes the hills and lower mountainsides.
  // Seen from here it is a carpet of pointed crowns: one lit, shaded cone per cell.
  vec2 cell = vGround / 11.0, id = floor(cell), at = cell - id;
  float crown = 0.0, tone = 0.5, lit = 0.0;
  float near = smoothstep(7.0, 2.0, length(fwidth(vGround)) * 0.5); // too small to see: use the average
  if (near > 0.0 && far > 0.0) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = vec2(float(x), float(y));
    vec4 r = cellRandom(id + c);
    float size = r.z;
    vec2 d = c + 0.15 + 0.7 * r.xy - at;
    float h = 1.0 - length(d) / (0.55 + 0.4 * size);
    if (h > crown) { crown = h; tone = size; lit = clamp(dot(normalize(d + 1e-4), vec2(0.93, -0.37)) * 0.5 + 0.5, 0.0, 1.0); }
  }
  float shade = mix(0.72, (0.45 + 0.5 * crown) * (0.65 + 0.6 * lit), near);
  vec3 forest = mix(vec3(0.050, 0.075, 0.040), vec3(0.082, 0.105, 0.052), mix(0.5, tone, near)) * shade * (0.8 + 0.6 * n);
  diffuseColor.rgb = mix(diffuseColor.rgb, forest, far);
  // Bare granite above treeline, and on steep faces.
  float rock = smoothstep(420.0, 620.0, vHeight + n * 90.0) + smoothstep(0.75, 0.55, vUpness) * far;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.46, 0.45, 0.43) * (0.8 + 0.4 * n), clamp(rock, 0.0, 1.0) * far);
  // Lingering snowfields on the high crest (more in winter).
  float snowLine = mix(760.0, 380.0, uSnow);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.94, 0.96), smoothstep(snowLine, snowLine + 90.0, vHeight + n * 120.0) * far);
  roughnessFactor = mix(roughnessFactor, 0.9, far);
  }
}`;
