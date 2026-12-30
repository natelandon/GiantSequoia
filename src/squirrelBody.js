import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { furGeometry, setFurAttributes, makeFurMaterial, TAU } from './animalKit.js';
import { lerp, clamp, smoothstep } from './util.js';
import modelUrl from './models/squirrel-body.glb?url';

// ---------------------------------------------------------------------------
// The squirrel's body and legs: one skin over a skeleton, sculpted, painted
// and rigged in Blender by scripts/build-squirrel.py. Here it gets its fur and
// its movement. The paws are placed first (planted while they carry weight);
// the hips, knees, shoulders and elbows then bend to reach them.
//
// Local axes: +z forward (nose), +y up, +x the squirrel's left; ground y = 0.
// ---------------------------------------------------------------------------

const FUR_LAYERS = 13;
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);

/** Load the model: { skin, paws } geometry and `joints`, each bone's { name, parent, at }. */
async function loadModel() {
  const { scene } = await new GLTFLoader().loadAsync(modelUrl);
  scene.updateMatrixWorld(true);
  const meshes = [];
  scene.traverse((o) => o.isSkinnedMesh && meshes.push(o));
  const { bones } = meshes[0].skeleton;
  const joints = bones.map((b) => ({ name: b.name, parent: bones.indexOf(b.parent), at: b.getWorldPosition(new THREE.Vector3()) }));
  const furred = (mesh) => {
    const g = mesh.geometry, hair = g.attributes._hair, h = new THREE.Vector3();
    // `_hair` is the way the hair lies; its length is the hair's length.
    const comb = [], furLen = [];
    for (let i = 0; i < hair.count; i++) {
      h.fromBufferAttribute(hair, i);
      furLen.push(h.length());
      comb.push(...h.normalize());
    }
    const { color } = g.attributes, linear = [];
    for (let i = 0; i < color.count; i++) linear.push(color.getX(i), color.getY(i), color.getZ(i));
    g.deleteAttribute('_hair');
    setFurAttributes(g, { color: linear, furLen, comb, frost: new Array(hair.count).fill(0) });
    return g;
  };
  const isSkin = (m) => m.name === 'skin';
  const paws = furred(meshes.find((m) => !isSkin(m)));
  paws.setAttribute('aShell', new THREE.Float32BufferAttribute(new Float32Array(paws.attributes.position.count), 1)); // bare: skin only
  return { skin: furred(meshes.find(isSkin)), paws, joints };
}

let model = null;
/** Resolves once the model is in memory; needed before a SquirrelBody is made. */
export const squirrelBodyReady = loadModel().then((m) => { model = m; });

/** One bound in fractions of a stride: when each paw lands, and how long it carries weight. */
const GAIT = { fore: { 1: 0, [-1]: 0.08 }, hind: { 1: 0.5, [-1]: 0.56 }, carry: 0.21, bunched: 0.4, stretched: 0.9 };
/** Stride length in metres: the paws are planted for `carry` of it. */
export const STRIDE = 0.4;

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3(), _n = new THREE.Vector3(), _p = new THREE.Vector3();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion();

/** Rotation whose x axis is `along` and whose y axis is `hinge` (square to it). */
const frame = (along, hinge) => new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(along, hinge, _p.crossVectors(along, hinge)));

/** One leg: upper and lower bone, foot and toes, bent to put its paw where asked. */
class Leg {
  constructor(bones, joints, { side, front }) {
    const tag = side > 0 ? 'L' : 'R';
    this.side = side;
    this.front = front;
    const names = (front ? ['arm', 'forearm', 'hand', 'handToes'] : ['thigh', 'shin', 'foot', 'footToes']).map((n) => n + tag);
    [this.upper, this.lower, this.foot, this.toes] = names.map((n) => bones[n]);
    const [hip, knee, ankle, toe] = names.map((n) => joints.find((j) => j.name === n).at);
    this.hipOffset = this.upper.position.clone();
    this.rest = toe.clone(); // where the ball of the paw stands at ease
    this.heel = ankle.clone().sub(toe); // from the ball of the paw to the ankle
    this.l1 = knee.distanceTo(hip);
    this.l2 = ankle.distanceTo(knee);
    // The rest pose's own bone directions and hinge axis.
    const d = ankle.clone().sub(hip).normalize(), out = knee.clone().sub(hip);
    const hinge = out.addScaledVector(d, -out.dot(d)).normalize().cross(d).normalize();
    this.upper0 = frame(knee.clone().sub(hip).normalize(), hinge).invert();
    this.lower0 = frame(ankle.clone().sub(knee).normalize(), hinge).invert();
  }

