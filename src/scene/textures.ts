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

/** Fills a rectangle on a tile, wrapping round its edges so that the tile stays seamless. */
function wrappedRect(ctx: Paintable, x: number, y: number, width: number, height: number, size: number): void {
  for (const ox of [0, -size]) {
    for (const oy of [0, -size]) {
      if (x + ox + width <= 0 || y + oy + height <= 0 || x + ox >= size || y + oy >= size) continue;
      ctx.fillRect(x + ox, y + oy, width, height);
    }
  }
}

/** Fine pale sand, its grains catching the light, with the faint lines the wind leaves. */
export function paintSand(ctx: Paintable, size: number, seed = 4): void {
  const rng = mulberry32(seed);
  ctx.fillStyle = '#c0a67a';
  ctx.fillRect(0, 0, size, size);
  // Ripples: soft bands, a whole number of waves across the tile.
  const waves = 9;
  for (let y = 0; y < size; y += 2) {
    for (let x = 0; x < size; x += 8) {
      const phase = Math.sin(((y + Math.sin((x / size) * Math.PI * 4) * 6) / size) * Math.PI * 2 * waves);
      if (phase < 0.55) continue;
      ctx.fillStyle = `rgba(90 70 45 / ${((phase - 0.55) * 0.22).toFixed(3)})`;
      ctx.fillRect(x, y, 8, 2);
    }
  }
  for (let i = 0; i < size * size * 0.03; i++) {
    const light = rng() < 0.5;
    const shade = light ? 190 + Math.floor(rng() * 50) : 120 + Math.floor(rng() * 40);
    ctx.fillStyle = `rgb(${shade} ${shade - 14} ${shade - 40})`;
    const s = 1 + rng() * 1.5;
    ctx.fillRect(rng() * size, rng() * size, s, s);
  }
}

/** Grey paving slabs in a running bond, with dark joints between them. */
export function paintPaving(ctx: Paintable, size: number, seed = 5, slabs = 4): void {
  const rng = mulberry32(seed);
  const slab = size / slabs;
  ctx.fillStyle = '#3a3a3d';
  ctx.fillRect(0, 0, size, size);
  for (let row = 0; row < slabs; row++) {
    const offset = row % 2 ? slab / 2 : 0;
    for (let column = 0; column < slabs; column++) {
      const shade = 112 + Math.floor(rng() * 30);
      ctx.fillStyle = `rgb(${shade} ${shade} ${shade + 4})`;
      wrappedRect(ctx, column * slab + offset + 2, row * slab + 2, slab - 4, slab - 4, size);
    }
  }
  for (let i = 0; i < size * size * 0.02; i++) {
    const shade = 80 + Math.floor(rng() * 90);
    ctx.fillStyle = `rgb(${shade} ${shade} ${shade})`;
    ctx.fillRect(rng() * size, rng() * size, 1.5, 1.5);
  }
}

/** A pale gravel walk, packed and speckled. */
export function paintGravel(ctx: Paintable, size: number, seed = 6): void {
  const rng = mulberry32(seed);
  ctx.fillStyle = '#a49a86';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 2600; i++) {
    const shade = 120 + Math.floor(rng() * 110);
    ctx.fillStyle = `rgb(${shade} ${shade - 6} ${shade - 20})`;
    const s = 1 + rng() * 2.5;
    ctx.fillRect(rng() * size, rng() * size, s, s);
  }
}

/**
 * Clay brick pavers in a basketweave: square cells of two bricks side by side, turned alternately
 * across and along, over sandy joints. `cells` each way, an even number so that the tile is seamless.
 */
