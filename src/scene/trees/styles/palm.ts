/** A palm: a slender trunk curving as it rises, under a crown of arching fronds. */
import * as THREE from 'three';
import { defineTree } from '../contract';

const SEGMENTS = 6;
const FRONDS = 9;

export default defineTree({
  style: 'palm',
  display: true,
  weight: 2,
  spread: 2.8,
  trunkRadius: 0.22,
  sizes: [0.85, 1.15],
  build(tree) {
    // Leaning more the higher it goes, toward one side.
    const lean = tree.rng() * Math.PI * 2;
    let point = new THREE.Vector3(0, 0, 0);
    for (let i = 0; i < SEGMENTS; i++) {
      const tilt = 0.05 + (i / SEGMENTS) * 0.3;
      const step = new THREE.Vector3(Math.sin(lean) * Math.sin(tilt), Math.cos(tilt), Math.cos(lean) * Math.sin(tilt)).multiplyScalar(1.1);
      const next = point.clone().add(step);
      tree.limb(point.toArray(), next.toArray(), 0.22 - i * 0.012, 'palmBark', 0.92);
      point = next;
    }
    const top = point.toArray();
    for (let i = 0; i < FRONDS; i++) {
      const yaw = (i / FRONDS) * Math.PI * 2 + (tree.rng() - 0.5) * 0.4;
      tree.frond(top, yaw, 0.45 + tree.rng() * 0.25, 1.5 + tree.rng() * 0.4, 2.4 + tree.rng() * 0.4, 0.7, 'palmLeaves');
    }
    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * Math.PI * 2;
      tree.clump([top[0] + Math.cos(angle) * 0.16, top[1] - 0.22, top[2] + Math.sin(angle) * 0.16], 0.13, 'coconut');
    }
  },
});
