import * as THREE from 'three';
import { trunkSurfacePoint } from './tree.js';
import { Squirrel, Woodpecker, Beetle, Raven } from './animals.js';
import { mulberry32, lerp, easeSmooth as ease } from './util.js';

// ---------------------------------------------------------------------------
// Animated wildlife tied to the sequoia's life cycle. Animals are built from
// simple shapes at true size (the beetle is enlarged so it can be seen) and
// move along paths computed on the exact bark surface (trunkSurface).
//
// Each behaviour class owns one animal (or flock) and has the same interface:
//   update(dt, t, daylight)  move it for simulation time t (s)
//   focusFrame()             camera framing { target, offset, still? }
// ---------------------------------------------------------------------------

const FUR_LOD_DISTANCE = 14; // beyond this, draw only the squirrel's skin layer
const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

/** Time within a repeating loop of `period` seconds (also for negative t). */
const loopTime = (t, period) => ((t % period) + period) % period;

/** Orient `obj` so its +z points along `forward` and +y along `up` (both normalised). */
function orient(obj, forward, up) {
  const x = new THREE.Vector3().crossVectors(up, forward).normalize();
  const y = new THREE.Vector3().crossVectors(forward, x).normalize();
  obj.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, forward));
}

/** Outward surface normal (horizontal approximation) of the trunk at (th, y). */
function trunkNormal(th, y) {
  const e = 0.01;
  const a = trunkSurfacePoint(th - e, y), b = trunkSurfacePoint(th + e, y);
  const tangent = b.sub(a).normalize();
  return new THREE.Vector3().crossVectors(tangent, UP).normalize().negate();
}

/** Horizontal unit tangent around the trunk at angle th (direction of increasing th). */
const aroundTrunk = (th) => new THREE.Vector3(-Math.sin(th), 0, Math.cos(th));

/** Horizontal unit vector from the trunk's axis out toward point p. */
const outFromAxis = (p) => new THREE.Vector3(p.x, 0, p.z).normalize();

/**
 * A small pool of cones that fall from where they are dropped, drift clear of
 * the trunk, tumble, land and disappear after a while.
 */
class FallingCones {
  #items;
  #next = 0;

  /** @param {THREE.Object3D} parent @param {THREE.Mesh} template  cone mesh whose geometry and material are shared */
  constructor(parent, template, count = 6) {
    this.#items = Array.from({ length: count }, () => {
      const mesh = new THREE.Mesh(template.geometry, template.material);
      mesh.visible = false;
      parent.add(mesh);
      return { mesh, v: 0, landed: 0, out: new THREE.Vector3() };
    });
  }

  /** Release the next cone at `position`, drifting horizontally with `drift` (m/s). */
  drop(position, drift) {
    const c = this.#items[this.#next++ % this.#items.length];
    c.mesh.position.copy(position);
    c.out.copy(drift);
    c.mesh.visible = true;
    c.v = 0;
    c.landed = 0;
  }

  update(dt) {
    for (const c of this.#items) {
      if (!c.mesh.visible) continue;
      if (c.mesh.position.y > 0.03) {
        c.v = Math.min(c.v + 9.8 * dt, 18);
        c.mesh.position.y = Math.max(0.03, c.mesh.position.y - c.v * dt);
        c.mesh.position.addScaledVector(c.out, dt); // drifts clear of the trunk as it falls
        c.mesh.rotation.x += dt * 7;
      } else if ((c.landed += dt) > 25) c.mesh.visible = false;
    }
  }
}

/**
 * The squirrel's path up the tree and out along one real limb of the crown.
 * Douglas squirrels harvest cones where they grow, at the branch tips, so the
 * route is: run across the ground, climb the trunk to the limb, run out along
 * the top of the limb to its foliage, cut cones there, then come back and run
 * down the trunk head-first.
 */
class SquirrelRoute {
  static FACING = Math.PI / 2 + 0.55; // side of the trunk facing the default views
  static OUT_TO = 0.8; // how far along the limb (0 = trunk, 1 = tip) the cones are cut
  // Timeline (s): ground, climb, out along the limb, feed, back, descend.
  static T = { climb: 8, out: 40, perch: 48, back: 62, descend: 70, loop: 100 };

  constructor(limbs) {
    const facing = SquirrelRoute.FACING;
    const off = (az) => Math.abs(Math.atan2(Math.sin(az - facing), Math.cos(az - facing)));
    // The lowest limbs, choosing the one closest to the visitor's side of the tree.
    const low = [...limbs].sort((a, b) => a.y - b.y).slice(0, 8);
    this.limb = low.reduce((best, l) => (off(l.az) < off(best.az) ? l : best), low[0]);
    // Where the limb emerges from the bark: the first point outside the trunk.
    const { curve } = this.limb;
    this.u0 = 0;
    for (let u = 0; u <= 0.5; u += 0.01) {
      const c = curve.getPointAt(u);
      if (Math.hypot(c.x, c.z) > trunkSurfaceRadius(this.limb.az, c.y) + 0.05) {
        this.u0 = u;
        break;
      }
    }
    this.theta = this.limb.az;
    this.junction = this.onLimb(this.u0).pos;
  }

