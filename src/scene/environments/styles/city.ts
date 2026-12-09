/**
 * A city park: the village on a round paved square with brick walks, a kerb and street lamps round
 * it, a road beyond, and then the city, rows of buildings rising higher the further back they stand, their
 * windows lit, with a skyline beyond them all. Limes, poplars and the like for trees.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Collider } from '../../../app/collision';
import { walkableReach, type WorldDimensions } from '../../../layout/village';
import { fbm, mulberry32, type Rng } from '../../../util/random';
import { canvasTexture, context2d, createCanvas } from '../../canvas';
import { buildGroundGeometry } from '../../landscape';
import { paintPavers, paintPaving, paintRoad, paintWindows } from '../../textures';
import { defineEnvironment, NIGHT_LIGHTING } from '../contract';
import { buildBand, overlay, planarUvs, repeatingTexture, worldPlanarMap } from '../parts';

const SEED = 0xc17e;
/**
 * From the first row of buildings in toward the park: pavement, road, pavement, then the square's
 * kerb. The square reaches at least this far beyond the village's own level ground.
 */
const SQUARE_MARGIN = 2;
/** Metres to one tile of the paving texture, four slabs each way. */
const PAVING_TILE = 3.2;
/** Metres to one tile of the brick pavers on the walks: eight basketweave cells each way. */
const PAVER_TILE = 1.6;
const INNER_PAVEMENT = 4;
const ROAD_WIDTH = 9;
const OUTER_PAVEMENT = 4;
/** How far the city reaches back from its first row of buildings to its skyline. */
const CITY_DEPTH = 260;
/** Kept between the furthest anyone can walk and the nearest building. */
const KERB_MARGIN = 1.5;
/** Window bays and floors in one tile of the facade texture, and their size in metres. */
const FACADE = { bays: 16, floors: 16 };
const BAY = 3;
const FLOOR = 3.4;
/** Each row of buildings: how far behind the first it stands, and the sizes of its buildings. */
const ROWS = [
  { back: 0, width: [10, 24], depth: [10, 18], floors: [3, 11], gap: [1.5, 4] },
  { back: 26, width: [14, 30], depth: [14, 22], floors: [6, 18], gap: [2, 6] },
  { back: 56, width: [16, 34], depth: [16, 30], floors: [10, 30], gap: [3, 9] },
] as const;
/** Buildings this tall carry a red light for aircraft. */
const BEACON_HEIGHT = 85;
const LAMP_HEIGHT = 4.6;
const LAMP_POOL = 11;
const LAMP_SPACING_PARK = 15;
const LAMP_SPACING_STREET = 21;
/** Moonlight comes from this way, across the ground, for shading the buildings' sides. */
const MOON_ACROSS = new THREE.Vector2(-60, 40).normalize();

interface CityPlan {
  park: number;
  roadInner: number;
  roadOuter: number;
  city: number;
}

/** Laid out from the buildings inward, the first row standing where the boundary begins. */
function planOf(dims: WorldDimensions): CityPlan {
  const city = dims.mountainInner;
  const roadOuter = city - OUTER_PAVEMENT;
  const roadInner = roadOuter - ROAD_WIDTH;
  return { park: roadInner - INNER_PAVEMENT, roadInner, roadOuter, city };
}

/** From the square's kerb to the first row of buildings. */
const STREET_DEPTH = INNER_PAVEMENT + ROAD_WIDTH + OUTER_PAVEMENT;

interface Building extends Collider {
  height: number;
  /** Where on the facade's grid of windows it starts, in bays and floors. */
  bay: number;
  floor: number;
  tint: number;
}

const between = (rng: Rng, [lo, hi]: readonly [number, number]) => lo + rng() * (hi - lo);

/** Every building in the city, row by row, going round each row until it's full. */
export function planBuildings(dims: WorldDimensions): Building[] {
  const rng = mulberry32(SEED);
  const { city } = planOf(dims);
  const buildings: Building[] = [];
  for (const row of ROWS) {
    const front = city + row.back;
    const start = rng() * Math.PI * 2;
    let travelled = 0;
    const around = front * Math.PI * 2;
    let sinceStreet = 0;
    while (true) {
      const width = between(rng, row.width);
      const depth = between(rng, row.depth);
      const floors = Math.round(between(rng, row.floors));
      // Now and then a side street, leaving a wider gap.
      const street = ++sinceStreet > 4 && rng() < 0.3;
      if (street) sinceStreet = 0;
      const gap = street ? 9 + rng() * 3 : between(rng, row.gap);
      if (travelled + width + gap > around) break;
      const angle = start + (travelled + width / 2) / front;
      travelled += width + gap;
      const tall = row.back > 0 && rng() < 0.12 ? 1.6 : 1;
      buildings.push({
        x: Math.cos(angle) * (front + depth / 2),
        z: Math.sin(angle) * (front + depth / 2),
        // Its width runs along the row, across the line to the middle.
        halfWidth: width / 2,
        halfDepth: depth / 2,
        rotationY: Math.PI / 2 - angle,
        height: Math.round(floors * tall) * FLOOR + 1,
        bay: Math.floor(rng() * FACADE.bays),
        floor: Math.floor(rng() * FACADE.floors),
        tint: rng(),
      });
    }
  }
  return buildings;
}

