/**
 * The finishes of a room, all made from the site's own styling: its background on the walls,
 * its banner around the top, its footer in the panelling, its accent in the carpet. Paint
 * functions work on any 2D context. Walls come as a colour map and a matching bump map.
 */
import { blend, ensureContrast } from '../site/color';
import type { Palette, SiteStyle, Surface } from '../site/model';
import { hashString, mulberry32, type Rng } from '../util/random';
import { paintSurface, type ImageLookup, type PaintContext } from './painter';

export const WALL_TILE_PX = 1024;
export const FLOOR_TILE_PX = 1024;
/** A floor tile covers this many metres each way. */
export const FLOOR_TILE_M = 2.4;

const FRIEZE_M = 0.45;
const DADO_M = 0.9;
const PANELS_PER_TILE = 4;
const FLOOR_ROWS = 14;
/** Canvas pixels per page pixel on a wall, matching how pictures are scaled. */
const WALL_TILE_SCALE = 0.52;

export type WallPattern = 'stripes' | 'diamonds' | 'dots';

/** A wallpaper for sites with no background of their own, consistently chosen per site. */
export function wallPatternFor(seed: string): WallPattern {
  return (['stripes', 'diamonds', 'dots'] as const)[hashString(seed) % 3];
}

/** The colours of a room's shell, derived from the site's scheme. */
export function roomColors(palette: Palette, style: SiteStyle) {
  const bandBase = style.header?.color ?? palette.accent;
  return {
    wall: palette.background,
    // Pulled toward timber, so the floor reads as wood in any scheme.
    floor: blend(blend(palette.background, palette.text, 0.32), '#8a5a32', 0.38),
    ceiling: blend(palette.background, palette.text, 0.08),
    panel: style.footer?.color ?? blend(palette.background, palette.text, 0.14),
    band: bandBase,
    trim: ensureContrast(style.borderColor ?? palette.accent, palette.background, 1.5),
    beam: blend(ensureContrast(palette.accent, palette.background, 1.5), '#000000', 0.25),
    carpet: style.swatches.find((c) => c !== bandBase) ?? palette.accent,
  };
}

function speckle(ctx: PaintContext, x: number, y: number, w: number, h: number, count: number, colors: string[], alpha: number, rng: Rng): void {
  ctx.globalAlpha = alpha;
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[Math.floor(rng() * colors.length)];
    const size = 1 + rng() * 3;
    ctx.fillRect(x + rng() * w, y + rng() * h, size, size);
  }
  ctx.globalAlpha = 1;
}

function paintWallpaper(ctx: PaintContext, pattern: WallPattern, y: number, height: number, color: string): void {
  const W = WALL_TILE_PX;
  ctx.fillStyle = color;
  ctx.globalAlpha = 0.055;
  // Counts divide the tile exactly, so that the pattern carries across the wall's seams.
  if (pattern === 'stripes') {
    const stripes = 16;
    for (let i = 0; i < stripes; i++) ctx.fillRect((i * W) / stripes, y, W / stripes / 2, height);
  } else {
    const across = 12;
    const step = W / across;
    for (let row = 0; row * step < height; row++) {
      for (let col = 0; col < across; col++) {
        const cx = (col + (row % 2) / 2) * step;
        const cy = y + row * step + step / 2;
        const size = pattern === 'dots' ? step * 0.16 : step * 0.26;
        ctx.save();
        ctx.beginPath();
        if (pattern === 'dots') ctx.rect(cx - size / 2, cy - size / 2, size, size);
        else {
          ctx.moveTo(cx, cy - size);
          ctx.lineTo(cx + size, cy);
          ctx.lineTo(cx, cy + size);
          ctx.lineTo(cx - size, cy);
          ctx.closePath();
        }
        ctx.fill();
        ctx.restore();
      }
    }
  }
  ctx.globalAlpha = 1;
}

/**
 * Fills a band of a tile that repeats sideways. A sideways gradient would jump at each repeat,
 * so it runs out and back instead.
 */
