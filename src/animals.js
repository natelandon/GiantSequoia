import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, smoothstep, lerp } from './util.js';
import { makeConeGeometry } from './tree.js';
import {
  loft, curve1, furGeometry, furMesh, makeFurMaterial, featherMaterial, featherShape, embeddedEye, eyeMaterial,
  setFurAttributes, pushSRGB, mixRGB, noise01, quatFromY, shadowMesh,
} from './animalKit.js';

// Re-exported for modules that model with the same tools (scaleObjects.js).
export { loft, curve1 };

// ---------------------------------------------------------------------------
// Realistic animal models, built procedurally from reference photos
// (Wikimedia Commons; see README). Each animal is a THREE.Group that builds
// itself in its constructor and exposes its animatable parts as properties;
// `animate()` moves those parts. Where the animal goes is decided elsewhere
// (wildlife.js).
//
// Local axes for every animal: +z = forward (head), +y = back/up, +x = left.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Douglas squirrel head, sculpted as its own dense mesh (~1 mm vertex spacing,
// so markings can be painted exactly). Shape from reference photos: a round
// cranium, a short tapering muzzle ending in a dark nose pad, full cheeks,
// a gentle brow over large side-set eyes, a flat jaw, and rounded cupped ears.
// Local axes: +z forward (nose), +y up, +x the squirrel's left.
// ---------------------------------------------------------------------------
const SQ_HEAD = { rx: 0.0175, ry: 0.0165, rz: 0.02 };

/** Head surface point for a unit direction d (the sculpt). */
function squirrelHeadPoint(d, out = new THREE.Vector3()) {
  out.set(d.x * SQ_HEAD.rx, d.y * SQ_HEAD.ry, d.z * SQ_HEAD.rz);
  if (d.z > 0) {
    // Muzzle: pulled forward, narrowing and dropping slightly toward the nose.
    const f = d.z * d.z;
    out.z += 0.013 * f * f;
    out.x *= 1 - 0.42 * f;
    out.y = out.y * (1 - 0.32 * f) - 0.0035 * f;
  }
  // Flat jaw underneath; rounder cranium on top-back.
  if (d.y < -0.35) out.y *= 0.82;
  // Cheek pouches: low on the sides, just behind the muzzle.
  const cheek = Math.exp(-((Math.abs(d.x) - 0.75) ** 2 / 0.03 + (d.y + 0.3) ** 2 / 0.05 + (d.z - 0.2) ** 2 / 0.08));
  // Brow ridge above the eyes.
  const brow = Math.exp(-((Math.abs(d.x) - 0.6) ** 2 / 0.03 + (d.y - 0.55) ** 2 / 0.02 + (d.z - 0.45) ** 2 / 0.03));
  return out.addScaledVector(d, 0.0028 * cheek + 0.0012 * brow);
}

/** Surface point and outward normal at direction d, by finite differences. */
function squirrelHeadFrame(d) {
  const p = squirrelHeadPoint(d);
  const t1 = new THREE.Vector3(-d.z, 0, d.x).normalize();
  if (t1.lengthSq() < 0.5) t1.set(1, 0, 0);
  const t2 = new THREE.Vector3().crossVectors(d, t1).normalize();
  const e = 0.01;
  const a = squirrelHeadPoint(d.clone().addScaledVector(t1, e).normalize()).sub(p);
  const b = squirrelHeadPoint(d.clone().addScaledVector(t2, e).normalize()).sub(p);
  const n = new THREE.Vector3().crossVectors(a, b).normalize();
  if (n.dot(d) < 0) n.negate();
  return { p, n };
}

/** The squirrel's sculpted head: furred skin, eyes, cupped ears and whiskers. */
class SquirrelHead extends THREE.Group {
  /** @type {THREE.Mesh} the furred head skin (its fur shells are LOD-switched) */
  skin;

  constructor() {
    super();
    const eyes = [-1, 1].map((sd) => squirrelHeadFrame(new THREE.Vector3(sd * 0.8, 0.3, 0.52).normalize()));
    this.skin = this.#buildSkin(eyes);
    this.add(this.skin);
    // Eyes: large, dark, glossy, set into the sides of the head.
    // ~1.6 mm bulges out: a clear glossy cap whose edge sits under the dark eyelid rim.
    for (const { p, n } of eyes) this.add(embeddedEye(p, n, 0.0045, 0.0015));
    this.#addEars();
    this.#addWhiskers();
  }

