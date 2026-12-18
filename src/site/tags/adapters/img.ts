/** <img>: a picture, unless it is the logo, a spacer or an advert. */
import { looksLikeBannerAd } from '../../adFilter';
import { defineTag } from '../contract';

/** Below this an image is a spacer or tracking pixel rather than content. */
const MIN_IMAGE_PX = 8;
/** A title this many words long is something said about the picture, not just a name for it. */
const MIN_TITLE_WORDS = 4;

/**
 * Words the page shows on hovering over the picture, as a caption, since nothing can be hovered
 * over on a wall: xkcd's jokes are in them. Only a real sentence, not the alt text again.
 */
function hoverText(img: HTMLImageElement): string | null {
  const title = (img.getAttribute('title') ?? '').replace(/\s+/g, ' ').trim();
  const alt = (img.getAttribute('alt') ?? '').replace(/\s+/g, ' ').trim();
  if (!title || title.toLowerCase() === alt.toLowerCase()) return null;
  return title.split(' ').length >= MIN_TITLE_WORDS ? title : null;
}

export default defineTag({
  tag: 'IMG',
  display: true,
  breaksText: true,
  extract(el, ctx, page) {
    const img = el as HTMLImageElement;
    if (img === page.logo) return;
    const src = page.imageSource(img);
    if (!src) return;
    const r = page.rect(img);
    const natural = { width: img.naturalWidth || 0, height: img.naturalHeight || 0 };
    const attr = { width: parseInt(img.getAttribute('width') ?? '', 10) || 0, height: parseInt(img.getAttribute('height') ?? '', 10) || 0 };
    // Laid out at zero size despite having loaded: hidden by the page.
    if (r && r.width === 0 && natural.width > 0) return;
    const widthPx = r?.width || natural.width || attr.width;
    const css = page.css(img);
    // A page can squash a picture. Its own shape is what fits it into a frame.
    const heightPx = css.objectFit !== 'cover' && natural.width && natural.height && widthPx ? (widthPx * natural.height) / natural.width : r?.height || natural.height || attr.height;
    if ((widthPx && widthPx < MIN_IMAGE_PX) || (heightPx && heightPx < MIN_IMAGE_PX)) return;
    const href = ctx.href;
    // By its size on the page, as adverts are sold, whatever shape the image itself is.
    if (looksLikeBannerAd(widthPx, r?.height || attr.height || heightPx, href, page.pageUrl)) return;
    if (href) {
      const anchor = el.closest('a[href]');
      const semantics = anchor ? page.linkSemantics?.(anchor) ?? {} : {};
      page.registerLink(href, img.getAttribute('alt') ?? '', ctx.inNav || (ctx.inHeader && page.headerIsNav) ? 'nav' : 'standalone', src, undefined, semantics.group, semantics.current);
    }
    if (ctx.inNav) return;
    const radiusPx = parseFloat(css.borderTopLeftRadius);
    const said = hoverText(img);
    page.emit({
      kind: 'image',
      src,
      alt: img.getAttribute('alt') ?? '',
      widthPx,
      heightPx,
      ...(natural.width ? { naturalWidthPx: natural.width, naturalHeightPx: natural.height } : {}),
      ...(href ? { href } : {}),
      ...(radiusPx ? { radiusPx } : {}),
      ...(css.objectFit === 'cover' ? { cover: true } : {}),
      // A <figure>'s own caption takes its place, if it has one.
      ...(said ? { caption: [{ text: said, style: page.textStyle(img.parentElement ?? img) }] } : {}),
    });
  },
});
