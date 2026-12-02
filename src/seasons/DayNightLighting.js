import * as THREE from 'three';
import { smoothstep } from '../util.js';
import { foliageUniforms } from '../foliage.js';
import { DEG, sunDirection } from './solar.js';

const NIGHT_FOG = new THREE.Color(0.02, 0.03, 0.055);
const DUSK_FOG = new THREE.Color(0.62, 0.46, 0.4);
const LOW_SUN_COLOR = new THREE.Color(1, 0.55, 0.3);
const MOON_COLOR = new THREE.Color(0.6, 0.7, 1.0);
const MOON_DIR = new THREE.Vector3(0.35, 0.75, 0.55).normalize();
const MOON_INTENSITY = 0.35;
const LIGHT_DISTANCE = 160;

/** Atmosphere for seasons that don't override it (see SEASONS[name].atmosphere). */
const DEFAULT_ATMOSPHERE = { sunScale: 1, fogDensity: 0.00042, fogTint: null };

/**
 * Sky, sun/moon light, ambient light, fog, exposure and god rays for a
 * season and time of day. Everything is expressed relative to the values the
 * scene started with, so the default summer afternoon is unchanged.
 */
export class DayNightLighting {
  constructor({ scene, renderer, sky, sun, hemi, sunDir, raysScale }) {
    Object.assign(this, { scene, renderer, sky, sun, hemi, sunDir, raysScale });
    this.base = {
      fog: scene.fog.color.clone(),
      exposure: renderer.toneMappingExposure,
      envI: scene.environmentIntensity,
      hemiI: hemi.intensity,
      sunI: sun.intensity,
      sunColor: sun.color.clone(),
    };
    /** Direction of the one shadow-casting light (sun or moon). */
    this.lightDir = new THREE.Vector3();
    this.daylight = 1;
    this.elevation = 0;
    this._fogDay = new THREE.Color();
    this._fogTint = new THREE.Color();
  }

  /** @param {{ day: number, atmosphere?: object }} season  @param {number} hour */
  apply(season, hour) {
    const { scene, renderer, sun, hemi, base } = this;
    const atmosphere = { ...DEFAULT_ATMOSPHERE, ...season.atmosphere };
    const el = sunDirection(season.day, hour, this.sunDir);
    this.elevation = el;
    this.sky.material.uniforms.sunPosition.value.copy(this.sunDir);

    const daylight = smoothstep(-6 * DEG, 10 * DEG, el);
    const sunUp = smoothstep(-1 * DEG, 8 * DEG, el);
    const moonUp = 1 - smoothstep(-8 * DEG, -1 * DEG, el);
    const lowSun = 1 - smoothstep(2 * DEG, 25 * DEG, el);
    const dusk = Math.exp(-((el / DEG - 1) ** 2) / 40);
    this.daylight = daylight;

    // One shadow-casting light: the sun by day, the moon by night (they
    // cross over while both are at zero intensity, so there is no jump).
    if (el > -1 * DEG) {
      this.lightDir.copy(this.sunDir);
      sun.color.copy(base.sunColor).lerp(LOW_SUN_COLOR, lowSun);
      sun.intensity = base.sunI * sunUp * atmosphere.sunScale;
    } else {
      this.lightDir.copy(MOON_DIR);
      sun.color.copy(MOON_COLOR);
      sun.intensity = MOON_INTENSITY * moonUp;
    }
    sun.position.copy(this.lightDir).multiplyScalar(LIGHT_DISTANCE).add(sun.target.position);

    hemi.intensity = base.hemiI * (0.12 + 0.88 * daylight);
    scene.environmentIntensity = base.envI * (0.08 + 0.92 * daylight);
    // scene.fog is FogExp2 (environment.js): haze is set by density, not near/far.
    const fogDay = this._fogDay.copy(base.fog);
    if (atmosphere.fogTint) fogDay.lerp(this._fogTint.setRGB(...atmosphere.fogTint), 0.5);
    scene.fog.color.copy(NIGHT_FOG).lerp(fogDay, daylight).lerp(DUSK_FOG, dusk * 0.45);
    scene.fog.density = atmosphere.fogDensity;
    renderer.toneMappingExposure = base.exposure * (1 + (1 - daylight) * 0.6);
    this.raysScale.value = sunUp;
    foliageUniforms.uSunColor.value.copy(sun.color).multiplyScalar(sunUp);
  }
}
