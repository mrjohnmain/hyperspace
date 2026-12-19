/** A storage helper throw should not roll back a live selection; mock the boundary that is otherwise guaranteed not to throw for a validated id. */
import { describe, expect, test, vi } from 'vitest';
import * as THREE from 'three';
import type { AvatarGroup } from '../../src/scene/avatars/contract';

vi.mock('../../src/app/avatarChoice', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/app/avatarChoice')>();
  return { ...actual, storeAvatar: vi.fn(() => { throw new Error('synthetic storage bug'); }) };
});

import { AvatarRuntime, commitAvatarChoice } from '../../src/app/avatarRuntime';
import { storeAvatar } from '../../src/app/avatarChoice';

describe('commitAvatarChoice defensive storage boundary', () => {
  test('a throwing storeAvatar still keeps the new avatar and returns a visit-only notice', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const group = new THREE.Group() as AvatarGroup; group.name = 'g'; group.dispose = vi.fn();
    const runtime = new AvatarRuntime(null, () => group);
    const result = commitAvatarChoice(runtime, null, 'doctor');
    expect(storeAvatar).toHaveBeenCalledWith(null, 'doctor');
    expect(result).toMatchObject({ ok: true, kept: false, selection: 'doctor' }); expect(result.detail).toContain('lasts only this visit'); expect(warn).toHaveBeenCalled(); warn.mockRestore();
  });
});
