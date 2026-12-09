/** Pieces several creatures are made of: four legs that walk, a pair of wings that beat. */
import type { CreatureBuilder, Vec3 } from './contract';

/**
 * Four legs, each swinging from its hip, diagonal pairs together as in a trot. `hips` are the
 * front-left hip (+x is the creature's left); the others mirror it, `back` from front to back.
 */
export function fourLegs(c: CreatureBuilder, hip: Vec3, back: number, length: number, radius: number, color: string, swing = 0.5, foot?: string): void {
  const [x, y, z] = hip;
  const legs: [number, number, number][] = [
    [x, z, 0],
    [-x, z, 0.5],
    [x, z - back, 0.5],
    [-x, z - back, 0],
  ];
  for (const [lx, lz, phase] of legs) {
    c.part([lx, y, lz], { kind: 'stride', amount: swing, phase }, (leg) => {
      leg.limb([0, 0, 0], [0, -length, 0], radius, color, 0.6);
      if (foot) leg.ball([0, -length + radius * 0.6, radius * 0.4], [radius * 0.9, radius * 0.7, radius * 1.3], foot, 0);
    });
  }
}

/**
 * A pair of wings that beat, spreading from shoulders at (±x, y, z). `outline` is the left wing's
 * shape, flat, from the shoulder out along +x; the right is its mirror. Folded, they droop by
 * `droop` and shrink to `fold` of their span.
 */
export function wings(c: CreatureBuilder, shoulder: Vec3, outline: readonly Vec3[], color: string, beat: number, rate: number, fold: number, droop = 0.2, tips?: { outline: readonly Vec3[]; color: string }): void {
  const [x, y, z] = shoulder;
  for (const side of [1, -1]) {
    c.part([x * side, y, z], { kind: 'flap', axis: 'z', amount: beat * side, rate, rest: -droop * side, fold }, (wing) => {
      wing.plate(
        outline.map(([px, py, pz]) => [px * side, py, pz] as const),
        color,
      );
      if (tips) wing.plate(tips.outline.map(([px, py, pz]) => [px * side, py, pz] as const), tips.color);
    });
  }
}
