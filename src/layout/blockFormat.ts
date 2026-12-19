import type { Align, Block, BoxStyle, InlineRun, ParagraphBlock, Surface } from '../site/model';
import { ensureContrast } from '../site/color';
import { fontCss, layoutRuns, type Line, type Measure } from './text';
import { BODY_TEXT_PX, fontPx } from './scale';

export const ACTION_MAX_HEIGHT_CSS_PX = 72;
export const ACTION_MIN_HEIGHT_RATIO = 1.45;
export const ACTION_MAX_HEIGHT_PX = BODY_TEXT_PX * 2.3;
const MIN_PAD_CSS_PX = 5;
const FALLBACK_PAD_RATIO = 0.82;
const CONTENT_LINE_HEIGHT = 1.12;
const MAX_PAD_RATIO = 1.55;
const MIN_PAD_RATIO = 0.48;

export interface ActionBoxEvidence {
  href: string;
  label: string;
  align: Align;
  surface: Surface;
  box: BoxStyle;
  maxCssHeight: number;
}

export interface ActionBoxGeom {
  left: number;
  width: number;
  scale: number;
}

export interface ActionBoxLayout extends ActionBoxEvidence {
  x: number;
  width: number;
  height: number;
  textX: number;
  textWidth: number;
  padLeft: number;
  padRight: number;
  radiusPx: number;
  textHeight: number;
  lines: Line[];
}

function runsText(runs: readonly InlineRun[]): string {
  return runs.map((run) => run.text).join('').replace(/\s+/g, ' ').trim();
}

function actionLink(runs: readonly InlineRun[]): { href: string; label: string } | null {
  const meaningful = runs.filter((run) => run.text.trim());
  if (!meaningful.length) return null;
  const href = meaningful[0].href;
  if (!href || !meaningful.every((run) => run.href === href)) return null;
  return { href, label: runsText(runs) };
}

function isOpaqueFill(box: BoxStyle | undefined): box is BoxStyle & { filled: true } {
  return !!box?.filled && !box.surface.gradient && !box.surface.image;
}

function lineHeightPx(runs: readonly InlineRun[], fontSizePx: number): number | undefined {
  const ratios = runs.map((run) => run.style.lineHeight ?? 0);
  const ratio = Math.max(0, ...ratios);
  return ratio > 0 ? ratio * fontSizePx : undefined;
}

function largestFontPx(runs: readonly InlineRun[]): number {
  return Math.max(1, ...runs.filter((run) => run.text.trim()).map((run) => run.style.fontSizePx || 16));
}

export function analyseActionBox(block: Block): ActionBoxEvidence | null {
  if (block.kind !== 'paragraph') return null;
  const paragraph = block as ParagraphBlock;
  const link = actionLink(paragraph.runs);
  if (!link || (paragraph.align !== 'center' && !paragraph.control) || !isOpaqueFill(paragraph.box)) return null;
  const box = paragraph.box;
  const fontSizePx = largestFontPx(paragraph.runs);
  const metrics = box.metrics;
  const padX = Math.max(metrics?.paddingPx?.left ?? 0, metrics?.paddingPx?.right ?? 0);
  const padY = Math.max(metrics?.paddingPx?.top ?? 0, metrics?.paddingPx?.bottom ?? 0);
  const inferredLineHeight = lineHeightPx(paragraph.runs, fontSizePx);
  const rawMetricsHeight = metrics?.heightPx;
  const usableHeight = rawMetricsHeight !== undefined && Number.isFinite(rawMetricsHeight) && rawMetricsHeight > 0 ? rawMetricsHeight : undefined;
  const estimatedHeight = usableHeight ?? (
    inferredLineHeight !== undefined
      ? inferredLineHeight
      : padY > 0
        ? fontSizePx * 1.2 + padY * 2
        : undefined
  );
  const height = estimatedHeight;
  if (height !== undefined && height > ACTION_MAX_HEIGHT_CSS_PX) return null;
  const padded = padX >= MIN_PAD_CSS_PX || padY >= 2 || (inferredLineHeight !== undefined && inferredLineHeight >= fontSizePx * 1.45);
  if (!padded) return null;
  return {
    ...link,
    align: paragraph.align,
    surface: { color: box.surface.color },
    box,
    maxCssHeight: ACTION_MAX_HEIGHT_CSS_PX,
  };
}

function naturalWidth(runs: readonly InlineRun[], measure: Measure, basePx: number): number {
  return runs.reduce((sum, run) => {
    if (!run.text) return sum;
    const size = fontPx(run.style.fontSizePx, basePx);
    const spacing = (run.style.letterSpacingEm ?? 0) * size * run.text.length;
    return sum + measure(run.text, fontCss(run.style, size)) + spacing;
  }, 0);
}

