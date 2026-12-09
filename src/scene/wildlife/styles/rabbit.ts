/** A rabbit, nibbling the grass and hopping about, and off in a hurry if you come close. */
import { defineCreature } from '../contract';

export default defineCreature({
  style: 'rabbit',
  display: true,
  habitats: ['mountains'],
  weight: 3,
  sizes: [1.1, 1.4],
  radius: 0.2,
  gait: 'hop',
  speed: 1.4,
  roam: 4,
  pauses: [1, 5],
  grazes: true,
  stride: 0.45,
  hop: 0.18,
  flee: { distance: 4.5, speed: 5 },
  colors: { fur: 0x9a8a76, pale: 0xece6da, inner: 0xd2a39a, eye: 0xffe6b8 },
  glow: ['eye'],
  build(c) {
    c.ball([0, 0.15, -0.02], [0.13, 0.13, 0.19], 'fur');
    for (const side of [1, -1]) c.ball([0.08 * side, 0.1, -0.08], [0.05, 0.08, 0.11], 'fur', 0);
    c.ball([0, 0.19, -0.2], [0.05, 0.05, 0.05], 'pale', 0);
    c.part([0, 0.2, 0.13], { kind: 'peck', amount: 0.7, rate: 1.6 }, (head) => {
      head.ball([0, 0.05, 0.06], [0.075, 0.075, 0.095], 'fur');
      head.ball([0, 0.03, 0.15], [0.03, 0.025, 0.02], 'inner', 0);
      for (const side of [1, -1]) {
        head.ball([0.055 * side, 0.08, 0.1], [0.016, 0.016, 0.016], 'eye', 0);
        head.ball([0.04 * side, 0.21, 0.0], [0.035, 0.11, 0.016], 'fur', 0);
        head.ball([0.04 * side, 0.21, 0.014], [0.02, 0.08, 0.006], 'inner', 0);
      }
    });
  },
});
