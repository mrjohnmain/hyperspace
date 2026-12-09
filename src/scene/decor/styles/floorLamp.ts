/** A standard lamp, its shade glowing: corners only. */
import { defineDecor } from '../contract';

export default defineDecor({
  style: 'floorLamp',
  display: true,
  weight: 1,
  radius: 0.3,
  sizes: [0.95, 1.1],
  stretch: [0.85, 1.15],
  height: 1.66,
  places: ['corner'],
  build(decor) {
    decor.turned([[0, 0], [0.18, 0], [0.18, 0.03], [0.05, 0.05]], 'metal');
    decor.limb([0, 0.04, 0], [0, 1.5, 0], 0.018, 'metal', 1);
    // A drum shade, open top and bottom, glowing.
    decor.turned([[0.21, 1.38], [0.15, 1.66]], 'glow');
  },
});
