/** A single sloping roof, wide windows, an awning in the site's colour over the door and a stovepipe. */
import * as THREE from 'three';
import { HUT_DEPTH } from '../../../layout/village';
import { defineCabin } from '../contract';
import { ROOF_RISE, soffit, soffitIndex, WALL_HEIGHT } from '../parts';

/** A single slope, rising from the front of the cabin to the back. */
function buildLeanToRoofGeometry(width: number, depth: number, rise: number): THREE.BufferGeometry {
  const w = width / 2;
  const d = depth / 2;
  const v = [
    [-w, 0, d], [w, 0, d], [w, rise, -d], [-w, rise, -d], // the slope
    [-w, 0, d], [-w, rise, -d], [-w, 0, -d], // left end
    [w, 0, d], [w, 0, -d], [w, rise, -d], // right end
    [-w, 0, -d], [-w, rise, -d], [w, rise, -d], [w, 0, -d], // back
    ...soffit(w, d),
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(v.flat(), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 10, 12, 13, ...soffitIndex(14)]);
  geometry.computeVertexNormals();
  return geometry;
}

export default defineCabin({
  style: 'leanTo',
  display: true,
  walls: {},
  // Too shallow for thatch to shed the rain.
  roof: { finishes: ['shingles', 'slate', 'tin', 'turf', 'copper', 'pantiles'], shape: (width, depth) => buildLeanToRoofGeometry(width, depth, ROOF_RISE * 0.7) },
  windows: { width: 1.2, height: 0.7 },
  decorate({ group, materials }) {
    const awning = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.09, 1), materials.accent);
    awning.position.set(0, 2.72, HUT_DEPTH / 2 + 0.5);
    awning.rotation.x = 0.24;
    awning.name = 'awning';
    group.add(awning);
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.13, 1.5, 10), new THREE.MeshLambertMaterial({ color: 0x33363b }));
    pipe.position.set(-1.9, WALL_HEIGHT + 1.3, -1.5);
    pipe.name = 'stovepipe';
    group.add(pipe);
  },
});
