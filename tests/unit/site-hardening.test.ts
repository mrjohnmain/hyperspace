// @vitest-environment jsdom
/** Hostile and malformed input to the site pipeline: each case here once broke something. */
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { parseBackgroundLayer } from '../../src/site/cssValues';
import { extractSite, findLogoElement } from '../../src/site/extract';
import { fetchPage, SiteLoadError } from '../../src/site/loader';
import type { ImageBlock, ListBlock, SiteModel } from '../../src/site/model';
import { proxied } from '../../src/site/proxyUrl';
import { parseSrcset, prepareDocument, readMeta } from '../../src/site/sanitize';
import { parseWikipediaResults, runSearch } from '../../src/site/search';

const PAGE = 'https://site.test/dir/page.html';
const html = (body: string, head = '') => `<!doctype html><html><head>${head}</head><body>${body}</body></html>`;
const parse = (srcdoc: string) => new DOMParser().parseFromString(srcdoc, 'text/html');
const prepared = async (body: string, head = '', fetchText = async (_url: string) => '') => {
  const result = await prepareDocument(html(body, head), PAGE, fetchText);
  return { ...result, doc: parse(result.srcdoc) };
};
const extract = (body: string, url = 'https://site.test/page'): SiteModel =>
  extractSite(new JSDOM(html(body), { url }).window.document, url, { title: 'T', icons: [] }, []);

describe('srcset', () => {
  it('keeps the commas inside a data: URL', () => {
    const data = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
    expect(parseSrcset(`${data} 1x, /b.png 2x`)).toEqual([
      { url: data, descriptor: '1x' },
      { url: '/b.png', descriptor: '2x' },
    ]);
  });
  it('splits candidates with no space after the comma, and takes a trailing comma off a bare URL', () => {
    expect(parseSrcset('a.jpg 1x,b.jpg 2x')).toEqual([
      { url: 'a.jpg', descriptor: '1x' },
      { url: 'b.jpg', descriptor: '2x' },
    ]);
    expect(parseSrcset('a.jpg, b.jpg 2x')).toEqual([
      { url: 'a.jpg', descriptor: '' },
      { url: 'b.jpg', descriptor: '2x' },
    ]);
    expect(parseSrcset('  ,, ')).toEqual([]);
  });
  it('rewrites a srcset holding a data: URL without mangling it', async () => {
    const data = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';
    const { doc } = await prepared(`<img src="a.png" srcset="${data} 1w, big.png 800w">`);
    expect(doc.querySelector('img')?.getAttribute('srcset')).toBe(`${data} 1w, ${proxied('https://site.test/dir/big.png')} 800w`);
  });
});

describe('blank addresses', () => {
  it('drops a whitespace-only src rather than fetching the page itself as a picture', async () => {
    const { doc } = await prepared('<img src="   "><video poster=" "></video>');
    expect(doc.querySelector('img')?.hasAttribute('src')).toBe(false);
    expect(doc.querySelector('video, img[src]')).toBeNull();
  });
  it('drops a stylesheet link with a blank href, fetching nothing', async () => {
    const fetched: string[] = [];
    await prepared('', '<link rel="stylesheet" href="  ">', async (url) => {
      fetched.push(url);
      return '';
    });
    expect(fetched).toEqual([]);
  });
});

describe('noscript', () => {
  it('keeps the styles a <noscript> holds, which parse into the head', async () => {
    const { doc } = await prepared('<noscript><style>p{color:red}</style><p>fallback</p></noscript>', '<noscript><style>h1{color:blue}</style></noscript>');
    const css = Array.from(doc.querySelectorAll('style')).map((s) => s.textContent);
    expect(css).toEqual(expect.arrayContaining(['h1{color:blue}', 'p{color:red}']));
    expect(doc.body.textContent).toContain('fallback');
  });
  it('still removes a refresh hidden in a <noscript>', async () => {
    const { doc } = await prepared('', '<noscript><meta http-equiv="refresh" content="0;url=/nojs"></noscript>');
    expect(doc.querySelector('meta[http-equiv="refresh"]')).toBeNull();
  });
});

describe('page title', () => {
  it('never takes an SVG icon\'s <title> for the page\'s', () => {
    const doc = parse(html('<svg><title>Menu</title></svg><h1>Heading</h1>'));
    expect(readMeta(doc, PAGE).title).toBe('');
  });
  it('reads the HTML title wherever it is', () => {
    expect(readMeta(parse(html('<svg><title>Menu</title></svg>', '<title> The \n page </title>')), PAGE).title).toBe('The page');
  });
});

describe('logo hints', () => {
  it('copes with a data: URL holding a bare %, as inline SVGs often do', () => {
    const doc = new JSDOM(html('<header><img src="data:image/svg+xml;utf8,<svg width=\'100%\'></svg>" class="site-logo"></header>')).window.document;
    expect(() => findLogoElement(doc)).not.toThrow();
    expect(findLogoElement(doc)?.getAttribute('class')).toBe('site-logo');
  });
  it('does not stop a whole page being read', () => {
    expect(() => extract('<img src="data:image/png,50%off" alt="x"><p>words</p>')).not.toThrow();
  });
});

