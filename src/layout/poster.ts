/**
 * Paginates a page's blocks into posters. A poster is a list of absolute draw items on a
 * canvas, plus clickable hotspots. Pure: it needs only a text measuring function.
 */
import { blend, contrast, ensureContrast, readableOn } from '../site/color';
import type { Block, BoxStyle, CodeBlock, DefinitionsBlock, FormBlock, HeadingBlock, ImageBlock, InlineRun, LinkCard, LinkGridBlock, ListBlock, Palette, Shadow, SiteModel, Surface, TableBlock, TextStyle } from '../site/model';
import {
  BODY_TEXT_PX,
  FLOW_IMAGE_MAX_PX,
  flowImageSizePx,
  posterImageSizePx,
  fontPx,
  pictureSizeM,
  POSTER_MAX_H_M,
  POSTER_PADDING_PX,
  POSTER_W_M,
  PX_PER_M,
} from './scale';
import { compactBlocks } from './compact';
import { fontCss, layoutPreformatted, layoutRuns, longestWord, type Fragment, type Line, type Measure } from './text';
import { layoutForm, type FormHotspot, type FormItem, type FormLayoutRow } from './formLayout';
import { layoutActionBox, resolveBackdrop, scaleEdges, type ActionBoxLayout } from './blockFormat';

export type {
  FormActionItem,
  FormButtonIntent,
  FormChrome,
  FormControlItem,
  FormControlKind,
  FormFont,
  FormGroupItem,
  FormHeadingItem,
  FormHotspot,
  FormHotspotKind,
  FormItem,
  FormNoteItem,
  FormOptionLayout,
  FormRect,
  FormSelectMode,
  FormStatusItem,
  FormTextLine,
} from './formLayout';
export { effectiveOptions, effectiveStatus, hitTestFormPage, resolveControlState, selectPresentation } from './formLayout';

export type RectItem = { type: 'rect'; x: number; y: number; width: number; height: number; color: string };

export type BoxItem = {
  type: 'box';
  x: number;
  y: number;
  width: number;
  height: number;
  /** Absent when only the edges are visible. */
  surface?: Surface;
  edges: BoxStyle['edges'];
  radius: number;
  shadow?: Shadow;
};

export type TextItem = {
  type: 'text';
  text: string;
  x: number;
  y: number;
  font: string;
  color: string;
  width: number;
  underline: boolean;
  strike?: boolean;
  sizePx?: number;
  letterSpacingPx?: number;
  background?: string;
  backgroundRadiusPx?: number;
  shadow?: Shadow;
  /** Drawn as a key on a keyboard. */
  keycap?: boolean;
};

export type ImageItem = {
  type: 'image';
  src: string;
  alt: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** Painted behind the image once it has loaded, for logos made for a particular colour. */
  backdrop?: string;
  /** Leaves no placeholder when the image is missing. */
  optional?: boolean;
  radius?: number;
  cover?: boolean;
};

export type DrawItem = RectItem | BoxItem | TextItem | ImageItem | FormItem;

export interface Hotspot {
  x: number;
  y: number;
  width: number;
  height: number;
  href: string;
  label: string;
}

export interface PosterPage {
  /** A single image hung on its own, rather than a page of content. */
  picture?: boolean;
  widthM: number;
  heightM: number;
  pxWidth: number;
  pxHeight: number;
  background: string;
  items: DrawItem[];
  hotspots: Hotspot[];
  /** First heading on the poster, used to label doors into its room. */
  firstHeading?: string;
  /** A board of hatches, which the room builds on top of the painted board, and the room opens like doors. */
  hatches?: PlacedHatch[];
  /** A board sized to what it holds, a table or hatches, rather than a poster of running text. */
  board?: boolean;
  /** Which of the page's sections, as its major headings divide it, this begins in. */
  section?: number;
  /** Begins with its section's heading, so that the walls and rooms can part there without splitting one. */
  opensSection?: boolean;
  forms?: FormBlock[];
  formHotspots?: FormHotspot[];
}

/** A hatch on a board, in canvas pixels from the board's top left. */
export interface PlacedHatch extends LinkCard {
  x: number;
  y: number;
  width: number;
  height: number;
}

const CANVAS_W = Math.round(POSTER_W_M * PX_PER_M);
const CANVAS_MAX_H = Math.round(POSTER_MAX_H_M * PX_PER_M);
const INDENT = 44;
/** Lists nested deeper than this are indented no further. */
const MAX_LIST_INDENTS = 8;
const BACKDROP_OVERHANG = 8;
/** How far a card's edge sits outside its text. */
const BOX_INSET = 24;
const MAX_EDGE_PX = 12;
/** Largest canvas edge for pictures, keeping VR texture memory bounded. */
const PICTURE_PX_PER_M = 500;
const DEFAULT_GAP = BODY_TEXT_PX * 0.7;

/** A row is laid out atomically; pages may break between rows. */
interface Row {
  height: number;
  draw(y: number): { items: DrawItem[]; hotspots: Hotspot[]; formHotspots?: FormHotspot[]; forms?: FormBlock[] };
}

interface PageBuilder {
  items: DrawItem[];
  hotspots: Hotspot[];
  y: number;
  firstHeading?: string;
  /** The open backdrop, which the next block extends if it shares its key. */
  openKey?: string;
  openItems?: DrawItem[];
  /** Bottom margin of the previous block, which collapses with the next one's top margin. */
  pendingMargin: number;
  section: number;
  opens: boolean;
  formHotspots: FormHotspot[];
  forms: FormBlock[];
}

interface PlaceOptions {
  /** Rows that start every page after the first, such as a table's column headings. */
  repeat?: () => Row[];
  background?: string;
  box?: BoxStyle;
  bar?: string;
  keepWithNext?: number;
  marginTop?: number;
  marginBottom?: number;
  pageLabel?: string;
  action?: ActionBoxLayout;
}

const TABLE_GAP = 22;
const TABLE_ROW_PAD = 7;
/** Rather than break words, a table's text can shrink this far. */
const MIN_TABLE_SCALE = 0.75;
/** A table is at most this wide, on a board of its own. */
export const MAX_BOARD_W_M = 3.6;
/** And a board at most this tall, a table carrying on to the next with its headings repeated. */
export const MAX_BOARD_H_M = 3;

/** A cell's text on one line, and its longest word: as wide and as narrow as its column might be. */
function cellWidths(runs: InlineRun[], measure: Measure, sizeFor: (style: TextStyle) => number): { natural: number; min: number } {
  const natural = runs.reduce((sum, run) => sum + measure(run.text, fontCss(run.style, sizeFor(run.style))), 0);
  // A little to spare: measured word by word, as lines are laid out, text can come out a hair wider than in one piece.
  const slack = 3;
  return { natural: natural ? natural + slack : 0, min: longestWord(runs, measure, sizeFor) + slack };
}

/**
 * Column widths within `inner`, as a browser's automatic table layout would give them: every column
 * at least as wide as its longest word, and the room to spare going to the columns that would
 * otherwise wrap most. Where even the longest words won't all fit, the text shrinks a little;
 * only past that are words broken. `inner` is what the table needs, at most `maxInner`; with
 * `fill`, it takes all of `maxInner`, as on a board already sized for it.
 */
