/**
 * Paginates a page's blocks into posters. A poster is a list of absolute draw items on a
 * canvas, plus clickable hotspots. Pure: it needs only a text measuring function.
 */
import { contrast, ensureContrast, readableOn } from '../site/color';
import type { Block, BoxStyle, CodeBlock, Edge, ImageBlock, InlineRun, ListBlock, Palette, Shadow, SiteModel, Surface, TableBlock } from '../site/model';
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
import { fontCss, layoutPreformatted, layoutRuns, type Fragment, type Line, type Measure } from './text';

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

export type DrawItem = RectItem | BoxItem | TextItem | ImageItem;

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
}

const CANVAS_W = Math.round(POSTER_W_M * PX_PER_M);
const CANVAS_MAX_H = Math.round(POSTER_MAX_H_M * PX_PER_M);
const INNER_W = CANVAS_W - POSTER_PADDING_PX * 2;
const INDENT = 44;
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
  draw(y: number): { items: DrawItem[]; hotspots: Hotspot[] };
}

interface PageBuilder {
  items: DrawItem[];
  hotspots: Hotspot[];
  y: number;
  firstHeading?: string;
  /** The open backdrop, which the next block extends if it shares its key. */
  openKey?: string;
  openItem?: RectItem | BoxItem;
  /** Bottom margin of the previous block, which collapses with the next one's top margin. */
  pendingMargin: number;
}

interface PlaceOptions {
  background?: string;
  box?: BoxStyle;
  bar?: string;
  keepWithNext?: number;
  marginTop?: number;
  marginBottom?: number;
}

/** Each column takes room according to what it holds, within limits, not an equal share. */
export function columnWidths(block: TableBlock, inner: number, gap: number): number[] {
  const columns = block.rows.reduce((max, row) => Math.max(max, row.cells.length), 1);
  const weights = Array.from({ length: columns }, (_, c) => {
    const longest = block.rows.reduce((max, row) => Math.max(max, textOf(row.cells[c] ?? []).length), 0);
    return Math.max(MIN_COLUMN_WEIGHT, Math.min(MAX_COLUMN_WEIGHT, longest));
  });
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  return weights.map((weight) => ((inner - gap * (columns - 1)) * weight) / total);
}

const MIN_COLUMN_WEIGHT = 10;
const MAX_COLUMN_WEIGHT = 70;

/** An image can't take up more of a poster than this, to leave room for what goes with it. */
const MAX_IMAGE_H = CANVAS_MAX_H * 0.62;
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
    y,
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
  };
}

export class Paginator {
  /** For captions, so that they match the page. */
  captionFont = 'system-ui, sans-serif';
  readonly pages: PosterPage[] = [];
  private page: PageBuilder = this.freshPage();
  private readonly posterBg: string;
  /** Canvas pixels per CSS pixel on this site. */
  private readonly scale: number;

  constructor(
    private readonly palette: Palette,
    private readonly basePx: number,
    private readonly measure: Measure,
  ) {
    this.posterBg = palette.surface;
    this.scale = BODY_TEXT_PX / (basePx || 16);
  }

  private freshPage(): PageBuilder {
    return { items: [], hotspots: [], y: POSTER_PADDING_PX, pendingMargin: 0 };
  }

  private isEmpty(): boolean {
    return this.page.items.length === 0;
  }

  private spaceLeft(): number {
    return CANVAS_MAX_H - POSTER_PADDING_PX - this.page.y;
  }

