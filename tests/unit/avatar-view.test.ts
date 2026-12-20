import { describe, expect, test } from 'vitest';
import * as THREE from 'three';
import {
  BOOM_MARGIN,
  DEFAULT_PITCH_BIAS,
  EYE_HEIGHT,
  MIN_BOOM,
  PITCH_LIMIT,
  THIRD_PERSON_OFFSET,
  avatarView,
  boomFor,
  rigForward,
  rigLocalToWorld,
  rigRight,
} from '../../src/scene/avatars/avatarView';
import { AVATAR_IDS, type AvatarId } from '../../src/scene/avatars/catalog';

function expectVec(actual: { x: number; y: number; z: number }, expected: { x: number; y: number; z: number }) {
  expect(actual.x).toBeCloseTo(expected.x, 12);
  expect(actual.y).toBeCloseTo(expected.y, 12);
  expect(actual.z).toBeCloseTo(expected.z, 12);
}

describe('constants match the live renderer contract', () => {
  test('eye height, pitch clamp and third-person offsets are the requested values', () => {
    expect(EYE_HEIGHT).toBe(1.6);
    expect(PITCH_LIMIT).toBe(1.4);
    expect(THIRD_PERSON_OFFSET).toEqual({ right: 0, up: 1.9, back: 1.2 });
    expect(DEFAULT_PITCH_BIAS).toBe(-0.02);
    expect(MIN_BOOM).toBe(1.2);
    expect(BOOM_MARGIN).toBe(0.2);
  });
});

describe('first-person is exactly the current camera child', () => {
  test('null and omitted avatar give (0, 1.6, 0) and rotation.x = pitch, for arbitrary yaw', () => {
    for (const [avatar, yaw, pitch] of [[null, 0, 0], [null, Math.PI, 0.7], [null, -Math.PI / 2, -0.8], [undefined, Math.PI + 0.3, 1.1]] as const) {
      const view = avatarView({ avatar, yaw, pitch });
      expect(view.mode).toBe('first-person');
      expect(view.avatar).toBeNull();
      expectVec(view.localPosition, { x: 0, y: 1.6, z: 0 });
      expect(view.localRotation).toEqual({ x: pitch, y: 0, z: 0, order: 'XYZ' });
      expect(view.offset).toEqual({ right: 0, up: 1.6, back: 0 });
      expect(view.boom).toBeNull();
      expectVec(view.horizontalBoom.worldOffset, { x: 0, y: 0, z: 0 });
      expectVec(view.horizontalBoom.worldDirection, { x: 0, y: 0, z: 0 });
      expect(view.horizontalBoom.distance).toBe(0);
      expect(view.avatarYaw).toBe(yaw);
      expect(view.yaw).toBe(yaw);
    }
  });

  test('first-person pitch is clamped only to the real renderer limit, never biased', () => {
    expect(avatarView({ avatar: null, pitch: 1.4 }).pitch).toBe(1.4);
    expect(avatarView({ avatar: null, pitch: -1.4 }).pitch).toBe(-1.4);
    expect(avatarView({ avatar: null, pitch: 1.4001 }).pitch).toBe(1.4);
    expect(avatarView({ avatar: null, pitch: -1.4001 }).pitch).toBe(-1.4);
    expect(avatarView({ avatar: null, pitch: 0.5, pitchBias: 0.4, offsets: { right: 9, up: 9, back: 9 } }).localPosition).toEqual({ x: 0, y: 1.6, z: 0 });
    expect(avatarView({ avatar: null, pitch: 0.5, pitchBias: 0.4 }).pitch).toBe(0.5);
  });

  test('first-person boom input is irrelevant and never limits the exact pose', () => {
    const view = avatarView({ avatar: null, pitch: 0.25, boom: { available: 0, margin: 10, minBack: 100 } });
    expectVec(view.localPosition, { x: 0, y: 1.6, z: 0 });
    expect(view.pitch).toBe(0.25);
    expect(view.boom).toBeNull();
  });
});

