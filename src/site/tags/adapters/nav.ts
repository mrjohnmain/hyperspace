/**
 * <nav> and role="navigation": the main menu becomes doors. Any other menu is ordinary content,
 * after the page itself, and a line of its links (not in a list, as menus often aren't) becomes a
 * board of hatches like a list of them would.
 */
import type { Block, InlineRun, LinkCard, LinkGridBlock } from '../../model';
import { defineTag } from '../contract';

/** Fewer links than this make a line of links, not a board. */
const MIN_GRID_ENTRIES = 3;
/** Between a menu's links: separators, and nothing that's words of its own. */
const SEPARATOR = /^[\s|·•,/–—>»›-]*$/;

/** A paragraph that is only a row of links, with separators at most, as a grid of them; null otherwise. */
export function linkRow(block: Block): LinkGridBlock | null {
  if (block.kind !== 'paragraph') return null;
  const items: LinkCard[] = [];
  let current: { href: string; text: string } | null = null;
  const flush = () => {
    if (current?.text.trim()) items.push({ href: current.href, label: current.text.replace(/\s+/g, ' ').trim() });
    current = null;
  };
  for (const run of block.runs as InlineRun[]) {
    if (!run.href) {
      if (!SEPARATOR.test(run.text)) return null;
      flush();
      continue;
    }
    if (current && current.href === run.href) current.text += run.text;
    else {
      flush();
      current = { href: run.href, text: run.text };
    }
  }
  flush();
  return new Set(items.map((item) => item.href)).size >= MIN_GRID_ENTRIES ? { kind: 'links', items } : null;
}

export default defineTag({
  tag: 'NAV',
  display: true,
  roles: ['navigation'],
  extract: (el, ctx, page) => {
    if (ctx.inNav || page.isMainNav(el)) return page.walkChildren(el, { ...ctx, inNav: true });
    page.afterContent(() => {
      for (const block of page.capture(() => page.walkChildren(el, ctx))) page.emit(linkRow(block) ?? block);
    });
  },
});
