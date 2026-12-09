/**
 * A sandy island: the village on sand, pale and dark by turns as sand drifts, then a beach with low
 * dunes along it running down to the sea close beyond the furthest cabin, and the sea on to the
 * horizon every way you look. You walk to the top of the beach and no further. Boardwalks for
 * paths, palms and sea grape for trees.
 */
import * as THREE from 'three';
import { walkableReach, type WorldDimensions } from '../../../layout/village';
import { fbm, mulberry32, smoothstep } from '../../../util/random';
import { canvasTexture, context2d, createCanvas } from '../../canvas';
import { buildGroundGeometry } from '../../landscape';
import { paintPlanks, paintSand, paintWaves } from '../../textures';
import { defineEnvironment, NIGHT_LIGHTING } from '../contract';
import { buildBand, overlay, planarUvs, repeatingTexture, scaleUvs } from '../parts';

const SEED = 0x15a1;
/** How far the shore wanders in and out, in metres either way. */
const WANDER = 4;
/** How far the sea reaches beyond the shore, to the horizon. */
const OCEAN_REACH = 480;
/**
 * The sand falls this far from the village to the top of the beach, and the beach on down to the
 * sea floor, over this stretch either side of the waterline. Gently, so that from the village the
 * sea can be seen over the sand, close by.
 */
const LAND_DROP = 0.8;
const SEA_FLOOR = -6;
const BEACH_FROM = -10;
const BEACH_TO = 40;
/** The height of the sea: where the beach meets it, at the shore. */
export const SEA_LEVEL = -LAND_DROP + (SEA_FLOOR + LAND_DROP) * smoothstep(BEACH_FROM, BEACH_TO, 0);
/** Low dunes stand along the top of the beach, between these distances inside the shore. */
const DUNES_FROM = -15;
const DUNES_TO = -3;
const DUNE_HEIGHT = 0.6;
/** Kept between the furthest anyone can walk and the water at its nearest. */
const DRY_MARGIN = 6;
const DUNE_TUFTS = 420;

/** The shore's distance from the middle, on average. */
function meanShore(dims: WorldDimensions): number {
  return dims.mountainOuter - OCEAN_REACH;
}

/** The shore's distance from the middle, in the direction of (dx, dz), a unit vector. */
function shoreAt(dx: number, dz: number, dims: WorldDimensions): number {
  const wander = Math.max(-1, Math.min(1, fbm(dx * 1.6 + 7, dz * 1.6 + 7, 3, SEED) * 2 - 1));
  return meanShore(dims) + WANDER * wander;
}

/** How much of a dune there is in the direction of (dx, dz): none in the gaps between them. */
function duneCover(dx: number, dz: number): number {
  return smoothstep(0.42, 0.58, fbm(dx * 2.2 + 11, dz * 2.2 + 11, 2, SEED + 6));
}

function islandHeight(x: number, z: number, dims: WorldDimensions): number {
  const r = Math.hypot(x, z);
  if (r <= dims.flatRadius) return 0;
  const rel = r - shoreAt(x / r, z / r, dims);
  // Gently uneven sand between the village and the beach, settling before it.
  const inland = 1 - smoothstep(-26, -14, rel);
  const rise = smoothstep(dims.flatRadius, dims.flatRadius + 12, r);
  const rolling = rise * (fbm(x * 0.035, z * 0.035, 3, SEED + 1) - 0.45) * 1.2 * inland;
  // Low dunes along the top of the beach, giving out here and there to leave the sea in full view.
  const ridge = fbm(x * 0.08, z * 0.08, 3, SEED + 2);
  const dunes = rise * smoothstep(DUNES_FROM, DUNES_FROM + 6, rel) * (1 - smoothstep(DUNES_TO - 6, DUNES_TO, rel)) * (0.25 + 0.75 * ridge) * DUNE_HEIGHT * duneCover(x / r, z / r);
  const fall = -LAND_DROP * smoothstep(dims.flatRadius + 4, dims.flatRadius + 4 + Math.max(10, r - rel + BEACH_FROM - dims.flatRadius - 4), r);
  const beach = (SEA_FLOOR + LAND_DROP) * smoothstep(BEACH_FROM, BEACH_TO, rel);
  return rolling + dunes + fall + beach;
}

