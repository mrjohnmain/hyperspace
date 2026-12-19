/**
 * Reads a laid-out document into a SiteModel. Computed styles carry the real cascade, so
 * colours, fonts and sizes come from what the site actually renders. Layout-less
 * environments still work: sizes fall back to attributes.
 *
 * What is particular to each tag lives in its adapter, under ./tags/adapters. This file walks the
 * page, hands each element to its adapter, and offers adapters what they need along the way.
 */
import { blend, composite, contrast, ensureContrast, parseColor, readableOn, toHex, type RGBA } from './color';
import { parseBackgroundLayer, parseBackgroundSize, parseShadow } from './cssValues';
import { aliasStack } from './fonts';
import type {
  Align,
  Block,
  BoxStyle,
  Edge,
  FontFaceDef,
  FormControl,
  InlineRun,
  LinkRole,
  LinkTarget,
  ListBlock,
  PagerKind,
  LogoRef,
  NavStyle,
  Palette,
  ParagraphBlock,
  SiteModel,
  SiteStyle,
  Surface,
  TextStyle,
} from './model';
import { isAdElement, isAdLabel } from './adFilter';
import { isNonContentLink } from './linkFilter';
import { fillLinkTargetSemantics, isMenuContext, linkSemantics, mergeLinkTarget, normaliseGroupLabel } from './navigation';
import type { PageMeta } from './sanitize';
import { pageKey } from './proxyUrl';
import type { BlockFormatting, ExtractionContext, FormReading, InheritedProperty, WalkContext } from './tags/contract';
import { defaultTagRegistry, type TagRegistry } from './tags/registry';

export type { WalkContext } from './tags/contract';

const HEADING_SIZES: Record<string, number> = { H1: 32, H2: 24, H3: 18.72, H4: 16, H5: 13.28, H6: 10.72 };
const MIN_BACKGROUND_IMAGE_PX = 200;
const MIN_ACCENT_CONTRAST = 1.5;
const BROWSER_BUTTON_GREY = '#efefef';
const WIDE_FRACTION = 0.9;
const MAX_SWATCH_ELEMENTS = 2000;
const MAIN_NAV_HINT = /\b(main|primary|global|site|top|header)\b|main[-_]?(nav|menu)|primary[-_]?(nav|menu)/i;
const OTHER_NAV_HINT = /breadcrumb|pagination|pager|footer|sidebar|side[-_]?nav|\btoc\b|contents|language|lang-|skip|secondary|social|utility|legal|on.this.page|related|tabs/i;
const WHITE: RGBA = { r: 255, g: 255, b: 255, a: 1 };
const SVG_PAINT = ['fill', 'fill-opacity', 'fill-rule', 'stroke', 'stroke-opacity', 'stroke-width', 'opacity', 'display', 'visibility'];
const SVG_UNPAINTED = new Set(['defs', 'title', 'desc', 'style', 'metadata', 'lineargradient', 'radialgradient', 'stop', 'clippath', 'mask', 'filter']);
/** Below this, a <main> is a shell for content the page's scripts would have added. */
const MIN_MAIN_TEXT = 200;
const MAIN_SELECTORS = ['main', '[role="main"]', '#main-content', '#mw-content-text', '#content', '#main', '.main-content'];

/** The element holding the page's real content, when the page says which that is. */
export function findMainContent(doc: Document): Element | null {
  for (const selector of MAIN_SELECTORS) {
    const el = doc.querySelector(selector);
    if (el && el !== doc.body && ((el.textContent ?? '').trim().length >= MIN_MAIN_TEXT || el.querySelector('img'))) return el;
  }
  const articles = doc.querySelectorAll('article');
  return articles.length === 1 && (articles[0].textContent ?? '').trim().length >= MIN_MAIN_TEXT ? articles[0] : null;
}

class Extractor implements ExtractionContext {
  private readonly content: Block[] = [];
  /** Menus other than the main one, which follow the page's real content. */
  private readonly deferred: Block[] = [];
  /** Everything around the main content: banners, notices, sidebars. It follows the content. */
  private readonly surroundings: Block[] = [];
  private sink: Block[] = this.content;
  private mainContent: Element | null = null;
  private readonly boxes = new WeakMap<Element, BoxStyle | null>();
  private nextBoxId = 1;
  private mainNav: Element | null = null;
  private headerIsNavValue = false;
  /** The line of links standing in for a main menu, on pages without one. */
  private adoptedNav: ParagraphBlock | null = null;
  private readonly links = new Map<string, LinkTarget>();
  private readonly view: Window;
  readonly hasLayout: boolean;
  private readonly pageKeyValue: string;
  private readonly styles = new WeakMap<Element, CSSStyleDeclaration>();
  private readonly backgrounds = new WeakMap<Element, RGBA>();
  readonly pageBackground: RGBA;
  private readonly usedFamilies = new Map<string, number>();
  private readonly linkSemanticsCache = new WeakMap<Element, ReturnType<typeof linkSemantics>>();

  constructor(
    private readonly doc: Document,
    readonly pageUrl: string,
    private readonly faces: FontFaceDef[],
    readonly logo: Element | null,
    private readonly tags: TagRegistry,
  ) {
    this.view = doc.defaultView as Window;
    this.pageKeyValue = pageKey(pageUrl);
    this.hasLayout = (doc.body?.getBoundingClientRect().width ?? 0) > 0;
    this.pageBackground = this.computePageBackground();
    this.mainNav = this.findMainNav();
    this.headerIsNavValue = this.mainNav?.tagName === 'HEADER';
    this.mainContent = findMainContent(doc);
    if (this.mainContent) this.sink = this.surroundings;
  }

  get blocks(): Block[] {
    return [...this.content, ...this.surroundings, ...this.deferred];
  }

  get headerIsNav(): boolean {
    return this.headerIsNavValue;
  }

  isMainNav(el: Element): boolean {
    return el === this.mainNav;
  }

  formControl(el: Element, form: FormReading): FormControl | null {
    return this.tags.adapterFor(el)?.formControl?.(el, this, form) ?? null;
  }

  emit(block: Block): void {
    this.sink.push(block);
  }

  capture(read: () => void): Block[] {
    const previous = this.sink;
    const caught: Block[] = [];
    this.sink = caught;
    try {
      read();
    } finally {
      this.sink = previous;
    }
    return caught;
  }

