/**
 * The contract every creature keeps. A creature style says where it lives (environments, by name),
 * how many of it there are beside the others there, how big it is, how it gets about (walking,
 * hopping, scuttling, flying round or hovering), whether it shies away from people, and how it's
 * made: low-poly pieces coloured from its own palette, with a few parts (legs, wings, a head, a
 * tail) that move by being turned, bobbed or pulsed about a pivot, which costs nothing to draw.
 *
 * Every creature of every style shares two materials, one lit and one glowing (eyes, an alien's
 * antennae), its colours being in its vertices, and every creature of a style shares its geometry,
 * so a creature is a handful of small draw calls. Models face +z, their feet at the origin, in
 * metres at full size.
 *
 * Styles are found automatically: any module in ./styles whose default export is an adapter is
 * registered. See ./registry.ts.
 */
import type { ModelBuilder, Vec3 } from '../lowPoly';

export type { Vec3 } from '../lowPoly';

/**
 * How it gets about. `walk`, `hop` and `scuttle` keep to the ground, wandering and pausing; `fly`
 * circles overhead and may come down to land (or perch on a tree); `hover` drifts a little above
 * the ground, like a walker that never touches it.
 */
export type Gait = 'walk' | 'hop' | 'scuttle' | 'fly' | 'hover';

/** How a moving part moves. Angles are in radians, distances in metres, rates in cycles a second. */
export interface PartMotion {
  /**
   * - `stride`: swings with its steps (a leg), as far as `amount` either way, only while moving.
   * - `flap`: beats while flying (a wing); folded to `rest` on the ground.
   * - `peck`: dips by `amount` while it grazes or pecks at the ground (a head).
   * - `sway`: swings to and fro all the time (a tail, a head looking round, antennae).
   * - `bob`: rises and falls by `amount` all the time.
   * - `spin`: turns round and round, `rate` turns a second.
   * - `pulse`: swells and shrinks by `amount` (a glow).
   */
  kind: 'stride' | 'flap' | 'peck' | 'sway' | 'bob' | 'spin' | 'pulse';
  /** The axis it turns about, or bobs along: x (side to side) unless given. */
  axis?: 'x' | 'y' | 'z';
  amount: number;
  /** Where in its cycle it starts, in turns: 0.5 is opposite, for the other leg. */
  phase?: number;
  /** Cycles a second, for those that keep their own time (1 unless given). */
  rate?: number;
  /** A wing's angle when folded, on the ground. */
  rest?: number;
  /** How far a wing (spread along x) still reaches when folded, as a fraction: 1 unless given. */
  fold?: number;
}

/** The pieces a creature is made of, coloured by name from its palette, and the parts that move. */
export interface CreatureBuilder extends ModelBuilder<string> {
  /** A faceted ball, stretched to these radii: a body, a head, an eye. `detail` 0 is coarsest. */
  ball(at: Vec3, radii: Vec3, color: string, detail?: number): void;
  /** A box of this size, centred on `at`, turned `yaw` about the upright. */
  box(at: Vec3, size: Vec3, color: string, yaw?: number): void;
  /** A flat shape through these points, seen from both sides: a wing, a fin, an ear. */
  plate(points: readonly Vec3[], color: string): void;
  /** A part that moves, made by `build` about its pivot (its origin), which is fixed to the body at `pivot`. */
  part(pivot: Vec3, motion: PartMotion, build: (part: CreatureBuilder) => void): void;
}

export interface Flight {
  /** How high it flies, above the ground, from lowest to highest. */
  altitude: readonly [number, number];
  /** How wide the circles it flies round are (their radius), from smallest to largest. */
  circle: readonly [number, number];
  /** The chance, each time round, that it comes down to land. 0 never lands. */
  lands: number;
  /** Lands on the top of a tree, where there are trees, rather than on the ground. */
  perches?: boolean;
  /** How hard its wings beat while circling, from 0 (gliding) to 1; climbing, they beat hard. */
  cruiseFlap?: number;
  /** How far it leans forward in flight, in radians, for one that sits upright, as an owl does. */
  pitch?: number;
  /** How long it stays down once landed, in seconds. */
  groundTime?: readonly [number, number];
}

export interface CreatureAdapter {
  /** A name for the style, unique among them, such as 'deer'. */
  readonly style: string;
  /** False keeps it out of the world. */
  readonly display: boolean;
  /** The environments it lives in, by name, such as 'mountains'. */
  readonly habitats: readonly string[];
  /** How many of it there are, beside the other creatures of an environment. */
  readonly weight: number;
  /** Up to this many keep together, as a little herd or flock. 1 unless given. */
  readonly herd?: number;
  /** The smallest and largest it grows, as multiples of its full size. */
  readonly sizes: readonly [number, number];
  /** How far it reaches from its middle at full size, on the ground: kept clear of cabins, trees and rocks. */
  readonly radius: number;
  readonly gait: Gait;
  /** Metres a second, going about its business (or flying). */
  readonly speed: number;
  /** How far it goes at a time, in metres, before it stops. 6 unless given. */
  readonly roam?: number;
  /** How long it stops for, in seconds. */
  readonly pauses?: readonly [number, number];
  /** Puts its head down while it stops, to graze or peck. */
  readonly grazes?: boolean;
  /** Goes sideways, as a crab does. */
  readonly sideways?: boolean;
  /** Metres a step (a cycle of its legs) or a hop. */
  readonly stride?: number;
  /** How high each hop goes, for a hopper. */
  readonly hop?: number;
  /** Where on the ground it keeps: anywhere open, or out near the edge of the walk. Anywhere unless given. */
  readonly zone?: 'anywhere' | 'edge';
  /**
   * Shies away from anyone who comes within `distance`, at `speed`. A flier on the ground takes off.
   * Left out, it pays no attention.
   */
  readonly flee?: { readonly distance: number; readonly speed: number };
  /** For a flier. */
  readonly flight?: Flight;
  /** For a hoverer: how high it floats, and how far it bobs up and down. */
  readonly hover?: { readonly altitude: number; readonly bob: number };
  /** Its colours, by name, as used in `build`. */
  readonly colors: Readonly<Record<string, number>>;
  /** Colours that glow, unlit, so that they show in the dark: eyes, lights. */
  readonly glow?: readonly string[];
  /** Makes the creature at full size, facing +z, its feet at the origin. */
  build(creature: CreatureBuilder): void;
}

/** Declares a creature, checking it against the contract. */
export function defineCreature(adapter: CreatureAdapter): CreatureAdapter {
  return adapter;
}
