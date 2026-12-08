/** A bare tree in winter: no leaves, just branches forking into twigs. */
import * as THREE from 'three';
import { defineTree, type TreeBuilder } from '../contract';

const DEPTH = 2;

function branch(tree: TreeBuilder, from: THREE.Vector3, direction: THREE.Vector3, length: number, radius: number, depth: number): void {
  const end = from.clone().addScaledVector(direction, length);
  tree.limb(from.toArray(), end.toArray(), radius, 'bark', 0.65);
  if (depth === 0) return;
  const forks = 2 + Math.floor(tree.rng() * 2);
  for (let i = 0; i < forks; i++) {
    // Off to one side and a little upward, as branches reach for the light.
    const side = new THREE.Vector3(tree.rng() - 0.5, 0, tree.rng() - 0.5).normalize();
    const next = direction.clone().addScaledVector(side, 0.55 + tree.rng() * 0.3).add(new THREE.Vector3(0, 0.25, 0)).normalize();
    branch(tree, end, next, length * (0.62 + tree.rng() * 0.12), radius * 0.6, depth - 1);
  }
}

export default defineTree({
  style: 'bare',
  display: true,
  weight: 2,
  spread: 3,
  trunkRadius: 0.32,
  sizes: [0.75, 1.2],
  build(tree) {
    tree.limb([0, 0, 0], [0, 3, 0], 0.32, 'bark', 0.7);
    const limbs = 3;
    for (let i = 0; i < limbs; i++) {
      const angle = (i / limbs) * Math.PI * 2 + tree.rng() * 0.9;
      const direction = new THREE.Vector3(Math.cos(angle) * 0.6, 1, Math.sin(angle) * 0.6).normalize();
      branch(tree, new THREE.Vector3(0, 2.4 + tree.rng() * 0.6, 0), direction, 1.7, 0.17, DEPTH);
    }
  },
});
