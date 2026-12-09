/** Part definitions that cabin styles share: measurements, materials and tiles made once, roof shapes and fittings. */
import * as THREE from 'three';
import { HUT_DEPTH } from '../../layout/village';
import { canvasTexture, context2d, createCanvas } from '../canvas';
import type { CabinMaterials } from './contract';
import { ROOF_TEXTURES, WALL_TEXTURES, type FinishTexture, type RoofTextureName, type WallTextureName } from './finishes';
import { paintGlass, type GlassScene } from './paint';

export const WALL_HEIGHT = 3;
export const ROOF_RISE = 1.8;
export const ROOF_OVERHANG = 0.45;
export const DEFAULT_TIMBER = '#7a5a3c';

/** Things all the cabins share, made once, and the tiles their finishes are painted from, made as they're first wanted. */
export interface CabinParts {
  /** A wall finish's tile, shared by every cabin in it. */
  wallTexture(name: WallTextureName): THREE.Texture;
  /** A roof finish's tile, shared by every cabin in it. */
  roofTexture(name: RoofTextureName): THREE.Texture;
  /** The lit room seen through a window. */
  glass(scene: GlassScene): THREE.Material;
  /** White paint, for window frames. */
  white: THREE.Material;
  /** Pale stone, for sills and lintels in masonry. */
  stone: THREE.Material;
  /** Rough stone, for chimneys. */
  chimneyStone: THREE.Material;
  chimneyCap: THREE.Material;
  /** Flowers and leaves in window boxes, coloured by their vertices. */
  flowers: THREE.Material;
  glow: THREE.Texture;
  flameOuter: THREE.BufferGeometry;
  flameInner: THREE.BufferGeometry;
  flameOuterMaterial: THREE.Material;
  flameInnerMaterial: THREE.Material;
  handle: THREE.BufferGeometry;
  handleMaterial: THREE.Material;
  /** Frees everything here, tiles included. Cabins' own geometry and materials go with the cabins. */
  dispose(): void;
}

function finishTexture(finish: FinishTexture): THREE.Texture {
  const canvas = createCanvas(finish.size, finish.size);
  finish.paint(context2d(canvas), finish.size);
  const texture = canvasTexture(canvas, 8);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  // The cabins' faces are mapped in metres (see metricUVs), so this sets the tile's size.
  texture.repeat.set(1 / finish.tile[0], 1 / finish.tile[1]);
  return texture;
}

export function createCabinParts(): CabinParts {
  const walls = new Map<WallTextureName, THREE.Texture>();
  const roofs = new Map<RoofTextureName, THREE.Texture>();
  const glasses = new Map<GlassScene, THREE.Material>();

  const glowCanvas = createCanvas(64, 64);
  const glowCtx = context2d(glowCanvas);
  const glowFill = glowCtx.createRadialGradient(32, 32, 2, 32, 32, 32);
  glowFill.addColorStop(0, 'rgba(255, 170, 70, 0.75)');
  glowFill.addColorStop(1, 'rgba(255, 110, 20, 0)');
  glowCtx.fillStyle = glowFill;
  glowCtx.fillRect(0, 0, 64, 64);

  const remember = <K, V>(cache: Map<K, V>, key: K, make: () => V): V => {
    let value = cache.get(key);
    if (!value) cache.set(key, (value = make()));
    return value;
  };
  const chimneyStone = new THREE.MeshLambertMaterial({ color: 0xb8b2aa });
  let chimneyTexture: THREE.Texture | null = null;

  const parts: CabinParts = {
    wallTexture: (name) => remember(walls, name, () => finishTexture(WALL_TEXTURES[name])),
    roofTexture: (name) => remember(roofs, name, () => finishTexture(ROOF_TEXTURES[name])),
    glass: (scene) =>
      remember(glasses, scene, () => {
        const canvas = createCanvas(128, 128);
        paintGlass(context2d(canvas), 128, scene);
        return new THREE.MeshBasicMaterial({ map: canvasTexture(canvas, 4) });
      }),
    white: new THREE.MeshLambertMaterial({ color: 0xe8e4da }),
    stone: new THREE.MeshLambertMaterial({ color: 0xc4bcae }),
    get chimneyStone() {
      chimneyTexture ??= parts.wallTexture('rubble');
      chimneyStone.map = chimneyTexture;
      return chimneyStone;
    },
    chimneyCap: new THREE.MeshLambertMaterial({ color: 0x3f3b38 }),
    flowers: new THREE.MeshLambertMaterial({ vertexColors: true }),
    glow: canvasTexture(glowCanvas, 1),
    flameOuter: new THREE.ConeGeometry(0.1, 0.36, 10),
    flameInner: new THREE.ConeGeometry(0.055, 0.22, 8),
    flameOuterMaterial: new THREE.MeshBasicMaterial({ color: 0xff7a1a, fog: false, toneMapped: false }),
    flameInnerMaterial: new THREE.MeshBasicMaterial({ color: 0xffe08a, fog: false, toneMapped: false }),
    handle: new THREE.CylinderGeometry(0.03, 0.022, 0.62, 8),
    handleMaterial: new THREE.MeshLambertMaterial({ color: 0x3b2a1a }),
    dispose() {
      [...walls.values(), ...roofs.values(), parts.glow].forEach((texture) => texture.dispose());
      for (const glass of glasses.values()) {
        (glass as THREE.MeshBasicMaterial).map?.dispose();
        glass.dispose();
      }
      [parts.white, parts.stone, chimneyStone, parts.chimneyCap, parts.flowers, parts.flameOuterMaterial, parts.flameInnerMaterial, parts.handleMaterial].forEach((material) => material.dispose());
      [parts.flameOuter, parts.flameInner, parts.handle].forEach((geometry) => geometry.dispose());
    },
  };
  return parts;
}

