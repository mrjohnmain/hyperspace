/**
 * The contract every room decoration keeps: pot plants, ornaments and the like. A style's adapter
 * says how much floor it takes, where it may stand, and how it's made from the shared pieces a
 * builder offers, which are merged into one mesh per material. Decorations stand around a room's
 * edges, in corners and between what hangs on the walls, never in front of it. Styles are found
 * automatically: any module in ./styles whose default export is an adapter is registered.
 */
import type { ModelBuilder } from '../lowPoly';
import type { DecorMaterials } from './parts';

export type { Vec3 } from '../lowPoly';
export type DecorMaterial = keyof DecorMaterials;
export type DecorBuilder = ModelBuilder<DecorMaterial>;

/** In a corner, where two walls meet, or against a wall between the things on it. */
export type DecorPlace = 'corner' | 'wall';

export interface DecorAdapter {
  /** A name for the style, unique among them, such as 'fern'. */
  readonly style: string;
  /** False keeps the style out of the rooms. */
  readonly display: boolean;
  /** How common it is, relative to the other styles. */
  readonly weight: number;
  /** How far it reaches from its middle at full size: the floor it takes, and can't be walked through. */
  readonly radius: number;
  /** The smallest and largest it comes, as multiples of its full size. */
  readonly sizes: readonly [number, number];
  /**
   * How much shorter or taller it may be drawn than its size alone makes it, as multiples of its
   * height: stretched upright only, so the floor it takes is the same. A plant can come squat or
   * leggy; a lamp, only a little either way, so that it's still a lamp.
   */
  readonly stretch: readonly [number, number];
  /** The tallest it's built at full size, in metres, so that nothing is made taller than a room allows. */
  readonly height: number;
  /** Where it may stand. Tall things go in corners, where there's nothing on the walls to hide. */
  readonly places: readonly DecorPlace[];
  /** Makes it at full size, standing on the floor at the origin. */
  build(decor: DecorBuilder): void;
}

/** Declares a style, checking it against the contract. */
export function defineDecor(adapter: DecorAdapter): DecorAdapter {
  return adapter;
}