  #buildSkin(eyes) {
    const noseTip = squirrelHeadPoint(new THREE.Vector3(0, -0.05, 1).normalize());
    const geo = new THREE.SphereGeometry(1, 72, 54);
    const pos = geo.attributes.position;
    const dir = new THREE.Vector3(), q = new THREE.Vector3();
    const fur = { color: [], furLen: [], comb: [], frost: [] };
    for (let i = 0; i < pos.count; i++) {
      dir.fromBufferAttribute(pos, i).normalize();
      squirrelHeadPoint(dir, q);
      pos.setXYZ(i, q.x, q.y, q.z);
      const eyeD = Math.min(q.distanceTo(eyes[0].p), q.distanceTo(eyes[1].p));
      const noseD = q.distanceTo(noseTip);
      const k = 0.85 + 0.3 * noise01(dir.x * 9, dir.y * 9, dir.z * 9); // grizzled
      // Olive-brown crown and cheeks, buff throat and chin (from photos).
      let c = [0.42 * k, 0.34 * k, 0.22 * k];
      c = mixRGB(c, [0.86, 0.66, 0.42], smoothstep(-0.15, -0.5, dir.y));
      // Pale whisker pad on the muzzle sides.
      const pad = smoothstep(0.55, 0.8, dir.z) * smoothstep(0.1, 0.45, Math.abs(dir.x)) * smoothstep(0.25, -0.1, dir.y);
      c = mixRGB(c, [0.72, 0.6, 0.45], pad * 0.6);
      // Cream eye ring with a dark rim right at the lids.
      c = mixRGB(c, [0.88, 0.84, 0.74], smoothstep(0.0064, 0.0054, eyeD)); // narrow cream ring
      c = mixRGB(c, 0.04, smoothstep(0.0052, 0.0045, eyeD)); // dark lids hide the eye's edge
      // Dark nose pad and the mouth line below it.
      c = mixRGB(c, 0.06, smoothstep(0.0036, 0.0022, noseD));
      if (dir.z > 0.72 && Math.abs(dir.x) < 0.05 && dir.y < -0.12 && dir.y > -0.45) c = c.map((v) => v * 0.3);
      pushSRGB(fur.color, c);
      // Short, sleek fur; none at the eyelids or the nose pad.
      fur.furLen.push(0.0024 * smoothstep(0.0058, 0.0085, eyeD) * smoothstep(0.003, 0.006, noseD) * (dir.z > 0.6 ? 0.5 : 1));
      // Hair lies back over the head, away from the nose.
      fur.comb.push(0, 0, -1);
      fur.frost.push(0);
    }
    setFurAttributes(geo, fur);
    geo.computeVertexNormals();
    return furMesh(geo, 10, makeFurMaterial({ density: 900 }));
  }

  /** Ears: rounded, cupped forward, on the back of the crown, with a short tuft. */
  #addEars() {
    const earMat = makeFurMaterial({ density: 1100 });
    for (const sd of [-1, 1]) {
      const shape = new THREE.SphereGeometry(1, 20, 14, 0, Math.PI, 0, Math.PI); // half shell = cupped ear
      const ep = shape.attributes.position;
      const fur = { color: [], furLen: [], comb: [], frost: [] };
      for (let i = 0; i < ep.count; i++) {
        const x = ep.getX(i), y = ep.getY(i), z = ep.getZ(i);
        ep.setXYZ(i, x * 0.0058, y * 0.0062 + 0.0058, z * 0.0024);
        const inner = z > 0; // the cupped front of the ear: pinkish, sparse hair
        pushSRGB(fur.color, inner ? [0.62, 0.44, 0.36] : [0.36, 0.28, 0.18]);
        fur.furLen.push(inner ? 0.0004 : 0.0012 + smoothstep(0.6, 1, y) * 0.0035); // tufted rim at the tip
        fur.comb.push(0, 1, 0);
        fur.frost.push(0);
      }
      setFurAttributes(shape, fur);
      shape.computeVertexNormals();
      const ear = furMesh(shape, 5, earMat);
      const base = squirrelHeadFrame(new THREE.Vector3(sd * 0.5, 0.8, -0.3).normalize());
      ear.position.copy(base.p).addScaledVector(base.n, -0.001);
      ear.rotation.set(-0.35, sd * -0.55, sd * -0.3); // open forward and a little out
      this.add(ear);
    }
  }

  /** Whiskers from the whisker pads. */
  #addWhiskers() {
    const rng = mulberry32(31);
    const wpts = [];
    for (const sd of [-1, 1]) {
      for (let k = 0; k < 6; k++) {
        const { p } = squirrelHeadFrame(new THREE.Vector3(sd * 0.32, -0.12 + k * 0.03, 0.94).normalize());
        const w = new THREE.Vector3(sd * (0.7 + rng() * 0.4), (rng() - 0.45) * 0.5, -0.35 + rng() * 0.5).normalize();
        wpts.push(p.clone(), p.clone().addScaledVector(w, 0.022 + rng() * 0.014));
      }
    }
    const lines = new THREE.BufferGeometry().setFromPoints(wpts);
    this.add(new THREE.LineSegments(lines, new THREE.LineBasicMaterial({ color: 0x1a1410, transparent: true, opacity: 0.6 })));
  }
}

