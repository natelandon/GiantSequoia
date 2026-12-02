import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { loft, curve1 } from './animals.js';

// ---------------------------------------------------------------------------
// Size references at true scale: a park visitor (1.8 m) and a school bus
// (12 m). Each is a THREE.Group subclass that builds itself; materials are
// shared through small factories so nothing is duplicated.
// ---------------------------------------------------------------------------

const _c = new THREE.Color();
const srgb = (hex) => _c.set(hex).clone();
const standard = (hex, roughness = 0.8, extra = {}) => new THREE.MeshStandardMaterial({ color: srgb(hex), roughness, ...extra });

/**
 * Collapse a built group into one mesh per material (dozens of parts become a
 * handful of draw calls). Parts are baked with their transforms.
 */
function mergeByMaterial(group) {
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
function solid(geometry, material) {
  const m = new THREE.Mesh(geometry, material);
  m.castShadow = m.receiveShadow = true;
  return m;
}

/**
 * Loft between two points with a radius profile (limbs). `profile` maps
 * t (0 at `from`, 1 at `to`) to [half-width, half-depth].
 */
function limb(from, to, profile, rows = 16, radial = 14) {
  const mid = from.clone().lerp(to, 0.5);
  const l = loft({ spine: [from, mid, to], rows, radial, radius: profile });
  return l.geometry;
}

// ===========================================================================
// Park visitor: ~1.8 m adult in hiking clothes, standing relaxed, looking up.
// Proportions follow standard figure measurements (head ≈ 1/7.5 of height).
// ===========================================================================
export class Person extends THREE.Group {
  constructor({ height = 1.8 } = {}) {
    super();
    this.name = 'Person';
    const s = height / 1.8;
    const skin = standard('#c99372', 0.6);
    const shirt = standard('#c9542b', 0.85); // rust fleece jacket
    const pants = standard('#3d4a5c', 0.9); // hiking pants
    const boots = standard('#4a3627', 0.7);
    const hair = standard('#3b2a1e', 0.75);
    const pack = standard('#2f5d50', 0.75);
    const eyeMat = standard('#1d1712', 0.3);

    // Legs: thigh -> knee -> calf -> ankle, slightly apart.
    for (const side of [-1, 1]) {
      const leg = limb(new THREE.Vector3(side * 0.095, 0.95, 0), new THREE.Vector3(side * 0.11, 0.09, 0.01), (t) => {
        const r = curve1([[0, 0.085], [0.25, 0.072], [0.48, 0.05], [0.6, 0.055], [0.85, 0.042], [1, 0.04]])(t);
        return [r, r * 1.08];
      });
      this.add(solid(leg, pants));
      // Boot: rounded toe, chunky sole.
      const boot = solid(new RoundedBoxGeometry(0.11, 0.11, 0.28, 3, 0.04), boots);
      boot.position.set(side * 0.11, 0.055, 0.05);
      this.add(boot);
    }

    // Torso: hips -> waist -> chest -> shoulders, wider than deep.
    const torso = loft({
      spine: [new THREE.Vector3(0, 0.9, 0), new THREE.Vector3(0, 1.15, 0.005), new THREE.Vector3(0, 1.42, 0)],
      rows: 24,
      radial: 24,
      radius: (t) => {
        const w = curve1([[0, 0.17], [0.3, 0.155], [0.7, 0.19], [0.92, 0.2], [1, 0.12]])(t);
        const d = curve1([[0, 0.11], [0.3, 0.1], [0.7, 0.12], [1, 0.08]])(t);
        return [w, d];
      },
    });
    this.add(solid(torso.geometry, shirt));

    // Arms hang with a slight bend at the elbow; hands at mid-thigh.
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Vector3(side * 0.205, 1.38, 0);
      const elbow = new THREE.Vector3(side * 0.24, 1.1, 0.02);
      const wrist = new THREE.Vector3(side * 0.235, 0.86, 0.06);
      // One continuous sleeve from shoulder through elbow to wrist (no seam).
      const arm = loft({ spine: [shoulder, elbow, wrist], rows: 20, radial: 14, radius: (t) => {
        const r = curve1([[0, 0.052], [0.5, 0.043], [1, 0.032]])(t);
        return [r, r * 1.05];
      } });
      this.add(solid(arm.geometry, shirt));
      const hand = solid(new THREE.SphereGeometry(1, 12, 10), skin);
      hand.scale.set(0.035, 0.07, 0.045);
      hand.position.copy(wrist).add(new THREE.Vector3(0, -0.06, 0.005));
      this.add(hand);
    }

    // Neck and head (tilted back slightly: looking up at the tree).
    const neck = solid(new THREE.CylinderGeometry(0.05, 0.055, 0.1, 14), skin);
    neck.position.set(0, 1.47, 0);
    this.add(neck);
    const head = new THREE.Group();
    head.position.set(0, 1.6, 0.01);
    head.rotation.x = -0.25;
    const skull = solid(new THREE.SphereGeometry(1, 28, 20), skin);
    skull.scale.set(0.078, 0.11, 0.095);
    head.add(skull);
    const hairCap = solid(new THREE.SphereGeometry(1, 28, 20, 0, Math.PI * 2, 0, Math.PI * 0.55), hair);
    hairCap.scale.set(0.083, 0.115, 0.1);
    hairCap.position.set(0, 0.012, -0.012);
    head.add(hairCap);
    const nose = solid(new THREE.ConeGeometry(0.014, 0.035, 10), skin);
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, -0.005, 0.1);
    head.add(nose);
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.009, 10, 8), eyeMat);
      eye.position.set(side * 0.03, 0.018, 0.083);
      head.add(eye);
      const ear = solid(new THREE.SphereGeometry(1, 10, 8), skin);
      ear.scale.set(0.012, 0.03, 0.02);
      ear.position.set(side * 0.078, 0, -0.005);
      head.add(ear);
    }
    // Brimmed sun hat.
    const straw = standard('#b9a67a', 0.9);
    const brim = solid(new THREE.CylinderGeometry(0.17, 0.17, 0.01, 32), straw);
    brim.position.set(0, 0.075, 0);
    const crown = solid(new THREE.CylinderGeometry(0.085, 0.095, 0.08, 24), straw);
    crown.position.set(0, 0.11, 0);
    head.add(brim, crown);
    this.add(head);

    // Daypack with straps.
    const bag = solid(new RoundedBoxGeometry(0.3, 0.42, 0.16, 4, 0.06), pack);
    bag.position.set(0, 1.18, -0.17);
    this.add(bag);
    for (const side of [-1, 1]) {
      const strap = solid(new THREE.BoxGeometry(0.04, 0.5, 0.012), pack);
      strap.position.set(side * 0.11, 1.2, 0.105);
      strap.rotation.x = 0.05;
      this.add(strap);
    }
    mergeByMaterial(this);
    this.scale.setScalar(s);
  }
}

