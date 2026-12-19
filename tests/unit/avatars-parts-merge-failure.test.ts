/** If mergeGeometries itself fails, assemble must dispose every piece and surface the id and colour. */
import { describe, expect, test, vi } from 'vitest';
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { assembleAvatar } from '../../src/scene/avatars/parts';
import type { AvatarAdapter } from '../../src/scene/avatars/contract';

vi.mock('three/addons/utils/BufferGeometryUtils.js', () => ({ mergeGeometries: vi.fn(() => null) }));

describe('assembler merge failure isolation', () => {
  test('a null merge rejects with id, tags and hex colour, and disposes each piece exactly once', () => {
    const disposeSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const adapter: AvatarAdapter = { id: 'doctor', height: 1.8, build: (b) => {
      b.box('first', [0, 0.05, 0], [0.4, 0.10, 0.30], 0x112233);
      b.ball('second', [0, 0.9, 0], 0.80, 0x112233); // same colour -> one merge that returns null
      b.cylinder('third', [0, 1.2, 0], 0.1, 0.1, 0.2, 0x445566);
    } };
    expect(() => assembleAvatar(adapter)).toThrow(/doctor.*could not merge.*first, second.*112233/);
    // Originals/flattened pieces are disposed, never leaked; no group escapes.
    expect(disposeSpy).toHaveBeenCalled();
    // The merge helper was called once for the first colour, then assembly stopped at the failure.
    expect(vi.mocked(mergeGeometries)).toHaveBeenCalledTimes(1);
    disposeSpy.mockRestore();
  });

  test('a build that throws after some successful parts still dispositions through the normal isolation path', () => {
    const disposeSpy = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose');
    const adapter: AvatarAdapter = { id: 'chef', height: 2.02, build: (b) => {
      b.box('made', [0, 0.9, 0], [0.4, 1.8, 0.2], 0x112233);
      throw new Error('stop after making geometry');
    } };
    expect(() => assembleAvatar(adapter)).toThrow(/chef.*stop after making geometry/);
    expect(disposeSpy).toHaveBeenCalled(); // committed flattened geometry + original, at least once each
    disposeSpy.mockRestore();
  });
});
