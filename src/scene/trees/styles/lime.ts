/** A park lime: a clean straight trunk under a dense, rounded crown, as planted along city walks. */
import { defineTree } from '../contract';

export default defineTree({
  style: 'lime',
  display: true,
  habitats: ['city'],
  weight: 3,
  spread: 2.6,
  trunkRadius: 0.26,
  sizes: [0.8, 1.15],
  build(tree) {
    tree.limb([0, 0, 0], [0, 3.2, 0], 0.26, 'bark', 0.7);
    tree.clump([0, 5, 0], 2.3, 'leaves', 1.1);
    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * Math.PI * 2 + tree.rng() * 0.8;
      tree.clump([Math.cos(angle) * 1.1, 4.4 + tree.rng() * 0.8, Math.sin(angle) * 1.1], 1.3 + tree.rng() * 0.3, 'leaves', 0.9);
    }
  },
});
