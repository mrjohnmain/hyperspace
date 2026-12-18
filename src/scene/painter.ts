/** Paints posters and door faces onto a canvas 2D context. */
import { containFit } from '../layout/scale';
import type { BoxItem, DrawItem, ImageItem, PosterPage, TextItem } from '../layout/poster';
import { fontCss, layoutRuns, type Measure } from '../layout/text';
import { blend, ensureContrast } from '../site/color';
import type { FormBlock, Gradient, Surface } from '../site/model';
import { paintFormItem, paintFormKeyboard } from './formPaint';
import { focusedFormKeyboard } from '../layout/formKeyboard';

export type PaintContext = Pick<
  CanvasRenderingContext2D,
  | 'fillStyle'
  | 'font'
  | 'textBaseline'
  | 'textAlign'
  | 'fillRect'
  | 'fillText'
  | 'drawImage'
  | 'measureText'
  | 'strokeStyle'
  | 'lineWidth'
  | 'strokeRect'
  | 'createLinearGradient'
  | 'createRadialGradient'
  | 'save'
  | 'restore'
  | 'clip'
  | 'beginPath'
  | 'roundRect'
  | 'rect'
  | 'fill'
  | 'stroke'
  | 'globalAlpha'
  | 'shadowColor'
  | 'shadowBlur'
  | 'shadowOffsetX'
  | 'shadowOffsetY'
  | 'letterSpacing'
  | 'moveTo'
  | 'lineTo'
  | 'closePath'
  | 'clearRect'
  | 'translate'
  | 'scale'
>;

export interface DrawableImage {
  naturalWidth?: number;
  naturalHeight?: number;
  width: number;
  height: number;
}

export type ImageLookup = (src: string) => DrawableImage | null | undefined;

export function measureWith(ctx: Pick<PaintContext, 'font' | 'measureText'>): Measure {
  return (text, font) => {
    ctx.font = font;
    return ctx.measureText(text).width;
  };
}

const naturalSize = (image: DrawableImage) => ({ width: image.naturalWidth || image.width, height: image.naturalHeight || image.height });

const MAX_CROP_RATIO = 1.6;

/** Whether an image is near enough the shape of its frame to fill it without losing much. */
export function fillsFrame(srcW: number, srcH: number, frameW: number, frameH: number): boolean {
  if (srcW <= 0 || srcH <= 0 || frameW <= 0 || frameH <= 0) return false;
  const ratio = srcW / srcH / (frameW / frameH);
  return Math.max(ratio, 1 / ratio) <= MAX_CROP_RATIO;
}

/** The rectangle covering a box with an image, keeping its aspect (overflow is clipped). */
export function coverFit(srcW: number, srcH: number, x: number, y: number, w: number, h: number) {
  if (srcW <= 0 || srcH <= 0) return { x, y, width: w, height: h };
  const scale = Math.max(w / srcW, h / srcH);
  const width = srcW * scale;
  const height = srcH * scale;
  return { x: x + (w - width) / 2, y: y + (h - height) / 2, width, height };
}

/** A canvas gradient following CSS geometry. Missing stop positions are spaced evenly. */
export function canvasGradient(ctx: Pick<PaintContext, 'createLinearGradient' | 'createRadialGradient'>, gradient: Gradient, x: number, y: number, w: number, h: number): CanvasGradient {
  const cx = x + w / 2;
  const cy = y + h / 2;
  let fill: CanvasGradient;
  if (gradient.type === 'radial') {
    fill = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.hypot(w, h) / 2);
  } else {
    const angle = (gradient.angleDeg * Math.PI) / 180;
    const half = (Math.abs(w * Math.sin(angle)) + Math.abs(h * Math.cos(angle))) / 2;
    const dx = Math.sin(angle) * half;
    const dy = -Math.cos(angle) * half;
    fill = ctx.createLinearGradient(cx - dx, cy - dy, cx + dx, cy + dy);
  }
  const last = gradient.stops.length - 1;
  gradient.stops.forEach((stop, i) => fill.addColorStop(Math.min(1, Math.max(0, stop.at ?? i / last)), stop.color));
  return fill;
}

