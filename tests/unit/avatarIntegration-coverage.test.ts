/** Targeted branch/edge behaviour that the main contract suites do not naturally exercise. Not a second requirements spec. */
import { describe, expect, test, vi } from 'vitest';
import * as THREE from 'three';
import { AvatarRuntime, startupAvatarFailure } from '../../src/app/avatarRuntime';
import type { AvatarGroup } from '../../src/scene/avatars/contract';
import type { AvatarId } from '../../src/scene/avatars/catalog';
import { boomCollision, worldCollisionSpace, constrainPlayerPosition } from '../../src/app/avatarCollision';
import { avatarCamera } from '../../src/app/avatarCamera';

describe('runtime branches and error normalisation', () => {
  test('default builder is the real registry and produces a measured avatar group', () => {
    const r = new AvatarRuntime('doctor'); // no injected builder: exercises defaultBuild
    expect(r.selection).toBe('doctor'); expect(r.avatarGroup?.name).toBe('avatar-doctor'); expect(r.avatarBounds?.height).toBeGreaterThan(1.7); r.teardown();
  });
  test('empty Error message, non-Error falsy throw and plain object throw become useful strings', () => {
    for (const [thrown, expected] of [[new Error(''), 'Error'], ['', 'unknown avatar build error'], [{ nope: 1 }, '[object Object]']] as const) {
      const r = new AvatarRuntime(null, () => { throw thrown; });
      const result = r.select('chef'); expect(result.ok).toBe(false); expect(result.error).toContain(expected);
    }
  });
  test('safeDispose tolerates a group with a blank name and logs object Error vs string', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const parent = new THREE.Group(); const group = new THREE.Group() as AvatarGroup; group.name = ''; group.userData = {}; group.dispose = vi.fn(() => { throw 'string dispose'; });
    const r = new AvatarRuntime('chef', () => group, parent); r.teardown(); expect(warn).toHaveBeenCalledWith(expect.stringContaining('group'), 'string dispose'); warn.mockRestore();
  });
  test('startup helper distinguishes a real failure from absence/current success', () => {
    const ok = new AvatarRuntime(null); expect(startupAvatarFailure(ok)).toBeNull();
    const failed = new AvatarRuntime('doctor', () => { throw new Error('detail'); }); expect(startupAvatarFailure(failed)).toBe('Your saved avatar couldn’t be built: detail. Showing first person.');
    failed.teardown(); expect(startupAvatarFailure(failed)).toBeNull();
  });
});

