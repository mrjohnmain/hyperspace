/** Remembering how someone likes their cabins to stand, in this browser, as the environment is. */
import { VILLAGE_LAYOUTS, type VillageLayout } from '../layout/clusters';
import type { KeyValueStore } from './bookmarkStore';

export const LAYOUT_KEY = 'vr-browser.layout';

export const LAYOUT_LABELS: Record<VillageLayout, string> = {
  scattered: 'Random',
  wheel: 'Circular',
};

export const isVillageLayout = (value: unknown): value is VillageLayout => typeof value === 'string' && (VILLAGE_LAYOUTS as readonly string[]).includes(value);

/** Someone's own choice, if they've made one, over the settings, over scattered. */
export function startingLayout(storage: KeyValueStore | null, configured: string): VillageLayout {
  try {
    const saved = storage?.getItem(LAYOUT_KEY);
    if (isVillageLayout(saved)) return saved;
  } catch {
    // Storage that can't be read: the settings decide.
  }
  return isVillageLayout(configured) ? configured : 'scattered';
}

/** False if it couldn't be kept, in which case it lasts only this visit. */
export function saveLayoutChoice(storage: KeyValueStore | null, layout: VillageLayout): boolean {
  try {
    storage?.setItem(LAYOUT_KEY, layout);
    return !!storage;
  } catch {
    return false;
  }
}
