/** <a>: everything inside leads where the link does. */
import { defineTag } from '../contract';

export default defineTag({
  tag: 'A',
  display: true,
  // Skip links are keyboard shortcuts, shown only on focus however they're hidden.
  omit: (el) => !!el.getAttribute('href')?.includes('#') && /^\s*skip\b/i.test(el.textContent ?? ''),
  extract: (el, ctx, page) => page.walkChildren(el, { ...ctx, href: page.linkHref(el) }),
  linkFor: (el, _href, page) => page.linkHref(el),
});
