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
  /** How far above the line's baseline it sits, for superscript (and below, for subscript). */
  raise?: number;
  keycap?: boolean;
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

const graphemes = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;

/** The characters of a word as a reader sees them: a letter with its accents and marks, or a whole emoji. */
function charactersOf(word: string): string[] {
  return graphemes ? Array.from(graphemes.segment(word), (part) => part.segment) : Array.from(word);
}

/** Breaks a word wider than the column into pieces that fit. */
function breakWord(word: string, font: string, width: number, measure: Measure, spacing = 0): string[] {
  const pieces: string[] = [];
  let piece = '';
  for (const ch of charactersOf(word)) {
    const tried = piece + ch;
    if (piece && measure(tried, font) + spacing * tried.length > width) {
      pieces.push(piece);
      piece = ch;
    } else {
      piece += ch;
    }
  }
  if (piece) pieces.push(piece);
  return pieces;
}

/** The widest single word among some runs, which is as narrow as a column holding them can be without breaking a word. */
export function longestWord(runs: InlineRun[], measure: Measure, sizeFor: (style: TextStyle) => number): number {
  let longest = 0;
  let current = 0;
  for (const run of runs) {
    const sizePx = sizeFor(run.style);
    const font = fontCss(run.style, sizePx);
    for (const part of run.text.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) {
        current = 0;
        continue;
      }
      current += measure(part, font) + spacingPx(run.style, sizePx) * part.length;
      longest = Math.max(longest, current);
    }
  }
  return longest;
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
      ...(style.baseline ? { raise: style.baseline === 'super' ? sizePx * 0.5 : -sizePx * 0.25 } : {}),
      ...(style.keycap ? { keycap: true } : {}),
    };
    if (style.lineHeight) heights.set(fragment, style.lineHeight);
    current.push(fragment);
    lastRun = run;
    cursor += w;
  };

  // A word is everything between spaces, however many styles it's in, as "H<sub>2</sub>O" is: it
  // only breaks where there's a space, unless it's too long for a line on its own.
  type Piece = { run: InlineRun; text: string; font: string; sizePx: number; width: number };
  type Token = { kind: 'word'; pieces: Piece[] } | { kind: 'space'; piece: Omit<Piece, 'text' | 'width'> } | { kind: 'break'; run: InlineRun; sizePx: number };
  const tokens: Token[] = [];
  let word: Piece[] | null = null;
  const endWord = () => {
    if (word) tokens.push({ kind: 'word', pieces: word });
    word = null;
  };
  for (const run of runs) {
    const sizePx = sizeFor(run.style);
    const font = fontCss(run.style, sizePx);
    if (run.text === '\n') {
      endWord();
      tokens.push({ kind: 'break', run, sizePx });
      continue;
    }
    for (const part of run.text.split(/(\s+)/)) {
      if (!part) continue;
      if (/^\s+$/.test(part)) {
        endWord();
        tokens.push({ kind: 'space', piece: { run, font, sizePx } });
        continue;
      }
      (word ??= []).push({ run, text: part, font, sizePx, width: widthOf(part, font, spacingPx(run.style, sizePx)) });
    }
  }
  endWord();

  for (const token of tokens) {
    if (token.kind === 'break') {
      if (!current.length) {
        lines.push({ fragments: [], width: 0, height: token.sizePx * (token.run.style.lineHeight ?? lineHeight), sizePx: token.sizePx });
      } else {
        finishLine();
      }
      continue;
    }
    if (token.kind === 'space') {
      if (current.length) append(' ', token.piece.run, token.piece.font, token.piece.sizePx);
      continue;
    }
    const total = token.pieces.reduce((sum, piece) => sum + piece.width, 0);
    if (cursor + total > width && current.length) finishLine();
    if (cursor + total <= width) {
      for (const piece of token.pieces) append(piece.text, piece.run, piece.font, piece.sizePx);
      continue;
    }
    // Too long for a line by itself: broken into pieces that fit.
    for (const piece of token.pieces) {
      if (cursor + piece.width <= width) {
        append(piece.text, piece.run, piece.font, piece.sizePx);
        continue;
      }
      if (current.length) finishLine();
      const parts = piece.width <= width ? [piece.text] : breakWord(piece.text, piece.font, width, measure, spacingPx(piece.run.style, piece.sizePx));
      parts.forEach((part, i) => {
        append(part, piece.run, piece.font, piece.sizePx);
        if (i < parts.length - 1) finishLine();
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
