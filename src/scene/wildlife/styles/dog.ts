/** A mutant dog: scrawny, mangy, ribs showing, with a third eye glowing sickly green. It sniffs about the ruins, and slinks off if you come near. */
import { defineCreature } from '../contract';
import { fourLegs } from '../shapes';

export default defineCreature({
  style: 'dog',
  display: true,
  habitats: ['wasteland'],
  weight: 1,
  herd: 2,
  sizes: [0.95, 1.15],
  radius: 0.4,
  gait: 'walk',
  speed: 1.1,
  roam: 8,
  pauses: [2, 6],
  grazes: true,
  stride: 0.6,
  flee: { distance: 6, speed: 4.5 },
  colors: { fur: 0x6e5c48, mange: 0xa87a6a, bone: 0xd4c8b0, dark: 0x2a221c, eye: 0xc6ff3a },
  glow: ['eye'],
  build(c) {
    c.ball([0, 0.55, 0.08], [0.13, 0.15, 0.28], 'fur');
    c.ball([0, 0.56, -0.2], [0.1, 0.11, 0.17], 'fur');
    c.ball([0.08, 0.6, -0.12], [0.05, 0.06, 0.08], 'mange', 0);
    for (const z of [-0.02, 0.06, 0.14]) {
      for (const side of [1, -1]) c.limb([0.12 * side, 0.6, z], [0.11 * side, 0.45, z + 0.02], 0.012, 'bone', 1);
    }
    fourLegs(c, [0.08, 0.5, 0.26], 0.6, 0.5, 0.028, 'fur', 0.5, 'dark');
    c.part([0, 0.62, 0.32], { kind: 'peck', amount: 0.9, rate: 1 }, (head) => {
      head.limb([0, 0, 0], [0, 0.1, 0.08], 0.06, 'fur', 0.8);
      head.ball([0, 0.13, 0.13], [0.09, 0.08, 0.1], 'fur');
      head.limb([0, 0.11, 0.2], [0, 0.08, 0.34], 0.05, 'fur', 0.6);
      head.ball([0, 0.085, 0.345], [0.022, 0.02, 0.02], 'dark', 0);
      head.box([0, 0.06, 0.28], [0.06, 0.015, 0.06], 'bone');
      head.ball([0, 0.2, 0.2], [0.02, 0.02, 0.012], 'eye', 0);
      for (const side of [1, -1]) head.ball([0.05 * side, 0.155, 0.21], [0.018, 0.016, 0.012], 'eye', 0);
      // One ear up, one torn and down.
      head.plate([[0.04, 0.19, 0.1], [0.09, 0.32, 0.08], [0.08, 0.19, 0.05]], 'fur');
      head.plate([[-0.04, 0.19, 0.1], [-0.15, 0.12, 0.08], [-0.08, 0.18, 0.05]], 'mange');
    });
    c.part([0, 0.6, -0.34], { kind: 'sway', axis: 'y', amount: 0.25, rate: 0.5 }, (tail) => {
      tail.limb([0, 0, 0], [0, -0.12, -0.18], 0.02, 'fur', 0.4);
    });
  },
});