function actionPadding(evidence: ActionBoxEvidence, fontSize: number, scale: number): { left: number; right: number } {
  const padding = evidence.box.metrics?.paddingPx;
  const fallback = fontSize * FALLBACK_PAD_RATIO;
  const clamp = (value: number | undefined): number => {
    if (value === undefined || !Number.isFinite(value) || value <= 0) return fallback;
    return Math.min(fontSize * MAX_PAD_RATIO, Math.max(fontSize * MIN_PAD_RATIO, value * scale));
  };
  if (!padding) return { left: fallback, right: fallback };
  return { left: clamp(padding.left), right: clamp(padding.right) };
}

function actionHeight(evidence: ActionBoxEvidence, fontSize: number, contentHeight: number, scale: number): number {
  const metricsHeight = evidence.box.metrics?.heightPx;
  const inferred = metricsHeight !== undefined && Number.isFinite(metricsHeight) && metricsHeight > 0
    ? metricsHeight * scale
    : fontSize * 1.78;
  const min = Math.max(fontSize * ACTION_MIN_HEIGHT_RATIO, contentHeight);
  return Math.min(Math.max(inferred, min), Math.max(min, ACTION_MAX_HEIGHT_PX));
}

export function layoutActionBox(
  block: Block,
  geom: ActionBoxGeom,
  measure: Measure,
  basePx: number,
): ActionBoxLayout | null {
  const evidence = analyseActionBox(block);
  if (!evidence || !(geom.width > 0)) return null;
  const paragraph = block as ParagraphBlock;
  const fontSize = Math.max(...paragraph.runs.filter((run) => run.text.trim()).map((run) => fontPx(run.style.fontSizePx, basePx)));
  const padding = actionPadding(evidence, fontSize, geom.scale);
  const natural = naturalWidth(paragraph.runs, measure, basePx);
  const availableText = Math.max(1, geom.width - padding.left - padding.right);
  const textWidth = Math.min(Math.ceil(natural) + 2, availableText);
  const width = Math.min(geom.width, textWidth + padding.left + padding.right);
  const contentRuns = paragraph.runs.map((run) => ({ ...run, style: { ...run.style, lineHeight: undefined } }));
  const lines = layoutRuns(contentRuns, {
    width: textWidth,
    measure,
    sizeFor: (style) => fontPx(style.fontSizePx, basePx),
    colorFor: (run) => ensureContrast(run.style.color, run.style.background ?? evidence.surface.color, 3),
    align: evidence.align,
    lineHeight: CONTENT_LINE_HEIGHT,
  });
  const textHeight = lines.reduce((sum, line) => sum + line.height, 0);
  const height = actionHeight(evidence, fontSize, textHeight + fontSize * 0.42, geom.scale);
  const x = evidence.align === 'center'
    ? geom.left + (geom.width - width) / 2
    : evidence.align === 'right'
      ? geom.left + geom.width - width
      : geom.left;
  const radiusPx = Math.min(60, Math.max(0, evidence.box.radiusPx * geom.scale));
  return {
    ...evidence,
    x,
    width,
    height,
    textX: x + padding.left,
    textWidth,
    padLeft: padding.left,
    padRight: padding.right,
    radiusPx,
    textHeight,
    lines,
  };
}

export interface BackdropBlock {
  background?: string;
  box?: BoxStyle;
}

export interface BackdropResolution {
  paint?: Surface;
  base?: string;
  contrast: string | null;
  outer?: string;
}

function outerFill(box: BoxStyle | undefined): string | undefined {
  const backdrop = box?.backdrop;
  return backdrop?.wide && backdrop.color !== box?.surface.color ? backdrop.color : undefined;
}

export function resolveBackdrop(block: BackdropBlock, posterBg: string): BackdropResolution {
  const box = block.box;
  const outer = outerFill(box);
  const decorations = outer ? { outer } : {};
  if (box?.filled) {
    if (box.surface.image) return { paint: box.surface, contrast: null, ...decorations };
    if (box.surface.gradient) {
      const stops = box.surface.gradient.stops;
      return {
        paint: box.surface,
        contrast: stops.length ? stops[Math.floor(stops.length / 2)].color : box.surface.color,
        ...decorations,
      };
    }
    return { paint: box.surface, contrast: box.surface.color, ...decorations };
  }
  const base = block.background;
  return {
    ...(base ? { base } : {}),
    contrast: base ?? posterBg,
    ...decorations,
  };
}

export function scaleEdges(edges: BoxStyle['edges'], scale: number, maxEdgePx: number): BoxStyle['edges'] {
  const scaled: BoxStyle['edges'] = {};
  for (const side of ['top', 'right', 'bottom', 'left'] as const) {
    const edge = edges[side];
    if (!edge) continue;
    scaled[side] = {
      color: edge.color,
      width: Math.min(maxEdgePx, Math.max(1, edge.width * scale)),
    };
  }
  return scaled;
}
