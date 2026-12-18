/** <ul> and <ol>. */
import type { InlineRun, LinkCard, LinkGridBlock, ListBlock, ListItem, PagerKind } from '../../model';
import { pagerKind } from '../../pager';
import { defineTag, type ExtractionContext, type TagAdapter, type WalkContext } from '../contract';

const isList = (el: Element) => el.tagName.toUpperCase() === 'UL' || el.tagName.toUpperCase() === 'OL';

/** Inside the main menu, a list is only its links, each a door. */
function navList(el: Element, ctx: WalkContext, page: ExtractionContext): void {
  el.querySelectorAll('a[href]').forEach((a) => {
    if (page.isHiddenChain(a, el)) return;
    const href = page.linkHref(a);
    if (!href) return;
    const raw: InlineRun[] = [];
    page.collectRuns(a, href, raw);
    const label = page.tidyRuns(raw).map((r) => r.text).join('') || a.getAttribute('aria-label') || a.querySelector('img')?.getAttribute('alt') || '';
    const img = a.querySelector('img');
    const semantics = page.linkSemantics?.(a) ?? {};
    page.registerLink(href, label, ctx.inNav ? 'nav' : 'standalone', img ? page.imageSource(img as HTMLImageElement) ?? undefined : undefined, undefined, semantics.group, semantics.current);
  });
}

/** Fewer entries than this read better as a line of links than as a board. */
const MIN_GRID_ENTRIES = 3;
/** An entry's link must be this much of its words to be the entry. */
const LINK_SHARE = 0.6;
/** Unlinked entries this short (a "you are here", a separator) can be left out of a grid. */
const STRAY_CHARS = 40;
const MAX_DESCRIPTION = 160;

const squash = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

/** Between links in one entry: separators, and nothing that's words of its own. */
const SEPARATORS = /^[\s|·•,/–—-]*$/;
/** A list is paging when this much of it is paging links, at least two of them. */
const PAGER_SHARE = 0.6;

type Found = LinkCard & { pager?: PagerKind };

/**
 * What an entry is, as ways on: its link, and for a card, its title, picture and blurb. An entry
 * of several links with only separators between, as "Feed • Email" is, is one way on to each.
 * Null if it's words with links in passing. A link to nowhere (to this page, or "#", as "Next" is on
 * the latest comic) is no way on, so an entry of nothing else is a stray, to be left out.
 */
function entryOf(li: Element, page: ExtractionContext): Found[] | 'stray' | null {
  if (li.querySelector('ul, ol, table')) return null;
  const anchors = Array.from(li.querySelectorAll('a[href]')).filter((a) => !page.isHiddenChain(a, li));
  // Only what shows: sites hide extra words for screen readers, which would repeat on a hatch.
  const visible = (node: Element, href?: string) => {
    const raw: InlineRun[] = [];
    page.collectRuns(node, href, raw);
    return squash(page.tidyRuns(raw).map((r) => r.text).join(''));
  };
  const all = visible(li);
  const usable = anchors.filter((a) => page.linkHref(a));
  if (!usable.length) return all.length <= STRAY_CHARS ? 'stray' : null;
  const hrefs = new Set(usable.map((a) => page.linkHref(a) as string));
  if (hrefs.size > 1) {
    // Several links: one way on each, if there's nothing else to the entry but separators.
    const linkWords = anchors.map((a) => visible(a)).filter(Boolean);
    let rest = all;
    for (const words of linkWords) rest = rest.replace(words, '');
    if (!SEPARATORS.test(rest)) return null;
    const seen = new Set<string>();
    return usable.flatMap((a) => {
      const href = page.linkHref(a) as string;
      const label = visible(a, href) || squash(a.getAttribute('aria-label')) || squash(a.getAttribute('title'));
      if (!label || seen.has(href)) return [];
      seen.add(href);
      const pager = pagerKind(label, a.getAttribute('rel'));
      const semantics = page.linkSemantics?.(a) ?? {};
      return [{ href, label, ...(pager ? { pager } : {}), ...semantics }];
    });
  }
  const href = [...hrefs][0];
  const heading = li.querySelector('h1, h2, h3, h4, h5, h6');
  const img = li.querySelector('img') as HTMLImageElement | null;
  const linkWords = anchors.map((a) => visible(a, href));
  const isCard = !!(heading || img);
  // A link in passing, in an entry that's mostly words of its own, isn't the entry.
  if (!isCard && linkWords.join(' ').length < all.length * LINK_SHARE) return null;
  // A card's picture and its headline are often separate links to the same place: the one with words names it.
  const longest = linkWords.reduce((best, words) => (words.length > best.length ? words : best), '');
  const a = usable[0];
  const words = [a.getAttribute('aria-label'), a.getAttribute('title'), img?.getAttribute('alt')].map(squash).filter(Boolean);
  const label = (heading ? visible(heading, href) : '') || longest || words[0] || '';
  if (!label) return null;
  const description = isCard ? squash(all.replace(label, '')).slice(0, MAX_DESCRIPTION) : '';
  const imageSrc = img ? page.imageSource(img) ?? undefined : undefined;
  // Only words that add something: not the name again, nor the name with a prefix, as "Category:" is.
  const detail = words.find((word) => !label.toLowerCase().includes(word.toLowerCase()) && !word.toLowerCase().includes(label.toLowerCase()) && word !== img?.getAttribute('alt'));
  const pager = isCard ? null : pagerKind(label, a.getAttribute('rel'));
  const registerAnchor = usable.find((candidate) => (page.linkSemantics?.(candidate).group || page.linkSemantics?.(candidate).current)) ?? a;
  const semantics = page.linkSemantics?.(registerAnchor) ?? {};
  return [{ href, label, ...(detail ? { detail } : {}), ...(description ? { description } : {}), ...(imageSrc ? { imageSrc } : {}), ...(pager ? { pager } : {}), ...semantics }];
}