export function tableLayout(block: TableBlock, measure: Measure, sizeFor: (style: TextStyle) => number, maxInner: number, fill = false): { widths: number[]; scale: number; inner: number; gap: number } {
  const columns = block.rows.reduce((max, row) => Math.max(max, row.cells.length), 1);
  const bold = (runs: InlineRun[]) => runs.map((r) => ({ ...r, style: { ...r.style, fontWeight: Math.max(r.style.fontWeight, 700) } }));
  const measureAt = (scale: number) => {
    const natural = new Array<number>(columns).fill(0);
    const min = new Array<number>(columns).fill(0);
    for (const row of block.rows) {
      row.cells.forEach((runs, c) => {
        const cell = cellWidths(row.header || row.cellStyles?.[c]?.rowHeader ? bold(runs) : runs, measure, (style) => sizeFor(style) * scale);
        natural[c] = Math.max(natural[c], cell.natural);
        min[c] = Math.max(min[c], cell.min);
      });
    }
    return { natural, min };
  };
  // Many columns close up, so that the gaps between them never take more than half the width.
  const gap = Math.min(TABLE_GAP, maxInner / 2 / Math.max(1, columns - 1));
  const gaps = gap * (columns - 1);
  let scale = 1;
  let { natural, min } = measureAt(1);
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  if (sum(min) + gaps > maxInner) {
    scale = Math.max(MIN_TABLE_SCALE, (maxInner - gaps) / sum(min));
    ({ natural, min } = measureAt(scale));
  }
  const inner = fill ? maxInner : Math.min(maxInner, Math.max(sum(natural), sum(min)) + gaps);
  const room = inner - gaps;
  let widths: number[];
  if (sum(natural) <= room) {
    // Everything fits on one line: the spare is shared out in proportion.
    widths = natural.map((w) => w + ((room - sum(natural)) * (w || 1)) / (sum(natural) || columns));
  } else if (sum(min) <= room) {
    const wants = natural.map((w, c) => w - min[c]);
    widths = min.map((w, c) => w + ((room - sum(min)) * wants[c]) / (sum(wants) || 1));
  } else {
    // Too wide for any board, even smaller: words have to break, in proportion.
    widths = min.map((w) => (room * w) / sum(min));
  }
  return { widths, scale, inner, gap };
}

/** Columns that are mostly numbers, amounts or measures, which read best right-aligned. */
export function numericColumns(block: TableBlock): boolean[] {
  const columns = block.rows.reduce((max, row) => Math.max(max, row.cells.length), 0);
  // Times (07:05) count, as they line up like figures.
  const number = /^[\s(+\-−]*[£$€¥]?\s*\d[\d,.:\s]*%?\s*[a-zA-Z]{0,4}\.?\)?$/;
  return Array.from({ length: columns }, (_, c) => {
    const cells = block.rows.filter((row) => !row.header && !row.cellStyles?.[c]?.rowHeader).map((row) => textOf(row.cells[c] ?? []).trim()).filter(Boolean);
    return cells.length > 0 && cells.filter((text) => number.test(text)).length / cells.length >= 0.7;
  });
}

const isWords = (block: Block | undefined) => !!block && (block.kind === 'heading' || block.kind === 'paragraph' || block.kind === 'quote');
/** Worth showing, unlike the file names that some pages put there. */
const isUsefulAlt = (alt: string) => alt.trim().length >= 4 && !/\.(png|jpe?g|gif|webp|svg)$/i.test(alt.trim());

const textOf = (runs: InlineRun[]) => runs.map((r) => r.text).join('').replace(/\s+/g, ' ').trim();

const ROMAN: [number, string][] = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'], [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];

function toRoman(n: number): string {
  let out = '';
  for (const [value, glyph] of ROMAN) {
    while (n >= value) {
      out += glyph;
      n -= value;
    }
  }
  return out;
}

function toAlpha(n: number): string {
  let out = '';
  for (let v = n; v > 0; v = Math.floor((v - 1) / 26)) out = String.fromCharCode(97 + ((v - 1) % 26)) + out;
  return out;
}

/** The text of a list marker, following the site's list-style-type. */
export function listMarker(type: string | undefined, ordered: boolean, n: number, depth: number): string {
  // Letters start at 1 and roman numerals run 1 to 3999; outside that, browsers count in figures.
  const lettered = /-(alpha|latin)$/.test(type ?? '');
  const roman = /-roman$/.test(type ?? '');
  if ((lettered && n < 1) || (roman && (n < 1 || n > 3999))) return `${n}.`;
  switch (type) {
    case 'disc':
      return '•';
    case 'circle':
      return '◦';
    case 'square':
      return '▪';
    case 'decimal':
      return `${n}.`;
    case 'decimal-leading-zero':
      return `${String(n).padStart(2, '0')}.`;
    case 'lower-alpha':
    case 'lower-latin':
      return `${toAlpha(n)}.`;
    case 'upper-alpha':
    case 'upper-latin':
      return `${toAlpha(n).toUpperCase()}.`;
    case 'lower-roman':
      return `${toRoman(n)}.`;
    case 'upper-roman':
      return `${toRoman(n).toUpperCase()}.`;
    default:
      return ordered ? `${n}.` : ['•', '◦', '▪'][Math.min(depth, 2)];
  }
}

function textItem(f: Fragment, x: number, y: number): TextItem {
  return {
    type: 'text',
    text: f.text,
    x,
    // Raised for superscript, lowered for subscript.
    y: y - (f.raise ?? 0),
    font: f.font,
    color: f.color,
    width: f.width,
    underline: !!f.underline,
    sizePx: f.sizePx,
    ...(f.strike ? { strike: true } : {}),
    ...(f.letterSpacingPx ? { letterSpacingPx: f.letterSpacingPx } : {}),
    ...(f.background ? { background: f.background } : {}),
    ...(f.backgroundRadiusPx ? { backgroundRadiusPx: f.backgroundRadiusPx } : {}),
    ...(f.shadow ? { shadow: f.shadow } : {}),
    ...(f.keycap ? { keycap: true } : {}),
  };
}

export class Paginator {
  /** For captions, so that they match the page. */
  captionFont = 'system-ui, sans-serif';
  readonly pages: PosterPage[] = [];
  /** The section being read, counted from its major heading, and whether nothing of it is placed yet. */
  private section = 0;
  private sectionFresh = false;
  private page: PageBuilder = this.freshPage();
  private readonly posterBg: string;
  /** Canvas pixels per CSS pixel on this site. */
  private readonly scale: number;

  /** Canvas size: a poster's, unless this is a board sized to what it holds. */
  private readonly canvasW: number;
  private readonly innerW: number;
  private readonly maxH: number;
  private readonly maxImageH: number;
  private formPanelSeq = 0;
  formHeadingFont?: string;
  formBodyFont?: string;

  constructor(
    private readonly palette: Palette,
    private readonly basePx: number,
    private readonly measure: Measure,
    size: { widthPx?: number; maxHeightPx?: number; formFonts?: { heading?: string; body?: string } } = {},
  ) {
    this.posterBg = palette.surface;
    this.scale = BODY_TEXT_PX / (basePx || 16);
    this.canvasW = size.widthPx ?? CANVAS_W;
    this.innerW = this.canvasW - POSTER_PADDING_PX * 2;
    this.maxH = size.maxHeightPx ?? CANVAS_MAX_H;
    // An image can't take up more of a poster than this, to leave room for what goes with it.
    this.maxImageH = this.maxH * 0.62;
    this.formHeadingFont = size.formFonts?.heading;
    this.formBodyFont = size.formFonts?.body;
  }

  private freshPage(): PageBuilder {
    return { items: [], hotspots: [], y: POSTER_PADDING_PX, pendingMargin: 0, section: this.section, opens: false, formHotspots: [], forms: [] };
  }

  private isEmpty(): boolean {
    return this.page.items.length === 0;
  }

  private spaceLeft(): number {
    return this.maxH - POSTER_PADDING_PX - this.page.y;
  }

  private finishPage(): void {
    if (this.isEmpty()) return;
    const pxHeight = Math.round(Math.max(this.page.y + POSTER_PADDING_PX, 240));
    this.pages.push({
      widthM: this.canvasW / PX_PER_M,
      heightM: pxHeight / PX_PER_M,
      pxWidth: this.canvasW,
      pxHeight,
      background: this.posterBg,
      items: this.page.items,
      hotspots: this.page.hotspots,
      ...(this.page.formHotspots.length ? { formHotspots: this.page.formHotspots } : {}),
      ...(this.page.forms.length ? { forms: [...new Set(this.page.forms)] } : {}),
      firstHeading: this.page.firstHeading,
      section: this.page.section,
      ...(this.page.opens ? { opensSection: true } : {}),
    });
    this.page = this.freshPage();
  }

