/**
 * Places the bookmark cabins as a village that grows outward along branching paths. Each cabin
 * is placed knowing only those before it, so adding a bookmark never moves an existing cabin.
 */
import { pushOutOfBox, type Collider } from '../app/collision';
import { fbm, mulberry32, smoothstep } from '../util/random';

export const HUT_WIDTH = 6;
export const HUT_DEPTH = 5;
/** The doorstep sits this far out from a cabin's front wall. */
const DOORSTEP_OFFSET = 1.4;
const FIRST_HUT_DISTANCE = 18;
const MIN_HUT_SPACING = 12;
const CLEARING_RADIUS = 12;
const MAX_BRANCHES = 3;
const STEP_MIN = 13;
const STEP_RANGE = 11;
const TRIES_PER_ROUND = 300;
/** Paths keep at least this far from any cabin. */
const PATH_CLEARANCE = 1.1;
const LAYOUT_SEED = 0x5eed;
/** Paths end slightly under a cabin's wall, leaving no gap at the door. */
const PATH_OVERLAP = 0.05;

export interface HutPlacement {
  index: number;
  x: number;
  z: number;
  /** Yaw such that the door (+z in hut space) faces back along the path to it. */
  rotationY: number;
  doorstep: { x: number; z: number };
}

export type PathPoint = { x: number; z: number };

export interface PathEdge {
  from: number;
  to: number;
  points: PathPoint[];
}

/** Node -1 is the central clearing. */
export const CENTER_NODE = -1;

export interface VillagePlan {
  huts: HutPlacement[];
  paths: PathEdge[];
  /** Radius beyond which no cabin stands. */
  radius: number;
  /** Other open ground, such as another village's clearing and its sign, that nothing grows on. */
  clearings?: { x: number; z: number; radius: number }[];
}

/** A gently meandering line, so paths look walked rather than ruled. */
function meander(a: PathPoint, b: PathPoint, steps = 12, amount = 0.7): PathPoint[] {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len = Math.hypot(dx, dz) || 1;
  const nx = -dz / len;
  const nz = dx / len;
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const sway = Math.sin(t * Math.PI * 2) * Math.sin(t * Math.PI) * amount;
    return { x: a.x + dx * t + nx * sway, z: a.z + dz * t + nz * sway };
  });
}

function placementAt(index: number, x: number, z: number, from: PathPoint): HutPlacement {
  const dx = from.x - x;
  const dz = from.z - z;
  const len = Math.hypot(dx, dz) || 1;
  const reach = HUT_DEPTH / 2 + DOORSTEP_OFFSET;
  return {
    index,
    x,
    z,
    rotationY: Math.atan2(dx, dz),
    doorstep: { x: x + (dx / len) * reach, z: z + (dz / len) * reach },
  };
}

function colliderOf(hut: HutPlacement): Collider {
  return { x: hut.x, z: hut.z, halfWidth: HUT_WIDTH / 2, halfDepth: HUT_DEPTH / 2, rotationY: hut.rotationY };
}

/** Carries a path on from the doorstep to the foot of the door itself. */
function toDoor(points: PathPoint[], hut: HutPlacement): PathPoint[] {
  const dx = hut.doorstep.x - hut.x;
  const dz = hut.doorstep.z - hut.z;
  const length = Math.hypot(dx, dz) || 1;
  const reach = HUT_DEPTH / 2 - PATH_OVERLAP;
  return [...points, { x: hut.x + (dx / length) * reach, z: hut.z + (dz / length) * reach }];
}

const touches = (points: PathPoint[], box: Collider) => points.some((p) => pushOutOfBox(p, PATH_CLEARANCE, box) !== p);

/** Stands within sight of the podium, on a plot that no bookmark's cabin or path will take. */
export const SEARCH_CABIN: HutPlacement = placementAt(-1, -8, -9, { x: 0, z: 0 });
/** Where the podium stands: where the paths all meet. */
export const PODIUM = { x: 0, z: 0, half: 0.42 };

export const SEARCH_PATH: PathPoint[] = toDoor(meander({ x: 0, z: 0 }, SEARCH_CABIN.doorstep), SEARCH_CABIN);

