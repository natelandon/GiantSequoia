import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TAU, curve1, pushSRGB, mixRGB, noise01, sweep, roundedRing, coloredGeometry, weldSeam } from './animalKit.js';
import { noise3, smoothstep, lerp, clamp, paintContext } from './util.js';

// ---------------------------------------------------------------------------
// Park visitor, 1.8 m tall (without the hat), for scale: hiking clothes, sun
// hat and daypack, one hand on a pack strap. Proportions follow standard adult
// figure measurements (eyes halfway up the head, shoulders at ~82 % of height,
// crotch at ~48 %).
//
// Axes: +z = the way the person faces, +y = up. `side` is +1 for the person's
// left (+x) and -1 for their right.
// ---------------------------------------------------------------------------

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const deg = THREE.MathUtils.degToRad;
const gauss = (d, width) => Math.exp(-(d * d) / (2 * width * width));
const hex = (h) => [(h >> 16) / 255, ((h >> 8) & 255) / 255, (h & 255) / 255];

const SKIN = hex(0xb87a54), LIP = hex(0x9c5344), FLUSH = hex(0xae5f42);
const HAIR = hex(0x3a281b);
const JACKET = hex(0xa8472a), JACKET_TRIM = hex(0x4a2a20);
const TROUSERS = hex(0x5c5341);
const PACK = hex(0x2c5548), PACK_TRIM = hex(0x1c2b28);
const STRAW = hex(0xb8955f), HAT_BAND = hex(0x4b3a28);
const LEATHER = hex(0x5b3f2a), RUBBER = hex(0x1f1c1a), LACE = hex(0xa88b5c);
const METAL = hex(0x9aa0a3);

/** Cloth creases: soft ridges of noise, 0 (hollow) to 1 (crest). */
const crease = (x, y, z) => 1 - Math.abs(noise3(x, y, z) * 0.7 + noise3(x * 2.1 + 9, y * 2.1, z * 2.1) * 0.3) * 1.6;
/** Hollows of the creases are a little darker. */
const shaded = (c, k) => c.map((v) => v * lerp(0.66, 1.1, clamp(k, 0, 1)));

// ---------------------------------------------------------------------------
// Torso shape, shared by the jacket and by the pack straps that lie on it.
// ---------------------------------------------------------------------------
const TORSO_W = curve1([[0.84, 0.178], [0.93, 0.18], [1.06, 0.164], [1.2, 0.174], [1.33, 0.186], [1.41, 0.176], [1.46, 0.135], [1.5, 0.083], [1.53, 0.066]]);
const TORSO_D = curve1([[0.84, 0.126], [0.93, 0.127], [1.06, 0.117], [1.2, 0.124], [1.32, 0.13], [1.41, 0.116], [1.46, 0.096], [1.5, 0.074], [1.53, 0.066]]);

/** Point on the jacket at height y and angle phi (0 = front, 90° = left side), `lift` metres off it. */
function onTorso(y, phi, lift = 0) {
  const [w, d] = roundedRing(TORSO_W(y), TORSO_D(y), phi, 2.35);
  return V(Math.sin(phi) * (w + lift), y, Math.cos(phi) * (d + lift));
}

/** Woven-cloth bump: a fine over-under weave. */
function weaveTexture() {
  const S = 64;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = paintContext(c);
  const img = x.createImageData(S, S);
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const u = Math.abs(Math.sin((i / S) * Math.PI * 8)), v = Math.abs(Math.sin((j / S) * Math.PI * 8));
      const over = (Math.floor((i / S) * 8) + Math.floor((j / S) * 8)) % 2;
      const h = 90 + 130 * (over ? u : v);
      img.data.set([h, h, h, 255], (j * S + i) * 4);
    }
  }
  x.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(90, 90); // 8 threads per 11 mm
  t.anisotropy = 4;
  return t;
}

export class Person extends THREE.Group {
  /** Geometry collected per material: { skin, eye, cloth, gear }. */
  #parts = { skin: [], eye: [], cloth: [], gear: [] };

  constructor({ height = 1.8 } = {}) {
    super();
    this.name = 'Person';
    this.#buildLegs();
    this.#buildJacket();
    this.#buildArms();
    this.#buildHead();
    this.#buildPack();
    const make = (roughness, extra) => new THREE.MeshStandardMaterial({ vertexColors: true, roughness, ...extra });
    const materials = {
      skin: make(0.58),
      eye: make(0.12),
      cloth: make(0.92, { bumpMap: weaveTexture(), bumpScale: 0.6 }),
      gear: make(0.62),
    };
    for (const [name, geometries] of Object.entries(this.#parts)) {
      const mesh = new THREE.Mesh(mergeGeometries(geometries), materials[name]);
      mesh.castShadow = mesh.receiveShadow = true;
      this.add(mesh);
    }
    this.scale.setScalar(height / 1.8);
  }

  #add(material, ...geometries) {
    this.#parts[material].push(...geometries);
  }

