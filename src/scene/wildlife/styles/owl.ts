/** An owl, sitting at the top of a tree with its eyes shining, or gliding silently round over the valley. */
import { defineCreature } from '../contract';
import { wings } from '../shapes';

/** It leans forward this far to fly, so its wings are set back the other way, to be level in flight. */
const PITCH = 1.1;
const level = (points: [number, number, number][]) => points.map(([x, y, z]) => [x, y * Math.cos(PITCH) + z * Math.sin(PITCH), z * Math.cos(PITCH) - y * Math.sin(PITCH)] as const);

export default defineCreature({
  style: 'owl',
  display: true,
  habitats: ['mountains'],
  weight: 1,
  sizes: [1.2, 1.4],
  radius: 0.2,
  gait: 'fly',
  speed: 3.2,
  pauses: [3, 8],
  flee: { distance: 4, speed: 3 },
  flight: { altitude: [8, 13], circle: [7, 13], lands: 0.5, perches: true, cruiseFlap: 0.3, pitch: PITCH, groundTime: [12, 30] },
  colors: { feather: 0x8a7860, face: 0xd8c8aa, dark: 0x4a3c30, beak: 0x3a3a3a, eye: 0xffc63a },
  glow: ['eye'],
  build(c) {
    c.ball([0, 0.22, 0], [0.15, 0.22, 0.14], 'feather');
    c.ball([0, 0.17, 0.06], [0.1, 0.15, 0.09], 'face', 0);
    c.plate([[0.06, 0.06, -0.1], [-0.06, 0.06, -0.1], [0, -0.04, -0.2]], 'dark');
    c.part([0, 0.4, 0], { kind: 'sway', axis: 'y', amount: 0.7, rate: 0.12 }, (head) => {
      head.ball([0, 0.1, 0], [0.13, 0.11, 0.12], 'feather');
      for (const side of [1, -1]) {
        head.ball([0.055 * side, 0.1, 0.09], [0.055, 0.055, 0.025], 'face', 0);
        head.ball([0.055 * side, 0.105, 0.11], [0.026, 0.026, 0.012], 'eye', 0);
        head.cone([0.08 * side, 0.17, 0.02], 0.025, 0.08, 'dark');
      }
      head.limb([0, 0.085, 0.11], [0, 0.05, 0.14], 0.013, 'beak', 0.2);
    });
    wings(c, [0.12, 0.3, 0], level([[0, 0, 0.1], [0.3, 0.02, 0.1], [0.55, 0, 0.0], [0.5, 0, -0.12], [0.2, 0, -0.18], [0, 0, -0.12]]), 'feather', 0.7, 1.4, 0.35, 1.35);
  },
});
