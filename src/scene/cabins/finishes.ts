/**
 * What each cabin's outside is made of: its walls' finish, its roof's, and its windows. Chosen once
 * per cabin from a seed of its own, so that a cabin looks the same on every visit, and weighted by
 * the environment it stands in (more brick and render in the city, timber and thatch on the island,
 * plates and copper on the moon, scrap tin and weathered boards in the wasteland). The site's colours don't come into it: they go on the door, the
 * room inside, and the painted accents outside (shutters, flower boxes, fascia boards).
 */
import { mulberry32, type Rng } from '../../util/random';
import type { EnvironmentName } from '../environments/catalog';
import { BRICKS, paintAshlar, paintBoards, paintBrick, paintCopper, paintHalfTimber, paintLogs, paintPanels, paintPantiles, paintRender, paintRubble, paintShingles, paintSlate, paintStripes, paintThatch, paintTin, paintTurfRoof, paintTurfWall, type GlassScene, GLASS_SCENES, type Sketch } from './paint';
import { paintPlanks } from '../textures';

export type WallFamily = 'timber' | 'stone' | 'brick' | 'mud' | 'turf' | 'metal' | 'stripes';

/** A tile that a finish is painted from, shared by every cabin in it, and how many metres it covers. */
export interface FinishTexture {
  readonly size: number;
  /** Metres across and up (or up the slope) that one tile covers. */
  readonly tile: readonly [number, number];
  paint(ctx: Sketch, size: number): void;
}

export const WALL_TEXTURES = {
  planks: { size: 256, tile: [2, 2], paint: (ctx, size) => paintPlanks(ctx, size, 3, 8) },
  logs: { size: 256, tile: [2, 2], paint: (ctx, size) => paintLogs(ctx, size) },
  boards: { size: 256, tile: [2.2, 2.2], paint: (ctx, size) => paintBoards(ctx, size) },
  rubble: { size: 256, tile: [2.4, 2.4], paint: (ctx, size) => paintRubble(ctx, size) },
  ashlar: { size: 256, tile: [2.4, 2.4], paint: (ctx, size) => paintAshlar(ctx, size) },
  brickRed: { size: 256, tile: [1.7, 1.7], paint: (ctx, size) => paintBrick(ctx, size, BRICKS.red) },
  brickYellow: { size: 256, tile: [1.7, 1.7], paint: (ctx, size) => paintBrick(ctx, size, BRICKS.yellow, 26) },
  brickWhite: { size: 256, tile: [1.7, 1.7], paint: (ctx, size) => paintBrick(ctx, size, BRICKS.white, 27) },
  render: { size: 256, tile: [3, 3], paint: (ctx, size) => paintRender(ctx, size) },
  halfTimber: { size: 256, tile: [3, 3], paint: (ctx, size) => paintHalfTimber(ctx, size) },
  turf: { size: 256, tile: [2.2, 2.2], paint: (ctx, size) => paintTurfWall(ctx, size) },
  panels: { size: 256, tile: [2, 3], paint: (ctx, size) => paintPanels(ctx, size) },
  stripes: { size: 128, tile: [2, 2], paint: (ctx, size) => paintStripes(ctx, size) },
} satisfies Record<string, FinishTexture>;

export const ROOF_TEXTURES = {
  shingles: { size: 256, tile: [2, 2], paint: (ctx, size) => paintShingles(ctx, size) },
  thatch: { size: 256, tile: [2.4, 2.4], paint: (ctx, size) => paintThatch(ctx, size) },
  slate: { size: 256, tile: [2.2, 2.2], paint: (ctx, size) => paintSlate(ctx, size) },
  pantiles: { size: 256, tile: [2, 2], paint: (ctx, size) => paintPantiles(ctx, size) },
  tin: { size: 256, tile: [2.4, 2.4], paint: (ctx, size) => paintTin(ctx, size) },
  turf: { size: 256, tile: [2.6, 2.6], paint: (ctx, size) => paintTurfRoof(ctx, size) },
  copper: { size: 256, tile: [2.4, 2.4], paint: (ctx, size) => paintCopper(ctx, size) },
} satisfies Record<string, FinishTexture>;

export type WallTextureName = keyof typeof WALL_TEXTURES;
export type RoofTextureName = keyof typeof ROOF_TEXTURES;

/** How likely a finish is in each environment, relative to the others. 0 never. */
type Weights = Record<EnvironmentName, number>;

export interface WallFinish {
  readonly name: string;
  readonly family: WallFamily;
  readonly texture: WallTextureName;
  /** Colours the tile is tinted by: one is picked per cabin. White leaves it as painted. */
  readonly tints: readonly string[];
  readonly weights: Weights;
}

