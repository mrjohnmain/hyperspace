/**
 * Plants trees where people go: beside the cabins, along the paths and round the clearing, rather
 * than out across the empty valley. At random, but the same for the same seed, and never on a
 * cabin's plot, across a path, in the clearing or crowding another tree.
 */
import { pushOutOfBox, type Collider } from '../app/collision';
import { mulberry32 } from '../util/random';
import { HUT_DEPTH, HUT_WIDTH, SEARCH_CABIN, SEARCH_PATH, type HutPlacement, type PathPoint, type VillagePlan, type WorldDimensions } from './village';

/** The clearing and podium stay open, with room to walk round them. */
const CLEARING_RADIUS = 14;
/** Trees stay on the level ground the village stands on, short of where the hills begin. */
const BEYOND_FLAT = 4;
/** From a cabin's middle to its furthest corner. */
const HUT_REACH = Math.hypot(HUT_WIDTH, HUT_DEPTH) / 2;
/** How far beyond the space a tree must keep, it may stand from what it grows beside. */
const NEAR_HUT = 6;
const NEAR_PATH = 5;
const NEAR_CLEARING = 7;
/** How the trees are shared between growing beside cabins, along paths and round the clearing. */
const BESIDE_HUT = 0.6;
const BESIDE_PATH = 0.25;
/** Space kept between a tree's branches and a cabin. */
const HUT_CLEARANCE = 1.5;
/** Half a path's width, and a little more, so that branches don't hang over it. */
const PATH_CLEARANCE = 1.25;
/** Neighbouring trees may overlap their branches this much. */
const CROWDING = 0.75;
const TRIES_PER_TREE = 60;

/** What placing needs to know about a style of tree. */
export interface TreeKind {
  style: string;
  weight: number;
  spread: number;
  sizes: readonly [number, number];
}

export interface TreeSpot {
  x: number;
  z: number;
  style: string;
  /** A multiple of the style's full size. */
  scale: number;
  rotationY: number;
  /** Fixes the tree's own shape. */
  seed: number;
}

function distanceToSegment(p: PathPoint, a: PathPoint, b: PathPoint): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.z - a.z) * dz) / lengthSq)) : 0;
  return Math.hypot(p.x - (a.x + dx * t), p.z - (a.z + dz * t));
}

function nearPath(p: PathPoint, reach: number, paths: PathPoint[][]): boolean {
  return paths.some((points) => points.some((point, i) => i > 0 && distanceToSegment(p, points[i - 1], point) < reach));
}

const hutBox = (hut: HutPlacement): Collider => ({ x: hut.x, z: hut.z, halfWidth: HUT_WIDTH / 2, halfDepth: HUT_DEPTH / 2, rotationY: hut.rotationY });

function pick(kinds: readonly TreeKind[], roll: number): TreeKind {
  const total = kinds.reduce((sum, kind) => sum + kind.weight, 0);
  let left = roll * total;
  for (const kind of kinds) {
    left -= kind.weight;
    if (left < 0) return kind;
  }
  return kinds[kinds.length - 1];
}

/**
 * Up to `count` trees. Fewer come back if there isn't room for them all. The search cabin's plot and
 * path are kept clear even before there's been a search.
 */
export function placeTrees(count: number, seed: number, village: VillagePlan, dims: WorldDimensions, kinds: readonly TreeKind[]): TreeSpot[] {
  if (count <= 0 || !kinds.length) return [];
  const rng = mulberry32(seed);
  const huts = [...village.huts, SEARCH_CABIN].map(hutBox);
  const paths = [...village.paths.map((edge) => edge.points), SEARCH_PATH];
  const pathPoints = paths.flat();
  const outer = dims.flatRadius + BEYOND_FLAT;
  const spots: (TreeSpot & { reach: number })[] = [];
  for (let tries = 0; spots.length < count && tries < count * TRIES_PER_TREE; tries++) {
    const kind = pick(kinds, rng());
    const scale = kind.sizes[0] + rng() * (kind.sizes[1] - kind.sizes[0]);
    const rotationY = rng() * Math.PI * 2;
    const treeSeed = Math.floor(rng() * 2 ** 31);
    const reach = kind.spread * scale;
    // Somewhere just beyond the space it has to keep from what it grows beside.
    const where = rng();
    const angle = rng() * Math.PI * 2;
    const out = rng();
    let p: PathPoint;
    if (where < BESIDE_HUT) {
      const hut = huts[Math.floor(rng() * huts.length)];
      const distance = HUT_REACH + reach + HUT_CLEARANCE + out * NEAR_HUT;
      p = { x: hut.x + Math.cos(angle) * distance, z: hut.z + Math.sin(angle) * distance };
    } else if (where < BESIDE_HUT + BESIDE_PATH) {
      const point = pathPoints[Math.floor(rng() * pathPoints.length)];
      const distance = reach * 0.6 + PATH_CLEARANCE + out * NEAR_PATH;
      p = { x: point.x + Math.cos(angle) * distance, z: point.z + Math.sin(angle) * distance };
    } else {
      const distance = CLEARING_RADIUS + reach + out * NEAR_CLEARING;
      p = { x: Math.cos(angle) * distance, z: Math.sin(angle) * distance };
    }
    const r = Math.hypot(p.x, p.z);
    if (r < CLEARING_RADIUS || r > outer) continue;
    if (huts.some((box) => pushOutOfBox(p, reach + HUT_CLEARANCE, box) !== p)) continue;
    if (nearPath(p, reach * 0.6 + PATH_CLEARANCE, paths)) continue;
    if (village.clearings?.some((open) => Math.hypot(open.x - p.x, open.z - p.z) < open.radius + reach)) continue;
    if (spots.some((other) => Math.hypot(other.x - p.x, other.z - p.z) < (other.reach + reach) * CROWDING)) continue;
    spots.push({ ...p, style: kind.style, scale, rotationY, seed: treeSeed, reach });
  }
  // More than will grow beside things, as a dense setting asks: the rest spread over the open
  // ground, so that dense is a wood. Fewer never get this far, so they're as they always were.
  for (let tries = 0; spots.length < count && tries < count * TRIES_PER_TREE; tries++) {
    const kind = pick(kinds, rng());
    const scale = kind.sizes[0] + rng() * (kind.sizes[1] - kind.sizes[0]);
    const rotationY = rng() * Math.PI * 2;
    const treeSeed = Math.floor(rng() * 2 ** 31);
    const reach = kind.spread * scale;
    // Evenly over the ground, out to where the level ground ends.
    const r = Math.sqrt(CLEARING_RADIUS ** 2 + rng() * (outer ** 2 - CLEARING_RADIUS ** 2));
    const angle = rng() * Math.PI * 2;
    const p = { x: Math.cos(angle) * r, z: Math.sin(angle) * r };
    if (huts.some((box) => pushOutOfBox(p, reach + HUT_CLEARANCE, box) !== p)) continue;
    if (nearPath(p, reach * 0.6 + PATH_CLEARANCE, paths)) continue;
    if (village.clearings?.some((open) => Math.hypot(open.x - p.x, open.z - p.z) < open.radius + reach)) continue;
    if (spots.some((other) => Math.hypot(other.x - p.x, other.z - p.z) < (other.reach + reach) * CROWDING)) continue;
    spots.push({ ...p, style: kind.style, scale, rotationY, seed: treeSeed, reach });
  }
  return spots.map(({ reach: _reach, ...spot }) => spot);
}
