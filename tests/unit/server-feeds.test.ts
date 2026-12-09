import { describe, expect, it } from 'vitest';
import { decodeBody, decodeEntities, FeedError, FeedReader, MAX_ITEMS, parseFeed, plainText } from '../../server/feeds';
import { ProxyError, type FetchResult } from '../../server/proxy';

const FEED_URL = 'https://news.example/blog/feed.xml';

const RSS2 = `<?xml version="1.0" encoding="UTF-8"?>
<!-- a comment with <item> in it -->
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>Tom &amp; Jerry&#8217;s <![CDATA[<b>Blog</b>]]></title>
    <link>/blog/</link>
    <atom:link href="https://news.example/blog/feed.xml" rel="self" type="application/rss+xml"/>
    <item>
      <title>Older post</title>
      <link>https://news.example/blog/older</link>
      <pubDate>Mon, 01 Jan 2024 10:00:00 GMT</pubDate>
    </item>
    <item>
      <title><![CDATA[Newest: <em>A &amp; B</em> &lt;3]]></title>
      <link> posts/newest?a=1&amp;b=2 </link>
      <pubDate>Wed, 03 Jan 2024 10:00:00 +0000</pubDate>
    </item>
    <item>
      <title>AT&amp;amp;T &#x1F600; &bogus; &#xD800;</title>
      <guid isPermaLink="true">https://news.example/blog/middle</guid>
      <dc:date>2024-01-02T10:00:00Z</dc:date>
    </item>
    <item>
      <description>&lt;p&gt;No title, so the description stands in&lt;/p&gt;</description>
      <link>https://news.example/blog/untitled</link>
    </item>
    <item><title>Not a web link</title><link>javascript:alert(1)</link></item>
    <item><title>Guid that isn't a link</title><guid isPermaLink="false">tag:news.example,2024:1</guid></item>
  </channel>
</rss>`;

const RDF = `<?xml version="1.0"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel rdf:about="https://rdf.example/">
    <title>RDF Site</title>
    <link>https://rdf.example/</link>
  </channel>
  <item rdf:about="https://rdf.example/one">
    <title>One</title>
    <link>https://rdf.example/one</link>
    <dc:date>2023-05-01T00:00:00+02:00</dc:date>
  </item>
  <item rdf:about="https://rdf.example/two">
    <title>Two</title>
    <dc:date>2023-06-01</dc:date>
  </item>
</rdf:RDF>`;

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xml:base="https://atom.example/base/">
  <title type="text">Atom &lt;Feed&gt;</title>
  <link rel="self" href="https://atom.example/feed.atom"/>
  <link rel="alternate" type="text/html" href="/home"/>
  <entry>
    <title type="html">&lt;i&gt;Hello&lt;/i&gt; world</title>
    <link rel="replies" href="https://atom.example/comments/1"/>
    <link rel="alternate" type="application/json" href="https://atom.example/1.json"/>
    <link rel="alternate" type="text/html" href="entries/1"/>
    <updated>2024-02-01T00:00:00Z</updated>
    <published>2024-01-15T00:00:00Z</published>
  </entry>
  <entry>
    <title type="xhtml"><div xmlns="http://www.w3.org/1999/xhtml">Rich <b>title</b></div></title>
    <link href="https://atom.example/2"/>
    <updated>2024-03-01T00:00:00Z</updated>
  </entry>
  <entry>
    <title>No link at all</title>
    <updated>2024-04-01T00:00:00Z</updated>
  </entry>
  <entry>
    <summary>Summary instead of a title</summary>
    <link href="https://atom.example/3"/>
  </entry>