  /** Limb radius at u (matches the tapered tube the limb is built from). */
  radius(u) {
    const r0 = this.limb.rb;
    return lerp(r0, r0 * 0.12, Math.pow(u, 0.8));
  }

  /** Position on top of the limb at u, with the body's up and the limb's forward tangent. */
  onLimb(u) {
    const { curve } = this.limb;
    const tangent = curve.getTangentAt(u);
    const up = UP.clone().addScaledVector(tangent, -tangent.y).normalize();
    const pos = curve.getPointAt(u).addScaledVector(up, this.radius(u) + 0.04);
    return { pos, up, tangent };
  }

  /** Position, heading, body-up and activity at time t (s) within the loop. */
  pose(t) {
    const T = SquirrelRoute.T;
    const th = this.theta;
    const top = this.junction.y;
    const pos = new THREE.Vector3(), fwd = new THREE.Vector3(), up = UP.clone();
    let state;
    if (t < T.climb) {
      // Forage across the duff toward the trunk foot below the limb.
      state = 'ground';
      const u = t / T.climb;
      const start = trunkSurfacePoint(th + 0.5, 0, 7);
      const end = trunkSurfacePoint(th, 0.2, 0.12);
      pos.lerpVectors(start, end, ease(u));
      pos.y = Math.abs(Math.sin(u * 30)) * 0.03; // bounding run
      fwd.subVectors(end, start).setY(0).normalize();
    } else if (t < T.out) {
      state = 'climb';
      const y = lerp(0.3, top, ease((t - T.climb) / (T.out - T.climb)));
      pos.copy(trunkSurfacePoint(th, y, 0.06));
      up.copy(trunkNormal(th, y));
      fwd.copy(UP);
    } else if (t < T.perch || (t >= T.back && t < T.descend)) {
      // Out along the top of the limb, then back.
      state = 'ground';
      const going = t < T.perch;
      const k = going ? (t - T.out) / (T.perch - T.out) : 1 - (t - T.back) / (T.descend - T.back);
      const l = this.onLimb(lerp(this.u0, SquirrelRoute.OUT_TO, ease(k)));
      pos.copy(l.pos);
      up.copy(l.up);
      fwd.copy(l.tangent).multiplyScalar(going ? 1 : -1);
    } else if (t < T.back) {
      // Feeding among the foliage at the branch tip, facing out along the limb.
      state = 'perch';
      const l = this.onLimb(SquirrelRoute.OUT_TO);
      pos.copy(l.pos);
      up.copy(l.up);
      fwd.copy(l.tangent);
    } else {
      state = 'descend';
      const y = lerp(top, 0.3, ease((t - T.descend) / (T.loop - T.descend)));
      pos.copy(trunkSurfacePoint(th, y, 0.06));
      up.copy(trunkNormal(th, y));
      fwd.copy(DOWN); // squirrels run down head-first
    }
    fwd.addScaledVector(up, -fwd.dot(up)).normalize(); // keep forward perpendicular to up
    return { pos, fwd, up, state };
  }
}

/** Trunk surface radius at azimuth th and height y (distance from the axis). */
function trunkSurfaceRadius(th, y) {
  const p = trunkSurfacePoint(th, y);
  return Math.hypot(p.x, p.z);
}

/**
 * Squirrel: forages, climbs to a limb, runs out to the branch tip and cuts
 * cones that drop to the forest floor (FallingCones), then comes back down.
 */
class SquirrelBehaviour {
  /** @type {Squirrel} */
  animal = new Squirrel();
  #camera;
  #cones;
  #route;
  #lastDropPhase = -1;
  #onLimb = false;

  constructor(parent, camera, limbs) {
    this.#camera = camera;
    this.#route = new SquirrelRoute(limbs);
    parent.add(this.animal);
    this.#cones = new FallingCones(parent, this.animal.heldCone);
  }

