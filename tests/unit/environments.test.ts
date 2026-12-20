/**
 * Environments: the mountain valley, the island, the city park, the floating cloud city, the moon and the wasteland. Built against a stand-in canvas,
 * as the other scene tests are, so that every texture made can be checked for being freed.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordingContext } from './helpers';

const textures: unknown[] = [];

vi.mock('../../src/scene/canvas', () => {
  return {
    createCanvas: (width: number, height: number) => ({ width, height }),
    context2d: () => recordingContext(),
    canvasTexture: () => {
      const texture = new (THREE as typeof import('three')).Texture();
      textures.push(texture);
      return texture;
    },
    loadImage: () => Promise.reject(new Error('no image')),
  };
});

// Every painter watched, so that what each ground is made of can be checked.
vi.mock('../../src/scene/textures', async (original) => {
  const actual = await original<Record<string, unknown>>();
  return Object.fromEntries(Object.entries(actual).map(([key, value]) => [key, typeof value === 'function' ? vi.fn(value as (...args: unknown[]) => unknown) : value]));
});

const painters = await import('../../src/scene/textures');
const { buildWorld, disposeWorld } = await import('../../src/scene/world');
const { ENVIRONMENTS, ENVIRONMENT_NAMES, environmentLabel, isEnvironmentName } = await import('../../src/scene/environments/catalog');
const { ENVIRONMENT_KEY, loadEnvironmentChoice, saveEnvironmentChoice, startingEnvironment } = await import('../../src/scene/environments/choice');
const { createEnvironmentRegistry, defaultEnvironmentRegistry, ENVIRONMENT_ADAPTERS, treesFor } = await import('../../src/scene/environments/registry');
const { SEA_LEVEL, SHORE_WANDER, shoreAt } = await import('../../src/scene/environments/styles/island');
const { cratersFor } = await import('../../src/scene/environments/styles/moon');
const { planBuildings } = await import('../../src/scene/environments/styles/city');
const { placeFires, planRuins } = await import('../../src/scene/environments/styles/wasteland');
const { createTreeRegistry, TREE_ADAPTERS } = await import('../../src/scene/trees/registry');
const { DEFAULT_CONFIG, parseConfig, setConfig } = await import('../../src/config');
const { clampToDisc, collideAll, pushOutOfBox } = await import('../../src/app/collision');
const { BOUNDARY_GAP, HUT_DEPTH, HUT_WIDTH, layoutVillage, MIN_WALK_RADIUS, terrainHeight, WALK_MARGIN, walkableReach, worldDimensions } = await import('../../src/layout/village');
const { layoutLand } = await import('../../src/layout/clusters');
const { EARTH_DIRECTION } = await import('../../src/scene/sky');

const style = { title: 'Door', background: '#112233', font: 'serif' };

/** Which painters ran while `build` did. */
function paintedBy(build: () => void): Set<string> {
  vi.clearAllMocks();
  build();
  return new Set(Object.entries(painters).filter(([, fn]) => vi.isMockFunction(fn) && fn.mock.calls.length > 0).map(([name]) => name));
}

/** Every mesh in the environment's own scenery whose name is one of these. */
function meshesNamed(world: { group: THREE.Group }, names: string[]): THREE.Mesh[] {
  const found: THREE.Mesh[] = [];
  world.group.traverse((o) => {
    if (o instanceof THREE.Mesh && names.includes(o.name)) found.push(o);
  });
  return found;
}

/** A landscape of several villages: home and two feeds round it. */
const VILLAGES = [
  { key: 'home', kind: 'home' as const, title: '', count: 6 },
  { key: 'feed:a', kind: 'feed' as const, title: 'A', count: 5 },
  { key: 'feed:b', kind: 'feed' as const, title: 'B', count: 4 },
];
const cabins = (count: number) => Array.from({ length: count }, () => style);
const PLAYER_RADIUS = 0.4;
const HUT_REACH = Math.hypot(HUT_WIDTH, HUT_DEPTH) / 2;

afterEach(() => setConfig(DEFAULT_CONFIG));

/** A key-value store like the browser's, for checking what's remembered. */
function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

describe('the environments on offer', () => {
  it('are listed with labels, the mountains first and the default', () => {
    expect(ENVIRONMENTS.map((e) => e.name)).toEqual(['mountains', 'island', 'city', 'cloudCity', 'moon', 'wasteland']);
    expect(ENVIRONMENTS.map((e) => e.label)).toEqual(['Mountain valley', 'Island', 'City park', 'Floating cloud city', 'The Moon', 'Wasteland']);
    expect(environmentLabel('city')).toBe('City park');
    expect(environmentLabel('moon')).toBe('The Moon');
    expect(DEFAULT_CONFIG.world.environment).toBe('mountains');
  });

  it('each have an adapter, and no adapter is unlisted', () => {
    expect(ENVIRONMENT_ADAPTERS.map((a) => a.name).sort()).toEqual([...ENVIRONMENT_NAMES].sort());
  });

  it('fall back to the mountains for a name that is not known', () => {
    expect(defaultEnvironmentRegistry.environmentFor('volcano').name).toBe('mountains');
    expect(defaultEnvironmentRegistry.environmentFor('moon').name).toBe('moon');
    expect(defaultEnvironmentRegistry.environmentFor('island').name).toBe('island');
    expect(isEnvironmentName('city')).toBe(true);
    expect(isEnvironmentName('City')).toBe(false);
    expect(isEnvironmentName(undefined)).toBe(false);
  });

  it('are held to the contract', () => {
    expect(() => createEnvironmentRegistry([{ name: 'volcano' } as never])).toThrow(/name listed in .\/catalog.ts, a dimensions function, a terrainHeight function, trees/);
    expect(() => createEnvironmentRegistry([...ENVIRONMENT_ADAPTERS, ENVIRONMENT_ADAPTERS[0]])).toThrow(/Two environments/);
    expect(() => createEnvironmentRegistry([])).toThrow(/at least one/);
  });
});