/** Page pixels map to this many canvas pixels when tiling a site's background image. */
export function paintSurface(ctx: PaintContext, surface: Surface, x: number, y: number, w: number, h: number, images: ImageLookup, tileScale = 1): void {
  ctx.fillStyle = surface.color;
  ctx.fillRect(x, y, w, h);
  if (surface.gradient) {
    ctx.fillStyle = canvasGradient(ctx, surface.gradient, x, y, w, h);
    ctx.fillRect(x, y, w, h);
  }
  const image = surface.image && images(surface.image.src);
  if (!surface.image || !image) return;
  const natural = naturalSize(image);
  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  if (surface.image.repeat) {
    const tileW = Math.max(24, (surface.image.widthPx || natural.width) * tileScale);
    const tileH = Math.max(24, (surface.image.heightPx || natural.height) * tileScale);
    for (let ty = y; ty < y + h; ty += tileH) {
      for (let tx = x; tx < x + w; tx += tileW) ctx.drawImage(image as CanvasImageSource, tx, ty, tileW, tileH);
    }
  } else {
    const fit = coverFit(natural.width, natural.height, x, y, w, h);
    ctx.drawImage(image as CanvasImageSource, fit.x, fit.y, fit.width, fit.height);
  }
  ctx.restore();
}

function clearShadow(ctx: PaintContext): void {
  ctx.shadowColor = 'transparent';
  ctx.shadowBlur = 0;
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = 0;
}

function paintBox(ctx: PaintContext, item: BoxItem, images: ImageLookup): void {
  const { x, y, width, height, radius, surface, edges, shadow } = item;
  if (shadow && surface) {
    ctx.shadowColor = shadow.color;
    ctx.shadowBlur = shadow.blur;
    ctx.shadowOffsetX = shadow.x;
    ctx.shadowOffsetY = shadow.y;
    ctx.fillStyle = surface.color;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radius);
    ctx.fill();
    clearShadow(ctx);
  }
  if (surface) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radius);
    ctx.clip();
    paintSurface(ctx, surface, x, y, width, height, images);
    ctx.restore();
  }
  const { top, right, bottom, left } = edges;
  const uniform = top && right && bottom && left && top.width === right.width && top.width === bottom.width && top.width === left.width && top.color === right.color && top.color === bottom.color && top.color === left.color;
  if (uniform) {
    ctx.strokeStyle = top.color;
    ctx.lineWidth = top.width;
    ctx.beginPath();
    ctx.roundRect(x + top.width / 2, y + top.width / 2, width - top.width, height - top.width, radius);
    ctx.stroke();
    return;
  }
  const side = (color: string, sx: number, sy: number, sw: number, sh: number) => {
    ctx.fillStyle = color;
    ctx.fillRect(sx, sy, sw, sh);
  };
  if (top) side(top.color, x, y, width, top.width);
  if (bottom) side(bottom.color, x, y + height - bottom.width, width, bottom.width);
  if (left) side(left.color, x, y, left.width, height);
  if (right) side(right.color, x + width - right.width, y, right.width, height);
}

function paintText(ctx: PaintContext, item: TextItem): void {
  const size = item.sizePx ?? 0;
  if (item.background) {
    const pad = Math.max(4, size * 0.18);
    ctx.fillStyle = item.background;
    ctx.beginPath();
    ctx.roundRect(item.x - pad, item.y - size * 0.95, item.width + pad * 2, size * 1.3, item.backgroundRadiusPx ?? 0);
    ctx.fill();
  }
  if (item.keycap) {
    // A key on a keyboard: a rounded cap in the text's own colour, faint inside, firmer at the edge.
    // Snug, so that keys either side of a "+" don't run into it.
    const pad = Math.max(3, size * 0.1);
    const [x, y, w, h] = [item.x - pad, item.y - size * 0.9, item.width + pad * 2, size * 1.2];
    ctx.save();
    ctx.globalAlpha = 0.1;
    ctx.fillStyle = item.color;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, size * 0.22);
    ctx.fill();
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = item.color;
    ctx.lineWidth = Math.max(1.5, size * 0.07);
    ctx.stroke();
    ctx.restore();
  }
  ctx.font = item.font;
  ctx.fillStyle = item.color;
  if (item.letterSpacingPx) ctx.letterSpacing = `${item.letterSpacingPx}px`;
  if (item.shadow) {
    ctx.shadowColor = item.shadow.color;
    ctx.shadowBlur = item.shadow.blur;
    ctx.shadowOffsetX = item.shadow.x;
    ctx.shadowOffsetY = item.shadow.y;
  }
  ctx.fillText(item.text, item.x, item.y);
  if (item.shadow) clearShadow(ctx);
  if (item.letterSpacingPx) ctx.letterSpacing = '0px';
  if (item.underline) ctx.fillRect(item.x, item.y + 4, item.width, 2);
  if (item.strike) ctx.fillRect(item.x, item.y - size * 0.3, item.width, 2);
}

