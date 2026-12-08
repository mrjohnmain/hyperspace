/** Part definitions that cabin styles share: measurements, materials made once, roof shapes and fittings. */
import * as THREE from 'three';
import { HUT_DEPTH } from '../../layout/village';
import { blend } from '../../site/color';
import { canvasTexture, context2d, createCanvas } from '../canvas';

export const WALL_HEIGHT = 3;
export const ROOF_RISE = 1.8;
export const ROOF_OVERHANG = 0.45;
export const DEFAULT_TIMBER = '#7a5a3c';
/** Plank walls in plain timber, until the site's colours are known. */
export const TIMBER_WALLS = { texture: 'planks', color: DEFAULT_TIMBER, lift: 0.3 } as const;
/** A dark timber roof, before it takes on the site's colour. */
export const TIMBER_ROOF_COLOR = blend(DEFAULT_TIMBER, '#000000', 0.6);

/** Things all the cabins share, made once. */
export interface CabinParts {
  wallTextures: { planks: THREE.Texture; stripes: THREE.Texture };
  glow: THREE.Texture;
  flameOuter: THREE.BufferGeometry;
  flameInner: THREE.BufferGeometry;
  flameOuterMaterial: THREE.Material;
  flameInnerMaterial: THREE.Material;
  handle: THREE.BufferGeometry;
  handleMaterial: THREE.Material;
}

export function createCabinParts(planks: THREE.Texture): CabinParts {
  const stripesCanvas = createCanvas(128, 64);
  const stripesCtx = context2d(stripesCanvas);
  stripesCtx.fillStyle = '#ffffff';
  stripesCtx.fillRect(0, 0, 128, 64);
  stripesCtx.fillStyle = '#8f8f8f';
  for (let x = 0; x < 128; x += 32) stripesCtx.fillRect(x, 0, 16, 64);
  const stripes = canvasTexture(stripesCanvas, 4);
  stripes.wrapS = stripes.wrapT = THREE.RepeatWrapping;
  stripes.repeat.set(3, 1);

  const glowCanvas = createCanvas(64, 64);
  const glowCtx = context2d(glowCanvas);
  const glowFill = glowCtx.createRadialGradient(32, 32, 2, 32, 32, 32);
  glowFill.addColorStop(0, 'rgba(255, 170, 70, 0.75)');
  glowFill.addColorStop(1, 'rgba(255, 110, 20, 0)');
  glowCtx.fillStyle = glowFill;
  glowCtx.fillRect(0, 0, 64, 64);

  return {
    wallTextures: { planks, stripes },
    glow: canvasTexture(glowCanvas, 1),
    flameOuter: new THREE.ConeGeometry(0.1, 0.36, 10),
    flameInner: new THREE.ConeGeometry(0.055, 0.22, 8),
    flameOuterMaterial: new THREE.MeshBasicMaterial({ color: 0xff7a1a, fog: false, toneMapped: false }),
    flameInnerMaterial: new THREE.MeshBasicMaterial({ color: 0xffe08a, fog: false, toneMapped: false }),
    handle: new THREE.CylinderGeometry(0.03, 0.022, 0.62, 8),
    handleMaterial: new THREE.MeshLambertMaterial({ color: 0x3b2a1a }),
  };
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

/** A stone chimney rising through the roof. */
export function addChimney(group: THREE.Group, x: number, z: number, height: number): void {
  const stone = new THREE.MeshLambertMaterial({ color: 0x6f6a66 });
  const cap = new THREE.MeshLambertMaterial({ color: 0x3f3b38 });
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.72, height, 0.72), stone);
  chimney.position.set(x, WALL_HEIGHT + height / 2 - 0.3, z);
  chimney.name = 'chimney';
  group.add(chimney);
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.14, 0.88), cap);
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

/** Windows either side of the door, softly lit from within. */
export function addWindows(group: THREE.Group, size: { width: number; height: number }, pane: THREE.Material, bars: THREE.Material): void {
  const { width, height } = size;
  for (const side of [-1, 1]) {
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(width, height), pane);
    glass.position.set(side * 2.05, 1.7, HUT_DEPTH / 2 + 0.01);
    group.add(glass);
    for (const [w, h] of [[0.07, height], [width, 0.07]]) {
      const bar = new THREE.Mesh(new THREE.PlaneGeometry(w, h), bars);
      bar.position.set(side * 2.05, 1.7, HUT_DEPTH / 2 + 0.02);
      group.add(bar);
    }
  }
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
