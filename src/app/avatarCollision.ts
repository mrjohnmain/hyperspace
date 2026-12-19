/**
 * The single source of collision truth shared by ordinary player movement and the third-person boom camera.
 * Nothing here touches Three, the DOM, a renderer or assets; it is arithmetic on the same Collider records the world and rooms already use.
 *
 * Player semantics are exactly App's old behaviour, moved here so the camera cannot drift away from them:
 *   outdoors: push a circle of radius PLAYER_RADIUS out of every world collider (cabins, tree trunks, the podium, environment solids), then clamp to the walk disc;
 *   indoors:   push that circle out of the room's podium diamond and decor colliders, then clamp to the room rect inset by PLAYER_RADIUS.
 * The boom camera uses the same solids, but because it is a camera rather than the player it tests a smaller camera circle and the real room walls,
 * and it shortens its offset to the first obstruction instead of pushing through it. It never enlarges the player's collider and never changes world geometry.
 */
import { clampToDisc, clampToRect, collideAll, type Collider, type Point } from './collision';
import { ROOM_PODIUM_HALF } from '../layout/rooms';

/** Player circle, moved from App.ts unchanged. */
export const PLAYER_RADIUS = 0.4;
/** Radius of the boom camera's horizontal collision circle. Comfortably over the near plane (0.05) plus its diagonal, well under the player circle. */
export const CAMERA_RADIUS = 0.18;
/** Clearance left between the camera and a hit obstacle/wall, beyond the camera circle itself. */
export const BOOM_CLEARANCE = 0.16;
/** Room podium diamond rotation, matching the player-collision podium App formerly built inline. */
export const ROOM_PODIUM_ROTATION = Math.PI / 4;

/** A movement/collision space, built once per world or room by App and reused by movement and boom queries. */
export interface CollisionSpace {
  readonly kind: 'world' | 'room';
  /** Player-collision solids. World: the live World.colliders array. Room: podium diamond plus decor, built once. */
  readonly colliders: readonly Collider[];
  /** Room rectangle in metres, including wall thickness tolerance none; present indoors only. */
  readonly room?: { readonly width: number; readonly length: number; readonly height?: number };
  /** Outdoor walk disc radius; present outdoors only. */
  readonly walkRadius?: number;
}

/** The same podium record App used to construct on every movement step. */
export function roomPodiumCollider(x = 0, z = 0): Collider {
  return { x, z, halfWidth: ROOM_PODIUM_HALF, halfDepth: ROOM_PODIUM_HALF, rotationY: ROOM_PODIUM_ROTATION };
}

/** Indoor space once per room. Sign is normally at the origin; passed through rather than assumed. */
export function roomCollisionSpace(width: number, length: number, sign: { x: number; z: number }, decor: readonly Collider[], height?: number): CollisionSpace {
  if (!(width > 0 && length > 0) || !Number.isFinite(width) || !Number.isFinite(length)) throw new Error('A room collision space needs positive finite width and length.');
  return { kind: 'room', colliders: [roomPodiumCollider(sign.x, sign.z), ...decor], room: { width, length, ...(height !== undefined ? { height } : {}) } };
}

/** Outdoor space. Uses World.colliders live, so hideHut/searchCabin mutations are seen without rebuilding anything. */
export function worldCollisionSpace(colliders: readonly Collider[], walkRadius: number): CollisionSpace {
  if (!(walkRadius > 0) || !Number.isFinite(walkRadius)) throw new Error('A world collision space needs a positive finite walk radius.');
  return { kind: 'world', colliders, walkRadius };
}

/** Exact player collision formerly inline in App.moveBy. Reuses collideAll/clampToRect/clampToDisc, no camera rules leak in. */
export function constrainPlayerPosition(next: Point, space: CollisionSpace): Point {
  const pushed = collideAll(next, PLAYER_RADIUS, space.colliders as Collider[]);
  if (space.kind === 'room' && space.room) return clampToRect(pushed, space.room.width / 2 - PLAYER_RADIUS, space.room.length / 2 - PLAYER_RADIUS);
  return clampToDisc(pushed, space.walkRadius ?? 0);
}

/** A boom-camera collision circle and path, in whatever frame the obstacles use. */
export interface BoomCollisionInput {
  readonly space: CollisionSpace;
  /** Avatar/rig horizontal position. */
  readonly origin: Point;
  /** Full desired horizontal camera displacement from origin, in world coordinates (rig yaw already applied). */
  readonly offset: Point;
  /** Camera collision circle. Defaults to CAMERA_RADIUS. */
  readonly radius?: number;
}

/** What stopped the boom first. `t` is the fraction of the desired horizontal offset at which the camera circle/bounds first meet it. */
export interface BoomCollisionHit {
  readonly kind: 'collider' | 'room' | 'walk-disc';
  /** Index into space.colliders for solid hits. */
  readonly index?: number;
  readonly t: number;
  /** Distance from avatar to that first touch, metres along the horizontal boom. */
  readonly distance: number;
}

