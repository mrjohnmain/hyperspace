/** <figure>: a picture with its caption, which is kept with it, beneath it. */
import { defineTag } from '../contract';
import { readContainer } from '../container';
import { runsOf } from './dl';

export default defineTag({
  tag: 'FIGURE',
  display: true,
  breaksText: true,
  extract(el, ctx, page) {
    const captionEl = el.querySelector(':scope > figcaption');
    // The caption is read separately (its own adapter leaves it out of the walk), then attached.
    const blocks = page.capture(() => readContainer(el, ctx, page));
    // Hidden by the page, that is: the figcaption's own adapter leaves it out of the walk, which isn't the same.
    const shown = (node: Element) => !node.hasAttribute('hidden') && page.css(node).display !== 'none' && page.css(node).visibility !== 'hidden';
    const caption = captionEl && shown(captionEl) ? runsOf(captionEl, ctx, page) : [];
    const pictures = blocks.filter((block) => block.kind === 'image');
    const last = pictures[pictures.length - 1];
    if (last && last.kind === 'image' && caption.length) last.caption = caption;
    blocks.forEach((block) => page.emit(block));
    // A figure of something else, such as code or a quotation, keeps its caption as words after it.
    if (!last && caption.length) page.emit({ kind: 'paragraph', runs: caption, align: page.align(captionEl as Element), ...page.formatting(captionEl as Element) });
  },
});
