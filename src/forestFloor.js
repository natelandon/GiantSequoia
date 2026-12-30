import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, noise3, smoothstep } from './util.js';
import { NOISE3, RELIEF_NORMAL } from './glsl.js';
import { fireUniforms } from './fireUniforms.js';
import { seasonUniforms, SNOW_ON_TOP_GLSL } from './seasonUniforms.js';
import { makeFoliageTextures, makeFoliageMaterial } from './foliage.js';
import { makeBarkMaterial } from './tree/barkMaterial.js';
import { taperedTube, makeConeGeometry } from './tree/geometry.js';

// ---------------------------------------------------------------------------
// What lies and grows on the grove floor: half-buried granite boulders, fallen
// logs, broken branches, shed sequoia sprigs and cones, tufts of grass, and the
// shrubs the U.S. Forest Service lists for giant sequoia groves (whitethorn
// ceanothus and greenleaf manzanita; FEIS, Sequoiadendron giganteum).
// Shapes and colours follow photos of Giant Forest. Everything answers to the
// same season and fire state as the ground. One draw call per kind of thing.
// ---------------------------------------------------------------------------

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = V(0, 1, 0);

/**
 * Makes a material answer to the fire and the snow.
 *  - burns: 'away' (shrinks to nothing as the fire passes) or 'black' (chars)
 *  - buried: how much of its height disappears under winter snow (0..1)
 *  - snowy: collects snow on top
 *  - far: small things shrink away before this distance from the camera (m)
 */
function onTheFloor(mat, { burns = 'away', buried = 0, snowy = false, far = 0 } = {}) {
  const base = mat.onBeforeCompile, baseKey = mat.customProgramCacheKey;
  mat.onBeforeCompile = (shader, renderer) => {
    base.call(mat, shader, renderer);
    const { uFront, uSource, uFireOn } = fireUniforms;
    Object.assign(shader.uniforms, { uFront, uSource, uFireOn, uSnow: seasonUniforms.uSnow });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uFront, uFireOn, uSnow;\nuniform vec2 uSource;\nvarying float vChar;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        {
          #ifdef USE_INSTANCING
            vec2 place = instanceMatrix[3].xz;
          #else
            vec2 place = position.xz;
          #endif
          float since = (uFront - distance(place, uSource)) * uFireOn * smoothstep(112.0, 96.0, length(place));
          vChar = smoothstep(0.0, 3.0, since);
          ${burns === 'away' ? 'transformed *= 1.0 - smoothstep(2.0, 7.0, since);' : ''}
          ${far ? `transformed *= smoothstep(${far.toFixed(1)}, ${(far * 0.7).toFixed(1)}, distance(place, cameraPosition.xz));` : ''}
          ${buried > 0 ? `transformed *= 1.0 - ${buried.toFixed(2)} * smoothstep(0.25, 0.8, uSnow);` : ''}
        }`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vChar;${snowy ? '\nuniform float uSnow;' : ''}`)
      .replace('#include <emissivemap_fragment>', `diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.02, 0.018, 0.017) + diffuseColor.rgb * 0.08, vChar * ${burns === 'away' ? '1.0' : '0.96'});
        #include <emissivemap_fragment>
        ${snowy ? SNOW_ON_TOP_GLSL('0.92') : ''}`);
  };
  mat.customProgramCacheKey = () => `floor-${burns}-${buried}-${snowy}-${far}-${baseKey.call(mat)}`;
  return mat;
}

/** InstancedMesh from [{ x, y, z, s | sx, sy, sz, q, color }]. `far`: hidden beyond this distance. */
function scatter(geometry, material, items, { castShadow = false, far = 0 } = {}) {
  const mesh = new THREE.InstancedMesh(geometry, material, items.length);
  const m = new THREE.Matrix4(), white = new THREE.Color(1, 1, 1);
  items.forEach(({ x, y = 0, z, s = 1, sx = 1, sy = 1, sz = 1, q, color }, i) => {
    mesh.setMatrixAt(i, m.compose(V(x, y, z), q, V(s * sx, s * sy, s * sz)));
    mesh.setColorAt(i, color ?? white);
  });
  mesh.castShadow = castShadow;
  mesh.receiveShadow = true;
  mesh.userData.far = far;
  return mesh;
}

