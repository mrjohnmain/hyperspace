/**
 * The contract every environment keeps. An environment is where the village stands: the ground and
 * what it's made of, the lie of the land, what the paths are laid with, the trees that grow, the
 * light, and whatever closes the world in (mountains, sea, a city, a crater's rim). The village, its
 * cabins, the podium and the sky are the same everywhere, and are the world's own, though an
 * environment can colour the sky, brighten its stars, hang the Earth in it in place of the moon and
 * keep shooting stars away.
 *
 * Environments are found automatically: any module in ./styles whose default export is an adapter is
 * registered. Each must also be listed, with its label, in ./catalog.ts. See ./registry.ts.
 */
import type * as THREE from 'three';
import type { Collider } from '../../app/collision';
import type { VillagePlan, WorldDimensions } from '../../layout/village';
import type { EnvironmentName } from './catalog';

export interface EnvironmentContext {
  dims: WorldDimensions;
  village: VillagePlan;
  /** The environment's own terrain, for these dimensions. */
  heightAt(x: number, z: number): number;
}

/** What an environment puts up for one world, all of it freed with the world. */
export interface EnvironmentScene {
  /** Ground, clearing, boundary and anything else, in one group. Its meshes are freed by the world. */
  group: THREE.Group;
  /** What the paths are laid with. On a mesh in `group` too (the clearing), so it's freed with it. */
  pathMaterial: THREE.Material;
  /** Whether the shared village paths and clearing overlays should be drawn. Defaults to true. */
  villagePaths?: boolean;
  /** Things to walk round, beyond the edge every world keeps you within (`dims.walkRadius`). */
  colliders: Collider[];
  /**
   * Where the boundary's solid parts stand, such as buildings, for checking they're out of reach.
   * Not walked into, being beyond `dims.walkRadius`.
   */
  footprints?: Collider[];
  /** Moves what moves by itself. Called every frame, so it mustn't allocate. */
  tick?(seconds: number, moon: THREE.Vector3): void;
  /** Frees anything that isn't on a mesh in `group`. */
  dispose?(): void;
}

export interface Lighting {
  /** The hemisphere light's sky and ground colours, and its strength. */
  sky: number;
  ground: number;
  skyIntensity: number;
  /** The fixed moonlight (or sunlight, on the moon). */
  moon: number;
  moonIntensity: number;
  /** Where that light shines from, as a position it shines from toward the middle. High and to the side, unless given. */
  direction?: readonly [number, number, number];
}

/** The sky over an environment, where it isn't the usual night sky. */
export interface SkyStyle {
  /** Colours at the horizon and overhead. */
  horizon: number;
  zenith: number;
  /** How bright the stars are, as a multiple of the usual. */
  starBrightness?: number;
  /** What hangs in the sky: the moon, unless given; from the moon, the Earth. */
  body?: 'moon' | 'earth';
  /** A colour the moon is tinted, as through smoke and dust. Its own pale white, unless given. */
  moonTint?: number;
  /** Whether shooting stars cross it. They need air to burn up in, so not on the moon. Yes, unless false. */
  shootingStars?: boolean;
}

export interface EnvironmentAdapter {
  readonly name: EnvironmentName;
  /**
   * How big the world is around a village of this radius. `mountainInner` and `mountainOuter` are
   * where the boundary begins and ends, whatever it's made of; `walkRadius` is how far anyone can go.
   * Sized to the village with `walkableReach` (layout/village.ts), so that every environment ends
   * the same modest way beyond its furthest cabin.
   */
  dimensions(villageRadius: number): WorldDimensions;
  /** Ground height. Level (0) across the village itself, out to `dims.flatRadius`. */
  terrainHeight(x: number, z: number, dims: WorldDimensions): number;
  /**
   * Which tree styles grow: 'any' for every style without habitats of its own (and those that name
   * this environment), or a list of styles by name.
   */
  readonly trees: 'any' | readonly string[];
  /** Whether the shared village paths and clearing overlays are drawn. Defaults to true. */
  readonly villagePaths?: boolean;
  /** How common each style is here, over its own weight. */
  readonly treeWeights?: Readonly<Record<string, number>>;
  /** The sky, if not the usual night sky with the moon in it. */
  readonly sky?: SkyStyle;
  readonly lighting: Lighting;
  build(context: EnvironmentContext): EnvironmentScene;
}

/** Declares an environment, checking it against the contract. */
export function defineEnvironment(adapter: EnvironmentAdapter): EnvironmentAdapter {
  return adapter;
}

export const NIGHT_LIGHTING: Lighting = { sky: 0x9db4ff, ground: 0x38502c, skyIntensity: 2.1, moon: 0xcdd9ff, moonIntensity: 1.5 };
