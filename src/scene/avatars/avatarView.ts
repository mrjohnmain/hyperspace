/**
 * Pure third-person view maths for the existing App rig graph. Nothing here imports Three.js, reads storage,
 * touches the DOM or consults the world; it only turns a validated choice and rig pose into numbers.
 *
 * Renderer contract taken from App.ts as it is today:
 *   - the rig is a Group at the avatar/player feet position; rig.rotation.y = yaw;
 *   - the camera is a child of that rig at local (0, EYE_HEIGHT=1.6, 0);
 *   - forward in rig-local space is (0, 0, -1), and pitch is camera.rotation.x about local X.
 * With THREE.Euler order XYZ on the camera child, local +X is screen right and +Y is up. The rig's local axes map to world by
 *   x_world = cos(yaw) * x_local + sin(yaw) * z_local,
 *   z_world = -sin(yaw) * x_local + cos(yaw) * z_local,
 * which is exactly THREE.Group.rotation.y = yaw. rigForward(yaw) below is local (0,0,-1) through that map.
 *
 * Drop the returned localPosition/localRotation into that same camera child (position.set(...), rotation.x = ...).
 * Do not additionally parent a camera to the avatar, rotate the avatar with pitch, or move the rig by these offsets:
 * the avatar is a child of the rig at local origin and always faces rig-forward; the offsets are camera-only.
 * worldPosition/worldRotation are provided for tests or a future world-space camera, equivalent to placing a camera in the scene.
 * worldRotation has order YXZ because world orientation is rig yaw followed by camera pitch, Q = Qy(yaw) * Qx(pitch).
 *
 * First person (avatar null) is exactly the old child: local (0,1.6,0) and rotation.x = pitch, with no bias.
 * Third person puts the camera on the character's right shoulder (+X local), above the head and behind it (+Z local,
 * opposite forward), and looks with the same independent pitch controls, mildly biased downward by default.
 * The avatar does not aim, scale or move the camera.
 */
import { isAvatarId, type AvatarId } from './catalog';

/** Exact first-person eye height in App.ts. */
export const EYE_HEIGHT = 1.6;
/** Exact pitch clamp in App.ts, radians. */
export const PITCH_LIMIT = 1.4;
/** Third-person defaults, rig-local metres: character right, above feet, behind the face. */
export const THIRD_PERSON_OFFSET = Object.freeze({ right: 0.55, up: 2.15, back: 3.0 } as const);
/** A small downward trim so the figure sits comfortably in frame; pitch input remains independent. */
export const DEFAULT_PITCH_BIAS = -0.02;
/** Below this actual back distance a view is cramped; exposed for main policy, never silently enforced. */
export const MIN_BOOM = 1.2;
/** Gap kept between the camera and a reported obstruction when limited. */
export const BOOM_MARGIN = 0.2;

/** A 3D point or vector in rig-local or world space. Structurally compatible with the fields of a THREE.Vector3. */
export interface ViewVec3 { readonly x: number; readonly y: number; readonly z: number; }
/** Camera Euler in local child space. Only x is ever nonzero. */
export interface LocalRotation { readonly x: number; readonly y: number; readonly z: number; readonly order: 'XYZ'; }
/** Camera Euler in world space: yaw then pitch. */
export interface WorldRotation { readonly x: number; readonly y: number; readonly z: number; readonly order: 'YXZ'; }

/** Rig-local forward, (0,0,-1) rotated by yaw. */
export function rigForward(yaw: number): ViewVec3 {
  assertFinite(yaw, 'yaw');
  return { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) };
}
/** Rig-local right, (+1,0,0) rotated by yaw. This is screen/camera right, not the avatar's left. */
export function rigRight(yaw: number): ViewVec3 {
  assertFinite(yaw, 'yaw');
  return { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) };
}
/** Local-to-world for a rig child point, matching THREE.Group.rotation.y exactly. */
export function rigLocalToWorld(yaw: number, local: ViewVec3, origin: ViewVec3 = ZERO): ViewVec3 {
  assertYawAndVec(yaw, local, 'local point');
  assertVec(origin, 'rig origin');
  return {
    x: origin.x + Math.cos(yaw) * local.x + Math.sin(yaw) * local.z,
    y: origin.y + local.y,
    z: origin.z - Math.sin(yaw) * local.x + Math.cos(yaw) * local.z,
  };
}