/** The corners of a footprint, in order round it: front left, front right, back right, back left. */
function cornersOf(box: Collider): [number, number][] {
  // The collider's local x runs along its width, z along its depth, turned by rotationY.
  const cos = Math.cos(box.rotationY);
  const sin = Math.sin(box.rotationY);
  const at = (lx: number, lz: number): [number, number] => [box.x + lx * cos + lz * sin, box.z - lx * sin + lz * cos];
  return [at(box.halfWidth, -box.halfDepth), at(-box.halfWidth, -box.halfDepth), at(-box.halfWidth, box.halfDepth), at(box.halfWidth, box.halfDepth)];
}

interface Mesher {
  positions: number[];
  colours: number[];
  uvs: number[];
}

const mesher = (): Mesher => ({ positions: [], colours: [], uvs: [] });

function quad(target: Mesher, corners: readonly (readonly [number, number, number])[], colour: THREE.Color, uv?: readonly (readonly [number, number])[]): void {
  for (const i of [0, 1, 2, 0, 2, 3]) {
    target.positions.push(...corners[i]);
    target.colours.push(colour.r, colour.g, colour.b);
    target.uvs.push(...(uv ? uv[i] : [0, 0]));
  }
}

/**
 * A box standing on the ground: sides into `sides`, top into `top`. With `facade`, the sides carry
 * windows from the facade texture, starting at that bay and floor.
 */
function prism(sides: Mesher, top: Mesher, footprint: [number, number][], y0: number, y1: number, colour: THREE.Color, shade: (nx: number, nz: number) => number, facade?: { bay: number; floor: number }): void {
  const lit = new THREE.Color();
  let along = facade ? facade.bay * BAY : 0;
  for (let i = 0; i < 4; i++) {
    const [ax, az] = footprint[i];
    const [bx, bz] = footprint[(i + 1) % 4];
    const length = Math.hypot(bx - ax, bz - az);
    // Outward, for a footprint that goes round anticlockwise seen from above.
    const nx = -(bz - az) / length;
    const nz = (bx - ax) / length;
    lit.copy(colour).multiplyScalar(shade(nx, nz));
    const u0 = along / (BAY * FACADE.bays);
    const u1 = (along + length) / (BAY * FACADE.bays);
    const v0 = facade ? (facade.floor * FLOOR + y0) / (FLOOR * FACADE.floors) : 0;
    const v1 = facade ? (facade.floor * FLOOR + y1) / (FLOOR * FACADE.floors) : 0;
    quad(sides, [[ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az]], lit, [[u0, v0], [u1, v0], [u1, v1], [u0, v1]]);
    along += length;
  }
  lit.copy(colour).multiplyScalar(shade(0, 0) * 0.9);
  const [a, b, c, d] = footprint;
  quad(top, [[a[0], y1, a[1]], [b[0], y1, b[1]], [c[0], y1, c[1]], [d[0], y1, d[1]]], lit);
}