describe('third-person offsets stay in rig-local space and yaw with the rig', () => {
  test('uses the default side, height and behind offsets across yaw including π wraparound', () => {
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2, Math.PI + 0.3, -Math.PI + 0.2, 7 * Math.PI]) {
      const view = avatarView({ avatar: 'doctor', yaw, pitch: 0 });
      expect(view.mode).toBe('third-person');
      expectVec(view.localPosition, { x: 0, y: 1.9, z: 1.2 });
      expect(view.offset).toEqual({ right: 0, up: 1.9, back: 1.2 });
      // The avatar is a rig child at origin; its yaw is the rig yaw, never the camera pitch/offset.
      expect(view.avatarYaw).toBe(yaw);
      // Forward is local -Z through the same Y rotation Three uses for rig.rotation.y.
      expectVec(view.avatarFacing, { x: -Math.sin(yaw), y: 0, z: -Math.cos(yaw) });
      expectVec(view.cameraRight, { x: Math.cos(yaw), y: 0, z: -Math.sin(yaw) });
      expectVec(view.worldPosition, {
        x: Math.sin(yaw) * 1.2,
        y: 1.9,
        z: Math.cos(yaw) * 1.2,
      });
    }
  });

  test('yaw π faces world +Z for the avatar and places the camera at world -Z behind it', () => {
    const view = avatarView({ avatar: 'police', yaw: Math.PI, pitch: 0 });
    expectVec(view.avatarFacing, { x: 0, y: 0, z: 1 });
    // Rig-local back (+1.2 Z) maps to world Z = -1.2.
    expectVec(view.worldPosition, { x: 0, y: 1.9, z: -1.2 });
    expectVec(view.cameraRight, { x: -1, y: 0, z: 0 });
  });

  test('yaw 0 faces world -Z and places the camera on world +Z behind the avatar', () => {
    const view = avatarView({ avatar: 'farmer', yaw: 0, pitch: 0 });
    expectVec(view.avatarFacing, { x: 0, y: 0, z: -1 });
    expectVec(view.worldPosition, { x: 0, y: 1.9, z: 1.2 });
  });

  test('world matrix equals an actual Three Euler rig with a camera child, not an assumed basis', () => {
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2, Math.PI + 0.3, -Math.PI + 0.2]) {
      for (const pitchIn of [-1.2, -0.3, 0.5, 1.3]) {
        const view = avatarView({ avatar: 'chef', yaw, pitch: pitchIn, rigOrigin: { x: 4.5, y: -1.25, z: 8.75 } });
        const rig = new THREE.Group();
        rig.position.set(4.5, -1.25, 8.75);
        rig.rotation.y = yaw;
        const child = new THREE.Camera();
        child.position.set(view.localPosition.x, view.localPosition.y, view.localPosition.z);
        child.rotation.x = view.localRotation.x;
        rig.add(child);
        rig.updateMatrixWorld(true);
        const threeWorld = new THREE.Vector3();
        child.getWorldPosition(threeWorld);
        expectVec(view.worldPosition, { x: threeWorld.x, y: threeWorld.y, z: threeWorld.z });
        const threeQuat = new THREE.Quaternion();
        child.getWorldQuaternion(threeQuat);
        const ours = new THREE.Quaternion().setFromEuler(new THREE.Euler(view.worldRotation.x, view.worldRotation.y, view.worldRotation.z, view.worldRotation.order));
        expect(ours.angleTo(threeQuat)).toBeCloseTo(0, 6);
        // Same for the avatar/root: yaw-only quaternion, regardless of camera pitch.
        const avatarQuat = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0, 'XYZ'));
        expect(avatarQuat.angleTo(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw))).toBeCloseTo(0, 6);
      }
    }
  });

  test('rigLocalToWorld and rig axes obey the actual Three Y-rotation matrix', () => {
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2, 1.7]) {
      const m = new THREE.Matrix4().makeRotationY(yaw);
      for (const local of [{ x: 0.55, y: 2.15, z: 3 }, { x: -1.2, y: 0.4, z: -2.3 }]) {
        const expected = new THREE.Vector3(local.x, local.y, local.z).applyMatrix4(m);
        expectVec(rigLocalToWorld(yaw, local), { x: expected.x, y: expected.y, z: expected.z });
      }
      const f = new THREE.Vector3(0, 0, -1).applyMatrix4(m);
      const r = new THREE.Vector3(1, 0, 0).applyMatrix4(m);
      expectVec(rigForward(yaw), { x: f.x, y: f.y, z: f.z });
      expectVec(rigRight(yaw), { x: r.x, y: r.y, z: r.z });
    }
  });

  test('camera right stays rig-right under pitch and third-person is not mirrored', () => {
    for (const yaw of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      const offsets = { right: 0.55, up: 2.15, back: 3 };
      const pitchedUp = avatarView({ avatar: 'engineer', yaw, pitch: 1.3, offsets });
      const pitchedDown = avatarView({ avatar: 'engineer', yaw, pitch: -1.3, offsets });
      expectVec(pitchedUp.localPosition, { x: 0.55, y: 2.15, z: 3.0 });
      expectVec(pitchedDown.localPosition, { x: 0.55, y: 2.15, z: 3.0 });
      expect(pitchedUp.localPosition.x).toBeGreaterThan(0); // never flips to the character's left
      expect(pitchedDown.avatarYaw).toBe(yaw);
      expectVec(pitchedUp.cameraRight, rigRight(yaw));
    }
  });
});