const ZERO: ViewVec3 = Object.freeze({ x: 0, y: 0, z: 0 });

export interface BoomInput {
  /** Back distance wanted with no obstruction. Defaults to THIRD_PERSON_OFFSET.back. Must be finite and >= 0. */
  readonly desiredBack?: number;
  /**
   * Largest back offset the space ahead of/behind the camera allows, in the same units as desiredBack (rig-local +Z).
   * Undefined/null/Infinity mean unobstructed. Finite values below desiredBack limit the boom. Negative means the
   * obstruction is at or behind the avatar plane and yields a zero boom. NaN/-Infinity are rejected.
   * This is deliberately not a collider: the App must obtain this from rooms/rays/colliders later and pass it in.
   */
  readonly available?: number | null;
  /** Clearance subtracted only when limited. Defaults to BOOM_MARGIN; must be finite and >= 0. */
  readonly margin?: number;
  /** Cramped-view threshold reported to main. Defaults to MIN_BOOM; must be finite and >= 0. Never clamps the result up. */
  readonly minBack?: number;
}

export interface BoomResult {
  /** Requested back distance before collision. */
  readonly desiredBack: number;
  /** Nearest obstruction allowance after normalizing no-obstruction to null; negative finite values are kept for diagnosis. */
  readonly available: number | null;
  /** Actual camera back offset to use. Never negative, never rounded up to minBack. */
  readonly back: number;
  /** Margin actually applied (only subtracted when limited). */
  readonly margin: number;
  /** Threshold reported by meetsMinimum/belowMinimum. */
  readonly minBack: number;
  /** True when a finite allowance is strictly below desiredBack. Exactly equal is a tie and keeps the full boom. */
  readonly limited: boolean;
  /** Actual/requested distance, 1 when full, 0 when blocked. */
  readonly quality: number;
  /** Requested minus actual, in metres. */
  readonly shortfall: number;
  /** True when the actual boom is at least minBack (within float tolerance), even if limited. */
  readonly meetsMinimum: boolean;
  /** Inverse of meetsMinimum; a policy hint to fall back to first person, not an action taken here. */
  readonly belowMinimum: boolean;
}

/**
 * Turns a nearest-obstruction allowance into a camera boom. It knows nothing about walls, rooms, colliders,
 * avatars or three dimensions beyond this scalar. Full boom when unobstructed or when the allowance ties/exceeds
 * desiredBack. Limited otherwise: max(0, available - margin). The result is never padded up to minBack: if the space
 * only allows 0.6 m behind the character, the camera gets 0.6 m and meetsMinimum=false so main can choose first person.
 */
export function boomFor(input: BoomInput = {}): BoomResult {
  if (!input || typeof input !== 'object') throw new Error('boomFor needs an object with optional desiredBack, available, margin and minBack.');
  const desiredBack = input.desiredBack === undefined ? THIRD_PERSON_OFFSET.back : nonNegativeMeasure(input.desiredBack, 'desiredBack');
  const margin = input.margin === undefined ? BOOM_MARGIN : nonNegativeMeasure(input.margin, 'margin');
  const minBack = input.minBack === undefined ? MIN_BOOM : nonNegativeMeasure(input.minBack, 'minBack');
  const available = normalizeAvailable(input.available);
  const limited = available !== null && available < desiredBack;
  const back = limited ? Math.max(0, available - margin) : desiredBack;
  const quality = desiredBack > 0 ? back / desiredBack : 1;
  const shortfall = desiredBack - back;
  const meetsMinimum = back + 1e-9 >= minBack;
  return { desiredBack, available, back, margin, minBack, limited, quality, shortfall, meetsMinimum, belowMinimum: !meetsMinimum };
}

/** Partial third-person offsets; omitted fields use THIRD_PERSON_OFFSET. Back may later be limited by boomFor(). */
export interface ThirdPersonOffset { readonly right: number; readonly up: number; readonly back: number; }

