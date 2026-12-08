/**
 * Puts low-poly models together from simple pieces (limbs, clumps, cones, fronds, turned shapes),
 * then merges the pieces into one mesh per material, so that however many pieces a model has it
 * costs only a draw call or two. Trees and room decorations are both made this way.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32 } from '../util/random';

/** A point in the model's own space: x and z across, y up from its foot. */
export type Vec3 = readonly [number, number, number];

/** The pieces a model can be made of. `K` names its materials. */
export interface ModelBuilder<K extends string> {
  /** Randomness for this one model, the same every time it's built. */
  rng(): number;
  /** A round limb tapering from one point to another: a trunk, a branch, a stem, a pole. */
  limb(from: Vec3, to: Vec3, radius: number, material: K, taper?: number): void;
  /** A rounded clump, flattened by `squash` (1 is round), a little irregular. */
  clump(at: Vec3, radius: number, material: K, squash?: number): void;
  /** A cone standing on its base at `at`. */
  cone(at: Vec3, radius: number, height: number, material: K): void;
  /**
   * A long leaf arching out from `from`: it sets off at `rise` radians above level, heading `yaw`
   * round from +z, and droops by `droop` radians along its length.
   */
  frond(from: Vec3, yaw: number, rise: number, droop: number, length: number, width: number, material: K): void;
  /** A shape turned about the upright axis, as on a potter's wheel: [radius, height] from the bottom up. */
  turned(profile: readonly (readonly [number, number])[], material: K, at?: Vec3): void;
  /** Any other geometry, in the model's space. */
  add(geometry: THREE.BufferGeometry, material: K): void;
}

const UP = new THREE.Vector3(0, 1, 0);

/** A frond as a strip of quads along an arc, narrowing to its tip. */
function frondGeometry(from: Vec3, yaw: number, rise: number, droop: number, length: number, width: number): THREE.BufferGeometry {
  const steps = 5;
  const step = length / steps;
  const across = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
  const spine: THREE.Vector3[] = [new THREE.Vector3(...from)];
  for (let i = 0; i < steps; i++) {
    const pitch = rise - (droop * (i + 0.5)) / steps;
    const heading = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    spine.push(spine[i].clone().addScaledVector(heading, step));
  }
  const halfWidth = (i: number) => (width / 2) * Math.sin(((i / steps) * 0.85 + 0.15) * Math.PI);
  const positions: number[] = [];
  for (let i = 0; i < steps; i++) {
    const [a, b] = [spine[i], spine[i + 1]];
    const [wa, wb] = [halfWidth(i), halfWidth(i + 1)];
    const al = a.clone().addScaledVector(across, -wa);
    const ar = a.clone().addScaledVector(across, wa);
    const bl = b.clone().addScaledVector(across, -wb);
    const br = b.clone().addScaledVector(across, wb);
    positions.push(...al.toArray(), ...ar.toArray(), ...br.toArray(), ...al.toArray(), ...br.toArray(), ...bl.toArray());
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((positions.length / 3) * 2).fill(0), 2));
  geometry.computeVertexNormals();
  return geometry;
}

/** Collects a tree's pieces, then merges them into one mesh per material. */
class Builder<K extends string> implements ModelBuilder<K> {
  private readonly pieces = new Map<K, THREE.BufferGeometry[]>();
  readonly rng: () => number;

  constructor(seed: number) {
    this.rng = mulberry32(seed);
  }

  add(geometry: THREE.BufferGeometry, material: K): void {
    // Merging needs every piece alike, and only some of three's shapes come indexed.
    const piece = geometry.index ? geometry.toNonIndexed() : geometry;
    if (piece !== geometry) geometry.dispose();
    const list = this.pieces.get(material) ?? [];
    list.push(piece);
    this.pieces.set(material, list);
  }

  limb(from: Vec3, to: Vec3, radius: number, material: K, taper = 0.7): void {
    const start = new THREE.Vector3(...from);
    const direction = new THREE.Vector3(...to).sub(start);
    const length = direction.length();
    if (length === 0) return;
    const geometry = new THREE.CylinderGeometry(radius * taper, radius, length, 7, 1);
    geometry.translate(0, length / 2, 0);
    geometry.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, direction.normalize()));
    geometry.translate(...from);
    this.add(geometry, material);
  }

  clump(at: Vec3, radius: number, material: K, squash = 1): void {
    const geometry = new THREE.IcosahedronGeometry(radius, 1);
    geometry.scale(1, squash, 1);
    // A little irregular, so that no two clumps match.
    const position = geometry.getAttribute('position');
    const jitter = new Map<string, number>();
    for (let i = 0; i < position.count; i++) {
      const key = `${position.getX(i).toFixed(3)},${position.getY(i).toFixed(3)},${position.getZ(i).toFixed(3)}`;
      if (!jitter.has(key)) jitter.set(key, 0.85 + this.rng() * 0.3);
      const k = jitter.get(key)!;
      position.setXYZ(i, position.getX(i) * k, position.getY(i) * k, position.getZ(i) * k);
    }
    geometry.computeVertexNormals();
    geometry.translate(...at);
    this.add(geometry, material);
  }

  cone(at: Vec3, radius: number, height: number, material: K): void {
    const geometry = new THREE.ConeGeometry(radius, height, 8, 1);
    // Turned about its own axis, before it's moved into place.
    geometry.rotateY(this.rng() * Math.PI);
    geometry.translate(at[0], at[1] + height / 2, at[2]);
    this.add(geometry, material);
  }

  frond(from: Vec3, yaw: number, rise: number, droop: number, length: number, width: number, material: K): void {
    this.add(frondGeometry(from, yaw, rise, droop, length, width), material);
  }

  turned(profile: readonly (readonly [number, number])[], material: K, at: Vec3 = [0, 0, 0]): void {
    const geometry = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 12);
    geometry.translate(...at);
    this.add(geometry, material);
  }

  finish(materials: Record<K, THREE.Material>, name: string): THREE.Mesh[] {
    return [...this.pieces].map(([key, pieces]) => {
      const mesh = new THREE.Mesh(mergeGeometries(pieces, false) ?? new THREE.BufferGeometry(), materials[key]);
      pieces.forEach((piece) => piece.dispose());
      mesh.name = `${name}-${key}`;
      return mesh;
    });
  }
}

/** Builds a model with `build`, its look fixed by `seed`, as a group of one mesh per material used. */
export function assembleModel<K extends string>(build: (builder: ModelBuilder<K>) => void, seed: number, materials: Record<K, THREE.Material>, name: string): THREE.Group {
  const builder = new Builder<K>(seed);
  build(builder);
  const group = new THREE.Group();
  for (const mesh of builder.finish(materials, name)) group.add(mesh);
  return group;
}