/**
 * One squirrel leg: a haunch-to-foot loft hung from a hip pivot (this group),
 * which swings about x.
 */
class SquirrelLeg extends THREE.Group {
  /** @type {boolean} foreleg (true) or hind leg */
  front;
  /** @type {number} -1 or 1: which side of the body */
  side;

  constructor({ x, z, hip, len, foot, front, material }) {
    super();
    this.front = front;
    this.side = Math.sign(x);
    this.position.set(x, front ? 0.05 : 0.055, z);
    const l = loft({
      spine: [new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, -len * 0.5, front ? 0.004 : -0.01), new THREE.Vector3(0, -len, 0.002), new THREE.Vector3(0, -len - 0.003, foot)],
      rows: 14,
      radial: 10,
      radius: (t) => {
        const r = lerp(hip, 0.0045, smoothstep(0, 0.6, t)) * (t > 0.92 ? (1 - t) * 10 + 0.2 : 1);
        return [r, r * (t > 0.75 ? 0.55 : 1)];
      },
      color: (t) => (t > 0.8 ? [0.36, 0.22, 0.12] : [0.72, 0.42, 0.19]),
      furLen: (t) => (t > 0.75 ? 0.0008 : 0.0025),
    });
    this.add(furMesh(l.geometry, 6, material));
  }
}

/** @typedef {'ground' | 'climb' | 'perch' | 'descend'} SquirrelActivity */

