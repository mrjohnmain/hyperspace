/**
 * How thickly trees grow round the villages, as someone chooses it: from none at all to dense,
 * in five steps. The middle step is the settings' own `world.trees`.
 */

export const TREE_DENSITY_LEVELS = [0, 1, 2, 3, 4] as const;
export type TreeDensity = (typeof TREE_DENSITY_LEVELS)[number];
export const DEFAULT_TREE_DENSITY: TreeDensity = 2;
export const TREE_DENSITY_LABELS: Record<TreeDensity, string> = { 0: 'None', 1: 'Sparse', 2: 'Some', 3: 'Many', 4: 'Dense' };

/** Each step's share of the settings' number of trees. */
const SHARE: Record<TreeDensity, number> = { 0: 0, 1: 0.5, 2: 1, 3: 2.5, 4: 5 };
/** However dense, no more than this, to keep the frame rate up in a headset. */
export const MAX_DENSE_TREES = 600;
/** The land a village of the settings' size takes; a larger land, with more villages, has room for more trees. */
const BASE_LAND_RADIUS = 60;

export const isTreeDensity = (value: unknown): value is TreeDensity => typeof value === 'number' && (TREE_DENSITY_LEVELS as readonly number[]).includes(value);

/** How many trees, at a density, round a land of this radius, from the settings' number for the middle step. */
export function treeCountFor(density: TreeDensity, configured: number, landRadius = BASE_LAND_RADIUS): number {
  if (density === 0 || configured <= 0) return 0;
  // Denser than the middle step spreads over more land as there is more of it, so dense stays dense.
  const room = density > 2 ? Math.max(1, (landRadius / BASE_LAND_RADIUS) ** 2) : 1;
  return Math.min(MAX_DENSE_TREES, Math.round(configured * SHARE[density] * room));
}
