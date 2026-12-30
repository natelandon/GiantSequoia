import * as THREE from 'three';
import { mulberry32, clamp } from './util.js';

// ---------------------------------------------------------------------------
// Where things lie on the forest floor. Pure placement data from seeded random
// streams, shared by the ground shader (as a small map of green patches and
// shaded spots) and by the objects themselves (forestFloor.js).
// ---------------------------------------------------------------------------

/** Half-width (m) of the square covered by the floor map. */
export const FLOOR_MAP_HALF = 128;
const MAP_PX = 512;

// Places to keep clear of anything solid: { x, z, r }.
const CLEAR = [
  { x: 0, z: 0, r: 14 }, // the trunk, its buttresses and the squirrel's foraging ground
  { x: 2, z: 11, r: 8 }, // the person, the cones and the views of the fire scar
  { x: 0, z: 20, r: 7 },
  { x: -13, z: 11, r: 10 }, // the bus
  { x: 15, z: 4, r: 3 }, // the ruler
  { x: 19, z: 22, r: 11 }, // the tree-ring slice and the view of it
];

/** The fallen sequoia: lies across the view behind the bus, thick end first. */
const FALLEN_GIANT = { a: [-27, -6], b: [-60, 17], r0: 1.45, r1: 0.7, giant: true, charred: 0.3 };

const isClear = (x, z, margin = 0) => CLEAR.every((c) => Math.hypot(x - c.x, z - c.z) > c.r + margin);

/** Distance from a point to a log's centre line. */
function toLog(x, z, { a, b }) {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const t = clamp(((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz), 0, 1);
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}

export class FloorLayout {
  constructor(seed = 2024) {
    this.rng = mulberry32(seed);
    this.logs = this.#logs();
    this.boulders = this.#boulders();
    this.grassPatches = this.#grassPatches();
    this.shrubs = this.#shrubs();
  }

  /** A random spot between two distances from the tree; `lean` > 1 crowds them toward the tree. */
  spot(min, max, lean = 1) {
    const { rng } = this, a = rng() * Math.PI * 2;
    const r = min + (max - min) * Math.pow(rng(), lean);
    return [Math.cos(a) * r, Math.sin(a) * r];
  }

  /** Free of props, logs and boulders? */
  isFree(x, z, margin = 0) {
    return isClear(x, z, margin)
      && this.logs.every((l) => toLog(x, z, l) > l.r0 + margin)
      && (this.boulders ?? []).every((b) => Math.hypot(x - b.x, z - b.z) > b.s * 1.1 + margin);
  }

  #logs() {
    const { rng } = this;
    const logs = (this.logs = [FALLEN_GIANT]);
    for (let tries = 0; logs.length < 19 && tries < 600; tries++) {
      const [x, z] = this.spot(18, 98, 0.8);
      const len = 5 + rng() * 13, dir = rng() * Math.PI, r0 = 0.13 + rng() ** 2 * 0.36;
      const hx = (Math.cos(dir) * len) / 2, hz = (Math.sin(dir) * len) / 2;
      if (![-1, -0.5, 0, 0.5, 1].every((k) => this.isFree(x + hx * k, z + hz * k, 1.2))) continue;
      logs.push({ a: [x - hx, z - hz], b: [x + hx, z + hz], r0, r1: r0 * (0.45 + rng() * 0.3), bare: rng() < 0.45, charred: rng() < 0.35 ? 0.4 + rng() * 0.4 : 0 });
    }
    return logs;
  }

  #boulders() {
    const { rng } = this, boulders = (this.boulders = []);
    // Half-sunk granite: outcrops of one large boulder with smaller ones around it.
    for (let tries = 0; boulders.length < 78 && tries < 900; tries++) {
      const [x, z] = this.spot(17, 108, 0.75);
      const big = rng() < 0.35, s = big ? 1.1 + rng() ** 2 * 1.9 : 0.25 + rng() * 0.6;
      if (!this.isFree(x, z, s + 0.4)) continue;
      const at = (bx, bz, size) => boulders.push({ x: bx, z: bz, s: size, turn: rng() * 6.28, sx: 0.85 + rng() * 0.45, sy: 0.6 + rng() * 0.35, v: Math.floor(rng() * 3) });
      at(x, z, s);
      for (let i = big ? 2 + Math.floor(rng() * 4) : 0; i > 0; i--) {
        const a = rng() * 6.28, small = 0.18 + rng() * 0.45, d = s * 1.15 + small + rng() * 1.6;
        const bx = x + Math.cos(a) * d, bz = z + Math.sin(a) * d;
        if (this.isFree(bx, bz, small * 0.5)) at(bx, bz, small);
      }
    }
    return boulders;
  }

  #grassPatches() {
    const { rng } = this, patches = [];
    while (patches.length < 60) {
      const [x, z] = this.spot(16, 105, 0.7);
      if (isClear(x, z, 1)) patches.push({ x, z, r: 1.2 + rng() ** 2 * 7 });
    }
    return patches;
  }

  #shrubs() {
    const { rng } = this, shrubs = [];
    // Shrubs grow in loose thickets.
    for (let tries = 0; shrubs.length < 130 && tries < 900; tries++) {
      const [x, z] = this.spot(17, 105, 0.75);
      const kind = rng() < 0.62 ? 'whitethorn' : 'manzanita';
      for (let i = 1 + Math.floor(rng() * 5); i > 0; i--) {
        const sx = x + (rng() - 0.5) * 7, sz = z + (rng() - 0.5) * 7, s = 0.45 + rng() * 0.6;
        if (this.isFree(sx, sz, s + 0.3)) shrubs.push({ x: sx, z: sz, s, kind });
      }
    }
    return shrubs;
  }

  /** Map read by the ground shader: red = grassy patches, green = shade under solid things. */
  makeMap() {
    const data = new Uint8Array(MAP_PX * MAP_PX * 4);
    const stamp = (x, z, r, channel, strength) => {
      const px = MAP_PX / (2 * FLOOR_MAP_HALF);
      const cx = (x + FLOOR_MAP_HALF) * px, cz = (z + FLOOR_MAP_HALF) * px, R = r * px;
      for (let j = Math.max(0, Math.floor(cz - R)); j <= Math.min(MAP_PX - 1, cz + R); j++) {
        for (let i = Math.max(0, Math.floor(cx - R)); i <= Math.min(MAP_PX - 1, cx + R); i++) {
          const k = 1 - Math.hypot(i + 0.5 - cx, j + 0.5 - cz) / R, at = (j * MAP_PX + i) * 4 + channel;
          if (k > 0) data[at] = Math.max(data[at], 255 * strength * Math.min(1, k * 1.6));
        }
      }
    };
    for (const p of this.grassPatches) stamp(p.x, p.z, p.r * 1.25, 0, 1);
    for (const b of this.boulders) stamp(b.x, b.z, b.s * 1.6 + 0.3, 1, 0.75);
    for (const s of this.shrubs) stamp(s.x, s.z, s.s * 1.7, 1, 0.8);
    for (const l of this.logs) {
      const n = Math.ceil(Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]) * 2);
      for (let i = 0; i <= n; i++) stamp(l.a[0] + ((l.b[0] - l.a[0]) * i) / n, l.a[1] + ((l.b[1] - l.a[1]) * i) / n, l.r0 * 1.7 + 0.3, 1, 0.7);
    }
    const map = new THREE.DataTexture(data, MAP_PX, MAP_PX);
    map.magFilter = map.minFilter = THREE.LinearFilter;
    map.needsUpdate = true;
    return map;
  }
}
