/**
 * Wildlife: the creature styles and their registry, where creatures are put out, how they carry on
 * over a long run of frames (inside the walk, out of cabins, shying away from people, fliers aloft),
 * which live where, and what they cost. Built against a stand-in canvas, as the other scene tests are.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { recordingContext } from './helpers';

vi.mock('../../src/scene/canvas', () => ({
  createCanvas: (width: number, height: number) => ({ width, height }),
  context2d: () => recordingContext(),
  canvasTexture: () => new (THREE as typeof import('three')).Texture(),
  loadImage: () => Promise.reject(new Error('no image')),
}));

const { buildWorld, disposeWorld } = await import('../../src/scene/world');
const { CREATURE_ADAPTERS, createWildlifeRegistry, defaultWildlifeRegistry } = await import('../../src/scene/wildlife/registry');
const { defineCreature } = await import('../../src/scene/wildlife/contract');
const { shareCreatures, wildlifeCount } = await import('../../src/scene/wildlife/wildlife');
const { assembleCreature, createCreatureMaterials } = await import('../../src/scene/wildlife/parts');
const { ENVIRONMENT_NAMES } = await import('../../src/scene/environments/catalog');
const { DEFAULT_CONFIG, parseConfig } = await import('../../src/config');
const { HUT_DEPTH, HUT_WIDTH } = await import('../../src/layout/village');

const style = { title: 'Door', background: '#112233', font: 'serif' };
const cabins = (count: number) => Array.from({ length: count }, (_, i) => ({ ...style, title: `Site ${i}` }));
/** Every environment creatures are made for, whether or not it's been built yet. */
const HABITATS = ['mountains', 'island', 'city', 'cloudCity', 'moon', 'wasteland'];
const ENVIRONMENTS_HERE = HABITATS.filter((name) => (ENVIRONMENT_NAMES as readonly string[]).includes(name));

type World = ReturnType<typeof buildWorld>;

/** Runs a world's clock on, a frame at a time, with someone standing at `player` (if anywhere). */
function run(world: World, seconds: number, player?: { x: number; z: number }, each?: (t: number) => void, from = 0): number {
  let t = from;
  for (; t < from + seconds; t += 1 / 30) {
    world.tick(t, { shootingStars: false, skyTurns: false, player });
    each?.(t);
  }
  return t;
}

function insideHut(world: World, x: number, z: number, margin = 0): boolean {
  return world.village.huts.some((hut) => {
    const dx = x - hut.x;
    const dz = z - hut.z;
    const cos = Math.cos(hut.rotationY);
    const sin = Math.sin(hut.rotationY);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    return Math.abs(lx) < HUT_WIDTH / 2 + margin && Math.abs(lz) < HUT_DEPTH / 2 + margin;
  });
}

