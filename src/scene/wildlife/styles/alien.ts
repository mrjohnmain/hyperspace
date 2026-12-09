/**
 * A little moon alien: a green blob that bounces about in twos, with big glowing eyes, waving arms
 * and antennae with lights on the ends. Shy, for all that.
 */
import { defineCreature } from '../contract';

export default defineCreature({
  style: 'alien',
  display: true,
  habitats: ['moon'],
  weight: 3,
  herd: 2,
  sizes: [0.9, 1.25],
  radius: 0.3,
  gait: 'hop',
  speed: 1.2,
  roam: 5,
  pauses: [1, 4],
  stride: 0.7,
  hop: 0.4,
  flee: { distance: 4, speed: 3 },
  colors: { skin: 0x5ad25a, belly: 0xa8f28c, dark: 0x1e3a1e, eye: 0xf0ffe0, pupil: 0x101418, tip: 0xff5ae0, mouth: 0x2a5a2a },
  glow: ['eye', 'tip'],
  build(c) {
    c.ball([0, 0.34, 0], [0.27, 0.31, 0.25], 'skin');
    c.ball([0, 0.27, 0.1], [0.18, 0.18, 0.16], 'belly');
    c.box([0, 0.27, 0.245], [0.09, 0.02, 0.02], 'mouth');
    for (const side of [1, -1]) {
      c.ball([0.12 * side, 0.05, 0.04], [0.08, 0.05, 0.1], 'skin', 0);
      c.ball([0.1 * side, 0.46, 0.17], [0.085, 0.085, 0.07], 'eye');
      c.ball([0.1 * side, 0.46, 0.235], [0.035, 0.04, 0.015], 'pupil', 0);
      // Arms that wave, out of step.
      c.part([0.24 * side, 0.32, 0.02], { kind: 'sway', axis: 'z', amount: 0.5 * side, rate: 1.3, phase: side > 0 ? 0 : 0.4 }, (arm) => {
        arm.limb([0, 0, 0], [0.14 * side, 0.12, 0.04], 0.03, 'skin', 0.8);
        arm.ball([0.15 * side, 0.13, 0.04], [0.04, 0.04, 0.04], 'skin', 0);
      });
      // Antennae, bobbing, lit at the ends.
      c.part([0.09 * side, 0.6, -0.02], { kind: 'sway', axis: 'z', amount: 0.3 * side, rate: 0.9, phase: side > 0 ? 0 : 0.5 }, (antenna) => {
        antenna.limb([0, 0, 0], [0.07 * side, 0.26, 0], 0.014, 'dark', 0.8);
        antenna.ball([0.075 * side, 0.29, 0], [0.045, 0.045, 0.045], 'tip');
      });
    }
  },
});