export function paintTiledSurface(ctx: PaintContext, surface: Surface, y: number, height: number, images: ImageLookup): void {
  const W = WALL_TILE_PX;
  const sideways = !!surface.gradient && (surface.gradient.type === 'radial' || Math.abs(Math.sin((surface.gradient.angleDeg * Math.PI) / 180)) > 0.01);
  if (!sideways) {
    paintSurface(ctx, surface, 0, y, W, height, images, WALL_TILE_SCALE);
    return;
  }
  paintSurface(ctx, surface, 0, y, W / 2, height, images, WALL_TILE_SCALE);
  ctx.save();
  ctx.translate(W, 0);
  ctx.scale(-1, 1);
  paintSurface(ctx, surface, 0, y, W / 2, height, images, WALL_TILE_SCALE);
  ctx.restore();
}

function shadeBand(ctx: PaintContext, y: number, height: number, from: string, to: string): void {
  const gradient = ctx.createLinearGradient(0, y, 0, y + height);
  gradient.addColorStop(0, from);
  gradient.addColorStop(1, to);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, y, WALL_TILE_PX, height);
}

export interface WallSpec {
  palette: Palette;
  style: SiteStyle;
  heightM: number;
  seed: string;
}

function wallBands(heightM: number) {
  const pxPerM = WALL_TILE_PX / heightM;
  const frieze = FRIEZE_M * pxPerM;
  const dado = DADO_M * pxPerM;
  return { pxPerM, frieze, dado, dadoTop: WALL_TILE_PX - dado };
}

/** Colour map: floor at the bottom of the canvas, ceiling at the top. */
export function paintWall(ctx: PaintContext, spec: WallSpec, images: ImageLookup): void {
  const { palette, style, heightM, seed } = spec;
  const colors = roomColors(palette, style);
  const rng = mulberry32(hashString(seed));
  const W = WALL_TILE_PX;
  const H = WALL_TILE_PX;
  const { frieze, dado, dadoTop } = wallBands(heightM);

  const wall: Surface = style.wall;
  paintTiledSurface(ctx, wall, 0, H, images);
  if (!wall.gradient && !wall.image) {
    paintWallpaper(ctx, wallPatternFor(seed), frieze, dadoTop - frieze, ensureContrast(palette.text, palette.background, 2));
  }
  speckle(ctx, 0, frieze, W, dadoTop - frieze, 3500, [palette.text, palette.background, '#ffffff', '#000000'], 0.035, rng);

  // Band around the top of the room, in the site's banner.
  const band: Surface = style.header ?? { color: colors.band };
  paintTiledSurface(ctx, band, 0, frieze, images);
  speckle(ctx, 0, 0, W, frieze, 500, ['#ffffff', '#000000'], 0.05, rng);

  // Panelling around the bottom, in the site's footer.
  const panelSurface: Surface = style.footer ?? { color: colors.panel };
  paintTiledSurface(ctx, panelSurface, dadoTop, dado, images);
  const panelW = W / PANELS_PER_TILE;
  const inset = panelW * 0.09;
  for (let i = 0; i < PANELS_PER_TILE; i++) {
    const x = i * panelW + inset;
    const w = panelW - inset * 2;
    const y = dadoTop + inset;
    const h = dado - inset * 2;
    ctx.fillStyle = blend(colors.panel, '#000000', 0.22);
    ctx.fillRect(x, y, w, 3);
    ctx.fillRect(x, y, 3, h);
    ctx.fillStyle = blend(colors.panel, '#ffffff', 0.14);
    ctx.fillRect(x, y + h - 3, w, 3);
    ctx.fillRect(x + w - 3, y, 3, h);
  }

  // Soft shading where the wall meets floor and ceiling, as a room's corners really darken.
  shadeBand(ctx, frieze, 70, 'rgba(0,0,0,0.20)', 'rgba(0,0,0,0)');
  shadeBand(ctx, H - 90, 90, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.26)');
  shadeBand(ctx, dadoTop - 26, 26, 'rgba(0,0,0,0)', 'rgba(0,0,0,0.14)');
}

/** Height map to match paintWall: mid grey is flat, lighter stands proud. */
export function paintWallBump(ctx: PaintContext, spec: Pick<WallSpec, 'heightM' | 'seed'>): void {
  const rng = mulberry32(hashString(spec.seed) + 1);
  const W = WALL_TILE_PX;
  const H = WALL_TILE_PX;
  const { frieze, dado, dadoTop } = wallBands(spec.heightM);
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, W, H);
  speckle(ctx, 0, 0, W, H, 9000, ['#b0b0b0', '#505050', '#989898', '#686868'], 0.5, rng);
  ctx.fillStyle = '#c0c0c0';
  ctx.fillRect(0, frieze - 6, W, 12);
  const panelW = W / PANELS_PER_TILE;
  const inset = panelW * 0.09;
  ctx.fillStyle = '#a0a0a0';
  ctx.fillRect(0, dadoTop, W, dado);
  ctx.fillStyle = '#707070';
  for (let i = 0; i < PANELS_PER_TILE; i++) ctx.fillRect(i * panelW + inset, dadoTop + inset, panelW - inset * 2, dado - inset * 2);
}

