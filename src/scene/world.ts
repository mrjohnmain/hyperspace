/** The outdoor scene: land, mountains, sky, paths and a cabin for every bookmark. */
import * as THREE from 'three';
import type { Collider } from '../app/collision';
import { HUT_DEPTH, HUT_WIDTH, layoutVillage, PODIUM, SEARCH_CABIN, SEARCH_PATH, terrainHeight, worldDimensions, type HutPlacement, type VillagePlan, type WorldDimensions } from '../layout/village';
import { blend } from '../site/color';
import { mulberry32 } from '../util/random';
import { canvasTexture, context2d, createCanvas } from './canvas';
import { createDoor, type DoorHandle, type DoorStyle } from './door';
import { buildGroundGeometry, buildMountainGeometry, buildRibbon, buildSky, skyRadius } from './landscape';
import { createPodium, type Podium } from './podium';
import { createMoon, ShootingStar } from './sky';
import { paintDirt, paintGrass, paintPlanks } from './textures';

const WALL_HEIGHT = 3;
const ROOF_RISE = 1.8;
const ROOF_OVERHANG = 0.45;
const PATH_WIDTH = 1.5;
const DEFAULT_TIMBER = '#7a5a3c';

export interface Hut {
  placement: HutPlacement;
  group: THREE.Group;
  door: DoorHandle;
  /** The torches' flames, which flicker. */
  flames: THREE.Object3D[];
  /** The walls and roof, which hide doors behind them. */
  solid: THREE.Object3D[];
  setPalette(accent: string, background: string): void;
}

