/** A pigeon, pecking about the park in a little flock, and clattering up to circle round if you come close. */
import { defineCreature } from '../contract';
import { wings } from '../shapes';

export default defineCreature({
  style: 'pigeon',
  display: true,
  habitats: ['city'],
  weight: 3,
  herd: 3,
  sizes: [1.2, 1.4],
  radius: 0.15,
  gait: 'fly',
  speed: 3.6,
  roam: 3,
  pauses: [0.6, 2.5],
  grazes: true,
  stride: 0.12,
  flee: { distance: 3.5, speed: 2 },
  flight: { altitude: [7, 11], circle: [5, 9], lands: 0.8, cruiseFlap: 0.75, groundTime: [12, 30] },
  colors: { grey: 0x9298a6, dark: 0x4c5260, neck: 0x5e8a7e, foot: 0xc86a6a, eye: 0xff9a40 },
  glow: ['eye'],
  build(c) {
    c.ball([0, 0.15, -0.01], [0.08, 0.085, 0.15], 'grey');
    c.plate([[0.04, 0.17, -0.12], [-0.04, 0.17, -0.12], [-0.035, 0.15, -0.25], [0.035, 0.15, -0.25]], 'dark');
    for (const side of [1, -1]) c.limb([0.025 * side, 0.08, 0.01], [0.025 * side, 0, 0.02], 0.008, 'foot', 0.8);
    c.part([0, 0.19, 0.09], { kind: 'peck', amount: 1.1, rate: 2.2 }, (head) => {
      head.ball([0, 0.02, 0.02], [0.05, 0.055, 0.05], 'neck', 0);
      head.ball([0, 0.075, 0.045], [0.042, 0.042, 0.048], 'grey');
      head.limb([0, 0.07, 0.085], [0, 0.06, 0.12], 0.009, 'dark', 0.4);
      for (const side of [1, -1]) head.ball([0.033 * side, 0.085, 0.06], [0.009, 0.009, 0.009], 'eye', 0);
    });
    wings(c, [0.06, 0.2, 0.02], [[0, 0, 0.06], [0.2, 0.02, 0.04], [0.3, 0, -0.05], [0.2, 0, -0.1], [0, 0, -0.09]], 'grey', 0.9, 5, 0.5, 1.2, {
      outline: [[0.12, 0.01, -0.03], [0.2, 0.012, -0.03], [0.22, 0.01, -0.08], [0.12, 0.01, -0.08]],
      color: 'dark',
    });
  },
});
