/** Puts a cabin together: what every cabin has, around what its style adds. */
import * as THREE from 'three';
import { HUT_DEPTH, HUT_WIDTH, type HutPlacement } from '../../layout/village';
import { blend } from '../../site/color';
import { createDoor, type DoorHandle, type DoorStyle } from '../door';
import type { CabinAdapter, CabinMaterials } from './contract';
import { addTorch, addWindows, DEFAULT_TIMBER, ROOF_OVERHANG, WALL_HEIGHT, type CabinParts } from './parts';

export interface Hut {
  placement: HutPlacement;
  group: THREE.Group;
  door: DoorHandle;
  /** The torches' flames, which flicker. */
  flames: THREE.Object3D[];
  /** The walls and roof, which hide doors behind them. */
  solid: THREE.Object3D[];
  setPalette(accent: string, background: string): void;
}

export function buildHut(placement: HutPlacement, style: DoorStyle, parts: CabinParts, cabin: CabinAdapter): Hut {
  const group = new THREE.Group();
  group.position.set(placement.x, 0, placement.z);
  group.rotation.y = placement.rotationY;
  group.name = `hut-${placement.index}`;
  group.userData.cabinStyle = cabin.style;

  const materials: CabinMaterials = {
    wall: new THREE.MeshLambertMaterial({ map: parts.wallTextures[cabin.walls.texture], color: cabin.walls.color }),
    roof: new THREE.MeshLambertMaterial({ color: cabin.roof.color, side: THREE.DoubleSide }),
    window: new THREE.MeshBasicMaterial({ color: 0xffc66e }),
    bars: new THREE.MeshLambertMaterial({ color: 0x2a1c12 }),
    trim: new THREE.MeshLambertMaterial({ color: blend(DEFAULT_TIMBER, '#000000', 0.45) }),
  };

  const body = new THREE.Mesh(new THREE.BoxGeometry(HUT_WIDTH, WALL_HEIGHT, HUT_DEPTH), materials.wall);
  body.position.y = WALL_HEIGHT / 2;
  group.add(body);

  const footprint = { width: HUT_WIDTH + ROOF_OVERHANG * 2, depth: HUT_DEPTH + ROOF_OVERHANG * 2 };
  const roof = new THREE.Mesh(cabin.roof.shape(footprint.width, footprint.depth), materials.roof);
  roof.position.y = WALL_HEIGHT;
  roof.name = `roof-${cabin.style}`;
  group.add(roof);

  addWindows(group, cabin.windows, materials.window, materials.bars);
  cabin.decorate?.({ group, parts, materials, roof: footprint });

  const flames = [addTorch(group, -1, parts), addTorch(group, 1, parts)];

  const door = createDoor(style);
  door.group.position.set(0, 0, HUT_DEPTH / 2);
  group.add(door.group);

  return {
    placement,
    group,
    door,
    flames,
    solid: [body, roof],
    setPalette(accent, background) {
      // Lifted a little, because the accent has to read under moonlight.
      materials.wall.color.set(blend(blend(accent, background, 0.2), '#ffffff', cabin.walls.lift));
      if (cabin.roof.followsSite) materials.roof.color.set(blend(accent, '#000000', 0.35));
    },
  };
}
