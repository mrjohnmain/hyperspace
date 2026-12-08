/** <p>: a paragraph, read as a container so that runs of text inside it become paragraph blocks. */
import { defineTag } from '../contract';
import { readContainer } from '../container';

export default defineTag({
  tag: 'P',
  display: true,
  usesMargins: true,
  extract: readContainer,
});
