/** Dry scrub: a low, thorny tangle of grey twigs with a few dusty clumps still clinging on. */
import { defineTree } from '../contract';

export default defineTree({
  style: 'scrub',
  display: true,
  weight: 1,
  spread: 1.2,
  trunkRadius: 0.15,
  sizes: [0.6, 1.3],
  habitats: ['wasteland'],
  build(tree) {
    const twigs = 6 + Math.floor(tree.rng() * 4);
    for (let i = 0; i < twigs; i++) {
      const angle = (i / twigs) * Math.PI * 2 + tree.rng() * 0.6;
      const reach = 0.4 + tree.rng() * 0.6;
      const height = 0.5 + tree.rng() * 0.7;
      const mid: [number, number, number] = [Math.cos(angle) * reach * 0.5, height * 0.55, Math.sin(angle) * reach * 0.5];
      tree.limb([0, 0, 0], mid, 0.05, 'deadwood', 0.6);
      const end: [number, number, number] = [Math.cos(angle + (tree.rng() - 0.5)) * reach, height, Math.sin(angle + (tree.rng() - 0.5)) * reach];
      tree.limb(mid, end, 0.03, 'deadwood', 0.4);
      if (tree.rng() < 0.5) tree.clump([end[0] * 0.8, end[1] * 0.85, end[2] * 0.8], 0.18 + tree.rng() * 0.14, 'scrub', 0.7);
    }
  },
});
