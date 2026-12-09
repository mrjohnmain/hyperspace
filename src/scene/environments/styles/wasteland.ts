/**
 * A post-apocalyptic wasteland: the village on parched, cracked earth, broken tarmac for paths, and
 * all round, just beyond the walk, the ruins of a town: concrete blocks broken off at every height,
 * their windows empty and rebar sticking out of their tops, walls fallen into heaps of rubble, rusted
 * car wrecks, a water tower and electricity pylons leaning or toppled, and sand drifted against it
 * all. Beyond, a ruined skyline fades into ochre haze. Dead trees and dry scrub grow, if anything
 * does, and fires burn in oil drums here and there. The sky is smoky, glowing dull orange-brown
 * at the horizon, the stars few and dim, and the moon a sickly yellow.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { pushOutOfBox, type Collider } from '../../../app/collision';
import { BOUNDARY_GAP, HUT_DEPTH, HUT_WIDTH, SEARCH_CABIN, SEARCH_PATH, walkableReach, type VillagePlan, type WorldDimensions } from '../../../layout/village';
import { fbm, mulberry32, smoothstep, type Rng } from '../../../util/random';
import { canvasTexture, context2d, createCanvas } from '../../canvas';
import { buildGroundGeometry } from '../../landscape';
import { paintBrokenTarmac, paintCrackedEarth, paintRuinFacade } from '../../textures';
import { defineEnvironment } from '../contract';
import { overlay, repeatingTexture, scaleUvs } from '../parts';

const SEED = 0x7a57e;
/** How far the ruins and the haze beyond them reach back from where the boundary begins. */
const RUIN_DEPTH = 240;
/** Metres to one tile of the cracked earth. */
const EARTH_TILE = 6;
/** Window bays and floors in one tile of the facade texture, and their size in metres. */
const FACADE = { bays: 12, floors: 12 };
const BAY = 3;
const FLOOR = 3.2;
/** Each row of ruins: how far behind the boundary's start it stands, and the sizes of what stands there. */
const ROWS = [
  { back: 2, width: [6, 15], depth: [6, 12], floors: [1, 4], gap: [4, 13] },
  { back: 24, width: [10, 22], depth: [8, 16], floors: [2, 7], gap: [5, 15] },
  { back: 54, width: [12, 26], depth: [12, 22], floors: [4, 13], gap: [6, 18] },
] as const;
/** Nothing that can be walked into stands this close either side of the end of the walk. */
const LIMIT_CLEARANCE = 1.2;
const PLAYER_ROOM = 0.45;
const HUT_REACH = Math.hypot(HUT_WIDTH, HUT_DEPTH) / 2;
/** Fires burning in oil drums: among the cabins, and out among the ruins. */
const NEAR_FIRES = 6;
const FAR_FIRES = 14;
const DRUM_RADIUS = 0.3;
const DRUM_HEIGHT = 0.9;
const GLOW_POOL = 7;
const HALO = 2.6;
const RUBBLE = 240;
const TYRES = 50;
const DRUMS = 40;
const GIRDERS = 22;
const SLABS = 26;
const WRECKS = 18;
/** Pieces of debris among the cabins themselves, kept off the paths. */
const VILLAGE_LITTER = 36;

type Vec3 = [number, number, number];

const between = (rng: Rng, [lo, hi]: readonly [number, number]) => lo + rng() * (hi - lo);

/** Sand drifted into low banks beyond the walk and against the ruins: 0 to 1. */
function driftAt(x: number, z: number, dims: WorldDimensions): number {
  const r = Math.hypot(x, z);
  const band = smoothstep(dims.walkRadius - 6, dims.mountainInner + 16, r);
  return band * fbm(x * 0.04 + 40, z * 0.04 + 40, 3, SEED + 2) ** 2;
}

function wastelandHeight(x: number, z: number, dims: WorldDimensions): number {
  const r = Math.hypot(x, z);
  if (r <= dims.flatRadius) return 0;
  const away = smoothstep(dims.flatRadius, dims.flatRadius + 12, r);
  const rolling = (fbm(x * 0.035 + 3, z * 0.035 + 3, 3, SEED + 1) - 0.45) * 1.4;
  // The ground rises a little toward the ruins, over what's buried there.
  const rise = smoothstep(Math.max(dims.flatRadius, dims.mountainInner - 16), dims.mountainInner + 40, r) * 4;
  return away * rolling + driftAt(x, z, dims) * 3 + rise;
}

interface Ruin extends Collider {
  height: number;
  bay: number;
  floor: number;
  /** Fallen walls, by side: front, left, back, right. */
  fallen: readonly boolean[];
  /** Which row it stands in, 0 the nearest: only the nearest are close enough for the small things to show. */
  row: number;
}

/** What stands out of the ruins, too tall to be a building: where, and how big round its foot. */
function landmarksOf(dims: WorldDimensions) {
  const at = (angle: number, out: number) => ({ x: Math.cos(angle) * (dims.mountainInner + out), z: Math.sin(angle) * (dims.mountainInner + out) });
  // Ahead (-z) is where anyone first looks.
  return {
    waterTower: { ...at(-Math.PI / 2 + 0.38, 30), reach: 9 },
    pylon: { ...at(-Math.PI / 2 - 0.62, 42), reach: 8 },
    fallenPylon: { ...at(Math.PI / 2 + 0.45, 26), reach: 22 },
    farPylon: { ...at(0.35, 84), reach: 8 },
  };
}

/** The corners of a footprint, in order round it: front left, front right, back right, back left. */
function cornersOf(box: Collider): [number, number][] {
  const cos = Math.cos(box.rotationY);
  const sin = Math.sin(box.rotationY);
  const at = (lx: number, lz: number): [number, number] => [box.x + lx * cos + lz * sin, box.z - lx * sin + lz * cos];
  return [at(box.halfWidth, -box.halfDepth), at(-box.halfWidth, -box.halfDepth), at(-box.halfWidth, box.halfDepth), at(box.halfWidth, box.halfDepth)];
}

