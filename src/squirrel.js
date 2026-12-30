import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, smoothstep, lerp, clamp } from './util.js';
import { makeConeGeometry } from './tree.js';
import {
  loft, curve1, furMesh, makeFurMaterial, strandGeometry, addPose, embeddedEye, setFurAttributes, pushSRGB, mixRGB, noise01, TAU,
} from './animalKit.js';

// ---------------------------------------------------------------------------
// Douglas squirrel (chickaree), Tamiasciurus douglasii, modelled from photos
// on Wikimedia Commons. About 33 cm long including a 13 cm tail, with a hind
// foot of about 46 mm (Animal Diversity Web: total 27-36 cm, foot 44-60 mm).
//
// The body, legs and tail are each built twice, in a running pose and in the
// upright, hunched pose squirrels feed in. Both builds have the same vertex
// order, so the fur material can blend smoothly from one to the other.
//
// Local axes: +z forward (nose), +y up, +x the squirrel's left; feet at y = 0.
// ---------------------------------------------------------------------------

/** @typedef {'run' | 'sit'} Pose */
/** @typedef {'ground' | 'limb' | 'climb' | 'perch' | 'descend'} SquirrelActivity */
/** @typedef {{ s: number, speed: number, since: number, left: number }} Gait  metres run, m/s, and while stopped the seconds since it stopped and until it goes */

// Coat colours (sRGB, picked from the photos).
const OLIVE = [0.52, 0.43, 0.31]; // back, head, outside of the haunches
const ORANGE = [0.88, 0.54, 0.22]; // belly, inside of the legs
const BUFF = [0.9, 0.66, 0.36]; // chest and throat
const FOOT = [0.74, 0.46, 0.22];
const CREAM = [0.86, 0.72, 0.5]; // eye ring
const CLAW = [0.09, 0.07, 0.06];
const BLACK = [0.05, 0.045, 0.045];

const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
/** Spine points from [y, z] pairs. */
const spineYZ = (points) => points.map(([y, z]) => v3(0, y, z));

/** Move built geometry by a matrix, keeping its fur direction in step. */
function place(geometry, matrix) {
  geometry.applyMatrix4(matrix);
  const comb = geometry.attributes.aComb;
  const c = new THREE.Vector3();
  for (let i = 0; i < comb.count; i++) {
    c.fromBufferAttribute(comb, i).transformDirection(matrix);
    comb.setXYZ(i, c.x, c.y, c.z);
  }
  return geometry;
}

/** Build a part in both poses and join them into one blendable geometry. */
const inBothPoses = (build) => addPose(build('run'), build('sit'));

// ---------------------------------------------------------------------------
// Head: a dense mesh (~1 mm vertex spacing) so markings can be painted exactly.
// ---------------------------------------------------------------------------
const HEAD = { rx: 0.0168, ry: 0.0172, rz: 0.0205 };
const EYE_RADIUS = 0.0049;

/** Head surface point for a unit direction d (the sculpt). */
function headPoint(d, out = new THREE.Vector3()) {
  out.set(d.x * HEAD.rx, d.y * HEAD.ry, d.z * HEAD.rz);
  if (d.z > 0) {
    // Muzzle: short and blunt, narrowing and dropping toward the nose, so the
    // profile curves down from the forehead in one line.
    const f = d.z * d.z;
    out.z += 0.0085 * Math.pow(f, 1.4);
    out.x *= 1 - 0.24 * f;
    out.y = out.y * (1 - 0.06 * f) - 0.005 * f;
  }
  // Slightly flattened jaw, eased in so it leaves no crease.
  out.y *= 1 - 0.16 * smoothstep(-0.15, -0.6, d.y);
  const side = Math.abs(d.x);
  const bump = (x, y, z, w) => Math.exp(-((side - x) ** 2 + (d.y - y) ** 2 + (d.z - z) ** 2) / w);
  const cheek = bump(0.75, -0.35, 0.35, 0.12);
  const brow = bump(0.62, 0.62, 0.45, 0.04);
  const whiskerPad = bump(0.28, -0.22, 0.93, 0.03);
  return out.addScaledVector(d, 0.0026 * cheek + 0.001 * brow + 0.0012 * whiskerPad);
}

