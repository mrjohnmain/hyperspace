/**
 * Reading RSS and Atom feeds, for the cabins each feed's recent items become.
 *
 * The parser is a small tokenizer rather than a full XML library: feeds only need elements,
 * attributes, text and CDATA, and a forgiving reader copes with the slightly broken feeds found in
 * the wild better than a strict one. It never expands entities a document declares itself, so a
 * feed can't blow up into gigabytes, and it never fetches anything a document points to.
 *
 * Understood: RSS 2.0 (and 0.9x), RSS 1.0 (RDF) and Atom 1.0.
 */
import { guardedFetch, ProxyError, type FetchResult, type ProxyOptions } from './proxy';

export interface FeedItem {
  title: string;
  url: string;
  /** ISO 8601, when the feed says. */
  published?: string;
}

export interface ParsedFeed {
  title: string;
  siteUrl: string;
  items: FeedItem[];
}

export const MAX_ITEMS = 12;
const MAX_TITLE = 300;

interface XmlElement {
  /** Lowercased, with any namespace prefix, such as 'dc:date'. */
  name: string;
  /** The name without its prefix. */
  local: string;
  attrs: Record<string, string>;
  children: XmlNode[];
}
type XmlNode = XmlElement | { text: string };

const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
/** The HTML entities feeds use most, for text that's HTML inside XML. */
const HTML_ENTITIES: Record<string, string> = {
  ...XML_ENTITIES,
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  bull: '•',
  middot: '·',
  copy: '©',
  reg: '®',
  trade: '™',
  euro: '€',
  pound: '£',
  deg: '°',
  times: '×',
  eacute: 'é',
  egrave: 'è',
  aacute: 'á',
  agrave: 'à',
  oacute: 'ó',
  uacute: 'ú',
  iacute: 'í',
  ntilde: 'ñ',
  ccedil: 'ç',
  uuml: 'ü',
  ouml: 'ö',
  auml: 'ä',
  szlig: 'ß',
};

function codePoint(n: number): string {
  if (!Number.isFinite(n) || n <= 0 || n > 0x10ffff || (n >= 0xd800 && n <= 0xdfff)) return '�';
  return String.fromCodePoint(n);
}

export function decodeEntities(text: string, table: Record<string, string> = XML_ENTITIES): string {
  return text.replace(/&(#[xX][0-9a-fA-F]{1,8}|#[0-9]{1,9}|[a-zA-Z][a-zA-Z0-9]{0,31});/g, (whole, ref: string) => {
    if (ref[0] === '#') return codePoint(ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10));
    return table[ref] ?? table[ref.toLowerCase()] ?? whole;
  });
}

const ATTR = /([^\s=/>]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

function parseAttrs(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const match of source.matchAll(ATTR)) {
    const name = match[1].toLowerCase();
    if (!(name in attrs)) attrs[name] = decodeEntities(match[2] ?? match[3] ?? match[4] ?? '');
  }
  return attrs;
}

const TOKEN = /<!\[CDATA\[([\s\S]*?)(?:\]\]>|$)|<!--[\s\S]*?(?:-->|$)|<\?[\s\S]*?(?:\?>|$)|<!(?:[^>[]|\[[^\]]*\])*>|<\/\s*([^\s>]+)\s*>|<([A-Za-z_][^\s/>]*)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)|</g;