</feed>`;

describe('reading RSS 2.0', () => {
  const feed = parseFeed(RSS2, FEED_URL)!;

  it('decodes the title, CDATA and entities, and drops the markup', () => {
    expect(feed.title).toBe('Tom & Jerry’s Blog');
  });

  it('resolves the site link against the feed', () => {
    expect(feed.siteUrl).toBe('https://news.example/blog/');
  });

  it('lists items newest first, undated ones after, with absolute web links only', () => {
    expect(feed.items).toEqual([
      { title: 'Newest: A & B <3', url: 'https://news.example/blog/posts/newest?a=1&b=2', published: '2024-01-03T10:00:00.000Z' },
      { title: 'AT&T 😀 &bogus; �', url: 'https://news.example/blog/middle', published: '2024-01-02T10:00:00.000Z' },
      { title: 'Older post', url: 'https://news.example/blog/older', published: '2024-01-01T10:00:00.000Z' },
      { title: 'No title, so the description stands in', url: 'https://news.example/blog/untitled' },
    ]);
  });
});

describe('reading RSS 1.0 (RDF)', () => {
  it('finds items beside the channel, falling back to rdf:about for a link', () => {
    const feed = parseFeed(RDF, 'https://rdf.example/index.rdf')!;
    expect(feed.title).toBe('RDF Site');
    expect(feed.siteUrl).toBe('https://rdf.example/');
    expect(feed.items.map((item) => [item.title, item.url])).toEqual([
      ['Two', 'https://rdf.example/two'],
      ['One', 'https://rdf.example/one'],
    ]);
    expect(feed.items[1].published).toBe('2023-04-30T22:00:00.000Z');
  });
});

describe('reading Atom', () => {
  const feed = parseFeed(ATOM, 'https://atom.example/feed.atom')!;

  it('keeps a text title as written, and finds the alternate HTML link, against xml:base', () => {
    expect(feed.title).toBe('Atom <Feed>');
    expect(feed.siteUrl).toBe('https://atom.example/home');
  });

  it('reads html and xhtml titles, prefers published dates, and skips entries with no link', () => {
    expect(feed.items).toEqual([
      { title: 'Rich title', url: 'https://atom.example/2', published: '2024-03-01T00:00:00.000Z' },
      { title: 'Hello world', url: 'https://atom.example/base/entries/1', published: '2024-01-15T00:00:00.000Z' },
      { title: 'Summary instead of a title', url: 'https://atom.example/3' },
    ]);
  });
});

describe('feeds that are odd or not feeds at all', () => {
  it('says so for HTML, JSON, empty or nonsense', () => {
    expect(parseFeed('<!doctype html><html><body><p>Hi</p></body></html>', FEED_URL)).toBeNull();
    expect(parseFeed('{"items": []}', FEED_URL)).toBeNull();
    expect(parseFeed('', FEED_URL)).toBeNull();
    expect(parseFeed('<rss><nochannel/></rss>', FEED_URL)).toBeNull();
    expect(parseFeed('\u0000\u0001<<<>>>&&&', FEED_URL)).toBeNull();
  });

  it('reads a feed with missing parts, unclosed tags and stray ends', () => {
    const feed = parseFeed('<rss><channel></bogus><item><link>https://a.test/x</link><item><title>Second</title><link>https://a.test/y</link></channel></rss>', 'https://a.test/rss')!;
    expect(feed.title).toBe('a.test');
    expect(feed.siteUrl).toBe('https://a.test/');
    expect(feed.items.map((item) => item.url)).toEqual(['https://a.test/x', 'https://a.test/y']);
    expect(feed.items[0].title).toBe('a.test');
  });

  it('never expands entities a document declares, so it can\'t be made to blow up', () => {
    const bomb = `<?xml version="1.0"?><!DOCTYPE rss [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;">]>
      <rss><channel><title>&b;</title><item><title>&a;</title><link>https://a.test/</link></item></channel></rss>`;
    const feed = parseFeed(bomb, 'https://a.test/rss')!;
    expect(feed.title).toBe('&b;');
    expect(feed.items[0].title).toBe('&a;');
  });

  it('keeps each address once, and at most a dozen', () => {
    const items = Array.from({ length: 30 }, (_, i) => `<item><title>${i}</title><link>https://a.test/${i % 20}</link></item>`).join('');
    const feed = parseFeed(`<rss><channel><title>T</title>${items}</channel></rss>`, 'https://a.test/rss')!;
    expect(feed.items).toHaveLength(MAX_ITEMS);
    expect(new Set(feed.items.map((item) => item.url)).size).toBe(MAX_ITEMS);
  });

  it('caps long titles and strips scripts from them', () => {
    const feed = parseFeed(`<rss><channel><title>${'x'.repeat(1000)}</title><item><title>&lt;script&gt;alert(1)&lt;/script&gt;Safe</title><link>https://a.test/</link></item></channel></rss>`, 'https://a.test/rss')!;
    expect(feed.title.length).toBeLessThanOrEqual(300);
    expect(feed.items[0].title).toBe('Safe');
  });

  it('copes with a large feed quickly', () => {
    const items = Array.from({ length: 5000 }, (_, i) => `<item><title>Item ${i} &amp; more</title><link>https://a.test/${i}</link><pubDate>${new Date(i * 1000).toUTCString()}</pubDate></item>`).join('\n');
    const started = performance.now();
    const feed = parseFeed(`<rss><channel><title>Big</title>${items}</channel></rss>`, 'https://a.test/rss')!;
    expect(performance.now() - started).toBeLessThan(2000);
    expect(feed.items[0].url).toBe('https://a.test/4999');
  });
});

