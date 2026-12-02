import * as THREE from 'three';
import { mulberry32, clamp, range } from '../util.js';
import { fireUniforms as U } from '../fireUniforms.js';
import { FireLayout } from './FireLayout.js';
import { LadderFuel } from './LadderFuel.js';
import { FlameField } from './FlameField.js';
import { SmokeField } from './SmokeField.js';
import { SeedRain, EmberRise } from './ParticleRain.js';
import { SeedlingPatch } from './SeedlingPatch.js';
import { FireAtmosphere } from './FireAtmosphere.js';
import { FireLight } from './FireLight.js';
import { LightningStrike, STRIKE, flashAt } from './LightningStrike.js';
import { StormClouds } from './StormClouds.js';

/**
 * Fire ecology simulation: "natural ground fire" vs "modern megafire".
 *
 * Everything visible is a pure function of the scenario and its progress t
 * (0..1), so the timeline can be scrubbed, paused, and flipped between
 * scenarios at the same moment. This coordinator owns (scenario, t, active),
 * derives one state object from them, writes the shared `fireUniforms` that
 * ground, bark and foliage read, and hands the state to each part's
 * `apply(state)`.
 *
 * Cost: two instanced draw calls for flames, two for smoke, two point
 * clouds, two instanced seedling meshes and one billboard mesh, all hidden
 * unless the fire view is open.
 */
export class FireSimulation {
  #scenario = 'ground';
  #t = 0;
  #active = false;
  #time = { value: 0 }; // shared clock for every fire shader

  constructor({ scene, renderer, camera, tree, sun, hemi, sky }) {
    Object.assign(this, { renderer, camera });
    const rng = mulberry32(404);
    const time = this.#time;
    // Order matters: every part draws from the same seeded stream.
    const layout = new FireLayout(rng, tree);
    this.seeds = new SeedRain(layout.seedStarts, rng, time);
    this.embers = new EmberRise(layout.seedStarts.slice(0, 900), rng, time);
    this.parts = [
      new LadderFuel(layout.ladder),
      new FlameField({ scenario: 'ground', items: layout.flames.ground, intensity: 1.0, time }),
      new FlameField({ scenario: 'mega', items: layout.flames.mega, intensity: 1.25, time }),
      new SmokeField({ scenario: 'ground', items: layout.smoke.ground, color: 0x8c8781, amount: 0.32, time }),
      new SmokeField({ scenario: 'mega', items: layout.smoke.mega, color: 0x332c27, amount: 0.85, time }),
      this.seeds,
      this.embers,
      new SeedlingPatch({ scenario: 'ground', count: 1400, rng }),
      new SeedlingPatch({ scenario: 'mega', count: 30, rng }),
      new StormClouds(time),
      new LightningStrike(), // built last: it has its own random stream
    ];

    this.root = new THREE.Group();
    this.root.visible = false;
    this.root.add(...this.parts.map((p) => p.mesh));
    scene.add(this.root);

    this.light = new FireLight(scene);
    this.atmosphere = new FireAtmosphere({ scene, renderer, sun, hemi, sky });
  }

  get t() { return this.#t; }
  get scenario() { return this.#scenario; }

  setActive(on) {
    this.#active = on;
    this.root.visible = on;
    this.#apply();
  }

  setScenario(name) {
    this.#scenario = name;
    this.#apply();
  }

  setT(value) {
    this.#t = clamp(value, 0, 1);
    this.#apply();
  }

  update(elapsed) {
    this.#time.value = elapsed;
    if (!this.#active) return;
    // Seed/ember point sizes in pixels depend on the viewport.
    const scale = (this.renderer.domElement.height / 2) / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.seeds.setPixelScale(scale);
    this.embers.setPixelScale(scale);
    this.light.update(elapsed);
  }

  /** Scenario + progress -> everything the parts and shared uniforms need. */
  #state() {
    const t = this.#t, scenario = this.#scenario, mega = scenario === 'mega';
    return {
      active: this.#active,
      scenario,
      mega,
      t,
      // The front starts spreading from the lightning strike's ignition point.
      front: range(t, STRIKE.end, 0.68) * 200 + range(t, 0.68, 1) * 60 - (t < STRIKE.end ? 10 : 0),
      // A dry thunderstorm builds, strikes, then drifts off as the fire takes hold.
      storm: range(t, 0, 0.07) * (1 - range(t, 0.13, 0.3)),
      flash: flashAt(t),
      crownBurn: mega ? range(t, 0.36, 0.62) : 0,
      smoke: mega
        ? range(t, 0.12, 0.32) * (1 - 0.65 * range(t, 0.65, 1))
        : 0.35 * range(t, 0.12, 0.3) * (1 - range(t, 0.6, 0.8)),
    };
  }

  #apply() {
    const state = this.#state();
    this.light.apply(state);
    this.atmosphere.apply(state);
    if (!state.active) {
      // Fire view closed: return every shared uniform to normal.
      U.uFireOn.value = 0;
      U.uFront.value = -1000;
      U.uFuel.value = U.uScorch.value = U.uScorchH.value = U.uCrownBurn.value = U.uAshAge.value = 0;
      return;
    }
    const { mega, t } = state;
    U.uFireOn.value = 1;
    U.uFront.value = state.front;
    U.uBand.value = mega ? 22 : 7;
    U.uFuel.value = mega ? 1 : 0;
    U.uAshAge.value = range(t, 0.7, 1);
    U.uScorch.value = mega ? 1 : 0.92;
    U.uScorchH.value = mega ? 72 * range(t, 0.33, 0.58) : 3.5 * range(t, 0.32, 0.4);
    U.uCrownBurn.value = state.crownBurn;
    for (const part of this.parts) part.apply(state);
  }
}