/** Surface point and outward normal at direction d, by finite differences. */
function headFrame(d) {
  const p = headPoint(d);
  const t1 = v3(-d.z, 0, d.x).normalize();
  if (t1.lengthSq() < 0.5) t1.set(1, 0, 0);
  const t2 = new THREE.Vector3().crossVectors(d, t1).normalize();
  const e = 0.01;
  const a = headPoint(d.clone().addScaledVector(t1, e).normalize()).sub(p);
  const b = headPoint(d.clone().addScaledVector(t2, e).normalize()).sub(p);
  const n = new THREE.Vector3().crossVectors(a, b).normalize();
  if (n.dot(d) < 0) n.negate();
  return { p, n };
}

/** The squirrel's sculpted head: furred skin, eyes, tufted ears and whiskers. */
class SquirrelHead extends THREE.Group {
  /** @type {THREE.Mesh} the furred head skin (its fur shells are LOD-switched) */
  skin;

  constructor() {
    super();
    const eyes = [-1, 1].map((sd) => headFrame(v3(sd * 0.83, 0.33, 0.45).normalize()));
    this.skin = this.#buildSkin(eyes);
    this.add(this.skin);
    // Eyes: large, dark and glossy, sunk so their edge sits under the dark lids.
    // Metal-like shading of a near-black colour keeps the sun's glint but not a
    // pale reflection of the whole sky, which would look like a blue iris.
    for (const { p, n } of eyes) {
      const eye = embeddedEye(p, n, EYE_RADIUS, 0.0017);
      eye.material.metalness = 1;
      eye.material.color.set(0x1a1512);
      this.add(eye);
    }
    this.#addEars();
  }

  #buildSkin(eyes) {
    const noseTip = headPoint(v3(0, 0.02, 1).normalize());
    const geo = new THREE.SphereGeometry(1, 80, 60);
    const pos = geo.attributes.position;
    const dir = new THREE.Vector3(), q = new THREE.Vector3();
    const fur = { color: [], furLen: [], comb: [], frost: [] };
    for (let i = 0; i < pos.count; i++) {
      dir.fromBufferAttribute(pos, i).normalize();
      headPoint(dir, q);
      pos.setXYZ(i, q.x, q.y, q.z);
      const eyeD = Math.min(q.distanceTo(eyes[0].p), q.distanceTo(eyes[1].p));
      const noseD = q.distanceTo(noseTip);
      const k = 0.88 + 0.24 * noise01(dir.x * 9, dir.y * 9, dir.z * 9);
      // Olive-brown crown and cheeks; buff muzzle sides, chin and throat.
      let c = OLIVE.map((v) => v * k);
      const muzzle = smoothstep(0.62, 0.92, dir.z) * smoothstep(0.35, 0.0, dir.y);
      c = mixRGB(c, BUFF, Math.max(smoothstep(-0.3, -0.62, dir.y), muzzle * 0.75));
      // Pale eye ring, then dark lids that hide the eye's edge.
      c = mixRGB(c, CREAM, smoothstep(0.0072, 0.0057, eyeD));
      c = mixRGB(c, BLACK, smoothstep(0.0058, 0.0049, eyeD));
      // Dark nose pad, and the mouth line below it.
      c = mixRGB(c, BLACK, smoothstep(0.0032, 0.0022, noseD));
      const mouth = smoothstep(0.05, 0.025, Math.abs(dir.x)) * smoothstep(0.75, 0.85, dir.z) * smoothstep(-0.08, -0.14, dir.y);
      c = mixRGB(c, BLACK, mouth * 0.7);
      pushSRGB(fur.color, c);
      // Short, sleek fur, shorter still on the muzzle; none on the lids or nose.
      const length = lerp(0.0026, 0.0011, smoothstep(0.45, 0.85, dir.z));
      fur.furLen.push(length * smoothstep(0.0057, 0.0078, eyeD) * smoothstep(0.0028, 0.005, noseD));
      fur.comb.push(0, 0, -1); // hair lies back, away from the nose
      fur.frost.push(0);
    }
    setFurAttributes(geo, fur);
    geo.computeVertexNormals();
    return furMesh(geo, 10, makeFurMaterial({ density: 1300, roughness: 1 }), this.#whiskers());
  }