  private margin(cssPx: number | undefined): number | undefined {
    if (cssPx === undefined) return undefined;
    return Math.min(BODY_TEXT_PX * 3, Math.max(0, cssPx * this.scale));
  }

  private lineRow(line: Line, x: number): Row {
    return {
      height: line.height,
      draw: (y) => {
        const baseline = y + line.height / 2 + line.sizePx * 0.34;
        const items: DrawItem[] = [];
        const hotspots: Hotspot[] = [];
        for (const f of line.fragments) {
          items.push(textItem(f, x + f.x, baseline));
          if (f.href) hotspots.push({ x: x + f.x, y, width: f.width, height: line.height, href: f.href, label: f.text });
        }
        return { items, hotspots };
      },
    };
  }

  /** The colour text must stand out against. Null over an image, where the site's choice stands. */
  private backdropFor(block: { background?: string; box?: BoxStyle }): string | null {
    return resolveBackdrop(block, this.posterBg).contrast;
  }

  /** Text colour as the site chose, nudged only if it would be unreadable on its backdrop. */
  private colorOn(background: string | null) {
    return (run: InlineRun) => (background ? ensureContrast(run.style.color, run.style.background ?? background, 3) : run.style.color);
  }

  private textRows(runs: InlineRun[], background: string | null, x: number, width: number, align: 'left' | 'center' | 'right' = 'left'): Row[] {
    const lines = layoutRuns(runs, {
      width,
      measure: this.measure,
      sizeFor: (style) => fontPx(style.fontSizePx, this.basePx),
      colorFor: this.colorOn(background),
      align,
    });
    return lines.map((line) => this.lineRow(line, x));
  }

  private shadow(shadow: Shadow): Shadow {
    return { ...shadow, x: shadow.x * this.scale, y: shadow.y * this.scale, blur: shadow.blur * this.scale };
  }

  private makeBackdropItems(options: PlaceOptions, y: number, height: number): DrawItem[] {
    const { box, background, action } = options;
    const overhang = action ? BACKDROP_OVERHANG : 0;
    const resolved = resolveBackdrop({ background, box }, this.posterBg);
    const items: DrawItem[] = [];
    if (resolved.outer) {
      items.push({ type: 'rect', x: 0, y: y - overhang, width: this.canvasW, height: height + overhang * 2, color: resolved.outer });
    }
    if (action) {
      items.push({
        type: 'box',
        x: action.x,
        y,
        width: action.width,
        height,
        surface: action.surface,
        edges: scaleEdges(action.box.edges, this.scale, MAX_EDGE_PX),
        radius: action.radiusPx,
        ...(action.box.shadow ? { shadow: this.shadow(action.box.shadow) } : {}),
      });
      return items;
    }
    if (!box || (resolved.base && resolved.base !== resolved.outer)) {
      items.push({ type: 'rect', x: 0, y, width: this.canvasW, height, color: (resolved.base ?? background) as string });
    }
    if (box) {
      const x = box.wide ? 0 : POSTER_PADDING_PX - BOX_INSET;
      items.push({
        type: 'box',
        x,
        y,
        width: box.wide ? this.canvasW : this.innerW + BOX_INSET * 2,
        height,
        ...(resolved.paint ? { surface: resolved.paint } : {}),
        edges: scaleEdges(box.edges, this.scale, MAX_EDGE_PX),
        radius: Math.min(box.radiusPx * this.scale, 60),
        ...(box.shadow ? { shadow: this.shadow(box.shadow) } : {}),
      });
    }
    return items;
  }

  /** Places rows, moving to a new page when one doesn't fit, with a backdrop for each segment. */
  private place(rows: Row[], options: PlaceOptions = {}): void {
    if (!rows.length) return;
    const { background, box, bar, keepWithNext = 0, marginTop = DEFAULT_GAP, marginBottom = DEFAULT_GAP, pageLabel, action } = options;
    if (pageLabel && !this.page.firstHeading) this.page.firstHeading = pageLabel;
    const key = action ? `action:${box?.id ?? '0'}` : box ? `box:${box.id}` : background ? `bg:${background}` : undefined;
    const above = this.page.y;
    if (!this.isEmpty()) this.page.y += Math.max(marginTop, this.page.pendingMargin);
    const first = rows[0].height + keepWithNext;
    if (first > this.spaceLeft() && !this.isEmpty()) {
      // The margin goes with the block to the next poster, not left at the foot of this one.
      this.page.y = above;
      this.finishPage();
      if (pageLabel) this.page.firstHeading = pageLabel;
    }

    const joins = !action && !!key && !this.isEmpty() && this.page.openKey === key;
    const overhang = action ? 0 : BACKDROP_OVERHANG;
    let joined = joins ? this.page.openItems : undefined;
    let segmentStart = this.page.y;
    let segmentIndex = this.page.items.length;
    const closeSegment = () => {
      const height = this.page.y - segmentStart;
      if (height <= 0) return;
      const inserts: DrawItem[] = [];
      if (key) {
        if (joined) {
          for (const item of joined) {
            if (item.type === 'rect' || item.type === 'box' || item.type === 'image') item.height = this.page.y + overhang - item.y;
          }
        } else {
          inserts.push(...this.makeBackdropItems(options, segmentStart - overhang, height + overhang * 2));
          this.page.openItems = inserts.filter((item) => item.type === 'rect' || item.type === 'box' || item.type === 'image');
          this.page.openKey = key;
        }
      } else {
        this.page.openKey = undefined;
        this.page.openItems = undefined;
      }
      if (bar) inserts.push({ type: 'rect', x: POSTER_PADDING_PX, y: segmentStart, width: 8, height, color: bar });
      this.page.items.splice(segmentIndex, 0, ...inserts);
    };
    for (const row of rows) {
      if (row.height > this.spaceLeft() && !this.isEmpty()) {
        closeSegment();
        this.finishPage();
        if (pageLabel) this.page.firstHeading = pageLabel;
        segmentStart = this.page.y;
        segmentIndex = 0;
        joined = undefined;
        for (const again of options.repeat?.() ?? []) {
          const { items, hotspots, formHotspots, forms } = again.draw(this.page.y);
          this.page.items.push(...items);
          this.page.hotspots.push(...hotspots);
          if (formHotspots) this.page.formHotspots.push(...formHotspots);
          if (forms) this.page.forms.push(...forms);
          this.page.y += again.height;
        }
      }
      const { items, hotspots, formHotspots, forms } = row.draw(this.page.y);
      this.page.items.push(...items);
      this.page.hotspots.push(...hotspots);
      if (formHotspots) this.page.formHotspots.push(...formHotspots);
      if (forms) this.page.forms.push(...forms);
      this.page.y += row.height;
    }
    closeSegment();
    this.page.pendingMargin = marginBottom;
  }

  private placement(block: { background?: string; box?: BoxStyle; marginTopPx?: number; marginBottomPx?: number }): PlaceOptions {
    const marginTop = this.margin(block.marginTopPx);
    const marginBottom = this.margin(block.marginBottomPx);
    return {
      ...(block.background ? { background: block.background } : {}),
      ...(block.box ? { box: block.box } : {}),
      ...(marginTop !== undefined ? { marginTop } : {}),
      ...(marginBottom !== undefined ? { marginBottom } : {}),
    };
  }

  /** A major heading: what follows is a section of its own, which a poster in progress, if it's barely started, carries on into. */
  startSection(): void {
    this.section++;
    this.sectionFresh = true;
    if (this.isEmpty()) {
      this.page.section = this.section;
      this.page.opens = true;
    }
  }

  add(block: Block, previous?: Block, next?: Block): void {
    this.addBlock(block, previous, next);
    this.sectionFresh = false;
  }