describe('the environment setting', () => {
  it('takes any environment there is', () => {
    const { config, problems } = parseConfig({ world: { environment: 'island' } });
    expect(problems).toEqual([]);
    expect(config.world.environment).toBe('island');
    expect(parseConfig({ world: { environment: 'moon' } }).config.world.environment).toBe('moon');
  });

  it('reports and ignores one there is not', () => {
    const { config, problems } = parseConfig({ world: { environment: 'volcano' } });
    expect(config.world.environment).toBe('mountains');
    expect(problems).toEqual(['world.environment should be one of mountains, island, city, cloudCity, moon, wasteland']);
    expect(parseConfig({ world: { environment: 3 } }).problems).toEqual(['world.environment should be a string']);
  });
});

describe('remembering the choice', () => {
  it('is kept in storage and read back', () => {
    const storage = memoryStorage();
    expect(loadEnvironmentChoice(storage)).toBeNull();
    expect(saveEnvironmentChoice(storage, 'city')).toBe(true);
    expect(storage.items.get(ENVIRONMENT_KEY)).toBe('city');
    expect(loadEnvironmentChoice(storage)).toBe('city');
  });

  it('wins over the settings, which win over the default', () => {
    expect(startingEnvironment(memoryStorage({ [ENVIRONMENT_KEY]: 'island' }), 'city')).toBe('island');
    expect(startingEnvironment(memoryStorage(), 'city')).toBe('city');
    expect(startingEnvironment(null, 'nowhere')).toBe('mountains');
  });

  it('ignores a stored name that no longer exists, and storage that fails', () => {
    expect(startingEnvironment(memoryStorage({ [ENVIRONMENT_KEY]: 'volcano' }), 'city')).toBe('city');
    const broken = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {
        throw new Error('full');
      },
      removeItem: () => undefined,
    };
    expect(loadEnvironmentChoice(broken)).toBeNull();
    expect(saveEnvironmentChoice(broken, 'island')).toBe(false);
    expect(saveEnvironmentChoice(null, 'island')).toBe(false);
    expect(startingEnvironment(broken, 'island')).toBe('island');
  });
});

describe.each(ENVIRONMENT_NAMES)('the %s', (name) => {
  const environment = defaultEnvironmentRegistry.environmentFor(name);

  it('builds ground, clearing, paths and a boundary, and says what it is', () => {
    const world = buildWorld(cabins(5), 1, { environment: name });
    expect(world.environment).toBe(name);
    const commonParts = ['ground', 'sky', ...(name === 'cloudCity' ? [] : ['stars']), name === 'moon' || name === 'cloudCity' ? 'earth' : 'moon'];
    commonParts.push('path');
    if (name !== 'cloudCity') commonParts.push('clearing');
    for (const part of commonParts) expect(world.group.getObjectByName(part), part).toBeDefined();
    const boundary = { mountains: 'mountains', island: 'sea', city: 'buildings', cloudCity: 'buildings', moon: 'crater-rim', wasteland: 'ruins' }[name];
    expect(world.group.getObjectByName(boundary), boundary).toBeDefined();
    world.tick(0);
    world.tick(1.5);
  });

  it.each([0, 4])('frees every texture and geometry it made, with %i cabins', (count) => {
    const first = textures.length;
    const world = buildWorld(cabins(count), 1, { environment: name });
    world.searchCabin(style);
    const made = textures.slice(first) as THREE.Texture[];
    const geometries: THREE.BufferGeometry[] = [];
    world.group.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.Points) geometries.push(o.geometry);
    });
    const spies = geometries.map((g) => vi.spyOn(g, 'dispose'));
    const freed = new Set<unknown>();
    const spy = vi.spyOn(THREE.Texture.prototype, 'dispose').mockImplementation(function (this: THREE.Texture) {
      freed.add(this);
    });
    disposeWorld(world);
    spy.mockRestore();
    expect(made.length).toBeGreaterThan(0);
    expect(made.filter((texture) => !freed.has(texture))).toEqual([]);
    expect(spies.every((s) => s.mock.calls.length > 0)).toBe(true);
  });

  it.each([1, 12, 120])('keeps all %i cabins and every tree well inside its boundary', (count) => {
    setConfig(parseConfig({ world: { trees: 60 } }).config);
    const world = buildWorld(cabins(count), 1, { environment: name });
    const { dims } = world;
    expect(dims.walkRadius).toBeGreaterThan(dims.flatRadius);
    expect(dims.mountainInner).toBeGreaterThan(dims.flatRadius);
    expect(dims.mountainOuter).toBeGreaterThan(dims.walkRadius);
    for (const hut of world.huts) expect(Math.hypot(hut.placement.x, hut.placement.z) + HUT_REACH).toBeLessThan(dims.flatRadius);
    for (const tree of world.trees) expect(Math.hypot(tree.x, tree.z)).toBeLessThan(dims.walkRadius);
  });

  it('is level across the village, and has no cliffs or steps anywhere', () => {
    const dims = environment.dimensions(layoutVillage(12).radius);
    for (let a = 0; a < 24; a++) {
      const angle = (a / 24) * Math.PI * 2;
      let previous = 0;
      for (let r = 0; r < dims.mountainInner + 60; r += 0.5) {
        const h = environment.terrainHeight(Math.cos(angle) * r, Math.sin(angle) * r, dims);
        if (r <= dims.flatRadius) expect(h).toBe(0);
        expect(Math.abs(h - previous), `at ${r.toFixed(1)}m, ${angle.toFixed(2)} rad`).toBeLessThan(0.45);
        previous = h;
      }
    }
  });

  it('lays its ground at the height everything stands at', () => {
    const world = buildWorld(cabins(3), 1, { environment: name });
    const ground = world.group.getObjectByName('ground') as THREE.Mesh;
    const position = ground.geometry.getAttribute('position');
    for (let i = 0; i < position.count; i += 997) expect(position.getY(i) + ground.position.y).toBeCloseTo(world.heightAt(position.getX(i), position.getZ(i)), 4);
    const grove = world.group.getObjectByName('trees') as THREE.Group;
    for (const tree of grove.children) expect(tree.position.y).toBeCloseTo(world.heightAt(tree.position.x, tree.position.z));
  });

  it('looks the same every time', () => {
    const a = buildWorld(cabins(6), 1, { environment: name });
    const b = buildWorld(cabins(6), 2, { environment: name });
    expect(b.trees).toEqual(a.trees);
    expect(b.footprints).toEqual(a.footprints);
    expect(b.colliders).toEqual(a.colliders);
    const positions = (world: typeof a) => {
      const arrays: number[][] = [];
      world.group.traverse((o) => {
        if (o instanceof THREE.Mesh && o.name !== 'path') arrays.push(Array.from(o.geometry.getAttribute('position').array.slice(0, 60)));
      });
      return arrays;
    };
    expect(positions(b)).toEqual(positions(a));
  });

  it('stops you at its edge, however far you walk', () => {
    const world = buildWorld(cabins(4), 1, { environment: name });
    for (let a = 0; a < 16; a++) {
      const angle = (a / 16) * Math.PI * 2 + 0.1;
      let p = { x: 0.2, z: 2.1 };
      for (let step = 0; step < 4000; step++) {
        const next = { x: p.x + Math.cos(angle) * 0.3, z: p.z + Math.sin(angle) * 0.3 };
        p = clampToDisc(collideAll(next, PLAYER_RADIUS, world.colliders), world.dims.walkRadius);
      }
      expect(Math.hypot(p.x, p.z)).toBeLessThanOrEqual(world.dims.walkRadius + 1e-6);
      if (name === 'island') expect(world.heightAt(p.x, p.z)).toBeGreaterThan(SEA_LEVEL + 0.3);
      for (const box of world.footprints) expect(pushOutOfBox(p, PLAYER_RADIUS, box)).toBe(p);
    }
  });
});

