import { describe, expect, it, vi } from 'vitest';
import { fetchBookmarks, parseBookmarks } from '../../src/app/bookmarks';
import { clampToDisc, clampToRect, collideAll, pushOutOfBox, type Collider } from '../../src/app/collision';
import { Navigator } from '../../src/app/navigator';
import { applyDeadzone, ButtonEdge, SNAP_ANGLE, SnapTurn, stickToMovement, thumbstick } from '../../src/app/xrInput';

describe('parseBookmarks', () => {
  it('accepts objects with a title', () => {
    expect(parseBookmarks([{ title: ' Site ', url: 'https://a.test/x' }]).bookmarks).toEqual([{ title: 'Site', url: 'https://a.test/x' }]);
  });
  it('defaults the title to the hostname', () => {
    expect(parseBookmarks([{ url: 'https://a.test/x' }, { url: 'https://b.test', title: ' ' }]).bookmarks.map((b) => b.title)).toEqual(['a.test', 'b.test']);
  });
  it('accepts bare URL strings', () => {
    expect(parseBookmarks(['https://a.test/']).bookmarks[0].url).toBe('https://a.test/');
  });
  it('normalises URLs', () => {
    expect(parseBookmarks(['HTTPS://A.test']).bookmarks[0].url).toBe('https://a.test/');
  });
  it.each([
    ['non-URL', 'not a url'],
    ['javascript', 'javascript:alert(1)'],
    ['file', 'file:///etc/passwd'],
    ['number', 42],
    ['null', null],
    ['missing url', { title: 'x' }],
  ])('rejects %s, keeping the rest', (_name, bad) => {
    const result = parseBookmarks([bad, 'https://ok.test/']);
    expect(result.rejected).toBe(1);
    expect(result.bookmarks).toHaveLength(1);
  });
  it('drops duplicates', () => {
    const result = parseBookmarks(['https://a.test', 'https://a.test/']);
    expect(result.bookmarks).toHaveLength(1);
    expect(result.rejected).toBe(1);
  });
  it('requires an array', () => {
    expect(() => parseBookmarks({ url: 'https://a.test/' })).toThrow(/array/);
  });
  it('allows an empty list', () => {
    expect(parseBookmarks([])).toEqual({ bookmarks: [], rejected: 0 });
  });
});

describe('fetchBookmarks', () => {
  it('loads and validates', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fetchFn = async () => new Response(JSON.stringify(['https://a.test/', 'bad']));
    await expect(fetchBookmarks('/b.json', fetchFn as unknown as typeof fetch)).resolves.toHaveLength(1);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });
  it('reports a missing file', async () => {
    const fetchFn = async () => new Response('', { status: 404 });
    await expect(fetchBookmarks('/b.json', fetchFn as unknown as typeof fetch)).rejects.toThrow(/404/);
  });
});

describe('collision', () => {
  const box: Collider = { x: 0, z: 0, halfWidth: 3, halfDepth: 2, rotationY: 0 };

  it('leaves a clear circle alone', () => {
    const p = { x: 10, z: 10 };
    expect(pushOutOfBox(p, 0.5, box)).toBe(p);
  });
  it('pushes out of a face, along its normal only', () => {
    const p = pushOutOfBox({ x: 1, z: 2.2 }, 0.5, box);
    expect(p.x).toBeCloseTo(1);
    expect(p.z).toBeCloseTo(2.5);
  });
  it('pushes out around a corner', () => {
    const p = pushOutOfBox({ x: 3.1, z: 2.1 }, 0.5, box);
    expect(Math.hypot(p.x - 3, p.z - 2)).toBeCloseTo(0.5);
  });
  it('ejects by the nearest face from inside', () => {
    expect(pushOutOfBox({ x: 2.9, z: 0 }, 0.5, box)).toEqual({ x: 3.5, z: 0 });
    expect(pushOutOfBox({ x: 0, z: -1.9 }, 0.5, box)).toEqual({ x: 0, z: -2.5 });
    expect(pushOutOfBox({ x: 0, z: 0 }, 0.5, box).z).toBe(2.5);
  });
  it('allows sliding along a wall', () => {
    let p = { x: -2, z: 2.5 };
    for (let i = 0; i < 40; i++) p = pushOutOfBox({ x: p.x + 0.1, z: p.z - 0.05 }, 0.5, box);
    expect(p.x).toBeCloseTo(2);
    expect(p.z).toBeCloseTo(2.5);
  });
  it.each([Math.PI / 2, Math.PI / 4, -1, 2.5])('respects rotated boxes (yaw %f)', (rotationY) => {
    const rotated = { ...box, x: 5, z: -3, rotationY };
    // A hut's local +z is world (sin yaw, cos yaw): just off its front face.
    const front = { x: 5 + Math.sin(rotationY) * 2.2, z: -3 + Math.cos(rotationY) * 2.2 };
    const pushed = pushOutOfBox(front, 0.5, rotated);
    expect(Math.hypot(pushed.x - 5, pushed.z + 3)).toBeCloseTo(2.5);
    // Local +x, far along the long side, is not in collision at the same offset.
    const side = { x: 5 + Math.cos(rotationY) * 3.6, z: -3 - Math.sin(rotationY) * 3.6 };
    expect(pushOutOfBox(side, 0.5, rotated)).toBe(side);
  });
  it('resolves against several boxes', () => {
    const other: Collider = { ...box, x: 20 };
    const p = collideAll({ x: 19.5, z: 2.2 }, 0.5, [box, other]);
    expect(p.z).toBeCloseTo(2.5);
  });
  it('clamps to a disc', () => {
    expect(clampToDisc({ x: 3, z: 4 }, 10)).toEqual({ x: 3, z: 4 });
    const p = clampToDisc({ x: 30, z: 40 }, 10);
    expect(p.x).toBeCloseTo(6);
    expect(p.z).toBeCloseTo(8);
  });
  it('clamps to a rectangle', () => {
    expect(clampToRect({ x: 9, z: -9 }, 2, 3)).toEqual({ x: 2, z: -3 });
    expect(clampToRect({ x: 1, z: 1 }, 2, 3)).toEqual({ x: 1, z: 1 });
  });
});

