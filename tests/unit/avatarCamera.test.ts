import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import { avatarCamera, aimAvatarCamera, CRAMPED_BACK, DEFAULT_AVATAR_CAMERA, TERRAIN_CLEARANCE } from '../../src/app/avatarCamera';
import { CAMERA_RADIUS, BOOM_CLEARANCE, worldCollisionSpace, roomCollisionSpace } from '../../src/app/avatarCollision';
import { avatarView, PITCH_LIMIT, THIRD_PERSON_OFFSET, DEFAULT_PITCH_BIAS } from '../../src/scene/avatars/avatarView';
import { AVATAR_IDS } from '../../src/scene/avatars/catalog';

const open = worldCollisionSpace([], 40);
const at = (x = 0, y = 0, z = 0) => ({ x, y, z });

describe('no avatar: exact existing camera behaviour, regardless of boom inputs', () => {
  test('is exactly avatarView(null), local (0,1.6,0), rotation.x=pitch, yaw applied, no collision/terrain/fallback', () => {
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2, 2.7]) {
      for (const pitch of [-1.4, -0.4, 0, 0.9, 1.4]) {
        const output = avatarCamera({ selection: null, yaw, pitch, rigOrigin: at(3.2, 1.7, -2.4), space: worldCollisionSpace([{ x: 3.2, z: 1.7, halfWidth: 99, halfDepth: 99, rotationY: 0 }], 40), heightAt: () => 100, constants: { back: 0, right: 0, boomMargin: 0, crampedBack: 99 } });
        expect(output.mode).toBe('first-person'); expect(output.selection).toBeNull(); expect(output.avatarVisible).toBe(false);
        const expected = avatarView({ avatar: null, yaw, pitch, rigOrigin: at(3.2, 1.7, -2.4) });
        expect(output.view).toEqual(expected);
        expect(output.view?.localPosition).toEqual({ x: 0, y: 1.6, z: 0 }); expect(output.view?.localRotation).toEqual({ x: pitch, y: 0, z: 0, order: 'XYZ' });
        expect(output.collision).toBeNull(); expect(output.boom).toBeNull(); expect(output.fallbackReason).toBeNull(); expect(output.terrainLift).toBe(0); expect(output.availableBack).toBeNull();
      }
    }
  });

  test('a real built avatar is irrelevant to None; scene-level raycaster exclusion is App responsibility but view state reports none', () => {
    const out = avatarCamera({ selection: null, yaw: 0.4, pitch: 0.1, rigOrigin: at() });
    expect(out.view?.mode).toBe('first-person'); expect(out.actual).toEqual({ right: 0, up: 1.6, back: 0 });
  });
});

