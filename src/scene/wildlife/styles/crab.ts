/** A crab, scuttling sideways about the sand near the shore, waving its claws, and dashing off if you come close. */
import { defineCreature } from '../contract';

export default defineCreature({
  style: 'crab',
  display: true,
  habitats: ['island'],
  weight: 3,
  herd: 2,
  sizes: [1.1, 1.6],
  radius: 0.2,
  gait: 'scuttle',
  speed: 1.1,
  roam: 3,
  pauses: [1, 5],
  sideways: true,
  stride: 0.14,
  zone: 'edge',
  flee: { distance: 3.5, speed: 3 },
  colors: { shell: 0xe0582c, under: 0xf0a878, leg: 0xc04a26, eye: 0xfff2c8 },
  glow: ['eye'],
  build(c) {
    c.ball([0, 0.12, 0], [0.16, 0.065, 0.12], 'shell');
    c.ball([0, 0.09, 0.01], [0.13, 0.04, 0.1], 'under', 0);
    for (const side of [1, -1]) {
      c.limb([0.04 * side, 0.15, 0.08], [0.05 * side, 0.22, 0.1], 0.01, 'leg', 0.8);
      c.ball([0.05 * side, 0.225, 0.1], [0.018, 0.018, 0.018], 'eye', 0);
      // Its legs, a side at a time, scrabbling.
      c.part([0.12 * side, 0.1, 0], { kind: 'stride', axis: 'z', amount: 0.35 * side, phase: side > 0 ? 0 : 0.5 }, (legs) => {
        for (const z of [-0.07, -0.01, 0.05]) {
          legs.limb([0, 0, z], [0.1 * side, 0.03, z * 1.4], 0.012, 'leg', 0.8);
          legs.limb([0.1 * side, 0.03, z * 1.4], [0.15 * side, -0.1, z * 1.6], 0.01, 'leg', 0.6);
        }
      });
      // And a claw, opening and closing.
      c.part([0.1 * side, 0.12, 0.1], { kind: 'sway', axis: 'y', amount: 0.25 * side, rate: 0.9, phase: side > 0 ? 0 : 0.3 }, (claw) => {
        claw.limb([0, 0, 0], [0.04 * side, 0.0, 0.08], 0.018, 'leg', 0.8);
        claw.ball([0.05 * side, 0.01, 0.12], [0.045, 0.03, 0.055], 'shell', 0);
        claw.cone([0.05 * side, 0.01, 0.15], 0.015, 0.05, 'shell');
      });
    }
  },
});
