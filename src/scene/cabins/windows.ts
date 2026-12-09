/**
 * The windows either side of a cabin's door: framed, with glazing bars, a sill and a lintel, and on
 * some cabins an arched head, shutters or a box of flowers. Behind the glass, a warm room. Each kind
 * of piece is merged into one mesh per cabin, and the glass's picture and most materials are shared.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { HUT_DEPTH } from '../../layout/village';
import { mulberry32 } from '../../util/random';
import type { CabinMaterials } from './contract';
import type { CabinLook } from './finishes';
import type { CabinParts } from './parts';

export const WINDOW_X = 2.05;
export const WINDOW_Y = 1.7;
const FACE = HUT_DEPTH / 2;
const FRAME = 0.08;
const FRAME_DEPTH = 0.08;
const BAR = 0.035;

const FLOWER_COLOURS = [0xe8e4d8, 0xe8c440, 0xd8609a, 0xc83a32, 0x8a6ad8, 0xf09040];

function box(w: number, h: number, d: number, x: number, y: number, z: number, rotation = 0): THREE.BufferGeometry {
  const geometry = new THREE.BoxGeometry(w, h, d);
  if (rotation) geometry.rotateZ(rotation);
  geometry.translate(x, y, z);
  return geometry;
}

/** Merges pieces that may be indexed or not, keeping only what they all have. */
function merge(pieces: THREE.BufferGeometry[], colour = false): THREE.BufferGeometry {
  const flat = pieces.map((piece) => {
    const geometry = piece.index ? piece.toNonIndexed() : piece;
    if (geometry !== piece) piece.dispose();
    for (const name of Object.keys(geometry.attributes)) {
      if (!['position', 'normal', 'uv', ...(colour ? ['color'] : [])].includes(name)) geometry.deleteAttribute(name);
    }
    return geometry;
  });
  const merged = mergeGeometries(flat, false) ?? new THREE.BufferGeometry();
  flat.forEach((geometry) => geometry.dispose());
  return merged;
}

function coloured(geometry: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const colour = new THREE.Color(hex);
  const count = geometry.getAttribute('position').count;
  const data = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colour.toArray(data, i * 3);
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(data, 3));
  return geometry;
}

/** The glass of an arched window: upright sides, and a half-round head. Mapped 0 to 1 across. */
function archedGlass(width: number, height: number): THREE.BufferGeometry {
  const r = width / 2;
  const spring = height / 2 - r;
  const shape = new THREE.Shape();
  shape.moveTo(-r, -height / 2);
  shape.lineTo(r, -height / 2);
  shape.lineTo(r, spring);
  shape.absarc(0, spring, r, 0, Math.PI, false);
  shape.lineTo(-r, -height / 2);
  const geometry = new THREE.ShapeGeometry(shape, 12);
  const position = geometry.getAttribute('position');
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < position.count; i++) uv.setXY(i, (position.getX(i) + r) / width, (position.getY(i) + height / 2) / height);
  return geometry;
}

