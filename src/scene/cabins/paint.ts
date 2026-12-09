/**
 * Painters for the cabins' outsides: wall finishes, roof finishes and the warm glow behind the
 * windows. Each paints a seamless square tile onto any canvas 2D context, using nothing beyond
 * rectangles, paths, arcs and gradients. Most are painted pale and neutral, so that one tile serves
 * several cabins tinted differently by their material's colour; those whose colours can't be had
 * by tinting (brick and its mortar, thatch, turf, verdigris) are painted in their own.
 */
import { mulberry32, type Rng } from '../../util/random';

export type Sketch = Pick<
  CanvasRenderingContext2D,
  'fillStyle' | 'strokeStyle' | 'lineWidth' | 'globalAlpha' | 'fillRect' | 'beginPath' | 'moveTo' | 'lineTo' | 'closePath' | 'stroke' | 'fill' | 'arc' | 'createLinearGradient' | 'createRadialGradient'
>;

type RGB = readonly [number, number, number];

const rgb = ([r, g, b]: RGB, alpha = 1): string => (alpha >= 1 ? `rgb(${Math.round(r)} ${Math.round(g)} ${Math.round(b)})` : `rgba(${Math.round(r)} ${Math.round(g)} ${Math.round(b)} / ${alpha.toFixed(3)})`);
/** A colour nudged lighter or darker as a whole, by up to `amount` either way, keeping its hue. */
const vary = ([r, g, b]: RGB, rng: Rng, amount: number): RGB => {
  const k = 1 + (rng() * 2 - 1) * amount;
  return [Math.min(255, r * k), Math.min(255, g * k), Math.min(255, b * k)];
};
const scale = ([r, g, b]: RGB, k: number): RGB => [Math.min(255, r * k), Math.min(255, g * k), Math.min(255, b * k)];

/** A rectangle drawn again across each edge it crosses, so the tile stays seamless. */
function wrapRect(ctx: Sketch, x: number, y: number, w: number, h: number, size: number): void {
  for (const dx of [0, -size, size]) {
    for (const dy of [0, -size, size]) {
      if (x + dx + w <= 0 || y + dy + h <= 0 || x + dx >= size || y + dy >= size) continue;
      ctx.fillRect(x + dx, y + dy, w, h);
    }
  }
}

/** A closed polygon, drawn again across the tile's edges. */
function wrapPolygon(ctx: Sketch, points: readonly (readonly [number, number])[], size: number, stroke = false): void {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  for (const dx of [0, -size, size]) {
    for (const dy of [0, -size, size]) {
      if (maxX + dx < 0 || maxY + dy < 0 || minX + dx > size || minY + dy > size) continue;
      ctx.beginPath();
      points.forEach(([x, y], i) => (i ? ctx.lineTo(x + dx, y + dy) : ctx.moveTo(x + dx, y + dy)));
      ctx.closePath();
      ctx.fill();
      if (stroke) ctx.stroke();
    }
  }
}