// How far away small things can still be seen (m).
const SEEN = { branches: 110, sprigs: 50, cones: 40, grass: 75 };
const GRASS_SECTORS = 8;

export class ForestFloor {
  /** @param {FloorLayout} layout */
  constructor(layout) {
    this.layout = layout;
    this.group = new THREE.Group();
    this.group.add(...this.#boulders(), ...this.#logs(), ...this.#branches(), this.#sprigs(), this.#cones(), ...this.#grass(), ...this.#shrubs());
  }

  /** Skips whatever is too far away to see. */
  update(camera) {
    for (const mesh of this.group.children) {
      if (!mesh.userData.far) continue;
      if (!mesh.boundingSphere) mesh.computeBoundingSphere();
      const { center, radius } = mesh.boundingSphere;
      mesh.visible = camera.position.distanceTo(center) - radius < mesh.userData.far;
    }
  }

  // ---------- Granite ----------

  /** A weathered granite boulder: rounded block with a few flat joint faces. */
  static #boulderGeometry(seed) {
    const rng = mulberry32(seed);
    let g = new THREE.IcosahedronGeometry(1, 7);
    g.deleteAttribute('uv');
    g.deleteAttribute('normal');
    g = mergeVertices(g, 1e-4);
    const joints = Array.from({ length: 7 }, () => ({ n: V(rng() - 0.5, (rng() - 0.35) * 0.9, rng() - 0.5).normalize(), d: 0.68 + rng() * 0.2 }));
    const p = g.attributes.position, v = V(0, 0, 0), o = seed * 3.1;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      let r = 1 + 0.16 * noise3(v.x * 1.3 + o, v.y * 1.3, v.z * 1.3) + 0.06 * noise3(v.x * 3.2, v.y * 3.2 + o, v.z * 3.2);
      // Soft minimum with each joint plane gives flat faces with worn edges.
      for (const { n, d } of joints) {
        const along = v.dot(n);
        if (along > 0.1) {
          const face = d / along, k = 0.12, h = Math.max(0, k - Math.abs(r - face)) / k;
          r = Math.min(r, face) - h * h * k * 0.25;
        }
      }
      r += 0.012 * noise3(v.x * 9, v.y * 9, v.z * 9 + o);
      v.multiplyScalar(r);
      p.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return g;
  }

