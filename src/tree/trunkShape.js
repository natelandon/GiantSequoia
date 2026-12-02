import * as THREE from 'three';
import { noise3, smoothstep, lerp } from '../util.js';

// Modelled loosely on the General Sherman Tree (Sequoia National Park):
// 83.8 m tall, ~11 m across at the flared base, ~7.7 m at chest height,
// ~5.3 m at 18 m up. Units are metres.
export const TREE_HEIGHT = 84;
export const REFERENCE_AGE = 2200;

// [height, radius] measured from the trunk axis.
export const PROFILE = [
  [0, 5.8], [0.6, 5.0], [1.4, 3.9], [3, 3.45], [8, 3.05], [18, 2.65],
  [35, 2.35], [55, 2.0], [66, 1.6], [74, 1.1], [80, 0.6], [84, 0.1],
];

export function trunkRadiusAt(y) {
  if (y <= 0) return PROFILE[0][1];
  for (let i = 1; i < PROFILE.length; i++) {
    const [y1, r1] = PROFILE[i];
    const [y0, r0] = PROFILE[i - 1];
    if (y <= y1) return lerp(r0, r1, (y - y0) / (y1 - y0));
  }
  return PROFILE[PROFILE.length - 1][1];
}

// The trunk wanders very slightly instead of being perfectly straight.
export function trunkCenter(y) {
  return new THREE.Vector3(0.4 * Math.sin(y * 0.03), y, 0.3 * Math.sin(y * 0.021 + 1) - 0.3 * Math.sin(1));
}

// The fire scar ("cat face") faces +Z, toward the default camera.
const SCAR_ANGLE = Math.PI / 2;
const SCAR_HEIGHT = 13;

/** Signed smallest difference between two angles, in -PI..PI. */
function angleDiff(a, b) {
  let d = a - b;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Exact trunk surface: distance from the trunk axis at angle th (radians,
 * x = cos, z = sin) and height y, plus the fire-scar amount there. Shared by
 * the mesh builder and by animals that climb the bark.
 */
export function trunkSurface(th, y) {
  const r0 = trunkRadiusAt(y);
  const cx = Math.cos(th), sz = Math.sin(th);
  const butt = Math.exp(-y / 4.5);
  const burl = Math.exp(-y / 6);
  // Buttress lobes near the ground, shallow fluting higher up.
  let f = butt * (0.15 * Math.sin(5 * th + 0.7) + 0.09 * Math.sin(9 * th + 2.1));
  // Lumpy burls and swellings around the base (very visible on General Sherman).
  f += burl * (0.16 * noise3(cx * 1.7 + 5, y * 0.38, sz * 1.7) + 0.07 * noise3(cx * 4.5, y * 1.1, sz * 4.5));
  f += 0.03 * Math.sin(17 * th + y * 0.05) + 0.045 * noise3(cx * 2.5, y * 0.12, sz * 2.5);
  f += 0.012 * noise3(cx * 14, y * 0.6, sz * 14); // fine ridging
  // Fire scar: a blackened hollow on one side of the base.
  const scarW = 0.75 * Math.pow(Math.max(0, 1 - y / SCAR_HEIGHT), 0.7);
  let s = 0;
  if (scarW > 0) {
    const d = Math.abs(angleDiff(th, SCAR_ANGLE));
    s = smoothstep(scarW, scarW * 0.7, d) * smoothstep(SCAR_HEIGHT, SCAR_HEIGHT - 2, y);
  }
  return { r: r0 * (1 + f) * (1 - 0.14 * s), scar: s };
}

/** World-space point on the bark surface (main tree at full size), lifted `out` metres off it. */
export function trunkSurfacePoint(th, y, out = 0, target = new THREE.Vector3()) {
  const c = trunkCenter(y);
  const r = trunkSurface(th, y).r + out;
  return target.set(c.x + Math.cos(th) * r, y, c.z + Math.sin(th) * r);
}

// Approximate growth curves. Height levels off after a few centuries;
// the trunk keeps thickening for the tree's whole life.
const saturating = (age, scale) => 1 - Math.exp(-age / scale);

export function heightAtAge(age) {
  return (TREE_HEIGHT * saturating(age, 220)) / saturating(REFERENCE_AGE, 220);
}
export function widthFactorAtAge(age) {
  return saturating(age, 1600) / saturating(REFERENCE_AGE, 1600);
}
