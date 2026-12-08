/** <pre>: preformatted text, its whitespace kept. */
import { defineTag } from '../contract';

export default defineTag({
  tag: 'PRE',
  display: true,
  breaksText: true,
  usesMargins: true,
  extract(el, _ctx, page) {
    const text = (el.textContent ?? '').replace(/\n+$/, '').replace(/^\n/, '');
    if (!text.trim()) return;
    const inner = el.querySelector('code') ?? el;
    page.emit({ kind: 'code', text, style: page.textStyle(inner), ...page.formatting(el) });
  },
});
