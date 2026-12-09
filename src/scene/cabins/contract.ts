/**
 * The contract every cabin style keeps. A style's adapter holds everything particular to it: its
 * roof's shape, its windows' size, the finishes it allows itself and whatever else it adds. What all
 * cabins have in common (the body, windows either side of the door, torches, the door itself) is
 * built around it from ./parts.ts and ./windows.ts, and each cabin's finishes (timber, stone, brick,
 * render or turf walls; shingles, thatch, slate, tiles, tin, turf or copper roofs) are chosen for it
 * by ./finishes.ts.
 * Styles are found automatically: any module in ./styles whose default export is an adapter is
 * registered. See ./registry.ts.
 */
import type * as THREE from 'three';
import type { CabinParts } from './parts';

export interface CabinMaterials {
  /** The walls' finish. */
  wall: THREE.MeshLambertMaterial;
  /** The roof's finish, on its slopes. */
  roof: THREE.MeshLambertMaterial;
  /** For a roof readied by finishRoof(): its slopes, its gable ends (in the walls' finish) and its underside. */
  roofFaces: THREE.Material[];
  /** Window glass, a lit room behind it. */
  window: THREE.Material;
  /** Window frames and glazing bars. */
  bars: THREE.Material;
  /** Dark timber, for boards and beams. */
  trim: THREE.Material;
  /** Paint in the site's accent colour: shutters, window boxes, fascias and awnings. */
  accent: THREE.MeshLambertMaterial;
  /** Brick, if the walls are, otherwise stone. */
  chimney: THREE.Material;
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
    /**
     * The wall finishes the style may be built in, by name or family ('timber', 'stone', 'brick',
     * 'mud', 'turf', 'metal'): any of the usual ones, if not given. See WALL_FINISHES.
     */
    finishes?: readonly string[];
  };
  readonly roof: {
    /** The roof finishes it may have, by name: any of the usual ones, if not given. See ROOF_FINISHES. */
    finishes?: readonly string[];
    /**
     * The roof, sitting on top of the walls, within the footprint it's given. Each face needs corners
     * of its own, so that it can be mapped and given its material (see finishRoof()).
     */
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