  /** Ears: upright, cupped forward, narrowing to a tip with a tuft of dark hairs. */
  #addEars() {
    const material = makeFurMaterial({ density: 1500, roughness: 1 });
    const HEIGHT = 0.0145, HALF_WIDTH = 0.0056;
    for (const sd of [-1, 1]) {
      const shape = new THREE.SphereGeometry(1, 28, 20);
      const ep = shape.attributes.position;
      const fur = { color: [], furLen: [], comb: [], frost: [] };
      for (let i = 0; i < ep.count; i++) {
        const x = ep.getX(i), y = ep.getY(i), z = ep.getZ(i);
        const h = (y + 1) / 2;
        const px = x * HALF_WIDTH * (1.12 - 0.5 * h * h);
        // A thin sheet whose middle is set back from its rims: a forward-facing cup.
        const cup = -0.0034 * (1 - x * x) * Math.sin(Math.PI * clamp(h * 0.85 + 0.1, 0, 1));
        ep.setXYZ(i, px, h * HEIGHT, cup + z * 0.0009);
        const inner = smoothstep(0.1, 0.5, z);
        const rim = smoothstep(0.6, 0.95, Math.abs(x) + h * 0.3);
        pushSRGB(fur.color, mixRGB([0.42, 0.32, 0.2], mixRGB([0.62, 0.45, 0.35], OLIVE, rim), inner));
        fur.furLen.push(lerp(0.0014, 0.0004, inner));
        fur.comb.push(0, 1, 0);
        fur.frost.push(0);
      }
      setFurAttributes(shape, fur);
      shape.computeVertexNormals();
      const ear = furMesh(shape, 5, material, this.#earTuft(HEIGHT, sd));
      const base = headFrame(v3(sd * 0.56, 0.76, -0.32).normalize());
      ear.position.copy(base.p).addScaledVector(base.n, -0.0022);
      ear.rotation.set(-0.22, sd * 0.5, sd * -0.2); // open forward and outward
      this.add(ear);
    }
  }

  #earTuft(height, seed) {
    const rng = mulberry32(70 + seed);
    const strands = [];
    for (let i = 0; i < 30; i++) {
      const spread = rng() * 2 - 1;
      const down = rng() ** 1.5 * 0.35; // most hairs start near the tip
      strands.push({
        root: v3(spread * 0.0026 * (0.35 + down * 2), height * (0.98 - down), -0.0012),
        dir: v3(spread * 0.3, 1, -0.15 + rng() * 0.15).normalize(),
        bend: v3(0, 0, -0.18),
        side: v3(1, 0, rng() - 0.5).normalize(),
        normal: v3(0, 0.3, -1).normalize(),
        len: 0.0035 + rng() * 0.004,
        width: 0.0004,
        colors: [[0.46, 0.35, 0.23], [0.4, 0.29, 0.19], [0.26, 0.19, 0.13], [0.15, 0.11, 0.09]],
      });
    }
    return strandGeometry(strands);
  }

  /** Long, dark, curved whiskers from the whisker pads. */
  #whiskers() {
    const rng = mulberry32(31);
    const strands = [];
    for (const sd of [-1, 1]) {
      for (let k = 0; k < 9; k++) {
        const { p, n } = headFrame(v3(sd * (0.27 + (k % 3) * 0.05), -0.26 + Math.floor(k / 3) * 0.09, 0.93).normalize());
        const dir = v3(sd * (0.8 + rng() * 0.4), (rng() - 0.5) * 0.5, -0.15 + rng() * 0.45).normalize();
        strands.push({
          root: p,
          dir,
          bend: v3(0, -0.12, -0.4),
          side: new THREE.Vector3().crossVectors(dir, n).normalize(),
          normal: n,
          len: 0.024 + rng() * 0.018,
          width: 0.00028,
          colors: [CLAW, CLAW, CLAW, CLAW],
        });
      }
    }
    return strandGeometry(strands);
  }
}

// ---------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------
const BODY_ROWS = 56;
const BODY = {
  run: {
    spine: spineYZ([[0.044, -0.082], [0.05, -0.06], [0.055, -0.025], [0.051, 0.015], [0.055, 0.045], [0.066, 0.068], [0.073, 0.084]]),
    radius: curve1([[0, 0], [0.03, 0.012], [0.12, 0.024], [0.3, 0.03], [0.5, 0.0275], [0.68, 0.026], [0.84, 0.0215], [0.95, 0.0165], [1, 0]]),
  },
  sit: {
    spine: spineYZ([[0.008, -0.026], [0.022, -0.022], [0.045, -0.012], [0.067, 0.002], [0.086, 0.02], [0.099, 0.036], [0.105, 0.05]]),
    radius: curve1([[0, 0], [0.03, 0.014], [0.12, 0.027], [0.3, 0.035], [0.5, 0.034], [0.68, 0.029], [0.84, 0.022], [0.95, 0.0165], [1, 0]]),
  },
};

