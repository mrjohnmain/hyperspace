/** A tall indoor tree, a fig, in a big pot: corners only, as it would hide a poster. */
import { defineDecor } from '../contract';
import { pot } from '../parts';

export default defineDecor({
  style: 'tallPlant',
  display: true,
  weight: 2,
  radius: 0.55,
  sizes: [0.8, 1.1],
  stretch: [0.7, 1.05],
  height: 2.25,
  places: ['corner'],
  build(decor) {
    const soil = pot(decor, 0.26, 0.45);
    decor.limb([0, soil, 0], [0.04, 1.35, 0], 0.04, 'wood', 0.6);
    for (let i = 0; i < 7; i++) {
      const angle = decor.rng() * Math.PI * 2;
      const out = 0.08 + decor.rng() * 0.2;
      decor.clump([Math.cos(angle) * out, 1.15 + decor.rng() * 0.75, Math.sin(angle) * out], 0.24 + decor.rng() * 0.1, 'darkLeaves', 0.9);
    }
  },
});