export function layoutVillage(count: number): VillagePlan {
  const rng = mulberry32(LAYOUT_SEED);
  const huts: HutPlacement[] = [];
  const paths: PathEdge[] = [];
  const branches = new Map<number, number>();
  let lastDistance = 0;
  const nodePoint = (node: number): PathPoint => (node === CENTER_NODE ? { x: 0, z: 0 } : huts[node].doorstep);

  const accept = (hut: HutPlacement, from: number, points: PathPoint[]) => {
    huts.push(hut);
    paths.push({ from, to: hut.index, points: toDoor(points, hut) });
    branches.set(from, (branches.get(from) ?? 0) + 1);
  };

  for (let index = 0; index < count; index++) {
    if (index === 0) {
      // Dead ahead (-z), where the visitor first looks.
      const hut = placementAt(0, 0, -FIRST_HUT_DISTANCE, { x: 0, z: 0 });
      accept(hut, CENTER_NODE, meander({ x: 0, z: 0 }, hut.doorstep));
      lastDistance = FIRST_HUT_DISTANCE;
      continue;
    }
    let best: { hut: HutPlacement; from: number; points: PathPoint[]; score: number } | null = null;
    // Each round looks further out, so that a crowded village can always grow.
    for (let round = 0; !best; round++) {
      for (let attempt = 0; attempt < TRIES_PER_ROUND; attempt++) {
        const from = Math.floor(rng() * (huts.length + 1)) - 1;
        const used = branches.get(from) ?? 0;
        const start = nodePoint(from);
        // Paths leave a cabin from its front, and the clearing in any direction.
        const facing = from === CENTER_NODE ? rng() * Math.PI * 2 : Math.atan2(start.x - huts[from].x, start.z - huts[from].z) + (rng() - 0.5) * 3.6;
        const step = STEP_MIN + rng() * STEP_RANGE + round * 6;
        const jitter = rng();
        if (used >= MAX_BRANCHES && round < 4) continue;
        const x = start.x + Math.sin(facing) * step;
        const z = start.z + Math.cos(facing) * step;
        // Further out than the one before, so that a cabin's place in the list is how near it stands.
        if (Math.hypot(x, z) < CLEARING_RADIUS || Math.hypot(x, z) <= lastDistance) continue;
        if ([SEARCH_CABIN, ...huts].some((other) => Math.hypot(other.x - x, other.z - z) < MIN_HUT_SPACING)) continue;
        const hut = placementAt(index, x, z, start);
        const points = meander(start, hut.doorstep);
        const box = colliderOf(hut);
        if (touches(points, box) || [SEARCH_CABIN, ...huts].some((other) => touches(points, colliderOf(other)))) continue;
        if (paths.some((path) => touches(path.points, box)) || touches(SEARCH_PATH, box)) continue;
        // Favours staying near the middle, with enough chance in it to look unplanned.
        const score = Math.hypot(x, z) + used * 2 + jitter * 3;
        if (!best || score < best.score) best = { hut, from, points, score };
      }
    }
    accept(best.hut, best.from, best.points);
    lastDistance = Math.hypot(best.hut.x, best.hut.z);
  }

  const radius = huts.reduce((max, hut) => Math.max(max, Math.hypot(hut.x, hut.z)), 0);
  return { huts, paths, radius: Math.max(FIRST_HUT_DISTANCE, radius) + HUT_DEPTH };
}

export interface WorldDimensions {
  /** Level ground, out beyond every cabin. */
  flatRadius: number;
  /** Where the boundary (mountains, sea, city, crater rim) begins and ends, whatever it's made of. */
  mountainInner: number;
  mountainOuter: number;
  /** How far from the middle anyone can walk: a little beyond the furthest place, and no further. */
  walkRadius: number;
}

/**
 * The size of every world, whatever it's made of, follows what's in it. The level ground reaches
 * `FLAT_MARGIN` beyond the furthest cabin (the village's radius already allows for the cabin
 * itself), the walk ends `WALK_MARGIN` beyond it, or at `MIN_WALK_RADIUS` for a very small village,
 * and the boundary starts close beyond the walk's end, `BOUNDARY_GAP` further out.
 */
export const FLAT_MARGIN = 6;
export const WALK_MARGIN = 12;
export const MIN_WALK_RADIUS = 40;
export const BOUNDARY_GAP = 6;

/** How far the level ground and the walk reach, for a village of this radius. Every environment sizes itself from this. */
export function walkableReach(villageRadius: number): { flatRadius: number; walkRadius: number } {
  return { flatRadius: villageRadius + FLAT_MARGIN, walkRadius: Math.max(MIN_WALK_RADIUS, villageRadius + WALK_MARGIN) };
}

/** How wide the mountain ring is, from its foot to the far side of its peaks. */
const MOUNTAIN_DEPTH = 300;

/** The valley: the mountains' foot just beyond the furthest anyone can walk. */
export function worldDimensions(villageRadius: number): WorldDimensions {
  const { flatRadius, walkRadius } = walkableReach(villageRadius);
  const mountainInner = walkRadius + BOUNDARY_GAP;
  return { flatRadius, mountainInner, mountainOuter: mountainInner + MOUNTAIN_DEPTH, walkRadius };
}

/** Ground height: level around the village, rolling further out, rising to the foothills at the walk's end. */
export function terrainHeight(x: number, z: number, dims: WorldDimensions): number {
  const r = Math.hypot(x, z);
  if (r <= dims.flatRadius) return 0;
  const rolling = smoothstep(dims.flatRadius, dims.flatRadius + 30, r);
  const foothill = smoothstep(Math.max(dims.flatRadius, dims.mountainInner - 24), dims.mountainInner + 30, r);
  return rolling * (fbm(x * 0.025, z * 0.025, 3, 17) - 0.35) * 5 + foothill * 10;
}