  private actionPlacement(block: Extract<Block, { kind: 'paragraph' }>): { rows: Row[]; options: PlaceOptions } | undefined {
    const action = layoutActionBox(block, { left: POSTER_PADDING_PX, width: this.innerW, scale: this.scale }, this.measure, this.basePx);
    if (!action) return undefined;
    const row: Row = {
      height: action.height,
      draw: (y) => {
        const items: DrawItem[] = [];
        const textTop = y + (action.height - action.textHeight) / 2;
        let lineY = textTop;
        for (const line of action.lines) {
          const baseline = lineY + line.height / 2 + line.sizePx * 0.34;
          for (const fragment of line.fragments) items.push(textItem(fragment, action.textX + fragment.x, baseline));
          lineY += line.height;
        }
        return {
          items,
          hotspots: [{ x: action.x, y, width: action.width, height: action.height, href: action.href, label: action.label }],
        };
      },
    };
    return {
      rows: [row],
      options: { ...this.placement(block), action },
    };
  }

  private addBlock(block: Block, previous?: Block, next?: Block): void {
    switch (block.kind) {
      case 'heading': {
        // Major headings begin a new poster unless the current one has barely started.
        if (block.level <= 2 && !this.isEmpty() && this.page.y > this.maxH * 0.3) this.finishPage();
        if (block.level <= 2) this.startSection();
        const rows = this.textRows(block.runs, this.backdropFor(block), POSTER_PADDING_PX, this.innerW, block.align);
        const wasFirst = !this.page.firstHeading;
        // A heading goes with what follows it, and all of a picture has to fit if that's what it is.
        const keepWithNext = next?.kind === 'image' ? this.imageSize(next).height + BODY_TEXT_PX : BODY_TEXT_PX * 2.7;
        this.place(rows, { marginTop: BODY_TEXT_PX * 1.3, ...this.placement(block), keepWithNext });
        if (wasFirst) this.page.firstHeading = textOf(block.runs);
        return;
      }
      case 'paragraph': {
        const action = this.actionPlacement(block);
        if (action) {
          this.place(action.rows, action.options);
          return;
        }
        this.place(this.textRows(block.runs, this.backdropFor(block), POSTER_PADDING_PX, this.innerW, block.align), this.placement(block));
        return;
      }
      case 'quote': {
        const backdrop = this.backdropFor(block);
        const indent = POSTER_PADDING_PX + 32;
        // A site's own left border stands for the bar. Otherwise a quote still needs marking out.
        const bar = block.box?.edges.left ? undefined : ensureContrast(this.palette.accent, backdrop ?? this.posterBg, 2);
        this.place(this.textRows(block.runs, backdrop, indent, this.canvasW - indent - POSTER_PADDING_PX, block.align), {
          ...this.placement(block),
          ...(bar ? { bar } : {}),
        });
        return;
      }
      case 'list':
        this.place(this.listRows(block, 0, this.backdropFor(block)), this.placement(block));
        return;
      case 'code':
        this.code(block);
        return;
      case 'table':
        this.table(block);
        return;
      case 'rule':
        this.place([
          {
            height: 20,
            draw: (y) => ({
              items: [{ type: 'rect', x: POSTER_PADDING_PX, y: y + 9, width: this.innerW, height: 2, color: ensureContrast(block.color, this.posterBg, 1.5) }],
              hotspots: [],
            }),
          },
        ]);
        return;
      case 'image':
        this.image(block, previous, next);
        return;
      case 'definitions':
        this.definitions(block);
        return;
      case 'form':
        this.form(block);
        return;
      case 'links':
        // A board of its own: paginate() hangs it, and nothing of it goes on a poster.
        return;
    }
  }

  private listRows(list: ListBlock, depth: number, backdrop: string | null): Row[] {
    const rows: Row[] = [];
    // Deep nesting stops indenting further, so that there's always room for words on the line.
    const left = POSTER_PADDING_PX + (list.markers ? INDENT : 0) + Math.min(depth, MAX_LIST_INDENTS) * INDENT;
    const width = this.canvasW - left - POSTER_PADDING_PX;
    list.items.forEach((item, index) => {
      const itemRows = this.textRows(item.runs, backdrop, left, width);
      if (list.markers) {
        const marker = listMarker(list.markerType, list.ordered, list.start + index, depth);
        const style = item.runs[0]?.style;
        const font = style ? fontCss({ ...style, italic: false }, fontPx(style.fontSizePx, this.basePx)) : `${BODY_TEXT_PX}px sans-serif`;
        const color = style ? (backdrop ? ensureContrast(style.color, backdrop, 3) : style.color) : this.palette.text;
        const markerRow = itemRows[0];
        if (markerRow) {
          const original = markerRow.draw;
          const markerWidth = this.measure(marker, font);
          markerRow.draw = (y) => {
            const drawn = original(y);
            const baseline = drawn.items.find((i) => i.type === 'text');
            const by = baseline && baseline.type === 'text' ? baseline.y : y + markerRow.height * 0.7;
            drawn.items.unshift({ type: 'text', text: marker, x: left - markerWidth - 12, y: by, font, color, width: markerWidth, underline: false });
            return drawn;
          };
        }
      }
      rows.push(...itemRows);
      for (const child of item.children) rows.push(...this.listRows(child, depth + 1, backdrop));
    });
    return rows;
  }

  private code(block: CodeBlock): void {
    const backdrop = this.backdropFor(block) ?? this.posterBg;
    const color = ensureContrast(block.style.color, backdrop, 3);
    const size = fontPx(block.style.fontSizePx, this.basePx);
    const font = fontCss(block.style, size);
    const lines = layoutPreformatted(block.text, font, size, color, this.innerW, this.measure);
    this.place(lines.map((l) => this.lineRow(l, POSTER_PADDING_PX)), { background: backdrop, ...this.placement(block) });
  }

  /**
   * A table, its column headings in bold on a tinted band, repeated at the top of each later
   * board; body rows faintly striped where the site gives them no fill of their own; numbers
   * right-aligned; and no word broken unless the table is too wide for any board.
   */
  private table(block: TableBlock): void {
    const backdrop = this.backdropFor(block) ?? this.posterBg;
    const sizeFor = (style: TextStyle) => fontPx(style.fontSizePx, this.basePx);
    const { widths, scale, gap } = tableLayout(block, this.measure, sizeFor, this.innerW, true);
    const scaled = (style: TextStyle) => sizeFor(style) * scale;
    const columnX = (c: number) => POSTER_PADDING_PX + widths.slice(0, c).reduce((sum, width) => sum + width + gap, 0);
    const rule = ensureContrast(block.ruleColor ?? this.palette.text, backdrop, 1.4);
    const headFill = blend(backdrop, this.palette.accent, 0.14);
    const stripe = blend(backdrop, this.palette.text, 0.045);
    const numeric = numericColumns(block);
    const makeRow = (row: TableBlock['rows'][number], index: number): Row => {
      const rowFill = row.header ? headFill : index % 2 ? stripe : undefined;
      const cells = row.cells.map((runs, c) => {
        const own = row.cellStyles?.[c];
        const cellBackdrop = own?.background ?? rowFill ?? backdrop;
        // Row headings, and the heading row, are bold.
        const bold = row.header || own?.rowHeader;
        return layoutRuns(bold ? runs.map((r) => ({ ...r, style: { ...r.style, fontWeight: Math.max(r.style.fontWeight, 700) } })) : runs, {
          width: widths[c],
          measure: this.measure,
          sizeFor: scaled,
          colorFor: this.colorOn(cellBackdrop),
          align: own?.align ?? (numeric[c] && !row.header ? 'right' : 'left'),
        });
      });
      const height = Math.max(BODY_TEXT_PX * scale * 1.35, ...cells.map((lines) => lines.reduce((sum, l) => sum + l.height, 0))) + TABLE_ROW_PAD * 2;
      return {
        height,
        draw: (y) => {
          const items: DrawItem[] = [];
          const hotspots: Hotspot[] = [];
          if (rowFill) items.push({ type: 'rect', x: POSTER_PADDING_PX - gap / 2, y, width: this.innerW + gap, height, color: rowFill });
          cells.forEach((lines, c) => {
            const x = columnX(c);
            const fill = row.cellStyles?.[c]?.background;
            if (fill) items.push({ type: 'rect', x: x - gap / 2, y, width: widths[c] + gap, height, color: fill });
            let lineY = y + TABLE_ROW_PAD;
            for (const line of lines) {
              const drawn = this.lineRow(line, x).draw(lineY);
              items.push(...drawn.items);
              hotspots.push(...drawn.hotspots);
              lineY += line.height;
            }
          });
          items.push({ type: 'rect', x: POSTER_PADDING_PX, y: y + height - (row.header ? 3 : 1), width: this.innerW, height: row.header ? 3 : 1, color: rule });
          return { items, hotspots };
        },
      };
    };
    const head = block.rows.filter((row) => row.header);
    const body = block.rows.filter((row) => !row.header);
    // Headings first, wherever the site put them, as a reader expects.
    const rows = [...head.map((row) => makeRow(row, 0)), ...body.map((row, i) => makeRow(row, i))];
    const title = this.continuedTitle;
    const titleRows = () =>
      title ? this.textRows([...title, { text: ' (continued)', style: { ...title[title.length - 1].style, fontWeight: 400 } }], backdrop, POSTER_PADDING_PX, this.innerW) : [];
    if (block.caption) {
      const muted = blend(this.palette.text, backdrop, 0.2);
      this.place(this.textRows(block.caption.map((r) => ({ ...r, style: { ...r.style, italic: true, color: r.href ? r.style.color : muted } })), backdrop, POSTER_PADDING_PX, this.innerW), { marginTop: BODY_TEXT_PX * 0.3, keepWithNext: rows[0]?.height ?? 0 });
    }
    this.place(rows, { ...this.placement(block), repeat: () => [...titleRows(), ...head.map((row) => makeRow(row, 0))] });
  }

