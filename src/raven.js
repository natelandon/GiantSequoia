import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loft, curve1, sweep, featherOn, featherCoat, featherMaterial, pushSRGB, wingbeat } from './animalKit.js';
import { smoothstep, lerp } from './util.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const deg = THREE.MathUtils.degToRad;

// Near-black, matte plumage: a sheen would catch the bright sky and turn the
// bird pale, which hides it. The flight feathers are a shade greyer than the
// coverts, as in backlit photos.
const COVERT = [0.075, 0.075, 0.085];
const FLIGHT = [0.135, 0.135, 0.145];
const HORN = [0.09, 0.09, 0.095];

const SHOULDER = V(0.042, 0.022, 0.085);
const WRIST = V(0.2, 0.004, 0.036); // from the shoulder

/** Feather colour: darker at the root, with a thin pale edge. */
const vane = (base) => (s, e) => base.map((v) => v * (0.75 + 0.35 * s) + 0.04 * Math.abs(e) ** 3);

/**
 * One flight feather from `root`, pointing `angle` radians out from straight
 * back, `len` long and `width` wide. The outer half narrows when `fingered`,
 * which opens the slots of the wingtip.
 */
function flightFeather({ root, angle, len, width, fingered = 0, droop = 0, color = FLIGHT }) {
  const d = V(Math.sin(angle), 0, -Math.cos(angle)), across = V(Math.cos(angle), 0, Math.sin(angle));
  return featherOn(
    (u, v, lift) => {
      const s = u / len;
      const narrow = lerp(1, 0.56, fingered * smoothstep(0.42, 0.62, s));
      // Blades bow: tips bend up under the bird's weight, edges curl down.
      return root.clone().addScaledVector(d, u).addScaledVector(across, v * narrow - 0.012 * s * s).add(V(0, lift + droop * s * s - 6 * v * v, 0));
    },
    { u0: 0, u1: len, v: 0, width, lift: [0, 0.0006], rows: 9, point: 5, shaft: 1.5, color: vane(color) },
  );
}

/** Arm and hand of the bird's left wing (+x). Origins: shoulder and wrist. */
function wingGeometry() {
  const arm = [], hand = [];
  // Muscled leading edge, thickest at the elbow, thinning to the hand.
  arm.push(sweep({ points: [V(-0.03, -0.004, -0.02), V(0.05, 0.004, 0.0), V(0.13, 0.006, 0.016), WRIST.clone()], rows: 18, radial: 14, side: V(0, 0, 1), ring: (t) => [lerp(0.044, 0.019, t), lerp(0.0135, 0.0065, t)], color: COVERT }));
  hand.push(sweep({ points: [V(-0.01, 0, 0), V(0.05, 0.001, 0.006), V(0.105, 0.002, -0.004)], rows: 10, radial: 12, side: V(0, 0, 1), ring: (t) => [lerp(0.019, 0.004, t), lerp(0.0075, 0.002, t)], color: COVERT }));
  // Secondaries and tertials close the gap between the body and the wrist.
  for (let k = 0; k < 13; k++) {
    const f = k / 12;
    arm.push(flightFeather({ root: V(lerp(-0.012, WRIST.x - 0.004, f), 0.0012 * k - 0.004, lerp(-0.014, WRIST.z - 0.012, f)), angle: lerp(-0.05, 0.17, f), len: lerp(0.155, 0.196, Math.sin(f * 2.2)), width: 0.047 }));
  }
  // Primaries P1 (inner) to P10: from pointing back to pointing outward.
  const lengths = [0.215, 0.23, 0.25, 0.277, 0.312, 0.342, 0.358, 0.352, 0.318, 0.235];
  lengths.forEach((len, k) => {
    const f = k / 9;
    hand.push(flightFeather({ root: V(lerp(0.0, 0.085, f), 0.0012 * k - 0.002, lerp(-0.01, 0.0, f)), angle: lerp(deg(13), deg(86), f ** 0.94), len, width: lerp(0.047, 0.036, f), fingered: smoothstep(3.5, 5.5, k), droop: 0.05 * smoothstep(3, 8, k) }));
  });
  // Coverts, above and below: greater (longest), median, lesser.
  for (const y of [1, -1]) {
    for (const [z, len, count, lift] of [[-0.018, 0.088, 15, 0.009], [0.002, 0.058, 17, 0.0135], [0.02, 0.04, 18, 0.016]]) {
      for (let k = 0; k < count; k++) {
        const f = (k + 0.5) / count;
        const at = V(lerp(-0.02, WRIST.x + 0.004, f), 0, lerp(-0.02, WRIST.z, f) + z * lerp(1, 0.6, f));
        const thick = lerp(1, 0.55, f) * y;
        arm.push(featherOn((u, v, l) => V(at.x + v + u * 0.08, (lift * (1 - 0.55 * (u / len)) + l) * thick, at.z - u), { u0: 0, u1: len * lerp(1, 0.85, f), v: 0, width: 0.03, lift: [0, 0.0015], rows: 4, point: 3.5, color: vane(COVERT) }));
      }
    }
    for (const [len, lift] of [[0.1, 0.004], [0.06, 0.0075]]) {
      for (let k = 0; k < 9; k++) {
        const f = k / 8, angle = lerp(deg(10), deg(80), f);
        const at = V(lerp(-0.005, 0.085, f), 0, lerp(0.002, 0.006, f));
        const d = V(Math.sin(angle), 0, -Math.cos(angle)), across = V(Math.cos(angle), 0, Math.sin(angle));
        hand.push(featherOn((u, v, l) => at.clone().addScaledVector(d, u).addScaledVector(across, v).setY((lift * (1 - 0.5 * (u / len)) + l) * y * lerp(1, 0.6, f)), { u0: 0, u1: len, v: 0, width: 0.026, lift: [0, 0.001], rows: 4, point: 3.5, color: vane(COVERT) }));
      }
    }
  }
  return { arm: mergeGeometries(arm), hand: mergeGeometries(hand) };
}

