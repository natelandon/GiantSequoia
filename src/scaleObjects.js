import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { paintContext } from './util.js';

// ---------------------------------------------------------------------------
// Helpers for the true-scale size references: the park visitor (person.js) and
// the school bus (schoolBus.js).
// ---------------------------------------------------------------------------

const _c = new THREE.Color();
const srgb = (hex) => _c.set(hex).clone();
export const standard = (hex, roughness = 0.8, extra = {}) => new THREE.MeshStandardMaterial({ color: srgb(hex), roughness, ...extra });

/**
 * Collapse a built group into one mesh per material (dozens of parts become a
 * handful of draw calls). Parts are baked with their transforms.
 */
export function mergeByMaterial(group) {
  group.updateMatrixWorld(true);
  const inv = group.matrixWorld.clone().invert();
  const buckets = new Map();
  group.traverse((o) => {
    if (!o.isMesh) return;
    const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld));
    if (!buckets.has(o.material)) buckets.set(o.material, []);
    buckets.get(o.material).push(g);
  });
  group.clear();
  for (const [material, geos] of buckets) group.add(solid(mergeGeometries(geos), material));
}

/** Mesh helper: casts and receives shadows. */
export function solid(geometry, material) {
  const m = new THREE.Mesh(geometry, material);
  m.castShadow = m.receiveShadow = true;
  return m;
}

/** Gentle ground-contact darkening so the props sit on the forest floor. */
export function contactShadow(width, depth) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = paintContext(c);
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(0,0,0,0.45)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false }),
  );
  m.position.y = 0.01;
  m.renderOrder = 1;
  return m;
}

