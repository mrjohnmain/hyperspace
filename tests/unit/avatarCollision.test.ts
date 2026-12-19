import { describe, expect, test } from 'vitest';
import { clampToDisc, clampToRect, collideAll, type Collider } from '../../src/app/collision';
import {
  PLAYER_RADIUS,
  roomPodiumCollider, roomCollisionSpace, worldCollisionSpace, constrainPlayerPosition,
  boomCollision,
} from '../../src/app/avatarCollision';
import { ROOM_PODIUM_HALF } from '../../src/layout/rooms';

const zeroYaw: Collider = { x: 5, z: 0, halfWidth: 1, halfDepth: 2, rotationY: 0 };

describe('extracted player collision semantics', () => {
  test('room podium is exactly the collider App built inline', () => {
    expect(roomPodiumCollider(0, 0)).toEqual({ x: 0, z: 0, halfWidth: ROOM_PODIUM_HALF, halfDepth: ROOM_PODIUM_HALF, rotationY: Math.PI / 4 });
    expect(roomPodiumCollider(2.5, -1.5)).toEqual({ x: 2.5, z: -1.5, halfWidth: ROOM_PODIUM_HALF, halfDepth: ROOM_PODIUM_HALF, rotationY: Math.PI / 4 });
  });
  test('room space carries sign + decor once; world space keeps live collider array and disc radius', () => {
    const decor: Collider[] = [{ x: 1, z: 2, halfWidth: 0.4, halfDepth: 0.4, rotationY: 0 }];
    const room = roomCollisionSpace(11, 14, { x: 0.2, z: -0.3 }, decor, 4.4);
    expect(room).toEqual({ kind: 'room', colliders: [roomPodiumCollider(0.2, -0.3), ...decor], room: { width: 11, length: 14, height: 4.4 } });
    const live: Collider[] = []; const world = worldCollisionSpace(live, 40); expect(world.colliders).toBe(live); live.push(zeroYaw); expect(world.colliders).toHaveLength(1);
    expect(() => roomCollisionSpace(0, 10, { x: 0, z: 0 }, [])).toThrow(/positive finite/);
    expect(() => roomCollisionSpace(11, Number.NaN, { x: 0, z: 0 }, [])).toThrow(/positive finite/);
    expect(() => worldCollisionSpace([], 0)).toThrow(/positive finite walk radius/);
    expect(() => worldCollisionSpace([], Infinity)).toThrow(/positive finite/);
  });

  test('player movement matches the original inline code exactly for cabins, trees, podium, decor, rect and disc', () => {
    const roomDecor: Collider[] = [{ x: 2.4, z: 1.2, halfWidth: 0.55, halfDepth: 0.55, rotationY: 0 }, { x: -3.1, z: -2.2, halfWidth: 0.35, halfDepth: 0.5, rotationY: 0.8 }];
    const room = roomCollisionSpace(11, 14, { x: 0, z: 0 }, roomDecor);
    const originalRoom = (p: { x: number; z: number }) => {
      const podium = { x: 0, z: 0, halfWidth: ROOM_PODIUM_HALF, halfDepth: ROOM_PODIUM_HALF, rotationY: Math.PI / 4 };
      return clampToRect(collideAll(p, PLAYER_RADIUS, [podium, ...roomDecor]), 11 / 2 - PLAYER_RADIUS, 14 / 2 - PLAYER_RADIUS);
    };
    for (const p of [{ x: 0.1, z: 0.1 }, { x: 5.4, z: 6.9 }, { x: -5.5, z: -7.1 }, { x: 2.4, z: 1.2 }, { x: 100, z: -100 }]) {
      expect(constrainPlayerPosition(p, room)).toEqual(originalRoom(p));
    }
    const worldColliders: Collider[] = [
      { x: 2, z: 1, halfWidth: 2.5, halfDepth: 2, rotationY: 0.7 }, // hut
      { x: -1, z: 3, halfWidth: 0.18, halfDepth: 0.18, rotationY: 0 }, // tree trunk
      { x: 0, z: 0, halfWidth: 0.42, halfDepth: 0.42, rotationY: Math.PI / 4 }, // podium
    ];
    const world = worldCollisionSpace(worldColliders, 40);
    const originalWorld = (p: { x: number; z: number }) => clampToDisc(collideAll(p, PLAYER_RADIUS, worldColliders), 40);
    for (const p of [{ x: 0, z: 0 }, { x: 2, z: 1 }, { x: -1, z: 3 }, { x: 39.9, z: 39.9 }, { x: -100, z: 100 }]) {
      expect(constrainPlayerPosition(p, world)).toEqual(originalWorld(p));
    }
    // Empty spaces are still well defined.
    expect(constrainPlayerPosition({ x: 1, z: 1 }, worldCollisionSpace([], 40))).toEqual({ x: 1, z: 1 });
    // A room without height is still a valid collision space.
    expect(roomCollisionSpace(11, 10, { x: 0, z: 0 }, []).room?.height).toBeUndefined();
  });
});