/** Input for one frame/pose. All fields are optional; omission means a plain first-person view at yaw/pitch 0. */
export interface AvatarViewInput {
  /** A validated catalog id, or null/omitted for the original first-person view. Anything else throws. */
  readonly avatar?: AvatarId | null;
  /** Rig yaw in radians, as assigned to rig.rotation.y. Not normalized away; any finite value is accepted. */
  readonly yaw?: number;
  /** Camera pitch in radians before any third-person bias, as kept by App's pitch state. */
  readonly pitch?: number;
  /** Rig feet/physics position in world. Defaults to origin. The avatar/rig origin is unchanged by the camera offset. */
  readonly rigOrigin?: ViewVec3;
  /** Third-person offsets. Back is the desired back before boom; right is character-local +X; up is metres above feet. */
  readonly offsets?: Partial<ThirdPersonOffset>;
  /** Added to pitch only in third person, then clamped to ±PITCH_LIMIT. Defaults to DEFAULT_PITCH_BIAS. */
  readonly pitchBias?: number;
  /** Obstruction allowance, passed to boomFor() with desiredBack = offsets.back. Ignored in first person. */
  readonly boom?: Omit<BoomInput, 'desiredBack'>;
}

/** The horizontal component of a camera boom, for a future collision cast against world geometry. */
export interface HorizontalBoom {
  /** Actual back offset after boom, same as offset.back. */
  readonly back: number;
  /** Sideways offset, unchanged by boom. */
  readonly right: number;
  /** Length of (right, back) in the rig-local XZ plane. */
  readonly distance: number;
  /** World-space horizontal offset from avatar/rig origin to camera projection, metres. */
  readonly worldOffset: ViewVec3;
  /** World-space unit direction of worldOffset, or {x:0,y:0,z:0} when distance is zero. */
  readonly worldDirection: ViewVec3;
}

export interface AvatarView {
  /** Which output was produced. */
  readonly mode: 'first-person' | 'third-person';
  /** The avatar being viewed, or null for first person. */
  readonly avatar: AvatarId | null;
  /** Rig yaw exactly as supplied (default 0). Assign this to rig.rotation.y. */
  readonly yaw: number;
  /** Effective camera pitch after mode-specific bias and clamp. Assign to camera.rotation.x. */
  readonly pitch: number;
  /** Drop into the camera child of the rig. First person is exactly (0,1.6,0). */
  readonly localPosition: ViewVec3;
  /** Drop into the camera child. Only x is nonzero; order XYZ matches Three camera child Euler. */
  readonly localRotation: LocalRotation;
  /** Camera position in world for a future world-space camera; rigOrigin plus localPosition through yaw. */
  readonly worldPosition: ViewVec3;
  /** Camera orientation in world, Q = Qy(yaw) * Qx(pitch). */
  readonly worldRotation: WorldRotation;
  /** Avatar/rig faces rig-forward at this yaw, independent of camera pitch and offsets. */
  readonly avatarYaw: number;
  /** World direction the avatar faces: local -Z through yaw. Horizontal unit vector. */
  readonly avatarFacing: ViewVec3;
  /** Camera right in world: local +X through yaw. */
  readonly cameraRight: ViewVec3;
  /** Actual camera offset applied in third person; first person is {right:0, up:EYE_HEIGHT, back:0}. */
  readonly offset: ThirdPersonOffset;
  /** Boom metrics when a third-person boom was requested, otherwise null. First person never limits anything. */
  readonly boom: BoomResult | null;
  /** Horizontal boom geometry after any limit; zero in first person. */
  readonly horizontalBoom: HorizontalBoom;
}

/**
 * Computes one camera pose. This is the whole selection policy: null -> first person, a catalog id -> third person.
 * It does not create, move, scale or rotate an avatar mesh; main parents the built avatar at the rig origin with
 * rotation.y = 0 inside the rig (so its world yaw is rig yaw) and assigns these camera numbers separately.
 * Because localPosition/localRotation are for the existing camera child, applying them never changes rig position or avatar pose.
 */
