/**
 * Putting a creature together: its pieces coloured from its palette and merged into a mesh for its
 * lit colours and one for its glowing ones, and each moving part likewise, hung from its pivot.
 * Every creature shares the two materials, its colours being in its vertices.
 */
import * as THREE from 'three';
import { assembleModel, type ModelBuilder, type Vec3 } from '../lowPoly';
import type { CreatureAdapter, CreatureBuilder } from './contract';

export interface CreatureMaterials {
  lit: THREE.Material;
  glow: THREE.Material;
}

export function createCreatureMaterials(): CreatureMaterials {
  return {
    // Seen from both sides, for wings and fins made of a single face. Flat shaded, as the trees are.
    lit: new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }),
    glow: new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  };
}

type Key = keyof CreatureMaterials;

/** A flat polygon, as a fan of triangles from its first point. */
function plateGeometry(points: readonly Vec3[]): THREE.BufferGeometry {
  const positions: number[] = [];
  for (let i = 1; i < points.length - 1; i++) positions.push(...points[0], ...points[i], ...points[i + 1]);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((positions.length / 3) * 2).fill(0), 2));
  geometry.computeVertexNormals();
  return geometry;
}

/** Paints every vertex of a piece one colour, in the working colour space. */
function paint(geometry: THREE.BufferGeometry, color: THREE.Color): void {
  const count = geometry.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) colors.set([color.r, color.g, color.b], i * 3);
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
}

/**
 * Builds a creature (or one of its parts) with `build`. The shared builder's shapes all hand their
 * pieces to `add`, so a builder made over it with its own `add` colours each piece by name before
 * it's merged: lit colours into one mesh, glowing ones into another.
 */
function assemble(adapter: CreatureAdapter, build: (creature: CreatureBuilder) => void, seed: number, materials: CreatureMaterials, colors: Map<string, THREE.Color>, name: string): THREE.Group {
  const parts: THREE.Group[] = [];
  const group = assembleModel<Key>(
    (inner: ModelBuilder<Key>) => {
      const creature = Object.create(inner) as CreatureBuilder;
      creature.add = (geometry: THREE.BufferGeometry, color: string) => {
        const tint = colors.get(color);
        if (!tint) throw new Error(`The ${adapter.style} has no colour called "${color}".`);
        paint(geometry, tint);
        inner.add(geometry, adapter.glow?.includes(color) ? 'glow' : 'lit');
      };
      creature.ball = (at, [rx, ry, rz], color, detail = 1) => {
        const geometry = new THREE.IcosahedronGeometry(1, detail);
        geometry.scale(rx, ry, rz);
        geometry.translate(...at);
        creature.add(geometry, color);
      };
      creature.box = (at, [w, h, d], color, yaw = 0) => {
        const geometry = new THREE.BoxGeometry(w, h, d);
        if (yaw) geometry.rotateY(yaw);
        geometry.translate(...at);
        creature.add(geometry, color);
      };
      creature.plate = (points, color) => creature.add(plateGeometry(points), color);
      creature.part = (pivot, motion, make) => {
        const part = assemble(adapter, make, seed + parts.length + 1, materials, colors, `${name}-part`);
        part.position.set(...pivot);
        part.userData.motion = motion;
        parts.push(part);
      };
      build(creature);
    },
    seed,
    materials,
    name,
  );
  for (const part of parts) group.add(part);
  return group;
}

/** Makes a creature of a style at full size, facing +z: one of each style is made, and copied. */
export function assembleCreature(adapter: CreatureAdapter, seed: number, materials: CreatureMaterials): THREE.Group {
  const colors = new Map(Object.entries(adapter.colors).map(([name, hex]) => [name, new THREE.Color(hex)]));
  const model = assemble(adapter, (creature) => adapter.build(creature), seed, materials, colors, `creature-${adapter.style}`);
  model.name = `creature-${adapter.style}`;
  return model;
}