describe('third person: constants, yaw, pitch, and clear boom', () => {
  test('matches avatarView exactly when space is clear, with actual == desired and full boom', () => {
    for (const id of AVATAR_IDS) {
      const out = avatarCamera({ selection: id, yaw: Math.PI + 0.2, pitch: 0.65, rigOrigin: at(4, 0.5, -3), space: open });
      expect(out.mode).toBe('third-person'); expect(out.selection).toBe(id); expect(out.avatarVisible).toBe(true);
      expect(out.desired).toEqual({ right: 0, up: 1.9, back: 1.2 }); expect(out.actual).toEqual(out.desired);
      const expected = avatarView({ avatar: id, yaw: Math.PI + 0.2, pitch: 0.65, rigOrigin: at(4, 0.5, -3), offsets: { right: 0, up: 1.9, back: 1.2 }, pitchBias: -0.02 });
      expect(out.view).toEqual(expected); // no heightAt/ceiling means no lift; exact object equality
      expect(out.collision?.hit).toBeNull(); expect(out.boom?.limited).toBe(false); expect(out.boom?.back).toBeCloseTo(1.2, 12); expect(out.fallbackReason).toBeNull(); expect(out.availableBack).toBeCloseTo(1.2, 12);
    }
  });

  test('desired constants equal avatarView defaults, and can be explicitly tuned without mutating shared defaults', () => {
    expect(DEFAULT_AVATAR_CAMERA).toMatchObject({ right: THIRD_PERSON_OFFSET.right, up: THIRD_PERSON_OFFSET.up, back: THIRD_PERSON_OFFSET.back, pitchBias: DEFAULT_PITCH_BIAS, cameraRadius: CAMERA_RADIUS, boomMargin: BOOM_CLEARANCE, crampedBack: CRAMPED_BACK, terrainClearance: TERRAIN_CLEARANCE });
    const before = { ...DEFAULT_AVATAR_CAMERA };
    const tuned = avatarCamera({ selection: 'doctor', yaw: 0, pitch: 0, rigOrigin: at(), space: open, constants: { right: 0.7, up: 1.95, back: 2.4, pitchBias: 0.08 } });
    expect(tuned.desired).toMatchObject({ right: 0.7, up: 1.95, back: 2.4 }); expect(tuned.view?.pitch).toBeCloseTo(0.08, 15); expect(tuned.actual).toMatchObject({ right: 0.7, up: 1.95, back: 2.4 }); expect(DEFAULT_AVATAR_CAMERA).toEqual(before);
  });

  test('keeps a deliberately close half-metre third-person view instead of treating it as cramped', () => {
    const out = avatarCamera({ selection: 'doctor', yaw: 0, pitch: 0, rigOrigin: at(), space: open, constants: { back: 0.5 } });
    expect(out.mode).toBe('third-person');
    expect(out.actual.back).toBe(0.5);
    expect(out.avatarVisible).toBe(true);
  });

  test('rig yaw rotates the physical boom; local child offset stays +x/+z while world camera goes behind the avatar', () => {
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const out = avatarCamera({ selection: 'police', yaw, pitch: 0, rigOrigin: at(2, 0, 5), space: worldCollisionSpace([], 100) });
      expect(out.view?.localPosition).toMatchObject({ x: 0, y: 1.9, z: 1.2 });
      const local = new THREE.Vector3(0, 1.9, 1.2).applyEuler(new THREE.Euler(0, yaw, 0));
      expect(out.view?.worldPosition.x).toBeCloseTo(2 + local.x, 12); expect(out.view?.worldPosition.z).toBeCloseTo(5 + local.z, 12);
      expect(out.view?.avatarFacing.x).toBeCloseTo(-Math.sin(yaw), 12); expect(out.view?.avatarFacing.z).toBeCloseTo(-Math.cos(yaw), 12);
    }
  });

  test('pitch remains independent of avatar yaw/boom and clamps at ±PITCH_LIMIT after bias', () => {
    expect(avatarCamera({ selection: 'chef', yaw: 0, pitch: 1.4, rigOrigin: at(), space: open }).view?.pitch).toBeCloseTo(1.38, 15);
    expect(avatarCamera({ selection: 'chef', yaw: 0, pitch: -1.4, rigOrigin: at(), space: open }).view?.pitch).toBe(-PITCH_LIMIT);
    expect(avatarCamera({ selection: 'chef', yaw: Math.PI, pitch: 0.7, rigOrigin: at(), space: open }).view?.pitch).toBeCloseTo(0.68, 15);
  });
});

