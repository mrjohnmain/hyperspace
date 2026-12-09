/**
 * Part definitions that decorations share: the materials they're made in, and the pots and plinths
 * things stand in or on. Each decoration is finished in its own colours, chosen from its seed out of
 * tasteful palettes, so no two pots in a room need match. Materials are shared by colour across a
 * room, so a room holds only a handful however many decorations it has, and all go with it.
 */
import * as THREE from 'three';
import { blend } from '../../site/color';
import { mulberry32, type Rng } from '../../util/random';
import type { DecorBuilder } from './contract';

export interface DecorMaterials {
  pot: THREE.Material;
  soil: THREE.Material;
  /** Foliage: the lighter of a plant's two shades. */
  leaves: THREE.Material;
  /** Foliage: the deeper of its two shades. */
  darkLeaves: THREE.Material;
  cactus: THREE.Material;
  stone: THREE.Material;
  wood: THREE.Material;
  metal: THREE.Material;
  /** Glazed pottery and the like, sometimes in the site's own accent colour. */
  glaze: THREE.Material;
  /** A lampshade, lit from within. */
  glow: THREE.Material;
}

/** A colour, how often it's chosen relative to the others in its palette, and whether it shines. */
export interface DecorFinish {
  color: number;
  weight: number;
  glazed?: boolean;
}

/** Terracotta mostly, then glazed stoneware and painted pots. */
export const POT_FINISHES: readonly DecorFinish[] = [
  { color: 0xb5653a, weight: 4 }, // terracotta
  { color: 0xc98a5e, weight: 2 }, // pale terracotta
  { color: 0x8c4a2f, weight: 2 }, // dark terracotta
  { color: 0xe4d9c3, weight: 1, glazed: true }, // cream stoneware
  { color: 0xefebe3, weight: 1, glazed: true }, // white glaze
  { color: 0x5d7083, weight: 1, glazed: true }, // slate-blue glaze
  { color: 0x2f5d4a, weight: 1, glazed: true }, // forest glaze
  { color: 0xc39a3a, weight: 1, glazed: true }, // mustard glaze
  { color: 0x38393c, weight: 1 }, // charcoal
  { color: 0x8ea485, weight: 1 }, // painted sage
];

/** Foliage as pairs of shades, a plant's lighter and deeper leaves: greens mostly, some variegated or turning. */
export const FOLIAGE: readonly { leaves: number; darkLeaves: number; weight: number }[] = [
  { leaves: 0x4f8a3c, darkLeaves: 0x2c5a2a, weight: 4 }, // leaf green
  { leaves: 0x6c9a3a, darkLeaves: 0x3f7a35, weight: 3 }, // fresh green
  { leaves: 0x5b8f6e, darkLeaves: 0x35624a, weight: 2 }, // blue-green
  { leaves: 0x3a6b34, darkLeaves: 0x234a26, weight: 2 }, // deep green
  { leaves: 0xc9d79a, darkLeaves: 0x3f7a35, weight: 1 }, // variegated, cream and green
  { leaves: 0x9fb84a, darkLeaves: 0x4f6e2a, weight: 1 }, // lime and olive
  { leaves: 0xc27a34, darkLeaves: 0x8a3f24, weight: 1 }, // autumnal
  { leaves: 0x8a5a7a, darkLeaves: 0x4a3046, weight: 1 }, // purple-leaved
];

export const CACTUS_GREENS: readonly DecorFinish[] = [
  { color: 0x5b8a4a, weight: 3 },
  { color: 0x6f9a5a, weight: 2 },
  { color: 0x4a7a5e, weight: 2 }, // blue-green
  { color: 0x7d9a4e, weight: 1 },
  { color: 0x3f6b3c, weight: 1 },
];

/** Plinths: limestone, marble, sandstone, granite, slate. */
export const STONES: readonly DecorFinish[] = [
  { color: 0xd8d2c4, weight: 3 }, // limestone
  { color: 0xe9e4da, weight: 2 }, // marble
  { color: 0xc9b49a, weight: 2 }, // sandstone
  { color: 0x9a958c, weight: 1 }, // granite
  { color: 0x6e6a66, weight: 1 }, // slate
];