export function paintPavers(ctx: Paintable, size: number, seed = 10, cells = 8): void {
  const rng = mulberry32(seed);
  const cell = size / cells;
  const joint = Math.max(1, size / 160);
  ctx.fillStyle = '#5a5046';
  ctx.fillRect(0, 0, size, size);
  for (let row = 0; row < cells; row++) {
    for (let column = 0; column < cells; column++) {
      const across = (row + column) % 2 === 0;
      for (let half = 0; half < 2; half++) {
        const r = 120 + Math.floor(rng() * 45);
        const g = 70 + Math.floor(rng() * 22);
        const b = 56 + Math.floor(rng() * 16);
        ctx.fillStyle = `rgb(${r} ${g} ${b})`;
        const x = column * cell + (across ? 0 : (half * cell) / 2);
        const y = row * cell + (across ? (half * cell) / 2 : 0);
        ctx.fillRect(x + joint / 2, y + joint / 2, (across ? cell : cell / 2) - joint, (across ? cell / 2 : cell) - joint);
      }
    }
  }
  // Wear: specks lighter and darker over the bricks.
  for (let i = 0; i < size * size * 0.015; i++) {
    const shade = rng() < 0.5 ? 'rgb(170 118 96)' : 'rgb(80 50 42)';
    ctx.fillStyle = shade;
    ctx.fillRect(rng() * size, rng() * size, 1.5, 1.5);
  }
}

/**
 * A road's surface, running along the texture (v): dark asphalt, a white line at each edge and a
 * dashed one down the middle.
 */
export function paintRoad(ctx: Paintable, size: number, seed = 7): void {
  const rng = mulberry32(seed);
  ctx.fillStyle = '#2a2b2f';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 2000; i++) {
    const shade = 30 + Math.floor(rng() * 40);
    ctx.fillStyle = `rgb(${shade} ${shade} ${shade + 3})`;
    ctx.fillRect(rng() * size, rng() * size, 1.5, 1.5);
  }
  const line = Math.max(2, size / 64);
  ctx.fillStyle = '#c9c6b8';
  ctx.fillRect(size * 0.04, 0, line, size);
  ctx.fillRect(size * 0.96 - line, 0, line, size);
  ctx.fillStyle = '#d8c46a';
  ctx.fillRect(size / 2 - line / 2, 0, line, size / 2);
}

/** The surface of the sea at night: dark water broken by the glint of small waves. */
export function paintWaves(ctx: Paintable, size: number, seed = 8): void {
  const rng = mulberry32(seed);
  ctx.fillStyle = 'rgb(150 160 175)';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 900; i++) {
    const shade = 175 + Math.floor(rng() * 80);
    ctx.fillStyle = `rgb(${shade} ${shade} ${Math.min(255, shade + 10)})`;
    wrappedRect(ctx, rng() * size, rng() * size, 4 + rng() * 14, 1 + rng() * 1.5, size);
  }
  for (let i = 0; i < 500; i++) {
    ctx.fillStyle = 'rgb(105 115 135)';
    wrappedRect(ctx, rng() * size, rng() * size, 6 + rng() * 16, 2, size);
  }
}

export interface Facade {
  /** Window bays across the tile, and floors up it. */
  bays: number;
  floors: number;
}

/**
 * Office and apartment windows at night: a grid of panes over a dark wall, some lit warm, a few
 * cold with the light of a screen, most dark. Whole bays and floors tile, so a building can start
 * anywhere on the grid.
 */
export function paintWindows(ctx: Paintable, size: number, facade: Facade, seed = 9): void {
  const rng = mulberry32(seed);
  const cellX = size / facade.bays;
  const cellY = size / facade.floors;
  ctx.fillStyle = '#1b1e26';
  ctx.fillRect(0, 0, size, size);
  for (let floor = 0; floor < facade.floors; floor++) {
    // Whole floors tend to be lit or dark together, as offices are.
    const busy = rng() < 0.25 ? 0.6 : 0.14;
    for (let bay = 0; bay < facade.bays; bay++) {
      const roll = rng();
      let colour: string;
      if (roll < busy * 0.8) colour = ['#ffd27a', '#ffe2a6', '#f5c162', '#fff0c8'][Math.floor(rng() * 4)];
      else if (roll < busy) colour = ['#a9c4ff', '#d6e2ff'][Math.floor(rng() * 2)];
      else colour = rng() < 0.5 ? '#2c3442' : '#353d4d';
      ctx.fillStyle = colour;
      ctx.fillRect(bay * cellX + cellX * 0.18, floor * cellY + cellY * 0.22, cellX * 0.64, cellY * 0.56);
    }
  }
}