/**
 * A list that is a set of ways on, read as a grid of them; 'pager' for a list of paging links,
 * whose links are doors of their own; null for a list of words.
 */
function linkGrid(el: Element, ctx: WalkContext, page: ExtractionContext): LinkGridBlock | 'pager' | null {
  const items = Array.from(el.querySelectorAll(':scope > li')).filter((li) => !page.isHidden(li));
  const entries: Found[] = [];
  let strays = 0;
  for (const li of items) {
    const entry = entryOf(li, page);
    if (entry === null) return null;
    if (entry === 'stray') strays++;
    else entries.push(...entry);
  }
  const pagers = entries.filter((entry) => entry.pager);
  // Counted against the list's own entries, links to nowhere included, as "Next" on the latest comic
  // is, and taken as paging too. An entry of several links is one entry for each.
  if (pagers.length >= 2 && pagers.length + strays >= (entries.length + strays) * PAGER_SHARE) {
    for (const entry of pagers) page.registerLink(entry.href, entry.label, 'pager', undefined, entry.pager, entry.group, entry.current);
    return 'pager';
  }
  if (entries.length < MIN_GRID_ENTRIES) return null;
  // Only now it's known to be a grid: otherwise its links are read with the list's words.
  const role = ctx.inHeader && page.headerIsNav ? 'nav' : 'standalone';
  for (const entry of entries) page.registerLink(entry.href, entry.label, role, entry.imageSrc, undefined, entry.group, entry.current);
  return { kind: 'links', items: entries.map(({ pager: _pager, ...card }) => card) };
}

function listStart(value: string | null): number {
  const start = parseInt(value ?? '', 10);
  return Number.isNaN(start) ? 1 : start;
}

function readList(el: Element, ctx: WalkContext, page: ExtractionContext): ListBlock {
  const items: ListItem[] = [];
  el.querySelectorAll(':scope > li').forEach((li) => {
    if (page.isHidden(li)) return;
    const raw: InlineRun[] = [];
    const children: ListBlock[] = [];
    page.collectRuns(li, ctx.href, raw, (e) => {
      if (!isList(e)) return false;
      const nested = readList(e, ctx, page);
      if (nested.items.length) children.push(nested);
      return true;
    });
    const runs = page.tidyRuns(raw);
    page.classifyLinks(runs, ctx);
    if (runs.length || children.length) items.push({ runs, children });
  });
  const listStyle = page.css(el).listStyleType;
  const firstLi = el.querySelector(':scope > li');
  const itemStyle = firstLi ? page.css(firstLi).listStyleType : '';
  return {
    kind: 'list',
    ordered: el.tagName.toUpperCase() === 'OL',
    markers: listStyle !== 'none' && itemStyle !== 'none',
    ...(itemStyle || listStyle ? { markerType: itemStyle || listStyle } : {}),
    // A list may start at 0, or below.
    start: listStart(el.getAttribute('start')),
    items,
    ...page.formatting(el),
  };
}

function list(tag: 'UL' | 'OL'): TagAdapter {
  return defineTag({
    tag,
    display: true,
    breaksText: true,
    usesMargins: true,
    extract(el, ctx, page) {
      if (ctx.inNav) return navList(el, ctx, page);
      const grid = linkGrid(el, ctx, page);
      // Paging links are doors, and nothing of them goes on the walls.
      if (grid === 'pager') return;
      if (grid) return page.emit(grid);
      // Other card grids use <ul> for layout; their contents are richer than list text.
      if (el.querySelector(':scope > li img, :scope > li h1, :scope > li h2, :scope > li h3, :scope > li h4, :scope > li table, :scope > li pre')) {
        el.querySelectorAll(':scope > li').forEach((li) => {
          if (!page.isHidden(li)) page.walkChildren(li, ctx);
        });
        return;
      }
      const block = readList(el, ctx, page);
      if (block.items.length) page.emit(block);
    },
  });
}

export default [list('UL'), list('OL')];