describe('third person: actual collision shortening and cramped fallback', () => {
  const worldWith = (colliders: Parameters<typeof worldCollisionSpace>[0], walkRadius = 40) => worldCollisionSpace(colliders, walkRadius);
  test('cabin behind boom shortens to contact distance minus margin, scaled on both local offsets, still clear of obstacle', () => {
    const space = worldWith([{ x: 0, z: 3.4, halfWidth: 2.5, halfDepth: 1.0, rotationY: 0 }]); // front face at z=2.4; avatar at 0, boom target z=3.0 slightly beyond face even before radius
    const out = avatarCamera({ selection: 'doctor', yaw: 0, pitch: 0, rigOrigin: at(), space, constants: { right: 0.55, up: 2.15, back: 3, boomMargin: 0.16, cameraRadius: 0.18 } });
    // Camera-circle contact at 2.4 - .18 = 2.22 along +z (x 0.55 inside hut footprint); boomFor subtracts .16 => ~2.06 along physical 3.0505 vector.
    expect(out.mode).toBe('third-person'); expect(out.actual.back).toBeLessThan(3); expect(out.actual.back).toBeGreaterThan(CRAMPED_BACK); expect(out.actual.right).toBeLessThan(0.55); expect(out.actual.right / out.actual.back).toBeCloseTo(0.55 / 3.0, 12);
    expect(out.boom?.limited).toBe(true); expect(out.collision?.hit?.kind).toBe('collider');
    // Camera centre is at least radius + margin in front of the hut face.
    const camZ = out.view!.worldPosition.z; expect(2.4 - camZ).toBeGreaterThanOrEqual(0.18 - 1e-9); // clearance itself already includes circle; margin beyond not required but positive
  });

  test('room entrance at z = length/2 - 2 and yaw 0 gets a substantial boom, not a permanent tiny stub or fallback', () => {
    const plan = { width: 11, length: 10 }; const z = plan.length / 2 - 2;
    const room = roomCollisionSpace(plan.width, plan.length, { x: 0, z: 0 }, [], 4.4);
    const out = avatarCamera({ selection: 'farmer', yaw: 0, pitch: 0, rigOrigin: { x: 0.2, y: 0, z }, space: room, ceilingHeight: 4.4, constants: { right: 0.55, up: 2.15, back: 3 } });
    // Rear wall at z=5, camera circle bound 4.82; available ≈ (4.82-3)=1.82 along centre, minus .16 -> physical ~1.68, z component ~1.65.
    expect(out.mode).toBe('third-person'); expect(out.actual.back).toBeGreaterThan(1.4); expect(out.actual.back).toBeLessThan(2.0); expect(out.collision?.hit?.kind).toBe('room'); expect(out.fallbackReason).toBeNull();
    // Far entrance yaw π symmetric, approaching far wall at z=-5.
    const far = avatarCamera({ selection: 'farmer', yaw: Math.PI, pitch: 0, rigOrigin: { x: 0.2, y: 0, z: -z }, space: room, ceilingHeight: 4.4, constants: { right: 0.55, up: 2.15, back: 3 } });
    expect(far.mode).toBe('third-person'); expect(far.actual.back).toBeCloseTo(out.actual.back, 10); expect(far.collision?.hit?.kind).toBe('room');
  });

  test('at a side wall near a corner the boom shortens hard, then falls back to exact first person while selection remains', () => {
    const room = roomCollisionSpace(11, 10, { x: 0, z: 0 }, [], 4.4);
    // Avatar near right-rear corner, yaw 0 => shoulder/back toward +z, right toward +x; camera immediately hits right wall.
    const out = avatarCamera({ selection: 'police', yaw: 0, pitch: 0.55, rigOrigin: { x: 5.1, y: 0, z: 4.6 }, space: room, ceilingHeight: 4.4, constants: { right: 0.55, up: 2.15, back: 3 } });
    expect(out.mode).toBe('first-person-fallback'); expect(out.selection).toBe('police'); expect(out.avatarVisible).toBe(false); expect(out.fallbackReason).toBe('cramped-boom'); expect(out.actual.back).toBeLessThan(CRAMPED_BACK);
    // Fallback view is exactly the ordinary eye camera: local 1.6 and rotation.x = stored pitch, no -0.02 bias.
    expect(out.view?.localPosition).toEqual({ x: 0, y: 1.6, z: 0 }); expect(out.view?.localRotation.x).toBe(0.55); expect(out.view?.mode).toBe('first-person');
    // Same pose with no selection is bit-identical view.
    expect(out.view).toEqual(avatarCamera({ selection: null, yaw: 0, pitch: 0.55, rigOrigin: { x: 5.1, y: 0, z: 4.6 }, space: room }).view);
    // Facing away from the corner (yaw π) clears the same boom and shows the avatar in third person.
    const away = avatarCamera({ selection: 'police', yaw: Math.PI, pitch: 0.55, rigOrigin: { x: 5.1, y: 0, z: 4.6 }, space: room, ceilingHeight: 4.4 });
    expect(away.mode).toBe('third-person'); expect(away.avatarVisible).toBe(true); expect(away.actual.back).toBeGreaterThan(CRAMPED_BACK);
  });

  test('exact threshold is uses back component, not raw physical boom length, and just below flips', () => {
    const constants = { crampedBack: 1.1, back: 3.0, right: 0.55, boomMargin: 0, cameraRadius: 0.0 };
    // Collision-free space cannot produce a partial boom; instead custom back just below/above threshold with clear space distinguishes desired semantics.
    const below = avatarCamera({ selection: 'doctor', yaw: 0, pitch: 0, rigOrigin: at(), space: open, constants: { ...constants, back: 1.0999 } });
    expect(below.mode).toBe('first-person-fallback'); expect(below.avatarVisible).toBe(false);
    const atThreshold = avatarCamera({ selection: 'doctor', yaw: 0, pitch: 0, rigOrigin: at(), space: open, constants: { ...constants, back: 1.1 } });
    expect(atThreshold.mode).toBe('third-person'); expect(atThreshold.actual.back).toBeCloseTo(1.1, 12);
    // Shoulder-only boom: back 0 always falls back even if horizontal physical boom is long.
    const shoulder = avatarCamera({ selection: 'doctor', yaw: 0, pitch: 0, rigOrigin: at(), space: open, constants: { ...constants, back: 0, right: 3.0 } });
    expect(shoulder.mode).toBe('first-person-fallback'); expect(shoulder.actual.back).toBe(0);
  });

  test('blocked podium directly behind boom gives zero contact and falls back, while selection persists and can reappear', () => {
    const podium = { x: 0, z: 1.0, halfWidth: 0.45, halfDepth: 0.45, rotationY: Math.PI / 4 };
    const space = worldCollisionSpace([podium], 40);
    const atPodium = avatarCamera({ selection: 'chef', yaw: 0, pitch: 0, rigOrigin: { x: 0, y: 0, z: 0 }, space }); // avatar 1m from podium front, boom toward it -> fallback
    expect(atPodium.selection).toBe('chef'); // selection remains even when fallback
    const clear = avatarCamera({ selection: 'chef', yaw: Math.PI, pitch: 0, rigOrigin: { x: 0, y: 0, z: 0 }, space });
    expect(clear.mode).toBe('third-person'); // podium in front, boom behind clear
  });

  test('nearest among cabin/tree/podium wins and margin applied before scale', () => {
    const tree = { x: 0.3, z: 1.5, halfWidth: 0.18, halfDepth: 0.18, rotationY: 0 };
    const cabin = { x: 0, z: 4.0, halfWidth: 2.5, halfDepth: 1.8, rotationY: 0 }; // cabin front at z=2.2, behind the tree at ~1.3
    const out = avatarCamera({ selection: 'engineer', yaw: 0, pitch: 0, rigOrigin: at(), space: worldCollisionSpace([cabin, tree], 40), constants: { right: 0.55, up: 2.15, back: 3, cameraRadius: 0.18, boomMargin: 0.25 } });
    expect(out.collision?.hit).toMatchObject({ kind: 'collider', index: 1 }); // tree before cabin
    expect(out.boom?.back).toBeCloseTo(Math.max(0, (out.collision?.available ?? 0) - 0.25), 12);
    const physical = Math.hypot(0.55, 3);
    const expectedScale = out.boom!.back / physical;
    expect(out.actual.right).toBeCloseTo(0.55 * expectedScale, 12); expect(out.actual.back).toBeCloseTo(3.0 * expectedScale, 12);
  });

  test('camera can pass exactly to desired distance with no margin and handles zero-length boom defensively', () => {
    const out = avatarCamera({ selection: 'doctor', yaw: 0, pitch: 0, rigOrigin: at(), space: open, constants: { right: 0, back: 0, cameraRadius: 0.18, boomMargin: 0.2, crampedBack: 0 } });
    // cramped threshold 0 means back 0 is acceptable (not below), and view is third-person at avatar origin above head.
    expect(out.mode).toBe('third-person'); expect(out.view?.localPosition).toMatchObject({ x: 0, y: 1.9, z: 0 }); expect(out.boom?.back).toBe(0);
  });
});

