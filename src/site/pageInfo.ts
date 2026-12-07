/** A quick look at a page, for labelling a door to it: no styles, images or layout are loaded. */
import { isErrorTitle } from './errorTitle';
import { findLogoElement } from './extract';
import { chooseUsableLogo, logoForCache } from './logoCheck';
import { fetchPage } from './loader';
import { type PageInfo, type PageInfoCache } from './pageInfoCache';
import { proxied } from './proxyUrl';
import { readMeta } from './sanitize';

const TITLE_SEPARATORS = /\s+[-–—|·•:»]\s+/;
const MAX_TITLE = 70;

/** The words that are this page's own, with the site's name taken off either end. */
export function pageTitleFor(title: string | undefined, currentTitle: string): string | undefined {
  const text = title?.replace(/\s+/g, ' ').trim();
  if (!text || isErrorTitle(text) || text === currentTitle) return undefined;
  const current = currentTitle.toLowerCase();
  const parts = text.split(TITLE_SEPARATORS);
  const own = parts.filter((part) => !current.includes(part.toLowerCase()));
  const result = own.length && own.length < parts.length ? own.join(' – ') : text;
  return result.length > MAX_TITLE ? `${result.slice(0, MAX_TITLE - 1).trimEnd()}…` : result;
}

function logoCandidates(doc: Document, base: string, meta: ReturnType<typeof readMeta>): string[] {
  const found: string[] = [];
  const el = findLogoElement(doc);
  const src = el?.tagName.toLowerCase() === 'img' ? el.getAttribute('src') : null;
  if (src) {
    try {
      const abs = new URL(src, base).href;
      if (/^https?:/.test(abs)) found.push(proxied(abs));
    } catch {
      // A malformed address just isn't a candidate.
    }
  }
  // Not the page's sharing image: those are often promotional banners rather than its identity.
  found.push(...meta.icons.map((icon) => icon.src));
  return found;
}

/** Fetches what a door needs to know about a page. Throws if the page can't be read. */
export async function readPageInfo(url: string, fetchFn: typeof fetch = fetch.bind(globalThis)): Promise<PageInfo> {
  const page = await fetchPage(url, fetchFn);
  if (page.ok === false || !/html|xml/i.test(page.contentType)) throw new Error('Not a readable page');
  const doc = new DOMParser().parseFromString(page.body, 'text/html');
  const meta = readMeta(doc, page.finalUrl);
  // A page saying that it's in trouble has nothing to say about itself.
  if (isErrorTitle(meta.title)) throw new Error(meta.title);
  const [first, ...fallbacks] = logoCandidates(doc, page.finalUrl, meta);
  const logo = first ? await chooseUsableLogo({ src: first, alt: '', fallbacks }, '#ffffff') : undefined;
  const logoSrc = logo ? ((await logoForCache(logo.src)) ?? logo.src) : undefined;
  return {
    ...(meta.title ? { title: meta.title } : {}),
    ...(meta.description ? { description: meta.description } : {}),
    ...(logoSrc ? { logoSrc, logoBackground: logo?.background } : {}),
  };
}

/** The cached answer where there is one. Null when a page can't be read. */
export async function pageInfoFor(url: string, cache: PageInfoCache, read: (url: string) => Promise<PageInfo> = readPageInfo): Promise<PageInfo | null> {
  const known = cache.get(url);
  if (known) return known.failed ? null : known;
  try {
    const info = await read(url);
    cache.set(url, info);
    return info;
  } catch {
    cache.markFailed(url);
    return null;
  }
}