function paintImage(ctx: PaintContext, item: ImageItem, images: ImageLookup, background: string): void {
  const image = images(item.src);
  if (image) {
    if (item.backdrop) {
      ctx.fillStyle = item.backdrop;
      ctx.fillRect(item.x, item.y, item.width, item.height);
    }
    const natural = naturalSize(image);
    // Fills its frame, trimming the edges if it's a little off. Only one that's far off is fitted
    // inside instead, as filling would cut away too much of it.
    const fills = item.cover || !item.backdrop && fillsFrame(natural.width, natural.height, item.width, item.height);
    const fit = (fills ? coverFit : containFit)(natural.width, natural.height, item.x, item.y, item.width, item.height);
    const clipped = fills || !!item.radius;
    if (clipped) {
      ctx.save();
      ctx.beginPath();
      ctx.roundRect(item.x, item.y, item.width, item.height, item.radius ?? 0);
      ctx.clip();
    }
    ctx.drawImage(image as CanvasImageSource, fit.x, fit.y, fit.width, fit.height);
    if (clipped) ctx.restore();
    return;
  }
  if (item.optional) return;
  // Not loaded (yet, or ever): a quiet placeholder carrying the page's own alt text.
  ctx.fillStyle = blend(background, ensureContrast('#808080', background, 2), 0.25);
  ctx.fillRect(item.x, item.y, item.width, item.height);
  if (item.alt) {
    const size = Math.max(16, Math.min(28, item.height / 6));
    const lines = layoutRuns(
      [{ text: item.alt, style: { color: '', fontFamily: 'sans-serif', fontSizePx: size, fontWeight: 400, italic: false } }],
      { width: item.width - 20, measure: measureWith(ctx), sizeFor: () => size, colorFor: () => ensureContrast('#808080', background, 4.5) },
    );
    let y = item.y + size + 8;
    ctx.font = `${size}px sans-serif`;
    ctx.fillStyle = ensureContrast('#808080', background, 4.5);
    for (const line of lines) {
      if (y > item.y + item.height) break;
      ctx.fillText(line.fragments.map((f) => f.text).join(''), item.x + 10, y);
      y += line.height;
    }
  }
}

function paintItem(ctx: PaintContext, item: DrawItem, images: ImageLookup, background: string, forms: Map<string, FormBlock>): void {
  switch (item.type) {
    case 'rect':
      ctx.fillStyle = item.color;
      ctx.fillRect(item.x, item.y, item.width, item.height);
      return;
    case 'box':
      return paintBox(ctx, item, images);
    case 'text':
      return paintText(ctx, item);
    case 'image':
      return paintImage(ctx, item, images, background);
    default:
      if (item.type.startsWith('form-')) return paintFormItem(ctx, item, forms);
  }
}

export function paintPoster(ctx: PaintContext, page: PosterPage, images: ImageLookup): void {
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = page.background;
  ctx.fillRect(0, 0, page.pxWidth, page.pxHeight);
  const forms = new Map((page.forms ?? []).map((form) => [form.id, form]));
  for (const item of page.items) paintItem(ctx, item, images, page.background, forms);
  // A form text field edited from a headset takes over its page with typing keys.
  const keyboardForm = focusedFormKeyboard(page.forms);
  if (keyboardForm) paintFormKeyboard(ctx, page, keyboardForm);
}

/** Every image a poster shows, in items or as box backgrounds. */
export function posterImageSources(page: PosterPage): Set<string> {
  const sources = new Set<string>();
  for (const item of page.items) {
    if (item.type === 'image') sources.add(item.src);
    if (item.type === 'box' && item.surface?.image) sources.add(item.surface.image.src);
  }
  return sources;
}

export interface DoorFace {
  title: string;
  /** Finer print under the title. */
  detail?: string;
  background: string;
  color: string;
  font: string;
  fontWeight?: number;
  logo?: DrawableImage | null;
  /** Shown behind the logo, so that it reads on any door colour. */
  logoBackground?: string;
}

const DETAIL_SIZE = 30;
const DETAIL_LINE_HEIGHT = 1.25;
const DETAIL_MAX_LINES = 4;

/** Centred lines of finer print, ending in an ellipsis if there's too much to fit. */
export function detailLayout(detail: string, font: string, width: number, measure: Measure): { text: string; x: number }[] {
  const css = `400 ${DETAIL_SIZE}px ${font}`;
  const lines: string[] = [];
  let line = '';
  const words = detail.split(/\s+/).filter(Boolean);
  for (let i = 0; i < words.length; i++) {
    const next = line ? `${line} ${words[i]}` : words[i];
    if (measure(next, css) <= width || !line) {
      line = next;
      continue;
    }
    lines.push(line);
    line = words[i];
  }
  if (line) lines.push(line);
  if (lines.length > DETAIL_MAX_LINES) {
    lines.length = DETAIL_MAX_LINES;
    let last = lines[DETAIL_MAX_LINES - 1];
    while (measure(`${last}…`, css) > width && last.includes(' ')) last = last.slice(0, last.lastIndexOf(' '));
    lines[DETAIL_MAX_LINES - 1] = `${last}…`;
  }
  return lines.map((text) => ({ text, x: Math.max(0, (width - measure(text, css)) / 2) }));
}

