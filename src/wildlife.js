import * as THREE from 'three';
import { trunkSurfacePoint } from './tree.js';
import { Squirrel, Woodpecker, Beetle, Raven } from './animals.js';
import { mulberry32, lerp, smoothstep, easeSmooth as ease } from './util.js';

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

const START_Y = 0.3; // m up the trunk where the squirrel's climb begins
const HOP_TIME = 0.4; // s to hop between the trunk and the limb or ground

/**
 * Move `length` metres in exactly `duration` seconds the way squirrels do: in
 * quick dashes with dead stops between them (timed from National Park Service
 * footage of Douglas squirrels at Mount Rainier). Returns a function of time
 * (s) giving { s, speed, since, left }: metres covered, m/s, and, while
 * stopped, seconds since it stopped and until it sets off again.
 *
 * @param {number[]} dash  shortest and longest dash (m)
 * @param {number} speed  typical top speed of a dash (m/s)
 * @param {number} settle  s to wait before the first dash
 */
function planDashes(rng, { length, duration, dash: [shortest, longest], speed, settle = 0 }) {
  const RAMP = 0.1; // s to reach top speed, and to stop
  const weights = [];
  for (let sum = 0; sum < length; sum += weights.at(-1)) weights.push(lerp(shortest, longest, rng()));
  const scale = length / weights.reduce((a, b) => a + b);
  const dashes = weights.map((w) => {
    const d = w * scale, v = speed * lerp(0.85, 1.15, rng());
    return { d, v, time: d / v + RAMP };
  });
  // Share the time left over between the stops: mostly short, a few long.
  const stops = dashes.slice(1).map(() => 0.35 + 2 * rng() ** 2);
  const spare = duration - settle - dashes.reduce((sum, d) => sum + d.time, 0);
  const stretch = spare / Math.max(1e-6, stops.reduce((a, b) => a + b, 0));
  let t = settle, s = 0;
  for (const [i, d] of dashes.entries()) {
    Object.assign(d, { t0: t, s0: s });
    t += d.time + (stops[i] ?? 0) * stretch;
    s += d.d;
  }
  return (time) => {
    const i = dashes.findLastIndex((d) => d.t0 <= time);
    if (i < 0) return { s: 0, speed: 0, since: time, left: settle - time };
    const { d, v, time: total, t0, s0 } = dashes[i];
    const x = time - t0;
    if (x >= total) return { s: s0 + d, speed: 0, since: x - total, left: (dashes[i + 1]?.t0 ?? duration) - time };
    const up = Math.min(x, RAMP), down = Math.max(0, x - (total - RAMP));
    const covered = v * (up * up / (2 * RAMP) + Math.max(0, x - RAMP) - down * down / (2 * RAMP));
    return { s: s0 + covered, speed: v * Math.min(up / RAMP, 1 - down / RAMP), since: 0, left: 0 };
  };
}

/**
 * The squirrel's path up the tree and out along one real limb of the crown.
 * Douglas squirrels harvest cones where they grow, at the branch tips, so the
 * route is: forage out across the ground and back, climb the trunk beside the limb and over
 * its base, run out along the top of the limb to its foliage, cut cones there, then come back and run
 * down the trunk head-first.
 */
class SquirrelRoute {
  static FACING = Math.PI / 2 + 0.55; // side of the trunk facing the default views
  static OUT_TO = 0.8; // how far along the limb (0 = trunk, 1 = tip) the cones are cut
  // Timeline (s): ground, climb, out along the limb, feed, back, descend.
  static T = { climb: 13, out: 45, perch: 54, back: 68, descend: 77, loop: 110 };

