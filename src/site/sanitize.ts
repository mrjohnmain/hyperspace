/**
 * Turns untrusted site HTML into a script-free document whose every resource goes through
 * the proxy, ready to be laid out in a sandboxed iframe.
 */
import { flattenCss, parseFontFaces, rewriteCssUrls, type RawFontFace, type TextFetcher } from './css';
import { proxied } from './proxyUrl';

export interface IconCandidate {
  src: string;
  sizePx: number;
}

export interface PageMeta {
  title: string;
  description?: string;
  siteName?: string;
  themeColor?: string;
  ogImage?: string;
  icons: IconCandidate[];
}

export interface PreparedDocument {
  srcdoc: string;
  meta: PageMeta;
  baseUrl: string;
  faces: RawFontFace[];
}

const REMOVED =
  'script, iframe, frame, frameset, object, embed, applet, base, portal, audio, track, ' +
  'meta[http-equiv="refresh" i], meta[http-equiv="content-security-policy" i]';
const LAZY_ATTRS = ['data-src', 'data-lazy-src', 'data-original', 'data-lazy'];
const LAZY_SRCSET_ATTRS = ['data-srcset', 'data-lazy-srcset'];

const IFRAME_CSP = "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; font-src 'self' data:";

function absolute(url: string | null | undefined, base: string): string | null {
  if (!url) return null;
  try {
    return new URL(url.trim(), base).href;
  } catch {
    return null;
  }
}

function rewriteSrcset(srcset: string, base: string): string {
  return srcset
    .split(/,\s+|,(?=[^\s,]+\s+\d)/)
    .map((entry) => {
      const [url, ...descriptor] = entry.trim().split(/\s+/);
      if (!url) return '';
      if (url.startsWith('data:')) return entry.trim();
      const abs = absolute(url, base);
      return abs ? [proxied(abs), ...descriptor].join(' ') : '';
    })
    .filter(Boolean)
    .join(', ');
}

/** True for tiny inline placeholders used by lazy-loaders. */
function isPlaceholder(src: string | null): boolean {
  return !src || (src.startsWith('data:') && src.length < 200);
}

export function readMeta(doc: Document, base: string): PageMeta {
  const content = (selector: string) => doc.querySelector(selector)?.getAttribute('content')?.trim() || undefined;
  const icons: IconCandidate[] = [];
  doc.querySelectorAll('link[rel~="icon" i], link[rel="apple-touch-icon" i], link[rel="apple-touch-icon-precomposed" i]').forEach((link) => {
    const abs = absolute(link.getAttribute('href'), base);
    // `href="data:,"` is the conventional way of declaring that there is no icon.
    if (!abs || abs === 'data:,') return;
    const declared = parseInt(link.getAttribute('sizes') ?? '', 10);
    const isTouch = /apple/i.test(link.getAttribute('rel') ?? '');
    icons.push({ src: proxied(abs), sizePx: declared || (/\.svg(\W|$)/i.test(abs) ? 512 : isTouch ? 180 : 32) });
  });
  if (!icons.length) {
    const fallback = absolute('/favicon.ico', base);
    if (fallback) icons.push({ src: proxied(fallback), sizePx: 16 });
  }
  icons.sort((a, b) => b.sizePx - a.sizePx);
  const og = absolute(content('meta[property="og:image"]'), base);
  return {
    title: doc.querySelector('head > title, title')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    description: content('meta[name="description"]') ?? content('meta[property="og:description"]'),
    siteName: content('meta[property="og:site_name"]'),
    themeColor: content('meta[name="theme-color"]'),
    ogImage: og ? proxied(og) : undefined,
    icons,
  };
}

