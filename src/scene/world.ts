/** The outdoor scene: land, mountains, sky, paths and a cabin for every bookmark. */
import * as THREE from 'three';
import type { Collider } from '../app/collision';
import { DEFAULT_TREE_DENSITY, treeCountFor, type TreeDensity } from '../layout/treeDensity';
import { layoutLand, type ClusterSpec, type LandPlan, type VillageLayout } from '../layout/clusters';
import { HUT_DEPTH, HUT_WIDTH, PODIUM, SEARCH_CABIN, SEARCH_PATH, type HutPlacement, type VillagePlan, type WorldDimensions } from '../layout/village';
import { hashString, mulberry32 } from '../util/random';
import { buildHut, type Hut } from './cabins/build';
import { createCabinParts, type CabinParts } from './cabins/parts';
import { defaultCabinRegistry, type CabinRegistry } from './cabins/registry';
import type { DoorStyle } from './door';
import { assembleTree, createTreeMaterials } from './trees/parts';
import { defaultTreeRegistry, type TreeRegistry } from './trees/registry';
import { placeTrees, type TreeSpot } from '../layout/trees';
import { config } from '../config';
import { buildRibbon, buildSky, NIGHT_SKY, skyRadius } from './landscape';
import type { EnvironmentName } from './environments/catalog';
import type { EnvironmentScene } from './environments/contract';
import { defaultEnvironmentRegistry, treesFor, type EnvironmentRegistry } from './environments/registry';
import { createPodium, type Podium } from './podium';
import { createEarth, createMoon, MOON_SPEEDUP, MoonCourse, placeMoon, ShootingStar, SKY_POLE } from './sky';
import { buildSigns, type SignTarget } from './signposts';
import { loadImage } from './canvas';
import { createWildlife, type CreatureInfo, type Perch } from './wildlife/wildlife';
import type { WildlifeRegistry } from './wildlife/registry';

const PATH_WIDTH = 1.5;

export type { Hut } from './cabins/build';

export interface World {
  group: THREE.Group;
  huts: Hut[];
  colliders: Collider[];
  dims: WorldDimensions;
  /** Every cabin and path, of every village. */
  village: VillagePlan;
  /** Your village and the others round it: feeds, and friends' shared links. */
  land: LandPlan;
  /** Signs that take you to another village, or home, when opened. */
  signs: SignTarget[];
  podium: Podium;
  /** Where each tree stands, and in what style. */
  trees: TreeSpot[];
  /** What the village stands in. */
  environment: EnvironmentName;
  /** Where the environment's boundary buildings and the like stand, if it has any. */
  footprints: readonly Collider[];
  /** The ground's height, which is the environment's. */
  heightAt(x: number, z: number): number;
  shootingStar: ShootingStar;
  /**
   * Moves what moves by itself, given the time in seconds. Tests that compare pictures keep the
   * sky still and the shooting stars away.
   */
  tick(seconds: number, options?: { shootingStars?: boolean; skyTurns?: boolean; player?: { x: number; z: number } }): void;
  /** The creatures about the place, where they are and what they're doing. Not things to bump into, or to point at. */
  readonly wildlife: readonly CreatureInfo[];
  /** How long the sky has been turning, to pick it up where it was in a rebuilt world. */
  readonly skyTime: number;
  /**
   * Takes a cabin away, for a site that refuses us: out of sight, and nothing left to bump into.
   * Its plot stays empty, so no other cabin moves. The path to it goes too, unless another cabin's
   * path carries on from its plot.
   */
  hideHut(index: number): void;
  readonly hiddenHuts: ReadonlySet<number>;
  /** Puts up the cabin holding search results, the first time it's needed. */
  searchCabin(style: DoorStyle): Hut;
  existingSearchCabin(): Hut | null;
  /** Puts a picture beside another village's floating name: a feed's site's logo, a friend's own picture. */
  setVillageLogo(key: string, src: string, background?: string): void;
}

/** A flame's size from moment to moment: restless, without any two being in step. */
export function flameFlicker(seconds: number, phase: number): { width: number; height: number } {
  const t = seconds * 11 + phase;
  return { width: 1 + 0.12 * Math.sin(t * 1.7 + 1), height: 1 + 0.2 * Math.sin(t) + 0.12 * Math.sin(t * 2.3 + 2) };
}

export function hutCollider(placement: HutPlacement): Collider {
  return {
    x: placement.x,
    z: placement.z,
    halfWidth: HUT_WIDTH / 2,
    halfDepth: HUT_DEPTH / 2,
    rotationY: placement.rotationY,
  };
}

/** How many trees are looked at for somewhere to perch. */
const MOST_PERCHES = 16;

