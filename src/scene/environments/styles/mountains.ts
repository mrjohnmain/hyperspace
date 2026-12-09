/** The original: a grassy valley ringed by snow-capped mountains, with dirt paths. */
import * as THREE from 'three';
import { terrainHeight, worldDimensions } from '../../../layout/village';
import { buildGroundGeometry, buildMountainGeometry } from '../../landscape';
import { paintDirt, paintGrass } from '../../textures';
import { defineEnvironment, NIGHT_LIGHTING } from '../contract';
import { repeatingTexture } from '../parts';

/** The mountains' height, at most, as a share of their distance from the middle, and in metres. */
const PEAK_SLOPE = 0.32;
const MAX_PEAK = 120;

export default defineEnvironment({
  name: 'mountains',
  dimensions: worldDimensions,
  terrainHeight,
  trees: 'any',
  lighting: NIGHT_LIGHTING,
  build({ dims }) {
    const group = new THREE.Group();
    group.name = 'environment-mountains';

    const grass = repeatingTexture(1024, (ctx) => paintGrass(ctx, 1024), (dims.mountainOuter + 60) / 7);
    const ground = new THREE.Mesh(buildGroundGeometry(dims), new THREE.MeshLambertMaterial({ map: grass, vertexColors: true }));
    ground.name = 'ground';
    group.add(ground);

    // Close by, so not so tall as to wall the valley in: no higher than looks right from the middle.
    const peak = Math.min(MAX_PEAK, PEAK_SLOPE * (dims.mountainInner + (dims.mountainOuter - dims.mountainInner) / 2));
    const mountains = new THREE.Mesh(
      buildMountainGeometry(dims, 7, 720, 36, { peak, rise: 1.3, snowLine: peak * 0.5 }),
      new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    );
    mountains.name = 'mountains';
    group.add(mountains);

    const dirt = repeatingTexture(256, (ctx) => paintDirt(ctx, 256), 1);
    const pathMaterial = new THREE.MeshLambertMaterial({ map: dirt, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const clearing = new THREE.Mesh(new THREE.CircleGeometry(3, 32), pathMaterial);
    clearing.rotation.x = -Math.PI / 2;
    clearing.position.y = 0.02;
    clearing.name = 'clearing';
    group.add(clearing);

    return { group, pathMaterial, colliders: [] };
  },
});