  private form(block: FormBlock): void {
    const headingFont = this.formHeadingFont ?? this.captionFont;
    const bodyFont = this.formBodyFont ?? this.captionFont;
    const laidOut = layoutForm({ block, x: POSTER_PADDING_PX, width: this.innerW, measure: this.measure, palette: this.palette, posterBg: this.posterBg, headingFont, bodyFont });
    const toRow = (row: FormLayoutRow): Row => ({
      height: row.height,
      draw: (y) => {
        const { items, formHotspots } = row.make(y);
        return { items, hotspots: [], formHotspots, forms: [block] };
      },
    });
    const rows = laidOut.rows.map(toRow);
    const repeatRows = laidOut.repeatRows.map(toRow);
    const panel = laidOut.panel;
    const box: BoxStyle = {
      id: --this.formPanelSeq,
      surface: { color: panel.color },
      filled: true,
      edges: {
        top: { width: 1.6, color: panel.edge },
        right: { width: 1.6, color: panel.edge },
        bottom: { width: 1.6, color: panel.edge },
        left: { width: 4.4, color: ensureContrast(this.palette.accent || this.palette.link || this.palette.text, panel.color, 2.2) },
      },
      radiusPx: panel.radius,
      ...(panel.shadow ? { shadow: panel.shadow } : {}),
      wide: false,
    };
    const marginTop = this.margin(block.marginTopPx);
    const marginBottom = this.margin(block.marginBottomPx);
    const options: PlaceOptions = {
      box,
      keepWithNext: rows[1] ? rows[1].height + Math.min(BODY_TEXT_PX * 1.5, rows[2]?.height ?? 0) : 0,
      marginTop: marginTop ?? DEFAULT_GAP,
      marginBottom: marginBottom ?? DEFAULT_GAP,
      repeat: () => repeatRows.map((row) => ({ ...row })),
      pageLabel: block.label,
    };
    if (!this.isEmpty() && rows.length) {
      const margin = Math.max(options.marginTop ?? DEFAULT_GAP, this.page.pendingMargin);
      const available = this.spaceLeft() - margin;
      const fresh = this.maxH - POSTER_PADDING_PX * 2;
      const total = rows.reduce((sum, row) => sum + row.height, 0);
      if (total <= fresh && total > available) this.finishPage();
    }
    this.place(rows, options);
  }

  /** Terms in bold, each with what it means set in beneath it, and kept with at least its first line. */
  private definitions(block: DefinitionsBlock): void {
    const backdrop = this.backdropFor(block);
    const indent = POSTER_PADDING_PX + INDENT;
    block.entries.forEach((entry, i) => {
      const term = this.textRows(entry.term.map((r) => ({ ...r, style: { ...r.style, fontWeight: Math.max(r.style.fontWeight, 700) } })), backdrop, POSTER_PADDING_PX, this.innerW);
      const details = entry.details.flatMap((runs, d) => {
        const rows = this.textRows(runs, backdrop, indent, this.canvasW - indent - POSTER_PADDING_PX);
        // A little space between paragraphs of one definition.
        return d > 0 && rows.length ? [{ height: BODY_TEXT_PX * 0.35, draw: () => ({ items: [], hotspots: [] }) }, ...rows] : rows;
      });
      this.place(term, { ...this.placement(block), marginTop: i === 0 ? DEFAULT_GAP : BODY_TEXT_PX * 0.9, keepWithNext: details[0]?.height ?? 0 });
      this.place(details, { ...this.placement(block), marginTop: BODY_TEXT_PX * 0.2 });
    });
  }

  /** Words to head each later board of a table, with "(continued)". */
  continuedTitle?: InlineRun[];

  /** A row of fixed height, drawn by the caller: the grid of hatches on a board. */
  addSpace(height: number, draw: (y: number) => DrawItem[]): void {
    this.place([{ height, draw: (y) => ({ items: draw(y), hotspots: [] }) }], { marginTop: BODY_TEXT_PX * 0.6 });
  }

  /** Finishes the poster in progress, and hangs boards after it, in reading order. */
  addBoards(boards: PosterPage[]): void {
    this.finishPage();
    // A board that the section's heading is on begins the section.
    this.pages.push(...boards.map((board, i) => ({ ...board, section: this.section, ...(i === 0 && this.sectionFresh ? { opensSection: true } : {}) })));
    this.sectionFresh = false;
  }

  /** The space an image takes on a poster. */
  private imageSize(block: ImageBlock): { width: number; height: number } {
    const small = block.widthPx > 0 && block.widthPx <= FLOW_IMAGE_MAX_PX && block.heightPx <= FLOW_IMAGE_MAX_PX;
    return small ? flowImageSizePx(block.widthPx, block.heightPx, this.innerW) : posterImageSizePx(block.widthPx, block.heightPx, this.innerW, this.maxImageH);
  }

