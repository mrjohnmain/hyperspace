/**
 * How a creature carries on, frame by frame: wandering and stopping, grazing, shying away from
 * anyone who comes close, flying round and coming down to land. Every choice of where to go is
 * checked against the ground first (in the open, and a clear line to it), and every step is checked
 * again as it's taken, so nothing walks into a cabin or out of the walk. Nothing here allocates
 * once a creature is made.
 */
import type * as THREE from 'three';
import type { Rng } from '../../util/random';
import type { CreatureAdapter, PartMotion } from './contract';
import type { Ground, Zone } from './ground';

/** What can be read of a creature from outside, for the debug state and tests. */
export interface CreatureInfo {
  readonly style: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** What it's doing: resting, moving, fleeing, flying round, or coming in to land. */
  readonly mode: Mode;
  /** Whether it's off the ground (in the air, on its way down, or perched in a tree). */
  readonly airborne: boolean;
  readonly perched: boolean;
  /** Its height above the ground beneath it. */
  readonly clearance: number;
}

export type Mode = 'rest' | 'move' | 'flee' | 'fly' | 'land';

/** Somewhere to perch: the top of a tree. */
export interface Perch {
  x: number;
  y: number;
  z: number;
}

/** How quickly they turn, in radians a second. */
const TURN = { ground: 3.2, flee: 7, air: 2.2 };
/** How fast fliers climb and drop, metres a second. */
const CLIMB = 2.6;
/** Coming in to land, they're down to the ground over this distance. */
const GLIDE = 9;
/** Taking off, they're this high before they fly at full speed. */
const LIFT = 4;
const TAU = Math.PI * 2;

function wrap(angle: number): number {
  return angle - TAU * Math.floor((angle + Math.PI) / TAU);
}

interface Part {
  object: THREE.Object3D;
  motion: PartMotion;
  rest: number;
}

export interface CreatureContext {
  ground: Ground;
  heightAt(x: number, z: number): number;
  perches: () => readonly Perch[];
}

export class Creature implements CreatureInfo {
  readonly style: string;
  x: number;
  y: number;
  z: number;
  mode: Mode = 'rest';
  perched = false;
  /** Facing, as a turn about the upright from +z. */
  heading: number;

  private readonly radius: number;
  private readonly zone: Zone;
  private readonly parts: Part[] = [];
  private speed = 0;
  private turnRate = 0;
  private timer: number;
  private clock: number;
  /** Steps taken, in cycles of its legs (or hops). */
  private gait = 0;
  /** How far its head is down, grazing: 0 to 1. */
  private graze = 0;
  private tx = 0;
  private tz = 0;
  /** The circle a flier is flying round, and how far round it is. */
  private cx = 0;
  private cz = 0;
  private circleRadius = 0;
  private angle = 0;
  private direction = 1;
  private altitude = 0;
  private lapped = 0;
  /** The height it's coming down to, landing; NaN for the ground itself. */
  private landY = Number.NaN;
  private groundTime = 0;

  constructor(
    readonly adapter: CreatureAdapter,
    readonly object: THREE.Object3D,
    private readonly scale: number,
    at: { x: number; z: number },
    private readonly rng: Rng,
    private readonly context: CreatureContext,
    airborne: boolean,
  ) {
    this.style = adapter.style;
    this.radius = adapter.radius * scale;
    this.zone = adapter.zone ?? 'anywhere';
    this.x = at.x;
    this.z = at.z;
    this.heading = rng() * TAU;
    this.clock = rng() * 100;
    this.timer = this.pause();
    this.y = context.heightAt(at.x, at.z);
    // Turned to face its way first, then leaning.
    object.rotation.order = 'YXZ';
    object.traverse((child) => {
      const motion = child.userData.motion as PartMotion | undefined;
      if (!motion) return;
      const axis = motion.axis ?? 'x';
      const rest = motion.kind === 'bob' ? child.position[axis] : child.rotation[axis];
      this.parts.push({ object: child, motion, rest });
    });
    if (airborne) this.takeOff(null, true);
    else this.groundTime = this.landedFor();
    this.place();
  }

  get airborne(): boolean {
    return this.mode === 'fly' || this.mode === 'land' || this.perched;
  }

  get clearance(): number {
    return this.y - this.context.heightAt(this.x, this.z);
  }

  private get flier(): boolean {
    return this.adapter.gait === 'fly';
  }

  private between(range: readonly [number, number] | undefined, fallback: readonly [number, number]): number {
    const [lo, hi] = range ?? fallback;
    return lo + this.rng() * (hi - lo);
  }

  private pause(): number {
    return this.between(this.adapter.pauses, [1.5, 5]);
  }