/** Tufts of marram grass along the dunes: a few blades each, all in one mesh. */
function duneGrass(dims: WorldDimensions, heightAt: (x: number, z: number) => number): THREE.BufferGeometry {
  const rng = mulberry32(SEED + 3);
  const positions: number[] = [];
  for (let i = 0; i < DUNE_TUFTS; i++) {
    const angle = rng() * Math.PI * 2;
    const dx = Math.cos(angle);
    const dz = Math.sin(angle);
    const r = shoreAt(dx, dz, dims) + DUNES_FROM + 3 + rng() * (DUNES_TO - DUNES_FROM - 4);
    const x = dx * r;
    const z = dz * r;
    const y = heightAt(x, z) - 0.05;
    const blades = 4 + Math.floor(rng() * 3);
    for (let b = 0; b < blades; b++) {
      const turn = rng() * Math.PI * 2;
      const lean = 0.15 + rng() * 0.3;
      const tall = 0.45 + rng() * 0.5;
      const wx = Math.cos(turn) * 0.05;
      const wz = Math.sin(turn) * 0.05;
      positions.push(x - wx, y, z - wz, x + wx, y, z + wz, x + Math.sin(turn) * lean, y + tall, z - Math.cos(turn) * lean);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

/** Shifts the ground's grey tint a little warmer here and cooler there, as damp and dry sand differ. */
function warmSand(geometry: THREE.BufferGeometry): void {
  const position = geometry.getAttribute('position');
  const colour = geometry.getAttribute('color');
  for (let i = 0; i < colour.count; i++) {
    const warmth = (fbm(position.getX(i) * 0.012 + 40, position.getZ(i) * 0.012 + 40, 2, SEED + 8) - 0.5) * 0.12;
    const tint = colour.getX(i);
    colour.setXYZ(i, tint * (1 + warmth), tint, tint * (1 - warmth));
  }
}

/** Moonlight glittering on the water: short bright dashes, thickest along the middle. */
function paintGlitter(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const rng = mulberry32(SEED + 7);
  ctx.clearRect(0, 0, width, height);
  for (let i = 0; i < 1400; i++) {
    // Gathered toward the middle, across the glade.
    const across = (rng() + rng() + rng()) / 3;
    const bright = 1 - Math.abs(across - 0.5) * 2;
    ctx.fillStyle = `rgba(255, 250, 230, ${(0.25 + 0.75 * bright * rng()).toFixed(3)})`;
    ctx.fillRect(rng() * width, across * height, 1 + rng() * 2, 2 + rng() * 6);
  }
}

/** The glade's shape: a strip out across the sea along +x, widening toward the horizon. */
function gladeGeometry(from: number, to: number): THREE.BufferGeometry {
  const steps = 16;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const x = from + (to - from) * t;
    const half = 3 + x * 0.09;
    positions.push(x, 0, -half, x, 0, half);
    uvs.push(t * 6, 0, t * 6, 1);
    if (i < steps) indices.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

export default defineEnvironment({
  name: 'island',
  dimensions(villageRadius) {
    // The sea comes in close beyond the end of the walk, all round: the shore at its nearest is
    // just a few steps further on, so you stop at the top of the beach.
    const { flatRadius, walkRadius } = walkableReach(villageRadius);
    const shore = walkRadius + DRY_MARGIN + WANDER;
    return { flatRadius, mountainInner: shore - WANDER, mountainOuter: shore + OCEAN_REACH, walkRadius };
  },
  terrainHeight: islandHeight,
  trees: ['palm', 'bush'],
  treeWeights: { palm: 5, bush: 2 },
  lighting: { ...NIGHT_LIGHTING, ground: 0x6a6048 },
  build({ dims, heightAt }) {
    const group = new THREE.Group();
    group.name = 'environment-island';
    const shoreMax = meanShore(dims) + WANDER;

    // Sand everywhere, out under the shallows: broad drifts paler and darker, and smaller patches
    // a little warmer or greyer, so that it never looks flat.
    const groundSize = (shoreMax + BEACH_TO + 40) * 2;
    const sand = repeatingTexture(512, (ctx) => paintSand(ctx, 512), groundSize / 9);
    const groundGeometry = buildGroundGeometry(dims, 256, {
      size: groundSize,
      heightAt,
      tint: (x, z) => 0.66 + fbm(x * 0.02, z * 0.02, 3, SEED + 4) * 0.26 + (fbm(x * 0.09, z * 0.09, 2, SEED + 5) - 0.5) * 0.1,
    });
    warmSand(groundGeometry);
    const ground = new THREE.Mesh(groundGeometry, new THREE.MeshLambertMaterial({ map: sand, color: 0xfff0da, vertexColors: true }));
    ground.name = 'ground';
    group.add(ground);

    const tufts = new THREE.Mesh(duneGrass(dims, heightAt), new THREE.MeshLambertMaterial({ color: 0x7f8a4e, side: THREE.DoubleSide }));
    tufts.name = 'dune-grass';
    group.add(tufts);

    // The sea, out to the horizon: darker near, catching the sky's glow far off.
    const oceanRadius = dims.mountainOuter * 1.45;
    const near = new THREE.Color(0x2a4a68);
    const far = new THREE.Color(0x1a2a48);
    const tint = new THREE.Color();
    const seaGeometry = buildBand({
      inner: () => meanShore(dims) - WANDER - 30,
      outer: () => oceanRadius,
      heightAt: () => SEA_LEVEL,
      segments: 96,
      rows: 10,
      colour: (across) => {
        tint.copy(near).lerp(far, smoothstep(0, 0.6, across));
        return [tint.r, tint.g, tint.b, 1];
      },
    });
    planarUvs(seaGeometry, 16);
    const waves = repeatingTexture(256, (ctx) => paintWaves(ctx, 256), 1);
    const sea = new THREE.Mesh(seaGeometry, new THREE.MeshBasicMaterial({ map: waves, vertexColors: true }));
    sea.name = 'sea';
    group.add(sea);

    // The moon's path across the water, turned toward wherever the moon is.
    const glitterCanvas = createCanvas(512, 128);
    paintGlitter(context2d(glitterCanvas), 512, 128);
    const glitter = canvasTexture(glitterCanvas);
    glitter.wrapS = THREE.RepeatWrapping;
    const gladeMaterial = new THREE.MeshBasicMaterial({ map: glitter, color: 0xdfe6ff, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const glade = new THREE.Mesh(gladeGeometry(shoreMax, oceanRadius * 0.9), gladeMaterial);
    glade.position.y = SEA_LEVEL + 0.05;
    glade.name = 'moon-glade';
    group.add(glade);

    // Surf, where the waves break on the sand.
    const surfMaterial = new THREE.MeshBasicMaterial({ color: 0xc8d4e4, vertexColors: true, transparent: true, depthWrite: false, opacity: 0.7 });
    const surf = new THREE.Mesh(
      buildBand({
        inner: (angle) => shoreAt(Math.cos(angle), Math.sin(angle), dims) - 2,
        outer: (angle) => shoreAt(Math.cos(angle), Math.sin(angle), dims) + 4,
        heightAt: () => SEA_LEVEL + 0.04,
        segments: 360,
        rows: 4,
        colour: (across, angle) => [1, 1, 1, Math.sin(Math.PI * across) ** 2 * (0.55 + 0.45 * Math.sin(angle * 23 + Math.sin(angle * 5) * 3))],
      }),
      surfMaterial,
    );
    surf.name = 'surf';
    group.add(surf);

    // Boardwalks for paths: planks across the way, and a round deck in the clearing.
    const planks = repeatingTexture(256, (ctx) => paintPlanks(ctx, 256, 11, 7), 1);
    const pathMaterial = overlay(new THREE.MeshLambertMaterial({ map: planks, color: 0xa07a58 }), 2);
    const deckGeometry = new THREE.CircleGeometry(3.2, 32);
    scaleUvs(deckGeometry, 4);
    const clearing = new THREE.Mesh(deckGeometry, pathMaterial);
    clearing.rotation.x = -Math.PI / 2;
    clearing.position.y = 0.04;
    clearing.name = 'clearing';
    group.add(clearing);

    return {
      group,
      pathMaterial,
      colliders: [],
      tick(seconds, moon) {
        waves.offset.set((seconds * 0.013) % 1, (seconds * 0.007) % 1);
        glitter.offset.x = (seconds * 0.02) % 1;
        // Under the moon, and brighter the higher it stands; gone once it has set.
        glade.rotation.y = -Math.atan2(moon.z, moon.x);
        const height = moon.y / (Math.hypot(moon.x, moon.y, moon.z) || 1);
        glade.visible = height > 0;
        gladeMaterial.opacity = Math.min(1, height * 3);
        surfMaterial.opacity = 0.55 + 0.3 * Math.sin(seconds * 0.9);
      },
    };
  },
});

export { shoreAt, WANDER as SHORE_WANDER };
