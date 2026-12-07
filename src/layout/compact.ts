/**
 * Pages lay out runs of short links in ways that suit a page: down a sidebar, across a menu, in
 * the columns of a table. On a poster, one per line leaves most of its width empty. So these flow
 * together as running text instead, each keeping its own font, colour and link.
 */
import type { Block, InlineRun, ListBlock, ListItem, ParagraphBlock } from '../site/model';

/** Longer than this, an item has something to say and keeps a line of its own. */
const SHORT_ITEM_CHARS = 42;
/** Lists of fewer than this are real lists, and read better as such. */
const MIN_ITEMS = 6;
/** A list of nothing but links is a menu sooner than that. */
const MIN_LINK_ITEMS = 3;
/** Most of it has to be short. A few longer items don't matter in running text. */
const SHORT_SHARE = 0.8;
const MIN_LINK_LINES = 5;
const SEPARATOR = ' · ';
const GROUP_MARGIN_PX = 4;

const textOf = (runs: InlineRun[]) => runs.map((run) => run.text).join('').replace(/\s+/g, ' ').trim();

function allItems(list: ListBlock): ListItem[] {
  return list.items.flatMap((item) => [item, ...item.children.flatMap(allItems)]);
}

/** Whether a list is really a menu or index, rather than something to be read as a list. */
export function isIndexList(list: ListBlock): boolean {
  if (list.ordered) return false;
  const items = allItems(list).filter((item) => textOf(item.runs));
  const allLinks = items.every((item) => item.runs.every((run) => !run.text.trim() || run.href));
  if (items.length < (allLinks ? MIN_LINK_ITEMS : MIN_ITEMS)) return false;
  return items.filter((item) => textOf(item.runs).length <= SHORT_ITEM_CHARS).length / items.length >= SHORT_SHARE;
}

/** Runs of text, one after another, with a separator in the same style between them. */
function flowed(groups: InlineRun[][]): InlineRun[] {
  return groups.flatMap((runs, i) => {
    const trimmed = runs.filter((run) => run.text.trim());
    if (!trimmed.length) return [];
    return i === 0 ? trimmed : [{ text: SEPARATOR, style: { ...trimmed[0].style, underline: false } }, ...trimmed];
  });
}

/** A list as paragraphs. A group's heading goes on its own line, with its items flowing beneath. */
function flatten(list: ListBlock, context: Pick<ParagraphBlock, 'background' | 'box' | 'marginTopPx' | 'marginBottomPx'>): ParagraphBlock[] {
  const out: ParagraphBlock[] = [];
  let pending: InlineRun[][] = [];
  const paragraph = (runs: InlineRun[], tight: boolean): ParagraphBlock => ({
    kind: 'paragraph',
    align: 'left',
    runs,
    ...context,
    ...(tight ? { marginTopPx: GROUP_MARGIN_PX, marginBottomPx: GROUP_MARGIN_PX } : {}),
  });
  const flush = () => {
    const runs = flowed(pending);
    if (runs.length) out.push(paragraph(runs, out.length > 0));
    pending = [];
  };
  for (const item of list.items) {
    if (!item.children.length) {
      pending.push(item.runs);
      continue;
    }
    flush();
    if (textOf(item.runs)) out.push(paragraph(item.runs, out.length > 0));
    for (const child of item.children) out.push(...flatten(child, context).map((block) => ({ ...block, marginTopPx: GROUP_MARGIN_PX, marginBottomPx: GROUP_MARGIN_PX })));
  }
  flush();
  return out;
}

const isShortLinkLine = (block: Block): block is ParagraphBlock => {
  if (block.kind !== 'paragraph') return false;
  const text = textOf(block.runs);
  return !!text && text.length <= SHORT_ITEM_CHARS && block.runs.every((run) => !run.text.trim() || run.href);
};

/** Replaces index-like lists and stacks of one-link lines with text that uses the poster's width. */
export function compactBlocks(blocks: Block[]): Block[] {
  const out: Block[] = [];
  for (let i = 0; i < blocks.length; i++) {
    const block = blocks[i];
    if (block.kind === 'list' && isIndexList(block)) {
      const { background, box, marginTopPx, marginBottomPx } = block;
      out.push(...flatten(block, { ...(background ? { background } : {}), ...(box ? { box } : {}), ...(marginTopPx !== undefined ? { marginTopPx } : {}), ...(marginBottomPx !== undefined ? { marginBottomPx } : {}) }));
      continue;
    }
    if (isShortLinkLine(block)) {
      let end = i;
      while (end + 1 < blocks.length && isShortLinkLine(blocks[end + 1])) end++;
      if (end - i + 1 >= MIN_LINK_LINES) {
        const lines = blocks.slice(i, end + 1) as ParagraphBlock[];
        out.push({ ...block, runs: flowed(lines.map((line) => line.runs)) });
        i = end;
        continue;
      }
    }
    out.push(block);
  }
  return out;
}
