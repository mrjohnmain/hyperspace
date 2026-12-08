/** <picture>: a set of sources around an <img>, which is what's read. */
import { defineTag } from '../contract';
import { readContainer } from '../container';

export default defineTag({
  tag: 'PICTURE',
  display: true,
  breaksText: true,
  extract: readContainer,
});