/**
 * Maps a geometry's faces in metres, so that a finish's tile is the same size on every face of
 * every cabin: across each face horizontally, and up it (or up the slope). Flat faces, top or
 * bottom, are mapped from above. `yOffset` lifts the geometry to where it stands on the cabin, so
 * that a pattern tied to the wall's height (half-timbering) lines up from the ground.
 * Each face must have corners of its own, as boxes and the roofs here do.
 */
export function metricUVs(geometry: THREE.BufferGeometry, yOffset = 0): THREE.BufferGeometry {
  if (!geometry.getAttribute('normal')) geometry.computeVertexNormals();
  const position = geometry.getAttribute('position');
  const normal = geometry.getAttribute('normal');
  const uv = new Float32Array(position.count * 2);
  const [p, n, t, b] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < position.count; i++) {
    p.fromBufferAttribute(position, i);
    p.y += yOffset;
    n.fromBufferAttribute(normal, i).normalize();
    if (Math.abs(n.y) > 0.9) {
      uv[i * 2] = p.x;
      uv[i * 2 + 1] = p.z;
      continue;
    }
    t.set(n.z, 0, -n.x).normalize();
    b.crossVectors(n, t);
    uv[i * 2] = p.dot(t);
    uv[i * 2 + 1] = p.dot(b);
  }
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return geometry;
}

/** Which of a roof's materials each face takes: its slopes, the walls of its gables, its underside. */
export const ROOF_FACE = { slope: 0, gable: 1, soffit: 2 } as const;

/**
 * Readies a roof for its finish: mapped in metres, and its faces grouped so that its slopes take the
 * roof's finish, its upright gable ends the walls', and its underside the trim's.
 */
export function finishRoof(geometry: THREE.BufferGeometry, yOffset = WALL_HEIGHT): THREE.BufferGeometry {
  metricUVs(geometry, yOffset);
  const index = geometry.getIndex();
  const position = geometry.getAttribute('position');
  const count = index ? index.count : position.count;
  const at = (i: number) => (index ? index.getX(i) : i);
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const triangle = new THREE.Triangle();
  const normal = new THREE.Vector3();
  geometry.clearGroups();
  let start = 0;
  let current = -1;
  for (let i = 0; i < count; i += 3) {
    triangle.set(a.fromBufferAttribute(position, at(i)), b.fromBufferAttribute(position, at(i + 1)), c.fromBufferAttribute(position, at(i + 2)));
    triangle.getNormal(normal);
    const face = normal.y < -0.9 ? ROOF_FACE.soffit : Math.abs(normal.y) < 0.1 ? ROOF_FACE.gable : ROOF_FACE.slope;
    if (face !== current) {
      if (current >= 0) geometry.addGroup(start, i - start, current);
      start = i;
      current = face;
    }
  }
  if (current >= 0) geometry.addGroup(start, count - start, current);
  return geometry;
}

/**
 * The underside of a roof: its whole footprint, closed so that the overhang is solid from below.
 * Corners of its own, so its normal faces down rather than being averaged with the slopes'.
 */
