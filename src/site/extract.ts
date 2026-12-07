/**
 * Reads a laid-out document into a SiteModel. Computed styles carry the real cascade, so
 * colours, fonts and sizes come from what the site actually renders. Layout-less
 * environments still work: sizes fall back to attributes.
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
  InlineRun,
  LinkRole,
  LinkTarget,
  ListBlock,
  ListItem,
  LogoRef,
  NavStyle,
  Palette,
  ParagraphBlock,
  SiteModel,
  SiteStyle,
  Surface,
  TableCellStyle,
  TextStyle,
} from './model';
import { isAdElement, isAdLabel, looksLikeBannerAd } from './adFilter';
import { isNonContentLink } from './linkFilter';
import type { PageMeta } from './sanitize';
import { pageKey } from './proxyUrl';

const SKIP = new Set([
  'SCRIPT', 'STYLE', 'TEMPLATE', 'NOSCRIPT', 'HEAD', 'META', 'LINK', 'TITLE',
  'INPUT', 'SELECT', 'TEXTAREA', 'BUTTON', 'OPTION', 'DATALIST', 'CANVAS', 'MAP', 'AREA', 'DIALOG',
]);
const HEADING_SIZES: Record<string, number> = { H1: 32, H2: 24, H3: 18.72, H4: 16, H5: 13.28, H6: 10.72 };
/** Below this an image is a spacer or tracking pixel rather than content. */
const MIN_IMAGE_PX = 8;
/** Inline SVGs below this are UI icons. */
const MIN_SVG_PX = 48;
const MIN_BACKGROUND_IMAGE_PX = 200;
const MIN_ACCENT_CONTRAST = 1.5;
const BROWSER_BUTTON_GREY = '#efefef';
const WIDE_FRACTION = 0.9;
const MAX_SWATCH_ELEMENTS = 2000;
const MAIN_NAV_HINT = /\b(main|primary|global|site|top|header)\b|main[-_]?(nav|menu)|primary[-_]?(nav|menu)/i;
const OTHER_NAV_HINT = /breadcrumb|pagination|pager|footer|sidebar|side[-_]?nav|\btoc\b|contents|language|lang-|skip|secondary|social|utility|legal|on.this.page|related|tabs/i;
const BOX_MARGIN_TAGS = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'BLOCKQUOTE', 'PRE', 'TABLE']);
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

const ROLE_RANK: Record<LinkRole, number> = { inline: 0, standalone: 1, nav: 2 };

interface WalkContext {
  href?: string;
  /** Inside <nav>: links become doors and produce no text blocks. */
  inNav: boolean;
  /** Inside the page <header>: paragraphs made only of links are navigation. */
  inHeader: boolean;
}

class Extractor {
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
  private headerIsNav = false;
  /** The line of links standing in for a main menu, on pages without one. */
  private adoptedNav: ParagraphBlock | null = null;
  private readonly links = new Map<string, LinkTarget>();
  private readonly view: Window;
  private readonly hasLayout: boolean;
  private readonly pageKeyValue: string;
  private readonly styles = new WeakMap<Element, CSSStyleDeclaration>();
  private readonly backgrounds = new WeakMap<Element, RGBA>();
  readonly pageBackground: RGBA;
  private readonly usedFamilies = new Map<string, number>();

  constructor(
    private readonly doc: Document,
    private readonly pageUrl: string,
    private readonly faces: FontFaceDef[],
    private readonly logo: Element | null,
  ) {
    this.view = doc.defaultView as Window;
    this.pageKeyValue = pageKey(pageUrl);
    this.hasLayout = (doc.body?.getBoundingClientRect().width ?? 0) > 0;
    this.pageBackground = this.computePageBackground();
    this.mainNav = this.findMainNav();
    this.headerIsNav = this.mainNav?.tagName === 'HEADER';
    this.mainContent = findMainContent(doc);
    if (this.mainContent) this.sink = this.surroundings;
  }

