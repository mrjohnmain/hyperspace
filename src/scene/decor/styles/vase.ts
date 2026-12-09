/** A glazed vase, often in the site's colour, on a stone plinth. */
import { defineDecor } from '../contract';
import { plinth } from '../parts';

export default defineDecor({
  style: 'vase',
  display: true,
  weight: 2,
  radius: 0.3,
  sizes: [0.85, 1.15],
  stretch: [0.85, 1.15],
  height: 1.55,
  places: ['corner', 'wall'],
  build(decor) {
    // Plinths come low or high.
    const top = plinth(decor, 0.36, 0.5 + decor.rng() * 0.5);
    // A belly, a neck and a lip, in proportions that vary a little.
    const belly = 0.11 + decor.rng() * 0.04;
    const tall = 0.28 + decor.rng() * 0.22;
    decor.turned(
      [[0, 0], [belly * 0.6, 0], [belly, tall * 0.35], [belly * 0.9, tall * 0.6], [belly * 0.42, tall * 0.85], [belly * 0.55, tall], [belly * 0.45, tall]],
      'glaze',
      [0, top, 0],
    );
  },
});