  /** Images stay in the flow of the page, next to the words that go with them. */
  private image(block: ImageBlock, previous: Block | undefined, next: Block | undefined): void {
    const size = this.imageSize(block);
    // A caption is set smaller and in italic, centred under its picture, a little quieter than the text.
    const muted = blend(this.palette.text, this.posterBg, 0.25);
    const captionRows = block.caption
      ? this.textRows(block.caption.map((r) => ({ ...r, style: { ...r.style, italic: true, fontSizePx: r.style.fontSizePx * 0.88, color: r.href ? r.style.color : muted } })), this.posterBg, POSTER_PADDING_PX, this.innerW, 'center')
      : [];
    const x = POSTER_PADDING_PX + (this.innerW - size.width) / 2;
    const followedByWords = isWords(next);
    this.place(
      [
        {
          height: size.height,
          draw: (y) => ({
            items: [
              {
                type: 'image',
                src: block.src,
                alt: block.alt,
                x,
                y,
                width: size.width,
                height: size.height,
                ...(block.radiusPx ? { radius: block.radiusPx * 2 } : {}),
                ...(block.cover ? { cover: true } : {}),
              },
            ],
            hotspots: block.href ? [{ x, y, width: size.width, height: size.height, href: block.href, label: block.alt || block.href }] : [],
          }),
        },
      ],
      // Its caption, or whatever text follows, which is probably its story, isn't parted from it.
      { keepWithNext: captionRows.length ? captionRows.reduce((sum, row) => sum + row.height, 0) + BODY_TEXT_PX * 0.4 : followedByWords ? BODY_TEXT_PX * 3 : 0 },
    );
    if (captionRows.length) {
      this.place(captionRows, { marginTop: BODY_TEXT_PX * 0.4 });
      return;
    }
    // With no words around it, its description is all the context it has.
    if (!followedByWords && !isWords(previous) && isUsefulAlt(block.alt)) {
      const style = { color: this.palette.text, fontFamily: this.captionFont, fontSizePx: this.basePx, fontWeight: 400, italic: true };
      this.place(this.textRows([{ text: block.alt, style }], this.posterBg, POSTER_PADDING_PX, this.innerW, 'center'), { marginTop: BODY_TEXT_PX * 0.4 });
    }
  }

  finish(): PosterPage[] {
    this.finishPage();
    return this.pages;
  }
}

/** A large image as a poster of its own, framed and hung at its relative size. */
export function pictureOf(block: ImageBlock, background: string): PosterPage {
  const { width, height } = pictureSizeM(block.widthPx, block.heightPx);
  const pxWidth = Math.round(width * PICTURE_PX_PER_M);
  const pxHeight = Math.round(height * PICTURE_PX_PER_M);
  return {
    picture: true,
    widthM: width,
    heightM: height,
    pxWidth,
    pxHeight,
    background,
    items: [
      {
        type: 'image',
        src: block.src,
        alt: block.alt,
        x: 0,
        y: 0,
        width: pxWidth,
        height: pxHeight,
        ...(block.radiusPx ? { radius: (block.radiusPx * pxWidth) / (block.widthPx || pxWidth) } : {}),
        ...(block.cover ? { cover: true } : {}),
      },
    ],
    hotspots: block.href ? [{ x: 0, y: 0, width: pxWidth, height: pxHeight, href: block.href, label: block.alt || block.href }] : [],
  };
}

/** A plaque is this wide, as a gallery's label is beside its picture. */
export const PLAQUE_W_M = 1.25;
/** Brushed brass, lighter where the light catches it, and engraved lettering in near-black. */
export const BRASS = { face: '#b8924f', light: '#e0c27e', dark: '#8a6630', edge: '#5e4320', ink: '#2a1d0b' };

/**
 * The plaque beside a picture hung on its own: its description as a title, and its caption (a
 * <figcaption>, or the words shown on hovering over it) beneath, engraved on brass. Null if it has
 * no words worth showing. In the site's fonts, larger than its body text, to be read from a step back.
 */
export function plaqueOf(block: ImageBlock, palette: Palette, basePx: number, measure: Measure, fonts: { heading: string; body: string }): PosterPage | null {
  const title = isUsefulAlt(block.alt) ? block.alt.replace(/\s+/g, ' ').trim() : '';
  const caption = block.caption?.filter((run) => run.text.trim()) ?? [];
  if (!title && !caption.length) return null;
  // The brass is the plaque's own surface, whatever the site's colours, with its ink to match.
  const brass: Palette = { ...palette, surface: BRASS.face, background: BRASS.face, text: BRASS.ink, heading: BRASS.ink, link: BRASS.ink };
  const paginator = new Paginator(brass, basePx, measure, { widthPx: Math.round(PLAQUE_W_M * PX_PER_M), maxHeightPx: Math.round(MAX_BOARD_H_M * PX_PER_M) });
  const style = (font: string, sizeScale: number, weight: number, italic: boolean): TextStyle => ({ color: BRASS.ink, fontFamily: font, fontSizePx: basePx * sizeScale, fontWeight: weight, italic });
  if (title) paginator.add({ kind: 'heading', level: 3, runs: [{ text: title, style: style(fonts.heading, 2.4, 700, false) }], align: 'left' });
  if (caption.length) {
    paginator.add({ kind: 'paragraph', runs: caption.map((run) => ({ ...run, style: { ...style(fonts.body, 1.95, 400, true), ...(run.href ? { underline: true } : {}) } })), align: 'left' });
  }
  const [page] = paginator.finish();
  if (!page) return null;
  const edge = { width: 6, color: BRASS.edge };
  const face: BoxItem = {
    type: 'box',
    x: 0,
    y: 0,
    width: page.pxWidth,
    height: page.pxHeight,
    surface: {
      color: BRASS.face,
      gradient: { type: 'linear', angleDeg: 115, stops: [{ color: BRASS.dark, at: 0 }, { color: BRASS.light, at: 0.35 }, { color: BRASS.face, at: 0.6 }, { color: BRASS.dark, at: 1 }] },
    },
    edges: { top: edge, right: edge, bottom: edge, left: edge },
    radius: 10,
  };
  return { ...page, background: BRASS.face, items: [face, ...page.items], board: true };
}

/** The same page hung at a different size. Its painting and clickable areas are unaffected. */
export function scalePage(page: PosterPage, factor: number): PosterPage {
  return { ...page, widthM: page.widthM * factor, heightM: page.heightM * factor };
}

/** Under this, enlarging an image to poster size just shows up its pixels. */
export const MIN_SHOWN_IMAGE_PX = 100;

/** Judged by the image itself where that's known, as a page may show a large one small. */
export function isTooSmallToShow(block: ImageBlock): boolean {
  const width = block.naturalWidthPx || block.widthPx;
  const height = block.naturalHeightPx || block.heightPx;
  return (width > 0 && width < MIN_SHOWN_IMAGE_PX) || (height > 0 && height < MIN_SHOWN_IMAGE_PX);
}

/** Below this much text, a poster would only be a word, a title or a sentence. */
const THIN_POSTER_CHARS = 120;
/** Less than this, with other content around, isn't worth a place on a wall. */
const NEGLIGIBLE_CHARS = 25;
/** Taller than usual is fine for the sake of a few more lines, up to a point. */
const MERGED_MAX_H = CANVAS_MAX_H * 1.35;
const MERGE_GAP_PX = BODY_TEXT_PX;

const formItemText = (item: DrawItem): number => {
  if (item.type === 'form-heading' || item.type === 'form-action' || item.type === 'form-note' || item.type === 'form-group') return item.text.trim().length;
  if (item.type === 'form-control') return (item.label.trim().length + (item.note?.trim().length ?? 0) + item.hintLines.reduce((sum, line) => sum + line.text.trim().length, 0) + (item.options?.reduce((sum, option) => sum + option.text.trim().length, 0) ?? 0));
  return 0;
};
const textLength = (page: PosterPage) => page.items.reduce((sum, item) => sum + (item.type === 'text' ? item.text.trim().length : formItemText(item)), 0);
const hasForms = (page: PosterPage) => !!page.forms?.length || page.items.some((item) => item.type.startsWith('form-'));

/** A page of text too slight to be a poster by itself. */
export function isThinPage(page: PosterPage): boolean {
  const continuedForm = page.items.some((item) => item.type === 'form-heading' && item.continued);
  return !page.picture && !page.board && !continuedForm && !page.items.some((item) => item.type === 'image') && textLength(page) < THIN_POSTER_CHARS;
}

/** So little text that, with anything else on show, it's better left off. */
export function isScrapPage(page: PosterPage): boolean {
  return !hasForms(page) && isThinPage(page) && textLength(page) < NEGLIGIBLE_CHARS;
}