describe('CSS background URLs with parentheses', () => {
  const proxiedParens = proxied('https://upload.test/File_(1).jpg');
  it('reads the whole URL from a computed value', () => {
    expect(proxiedParens).toContain('(1)');
    expect(parseBackgroundLayer(`url("${proxiedParens}")`, { r: 255, g: 255, b: 255, a: 1 })).toEqual({ kind: 'url', src: proxiedParens });
    expect(parseBackgroundLayer(`url('${proxiedParens}'), linear-gradient(red, blue)`, { r: 255, g: 255, b: 255, a: 1 })).toEqual({ kind: 'url', src: proxiedParens });
    expect(parseBackgroundLayer('url(/plain.png)', { r: 255, g: 255, b: 255, a: 1 })).toEqual({ kind: 'url', src: '/plain.png' });
  });
  it('keeps the whole URL for a background picture', () => {
    const m = extract('<div style="background-image:url(&quot;/File_(1).jpg&quot;)"></div>');
    expect((m.blocks[0] as ImageBlock).src).toBe('https://site.test/File_(1).jpg');
  });
});

describe('ordered lists', () => {
  it('can start at 0', () => {
    const [list] = extract('<ol start="0"><li>zero</li><li>one</li></ol>').blocks as ListBlock[];
    expect(list.start).toBe(0);
  });
  it('starts at 1 when the start is missing or not a number', () => {
    expect((extract('<ol start="x"><li>a</li></ol>').blocks[0] as ListBlock).start).toBe(1);
    expect((extract('<ol><li>a</li></ol>').blocks[0] as ListBlock).start).toBe(1);
  });
});

describe('paging lists', () => {
  it('recognises paging links sharing one entry with page numbers', () => {
    const m = extract(
      '<p>Some words before the list of pages.</p><ul class="pager"><li><a href="/p/1">« First</a> <a href="/p/3">‹ Prev</a> <a href="/p/2">2</a> <a href="/p/6">6</a> <a href="/p/5">Next ›</a> <a href="/p/9">Last »</a></li></ul>',
      'https://site.test/p/4',
    );
    expect(m.links.filter((l) => l.role === 'pager').map((l) => l.pager).sort()).toEqual(['first', 'last', 'next', 'prev'].sort());
  });
  it('leaves a list that only mentions paging in passing as a list of links', () => {
    const m = extract('<ul><li><a href="/a">Alpha</a></li><li><a href="/b">Beta</a></li><li><a href="/c">Gamma</a></li><li><a href="/d">Next steps</a></li></ul>');
    expect(m.links.some((l) => l.role === 'pager')).toBe(false);
  });
});

describe('fetchPage failures', () => {
  it('reports a body that stops arriving as a load error', async () => {
    const broken = {
      ok: true,
      status: 200,
      headers: new Headers({ 'Content-Type': 'text/html' }),
      text: () => Promise.reject(new TypeError('network error')),
    } as unknown as Response;
    await expect(fetchPage('https://a.test/', (async () => broken) as unknown as typeof fetch)).rejects.toBeInstanceOf(SiteLoadError);
  });
  it('keeps a final URL that is not validly escaped rather than throwing', async () => {
    const fetchFn = async () => new Response('<p>', { status: 200, headers: { 'Content-Type': 'text/html', 'X-Final-URL': 'https://a.test/100%' } });
    expect((await fetchPage('https://a.test/', fetchFn as unknown as typeof fetch)).finalUrl).toBe('https://a.test/100%');
  });
});

describe('search fallback failures', () => {
  const nothingFromBing = (wiki: () => Promise<Response>) => async (url: string) =>
    decodeURIComponent(url).includes('wikipedia') ? wiki() : new Response('<p>none</p>', { headers: { 'Content-Type': 'text/html' } });
  it('reports Wikipedia answering with something other than JSON as a load error', async () => {
    const fetchFn = nothingFromBing(async () => new Response('<html>blocked</html>', { status: 200 }));
    await expect(runSearch('x', fetchFn as unknown as typeof fetch)).rejects.toBeInstanceOf(SiteLoadError);
  });
  it('reports Wikipedia being unreachable as a load error', async () => {
    const fetchFn = nothingFromBing(() => Promise.reject(new TypeError('network')));
    await expect(runSearch('x', fetchFn as unknown as typeof fetch)).rejects.toBeInstanceOf(SiteLoadError);
  });
  it('skips results with no title', () => {
    const body = JSON.stringify({ query: { search: [{ snippet: 'no title' }, null, { title: 'Real', snippet: '<b>s</b>' }] } });
    expect(parseWikipediaResults(body).map((r) => r.title)).toEqual(['Real']);
    expect(parseWikipediaResults(JSON.stringify({ query: { search: 'odd' } }))).toEqual([]);
  });
});
