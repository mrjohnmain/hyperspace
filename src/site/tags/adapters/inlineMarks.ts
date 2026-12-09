/** Inline marks whose meaning would be lost as plain text: raised and lowered text, quotations, keys. */
import type { InlineRun, TextStyle } from '../../model';
import { defineTag, type ExtractionContext, type TagAdapter } from '../contract';

function restyled(el: Element, href: string | undefined, page: ExtractionContext, change: Partial<TextStyle>): InlineRun[] {
  const runs: InlineRun[] = [];
  page.collectRuns(el, href, runs);
  return runs.map((run) => ({ ...run, style: { ...run.style, ...change } }));
}

const sup: TagAdapter = defineTag({
  tag: 'SUP',
  display: true,
  extract: () => {},
  inlineRuns: (el, href, page) => restyled(el, href, page, { baseline: 'super' }),
});

const sub: TagAdapter = defineTag({
  tag: 'SUB',
  display: true,
  extract: () => {},
  inlineRuns: (el, href, page) => restyled(el, href, page, { baseline: 'sub' }),
});

/** A browser adds its quotation marks with CSS, which isn't read, so they're put back. */
const q: TagAdapter = defineTag({
  tag: 'Q',
  display: true,
  extract: () => {},
  inlineRuns: (el, href, page) => {
    const runs: InlineRun[] = [];
    page.collectRuns(el, href, runs);
    if (!runs.length) return runs;
    const nested = !!el.parentElement?.closest('q');
    const [open, close] = nested ? ['‘', '’'] : ['“', '”'];
    return [{ ...runs[0], text: open }, ...runs, { ...runs[runs.length - 1], text: close }];
  },
});

const kbd: TagAdapter = defineTag({
  tag: 'KBD',
  display: true,
  extract: () => {},
  inlineRuns: (el, href, page) => restyled(el, href, page, { keycap: true }),
});

export default [sup, sub, q, kbd];