// ===========================================================================
// Conventional (Type C) school bus: ~12 m long, 2.4 m wide, 3.2 m tall, with
// an engine hood in front, a row of windows with black frames, black rub
// rails, and dual rear wheels.
// ===========================================================================
export class SchoolBus extends THREE.Group {
  constructor() {
    super();
    this.name = 'SchoolBus';
    const yellow = standard('#f2b10f', 0.45, { metalness: 0.05 });
    const black = standard('#141414', 0.6);
    const glass = standard('#1c2a33', 0.08); // dark glossy glass (Standard: faster to compile than Physical)
    const chrome = standard('#c7c9cc', 0.25, { metalness: 0.9 });
    const tire = standard('#1a1a1a', 0.95);
    const L = 9.6, W = 2.4, H = 2.35; // passenger body (the hood adds ~2 m in front)
    const floor = 0.75;

    // Body with rounded edges and a rounded roof.
    const body = solid(new RoundedBoxGeometry(L, H, W, 6, 0.22), yellow);
    body.position.set(-0.6, floor + H / 2, 0);
    this.add(body);

    // Engine hood and grille (conventional bus nose).
    const hood = solid(new RoundedBoxGeometry(1.9, 1.1, 2.1, 5, 0.18), yellow);
    hood.position.set(L / 2 - 0.6 + 0.95, floor + 0.55, 0);
    this.add(hood);
    const grille = solid(new THREE.BoxGeometry(0.04, 0.6, 1.2), black);
    grille.position.set(L / 2 - 0.6 + 1.92, floor + 0.5, 0);
    this.add(grille);
    const bumper = solid(new RoundedBoxGeometry(0.2, 0.25, 2.45, 3, 0.06), black);
    bumper.position.set(L / 2 - 0.6 + 1.98, floor - 0.05, 0);
    this.add(bumper);
    for (const z of [-0.75, 0.75]) {
      const lamp = solid(new THREE.CylinderGeometry(0.11, 0.11, 0.06, 20), chrome);
      lamp.rotation.z = Math.PI / 2;
      lamp.position.set(L / 2 - 0.6 + 1.92, floor + 0.65, z);
      this.add(lamp);
    }

    // Windshield.
    const windshield = solid(new THREE.BoxGeometry(0.05, 0.95, 2.1), glass);
    windshield.position.set(L / 2 - 0.6 + 0.01, floor + 1.75, 0);
    windshield.rotation.z = -0.12;
    this.add(windshield);

    // Side windows: a row of panes split by yellow pillars, on both sides.
    const paneGeo = new THREE.BoxGeometry(0.72, 0.62, 0.03);
    const frameGeo = new THREE.BoxGeometry(0.8, 0.7, 0.02);
    for (const side of [-1, 1]) {
      for (let k = 0; k < 10; k++) {
        const x = L / 2 - 0.6 - 1.2 - k * 0.86;
        const frame = solid(frameGeo, black);
        frame.position.set(x, floor + 1.72, side * (W / 2 + 0.005));
        const pane = solid(paneGeo, glass);
        pane.position.set(x, floor + 1.72, side * (W / 2 + 0.02));
        this.add(frame, pane);
      }
      // Black rub rails along the sides.
      for (const y of [0.55, 1.1, 1.3]) {
        const rail = solid(new THREE.BoxGeometry(L - 0.4, 0.07, 0.03), black);
        rail.position.set(-0.6, floor + y, side * (W / 2 + 0.015));
        this.add(rail);
      }
      // Mirrors on arms.
      const mirror = solid(new RoundedBoxGeometry(0.08, 0.35, 0.22, 2, 0.03), black);
      mirror.position.set(L / 2 - 0.6 + 0.4, floor + 1.9, side * (W / 2 + 0.3));
      this.add(mirror);
    }
    // Entrance door (right side, behind the windshield).
    const door = solid(new THREE.BoxGeometry(0.75, 1.9, 0.03), glass);
    door.position.set(L / 2 - 0.6 - 0.45, floor + 1.15, W / 2 + 0.02);
    this.add(door);
    // Roof "SCHOOL BUS" sign boards and warning lights.
    const warning = standard('#c0281d', 0.4, { emissive: srgb('#300') });
    for (const x of [L / 2 - 0.6 - 0.1, -L / 2 - 0.6 + 0.1]) {
      const sign = solid(new THREE.BoxGeometry(0.04, 0.28, 1.5), black);
      sign.position.set(x + (x > 0 ? 0.03 : -0.03), floor + H - 0.25, 0);
      this.add(sign);
      for (const z of [-0.95, 0.95]) {
        const light = solid(new THREE.CylinderGeometry(0.09, 0.09, 0.08, 16), warning);
        light.rotation.z = Math.PI / 2;
        light.position.set(x + (x > 0 ? 0.04 : -0.04), floor + H - 0.25, z);
        this.add(light);
      }
    }

    // Wheels: tire + chrome hub, singles in front and duals at the rear.
    const tireGeo = new THREE.CylinderGeometry(0.5, 0.5, 0.3, 28).rotateX(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.32, 20).rotateX(Math.PI / 2);
    const wheel = (x, z) => {
      const t = solid(tireGeo, tire);
      t.position.set(x, 0.5, z);
      const h = solid(hubGeo, chrome);
      h.position.set(x, 0.5, z);
      this.add(t, h);
    };
    for (const sd of [-1, 1]) {
      wheel(L / 2 - 0.6 + 0.9, sd * 1.05);
      wheel(-L / 2 + 1.6, sd * 1.05);
      wheel(-L / 2 + 1.6, sd * 0.75);
    }
    // Wheel arches (dark recesses above the wheels).
    for (const sd of [-1, 1]) {
      for (const x of [L / 2 - 0.6 + 0.9, -L / 2 + 1.6]) {
        const arch = solid(new THREE.CylinderGeometry(0.62, 0.62, 0.05, 24, 1, false, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2), black);
        arch.position.set(x, 0.55, sd * (W / 2 + 0.01));
        this.add(arch);
      }
    }
    mergeByMaterial(this);
  }
}

/** Gentle ground-contact darkening so the props sit on the forest floor. */
export function contactShadow(width, depth) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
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

