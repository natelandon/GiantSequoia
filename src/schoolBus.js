import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { curve1 } from './animalKit.js';
import { mergeByMaterial, solid, standard } from './scaleObjects.js';
import { paintContext } from './util.js';

// ---------------------------------------------------------------------------
// Conventional (Type C) school bus, 12 m long, 2.4 m wide and 3.3 m tall.
// Proportions are measured from photographs of Thomas C2 buses on Wikimedia
// Commons; width and height match the published figures for the class.
// +x is forward, +y up, +z the right (kerb) side. Units are metres.
// ---------------------------------------------------------------------------

const PAINT = '#f5a500'; // National School Bus Glossy Yellow
const HALF_W = 1.2;
const REAR_X = -5.8; // back of the side walls
const SKIRT_Y = 0.42; // bottom edge of the body
const EAVE_Y = 2.9; // where the walls meet the roof
const ROOF_RISE = 0.36;
const ROOF_POWER = 2.6; // roof cross-section: a superellipse
const FRONT_AXLE = 5.05, REAR_AXLE = -2.05;
const WHEEL_R = 0.5;
const ARCH_R = 0.6;
const WALL = 0.04; // wall thickness

/** Roof height at sideways position z. */
const roofY = (z) => EAVE_Y + ROOF_RISE * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(z) / HALF_W, ROOF_POWER)), 1 / ROOF_POWER);

/** The curved front of the cab: x at height y and sideways position s (-1..1). */
const frontX = (y, s) => 4.55 - 0.25 * Math.max(0, y - 1.8) - 0.25 * Math.pow(Math.abs(s), 4);

/**
 * Smooth surface through fn(u, v) -> [x, y, z], u and v from 0 to 1. The visible
 * side is the one du x dv points to; `flip` shows the other. `uv(u, v)` is optional.
 */
function patch(nu, nv, fn, { flip = false, uv } = {}) {
  const pos = [], uvs = [], index = [];
  for (let i = 0; i <= nu; i++) {
    for (let j = 0; j <= nv; j++) {
      pos.push(...fn(i / nu, j / nv));
      uvs.push(...(uv ? uv(i / nu, j / nv) : [0, 0]));
      if (i === nu || j === nv) continue;
      const a = i * (nv + 1) + j, b = a + nv + 1;
      if (flip) index.push(a, a + 1, b, b, a + 1, b + 1);
      else index.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Trace a rounded rectangle onto a Shape or Path. */
function roundRect(path, x0, y0, x1, y1, r) {
  path.moveTo(x0 + r, y0);
  path.lineTo(x1 - r, y0).quadraticCurveTo(x1, y0, x1, y0 + r);
  path.lineTo(x1, y1 - r).quadraticCurveTo(x1, y1, x1 - r, y1);
  path.lineTo(x0 + r, y1).quadraticCurveTo(x0, y1, x0, y1 - r);
  path.lineTo(x0, y0 + r).quadraticCurveTo(x0, y0, x0 + r, y0);
  return path;
}

const extrude = (shape, depth, extra = {}) => new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 6, ...extra });

/** Rectangular ring (window frame, door seam) in the xy plane. */
function ring([x0, y0, x1, y1], width, depth, r = 0.04) {
  const shape = roundRect(new THREE.Shape(), x0, y0, x1, y1, r);
  shape.holes.push(roundRect(new THREE.Path(), x0 + width, y0 + width, x1 - width, y1 - width, Math.max(0.005, r - width * 0.5)));
  return extrude(shape, depth, { curveSegments: 3 });
}

/** Straight round bar between two points. */
function rod(a, b, radius) {
  const from = new THREE.Vector3(...a), dir = new THREE.Vector3(...b).sub(from);
  const g = new THREE.CylinderGeometry(radius, radius, dir.length(), 8);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize()));
  return g.translate(...from.addScaledVector(dir, 0.5).toArray());
}

// --- lettering ---------------------------------------------------------------
// All signs share one texture. Its background is the body paint, so lettering
// drawn straight on the side blends in without transparency.
const SHEET = [2048, 512];
const SIGN = [0, 0, 1000, 225];
const SIDE_NAME = [0, 240, 2048, 160];
const NUMBER = [1010, 0, 160, 110];
const EXIT = [1180, 0, 480, 110];
const PLATE = [1010, 120, 220, 110];
const STOP = [1700, 0, 230, 230];

