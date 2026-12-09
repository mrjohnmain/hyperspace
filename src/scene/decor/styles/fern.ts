/** A fern in a pot, its fronds arching out and down, in two shades. */
import { defineDecor } from '../contract';
import { pot } from '../parts';

const FRONDS = 11;

export default defineDecor({
  style: 'fern',
  display: true,
  weight: 2,
  radius: 0.6,
  sizes: [0.8, 1.3],
  stretch: [0.9, 1.75],
  height: 0.6,
  places: ['corner', 'wall'],
  build(decor) {
    const soil = pot(decor, 0.2, 0.34);
    for (let i = 0; i < FRONDS; i++) {
      const yaw = (i / FRONDS) * Math.PI * 2 + (decor.rng() - 0.5) * 0.4;
      decor.frond([0, soil, 0], yaw, 0.8 + decor.rng() * 0.4, 1.7 + decor.rng() * 0.4, 0.62 + decor.rng() * 0.18, 0.2, i % 2 ? 'darkLeaves' : 'leaves');
    }
  },
});
