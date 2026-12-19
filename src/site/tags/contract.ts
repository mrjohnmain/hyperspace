/**
 * The contract every HTML tag adapter keeps. An adapter holds everything specific to one tag:
 * whether it is shown at all, how it sits in the flow of text, and how it is read into blocks.
 * Adapters are found automatically: any module in ./adapters whose default export is an
 * adapter, or an array of them, is registered. See ./registry.ts.
 */
import type { RGBA } from '../color';
import type { Align, Block, BoxStyle, Edge, FormControl, InlineRun, LinkRole, PagerKind, TextStyle } from '../model';

/** Where the walk is in the page, passed down to each element. */
export interface WalkContext {
  /** The link that text here belongs to, when inside one. */
  href?: string;
  /** Inside the main navigation: links become doors and produce no text blocks. */
  inNav: boolean;
  /** Inside the page <header>: paragraphs made only of links are navigation. */
  inHeader: boolean;
}

/** Computed properties that are inherited, read up the tree where the environment doesn't. */
export type InheritedProperty = 'color' | 'fontFamily' | 'fontSize' | 'fontWeight' | 'fontStyle' | 'textAlign' | 'textTransform';

/** Formatting that every kind of block shares. */
export interface BlockFormatting {
  background?: string;
  box?: BoxStyle;
  marginTopPx?: number;
  marginBottomPx?: number;
  control?: 'element' | 'anchor';
}

/**
 * What the extractor offers an adapter: the page's computed styles, its links, and the means to
 * read further elements and to put blocks on the walls.
 */
export interface ExtractionContext {
  readonly pageUrl: string;
  /** The element chosen as the site's logo, which is shown on the podium rather than the walls. */
  readonly logo: Element | null;
  /** Whether the page header is itself the main navigation. */
  readonly headerIsNav: boolean;
  readonly hasLayout: boolean;

  css(el: Element): CSSStyleDeclaration;
  inherited(el: Element, prop: InheritedProperty): string;
  /** The rendered size, or null where there is no layout. */
  rect(el: Element): { width: number; height: number } | null;
  /** Hidden by the page, by its own rules, or because its tag's display is inhibited. */
  isHidden(el: Element): boolean;
  /** Whether el or any ancestor below `stop` is hidden. */
  isHiddenChain(el: Element, stop: Element): boolean;
  /** The opaque colour behind an element. */
  backgroundOf(el: Element): RGBA;
  edgeOf(el: Element, side: 'Top' | 'Right' | 'Bottom' | 'Left'): Edge | undefined;
  formatting(el: Element): BlockFormatting;
  align(el: Element): Align;
  textStyle(el: Element): TextStyle;

  /** The href to follow, or undefined for non-web schemes and links to this same page. */
  linkHref(a: Element): string | undefined;
  registerLink(href: string, label: string, role: LinkRole, imageSrc?: string, pager?: PagerKind, group?: string, current?: boolean): void;
  /** Explicit navigation/category words and current-item state for a link, when present. */
  linkSemantics?(el: Element): { group?: string; current?: boolean };
  /** Classifies links in a finished block; returns whether the block is nothing but links. */
  classifyLinks(runs: InlineRun[], ctx: WalkContext): boolean;
  imageSource(img: HTMLImageElement): string | null;
  /** An SVG as an image URL, standing on its own. */
  svgSource(el: Element): string;

  /**
   * Reads a node's contents as a line of text. `intercept` sees each element first, and returns
   * true when it has dealt with it itself.
   */
  collectRuns(node: Node, href: string | undefined, out: InlineRun[], intercept?: (el: Element) => boolean): void;
  /** Merges adjacent same-styled runs and collapses whitespace across run boundaries. */
  tidyRuns(runs: InlineRun[]): InlineRun[];
  /** Turns runs gathered so far into a paragraph, and empties `raw`. */
  flushRuns(raw: InlineRun[], el: Element, ctx: WalkContext): void;

  /** Reads an element through its own tag's adapter. */
  walk(el: Element, ctx: WalkContext): void;
  /** Reads an element's children: runs of text become paragraphs, other elements are walked. */
  walkChildren(el: Element, ctx: WalkContext): void;
  /** Adds a picture for an element whose CSS background is an image, and has no text over it. */
  backgroundImage(el: Element, ctx: WalkContext): void;

  /** Puts a block on the walls, in reading order. */
  emit(block: Block): void;
  /** Runs `read` with what it emits going after the page's own content, as other menus do. */
  afterContent(read: () => void): void;
  /** Runs `read` and hands back what it would have emitted, instead of emitting it, to be changed and emitted again. */
  capture(read: () => void): Block[];
  /** Whether this is the page's principal menu, whose links become doors. */
  isMainNav(el: Element): boolean;
  /** Reads one form control with this page's tag adapter, when it has one. */
  formControl?(el: Element, form: FormReading): FormControl | null;
}

/** What a form adapter has already worked out that each control needs. */
export interface FormReading {
  /** The form's absolute action, for submitter overrides. */
  action: string;
  /** Label text by id, for <label for>. */
  labels: Map<string, string>;
  /** Text for an aria-describedby list. */
  describedBy(el: Element): string;
  /** The model fieldset id around a control, if any. */
  fieldsetOf(el: Element): string | undefined;
  /** The actual disabled state, including fieldsets. */
  disabled(el: Element): boolean;
  /** Whether the page shows this control (hidden inputs count as not shown, but are submitted). */
  visible(el: Element): boolean;
  /** A control's stable id within its form. */
  controlId(el: Element): string;
  /** What the page calls this control. */
  label(el: Element): string;
}

export interface TagAdapter {
  /** The tag this adapter reads, such as 'IMG'. Case doesn't matter. */
  readonly tag: string;
  /**
   * False inhibits the tag: elements with it are left out, with everything inside them, as
   * though the page had hidden them. Their text, pictures and links don't appear.
   */
  readonly display: boolean;
  /** ARIA roles that make an element of another tag read as this one, as role="navigation" does a <nav>. */
  readonly roles?: readonly string[];
  /** Always a block of its own, whatever its CSS says, so it is never read as part of a line of text. */
  readonly breaksText?: boolean;
  /** Its CSS margins space it from its neighbours on a poster. */
  readonly usesMargins?: boolean;
  /** Leaves out a particular element, beyond the page's own ways of hiding things. */
  omit?(el: Element, page: ExtractionContext): boolean;
  /** Reads an element standing as a block of its own. */
  extract(el: Element, ctx: WalkContext, page: ExtractionContext): void;
  /** Within a line of text: what the element contributes, in place of its contents. */
  inlineRuns?(el: Element, href: string | undefined, page: ExtractionContext): InlineRun[];
  /** Within a line of text: the link its contents lead to, given the one around it. */
  linkFor?(el: Element, href: string | undefined, page: ExtractionContext): string | undefined;
  /** Reads this element as a control in a form. Other tags leave this out. */
  formControl?(el: Element, page: ExtractionContext, form: FormReading): FormControl | null;
}

/** Declares an adapter, checking it against the contract. */
export function defineTag(adapter: TagAdapter): TagAdapter {
  return adapter;
}
