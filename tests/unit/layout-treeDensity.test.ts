import { describe, expect, it } from 'vitest';
import { saveTreeDensity, startingTreeDensity, TREE_DENSITY_KEY } from '../../src/app/treeChoice';
import { placeTrees } from '../../src/layout/trees';
import { MAX_DENSE_TREES, treeCountFor, TREE_DENSITY_LABELS } from '../../src/layout/treeDensity';
import { layoutVillage, worldDimensions } from '../../src/layout/village';

const store = () => {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) };
};

describe('tree density', () => {
  it('goes from no trees at all, through the settings\' own number, to dense', () => {
    expect(treeCountFor(0, 40)).toBe(0);
    expect(treeCountFor(1, 40)).toBe(20);
    expect(treeCountFor(2, 40)).toBe(40);
    expect(treeCountFor(3, 40)).toBe(100);
    expect(treeCountFor(4, 40)).toBe(200);
    expect(Object.values(TREE_DENSITY_LABELS)).toEqual(['None', 'Sparse', 'Some', 'Many', 'Dense']);
  });

  it('stays dense over a larger land, within what a headset can draw', () => {
    expect(treeCountFor(4, 40, 120)).toBeGreaterThan(treeCountFor(4, 40, 60));
    expect(treeCountFor(4, 400, 400)).toBe(MAX_DENSE_TREES);
    // Lighter steps don't grow with the land.
    expect(treeCountFor(1, 40, 200)).toBe(20);
    expect(treeCountFor(3, 0)).toBe(0);
  });

  it('really plants that many more trees, room permitting', () => {
    const village = layoutVillage(8);
    const dims = worldDimensions(village.radius);
    const kinds = [{ style: 'oak', weight: 1, spread: 2, sizes: [0.8, 1.2] as const, trunkRadius: 0.3 }] as never;
    const some = placeTrees(treeCountFor(2, 40, village.radius), 7, village, dims, kinds).length;
    const dense = placeTrees(treeCountFor(4, 40, village.radius), 7, village, dims, kinds).length;
    expect(placeTrees(treeCountFor(0, 40), 7, village, dims, kinds)).toHaveLength(0);
    expect(dense).toBeGreaterThan(some * 4);
    // Nearly all of what dense asks for finds room, spreading over the open ground as a wood.
    expect(dense).toBeGreaterThanOrEqual(treeCountFor(4, 40, village.radius) * 0.9);
  });

  it('is the account\'s choice when signed in, else this browser\'s, else the middle step', () => {
    const storage = store();
    expect(startingTreeDensity(undefined, storage)).toBe(2);
    expect(saveTreeDensity(storage, 4)).toBe(true);
    expect(storage.getItem(TREE_DENSITY_KEY)).toBe('4');
    expect(startingTreeDensity(undefined, storage)).toBe(4);
    expect(startingTreeDensity(0, storage)).toBe(0);
    expect(startingTreeDensity(9, storage)).toBe(4);
    storage.setItem(TREE_DENSITY_KEY, 'lots');
    expect(startingTreeDensity(undefined, storage)).toBe(2);
    expect(saveTreeDensity(null, 1)).toBe(false);
  });
});