type Roundable = Paintable & Pick<CanvasRenderingContext2D, 'arc' | 'fill'>;

/** A round mark that wraps across the tile's edges, so the tile stays seamless. */
function wrappedDisc(ctx: Roundable, x: number, y: number, radius: number, size: number): void {
  for (const dx of [-size, 0, size]) {
    for (const dy of [-size, 0, size]) {
      if (x + dx + radius < 0 || x + dx - radius > size || y + dy + radius < 0 || y + dy - radius > size) continue;
      ctx.beginPath();
      ctx.arc(x + dx, y + dy, radius, 0, Math.PI * 2);
      ctx.fill();
    }
  }
}

/**
 * The moon's grey dust: mottled, finely speckled, and pocked with small craters, each a dark bowl
 * with a pale rim on the side the low sun catches.
 */
export function paintRegolith(ctx: Roundable, size: number, seed = 11): void {
  const rng = mulberry32(seed);
  ctx.fillStyle = '#8b8a87';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 60; i++) {
    const dark = rng() < 0.5;
    ctx.fillStyle = dark ? `rgba(60 60 62 / ${(0.05 + rng() * 0.07).toFixed(3)})` : `rgba(200 199 194 / ${(0.04 + rng() * 0.06).toFixed(3)})`;
    wrappedDisc(ctx, rng() * size, rng() * size, size * (0.05 + rng() * 0.12), size);
  }
  for (let i = 0; i < 90; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const radius = size * (0.004 + rng() ** 3 * 0.03);
    ctx.fillStyle = 'rgba(205 204 198 / 0.22)';
    wrappedDisc(ctx, x - radius * 0.15, y - radius * 0.15, radius * 1.15, size);
    ctx.fillStyle = 'rgba(60 60 63 / 0.26)';
    wrappedDisc(ctx, x, y, radius, size);
  }
  for (let i = 0; i < size * size * 0.035; i++) {
    const shade = rng() < 0.5 ? 150 + Math.floor(rng() * 70) : 70 + Math.floor(rng() * 45);
    ctx.fillStyle = `rgb(${shade} ${shade} ${shade - 3})`;
    const s = 1 + rng() * 1.5;
    ctx.fillRect(rng() * size, rng() * size, s, s);
  }
}

/** A trodden track across the moon's dust: smoother and a shade darker than the dust round it, scuffed by boots. */
export function paintDust(ctx: Paintable, size: number, seed = 12): void {
  const rng = mulberry32(seed);
  ctx.fillStyle = '#7a7975';
  ctx.fillRect(0, 0, size, size);
  // Scuffs: soft, short marks along the way, overlapping.
  for (let i = 0; i < 90; i++) {
    const dark = rng() < 0.6;
    ctx.fillStyle = dark ? `rgba(70 69 66 / ${(0.12 + rng() * 0.12).toFixed(3)})` : `rgba(160 158 152 / ${(0.1 + rng() * 0.1).toFixed(3)})`;
    const w = size * (0.05 + rng() * 0.08);
    const h = size * (0.1 + rng() * 0.16);
    wrappedRect(ctx, rng() * size, rng() * size, w, h, size);
  }
  for (let i = 0; i < size * size * 0.015; i++) {
    const shade = 95 + Math.floor(rng() * 55);
    ctx.fillStyle = `rgb(${shade} ${shade} ${shade - 2})`;
    ctx.fillRect(rng() * size, rng() * size, 1.5, 1.5);
  }
}

