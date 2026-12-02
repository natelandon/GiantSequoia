import { clamp } from '../util.js';

// The sun follows the real solar path for Giant Forest's latitude (36.5° N).
// World axes: +x = east, -z = north, +y = up.
export const DEG = Math.PI / 180;
const LATITUDE = 36.56 * DEG;

/** Sun direction for a day of the year and local solar time (hours). Returns elevation (rad). */
export function sunDirection(dayOfYear, hour, out) {
  const decl = 23.44 * DEG * Math.sin((2 * Math.PI * (dayOfYear - 81)) / 365);
  const H = (hour - 12) * 15 * DEG;
  const sinEl = Math.sin(LATITUDE) * Math.sin(decl) + Math.cos(LATITUDE) * Math.cos(decl) * Math.cos(H);
  const el = Math.asin(clamp(sinEl, -1, 1));
  const cosAz = (Math.sin(decl) - Math.sin(el) * Math.sin(LATITUDE)) / (Math.cos(el) * Math.cos(LATITUDE));
  let az = Math.acos(clamp(cosAz, -1, 1));
  if (H > 0) az = 2 * Math.PI - az; // afternoon: sun in the west
  out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
  return el;
}
