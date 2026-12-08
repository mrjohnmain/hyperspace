/** <blockquote>: one line per paragraph inside it. */
import type { InlineRun } from '../../model';
import { defineTag } from '../contract';

export default defineTag({
  tag: 'BLOCKQUOTE',
  display: true,
  breaksText: true,
  usesMargins: true,
  extract(el, ctx, page) {
    const raw: InlineRun[] = [];
    const parts = el.querySelectorAll(':scope > p, :scope > div, :scope > footer');
    if (parts.length) {
      parts.forEach((part, i) => {
        if (i > 0) raw.push({ text: '\n', style: page.textStyle(el) });
        page.collectRuns(part, ctx.href, raw);
      });
    } else {
      page.collectRuns(el, ctx.href, raw);
    }
    const runs = page.tidyRuns(raw);
    if (!runs.length) return;
    page.classifyLinks(runs, ctx);
    page.emit({ kind: 'quote', runs, align: page.align(el), ...page.formatting(el) });
  },
});