/**
 * Douglas squirrel (chickaree), Tamiasciurus douglasii. ~28 cm incl. tail.
 * Olive-brown back, rusty-orange belly, black side stripe and a bushy,
 * flattened tail with a frosted fringe. Shell fur throughout.
 */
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

  constructor() {
    super();
    const bodyMesh = this.#buildBody();
    const tailMesh = this.#buildTail();
    const legMat = makeFurMaterial({ density: 380 });
    for (const s of [-1, 1]) {
      this.#addLeg({ x: s * 0.026, z: -0.05, hip: 0.016, len: 0.045, foot: 0.03, front: false, material: legMat }); // long hind feet
      this.#addLeg({ x: s * 0.02, z: 0.06, hip: 0.009, len: 0.042, foot: 0.012, front: true, material: legMat });
    }

    // Head: sculpted separately, set on the neck facing along the spine.
    this.head = new SquirrelHead();
    this.head.position.set(0, 0.083, 0.128);
    this.head.rotation.x = 0.12; // nose tipped slightly down
    this.add(this.head);

    this.heldCone = new THREE.Mesh(makeConeGeometry('high'), new THREE.MeshStandardMaterial({ color: 0x5f6b2f, roughness: 0.8 }));
    this.heldCone.position.set(0, 0.045, 0.14);
    this.heldCone.rotation.x = 1.4;
    this.heldCone.visible = false;
    this.add(this.heldCone);

    this.furMeshes = [bodyMesh, tailMesh, this.head.skin];
  }

  /** Body (rump to neck). It ends at the neck, inside the separately sculpted head. */
  #buildBody() {
    const grizzle = (t, a) => 0.85 + 0.3 * noise01(t * 40, Math.cos(a) * 6, Math.sin(a) * 6);
    const bodyR = curve1([[0, 0.008], [0.05, 0.034], [0.2, 0.045], [0.42, 0.041], [0.6, 0.035], [0.72, 0.027], [0.82, 0.02], [0.9, 0.012], [1, 0.0]]);
    const body = loft({
      spine: [
        new THREE.Vector3(0, 0.05, -0.09), new THREE.Vector3(0, 0.062, -0.03), new THREE.Vector3(0, 0.062, 0.035),
        new THREE.Vector3(0, 0.07, 0.085), new THREE.Vector3(0, 0.08, 0.11), new THREE.Vector3(0, 0.08, 0.125),
      ],
      rows: 56,
      radial: 30,
      radius: (t, a) => {
        const r = bodyR(t);
        return [r * 0.86, r * (Math.cos(a) < 0 ? 0.9 : 1)];
      },
      color: (t, a) => {
        const up = Math.cos(a);
        const k = grizzle(t, a);
        const olive = [0.4 * k, 0.33 * k, 0.22 * k];
        const rust = [0.78, 0.45, 0.2];
        const buff = [0.88, 0.68, 0.42];
        // Flanks blend from olive back to rusty-orange belly.
        let c = mixRGB(olive, t > 0.55 ? buff : rust, smoothstep(-0.05, -0.45, up));
        // Black lateral stripe (summer coat) along the side of the body.
        const stripe = smoothstep(0.12, 0.0, Math.abs(up + 0.15)) * smoothstep(0.12, 0.22, t) * smoothstep(0.66, 0.55, t);
        c = mixRGB(c, 0.06, stripe * 0.9);
        return c;
      },
      furLen: (t, a) => (t > 0.8 ? 0.004 : Math.cos(a) < -0.3 ? 0.006 : 0.009),
    });
    const mesh = furMesh(body.geometry, 16, makeFurMaterial({ density: 700 }));
    this.add(mesh);
    return mesh;
  }

  /** Tail: flattened bottlebrush, dark with a silvery frosted fringe. */
  #buildTail() {
    this.tail = new THREE.Group();
    this.tail.position.set(0, 0.055, -0.085);
    const tailR = curve1([[0, 0.012], [0.12, 0.026], [0.35, 0.036], [0.75, 0.036], [0.93, 0.028], [1, 0.006]]);
    const tail = loft({
      spine: [
        new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0.01, -0.045), new THREE.Vector3(0, 0.06, -0.08),
        new THREE.Vector3(0, 0.13, -0.08), new THREE.Vector3(0, 0.18, -0.045), new THREE.Vector3(0, 0.2, -0.005),
      ],
      rows: 40,
      radial: 18,
      // The plume's volume is in the shape (wide and flattened), with short fur on top;
      // long shells on a thin core break up into visible layers.
      radius: (t) => {
        const r = tailR(t);
        return [r * 1.25, r * 0.7];
      },
      color: (t, a) => {
        const under = smoothstep(0.2, -0.6, Math.cos(a)) * smoothstep(0.5, 0.0, t);
        const k = 0.8 + 0.4 * noise01(t * 30, a * 3, 1);
        return [lerp(0.34, 0.66, under) * k, lerp(0.29, 0.4, under) * k, lerp(0.22, 0.2, under) * k];
      },
      // Hairs spread sideways: a flat, wide tail as in the photos.
      furLen: (t, a) => (0.008 + 0.012 * Math.abs(Math.sin(a))) * smoothstep(0, 0.15, t),
      comb: (t, a, T, N, S) => S.clone().multiplyScalar(Math.sign(Math.sin(a)) * 0.35).add(T.multiplyScalar(0.55)),
      frost: (t, a) => (0.55 + 0.45 * Math.abs(Math.sin(a))) * smoothstep(0.1, 0.35, t),
    });
    const mesh = furMesh(tail.geometry, 16, makeFurMaterial({ density: 260 }));
    this.tail.add(mesh);
    this.add(this.tail);
    return mesh;
  }

  #addLeg(spec) {
    const leg = new SquirrelLeg(spec);
    this.legs.push(leg);
    this.add(leg);
  }

  /**
   * Pose the tail, legs and held cone for time t (s) during `activity`.
   * @param {number} t
   * @param {SquirrelActivity} activity
   * @param {boolean} awake  false at night: no cone in the paws
   */
  animate(t, activity, awake) {
    const perched = activity === 'perch';
    // Tail: a quick flick while feeding, a gentle sway otherwise.
    this.tail.rotation.x = Math.sin(t * (perched ? 9 : 3)) * (perched ? 0.18 : 0.08);
    // Bounding gait: hind legs together, then forelegs. Still while feeding.
    const gaitSpeed = activity === 'ground' ? 16 : 11;
    for (const l of this.legs) {
      const ph = t * gaitSpeed + (l.front ? Math.PI : 0) + l.side * 0.25;
      l.rotation.x = perched ? (l.front ? -1.0 : 0.15) : Math.sin(ph) * (l.front ? 0.7 : 0.9);
    }
    // While feeding it sits up a little, turning a cone in its forepaws.
    this.heldCone.visible = perched && awake;
    if (this.heldCone.visible) this.heldCone.rotation.y = t * 3;
  }

  /** Draw the fur shells (true) or only the skin layer (false, far away). */
  setFurDetail(full) {
    for (const m of this.furMeshes) m.geometry.setDrawRange(0, full ? Infinity : m.geometry.userData.baseIndexCount);
  }
}

// ===========================================================================
// White-headed woodpecker
// ===========================================================================
const WP_BLACK = [0.018, 0.018, 0.022];
const WP_HEAD_BLACK = [0.02, 0.02, 0.025];

/**
 * White-headed woodpecker, Dryobates albolarvatus. ~22 cm.
 * Climbing pose: +z = up the trunk, +y = out from the bark (its back).
 * Black body with a white wing patch, white head with a red nape (male).
 */
export class Woodpecker extends THREE.Group {
  /** @type {THREE.Group} head pivot (nods about x to peck) */
  head;