export interface World {
  group: THREE.Group;
  huts: Hut[];
  colliders: Collider[];
  dims: WorldDimensions;
  village: VillagePlan;
  podium: Podium;
  shootingStar: ShootingStar;
  /** Moves what moves by itself, given the time in seconds. */
  tick(seconds: number, shootingStars?: boolean): void;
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

/** A gable roof prism spanning the hut's width, ridge along x. */
export function buildRoofGeometry(width: number, depth: number, rise: number): THREE.BufferGeometry {
  const w = width / 2;
  const d = depth / 2;
  const v = [
    [-w, 0, d], [w, 0, d], [w, rise, 0], [-w, rise, 0], // front slope
    [w, 0, -d], [-w, 0, -d], [-w, rise, 0], [w, rise, 0], // back slope
    [-w, 0, -d], [-w, 0, d], [-w, rise, 0], // left gable
    [w, 0, d], [w, 0, -d], [w, rise, 0], // right gable
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(v.flat(), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 11, 12, 13]);
  geometry.computeVertexNormals();
  return geometry;
}

/** A hipped roof: slopes on all four sides, up to a short ridge. */
export function buildHipRoofGeometry(width: number, depth: number, rise: number): THREE.BufferGeometry {
  const w = width / 2;
  const d = depth / 2;
  const ridge = Math.max(0, w - d);
  const v = [
    [-w, 0, d], [w, 0, d], [ridge, rise, 0], [-ridge, rise, 0], // front
    [w, 0, -d], [-w, 0, -d], [-ridge, rise, 0], [ridge, rise, 0], // back
    [-w, 0, -d], [-w, 0, d], [-ridge, rise, 0], // left
    [w, 0, d], [w, 0, -d], [ridge, rise, 0], // right
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(v.flat(), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 11, 12, 13]);
  geometry.computeVertexNormals();
  return geometry;
}

/** A single slope, rising from the front of the cabin to the back. */
export function buildLeanToRoofGeometry(width: number, depth: number, rise: number): THREE.BufferGeometry {
  const w = width / 2;
  const d = depth / 2;
  const v = [
    [-w, 0, d], [w, 0, d], [w, rise, -d], [-w, rise, -d], // the slope
    [-w, 0, d], [-w, rise, -d], [-w, 0, -d], // left end
    [w, 0, d], [w, 0, -d], [w, rise, -d], // right end
    [-w, 0, -d], [-w, rise, -d], [w, rise, -d], [w, 0, -d], // back
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(v.flat(), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 10, 12, 13]);
  geometry.computeVertexNormals();
  return geometry;
}

export type CabinStyle = 'gable' | 'dormer' | 'hipped' | 'leanTo' | 'beach' | 'alpine';
export const CABIN_STYLES: CabinStyle[] = ['gable', 'dormer', 'hipped', 'leanTo', 'beach', 'alpine'];

/** Goes with a cabin's plot. Each style comes up once in every few, in no set order. */
export function cabinStyleFor(placementIndex: number): CabinStyle {
  if (placementIndex < 0) return 'gable';
  const round = Math.floor(placementIndex / CABIN_STYLES.length);
  const rng = mulberry32(round + 101);
  const shuffled = [...CABIN_STYLES];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  return shuffled[placementIndex % CABIN_STYLES.length];
}

/** Things all the cabins share, made once. */
export interface CabinParts {
  planks: THREE.Texture;
  stripes: THREE.Texture;
  glow: THREE.Texture;
  flameOuter: THREE.BufferGeometry;
  flameInner: THREE.BufferGeometry;
  flameOuterMaterial: THREE.Material;
  flameInnerMaterial: THREE.Material;
  handle: THREE.BufferGeometry;
  handleMaterial: THREE.Material;
}

function createCabinParts(planks: THREE.Texture): CabinParts {
  const stripesCanvas = createCanvas(128, 64);
  const stripesCtx = context2d(stripesCanvas);
  stripesCtx.fillStyle = '#ffffff';
  stripesCtx.fillRect(0, 0, 128, 64);
  stripesCtx.fillStyle = '#8f8f8f';
  for (let x = 0; x < 128; x += 32) stripesCtx.fillRect(x, 0, 16, 64);
  const stripes = canvasTexture(stripesCanvas, 4);
  stripes.wrapS = stripes.wrapT = THREE.RepeatWrapping;
  stripes.repeat.set(3, 1);

  const glowCanvas = createCanvas(64, 64);
  const glowCtx = context2d(glowCanvas);
  const glowFill = glowCtx.createRadialGradient(32, 32, 2, 32, 32, 32);
  glowFill.addColorStop(0, 'rgba(255, 170, 70, 0.75)');
  glowFill.addColorStop(1, 'rgba(255, 110, 20, 0)');
  glowCtx.fillStyle = glowFill;
  glowCtx.fillRect(0, 0, 64, 64);

  return {
    planks,
    stripes,
    glow: canvasTexture(glowCanvas, 1),
    flameOuter: new THREE.ConeGeometry(0.1, 0.36, 10),
    flameInner: new THREE.ConeGeometry(0.055, 0.22, 8),
    flameOuterMaterial: new THREE.MeshBasicMaterial({ color: 0xff7a1a, fog: false, toneMapped: false }),
    flameInnerMaterial: new THREE.MeshBasicMaterial({ color: 0xffe08a, fog: false, toneMapped: false }),
    handle: new THREE.CylinderGeometry(0.03, 0.022, 0.62, 8),
    handleMaterial: new THREE.MeshLambertMaterial({ color: 0x3b2a1a }),
  };
}

const TORCH_X = 1.03;
const TORCH_Y = 1.72;

/** A flaming torch on the wall beside a door. Returns what flickers. */
function addTorch(group: THREE.Group, side: -1 | 1, parts: CabinParts): THREE.Object3D {
  const torch = new THREE.Group();
  torch.name = 'torch';
  torch.position.set(side * TORCH_X, TORCH_Y, HUT_DEPTH / 2 + 0.1);
  torch.rotation.z = side * -0.12;
  torch.rotation.x = 0.12;
  const handle = new THREE.Mesh(parts.handle, parts.handleMaterial);
  torch.add(handle);
  const flame = new THREE.Group();
  flame.name = 'torch-flame';
  flame.position.y = 0.46;
  flame.add(new THREE.Mesh(parts.flameOuter, parts.flameOuterMaterial));
  const inner = new THREE.Mesh(parts.flameInner, parts.flameInnerMaterial);
  inner.position.y = -0.05;
  flame.add(inner);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: parts.glow, transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  glow.scale.setScalar(1.15);
  flame.add(glow);
  torch.add(flame);
  group.add(torch);
  return flame;
}

/** A small roofed window standing out of the front slope. */
function addDormer(group: THREE.Group, x: number, wall: THREE.Material, roof: THREE.Material, pane: THREE.Material, bars: THREE.Material): void {
  const dormer = new THREE.Group();
  dormer.name = 'dormer';
  dormer.position.set(x, WALL_HEIGHT + 0.72, 1.1);
  const body = new THREE.Mesh(new THREE.BoxGeometry(1, 0.8, 1.3), wall);
  dormer.add(body);
  const cap = new THREE.Mesh(buildRoofGeometry(1.2, 1.45, 0.42), roof);
  cap.rotation.y = Math.PI / 2;
  cap.position.y = 0.4;
  dormer.add(cap);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.5), pane);
  glass.position.z = 0.655;
  dormer.add(glass);
  for (const [w, h] of [[0.05, 0.5], [0.62, 0.05]]) {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(w, h), bars);
    bar.position.z = 0.66;
    dormer.add(bar);
  }
  group.add(dormer);
}