/** Every ruined building, row by row round the village, with gaps where whole blocks are gone. Always the same for the same size of world. */
export function planRuins(dims: WorldDimensions): Ruin[] {
  const rng = mulberry32(SEED);
  const landmarks = Object.values(landmarksOf(dims));
  const ruins: Ruin[] = [];
  for (const [index, row] of ROWS.entries()) {
    const front = dims.mountainInner + row.back;
    const start = rng() * Math.PI * 2;
    const around = front * Math.PI * 2;
    let travelled = 0;
    while (true) {
      const width = between(rng, row.width);
      const depth = between(rng, row.depth);
      const floors = Math.round(between(rng, row.floors));
      // Now and then a whole block is gone, leaving a wide gap.
      const gap = rng() < 0.15 ? 14 + rng() * 10 : between(rng, row.gap);
      if (travelled + width + gap > around) break;
      const angle = start + (travelled + width / 2) / front;
      travelled += width + gap;
      const ruin: Ruin = {
        x: Math.cos(angle) * (front + depth / 2),
        z: Math.sin(angle) * (front + depth / 2),
        halfWidth: width / 2,
        halfDepth: depth / 2,
        rotationY: Math.PI / 2 - angle + (rng() - 0.5) * 0.3,
        height: floors * FLOOR,
        bay: Math.floor(rng() * FACADE.bays),
        floor: Math.floor(rng() * FACADE.floors),
        fallen: [0, 1, 2, 3].map(() => rng() < 0.22),
        row: index,
      };
      const reach = Math.hypot(ruin.halfWidth, ruin.halfDepth);
      if (landmarks.some((mark) => Math.hypot(mark.x - ruin.x, mark.z - ruin.z) < mark.reach + reach)) continue;
      ruins.push(ruin);
    }
  }
  return ruins;
}

interface Mesher {
  positions: number[];
  colours: number[];
  uvs: number[];
}

const mesher = (): Mesher => ({ positions: [], colours: [], uvs: [] });

function finish(target: Mesher, uvs = false): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(target.positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(target.colours, 3));
  if (uvs) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(target.uvs, 2));
  geometry.computeVertexNormals();
  return geometry;
}

/** A rod of steel from one point to another: a thin three-sided prism. */
function rod(target: Mesher, from: Vec3, to: Vec3, radius: number, colour: THREE.Color): void {
  const axis = new THREE.Vector3(to[0] - from[0], to[1] - from[1], to[2] - from[2]).normalize();
  const side = new THREE.Vector3(1, 0, 0).cross(axis);
  if (side.lengthSq() < 1e-6) side.set(0, 0, 1).cross(axis);
  side.normalize().multiplyScalar(radius);
  const ring = [0, 1, 2].map((k) => side.clone().applyAxisAngle(axis, (k / 3) * Math.PI * 2));
  for (let k = 0; k < 3; k++) {
    const a = ring[k];
    const b = ring[(k + 1) % 3];
    const quad: Vec3[] = [
      [from[0] + a.x, from[1] + a.y, from[2] + a.z],
      [from[0] + b.x, from[1] + b.y, from[2] + b.z],
      [to[0] + b.x, to[1] + b.y, to[2] + b.z],
      [to[0] + a.x, to[1] + a.y, to[2] + a.z],
    ];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      target.positions.push(...quad[i]);
      target.colours.push(colour.r, colour.g, colour.b);
    }
  }
}

/** Makes a piece ready to merge with the rest of the wreckage: unindexed, one colour, no texture. */
function piece(geometry: THREE.BufferGeometry, colour: THREE.Color | number): THREE.BufferGeometry {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat !== geometry) geometry.dispose();
  flat.deleteAttribute('uv');
  flat.deleteAttribute('normal');
  const c = colour instanceof THREE.Color ? colour : new THREE.Color(colour);
  const count = flat.getAttribute('position').count;
  const colours = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colours.set([c.r, c.g, c.b], i * 3);
  flat.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return flat;
}

/** A beam of square section from one point to another. */
function beam(from: Vec3, to: Vec3, thickness: number): THREE.BufferGeometry {
  const start = new THREE.Vector3(...from);
  const direction = new THREE.Vector3(...to).sub(start);
  const length = direction.length();
  const box = new THREE.BoxGeometry(thickness, length, thickness);
  box.translate(0, length / 2, 0);
  box.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize()));
  box.translate(...from);
  return box;
}

/** A broken lump of concrete or stone: an icosahedron pulled about and squashed, half buried. */
function lump(rng: Rng, x: number, y: number, z: number, size: number, detail: number, colour: THREE.Color): THREE.BufferGeometry {
  const rock = new THREE.IcosahedronGeometry(1, detail);
  const position = rock.getAttribute('position');
  const moved = new Map<string, number>();
  for (let i = 0; i < position.count; i++) {
    const key = `${position.getX(i).toFixed(3)},${position.getY(i).toFixed(3)},${position.getZ(i).toFixed(3)}`;
    let scale = moved.get(key);
    if (scale === undefined) {
      scale = 0.7 + rng() * 0.5;
      moved.set(key, scale);
    }
    position.setXYZ(i, position.getX(i) * scale, position.getY(i) * scale, position.getZ(i) * scale);
  }
  rock.scale(size * (0.9 + rng() * 0.5), size * (0.45 + rng() * 0.3), size * (0.9 + rng() * 0.5));
  rock.rotateY(rng() * Math.PI * 2);
  rock.translate(x, y - size * 0.15, z);
  return piece(rock, colour.clone().multiplyScalar(0.8 + rng() * 0.35));
}

