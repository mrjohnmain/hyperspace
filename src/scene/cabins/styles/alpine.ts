/** A steep gable for snow, narrow windows, a tall chimney and cross-beams on the front. */
import { HUT_WIDTH } from '../../../layout/village';
import { defineCabin } from '../contract';
import { addChimney, addFrontBoard, buildRoofGeometry, ROOF_RISE, TIMBER_ROOF_COLOR, TIMBER_WALLS } from '../parts';

export default defineCabin({
  style: 'alpine',
  display: true,
  walls: TIMBER_WALLS,
  roof: { color: TIMBER_ROOF_COLOR, followsSite: true, shape: (width, depth) => buildRoofGeometry(width, depth, ROOF_RISE * 1.75) },
  windows: { width: 0.62, height: 1.1 },
  decorate({ group, materials }) {
    addChimney(group, -1.8, 0, 3.6);
    for (const y of [0.1, 3.0]) addFrontBoard(group, materials.trim, HUT_WIDTH, 0.14, y);
  },
});