export function soffit(w: number, d: number): number[][] {
  return [[-w, 0, d], [w, 0, d], [w, 0, -d], [-w, 0, -d]];
}

/** Triangles for a soffit whose four corners start at `first`, wound to face down. */
export function soffitIndex(first: number): number[] {
  return [first, first + 2, first + 1, first, first + 3, first + 2];
}

/** A gable roof prism spanning the hut's width, ridge along x. */
export function buildRoofGeometry(width: number, depth: number, rise: number): THREE.BufferGeometry {
  const w = width / 2;
  const d = depth / 2;
  const v = [
    [-w, 0, d], [w, 0, d], [w, rise, 0], [-w, rise, 0], // front slope
    [w, 0, -d], [-w, 0, -d], [-w, rise, 0], [w, rise, 0], // back slope
    [-w, 0, -d], [-w, 0, d], [-w, rise, 0], // left gable
    [w, 0, d], [w, 0, -d], [w, rise, 0], // right gable
    ...soffit(w, d),
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(v.flat(), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 11, 12, 13, ...soffitIndex(14)]);
  geometry.computeVertexNormals();
  return geometry;
}

/** A hipped roof: slopes on all four sides, up to a short ridge. */
export function buildHipRoofGeometry(width: number, depth: number, rise: number): THREE.BufferGeometry {
  const w = width / 2;
  const d = depth / 2;
  const ridge = Math.max(0, w - d);
  const v = [
    [-w, 0, d], [w, 0, d], [ridge, rise, 0], [-ridge, rise, 0], // front
    [w, 0, -d], [-w, 0, -d], [-ridge, rise, 0], [ridge, rise, 0], // back
    [-w, 0, -d], [-w, 0, d], [-ridge, rise, 0], // left
    [w, 0, d], [w, 0, -d], [ridge, rise, 0], // right
    ...soffit(w, d),
  ];
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(v.flat(), 3));
  geometry.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7, 8, 9, 10, 11, 12, 13, ...soffitIndex(14)]);
  geometry.computeVertexNormals();
  return geometry;
}

/** A chimney rising through the roof: in the walls' brick if they're brick, otherwise in stone. */
export function addChimney(group: THREE.Group, x: number, z: number, height: number, materials: Pick<CabinMaterials, 'chimney'>, parts: CabinParts): void {
  const chimney = new THREE.Mesh(metricUVs(new THREE.BoxGeometry(0.72, height, 0.72)), materials.chimney);
  chimney.position.set(x, WALL_HEIGHT + height / 2 - 0.3, z);
  chimney.name = 'chimney';
  group.add(chimney);
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.14, 0.88), parts.chimneyCap);
  top.position.set(x, WALL_HEIGHT + height - 0.23, z);
  group.add(top);
}

/** A board or beam of trim across the front wall, at height y. */
export function addFrontBoard(group: THREE.Group, material: THREE.Material, width: number, height: number, y: number): THREE.Mesh {
  const board = new THREE.Mesh(new THREE.BoxGeometry(width, height, 0.08), material);
  board.position.set(0, y, HUT_DEPTH / 2 + 0.05);
  group.add(board);
  return board;
}

const TORCH_X = 1.03;
const TORCH_Y = 1.72;

/** A flaming torch on the wall beside a door. Returns what flickers. */
export function addTorch(group: THREE.Group, side: -1 | 1, parts: CabinParts): THREE.Object3D {
  const torch = new THREE.Group();
  torch.name = 'torch';
  torch.position.set(side * TORCH_X, TORCH_Y, HUT_DEPTH / 2 + 0.1);
  torch.rotation.z = side * -0.12;
  torch.rotation.x = 0.12;
  const handle = new THREE.Mesh(parts.handle, parts.handleMaterial);
  torch.add(handle);
  const flame = new THREE.Group();
  flame.name = 'torch-flame';
  flame.position.y = 0.46;
  flame.add(new THREE.Mesh(parts.flameOuter, parts.flameOuterMaterial));
  const inner = new THREE.Mesh(parts.flameInner, parts.flameInnerMaterial);
  inner.position.y = -0.05;
  flame.add(inner);
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: parts.glow, transparent: true, depthWrite: false, fog: false, toneMapped: false, blending: THREE.AdditiveBlending }));
  glow.scale.setScalar(1.15);
  flame.add(glow);
  torch.add(flame);
  group.add(torch);
  return flame;
}