/** Ruined blocks: walls broken off at every height, rebar out of their tops, and floors fallen in. */
function buildRuins(ruins: Ruin[], heightAt: (x: number, z: number) => number, wreckage: THREE.BufferGeometry[]) {
  const rng = mulberry32(SEED + 1);
  const walls = mesher();
  const rebar = mesher();
  const concretes = [0xffffff, 0xece4d6, 0xd8d4cc, 0xe8d8c0].map((hex) => new THREE.Color(hex));
  const rust = new THREE.Color(0x6a3a20);
  const slab = new THREE.Color(0x7c766c);
  const rubble = new THREE.Color(0x8a8276);
  const lit = new THREE.Color();
  for (const ruin of ruins) {
    const footprint = cornersOf(ruin);
    const base = Math.min(...footprint.map(([x, z]) => heightAt(x, z))) - 0.6;
    const tint = concretes[Math.floor(rng() * concretes.length)];
    // Each corner stands to its own height, one perhaps fallen most of the way.
    const cornerTop = footprint.map(() => ruin.height * (rng() < 0.25 ? 0.3 + rng() * 0.3 : 0.75 + rng() * 0.25));
    let along = ruin.bay * BAY;
    for (let side = 0; side < 4; side++) {
      const [ax, az] = footprint[side];
      const [bx, bz] = footprint[(side + 1) % 4];
      const length = Math.hypot(bx - ax, bz - az);
      if (ruin.fallen[side]) {
        // A heap of what it was, along where it stood.
        const heaps = ruin.row ? 1 : Math.max(2, Math.round(length / 4));
        for (let h = 0; h <= heaps; h++) {
          const t = h / heaps;
          const x = ax + (bx - ax) * t;
          const z = az + (bz - az) * t;
          wreckage.push(lump(rng, x, heightAt(x, z), z, (ruin.row ? length / 4 : 1.2) + rng() * 1.6, 0, rubble));
        }
        along += length;
        continue;
      }
      const segments = Math.max(1, Math.round(length / BAY));
      const tops: number[] = [];
      for (let k = 0; k <= segments; k++) {
        if (k === 0) tops.push(cornerTop[side]);
        else if (k === segments) tops.push(cornerTop[(side + 1) % 4]);
        else {
          const even = cornerTop[side] + (cornerTop[(side + 1) % 4] - cornerTop[side]) * (k / segments);
          // Broken off raggedly, now and then deep.
          tops.push(Math.max(1.2, even * (rng() < 0.18 ? 0.35 + rng() * 0.3 : 0.85 + rng() * 0.2)));
        }
      }
      for (let k = 0; k < segments; k++) {
        const t0 = k / segments;
        const t1 = (k + 1) / segments;
        const p0: [number, number] = [ax + (bx - ax) * t0, az + (bz - az) * t0];
        const p1: [number, number] = [ax + (bx - ax) * t1, az + (bz - az) * t1];
        const u0 = (along + length * t0) / (BAY * FACADE.bays);
        const u1 = (along + length * t1) / (BAY * FACADE.bays);
        const v = (y: number) => (ruin.floor * FLOOR + y) / (FLOOR * FACADE.floors);
        const corners: Vec3[] = [
          [p0[0], base, p0[1]],
          [p1[0], base, p1[1]],
          [p1[0], base + tops[k + 1], p1[1]],
          [p0[0], base + tops[k], p0[1]],
        ];
        const uv = [
          [u0, v(0)],
          [u1, v(0)],
          [u1, v(tops[k + 1])],
          [u0, v(tops[k])],
        ];
        // Sooted and dusty toward the foot.
        const shades = [0.55, 0.55, 1, 1];
        for (const i of [0, 1, 2, 0, 2, 3]) {
          walls.positions.push(...corners[i]);
          lit.copy(tint).multiplyScalar(shades[i]);
          walls.colours.push(lit.r, lit.g, lit.b);
          walls.uvs.push(uv[i][0], uv[i][1]);
        }
        // Rebar out of the broken top.
        if (ruin.row === 0 && rng() < 0.35) {
          const bars = 1 + Math.floor(rng() * 3);
          for (let b = 0; b < bars; b++) {
            const t = t0 + (t1 - t0) * rng();
            const x = ax + (bx - ax) * t;
            const z = az + (bz - az) * t;
            const y = base + tops[k] + (tops[k + 1] - tops[k]) * ((t - t0) / (t1 - t0));
            const rise = 0.6 + rng() * 1.6;
            const bend: Vec3 = [x + (rng() - 0.5) * 0.3, y + rise * 0.6, z + (rng() - 0.5) * 0.3];
            rod(rebar, [x, y - 0.2, z], bend, 0.045, rust);
            rod(rebar, bend, [bend[0] + (rng() - 0.5) * 0.9, bend[1] + rise * 0.4, bend[2] + (rng() - 0.5) * 0.9], 0.04, rust);
          }
        }
      }
      along += length;
    }
    // A floor fallen in, hanging from one wall down into the shell.
    const hinge = Math.floor(rng() * 4);
    const hingeTop = Math.min(cornerTop[hinge], cornerTop[(hinge + 1) % 4]);
    if (!ruin.fallen[hinge] && hingeTop > FLOOR * 1.6 && rng() < 0.5) {
      const [ax, az] = footprint[hinge];
      const [bx, bz] = footprint[(hinge + 1) % 4];
      // At a floor the wall still stands above.
      const level = base + FLOOR * (1 + Math.floor(rng() * Math.max(1, Math.floor(hingeTop / FLOOR - 1))));
      const geometry = new THREE.BoxGeometry(Math.hypot(bx - ax, bz - az) * 0.8, 0.3, Math.min(ruin.halfDepth, ruin.halfWidth) * 1.4);
      // Hinged at the wall, its far edge fallen toward the ruin's middle.
      geometry.translate(0, 0, geometry.parameters.depth / 2);
      geometry.rotateX(0.5 + rng() * 0.4);
      geometry.rotateY(Math.atan2(ruin.x - (ax + bx) / 2, ruin.z - (az + bz) / 2));
      geometry.translate((ax + bx) / 2, level, (az + bz) / 2);
      wreckage.push(piece(geometry, slab));
    }
    // Rubble round its foot.
    for (let i = 0; i < (ruin.row ? 0 : 3); i++) {
      const [cx, cz] = footprint[Math.floor(rng() * 4)];
      const x = cx + (rng() - 0.5) * 3;
      const z = cz + (rng() - 0.5) * 3;
      wreckage.push(lump(rng, x, heightAt(x, z), z, 0.8 + rng() * 1.4, 0, rubble));
    }
  }
  return { walls: finish(walls, true), rebar: finish(rebar) };
}

