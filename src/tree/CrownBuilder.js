import * as THREE from 'three';
import { mulberry32, lerp, clamp } from '../util.js';
import { makeFoliageMesh } from '../foliage.js';
import { TREE_HEIGHT, trunkRadiusAt, trunkCenter } from './trunkShape.js';
import { taperedTube, mergedMesh, makeConeGeometry } from './geometry.js';
import { makeBarkMaterial } from './barkMaterial.js';

// NOTE: every builder here draws from one shared seeded RNG, so the order of
// rng() calls is part of the tree's shape. Reordering them changes the tree.

const LIMB_COUNT = 30;
const UPPER_CLUMPS = 95;
const GOLDEN_ANGLE = 2.39996;

/**
 * The mature crown: a few massive, gnarled limbs carrying open, irregular
 * tufts of foliage, plus clumps hugging the upper trunk and hanging cones.
 * `low` builds a cheap version for background grove trees.
 */
export class CrownBuilder {
  /** @param {() => number} rng  @param {{ low?: boolean }} options */
  constructor(rng, { low = false } = {}) {
    this.rng = rng;
    this.low = low;
    this.limbGeos = [];
    this.foliage = []; // clump items: { p, s, sy, tint }
    this.coneSpots = [];
    this.sideBranches = []; // their curves
    /** Limb paths ({ curve, rb, az, y }): animals walk along these. */
    this.limbs = [];
  }

  /** Returns a Group of limbs, foliage and cones; `userData.crownPoints` on the main tree. */
  build({ limbMaterial, foliageMaterial, foliageTextures }) {
    for (let k = 0; k < LIMB_COUNT; k++) this.#growLimb(k);
    this.#addUpperClumps();

    const group = new THREE.Group();
    const limbs = mergedMesh(this.limbGeos, limbMaterial);
    limbs.castShadow = limbs.receiveShadow = !this.low;
    group.add(limbs);
    shadeByCrownDepth(this.foliage);
    const { rng } = this;
    if (this.low) {
      // Distant trees: half the clumps, each a bit bigger, with simpler cards.
      const sparse = this.foliage.filter((_, i) => i % 2 === 0).map((it) => ({ ...it, s: it.s * 1.25 }));
      group.add(makeFoliageMesh(sparse, { textures: foliageTextures, material: foliageMaterial, rng, cards: 14, shadows: false }));
      return group;
    }
    group.add(makeFoliageMesh(this.foliage, { textures: foliageTextures, material: foliageMaterial, rng }));
    group.add(makeFoliageMesh(this.#branchSprays(), { textures: foliageTextures, material: foliageMaterial, rng: mulberry32(78), cards: 16 }));
    // A sample of clump positions, used to place crown-fire flames and falling seeds.
    group.userData.crownPoints = this.foliage.filter((_, i) => i % 7 === 0).map((it) => it.p.clone());
    group.userData.limbs = this.limbs;
    group.userData.limbMesh = limbs;
    group.add(this.#buildCones());
    return group;
  }

  // Limb k (0 = lowest), spiralling round the trunk, with its side branches and tufts.
  #growLimb(k) {
    const { rng, low } = this;
    const t = k / (LIMB_COUNT - 1);
    const y = 38 + Math.pow(t, 0.95) * 41 + (rng() - 0.5) * 2.5;
    const az = k * GOLDEN_ANGLE + (rng() - 0.5) * 0.9;
    const dir = new THREE.Vector3(Math.cos(az), 0, Math.sin(az));
    const side = new THREE.Vector3(-dir.z, 0, dir.x);
    const L = lerp(15, 4, t) * (0.65 + rng() * 0.6);
    // Some low limbs on old trees are ~1–2 m thick.
    const rb = lerp(1.0, 0.22, t) * (0.7 + rng() * 0.5);
    const curve = this.#limbCurve(y, dir, side, L);
    this.limbGeos.push(taperedTube(curve, rb, rb * 0.12, low ? 8 : 18, low ? 6 : 10, Math.max(1, L / 2)));

    const limb = { t, dir, side, L, rb, curve };
    this.limbs.push({ curve, rb, az: Math.atan2(dir.z, dir.x), y });
    this.#addSideBranches(limb);
    // Larger tuft at the limb tip, and a few along the upper side.
    const tipR = lerp(4.2, 2.6, t) * (0.8 + rng() * 0.4);
    this.#addTuft(curve.getPointAt(1).add(new THREE.Vector3(0, tipR * 0.5, 0)), tipR, 1.05);
    this.#clotheLimb(limb);
  }

  // Gnarled path: leaves near-horizontal, kinks, then turns upward.
  #limbCurve(y, dir, side, L) {
    const { rng } = this;
    const c = trunkCenter(y);
    const pts = [c.clone()];
    const up = new THREE.Vector3(0, 1, 0);
    let p = c.clone().addScaledVector(dir, trunkRadiusAt(y) * 0.9);
    pts.push(p.clone());
    const segs = 5;
    let lift = -0.15 - rng() * 0.2;
    for (let s = 1; s <= segs; s++) {
      lift += 0.12 + rng() * 0.12;
      p = p.clone()
        .addScaledVector(dir, (L / segs) * (0.8 + rng() * 0.4))
        .addScaledVector(side, (rng() - 0.5) * L * 0.18)
        .addScaledVector(up, (L / segs) * lift);
      pts.push(p);
    }
    return new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  }

  // Secondary branches angle up and outward, ending in tufts.
  #addSideBranches({ t, dir, side, L, rb, curve }) {
    const { rng, low } = this;
    const subs = 3 + Math.floor(rng() * 4);
    for (let s = 0; s < subs; s++) {
      const u = 0.3 + (s / subs) * 0.65 + rng() * 0.05;
      const sp = curve.getPointAt(Math.min(u, 1));
      const sl = L * (0.18 + rng() * 0.22);
      const sd = side.clone().multiplyScalar(rng() < 0.5 ? -1 : 1).addScaledVector(dir, 0.7).normalize();
      const end = sp.clone().addScaledVector(sd, sl).add(new THREE.Vector3(0, sl * (0.3 + rng() * 0.5), 0));
      const mid = sp.clone().lerp(end, 0.5).add(new THREE.Vector3((rng() - 0.5) * 0.6, -0.2, (rng() - 0.5) * 0.6));
      const branch = new THREE.CatmullRomCurve3([sp, mid, end]);
      this.sideBranches.push({ curve: branch, t });
      this.limbGeos.push(taperedTube(branch, rb * 0.32, rb * 0.05, low ? 3 : 8, low ? 4 : 6, 1));
      const tr = lerp(3.4, 2.2, t) * (0.8 + rng() * 0.5);
      this.#addTuft(end.clone().add(new THREE.Vector3(0, tr * 0.4, 0)), tr);
      if (rng() < 0.6) this.coneSpots.push(end.clone());
    }
  }

