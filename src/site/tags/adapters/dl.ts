/** <dl>: terms and what they mean, as a glossary, each definition set in under its term. */
import type { DefinitionsBlock, InlineRun } from '../../model';
import { defineTag, type ExtractionContext, type WalkContext } from '../contract';

/** The runs of an element's text, tidied, with its links noted. */
export function runsOf(el: Element, ctx: WalkContext, page: ExtractionContext): InlineRun[] {
  const raw: InlineRun[] = [];
  page.collectRuns(el, ctx.href, raw);
  const runs = page.tidyRuns(raw);
  page.classifyLinks(runs, ctx);
  return runs;
}

export default defineTag({
  tag: 'DL',
  display: true,
  breaksText: true,
  usesMargins: true,
  extract(el, ctx, page) {
    const entries: DefinitionsBlock['entries'] = [];
    // Pairs can be wrapped in a <div> each, which HTML allows.
    for (const part of Array.from(el.querySelectorAll(':scope > dt, :scope > dd, :scope > div > dt, :scope > div > dd'))) {
      if (page.isHidden(part)) continue;
      const runs = runsOf(part, ctx, page);
      if (!runs.length) continue;
      if (part.tagName === 'DT') entries.push({ term: runs, details: [] });
      else if (entries.length) entries[entries.length - 1].details.push(runs);
      // A definition with no term before it stands on its own.
      else entries.push({ term: [], details: [runs] });
    }
    if (entries.length) page.emit({ kind: 'definitions', entries, ...page.formatting(el) });
  },
});