  update(dt, t, daylight) {
    const sq = this.animal;
    const active = daylight > 0.2; // diurnal: rests at night
    sq.visible = active;
    const T = SquirrelRoute.T;
    const st = loopTime(t, T.loop);
    const sp = this.#route.pose(st);
    this.#onLimb = st >= T.out && st < T.descend;
    sq.position.copy(sp.pos);
    orient(sq, sp.fwd, sp.up);
    sq.animate(t, sp.state, active);
    // Fur shells only when close enough to see them.
    sq.setFurDetail(this.#camera.position.distanceTo(sq.position) < FUR_LOD_DISTANCE);
    // Cut and drop three cones while feeding at the branch tip. They fall from
    // the forepaws, clear of the limb, and drift a little away from the tree.
    const dropPhase = sp.state === 'perch' ? Math.floor((st - T.perch) / 4.5) : -1;
    if (active && dropPhase >= 0 && dropPhase !== this.#lastDropPhase) {
      const from = sp.pos.clone().addScaledVector(sp.fwd, 0.15).addScaledVector(sp.up, 0.05);
      this.#cones.drop(from, outFromAxis(from).multiplyScalar(0.4));
    }
    this.#lastDropPhase = dropPhase;
    this.#cones.update(dt);
  }

  focusFrame() {
    // On the trunk: ~2.5 m out on the open side, a little to one side so it
    // is seen in profile. On the limb: from above and to the side of the limb,
    // outside the foliage, looking down at the squirrel on the branch.
    // Recomputed every frame, so it stays right whatever the squirrel is doing.
    const p = this.animal.position.clone();
    const out = outFromAxis(p);
    const side = new THREE.Vector3(-out.z, 0, out.x);
    if (this.#onLimb) {
      return { target: p, offset: side.multiplyScalar(2.2).addScaledVector(out, 0.8).add(new THREE.Vector3(0, 2.6, 0)) };
    }
    return { target: p, offset: out.multiplyScalar(2.1).addScaledVector(side, 1.0).add(new THREE.Vector3(0, 0.55, 0)) };
  }
}

/** Woodpecker: hitch up the bark in short hops, pecking between hops. */
class WoodpeckerBehaviour {
  static THETA = Math.PI / 2 - 0.45;
  static LOOP = 42; // s
  static CLIMB = 36; // s of climbing before swooping back down
  static HOP = 2.4; // s between hops

  /** @type {Woodpecker} */
  animal = new Woodpecker();

  constructor(parent) {
    parent.add(this.animal);
  }

  /** Position, heading, body-up and whether it is pecking at time t (s) within the loop. */
  static pose(t) {
    const { THETA, CLIMB, HOP } = WoodpeckerBehaviour;
    const climbT = Math.min(t, CLIMB);
    const inCycle = climbT % HOP;
    const hops = Math.floor(climbT / HOP);
    const inHop = inCycle < 0.25 ? ease(inCycle / 0.25) : 1;
    let y = 9 + (hops + inHop - 1) * 0.22;
    let out = 0.07;
    const th = THETA + Math.sin(hops * 1.7) * 0.05;
    if (t > CLIMB) {
      // Swoop back down to start again.
      const u = ease((t - CLIMB) / 6);
      y = lerp(y, 9, u);
      out += Math.sin(u * Math.PI) * 2.5;
    }
    const pos = trunkSurfacePoint(th, y, out);
    const up = trunkNormal(th, y);
    const fwd = UP.clone().addScaledVector(up, -up.y).normalize();
    const pecking = t < CLIMB && inCycle > 0.6 && inCycle < 2.0;
    return { pos, fwd, up, pecking };
  }

  update(dt, t, daylight) {
    const wp = this.animal;
    wp.visible = daylight > 0.2; // diurnal: rests at night
    const pose = WoodpeckerBehaviour.pose(loopTime(t, WoodpeckerBehaviour.LOOP));
    wp.position.copy(pose.pos);
    orient(wp, pose.fwd, pose.up);
    wp.animate(t, pose.pecking); // drum into the bark
  }

  focusFrame() {
    const { THETA } = WoodpeckerBehaviour;
    const p = this.animal.position.clone();
    const n = trunkNormal(THETA, p.y);
    // View from the side and slightly out, so the bird is seen in profile against the bark.
    return { target: p, offset: n.multiplyScalar(0.9).addScaledVector(aroundTrunk(THETA), 0.8).add(new THREE.Vector3(0, 0.15, 0)) };
  }
}

/**
 * Beetle: a slow wander around the top of one of the real, true-size fallen
 * cones next to the person. It walks on the cone's real surface: each frame,
 * cast a ray straight down onto the cone at the next point of the path, stand
 * on the hit point, and tilt the beetle to the surface normal.
 */
class BeetleBehaviour {
  /** @type {Beetle} */
  animal = new Beetle();
  #cone;
  #coneCentre;
  #ray = new THREE.Raycaster();
  #here = { pos: new THREE.Vector3(), normal: new THREE.Vector3(0, 1, 0) };
  #ahead = { pos: new THREE.Vector3(), normal: new THREE.Vector3() };
  #from = new THREE.Vector3();
  #fwd = new THREE.Vector3();

  /** @param {THREE.Object3D} parent @param {THREE.Mesh} cone  the fallen cone to walk on */
  constructor(parent, cone) {
    this.#cone = cone;
    this.#coneCentre = cone.position.clone();
    parent.add(this.animal);
  }

