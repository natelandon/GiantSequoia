import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loft, curve1, sweep, roundedRing, coloredGeometry, weldSeam, featherOn, featherCoat, featherMaterial, mixRGB, noise01, wingbeat, pushSRGB, shadowMesh, TAU } from './animalKit.js';
import { smoothstep, lerp, clamp } from './util.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const deg = THREE.MathUtils.degToRad;

// Colours picked from photos (sRGB).
const BLACK = [0.06, 0.06, 0.066];
const WHITE = [0.93, 0.92, 0.89];
const RED = [0.76, 0.12, 0.07];
const BILL = [0.25, 0.25, 0.27];
const LENGTH = 0.22; // bill tip to tail tip (m)

// Joints, in the model's own units (before it is scaled to LENGTH). The feet
// hold still and the tail props against the bark; the body rocks between them.
const RUMP = V(0, 0.034, -0.05); // the body rocks, and the tail hinges, about this
// Open wing, for the bird's left (+x): shoulder, wrist and the end of the hand.
const SHOULDER = V(0.016, 0.066, 0.05);
const WRIST = V(0.1, 0.068, 0.066);
const HAND_END = V(0.148, 0.068, 0.058);
const ARM_PART = 0.6; // share of the wing's feathers carried by the arm
const NECK = V(0, 0.065, 0.084); // base of the neck
const HEAD = V(0, 0.0715, 0.119); // head pivot
const FEET = 0.033; // how far up (z) the feet grip
const TAIL_TIP = V(0, 0.003, -0.132);
const BILL_TIP = V(0, -0.0036, 0.0445); // from the head pivot
const BITE = 0.0012; // how far the tip sinks into the bark