  /** @param {Sequoia} tree  the main tree, at its full (reference) size */
  constructor({ limbs, trunkMesh, limbMesh }) {
    const facing = SquirrelRoute.FACING;
    const off = (az) => Math.abs(Math.atan2(Math.sin(az - facing), Math.cos(az - facing)));
    // The lowest limbs, choosing the one closest to the visitor's side of the tree.
    const low = [...limbs].sort((a, b) => a.y - b.y).slice(0, 8);
    this.limb = low.reduce((best, l) => (off(l.az) < off(best.az) ? l : best), low[0]);
    // Where the limb emerges from the bark: the first point with room to stand clear of the trunk.
    const { curve } = this.limb;
    this.u0 = 0;
    for (let u = 0; u <= 0.5; u += 0.01) {
      const c = curve.getPointAt(u);
      if (Math.hypot(c.x, c.z) > trunkSurfaceRadius(this.limb.az, c.y) + 0.3) {
        this.u0 = u;
        break;
      }
    }
    // The meshes are faceted, so they differ from the ideal curves by a few cm
    // and tilt sideways. Measure that once along the route, so the paws rest on
    // the visible bark.
    this.limbSurface = sampleSurface(limbMesh, (k) => this.#limbCrest(k));
    this.#planClimb(limbs, trunkMesh);
    this.#planTiming();
  }

  /** When it dashes and when it stops, for each part of the route. */
  #planTiming() {
    const T = SquirrelRoute.T, rng = mulberry32(19);
    // Out across the duff from the foot of the trunk and back round to it, so
    // the end of one loop joins the start of the next.
    this.duff = new THREE.Curve();
    this.duff.getPoint = (k) => trunkSurfacePoint(this.theta + 0.2 * Math.sin(k * Math.PI * 2), 0, 0.2 + 3.5 * Math.sin(k * Math.PI)).setY(0);
    this.limbRun = this.limb.curve.getLength() * (SquirrelRoute.OUT_TO - this.u0);
    const TURN = 0.35; // s to turn round before setting off back along the limb
    this.dashes = {
      ground: planDashes(rng, { length: this.duff.getLength(), duration: T.climb - 2 * HOP_TIME, dash: [1.6, 3.6], speed: 2.9 }),
      climb: planDashes(rng, { length: this.climbLength, duration: T.out - T.climb, dash: [1.2, 4.2], speed: 3 }),
      out: planDashes(rng, { length: this.limbRun, duration: T.perch - T.out - HOP_TIME, dash: [1.8, 4], speed: 2.8 }),
      back: planDashes(rng, { length: this.limbRun, duration: T.descend - T.back - HOP_TIME, dash: [1.8, 4], speed: 3, settle: TURN }),
      descend: planDashes(rng, { length: this.climbLength, duration: T.loop - T.descend, dash: [1, 3.8], speed: 2.8 }),
    };
  }

