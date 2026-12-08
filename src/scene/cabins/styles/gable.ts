/** The plain log cabin: a gable roof, square windows and a board under the eaves. */
import { HUT_WIDTH } from '../../../layout/village';
import { defineCabin } from '../contract';
import { addFrontBoard, buildRoofGeometry, ROOF_RISE, TIMBER_ROOF_COLOR, TIMBER_WALLS, WALL_HEIGHT } from '../parts';

export default defineCabin({
  style: 'gable',
  display: true,
  walls: TIMBER_WALLS,
  roof: { color: TIMBER_ROOF_COLOR, followsSite: true, shape: (width, depth) => buildRoofGeometry(width, depth, ROOF_RISE) },
  windows: { width: 0.9, height: 0.9 },
  decorate({ group, materials }) {
    addFrontBoard(group, materials.trim, HUT_WIDTH * 0.72, 0.12, WALL_HEIGHT - 0.08);
  },
});
