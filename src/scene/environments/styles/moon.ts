/**
 * The moon: the village on grey dust pocked with craters, trodden tracks for paths, boulders strewn
 * beyond the village, and the rim of a great crater closing it in, low rounded mountains of grey
 * rock. The sky is black, the stars bright and steady, and the Earth hangs over the horizon where
 * the moon would be. Nothing grows, and no shooting stars cross a sky with no air. A low, cold sun
 * lights it from the side.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Collider } from '../../../app/collision';
import { BOUNDARY_GAP, walkableReach, type WorldDimensions } from '../../../layout/village';
import { fbm, mulberry32, smoothstep } from '../../../util/random';
import { buildGroundGeometry, buildMountainGeometry } from '../../landscape';
import { paintDust, paintRegolith } from '../../textures';
import { defineEnvironment } from '../contract';
import { overlay, repeatingTexture, scaleUvs } from '../parts';

const SEED = 0x300d;
/** How wide the crater rim is, from its foot to the far side of its peaks, and how high it stands. */
const RIM_DEPTH = 240;
const RIM_PEAK = 60;
/** Where the ground starts rising to the rim, inside its foot, and how high it climbs. */
const RIM_RISE = 18;
const RIM_FOOT_HEIGHT = 7;
/** Small craters in the ground beyond the village: one to about this many square metres. */
const CRATER_AREA = 900;
/** No boulders in a band this wide either side of the end of the walk, so that nothing catches you there. */
const BOULDER_CLEARANCE = 3;
const BOULDERS = 150;
const PEBBLES = 160;

interface Crater {
  x: number;
  z: number;
  radius: number;
  depth: number;
}

const craterCache = new WeakMap<WorldDimensions, Crater[]>();

/** The small craters round the village, from beyond its level ground out under the rim's foothills. Always the same for the same size of world. */
export function cratersFor(dims: WorldDimensions): Crater[] {
  const cached = craterCache.get(dims);
  if (cached) return cached;
  const rng = mulberry32(SEED);
  const inner = dims.flatRadius + 6;
  const outer = dims.mountainInner + 60;
  const count = Math.round((Math.PI * (outer * outer - inner * inner)) / CRATER_AREA);
  const craters: Crater[] = [];
  for (let i = 0; i < count; i++) {
    const angle = rng() * Math.PI * 2;
    // Spread evenly over the area, not bunched toward the middle.
    const r = Math.sqrt(inner * inner + rng() * (outer * outer - inner * inner));
    const radius = 3 + rng() ** 2 * 11;
    craters.push({ x: Math.cos(angle) * r, z: Math.sin(angle) * r, radius, depth: radius * (0.07 + rng() * 0.05) });
  }
  craterCache.set(dims, craters);
  return craters;
}

/** A crater's shape across it: a bowl, then a low raised rim falling away outside. 0 far off. */
function craterProfile(u: number): number {
  const bowl = u < 1 ? u * u - 1 : 0;
  const rim = 0.35 * Math.exp(-(((u - 1) / 0.3) ** 2));
  return bowl + rim;
}

function moonHeight(x: number, z: number, dims: WorldDimensions): number {
  const r = Math.hypot(x, z);
  if (r <= dims.flatRadius) return 0;
  const away = smoothstep(dims.flatRadius, dims.flatRadius + 10, r);
  const rolling = (fbm(x * 0.03 + 5, z * 0.03 + 5, 3, SEED + 1) - 0.45) * 2.4;
  let pocks = 0;
  for (const crater of cratersFor(dims)) {
    const dx = x - crater.x;
    const dz = z - crater.z;
    const reach = crater.radius * 2;
    if (dx > reach || dx < -reach || dz > reach || dz < -reach) continue;
    pocks += craterProfile(Math.hypot(dx, dz) / crater.radius) * crater.depth;
  }
  const rim = smoothstep(Math.max(dims.flatRadius, dims.mountainInner - RIM_RISE), dims.mountainInner + 30, r) * RIM_FOOT_HEIGHT;
  return away * (rolling + pocks) + rim;
}

/** Lighter and darker drifts of dust, and a faint warm or cool cast here and there, so the grey never looks flat. */
function tintRegolith(geometry: THREE.BufferGeometry): void {
  const position = geometry.getAttribute('position');
  const colour = geometry.getAttribute('color');
  for (let i = 0; i < colour.count; i++) {
    const cast = (fbm(position.getX(i) * 0.01 + 70, position.getZ(i) * 0.01 + 70, 2, SEED + 6) - 0.5) * 0.08;
    const tint = colour.getX(i);
    colour.setXYZ(i, tint * (1 + cast), tint, tint * (1 - cast * 0.6));
  }
}

/** A rough, faceted lump of rock: an icosahedron pulled about, squashed a little, set in the ground. */
function boulder(rng: () => number, x: number, y: number, z: number, size: number, detail: number): THREE.BufferGeometry {
  const rock = new THREE.IcosahedronGeometry(1, detail);
  const position = rock.getAttribute('position');
  // Vertices that share a place move together, so the rock has no cracks.
  const moved = new Map<string, number>();
  for (let i = 0; i < position.count; i++) {
    const key = `${position.getX(i).toFixed(3)},${position.getY(i).toFixed(3)},${position.getZ(i).toFixed(3)}`;
    let scale = moved.get(key);
    if (scale === undefined) {
      scale = 0.75 + rng() * 0.45;
      moved.set(key, scale);
    }
    position.setXYZ(i, position.getX(i) * scale, position.getY(i) * scale, position.getZ(i) * scale);
  }
  const flat = rock.toNonIndexed();
  rock.dispose();
  flat.scale(size * (0.9 + rng() * 0.4), size * (0.5 + rng() * 0.3), size * (0.9 + rng() * 0.4));
  flat.rotateY(rng() * Math.PI * 2);
  // Sunk a third of the way into the dust.
  flat.translate(x, y - size * 0.18, z);
  const shade = 0.55 + rng() * 0.3;
  const colours = new Float32Array(flat.getAttribute('position').count * 3).fill(shade);
  flat.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  flat.deleteAttribute('uv');
  return flat;
}

