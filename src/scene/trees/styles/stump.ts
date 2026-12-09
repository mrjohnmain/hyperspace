/** A dead tree, snapped off: a bleached grey trunk broken short, a couple of stubs of limb, and roots. */
import { defineTree } from '../contract';

export default defineTree({
  style: 'stump',
  display: true,
  weight: 1,
  spread: 1.4,
  trunkRadius: 0.3,
  sizes: [0.7, 1.4],
  habitats: ['wasteland'],
  build(tree) {
    const height = 1.3 + tree.rng() * 1.6;
    const lean = (tree.rng() - 0.5) * 0.4;
    tree.limb([0, 0, 0], [lean * 0.5, height * 0.6, 0], 0.3, 'deadwood', 0.85);
    // Broken off above, at a slant: a narrower piece that ends in a jagged point.
    tree.limb([lean * 0.5, height * 0.6, 0], [lean, height, (tree.rng() - 0.5) * 0.3], 0.25, 'deadwood', 0.6);
    // A splinter left standing where it snapped.
    tree.limb([lean * 0.9, height - 0.05, 0.08], [lean * 1.1, height + 0.35 + tree.rng() * 0.3, 0.1], 0.07, 'deadwood', 0.2);
    const stubs = 1 + Math.floor(tree.rng() * 2);
    for (let i = 0; i < stubs; i++) {
      const angle = tree.rng() * Math.PI * 2;
      const y = height * (0.35 + tree.rng() * 0.3);
      const reach = 0.5 + tree.rng() * 0.7;
      tree.limb([lean * 0.3, y, 0], [lean * 0.3 + Math.cos(angle) * reach, y + 0.4 + tree.rng() * 0.5, Math.sin(angle) * reach], 0.09, 'deadwood', 0.4);
    }
    // Roots spreading over the hard ground.
    for (let i = 0; i < 4; i++) {
      const angle = (i / 4) * Math.PI * 2 + tree.rng() * 0.8;
      const reach = 0.6 + tree.rng() * 0.4;
      tree.limb([0, 0.2, 0], [Math.cos(angle) * reach, -0.05, Math.sin(angle) * reach], 0.12, 'deadwood', 0.35);
    }
  },
});