/** A forgiving parse into a tree. Unclosed elements are closed by their parent's end; stray ends are ignored. */
export function parseXml(source: string): XmlElement {
  const root: XmlElement = { name: '#document', local: '#document', attrs: {}, children: [] };
  const stack: XmlElement[] = [root];
  const top = () => stack[stack.length - 1];
  for (const match of source.matchAll(TOKEN)) {
    const [whole, cdata, end, start, attrs, selfClosing, text] = match;
    if (cdata !== undefined) top().children.push({ text: cdata });
    else if (text !== undefined) top().children.push({ text: decodeEntities(text) });
    else if (whole === '<') top().children.push({ text: '<' });
    else if (end !== undefined) {
      const name = end.toLowerCase();
      const at = stack.findLastIndex((element) => element.name === name);
      if (at > 0) stack.length = at;
    } else if (start !== undefined) {
      const name = start.toLowerCase();
      const local = name.slice(name.indexOf(':') + 1);
      // An item or entry never holds another: one opening while one is open means the last wasn't closed.
      if (local === 'item' || local === 'entry') {
        const open = stack.findLastIndex((element) => element.name === name);
        if (open > 0) stack.length = open;
      }
      const element: XmlElement = { name, local, attrs: parseAttrs(attrs ?? ''), children: [] };
      top().children.push(element);
      if (!selfClosing) stack.push(element);
    }
    // Comments, processing instructions and DOCTYPEs are skipped: their entities are never expanded.
  }
  return root;
}

const elements = (node: XmlElement) => node.children.filter((child): child is XmlElement => 'name' in child);
const child = (node: XmlElement, ...names: string[]) => {
  for (const name of names) {
    const found = elements(node).find((element) => element.name === name || (!name.includes(':') && element.local === name && !element.name.includes(':')));
    if (found) return found;
  }
  return undefined;
};
const children = (node: XmlElement, name: string) => elements(node).filter((element) => element.local === name);

/** All the text inside, CDATA included, as written. */
function rawText(node: XmlElement): string {
  return node.children.map((c) => ('text' in c ? c.text : rawText(c))).join('');
}

/** Readable text: HTML tags taken out, entities decoded, whitespace tidied, length capped. */
export function plainText(raw: string, isHtml = true): string {
  let text = raw;
  if (isHtml) {
    text = text
      .replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<\/?[a-zA-Z][^>]*>/g, ' ');
    text = decodeEntities(text, HTML_ENTITIES);
  }
  text = text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').replace(/\s+/g, ' ').trim();
  return text.length > MAX_TITLE ? `${text.slice(0, MAX_TITLE - 1)}…` : text;
}

/** An element's text. Atom says whether it's HTML; elsewhere it's taken to be, as RSS titles often are. */
function textOf(node: XmlElement | undefined): string {
  if (!node) return '';
  const type = (node.attrs.type ?? '').toLowerCase();
  if (type === 'xhtml') return plainText(serialize(node), true);
  return plainText(rawText(node), type !== 'text');
}

/** Atom's xhtml content arrives as elements: put back as markup, to be stripped like HTML. */
function serialize(node: XmlElement): string {
  return node.children.map((c) => ('text' in c ? c.text : `<${c.name}>${serialize(c)}</${c.name}>`)).join('');
}

/** An absolute http(s) address, or null. */
function webUrl(raw: string | undefined, base: string): string | null {
  const value = (raw ?? '').trim();
  if (!value) return null;
  try {
    const url = new URL(value, base);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username || url.password) return null;
    return url.href;
  } catch {
    return null;
  }
}

function dateOf(...nodes: (XmlElement | undefined)[]): number | undefined {
  for (const node of nodes) {
    if (!node) continue;
    const text = rawText(node).trim();
    if (!text) continue;
    let time = Date.parse(text);
    // RFC 822 with a named zone JavaScript doesn't know, such as 'CEST': try it without.
    if (Number.isNaN(time)) time = Date.parse(text.replace(/\s+[A-Z]{3,5}$/, ' GMT'));
    if (!Number.isNaN(time)) return time;
  }
  return undefined;
}

/** Atom's link for a page: rel="alternate" (or none), preferring HTML. */
function atomLink(node: XmlElement, base: string): string | null {
  const links = children(node, 'link').filter((link) => link.attrs.href);
  const alternates = links.filter((link) => !link.attrs.rel || link.attrs.rel.toLowerCase() === 'alternate');
  const preferred = alternates.find((link) => /html/i.test(link.attrs.type ?? '')) ?? alternates[0];
  return webUrl(preferred?.attrs.href, base);
}

