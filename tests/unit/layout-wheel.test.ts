import { describe, expect, it } from 'vitest';
import { pushOutOfBox } from '../../src/app/collision';
import { layoutLand } from '../../src/layout/clusters';
import { CENTER_NODE, HUT_DEPTH, HUT_WIDTH, SEARCH_CABIN } from '../../src/layout/village';
import { HUB_RADIUS, layoutWheel, wheelRings } from '../../src/layout/wheel';

const box = (hut: { x: number; z: number; rotationY: number }) => ({ x: hut.x, z: hut.z, halfWidth: HUT_WIDTH / 2, halfDepth: HUT_DEPTH / 2, rotationY: hut.rotationY });

describe('the wheel layout', () => {
  it('stands a few cabins in one circle, evenly round, the first dead ahead', () => {
    const [ring] = wheelRings(6);
    expect(ring.angles).toHaveLength(6);
    const plan = layoutWheel(6);
    expect(plan.huts[0].x).toBeCloseTo(0);
    expect(plan.huts[0].z).toBeLessThan(0);
    const radii = plan.huts.map((h) => Math.hypot(h.x, h.z));
    for (const r of radii) expect(r).toBeCloseTo(radii[0]);
  });

  it('turns every door to face the middle, with its doorstep between the cabin and the hub', () => {
    for (const hut of layoutWheel(10).huts) {
      // The door is the hut's +z, turned by rotationY.
      const door = { x: Math.sin(hut.rotationY), z: Math.cos(hut.rotationY) };
      expect(door.x * -hut.x + door.z * -hut.z).toBeCloseTo(Math.hypot(hut.x, hut.z));
      expect(Math.hypot(hut.doorstep.x, hut.doorstep.z)).toBeLessThan(Math.hypot(hut.x, hut.z));
    }
  });

  it('takes many cabins in up to three circles, without any two touching', () => {
    for (const count of [1, 5, 16, 17, 40, 120]) {
      const { huts } = layoutWheel(count);
      expect(huts).toHaveLength(count);
      expect(wheelRings(count).length).toBeLessThanOrEqual(3);
      for (let i = 0; i < huts.length; i++) {
        for (let j = i + 1; j < huts.length; j++) expect(Math.hypot(huts[i].x - huts[j].x, huts[i].z - huts[j].z), `${count}: ${i},${j}`).toBeGreaterThan(HUT_WIDTH + 1);
      }
    }
  });

  it('runs a spoke out to every cabin that passes no other cabin, nor the search cabin', () => {
    for (const count of [8, 16, 30, 120]) {
      const plan = layoutWheel(count);
      for (const hut of plan.huts) {
        const spoke = plan.paths.find((p) => p.to === hut.index)!;
        expect(spoke.from).toBe(CENTER_NODE);
        // Along the spoke, short of the cabin's own doorstep.
        for (const p of spoke.points.slice(0, -2)) {
          for (const other of [...plan.huts.filter((h) => h !== hut), SEARCH_CABIN]) expect(pushOutOfBox(p, 0.75, box(other)), `${count}: spoke ${hut.index}`).toBe(p);
        }
      }
    }
  });

  it('rings the clearing with a hub, joined to the middle except where the search cabin stands', () => {
    const plan = layoutWheel(5);
    const hub = plan.paths.find((p) => p.points.length > 40)!;
    for (const p of hub.points) expect(Math.hypot(p.x, p.z)).toBeCloseTo(HUB_RADIUS);
    const connectors = plan.paths.filter((p) => p.to === CENTER_NODE && p !== hub);
    expect(connectors.length).toBeGreaterThanOrEqual(2);
    for (const c of connectors) for (const p of c.points) expect(pushOutOfBox(p, 0.75, box(SEARCH_CABIN))).toBe(p);
  });

  it('has nothing for no cabins, and reaches out past the furthest', () => {
    expect(layoutWheel(0)).toEqual({ huts: [], paths: [], radius: HUB_RADIUS + HUT_DEPTH });
    const plan = layoutWheel(30);
    for (const hut of plan.huts) expect(Math.hypot(hut.x, hut.z)).toBeLessThan(plan.radius);
  });

  it('lays out every village of a landscape the same way', () => {
    const land = layoutLand([{ key: 'home', kind: 'home', title: '', count: 6 }, { key: 'feed:1', kind: 'feed', title: 'F', count: 6 }], 'wheel');
    const [mine, theirs] = land.clusters;
    const spread = (huts: typeof mine.village.huts, c: { x: number; z: number }) => huts.map((h) => Math.hypot(h.x - c.x, h.z - c.z));
    for (const r of spread(mine.village.huts, mine.centre)) expect(r).toBeCloseTo(spread(mine.village.huts, mine.centre)[0]);
    for (const r of spread(theirs.village.huts, theirs.centre)) expect(r).toBeCloseTo(spread(theirs.village.huts, theirs.centre)[0]);
  });
});
