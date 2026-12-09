/** The renderer-independent description of a web page. All colours are opaque `#rrggbb`. */

export interface Gradient {
  type: 'linear' | 'radial';
  /** CSS convention: 0 points up, 90 points right. */
  angleDeg: number;
  /** Positions run 0-1; null means evenly spaced between neighbours. */
  stops: { color: string; at: number | null }[];
}

export interface SurfaceImage {
  src: string;
  repeat: boolean;
  /** Tile size from background-size; 0 means the image's own size. */
  widthPx: number;
  heightPx: number;
}

/** A painted area: a colour, optionally with a gradient or image over it. */
export interface Surface {
  color: string;
  gradient?: Gradient;
  image?: SurfaceImage;
}

export interface Shadow {
  x: number;
  y: number;
  blur: number;
  color: string;
}

export interface Edge {
  width: number;
  color: string;
}

/** The decorated element around a block: card, banner, callout, underlined heading... */
export interface BoxStyle {
  /** Blocks sharing an id sit in one box, so that it can be drawn once around them. */
  id: number;
  surface: Surface;
  /** False when only edges are visible, so that no fill is painted. */
  filled: boolean;
  edges: { top?: Edge; right?: Edge; bottom?: Edge; left?: Edge };
  radiusPx: number;
  shadow?: Shadow;
  /** Spans the page, so it runs the full width of the poster. */
  wide: boolean;
}

export interface TextStyle {
  color: string;
  /** CSS font-family stack, with site web fonts aliased to their registered names. */
  fontFamily: string;
  fontSizePx: number;
  fontWeight: number;
  italic: boolean;
  letterSpacingEm?: number;
  /** Line height as a multiple of font size. */
  lineHeight?: number;
  /** As the site decorates it. When absent, links are underlined and other text isn't. */
  underline?: boolean;
  strike?: boolean;
  /** Background of an inline element: code spans, highlights, tags, button-like links. */
  background?: string;
  backgroundRadiusPx?: number;
  shadow?: Shadow;
  /** Superscript or subscript: smaller, and raised or lowered from the line. */
  baseline?: 'super' | 'sub';
  /** Drawn as a key on a keyboard, for <kbd>. */
  keycap?: boolean;
}

export interface InlineRun {
  text: string;
  style: TextStyle;
  href?: string;
}

export type Align = 'left' | 'center' | 'right';

export interface ListItem {
  runs: InlineRun[];
  children: ListBlock[];
}

interface Formatted {
  background?: string;
  box?: BoxStyle;
  /** CSS margins, for spacing blocks as the site does. */
  marginTopPx?: number;
  marginBottomPx?: number;
}

export interface HeadingBlock extends Formatted {
  kind: 'heading';
  level: 1 | 2 | 3 | 4 | 5 | 6;
  runs: InlineRun[];
  align: Align;
}
export interface ParagraphBlock extends Formatted {
  kind: 'paragraph';
  runs: InlineRun[];
  align: Align;
}
export interface ListBlock extends Formatted {
  kind: 'list';
  ordered: boolean;
  /** False for `list-style: none`. */
  markers: boolean;
  /** Computed list-style-type. */
  markerType?: string;
  start: number;
  items: ListItem[];
}
export interface QuoteBlock extends Formatted {
  kind: 'quote';
  runs: InlineRun[];
  align: Align;
}
export interface CodeBlock extends Formatted {
  kind: 'code';
  text: string;
  style: TextStyle;
}
export interface ImageBlock {
  kind: 'image';
  src: string;
  alt: string;
  /** Rendered size on the source page; 0 when unknown. */
  widthPx: number;
  heightPx: number;
  /** The size of the image itself, when known, which is what limits how well it can be enlarged. */
  naturalWidthPx?: number;
  naturalHeightPx?: number;
  href?: string;
  radiusPx?: number;
  /** object-fit: cover. */
  cover?: boolean;
  /** The words that go with it, from a <figcaption>: kept with it, beneath it. */
  caption?: InlineRun[];
}
export interface TableCellStyle {
  background?: string;
  align?: Align;
  /** A <th> heading its row, such as the first column of a timetable. */
  rowHeader?: boolean;
}
export interface TableBlock extends Formatted {
  kind: 'table';
  /** From its <caption>: what the table is, shown above it. */
  caption?: InlineRun[];
  rows: { header: boolean; cells: InlineRun[][]; cellStyles?: TableCellStyle[] }[];
  ruleColor?: string;
}
export interface RuleBlock {
  kind: 'rule';
  color: string;
}