describe('third-person pitch is independent and only biased, then clamped', () => {
  test('default bias is exactly -0.02 and clamps at both App limits', () => {
    expect(avatarView({ avatar: 'doctor', pitch: 0 }).pitch).toBe(-0.02); // independent yaw irrelevant
    expect(avatarView({ avatar: 'doctor', pitch: 1.4 }).pitch).toBeCloseTo(1.38, 15);
    expect(avatarView({ avatar: 'doctor', pitch: -1.4 }).pitch).toBe(-1.4); // -1.42 clamps to the renderer floor
    expect(avatarView({ avatar: 'doctor', pitch: 1.5 }).pitch).toBe(1.4); // still within clamp for huge input
    expect(avatarView({ avatar: 'doctor', pitch: -1.5 }).pitch).toBe(-1.4);
  });

  test('bias can be overridden and also clamps, including positive bias at the upper limit', () => {
    expect(avatarView({ avatar: 'doctor', pitch: 1.35, pitchBias: 0.10 }).pitch).toBe(1.4);
    expect(avatarView({ avatar: 'doctor', pitch: -1.35, pitchBias: -0.10 }).pitch).toBe(-1.4);
    expect(avatarView({ avatar: 'doctor', pitch: 0.30, pitchBias: -0.50 }).pitch).toBeCloseTo(-0.20, 15);
    expect(avatarView({ avatar: 'doctor', pitch: 0.30, pitchBias: 0.50 }).pitch).toBeCloseTo(0.80, 15);
  });

  test('yaw never enters pitch and vice versa; avatar pose is unchanged by either', () => {
    const a = avatarView({ avatar: 'chef', yaw: 0, pitch: 0.65 });
    const b = avatarView({ avatar: 'chef', yaw: Math.PI, pitch: 0.65 });
    expect(a.pitch).toBe(b.pitch);
    expect(a.localRotation.x).toBe(b.localRotation.x);
    expect(a.avatarYaw).not.toBe(b.avatarYaw);
    // World avatar facing rotates; vertical component stays exactly zero regardless of camera pitch.
    expect(a.avatarFacing.y).toBe(0); expect(b.avatarFacing.y).toBe(0);
    expect(a.worldRotation.x).toBe(a.localRotation.x);
    expect(a.worldRotation.y).toBe(0);
    expect(b.worldRotation.y).toBe(Math.PI);
  });
});

