/** A knotted sculpture, glazed in the site's colour, on a stone plinth. */
import * as THREE from 'three';
import { defineDecor } from '../contract';
import { plinth } from '../parts';

export default defineDecor({
  style: 'sculpture',
  display: true,
  weight: 1,
  radius: 0.3,
  sizes: [0.9, 1.1],
  places: ['corner', 'wall'],
  build(decor) {
    const top = plinth(decor, 0.34, 0.9);
    const knot = new THREE.TorusKnotGeometry(0.12, 0.04, 64, 8, 2 + Math.floor(decor.rng() * 2), 3);
    knot.rotateX(Math.PI / 2);
    knot.translate(0, top + 0.2, 0);
    decor.add(knot, 'glaze');
  },
});
