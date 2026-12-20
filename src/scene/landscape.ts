/** Ground, mountains and night sky. */
import * as THREE from 'three';
import { terrainHeight, type WorldDimensions } from '../layout/village';
import { fbm, mulberry32, smoothstep, type Rng } from '../util/random';

const SKY_RADIUS_FACTOR = 1.6;

export interface GroundOptions {
  /** Width and depth, from edge to edge. Enough to reach under the mountains, unless given. */
  size?: number;
  /** The land's height. The mountain valley's, unless given. */
  heightAt?: (x: number, z: number) => number;
  /** How light the ground is at a point, as a multiple of its texture: a broad variation hides the tiling. */
  tint?: (x: number, z: number) => number;
}

export function buildGroundGeometry(dims: WorldDimensions, segments = 256, options: GroundOptions = {}): THREE.BufferGeometry {
  const size = options.size ?? (dims.mountainOuter + 60) * 2;
  const heightAt = options.heightAt ?? ((x: number, z: number) => terrainHeight(x, z, dims));
  // Broad variation in tint hides the tiling of the grass texture.
  const tintAt = options.tint ?? ((x: number, z: number) => 0.72 + fbm(x * 0.03, z * 0.03, 3, 5) * 0.5);
  const geometry = new THREE.PlaneGeometry(size, size, segments, segments);
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.attributes.position;
  const colors = new Float32Array(position.count * 3);
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const z = position.getZ(i);
    position.setY(i, heightAt(x, z));
    const tint = tintAt(x, z);
    colors.set([tint, tint, tint], i * 3);
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/**
 * Height of the mountain ring at polar position, zero at both edges of the band. A larger `rise`
 * makes the foothills climb more gently from the band's edges; a lower `ridges`, from 1 down to 0,
 * rounds the sharp ridges off into smooth domes.
 */
export function mountainHeight(angle: number, t: number, seed: number, peak = 120, rise = 0.8, ridges = 1): number {
  const envelope = Math.sin(Math.PI * Math.min(1, Math.max(0, t))) ** rise;
  // Sampled on a circle so that the ring closes seamlessly at angle 0.
  const px = Math.cos(angle) * 11;
  const pz = Math.sin(angle) * 11;
  const noise = fbm(px + 20 + t * 3, pz + 20 + t * 3, 5, seed);
  const ridged = 1 - Math.abs(noise * 2 - 1);
  const shape = ridges * ridged * ridged + (1 - ridges) * noise;
  const massif = fbm(px * 0.35 + 50, pz * 0.35 + 50, 2, seed + 9);
  return envelope * peak * (0.3 + 0.7 * shape) * (0.55 + massif * 0.9);
}

export interface MountainStyle {
  /** The tallest they stand, in metres, before the variation along the ring. */
  peak?: number;
  /** How gently they climb from their foot, and how sharp their ridges: see `mountainHeight`. */
  rise?: number;
  ridges?: number;
  /** Colours in the hollows, on the slopes, and from the snow line up. */
  shadow?: number;
  rock?: number;
  snow?: number;
  /** Where the top colour begins, in metres. */
  snowLine?: number;
}

/** A closed band of mountains between the two radii. Vertex coloured: rock below, snow above. */
export function buildMountainGeometry(dims: WorldDimensions, seed = 7, segments = 720, rows = 36, style: MountainStyle = {}): THREE.BufferGeometry {
  const vertices = (segments + 1) * (rows + 1);
  const positions = new Float32Array(vertices * 3);
  const colors = new Float32Array(vertices * 3);
  const indices: number[] = [];
  const rock = new THREE.Color(style.rock ?? 0x3b4256);
  const shadow = new THREE.Color(style.shadow ?? 0x232838);
  const snow = new THREE.Color(style.snow ?? 0xdfe7f5);
  const colour = new THREE.Color();
  const rng = mulberry32(seed);
  const snowLine = (style.snowLine ?? 62) + rng() * 6;
  const peak = style.peak ?? 120;
  for (let s = 0; s <= segments; s++) {
    const angle = (s % segments) / segments * Math.PI * 2;
    for (let r = 0; r <= rows; r++) {
      const t = r / rows;
      const radius = dims.mountainInner + (dims.mountainOuter - dims.mountainInner) * t;
      const height = mountainHeight(angle, t, seed, peak, style.rise, style.ridges);
      const i = s * (rows + 1) + r;
      positions.set([Math.cos(angle) * radius, height, Math.sin(angle) * radius], i * 3);
      colour.copy(shadow).lerp(rock, smoothstep(0, 35, height)).lerp(snow, smoothstep(snowLine - 8, snowLine + 12, height));
      colors.set([colour.r, colour.g, colour.b], i * 3);
      if (s < segments && r < rows) {
        const a = i;
        const b = i + 1;
        const c = i + rows + 1;
        const d = i + rows + 2;
        // Wound to face upward and inward, toward the viewer in the valley.
        indices.push(a, b, c, b, d, c);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export interface StarField {
  positions: Float32Array;
  colors: Float32Array;
}

/** Randomly positioned stars, uniform over the whole sky sphere. */
export function generateStars(count: number, radius: number, rng: Rng = Math.random): StarField {
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    // Uniform in y gives uniform area on a sphere. All the way round, since the sky turns and
    // brings what was below the horizon up into view.
    const y = -1 + rng() * 2;
    const ring = Math.sqrt(Math.max(0, 1 - y * y));
    const theta = rng() * Math.PI * 2;
    positions.set([Math.cos(theta) * ring * radius, y * radius, Math.sin(theta) * ring * radius], i * 3);
    const brightness = 0.35 + rng() ** 3 * 0.65;
    const warmth = rng();
    colors.set([brightness * (warmth > 0.8 ? 1 : 0.85), brightness * 0.9, brightness * (warmth < 0.3 ? 1 : 0.85)], i * 3);
  }
  return { positions, colors };
}

export function skyRadius(dims: WorldDimensions): number {
  return dims.mountainOuter * SKY_RADIUS_FACTOR;
}

/** The usual night sky: deep blue at the horizon, near black overhead. */
export const NIGHT_SKY = { horizon: 0x121a33, zenith: 0x03040c };

export interface SkyColours {
  horizon: number;
  zenith: number;
  /** How bright the stars are, as a multiple of the usual: brighter where there's no air to dim them. */
  starBrightness?: number;
}

/** Half of them are below the horizon at any moment. */
export function buildSky(dims: WorldDimensions, starCount = 6400, rng: Rng = Math.random, colours: SkyColours = NIGHT_SKY): THREE.Group {
  const radius = skyRadius(dims);
  const group = new THREE.Group();
  group.name = 'sky';

  const dome = new THREE.SphereGeometry(radius * 1.02, 32, 20);
  const position = dome.attributes.position;
  const colors = new Float32Array(position.count * 3);
  const horizon = new THREE.Color(colours.horizon);
  const zenith = new THREE.Color(colours.zenith);
  const c = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    c.copy(horizon).lerp(zenith, smoothstep(-0.02, 0.45, position.getY(i) / (radius * 1.02)));
    colors.set([c.r, c.g, c.b], i * 3);
  }
  dome.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const sky = new THREE.Mesh(dome, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false }));
  sky.name = 'dome';
  sky.renderOrder = -2;
  group.add(sky);

  // Turned as one, about the sky's pole.
  const starfield = new THREE.Group();
  starfield.name = 'starfield';
  group.add(starfield);
  // Two layers give a spread of star sizes without a custom shader.
  const layers = [
    { share: 0.82, size: 1.6 },
    { share: 0.18, size: 3 },
  ];
  for (const layer of layers) {
    const brightness = colours.starBrightness ?? 1;
    if (brightness <= 0) continue;
    const stars = generateStars(Math.round(starCount * layer.share), radius, rng);
    if (brightness !== 1) for (let i = 0; i < stars.colors.length; i++) stars.colors[i] = Math.min(1, stars.colors[i] * brightness);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(stars.positions, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(stars.colors, 3));
    const points = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({ size: layer.size, sizeAttenuation: false, vertexColors: true, fog: false, depthWrite: false, transparent: true }),
    );
    points.name = 'stars';
    points.renderOrder = -1;
    starfield.add(points);
  }
  return group;
}

/** A flat ribbon following a polyline, laid just above the ground. */
export function buildRibbon(points: { x: number; z: number }[], width: number, heightAt: (x: number, z: number) => number, lift = 0.03): THREE.BufferGeometry {
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  let travelled = 0;
  points.forEach((point, i) => {
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dz = next.z - prev.z;
    const len = Math.hypot(dx, dz) || 1;
    const nx = (-dz / len) * (width / 2);
    const nz = (dx / len) * (width / 2);
    if (i > 0) travelled += Math.hypot(point.x - points[i - 1].x, point.z - points[i - 1].z);
    for (const side of [-1, 1]) {
      const x = point.x + nx * side;
      const z = point.z + nz * side;
      positions.push(x, heightAt(x, z) + lift, z);
      uvs.push(side === -1 ? 0 : 1, travelled / width);
    }
    if (i < points.length - 1) {
      const base = i * 2;
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}
