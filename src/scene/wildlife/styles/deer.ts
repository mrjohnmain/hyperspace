/** A deer, grazing in a little herd out toward the edge of the valley, and bounding off if you come close. */
import { defineCreature } from '../contract';
import { fourLegs } from '../shapes';

export default defineCreature({
  style: 'deer',
  display: true,
  habitats: ['mountains'],
  weight: 2.5,
  herd: 3,
  sizes: [0.85, 1.1],
  radius: 0.6,
  gait: 'walk',
  speed: 0.8,
  roam: 6,
  pauses: [3, 9],
  grazes: true,
  stride: 0.9,
  zone: 'edge',
  flee: { distance: 9, speed: 5.5 },
  colors: { coat: 0x9a7350, pale: 0xe2d4bc, dark: 0x3e2e22, antler: 0xd8c8a8, eye: 0xc8ffd8 },
  glow: ['eye'],
  build(c) {
    c.ball([0, 1.0, 0.05], [0.24, 0.27, 0.5], 'coat');
    c.ball([0, 1.02, -0.32], [0.25, 0.26, 0.28], 'coat');
    c.ball([0, 0.9, 0.0], [0.17, 0.12, 0.38], 'pale', 0);
    c.ball([0, 1.16, -0.56], [0.07, 0.09, 0.05], 'pale', 0);
    fourLegs(c, [0.13, 0.92, 0.32], 0.66, 0.9, 0.05, 'coat', 0.45, 'dark');
    // Neck and head, which go down to graze.
    c.part([0, 1.12, 0.4], { kind: 'peck', amount: 1.7, rate: 0.4 }, (head) => {
      head.limb([0, 0, 0], [0, 0.42, 0.16], 0.1, 'coat', 0.75);
      head.ball([0, 0.48, 0.24], [0.09, 0.1, 0.17], 'coat');
      head.ball([0, 0.44, 0.4], [0.055, 0.055, 0.06], 'dark', 0);
      for (const side of [1, -1]) {
        head.plate([[0.05 * side, 0.55, 0.18], [0.2 * side, 0.64, 0.12], [0.07 * side, 0.6, 0.12]], 'coat');
        head.ball([0.075 * side, 0.52, 0.3], [0.022, 0.022, 0.022], 'eye', 0);
        head.limb([0.04 * side, 0.57, 0.2], [0.14 * side, 0.85, 0.14], 0.018, 'antler', 0.6);
        head.limb([0.1 * side, 0.73, 0.16], [0.08 * side, 0.86, 0.26], 0.013, 'antler', 0.6);
        head.limb([0.14 * side, 0.85, 0.14], [0.22 * side, 0.95, 0.06], 0.011, 'antler', 0.6);
      }
    });
  },
});
