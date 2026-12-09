/** Remembering how thickly someone likes their trees, where there's no account to keep it. */
import { DEFAULT_TREE_DENSITY, isTreeDensity, type TreeDensity } from '../layout/treeDensity';
import type { KeyValueStore } from './bookmarkStore';

export const TREE_DENSITY_KEY = 'vr-browser.trees';

/** The account's choice when signed in, else this browser's, else the middle step. */
export function startingTreeDensity(account: unknown, storage: KeyValueStore | null): TreeDensity {
  if (isTreeDensity(account)) return account;
  try {
    const saved = Number(storage?.getItem(TREE_DENSITY_KEY) ?? NaN);
    if (isTreeDensity(saved)) return saved;
  } catch {
    // Storage that can't be read: the middle step.
  }
  return DEFAULT_TREE_DENSITY;
}

/** False if it couldn't be kept, in which case it lasts only this visit. */
export function saveTreeDensity(storage: KeyValueStore | null, level: TreeDensity): boolean {
  try {
    storage?.setItem(TREE_DENSITY_KEY, String(level));
    return !!storage;
  } catch {
    return false;
  }
}
