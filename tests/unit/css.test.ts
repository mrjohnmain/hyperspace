import { describe, expect, it, vi } from 'vitest';
import { flattenCss, parseFontFaces, rewriteCssUrls, stripComments } from '../../src/site/css';

const map = (url: string) => `/p?${url}`;
const BASE = 'https://site.test/css/main.css';

describe('stripComments', () => {
  it('removes comments, including multi-line', () => {
    expect(stripComments('a{}/* x\ny */b{}')).toBe('a{}b{}');
  });
});

describe('rewriteCssUrls', () => {
  it.each([
    ['url(a.png)', 'url("/p?https://site.test/css/a.png")'],
    ['url("../b.png")', 'url("/p?https://site.test/b.png")'],
    ["url('/c.png')", 'url("/p?https://site.test/c.png")'],
    ['url( https://cdn.test/d.png )', 'url("/p?https://cdn.test/d.png")'],
    ['url(//cdn.test/e.png)', 'url("/p?https://cdn.test/e.png")'],
  ])('rewrites %s', (input, expected) => {
    expect(rewriteCssUrls(input, BASE, map)).toBe(expected);
  });

  it('leaves data URIs, fragments and empty urls', () => {
    for (const css of ['url(data:image/png;base64,AAAA)', 'url(#clip)', 'url()']) {
      expect(rewriteCssUrls(css, BASE, map)).toBe(css);
    }
  });

  it('rewrites every url in a value', () => {
    const out = rewriteCssUrls('background: url(a.png), url(b.png)', BASE, map);
    expect(out.match(/\/p\?/g)).toHaveLength(2);
  });
});

describe('flattenCss', () => {
  it('splices imports in place, resolving against each sheet', async () => {
    const fetchText = vi.fn(async () => 'x { background: url(pic.png) }');
    const out = await flattenCss('@import "sub/more.css"; y { background: url(top.png) }', BASE, fetchText, map);
    expect(fetchText).toHaveBeenCalledWith('https://site.test/css/sub/more.css');
    expect(out).toContain('/p?https://site.test/css/sub/pic.png');
    expect(out).toContain('/p?https://site.test/css/top.png');
    expect(out).not.toContain('@import');
  });

  it('wraps imports that have a media query', async () => {
    const out = await flattenCss('@import url(p.css) screen and (min-width: 1px);', BASE, async () => 'a{}', map);
    expect(out).toContain('@media screen and (min-width: 1px)');
  });

  it('survives import cycles', async () => {
    const fetchText = vi.fn(async () => '@import "main.css"; a{}');
    await flattenCss('@import "main.css";', BASE, fetchText, map);
    expect(fetchText).toHaveBeenCalledTimes(1);
  });

  it('survives failed imports', async () => {
    const out = await flattenCss('@import "gone.css"; a{color:red}', BASE, async () => Promise.reject(new Error('404')), map);
    expect(out).toContain('a{color:red}');
  });

  it('ignores imports commented out', async () => {
    const fetchText = vi.fn(async () => '');
    await flattenCss('/* @import "x.css"; */', BASE, fetchText, map);
    expect(fetchText).not.toHaveBeenCalled();
  });
});

describe('parseFontFaces', () => {
  it('reads descriptors', () => {
    const [face] = parseFontFaces(`@font-face {
      font-family: "My Font"; font-weight: 700; font-style: italic;
      src: url("/f.woff2") format("woff2"); unicode-range: U+0-FF;
    }`);
    expect(face).toEqual({ family: 'My Font', src: '/f.woff2', weight: '700', style: 'italic', unicodeRange: 'U+0-FF' });
  });

  it('prefers woff2, then woff, and avoids legacy formats', () => {
    const src = (value: string) => parseFontFaces(`@font-face{font-family:F;src:${value}}`)[0].src;
    expect(src('url(a.eot), url(b.woff) format("woff"), url(c.woff2) format("woff2")')).toBe('c.woff2');
    expect(src('url(a.eot), url(b.woff) format("woff")')).toBe('b.woff');
    expect(src('url(a.eot), url(b.ttf)')).toBe('b.ttf');
    expect(src('local("X"), url(a.svg), url(b.eot)')).toBe('a.svg');
  });

  it('recognises formats from a proxied URL', () => {
    const url = `/api/fetch?url=${encodeURIComponent('https://x.test/f.woff2')}`;
    const other = `/api/fetch?url=${encodeURIComponent('https://x.test/f.ttf')}`;
    expect(parseFontFaces(`@font-face{font-family:F;src:url("${other}"),url("${url}")}`)[0].src).toBe(url);
  });

  it('handles a data URI src, whose semicolons must not end the value', () => {
    const [face] = parseFontFaces('@font-face{font-family:F;src:url(data:font/woff2;base64,AAAA) format("woff2");font-weight:300}');
    expect(face.src).toBe('data:font/woff2;base64,AAAA');
    expect(face.weight).toBe('300');
  });

  it('applies defaults, and skips faces with no usable source', () => {
    expect(parseFontFaces('@font-face{font-family:F;src:url(a.woff)}')[0]).toMatchObject({ weight: '400', style: 'normal' });
    expect(parseFontFaces('@font-face{font-family:F;src:local("F")}')).toEqual([]);
    expect(parseFontFaces('@font-face{src:url(a.woff)}')).toEqual([]);
  });
});