  private landedFor(): number {
    return this.between(this.adapter.flight?.groundTime, [6, 16]);
  }

  /** Moves on, to somewhere open a short way off with a clear way there. False if there's nowhere. */
  private wander(): boolean {
    const roam = (this.adapter.roam ?? 6) * (this.flier ? 0.4 : 1);
    const { ground } = this.context;
    for (let tries = 0; tries < 12; tries++) {
      const angle = this.heading + (this.rng() - 0.5) * Math.PI * 1.6;
      const distance = roam * (0.35 + this.rng() * 0.65);
      const x = this.x + Math.sin(angle) * distance;
      const z = this.z + Math.cos(angle) * distance;
      if (ground.open(x, z, this.radius, this.zone) && ground.clearLine(this.x, this.z, x, z, this.radius)) {
        this.tx = x;
        this.tz = z;
        this.mode = 'move';
        return true;
      }
    }
    return false;
  }

  /** Runs from someone at (px, pz), to somewhere clear away from them. False if cornered. */
  private flee(px: number, pz: number): boolean {
    const { ground } = this.context;
    const away = Math.atan2(this.x - px, this.z - pz);
    for (let tries = 0; tries < 10; tries++) {
      const angle = away + (this.rng() - 0.5) * (0.6 + tries * 0.25);
      const distance = (this.adapter.flee?.distance ?? 4) * (1.4 + this.rng()) * (1 - tries * 0.06);
      const x = this.x + Math.sin(angle) * distance;
      const z = this.z + Math.cos(angle) * distance;
      if (!ground.blocked(x, z, this.radius + 0.3) && ground.clearLine(this.x, this.z, x, z, this.radius)) {
        this.tx = x;
        this.tz = z;
        this.mode = 'flee';
        return true;
      }
    }
    return false;
  }

  /** Into the air, to circle somewhere near (away from anyone at `from`). `start` sets it there at once. */
  private takeOff(from: { x: number; z: number } | null, start = false): void {
    const flight = this.adapter.flight!;
    const { walkRadius } = this.context.ground;
    this.circleRadius = this.between(flight.circle, [4, 8]);
    this.altitude = this.between(flight.altitude, [5, 10]);
    this.direction = this.rng() < 0.5 ? 1 : -1;
    const limit = walkRadius - this.circleRadius - 3;
    let cx = this.x;
    let cz = this.z;
    for (let tries = 0; tries < 10; tries++) {
      const angle = from ? Math.atan2(this.x - from.x, this.z - from.z) + (this.rng() - 0.5) : this.rng() * TAU;
      const distance = this.rng() * this.circleRadius * 1.5;
      cx = this.x + Math.sin(angle) * distance;
      cz = this.z + Math.cos(angle) * distance;
      if (Math.hypot(cx, cz) < limit) break;
    }
    // Pulled in, if it would take it beyond the walk.
    const r = Math.hypot(cx, cz);
    if (r > limit) {
      const k = Math.max(0, limit) / r;
      cx *= k;
      cz *= k;
    }
    this.cx = cx;
    this.cz = cz;
    this.angle = Math.atan2(this.x - cx, this.z - cz);
    this.lapped = 0;
    this.mode = 'fly';
    this.perched = false;
    if (start) {
      this.x = cx + Math.sin(this.angle) * this.circleRadius;
      this.z = cz + Math.cos(this.angle) * this.circleRadius;
      this.y = this.context.heightAt(this.x, this.z) + this.altitude;
      this.heading = this.angle + (this.direction * Math.PI) / 2;
    }
  }

  /** Sits it on a perch, at once, as it's put out. */
  settle(perch: Perch): void {
    this.x = this.tx = perch.x;
    this.z = this.tz = perch.z;
    this.y = this.landY = perch.y;
    this.perched = true;
    this.mode = 'rest';
    this.altitude = this.between(this.adapter.flight?.altitude, [5, 10]);
    this.place();
  }