describe('creature styles', () => {
  it('are all found, each with a different name, and live somewhere', () => {
    const names = CREATURE_ADAPTERS.map((adapter) => adapter.style);
    expect(new Set(names).size).toBe(names.length);
    for (const name of HABITATS) expect(defaultWildlifeRegistry.livingIn(name).length, name).toBeGreaterThanOrEqual(name === 'cloudCity' ? 2 : 3);
  });

  it('are appropriate to where they live: aliens only on the moon, and only aliens there', () => {
    const living = (name: string) => defaultWildlifeRegistry.livingIn(name).map((adapter) => adapter.style);
    expect(living('moon')).toEqual(expect.arrayContaining(['alien', 'saucer', 'jelly']));
    for (const name of HABITATS.filter((h) => h !== 'moon')) expect(living(name), name).not.toContain('alien');
    expect(living('moon').every((s) => ['alien', 'saucer', 'jelly'].includes(s))).toBe(true);
    expect(living('mountains')).toEqual(expect.arrayContaining(['deer', 'rabbit', 'owl']));
    expect(living('island')).toEqual(expect.arrayContaining(['crab', 'seagull', 'turtle']));
    expect(living('city')).toEqual(expect.arrayContaining(['pigeon', 'bat']));
    expect(living('cloudCity').sort()).toEqual(['maintenanceDrone', 'shuttlecraft']);
    expect(living('wasteland')).toEqual(expect.arrayContaining(['rat', 'vulture']));
  });

  it('are refused when they break the contract', () => {
    const good = CREATURE_ADAPTERS[0];
    expect(() => createWildlifeRegistry([{ ...good, weight: 0 }])).toThrow(/weight/);
    expect(() => createWildlifeRegistry([{ ...good, habitats: [] }])).toThrow(/habitats/);
    expect(() => createWildlifeRegistry([{ ...good, gait: 'swim' as never }])).toThrow(/gait/);
    expect(() => createWildlifeRegistry([{ ...good, glow: ['nonesuch'] }])).toThrow(/glowing/);
    expect(() => createWildlifeRegistry([defineCreature({ ...good, gait: 'fly', flight: undefined })])).toThrow(/flight/);
    expect(() => createWildlifeRegistry([good, good])).toThrow(/Two creature styles/);
    expect(createWildlifeRegistry([{ ...good, display: false }]).styles).toEqual([]);
  });

  it.each(CREATURE_ADAPTERS.map((adapter) => [adapter.style, adapter] as const))('%s is a few small meshes, sharing two materials, with its moving parts', (_, adapter) => {
    const materials = createCreatureMaterials();
    const model = assembleCreature(adapter, 1, materials);
    let triangles = 0;
    let meshes = 0;
    let parts = 0;
    model.traverse((o) => {
      if (o.userData.motion) parts++;
      if (!(o instanceof THREE.Mesh)) return;
      meshes++;
      expect([materials.lit, materials.glow]).toContain(o.material);
      expect(o.geometry.getAttribute('color')).toBeDefined();
      triangles += o.geometry.getAttribute('position').count / 3;
    });
    expect(meshes).toBeLessThanOrEqual(12);
    expect(parts).toBeGreaterThan(0);
    expect(triangles).toBeLessThan(1500);
    // Feet on the ground, or near it, and no bigger than an animal.
    const box = new THREE.Box3().setFromObject(model);
    expect(box.max.y).toBeLessThan(2.2);
    expect(box.min.y).toBeGreaterThan(-0.35);
  });

  it('models the Cloud City shuttlecraft as a winged craft, not a flying saucer', () => {
    const adapter = defaultWildlifeRegistry.byStyle('shuttlecraft')!;
    const model = assembleCreature(adapter, 1, createCreatureMaterials());
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    expect(size.x).toBeGreaterThan(size.z * 1.1); // swept wings span wider than the fuselage length
    let movingParts = 0;
    model.traverse((object) => { if (object.userData.motion?.kind === 'spin') movingParts++; });
    expect(movingParts).toBe(0); // no spinning saucer ring
  });

  it('give a colour that glows for the moon\'s creatures, so they show in the dark', () => {
    for (const adapter of defaultWildlifeRegistry.livingIn('moon')) expect(adapter.glow?.length, adapter.style).toBeGreaterThan(0);
  });
});

