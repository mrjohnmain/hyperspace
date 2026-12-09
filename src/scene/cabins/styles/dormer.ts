/** A steeper gable with two roofed windows standing out of the front slope. */
import * as THREE from 'three';
import { HUT_DEPTH } from '../../../layout/village';
import { defineCabin } from '../contract';
import { buildRoofGeometry, finishRoof, metricUVs, ROOF_RISE, WALL_HEIGHT } from '../parts';

const RISE = ROOF_RISE * 1.25;
const DORMER_WIDTH = 1;
/** How much of the dormer's front shows above the roof. */
const FACE_HEIGHT = 0.85;
const CAP_RISE = 0.38;
/** Sunk this far into the roof, so that no gap shows where they meet. */
const BURY = 0.05;
/** The front stands this far back from the front wall, on the slope rather than at the eaves. */
const SET_BACK = 0.6;
const GLASS = { width: 0.62, height: 0.5 };

/**
 * A small roofed window standing out of the front slope. Its front sits on the roof surface, and it
 * runs back up the slope until its cap is buried, so the whole window shows above the roof.
 */
function addDormer(group: THREE.Group, x: number, roofDepth: number, wall: THREE.Material, roof: THREE.Material[], pane: THREE.Material, bars: THREE.Material): void {
  const half = roofDepth / 2;
  // The roof's height above the walls at z, and where on the slope it reaches a height.
  const slopeAt = (z: number) => RISE * (1 - z / half);
  const slopeReaching = (y: number) => half * (1 - y / RISE);

  const front = HUT_DEPTH / 2 - SET_BACK;
  const bottom = slopeAt(front) - BURY;
  const top = bottom + FACE_HEIGHT;
  const back = slopeReaching(top + CAP_RISE + BURY);
  const depth = front - back;

  const dormer = new THREE.Group();
  dormer.name = 'dormer';
  dormer.position.set(x, WALL_HEIGHT, (front + back) / 2);

  const body = new THREE.Mesh(metricUVs(new THREE.BoxGeometry(DORMER_WIDTH, FACE_HEIGHT, depth), WALL_HEIGHT + bottom + FACE_HEIGHT / 2), wall);
  body.position.y = bottom + FACE_HEIGHT / 2;
  dormer.add(body);

  // Ridge running back into the main roof, overhanging the front a little.
  const overhang = 0.12;
  const cap = new THREE.Mesh(finishRoof(buildRoofGeometry(depth + overhang, DORMER_WIDTH + 0.2, CAP_RISE), WALL_HEIGHT + top), roof);
  cap.name = 'dormer-roof';
  cap.rotation.y = Math.PI / 2;
  cap.position.set(0, top, overhang / 2);
  dormer.add(cap);

  // Centred in what shows of the front, above the roof line.
  const glassY = bottom + BURY + (FACE_HEIGHT - BURY) / 2;
  const faceZ = depth / 2;
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(GLASS.width, GLASS.height), pane);
  glass.name = 'dormer-window';
  glass.position.set(0, glassY, faceZ + 0.005);
  dormer.add(glass);
  for (const [w, h] of [[0.05, GLASS.height], [GLASS.width, 0.05]]) {
    const bar = new THREE.Mesh(new THREE.PlaneGeometry(w, h), bars);
    bar.position.set(0, glassY, faceZ + 0.01);
    dormer.add(bar);
  }
  group.add(dormer);
}

export default defineCabin({
  style: 'dormer',
  display: true,
  walls: {},
  // Dormers want a roof that can be cut round them: no turf or thatch.
  roof: { finishes: ['shingles', 'slate', 'pantiles', 'tin', 'copper'], shape: (width, depth) => buildRoofGeometry(width, depth, RISE) },
  windows: { width: 0.8, height: 0.8 },
  decorate({ group, materials, roof }) {
    for (const x of [-1.5, 1.5]) addDormer(group, x, roof.depth, materials.wall, materials.roofFaces, materials.window, materials.bars);
  },
});
