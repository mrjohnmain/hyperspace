/** What moves and shines in the night sky: the moon, and now and then a shooting star. */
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
  moon.position.copy(MOON_DIRECTION).multiplyScalar(skyRadius * 0.97);
  moon.lookAt(0, 0, 0);
  return moon;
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
