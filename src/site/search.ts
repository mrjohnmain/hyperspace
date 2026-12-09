/**
 * Web search, for the podium. Results are read from an ordinary results page, as for any other
 * site, then turned into a site of their own: the top results are its doors, and all of them
 * are posters. Wikipedia answers instead if the search engine won't.
 */
import { config } from '../config';
import { isAdHost } from './adFilter';
import { fetchPage, SiteLoadError } from './loader';
import type { Block, InlineRun, LinkTarget, SiteModel, TextStyle } from './model';
import { proxied } from './proxyUrl';

export interface SearchResult {
  title: string;
  url: string;
  snippet: string;
}

export interface SearchResults {
  source: string;
  results: SearchResult[];
}

const SEARCH_HOST = 'www.bing.com';
const PAID = '.b_ad, .b_adSlug, .b_adlabel, .sb_add, .sb_adTA, [class*="b_ad "], [data-ad]';
const WIKIPEDIA = 'https://en.wikipedia.org';
const MAX_RESULTS = 12;
const MAX_DOORS = 8;

export const searchUrl = (query: string) => `https://${SEARCH_HOST}/search?q=${encodeURIComponent(query)}`;

/** The search in a URL made by searchUrl, or null for any other page. */
export function searchQueryOf(url: string): string | null {
  try {
    const u = new URL(url);
    return u.hostname === SEARCH_HOST && u.pathname === '/search' ? u.searchParams.get('q') : null;
  } catch {
    return null;
  }
}

const isWebUrl = (url: string) => {
  try {
    return ['http:', 'https:'].includes(new URL(url).protocol);
  } catch {
    return false;
  }
};

/** Takes off the tracking the search engine adds to an address. */
function cleaned(url: string): string {
  const parsed = new URL(url);
  if (!parsed.searchParams.has('msockid')) return url;
  parsed.searchParams.delete('msockid');
  return parsed.href;
}

