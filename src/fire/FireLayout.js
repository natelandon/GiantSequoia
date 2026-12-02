import * as THREE from 'three';
import { trunkRadiusAt } from '../tree.js';
import { AREA_R, DIST_TO_TREE, distToSource } from './geometry.js';

/**
 * Where everything burns: ladder fuel, flame and smoke emitters per
 * scenario, and seed release points in the crown. Pure placement data, drawn
 * from one seeded random stream in a fixed order so every load (and every
 * scenario switch) looks the same.
 */
export class FireLayout {
  /**
   * @param {() => number} rng  seeded random stream (consumed in order)
   * @param {{crownPoints: THREE.Vector3[]}} tree
   */
  constructor(rng, tree) {
    this.rng = rng;
    this.ladder = this.#ladder();
    this.flames = { ground: this.#groundFlames(), mega: this.#megaFlames(tree.crownPoints) };
    this.smoke = {
      ground: this.#smokeFrom(this.flames.ground, 320, (r) => ({ size: 7 + r() * 6, rise: 25 + r() * 20, band: 30 })),
      mega: this.#smokeFrom(this.flames.mega, 460, (r) => ({ size: 12 + r() * 12, rise: 60 + r() * 40, band: 60 })),
    };
    this.seedStarts = Array.from({ length: 2600 }, () => {
      const p = tree.crownPoints[Math.floor(rng() * tree.crownPoints.length)];
      return new THREE.Vector3(p.x + (rng() - 0.5) * 4, p.y - rng() * 2, p.z + (rng() - 0.5) * 4);
    });
  }

  /** n random points on the ground disk around the trunk, mapped by fn(x, z). */
  #disk(n, fn) {
    const { rng } = this, out = [];
    while (out.length < n) {
      const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * AREA_R;
      if (r < 6.6) continue; // inside the trunk
      out.push(fn(Math.cos(a) * r, Math.sin(a) * r));
    }
    return out;
  }

  /** Ignition distance with a little randomness, so the front looks ragged. */
  #jitter(v) {
    return v + (this.rng() - 0.5) * 3;
  }

  /** Young firs and cedars crowding the giant (megafire scenario only). */
  #ladder() {
    const { rng } = this, ladder = [];
    while (ladder.length < 70) {
      const a = rng() * Math.PI * 2, r = 9 + rng() * 30;
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (x > -3 && x < 8 && z > 5 && z < 14) continue; // keep the person and cones visible
      ladder.push({ x, z, h: 4 + rng() * 10 });
    }
    return ladder;
  }

  #groundFlames() {
    const { rng } = this;
    return [
      ...this.#disk(6000, (x, z) => {
        const h = 0.5 + Math.pow(rng(), 1.5) * 1.7;
        return { x, y: 0, z, d: this.#jitter(distToSource(x, z)), h, w: h * 1.1, seed: rng(), band: 9 };
      }),
      // Flames flare against the trunk base as the front passes.
      ...Array.from({ length: 50 }, () => {
        const a = rng() * Math.PI * 2, r = trunkRadiusAt(0.5) * (1.02 + rng() * 0.08);
        const x = Math.cos(a) * r, z = Math.sin(a) * r, h = 1.5 + rng() * 1.8;
        return { x, y: 0, z, d: this.#jitter(distToSource(x, z)), h, w: h * 0.6, seed: rng(), band: 10 };
      }),
    ];
  }

  #megaFlames(crownPoints) {
    const { rng } = this;
    return [
      ...this.#disk(5000, (x, z) => {
        const h = 2.5 + Math.pow(rng(), 1.3) * 6;
        return { x, y: 0, z, d: this.#jitter(distToSource(x, z)), h, w: h * 0.8, seed: rng(), band: 22 };
      }),
      // Burning thickets: flames climb each young tree.
      ...this.ladder.flatMap((t) =>
        Array.from({ length: 5 }, (_, i) => {
          const y = (i / 5) * t.h * 0.8, h = 3 + rng() * 4;
          const x = t.x + (rng() - 0.5) * 3, z = t.z + (rng() - 0.5) * 3;
          return { x, y, z, d: distToSource(t.x, t.z) + y * 0.4, h, w: h * 0.6, seed: rng(), band: 18 };
        }),
      ),
      // Fire running up the trunk toward the crown.
      ...Array.from({ length: 40 }, () => {
        const y = rng() * 30, a = rng() * Math.PI * 2, r = trunkRadiusAt(y) * 1.05;
        const h = 4 + rng() * 4;
        return { x: Math.cos(a) * r, y, z: Math.sin(a) * r, d: DIST_TO_TREE + y * 0.8, h, w: h * 0.55, seed: rng(), band: 20 };
      }),
      // Crown fire: flames among the foliage clumps, igniting from below.
      ...crownPoints.map((p) => {
        const h = 6 + rng() * 5;
        return { x: p.x, y: p.y - 1, z: p.z, d: DIST_TO_TREE + 22 + (p.y - 38) * 0.55, h, w: h * 0.65, seed: rng(), band: 28 };
      }),
    ];
  }

  /** n smoke emitters picked from the flames, each given a puff shape. */
  #smokeFrom(flames, n, shape) {
    const { rng } = this;
    const picked = Array.from({ length: n }, () => flames[Math.floor(rng() * flames.length)]);
    return picked.map((f) => ({ ...f, ...shape(rng) }));
  }
}
