import * as THREE from 'three';
import { easeInOutCubic } from '../util.js';

/** Named camera views used by the toolbar buttons and share links. */
export const VIEWS = {
  overview: { pos: [88, 30, 128], target: [0, 40, 0] },
  lookup: { pos: [3.2, 1.6, 12.5], target: [0, 55, 0] },
  crown: { pos: [38, 72, 42], target: [0, 66, 0] },
};

export const prefersReducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches || location.search.includes('instant');

/**
 * Owns all scripted camera movement: smooth flights between views, following
 * a moving subject, and keeping the camera above the ground. Any user drag
 * cancels scripted movement.
 */
export class CameraDirector {
  #flight = null;
  #follow = null;

  constructor(camera, controls) {
    this.camera = camera;
    this.controls = controls;
    /** Lowest the camera may go (raised above ground; lowered for the root view). */
    this.minY = 0.4;
    controls.addEventListener('start', () => this.stop());
  }

  /** Fly to a camera position and look-at target ([x, y, z] arrays). */
  flyTo(pos, target, duration = 1.6) {
    this.#follow = null;
    this.#startFlight(new THREE.Vector3(...pos), new THREE.Vector3(...target), duration);
  }

  flyToView(name) {
    const v = VIEWS[name];
    if (v) this.flyTo(v.pos, v.target);
  }

  /**
   * Follow a subject. `getFrame()` returns { target, offset } each frame.
   * Reduced-motion users get a single fixed shot instead.
   */
  follow(getFrame, { still = false, duration = 2 } = {}) {
    const f = getFrame();
    if (!f) return;
    this.#startFlight(f.target.clone().add(f.offset), f.target.clone(), duration);
    this.#follow = still || prefersReducedMotion() ? null : { getFrame, offset: f.offset.clone(), smooth: null };
  }

  stop() {
    this.#flight = null;
    this.#follow = null;
  }

  update(dt) {
    const { camera, controls } = this;
    if (this.#follow) this.#updateFollow(dt);
    if (this.#flight) {
      const fl = this.#flight;
      fl.t = Math.min(1, fl.t + dt / fl.duration);
      const k = easeInOutCubic(fl.t);
      camera.position.lerpVectors(fl.fromPos, fl.toPos, k);
      controls.target.lerpVectors(fl.fromTarget, fl.toTarget, k);
      if (fl.t >= 1) this.#flight = null;
    }
    controls.update();
    if (camera.position.y < this.minY) camera.position.y = this.minY;
    camera.updateMatrixWorld();
  }

  #startFlight(toPos, toTarget, duration) {
    this.#flight = {
      fromPos: this.camera.position.clone(),
      fromTarget: this.controls.target.clone(),
      toPos,
      toTarget,
      t: 0,
      duration: prefersReducedMotion() ? 0.01 : duration,
    };
  }

  #updateFollow(dt) {
    const fol = this.#follow;
    const f = fol.getFrame();
    if (!f) return;
    if (this.#flight) {
      // Retarget the flight in progress so it lands on the moving subject.
      this.#flight.toTarget.copy(f.target);
      this.#flight.toPos.copy(f.target).add(fol.offset);
      fol.smooth = null;
      return;
    }
    // Rigid follow of a smoothed target (nothing for the controls' damping to
    // fight); the viewing offset eases when the subject changes pose.
    fol.smooth ??= f.target.clone();
    fol.smooth.lerp(f.target, 1 - Math.exp(-dt * 10));
    fol.offset.lerp(f.offset, 1 - Math.exp(-dt * 1.5));
    this.controls.target.copy(fol.smooth);
    this.camera.position.copy(fol.smooth).add(fol.offset);
  }
}
