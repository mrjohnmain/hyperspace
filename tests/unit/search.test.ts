// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { applyFaceKey, BACKSPACE, BOX, FACE_BOX, FACE_KEYS, faceKeyAt, SPACE, SUBMIT } from '../../src/layout/searchKeys';
import { HUT_DEPTH, HUT_WIDTH, layoutVillage, SEARCH_CABIN, SEARCH_PATH } from '../../src/layout/village';
import { pushOutOfBox } from '../../src/app/collision';
import { planBuilding } from '../../src/layout/rooms';
import { decodeResultLink, loadSearch, parseBingResults, parseWikipediaResults, runSearch, searchModel, searchQueryOf, searchUrl } from '../../src/site/search';
import { measure } from './helpers';

const encoded = (url: string) => btoa(url).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const tracker = (url: string) => `https://www.bing.com/ck/a?!&&p=abc&u=a1${encoded(url)}&ntb=1`;
const item = (href: string, title: string, snippet = '') =>
  `<li class="b_algo"><div class="b_tpcn"><a class="tilk" href="${href}">site name</a></div><h2><a href="${href}">${title}</a></h2><div class="b_caption"><p>${snippet}</p></div></li>`;
const bingPage = (...items: string[]) => `<!doctype html><title>x</title><ol id="b_results">${items.join('')}</ol>`;
const response = (body: string, init: ResponseInit = {}) => new Response(body, { headers: { 'Content-Type': 'text/html' }, ...init });

describe('search URLs', () => {
  it('encodes the query', () => {
    expect(searchUrl('a b&c')).toBe('https://www.bing.com/search?q=a%20b%26c');
  });
  it('reads a query back', () => {
    expect(searchQueryOf(searchUrl('a b&c'))).toBe('a b&c');
  });
  it.each(['https://www.bing.com/maps', 'https://example.com/search?q=x', 'not a url'])('sees that %s is not a search', (url) => {
    expect(searchQueryOf(url)).toBeNull();
  });
});

describe('decodeResultLink', () => {
  it('finds the address inside a click tracker', () => {
    expect(decodeResultLink(tracker('https://threejs.org/'))).toBe('https://threejs.org/');
  });
  it('copes with non-ASCII addresses', () => {
    const url = 'https://example.com/café';
    const bytes = String.fromCharCode(...new TextEncoder().encode(url));
    expect(decodeResultLink(`https://www.bing.com/ck/a?u=a1${btoa(bytes)}`)).toBe(url);
  });
  it('leaves direct links as they are', () => {
    expect(decodeResultLink('https://example.com/a')).toBe('https://example.com/a');
  });
  it.each([
    'javascript:alert(1)',
    'not a url',
    'https://www.bing.com/ck/a?p=1',
    'https://www.bing.com/ck/a?u=zzz',
    'https://www.bing.com/ck/a?u=a1!!!',
  ])('refuses %s', (href) => {
    expect(decodeResultLink(href)).toBeNull();
  });
  it('refuses a tracker hiding a script address', () => {
    expect(decodeResultLink(tracker('javascript:alert(1)'))).toBeNull();
  });
});

