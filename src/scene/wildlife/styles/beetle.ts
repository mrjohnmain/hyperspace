/** A giant beetle, its shell glinting, scuttling unhurriedly over the ruins. It isn't afraid of anyone. */
import { defineCreature } from '../contract';

export default defineCreature({
  style: 'beetle',
  display: true,
  habitats: ['wasteland'],
  weight: 1,
  sizes: [1, 1.4],
  radius: 0.4,
  gait: 'scuttle',
  speed: 0.7,
  roam: 5,
  pauses: [2, 7],
  stride: 0.22,
  colors: { shell: 0x2e4a3a, sheen: 0x5e8a6a, leg: 0x1c1c1e, eye: 0xffa830 },
  glow: ['eye'],
  build(c) {
    c.ball([0, 0.24, -0.06], [0.28, 0.17, 0.38], 'shell');
    c.box([0, 0.38, -0.06], [0.015, 0.03, 0.62], 'sheen');
    c.ball([0.1, 0.36, -0.02], [0.07, 0.02, 0.16], 'sheen', 0);
    c.ball([0, 0.2, 0.32], [0.15, 0.1, 0.11], 'leg');
    c.limb([0, 0.24, 0.4], [0, 0.42, 0.58], 0.035, 'shell', 0.3);
    for (const side of [1, -1]) {
      c.ball([0.1 * side, 0.24, 0.4], [0.03, 0.03, 0.03], 'eye', 0);
      c.limb([0.06 * side, 0.16, 0.42], [0.03 * side, 0.12, 0.56], 0.02, 'leg', 0.3);
      c.part([0.2 * side, 0.18, 0], { kind: 'stride', axis: 'z', amount: 0.3 * side, phase: side > 0 ? 0 : 0.5 }, (legs) => {
        for (const z of [-0.22, -0.02, 0.18]) {
          legs.limb([0, 0, z], [0.18 * side, 0.08, z * 1.3], 0.022, 'leg', 0.8);
          legs.limb([0.18 * side, 0.08, z * 1.3], [0.26 * side, -0.18, z * 1.5], 0.016, 'leg', 0.5);
        }
      });
    }
  },
});