function buildBody(pose) {
  const { spine, radius } = BODY[pose];
  return loft({
    spine,
    rows: BODY_ROWS,
    radial: 32,
    radius: (t) => [radius(t) * 0.86, radius(t)],
    color: (t, a) => {
      const up = Math.cos(a);
      const k = 0.88 + 0.24 * noise01(t * 40, up * 6, Math.sin(a) * 6);
      // A soft, slightly ragged edge between the olive back and orange belly.
      const edge = up + 0.12 * (noise01(t * 22, up * 5, Math.sin(a) * 5) - 0.5);
      const belly = mixRGB(ORANGE, BUFF, smoothstep(0.55, 0.8, t));
      let c = mixRGB(OLIVE.map((v) => v * k), belly, smoothstep(-0.18, -0.42, edge));
      // Black stripe (summer coat) between back and belly, from elbow to haunch.
      const stripe = smoothstep(0.26, 0.12, Math.abs(edge + 0.08)) * smoothstep(0.28, 0.38, t) * smoothstep(0.7, 0.58, t);
      c = mixRGB(c, BLACK, stripe * 0.92);
      return c;
    },
    furLen: (t, a) => (t > 0.85 ? 0.0032 : Math.cos(a) < -0.3 ? 0.0055 : 0.005),
  }).geometry;
}

// ---------------------------------------------------------------------------
// Legs and paws
// ---------------------------------------------------------------------------

/**
 * A paw with separate, arched, clawed toes, in its own frame: heel at the
 * origin, toes toward +z, back of the paw up (+y).
 */
function buildPaw({ length, width, toes, toeLength }) {
  const part = (points, radius, color, rows, radial = 8) =>
    loft({ spine: spineYZ(points), rows, radial, radius, color: () => color, furLen: () => (color === CLAW ? 0 : 0.0007) }).geometry;
  const solid = curve1([[0, 0], [0.12, 0.8], [0.7, 1], [1, 0]]);
  const parts = [
    part([[0.0036, -0.003], [0.0045, length * 0.45], [0.0032, length * 1.05]], (t) => [solid(t) * lerp(width * 0.62, width, t), solid(t) * 0.0031], FOOT, 12, 12),
  ];
  for (let i = 0; i < toes; i++) {
    const u = (i / (toes - 1)) * 2 - 1; // -1..1 across the paw
    const len = toeLength * (1 - 0.28 * u * u); // middle toes are longest
    const toeR = curve1([[0, 0.7], [0.3, 1], [0.55, 0.85], [0.85, 0.95], [1, 0]]);
    const toe = [
      part([[0.0002, 0], [0.0018, len * 0.4], [-0.0012, len]], (t) => [toeR(t) * 0.0016, toeR(t) * 0.0015], FOOT, 10),
      part([[-0.0006, len * 0.88], [-0.0002, len * 1.12], [-0.0024, len * 1.32]], (t) => [0.00065 * (1 - t), 0.0009 * (1 - t)], CLAW, 5, 6),
    ];
    const at = new THREE.Matrix4().makeRotationY(u * 0.38).setPosition(u * width * 0.86, 0.0031, length * (1 - 0.12 * u * u));
    for (const g of toe) parts.push(place(g, at));
  }
  return mergeGeometries(parts);
}

/** Matrix that puts a paw at `heel`, toes along `forward`, back of the paw toward `back`. */
function pawMatrix(heel, forward, back) {
  const z = forward.clone().normalize();
  const x = new THREE.Vector3().crossVectors(back, z).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(heel);
}

