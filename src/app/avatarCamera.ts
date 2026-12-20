/**
 * Combines selection presence with the pure third-person view and real collision into one per-frame camera decision. App supplies the current
 * rig pose, the room/world collision space and terrain; this module returns numbers to drop into the existing camera child plus what to do with the avatar.
 * It is intentionally renderer/DOM free. No camera pose is stored in the session/pose: everything here is derived each frame/change from rig + selection.
 *
 * Collision/view policy, chosen for this integration rather than inherited silently:
 *   • default offsets are exactly avatarView's +0.55 right, +2.15 up, +3.00 back; pitch is independent with -0.02 bias, clamped ±1.4.
 *   • the physical boom is the whole horizontal shoulder+back vector, not merely its z component. Its world direction comes from rig yaw.
 *   • a camera circle (CAMERA_RADIUS) is pushed to first touch along that vector using the live player-collision solids, actual room walls minus that radius, or the world walk disc.
 *   • clear space keeps the full boom; on a hit it becomes max(0, available - BOOM_CLEARANCE), where available is distance to first contact (boomFor does the same for the full vector).
 *   • if the resulting *back* component is under CRAMPED_BACK (~1.1 m), the view is physically cramped: use the ordinary first-person camera exactly and hide the avatar for this view only. Selection stays chosen and it reappears as soon as the boom is clear again.
 *   • first person with no selection is always exact existing behaviour, even if options/collision/terrain are supplied; XR bypasses desktop boom entirely and hides the avatar.
 */
import { THIRD_PERSON_OFFSET, DEFAULT_PITCH_BIAS, avatarView, boomFor, rigLocalToWorld, type AvatarView, type BoomResult } from '../scene/avatars/avatarView';
import type { AvatarId } from '../scene/avatars/catalog';
import { CAMERA_RADIUS, BOOM_CLEARANCE, boomCollision, type BoomCollisionResult, type CollisionSpace } from './avatarCollision';

/** Actual back, in metres, below which a third-person view would put the camera too close to read as behind the avatar. Selection remains; only this frame's view falls back. */
export const CRAMPED_BACK = 0.45;
/** Minimum height of the boom camera above outdoor terrain at its target, above its desired 2.15 m rig-local height. */
export const TERRAIN_CLEARANCE = 0.25;

/** Optional tuning, all in metres/radians. App normally uses defaults; tests and screenshot diagnosis can vary them without editing view semantics. */
export interface AvatarCameraConstants {
  readonly right: number;
  readonly up: number;
  readonly back: number;
  readonly pitchBias: number;
  readonly cameraRadius: number;
  readonly boomMargin: number;
  readonly crampedBack: number;
  readonly terrainClearance: number;
}
export const DEFAULT_AVATAR_CAMERA: AvatarCameraConstants = Object.freeze({
  right: THIRD_PERSON_OFFSET.right,
  up: THIRD_PERSON_OFFSET.up,
  back: THIRD_PERSON_OFFSET.back,
  pitchBias: DEFAULT_PITCH_BIAS,
  cameraRadius: CAMERA_RADIUS,
  boomMargin: BOOM_CLEARANCE,
  crampedBack: CRAMPED_BACK,
  terrainClearance: TERRAIN_CLEARANCE,
});

/** Everything App knows for one camera update. */
export interface AvatarCameraInput {
  readonly selection: AvatarId | null;
  /** Presenting an XR session: preserve headset camera semantics, hide avatar, do not boom. Selection persists outside this call. */
  readonly xr?: boolean;
  readonly yaw: number;
  readonly pitch: number;
  /** Rig feet/physics position. Local camera offset is relative to this, as in avatarView. */
  readonly rigOrigin: { readonly x: number; readonly y: number; readonly z: number };
  /** Current movement space; omitted only in tests/callers that deliberately have no world query. Real App always passes it in desktop/flat view. */
  readonly space?: CollisionSpace;
  /** Outdoor terrain height at world x,z; ignored indoors/first person. */
  readonly heightAt?: (x: number, z: number) => number;
  /** Indoor ceiling height in metres, if known; caps the raised camera below it. Rooms are normally far above 2.15. */
  readonly ceilingHeight?: number;
  /** Constant overrides, merged with defaults. */
  readonly constants?: Partial<AvatarCameraConstants>;
}