  constructor() {
    super();
    const body = this.#buildBody();
    this.#addWings();
    this.#addTail();
    this.head = this.#buildHead();
    body.curve.getPointAt(0.84, this.head.position);
    this.head.position.y += 0.006;
    this.add(this.head);
    this.#addFeet();
  }

  #buildBody() {
    const R = curve1([[0, 0.008], [0.08, 0.015], [0.3, 0.028], [0.55, 0.031], [0.68, 0.022], [0.78, 0.017], [0.9, 0.009], [1, 0.0]]);
    const white = [0.9, 0.9, 0.88];
    const body = loft({
      spine: [
        new THREE.Vector3(0, 0.026, -0.075), new THREE.Vector3(0, 0.033, -0.02), new THREE.Vector3(0, 0.036, 0.035),
        new THREE.Vector3(0, 0.045, 0.072), new THREE.Vector3(0, 0.05, 0.1), new THREE.Vector3(0, 0.046, 0.122),
      ],
      rows: 48,
      radial: 28,
      radius: (t, a) => {
        const r = R(t);
        return [r * 0.92, r * (Math.cos(a) < 0 ? 0.92 : 1)];
      },
      color: (t, a) => {
        const up = Math.cos(a);
        // Neck: white throat in front (the head's markings are on the skull, below).
        return (t > 0.62 && up < -0.2) || (t > 0.74 && up < 0.3) ? white : WP_BLACK;
      },
    });
    this.add(shadowMesh(body.geometry, featherMaterial({ repeat: [8, 10] })));
    return body;
  }

  /** Folded wings along the sides, with the white primary patch as a bar. */
  #addWings() {
    const wingR = curve1([[0, 0.012], [0.25, 0.021], [0.8, 0.016], [1, 0.003]]);
    for (const s of [-1, 1]) {
      const w = loft({
        spine: [new THREE.Vector3(s * 0.024, 0.05, 0.055), new THREE.Vector3(s * 0.028, 0.052, 0.0), new THREE.Vector3(s * 0.02, 0.046, -0.075)],
        rows: 24,
        radial: 14,
        radius: (t) => {
          const r = wingR(t);
          return [r * 0.28, r];
        },
        color: (t, a) => {
          // White primary patch: a short bar low on the outer face of the folded wing.
          const outer = Math.sin(a) * s > 0.2;
          const patch = t > 0.5 && t < 0.58 && outer && Math.cos(a) < -0.1;
          return patch ? [0.88, 0.88, 0.86] : WP_BLACK;
        },
      });
      this.add(shadowMesh(w.geometry, featherMaterial({ repeat: [3, 6] })));
    }
  }

  /** Stiff, pointed tail feathers braced against the bark. */
  #addTail() {
    const tailGeo = [];
    for (let k = -2; k <= 2; k++) {
      const shape = new THREE.Shape();
      const L = 0.07 - Math.abs(k) * 0.006;
      shape.moveTo(-0.006, 0);
      shape.lineTo(-0.0055, L * 0.75);
      shape.lineTo(0, L);
      shape.lineTo(0.0055, L * 0.75);
      shape.lineTo(0.006, 0);
      const f = new THREE.ShapeGeometry(shape);
      f.rotateX(Math.PI / 2 + 0.35); // point backward (-z) and down to the bark (-y)
      f.rotateY(Math.PI);
      f.rotateY(k * 0.09);
      f.translate(k * 0.004, 0.026, -0.07);
      tailGeo.push(f);
    }
    this.add(shadowMesh(mergeGeometries(tailGeo), new THREE.MeshStandardMaterial({ color: 0x0a0a0c, roughness: 0.5, side: THREE.DoubleSide })));
  }

  /**
   * Head: a rounded skull at the top of the neck, painted from reference
   * photos: all-white head and throat, a black line running back from the eye,
   * and the male's red patch on the back of the crown. Pivots to peck.
   */
  #buildHead() {
    const head = new THREE.Group();
    const HR = [0.0215, 0.021, 0.025]; // half-width, half-height, half-length (m)
    const skullGeo = new THREE.SphereGeometry(1, 48, 32);
    const p = skullGeo.attributes.position, col = [], d = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      d.fromBufferAttribute(p, i); // unit direction: +x left, +y back of bird, +z forward
      let c = [0.93, 0.93, 0.9];
      const side = Math.abs(d.x);
      // Black stripe from behind the eye back to the nape.
      if (side > 0.55 && d.y > -0.05 && d.y < 0.38 && d.z < 0.25 && d.z > -0.75) c = WP_HEAD_BLACK;
      // Red nape patch: back of the crown.
      if (d.y > 0.35 && d.z < -0.25) c = [0.72, 0.05, 0.05];
      // Black hind neck below the nape, blending into the black back.
      if (d.z < -0.7 && d.y > -0.3) c = WP_HEAD_BLACK;
      pushSRGB(col, c);
    }
    skullGeo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const skull = shadowMesh(skullGeo, featherMaterial({ repeat: [6, 5] }));
    skull.scale.set(...HR);
    head.add(skull);
    // Point on the skull surface in direction (x, y, z), pushed `inset` metres inward.
    const onSkull = (x, y, z, inset = 0) => {
      const u = new THREE.Vector3(x, y, z).normalize();
      const s = new THREE.Vector3(u.x * HR[0], u.y * HR[1], u.z * HR[2]);
      return s.addScaledVector(s.clone().normalize(), -inset);
    };
    // Chisel bill: straight, dark, about as long as the head, angled slightly
    // toward the bark (-y) as when foraging.
    const billDir = new THREE.Vector3(0, -0.22, 1).normalize();
    const billGeo = new THREE.ConeGeometry(0.0058, 0.03, 12).translate(0, 0.015, 0);
    billGeo.scale(1, 1, 0.8); // a little deeper than wide
    const bill = shadowMesh(billGeo, new THREE.MeshStandardMaterial({ color: 0x232326, roughness: 0.3 }));
    bill.quaternion.copy(quatFromY(billDir));
    bill.position.copy(onSkull(0, -0.22, 1, 0.004));
    head.add(bill);
    // Eyes: dark, set into the sides of the head just ahead of the black stripe.
    for (const sd of [-1, 1]) {
      const dir = new THREE.Vector3(sd * 0.82, 0.22, 0.52).normalize();
      head.add(embeddedEye(onSkull(dir.x, dir.y, dir.z), dir, 0.0034, 0.0022));
    }
    return head;
  }

  /** Zygodactyl feet gripping the bark (two toes forward, two back). */
  #addFeet() {
    const footMat = new THREE.MeshStandardMaterial({ color: 0x3a3a3e, roughness: 0.6 });
    for (const s of [-1, 1]) {
      for (const [dz, dx] of [[0.012, 0.004], [0.011, -0.002], [-0.01, 0.005], [-0.009, -0.003]]) {
        const toe = new THREE.Mesh(new THREE.CapsuleGeometry(0.0013, Math.abs(dz), 3, 5), footMat);
        toe.rotation.x = Math.PI / 2;
        toe.position.set(s * 0.016 + s * dx, 0.004, 0.012 + dz / 2);
        this.add(toe);
      }
    }
  }

  /**
   * Pose the head for time t (s): drum into the bark while pecking, else hold
   * it slightly raised.
   */
  animate(t, pecking) {
    this.head.rotation.x = pecking ? Math.max(0, Math.sin(t * 38)) * 0.45 : -0.1;
  }
}