// Leg shapes in body space, [y, z] from the hip or shoulder down to the wrist
// or heel. x is the leg's distance from the midline there; `flare` moves it
// outward per metre forward. `forward`/`back` orient the paw (x is outward).
const LEGS = {
  hind: {
    paw: { length: 0.028, width: 0.0054, toes: 5, toeLength: 0.0145 },
    run: {
      x: 0.0165, flare: 0,
      spine: [[0.064, -0.056], [0.054, -0.052], [0.036, -0.036], [0.024, -0.034], [0.015, -0.05], [0.006, -0.06]],
      radius: curve1([[0, 0], [0.08, 0.012], [0.28, 0.0205], [0.5, 0.0135], [0.7, 0.006], [0.88, 0.0042], [1, 0.0036]]),
      thickness: 0.62, heel: [0.0165, 0, -0.06], forward: [0.12, 0, 1], back: [0, 1, 0],
    },
    sit: {
      x: 0.0225, flare: 0.08,
      spine: [[0.046, -0.03], [0.04, -0.019], [0.032, 0.002], [0.024, 0.014], [0.012, 0.008], [0.005, -0.004]],
      radius: curve1([[0, 0], [0.08, 0.013], [0.3, 0.0245], [0.55, 0.0165], [0.75, 0.0085], [0.9, 0.0048], [1, 0.0036]]),
      thickness: 0.56, heel: [0.0225, 0, -0.004], forward: [0.2, 0, 1], back: [0, 1, 0],
    },
  },
  fore: {
    paw: { length: 0.0105, width: 0.0042, toes: 4, toeLength: 0.0098 },
    run: {
      x: 0.0145, flare: 0,
      spine: [[0.06, 0.05], [0.05, 0.046], [0.032, 0.036], [0.018, 0.044], [0.005, 0.05]],
      radius: curve1([[0, 0], [0.12, 0.0095], [0.35, 0.0095], [0.6, 0.0055], [0.85, 0.0036], [1, 0.0032]]),
      thickness: 0.72, heel: [0.0145, 0, 0.049], forward: [0.08, 0, 1], back: [0, 1, 0],
    },
    sit: {
      x: 0.0165, flare: 0.16,
      spine: [[0.085, 0.018], [0.077, 0.024], [0.06, 0.036], [0.064, 0.05], [0.074, 0.066]],
      radius: curve1([[0, 0], [0.12, 0.0105], [0.35, 0.0098], [0.6, 0.0055], [0.85, 0.0036], [1, 0.0032]]),
      thickness: 0.72, heel: [0.0262, 0.0735, 0.0655], forward: [-0.3, 0.22, 1], back: [1, 0.35, 0.2],
    },
  },
};

/** One leg with its paw, hung from a hip or shoulder pivot that swings about x. */
class SquirrelLeg extends THREE.Group {
  /** @type {boolean} foreleg (true) or hind leg */
  front;
  /** @type {number} -1 or 1: which side of the body */
  side;

