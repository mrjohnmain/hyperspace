/** <h1> to <h6>. */
import type { InlineRun } from '../../model';
import { defineTag, type TagAdapter } from '../contract';

function heading(level: 1 | 2 | 3 | 4 | 5 | 6): TagAdapter {
  return defineTag({
    tag: `H${level}`,
    display: true,
    breaksText: true,
    usesMargins: true,
    extract(el, ctx, page) {
      const raw: InlineRun[] = [];
      const inner = el.querySelector('a[href]');
      page.collectRuns(el, ctx.href, raw);
      const runs = page.tidyRuns(raw);
      // A heading that is only a logo image (<h1><a><img></a></h1>) is handled as an image.
      el.querySelectorAll('img, svg').forEach((media) => page.walk(media, { ...ctx, href: inner ? page.linkHref(inner) : ctx.href }));
      if (!runs.length) return;
      page.classifyLinks(runs, ctx);
      if (ctx.inNav) return;
      page.emit({ kind: 'heading', level, runs, align: page.align(el), ...page.formatting(el) });
    },
  });
}

export default [heading(1), heading(2), heading(3), heading(4), heading(5), heading(6)];