  afterContent(read: () => void): void {
    const previous = this.sink;
    this.sink = this.deferred;
    try {
      read();
    } finally {
      this.sink = previous;
    }
  }

  /** The page's principal menu: scored, since many pages have several <nav> elements. */
  private findMainNav(): Element | null {
    const score = (nav: Element): number => {
      const links = Array.from(nav.querySelectorAll('a[href]')).filter((a) => !this.isHiddenChain(a, nav) && !this.isNonContentAnchor(a));
      if (!links.length || this.isHiddenChain(nav, this.doc.documentElement)) return -Infinity;
      const hints = [nav.getAttribute('aria-label'), nav.id, nav.getAttribute('class')].filter(Boolean).join(' ');
      if (nav.closest('footer, [role="contentinfo"], aside')) return -Infinity;
      if (OTHER_NAV_HINT.test(hints)) return -Infinity;
      let points = 0;
      if (nav.closest('header, [role="banner"]')) points += 3;
      if (MAIN_NAV_HINT.test(hints)) points += 3;
      if (links.length >= 2 && links.length <= 12) points += 2;
      if (links.length > 30) points -= 2;
      const top = this.hasLayout ? nav.getBoundingClientRect().top : null;
      if (top !== null && top < 300) points += 2;
      return points;
    };
    let best: Element | null = null;
    let bestScore = -Infinity;
    // Ties go to the first in the document, as querySelectorAll gives document order.
    this.doc.querySelectorAll('nav, [role="navigation"]').forEach((nav) => {
      const points = score(nav);
      if (points > bestScore) {
        best = nav;
        bestScore = points;
      }
    });
    if (best) return best;
    // No <nav> at all: a page header with links is doing the same job.
    const header = this.doc.querySelector('body > header, body > * > header');
    return header && header.querySelectorAll('a[href]').length >= 2 ? header : null;
  }

  css(el: Element): CSSStyleDeclaration {
    let style = this.styles.get(el);
    if (!style) {
      style = this.view.getComputedStyle(el);
      this.styles.set(el, style);
    }
    return style;
  }

  /** A computed value, walking up the tree where the environment doesn't resolve inheritance. */
  inherited(el: Element, prop: InheritedProperty): string {
    for (let node: Element | null = el; node; node = node.parentElement) {
      const value = this.css(node)[prop];
      if (value) return value;
    }
    return '';
  }

  private computePageBackground(): RGBA {
    for (const el of [this.doc.body, this.doc.documentElement]) {
      if (!el) continue;
      const c = parseColor(this.css(el).backgroundColor);
      if (c && c.a > 0) return composite(c, WHITE);
    }
    return WHITE;
  }

  /** The opaque colour behind an element. */
  backgroundOf(el: Element): RGBA {
    const known = this.backgrounds.get(el);
    if (known) return known;
    const own = parseColor(this.css(el).backgroundColor);
    const parent = el.parentElement ? this.backgroundOf(el.parentElement) : this.pageBackground;
    const result = own && own.a > 0 && el !== this.doc.documentElement ? composite(own, parent) : parent;
    this.backgrounds.set(el, result);
    return result;
  }

  private blockBackground(el: Element): string | undefined {
    const bg = toHex(this.backgroundOf(el));
    return bg === toHex(this.pageBackground) ? undefined : bg;
  }

  rect(el: Element): { width: number; height: number } | null {
    if (!this.hasLayout) return null;
    const r = el.getBoundingClientRect();
    return { width: r.width, height: r.height };
  }

