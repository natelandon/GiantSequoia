import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { noise3, mulberry32, lerp, easeSmooth, paintContext } from './util.js';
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
// Limbs, digits, straps and other tapering solids, with vertex colours.
// ---------------------------------------------------------------------------

/**
 * Sweep a cross-section along a curve through `points`.
 * ring(t, a) -> [half-width along `side`, half-width along the normal];
 * the point at angle a is normal*cos(a) + side*sin(a). `side` is a vector or a
 * function of t; it is kept square to the curve. Ends are capped flat.
 */
export function sweep({ points, rows = 16, radial = 16, ring, side = new THREE.Vector3(1, 0, 0), color }) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const len = curve.getLength();
  const pos = [], uv = [], col = [], idx = [];
  const P = new THREE.Vector3(), T = new THREE.Vector3(), S = new THREE.Vector3(), N = new THREE.Vector3(), v = new THREE.Vector3();
  const tint = typeof color === 'function' ? color : () => color;
  for (let j = 0; j <= rows; j++) {
    const t = j / rows;
    curve.getPointAt(t, P);
    curve.getTangentAt(t, T);
    S.copy(typeof side === 'function' ? side(t) : side).addScaledVector(T, -S.dot(T)).normalize();
    N.crossVectors(T, S);
    for (let i = 0; i <= radial; i++) {
      const a = ((i % radial) / radial) * TAU;
      const [rs, rn] = ring(t, a);
      v.copy(P).addScaledVector(N, Math.cos(a) * rn).addScaledVector(S, Math.sin(a) * rs);
      pos.push(v.x, v.y, v.z);
      uv.push((i / radial) * TAU * Math.max(rs, rn), t * len); // metres, so cloth weave keeps its size
      pushSRGB(col, tint(t, a, v));
    }
  }
  const row = radial + 1;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < radial; i++) {
      const p = j * row + i, q = p + row;
      idx.push(p, q, p + 1, p + 1, q, q + 1);
    }
  }
  const g = coloredGeometry(pos, uv, col, idx);
  weldSeam(g, rows, radial);
  return mergeGeometries([g, cap(g, 0, radial, false), cap(g, rows * row, radial, true)]);
}

/** An indexed geometry with vertex colours and computed normals. */
export function coloredGeometry(pos, uv, col, idx) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Average the normals of the first and last vertex of each ring (same place). */
export function weldSeam(g, rows, radial) {
  const n = g.attributes.normal, a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let j = 0; j <= rows; j++) {
    const p = j * (radial + 1), q = p + radial;
    a.fromBufferAttribute(n, p).add(b.fromBufferAttribute(n, q)).normalize();
    n.setXYZ(p, a.x, a.y, a.z);
    n.setXYZ(q, a.x, a.y, a.z);
  }
}

/** A flat disc closing the ring of `g` that starts at vertex `first`. */
function cap(g, first, radial, atEnd) {
  const pos = [], uv = [], col = [], idx = [], c = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i < radial; i++) {
    v.fromBufferAttribute(g.attributes.position, first + i);
    c.addScaledVector(v, 1 / radial);
    pos.push(v.x, v.y, v.z);
    uv.push(v.x, v.z);
    for (let k = 0; k < 3; k++) col.push(g.attributes.color.array[(first + i) * 3 + k]);
  }
  pos.push(c.x, c.y, c.z);
  uv.push(c.x, c.z);
  col.push(...col.slice(0, 3));
  for (let i = 0; i < radial; i++) {
    const n = (i + 1) % radial;
    idx.push(radial, ...(atEnd ? [n, i] : [i, n]));
  }
  return coloredGeometry(pos, uv, col, idx);
}

