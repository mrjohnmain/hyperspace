import { describe, expect, it } from 'vitest';
import { layoutLand, type ClusterSpec } from '../../src/layout/clusters';
import { HUT_DEPTH, HUT_WIDTH, layoutVillage } from '../../src/layout/village';

const home = (count: number): ClusterSpec => ({ key: 'home', kind: 'home', title: 'Your cabins', count });
const feed = (n: number, count = 8): ClusterSpec => ({ key: `feed:${n}`, kind: 'feed', title: `Feed ${n}`, count });
const friend = (n: number, count = 5): ClusterSpec => ({ key: `friend:${n}`, kind: 'friend', title: `Friend ${n}`, count });

describe('a landscape of several villages', () => {
  it('with no others, is just your own village, exactly as before', () => {
    const land = layoutLand([home(7)]);
    expect(land.huts).toEqual(layoutVillage(7).huts);
    expect(land.clusters).toHaveLength(1);
    expect(land.fingerpost.arms).toHaveLength(0);
  });

  it('never moves your own cabins when others come and go', () => {
    const alone = layoutLand([home(9)]).huts;
    const crowded = layoutLand([home(9), feed(1), friend(2), feed(3, 12)]).huts.slice(0, 9);
    expect(crowded).toEqual(alone);
  });

  it('numbers every cabin in order, yours first, then each village\'s in turn', () => {
    const land = layoutLand([home(4), feed(1, 3), friend(2, 2)]);
    expect(land.huts.map((hut) => hut.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(land.clusters[1].village.huts.map((h) => h.index)).toEqual([4, 5, 6]);
    expect(land.clusters[2].village.huts.map((h) => h.index)).toEqual([7, 8]);
  });

  it('keeps the villages well apart, none overlapping another', () => {
    const land = layoutLand([home(20), ...Array.from({ length: 8 }, (_, i) => (i % 2 ? friend(i, 6) : feed(i, 12)))]);
    const spread = land.clusters.map((c) => ({ c, r: c.village.radius }));
    for (let i = 0; i < spread.length; i++) {
      for (let j = i + 1; j < spread.length; j++) {
        const [a, b] = [spread[i], spread[j]];
        expect(Math.hypot(a.c.centre.x - b.c.centre.x, a.c.centre.z - b.c.centre.z)).toBeGreaterThan(a.r + b.r);
      }
    }
    // Every cabin is far enough from every other.
    for (let i = 0; i < land.huts.length; i++) {
      for (let j = i + 1; j < land.huts.length; j++) {
        expect(Math.hypot(land.huts[i].x - land.huts[j].x, land.huts[i].z - land.huts[j].z)).toBeGreaterThan(HUT_DEPTH * 2);
      }
    }
  });

  it('reaches out far enough to take in every cabin', () => {
    const land = layoutLand([home(10), feed(1), friend(2), feed(3)]);
    for (const hut of land.huts) expect(Math.hypot(hut.x, hut.z)).toBeLessThanOrEqual(land.radius);
  });

  it('puts the first other village to one side, not ahead where your own first cabin stands', () => {
    const [, first] = layoutLand([home(5), feed(1)]).clusters;
    expect(Math.abs(first.centre.x)).toBeGreaterThan(Math.abs(first.centre.z));
  });

  it('signposts each other village facing home, and points an arm at each from your clearing', () => {
    const land = layoutLand([home(5), feed(1), friend(2)]);
    expect(land.clusters[0].signpost).toBeNull();
    for (const cluster of land.clusters.slice(1)) {
      const sign = cluster.signpost!;
      // Between home and the village's clearing.
      expect(Math.hypot(sign.x, sign.z)).toBeLessThan(Math.hypot(cluster.centre.x, cluster.centre.z));
      // Its face (+z turned by rotationY) looks back towards the middle.
      const facing = { x: Math.sin(sign.rotationY), z: Math.cos(sign.rotationY) };
      expect(facing.x * -sign.x + facing.z * -sign.z).toBeGreaterThan(0);
      const arm = land.fingerpost.arms.find((a) => a.key === cluster.key)!;
      const towards = { x: cluster.centre.x - land.fingerpost.x, z: cluster.centre.z - land.fingerpost.z };
      expect(Math.sin(arm.angle) * towards.x + Math.cos(arm.angle) * towards.z).toBeCloseTo(arm.distance);
    }
  });

  it('gives each village somewhere to arrive, looking at its first cabin, even an empty one', () => {
    const land = layoutLand([home(3), feed(1, 4), friend(2, 0)]);
    const [, withCabins, empty] = land.clusters;
    expect(withCabins.arrival.facing).toEqual({ x: withCabins.village.huts[0].x, z: withCabins.village.huts[0].z });
    expect(empty.village.huts).toHaveLength(0);
    expect(Number.isFinite(empty.arrival.facing.x)).toBe(true);
  });

  it('lays out the same way every time', () => {
    const specs = [home(6), feed(1), friend(2), feed(3, 3)];
    expect(layoutLand(specs)).toEqual(layoutLand(specs));
  });
});

describe('trees round other villages', () => {
  it('keep off their clearings and signs, where you arrive and read', async () => {
    const { placeTrees } = await import('../../src/layout/trees');
    const { worldDimensions } = await import('../../src/layout/village');
    const land = layoutLand([home(5), feed(1), friend(2)]);
    const village = { huts: land.huts, paths: land.paths, radius: land.radius, clearings: land.clearings };
    const kinds = [{ style: 'oak', weight: 1, spread: 2, sizes: [0.8, 1.2] as const, trunkRadius: 0.3 }];
    const trees = placeTrees(400, 7, village, worldDimensions(land.radius), kinds as never);
    expect(trees.length).toBeGreaterThan(50);
    for (const open of land.clearings) {
      for (const tree of trees) expect(Math.hypot(tree.x - open.x, tree.z - open.z)).toBeGreaterThanOrEqual(open.radius);
    }
  });
});

describe('paths between villages', () => {
  const sampled = (points: { x: number; z: number }[]) => points;
  it('join each other village to the rest, starting from a doorstep or the middle and ending at its sign', () => {
    for (const layout of ['scattered', 'wheel'] as const) {
      const land = layoutLand([home(12), feed(1), friend(2), feed(3, 3)], layout);
      for (const cluster of land.clusters.slice(1)) {
        const sign = cluster.signpost!;
        const link = land.paths.find((p) => {
          const end = p.points[p.points.length - 1];
          return Math.hypot(end.x - sign.x, end.z - sign.z) < 1e-6 && Math.hypot(p.points[0].x - sign.x, p.points[0].z - sign.z) > 2;
        });
        expect(link, `${layout} ${cluster.key}`).toBeDefined();
      }
    }
  });

  it('pass no cabin on the way', async () => {
    const { pushOutOfBox } = await import('../../src/app/collision');
    const land = layoutLand([home(20), feed(1, 12), friend(2, 6), feed(3, 9)]);
    const signs = new Set(land.clusters.slice(1).map((c) => `${c.signpost!.x},${c.signpost!.z}`));
    const atSign = (p: { x: number; z: number }) => signs.has(`${p.x},${p.z}`);
    // Into each sign, and on from it into its village.
    const links = land.paths.filter((p) => atSign(p.points.at(-1)!) || atSign(p.points[0]));
    expect(links.length).toBe(6);
    for (const link of links) {
      // Each end is on a path already, or a doorstep, just clear of its cabin.
      for (const p of sampled(link.points).slice(1, -1)) {
        for (const hut of land.huts) {
          const box = { x: hut.x, z: hut.z, halfWidth: HUT_WIDTH / 2, halfDepth: HUT_DEPTH / 2, rotationY: hut.rotationY };
          expect(pushOutOfBox(p, 1, box)).toBe(p);
        }
      }
    }
  });

  it('stand villages near each other: the next village a short walk beyond your furthest cabin', () => {
    const land = layoutLand([home(10), feed(1, 6)]);
    const [mine, theirs] = land.clusters;
    const between = Math.hypot(theirs.centre.x, theirs.centre.z) - mine.village.radius - theirs.village.radius;
    expect(between).toBeLessThan(20);
    expect(between).toBeGreaterThan(5);
  });
});

describe('the fingerpost', () => {
  it('stands in view as you arrive: ahead of the start, a little to the right, a few steps away', () => {
    const { fingerpost } = layoutLand([home(6), feed(1)]);
    // You start just behind the middle of the clearing, facing -z.
    const start = { x: 0.2, z: 2.1 };
    const ahead = start.z - fingerpost.z;
    const across = fingerpost.x - start.x;
    expect(ahead).toBeGreaterThan(3);
    expect(Math.abs(Math.atan2(across, ahead))).toBeLessThan((35 * Math.PI) / 180);
    expect(Math.hypot(across, ahead)).toBeLessThan(10);
  });

  it('stands clear of every path and cabin in your clearing, whichever way the cabins stand', async () => {
    const { pushOutOfBox } = await import('../../src/app/collision');
    for (const layout of ['scattered', 'wheel'] as const) {
      for (const count of [1, 6, 20]) {
        const land = layoutLand([home(count), feed(1)], layout);
        const post = land.fingerpost;
        for (const hut of land.huts) {
          const box = { x: hut.x, z: hut.z, halfWidth: HUT_WIDTH / 2, halfDepth: HUT_DEPTH / 2, rotationY: hut.rotationY };
          expect(pushOutOfBox(post, 2.5, box)).toBe(post);
        }
        for (const path of land.clusters[0].village.paths) for (const p of path.points) expect(Math.hypot(p.x - post.x, p.z - post.z), `${layout} ${count}`).toBeGreaterThan(1);
      }
    }
  });
});

describe("a village's board", () => {
  it('stands beside where the path comes in, not across it', async () => {
    const { SIGN_ASIDE } = await import('../../src/layout/clusters');
    const land = layoutLand([home(8), feed(1, 8), friend(2, 5)]);
    for (const cluster of land.clusters.slice(1)) {
      const sign = cluster.signpost!;
      const board = { x: sign.x + Math.cos(sign.rotationY) * SIGN_ASIDE, z: sign.z - Math.sin(sign.rotationY) * SIGN_ASIDE };
      // Half the board's width and half a path's, with room to spare, from every path's middle.
      for (const path of land.paths) for (const p of path.points) expect(Math.hypot(p.x - board.x, p.z - board.z), cluster.key).toBeGreaterThan(1.3 + 0.75);
    }
  });
});

describe('the way into another village', () => {
  it('is kept clear from its sign to its middle, where its own paths meet, and the path from home comes in by it', async () => {
    const { pushOutOfBox } = await import('../../src/app/collision');
    for (const layout of ['scattered', 'wheel'] as const) {
      const land = layoutLand([home(10), feed(1, 12), friend(2, 6), feed(3, 9)], layout);
      for (const cluster of land.clusters.slice(1)) {
        const sign = cluster.signpost!;
        const way = land.paths.find((p) => p.points[0].x === sign.x && p.points[0].z === sign.z && p.points.at(-1)!.x === cluster.centre.x && p.points.at(-1)!.z === cluster.centre.z);
        expect(way, `${layout} ${cluster.key}`).toBeDefined();
        for (const p of way!.points) {
          for (const hut of cluster.village.huts) {
            const box = { x: hut.x, z: hut.z, halfWidth: HUT_WIDTH / 2, halfDepth: HUT_DEPTH / 2, rotationY: hut.rotationY };
            expect(pushOutOfBox(p, 1.2, box), `${layout} ${cluster.key}`).toBe(p);
          }
        }
        // The village's own paths meet at its middle.
        expect(cluster.village.paths.some((p) => Math.hypot(p.points[0].x - cluster.centre.x, p.points[0].z - cluster.centre.z) < 0.5)).toBe(true);
      }
    }
  });
});