  isHidden(el: Element): boolean {
    const adapter = this.tags.adapterFor(el);
    if (!adapter.display || adapter.omit?.(el, this)) return true;
    if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return true;
    // Search boxes are forms, whatever element holds them.
    // Search landmarks are forms now, not blanket-hidden regions. A search landmark with no
    // controls at all is still page furniture, as before.
    if ((el.getAttribute('role') ?? '').toLowerCase() === 'search' && !el.querySelector('form, input, textarea, select, button')) return true;
    if (isAdElement(el)) return true;
    const style = this.css(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return true;
    if (style.opacity === '0') return true;
    const r = this.rect(el);
    // Visually-hidden (screen reader only) technique: a clipped 1px box.
    return !!r && r.width <= 1 && r.height <= 1 && style.position === 'absolute';
  }

  private isInlineElement(el: Element): boolean {
    if (this.tags.breaksText(el)) return false;
    const display = this.css(el).display;
    if (display && !display.startsWith('inline') && display !== 'contents') return false;
    return !el.querySelector(this.tags.blockSelector);
  }

  textStyle(el: Element): TextStyle {
    const tag = el.tagName;
    const size = parseFloat(this.inherited(el, 'fontSize')) || HEADING_SIZES[tag] || this.closestHeadingSize(el) || 16;
    const rawWeight = this.inherited(el, 'fontWeight');
    let weight = rawWeight === 'bold' ? 700 : rawWeight === 'normal' ? 400 : parseInt(rawWeight, 10);
    if (!weight) weight = el.closest('h1,h2,h3,h4,h5,h6,b,strong,th') ? 700 : 400;
    const fontStyle = this.inherited(el, 'fontStyle');
    const italic = fontStyle ? fontStyle.includes('italic') || fontStyle.includes('oblique') : !!el.closest('em,i,cite');
    const colour = parseColor(this.inherited(el, 'color')) ?? { r: 0, g: 0, b: 0, a: 1 };
    const family = this.inherited(el, 'fontFamily') || 'serif';
    this.usedFamilies.set(family, (this.usedFamilies.get(family) ?? 0) + 1);
    return {
      color: toHex(composite(colour, this.backgroundOf(el))),
      fontFamily: aliasStack(family, this.faces),
      fontSizePx: size,
      fontWeight: weight,
      italic,
      ...this.textDecor(el, size),
    };
  }

  /** The optional text styling, omitted where the site sets nothing. */
  private textDecor(el: Element, size: number): Partial<TextStyle> {
    const style = this.css(el);
    const decor: Partial<TextStyle> = {};
    const spacing = parseFloat(style.letterSpacing);
    if (spacing) decor.letterSpacingEm = spacing / size;
    const lineHeight = parseFloat(style.lineHeight);
    if (style.lineHeight?.endsWith('px') && lineHeight) decor.lineHeight = Math.min(2.2, Math.max(1.05, lineHeight / size));
    const shadow = parseShadow(style.textShadow);
    if (shadow) decor.shadow = shadow;

    // Decorations and inline backgrounds apply through inline ancestors, up to the block.
    let underline: boolean | undefined;
    for (let node: Element | null = el; node; node = node.parentElement) {
      const css = this.css(node);
      const line = css.textDecorationLine || css.textDecoration || '';
      if (line) {
        if (line.includes('underline')) underline = true;
        if (line.includes('line-through')) decor.strike = true;
        if (underline === undefined && line.includes('none')) underline = false;
      }
      const display = css.display;
      if (display && !display.startsWith('inline')) break;
      if (!decor.background && node.tagName !== 'BODY') {
        const fill = parseColor(css.backgroundColor);
        if (fill && fill.a > 0) {
          decor.background = toHex(this.backgroundOf(node));
          const radius = parseFloat(css.borderTopLeftRadius);
          if (radius) decor.backgroundRadiusPx = radius;
        }
      }
    }
    if (underline !== undefined && this.hasLayout) decor.underline = underline;
    return decor;
  }

  private surfaceOf(el: Element, withImage = true): Surface {
    const backdrop = this.backgroundOf(el);
    const css = this.css(el);
    const surface: Surface = { color: toHex(backdrop) };
    const layer = parseBackgroundLayer(css.backgroundImage, backdrop);
    if (layer?.kind === 'gradient') surface.gradient = layer.gradient;
    if (layer?.kind === 'url' && withImage) {
      const repeat = css.backgroundRepeat ?? '';
      surface.image = { src: layer.src, repeat: !repeat.startsWith('no-repeat'), ...parseBackgroundSize(css.backgroundSize) };
    }
    return surface;
  }

  edgeOf(el: Element, side: 'Top' | 'Right' | 'Bottom' | 'Left'): Edge | undefined {
    const css = this.css(el);
    const width = parseFloat(css[`border${side}Width`]);
    const line = css[`border${side}Style`];
    if (!width || line === 'none' || line === 'hidden') return undefined;
    const colour = parseColor(css[`border${side}Color`]);
    if (!colour || colour.a === 0) return undefined;
    return { width, color: toHex(composite(colour, this.backgroundOf(el))) };
  }

  /** The box this very element paints, or null if it isn't decorated. */
  private ownBox(el: Element): BoxStyle | null {
    const known = this.boxes.get(el);
    if (known !== undefined) return known;
    const css = this.css(el);
    const parentBackdrop = el.parentElement ? toHex(this.backgroundOf(el.parentElement)) : toHex(this.pageBackground);
    const own = parseColor(css.backgroundColor);
    const filled = !!own && own.a > 0 && toHex(this.backgroundOf(el)) !== parentBackdrop;
    const hasText = !!el.textContent?.trim();
    const surface = this.surfaceOf(el, hasText);
    const edges: BoxStyle['edges'] = {};
    for (const side of ['Top', 'Right', 'Bottom', 'Left'] as const) {
      const edge = this.edgeOf(el, side);
      if (edge) edges[side.toLowerCase() as keyof BoxStyle['edges']] = edge;
    }
    const painted = filled || !!surface.gradient || !!surface.image;
    let box: BoxStyle | null = null;
    if (painted || Object.keys(edges).length) {
      const shadow = parseShadow(css.boxShadow);
      const r = this.rect(el);
      const metrics = this.boxMetrics(css, r);
      const pageWidth = this.hasLayout ? this.doc.body.getBoundingClientRect().width : 0;
      const backdrop = this.sectionBackdrop(el, pageWidth);
      box = {
        id: this.nextBoxId++,
        surface,
        filled: painted,
        edges,
        radiusPx: parseFloat(css.borderTopLeftRadius) || 0,
        wide: !!r && r.width >= pageWidth * WIDE_FRACTION,
        ...(shadow ? { shadow } : {}),
        ...(metrics ? { metrics } : {}),
        ...(backdrop ? { backdrop } : {}),
      };
    }
    this.boxes.set(el, box);
    return box;
  }

  private sectionBackdrop(el: Element, pageWidth: number): BoxStyle['backdrop'] {
    for (let node = el.parentElement; node && node !== this.doc.body && node !== this.doc.documentElement; node = node.parentElement) {
      const own = parseColor(this.css(node).backgroundColor);
      if (!own || own.a <= 0) continue;
      const parent = node.parentElement;
      const before = parent ? toHex(this.backgroundOf(parent)) : toHex(this.pageBackground);
      const after = toHex(this.backgroundOf(node));
      if (after === before || after === toHex(this.pageBackground)) continue;
      const rect = this.rect(node);
      return { color: after, wide: !!rect && pageWidth > 0 && rect.width >= pageWidth * WIDE_FRACTION };
    }
    return undefined;
  }

  private boxMetrics(css: CSSStyleDeclaration, rect: { width: number; height: number } | null): BoxStyle['metrics'] {
    const positive = (value: string | undefined, used?: number): number | undefined => {
      const usedWidth = used ?? NaN;
      const cssPx = /^\s*(\d+(?:\.\d+)?)px\s*$/.exec(value ?? '')?.[1] ? parseFloat(value as string) : NaN;
      const size = Number.isFinite(usedWidth) && usedWidth > 0 ? usedWidth : cssPx;
      return Number.isFinite(size) && size > 0 ? size : undefined;
    };
    const side = (which: 'Top' | 'Right' | 'Bottom' | 'Left'): number => {
      const value = parseFloat(css[`padding${which}` as keyof CSSStyleDeclaration] as string);
      return Number.isFinite(value) && value > 0 ? value : 0;
    };
    const metrics: NonNullable<BoxStyle['metrics']> = {};
    const display = (css.display ?? '').trim();
    if (display) metrics.display = display;
    const width = positive(css.width, rect?.width);
    const height = positive(css.height, rect?.height);
    if (width !== undefined) metrics.widthPx = width;
    if (height !== undefined) metrics.heightPx = height;
    const padding = { top: side('Top'), right: side('Right'), bottom: side('Bottom'), left: side('Left') };
    if (padding.top || padding.right || padding.bottom || padding.left) metrics.paddingPx = padding;
    return Object.keys(metrics).length ? metrics : undefined;
  }

  /** The nearest decorated element at or above this one. */
  private boxFor(el: Element): BoxStyle | undefined {
    for (let node: Element | null = el; node && node !== this.doc.body && node !== this.doc.documentElement; node = node.parentElement) {
      const box = this.ownBox(node);
      if (box) return box;
    }
    return undefined;
  }

  /** The formatting every kind of block shares. */
  formatting(el: Element): BlockFormatting {
    const background = this.blockBackground(el);
    const own = this.ownBox(el);
    const box = this.boxFor(el);
    const control = own && box === own ? (el.matches('a[href]') ? 'anchor' as const : 'element' as const) : undefined;
    const css = this.css(el);
    const margins = this.tags.usesMargins(el);
    const top = margins ? parseFloat(css.marginTop) : NaN;
    const bottom = margins ? parseFloat(css.marginBottom) : NaN;
    return {
      background,
      ...(box ? { box } : {}),
      ...(Number.isNaN(top) ? {} : { marginTopPx: top }),
      ...(Number.isNaN(bottom) ? {} : { marginBottomPx: bottom }),
      ...(control ? { control } : {}),
    };
  }

  private closestHeadingSize(el: Element): number | undefined {
    const heading = el.closest('h1,h2,h3,h4,h5,h6');
    return heading ? HEADING_SIZES[heading.tagName] : undefined;
  }

  align(el: Element): Align {
    const value = this.inherited(el, 'textAlign');
    if (value === 'center' || value === '-webkit-center') return 'center';
    if (value === 'right' || value === '-webkit-right') return 'right';
    if ((value === 'end' && this.css(el).direction !== 'rtl') || (value === 'start' && this.css(el).direction === 'rtl')) return 'right';
    return 'left';
  }

  private transform(text: string, el: Element): string {
    switch (this.inherited(el, 'textTransform')) {
      case 'uppercase':
        return text.toUpperCase();
      case 'lowercase':
        return text.toLowerCase();
      case 'capitalize':
        return text.replace(/(^|\s)(\S)/g, (_, gap: string, ch: string) => gap + ch.toUpperCase());
      default:
        return text;
    }
  }

  /** The href to follow, or undefined for non-web schemes and links to this same page. */
  linkHref(a: Element): string | undefined {
    const raw = a.getAttribute('href');
    if (!raw) return undefined;
    let url: URL;
    try {
      url = new URL(raw, this.pageUrl);
    } catch {
      return undefined;
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return undefined;
    if (pageKey(url.href) === this.pageKeyValue) return undefined;
    return url.href;
  }

  /** Whether this anchor leads somewhere other than a page of content. */
  private isNonContentAnchor(a: Element): boolean {
    if (a.getAttribute('role') === 'button') return true;
    const href = this.linkHref(a);
    if (!href) return true;
    const menu = !!a.closest('nav, [role="navigation"]');
    const group = menu ? this.linkSemantics(a).group : undefined;
    return isNonContentLink(href, a.textContent ?? '', { group, menu });
  }

  /** Words the page offers about a link, beyond its visible text. */
  private linkWords(a: Element): string[] {
    const svgTitle = a.querySelector('svg title')?.textContent;
    const alt = a.querySelector('img')?.getAttribute('alt');
    return [a.getAttribute('title'), a.getAttribute('aria-label'), alt, svgTitle]
      .map((word) => word?.replace(/\s+/g, ' ').trim() ?? '')
      .filter(Boolean);
  }

  /** Explicit navigation/category semantics for an anchor, computed once per extraction. */
  linkSemantics(a: Element): { group?: string; current?: boolean } {
    let found = this.linkSemanticsCache.get(a);
    if (!found) {
      const visible = (el: Element) => !this.isHiddenChain(el, this.doc.documentElement);
      const text = (el: Element) => {
        const raw: InlineRun[] = [];
        this.collectRuns(el, undefined, raw);
        return this.tidyRuns(raw).map((run) => run.text).join('');
      };
      found = linkSemantics(a, { visible, text });
      this.linkSemanticsCache.set(a, found);
    }
    return found;
  }

  /** A final pass over the anchors: adds detail to links, and keeps doors to content pages. */
  finishLinks(): void {
    this.doc.querySelectorAll('a[href]').forEach((a) => {
      const href = this.linkHref(a);
      if (!href) return;
      const visible = !this.isHiddenChain(a, this.doc.documentElement);
      const semantics = visible ? this.linkSemantics(a) : {};
      const words = this.linkWords(a);
      // An icon-only link in the menu has no text, so nothing has noticed it until now.
      if (words[0] && !this.links.has(pageKey(href)) && this.mainNav?.contains(a) && !this.isHiddenChain(a, this.mainNav)) {
        this.registerLink(href, words[0], 'nav', undefined, undefined, semantics.group, semantics.current);
      }
      const link = this.links.get(pageKey(href));
      if (!link) return;
      const hostname = new URL(link.href).hostname;
      if (link.label === hostname && words[0]) link.label = words[0];
      link.detail ??= words.find((word) => !link.label.toLowerCase().includes(word.toLowerCase()));
      const groupAllowed = link.role !== 'inline' || isMenuContext(a);
      const fill = { ...(groupAllowed && semantics.group ? { group: semantics.group } : {}), ...(semantics.current ? { current: true as const } : {}) };
      if (fill.group || fill.current) Object.assign(link, fillLinkTargetSemantics(link, fill));
      const menu = !!a.closest('nav, [role="navigation"]');
      if (link.role === 'nav' && (this.isNonContentAnchor(a) || isNonContentLink(link.href, link.label, { group: link.group ?? semantics.group, menu }))) link.role = 'standalone';
    });
    for (const link of this.links.values()) {
      // A door showing only a web address says nothing about where it goes. Category menus may use search/filter URLs.
      const unlabelled = link.label === new URL(link.href).hostname && !link.detail;
      const menu = !!link.group;
      if (link.role === 'nav' && (unlabelled || isNonContentLink(link.href, link.label, { group: link.group, menu }))) link.role = 'standalone';
    }
  }

  registerLink(href: string, label: string, role: LinkRole, imageSrc?: string, pager?: PagerKind, group?: string, current?: boolean): void {
    const key = pageKey(href);
    const hostname = new URL(href).hostname;
    const arriving: LinkTarget = {
      href,
      label: label.trim() || hostname,
      role,
      ...(imageSrc ? { imageSrc } : {}),
      ...(pager ? { pager } : {}),
      ...(normaliseGroupLabel(group) ? { group: normaliseGroupLabel(group) } : {}),
      ...(current ? { current: true } : {}),
    };
    const existing = this.links.get(key);
    this.links.set(key, existing ? mergeLinkTarget(existing, arriving) : arriving);
  }

  // --- Inline content -------------------------------------------------------------------

  collectRuns(node: Node, href: string | undefined, out: InlineRun[], intercept?: (el: Element) => boolean): void {
    node.childNodes.forEach((child) => {
      if (child.nodeType === 3) {
        const parent = child.parentElement as Element;
        const text = (child.textContent ?? '').replace(/\s+/g, ' ');
        if (text) out.push({ text: this.transform(text, parent), style: this.textStyle(parent), ...(href ? { href } : {}) });
        return;
      }
      if (child.nodeType !== 1) return;
      const el = child as Element;
      if (this.isHidden(el) || intercept?.(el)) return;
      // Boxes stacked inside a line, as a card's name over its price is, are words apart.
      const stacked = this.isStacked(el);
      if (stacked) out.push({ text: ' ', style: this.textStyle(el), ...(href ? { href } : {}) });
      this.readInline(el, href, out, intercept);
      if (stacked) out.push({ text: ' ', style: this.textStyle(el), ...(href ? { href } : {}) });
    });
  }

  /** Whether an element read as part of a line is laid out as a box of its own. */
  private isStacked(el: Element): boolean {
    if (this.tags.adapterFor(el).inlineRuns) return false;
    const display = this.css(el).display;
    return !!display && !display.startsWith('inline') && display !== 'contents' && display !== 'none' && !!el.textContent?.trim();
  }

  /** Reads an element as part of a line of text, as its adapter says. */
  private readInline(el: Element, href: string | undefined, out: InlineRun[], intercept?: (el: Element) => boolean): void {
    const adapter = this.tags.adapterFor(el);
    if (adapter.inlineRuns) {
      out.push(...adapter.inlineRuns(el, href, this));
      return;
    }
    this.collectRuns(el, adapter.linkFor ? adapter.linkFor(el, href, this) : href, out, intercept);
  }

  /** Merges adjacent same-styled runs and collapses whitespace across run boundaries. */
  tidyRuns(runs: InlineRun[]): InlineRun[] {
    const out: InlineRun[] = [];
    let atBreak = true;
    for (const run of runs) {
      let text = run.text;
      if (text === '\n') {
        if (out.length) out.push({ ...run });
        atBreak = true;
        continue;
      }
      if (atBreak) text = text.replace(/^ +/, '');
      if (!text) continue;
      atBreak = text.endsWith(' ');
      const prev = out[out.length - 1];
      if (prev && prev.text !== '\n' && prev.href === run.href && sameStyle(prev.style, run.style)) prev.text += text;
      else out.push({ ...run, text });
    }
    while (out.length && out[out.length - 1].text === '\n') out.pop();
    if (out.length) out[out.length - 1] = { ...out[out.length - 1], text: out[out.length - 1].text.replace(/ +$/, '') };
    return out.filter((r) => r.text);
  }

  /** Classifies links in a finished block; returns whether the block is nothing but links. */
  classifyLinks(runs: InlineRun[], ctx: WalkContext): boolean {
    const text = runs.filter((r) => r.text.trim() && r.text !== '\n');
    if (!text.length) return false;
    const allLinks = text.every((r) => r.href);
    const hrefs = new Set(text.map((r) => r.href).filter(Boolean));
    const whole = allLinks && hrefs.size === 1;
    const labels = new Map<string, string>();
    for (const r of text) if (r.href) labels.set(r.href, (labels.get(r.href) ?? '') + r.text);
    for (const [href, label] of labels) {
      const nav = ctx.inNav || (ctx.inHeader && allLinks && this.headerIsNav);
      this.registerLink(href, label, nav ? 'nav' : whole || allLinks ? 'standalone' : 'inline');
    }
    return allLinks;
  }

  private soleControlAnchor(el: Element, runs: InlineRun[]): Element | undefined {
    const anchors = el.matches('a[href]') ? [el] : Array.from(el.querySelectorAll('a[href]'));
    if (anchors.length !== 1) return undefined;
    const anchor = anchors[0];
    const text = (list: InlineRun[]) => list.map((run) => run.text).join('').replace(/\s+/g, ' ').trim();
    const paragraphText = text(runs);
    if ((anchor.textContent ?? '').replace(/\s+/g, ' ').trim() !== paragraphText) {
      const anchorRuns: InlineRun[] = [];
      this.collectRuns(anchor, this.linkHref(anchor), anchorRuns);
      if (!text(anchorRuns) || text(anchorRuns) !== paragraphText) return undefined;
    }
    if (el === anchor) return anchor;
    const anchorBox = this.boxFor(anchor);
    if (!anchorBox || anchorBox === this.boxFor(el)) return undefined;
    return anchor;
  }

  flushRuns(raw: InlineRun[], el: Element, ctx: WalkContext): void {
    const runs = this.tidyRuns(raw);
    raw.length = 0;
    if (!runs.length) return;
    // The little word left behind when an advert is taken away.
    if (isAdLabel(runs.map((run) => run.text).join(''))) return;
    const allLinks = this.classifyLinks(runs, ctx);
    if (ctx.inNav) return;
    const control = this.soleControlAnchor(el, runs);
    const paragraph: Block = { kind: 'paragraph', runs, align: this.align(control ?? el), ...this.formatting(control ?? el) };
    if (ctx.inHeader && allLinks) {
      // Sign-in links and the like: not the main menu, but not to be lost either.
      if (!this.headerIsNav) this.deferred.push(paragraph);
      return;
    }
    this.sink.push(paragraph);
  }

  // --- Block content --------------------------------------------------------------------

  walkChildren(el: Element, ctx: WalkContext): void {
    const pending: InlineRun[] = [];
    el.childNodes.forEach((child) => {
      if (child.nodeType === 3) {
        const text = (child.textContent ?? '').replace(/\s+/g, ' ');
        if (text) pending.push({ text: this.transform(text, el), style: this.textStyle(el), ...(ctx.href ? { href: ctx.href } : {}) });
        return;
      }
      if (child.nodeType !== 1) return;
      const node = child as Element;
      if (this.isHidden(node)) return;
      if (this.tags.adapterFor(node).inlineRuns || this.isInlineElement(node)) {
        this.readInline(node, ctx.href, pending);
        return;
      }
      this.flushRuns(pending, el, ctx);
      this.walk(node, ctx);
    });
    this.flushRuns(pending, el, ctx);
  }

  walk(el: Element, ctx: WalkContext): void {
    if (this.isHidden(el)) return;
    if (el === this.mainContent && this.sink !== this.content) {
      const previous = this.sink;
      this.sink = this.content;
      this.walk(el, ctx);
      this.sink = previous;
      return;
    }
    this.tags.adapterFor(el).extract(el, ctx, this);
  }

  /**
   * Pages with no menu element, like Hacker News, tend to have a line of links at the top.
   * If so, that's their main navigation.
   */
  adoptLinkClusterAsNav(): void {
    if ([...this.links.values()].some((l) => l.role === 'nav')) return;
    for (const block of [...this.surroundings.slice(0, 6), ...this.content.slice(0, 6)]) {
      // A list of links before the page gets going, as xkcd's is: its menu. Its links are doors
      // now, with any more than doors can hold on a board, so it isn't shown a second time.
      // Cards, with pictures and blurbs, are content, not a menu.
      if (block.kind === 'links' && block.items.length >= 3 && !block.items.some((item) => item.imageSrc || item.description)) {
        const sink = this.surroundings.includes(block) ? this.surroundings : this.content;
        const at = sink.indexOf(block);
        // A menu comes before the page gets going: no main heading before it, and something after it.
        if (sink.slice(0, at).some((b) => b.kind === 'heading' && b.level <= 2)) continue;
        const after = [...sink.slice(at + 1), ...(sink === this.surroundings ? this.content : [])];
        const substance = after.some((b) => b.kind === 'heading' || (b.kind === 'paragraph' && b.runs.reduce((n, r) => n + r.text.length, 0) >= 60));
        if (!substance) continue;
        const adoptable = block.items.filter((item) => !isNonContentLink(item.href, item.label));
        if (!adoptable.length) continue;
        for (const item of adoptable) this.registerLink(item.href, item.label, 'nav', item.imageSrc, undefined, item.group, item.current);
        // What can't be a door, such as a feed or a sign-up, stays on a board of its own.
        const left = block.items.filter((item) => !adoptable.includes(item));
        if (left.length) sink.splice(sink.indexOf(block), 1, { ...block, items: left });
        else sink.splice(sink.indexOf(block), 1);
        return;
      }
      if (block.kind !== 'paragraph') continue;
      const linked = block.runs.filter((r) => r.href);
      const adoptable = linked.filter((r) => !isNonContentLink(r.href as string, r.text));
      const hrefs = new Set(linked.map((r) => r.href));
      const linkChars = linked.reduce((sum, r) => sum + r.text.trim().length, 0);
      const allChars = block.runs.reduce((sum, r) => sum + r.text.trim().length, 0);
      if (hrefs.size >= 3 && linkChars / allChars >= 0.6 && adoptable.length) {
        for (const run of adoptable) this.registerLink(run.href as string, run.text, 'nav');
        this.adoptedNav = block;
        return;
      }
    }
  }

  /** Whether el or any ancestor below `stop` is hidden. */
  isHiddenChain(el: Element, stop: Element): boolean {
    for (let n: Element | null = el; n && n !== stop; n = n.parentElement) if (this.isHidden(n)) return true;
    return false;
  }
  imageSource(img: HTMLImageElement): string | null {
    return img.currentSrc || img.getAttribute('src');
  }

  /** A copy with each part's computed paint written in, since page CSS won't reach it elsewhere. */
  private paintedSvgClone(el: Element): Element {
    const clone = el.cloneNode(true) as Element;
    const originals = [el, ...Array.from(el.querySelectorAll('*'))];
    const copies = [clone, ...Array.from(clone.querySelectorAll('*'))];
    originals.forEach((original, i) => {
      if (i === 0 && el.tagName.toLowerCase() === 'svg') return;
      if (SVG_UNPAINTED.has(original.tagName.toLowerCase())) return;
      const css = this.css(original);
      const paint = SVG_PAINT.map((name) => [name, css.getPropertyValue(name)]).filter(([, value]) => value);
      if (paint.length) copies[i].setAttribute('style', `${paint.map(([k, v]) => `${k}:${v}`).join(';')};${copies[i].getAttribute('style') ?? ''}`);
    });
    return clone;
  }

  /** An SVG as an image, standing on its own: its CSS and any shared symbols are brought with it. */
  svgSource(el: Element): string {
    const clone = this.paintedSvgClone(el);
    if (!clone.getAttribute('xmlns')) clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const style = this.css(el);
    const color = this.inherited(el, 'color');
    const paint = [color && `color:${color}`, style.fill && `fill:${style.fill}`].filter(Boolean).join(';');
    if (paint) clone.setAttribute('style', `${paint};${clone.getAttribute('style') ?? ''}`);
    // Without its own size, and away from the page, it would default to 300 by 150.
    const box = this.rect(el);
    if (box?.width && box.height) {
      clone.setAttribute('width', String(box.width));
      clone.setAttribute('height', String(box.height));
    }
    // Sprites: <use href="#icon"> points at a symbol elsewhere in the page.
    const copied = new Set<string>();
    clone.querySelectorAll('use').forEach((use) => {
      const id = (use.getAttribute('href') ?? use.getAttribute('xlink:href') ?? '').replace(/^#/, '');
      if (!id || copied.has(id) || Array.from(clone.querySelectorAll('[id]')).some((node) => node.id === id)) return;
      const target = this.doc.getElementById(id);
      if (!target) return;
      copied.add(id);
      const defs = el.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'defs');
      defs.append(this.paintedSvgClone(target));
      clone.prepend(defs);
    });
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(clone.outerHTML)}`;
  }

  /** The colour behind an element, for showing it away from the page. */
  backdropOf(el: Element): string {
    return toHex(this.backgroundOf(el));
  }

  backgroundImage(el: Element, ctx: WalkContext): void {
    // With text over it, the image is the backdrop of that text's box instead.
    if (el === this.doc.body || ctx.inNav || el.textContent?.trim()) return;
    const value = this.css(el).backgroundImage;
    // Quoted, as computed values are, a URL can hold parentheses: Wikipedia's file names do.
    const found = value && /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]+))\s*\)/.exec(value);
    const src = found && (found[1] ?? found[2] ?? found[3]);
    if (!src) return;
    const r = this.rect(el);
    if (r && (r.width < MIN_BACKGROUND_IMAGE_PX || r.height < MIN_BACKGROUND_IMAGE_PX)) return;
    this.sink.push({ kind: 'image', src, alt: '', widthPx: r?.width ?? 0, heightPx: r?.height ?? 0, ...(ctx.href ? { href: ctx.href } : {}) });
  }

  // --- Summary --------------------------------------------------------------------------

  allLinks(): LinkTarget[] {
    return [...this.links.values()];
  }

  palette(themeColor: string | undefined): Palette {
    const doc = this.doc;
    const background = toHex(this.pageBackground);
    const body = doc.body;
    const opaque = (el: Element, prop: 'color') => {
      const c = parseColor(this.inherited(el, prop));
      return c ? toHex(composite(c, this.backgroundOf(el))) : null;
    };
    const rawText = (body && opaque(body, 'color')) || '#000000';
    const text = ensureContrast(rawText, background, 3);
    const headingEl = firstMatch(doc, ['h1', 'h2', 'h3']);
    const heading = ensureContrast((headingEl && opaque(headingEl, 'color')) || text, background, 3);
    const linkEl = firstMatch(doc, ['main a[href]', 'article a[href]', 'p a[href]', 'a[href]']);
    const link = ensureContrast((linkEl && opaque(linkEl, 'color')) || text, background, 3);
    return {
      background,
      text,
      heading,
      link,
      accent: this.accent(themeColor, background, link),
      surface: blend(background, text, 0.04),
    };
  }

  /** The site's brand colour: theme-color, else its most common chrome colour, else its link colour. */
  private navStyle(palette: Palette): NavStyle {
    const link = this.mainNav?.querySelector('a[href]') ?? null;
    const adoptedRun = this.adoptedNav?.runs.find((run) => run.href);
    if (!link && adoptedRun) {
      const background = this.adoptedNav?.background ?? palette.accent;
      return { background, color: ensureReadable(adoptedRun.style.color, background), fontFamily: adoptedRun.style.fontFamily, fontWeight: adoptedRun.style.fontWeight };
    }
    if (!link) {
      return { background: palette.accent, color: ensureReadable(palette.background, palette.accent), fontFamily: this.fontOf(['h1', 'h2', 'h3']), fontWeight: 700 };
    }
    const backdrop = toHex(this.backgroundOf(link));
    const background = backdrop !== palette.background ? backdrop : palette.accent;
    const colour = parseColor(this.inherited(link, 'color'));
    const rawWeight = parseInt(this.inherited(link, 'fontWeight'), 10);
    return {
      background,
      color: ensureReadable(colour ? toHex(composite(colour, this.backgroundOf(link))) : palette.background, background),
      fontFamily: aliasStack(this.inherited(link, 'fontFamily') || 'serif', this.faces),
      fontWeight: rawWeight || 700,
    };
  }

  /** A site-chrome surface, if it looks any different from the page. */
  private chromeSurface(selector: string, fallback?: Element | null): Surface | undefined {
    const el = Array.from(this.doc.querySelectorAll(selector)).find((candidate) => !candidate.closest('article, section, main, aside') && !this.isHidden(candidate)) ?? fallback;
    if (!el) return undefined;
    const surface = this.surfaceOf(el);
    const differs = surface.color !== toHex(this.pageBackground) || surface.gradient || surface.image;
    return differs ? surface : undefined;
  }

  siteStyle(palette: Palette): SiteStyle {
    const body = this.doc.body;
    const wallEl = body && (this.surfaceOf(body).gradient || this.surfaceOf(body).image) ? body : this.doc.documentElement;
    const areas = new Map<string, number>();
    const radii = new Map<number, number>();
    const borders = new Map<string, number>();
    const all = Array.from(this.doc.querySelectorAll('body *')).slice(0, MAX_SWATCH_ELEMENTS);
    for (const el of all) {
      const css = this.css(el);
      const fill = parseColor(css.backgroundColor);
      const r = this.rect(el);
      const area = r ? r.width * r.height : 1;
      if (fill && fill.a > 0 && area > 0) {
        const hex = toHex(this.backgroundOf(el));
        if (hex !== palette.background) areas.set(hex, (areas.get(hex) ?? 0) + area);
      }
      const radius = parseFloat(css.borderTopLeftRadius);
      if (radius) radii.set(radius, (radii.get(radius) ?? 0) + 1);
      const edge = this.edgeOf(el, 'Bottom');
      if (edge) borders.set(edge.color, (borders.get(edge.color) ?? 0) + 1);
    }
    const header = this.chromeSurface('header, [role="banner"]', this.mainNav) ?? (this.adoptedNav?.box?.filled ? this.adoptedNav.box.surface : undefined);
    const footer = this.chromeSurface('footer, [role="contentinfo"]');
    return {
      wall: wallEl ? { ...this.surfaceOf(wallEl), color: palette.background } : { color: palette.background },
      ...(header ? { header } : {}),
      ...(footer ? { footer } : {}),
      nav: this.navStyle(palette),
      radiusPx: commonest(radii) ?? 0,
      ...(commonest(borders) ? { borderColor: commonest(borders) } : {}),
      swatches: [...areas.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([hex]) => hex),
    };
  }

  private accent(themeColor: string | undefined, background: string, link: string): string {
    const theme = parseColor(themeColor);
    if (theme && theme.a > 0) return toHex(composite(theme, WHITE));
    const counts = new Map<string, number>();
    this.doc.querySelectorAll('header, nav, button, [class*="btn" i], [class*="button" i], [class*="banner" i], footer').forEach((el) => {
      if (el.closest('form, [role="search"]')) return;
      const own = parseColor(this.css(el).backgroundColor);
      if (!own || own.a === 0) return;
      const hex = toHex(composite(own, this.pageBackground));
      // An unstyled button says nothing about the site's brand.
      if (el.tagName === 'BUTTON' && hex === BROWSER_BUTTON_GREY) return;
      // A shade barely different from the page wouldn't read as a brand colour.
      if (contrast(hex, background) >= MIN_ACCENT_CONTRAST) counts.set(hex, (counts.get(hex) ?? 0) + 1);
    });
    let best = '';
    let bestCount = 0;
    for (const [hex, count] of counts) {
      if (count > bestCount) {
        best = hex;
        bestCount = count;
      }
    }
    return best || link;
  }

  /** Size of body text: the size carrying the most characters. */
  baseFontPx(): number {
    const tally = new Map<number, number>();
    const add = (runs: InlineRun[]) => runs.forEach((r) => tally.set(r.style.fontSizePx, (tally.get(r.style.fontSizePx) ?? 0) + r.text.length));
    const addList = (list: ListBlock) => list.items.forEach((item) => {
      add(item.runs);
      item.children.forEach(addList);
    });
    for (const block of this.blocks) {
      if (block.kind === 'paragraph' || block.kind === 'quote') add(block.runs);
      if (block.kind === 'list') addList(block);
    }
    let best = 0;
    let bestCount = 0;
    for (const [size, count] of tally) {
      if (count > bestCount) {
        best = size;
        bestCount = count;
      }
    }
    if (best) return best;
    const body = this.doc.body ? parseFloat(this.inherited(this.doc.body, 'fontSize')) : 0;
    return body || 16;
  }

  fontOf(selectors: string[]): string {
    const el = firstMatch(this.doc, selectors) ?? this.doc.body;
    return el ? aliasStack(this.inherited(el, 'fontFamily') || 'serif', this.faces) : 'serif';
  }
}

/** The first element matching the earliest selector. A selector list would go by document order. */
function firstMatch(doc: Document, selectors: string[]): Element | null {
  for (const selector of selectors) {
    const el = doc.querySelector(selector);
    if (el) return el;
  }
  return null;
}

function commonest<K>(tally: Map<K, number>): K | undefined {
  let best: K | undefined;
  let bestCount = 0;
  for (const [key, count] of tally) {
    if (count > bestCount) {
      best = key;
      bestCount = count;
    }
  }
  return best;
}

function ensureReadable(color: string, background: string): string {
  return contrast(color, background) >= 3 ? color : readableOn(background);
}

function sameStyle(a: TextStyle, b: TextStyle): boolean {
  return (
    a.color === b.color &&
    a.fontFamily === b.fontFamily &&
    a.fontSizePx === b.fontSizePx &&
    a.fontWeight === b.fontWeight &&
    a.italic === b.italic &&
    a.letterSpacingEm === b.letterSpacingEm &&
    a.lineHeight === b.lineHeight &&
    a.underline === b.underline &&
    a.strike === b.strike &&
    a.background === b.background &&
    a.shadow?.color === b.shadow?.color &&
    a.baseline === b.baseline &&
    a.keycap === b.keycap
  );
}

const LOGO_HINT = /logo|brand|wordmark/i;

/** An address unescaped, or as it is if it isn't validly escaped, as a data: URL with a bare % isn't. */
function decodeSafe(value: string | null): string | null {
  if (!value) return value;
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** The element that best represents the site in its header, if any. */
export function findLogoElement(doc: Document): Element | null {
  const candidates = Array.from(doc.querySelectorAll('img, svg'));
  const hinted = (el: Element) => {
    const ownHints = [el.getAttribute('class'), el.getAttribute('id'), el.getAttribute('alt'), decodeSafe(el.getAttribute('src'))];
    const parent = el.parentElement;
    const parentHints = parent ? [parent.getAttribute('class'), parent.getAttribute('id')] : [];
    return [...ownHints, ...parentHints].some((v) => v && LOGO_HINT.test(v));
  };
  const inChrome = (el: Element) => !!el.closest('header, nav, [role="banner"]');
  return (
    candidates.find((el) => inChrome(el) && hinted(el)) ??
    candidates.find((el) => hinted(el)) ??
    candidates.find((el) => el.tagName.toLowerCase() === 'img' && inChrome(el)) ??
    null
  );
}

function chooseLogo(el: Element | null, meta: PageMeta, extractor: Extractor): LogoRef | undefined {
  const bigIcons = meta.icons.filter((icon) => icon.sizePx >= 64).map((icon) => icon.src);
  const smallIcons = meta.icons.filter((icon) => icon.sizePx < 64).map((icon) => icon.src);
  // In order of preference. Which one is usable can only be told once it has been drawn. A sharing
  // image comes last, being more often a promotional banner than the site's identity.
  const others = [...bigIcons, ...smallIcons, ...(meta.ogImage ? [meta.ogImage] : [])];
  if (el) {
    const background = extractor.backdropOf(el);
    const isSvg = el.tagName.toLowerCase() === 'svg';
    const src = isSvg ? extractor.svgSource(el) : extractor.imageSource(el as HTMLImageElement);
    const alt = (isSvg ? el.getAttribute('aria-label') : el.getAttribute('alt')) ?? '';
    if (src) return { src, alt, background, ...(others.length ? { fallbacks: others } : {}) };
  }
  const [first, ...rest] = others;
  return first ? { src: first, alt: '', ...(rest.length ? { fallbacks: rest } : {}) } : undefined;
}

/** Builds the SiteModel for a document that has been styled and, in browsers, laid out. */
export function extractSite(doc: Document, pageUrl: string, meta: PageMeta, faces: FontFaceDef[], tags: TagRegistry = defaultTagRegistry): SiteModel {
  const logoEl = findLogoElement(doc);
  const extractor = new Extractor(doc, pageUrl, faces, logoEl, tags);
  if (doc.body) extractor.walk(doc.body, { inNav: false, inHeader: false });
  extractor.adoptLinkClusterAsNav();
  extractor.finishLinks();
  let host = pageUrl;
  try {
    host = new URL(pageUrl).hostname;
  } catch {
    // Keep the raw string.
  }
  const palette = extractor.palette(meta.themeColor);
  const firstHeading = doc.querySelector('h1')?.textContent?.replace(/\s+/g, ' ').trim();
  return {
    url: pageUrl,
    title: meta.title || meta.siteName || firstHeading || host,
    ...(meta.description ? { description: meta.description } : {}),
    logo: chooseLogo(logoEl, meta, extractor),
    palette,
    style: extractor.siteStyle(palette),
    fonts: faces,
    baseFontPx: extractor.baseFontPx(),
    headingFont: extractor.fontOf(['h1', 'h2', 'h3']),
    bodyFont: extractor.fontOf(['main p', 'article p', 'p', 'li']),
    blocks: extractor.blocks,
    links: extractor.allLinks(),
  };
}
