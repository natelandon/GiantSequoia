import * as THREE from 'three';
import { mulberry32, smoothstep } from '../util.js';
import { DEG } from './solar.js';

const COUNT = 2600;
// Far beyond the terrain (peaks are 1–3 km away; the camera's far plane is
// 8 km), so mountains and trees hide the stars behind them.
const RADIUS = 7000;

/**
 * A dome of faintly coloured stars that fades in as the sun sets. It stays
 * centred on the camera (stars are effectively at infinity), and is depth
 * tested, so it always appears behind the ridgeline.
 */
export class StarField {
  constructor() {
    const rng = mulberry32(8);
    const pos = new Float32Array(COUNT * 3), col = new Float32Array(COUNT * 3);
    for (let i = 0; i < COUNT; i++) {
      const u = rng(), y = rng() * 0.97 + 0.03;
      const th = u * Math.PI * 2;
      const r = Math.sqrt(1 - y * y);
      pos.set([Math.cos(th) * r * RADIUS, y * RADIUS, Math.sin(th) * r * RADIUS], i * 3);
      const b = (0.5 + rng() * 0.5) * (0.45 + 0.55 * smoothstep(0.03, 0.3, y)), warm = rng(); // dimmer near the horizon (more air)
      col.set([b * (0.85 + warm * 0.15), b * 0.9, b * (1.05 - warm * 0.15)], i * 3);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mat = new THREE.PointsMaterial({ size: 1.6, sizeAttenuation: false, vertexColors: true, transparent: true, opacity: 0, fog: false, depthWrite: false });
    this.object = new THREE.Points(geo, mat);
    this.object.frustumCulled = false;
    this.object.renderOrder = -1;
    this.object.onBeforeRender = (_r, _s, camera) => {
      this.object.position.copy(camera.position);
      this.object.updateMatrixWorld();
    };
  }

  /** Fade with the sun's elevation (radians): fully visible below -10°. */
  setSunElevation(el) {
    const { object } = this;
    object.material.opacity = 1 - smoothstep(-10 * DEG, -3 * DEG, el);
    object.visible = object.material.opacity > 0.01;
  }
}