/** Palm fronds hanging all round the eaves, and a tuft on top. */
function addPalmThatch(group: THREE.Group, width: number, depth: number, rise: number): void {
  const frond = new THREE.PlaneGeometry(0.26, 1.15);
  frond.translate(0, -0.575, 0);
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  const spots: { x: number; z: number; yaw: number }[] = [];
  const step = 0.2;
  for (let x = -width / 2; x <= width / 2; x += step) {
    spots.push({ x, z: depth / 2, yaw: 0 }, { x, z: -depth / 2, yaw: Math.PI });
  }
  for (let z = -depth / 2; z <= depth / 2; z += step) {
    spots.push({ x: width / 2, z, yaw: Math.PI / 2 }, { x: -width / 2, z, yaw: -Math.PI / 2 });
  }
  const fringe = new THREE.InstancedMesh(frond, material, spots.length);
  fringe.name = 'palm-fringe';
  const rng = mulberry32(group.id + 11);
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  spots.forEach((spot, i) => {
    const tilt = new THREE.Euler(-0.45 - rng() * 0.2, spot.yaw + (rng() - 0.5) * 0.25, 0, 'YXZ');
    const length = 0.72 + rng() * 0.32;
    matrix.compose(new THREE.Vector3(spot.x, WALL_HEIGHT + 0.14, spot.z), new THREE.Quaternion().setFromEuler(tilt), new THREE.Vector3(1, length, 1));
    fringe.setMatrixAt(i, matrix);
    fringe.setColorAt(i, color.set(i % 3 === 0 ? 0x8f7b3d : i % 3 === 1 ? 0xb49a52 : 0x6f7a36));
  });
  group.add(fringe);

  const leaf = new THREE.PlaneGeometry(0.34, 1.5);
  leaf.translate(0, 0.75, 0);
  const tuft = new THREE.InstancedMesh(leaf, material, 10);
  tuft.name = 'palm-tuft';
  for (let i = 0; i < 10; i++) {
    const tilt = new THREE.Euler(1.05 + rng() * 0.3, (i / 10) * Math.PI * 2, 0, 'YXZ');
    matrix.compose(new THREE.Vector3(0, WALL_HEIGHT + rise - 0.05, 0), new THREE.Quaternion().setFromEuler(tilt), new THREE.Vector3(1, 1, 1));
    tuft.setMatrixAt(i, matrix);
    tuft.setColorAt(i, color.set(i % 2 ? 0x55732f : 0x6f8f3a));
  }
  group.add(tuft);
}

function addChimney(group: THREE.Group, x: number, z: number, height: number): void {
  const stone = new THREE.MeshLambertMaterial({ color: 0x6f6a66 });
  const cap = new THREE.MeshLambertMaterial({ color: 0x3f3b38 });
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.72, height, 0.72), stone);
  chimney.position.set(x, WALL_HEIGHT + height / 2 - 0.3, z);
  chimney.name = 'chimney';
  group.add(chimney);
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.14, 0.88), cap);
  top.position.set(x, WALL_HEIGHT + height - 0.23, z);
  group.add(top);
}