  /**
   * Stand the ball of the paw at `toe`, turned out by `yaw`, its heel raised by
   * `lift` radians and the toes drooping by `droop`. `bodyTurn` and the hip's
   * position `hip` describe the bone the leg hangs from, all in body space.
   */
  reach(hip, bodyTurn, { toe, yaw, lift, droop }) {
    const { l1, l2 } = this;
    const turn = new THREE.Quaternion().setFromAxisAngle(Y, this.side * yaw);
    const foot = turn.clone().multiply(_q.setFromAxisAngle(X, lift + droop));
    _d.copy(this.heel).applyQuaternion(foot).add(toe).sub(hip);
    const length = clamp(_d.length(), Math.abs(l1 - l2) + 0.004, (l1 + l2) * 0.985);
    _d.normalize();
    // Knees point forward and a little out; elbows back.
    const pole = this.front ? _n.set(this.side * 0.35, 0, -1) : _n.set(this.side * 0.45, 0.35, 1);
    pole.addScaledVector(_d, -pole.dot(_d)).normalize();
    const along = (l1 * l1 + length * length - l2 * l2) / (2 * length), across = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    _a.copy(_d).multiplyScalar(along).addScaledVector(pole, across); // hip to knee
    _b.copy(_d).multiplyScalar(length).sub(_a).normalize(); // knee to ankle
    _a.normalize();
    const hinge = pole.clone().cross(_d).normalize();
    const upper = frame(_a, hinge).multiply(this.upper0), lower = frame(_b, hinge).multiply(this.lower0);
    this.upper.quaternion.copy(bodyTurn).invert().multiply(upper);
    this.lower.quaternion.copy(upper).invert().multiply(lower);
    this.foot.quaternion.copy(lower).invert().multiply(foot);
    this.toes.quaternion.setFromAxisAngle(X, -lift);
  }
}

export class SquirrelBody extends THREE.Group {
  /** Where the head and tail join on, in this group's space; updated by pose(). */
  headAt = new THREE.Vector3();
  tailAt = new THREE.Vector3();
  /** @type {THREE.SkinnedMesh} the furred skin (its fur layers are LOD-switched) */
  skin;
  #bones = {};
  #rest = {};
  #legs = [];

