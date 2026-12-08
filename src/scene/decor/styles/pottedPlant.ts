/** A leafy plant in a terracotta pot. */
import { defineDecor } from '../contract';
import { pot } from '../parts';

export default defineDecor({
  style: 'pottedPlant',
  display: true,
  weight: 3,
  radius: 0.4,
  sizes: [0.85, 1.3],
  places: ['corner', 'wall'],
  build(decor) {
    const soil = pot(decor, 0.2, 0.38);
    const clumps = 4 + Math.floor(decor.rng() * 2);
    for (let i = 0; i < clumps; i++) {
      const angle = (i / clumps) * Math.PI * 2 + decor.rng() * 0.5;
      const out = i === 0 ? 0 : 0.1 + decor.rng() * 0.08;
      decor.clump([Math.cos(angle) * out, soil + 0.2 + decor.rng() * 0.28, Math.sin(angle) * out], 0.18 + decor.rng() * 0.08, 'leaves', 0.85);
    }
  },
});