type Shapeable = Paintable & Pick<CanvasRenderingContext2D, 'arc' | 'fill' | 'closePath'>;

/** Traces a closed outline on a tile, and its copies across the edges it crosses, so the tile stays seamless. */
function wrappedShape(ctx: Shapeable, points: readonly (readonly [number, number])[], size: number, draw: 'fill' | 'stroke'): void {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  for (const dx of [-size, 0, size]) {
    for (const dy of [-size, 0, size]) {
      if (maxX + dx < -4 || minX + dx > size + 4 || maxY + dy < -4 || minY + dy > size + 4) continue;
      ctx.beginPath();
      points.forEach(([x, y], i) => (i ? ctx.lineTo(x + dx, y + dy) : ctx.moveTo(x + dx, y + dy)));
      if (draw === 'fill') {
        ctx.closePath();
        ctx.fill();
      } else ctx.stroke();
    }
  }
}

/** A line on a tile with a kink part way along, as cracks run, wrapping round its edges. */
function crackLine(ctx: Shapeable, ax: number, ay: number, bx: number, by: number, size: number, rng: () => number, wobble: number): void {
  const mx = (ax + bx) / 2 + (rng() - 0.5) * wobble;
  const my = (ay + by) / 2 + (rng() - 0.5) * wobble;
  wrappedShape(ctx, [[ax, ay], [mx, my], [bx, by]], size, 'stroke');
}

/**
 * Parched earth: dried mud broken into curling plates by dark cracks, each plate a slightly
 * different ochre or grey-brown, gritty all over, with an old oil stain here and there.
 */