/** Adds both windows to a cabin, in the look chosen for it. */
export function addWindows(group: THREE.Group, size: { width: number; height: number }, look: CabinLook, materials: CabinMaterials, parts: CabinParts): void {
  const { width, height } = size;
  const { windows } = look;
  const arched = windows.shape === 'arched';
  const glass: THREE.BufferGeometry[] = [];
  const frame: THREE.BufferGeometry[] = [];
  const sills: THREE.BufferGeometry[] = [];
  const painted: THREE.BufferGeometry[] = [];
  const flowers: THREE.BufferGeometry[] = [];
  const rng = mulberry32(Math.round(width * 1000 + height * 7) + windows.panes[0]);
  const [bloomA, bloomB] = [FLOWER_COLOURS[Math.floor(rng() * FLOWER_COLOURS.length)], FLOWER_COLOURS[Math.floor(rng() * FLOWER_COLOURS.length)]];

  for (const side of [-1, 1]) {
    const cx = side * WINDOW_X;
    const [top, bottom] = [WINDOW_Y + height / 2, WINDOW_Y - height / 2];
    const frameZ = FACE + FRAME_DEPTH / 2;
    const barZ = FACE + 0.02;

    const pane = arched ? archedGlass(width, height) : new THREE.PlaneGeometry(width, height);
    pane.translate(cx, WINDOW_Y, FACE + 0.012);
    glass.push(pane);

    // The frame round it.
    frame.push(box(width + FRAME * 2, FRAME, FRAME_DEPTH, cx, bottom - FRAME / 2, frameZ));
    if (arched) {
      const r = width / 2;
      const spring = top - r;
      for (const s of [-1, 1]) frame.push(box(FRAME, spring - bottom, FRAME_DEPTH, cx + s * (r + FRAME / 2), (spring + bottom) / 2, frameZ));
      const head = new THREE.TorusGeometry(r + FRAME / 2, FRAME / 2, 4, 16, Math.PI);
      head.scale(1, 1, FRAME_DEPTH / FRAME);
      head.translate(cx, spring, frameZ);
      frame.push(head);
      // Glazing bars: one up the middle, one across where the arch springs, and a fan in the head.
      frame.push(box(BAR, height, 0.03, cx, WINDOW_Y, barZ));
      frame.push(box(width, BAR, 0.03, cx, spring, barZ));
      if (windows.panes[1] > 2) frame.push(box(width, BAR, 0.03, cx, (spring + bottom) / 2, barZ));
      for (const angle of [Math.PI / 4, -Math.PI / 4]) frame.push(box(BAR, r, 0.03, cx - Math.sin(angle) * (r / 2), spring + Math.cos(angle) * (r / 2), barZ, angle));
      // A keystone at the head.
      sills.push(box(0.14, 0.2, 0.1, cx, top + FRAME + 0.04, FACE + 0.05));
    } else {
      frame.push(box(width + FRAME * 2, FRAME, FRAME_DEPTH, cx, top + FRAME / 2, frameZ));
      for (const s of [-1, 1]) frame.push(box(FRAME, height, FRAME_DEPTH, cx + s * (width / 2 + FRAME / 2), WINDOW_Y, frameZ));
      const [cols, rows] = windows.panes;
      for (let c = 1; c < cols; c++) frame.push(box(BAR, height, 0.03, cx - width / 2 + (c * width) / cols, WINDOW_Y, barZ));
      for (let r = 1; r < rows; r++) frame.push(box(width, BAR, 0.03, cx, bottom + (r * height) / rows, barZ));
      // The lintel over it.
      sills.push(box(width + FRAME * 2 + 0.2, 0.14, 0.1, cx, top + FRAME + 0.07, FACE + 0.05));
    }
    // The sill, standing out from the wall.
    const sillY = bottom - FRAME - 0.03;
    sills.push(box(width + FRAME * 2 + 0.14, 0.06, 0.18, cx, sillY, FACE + 0.09));

    if (windows.shutters) {
      const w = Math.min(width / 2, 0.36);
      for (const s of [-1, 1]) {
        const x = cx + s * (width / 2 + FRAME + 0.01 + w / 2);
        painted.push(box(w, height + FRAME * 2, 0.04, x, WINDOW_Y, FACE + 0.02));
        // Rails across it, standing proud.
        for (const y of [bottom + 0.12, top - 0.12]) painted.push(box(w * 0.9, 0.06, 0.02, x, y, FACE + 0.05));
      }
    }

    if (windows.flowerBox) {
      const boxW = width + FRAME * 2 + 0.06;
      const boxTop = sillY - 0.03;
      painted.push(box(boxW, 0.18, 0.22, cx, boxTop - 0.09, FACE + 0.12));
      flowers.push(coloured(box(boxW - 0.06, 0.08, 0.16, cx, boxTop + 0.03, FACE + 0.12), 0x3e5a2a));
      // Leaves first, then the flowers in among and above them.
      const count = Math.max(6, Math.round(boxW * 14));
      for (let i = 0; i < count; i++) {
        const x = cx - boxW / 2 + 0.06 + ((i + rng() * 0.8) / count) * (boxW - 0.12);
        const leaf = new THREE.IcosahedronGeometry(0.05 + rng() * 0.02, 0);
        leaf.scale(1, 0.7, 1);
        leaf.translate(x, boxTop + 0.07, FACE + 0.08 + rng() * 0.08);
        flowers.push(coloured(leaf, rng() < 0.5 ? 0x4e7a34 : 0x3a6428));
        const bloom = new THREE.IcosahedronGeometry(0.026 + rng() * 0.014, 0);
        bloom.translate(x + (rng() - 0.5) * 0.04, boxTop + 0.11 + rng() * 0.07, FACE + 0.07 + rng() * 0.12);
        flowers.push(coloured(bloom, i % 2 ? bloomA : bloomB));
      }
    }
  }

  const frameMaterial = windows.frame === 'accent' ? materials.accent : windows.frame === 'white' ? parts.white : materials.trim;
  const masonry = look.wall.family === 'stone' || look.wall.family === 'brick';
  const meshes: [string, THREE.BufferGeometry[], THREE.Material, boolean?][] = [
    ['window-glass', glass, materials.window],
    ['window-frames', frame, frameMaterial],
    ['window-sills', sills, masonry ? parts.stone : materials.trim],
    ['window-accents', painted, materials.accent],
    ['window-flowers', flowers, parts.flowers, true],
  ];
  for (const [name, pieces, material, colour] of meshes) {
    if (!pieces.length) continue;
    const mesh = new THREE.Mesh(merge(pieces, colour), material);
    mesh.name = name;
    group.add(mesh);
  }
}