export function avatarView(input: AvatarViewInput = {}): AvatarView {
  if (!input || typeof input !== 'object') throw new Error('avatarView needs an object with optional avatar, yaw, pitch, rigOrigin, offsets, pitchBias and boom.');
  const avatar = input.avatar === undefined ? null : input.avatar;
  if (avatar !== null && !isAvatarId(avatar)) throw new Error(`Cannot view avatar ${stringify(avatar)}: expected null or one of the catalog avatars.`);
  const yaw = input.yaw === undefined ? 0 : finite(input.yaw, 'yaw');
  const inputPitch = input.pitch === undefined ? 0 : finite(input.pitch, 'pitch');
  const rigOrigin = input.rigOrigin === undefined ? ZERO : input.rigOrigin;
  assertVec(rigOrigin, 'rig origin');
  const right = input.offsets?.right === undefined ? THIRD_PERSON_OFFSET.right : finite(input.offsets.right, 'offsets.right');
  const up = input.offsets?.up === undefined ? THIRD_PERSON_OFFSET.up : nonNegative(input.offsets.up, 'offsets.up');
  const desiredBack = input.offsets?.back === undefined ? THIRD_PERSON_OFFSET.back : nonNegative(input.offsets.back, 'offsets.back');
  const pitchBias = input.pitchBias === undefined ? DEFAULT_PITCH_BIAS : finite(input.pitchBias, 'pitchBias');

  if (avatar === null) {
    const pitch = clamp(inputPitch, -PITCH_LIMIT, PITCH_LIMIT);
    return finishView('first-person', null, yaw, pitch, rigOrigin, { right: 0, up: EYE_HEIGHT, back: 0 }, null);
  }
  const boom = input.boom === undefined ? null : boomFor({ ...input.boom, desiredBack });
  const offset = { right, up, back: boom?.back ?? desiredBack };
  const pitch = clamp(inputPitch + pitchBias, -PITCH_LIMIT, PITCH_LIMIT);
  return finishView('third-person', avatar, yaw, pitch, rigOrigin, offset, boom);
}

function finishView(mode: 'first-person' | 'third-person', avatar: AvatarId | null, yaw: number, pitch: number, rigOrigin: ViewVec3, offset: ThirdPersonOffset, boom: BoomResult | null): AvatarView {
  const localPosition = { x: offset.right, y: offset.up, z: offset.back };
  const localRotation: LocalRotation = { x: pitch, y: 0, z: 0, order: 'XYZ' };
  const worldPosition = rigLocalToWorld(yaw, localPosition, rigOrigin);
  const forward = rigForward(yaw);
  const cameraRight = rigRight(yaw);
  const worldOffset = rigLocalToWorld(yaw, { x: offset.right, y: 0, z: offset.back }, { x: 0, y: 0, z: 0 });
  const distance = Math.hypot(offset.right, offset.back);
  const worldDirection = distance > 0 ? { x: worldOffset.x / distance, y: 0, z: worldOffset.z / distance } : { x: 0, y: 0, z: 0 };
  return {
    mode,
    avatar,
    yaw,
    pitch,
    localPosition,
    localRotation,
    worldPosition,
    worldRotation: { x: pitch, y: yaw, z: 0, order: 'YXZ' },
    avatarYaw: yaw,
    avatarFacing: forward,
    cameraRight,
    offset,
    boom,
    horizontalBoom: { back: offset.back, right: offset.right, distance, worldOffset, worldDirection },
  };
}

function clamp(value: number, min: number, max: number): number { return Math.min(max, Math.max(min, value)); }
function finite(value: number, field: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`avatarView ${field} needs a finite number, received ${String(value)}.`);
  return value;
}
function nonNegative(value: number, field: string): number {
  return nonNegativeMeasure(value, field, 'avatarView');
}
function nonNegativeMeasure(value: number, field: string, prefix = 'boomFor'): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`${prefix} ${field} needs a finite number, received ${String(value)}.`);
  if (value < 0) throw new Error(`${prefix} ${field} needs a distance >= 0, received ${value}.`);
  return value;
}
function assertFinite(value: number, field: string): void { finite(value, field); }
function assertVec(vec: ViewVec3, field: string): void {
  if (!vec || typeof vec !== 'object') throw new Error(`avatarView ${field} needs an object with finite x, y and z.`);
  finite(vec.x, `${field} x`); finite(vec.y, `${field} y`); finite(vec.z, `${field} z`);
}
function assertYawAndVec(yaw: number, vec: ViewVec3, field: string): void { assertFinite(yaw, 'yaw'); assertVec(vec, field); }
function normalizeAvailable(available: number | null | undefined): number | null {
  if (available === undefined || available === null || available === Infinity) return null;
  if (typeof available !== 'number' || !Number.isFinite(available)) throw new Error(`boomFor available needs a finite distance, null or Infinity, received ${String(available)}.`);
  return available;
}
function stringify(value: unknown): string {
  if (typeof value === 'symbol') return value.toString();
  try { return JSON.stringify(value) ?? String(value); } catch { return String(value); }
}
