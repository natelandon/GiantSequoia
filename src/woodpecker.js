import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loft, curve1, sweep, roundedRing, coloredGeometry, weldSeam, featherOn, featherCoat, featherMaterial, mixRGB, noise01, pushSRGB, shadowMesh, TAU } from './animalKit.js';
import { smoothstep, lerp, clamp } from './util.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const deg = THREE.MathUtils.degToRad;

// Colours picked from photos (sRGB).
const BLACK = [0.06, 0.06, 0.066];
const WHITE = [0.93, 0.92, 0.89];
const RED = [0.76, 0.12, 0.07];
const BILL = [0.25, 0.25, 0.27];
const LENGTH = 0.22; // bill tip to tail tip (m)

// Drumming, in the model's own units (before it is scaled to LENGTH).
const HEAD = V(0, 0.0715, 0.119); // head pivot when upright
const BILL_TIP = V(0, -0.0036, 0.0445); // from the head pivot
const STRIKE_TILT = 1.15; // rad the head is tipped toward the bark as the bill lands
const BITE = 0.0012; // how far the tip sinks into the bark
const LEAN = 0.03; // how far the head moves toward the bark at full lean
const LEAN_FROM = 0.02; // the body bends from here (z) up; the feet stay put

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
  /** @type {THREE.Group} head pivot (nods about x to peck) */
  head = new THREE.Group();
  #peck = 0; // 0 = looking up the trunk, 1 = bill at the bark
  #body; // mesh whose one morph target leans the neck and shoulders to the bark
  #lastTime = 0;

  constructor() {
    super();
    const plumage = featherMaterial({ roughness: 0.62, bumpScale: 0.35 });
    const horn = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38 });
    const eyes = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08 });
    const feathers = [], bare = [];
    this.#buildBody(feathers);
    this.#buildTail(feathers);
    for (const side of [-1, 1]) {
      this.#buildWing(side, feathers);
      this.#buildFoot(side, bare);
    }
    this.#body = shadowMesh(addLean(mergeGeometries(feathers)), plumage.clone());
    this.add(this.#body, shadowMesh(mergeGeometries(bare), horn));
    this.#buildHead(plumage, horn, eyes);
    const box = new THREE.Box3().setFromObject(this);
    this.scale.setScalar(LENGTH / (box.max.z - box.min.z));
  }

  #buildBody(out) {
    // The neck narrows and closes inside the skull, so the back of the head stays in view.
    const R = curve1([[0, 0.009], [0.13, 0.019], [0.36, 0.0295], [0.57, 0.0305], [0.74, 0.0245], [0.86, 0.0182], [0.94, 0.0138], [1, 0.007]]);
    // White throat, running a little way down the breast; black everywhere else.
    const colorAt = (t, a) => {
      const breast = -Math.cos(a) * 0.12; // the white reaches further down in front
      return mixRGB(BLACK, WHITE, smoothstep(0.985, 1.0, t + breast + 0.02 * noise01(t * 40, a * 5, 1)));
    };
    this.body = loft({
      spine: [V(0, 0.03, -0.06), V(0, 0.042, -0.025), V(0, 0.052, 0.018), V(0, 0.06, 0.055), V(0, 0.065, 0.082), V(0, 0.0672, 0.108)],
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
        return { len: lerp(lerp(0.14, 0.09, t), 0.17, shoulder), width: 0.36, color: colorAt(t, a), lift: lerp(0.0011, 0.0062, shoulder) };
      },
    }));
  }

  /**
   * Folded wing: rows of coverts over the shoulder, then the secondaries and
   * the long primaries running back over the tail. Laid out on a sheet that
   * wraps the side of the body: u = 0 wrist to 1 wingtip, v = 0 near the spine
   * to 1 at the lower edge.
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
    // Lining under the feathers, so no gap can show.
    const pos = [], uv = [], col = [], idx = [];
    for (let j = 0; j <= 14; j++) {
      for (let i = 0; i <= 8; i++) {
        const p = sheet(j / 14 * 0.9 - 0.04, i / 8, -0.0004);
        pos.push(p.x, p.y, p.z);
        uv.push(0.3, 0.3);
        pushSRGB(col, BLACK.map((v) => v * 0.6));
        if (i < 8 && j < 14) idx.push(j * 9 + i, j * 9 + i + 1, j * 9 + i + 9, j * 9 + i + 9, j * 9 + i + 1, j * 9 + i + 10);
      }
    }
    out.push(coloredGeometry(pos, uv, col, idx));
    const black = (shade) => (s, e) => BLACK.map((v) => v * shade * (0.75 + 0.35 * s) + 0.045 * Math.abs(e) ** 2 * s);
    // Primaries: stacked at the lower edge, each a little shorter than the last.
    for (let k = 0; k < 8; k++) {
      out.push(featherOn(sheet, {
        u0: 0.26, u1: 1 - k * 0.055, v: 0.62 + k * 0.05, v1: 0.42 + k * 0.045, width: 0.2, lift: [0.0004 + k * 0.0002, 0.0012 + k * 0.0003], rows: 14, point: 4,
        // White bases of the outer webs: a long streak on the folded wing.
        color: (s, e) => {
          const u = lerp(0.26, 1 - k * 0.055, s), v = lerp(0.62 + k * 0.05, 0.42 + k * 0.045, s) + e * 0.1;
          const patch = smoothstep(0.4, 0.44, u) * smoothstep(0.8, 0.7, u) * smoothstep(0.6, 0.66, v + 0.16 * (u - 0.4));
          return mixRGB(black(1)(s, e), WHITE, patch);
        },
      }));
    }
    // Secondaries: a neat fan nearer the spine.
    for (let k = 0; k < 7; k++) {
      out.push(featherOn(sheet, { u0: 0.22, u1: 0.72 - k * 0.028, v: 0.52 - k * 0.075, v1: 0.42 - k * 0.055, width: 0.22, lift: [0.0008, 0.0022 + k * 0.0002], rows: 8, point: 5, color: black(1.05) }));
    }
    // Three rows of coverts, longest at the back.
    for (const [row, u0, len, count] of [[0, 0.17, 0.24, 9], [1, 0.08, 0.17, 10], [2, -0.02, 0.14, 11]]) {
      for (let k = 0; k < count; k++) {
        const v = (k + 0.5 + (row % 2) * 0.3) / count;
        out.push(featherOn(sheet, { u0, u1: u0 + len, v, width: 1.5 / count, lift: [0.0012 + row * 0.0004, 0.003 + row * 0.0004], rows: 5, point: 3.5, color: black(1.15) }));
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
  #buildFoot(side, out) {
    const SCALE = [0.33, 0.34, 0.33];
    const ankle = V(side * 0.025, 0.0075, 0.012);
    out.push(sweep({ points: [V(side * 0.014, 0.036, 0.004), V(side * 0.021, 0.024, -0.002), V(side * 0.025, 0.014, 0.002)], rows: 8, radial: 12, ring: (t) => [lerp(0.0095, 0.0035, t), lerp(0.0095, 0.0035, t)], side: V(1, 0, 0), color: BLACK }));
    out.push(sweep({ points: [V(side * 0.0245, 0.017, 0.0), V(side * 0.0255, 0.012, 0.006), ankle], rows: 8, radial: 8, ring: () => [0.0018, 0.002], color: (t) => SCALE.map((v) => v * (0.85 + 0.25 * (Math.sin(t * 40) > 0 ? 1 : 0))) }));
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
      c = mixRGB(c, BLACK, line * 0.7);
      c = mixRGB(c, BLACK, smoothstep(-0.66, -0.76, d.z + rag) * smoothstep(-0.8, -0.6, d.y)); // hind neck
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
    this.head.position.copy(HEAD);
    this.add(this.head);
  }

  /** Distance up the trunk (m) from the bird's origin to where its bill lands. */
  get strikeZ() {
    return this.scale.z * (HEAD.z + BILL_TIP.z * Math.cos(STRIKE_TILT) + BILL_TIP.y * Math.sin(STRIKE_TILT));
  }

  /**
   * Pose the head for time t (s): lean in and drum on the bark while pecking,
   * else look up the trunk, glancing about. `bark` is the height (m) of the
   * bark where the bill lands, above the plane the bird stands on.
   */
  animate(t, pecking, bark = 0) {
    const dt = clamp(t - this.#lastTime, 0, 0.1);
    this.#lastTime = t;
    this.#peck += ((pecking ? 1 : 0) - this.#peck) * (1 - Math.exp(-dt * 14));
    const k = this.#peck;
    const strike = Math.max(0, Math.sin(t * 38)) ** 2;
    // Lean that puts the bill tip just inside the bark at the end of each stroke.
    const contact = HEAD.y + BILL_TIP.y * Math.cos(STRIKE_TILT) - BILL_TIP.z * Math.sin(STRIKE_TILT);
    const lean = k * (contact - bark / this.scale.y + BITE) * lerp(0.6, 1, strike);
    this.#body.morphTargetInfluences[0] = lean / LEAN;
    this.head.rotation.x = lerp(-0.12, lerp(0.8, STRIKE_TILT, strike), k);
    this.head.rotation.y = (1 - k) * 0.35 * Math.sin(t * 0.9) * Math.sin(t * 0.37);
    this.head.position.y = HEAD.y - lean;
  }
}

/** Direction of the eye from the centre of the skull. */
const EYE = V(0.84, 0.2, 0.5).normalize();

/** Morph target that bends everything above LEAN_FROM toward the bark, by LEAN at the head. */
function addLean(geometry) {
  const p = geometry.attributes.position, n = geometry.attributes.normal, reach = HEAD.z - LEAN_FROM, POWER = 1.6;
  const move = new Float32Array(p.count * 3), turn = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const s = Math.max(0, p.getZ(i) - LEAN_FROM) / reach;
    move[i * 3 + 1] = -LEAN * s ** POWER;
    turn[i * 3 + 2] = ((LEAN * POWER) / reach) * s ** (POWER - 1) * n.getY(i);
  }
  geometry.morphTargetsRelative = true;
  geometry.morphAttributes.position = [new THREE.Float32BufferAttribute(move, 3)];
  geometry.morphAttributes.normal = [new THREE.Float32BufferAttribute(turn, 3)];
  return geometry;
}

/** Drop the fur attributes so a loft can be merged with plain coloured parts. */
function tidy(geometry) {
  for (const name of Object.keys(geometry.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) geometry.deleteAttribute(name);
  return geometry;
}