/** The tops of some of the trees, straight above their trunks, for a bird to sit on. */
function treeTops(grove: THREE.Group, walkRadius: number): Perch[] {
  const ray = new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0));
  const trees = grove.children.filter((tree) => Math.hypot(tree.position.x, tree.position.z) < walkRadius - 3);
  const step = Math.max(1, trees.length / MOST_PERCHES);
  const perches: Perch[] = [];
  for (let i = 0; i < trees.length && perches.length < MOST_PERCHES; i += step) {
    const tree = trees[Math.floor(i)];
    tree.updateMatrixWorld(true);
    ray.ray.origin.set(tree.position.x, tree.position.y + 100, tree.position.z);
    const hit = ray.intersectObject(tree, true)[0];
    if (hit) perches.push({ x: tree.position.x, y: hit.point.y, z: tree.position.z });
  }
  return perches;
}

/** What a world made once for all its cabins, which may be on none of them: with no bookmarks, or no cabin in stripes. */
const sharedParts = new WeakMap<World, CabinParts>();
const environments = new WeakMap<World, EnvironmentScene>();

/** Frees everything a world holds on the GPU, for when it's rebuilt with different cabins. */
export function disposeWorld(world: World): void {
  world.huts.forEach((hut) => hut.door.dispose());
  world.existingSearchCabin()?.door.dispose();
  environments.get(world)?.dispose?.();
  sharedParts.get(world)?.dispose();
  world.group.traverse((child) => {
    if (child instanceof THREE.Sprite) {
      child.material.map?.dispose();
      child.material.dispose();
      return;
    }
    if (!(child instanceof THREE.Mesh || child instanceof THREE.Points)) return;
    child.geometry.dispose();
    // Some meshes, a cabin's roof among them, have a material for each kind of face.
    for (const material of ([] as (THREE.Material & { map?: THREE.Texture | null })[]).concat(child.material)) {
      material.map?.dispose();
      material.dispose();
    }
  });
}

export interface WorldOptions {
  /** The cabin styles to build in. */
  cabins?: CabinRegistry;
  /** The tree styles to plant. How many trees, and where, come from the settings. */
  trees?: TreeRegistry;
  /** Where the sky has turned to, from a world this one replaces. */
  skyTime?: number;
  /** What the village stands in: a mountain valley unless given. */
  environment?: string;
  environments?: EnvironmentRegistry;
  /**
   * The villages, in order, whose counts add up to the styles given: your own first. Without
   * them, every cabin is yours.
   */
  clusters?: ClusterSpec[];
  /** How each village's cabins stand: scattered, unless given. */
  layout?: VillageLayout;
  /** How thickly trees grow: from 0, none, to 4, dense. The middle step unless given. */
  treeDensity?: TreeDensity;
  /** The creature styles that may live here. Which do, and how many, come from the environment and the settings. */
  wildlife?: WildlifeRegistry;
  /** How many creatures, in place of the `world.wildlife` setting. */
  wildlifeCount?: number;
}

/**
 * What a cabin's finishes are chosen from: its bookmark's name, as the world is built (before its
 * site is known), so that it keeps its look from one visit to the next however the cabins move round.
 */
export function cabinSeed(style: DoorStyle, index: number): number {
  return style.title ? hashString(style.title) : index + 1;
}
const SEARCH_SEED = 0x5ea4c4;

/** Each other village's clearing, as the paths are made. */
const CLEARING_RADIUS = 3;

/** However long between frames, the sky only moves on this far, so a hidden tab doesn't jump it. */
const MAX_SKY_STEP_S = 0.5;

/**
 * Builds everything outdoors. `styles` gives each cabin's initial door, before its site loads.
 * `skySeed` keeps the same stars when the world is rebuilt during a visit.
 */