export function paintCrackedEarth(ctx: Shapeable, size: number, seed = 13): void {
  const rng = mulberry32(seed);
  ctx.fillStyle = '#8c7152';
  ctx.fillRect(0, 0, size, size);
  // Broad patches, paler where dust has blown over, greyer and darker elsewhere.
  for (let i = 0; i < 40; i++) {
    const kind = rng();
    ctx.fillStyle = kind < 0.4 ? `rgba(184 156 112 / ${(0.08 + rng() * 0.1).toFixed(3)})` : kind < 0.75 ? `rgba(92 80 68 / ${(0.08 + rng() * 0.1).toFixed(3)})` : `rgba(120 84 52 / ${(0.08 + rng() * 0.08).toFixed(3)})`;
    wrappedDisc(ctx, rng() * size, rng() * size, size * (0.06 + rng() * 0.14), size);
  }
  // The plates: a jittered lattice, its corners shared, so the cracks join up and the tile repeats.
  const cells = 9;
  const cell = size / cells;
  const corner = Array.from({ length: cells }, (_, i) => Array.from({ length: cells }, (_, j) => [(i + 0.5 + (rng() - 0.5) * 0.7) * cell, (j + 0.5 + (rng() - 0.5) * 0.7) * cell] as const));
  const at = (i: number, j: number): [number, number] => {
    const [x, y] = corner[((i % cells) + cells) % cells][((j % cells) + cells) % cells];
    return [x + Math.floor(i / cells) * size, y + Math.floor(j / cells) * size];
  };
  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < cells; j++) {
      const shade = rng();
      ctx.fillStyle = shade < 0.5 ? `rgba(196 168 124 / ${(0.06 + rng() * 0.14).toFixed(3)})` : `rgba(70 58 46 / ${(0.05 + rng() * 0.12).toFixed(3)})`;
      wrappedShape(ctx, [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)], size, 'fill');
    }
  }
  // Pale lips where the plates curl up, then the cracks themselves, dark and wide.
  const cracks: [number, number, number, number][] = [];
  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < cells; j++) {
      const [ax, ay] = at(i, j);
      cracks.push([ax, ay, ...at(i + 1, j)], [ax, ay, ...at(i, j + 1)]);
      // Some plates split across.
      if (rng() < 0.45) cracks.push(rng() < 0.5 ? [ax, ay, ...at(i + 1, j + 1)] : [...at(i + 1, j), ...at(i, j + 1)]);
    }
  }
  const wobble = cell * 0.35;
  const crackRng = mulberry32(seed + 1);
  ctx.strokeStyle = 'rgba(214 190 150 / 0.35)';
  ctx.lineWidth = size / 160;
  for (const [ax, ay, bx, by] of cracks) crackLine(ctx, ax + 1.5, ay + 1.5, bx + 1.5, by + 1.5, size, mulberry32(Math.floor(ax * 31 + ay * 7)), wobble);
  ctx.strokeStyle = '#33261a';
  for (const [ax, ay, bx, by] of cracks) {
    ctx.lineWidth = size / 220 + crackRng() * (size / 150);
    crackLine(ctx, ax, ay, bx, by, size, mulberry32(Math.floor(ax * 31 + ay * 7)), wobble);
  }
  // Hairline cracks across the plates.
  ctx.strokeStyle = 'rgba(52 38 26 / 0.6)';
  ctx.lineWidth = Math.max(1, size / 512);
  for (let i = 0; i < cells * cells * 1.5; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const angle = rng() * Math.PI * 2;
    const length = cell * (0.2 + rng() * 0.35);
    crackLine(ctx, x, y, x + Math.cos(angle) * length, y + Math.sin(angle) * length, size, rng, length * 0.4);
  }
  // Oil: a few dark, slightly blue-black stains, a soft halo round a darker heart.
  for (let i = 0; i < 4; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const radius = size * (0.025 + rng() * 0.04);
    ctx.fillStyle = 'rgba(28 26 30 / 0.22)';
    wrappedDisc(ctx, x, y, radius * 1.5, size);
    ctx.fillStyle = 'rgba(18 17 22 / 0.4)';
    wrappedDisc(ctx, x + radius * 0.2, y - radius * 0.1, radius, size);
  }
  // Grit and small stones.
  for (let i = 0; i < size * size * 0.03; i++) {
    const light = rng() < 0.5;
    const shade = light ? 160 + Math.floor(rng() * 60) : 60 + Math.floor(rng() * 50);
    ctx.fillStyle = `rgb(${shade} ${shade - 12} ${shade - 30})`;
    const s = 1 + rng() * 1.6;
    ctx.fillRect(rng() * size, rng() * size, s, s);
  }
}

/**
 * Broken tarmac, running along the texture (v) as a road does: dark, gritty, cracked and patched
 * with potholes, the dust drifting over its crumbling edges, and the ghost of a dashed line down
 * the middle.
 */