/** Landscapes of every size: your own village alone, and with feeds and friends round it. */
const LANDS = {
  1: [{ key: 'home', kind: 'home' as const, title: '', count: 1 }],
  12: [
    { key: 'home', kind: 'home' as const, title: '', count: 6 },
    { key: 'feed:a', kind: 'feed' as const, title: 'A', count: 4 },
    { key: 'friend:b', kind: 'friend' as const, title: 'B', count: 2 },
  ],
  120: [
    { key: 'home', kind: 'home' as const, title: '', count: 60 },
    { key: 'feed:a', kind: 'feed' as const, title: 'A', count: 25 },
    { key: 'feed:b', kind: 'feed' as const, title: 'B', count: 20 },
    { key: 'friend:c', kind: 'friend' as const, title: 'C', count: 15 },
  ],
};

describe('the floating cloud city', () => {
  it('keeps the clean deck, cabins and walking surface on the same level', () => {
    const world = buildWorld(cabins(12), 1, { environment: 'cloudCity' });
    const scenery = world.group.getObjectByName('environment-cloudCity')!;
    const deck = scenery.getObjectByName('ground') as THREE.Mesh;
    const deckMaterial = deck.material as THREE.MeshStandardMaterial;
    const deckTop = deck.position.y;
    expect(world.huts).toHaveLength(12);
    expect(scenery.position.y).toBe(0);
    expect(world.heightAt(0, 0)).toBe(0);
    expect(deckTop).toBe(0);
    expect(deck.userData.surface).toBe('porcelain-alloy');
    expect(deckMaterial.color.getHex()).toBe(0x90afc0);
    expect(deckMaterial.map).toBeNull();
    for (const hut of world.huts) {
      expect(hut.group.position.y).toBe(deckTop);
      const bounds = new THREE.Box3().setFromObject(hut.group);
      expect(bounds.min.y).toBeGreaterThanOrEqual(deckTop - 0.02);
      expect(bounds.max.y).toBeGreaterThan(deckTop + 1);
    }
  });

  it('does not use dirt, gravel, sand or brick-paver ground textures', () => {
    const painted = paintedBy(() => buildWorld(cabins(12), 1, { environment: 'cloudCity' }));
    for (const painter of ['paintPavers', 'paintGravel', 'paintSand', 'paintGrass', 'paintCrackedEarth']) {
      expect(painted, painter).not.toContain(painter);
    }
  });

  it('uses architectural beacons instead of any trees or pine-shaped scenery', () => {
    const world = buildWorld(cabins(12), 1, { environment: 'cloudCity' });
    const scenery = world.group.getObjectByName('environment-cloudCity')!;
    expect(world.trees).toHaveLength(0);
    expect(treesFor(defaultEnvironmentRegistry.environmentFor('cloudCity'), TREE_ADAPTERS)).toEqual([]);
    expect(scenery.getObjectByName('trees')).toBeUndefined();
    expect(scenery.getObjectByName('architectural-beacons')).toBeDefined();
    expect(scenery.getObjectByName('buildings')).toBeDefined();
    const palmParts: THREE.Object3D[] = [];
    world.group.traverse((object) => {
      if (object.name.startsWith('palm-')) palmParts.push(object);
    });
    expect(palmParts).toEqual([]);
  });

  it('keeps low clouds below head height and puts several cloud layers behind the city', () => {
    const world = buildWorld(cabins(12), 1, { environment: 'cloudCity' });
    const scenery = world.group.getObjectByName('environment-cloudCity')!;
    const banks: THREE.InstancedMesh[] = [];
    scenery.traverse((object) => {
      if (object instanceof THREE.InstancedMesh && object.userData.cloudPuff === true) banks.push(object);
    });
    expect(banks.filter((bank) => bank.userData.walkArea === true)).toHaveLength(1);
    expect(banks.filter((bank) => bank.userData.walkArea !== true)).toHaveLength(3);
    const starfield = world.group.getObjectByName('starfield') as THREE.Group;
    expect(starfield.children).toHaveLength(0);
    expect(world.group.getObjectByName('earth')).toBeDefined();
  });

  it('keeps every cloud puff in the walking area below half a doorway', () => {
    const world = buildWorld(cabins(12), 1, { environment: 'cloudCity' });
    const scenery = world.group.getObjectByName('environment-cloudCity')!;
    let walkClouds = 0;
    const transform = new THREE.Matrix4();
    const position = new THREE.Vector3();
    const rotation = new THREE.Quaternion();
    const scale = new THREE.Vector3();
    scenery.traverse((object) => {
      if (!(object instanceof THREE.InstancedMesh) || object.userData.cloudPuff !== true || object.userData.walkArea !== true) return;
      for (let i = 0; i < object.count; i++) {
        object.getMatrixAt(i, transform);
        transform.decompose(position, rotation, scale);
        walkClouds++;
        expect(position.y + scale.y).toBeLessThanOrEqual(0.9 + 1e-6);
        expect(Math.hypot(position.x, position.z) - Math.max(scale.x, scale.z)).toBeGreaterThan(world.dims.walkRadius);
      }
    });
    expect(walkClouds).toBeGreaterThan(0);
  });

  it('lays out contrasting futuristic paths across the Cloud City deck', () => {
    const world = buildWorld(cabins(12), 1, { environment: 'cloudCity' });
    const scenery = world.group.getObjectByName('environment-cloudCity')!;
    const deck = scenery.getObjectByName('ground') as THREE.Mesh;
    const deckMaterial = deck.material as THREE.MeshStandardMaterial;
    expect(deckMaterial.map).toBeNull();
    expect(deckMaterial.color.getHex()).toBe(0x90afc0);
    const paths: THREE.Mesh[] = [];
    world.group.traverse((object) => {
      if (object instanceof THREE.Mesh && object.name === 'path') paths.push(object);
    });
    expect(paths.length).toBeGreaterThan(0);
    expect(paths.every((path) => path.material === paths[0].material)).toBe(true);
    expect((paths[0].material as THREE.MeshStandardMaterial).color.getHex()).toBe(0x526f83);
  });

  it('builds a separate inhabited tower skyline without cross-scene blue skybridges', () => {
    const world = buildWorld(cabins(12), 1, { environment: 'cloudCity' });
    const scenery = world.group.getObjectByName('environment-cloudCity')!;
    const towers = scenery.getObjectByName('buildings') as THREE.Group;
    const towerBodies = towers.getObjectByName('tower-bodies') as THREE.InstancedMesh;
    const towerIslands = towers.getObjectByName('tower-islands') as THREE.InstancedMesh;
    const windows = towers.getObjectByName('tower-window-bands') as THREE.InstancedMesh;
    expect(towerBodies.count).toBeGreaterThan(8);
    expect(towerIslands.count).toBe(towerBodies.count);
    expect(windows.count).toBeGreaterThan(towerBodies.count);
    const crossSceneBars: THREE.Object3D[] = [];
    towers.traverse((object) => {
      if (!(object instanceof THREE.Mesh) || object instanceof THREE.InstancedMesh) return;
      const bounds = new THREE.Box3().setFromObject(object);
      const size = bounds.getSize(new THREE.Vector3());
      if (Math.max(size.x, size.z) > 20 && size.y < 1) crossSceneBars.push(object);
    });
    expect(crossSceneBars).toEqual([]);
    expect(scenery.getObjectByName('path')).toBeUndefined();
    expect(scenery.getObjectByName('clearing')).toBeUndefined();
  });
});