  private finishPage(): void {
    if (this.isEmpty()) return;
    const pxHeight = Math.round(Math.max(this.page.y + POSTER_PADDING_PX, 240));
    this.pages.push({
      widthM: POSTER_W_M,
      heightM: pxHeight / PX_PER_M,
      pxWidth: CANVAS_W,
      pxHeight,
      background: this.posterBg,
      items: this.page.items,
      hotspots: this.page.hotspots,
      firstHeading: this.page.firstHeading,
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
    const surface = block.box?.surface;
    if (block.box?.filled && surface?.image) return null;
    if (block.box?.filled && surface?.gradient) {
      const { stops } = surface.gradient;
      return stops[Math.floor(stops.length / 2)].color;
    }
    return block.background ?? this.posterBg;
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

  private makeBackdrop(options: PlaceOptions, y: number, height: number): RectItem | BoxItem {
    const { box, background } = options;
    if (!box) return { type: 'rect', x: 0, y, width: CANVAS_W, height, color: background as string };
    const x = box.wide ? 0 : POSTER_PADDING_PX - BOX_INSET;
    const scaledEdge = (edge: Edge | undefined) => edge && { color: edge.color, width: Math.min(MAX_EDGE_PX, Math.max(1, edge.width * this.scale)) };
    const edges: BoxStyle['edges'] = {};
    for (const side of ['top', 'right', 'bottom', 'left'] as const) {
      const edge = scaledEdge(box.edges[side]);
      if (edge) edges[side] = edge;
    }
    return {
      type: 'box',
      x,
      y,
      width: box.wide ? CANVAS_W : INNER_W + BOX_INSET * 2,
      height,
      ...(box.filled ? { surface: box.surface } : {}),
      edges,
      radius: Math.min(box.radiusPx * this.scale, 60),
      ...(box.shadow ? { shadow: { ...box.shadow, x: box.shadow.x * this.scale, y: box.shadow.y * this.scale, blur: box.shadow.blur * this.scale } } : {}),
    };
  }

  /** Places rows, moving to a new page when one doesn't fit, with a backdrop for each segment. */
  private place(rows: Row[], options: PlaceOptions = {}): void {
    if (!rows.length) return;
    const { background, box, bar, keepWithNext = 0, marginTop = DEFAULT_GAP, marginBottom = DEFAULT_GAP } = options;
    const key = box ? `box:${box.id}` : background ? `bg:${background}` : undefined;
    if (!this.isEmpty()) this.page.y += Math.max(marginTop, this.page.pendingMargin);
    const first = rows[0].height + keepWithNext;
    if (first > this.spaceLeft() && !this.isEmpty()) this.finishPage();

    const joins = !!key && !this.isEmpty() && this.page.openKey === key;
    let joined = joins ? this.page.openItem : undefined;
    let segmentStart = this.page.y;
    let segmentIndex = this.page.items.length;
    const closeSegment = () => {
      const height = this.page.y - segmentStart;
      if (height <= 0) return;
      const inserts: DrawItem[] = [];
      if (key) {
        if (joined) {
          joined.height = this.page.y + BACKDROP_OVERHANG - joined.y;
        } else {
          const item = this.makeBackdrop(options, segmentStart - BACKDROP_OVERHANG, height + BACKDROP_OVERHANG * 2);
          inserts.push(item);
          this.page.openItem = item;
          this.page.openKey = key;
        }
      } else {
        this.page.openKey = undefined;
        this.page.openItem = undefined;
      }
      if (bar) inserts.push({ type: 'rect', x: POSTER_PADDING_PX, y: segmentStart, width: 8, height, color: bar });
      this.page.items.splice(segmentIndex, 0, ...inserts);
    };
    for (const row of rows) {
      if (row.height > this.spaceLeft() && !this.isEmpty()) {
        closeSegment();
        this.finishPage();
        segmentStart = this.page.y;
        segmentIndex = 0;
        joined = undefined;
      }
      const { items, hotspots } = row.draw(this.page.y);
      this.page.items.push(...items);
      this.page.hotspots.push(...hotspots);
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

  add(block: Block, previous?: Block, next?: Block): void {
    switch (block.kind) {
      case 'heading': {
        // Major headings begin a new poster unless the current one has barely started.
        if (block.level <= 2 && !this.isEmpty() && this.page.y > CANVAS_MAX_H * 0.3) this.finishPage();
        const rows = this.textRows(block.runs, this.backdropFor(block), POSTER_PADDING_PX, INNER_W, block.align);
        const wasFirst = !this.page.firstHeading;
        // A heading goes with what follows it, and all of a picture has to fit if that's what it is.
        const keepWithNext = next?.kind === 'image' ? this.imageSize(next).height + BODY_TEXT_PX : BODY_TEXT_PX * 2.7;
        this.place(rows, { marginTop: BODY_TEXT_PX * 1.3, ...this.placement(block), keepWithNext });
        if (wasFirst) this.page.firstHeading = textOf(block.runs);
        return;
      }
      case 'paragraph':
        this.place(this.textRows(block.runs, this.backdropFor(block), POSTER_PADDING_PX, INNER_W, block.align), this.placement(block));
        return;
      case 'quote': {
        const backdrop = this.backdropFor(block);
        const indent = POSTER_PADDING_PX + 32;
        // A site's own left border stands for the bar. Otherwise a quote still needs marking out.
        const bar = block.box?.edges.left ? undefined : ensureContrast(this.palette.accent, backdrop ?? this.posterBg, 2);
        this.place(this.textRows(block.runs, backdrop, indent, CANVAS_W - indent - POSTER_PADDING_PX, block.align), {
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
              items: [{ type: 'rect', x: POSTER_PADDING_PX, y: y + 9, width: INNER_W, height: 2, color: ensureContrast(block.color, this.posterBg, 1.5) }],
              hotspots: [],
            }),
          },
        ]);
        return;
      case 'image':
        this.image(block, previous, next);
        return;
    }
  }

  private listRows(list: ListBlock, depth: number, backdrop: string | null): Row[] {
    const rows: Row[] = [];
    const left = POSTER_PADDING_PX + (list.markers ? INDENT : 0) + depth * INDENT;
    const width = CANVAS_W - left - POSTER_PADDING_PX;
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
    const lines = layoutPreformatted(block.text, font, size, color, INNER_W, this.measure);
    this.place(lines.map((l) => this.lineRow(l, POSTER_PADDING_PX)), { background: backdrop, ...this.placement(block) });
  }

  private table(block: TableBlock): void {
    const backdrop = this.backdropFor(block) ?? this.posterBg;
    const gap = 16;
    const widths = columnWidths(block, INNER_W, gap);
    const columnX = (c: number) => POSTER_PADDING_PX + widths.slice(0, c).reduce((sum, width) => sum + width + gap, 0);
    const rule = ensureContrast(block.ruleColor ?? this.palette.text, backdrop, 1.4);
    const rows: Row[] = block.rows.map((row) => {
      const cells = row.cells.map((runs, c) => {
        const cellBackdrop = row.cellStyles?.[c]?.background ?? backdrop;
        return layoutRuns(row.header ? runs.map((r) => ({ ...r, style: { ...r.style, fontWeight: Math.max(r.style.fontWeight, 700) } })) : runs, {
          width: widths[c],
          measure: this.measure,
          sizeFor: (style) => fontPx(style.fontSizePx, this.basePx),
          colorFor: this.colorOn(cellBackdrop),
          align: row.cellStyles?.[c]?.align ?? 'left',
        });
      });
      const height = Math.max(BODY_TEXT_PX * 1.35, ...cells.map((lines) => lines.reduce((sum, l) => sum + l.height, 0))) + 12;
      return {
        height,
        draw: (y) => {
          const items: DrawItem[] = [];
          const hotspots: Hotspot[] = [];
          cells.forEach((lines, c) => {
            const x = columnX(c);
            const fill = row.cellStyles?.[c]?.background;
            if (fill) items.push({ type: 'rect', x: x - gap / 2, y, width: widths[c] + gap, height, color: fill });
            let lineY = y + 6;
            for (const line of lines) {
              const drawn = this.lineRow(line, x).draw(lineY);
              items.push(...drawn.items);
              hotspots.push(...drawn.hotspots);
              lineY += line.height;
            }
          });
          items.push({ type: 'rect', x: POSTER_PADDING_PX, y: y + height - 1, width: INNER_W, height: 1, color: rule });
          return { items, hotspots };
        },
      };
    });
    this.place(rows, this.placement(block));
  }

  /** The space an image takes on a poster. */
  private imageSize(block: ImageBlock): { width: number; height: number } {
    const small = block.widthPx > 0 && block.widthPx <= FLOW_IMAGE_MAX_PX && block.heightPx <= FLOW_IMAGE_MAX_PX;
    return small ? flowImageSizePx(block.widthPx, block.heightPx, INNER_W) : posterImageSizePx(block.widthPx, block.heightPx, INNER_W, MAX_IMAGE_H);
  }

  /** Images stay in the flow of the page, next to the words that go with them. */
  private image(block: ImageBlock, previous: Block | undefined, next: Block | undefined): void {
    const size = this.imageSize(block);
    const x = POSTER_PADDING_PX + (INNER_W - size.width) / 2;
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
      // Whatever text follows is probably its caption or story, so don't part them.
      { keepWithNext: followedByWords ? BODY_TEXT_PX * 3 : 0 },
    );
    // With no words around it, its description is all the context it has.
    if (!followedByWords && !isWords(previous) && isUsefulAlt(block.alt)) {
      const style = { color: this.palette.text, fontFamily: this.captionFont, fontSizePx: this.basePx, fontWeight: 400, italic: true };
      this.place(this.textRows([{ text: block.alt, style }], this.posterBg, POSTER_PADDING_PX, INNER_W, 'center'), { marginTop: BODY_TEXT_PX * 0.4 });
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

const textLength = (page: PosterPage) => page.items.reduce((sum, item) => sum + (item.type === 'text' ? item.text.trim().length : 0), 0);

/** A page of text too slight to be a poster by itself. */
export function isThinPage(page: PosterPage): boolean {
  return !page.picture && !page.items.some((item) => item.type === 'image') && textLength(page) < THIN_POSTER_CHARS;
}

/** So little text that, with anything else on show, it's better left off. */
export function isScrapPage(page: PosterPage): boolean {
  return isThinPage(page) && textLength(page) < NEGLIGIBLE_CHARS;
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
  };
}

/** Folds any page too slight to stand alone into the text next to it. */
export function foldThinPages(pages: PosterPage[]): PosterPage[] {
  const out: PosterPage[] = [];
  const fits = (a: PosterPage, b: PosterPage) => a.pxHeight + b.pxHeight - POSTER_PADDING_PX * 2 + MERGE_GAP_PX <= MERGED_MAX_H;
  pages.forEach((page) => {
    const previous = [...out].reverse().find((p) => !p.picture);
    if (isThinPage(page) && previous && fits(previous, page)) {
      out[out.indexOf(previous)] = joinPages(previous, page);
      return;
    }
    // Nothing before it to join, so the next text page takes it.
    const lastJoined = out[out.length - 1];
    if (lastJoined && isThinPage(lastJoined) && !page.picture && fits(lastJoined, page)) {
      out[out.length - 1] = joinPages(lastJoined, page);
      return;
    }
    out.push(page);
  });
  // A scrap with no text to join: the page's other content can do without it.
  const scraps = out.filter(isScrapPage);
  return scraps.length < out.length ? out.filter((page) => !scraps.includes(page)) : out;
}

export function paginate(blocks: Block[], palette: Palette, basePx: number, measure: Measure): PosterPage[] {
  const paginator = new Paginator(palette, basePx, measure);
  const compact = compactBlocks(blocks.filter((block) => block.kind !== 'image' || !isTooSmallToShow(block)));
  const firstRun = compact.flatMap((block) => (block.kind === 'paragraph' ? block.runs : []))[0];
  if (firstRun) paginator.captionFont = firstRun.style.fontFamily;
  compact.forEach((block, i) => paginator.add(block, compact[i - 1], compact[i + 1]));
  return foldThinPages(paginator.finish());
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