function bodyGeometry() {
  const parts = [];
  const R = curve1([[0, 0.022], [0.16, 0.046], [0.4, 0.063], [0.58, 0.06], [0.7, 0.045], [0.79, 0.04], [0.88, 0.0375], [0.95, 0.029], [1, 0.012]]);
  const body = loft({
    spine: [V(0, 0.002, -0.17), V(0, -0.002, -0.06), V(0, 0.002, 0.06), V(0, 0.014, 0.15), V(0, 0.018, 0.2), V(0, 0.014, 0.236)],
    rows: 40, radial: 24,
    radius: (t, a) => [R(t), R(t) * (Math.cos(a) < 0 ? 1.0 + 0.12 * smoothstep(0.62, 0.74, t) * smoothstep(0.92, 0.82, t) : 0.9)], // shaggy, deep throat
    color: () => COVERT.map((v) => v * 0.8),
  });
  for (const name of ['aFurLen', 'aComb', 'aFrost']) body.geometry.deleteAttribute(name);
  parts.push(body.geometry);
  parts.push(...featherCoat(body, {
    rows: 20, around: 22,
    // Long, pointed hackles under the throat; small neat feathers elsewhere.
    place: (t, a) => {
      if (t > 0.96) return null;
      const throat = Math.cos(a) < -0.3 && t > 0.68 && t < 0.9;
      return { len: throat ? 0.13 : lerp(0.12, 0.05, smoothstep(0.55, 0.9, t)), width: throat ? 0.3 : 0.42, color: COVERT, lift: throat ? 0.007 : 0.0025 };
    },
  }));
  // Wedge-shaped tail: 12 feathers, longest in the middle, fanned to steer.
  for (let k = 5; k >= 0; k--) {
    for (const side of [-1, 1]) {
      const f = side * (k + 0.5) / 5.5;
      parts.push(flightFeather({ root: V(f * 0.014, 0.004 - k * 0.0012, -0.135), angle: f * deg(27), len: 0.232 - Math.abs(f) * 0.052, width: 0.046, color: FLIGHT }));
    }
  }
  return mergeGeometries(parts);
}

