/** A birch: a slender white trunk under a narrow, airy crown. */
import { defineTree } from '../contract';

export default defineTree({
  style: 'birch',
  display: true,
  weight: 2,
  spread: 1.6,
  trunkRadius: 0.16,
  sizes: [0.8, 1.25],
  build(tree) {
    tree.limb([0, 0, 0], [0, 5.6, 0], 0.16, 'birchBark', 0.55);
    for (let i = 0; i < 3; i++) {
      const angle = tree.rng() * Math.PI * 2;
      const y = 2.6 + i * 0.8;
      tree.limb([0, y, 0], [Math.cos(angle) * 0.8, y + 0.9, Math.sin(angle) * 0.8], 0.06, 'birchBark', 0.5);
    }
    const clumps = 4;
    for (let i = 0; i < clumps; i++) {
      const offset = () => (tree.rng() - 0.5) * 0.5;
      tree.clump([offset(), 3.7 + i * 0.75, offset()], 1.15 - i * 0.12, 'birchLeaves', 1.25);
    }
  },
});
