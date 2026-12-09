/** What moves and shines in the night sky: the moon (or, from the moon, the Earth), and now and then a shooting star. */
import * as THREE from 'three';
import { mulberry32, type Rng } from '../util/random';
import { canvasTexture, context2d, createCanvas } from './canvas';

/** Ahead and to the left of where you first stand, and well clear of the mountains. */
export const MOON_DIRECTION = new THREE.Vector3(-0.42, 0.34, -0.84).normalize();
/** Rather larger than the real thing, which looks surprisingly small in a picture. */
const MOON_SIZE = 0.09;
const MOON_PX = 256;
const MIN_WAIT_S = 8;
const MAX_WAIT_S = 25;
const STAR_DURATION_S = 0.9;
const STAR_TAIL = 0.14;
const STAR_WIDTH = 0.0035;

function paintMoon(ctx: CanvasRenderingContext2D, rng: Rng): void {
  const c = MOON_PX / 2;
  const r = c * 0.56;
  ctx.clearRect(0, 0, MOON_PX, MOON_PX);
  const halo = ctx.createRadialGradient(c, c, r * 0.9, c, c, c);
  halo.addColorStop(0, 'rgba(205, 217, 255, 0.34)');
  halo.addColorStop(1, 'rgba(205, 217, 255, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, MOON_PX, MOON_PX);
  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.clip();
  const face = ctx.createRadialGradient(c - r * 0.3, c - r * 0.3, r * 0.2, c, c, r);
  face.addColorStop(0, '#fbfaf0');
  face.addColorStop(1, '#c9cfdc');
  ctx.fillStyle = face;
  ctx.fillRect(0, 0, MOON_PX, MOON_PX);
  // The dark seas and a scatter of craters.
  for (let i = 0; i < 22; i++) {
    const angle = rng() * Math.PI * 2;
    const distance = Math.sqrt(rng()) * r;
    const size = r * (i < 6 ? 0.2 + rng() * 0.2 : 0.03 + rng() * 0.08);
    ctx.fillStyle = `rgba(120, 128, 150, ${i < 6 ? 0.28 : 0.42})`;
    ctx.beginPath();
    ctx.arc(c + Math.cos(angle) * distance, c + Math.sin(angle) * distance, size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * The pole the stars turn about: up toward the north, as seen from middle latitudes. North is the
 * way you face on arrival, -z.
 */
export const SKY_POLE = new THREE.Vector3(0, Math.sin(0.9), -Math.cos(0.9)).normalize();
/** The moon crosses the sky this much faster than the stars turn. */
export const MOON_SPEEDUP = 1.25;
/** Fully below the horizon, glow and all, once its middle is this low. */
const MOON_SET_Y = -0.1;
/** It comes up from just below the horizon, so it rises rather than appearing. */
const MOON_RISE_Y = -0.09;
/** How finely its setting is looked for, in seconds of sky time. */
const SET_STEP_S = 1;
const UP = new THREE.Vector3(0, 1, 0);

/**
 * The moon's way across the sky: along a great circle of its own, not the stars' circles about the
 * pole. When it has set, it rises again from somewhere else on the horizon, on a new circle. Given
 * the same rng it takes the same crossings, so the sky can be picked up where it was.
 */
export class MoonCourse {
  private start = MOON_DIRECTION.clone();
  private axis = new THREE.Vector3();
  private startedAt = 0;
  /** When this crossing ends, worked out as it begins: a circle comes round again, so where the moon is later says nothing of whether it set. */
  private setsAt = 0;
  private riseAzimuth: number;

  /** `speed` is in radians of its circle a second. */
  constructor(private readonly rng: Rng, private readonly speed: number) {
    // The first crossing passes through where it's first seen, climbing.
    const across = new THREE.Vector3().crossVectors(MOON_DIRECTION, UP).normalize();
    const upward = new THREE.Vector3().crossVectors(across, MOON_DIRECTION);
    this.axis.copy(across).multiplyScalar(Math.cos(1)).addScaledVector(upward, Math.sin(1)).normalize();
    if (this.motion(MOON_DIRECTION).y < 0) this.axis.negate();
    this.riseAzimuth = Math.atan2(MOON_DIRECTION.z, MOON_DIRECTION.x);
    this.setsAt = this.findSetting();
  }

  /** The first moment, in steps from the start of the crossing, that the moon is fully below the horizon. */
  private findSetting(): number {
    // A moon that doesn't move never sets.
    if (this.speed <= 0) return Infinity;
    const fullTurn = (Math.PI * 2) / this.speed;
    let elapsed = SET_STEP_S;
    while (this.along(elapsed).y >= MOON_SET_Y) {
      elapsed += SET_STEP_S;
      // Every crossing dips below in less than a turn; this only guards against a circle that wouldn't.
      if (elapsed > fullTurn) return Infinity;
    }
    return this.startedAt + elapsed;
  }

  private motion(at: THREE.Vector3): THREE.Vector3 {
    return new THREE.Vector3().crossVectors(this.axis, at);
  }

  private along(elapsed: number): THREE.Vector3 {
    return this.start.clone().applyAxisAngle(this.axis, elapsed * this.speed);
  }

  /** Starts a new crossing, rising from another part of the horizon. */
  private rise(at: number): void {
    // At least a sixth of the way round from where it last came up.
    this.riseAzimuth += Math.PI / 3 + this.rng() * ((Math.PI * 4) / 3);
    const level = Math.sqrt(1 - MOON_RISE_Y * MOON_RISE_Y);
    this.start.set(Math.cos(this.riseAzimuth) * level, MOON_RISE_Y, Math.sin(this.riseAzimuth) * level);
    // Tilted from upright: the more upright the circle, the higher the moon climbs.
    const tilt = 0.35 + this.rng() * 0.6;
    const side = new THREE.Vector3().crossVectors(UP, this.start).normalize();
    this.axis.copy(side).multiplyScalar(Math.cos(tilt)).addScaledVector(UP, Math.sin(tilt));
    this.axis.addScaledVector(this.start, -this.axis.dot(this.start)).normalize();
    if (this.motion(this.start).y < 0) {
      side.negate();
      this.axis.copy(side).multiplyScalar(Math.cos(tilt)).addScaledVector(UP, Math.sin(tilt));
      this.axis.addScaledVector(this.start, -this.axis.dot(this.start)).normalize();
    }
    this.startedAt = at;
    this.setsAt = this.findSetting();
  }

  /** The direction of the moon at this sky time, which only goes forward. */
  directionAt(seconds: number): THREE.Vector3 {
    // Rising again from the moment it set, as many times over as it has.
    while (seconds >= this.setsAt) this.rise(this.setsAt);
    return this.along(seconds - this.startedAt);
  }
}

/** Sets the moon in a direction, facing the middle of the world. */
export function placeMoon(moon: THREE.Object3D, direction: THREE.Vector3, skyRadius: number): void {
  moon.position.copy(direction).multiplyScalar(skyRadius * 0.97);
  moon.lookAt(0, 0, 0);
}

export function createMoon(skyRadius: number): THREE.Mesh {
  const canvas = createCanvas(MOON_PX, MOON_PX);
  paintMoon(context2d(canvas), mulberry32(29));
  // Part of the texture is its glow, so the face comes out at about the size wanted.
  const size = skyRadius * MOON_SIZE * 2;
  const moon = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshBasicMaterial({ map: canvasTexture(canvas), transparent: true, fog: false, depthWrite: false, toneMapped: false }),
  );
  moon.name = 'moon';
  moon.renderOrder = -1;
  placeMoon(moon, MOON_DIRECTION, skyRadius);
  return moon;
}

/**
 * Seen from the moon, the Earth hangs still in the sky, low over the horizon ahead and to the right
 * of where you first stand. It's nearly four times the size the moon looks from the Earth.
 */
export const EARTH_DIRECTION = new THREE.Vector3(0.36, 0.4, -0.84).normalize();
const EARTH_SIZE = 0.17;
const EARTH_PX = 256;

/** Blue oceans, green and tan lands under swirls of white cloud, lit from the left: a gibbous Earth with a soft blue glow. */
function paintEarth(ctx: CanvasRenderingContext2D, rng: Rng): void {
  const c = EARTH_PX / 2;
  const r = c * 0.6;
  ctx.clearRect(0, 0, EARTH_PX, EARTH_PX);
  const halo = ctx.createRadialGradient(c, c, r * 0.95, c, c, c);
  halo.addColorStop(0, 'rgba(120, 170, 255, 0.4)');
  halo.addColorStop(1, 'rgba(120, 170, 255, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, EARTH_PX, EARTH_PX);
  ctx.save();
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.clip();
  const ocean = ctx.createRadialGradient(c - r * 0.35, c - r * 0.25, r * 0.1, c, c, r);
  ocean.addColorStop(0, '#3f86d8');
  ocean.addColorStop(1, '#1d4a99');
  ctx.fillStyle = ocean;
  ctx.fillRect(0, 0, EARTH_PX, EARTH_PX);
  // Lands, each a cluster of blobs.
  for (let land = 0; land < 5; land++) {
    const lx = c + (rng() - 0.5) * r * 1.5;
    const ly = c + (rng() - 0.5) * r * 1.4;
    for (let i = 0; i < 9; i++) {
      ctx.fillStyle = rng() < 0.7 ? 'rgba(74, 128, 70, 0.9)' : 'rgba(168, 146, 98, 0.9)';
      ctx.beginPath();
      ctx.arc(lx + (rng() - 0.5) * r * 0.5, ly + (rng() - 0.5) * r * 0.4, r * (0.06 + rng() * 0.12), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Ice at the poles, and cloud.
  ctx.fillStyle = 'rgba(240, 246, 255, 0.85)';
  ctx.fillRect(0, c - r, EARTH_PX, r * 0.12);
  ctx.fillRect(0, c + r * 0.9, EARTH_PX, r * 0.12);
  // Cloud in long bands, as the weather wraps round the globe.
  for (let band = 0; band < 7; band++) {
    let x = c + (rng() - 0.5) * r * 2;
    let y = c + (rng() - 0.5) * r * 1.6;
    for (let i = 0; i < 12; i++) {
      ctx.fillStyle = `rgba(255, 255, 255, ${(0.18 + rng() * 0.22).toFixed(2)})`;
      ctx.beginPath();
      ctx.arc(x, y, r * (0.025 + rng() * 0.05), 0, Math.PI * 2);
      ctx.fill();
      x += r * (0.04 + rng() * 0.06);
      y += r * (rng() - 0.5) * 0.05;
    }
  }
  // The night side, to the right, softening at the terminator.
  const night = ctx.createLinearGradient(c + r * 0.15, 0, c + r * 0.6, 0);
  night.addColorStop(0, 'rgba(3, 6, 16, 0)');
  night.addColorStop(1, 'rgba(3, 6, 16, 0.9)');
  ctx.fillStyle = night;
  ctx.fillRect(0, 0, EARTH_PX, EARTH_PX);
  // The thin bright edge of the atmosphere on the lit limb.
  ctx.restore();
  ctx.strokeStyle = 'rgba(170, 210, 255, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(c, c, r, Math.PI * 0.6, Math.PI * 1.4);
  ctx.stroke();
}

/** The Earth, as seen from the moon: still, facing the middle of the world. */
export function createEarth(skyRadius: number): THREE.Mesh {
  const canvas = createCanvas(EARTH_PX, EARTH_PX);
  paintEarth(context2d(canvas), mulberry32(31));
  const size = skyRadius * EARTH_SIZE * 2;
  const earth = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshBasicMaterial({ map: canvasTexture(canvas), transparent: true, fog: false, depthWrite: false, toneMapped: false }),
  );
  earth.name = 'earth';
  earth.renderOrder = -1;
  placeMoon(earth, EARTH_DIRECTION, skyRadius);
  return earth;
}

/** How long until the next shooting star, in seconds. */
export function nextStarWait(rng: Rng): number {
  return MIN_WAIT_S + rng() * (MAX_WAIT_S - MIN_WAIT_S);
}

export interface StarPath {
  from: THREE.Vector3;
  to: THREE.Vector3;
}

/** A track across the upper sky, as directions from the middle of the world. */
export function randomStarPath(rng: Rng): StarPath {
  const azimuth = rng() * Math.PI * 2;
  const elevation = 0.5 + rng() * 0.6;
  const from = new THREE.Vector3().setFromSphericalCoords(1, Math.PI / 2 - elevation, azimuth);
  const across = 0.35 + rng() * 0.3;
  // Going sideways and slightly down, as they tend to seem to.
  const to = new THREE.Vector3().setFromSphericalCoords(1, Math.PI / 2 - elevation + 0.18, azimuth + (rng() < 0.5 ? -across : across));
  return { from, to };
}

/** The star's brightness through its flight: quickly up, and fading away at the end. */
export function starBrightness(t: number): number {
  if (t <= 0 || t >= 1) return 0;
  return Math.min(1, t / 0.1) * Math.min(1, (1 - t) / 0.35);
}

export class ShootingStar {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.MeshBasicMaterial;
  private readonly rng: Rng;
  private path: StarPath | null = null;
  private startedAt = 0;
  private nextAt: number | null = null;
  private fired = 0;

  constructor(private readonly skyRadius: number, rng: Rng = Math.random) {
    this.rng = rng;
    const canvas = createCanvas(128, 8);
    const ctx = context2d(canvas);
    const tail = ctx.createLinearGradient(0, 0, 128, 0);
    tail.addColorStop(0, 'rgba(190, 210, 255, 0)');
    tail.addColorStop(0.85, 'rgba(225, 235, 255, 0.85)');
    tail.addColorStop(1, 'rgba(255, 255, 255, 1)');
    ctx.fillStyle = tail;
    ctx.fillRect(0, 0, 128, 8);
    this.material = new THREE.MeshBasicMaterial({ map: canvasTexture(canvas, 1), transparent: true, opacity: 0, fog: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.material);
    this.mesh.name = 'shooting-star';
    this.mesh.renderOrder = -1;
    this.mesh.visible = false;
  }

  get active(): boolean {
    return this.path !== null;
  }

  get count(): number {
    return this.fired;
  }

  /** Sends one across now, if none is on its way. */
  fire(now: number): void {
    if (this.path) return;
    this.path = randomStarPath(this.rng);
    this.startedAt = now;
    this.fired++;
    this.mesh.visible = true;
  }

  /** Moves the star along, and sends the next one when it's time, given the time in seconds. */
  update(now: number, automatic = true): void {
    this.nextAt ??= now + nextStarWait(this.rng);
    if (!this.path && automatic && now >= this.nextAt) this.fire(now);
    if (!this.path) return;
    const t = (now - this.startedAt) / STAR_DURATION_S;
    if (t >= 1) {
      this.path = null;
      this.mesh.visible = false;
      this.material.opacity = 0;
      this.nextAt = now + nextStarWait(this.rng);
      return;
    }
    const r = this.skyRadius * 0.96;
    const head = this.path.from.clone().lerp(this.path.to, t).normalize().multiplyScalar(r);
    const back = this.path.from.clone().lerp(this.path.to, Math.max(0, t - STAR_TAIL)).normalize().multiplyScalar(r);
    const along = head.clone().sub(back);
    const length = Math.max(1e-3, along.length());
    this.mesh.position.copy(head).add(back).multiplyScalar(0.5);
    // Faces the middle of the world, with the bright end of its streak leading.
    const forward = this.mesh.position.clone().normalize().negate();
    const right = along.normalize();
    const up = new THREE.Vector3().crossVectors(forward, right).normalize();
    this.mesh.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(right, up, forward));
    this.mesh.scale.set(length, this.skyRadius * STAR_WIDTH, 1);
    this.material.opacity = starBrightness(t);
  }
}
