/** <br>: a line break in running text. */
import { defineTag } from '../contract';

export default defineTag({
  tag: 'BR',
  display: true,
  // Only ever met within a line, which inlineRuns covers.
  extract: () => {},
  inlineRuns: (el, href, page) => [{ text: '\n', style: page.textStyle(el.parentElement as Element), ...(href ? { href } : {}) }],
});
