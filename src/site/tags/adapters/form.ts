/**
 * <form>: forms aren't supported, so they're left out along with anything in them. Some
 * frameworks wrap a whole page in one <form>, though, and those have to be read through.
 */
import { defineTag } from '../contract';
import { readContainer } from '../container';

export default defineTag({
  tag: 'FORM',
  display: true,
  omit: (el) => !el.querySelector('main, article, nav, h1'),
  extract: readContainer,
});