describe('boomFor: full, limited, tie, zero, negative and margin behaviour', () => {
  test('unobstructed (undefined, null, Infinity) keeps the exact desired boom', () => {
    for (const available of [undefined, null, Infinity] as const) {
      const result = boomFor({ desiredBack: 3, available, margin: 0.2, minBack: 1.2 });
      expect(result).toMatchObject({ desiredBack: 3, available: null, back: 3, margin: 0.2, minBack: 1.2, limited: false, quality: 1, shortfall: 0, meetsMinimum: true, belowMinimum: false });
    }
  });

  test('finite allowance greater than desired is full, not pulled in by the margin', () => {
    const result = boomFor({ desiredBack: 3, available: 3.0001, margin: 0.5 });
    expect(result.back).toBe(3); expect(result.limited).toBe(false); expect(result.quality).toBe(1);
    const huge = boomFor({ desiredBack: 3, available: 999, margin: 100 });
    expect(huge.back).toBe(3); expect(huge.limited).toBe(false);
  });

  test('exact tie keeps the full boom even with a positive margin', () => {
    const result = boomFor({ desiredBack: 3, available: 3, margin: 0.25 });
    expect(result.back).toBe(3); expect(result.limited).toBe(false); expect(result.shortfall).toBe(0);
  });

  test('just below desired is limited and subtracts exactly the margin', () => {
    const result = boomFor({ desiredBack: 3, available: 2.999, margin: 0.2 });
    expect(result.back).toBeCloseTo(2.799, 15); expect(result.limited).toBe(true); expect(result.quality).toBeCloseTo(2.799 / 3, 15); expect(result.shortfall).toBeCloseTo(0.201, 15);
  });

  test('limited boom uses actual allowed distance, never an arbitrary floor at minBack', () => {
    // 1.0 available -> 0.8 actual, which is below the 1.2 policy threshold but must stay 0.8, not be padded to 1.2.
    const result = boomFor({ desiredBack: 3, available: 1.0, margin: 0.2, minBack: 1.2 });
    expect(result.back).toBeCloseTo(0.8, 15); expect(result.meetsMinimum).toBe(false); expect(result.belowMinimum).toBe(true);
    // Exactly at the threshold after margin meets it.
    const exact = boomFor({ desiredBack: 3, available: 1.4, margin: 0.2, minBack: 1.2 });
    expect(exact.back).toBeCloseTo(1.2, 15); expect(exact.meetsMinimum).toBe(true); expect(exact.belowMinimum).toBe(false);
    // Just either side of the threshold.
    expect(boomFor({ desiredBack: 3, available: 1.3999, margin: 0.2, minBack: 1.2 }).meetsMinimum).toBe(false);
    expect(boomFor({ desiredBack: 3, available: 1.4001, margin: 0.2, minBack: 1.2 }).meetsMinimum).toBe(true);
  });

  test('zero allowance and negative allowance block the boom at zero, without NaN or negative camera distance', () => {
    for (const available of [0, -0.001, -1, -100]) {
      const result = boomFor({ desiredBack: 3, available, margin: 0.2, minBack: 1.2 });
      expect(result.back).toBe(0); expect(result.limited).toBe(true); expect(result.quality).toBe(0); expect(result.shortfall).toBe(3); expect(result.meetsMinimum).toBe(false); expect(result.available).toBe(available);
    }
  });

  test('zero margin limits to the allowance itself; desired zero is accepted and stays zero', () => {
    expect(boomFor({ desiredBack: 3, available: 2.1, margin: 0 }).back).toBe(2.1);
    const zeroDesired = boomFor({ desiredBack: 0, available: 1, margin: 0.2, minBack: 1.2 });
    expect(zeroDesired.back).toBe(0); expect(zeroDesired.quality).toBe(1); expect(zeroDesired.limited).toBe(false); expect(zeroDesired.meetsMinimum).toBe(false); // 0 < 1.2
  });

  test('defaults are desired 1.2, margin 0.2, minBack 1.2', () => {
    expect(boomFor().back).toBe(1.2);
    expect(boomFor({ available: 1.1 }).back).toBeCloseTo(0.9, 15);
    expect(boomFor({ available: 1.1 }).meetsMinimum).toBe(false); // 0.9 < 1.2
    expect(boomFor({ available: 1.4 }).meetsMinimum).toBe(true); // exactly 1.2
  });

  test('arguments can tune desired distance, margin and policy threshold independently', () => {
    const result = boomFor({ desiredBack: 1.8, available: 1.5, margin: 0.05, minBack: 1.45 });
    expect(result.back).toBeCloseTo(1.45, 15); expect(result.meetsMinimum).toBe(true); expect(result.quality).toBeCloseTo(1.45 / 1.8, 15);
    const below = boomFor({ desiredBack: 1.8, available: 1.5, margin: 0.06, minBack: 1.45 });
    expect(below.back).toBeCloseTo(1.44, 15); expect(below.meetsMinimum).toBe(false);
  });

  test('invalid desired/margin/threshold and non-finite allowances are rejected descriptively', () => {
    for (const desiredBack of [-0.001, NaN, Infinity, -Infinity]) expect(() => boomFor({ desiredBack })).toThrow(/desiredBack/);
    for (const margin of [-0.001, NaN, Infinity]) expect(() => boomFor({ margin })).toThrow(/margin/);
    for (const minBack of [-0.001, NaN, Infinity]) expect(() => boomFor({ minBack })).toThrow(/minBack/);
    for (const available of [NaN, -Infinity]) expect(() => boomFor({ available: available as number })).toThrow(/available/);
    expect(() => boomFor(null as unknown as Parameters<typeof boomFor>[0])).toThrow(/boomFor needs an object/);
  });
});

