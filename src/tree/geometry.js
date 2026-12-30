import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { lerp, smoothstep } from '../util.js';

/** A tube whose radius tapers from r0 to r1 along the curve. */
export function taperedTube(curve, r0, r1, segs = 14, radial = 8, lengthRepeat = 1) {
  const g = new THREE.TubeGeometry(curve, segs, 1, radial, false);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const c = curve.getPointAt(t);
    const r = lerp(r0, r1, Math.pow(t, 0.8));
    for (let k = 0; k <= radial; k++) {
      const id = i * (radial + 1) + k;
      v.fromBufferAttribute(p, id).sub(c).multiplyScalar(r).add(c);
      p.setXYZ(id, v.x, v.y, v.z);
    }
  }
  // Swap UVs so the bark ridges run along the limb, scaled by length.
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i) * Math.max(1, Math.round(r0 * 4)), uv.getX(i) * lengthRepeat);
  g.computeVertexNormals();
  return g;
}

/** One mesh from many tube geometries (one draw call per woody part). */
export function mergedMesh(geometries, material) {
  return new THREE.Mesh(mergeGeometries(geometries), material);
}

// Sequoia cone scales, laid out in a spiral like the real ones.
const CONE_SCALES = 38;
const CONE_SITES = Array.from({ length: CONE_SCALES }, (_, k) => {
  const y = 1 - (2 * (k + 0.5)) / CONE_SCALES, r = Math.sqrt(1 - y * y), a = k * 2.39996;
  return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
});

/**
 * Giant sequoia cone, ~6 cm x 4.5 cm: an egg covered in thick shield-shaped
 * scales, each a flat diamond with a crease across it, separated by deep
 * gaps. Vertex colours (multiplied by the material's) darken gaps and creases.
 * detail: 'low' for cones in the crown, 'medium' for those scattered on the ground, 'high' for the ones on the ground,
 * 'close' for the one the squirrel holds.
 */
export function makeConeGeometry(detail = 'low') {
  const [around, along] = { low: [10, 7], medium: [20, 14], high: [84, 60], close: [80, 56] }[detail];
  const g = new THREE.SphereGeometry(1, around, along);
  const p = g.attributes.position;
  const v = new THREE.Vector3(), east = new THREE.Vector3(), north = new THREE.Vector3();
  const col = [];
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let near = 9, next = 9, site = null;
    for (const s of CONE_SITES) {
      const d = v.distanceTo(s);
      if (d < near) { next = near; near = d; site = s; } else if (d < next) next = d;
    }
    const gap = next - near; // 0 in the gap between two scales
    const shield = smoothstep(0.0, 0.11, gap);
    // Position on the scale: the crease runs across it, with a small dimple in the middle.
    east.set(-site.z, 0, site.x).normalize();
    north.crossVectors(site, east);
    const across = v.dot(east), up = v.dot(north) + 0.02 * Math.sin(across * 40);
    const crease = Math.exp(-((up / 0.028) ** 2)) * smoothstep(0.26, 0.1, Math.abs(across));
    const wrinkle = Math.sin(across * 75 + up * 20) * Math.exp(-((up / 0.12) ** 2));
    const stem = smoothstep(0.93, 0.99, v.y);
    const R = 0.86 + 0.16 * shield - 0.05 * crease + 0.006 * wrinkle * shield + 0.1 * stem;
    p.setXYZ(i, v.x * 0.0225 * R, v.y * 0.03 * R, v.z * 0.0225 * R);
    const k = (0.22 + 0.86 * shield) * (1 - 0.45 * crease) * (1 + 0.06 * wrinkle);
    col.push(k, k * (0.93 + 0.07 * shield), k * (0.86 + 0.14 * shield));
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}