  static #graniteMaterial() {
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 });
    mat.onBeforeCompile = (shader) => {
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vRock;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRock = (instanceMatrix * vec4(position, 1.0)).xyz;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vRock;\n${NOISE3}\n${RELIEF_NORMAL}`)
        .replace('#include <map_fragment>', `float rockH;
        {
          float px = length(fwidth(vRock));
          float grain = mix(noise3(vRock * 150.0) * 0.6 + noise3(vRock * 70.0) * 0.4, 0.5, smoothstep(0.004, 0.014, px));
          float flecks = smoothstep(0.68, 0.85, noise3(vRock * 130.0 + 5.0)) * smoothstep(0.008, 0.003, px);
          float cloud = noise3(vRock * 1.7), blotch = noise3(vRock * 6.0) * 0.6 + noise3(vRock * 17.0) * 0.4;
          vec3 rock = mix(vec3(0.14, 0.108, 0.07), vec3(0.285, 0.225, 0.148), cloud * 0.55 + grain * 0.45);
          rock = mix(rock, vec3(0.05), flecks * 0.55);
          // Lichen: dark crusts, and pale grey-green rosettes.
          rock = mix(rock, vec3(0.066, 0.054, 0.038), smoothstep(0.5, 0.74, blotch * 0.6 + cloud * 0.35 + grain * 0.1) * 0.6);
          rock = mix(rock, vec3(0.17, 0.18, 0.105), smoothstep(0.66, 0.74, noise3(vRock * 4.3 + 20.0) * 0.6 + noise3(vRock * 21.0) * 0.4) * 0.5);
          // Litter and soil bank up around the foot.
          rock = mix(vec3(0.10, 0.058, 0.035), rock, smoothstep(0.02, 0.2, vRock.y + (blotch - 0.5) * 0.18));
          diffuseColor.rgb *= rock;
          // Weathered surface: shallow pits and a sandpaper grain.
          rockH = (noise3(vRock * 7.0) * 0.045 + noise3(vRock * 19.0) * 0.016) * smoothstep(0.05, 0.01, px) + grain * 0.004;
        }`)
        .replace('#include <normal_fragment_maps>', 'normal = reliefNormal(-vViewPosition, normal, rockH);')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor *= 0.4; material.specularColorBlended *= 0.4; material.specularF90 *= 0.4;');
    };
    mat.customProgramCacheKey = () => 'granite';
    return onTheFloor(mat, { burns: 'black', snowy: true });
  }

  #boulders() {
    const material = ForestFloor.#graniteMaterial(), rng = mulberry32(61);
    return [0, 1, 2].map((v) => {
      const items = this.layout.boulders.filter((b) => b.v === v).map((b) => {
        const l = 0.8 + rng() * 0.4;
        return {
          x: b.x, z: b.z, y: b.s * b.sy * 0.32, s: b.s, sx: b.sx, sy: b.sy, // about a third sunk in the ground
          q: new THREE.Quaternion().setFromEuler(new THREE.Euler((rng() - 0.5) * 0.4, b.turn, (rng() - 0.5) * 0.4)),
          color: new THREE.Color(l * 1.02, l, l * 0.97),
        };
      });
      return scatter(ForestFloor.#boulderGeometry(11 + v), material, items, { castShadow: true });
    });
  }

  // ---------- Fallen wood ----------

  #logs() {
    const rng = mulberry32(33);
    const barky = [], bare = [], ends = [];
    for (const log of this.layout.logs) {
      const { a, b, r0, r1, giant, charred } = log;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      // Rests on the ground, sunk in a little, with a slight sag and sway.
      const lie = (r) => r * 0.72;
      const points = [0, 0.25, 0.5, 0.75, 1].map((t) => {
        const r = r0 + (r1 - r0) * Math.pow(t, 0.8), sway = Math.sin(t * Math.PI) * (rng() - 0.5) * len * 0.03;
        return V(a[0] + (b[0] - a[0]) * t - ((b[1] - a[1]) / len) * sway, lie(r), a[1] + (b[1] - a[1]) * t + ((b[0] - a[0]) / len) * sway);
      });
      const curve = new THREE.CatmullRomCurve3(points);
      const segs = Math.ceil(len * (giant ? 3 : 2)), radial = giant ? 40 : 14;
      const g = taperedTube(curve, r0, r1, segs, radial, len / 3);
      const p = g.attributes.position, v = V(0, 0, 0), col = [];
      for (let i = 0; i <= segs; i++) {
        const c = curve.getPointAt(i / segs), t = i / segs;
        for (let k = 0; k <= radial; k++) {
          const id = i * (radial + 1) + k, th = ((k % radial) / radial) * Math.PI * 2;
          v.fromBufferAttribute(p, id).sub(c);
          const lump = 1 + 0.1 * noise3(Math.cos(th) * 1.6 + a[0], Math.sin(th) * 1.6, t * len * 0.7) + 0.05 * noise3(Math.cos(th) * 5, Math.sin(th) * 5 + a[1], t * len * 2);
          v.multiplyScalar(lump).add(c);
          p.setXYZ(id, v.x, v.y, v.z);
          // Dark vertices are drawn as charcoal by the bark material.
          const burnt = charred ? smoothstep(charred + 0.12, charred - 0.12, t + 0.16 * noise3(Math.cos(th) * 1.5, Math.sin(th) * 1.5, t * len * 0.5)) : 0;
          const s = 1 - 0.95 * burnt;
          col.push(s, s, s);
        }
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.computeVertexNormals();
      weldRingSeam(g, segs, radial);
      (log.bare ? bare : barky).push(g);
      ends.push(ForestFloor.#brokenEnd(curve, 0, r0, rng, charred > 0), ForestFloor.#brokenEnd(curve, 1, r1, rng, false));
    }
    const bark = onTheFloor(makeBarkMaterial({ vertexColors: true, weathering: 0.3, tint: new THREE.Color(0.7, 0.76, 0.76), relief: 0.05, furrows: 0.7, snowyChar: true }), { burns: 'black' });
    const silver = ForestFloor.#bareWoodMaterial();
    const wood = onTheFloor(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }), { burns: 'black', snowy: true });
    return [[barky, bark], [bare, silver], [ends, wood]].map(([geometries, material]) => {
      const mesh = new THREE.Mesh(mergeGeometries(geometries), material);
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    });
  }

  /** Wood that has lost its bark and bleached in the sun: silver-tan, with long drying cracks. */
  static #bareWoodMaterial() {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    mat.defines.USE_UV = '';
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\n${NOISE3}\n${RELIEF_NORMAL}`)
        .replace('#include <map_fragment>', `float woodH;
          {
            // Position on a circle, so the grain joins up all the way round.
            float turn = vUv.x * 6.28318;
            vec2 ring = vec2(cos(turn), sin(turn));
            float along = vUv.y * 3.0; // metres
            float px = fwidth(along) + fwidth(ring.x) + fwidth(ring.y);
            float grain = mix(noise3(vec3(ring * 26.0, along * 1.1)) * 0.6 + noise3(vec3(ring * 60.0, along * 2.6)) * 0.4, 0.5, smoothstep(0.08, 0.3, px));
            float crack = smoothstep(0.58, 0.74, noise3(vec3(ring * 7.0 + 4.0, along * 0.45))) * smoothstep(0.3, 0.6, grain) * smoothstep(0.4, 0.1, px);
            float patches = noise3(vec3(ring * 1.3, along * 0.5) + 11.0);
            vec3 wood = mix(vec3(0.085, 0.052, 0.03), vec3(0.33, 0.225, 0.14), clamp((grain - 0.5) * 1.7 + 0.35 + patches * 0.4, 0.0, 1.0));
            wood = mix(wood, vec3(0.085, 0.045, 0.024), smoothstep(0.6, 0.72, patches + (grain - 0.5) * 0.3)); // last shreds of bark
            diffuseColor.rgb = wood * (1.0 - 0.75 * crack);
            woodH = (grain * 0.25 - crack) * 0.02;
          }`)
        .replace('#include <normal_fragment_maps>', 'normal = reliefNormal(-vViewPosition, normal, woodH);')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor *= 0.35; material.specularColorBlended *= 0.35; material.specularF90 *= 0.35;');
    };
    mat.customProgramCacheKey = () => 'bare-wood';
    return onTheFloor(mat, { burns: 'black', snowy: true });
  }

  /** Splintered end of a log: jagged wood around a hollowed, darker heart. */
  static #brokenEnd(curve, t, r, rng, charred) {
    const c = curve.getPointAt(t), out = curve.getTangentAt(t).multiplyScalar(t ? 1 : -1);
    const side = V(out.z, 0, -out.x).normalize(), up = V(0, 0, 0).crossVectors(out, side).normalize();
    const radial = 36, rings = 7, pos = [], col = [], idx = [];
    const tone = charred ? 0.12 : 1;
    for (let j = 0; j <= rings; j++) {
      const k = j / rings;
      for (let i = 0; i <= radial; i++) {
        const th = ((i % radial) / radial) * Math.PI * 2;
        const jag = j === rings ? -0.12 : (rng() - 0.35) * 0.35 * k * (i === radial ? 0 : 1);
        const p = c.clone().addScaledVector(side, Math.cos(th) * r * k * 0.97).addScaledVector(up, Math.sin(th) * r * k * 0.97).addScaledVector(out, r * (jag - 0.25 * (1 - k)));
        pos.push(p.x, p.y, p.z);
        const ring = (0.75 + 0.25 * Math.sin(k * 26) + (rng() - 0.5) * 0.2) * (0.35 + 0.65 * k) * tone;
        col.push(0.36 * ring, 0.2 * ring, 0.105 * ring);
      }
    }
    for (let j = 0; j < rings; j++) for (let i = 0; i < radial; i++) {
      const q = j * (radial + 1) + i;
      idx.push(q, q + radial + 1, q + 1, q + 1, q + radial + 1, q + radial + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  /** A dead branch about 1 m long, lying flat, with a few broken side twigs. */
  static #branchGeometry(seed) {
    const rng = mulberry32(seed), parts = [];
    const limb = (from, dir, len, r, level) => {
      const pts = [from.clone()], p = from.clone(), d = dir.clone();
      for (let i = 0; i < 4; i++) {
        d.x += (rng() - 0.5) * 0.35;
        d.z += (rng() - 0.5) * 0.35;
        d.y = (rng() - 0.45) * 0.12;
        p.addScaledVector(d.normalize(), len / 4);
        p.y = Math.max(r * 0.4, p.y);
        pts.push(p.clone());
      }
      const curve = new THREE.CatmullRomCurve3(pts);
      parts.push(taperedTube(curve, r, r * 0.35, level ? 3 : 7, level ? 3 : 5));
      if (level < 1) for (let i = 0; i < 4; i++) {
        const u = 0.25 + rng() * 0.65, turn = (rng() < 0.5 ? -1 : 1) * (0.5 + rng() * 0.6);
        limb(curve.getPointAt(u), curve.getTangentAt(u).applyAxisAngle(UP, turn), len * (0.2 + rng() * 0.3), r * 0.5, level + 1);
      }
    };
    limb(V(-0.5, 0.02, 0), V(1, 0, 0), 1, 0.02, 0);
    return mergeGeometries(parts);
  }

  #branches() {
    const rng = mulberry32(70), { layout } = this;
    const material = onTheFloor(new THREE.MeshStandardMaterial({ roughness: 0.95 }), { burns: 'away', buried: 1, far: SEEN.branches });
    return [0, 1, 2].map((v) => {
      const items = [];
      while (items.length < 330) {
        const [x, z] = layout.spot(7.5, 100, 1.25);
        const s = 0.25 + rng() ** 2.2 * 2.6;
        if (s > 0.8 ? !layout.isFree(x, z, 0.5) : Math.hypot(x - 1, z - 9) < 1.3) continue;
        const grey = rng(), l = 0.55 + rng() * 0.6;
        items.push({
          x, z, s, y: 0.004 * s, sy: 0.8 + rng() * 0.8,
          q: new THREE.Quaternion().setFromAxisAngle(UP, rng() * 6.28),
          color: new THREE.Color(0.125, 0.068, 0.036).lerp(new THREE.Color(0.21, 0.15, 0.095), grey).multiplyScalar(l),
        });
      }
      return scatter(ForestFloor.#branchGeometry(90 + v), material, items, { far: SEEN.branches });
    });
  }

  // ---------- Shed by the big tree ----------

  /** Brown sprigs that have dropped from the crown, curling up off the litter. */
  #sprigs() {
    const rng = mulberry32(81), g = new THREE.PlaneGeometry(1, 1, 3, 3).rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, 0.05 + 0.3 * (p.getX(i) ** 2 + 0.7 * p.getZ(i) ** 2) + 0.12 * p.getX(i) * p.getZ(i));
    g.computeVertexNormals();
    const { map } = makeFoliageTextures('sequoia', 3);
    const mat = new THREE.MeshStandardMaterial({ map, alphaTest: 0.38, side: THREE.DoubleSide, roughness: 1 });
    // The living foliage's picture, turned the red-brown of dead leaves.
    mat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        diffuseColor.rgb = vec3(0.38, 0.2, 0.045) * (0.25 + 5.0 * dot(diffuseColor.rgb, vec3(0.3, 0.6, 0.1)));`);
    };
    mat.customProgramCacheKey = () => 'dead-sprig';
    const items = [];
    while (items.length < 2600) {
      const [x, z] = this.layout.spot(6.5, 46, 1.35);
      if (Math.hypot(x - 1, z - 9) < 0.95) continue; // keep the cones by the person in the open
      const l = 0.4 + rng() * 0.6;
      items.push({ x, z, y: 0.002, s: 0.1 + rng() * 0.2, q: new THREE.Quaternion().setFromEuler(new THREE.Euler((rng() - 0.5) * 0.3, rng() * 6.28, (rng() - 0.5) * 0.3)), color: new THREE.Color(l, l * (0.9 + rng() * 0.2), l) });
    }
    return scatter(g, onTheFloor(mat, { buried: 1, far: SEEN.sprigs }), items, { far: SEEN.sprigs });
  }

  #cones() {
    const rng = mulberry32(82), items = [];
    while (items.length < 260) {
      const [x, z] = this.layout.spot(7, 26, 1.1);
      if (Math.hypot(x - 1, z - 9) < 1.4) continue;
      const green = rng() < 0.12, l = 0.7 + rng() * 0.5;
      items.push({
        x, z, y: 0.021, s: 0.85 + rng() * 0.35,
        q: new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2 + (rng() - 0.5) * 0.4, 0, rng() * 6.28)),
        color: (green ? new THREE.Color(0.15, 0.18, 0.05) : new THREE.Color(0.19, 0.1, 0.05)).multiplyScalar(l),
      });
    }
    const mat = onTheFloor(new THREE.MeshStandardMaterial({ roughness: 0.9, vertexColors: true }), { burns: 'black', buried: 1, far: SEEN.cones });
    return scatter(makeConeGeometry('medium'), mat, items, { far: SEEN.cones });
  }

  // ---------- Living plants ----------

  /** A tuft of narrow, arching blades. */
  static #tuftGeometry() {
    const rng = mulberry32(44), pos = [], nrm = [], col = [], idx = [];
    for (let b = 0; b < 13; b++) {
      const a = rng() * 6.28, lean = 0.25 + rng() * 0.95, h = 0.45 + rng() * 0.6, w = 0.011 + rng() * 0.009;
      const ox = (rng() - 0.5) * 0.45, oz = (rng() - 0.5) * 0.45, dx = Math.cos(a), dz = Math.sin(a), base = pos.length / 3;
      const dry = rng() < 0.25 ? 1 : 0;
      for (let i = 0; i <= 3; i++) {
        const t = i / 3, out = lean * t * t * h, y = h * t * (1 - 0.25 * lean * t), half = w * (1 - t) ** 0.7;
        for (const s of i === 3 ? [0] : [-1, 1]) {
          pos.push(ox + dx * out - dz * half * s, y, oz + dz * out + dx * half * s);
          nrm.push(dx * 0.35, 0.94, dz * 0.35);
          const k = 0.35 + 0.75 * t;
          col.push(k * (1 + 0.75 * dry), k * (1 + 0.15 * dry), k * (1 + 0.5 * dry));
        }
      }
      for (let i = 0; i < 2; i++) idx.push(base + i * 2, base + i * 2 + 1, base + i * 2 + 2, base + i * 2 + 1, base + i * 2 + 3, base + i * 2 + 2);
      idx.push(base + 4, base + 5, base + 6);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    return g;
  }

  #grass() {
    const rng = mulberry32(45), items = [], { layout } = this;
    const total = layout.grassPatches.reduce((sum, p) => sum + p.r * p.r, 0);
    for (const patch of layout.grassPatches) {
      // Tufts crowd into clumps, thinning toward the edge of the patch.
      const clumps = Array.from({ length: Math.ceil(patch.r * patch.r * 0.9) }, () => {
        const a = rng() * 6.28, r = patch.r * rng() ** 0.7;
        return { x: patch.x + Math.cos(a) * r, z: patch.z + Math.sin(a) * r, r: 0.35 + rng() * 0.9 };
      });
      for (let i = Math.round((10500 * patch.r * patch.r) / total); i > 0; i--) {
        const c = clumps[Math.floor(rng() * clumps.length)], a = rng() * 6.28, r = c.r * rng() * (rng() < 0.12 ? 3 : 1);
        const x = c.x + Math.cos(a) * r, z = c.z + Math.sin(a) * r;
        if (!layout.isFree(x, z, 0.1)) continue;
        const l = 0.75 + rng() * 0.5;
        items.push({ x, z, s: 0.14 + rng() * 0.2 + 0.1 * Math.max(0, 1 - r / c.r), q: new THREE.Quaternion().setFromAxisAngle(UP, rng() * 6.28), color: new THREE.Color(0.175 * l * (0.85 + rng() * 0.4), 0.18 * l, 0.045 * l) });
      }
    }
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uFoliageTint = seasonUniforms.uFoliageTint;
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uFoliageTint;')
        .replace('#include <map_fragment>', 'diffuseColor.rgb *= uFoliageTint;')
        // Blades are lit from above whichever side shows.
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal *= faceDirection;')
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.specularColor *= 0.15; material.specularColorBlended *= 0.15; material.specularF90 *= 0.15;');
    };
    mat.customProgramCacheKey = () => 'grass';
    // Split like slices of a pie, so slices out of view or far away cost nothing.
    const tuft = ForestFloor.#tuftGeometry(), material = onTheFloor(mat, { buried: 1, far: SEEN.grass });
    const slices = Array.from({ length: GRASS_SECTORS }, () => []);
    for (const item of items) slices[Math.floor(((Math.atan2(item.z, item.x) / Math.PI + 1) / 2) * GRASS_SECTORS) % GRASS_SECTORS].push(item);
    return slices.filter((slice) => slice.length).map((slice) => scatter(tuft, material, slice, { far: SEEN.grass }));
  }

  /** Leafy branches fanning up and out from one root, unevenly. Unit-sized. */
  static #shrubGeometry(seed, height) {
    const rng = mulberry32(seed), pos = [], nrm = [], uv = [], col = [], idx = [];
    for (let k = 0; k < 24; k++) {
      const az = k * 2.4 + rng() * 0.8, lean = 0.12 + rng() * 1.15, len = (0.6 + rng() * 0.55) * (lean > 0.8 ? 1 : height);
      const out = V(Math.cos(az), 0, Math.sin(az)), dir = out.clone().multiplyScalar(Math.sin(lean)).addScaledVector(UP, Math.cos(lean));
      // The flat of the branch faces mostly up and outward, with a random twist.
      const across = V(-out.z, 0, out.x).applyAxisAngle(dir, (rng() - 0.5) * 1.6), root = out.clone().multiplyScalar(rng() * 0.22);
      const base = pos.length / 3, wide = len * (0.75 + rng() * 0.25);
      for (let i = 0; i <= 2; i++) for (const s of [-0.5, 0.5]) {
        const t = i / 2, p = root.clone().addScaledVector(dir, len * t).addScaledVector(across, s * wide);
        p.y -= 0.22 * t * t * Math.sin(lean) * len; // tips bow under their weight
        const n = p.clone().multiplyScalar(0.8).addScaledVector(UP, 0.7).normalize(), shade = 0.35 + 0.75 * t;
        pos.push(p.x, Math.max(0.01, p.y), p.z);
        nrm.push(n.x, n.y, n.z);
        uv.push(s + 0.5, 1 - t); // the picture's root is at v = 1
        col.push(shade, shade, shade);
      }
      for (const q of [base, base + 2]) idx.push(q, q + 1, q + 3, q, q + 3, q + 2);
    }
    const g = new THREE.BufferGeometry();
    for (const [name, data, size] of [['position', pos, 3], ['normal', nrm, 3], ['uv', uv, 2], ['color', col, 3]]) g.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
    g.setIndex(idx);
    return g;
  }

  #shrubs() {
    const rng = mulberry32(46);
    return [['whitethorn', 0.75], ['manzanita', 1.05]].map(([kind, height]) => {
      const items = this.layout.shrubs.filter((s) => s.kind === kind).flatMap(({ x, z, s }) =>
        Array.from({ length: 3 }, (_, i) => {
          const a = rng() * 6.28, d = i ? s * (0.35 + rng() * 0.5) : 0, l = 0.34 + rng() * 0.26;
          return {
            x: x + Math.cos(a) * d, z: z + Math.sin(a) * d, s: s * (i ? 0.6 + rng() * 0.4 : 1.1), sy: 0.8 + rng() * 0.4,
            q: new THREE.Quaternion().setFromAxisAngle(UP, rng() * 6.28), color: new THREE.Color(l * (0.95 + rng() * 0.15), l, l * 0.72),
          };
        }));
      const material = onTheFloor(makeFoliageMaterial(makeFoliageTextures(kind, 5), { translucency: 0.45, sway: 0.35, detail: false }), { buried: 0.45 });
      return scatter(ForestFloor.#shrubGeometry(kind.length, height), material, items);
    });
  }
}

/** Averages the normals where a tube's surface meets itself, so no line shows. */
function weldRingSeam(g, segs, radial) {
  const n = g.attributes.normal, a = V(0, 0, 0), b = V(0, 0, 0);
  for (let i = 0; i <= segs; i++) {
    const p = i * (radial + 1), q = p + radial;
    a.fromBufferAttribute(n, p).add(b.fromBufferAttribute(n, q)).normalize();
    n.setXYZ(p, a.x, a.y, a.z);
    n.setXYZ(q, a.x, a.y, a.z);
  }
}