/** Heavy arched bill with nasal bristles, eyes, and the feet tucked under the tail. */
function bareGeometry() {
  const parts = [];
  const half = (sign) => sweep({
    points: sign > 0 ? [V(0, 0.0185, 0.222), V(0, 0.0185, 0.258), V(0, 0.0125, 0.288), V(0, 0.004, 0.3025)] : [V(0, 0.0135, 0.222), V(0, 0.013, 0.258), V(0, 0.0085, 0.293)],
    rows: 16, radial: 14,
    ring: (t, a) => {
      const r = sign > 0 ? Math.sqrt(1 - t * 0.97) : 1 - 0.85 * t;
      return [0.0105 * r, (Math.cos(a) * sign > 0 ? 0.0125 : 0.005) * r];
    },
    color: HORN,
  });
  parts.push(half(1), half(-1));
  for (const side of [-1, 1]) {
    // Bristles over the nostril.
    for (let k = 0; k < 6; k++) {
      const y = 0.017 + k * 0.0028;
      parts.push(sweep({ points: [V(side * 0.009, y, 0.222), V(side * 0.0115, y + 0.0015, 0.238), V(side * 0.0095, y - 0.0005, 0.256)], rows: 5, radial: 5, ring: (t) => [0.0018 * (1 - 0.9 * t), 0.0018 * (1 - 0.9 * t)], color: COVERT }));
    }
    const eye = new THREE.SphereGeometry(0.0062, 14, 10).scale(0.6, 1, 1).translate(side * 0.0308, 0.025, 0.209);
    const col = [];
    for (let i = 0; i < eye.attributes.position.count; i++) pushSRGB(col, [0.05, 0.035, 0.025]);
    eye.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    parts.push(eye);
    // Feet drawn up in flight, toes loosely closed.
    parts.push(sweep({ points: [V(side * 0.02, -0.04, -0.07), V(side * 0.021, -0.052, -0.105), V(side * 0.021, -0.045, -0.135)], rows: 8, radial: 8, ring: () => [0.0042, 0.0045], color: HORN }));
    for (const a of [-0.5, 0, 0.5, 2.6]) {
      const d = V(Math.sin(a), 0, -Math.cos(a)), base = V(side * 0.021, -0.046, -0.134);
      const at = (s, y) => base.clone().addScaledVector(d, s).add(V(0, y, 0));
      parts.push(sweep({ points: [at(0, 0), at(0.02, -0.004), at(0.034, -0.013), at(0.033, -0.024)], rows: 9, radial: 7, side: V(Math.cos(a), 0, Math.sin(a)), ring: (t) => { const r = 0.0034 * (1 - 0.85 * smoothstep(0.55, 1, t)); return [r, r]; }, color: HORN }));
    }
  }
  return mergeGeometries(parts);
}

/** Built once and shared by every raven in the flock. */
let shared = null;
function ravenParts() {
  if (shared) return shared;
  const wing = wingGeometry();
  // The right wing is the left one mirrored; flip the winding to match.
  const mirror = (g) => {
    const m = g.clone().scale(-1, 1, 1), i = m.index.array;
    for (let k = 0; k < i.length; k += 3) [i[k + 1], i[k + 2]] = [i[k + 2], i[k + 1]];
    return m;
  };
  shared = {
    body: bodyGeometry(), bare: bareGeometry(),
    arm: { 1: wing.arm, '-1': mirror(wing.arm) }, hand: { 1: wing.hand, '-1': mirror(wing.hand) },
    plumage: featherMaterial({ roughness: 0.78, bumpScale: 0.6 }),
    horn: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4 }),
  };
  return shared;
}

/** @typedef {{ shoulder: THREE.Group, hand: THREE.Group, side: number }} RavenWing */

/**
 * Common raven, Corvus corax: 63 cm long, 1.2 m wingspan, with slotted
 * wingtips, a wedge tail, shaggy throat and heavy bill. Shown in flight.
 * Axes: +z = forward, +y = up, +x = the bird's left.
 */
export class Raven extends THREE.Group {
  /** @type {RavenWing[]} each wing hinges at the shoulder and folds at the wrist (hand) */
  wings = [];

  constructor() {
    super();
    const parts = ravenParts();
    this.add(new THREE.Mesh(parts.body, parts.plumage), new THREE.Mesh(parts.bare, parts.horn));
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Group(), hand = new THREE.Group();
      shoulder.position.set(side * SHOULDER.x, SHOULDER.y, SHOULDER.z);
      shoulder.rotation.order = hand.rotation.order = 'ZYX'; // sweep back first, then flap
      hand.position.set(side * WRIST.x, WRIST.y, WRIST.z);
      hand.add(new THREE.Mesh(parts.hand[side], parts.plumage));
      shoulder.add(new THREE.Mesh(parts.arm[side], parts.plumage), hand);
      this.add(shoulder);
      this.wings.push({ shoulder, hand, side });
    }
  }

  /**
   * Pose the wings. `beat` counts wingbeats and `effort` (0..1) is how deep they
   * are: 0 soars on still wings, held just above level. `tuck` (0..1) draws
   * them in for a dive.
   */
  animate({ beat = 0, effort = 0, tuck = 0 }) {
    const { lift, flex, lag } = wingbeat(beat);
    for (const { shoulder, hand, side } of this.wings) {
      // From about 65 degrees above level to 50 below, as in slow-motion video.
      shoulder.rotation.set(0, side * (0.15 * flex * effort + 0.5 * tuck), side * (0.06 + effort * (0.07 + 1.0 * lift)));
      hand.rotation.set(0, side * (0.75 * flex * effort + 1.15 * tuck), side * (effort * 0.4 * lag - 0.1 * tuck));
    }
  }
}