  /** Add a stock three.js geometry in one flat colour. */
  #addPlain(material, geometry, color) {
    const col = [];
    for (let i = 0; i < geometry.attributes.position.count; i++) pushSRGB(col, color);
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.#add(material, geometry);
  }

  // -------------------------------------------------------------------------
  // Trousers and boots
  // -------------------------------------------------------------------------
  #buildLegs() {
    // Seat: closes the top of the legs under the jacket.
    this.#add('cloth', sweep({
      points: [V(0, 0.815, -0.004), V(0, 0.87, -0.004), V(0, 0.98, 0)], rows: 14, radial: 40,
      ring: (t, a) => {
        const k = smoothstep(-0.1, 0.5, t);
        return roundedRing(lerp(0.12, 0.166, k), lerp(0.085, 0.116, k), a, 2.3);
      },
      color: TROUSERS,
    }));
    for (const side of [-1, 1]) {
      // The right leg carries the weight; the left knee is slightly bent, foot forward.
      const fwd = side > 0 ? 0.055 : -0.01;
      const ankle = V(side * 0.125, 0.085, fwd - 0.035);
      const R = curve1([[0, 0.093], [0.18, 0.091], [0.46, 0.071], [0.56, 0.066], [0.72, 0.066], [0.9, 0.062], [1, 0.066]]);
      const folds = (t, a) => {
        const c = crease(Math.cos(a) * 1.7 + side * 5, t * 9 + Math.sin(a) * 1.2, Math.sin(a) * 1.7);
        // Creases gather behind the knee and where the cuff rests on the boot.
        const amount = 0.35 + gauss(t - 0.52, 0.07) * 0.9 + smoothstep(0.78, 1, t) * 1.5 + gauss(t, 0.1) * 0.6;
        return { c, amount };
      };
      this.#add('cloth', sweep({
        points: [V(side * 0.082, 0.93, 0), V(side * 0.1, 0.72, 0.008), V(side * 0.113, 0.5, fwd * 0.75 + 0.018), V(side * 0.121, 0.28, fwd - 0.03), ankle],
        rows: 54, radial: 30,
        ring: (t, a) => {
          const { c, amount } = folds(t, a);
          const r = R(t) + (c - 0.5) * 0.013 * amount;
          return [r * 0.97, r * 1.06];
        },
        color: (t, a) => {
          const { c, amount } = folds(t, a);
          // Side seam, and a stitched hem at the cuff.
          const seam = Math.abs(Math.sin(a) * side - 1) < 0.004 || Math.abs(t - 0.975) < 0.006 ? 0.78 : 1;
          return shaded(TROUSERS, 0.5 + (c - 0.5) * Math.min(1, amount)).map((v) => v * seam);
        },
      }));
      this.#buildBoot(side, V(side * 0.125, 0, fwd), side * deg(11));
    }
  }

  #buildBoot(side, at, turn) {
    const place = (g) => g.rotateY(turn).translate(at.x, at.y, at.z);
    // Outline of the sole at distance t from heel (0) to toe (1): half-width.
    const W = curve1([[0, 0.022], [0.07, 0.034], [0.3, 0.036], [0.45, 0.036], [0.72, 0.05], [0.88, 0.043], [0.96, 0.027], [1, 0.006]]);
    const zAt = (t) => lerp(-0.095, 0.2, t);
    // Upper: tall over the instep, low and round at the toe; flat underneath.
    const H = curve1([[0, 0.05], [0.08, 0.085], [0.3, 0.098], [0.48, 0.078], [0.7, 0.056], [0.88, 0.047], [0.97, 0.026], [1, 0.004]]);
    const scuff = (t, a) => mixRGB(LEATHER, hex(0x7d6248), 0.45 * noise01(t * 14, Math.cos(a) * 5, Math.sin(a) * 5 + side * 3));
    this.#add('gear', place(sweep({
      points: [V(0, 0.026, zAt(0)), V(0, 0.026, zAt(0.5)), V(0, 0.026, zAt(1))], rows: 44, radial: 28,
      // The normal is +y here, so cos(a) > 0 is the top.
      ring: (t, a) => [W(t), Math.cos(a) > 0 ? H(t) : 0.004],
      color: (t, a) => {
        const toeCap = t > 0.8 ? 0.72 : 1; // stitched toe cap and heel counter
        const stitch = Math.abs(t - 0.8) < 0.012 || Math.abs(t - 0.25 + Math.cos(a) * 0.05) < 0.012 ? 0.6 : 1;
        return scuff(t, a).map((v) => v * toeCap * stitch);
      },
    })));
    // Rubber sole with a raised heel block and tread notches.
    this.#add('gear', place(sweep({
      points: [V(0, 0.014, zAt(0) - 0.004), V(0, 0.014, zAt(0.5)), V(0, 0.014, zAt(1) + 0.004)], rows: 60, radial: 16,
      ring: (t, a) => {
        const arch = t > 0.3 && t < 0.42 ? 0.55 : 1;
        const lug = Math.cos(a) < 0 && Math.sin(t * 60 * 1.6) > 0.3 ? 0.8 : 1;
        const [w, h] = roundedRing(W(t) + 0.004, 0.0145, a, 5);
        return [w, Math.cos(a) < 0 ? h * arch * lug : h];
      },
      color: RUBBER,
    })));
    // Ankle shaft with a padded collar, hidden mostly by the cuff.
    this.#add('gear', place(sweep({
      points: [V(0, 0.05, -0.045), V(0, 0.1, -0.042), V(0, 0.155, -0.038)], rows: 10, radial: 24,
      ring: (t) => [0.041 + 0.005 * gauss(t - 0.9, 0.12), 0.053 + 0.005 * gauss(t - 0.9, 0.12)], color: LEATHER.map((v) => v * 0.85),
    })));
    // Laces zigzag up the instep.
    for (let k = 0; k < 5; k++) {
      const t = 0.62 - k * 0.055;
      for (const d of [-1, 1]) {
        const y0 = 0.026 + H(t) * 0.86, y1 = 0.026 + H(t - 0.045) * 0.86;
        this.#add('gear', place(sweep({
          points: [V(-0.02 * d, y0, zAt(t)), V(0, (y0 + y1) / 2 + H(t) * 0.17, zAt(t - 0.022)), V(0.02 * d, y1, zAt(t - 0.045))],
          rows: 6, radial: 6, ring: () => [0.0022, 0.0022], side: V(0, 1, 0), color: LACE,
        })));
      }
    }
  }

  // -------------------------------------------------------------------------
  // Jacket: body, collar and zip
  // -------------------------------------------------------------------------
  #buildJacket() {
    const y0 = 0.845, y1 = 1.53;
    const yAt = (t) => lerp(y0, y1, t);
    const folds = (t, a) => {
      const y = yAt(t);
      const c = crease(Math.sin(a) * 1.9, y * 11 + Math.abs(Math.sin(a)) * 1.6, Math.cos(a) * 1.9);
      const amount = 0.3 + gauss(y - 1.03, 0.07) * 0.9 + gauss(y - 1.36, 0.06) * Math.abs(Math.sin(a)) * 0.7;
      return { c, amount: amount * smoothstep(1.5, 1.42, y) };
    };
    this.#add('cloth', sweep({
      // Spine runs up; the normal is -z, so cos(a) < 0 is the front.
      points: [V(0, y0, 0), V(0, (y0 + y1) / 2, 0), V(0, y1, 0)], rows: 64, radial: 56,
      ring: (t, a) => {
        const y = yAt(t);
        const { c, amount } = folds(t, a);
        const hem = 0.004 * gauss(y - 0.862, 0.012) - 0.004 * gauss(y - 0.886, 0.008); // elastic hem
        const r = (c - 0.5) * 0.014 * amount + hem;
        const [w, d] = roundedRing(TORSO_W(y), TORSO_D(y), a, 2.35);
        return [w + r, d + r];
      },
      color: (t, a) => {
        const y = yAt(t);
        const { c, amount } = folds(t, a);
        const x = Math.sin(a) * TORSO_W(y);
        if (Math.cos(a) < 0 && Math.abs(x) < 0.006) return JACKET_TRIM; // zip
        return shaded(y < 0.876 ? JACKET.map((v) => v * 0.8) : JACKET, 0.5 + (c - 0.5) * Math.min(1, amount));
      },
    }));
    // Stand-up collar, open a little at the throat.
    this.#add('cloth', sweep({
      points: Array.from({ length: 13 }, (_, i) => {
        const a = deg(lerp(24, 336, i / 12));
        return V(Math.sin(a) * 0.068, 1.533 + 0.012 * -Math.cos(a), Math.cos(a) * 0.07 - 0.004);
      }),
      rows: 48, radial: 14, side: V(0, 1, 0),
      ring: (t, a) => roundedRing(0.028 * (1 - 0.6 * Math.abs(2 * t - 1) ** 10), 0.0045, a, 3), color: JACKET.map((v) => v * 0.9),
    }));
    // Zip pull.
    this.#addPlain('gear', new THREE.CapsuleGeometry(0.0032, 0.014, 3, 8).translate(0, 1.475, onTorso(1.475, 0).z + 0.004), METAL);
  }

  // -------------------------------------------------------------------------
  // Arms: the left hangs relaxed; the right hand holds the pack strap.
  // -------------------------------------------------------------------------
  #buildArms() {
    const hang = [V(0.12, 1.435, -0.004), V(0.178, 1.425, -0.004), V(0.214, 1.36, -0.006), V(0.238, 1.14, -0.012), V(0.247, 1.02, 0.012), V(0.243, 0.872, 0.05)];
    const hold = [V(-0.12, 1.435, -0.004), V(-0.178, 1.425, -0.004), V(-0.216, 1.36, -0.006), V(-0.262, 1.2, 0.0), V(-0.264, 1.155, 0.04), V(-0.236, 1.185, 0.09), V(-0.178, 1.262, 0.158)];
    this.#sleeve(hang, 3, 0.55);
    this.#sleeve(hold, 11, 0.6);
    this.#hand({ wrist: V(0.243, 0.878, 0.048), fingers: V(-0.02, -1, 0.12), palm: V(-1, 0, -0.12), curl: 0.38 });
    this.#hand({ wrist: V(-0.182, 1.257, 0.153), fingers: V(0.7, 0.7, 0.02), palm: V(0.12, 0, -1), curl: 1.55 });
  }

  #sleeve(points, seed, elbow) {
    const R = curve1([[0, 0.05], [0.13, 0.057], [0.24, 0.056], [0.5, 0.048], [0.62, 0.049], [0.9, 0.039], [0.94, 0.036], [0.97, 0.035], [1, 0.034]]);
    const folds = (t, a) => {
      const c = crease(Math.cos(a) * 1.4 + seed, t * 11 + Math.sin(a) * 1.5, Math.sin(a) * 1.4);
      return { c, amount: (0.45 + gauss(t - elbow, 0.1) * 1.3 + gauss(t - 0.88, 0.05) * 0.9) * smoothstep(0.96, 0.92, t) * smoothstep(0.05, 0.2, t) };
    };
    this.#add('cloth', sweep({
      points, rows: 56, radial: 24, side: V(0, 0, 1),
      ring: (t, a) => {
        const { c, amount } = folds(t, a);
        const r = R(t) + (c - 0.5) * 0.014 * amount;
        return [r, r * 0.95];
      },
      color: (t, a) => {
        const { c, amount } = folds(t, a);
        return shaded(t > 0.945 ? JACKET.map((v) => v * 0.8) : JACKET, 0.5 + (c - 0.5) * Math.min(1, amount)); // ribbed cuff
      },
    }));
  }

  /**
   * A hand with four jointed fingers and a thumb. `fingers` points along the
   * hand, `palm` out of the palm; `curl` bends each finger joint (radians).
   */
  #hand({ wrist, fingers, palm, curl }) {
    const F = fingers.clone().normalize();
    const N = palm.clone().addScaledVector(F, -palm.dot(F)).normalize();
    // Toward the thumb: the two hands are mirror images.
    const S = V().crossVectors(F, N).multiplyScalar(wrist.x > 0 ? -1 : 1);
    const at = (along, across, out) => wrist.clone().addScaledVector(F, along).addScaledVector(S, across).addScaledVector(N, out);
    const knuckle = (c) => mixRGB(SKIN, FLUSH, c);
    // Palm and wrist, thicker at the heel of the thumb.
    const PW = curve1([[0, 0.026], [0.25, 0.029], [0.65, 0.039], [0.92, 0.039], [1, 0.03]]);
    const PD = curve1([[0, 0.02], [0.3, 0.019], [0.7, 0.0155], [0.95, 0.012], [1, 0.006]]);
    this.#add('skin', sweep({
      points: [at(-0.016, 0, 0), at(0.05, 0, 0), at(0.108, 0, 0.004)], rows: 18, radial: 24, side: S,
      ring: (t, a) => roundedRing(PW(t), PD(t), a, 2.5), color: (t) => knuckle(0.25 * smoothstep(0.7, 1, t)),
    }));
    const digit = (base, dir, bendTo, lengths, radius, bend) => {
      const pts = [base.clone().addScaledVector(dir, -0.012), base.clone()];
      let angle = bend * 0.55;
      const p = base.clone();
      for (const L of lengths) {
        const d = dir.clone().multiplyScalar(Math.cos(angle)).addScaledVector(bendTo, Math.sin(angle));
        p.addScaledVector(d, L);
        pts.push(p.clone());
        angle += bend * 0.8;
      }
      const across = V().crossVectors(dir, bendTo);
      const R = curve1([[0, 1], [0.4, 1.04], [0.72, 0.94], [0.92, 0.8], [0.98, 0.5], [1, 0.08]]);
      this.#add('skin', sweep({
        points: pts, rows: 15, radial: 9, side: across,
        ring: (t) => [radius * R(t), radius * R(t) * 0.95],
        color: (t, a) => {
          // Nail on the back of the fingertip.
          if (t > 0.84 && t < 0.97 && Math.cos(a) < -0.6) return hex(0xcf9a7c);
          return knuckle(0.3 * (gauss(t - 0.45, 0.05) + gauss(t - 0.72, 0.05)) + 0.2 * smoothstep(0.8, 1, t));
        },
      }));
    };
    [[0.029, 0.098, [0.04, 0.025, 0.02], 0.0088], [0.0095, 0.103, [0.045, 0.028, 0.021], 0.0092], [-0.0105, 0.1, [0.041, 0.027, 0.02], 0.0087], [-0.029, 0.092, [0.032, 0.02, 0.018], 0.0076]].forEach(([across, along, lengths, r], i) => {
      const spread = (across / 0.03) * 0.05;
      digit(at(along, across, 0.001), F.clone().addScaledVector(S, spread).normalize(), N, lengths, r, curl * (0.9 + i * 0.08));
    });
    digit(at(0.028, 0.03, 0.006), F.clone().multiplyScalar(0.88).addScaledVector(S, 0.36).addScaledVector(N, 0.25).normalize(), N.clone().addScaledVector(S, -0.5).normalize(), [0.034, 0.03, 0.024], 0.0108, Math.min(0.5, curl * 0.5));
  }

  // -------------------------------------------------------------------------
  // Head, hair and hat. Local origin: midway between crown and chin.
  // -------------------------------------------------------------------------
  #buildHead() {
    this.#add('skin', sweep({
      points: [V(0, 1.47, -0.022), V(0, 1.54, -0.014), V(0, 1.63, 0.002)], rows: 18, radial: 32,
      ring: (t, a) => {
        const r = curve1([[0, 0.066], [0.4, 0.057], [1, 0.056]])(t);
        const front = Math.cos(a) < 0; // throat, with the larynx and neck cords
        const apple = front ? 0.004 * gauss(Math.sin(a), 0.2) * gauss(t - 0.62, 0.1) : 0;
        return [r, r * 1.02 + apple];
      },
      color: (t) => mixRGB(SKIN, SKIN.map((v) => v * 0.86), smoothstep(0.6, 1, t)),
    }));
    const place = (g) => g.rotateX(-0.1).rotateY(0.12).translate(0, 1.684, 0.012); // chin up a little
    this.#add('skin', place(faceGeometry()));
    for (const side of [-1, 1]) {
      this.#add('skin', place(earGeometry(side)));
      const { eye, lids } = eyeGeometry(side);
      this.#add('eye', place(eye));
      this.#add('skin', place(lids));
    }
    this.#buildHat(place);
  }

  #buildHat(place) {
    // Outline from the crown's top centre, down the side, out along the brim's
    // upper face, and back along its underside: [radius, height].
    const profile = [
      [0.001, 0.108], [0.03, 0.111], [0.055, 0.113], [0.07, 0.108], [0.079, 0.095], [0.084, 0.07], [0.088, 0.045], [0.0905, 0.026], [0.0935, 0.014],
      [0.1, 0.0085], [0.118, 0.006], [0.14, 0.0035], [0.158, 0.002], [0.1625, 0.0005], [0.158, -0.0015], [0.14, -0.0002], [0.115, 0.002], [0.0955, 0.0035], [0.087, 0.006], [0.084, 0.03],
    ];
    const curve = new THREE.CatmullRomCurve3(profile.map(([r, y]) => V(r, y, 0)), false, 'centripetal');
    const rows = 56, radial = 56;
    const pos = [], uv = [], col = [], idx = [], p = V();
    for (let j = 0; j <= rows; j++) {
      curve.getPointAt(j / rows, p);
      for (let i = 0; i <= radial; i++) {
        const a = ((i % radial) / radial) * TAU;
        const sin = Math.sin(a), cos = Math.cos(a);
        const crown = smoothstep(0.02, 0.08, p.y);
        const brim = smoothstep(0.1, 0.16, p.x);
        // Pinched, creased crown; brim dips front and back and waves a little.
        const pinch = 1 - 0.17 * crown * gauss(Math.abs(sin) - 0.75, 0.22) * (cos > 0 ? 1 : 0);
        const crease = -0.016 * gauss(p.x * sin, 0.022) * smoothstep(0.1, 0.112, p.y);
        const wave = brim * (0.004 * noise3(cos * 2, sin * 2, 4) - 0.012 * cos * cos + 0.008 * sin * sin);
        pos.push(sin * p.x * 0.95 * pinch, p.y + crease + wave, cos * p.x * 1.13);
        uv.push(a * 0.09, (j / rows) * 0.35);
        const band = p.y > 0.0125 && p.y < 0.034 && j / rows < 0.6;
        const weave = 0.9 + 0.16 * noise01(a * 40, j * 0.9, 1);
        pushSRGB(col, (band ? HAT_BAND : STRAW).map((v) => v * weave));
      }
    }
    const row = radial + 1;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < radial; i++) {
        const a = j * row + i, b = a + row;
        idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    const hat = coloredGeometry(pos, uv, col, idx);
    weldSeam(hat, rows, radial);
    this.#add('cloth', place(hat.rotateX(-0.13).translate(0, 0.05, -0.008)));
  }

  // -------------------------------------------------------------------------
  // Daypack
  // -------------------------------------------------------------------------
  #buildPack() {
    // Body: spine runs up behind the back; normal is -z (away from the back).
    const D = curve1([[0, 0.05], [0.08, 0.085], [0.4, 0.1], [0.75, 0.09], [0.93, 0.068], [1, 0.03]]);
    const W = curve1([[0, 0.11], [0.08, 0.142], [0.5, 0.15], [0.85, 0.138], [0.96, 0.115], [1, 0.07]]);
    this.#add('cloth', sweep({
      points: [V(0, 0.975, -0.2), V(0, 1.2, -0.207), V(0, 1.455, -0.185)], rows: 44, radial: 44,
      ring: (t, a) => {
        const c = crease(Math.cos(a) * 1.6 + 20, t * 5, Math.sin(a) * 1.6);
        const [w, d] = roundedRing(W(t), D(t), a, 3.4);
        // Lid seam near the top, then the front pocket below it.
        const seam = -0.006 * gauss(t - 0.76, 0.012);
        const pocket = Math.cos(a) > 0.35 && t > 0.1 && t < 0.6 ? 0.016 * smoothstep(0.35, 0.6, Math.cos(a)) * smoothstep(0.1, 0.16, t) * smoothstep(0.6, 0.55, t) : 0;
        return [w + (c - 0.5) * 0.006 + seam, d + (c - 0.5) * 0.006 + seam + pocket];
      },
      color: (t, a) => {
        const c = crease(Math.cos(a) * 1.6 + 20, t * 5, Math.sin(a) * 1.6);
        const zip = Math.abs(t - 0.76) < 0.01 || (Math.abs(t - 0.575) < 0.009 && Math.cos(a) > 0.4);
        return zip ? PACK_TRIM : shaded(PACK, c * 0.8 + 0.1);
      },
    }));
    // Grab loop.
    this.#add('cloth', sweep({
      points: [V(-0.03, 1.44, -0.15), V(-0.022, 1.483, -0.145), V(0.022, 1.483, -0.145), V(0.03, 1.44, -0.15)],
      rows: 14, radial: 8, side: V(0, 0, 1), ring: () => [0.009, 0.002], color: PACK_TRIM,
    }));
    // Water bottle in the left side pocket.
    this.#add('gear', sweep({
      points: [V(0.172, 1.02, -0.2), V(0.172, 1.12, -0.2), V(0.172, 1.235, -0.2)], rows: 30, radial: 24,
      ring: (t) => {
        const r = curve1([[0, 0.028], [0.05, 0.033], [0.72, 0.033], [0.82, 0.02], [0.84, 0.022], [0.97, 0.022], [1, 0.018]])(t);
        return [r, r];
      },
      color: (t) => (t > 0.83 ? RUBBER : hex(0x6f8792)),
    }));
    this.#add('cloth', sweep({
      points: [V(0.168, 1.0, -0.2), V(0.168, 1.06, -0.2), V(0.17, 1.12, -0.2)], rows: 10, radial: 24,
      ring: (t) => [0.034 + 0.004 * smoothstep(0, 0.4, t), 0.04], color: PACK_TRIM,
    }));
    // Shoulder straps lie on the jacket: over the shoulder, down the chest,
    // back under the arm. [height, angle from the front in degrees].
    const route = [[1.4, 158], [1.455, 140], [1.483, 105], [1.472, 66], [1.43, 47], [1.36, 41], [1.28, 42], [1.2, 48], [1.12, 62], [1.06, 88], [1.02, 125], [1.0, 148]];
    for (const side of [-1, 1]) {
      const points = route.map(([y, phi]) => onTorso(y, side * deg(phi), 0.0095));
      const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
      const T = V(), out = V(), P = V();
      this.#add('cloth', sweep({
        points, rows: 48, radial: 12,
        side: (t) => {
          curve.getPointAt(t, P);
          curve.getTangentAt(t, T);
          // Outward from the body: up over the shoulder, sideways below it.
          out.set(P.x * 0.9, smoothstep(1.38, 1.47, P.y) * 0.3, P.z).normalize();
          return V().crossVectors(T, out);
        },
        // Padded over the shoulder and chest, plain webbing under the arm.
        ring: (t, a) => {
          const pad = smoothstep(0.66, 0.6, t);
          return roundedRing(lerp(0.011, 0.028, pad), lerp(0.0018, 0.0065, pad), a, 3);
        },
        color: (t, a) => (t > 0.63 || Math.abs(Math.sin(a)) > 0.93 ? PACK_TRIM : PACK),
      }));
    }
    // Sternum strap and its buckle.
    const chest = [-40, -20, 0, 20, 40].map((phi) => onTorso(1.335, deg(phi), 0.012));
    this.#add('cloth', sweep({ points: chest, rows: 20, radial: 8, side: V(0, 1, 0), ring: () => [0.009, 0.0015], color: PACK_TRIM }));
    this.#addPlain('gear', new THREE.CapsuleGeometry(0.009, 0.026, 4, 12).rotateZ(Math.PI / 2).scale(1, 1, 0.5).translate(0, 1.335, chest[2].z + 0.003), RUBBER);
  }
}