describe('the size of every world', () => {
  it('follows the content: the walk ends a modest margin beyond the furthest cabin, and no less than a minimum', () => {
    expect(walkableReach(10).walkRadius).toBe(MIN_WALK_RADIUS);
    expect(walkableReach(200).walkRadius).toBe(200 + WALK_MARGIN);
    // Enough to walk round the outermost cabins, and no more: the land fits its cabins.
    expect(WALK_MARGIN).toBeGreaterThanOrEqual(10);
    expect(WALK_MARGIN).toBeLessThanOrEqual(16);
  });

  describe.each(ENVIRONMENT_NAMES)('in the %s', (name) => {
    const environment = defaultEnvironmentRegistry.environmentFor(name);

    it.each([1, 12, 120])('closes in just beyond the walk, with %i cabins', (count) => {
      const radius = layoutLand(LANDS[count as 1 | 12 | 120]).radius;
      const dims = environment.dimensions(radius);
      // The walk ends 10 to 16 metres beyond the furthest cabin, or at the minimum.
      expect(dims.walkRadius).toBeGreaterThanOrEqual(Math.max(MIN_WALK_RADIUS, radius + 10));
      // The city has its street to cross as well, between the park and the buildings.
      const street = name === 'city' ? 18 : 0;
      expect(dims.walkRadius).toBeLessThanOrEqual(Math.max(MIN_WALK_RADIUS, radius + 16) + street);
      // And the boundary begins only a few steps further on.
      expect(dims.mountainInner).toBeGreaterThan(dims.walkRadius);
      expect(dims.mountainInner - dims.walkRadius).toBeLessThanOrEqual(BOUNDARY_GAP + 1.5);
      expect(dims.mountainOuter).toBeGreaterThan(dims.mountainInner + 150);
    });

    it('keeps the boundary inside the sky, and the sky inside what the camera sees', () => {
      const world = buildWorld(cabins(12), 1, { environment: name, clusters: LANDS[12] });
      const sky = world.group.getObjectByName('dome') as THREE.Mesh;
      sky.geometry.computeBoundingSphere();
      const skyReach = sky.geometry.boundingSphere!.radius;
      // The camera's far plane is twice the boundary's outer edge (app.ts).
      expect(skyReach).toBeLessThan(world.dims.mountainOuter * 2);
      const scenery = world.group.getObjectByName(`environment-${name}`)!;
      scenery.traverse((o) => {
        if (!(o instanceof THREE.Mesh) || o.name === 'ground') return;
        o.geometry.computeBoundingSphere();
        const reach = o.geometry.boundingSphere!.center.length() + o.geometry.boundingSphere!.radius;
        expect(reach, o.name).toBeLessThan(skyReach * 1.05);
      });
    });

    it.each([1, 12, 120])('stops anyone walking out from the middle at the limit, every way, with %i cabins', (count) => {
      setConfig(parseConfig({ world: { trees: 60 } }).config);
      const spec = LANDS[count as 1 | 12 | 120];
      const world = buildWorld(cabins(count), 1, { environment: name, clusters: spec });
      const limit = world.dims.walkRadius;
      let reached = 0;
      const directions = 48;
      for (let a = 0; a < directions; a++) {
        const angle = (a / directions) * Math.PI * 2 + 0.05;
        let p = { x: 0.6, z: 0.6 };
        for (let step = 0; step < 3000; step++) {
          const next = { x: p.x + Math.cos(angle) * 0.3, z: p.z + Math.sin(angle) * 0.3 };
          p = clampToDisc(collideAll(next, PLAYER_RADIUS, world.colliders), limit);
        }
        const r = Math.hypot(p.x, p.z);
        expect(r).toBeLessThanOrEqual(limit + 1e-6);
        if (r > limit - 1e-3) reached++;
        for (const box of world.footprints) expect(pushOutOfBox(p, PLAYER_RADIUS, box)).toBe(p);
      }
      // Sliding round cabins and trees, nearly every way gets all the way out: the limit is a smooth circle.
      expect(reached).toBeGreaterThanOrEqual(directions * 0.85);
      // Along the limit itself nothing gets in the way.
      for (let a = 0; a < 720; a++) {
        const angle = (a / 720) * Math.PI * 2;
        const p = { x: Math.cos(angle) * limit, z: Math.sin(angle) * limit };
        expect(collideAll(p, PLAYER_RADIUS, world.colliders)).toEqual(p);
      }
    });

    it.each([1, 12, 120])('keeps every cabin of every village inside the limit, its doorstep in reach, with %i cabins', (count) => {
      const world = buildWorld(cabins(count), 1, { environment: name, clusters: LANDS[count as 1 | 12 | 120] });
      const limit = world.dims.walkRadius;
      expect(world.village.huts).toHaveLength(count);
      for (const hut of world.village.huts) {
        expect(Math.hypot(hut.x, hut.z) + HUT_REACH).toBeLessThan(limit - 10);
        const step = hut.doorstep;
        expect(Math.hypot(step.x, step.z) + PLAYER_RADIUS).toBeLessThan(limit);
        expect(collideAll(step, PLAYER_RADIUS, world.colliders), `doorstep of ${hut.index}`).toEqual(step);
      }
    });

    it('stays cheap to draw: a few meshes, modest triangle counts, with 120 cabins', () => {
      const world = buildWorld(cabins(120), 1, { environment: name, clusters: LANDS[120] });
      const scenery = world.group.getObjectByName(`environment-${name}`)!;
      let triangles = 0;
      let meshes = 0;
      scenery.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        meshes++;
        const g = o.geometry;
        triangles += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
      });
      expect(meshes).toBeLessThan(22);
      expect(triangles).toBeLessThan(200_000);
    });
  });
});