interface RawItem {
  title: string;
  url: string;
  time?: number;
  order: number;
}

function rssItem(item: XmlElement, base: string, order: number): RawItem | null {
  const guid = child(item, 'guid');
  const permalink = guid && (guid.attrs.ispermalink ?? 'true').toLowerCase() !== 'false' ? rawText(guid) : undefined;
  const linkText = child(item, 'link') ? rawText(child(item, 'link')!) : undefined;
  const url = webUrl(linkText, base) ?? atomLink(item, base) ?? webUrl(permalink, base) ?? webUrl(item.attrs['rdf:about'], base);
  if (!url) return null;
  const title = textOf(child(item, 'title')) || textOf(child(item, 'description')) || new URL(url).hostname;
  const time = dateOf(child(item, 'pubdate'), child(item, 'dc:date'), child(item, 'published'), child(item, 'updated'));
  return { title, url, time, order };
}

function atomEntry(entry: XmlElement, base: string, order: number): RawItem | null {
  const url = atomLink(entry, base);
  if (!url) return null;
  const title = textOf(child(entry, 'title')) || textOf(child(entry, 'summary')) || new URL(url).hostname;
  const time = dateOf(child(entry, 'published'), child(entry, 'updated'), child(entry, 'issued'), child(entry, 'modified'));
  return { title, url, time, order };
}

/** Newest first; items without a date keep their place in the feed, after dated ones. Each address once. */
function newestFirst(items: (RawItem | null)[]): FeedItem[] {
  const seen = new Set<string>();
  const unique = items.filter((item): item is RawItem => !!item && !seen.has(item.url) && !!seen.add(item.url));
  unique.sort((a, b) => {
    if (a.time !== undefined && b.time !== undefined) return b.time - a.time || a.order - b.order;
    if (a.time !== undefined) return -1;
    if (b.time !== undefined) return 1;
    return a.order - b.order;
  });
  return unique.slice(0, MAX_ITEMS).map(({ title, url, time }) => ({ title, url, ...(time !== undefined ? { published: new Date(time).toISOString() } : {}) }));
}

/** Reads a feed. Null when the document isn't RSS or Atom at all. Relative links are taken from `feedUrl`. */
export function parseFeed(xml: string, feedUrl: string): ParsedFeed | null {
  const document = parseXml(xml.replace(/^﻿/, ''));
  const root = elements(document)[0];
  if (!root) return null;
  const fallbackSite = new URL(feedUrl).origin + '/';
  const hostname = new URL(feedUrl).hostname;
  // xml:base on the root is the base its links are relative to, when it says.
  const base = webUrl(root.attrs['xml:base'], feedUrl) ?? feedUrl;

  if (root.local === 'rss') {
    const channel = child(root, 'channel');
    if (!channel) return null;
    return {
      title: textOf(child(channel, 'title')) || hostname,
      siteUrl: webUrl(child(channel, 'link') ? rawText(child(channel, 'link')!) : undefined, base) ?? atomLink(channel, base) ?? fallbackSite,
      items: newestFirst(children(channel, 'item').map((item, i) => rssItem(item, base, i))),
    };
  }
  if (root.local === 'rdf') {
    const channel = child(root, 'channel');
    // RSS 1.0 puts items beside the channel; some put them inside.
    const items = [...children(root, 'item'), ...(channel ? children(channel, 'item') : [])];
    if (!channel && !items.length) return null;
    return {
      title: (channel && textOf(child(channel, 'title'))) || hostname,
      siteUrl: (channel && webUrl(child(channel, 'link') ? rawText(child(channel, 'link')!) : undefined, base)) || fallbackSite,
      items: newestFirst(items.map((item, i) => rssItem(item, base, i))),
    };
  }
  if (root.local === 'feed') {
    return {
      title: textOf(child(root, 'title')) || hostname,
      siteUrl: atomLink(root, base) ?? fallbackSite,
      items: newestFirst(children(root, 'entry').map((entry, i) => atomEntry(entry, webUrl(entry.attrs['xml:base'], base) ?? base, i))),
    };
  }
  return null;
}