// Poses, timed and measured from video of wild birds. Angles in radians:
// `lean` tips the body away from the bark, `neck` bends the neck toward it,
// `bill` is the bill's angle from straight up the trunk (PI / 2 = square to the
// bark), `yaw` turns the head to the bird's left.
const BACK = { lean: 0.42, neck: -0.05, bill: 1.2, yaw: 0 }; // drawn back, about to strike
const HIT = { lean: 0, neck: 0.25, bill: 1.36, yaw: 0 }; // bill in the bark; `lean` is solved to reach it
const FLYING = { lean: -0.2, neck: -0.12, bill: 0.12, yaw: 0 }; // stretched out level
const BLOW = 0.21; // s from one strike to the next
const mixPose = (a, b, k) => ({ lean: lerp(a.lean, b.lean, k), neck: lerp(a.neck, b.neck, k), bill: lerp(a.bill, b.bill, k), yaw: lerp(a.yaw, b.yaw, k) });
/** Repeatable random number 0..1 for a whole number n. */
const chance = (n) => { const x = Math.sin(n * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };

/**
 * White-headed woodpecker, Dryobates albolarvatus (male), ~22 cm, clinging to
 * bark: black, with a white face and throat, a red patch on the back of the
 * head, a thin dark line behind the eye, and a white streak where the bases of
 * the folded primaries show.
 *
 * Axes: the bark is the plane y = 0; +z = up the trunk (head), +y = away from
 * the bark (the bird's back), +x = the bird's left.
 */
export class Woodpecker extends THREE.Group {
  /** @type {THREE.Group} head pivot, carried by the neck */
  head = new THREE.Group();
  #bones = { feet: new THREE.Bone(), body: new THREE.Bone(), neck: new THREE.Bone(), tail: new THREE.Bone(), grip: new THREE.Bone() };
  /** @type {{ side: number, arm: THREE.Bone, hand: THREE.Bone, mesh?: THREE.SkinnedMesh }[]} */
  #wings = [-1, 1].map((side) => ({ side, arm: new THREE.Bone(), hand: new THREE.Bone() }));

  constructor() {
    super();
    const plumage = featherMaterial({ roughness: 0.62, bumpScale: 0.35 });
    const horn = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38 });
    const eyes = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08 });
    const feathers = [], tail = [], thighs = [], bare = [];
    this.#buildBody(feathers);
    this.#buildTail(tail);
    for (const side of [-1, 1]) {
      this.#buildFoot(side, thighs, bare);
    }
    this.#buildHead(plumage, horn, eyes);
    const leg = (x, y) => ['grip', 'body', smoothstep(0.009, 0.034, y)]; // stretches as the body rocks
    for (const wing of this.#wings) {
      const { side, arm, hand } = wing;
      arm.position.set(side * SHOULDER.x, SHOULDER.y, SHOULDER.z).sub(RUMP);
      hand.position.copy(WRIST).sub(SHOULDER).setX(side * (WRIST.x - SHOULDER.x));
      this.#bones[`arm${side}`] = arm;
      this.#bones[`hand${side}`] = hand;
      this.#bones.body.add(arm);
      arm.add(hand);
    }
    const [right, left] = this.#wings.map(({ side }) => {
      const parts = [];
      this.#buildWing(side, parts);
      const geometry = mergeGeometries(parts), onHand = geometry.attributes.onHand;
      geometry.deleteAttribute('onHand');
      return [geometry, plumage.clone(), (x, y, z, i) => [`arm${side}`, `hand${side}`, onHand.getX(i)]];
    });
    const meshes = this.#rig([
      right, left,
      [mergeGeometries(feathers), plumage, (x, y, z) => ['body', 'neck', smoothstep(0.076, 0.1, z)]],
      [mergeGeometries(tail), plumage, () => ['tail', 'tail', 0]],
      [mergeGeometries(thighs), plumage, leg],
      [mergeGeometries(bare), horn, leg],
    ]);
    this.#wings.forEach((wing, i) => { wing.mesh = meshes[i]; });
    const box = new THREE.Box3().setFromObject(this);
    this.scale.setScalar(LENGTH / (box.max.z - box.min.z));
  }

  /** Hang the parts on the joints. Each part's `weigh` gives two bones and how far (0..1) a point follows the second. */
  #rig(parts) {
    const { feet, body, neck, tail, grip } = this.#bones;
    body.position.copy(RUMP);
    tail.position.copy(RUMP);
    neck.position.copy(NECK).sub(RUMP);
    this.head.position.copy(HEAD).sub(NECK);
    this.add(feet);
    feet.add(body, tail, grip);
    body.add(neck);
    neck.add(this.head);
    this.updateMatrixWorld(true);
    const names = Object.keys(this.#bones);
    const skeleton = new THREE.Skeleton(Object.values(this.#bones));
    return parts.map(([geometry, material, weigh]) => {
      const p = geometry.attributes.position, index = [], weight = [];
      for (let i = 0; i < p.count; i++) {
        const [a, b, k] = weigh(p.getX(i), p.getY(i), p.getZ(i), i);
        index.push(names.indexOf(a), names.indexOf(b), 0, 0);
        weight.push(1 - k, k, 0, 0);
      }
      geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(index, 4));
      geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weight, 4));
      const mesh = new THREE.SkinnedMesh(geometry, material);
      mesh.castShadow = true;
      mesh.boundingSphere = new THREE.Sphere(V(0, 0.05, 0), 0.36); // holds in every pose
      this.add(mesh);
      mesh.bind(skeleton, new THREE.Matrix4());
      return mesh;
    });
  }

  #buildBody(out) {
    // The neck runs up into the skull from below and behind, under the red patch.
    const R = curve1([[0, 0.009], [0.13, 0.019], [0.36, 0.0295], [0.57, 0.0305], [0.74, 0.0258], [0.86, 0.0208], [0.94, 0.0178], [1, 0.011]]);
    // White throat, ending in a round bib on the upper breast; the nape is black up to the head.
    const colorAt = (t, a) => {
      const front = -Math.cos(a);
      const edge = lerp(0.97, 0.8, smoothstep(-0.4, 0.9, front)) + 0.012 * (noise01(t * 40, a * 5, 1) - 0.5);
      return mixRGB(BLACK, WHITE, smoothstep(edge, edge + 0.012, t) * smoothstep(-0.5, -0.35, front));
    };
    this.body = loft({
      spine: [V(0, 0.03, -0.06), V(0, 0.042, -0.025), V(0, 0.052, 0.018), V(0, 0.06, 0.055), V(0, 0.0665, 0.082), V(0, 0.0735, 0.112)],
      rows: 40, radial: 28,
      radius: (t, a) => [R(t) * 0.94, R(t) * (Math.cos(a) < 0 ? 0.92 : 1)],
      color: (t, a) => colorAt(t, a).map((v) => v * 0.7),
    });
    out.push(tidy(this.body.geometry));
    out.push(...featherCoat(this.body, {
      rows: 26, around: 26,
      // Longer, looser feathers over the shoulders cover the front of the wing.
      place: (t, a) => {
        const shoulder = smoothstep(0.57, 0.65, t) * smoothstep(0.84, 0.76, t) * smoothstep(-0.7, -0.3, Math.cos(a));
        return { len: lerp(lerp(0.14, 0.09, t) - 0.03 * smoothstep(0.78, 0.86, t), 0.17, shoulder), width: 0.36, color: colorAt(t, a), lift: lerp(0.0011, 0.0062, shoulder) };
      },
    }));
  }

  /**
   * Folded wing: rows of coverts over the shoulder, then the secondaries and
   * the long primaries running back over the tail. Laid out on a sheet that
   * wraps the side of the body: u = 0 wrist to 1 wingtip, v = 0 near the spine
   * to 1 at the lower edge. A morph target slides every feather from there to
   * its place on the open wing, so the wing folds and opens as one thing.
   */
  #buildWing(side, out) {
    const { curve } = this.body;
    const c = V();
    const R = curve1([[0, 0.0265], [0.3, 0.0315], [0.6, 0.025], [0.85, 0.014], [1, 0.0095]]);
    const sheet = (u, v, lift) => {
      curve.getPointAt(clamp(lerp(0.76, 0.02, u), 0, 1), c);
      const z = lerp(0.052, -0.098, u);
      const angle = side * lerp(lerp(deg(24), deg(12), u), lerp(deg(118), deg(78), u), v);
      // Rounded front edge: the sheet dives into the body at the wrist.
      const r = R(u) + 0.0026 + lift - 0.016 * smoothstep(0.15, -0.05, u);
      return V(Math.sin(angle) * r, c.y + Math.cos(angle) * r - 0.004 * smoothstep(0.6, 1, u), z);
    };
    // Front edge of the open wing, f = 0 at the shoulder to 1 at the end of the
    // hand, and the way its feathers point there: back along the arm, fanning out along the hand.
    const edge = (f) => (f < ARM_PART ? V().lerpVectors(SHOULDER, WRIST, f / ARM_PART) : V().lerpVectors(WRIST, HAND_END, (f - ARM_PART) / (1 - ARM_PART)));
    const fan = (f) => (f < ARM_PART ? lerp(deg(-2), deg(10), f / ARM_PART) : lerp(deg(12), deg(84), (f - ARM_PART) / (1 - ARM_PART)));
    const openSheet = (f, start) => {
      const at = edge(f), a = fan(f);
      return (u, v, lift) => {
        const back = start + u;
        const p = V(at.x + Math.sin(a) * back + Math.cos(a) * v, at.y + lift - 3 * u * u * smoothstep(0.4, 0, f) + 1.2 * u * u * smoothstep(0.7, 1, f), at.z - Math.cos(a) * back + Math.sin(a) * v);
        return p.setX(p.x * side);
      };
    };
    const onHand = (f) => smoothstep(ARM_PART - 0.06, ARM_PART + 0.06, f);
    /** Give a folded part its open shape (same vertices, moved) and say how far each vertex follows the hand. */
    const opens = (folded, open, hand) => {
      const move = (name) => new THREE.Float32BufferAttribute(folded.attributes[name].array.map((v, i) => open.attributes[name].array[i] - v), 3);
      folded.morphTargetsRelative = true;
      folded.morphAttributes.position = [move('position')];
      folded.morphAttributes.normal = [move('normal')];
      folded.morphAttributes.color = [move('color')];
      const n = folded.attributes.position.count;
      folded.setAttribute('onHand', new THREE.Float32BufferAttribute(Array.from({ length: n }, (_, i) => (typeof hand === 'function' ? hand(i) : hand)), 1));
      out.push(folded);
    };
    const feather = (folded, { f, start, len, width, raise = 0, hand, color = folded.color }) => {
      const { rows, point, lift } = folded;
      opens(featherOn(sheet, folded), featherOn(openSheet(f, start), { u0: 0, u1: len, v: 0, width, lift: [raise + lift[0], raise * 0.4 + lift[1]], rows, point, color }), hand);
    };
    // Muscled front edge; folded, it is tucked away inside the body.
    const arm = (points, r) => sweep({ points, rows: 14, radial: 8, side: V(0, 0, 1), ring: (t) => [lerp(1, 0.35, t) * r, lerp(0.7, 0.3, t) * r], color: BLACK });
    const along = [0, 0.3, ARM_PART, 1];
    opens(
      arm(along.map((f) => V(side * 0.01, 0.052, lerp(0.045, -0.01, f))), 0.004),
      arm(along.map((f) => { const p = edge(f); return V(side * (f ? p.x : 0.006), p.y + 0.003, p.z - 0.004); }), 0.0065),
      (i) => onHand(along.at(-1) * Math.floor(i / 9) / 14),
    );
    // Lining under the feathers, so no gap can show.
    const pos = [], open = [], uv = [], col = [], idx = [];
    for (let j = 0; j <= 14; j++) {
      for (let i = 0; i <= 8; i++) {
        const p = sheet(j / 14 * 0.9 - 0.04, i / 8, -0.0004);
        pos.push(p.x, p.y, p.z);
        open.push(...openSheet(i / 8, 0)((j / 14) * lerp(0.085, 0.06, i / 8), 0, -0.0012));
        uv.push(0.3, 0.3);
        pushSRGB(col, BLACK.map((v) => v * 0.6));
        if (i < 8 && j < 14) idx.push(j * 9 + i, j * 9 + i + 1, j * 9 + i + 9, j * 9 + i + 9, j * 9 + i + 1, j * 9 + i + 10);
      }
    }
    opens(coloredGeometry(pos, uv, col, idx), coloredGeometry(open, uv, col, idx), (i) => onHand((i % 9) / 8));
    const black = (shade) => (s, e) => BLACK.map((v) => v * shade * (0.75 + 0.35 * s) + 0.045 * Math.abs(e) ** 2 * s);
    // Primaries: stacked at the lower edge, each a little shorter than the last.
    // The white shows as one long streak on the folded wing, and as a band with black tips on the open one.
    const spread = [0.105, 0.112, 0.122, 0.133, 0.141, 0.142, 0.132, 0.104];
    for (let k = 0; k < 8; k++) {
      feather({
        u0: 0.26, u1: 1 - k * 0.055, v: 0.62 + k * 0.05, v1: 0.42 + k * 0.045, width: 0.2, lift: [0.0004 + k * 0.0002, 0.0012 + k * 0.0003], rows: 14, point: 4,
        // White bases of the outer webs: a long streak on the folded wing.
        color: (s, e) => {
          const u = lerp(0.26, 1 - k * 0.055, s), v = lerp(0.62 + k * 0.05, 0.42 + k * 0.045, s) + e * 0.1;
          const patch = smoothstep(0.4, 0.44, u) * smoothstep(0.8, 0.7, u) * smoothstep(0.6, 0.66, v + 0.16 * (u - 0.4)) ;
          return mixRGB(black(1)(s, e), WHITE, patch);
        },
      }, { f: lerp(ARM_PART + 0.01, 1, k / 7), start: 0.006, len: spread[k], width: lerp(0.027, 0.02, k / 7), hand: 1, color: (s, e) => mixRGB(black(1)(s, e), WHITE, smoothstep(0.24, 0.3, s) * smoothstep(0.6, 0.53, s) * smoothstep(-0.5, 0.5, k + e)) });
    }
    // Secondaries: a neat fan nearer the spine.
    for (let k = 0; k < 7; k++) {
      feather({ u0: 0.22, u1: 0.72 - k * 0.028, v: 0.52 - k * 0.075, v1: 0.42 - k * 0.055, width: 0.22, lift: [0.0008, 0.0022 + k * 0.0002], rows: 8, point: 5, color: black(1.05) }, { f: ARM_PART - 0.02 - k * 0.09, start: 0.012, len: 0.08, width: 0.027, hand: 0 });
    }
    // Three rows of coverts, longest at the back.
    for (const [row, u0, len, count] of [[0, 0.17, 0.24, 9], [1, 0.08, 0.17, 10], [2, -0.02, 0.14, 11]]) {
      for (let k = 0; k < count; k++) {
        const v = (k + 0.5 + (row % 2) * 0.3) / count;
        const f = Math.min(1, v);
        feather({ u0, u1: u0 + len, v, width: 1.5 / count, lift: [0.0012 + row * 0.0004, 0.003 + row * 0.0004], rows: 5, point: 3.5, color: black(1.15) }, { f, start: [0.02, 0.009, -0.004][row], len: [0.046, 0.034, 0.025][row], width: 0.026, raise: [0.0015, 0.004, 0.0055][row], hand: onHand(f) });
      }
    }
  }

  /** Stiff, pointed tail feathers, propped against the bark. */
  #buildTail(out) {
    for (let k = 5; k >= 0; k--) {
      for (const side of k ? [-1, 1] : [-1]) {
        const x = k * side;
        const len = 0.082 - Math.abs(k) * 0.0065;
        const plane = (u, v, lift) => V(x * 0.0021 + u * x * 0.0075 * 0.25 + v, lerp(0.034, 0.003, smoothstep(0, 1, u / 0.082) * 0.5 + (u / 0.082) * 0.5) + lift - Math.abs(x) * 0.0004, -0.05 - u);
        out.push(featherOn(plane, {
          u0: 0, u1: len, v: 0, width: 0.0125, lift: [0, 0.0004], rows: 8, point: 2.4, shaft: 2,
          color: (s, e) => BLACK.map((v) => v * (0.8 + 0.3 * s) + 0.05 * Math.abs(e) ** 2),
        }));
      }
    }
  }

  /** Feathered thigh, short scaly shank, and two toes forward and two back, hooked into the bark. */
  #buildFoot(side, thighs, out) {
    const SCALE = [0.33, 0.34, 0.33];
    const ankle = V(side * 0.028, 0.0075, FEET); // gripping up beside the breast
    thighs.push(sweep({ points: [V(side * 0.015, 0.037, -0.004), V(side * 0.022, 0.025, 0.002), V(side * 0.0262, 0.0165, 0.013)], rows: 8, radial: 12, ring: (t) => { const r = lerp(0.0115, 0.0021, t ** 0.8); return [r, r]; }, side: V(1, 0, 0), color: BLACK.map((v) => v * 0.7) }));
    out.push(sweep({ points: [V(side * 0.0258, 0.0175, 0.011), V(side * 0.0275, 0.0115, 0.021), ankle], rows: 8, radial: 8, ring: () => [0.0018, 0.002], color: (t) => SCALE.map((v) => v * (0.85 + 0.25 * (Math.sin(t * 40) > 0 ? 1 : 0))) }));
    for (const [dx, dz, len] of [[0.25, 1, 0.017], [-0.3, 1, 0.0145], [1, -0.35, 0.016], [-0.15, -1, 0.0085]]) {
      const d = V(side * dx, 0, dz).normalize();
      const at = (along, y) => ankle.clone().addScaledVector(d, along).setY(y);
      const across = V().crossVectors(d, V(0, 1, 0));
      out.push(sweep({ points: [at(-0.001, 0.0065), at(len * 0.45, 0.0052), at(len, 0.0032)], rows: 12, radial: 8, side: across, ring: (t) => { const r = lerp(0.0017, 0.0012, t) * (1 + 0.14 * Math.sin(t * 26)); return [r, r]; }, color: (t) => SCALE.map((v) => v * (0.8 + 0.3 * Math.abs(Math.sin(t * 13)))) }));
      // Claw: strongly curved, needle-pointed.
      out.push(sweep({ points: [at(len - 0.0006, 0.0034), at(len + 0.0028, 0.0037), at(len + 0.0048, -0.0008)], rows: 8, radial: 7, side: across, ring: (t) => [lerp(0.0009, 0.0001, t), lerp(0.0012, 0.0001, t)], color: [0.16, 0.15, 0.15] }));
    }
  }

  // Head: a rounded, slightly flat-crowned skull painted from photos.
  #buildHead(plumage, horn, eyes) {
    const SKULL = [0.0143, 0.0152, 0.0212]; // half-width, half-height, half-length (m)
    const onSkull = (dx, dy, dz) => {
      // Fuller cheeks, forehead sloping into the bill, thicker where it meets the neck.
      const w = 1 + 0.1 * smoothstep(0.2, -0.5, dy) - 0.4 * smoothstep(0.35, 1, dz);
      return V(dx * SKULL[0] * w, dy * SKULL[1] * (1 - 0.25 * smoothstep(0.4, 1, dz)), dz * SKULL[2]);
    };
    const paint = (d) => {
      const rag = 0.1 * (noise01(d.x * 9 + 3, d.y * 9, d.z * 9) - 0.5);
      let c = mixRGB(WHITE, 0.8, 0.25 * noise01(d.x * 14, d.y * 14, d.z * 14));
      // Thin dark line from behind the eye to the nape.
      const line = smoothstep(0.1, 0.03, Math.abs(d.y - 0.16 + rag * 0.5 - 0.12 * smoothstep(-0.1, -0.7, d.z))) * smoothstep(0.34, 0.2, d.z) * smoothstep(0.25, 0.45, Math.abs(d.x));
      c = mixRGB(c, BLACK, line * 0.35);
      c = mixRGB(c, BLACK, smoothstep(-0.46, -0.56, d.z + rag)); // nape
      c = mixRGB(c, RED, smoothstep(-0.42, -0.5, d.z + rag) * smoothstep(0.3, 0.38, d.y + rag * 0.6) * smoothstep(0.93, 0.86, d.y)); // red patch
      return c;
    };
    const rows = 26, radial = 32, pos = [], uv = [], col = [], idx = [];
    for (let j = 0; j <= rows; j++) {
      const lat = (j / rows) * Math.PI;
      for (let i = 0; i <= radial; i++) {
        const a = ((i % radial) / radial) * TAU;
        const d = V(Math.sin(lat) * Math.sin(a), Math.sin(lat) * Math.cos(a), -Math.cos(lat));
        const p = onSkull(d.x, d.y, d.z);
        pos.push(p.x, p.y, p.z);
        uv.push(0.3, 0.3);
        pushSRGB(col, paint(d).map((v) => v * 0.9));
        if (i < radial && j < rows) {
          const n = j * (radial + 1) + i, m = n + radial + 1;
          idx.push(n, m, n + 1, n + 1, m, m + 1);
        }
      }
    }
    const skull = coloredGeometry(pos, uv, col, idx);
    weldSeam(skull, rows, radial);
    // Small feathers lie back from the bill. t = 0 at the nape, 1 at the bill.
    const cover = featherCoat({ pointAt: (t, a, out, lift) => {
      const lat = t * Math.PI;
      const d = V(Math.sin(lat) * Math.sin(a), Math.sin(lat) * Math.cos(a), -Math.cos(lat));
      return onSkull(d.x, d.y, d.z).addScaledVector(d, lift);
    } }, {
      rows: 30, around: 32, contrast: 0.3, seed: 8,
      place: (t, a) => {
        if (t < 0.12 || t > 0.93) return null;
        const lat = t * Math.PI;
        const d = V(Math.sin(lat) * Math.sin(a), Math.sin(lat) * Math.cos(a), -Math.cos(lat));
        if (Math.hypot(Math.abs(d.x) - EYE.x, d.y - EYE.y, d.z - EYE.z) < 0.3) return null; // clear of the eye
        return { len: 0.1, width: 0.24 / Math.max(0.35, Math.sin(lat)), color: paint(d), lift: 0.0004 };
      },
    });
    this.head.add(shadowMesh(mergeGeometries([skull, ...cover]), plumage));

    // Bill: straight, chisel-tipped, as long as the head; the lower half is paler.
    const bill = (sign, tone) => sweep({
      points: [V(0, -0.0015 + sign * 0.0005, 0.0145), V(0, -0.0024 + sign * 0.0003, 0.028), V(0, BILL_TIP.y, sign > 0 ? BILL_TIP.z : BILL_TIP.z - 0.0009)], rows: 16, radial: 14,
      ring: (t, a) => {
        const r = lerp(1, 0.17, t ** 0.85);
        const up = Math.cos(a) * sign > 0;
        // The culmen is ridged and the cutting edges meet flat between the two halves.
        return roundedRing(0.0044 * r, (up ? 0.0043 : 0.0006) * r, a, up ? 1.6 : 4);
      },
      color: (t, a) => mixRGB(BILL.map((v) => v * tone), [0.12, 0.12, 0.13], smoothstep(0.6, 1, t)).map((v) => v * (1 + 0.1 * Math.cos(a))),
    });
    this.head.add(shadowMesh(mergeGeometries([bill(1, 1), bill(-1, 1.45)]), horn));

    // Eyes: red-brown iris, dark pupil and a thin grey lid.
    const parts = [];
    for (const side of [-1, 1]) {
      const d = V(side * EYE.x, EYE.y, EYE.z);
      const R = 0.0027;
      const eye = new THREE.SphereGeometry(R, 20, 14).rotateX(Math.PI / 2);
      const p = eye.attributes.position, c = [];
      for (let i = 0; i < p.count; i++) {
        const off = Math.acos(clamp(p.getZ(i) / R, -1, 1));
        pushSRGB(c, off < 0.52 ? [0.02, 0.015, 0.015] : off < 1.1 ? [0.33, 0.1, 0.06] : [0.2, 0.19, 0.19]);
      }
      eye.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
      const lid = new THREE.TorusGeometry(R * 0.95, R * 0.17, 8, 24).translate(0, 0, R * 0.32);
      const lc = [];
      for (let i = 0; i < lid.attributes.position.count; i++) pushSRGB(lc, [0.3, 0.29, 0.29]);
      lid.setAttribute('color', new THREE.Float32BufferAttribute(lc, 3));
      const turn = new THREE.Quaternion().setFromUnitVectors(V(0, 0, 1), d);
      const at = onSkull(d.x, d.y, d.z).addScaledVector(d, -R * 0.42);
      for (const g of [eye, lid]) parts.push(g.applyQuaternion(turn).translate(at.x, at.y, at.z));
    }
    this.head.add(new THREE.Mesh(mergeGeometries(parts), eyes));
  }

  /** Distances up the trunk (m) from the bird's origin to where its bill lands, its feet grip and its tail rests. */
  get contacts() {
    return { bill: this.scale.z * billTip(HIT).z, feet: this.scale.z * FEET, tail: this.scale.z * TAIL_TIP.z };
  }

  /**
   * Pose the bird for time t (s). `working` is how long (s) it has been at work
   * on this spot, or -1 while it travels, and `stay` how long it will be there;
   * `spot` is any whole number, and varies the rhythm; `hop` runs 0..1 through a hop. `bark` gives the height (m) of
   * the bark under the bill and under the tail, above the plane it stands on.
   * In the air, `level` (0..1) stretches it out into its flying shape, `open`
   * (0..1) spreads the wings, `beat` counts wingbeats and `brake` (0..1) fans the tail to land.
   */
  animate(t, { working = -1, stay = 0, spot = 0, hop = 1, bark = { bill: 0, tail: 0 }, level = 0, open = 0, beat = 0, brake = 0 }) {
    const idle = glancing(t);
    const pose = working < 0 ? mixPose(idle, FLYING, level) : pecking(working, stay, spot, idle, reaching(bark.bill / this.scale.y));
    const spring = Math.sin(clamp(hop, 0, 1) * Math.PI); // folds in toward the bark as it springs
    const { body, neck, tail } = this.#bones;
    body.rotation.x = -(pose.lean - 0.06 * spring);
    neck.rotation.x = pose.neck;
    this.head.rotation.set(pose.bill + pose.lean - 0.06 * spring - pose.neck, pose.yaw, 0);
    // The tail stays pressed to the bark while the body rocks, and lifts during a hop.
    tail.rotation.x = clamp((bark.tail / this.scale.y - TAIL_TIP.y + 0.001) / (RUMP.z - TAIL_TIP.z), -0.3, 0.3) + 0.1 * spring;
    tail.rotation.x = lerp(tail.rotation.x, lerp(0.34, 0, brake), level);
    tail.scale.x = 1 + 0.9 * brake;
    this.#bones.grip.position.set(0, 0.013, -0.04).multiplyScalar(level * (1 - brake)); // feet drawn up into the belly
    const { lift, flex, lag } = wingbeat(beat);
    for (const { side, arm, hand, mesh } of this.#wings) {
      mesh.morphTargetInfluences[0] = open * (1 - 0.35 * flex);
      arm.rotation.z = side * open * (0.12 + 0.95 * lift);
      hand.rotation.set(0, side * open * 0.35 * flex, side * open * 0.35 * lag);
    }
  }
}