interface Plank {
  x: number;
  y: number;
  width: number;
  height: number;
  shade: number;
}

/** Staggered floorboards, wrapping seamlessly across the tile. */
export function floorPlanks(rows = FLOOR_ROWS, seed = 11): Plank[] {
  const rng = mulberry32(seed);
  const planks: Plank[] = [];
  const height = FLOOR_TILE_PX / rows;
  for (let row = 0; row < rows; row++) {
    const count = 2;
    const offset = rng() * FLOOR_TILE_PX;
    for (let i = 0; i < count; i++) {
      const width = FLOOR_TILE_PX / count;
      const x = (offset + i * width) % FLOOR_TILE_PX;
      planks.push({ x, y: row * height, width, height, shade: rng() });
    }
  }
  return planks;
}

export function paintFloor(ctx: PaintContext, color: string, seed = 11): void {
  const rng = mulberry32(seed + 1);
  const seam = blend(color, '#000000', 0.55);
  for (const plank of floorPlanks(FLOOR_ROWS, seed)) {
    // A plank that runs off the tile continues on its far side.
    for (const ox of [0, -FLOOR_TILE_PX]) {
      const px = plank.x + ox;
      ctx.fillStyle = blend(color, plank.shade > 0.5 ? '#ffffff' : '#000000', Math.abs(plank.shade - 0.5) * 0.24);
      ctx.fillRect(px, plank.y, plank.width, plank.height);
      ctx.globalAlpha = 0.22;
      ctx.fillStyle = seam;
      for (let g = 0; g < 16; g++) {
        const gy = plank.y + rng() * plank.height;
        ctx.fillRect(px + rng() * plank.width * 0.5, gy, plank.width * (0.2 + rng() * 0.5), 1);
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = seam;
      ctx.fillRect(px, plank.y, plank.width, 2);
      ctx.fillRect(px + plank.width - 2, plank.y, 2, plank.height);
    }
  }
}

export function paintFloorBump(ctx: PaintContext, seed = 11): void {
  ctx.fillStyle = '#909090';
  ctx.fillRect(0, 0, FLOOR_TILE_PX, FLOOR_TILE_PX);
  ctx.fillStyle = '#303030';
  for (const plank of floorPlanks(FLOOR_ROWS, seed)) {
    for (const ox of [0, -FLOOR_TILE_PX]) {
      ctx.fillRect(plank.x + ox, plank.y, plank.width, 3);
      ctx.fillRect(plank.x + ox + plank.width - 3, plank.y, 3, plank.height);
    }
  }
}

/** A carpet runner, in the site's colours, drawn at its true proportions. */
export function paintCarpet(ctx: PaintContext, width: number, height: number, base: string, border: string): void {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);
  const accent = ensureContrast(border, base, 1.5);
  const edge = width * 0.07;
  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, width, 10);
  ctx.fillRect(0, height - 10, width, 10);
  ctx.fillRect(edge, 0, 8, height);
  ctx.fillRect(width - edge - 8, 0, 8, height);
  ctx.globalAlpha = 0.28;
  const step = width * 0.28;
  for (let y = step; y < height - step / 2; y += step) {
    for (const cx of [width * 0.3, width * 0.7]) {
      ctx.beginPath();
      ctx.moveTo(cx, y - step * 0.32);
      ctx.lineTo(cx + step * 0.32, y);
      ctx.lineTo(cx, y + step * 0.32);
      ctx.lineTo(cx - step * 0.32, y);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
}

/** A blurred dark rectangle, for shadows behind things hung on the wall. */
export function paintSoftShadow(ctx: PaintContext, size: number): void {
  const margin = size * 0.18;
  ctx.clearRect(0, 0, size, size);
  ctx.shadowColor = 'rgba(0,0,0,0.75)';
  ctx.shadowBlur = margin * 0.8;
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  ctx.fillRect(margin, margin, size - margin * 2, size - margin * 2);
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
}
