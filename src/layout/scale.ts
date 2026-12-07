/**
 * Mapping from a page's CSS pixels to the scene. A site's sizes are kept in proportion
 * where that still reads well in a room, and pragmatically clamped where it wouldn't: a
 * 96px hero headline shouldn't fill a wall, nor should 11px small print be illegible.
 */

/** Poster canvas resolution. */
export const PX_PER_M = 600;
export const POSTER_W_M = 1.8;
export const POSTER_MAX_H_M = 2.4;
export const POSTER_PADDING_PX = 54;

/** Body copy height in metres, chosen to be comfortable from about 1.5m in a headset. */
export const BODY_TEXT_M = 0.05;
export const BODY_TEXT_PX = BODY_TEXT_M * PX_PER_M;

const MIN_FONT_RATIO = 0.75;
const MAX_FONT_RATIO = 3;

/** How many page pixels one metre of wall represents when sizing pictures. */
const PAGE_PX_PER_M = 280;
const PICTURE_MIN_W_M = 1.1;
const PICTURE_MAX_W_M = 3.6;
const PICTURE_MAX_H_M = 3;
/** Images narrower than this sit in the text flow; larger ones hang as their own picture. */
export const FLOW_IMAGE_MAX_PX = 180;

/** Poster font size in canvas pixels for a CSS size on a page whose body text is `basePx`. */
export function fontPx(cssPx: number, basePx: number): number {
  const ratio = Math.min(MAX_FONT_RATIO, Math.max(MIN_FONT_RATIO, cssPx / (basePx || 16)));
  return Math.round(BODY_TEXT_PX * ratio);
}

/** World size for a large image, preserving aspect and clamped to what fits on a wall. */
export function pictureSizeM(widthPx: number, heightPx: number): { width: number; height: number } {
  // Unknown dimensions get a typical photo shape; the painter letterboxes within it.
  const w = widthPx > 0 ? widthPx : 800;
  const h = heightPx > 0 ? heightPx : widthPx > 0 ? widthPx * 0.75 : 600;
  const aspect = w / h;
  let width = Math.min(PICTURE_MAX_W_M, Math.max(PICTURE_MIN_W_M, w / PAGE_PX_PER_M));
  let height = width / aspect;
  if (height > PICTURE_MAX_H_M) {
    height = PICTURE_MAX_H_M;
    width = height * aspect;
  }
  return { width, height };
}

/** Size within the poster flow for a small image, doubling for legibility at poster scale. */
export function flowImageSizePx(widthPx: number, heightPx: number, maxWidthPx: number): { width: number; height: number } {
  const w = widthPx > 0 ? widthPx : 64;
  const h = heightPx > 0 ? heightPx : w;
  const width = Math.min(maxWidthPx, w * 2);
  return { width, height: (width * h) / w };
}

/** How much bigger than on its page a picture is shown on a poster, within the poster's width. */
const POSTER_IMAGE_SCALE = 3;

/** Size for an image within a poster's text, so that it stays next to what it goes with. */
export function posterImageSizePx(widthPx: number, heightPx: number, maxWidthPx: number, maxHeightPx: number): { width: number; height: number } {
  const known = widthPx > 0;
  const aspect = known ? widthPx / (heightPx > 0 ? heightPx : widthPx * 0.75) : 4 / 3;
  let width = known ? Math.min(maxWidthPx, widthPx * POSTER_IMAGE_SCALE) : maxWidthPx;
  let height = width / aspect;
  if (height > maxHeightPx) {
    height = maxHeightPx;
    width = height * aspect;
  }
  return { width, height };
}

/** Largest size with the given aspect that fits a box, centred. */
export function containFit(srcW: number, srcH: number, boxX: number, boxY: number, boxW: number, boxH: number) {
  if (srcW <= 0 || srcH <= 0) return { x: boxX, y: boxY, width: boxW, height: boxH };
  const scale = Math.min(boxW / srcW, boxH / srcH);
  const width = srcW * scale;
  const height = srcH * scale;
  return { x: boxX + (boxW - width) / 2, y: boxY + (boxH - height) / 2, width, height };
}