export interface RoofFinish {
  readonly name: string;
  readonly texture: RoofTextureName;
  readonly tints: readonly string[];
  readonly weights: Weights;
}

const w = (mountains: number, island: number, city: number, moon: number, wasteland: number): Weights => ({ mountains, island, city, cloudCity: city * 0.8, moon, wasteland });

export const WALL_FINISHES: readonly WallFinish[] = [
  { name: 'weatherboard', family: 'timber', texture: 'planks', tints: ['#9a8a76', '#b08656', '#7a5a40', '#c09466'], weights: w(3, 2, 1, 0.3, 2.5) },
  { name: 'logs', family: 'timber', texture: 'logs', tints: ['#c08c50', '#9a7048', '#a89680', '#d0a46c'], weights: w(3, 1, 0.3, 0.2, 0.5) },
  { name: 'barn boards', family: 'timber', texture: 'boards', tints: ['#a8442e', '#8c3a26', '#74482e'], weights: w(1.5, 0.8, 0.6, 0.2, 2.5) },
  { name: 'painted boards', family: 'timber', texture: 'boards', tints: ['#9fb39a', '#8fa6b8', '#d8ccb0', '#c9a85a', '#b8c4c0', '#c89c8c'], weights: w(1, 2.5, 1, 0.2, 0.6) },
  { name: 'fieldstone', family: 'stone', texture: 'rubble', tints: ['#ffffff', '#f0e2cc', '#d8dce4'], weights: w(2.5, 1, 1, 1.5, 2) },
  { name: 'ashlar', family: 'stone', texture: 'ashlar', tints: ['#ffffff', '#f2e0bc', '#d4d4d4'], weights: w(1, 0.5, 2, 2, 0.3) },
  { name: 'red brick', family: 'brick', texture: 'brickRed', tints: ['#ffffff', '#e8d8d0'], weights: w(0.8, 0.3, 3, 0.5, 1) },
  { name: 'stock brick', family: 'brick', texture: 'brickYellow', tints: ['#ffffff'], weights: w(0.4, 0.2, 2, 0.3, 0.6) },
  { name: 'limewashed brick', family: 'brick', texture: 'brickWhite', tints: ['#ffffff', '#f0ead8'], weights: w(0.5, 1, 1.5, 0.3, 0.2) },
  { name: 'render', family: 'mud', texture: 'render', tints: ['#c9a15e', '#c07a55', '#e6dcc4', '#d9a89a', '#b8825a', '#d6c48e'], weights: w(0.8, 2.5, 2, 1, 1.5) },
  { name: 'half-timbered', family: 'mud', texture: 'halfTimber', tints: ['#ffffff', '#f4e6c8'], weights: w(1.5, 0.5, 1.5, 0.2, 0.1) },
  { name: 'sod', family: 'turf', texture: 'turf', tints: ['#ffffff', '#e0dcc8'], weights: w(1, 1, 0.3, 0.3, 0.6) },
  { name: 'plates', family: 'metal', texture: 'panels', tints: ['#d0d4d8', '#f0f0ec', '#d8c89a', '#b8c0c8'], weights: w(0, 0, 0.3, 4, 3) },
  { name: 'beach stripes', family: 'stripes', texture: 'stripes', tints: ['#9cc0dc', '#e0a098', '#a8cca0', '#e8d088', '#e8d6b4'], weights: w(1, 1, 1, 1, 1) },
];

export const ROOF_FINISHES: readonly RoofFinish[] = [
  { name: 'shingles', texture: 'shingles', tints: ['#a8784e', '#8a8478', '#6a5440', '#b8905e'], weights: w(3, 1, 1, 0.4, 0.5) },
  { name: 'thatch', texture: 'thatch', tints: ['#ffffff', '#c8bca0', '#a89c84'], weights: w(1, 3, 0.4, 0.1, 0.2) },
  { name: 'slate', texture: 'slate', tints: ['#ffffff', '#c4b4cc', '#b4c4b4'], weights: w(2, 0.3, 3, 1.5, 0.5) },
  { name: 'pantiles', texture: 'pantiles', tints: ['#ffffff', '#e8c0a0', '#c89078'], weights: w(0.6, 2, 2, 0.4, 0.3) },
  { name: 'tin', texture: 'tin', tints: ['#a8483a', '#5a7a5a', '#5a6e88', '#9a6a48', '#c8ccd0'], weights: w(1, 1.5, 1, 3, 5) },
  { name: 'turf', texture: 'turf', tints: ['#ffffff', '#d4e0b4'], weights: w(1.5, 0.5, 0.6, 0.3, 0.6) },
  { name: 'copper', texture: 'copper', tints: ['#ffffff', '#c8e0d4'], weights: w(0.5, 0.2, 1.5, 2.5, 0.6) },
  { name: 'palm', texture: 'thatch', tints: ['#d8c49a'], weights: w(1, 1, 1, 1, 1) },
];