describe('how many', () => {
  it('follows the setting, a few more in a big land, and none for 0', () => {
    expect(wildlifeCount(0, 40)).toBe(0);
    expect(wildlifeCount(12, 45)).toBe(12);
    expect(wildlifeCount(12, 40)).toBeLessThanOrEqual(12);
    expect(wildlifeCount(12, 120)).toBeGreaterThan(12);
    expect(wildlifeCount(12, 1000)).toBe(24);
  });

  it('shares them among the styles by weight, one of each first', () => {
    const styles = defaultWildlifeRegistry.livingIn('mountains');
    const counts = shareCreatures(styles, 12);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(12);
    expect(counts.every((n) => n >= 1)).toBe(true);
    expect(shareCreatures(styles, 2).reduce((a, b) => a + b, 0)).toBe(2);
    expect(shareCreatures(styles, 0).every((n) => n === 0)).toBe(true);
  });

  it('is a setting, a whole number from 0, defaulting to a dozen', () => {
    expect(DEFAULT_CONFIG.world.wildlife).toBe(12);
    expect(parseConfig({ world: { wildlife: 0 } }).config.world.wildlife).toBe(0);
    expect(parseConfig({ world: { wildlife: -3 } }).config.world.wildlife).toBe(0);
    expect(parseConfig({ world: { wildlife: 7.6 } }).config.world.wildlife).toBe(8);
    expect(parseConfig({ world: { wildlife: 5000 } }).config.world.wildlife).toBe(60);
    const { config, problems } = parseConfig({ world: { wildlife: 'lots' } });
    expect(config.world.wildlife).toBe(12);
    expect(problems.join()).toMatch(/world.wildlife/);
  });

  it('is none at all with the setting at 0', () => {
    const world = buildWorld(cabins(4), 1, { wildlifeCount: 0 });
    expect(world.wildlife).toEqual([]);
    expect(world.group.getObjectByName('wildlife')!.children).toEqual([]);
    run(world, 1);
    disposeWorld(world);
  });
});