/** A rounded-rectangle ring: half-widths w and d, `sq` = 2 (ellipse) and up (squarer). */
export function roundedRing(w, d, a, sq) {
  const c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  const k = Math.pow(c ** sq + s ** sq, -1 / sq);
  return [w * k, d * k];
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
        objectNormal = normalize(mix(objectNormal, aPoseNormal, uPose));
        vec3 furNormal = objectNormal; // before any skeleton turns it: begin_vertex runs ahead of skinning`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed = mix(transformed, aPosePos, uPose);
        vBase = position; vShell = aShell; vFrost = aFrost; vFurLen = aFurLen;
        float h = max(aShell, 0.0) * aFurLen;
        // Push out along the normal; hairs bend toward the comb direction and droop slightly.
        transformed += furNormal * h + mix(aComb, aPoseComb, uPose) * h * aShell * 0.9 + vec3(0.0, -1.0, 0.0) * h * aShell * 0.2;`,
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
// Feathers. Each one is a thin blade laid on a surface, with a raised shaft
// and slightly paler edges, so overlapping rows read as separate feathers
// even on a black bird.
// ---------------------------------------------------------------------------

/**
 * One feather lying on `surface(u, v, lift)` (a point `lift` metres off it).
 * It runs from u0 to u1 along `v`, and is `width` wide in units of v. The lift
 * goes from lift[0] at the root to lift[1] at the tip, so tips lie over the
 * roots behind them. `point` shapes the tip: 6 is blunt, 2 is pointed.
 * color(s, e): sRGB at s along (0-1) and e across (-1 to 1).
 */
export function featherOn(surface, { u0, u1, v, v1 = v, width, lift = [0, 0.001], point = 4, shaft = 0.1, rows = 6, color }) {
  const pos = [], uv = [], col = [], idx = [];
  const across = [-1, -0.5, 0, 0.5, 1];
  for (let j = 0; j <= rows; j++) {
    const s = 1 - (1 - j / rows) ** 1.5; // rows crowd toward the tip
    const half = 0.5 * width * Math.min(1, 0.62 + s * 1.1) * Math.sqrt(Math.max(0, 1 - s ** point));
    for (const e of across) {
      const h = lerp(lift[0], lift[1], s) + (lift[1] - lift[0]) * shaft * (1 - Math.abs(e)) * 2;
      const p = surface(lerp(u0, u1, s), lerp(v, v1, s) + e * half, h);
      pos.push(p.x, p.y, p.z);
      uv.push(e * 0.5 + 0.5, s);
      pushSRGB(col, color(s, e));
    }
  }
  const n = across.length;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < n - 1; i++) {
      const p = j * n + i, q = p + n;
      idx.push(p, p + 1, q, q, p + 1, q + 1);
    }
  }
  const g = coloredGeometry(pos, uv, col, idx);
  // Shade both faces as the outside of the bird.
  const nrm = g.attributes.normal, mid = Math.floor(rows / 2) * n + 2;
  const base = surface(lerp(u0, u1, 0.5), v, 0), out = surface(lerp(u0, u1, 0.5), v, 0.01).sub(base);
  if (new THREE.Vector3().fromBufferAttribute(nrm, mid).dot(out) < 0) {
    for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]];
    g.setIndex(idx);
    g.computeVertexNormals();
  }
  return g;
}

/**
 * One wingbeat; whole numbers of `phase` are the top of the stroke. The wing
 * comes down flat and fully spread, then flexes at the wrist and trails its tip
 * on the way up. Returns `lift` (1 top to -1 bottom), `flex` (0 spread to 1
 * flexed) and `lag` (how far the tip trails behind the wing, up +, down -).
 */
export function wingbeat(phase) {
  const a = (phase - Math.floor(phase)) * TAU;
  return { lift: Math.cos(a), flex: Math.max(0, -Math.sin(a)), lag: Math.sin(a) };
}

/**
 * Cover part of a lofted body with small overlapping feathers that point
 * toward its tail. place(t, a) returns null (bare) or { len, width, color, lift }:
 * len in units of t, width in radians, color an sRGB triple. `contrast` (0-1)
 * is how strongly single feathers stand out.
 */
export function featherCoat(body, { rows, around, place, contrast = 1, seed = 5 }) {
  const rng = mulberry32(seed);
  const surface = (t, a, lift) => body.pointAt(Math.min(1, Math.max(0, t)), a, new THREE.Vector3(), lift);
  const out = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < around; i++) {
      const t = (j + 0.5 + (rng() - 0.5) * 0.7) / rows;
      const a = ((i + (j % 2) * 0.5 + (rng() - 0.5) * 0.5) / around) * TAU;
      const f = place(t, a);
      if (!f) continue;
      const shade = 1 + (rng() - 0.5) * 0.3 * contrast;
      out.push(featherOn(surface, {
        u0: t, u1: t - f.len * (0.85 + rng() * 0.3), v: a, v1: a + (rng() - 0.5) * f.width * 0.4, width: f.width, lift: [0.0001, f.lift], rows: 3, point: 3,
        color: (s, e) => f.color.map((c) => c * shade * (1 + contrast * (0.5 * s - 0.3)) + 0.03 * contrast * Math.abs(e) * s),
      }));
    }
  }
  return out;
}

/** Satin feather material: fine barbs slanting off the shaft catch the light. */
let barbs = null;
export function featherMaterial({ roughness = 0.55, bumpScale = 1 } = {}) {
  if (!barbs) {
    const S = 128;
    const cv = document.createElement('canvas');
    cv.width = cv.height = S;
    const c = paintContext(cv);
    const img = c.createImageData(S, S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const e = Math.abs(x / S - 0.5) * 2;
        const h = 150 + 60 * Math.sin((y / S + e * 0.35) * TAU * 14) - (e < 0.05 ? 90 : 0);
        img.data.set([h, h, h, 255], (y * S + x) * 4);
      }
    }
    c.putImageData(img, 0, 0);
    barbs = new THREE.CanvasTexture(cv);
    barbs.anisotropy = 4;
  }
  return new THREE.MeshStandardMaterial({ vertexColors: true, bumpMap: barbs, bumpScale, roughness, side: THREE.DoubleSide });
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
