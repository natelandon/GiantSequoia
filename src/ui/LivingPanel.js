import { WILDLIFE } from '../facts.js';
import { SEASONS, formatHour } from '../seasons.js';
import { $, setPlayButton, selectTab, escapeHtml } from './dom.js';

const DAY_SECONDS = 60; // one full day per minute when playing

function animalCard(a) {
  const photo = a.photo
    ? `<figure class="animal-photo">
        <img src="${import.meta.env.BASE_URL}${a.photo.src}" alt="${escapeHtml(a.photo.alt)}" loading="lazy" width="640" height="427" />
        <figcaption>${a.photo.licenseUrl ? `<a href="${a.photo.licenseUrl}" target="_blank" rel="noopener">${a.photo.credit}</a>` : a.photo.credit}</figcaption>
      </figure>`
    : '';
  return `<li data-id="${a.id}">
    <div class="row"><span><span class="name">${a.name}</span> <span class="latin">${a.latin}</span></span>
      <button class="find" data-id="${a.id}" aria-label="Find the ${escapeHtml(a.name)} in the scene">Find →</button></div>
    ${photo}
    <p>${a.text}</p></li>`;
}

/** Seasons, day/night and the "Who lives here?" wildlife cards. */
export class LivingPanel {
  name = 'living';
  resetsWorld = true;

  #playing = false;
  #animal = null;

  constructor({ seasons, wildlife, director, modes }) {
    Object.assign(this, { seasons, wildlife, director, modes });
    this.panel = $('living');
    this.slider = $('living-time');
    this.playBtn = $('living-play');
    this.tabs = [...document.querySelectorAll('#living .seg4 button')];
    this.list = $('animals');
    this.list.innerHTML = WILDLIFE.map(animalCard).join('');

    this.list.addEventListener('click', (e) => {
      if (!e.target.closest('button.find')) return;
      this.find(e.target.closest('[data-id]').dataset.id);
    });
    $('open-living').addEventListener('click', () => modes.open('living'));
    $('living-close').addEventListener('click', () => modes.close());
    for (const b of this.tabs) {
      b.addEventListener('click', () => {
        seasons.setSeason(b.dataset.season);
        this.#render();
      });
    }
    this.slider.addEventListener('input', () => {
      this.#setPlaying(false);
      seasons.setHour(this.slider.valueAsNumber);
      this.#renderTime();
    });
    this.playBtn.addEventListener('click', () => this.#setPlaying(!this.#playing));
  }

  enter({ season, hour, animal } = {}) {
    document.body.classList.add('living-mode');
    this.panel.hidden = false;
    if (SEASONS[season]) this.seasons.setSeason(season);
    if (Number.isFinite(hour)) this.seasons.setHour(hour);
    this.#render();
    if (animal) this.find(animal);
    else this.director.flyToView('overview');
  }

  exit({ fly = true } = {}) {
    this.#setPlaying(false);
    this.#animal = null;
    this.director.stop();
    this.panel.hidden = true;
    document.body.classList.remove('living-mode');
    for (const li of this.list.children) li.classList.remove('on');
    this.seasons.reset(); // back to the standard summer afternoon
    if (fly) this.director.flyToView('overview');
  }

  /** Fly to an animal and keep it in frame (still subjects get a fixed shot). */
  find(id) {
    const first = this.wildlife.focus(id);
    if (!first) return;
    this.#animal = id;
    for (const li of this.list.children) li.classList.toggle('on', li.dataset.id === id);
    this.director.follow(() => this.wildlife.focus(id), { still: first.still });
  }

  update(dt) {
    if (!this.#playing) return;
    this.seasons.setHour(this.seasons.hour + (dt * 24) / DAY_SECONDS);
    this.#renderTime();
  }

  #setPlaying(on) {
    this.#playing = on;
    setPlayButton(this.playBtn, on, 'Play a day');
  }

  #render() {
    const s = SEASONS[this.seasons.season];
    selectTab(this.tabs, (b) => b.dataset.season === this.seasons.season);
    $('season-title').textContent = s.title;
    $('season-text').textContent = s.text;
    this.#renderTime();
  }

  #renderTime() {
    this.slider.value = this.seasons.hour;
    this.slider.setAttribute('aria-valuetext', formatHour(this.seasons.hour));
    $('living-clock').textContent = formatHour(this.seasons.hour);
    $('living-night').hidden = this.seasons.daylight > 0.2;
  }

  describe() {
    const s = SEASONS[this.seasons.season];
    const animal = WILDLIFE.find((a) => a.id === this.#animal);
    const time = `${s.label}, ${formatHour(this.seasons.hour)}${this.seasons.daylight < 0.2 ? ', night' : ''}.`;
    return animal ? `${time} Following the ${animal.name}.` : `${time} ${s.title}.`;
  }
}
