/**
 * The landscape as several villages: your own in the middle, as it always was, and around it a
 * smaller one for each of your feeds and each friend who shares links with you. Each stands in its
 * own clearing, with a signpost naming it, and a fingerpost in your clearing points the way to
 * every one. Adding or removing one never moves your own cabins.
 */
import { pushOutOfBox } from '../app/collision';
import { layoutWheel } from './wheel';
import { CENTER_NODE, HUT_DEPTH, HUT_WIDTH, layoutVillage, SEARCH_CABIN, type HutPlacement, type PathEdge, type PathPoint, type VillagePlan } from './village';

export type ClusterKind = 'home' | 'feed' | 'friend';

export interface ClusterSpec {
  /** Stable across rebuilds, such as 'feed:3' or 'friend:12', so a cluster keeps its place. */
  key: string;
  kind: ClusterKind;
  /** As its signpost reads: "Alex's links", "BBC News". */
  title: string;
  count: number;
}

export interface Signpost {
  x: number;
  z: number;
  /** Faces this way: towards whoever comes from the middle of the land. */
  rotationY: number;
}

export interface ClusterPlan {
  key: string;
  kind: ClusterKind;
  title: string;
  /** The middle of its clearing. */
  centre: PathPoint;
  /** Its cabins and paths, in world coordinates. A cabin's `index` is its place among all cabins, home first. */
  village: VillagePlan;
  /** The board naming it, at the edge of its clearing nearest home. Null for home, which needs none. */
  signpost: Signpost | null;
  /** Where to stand on arriving by "jump to": in its clearing, looking at its first cabin. */
  arrival: { x: number; z: number; facing: PathPoint };
}

export interface LandPlan {
  clusters: ClusterPlan[];
  /** Every cabin, in index order: home's first, then each other cluster's in turn. */
  huts: HutPlacement[];
  paths: PathEdge[];
  /** Beyond this, from the middle, no cabin stands. */
  radius: number;
  /** Other villages' clearings and signs, kept open. */
  clearings: { x: number; z: number; radius: number }[];
  /** In home's clearing: an arm pointing to each other cluster. */
  fingerpost: { x: number; z: number; arms: { key: string; title: string; angle: number; distance: number }[] };
}

/** Between one village's furthest cabin and the next's: near enough to see one from another. */
const CLUSTER_GAP = 6;
/** A path between villages keeps this far from any cabin. */
const LINK_CLEARANCE = 1.4;
/** A path between villages has a point this often, so that it follows the lie of the land. */
const LINK_STEP = 3;

/** How each village's cabins stand: scattered along branching paths, or in a circle round a hub. */
export type VillageLayout = 'scattered' | 'wheel';
export const VILLAGE_LAYOUTS: readonly VillageLayout[] = ['scattered', 'wheel'];
/** The sign stands this far out from a village's clearing, towards home. */
const SIGNPOST_OUT = 9;
/** Kept open round another village's clearing, where you arrive, and round its sign. */
const OPEN_CLEARING = 8;
const OPEN_SIGN = 2.5;
/** The board stands this far to the side of where the path comes in, so it's beside the path, not across it. */
export const SIGN_ASIDE = 2.9;
/**
 * The fingerpost stands in home's clearing, ahead and a little to the right of where you start, so
 * it's in view as you arrive: clear of the podium, the path ahead and the search cabin's, on the left.
 */
const FINGERPOST = { x: 3.2, z: -4 };
/** Angles tried for the next cluster round the ring: to either side of where you first look first, then the diagonals, behind and ahead last. */
const ANGLE_STEPS = 36;
const PREFERRED_ANGLES = Array.from({ length: ANGLE_STEPS }, (_, i) => (i * Math.PI * 2) / ANGLE_STEPS).sort(
  // x = sin(a), z = cos(a): the sides are where cos(a) is 0; ties go to the right.
  (a, b) => Math.abs(Math.cos(a)) - Math.abs(Math.cos(b)) || Math.sin(b) - Math.sin(a),
);

