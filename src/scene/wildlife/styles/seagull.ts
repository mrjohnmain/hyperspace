/** A seagull, wheeling round over the island and coming down on the sand by the sea. */
import { defineCreature } from '../contract';
import { wings } from '../shapes';

export default defineCreature({
  style: 'seagull',
  display: true,
  habitats: ['island'],
  weight: 2,
  sizes: [1.1, 1.3],
  radius: 0.2,
  gait: 'fly',
  speed: 4,
  roam: 3,
  pauses: [2, 6],
  grazes: true,
  stride: 0.2,
  zone: 'edge',
  flee: { distance: 4, speed: 2 },
  flight: { altitude: [8, 14], circle: [7, 14], lands: 0.45, cruiseFlap: 0.2, groundTime: [8, 20] },
  colors: { white: 0xf2f2ee, grey: 0xa2a8b2, dark: 0x2a2a2e, beak: 0xe8b830, leg: 0xd89a6a },
  build(c) {
    c.ball([0, 0.24, 0], [0.09, 0.09, 0.2], 'white');
    c.plate([[0.05, 0.26, -0.15], [-0.05, 0.26, -0.15], [-0.04, 0.25, -0.3], [0.04, 0.25, -0.3]], 'dark');
    for (const side of [1, -1]) c.limb([0.03 * side, 0.16, 0], [0.03 * side, 0, 0.01], 0.01, 'leg', 0.8);
    c.part([0, 0.29, 0.13], { kind: 'peck', amount: 0.7, rate: 1.2 }, (head) => {
      head.ball([0, 0.05, 0.05], [0.06, 0.06, 0.075], 'white');
      head.limb([0, 0.04, 0.11], [0, 0.03, 0.2], 0.016, 'beak', 0.3);
      for (const side of [1, -1]) head.ball([0.045 * side, 0.07, 0.08], [0.01, 0.01, 0.01], 'dark', 0);
    });
    wings(c, [0.07, 0.28, 0.02], [[0, 0, 0.08], [0.32, 0.03, 0.07], [0.42, 0.02, -0.02], [0.3, 0, -0.1], [0, 0, -0.1]], 'grey', 0.6, 1.3, 0.45, 1.2, {
      outline: [[0.42, 0.02, -0.02], [0.32, 0.03, 0.07], [0.62, 0, -0.06], [0.3, 0, -0.1]],
      color: 'dark',
    });
  },
});
