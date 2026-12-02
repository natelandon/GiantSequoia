import { FIRE_PHASES, FIRE_SCENARIOS, FIRE_COMPARE } from '../facts.js';
import { FIRE_VIEWS } from '../fire.js';
import { $, setPlayButton, selectTab } from './dom.js';

const DURATION = 48; // seconds for a full scenario at normal speed
const TICKS = ['Storm', 'Spread', 'At the tree', 'Seeds', 'After'];

const phaseOf = (t) => {
  for (let i = 0; i < FIRE_PHASES.length - 2; i++) if (t < FIRE_PHASES[i + 1]) return i;
  return FIRE_PHASES.length - 2;
};

/** "Two kinds of fire": scenario switcher, timeline and comparison table. */
export class FirePanel {
  name = 'fire';
  resetsWorld = true;

  #playing = false;
  #phase = -1;

  constructor({ fire, director, modes, toggles }) {
    Object.assign(this, { fire, director, modes, toggles });
    this.panel = $('fire');
    this.slider = $('fire-t');
    this.playBtn = $('fire-play');
    this.tabs = [...document.querySelectorAll('#fire .seg button')];

    $('fire-ticks').innerHTML = TICKS.map((label, i) => {
      const mid = ((FIRE_PHASES[i] + FIRE_PHASES[i + 1]) / 2) * 100;
      return `<span data-i="${i}" style="left:${mid}%">${label}</span>`;
    }).join('');
    $('fire-ticks').addEventListener('click', (e) => {
      const i = e.target.dataset?.i;
      if (i === undefined) return;
      this.#setPlaying(false);
      this.#setT(FIRE_PHASES[+i] + 0.001);
    });
    $('fire-compare').querySelector('tbody').innerHTML = FIRE_COMPARE.map(
      ([k, g, m]) => `<tr><td>${k}</td><td data-col="ground">${g}</td><td data-col="mega">${m}</td></tr>`,
    ).join('');

    $('open-fire').addEventListener('click', () => modes.open('fire', { scenario: 'ground' }));
    $('fire-close').addEventListener('click', () => modes.close());
    // Choosing a scenario tells its story from the start: storm, strike, spread.
    for (const b of this.tabs) b.addEventListener('click', () => this.#restart(b.dataset.scn));
    this.playBtn.addEventListener('click', () => {
      if (!this.#playing && fire.t >= 1) this.#setT(0);
      this.#setPlaying(!this.#playing);
    });
    this.slider.addEventListener('input', () => {
      this.#setPlaying(false);
      this.#setT(this.slider.valueAsNumber / 1000);
    });
  }

  enter({ scenario = 'ground', t = 0, play = true } = {}) {
    document.body.classList.add('fire-mode');
    this.toggles.suppressScaleRefs(true); // no visitors or bus in the fire's path
    this.panel.hidden = false;
    this.fire.setActive(true);
    this.#phase = -1;
    this.#setScenario(scenario);
    this.#setT(t, true);
    this.#setPlaying(play);
  }

  exit({ fly = true } = {}) {
    this.#setPlaying(false);
    this.fire.setActive(false);
    this.panel.hidden = true;
    document.body.classList.remove('fire-mode');
    this.toggles.suppressScaleRefs(false);
    if (fly) this.director.flyToView('overview');
  }

  update(dt) {
    if (!this.#playing) return;
    const next = this.fire.t + dt / DURATION;
    if (next >= 1) this.#setPlaying(false);
    this.#setT(Math.min(next, 1));
  }

  #setPlaying(on) {
    this.#playing = on;
    setPlayButton(this.playBtn, on);
  }

  #setT(t, forceFly = false) {
    this.fire.setT(t);
    this.slider.value = Math.round(this.fire.t * 1000);
    const p = phaseOf(this.fire.t);
    if (p !== this.#phase || forceFly) {
      this.#phase = p;
      this.#renderPhase();
      this.#flyToPhase();
    }
  }

  #restart(name) {
    this.#phase = -1;
    this.#setScenario(name);
    this.#setT(0, true);
    this.#setPlaying(true);
  }

  /** Switch scenario and highlight it (callers then set the timeline position). */
  #setScenario(name) {
    this.fire.setScenario(name);
    selectTab(this.tabs, (b) => b.dataset.scn === name);
    for (const c of document.querySelectorAll('#fire-compare [data-col]')) c.classList.toggle('sel', c.dataset.col === name);
  }

  #renderPhase() {
    const scn = FIRE_SCENARIOS[this.fire.scenario];
    const ph = scn.phases[this.#phase];
    $('fire-count').textContent = `${scn.label} · stage ${this.#phase + 1} of ${scn.phases.length}`;
    $('fire-title').textContent = ph.title;
    $('fire-text').textContent = ph.text;
    document.querySelectorAll('#fire-ticks span').forEach((el, i) => el.classList.toggle('on', i === this.#phase));
  }

  #flyToPhase() {
    const v = FIRE_VIEWS[this.fire.scenario][this.#phase];
    this.director.flyTo(v.pos, v.target, 2.2);
  }

  /** Short text for the scene description. */
  describe() {
    const scn = FIRE_SCENARIOS[this.fire.scenario];
    return `${scn.label}, stage ${this.#phase + 1}: ${scn.phases[this.#phase]?.title ?? ''}.`;
  }
}

