/** A cactus in a pot: a column with an arm either side. */
import { defineDecor, type Vec3 } from '../contract';
import { pot } from '../parts';

export default defineDecor({
  style: 'cactus',
  display: true,
  weight: 2,
  radius: 0.3,
  sizes: [0.6, 1.25],
  stretch: [0.7, 1.5],
  height: 1.3,
  places: ['corner', 'wall'],
  build(decor) {
    const soil = pot(decor, 0.17, 0.3);
    const top = soil + 0.7 + decor.rng() * 0.2;
    decor.limb([0, soil, 0], [0, top, 0], 0.1, 'cactus', 0.85);
    decor.clump([0, top, 0], 0.085, 'cactus');
    for (const side of [-1, 1]) {
      const y = soil + 0.25 + decor.rng() * 0.2;
      const elbow: Vec3 = [side * 0.2, y + 0.04, 0];
      const tip: Vec3 = [side * 0.21, y + 0.24 + decor.rng() * 0.1, 0];
      decor.limb([0, y, 0], elbow, 0.055, 'cactus', 0.95);
      decor.limb(elbow, tip, 0.055, 'cactus', 0.85);
      decor.clump(tip, 0.048, 'cactus');
    }
  },
});
