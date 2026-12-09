/** A rat, scurrying about the ruins in twos, its eyes glinting red, and away into the rubble if you come close. */
import { defineCreature } from '../contract';

export default defineCreature({
  style: 'rat',
  display: true,
  habitats: ['wasteland'],
  weight: 3,
  herd: 2,
  sizes: [1.4, 1.7],
  radius: 0.12,
  gait: 'scuttle',
  speed: 1.8,
  roam: 4,
  pauses: [0.5, 3],
  grazes: true,
  stride: 0.12,
  flee: { distance: 4, speed: 4.5 },
  colors: { fur: 0x6a5e54, pink: 0xc8928a, eye: 0xff3a2a },
  glow: ['eye'],
  build(c) {
    c.ball([0, 0.075, -0.02], [0.06, 0.06, 0.12], 'fur');
    for (const [x, z, phase] of [[0.04, 0.06, 0], [-0.04, 0.06, 0.5], [0.04, -0.08, 0.5], [-0.04, -0.08, 0]] as const) {
      c.part([x, 0.04, z], { kind: 'stride', amount: 0.7, phase }, (leg) => leg.limb([0, 0, 0], [0, -0.04, 0.01], 0.01, 'pink', 0.8));
    }
    c.part([0, 0.08, 0.08], { kind: 'peck', amount: 0.5, rate: 3 }, (head) => {
      head.ball([0, 0, 0.05], [0.04, 0.038, 0.06], 'fur');
      head.limb([0, 0, 0.09], [0, -0.01, 0.15], 0.025, 'fur', 0.35);
      head.ball([0, -0.005, 0.155], [0.009, 0.009, 0.009], 'pink', 0);
      for (const side of [1, -1]) {
        head.ball([0.03 * side, 0.045, 0.03], [0.022, 0.022, 0.008], 'pink', 0);
        head.ball([0.025 * side, 0.02, 0.085], [0.008, 0.008, 0.008], 'eye', 0);
      }
    });
    c.part([0, 0.06, -0.13], { kind: 'sway', axis: 'y', amount: 0.4, rate: 0.8 }, (tail) => {
      tail.limb([0, 0, 0], [0.03, -0.03, -0.12], 0.01, 'pink', 0.7);
      tail.limb([0.03, -0.03, -0.12], [-0.02, -0.05, -0.24], 0.007, 'pink', 0.5);
    });
  },
});
