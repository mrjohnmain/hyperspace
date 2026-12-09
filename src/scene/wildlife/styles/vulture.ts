/** A vulture, circling high over the ruins on broad, fingered wings, now and then coming down to see what's there. */
import { defineCreature } from '../contract';
import { wings } from '../shapes';

export default defineCreature({
  style: 'vulture',
  display: true,
  habitats: ['wasteland'],
  weight: 2,
  sizes: [1.1, 1.3],
  radius: 0.3,
  gait: 'fly',
  speed: 3.8,
  pauses: [2, 6],
  grazes: true,
  stride: 0.3,
  flee: { distance: 6, speed: 2 },
  flight: { altitude: [14, 22], circle: [8, 15], lands: 0.15, cruiseFlap: 0.05, groundTime: [8, 18] },
  colors: { body: 0x4a3c34, ruff: 0xd8ccb8, head: 0xc88270, beak: 0xe0d4a0, leg: 0x8a8070 },
  build(c) {
    c.ball([0, 0.42, -0.04], [0.16, 0.16, 0.3], 'body');
    c.plate([[0.1, 0.44, -0.26], [-0.1, 0.44, -0.26], [-0.08, 0.4, -0.5], [0.08, 0.4, -0.5]], 'body');
    for (const side of [1, -1]) c.limb([0.06 * side, 0.3, 0], [0.07 * side, 0, 0.03], 0.018, 'leg', 0.8);
    c.ball([0, 0.5, 0.22], [0.11, 0.08, 0.08], 'ruff', 0);
    c.part([0, 0.52, 0.25], { kind: 'peck', amount: 1.1, rate: 0.8 }, (head) => {
      head.limb([0, 0, 0], [0, 0.1, 0.08], 0.035, 'head', 0.8);
      head.ball([0, 0.12, 0.11], [0.05, 0.05, 0.065], 'head');
      head.limb([0, 0.115, 0.16], [0, 0.08, 0.22], 0.02, 'beak', 0.3);
      for (const side of [1, -1]) head.ball([0.04 * side, 0.135, 0.13], [0.008, 0.008, 0.008], 'body', 0);
    });
    wings(c, [0.12, 0.48, 0.02], [[0, 0, 0.14], [0.6, 0.04, 0.12], [0.95, 0.02, 0.02], [1.02, 0, -0.08], [0.9, 0, -0.18], [0.45, 0, -0.22], [0, 0, -0.18]], 'body', 0.5, 0.8, 0.45, 0.9, {
      outline: [[0.95, 0.02, 0.02], [1.15, 0.0, 0.04], [1.2, 0, -0.02], [1.15, 0, -0.08], [1.02, 0, -0.08]],
      color: 'body',
    });
  },
});