/** Measured room for a boom. `full` means the desired offset is entirely clear; otherwise available is distance to first touch. */
export interface BoomCollisionResult {
  readonly desiredLength: number;
  /** Distance from avatar to first touch at full desired direction, or desiredLength when clear. */
  readonly available: number;
  /** First/nearest hit, or null when clear. */
  readonly hit: BoomCollisionHit | null;
  /** True when the avatar itself begins already intersecting a solid or outside the allowed bounds. */
  readonly avatarObstructed: boolean;
}

/**
 * First touch of the camera circle along the actual horizontal boom, without shortening it. Obstacles are treated as infinite-height in plan,
 * exactly like player collision; the camera is above the player's eye but below normal ceilings, and vertical terrain is handled separately.
 * A circular camera is kept at distance at least `radius` from each rotated box, in that box's own frame (same inverse-yaw transform as pushOutOfBox). Room bounds are the actual walls minus that radius; the walk disc is the same disc the player is clamped to, tested at the camera centre.
 */
export function boomCollision(input: BoomCollisionInput): BoomCollisionResult {
  const radius = input.radius ?? CAMERA_RADIUS;
  if (!(radius >= 0) || !Number.isFinite(radius)) throw new Error('Boom camera radius needs a finite non-negative number.');
  validatePoint(input.origin, 'origin');
  validatePoint(input.offset, 'offset');
  const L = Math.hypot(input.offset.x, input.offset.z);
  if (!(L > 1e-9)) return { desiredLength: 0, available: 0, hit: null, avatarObstructed: false };
  let best: BoomCollisionHit | null = null;
  const consider = (hit: BoomCollisionHit): void => {
    // Contact is computed from finite, validated boxes/offsets and stays in [0,1] by construction.
    const t = Math.max(0, Math.min(1, hit.t));
    if (!best || t < best.t) best = { ...hit, t, distance: t * L };
  };
  input.space.colliders.forEach((collider, index) => {
    const t = rayBoxContact(input.origin, input.offset, collider, radius);
    if (t !== null) consider({ kind: 'collider', index, t, distance: t * L });
  });
  const bounds = boundsContact(input.origin, input.offset, input.space, radius);
  if (bounds) consider(bounds);
  if (!best) return { desiredLength: L, available: L, hit: null, avatarObstructed: false };
  const hit = best as BoomCollisionHit;
  return { desiredLength: L, available: hit.t * L, hit, avatarObstructed: hit.t === 0 };
}

/**
 * Fraction of a segment at which moving point `p = origin + t·offset` first comes within `radius` of a rotated box, using the identical world→box
 * transform as pushOutOfBox. If the origin already is within radius, the first touch is t=0. No touch yields null. Height is intentionally ignored (plan collision).
 */
function rayBoxContact(origin: Point, offset: Point, box: Collider, radius: number): number | null {
  validateCollider(box);
  const cos = Math.cos(box.rotationY);
  const sin = Math.sin(box.rotationY);
  const dx = origin.x - box.x;
  const dz = origin.z - box.z;
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  const ldx = offset.x * cos - offset.z * sin;
  const ldz = offset.x * sin + offset.z * cos;
  // Broad phase: expanded rectangle is a necessary (not sufficient) condition for touching a rotated box, so it can reject most solids cheaply.
  const bx = box.halfWidth + radius, bz = box.halfDepth + radius;
  if ((Math.abs(ldx) < 1e-12 && Math.abs(lx) > bx) || (Math.abs(ldz) < 1e-12 && Math.abs(lz) > bz)) return null;
  // Exact phase: swept circle against the rectangle's real distance field. The expanded rectangle above would also count its square outer corners as touching,
  // although near a cabin corner a circle touches only once it is radius away from the actual corner. This finds that true first contact.
  return exactBoxContact(lx, lz, ldx, ldz, box.halfWidth, box.halfDepth, radius);
}

/** Exact swept-circle/OBB contact in rectangle-local coordinates. Returns first t in [0,1] at distance ≤ radius, or null. */
function exactBoxContact(lx: number, lz: number, ldx: number, ldz: number, hx: number, hz: number, radius: number): number | null {
  const r2 = radius * radius;
  const distance2 = (t: number): number => {
    const x = lx + t * ldx, z = lz + t * ldz;
    const dx = x - Math.max(-hx, Math.min(hx, x));
    const dz = z - Math.max(-hz, Math.min(hz, z));
    return dx * dx + dz * dz;
  };
  if (distance2(0) <= r2 + 1e-12) return 0; // avatar position already too close for the boom camera circle
  const cuts = new Set<number>([0, 1]);
  const addCuts = (start: number, delta: number, half: number): void => {
    if (Math.abs(delta) < 1e-12) return;
    for (const wall of [-half, half]) {
      const t = (wall - start) / delta;
      if (t > 0 && t < 1) cuts.add(t);
    }
  };
  addCuts(lx, ldx, hx);
  addCuts(lz, ldz, hz);
  const sorted = [...cuts].sort((a, b) => a - b);
  for (let i = 0; i < sorted.length - 1; i += 1) {
    const a = sorted[i], b = sorted[i + 1];
    const hit = quadraticIntervalRoot(distance2, a, b, r2);
    if (hit !== null) return hit;
  }
  return null;
}