describe('collision exact edge cases', () => {
  const collider = (over: Partial<import('../../src/app/collision').Collider> = {}) => ({ x: 0, z: 0, halfWidth: 1, halfDepth: 1, rotationY: 0, ...over });
  test('player room space without dimensions falls back to disc radius 0 rather than reading undefined', () => {
    const space = { kind: 'room' as const, colliders: [] }; // pathological hand-built space
    expect(constrainPlayerPosition({ x: 5, z: 5 }, space)).toEqual({ x: 0, z: 0 }); // disc clamp 0, exact contract of ?? 0
  });
  test('parallel segment outside a slab never hits; parallel inside remains eligible', () => {
    const s = worldCollisionSpace([collider({ x: 0, z: 4 })], 40);
    // Moving purely sideways at z=0, box front at z=3: outside z-slabs -> null regardless of long x path.
    expect(boomCollision({ space: s, origin: { x: -10, z: 0 }, offset: { x: 20, z: 0 } }).hit).toBeNull();
    // Moving purely sideways at z=4 through the box: hits at left side and exits right; first contact is left face.
    const across = boomCollision({ space: s, origin: { x: -5, z: 4 }, offset: { x: 10, z: 0 }, radius: 0.2 }); expect(across.hit?.kind).toBe('collider'); expect(across.available).toBeCloseTo(5 - 1 - 0.2, 8);
    // Moving purely sideways at z exactly on expanded boundary is still a hit at origin/first segment overlap, not NaN.
    const edge = boomCollision({ space: s, origin: { x: -5, z: 3.2 }, offset: { x: 10, z: 0 }, radius: 0.2 }); expect(edge.hit?.kind).toBe('collider');
  });

  test('segment exactly tangent to a non-rotated box touches rather than penetrates', () => {
    // Circle radius 0.2, box face z=2.0. Boom path at x far outside box width+radius: no hit.
    const s = worldCollisionSpace([collider({ x: 0, z: 2 })], 40); // front at z=1, back 3; target path x=5 no overlap
    expect(boomCollision({ space: s, origin: { x: 5, z: -3 }, offset: { x: 0, z: 8 }, radius: 0.2 }).hit).toBeNull();
    // Path at x=1.2 exactly at width+radius: tangent in x-clamped region is already touching at every z within side slab; first contact at front.
    const tangent = boomCollision({ space: s, origin: { x: 1.2, z: -3 }, offset: { x: 0, z: 8 }, radius: 0.2 }); expect(tangent.hit?.kind).toBe('collider');
  });

  test('segment just grazing a corner does not count a collision; just inside does', () => {
    const box = collider({ x: 0, z: 4, halfWidth: 1, halfDepth: 1 }); // corner near (1,3)
    const s = worldCollisionSpace([box], 40);
    // Vertical ray x = 1.3 (>1+0.2? exactly outside by .1) -> no hit.
    expect(boomCollision({ space: s, origin: { x: 1.3, z: -5 }, offset: { x: 0, z: 12 }, radius: 0.2 }).hit).toBeNull();
    // x = 1.19 (<1.2) slightly overlaps corner/face region -> hit.
    expect(boomCollision({ space: s, origin: { x: 1.19, z: -5 }, offset: { x: 0, z: 12 }, radius: 0.2 }).hit?.kind).toBe('collider');
    // Diagonal path passing just outside the corner arc, then just inside.
    const outside = boomCollision({ space: s, origin: { x: -4, z: -4 }, offset: { x: 8, z: 6.05 }, radius: 0.2 }); // shallow diagonal that stays below/left of corner? assert only finite/available semantics
    expect(Number.isFinite(outside.available)).toBe(true);
  });

  test('vertical/horizontal/one-axis-zero wall contacts and degenerate partitions are finite and ordered', () => {
    const s = worldCollisionSpace([collider({ x: 1.5, z: 2.5, halfWidth: 0.7, halfDepth: 1.3, rotationY: Math.PI / 3 })], 60);
    for (const offset of [{ x: 0, z: 4.2 }, { x: 4.2, z: 0 }, { x: 2.1, z: 2.1 }, { x: -2.1, z: 3.7 }, { x: 0.0001, z: 0.0002 }]) {
      const r = boomCollision({ space: s, origin: { x: -1.7, z: -1.2 }, offset, radius: 0.23 });
      expect(Number.isFinite(r.available)).toBe(true); expect(r.available).toBeGreaterThanOrEqual(0); expect(r.available).toBeLessThanOrEqual(r.desiredLength + 1e-9);
    }
  });

  test('zero walk-disc offset handled by outer degenerate boom, and tiny total offset remains finite', () => {
    const s = worldCollisionSpace([], 40);
    expect(boomCollision({ space: s, origin: { x: 2, z: 3 }, offset: { x: 0, z: 0 } }).available).toBe(0); // L=0 early return, disc code not reached
    const tiny = boomCollision({ space: s, origin: { x: 2, z: 3 }, offset: { x: 1e-7, z: -1e-7 } }); expect(tiny.desiredLength).toBeGreaterThan(0); expect(Number.isFinite(tiny.available)).toBe(true);
  });

  test('bounds contact uses actual room dimensions even with zero/negative-safe camera radius and supports rooms with height metadata', () => {
    const room = { kind: 'room' as const, colliders: [], room: { width: 6, length: 8, height: 3.1 } }; expect(room.room?.height).toBe(3.1);
    const zero = boomCollision({ space: room, origin: { x: 0, z: 0 }, offset: { x: 0, z: 7.9 }, radius: 0 }); expect(zero.hit?.kind).toBe('room'); expect(zero.available).toBeCloseTo(4, 12); // walls at ±4 exactly with radius 0
    const tinyRoomRadiusLarge = boomCollision({ space: room, origin: { x: 0, z: 0 }, offset: { x: 0, z: 7.9 }, radius: 5.0 }); // camera radius exceeds room half: bounds collapse to centre, origin inside, any boom leaves immediately
    expect(tinyRoomRadiusLarge.available).toBe(0);
  });

  test('walk disc considers a boom that starts just inside and exits at the rim, and one that stays exactly inside', () => {
    const s = worldCollisionSpace([], 12.5);
    const out = boomCollision({ space: s, origin: { x: 0, z: 12.5 }, offset: { x: 0.4, z: 0.6 } }); // on rim, any outward component leaves immediately
    expect(out.hit?.kind).toBe('walk-disc'); expect(out.available).toBe(0);
    const inward = boomCollision({ space: s, origin: { x: 0, z: 12.5 }, offset: { x: 0.2, z: -1.2 } }); // starts on rim but heads inside; immediate tangent geometry may still be 0 or positive, must be finite and not overshoot
    expect(inward.available).toBeGreaterThanOrEqual(0); expect(inward.available).toBeLessThanOrEqual(inward.desiredLength + 1e-9);
  });
});