/** Where a pose puts the tip of the bill (model units). */
function billTip({ lean, neck, bill }) {
  const turn = (v, a) => v.applyAxisAngle(V(1, 0, 0), a);
  return RUMP.clone().add(turn(NECK.clone().sub(RUMP), -lean)).add(turn(HEAD.clone().sub(NECK), neck - lean)).add(turn(BILL_TIP.clone(), bill));
}

/** The striking pose with the body leant so the bill just sinks into bark at height y. */
function reaching(y) {
  const pose = { ...HIT };
  for (let i = 0; i < 4; i++) pose.lean -= (billTip(pose).y - (y - BITE)) / (HEAD.z - RUMP.z);
  return pose;
}

/** Between blows: bill toward the bark, the head snapping from one thing to look at to the next. */
function glancing(t) {
  const EVERY = 0.7;
  const n = Math.floor(t / EVERY), k = smoothstep(0, 0.09, t - n * EVERY);
  const look = (i) => {
    const away = chance(i) < 0.3; // now and then a look out over its shoulder
    return { lean: 0.05 + 0.05 * chance(i + 0.2), neck: 0.08, bill: away ? 0.95 : lerp(1.1, 1.4, chance(i + 0.4)), yaw: (chance(i + 0.6) - 0.5) * (away ? 2 : 0.5) };
  };
  return mixPose(look(n - 1), look(n), k);
}