/** Roofs that go well on walls of each kind: made more likely there. */
const KINDRED: Record<WallFamily, readonly string[]> = {
  timber: ['shingles', 'tin', 'turf'],
  stone: ['slate', 'turf', 'thatch'],
  brick: ['slate', 'pantiles'],
  mud: ['thatch', 'pantiles'],
  turf: ['turf', 'thatch'],
  metal: ['tin', 'copper'],
  stripes: ['palm'],
};

/** Finishes that only go on the styles that ask for them by name. */
const ON_REQUEST = new Set(['beach stripes', 'palm']);

export type WindowShape = 'square' | 'arched';

export interface WindowLook {
  shape: WindowShape;
  /** Panes across and down, between the glazing bars. */
  panes: [number, number];
  shutters: boolean;
  flowerBox: boolean;
  /** Painted in the site's accent, painted white, or bare dark timber. */
  frame: 'accent' | 'white' | 'dark';
  scene: GlassScene;
}

export interface CabinLook {
  wall: WallFinish;
  wallTint: string;
  roof: RoofFinish;
  roofTint: string;
  windows: WindowLook;
  /** The accents' paint before the site's own colour is known. */
  accent: string;
}

/** What a cabin style allows itself, out of all the finishes. */
export interface FinishLimits {
  /** The wall finishes (by name or family) it may be built in. Any, if not given. */
  walls?: readonly string[];
  /** The roof finishes it may have. Any, if not given. */
  roofs?: readonly string[];
  windows: { width: number; height: number };
}

/** Paints for doors, shutters and boxes before the site's colours are known: old-fashioned, muted. */
const ACCENTS = ['#2f5a46', '#6e2a26', '#2c4060', '#8a6a2a', '#4a3a5a', '#3e5a6a'];

function pick<T>(rng: Rng, items: readonly T[], weight: (item: T) => number): T {
  const total = items.reduce((sum, item) => sum + weight(item), 0);
  let r = rng() * total;
  for (const item of items) {
    r -= weight(item);
    if (r < 0) return item;
  }
  return items[items.length - 1];
}

const allowed = (list: readonly string[] | undefined, ...keys: string[]): boolean => (list ? keys.some((key) => list.includes(key)) : !keys.some((key) => ON_REQUEST.has(key)));

/** Whether shutters fit beside a window this wide, clear of the torches and the cabin's corners. */
export const shuttersFit = (width: number): boolean => width <= 0.8;

/** Chooses a cabin's outside, the same every time for the same seed. */
export function chooseLook(seed: number, limits: FinishLimits, environment: EnvironmentName = 'mountains'): CabinLook {
  const rng = mulberry32(seed ^ 0x5eed);
  const walls = WALL_FINISHES.filter((f) => allowed(limits.walls, f.name, f.family) && f.weights[environment] > 0);
  const wall = pick(rng, walls.length ? walls : WALL_FINISHES.filter((f) => !ON_REQUEST.has(f.name)), (f) => f.weights[environment]);
  const roofs = ROOF_FINISHES.filter((f) => allowed(limits.roofs, f.name) && f.weights[environment] > 0);
  const roof = pick(rng, roofs.length ? roofs : ROOF_FINISHES.filter((f) => !ON_REQUEST.has(f.name)), (f) => f.weights[environment] * (KINDRED[wall.family].includes(f.name) ? 3 : 1));
  const wallTint = wall.tints[Math.floor(rng() * wall.tints.length)];
  const roofTint = roof.tints[Math.floor(rng() * roof.tints.length)];

  const { width, height } = limits.windows;
  const arched = height >= 0.8 && height >= width && rng() < 0.4;
  const shutters = !arched && shuttersFit(width) && rng() < 0.5;
  const windows: WindowLook = {
    shape: arched ? 'arched' : 'square',
    panes: [width > 1 ? 3 : 2, height > 1 ? 3 : 2],
    shutters,
    flowerBox: rng() < (shutters ? 0.3 : 0.5),
    frame: pick(rng, ['accent', 'white', 'dark'] as const, (f) => (f === 'white' ? (wall.family === 'timber' ? 2 : 1) : f === 'dark' ? (wall.family === 'mud' || wall.family === 'stone' ? 1.5 : 0.8) : 1)),
    scene: GLASS_SCENES[Math.floor(rng() * GLASS_SCENES.length)],
  };
  return { wall, wallTint, roof, roofTint, windows, accent: ACCENTS[Math.floor(rng() * ACCENTS.length)] };
}
