import * as THREE from 'three';

const MIN_ANGLE = 0.004; // radians the light must move before a refresh
const MIN_INTERVAL = 0.25; // seconds between refreshes

/**
 * The shadow map is otherwise static (rendered on demand). Re-render it when
 * the light moves, at most 4x a second.
 */
export class ShadowRefresher {
  constructor(markShadowsDirty) {
    this.markShadowsDirty = markShadowsDirty;
    this.lastDir = new THREE.Vector3();
    this.lastTime = -1;
  }

  /** Record the current direction as already rendered. */
  sync(lightDir) {
    this.lastDir.copy(lightDir);
  }

  update(elapsed, lightDir) {
    if (this.lastDir.angleTo(lightDir) > MIN_ANGLE && elapsed - this.lastTime > MIN_INTERVAL) {
      this.lastDir.copy(lightDir);
      this.lastTime = elapsed;
      this.markShadowsDirty();
    }
  }
}
