import * as THREE from 'three';
import { taperedTube, mergedMesh } from './geometry.js';

const UP = new THREE.Vector3(0, 1, 0);
const MAIN_ROOTS = 22;

/**
 * No taproot: a shallow mat, mostly within ~1 m of the surface, that spreads 30+ m from the trunk.
 * Main roots radiate from the base and fork recursively (two levels).
 */
export class RootSystem {
  /** @param {() => number} rng */
  constructor(rng) {
    this.rng = rng;
    this.geos = [];
  }

  /** Returns a Group holding one merged root mesh. */
  build(material) {
    const { rng } = this;
    for (let i = 0; i < MAIN_ROOTS; i++) {
      const a = (i / MAIN_ROOTS) * Math.PI * 2 + rng() * 0.2;
      const dir = new THREE.Vector3(Math.cos(a), 0, Math.sin(a));
      this.#grow(new THREE.Vector3(Math.cos(a) * 3, -0.3, Math.sin(a) * 3), dir, 26 + rng() * 14, 0.9 + rng() * 0.5, 2);
    }
    const g = new THREE.Group();
    g.add(mergedMesh(this.geos, material));
    return g;
  }

  // One root wandering outward just below the surface, then its forks.
  #grow(start, dir, len, r, depth) {
    const { rng } = this;
    const pts = [start.clone()];
    const p = start.clone();
    const d = dir.clone();
    const steps = 5;
    for (let i = 0; i < steps; i++) {
      d.applyAxisAngle(UP, (rng() - 0.5) * 0.5);
      p.addScaledVector(d, len / steps);
      p.y = -0.3 - rng() * 0.9 * Math.min(1, (i + 1) / 2); // most roots lie within ~1 m of the surface
      pts.push(p.clone());
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    this.geos.push(taperedTube(curve, r, r * 0.1, 12, 6, Math.max(1, len / 4)));
    if (depth === 0) return;
    const forks = 2 + Math.floor(rng() * 2);
    for (let i = 0; i < forks; i++) {
      const u = 0.3 + rng() * 0.6;
      const sp = curve.getPointAt(u);
      const sd = curve.getTangentAt(u).setY(0).normalize().applyAxisAngle(UP, (rng() < 0.5 ? -1 : 1) * (0.4 + rng() * 0.6));
      this.#grow(sp, sd, len * (0.4 + rng() * 0.3), r * 0.4, depth - 1);
    }
  }
}