export function buildHut(placement: HutPlacement, style: DoorStyle, parts: CabinParts): Hut {
  const group = new THREE.Group();
  group.position.set(placement.x, 0, placement.z);
  group.rotation.y = placement.rotationY;
  group.name = `hut-${placement.index}`;

  const cabinStyle = cabinStyleFor(placement.index);
  group.userData.cabinStyle = cabinStyle;
  const isBeach = cabinStyle === 'beach';

  const wallMaterial = new THREE.MeshLambertMaterial({ map: isBeach ? parts.stripes : parts.planks, color: isBeach ? '#e6d6b4' : DEFAULT_TIMBER });
  const body = new THREE.Mesh(new THREE.BoxGeometry(HUT_WIDTH, WALL_HEIGHT, HUT_DEPTH), wallMaterial);
  body.position.y = WALL_HEIGHT / 2;
  group.add(body);

  // Palm thatch is what it is, whatever the site's colours.
  const roofMaterial = new THREE.MeshLambertMaterial({ color: isBeach ? '#a88f4e' : blend(DEFAULT_TIMBER, '#000000', 0.6), side: THREE.DoubleSide });
  const [roofW, roofD] = [HUT_WIDTH + ROOF_OVERHANG * 2, HUT_DEPTH + ROOF_OVERHANG * 2];
  const geometries: Record<CabinStyle, () => THREE.BufferGeometry> = {
    gable: () => buildRoofGeometry(roofW, roofD, ROOF_RISE),
    dormer: () => buildRoofGeometry(roofW, roofD, ROOF_RISE * 1.25),
    hipped: () => buildHipRoofGeometry(roofW, roofD, ROOF_RISE * 0.85),
    leanTo: () => buildLeanToRoofGeometry(roofW, roofD, ROOF_RISE * 0.7),
    beach: () => buildHipRoofGeometry(roofW, roofD, ROOF_RISE * 1.3),
    alpine: () => buildRoofGeometry(roofW, roofD, ROOF_RISE * 1.75),
  };
  const roof = new THREE.Mesh(geometries[cabinStyle](), roofMaterial);
  roof.position.y = WALL_HEIGHT;
  roof.name = `roof-${cabinStyle}`;
  group.add(roof);

  // Windows either side of the door, softly lit from within, in a shape to suit the cabin.
  const windowMaterial = new THREE.MeshBasicMaterial({ color: 0xffc66e });
  const barMaterial = new THREE.MeshLambertMaterial({ color: 0x2a1c12 });
  const windowSizes: Record<CabinStyle, [number, number]> = {
    gable: [0.9, 0.9],
    dormer: [0.8, 0.8],
    hipped: [0.7, 1.25],
    leanTo: [1.2, 0.7],
    beach: [0.8, 0.6],
    alpine: [0.62, 1.1],
  };
  const [paneW, paneH] = windowSizes[cabinStyle];
  for (const side of [-1, 1]) {
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(paneW, paneH), windowMaterial);
    pane.position.set(side * 2.05, 1.7, HUT_DEPTH / 2 + 0.01);
    group.add(pane);
    for (const [w, h] of [[0.07, paneH], [paneW, 0.07]]) {
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(w, h), barMaterial);
      bar.position.set(side * 2.05, 1.7, HUT_DEPTH / 2 + 0.02);
      group.add(bar);
    }
  }

  // What sets each style apart, beyond its roof.
  const trim = new THREE.MeshLambertMaterial({ color: blend(DEFAULT_TIMBER, '#000000', 0.45) });
  if (cabinStyle === 'gable') {
    const board = new THREE.Mesh(new THREE.BoxGeometry(HUT_WIDTH * 0.72, 0.12, 0.08), trim);
    board.position.set(0, WALL_HEIGHT - 0.08, HUT_DEPTH / 2 + 0.05);
    group.add(board);
  } else if (cabinStyle === 'dormer') {
    for (const x of [-1.5, 1.5]) addDormer(group, x, wallMaterial, roofMaterial, windowMaterial, barMaterial);
  } else if (cabinStyle === 'hipped') {
    addChimney(group, 1.7, -0.9, 2.3);
  } else if (cabinStyle === 'leanTo') {
    const awning = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.09, 1), trim);
    awning.position.set(0, 2.72, HUT_DEPTH / 2 + 0.5);
    awning.rotation.x = 0.24;
    awning.name = 'awning';
    group.add(awning);
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 1.5, 10), new THREE.MeshLambertMaterial({ color: 0x33363b }));
    pipe.position.set(-1.9, WALL_HEIGHT + 1.3, -1.5);
    pipe.name = 'stovepipe';
    group.add(pipe);
  } else if (cabinStyle === 'alpine') {
    addChimney(group, -1.8, 0, 3.6);
    // Cross-beams on the front.
    for (const y of [0.1, 3.0]) {
      const beam = new THREE.Mesh(new THREE.BoxGeometry(HUT_WIDTH, 0.14, 0.08), trim);
      beam.position.set(0, y, HUT_DEPTH / 2 + 0.05);
      group.add(beam);
    }
  } else {
    addPalmThatch(group, roofW, roofD, ROOF_RISE * 1.3);
    const sand = new THREE.Mesh(new THREE.CircleGeometry(5.4, 28), new THREE.MeshLambertMaterial({ color: 0xcdbb8e, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    sand.rotation.x = -Math.PI / 2;
    sand.position.y = 0.012;
    sand.name = 'sand';
    group.add(sand);
  }

  const flames = [addTorch(group, -1, parts), addTorch(group, 1, parts)];

  const door = createDoor(style);
  door.group.position.set(0, 0, HUT_DEPTH / 2);
  group.add(door.group);

  return {
    placement,
    group,
    door,
    flames,
    solid: [body, roof],
    setPalette(accent, background) {
      // Lifted a little, because the accent has to read under moonlight.
      wallMaterial.color.set(blend(blend(accent, background, 0.2), '#ffffff', isBeach ? 0.55 : 0.3));
      if (!isBeach) roofMaterial.color.set(blend(accent, '#000000', 0.35));
    },
  };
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

/**
 * Builds everything outdoors. `styles` gives each cabin's initial door, before its site loads.
 * `skySeed` keeps the same stars when the world is rebuilt during a visit.
 */
export function buildWorld(styles: DoorStyle[], skySeed = Math.floor(Math.random() * 2 ** 32)): World {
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

  group.add(buildSky(dims, undefined, mulberry32(skySeed)));
  const radius = skyRadius(dims);
  group.add(createMoon(radius));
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
  const huts = village.huts.map((placement) => buildHut(placement, styles[placement.index], parts));
  huts.forEach((hut) => group.add(hut.group));

  // Moonlight, with enough sky fill that a night scene stays readable in a headset.
  group.add(new THREE.HemisphereLight(0x9db4ff, 0x38502c, 2.1));
  const moon = new THREE.DirectionalLight(0xcdd9ff, 1.5);
  moon.position.set(-60, 120, 40);
  group.add(moon);

  const podium = createPodium();
  podium.group.position.set(PODIUM.x, 0, PODIUM.z);
  group.add(podium.group);
  // Set at an angle, so that walking straight into it slides you around it.
  const colliders: Collider[] = [...village.huts.map(hutCollider), { x: PODIUM.x, z: PODIUM.z, halfWidth: PODIUM.half, halfDepth: PODIUM.half, rotationY: Math.PI / 4 }];

  let search: Hut | null = null;
  return {
    group,
    huts,
    colliders,
    dims,
    village,
    podium,
    shootingStar,
    tick(seconds, shootingStars = true) {
      shootingStar.update(seconds, shootingStars);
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
      search = buildHut(SEARCH_CABIN, style, parts);
      group.add(search.group);
      colliders.push(hutCollider(SEARCH_CABIN));
      return search;
    },
  };
}
