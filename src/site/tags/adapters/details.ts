/**
 * <details>: a question and its answer, as on a page of FAQs. The answer can't be revealed by
 * clicking in a room, so it's shown, set in under the question like a definition.
 */
import type { InlineRun } from '../../model';
import { defineTag } from '../contract';
import { runsOf } from './dl';

export default defineTag({
  tag: 'DETAILS',
  display: true,
  breaksText: true,
  extract(el, ctx, page) {
    const summary = el.querySelector(':scope > summary');
    const term = summary ? runsOf(summary, ctx, page) : [];
    const details: InlineRun[][] = [];
    const loose: InlineRun[] = [];
    const flush = () => {
      const runs = page.tidyRuns(loose.splice(0));
      if (runs.length) details.push(runs);
    };
    el.childNodes.forEach((child) => {
      if (child === summary) return;
      if (child.nodeType === 3) {
        if (child.textContent?.trim()) loose.push({ text: child.textContent, style: page.textStyle(el) });
        return;
      }
      if (child.nodeType !== 1 || page.isHidden(child as Element)) return;
      flush();
      const runs = runsOf(child as Element, ctx, page);
      if (runs.length) details.push(runs);
    });
    flush();
    if (term.length || details.length) page.emit({ kind: 'definitions', entries: [{ term, details }], ...page.formatting(el) });
  },
});
