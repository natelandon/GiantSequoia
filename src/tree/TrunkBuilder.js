import * as THREE from 'three';
import { noise3, lerp } from '../util.js';
import { TREE_HEIGHT, PROFILE, trunkCenter, trunkSurface } from './trunkShape.js';

/** Bark texture repeats around the trunk. */
export const BARK_REPEATS = 9;

/**
 * Builds the main trunk: a lathe-like grid wrapped around the wandering
 * trunk axis, displaced by `trunkSurface` (buttresses, burls, fire scar),
 * with vertex colours that blacken the scar. Also builds the cheap occluder.
 */
export class TrunkBuilder {
  /** @param {{ radial?: number, rows?: number }} resolution */
  constructor({ radial = 168, rows = 220 } = {}) {
    this.radial = radial;
    this.rows = rows;
  }

  /** The visible trunk mesh. */
  buildMesh(material, { shadows = true } = {}) {
    const trunk = new THREE.Mesh(this.buildGeometry(), material);
    trunk.castShadow = trunk.receiveShadow = shadows;
    return trunk;
  }

  buildGeometry() {
    const { radial, rows } = this;
    const pos = [], uv = [], col = [], idx = [];
    for (let j = 0; j <= rows; j++) {
      const y = TREE_HEIGHT * Math.pow(j / rows, 1.5);
      const c = trunkCenter(y);
      for (let i = 0; i <= radial; i++) {
        const th = (i / radial) * Math.PI * 2;
        const cx = Math.cos(th), sz = Math.sin(th);
        const { r, scar: s } = trunkSurface(th, y);
        pos.push(c.x + cx * r, y, c.z + sz * r);
        uv.push((i / radial) * BARK_REPEATS, y / 2.6);
        const tint = 0.9 + 0.1 * noise3(cx * 4, y * 0.3, sz * 4);
        const char = 0.015 + 0.03 * (0.5 + 0.5 * noise3(cx * 9, y * 0.9, sz * 9));
        const k = lerp(tint, char, s);
        col.push(k, k, k);
      }
    }
    const row = radial + 1;
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < radial; i++) {
        const a = j * row + i, b = a + row;
        idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    this.#weldSeamNormals(g);
    return g;
  }

  // Weld normals across the UV seam so there's no visible lighting seam.
  #weldSeamNormals(g) {
    const { radial, rows } = this;
    const n = g.attributes.normal;
    const va = new THREE.Vector3(), vb = new THREE.Vector3();
    for (let j = 0; j <= rows; j++) {
      const a = j * (radial + 1), b = a + radial;
      va.fromBufferAttribute(n, a).add(vb.fromBufferAttribute(n, b)).normalize();
      n.setXYZ(a, va.x, va.y, va.z);
      n.setXYZ(b, va.x, va.y, va.z);
    }
  }

  /**
   * Invisible low-poly stand-in used for cheap raycasts (marker occlusion).
   * It lives on layer 1, which the camera and shadow passes never render.
   */
  static buildOccluder() {
    const occluder = new THREE.Mesh(
      new THREE.LatheGeometry(PROFILE.map(([y, r]) => new THREE.Vector2(r * 0.95, y)), 16),
      new THREE.MeshBasicMaterial(),
    );
    occluder.layers.set(1);
    return occluder;
  }
}
