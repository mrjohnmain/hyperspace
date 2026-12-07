import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/scene/canvas', async () => {
  const { recordingContext } = await import('./helpers');
  const THREE = await import('three');
  return {
    createCanvas: () => ({ width: 8, height: 8 }),
    context2d: () => {
      const ctx = recordingContext() as unknown as Record<string, unknown>;
      ctx.createRadialGradient = () => ({ addColorStop: () => undefined });
      ctx.createLinearGradient = () => ({ addColorStop: () => undefined });
      return ctx;
    },
    canvasTexture: () => new THREE.Texture(),
  };
});

const { MOON_DIRECTION, ShootingStar, createMoon, nextStarWait, randomStarPath, starBrightness } = await import('../../src/scene/sky');
const { fillsFrame } = await import('../../src/scene/painter');
import { mulberry32 } from '../../src/util/random';

describe('the moon', () => {
  const moon = createMoon(1000);
  it('stands up in the sky, in its direction', () => {
    expect(moon.position.y).toBeGreaterThan(300);
    expect(moon.position.clone().normalize().dot(MOON_DIRECTION)).toBeCloseTo(1);
  });
  it('is ahead of you as you start', () => {
    expect(moon.position.z).toBeLessThan(0);
  });
  it('is inside the sky dome', () => {
    expect(moon.position.length()).toBeLessThan(1000);
  });
});

describe('shooting stars', () => {
  it('wait a while between them, but not too long', () => {
    const rng = mulberry32(1);
    for (let i = 0; i < 100; i++) {
      const wait = nextStarWait(rng);
      expect(wait).toBeGreaterThanOrEqual(8);
      expect(wait).toBeLessThanOrEqual(25);
    }
  });
  it('cross the upper sky, staying above the horizon', () => {
    const rng = mulberry32(2);
    for (let i = 0; i < 100; i++) {
      const { from, to } = randomStarPath(rng);
      expect(from.y).toBeGreaterThan(0.2);
      expect(to.y).toBeGreaterThan(0.1);
      expect(from.distanceTo(to)).toBeGreaterThan(0.1);
    }
  });
  it('flare and fade', () => {
    expect(starBrightness(0)).toBe(0);
    expect(starBrightness(1)).toBe(0);
    expect(starBrightness(0.4)).toBe(1);
    expect(starBrightness(0.05)).toBeLessThan(1);
    expect(starBrightness(0.95)).toBeLessThan(0.5);
  });

  const star = () => new ShootingStar(1000, mulberry32(3));

  it('come by themselves in time', () => {
    const s = star();
    s.update(0);
    expect(s.active).toBe(false);
    expect(s.mesh.visible).toBe(false);
    s.update(30);
    expect(s.active).toBe(true);
    expect(s.mesh.visible).toBe(true);
  });
  it('can be held back', () => {
    const s = star();
    s.update(0, false);
    s.update(100, false);
    expect(s.active).toBe(false);
  });
  it('finish, vanish, and another follows later', () => {
    const s = star();
    s.update(0);
    s.update(30);
    s.update(31);
    expect(s.active).toBe(false);
    expect(s.mesh.visible).toBe(false);
    s.update(32);
    expect(s.active).toBe(false);
    s.update(60);
    expect(s.count).toBe(2);
  });
  it('move across the sky as they go', () => {
    const s = star();
    s.fire(0);
    s.update(0.2);
    const early = s.mesh.position.clone();
    s.update(0.6);
    expect(s.mesh.position.distanceTo(early)).toBeGreaterThan(50);
    expect(s.mesh.position.y).toBeGreaterThan(0);
  });
  it('only one at a time', () => {
    const s = star();
    s.fire(0);
    s.fire(0.1);
    expect(s.count).toBe(1);
  });
  it('face the middle of the world, to be seen from it', () => {
    const s = star();
    s.fire(0);
    s.update(0.4);
    s.mesh.updateMatrixWorld();
    const normal = s.mesh.getWorldDirection(s.mesh.position.clone());
    const toCentre = s.mesh.position.clone().normalize().negate();
    expect(Math.abs(normal.dot(toCentre))).toBeCloseTo(1, 3);
  });
});

describe('images in their frames', () => {
  it('fill a frame of the same shape', () => {
    expect(fillsFrame(800, 400, 400, 200)).toBe(true);
  });
  it('fill a frame that is somewhat different', () => {
    expect(fillsFrame(800, 600, 800, 450)).toBe(true);
    expect(fillsFrame(600, 800, 800, 800)).toBe(true);
  });
  it('are fitted inside one that is far off, rather than losing most of them', () => {
    expect(fillsFrame(1000, 200, 400, 400)).toBe(false);
    expect(fillsFrame(200, 1000, 400, 400)).toBe(false);
  });
  it('copes with unknown sizes', () => {
    expect(fillsFrame(0, 0, 100, 100)).toBe(false);
    expect(fillsFrame(100, 100, 0, 0)).toBe(false);
  });
});
