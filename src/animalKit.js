import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { noise3, mulberry32, lerp, easeSmooth } from './util.js';
import { NOISE3 } from './glsl.js';

// ---------------------------------------------------------------------------
// Shared modelling kit for the procedural animals: lofted bodies, shell fur,
// feathers, eyes and small colour helpers. Shapes are lofted along a spine
// with measured proportions; markings are painted by position on the body
// (along the spine t, and around it: angle a, 0 = back, PI = belly).
// ---------------------------------------------------------------------------

export const TAU = Math.PI * 2;
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const Z_AXIS = new THREE.Vector3(0, 0, 1);
const _c = new THREE.Color();

/** Piecewise interpolation through [[t, v], ...], eased between the points. */
export function curve1(points) {
  return (t) => {
    if (t <= points[0][0]) return points[0][1];
    for (let i = 1; i < points.length; i++) {
      if (t <= points[i][0]) {
        const [t0, v0] = points[i - 1], [t1, v1] = points[i];
        return lerp(v0, v1, easeSmooth((t - t0) / (t1 - t0)));
      }
    }
    return points[points.length - 1][1];
  };
}

/** Value noise remapped to 0..1 (util's noise3 is -1..1). */
export const noise01 = (x, y, z) => 0.5 + 0.5 * noise3(x, y, z);

/** Blend an [r, g, b] colour toward `target` (an [r, g, b] or a grey level) by k. */
export const mixRGB = (c, target, k) => c.map((v, i) => lerp(v, typeof target === 'number' ? target : target[i], k));

/**
 * Append an sRGB colour to a vertex-colour array. Marking colours are picked
 * from photos (sRGB); vertex colours are linear.
 */
export function pushSRGB(out, [r, g, b]) {
  _c.setRGB(r, g, b, THREE.SRGBColorSpace);
  out.push(_c.r, _c.g, _c.b);
}

/** Quaternion that turns +y onto the unit vector `dir`. */
export const quatFromY = (dir) => new THREE.Quaternion().setFromUnitVectors(Y_AXIS, dir);

/** A mesh that casts shadows. */
export function shadowMesh(geometry, material) {
  const m = new THREE.Mesh(geometry, material);
  m.castShadow = true;
  return m;
}

/** Set the per-vertex attributes read by the fur material (vertex colour + fur). */
export function setFurAttributes(geo, { color, furLen, comb, frost }) {
  geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geo.setAttribute('aFurLen', new THREE.Float32BufferAttribute(furLen, 1));
  geo.setAttribute('aComb', new THREE.Float32BufferAttribute(comb, 3));
  geo.setAttribute('aFrost', new THREE.Float32BufferAttribute(frost, 1));
}

/**
 * Loft a tube along a spine in the y-z plane (bilaterally symmetric animals).
 * radius(t, a) -> [rx, ry]; color(t, a) -> [r, g, b]; furLen/comb are optional
 * per-vertex fur attributes. Returns geometry + a surface-point helper.
 */