  /**
   * Plan the way up the trunk: straight up beside the limb, then curving over
   * its base to land on top, never through it. Works on the bark unrolled flat
   * (x = metres around the trunk from the limb, y = height).
   */
  #planClimb(limbs, trunkMesh) {
    const base = this.limb.curve.getPointAt(this.u0);
    const r = this.radius(this.u0);
    const R = trunkSurfaceRadius(this.limb.az, base.y);
    const plan = (side, gap) => {
      const x = side * (r + gap);
      const turn = new THREE.Vector2(x, base.y + 0.3 * r);
      const over = new THREE.QuadraticBezierCurve(turn, new THREE.Vector2(x, base.y + r + 0.3), new THREE.Vector2(0, base.y + r + 0.12));
      return { theta: this.limb.az + x / R, turnY: turn.y, over };
    };
    const onBark = (x, y) => trunkSurfacePoint(this.limb.az + x / R, y, 0.05);
    // Distance from the planned path to the nearest limb of any kind.
    const clearance = ({ theta, turnY, over }) => {
      const points = over.getPoints(12).map((p) => onBark(p.x, p.y));
      for (let y = Math.max(START_Y, turnY - 8); y < turnY; y += 0.15) points.push(trunkSurfacePoint(theta, y, 0.05));
      let nearest = Infinity;
      for (const { curve, rb } of limbs) {
        for (let u = 0; u <= 0.5; u += 0.02) {
          const c = curve.getPointAt(u);
          for (const p of points) nearest = Math.min(nearest, p.distanceTo(c) - limbRadius(rb, u));
        }
      }
      return nearest;
    };
    const plans = [0.2, 0.35, 0.5, 0.8].flatMap((gap) => [plan(1, gap), plan(-1, gap)]).map((p) => ({ ...p, clear: clearance(p) }));
    const best = plans.find((p) => p.clear > 0.1) ?? plans.reduce((a, b) => (b.clear > a.clear ? b : a));
    this.theta = best.theta;
    this.straight = best.turnY - START_Y;
    this.climbLength = this.straight + best.over.getLength();
    const ideal = (th, y) => ({ pos: trunkSurfacePoint(th, y), up: trunkNormal(th, y) });
    // Squirrels weave from side to side as they climb. Keep to the checked line
    // near the limbs, and at the foot of the tree where the climb starts.
    const weave = (s) => (0.13 * Math.sin(s * 1.15) + 0.09 * Math.sin(s * 0.63 + 1)) * smoothstep(0, 2, s) * smoothstep(this.straight - 9, this.straight - 13, s);
    const straightAt = (k) => { // samples closer together at the buttresses
      const s = k * k * this.straight, y = START_Y + s;
      return ideal(this.theta + weave(s) / trunkSurfaceRadius(this.theta, y), y);
    };
    const overAt = (k) => {
      const p = best.over.getPointAt(k);
      return ideal(this.limb.az + p.x / R, p.y);
    };
    this.straightPart = { at: straightAt, surface: sampleSurface(trunkMesh, straightAt, 160) };
    this.overPart = { at: overAt, surface: sampleSurface(trunkMesh, overAt) };
  }

  /** Point on the visible bark `s` metres along the climb, and the bark's normal. */
  onTrunk(s) {
    const over = s > this.straight;
    const part = over ? this.overPart : this.straightPart;
    const k = over ? Math.min(1, (s - this.straight) / (this.climbLength - this.straight)) : Math.sqrt(Math.max(0, s) / this.straight);
    const { pos, up } = part.at(k);
    const { lift, normal } = part.surface(k);
    return { pos: pos.addScaledVector(up, lift), up: normal };
  }

  /** Bark point, normal and uphill direction `s` metres along the climb. */
  climbAt(s) {
    const a = this.onTrunk(Math.max(0, s - 0.06)).pos, b = this.onTrunk(Math.min(this.climbLength, s + 0.06)).pos;
    return { ...this.onTrunk(s), uphill: b.sub(a).normalize() };
  }

  /** Limb radius at u (matches the tapered tube the limb is built from). */
  radius(u) {
    return limbRadius(this.limb.rb, u);
  }

  /** Top of the ideal, round limb at u: position, up and forward tangent. */
  #limbCrest(u) {
    const { curve } = this.limb;
    const tangent = curve.getTangentAt(u);
    const up = UP.clone().addScaledVector(tangent, -tangent.y).normalize();
    return { pos: curve.getPointAt(u).addScaledVector(up, this.radius(u)), up, tangent };
  }

  /** Position on the visible bark on top of the limb at u, its normal and the limb's forward tangent. */
  onLimb(u) {
    const { pos, up, tangent } = this.#limbCrest(u);
    const { lift, normal } = this.limbSurface(u);
    return { pos: pos.addScaledVector(up, lift), up: normal, tangent };
  }

  /**
   * Position, heading, body-up, activity and gait (see planDashes; `s` counts
   * metres run) at time t (s) within the loop.
   */
  pose(t) {
    const T = SquirrelRoute.T;
    const pos = new THREE.Vector3(), fwd = new THREE.Vector3(), up = UP.clone();
    let state, gait;
    if (t < T.climb) {
      state = 'ground';
      gait = this.dashes.ground(t - HOP_TIME);
      const u = Math.min(1, gait.s / this.duff.getLength());
      pos.copy(this.duff.getPointAt(u));
      fwd.copy(this.duff.getTangentAt(u));
      const sinceTrunk = Math.min(t, T.climb - t); // s
      if (sinceTrunk < HOP_TIME) { // step down off the bark, or up onto it
        const k = ease(sinceTrunk / HOP_TIME);
        const bark = this.climbAt(0);
        pos.lerpVectors(bark.pos, pos.clone(), k);
        gait = { s: sinceTrunk * 1.5, speed: 1.5, since: 0, left: 0 };
        up.lerpVectors(bark.up, UP, k).normalize();
        fwd.lerpVectors(bark.uphill.multiplyScalar(t < T.climb / 2 ? -1 : 1), fwd.clone(), k);
      }
    } else if (t < T.out) {
      state = 'climb';
      gait = this.dashes.climb(t - T.climb);
      const c = this.climbAt(gait.s);
      pos.copy(c.pos);
      up.copy(c.up);
      fwd.copy(c.uphill);
    } else if (t < T.perch || (t >= T.back && t < T.descend)) {
      // Hop from the trunk onto the limb and run out along its top, then back.
      state = 'limb';
      const going = t < T.perch;
      const sinceTrunk = going ? t - T.out : T.descend - t; // s
      gait = going ? this.dashes.out(sinceTrunk - HOP_TIME) : this.dashes.back(t - T.back);
      const k = Math.min(1, gait.s / this.limbRun);
      const l = this.onLimb(going ? lerp(this.u0, SquirrelRoute.OUT_TO, k) : lerp(SquirrelRoute.OUT_TO, this.u0, k));
      pos.copy(l.pos);
      up.copy(l.up);
      fwd.copy(l.tangent).multiplyScalar(going ? 1 : -1);
      if (sinceTrunk < HOP_TIME) {
        const k = sinceTrunk / HOP_TIME;
        const bark = this.climbAt(this.climbLength);
        const arc = Math.sin(k * Math.PI);
        gait = { s: sinceTrunk * 1.5, speed: 1.5, since: 0, left: 0 };
        pos.lerpVectors(bark.pos, l.pos, ease(k)).addScaledVector(bark.up, arc * 0.1);
        pos.y += arc * 0.05;
        // Turn in mid-air, so it lands already facing along the bark or the limb.
        if (k < 0.6) {
          up.copy(bark.up);
          fwd.copy(bark.uphill).multiplyScalar(going ? 1 : -1);
        }
      }
    } else if (t < T.back) {
      // Feeding among the foliage at the branch tip, facing out along the limb.
      state = 'perch';
      gait = { s: 0, speed: 0, since: t - T.perch, left: T.back - t };
      const l = this.onLimb(SquirrelRoute.OUT_TO);
      pos.copy(l.pos);
      up.copy(l.up);
      fwd.copy(l.tangent);
    } else {
      state = 'descend';
      gait = this.dashes.descend(t - T.descend);
      const c = this.climbAt(this.climbLength - gait.s);
      pos.copy(c.pos);
      up.copy(c.up);
      fwd.copy(c.uphill).negate(); // squirrels run down head-first
    }
    fwd.addScaledVector(up, -fwd.dot(up)).normalize(); // keep forward perpendicular to up
    return { pos, fwd, up, state, gait };
  }
}

