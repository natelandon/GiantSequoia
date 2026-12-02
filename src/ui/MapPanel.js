import { MAP_SIZE, MAP_LAYERS, FIRES, GROVES } from '../data/groveMap.js';
import { $, escapeHtml } from './dom.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const HOME = 'Giant Forest'; // where this model's tree (General Sherman) stands
const PAD = 30;

/** Named map extents, in map units: [x, y, width, height]. */
const EXTENTS = {
  range: [-PAD, -PAD, MAP_SIZE.width + 2 * PAD, MAP_SIZE.height + 2 * PAD],
  south: (() => {
    const south = GROVES.filter((g) => g.lat < 36.85);
    const xs = south.map((g) => g.x), ys = south.map((g) => g.y);
    const x0 = Math.min(...xs) - 60, y0 = Math.min(...ys) - 50;
    return [x0, y0, Math.max(...xs) - x0 + 60, Math.max(...ys) - y0 + 50];
  })(),
};

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const fmtElev = ([lo, hi]) => (lo == null ? '' : lo === hi ? `${lo.toLocaleString()} m` : `${lo.toLocaleString()}–${hi.toLocaleString()} m`);
const fireByName = new Map(FIRES.map((f) => [f.name, f]));

function el(tag, attrs = {}, parent) {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  parent?.appendChild(n);
  return n;
}

/**
 * Illustrated map of every giant sequoia grove along the Sierra Nevada, with
 * the 2020–21 lightning-started fire perimeters. Registered as the "map" mode.
 * Groves are focusable buttons in the SVG, and a searchable list offers the
 * same choices for keyboard and screen-reader users.
 */
export class MapPanel {
  name = 'map';
  resetsWorld = false;

  #selected = null;
  #view = [...EXTENTS.range];
  #anim = 0;