/** A car, long abandoned: rusted, its glass gone, perhaps on its roof, perhaps on its rims. */
function wreck(rng: Rng, x: number, y: number, z: number, yaw: number): THREE.BufferGeometry[] {
  const paints = [0x6a3a22, 0x5a4636, 0x4c5654, 0x7a5030, 0x5c3428];
  const body = new THREE.Color(paints[Math.floor(rng() * paints.length)]);
  const parts: THREE.BufferGeometry[] = [];
  const chassis = new THREE.BoxGeometry(4.2, 0.75, 1.75);
  chassis.translate(0, 0.62, 0);
  parts.push(piece(chassis, body));
  const crushed = rng() < 0.3;
  const cabin = new THREE.BoxGeometry(2.1, crushed ? 0.3 : 0.6, 1.5);
  // Narrower at the roof, as a car's glasshouse is.
  const position = cabin.getAttribute('position');
  for (let i = 0; i < position.count; i++) if (position.getY(i) > 0) position.setXYZ(i, position.getX(i) * 0.78, position.getY(i), position.getZ(i) * 0.86);
  cabin.translate(-0.25, crushed ? 1.13 : 1.28, 0);
  parts.push(piece(cabin, body.clone().multiplyScalar(0.7)));
  for (const [wx, wz] of [[1.35, 0.82], [-1.35, 0.82], [1.35, -0.82], [-1.35, -0.82]]) {
    if (rng() < 0.35) continue;
    const wheel = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 8);
    wheel.rotateX(Math.PI / 2);
    wheel.translate(wx, 0.3, wz);
    parts.push(piece(wheel, 0x1c1a18));
  }
  const overturned = rng() < 0.22;
  const turn = new THREE.Matrix4();
  if (overturned) turn.makeRotationX(Math.PI).setPosition(0, 1.6, 0);
  const tilt = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler((rng() - 0.5) * 0.12, yaw, (rng() - 0.5) * 0.18));
  const place = new THREE.Matrix4().makeTranslation(x, y - 0.15, z);
  const whole = place.multiply(tilt).multiply(turn);
  for (const part of parts) part.applyMatrix4(whole);
  return parts;
}

/** An electricity pylon's lattice, its foot at the origin, standing up. */
function pylonLattice(height: number): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const sections = 5;
  const halfAt = (t: number) => 2.4 - t * 1.8;
  const corner = (t: number, sx: number, sz: number): Vec3 => [sx * halfAt(t), t * height, sz * halfAt(t)];
  const signs: [number, number][] = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  for (const [sx, sz] of signs) parts.push(beam(corner(0, sx, sz), corner(1, sx, sz), 0.28));
  for (let s = 0; s < sections; s++) {
    const t0 = s / sections;
    const t1 = (s + 1) / sections;
    for (let f = 0; f < 4; f++) {
      const [ax, az] = signs[f];
      const [bx, bz] = signs[(f + 1) % 4];
      parts.push(beam(corner(t0, ax, az), corner(t1, bx, bz), 0.12));
      parts.push(beam(corner(t0, bx, bz), corner(t1, ax, az), 0.12));
      parts.push(beam(corner(t1, ax, az), corner(t1, bx, bz), 0.14));
    }
  }
  // Cross arms for the cables.
  for (const at of [0.72, 0.88]) {
    const y = at * height;
    const reach = at < 0.8 ? 6 : 4.5;
    parts.push(beam([-reach, y, 0], [reach, y, 0], 0.3));
    parts.push(beam([-reach, y, 0], [0, y + 2, 0], 0.14));
    parts.push(beam([reach, y, 0], [0, y + 2, 0], 0.14));
  }
  parts.push(beam([0, height, 0], [0, height + 2.5, 0], 0.18));
  return parts;
}

/** A water tower: a tank on four braced legs, under a conical lid. */
function waterTower(): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const legTop = 13;
  const signs: [number, number][] = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
  for (const [sx, sz] of signs) parts.push(beam([sx * 2.6, -1, sz * 2.6], [sx * 1.8, legTop, sz * 1.8], 0.32));
  for (const y of [4, 8.5]) {
    const h = 2.6 - (y / legTop) * 0.8;
    for (let f = 0; f < 4; f++) {
      const [ax, az] = signs[f];
      const [bx, bz] = signs[(f + 1) % 4];
      parts.push(beam([ax * h, y, az * h], [bx * h, y, bz * h], 0.16));
    }
  }
  const tank = new THREE.CylinderGeometry(3.3, 3.3, 4.2, 12);
  tank.translate(0, legTop + 2.1, 0);
  parts.push(tank);
  const lid = new THREE.ConeGeometry(3.5, 1.6, 12);
  lid.translate(0, legTop + 4.2 + 0.8, 0);
  parts.push(lid);
  return parts;
}

/** Sets a structure built standing at the origin in its place, leaning as it's fallen. */
function stand(parts: THREE.BufferGeometry[], colour: number, x: number, y: number, z: number, yaw: number, lean: number): THREE.BufferGeometry[] {
  const matrix = new THREE.Matrix4().makeTranslation(x, y, z).multiply(new THREE.Matrix4().makeRotationY(yaw)).multiply(new THREE.Matrix4().makeRotationZ(lean));
  return parts.map((part) => {
    const ready = piece(part, colour);
    ready.applyMatrix4(matrix);
    return ready;
  });
}

/** How near a point comes to a path: the nearest distance to any of its segments. */
function distanceToPaths(x: number, z: number, paths: readonly { x: number; z: number }[][]): number {
  let nearest = Infinity;
  for (const points of paths) {
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1];
      const b = points[i];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
      nearest = Math.min(nearest, Math.hypot(x - a.x - dx * t, z - a.z - dz * t));
    }
  }
  return nearest;
}

