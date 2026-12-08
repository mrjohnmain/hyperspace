/** A fir: a short trunk under tiers of dark needles, narrowing to a point. */
import { defineTree } from '../contract';

const TIERS = 5;

export default defineTree({
  style: 'fir',
  display: true,
  weight: 3,
  spread: 2.1,
  trunkRadius: 0.22,
  sizes: [0.7, 1.3],
  build(tree) {
    tree.limb([0, 0, 0], [0, 1.4, 0], 0.22, 'bark');
    for (let i = 0; i < TIERS; i++) {
      const radius = 2 - (i / (TIERS - 1)) * 1.4;
      tree.cone([0, 1 + i * 1.15, 0], radius * (0.92 + tree.rng() * 0.16), 2.2, 'needles');
    }
  },
});
