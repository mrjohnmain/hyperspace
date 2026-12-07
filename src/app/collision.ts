/** Top-down collision: the player is a circle, buildings are rotated boxes. */

export interface Collider {
  x: number;
  z: number;
  halfWidth: number;
  halfDepth: number;
  rotationY: number;
}

export interface Point {
  x: number;
  z: number;
}

/** Pushes a circle out of a rotated box, so the player slides along walls. */
export function pushOutOfBox(p: Point, radius: number, box: Collider): Point {
  const cos = Math.cos(box.rotationY);
  const sin = Math.sin(box.rotationY);
  const dx = p.x - box.x;
  const dz = p.z - box.z;
  // World to box space (inverse of a rotation about y).
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;
  const cx = Math.max(-box.halfWidth, Math.min(box.halfWidth, lx));
  const cz = Math.max(-box.halfDepth, Math.min(box.halfDepth, lz));
  let ox = lx - cx;
  let oz = lz - cz;
  let distance = Math.hypot(ox, oz);
  if (distance >= radius) return p;

  let rx: number;
  let rz: number;
  if (distance === 0) {
    // Centre is inside the box: leave by the nearest face.
    const toX = box.halfWidth - Math.abs(lx);
    const toZ = box.halfDepth - Math.abs(lz);
    if (toX < toZ) {
      rx = Math.sign(lx || 1) * (box.halfWidth + radius);
      rz = lz;
    } else {
      rx = lx;
      rz = Math.sign(lz || 1) * (box.halfDepth + radius);
    }
  } else {
    ox /= distance;
    oz /= distance;
    distance = radius;
    rx = cx + ox * distance;
    rz = cz + oz * distance;
  }
  // Box space back to world.
  return { x: box.x + rx * cos + rz * sin, z: box.z - rx * sin + rz * cos };
}

export function collideAll(p: Point, radius: number, boxes: Collider[]): Point {
  return boxes.reduce((point, box) => pushOutOfBox(point, radius, box), p);
}

export function clampToDisc(p: Point, radius: number): Point {
  const r = Math.hypot(p.x, p.z);
  if (r <= radius) return p;
  return { x: (p.x / r) * radius, z: (p.z / r) * radius };
}

export function clampToRect(p: Point, halfWidth: number, halfLength: number): Point {
  return {
    x: Math.max(-halfWidth, Math.min(halfWidth, p.x)),
    z: Math.max(-halfLength, Math.min(halfLength, p.z)),
  };
}