  get blocks(): Block[] {
    return [...this.content, ...this.surroundings, ...this.deferred];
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

  private css(el: Element): CSSStyleDeclaration {
    let style = this.styles.get(el);
    if (!style) {
      style = this.view.getComputedStyle(el);
      this.styles.set(el, style);
    }
    return style;
  }

  /** A computed value, walking up the tree where the environment doesn't resolve inheritance. */
  private inherited(el: Element, prop: 'color' | 'fontFamily' | 'fontSize' | 'fontWeight' | 'fontStyle' | 'textAlign' | 'textTransform'): string {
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
  private backgroundOf(el: Element): RGBA {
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

  private rect(el: Element): { width: number; height: number } | null {
    if (!this.hasLayout) return null;
    const r = el.getBoundingClientRect();
    return { width: r.width, height: r.height };
  }

  isHidden(el: Element): boolean {
    if (el.hasAttribute('hidden') || el.getAttribute('aria-hidden') === 'true') return true;
    if (this.isIgnoredForm(el) || isAdElement(el)) return true;
    // Skip links are keyboard shortcuts, shown only on focus however they're hidden.
    if (el.tagName === 'A' && el.getAttribute('href')?.includes('#') && /^\s*skip\b/i.test(el.textContent ?? '')) return true;
    const style = this.css(el);
    if (style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') return true;
    if (style.opacity === '0') return true;
    const r = this.rect(el);
    // Visually-hidden (screen reader only) technique: a clipped 1px box.
    return !!r && r.width <= 1 && r.height <= 1 && style.position === 'absolute';
  }

  /**
   * Forms aren't supported, so they're left out along with anything in them. Some frameworks
   * wrap a whole page in one <form>, though, and those have to be read through.
   */
  private isIgnoredForm(el: Element): boolean {
    if (el.getAttribute('role') === 'search') return true;
    return el.tagName === 'FORM' && !el.querySelector('main, article, nav, h1');
  }

  private isInlineElement(el: Element): boolean {
    if (['IMG', 'PICTURE', 'SVG', 'TABLE', 'UL', 'OL', 'PRE', 'BLOCKQUOTE', 'HR', 'FIGURE'].includes(el.tagName.toUpperCase())) return false;
    if (/^H[1-6]$/.test(el.tagName)) return false;
    const display = this.css(el).display;
    if (display && !display.startsWith('inline') && display !== 'contents') return false;
    return !el.querySelector('img, picture, svg, table, ul, ol, pre, blockquote, hr, figure, h1, h2, h3, h4, h5, h6, p, div, section, article');
  }

  private textStyle(el: Element): TextStyle {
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

  private edgeOf(el: Element, side: 'Top' | 'Right' | 'Bottom' | 'Left'): Edge | undefined {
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
      const pageWidth = this.hasLayout ? this.doc.body.getBoundingClientRect().width : 0;
      box = {
        id: this.nextBoxId++,
        surface,
        filled: painted,
        edges,
        radiusPx: parseFloat(css.borderTopLeftRadius) || 0,
        wide: !!r && r.width >= pageWidth * WIDE_FRACTION,
        ...(shadow ? { shadow } : {}),
      };
    }
    this.boxes.set(el, box);
    return box;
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
  private formatting(el: Element) {
    const background = this.blockBackground(el);
    const box = this.boxFor(el);
    const css = this.css(el);
    const top = BOX_MARGIN_TAGS.has(el.tagName) ? parseFloat(css.marginTop) : NaN;
    const bottom = BOX_MARGIN_TAGS.has(el.tagName) ? parseFloat(css.marginBottom) : NaN;
    return {
      background,
      ...(box ? { box } : {}),
      ...(Number.isNaN(top) ? {} : { marginTopPx: top }),
      ...(Number.isNaN(bottom) ? {} : { marginBottomPx: bottom }),
    };
  }

  private closestHeadingSize(el: Element): number | undefined {
    const heading = el.closest('h1,h2,h3,h4,h5,h6');
    return heading ? HEADING_SIZES[heading.tagName] : undefined;
  }

  private align(el: Element): Align {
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
  private linkHref(a: Element): string | undefined {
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
    return !href || isNonContentLink(href, a.textContent ?? '');
  }

  /** Words the page offers about a link, beyond its visible text. */
  private linkWords(a: Element): string[] {
    const svgTitle = a.querySelector('svg title')?.textContent;
    const alt = a.querySelector('img')?.getAttribute('alt');
    return [a.getAttribute('title'), a.getAttribute('aria-label'), alt, svgTitle]
      .map((word) => word?.replace(/\s+/g, ' ').trim() ?? '')
      .filter(Boolean);
  }

  /** A final pass over the anchors: adds detail to links, and keeps doors to content pages. */
  finishLinks(): void {
    this.doc.querySelectorAll('a[href]').forEach((a) => {
      const href = this.linkHref(a);
      if (!href) return;
      const words = this.linkWords(a);
      // An icon-only link in the menu has no text, so nothing has noticed it until now.
      if (words[0] && !this.links.has(pageKey(href)) && this.mainNav?.contains(a) && !this.isHiddenChain(a, this.mainNav)) {
        this.registerLink(href, words[0], 'nav');
      }
      const link = this.links.get(pageKey(href));
      if (!link) return;
      const hostname = new URL(link.href).hostname;
      if (link.label === hostname && words[0]) link.label = words[0];
      link.detail ??= words.find((word) => !link.label.toLowerCase().includes(word.toLowerCase()));
      if (link.role === 'nav' && this.isNonContentAnchor(a)) link.role = 'standalone';
    });
    for (const link of this.links.values()) {
      // A door showing only a web address says nothing about where it goes.
      const unlabelled = link.label === new URL(link.href).hostname && !link.detail;
      if (link.role === 'nav' && (unlabelled || isNonContentLink(link.href, link.label))) link.role = 'standalone';
    }
  }

  private registerLink(href: string, label: string, role: LinkRole, imageSrc?: string): void {
    const key = pageKey(href);
    const existing = this.links.get(key);
    if (!existing) {
      this.links.set(key, { href, label: label.trim() || new URL(href).hostname, role, imageSrc });
      return;
    }
    if (ROLE_RANK[role] > ROLE_RANK[existing.role]) existing.role = role;
    if (!existing.imageSrc) existing.imageSrc = imageSrc;
    if (label.trim() && existing.label === new URL(href).hostname) existing.label = label.trim();
  }

  // --- Inline content -------------------------------------------------------------------

  private collectRuns(node: Node, href: string | undefined, out: InlineRun[]): void {
    node.childNodes.forEach((child) => {
      if (child.nodeType === 3) {
        const parent = child.parentElement as Element;
        const text = (child.textContent ?? '').replace(/\s+/g, ' ');
        if (text) out.push({ text: this.transform(text, parent), style: this.textStyle(parent), ...(href ? { href } : {}) });
        return;
      }
      if (child.nodeType !== 1) return;
      const el = child as Element;
      if (el.tagName === 'BR') {
        out.push({ text: '\n', style: this.textStyle(el.parentElement as Element), ...(href ? { href } : {}) });
        return;
      }
      if (SKIP.has(el.tagName) || this.isHidden(el)) return;
      const nextHref = el.tagName === 'A' ? this.linkHref(el) : href;
      this.collectRuns(el, nextHref, out);
    });
  }

  /** Merges adjacent same-styled runs and collapses whitespace across run boundaries. */
  private tidyRuns(runs: InlineRun[]): InlineRun[] {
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
  private classifyLinks(runs: InlineRun[], ctx: WalkContext): boolean {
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

  private flushRuns(raw: InlineRun[], el: Element, ctx: WalkContext): void {
    const runs = this.tidyRuns(raw);
    raw.length = 0;
    if (!runs.length) return;
    // The little word left behind when an advert is taken away.
    if (isAdLabel(runs.map((run) => run.text).join(''))) return;
    const allLinks = this.classifyLinks(runs, ctx);
    if (ctx.inNav) return;
    const paragraph: Block = { kind: 'paragraph', runs, align: this.align(el), ...this.formatting(el) };
    if (ctx.inHeader && allLinks) {
      // Sign-in links and the like: not the main menu, but not to be lost either.
      if (!this.headerIsNav) this.deferred.push(paragraph);
      return;
    }
    this.sink.push(paragraph);
  }

  // --- Block content --------------------------------------------------------------------

  private walkContainer(el: Element, ctx: WalkContext): void {
    const pending: InlineRun[] = [];
    el.childNodes.forEach((child) => {
      if (child.nodeType === 3) {
        const text = (child.textContent ?? '').replace(/\s+/g, ' ');
        if (text) pending.push({ text: this.transform(text, el), style: this.textStyle(el), ...(ctx.href ? { href: ctx.href } : {}) });
        return;
      }
      if (child.nodeType !== 1) return;
      const node = child as Element;
      if (SKIP.has(node.tagName) || this.isHidden(node)) return;
      if (node.tagName === 'BR') {
        pending.push({ text: '\n', style: this.textStyle(el), ...(ctx.href ? { href: ctx.href } : {}) });
        return;
      }
      if (this.isInlineElement(node)) {
        const href = node.tagName === 'A' ? this.linkHref(node) : ctx.href;
        const wrapper = node.tagName === 'A' || ctx.href ? href : undefined;
        this.collectRuns(node, wrapper, pending);
        return;
      }
      this.flushRuns(pending, el, ctx);
      this.walkElement(node, ctx);
    });
    this.flushRuns(pending, el, ctx);
  }

  walkElement(el: Element, ctx: WalkContext): void {
    const tag = el.tagName.toUpperCase();
    if (SKIP.has(tag) || this.isHidden(el)) return;
    if (el === this.mainContent && this.sink !== this.content) {
      const previous = this.sink;
      this.sink = this.content;
      this.walkElement(el, ctx);
      this.sink = previous;
      return;
    }

    switch (tag) {
      case 'NAV':
        return this.walkNav(el, ctx);
      case 'HEADER':
        return this.walkContainer(el, { ...ctx, inHeader: !el.closest('article, section, main, aside') });
      case 'A':
        return this.walkContainer(el, { ...ctx, href: this.linkHref(el) });
      case 'H1': case 'H2': case 'H3': case 'H4': case 'H5': case 'H6':
        return this.heading(el, ctx);
      case 'UL': case 'OL':
        return this.listOrContainer(el, ctx);
      case 'BLOCKQUOTE':
        return this.quote(el, ctx);
      case 'PRE':
        return this.code(el);
      case 'TABLE':
        return this.table(el, ctx);
      case 'IMG':
        return this.image(el as HTMLImageElement, ctx);
      case 'SVG':
        return this.inlineSvg(el, ctx);
      case 'HR': {
        const c = parseColor(this.css(el).borderTopColor) ?? parseColor(this.inherited(el, 'color'));
        this.sink.push({ kind: 'rule', color: toHex(composite(c ?? { r: 128, g: 128, b: 128, a: 1 }, this.backgroundOf(el))) });
        return;
      }
      default:
        if (el.getAttribute('role') === 'navigation') return this.walkNav(el, ctx);
        this.backgroundImage(el, ctx);
        return this.walkContainer(el, ctx);
    }
  }

  /** The main menu becomes doors. Any other menu is ordinary content, after the page itself. */
  private walkNav(el: Element, ctx: WalkContext): void {
    if (ctx.inNav || el === this.mainNav) return this.walkContainer(el, { ...ctx, inNav: true });
    const previous = this.sink;
    this.sink = this.deferred;
    this.walkContainer(el, ctx);
    this.sink = previous;
  }

  /**
   * Pages with no menu element, like Hacker News, tend to have a line of links at the top.
   * If so, that's their main navigation.
   */
  adoptLinkClusterAsNav(): void {
    if ([...this.links.values()].some((l) => l.role === 'nav')) return;
    for (const block of [...this.surroundings.slice(0, 6), ...this.content.slice(0, 6)]) {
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

  private heading(el: Element, ctx: WalkContext): void {
    const raw: InlineRun[] = [];
    const inner = el.querySelector('a[href]');
    this.collectRuns(el, ctx.href, raw);
    const runs = this.tidyRuns(raw);
    // A heading that is only a logo image (<h1><a><img></a></h1>) is handled as an image.
    el.querySelectorAll('img, svg').forEach((media) => this.walkElement(media, { ...ctx, href: inner ? this.linkHref(inner) : ctx.href }));
    if (!runs.length) return;
    if (ctx.inNav) {
      this.classifyLinks(runs, ctx);
      return;
    }
    this.classifyLinks(runs, ctx);
    this.sink.push({
      kind: 'heading',
      level: Number(el.tagName[1]) as 1 | 2 | 3 | 4 | 5 | 6,
      runs,
      align: this.align(el),
      ...this.formatting(el),
    });
  }

  private listOrContainer(el: Element, ctx: WalkContext): void {
    if (ctx.inNav) return this.navList(el, ctx);
    // Card grids use <ul> for layout; their contents are richer than list text.
    if (el.querySelector(':scope > li img, :scope > li h1, :scope > li h2, :scope > li h3, :scope > li h4, :scope > li table, :scope > li pre')) {
      el.querySelectorAll(':scope > li').forEach((li) => {
        if (!this.isHidden(li)) this.walkContainer(li, ctx);
      });
      return;
    }
    const list = this.list(el, ctx);
    if (list.items.length) this.sink.push(list);
  }

  private navList(el: Element, ctx: WalkContext): void {
    el.querySelectorAll('a[href]').forEach((a) => {
      if (this.isHiddenChain(a, el)) return;
      const href = this.linkHref(a);
      if (!href) return;
      const raw: InlineRun[] = [];
      this.collectRuns(a, href, raw);
      const label = this.tidyRuns(raw).map((r) => r.text).join('') || a.getAttribute('aria-label') || a.querySelector('img')?.getAttribute('alt') || '';
      const img = a.querySelector('img');
      this.registerLink(href, label, ctx.inNav ? 'nav' : 'standalone', img ? this.imageSource(img as HTMLImageElement) ?? undefined : undefined);
    });
  }

  /** Whether el or any ancestor below `stop` is hidden. */
  private isHiddenChain(el: Element, stop: Element): boolean {
    for (let n: Element | null = el; n && n !== stop; n = n.parentElement) if (this.isHidden(n)) return true;
    return false;
  }

  private list(el: Element, ctx: WalkContext): ListBlock {
    const items: ListItem[] = [];
    el.querySelectorAll(':scope > li').forEach((li) => {
      if (this.isHidden(li)) return;
      const raw: InlineRun[] = [];
      const children: ListBlock[] = [];
      const visit = (node: Node, href: string | undefined) => {
        node.childNodes.forEach((child) => {
          if (child.nodeType === 3) {
            const text = (child.textContent ?? '').replace(/\s+/g, ' ');
            const parent = child.parentElement as Element;
            if (text) raw.push({ text: this.transform(text, parent), style: this.textStyle(parent), ...(href ? { href } : {}) });
            return;
          }
          if (child.nodeType !== 1) return;
          const e = child as Element;
          if (SKIP.has(e.tagName) || this.isHidden(e)) return;
          if (e.tagName === 'UL' || e.tagName === 'OL') {
            const nested = this.list(e, ctx);
            if (nested.items.length) children.push(nested);
            return;
          }
          if (e.tagName === 'BR') {
            raw.push({ text: '\n', style: this.textStyle(e.parentElement as Element), ...(href ? { href } : {}) });
            return;
          }
          visit(e, e.tagName === 'A' ? this.linkHref(e) : href);
        });
      };
      visit(li, ctx.href);
      const runs = this.tidyRuns(raw);
      this.classifyLinks(runs, ctx);
      if (runs.length || children.length) items.push({ runs, children });
    });
    const listStyle = this.css(el).listStyleType;
    const firstLi = el.querySelector(':scope > li');
    const itemStyle = firstLi ? this.css(firstLi).listStyleType : '';
    return {
      kind: 'list',
      ordered: el.tagName.toUpperCase() === 'OL',
      markers: listStyle !== 'none' && itemStyle !== 'none',
      ...(itemStyle || listStyle ? { markerType: itemStyle || listStyle } : {}),
      start: parseInt(el.getAttribute('start') ?? '1', 10) || 1,
      items,
      ...this.formatting(el),
    };
  }

  private quote(el: Element, ctx: WalkContext): void {
    const raw: InlineRun[] = [];
    const parts = el.querySelectorAll(':scope > p, :scope > div, :scope > footer');
    if (parts.length) {
      parts.forEach((part, i) => {
        if (i > 0) raw.push({ text: '\n', style: this.textStyle(el) });
        this.collectRuns(part, ctx.href, raw);
      });
    } else {
      this.collectRuns(el, ctx.href, raw);
    }
    const runs = this.tidyRuns(raw);
    if (!runs.length) return;
    this.classifyLinks(runs, ctx);
    this.sink.push({ kind: 'quote', runs, align: this.align(el), ...this.formatting(el) });
  }

  private code(el: Element): void {
    const text = (el.textContent ?? '').replace(/\n+$/, '').replace(/^\n/, '');
    if (!text.trim()) return;
    const inner = el.querySelector('code') ?? el;
    this.sink.push({ kind: 'code', text, style: this.textStyle(inner), ...this.formatting(el) });
  }

  private isLayoutTable(el: Element): boolean {
    const role = el.getAttribute('role');
    if (role === 'presentation' || role === 'none') return true;
    // Tables nesting in either direction are the old way of laying out a page.
    if (el.querySelector('table') || el.parentElement?.closest('table')) return true;
    if (el.querySelector('th, caption, thead')) return false;
    // Tables of plain data have a consistent grid of short cells; layout tables don't.
    const rows = Array.from(el.querySelectorAll(':scope > tbody > tr, :scope > tr'));
    if (rows.length === 0) return true;
    const widths = new Set(rows.map((r) => r.children.length));
    return widths.size > 2 || el.querySelector('td div, td p, td ul, td img') !== null || rows.every((r) => r.children.length === 1);
  }

  private table(el: Element, ctx: WalkContext): void {
    const rows = Array.from(el.querySelectorAll(':scope > tbody > tr, :scope > thead > tr, :scope > tfoot > tr, :scope > tr')).filter((r) => !this.isHidden(r));
    if (this.isLayoutTable(el)) {
      for (const row of rows) this.layoutRow(row, ctx);
      return;
    }
    const caption = el.querySelector(':scope > caption');
    if (caption) this.walkContainer(caption, ctx);
    const out: { header: boolean; cells: InlineRun[][]; cellStyles: TableCellStyle[] }[] = [];
    let ruleColor: string | undefined;
    const tableBackdrop = toHex(this.backgroundOf(el));
    for (const row of rows) {
      const cells: InlineRun[][] = [];
      const cellStyles: TableCellStyle[] = [];
      let header = row.parentElement?.tagName === 'THEAD';
      Array.from(row.children).forEach((cell) => {
        if (this.isHidden(cell)) return;
        if (cell.tagName === 'TH') header = header || row.querySelectorAll('td').length === 0;
        const raw: InlineRun[] = [];
        this.collectRuns(cell, ctx.href, raw);
        const runs = this.tidyRuns(raw);
        this.classifyLinks(runs, ctx);
        cells.push(runs);
        const fill = toHex(this.backgroundOf(cell));
        const align = this.align(cell);
        cellStyles.push({ ...(fill !== tableBackdrop ? { background: fill } : {}), ...(align !== 'left' ? { align } : {}) });
        ruleColor ??= (this.edgeOf(cell, 'Bottom') ?? this.edgeOf(row, 'Bottom') ?? this.edgeOf(cell, 'Top'))?.color;
      });
      if (cells.some((c) => c.length)) out.push({ header, cells, cellStyles });
    }
    if (out.length) this.sink.push({ kind: 'table', rows: out, ...(ruleColor ? { ruleColor } : {}), ...this.formatting(el) });
  }

  /** Reads a row of a layout table as one line where possible, as it visually appears. */
  private layoutRow(row: Element, ctx: WalkContext): void {
    const cells = Array.from(row.children).filter((c) => !this.isHidden(c));
    // Empty divs are only decoration, such as a vote arrow drawn by CSS.
    const hasRealBlock = (cell: Element) =>
      !!cell.querySelector('table, img, ul, ol, pre, h1, h2, h3, h4, h5, h6') ||
      Array.from(cell.querySelectorAll('p, div')).some((block) => block.textContent?.trim());
    const simple = !cells.some(hasRealBlock);
    if (!simple) {
      for (const cell of cells) this.walkContainer(cell, ctx);
      return;
    }
    const raw: InlineRun[] = [];
    cells.forEach((cell) => {
      const before = raw.length;
      this.collectRuns(cell, ctx.href, raw);
      if (raw.length > before) raw.push({ text: ' ', style: this.textStyle(cell) });
    });
    this.flushRuns(raw, row, ctx);
  }

  imageSource(img: HTMLImageElement): string | null {
    return img.currentSrc || img.getAttribute('src');
  }

  private image(img: HTMLImageElement, ctx: WalkContext): void {
    if (img === this.logo) return;
    const src = this.imageSource(img);
    if (!src) return;
    const r = this.rect(img);
    const natural = { width: img.naturalWidth || 0, height: img.naturalHeight || 0 };
    const attr = { width: parseInt(img.getAttribute('width') ?? '', 10) || 0, height: parseInt(img.getAttribute('height') ?? '', 10) || 0 };
    // Laid out at zero size despite having loaded: hidden by the page.
    if (r && r.width === 0 && natural.width > 0) return;
    const widthPx = r?.width || natural.width || attr.width;
    const css = this.css(img);
    // A page can squash a picture. Its own shape is what fits it into a frame.
    const heightPx = css.objectFit !== 'cover' && natural.width && natural.height && widthPx ? (widthPx * natural.height) / natural.width : r?.height || natural.height || attr.height;
    if ((widthPx && widthPx < MIN_IMAGE_PX) || (heightPx && heightPx < MIN_IMAGE_PX)) return;
    const href = ctx.href;
    // By its size on the page, as adverts are sold, whatever shape the image itself is.
    if (looksLikeBannerAd(widthPx, r?.height || attr.height || heightPx, href, this.pageUrl)) return;
    if (href) this.registerLink(href, img.getAttribute('alt') ?? '', ctx.inNav || (ctx.inHeader && this.headerIsNav) ? 'nav' : 'standalone', src);
    if (ctx.inNav) return;
    const radiusPx = parseFloat(css.borderTopLeftRadius);
    this.sink.push({
      kind: 'image',
      src,
      alt: img.getAttribute('alt') ?? '',
      widthPx,
      heightPx,
      ...(natural.width ? { naturalWidthPx: natural.width, naturalHeightPx: natural.height } : {}),
      ...(href ? { href } : {}),
      ...(radiusPx ? { radiusPx } : {}),
      ...(css.objectFit === 'cover' ? { cover: true } : {}),
    });
  }

  private inlineSvg(el: Element, ctx: WalkContext): void {
    if (el === this.logo || ctx.inNav) return;
    const r = this.rect(el);
    const widthPx = r?.width ?? (parseInt(el.getAttribute('width') ?? '', 10) || 0);
    const heightPx = r?.height ?? (parseInt(el.getAttribute('height') ?? '', 10) || 0);
    if (widthPx < MIN_SVG_PX || heightPx < MIN_SVG_PX) return;
    this.sink.push({ kind: 'image', src: this.svgSource(el), alt: el.getAttribute('aria-label') ?? '', widthPx, heightPx, ...(ctx.href ? { href: ctx.href } : {}) });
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

  private backgroundImage(el: Element, ctx: WalkContext): void {
    // With text over it, the image is the backdrop of that text's box instead.
    if (el === this.doc.body || ctx.inNav || el.textContent?.trim()) return;
    const value = this.css(el).backgroundImage;
    const src = value && /url\(\s*["']?([^"')]+)["']?\s*\)/.exec(value)?.[1];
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
    a.shadow?.color === b.shadow?.color
  );
}

const LOGO_HINT = /logo|brand|wordmark/i;

/** The element that best represents the site in its header, if any. */
export function findLogoElement(doc: Document): Element | null {
  const candidates = Array.from(doc.querySelectorAll('img, svg'));
  const hinted = (el: Element) => {
    const ownHints = [el.getAttribute('class'), el.getAttribute('id'), el.getAttribute('alt'), el.getAttribute('src') && decodeURIComponent(el.getAttribute('src') as string)];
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
export function extractSite(doc: Document, pageUrl: string, meta: PageMeta, faces: FontFaceDef[]): SiteModel {
  const logoEl = findLogoElement(doc);
  const extractor = new Extractor(doc, pageUrl, faces, logoEl);
  if (doc.body) extractor.walkElement(doc.body, { inNav: false, inHeader: false });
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
