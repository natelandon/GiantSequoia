import { seasonUniforms as S } from './seasonUniforms.js';
import { sunDirection } from './seasons/solar.js';
import { DayNightLighting } from './seasons/DayNightLighting.js';
import { StarField } from './seasons/StarField.js';
import { Precipitation } from './seasons/Precipitation.js';
import { ShadowRefresher } from './seasons/ShadowRefresher.js';

export { sunDirection };

// ---------------------------------------------------------------------------
// Seasons and the day/night cycle.
//
// The sun follows the real solar path for Giant Forest's latitude (36.5° N)
// on a representative day of each season: high in summer, low in winter.
// Each season may override `atmosphere` (see DayNightLighting).
// ---------------------------------------------------------------------------
export const SEASONS = {
  spring: {
    label: 'Spring', day: 80, snow: 0.14, wet: 0.65,
    foliage: [1.04, 1.1, 0.9], ground: [0.92, 0.88, 0.72],
    particles: { kind: 'pollen', color: 0xe8d27a, count: 1400, fall: 0.12, size: 0.05 },
    title: 'Spring: snowmelt and new growth',
    text: 'As the snowpack melts, meltwater soaks the shallow roots, and new shoots appear at the branch tips. In late winter or spring, tiny pollen cones on the branch tips release clouds of yellow pollen.',
  },
  summer: {
    label: 'Summer', day: 172, snow: 0, wet: 0,
    foliage: [1, 1, 1], ground: [1, 1, 1],
    particles: null,
    title: 'Summer: living on stored snow',
    text: 'Sierra Nevada summers are nearly rainless. Sequoias live on water stored from winter snowpack, which is one reason they grow only where deep snow falls. Summer lightning storms can start fires, historically the low, gentle fires these groves need.',
  },
  autumn: {
    label: 'Autumn', day: 266, snow: 0, wet: 0.1,
    foliage: [1.02, 0.95, 0.84], ground: [1.06, 0.92, 0.8],
    particles: { kind: 'foliage', color: 0xa0622e, count: 900, fall: 0.7, size: 0.09 },
    title: 'Autumn: cones, caches and shedding',
    text: 'Douglas squirrels are at their busiest, cutting green cones and storing them in caches for winter. Sequoias are evergreen, but older twigs and leaves turn brown and drop off, adding to the carpet on the forest floor.',
  },
  winter: {
    label: 'Winter', day: 355, snow: 1, wet: 0.25,
    foliage: [0.86, 0.92, 0.98], ground: [1, 1, 1],
    // Overcast snow haze: weaker sun, thicker, bluer fog.
    atmosphere: { sunScale: 0.85, fogDensity: 0.0007, fogTint: [0.75, 0.8, 0.86] },
    particles: { kind: 'snow', color: 0xffffff, count: 6000, fall: 1.4, size: 0.06 },
    title: 'Winter: buried in snow',
    text: 'Sequoia groves sit high in the Sierra Nevada, where deep snow often covers the ground for months. That snowpack is the trees’ water supply for the whole year. Notice the thinner snow right around the trunk: a “tree well” under the giant’s canopy.',
  },
};

export const DEFAULT_SEASON = 'summer';
export const DEFAULT_HOUR = 16.25;

export function formatHour(h) {
  const hh = Math.floor(h) % 24, mm = Math.floor((h % 1) * 60);
  const ampm = hh < 12 ? 'am' : 'pm';
  return `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${ampm}`;
}

/**
 * Coordinates the season and time of day: shared season uniforms (snow,
 * wetness, tints), lighting, stars, precipitation and shadow refreshes.
 */
export class Seasons {
  #season = DEFAULT_SEASON;
  #hour = DEFAULT_HOUR;

  constructor({ scene, renderer, camera, controls, sky, sun, hemi, sunDir, raysScale, markShadowsDirty }) {
    Object.assign(this, { renderer, camera, controls, markShadowsDirty });
    this.precipitation = new Precipitation();
    this.stars = new StarField();
    scene.add(this.precipitation.object, this.stars.object);
    this.lighting = new DayNightLighting({ scene, renderer, sky, sun, hemi, sunDir, raysScale });
    this.shadows = new ShadowRefresher(markShadowsDirty);
    this.#applySeason();
    this.shadows.sync(this.lighting.lightDir);
  }

  get season() { return this.#season; }
  get hour() { return this.#hour; }
  get daylight() { return this.lighting.daylight; }

  setSeason(name) {
    if (!SEASONS[name]) return;
    this.#season = name;
    this.#applySeason();
  }

  setHour(h) {
    this.#hour = ((h % 24) + 24) % 24;
    this.#applyTime();
  }

  /** Back to the standard summer afternoon. */
  reset() {
    this.#season = DEFAULT_SEASON;
    this.#hour = DEFAULT_HOUR;
    this.#applySeason();
  }

  /** Per frame (elapsed simulation seconds). */
  update(elapsed) {
    this.precipitation.update(elapsed, this.controls.target, this.camera, this.renderer.domElement.height);
    this.shadows.update(elapsed, this.lighting.lightDir);
  }

  #applySeason() {
    const s = SEASONS[this.#season];
    S.uSnow.value = s.snow;
    S.uWet.value = s.wet;
    S.uFoliageTint.value.setRGB(...s.foliage);
    S.uGroundTint.value.setRGB(...s.ground);
    this.precipitation.configure(s.particles);
    this.#applyTime();
    this.markShadowsDirty();
  }

  #applyTime() {
    this.lighting.apply(SEASONS[this.#season], this.#hour);
    this.stars.setSunElevation(this.lighting.elevation);
    this.precipitation.setDaylight(this.lighting.daylight);
  }
}

/**
 * Factory kept for existing callers. Returns
 * { setSeason, setHour, update, reset, season, hour, daylight }.
 */
export function createSeasons(options) {
  const seasons = new Seasons(options);
  return {
    setSeason: (name) => seasons.setSeason(name),
    setHour: (h) => seasons.setHour(h),
    update: (elapsed) => seasons.update(elapsed),
    reset: () => seasons.reset(),
    get season() { return seasons.season; },
    get hour() { return seasons.hour; },
    get daylight() { return seasons.daylight; },
  };
}
