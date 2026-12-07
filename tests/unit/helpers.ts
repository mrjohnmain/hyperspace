import type { InlineRun, Palette, SiteModel, SiteStyle, TextStyle } from '../../src/site/model';
import type { Measure } from '../../src/layout/text';

/** Deterministic text measure: each character is half the font size wide. */
export const measure: Measure = (text, font) => {
  const size = parseFloat(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? '10');
  return text.length * size * 0.5;
};

export const palette: Palette = {
  background: '#101820',
  surface: '#1c242c',
  text: '#f0f0f0',
  heading: '#ffcc00',
  link: '#66ccff',
  accent: '#aa3322',
};

export const siteStyle: SiteStyle = {
  wall: { color: palette.background },
  nav: { background: palette.accent, color: '#ffffff', fontFamily: 'serif', fontWeight: 700 },
  radiusPx: 0,
  swatches: [],
};

export function style(overrides: Partial<TextStyle> = {}): TextStyle {
  return { color: '#f0f0f0', fontFamily: 'serif', fontSizePx: 16, fontWeight: 400, italic: false, ...overrides };
}

export function run(text: string, overrides: Partial<InlineRun> = {}): InlineRun {
  return { text, style: style(), ...overrides };
}

export function model(overrides: Partial<SiteModel> = {}): SiteModel {
  return {
    url: 'https://site.test/',
    title: 'Test Site',
    palette,
    style: siteStyle,
    fonts: [],
    baseFontPx: 16,
    headingFont: 'serif',
    bodyFont: 'serif',
    blocks: [],
    links: [],
    ...overrides,
  };
}

/** A canvas 2D stand-in that records what's drawn. */
export function recordingContext() {
  const calls: { op: string; args: unknown[]; fillStyle?: unknown; font?: string }[] = [];
  const ctx = {
    fillStyle: '' as unknown,
    strokeStyle: '' as unknown,
    font: '10px serif',
    lineWidth: 1,
    textBaseline: 'alphabetic',
    textAlign: 'left',
    lineCap: 'butt',
    globalAlpha: 1,
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    letterSpacing: '0px',
    calls,
    createLinearGradient: () => ({ addColorStop: () => undefined }),
    createRadialGradient: () => ({ addColorStop: () => undefined }),
    measureText(text: string) {
      return { width: measure(text, ctx.font) };
    },
  } as Record<string, unknown> & { calls: typeof calls; fillStyle: unknown; font: string };
  for (const op of ['fillRect', 'fillText', 'drawImage', 'strokeRect', 'clearRect', 'beginPath', 'moveTo', 'lineTo', 'stroke', 'fill', 'closePath', 'rect', 'roundRect', 'arc', 'clip', 'save', 'restore', 'translate', 'rotate', 'scale']) {
    ctx[op] = (...args: unknown[]) => calls.push({ op, args, fillStyle: ctx.fillStyle, font: ctx.font });
  }
  return ctx as unknown as CanvasRenderingContext2D & { calls: typeof calls };
}