/** Runs one text page on from another, as a single poster. */
function joinPages(first: PosterPage, second: PosterPage): PosterPage {
  const shift = first.pxHeight - POSTER_PADDING_PX * 2 + MERGE_GAP_PX;
  const pxHeight = second.pxHeight + shift;
  return {
    ...first,
    pxHeight,
    heightM: pxHeight / PX_PER_M,
    firstHeading: first.firstHeading ?? second.firstHeading,
    items: [...first.items, ...second.items.map((item) => ({ ...item, y: item.y + shift }))],
    hotspots: [...first.hotspots, ...second.hotspots.map((spot) => ({ ...spot, y: spot.y + shift }))],
    ...(first.formHotspots?.length || second.formHotspots?.length
      ? { formHotspots: [...(first.formHotspots ?? []), ...(second.formHotspots ?? []).map((spot) => ({ ...spot, y: spot.y + shift }))] }
      : {}),
    ...(first.forms?.length || second.forms?.length ? { forms: [...new Set([...(first.forms ?? []), ...(second.forms ?? [])])] } : {}),
  };
}

/** Folds any page too slight to stand alone into the text next to it. */
export function foldThinPages(pages: PosterPage[]): PosterPage[] {
  const out: PosterPage[] = [];
  const fits = (a: PosterPage, b: PosterPage) => a.pxHeight + b.pxHeight - POSTER_PADDING_PX * 2 + MERGE_GAP_PX <= MERGED_MAX_H;
  pages.forEach((page) => {
    // Boards are what they hold, and nothing joins on to them.
    const previous = [...out].reverse().find((p) => !p.picture && !p.board);
    if (isThinPage(page) && previous && fits(previous, page)) {
      out[out.indexOf(previous)] = joinPages(previous, page);
      return;
    }
    // Nothing before it to join, so the next text page takes it.
    const lastJoined = out[out.length - 1];
    if (lastJoined && isThinPage(lastJoined) && !page.picture && !page.board && fits(lastJoined, page)) {
      out[out.length - 1] = joinPages(lastJoined, page);
      return;
    }
    out.push(page);
  });
  // A scrap with no text to join: the page's other content can do without it.
  const scraps = out.filter(isScrapPage);
  return scraps.length < out.length ? out.filter((page) => !scraps.includes(page)) : out;
}

const BOARD_PADDING_PX = POSTER_PADDING_PX;
/** Narrower than a poster is fine for a small table, but not so narrow as to look like a label. */
const MIN_BOARD_W_PX = Math.round(1.2 * PX_PER_M);

/** A board for each part of a table that fits, wide enough for its columns, its headings repeated on each. */
export function tableBoards(block: TableBlock, title: HeadingBlock | undefined, palette: Palette, basePx: number, measure: Measure, intro: Block[] = []): PosterPage[] {
  const sizeFor = (style: TextStyle) => fontPx(style.fontSizePx, basePx);
  const maxInner = Math.round(MAX_BOARD_W_M * PX_PER_M) - BOARD_PADDING_PX * 2;
  const { inner } = tableLayout(block, measure, sizeFor, maxInner);
  const widthPx = Math.max(MIN_BOARD_W_PX, Math.round(inner + BOARD_PADDING_PX * 2));
  const paginator = new Paginator(palette, basePx, measure, { widthPx, maxHeightPx: Math.round(MAX_BOARD_H_M * PX_PER_M) });
  if (title) {
    paginator.add(title);
    paginator.continuedTitle = title.runs;
  }
  for (const words of intro) paginator.add(words);
  paginator.add(block);
  return paginator.finish().map((page) => ({ ...page, board: true }));
}

/** Hatches for menu entries, and larger ones for cards with a picture or a blurb, in metres. */
const MENU_HATCH = { width: 0.52, height: 0.3 };
const CARD_HATCH = { width: 0.6, height: 0.68 };
/** A card of words alone, such as a brand and its offer: a card's width, without its picture's height. */
const WORDS_HATCH = { width: 0.6, height: 0.36 };
const HATCH_GAP_M = 0.07;
const MAX_HATCH_COLUMNS = { menu: 5, card: 4 };

