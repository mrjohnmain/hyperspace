/** Inline text layout: word wrapping across styled runs. Measurement is injected. */
import type { Align, InlineRun, Shadow, TextStyle } from '../site/model';

export type Measure = (text: string, font: string) => number;

export interface Fragment {
  text: string;
  x: number;
  width: number;
  font: string;
  color: string;
  sizePx: number;
  href?: string;
  underline?: boolean;
  strike?: boolean;
  letterSpacingPx?: number;
  background?: string;
  backgroundRadiusPx?: number;
  shadow?: Shadow;
}

export interface Line {
  fragments: Fragment[];
  width: number;
  height: number;
  /** Largest font size on the line, used to place the baseline. */
  sizePx: number;
}

export const LINE_HEIGHT = 1.35;

export function fontCss(style: Pick<TextStyle, 'fontFamily' | 'fontWeight' | 'italic'>, sizePx: number): string {
  return `${style.italic ? 'italic ' : ''}${style.fontWeight} ${sizePx}px ${style.fontFamily}`;
}

export interface InlineOptions {
  width: number;
  measure: Measure;
  sizeFor: (style: TextStyle) => number;
  colorFor: (run: InlineRun) => string;
  align?: Align;
  lineHeight?: number;
}

function spacingPx(style: TextStyle, sizePx: number): number {
  return (style.letterSpacingEm ?? 0) * sizePx;
}

/** Breaks a word wider than the column into pieces that fit. */
function breakWord(word: string, font: string, width: number, measure: Measure): string[] {
  const pieces: string[] = [];
  let piece = '';
  for (const ch of word) {
    if (piece && measure(piece + ch, font) > width) {
      pieces.push(piece);
      piece = ch;
    } else {
      piece += ch;
    }
  }
  if (piece) pieces.push(piece);
  return pieces;
}

/** Lays out runs into lines with fragment x-positions relative to the column. */
export function layoutRuns(runs: InlineRun[], options: InlineOptions): Line[] {
  const { width, measure, sizeFor, colorFor, align = 'left', lineHeight = LINE_HEIGHT } = options;
  const lines: Line[] = [];
  let current: Fragment[] = [];
  let cursor = 0;
  let lastRun: InlineRun | null = null;
  const heights = new Map<Fragment, number>();
  const widthOf = (text: string, font: string, spacing = 0) => measure(text, font) + spacing * text.length;

  const finishLine = () => {
    while (current.length) {
      const last = current[current.length - 1];
      const trimmed = last.text.replace(/\s+$/, '');
      if (trimmed) {
        if (trimmed !== last.text) {
          last.text = trimmed;
          last.width = widthOf(trimmed, last.font, last.letterSpacingPx);
        }
        break;
      }
      current.pop();
    }
    const sizePx = current.reduce((max, f) => Math.max(max, f.sizePx), 0);
    const height = current.reduce((max, f) => Math.max(max, f.sizePx * (heights.get(f) ?? lineHeight)), 0);
    const lineWidth = current.length ? current[current.length - 1].x + current[current.length - 1].width : 0;
    const shift = align === 'center' ? (width - lineWidth) / 2 : align === 'right' ? width - lineWidth : 0;
    if (shift > 0) current.forEach((f) => (f.x += shift));
    lines.push({ fragments: current, width: lineWidth, height, sizePx });
    current = [];
    cursor = 0;
  };

  const append = (text: string, run: InlineRun, font: string, sizePx: number) => {
    const spacing = spacingPx(run.style, sizePx);
    const last = current[current.length - 1];
    if (last && lastRun === run && last.font === font) {
      last.text += text;
      last.width = widthOf(last.text, font, spacing);
      cursor = last.x + last.width;
      return;
    }
    const w = widthOf(text, font, spacing);
    const { style } = run;
    const scale = sizePx / (style.fontSizePx || sizePx);
    const fragment: Fragment = {
      text,
      x: cursor,
      width: w,
      font,
      color: colorFor(run),
      sizePx,
      underline: style.underline ?? !!run.href,
      ...(run.href ? { href: run.href } : {}),
      ...(style.strike ? { strike: true } : {}),
      ...(spacing ? { letterSpacingPx: spacing } : {}),
      ...(style.background ? { background: style.background } : {}),
      ...(style.backgroundRadiusPx ? { backgroundRadiusPx: style.backgroundRadiusPx * scale } : {}),
      ...(style.shadow ? { shadow: { ...style.shadow, x: style.shadow.x * scale, y: style.shadow.y * scale, blur: style.shadow.blur * scale } } : {}),
    };
    if (style.lineHeight) heights.set(fragment, style.lineHeight);
    current.push(fragment);
    lastRun = run;
    cursor += w;
  };

  for (const run of runs) {
    const sizePx = sizeFor(run.style);
    const font = fontCss(run.style, sizePx);
    if (run.text === '\n') {
      if (!current.length) {
        lines.push({ fragments: [], width: 0, height: sizePx * (run.style.lineHeight ?? lineHeight), sizePx });
      } else {
        finishLine();
      }
      continue;
    }
    for (const token of run.text.split(/(\s+)/)) {
      if (!token) continue;
      if (/^\s+$/.test(token)) {
        if (current.length) append(' ', run, font, sizePx);
        continue;
      }
      const w = widthOf(token, font, spacingPx(run.style, sizePx));
      if (cursor + w <= width) {
        append(token, run, font, sizePx);
        continue;
      }
      if (current.length) finishLine();
      if (w <= width) {
        append(token, run, font, sizePx);
        continue;
      }
      const pieces = breakWord(token, font, width, measure);
      pieces.forEach((piece, i) => {
        append(piece, run, font, sizePx);
        if (i < pieces.length - 1) finishLine();
      });
    }
  }
  if (current.length) finishLine();
  return lines;
}

/** Lays out preformatted text, keeping spacing and wrapping only lines too long to fit. */
export function layoutPreformatted(text: string, font: string, sizePx: number, color: string, width: number, measure: Measure): Line[] {
  const lines: Line[] = [];
  for (const raw of text.split('\n')) {
    const expanded = raw.replace(/\t/g, '    ');
    const pieces = measure(expanded, font) <= width ? [expanded] : breakWord(expanded, font, width, measure);
    for (const piece of pieces) {
      const w = measure(piece, font);
      lines.push({
        fragments: piece ? [{ text: piece, x: 0, width: w, font, color, sizePx }] : [],
        width: w,
        height: sizePx * LINE_HEIGHT,
        sizePx,
      });
    }
  }
  return lines;
}