/** One way on: a menu entry, or a card with its picture and blurb. */
export interface LinkCard {
  href: string;
  label: string;
  /** Extra words about the link, such as its title attribute. */
  detail?: string;
  /** A card's own words beneath its title. */
  description?: string;
  imageSrc?: string;
}

/**
 * A list whose entries are each a link: a menu, a set of topics, a grid of cards. On the wall it's
 * a board of hatches, one to each entry, that open like doors.
 */
export interface LinkGridBlock {
  kind: 'links';
  items: LinkCard[];
}

/** Terms and what they mean: a glossary (<dl>), or questions and answers (<details>). */
export interface DefinitionsBlock extends Formatted {
  kind: 'definitions';
  entries: { term: InlineRun[]; details: InlineRun[][] }[];
}

export type Block =
  | HeadingBlock
  | ParagraphBlock
  | ListBlock
  | QuoteBlock
  | CodeBlock
  | ImageBlock
  | TableBlock
  | RuleBlock
  | LinkGridBlock
  | DefinitionsBlock;

/**
 * nav: part of the site's main navigation, and the only links to become doors.
 * standalone: a link that is the whole of its paragraph or list item, or in other menus.
 * inline: a link inside running text. Both stay clickable on the poster holding them.
 */
export type LinkRole = 'nav' | 'pager' | 'standalone' | 'inline';

/** Stepping through a series: a comic's first, previous, next and latest, or one at random. */
export type PagerKind = 'first' | 'prev' | 'next' | 'last' | 'random';

export interface LinkTarget {
  href: string;
  label: string;
  /** Extra words the page gives about the link: its title, ARIA label or image alt text. */
  detail?: string;
  role: LinkRole;
  imageSrc?: string;
  /** For a paging link, which way it steps. */
  pager?: PagerKind;
}

export interface Palette {
  background: string;
  surface: string;
  text: string;
  heading: string;
  link: string;
  accent: string;
}

export interface LogoRef {
  src: string;
  alt: string;
  /** The colour the logo sits on in the page. Logos are drawn for a particular backdrop. */
  background?: string;
  /** What to try if this one turns out not to be usable. */
  fallbacks?: string[];
}

export interface FontFaceDef {
  /** Family name as written in the site's CSS. */
  family: string;
  /** Unique name it is registered under in this document, so sites can't collide. */
  alias: string;
  src: string;
  weight: string;
  style: string;
  unicodeRange?: string;
}

/** How the site's main navigation is dressed, which is how its doors are dressed. */
export interface NavStyle {
  background: string;
  color: string;
  fontFamily: string;
  fontWeight: number;
}

/** The site-wide styling that a room's architecture is finished in. */
export interface SiteStyle {
  wall: Surface;
  /** Site banner, used for the band around the top of the walls. */
  header?: Surface;
  /** Site footer, used for the panelling around the bottom of the walls. */
  footer?: Surface;
  nav: NavStyle;
  /** The commonest corner radius on the page. */
  radiusPx: number;
  /** The commonest border colour on the page. */
  borderColor?: string;
  /** Colours by how much of the page they cover, largest first, page background excluded. */
  swatches: string[];
}

export interface SiteModel {
  url: string;
  title: string;
  /** Set when this is an error page, not the site itself: what went wrong, as in "504 Gateway Timeout". */
  problem?: string;
  /** The HTTP status that came with an error page, such as 403 for a site that refuses us. */
  problemStatus?: number;
  /** The page's own summary, from its meta description. */
  description?: string;
  logo?: LogoRef;
  palette: Palette;
  style: SiteStyle;
  fonts: FontFaceDef[];
  baseFontPx: number;
  headingFont: string;
  bodyFont: string;
  blocks: Block[];
  links: LinkTarget[];
}
