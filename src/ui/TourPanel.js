import * as THREE from 'three';
import { HOTSPOTS } from '../facts.js';
import { $ } from './dom.js';

const MATURE_FORM_AGE = 400; // below this the tree has its juvenile cone shape

/**
 * The guided tour: numbered 3D markers on the tree plus the info panel.
 * Registered as the "tour" mode.
 */
export class TourPanel {
  name = 'tour';
  resetsWorld = false; // the tour keeps the visitor's chosen age where it makes sense

  #current = -1;
  #frame = 0;
  #tmp = new THREE.Vector3();

  constructor({ tree, camera, director, age, toggles, modes }) {
    Object.assign(this, { tree, camera, director, age, toggles, modes });
    this.panel = $('info');
    this.raycaster = new THREE.Raycaster();
    this.raycaster.layers.set(1); // the low-poly proxy trunk lives on layer 1

    this.markers = HOTSPOTS.map((h, index) => ({ ...h, index })).filter((h) => h.anchor);
    const host = $('markers');
    for (const m of this.markers) {
      const el = document.createElement('button');
      el.className = 'marker';
      el.innerHTML = `${m.index + 1}<span class="tip">${m.title}</span>`;
      el.setAttribute('aria-label', `Tour stop ${m.index + 1}: ${m.title}`);
      el.addEventListener('click', () => modes.open('tour', { stop: m.index }));
      host.appendChild(el);
      m.el = el;
    }

    $('start-tour').addEventListener('click', () => modes.open('tour', { stop: 0 }));
    $('next').addEventListener('click', () => this.show(this.#current + 1));
    $('prev').addEventListener('click', () => this.show(this.#current - 1));
    $('info-close').addEventListener('click', () => modes.close({ fly: false }));
    window.addEventListener('keydown', (e) => {
      if (this.#current < 0 || e.target instanceof HTMLInputElement) return;
      if (e.key === 'ArrowRight') this.show(this.#current + 1);
      if (e.key === 'ArrowLeft') this.show(this.#current - 1);
    });
  }

  /** Link buttons that jump from a tour stop into another mode. */
  setLinks(links) {
    this.links = links; // [{ id, key, open(stop) }]
  }

  /** Where the visitor is, so the tour can be resumed after a detour. */
  snapshot() {
    return { stop: this.#current };
  }

  enter({ stop = 0 } = {}) {
    this.show(stop);
  }

  exit() {
    this.panel.hidden = true;
    this.#current = -1;
    for (const m of this.markers) m.el.classList.remove('active');
  }

  show(i) {
    this.#current = (i + HOTSPOTS.length) % HOTSPOTS.length;
    const h = HOTSPOTS[this.#current];
    $('info-count').textContent = `Stop ${this.#current + 1} of ${HOTSPOTS.length}`;
    $('info-title').textContent = h.title;
    $('info-sub').textContent = h.subtitle;
    $('info-body').innerHTML = h.body.map((p) => `<p>${p}</p>`).join('');
    $('info-stats').innerHTML = h.stats.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('');
    $('info-dyk').textContent = h.dyk;
    this.panel.hidden = false;
    this.panel.scrollTop = 0;
    for (const m of this.markers) m.el.classList.toggle('active', m.index === this.#current);
    for (const link of this.links ?? []) {
      const btn = $(link.id);
      btn.hidden = !h[link.key];
      btn.onclick = () => link.open(h[link.key]);
    }

    this.toggles.setRoots(!!h.showRoots);
    // Most stops describe the mature tree; the age and crown stops keep the visitor's choice.
    if (h.id !== 'age' && h.id !== 'crown' && this.age.age < MATURE_FORM_AGE) this.age.reset();
    this.#flyToStop(h);
  }

  #worldPos(h, out = new THREE.Vector3()) {
    return h.anchor === 'world' ? out.set(...h.world) : this.tree.anchors[h.anchor].getWorldPosition(out);
  }

  #flyToStop(h) {
    const v = h.view;
    if (v.pos) return this.director.flyTo(v.pos, v.target);
    const p = this.#worldPos(h);
    const out = new THREE.Vector3(p.x, 0, p.z).normalize();
    const pos = p.clone().addScaledVector(out, v.offsetOut).add(new THREE.Vector3(0, v.up, 0));
    this.director.flyTo(pos.toArray(), p.clone().add(new THREE.Vector3(0, v.targetUp, 0)).toArray());
  }

  describe() {
    const h = HOTSPOTS[this.#current];
    return h ? `Tour stop ${this.#current + 1} of ${HOTSPOTS.length}: ${h.title}. ${h.subtitle}.` : '';
  }

  /** Position markers over their 3D anchors; dim them when hidden behind the trunk. */
  updateMarkers() {
    const w = window.innerWidth, hgt = window.innerHeight;
    const checkOcclusion = this.#frame++ % 8 === 0;
    const p = this.#tmp;
    for (const m of this.markers) {
      this.#worldPos(m, p);
      const world = p.clone();
      p.project(this.camera);
      const visible = p.z < 1 && Math.abs(p.x) < 1.1 && Math.abs(p.y) < 1.1;
      m.el.style.display = visible ? '' : 'none';
      if (!visible) continue;
      m.el.style.transform = `translate(${(p.x * 0.5 + 0.5) * w}px, ${(-p.y * 0.5 + 0.5) * hgt}px)`;
      if (checkOcclusion) {
        const dir = world.sub(this.camera.position);
        const dist = dir.length();
        this.raycaster.set(this.camera.position, dir.normalize());
        this.raycaster.far = dist;
        const hit = this.raycaster.intersectObject(this.tree.occluder, false)[0];
        m.el.classList.toggle('occluded', !!hit && hit.distance < dist - 1.5);
      }
    }
  }
}