export function loft({ spine, rows = 40, radial = 24, radius, color, furLen, comb, frost }) {
  const curve = new THREE.CatmullRomCurve3(spine, false, 'centripetal');
  const S = new THREE.Vector3(1, 0, 0);
  const pos = [], uv = [], idx = [];
  const fur = { color: [], furLen: [], comb: [], frost: [] };
  const T = new THREE.Vector3(), N = new THREE.Vector3(), P = new THREE.Vector3();
  const pointAt = (t, a, out = new THREE.Vector3(), lift = 0) => {
    curve.getPointAt(t, P);
    curve.getTangentAt(t, T);
    N.crossVectors(T, S).normalize();
    const [rx, ry] = radius(t, a);
    return out.copy(P).addScaledVector(N, Math.cos(a) * (ry + lift)).addScaledVector(S, Math.sin(a) * (rx + lift));
  };
  const v = new THREE.Vector3();
  for (let j = 0; j <= rows; j++) {
    const t = j / rows;
    for (let i = 0; i <= radial; i++) {
      const a = (i / radial) * TAU;
      pointAt(t, a, v);
      pos.push(v.x, v.y, v.z);
      uv.push(i / radial, t);
      pushSRGB(fur.color, color ? color(t, a) : [1, 1, 1]);
      fur.furLen.push(furLen ? furLen(t, a) : 0);
      fur.frost.push(frost ? frost(t, a) : 0);
      // Default fur direction: lie back along the body (toward t = 0).
      const c = comb ? comb(t, a, T.clone(), N.clone(), S) : T.clone().negate();
      fur.comb.push(c.x, c.y, c.z);
    }
  }
  const row = radial + 1;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < radial; i++) {
      const p = j * row + i, q = p + row;
      idx.push(p, p + 1, q, q, p + 1, q + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  setFurAttributes(g, fur);
  g.setIndex(idx);
  g.computeVertexNormals();
  // Winding depends on the spine's direction; make sure faces point outward
  // (otherwise front faces are culled and the shape looks see-through).
  {
    const probe = Math.floor(rows / 2) * row + Math.floor(radial / 4);
    const vtx = new THREE.Vector3().fromBufferAttribute(g.attributes.position, probe);
    curve.getPointAt(0.5, P);
    const nrm = new THREE.Vector3().fromBufferAttribute(g.attributes.normal, probe);
    if (nrm.dot(vtx.sub(P)) < 0) {
      for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]];
      g.setIndex(idx);
      g.computeVertexNormals();
    }
  }
  // Weld normals across the seam.
  const n = g.attributes.normal;
  const w = new THREE.Vector3(), wb = new THREE.Vector3();
  for (let j = 0; j <= rows; j++) {
    const a = j * row, b = a + radial;
    w.fromBufferAttribute(n, a).add(wb.fromBufferAttribute(n, b)).normalize();
    n.setXYZ(a, w.x, w.y, w.z);
    n.setXYZ(b, w.x, w.y, w.z);
  }
  return { geometry: g, pointAt, curve };
}

// ---------------------------------------------------------------------------
// Shell fur. The body is drawn ~14 times, each copy pushed out along the
// normal; each layer keeps only the hair strands that are tall enough, and
// strands narrow toward their tips. All layers are merged into one geometry
// (one draw call). Hair positions are hashed in the un-displaced position so
// strands line up through the layers.
// ---------------------------------------------------------------------------
export function furGeometry(base, shells, strands = null) {
  const copies = strands ? [strands] : []; // first, so they are still drawn far away
  for (let k = 0; k <= shells; k++) {
    const g = base.clone();
    const n = g.attributes.position.count;
    g.setAttribute('aShell', new THREE.Float32BufferAttribute(new Float32Array(n).fill(k / shells), 1));
    copies.push(g);
  }
  const merged = mergeGeometries(copies);
  // Draw only the skin (and any strands) when far away.
  merged.userData.baseIndexCount = base.index.count + (strands ? strands.index.count : 0);
  return merged;
}

/** A furred mesh: shell-fur geometry over `base` (plus optional long strands), casting shadows. */
export const furMesh = (base, shells, material, strands = null) => shadowMesh(furGeometry(base, shells, strands), material);

/**
 * Long individual hairs (tail plume, ear tufts), as thin tapered ribbons drawn
 * with the fur material. Each strand is { root, dir, bend, side, normal, len,
 * width, colors }: it leaves `root` along `dir`, curves toward `bend`, and is
 * coloured by four sRGB stops from root to tip. `side` is the ribbon's flat
 * direction. Marked with aShell = -1 so the shader skips the shell-fur steps.
 */