/**
 * Measure how the visible surface of `mesh` differs from an ideal path along
 * it. `ideal(k)`, k in 0..1, gives { pos, up }. Returns a function of k giving
 * the interpolated { lift, normal }: metres to move along `up`, and the
 * surface's normal there.
 */
function sampleSurface(mesh, ideal, count = 48) {
  const REACH = 0.12; // m searched either side of the ideal point
  mesh.updateWorldMatrix(true, false);
  const ray = new THREE.Raycaster();
  ray.far = REACH * 2;
  const samples = Array.from({ length: count + 1 }, (_, i) => {
    const { pos, up } = ideal(i / count);
    ray.set(pos.addScaledVector(up, REACH), up.clone().negate());
    const hit = ray.intersectObject(mesh, false)[0];
    if (!hit) return { lift: 0, normal: up };
    return { lift: REACH - hit.distance, normal: hit.face.normal.clone().transformDirection(mesh.matrixWorld) };
  });
  return (k) => {
    const x = Math.min(1, Math.max(0, k)) * count;
    const i = Math.min(count - 1, Math.floor(x));
    const a = samples[i], b = samples[i + 1];
    return { lift: lerp(a.lift, b.lift, x - i), normal: a.normal.clone().lerp(b.normal, x - i).normalize() };
  };
}

