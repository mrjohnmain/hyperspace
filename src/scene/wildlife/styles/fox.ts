/** A fox, trotting about with its nose to the ground, its eyes catching the light, and slinking off when you come near. */
import { defineCreature } from '../contract';
import { fourLegs } from '../shapes';

export default defineCreature({
  style: 'fox',
  display: true,
  habitats: ['mountains', 'city'],
  weight: 1,
  sizes: [1, 1.2],
  radius: 0.35,
  gait: 'walk',
  speed: 1.3,
  roam: 9,
  pauses: [2, 6],
  grazes: true,
  stride: 0.55,
  flee: { distance: 6, speed: 4.5 },
  colors: { fur: 0xc2602c, pale: 0xeee4d4, dark: 0x2e221c, eye: 0xd8ff9a },
  glow: ['eye'],
  build(c) {
    c.ball([0, 0.38, 0], [0.12, 0.13, 0.3], 'fur');
    c.ball([0, 0.33, 0.12], [0.09, 0.08, 0.16], 'pale', 0);
    fourLegs(c, [0.07, 0.32, 0.18], 0.36, 0.32, 0.03, 'dark', 0.55);
    c.part([0, 0.44, 0.26], { kind: 'peck', amount: 0.8, rate: 1.1 }, (head) => {
      head.ball([0, 0.04, 0.07], [0.1, 0.085, 0.1], 'fur');
      head.limb([0, 0.02, 0.12], [0, -0.01, 0.29], 0.05, 'fur', 0.3);
      head.ball([0, -0.005, 0.29], [0.018, 0.018, 0.018], 'dark', 0);
      for (const side of [1, -1]) {
        head.cone([0.055 * side, 0.1, 0.04], 0.035, 0.11, 'dark');
        head.ball([0.045 * side, 0.06, 0.15], [0.018, 0.016, 0.014], 'eye', 0);
        head.ball([0.04 * side, 0.0, 0.16], [0.03, 0.03, 0.05], 'pale', 0);
      }
    });
    c.part([0, 0.42, -0.28], { kind: 'sway', axis: 'y', amount: 0.35, rate: 0.6 }, (tail) => {
      tail.ball([0, -0.07, -0.2], [0.075, 0.075, 0.2], 'fur');
      tail.ball([0, -0.11, -0.38], [0.05, 0.05, 0.06], 'pale', 0);
    });
  },
});
