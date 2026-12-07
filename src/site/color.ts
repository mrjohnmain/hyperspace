/** Colour parsing and contrast helpers. Components are 0-255; alpha is 0-1. */

export interface RGBA {
  r: number;
  g: number;
  b: number;
  a: number;
}

const NAMED: Record<string, RGBA> = {
  transparent: { r: 0, g: 0, b: 0, a: 0 },
  black: { r: 0, g: 0, b: 0, a: 1 },
  white: { r: 255, g: 255, b: 255, a: 1 },
  red: { r: 255, g: 0, b: 0, a: 1 },
  green: { r: 0, g: 128, b: 0, a: 1 },
  blue: { r: 0, g: 0, b: 255, a: 1 },
  gray: { r: 128, g: 128, b: 128, a: 1 },
  grey: { r: 128, g: 128, b: 128, a: 1 },
};

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Splits `a b c / d` or `a, b, c, d` into tokens. */
function components(body: string): string[] {
  return body
    .replace(/\s*\/\s*/g, ' ')
    .split(/[\s,]+/)
    .filter(Boolean);
}

function channel(token: string): number {
  return token.endsWith('%') ? (parseFloat(token) / 100) * 255 : parseFloat(token);
}

function alpha(token: string | undefined): number {
  if (token === undefined || token === 'none') return 1;
  return clamp(token.endsWith('%') ? parseFloat(token) / 100 : parseFloat(token), 0, 1);
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

const linearToSrgb = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * Math.pow(c, 1 / 2.4) - 0.055);

function oklabToRgb(L: number, a: number, b: number): [number, number, number] {
  const l = Math.pow(L + 0.3963377774 * a + 0.2158037573 * b, 3);
  const m = Math.pow(L - 0.1055613458 * a - 0.0638541728 * b, 3);
  const s = Math.pow(L - 0.0894841775 * a - 1.291485548 * b, 3);
  return [
    linearToSrgb(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s) * 255,
    linearToSrgb(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s) * 255,
    linearToSrgb(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s) * 255,
  ];
}

const unit = (t: string) => (t === 'none' ? 0 : t.endsWith('%') ? parseFloat(t) / 100 : parseFloat(t));

function build([r, g, b]: [number, number, number], a: number): RGBA {
  return { r: clamp(Math.round(r), 0, 255), g: clamp(Math.round(g), 0, 255), b: clamp(Math.round(b), 0, 255), a };
}

/** Parses the colour syntaxes getComputedStyle can return. Returns null when unrecognised. */
export function parseColor(input: string | null | undefined): RGBA | null {
  if (!input) return null;
  const str = input.trim().toLowerCase();
  if (NAMED[str]) return { ...NAMED[str] };

  const hex = /^#([0-9a-f]{3,8})$/.exec(str)?.[1];
  if (hex) {
    if (hex.length === 3 || hex.length === 4) {
      const [r, g, b, a = 'ff'] = hex.split('').map((c) => c + c);
      return { r: parseInt(r, 16), g: parseInt(g, 16), b: parseInt(b, 16), a: parseInt(a, 16) / 255 };
    }
    if (hex.length === 6 || hex.length === 8) {
      const a = hex.length === 8 ? parseInt(hex.slice(6, 8), 16) / 255 : 1;
      return { r: parseInt(hex.slice(0, 2), 16), g: parseInt(hex.slice(2, 4), 16), b: parseInt(hex.slice(4, 6), 16), a };
    }
    return null;
  }

  const fn = /^([a-z]+)\((.*)\)$/.exec(str);
  if (!fn) return null;
  const parts = components(fn[2]);
  switch (fn[1]) {
    case 'rgb':
    case 'rgba':
      if (parts.length < 3) return null;
      return build([channel(parts[0]), channel(parts[1]), channel(parts[2])], alpha(parts[3]));
    case 'hsl':
    case 'hsla':
      if (parts.length < 3) return null;
      return build(hslToRgb(((parseFloat(parts[0]) % 360) + 360) % 360, unit(parts[1]), unit(parts[2])), alpha(parts[3]));
    case 'color':
      if (parts[0] !== 'srgb' || parts.length < 4) return null;
      return build([unit(parts[1]) * 255, unit(parts[2]) * 255, unit(parts[3]) * 255], alpha(parts[4]));
    case 'oklab':
      if (parts.length < 3) return null;
      return build(oklabToRgb(unit(parts[0]), parseFloat(parts[1]) || 0, parseFloat(parts[2]) || 0), alpha(parts[3]));
    case 'oklch': {
      if (parts.length < 3) return null;
      const c = parseFloat(parts[1]) || 0;
      const h = ((parseFloat(parts[2]) || 0) * Math.PI) / 180;
      return build(oklabToRgb(unit(parts[0]), c * Math.cos(h), c * Math.sin(h)), alpha(parts[3]));
    }
    default:
      return null;
  }
}

export function toHex({ r, g, b }: RGBA): string {
  return '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}

export function hexToRgba(hex: string): RGBA {
  return parseColor(hex) ?? { r: 0, g: 0, b: 0, a: 1 };
}

/** Flattens a translucent colour onto an opaque backdrop. */
export function composite(fg: RGBA, bg: RGBA): RGBA {
  const mix = (f: number, b: number) => Math.round(f * fg.a + b * (1 - fg.a));
  return { r: mix(fg.r, bg.r), g: mix(fg.g, bg.g), b: mix(fg.b, bg.b), a: 1 };
}

/** Interpolates from a to b in sRGB, returning hex. */
export function blend(a: string, b: string, t: number): string {
  const x = hexToRgba(a);
  const y = hexToRgba(b);
  const mix = (p: number, q: number) => Math.round(p + (q - p) * t);
  return toHex({ r: mix(x.r, y.r), g: mix(x.g, y.g), b: mix(x.b, y.b), a: 1 });
}

export function luminance(c: RGBA): number {
  const lin = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

/** WCAG contrast ratio between two colours (1-21). */
export function contrast(a: string, b: string): number {
  const la = luminance(hexToRgba(a));
  const lb = luminance(hexToRgba(b));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Black or white, whichever reads better on `bg`. */
export function readableOn(bg: string): string {
  return contrast('#ffffff', bg) >= contrast('#000000', bg) ? '#ffffff' : '#000000';
}

/**
 * Keeps the site's colour unless it would be unreadable in VR, then nudges it just far
 * enough toward black or white to reach `min`.
 */
export function ensureContrast(fg: string, bg: string, min = 3): string {
  if (contrast(fg, bg) >= min) return fg;
  const target = readableOn(bg);
  for (let t = 0.1; t < 1; t += 0.1) {
    const candidate = blend(fg, target, t);
    if (contrast(candidate, bg) >= min) return candidate;
  }
  return target;
}