  // Small sprays along the side branches, so they don't stick out bare. They
  // draw from their own RNG, leaving the shape of everything else alone.
  #branchSprays() {
    const rng = mulberry32(77), items = [];
    for (const { curve, t } of this.sideBranches) {
      for (let u = 0.35; u < 1; u += 0.16) {
        const s = lerp(1.5, 1.1, t) * (0.75 + rng() * 0.6);
        const p = curve.getPoint(u).add(new THREE.Vector3((rng() - 0.5) * 1.1, 0.25 + rng() * 0.5, (rng() - 0.5) * 1.1));
        items.push({ p, s, sy: 0.7, tint: 0.95 });
      }
    }
    shadeByCrownDepth(items);
    return items;
  }

  // Foliage masses clothe the outer two-thirds of each limb; a few gaps
  // let the limbs show through, as in photos of old sequoias.
  #clotheLimb({ t, curve }) {
    const { rng } = this;
    for (let u = 0.32; u < 0.97; u += 0.13) {
      if (rng() < 0.15) continue;
      const lift = (rng() < 0.75 ? 1 : -0.4) * (0.8 + rng() * 0.8);
      const center = curve.getPointAt(u).add(new THREE.Vector3(0, lift, 0));
      this.#addTuft(center, lerp(3.0, 2.0, t) * (0.8 + rng() * 0.4), lift > 0 ? 0.95 : 0.75);
    }
  }

  // Upper crown: clumps hugging the trunk below the dead top.
  #addUpperClumps() {
    const { rng } = this;
    for (let i = 0; i < UPPER_CLUMPS; i++) {
      const y = 46 + Math.pow(rng(), 0.7) * 33;
      const spread = lerp(8, 1.5, (y - 46) / 33);
      const a = rng() * Math.PI * 2;
      const r = trunkRadiusAt(y) + 0.5 + rng() * spread;
      const c = trunkCenter(y);
      this.#addTuft(new THREE.Vector3(c.x + Math.cos(a) * r, y, c.z + Math.sin(a) * r), 2.0 + rng() * 1.2, 0.95);
    }
  }

  // A tuft: a few overlapping foliage clumps in a flattened, upward-domed mass.
  #addTuft(center, radius, tint = 1) {
    const { rng } = this;
    const n = Math.max(2, Math.round(radius * 1.5));
    for (let i = 0; i < n; i++) {
      const o = new THREE.Vector3((rng() - 0.5) * 1.3, (rng() - 0.4) * 0.6, (rng() - 0.5) * 1.3).multiplyScalar(radius);
      const outer = o.y > 0 ? 1.08 : 0.82; // tops of tufts catch more light
      this.foliage.push({ p: center.clone().add(o), s: radius * (0.55 + rng() * 0.35), sy: 0.62 + rng() * 0.15, tint: tint * outer });
    }
  }

  // Cones at true size (about 6 cm long), hanging at branch tips.
  #buildCones() {
    const { rng } = this;
    const coneItems = [];
    for (const p of this.coneSpots) {
      for (let i = 0; i < 3; i++) {
        coneItems.push(p.clone().add(new THREE.Vector3((rng() - 0.5) * 1.4, -0.1 - rng() * 0.4, (rng() - 0.5) * 1.4)));
      }
    }
    const coneMat = new THREE.MeshStandardMaterial({ color: 0x66722f, roughness: 0.8, vertexColors: true });
    const cones = new THREE.InstancedMesh(makeConeGeometry(), coneMat, coneItems.length);
    const m = new THREE.Matrix4();
    coneItems.forEach((p, i) => cones.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z)));
    return cones;
  }
}

