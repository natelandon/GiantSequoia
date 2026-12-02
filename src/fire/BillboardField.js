import * as THREE from 'three';

/**
 * Base for an instanced field of camera-facing quads belonging to one
 * scenario. Each item supplies its position and ignition distance
 * (x, y, z, d) as `aPos`; `shapeOf(item)` packs four per-instance shape
 * values into `aShape`. The shader does all the billboarding and timing.
 */
export class BillboardField {
  /**
   * @param {object} o
   * @param {string} o.scenario   scenario this field is shown in
   * @param {object[]} o.items    {x, y, z, d, ...}
   * @param {(item: object) => number[]} o.shapeOf  four aShape values
   * @param {THREE.BufferGeometry} o.quad  unit quad to instance
   * @param {THREE.Material} o.material
   * @param {number} o.renderOrder
   */
  constructor({ scenario, items, shapeOf, quad, material, renderOrder }) {
    this.scenario = scenario;
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    geo.setAttribute('uv', quad.attributes.uv);
    const pos = new Float32Array(items.length * 4), shape = new Float32Array(items.length * 4);
    items.forEach((f, i) => {
      pos.set([f.x, f.y, f.z, f.d], i * 4);
      shape.set(shapeOf(f), i * 4);
    });
    geo.setAttribute('aPos', new THREE.InstancedBufferAttribute(pos, 4));
    geo.setAttribute('aShape', new THREE.InstancedBufferAttribute(shape, 4));
    geo.instanceCount = items.length;
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
  }

  /** Shown only in its own scenario. */
  apply(state) {
    this.mesh.visible = state.scenario === this.scenario;
  }
}
