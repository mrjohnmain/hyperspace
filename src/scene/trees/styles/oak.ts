/** An oak in leaf: a stout trunk, limbs spreading wide, and a broad rounded crown. */
import { defineTree, type Vec3 } from '../contract';

export default defineTree({
  style: 'oak',
  display: true,
  weight: 3,
  spread: 3.3,
  trunkRadius: 0.4,
  sizes: [0.75, 1.2],
  build(tree) {
    tree.limb([0, 0, 0], [0, 2.6, 0], 0.4, 'bark', 0.75);
    const limbs = 4;
    for (let i = 0; i < limbs; i++) {
      const angle = (i / limbs) * Math.PI * 2 + (tree.rng() - 0.5) * 0.8;
      const reach = 1.4 + tree.rng() * 0.5;
      const start: Vec3 = [0, 2.2 + tree.rng() * 0.4, 0];
      const end: Vec3 = [Math.cos(angle) * reach, start[1] + 1.6 + tree.rng() * 0.5, Math.sin(angle) * reach];
      tree.limb(start, end, 0.2, 'bark', 0.55);
      tree.clump(end, 1.35 + tree.rng() * 0.35, 'leaves', 0.8);
    }
    tree.clump([0, 4.9, 0], 1.9, 'leaves', 0.75);
  },
});