/** Whether something this big can stand here in the village without being in anyone's way. */
function clearOfVillage(village: VillagePlan, x: number, z: number, room: number): boolean {
  if (Math.hypot(x, z) < 5 + room) return false;
  const huts = [...village.huts, SEARCH_CABIN];
  if (huts.some((hut) => Math.hypot(hut.x - x, hut.z - z) < HUT_REACH + 1.6 + room)) return false;
  if ((village.clearings ?? []).some((c) => Math.hypot(c.x - x, c.z - z) < c.radius + 2 + room)) return false;
  return distanceToPaths(x, z, [...village.paths.map((edge) => edge.points), SEARCH_PATH]) > 1.4 + room;
}

/** Wholly inside the walk, clear of its end, or wholly beyond it. */
const clearOfLimit = (r: number, reach: number, dims: WorldDimensions) => Math.abs(r - dims.walkRadius) > reach + PLAYER_ROOM + LIMIT_CLEARANCE;

interface Fire {
  x: number;
  y: number;
  z: number;
  size: number;
}

/** Where the fires burn: a few in drums among and round the cabins, the rest out in the ruins. */
export function placeFires(dims: WorldDimensions, village: VillagePlan, ruins: readonly Collider[], heightAt: (x: number, z: number) => number): Fire[] {
  const rng = mulberry32(SEED + 5);
  const fires: Fire[] = [];
  const spaced = (x: number, z: number, gap: number) => fires.every((f) => Math.hypot(f.x - x, f.z - z) > gap);
  for (let tries = 0; tries < 400 && fires.length < NEAR_FIRES; tries++) {
    const angle = rng() * Math.PI * 2;
    // Toward the edge of the village, where the cabins thin out.
    const r = dims.walkRadius * (0.45 + rng() * 0.55);
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    if (!clearOfLimit(r, DRUM_RADIUS + 0.2, dims) || r > dims.walkRadius) continue;
    if (!clearOfVillage(village, x, z, 1) || !spaced(x, z, 12)) continue;
    fires.push({ x, y: heightAt(x, z), z, size: 1 });
  }
  const near = fires.length;
  for (let tries = 0; tries < 600 && fires.length < near + FAR_FIRES; tries++) {
    const angle = rng() * Math.PI * 2;
    const r = dims.walkRadius + 4 + rng() * (dims.mountainInner - dims.walkRadius + 70);
    const x = Math.cos(angle) * r;
    const z = Math.sin(angle) * r;
    const spot = { x, z };
    if (ruins.some((box) => pushOutOfBox(spot, 1.5, box) !== spot) || !spaced(x, z, 14)) continue;
    fires.push({ x, y: heightAt(x, z), z, size: 1.2 + rng() * 0.5 });
  }
  return fires;
}

/** A soft round glow, bright in the middle, for the light round a fire. */
function paintGlow(ctx: CanvasRenderingContext2D, size: number): void {
  const c = size / 2;
  const glow = ctx.createRadialGradient(c, c, 0, c, c, c);
  glow.addColorStop(0, 'rgba(255, 255, 255, 0.6)');
  glow.addColorStop(0.3, 'rgba(255, 255, 255, 0.25)');
  glow.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);
}

/** Far ruins in silhouette against the haze: towers broken off raggedly, some leaning, a fire or two among them. */
function paintRuinedSkyline(ctx: CanvasRenderingContext2D, width: number, height: number, rng: Rng): void {
  ctx.clearRect(0, 0, width, height);
  for (let layer = 0; layer < 2; layer++) {
    let x = 0;
    while (x < width) {
      const w = 16 + rng() * 54;
      const h = height * (layer ? 0.12 + rng() * 0.4 : 0.2 + rng() * 0.6);
      const lean = rng() < 0.15 ? (rng() - 0.5) * w * 0.6 : 0;
      ctx.fillStyle = layer ? 'rgb(52 38 30)' : 'rgb(34 26 22)';
      ctx.beginPath();
      ctx.moveTo(x, height);
      ctx.lineTo(x + lean, height - h * (0.7 + rng() * 0.3));
      // A ragged top.
      const notches = 2 + Math.floor(rng() * 4);
      for (let n = 1; n < notches; n++) ctx.lineTo(x + lean + (w * n) / notches, height - h * (0.45 + rng() * 0.55));
      ctx.lineTo(x + lean + w, height - h * (0.5 + rng() * 0.5));
      ctx.lineTo(x + w, height);
      ctx.closePath();
      ctx.fill();
      if (!layer && rng() < 0.1) {
        ctx.fillStyle = 'rgb(230 120 40)';
        ctx.fillRect(x + rng() * w, height - 4 - rng() * 6, 2, 2);
      }
      x += w + (rng() < 0.3 ? rng() * 30 : 0);
    }
  }
}

function canvasOf(width: number, height: number, paint: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = createCanvas(width, height);
  paint(context2d(canvas));
  return canvasTexture(canvas);
}

/**
 * Bands of dusty haze, standing round the world at several distances: thick at the foot, thinning
 * upward. The farthest first, so that each nearer one is drawn over it.
 */
function hazeGeometry(dims: WorldDimensions): THREE.BufferGeometry {
  const layers = [
    { radius: dims.mountainOuter - 12, height: 90, alpha: 0.85 },
    { radius: dims.mountainInner + 100, height: 45, alpha: 0.5 },
    { radius: dims.mountainInner + 38, height: 22, alpha: 0.35 },
    { radius: dims.mountainInner + 6, height: 9, alpha: 0.22 },
  ];
  const near = new THREE.Color(0x8a5a32);
  const pieces = layers.map(({ radius, height, alpha }) => {
    const band = new THREE.CylinderGeometry(radius, radius, height, 96, 6, true).toNonIndexed();
    band.deleteAttribute('normal');
    band.deleteAttribute('uv');
    band.translate(0, height / 2 - 2, 0);
    const position = band.getAttribute('position');
    const colours = new Float32Array(position.count * 4);
    for (let i = 0; i < position.count; i++) {
      const up = Math.max(0, Math.min(1, (position.getY(i) + 2) / height));
      colours.set([near.r, near.g, near.b, alpha * (1 - up) ** 1.6], i * 4);
    }
    band.setAttribute('color', new THREE.BufferAttribute(colours, 4));
    return band;
  });
  const geometry = mergeGeometries(pieces, false) ?? new THREE.BufferGeometry();
  pieces.forEach((p) => p.dispose());
  return geometry;
}