describe.each(ENVIRONMENTS_HERE)('wildlife in the %s', (name) => {
  const make = (count = 8) => buildWorld(cabins(count), 1, { environment: name });

  it('lives there, and only what lives there', () => {
    const world = make();
    const here = defaultWildlifeRegistry.livingIn(name).map((adapter) => adapter.style);
    expect(world.wildlife.length).toBeGreaterThanOrEqual(6);
    expect(world.wildlife.every((creature) => here.includes(creature.style))).toBe(true);
    expect(new Set(world.wildlife.map((creature) => creature.style)).size).toBe(here.length);
    disposeWorld(world);
  });

  it('is put out in the same places every time', () => {
    const places = () => make().wildlife.map(({ style: s, x, y, z }) => [s, x, y, z]);
    expect(places()).toEqual(places());
  });

  it('starts out in the open: inside the walk, out of cabins, off paths and out of the clearing', () => {
    const world = make(30);
    for (const creature of world.wildlife) {
      expect(Math.hypot(creature.x, creature.z)).toBeLessThan(world.dims.walkRadius);
      expect(insideHut(world, creature.x, creature.z), creature.style).toBe(false);
      if (!creature.airborne) expect(Math.hypot(creature.x, creature.z), creature.style).toBeGreaterThan(9);
    }
  });

  it('keeps inside the walk and out of cabins over a long run, and fliers aloft', () => {
    const world = make(30);
    const fliers = world.wildlife.filter((creature) => defaultWildlifeRegistry.byStyle(creature.style)!.gait === 'fly');
    const moved = new Map(world.wildlife.map((creature) => [creature, { x: creature.x, z: creature.z, far: 0 }]));
    run(world, 240, undefined, () => {
      for (const creature of world.wildlife) {
        const r = Math.hypot(creature.x, creature.z);
        expect(r, creature.style).toBeLessThan(world.dims.walkRadius);
        // Low enough to touch a cabin, it's out of it.
        if (creature.clearance < 6 && !creature.perched) expect(insideHut(world, creature.x, creature.z), `${creature.style} at ${creature.x}, ${creature.z}`).toBe(false);
        if (creature.mode === 'fly') expect(creature.y).toBeGreaterThan(world.heightAt(creature.x, creature.z) - 0.01);
        const start = moved.get(creature)!;
        start.far = Math.max(start.far, Math.hypot(creature.x - start.x, creature.z - start.z));
      }
    });
    // They do get about.
    const movers = [...moved].filter(([creature]) => defaultWildlifeRegistry.byStyle(creature.style)!.speed > 0.3);
    expect(movers.filter(([, m]) => m.far > 1.5).length).toBeGreaterThan(movers.length * 0.6);
    // Fliers that never land stay up, at the heights they fly at.
    for (const flier of fliers) {
      const flight = defaultWildlifeRegistry.byStyle(flier.style)!.flight!;
      if (flight.lands === 0) expect(flier.clearance, flier.style).toBeGreaterThan(flight.altitude[0] - 1);
    }
    disposeWorld(world);
  });

  it('shies away from someone who comes close', () => {
    const world = make(8);
    run(world, 2);
    const shy = world.wildlife.filter((creature) => {
      const adapter = defaultWildlifeRegistry.byStyle(creature.style)!;
      return adapter.flee && !creature.airborne;
    });
    expect(shy.length).toBeGreaterThan(0);
    for (const creature of shy) {
      const adapter = defaultWildlifeRegistry.byStyle(creature.style)!;
      // Someone a little way off, on a clear line from it.
      const player = { x: creature.x + 1, z: creature.z + 1 };
      const before = Math.hypot(creature.x - player.x, creature.z - player.z);
      const t = run(world, 0.2, player, undefined, 2);
      expect(['flee', 'fly'], creature.style).toContain(creature.mode);
      run(world, 1.5, player, undefined, t);
      if (adapter.gait === 'fly') expect(creature.clearance, creature.style).toBeGreaterThan(1);
      else expect(Math.hypot(creature.x - player.x, creature.z - player.z), creature.style).toBeGreaterThan(before);
    }
    disposeWorld(world);
  });

  it('can\'t be bumped into or pointed at', () => {
    const world = make();
    const creatures = world.group.getObjectByName('wildlife')!;
    expect(creatures.children.length).toBe(world.wildlife.length);
    const ray = new THREE.Raycaster();
    for (const creature of creatures.children) {
      creature.updateMatrixWorld(true);
      ray.set(creature.position.clone().add(new THREE.Vector3(0, 5, 0)), new THREE.Vector3(0, -1, 0));
      expect(ray.intersectObject(creature, true)).toEqual([]);
    }
    const colliderCount = buildWorld(cabins(8), 1, { environment: name, wildlifeCount: 0 }).colliders.length;
    expect(world.colliders.length).toBe(colliderCount);
    disposeWorld(world);
  });

  it('costs little to draw, even in a big land', () => {
    const world = buildWorld(cabins(120), 1, { environment: name });
    let triangles = 0;
    let meshes = 0;
    world.group.getObjectByName('wildlife')!.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      meshes++;
      triangles += o.geometry.getAttribute('position').count / 3;
    });
    expect(world.wildlife.length).toBeLessThanOrEqual(24);
    expect(meshes).toBeLessThan(180);
    expect(triangles).toBeLessThan(25_000);
    disposeWorld(world);
  });

  it('is freed with the world', () => {
    const world = make();
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    world.group.getObjectByName('wildlife')!.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      geometries.add(o.geometry);
      materials.add(o.material as THREE.Material);
    });
    expect(geometries.size).toBeGreaterThan(0);
    const freed = new Set<unknown>();
    const g = vi.spyOn(THREE.BufferGeometry.prototype, 'dispose').mockImplementation(function (this: THREE.BufferGeometry) {
      freed.add(this);
    });
    const m = vi.spyOn(THREE.Material.prototype, 'dispose').mockImplementation(function (this: THREE.Material) {
      freed.add(this);
    });
    disposeWorld(world);
    g.mockRestore();
    m.mockRestore();
    expect([...geometries, ...materials].filter((x) => !freed.has(x))).toEqual([]);
  });
});

describe('ticking', () => {
  it('goes on smoothly after a pause, as a hidden tab makes', () => {
    const world = buildWorld(cabins(8), 1);
    run(world, 1);
    const positions = world.wildlife.map((c) => [c.x, c.z]);
    // A long gap, as a hidden tab makes, moves them on only a little.
    world.tick(1000, { shootingStars: false, skyTurns: false });
    world.wildlife.forEach((c, i) => expect(Math.hypot(c.x - positions[i][0], c.z - positions[i][1])).toBeLessThan(1));
    disposeWorld(world);
  });
});
