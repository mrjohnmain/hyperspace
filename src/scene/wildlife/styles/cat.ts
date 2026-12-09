/** A cat, slinking about the park with its tail up and its eyes shining, and off if you come near. */
import { defineCreature } from '../contract';
import { fourLegs } from '../shapes';

export default defineCreature({
  style: 'cat',
  display: true,
  habitats: ['city'],
  weight: 1,
  sizes: [1, 1.15],
  radius: 0.25,
  gait: 'walk',
  speed: 0.8,
  roam: 7,
  pauses: [2, 8],
  stride: 0.32,
  flee: { distance: 5, speed: 4 },
  colors: { fur: 0x7a6e64, stripe: 0x4a423c, pale: 0xd8d0c4, nose: 0xc08a88, eye: 0xb8ff6a },
  glow: ['eye'],
  build(c) {
    c.ball([0, 0.27, 0], [0.09, 0.1, 0.22], 'fur');
    for (const z of [-0.1, 0, 0.1]) c.ball([0, 0.33, z], [0.06, 0.03, 0.03], 'stripe', 0);
    fourLegs(c, [0.05, 0.22, 0.13], 0.26, 0.22, 0.022, 'fur', 0.5, 'pale');
    c.part([0, 0.33, 0.2], { kind: 'sway', axis: 'y', amount: 0.5, rate: 0.2 }, (head) => {
      head.ball([0, 0.03, 0.05], [0.075, 0.068, 0.075], 'fur');
      head.ball([0, 0.005, 0.11], [0.035, 0.03, 0.03], 'pale', 0);
      head.ball([0, 0.02, 0.135], [0.01, 0.008, 0.006], 'nose', 0);
      for (const side of [1, -1]) {
        head.cone([0.042 * side, 0.075, 0.035], 0.028, 0.06, 'fur');
        head.ball([0.033 * side, 0.045, 0.11], [0.018, 0.014, 0.01], 'eye', 0);
      }
    });
    c.part([0, 0.32, -0.2], { kind: 'sway', axis: 'z', amount: 0.25, rate: 0.35 }, (tail) => {
      tail.limb([0, 0, 0], [0, 0.12, -0.1], 0.02, 'fur', 0.9);
      tail.limb([0, 0.12, -0.1], [0, 0.3, -0.06], 0.018, 'fur', 0.7);
      tail.limb([0, 0.3, -0.06], [0, 0.34, 0.02], 0.013, 'stripe', 0.5);
    });
  },
});
