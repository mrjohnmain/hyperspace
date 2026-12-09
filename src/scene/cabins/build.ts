/** Puts a cabin together: what every cabin has, around what its style adds. */
import * as THREE from 'three';
import { HUT_DEPTH, HUT_WIDTH, type HutPlacement } from '../../layout/village';
import { blend } from '../../site/color';
import { createDoor, type DoorHandle, type DoorStyle } from '../door';
import type { EnvironmentName } from '../environments/catalog';
import type { CabinAdapter, CabinMaterials } from './contract';
import { chooseLook, type CabinLook } from './finishes';
import { addTorch, DEFAULT_TIMBER, finishRoof, metricUVs, ROOF_OVERHANG, WALL_HEIGHT, type CabinParts } from './parts';
import { addWindows } from './windows';

export interface Hut {
  placement: HutPlacement;
  group: THREE.Group;
  door: DoorHandle;
  /** What its outside is made of. */
  look: CabinLook;
  /** The torches' flames, which flicker. */
  flames: THREE.Object3D[];
  /** The walls and roof, which hide doors behind them. */
  solid: THREE.Object3D[];
  /**
   * Dresses the outside in the site's colours, once they're known: the painted accents (shutters,
   * window boxes, fascias). The walls and roof keep their own finishes.
   */
  setPalette(accent: string, background: string): void;
}

export interface HutOptions {
  /** Chooses the cabin's finishes: the same seed, the same cabin. Its plot's number, if not given. */
  seed?: number;
  /** What it stands in, which makes some finishes likelier than others. */
  environment?: EnvironmentName;
}

/** How far the site's accent is lifted toward white, to read under moonlight. */
const ACCENT_LIFT = 0.18;

export function buildHut(placement: HutPlacement, style: DoorStyle, parts: CabinParts, cabin: CabinAdapter, options: HutOptions = {}): Hut {
  const group = new THREE.Group();
  group.position.set(placement.x, 0, placement.z);
  group.rotation.y = placement.rotationY;
  group.name = `hut-${placement.index}`;
  group.userData.cabinStyle = cabin.style;

  const look = chooseLook(options.seed ?? placement.index, { walls: cabin.walls.finishes, roofs: cabin.roof.finishes, windows: cabin.windows }, options.environment);
  group.userData.look = { wall: look.wall.name, roof: look.roof.name, windows: look.windows };

  const wall = new THREE.MeshLambertMaterial({ map: parts.wallTexture(look.wall.texture), color: look.wallTint });
  const roof = new THREE.MeshLambertMaterial({ map: parts.roofTexture(look.roof.texture), color: look.roofTint, side: THREE.DoubleSide });
  const trim = new THREE.MeshLambertMaterial({ color: blend(DEFAULT_TIMBER, '#000000', 0.45) });
  const accent = new THREE.MeshLambertMaterial({ color: look.accent });
  const materials: CabinMaterials = {
    wall,
    roof,
    roofFaces: [roof, wall, trim],
    window: parts.glass(look.windows.scene),
    bars: look.windows.frame === 'accent' ? accent : look.windows.frame === 'white' ? parts.white : trim,
    trim,
    accent,
    chimney: look.wall.family === 'brick' ? wall : parts.chimneyStone,
  };

  const body = new THREE.Mesh(metricUVs(new THREE.BoxGeometry(HUT_WIDTH, WALL_HEIGHT, HUT_DEPTH), WALL_HEIGHT / 2), materials.wall);
  body.position.y = WALL_HEIGHT / 2;
  body.name = 'walls';
  group.add(body);

  const footprint = { width: HUT_WIDTH + ROOF_OVERHANG * 2, depth: HUT_DEPTH + ROOF_OVERHANG * 2 };
  const roofMesh = new THREE.Mesh(finishRoof(cabin.roof.shape(footprint.width, footprint.depth)), materials.roofFaces);
  roofMesh.position.y = WALL_HEIGHT;
  roofMesh.name = `roof-${cabin.style}`;
  group.add(roofMesh);

  // A fascia board along the front eaves, in the site's colour, so every cabin shows it somewhere.
  const fascia = new THREE.Mesh(new THREE.BoxGeometry(footprint.width, 0.14, 0.05), materials.accent);
  fascia.position.set(0, WALL_HEIGHT - 0.07, footprint.depth / 2 - 0.03);
  fascia.name = 'fascia';
  group.add(fascia);

  addWindows(group, cabin.windows, look, materials, parts);
  cabin.decorate?.({ group, parts, materials, roof: footprint });

  const flames = [addTorch(group, -1, parts), addTorch(group, 1, parts)];

  const door = createDoor(style);
  door.group.position.set(0, 0, HUT_DEPTH / 2);
  group.add(door.group);

  return {
    placement,
    group,
    door,
    look,
    flames,
    solid: [body, roofMesh],
    setPalette(accentColour, background) {
      accent.color.set(blend(blend(accentColour, background, 0.2), '#ffffff', ACCENT_LIFT));
    },
  };
}