function finish(target: Mesher, uvs = false): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(target.positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(target.colours, 3));
  if (uvs) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(target.uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

/** Faces turned toward the moon are lighter. Unlit materials, so that lit windows glow at any angle. */
function shadeFacing(nx: number, nz: number): number {
  if (nx === 0 && nz === 0) return 0.8;
  return 0.74 + 0.26 * Math.max(0, nx * MOON_ACROSS.x + nz * MOON_ACROSS.y);
}

interface Blocks {
  facades: THREE.BufferGeometry;
  roofs: THREE.BufferGeometry;
  beacons: THREE.BufferGeometry;
}

function buildBlocks(buildings: Building[]): Blocks {
  const rng = mulberry32(SEED + 1);
  const sides = mesher();
  const tops = mesher();
  const beacons = mesher();
  const facadeTints = [0xffffff, 0xe8ecff, 0xfff1e0, 0xdfe6ee, 0xf2f2f2].map((hex) => new THREE.Color(hex));
  const roofColour = new THREE.Color(0x272b36);
  const red = new THREE.Color(0xffffff);
  for (const building of buildings) {
    const footprint = cornersOf(building);
    const tint = facadeTints[Math.floor(building.tint * facadeTints.length)];
    prism(sides, tops, footprint, 0, building.height, tint, shadeFacing, building);
    // Plant on the roof: a box or two for lifts and air handling, inset from the edges.
    const units = 1 + Math.floor(rng() * 2);
    for (let i = 0; i < units; i++) {
      const w = Math.min(building.halfWidth, 2 + rng() * 3);
      const d = Math.min(building.halfDepth, 2 + rng() * 3);
      const box: Collider = {
        ...building,
        x: building.x + (rng() - 0.5) * (building.halfWidth - w) * Math.cos(building.rotationY),
        z: building.z - (rng() - 0.5) * (building.halfWidth - w) * Math.sin(building.rotationY),
        halfWidth: w / 2,
        halfDepth: d / 2,
      };
      prism(tops, tops, cornersOf(box), building.height, building.height + 1.5 + rng() * 2.5, roofColour, shadeFacing);
    }
    if (building.height >= BEACON_HEIGHT) {
      const mast = { ...building, halfWidth: 0.4, halfDepth: 0.4 };
      prism(beacons, beacons, cornersOf(mast), building.height + 4, building.height + 5, red, () => 1);
      prism(tops, tops, cornersOf({ ...mast, halfWidth: 0.12, halfDepth: 0.12 }), building.height, building.height + 4, roofColour, shadeFacing);
    }
  }
  return { facades: finish(sides, true), roofs: finish(tops), beacons: finish(beacons) };
}

/** Distant buildings in silhouette against the sky, a few windows lit, on a transparent strip. */
function paintSkyline(ctx: CanvasRenderingContext2D, width: number, height: number, rng: Rng): void {
  ctx.clearRect(0, 0, width, height);
  for (let layer = 0; layer < 2; layer++) {
    let x = 0;
    while (x < width) {
      const w = 14 + rng() * 60;
      const h = height * (layer ? 0.15 + rng() * 0.5 : 0.3 + rng() * 0.65);
      const shade = layer ? 22 : 14;
      ctx.fillStyle = `rgb(${shade} ${shade + 3} ${shade + 12})`;
      ctx.fillRect(x, height - h, w, h);
      for (let i = 0; i < (w * h) / 90; i++) {
        if (rng() > 0.35) continue;
        ctx.fillStyle = rng() < 0.8 ? '#e8c27a' : '#a8bce8';
        ctx.fillRect(x + 2 + Math.floor(rng() * (w - 5)), height - h + 3 + Math.floor(rng() * (h - 6)), 2, 2);
      }
      x += w + (rng() < 0.2 ? rng() * 10 : 0);
    }
  }
}

function paintGlow(ctx: CanvasRenderingContext2D, size: number): void {
  const c = size / 2;
  const glow = ctx.createRadialGradient(c, c, 0, c, c, c);
  glow.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
  glow.addColorStop(0.35, 'rgba(255, 255, 255, 0.22)');
  glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);
}

function canvasOf(width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = createCanvas(width, height);
  paint(context2d(canvas));
  return canvasTexture(canvas);
}

/** Street lamps round the park and along the far side of the road. */
function lampSpots(plan: CityPlan): { x: number; z: number }[] {
  const spots: { x: number; z: number }[] = [];
  for (const [radius, spacing, offset] of [
    [plan.park + 1.2, LAMP_SPACING_PARK, 0],
    [plan.roadOuter + 1.6, LAMP_SPACING_STREET, 0.5],
  ] as const) {
    const count = Math.max(8, Math.round((radius * Math.PI * 2) / spacing));
    for (let i = 0; i < count; i++) {
      const angle = ((i + offset) / count) * Math.PI * 2;
      spots.push({ x: Math.cos(angle) * radius, z: Math.sin(angle) * radius });
    }
  }
  return spots;
}

