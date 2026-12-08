/** Inline <svg>: a picture, if it's big enough not to be a UI icon. */
import { defineTag } from '../contract';

/** Inline SVGs below this are UI icons. */
const MIN_SVG_PX = 48;

export default defineTag({
  tag: 'SVG',
  display: true,
  breaksText: true,
  extract(el, ctx, page) {
    if (el === page.logo || ctx.inNav) return;
    const r = page.rect(el);
    const widthPx = r?.width ?? (parseInt(el.getAttribute('width') ?? '', 10) || 0);
    const heightPx = r?.height ?? (parseInt(el.getAttribute('height') ?? '', 10) || 0);
    if (widthPx < MIN_SVG_PX || heightPx < MIN_SVG_PX) return;
    page.emit({ kind: 'image', src: page.svgSource(el), alt: el.getAttribute('aria-label') ?? '', widthPx, heightPx, ...(ctx.href ? { href: ctx.href } : {}) });
  },
});