  /** Chooses where to come down: a tree top for a percher, otherwise open ground with a clear way in. */
  private chooseLanding(): boolean {
    const flight = this.adapter.flight!;
    const { ground } = this.context;
    if (flight.perches) {
      const perches = this.context.perches();
      if (perches.length) {
        const perch = perches[Math.floor(this.rng() * perches.length)];
        if (Math.hypot(perch.x, perch.z) < ground.walkRadius - 2) {
          this.tx = perch.x;
          this.tz = perch.z;
          this.landY = perch.y;
          this.mode = 'land';
          return true;
        }
      }
    }
    for (let tries = 0; tries < 6; tries++) {
      const spot = ground.randomSpot(this.rng, this.radius, this.zone, { x: this.x, z: this.z, within: 14 });
      if (!spot) continue;
      // The last of the way in is low, so it must be clear of cabins.
      const dx = spot.x - this.x;
      const dz = spot.z - this.z;
      const d = Math.hypot(dx, dz) || 1;
      const reach = Math.min(d, GLIDE);
      if (!ground.clearLine(spot.x - (dx / d) * reach, spot.z - (dz / d) * reach, spot.x, spot.z, this.radius + 0.6)) continue;
      this.tx = spot.x;
      this.tz = spot.z;
      this.landY = Number.NaN;
      this.mode = 'land';
      return true;
    }
    return false;
  }

  /**
   * Turns toward (tx, tz) and moves on, as fast as `top`, slowing to turn. Returns how far is left,
   * or -1 if the next step was blocked, in which case it stays put.
   */
  private steer(dt: number, top: number, turn: number, checked: boolean, slowToTurn: boolean): number {
    const dx = this.tx - this.x;
    const dz = this.tz - this.z;
    const distance = Math.hypot(dx, dz);
    const error = wrap(Math.atan2(dx, dz) - this.heading);
    const change = Math.max(-turn * dt, Math.min(turn * dt, error));
    this.heading = wrap(this.heading + change);
    this.turnRate = dt > 0 ? change / dt : 0;
    const aligned = slowToTurn ? Math.max(0, Math.cos(error)) ** 2 : 1;
    const wanted = top * aligned * Math.min(1, distance / Math.max(0.4, top * 0.5) + 0.25);
    this.speed += (wanted - this.speed) * Math.min(1, dt * 4);
    const step = Math.min(this.speed * dt, distance);
    const nx = this.x + Math.sin(this.heading) * step;
    const nz = this.z + Math.cos(this.heading) * step;
    if (checked && this.context.ground.blocked(nx, nz, this.radius)) {
      this.speed = 0;
      return -1;
    }
    this.x = nx;
    this.z = nz;
    // A flier turning hard can swing wide; it's kept over the walk.
    const edge = this.context.ground.walkRadius - 1;
    const r = Math.hypot(nx, nz);
    if (r > edge) {
      this.x *= edge / r;
      this.z *= edge / r;
    }
    this.gait += step / ((this.adapter.stride ?? 0.5) * this.scale);
    return distance - step;
  }

  /** Moves on by `dt` seconds. `player` is where someone stands, if anyone. */
  update(dt: number, player: { x: number; z: number } | undefined): void {
    const adapter = this.adapter;
    this.clock += dt;
    const onGround = this.mode === 'rest' || this.mode === 'move';
    if (player && adapter.flee && onGround) {
      const dx = this.x - player.x;
      const dz = this.z - player.z;
      if (dx * dx + dz * dz < adapter.flee.distance ** 2) {
        if (this.flier) this.takeOff(player);
        else if (!this.flee(player.x, player.z)) this.mode = 'rest';
      }
    }
    switch (this.mode) {
      case 'rest': {
        this.speed = 0;
        this.turnRate = 0;
        this.timer -= dt;
        if (this.flier) this.groundTime -= dt;
        if (this.timer > 0) break;
        this.timer = this.pause();
        if (this.flier && this.groundTime <= 0) this.takeOff(null);
        else if (!this.perched) this.wander();
        break;
      }
      case 'move':
      case 'flee': {
        const fleeing = this.mode === 'flee';
        const top = fleeing ? adapter.flee!.speed : adapter.speed;
        const left = this.steer(dt, top, fleeing ? TURN.flee : TURN.ground, true, true);
        if (left < 0.15) {
          this.mode = 'rest';
          this.timer = left < 0 ? 0.3 + this.rng() : fleeing ? 0.5 + this.rng() * 1.5 : this.pause();
        }
        break;
      }
      case 'fly': {
        const { circleRadius } = this;
        this.angle += (this.direction * adapter.speed * dt) / circleRadius;
        this.lapped += (adapter.speed * dt) / circleRadius;
        // Chases a point a little ahead round the circle, so it settles into flying round it.
        const lead = this.angle + this.direction * 0.5;
        this.tx = this.cx + Math.sin(lead) * circleRadius;
        this.tz = this.cz + Math.cos(lead) * circleRadius;
        // Straight up off the ground, before it heads off, so as to clear whatever's near.
        const ground = this.context.heightAt(this.x, this.z);
        const up = Math.min(1, Math.max(0.1, (this.y - ground) / LIFT));
        this.steer(dt, adapter.speed * up, TURN.air * (2 - up), false, false);
        this.y += Math.max(-CLIMB * dt, Math.min(CLIMB * 1.5 * dt, ground + this.altitude - this.y));
        if (this.lapped >= TAU) {
          this.lapped = 0;
          if (this.rng() < adapter.flight!.lands && this.chooseLanding()) break;
          if (this.rng() < 0.5) this.takeOff(null);
        }
        break;
      }
      case 'land': {
        const dx = this.tx - this.x;
        const dz = this.tz - this.z;
        const distance = Math.hypot(dx, dz);
        const close = Math.min(1, distance / GLIDE);
        const top = adapter.speed * Math.max(0.12, close);
        this.steer(dt, top, TURN.air * (1 + 3 * (1 - close)), false, distance < GLIDE);
        const ground = Number.isNaN(this.landY) ? this.context.heightAt(this.x, this.z) : this.landY;
        // Down steeply at the end, fluttering onto the spot.
        const target = ground + this.altitude * Math.sqrt(close);
        this.y += Math.max(-CLIMB * dt, Math.min(CLIMB * dt, target - this.y));
        if (distance < 0.12 && Math.abs(this.y - ground) < 0.05) {
          this.x = this.tx;
          this.z = this.tz;
          this.y = ground;
          this.perched = !Number.isNaN(this.landY);
          this.mode = 'rest';
          this.timer = this.pause();
          this.groundTime = this.landedFor();
        }
        break;
      }
    }
    if (this.mode === 'rest' || this.mode === 'move' || this.mode === 'flee') {
      this.y = this.perched ? this.landY : this.context.heightAt(this.x, this.z);
    }
    const grazing = this.mode === 'rest' && adapter.grazes && !this.perched ? 1 : 0;
    this.graze += (grazing - this.graze) * Math.min(1, dt * 2.5);
    this.place();
  }

