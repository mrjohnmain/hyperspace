/** <figure>: a picture with its caption, read in order. */
import { defineTag } from '../contract';
import { readContainer } from '../container';

export default defineTag({
  tag: 'FIGURE',
  display: true,
  breaksText: true,
  extract: readContainer,
});