interface Strewn {
  geometry: THREE.BufferGeometry;
  colliders: Collider[];
}

/**
 * Boulders strewn beyond the village and out among the rim's foothills, and pebbles nearer in. A
 * boulder within the walk is walked round; none stand near its end, so nothing catches you there.
 */
function strewRocks(dims: WorldDimensions, heightAt: (x: number, z: number) => number): Strewn {
  const rng = mulberry32(SEED + 3);
  const pieces: THREE.BufferGeometry[] = [];
  const colliders: Collider[] = [];
  const inner = dims.flatRadius + 2;
  const outer = dims.mountainInner + 70;
  for (let i = 0; i < BOULDERS; i++) {
    const angle = rng() * Math.PI * 2;
    const r = Math.sqrt(inner * inner + rng() * (outer * outer - inner * inner));
    const size = 0.5 + rng() ** 2 * (r > dims.walkRadius ? 4 : 1.4);
    // Kept clear of the walk's end, wholly inside it or wholly beyond.
    if (Math.abs(r - dims.walkRadius) < size * 1.7 + BOULDER_CLEARANCE) continue;
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    pieces.push(boulder(rng, x, heightAt(x, z), z, size, size > 1.5 ? 1 : 0));
    if (r < dims.walkRadius) colliders.push({ x, z, halfWidth: size * 1.2, halfDepth: size * 1.2, rotationY: angle });
  }
  for (let i = 0; i < PEBBLES; i++) {
    const angle = rng() * Math.PI * 2;
    const r = inner - 1 + rng() * (dims.mountainInner - inner + 10);
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    pieces.push(boulder(rng, x, heightAt(x, z), z, 0.12 + rng() * 0.22, 0));
  }
  const geometry = mergeGeometries(pieces, false) ?? new THREE.BufferGeometry();
  pieces.forEach((piece) => piece.dispose());
  geometry.computeVertexNormals();
  return { geometry, colliders };
}

export default defineEnvironment({
  name: 'moon',
  dimensions(villageRadius) {
    const { flatRadius, walkRadius } = walkableReach(villageRadius);
    const mountainInner = walkRadius + BOUNDARY_GAP;
    return { flatRadius, mountainInner, mountainOuter: mountainInner + RIM_DEPTH, walkRadius };
  },
  terrainHeight: moonHeight,
  // Nothing grows here.
  trees: [],
  sky: { horizon: 0x05060a, zenith: 0x000000, starBrightness: 1.7, body: 'earth', shootingStars: false },
  // A low sun from the left, cold and bright, and a blue-grey fill from the Earth and the sky so the
  // shadowed sides still read in a headset.
  lighting: { sky: 0x8a9ab8, ground: 0x4a4a4e, skyIntensity: 1.7, moon: 0xf2f4ff, moonIntensity: 2.3, direction: [-120, 55, 30] },
  build({ dims, heightAt }) {
    const group = new THREE.Group();
    group.name = 'environment-moon';

    const size = (dims.mountainOuter + 60) * 2;
    const regolith = repeatingTexture(512, (ctx) => paintRegolith(ctx, 512), size / 8);
    const groundGeometry = buildGroundGeometry(dims, 256, {
      size,
      heightAt,
      tint: (x, z) => 0.62 + fbm(x * 0.018, z * 0.018, 3, SEED + 4) * 0.34 + (fbm(x * 0.08, z * 0.08, 2, SEED + 5) - 0.5) * 0.1,
    });
    tintRegolith(groundGeometry);
    const ground = new THREE.Mesh(groundGeometry, new THREE.MeshLambertMaterial({ map: regolith, vertexColors: true }));
    ground.name = 'ground';
    group.add(ground);

    // The crater's rim: rounded grey mountains, paler toward their sunlit tops, no snow.
    const rim = new THREE.Mesh(
      buildMountainGeometry(dims, 13, 540, 30, { peak: RIM_PEAK, rise: 1.4, ridges: 0.25, shadow: 0x2a2a2e, rock: 0x5e5e62, snow: 0x9c9b98, snowLine: 26 }),
      new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    );
    rim.name = 'crater-rim';
    group.add(rim);

    const rocks = strewRocks(dims, heightAt);
    const boulders = new THREE.Mesh(rocks.geometry, new THREE.MeshLambertMaterial({ color: 0x8e8d8a, vertexColors: true, flatShading: true }));
    boulders.name = 'boulders';
    group.add(boulders);

    // Tracks trodden into the dust, and a trodden patch in the clearing.
    const dust = repeatingTexture(256, (ctx) => paintDust(ctx, 256), 1);
    const pathMaterial = overlay(new THREE.MeshLambertMaterial({ map: dust, color: 0xe2e0da }), 2);
    const patchGeometry = new THREE.CircleGeometry(3.2, 32);
    scaleUvs(patchGeometry, 4);
    const clearing = new THREE.Mesh(patchGeometry, pathMaterial);
    clearing.rotation.x = -Math.PI / 2;
    clearing.position.y = 0.02;
    clearing.name = 'clearing';
    group.add(clearing);

    return { group, pathMaterial, colliders: rocks.colliders };
  },
});
