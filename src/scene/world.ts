/** The outdoor scene: land, mountains, sky, paths and a cabin for every bookmark. */
import * as THREE from 'three';
import type { Collider } from '../app/collision';
import { HUT_DEPTH, HUT_WIDTH, layoutVillage, PODIUM, SEARCH_CABIN, SEARCH_PATH, terrainHeight, worldDimensions, type HutPlacement, type VillagePlan, type WorldDimensions } from '../layout/village';
import { mulberry32 } from '../util/random';
import { buildHut, type Hut } from './cabins/build';
import { createCabinParts } from './cabins/parts';
import { defaultCabinRegistry, type CabinRegistry } from './cabins/registry';
import { canvasTexture, context2d, createCanvas } from './canvas';
import type { DoorStyle } from './door';
import { assembleTree, createTreeMaterials } from './trees/parts';
import { defaultTreeRegistry, type TreeRegistry } from './trees/registry';
import { placeTrees, type TreeSpot } from '../layout/trees';
import { config } from '../config';
import { buildGroundGeometry, buildMountainGeometry, buildRibbon, buildSky, skyRadius } from './landscape';
import { createPodium, type Podium } from './podium';
import { createMoon, MOON_SPEEDUP, MoonCourse, placeMoon, ShootingStar, SKY_POLE } from './sky';
import { paintDirt, paintGrass, paintPlanks } from './textures';

const PATH_WIDTH = 1.5;

export type { Hut } from './cabins/build';

export interface World {
  group: THREE.Group;
  huts: Hut[];
  colliders: Collider[];
  dims: WorldDimensions;
  village: VillagePlan;
  podium: Podium;
  /** Where each tree stands, and in what style. */
  trees: TreeSpot[];
  shootingStar: ShootingStar;
  /**
   * Moves what moves by itself, given the time in seconds. Tests that compare pictures keep the
   * sky still and the shooting stars away.
   */
  tick(seconds: number, options?: { shootingStars?: boolean; skyTurns?: boolean }): void;
  /** How long the sky has been turning, to pick it up where it was in a rebuilt world. */
  readonly skyTime: number;
  /** Puts up the cabin holding search results, the first time it's needed. */
  searchCabin(style: DoorStyle): Hut;
  existingSearchCabin(): Hut | null;
}

