/**
 * Remembering which environment someone chose. Kept to these two functions so that where it's kept
 * (this browser's storage now, perhaps their account later) can be changed in one place.
 */
import type { KeyValueStore } from '../../app/bookmarkStore';
import { DEFAULT_ENVIRONMENT, isEnvironmentName, type EnvironmentName } from './catalog';

export const ENVIRONMENT_KEY = 'vr-browser.environment';

/** The environment chosen on an earlier visit, if any and if it still exists. */
export function loadEnvironmentChoice(storage: KeyValueStore | null): EnvironmentName | null {
  try {
    const saved = storage?.getItem(ENVIRONMENT_KEY);
    return isEnvironmentName(saved) ? saved : null;
  } catch {
    return null;
  }
}

/** Remembers a choice. False if it couldn't be kept, in which case it lasts only this visit. */
export function saveEnvironmentChoice(storage: KeyValueStore | null, name: EnvironmentName): boolean {
  try {
    storage?.setItem(ENVIRONMENT_KEY, name);
    return !!storage;
  } catch {
    return false;
  }
}

/** What to start in: someone's own choice wins over the settings. */
export function startingEnvironment(storage: KeyValueStore | null, configured: string): EnvironmentName {
  return loadEnvironmentChoice(storage) ?? (isEnvironmentName(configured) ? configured : DEFAULT_ENVIRONMENT);
}
