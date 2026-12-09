/** A leafy plant in a pot, its clumps of leaves in two shades. */
import { defineDecor } from '../contract';
import { pot } from '../parts';

export default defineDecor({
  style: 'pottedPlant',
  display: true,
  weight: 3,
  radius: 0.4,
  sizes: [0.7, 1.4],
  stretch: [0.75, 1.5],
  height: 1.1,
  places: ['corner', 'wall'],
  build(decor) {
    const soil = pot(decor, 0.2, 0.38);
    const clumps = 4 + Math.floor(decor.rng() * 2);
    for (let i = 0; i < clumps; i++) {
      const angle = (i / clumps) * Math.PI * 2 + decor.rng() * 0.5;
      const out = i === 0 ? 0 : 0.1 + decor.rng() * 0.08;
      decor.clump([Math.cos(angle) * out, soil + 0.2 + decor.rng() * 0.28, Math.sin(angle) * out], 0.18 + decor.rng() * 0.08, i % 2 ? 'darkLeaves' : 'leaves', 0.85);
    }
  },
});
