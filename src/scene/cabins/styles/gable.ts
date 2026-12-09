/** The plain cabin: a gable roof, square windows and a painted board under the eaves. */
import { HUT_WIDTH } from '../../../layout/village';
import { defineCabin } from '../contract';
import { addFrontBoard, buildRoofGeometry, ROOF_RISE, WALL_HEIGHT } from '../parts';

export default defineCabin({
  style: 'gable',
  display: true,
  walls: {},
  roof: { shape: (width, depth) => buildRoofGeometry(width, depth, ROOF_RISE) },
  windows: { width: 0.9, height: 0.9 },
  decorate({ group, materials }) {
    addFrontBoard(group, materials.accent, HUT_WIDTH * 0.72, 0.12, WALL_HEIGHT - 0.08);
  },
});
