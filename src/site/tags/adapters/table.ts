/** <table>: a data table on a poster, or for an old-style layout table, just its contents. */
import { toHex } from '../../color';
import type { InlineRun, TableCellStyle } from '../../model';
import { defineTag, type ExtractionContext, type WalkContext } from '../contract';
import { runsOf } from './dl';

function isLayoutTable(el: Element): boolean {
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

/** Reads a row of a layout table as one line where possible, as it visually appears. */
function layoutRow(row: Element, ctx: WalkContext, page: ExtractionContext): void {
  const cells = Array.from(row.children).filter((c) => !page.isHidden(c));
  // Empty divs are only decoration, such as a vote arrow drawn by CSS.
  const hasRealBlock = (cell: Element) =>
    !!cell.querySelector('table, img, ul, ol, pre, h1, h2, h3, h4, h5, h6') ||
    Array.from(cell.querySelectorAll('p, div')).some((block) => block.textContent?.trim());
  if (cells.some(hasRealBlock)) {
    for (const cell of cells) page.walkChildren(cell, ctx);
    return;
  }
  const raw: InlineRun[] = [];
  cells.forEach((cell) => {
    const before = raw.length;
    page.collectRuns(cell, ctx.href, raw);
    if (raw.length > before) raw.push({ text: ' ', style: page.textStyle(cell) });
  });
  page.flushRuns(raw, row, ctx);
}

export default defineTag({
  tag: 'TABLE',
  display: true,
  breaksText: true,
  usesMargins: true,
  extract(el, ctx, page) {
    const rows = Array.from(el.querySelectorAll(':scope > tbody > tr, :scope > thead > tr, :scope > tfoot > tr, :scope > tr')).filter((r) => !page.isHidden(r));
    if (isLayoutTable(el)) {
      for (const row of rows) layoutRow(row, ctx, page);
      return;
    }
    const captionEl = el.querySelector(':scope > caption');
    const caption = captionEl && !page.isHidden(captionEl) ? runsOf(captionEl, ctx, page) : [];
    const out: { header: boolean; cells: InlineRun[][]; cellStyles: TableCellStyle[] }[] = [];
    let ruleColor: string | undefined;
    const tableBackdrop = toHex(page.backgroundOf(el));
    for (const row of rows) {
      const cells: InlineRun[][] = [];
      const cellStyles: TableCellStyle[] = [];
      let header = row.parentElement?.tagName === 'THEAD';
      Array.from(row.children).forEach((cell) => {
        if (page.isHidden(cell)) return;
        if (cell.tagName === 'TH') header = header || row.querySelectorAll('td').length === 0;
        const raw: InlineRun[] = [];
        page.collectRuns(cell, ctx.href, raw);
        const runs = page.tidyRuns(raw);
        page.classifyLinks(runs, ctx);
        cells.push(runs);
        const fill = toHex(page.backgroundOf(cell));
        const align = page.align(cell);
        const rowHeader = cell.tagName === 'TH' && !header;
        cellStyles.push({ ...(fill !== tableBackdrop ? { background: fill } : {}), ...(align !== 'left' ? { align } : {}), ...(rowHeader ? { rowHeader } : {}) });
        ruleColor ??= (page.edgeOf(cell, 'Bottom') ?? page.edgeOf(row, 'Bottom') ?? page.edgeOf(cell, 'Top'))?.color;
      });
      if (cells.some((c) => c.length)) out.push({ header, cells, cellStyles });
    }
    if (out.length) page.emit({ kind: 'table', rows: out, ...(caption.length ? { caption } : {}), ...(ruleColor ? { ruleColor } : {}), ...page.formatting(el) });
    // Captions on their own, with nothing to caption, are still words on the page.
    else if (caption.length) page.emit({ kind: 'paragraph', runs: caption, align: 'left' });
  },
});