export function strandGeometry(strands) {
  const LEVELS = [[0, 1], [0.4, 0.95], [0.7, 0.8], [1, 0.25]]; // [distance along, relative width]
  const pos = [], nor = [], idx = [];
  const fur = { color: [], furLen: [], comb: [], frost: [] };
  const p = new THREE.Vector3();
  for (const s of strands) {
    const first = pos.length / 3;
    LEVELS.forEach(([u, w], level) => {
      p.copy(s.root).addScaledVector(s.dir, u * s.len).addScaledVector(s.bend, u * u * s.len);
      for (const e of [-1, 1]) {
        const half = e * w * s.width * 0.5;
        pos.push(p.x + s.side.x * half, p.y + s.side.y * half, p.z + s.side.z * half);
        nor.push(s.normal.x, s.normal.y, s.normal.z);
        pushSRGB(fur.color, s.colors[level]);
        fur.furLen.push(0);
        fur.comb.push(0, 0, 0);
        fur.frost.push(0);
      }
    });
    for (const [a, b, c] of [[0, 1, 2], [2, 1, 3], [2, 3, 4], [4, 3, 5], [4, 5, 6], [6, 5, 7]]) {
      idx.push(first + a, first + b, first + c, first + a, first + c, first + b); // both sides
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  setFurAttributes(g, fur);
  g.setAttribute('aShell', new THREE.Float32BufferAttribute(new Float32Array(pos.length / 3).fill(-1), 1));
  g.setIndex(idx);
  return g;
}

/**
 * Give fur geometry `base` a second pose: `posed` is the same part (same
 * vertex order) built in the other pose. The fur material blends between them
 * by its `pose` uniform (0 = base, 1 = posed).
 */
export function addPose(base, posed) {
  base.setAttribute('aPosePos', posed.attributes.position);
  base.setAttribute('aPoseNormal', posed.attributes.normal);
  base.setAttribute('aPoseComb', posed.attributes.aComb);
  // Bounds that hold in either pose, so the part is never culled while visible.
  base.computeBoundingBox();
  base.boundingBox.union(new THREE.Box3().setFromBufferAttribute(posed.attributes.position));
  return base;
}

/**
 * Fur material. `density` is hairs per metre; `pose` is a shared { value }
 * uniform that blends geometry prepared with addPose().
 */
export function makeFurMaterial({ density = 260, roughness = 0.85, pose = { value: 0 } } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness, side: THREE.FrontSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uDensity = { value: density };
    shader.uniforms.uPose = pose;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uPose;
        attribute float aShell; attribute float aFurLen; attribute vec3 aComb; attribute float aFrost;
        attribute vec3 aPosePos; attribute vec3 aPoseNormal; attribute vec3 aPoseComb;
        varying float vShell; varying vec3 vBase; varying float vFrost; varying float vFurLen;`,
      )
      .replace(
        '#include <beginnormal_vertex>',
        `#include <beginnormal_vertex>
        objectNormal = normalize(mix(objectNormal, aPoseNormal, uPose));`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed = mix(transformed, aPosePos, uPose);
        vBase = position; vShell = aShell; vFrost = aFrost; vFurLen = aFurLen;
        float h = max(aShell, 0.0) * aFurLen;
        // Push out along the normal; hairs bend toward the comb direction and droop slightly.
        transformed += objectNormal * h + mix(aComb, aPoseComb, uPose) * h * aShell * 0.9 + vec3(0.0, -1.0, 0.0) * h * aShell * 0.2;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uDensity;
        varying float vShell; varying vec3 vBase; varying float vFrost; varying float vFurLen;
        ${NOISE3}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        if (vShell > 0.0) {
          if (vFurLen < 1e-4) discard;
          vec3 cp = vBase * uDensity;
          vec3 cell = floor(cp);
          float len = 0.45 + 0.55 * hash3(cell);              // strand height (fraction of fur length)
          vec3 jitter = vec3(hash3(cell + 1.3), hash3(cell + 7.1), hash3(cell + 3.7)) * 0.5 + 0.25;
          float d = length(fract(cp) - jitter);
          float r = 0.62 * pow(max(1.0 - vShell / len, 0.0), 0.7); // strands taper to a point
          // Far away (sub-pixel strands): keep a soft, denser coverage instead of sparkling noise.
          float footprint = length(fwidth(cp));
          r = mix(r, 0.75 * (1.0 - vShell / len), smoothstep(0.6, 1.6, footprint));
          if (vShell > len || d > r) discard;
          // Grizzled: dark hairs mixed with pale ochre-tipped ones (averages out far away).
          float tick = mix(hash3(cell + 11.0), 0.5, smoothstep(0.6, 1.6, footprint));
          diffuseColor.rgb *= mix(vec3(0.55), vec3(1.5, 1.42, 1.2), tick);
        }
        if (vShell > -0.5) { // long strands (-1) carry their own colours
          // Roots are shaded by the coat above them; bare skin (paws, nose, lids) isn't.
          float covered = smoothstep(0.0003, 0.0015, vFurLen);
          diffuseColor.rgb *= mix(1.0, mix(0.38, 1.05, pow(max(vShell, 0.0), 0.8)), covered);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.72, 0.6), vFrost * smoothstep(0.5, 0.95, vShell));
        }`,
      );
  };
  m.customProgramCacheKey = () => 'fur'; // density is a uniform: every fur material shares one shader
  return m;
}

