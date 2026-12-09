/** Parsers for the computed CSS values that carry a site's texture. */
import { composite, parseColor, toHex, type RGBA } from './color';
import type { Gradient, Shadow } from './model';

/** Splits on a separator, ignoring any inside parentheses or quotes. */
export function splitTopLevel(value: string, separator = ','): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quote = '';
  let current = '';
  for (const ch of value) {
    if (quote) {
      if (ch === quote) quote = '';
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '(') {
      depth++;
    } else if (ch === ')') {
      depth--;
    } else if (depth === 0 && ch === separator) {
      parts.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current.trim());
  return parts;
}

const SIDE_ANGLES: Record<string, number> = {
  'to top': 0,
  'to top right': 45,
  'to right top': 45,
  'to right': 90,
  'to bottom right': 135,
  'to right bottom': 135,
  'to bottom': 180,
  'to bottom left': 225,
  'to left bottom': 225,
  'to left': 270,
  'to top left': 315,
  'to left top': 315,
};

function parseAngle(token: string): number | null {
  const named = SIDE_ANGLES[token.toLowerCase().replace(/\s+/g, ' ')];
  if (named !== undefined) return named;
  const m = /^(-?[\d.]+)(deg|rad|turn|grad)$/i.exec(token);
  if (!m) return null;
  const value = parseFloat(m[1]);
  switch (m[2].toLowerCase()) {
    case 'rad':
      return (value * 180) / Math.PI;
    case 'turn':
      return value * 360;
    case 'grad':
      return value * 0.9;
    default:
      return value;
  }
}

/** Reads a colour stop, whose colour may hold spaces: `rgb(1 2 3) 50%`. */
function parseStop(token: string, backdrop: RGBA): { color: string; at: number | null } | null {
  const pieces = splitTopLevel(token, ' ');
  const colour = parseColor(pieces[0]);
  if (!colour) return null;
  const position = pieces[1]?.endsWith('%') ? parseFloat(pieces[1]) / 100 : null;
  return { color: toHex(composite(colour, backdrop)), at: position };
}

/** Parses linear and radial gradients; translucent stops are flattened onto the backdrop. */
export function parseGradient(value: string, backdrop: RGBA): Gradient | null {
  const m = /^(repeating-)?(linear|radial)-gradient\((.*)\)$/is.exec(value.trim());
  if (!m || m[1]) return null;
  const parts = splitTopLevel(m[3]);
  let angleDeg = 180;
  if (m[2].toLowerCase() === 'linear') {
    const angle = parts[0] ? parseAngle(parts[0]) : null;
    if (angle !== null) {
      angleDeg = angle;
      parts.shift();
    }
  } else if (parts[0] && !parseColor(splitTopLevel(parts[0], ' ')[0])) {
    parts.shift(); // Shape and position; everything is treated as centred.
  }
  const stops = parts.map((p) => parseStop(p, backdrop)).filter((s) => s !== null);
  if (stops.length < 2) return null;
  return { type: m[2].toLowerCase() as Gradient['type'], angleDeg, stops };
}

export type BackgroundLayer = { kind: 'url'; src: string } | { kind: 'gradient'; gradient: Gradient };

/** The topmost usable layer of a computed background-image. */
export function parseBackgroundLayer(value: string | undefined, backdrop: RGBA): BackgroundLayer | null {
  if (!value || value === 'none') return null;
  for (const layer of splitTopLevel(value)) {
    // Quoted, as computed values are, a URL can hold parentheses.
    const m = /^url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]+))\s*\)$/i.exec(layer);
    const url = m && (m[1] ?? m[2] ?? m[3]);
    if (url) return { kind: 'url', src: url };
    const gradient = parseGradient(layer, backdrop);
    if (gradient) return { kind: 'gradient', gradient };
  }
  return null;
}

/** First layer of a computed box-shadow or text-shadow. Colour may come first or last. */
export function parseShadow(value: string | undefined, backdrop?: RGBA): Shadow | null {
  if (!value || value === 'none') return null;
  const first = splitTopLevel(value)[0];
  if (!first || /\binset\b/.test(first)) return null;
  const tokens = splitTopLevel(first, ' ');
  const colourToken = tokens.find((t) => parseColor(t));
  const lengths = tokens.filter((t) => t !== colourToken).map((t) => parseFloat(t)).filter((n) => !Number.isNaN(n));
  if (lengths.length < 2) return null;
  const colour = parseColor(colourToken ?? '#000000') as RGBA;
  if (colour.a === 0) return null;
  const color = backdrop ? toHex(composite(colour, backdrop)) : `rgba(${colour.r}, ${colour.g}, ${colour.b}, ${colour.a})`;
  return { x: lengths[0], y: lengths[1], blur: lengths[2] ?? 0, color };
}

/** Pixel dimensions from background-size; 0 means use the image's own size. */
export function parseBackgroundSize(value: string | undefined): { widthPx: number; heightPx: number } {
  const [w, h] = (value ?? '').split(/\s+/);
  const px = (token: string | undefined) => (token?.endsWith('px') ? parseFloat(token) : 0);
  return { widthPx: px(w), heightPx: px(h) };
}