describe('third-person view applies boom to local/world camera only, never the avatar', () => {
  test('limited boom sets z to actual allowed distance and exposes metrics; right/up stay fixed', () => {
    const view = avatarView({ avatar: 'doctor', yaw: 0, pitch: 0, offsets: { right: 0.55, up: 2.15, back: 3 }, boom: { available: 2.2, margin: 0.2, minBack: 1.2 } });
    expectVec(view.localPosition, { x: 0.55, y: 2.15, z: 2.0 });
    expect(view.boom).toMatchObject({ desiredBack: 3.0, available: 2.2, back: 2.0, limited: true, quality: 2.0 / 3.0, shortfall: 1.0, meetsMinimum: true });
    expect(view.offset.back).toBe(2.0);
    // Avatar faces rig-forward, yaw unchanged by pitch; boom changed only camera z.
    expect(view.avatarYaw).toBe(0); expectVec(view.avatarFacing, { x: 0, y: 0, z: -1 }); expect(view.pitch).toBeCloseTo(-0.02, 15);
  });

  test('tight boom below policy threshold is returned as the actual short distance, with belowMinimum true', () => {
    const view = avatarView({ avatar: 'engineer', yaw: Math.PI / 2, pitch: 0.1, boom: { available: 0.9, margin: 0.2, minBack: 1.2 } });
    expect(view.localPosition.z).toBeCloseTo(0.7, 15);
    expect(view.boom?.meetsMinimum).toBe(false); expect(view.boom?.belowMinimum).toBe(true);
    // Camera world position uses the limited z, still rotated by yaw exactly.
    expectVec(view.worldPosition, rigLocalToWorld(Math.PI / 2, view.localPosition));
    // Avatar still faces +/−X rig-forward, not the camera.
    expectVec(view.avatarFacing, rigForward(Math.PI / 2));
  });

  test('zero and negative boom leave the camera at shoulder/eye height over the avatar plane', () => {
    for (const available of [0, -2]) {
      const view = avatarView({ avatar: 'police', yaw: Math.PI, pitch: -0.4, offsets: { right: 0.55, up: 2.15, back: 3 }, boom: { available, margin: 0.2 } });
      expectVec(view.localPosition, { x: 0.55, y: 2.15, z: 0 });
      expect(view.boom?.back).toBe(0); expect(view.boom?.quality).toBe(0);
      expectVec(view.worldPosition, rigLocalToWorld(Math.PI, view.localPosition));
    }
  });

  test('tie allowance keeps the full boom and custom desired back/minBack/margin are honoured', () => {
    const view = avatarView({ avatar: 'farmer', offsets: { back: 2.4 }, boom: { available: 2.4, margin: 0.5, minBack: 1.0 } });
    expect(view.localPosition.z).toBe(2.4); expect(view.boom?.limited).toBe(false);
    const limited = avatarView({ avatar: 'farmer', offsets: { back: 2.4, right: -0.3, up: 1.9 }, boom: { available: 2.0, margin: 0.1, minBack: 1.75 } });
    expectVec(limited.localPosition, { x: -0.3, y: 1.9, z: 1.9 }); expect(limited.boom?.meetsMinimum).toBe(true);
  });

  test('horizontal boom metrics distinguish z back from full horizontal vector length', () => {
    const view = avatarView({ avatar: 'chef', yaw: Math.PI / 2, offsets: { right: 0.55, up: 2.15, back: 3 }, boom: { available: 2.5, margin: 0.2 } });
    expect(view.horizontalBoom.back).toBeCloseTo(2.3, 15); expect(view.horizontalBoom.right).toBe(0.55);
    const distance = Math.hypot(0.55, 2.3);
    expect(view.horizontalBoom.distance).toBeCloseTo(distance, 15);
    const worldOffset = rigLocalToWorld(Math.PI / 2, { x: 0.55, y: 0, z: 2.3 });
    expectVec(view.horizontalBoom.worldOffset, worldOffset);
    expectVec(view.horizontalBoom.worldDirection, { x: worldOffset.x / distance, y: 0, z: worldOffset.z / distance });
    expect(Math.hypot(view.horizontalBoom.worldDirection.x, view.horizontalBoom.worldDirection.z)).toBeCloseTo(1, 15);
  });

  test('horizontal boom degenerates to a zero direction when both right and back are zero', () => {
    const view = avatarView({ avatar: 'chef', offsets: { right: 0, back: 0 } });
    expect(view.horizontalBoom.distance).toBe(0); expectVec(view.horizontalBoom.worldDirection, { x: 0, y: 0, z: 0 }); expectVec(view.horizontalBoom.worldOffset, { x: 0, y: 0, z: 0 });
  });

  test('boom does not yaw, pitch, scale, offset or otherwise move the avatar', () => {
    const plain = avatarView({ avatar: 'chef', yaw: 2.2, pitch: 0.55 });
    const limited = avatarView({ avatar: 'chef', yaw: 2.2, pitch: 0.55, boom: { available: 0.8, margin: 0.1 } });
    expect(limited.avatarYaw).toBe(plain.avatarYaw); expectVec(limited.avatarFacing, plain.avatarFacing); expect(limited.pitch).toBe(plain.pitch); expectVec(limited.worldRotation, { ...plain.worldRotation }); // wait rotation vector y same; Object includes order but toEqual-ish helper only xyz; use direct below
  });
});

