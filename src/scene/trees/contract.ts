/**
 * The contract every tree style keeps. A style's adapter says how big it is, how common, and how it's
 * made, out of the shared pieces a TreeBuilder offers (limbs, clumps of leaves, cones, fronds). Those
 * pieces are merged into one mesh per material, so a tree costs a couple of draw calls however
 * it's made. Styles are found automatically: any module in ./styles whose default export is an
 * adapter is registered. See ./registry.ts.
 */
import type { ModelBuilder } from '../lowPoly';
import type { TreeMaterials } from './parts';

export type { Vec3 } from '../lowPoly';
export type TreeMaterial = keyof TreeMaterials;
/** The pieces a tree is made of: limbs, clumps of leaves, cones, fronds. */
export type TreeBuilder = ModelBuilder<TreeMaterial>;

export interface TreeAdapter {
  /** A name for the style, unique among them, such as 'fir'. */
  readonly style: string;
  /** False keeps the style out of the landscape. */
  readonly display: boolean;
  /** How common it is, relative to the other styles. */
  readonly weight: number;
  /** How far its branches reach from the trunk at full size, kept clear of cabins, paths and other trees. */
  readonly spread: number;
  /** The trunk's radius at full size, which can't be walked through. */
  readonly trunkRadius: number;
  /** The smallest and largest it grows, as multiples of its full size. */
  readonly sizes: readonly [number, number];
  /**
   * The environments it belongs to, by name, for a style that would look out of place elsewhere.
   * Left out, it grows in any environment that takes every style. See ../environments.
   */
  readonly habitats?: readonly string[];
  /** Makes the tree at full size, its trunk's foot at the origin. */
  build(tree: TreeBuilder): void;
}

/** Declares a style, checking it against the contract. */
export function defineTree(adapter: TreeAdapter): TreeAdapter {
  return adapter;
}