// ===========================================================================
// Longhorn cone beetle
// ===========================================================================
const BEETLE_RED_BROWN = [0.36, 0.08, 0.05]; // head, thorax, shoulders, legs, antennae

/**
 * Longhorn cone beetle (Phymatodes), ~1 cm, shown 2.5x. Glossy, pitted:
 * black wing covers with red-brown shoulders and two white bands.
 */
export class Beetle extends THREE.Group {
  /** @type {THREE.Mesh[]} left and right antennae (sway about y) */
  antennae = [];

  constructor() {
    super();
    this.#buildBody();
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.00055, 8, 6), eyeMaterial());
      eye.position.set(s * 0.0011, 0.0021, 0.0057);
      this.add(eye);
    }
    const limb = new THREE.MeshStandardMaterial({ color: 0x5a1a10, roughness: 0.45 });
    this.#addAntennae(limb);
    this.#addLegs(limb);
    this.scale.setScalar(2.5); // shown 2.5x life size
    this.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  }

  #buildBody() {
    // Satin, slightly glossy elytra. Standard (not Physical) for fast shader compiles.
    const shell = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38 });
    const pits = (t, a) => 0.85 + 0.25 * noise01(t * 60, Math.cos(a) * 12, Math.sin(a) * 12);
    const elytraW = curve1([[0, 0.0004], [0.12, 0.0018], [0.3, 0.0024], [0.9, 0.0026], [1, 0.0024]]);
    // Elytra: long, parallel-sided, domed, rounded at the tip, with a central seam.
    const elytra = loft({
      spine: [new THREE.Vector3(0, 0.0018, -0.0062), new THREE.Vector3(0, 0.0024, -0.002), new THREE.Vector3(0, 0.0022, 0.0016)],
      rows: 30,
      radial: 28,
      radius: (t, a) => {
        const w = elytraW(t);
        const seam = 1 - 0.06 * smoothstep(0.25, 0.0, Math.abs(Math.sin(a))) * (Math.cos(a) > 0 ? 1 : 0);
        return [w, w * (Math.cos(a) > 0 ? 0.75 : 0.45) * seam];
      },
      // P. nitidus (from photos): glossy black wing covers with red-brown
      // shoulders and two narrow white bands across them.
      color: (t, a) => {
        const k = pits(t, a);
        const seam = Math.cos(a) > 0 && Math.abs(Math.sin(a)) < 0.06 ? 0.4 : 1;
        const side = Math.sin(a);
        const band = (c, w) => smoothstep(w, w * 0.4, Math.abs(t - c - side * 0.03)) * (Math.cos(a) > -0.2 ? 1 : 0);
        let c = mixRGB([0.03, 0.025, 0.028], BEETLE_RED_BROWN, smoothstep(0.45, 0.75, t)); // wing covers reddish at the base (front), dark toward the tip
        c = mixRGB(c, 0.86, Math.max(band(0.62, 0.035), band(0.36, 0.03)));
        return c.map((v) => v * k * seam);
      },
    });
    const pronW = curve1([[0, 0.0016], [0.45, 0.0021], [1, 0.0012]]);
    const pronotum = loft({
      spine: [new THREE.Vector3(0, 0.0021, 0.0014), new THREE.Vector3(0, 0.0023, 0.003), new THREE.Vector3(0, 0.002, 0.0045)],
      rows: 16,
      radial: 20,
      radius: (t) => {
        const w = pronW(t);
        return [w, w * 0.8];
      },
      color: (t, a) => BEETLE_RED_BROWN.map((v) => v * 0.9 * pits(t + 3, a)),
    });
    const headW = curve1([[0, 0.0012], [0.5, 0.0013], [1, 0.0004]]);
    const head = loft({
      spine: [new THREE.Vector3(0, 0.0019, 0.0043), new THREE.Vector3(0, 0.0017, 0.0058), new THREE.Vector3(0, 0.0012, 0.0068)],
      rows: 12,
      radial: 16,
      radius: (t) => {
        const w = headW(t);
        return [w, w * 0.8];
      },
      color: () => BEETLE_RED_BROWN.map((v) => v * 0.75),
    });
    for (const part of [elytra, pronotum, head]) this.add(new THREE.Mesh(part.geometry, shell));
  }

  /** Segmented antennae, about body length, sweeping back. */
  #addAntennae(material) {
    for (const s of [-1, 1]) {
      const c = new THREE.CatmullRomCurve3([
        new THREE.Vector3(s * 0.0009, 0.0024, 0.0062), new THREE.Vector3(s * 0.0035, 0.0045, 0.0075),
        new THREE.Vector3(s * 0.0075, 0.0042, 0.0045), new THREE.Vector3(s * 0.0098, 0.0028, -0.0015),
      ]);
      const segs = [];
      for (let k = 0; k < 11; k++) {
        const a = c.getPointAt(k / 11), b = c.getPointAt((k + 0.9) / 11);
        const len = a.distanceTo(b);
        const seg = new THREE.CylinderGeometry(0.00022, 0.00028, len, 5).translate(0, len / 2, 0);
        seg.applyQuaternion(quatFromY(b.clone().sub(a).normalize()));
        seg.translate(a.x, a.y, a.z);
        segs.push(seg);
      }
      const m = new THREE.Mesh(mergeGeometries(segs), material);
      this.add(m);
      this.antennae.push(m);
    }
  }

  /** Legs: coxa -> clubbed femur -> thin tibia -> tarsus. */
  #addLegs(material) {
    /** A limb segment of `geometry` spanning a -> b, its centre at fraction `at`. */
    const segment = (geometry, a, b, at) => {
      const m = new THREE.Mesh(geometry, material);
      m.position.copy(a).lerp(b, at);
      m.quaternion.copy(quatFromY(b.clone().sub(a).normalize()));
      return m;
    };
    for (const s of [-1, 1]) {
      for (const [z, spread] of [[0.0032, 0.9], [0.0008, 0.0], [-0.0018, -0.9]]) {
        const hip = new THREE.Vector3(s * 0.0012, 0.0012, z);
        const knee = hip.clone().add(new THREE.Vector3(s * 0.0022, 0.0008, spread * 0.0009));
        const foot = knee.clone().add(new THREE.Vector3(s * 0.0012, -0.0024, spread * 0.0018));
        const femur = segment(new THREE.CapsuleGeometry(0.00042, hip.distanceTo(knee) * 0.7, 3, 6), hip, knee, 0.55);
        const tibia = segment(new THREE.CylinderGeometry(0.00016, 0.00022, knee.distanceTo(foot), 5), knee, foot, 0.5);
        this.add(femur, tibia);
      }
    }
  }

  /** Antennae feel around, for time t (s). */
  animate(t) {
    for (const [k, an] of this.antennae.entries()) an.rotation.y = Math.sin(t * 2.3 + k * 1.7) * 0.12;
  }
}