describe('parseBingResults', () => {
  it('reads title, address and summary', () => {
    const html = bingPage(item(tracker('https://threejs.org/'), '<strong>Three</strong>.js – Library', 'A <strong>3D</strong> library'));
    expect(parseBingResults(html)).toEqual([{ title: 'Three.js – Library', url: 'https://threejs.org/', snippet: 'A 3D library' }]);
  });
  it('drops repeats and unusable links', () => {
    const html = bingPage(
      item(tracker('https://a.test/'), 'One'),
      item(tracker('https://a.test/'), 'One again'),
      item('javascript:alert(1)', 'Bad'),
      item(tracker('https://b.test/'), ''),
    );
    expect(parseBingResults(html).map((r) => r.url)).toEqual(['https://a.test/']);
  });
  it.each([
    ['in a paid block', (html: string) => `<div class="b_ad">${html}</div>`],
    ['in a list of paid results', (html: string) => `<ol class="b_ad b_adTop">${html}</ol>`],
  ])('leaves out a result %s', (_name, wrap) => {
    expect(parseBingResults(wrap(item(tracker('https://paid.test/'), 'Paid')))).toEqual([]);
  });
  it('leaves out a result carrying a paid marker', () => {
    const paid = '<li class="b_algo"><div class="b_adSlug">Ad</div><h2><a href="https://paid.test/">Paid</a></h2></li>';
    expect(parseBingResults(bingPage(paid, item(tracker('https://real.test/'), 'Real'))).map((r) => r.title)).toEqual(['Real']);
  });
  it('leaves out paid click-throughs, even with an address inside', () => {
    const encodedPaid = `https://www.bing.com/aclk?ld=abc&u=a1${encoded('https://paid.test/')}`;
    expect(parseBingResults(bingPage(item(encodedPaid, 'Paid')))).toEqual([]);
  });
  it('leaves out results on advertising networks', () => {
    expect(parseBingResults(bingPage(item(tracker('https://ad.doubleclick.net/x'), 'Paid')))).toEqual([]);
  });
  it('only takes real results from a page full of adverts', () => {
    const page = `<ol id="b_results">
      <li class="b_ad b_adTop"><ul><li class="b_adLastChild"><h2><a href="https://www.bing.com/aclk?ld=x">Advert one</a></h2></li></ul></li>
      ${item(tracker('https://real.test/'), 'Real one')}
      <li class="b_ad b_adMiddle"><ul><li class="b_adLastChild"><h2><a href="https://www.bing.com/aclk?ld=y">Advert two</a></h2></li></ul></li>
      <li class="b_ans"><h2><a href="https://www.bing.com/shop">Shop</a></h2></li>
      ${item(tracker('https://real2.test/'), 'Real two')}
    </ol>`;
    expect(parseBingResults(page).map((r) => r.title)).toEqual(['Real one', 'Real two']);
  });
  it('takes the tracking off addresses', () => {
    const [result] = parseBingResults(bingPage(item(tracker('https://real.test/a?x=1&msockid=abc'), 'Real')));
    expect(result.url).toBe('https://real.test/a?x=1');
  });
  it('finds nothing on a captcha page', () => {
    expect(parseBingResults('<!doctype html><title>Captcha</title><p>Prove it</p>')).toEqual([]);
  });
  it('limits how many it takes', () => {
    const many = Array.from({ length: 30 }, (_, i) => item(tracker(`https://a.test/${i}`), `R${i}`));
    expect(parseBingResults(bingPage(...many))).toHaveLength(12);
  });
  it('treats results as text, never markup', () => {
    const [result] = parseBingResults(bingPage(item(tracker('https://a.test/'), '&lt;img src=x onerror=alert(1)&gt;')));
    expect(result.title).toBe('<img src=x onerror=alert(1)>');
  });
});

describe('parseWikipediaResults', () => {
  it('builds article links and plain summaries', () => {
    const body = JSON.stringify({ query: { search: [{ title: 'Bread and butter', snippet: 'A <span class="searchmatch">staple</span> &amp; more' }] } });
    expect(parseWikipediaResults(body)).toEqual([{ title: 'Bread and butter', url: 'https://en.wikipedia.org/wiki/Bread_and_butter', snippet: 'A staple & more' }]);
  });
  it('handles no results', () => {
    expect(parseWikipediaResults('{}')).toEqual([]);
  });
});

