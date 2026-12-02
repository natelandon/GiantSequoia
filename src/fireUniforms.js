import * as THREE from 'three';

// Shared shader uniforms for the fire simulation. The ground, bark and
// foliage materials read these, and fire.js writes them each frame, so the
// whole scene responds to a single fire state with no material swaps.
export const fireUniforms = {
  uFireOn: { value: 0 }, // 0 = no fire effects at all
  uSource: { value: new THREE.Vector2(-60, 55) }, // ignition point (world x, z)
  uFront: { value: -1000 }, // distance (m) the fire front has travelled from the source
  uBand: { value: 8 }, // depth (m) of the actively burning band behind the front
  uAshAge: { value: 0 }, // 0 = fresh black char, 1 = weathered grey ash
  uFuel: { value: 0 }, // thick pre-fire litter (megafire scenario)
  uScorchH: { value: 0 }, // height (m) up the trunk that bark is charred
  uScorch: { value: 0 }, // how dark the charring is
  uCrownBurn: { value: 0 }, // 0..1 crown scorch/consumption (megafire)
};
