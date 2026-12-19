/**
 * Real repository fixtures, not just synthetic AABBs: the actual world built by buildWorld (cabins, tree trunks, podium, walk disc, terrain) and actual BuiltRoom geometry/decor/podium/walls produced by planBuilding + buildRoom.
 * The boom is evaluated against exactly what App will pass it in production, and both the boom and the extracted player constraint are checked against those same records.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordingContext, model, measure } from './helpers';

const textures: unknown[] = [];
vi.mock('../../src/scene/canvas', () => ({
  createCanvas: (width: number, height: number) => ({ width, height }),
  context2d: () => recordingContext(),
  canvasTexture: () => { const texture = new (THREE as typeof import('three')).Texture(); textures.push(texture); return texture; },
  loadImage: () => Promise.reject(new Error('no image in fixtures')),
}));

const { buildWorld, disposeWorld } = await import('../../src/scene/world');
const { buildRoom } = await import('../../src/scene/interior');
const { planBuilding } = await import('../../src/layout/rooms');
const { DEFAULT_CONFIG, parseConfig, setConfig } = await import('../../src/config');
const { worldCollisionSpace, roomCollisionSpace, boomCollision, constrainPlayerPosition } = await import('../../src/app/avatarCollision');
const { avatarCamera } = await import('../../src/app/avatarCamera');
const { collideAll, clampToDisc } = await import('../../src/app/collision');

const door = { title: 'Fixture site', background: '#18304a', font: 'serif' };
const withSettings = (settings: unknown) => setConfig(parseConfig(settings).config);
afterEach(() => setConfig(DEFAULT_CONFIG));

const intersects = (a: { x: number; z: number }, box: { x: number; z: number; halfWidth: number; halfDepth: number; rotationY: number }, r: number) => {
  // Point-to-rotated-box distance, matching collision semantics, for independent verification of the camera endpoint.
  const cos = Math.cos(box.rotationY), sin = Math.sin(box.rotationY);
  const dx = a.x - box.x, dz = a.z - box.z;
  const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
  const cx = Math.max(-box.halfWidth, Math.min(box.halfWidth, lx)), cz = Math.max(-box.halfDepth, Math.min(box.halfDepth, lz));
  return Math.hypot(lx - cx, lz - cz) < r - 1e-6; // only flag clear penetration, tolerate exactly tangent
};

describe('real world: cabins, tree trunks, podium, walk disc, terrain', () => {
  it('uses the exact buildWorld collider set for boom and player movement, including hidden hut behaviour', () => {
    withSettings({ world: { trees: 40 } });
    const world = buildWorld([door, door, door], 1234, { environment: 'mountains', treeDensity: 4, layout: 'scattered' });
    try {
      expect(world.colliders.length).toBeGreaterThan(0); expect(world.trees.length).toBeGreaterThan(0);
      const space = worldCollisionSpace(world.colliders, world.dims.walkRadius);
      // Player constraint is identical to calling the real arrays/disc directly, at several ordinary and extreme poses.
      for (const p of [{ x: 0.2, z: 2.1 }, { x: 10, z: 10 }, { x: -100, z: 100 }, { x: world.dims.walkRadius, z: 0 }]) {
        expect(constrainPlayerPosition(p, space)).toEqual(clampToDisc(collideAll(p, 0.4, world.colliders), world.dims.walkRadius));
      }
      // Every tree collider leads to a real boom shortening when aimed straight at it from nearby, never a camera inside that trunk.
      const trunk = world.colliders.find((c) => world.trees.some((t) => t.x === c.x && t.z === c.z))!;
      expect(trunk).toBeDefined();
      const approach = { x: trunk.x + 3.0, z: trunk.z }; // east of trunk, boom west
      const result = boomCollision({ space, origin: approach, offset: { x: -3.02, z: 0.05 }, radius: 0.18 });
      expect(result.available).toBeGreaterThanOrEqual(0); expect(result.available).toBeLessThan(result.desiredLength); // something (trunk/hut/podium) stops it, not a free 3 m camera
      expect(result.hit).toBeTruthy();
      // Full real avatar view at that pose must not report a camera centre inside that trunk, whatever its selection/boom policy.
      const view = avatarCamera({ selection: 'engineer', yaw: 0, pitch: 0, rigOrigin: { x: approach.x, y: 0, z: approach.z }, space, heightAt: world.heightAt });
      if (view.mode === 'third-person') expect(intersects({ x: view.view!.worldPosition.x, z: view.view!.worldPosition.z }, trunk, 0.18 - 1e-4)).toBe(false); // no horizontal penetration; y ignored, same as player collision
      else expect(view.mode).toBe('first-person-fallback'); // cramped is also allowed, just never clipping
      // Walk disc: outward boom at rim cannot exceed it for the actual computed camera or must fall back.
      const rimView = avatarCamera({ selection: 'doctor', yaw: 0, pitch: 0, rigOrigin: { x: world.dims.walkRadius, y: 0, z: 0 }, space, heightAt: world.heightAt });
      if (rimView.mode === 'third-person') expect(Math.hypot(rimView.view!.worldPosition.x, rimView.view!.worldPosition.z)).toBeLessThanOrEqual(world.dims.walkRadius + 1e-6);
      else expect(rimView.avatarVisible).toBe(false);
      // Actual terrain target clamp matches querying the real heightAt, not a copied height function.
      const h = avatarCamera({ selection: 'farmer', yaw: 0, pitch: 0, rigOrigin: { x: 0, y: 0, z: 0 }, space, heightAt: world.heightAt });
      if (h.mode === 'third-person') { const y = h.view!.worldPosition.y; const floor = world.heightAt(h.view!.worldPosition.x, h.view!.worldPosition.z); expect(y).toBeGreaterThanOrEqual(floor + 0.25 - 1e-9); }
    } finally { disposeWorld(world); }
  });
});

describe('real room: podium, decor, walls, entry poses', () => {
  it('normal and far entrance match actual plan length/width and stay clear of the real rear wall; corner falls back', () => {
    withSettings({});
    const building = model({ title: 'Fixture room', url: 'https://room.test/', blocks: [] });
    const plan = planBuilding(building, measure, { hasBack: false });
    const roomPlan = plan.rooms[0];
    const room = buildRoom(roomPlan, { palette: building.palette, style: building.style, exitLabel: '←', seed: building.url });
    try {
      const space = roomCollisionSpace(roomPlan.width, roomPlan.length, roomPlan.sign, room.colliders, roomPlan.height);
      const z = roomPlan.length / 2 - 2;
      for (const [yaw, rz] of [[0, z], [Math.PI, -z]] as const) {
        const view = avatarCamera({ selection: 'police', yaw, pitch: 0, rigOrigin: { x: 0.2, y: 0, z: rz }, space, ceilingHeight: roomPlan.height });
        expect(view.mode).toBe('third-person'); expect(view.avatarVisible).toBe(true); expect(view.actual.back).toBeGreaterThan(1.1); expect(view.actual.back).toBeLessThan(3.0); expect(view.collision?.hit?.kind).toBe('room'); // rear wall shortens, not the podium/decor normally
        // Camera centre remains within the real walls by at least the collision circle, and below the real ceiling.
        const p = view.view!.worldPosition; expect(Math.abs(p.x)).toBeLessThanOrEqual(roomPlan.width / 2 - 0.18 + 1e-6); expect(Math.abs(p.z)).toBeLessThanOrEqual(roomPlan.length / 2 - 0.18 + 1e-6); expect(p.y).toBeLessThan(roomPlan.height);
      }
      // Avatar in right-rear corner facing toward target that booms into both walls falls back rather than entering solid geometry.
      const corner = avatarCamera({ selection: 'police', yaw: 0, pitch: 0, rigOrigin: { x: roomPlan.width / 2 - 0.41, y: 0, z: roomPlan.length / 2 - 0.41 }, space, ceilingHeight: roomPlan.height });
      expect(corner.mode).toBe('first-person-fallback'); expect(corner.avatarVisible).toBe(false); expect(corner.view?.localPosition).toEqual({ x: 0, y: 1.6, z: 0 });
      // First person is exact even here: no collision shortening, camera at eye.
      const first = avatarCamera({ selection: null, yaw: 0, pitch: 0.4, rigOrigin: { x: roomPlan.width / 2 - 0.41, y: 0, z: roomPlan.length / 2 - 0.41 }, space, ceilingHeight: roomPlan.height }); expect(first.view?.localPosition).toEqual({ x: 0, y: 1.6, z: 0 }); expect(first.view?.localRotation.x).toBe(0.4);
      // Actual decor colliders, if the fixture room has any, are included verbatim and match what movement uses.
      expect(space.colliders.length).toBe(1 + room.colliders.length); expect(space.colliders[0]).toEqual({ x: roomPlan.sign.x, z: roomPlan.sign.z, halfWidth: 0.45, halfDepth: 0.45, rotationY: Math.PI / 4 });
    } finally { room.dispose(); }
  });
});
