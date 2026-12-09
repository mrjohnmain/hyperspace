/**
 * Where creatures may go: inside the walk, out of the clearing where you start and the other
 * villages' clearings, clear of cabins (the search cabin's plot too, before there's been a search),
 * trees, rocks and the like, and, when they choose where to stop, off the middle of paths and away
 * from doorsteps. Solid things are kept in a coarse grid, so that checking a creature's next step
 * each frame looks at only the few things near it, and allocates nothing.
 */
import type { Collider } from '../../app/collision';
import { SEARCH_CABIN, SEARCH_PATH, type PathPoint, type VillagePlan, type WorldDimensions } from '../../layout/village';
import type { Rng } from '../../util/random';

/** The clearing you start in, with the podium, is left to people. */
export const START_CLEAR = 10;
/** How far inside the walk's end creatures keep. */
export const EDGE_MARGIN = 1.5;
/** How wide the band round the walk's end is, for creatures that keep to the edge. */
export const EDGE_BAND = 9;
/** Where they stop keeps this far from a path's middle, and from a doorstep. */
const PATH_KEEP = 1.1;
const DOORSTEP_KEEP = 2;
const CELL = 8;
/** Lines are checked at points this far apart. */
const LINE_STEP = 0.5;

export type Zone = 'anywhere' | 'edge';

interface Solid {
  x: number;
  z: number;
  halfWidth: number;
  halfDepth: number;
  cos: number;
  sin: number;
}

export interface Ground {
  readonly walkRadius: number;
  /** Whether a creature this wide, standing here, would be in something solid or beyond the walk. */
  blocked(x: number, z: number, radius: number): boolean;
  /** Whether it may stop here: in its zone, not blocked, off the paths and out of the clearings. */
  open(x: number, z: number, radius: number, zone: Zone): boolean;
  /** Whether it can go straight from one point to another without running into anything. */
  clearLine(ax: number, az: number, bx: number, bz: number, radius: number): boolean;
  /** Somewhere it may stop, at random, or null if none was found. */
  randomSpot(rng: Rng, radius: number, zone: Zone, near?: { x: number; z: number; within: number }): { x: number; z: number } | null;
  /** How far from the middle a zone reaches, inner and outer. */
  zoneRange(zone: Zone, radius: number): readonly [number, number];
}

function distanceToSegment(px: number, pz: number, a: PathPoint, b: PathPoint): number {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const lengthSq = dx * dx + dz * dz;
  const t = lengthSq ? Math.max(0, Math.min(1, ((px - a.x) * dx + (pz - a.z) * dz) / lengthSq)) : 0;
  return Math.hypot(px - (a.x + dx * t), pz - (a.z + dz * t));
}

export function createGround(village: VillagePlan, dims: WorldDimensions, solids: readonly Collider[]): Ground {
  const walkRadius = dims.walkRadius;
  const cells = new Map<number, Solid[]>();
  const key = (cx: number, cz: number) => (cx + 2048) * 4096 + (cz + 2048);
  for (const box of [...solids, { x: SEARCH_CABIN.x, z: SEARCH_CABIN.z, halfWidth: 3, halfDepth: 2.5, rotationY: SEARCH_CABIN.rotationY }]) {
    const solid: Solid = { x: box.x, z: box.z, halfWidth: box.halfWidth, halfDepth: box.halfDepth, cos: Math.cos(box.rotationY), sin: Math.sin(box.rotationY) };
    // In every cell that a creature touching it could stand in.
    const reach = Math.hypot(box.halfWidth, box.halfDepth) + 2;
    for (let cx = Math.floor((box.x - reach) / CELL); cx <= Math.floor((box.x + reach) / CELL); cx++) {
      for (let cz = Math.floor((box.z - reach) / CELL); cz <= Math.floor((box.z + reach) / CELL); cz++) {
        const list = cells.get(key(cx, cz)) ?? [];
        list.push(solid);
        cells.set(key(cx, cz), list);
      }
    }
  }
  const paths = [...village.paths.map((edge) => edge.points), SEARCH_PATH];
  const doorsteps = [...village.huts, SEARCH_CABIN].map((hut) => hut.doorstep);
  const clearings = village.clearings ?? [];

  const blocked = (x: number, z: number, radius: number): boolean => {
    if (x * x + z * z > (walkRadius - radius) ** 2) return true;
    const list = cells.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return false;
    for (const s of list) {
      const dx = x - s.x;
      const dz = z - s.z;
      // Into the box's own frame, as the player's collisions do.
      const lx = Math.abs(dx * s.cos - dz * s.sin);
      const lz = Math.abs(dx * s.sin + dz * s.cos);
      const ox = Math.max(0, lx - s.halfWidth);
      const oz = Math.max(0, lz - s.halfDepth);
      if (ox * ox + oz * oz < radius * radius) return true;
    }
    return false;
  };

  const zoneRange = (zone: Zone, radius: number): readonly [number, number] => {
    const outer = walkRadius - EDGE_MARGIN - radius;
    return [zone === 'edge' ? Math.max(START_CLEAR, outer - EDGE_BAND) : START_CLEAR, outer];
  };

  const open = (x: number, z: number, radius: number, zone: Zone): boolean => {
    const [inner, outer] = zoneRange(zone, radius);
    const r = Math.hypot(x, z);
    if (r < inner || r > outer) return false;
    if (blocked(x, z, radius + 0.3)) return false;
    if (clearings.some((c) => Math.hypot(c.x - x, c.z - z) < c.radius + radius)) return false;
    if (doorsteps.some((d) => Math.hypot(d.x - x, d.z - z) < DOORSTEP_KEEP + radius)) return false;
    return !paths.some((points) => points.some((point, i) => i > 0 && distanceToSegment(x, z, points[i - 1], point) < PATH_KEEP + radius));
  };

  const clearLine = (ax: number, az: number, bx: number, bz: number, radius: number): boolean => {
    const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / LINE_STEP));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      if (blocked(ax + (bx - ax) * t, az + (bz - az) * t, radius + 0.15)) return false;
    }
    return true;
  };

  const randomSpot: Ground['randomSpot'] = (rng, radius, zone, near) => {
    const [inner, outer] = zoneRange(zone, radius);
    if (outer <= inner) return null;
    for (let tries = 0; tries < 80; tries++) {
      let x: number;
      let z: number;
      if (near) {
        const angle = rng() * Math.PI * 2;
        const distance = near.within * Math.sqrt(rng());
        x = near.x + Math.cos(angle) * distance;
        z = near.z + Math.sin(angle) * distance;
      } else {
        // Evenly over the ring.
        const r = Math.sqrt(inner * inner + rng() * (outer * outer - inner * inner));
        const angle = rng() * Math.PI * 2;
        x = Math.cos(angle) * r;
        z = Math.sin(angle) * r;
      }
      if (open(x, z, radius, zone)) return { x, z };
    }
    return null;
  };

  return { walkRadius, blocked, open, clearLine, randomSpot, zoneRange };
}