function repeatingTexture(size: number, paint: (ctx: CanvasRenderingContext2D) => void, repeat: number): THREE.CanvasTexture {
  const canvas = createCanvas(size, size);
  paint(context2d(canvas));
  const texture = canvasTexture(canvas, 16);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  return texture;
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

/** Frees everything a world holds on the GPU, for when it's rebuilt with different cabins. */
export function disposeWorld(world: World): void {
  world.huts.forEach((hut) => hut.door.dispose());
  world.existingSearchCabin()?.door.dispose();
  world.group.traverse((child) => {
    if (child instanceof THREE.Sprite) {
      child.material.dispose();
      return;
    }
    if (!(child instanceof THREE.Mesh || child instanceof THREE.Points)) return;
    child.geometry.dispose();
    const material = child.material as THREE.Material & { map?: THREE.Texture | null };
    material.map?.dispose();
    material.dispose();
  });
}

export interface WorldOptions {
  /** The cabin styles to build in. */
  cabins?: CabinRegistry;
  /** The tree styles to plant. How many trees, and where, come from the settings. */
  trees?: TreeRegistry;
  /** Where the sky has turned to, from a world this one replaces. */
  skyTime?: number;
}

/** However long between frames, the sky only moves on this far, so a hidden tab doesn't jump it. */
const MAX_SKY_STEP_S = 0.5;

/**
 * Builds everything outdoors. `styles` gives each cabin's initial door, before its site loads.
 * `skySeed` keeps the same stars when the world is rebuilt during a visit.
 */
export function buildWorld(styles: DoorStyle[], skySeed = Math.floor(Math.random() * 2 ** 32), options: WorldOptions = {}): World {
  const cabins = options.cabins ?? defaultCabinRegistry;
  const treeStyles = options.trees ?? defaultTreeRegistry;
  const village = layoutVillage(styles.length);
  const dims = worldDimensions(village.radius);
  const group = new THREE.Group();
  group.name = 'world';

  const grass = repeatingTexture(1024, (ctx) => paintGrass(ctx, 1024), (dims.mountainOuter + 60) / 7);
  const ground = new THREE.Mesh(buildGroundGeometry(dims), new THREE.MeshLambertMaterial({ map: grass, vertexColors: true }));
  ground.name = 'ground';
  group.add(ground);

  const mountains = new THREE.Mesh(buildMountainGeometry(dims), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mountains.name = 'mountains';
  group.add(mountains);

  const sky = buildSky(dims, undefined, mulberry32(skySeed));
  group.add(sky);
  const starfield = sky.getObjectByName('starfield') as THREE.Group;
  const radius = skyRadius(dims);
  const moon = createMoon(radius);
  group.add(moon);
  const turnMinutes = config().world.skyTurnMinutes;
  const starSpeed = turnMinutes > 0 ? (Math.PI * 2) / (turnMinutes * 60) : 0;
  const moonCourse = new MoonCourse(mulberry32(skySeed + 2), starSpeed * MOON_SPEEDUP);
  let skyTime = options.skyTime ?? 0;
  let lastSeconds: number | null = null;
  const placeSky = () => {
    // Negative, so that seen from the ground they wheel anticlockwise round the pole, rising in the east.
    starfield.quaternion.setFromAxisAngle(SKY_POLE, -starSpeed * skyTime);
    placeMoon(moon, moonCourse.directionAt(skyTime), radius);
  };
  placeSky();
  const shootingStar = new ShootingStar(radius, mulberry32(skySeed + 1));
  group.add(shootingStar.mesh);

  const dirt = repeatingTexture(256, (ctx) => paintDirt(ctx, 256), 1);
  const pathMaterial = new THREE.MeshLambertMaterial({ map: dirt, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const heightAt = (x: number, z: number) => terrainHeight(x, z, dims);
  for (const edge of village.paths) {
    const path = new THREE.Mesh(buildRibbon(edge.points, PATH_WIDTH, heightAt), pathMaterial);
    path.name = 'path';
    group.add(path);
  }
  const clearing = new THREE.Mesh(new THREE.CircleGeometry(3, 32), pathMaterial);
  clearing.rotation.x = -Math.PI / 2;
  clearing.position.y = 0.02;
  clearing.name = 'clearing';
  group.add(clearing);

  const planks = repeatingTexture(512, (ctx) => paintPlanks(ctx, 512), 1);
  const parts = createCabinParts(planks);
  const huts = village.huts.map((placement) => buildHut(placement, styles[placement.index], parts, cabins.cabinFor(placement.index)));
  huts.forEach((hut) => group.add(hut.group));

  const { trees: treeCount, treeSeed } = config().world;
  const trees = placeTrees(treeCount, treeSeed, village, dims, treeStyles.styles);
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
  group.add(new THREE.HemisphereLight(0x9db4ff, 0x38502c, 2.1));
  // Fixed, rather than following the moon, so the village isn't plunged into darkness when it sets.
  const moonlight = new THREE.DirectionalLight(0xcdd9ff, 1.5);
  moonlight.position.set(-60, 120, 40);
  group.add(moonlight);

  const podium = createPodium();
  podium.group.position.set(PODIUM.x, 0, PODIUM.z);
  group.add(podium.group);
  // Set at an angle, so that walking straight into it slides you around it.
  const colliders: Collider[] = [...village.huts.map(hutCollider), ...treeColliders, { x: PODIUM.x, z: PODIUM.z, halfWidth: PODIUM.half, halfDepth: PODIUM.half, rotationY: Math.PI / 4 }];

  let search: Hut | null = null;
  return {
    group,
    huts,
    colliders,
    dims,
    village,
    podium,
    trees,
    shootingStar,
    get skyTime() {
      return skyTime;
    },
    tick(seconds, { shootingStars = true, skyTurns = true } = {}) {
      shootingStar.update(seconds, shootingStars);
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
    searchCabin(style) {
      if (search) {
        search.door.paint(style);
        return search;
      }
      const path = new THREE.Mesh(buildRibbon(SEARCH_PATH, PATH_WIDTH, heightAt), pathMaterial);
      path.name = 'path';
      group.add(path);
      search = buildHut(SEARCH_CABIN, style, parts, cabins.cabinFor(SEARCH_CABIN.index));
      group.add(search.group);
      colliders.push(hutCollider(SEARCH_CABIN));
      return search;
    },
  };
}
