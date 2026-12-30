import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { range } from '../util.js';
import { makeFoliageTextures, makeFoliageMaterial } from '../foliage.js';

// Three crossed cards using the real sequoia foliage texture, so each
// seedling reads as a small feathery spire rather than a solid cone.
function makeSeedlingGeometry() {
  const cards = [0, 1, 2].map((k) => {
    const g = new THREE.PlaneGeometry(0.6, 0.9, 1, 2).translate(0, 0.45, 0).rotateY((k * Math.PI) / 3);
    const p = g.attributes.position, uv = g.attributes.uv;
    // In the picture the sprays fan out from v = 0.66 toward v = 0: root them in the ground.
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.2 + 0.6 * uv.getX(i), 0.66 * (1 - uv.getY(i)));
    const col = [], nrm = [];
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i);
      // Narrow toward the top: a young conifer's spire shape.
      p.setX(i, p.getX(i) * (1 - y * 0.75));
      p.setZ(i, p.getZ(i) * (1 - y * 0.75));
      const c = 0.6 + y * 0.55;
      col.push(c, c, c);
      const n = new THREE.Vector3(p.getX(i), 0.6, p.getZ(i)).normalize();
      nrm.push(n.x, n.y, n.z);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    return g;
  });
  return mergeGeometries(cards);
}

const UP = new THREE.Vector3(0, 1, 0);

/**
 * Seedlings sprouting in the ash around the tree, scaled up from nothing as
 * the post-fire years pass. One instanced mesh per scenario: a carpet after
 * a ground fire, a sparse handful after a megafire.
 */
export class SeedlingPatch {
  #grow = { value: 0 };

  constructor({ scenario, count, rng }) {
    this.scenario = scenario;
    const grow = this.#grow;
    const mat = makeFoliageMaterial(makeFoliageTextures('sequoia', 3), { translucency: 0.5, sway: 0.4, detail: false });
    const base = mat.onBeforeCompile;
    mat.onBeforeCompile = (shader, r) => {
      base(shader, r);
      shader.uniforms.uGrow = grow;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uGrow;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed *= max(uGrow, 0.001);');
    };
    mat.customProgramCacheKey = () => 'seedling';

    this.mesh = new THREE.InstancedMesh(makeSeedlingGeometry(), mat, count);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const a = rng() * Math.PI * 2;
      const r = 7.5 + Math.pow(rng(), 0.8) * 42;
      const s = 0.7 + rng() * 1.1;
      q.setFromAxisAngle(UP, rng() * 6.28);
      this.mesh.setMatrixAt(i, m.compose(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r), q, new THREE.Vector3(s, s * (0.8 + rng() * 0.5), s)));
      this.mesh.setColorAt(i, col.setRGB(1.1, 1.2 + rng() * 0.15, 1.0)); // fresh, bright new growth
    }
  }

  apply({ scenario, t }) {
    this.mesh.visible = scenario === this.scenario;
    this.#grow.value = range(t, 0.72, 0.97);
  }
}