// ===========================================================================
// Common raven
// ===========================================================================

/** @typedef {{ shoulder: THREE.Group, hand: THREE.Group, side: number }} RavenWing */

/**
 * Common raven, Corvus corax. Wingspan ~1.2 m. Slotted primaries, wedge tail.
 * Shown soaring, as a black silhouette against the sky.
 */
export class Raven extends THREE.Group {
  /** @type {RavenWing[]} each wing hinges at the shoulder and folds at the wrist (hand) */
  wings = [];

  constructor() {
    super();
    // Matte, near-black plumage: a sheen layer catches the bright sky and turns
    // the bird pale grey, which hides it against the sky.
    const black = new THREE.MeshStandardMaterial({ color: 0x040405, roughness: 0.7, side: THREE.DoubleSide });
    const R = curve1([[0, 0.02], [0.2, 0.05], [0.5, 0.058], [0.72, 0.046], [0.82, 0.04], [0.92, 0.033], [1, 0.012]]);
    const body = loft({
      spine: [new THREE.Vector3(0, 0, -0.2), new THREE.Vector3(0, 0, -0.05), new THREE.Vector3(0, 0.01, 0.08), new THREE.Vector3(0, 0.02, 0.17), new THREE.Vector3(0, 0.02, 0.22)],
      rows: 30,
      radial: 18,
      radius: (t) => [R(t), R(t) * 0.9],
    });
    this.add(new THREE.Mesh(body.geometry, black));
    // Heavy, arched beak.
    const beak = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.075, 8), black);
    beak.scale.set(0.8, 1, 1.2);
    beak.rotation.x = Math.PI / 2 + 0.08;
    beak.position.set(0, 0.016, 0.255);
    this.add(beak);
    for (const side of [-1, 1]) this.#addWing(side, black);
    // Wedge-shaped tail of overlapping feathers.
    const tail = [];
    for (let k = -3; k <= 3; k++) {
      const f = new THREE.ShapeGeometry(featherShape(0.2 - Math.abs(k) * 0.02, 0.055));
      f.rotateZ(Math.PI + k * 0.12);
      f.rotateX(Math.PI / 2);
      f.translate(0, 0, -0.18);
      tail.push(f);
    }
    this.add(new THREE.Mesh(mergeGeometries(tail), black));
  }

  #addWing(side, material) {
    const shoulder = new THREE.Group();
    shoulder.position.set(side * 0.04, 0.02, 0.04);
    // Arm: broad inner wing with a serrated trailing edge of secondaries.
    const arm = new THREE.Shape();
    arm.moveTo(0, 0.06);
    arm.lineTo(0.3, 0.05);
    for (let k = 0; k <= 8; k++) arm.lineTo(0.3 - k * 0.0375, -0.16 + (k % 2) * 0.018 + k * 0.004);
    arm.lineTo(0, -0.12);
    const armGeo = new THREE.ShapeGeometry(arm);
    armGeo.rotateX(Math.PI / 2); // leading edge (+y in the shape) faces forward (+z)
    if (side < 0) armGeo.scale(-1, 1, 1);
    shoulder.add(new THREE.Mesh(armGeo, material));
    // Hand: separated, fingered primaries (the raven's slotted wingtip).
    const hand = new THREE.Group();
    hand.position.set(side * 0.3, 0, 0.0);
    const prim = [];
    for (let k = 0; k < 6; k++) {
      const f = new THREE.ShapeGeometry(featherShape(0.24 - k * 0.012, 0.05));
      f.rotateZ(-Math.PI / 2 + (k - 2.5) * 0.17);
      f.rotateX(Math.PI / 2);
      f.translate(0.005, 0, 0.03 - k * 0.032);
      prim.push(f);
    }
    const handGeo = mergeGeometries(prim);
    if (side < 0) handGeo.scale(-1, 1, 1);
    hand.add(new THREE.Mesh(handGeo, material));
    shoulder.add(hand);
    this.add(shoulder);
    this.wings.push({ shoulder, hand, side });
  }

  /** Raise (+) or lower (-) both wings by `flap` radians; the wrist folds on the upstroke. */
  animate(flap) {
    for (const { shoulder, hand, side } of this.wings) {
      shoulder.rotation.z = side * flap;
      hand.rotation.z = side * Math.max(0, -flap) * 0.9;
    }
  }
}

// Factory shorthands (kept for existing callers).
export const makeSquirrel = () => new Squirrel();
export const makeWoodpecker = () => new Woodpecker();
export const makeBeetle = () => new Beetle();
export const makeRaven = () => new Raven();