// ---------------------------------------------------------------------------
// Feathers: a scalloped feather pattern for bump detail and gentle colour
// variation, tiled over a loft's UVs.
// ---------------------------------------------------------------------------
let featherTex = null;
function featherTextures() {
  if (featherTex) return featherTex;
  const S = 512;
  const cv = document.createElement('canvas');
  cv.width = cv.height = S;
  const c = cv.getContext('2d');
  c.fillStyle = '#808080';
  c.fillRect(0, 0, S, S);
  const rng = mulberry32(19);
  const rows = 8, cols = 8, w = S / cols, h = S / rows;
  for (let r = rows + 1; r >= -1; r--) {
    for (let k = -1; k <= cols; k++) {
      const x = k * w + (r % 2) * w * 0.5 + (rng() - 0.5) * 4, y = r * h;
      const g = c.createLinearGradient(x, y - h * 1.2, x, y + h * 0.5);
      g.addColorStop(0, '#5a5a5a');
      g.addColorStop(0.75, '#a8a8a8');
      g.addColorStop(1, '#d0d0d0');
      c.fillStyle = g;
      c.beginPath();
      c.moveTo(x - w * 0.55, y - h * 1.3);
      c.lineTo(x - w * 0.55, y);
      c.quadraticCurveTo(x, y + h * 0.75, x + w * 0.55, y);
      c.lineTo(x + w * 0.55, y - h * 1.3);
      c.fill();
      // Shaft.
      c.strokeStyle = 'rgba(60,60,60,0.5)';
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(x, y - h);
      c.lineTo(x, y + h * 0.35);
      c.stroke();
      // Barbs.
      c.strokeStyle = 'rgba(70,70,70,0.25)';
      for (let b = -4; b <= 4; b++) {
        c.beginPath();
        c.moveTo(x, y - h * 0.6 + Math.abs(b) * 2);
        c.lineTo(x + b * w * 0.12, y + h * 0.1);
        c.stroke();
      }
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  featherTex = t;
  return t;
}

export function featherMaterial({ repeat = [6, 8], roughness = 0.5 } = {}) {
  const bump = featherTextures().clone();
  bump.repeat.set(...repeat);
  bump.needsUpdate = true;
  // MeshStandard rather than Physical: the sheen layer was barely visible and
  // Physical shaders are much slower to compile on integrated GPUs.
  return new THREE.MeshStandardMaterial({ vertexColors: true, bumpMap: bump, bumpScale: 1.2, roughness });
}

/**
 * A flat-ended feather outline: base `width` wide at y = 0, curving to a
 * point at y = `len`.
 */
export function featherShape(len, width) {
  const s = new THREE.Shape();
  s.moveTo(-width / 2, 0);
  s.quadraticCurveTo(-width * 0.55, len * 0.7, 0, len);
  s.quadraticCurveTo(width * 0.55, len * 0.7, width / 2, 0);
  return s;
}

// ---------------------------------------------------------------------------
// Eyes
// ---------------------------------------------------------------------------
// Glossy, near-black. MeshStandard (not Physical) keeps shader compiles fast; the low roughness gives the wet highlight.
export const eyeMaterial = () => new THREE.MeshStandardMaterial({ color: 0x050403, roughness: 0.08 });

/**
 * An eye set into a surface: a flattened glossy sphere sunk `inset` metres
 * along the outward normal, so only a shallow cap shows (not a ball).
 */
export function embeddedEye(surfacePoint, outward, radius, inset) {
  const eye = new THREE.Mesh(new THREE.SphereGeometry(radius, 20, 14), eyeMaterial());
  eye.position.copy(surfacePoint).addScaledVector(outward, -inset);
  eye.quaternion.setFromUnitVectors(Z_AXIS, outward);
  eye.scale.set(1, 1, 0.7);
  return eye;
}
