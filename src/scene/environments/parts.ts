/** Pieces the environments share: tiling textures, and bands laid round the village. */
import * as THREE from 'three';
import { canvasTexture, context2d, createCanvas } from '../canvas';

/** A square canvas texture, painted once and tiled `repeat` times each way. */
export function repeatingTexture(size: number, paint: (ctx: CanvasRenderingContext2D) => void, repeat: number): THREE.CanvasTexture {
  const canvas = createCanvas(size, size);
  paint(context2d(canvas));
  const texture = canvasTexture(canvas, 16);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeat, repeat);
  return texture;
}

export interface BandOptions {
  /** How far out it starts and ends at each angle (radians round from +x toward +z). */
  inner: (angle: number) => number;
  outer: (angle: number) => number;
  /** Its height at a point. */
  heightAt: (x: number, z: number) => number;
  segments?: number;
  /** Rows across the band, for following the ground or fading. */
  rows?: number;
  /** Texture repeats along the band (u runs across it, 0 inside to 1 outside; v along it). */
  along?: number;
  /** Colour and opacity across the band, 0 inside to 1 outside, with the angle. Leaves it uncoloured if not given. */
  colour?: (across: number, angle: number) => readonly [number, number, number, number];
}

/** A closed band round the middle, such as a road, a kerb or a line of surf. Seamless where it meets itself. */
export function buildBand(options: BandOptions): THREE.BufferGeometry {
  const segments = options.segments ?? 256;
  const rows = options.rows ?? 1;
  const along = options.along ?? 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colours: number[] = [];
  const indices: number[] = [];
  for (let s = 0; s <= segments; s++) {
    // The last column lies exactly over the first, at the same radius, so the band closes.
    const angle = ((s % segments) / segments) * Math.PI * 2;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const inner = options.inner(angle);
    const outer = options.outer(angle);
    for (let r = 0; r <= rows; r++) {
      const across = r / rows;
      const radius = inner + (outer - inner) * across;
      const x = cos * radius;
      const z = sin * radius;
      positions.push(x, options.heightAt(x, z), z);
      uvs.push(across, (s / segments) * along);
      if (options.colour) colours.push(...options.colour(across, angle));
      if (s < segments && r < rows) {
        const a = s * (rows + 1) + r;
        const b = a + 1;
        const c = a + rows + 1;
        const d = c + 1;
        // Wound to face up.
        indices.push(a, c, b, b, c, d);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  if (options.colour) geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 4));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Laid over the ground without fighting it for depth. Larger is nearer. */
export function overlay<T extends THREE.Material>(material: T, priority = 1): T {
  material.polygonOffset = true;
  material.polygonOffsetFactor = -priority;
  material.polygonOffsetUnits = -priority;
  return material;
}

/** Replaces a mesh's texture coordinates with ones laid flat across the world, `tile` metres to a repeat. */
export function planarUvs(geometry: THREE.BufferGeometry, tile: number): void {
  const position = geometry.getAttribute('position');
  const uvs = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) uvs.set([position.getX(i) / tile, position.getZ(i) / tile], i * 2);
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
}

/** Scales a mesh's texture coordinates, to repeat its texture more often. */
export function scaleUvs(geometry: THREE.BufferGeometry, scale: number): void {
  const uv = geometry.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * scale, uv.getY(i) * scale);
}

/**
 * Lays a material's texture flat across the world, `tile` metres to a repeat, whatever the mesh's
 * own texture coordinates: so that a pattern with no way along, such as brick, meets itself at every
 * join between paths and is the same size on every clearing however that was made.
 */
export function worldPlanarMap<T extends THREE.MeshLambertMaterial>(material: T, tile: number): T {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>\n#ifdef USE_MAP\n  vMapUv = (modelMatrix * vec4(transformed, 1.0)).xz * ${(1 / tile).toFixed(6)};\n#endif`,
    );
  };
  material.customProgramCacheKey = () => `world-planar-${tile}`;
  return material;
}
