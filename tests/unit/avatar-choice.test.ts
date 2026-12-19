import { describe, expect, test, vi } from 'vitest';
import { AVATAR_IDS } from '../../src/scene/avatars/catalog';
import { AVATAR_KEY, startingAvatar, storeAvatar, type AvatarStorage } from '../../src/app/avatarChoice';

function memory(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial));
  const calls: Array<{ op: 'get' | 'set' | 'remove'; key: string; value?: string }> = [];
  const storage: AvatarStorage = {
    getItem: (key) => { calls.push({ op: 'get', key }); return values.has(key) ? values.get(key)! : null; },
    setItem: (key, value) => { calls.push({ op: 'set', key, value }); values.set(key, value); },
    removeItem: (key) => { calls.push({ op: 'remove', key }); values.delete(key); },
  };
  return { storage, values, calls };
}

describe('avatarChoice contract', () => {
  test('key is exactly the requested stable browser/account key', () => {
    expect(AVATAR_KEY).toBe('vr-browser.avatar');
  });

  test('startingAvatar accepts every catalog id exactly and returns it', () => {
    for (const id of AVATAR_IDS) {
      const { storage } = memory({ [AVATAR_KEY]: id });
      expect(startingAvatar(storage)).toBe(id);
    }
  });

  test('missing, null, undefined, empty, case-changed, padded, unknown and serialized values all mean no avatar', () => {
    expect(startingAvatar(null)).toBeNull();
    expect(startingAvatar(undefined)).toBeNull();
    for (const bad of ['', 'Doctor', 'DOCTOR', ' doctor', 'doctor ', '\tdoctor\n', 'nurse', 'police-officer', 'null', 'undefined', '{"id":"doctor"}', '["doctor"]', ' doctor\u0000']) {
      const { storage } = memory({ [AVATAR_KEY]: bad });
      expect(startingAvatar(storage), bad).toBeNull();
    }
    const { storage } = memory();
    expect(startingAvatar(storage)).toBeNull();
  });

  test('a storage read that throws yields no avatar instead of breaking startup', () => {
    const storage: AvatarStorage = { getItem: () => { throw new Error('denied'); }, setItem: () => undefined, removeItem: () => undefined };
    expect(startingAvatar(storage)).toBeNull();
  });

  test('a storage that returns a non-string at runtime yields no avatar', () => {
    const storage = { getItem: () => 7 as unknown as string, setItem: () => undefined, removeItem: () => undefined };
    expect(startingAvatar(storage)).toBeNull();
  });

  test('storeAvatar writes each valid id verbatim under the key and returns true', () => {
    for (const id of AVATAR_IDS) {
      const { storage, values, calls } = memory();
      expect(storeAvatar(storage, id)).toBe(true);
      expect(values.get(AVATAR_KEY)).toBe(id);
      expect(calls).toEqual([{ op: 'set', key: AVATAR_KEY, value: id }]);
    }
  });

  test('storeAvatar(storage, null) removes only the avatar key, never writes a sentinel', () => {
    const { storage, values, calls } = memory({ [AVATAR_KEY]: 'chef', 'other.key': 'keep' });
    expect(storeAvatar(storage, null)).toBe(true);
    expect(values.has(AVATAR_KEY)).toBe(false);
    expect(values.get('other.key')).toBe('keep');
    expect(calls).toEqual([{ op: 'remove', key: AVATAR_KEY }]);
  });

  test('storeAvatar(storage, null) is a true removal even when the key was absent', () => {
    const { storage, calls } = memory();
    expect(storeAvatar(storage, null)).toBe(true);
    expect(calls).toEqual([{ op: 'remove', key: AVATAR_KEY }]);
  });

  test('invalid non-null choices throw before storage is touched, even without storage', () => {
    const { storage, calls } = memory();
    for (const bad of ['', 'Doctor', ' doctor', 'doctor ', 'nurse', 'null', 'undefined', 0, 1, false, true, {}, [], Symbol('doctor'), 10n]) {
      expect(() => storeAvatar(storage, bad as never), String(bad)).toThrow(/Cannot store avatar/);
      expect(() => storeAvatar(undefined, bad as never), String(bad)).toThrow(/Cannot store avatar/);
      expect(() => storeAvatar(null, bad as never), String(bad)).toThrow(/Cannot store avatar/);
    }
    expect(calls).toEqual([]);
    // Error names every valid id and the offending value for a debuggable settings integration.
    expect(() => storeAvatar(storage, 'wizard' as never)).toThrow(/"wizard".*doctor.*engineer.*police.*farmer.*chef/);
  });

  test('a null storage is tolerated for a valid choice but reports false', () => {
    expect(storeAvatar(null, 'doctor')).toBe(false);
    expect(storeAvatar(undefined, null)).toBe(false);
  });

  test('storage failures are reported false, and null-removal failures too', () => {
    const setThrows: AvatarStorage = { getItem: () => null, setItem: () => { throw new Error('quota'); }, removeItem: () => undefined };
    const removeThrows: AvatarStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => { throw new Error('denied'); } };
    expect(storeAvatar(setThrows, 'farmer')).toBe(false);
    expect(storeAvatar(removeThrows, null)).toBe(false);
  });

  test('null removal never calls setItem, even if the storage would accept it', () => {
    const setItem = vi.fn();
    const removeItem = vi.fn();
    const storage: AvatarStorage = { getItem: () => 'chef', setItem, removeItem };
    expect(storeAvatar(storage, null)).toBe(true);
    expect(setItem).not.toHaveBeenCalled();
    expect(removeItem).toHaveBeenCalledExactlyOnceWith(AVATAR_KEY);
  });

  test('storage is the only side channel: no network, timers or globals are consulted', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const { storage } = memory();
    expect(startingAvatar(storage)).toBeNull();
    expect(storeAvatar(storage, 'chef')).toBe(true);
    expect(storeAvatar(storage, null)).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  test('an unprintable invalid choice is reported without throwing a second error', () => {
    const { storage } = memory();
    const unprintable = Object.create(null); // String(null-prototype object) throws
    expect(() => storeAvatar(storage, unprintable as never)).toThrow(/\[unprintable choice\]/);
  });

  test('works with a structural AccountStorage-like object, not just DOM Storage', () => {
    // AccountStorage implements exactly these three methods; no sessionStorage/localStorage dependency is required.
    const backing = new Map<string, string>();
    const accountLike = { getItem: (k: string) => backing.get(k) ?? null, setItem: (k: string, v: string) => { backing.set(k, v); }, removeItem: (k: string) => { backing.delete(k); } };
    expect(startingAvatar(accountLike)).toBeNull();
    expect(storeAvatar(accountLike, 'police')).toBe(true);
    expect(startingAvatar(accountLike)).toBe('police');
    expect(storeAvatar(accountLike, null)).toBe(true);
    expect(startingAvatar(accountLike)).toBeNull();
  });
});

describe('avatar state size cap', () => {
  test('oversized stored strings are ignored even if they begin with a valid id', () => {
    const { storage } = memory({ [AVATAR_KEY]: `doctor${'x'.repeat(5000)}` });
    expect(startingAvatar(storage)).toBeNull();
  });
  test('cap is a shared catalog boundary, not a second id list', async () => {
    const { MAX_AVATAR_STATE_LENGTH, isAvatarStateValue } = await import('../../src/scene/avatars/catalog');
    expect(MAX_AVATAR_STATE_LENGTH).toBe(64);
    expect(isAvatarStateValue('doctor')).toBe(true); expect(isAvatarStateValue('d'.repeat(65))).toBe(false); expect(isAvatarStateValue(7)).toBe(false);
  });
});