/** Half the width kept clear for the way into a village, from its edge to its middle. */
const ENTRY_HALF_WIDTH = 2.2;
/** Directions tried for the way in. */
const ENTRY_STEPS = 72;

/**
 * The direction (as an angle, x = sin, z = cos) from a village's middle out past its cabins that's
 * clearest: a way in, wide enough to walk, that passes no cabin. Where none is wholly clear, the
 * one that passes fewest.
 */
export function entryAngle(plan: VillagePlan): number {
  const boxes = plan.huts.map((hut) => ({ x: hut.x, z: hut.z, halfWidth: HUT_WIDTH / 2, halfDepth: HUT_DEPTH / 2, rotationY: hut.rotationY }));
  let best = 0;
  let fewest = Infinity;
  for (let i = 0; i < ENTRY_STEPS; i++) {
    const angle = (i / ENTRY_STEPS) * Math.PI * 2;
    let blocked = 0;
    for (let r = 2; r <= plan.radius + 2; r += 1.5) {
      const p = { x: Math.sin(angle) * r, z: Math.cos(angle) * r };
      if (boxes.some((b) => pushOutOfBox(p, ENTRY_HALF_WIDTH, b) !== p)) blocked++;
    }
    if (blocked < fewest) {
      fewest = blocked;
      best = angle;
      if (blocked === 0) break;
    }
  }
  return best;
}

/** Turns a village about its middle, by `by` (from z towards x): what's at angle a goes to a + by. */
function turn(plan: VillagePlan, by: number): VillagePlan {
  const [c, s] = [Math.cos(by), Math.sin(by)];
  const at = (p: PathPoint) => ({ x: p.x * c + p.z * s, z: p.z * c - p.x * s });
  const huts = plan.huts.map((hut) => ({ ...hut, ...at(hut), rotationY: hut.rotationY + by, doorstep: at(hut.doorstep) }));
  const paths = plan.paths.map((path) => ({ ...path, points: path.points.map(at) }));
  return { huts, paths, radius: plan.radius };
}

function shift(plan: VillagePlan, by: PathPoint, indexFrom: number): VillagePlan {
  const at = (p: PathPoint) => ({ x: p.x + by.x, z: p.z + by.z });
  const huts = plan.huts.map((hut) => ({ ...hut, index: hut.index + indexFrom, ...at(hut), doorstep: at(hut.doorstep) }));
  const node = (n: number) => (n < 0 ? n : n + indexFrom);
  const paths = plan.paths.map((path) => ({ from: node(path.from), to: node(path.to), points: path.points.map(at) }));
  return { huts, paths, radius: plan.radius };
}

/** Turns tried from facing home, for a sign that would otherwise stand on a cabin. */
const SIGN_TURNS = [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75];

/** At the edge of a village, on the side towards home, facing home, so it's read on the way there. */
function signFor(centre: PathPoint, radius: number, huts: HutPlacement[]): Signpost {
  const home = Math.atan2(-centre.x, -centre.z);
  const boxes = huts.map((hut) => ({ x: hut.x, z: hut.z, halfWidth: HUT_WIDTH / 2, halfDepth: HUT_DEPTH / 2, rotationY: hut.rotationY }));
  // Just outside the village, at the mouth of its way in.
  const out = Math.max(SIGNPOST_OUT, radius + 1);
  for (const turn of SIGN_TURNS) {
    const angle = home + turn;
    const spot = { x: centre.x + Math.sin(angle) * out, z: centre.z + Math.cos(angle) * out };
    const rotationY = Math.atan2(-spot.x, -spot.z);
    // The board, to the side of the spot, must be clear too.
    const board = { x: spot.x + Math.cos(rotationY) * SIGN_ASIDE, z: spot.z - Math.sin(rotationY) * SIGN_ASIDE };
    if ([spot, board].every((p) => boxes.every((b) => pushOutOfBox(p, OPEN_SIGN + 1, b) === p))) return { ...spot, rotationY };
  }
  const spot = { x: centre.x + Math.sin(home) * (radius + 2), z: centre.z + Math.cos(home) * (radius + 2) };
  return { ...spot, rotationY: Math.atan2(-spot.x, -spot.z) };
}