describe('the moon', () => {
  const moon = defaultEnvironmentRegistry.environmentFor('moon');

  it('is grey dust with trodden tracks, and nothing grows', () => {
    setConfig(parseConfig({ world: { trees: 80 } }).config);
    const painted = paintedBy(() => buildWorld(cabins(6), 1, { environment: 'moon' }));
    expect(painted).toContain('paintRegolith');
    expect(painted).toContain('paintDust');
    expect(painted).not.toContain('paintGrass');
    expect(painted).not.toContain('paintSand');
    const world = buildWorld(cabins(6), 1, { environment: 'moon' });
    expect(world.trees).toEqual([]);
    expect(treesFor(moon, TREE_ADAPTERS)).toEqual([]);
    expect(world.group.getObjectByName('boulders')).toBeDefined();
    expect(meshesNamed(world, ['grass', 'lawn', 'sea', 'mountains'])).toEqual([]);
  });

  it('is pocked with craters beyond the village, the same every time, and level within it', () => {
    const dims = moon.dimensions(layoutVillage(12).radius);
    const craters = cratersFor(dims);
    expect(craters.length).toBeGreaterThan(10);
    expect(cratersFor(moon.dimensions(layoutVillage(12).radius))).toEqual(craters);
    for (const crater of craters) expect(Math.hypot(crater.x, crater.z)).toBeGreaterThan(dims.flatRadius);
    // Somewhere beyond the village the ground dips into a crater's bowl.
    const deepest = Math.min(...craters.filter((c) => Math.hypot(c.x, c.z) < dims.mountainInner).map((c) => moon.terrainHeight(c.x, c.z, dims) - moon.terrainHeight(c.x + c.radius * 1.05, c.z, dims)));
    expect(deepest).toBeLessThan(-0.2);
  });

  it('hangs the Earth in a black sky in place of the moon, still, with brighter stars and no shooting stars', () => {
    const world = buildWorld(cabins(4), 1, { environment: 'moon' });
    expect(world.group.getObjectByName('moon')).toBeUndefined();
    const earth = world.group.getObjectByName('earth')!;
    const at = earth.position.clone();
    expect(at.clone().normalize().angleTo(EARTH_DIRECTION)).toBeLessThan(1e-6);
    expect(at.y).toBeGreaterThan(0);
    for (let t = 0; t < 600; t += 0.4) world.tick(t);
    expect(earth.position.distanceTo(at)).toBeLessThan(1e-6);
    expect(world.shootingStar.count).toBe(0);
    expect(moon.sky).toMatchObject({ body: 'earth', shootingStars: false });
    expect(moon.sky!.starBrightness).toBeGreaterThan(1);
    // Elsewhere the shooting stars still come.
    const valley = buildWorld(cabins(4), 1, { environment: 'mountains' });
    for (let t = 0; t < 120; t += 0.4) valley.tick(t);
    expect(valley.shootingStar.count).toBeGreaterThan(0);
  });

  it('is lit by a low sun from the side', () => {
    expect(moon.lighting.direction).toBeDefined();
    const [x, y, z] = moon.lighting.direction!;
    expect(y / Math.hypot(x, y, z)).toBeLessThan(0.5);
    const world = buildWorld(cabins(2), 1, { environment: 'moon' });
    const lights: THREE.DirectionalLight[] = [];
    world.group.traverse((o) => {
      if (o instanceof THREE.DirectionalLight) lights.push(o);
    });
    expect(lights[0].position.toArray()).toEqual([x, y, z]);
  });

  it('keeps its boulders clear of the end of the walk, and walks you round those inside it', () => {
    for (const count of [1, 12, 120]) {
      const world = buildWorld(cabins(count), 1, { environment: 'moon' });
      const boulders = world.colliders.filter((c) => Math.hypot(c.x, c.z) > world.dims.flatRadius);
      for (const box of boulders) expect(Math.hypot(box.x, box.z) + Math.hypot(box.halfWidth, box.halfDepth) + PLAYER_RADIUS).toBeLessThan(world.dims.walkRadius);
    }
  });
});

