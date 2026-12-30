import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp, lerp } from '../util.js';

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

// Egg-shaped cone with diamond-shaped scale bumps; ~6 cm x 4.5 cm.
export function makeConeGeometry(detail = 'low') {
  // Low-poly by default: crown cones are ~6 cm and rarely seen up close.
  // 'close' is fine enough to show the diamond pattern of the scales.
  const [around, along] = { low: [10, 7], high: [28, 20], close: [80, 56] }[detail];
  const g = new THREE.SphereGeometry(1, around, along);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const th = Math.atan2(v.z, v.x);
    const ph = Math.acos(clamp(v.y, -1, 1));
    const bump = 1 + 0.16 * Math.sqrt(Math.abs(Math.sin(th * 4 + ph * 5) * Math.sin(th * 4 - ph * 5))) * Math.sin(ph);
    p.setXYZ(i, v.x * 0.0225 * bump, v.y * 0.03 * bump, v.z * 0.0225 * bump);
  }
  g.computeVertexNormals();
  return g;
}
