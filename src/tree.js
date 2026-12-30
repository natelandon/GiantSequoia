// Public entry point for the giant sequoia model. The implementation lives
// in src/tree/: trunk shape and growth curves (trunkShape.js), bark material,
// geometry helpers, and one builder per part (TrunkBuilder, CrownBuilder,
// RootSystem), assembled by the Sequoia class.
import { Sequoia } from './tree/Sequoia.js';

export {
  TREE_HEIGHT, REFERENCE_AGE, trunkRadiusAt, trunkCenter, trunkSurface, trunkSurfacePoint, heightAtAge, widthFactorAtAge,
} from './tree/trunkShape.js';
export { makeBarkMaterial } from './tree/barkMaterial.js';
export { makeConeGeometry } from './tree/geometry.js';
export { Sequoia };

/**
 * detail: 'high' for the main, explorable tree; 'low' for background grove
 * trees (simpler trunk/limbs, half the foliage, no shadows, roots or cones).
 */
export function createSequoia({ detail = 'high' } = {}) {
  const tree = new Sequoia({ detail });
  const { group, trunkGroup, crownGroup, juvenileGroup, rootsGroup, anchors, occluder, crownPoints, limbs, trunkMesh, limbMesh } = tree;
  return { group, trunkGroup, crownGroup, juvenileGroup, rootsGroup, anchors, setAge: (age) => tree.setAge(age), occluder, crownPoints, limbs, trunkMesh, limbMesh };
}
