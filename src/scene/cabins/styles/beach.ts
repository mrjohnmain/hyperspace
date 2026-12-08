/**
 * A striped beach hut under palm thatch, standing on sand. The thatch is what it is, whatever the
 * site's colours, and the stripes only take a pale wash of them.
 */
import * as THREE from 'three';
import { mulberry32 } from '../../../util/random';
import { defineCabin } from '../contract';
import { buildHipRoofGeometry, ROOF_RISE, WALL_HEIGHT } from '../parts';

const RISE = ROOF_RISE * 1.3;

/** Palm fronds hanging all round the eaves, and a tuft on top. */
function addPalmThatch(group: THREE.Group, width: number, depth: number, rise: number): void {
  const frond = new THREE.PlaneGeometry(0.26, 1.15);
  frond.translate(0, -0.575, 0);
  const material = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  const spots: { x: number; z: number; yaw: number }[] = [];
  const step = 0.2;
  for (let x = -width / 2; x <= width / 2; x += step) {
    spots.push({ x, z: depth / 2, yaw: 0 }, { x, z: -depth / 2, yaw: Math.PI });
  }
  for (let z = -depth / 2; z <= depth / 2; z += step) {
    spots.push({ x: width / 2, z, yaw: Math.PI / 2 }, { x: -width / 2, z, yaw: -Math.PI / 2 });
  }
  const fringe = new THREE.InstancedMesh(frond, material, spots.length);
  fringe.name = 'palm-fringe';
  const rng = mulberry32(group.id + 11);
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  spots.forEach((spot, i) => {
    const tilt = new THREE.Euler(-0.45 - rng() * 0.2, spot.yaw + (rng() - 0.5) * 0.25, 0, 'YXZ');
    const length = 0.72 + rng() * 0.32;
    matrix.compose(new THREE.Vector3(spot.x, WALL_HEIGHT + 0.14, spot.z), new THREE.Quaternion().setFromEuler(tilt), new THREE.Vector3(1, length, 1));
    fringe.setMatrixAt(i, matrix);
    fringe.setColorAt(i, color.set(i % 3 === 0 ? 0x8f7b3d : i % 3 === 1 ? 0xb49a52 : 0x6f7a36));
  });
  group.add(fringe);

  const leaf = new THREE.PlaneGeometry(0.34, 1.5);
  leaf.translate(0, 0.75, 0);
  const tuft = new THREE.InstancedMesh(leaf, material, 10);
  tuft.name = 'palm-tuft';
  for (let i = 0; i < 10; i++) {
    const tilt = new THREE.Euler(1.05 + rng() * 0.3, (i / 10) * Math.PI * 2, 0, 'YXZ');
    matrix.compose(new THREE.Vector3(0, WALL_HEIGHT + rise - 0.05, 0), new THREE.Quaternion().setFromEuler(tilt), new THREE.Vector3(1, 1, 1));
    tuft.setMatrixAt(i, matrix);
    tuft.setColorAt(i, color.set(i % 2 ? 0x55732f : 0x6f8f3a));
  }
  group.add(tuft);
}

export default defineCabin({
  style: 'beach',
  display: true,
  walls: { texture: 'stripes', color: '#e6d6b4', lift: 0.55 },
  roof: { color: '#a88f4e', followsSite: false, shape: (width, depth) => buildHipRoofGeometry(width, depth, RISE) },
  windows: { width: 0.8, height: 0.6 },
  decorate({ group, roof }) {
    addPalmThatch(group, roof.width, roof.depth, RISE);
    const sand = new THREE.Mesh(new THREE.CircleGeometry(5.4, 28), new THREE.MeshLambertMaterial({ color: 0xcdbb8e, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    sand.rotation.x = -Math.PI / 2;
    sand.position.y = 0.012;
    sand.name = 'sand';
    group.add(sand);
  },
});
