import * as THREE from 'three';
import { HISTORY, formatYear } from '../facts.js';
import { RINGS, ringOfYear, describeGrowth, fireIn, LAST_RING_YEAR } from '../rings.js';
import { createRingStrip } from '../ringStrip.js';
import { RING_LAST_DATA_YEAR, FIRE_YEARS } from '../data/rings.js';
import { $ } from './dom.js';

const COOKIE_VIEW = { pos: [25.5, 10.5, 35], target: [18.5, -2.2, 20.5] };
const FIRE_RECORD = [1261, 1991];
const LAST_FIRE = FIRE_YEARS[FIRE_YEARS.length - 1][0];

/** Notable years for the "Jump to" menu, found from the data itself. */
function notableYears() {
  const withData = [];
  for (let i = 0; i < RINGS.n; i++) if (!Number.isNaN(RINGS.index[i])) withData.push(i);
  const byIndex = withData.sort((a, b) => RINGS.index[a] - RINGS.index[b]);
  const bigFire = FIRE_YEARS.reduce((best, f) => (f[1] > best[1] ? f : best));
  const list = [
    [RINGS.years[0], 'The tree sprouts (pith)'],
    [RINGS.years[byIndex[0]], 'Narrowest ring of all: extreme drought'],
    [RINGS.years[byIndex[byIndex.length - 1]], 'Widest ring of all: a very wet year'],
    [FIRE_YEARS[0][0], 'First fire in the Giant Forest record'],
    [bigFire[0], `Big fire year: ${bigFire[1]} of ${bigFire[2]} trees scarred`],
    [LAST_FIRE, 'Last recorded fire before suppression'],
    [1977, 'California drought of 1976–77'],
    [RING_LAST_DATA_YEAR, 'Last measured ring (data ends)'],
    [LAST_RING_YEAR, 'Newest ring, just under the bark'],
  ];
  for (const i of byIndex.slice(1, 4)) if (!list.some(([y]) => y === RINGS.years[i])) list.push([RINGS.years[i], 'Very narrow ring: severe drought']);
  return list.sort((a, b) => a[0] - b[0]);
}

function fireText(year) {
  const f = fireIn(year);
  if (f) return `Fire burned through the Giant Forest this year: scars formed on ${f.scarred} of ${f.recording} recording trees at Moro Rock.`;
  if (year < FIRE_RECORD[0]) return `The Giant Forest fire-scar record starts in ${FIRE_RECORD[0]}, so earlier fires aren't recorded here.`;
  if (year > FIRE_RECORD[1]) return `The Moro Rock fire-scar record ends in ${FIRE_RECORD[1]}.`;
  if (year > LAST_FIRE) return `No fire recorded. After the 1870s fires became rare here, and none are recorded after ${LAST_FIRE}: sheep grazing, then fire suppression, broke the fire cycle.`;
  return 'No fire recorded at Moro Rock this year.';
}

/** The tree-ring explorer: 3D cross-section plus the increment-core strip. */
export class RingsPanel {
  name = 'rings';
  resetsWorld = true;

  #selected = -1;

  constructor({ cookie, renderer, camera, director, modes, onShadowsChange }) {
    Object.assign(this, { cookie, renderer, camera, director, modes, onShadowsChange });
    this.panel = $('rings');
    this.notable = notableYears();
    this.strip = createRingStrip($('rings-strip'), {
      formatYear,
      events: HISTORY.filter(([y]) => y > RINGS.years[0] && y <= LAST_RING_YEAR),
      onSelect: (i) => this.#show(i),
    });

    $('rings-jump').innerHTML =
      '<option value="">Choose a year…</option>' + this.notable.map(([y, label]) => `<option value="${y}">${formatYear(y)}: ${label}</option>`).join('');
    $('rings-jump').addEventListener('change', (e) => {
      const i = ringOfYear(parseInt(e.target.value, 10));
      if (i < 0) return;
      this.strip.zoomToRing(i, 80);
      this.strip.select(i);
    });
    $('rings-zoom-in').addEventListener('click', () => this.strip.zoomIn());
    $('rings-zoom-out').addEventListener('click', () => this.strip.zoomOut());
    $('rings-fit').addEventListener('click', () => this.strip.fit());
    $('rings-close').addEventListener('click', () => modes.close());
    $('open-rings').addEventListener('click', () => modes.open('rings'));
    this.#bindCookiePicking();
  }