export default defineEnvironment({
  name: 'wasteland',
  dimensions(villageRadius) {
    const { flatRadius, walkRadius } = walkableReach(villageRadius);
    const mountainInner = walkRadius + BOUNDARY_GAP;
    return { flatRadius, mountainInner, mountainOuter: mountainInner + RUIN_DEPTH, walkRadius };
  },
  terrainHeight: wastelandHeight,
  // Dead trees and scrub: nothing green.
  trees: ['bare', 'stump', 'scrub'],
  treeWeights: { bare: 2, stump: 3, scrub: 4 },
  // Smoke and dust: a dull orange-brown glow low down, few stars and dim, a sickly moon.
  sky: { horizon: 0x4a2c18, zenith: 0x09080b, starBrightness: 0.35, moonTint: 0xd9c47e },
  // A warm, dusty fill and a sallow moon low from the far side, so that the ruins stand dark against
  // the glow but the village still reads in a headset.
  lighting: { sky: 0xb8a088, ground: 0x4c3624, skyIntensity: 1.9, moon: 0xe6cc98, moonIntensity: 1.35, direction: [90, 75, -70] },
  build({ dims, village, heightAt }) {
    const group = new THREE.Group();
    group.name = 'environment-wasteland';

    // Cracked earth everywhere, ochre and grey-brown by turns, paler where sand has drifted.
    const size = (dims.mountainOuter + 60) * 2;
    const earth = repeatingTexture(512, (ctx) => paintCrackedEarth(ctx, 512), size / EARTH_TILE);
    const groundGeometry = buildGroundGeometry(dims, 200, {
      size,
      heightAt,
      tint: (x, z) => 0.7 + fbm(x * 0.02, z * 0.02, 3, SEED + 3) * 0.3 + (fbm(x * 0.09, z * 0.09, 2, SEED + 4) - 0.5) * 0.12,
    });
    const position = groundGeometry.getAttribute('position');
    const colour = groundGeometry.getAttribute('color');
    for (let i = 0; i < colour.count; i++) {
      const x = position.getX(i);
      const z = position.getZ(i);
      // Toward grey-brown here, toward rust-ochre there; sand blown pale over the drifts.
      const grey = fbm(x * 0.012 + 70, z * 0.012 + 70, 2, SEED + 6);
      const sand = Math.min(1, driftAt(x, z, dims) * 2.2);
      const tint = colour.getX(i) * (1 + sand * 0.25);
      colour.setXYZ(i, tint * (1.04 - grey * 0.1 + sand * 0.06), tint * (0.98 - grey * 0.04), tint * (0.88 + grey * 0.1 - sand * 0.04));
    }
    const ground = new THREE.Mesh(groundGeometry, new THREE.MeshLambertMaterial({ map: earth, vertexColors: true }));
    ground.name = 'ground';
    group.add(ground);

    // The ruins, and everything strewn about.
    const ruins = planRuins(dims);
    const wreckage: THREE.BufferGeometry[] = [];
    const built = buildRuins(ruins, heightAt, wreckage);
    const facadeTexture = canvasOf(1024, 1024, (ctx) => paintRuinFacade(ctx, 1024, FACADE));
    facadeTexture.wrapS = facadeTexture.wrapT = THREE.RepeatWrapping;
    const walls = new THREE.Mesh(built.walls, new THREE.MeshLambertMaterial({ map: facadeTexture, vertexColors: true, side: THREE.DoubleSide }));
    walls.name = 'ruins';
    const rebar = new THREE.Mesh(built.rebar, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    rebar.name = 'rebar';
    group.add(walls, rebar);

    const rng = mulberry32(SEED + 7);
    const colliders: Collider[] = [];
    const footprints: Collider[] = ruins.map(({ x, z, halfWidth, halfDepth, rotationY }) => ({ x, z, halfWidth, halfDepth, rotationY }));
    const concrete = new THREE.Color(0x8c857a);
    const rustColours = [0x6e3c20, 0x7a4a2a, 0x5a3424, 0x6a5a48];
    const rustOf = () => new THREE.Color(rustColours[Math.floor(rng() * rustColours.length)]);
    const inner = dims.flatRadius + 1;
    const outer = dims.mountainInner + 90;
    const spot = (from: number, to: number) => {
      const angle = rng() * Math.PI * 2;
      const r = Math.sqrt(from * from + rng() * (to * to - from * from));
      return { angle, r, x: Math.cos(angle) * r, z: Math.sin(angle) * r };
    };
    const blocked = (x: number, z: number, room: number) => {
      const at = { x, z };
      return footprints.some((box) => pushOutOfBox(at, room, box) !== at);
    };

    // Landmarks: a water tower leaning, one pylon standing crooked, one fallen, one far off.
    const marks = landmarksOf(dims);
    const towerYaw = rng() * Math.PI;
    wreckage.push(...stand(waterTower(), 0x6a4630, marks.waterTower.x, heightAt(marks.waterTower.x, marks.waterTower.z), marks.waterTower.z, towerYaw, 0.16));
    wreckage.push(...stand(pylonLattice(26), 0x4e4a46, marks.pylon.x, heightAt(marks.pylon.x, marks.pylon.z), marks.pylon.z, rng() * Math.PI, -0.22));
    wreckage.push(...stand(pylonLattice(26), 0x4e4a46, marks.fallenPylon.x, heightAt(marks.fallenPylon.x, marks.fallenPylon.z) + 2, marks.fallenPylon.z, rng() * Math.PI, 1.42));
    wreckage.push(...stand(pylonLattice(30), 0x3e3a38, marks.farPylon.x, heightAt(marks.farPylon.x, marks.farPylon.z), marks.farPylon.z, rng() * Math.PI, 0.08));
    for (const mark of Object.values(marks)) footprints.push({ x: mark.x, z: mark.z, halfWidth: 3, halfDepth: 3, rotationY: 0 });

    // Rubble: lumps of concrete, out from the village's edge into the ruins.
    for (let i = 0; i < RUBBLE; i++) {
      const { angle, r, x, z } = spot(inner, outer);
      const size = 0.3 + rng() ** 2 * (r > dims.walkRadius ? 2.6 : 1);
      if (!clearOfLimit(r, size * 1.4, dims)) continue;
      wreckage.push(lump(rng, x, heightAt(x, z), z, size, size > 1.4 ? 1 : 0, concrete));
      if (r < dims.walkRadius && size > 0.5) colliders.push({ x, z, halfWidth: size * 1.1, halfDepth: size * 1.1, rotationY: angle });
    }
    // Slabs of fallen wall, leaning, and girders.
    for (let i = 0; i < SLABS; i++) {
      const { r, x, z } = spot(dims.walkRadius + 3, outer);
      if (!clearOfLimit(r, 3, dims)) continue;
      const slab = new THREE.BoxGeometry(2 + rng() * 3, 0.25, 1.5 + rng() * 2);
      slab.rotateX(0.3 + rng() * 0.6);
      slab.rotateY(rng() * Math.PI * 2);
      slab.translate(x, heightAt(x, z) + 0.4, z);
      wreckage.push(piece(slab, concrete.clone().multiplyScalar(0.85 + rng() * 0.3)));
    }
    for (let i = 0; i < GIRDERS; i++) {
      const { r, x, z } = spot(dims.walkRadius + 3, outer);
      const length = 3 + rng() * 5;
      if (!clearOfLimit(r, length / 2, dims)) continue;
      const turn = rng() * Math.PI * 2;
      const y = heightAt(x, z);
      const lift = rng() * length * 0.5;
      wreckage.push(piece(beam([x, y - 0.2, z], [x + Math.cos(turn) * length, y + lift, z + Math.sin(turn) * length], 0.28), rustOf()));
    }
    // Car wrecks, beyond the walk.
    for (let tries = 0, made = 0; made < WRECKS && tries < WRECKS * 6; tries++) {
      const { angle, r, x, z } = spot(dims.walkRadius + 3, dims.mountainInner + 70);
      if (!clearOfLimit(r, 2.4, dims) || blocked(x, z, 2.6)) continue;
      const yaw = angle + Math.PI / 2 + (rng() - 0.5) * 1.6;
      wreckage.push(...wreck(rng, x, heightAt(x, z), z, yaw));
      footprints.push({ x, z, halfWidth: 2.1, halfDepth: 0.9, rotationY: yaw });
      made++;
    }
    // Drums and tyres, lying about or standing, out from the village and among the ruins.
    for (let i = 0; i < DRUMS; i++) {
      const { r, x, z } = spot(inner, dims.mountainInner + 40);
      if (!clearOfLimit(r, 0.6, dims) || blocked(x, z, 0.5)) continue;
      const drum = new THREE.CylinderGeometry(DRUM_RADIUS, DRUM_RADIUS, DRUM_HEIGHT, 9);
      const toppled = rng() < 0.5;
      if (toppled) drum.rotateZ(Math.PI / 2);
      drum.rotateY(rng() * Math.PI * 2);
      drum.translate(x, heightAt(x, z) + (toppled ? DRUM_RADIUS - 0.04 : DRUM_HEIGHT / 2 - 0.04), z);
      wreckage.push(piece(drum, rustOf()));
      if (r < dims.walkRadius) colliders.push({ x, z, halfWidth: 0.45, halfDepth: 0.45, rotationY: 0 });
    }
    const tyre = (x: number, z: number, stack: number) => {
      for (let s = 0; s < stack; s++) {
        const ring = new THREE.TorusGeometry(0.34, 0.13, 5, 10);
        ring.rotateX(Math.PI / 2 + (stack === 1 ? (rng() - 0.5) * 0.5 : 0));
        ring.translate(x + (rng() - 0.5) * 0.08, heightAt(x, z) + 0.1 + s * 0.25, z + (rng() - 0.5) * 0.08);
        wreckage.push(piece(ring, 0x1e1c1a));
      }
    };
    for (let i = 0; i < TYRES; i++) {
      const { r, x, z } = spot(inner, dims.mountainInner + 40);
      if (!clearOfLimit(r, 0.5, dims) || blocked(x, z, 0.5)) continue;
      tyre(x, z, rng() < 0.2 ? 2 + Math.floor(rng() * 3) : 1);
    }
    // Litter among the cabins themselves: a tyre, a lump of concrete, kept off the paths.
    for (let i = 0, tries = 0; i < VILLAGE_LITTER && tries < VILLAGE_LITTER * 8; tries++) {
      const { x, z } = spot(6, dims.flatRadius);
      if (!clearOfVillage(village, x, z, 0.3)) continue;
      if (rng() < 0.4) tyre(x, z, 1);
      else wreckage.push(lump(rng, x, heightAt(x, z), z, 0.15 + rng() * 0.25, 0, concrete));
      i++;
    }

    // Fires in drums: the drums themselves with the rest, and flames, glow and halo of their own.
    const fires = placeFires(dims, village, footprints, heightAt);
    for (const [i, fire] of fires.entries()) {
      const drum = new THREE.CylinderGeometry(DRUM_RADIUS * fire.size, DRUM_RADIUS * fire.size * 0.95, DRUM_HEIGHT * fire.size, 10);
      drum.translate(fire.x, fire.y + (DRUM_HEIGHT * fire.size) / 2 - 0.04, fire.z);
      wreckage.push(piece(drum, rustColours[i % rustColours.length]));
      if (Math.hypot(fire.x, fire.z) < dims.walkRadius) colliders.push({ x: fire.x, z: fire.z, halfWidth: 0.42, halfDepth: 0.42, rotationY: 0 });
    }

    const debris = mergeGeometries(wreckage, false) ?? new THREE.BufferGeometry();
    wreckage.forEach((part) => part.dispose());
    debris.computeVertexNormals();
    const wreckageMesh = new THREE.Mesh(debris, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }));
    wreckageMesh.name = 'wreckage';
    group.add(wreckageMesh);

    const outerFlame = new THREE.ConeGeometry(0.26, 0.75, 8);
    outerFlame.translate(0, 0.375, 0);
    const innerFlame = new THREE.ConeGeometry(0.15, 0.45, 7);
    innerFlame.translate(0, 0.225, 0);
    const flames = new THREE.InstancedMesh(outerFlame, new THREE.MeshBasicMaterial({ color: 0xff6a14, toneMapped: false }), fires.length);
    flames.name = 'fire-flames';
    const cores = new THREE.InstancedMesh(innerFlame, new THREE.MeshBasicMaterial({ color: 0xffd27a, toneMapped: false }), fires.length);
    cores.name = 'fire-cores';
    group.add(flames, cores);

    const glow = canvasOf(128, 128, (ctx) => paintGlow(ctx, 128));
    const pools: THREE.BufferGeometry[] = [];
    const halos: THREE.BufferGeometry[] = [];
    for (const fire of fires) {
      // Laid over the ground round it, which may not be level.
      const pool = new THREE.PlaneGeometry(GLOW_POOL * fire.size, GLOW_POOL * fire.size, 6, 6);
      pool.rotateX(-Math.PI / 2);
      pool.translate(fire.x, 0, fire.z);
      const corners = pool.getAttribute('position');
      for (let i = 0; i < corners.count; i++) corners.setY(i, heightAt(corners.getX(i), corners.getZ(i)) + 0.06);
      pools.push(pool.toNonIndexed());
      pool.dispose();
      // Two crossed upright quads, so the glow round the flames shows from any side.
      for (const turn of [0, Math.PI / 2]) {
        const halo = new THREE.PlaneGeometry(HALO * fire.size, HALO * fire.size);
        halo.rotateY(turn);
        halo.translate(fire.x, fire.y + DRUM_HEIGHT * fire.size + 0.35, fire.z);
        halos.push(halo.toNonIndexed());
        halo.dispose();
      }
    }
    const merged = (parts: THREE.BufferGeometry[]) => {
      const geometry = mergeGeometries(parts, false) ?? new THREE.BufferGeometry();
      parts.forEach((part) => part.dispose());
      return geometry;
    };
    const poolMaterial = overlay(new THREE.MeshBasicMaterial({ map: glow, color: 0xff8a3a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }), 3);
    const firelight = new THREE.Mesh(merged(pools), poolMaterial);
    firelight.name = 'fire-light';
    const haloMaterial = new THREE.MeshBasicMaterial({ map: glow, color: 0xff7a26, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const fireHalo = new THREE.Mesh(merged(halos), haloMaterial);
    fireHalo.name = 'fire-halo';
    group.add(firelight, fireHalo);

    // The ruined skyline far off, and the haze in front of everything out there.
    const skylineHeight = 80;
    const skylineTexture = canvasOf(2048, 256, (ctx) => paintRuinedSkyline(ctx, 2048, 256, mulberry32(SEED + 8)));
    skylineTexture.wrapS = THREE.RepeatWrapping;
    skylineTexture.repeat.set(5, 1);
    const skyline = new THREE.Mesh(
      new THREE.CylinderGeometry(dims.mountainOuter, dims.mountainOuter, skylineHeight, 96, 1, true),
      new THREE.MeshBasicMaterial({ map: skylineTexture, side: THREE.BackSide, alphaTest: 0.5 }),
    );
    skyline.position.y = skylineHeight / 2 - 1;
    skyline.name = 'skyline';
    const haze = new THREE.Mesh(hazeGeometry(dims), new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
    haze.name = 'haze';
    haze.renderOrder = 1;
    group.add(skyline, haze);

    // Broken tarmac for paths, and a patch of it in the clearing.
    const tarmac = repeatingTexture(256, (ctx) => paintBrokenTarmac(ctx, 256), 1);
    const pathMaterial = overlay(new THREE.MeshLambertMaterial({ map: tarmac, color: 0xd8d0c4 }), 2);
    const patchGeometry = new THREE.CircleGeometry(3.3, 32);
    scaleUvs(patchGeometry, 3);
    const clearing = new THREE.Mesh(patchGeometry, pathMaterial);
    clearing.rotation.x = -Math.PI / 2;
    clearing.position.y = 0.02;
    clearing.name = 'clearing';
    group.add(clearing);

    const matrix = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const at = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const place = (seconds: number) => {
      fires.forEach((fire, i) => {
        const t = seconds * 9 + i * 2.3;
        const width = fire.size * (1 + 0.14 * Math.sin(t * 1.7 + 1));
        const height = fire.size * (1 + 0.25 * Math.sin(t) + 0.14 * Math.sin(t * 2.3 + 2));
        at.set(fire.x, fire.y + DRUM_HEIGHT * fire.size - 0.08, fire.z);
        turn.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, t * 0.05);
        matrix.compose(at, turn, scale.set(width, height, width));
        flames.setMatrixAt(i, matrix);
        matrix.compose(at, turn, scale.set(width * 0.95, height * (1 + 0.15 * Math.sin(t * 3.1)), width * 0.95));
        cores.setMatrixAt(i, matrix);
      });
      flames.instanceMatrix.needsUpdate = true;
      cores.instanceMatrix.needsUpdate = true;
    };
    place(0);

    return {
      group,
      pathMaterial,
      colliders,
      footprints,
      tick(seconds) {
        place(seconds);
        haloMaterial.opacity = 0.8 + 0.12 * Math.sin(seconds * 7.3) + 0.08 * Math.sin(seconds * 13.1);
        poolMaterial.opacity = 0.85 + 0.1 * Math.sin(seconds * 6.1 + 1);
      },
      dispose() {
        flames.dispose();
        cores.dispose();
      },
    };
  },
});