export const DOOR_PX_WIDTH = 512;
export const DOOR_PX_HEIGHT = 980;

const MIN_DOOR_TITLE_PX = 14;

/** Where a door's words go: inside the lower panel, clear of its border. */
export function doorTextBox(): { x: number; y: number; width: number; height: number } {
  const top = DOOR_PX_HEIGHT / 2 + 16;
  const bottom = DOOR_PX_HEIGHT - 24;
  const inset = 24;
  return { x: 48, y: top + inset, width: DOOR_PX_WIDTH - 96, height: bottom - top - inset * 2 };
}

/** A panelled door: logo in the upper panel, the site's name in the lower. */
export function paintDoor(ctx: PaintContext, face: DoorFace): void {
  const W = DOOR_PX_WIDTH;
  const H = DOOR_PX_HEIGHT;
  ctx.fillStyle = face.background;
  ctx.fillRect(0, 0, W, H);
  // Vertical grain, lightly, so the door's colour reads as painted timber.
  const shade = ensureContrast('#808080', face.background, 1.6);
  ctx.fillStyle = shade;
  ctx.globalAlpha = 0.07;
  for (let x = 6; x < W; x += 7 + ((x * 13) % 19)) ctx.fillRect(x, 0, 1 + (x % 3), H);
  ctx.globalAlpha = 1;
  const panel = blend(face.background, shade, 0.45);
  ctx.strokeStyle = panel;
  ctx.lineWidth = 10;
  ctx.strokeRect(24, 24, W - 48, H / 2 - 40);
  ctx.strokeRect(24, H / 2 + 16, W - 48, H / 2 - 40);

  if (face.logo) {
    if (face.logoBackground) {
      ctx.fillStyle = face.logoBackground;
      ctx.fillRect(44, 44, W - 88, H / 2 - 80);
    }
    const { width, height } = naturalSize(face.logo);
    const fit = containFit(width, height, 60, 60, W - 120, H / 2 - 112);
    ctx.drawImage(face.logo as CanvasImageSource, fit.x, fit.y, fit.width, fit.height);
  }

  // All the words go inside the lower panel, and nothing can be drawn outside it.
  const panelBox = doorTextBox();
  ctx.save();
  ctx.beginPath();
  ctx.rect(panelBox.x, panelBox.y, panelBox.width, panelBox.height);
  ctx.clip();
  const measure = measureWith(ctx);
  const detailLines = face.detail ? detailLayout(face.detail, face.font, panelBox.width, measure) : [];
  const detailHeight = detailLines.length * DETAIL_SIZE * DETAIL_LINE_HEIGHT;
  const box = { ...panelBox, height: panelBox.height - (detailHeight ? detailHeight + 16 : 0) };
  if (detailHeight) {
    ctx.font = `400 ${DETAIL_SIZE}px ${face.font}`;
    ctx.fillStyle = face.color;
    detailLines.forEach((line, i) => {
      const y = panelBox.y + panelBox.height - detailHeight + (i + 0.8) * DETAIL_SIZE * DETAIL_LINE_HEIGHT;
      ctx.fillText(line.text, panelBox.x + line.x, y);
    });
  }
  const style = { color: face.color, fontFamily: face.font, fontSizePx: 64, fontWeight: face.fontWeight ?? 700, italic: false };
  const words = face.title.split(/\s+/).filter(Boolean);
  for (let size = 84; size >= MIN_DOOR_TITLE_PX; size -= 2) {
    const lines = layoutRuns([{ text: face.title, style }], {
      width: box.width,
      measure,
      sizeFor: () => size,
      colorFor: () => face.color,
      align: 'center',
      lineHeight: 1.2,
    });
    const total = lines.reduce((sum, l) => sum + l.height, 0);
    const wordsFit = words.every((word) => measure(word, fontCss(style, size)) <= box.width);
    if ((total <= box.height && wordsFit) || size <= MIN_DOOR_TITLE_PX) {
      let y = box.y + Math.max(0, (box.height - total) / 2);
      ctx.font = fontCss(style, size);
      ctx.fillStyle = face.color;
      for (const line of lines) {
        if (y + line.height > box.y + box.height) break;
        const baseline = y + line.height * 0.75;
        for (const f of line.fragments) ctx.fillText(f.text, box.x + f.x, baseline);
        y += line.height;
      }
      break;
    }
  }
  ctx.restore();
}