/** Result links go through a click tracker. The real address is inside, in base64. */
export function decodeResultLink(href: string): string | null {
  let url: URL;
  try {
    url = new URL(href);
  } catch {
    return null;
  }
  if (url.hostname !== SEARCH_HOST) return isWebUrl(href) ? cleaned(href) : null;
  // Paid placements go through a click-through of their own.
  if (/^\/(aclk|aclick)\b/i.test(url.pathname)) return null;
  const encoded = url.searchParams.get('u');
  if (!encoded?.startsWith('a1')) return null;
  try {
    const bytes = Uint8Array.from(atob(encoded.slice(2).replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
    const target = new TextDecoder().decode(bytes);
    return isWebUrl(target) ? cleaned(target) : null;
  } catch {
    return null;
  }
}

const clean = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();

export function parseBingResults(html: string): SearchResult[] {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const results: SearchResult[] = [];
  const seen = new Set<string>();
  doc.querySelectorAll('li.b_algo').forEach((item) => {
    // Anything inside or marked as a paid placement.
    if (item.closest(PAID) || item.querySelector(PAID)) return;
    const link = item.querySelector('h2 a');
    const url = decodeResultLink(link?.getAttribute('href') ?? '');
    const title = clean(link?.textContent);
    if (!url || !title || seen.has(url) || isAdHost(url)) return;
    seen.add(url);
    results.push({ title, url, snippet: clean(item.querySelector('.b_caption p, p')?.textContent) });
  });
  return results.slice(0, MAX_RESULTS);
}

export function parseWikipediaResults(body: string): SearchResult[] {
  const data = JSON.parse(body) as { query?: { search?: { title: string; snippet?: string }[] } };
  // The snippets are HTML, so they're read as HTML, and only their text is kept.
  const toText = (html: string) => clean(new DOMParser().parseFromString(html, 'text/html').body.textContent);
  const hits = Array.isArray(data.query?.search) ? data.query.search : [];
  return hits.filter((hit) => typeof hit?.title === 'string' && hit.title).slice(0, MAX_RESULTS).map((hit) => ({
    title: hit.title,
    url: `${WIKIPEDIA}/wiki/${encodeURIComponent(hit.title.replace(/ /g, '_'))}`,
    snippet: toText(typeof hit.snippet === 'string' ? hit.snippet : ''),
  }));
}

/** Runs a search, trying each source in turn. An engine showing a captcha just yields nothing. */
export async function runSearch(query: string, fetchFn: typeof fetch = fetch.bind(globalThis)): Promise<SearchResults> {
  try {
    const page = await fetchPage(searchUrl(query), fetchFn);
    const results = parseBingResults(page.body);
    if (results.length) return { source: 'Bing', results };
  } catch (err) {
    console.warn('Web search failed, trying Wikipedia:', err);
  }
  const api = `${WIKIPEDIA}/w/api.php?action=query&list=search&format=json&srlimit=${MAX_RESULTS}&srsearch=${encodeURIComponent(query)}`;
  const unreachable = new SiteLoadError('The search engines could not be reached');
  let response: Response;
  try {
    response = await fetchFn(proxied(api));
  } catch {
    throw unreachable;
  }
  if (!response.ok) throw unreachable;
  try {
    return { source: 'Wikipedia', results: parseWikipediaResults(await response.text()) };
  } catch {
    // Not the answer asked for: a page about a block, say, rather than JSON.
    throw unreachable;
  }
}

const PALETTE = { background: '#10142b', surface: '#f7f5ee', text: '#1d2238', heading: '#141a35', link: '#1a4fb5', accent: '#d9a441' };
const FONT = 'system-ui, sans-serif';

const NAV = { background: '#2a3358', color: '#eef2ff', fontFamily: FONT, fontWeight: 600 };

/** How the results cabin looks, which needs no results to work out. */
export function searchCabinLook(query: string, detail?: string) {
  return {
    door: {
      title: `Search: ${query}`,
      ...(detail ? { detail } : {}),
      background: NAV.background,
      color: NAV.color,
      font: NAV.fontFamily,
      fontWeight: NAV.fontWeight,
      logoSrc: config().app.logo,
      logoBackground: '#ffffff',
    },
    accent: PALETTE.accent,
    pageBackground: PALETTE.background,
  };
}

/** The results as a site. */
export function searchModel(query: string, { source, results }: SearchResults, url = searchUrl(query)): SiteModel {
  const style = (over: Partial<TextStyle> = {}): TextStyle => ({ color: PALETTE.text, fontFamily: FONT, fontSizePx: 16, fontWeight: 400, italic: false, ...over });
  const run = (text: string, over?: Partial<TextStyle>, href?: string): InlineRun => ({ text, style: style(over), ...(href ? { href } : {}) });
  const title = `Search: ${query}`;
  const summary = `${results.length} ${results.length === 1 ? 'result' : 'results'} from ${source}. The top ones are doors in this room, and every one of them is on the walls.`;
  const blocks: Block[] = [
    { kind: 'heading', level: 1, align: 'left', runs: [run(title, { fontSizePx: 32, fontWeight: 700, color: PALETTE.heading })] },
    { kind: 'paragraph', align: 'left', runs: [run(summary)] },
  ];
  for (const result of results) {
    blocks.push({ kind: 'heading', level: 2, align: 'left', runs: [run(result.title, { fontSizePx: 22, fontWeight: 600, color: PALETTE.link }, result.url)] });
    blocks.push({ kind: 'paragraph', align: 'left', runs: [run(new URL(result.url).hostname.replace(/^www\./, ''), { color: '#3f6b3f', fontSizePx: 14 })] });
    if (result.snippet) blocks.push({ kind: 'paragraph', align: 'left', runs: [run(result.snippet)] });
  }
  const links: LinkTarget[] = results.map((result, index) => ({
    href: result.url,
    label: result.title,
    role: index < MAX_DOORS ? 'nav' : 'standalone',
    ...(result.snippet ? { detail: result.snippet } : {}),
  }));
  return {
    url,
    title,
    description: `${results.length} results from ${source}`,
    logo: { src: config().app.logo, alt: config().app.name, background: '#ffffff' },
    palette: PALETTE,
    style: {
      wall: { color: PALETTE.background },
      nav: NAV,
      radiusPx: 6,
      swatches: [PALETTE.surface, PALETTE.accent],
    },
    fonts: [],
    baseFontPx: 16,
    headingFont: FONT,
    bodyFont: FONT,
    blocks,
    links,
  };
}

/** Loads a results page for the site cache. */
export async function loadSearch(url: string, fetchFn?: typeof fetch): Promise<SiteModel> {
  const query = searchQueryOf(url) ?? '';
  const found = await runSearch(query, fetchFn);
  if (!found.results.length) throw new SiteLoadError(`Nothing found for "${query}"`);
  return searchModel(query, found, url);
}