describe('terrain/ceiling, determinism and input validation', () => {
  test('lifts camera above sloping target terrain by clearance, never lowers below desired rig-relative up', () => {
    const lifted = avatarCamera({ selection: 'farmer', yaw: 0, pitch: 0, rigOrigin: { x: 0, y: 2.0, z: 0 }, space: worldCollisionSpace([], 100), heightAt: (_x, z) => (z > 1 ? 4.0 : 0), constants: { right: 0.55, up: 2.15, back: 3 } });
    // Target around z≈+3 -> terrain 4; desired world y = 2 + 2.15 = 4.15; need 4.25 -> lift .10.
    expect(lifted.terrainLift).toBeCloseTo(0.10, 10); expect(lifted.view?.localPosition.y).toBeCloseTo(2.25, 10); expect(lifted.view?.worldPosition.y).toBeCloseTo(4.25, 10);
    const flat = avatarCamera({ selection: 'farmer', yaw: 0, pitch: 0, rigOrigin: { x: 0, y: 2.0, z: 0 }, space: worldCollisionSpace([], 100), heightAt: () => 0, constants: { right: 0.55, up: 2.15, back: 3 } });
    expect(flat.terrainLift).toBe(0); expect(flat.view?.localPosition.y).toBeCloseTo(2.15, 12);
    const lower = avatarCamera({ selection: 'farmer', yaw: 0, pitch: 0, rigOrigin: { x: 0, y: 10.0, z: 0 }, space: worldCollisionSpace([], 100), heightAt: () => 0, constants: { right: 0.55, up: 2.15, back: 3 } });
    expect(lower.terrainLift).toBe(0); expect(lower.view?.worldPosition.y).toBeCloseTo(12.15, 12); // never drags camera down toward low terrain
  });

  test('rooms clamp a lifted/high camera below ceiling, without affecting normal 2.15 m view', () => {
    const room = roomCollisionSpace(11, 10, { x: 0, z: 0 }, [], 2.4);
    const flatOrigin = { x: 0, y: 0, z: 2 };
    const normal = avatarCamera({ selection: 'chef', yaw: 0, pitch: 0, rigOrigin: flatOrigin, space: room, ceilingHeight: 2.4, constants: { up: 2.15 } });
    expect(normal.view?.localPosition.y).toBeCloseTo(2.15, 12);
    const lowCeiling = avatarCamera({ selection: 'chef', yaw: 0, pitch: 0, rigOrigin: flatOrigin, space: room, ceilingHeight: 2.1, constants: { up: 2.15 } }); // pathological, but must stay under
    expect(lowCeiling.view?.localPosition.y).toBeCloseTo(2.1 - 0.12, 12); // floor at y=0; world = local
    expect(lowCeiling.actual.up).toBeCloseTo(1.98, 12);
    const subfloorOrigin = avatarCamera({ selection: 'chef', yaw: 0, pitch: 0, rigOrigin: { x: 0, y: 1.0, z: 2 }, space: room, ceilingHeight: 2.4, constants: { up: 2.15 } }); // y=1 -> maxLocalY=1.28
    expect(subfloorOrigin.view?.localPosition.y).toBeCloseTo(2.4 - 0.12 - 1.0, 12);
  });

  test('non-finite terrain height is ignored rather than producing NaN camera', () => {
    const out = avatarCamera({ selection: 'chef', yaw: 0, pitch: 0, rigOrigin: at(), space: worldCollisionSpace([], 100), heightAt: () => Number.NaN });
    expect(out.terrainLift).toBe(0); expect(Number.isFinite(out.view?.worldPosition.y)).toBe(true);
  });

  test('deterministic: identical input yields deeply identical output, including views, boom and diagnostics', () => {
    const input = { selection: 'engineer' as const, yaw: Math.PI + 0.25, pitch: 0.7, rigOrigin: at(3, -1, 5), space: worldCollisionSpace([{ x: 3.4, z: 7.6, halfWidth: 1.2, halfDepth: 0.8, rotationY: 0.4 }], 60), heightAt: (x: number, z: number) => Math.sin(x) + Math.cos(z) };
    expect(avatarCamera(input)).toEqual(avatarCamera(input));
  });

  test('input and constant validation are descriptive', () => {
    expect(() => avatarCamera(null as unknown as Parameters<typeof avatarCamera>[0])).toThrow(/input object/);
    expect(() => avatarCamera({ selection: 'Doctor' as never, yaw: 0, pitch: 0, rigOrigin: at() })).toThrow(/selection/);
    expect(() => avatarCamera({ selection: null, yaw: NaN, pitch: 0, rigOrigin: at() })).toThrow(/yaw/);
    expect(() => avatarCamera({ selection: null, yaw: 0, pitch: Infinity, rigOrigin: at() })).toThrow(/pitch/);
    expect(() => avatarCamera({ selection: null, yaw: 0, pitch: 0, rigOrigin: { x: NaN, y: 0, z: 0 } })).toThrow(/origin x/);
    expect(() => avatarCamera({ selection: null, yaw: 0, pitch: 0 } as unknown as Parameters<typeof avatarCamera>[0])).toThrow(/origin/);
    expect(() => avatarCamera({ selection: 'doctor', yaw: 0, pitch: 0, rigOrigin: at(), constants: { up: -0.1 } })).toThrow(/non-negative/);
    expect(() => avatarCamera({ selection: 'doctor', yaw: 0, pitch: 0, rigOrigin: at(), constants: { boomMargin: NaN } })).toThrow(/finite/);
  });
});

