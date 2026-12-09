import { describe, expect, it } from 'vitest';
import { parseConfig } from '../../src/config';

describe('movement settings', () => {
  it('keep speeds within what the frame loop can step through', () => {
    // An enormous speed would take billions of collision steps a frame and freeze the page.
    const { config: read, problems } = parseConfig({ movement: { walkSpeed: 1e9, lookSpeed: 1e6 } });
    expect(problems).toEqual([]);
    expect(read.movement.walkSpeed).toBe(100);
    expect(read.movement.lookSpeed).toBe(20);
  });

  it('keep a usable minimum, for zero or less', () => {
    const { config: read } = parseConfig({ movement: { walkSpeed: -5, lookSpeed: -1 } });
    expect(read.movement).toMatchObject({ walkSpeed: 0.1, lookSpeed: 0.1 });
  });

  it('have no running any more: an old runSpeed is reported and ignored, never an error', () => {
    const { config: read, problems } = parseConfig({ movement: { runSpeed: 13 } });
    expect(read.movement).not.toHaveProperty('runSpeed');
    expect(problems.join(' ')).toMatch(/runSpeed/);
  });

  it('refuse values JSON can carry but that are not finite numbers', () => {
    const { config: read, problems } = parseConfig({ movement: { walkSpeed: '6', lookSpeed: null } });
    expect(read.movement.walkSpeed).toBe(6.4);
    expect(read.movement.lookSpeed).toBe(1.7);
    expect(problems).toHaveLength(2);
  });
});