/** Glazes for vases and sculptures, when they're not in the site's own colour. */
export const GLAZES: readonly DecorFinish[] = [
  { color: 0x8fb3a0, weight: 2, glazed: true }, // celadon
  { color: 0x2f4f8f, weight: 2, glazed: true }, // cobalt
  { color: 0x7a2a2a, weight: 1, glazed: true }, // oxblood
  { color: 0xc08a2e, weight: 1, glazed: true }, // ochre
  { color: 0xe6dcc6, weight: 1, glazed: true }, // cream
  { color: 0x2a2a2e, weight: 1, glazed: true }, // black
  { color: 0x2f7a7a, weight: 1, glazed: true }, // teal
];

export const WOODS: readonly DecorFinish[] = [
  { color: 0x6b4a2e, weight: 2 },
  { color: 0x8a6440, weight: 1 },
  { color: 0x4f3520, weight: 1 },
];

export const METALS: readonly DecorFinish[] = [
  { color: 0x3a3d42, weight: 2, glazed: true }, // gunmetal
  { color: 0xa08040, weight: 1, glazed: true }, // brass
  { color: 0x1f1f22, weight: 1, glazed: true }, // black
  { color: 0xdcdcd6, weight: 1, glazed: true }, // white enamel
];

export const GLOWS: readonly number[] = [0xffe3b0, 0xfff0d0, 0xffd6a0];

const SOIL = 0x3a2a1e;
/** How often a glazed piece is in the site's colour. */
const ACCENT_GLAZE = 0.45;
/** How often a pot is. */
const ACCENT_POT = 0.12;
/** Keeps a decoration's colours from following the shape its seed also fixes. */
const FINISH_SALT = 0x5bd1e995;

function choose<T extends { weight: number }>(options: readonly T[], rng: Rng): T {
  let left = rng() * options.reduce((sum, option) => sum + option.weight, 0);
  for (const option of options) {
    left -= option.weight;
    if (left < 0) return option;
  }
  return options[options.length - 1];
}

/** The materials for a room's decorations, each in colours of its own. */
export interface DecorFinishes {
  /** The materials one decoration is made in, the same every time for the same seed. */
  finish(seed: number): DecorMaterials;
  /** Every material made so far, one per colour and kind of surface. */
  materials(): THREE.Material[];
  /** Frees them all, with the room. */
  dispose(): void;
}

/** Made for each room, so that some glazes take on the site's colour, and freed with it. */
export function createDecorFinishes(accent: string): DecorFinishes {
  const cache = new Map<string, THREE.Material>();
  const material = (kind: string, color: number, make: (color: number) => THREE.Material) => {
    const key = `${kind}:${color}`;
    let found = cache.get(key);
    if (!found) cache.set(key, (found = make(color)));
    return found;
  };
  const matte = (color: number) => new THREE.MeshLambertMaterial({ color, flatShading: true });
  const shiny = (color: number) => new THREE.MeshPhongMaterial({ color, shininess: 60, flatShading: true });
  const surface = (kind: string, { color, glazed }: { color: number; glazed?: boolean }) => material(`${kind}${glazed ? '-glazed' : ''}`, color, glazed ? shiny : matte);
  // Slightly deepened, so that a pale accent still reads as a coloured glaze.
  const accentGlaze = { color: new THREE.Color(blend(accent, '#000000', 0.15)).getHex(), glazed: true };

  return {
    finish(seed) {
      const rng = mulberry32((seed ^ FINISH_SALT) >>> 0);
      const foliage = choose(FOLIAGE, rng);
      return {
        pot: surface('pot', rng() < ACCENT_POT ? accentGlaze : choose(POT_FINISHES, rng)),
        soil: surface('soil', { color: SOIL }),
        leaves: surface('leaves', { color: foliage.leaves }),
        darkLeaves: surface('leaves', { color: foliage.darkLeaves }),
        cactus: surface('cactus', choose(CACTUS_GREENS, rng)),
        stone: surface('stone', choose(STONES, rng)),
        wood: surface('wood', choose(WOODS, rng)),
        metal: surface('metal', choose(METALS, rng)),
        glaze: surface('glaze', rng() < ACCENT_GLAZE ? accentGlaze : choose(GLAZES, rng)),
        glow: material('glow', GLOWS[Math.floor(rng() * GLOWS.length)], (color) => new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })),
      };
    },
    materials: () => [...cache.values()],
    dispose() {
      cache.forEach((m) => m.dispose());
      cache.clear();
    },
  };
}

/** A pot with soil in it. Returns the height of the soil, where a plant starts. */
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
