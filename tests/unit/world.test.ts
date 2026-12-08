import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { pushOutOfBox } from '../../src/app/collision';
import { CENTER_NODE, HUT_DEPTH, HUT_WIDTH, layoutVillage, terrainHeight, worldDimensions } from '../../src/layout/village';
import { buildGroundGeometry, buildMountainGeometry, buildRibbon, buildSky, generateStars, mountainHeight, skyRadius } from '../../src/scene/landscape';
import { paintDirt, paintGrass, paintPlanks } from '../../src/scene/textures';
import { mulberry32, fbm, hashString, smoothstep, valueNoise } from '../../src/util/random';
import { recordingContext } from './helpers';

describe('randomness and noise', () => {
  it('is deterministic for a seed, and varies across seeds', () => {
    const a = mulberry32(1);
    const b = mulberry32(1);
    const c = mulberry32(2);
    const first = a();
    expect(first).toBe(b());
    expect(first).not.toBe(c());
  });
  it('stays in [0, 1)', () => {
    const rng = mulberry32(9);
    for (let i = 0; i < 1000; i++) {
      const v = rng();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    for (let i = 0; i < 200; i++) {
      const n = fbm(i * 0.37, i * 0.73, 4, 3);
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(1);
    }
  });
  it('makes smooth noise', () => {
    expect(Math.abs(valueNoise(1.5, 1.5) - valueNoise(1.501, 1.5))).toBeLessThan(0.01);
    expect(valueNoise(3, 4, 1)).toBe(valueNoise(3, 4, 1));
  });
  it('hashes strings stably', () => {
    expect(hashString('abc')).toBe(hashString('abc'));
    expect(hashString('abc')).not.toBe(hashString('abd'));
  });
  it('smoothsteps', () => {
    expect(smoothstep(0, 1, -1)).toBe(0);
    expect(smoothstep(0, 1, 2)).toBe(1);
    expect(smoothstep(0, 1, 0.5)).toBe(0.5);
  });
});

function connectedNodes(count: number) {
  const { paths } = layoutVillage(count);
  const seen = new Set<number>([CENTER_NODE]);
  for (let changed = true; changed; ) {
    changed = false;
    for (const { from, to } of paths) {
      if (seen.has(from) !== seen.has(to)) {
        seen.add(from);
        seen.add(to);
        changed = true;
      }
    }
  }
  return seen;
}

describe('village layout', () => {
  it('handles no bookmarks', () => {
    const plan = layoutVillage(0);
    expect(plan.huts).toEqual([]);
    expect(plan.paths).toEqual([]);
    expect(plan.radius).toBeGreaterThan(0);
  });

  it.each([1, 2, 3, 5, 9, 10, 12, 25, 60, 120])('joins all %i cabins up with paths', (n) => {
    expect(connectedNodes(n).size).toBe(n + 1);
    expect(layoutVillage(n).paths).toHaveLength(n);
  });

  it.each([2, 5, 17, 50, 120])('keeps %i cabins from overlapping', (n) => {
    const { huts } = layoutVillage(n);
    const clearance = Math.hypot(HUT_WIDTH, HUT_DEPTH);
    for (let i = 0; i < huts.length; i++) {
      for (let j = i + 1; j < huts.length; j++) {
        expect(Math.hypot(huts[i].x - huts[j].x, huts[i].z - huts[j].z)).toBeGreaterThan(clearance);
      }
    }
  });

  it('never moves a cabin when another is added', () => {
    const small = layoutVillage(12);
    const large = layoutVillage(40);
    expect(large.huts.slice(0, 12)).toEqual(small.huts);
    expect(large.paths.slice(0, 12)).toEqual(small.paths);
  });

  it.each([12, 17, 40])('does not arrange %i cabins in a circle', (n) => {
    const radii = layoutVillage(n).huts.map((h) => Math.hypot(h.x, h.z));
    const mean = radii.reduce((a, b) => a + b) / n;
    const spread = Math.sqrt(radii.reduce((sum, r) => sum + (r - mean) ** 2, 0) / n);
    expect(spread / mean).toBeGreaterThan(0.2);
  });

  it('spreads out in several directions, rather than along one road', () => {
    const quadrants = new Set(layoutVillage(12).huts.map((h) => `${h.x > 0}${h.z > 0}`));
    expect(quadrants.size).toBeGreaterThanOrEqual(3);
  });

  it('branches, rather than making one long chain', () => {
    const { paths } = layoutVillage(17);
    const fans = new Map<number, number>();
    for (const path of paths) fans.set(path.from, (fans.get(path.from) ?? 0) + 1);
    expect(Math.max(...fans.values())).toBeGreaterThanOrEqual(2);
    expect(fans.size).toBeGreaterThan(3);
  });

  it('stays compact enough to walk around', () => {
    expect(layoutVillage(17).radius).toBeLessThan(90);
  });

  it('is the same every time', () => {
    expect(layoutVillage(20)).toEqual(layoutVillage(20));
  });

  it('puts the first cabin straight ahead of the visitor', () => {
    const [first] = layoutVillage(4).huts;
    expect(first.x).toBeCloseTo(0);
    expect(first.z).toBeLessThan(0);
  });

  it('keeps cabins out of the clearing', () => {
    for (const hut of layoutVillage(60).huts) expect(Math.hypot(hut.x, hut.z)).toBeGreaterThan(10);
  });

  it.each([1, 7, 30])('turns every door toward the path that reaches it (%i cabins)', (n) => {
    const { huts, paths } = layoutVillage(n);
    for (const path of paths) {
      const hut = huts[path.to];
      const before = path.from === CENTER_NODE ? { x: 0, z: 0 } : huts[path.from].doorstep;
      const dot = (Math.sin(hut.rotationY) * (before.x - hut.x) + Math.cos(hut.rotationY) * (before.z - hut.z)) / Math.hypot(before.x - hut.x, before.z - hut.z);
      expect(dot).toBeCloseTo(1);
    }
  });

  it('sets each doorstep just in front of its door', () => {
    for (const hut of layoutVillage(6).huts) {
      const distance = Math.hypot(hut.doorstep.x - hut.x, hut.doorstep.z - hut.z);
      expect(distance).toBeGreaterThan(HUT_DEPTH / 2);
      expect(distance).toBeLessThan(HUT_DEPTH / 2 + 2);
    }
  });

  it('runs paths between the doorsteps they join', () => {
    const { huts, paths } = layoutVillage(6);
    for (const path of paths) {
      const end = path.points[path.points.length - 2];
      const target = huts[path.to];
      expect(Math.hypot(end.x - target.doorstep.x, end.z - target.doorstep.z)).toBeLessThan(0.01);
      const start = path.points[0];
      const origin = path.from === CENTER_NODE ? { x: 0, z: 0 } : huts[path.from].doorstep;
      expect(Math.hypot(start.x - origin.x, start.z - origin.z)).toBeLessThan(0.01);
    }
  });

  it.each([2, 17, 60])('stands each cabin further out than the one before it (%i cabins)', (n) => {
    const distances = layoutVillage(n).huts.map((hut) => Math.hypot(hut.x, hut.z));
    for (let i = 1; i < distances.length; i++) expect(distances[i]).toBeGreaterThan(distances[i - 1]);
  });

  it('still leaves the earlier cabins alone when more are added', () => {
    const fewer = layoutVillage(8).huts;
    const more = layoutVillage(30).huts;
    fewer.forEach((hut, i) => expect(more[i]).toEqual(hut));
  });

  it('does not sprawl unreasonably', () => {
    expect(layoutVillage(60).radius).toBeLessThan(450);
  });

  it.each([1, 17, 60])('takes every path all the way to the door (%i cabins)', (n) => {
    const { huts, paths } = layoutVillage(n);
    expect(paths).toHaveLength(n);
    for (const path of paths) {
      const hut = huts[path.to];
      const end = path.points[path.points.length - 1];
      // Its final point is at the middle of the cabin's front wall, where the door is.
      const fromCentre = Math.hypot(end.x - hut.x, end.z - hut.z);
      expect(fromCentre).toBeGreaterThan(HUT_DEPTH / 2 - 0.1);
      expect(fromCentre).toBeLessThanOrEqual(HUT_DEPTH / 2);
      const across = -(end.x - hut.x) * Math.cos(hut.rotationY) + (end.z - hut.z) * Math.sin(hut.rotationY);
      expect(Math.abs(across)).toBeLessThan(0.01);
    }
  });

  it.each([17, 60])('never runs a path through a cabin (%i cabins)', (n) => {
    const { huts, paths } = layoutVillage(n);
    for (const path of paths) {
      // A path's last step is up to its own door, and stops there.
      const approach = path.points.slice(0, -1);
      for (const hut of huts) {
        const box = { x: hut.x, z: hut.z, halfWidth: HUT_WIDTH / 2, halfDepth: HUT_DEPTH / 2, rotationY: hut.rotationY };
        for (const point of approach) expect(pushOutOfBox(point, 0.5, box), `path ${path.to} and hut ${hut.index}`).toBe(point);
      }
    }
  });
});

describe('terrain and world size', () => {
  it.each([18, 60, 200])('keeps mountains and the walkable area around a village of radius %i', (radius) => {
    const dims = worldDimensions(radius);
    expect(dims.flatRadius).toBeGreaterThan(radius);
    expect(dims.walkRadius).toBeGreaterThan(dims.flatRadius);
    expect(dims.mountainInner).toBeGreaterThan(dims.walkRadius);
    expect(dims.mountainOuter).toBeGreaterThan(dims.mountainInner);
  });

  const dims = worldDimensions(30);

  it('is level across the village', () => {
    for (const [x, z] of [[0, 0], [20, -10], [-29, 5]]) expect(terrainHeight(x, z, dims)).toBe(0);
  });
  it('joins the village without a step', () => {
    expect(Math.abs(terrainHeight(dims.flatRadius + 0.5, 0, dims))).toBeLessThan(0.1);
  });
  it('undulates beyond it', () => {
    const heights = [0, 1, 2, 3, 4, 5].map((i) => terrainHeight(Math.cos(i) * 100, Math.sin(i) * 100, dims));
    expect(new Set(heights.map((h) => h.toFixed(3))).size).toBeGreaterThan(1);
  });
});

describe('ground', () => {
  const dims = worldDimensions(30);
  const geometry = buildGroundGeometry(dims, 64);

  it('reaches past the mountains in every direction', () => {
    geometry.computeBoundingBox();
    expect(geometry.boundingBox!.max.x).toBeGreaterThan(dims.mountainOuter);
    expect(geometry.boundingBox!.min.z).toBeLessThan(-dims.mountainOuter);
  });
  it('follows the terrain function', () => {
    const p = geometry.attributes.position;
    for (let i = 0; i < p.count; i += 97) {
      expect(p.getY(i)).toBeCloseTo(terrainHeight(p.getX(i), p.getZ(i), dims), 5);
    }
  });
  it('faces up, with UVs for the grass texture and tints to hide tiling', () => {
    expect(geometry.attributes.normal.getY(0)).toBeGreaterThan(0);
    expect(geometry.attributes.uv).toBeDefined();
    const colours = new Set<number>();
    for (let i = 0; i < 500; i++) colours.add(geometry.attributes.color.getX(i));
    expect(colours.size).toBeGreaterThan(1);
  });
});

describe('mountains', () => {
  const dims = worldDimensions(30);

  it('fall to nothing at both edges of the band', () => {
    expect(mountainHeight(1, 0, 7)).toBeCloseTo(0);
    expect(mountainHeight(1, 1, 7)).toBeCloseTo(0);
  });

  it('close seamlessly at angle zero', () => {
    expect(mountainHeight(0, 0.5, 7)).toBeCloseTo(mountainHeight(Math.PI * 2, 0.5, 7), 5);
  });

  it('encircle the landscape: tall in every direction', () => {
    for (let i = 0; i < 72; i++) {
      const angle = (i / 72) * Math.PI * 2;
      const tallest = Math.max(...[0.3, 0.4, 0.5, 0.6, 0.7].map((t) => mountainHeight(angle, t, 7)));
      expect(tallest, `angle ${i * 5}`).toBeGreaterThan(20);
    }
  });

  it('make a skyline, not a flat wall', () => {
    const peaks = Array.from({ length: 360 }, (_, i) => mountainHeight((i / 360) * Math.PI * 2, 0.5, 7));
    expect(Math.max(...peaks) - Math.min(...peaks)).toBeGreaterThan(25);
  });

  it('build a closed ring between the two radii', () => {
    const geometry = buildMountainGeometry(dims, 7, 64, 8);
    const p = geometry.attributes.position;
    let minR = Infinity;
    let maxR = 0;
    for (let i = 0; i < p.count; i++) {
      const r = Math.hypot(p.getX(i), p.getZ(i));
      minR = Math.min(minR, r);
      maxR = Math.max(maxR, r);
    }
    expect(minR).toBeCloseTo(dims.mountainInner);
    expect(maxR).toBeCloseTo(dims.mountainOuter);
    // The last column of vertices coincides with the first.
    const rows = 9;
    expect(p.getX(64 * rows)).toBeCloseTo(p.getX(0));
    expect(p.getZ(64 * rows)).toBeCloseTo(p.getZ(0));
  });

  it('are capped with snow', () => {
    const geometry = buildMountainGeometry(dims, 7, 128, 12);
    const { position: p, color: c } = geometry.attributes;
    let snowy = 0;
    for (let i = 0; i < p.count; i++) if (c.getX(i) > 0.5 && p.getY(i) > 50) snowy++;
    expect(snowy).toBeGreaterThan(0);
  });
});

describe('stars', () => {
  it('sit on the sky sphere, all the way round, since the sky turns', () => {
    const { positions } = generateStars(500, 100, mulberry32(1));
    let below = 0;
    for (let i = 0; i < 500; i++) {
      const [x, y, z] = [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]];
      expect(Math.hypot(x, y, z)).toBeCloseTo(100, 3);
      if (y < -50) below++;
    }
    expect(below).toBeGreaterThan(50);
  });

  it('are randomly positioned: each generation differs', () => {
    expect(generateStars(50, 100)).not.toEqual(generateStars(50, 100));
  });

  it('cover the sky evenly', () => {
    const { positions } = generateStars(4000, 100, mulberry32(2));
    const quadrants = [0, 0, 0, 0];
    let high = 0;
    for (let i = 0; i < 4000; i++) {
      quadrants[(positions[i * 3] > 0 ? 1 : 0) + (positions[i * 3 + 2] > 0 ? 2 : 0)]++;
      if (positions[i * 3 + 1] > 50) high++;
    }
    for (const q of quadrants) expect(q).toBeGreaterThan(800);
    // A quarter of the sphere is above y = 50.
    expect(high).toBeGreaterThan(800);
    expect(high).toBeLessThan(1200);
  });

  it('vary in brightness', () => {
    const { colors } = generateStars(200, 100, mulberry32(3));
    expect(new Set(colors).size).toBeGreaterThan(50);
    for (const c of colors) expect(c).toBeLessThanOrEqual(1);
  });
});

