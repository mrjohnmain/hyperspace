/**
 * The contract every profession avatar keeps. Avatars are friendly, non-realistic caricatures of
 * jobs, not real people, officials, badges, medical-snake emblems, brands or lettering. Geometry is
 * always made from the same axes: the character stands on the floor at y = 0, centred at x = 0, and
 * its face looks along local -Z. A viewer with a default rig yaw sees the figure's back when placed
 * on the rig, which is what the third-person view is for; the front is still fully modelled so that
 * the figure is whole from any side.
 *
 * Styles are found automatically: any module in ./styles whose default export is an adapter is
 * registered. See ./registry.ts. Catalog labels and descriptions live in ./catalog.ts, apart from
 * Three.js, so the settings side of a future integration can read them without bringing in a renderer.
 *
 * This module only declares types and a pass-through helper. It has no runtime Three.js dependency,
 * and importing it cannot build geometry, touch the network, storage, time or randomness.
 */
import type * as THREE from 'three';
import type { AvatarId } from './catalog';

/** One point or size in the avatar's local metres: x across, y up from the floor, z along the face axis (front is -Z). */
export type AvatarVec3 = readonly [number, number, number];
/** Euler rotation in radians, applied X then Y then Z by the parts builder. */
export type AvatarEuler = readonly [number, number, number];

/**
 * The small vocabulary an adapter may build with. Each call is one named, literal part; the
 * assembler merges pieces that share a colour into one mesh per colour, preserving vertex colours.
 * Tags are unique within an avatar and are kept on the resulting meshes for inspection/integration.
 * All numbers must be finite; sizes/radii/heights must be positive; colours must be 0x000000..0xffffff.
 * No textures, images, canvas, fonts, external assets, clocks or random sources exist here.
 */
export interface AvatarBuilder {
  /** A low-poly ball, optionally ellipsoid by giving [radiusX, radiusY, radiusZ]. */
  ball(tag: string, center: AvatarVec3, radius: number | AvatarVec3, color: number, rotation?: AvatarEuler): void;
  /** A box centred at `center`, sized [width, height, depth], optionally rotated. */
  box(tag: string, center: AvatarVec3, size: AvatarVec3, color: number, rotation?: AvatarEuler): void;
  /** A thin box, given width across x, depth across z and thickness up y. */
  plate(tag: string, center: AvatarVec3, width: number, depth: number, thickness: number, color: number, rotation?: AvatarEuler): void;
  /** A cylinder whose unrotated axis is y. Radii may taper from bottom to top. */
  cylinder(tag: string, center: AvatarVec3, radiusTop: number, radiusBottom: number, height: number, color: number, rotation?: AvatarEuler, segments?: number): void;
  /** A cone whose unrotated axis is y, centred at `center`. */
  cone(tag: string, center: AvatarVec3, radius: number, height: number, color: number, rotation?: AvatarEuler, segments?: number): void;
  /** A torus in local XY around +Z, optionally partial by `arc` radians. Rotate X by ~π/2 for a horizontal ring. */
  torus(tag: string, center: AvatarVec3, radius: number, tube: number, color: number, options?: { rotation?: AvatarEuler; arc?: number; radialSegments?: number; tubularSegments?: number }): void;
  /** A half-ball cap, open at its equator, optionally ellipsoid. Used for hair and hat crowns. */
  dome(tag: string, center: AvatarVec3, radius: number | AvatarVec3, color: number, options?: { rotation?: AvatarEuler; segments?: number; rings?: number }): void;
  /** A tapered limb/handle from one point to another. `taper` is top radius divided by bottom radius. */
  limb(tag: string, from: AvatarVec3, to: AvatarVec3, radius: number, color: number, taper?: number): void;
}

/**
 * A self-contained profession style. `height` is the intended standing height in metres including
 * hats, tools and every other prop; the assembler measures the actual geometry and rejects a mismatch.
 * `build` may call the shared body helper in ./parts.ts, but each style owns its dimensions, palette,
 * props and calls. It must be deterministic: the same adapter must always produce the same parts.
 */
export interface AvatarAdapter {
  /** The catalog id, such as 'doctor'. Registry checks this exactly, in both directions. */
  readonly id: AvatarId;
  /** Declared total height, floor to highest prop, in metres. Must be within MIN/MAX_AVATAR_HEIGHT. */
  readonly height: number;
  /** Describes the character through builder calls only. No Three objects are returned by an adapter. */
  build(parts: AvatarBuilder): void;
}

/** A disposable built avatar: a THREE.Group subclassed only to free its own geometry/material deterministically. */
export interface AvatarGroup extends THREE.Group {
  /** Frees every geometry once and the shared vertex-colour material once. Safe to call more than once. */
  dispose(): void;
}

/** Declares a style, keeping the adapter object readable at the call site and checked by the registry. */
export function defineAdapter(adapter: AvatarAdapter): AvatarAdapter {
  return adapter;
}

/** Shortest built caricature accepted by the assembler, floor to highest prop, in metres. */
export const MIN_AVATAR_HEIGHT = 1.7;
/** Tallest built caricature accepted by the assembler, floor to highest prop, in metres. */
export const MAX_AVATAR_HEIGHT = 2.05;