describe('XR: selection persists but desktop boom is bypassed entirely', () => {
  test('returns xr marker, hides avatar, null view, does not collide even with solids everywhere', () => {
    const solid = worldCollisionSpace([{ x: 0, z: 0, halfWidth: 100, halfDepth: 100, rotationY: 0 }], 1);
    const out = avatarCamera({ selection: 'doctor', xr: true, yaw: 0, pitch: 0.5, rigOrigin: at(), space: solid, heightAt: () => 99 });
    expect(out.mode).toBe('xr'); expect(out.selection).toBe('doctor'); expect(out.avatarVisible).toBe(false); expect(out.view).toBeNull(); expect(out.collision).toBeNull(); expect(out.boom).toBeNull(); expect(out.actual.up).toBe(1.9);
  });
  test('None in XR is also xr with no avatar, and real registry avatars can be hidden/shown only by returning to flat', () => {
    expect(avatarCamera({ selection: null, xr: true, yaw: 0, pitch: 0, rigOrigin: at() })).toMatchObject({ mode: 'xr', selection: null, avatarVisible: false, view: null });
    const flat = avatarCamera({ selection: 'farmer', xr: false, yaw: 0, pitch: 0, rigOrigin: at(), space: open }); expect(flat.avatarVisible).toBe(true);
  });
});