describe('sky', () => {
  const dims = worldDimensions(30);
  const sky = buildSky(dims, 100, mulberry32(4));
  const dome = sky.getObjectByName('dome') as THREE.Mesh;

  it('is dark and unaffected by fog', () => {
    const colours = dome.geometry.attributes.color;
    for (let i = 0; i < colours.count; i++) {
      expect(colours.getX(i) + colours.getY(i) + colours.getZ(i)).toBeLessThan(0.3);
    }
    expect((dome.material as THREE.MeshBasicMaterial).fog).toBe(false);
  });
  it('is seen from the inside and encloses the mountains', () => {
    expect((dome.material as THREE.Material).side).toBe(THREE.BackSide);
    expect(skyRadius(dims)).toBeGreaterThan(dims.mountainOuter);
  });
  it('holds the requested stars', () => {
    const stars = sky.getObjectByName('starfield')!.children.filter((c) => c.name === 'stars') as THREE.Points[];
    expect(stars.reduce((sum, s) => sum + s.geometry.attributes.position.count, 0)).toBe(100);
  });
});

describe('path ribbons', () => {
  const points = [{ x: 0, z: 0 }, { x: 0, z: 5 }, { x: 0, z: 10 }];
  it('has the requested width, either side of the line', () => {
    const p = buildRibbon(points, 2, () => 0).attributes.position;
    expect(p.count).toBe(6);
    expect(Math.abs(p.getX(0) - p.getX(1))).toBeCloseTo(2);
    expect(p.getZ(0)).toBeCloseTo(p.getZ(1));
  });
  it('sits just above the ground it follows', () => {
    const p = buildRibbon(points, 2, (_x, z) => z * 0.1, 0.05).attributes.position;
    expect(p.getY(4)).toBeCloseTo(1.05);
  });
  it('faces up, and runs its texture along its length', () => {
    const geometry = buildRibbon(points, 2, () => 0);
    expect(geometry.attributes.normal.getY(0)).toBeCloseTo(1);
    expect(geometry.attributes.uv.getY(4)).toBeCloseTo(5);
  });
  it('joins consecutive segments', () => {
    expect(buildRibbon(points, 2, () => 0).index?.count).toBe(12);
  });
});