  constructor({ side, front, material }) {
    super();
    this.front = front;
    this.side = side;
    const spec = LEGS[front ? 'fore' : 'hind'];
    this.position.set(0, ...spec.run.spine[1]);
    const toPivot = new THREE.Matrix4().makeTranslation(0, -this.position.y, -this.position.z);
    const geometry = inBothPoses((pose) => {
      const s = spec[pose];
      const limb = loft({
        spine: spineYZ(s.spine),
        rows: 26,
        radial: 16,
        radius: (t) => [s.radius(t) * lerp(s.thickness, 1, smoothstep(0.4, 0.8, t)), s.radius(t)],
        color: (t, a) => {
          // Outside of the leg like the back; inside and front edge orange.
          const outward = Math.sin(a) * side;
          const k = 0.88 + 0.24 * noise01(t * 14, outward * 4, Math.cos(a) * 4);
          const olive = smoothstep(-0.05, 0.4, outward - 0.35 * Math.max(0, Math.cos(a))) * smoothstep(front ? 0.55 : 0.75, front ? 0.25 : 0.5, t);
          return mixRGB(mixRGB(ORANGE, FOOT, smoothstep(0.6, 0.9, t)), OLIVE.map((v) => v * k), olive);
        },
        furLen: (t) => lerp(0.0045, 0.0009, smoothstep(0.35, 0.85, t)),
      }).geometry;
      // Out from the midline, flaring with distance forward of the hip.
      const { x, flare } = s;
      const out = new THREE.Matrix4().set(1, 0, side * flare, side * (x - flare * s.spine[0][1]), 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
      const mirrored = ([mx, y, z]) => v3(side * mx, y, z);
      const paw = place(buildPaw(spec.paw), pawMatrix(mirrored(s.heel), mirrored(s.forward), mirrored(s.back)));
      return place(mergeGeometries([place(limb, out), paw]), toPivot);
    });
    this.mesh = furMesh(geometry, 8, material);
    this.add(this.mesh);
  }
}

// ---------------------------------------------------------------------------
// Tail: a slim furred core with a plume of individual hairs. Each hair is
// rusty brown at the root, black further out and pale at the tip, which gives
// the dark tail with its light, see-through fringe.
// ---------------------------------------------------------------------------
const TAIL = {
  run: spineYZ([[0.046, -0.072], [0.05, -0.095], [0.054, -0.122], [0.063, -0.15], [0.078, -0.174], [0.092, -0.188]]),
  sit: spineYZ([[0.012, -0.036], [0.017, -0.056], [0.041, -0.068], [0.072, -0.066], [0.098, -0.064], [0.118, -0.074]]),
};
const TAIL_HAIRS = 3200;

function tailCore(pose) {
  const radius = curve1([[0, 0.007], [0.15, 0.0085], [0.6, 0.0095], [0.9, 0.0075], [1, 0]]);
  return loft({
    spine: TAIL[pose],
    rows: 34,
    radial: 14,
    radius: (t) => [radius(t) * 1.15, radius(t) * 0.8],
    color: (t, a) => {
      const k = 0.85 + 0.3 * noise01(t * 30, a * 3, 1);
      return mixRGB([0.46 * k, 0.32 * k, 0.18 * k], BLACK, smoothstep(0.75, 0.95, t) * 0.8);
    },
    furLen: (t) => 0.007 * smoothstep(0, 0.15, t) + 0.002,
    comb: (t, a, T) => T, // toward the tip
  });
}

function tailHairs(pose, core) {
  const rng = mulberry32(88); // same hairs in both poses
  const strands = [];
  const root = new THREE.Vector3(), lifted = new THREE.Vector3();
  for (let i = 0; i < TAIL_HAIRS; i++) {
    const t = 0.03 + 0.96 * rng();
    const a = rng() * TAU;
    core.pointAt(t, a, root);
    core.pointAt(t, a, lifted, 0.01);
    const outward = lifted.clone().sub(root).normalize();
    const along = core.curve.getTangentAt(t);
    const jitter = v3(rng() - 0.5, rng() - 0.5, rng() - 0.5);
    const lateral = Math.abs(Math.sin(a)); // the plume is wider than it is deep
    const dir = outward.clone().multiplyScalar(0.62 + 0.25 * lateral).addScaledVector(along, 0.85).addScaledVector(jitter, 0.35).normalize();
    const twist = new THREE.Vector3().crossVectors(dir, outward).normalize().applyAxisAngle(dir, (rng() - 0.5) * 2);
    const grow = smoothstep(-0.05, 0.22, t); // short hairs at the base
    const k = 0.8 + 0.4 * rng();
    const dark = smoothstep(0.7, 0.95, t); // the tail's black tip
    const brown = mixRGB([0.5 * k, 0.34 * k, 0.18 * k], BLACK, dark * 0.7);
    strands.push({
      root: root.clone(),
      dir,
      bend: along.clone().multiplyScalar(0.28),
      side: twist,
      normal: outward,
      len: (0.012 + 0.0125 * lateral) * (0.35 + 0.65 * grow) * (0.75 + 0.45 * rng()) + 0.006 * dark,
      width: 0.00075,
      colors: [brown, brown, BLACK.map((v) => v * 1.6), mixRGB([0.74, 0.6, 0.4], [0.86, 0.79, 0.66], rng())],
    });
  }
  return strandGeometry(strands);
}

// ---------------------------------------------------------------------------
// The whole animal
// ---------------------------------------------------------------------------
const SIT_TIME = 0.22; // s to sit up or drop back to all fours
const GRIP_TIME = 0.2; // s to spread the legs and flatten against bark, or gather them again
const CURL_TIME = 0.3; // s for the tail to curl up after a run
const STRIDE = 0.42; // m covered by one bound
const SPREAD = 0.5; // rad the legs splay sideways on a trunk
const FLATTEN = 0.014; // m the body sinks to keep the splayed paws on the bark
// Head position and pitch (nose down) in each pose.
const HEAD_AT = {
  run: { position: v3(0, 0.0785, 0.092), pitch: 0.1 },
  sit: { position: v3(0, 0.108, 0.05), pitch: 0.3 },
};

/** Repeatable pseudo-random number, -1..1, for whole number n. */
const hash = (n) => 2 * noise01(n * 7.31, n * 3.17, 0.5) - 1;

/** A value that snaps to a new random level every `period` s and holds it: how a wary squirrel looks about. */
function snapping(t, period, seed) {
  const n = Math.floor(t / period);
  return lerp(hash(n - 1 + seed), hash(n + seed), smoothstep(0, 0.12, t - n * period));
}

/** Tail flicks: a quick burst of jerks each second or so, some skipped. */
function tailFlick(t) {
  const n = Math.floor(t / 1.1), x = t - n * 1.1;
  return hash(n + 40) < -0.35 ? 0 : Math.sin(x * TAU * 5.5) * Math.exp(-x * 6);
}

export class Squirrel extends THREE.Group {
  /** @type {THREE.Group} tail pivot at the rump (flicks about x) */
  tail;
  /** @type {SquirrelHead} */
  head;
  /** @type {SquirrelLeg[]} */
  legs = [];
  /** @type {THREE.Mesh} a cone held in the forepaws while feeding (shown when perched) */
  heldCone;
  /** @type {THREE.Mesh[]} meshes whose fur shells are drawn only up close */
  furMeshes;
  /** Holds every part, so the body can bounce, pitch and stretch over its feet. */
  #rig = new THREE.Group();
  /** Fur-material uniforms: 0 = on all fours, 1 = sitting up; and for the tail, 0 = trailing, 1 = curled up. */
  #pose = { value: 0 };
  #tailPose = { value: 0 };
  /** Progress 0..1 (eased when used) of sitting up, gripping a trunk, and curling the tail. */
  #sitting = 0;
  #gripping = 0;
  #curling = 0;
  #lastTime = null;

