/** Recognises advertising, which isn't part of what a page has to say. */
import { unproxied } from './proxyUrl';

const AD_WORDS = new Set([
  'ad', 'ads', 'adv', 'advert', 'adverts', 'advertisement', 'advertisements', 'advertising', 'advertorial',
  'adsbygoogle', 'adslot', 'adunit', 'adbox', 'adbanner', 'adcontainer', 'adzone', 'adplaceholder',
  'sponsored', 'dfp', 'doubleclick', 'taboola', 'outbrain', 'googlead',
]);
const AD_HOSTS = /(^|\.)(doubleclick\.net|googlesyndication\.com|googleadservices\.com|adservice\.google\.[a-z.]+|amazon-adsystem\.com|adnxs\.com|taboola\.com|outbrain\.com|criteo\.(com|net)|rubiconproject\.com|pubmatic\.com|openx\.net|adform\.net|moatads\.com|media\.net|smartadserver\.com|yieldmo\.com|advertising\.com|adroll\.com)$/i;
/** The standard sizes that adverts are sold in. */
const AD_SIZES = new Set(['728x90', '970x90', '970x250', '300x250', '336x280', '300x600', '160x600', '120x600', '320x50', '320x100', '468x60', '234x60', '250x250', '200x200']);
const AD_LABEL = /^(advertisement|advertisements|advert|adverts|ad|ads|sponsored|sponsored (content|links?|posts?|stories)|promoted|promoted content|paid (content|partner|post)|ad feedback|skip advert(isement)?)$/i;
/** Containers of real content sometimes carry words like "has-ads". Adverts don't hold this much text. */
const MAX_AD_TEXT = 800;
const NEVER_ADS = new Set(['HTML', 'BODY', 'MAIN', 'ARTICLE']);

/** The words in a class name or id: `ad-slot`, `ad_slot` and `adSlot` all give "ad" and "slot". */
export function wordsOf(value: string): string[] {
  return value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());
}

export function isAdHost(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    return AD_HOSTS.test(new URL(unproxied(url), 'https://local.invalid').hostname);
  } catch {
    return false;
  }
}

export function isAdLabel(text: string): boolean {
  return AD_LABEL.test(text.replace(/\s+/g, ' ').trim());
}

export function isAdElement(el: Element): boolean {
  if (NEVER_ADS.has(el.tagName.toUpperCase())) return false;
  if (el.tagName.toUpperCase() === 'A' && isAdHost(el.getAttribute('href'))) return true;
  if (el.tagName.toUpperCase() === 'IMG' && isAdHost(el.getAttribute('src'))) return true;
  const named = [el.getAttribute('class'), el.getAttribute('id'), el.getAttribute('data-testid'), el.getAttribute('data-component')].filter(Boolean).join(' ');
  const marked = wordsOf(named).some((word) => AD_WORDS.has(word)) || isAdLabel(el.getAttribute('aria-label') ?? '') || el.hasAttribute('data-ad-slot') || el.hasAttribute('data-ad-client') || el.hasAttribute('data-google-query-id');
  return marked && (el.textContent ?? '').length < MAX_AD_TEXT;
}

/** An image in a standard advert size, linking off to another site. */
export function looksLikeBannerAd(widthPx: number, heightPx: number, href: string | undefined, pageUrl: string): boolean {
  if (!href || !AD_SIZES.has(`${Math.round(widthPx)}x${Math.round(heightPx)}`)) return false;
  try {
    return new URL(href).hostname.replace(/^www\./, '') !== new URL(pageUrl).hostname.replace(/^www\./, '');
  } catch {
    return false;
  }
}
