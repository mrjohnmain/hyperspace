/** Part definitions that tree styles share: materials made once, and putting a tree together. */
import * as THREE from 'three';
import { assembleModel } from '../lowPoly';
import type { TreeBuilder, TreeMaterial } from './contract';

/** Things all the trees share, made once. */
export interface TreeMaterials {
  bark: THREE.Material;
  birchBark: THREE.Material;
  palmBark: THREE.Material;
  needles: THREE.Material;
  leaves: THREE.Material;
  birchLeaves: THREE.Material;
  palmLeaves: THREE.Material;
  coconut: THREE.Material;
  /** Dead wood, bleached grey by sun and dust. */
  deadwood: THREE.Material;
  /** Dry, dusty scrub. */
  scrub: THREE.Material;
}

export function createTreeMaterials(): TreeMaterials {
  // Flat shading gives the low-poly look the cabins have.
  const solid = (color: number) => new THREE.MeshLambertMaterial({ color, flatShading: true });
  return {
    bark: solid(0x5a4030),
    birchBark: solid(0xd9d4c7),
    palmBark: solid(0x8a6f4c),
    needles: solid(0x2c4a30),
    leaves: solid(0x3f6b2f),
    birchLeaves: solid(0x6f8f3a),
    palmLeaves: new THREE.MeshLambertMaterial({ color: 0x4f7a2f, side: THREE.DoubleSide, flatShading: true }),
    coconut: solid(0x4a3524),
    deadwood: solid(0x7a6e62),
    scrub: solid(0x6e6a42),
  };
}

/** Builds a tree with `build`, its look fixed by `seed`. */
export function assembleTree(build: (tree: TreeBuilder) => void, seed: number, materials: TreeMaterials): THREE.Group {
  return assembleModel<TreeMaterial>(build, seed, materials, 'tree');
}
