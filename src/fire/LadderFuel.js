import { makeFirBillboards } from '../environment.js';

/**
 * Young firs and cedars crowding the giant: only present in the megafire
 * scenario (a century without fire). Their billboards char as the front
 * arrives; the flames climbing them belong to the mega FlameField.
 */
export class LadderFuel {
  /** @param {{x: number, z: number, h: number}[]} trees */
  constructor(trees) {
    this.mesh = makeFirBillboards(trees, { burnable: true });
  }

  apply({ mega }) {
    this.mesh.visible = mega;
  }
}
