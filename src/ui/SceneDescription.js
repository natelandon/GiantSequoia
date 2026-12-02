/**
 * Text alternative for the 3D view. The canvas is exposed as an image whose
 * accessible name describes what it currently shows, and changes are
 * announced politely to screen readers.
 */
export class SceneDescription {
  static OVERVIEW =
    'A 3D model of a giant sequoia, based on the General Sherman Tree: 84 metres tall with a cinnamon-red, ' +
    'fire-scarred trunk, standing in a grove of firs on the western slope of the Sierra Nevada, with granite peaks behind. ' +
    'A person and a school bus at its base show the scale.';

  #lastAnnounced = '';

  constructor(canvas, liveRegion) {
    this.canvas = canvas;
    this.live = liveRegion;
    canvas.setAttribute('role', 'img');
    this.set(SceneDescription.OVERVIEW, { announce: false });
  }

  set(text, { announce = true } = {}) {
    this.canvas.setAttribute('aria-label', text);
    if (announce && text !== this.#lastAnnounced) {
      this.#lastAnnounced = text;
      this.live.textContent = text;
    }
  }
}