/** First t in [a,b] where q(t) ≤ r², for the piecewise-quadratic distance field on this rectangle-region interval. */
function quadraticIntervalRoot(q: (t: number) => number, a: number, b: number, r2: number): number | null {
  if (q(a) <= r2 + 1e-10) return a;
  const mid = (a + b) / 2;
  const qa = q(a), qm = q(mid), qb = q(b);
  // Lagrange at mid: q(u) = A u² + B u + C, u = t - mid.
  const half = (b - a) / 2;
  const A = (qa + qb - 2 * qm) / (2 * half * half);
  const B = (qb - qa) / (2 * half);
  const C = qm - r2;
  if (Math.abs(A) < 1e-9) {
    // Squared distance along a line is quadratic or constant, never linear. For a constant field this interval either was already in contact (the caller/early distance check would have returned it) or remains out of contact for its whole length.
    return null;
  }
  const disc = B * B - 4 * A * C;
  if (disc < 0) return null; // convex quadratic never reaches r² in this interval
  const sqrt = Math.sqrt(disc);
  // Smaller root is first entry; the larger is exit. Accept only one in this interval and only if this is an entry (q goes from >r² to ≤r²).
  const roots = [(-B - sqrt) / (2 * A) + mid, (-B + sqrt) / (2 * A) + mid].sort((x, y) => x - y);
  for (const t of roots) if (t >= a - 1e-9 && t <= b + 1e-9 && q(Math.max(a, Math.min(b, t))) <= r2 + 1e-7) return Math.max(a, t);
  return null;
}

/** First leave of the allowed room rect/walk disc. Origin outside is t=0 (fail safe, never teleport camera across a wall to a farther legal region). */
function boundsContact(origin: Point, offset: Point, space: CollisionSpace, radius: number): BoomCollisionHit | null {
  if (space.kind === 'room') {
    if (!space.room) throw new Error('A room collision space needs room dimensions.');
    const hx = Math.max(0, space.room.width / 2 - radius);
    const hz = Math.max(0, space.room.length / 2 - radius);
    const outside = Math.abs(origin.x) > hx + 1e-9 || Math.abs(origin.z) > hz + 1e-9;
    if (outside) return { kind: 'room', t: 0, distance: 0 };
    const tx = axisExit(origin.x, offset.x, hx);
    const tz = axisExit(origin.z, offset.z, hz);
    const t = Math.min(tx, tz);
    return t <= 1 ? { kind: 'room', t, distance: t * Math.hypot(offset.x, offset.z) } : null;
  }
  const R = space.walkRadius;
  if (!(typeof R === 'number' && R > 0 && Number.isFinite(R))) throw new Error('A world collision space needs a positive finite walk radius.');
  const ox = origin.x, oz = origin.z;
  if (Math.hypot(ox, oz) > R + 1e-9) return { kind: 'walk-disc', t: 0, distance: 0 };
  const a = offset.x * offset.x + offset.z * offset.z;
  if (a < 1e-12) return null;
  const b = 2 * (ox * offset.x + oz * offset.z);
  const c = ox * ox + oz * oz - R * R;
  // With origin inside a disc this discriminant is exactly a·(R² - |o×D|²/a)·4 ≥ 0; clamp only floating underflow.
  const disc = Math.max(0, b * b - 4 * a * c);
  const exit = (-b + Math.sqrt(disc)) / (2 * a);
  return exit <= 1 ? { kind: 'walk-disc', t: Math.max(0, exit), distance: Math.max(0, exit) * Math.sqrt(a) } : null;
}

/** t at which a coordinate leaves ±half in its direction of travel, or Infinity if never within the segment. */
function axisExit(start: number, delta: number, half: number): number {
  if (Math.abs(delta) < 1e-12) return Infinity;
  const wall = delta > 0 ? half : -half;
  return (wall - start) / delta; // direction selects the wall ahead, and origin is known inside the rect, so this is non-negative
}

function validatePoint(point: Point, field: string): void {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.z)) throw new Error(`Boom collision ${field} needs finite x and z.`);
}

function validateCollider(box: Collider): void {
  const values = [box.x, box.z, box.halfWidth, box.halfDepth, box.rotationY];
  if (values.some((value) => !Number.isFinite(value)) || box.halfWidth < 0 || box.halfDepth < 0) throw new Error('Boom collision needs colliders with finite position/rotation and non-negative half sizes.');
}