/** The text of a response, in the encoding it says it's in. */
export function decodeBody(body: Buffer, contentType: string): string {
  const head = body.subarray(0, 200).toString('latin1');
  const label = /charset\s*=\s*["']?([\w.:-]+)/i.exec(contentType)?.[1] ?? /<\?xml[^>]*encoding\s*=\s*["']([\w.:-]+)/i.exec(head)?.[1] ?? 'utf-8';
  try {
    return new TextDecoder(label).decode(body);
  } catch {
    return new TextDecoder('utf-8').decode(body);
  }
}

export class FeedError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface FeedReaderOptions {
  proxy?: ProxyOptions;
  /** How long a feed is kept before it's fetched again. */
  ttlMs?: number;
  maxEntries?: number;
  now?: () => number;
  fetchFn?: (url: string, options: ProxyOptions) => Promise<FetchResult>;
}

/** Feeds, fetched under the proxy's SSRF rules with tighter limits, and kept a while in memory. */
export class FeedReader {
  private readonly cache = new Map<string, { at: number; feed: ParsedFeed }>();
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly now: () => number;
  private readonly fetchFn: (url: string, options: ProxyOptions) => Promise<FetchResult>;

  constructor(private readonly options: FeedReaderOptions = {}) {
    this.ttlMs = options.ttlMs ?? 15 * 60_000;
    this.maxEntries = options.maxEntries ?? 500;
    this.now = options.now ?? Date.now;
    this.fetchFn = options.fetchFn ?? guardedFetch;
  }

  /** The address as the cache knows it. Throws a 400 for one that isn't a web address. */
  static normalize(raw: string): string {
    if (raw.length > 2048) throw new FeedError(400, 'That address is too long');
    let url: URL;
    try {
      url = new URL(raw.trim());
    } catch {
      throw new FeedError(400, 'That isn\'t a web address');
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new FeedError(400, 'Feeds must be http or https addresses');
    url.hash = '';
    return url.href;
  }

  /** A fresh copy from the cache, if there is one. */
  cached(url: string): ParsedFeed | null {
    const entry = this.cache.get(url);
    if (!entry) return null;
    if (this.now() - entry.at > this.ttlMs) {
      this.cache.delete(url);
      return null;
    }
    return entry.feed;
  }

  /** Fetches and reads a feed (`url` normalized). Throws FeedError with the status to answer with. Returns the bytes fetched too. */
  async fetch(url: string): Promise<{ feed: ParsedFeed; bytes: number }> {
    let result: FetchResult;
    try {
      result = await this.fetchFn(url, { maxBytes: 2 * 1024 * 1024, timeoutMs: 10_000, deadlineMs: 20_000, maxRedirects: 5, ...this.options.proxy });
    } catch (err) {
      if (err instanceof ProxyError) {
        if (err.status === 413) throw new FeedError(422, 'That feed is too big');
        throw new FeedError(err.status === 400 || err.status === 403 ? err.status : 502, `Couldn't fetch the feed: ${err.message}`);
      }
      throw new FeedError(502, 'Couldn\'t fetch the feed');
    }
    if (result.status < 200 || result.status >= 300) throw new FeedError(502, `The feed's site answered ${result.status}`);
    const feed = parseFeed(decodeBody(result.body, result.contentType), result.finalUrl);
    if (!feed) throw new FeedError(422, 'That address isn\'t an RSS or Atom feed');
    if (this.cache.size >= this.maxEntries) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.delete(url);
    this.cache.set(url, { at: this.now(), feed });
    return { feed, bytes: result.body.length };
  }
}
