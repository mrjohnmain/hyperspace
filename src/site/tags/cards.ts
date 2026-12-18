/**
 * Grids of cards built from plain boxes rather than a list: a shop's "Gifts for her, Gifts for
 * him", a row of story teasers, a strip of offers. Each card leads to one place, and is a heading
 * or a picture with a few words, often with a "Shop now" button. A run of alike cards side by side
 * is read as a board of hatches, as a list of them would be, rather than as loose headings and
 * buttons.
 */
import type { InlineRun, LinkCard, LinkGridBlock } from '../model';
import type { ExtractionContext, WalkContext } from './contract';

/** Fewer cards than this are left as they are, unless they're pictures. */
const MIN_CARDS = 3;
const MIN_PICTURE_CARDS = 2;
/** More words than this is an article, not a card. */
const MAX_CARD_CHARS = 320;
/** As much as a hatch shows beneath its name. A card with more would lose words, so isn't one. */
const MAX_DESCRIPTION = 160;
/** A card's own links: more than a few list entries is a menu, not a card. */
const MAX_CARD_LIST_ITEMS = 4;
/** Wrappers around cards, such as a row inside a grid, are looked through this deep. */
const MAX_WRAPPER_DEPTH = 3;
/** Smaller than this is an icon, not the card's picture. */
const MIN_PICTURE_PX = 64;
/** Without a heading or picture, the link must be this much of a card's words. */
const LINK_SHARE = 0.6;
const MAX_PLAIN_LINES = 3;

/** The words on a card's button, rather than about what it leads to. */
const CALL_TO_ACTION = /^(shop|read|discover|find out|learn|see|view|explore|browse|watch|listen|book|buy|order|get|try|start|continue|more|go)\b/i;
const MAX_CALL_TO_ACTION_CHARS = 32;

/** Never a card, whatever they hold. */
const NOT_CARDS = new Set(['UL', 'OL', 'LI', 'TABLE', 'FORM', 'NAV', 'HEADER', 'FOOTER', 'ASIDE', 'MAIN', 'PRE', 'BLOCKQUOTE', 'DL', 'DETAILS']);
const NOT_IN_CARDS = 'table, pre, form, iframe, video, audio, textarea, select';
/** Boxes that only arrange what's in them. */
const WRAPPERS = new Set(['DIV', 'SECTION', 'SPAN', 'ARTICLE']);
const HEADINGS = 'h1, h2, h3, h4, h5, h6';
const BLOCK_TAGS = /^(DIV|P|H[1-6]|LI|SECTION|ARTICLE|HEADER|FOOTER|UL|OL|FIGURE|FIGCAPTION|BLOCKQUOTE|DL|DT|DD)$/;

interface Card {
  card: LinkCard;
  /** What kind of card: cards side by side are a board only if they're alike. */
  signature: string;
}

const squash = (text: string) => text.replace(/\s+/g, ' ').trim();
export const isCallToAction = (line: string) => line.length <= MAX_CALL_TO_ACTION_CHARS && CALL_TO_ACTION.test(line);

/** Whether an element starts a line of its own. */
function isBlockish(el: Element, page: ExtractionContext): boolean {
  const display = page.css(el).display;
  if (display) return !display.startsWith('inline') && display !== 'contents' && display !== 'none';
  return BLOCK_TAGS.test(el.tagName.toUpperCase());
}

/** A card's words as the lines they're shown on, split where boxes stack. */
export function textLines(node: Element, page: ExtractionContext): string[] {
  const lines: string[] = [];
  const raw: InlineRun[] = [];
  const flush = () => {
    const line = squash(page.tidyRuns(raw).map((run) => run.text).join(''));
    raw.length = 0;
    if (line) lines.push(line);
  };
  const visit = (el: Element) =>
    page.collectRuns(el, undefined, raw, (child) => {
      if (!isBlockish(child, page)) return false;
      flush();
      visit(child);
      flush();
      return true;
    });
  visit(node);
  flush();
  return lines;
}

