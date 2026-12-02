import * as THREE from 'three';
import { lerp } from '../util.js';

const SMOKE_FOG = { ground: new THREE.Color(0.55, 0.5, 0.45), mega: new THREE.Color(0.36, 0.25, 0.17) };
const SMOKE_SUN = new THREE.Color(1, 0.5, 0.25);
const SMOKE_HEMI = new THREE.Color(0.9, 0.55, 0.35);
const SMOKE_FOG_DENSITY = 0.006; // thick smoke
const STORM_FOG = new THREE.Color(0.32, 0.35, 0.4); // slate-grey storm light
const STORM_SUN = new THREE.Color(0.55, 0.6, 0.7);

/**
 * Blends fog, sun, sky light, sky shader and exposure from the normal look
 * toward a smoky orange one. The normal look is remembered at construction
 * and written back exactly when the smoke amount is 0.
 */
export class FireAtmosphere {
  constructor({ scene, renderer, sun, hemi, sky }) {
    Object.assign(this, { scene, renderer, sun, hemi, sky });
    const sk = sky.material.uniforms;
    this.base = {
      fog: scene.fog.color.clone(), density: scene.fog.density,
      sunColor: sun.color.clone(), sunI: sun.intensity, hemiI: hemi.intensity, hemiColor: hemi.color.clone(),
      turbidity: sk.turbidity.value, rayleigh: sk.rayleigh.value,
      cloudCoverage: sk.cloudCoverage.value, cloudDensity: sk.cloudDensity.value,
      exposure: renderer.toneMappingExposure,
    };
  }

  /**
   * Storm first (grey light, heavy cloud), then smoke on top, then the
   * lightning flash lighting everything for an instant.
   * @param {{active: boolean, smoke: number, storm: number, flash: number, scenario: string}} state
   */
  apply({ active, smoke, storm, flash, scenario }) {
    const s = active ? smoke : 0;
    const st = active ? storm : 0;
    const fl = active ? flash : 0;
    const { scene, renderer, sun, hemi, sky, base } = this;
    const sk = sky.material.uniforms;
    scene.fog.color.copy(base.fog).lerp(STORM_FOG, st * 0.7).lerp(SMOKE_FOG[scenario] ?? base.fog, s);
    scene.fog.density = lerp(lerp(base.density, base.density * 2.2, st), SMOKE_FOG_DENSITY, s);
    sun.color.copy(base.sunColor).lerp(STORM_SUN, st).lerp(SMOKE_SUN, s);
    sun.intensity = lerp(lerp(base.sunI, base.sunI * 0.25, st), base.sunI * 0.4, s);
    hemi.intensity = lerp(lerp(base.hemiI, base.hemiI * 0.5, st), base.hemiI * 0.7, s) + fl * 0.45;
    hemi.color.copy(base.hemiColor).lerp(SMOKE_HEMI, s);
    sk.cloudCoverage.value = lerp(base.cloudCoverage, 0.9, st);
    sk.cloudDensity.value = lerp(base.cloudDensity, 0.85, st);
    sk.turbidity.value = lerp(lerp(base.turbidity, 9, st), 14, s);
    sk.rayleigh.value = lerp(lerp(base.rayleigh, 0.5, st), 0.4, s);
    // The storm darkens the whole scene; a flash briefly brightens it.
    renderer.toneMappingExposure = lerp(base.exposure, base.exposure * 1.2, s) * (1 - 0.35 * st) * (1 + fl * 0.35);
  }
}