/** Why a selected avatar is briefly first person. */
export type FallbackReason = 'cramped-boom' | null;

/** One fully derived desktop view, or an XR pass-through marker. `view` is null only in XR. */
export interface AvatarCameraOutput {
  readonly mode: 'first-person' | 'third-person' | 'first-person-fallback' | 'xr';
  readonly selection: AvatarId | null;
  /** False when no avatar exists to show, in XR, or during cramped fallback. True only when actually shown in third person. */
  readonly avatarVisible: boolean;
  /** Camera-child numbers for desktop/flat; null in XR because headset pose is untouched. */
  readonly view: AvatarView | null;
  /** Desired and actual local horizontal offsets before/after boom. In fallback these are the actual measured cramped values, though camera ignores them. */
  readonly desired: { readonly right: number; readonly up: number; readonly back: number };
  readonly actual: { readonly right: number; readonly up: number; readonly back: number };
  /** Collision measurement and boomFor result for third-person attempts; null when no boom was needed. */
  readonly collision: BoomCollisionResult | null;
  readonly boom: BoomResult | null;
  /** Back distance actually available before policy, for diagnostics; equals desired when clear. */
  readonly availableBack: number | null;
  readonly fallbackReason: FallbackReason;
  /** Vertical lift applied over desired up to clear target terrain, in metres. */
  readonly terrainLift: number;
}

/** Computes one camera decision. Pure and allocation-light except the returned result/view; no scene objects are touched. */
export function avatarCamera(input: AvatarCameraInput): AvatarCameraOutput {
  validateCameraInput(input);
  const constants = { ...DEFAULT_AVATAR_CAMERA, ...input.constants };
  validateConstants(constants);
  const selection = input.selection;
  const desired = { right: constants.right, up: constants.up, back: constants.back };
  if (input.xr) {
    return { mode: 'xr', selection, avatarVisible: false, view: null, desired, actual: { right: 0, up: constants.up, back: 0 }, collision: null, boom: null, availableBack: null, fallbackReason: null, terrainLift: 0 };
  }
  if (selection === null) return firstPerson(input, desired, 'first-person', null, null, null, null);
  // Desktop/flat third-person attempt. The physical boom rotates with rig yaw, exactly as the camera child will.
  const worldOffset = rigLocalToWorld(input.yaw, { x: desired.right, y: 0, z: desired.back }, { x: 0, y: 0, z: 0 });
  const boomDistance = Math.hypot(worldOffset.x, worldOffset.z);
  let collision: BoomCollisionResult | null = null;
  if (input.space) collision = boomCollision({ space: input.space, origin: { x: input.rigOrigin.x, z: input.rigOrigin.z }, offset: { x: worldOffset.x, z: worldOffset.z }, radius: constants.cameraRadius });
  const available = collision?.available ?? boomDistance;
  // Reuse the shared boom decision, measured along the full physical boom rather than duplicating shortening rules here.
  const boom = boomFor({ desiredBack: boomDistance, available, margin: constants.boomMargin, minBack: 0 });
  const scale = boomDistance > 1e-9 ? boom.back / boomDistance : 0;
  const actual = { right: desired.right * scale, up: desired.up, back: desired.back * scale };
  if (actual.back + 1e-9 < constants.crampedBack) {
    // Physically cramped: show the ordinary eye camera, exactly, and hide only the model. The selection is not cleared.
    // Keep measured boom diagnostics so tests/screenshots can say why, but the live camera does not use them.
    return firstPerson(input, desired, 'first-person-fallback', selection, collision, boom, actual, available, 'cramped-boom');
  }
  const view = avatarView({
    avatar: selection,
    yaw: input.yaw,
    pitch: input.pitch,
    rigOrigin: input.rigOrigin,
    offsets: { right: actual.right, up: actual.up, back: actual.back },
    pitchBias: constants.pitchBias,
  });
  const terrainLift = liftOverTerrain(view.worldPosition, input, constants.terrainClearance, view.localPosition.y);
  // avatarView created a fresh object; adjust its camera up and world y without recomputing yaw/pitch.
  const liftedView = terrainLift === 0 ? view : {
    ...view,
    localPosition: { ...view.localPosition, y: view.localPosition.y + terrainLift },
    worldPosition: { ...view.worldPosition, y: view.worldPosition.y + terrainLift },
  };
  const ceilingClamped = clampBelowCeiling(liftedView, input);
  return {
    mode: 'third-person', selection, avatarVisible: true, view: ceilingClamped, desired, actual: { ...actual, up: ceilingClamped.localPosition.y }, collision, boom,
    availableBack: available * (boomDistance > 1e-9 ? desired.back / boomDistance : 0),
    fallbackReason: null, terrainLift,
  };
}