/** Columns for a grid of n: wider than tall, with as few gaps in the last row as can be. */
export function gridColumns(n: number, maxColumns: number): number {
  const target = Math.sqrt(n * 1.6);
  let best = 1;
  let bestScore = Infinity;
  for (let columns = 1; columns <= Math.min(n, maxColumns); columns++) {
    const empty = Math.ceil(n / columns) * columns - n;
    const score = empty + Math.abs(columns - target) * 0.8;
    if (score < bestScore) {
      best = columns;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Boards of hatches, one to a link, under the heading that introduced them. A long menu goes on
 * more than one board, so that no board is taller than a wall comfortably shows.
 */
export function hatchBoards(block: LinkGridBlock, title: HeadingBlock | undefined, palette: Palette, basePx: number, measure: Measure, intro: Block[] = []): PosterPage[] {
  if (!block.items.length) return [];
  const cards = block.items.some((item) => item.imageSrc || item.description);
  const size = block.items.some((item) => item.imageSrc) ? CARD_HATCH : cards ? WORDS_HATCH : MENU_HATCH;
  const [w, h, gap] = [size.width * PX_PER_M, size.height * PX_PER_M, HATCH_GAP_M * PX_PER_M].map(Math.round);
  const titleRoom = title ? BODY_TEXT_PX * 2.6 : 0;
  const maxRows = Math.max(1, Math.floor((MAX_BOARD_H_M * PX_PER_M - BOARD_PADDING_PX * 2 - titleRoom + gap) / (h + gap)));
  const columns = gridColumns(Math.min(block.items.length, (cards ? MAX_HATCH_COLUMNS.card : MAX_HATCH_COLUMNS.menu) * maxRows), cards ? MAX_HATCH_COLUMNS.card : MAX_HATCH_COLUMNS.menu);
  const perBoard = columns * maxRows;
  const boards: PosterPage[] = [];
  for (let start = 0; start < block.items.length; start += perBoard) {
    const items = block.items.slice(start, start + perBoard);
    const rows = Math.ceil(items.length / columns);
    const gridW = columns * w + (columns - 1) * gap;
    const widthPx = Math.max(gridW + BOARD_PADDING_PX * 2, Math.round(0.9 * PX_PER_M));
    const paginator = new Paginator(palette, basePx, measure, { widthPx, maxHeightPx: Math.round(MAX_BOARD_H_M * PX_PER_M) * 2 });
    if (title) paginator.add(start === 0 ? title : { ...title, runs: [...title.runs, { text: ' (continued)', style: { ...title.runs[title.runs.length - 1].style, fontWeight: 400 } }] });
    // What the section says of itself before its board: a line of introduction, a "Shop all".
    if (start === 0) for (const words of intro) paginator.add(words);
    const hatches: PlacedHatch[] = [];
    // The openings the hatches close, which show when one swings open.
    const opening = blend(palette.surface, '#000000', 0.7);
    paginator.addSpace(rows * h + (rows - 1) * gap, (y) => {
      const left = (widthPx - gridW) / 2;
      return items.map((item, i) => {
        const [column, row] = [i % columns, Math.floor(i / columns)];
        // A last row that isn't full is centred under the others.
        const inRow = row === rows - 1 ? items.length - row * columns : columns;
        const rowLeft = left + ((columns - inRow) * (w + gap)) / 2;
        const placed = { ...item, x: rowLeft + column * (w + gap), y: y + row * (h + gap), width: w, height: h };
        hatches.push(placed);
        return { type: 'rect' as const, x: placed.x - 6, y: placed.y - 6, width: w + 12, height: h + 12, color: opening };
      });
    });
    boards.push(...paginator.finish().map((page) => ({ ...page, board: true, hatches })));
  }
  return boards;
}

/** At most this many short paragraphs between a heading and its board go on the board with it. */
const MAX_INTRO_BLOCKS = 2;
/** Longer than this, a paragraph is content in its own right, not an introduction. */
const MAX_INTRO_CHARS = 200;

const isIntro = (block: Block) => block.kind === 'paragraph' && textOf(block.runs).length <= MAX_INTRO_CHARS;

/**
 * For each board, the heading that titles it and any short words between them, such as "Read,
 * watch and be inspired" or "Shop all offers": they're about the board, so go on it.
 */
export function boardLeads(blocks: Block[]): Map<Block, { title: HeadingBlock; intro: Block[] }> {
  const leads = new Map<Block, { title: HeadingBlock; intro: Block[] }>();
  blocks.forEach((block, i) => {
    if (block.kind !== 'links' && block.kind !== 'table') return;
    let j = i - 1;
    const intro: Block[] = [];
    while (j >= 0 && intro.length < MAX_INTRO_BLOCKS && isIntro(blocks[j])) intro.unshift(blocks[j--]);
    const title = blocks[j];
    // Another board's title isn't this one's.
    if (title?.kind === 'heading' && ![...leads.values()].some((lead) => lead.title === title)) leads.set(block, { title, intro });
  });
  return leads;
}

export function paginate(blocks: Block[], palette: Palette, basePx: number, measure: Measure): PosterPage[] {
  const paginator = new Paginator(palette, basePx, measure);
  // A grid whose links were all ignored has nothing to show, and mustn't take the heading before it.
  const shown = blocks.filter((block) => (block.kind !== 'image' || !isTooSmallToShow(block)) && (block.kind !== 'links' || block.items.length > 0));
  const compact = compactBlocks(shown);
  const firstRun = compact.flatMap((block) => (block.kind === 'paragraph' ? block.runs : []))[0];
  if (firstRun) paginator.captionFont = firstRun.style.fontFamily;
  const formHeadingFont = compact.flatMap((block) => (block.kind === 'heading' ? block.runs : []))[0]?.style.fontFamily;
  if (formHeadingFont) paginator.formHeadingFont = formHeadingFont;
  if (firstRun?.style.fontFamily) paginator.formBodyFont = firstRun.style.fontFamily;
  const leads = boardLeads(compact);
  const onBoard = new Set([...leads.values()].flatMap((lead) => [lead.title, ...lead.intro]));
  compact.forEach((block, i) => {
    const [previous, next] = [compact[i - 1], compact[i + 1]];
    // A heading just before a board is its title, and goes on it, with any words introducing it.
    if (onBoard.has(block)) {
      if (block.kind === 'heading' && block.level <= 2) paginator.startSection();
      return;
    }
    const lead = leads.get(block);
    if (block.kind === 'links') return paginator.addBoards(hatchBoards(block, lead?.title, palette, basePx, measure, lead?.intro));
    if (block.kind === 'table') return paginator.addBoards(tableBoards(block, lead?.title, palette, basePx, measure, lead?.intro));
    paginator.add(block, previous, next);
  });
  return foldThinPages(paginator.finish());
}

/**
 * A full-page sign by default; for a page with one clear POST form, that form becomes the sign itself,
 * so the action you came for stands on the podium in the middle of the room instead of one wall away.
 * The form's own poster stays on the walls unless the room planner takes it out.
 */
export function formPodiumPage(model: SiteModel, form: FormBlock, measure: Measure): PosterPage | null {
  const pages = paginate([form], model.palette, model.baseFontPx, measure);
  if (pages.length !== 1) return null;
  const page = pages[0];
  const pad = POSTER_PADDING_PX;
  const bannerH = Math.round(BODY_TEXT_PX * 2.15);
  // The site's own name is the podium's label above the form's name.
  const rawTitle = (model.title || new URL(model.url, 'https://site.invalid').hostname).replace(/\s+/g, ' ').trim();
  let titleSize = Math.round(BODY_TEXT_PX * 1.02);
  const family = model.headingFont || 'system-ui, sans-serif';
  const title = (() => {
    let text = rawTitle;
    while (text.length > 4 && measure(text, `700 ${titleSize}px ${family}`) > page.pxWidth - pad * 2 - (model.logo ? bannerH : 0)) {
      text = `${text.slice(0, -2).trimEnd()}…`;
    }
    return text;
  })();
  const shift = (items: DrawItem[]): DrawItem[] => items.map((item) => ({ ...item, y: item.y + bannerH }));
  const hotspots = page.hotspots.map((spot) => ({ ...spot, y: spot.y + bannerH }));
  const formHotspots = page.formHotspots?.map((spot) => ({ ...spot, y: spot.y + bannerH }));
  const bannerItems: DrawItem[] = [{ type: 'rect', x: 0, y: 0, width: page.pxWidth, height: bannerH, color: model.style.nav.background }];
  const logoSize = model.logo ? Math.round(bannerH * 0.68) : 0;
  if (model.logo) bannerItems.push({ type: 'image', src: model.logo.src, alt: '', x: pad, y: Math.round((bannerH - logoSize) / 2), width: logoSize, height: logoSize, optional: true });
  bannerItems.push({ type: 'text', text: title, x: pad + (model.logo ? logoSize + Math.round(BODY_TEXT_PX * 0.45) : 0), y: Math.round(bannerH * 0.64), font: `700 ${titleSize}px ${family}`, color: contrast(model.style.nav.color, model.style.nav.background) >= 3 ? model.style.nav.color : readableOn(model.style.nav.background), width: page.pxWidth - pad * 2 - (model.logo ? logoSize + Math.round(BODY_TEXT_PX * 0.45) : 0), underline: false, sizePx: titleSize });
  return {
    ...page,
    pxHeight: page.pxHeight + bannerH,
    heightM: (page.pxHeight + bannerH) / PX_PER_M,
    items: [...bannerItems, ...shift(page.items)],
    hotspots,
    ...(formHotspots ? { formHotspots } : {}),
  };
}

const SIGN_W_M = 3.2;
const SIGN_H_M = 1.1;
const SIGN_PX_PER_M = 360;

/** The face of the podium in a room's middle: the site's logo and title, dressed like its navigation. */
export function signPage(model: SiteModel, measure: Measure): PosterPage {
  const pxWidth = Math.round(SIGN_W_M * SIGN_PX_PER_M);
  const pxHeight = Math.round(SIGN_H_M * SIGN_PX_PER_M);
  const background = model.style.nav.background;
  const preferred = model.style.nav.color;
  const color = contrast(preferred, background) >= 4.5 ? preferred : readableOn(background);
  const margin = 28;
  const logoSize = model.logo ? pxHeight - margin * 2 : 0;
  const textX = margin + (logoSize ? logoSize + margin : 0);
  const width = pxWidth - textX - margin;
  const items: DrawItem[] = [];
  if (model.logo) {
    items.push({
      type: 'image',
      src: model.logo.src,
      alt: '',
      x: margin,
      y: margin,
      width: logoSize,
      height: logoSize,
      backdrop: model.logo.background ?? model.palette.background,
      optional: true,
    });
  }
  const style = { color, fontFamily: model.headingFont, fontSizePx: 72, fontWeight: 700, italic: false };
  for (let size = 72; size >= 24; size -= 6) {
    const lines = layoutRuns([{ text: model.title, style }], { width, measure, sizeFor: () => size, colorFor: () => color, lineHeight: 1.2 });
    const total = lines.reduce((sum, l) => sum + l.height, 0);
    if (total <= pxHeight - margin * 2 || size === 24) {
      let y = (pxHeight - total) / 2;
      for (const line of lines) {
        for (const f of line.fragments) {
          items.push({ type: 'text', text: f.text, x: textX + f.x, y: y + line.height * 0.72, font: f.font, color, width: f.width, underline: false });
        }
        y += line.height;
      }
      break;
    }
  }
  return { widthM: SIGN_W_M, heightM: SIGN_H_M, pxWidth, pxHeight, background, items, hotspots: [] };
}

/** The link under a canvas position, topmost-last. */
export function hitTestPage(page: PosterPage, x: number, y: number): Hotspot | null {
  for (const spot of page.hotspots) {
    if (x >= spot.x && x <= spot.x + spot.width && y >= spot.y && y <= spot.y + spot.height) return spot;
  }
  return null;
}
