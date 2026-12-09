/** <figcaption>: read by its <figure>, which keeps it with the picture. */
import { defineTag } from '../contract';
import { readContainer } from '../container';

export default defineTag({
  tag: 'FIGCAPTION',
  display: true,
  // Left out of the figure's own walk: the figure reads it and attaches it.
  omit: (el) => el.parentElement?.tagName === 'FIGURE',
  extract: readContainer,
});