  constructor() {
    super();
    this.add(this.#rig);
    const fur = (density, pose = this.#pose) => makeFurMaterial({ density, roughness: 1, pose });
    const body = furMesh(inBothPoses(buildBody), 13, fur(1100));
    this.#rig.add(body);

    this.tail = this.#buildTail(fur(650, this.#tailPose));
    this.#rig.add(this.tail);

    const legFur = fur(1100);
    for (const side of [-1, 1]) {
      for (const front of [false, true]) this.legs.push(new SquirrelLeg({ side, front, material: legFur }));
    }
    this.#rig.add(...this.legs);

    this.head = new SquirrelHead();
    this.#rig.add(this.head);

    this.heldCone = new THREE.Mesh(makeConeGeometry('close'), new THREE.MeshStandardMaterial({ color: 0x6b7733, roughness: 0.8, vertexColors: true }));
    this.heldCone.position.set(0, 0.0745, 0.0895); // at the mouth, one paw on each end
    this.heldCone.rotation.order = 'ZYX'; // y turns it about its own length
    this.heldCone.rotation.z = Math.PI / 2; // held sideways, like corn on the cob
    this.heldCone.visible = false;
    this.#rig.add(this.heldCone);

    this.furMeshes = [body, this.tail.children[0], this.head.skin, ...this.legs.map((l) => l.mesh)];
    this.#applyPose();
  }

  #buildTail(material) {
    const pivot = new THREE.Group();
    const build = (pose) => {
      const toPivot = new THREE.Matrix4().makeTranslation(TAIL[pose][0].clone().negate());
      const core = tailCore(pose);
      const hairs = tailHairs(pose, core); // rooted on the core before it moves
      return { core: place(core.geometry, toPivot), hairs: hairs.applyMatrix4(toPivot) };
    };
    const run = build('run'), sit = build('sit');
    pivot.add(furMesh(addPose(run.core, sit.core), 8, material, addPose(run.hairs, sit.hairs)));
    return pivot;
  }

  /** Move the parts that aren't blended in the shader to match the pose. */
  #applyPose() {
    const k = this.#pose.value;
    this.tail.position.lerpVectors(TAIL.run[0], TAIL.sit[0], k);
    this.head.position.lerpVectors(HEAD_AT.run.position, HEAD_AT.sit.position, k);
    this.head.rotation.x = lerp(HEAD_AT.run.pitch, HEAD_AT.sit.pitch, k);
  }