describe('runSearch', () => {
  const good = bingPage(item(tracker('https://a.test/'), 'A'));
  const wiki = JSON.stringify({ query: { search: [{ title: 'W', snippet: '' }] } });

  it('uses the search engine when it answers', async () => {
    const fetchFn = vi.fn(async () => response(good));
    const found = await runSearch('x', fetchFn as unknown as typeof fetch);
    expect(found.source).toBe('Bing');
    expect(found.results).toHaveLength(1);
    expect(fetchFn).toHaveBeenCalledOnce();
  });
  it('asks Wikipedia when the engine shows a captcha', async () => {
    const fetchFn = vi.fn(async (url: string) => (decodeURIComponent(url).includes('wikipedia') ? response(wiki) : response('<p>captcha</p>')));
    const found = await runSearch('x', fetchFn as unknown as typeof fetch);
    expect(found.source).toBe('Wikipedia');
    expect(found.results[0].title).toBe('W');
  });
  it('asks Wikipedia when the engine can\'t be reached', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const fetchFn = vi.fn(async (url: string) => (decodeURIComponent(url).includes('wikipedia') ? response(wiki) : response('refused', { status: 403, headers: { 'X-Proxy-Error': '1' } })));
    expect((await runSearch('x', fetchFn as unknown as typeof fetch)).source).toBe('Wikipedia');
  });
  it('reports when neither answers', async () => {
    const fetchFn = vi.fn(async (url: string) => (decodeURIComponent(url).includes('wikipedia') ? response('no', { status: 500 }) : response('<p>none</p>')));
    await expect(runSearch('x', fetchFn as unknown as typeof fetch)).rejects.toThrow('could not be reached');
  });
  it('escapes the query for Wikipedia', async () => {
    const seen: string[] = [];
    const fetchFn = vi.fn(async (url: string) => {
      seen.push(decodeURIComponent(url));
      return response(url.includes('wikipedia') ? wiki : '<p>none</p>');
    });
    await runSearch('a&b=c', fetchFn as unknown as typeof fetch);
    expect(seen[1]).toContain('srsearch=a%26b%3Dc');
  });
});

describe('loadSearch', () => {
  it('reports finding nothing', async () => {
    const fetchFn = vi.fn(async (url: string) => response(decodeURIComponent(url).includes('wikipedia') ? '{}' : '<p>none</p>'));
    await expect(loadSearch(searchUrl('zzz'), fetchFn as unknown as typeof fetch)).rejects.toThrow('Nothing found for "zzz"');
  });
  it('makes a model of what it found', async () => {
    const fetchFn = vi.fn(async () => response(bingPage(item(tracker('https://a.test/'), 'A', 'Summary'))));
    const model = await loadSearch(searchUrl('q'), fetchFn as unknown as typeof fetch);
    expect(model.title).toBe('Search: q');
    expect(model.url).toBe(searchUrl('q'));
  });
});

describe('searchModel', () => {
  const results = Array.from({ length: 10 }, (_, i) => ({ title: `Result ${i}`, url: `https://www${i}.test/page`, snippet: `Summary ${i}` }));
  const model = searchModel('cats', { source: 'Bing', results });

  it('makes the top results into doors, and links all of them', () => {
    expect(model.links.filter((l) => l.role === 'nav')).toHaveLength(8);
    expect(model.links).toHaveLength(10);
    expect(model.links[0]).toMatchObject({ href: results[0].url, label: 'Result 0', detail: 'Summary 0' });
  });
  it('credits where the results came from', () => {
    expect(model.description).toContain('Bing');
  });
  it('plans as a building, with all results on its walls', () => {
    const { rooms } = planBuilding(model, measure);
    expect(rooms[0].doors.filter((d) => d.kind === 'link')).toHaveLength(8);
    const text = rooms.flatMap((room) => room.posters).flatMap((p) => p.page.items).flatMap((i) => (i.type === 'text' ? [i.text] : [])).join(' ');
    for (const result of results) expect(text).toContain(result.title);
  });
  it('makes the results clickable on the posters', () => {
    const { rooms } = planBuilding(model, measure);
    const hrefs = rooms.flatMap((room) => room.posters).flatMap((p) => p.page.hotspots).map((h) => h.href);
    for (const result of results) expect(hrefs).toContain(result.url);
  });
  it('states a single result properly', () => {
    const one = searchModel('cats', { source: 'Bing', results: [results[0]] });
    expect(JSON.stringify(one.blocks)).toContain('1 result from');
  });
  it('copes with results lacking a summary', () => {
    const bare = searchModel('cats', { source: 'Bing', results: [{ title: 'T', url: 'https://a.test/', snippet: '' }] });
    expect(bare.links[0].detail).toBeUndefined();
  });
});

