/**
 * Only one exploration mode (tour, fire, rings, seasons) is open at a time.
 * Each mode is an object with `enter(options)` and `exit({ fly })`, plus a
 * `name`. Opening a mode closes the current one first and resets the shared
 * world state (mature tree, roots hidden) through `onBeforeEnter`. Escape
 * closes whichever mode is open.
 */
export class ModeManager {
  #modes = new Map();
  #active = null;
  #listeners = new Set();

  constructor({ onBeforeEnter } = {}) {
    this.onBeforeEnter = onBeforeEnter;
    window.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.#active) this.close();
    });
  }

  register(mode) {
    this.#modes.set(mode.name, mode);
    return mode;
  }

  get active() {
    return this.#active?.name ?? null;
  }

  open(name, options) {
    const mode = this.#modes.get(name);
    if (!mode) return;
    if (this.#active && this.#active !== mode) this.#active.exit({ fly: false });
    if (this.#active !== mode) this.onBeforeEnter?.(mode);
    this.#active = mode;
    mode.enter(options);
    this.#emit();
  }

  /** Close the open mode. `fly: false` keeps the camera where it is. */
  close({ fly = true } = {}) {
    const mode = this.#active;
    if (!mode) return;
    this.#active = null;
    mode.exit({ fly });
    this.#emit();
  }

  /** Called with the active mode name whenever it changes. */
  onChange(fn) {
    this.#listeners.add(fn);
  }

  #emit() {
    for (const fn of this.#listeners) fn(this.active);
  }
}
