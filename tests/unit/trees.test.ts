import { describe, expect, it } from 'vitest';
import { pushOutOfBox } from '../../src/app/collision';
import { placeTrees, type TreeKind } from '../../src/layout/trees';
import { HUT_DEPTH, HUT_WIDTH, layoutVillage, SEARCH_CABIN, worldDimensions } from '../../src/layout/village';

const KINDS: TreeKind[] = [
  { style: 'fir', weight: 3, spread: 2, sizes: [0.7, 1.3] },
  { style: 'oak', weight: 1, spread: 3, sizes: [0.8, 1.2] },
];
const village = layoutVillage(12);
const dims = worldDimensions(village.radius);

describe('placeTrees', () => {
  it('plants as many as asked for, where there is room', () => {
    expect(placeTrees(40, 7, village, dims, KINDS)).toHaveLength(40);
    expect(placeTrees(0, 7, village, dims, KINDS)).toEqual([]);
    expect(placeTrees(10, 7, village, dims, [])).toEqual([]);
  });

  it('is the same for the same seed, and different for another', () => {
    expect(placeTrees(30, 7, village, dims, KINDS)).toEqual(placeTrees(30, 7, village, dims, KINDS));
    expect(placeTrees(30, 8, village, dims, KINDS)).not.toEqual(placeTrees(30, 7, village, dims, KINDS));
  });

  it('keeps clear of every cabin, the search cabin\'s plot included', () => {
    const spots = placeTrees(80, 3, village, dims, KINDS);
    for (const hut of [...village.huts, SEARCH_CABIN]) {
      const box = { x: hut.x, z: hut.z, halfWidth: HUT_WIDTH / 2, halfDepth: HUT_DEPTH / 2, rotationY: hut.rotationY };
      for (const spot of spots) {
        const spread = KINDS.find((k) => k.style === spot.style)!.spread * spot.scale;
        expect(pushOutOfBox(spot, spread, box)).toBe(spot);
      }
    }
  });

  it('keeps off the paths', () => {
    const spots = placeTrees(80, 3, village, dims, KINDS);
    const points = village.paths.flatMap((edge) => edge.points);
    for (const spot of spots) for (const point of points) expect(Math.hypot(spot.x - point.x, spot.z - point.z)).toBeGreaterThan(1.25);
  });

  it('leaves the clearing open', () => {
    for (const spot of placeTrees(80, 3, village, dims, KINDS)) expect(Math.hypot(spot.x, spot.z)).toBeGreaterThan(14);
  });

  it('grows beside the cabins, paths and clearing, where people go, not out in the valley', () => {
    const points = village.paths.flatMap((edge) => edge.points);
    for (const spot of placeTrees(80, 3, village, dims, KINDS)) {
      const nearest = (list: { x: number; z: number }[]) => Math.min(...list.map((p) => Math.hypot(p.x - spot.x, p.z - spot.z)));
      const byCabin = nearest([...village.huts, SEARCH_CABIN]) < 16;
      const byPath = nearest(points) < 9;
      const byClearing = Math.hypot(spot.x, spot.z) < 25;
      expect(byCabin || byPath || byClearing, `${spot.x}, ${spot.z}`).toBe(true);
    }
  });

  it('still finds places with no bookmarks, round the clearing and the search cabin\'s plot', () => {
    const empty = layoutVillage(0);
    expect(placeTrees(20, 3, empty, worldDimensions(empty.radius), KINDS).length).toBeGreaterThan(10);
  });

  it('keeps trees from growing into each other', () => {
    const spots = placeTrees(80, 3, village, dims, KINDS);
    for (let i = 0; i < spots.length; i++) {
      for (let j = i + 1; j < spots.length; j++) expect(Math.hypot(spots[i].x - spots[j].x, spots[i].z - spots[j].z)).toBeGreaterThan(1);
    }
  });

  it('picks styles by their weight, and sizes within their range', () => {
    const spots = placeTrees(80, 3, village, dims, KINDS);
    const firs = spots.filter((s) => s.style === 'fir').length;
    expect(firs).toBeGreaterThan(spots.length - firs);
    for (const spot of spots) {
      const [min, max] = KINDS.find((k) => k.style === spot.style)!.sizes;
      expect(spot.scale).toBeGreaterThanOrEqual(min);
      expect(spot.scale).toBeLessThanOrEqual(max);
    }
  });
});
