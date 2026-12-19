/**
 * Remembering which profession avatar someone has chosen. This is deliberately only a small validator
 * around a Storage-like object: it reads one browser/account key and writes or removes it. It does not
 * know about servers, accounts, panels, Three.js or the scene, and it performs no fetches. The main App
 * passes its existing KeyValueStore/AccountStorage (both have getItem/setItem/removeItem) and wires the
 * choice into Settings and the live avatar.
 *
 * Storage holds strings only. A stored value is used exactly as written: 'doctor' is valid, while
 * 'Doctor', ' doctor', '', 'farmer ' or any other string is not. Anything invalid, missing or unreadable
 * means no avatar, which is the original full first-person view. Setting null removes the key rather
 * than writing a sentinel, so absence remains the one representation of first person.
 */
import { AVATAR_IDS, isAvatarId, isAvatarStateValue, MAX_AVATAR_STATE_LENGTH, type AvatarId } from '../scene/avatars/catalog';

/** Re-exported so browser/account/server callers can share the one cap without importing catalog internals. */
export { isAvatarStateValue, MAX_AVATAR_STATE_LENGTH };

/** The single browser/account storage key for the avatar choice. */
export const AVATAR_KEY = 'vr-browser.avatar';

/** The minimal storage surface this helper needs, structurally compatible with KeyValueStore and AccountStorage. */
export interface AvatarStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/**
 * The avatar to start in, or null for no avatar/first person. Storage that throws, is absent, or holds
 * anything outside the catalog yields null rather than breaking app start-up. Valid ids are returned as
 * themselves, never coerced or trimmed.
 */
export function startingAvatar(storage: AvatarStorage | null | undefined): AvatarId | null {
  try {
    const saved = storage?.getItem(AVATAR_KEY);
    return isAvatarStateValue(saved) ? saved : null;
  } catch {
    return null;
  }
}

/**
 * Keeps a choice, or clears it with null. Unlike reading, writing is an explicit user/application action:
 * an invalid non-null id is a programming/input error and throws before storage is touched, listing the
 * valid ids. null is always allowed and calls removeItem(AVATAR_KEY), never setItem('null'). Storage failures
 * (quota, privacy mode, a throwing removeItem/setItem) are reported as false so a choice can still last for this
 * visit; a working storage returns true. Absent storage returns false. This helper never contacts a server.
 */
export function storeAvatar(storage: AvatarStorage | null | undefined, choice: AvatarId | null): boolean {
  if (choice !== null && !isAvatarId(choice)) {
    throw new Error(`Cannot store avatar ${stringifyChoice(choice)}: expected null or one of ${AVATAR_IDS.join(', ')}.`);
  }
  if (!storage) return false;
  try {
    if (choice === null) storage.removeItem(AVATAR_KEY);
    else storage.setItem(AVATAR_KEY, choice);
    return true;
  } catch {
    return false;
  }
}

function stringifyChoice(choice: unknown): string {
  if (typeof choice === 'string') return JSON.stringify(choice);
  if (typeof choice === 'symbol') return choice.toString();
  try {
    return String(choice);
  } catch {
    return '[unprintable choice]';
  }
}
