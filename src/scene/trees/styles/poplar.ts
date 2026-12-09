/** A Lombardy poplar: a tall narrow column of leaves, standing like a sentry beside a city path. */
import { defineTree } from '../contract';

export default defineTree({
  style: 'poplar',
  display: true,
  habitats: ['city'],
  weight: 2,
  spread: 1.3,
  trunkRadius: 0.2,
  sizes: [0.85, 1.2],
  build(tree) {
    tree.limb([0, 0, 0], [0, 2.2, 0], 0.2, 'bark', 0.8);
    for (let i = 0; i < 4; i++) {
      const offset = () => (tree.rng() - 0.5) * 0.3;
      tree.clump([offset(), 2.9 + i * 1.7, offset()], 1.15 - i * 0.14, 'leaves', 2.1);
    }
  },
});