describe('podium keys', () => {
  it('finds the box', () => {
    expect(faceKeyAt(FACE_BOX.x + 0.01, FACE_BOX.y + 0.01)).toBe(BOX);
  });
  it('finds each key at its centre', () => {
    for (const key of FACE_KEYS) expect(faceKeyAt(key.x + key.width / 2, key.y + key.height / 2)).toBe(key.key);
  });
  it('finds nothing in the margins', () => {
    expect(faceKeyAt(0.5, 0.02)).toBeNull();
    expect(faceKeyAt(0.001, 0.6)).toBeNull();
  });
  it('has every letter and digit', () => {
    const keys = new Set(FACE_KEYS.map((k) => k.key));
    for (const c of 'abcdefghijklmnopqrstuvwxyz0123456789') expect(keys.has(c)).toBe(true);
    expect(keys.has(SPACE) && keys.has(SUBMIT) && keys.has(BACKSPACE)).toBe(true);
  });
  it('keeps keys on the face, without overlaps', () => {
    for (const a of FACE_KEYS) {
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.y + a.height).toBeLessThanOrEqual(1);
      expect(a.x + a.width).toBeLessThanOrEqual(1);
      for (const b of FACE_KEYS) {
        if (a === b) continue;
        const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
        expect(apart).toBe(true);
      }
    }
  });
  it('edits the text', () => {
    expect(applyFaceKey('ab', 'c')).toBe('abc');
    expect(applyFaceKey('ab', SPACE)).toBe('ab ');
    expect(applyFaceKey('ab', BACKSPACE)).toBe('a');
    expect(applyFaceKey('', BACKSPACE)).toBe('');
    expect(applyFaceKey('ab', SUBMIT)).toBe('ab');
    expect(applyFaceKey('ab', BOX)).toBe('ab');
  });
});

describe('the search cabin\'s plot', () => {
  const box = { x: SEARCH_CABIN.x, z: SEARCH_CABIN.z, halfWidth: HUT_WIDTH / 2, halfDepth: HUT_DEPTH / 2, rotationY: SEARCH_CABIN.rotationY };

  it('stays free however large the village grows', () => {
    const village = layoutVillage(60);
    for (const hut of village.huts) expect(Math.hypot(hut.x - SEARCH_CABIN.x, hut.z - SEARCH_CABIN.z)).toBeGreaterThanOrEqual(12);
    for (const path of village.paths) {
      for (const point of path.points) expect(pushOutOfBox(point, 1, box)).toBe(point);
    }
  });
  it('has a path up to its door', () => {
    const end = SEARCH_PATH[SEARCH_PATH.length - 1];
    expect(Math.hypot(end.x - SEARCH_CABIN.x, end.z - SEARCH_CABIN.z)).toBeLessThanOrEqual(HUT_DEPTH / 2);
    expect(Math.hypot(SEARCH_PATH[0].x, SEARCH_PATH[0].z)).toBe(0);
  });
  it('faces the podium', () => {
    expect(Math.hypot(SEARCH_CABIN.doorstep.x, SEARCH_CABIN.doorstep.z)).toBeLessThan(Math.hypot(SEARCH_CABIN.x, SEARCH_CABIN.z));
  });
  it('has a path that leaves the cabins alone', () => {
    const village = layoutVillage(60);
    for (const hut of village.huts) {
      const other = { x: hut.x, z: hut.z, halfWidth: HUT_WIDTH / 2, halfDepth: HUT_DEPTH / 2, rotationY: hut.rotationY };
      for (const point of SEARCH_PATH) expect(pushOutOfBox(point, 1, other)).toBe(point);
    }
  });
});
