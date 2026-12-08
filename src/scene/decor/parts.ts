/** Part definitions that decorations share: materials for a room, and the pots and plinths things stand in or on. */
import * as THREE from 'three';
import { blend } from '../../site/color';
import type { DecorBuilder } from './contract';

export interface DecorMaterials {
  pot: THREE.Material;
  soil: THREE.Material;
  leaves: THREE.Material;
  darkLeaves: THREE.Material;
  cactus: THREE.Material;
  stone: THREE.Material;
  wood: THREE.Material;
  metal: THREE.Material;
  /** Glazed pottery and the like, in the site's own accent colour. */
  glaze: THREE.Material;
  /** A lampshade, lit from within. */
  glow: THREE.Material;
}

/** Made for each room, so that ornaments take on the site's colour, and freed with it. */
export function createDecorMaterials(accent: string): DecorMaterials {
  const solid = (color: THREE.ColorRepresentation) => new THREE.MeshLambertMaterial({ color, flatShading: true });
  return {
    pot: solid(0xb5653a),
    soil: solid(0x3a2a1e),
    leaves: solid(0x3f7a35),
    darkLeaves: solid(0x2c5a2a),
    cactus: solid(0x5b8a4a),
    stone: solid(0xd8d2c4),
    wood: solid(0x6b4a2e),
    metal: solid(0x3a3d42),
    // Slightly deepened, so that a pale accent still reads as a coloured glaze.
    glaze: new THREE.MeshPhongMaterial({ color: blend(accent, '#000000', 0.15), shininess: 60, flatShading: true }),
    glow: new THREE.MeshBasicMaterial({ color: 0xffe3b0, side: THREE.DoubleSide }),
  };
}

/** A terracotta pot with soil in it. Returns the height of the soil, where a plant starts. */
export function pot(decor: DecorBuilder, radius: number, height: number): number {
  decor.turned([[0, 0], [radius * 0.7, 0], [radius, height * 0.85], [radius * 1.08, height * 0.9], [radius * 1.08, height], [radius * 0.92, height]], 'pot');
  const soilY = height * 0.92;
  decor.turned([[0, soilY], [radius * 0.92, soilY]], 'soil');
  return soilY;
}

/** A square stone plinth, for an ornament to stand on. Returns its top. */
export function plinth(decor: DecorBuilder, width: number, height: number): number {
  const block = new THREE.BoxGeometry(width, height, width);
  block.translate(0, height / 2, 0);
  decor.add(block, 'stone');
  const cap = new THREE.BoxGeometry(width * 1.12, height * 0.05, width * 1.12);
  cap.translate(0, height * 0.975, 0);
  decor.add(cap, 'stone');
  return height;
}
