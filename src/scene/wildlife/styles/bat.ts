/** A bat, flitting round over the park, never still. */
import { defineCreature } from '../contract';
import { wings } from '../shapes';

export default defineCreature({
  style: 'bat',
  display: true,
  habitats: ['city'],
  weight: 2,
  sizes: [1.7, 2.1],
  radius: 0.1,
  gait: 'fly',
  speed: 5,
  flight: { altitude: [6, 11], circle: [3, 7], lands: 0, cruiseFlap: 1 },
  colors: { body: 0x5a4a52, wing: 0x7a6672, eye: 0xff8a6a },
  glow: ['eye'],
  build(c) {
    c.ball([0, 0.1, 0], [0.04, 0.035, 0.07], 'body', 0);
    c.ball([0, 0.11, 0.07], [0.03, 0.03, 0.03], 'body', 0);
    for (const side of [1, -1]) {
      c.cone([0.017 * side, 0.13, 0.07], 0.012, 0.035, 'body');
      c.ball([0.015 * side, 0.115, 0.095], [0.006, 0.006, 0.006], 'eye', 0);
    }
    wings(c, [0.03, 0.11, 0.02], [[0, 0, 0.03], [0.1, 0.01, 0.06], [0.22, 0.01, 0.03], [0.18, 0, -0.03], [0.13, 0, -0.01], [0.08, 0, -0.05], [0, 0, -0.04]], 'wing', 1, 7, 1);
  },
});