// Crown-scale occlusion: clumps buried near the trunk get less sky light.
function shadeByCrownDepth(items) {
  for (const it of items) {
    const r = Math.hypot(it.p.x, it.p.z);
    it.tint = (it.tint ?? 1) * lerp(0.62, 1.08, clamp((r - 2.5) / 9, 0, 1));
  }
}

/** Lightning-killed spike top: bleached grey wood poking above the crown. */
export function buildDeadTop(rng) {
  const pts = [];
  for (let i = 0; i <= 5; i++) {
    const y = 73 + i * 2.6;
    const c = trunkCenter(Math.min(y, TREE_HEIGHT));
    pts.push(new THREE.Vector3(c.x + (rng() - 0.5) * 0.5 + i * 0.12, y, c.z + (rng() - 0.5) * 0.5));
  }
  const geos = [taperedTube(new THREE.CatmullRomCurve3(pts), 1.3, 0.08, 16, 12, 4)];
  // A few broken stubs.
  for (let i = 0; i < 4; i++) {
    const y = 77 + i * 2;
    const a = rng() * Math.PI * 2;
    const s = new THREE.Vector3(pts[0].x, y, pts[0].z);
    const e = s.clone().add(new THREE.Vector3(Math.cos(a) * 2.2, 0.8 + rng(), Math.sin(a) * 2.2));
    geos.push(taperedTube(new THREE.LineCurve3(s, e), 0.3, 0.06, 3, 6, 1));
  }
  const mesh = mergedMesh(geos, makeBarkMaterial({ weathering: 1.6, tint: new THREE.Color(0.85, 0.88, 0.9) }));
  mesh.castShadow = true;
  return mesh;
}

/** Young sequoias are narrow, spire-like cones with branches to the ground. */
export function buildJuvenileCrown(rng, foliageMaterial, foliageTextures) {
  const items = [];
  for (let i = 0; i < 1600; i++) {
    const y = 1.5 + Math.pow(rng(), 0.9) * (TREE_HEIGHT - 1.5);
    const tH = y / TREE_HEIGHT;
    const shell = 0.6 + rng() * 0.4;
    const r = 13 * Math.pow(1 - tH, 0.95) * shell + 0.5;
    const a = rng() * Math.PI * 2;
    const c = trunkCenter(y);
    items.push({
      p: new THREE.Vector3(c.x + Math.cos(a) * r, y, c.z + Math.sin(a) * r),
      s: lerp(4.2, 2.2, tH) * (0.7 + rng() * 0.5),
      sy: 0.7,
      tint: 0.62 + shell * 0.45,
    });
  }
  const g = new THREE.Group();
  g.add(makeFoliageMesh(items, { textures: foliageTextures, material: foliageMaterial, rng }));
  return g;
}