describe('camera fallback branches and boom absence', () => {
  test('no space is allowed only as a programming/test seam: full boom, no collision/hit, diagnostics still derived', () => {
    const out = avatarCamera({ selection: 'doctor', yaw: 0.4, pitch: 0.1, rigOrigin: { x: 1, y: 0, z: 2 } });
    expect(out.mode).toBe('third-person'); expect(out.collision).toBeNull(); expect(out.boom?.limited).toBe(false); expect(out.availableBack).toBeCloseTo(3.0, 12); expect(out.view?.localPosition.z).toBeCloseTo(3.0, 12);
  });
  test('zero-length desired boom falls back by cramped rule and reports zeroed diagnostics, not NaN', () => {
    const out = avatarCamera({ selection: 'doctor', yaw: 0, pitch: 0.2, rigOrigin: { x: 0, y: 0, z: 0 }, space: worldCollisionSpace([], 40), constants: { right: 0, back: 0, crampedBack: 0.0001, boomMargin: 0 } });
    expect(out.mode).toBe('first-person-fallback'); expect(out.fallbackReason).toBe('cramped-boom'); expect(Number.isFinite(out.actual.back)).toBe(true); expect(out.availableBack).toBe(0); expect(out.boom?.back).toBe(0);
    const accepted = avatarCamera({ selection: 'doctor', yaw: 0, pitch: 0, rigOrigin: { x: 0, y: 0, z: 0 }, space: worldCollisionSpace([], 40), constants: { right: 0, back: 0, crampedBack: 0, boomMargin: 0 } });
    expect(accepted.mode).toBe('third-person'); expect(accepted.view?.localPosition).toMatchObject({ x: 0, y: 2.15, z: 0 }); expect(accepted.availableBack).toBe(0);
  });
  test('XR with a non-null selection but no world still reports hide/no view; flat re-shows with same selection', () => {
    const xr = avatarCamera({ selection: 'farmer', xr: true, yaw: 0, pitch: 0, rigOrigin: { x: 0, y: 0, z: 0 } }); expect(xr).toMatchObject({ mode: 'xr', avatarVisible: false, view: null });
    const flat = avatarCamera({ selection: 'farmer', xr: false, yaw: 0, pitch: 0, rigOrigin: { x: 0, y: 0, z: 0 } }); expect(flat.avatarVisible).toBe(true);
  });
});