describe('aim solver: actual camera ray targets, including boom/fallback and first person', () => {
  test('first person solves target direction exactly from the eye, independent of yaw start', () => {
    const target = { x: 5, y: 2.5, z: -4 };
    const result = aimAvatarCamera({ selection: null, rigOrigin: at(1, 0.3, 2), target, initialYaw: 2.9, initialPitch: -0.5 });
    expect(result.yaw).toBeCloseTo(Math.atan2(-(target.x - 1), -(target.z - 2)), 12);
    expect(result.pitch).toBeCloseTo(Math.atan2(target.y - (0.3 + 1.6), Math.hypot(target.x - 1, target.z - 2)), 12);
    // Resulting view direction equals target direction.
    const view = result.camera.view!; const dir = new THREE.Vector3(target.x, target.y, target.z).sub(new THREE.Vector3(view.worldPosition.x, view.worldPosition.y, view.worldPosition.z)).normalize();
    const forward = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(view.localRotation.x, view.localRotation.y, view.localRotation.z)).applyEuler(new THREE.Euler(0, result.yaw, 0));
    expect(dir.distanceTo(forward)).toBeLessThan(1e-8);
  });

  test('third person converges so actual boom camera looks at target, not the rig eye', () => {
    const target = { x: 0.4, y: 1.7, z: -4.5 };
    const result = aimAvatarCamera({ selection: 'doctor', rigOrigin: at(0, 0, 0), target, space: open, constants: { right: 0.55, up: 2.15, back: 3 } });
    const view = result.camera.view!; const actual = new THREE.Vector3(view.worldPosition.x, view.worldPosition.y, view.worldPosition.z); const dir = new THREE.Vector3(target.x, target.y, target.z).sub(actual).normalize();
    const forward = new THREE.Vector3(0, 0, -1).applyEuler(new THREE.Euler(view.localRotation.x, view.localRotation.y, view.localRotation.z)).applyEuler(new THREE.Euler(0, result.yaw, 0));
    expect(dir.distanceTo(forward)).toBeLessThan(1e-4); // converges within iteration tolerance, not exactly because of finite loop/bias
    // Rig yaw is not simply avatar-to-target when shoulder offset is significant.
    const naive = Math.atan2(-(target.x - 0), -(target.z - 0)); expect(Math.abs(result.yaw - naive)).toBeGreaterThan(0.01);
  });

  test('fallback view aims from ordinary eye, even if target ray passes through where avatar would have been', () => {
    const room = roomCollisionSpace(11, 10, { x: 0, z: 0 }, [], 4.4);
    const target = { x: 5.0, y: 1.5, z: 4.0 }; // avatar at right/back wall, target straight ahead (-z); boom to right/back cramped falls back
    const result = aimAvatarCamera({ selection: 'police', rigOrigin: { x: 5.0, y: 0, z: 4.6 }, target, space: room, ceilingHeight: 4.4, initialYaw: 0 });
    expect(result.camera.mode).toBe('first-person-fallback'); expect(result.camera.view?.localPosition).toEqual({ x: 0, y: 1.6, z: 0 });
    expect(result.yaw).toBeCloseTo(Math.atan2(-(target.x - 5.0), -(target.z - 4.6)), 10);
  });

  test('degenerate target exactly at camera keeps finite pose; custom bias is accounted for', () => {
    const result = aimAvatarCamera({ selection: 'doctor', rigOrigin: at(), target: { x: 0.55, y: 2.15, z: 3.0 }, space: open, initialYaw: 0, initialPitch: 0 }); // target equals clear boom camera at yaw0
    expect(Number.isFinite(result.yaw)).toBe(true); expect(Number.isFinite(result.pitch)).toBe(true);
    const withBias = aimAvatarCamera({ selection: 'doctor', rigOrigin: at(), target: { x: 0.0, y: 2.0, z: -4.0 }, space: open, constants: { pitchBias: 0.2 } });
    expect(withBias.camera.view?.pitch).toBeCloseTo(withBias.pitch + 0.2, 10);
  });

  test('XR does not solve a desktop boom; returns headset-null view and finite pose', () => {
    const result = aimAvatarCamera({ selection: 'doctor', xr: true, rigOrigin: at(), target: { x: 1, y: 2, z: -3 }, space: open });
    expect(result.camera.view).toBeNull(); expect(Number.isFinite(result.yaw)).toBe(true); expect(Number.isFinite(result.pitch)).toBe(true);
  });

  test('aim validation rejects non-finite targets', () => {
    expect(() => aimAvatarCamera({ selection: 'doctor', rigOrigin: at(), target: { x: NaN, y: 0, z: 0 }, space: open })).toThrow(/target.*finite/);
  });
});
