/** A low hipped roof, tall windows and a chimney at the back. */
import { defineCabin } from '../contract';
import { addChimney, buildHipRoofGeometry, ROOF_RISE, TIMBER_ROOF_COLOR, TIMBER_WALLS } from '../parts';

export default defineCabin({
  style: 'hipped',
  display: true,
  walls: TIMBER_WALLS,
  roof: { color: TIMBER_ROOF_COLOR, followsSite: true, shape: (width, depth) => buildHipRoofGeometry(width, depth, ROOF_RISE * 0.85) },
  windows: { width: 0.7, height: 1.25 },
  decorate({ group }) {
    addChimney(group, 1.7, -0.9, 2.3);
  },
});