describe('Navigator', () => {
  const pose = (x: number) => ({ x, z: 0, yaw: 0 });

  it('starts in the landscape, with nowhere to go back to', () => {
    const nav = new Navigator();
    expect(nav.current).toEqual({ kind: 'world' });
    expect(nav.depth).toBe(0);
    expect(nav.previous).toBeNull();
    expect(nav.back()).toBeNull();
  });

  it('remembers where you stood at each door', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', pose(1));
    nav.open('https://b.test/', pose(2));
    expect(nav.depth).toBe(2);
    expect(nav.previous).toMatchObject({ url: 'https://a.test/' });
    expect(nav.back()).toEqual({ location: { kind: 'site', url: 'https://a.test/', room: 0 }, pose: pose(2) });
    expect(nav.back()).toEqual({ location: { kind: 'world' }, pose: pose(1) });
  });

  it('remembers the room in a building, without adding history', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', pose(1));
    nav.goToRoom(3);
    expect(nav.depth).toBe(1);
    nav.open('https://b.test/', pose(2));
    expect(nav.back()?.location).toMatchObject({ url: 'https://a.test/', room: 3 });
  });

  it('ignores a room change in the landscape', () => {
    const nav = new Navigator();
    nav.goToRoom(3);
    expect(nav.current).toEqual({ kind: 'world' });
  });

  it('goes home, restoring the landscape pose and clearing history', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', pose(1));
    nav.open('https://b.test/', pose(2));
    expect(nav.home()).toEqual({ location: { kind: 'world' }, pose: pose(1) });
    expect(nav.depth).toBe(0);
  });

  it('returns to the current page as a fresh arrival, not another visit', () => {
    const nav = new Navigator();
    nav.open('https://a.test/', pose(1));
    nav.goToRoom(2);
    nav.open('https://a.test/', pose(2));
    expect(nav.depth).toBe(1);
    expect(nav.current).toMatchObject({ room: 0 });
    nav.back();
    expect(nav.current).toEqual({ kind: 'world' });
  });
});

describe('VR input', () => {
  it('ignores stick drift, then ramps smoothly from zero to full', () => {
    expect(applyDeadzone(0.1)).toBe(0);
    expect(applyDeadzone(-0.19)).toBe(0);
    expect(applyDeadzone(0.21)).toBeLessThan(0.05);
    expect(applyDeadzone(1)).toBe(1);
    expect(applyDeadzone(-1)).toBe(-1);
  });

  it('finds the thumbstick on standard and simple gamepads', () => {
    expect(thumbstick([0, 0, 0.5, -0.5])).toEqual({ x: 0.5, y: -0.5 });
    expect(thumbstick([0.1, 0.2])).toEqual({ x: 0.1, y: 0.2 });
    expect(thumbstick([])).toEqual({ x: 0, y: 0 });
  });

  it('moves forward where the head looks', () => {
    const north = stickToMovement(0, -1, 0, 2, 1);
    expect(north.dx).toBeCloseTo(0);
    expect(north.dz).toBeCloseTo(-2);
    // Facing +x is a yaw of -90 degrees.
    const east = stickToMovement(0, -1, -Math.PI / 2, 2, 1);
    expect(east.dx).toBeCloseTo(2);
    expect(east.dz).toBeCloseTo(0);
  });

  it('strafes relative to the head', () => {
    const right = stickToMovement(1, 0, 0, 2, 1);
    expect(right.dx).toBeCloseTo(2);
    expect(right.dz).toBeCloseTo(0);
    const rightFacingEast = stickToMovement(1, 0, -Math.PI / 2, 2, 1);
    expect(rightFacingEast.dx).toBeCloseTo(0);
    expect(rightFacingEast.dz).toBeCloseTo(2);
  });

  it('scales with time, and rests within the deadzone', () => {
    expect(stickToMovement(0, -1, 0, 2, 0.5).dz).toBeCloseTo(-1);
    expect(Math.abs(stickToMovement(0.1, 0.1, 1, 2, 1).dx)).toBe(0);
  });

  it('snap-turns once per flick', () => {
    const turn = new SnapTurn();
    expect(turn.update(0.9)).toBe(-SNAP_ANGLE);
    expect(turn.update(1)).toBe(0);
    expect(turn.update(0.9)).toBe(0);
    turn.update(0);
    expect(turn.update(-0.9)).toBe(SNAP_ANGLE);
  });

  it('does not snap-turn on a light touch', () => {
    const turn = new SnapTurn();
    expect(turn.update(0.5)).toBe(0);
  });

  it('needs the stick to come back toward centre before turning again', () => {
    const turn = new SnapTurn();
    turn.update(0.9);
    turn.update(0.5); // Not released far enough.
    expect(turn.update(0.9)).toBe(0);
    turn.update(0.2);
    expect(turn.update(0.9)).toBe(-SNAP_ANGLE);
  });

  it('fires a button once per press', () => {
    const button = new ButtonEdge();
    expect(button.update(false)).toBe(false);
    expect(button.update(true)).toBe(true);
    expect(button.update(true)).toBe(false);
    expect(button.update(false)).toBe(false);
    expect(button.update(true)).toBe(true);
  });
});