describe('the wasteland', () => {
  const wasteland = defaultEnvironmentRegistry.environmentFor('wasteland');

  it('is cracked earth with broken tarmac paths and ruined facades, and no grass, sand or sea', () => {
    setConfig(parseConfig({ world: { trees: 80 } }).config);
    const painted = paintedBy(() => buildWorld(cabins(6), 1, { environment: 'wasteland' }));
    for (const painter of ['paintCrackedEarth', 'paintBrokenTarmac', 'paintRuinFacade']) expect(painted).toContain(painter);
    for (const painter of ['paintGrass', 'paintSand', 'paintPaving', 'paintRegolith', 'paintWaves']) expect(painted).not.toContain(painter);
    const world = buildWorld(cabins(6), 1, { environment: 'wasteland' });
    for (const part of ['ruins', 'rebar', 'wreckage', 'skyline', 'haze', 'fire-flames', 'fire-cores', 'fire-light', 'fire-halo']) expect(world.group.getObjectByName(part), part).toBeDefined();
    expect(meshesNamed(world, ['grass', 'lawn', 'sea', 'mountains', 'dune-grass'])).toEqual([]);
  });

  it('grows only dead trees and scrub', () => {
    setConfig(parseConfig({ world: { trees: 80 } }).config);
    expect(treesFor(wasteland, TREE_ADAPTERS).map((t) => t.style).sort()).toEqual(['bare', 'scrub', 'stump']);
    const world = buildWorld(cabins(6), 1, { environment: 'wasteland' });
    expect(world.trees.length).toBeGreaterThan(0);
    for (const tree of world.trees) expect(['bare', 'stump', 'scrub']).toContain(tree.style);
    // And the new styles stay in the wasteland.
    for (const name of ['mountains', 'island', 'city', 'moon'] as const) {
      const styles = treesFor(defaultEnvironmentRegistry.environmentFor(name), TREE_ADAPTERS).map((t) => t.style);
      expect(styles).not.toContain('stump');
      expect(styles).not.toContain('scrub');
    }
  });

  it('rings the village with ruins beyond the walk, the same every time, out of reach', () => {
    for (const count of [1, 12, 120]) {
      const world = buildWorld(cabins(count), 1, { environment: 'wasteland' });
      const ruins = planRuins(world.dims);
      expect(ruins.length).toBeGreaterThan(30);
      expect(planRuins(wasteland.dimensions(layoutVillage(count).radius))).toEqual(ruins);
      for (const ruin of ruins) {
        // Every corner of every ruin stands beyond the boundary's start.
        const reach = Math.hypot(ruin.halfWidth, ruin.halfDepth);
        expect(Math.hypot(ruin.x, ruin.z) - reach).toBeGreaterThan(world.dims.walkRadius + PLAYER_RADIUS);
      }
      expect(world.footprints.length).toBeGreaterThanOrEqual(ruins.length);
      for (const box of world.footprints) expect(Math.hypot(box.x, box.z) - Math.hypot(box.halfWidth, box.halfDepth)).toBeGreaterThan(world.dims.walkRadius + PLAYER_RADIUS);
      // Debris within the walk is walked round, and none stands near its end.
      const debris = world.colliders.filter((c) => Math.hypot(c.x, c.z) > world.dims.flatRadius);
      for (const box of debris) expect(Math.hypot(box.x, box.z) + Math.hypot(box.halfWidth, box.halfDepth) + PLAYER_RADIUS).toBeLessThan(world.dims.walkRadius);
    }
  });

  it('burns fires in drums among the cabins and out in the ruins, which flicker and can be walked round', () => {
    const world = buildWorld(cabins(12), 1, { environment: 'wasteland', clusters: LANDS[12] });
    const fires = placeFires(world.dims, world.village, planRuins(world.dims), world.heightAt);
    const near = fires.filter((f) => Math.hypot(f.x, f.z) < world.dims.walkRadius);
    expect(near.length).toBeGreaterThanOrEqual(3);
    expect(fires.length - near.length).toBeGreaterThanOrEqual(6);
    for (const fire of near) {
      expect(world.colliders.some((c) => c.x === fire.x && c.z === fire.z)).toBe(true);
      // Off every path and clear of every cabin.
      for (const hut of world.village.huts) expect(Math.hypot(hut.x - fire.x, hut.z - fire.z)).toBeGreaterThan(HUT_REACH + 1);
      for (const edge of world.village.paths) for (const p of edge.points) expect(Math.hypot(p.x - fire.x, p.z - fire.z)).toBeGreaterThan(1.4);
    }
    const flames = world.group.getObjectByName('fire-flames') as THREE.InstancedMesh;
    expect(flames.count).toBe(fires.length);
    const before = new THREE.Matrix4();
    flames.getMatrixAt(0, before);
    world.tick(0.37);
    const after = new THREE.Matrix4();
    flames.getMatrixAt(0, after);
    expect(after.equals(before)).toBe(false);
    const flame = new THREE.Vector3().setFromMatrixPosition(after);
    expect(flame.x).toBeCloseTo(fires[0].x, 4);
    expect(flame.z).toBeCloseTo(fires[0].z, 4);
    expect(flame.y).toBeGreaterThan(fires[0].y);
  });

  it('frees its instanced flames', () => {
    const world = buildWorld(cabins(3), 1, { environment: 'wasteland' });
    const flames = world.group.getObjectByName('fire-flames') as THREE.InstancedMesh;
    const spy = vi.spyOn(flames, 'dispose');
    disposeWorld(world);
    expect(spy).toHaveBeenCalled();
  });

  it('has a smoky sky: dim stars, a tinted moon, and shooting stars still', () => {
    expect(wasteland.sky!.starBrightness).toBeLessThan(1);
    const world = buildWorld(cabins(3), 1, { environment: 'wasteland' });
    const moon = world.group.getObjectByName('moon') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
    expect(moon.material.color.getHex()).toBe(wasteland.sky!.moonTint);
    expect(wasteland.sky!.shootingStars).not.toBe(false);
    // Elsewhere the moon keeps its own colour.
    const valley = buildWorld(cabins(3), 1, { environment: 'mountains' });
    expect((valley.group.getObjectByName('moon') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.color.getHex()).toBe(0xffffff);
  });
});

describe('the mountain valley', () => {
  it('is as it always was', () => {
    const world = buildWorld(cabins(5), 1);
    expect(world.environment).toBe('mountains');
    expect(world.dims).toEqual(worldDimensions(layoutVillage(5).radius));
    expect(world.heightAt(150, 40)).toBe(terrainHeight(150, 40, world.dims));
    expect(world.footprints).toEqual([]);
    const styles = new Set(world.trees.map((t) => t.style));
    for (const foreign of ['lime', 'poplar', 'bush']) expect(styles.has(foreign)).toBe(false);
  });
});

describe('the island', () => {
  const island = defaultEnvironmentRegistry.environmentFor('island');

  it.each([1, 120])('is dry within reach and under water beyond the shore, with %i cabins', (count) => {
    const dims = island.dimensions(layoutVillage(count).radius);
    for (let a = 0; a < 360; a++) {
      const angle = (a / 360) * Math.PI * 2;
      const at = (r: number) => island.terrainHeight(Math.cos(angle) * r, Math.sin(angle) * r, dims);
      expect(at(dims.walkRadius + PLAYER_RADIUS)).toBeGreaterThan(SEA_LEVEL);
      // The sea is all round, close beyond the furthest anyone can walk, and on out from there.
      const shore = shoreAt(Math.cos(angle), Math.sin(angle), dims);
      expect(shore - dims.walkRadius).toBeLessThan(6 + 2 * SHORE_WANDER + 0.01);
      for (const beyond of [25, 60, 200]) expect(at(shore + beyond)).toBeLessThan(SEA_LEVEL - 1);
    }
  });

  it('is sand underfoot everywhere, with no grass in the middle', () => {
    const painted = paintedBy(() => buildWorld(cabins(6), 1, { environment: 'island' }));
    expect(painted).toContain('paintSand');
    expect(painted).not.toContain('paintGrass');
    const world = buildWorld(cabins(6), 1, { environment: 'island' });
    expect(meshesNamed(world, ['grass', 'lawn'])).toEqual([]);
  });

  it('lays its sand under every village, out past the furthest walk', () => {
    const world = buildWorld(cabins(15), 1, { environment: 'island', clusters: VILLAGES });
    const ground = world.group.getObjectByName('ground') as THREE.Mesh;
    ground.geometry.computeBoundingBox();
    const box = ground.geometry.boundingBox!;
    for (const edge of [box.max.x, box.max.z, -box.min.x, -box.min.z]) expect(edge).toBeGreaterThan(world.dims.walkRadius);
    // Varied, gently: no two far-apart stretches quite the same colour, none far off the rest.
    const colour = ground.geometry.getAttribute('color');
    const reds = Array.from({ length: colour.count }, (_, i) => colour.getX(i));
    expect(Math.max(...reds) - Math.min(...reds)).toBeGreaterThan(0.1);
    expect(Math.max(...reds) - Math.min(...reds)).toBeLessThan(0.6);
  });

  it('keeps its boardwalks darker than the sand they cross', () => {
    const world = buildWorld(cabins(4), 1, { environment: 'island' });
    const ground = (world.group.getObjectByName('ground') as THREE.Mesh).material as THREE.MeshLambertMaterial;
    const deck = (world.group.getObjectByName('clearing') as THREE.Mesh).material as THREE.MeshLambertMaterial;
    expect(deck.color.getHSL({ h: 0, s: 0, l: 0 }).l).toBeLessThan(ground.color.getHSL({ h: 0, s: 0, l: 0 }).l - 0.3);
  });

  it('grows palms and sea grape, and nothing from the mountains', () => {
    setConfig(parseConfig({ world: { trees: 80 } }).config);
    expect(new Set(buildWorld(cabins(8), 1, { environment: 'island' }).trees.map((t) => t.style))).toEqual(new Set(['palm', 'bush']));
  });

  it('turns the moon glade toward the moon, and hides it once the moon has set', () => {
    const world = buildWorld(cabins(2), 1, { environment: 'island' });
    const glade = world.group.getObjectByName('moon-glade')!;
    const moon = world.group.getObjectByName('moon')!;
    world.tick(0);
    const toward = new THREE.Vector3(1, 0, 0).applyQuaternion(glade.quaternion);
    expect(toward.x * moon.position.x + toward.z * moon.position.z).toBeGreaterThan(0);
    expect(toward.x * moon.position.z - toward.z * moon.position.x).toBeCloseTo(0, 1);
    expect(glade.visible).toBe(moon.position.y > 0);
  });
});

describe('the city park', () => {
  const city = defaultEnvironmentRegistry.environmentFor('city');

  it.each([1, 12, 120])('rings %i cabins with buildings of many heights, out of reach', (count) => {
    const dims = city.dimensions(layoutVillage(count).radius);
    const buildings = planBuildings(dims);
    expect(buildings.length).toBeGreaterThan(40);
    expect(new Set(buildings.map((b) => Math.round(b.height / 10))).size).toBeGreaterThan(4);
    // Round the whole circle, nobody standing at the edge touches a building.
    for (let a = 0; a < 720; a++) {
      const angle = (a / 720) * Math.PI * 2;
      const p = { x: Math.cos(angle) * dims.walkRadius, z: Math.sin(angle) * dims.walkRadius };
      for (const box of buildings) expect(pushOutOfBox(p, PLAYER_RADIUS, box)).toBe(p);
    }
    // And the first row leaves no wide gap to see out through to nothing.
    const front = buildings.filter((b) => Math.hypot(b.x, b.z) < dims.mountainInner + 12).map((b) => Math.atan2(b.z, b.x)).sort((x, y) => x - y);
    const gaps = front.map((angle, i) => (i ? angle - front[i - 1] : angle + Math.PI * 2 - front[front.length - 1]));
    expect(Math.max(...gaps) * dims.mountainInner).toBeLessThan(45);
  });

  it('is paved underfoot everywhere, with brick walks and no lawn', () => {
    const painted = paintedBy(() => buildWorld(cabins(6), 1, { environment: 'city' }));
    expect(painted).toContain('paintPaving');
    expect(painted).toContain('paintPavers');
    expect(painted).not.toContain('paintGrass');
    expect(painted).not.toContain('paintGravel');
    const world = buildWorld(cabins(6), 1, { environment: 'city' });
    expect(meshesNamed(world, ['grass', 'lawn'])).toEqual([]);
    expect(world.group.getObjectByName('square')).toBeDefined();
  });

  it('paves its square out to the kerb, round every village', () => {
    const world = buildWorld(cabins(15), 1, { environment: 'city', clusters: VILLAGES });
    const square = world.group.getObjectByName('square') as THREE.Mesh;
    square.geometry.computeBoundingSphere();
    const reach = square.geometry.boundingSphere!.radius;
    expect(reach).toBeGreaterThan(world.dims.flatRadius);
    for (const cluster of world.land.clusters) expect(Math.hypot(cluster.centre.x, cluster.centre.z) + 10).toBeLessThan(reach);
    // The pavement beyond the kerb runs on under the buildings.
    const ground = world.group.getObjectByName('ground') as THREE.Mesh;
    ground.geometry.computeBoundingBox();
    expect(ground.geometry.boundingBox!.max.x).toBeGreaterThan(world.dims.mountainOuter);
  });

  it('lays its walks with the same bricks everywhere, every clearing too', () => {
    const world = buildWorld(cabins(15), 1, { environment: 'city', clusters: VILLAGES });
    const walks = meshesNamed(world, ['path', 'clearing', 'clearing-feed:a', 'clearing-feed:b']);
    expect(walks.length).toBeGreaterThan(10);
    expect(new Set(walks.map((m) => m.material)).size).toBe(1);
    const material = walks[0].material as THREE.MeshLambertMaterial;
    // Laid out across the world rather than along each walk, so the shader sets where the bricks fall.
    expect(material.customProgramCacheKey()).toMatch(/world-planar/);
    const shader = { vertexShader: '#include <project_vertex>', fragmentShader: '', uniforms: {} } as unknown as THREE.WebGLProgramParametersWithUniforms;
    material.onBeforeCompile(shader, undefined as never);
    expect(shader.vertexShader).toMatch(/vMapUv = \(modelMatrix \* vec4\(transformed, 1\.0\)\)\.xz/);
  });

  it('is the same city every time', () => {
    const dims = city.dimensions(40);
    expect(planBuildings(dims)).toEqual(planBuildings(dims));
  });

  it('has lamps to walk round, and park trees', () => {
    setConfig(parseConfig({ world: { trees: 80 } }).config);
    const world = buildWorld(cabins(8), 1, { environment: 'city' });
    const lamps = world.colliders.filter((c) => c.halfWidth === 0.15);
    expect(lamps.length).toBeGreaterThan(10);
    for (const lamp of lamps) expect(Math.hypot(lamp.x, lamp.z)).toBeLessThan(world.dims.walkRadius);
    const styles = new Set(world.trees.map((t) => t.style));
    expect([...styles].every((s) => ['lime', 'poplar', 'oak', 'birch'].includes(s))).toBe(true);
    expect(styles.has('lime')).toBe(true);
  });

  it('stays cheap to draw: a few meshes, modest triangle counts', () => {
    const world = buildWorld(cabins(120), 1, { environment: 'city' });
    const scenery = world.group.getObjectByName('environment-city')!;
    let triangles = 0;
    let meshes = 0;
    scenery.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      meshes++;
      const g = o.geometry;
      triangles += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    });
    expect(meshes).toBeLessThan(16);
    expect(triangles).toBeLessThan(80_000);
  });
});

