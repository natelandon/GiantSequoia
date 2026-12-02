/**
 * Only one exploration mode (tour, fire, rings, seasons) is open at a time.
 * Each mode is an object with `enter(options)` and `exit({ fly })`, plus a
 * `name`. Opening a mode closes the current one first and resets the shared
 * world state (mature tree, roots hidden) through `onBeforeEnter`. Escape
 * closes whichever mode is open.
 *
 * A mode opened with `{ returnTo: true }` remembers the mode it replaced (via
 * that mode's optional `snapshot()`), and closing it reopens that mode where
 * the visitor left off, e.g. back to the same tour stop after the fire.
 */
export class ModeManager {
  #modes = new Map();
  #active = null;
  #listeners = new Set();
  /** { name, options } of the mode to resume when the active one closes. */
  #resume = null;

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

  open(name, options, { returnTo = false } = {}) {
    const mode = this.#modes.get(name);
    if (!mode) return;
    const prev = this.#active;
    if (prev !== mode) {
      this.#resume = returnTo && prev?.snapshot ? { name: prev.name, options: prev.snapshot() } : null;
    }
    if (prev && prev !== mode) prev.exit({ fly: false });
    if (this.#active !== mode) this.onBeforeEnter?.(mode);
    this.#active = mode;
    mode.enter(options);
    this.#emit();
  }

  /** Close the open mode. `fly: false` keeps the camera where it is. */
  close({ fly = true } = {}) {
    const mode = this.#active;
    if (!mode) return;
    const resume = this.#resume;
    this.#resume = null;
    this.#active = null;
    mode.exit({ fly: fly && !resume }); // the resumed mode positions the camera itself
    if (resume) this.open(resume.name, resume.options);
    else this.#emit();
  }

  /** Name of the mode that closing the active one will return to, if any. */
  get returnsTo() {
    return this.#resume?.name ?? null;
  }

  /** Called with the active mode name whenever it changes. */
  onChange(fn) {
    this.#listeners.add(fn);
  }

  #emit() {
    for (const fn of this.#listeners) fn(this.active);
  }
}