  constructor() {
    super();
    // Bones with no rotation of their own, so every turn is about the body's axes.
    const bones = model.joints.map(({ name }) => Object.assign(new THREE.Bone(), { name }));
    model.joints.forEach(({ name, parent, at }, i) => {
      bones[i].position.copy(at);
      if (parent >= 0) {
        bones[i].position.sub(model.joints[parent].at);
        bones[parent].add(bones[i]);
      } else this.add(bones[i]);
      this.#bones[name] = bones[i];
      this.#rest[name] = at;
    });
    this.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(bones);
    const material = makeFurMaterial({ density: 1100, roughness: 1 });
    const add = (geometry) => {
      const mesh = new THREE.SkinnedMesh(geometry, material);
      mesh.castShadow = true;
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0.07, 0), 0.2); // holds in every pose
      this.add(mesh);
      mesh.bind(skeleton, new THREE.Matrix4());
      return mesh;
    };
    this.skin = add(furGeometry(model.skin, FUR_LAYERS));
    add(model.paws);
    for (const side of [1, -1]) for (const front of [false, true]) this.#legs.push(new Leg(this.#bones, model.joints, { side, front }));
  }

  /**
   * Pose the body. All are 0..1 unless noted.
   * @param {object} p
   * @param {number} p.run  how fully it is bounding
   * @param {number} p.stride  strides run so far (its fraction is the point in the bound)
   * @param {number} p.sit  sitting up on its haunches
   * @param {number} p.feed  forepaws at the mouth (1) or resting on the chest (0) when sitting
   * @param {number} p.grip  flattened on a trunk with its legs spread
   * @param {number} p.headDown  hind feet turned back to hang from, as squirrels do coming down
   * @param {number} p.lift  raising the head and neck, radians
   * @param {number} p.breath  -1..1
   */
  pose({ run, stride, sit, feed, grip, headDown, lift, breath }) {
    const B = this.#bones, stand = 1 - sit;
    const at = stride - Math.floor(stride);
    const wave = (peak) => Math.cos(TAU * (at - peak));
    // Spine: arched as the hind feet swing past, hollow at full stretch.
    const bend = run * wave(GAIT.bunched) * lerp(1, 0.6, grip);
    const air = run * lerp(1, 0.25, grip) * (0.009 * (1 + wave(GAIT.stretched)) + 0.003 * (1 + wave(GAIT.bunched)));
    const rest = this.#rest;
    B.pelvis.position.set(0, lerp(rest.pelvis.y - 0.013 * grip - 0.004 * bend + air, 0.029, sit), lerp(rest.pelvis.z + 0.008 * bend, -0.043, sit));
    const turns = {
      pelvis: lerp(-0.3 * bend, -0.97, sit),
      loin: lerp(0.3 * bend, 0.08, sit),
      chest: lerp(0.3 * bend, 0.5, sit),
      neck: lerp(-0.28 * bend, 0.3, sit) - lift,
    };
    // Follow the spine forward, keeping each bone's place and turn in body space.
    const spine = { pos: {}, turn: {} };
    let angle = 0, parent = null;
    for (const name of ['pelvis', 'loin', 'chest', 'neck']) {
      const b = B[name];
      b.rotation.x = turns[name];
      spine.pos[name] = parent ? b.position.clone().applyQuaternion(spine.turn[parent]).add(spine.pos[parent]) : b.position.clone();
      angle += turns[name];
      spine.turn[name] = new THREE.Quaternion().setFromAxisAngle(X, angle);
      parent = name;
    }
    B.chest.scale.set(1 + 0.018 * breath, 1 + 0.012 * breath, 1);
    const on = (name, y, z, out) => out.set(0, y - rest[name].y, z - rest[name].z).applyQuaternion(spine.turn[name]).add(spine.pos[name]);
    on('neck', 0.0785, 0.092, this.headAt);
    on('pelvis', 0.046, -0.072, this.tailAt);

    const toe = new THREE.Vector3(), hip = new THREE.Vector3(), hand = new THREE.Vector3();
    for (const leg of this.#legs) {
      const { front, side } = leg, from = front ? 'chest' : 'pelvis';
      // At ease, or clinging to bark: forepaws ahead, hind paws braced behind.
      toe.copy(leg.rest);
      toe.x = side * lerp(Math.abs(toe.x), front ? 0.036 : 0.041, grip);
      toe.z += grip * (front ? 0.012 : lerp(-0.008, -0.062, headDown) * lerp(1, 0.75, run));
      let yaw = grip * (front ? 0.35 : lerp(0.5, 2.5, headDown)), heelUp = 0, droop = 0;

      // Bounding: planted, the paw stays put while the body passes over it; then
      // it lifts and swings forward to land again.
      if (run > 0) {
        const since = (at - GAIT[front ? 'fore' : 'hind'][side] + 1) % 1, half = (STRIDE * GAIT.carry) / 2;
        if (since < GAIT.carry) {
          const k = since / GAIT.carry;
          toe.z += run * lerp(half, -half, k);
          heelUp = run * smoothstep(0.45, 1, k) * (front ? 0.7 : 0.9);
        } else {
          const k = (since - GAIT.carry) / (1 - GAIT.carry);
          toe.z += run * lerp(-half, half, smoothstep(0, 1, k));
          toe.y += run * Math.sin(Math.PI * k) ** 0.8 * lerp(0.021, 0.008, grip);
          heelUp = run * (1 - smoothstep(0, 0.5, k)) * (front ? 0.7 : 0.9);
          droop = run * Math.sin(Math.PI * k) * 0.5;
        }
      }
      // Sitting up: hind feet flat beneath it, forepaws held to the mouth or chest.
      if (sit > 0) {
        if (front) {
          hand.set(side * lerp(0.0135, 0.0225, feed), this.headAt.y - lerp(0.05, 0.034, feed), this.headAt.z + lerp(0.008, 0.026, feed));
          toe.lerp(hand, sit);
          droop = lerp(droop, lerp(0.7, -0.1, feed), sit);
          yaw = lerp(yaw, -0.45, sit);
        } else {
          toe.lerp(hand.set(side * 0.026, leg.rest.y, 0.006), sit);
          yaw = lerp(yaw, 0.2, sit);
        }
      }
      // The shoulder blade slides with the foreleg's swing.
      leg.upper.position.copy(leg.hipOffset);
      leg.upper.position.z += stand * clamp((toe.z - leg.rest.z) * (front ? 0.22 : 0.08), -0.01, 0.01);
      hip.copy(leg.upper.position).applyQuaternion(spine.turn[from]).add(spine.pos[from]);
      leg.reach(hip, spine.turn[from], { toe, yaw, lift: heelUp, droop });
    }
  }

  /** Draw every fur layer (true) or only the skin (false, far away). */
  setFurDetail(full) {
    this.skin.geometry.setDrawRange(0, full ? Infinity : this.skin.geometry.userData.baseIndexCount);
  }
}