  /**
   * Pose the whole animal for time t (s) during `activity`.
   *
   * Its legs are driven by the distance run, not the clock, so they stop dead
   * when it does. While stopped it looks about in quick jerks and flicks its
   * tail; on the ground it sits up if it has time.
   * @param {number} t
   * @param {SquirrelActivity} activity
   * @param {Gait} gait
   * @param {boolean} awake  false at night: no cone in the paws
   */
  animate(t, activity, gait, awake) {
    const feeding = activity === 'perch';
    const onTrunk = activity === 'climb' || activity === 'descend';
    const stopped = gait.speed === 0;
    const alert = activity === 'ground' && stopped && gait.since + gait.left > 0.9;
    const upright = (feeding || alert) && gait.left > SIT_TIME; // back on all fours in time to go

    // Move toward each pose at its own pace; jump straight there on the first
    // call or if the clock jumps.
    const dt = this.#lastTime === null ? Infinity : t - this.#lastTime;
    this.#lastTime = t;
    const toward = (value, on, time) => clamp(value + (on ? 1 : -1) * (dt >= 0 && dt < 0.5 ? dt / time : 1), 0, 1);
    this.#sitting = toward(this.#sitting, upright, SIT_TIME);
    this.#gripping = toward(this.#gripping, onTrunk, GRIP_TIME);
    this.#curling = toward(this.#curling, stopped, CURL_TIME);
    const sit = smoothstep(0, 1, this.#sitting), grip = smoothstep(0, 1, this.#gripping), curl = smoothstep(0, 1, this.#curling);
    this.#pose.value = sit;
    this.#tailPose.value = Math.max(sit, curl * 0.6);
    this.#applyPose();

    // Bounding: hind legs drive together while the forelegs reach, the body
    // stretches out in the air, then bunches up as the hind feet swing past.
    const run = smoothstep(0, 1.2, gait.speed) * (1 - sit);
    const phase = (gait.s / STRIDE) * TAU;
    const reach = Math.sin(phase); // 1 = stretched out, -1 = bunched up
    this.#rig.position.y = run * (0.5 + 0.5 * reach) * lerp(0.022, 0.005, grip) - grip * FLATTEN * (1 - sit);
    this.#rig.rotation.x = run * Math.cos(phase) * lerp(-0.13, -0.04, grip);
    this.#rig.scale.set(1, 1 - 0.05 * run * reach, 1 + 0.09 * run * reach);
    for (const l of this.legs) {
      const swing = Math.sin(phase + l.side * 0.22) * (l.front ? -0.8 : lerp(0.85, 0.42, grip)); // shorter when splayed, so the thighs stay under the back
      // Clinging still: forelegs reaching ahead, hind legs stretched out behind.
      const cling = grip * (1 - run) * (l.front ? -0.3 : 0.35);
      l.rotation.x = (run * swing + cling) * (1 - sit);
      l.rotation.z = l.side * SPREAD * grip * (1 - sit);
    }

    // Tail: streams behind on the run, curls up and flicks when stopped.
    const flick = tailFlick(t) * curl * (feeding ? 0.12 : 0.3);
    this.tail.rotation.x = flick + run * (0.1 - 0.16 * Math.cos(phase - 0.9)) + grip * curl * 0.15;
    this.tail.rotation.y = curl * 0.12 * snapping(t, 1.7, 9) + run * 0.06 * Math.sin(phase * 0.5);

    // Head: level and steady on the run; watchful when stopped, lifted clear of
    // the bark on a trunk, most of all head-down.
    const gnawing = feeding ? sit * Math.max(0, Math.sin(t * 1.7)) : 0; // in short bursts
    const watch = curl * (feeding ? 0.25 * (1 - gnawing) : 1);
    const lift = activity === 'descend' ? 0.55 : activity === 'climb' ? 0.25 : 0.05;
    this.head.rotation.x += gnawing * Math.sin(t * 26) * 0.025 - watch * (lift + 0.1 * snapping(t, 0.83, 3)) - this.#rig.rotation.x * 0.7;
    this.head.rotation.y = watch * 0.5 * snapping(t, 0.7, 0);
    this.head.rotation.z = watch * 0.12 * snapping(t, 0.7, 20);
    this.heldCone.visible = awake && feeding && this.#sitting > 0.9;
    this.heldCone.rotation.y = t * 0.8; // turned between bites
  }

  /** Draw the fur shells (true) or only the skin and long hairs (false, far away). */
  setFurDetail(full) {
    for (const m of this.furMeshes) m.geometry.setDrawRange(0, full ? Infinity : m.geometry.userData.baseIndexCount);
  }
}