function firstPerson(
  input: AvatarCameraInput,
  desired: { right: number; up: number; back: number },
  mode: 'first-person' | 'first-person-fallback',
  selection: AvatarId | null,
  collision: BoomCollisionResult | null,
  boom: BoomResult | null,
  actual: { right: number; up: number; back: number } | null = null,
  available = 0,
  fallbackReason: FallbackReason = null,
): AvatarCameraOutput {
  const view = avatarView({ avatar: null, yaw: input.yaw, pitch: input.pitch, rigOrigin: input.rigOrigin });
  return {
    mode, selection, avatarVisible: false, view, desired,
    actual: actual ?? { right: 0, up: view.localPosition.y, back: 0 },
    collision, boom,
    availableBack: collision ? available * (Math.hypot(desired.right, desired.back) > 1e-9 ? desired.back / Math.hypot(desired.right, desired.back) : 0) : null,
    fallbackReason, terrainLift: 0,
  };
}

function liftOverTerrain(world: { x: number; y: number; z: number }, input: AvatarCameraInput, clearance: number, localY: number): number {
  if (!input.heightAt) return 0; // rooms use floor y = rigOrigin.y, no terrain query indoors.
  const floor = input.heightAt(world.x, world.z);
  if (!Number.isFinite(floor)) return 0; // defensive: a bad environment must not send the camera to NaN; real environments are finite.
  const desiredRigY = input.rigOrigin.y + localY; // localY is desired up before lifting
  return Math.max(0, floor + clearance - desiredRigY);
}

function clampBelowCeiling(view: AvatarView, input: AvatarCameraInput): AvatarView {
  const ceiling = input.ceilingHeight;
  if (ceiling === undefined || !Number.isFinite(ceiling) || ceiling <= 0) return view;
  const maxLocalY = Math.max(0, ceiling - 0.12 - input.rigOrigin.y); // 12 cm below ceiling; never negative
  if (view.localPosition.y <= maxLocalY) return view;
  const newY = maxLocalY;
  return { ...view, localPosition: { ...view.localPosition, y: newY }, worldPosition: { ...view.worldPosition, y: input.rigOrigin.y + newY } };
}

function validateCameraInput(input: AvatarCameraInput): void {
  if (!input || typeof input !== 'object') throw new Error('avatarCamera needs an input object.');
  if (input.selection !== null && (typeof input.selection !== 'string' || !/^[a-z][a-z0-9-]*$/.test(input.selection))) throw new Error('avatarCamera selection needs null or a lower-case avatar id.'); // registry membership is the caller's/runtime's job; this only rejects garbage that cannot index anything.
  if (!Number.isFinite(input.yaw)) throw new Error('avatarCamera yaw needs a finite number.');
  if (!Number.isFinite(input.pitch)) throw new Error('avatarCamera pitch needs a finite number.');
  for (const [field, value] of Object.entries(input.rigOrigin ?? {})) if (!Number.isFinite(value)) throw new Error(`avatarCamera rig origin ${field} needs a finite number.`);
  if (!input.rigOrigin) throw new Error('avatarCamera rig origin needs x, y and z.');
}