describe('tree styles by environment', () => {
  it('keeps a style with habitats to them, and plants the rest wherever every style is taken', () => {
    const mountains = defaultEnvironmentRegistry.environmentFor('mountains');
    const city = defaultEnvironmentRegistry.environmentFor('city');
    const willow = { ...TREE_ADAPTERS[0], style: 'willow', habitats: ['mountains'] };
    const cactus = { ...TREE_ADAPTERS[0], style: 'cactus', habitats: ['desert'] };
    const styles = treesFor(mountains, createTreeRegistry([...TREE_ADAPTERS, willow, cactus]).styles).map((t) => t.style);
    expect(styles).toContain('willow');
    expect(styles).not.toContain('cactus');
    expect(styles).not.toContain('lime');
    expect(treesFor(city, TREE_ADAPTERS).map((t) => t.style).sort()).toEqual(['birch', 'lime', 'oak', 'poplar']);
    expect(treesFor(city, TREE_ADAPTERS).find((t) => t.style === 'lime')!.weight).toBe(4);
  });

  it('checks habitats are a list of names', () => {
    expect(() => createTreeRegistry([{ ...TREE_ADAPTERS[0], habitats: 'city' as never }])).toThrow(/habitats/);
  });
});

describe('a rebuilt world in another environment', () => {
  it('carries the sky on from where it was', () => {
    const world = buildWorld(cabins(3), 9, { environment: 'mountains' });
    world.tick(0);
    world.tick(0.4);
    world.tick(0.8);
    const moon = world.group.getObjectByName('moon')!.position.clone();
    disposeWorld(world);
    const rebuilt = buildWorld(cabins(3), 9, { environment: 'city', skyTime: world.skyTime });
    expect(rebuilt.skyTime).toBeCloseTo(0.8);
    expect(rebuilt.group.getObjectByName('moon')!.position.angleTo(moon)).toBeLessThan(1e-6);
  });
});

describe('brick pavers', () => {
  it('lay two bricks to a cell, turned alternately, in warm reds, the same every time', () => {
    const a = recordingContext();
    painters.paintPavers(a, 128, 10, 4);
    const bricks = a.calls.filter((c) => c.op === 'fillRect').slice(1, 1 + 4 * 4 * 2);
    expect(bricks).toHaveLength(32);
    // The first cell's bricks lie across it, the next cell's along it.
    expect(bricks[0].args.slice(2)).toEqual([expect.closeTo(31), expect.closeTo(15)]);
    expect(bricks[2].args.slice(2)).toEqual([expect.closeTo(15), expect.closeTo(31)]);
    for (const brick of bricks) {
      const [r, g, b] = /rgb\((\d+) (\d+) (\d+)\)/.exec(String(brick.fillStyle))!.slice(1).map(Number);
      expect(r).toBeGreaterThan(g + 30);
      expect(g).toBeGreaterThanOrEqual(b);
    }
    const b = recordingContext();
    painters.paintPavers(b, 128, 10, 4);
    expect(b.calls).toEqual(a.calls);
  });
});