describe('text helpers', () => {
  it('decodes numeric and named entities, leaving unknown ones', () => {
    expect(decodeEntities('&lt;&#65;&#x42;&amp;&unknown;&#99999999;')).toBe('<AB&&unknown;�');
    expect(plainText('<p>One&nbsp;&mdash; <a href="x">two</a></p>\n\n three')).toBe('One — two three');
  });

  it('decodes a body in the encoding it declares', () => {
    expect(decodeBody(Buffer.from([0x63, 0x61, 0x66, 0xe9]), 'application/rss+xml; charset=ISO-8859-1')).toBe('café');
    expect(decodeBody(Buffer.from('<?xml version="1.0" encoding="windows-1252"?>\x80', 'latin1'), 'text/xml')).toContain('€');
    expect(decodeBody(Buffer.from('ok'), 'text/xml; charset=nonsense')).toBe('ok');
  });
});

describe('fetching feeds', () => {
  const answer = (body: string, status = 200, finalUrl = FEED_URL): FetchResult => ({ status, contentType: 'application/rss+xml', body: Buffer.from(body), finalUrl });

  it('fetches with tight limits, and keeps the result for a while', async () => {
    let now = 0;
    const calls: unknown[] = [];
    const reader = new FeedReader({ now: () => now, fetchFn: async (url, options) => (calls.push([url, options]), answer(RSS2)) });
    const url = FeedReader.normalize(`${FEED_URL}#frag`);
    expect(url).toBe(FEED_URL);
    expect(reader.cached(url)).toBeNull();
    const { feed, bytes } = await reader.fetch(url);
    expect(bytes).toBe(Buffer.byteLength(RSS2));
    expect(calls[0]).toEqual([FEED_URL, expect.objectContaining({ maxBytes: 2 * 1024 * 1024, timeoutMs: 10_000 })]);
    expect(reader.cached(url)).toEqual(feed);
    now += 16 * 60_000;
    expect(reader.cached(url)).toBeNull();
  });

  it('says what went wrong, with a status to answer with', async () => {
    const failing = (error: unknown) => new FeedReader({ fetchFn: async () => Promise.reject(error) });
    const status = (promise: Promise<unknown>) => promise.then(() => 0, (err: FeedError) => err.status);
    expect(await status(new FeedReader({ fetchFn: async () => answer('<html></html>') }).fetch(FEED_URL))).toBe(422);
    expect(await status(new FeedReader({ fetchFn: async () => answer('gone', 404) }).fetch(FEED_URL))).toBe(502);
    expect(await status(failing(new ProxyError(403, 'Private addresses are not allowed')).fetch(FEED_URL))).toBe(403);
    expect(await status(failing(new ProxyError(413, 'Response too large')).fetch(FEED_URL))).toBe(422);
    expect(await status(failing(new ProxyError(504, 'Upstream timed out')).fetch(FEED_URL))).toBe(502);
    expect(await status(failing(new Error('boom')).fetch(FEED_URL))).toBe(502);
    expect(() => FeedReader.normalize('ftp://a.test/feed')).toThrow(FeedError);
    expect(() => FeedReader.normalize('not a url')).toThrow(/web address/);
  });

  it('resolves relative links against where the feed ended up, after redirects', async () => {
    const reader = new FeedReader({ fetchFn: async () => answer('<rss><channel><item><title>x</title><link>p</link></item></channel></rss>', 200, 'https://moved.example/feeds/rss') });
    expect((await reader.fetch(FEED_URL)).feed.items[0].url).toBe('https://moved.example/feeds/p');
  });
});