function makeSignTexture() {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = SHEET;
  const c = paintContext(canvas);
  c.fillStyle = PAINT;
  c.fillRect(0, 0, ...SHEET);
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const write = (text, [x, y, w, h], size, color = '#0c0c0c') => {
    c.font = `bold ${size}px "Arial Narrow", "Helvetica Neue", Arial, sans-serif`;
    c.fillStyle = color;
    c.fillText(text, x + w / 2, y + h * 0.53, w * 0.94);
  };
  write('SCHOOL BUS', SIGN, 190);
  write('GIANT SEQUOIA SCHOOLS', SIDE_NAME, 148);
  write('37', NUMBER, 104);
  write('EMERGENCY DOOR', EXIT, 76);
  c.fillStyle = '#e9e9e4';
  c.fillRect(...PLATE);
  write('BUS 37', PLATE, 72, '#1d3557');
  // Stop sign: red with a white border just inside the octagon's edge.
  const [x, y, w, h] = STOP;
  c.fillStyle = '#b3121d';
  c.fillRect(x, y, w, h);
  c.strokeStyle = '#f4f4f0';
  c.lineWidth = 8;
  c.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + (i * Math.PI) / 4;
    c.lineTo(x + w / 2 + Math.cos(a) * w * 0.465, y + h / 2 + Math.sin(a) * h * 0.465);
  }
  c.closePath();
  c.stroke();
  write('STOP', STOP, 84, '#f4f4f0');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Texture coordinates of (u, v) within one region of the sheet. */
const signUV = ([x, y, w, h], u, v) => [(x + u * w) / SHEET[0], 1 - (y + (1 - v) * h) / SHEET[1]];

/** Point an existing geometry's 0..1 texture coordinates at one region. */
function useSign(geometry, region) {
  const { uv } = geometry.attributes;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, ...signUV(region, uv.getX(i), uv.getY(i)));
  return geometry;
}

const signPlane = (region, width) => useSign(new THREE.PlaneGeometry(width, (width * region[3]) / region[2]), region);

// --- layout shared by the walls and the parts that fit into them ---------------
const SILL_Y = 1.98, WINDOW_TOP = 2.76;
/** The ten passenger windows on each side, as [x0, y0, x1, y1]. */
const WINDOWS = Array.from({ length: 10 }, (_, k) => [2.03 - k * 0.84, SILL_Y, 2.77 - k * 0.84, WINDOW_TOP]);
const DOOR = [2.95, 0.46, 3.75, 2.72];
const DRIVER_WINDOW = [2.95, 1.85, 3.75, 2.72];
/** Narrow panes between the door and the windscreen (x, y corners). */
const QUARTER = [[3.87, 1.75], [4.2, 1.75], [3.98, 2.7], [3.87, 2.7]];
const LOWER_QUARTER = [[3.87, 1.12], [4.2, 1.12], [4.2, 1.6], [3.87, 1.6]];
// Rear panes, as [z0, y0, z1, y1].
const REAR_WINDOWS = [[-0.42, 1.85, 0.42, 2.62], [-1.05, 1.9, -0.64, 2.6], [0.64, 1.9, 1.05, 2.6]];

export class SchoolBus extends THREE.Group {
  constructor() {
    super();
    this.name = 'SchoolBus';
    this.materials = {
      paint: standard(PAINT, 0.38),
      signs: new THREE.MeshStandardMaterial({ map: makeSignTexture(), roughness: 0.38 }),
      roof: standard('#e6e7e3', 0.5),
      black: standard('#151515', 0.55),
      under: standard('#0d0d0d', 0.95, { side: THREE.DoubleSide }),
      rubber: standard('#1b1b1b', 0.95),
      steel: standard('#2c2e30', 0.5, { metalness: 0.4 }),
      silver: standard('#c3c6c9', 0.25, { metalness: 0.9 }),
      seat: standard('#46566b', 0.8),
      red: standard('#a3130f', 0.25, { emissive: new THREE.Color('#2a0200') }),
      amber: standard('#d9730a', 0.25, { emissive: new THREE.Color('#2b1200') }),
      // Tinted, see-through panes: the seats and far windows show behind them.
      glass: standard('#0e1719', 0.06, { transparent: true, opacity: 0.5, depthWrite: false }),
    };
    this.#buildShell();
    for (const side of [-1, 1]) this.#buildSide(side);
    this.#buildCab();
    this.#buildNose();
    this.#buildRear();
    this.#buildInterior();
    this.#buildChassis();
    const { glass } = this.materials;
    mergeByMaterial(this);
    for (const mesh of this.children) if (mesh.material === glass) mesh.castShadow = false; // let light in
  }