const straight = (a: PathPoint, b: PathPoint): PathPoint[] => {
  const steps = Math.max(2, Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / LINK_STEP));
  // Ending exactly where it's going, so that it meets what's there without a gap.
  return Array.from({ length: steps + 1 }, (_, i) => (i === steps ? { x: b.x, z: b.z } : { x: a.x + ((b.x - a.x) * i) / steps, z: a.z + ((b.z - a.z) * i) / steps }));
};

/**
 * Paths so that you can walk from one village to another: to each other village's sign from
 * whichever doorstep, or middle, of a village already joined up is nearest, and on from the sign
 * into the village, to its nearest doorstep or its middle. Each is a straight way that passes no
 * cabin; where none does, that stretch is left for the open grass.
 */
type Box = { x: number; z: number; halfWidth: number; halfDepth: number; rotationY: number };
const boxOf = (hut: HutPlacement): Box => ({ x: hut.x, z: hut.z, halfWidth: HUT_WIDTH / 2, halfDepth: HUT_DEPTH / 2, rotationY: hut.rotationY });
/** Anywhere on a village's own paths will do to set off from, or arrive at. */
const onPaths = (centre: PathPoint, village: VillagePlan) => [centre, ...village.huts.map((hut) => hut.doorstep), ...village.paths.flatMap((path) => path.points)];

/**
 * The paths for one more village: to its sign from whichever point on the paths already joined up
 * is nearest, by a straight way that passes no cabin, and on from the sign into the village, to its
 * middle where its own paths meet (or failing that its nearest path). Null if no way to its sign is clear.
 */
function linkTo(joined: PathPoint[], boxes: Box[], sign: PathPoint, centre: PathPoint, village: VillagePlan): PathEdge[] | null {
  const clear = (points: PathPoint[]) => points.every((p) => boxes.every((b) => pushOutOfBox(p, LINK_CLEARANCE, b) === p));
  const nearest = (points: PathPoint[]) => [...points].sort((a, b) => Math.hypot(a.x - sign.x, a.z - sign.z) - Math.hypot(b.x - sign.x, b.z - sign.z));
  // A stretch leaving a doorstep is clear of that cabin only beyond the step.
  const way = nearest(joined).map((from) => straight(from, sign)).find((points) => clear(points.slice(1)));
  if (!way) return null;
  const middle = straight(sign, centre);
  const into = clear(middle) ? middle : nearest(onPaths(centre, village)).map((to) => straight(sign, to)).find((points) => clear(points.slice(0, -1)));
  return [way, ...(into ? [into] : [])].map((points) => ({ from: CENTER_NODE, to: CENTER_NODE, points }));
}

function arrivalOf(centre: PathPoint, village: VillagePlan, from: PathPoint): ClusterPlan['arrival'] {
  const first = village.huts[0];
  if (first) return { x: centre.x, z: centre.z, facing: { x: first.x, z: first.z } };
  // Nothing there yet: stand in its clearing, facing away from home.
  return { x: centre.x, z: centre.z, facing: { x: centre.x * 2 - from.x, z: centre.z * 2 - from.z } };
}

/**
 * Lays out home, then each other cluster round it in the order given, each in the first place on
 * a ring where it overlaps none before it, the ring widening until one is found.
 */