describe('offsets, rig origin and validation', () => {
  test('custom shoulder/up/back are honoured exactly and yaw still applies', () => {
    const view = avatarView({ avatar: 'doctor', yaw: 0.7, offsets: { right: -0.25, up: 1.95, back: 2.6 }, rigOrigin: { x: 10, y: 5, z: -4 } });
    expectVec(view.localPosition, { x: -0.25, y: 1.95, z: 2.6 }); expect(view.offset.right).toBe(-0.25);
    expectVec(view.worldPosition, rigLocalToWorld(0.7, view.localPosition, { x: 10, y: 5, z: -4 }));
    expectVec(view.avatarFacing, rigForward(0.7));
  });

  test('rig origin y is added, leaving avatar floor at that height but camera offset vertical above it', () => {
    const view = avatarView({ avatar: 'doctor', yaw: 0, rigOrigin: { x: 1, y: -3, z: 2 } });
    expectVec(view.worldPosition, { x: 1, y: -3 + 1.9, z: 2 + 1.2 });
  });

  test('invalid avatar values throw with valid ids, while null/omitted are first person', () => {
    for (const bad of ['', 'Doctor', ' doctor', 'nurse', 4, true, {}, []]) {
      expect(() => avatarView({ avatar: bad as AvatarId })).toThrow(/Cannot view avatar/);
    }
    for (const bad of [Symbol('doctor'), 10n, () => 'doctor']) expect(() => avatarView({ avatar: bad as unknown as AvatarId })).toThrow(/Cannot view avatar.*(Symbol|10|=>)/);
  });

  test('non-finite yaw, pitch, bias, offsets and rig origin are rejected', () => {
    for (const yaw of [NaN, Infinity, -Infinity]) expect(() => avatarView({ avatar: 'doctor', yaw })).toThrow(/yaw/);
    for (const pitch of [NaN, Infinity, -Infinity]) expect(() => avatarView({ avatar: 'doctor', pitch })).toThrow(/pitch/);
    for (const pitchBias of [NaN, Infinity, -Infinity]) expect(() => avatarView({ avatar: 'doctor', pitchBias })).toThrow(/pitchBias/);
    for (const offsets of [{ right: NaN }, { right: Infinity }, { up: NaN }, { up: Infinity }, { up: -0.1 }, { back: NaN }, { back: Infinity }, { back: -0.1 }]) {
      expect(() => avatarView({ avatar: 'doctor', offsets })).toThrow(/offsets/);
    }
    for (const rigOrigin of [{ x: NaN, y: 0, z: 0 }, { x: 0, y: Infinity, z: 0 }, { x: 0, y: 0, z: -Infinity }]) {
      expect(() => avatarView({ avatar: 'doctor', rigOrigin })).toThrow(/rig origin/);
    }
    expect(() => avatarView({ avatar: 'doctor', rigOrigin: null as unknown as { x: number; y: number; z: number } })).toThrow(/rig origin/);
    expect(() => avatarView(null as unknown as Parameters<typeof avatarView>[0])).toThrow(/avatarView needs an object/);
    expect(() => rigForward(NaN)).toThrow(/yaw/); expect(() => rigRight(Infinity)).toThrow(/yaw/);
    expect(() => rigLocalToWorld(NaN, { x: 0, y: 0, z: 0 })).toThrow(/yaw/);
    expect(() => rigLocalToWorld(0, { x: NaN, y: 0, z: 0 })).toThrow(/local point x/);
    expect(() => rigLocalToWorld(0, { x: 0, y: 0, z: 0 }, { x: 0, y: NaN, z: 0 })).toThrow(/rig origin y/);
  });

  test('deterministic: identical input yields deeply identical output, including boom metrics', () => {
    const input = { avatar: 'engineer' as const, yaw: Math.PI + 0.25, pitch: 0.7, rigOrigin: { x: 3, y: -1, z: 5 }, offsets: { right: 0.6, up: 2.2, back: 2.7 }, pitchBias: -0.05, boom: { available: 2.1, margin: 0.15, minBack: 1.1 } };
    expect(avatarView(input)).toEqual(avatarView(input));
  });

  test('every catalog id produces third person; none is treated as first person', () => {
    for (const id of AVATAR_IDS) expect(avatarView({ avatar: id }).mode).toBe('third-person');
    expect(avatarView({ avatar: null }).mode).toBe('first-person');
  });
});