function validateConstants(constants: AvatarCameraConstants): void {
  const entries = Object.entries(constants) as [keyof AvatarCameraConstants, number][];
  for (const [key, value] of entries) if (!Number.isFinite(value)) throw new Error(`avatarCamera constant ${key} needs a finite number.`);
  if (constants.up < 0 || constants.back < 0 || constants.cameraRadius < 0 || constants.boomMargin < 0 || constants.crampedBack < 0 || constants.terrainClearance < 0) throw new Error('avatarCamera distances and radii must be non-negative.');
}

/** Target solved by the debug/aim helpers, for tests and App. `pitch` is App's stored pre-bias pitch. */
export interface AvatarAimResult {
  readonly yaw: number;
  readonly pitch: number;
  /** Final camera decision at the solved pose. */
  readonly camera: AvatarCameraOutput;
}

/**
 * Solves rig yaw/stored pitch so the *actual boom camera* (after collision/fallback) looks at a world point.
 * A naive rig-eye yaw is wrong up to the shoulder offset's angle; instead we iterate: measured camera position → yaw/pitch toward target → reboom.
 * A few iterations settle normal distances because the offset is ≤3 m; this runs only on aim/debug actions, never per frame. First person solves exactly in one step, and a fallback view is the ordinary eye camera.
 * Returns the solved pose and final camera output; App still assigns rig yaw/pitch itself and calls applyOrientation.
 */
export function aimAvatarCamera(input: {
  readonly selection: AvatarId | null;
  readonly xr?: boolean;
  readonly rigOrigin: { readonly x: number; readonly y: number; readonly z: number };
  readonly target: { readonly x: number; readonly y: number; readonly z: number };
  readonly space?: CollisionSpace;
  readonly heightAt?: (x: number, z: number) => number;
  readonly ceilingHeight?: number;
  readonly initialYaw?: number;
  readonly initialPitch?: number;
  readonly constants?: Partial<AvatarCameraConstants>;
}): AvatarAimResult {
  if (![input.target.x, input.target.y, input.target.z].every(Number.isFinite)) throw new Error('aimAvatarCamera target needs finite x, y and z.');
  let yaw = Number.isFinite(input.initialYaw) ? input.initialYaw! : Math.atan2(-(input.target.x - input.rigOrigin.x), -(input.target.z - input.rigOrigin.z));
  let pitch = Number.isFinite(input.initialPitch) ? input.initialPitch! : 0;
  let camera = avatarCamera({ selection: input.selection, xr: input.xr, yaw, pitch, rigOrigin: input.rigOrigin, space: input.space, heightAt: input.heightAt, ceilingHeight: input.ceilingHeight, constants: input.constants });
  for (let i = 0; i < 16; i += 1) {
    if (!camera.view) break; // XR does not aim through desktop boom; caller keeps headset semantics.
    const dx = input.target.x - camera.view.worldPosition.x;
    const dy = input.target.y - camera.view.worldPosition.y;
    const dz = input.target.z - camera.view.worldPosition.z;
    const horizontal = Math.hypot(dx, dz);
    if (horizontal < 1e-6 && Math.abs(dy) < 1e-6) break; // target is the camera; keep pose rather than NaN.
    const nextYaw = Math.atan2(-dx, -dz);
    const actualPitch = Math.atan2(dy, horizontal);
    const bias = camera.mode === 'third-person' ? (input.constants?.pitchBias ?? DEFAULT_PITCH_BIAS) : 0;
    const nextPitch = clampPitch(actualPitch - bias);
    const sameYaw = Math.abs(wrapPi(nextYaw - yaw)) < 1e-5;
    const samePitch = Math.abs(nextPitch - pitch) < 1e-5;
    yaw = nextYaw; pitch = nextPitch;
    camera = avatarCamera({ selection: input.selection, xr: input.xr, yaw, pitch, rigOrigin: input.rigOrigin, space: input.space, heightAt: input.heightAt, ceilingHeight: input.ceilingHeight, constants: input.constants });
    if (sameYaw && samePitch) break;
  }
  return { yaw, pitch, camera };
}

function clampPitch(pitch: number): number { return Math.max(-1.4, Math.min(1.4, pitch)); } // matches PITCH_LIMIT in avatarView/App; no import cycle for a two-line clamp.
function wrapPi(angle: number): number { return Math.atan2(Math.sin(angle), Math.cos(angle)); }
