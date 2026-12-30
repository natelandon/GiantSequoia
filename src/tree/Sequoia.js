import * as THREE from 'three';
import { mulberry32 } from '../util.js';
import { makeFoliageTextures, makeFoliageMaterial } from '../foliage.js';
import { TREE_HEIGHT, trunkRadiusAt, heightAtAge, widthFactorAtAge } from './trunkShape.js';
import { makeBarkMaterial } from './barkMaterial.js';
import { TrunkBuilder, BARK_REPEATS } from './TrunkBuilder.js';
import { CrownBuilder, buildDeadTop, buildJuvenileCrown } from './CrownBuilder.js';
import { RootSystem } from './RootSystem.js';

// Young trees keep their lower limbs; by ~400 years the trunk is clear
// and the crown has rounded out.
const JUVENILE_UNTIL = 400;

/**
 * One giant sequoia, built from its parts and scaled by age.
 *
 * Owns a plain `group` (not a Group subclass) so `group.clone()` stays a
 * cheap scene-graph copy for the background grove. Children, in order:
 * trunkGroup, crownGroup, juvenileGroup, rootsGroup.
 *
 * detail: 'high' for the main, explorable tree; 'low' for background grove
 * trees (simpler trunk/limbs, half the foliage, no shadows, roots or cones).
 */
export class Sequoia {
  constructor({ detail = 'high' } = {}) {
    const low = detail === 'low';
    const rng = mulberry32(2024);
    // Only the main (explorable) tree reacts to the fire simulation.
    const trunkMat = makeBarkMaterial({ vertexColors: true, burnable: !low, wrap: BARK_REPEATS, relief: 0.13, furrows: 1, rooted: true });
    const limbMat = makeBarkMaterial({ weathering: 1, burnable: !low, tint: new THREE.Color(0.8, 0.84, 0.86) });
    const rootMat = makeBarkMaterial({ weathering: 0, tint: new THREE.Color(0.8, 0.7, 0.65) });
    const foliageTextures = makeFoliageTextures('sequoia', 3);
    const foliageMaterial = makeFoliageMaterial(foliageTextures, { translucency: 0.85, detail: !low, burnable: !low });

    this.group = new THREE.Group();
    this.trunkGroup = new THREE.Group();
    this.crownGroup = new THREE.Group();
    this.juvenileGroup = new THREE.Group();
    this.rootsGroup = new THREE.Group();
    this.group.add(this.trunkGroup, this.crownGroup, this.juvenileGroup, this.rootsGroup);

    const trunkBuilder = low ? new TrunkBuilder({ radial: 48, rows: 60 }) : new TrunkBuilder();
    /** The visible trunk and limb meshes (animals are placed on their surfaces). */
    this.trunkMesh = trunkBuilder.buildMesh(trunkMat, { shadows: !low });
    this.trunkGroup.add(this.trunkMesh);

    // Build order matters: all parts share one seeded RNG stream.
    const crown = new CrownBuilder(rng, { low }).build({ limbMaterial: limbMat, foliageMaterial, foliageTextures });
    this.limbMesh = crown.userData.limbMesh;
    this.crownGroup.add(crown, buildDeadTop(rng));
    if (!low) {
      this.juvenileGroup.add(buildJuvenileCrown(rng, foliageMaterial, foliageTextures));
      this.rootsGroup.add(new RootSystem(rng).build(rootMat));
    }
    this.rootsGroup.visible = false;
    this.crownPoints = crown.userData.crownPoints ?? [];
    /** Limb paths in crown space (main tree only): see CrownBuilder. */
    this.limbs = crown.userData.limbs ?? [];

    this.occluder = TrunkBuilder.buildOccluder();
    this.trunkGroup.add(this.occluder);
    this.anchors = this.#makeAnchors();
  }

  // Anchors for hotspots, parented so they follow the age-based scaling.
  #makeAnchors() {
    const anchor = (parent, x, y, z) => {
      const o = new THREE.Object3D();
      o.position.set(x, y, z);
      parent.add(o);
      return o;
    };
    const onTrunk = (y, a) => [Math.cos(a) * trunkRadiusAt(y), y, Math.sin(a) * trunkRadiusAt(y)];
    return {
      scar: anchor(this.trunkGroup, 0, 5, trunkRadiusAt(5) * 0.95),
      bark: anchor(this.trunkGroup, ...onTrunk(14, Math.PI / 2 + 0.9)),
      trunk: anchor(this.trunkGroup, ...onTrunk(28, Math.PI / 2 - 1.15)),
      crown: anchor(this.crownGroup, 0, 66, 8),
      top: anchor(this.crownGroup, 0.6, 85, 0),
      roots: anchor(this.rootsGroup, 18, -1.2, 14),
    };
  }

  /** Scale trunk, crown and roots to a tree of the given age (years). */
  setAge(age) {
    const hf = heightAtAge(age) / TREE_HEIGHT;
    const wf = Math.max(widthFactorAtAge(age), 0.01);
    const cf = hf * 0.65 + wf * 0.35;
    this.trunkGroup.scale.set(wf, hf, wf);
    this.crownGroup.scale.set(cf, hf, cf);
    this.juvenileGroup.scale.set(hf * 0.9, hf, hf * 0.9);
    this.rootsGroup.scale.set(cf, 1, cf);
    const juvenile = age < JUVENILE_UNTIL;
    this.juvenileGroup.visible = juvenile;
    this.crownGroup.visible = !juvenile;
  }
}
