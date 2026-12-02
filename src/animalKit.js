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
export function furGeometry(base, shells) {
  const copies = [];
  for (let k = 0; k <= shells; k++) {
    const g = base.clone();
    const n = g.attributes.position.count;
    g.setAttribute('aShell', new THREE.Float32BufferAttribute(new Float32Array(n).fill(k / shells), 1));
    copies.push(g);
  }
  const merged = mergeGeometries(copies);
  merged.userData.baseIndexCount = base.index.count; // draw only the skin when far away
  return merged;
}

/** A furred mesh: shell-fur geometry over `base`, casting shadows. */
export const furMesh = (base, shells, material) => shadowMesh(furGeometry(base, shells), material);

export function makeFurMaterial({ density = 260, roughness = 0.85 } = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness, side: THREE.FrontSide });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uDensity = { value: density };
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute float aShell; attribute float aFurLen; attribute vec3 aComb; attribute float aFrost;
        varying float vShell; varying vec3 vBase; varying float vFrost; varying float vFurLen;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vBase = position; vShell = aShell; vFrost = aFrost; vFurLen = aFurLen;
        float h = aShell * aFurLen;
        // Push out along the normal; hairs bend toward the comb direction and droop slightly.
        transformed += normal * h + aComb * h * aShell * 0.9 + vec3(0.0, -1.0, 0.0) * h * aShell * 0.2;`,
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
          diffuseColor.rgb *= 0.78 + 0.44 * hash3(cell + 11.0);    // grizzled: each hair a little different
        }
        // Roots are shaded by the coat above them; frosted tips on the tail fringe.
        diffuseColor.rgb *= mix(0.38, 1.05, pow(vShell, 0.8));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.76, 0.72), vFrost * smoothstep(0.3, 0.8, vShell));`,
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
