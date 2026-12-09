/**
 * Furnishes a room's edges: corners first, then stretches of wall with nothing on them. Never in
 * front of a poster, nor where a door swings, and close enough to the walls to be out of the way.
 * Each comes in its own size and height, squat or tall, so that a room's plants don't look like a
 * row of the same one. The same for the same seed, so a page's rooms look the same each visit.
 */
import { mulberry32 } from '../util/random';
import { DOOR_WIDTH, type RoomPlan } from './rooms';

/** What placing needs to know about a style of decoration. */
export interface DecorKind {
  style: string;
  weight: number;
  radius: number;
  sizes: readonly [number, number];
  /** Upright stretch, on top of its size; none if left out. */
  stretch?: readonly [number, number];
  /** Its tallest at full size, in metres, so it's never made taller than {@link MAX_DECOR_HEIGHT}. */
  height?: number;
  places: readonly ('corner' | 'wall')[];
}

export interface DecorSpot {
  style: string;
  x: number;
  z: number;
  rotationY: number;
  /** Its size, every way, as a multiple of its full size. */
  scale: number;
  /** Upright only, on top of its scale: below 1 squat, above it tall. */
  stretch: number;
  /** Fixes its own shape. */
  seed: number;
  /** The floor it takes, at its size: stretching it upright doesn't change it. */
  radius: number;
}

/** Nothing is made taller than this, in metres, so it stays under the ceiling and in proportion. */
export const MAX_DECOR_HEIGHT = 2.2;

/** A door's swing reaches its own width out from the wall, either side. */
const DOOR_CLEARANCE = DOOR_WIDTH;
/** Kept clear either side of a poster. */
const POSTER_CLEARANCE = 0.25;
/** Kept between a decoration and the wall it stands against. */
const WALL_GAP = 0.08;
/** Kept between decorations. */
const APART = 0.3;
/** A wall's ends are the corners' to fill. */
const CORNER_ZONE = 1.2;

type Interval = [number, number];

interface Wall {
  /** Along the wall from one end to the other, as world coordinates. */
  from: number;
  to: number;
  /** Where along it, given how far out from the wall, in world x and z. */
  at(along: number, out: number): { x: number; z: number };
  /** Spans along it that are taken. */
  taken: Interval[];
}

function walls(plan: RoomPlan): Wall[] {
  const [halfW, halfL] = [plan.width / 2, plan.length / 2];
  const near = (a: number, b: number) => Math.abs(a - b) < 0.25;
  const left: Wall = { from: -halfL, to: halfL, at: (z, out) => ({ x: -halfW + out, z }), taken: [] };
  const right: Wall = { from: -halfL, to: halfL, at: (z, out) => ({ x: halfW - out, z }), taken: [] };
  const far: Wall = { from: -halfW, to: halfW, at: (x, out) => ({ x, z: -halfL + out }), taken: [] };
  const entrance: Wall = { from: -halfW, to: halfW, at: (x, out) => ({ x, z: halfL - out }), taken: [] };
  const take = (x: number, z: number, half: number) => {
    if (near(x, -halfW)) left.taken.push([z - half, z + half]);
    else if (near(x, halfW)) right.taken.push([z - half, z + half]);
    else if (near(z, -halfL)) far.taken.push([x - half, x + half]);
    else if (near(z, halfL)) entrance.taken.push([x - half, x + half]);
  };
  for (const poster of plan.posters) take(poster.x, poster.z, poster.page.widthM / 2 + POSTER_CLEARANCE);
  for (const door of plan.doors) take(door.x, door.z, DOOR_WIDTH / 2 + DOOR_CLEARANCE);
  return [left, right, far, entrance];
}

const isFree = (wall: Wall, span: Interval) => wall.taken.every(([a, b]) => b <= span[0] || a >= span[1]);

/** The free stretches of a wall, away from its corners. */
function gaps(wall: Wall): Interval[] {
  const out: Interval[] = [];
  let start = wall.from + CORNER_ZONE;
  for (const [a, b] of [...wall.taken].sort((p, q) => p[0] - q[0])) {
    if (a > start) out.push([start, Math.min(a, wall.to - CORNER_ZONE)]);
    start = Math.max(start, b);
  }
  if (start < wall.to - CORNER_ZONE) out.push([start, wall.to - CORNER_ZONE]);
  return out.filter(([a, b]) => b > a);
}

