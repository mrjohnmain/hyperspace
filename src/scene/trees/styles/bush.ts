/** A sea grape: a low, sprawling shrub of broad leaves, as grows behind a beach. */
import { defineTree } from '../contract';

export default defineTree({
  style: 'bush',
  display: true,
  habitats: ['island'],
  weight: 2,
  spread: 1.8,
  trunkRadius: 0.5,
  sizes: [0.8, 1.3],
  build(tree) {
    const clumps = 4 + Math.floor(tree.rng() * 2);
    for (let i = 0; i < clumps; i++) {
      const angle = (i / clumps) * Math.PI * 2 + tree.rng() * 0.6;
      const reach = 0.5 + tree.rng() * 0.6;
      tree.clump([Math.cos(angle) * reach, 0.55 + tree.rng() * 0.3, Math.sin(angle) * reach], 0.75 + tree.rng() * 0.25, 'leaves', 0.7);
    }
    tree.clump([0, 1, 0], 0.9, 'leaves', 0.8);
  },
});