/** Prepares `html` from `pageUrl`. `fetchText` fetches a remote stylesheet by its absolute URL. */
export async function prepareDocument(html: string, pageUrl: string, fetchText: TextFetcher): Promise<PreparedDocument> {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const baseUrl = absolute(doc.querySelector('base[href]')?.getAttribute('href'), pageUrl) ?? pageUrl;
  const meta = readMeta(doc, baseUrl);

  doc.querySelectorAll(REMOVED).forEach((el) => el.remove());

  // Without scripts these would be the only copy of the content, so unwrap them.
  doc.querySelectorAll('noscript').forEach((el) => {
    const inner = new DOMParser().parseFromString(el.innerHTML || el.textContent || '', 'text/html');
    el.replaceWith(...Array.from(inner.body.childNodes).map((n) => doc.importNode(n, true)));
  });
  doc.querySelectorAll(REMOVED).forEach((el) => el.remove());

  doc.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      if (attr.name.toLowerCase().startsWith('on')) el.removeAttribute(attr.name);
    }
  });

  doc.querySelectorAll('[style]').forEach((el) => {
    el.setAttribute('style', rewriteCssUrls(el.getAttribute('style') ?? '', baseUrl, proxied));
  });
  doc.querySelectorAll('a[href]').forEach((a) => {
    const raw = a.getAttribute('href') ?? '';
    if (raw.startsWith('#')) {
      a.setAttribute('href', pageUrl.split('#')[0] + raw);
      return;
    }
    const abs = absolute(raw, baseUrl);
    if (abs) a.setAttribute('href', abs);
    else a.removeAttribute('href');
  });
  doc.querySelectorAll('img').forEach((img) => {
    const lazy = LAZY_ATTRS.map((a) => img.getAttribute(a)).find(Boolean);
    const lazySet = LAZY_SRCSET_ATTRS.map((a) => img.getAttribute(a)).find(Boolean);
    const src = isPlaceholder(img.getAttribute('src')) && lazy ? lazy : img.getAttribute('src');
    const srcset = lazySet ?? img.getAttribute('srcset');
    img.removeAttribute('loading');
    img.removeAttribute('crossorigin');
    if (src?.startsWith('data:')) img.setAttribute('src', src);
    else {
      const abs = absolute(src, baseUrl);
      if (abs) img.setAttribute('src', proxied(abs));
      else img.removeAttribute('src');
    }
    if (srcset) img.setAttribute('srcset', rewriteSrcset(srcset, baseUrl));
  });
  doc.querySelectorAll('source[srcset]').forEach((source) => {
    source.setAttribute('srcset', rewriteSrcset(source.getAttribute('srcset') ?? '', baseUrl));
  });
  doc.querySelectorAll('video').forEach((video) => {
    const poster = absolute(video.getAttribute('poster'), baseUrl);
    if (!poster) return video.remove();
    const img = doc.createElement('img');
    img.setAttribute('src', proxied(poster));
    img.setAttribute('alt', video.getAttribute('aria-label') ?? '');
    video.replaceWith(img);
  });

  const faces: RawFontFace[] = [];
  const styleJobs: Promise<void>[] = [];
  doc.querySelectorAll('style').forEach((style) => {
    styleJobs.push(
      flattenCss(style.textContent ?? '', baseUrl, fetchText, proxied).then((css) => {
        style.textContent = css;
      }),
    );
  });
  doc.querySelectorAll('link').forEach((link) => {
    const isSheet = /(^|\s)stylesheet(\s|$)/i.test(link.getAttribute('rel') ?? '');
    const media = link.getAttribute('media');
    const target = absolute(link.getAttribute('href'), baseUrl);
    if (!isSheet || !target || media === 'print' || /alternate/i.test(link.getAttribute('rel') ?? '')) {
      link.remove();
      return;
    }
    const style = doc.createElement('style');
    if (media) style.setAttribute('media', media);
    link.replaceWith(style);
    styleJobs.push(
      fetchText(target)
        .then((css) => flattenCss(css, target, fetchText, proxied))
        .then((css) => {
          style.textContent = css;
        })
        .catch(() => style.remove()),
    );
  });
  await Promise.all(styleJobs);
  doc.querySelectorAll('style').forEach((style) => faces.push(...parseFontFaces(style.textContent ?? '')));

  const csp = doc.createElement('meta');
  csp.setAttribute('http-equiv', 'Content-Security-Policy');
  csp.setAttribute('content', IFRAME_CSP);
  doc.head.prepend(csp);

  return { srcdoc: `<!doctype html>${doc.documentElement.outerHTML}`, meta, baseUrl, faces };
}