/** The card's picture: the largest shown, even one marked as decoration for screen readers, as cards' pictures often are. */
function pictureOf(el: Element, page: ExtractionContext): string | undefined {
  let best: { src: string; area: number } | undefined;
  for (const img of Array.from(el.querySelectorAll('img')) as HTMLImageElement[]) {
    if (img === page.logo) continue;
    const css = page.css(img);
    if (css.display === 'none' || css.visibility === 'hidden') continue;
    let hidden = false;
    for (let node = img.parentElement; node && node !== el.parentElement; node = node.parentElement) {
      const style = page.css(node);
      if (style.display === 'none' || style.visibility === 'hidden' || node.hasAttribute('hidden')) hidden = true;
    }
    if (hidden) continue;
    const r = page.rect(img);
    if (r && (r.width < MIN_PICTURE_PX || r.height < MIN_PICTURE_PX)) continue;
    const src = page.imageSource(img);
    if (!src) continue;
    const area = r ? r.width * r.height : 0;
    if (!best || area > best.area) best = { src, area };
  }
  return best?.src;
}

/** What kind of element: its tag, and the first of its classes without any build hash. */
function signatureOf(el: Element, hasPicture: boolean, heading: Element | null): string {
  const first = (el.getAttribute('class') ?? '').trim().split(/\s+/)[0] ?? '';
  const name = first.replace(/(--|__|_|-)[a-z0-9]{4,6}$/i, '');
  if (name) return `${el.tagName}.${name}`;
  return `${el.tagName}${hasPicture ? '+img' : ''}${heading ? `+${heading.tagName}` : ''}`;
}

/** Per extraction, as what's a card depends on what that extraction counts as a link. */
const caches = new WeakMap<ExtractionContext, WeakMap<Element, Card | null>>();

/** The element as a card, or null if it isn't one. */
export function cardOf(el: Element, page: ExtractionContext): Card | null {
  let cache = caches.get(page);
  if (!cache) caches.set(page, (cache = new WeakMap()));
  if (cache.has(el)) return cache.get(el) as Card | null;
  const found = readCard(el, page);
  cache.set(el, found);
  return found;
}

function readCard(el: Element, page: ExtractionContext): Card | null {
  const tag = el.tagName.toUpperCase();
  if (NOT_CARDS.has(tag) || page.isHidden(el)) return null;
  if (el.querySelector(NOT_IN_CARDS) || el.querySelectorAll('li').length > MAX_CARD_LIST_ITEMS) return null;
  const anchors = [...(el.matches('a[href]') ? [el] : []), ...Array.from(el.querySelectorAll('a[href]'))].filter((a) => !page.isHiddenChain(a, el));
  const hrefs = new Set(anchors.map((a) => page.linkHref(a)).filter((href): href is string => !!href));
  // A card leads to one place, however many of its parts are links there.
  if (hrefs.size !== 1 || anchors.some((a) => !page.linkHref(a))) return null;
  const href = [...hrefs][0];
  const lines = textLines(el, page);
  const chars = lines.reduce((sum, line) => sum + line.length, 0);
  if (chars > MAX_CARD_CHARS) return null;
  const heading = Array.from(el.querySelectorAll(HEADINGS)).find((h) => !page.isHiddenChain(h, el)) ?? null;
  const imageSrc = pictureOf(el, page);
  if (!heading && !imageSrc) {
    // Only words: the link must be most of them, as on a button or a tile.
    const linkChars = anchors.reduce((sum, a) => sum + textLines(a, page).join(' ').length, 0);
    if (lines.length > MAX_PLAIN_LINES || linkChars < chars * LINK_SHARE) return null;
  }
  const semantics = anchors.map((anchor) => page.linkSemantics?.(anchor) ?? {});
  const group = semantics.find((sem) => sem.group)?.group;
  const current = semantics.some((sem) => sem.current);
  const headingLines = heading ? textLines(heading, page) : [];
  const words = [anchors[0].getAttribute('aria-label'), anchors[0].getAttribute('title'), el.querySelector('img')?.getAttribute('alt')]
    .map((word) => squash(word ?? ''))
    .filter(Boolean);
  const label = headingLines[0] ?? lines.find((line) => !isCallToAction(line)) ?? lines[0] ?? words[0];
  if (!label) return null;
  const rest = lines.filter((line) => line !== label && !isCallToAction(line));
  const description = rest.join(' · ');
  // A card with more to say than a hatch shows is content, not a way on.
  if (description.length > MAX_DESCRIPTION) return null;
  return {
    card: { href, label, ...(description ? { description } : {}), ...(imageSrc ? { imageSrc } : {}), ...(group ? { group } : {}), ...(current ? { current: true } : {}) },
    signature: signatureOf(el, !!imageSrc, heading),
  };
}

