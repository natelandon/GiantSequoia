import { FireSimulation } from './fire/FireSimulation.js';

// Fire ecology view: "natural ground fire" vs "modern megafire". The
// simulation and its parts live in src/fire/; this module is the public entry.

/**
 * Builds the fire simulation (hidden until activated).
 * @returns {{ setActive(on: boolean): void, setScenario(name: 'ground'|'mega'): void,
 *   setT(t: number): void, readonly t: number, readonly scenario: string, update(elapsed: number): void }}
 */
export function createFire({ scene, renderer, camera, tree, sun, hemi, sky }) {
  const sim = new FireSimulation({ scene, renderer, camera, tree, sun, hemi, sky });
  return {
    setActive: (on) => sim.setActive(on),
    setScenario: (name) => sim.setScenario(name),
    setT: (value) => sim.setT(value),
    get t() { return sim.t; },
    get scenario() { return sim.scenario; },
    update: (elapsed) => sim.update(elapsed),
  };
}

// Camera framing for each phase, per scenario (phases match FIRE_PHASES).
export const FIRE_VIEWS = {
  ground: [
    { pos: [55, 48, 175], target: [-58, 70, 50] }, // storm: the snag and the sky above
    { pos: [38, 7, 62], target: [-28, 3, 26] },
    { pos: [13, 5, 28], target: [0, 6, 0] },
    { pos: [36, 20, 52], target: [0, 32, 0] },
    { pos: [24, 3.4, 16], target: [4, 0.6, 4] },
  ],
  mega: [
    { pos: [55, 48, 175], target: [-58, 70, 50] },
    { pos: [38, 9, 62], target: [-28, 5, 26] },
    { pos: [62, 38, 88], target: [0, 45, 0] },
    { pos: [48, 55, 70], target: [0, 58, 0] },
    { pos: [55, 22, 92], target: [0, 40, 0] },
  ],
};