  /** Sets the model where the creature is, and its parts moving. */
  private place(): void {
    const adapter = this.adapter;
    const object = this.object;
    const top = this.mode === 'flee' ? (adapter.flee?.speed ?? adapter.speed) : adapter.speed;
    const moving = Math.min(1, this.speed / top);
    let lift = 0;
    if (adapter.gait === 'hop' && this.mode !== 'rest') lift = (adapter.hop ?? 0.2) * this.scale * Math.abs(Math.sin(this.gait * Math.PI)) * moving;
    if (adapter.gait === 'hover') lift = adapter.hover!.altitude * this.scale + adapter.hover!.bob * Math.sin(this.clock * 1.7);
    object.position.set(this.x, this.y + lift, this.z);
    object.rotation.y = this.heading + (adapter.sideways ? Math.PI / 2 : 0);
    // Fliers lean into their turns.
    const inAir = this.mode === 'fly' || this.mode === 'land';
    object.rotation.z = inAir ? Math.max(-0.6, Math.min(0.6, -this.turnRate * 0.35)) : 0;
    object.rotation.x = inAir ? (adapter.flight?.pitch ?? 0) : 0;
    const climbing = inAir && this.y < this.context.heightAt(this.x, this.z) + this.altitude - 0.6;
    const beat = inAir ? (climbing || this.mode === 'land' ? 1 : (adapter.flight?.cruiseFlap ?? 0.6)) : 0;
    for (const { object: part, motion, rest } of this.parts) {
      const axis = motion.axis ?? 'x';
      const cycle = TAU * (this.clock * (motion.rate ?? 1) + (motion.phase ?? 0));
      switch (motion.kind) {
        case 'stride':
          part.rotation[axis] = rest + motion.amount * Math.sin(TAU * (this.gait + (motion.phase ?? 0))) * moving;
          break;
        case 'flap':
          part.rotation[axis] = inAir ? rest + motion.amount * (0.25 + 0.75 * beat) * Math.sin(cycle) * (beat > 0.05 ? 1 : 0.2) : (motion.rest ?? rest);
          part.scale.x = inAir ? 1 : (motion.fold ?? 1);
          break;
        case 'peck':
          part.rotation[axis] = rest + motion.amount * this.graze * (0.75 + 0.25 * Math.sin(cycle));
          break;
        case 'sway':
          part.rotation[axis] = rest + motion.amount * Math.sin(cycle);
          break;
        case 'bob':
          part.position[axis] = rest + motion.amount * Math.sin(cycle);
          break;
        case 'spin':
          part.rotation[axis] = rest + ((this.clock * (motion.rate ?? 1) * TAU) % TAU);
          break;
        case 'pulse':
          part.scale.setScalar(1 + motion.amount * Math.sin(cycle));
          break;
      }
    }
  }
}