export function buildWorld(styles: DoorStyle[], skySeed = Math.floor(Math.random() * 2 ** 32), options: WorldOptions = {}): World {
  const cabins = options.cabins ?? defaultCabinRegistry;
  const treeStyles = options.trees ?? defaultTreeRegistry;
  const environment = (options.environments ?? defaultEnvironmentRegistry).environmentFor(options.environment ?? 'mountains');
  const clusters = options.clusters?.length ? options.clusters : [{ key: 'home', kind: 'home' as const, title: '', count: styles.length }];
  if (clusters.reduce((sum, cluster) => sum + cluster.count, 0) !== styles.length) throw new Error('The villages hold a different number of cabins from the styles given');
  const land = layoutLand(clusters, options.layout);
  const village: VillagePlan = { huts: land.huts, paths: land.paths, radius: land.radius, clearings: land.clearings };
  const dims = environment.dimensions(village.radius);
  const heightAt = (x: number, z: number) => environment.terrainHeight(x, z, dims);
  const group = new THREE.Group();
  group.name = 'world';
  group.userData.environment = environment.name;

  const scenery = environment.build({ dims, village, heightAt });
  group.add(scenery.group);
  const { pathMaterial } = scenery;

  const sky = buildSky(dims, undefined, mulberry32(skySeed), environment.sky ?? NIGHT_SKY);
  group.add(sky);
  const starfield = sky.getObjectByName('starfield') as THREE.Group;
  const radius = skyRadius(dims);
  // From the moon it's the Earth that hangs in the sky, and it stays where it is.
  const seesEarth = environment.sky?.body === 'earth';
  const moon = seesEarth ? createEarth(radius) : createMoon(radius);
  if (environment.sky?.moonTint !== undefined) (moon.material as THREE.MeshBasicMaterial).color.setHex(environment.sky.moonTint);
  group.add(moon);
  const shootingStarsHere = environment.sky?.shootingStars !== false;
  const turnMinutes = config().world.skyTurnMinutes;
  const starSpeed = turnMinutes > 0 ? (Math.PI * 2) / (turnMinutes * 60) : 0;
  const moonCourse = new MoonCourse(mulberry32(skySeed + 2), starSpeed * MOON_SPEEDUP);
  let skyTime = options.skyTime ?? 0;
  let lastSeconds: number | null = null;
  const placeSky = () => {
    // Negative, so that seen from the ground they wheel anticlockwise round the pole, rising in the east.
    starfield.quaternion.setFromAxisAngle(SKY_POLE, -starSpeed * skyTime);
    if (!seesEarth) placeMoon(moon, moonCourse.directionAt(skyTime), radius);
  };
  placeSky();
  const shootingStar = new ShootingStar(radius, mulberry32(skySeed + 1));
  group.add(shootingStar.mesh);

  // The path that leads to each cabin, by the cabin it leads to.
  const pathTo = new Map<number, THREE.Mesh>();
  if (environment.villagePaths !== false) {
    for (const edge of village.paths) {
      const path = new THREE.Mesh(buildRibbon(edge.points, PATH_WIDTH, heightAt), pathMaterial);
      path.name = 'path';
      group.add(path);
      pathTo.set(edge.to, path);
    }
  }

  // The other villages' clearings, and the signs that name them and point the way.
  if (environment.villagePaths !== false) for (const cluster of land.clusters.slice(1)) {
    // Its texture at the paths' scale, one tile to a path's width, rather than one across the whole disc.
    const disc = new THREE.CircleGeometry(CLEARING_RADIUS, 32);
    const uv = disc.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * CLEARING_RADIUS * 2) / PATH_WIDTH, (uv.getY(i) * CLEARING_RADIUS * 2) / PATH_WIDTH);
    const clearing = new THREE.Mesh(disc, pathMaterial);
    clearing.rotation.x = -Math.PI / 2;
    clearing.position.set(cluster.centre.x, heightAt(cluster.centre.x, cluster.centre.z) + 0.02, cluster.centre.z);
    clearing.name = `clearing-${cluster.key}`;
    group.add(clearing);
  }
  const signs = buildSigns(land, heightAt);
  group.add(signs.group);

  const parts = createCabinParts();
  const nonBeachCabins = cabins.styles.filter((cabin) => cabin.style !== 'beach');
  const cabinFor = (index: number) => {
    const cabin = cabins.cabinFor(index);
    if (environment.name !== 'cloudCity' || cabin.style !== 'beach' || !nonBeachCabins.length) return cabin;
    return nonBeachCabins[index % nonBeachCabins.length];
  };
  const huts = village.huts.map((placement) => buildHut(placement, styles[placement.index], parts, cabinFor(placement.index), { seed: cabinSeed(styles[placement.index], placement.index), environment: environment.name }));
  huts.forEach((hut) => group.add(hut.group));

  const { treeSeed } = config().world;
  const treeCount = treeCountFor(options.treeDensity ?? DEFAULT_TREE_DENSITY, config().world.trees, land.radius);
  const trees = placeTrees(treeCount, treeSeed, village, dims, treesFor(environment, treeStyles.styles));
  const treeMaterials = createTreeMaterials();
  const grove = new THREE.Group();
  grove.name = 'trees';
  const treeColliders: Collider[] = [];
  for (const spot of trees) {
    const adapter = treeStyles.byStyle(spot.style)!;
    const tree = assembleTree((builder) => adapter.build(builder), spot.seed, treeMaterials);
    tree.name = `tree-${spot.style}`;
    tree.userData.treeStyle = spot.style;
    tree.position.set(spot.x, heightAt(spot.x, spot.z), spot.z);
    tree.rotation.y = spot.rotationY;
    tree.scale.setScalar(spot.scale);
    grove.add(tree);
    const trunk = adapter.trunkRadius * spot.scale;
    treeColliders.push({ x: spot.x, z: spot.z, halfWidth: trunk, halfDepth: trunk, rotationY: spot.rotationY });
  }
  group.add(grove);

  // Moonlight, with enough sky fill that a night scene stays readable in a headset.
  const light = environment.lighting;
  group.add(new THREE.HemisphereLight(light.sky, light.ground, light.skyIntensity));
  // Fixed, rather than following the moon, so the village isn't plunged into darkness when it sets.
  const moonlight = new THREE.DirectionalLight(light.moon, light.moonIntensity);
  moonlight.position.set(...(light.direction ?? [-60, 120, 40]));
  group.add(moonlight);

  const podium = createPodium();
  podium.group.position.set(PODIUM.x, 0, PODIUM.z);
  group.add(podium.group);
  // Set at an angle, so that walking straight into it slides you around it.
  const hutColliders = village.huts.map(hutCollider);
  const hidden = new Set<number>();
  const colliders: Collider[] = [...hutColliders, ...treeColliders, { x: PODIUM.x, z: PODIUM.z, halfWidth: PODIUM.half, halfDepth: PODIUM.half, rotationY: Math.PI / 4 }, ...scenery.colliders];

  // Creatures, which go round all of that, and perch on the trees.
  const wildlife = createWildlife({
    environment: environment.name,
    village,
    dims,
    heightAt,
    solids: [...colliders],
    perches: () => treeTops(grove, dims.walkRadius),
    setting: options.wildlifeCount ?? config().world.wildlife,
    seed: treeSeed,
    registry: options.wildlife,
  });
  group.add(wildlife.group);

  let search: Hut | null = null;
  const world: World = {
    group,
    huts,
    colliders,
    dims,
    village,
    land,
    signs: signs.targets,
    podium,
    trees,
    environment: environment.name,
    footprints: scenery.footprints ?? [],
    heightAt,
    shootingStar,
    get skyTime() {
      return skyTime;
    },
    wildlife: wildlife.creatures,
    tick(seconds, { shootingStars = true, skyTurns = true, player } = {}) {
      shootingStar.update(seconds, shootingStars && shootingStarsHere);
      wildlife.tick(seconds, player);
      scenery.tick?.(seconds, moon.position);
      signs.tick(seconds);
      const step = lastSeconds === null ? 0 : Math.min(MAX_SKY_STEP_S, Math.max(0, seconds - lastSeconds));
      lastSeconds = seconds;
      if (skyTurns && step > 0 && starSpeed > 0) {
        skyTime += step;
        placeSky();
      }
      const cabins = search ? [...huts, search] : huts;
      cabins.forEach((hut, h) => {
        hut.flames.forEach((flame, f) => {
          const { width, height } = flameFlicker(seconds, h * 1.9 + f * 2.7);
          flame.scale.set(width, height, width);
        });
      });
    },
    existingSearchCabin: () => search,
    setVillageLogo(key, src, background) {
      loadImage(src).then(
        (image) => signs.setLogo(key, image, background),
        () => undefined,
      );
    },
    hiddenHuts: hidden,
    hideHut(index) {
      const hut = huts[index];
      if (!hut || hidden.has(index)) return;
      hidden.add(index);
      hut.group.visible = false;
      const at = colliders.indexOf(hutColliders[index]);
      if (at >= 0) colliders.splice(at, 1);
      // A path that only led here goes; one that goes on to other cabins from here stays.
      const onward = village.paths.some((edge) => edge.from === index && !hidden.has(edge.to));
      const path = pathTo.get(index);
      if (path && !onward) path.visible = false;
    },
    searchCabin(style) {
      if (search) {
        search.door.paint(style);
        return search;
      }
      if (environment.villagePaths !== false) {
        const path = new THREE.Mesh(buildRibbon(SEARCH_PATH, PATH_WIDTH, heightAt), pathMaterial);
        path.name = 'path';
        group.add(path);
      }
      search = buildHut(SEARCH_CABIN, style, parts, cabins.cabinFor(SEARCH_CABIN.index), { seed: SEARCH_SEED, environment: environment.name });
      group.add(search.group);
      colliders.push(hutCollider(SEARCH_CABIN));
      return search;
    },
  };
  sharedParts.set(world, parts);
  environments.set(world, scenery);
  return world;
}
