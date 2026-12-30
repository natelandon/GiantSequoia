import { $ } from './dom.js';

/**
 * Toolbar checkboxes: size references, the root view and cinematic lighting.
 * `onChange` runs after any visibility change (to refresh the static shadow map).
 */
export class SceneToggles {
  #suppressed;

  constructor({ scaleObjects, tree, ground, forestFloor, director, onChange }) {
    this.tree = tree;
    this.ground = ground;
    this.forestFloor = forestFloor;
    this.boxes = [['t-person', scaleObjects.person], ['t-bus', scaleObjects.bus], ['t-ruler', scaleObjects.ruler]];
    this.#suppressed = false;
    this.director = director;
    this.onChange = onChange;

    for (const [id] of this.boxes) $(id).addEventListener('change', () => this.#applyScaleRefs());
    this.#applyScaleRefs();

    this.rootsBox = $('t-roots');
    this.rootsBox.addEventListener('change', () => {
      this.setRoots(this.rootsBox.checked);
      if (this.rootsBox.checked) director.flyTo([62, 14, 70], [0, -2, 0]);
    });

    this.fxBox = $('t-fx');
    this.fxBox.checked = !location.search.includes('lowfx');
  }

  /**
   * Temporarily hide the person and bus (e.g. during the fire,
   * where flames sweeping toward them would be distressing), without changing
   * the visitor's checkbox choices. They come back as they were afterwards.
   */
  suppressScaleRefs(on) {
    this.#suppressed = on;
    for (const [id] of this.boxes.slice(0, 2)) $(id).disabled = on;
    this.#applyScaleRefs();
  }

  #applyScaleRefs() {
    for (const [id, obj] of this.boxes) {
      const isPersonOrBus = id !== 't-ruler';
      obj.visible = $(id).checked && !(this.#suppressed && isPersonOrBus);
    }
    this.onChange?.();
  }

  /** Whether cinematic post-processing (AO + god rays) is on. */
  get cinematic() {
    return this.fxBox.checked;
  }

  /** Show the root system with see-through ground, and let the camera go below it. */
  setRoots(on) {
    this.rootsBox.checked = on;
    this.tree.rootsGroup.visible = on;
    this.ground.material.opacity = on ? 0.28 : 1;
    this.ground.material.depthWrite = !on;
    if (this.ground.material.transparent !== on) {
      this.ground.material.transparent = on;
      this.ground.material.needsUpdate = true;
    }
    this.ground.userData.subsoil.visible = on;
    this.forestFloor.group.visible = !on; // rocks and logs would hide the roots
    this.director.minY = on ? -40 : 0.4;
    this.onChange?.();
  }
}
