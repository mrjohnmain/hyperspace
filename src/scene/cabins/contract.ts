/**
 * The contract every cabin style keeps. A style's adapter holds everything particular to it: its
 * walls, its roof, its windows and whatever else it adds. What all cabins have in common (the body,
 * windows either side of the door, torches, the door itself) is built around it from ./parts.ts.
 * Styles are found automatically: any module in ./styles whose default export is an adapter is
 * registered. See ./registry.ts.
 */
import type * as THREE from 'three';
import type { CabinParts } from './parts';

export interface CabinMaterials {
  wall: THREE.MeshLambertMaterial;
  roof: THREE.MeshLambertMaterial;
  /** Window glass, lit from within. */
  window: THREE.Material;
  /** Window bars. */
  bars: THREE.Material;
  /** Dark timber, for boards, beams and awnings. */
  trim: THREE.Material;
}

/** What a style is given to add its own features to a cabin. */
export interface CabinDecoration {
  /** The cabin, its front facing +z, its floor at y = 0. */
  group: THREE.Group;
  parts: CabinParts;
  materials: CabinMaterials;
  /** The roof's footprint, overhang included. */
  roof: { width: number; depth: number };
}

export interface CabinAdapter {
  /** A name for the style, unique among them, such as 'gable'. */
  readonly style: string;
  /** False keeps the style out of the village: no cabin is built in it. */
  readonly display: boolean;
  readonly walls: {
    texture: keyof CabinParts['wallTextures'];
    /** Before the site's colours are known. */
    color: string;
    /** How far the site's accent is lifted toward white, to read under moonlight. */
    lift: number;
  };
  readonly roof: {
    color: string;
    /** Whether the roof takes on the site's accent colour, or keeps its own. */
    followsSite: boolean;
    /** The roof, sitting on top of the walls, within the footprint it's given. */
    shape(width: number, depth: number): THREE.BufferGeometry;
  };
  /** The size of the windows either side of the door. */
  readonly windows: { width: number; height: number };
  /** Adds what sets the style apart, beyond its roof. */
  decorate?(cabin: CabinDecoration): void;
}

/** Declares a style, checking it against the contract. */
export function defineCabin(adapter: CabinAdapter): CabinAdapter {
  return adapter;
}
