import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, range } from '../util.js';
import { SOURCE } from './geometry.js';
import { terrainHeight } from '../terrain.js';

/** Timeline window (fraction of the fire timeline) of the strike. */
export const STRIKE = { start: 0.085, end: 0.105 };

const SNAG_HEIGHT = 58; // taller than the firs around it, so it is what lightning finds
const CLOUD_BASE = 230; // matches the storm cloud deck

/**
 * Brightness of the lightning at timeline position t: several quick return
 * strokes inside the strike window (real strikes flicker 3–4 times), so it
 * reads as lightning whether playing or scrubbing. 0..1.
 */
export function flashAt(t) {
  if (t < STRIKE.start || t > STRIKE.end) return 0;
  const u = range(t, STRIKE.start, STRIKE.end);
  const strokes = Math.max(0, Math.sin(u * Math.PI * 7)); // 3–4 pulses
  return strokes * (1 - 0.55 * u);
}

/** Jagged path by midpoint displacement: what makes a bolt look like lightning. */
function boltPath(from, to, rng, roughness, depth = 6) {
  let pts = [from, to];
  let amp = from.distanceTo(to) * roughness;
  for (let d = 0; d < depth; d++) {
    const next = [pts[0]];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const mid = a.clone().lerp(b, 0.5);
      mid.x += (rng() - 0.5) * amp;
      mid.z += (rng() - 0.5) * amp;
      mid.y += (rng() - 0.5) * amp * 0.3;
      next.push(mid, b);
    }
    pts = next;
    amp *= 0.55;
  }
  return pts;
}

function tube(points, radius) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.1), points.length * 2, radius, 6, false);
}

/**
 * The storm's lightning strike that ignites the fire: a branching bolt from
 * the cloud base onto a dead snag at the ignition point, which then smoulders
 * as the fire starts. Both scenarios start this way: lightning is the main
 * natural cause of fire in sequoia groves.
 */
export class LightningStrike {
  constructor() {
    const rng = mulberry32(911);
    this.mesh = new THREE.Group();
    const ground = terrainHeight(SOURCE.x, SOURCE.y);
    const top = new THREE.Vector3(SOURCE.x, ground + SNAG_HEIGHT, SOURCE.y);

    // Dead snag: a tall, broken, branchless trunk (lightning favours the tallest object).
    const snagGeo = new THREE.CylinderGeometry(0.7, 1.6, SNAG_HEIGHT, 10, 8);
    const p = snagGeo.attributes.position;
    for (let i = 0; i < p.count; i++) if (p.getY(i) > SNAG_HEIGHT / 2 - 0.1) p.setY(i, p.getY(i) - rng() * 2.2); // splintered top
    snagGeo.translate(0, SNAG_HEIGHT / 2, 0);
    snagGeo.computeVertexNormals();
    this.snagMat = new THREE.MeshStandardMaterial({ color: 0x7c6f64, roughness: 1 });
    this.snag = new THREE.Mesh(snagGeo, this.snagMat);
    this.snag.position.set(SOURCE.x, ground, SOURCE.y);
    this.snag.castShadow = true;
    this.mesh.add(this.snag);

    // Bolt: a bright core and a soft glow, plus a few forks that die out mid-air.
    const sky = new THREE.Vector3(SOURCE.x + 40, ground + CLOUD_BASE, SOURCE.y - 60);
    const main = boltPath(sky, top, rng, 0.22);
    const geos = { core: [tube(main, 0.35)], glow: [tube(main, 2.2)] };
    for (let k = 0; k < 4; k++) {
      const from = main[Math.floor(main.length * (0.15 + rng() * 0.5))];
      const to = from.clone().add(new THREE.Vector3((rng() - 0.5) * 120, -40 - rng() * 70, (rng() - 0.5) * 120));
      const fork = boltPath(from, to, rng, 0.25, 4);
      geos.core.push(tube(fork, 0.18));
      geos.glow.push(tube(fork, 1.1));
    }
    const boltMat = (opacity) =>
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.85, 0.9, 1.0).multiplyScalar(opacity > 0.5 ? 6 : 1.5), // HDR-bright core
        transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false,
      });
    // Two draw calls: the bright core of every branch, and its soft glow.
    this.bolt = new THREE.Group();
    /** [mesh, full opacity] pairs, faded together by the flash. */
    this.boltParts = [[geos.core, 1], [geos.glow, 0.18]].map(([list, o]) => {
      const m = new THREE.Mesh(mergeGeometries(list), boltMat(o));
      this.bolt.add(m);
      return [m, o];
    });
    this.bolt.renderOrder = 5;
    this.mesh.add(this.bolt);

    // The smouldering tip after the strike: a soft additive glow sprite, not a
    // point light. Every point light is compiled into every lit shader and
    // evaluated for every pixel, every frame, even at zero intensity. (The
    // flash itself is carried by the sky light and the lit-up storm clouds.)
    const glow = document.createElement('canvas');
    glow.width = glow.height = 64;
    const g = glow.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,190,90,1)');
    grad.addColorStop(0.35, 'rgba(255,110,30,0.55)');
    grad.addColorStop(1, 'rgba(255,80,20,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    this.ember = new THREE.Sprite(new THREE.SpriteMaterial({
      map: new THREE.CanvasTexture(glow), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false,
    }));
    this.ember.position.copy(top);
    this.ember.scale.setScalar(7);
    this.mesh.add(this.ember);
  }

  /** @param {{active:boolean, t:number, flash:number}} state */
  apply({ active, t, flash }) {
    this.mesh.visible = active;
    this.bolt.visible = active && flash > 0.02;
    for (const [m, full] of this.boltParts) m.material.opacity = full * flash;
    // After the strike the snag is scorched and glows until the front moves on.
    const struck = active ? range(t, STRIKE.start, STRIKE.end) : 0;
    this.snagMat.color.setHex(0x7c6f64).lerp(new THREE.Color(0x1a1512), struck);
    const smoulder = active ? struck * (1 - range(t, 0.2, 0.32)) : 0;
    this.ember.visible = smoulder > 0.01;
    this.ember.material.opacity = smoulder * (0.75 + 0.25 * Math.sin(t * 900)); // flickers
  }
}