/** At work: a few whole-body blows, a pause to look, then a few more. */
function pecking(working, stay, spot, idle, hit) {
  let start = 0.35;
  for (let bout = spot * 20; ; bout++) {
    const blows = 3 + Math.floor(chance(bout) * 4), length = blows * BLOW, SETTLE = 0.16;
    if (working < start || start + length + SETTLE > stay) return idle; // no time to finish another bout
    if (working < start + length) {
      const n = Math.floor((working - start) / BLOW), u = (working - start) / BLOW - n;
      const strike = { ...hit, yaw: 0.1 * (chance(bout * 7 + n) - 0.5) };
      const from = n ? { ...hit, yaw: 0.1 * (chance(bout * 7 + n - 1) - 0.5) } : idle;
      const back = mixPose(hit, BACK, lerp(0.6, 1, chance(bout * 7 + n + 0.5))); // some blows are lighter
      // Draw back, hang for a moment, slam in, and stay in the bark for an instant.
      return u < 0.6 ? mixPose(from, back, smoothstep(0, 0.45, u)) : mixPose(back, strike, clamp((u - 0.6) / 0.2, 0, 1) ** 2);
    }
    if (working < start + length + SETTLE) return mixPose({ ...hit, yaw: 0.1 * (chance(bout * 7 + blows - 1) - 0.5) }, idle, smoothstep(0, SETTLE, working - start - length));
    start += length + lerp(0.4, 0.9, chance(bout + 0.5));
  }
}

/** Direction of the eye from the centre of the skull. */
const EYE = V(0.84, 0.2, 0.5).normalize();

/** Drop the fur attributes so a loft can be merged with plain coloured parts. */
function tidy(geometry) {
  for (const name of Object.keys(geometry.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) geometry.deleteAttribute(name);
  return geometry;
}