export default defineEnvironment({
  name: 'city',
  dimensions(villageRadius) {
    // You may cross the road to the far pavement, and stop at the buildings. The walk ends a little
    // beyond the furthest cabin, as everywhere, unless the park needs more room for its street.
    const reach = walkableReach(villageRadius);
    const walkRadius = Math.max(reach.walkRadius, reach.flatRadius + SQUARE_MARGIN + STREET_DEPTH - KERB_MARGIN);
    const city = walkRadius + KERB_MARGIN;
    return { flatRadius: reach.flatRadius, mountainInner: city, mountainOuter: city + CITY_DEPTH, walkRadius };
  },
  // A park is level.
  terrainHeight: () => 0,
  trees: ['lime', 'poplar', 'oak', 'birch'],
  treeWeights: { lime: 4, poplar: 2, oak: 2, birch: 2 },
  sky: { horizon: 0x2a2440, zenith: 0x04040d },
  lighting: { ...NIGHT_LIGHTING, sky: 0xa8b2e0, ground: 0x4a463e },
  build({ dims }) {
    const group = new THREE.Group();
    group.name = 'environment-city';
    const plan = planOf(dims);

    // Pavement everywhere, under the city too: grey slabs, a little lighter and darker in drifts.
    const size = (dims.mountainOuter + 60) * 2;
    const paving = repeatingTexture(512, (ctx) => paintPaving(ctx, 512), size / PAVING_TILE);
    const ground = new THREE.Mesh(
      buildGroundGeometry(dims, 96, { size, heightAt: () => 0, tint: (x, z) => 0.62 + fbm(x * 0.04, z * 0.04, 3, SEED + 2) * 0.3 }),
      new THREE.MeshLambertMaterial({ map: paving, vertexColors: true }),
    );
    ground.name = 'ground';
    group.add(ground);

    // The square, inside the kerb: paler, warmer flagstones, their tint wandering gently, so that
    // the walks and every village's clearing stand out on it.
    const tone = new THREE.Color();
    const squareGeometry = buildBand({
      inner: () => 0,
      outer: () => plan.park,
      heightAt: () => 0.01,
      segments: 128,
      rows: Math.min(24, Math.max(6, Math.round(plan.park / 6))),
      colour: (across, angle) => {
        const x = Math.cos(angle) * across * plan.park;
        const z = Math.sin(angle) * across * plan.park;
        const shade = 0.8 + fbm(x * 0.05 + 9, z * 0.05 + 9, 3, SEED + 4) * 0.28;
        const warmth = (fbm(x * 0.02 + 30, z * 0.02 + 30, 2, SEED + 5) - 0.5) * 0.1;
        tone.setRGB(shade * (1 + warmth), shade, shade * (1 - warmth));
        return [tone.r, tone.g, tone.b, 1];
      },
    });
    planarUvs(squareGeometry, PAVING_TILE * 1.25);
    const flagstones = repeatingTexture(512, (ctx) => paintPaving(ctx, 512, 15), 1);
    const square = new THREE.Mesh(squareGeometry, overlay(new THREE.MeshLambertMaterial({ map: flagstones, color: 0xe6ddd0, vertexColors: true }), 1));
    square.name = 'square';
    group.add(square);

    const stone = new THREE.MeshLambertMaterial({ color: 0x8d8a84 });
    const kerbTop = new THREE.Mesh(buildBand({ inner: () => plan.park - 0.2, outer: () => plan.park + 0.2, heightAt: () => 0.14, segments: 192 }), stone);
    const kerbSide = new THREE.Mesh(new THREE.CylinderGeometry(plan.park + 0.2, plan.park + 0.2, 0.14, 192, 1, true), stone);
    kerbSide.position.y = 0.07;
    kerbTop.name = kerbSide.name = 'kerb';
    group.add(kerbTop, kerbSide);

    const road = repeatingTexture(256, (ctx) => paintRoad(ctx, 256), 1);
    const roadLength = Math.PI * (plan.roadInner + plan.roadOuter);
    const street = new THREE.Mesh(
      buildBand({ inner: () => plan.roadInner, outer: () => plan.roadOuter, heightAt: () => 0.01, segments: 192, along: Math.round(roadLength / 7) }),
      overlay(new THREE.MeshLambertMaterial({ map: road }), 1),
    );
    street.name = 'road';
    group.add(street);

    // The city: windows on the sides, roofs and their plant on top, a red light on the tallest.
    const buildings = planBuildings(dims);
    const blocks = buildBlocks(buildings);
    const windows = canvasOf(1024, 1024, (ctx) => paintWindows(ctx, 1024, FACADE));
    windows.wrapS = windows.wrapT = THREE.RepeatWrapping;
    const facades = new THREE.Mesh(blocks.facades, new THREE.MeshBasicMaterial({ map: windows, vertexColors: true }));
    facades.name = 'buildings';
    const roofs = new THREE.Mesh(blocks.roofs, new THREE.MeshBasicMaterial({ vertexColors: true }));
    roofs.name = 'roofs';
    const beaconMaterial = new THREE.MeshBasicMaterial({ color: 0xff3326, vertexColors: true });
    const beacons = new THREE.Mesh(blocks.beacons, beaconMaterial);
    beacons.name = 'beacons';
    group.add(facades, roofs, beacons);

    const skylineHeight = 110;
    const skylineGeometry = new THREE.CylinderGeometry(dims.mountainOuter, dims.mountainOuter, skylineHeight, 96, 1, true);
    const skylineTexture = canvasOf(2048, 256, (ctx) => paintSkyline(ctx, 2048, 256, mulberry32(SEED + 3)));
    skylineTexture.wrapS = THREE.RepeatWrapping;
    skylineTexture.repeat.set(5, 1);
    const skyline = new THREE.Mesh(skylineGeometry, new THREE.MeshBasicMaterial({ map: skylineTexture, side: THREE.BackSide, alphaTest: 0.5 }));
    skyline.position.y = skylineHeight / 2 - 0.5;
    skyline.name = 'skyline';
    group.add(skyline);

    // Street lamps: poles, glowing lanterns, and pools of light beneath.
    const spots = lampSpots(plan);
    const poles: THREE.BufferGeometry[] = [];
    const lanterns: THREE.BufferGeometry[] = [];
    const pools: THREE.BufferGeometry[] = [];
    for (const { x, z } of spots) {
      const pole = new THREE.CylinderGeometry(0.06, 0.09, LAMP_HEIGHT, 6, 1);
      pole.translate(x, LAMP_HEIGHT / 2, z);
      poles.push(pole);
      const lantern = new THREE.CylinderGeometry(0.22, 0.12, 0.45, 6, 1);
      lantern.translate(x, LAMP_HEIGHT + 0.12, z);
      lanterns.push(lantern);
      const pool = new THREE.PlaneGeometry(LAMP_POOL, LAMP_POOL);
      pool.rotateX(-Math.PI / 2);
      pool.translate(x, 0.04, z);
      pools.push(pool);
    }
    const merged = (pieces: THREE.BufferGeometry[]) => {
      const geometry = mergeGeometries(pieces.map((piece) => piece.toNonIndexed()), false) ?? new THREE.BufferGeometry();
      pieces.forEach((piece) => piece.dispose());
      return geometry;
    };
    const lampPoles = new THREE.Mesh(merged(poles), new THREE.MeshLambertMaterial({ color: 0x2c3038 }));
    lampPoles.name = 'lamp-poles';
    const lampHeads = new THREE.Mesh(merged(lanterns), new THREE.MeshBasicMaterial({ color: 0xffe3a8 }));
    lampHeads.name = 'lamps';
    const glow = canvasOf(128, 128, (ctx) => paintGlow(ctx, 128));
    const lampPools = new THREE.Mesh(
      merged(pools),
      overlay(new THREE.MeshBasicMaterial({ map: glow, color: 0xffc27a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), 3),
    );
    lampPools.name = 'lamp-light';
    group.add(lampPoles, lampHeads, lampPools);

    // Brick walks, and the same round the podium and in every village's clearing: warm against the
    // grey stone. Laid out across the world, so the bricks are the same size everywhere, 0.2m long.
    const pavers = repeatingTexture(512, (ctx) => paintPavers(ctx, 512), 1);
    const pathMaterial = overlay(worldPlanarMap(new THREE.MeshLambertMaterial({ map: pavers }), PAVER_TILE), 2);
    const plazaGeometry = new THREE.CircleGeometry(3.4, 32);
    const clearing = new THREE.Mesh(plazaGeometry, pathMaterial);
    clearing.rotation.x = -Math.PI / 2;
    clearing.position.y = 0.02;
    clearing.name = 'clearing';
    group.add(clearing);

    const colliders: Collider[] = spots.map(({ x, z }) => ({ x, z, halfWidth: 0.15, halfDepth: 0.15, rotationY: 0 }));
    const footprints: Collider[] = buildings.map(({ x, z, halfWidth, halfDepth, rotationY }) => ({ x, z, halfWidth, halfDepth, rotationY }));
    let beaconOn = true;
    return {
      group,
      pathMaterial,
      colliders,
      footprints,
      tick(seconds) {
        // A slow blink, all together.
        const on = seconds % 2.4 < 0.5;
        if (on !== beaconOn) {
          beaconOn = on;
          beaconMaterial.color.setHex(on ? 0xff3326 : 0x3a0c0a);
        }
      },
    };
  },
});