export function layoutLand(specs: ClusterSpec[], layout: VillageLayout = 'scattered'): LandPlan {
  const villageOf = (count: number, home: boolean) => (layout === 'wheel' ? layoutWheel(count, home ? SEARCH_CABIN : null) : layoutVillage(count));
  const home = specs.find((spec) => spec.kind === 'home') ?? { key: 'home', kind: 'home' as const, title: '', count: 0 };
  const others = specs.filter((spec) => spec !== home);
  const homeVillage = villageOf(home.count, true);
  const clusters: ClusterPlan[] = [
    { key: home.key, kind: 'home', title: home.title, centre: { x: 0, z: 0 }, village: homeVillage, signpost: null, arrival: arrivalOf({ x: 0, z: 0 }, homeVillage, { x: 0, z: 1 }) },
  ];
  let next = home.count;
  const placed: { centre: PathPoint; radius: number }[] = [{ centre: { x: 0, z: 0 }, radius: homeVillage.radius }];
  const boxes: Box[] = [...homeVillage.huts, SEARCH_CABIN].map(boxOf);
  const joined: PathPoint[] = onPaths({ x: 0, z: 0 }, homeVillage);
  const linkPaths: PathEdge[] = [];
  /** Too many rings out, and a village stands wherever there's room, path or no path. */
  const RINGS_FOR_A_PATH = 4;
  for (const spec of others) {
    const local = villageOf(spec.count, false);
    const entry = entryAngle(local);
    let chosen: { centre: PathPoint; village: VillagePlan; signpost: Signpost; links: PathEdge[] } | null = null;
    for (let ring = homeVillage.radius + local.radius + CLUSTER_GAP, tries = 0; !chosen; ring += CLUSTER_GAP, tries++) {
      for (const angle of PREFERRED_ANGLES) {
        const centre = { x: Math.sin(angle) * ring, z: Math.cos(angle) * ring };
        if (!placed.every((other) => Math.hypot(other.centre.x - centre.x, other.centre.z - centre.z) >= other.radius + local.radius + CLUSTER_GAP)) continue;
        // Turned so that its clearest way in faces home, for the path from home to come in by.
        const facingHome = Math.atan2(-centre.x, -centre.z);
        const village = shift(turn(local, facingHome - entry), centre, next);
        const signpost = signFor(centre, local.radius, village.huts);
        // Only where a path from the villages already joined up can reach its sign, unless none can.
        const links = linkTo(joined, [...boxes, ...village.huts.map(boxOf)], signpost, centre, village);
        if (links || tries >= RINGS_FOR_A_PATH) {
          chosen = { centre, village, signpost, links: links ?? [] };
          break;
        }
      }
    }
    const { centre, village, signpost } = chosen;
    next += spec.count;
    placed.push({ centre, radius: local.radius });
    boxes.push(...village.huts.map(boxOf));
    linkPaths.push(...chosen.links);
    // Further villages may join on from this one, at its sign or anywhere on its paths.
    joined.push({ x: signpost.x, z: signpost.z }, ...onPaths(centre, village));
    clusters.push({ key: spec.key, kind: spec.kind, title: spec.title, centre, village, signpost, arrival: arrivalOf(centre, village, { x: 0, z: 0 }) });
  }
  const huts = clusters.flatMap((cluster) => cluster.village.huts);
  const paths = [...clusters.flatMap((cluster) => cluster.village.paths), ...linkPaths];
  const radius = placed.reduce((max, p) => Math.max(max, Math.hypot(p.centre.x, p.centre.z) + p.radius), 0);
  const arms = clusters.slice(1).map((cluster) => ({
    key: cluster.key,
    title: cluster.title,
    angle: Math.atan2(cluster.centre.x - FINGERPOST.x, cluster.centre.z - FINGERPOST.z),
    distance: Math.hypot(cluster.centre.x - FINGERPOST.x, cluster.centre.z - FINGERPOST.z),
  }));
  const clearings = clusters.slice(1).flatMap((cluster) => [
    { ...cluster.centre, radius: OPEN_CLEARING },
    ...(cluster.signpost
      ? [
          { x: cluster.signpost.x, z: cluster.signpost.z, radius: OPEN_SIGN },
          { x: cluster.signpost.x + Math.cos(cluster.signpost.rotationY) * SIGN_ASIDE, z: cluster.signpost.z - Math.sin(cluster.signpost.rotationY) * SIGN_ASIDE, radius: OPEN_SIGN },
        ]
      : []),
  ]);
  return { clusters, huts, paths, radius, clearings, fingerpost: { ...FINGERPOST, arms } };
}
