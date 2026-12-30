import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, smoothstep, lerp, clamp } from './util.js';
import { makeConeGeometry } from './tree.js';
import { SquirrelBody, STRIDE } from './squirrelBody.js';
import {
  loft, curve1, furMesh, makeFurMaterial, strandGeometry, addPose, embeddedEye, setFurAttributes, pushSRGB, mixRGB, noise01, TAU,
} from './animalKit.js';

// ---------------------------------------------------------------------------
// Douglas squirrel (chickaree), Tamiasciurus douglasii, modelled from photos
// on Wikimedia Commons. About 33 cm long including a 13 cm tail, with a hind
// foot of about 46 mm (Animal Diversity Web: total 27-36 cm, foot 44-60 mm).
//
// The body and legs come from Blender (see squirrelBody.js). The head and tail
// are built here. The tail is built twice, trailing and curled up over the
// back, with the same vertex order, so the fur material can blend between them.
//
// Local axes: +z forward (nose), +y up, +x the squirrel's left; feet at y = 0.
// ---------------------------------------------------------------------------

/** @typedef {'ground' | 'limb' | 'climb' | 'perch' | 'descend'} SquirrelActivity */
/** @typedef {{ s: number, speed: number, since: number, left: number }} Gait  metres run, m/s, and while stopped the seconds since it stopped and until it goes */

// Coat colours (sRGB, picked from the photos).
const OLIVE = [0.52, 0.43, 0.31]; // back, head, outside of the haunches
const BUFF = [0.9, 0.66, 0.36]; // chest and throat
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
const CONE_AT = v3(0, -0.0335, 0.0395); // the held cone, from the head
const HEAD_PITCH = { run: 0.1, sit: 0.3 }; // rad, nose down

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
  /** @type {SquirrelBody} */
  body;
  /** @type {THREE.Mesh} a cone held in the forepaws while feeding (shown when perched) */
  heldCone;
  /** @type {THREE.Mesh[]} meshes whose fur shells are drawn only up close */
  furMeshes;
  /** Fur-material uniform for the tail: 0 = trailing, 1 = curled up. */
  #tailPose = { value: 0 };
  /** Progress 0..1 (eased when used) of sitting up, feeding, gripping a trunk, turning the hind feet back, and curling the tail. */
  #sitting = 0;
  #feeding = 0;
  #gripping = 0;
  #headDown = 0;
  #curling = 0;
  #lastTime = null;

  constructor() {
    super();
    this.body = new SquirrelBody();
    this.add(this.body);

    this.tail = this.#buildTail(makeFurMaterial({ density: 650, roughness: 1, pose: this.#tailPose }));
    this.add(this.tail);

    this.head = new SquirrelHead();
    this.add(this.head);

    this.heldCone = new THREE.Mesh(makeConeGeometry('close'), new THREE.MeshStandardMaterial({ color: 0x6b7733, roughness: 0.8, vertexColors: true }));
    this.heldCone.rotation.order = 'ZYX'; // y turns it about its own length
    this.heldCone.rotation.z = Math.PI / 2; // held sideways, like corn on the cob
    this.heldCone.visible = false;
    this.add(this.heldCone);

    this.furMeshes = [this.tail.children[0], this.head.skin];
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
    this.#feeding = toward(this.#feeding, feeding, SIT_TIME);
    this.#gripping = toward(this.#gripping, onTrunk, GRIP_TIME);
    this.#headDown = toward(this.#headDown, activity === 'descend', GRIP_TIME);
    this.#curling = toward(this.#curling, stopped, CURL_TIME);
    const [sit, feed, grip, headDown, curl] = [this.#sitting, this.#feeding, this.#gripping, this.#headDown, this.#curling].map((v) => smoothstep(0, 1, v));
    const run = smoothstep(0, 1.2, gait.speed) * (1 - sit);
    const stride = gait.s / STRIDE, phase = stride * TAU;

    // Watchful when stopped: head lifted clear of the bark on a trunk, most of
    // all head-down. Feeding, it gnaws in short bursts and looks up between them.
    const gnawing = feeding ? sit * Math.max(0, Math.sin(t * 1.7)) : 0;
    const watch = curl * (feeding ? 0.25 * (1 - gnawing) : 1);
    const lift = watch * (activity === 'descend' ? 0.5 : activity === 'climb' ? 0.25 : 0.05);
    this.body.pose({ run, stride, sit, feed, grip, headDown, lift: lift * 0.5, breath: curl * Math.sin(t * 15) });

    // Head: level and steady on the run.
    this.head.position.copy(this.body.headAt);
    this.head.rotation.set(
      lerp(HEAD_PITCH.run, HEAD_PITCH.sit, sit) + gnawing * Math.sin(t * 26) * 0.025 - lift - watch * 0.1 * snapping(t, 0.83, 3),
      watch * 0.5 * snapping(t, 0.7, 0),
      watch * 0.12 * snapping(t, 0.7, 20),
    );

    // Tail: streams behind on the run, curls up and flicks when stopped.
    const flick = tailFlick(t) * curl * (feeding ? 0.12 : 0.3);
    this.#tailPose.value = Math.max(sit, curl * 0.6);
    this.tail.position.copy(this.body.tailAt);
    this.tail.rotation.x = flick + run * (0.1 - 0.16 * Math.cos(phase - 0.9)) + grip * curl * 0.15;
    this.tail.rotation.y = curl * 0.12 * snapping(t, 1.7, 9) + run * 0.06 * Math.sin(phase * 0.5);

    // A cone at the mouth, one paw on each end, turned between bites.
    this.heldCone.visible = awake && feeding && this.#sitting > 0.9;
    this.heldCone.position.copy(this.head.position).add(CONE_AT);
    this.heldCone.rotation.y = t * 0.8;
  }

  /** Draw the fur shells (true) or only the skin and long hairs (false, far away). */
  setFurDetail(full) {
    this.body.setFurDetail(full);
    for (const m of this.furMeshes) m.geometry.setDrawRange(0, full ? Infinity : m.geometry.userData.baseIndexCount);
  }
}