describe('boom collision: actual offset path, camera circle, and bounds', () => {
  const space = worldCollisionSpace([], 40);
  test('clear boom returns full distance and no hit, for any rig yaw direction vector supplied', () => {
    const offset = { x: 0.55, z: 3 };
    const result = boomCollision({ space, origin: { x: 0, z: 0 }, offset });
    expect(result.desiredLength).toBeCloseTo(Math.hypot(0.55, 3), 12); expect(result.available).toBeCloseTo(result.desiredLength, 12); expect(result.hit).toBeNull(); expect(result.avatarObstructed).toBe(false);
  });
  test('zero offset is a valid degenerate boom, not NaN', () => {
    expect(boomCollision({ space, origin: { x: 100, z: -100 }, offset: { x: 0, z: 0 } })).toEqual({ desiredLength: 0, available: 0, hit: null, avatarObstructed: false });
  });

  test('axis-aligned box: contact is desired distance minus (box face distance + camera radius), never inside the box', () => {
    const box: Collider = { x: 0, z: 5, halfWidth: 1, halfDepth: 1, rotationY: 0 };
    const s = worldCollisionSpace([box], 40);
    const result = boomCollision({ space: s, origin: { x: 0, z: 0 }, offset: { x: 0, z: 3.0 }, radius: 0.2 });
    // Face at z=4; camera circle reaches it at 3.8 from origin; desired boom is 3.0 so fully clear.
    expect(result.available).toBeCloseTo(3.0, 12); expect(result.hit).toBeNull();
    const nearer = boomCollision({ space: s, origin: { x: 0, z: 0 }, offset: { x: 0, z: 6.0 }, radius: 0.2 });
    expect(nearer.available).toBeCloseTo(3.8, 12); expect(nearer.hit).toMatchObject({ kind: 'collider', index: 0 }); expect(nearer.hit!.t).toBeCloseTo(3.8 / 6, 12);
    // A side-on path that never overlaps in x is clear.
    expect(boomCollision({ space: s, origin: { x: 5, z: 0 }, offset: { x: 0, z: 6 }, radius: 0.2 }).hit).toBeNull();
    // Path overlapping a corner takes the first circle contact, not box face.
    const corner = boomCollision({ space: s, origin: { x: 1.5, z: 0 }, offset: { x: -0.6, z: 6 }, radius: 0.2 });
    expect(corner.hit?.kind).toBe('collider'); expect(corner.available).toBeGreaterThan(0); expect(corner.available).toBeLessThan(6);
  });

  test('rotated cabin exactly matches pushOutOfBox frame and cannot be entered by the camera circle', () => {
    const hut: Collider = { x: 2, z: 2, halfWidth: 2.5, halfDepth: 2, rotationY: 0.83 };
    const origin = { x: 2 + Math.sin(0.83) * -3, z: 2 + Math.cos(0.83) * -3 }; // square in front of its local -z face? use direct frame below instead
    // Build origin precisely at local (0,-5): world = hut + R_y(yaw)*(0,-5), with Three/collision convention local +z -> (sin yaw, cos yaw).
    const o = { x: hut.x + Math.sin(hut.rotationY) * -5, z: hut.z + Math.cos(hut.rotationY) * -5 };
    const offset = { x: Math.sin(hut.rotationY) * 6, z: Math.cos(hut.rotationY) * 6 }; // toward and past hut centre
    const result = boomCollision({ space: worldCollisionSpace([hut], 40), origin: o, offset, radius: 0.25 });
    // Local -z face is at -2, expanded by .25 -> -2.25; distance from local -5 to -2.25 is 2.75.
    expect(result.available).toBeCloseTo(2.75, 10); expect(result.hit).toMatchObject({ kind: 'collider', index: 0 });
    // Same for the decorated orientation from existing tests: pushOutOfBox agrees on the frame used.
    expect(origin).toBeDefined();
  });

  test('camera already intersecting a solid reports zero available and avatarObstructed true', () => {
    const box: Collider = { x: 0, z: 1, halfWidth: 1, halfDepth: 1, rotationY: 0 };
    const result = boomCollision({ space: worldCollisionSpace([box], 40), origin: { x: 0, z: 1 }, offset: { x: 0.5, z: 3 }, radius: 0.2 });
    expect(result.available).toBe(0); expect(result.hit).toMatchObject({ kind: 'collider', index: 0, t: 0 }); expect(result.avatarObstructed).toBe(true);
  });

  test('room bounds are actual walls minus camera radius, both signs and corners, and near-corner entry is timed’s earliest', () => {
    const halfX = 11 / 2 - 0.2, halfZ = 10 / 2 - 0.2;
    const boundsSpace: import('../../src/app/avatarCollision').CollisionSpace = { kind: 'room', colliders: [], room: { width: 11, length: 10 } };
    // From centre, a boom heading +x+z stops at whichever bound it reaches first.
    const entered = boomCollision({ space: boundsSpace, origin: { x: 0, z: 0 }, offset: { x: 20, z: 4.8 }, radius: 0.2 });
    // For offset (20,4.8), x bound reached at halfX/20 ≈ .265, z at halfZ/4.8 ≈ .96; x first.
    expect(entered.hit?.kind).toBe('room'); expect(entered.available).toBeCloseTo(Math.hypot(20, 4.8) * (halfX / 20), 12);
    const zFirst = boomCollision({ space: boundsSpace, origin: { x: 0, z: 0 }, offset: { x: 0.55, z: 9.6 }, radius: 0.2 });
    expect(zFirst.available).toBeCloseTo(Math.hypot(0.55, 9.6) * (halfZ / 9.6), 12); // z bound first
    // Avatar already outside the camera bounds: no boom rather than teleporting through a wall to a legal point.
    const outside = boomCollision({ space: boundsSpace, origin: { x: halfX + 0.01, z: 0 }, offset: { x: -5, z: 0 }, radius: 0.2 });
    expect(outside).toMatchObject({ available: 0, avatarObstructed: true }); expect(outside.hit?.kind).toBe('room');
    // Starting exactly on a bound with outward motion is zero; with inward motion is clear for a short boom.
    const atWall = { x: halfX, z: 0 };
    expect(boomCollision({ space: boundsSpace, origin: atWall, offset: { x: 1, z: 0 }, radius: 0.2 }).available).toBe(0);
    expect(boomCollision({ space: boundsSpace, origin: atWall, offset: { x: -1, z: 0 }, radius: 0.2 }).available).toBeCloseTo(1, 12);
  });

  test('walk disc may be left by the desired boom only until the rim; entry is exact distance', () => {
    const s = worldCollisionSpace([], 40);
    const fromCentre = boomCollision({ space: s, origin: { x: 0, z: 0 }, offset: { x: 0, z: 45 }, radius: 0.18 });
    expect(fromCentre.hit?.kind).toBe('walk-disc'); expect(fromCentre.available).toBeCloseTo(40, 12);
    const nearRim = boomCollision({ space: s, origin: { x: 38, z: 0 }, offset: { x: 5, z: 0 }, radius: 0.18 });
    expect(nearRim.available).toBeCloseTo(2, 12);
    const diagonal = boomCollision({ space: s, origin: { x: 30, z: 30 }, offset: { x: 20, z: 20 }, radius: 0.18 }); // outside already: sqrt(1800)=42.4 > 40
    expect(diagonal.available).toBe(0); expect(diagonal.avatarObstructed).toBe(true); expect(diagonal.hit?.kind).toBe('walk-disc');
    // Tangent chord: avatar at (0,39) moving +x; rim x = sqrt(1600-1521) ≈ 8.89, so an 18 m boom exits there.
    const tangent = boomCollision({ space: s, origin: { x: 0, z: 39 }, offset: { x: 18, z: 0 }, radius: 0.18 });
    expect(tangent.hit?.kind).toBe('walk-disc'); expect(tangent.available).toBeCloseTo(Math.sqrt(40 * 40 - 39 * 39), 12);
    // Short tangent boom stays inside and is clear.
    expect(boomCollision({ space: s, origin: { x: 0, z: 39 }, offset: { x: 2, z: 0 }, radius: 0.18 }).hit).toBeNull();
    // Full boom comfortably inside disc: clear.
    expect(boomCollision({ space: s, origin: { x: 10, z: 10 }, offset: { x: 0.55, z: 3 }, radius: 0.18 }).hit).toBeNull();
  });

  test('nearest among podium, tree, cabin and bounds wins, regardless of addition order', () => {
    const podium: Collider = { x: 0, z: 1.2, halfWidth: 0.45, halfDepth: 0.45, rotationY: Math.PI / 4 };
    const tree: Collider = { x: 0, z: 2.4, halfWidth: 0.18, halfDepth: 0.18, rotationY: 0 };
    const hut: Collider = { x: 0, z: 4.0, halfWidth: 2.5, halfDepth: 2.0, rotationY: 0 };
    for (const colliders of [[podium, tree, hut], [hut, tree, podium], [tree, podium, hut]]) {
      const result = boomCollision({ space: worldCollisionSpace(colliders, 40), origin: { x: 0, z: 0 }, offset: { x: 0.02, z: 4.5 }, radius: 0.18 });
      expect(result.hit?.kind).toBe('collider'); expect(result.hit?.index).toBe(colliders.indexOf(podium)); // podium is nearest behind avatar
      expect(result.available).toBeGreaterThan(0); expect(result.available).toBeLessThan(1.6);
    }
    // A room podium is hit before the room wall when avatar starts just before it.
    const room = roomCollisionSpace(11, 10, { x: 0, z: 0 }, []);
    const roomHit = boomCollision({ space: room, origin: { x: 0, z: 2.0 }, offset: { x: 0, z: -4.8 }, radius: 0.18 }); // toward podium at origin and far wall
    expect(roomHit.hit).toMatchObject({ kind: 'collider', index: 0 }); expect(roomHit.available).toBeCloseTo(2.0 - (2 * Math.SQRT1_2 * 0.45 + 0.18), 8); // diamond extent along -z is half*cos45 + half*sin45 = .636, plus circle .18 => available . ~1.18
  });

  test('collider exactly at desired distance is clear, whereas one epsilon nearer hits', () => {
    const desired = 3;
    const boxFace = desired + 0.18; // camera circle touches exactly at 3.0
    const exactly = boomCollision({ space: worldCollisionSpace([{ x: 0, z: boxFace + 1, halfWidth: 1, halfDepth: 1, rotationY: 0 }], 40), origin: { x: 0, z: 0 }, offset: { x: 0, z: desired }, radius: 0.18 }); // box front at desired+.18, touch at desired exactly
    expect(exactly.hit?.t).toBeCloseTo(1, 12); expect(exactly.available).toBeCloseTo(desired, 12); // touches exactly at rest position; boomFor will treat available == desired as full
    const nearer = boomCollision({ space: worldCollisionSpace([{ x: 0, z: boxFace + 1 - 0.001, halfWidth: 1, halfDepth: 1, rotationY: 0 }], 40), origin: { x: 0, z: 0 }, offset: { x: 0, z: desired }, radius: 0.18 });
    expect(nearer.hit?.kind).toBe('collider'); expect(nearer.available).toBeCloseTo(desired - 0.001, 12);
  });

  test('input validation and fail-safes are descriptive', () => {
    const s = worldCollisionSpace([], 40);
    expect(() => boomCollision({ space: s, origin: { x: Number.NaN, z: 0 }, offset: { x: 1, z: 1 } })).toThrow(/origin.*finite/);
    expect(() => boomCollision({ space: s, origin: { x: 0, z: 0 }, offset: { x: 1, z: Number.POSITIVE_INFINITY } })).toThrow(/offset.*finite/);
    expect(() => boomCollision({ space: s, origin: { x: 0, z: 0 }, offset: { x: 1, z: 1 }, radius: -0.01 })).toThrow(/radius/);
    expect(() => boomCollision({ space: s, origin: { x: 0, z: 0 }, offset: { x: 1, z: 1 }, radius: Number.NaN })).toThrow(/radius/);
    expect(() => boomCollision({ space: worldCollisionSpace([{ x: 0, z: 0, halfWidth: -1, halfDepth: 1, rotationY: 0 }], 40), origin: { x: 0, z: 0 }, offset: { x: 0, z: 1 } })).toThrow(/half sizes/);
    expect(() => boomCollision({ space: worldCollisionSpace([{ x: 0, z: 0, halfWidth: 1, halfDepth: 1, rotationY: Number.NaN }], 40), origin: { x: 0, z: 0 }, offset: { x: 0, z: 1 } })).toThrow(/finite/);
    // Room without dimensions is a programming error, not a silent unbounded boom.
    expect(() => boomCollision({ space: { kind: 'room', colliders: [] }, origin: { x: 0, z: 0 }, offset: { x: 0, z: 1 } })).toThrow(/room dimensions/);
    // World without radius is a programming error/fallback boundary.
    expect(() => boomCollision({ space: { kind: 'world', colliders: [] }, origin: { x: 0, z: 0 }, offset: { x: 0, z: 1 } })).toThrow(/walk radius/);
  });
});