describe('procedural textures', () => {
  it('paints a grass base and many varied green blades', () => {
    const ctx = recordingContext();
    paintGrass(ctx, 256, 1, 200);
    expect(ctx.calls[0]).toMatchObject({ op: 'fillRect', args: [0, 0, 256, 256] });
    expect(ctx.calls.filter((c) => c.op === 'stroke').length).toBeGreaterThanOrEqual(200);
    const [, g] = /rgb\((\d+) (\d+)/.exec(String(ctx.strokeStyle))!.slice(1).map(Number);
    expect(g).toBeGreaterThan(70);
  });
  it('wraps blades over the edges, so that tiling is seamless', () => {
    const ctx = recordingContext();
    paintGrass(ctx, 64, 1, 500);
    const moves = ctx.calls.filter((c) => c.op === 'moveTo').map((c) => c.args[0] as number);
    expect(moves.some((x) => x < 0)).toBe(true);
    expect(moves.some((x) => x > 64)).toBe(true);
  });
  it('is reproducible', () => {
    const a = recordingContext();
    const b = recordingContext();
    paintGrass(a, 64, 5, 30);
    paintGrass(b, 64, 5, 30);
    expect(a.calls).toEqual(b.calls);
  });
  it('paints dirt and planks', () => {
    const dirt = recordingContext();
    paintDirt(dirt, 64);
    expect(dirt.calls.length).toBeGreaterThan(1000);
    const planks = recordingContext();
    paintPlanks(planks, 64, 3, 4);
    // Greyscale, so that a site's colour can tint the timber.
    const greys = planks.calls.filter((c) => c.op === 'fillRect').map((c) => /rgb\((\d+) (\d+) (\d+)\)/.exec(String(c.fillStyle))!);
    for (const m of greys) expect(new Set(m.slice(1)).size).toBe(1);
  });
});
