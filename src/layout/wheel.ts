/**
 * The other way to lay out a village: a wheel. A ring of path round the clearing is its hub, the
 * cabins stand round it in a circle facing in, and a straight path runs out to each like a spoke.
 * With more cabins than one circle holds well, they stand in up to three circles, each outer one's
 * cabins between the inner ones', so that every spoke passes between the cabins nearer in.
 *
 * Unlike the scattered layout, adding a cabin can move the others round the circle.
 */
import { pushOutOfBox, type Collider } from '../app/collision';
import { CENTER_NODE, HUT_DEPTH, HUT_WIDTH, SEARCH_CABIN, type HutPlacement, type PathEdge, type PathPoint, type VillagePlan } from './village';

/** The hub: a ring of path round the clearing, clear of the search cabin beside it. */
export const HUB_RADIUS = 17;
/** The nearest circle of cabins is at least this far out. */
const FIRST_RING = 26;
/** Between one circle and the next. */
const RING_STEP = 16;
/** Along a single circle, from one cabin's middle to the next. */
const SINGLE_SPACING = 11;
/** Along the first of several circles: room for two spokes to pass between each pair of cabins. */
const MULTI_SPACING = 22;
/** Up to this many, the cabins make one circle. */
const MAX_SINGLE_RING = 16;
const DOORSTEP_OFFSET = 1.4;
const PATH_OVERLAP = 0.05;
const HUB_SEGMENTS = 48;
/** Paths in from the hub to the middle, ahead of you and either side and behind, unless a cabin is there. */
const CONNECTORS = [Math.PI, Math.PI / 2, 0, -Math.PI / 2];
const PATH_CLEARANCE = 1.1;

const at = (angle: number, r: number): PathPoint => ({ x: Math.sin(angle) * r, z: Math.cos(angle) * r });

function line(a: PathPoint, b: PathPoint, steps = 8): PathPoint[] {
  return Array.from({ length: steps + 1 }, (_, i) => ({ x: a.x + ((b.x - a.x) * i) / steps, z: a.z + ((b.z - a.z) * i) / steps }));
}

/** A cabin at a point, its door facing the middle. */
function facingIn(index: number, angle: number, r: number): HutPlacement {
  const { x, z } = at(angle, r);
  const reach = HUT_DEPTH / 2 + DOORSTEP_OFFSET;
  return { index, x, z, rotationY: Math.atan2(-x, -z), doorstep: at(angle, r - reach) };
}

const box = (hut: HutPlacement): Collider => ({ x: hut.x, z: hut.z, halfWidth: HUT_WIDTH / 2, halfDepth: HUT_DEPTH / 2, rotationY: hut.rotationY });
const touches = (points: PathPoint[], hut: HutPlacement) => points.some((p) => pushOutOfBox(p, PATH_CLEARANCE, box(hut)) !== p);

/** The circles to stand `count` cabins in: each one's radius, and the angles of its cabins. */
export function wheelRings(count: number): { radius: number; angles: number[] }[] {
  if (count <= 0) return [];
  // Ahead of you first, where the first cabin of the scattered layout stands too.
  if (count <= MAX_SINGLE_RING) {
    const radius = Math.max(FIRST_RING, (count * SINGLE_SPACING) / (Math.PI * 2));
    return [{ radius, angles: Array.from({ length: count }, (_, i) => Math.PI + (i * Math.PI * 2) / count) }];
  }
  // Three circles: n, then n between them, then up to 2n between all of those.
  const n = Math.ceil(count / 4);
  const step = (Math.PI * 2) / n;
  const first = Math.max(FIRST_RING, (n * MULTI_SPACING) / (Math.PI * 2));
  const angles = [
    Array.from({ length: n }, (_, i) => Math.PI + i * step),
    Array.from({ length: n }, (_, i) => Math.PI + (i + 0.5) * step),
    Array.from({ length: 2 * n }, (_, i) => Math.PI + (Math.floor(i / 2) + (i % 2 ? 0.75 : 0.25)) * step),
  ];
  let left = count;
  return angles.map((ring, k) => {
    const taken = ring.slice(0, Math.min(ring.length, left));
    left -= taken.length;
    return { radius: first + k * RING_STEP, angles: taken };
  }).filter((ring) => ring.angles.length);
}

/** Cabins in circles round a hub, each reached by a spoke. `searchCabin` keeps the hub's paths in clear of it. */
export function layoutWheel(count: number, searchCabin: HutPlacement | null = SEARCH_CABIN): VillagePlan {
  const huts: HutPlacement[] = [];
  const paths: PathEdge[] = [];
  for (const ring of wheelRings(count)) {
    for (const angle of ring.angles) {
      const hut = facingIn(huts.length, angle, ring.radius);
      huts.push(hut);
      // From the hub straight out to the doorstep, then on to the foot of the door.
      const reach = HUT_DEPTH / 2 - PATH_OVERLAP;
      paths.push({ from: CENTER_NODE, to: hut.index, points: [...line(at(angle, HUB_RADIUS), hut.doorstep), at(angle, ring.radius - reach)] });
    }
  }
  if (count > 0) {
    // The hub itself, all the way round.
    paths.push({ from: CENTER_NODE, to: CENTER_NODE, points: Array.from({ length: HUB_SEGMENTS + 1 }, (_, i) => at((i / HUB_SEGMENTS) * Math.PI * 2, HUB_RADIUS)) });
    for (const angle of CONNECTORS) {
      const connector = line({ x: 0, z: 0 }, at(angle, HUB_RADIUS));
      if (searchCabin && touches(connector, searchCabin)) continue;
      paths.push({ from: CENTER_NODE, to: CENTER_NODE, points: connector });
    }
  }
  const furthest = huts.reduce((max, hut) => Math.max(max, Math.hypot(hut.x, hut.z)), 0);
  return { huts, paths, radius: Math.max(HUB_RADIUS, furthest) + HUT_DEPTH };
}
