/** How an element is read when nothing more particular is known about its tag. */
import { defineTag, type ExtractionContext, type WalkContext } from './contract';

/** Reads an element as a container: its background picture, if any, then its contents. */
export function readContainer(el: Element, ctx: WalkContext, page: ExtractionContext): void {
  page.backgroundImage(el, ctx);
  page.walkChildren(el, ctx);
}

/** Stands in for every tag without an adapter of its own. It isn't registered under any tag. */
export const containerAdapter = defineTag({
  tag: '*',
  display: true,
  extract: readContainer,
});