/** Radius of a limb of base radius rb at u (matches the tapered tube it is built from). */
const limbRadius = (rb, u) => lerp(rb, rb * 0.12, Math.pow(u, 0.8));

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
  #lastTime = -Infinity;

  constructor(parent, camera, tree) {
    this.#camera = camera;
    this.#route = new SquirrelRoute(tree);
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
    // Turn smoothly between headings; jump if the clock did.
    const before = sq.quaternion.clone();
    orient(sq, sp.fwd, sp.up);
    if (Math.abs(t - this.#lastTime) < 0.5) sq.quaternion.slerpQuaternions(before, sq.quaternion.clone(), 1 - Math.exp(-dt * 14));
    this.#lastTime = t;
    sq.animate(t, sp.state, sp.gait, active);
    // Fur shells only when close enough to see them.
    sq.setFurDetail(this.#camera.position.distanceTo(sq.position) < FUR_LOD_DISTANCE);
    // Cut and drop three cones while feeding at the branch tip. They fall from
    // the forepaws, clear of the limb, and drift a little away from the tree.
    const dropPhase = sp.state === 'perch' ? Math.floor((st - T.perch) / 4.5) : -1;
    if (active && dropPhase >= 0 && dropPhase !== this.#lastDropPhase) {
      const from = sp.pos.clone().addScaledVector(sp.fwd, 0.09).addScaledVector(sp.up, 0.075);
      this.#cones.drop(from, outFromAxis(from).multiplyScalar(0.4));
    }
    this.#lastDropPhase = dropPhase;
    this.#cones.update(dt);
  }

  focusFrame() {
    // On the trunk: under 1 m out on the open side, a little to one side so it
    // is seen in profile. On the limb: from above and to the side of the limb,
    // outside the foliage, looking down at the squirrel on the branch.
    // Recomputed every frame, so it stays right whatever the squirrel is doing.
    const p = this.animal.position.clone();
    const out = outFromAxis(p);
    const side = new THREE.Vector3(-out.z, 0, out.x);
    if (this.#onLimb) {
      return { target: p, offset: side.multiplyScalar(0.78).addScaledVector(out, 0.28).add(new THREE.Vector3(0, 0.52, 0)) };
    }
    return { target: p, offset: out.multiplyScalar(0.55).addScaledVector(side, 0.65).add(new THREE.Vector3(0, 0.25, 0)) };
  }
}

/** Woodpecker: hitch up the bark a few quick hops at a time, then stop and work one spot. */
class WoodpeckerBehaviour {
  static THETA = Math.PI / 2 - 0.45;
  static STOPS = 8; // spots it works on the way up
  static HOPS = 3; // hops from one spot to the next
  static STAY = 4.5; // s from leaving one spot to leaving the next
  static HOP_EVERY = 0.45; // s between hops
  static HOP_TIME = 0.17; // s in the air
  static RISE = 0.1375; // m up the trunk per hop, about half its length
  static CLIMB = WoodpeckerBehaviour.STOPS * WoodpeckerBehaviour.STAY; // s of climbing before swooping back down
  static LOOP = WoodpeckerBehaviour.CLIMB + 6; // s
  static STANCE = -0.002; // m the model stands off the bark, so its toes rest on it
  static LANDINGS = WoodpeckerBehaviour.STOPS * WoodpeckerBehaviour.HOPS;

  /** @type {Woodpecker} */
  animal = new Woodpecker();

  /** Lift and normal of the visible bark at each landing (k = 0..1 along the climb). */
  #bark;
  /** Heights (m) of the bark under the bill, feet and tail at each landing, above the ideal bark plane there. */
  #contacts;

  constructor(parent, trunkMesh) {
    parent.add(this.animal);
    const { LANDINGS } = WoodpeckerBehaviour;
    this.#bark = sampleSurface(trunkMesh, (k) => WoodpeckerBehaviour.#landing(k * LANDINGS), LANDINGS);
    this.#contacts = Array.from({ length: LANDINGS + 1 }, (_, n) => {
      this.#stand(this.#perch(n, 0));
      const { bill, feet, tail } = this.animal.contacts;
      return { bill: this.#barkAt(trunkMesh, bill), feet: this.#barkAt(trunkMesh, feet), tail: this.#barkAt(trunkMesh, tail) };
    });
  }

  /** Height (m) of the bark `along` metres up the trunk from where the bird stands, above its feet. */
  #barkAt(trunkMesh, along) {
    const REACH = 0.12;
    this.animal.updateWorldMatrix(true, false);
    const up = UP.clone().transformDirection(this.animal.matrixWorld), forward = new THREE.Vector3(0, 0, 1).transformDirection(this.animal.matrixWorld);
    const from = this.animal.getWorldPosition(new THREE.Vector3()).addScaledVector(forward, along).addScaledVector(up, REACH);
    const hit = new THREE.Raycaster(from, up.negate(), 0, REACH * 2).intersectObject(trunkMesh, false)[0];
    return hit ? REACH - hit.distance : 0;
  }

  /** Where the bird is and how it is turned at landing n, standing `out` metres off the bark. */
  #perch(n, out) {
    const { pos, up } = WoodpeckerBehaviour.#landing(n);
    pos.addScaledVector(up, this.#bark(n / WoodpeckerBehaviour.LANDINGS).lift + out);
    return { pos, up, fwd: UP.clone().addScaledVector(up, -up.y).normalize() };
  }

  #stand({ pos, fwd, up }) {
    this.animal.position.copy(pos);
    orient(this.animal, fwd, up);
  }

  /** Ideal bark point and normal at landing n (fractions are part-way through a hop). */
  static #landing(n) {
    const spot = (i) => WoodpeckerBehaviour.THETA + Math.sin(i * 0.6) * 0.05; // wanders from side to side as it climbs
    const i = Math.floor(n);
    const th = lerp(spot(i), spot(i + 1), n - i), y = 8.78 + n * WoodpeckerBehaviour.RISE;
    return { pos: trunkSurfacePoint(th, y), up: trunkNormal(th, y) };
  }

  /** Where the bird is and what it is doing at time t (s) within the loop. */
  #pose(t) {
    const { CLIMB, STAY, HOPS, HOP_EVERY, HOP_TIME, LANDINGS, STANCE, LOOP } = WoodpeckerBehaviour;
    if (t >= CLIMB) {
      // Swoop back down to where it started.
      const u = ease(Math.min(1, (t - CLIMB) / (LOOP - CLIMB)));
      const stand = STANCE + lerp(this.#contacts[LANDINGS].feet, this.#contacts[0].feet, u);
      return this.#perch(LANDINGS * (1 - u), stand + Math.sin(u * Math.PI) * 2.5);
    }
    const stop = Math.floor(t / STAY), since = t - stop * STAY;
    const hops = Math.min(HOPS - 1, Math.floor(since / HOP_EVERY));
    const hop = Math.min(1, (since - hops * HOP_EVERY) / HOP_TIME);
    const n = stop * HOPS + hops + ease(hop);
    const from = this.#contacts[Math.floor(n)], to = this.#contacts[Math.ceil(n)], k = n - Math.floor(n);
    const under = (part) => lerp(from[part], to[part], k), stand = STANCE + under('feet');
    const landed = (HOPS - 1) * HOP_EVERY + HOP_TIME;
    return {
      ...this.#perch(n, stand + Math.sin(hop * Math.PI) * 0.015),
      hop, spot: stop,
      bark: { bill: under('bill') - stand, tail: under('tail') - stand },
      working: since > landed ? since - landed : -1, stay: STAY - landed,
    };
  }

  update(dt, t, daylight) {
    const wp = this.animal;
    wp.visible = daylight > 0.2; // diurnal: rests at night
    const pose = this.#pose(loopTime(t, WoodpeckerBehaviour.LOOP));
    this.#stand(pose);
    wp.animate(t, pose);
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
 * cones next to the person. Rays cast down onto the cone's real surface give
 * the height and slope all round its path. The legs span the gaps between the
 * cone's scales, so the path follows the scale tops smoothly.
 */
class BeetleBehaviour {
  /** @type {Beetle} */
  animal = new Beetle();
  static STEPS = 120; // samples around the path
  #coneCentre;
  #path; // { pos, normal } per sample
  #fwd = new THREE.Vector3();

  /** @param {THREE.Object3D} parent @param {THREE.Mesh} cone  the fallen cone to walk on */
  constructor(parent, cone) {
    this.#coneCentre = cone.position.clone();
    this.#path = BeetleBehaviour.#tracePath(cone);
    parent.add(this.animal);
  }

  static #tracePath(cone) {
    const { STEPS } = BeetleBehaviour, c = cone.position;
    cone.updateWorldMatrix(true, false);
    const ray = new THREE.Raycaster();
    const hits = Array.from({ length: STEPS }, (_, i) => {
      const a = (i / STEPS) * Math.PI * 2;
      const from = new THREE.Vector3(c.x + Math.cos(a) * 0.011, c.y + 0.2, c.z + Math.sin(a) * 0.011);
      ray.set(from, DOWN);
      const hit = ray.intersectObject(cone, false)[0];
      return hit
        ? { pos: hit.point.clone(), normal: hit.face.normal.clone().transformDirection(cone.matrixWorld) }
        : { pos: from.setY(c.y), normal: UP.clone() };
    });
    const around = (i, reach) => Array.from({ length: reach * 2 + 1 }, (_, k) => hits[(i + k - reach + STEPS) % STEPS]);
    // Highest point under the feet, then an average, so gaps are bridged without steps.
    const tops = hits.map((_, i) => Math.max(...around(i, 6).map((h) => h.pos.y)));
    return hits.map(({ pos }, i) => {
      let y = 0;
      for (let k = -8; k <= 8; k++) y += tops[(i + k + STEPS) % STEPS] / 17;
      const normal = around(i, 12).reduce((sum, h) => sum.add(h.normal), new THREE.Vector3()).normalize();
      return { pos: new THREE.Vector3(pos.x, y, pos.z), normal };
    });
  }

  /** Smoothed path at angle `a` (radians). */
  #at(a) {
    const { STEPS } = BeetleBehaviour, x = (loopTime(a, Math.PI * 2) / (Math.PI * 2)) * STEPS;
    const i = Math.floor(x), p = this.#path[i % STEPS], q = this.#path[(i + 1) % STEPS];
    return { pos: p.pos.clone().lerp(q.pos, x - i), normal: p.normal.clone().lerp(q.normal, x - i).normalize() };
  }

  update(dt, t) {
    const a = t * 0.35;
    const { pos, normal: up } = this.#at(a);
    // Heading: toward the next point on the path, kept tangent to the surface.
    const toAhead = this.#fwd.subVectors(this.#at(a + 0.15).pos, pos);
    toAhead.addScaledVector(up, -toAhead.dot(up)).normalize();
    this.animal.position.copy(pos).addScaledVector(up, 0.0012); // legs on the scales
    orient(this.animal, this.#fwd, up);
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
export function createWildlife({ scene, camera, beetleCone, tree }) {
  const root = new THREE.Group();
  scene.add(root);
  const squirrel = new SquirrelBehaviour(root, camera, tree);
  const woodpecker = new WoodpeckerBehaviour(root, tree.trunkMesh);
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