export function paintBrokenTarmac(ctx: Shapeable, size: number, seed = 14): void {
  const rng = mulberry32(seed);
  ctx.fillStyle = '#524c45';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < size * size * 0.04; i++) {
    const shade = 45 + Math.floor(rng() * 55);
    ctx.fillStyle = `rgb(${shade} ${shade - 2} ${shade - 5})`;
    const s = 1 + rng() * 1.5;
    ctx.fillRect(rng() * size, rng() * size, s, s);
  }
  // Faded line: what's left of a dash, worn through in places.
  const line = size * 0.05;
  for (let y = 0; y < size * 0.55; y += size / 32) {
    if (rng() < 0.3) continue;
    ctx.fillStyle = `rgba(206 186 120 / ${(0.25 + rng() * 0.3).toFixed(3)})`;
    ctx.fillRect(size / 2 - line / 2 + (rng() - 0.5) * 2, size * 0.1 + y, line * (0.6 + rng() * 0.4), size / 32);
  }
  // Cracks wandering across and along.
  ctx.strokeStyle = 'rgba(22 20 18 / 0.85)';
  for (let i = 0; i < 14; i++) {
    ctx.lineWidth = 1 + rng() * 2;
    let x = rng() * size;
    let y = rng() * size;
    const points: [number, number][] = [[x, y]];
    let angle = rng() * Math.PI * 2;
    for (let s = 0; s < 6; s++) {
      angle += (rng() - 0.5) * 1.4;
      x += Math.cos(angle) * size * 0.06;
      y += Math.sin(angle) * size * 0.06;
      points.push([x, y]);
    }
    wrappedShape(ctx, points, size, 'stroke');
  }
  // Potholes, dust settled in them.
  for (let i = 0; i < 2; i++) {
    const x = size * (0.2 + rng() * 0.6);
    const y = rng() * size;
    const radius = size * (0.025 + rng() * 0.035);
    ctx.fillStyle = 'rgba(24 22 20 / 0.6)';
    wrappedDisc(ctx, x, y, radius, size);
    ctx.fillStyle = 'rgba(126 104 76 / 0.5)';
    wrappedDisc(ctx, x + radius * 0.15, y + radius * 0.1, radius * 0.75, size);
  }
  // The edges crumbling away, and dust blown over them.
  for (let i = 0; i < 900; i++) {
    const left = rng() < 0.5;
    const across = rng() ** 2.5 * size * 0.2;
    ctx.fillStyle = `rgba(${126 + Math.floor(rng() * 30)} ${100 + Math.floor(rng() * 20)} 70 / ${(0.25 + rng() * 0.5).toFixed(3)})`;
    const s = 1 + rng() * (size / 64);
    wrappedRect(ctx, left ? across : size - across - s, rng() * size, s, s * (0.5 + rng()), size);
  }
}

/**
 * The face of a ruined concrete block: grey panels streaked with grime and rust, every window an
 * empty dark hole, some blown out wider, the odd one lit faintly by a fire within. Whole bays and
 * floors tile, as the city's windows do.
 */
export function paintRuinFacade(ctx: Paintable, size: number, facade: Facade, seed = 15): void {
  const rng = mulberry32(seed);
  const cellX = size / facade.bays;
  const cellY = size / facade.floors;
  ctx.fillStyle = '#b4aca0';
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 160; i++) {
    const shade = 120 + Math.floor(rng() * 90);
    ctx.fillStyle = `rgba(${shade} ${shade - 6} ${shade - 14} / 0.25)`;
    ctx.fillRect(rng() * size, rng() * size, cellX * (0.5 + rng() * 2), cellY * (0.3 + rng()));
  }
  for (let floor = 0; floor < facade.floors; floor++) {
    // A slab edge at every floor.
    ctx.fillStyle = 'rgba(70 66 60 / 0.35)';
    ctx.fillRect(0, floor * cellY, size, Math.max(2, cellY * 0.06));
    for (let bay = 0; bay < facade.bays; bay++) {
      const x = bay * cellX;
      const y = floor * cellY;
      const roll = rng();
      // Grime and rust running down from the sill.
      ctx.fillStyle = rng() < 0.5 ? 'rgba(60 54 48 / 0.3)' : 'rgba(120 70 40 / 0.25)';
      ctx.fillRect(x + cellX * (0.25 + rng() * 0.4), y + cellY * 0.75, cellX * 0.06, cellY * (0.3 + rng() * 0.6));
      if (roll < 0.12) {
        // Blown out: a ragged gap across most of the bay.
        ctx.fillStyle = '#16120f';
        ctx.fillRect(x + cellX * 0.08, y + cellY * (0.15 + rng() * 0.1), cellX * 0.84, cellY * (0.6 + rng() * 0.25));
        continue;
      }
      ctx.fillStyle = roll < 0.14 ? '#7a3a14' : roll < 0.15 ? '#a8561c' : rng() < 0.5 ? '#1a1612' : '#221d18';
      ctx.fillRect(x + cellX * 0.2, y + cellY * 0.24, cellX * 0.6, cellY * 0.52);
    }
  }
}