  enter({ year } = {}) {
    document.body.classList.add('rings-mode');
    this.panel.hidden = false;
    this.cookie.mesh.visible = true;
    this.onShadowsChange?.();
    this.director.flyTo(COOKIE_VIEW.pos, COOKIE_VIEW.target, 2);
    const narrowest = this.notable.find(([, l]) => l.startsWith('Narrowest'))[0];
    const start = ringOfYear(Number.isFinite(year) && ringOfYear(year) >= 0 ? year : narrowest);
    this.strip.zoomToRing(start, 120); // deferred by the strip until it has a size
    this.strip.select(start);
  }

  exit({ fly = true } = {}) {
    this.panel.hidden = true;
    document.body.classList.remove('rings-mode');
    this.cookie.mesh.visible = false;
    this.cookie.setHovered(-1);
    this.onShadowsChange?.();
    if (fly) this.director.flyToView('overview');
  }

  #show(i) {
    this.#selected = i;
    const y = RINGS.years[i];
    const idx = RINGS.index[i];
    const g = describeGrowth(idx);
    $('ring-year').textContent = formatYear(y);
    $('ring-age').textContent = `· the tree was ${(i + 1).toLocaleString()} year${i ? 's' : ''} old`;
    const chip = $('ring-chip');
    chip.textContent = g.label;
    chip.dataset.tone = g.tone;
    $('ring-growth').textContent = Number.isNaN(idx)
      ? g.text
      : `${g.text} Growth index ${idx < 0.05 ? 'close to 0' : idx.toFixed(2)} (1.00 = average), from ${RINGS.samples[i]} trees measured.`;
    const fireEl = $('ring-fire');
    fireEl.classList.toggle('on', !!fireIn(y));
    fireEl.textContent = fireText(y);
    let near = null;
    for (const e of HISTORY) if (Math.abs(e[0] - y) <= 25 && (!near || Math.abs(e[0] - y) < Math.abs(near[0] - y))) near = e;
    $('ring-event').textContent = near ? `${near[0] === y ? '' : 'Around this time · '}${formatYear(near[0])}: ${near[1]}` : '';
    this.cookie.setSelected(i);
  }

  /** Click or hover rings directly on the 3D cross-section. */
  #bindCookiePicking() {
    const el = this.renderer.domElement;
    const pointer = new THREE.Vector2();
    const ray = new THREE.Raycaster();
    let downAt = null;
    const ringUnder = (e) => {
      const r = el.getBoundingClientRect();
      pointer.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(pointer, this.camera);
      return this.cookie.ringFromHit(ray.intersectObject(this.cookie.mesh, false)[0]);
    };
    const isOpen = () => this.modes.active === this.name;
    el.addEventListener('pointerdown', (e) => (downAt = [e.clientX, e.clientY]));
    el.addEventListener('pointerup', (e) => {
      if (!isOpen() || !downAt || Math.hypot(e.clientX - downAt[0], e.clientY - downAt[1]) > 5) return;
      const i = ringUnder(e);
      if (i !== null && i >= 0) this.strip.select(i);
    });
    el.addEventListener('pointermove', (e) => {
      if (!isOpen() || e.buttons) return;
      const i = ringUnder(e);
      this.cookie.setHovered(i ?? -1);
      el.style.cursor = i !== null && i >= 0 ? 'pointer' : '';
    });
  }

  describe() {
    if (this.#selected < 0) return 'A cross-section of the trunk showing its growth rings.';
    const y = RINGS.years[this.#selected];
    return `A cross-section of the trunk. Selected ring: ${formatYear(y)}, ${describeGrowth(RINGS.index[this.#selected]).label.toLowerCase()}.`;
  }
}