describe('runtime/collision property-style edge sweep', () => {
  test('stringify handles functions and throwing toJSON without breaking invalid-id rejection', () => {
    const r = new AvatarRuntime(null);
    const fn = () => 'doctor'; expect(r.select(fn as unknown as AvatarId).error).toContain('=>');
    const thrown = { toJSON: () => { throw new Error('no json'); }, toString: () => '[thrown]' }; expect(r.select(thrown as unknown as AvatarId).error).toContain('[thrown]');
    const nullProto = Object.create(null); expect(r.select(nullProto as unknown as AvatarId).error).toMatch(/Unknown avatar/);
  });
  test('seeded sweep over rooms/worlds: every result finite, within [0, desiredLength], hit bounds consistent', () => {
    let seed = 0xabcde;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < 400; i += 1) {
      const kind = rnd() < 0.5 ? 'world' : 'room';
      const colliders = Array.from({ length: Math.floor(rnd() * 4) }, () => ({ x: (rnd() - 0.5) * 7, z: (rnd() - 0.5) * 7, halfWidth: 0.05 + rnd() * 2.2, halfDepth: 0.05 + rnd() * 2.2, rotationY: (rnd() - 0.5) * Math.PI * 2 }));
      const space = kind === 'world' ? worldCollisionSpace(colliders, 12 + rnd() * 40) : { kind: 'room' as const, colliders, room: { width: 5 + rnd() * 10, length: 5 + rnd() * 10 } };
      const origin = { x: (rnd() - 0.5) * 9, z: (rnd() - 0.5) * 9 }; const offset = rnd() < 0.12 ? { x: (rnd() - 0.5) * 0.00001, z: (rnd() - 0.5) * 0.00001 } : { x: (rnd() - 0.5) * 8, z: (rnd() - 0.5) * 8 };
      const result = boomCollision({ space, origin, offset, radius: rnd() < 0.15 ? 0 : 0.18 + rnd() * 0.25 });
      expect(Number.isFinite(result.desiredLength)).toBe(true); expect(result.desiredLength).toBeGreaterThanOrEqual(0); expect(Number.isFinite(result.available)).toBe(true); expect(result.available).toBeGreaterThanOrEqual(-1e-9); expect(result.available).toBeLessThanOrEqual(result.desiredLength + 1e-9); expect(result.avatarObstructed).toBe(result.available === 0 && (result.hit?.t ?? 1) === 0); if (result.hit) { expect(result.hit.t).toBeGreaterThanOrEqual(0); expect(result.hit.t).toBeLessThanOrEqual(1); }
    }
  });

  test('parallel face: fixed gap greater/equal/smaller than radius, and a degenerate room with oversized camera', () => {
    const box = { x: 0, z: 4, halfWidth: 1.4, halfDepth: 0.6, rotationY: 0 };
    const s = worldCollisionSpace([box], 40);
    // Segment parallel to front/back at x = 2.0 (clear of width+radius), z varies: expect finite no-hit.
    const clear = boomCollision({ space: s, origin: { x: 2.4, z: -2 }, offset: { x: 0, z: 5 }, radius: 0.2 }); expect(clear.available).toBe(5);
    // Segment parallel just inside front face x=0 at z fixed beyond depth: no hit, available full.
    const parallel = boomCollision({ space: s, origin: { x: 0, z: 1.0 }, offset: { x: 2.4, z: 0 }, radius: 0.2 }); expect(Number.isFinite(parallel.available)).toBe(true);
    // Radius bigger than a room: bounds collapse; any nonzero offset away from centre has zero allowed distance, never negative.
    const tiny = { kind: 'room' as const, colliders: [], room: { width: 0.5, length: 0.5 } }; expect(boomCollision({ space: tiny, origin: { x: 0, z: 0 }, offset: { x: 1, z: 0.2 }, radius: 2.0 }).available).toBe(0);
  });

  test('nearest-hit tie/zero velocities and bounds edge signs remain finite with extreme angles', () => {
    const hut = { x: -1.2, z: 0.7, halfWidth: 2.0, halfDepth: 1.0, rotationY: -Math.PI / 2 + 0.03 };
    const s = worldCollisionSpace([hut], 25.5);
    for (const offset of [{ x: 1e-8, z: -1e-8 }, { x: -3.4, z: 0.00001 }, { x: 0.00001, z: 3.4 }]) { 
      const r = boomCollision({ space: s, origin: { x: -1.2, z: 0.7 }, offset, radius: 0.18 }); // avatar exactly at hut centre: obstructed, zero, no NaN
      expect(Number.isFinite(r.available)).toBe(true); expect(r.available).toBe(0); expect(r.avatarObstructed).toBe(true);
    }
    // Rotated hut contacted from each local side with a nearly-degenerate circle radius.
    for (const radius of [0, 0.00001, 0.36]) for (const side of [-1, 1]) {
      const offset = side < 0 ? { x: -4.0, z: 0.05 } : { x: 0.05, z: 4.0 };
      const r = boomCollision({ space: s, origin: side < 0 ? { x: 3.0, z: 0.8 } : { x: -1.1, z: -4.2 }, offset, radius }); expect(Number.isFinite(r.available)).toBe(true); expect(r.available).toBeGreaterThanOrEqual(0); expect(r.available).toBeLessThanOrEqual(r.desiredLength + 1e-9);
    }
  });
});

describe('collision constant and bounds edge branches', () => {
  test('a segment parallel to a face at a fixed gap keeps that gap for the whole region and correctly misses/hits', () => {
    const box = { x: 0, z: 0, halfWidth: 1, halfDepth: 1, rotationY: 0 }; const s = worldCollisionSpace([box], 40);
    const gap = boomCollision({ space: s, origin: { x: 2.0, z: -0.5 }, offset: { x: 0, z: 1.0 }, radius: 0.2 }); // x=2 outside right face at 1; gap 1 > r; segment z stays inside [-.5,.5]
    expect(gap.hit).toBeNull(); expect(gap.available).toBeCloseTo(1.0, 12);
    const touching = boomCollision({ space: s, origin: { x: 1.2, z: -0.5 }, offset: { x: 0, z: 1.0 }, radius: 0.2 }); // gap exactly radius
    expect(touching.hit?.kind).toBe('collider'); expect(touching.available).toBe(0); // starts touching, zero boom
  });
  test('room corners and near-zero rect dimensions never yield negative bounds or NaN', () => {
    const tiny = { kind: 'room' as const, colliders: [], room: { width: 0.2, length: 0.3 } };
    for (const origin of [{ x: 0, z: 0 }, { x: 0.09, z: 0.14 }, { x: -0.09, z: -0.14 }]) { const r = boomCollision({ space: tiny, origin, offset: { x: 0.05, z: -0.05 }, radius: 0.18 }); expect(r.available).toBeGreaterThanOrEqual(0); expect(Number.isFinite(r.available)).toBe(true); }
  });
});