function wrapDisc(ctx: Sketch, x: number, y: number, radius: number, size: number): void {
  for (const dx of [0, -size, size]) {
    for (const dy of [0, -size, size]) {
      if (x + dx + radius < 0 || x + dx - radius > size || y + dy + radius < 0 || y + dy - radius > size) continue;
      ctx.beginPath();
      ctx.arc(x + dx, y + dy, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/** Soft blotches of lighter and darker over the whole tile: weathering, damp, sun. */
function mottle(ctx: Sketch, size: number, rng: Rng, count: number, strength: number): void {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = rng() < 0.5 ? `rgba(0 0 0 / ${(rng() * strength).toFixed(3)})` : `rgba(255 255 255 / ${(rng() * strength).toFixed(3)})`;
    wrapDisc(ctx, rng() * size, rng() * size, size * (0.03 + rng() * 0.12), size);
  }
}

function speckle(ctx: Sketch, size: number, rng: Rng, count: number, base: RGB, amount: number, dot = 1.5): void {
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = rgb(vary(base, rng, amount));
    ctx.fillRect(rng() * size, rng() * size, dot, dot);
  }
}

// ---- Walls ----------------------------------------------------------------------------------

/** Round logs laid in courses, light along their middles and shadowed where they meet. */
export function paintLogs(ctx: Sketch, size: number, seed = 21, courses = 7): void {
  const rng = mulberry32(seed);
  const h = size / courses;
  for (let row = 0; row < courses; row++) {
    const y = row * h;
    const base = vary([212, 204, 192], rng, 0.06);
    const gradient = ctx.createLinearGradient(0, y, 0, y + h);
    gradient.addColorStop(0, rgb(scale(base, 0.55)));
    gradient.addColorStop(0.35, rgb(scale(base, 1.05)));
    gradient.addColorStop(0.7, rgb(base));
    gradient.addColorStop(1, rgb(scale(base, 0.5)));
    ctx.fillStyle = gradient;
    ctx.fillRect(0, y, size, h);
    ctx.lineWidth = 1;
    for (let grain = 0; grain < 10; grain++) {
      const gy = y + h * (0.2 + rng() * 0.6);
      ctx.strokeStyle = rgb(scale(base, 0.75 + rng() * 0.1), 0.6);
      const x0 = rng() * size;
      ctx.beginPath();
      ctx.moveTo(x0, gy);
      ctx.lineTo(x0 + size * (0.2 + rng() * 0.4), gy + (rng() - 0.5) * 2);
      ctx.stroke();
    }
    // Knots.
    for (let k = 0; k < 2; k++) {
      ctx.fillStyle = rgb(scale(base, 0.6), 0.7);
      wrapDisc(ctx, rng() * size, y + h * (0.35 + rng() * 0.3), 1.5 + rng() * 2, size);
    }
    // Chinking between the logs.
    ctx.fillStyle = rgb([222, 214, 196]);
    ctx.fillRect(0, y + h - 2, size, 2);
  }
}

/** Vertical boards with battens over their joints: barns, sheds and painted cottages. */
export function paintBoards(ctx: Sketch, size: number, seed = 22, boards = 6): void {
  const rng = mulberry32(seed);
  const w = size / boards;
  for (let i = 0; i < boards; i++) {
    const base = vary([226, 222, 216], rng, 0.05);
    ctx.fillStyle = rgb(base);
    ctx.fillRect(i * w, 0, w, size);
    ctx.lineWidth = 1;
    for (let grain = 0; grain < 8; grain++) {
      const x = i * w + rng() * w;
      ctx.strokeStyle = rgb(scale(base, 0.88), 0.7);
      ctx.beginPath();
      ctx.moveTo(x, rng() * size * 0.5);
      ctx.lineTo(x + (rng() - 0.5) * 2, size * 0.5 + rng() * size * 0.5);
      ctx.stroke();
    }
    // The batten over the joint: lit on one side, its shadow on the other.
    const bx = i * w - w * 0.09;
    ctx.fillStyle = rgb(scale(base, 1.06));
    wrapRect(ctx, bx, 0, w * 0.18, size, size);
    ctx.fillStyle = 'rgba(0 0 0 / 0.35)';
    wrapRect(ctx, bx + w * 0.18, 0, 2, size, size);
    ctx.fillStyle = 'rgba(255 255 255 / 0.35)';
    wrapRect(ctx, bx, 0, 1, size, size);
  }
  mottle(ctx, size, rng, 16, 0.05);
}

/** Fieldstone: rough stones of all sizes, set in mortar. */
export function paintRubble(ctx: Sketch, size: number, seed = 23): void {
  const rng = mulberry32(seed);
  ctx.fillStyle = rgb([150, 144, 134]);
  ctx.fillRect(0, 0, size, size);
  speckle(ctx, size, rng, size * 6, [150, 144, 134], 0.15);
  const rows = 7;
  const rowH = size / rows;
  for (let row = 0; row < rows; row++) {
    let x = rng() * rowH;
    const startX = x;
    while (x < startX + size - rowH * 0.4) {
      const w = rowH * (0.8 + rng() * 1.1);
      const cx = x + w / 2;
      const cy = row * rowH + rowH / 2 + (rng() - 0.5) * rowH * 0.2;
      const rx = w / 2 - 2;
      const ry = rowH / 2 - 2 + (rng() - 0.5) * 3;
      const points: [number, number][] = [];
      const corners = 7 + Math.floor(rng() * 3);
      for (let c = 0; c < corners; c++) {
        const a = (c / corners) * Math.PI * 2 + rng() * 0.3;
        const r = 0.82 + rng() * 0.18;
        points.push([cx + Math.cos(a) * rx * r, cy + Math.sin(a) * ry * r]);
      }
      const warm = rng();
      const base = vary(warm < 0.35 ? [196, 186, 168] : warm < 0.7 ? [178, 178, 174] : [204, 198, 186], rng, 0.12);
      ctx.fillStyle = rgb(base);
      wrapPolygon(ctx, points, size);
      // Lit from above, shadowed below.
      ctx.fillStyle = rgb(scale(base, 1.12), 0.6);
      wrapPolygon(ctx, points.filter((p) => p[1] <= cy).concat([[cx, cy]]), size);
      ctx.fillStyle = 'rgba(0 0 0 / 0.16)';
      wrapPolygon(ctx, points.filter((p) => p[1] > cy + ry * 0.3).concat([[cx, cy + ry * 0.3]]), size);
      x += w;
    }
  }
}

/** Dressed stone: squared blocks in level courses, with fine joints. */
export function paintAshlar(ctx: Sketch, size: number, seed = 24, courses = 6): void {
  const rng = mulberry32(seed);
  ctx.fillStyle = rgb([170, 164, 152]);
  ctx.fillRect(0, 0, size, size);
  const h = size / courses;
  for (let row = 0; row < courses; row++) {
    let x = rng() * h;
    const startX = x;
    while (x < startX + size) {
      const w = Math.min(h * (1.3 + rng() * 1.2), startX + size - x);
      const base = vary([222, 214, 198], rng, 0.07);
      ctx.fillStyle = rgb(base);
      wrapRect(ctx, x + 1.5, row * h + 1.5, w - 3, h - 3, size);
      ctx.fillStyle = 'rgba(255 255 255 / 0.18)';
      wrapRect(ctx, x + 1.5, row * h + 1.5, w - 3, 2, size);
      ctx.fillStyle = 'rgba(0 0 0 / 0.14)';
      wrapRect(ctx, x + 1.5, row * h + h - 4, w - 3, 2.5, size);
      x += w;
    }
  }
  speckle(ctx, size, rng, size * 8, [200, 192, 178], 0.12, 1.2);
  mottle(ctx, size, rng, 20, 0.05);
}

export const BRICKS = {
  red: { brick: [150, 64, 46] as RGB, mortar: [176, 166, 150] as RGB, spread: 0.16 },
  /** London stock: yellow, smudged with soot. */
  yellow: { brick: [196, 166, 108] as RGB, mortar: [168, 160, 146] as RGB, spread: 0.14 },
  /** Limewashed, the bricks showing through. */
  white: { brick: [226, 222, 210] as RGB, mortar: [240, 236, 226] as RGB, spread: 0.05 },
} as const;

/** Bricks in stretcher bond, each a little different. */
export function paintBrick(ctx: Sketch, size: number, palette: (typeof BRICKS)[keyof typeof BRICKS], seed = 25, courses = 16, perCourse = 8): void {
  const rng = mulberry32(seed);
  ctx.fillStyle = rgb(palette.mortar);
  ctx.fillRect(0, 0, size, size);
  const h = size / courses;
  const w = size / perCourse;
  for (let row = 0; row < courses; row++) {
    const offset = row % 2 ? w / 2 : 0;
    for (let i = 0; i < perCourse; i++) {
      const sooty = palette === BRICKS.yellow && rng() < 0.25 ? 0.7 : 1;
      const base = scale(vary(palette.brick, rng, palette.spread), sooty);
      ctx.fillStyle = rgb(base);
      wrapRect(ctx, i * w + offset + 1, row * h + 1, w - 2, h - 2, size);
      ctx.fillStyle = rgb(scale(base, 0.8), 0.5);
      wrapRect(ctx, i * w + offset + 1, row * h + h - 3, w - 2, 2, size);
    }
  }
  if (palette === BRICKS.white) mottle(ctx, size, rng, 30, 0.06);
  speckle(ctx, size, rng, size * 4, palette.brick, palette.spread * 1.6, 1.2);
}

/** Lime render, cob or adobe: a smooth skin, mottled and faintly cracked. */
export function paintRender(ctx: Sketch, size: number, seed = 26): void {
  const rng = mulberry32(seed);
  ctx.fillStyle = rgb([232, 226, 214]);
  ctx.fillRect(0, 0, size, size);
  mottle(ctx, size, rng, 70, 0.07);
  speckle(ctx, size, rng, size * 5, [226, 218, 204], 0.08, 1.4);
  // Straw in the mud.
  ctx.lineWidth = 1;
  for (let i = 0; i < 60; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const a = rng() * Math.PI;
    ctx.strokeStyle = 'rgba(160 140 100 / 0.35)';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + Math.cos(a) * 5, y + Math.sin(a) * 5);
    ctx.stroke();
  }
  // A few hairline cracks.
  ctx.strokeStyle = 'rgba(90 80 70 / 0.3)';
  for (let i = 0; i < 5; i++) {
    let x = rng() * size;
    let y = rng() * size;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 5; s++) {
      x += (rng() - 0.5) * 18;
      y += 4 + rng() * 10;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
}

/**
 * Half-timbering: pale render between dark oak posts, rails and braces. The tile is the wall's full
 * height, so the sill beam runs along the ground and the top plate under the eaves.
 */
export function paintHalfTimber(ctx: Sketch, size: number, seed = 27): void {
  paintRender(ctx, size, seed);
  const rng = mulberry32(seed + 1);
  const beam = size * 0.05;
  const oak = (): string => rgb(vary([62, 44, 32], rng, 0.12));
  // Top plate, middle rail, sill beam. The canvas's top is the top of the wall.
  ctx.fillStyle = oak();
  ctx.fillRect(0, 0, size, beam * 1.2);
  ctx.fillStyle = oak();
  ctx.fillRect(0, size * 0.48, size, beam);
  ctx.fillStyle = oak();
  ctx.fillRect(0, size - beam * 1.4, size, beam * 1.4);
  const posts = 2;
  const span = size / posts;
  ctx.lineWidth = beam;
  for (let p = 0; p < posts; p++) {
    ctx.fillStyle = oak();
    wrapRect(ctx, p * span - beam / 2, 0, beam, size, size);
    // A brace across the lower panel, leaning one way or the other.
    ctx.strokeStyle = oak();
    const left = p * span + beam / 2;
    const right = (p + 1) * span - beam / 2;
    const [top, bottom] = [size * 0.48 + beam, size - beam * 1.4];
    ctx.beginPath();
    if (p % 2) {
      ctx.moveTo(left, top);
      ctx.lineTo(right, bottom);
    } else {
      ctx.moveTo(right, top);
      ctx.lineTo(left, bottom);
    }
    ctx.stroke();
    // A short stud in the upper panel.
    ctx.fillStyle = oak();
    ctx.fillRect(p * span + span / 2 - beam / 2, beam * 1.2, beam, size * 0.48 - beam * 1.2);
  }
  ctx.fillStyle = 'rgba(0 0 0 / 0.12)';
  ctx.fillRect(0, beam * 1.2, size, 2);
  ctx.fillRect(0, size * 0.48 + beam, size, 2);
}

/** Sod walls: turves stacked like bricks, grass still growing from the joints. */
export function paintTurfWall(ctx: Sketch, size: number, seed = 28, courses = 8): void {
  const rng = mulberry32(seed);
  const h = size / courses;
  ctx.fillStyle = rgb([104, 86, 62]);
  ctx.fillRect(0, 0, size, size);
  for (let row = 0; row < courses; row++) {
    let x = row % 2 ? -h : 0;
    while (x < size) {
      const w = h * (1.6 + rng() * 0.8);
      const soil = vary([150, 124, 88], rng, 0.15);
      ctx.fillStyle = rgb(soil);
      wrapRect(ctx, x + 1, row * h + 2, w - 2, h - 3, size);
      x += w;
    }
    // A green fringe along the top of each course, hanging over.
    ctx.lineWidth = 1.3;
    for (let i = 0; i < size * 0.9; i++) {
      const gx = rng() * size;
      const gy = row * h + 2 + rng() * h * 0.35;
      ctx.strokeStyle = rgb(vary([120, 160, 70], rng, 0.25));
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.lineTo(gx + (rng() - 0.5) * 4, gy - 3 - rng() * 5);
      ctx.stroke();
    }
  }
  speckle(ctx, size, rng, size * 3, [160, 136, 100], 0.25, 1.5);
}

/** Riveted plates, for building where there's no timber, mud or turf to be had. */
export function paintPanels(ctx: Sketch, size: number, seed = 29): void {
  const rng = mulberry32(seed);
  const [cols, rows] = [2, 3];
  const [w, h] = [size / cols, size / rows];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const base = vary([214, 216, 218], rng, 0.05);
      const gradient = ctx.createLinearGradient(c * w, r * h, c * w + w, r * h + h);
      gradient.addColorStop(0, rgb(scale(base, 1.05)));
      gradient.addColorStop(1, rgb(scale(base, 0.88)));
      ctx.fillStyle = gradient;
      ctx.fillRect(c * w, r * h, w, h);
      ctx.fillStyle = 'rgba(40 40 46 / 0.55)';
      ctx.fillRect(c * w, r * h, w, 2);
      ctx.fillRect(c * w, r * h, 2, h);
      ctx.fillStyle = 'rgba(255 255 255 / 0.4)';
      ctx.fillRect(c * w + 2, r * h + 2, w - 2, 1);
      for (let i = 0; i < 6; i++) {
        for (const [rx, ry] of [[c * w + 7, r * h + 7 + (i * (h - 14)) / 5], [c * w + 7 + (i * (w - 14)) / 5, r * h + 7]]) {
          ctx.fillStyle = 'rgba(60 60 66 / 0.6)';
          ctx.beginPath();
          ctx.arc(rx, ry, 1.8, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
  }
  mottle(ctx, size, rng, 18, 0.05);
}

/** Bold vertical stripes, for a beach hut, tinted by its paint. */
export function paintStripes(ctx: Sketch, size: number, stripes = 8): void {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  const w = size / stripes;
  ctx.fillStyle = '#8f8f8f';
  for (let i = 0; i < stripes; i += 2) ctx.fillRect(i * w, 0, w, size);
  ctx.fillStyle = 'rgba(0 0 0 / 0.18)';
  for (let i = 0; i < stripes; i++) ctx.fillRect(i * w, 0, 1, size);
}

// ---- Roofs ----------------------------------------------------------------------------------
// The canvas's top is up the slope: each course's lower edge, the one you see, is at its bottom.

/** Split wooden shingles, staggered course over course. */
export function paintShingles(ctx: Sketch, size: number, seed = 31, courses = 10): void {
  const rng = mulberry32(seed);
  const h = size / courses;
  ctx.fillStyle = 'rgb(40 34 28)';
  ctx.fillRect(0, 0, size, size);
  for (let row = 0; row < courses; row++) {
    let x = rng() * 20;
    const startX = x;
    while (x < startX + size) {
      const w = Math.min(14 + rng() * 20, startX + size - x);
      const base = vary([214, 204, 190], rng, 0.12);
      ctx.fillStyle = rgb(base);
      wrapRect(ctx, x + 1, row * h, w - 2, h - 1, size);
      ctx.fillStyle = 'rgba(0 0 0 / 0.25)';
      wrapRect(ctx, x + 1, row * h, w - 2, h * 0.25, size);
      ctx.fillStyle = rgb(scale(base, 0.85), 0.6);
      wrapRect(ctx, x + 1 + w * 0.4, row * h + h * 0.3, 1, h * 0.6, size);
      x += w;
    }
    // The butt of the course above casts its shadow on this one.
    ctx.fillStyle = 'rgba(0 0 0 / 0.4)';
    ctx.fillRect(0, row * h, size, 2);
  }
}

/** Long straw, combed down the slope, in thick courses. */
export function paintThatch(ctx: Sketch, size: number, seed = 32, courses = 4): void {
  const rng = mulberry32(seed);
  ctx.fillStyle = rgb([150, 124, 72]);
  ctx.fillRect(0, 0, size, size);
  ctx.lineWidth = 1.2;
  const h = size / courses;
  for (let i = 0; i < size * 22; i++) {
    const x = rng() * size;
    const row = Math.floor(rng() * courses);
    const y0 = row * h + rng() * h * 0.6;
    const length = h * (0.4 + rng() * 0.6);
    const light = rng();
    ctx.strokeStyle = rgb(vary(light < 0.6 ? [196, 166, 102] : light < 0.9 ? [168, 140, 88] : [222, 198, 140], rng, 0.1));
    ctx.beginPath();
    ctx.moveTo(x, y0);
    ctx.lineTo(x + (rng() - 0.5) * 3, Math.min(row * h + h, y0 + length));
    ctx.stroke();
  }
  for (let row = 0; row < courses; row++) {
    const gradient = ctx.createLinearGradient(0, row * h, 0, row * h + h);
    gradient.addColorStop(0, 'rgba(0 0 0 / 0.35)');
    gradient.addColorStop(0.3, 'rgba(0 0 0 / 0)');
    gradient.addColorStop(0.92, 'rgba(0 0 0 / 0)');
    gradient.addColorStop(1, 'rgba(0 0 0 / 0.25)');
    ctx.fillStyle = gradient;
    ctx.fillRect(0, row * h, size, h);
  }
}

/** Slates, laid in courses with the joints broken. */
export function paintSlate(ctx: Sketch, size: number, seed = 33, courses = 12, across = 8): void {
  const rng = mulberry32(seed);
  ctx.fillStyle = rgb([28, 30, 36]);
  ctx.fillRect(0, 0, size, size);
  const h = size / courses;
  const w = size / across;
  for (let row = 0; row < courses; row++) {
    const offset = row % 2 ? w / 2 : 0;
    for (let i = 0; i < across; i++) {
      const base = vary([104, 112, 126], rng, 0.14);
      ctx.fillStyle = rgb(base);
      wrapRect(ctx, i * w + offset + 1, row * h + 1, w - 2, h - 1, size);
      ctx.fillStyle = 'rgba(255 255 255 / 0.12)';
      wrapRect(ctx, i * w + offset + 1, row * h + h - 3, w - 2, 2, size);
    }
    ctx.fillStyle = 'rgba(0 0 0 / 0.35)';
    ctx.fillRect(0, row * h, size, 2);
  }
  mottle(ctx, size, rng, 20, 0.06);
}

/** Clay pantiles: S-shaped, each column a ridge and a trough, in terracotta. */
export function paintPantiles(ctx: Sketch, size: number, seed = 34, columns = 8, courses = 7): void {
  const rng = mulberry32(seed);
  const w = size / columns;
  const h = size / courses;
  for (let row = 0; row < courses; row++) {
    for (let c = 0; c < columns; c++) {
      const base = vary([184, 92, 58], rng, 0.12);
      const gradient = ctx.createLinearGradient(c * w, 0, c * w + w, 0);
      gradient.addColorStop(0, rgb(scale(base, 0.55)));
      gradient.addColorStop(0.35, rgb(scale(base, 1.15)));
      gradient.addColorStop(0.6, rgb(base));
      gradient.addColorStop(1, rgb(scale(base, 0.45)));
      ctx.fillStyle = gradient;
      ctx.fillRect(c * w, row * h, w, h);
    }
    ctx.fillStyle = 'rgba(0 0 0 / 0.45)';
    ctx.fillRect(0, row * h, size, 3);
    ctx.fillStyle = 'rgba(255 230 200 / 0.12)';
    ctx.fillRect(0, row * h + h - 2, size, 2);
  }
  mottle(ctx, size, rng, 24, 0.07);
}

/** Corrugated iron sheets, painted, their laps and a little rust. */
export function paintTin(ctx: Sketch, size: number, seed = 35, ridges = 16): void {
  const rng = mulberry32(seed);
  const w = size / ridges;
  for (let i = 0; i < ridges; i++) {
    const gradient = ctx.createLinearGradient(i * w, 0, i * w + w, 0);
    gradient.addColorStop(0, 'rgb(150 152 156)');
    gradient.addColorStop(0.4, 'rgb(236 238 240)');
    gradient.addColorStop(1, 'rgb(150 152 156)');
    ctx.fillStyle = gradient;
    ctx.fillRect(i * w, 0, w, size);
  }
  // Where one sheet laps over the next.
  ctx.fillStyle = 'rgba(0 0 0 / 0.4)';
  ctx.fillRect(0, size / 2, size, 2);
  ctx.fillRect(0, 0, size, 2);
  for (let i = 0; i < 14; i++) {
    const x = rng() * size;
    const y = Math.floor(rng() * 2) * (size / 2) + 2;
    const gradient = ctx.createLinearGradient(0, y, 0, y + 40);
    gradient.addColorStop(0, 'rgba(120 66 30 / 0.45)');
    gradient.addColorStop(1, 'rgba(120 66 30 / 0)');
    ctx.fillStyle = gradient;
    ctx.fillRect(x, y, 2 + rng() * 5, 20 + rng() * 30);
  }
  mottle(ctx, size, rng, 16, 0.05);
}

/** A living roof: rough grass, with wild flowers in it. */
export function paintTurfRoof(ctx: Sketch, size: number, seed = 36, flowers = true): void {
  const rng = mulberry32(seed);
  ctx.fillStyle = rgb([52, 70, 34]);
  ctx.fillRect(0, 0, size, size);
  mottle(ctx, size, rng, 30, 0.1);
  ctx.lineWidth = 1.3;
  for (let i = 0; i < size * 14; i++) {
    const x = rng() * size;
    const y = rng() * size;
    ctx.strokeStyle = rgb(vary(rng() < 0.8 ? [92, 128, 56] : [140, 136, 70], rng, 0.25));
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rng() - 0.5) * 5, y + 4 + rng() * 6);
    ctx.stroke();
  }
  if (!flowers) return;
  const colours: RGB[] = [[240, 236, 220], [236, 204, 74], [214, 120, 170], [150, 120, 210], [230, 90, 70]];
  for (let i = 0; i < 70; i++) {
    ctx.fillStyle = rgb(colours[Math.floor(rng() * colours.length)]);
    wrapDisc(ctx, rng() * size, rng() * size, 1.3 + rng() * 1.4, size);
  }
}

/** Copper gone green with age, in standing-seam sheets. */
export function paintCopper(ctx: Sketch, size: number, seed = 37, seams = 6): void {
  const rng = mulberry32(seed);
  ctx.fillStyle = rgb([92, 160, 136]);
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 50; i++) {
    const tone = rng();
    ctx.fillStyle = tone < 0.4 ? `rgba(60 110 92 / ${(rng() * 0.25).toFixed(3)})` : tone < 0.8 ? `rgba(150 206 186 / ${(rng() * 0.2).toFixed(3)})` : `rgba(140 96 60 / ${(rng() * 0.25).toFixed(3)})`;
    wrapDisc(ctx, rng() * size, rng() * size, size * (0.02 + rng() * 0.08), size);
  }
  // Streaks running down the slope.
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(170 220 200 / ${(0.05 + rng() * 0.1).toFixed(3)})`;
    ctx.fillRect(rng() * size, rng() * size, 1.5, 20 + rng() * 40);
  }
  const w = size / seams;
  for (let i = 0; i < seams; i++) {
    ctx.fillStyle = 'rgba(200 240 224 / 0.5)';
    ctx.fillRect(i * w, 0, 2, size);
    ctx.fillStyle = 'rgba(20 50 40 / 0.45)';
    ctx.fillRect(i * w + 2, 0, 2, size);
  }
}

// ---- Windows --------------------------------------------------------------------------------

export type GlassScene = 'curtains' | 'plant' | 'lamp';
export const GLASS_SCENES: readonly GlassScene[] = ['curtains', 'plant', 'lamp'];

/**
 * A window seen from outside at night: a warm room behind the glass, brightest low down where the
 * lamp is, with drawn-back curtains, a plant on the sill or a lamp's shade against the light.
 */
export function paintGlass(ctx: Sketch, size: number, scene: GlassScene): void {
  const background = ctx.createLinearGradient(0, 0, 0, size);
  background.addColorStop(0, '#c86a26');
  background.addColorStop(0.55, '#f2a448');
  background.addColorStop(1, '#ffd88c');
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, size, size);
  const lampX = scene === 'lamp' ? size * 0.68 : size * 0.5;
  const glow = ctx.createRadialGradient(lampX, size * 0.72, 2, lampX, size * 0.72, size * 0.55);
  glow.addColorStop(0, 'rgba(255 246 210 / 0.95)');
  glow.addColorStop(1, 'rgba(255 220 150 / 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, size, size);
  // Ceiling beams, darker and far off.
  ctx.fillStyle = 'rgba(110 50 16 / 0.35)';
  ctx.fillRect(0, size * 0.08, size, size * 0.05);

  if (scene === 'curtains') {
    for (const side of [0, 1]) {
      const x0 = side ? size * 0.76 : 0;
      const w = size * 0.24;
      const drape = ctx.createLinearGradient(x0, 0, x0 + w, 0);
      for (let f = 0; f <= 4; f++) drape.addColorStop(f / 4, f % 2 ? 'rgb(176 58 40)' : 'rgb(120 32 26)');
      ctx.fillStyle = drape;
      ctx.beginPath();
      // Gathered at the tie-back, a third of the way up.
      const inner = side ? x0 : x0 + w;
      const tie = side ? x0 + w * 0.55 : x0 + w * 0.45;
      ctx.moveTo(side ? x0 + w : x0, 0);
      ctx.lineTo(inner, 0);
      ctx.lineTo(tie, size * 0.62);
      ctx.lineTo(inner - (side ? -w * 0.1 : w * 0.1), size);
      ctx.lineTo(side ? x0 + w : x0, size);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = 'rgb(220 170 70)';
      ctx.fillRect(tie - 4, size * 0.6, 8, 4);
    }
    ctx.fillStyle = 'rgb(96 30 22)';
    ctx.fillRect(0, 0, size, size * 0.07);
  } else if (scene === 'plant') {
    ctx.fillStyle = 'rgb(70 30 12)';
    ctx.beginPath();
    ctx.moveTo(size * 0.38, size);
    ctx.lineTo(size * 0.62, size);
    ctx.lineTo(size * 0.6, size * 0.86);
    ctx.lineTo(size * 0.4, size * 0.86);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgb(54 36 14)';
    for (const [x, y, r] of [[0.5, 0.7, 0.1], [0.4, 0.76, 0.08], [0.6, 0.75, 0.085], [0.46, 0.6, 0.07], [0.56, 0.62, 0.06]]) {
      ctx.beginPath();
      ctx.arc(size * x, size * y, size * r, 0, Math.PI * 2);
      ctx.fill();
    }
  } else {
    // A table lamp: its shade lit through, its stand dark.
    ctx.fillStyle = 'rgb(255 236 170)';
    ctx.beginPath();
    ctx.moveTo(lampX - size * 0.12, size * 0.7);
    ctx.lineTo(lampX + size * 0.12, size * 0.7);
    ctx.lineTo(lampX + size * 0.07, size * 0.55);
    ctx.lineTo(lampX - size * 0.07, size * 0.55);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgb(80 36 14)';
    ctx.fillRect(lampX - size * 0.015, size * 0.7, size * 0.03, size * 0.18);
    ctx.fillRect(lampX - size * 0.2, size * 0.88, size * 0.4, size * 0.12);
    // A picture on the far wall.
    ctx.fillStyle = 'rgba(120 50 16 / 0.5)';
    ctx.fillRect(size * 0.12, size * 0.3, size * 0.24, size * 0.18);
  }
  // The sill inside, dark against the light.
  ctx.fillStyle = 'rgb(70 30 12)';
  ctx.fillRect(0, size * 0.97, size, size * 0.03);
}
