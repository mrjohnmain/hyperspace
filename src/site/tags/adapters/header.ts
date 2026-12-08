/** <header>: the page's own header holds its navigation and sign-in links. */
import { defineTag } from '../contract';

export default defineTag({
  tag: 'HEADER',
  display: true,
  // A header inside an article or section belongs to that, not to the page.
  extract: (el, ctx, page) => page.walkChildren(el, { ...ctx, inHeader: !el.closest('article, section, main, aside') }),
});