  /** Surface point and normal on the cone below path angle `angle`; false if the ray misses. */
  #surfaceAt(angle, out) {
    const c = this.#coneCentre;
    this.#from.set(c.x + Math.cos(angle) * 0.011, c.y + 0.2, c.z + Math.sin(angle) * 0.011);
    this.#ray.set(this.#from, DOWN);
    const hit = this.#ray.intersectObject(this.#cone, false)[0];
    if (!hit) return false;
    out.pos.copy(hit.point);
    out.normal.copy(hit.face.normal).transformDirection(this.#cone.matrixWorld);
    return true;
  }

  update(dt, t) {
    const a = t * 0.35;
    this.#cone.updateMatrixWorld();
    if (this.#surfaceAt(a, this.#here)) {
      const { pos, normal: up } = this.#here;
      // Heading: toward the next point on the path, kept tangent to the surface.
      this.#surfaceAt(a + 0.15, this.#ahead);
      const toAhead = this.#fwd.subVectors(this.#ahead.pos, pos);
      toAhead.addScaledVector(up, -toAhead.dot(up)).normalize();
      this.animal.position.copy(pos).addScaledVector(up, 0.0012); // legs on the scales
      orient(this.animal, this.#fwd, up);
    }
    this.animal.animate(t); // antennae feel around
  }

  focusFrame() {
    // Frame the whole cone and keep the camera still: the beetle walks around inside the shot.
    return { target: this.#coneCentre.clone().add(new THREE.Vector3(0, 0.02, 0)), offset: new THREE.Vector3(0.07, 0.09, 0.085), still: true };
  }
}

/** Ravens soaring in circles above the 84 m treetop, silhouetted against the sky. */
class RavenFlock {
  #birds;

  /** @param {THREE.Object3D} parent @param {() => number} rng */
  constructor(parent, rng, count = 5) {
    this.#birds = Array.from({ length: count }, (_, i) => {
      const raven = new Raven();
      parent.add(raven);
      return { raven, r: 38 + rng() * 22, h: 94 + rng() * 14, speed: 0.12 + rng() * 0.06, phase: rng() * 6.28, dir: i % 2 ? 1 : -1 };
    });
  }

  /** The bird the camera follows. */
  get leader() {
    return this.#birds[0].raven;
  }

  update(dt, t, daylight) {
    for (const b of this.#birds) {
      b.raven.visible = daylight > 0.35;
      const ang = t * b.speed * b.dir + b.phase;
      b.raven.position.set(Math.cos(ang) * b.r, b.h + Math.sin(t * 0.4 + b.phase) * 3, Math.sin(ang) * b.r);
      b.raven.rotation.set(0, -ang - (b.dir > 0 ? 0 : Math.PI), b.dir * -0.3);
      // Mostly soaring on outstretched wings, with an occasional burst of flaps.
      b.raven.animate(Math.sin(t * 5 + b.phase) * (Math.sin(t * 0.35 + b.phase) > 0.75 ? 0.35 : 0.03));
    }
  }

  focusFrame() {
    // Follow the leader from below and outside its circle: mostly below the
    // bird, so its wings and tail show as a silhouette against the sky.
    const p = this.leader.position.clone();
    return { target: p, offset: outFromAxis(p).multiplyScalar(2.5).add(new THREE.Vector3(0, -6.5, 0)) };
  }
}

/**
 * Add the wildlife to `scene`.
 * @returns {{ update(dt: number, elapsed: number): void, focus(name: string): ({ target: THREE.Vector3, offset: THREE.Vector3, still?: boolean } | null), animals: object, setDaylight(d: number): void }}
 */
export function createWildlife({ scene, camera, beetleCone, limbs }) {
  const root = new THREE.Group();
  scene.add(root);
  const squirrel = new SquirrelBehaviour(root, camera, limbs);
  const woodpecker = new WoodpeckerBehaviour(root);
  const beetle = new BeetleBehaviour(root, beetleCone);
  const ravens = new RavenFlock(root, mulberry32(55));
  /** Behaviours by the ids used in "find" links. */
  const behaviours = new Map([['squirrel', squirrel], ['woodpecker', woodpecker], ['beetle', beetle], ['raven', ravens]]);
  let daylight = 1;

  return {
    update(dt, elapsed) {
      for (const b of behaviours.values()) b.update(dt, elapsed, daylight);
    },
    /** Camera framing to "find" an animal: { target, offset, still? }, or null if unknown. */
    focus(name) {
      return behaviours.get(name)?.focusFrame() ?? null;
    },
    animals: { squirrel: squirrel.animal, woodpecker: woodpecker.animal, beetle: beetle.animal, raven: ravens.leader },
    setDaylight(d) { daylight = d; },
  };
}