// ---------------------------------------------------------------------------
// Face: a head-shaped solid with its features raised and hollowed. Distances
// are metres from the head's centre; the eyes sit at mid-height.
// ---------------------------------------------------------------------------
const EYE = V(0.0315, 0.0, 0.0692);

function faceGeometry() {
  const around = 112, up = 116;
  const pos = [], uv = [], col = [], idx = [];
  for (let j = 0; j <= up; j++) {
    const v = j / up;
    const lat = Math.PI * (v - 0.5); // chin to crown
    for (let i = 0; i <= around; i++) {
      // Vertices crowd toward the face (u = 0) where the detail is.
      const u = ((i % around) / around) * 2 - 1;
      const lon = Math.PI * (0.42 * u + 0.58 * u * Math.abs(u));
      const { p, c } = facePoint(Math.cos(lat) * Math.sin(lon), Math.sin(lat), Math.cos(lat) * Math.cos(lon));
      pos.push(p.x, p.y, p.z);
      uv.push(u * 0.1, v * 0.2);
      pushSRGB(col, c);
    }
  }
  const row = around + 1;
  for (let j = 0; j < up; j++) {
    for (let i = 0; i < around; i++) {
      const a = j * row + i, b = a + row;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = coloredGeometry(pos, uv, col, idx);
  weldSeam(g, up, around);
  return g;
}

/** Surface point and colour of the head in unit direction (dx, dy, dz). */
function facePoint(dx, dy, dz) {
  const n = 2.25;
  const k = Math.pow(Math.abs(dx / 0.0745) ** n + Math.abs(dy / 0.116) ** n + Math.abs(dz / 0.0965) ** n, -1 / n);
  let x = dx * k, z = dz * k;
  const y = dy * k;
  // Skull widest behind the ears; the jaw narrows toward the chin.
  x *= 1 + 0.05 * smoothstep(0.03, -0.05, z) - 0.27 * smoothstep(-0.035, -0.118, y);
  if (z < 0) z *= 1 - 0.42 * smoothstep(-0.03, -0.1, y); // nape
  const ex = Math.abs(x);
  const w = smoothstep(0.015, 0.05, z);
  const noseT = smoothstep(0.014, -0.036, y);
  const lipW = smoothstep(0.0265, 0.006, ex);
  const mouth = -0.0637 + 0.0026 * smoothstep(0.01, 0.026, ex); // line between the lips, corners slightly up
  z += w * (
    0.0045 * gauss(ex - 0.027, 0.017) * gauss(y - 0.0205, 0.0075) // brow
    - 0.0115 * gauss(ex - 0.0315, 0.0125) * gauss(y - 0.0005, 0.0105) // eye socket
    + lerp(0.003, 0.0215, noseT) * gauss(ex, lerp(0.006, 0.0082, noseT)) * smoothstep(-0.0475, -0.0395, y) * smoothstep(0.03, 0.006, y) // bridge
    + 0.0035 * gauss(ex, 0.0075) * gauss(y + 0.034, 0.0065) // nose tip
    + 0.0095 * gauss(ex - 0.0128, 0.0046) * gauss(y + 0.0375, 0.0058) // nostril wings
    + 0.0035 * gauss(ex - 0.045, 0.013) * gauss(y + 0.02, 0.013) // cheekbones
    - 0.0022 * gauss(ex - 0.026 - (-0.045 - y) * 0.3, 0.005) * gauss(y + 0.05, 0.014) // smile lines
    + 0.0065 * gauss(ex, 0.027) * gauss(y + 0.063, 0.02) // the lips sit on the curve of the teeth
    + 0.0028 * gauss(y - mouth - 0.0045, 0.0034) * lipW * (1 - 0.25 * gauss(ex, 0.003))
    + 0.0036 * gauss(y - mouth + 0.006, 0.0042) * lipW
    - 0.003 * gauss(y - mouth, 0.0016) * smoothstep(0.027, 0.02, ex) // between the lips
    - 0.003 * gauss(y + 0.081, 0.005) * gauss(ex, 0.018)
    + 0.0075 * gauss(ex, 0.018) * gauss(y + 0.1, 0.012) // chin
  );
  if (ex > 0.04) x += Math.sign(x) * 0.004 * gauss(y + 0.072, 0.018) * gauss(z - 0.02, 0.022); // corner of the jaw

  // Colour: redder at the cheeks, nose and lips; darker in the sockets and nostrils.
  let c = SKIN;
  c = mixRGB(c, FLUSH, 0.35 * w * (gauss(ex - 0.042, 0.014) * gauss(y + 0.028, 0.013) + gauss(ex, 0.013) * gauss(y + 0.036, 0.009)));
  c = c.map((v) => v * (0.97 + 0.06 * noise01(x * 260, y * 260, z * 260)));
  if (z > 0.05) {
    c = mixRGB(c, SKIN.map((v) => v * 0.74), 0.4 * gauss(ex - 0.03, 0.013) * gauss(y - 0.004, 0.0085));
    // Lips taper to the corners; the upper one has a shallow bow.
    const taper = Math.sqrt(Math.max(0, 1 - (ex / 0.0258) ** 2));
    const upper = smoothstep(0.0078 * taper - 0.0012 * gauss(ex, 0.003), 0.0055 * taper, y - mouth);
    const lower = smoothstep(-0.0112 * taper, -0.0078 * taper, y - mouth);
    if (ex < 0.0258) c = mixRGB(c, LIP, 0.62 * upper * lower);
    c = mixRGB(c, hex(0x4a241d), 0.75 * gauss(y - mouth, 0.0011) * smoothstep(0.027, 0.021, ex));
    c = mixRGB(c, 0.1, 0.9 * smoothstep(1, 0.6, Math.hypot((ex - 0.0068) / 0.0036, (y + 0.0452) / 0.0022)));
    // Eyebrows: short hairs, thinning outward.
    const arch = 0.0215 + 0.0035 * Math.sin(clamp((ex - 0.012) / 0.036, 0, 1) * 2.4);
    const brow = smoothstep(0.0045, 0.002, Math.abs(y - arch) * lerp(1, 1.7, smoothstep(0.03, 0.05, ex))) * smoothstep(0.01, 0.015, ex) * smoothstep(0.052, 0.043, ex);
    c = mixRGB(c, HAIR, brow * (0.55 + 0.4 * noise01(x * 900 + y * 700, y * 300, 2)));
  }
  // Short hair: a hairline round the face, short back and sides.
  // The lowest hair is high on the forehead, dips to a sideburn ahead of the
  // ear, clears the ear, and falls to the nape behind it.
  const ragged = 0.005 * (noise01(x * 300, 3, z * 300) - 0.5);
  const line = ragged + curve1([[-0.1, -0.066], [-0.045, -0.052], [-0.028, 0.012], [-0.006, 0.022], [0.004, -0.012], [0.02, -0.004], [0.03, 0.03], [0.045, 0.056], [0.06, 0.066]])(z);
  const hair = smoothstep(line - 0.003, line + 0.006, y);
  const lock = noise01(x * 210, y * 55, z * 210);
  const lift = 1 + hair * (0.03 + 0.03 * lock) * smoothstep(line - 0.003, line + 0.025, y);
  c = mixRGB(c, HAIR.map((v) => v * (0.65 + 0.9 * lock)), clamp(hair * 1.15, 0, 1));
  return { p: V(x * lift, y * lift, z * lift), c };
}

/** Eyeball with iris and pupil, and the two eyelids that frame it as an almond. */
function eyeGeometry(side) {
  const R = 0.0134;
  const eye = new THREE.SphereGeometry(R, 24, 36).rotateX(Math.PI / 2); // a pole faces forward
  const p = eye.attributes.position, col = [], d = V();
  for (let i = 0; i < p.count; i++) {
    d.fromBufferAttribute(p, i).normalize();
    const off = Math.acos(clamp(d.z, -1, 1)); // angle from the line of sight
    let c = mixRGB(hex(0xe6ddd3), hex(0xc99a8a), smoothstep(0.6, 1.1, off));
    if (off < 0.5) c = mixRGB(hex(0x4f351f), hex(0x7a5734), 0.6 * smoothstep(0.2, 0.36, off));
    if (off > 0.43 && off < 0.5) c = hex(0x2a1b10); // dark rim of the iris
    if (off < 0.2) c = [0.015, 0.012, 0.01];
    pushSRGB(col, c);
  }
  eye.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  // Lids are slices of a slightly larger ball that meet at the corners of the eye.
  const lid = (from, to, tone) => {
    const rows = 14, radial = 28, pos = [], uv = [], cc = [], idx = [];
    for (let j = 0; j <= rows; j++) {
      const e = lerp(from, to, j / rows); // elevation of this line above straight ahead
      for (let i = 0; i <= radial; i++) {
        const a = lerp(-1.45, 1.45, i / radial); // corner to corner
        const r = R * (1.075 - 0.03 * gauss(j, 0.8));
        pos.push(Math.sin(a) * r, Math.cos(a) * Math.sin(e) * r, Math.cos(a) * Math.cos(e) * r);
        uv.push(0, 0);
        const lash = j === 0 ? tone : 1;
        pushSRGB(cc, SKIN.map((v) => v * 0.86 * lash));
      }
    }
    const row = radial + 1;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < radial; i++) {
        const a = j * row + i, b = a + row;
        if (to > from) idx.push(a, a + 1, b, a + 1, b + 1, b);
        else idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    }
    return coloredGeometry(pos, uv, cc, idx);
  };
  const lids = mergeGeometries([lid(0.33, 1.6, 0.18), lid(-0.4, -1.6, 0.7)]);
  for (const g of [eye, lids]) g.rotateZ(side * 0.07).rotateY(side * 0.1).translate(side * EYE.x, EYE.y, EYE.z);
  return { eye, lids };
}

/** Outer ear: rolled rim, inner ridge and hollow, standing off the head. */
function earGeometry(side) {
  const rings = 14, radial = 36, pos = [], uv = [], col = [], idx = [];
  for (let j = 0; j <= rings; j++) {
    const r = j / rings;
    for (let i = 0; i <= radial; i++) {
      const a = ((i % radial) / radial) * TAU; // 0 = top, 90° = toward the back
      const back = Math.sin(a), top = Math.cos(a);
      const wide = back > 0 ? lerp(0.012, 0.0205, smoothstep(-0.9, 0.5, top)) : 0.0105;
      const rim = 0.0048 * gauss(r - 0.86, 0.085) * smoothstep(-0.75, -0.2, top + Math.max(0, back) * 0.5);
      const ridge = 0.0035 * gauss(r - 0.58, 0.09) * (back > -0.2 ? 1 : 0.2);
      const bowl = -0.0035 * gauss(r, 0.33);
      const edge = -0.014 * smoothstep(0.92, 1, r);
      const out = 0.005 + rim + ridge + bowl + edge + Math.max(0, back) * r * 0.009;
      pos.push(side * (0.0815 + out), top * r * 0.0315 - 0.012, -0.008 - back * r * wide - top * r * 0.004);
      uv.push(0, 0);
      pushSRGB(col, mixRGB(SKIN, FLUSH, 0.3).map((v) => v * (1 + (rim + ridge + bowl) * 45)));
    }
  }
  const row = radial + 1;
  for (let j = 0; j < rings; j++) {
    for (let i = 0; i < radial; i++) {
      const a = j * row + i, b = a + row;
      if (side < 0) idx.push(a, b, a + 1, a + 1, b, b + 1);
      else idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = coloredGeometry(pos, uv, col, idx);
  weldSeam(g, rings, radial);
  return g;
}
