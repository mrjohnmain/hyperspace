// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { prepareDocument } from '../../src/site/sanitize';
import { proxied } from '../../src/site/proxyUrl';

const PAGE = 'https://site.test/dir/page.html';
const noCss = async () => '';
const parse = (srcdoc: string) => new DOMParser().parseFromString(srcdoc, 'text/html');
const prepared = async (body: string, head = '') => {
  const result = await prepareDocument(`<!doctype html><html><head>${head}</head><body>${body}</body></html>`, PAGE, noCss);
  return { ...result, doc: parse(result.srcdoc) };
};

describe('removing active content', () => {
  it('removes scripts and embedded browsing contexts', async () => {
    const { doc } = await prepared('<script>x</script><iframe src="x"></iframe><object></object><embed><p>kept</p>');
    expect(doc.querySelector('script, iframe, object, embed')).toBeNull();
    expect(doc.querySelector('p')?.textContent).toBe('kept');
  });

  it('removes event handlers, whatever their case', async () => {
    const { doc } = await prepared('<p onclick="x" ONMOUSEOVER="y" id="a">t</p>');
    const p = doc.getElementById('a') as HTMLElement;
    expect(Array.from(p.attributes).map((a) => a.name)).toEqual(['id']);
  });

  it('removes refresh and competing CSP metas, and base', async () => {
    const { doc } = await prepared('', '<meta http-equiv="refresh" content="0;url=x"><meta http-equiv="Content-Security-Policy" content="default-src *"><base href="https://o.test/">');
    expect(doc.querySelector('meta[http-equiv="refresh"]')).toBeNull();
    expect(doc.querySelector('base')?.getAttribute('href')).not.toBe('https://o.test/');
    expect(doc.querySelectorAll('meta[http-equiv="Content-Security-Policy"]')).toHaveLength(1);
  });

  it('puts a locked-down CSP first in the head, forbidding scripts by default', async () => {
    const { doc } = await prepared('', '<title>t</title>');
    const first = doc.head.firstElementChild as HTMLElement;
    expect(first.getAttribute('http-equiv')).toBe('Content-Security-Policy');
    expect(first.getAttribute('content')).toContain("default-src 'none'");
    expect(first.getAttribute('content')).not.toContain('script-src');
    expect(doc.querySelector('base')?.getAttribute('href')).toMatch(/^https?:\/\//);
  });

  it('removes active content smuggled inside noscript', async () => {
    const { doc } = await prepared('<noscript><img src="/n.png"><script>x</script></noscript>');
    expect(doc.querySelector('script')).toBeNull();
    expect(doc.querySelector('img')?.getAttribute('src')).toBe(proxied('https://site.test/n.png'));
  });
});

describe('routing resources through the proxy', () => {
  it('rewrites image src and srcset', async () => {
    const { doc } = await prepared('<img src="a.png" srcset="b.png 2x, /c.png 3x"><picture><source srcset="d.webp"></picture>');
    const img = doc.querySelector('img') as HTMLImageElement;
    expect(img.getAttribute('src')).toBe(proxied('https://site.test/dir/a.png'));
    expect(img.getAttribute('srcset')).toBe(`${proxied('https://site.test/dir/b.png')} 2x, ${proxied('https://site.test/c.png')} 3x`);
    expect(doc.querySelector('source')?.getAttribute('srcset')).toBe(proxied('https://site.test/dir/d.webp'));
  });

  it('rewrites external SVG image references and image-submit controls through the proxy', async () => {
    const { doc } = await prepared('<svg><image href="/art/map.png"/><use href="icons.svg#pin"/></svg><input type="image" src="button.png">');
    expect(doc.querySelector('svg image')?.getAttribute('href')).toBe(proxied('https://site.test/art/map.png'));
    expect(doc.querySelector('svg use')?.getAttribute('href')).toBe(proxied('https://site.test/dir/icons.svg#pin'));
    expect(doc.querySelector('input[type="image"]')?.getAttribute('src')).toBe(proxied('https://site.test/dir/button.png'));
  });

  it('resolves against a base element', async () => {
    const { doc, baseUrl } = await prepared('<img src="a.png"><a href="p">l</a>', '<base href="https://cdn.test/root/">');
    expect(baseUrl).toBe('https://cdn.test/root/');
    expect(doc.querySelector('img')?.getAttribute('src')).toBe(proxied('https://cdn.test/root/a.png'));
    expect(doc.querySelector('a')?.getAttribute('href')).toBe('https://cdn.test/root/p');
  });

  it('activates lazy-loaded images', async () => {
    const { doc } = await prepared('<img loading="lazy" src="data:image/gif;base64,R0lGOD" data-src="real.jpg"><img data-lazy-src="other.jpg" data-srcset="big.jpg 2x">');
    const [first, second] = Array.from(doc.querySelectorAll('img'));
    expect(first.getAttribute('src')).toBe(proxied('https://site.test/dir/real.jpg'));
    expect(first.hasAttribute('loading')).toBe(false);
    expect(second.getAttribute('src')).toBe(proxied('https://site.test/dir/other.jpg'));
    expect(second.getAttribute('srcset')).toBe(`${proxied('https://site.test/dir/big.jpg')} 2x`);
  });

  it('keeps real data URI images', async () => {
    const data = `data:image/png;base64,${'A'.repeat(400)}`;
    const { doc } = await prepared(`<img src="${data}">`);
    expect(doc.querySelector('img')?.getAttribute('src')).toBe(data);
  });

  it('rewrites style attributes', async () => {
    const { doc } = await prepared('<div id="d" style="background:url(bg.png)"></div>');
    expect(doc.getElementById('d')?.getAttribute('style')).toContain(proxied('https://site.test/dir/bg.png'));
  });

  it('inlines stylesheets in order, skipping print and alternates', async () => {
    const fetchText = vi.fn(async (url: string) => `/* from ${url} */ .x{background:url(i.png)}`);
    const html = '<head><link rel="stylesheet" href="a.css"><link rel="stylesheet" media="print" href="p.css"><link rel="alternate stylesheet" href="q.css"><link rel="preload" href="r.css"></head>';
    const { srcdoc } = await prepareDocument(html, PAGE, fetchText);
    expect(fetchText.mock.calls.map((c) => c[0])).toEqual(['https://site.test/dir/a.css']);
    const doc = parse(srcdoc);
    expect(doc.querySelector('link')).toBeNull();
    expect(doc.querySelector('style')?.textContent).toContain(proxied('https://site.test/dir/i.png'));
  });

  it('keeps a stylesheet media query', async () => {
    const { doc } = await prepared('', '<link rel="stylesheet" media="screen" href="a.css">');
    expect(doc.querySelector('style')?.getAttribute('media')).toBe('screen');
  });

  it('tolerates a stylesheet failing to load', async () => {
    const { srcdoc } = await prepareDocument('<link rel="stylesheet" href="a.css"><p>ok</p>', PAGE, async () => Promise.reject(new Error('nope')));
    expect(parse(srcdoc).querySelector('p')?.textContent).toBe('ok');
  });

  it('rewrites inline style elements and collects their font faces', async () => {
    const { faces, doc } = await prepared('', '<style>@font-face{font-family:F;src:url(f.woff2) format("woff2")} a{background:url(x.png)}</style>');
    expect(faces).toHaveLength(1);
    expect(faces[0].src).toBe(proxied('https://site.test/dir/f.woff2'));
    expect(doc.querySelector('style')?.textContent).toContain(proxied('https://site.test/dir/x.png'));
  });

  it('turns a video into its poster, and drops it if there is none', async () => {
    const { doc } = await prepared('<video poster="p.jpg"></video><video id="none"></video>');
    expect(doc.querySelector('video')).toBeNull();
    expect(doc.querySelectorAll('img')).toHaveLength(1);
    expect(doc.querySelector('img')?.getAttribute('src')).toBe(proxied('https://site.test/dir/p.jpg'));
  });
});

describe('links', () => {
  it('makes hrefs absolute and fragment links point at the page', async () => {
    const { doc } = await prepared('<a id="a" href="../up.html">x</a><a id="b" href="#top">y</a><a id="c" href="mailto:m@x.test">z</a>');
    expect(doc.getElementById('a')?.getAttribute('href')).toBe('https://site.test/up.html');
    expect(doc.getElementById('b')?.getAttribute('href')).toBe(`${PAGE}#top`);
    expect(doc.getElementById('c')?.getAttribute('href')).toBe('mailto:m@x.test');
  });
});

describe('page metadata', () => {
  it('reads the title, normalising whitespace', async () => {
    const { meta } = await prepared('', '<title>  A\n  Site </title>');
    expect(meta.title).toBe('A Site');
  });

  it('reads theme colour, site name and social image', async () => {
    const { meta } = await prepared('', '<meta name="theme-color" content="#123456"><meta property="og:site_name" content="Name"><meta property="og:image" content="/og.png">');
    expect(meta.themeColor).toBe('#123456');
    expect(meta.siteName).toBe('Name');
    expect(meta.ogImage).toBe(proxied('https://site.test/og.png'));
  });

  it('reads the description, preferring the plain meta tag', async () => {
    const both = await prepared('', '<meta property="og:description" content="Og"><meta name="description" content="Plain">');
    expect(both.meta.description).toBe('Plain');
    const og = await prepared('', '<meta property="og:description" content="Og">');
    expect(og.meta.description).toBe('Og');
  });

  it('orders icons largest first', async () => {
    const { meta } = await prepared('', '<link rel="icon" href="s.png" sizes="16x16"><link rel="apple-touch-icon" href="t.png"><link rel="icon" href="v.svg"><link rel="icon" href="m.png" sizes="96x96">');
    expect(meta.icons.map((i) => i.sizePx)).toEqual([512, 180, 96, 16]);
  });

  it('treats an empty data icon as declaring no icon', async () => {
    const { meta } = await prepared('', '<link rel="icon" href="data:,">');
    expect(meta.icons).toEqual([{ src: proxied('https://site.test/favicon.ico'), sizePx: 16 }]);
  });

  it('falls back to the conventional favicon', async () => {
    const { meta } = await prepared('');
    expect(meta.icons).toEqual([{ src: proxied('https://site.test/favicon.ico'), sizePx: 16 }]);
  });
});

describe('the hidden page\'s policy', () => {
  it('names the app\'s own address as well as \'self\', which Firefox takes to mean about:srcdoc', async () => {
    const { iframeCsp } = await import('../../src/site/sanitize');
    expect(iframeCsp('http://127.0.0.1:4173')).toBe("default-src 'none'; img-src 'self' http://127.0.0.1:4173 data:; style-src 'unsafe-inline'; font-src 'self' http://127.0.0.1:4173 data:");
    // Never scripts, and nothing odd let through as an address.
    expect(iframeCsp('http://127.0.0.1:4173')).not.toMatch(/script/);
    expect(iframeCsp("http://evil.test; script-src *")).toBe("default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; font-src 'self' data:");
    expect(iframeCsp(undefined)).toContain("img-src 'self' data:");
  });
});