/** The element's children that show anything, or null if it has words of its own between them. */
function shownChildren(el: Element, page: ExtractionContext): Element[] | null {
  const out: Element[] = [];
  for (const node of Array.from(el.childNodes)) {
    if (node.nodeType === 3) {
      if ((node.textContent ?? '').trim()) return null;
      continue;
    }
    if (node.nodeType !== 1) continue;
    const child = node as Element;
    if (page.isHidden(child)) continue;
    // Empty boxes, for spacing or a background, are nothing to read.
    if (!(child.textContent ?? '').trim() && !child.querySelector('img, svg, picture')) continue;
    out.push(child);
  }
  return out;
}

/** The cards an element is, or holds and nothing else: a card, or a wrapper of alike ones. */
function cardsIn(el: Element, page: ExtractionContext, depth = 0): Card[] | null {
  const own = cardOf(el, page);
  if (own) return [own];
  if (depth >= MAX_WRAPPER_DEPTH || !WRAPPERS.has(el.tagName.toUpperCase()) || page.isHidden(el)) return null;
  const children = shownChildren(el, page);
  if (!children?.length) return null;
  const cards: Card[] = [];
  for (const child of children) {
    const found = cardsIn(child, page, depth + 1);
    if (!found) return null;
    cards.push(...found);
  }
  return cards.every((card) => card.signature === cards[0].signature) ? cards : null;
}

const isBoard = (cards: Card[]) => cards.length >= MIN_CARDS || (cards.length >= MIN_PICTURE_CARDS && cards.every((c) => c.card.imageSrc));

/**
 * Reads a box whose children include a run of alike cards: each such run is a board of hatches,
 * in its place among the rest, which is read as usual. False, having read nothing, if there are none.
 */
export function readCardGrids(el: Element, ctx: WalkContext, page: ExtractionContext): boolean {
  if (ctx.inNav) return false;
  const children = shownChildren(el, page);
  if (!children || children.length === 0) return false;
  const found = children.map((child) => ({ child, cards: cardsIn(child, page) }));
  // Runs of children whose cards are all alike.
  const runs: { from: number; to: number; cards: Card[] }[] = [];
  found.forEach(({ cards }, i) => {
    const last = runs[runs.length - 1];
    if (!cards) return;
    if (last && last.to === i - 1 && last.cards[0].signature === cards[0].signature) {
      last.to = i;
      last.cards.push(...cards);
    } else runs.push({ from: i, to: i, cards: [...cards] });
  });
  const boards = runs.filter((run) => isBoard(run.cards));
  if (!boards.length) return false;
  const role = ctx.inHeader && page.headerIsNav ? 'nav' : 'standalone';
  children.forEach((child, i) => {
    const board = boards.find((run) => run.from <= i && i <= run.to);
    if (!board) return page.walk(child, ctx);
    if (i !== board.from) return;
    const seen = new Set<string>();
    const items = board.cards.map((c) => c.card).filter((card) => !seen.has(card.href) && !!seen.add(card.href));
    for (const item of items) page.registerLink(item.href, item.label, role, item.imageSrc, undefined, item.group, item.current);
    const block: LinkGridBlock = { kind: 'links', items };
    page.emit(block);
  });
  return true;
}
