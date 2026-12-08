/** <ul> and <ol>. */
import type { InlineRun, ListBlock, ListItem } from '../../model';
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
    page.registerLink(href, label, ctx.inNav ? 'nav' : 'standalone', img ? page.imageSource(img as HTMLImageElement) ?? undefined : undefined);
  });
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
    start: parseInt(el.getAttribute('start') ?? '1', 10) || 1,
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
      // Card grids use <ul> for layout; their contents are richer than list text.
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
