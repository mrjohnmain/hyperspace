/**
 * Puts creatures out round a village: those of its environment, as many as the settings ask for
 * (more in a bigger land, though not many more), in the same places on every visit, then keeps
 * them going from frame to frame. One model is made of each style and copied, sharing its
 * geometry, so a world's wildlife costs a few small draw calls a creature and next to nothing to
 * keep moving.
 */
import * as THREE from 'three';
import type { Collider } from '../../app/collision';
import type { VillagePlan, WorldDimensions } from '../../layout/village';
import { hashString, mulberry32 } from '../../util/random';
import { Creature, type Perch } from './behaviour';
import type { CreatureAdapter } from './contract';
import { createGround } from './ground';
import { assembleCreature, createCreatureMaterials } from './parts';
import { defaultWildlifeRegistry, type WildlifeRegistry } from './registry';

export type { CreatureInfo, Perch } from './behaviour';

/** A walk this wide holds the number of creatures the setting gives; wider holds a few more. */
const USUAL_WALK = 45;
/** However big the land, no more than this many times the setting. */
const MOST = 2;
/** However long between frames, creatures only move on this far, so that a hidden tab doesn't send them through walls. */
const MAX_STEP_S = 0.1;
/** A herd keeps within this distance of its first member. */
const HERD_SPREAD = 5;

/** How many creatures a land with a walk this wide has, for the setting given (0 for none). */
export function wildlifeCount(setting: number, walkRadius: number): number {
  if (!(setting > 0)) return 0;
  const scale = Math.sqrt(Math.max(1, walkRadius) / USUAL_WALK);
  return Math.max(1, Math.min(Math.round(setting * MOST), Math.round(setting * scale)));
}

/**
 * Shares `total` among the styles by weight: one each first, while there are enough, then the rest
 * in proportion, the largest remainders rounding up.
 */
export function shareCreatures(styles: readonly CreatureAdapter[], total: number): number[] {
  if (!styles.length || total <= 0) return styles.map(() => 0);
  const counts = styles.map((): number => (total >= styles.length ? 1 : 0));
  let left = total - counts.reduce((a, b) => a + b, 0);
  if (left > 0) {
    const weight = styles.reduce((sum, style) => sum + style.weight, 0);
    const exact = styles.map((style) => (style.weight / weight) * left);
    exact.forEach((share, i) => (counts[i] += Math.floor(share)));
    left -= exact.reduce((sum, share) => sum + Math.floor(share), 0);
    const order = exact.map((share, i): [number, number] => [share - Math.floor(share), i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    for (let k = 0; k < left; k++) counts[order[k % order.length][1]]++;
  } else if (left < 0) {
    // Fewer than there are styles: the most common of them.
    const order = styles.map((style, i): [number, number] => [style.weight, i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]);
    order.slice(0, total).forEach(([, i]) => (counts[i] = 1));
  }
  return counts;
}

export interface WildlifeOptions {
  environment: string;
  village: VillagePlan;
  dims: WorldDimensions;
  heightAt(x: number, z: number): number;
  /** Everything solid creatures must go round: cabins, trees, rocks. */
  solids: readonly Collider[];
  /** The tops of trees, for perching. Asked for only if something perches. */
  perches: () => readonly Perch[];
  /** How many, before the land's size is allowed for. */
  setting: number;
  seed: number;
  registry?: WildlifeRegistry;
}

export interface Wildlife {
  group: THREE.Group;
  creatures: readonly Creature[];
  /** Moves them on to this time, in seconds. `player` is where someone stands, to shy away from. */
  tick(seconds: number, player?: { x: number; z: number }): void;
}

export function createWildlife(options: WildlifeOptions): Wildlife {
  const registry = options.registry ?? defaultWildlifeRegistry;
  const group = new THREE.Group();
  group.name = 'wildlife';
  const creatures: Creature[] = [];
  const styles = registry.livingIn(options.environment);
  const total = wildlifeCount(options.setting, options.dims.walkRadius);
  const counts = shareCreatures(styles, total);
  if (!counts.some((n) => n > 0)) return { group, creatures, tick: () => undefined };

  const ground = createGround(options.village, options.dims, options.solids);
  let perchList: readonly Perch[] | null = null;
  const perches = () => (perchList ??= options.perches());
  const context = { ground, heightAt: options.heightAt, perches };
  const materials = createCreatureMaterials();
  const rng = mulberry32(options.seed ^ hashString(options.environment));

  styles.forEach((adapter, s) => {
    if (!counts[s]) return;
    const model = assembleCreature(adapter, hashString(adapter.style), materials);
    let leader: { x: number; z: number } | null = null;
    for (let i = 0; i < counts[s]; i++) {
      const scale = adapter.sizes[0] + rng() * (adapter.sizes[1] - adapter.sizes[0]);
      const herd = adapter.herd ?? 1;
      if (i % herd === 0) leader = null;
      const radius = adapter.radius * scale;
      const zone = adapter.zone ?? 'anywhere';
      const near: { x: number; z: number } | null = leader ? ground.randomSpot(rng, radius, zone, { x: leader.x, z: leader.z, within: HERD_SPREAD }) : null;
      const spot: { x: number; z: number } | null = near ?? ground.randomSpot(rng, radius, zone);
      // Somewhere to be is needed even for a flier, which comes down to it.
      if (!spot) continue;
      leader ??= spot;
      const flight = adapter.flight;
      const airborne = adapter.gait === 'fly' && rng() >= (flight?.lands ?? 0);
      const object = model.clone();
      object.name = `creature-${adapter.style}`;
      object.scale.setScalar(scale);
      object.traverse((child) => {
        // Not something to point at, or to stop a pointer reaching a door behind it.
        if (child instanceof THREE.Mesh) child.raycast = () => undefined;
      });
      const creature = new Creature(adapter, object, scale, spot, mulberry32(Math.floor(rng() * 2 ** 31)), context, airborne);
      if (!airborne && flight?.perches) {
        const list = perches();
        if (list.length) creature.settle(list[Math.floor(rng() * list.length)]);
      }
      creatures.push(creature);
      group.add(object);
    }
  });
  // The models copied, rather than drawn: their geometry is the copies', and freed with them.

  let last: number | null = null;
  return {
    group,
    creatures,
    tick(seconds, player) {
      const dt = last === null ? 0 : Math.min(MAX_STEP_S, Math.max(0, seconds - last));
      last = seconds;
      if (dt <= 0) return;
      for (const creature of creatures) creature.update(dt, player);
    },
  };
}
