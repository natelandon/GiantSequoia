import * as THREE from 'three';
import { clamp, lerp } from '../util.js';
import { SOURCE, DIST_TO_TREE } from './geometry.js';

const { smoothstep } = THREE.MathUtils;

/**
 * Warm flickering light from the flames. It follows the front toward the
 * tree, then climbs into the crown in a megafire. Always in the scene at
 * zero intensity, so turning the fire on doesn't force every material to
 * recompile.
 */
export class FireLight {
  #state = null;
  #flicker = new THREE.Vector2();

  constructor(scene) {
    this.light = new THREE.PointLight(0xff7a2e, 0, 160, 1.5);
    scene.add(this.light);
  }

  apply(state) {
    this.#state = state;
    if (!state.active) this.light.intensity = 0;
  }

  update(elapsed) {
    const s = this.#state;
    if (!s?.active) return;
    const { front, mega, crownBurn } = s;
    const nearTree = smoothstep(front - DIST_TO_TREE, -30, 0) * (1 - smoothstep(front - DIST_TO_TREE, 25, 60));
    const crown = mega ? Math.sin(Math.PI * crownBurn) : 0;
    const along = clamp(front, 0, DIST_TO_TREE + 6) / DIST_TO_TREE;
    const f = this.#flicker.set(Math.sin(elapsed * 13.1), Math.sin(elapsed * 7.3));
    this.light.position.set(SOURCE.x * (1 - along), lerp(2.5, 55, crown), SOURCE.y * (1 - along));
    this.light.intensity = (mega ? 6000 : 700) * Math.max(nearTree, crown) * (0.85 + 0.15 * f.x * f.y);
  }
}