  constructor({ modes }) {
    this.modes = modes;
    this.panel = $('map');
    this.svg = $('map-svg');
    this.#draw();

    $('open-map').addEventListener('click', () => modes.open('map'));
    $('map-close').addEventListener('click', () => modes.close({ fly: false }));
    $('map-range').addEventListener('click', () => this.#zoomTo(EXTENTS.range));
    $('map-south').addEventListener('click', () => this.#zoomTo(EXTENTS.south));
    $('map-fires').addEventListener('change', (e) => this.svg.classList.toggle('no-fires', !e.target.checked));
    const list = $('map-list');
    list.innerHTML =
      '<option value="">Choose a grove…</option>' +
      [...GROVES].sort((a, b) => a.name.localeCompare(b.name)).map((g) => `<option value="${slug(g.name)}">${escapeHtml(g.name)}</option>`).join('');
    list.addEventListener('change', () => list.value && this.select(list.value, { zoom: true }));
    $('map-stats').textContent =
      `${GROVES.length} groves mapped · ${GROVES.filter((g) => g.fires.length).length} have their reference point inside a 2020–21 fire perimeter`;
  }

  enter({ grove } = {}) {
    document.body.classList.add('map-mode');
    this.panel.hidden = false;
    this.select(grove && GROVES.some((g) => slug(g.name) === grove) ? grove : slug(HOME), { zoom: !!grove });
    if (!grove) this.#zoomTo(EXTENTS.south, false);
    this.panel.querySelector('.map-wrap').focus?.();
  }

  exit() {
    this.panel.hidden = true;
    document.body.classList.remove('map-mode');
  }

  describe() {
    const g = this.#selected;
    return g ? `Map of giant sequoia groves in the Sierra Nevada. Selected: ${g.name}.` : 'Map of giant sequoia groves in the Sierra Nevada.';
  }

  /** Select a grove by slug: highlight it and show its details. */
  select(id, { zoom = false } = {}) {
    const g = GROVES.find((x) => slug(x.name) === id);
    if (!g) return;
    this.#selected = g;
    for (const n of this.svg.querySelectorAll('.grove')) n.classList.toggle('on', n.dataset.id === id);
    $('map-list').value = id;
    const home = g.name === HOME;
    const fireLines = g.fires.map((name) => {
      const f = fireByName.get(name);
      return `<li><b>${f.name}</b> (${f.year}${f.lightning ? ', started by lightning' : ''}, ${f.acres.toLocaleString()} acres)</li>`;
    });
    $('map-card').innerHTML = `
      <p class="eyebrow">${home ? 'You are here' : 'Grove'}</p>
      <h3>${escapeHtml(g.name)}</h3>
      <p class="where">${escapeHtml(g.where)}${g.elev[0] ? ` · ${fmtElev(g.elev)}` : ''}</p>
      ${home ? '<p><b>This model\'s tree, the General Sherman, grows in this grove.</b></p><div class="fire-note"><p>The 2021 <b>KNP Complex Fire</b> burned into Giant Forest. Years of prescribed burns kept it mostly low to moderate here, and firefighters wrapped the General Sherman Tree\'s base in fire-resistant material. It survived. (The grove\'s map point sits just outside the mapped perimeter.)</p></div>' : ''}
      ${g.note ? `<p>${escapeHtml(g.note)}</p>` : ''}
      ${g.fires.length
        ? `<div class="fire-note"><p>This grove's reference point lies inside the perimeter of:</p><ul>${fireLines.join('')}</ul>
           <p class="small">Fire inside a perimeter burns unevenly: some parts of a grove can be untouched while others burn severely.</p></div>`
        : home ? '' : '<p class="small">Its map point is not inside the 2020–21 fire perimeters shown here.</p>'}`;
    if (zoom) {
      const w = Math.min(EXTENTS.south[2], 360), h = w * (EXTENTS.south[3] / EXTENTS.south[2]);
      this.#zoomTo([g.x - w / 2, g.y - h / 2, w, h]);
    }
  }

  #draw() {
    const svg = this.svg;
    svg.setAttribute('viewBox', this.#view.join(' '));
    el('rect', { class: 'sea', x: -2000, y: -2000, width: 6000, height: 6000 }, svg);
    el('path', { class: 'land', d: MAP_LAYERS.california }, svg);
    el('path', { class: 'valley', d: MAP_LAYERS.valley }, svg);
    el('path', { class: 'range', d: MAP_LAYERS.sierra }, svg);
    const parks = el('g', { class: 'parks' }, svg);
    for (const p of MAP_LAYERS.parks) el('path', { d: p.d, 'data-name': p.name }, parks);
    el('path', { class: 'lake', d: MAP_LAYERS.tahoe }, svg);

    const fires = el('g', { class: 'fires' }, svg);
    for (const f of FIRES) {
      const p = el('path', { d: f.d, class: `fire fire-${f.id}` }, fires);
      el('title', {}, p).textContent = `${f.name}, ${f.year} (${f.acres.toLocaleString()} acres)`;
    }

    const labels = el('g', { class: 'labels', 'aria-hidden': 'true' }, svg);
    for (const p of MAP_LAYERS.places) {
      el('circle', { cx: p.x, cy: p.y, r: 2.2, class: 'town' }, labels);
      el('text', { x: p.x + 5, y: p.y + 3, class: 'town-label' }, labels).textContent = p.name;
    }
    const tag = (x, y, text, cls) => (el('text', { x, y, class: cls }, labels).textContent = text);
    tag(MAP_SIZE.width * 0.42, MAP_SIZE.height * 0.22, 'SIERRA NEVADA', 'range-label');
    tag(MAP_SIZE.width * 0.04, MAP_SIZE.height * 0.62, 'Central Valley', 'region-label');
    for (const f of FIRES.filter((f) => f.acres > 10000)) {
      const b = this.#pathBox(f.d);
      // Label beside the burned area (east of it), clear of the grove dots inside.
      tag(b.x + b.w + 4, b.y + b.h * 0.45, `${f.name.replace(' Fire', '')} ${f.year}`, 'fire-label');
    }

    const dots = el('g', { class: 'groves', role: 'group', 'aria-label': 'Giant sequoia groves' }, svg);
    for (const g of GROVES) {
      const id = slug(g.name);
      const home = g.name === HOME;
      const a = el('g', {
        class: `grove${g.fires.length ? ' burned' : ''}${home ? ' home' : ''}`,
        'data-id': id,
        tabindex: 0,
        role: 'button',
        'aria-label': `${g.name}${g.fires.length ? `, inside the ${g.fires.join(' and ')} perimeter` : ''}${home ? ', the General Sherman Tree\'s grove' : ''}`,
      }, dots);
      if (home) el('path', { d: star(g.x, g.y, 9, 4), class: 'home-star' }, a);
      else el('circle', { cx: g.x, cy: g.y, r: 4.2 }, a);
      el('title', {}, a).textContent = g.name;
      a.addEventListener('click', () => this.select(id));
      a.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          this.select(id);
        }
      });
    }
  }

  #pathBox(d) {
    const nums = d.match(/-?\d+(\.\d+)?/g).map(Number);
    const xs = nums.filter((_, i) => i % 2 === 0), ys = nums.filter((_, i) => i % 2 === 1);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
  }

  /** Smoothly animate the SVG viewBox to an extent (instant for reduced motion). */
  #zoomTo(target, animate = true) {
    cancelAnimationFrame(this.#anim);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const from = [...this.#view];
    const start = performance.now();
    const dur = animate && !reduce ? 600 : 0;
    const step = (now) => {
      const t = dur ? Math.min(1, (now - start) / dur) : 1;
      const k = t * t * (3 - 2 * t);
      this.#view = from.map((v, i) => v + (target[i] - v) * k);
      this.svg.setAttribute('viewBox', this.#view.join(' '));
      this.svg.style.setProperty('--zoom', (EXTENTS.range[2] / this.#view[2]).toFixed(3));
      if (t < 1) this.#anim = requestAnimationFrame(step);
    };
    step(start);
  }
}

function star(cx, cy, R, r) {
  const pts = [];
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rad = i % 2 ? r : R;
    pts.push(`${(cx + Math.cos(a) * rad).toFixed(1)},${(cy + Math.sin(a) * rad).toFixed(1)}`);
  }
  return `M${pts.join('L')}Z`;
}
