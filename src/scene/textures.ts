/** Procedural textures for the landscape. Painted onto any canvas 2D context. */
import { mulberry32 } from '../util/random';

export type Paintable = Pick<CanvasRenderingContext2D, 'fillStyle' | 'strokeStyle' | 'lineWidth' | 'fillRect' | 'beginPath' | 'moveTo' | 'lineTo' | 'stroke'>;

/** Dense overlapping grass blades over a dark earth base. */
export function paintGrass(ctx: Paintable, size: number, seed = 1, blades = 9000): void {
  const rng = mulberry32(seed);
  ctx.fillStyle = '#2c4a22';
  ctx.fillRect(0, 0, size, size);
  ctx.lineWidth = 1.4;
  for (let i = 0; i < blades; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const lean = (rng() - 0.5) * 7;
    const length = 5 + rng() * 9;
    const g = 80 + Math.floor(rng() * 80);
    const r = 30 + Math.floor(rng() * 45);
    ctx.strokeStyle = `rgb(${r} ${g} ${Math.floor(25 + rng() * 25)})`;
    // Blades drawn wrapping at the edges keep the tile seamless.
    for (const [ox, oy] of [[0, 0], [size, 0], [-size, 0], [0, size], [0, -size]]) {
      if (ox === 0 && oy === 0 ? false : x + ox < -12 || x + ox > size + 12 || y + oy < -16 || y + oy > size + 16) continue;
      ctx.beginPath();
      ctx.moveTo(x + ox, y + oy);
      ctx.lineTo(x + ox + lean, y + oy - length);
      ctx.stroke();
    }
  }
}

/** Packed earth with scattered pebbles. */
export function paintDirt(ctx: Paintable, size: number, seed = 2): void {
  const rng = mulberry32(seed);
  ctx.fillStyle = '#6d5a42';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 1800; i++) {
    const shade = 70 + Math.floor(rng() * 70);
    ctx.fillStyle = `rgb(${shade + 25} ${shade + 8} ${shade - 12})`;
    const s = 1 + rng() * 3;
    ctx.fillRect(rng() * size, rng() * size, s, s);
  }
}

/** Horizontal timber cladding, in greyscale so it can be tinted with a site's colour. */
export function paintPlanks(ctx: Paintable, size: number, seed = 3, planks = 8): void {
  const rng = mulberry32(seed);
  const plankHeight = size / planks;
  for (let row = 0; row < planks; row++) {
    const base = 190 + Math.floor(rng() * 50);
    ctx.fillStyle = `rgb(${base} ${base} ${base})`;
    ctx.fillRect(0, row * plankHeight, size, plankHeight);
    ctx.lineWidth = 1;
    for (let grain = 0; grain < 14; grain++) {
      const y = row * plankHeight + rng() * plankHeight;
      const g = base - 15 - Math.floor(rng() * 30);
      ctx.strokeStyle = `rgb(${g} ${g} ${g})`;
      ctx.beginPath();
      ctx.moveTo(rng() * size * 0.5, y);
      ctx.lineTo(size * 0.5 + rng() * size * 0.5, y + rng() * 2);
      ctx.stroke();
    }
    ctx.fillStyle = 'rgb(60 60 60)';
    ctx.fillRect(0, row * plankHeight, size, Math.max(1, size / 200));
  }
}