function pick(kinds: readonly DecorKind[], roll: number): DecorKind | undefined {
  const total = kinds.reduce((sum, kind) => sum + kind.weight, 0);
  let left = roll * total;
  for (const kind of kinds) {
    left -= kind.weight;
    if (left < 0) return kind;
  }
  return kinds[kinds.length - 1];
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

export function placeDecor(plan: RoomPlan, kinds: readonly DecorKind[], max: number, seed: number): DecorSpot[] {
  if (max <= 0 || !kinds.length) return [];
  const rng = mulberry32(seed);
  const [left, right, far, entrance] = walls(plan);
  type Candidate = { place: 'corner' | 'wall'; fits(radius: number): { x: number; z: number } | null };

  // A corner is a candidate if both its walls are clear far enough from it for the thing's size.
  const corners: Candidate[] = [
    [left, entrance, -1, 1],
    [right, entrance, 1, 1],
    [left, far, -1, -1],
    [right, far, 1, -1],
  ].map(([side, end, sx, sz]) => ({
    place: 'corner' as const,
    fits: (radius: number) => {
      const reach = (radius + WALL_GAP) * 2 + POSTER_CLEARANCE;
      const sideWall = side as Wall;
      const endWall = end as Wall;
      const alongSide: Interval = (sz as number) > 0 ? [sideWall.to - reach, sideWall.to] : [sideWall.from, sideWall.from + reach];
      const alongEnd: Interval = (sx as number) > 0 ? [endWall.to - reach, endWall.to] : [endWall.from, endWall.from + reach];
      if (!isFree(sideWall, alongSide) || !isFree(endWall, alongEnd)) return null;
      const inset = radius + WALL_GAP;
      return { x: (sx as number) * (plan.width / 2 - inset), z: (sz as number) * (plan.length / 2 - inset) };
    },
  }));

  // Along the walls: the middle of each stretch long enough, two in a long one.
  const along: Candidate[] = [];
  for (const wall of [left, right, far, entrance]) {
    for (const [a, b] of gaps(wall)) {
      const length = b - a;
      const centres = length > 3.2 ? [a + length / 3, a + (2 * length) / 3] : [(a + b) / 2];
      const room = centres.length > 1 ? length / 3 : length;
      for (const centre of centres) {
        along.push({
          place: 'wall',
          fits: (radius) => (radius * 2 + APART <= room ? wall.at(centre, radius + WALL_GAP) : null),
        });
      }
    }
  }

  // Heights are drawn from low, middle and high bands in turn, in a shuffled order, so a room
  // always has some short things and some tall.
  const bands = shuffle([0, 1, 2], rng);
  const spots: DecorSpot[] = [];
  for (const candidate of [...shuffle(corners, rng), ...shuffle(along, rng)]) {
    if (spots.length >= max) break;
    const allowed = kinds.filter((kind) => kind.places.includes(candidate.place));
    const kind = pick(allowed, rng());
    if (!kind) continue;
    const scale = kind.sizes[0] + rng() * (kind.sizes[1] - kind.sizes[0]);
    const rotationY = rng() * Math.PI * 2;
    const ownSeed = Math.floor(rng() * 2 ** 31);
    const [least, most] = kind.stretch ?? [1, 1];
    const band = (bands[spots.length % bands.length] + rng()) / bands.length;
    const ceiling = kind.height ? MAX_DECOR_HEIGHT / (kind.height * scale) : Infinity;
    const stretch = Math.min(least + band * (most - least), ceiling);
    const radius = kind.radius * scale;
    const at = candidate.fits(radius);
    if (!at) continue;
    if (spots.some((other) => Math.hypot(other.x - at.x, other.z - at.z) < other.radius + radius + APART)) continue;
    spots.push({ style: kind.style, ...at, rotationY, scale, stretch, seed: ownSeed, radius });
  }
  return spots;
}
