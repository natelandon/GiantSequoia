import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { curve1, sweep, coloredGeometry, mixRGB, noise01, pushSRGB } from './animalKit.js';
import { mulberry32, smoothstep, lerp } from './util.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// Colours picked from a photo of P. nitidus (sRGB).
const RED_BROWN = [0.4, 0.1, 0.065];
const BLACK = [0.075, 0.06, 0.06];
const CREAM = [0.9, 0.86, 0.78];
const HAIR = [0.72, 0.6, 0.42];

/**
 * Longhorn cone beetle, Phymatodes nitidus, ~1.2 cm, shown 2.5x life size.
 * Glossy and pitted: black wing covers with red-brown shoulders and two cream
 * bands, a globular thorax, club-thighed legs and jointed antennae, with fine
 * pale hairs.
 *
 * Axes (metres, life size): +z = head, +y = up; the feet stand at y = -0.0005.
 */
export class Beetle extends THREE.Group {
  /** @type {THREE.Group[]} left and right antennae, pivoting where they meet the head */
  antennae = [];

  constructor() {
    super();
    const shell = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, envMapIntensity: 0.45 });
    const matte = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55 });
    const body = [...this.#wingCovers(), ...this.#thoraxAndHead(), this.#abdomen()];
    const limbs = [...this.#legs(), ...this.#hairs()];
    this.add(new THREE.Mesh(mergeGeometries(body), shell), new THREE.Mesh(mergeGeometries(limbs), matte));
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.00085, 0.0023, 0.0062);
      pivot.add(new THREE.Mesh(this.#antenna(side), matte));
      this.add(pivot);
      this.antennae.push(pivot);
    }
    this.scale.setScalar(2.5); // shown 2.5x life size
    this.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  }

  /** The two wing covers: long, domed, meeting in a seam, each rounded at its own tip. */
  #wingCovers() {
    const rows = 80, cols = 26;
    const half = curve1([[0, 0.00175], [0.08, 0.00235], [0.2, 0.00228], [0.55, 0.00235], [0.76, 0.00225], [0.87, 0.0019], [0.95, 0.00125], [0.985, 0.0007], [1, 0.00015]]);
    const height = curve1([[0, 0.0011], [0.1, 0.00175], [0.35, 0.0019], [0.75, 0.0017], [0.9, 0.0012], [0.97, 0.0007], [1, 0.0002]]);
    return [-1, 1].map((side) => {
      const pos = [], uv = [], col = [], idx = [];
      for (let j = 0; j <= rows; j++) {
        const t = j / rows; // 0 at the shoulders, 1 at the tip
        const w = half(t), h = height(t), z = lerp(0.00185, -0.0066, t);
        for (let i = 0; i <= cols; i++) {
          const s = i / cols; // 0 at the seam, 1 at the lower edge
          const a = s * 1.95; // wraps past the widest point, tucking under
          const seam = 0.00012 * Math.exp(-((s / 0.05) ** 2)); // sutural groove
          const tip = smoothstep(0.86, 1, t);
          const gap = 0.00001 + tip * tip * 0.00022; // the tips part slightly
          const pit = 0.00003 * smoothstep(0.62, 0.85, noise01(Math.sin(a) * w * 9500, t * 85, side * 7)) * (1 - tip);
          const shoulder = 0.00016 * Math.exp(-(((s - 0.55) / 0.16) ** 2) - ((t - 0.07) / 0.06) ** 2);
          pos.push(side * (gap + Math.sin(a) * (w - gap - pit + shoulder)), 0.0016 + Math.cos(a) * h - seam - pit + shoulder, z);
          uv.push(s, t);
          // Red-brown shoulders fading to black; the cream bands slant back toward the edge.
          let c = mixRGB(RED_BROWN, BLACK, smoothstep(0.2, 0.34, t + 0.05 * noise01(s * 6, t * 9, side)));
          const ragged = 0.012 * (noise01(s * 22, t * 40, side * 3) - 0.5);
          const band = (at, slant, thick) => smoothstep(thick, thick * 0.72, Math.abs(t - at - slant * (s - 0.35) + ragged)) * smoothstep(0.03, 0.09, s);
          c = mixRGB(c, CREAM, Math.max(band(0.37, -0.07, 0.03), band(0.66, 0.08, 0.032)));
          pushSRGB(col, c.map((v) => v * (1 - 9000 * pit) * (s < 0.025 ? 0.5 : 1)));
        }
      }
      const n = cols + 1;
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const p = j * n + i, q = p + n;
          if (side < 0) idx.push(p, q, p + 1, p + 1, q, q + 1);
          else idx.push(p, p + 1, q, p + 1, q + 1, q);
        }
      }
      return coloredGeometry(pos, uv, col, idx);
    });
  }

  #abdomen() {
    // Segmented underside, filling the space below the wing covers.
    return sweep({
      points: [V(0, 0.0013, -0.0062), V(0, 0.00135, -0.002), V(0, 0.0014, 0.0024)], rows: 40, radial: 24,
      ring: (t) => {
        const r = curve1([[0, 0.0003], [0.12, 0.0013], [0.4, 0.002], [0.85, 0.0021], [1, 0.0014]])(t) * (1 - 0.05 * smoothstep(0.25, 0, Math.abs(((t * 7) % 1) - 0.5)));
        return [r, r * 0.52];
      },
      color: (t) => mixRGB(BLACK, RED_BROWN, 0.55 * smoothstep(0.55, 0.9, t)),
    });
  }

  #thoraxAndHead() {
    const pitted = (x, y, k) => 0.82 + 0.3 * smoothstep(0.3, 0.6, noise01(x * k, y * k, 4));
    const thoraxW = curve1([[0, 0.00125], [0.1, 0.00145], [0.5, 0.0021], [0.85, 0.0016], [1, 0.0012]]);
    const thorax = sweep({
      points: [V(0, 0.00185, 0.0015), V(0, 0.00205, 0.0031), V(0, 0.00195, 0.0047)], rows: 34, radial: 40,
      ring: (t) => [thoraxW(t), thoraxW(t) * 0.86],
      // Dark on top, deep red at the sides.
      color: (t, a, p) => mixRGB(RED_BROWN, BLACK, 0.85 * smoothstep(0.1, 0.8, Math.cos(a)) * smoothstep(0.05, 0.35, t)).map((v) => v * pitted(p.x + p.z, p.y + p.z * 0.7, 6200)),
    });
    const headW = curve1([[0, 0.00115], [0.3, 0.00128], [0.6, 0.00118], [0.85, 0.0008], [1, 0.0005]]);
    const head = sweep({
      points: [V(0, 0.00195, 0.0045), V(0, 0.00185, 0.0058), V(0, 0.00125, 0.0071)], rows: 24, radial: 32,
      ring: (t) => [headW(t), headW(t) * 0.88], color: (t, a, p) => mixRGB(BLACK, RED_BROWN, 0.35).map((v) => v * pitted(p.x + p.z, p.y, 7000)),
    });
    const parts = [thorax, head];
    // A narrow plate (scutellum) between the thorax and the wing covers.
    parts.push(sweep({ points: [V(0, 0.0031, 0.0019), V(0, 0.00318, 0.0015), V(0, 0.00325, 0.0012)], rows: 5, radial: 10, ring: (t) => [0.0004 * (1 - 0.7 * t), 0.0001], color: BLACK }));
    for (const side of [-1, 1]) {
      // Jaws.
      parts.push(sweep({ points: [V(side * 0.0005, 0.0012, 0.0069), V(side * 0.0006, 0.001, 0.0076), V(side * 0.00008, 0.0009, 0.0081)], rows: 8, radial: 10, ring: (t) => [0.00024 * (1 - 0.8 * t), 0.0002 * (1 - 0.7 * t)], color: BLACK }));
      // Eyes curve round the base of the antennae: a kidney of tiny facets.
      parts.push(sweep({ points: [V(side * 0.00098, 0.0027, 0.0058), V(side * 0.00118, 0.0023, 0.00555), V(side * 0.00122, 0.0018, 0.0056), V(side * 0.00104, 0.00135, 0.0059)], rows: 16, radial: 14, side: V(0, 0, 1), ring: (t) => { const r = 0.00036 * Math.sqrt(Math.max(0.02, 1 - (2 * t - 1) ** 4)); return [r, r * 0.75]; }, color: (t, a) => [0.05, 0.04, 0.04].map((v) => v * (1 + 0.5 * Math.sin(t * 60) * Math.sin(a * 9))) }));
      // Feelers (palps) under the jaws.
      parts.push(sweep({ points: [V(side * 0.00045, 0.0009, 0.0067), V(side * 0.0008, 0.0006, 0.0073), V(side * 0.0007, 0.0002, 0.0078)], rows: 8, radial: 7, ring: (t) => { const r = 0.00009 * (1 + 0.5 * Math.sin(t * 9)); return [r, r]; }, color: RED_BROWN }));
    }
    return parts;
  }

  /** Eleven-jointed antenna, relative to its socket; each joint widens to its far end. */
  #antenna(side) {
    const points = [V(0, 0, 0), V(side * 0.0016, 0.0011, 0.0013), V(side * 0.0042, 0.0014, 0.0007), V(side * 0.0068, 0.0007, -0.0021), V(side * 0.0079, 0.0002, -0.0049)];
    const joints = 11;
    return sweep({
      points, rows: 88, radial: 8, side: V(0, 1, 0),
      ring: (t) => {
        const f = (t * joints) % 1, k = Math.min(joints - 1, Math.floor(t * joints));
        const thick = (k === 0 ? 0.00026 : lerp(0.0002, 0.00012, k / joints)) * (t > 0.995 ? 0.3 : 1);
        const r = thick * (0.62 + 0.42 * smoothstep(0, 0.85, f) - 0.45 * smoothstep(0.9, 1, f));
        return [r, r];
      },
      color: (t) => mixRGB(RED_BROWN, [0.3, 0.2, 0.13], smoothstep(0.3, 0.8, t)),
    });
  }

  /** Six legs: swollen thigh, slim shin, and a foot of small pads ending in two claws. */
  #legs() {
    const parts = [];
    for (const side of [-1, 1]) {
      for (const [z, spread, reach] of [[0.0036, 0.9, 0.85], [0.0006, -0.15, 1], [-0.0014, -1, 1.2]]) {
        const hip = V(side * 0.0009, 0.0011, z);
        const knee = V(side * (0.0009 + 0.0024 * reach), 0.0024, z + spread * 0.0013 * reach);
        const heel = knee.clone().add(V(side * 0.0009 * reach, -0.0025, spread * 0.0013 * reach));
        const toe = heel.clone().add(V(side * 0.0008, -0.00025, spread * 0.0009));
        const up = V(0, 1, 0);
        // Thigh: a thin stalk that swells to a club before the knee.
        const club = curve1([[0, 0.00022], [0.35, 0.0002], [0.72, 0.00052], [0.92, 0.00034], [1, 0.0002]]);
        parts.push(sweep({ points: [hip, hip.clone().lerp(knee, 0.5).add(V(0, 0.0001, 0)), knee], rows: 18, radial: 12, side: up, ring: (t) => [club(t), club(t) * 0.85], color: (t) => RED_BROWN.map((v) => v * (1.05 - 0.4 * smoothstep(0.55, 0.8, t))) }));
        parts.push(sweep({ points: [knee, knee.clone().lerp(heel, 0.5).add(V(side * 0.0001, 0, 0)), heel], rows: 10, radial: 9, side: V(0, 0, 1), ring: (t) => { const r = lerp(0.00013, 0.0002, t); return [r, r]; }, color: RED_BROWN.map((v) => v * 0.75) }));
        parts.push(sweep({ points: [heel, heel.clone().lerp(toe, 0.5), toe], rows: 20, radial: 8, side: up, ring: (t) => { const f = (t * 4) % 1; const r = 0.00016 * (0.55 + 0.5 * f); return [r * 0.6, r]; }, color: [0.42, 0.27, 0.17] }));
        const d = toe.clone().sub(heel).normalize(), across = V().crossVectors(d, up).normalize();
        for (const e of [-1, 1]) {
          parts.push(sweep({ points: [toe, toe.clone().addScaledVector(d, 0.00022).addScaledVector(across, e * 0.00012), toe.clone().addScaledVector(d, 0.00034).addScaledVector(across, e * 0.00016).add(V(0, -0.00012, 0))], rows: 4, radial: 5, side: up, ring: (t) => [0.00005 * (1 - 0.8 * t), 0.00005 * (1 - 0.8 * t)], color: BLACK }));
        }
      }
    }
    return parts;
  }

  /** Sparse, fine pale hairs on the thorax and along the wing covers. */
  #hairs() {
    const rng = mulberry32(12), parts = [];
    const hair = (root, out, len) => {
      const lean = V((rng() - 0.5) * 0.5, 0.1, -1.6 + rng() * 0.6);
      const d = out.clone().add(lean).normalize();
      parts.push(sweep({ points: [root, root.clone().addScaledVector(d, len * 0.5).addScaledVector(out, len * 0.06), root.clone().addScaledVector(d, len)], rows: 3, radial: 3, ring: (t) => [0.000014 * (1 - 0.8 * t), 0.000014 * (1 - 0.8 * t)], color: HAIR }));
    };
    for (let i = 0; i < 90; i++) {
      const a = (rng() - 0.5) * 3.4, t = rng();
      const out = V(Math.sin(a), Math.cos(a), 0);
      if (i < 45) hair(V(out.x * 0.0019 * Math.sin(0.6 + t * 1.9), 0.002 + out.y * 0.00165 * Math.sin(0.6 + t * 1.9), 0.002 + t * 0.0024), out, 0.0004 + rng() * 0.0004);
      else hair(V(out.x * 0.00225, 0.0016 + out.y * 0.0017, 0.001 - t * 0.0062), out, 0.0003 + rng() * 0.0003);
    }
    return parts;
  }

  /** Antennae feel around, for time t (s). */
  animate(t) {
    for (const [k, an] of this.antennae.entries()) {
      an.rotation.y = Math.sin(t * 2.3 + k * 1.7) * 0.14;
      an.rotation.x = Math.sin(t * 1.7 + k * 2.4) * 0.1;
    }
  }
}