  #put(material, geometry, x = 0, y = 0, z = 0) {
    this.add(solid(geometry.translate(x, y, z), this.materials[material]));
  }

  #box(material, w, h, d, x, y, z) {
    this.#put(material, new THREE.BoxGeometry(w, h, d), x, y, z);
  }

  /** Roof, ceiling, floor and the cab's front panels. */
  #buildShell() {
    // Even spacing around the curve keeps the tight shoulders smooth.
    const across = (u) => {
      const c = -Math.cos(u * Math.PI);
      return Math.sign(c) * Math.pow(Math.abs(c), 2 / ROOF_POWER) * HALF_W;
    };
    const roof = (from, to) => (u, v) => {
      const z = across(from + (to - from) * u), y = roofY(z);
      return [REAR_X + (frontX(y, z / HALF_W) - REAR_X) * v, y, z];
    };
    const ceiling = (u, v) => {
      const z = across(u);
      return [REAR_X + 9.6 * v, EAVE_Y - 0.06 + (roofY(z) - EAVE_Y) * 0.9, z * 0.95];
    };
    // White top for coolness; the shoulders above the windows stay yellow.
    this.#put('paint', patch(8, 1, roof(0, 0.24)));
    this.#put('roof', patch(20, 1, roof(0.24, 0.76)));
    this.#put('paint', patch(8, 1, roof(0.76, 1)));
    this.#put('roof', patch(24, 1, ceiling, { flip: true }));
    this.#box('under', 10.1, 0.06, 2.3, -0.78, 0.92, 0); // floor
    for (const x of [1.2, -3.4]) { // roof hatches
      this.#put('roof', new RoundedBoxGeometry(0.72, 0.09, 0.72, 2, 0.03), x, roofY(0) + 0.02, 0);
    }
  }

  /** A patch on the curved cab front, in metres of z and height, `lift` proud of it. */
  #onFront(material, z0, z1, y0, y1, lift = 0, region) {
    const top = typeof y1 === 'function' ? y1 : () => y1;
    this.#put(material, patch(6, 48, (u, v) => {
      // Finer steps toward the ends, where the roof's shoulders curve most.
      const z = z0 + (z1 - z0) * (region ? v : (1 - Math.cos(v * Math.PI)) / 2);
      const y = y0 + (top(z) - y0) * u;
      return [frontX(y, z / HALF_W) + lift, y, z];
    }, { uv: region && ((u, v) => signUV(region, 1 - v, u)) }));
  }

  /** One side wall with real window openings, plus everything mounted on it. */
  #buildSide(side) {
    const right = side > 0;
    const shape = new THREE.Shape();
    shape.moveTo(REAR_X, 0.72); // the tail sweeps up behind the rear wheels
    shape.lineTo(REAR_AXLE - ARCH_R - 0.25, 0.5).lineTo(REAR_AXLE - ARCH_R, 0.5);
    shape.absarc(REAR_AXLE, 0.5, ARCH_R, Math.PI, 0, true);
    shape.lineTo(REAR_AXLE + ARCH_R, SKIRT_Y).lineTo(frontX(0, 1), SKIRT_Y).lineTo(frontX(1.8, 1), 1.8);
    shape.lineTo(frontX(EAVE_Y, 1), EAVE_Y).lineTo(REAR_X, EAVE_Y);
    const panes = [...WINDOWS, right ? DOOR : DRIVER_WINDOW];
    for (const p of panes) shape.holes.push(roundRect(new THREE.Path(), ...p, 0.04));
    const quarters = right ? [QUARTER, LOWER_QUARTER] : [QUARTER];
    for (const q of quarters) shape.holes.push(new THREE.Path(q.map((p) => new THREE.Vector2(...p))));
    const wallZ = right ? HALF_W - WALL : -HALF_W;
    this.#put('paint', extrude(shape, WALL, { curveSegments: 20 }), 0, 0, wallZ);
    this.#put('roof', extrude(shape, 0.006, { curveSegments: 20 }), 0, 0, side * (HALF_W - WALL - 0.004) - 0.003); // pale lining

    // Flat parts are modelled facing +z; on the left they are turned round.
    const face = (material, geometry, out) => {
      if (!right) geometry.rotateY(Math.PI);
      this.#put(material, geometry, 0, 0, side * (HALF_W + out));
    };
    const span = ([x0, y0, x1, y1]) => (right ? [x0, y0, x1, y1] : [-x1, y0, -x0, y1]);
    const bar = (material, x0, x1, y, h, depth, out = 0) => this.#box(material, x1 - x0, h, depth, (x0 + x1) / 2, y, side * (HALF_W + out + depth / 2));
    const pane = ([x0, y0, x1, y1]) => face('glass', new THREE.PlaneGeometry(x1 - x0, y1 - y0).translate((right ? 1 : -1) * (x0 + x1) / 2, (y0 + y1) / 2, 0), -0.03);

    for (const p of right ? WINDOWS : panes) {
      pane(p);
      face('black', ring(span(p), 0.03, 0.035), -0.027);
      if (p === DRIVER_WINDOW) this.#box('black', 0.03, p[3] - p[1], 0.03, 3.36, (p[1] + p[3]) / 2, side * (HALF_W - 0.015));
      else bar('black', p[0], p[2], (p[1] + p[3]) / 2, 0.035, 0.03, -0.028); // sash rail
    }
    for (const q of quarters) {
      const outline = new THREE.Shape(q.map(([x, y]) => new THREE.Vector2(right ? x : -x, y)));
      face('glass', new THREE.ShapeGeometry(outline), -0.03);
      q.forEach((p, i) => this.#put('black', rod([...p, side * (HALF_W - 0.01)], [...q[(i + 1) % 4], side * (HALF_W - 0.01)], 0.014)));
    }

    // Black rub rails: steel strips that protect the sides.
    const railEnd = 2.86;
    const rail = (x0, x1, y, h) => bar('black', x0, x1, y, h, 0.025);
    rail(REAR_X + 0.02, railEnd, 1.87, 0.06);
    rail(REAR_X + 0.02, railEnd, 1.3, 0.1);
    rail(REAR_X + 0.02, REAR_AXLE - ARCH_R - 0.04, 0.84, 0.1);
    rail(REAR_AXLE + ARCH_R + 0.04, railEnd, 0.62, 0.1);

    // Wheel-arch lip and the dark well behind it.
    this.#put('black', new THREE.TorusGeometry(ARCH_R, 0.018, 6, 28, Math.PI), REAR_AXLE, 0.5, side * HALF_W);
    this.#put('under', new THREE.CylinderGeometry(ARCH_R, ARCH_R, 0.64, 24, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2), REAR_AXLE, 0.5, side * (HALF_W - WALL - 0.32));

    // Service hatches along the skirt, and lettering.
    const hatches = right ? [[1.6, 0.72, 2.5, 1.2], [-4.7, 0.95, -4.1, 1.2]] : [[0.4, 0.72, 1.5, 1.2], [-0.9, 0.85, -0.6, 1.15]];
    for (const h of hatches) face('black', ring(span(h), 0.014, 0.006, 0.02), 0);
    face('signs', signPlane(SIDE_NAME, 3.6).translate(right ? -1.3 : 1.3, 1.6, 0), 0.004);
    face('signs', signPlane(NUMBER, 0.26).translate(right ? 2.6 : -1.9, 1.6, 0), 0.004);
    for (const [material, x] of [['amber', 3.4], ['red', -5.6]]) this.#put(material, new RoundedBoxGeometry(0.1, 0.04, 0.03, 2, 0.012), x, 2.83, side * (HALF_W + 0.012));
    this.#put('amber', new RoundedBoxGeometry(0.12, 0.06, 0.03, 2, 0.012), -0.6, 1.42, side * (HALF_W + 0.012));

    if (right) this.#buildDoor();
    else this.#buildStopArm();
    this.#buildMirrors(side);
  }

  /** Entrance door: two tall glazed leaves in black frames. */
  #buildDoor() {
    const [x0, y0, x1, y1] = DOOR;
    const mid = (x0 + x1) / 2;
    for (const [a, b] of [[x0, mid], [mid, x1]]) {
      this.#put('black', ring([a, y0, b, y1], 0.055, 0.04, 0.03), 0, 0, HALF_W - 0.045);
      this.#box('black', b - a, 0.09, 0.035, (a + b) / 2, 1.55, HALF_W - 0.025);
      this.#put('glass', new THREE.PlaneGeometry(b - a - 0.08, y1 - y0 - 0.08), (a + b) / 2, (y0 + y1) / 2, HALF_W - 0.03);
    }
    this.#put('silver', rod([mid - 0.12, 1.2, HALF_W - 0.1], [mid - 0.12, 1.9, HALF_W - 0.1], 0.012)); // grab rail
    // Step well, seen through the lower glass.
    for (const [y, z] of [[0.5, 0.95], [0.72, 0.75]]) this.#box('steel', 0.78, 0.04, 0.4, mid, y, z);
    this.#box('under', 0.78, 0.5, 0.03, mid, 0.72, 0.55);
  }

  /** Stop sign (450 mm across), folded flat against the driver's side. */
  #buildStopArm() {
    const x = 2.5, y = 1.62, z = -HALF_W - 0.075;
    const radius = 0.225 / Math.cos(Math.PI / 8);
    this.#put('signs', useSign(new THREE.CircleGeometry(radius, 8, Math.PI / 8), STOP).rotateY(Math.PI), x, y, z);
    this.#put('silver', new THREE.CylinderGeometry(radius, radius, 0.012, 8, 1, false, Math.PI / 8).rotateX(Math.PI / 2), x, y, z + 0.008);
    this.#box('black', 0.3, 0.16, 0.05, x + 0.2, y, z + 0.045);
    for (const k of [-1, 1]) this.#put('red', new THREE.CylinderGeometry(0.03, 0.03, 0.02, 14).rotateX(Math.PI / 2), x, y + k * 0.165, z - 0.008);
  }

  /** Rear-view mirror on the cab, and the oval cross-view mirror above the wing. */
  #buildMirrors(side) {
    const z = side * 1.48;
    this.#put('black', new RoundedBoxGeometry(0.12, 0.46, 0.24, 3, 0.05), 4.55, 2.22, z);
    this.#put('silver', new THREE.PlaneGeometry(0.19, 0.4).rotateY(-Math.PI / 2), 4.486, 2.22, z);
    this.#put('black', rod([4.05, 2.66, side * 1.17], [4.55, 2.6, z], 0.016));
    this.#put('black', rod([4.55, 2.62, z], [4.55, 1.95, z], 0.014));
    this.#put('black', rod([4.24, 1.86, side * 1.17], [4.55, 1.97, z], 0.014));
    const eye = [5.5, 2.02, side * 0.98];
    this.#put('black', new THREE.SphereGeometry(1, 20, 14).scale(0.07, 0.13, 0.17), ...eye);
    this.#put('silver', new THREE.SphereGeometry(1, 20, 14).scale(0.05, 0.115, 0.155), eye[0] - 0.026, eye[1], eye[2]);
    for (const foot of [[5.3, 1.38, side * 0.86], [5.62, 1.25, side * 0.86], [5.5, 1.36, side * 0.7]]) this.#put('black', rod(eye, foot, 0.011));
  }

  /** Windscreen, wipers, and the header with its sign and eight-way lamps. */
  #buildCab() {
    const base = 1.8, top = 2.74;
    this.#onFront('paint', -HALF_W, HALF_W, SKIRT_Y, base);
    for (const k of [-1, 1]) this.#onFront('paint', k > 0 ? 1.1 : -HALF_W, k > 0 ? HALF_W : -1.1, base, top);
    this.#onFront('glass', -1.1, 1.1, base, top, -0.01);
    this.#onFront('black', -1.1, 1.1, base - 0.02, base + 0.04, 0.012);
    for (const k of [-1, 1]) this.#onFront('black', k > 0 ? 1.075 : -1.115, k > 0 ? 1.115 : -1.075, base, top, 0.008);
    this.#onFront('black', -HALF_W, HALF_W, top, roofY, 0.002);
    this.#onFront('signs', -0.6, 0.6, 2.82, 3.09, 0.02, SIGN);
    this.#lamps((material, z, half) => this.#onFront(material, z - half, z + half, 2.83, 3.02, 0.022));
    for (const z of [-0.18, 0, 0.18]) this.#put('amber', new RoundedBoxGeometry(0.07, 0.04, 0.1, 2, 0.015), 4.12, roofY(z) + 0.012, z);
    for (const z of [-0.95, 0.1]) {
      const at = (y, dz) => [frontX(y, (z + dz) / HALF_W) + 0.025, y, z + dz];
      this.#put('black', rod(at(1.83, 0), at(2.0, 0.42), 0.008));
      this.#put('black', rod(at(1.87, 0.1), at(2.12, 0.74), 0.011));
    }
  }

  /** Warning lamps either side of a sign: amber inboard, red outboard. */
  #lamps(place) {
    for (const k of [-1, 1]) {
      place('amber', k * 0.74, 0.085);
      place('red', k * 0.94, 0.085);
    }
  }

  /** Hood, wings, grille, headlamps and bumper. */
  #buildNose() {
    // Hood: a centre-line profile swept across, folding down at the sides.
    const line = new THREE.CatmullRomCurve3([[4.4, 1.83], [4.9, 1.77], [5.4, 1.64], [5.74, 1.49], [5.87, 1.36], [5.9, 1.18], [5.9, 0.8]].map(([x, y]) => new THREE.Vector3(x, y, 0)));
    const halfWidth = curve1([[0, 1.0], [0.5, 0.88], [1, 0.76]]);
    this.#put('paint', patch(44, 36, (u, v) => {
      const p = line.getPoint(v);
      const s = u * 2 - 1, a = Math.abs(s);
      const w = Math.min(1, a / 0.72); // across the top, then down the side
      const hw = halfWidth(v);
      const round = 0.09;
      const down = Math.max(0, (a - 0.72) / 0.28);
      const z = Math.sign(s) * (w < 1 ? (hw - round) * w : hw - round + round * Math.sin(Math.min(1, down * 4) * Math.PI / 2));
      const corner = w < 1 ? 0 : round * (1 - Math.cos(Math.min(1, down * 4) * Math.PI / 2));
      const y = p.y - 0.05 * w * w - corner;
      return [p.x - 0.14 * Math.pow(Math.abs(z) / 0.76, 3) * v * v, down > 0.25 ? y + (Math.min(y, 0.8) - y) * ((down - 0.25) / 0.75) : y, z];
    }));

    // Wings wrap round the front wheels, highest where they meet the hood.
    const section = new THREE.CatmullRomCurve3([[1.17, 0.6], [1.2, 0.62], [1.2, 0.7], [1.15, 0.79], [1.0, 0.855], [0.82, 0.885], [0.62, 0.9]].map(([z, r]) => new THREE.Vector3(z, r, 0)));
    const wing = (side, lift = 0) => (w, phi) => {
      const { x: z, y: r } = section.getPoint(w);
      const a = 0.3 + phi * (Math.PI - 0.25); // the bumper covers the front end
      return [FRONT_AXLE + (r + lift) * Math.cos(a), WHEEL_R + 0.02 + (r + lift) * Math.sin(a), side * z];
    };
    for (const side of [-1, 1]) {
      const flip = side < 0;
      const shape = wing(side), raised = wing(side, 0.012);
      const part = (material, w0, w1, p0, p1, fn) => this.#put(material, patch(10, 10, (u, v) => fn(w0 + (w1 - w0) * u, p0 + (p1 - p0) * v), { flip }));
      this.#put('paint', patch(20, 32, shape, { flip }));
      part('black', 0.42, 0.79, 0.064, 0.221, wing(side, 0.006)); // headlamp surround
      part('silver', 0.52, 0.77, 0.076, 0.209, raised);
      part('amber', 0.44, 0.51, 0.076, 0.209, raised);
      this.#put('amber', new RoundedBoxGeometry(0.1, 0.07, 0.05, 2, 0.015), FRONT_AXLE - 0.25, 1.24, side * 1.17);
      this.#put('under', new THREE.CylinderGeometry(0.6, 0.6, 0.55, 24, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2), FRONT_AXLE, 0.52, side * 0.9);
    }
    this.#box('under', 1.4, 0.55, 1.25, 5.1, 0.72, 0); // engine bay

    // Grille: silver surround and bars over a dark opening.
    const facing = (geometry) => geometry.rotateY(Math.PI / 2);
    this.#put('silver', facing(ring([-0.58, 0.86, 0.58, 1.31], 0.045, 0.14, 0.09)), 5.79);
    this.#box('under', 0.05, 0.4, 1.1, 5.89, 1.085, 0);
    for (let k = 0; k < 6; k++) this.#box('silver', 0.02, 0.026, 1.09, 5.922, 0.935 + k * 0.06, 0);
    for (const z of [-0.27, 0, 0.27]) this.#box('silver', 0.016, 0.38, 0.018, 5.916, 1.085, z);

    // Bumper with swept-back ends, number plate and the crossing gate.
    const plan = new THREE.Shape();
    plan.moveTo(-1.2, 5.6).quadraticCurveTo(-1.2, 5.88, -0.85, 5.95).lineTo(-0.4, 6).lineTo(0.4, 6);
    plan.lineTo(0.85, 5.95).quadraticCurveTo(1.2, 5.88, 1.2, 5.6).lineTo(1.12, 5.6).lineTo(0.8, 5.82).lineTo(-0.8, 5.82).lineTo(-1.12, 5.6);
    // The plan is drawn as (z, x); turn it flat and stand it up to bumper height.
    const bumper = extrude(plan, 0.34).applyMatrix4(new THREE.Matrix4().set(0, 1, 0, 0, 0, 0, 1, 0.44, 1, 0, 0, 0, 0, 0, 0, 1));
    this.#put('black', bumper);
    this.#put('signs', facing(signPlane(PLATE, 0.3)), 6.006, 0.62, 0);
    this.#put('paint', rod([5.97, 0.81, 0.95], [5.97, 0.81, -0.75], 0.02));
  }

  /** Back wall with the emergency door, lamps and bumper. */
  #buildRear() {
    const inset = 0.04;
    const outline = (y0) => {
      const s = new THREE.Shape();
      s.moveTo(-HALF_W + inset, y0).lineTo(HALF_W - inset, y0);
      for (let i = 0; i <= 28; i++) {
        const z = (HALF_W - inset) * Math.cos((i / 28) * Math.PI);
        s.lineTo(z, Math.max(y0, roofY(z / (1 - inset / HALF_W)) - inset));
      }
      return s;
    };
    const facing = (geometry) => geometry.rotateY(-Math.PI / 2); // +z becomes -x, x becomes z
    const wall = outline(0.76);
    for (const p of REAR_WINDOWS) wall.holes.push(roundRect(new THREE.Path(), ...p, 0.06));
    this.#put('paint', facing(extrude(wall, 0.04, { bevelEnabled: true, bevelThickness: inset, bevelSize: inset, bevelSegments: 3 })), REAR_X);
    const back = REAR_X - 0.08; // outer face
    for (const [z0, y0, z1, y1] of REAR_WINDOWS) {
      this.#put('glass', facing(new THREE.PlaneGeometry(z1 - z0, y1 - y0)), back + 0.03, (y0 + y1) / 2, (z0 + z1) / 2);
      this.#put('black', facing(ring([z0 - 0.02, y0 - 0.02, z1 + 0.02, y1 + 0.02], 0.045, 0.012, 0.07)), back);
    }
    this.#put('black', facing(ring([-0.53, 0.82, 0.53, 2.74], 0.012, 0.005)), back); // door seam
    for (const y of [1.15, 1.75, 2.45]) this.#box('steel', 0.03, 0.12, 0.07, back - 0.01, y, 0.55);
    this.#put('black', rod([back - 0.04, 1.5, -0.42], [back - 0.04, 1.5, -0.24], 0.015)); // handle
    this.#box('black', 0.04, 0.06, 0.05, back - 0.02, 1.5, -0.42);

    this.#put('black', facing(extrude(outline(2.77), 0.006)), back);
    this.#put('signs', facing(signPlane(SIGN, 1.2)), back - 0.012, 2.955, 0);
    this.#lamps((material, z, half) => this.#put(material, new RoundedBoxGeometry(0.04, 0.18, half * 2, 2, 0.015), back - 0.015, 2.92, z));
    for (const z of [-0.18, 0, 0.18]) this.#put('red', new RoundedBoxGeometry(0.07, 0.04, 0.1, 2, 0.015), REAR_X + 0.03, roofY(z) + 0.012, z);
    this.#put('signs', facing(signPlane(EXIT, 0.66)), back - 0.006, 1.72, 0);

    for (const k of [-1, 1]) { // tail lamps: brake, turn and reversing in a black housing
      this.#box('black', 0.02, 0.2, 0.5, back - 0.008, 1.5, k * 0.86);
      for (const [material, dz, w] of [['red', 0.14, 0.17], ['amber', -0.04, 0.15], ['silver', -0.18, 0.09]]) {
        this.#put(material, new RoundedBoxGeometry(0.03, 0.15, w, 2, 0.012), back - 0.02, 1.5, k * (0.86 + dz));
      }
      this.#put('red', new THREE.CylinderGeometry(0.045, 0.045, 0.015, 18).rotateZ(Math.PI / 2), back - 0.008, 1.12, k * 0.98);
      this.#box('rubber', 0.015, 0.5, 0.6, REAR_AXLE - 0.72, 0.42, k * 0.88); // mud flap
    }
    this.#put('black', new RoundedBoxGeometry(0.14, 0.26, 2.36, 3, 0.04), -5.93, 0.68, 0);
    this.#put('signs', facing(signPlane(PLATE, 0.3)), back - 0.006, 1.0, -0.73);
  }

  /** Bench seats and the driver's position, visible through the glass. */
  #buildInterior() {
    for (let k = 0; k < 11; k++) {
      const x = 2.1 - k * 0.72;
      for (const side of [-1, 1]) {
        this.#put('seat', new THREE.BoxGeometry(0.1, 0.72, 0.92).rotateZ(0.12), x, 1.88, side * 0.68);
        this.#box('seat', 0.42, 0.12, 0.92, x + 0.22, 1.5, side * 0.68);
      }
    }
    this.#box('black', 0.32, 0.5, 2.1, 4.12, 1.52, 0); // dashboard
    this.#put('black', new THREE.TorusGeometry(0.22, 0.016, 8, 28).rotateY(Math.PI / 2).rotateZ(0.6), 3.84, 1.86, -0.6); // steering wheel
    this.#put('black', new THREE.BoxGeometry(0.12, 0.85, 0.5).rotateZ(0.12), 3.18, 1.78, -0.6);
    this.#box('black', 0.45, 0.14, 0.5, 3.4, 1.4, -0.6);
  }

  /** Frame, axles, tank and wheels (single in front, dual behind). */
  #buildChassis() {
    for (const z of [-0.43, 0.43]) this.#box('under', 11, 0.22, 0.08, 0.1, 0.72, z);
    this.#box('under', 1.1, 0.34, 0.6, 0.95, 0.56, -0.8);
    this.#box('under', 0.9, 0.34, 0.6, 2.05, 0.56, 0.8);
    for (const x of [FRONT_AXLE, REAR_AXLE]) this.#put('under', rod([x, WHEEL_R, -1], [x, WHEEL_R, 1], 0.07));
    this.#put('under', new THREE.SphereGeometry(0.2, 14, 10), REAR_AXLE, WHEEL_R, 0);
    this.#put('steel', rod([-2.9, 0.52, -0.62], [-5.9, 0.6, -0.62], 0.05)); // tailpipe
    for (const side of [-1, 1]) {
      this.#buildWheel(FRONT_AXLE, side, 1.03, 0.09);
      this.#buildWheel(REAR_AXLE, side, 1.03, -0.05); // outer dual: deeply dished
      this.#buildWheel(REAR_AXLE, side, 0.71, null);
    }
  }

  /** `dish` is how far the wheel disc sits outboard of the tyre's centre. */
  #buildWheel(x, side, z, dish) {
    const place = (material, geometry) => this.#put(material, side > 0 ? geometry : geometry.rotateY(Math.PI), x, WHEEL_R, side * z);
    const lathe = (points, n) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), n).rotateX(Math.PI / 2);
    const tread = [-0.06, -0.02, 0.02, 0.06].flatMap((y) => [[WHEEL_R, y - 0.007], [WHEEL_R - 0.014, y - 0.004], [WHEEL_R - 0.014, y + 0.004], [WHEEL_R, y + 0.007]]);
    place('rubber', lathe([[0.285, -0.12], [0.33, -0.14], [0.42, -0.142], [0.475, -0.125], [WHEEL_R - 0.004, -0.1], ...tread, [WHEEL_R - 0.004, 0.1], [0.475, 0.125], [0.42, 0.142], [0.33, 0.14], [0.285, 0.12]], 44));
    if (dish === null) return;
    place('steel', lathe([[0.3, 0.125], [0.285, 0.135], [0.272, 0.12], [0.262, dish], [0.165, dish], [0.15, dish + 0.02], [0.115, dish + 0.02], [0.105, dish + 0.1], [0.07, dish + 0.115], [0, dish + 0.115]], 36));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      place('under', new THREE.CircleGeometry(0.03, 14).translate(Math.cos(a) * 0.215, Math.sin(a) * 0.215, dish + 0.003));
    }
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      place('silver', new THREE.CylinderGeometry(0.012, 0.012, 0.03, 6).rotateX(Math.PI / 2).translate(Math.cos(a) * 0.133, Math.sin(a) * 0.133, dish + 0.034));
    }
  }
}
