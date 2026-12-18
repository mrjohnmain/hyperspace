import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { extractSite, findMainContent, findLogoElement } from '../../src/site/extract';
import type { Block, HeadingBlock, ImageBlock, InlineRun, ListBlock, ParagraphBlock, SiteModel, TableBlock } from '../../src/site/model';
import type { PageMeta } from '../../src/site/sanitize';
import { defineTag, type ExtractionContext, type TagAdapter, type WalkContext } from '../../src/site/tags/contract';
import { createTagRegistry, TAG_ADAPTERS } from '../../src/site/tags/registry';

const URL_ = 'https://site.test/page';
const baseMeta: PageMeta = { title: 'Site Title', icons: [] };

function extract(html: string, meta: Partial<PageMeta> = {}, url = URL_): SiteModel {
  const dom = new JSDOM(html, { url });
  return extractSite(dom.window.document, url, { ...baseMeta, ...meta }, []);
}
const body = (inner: string, head = '') => `<!doctype html><html><head>${head}</head><body>${inner}</body></html>`;
const of = <K extends Block['kind']>(m: SiteModel, kind: K) => m.blocks.filter((b) => b.kind === kind) as Extract<Block, { kind: K }>[];
const text = (b: { runs: { text: string }[] }) => b.runs.map((r) => r.text).join('');

describe('text structure', () => {
  it('preserves heading levels', () => {
    const m = extract(body('<h1>One</h1><h2>Two</h2><h6>Six</h6>'));
    expect((m.blocks as HeadingBlock[]).map((b) => [b.kind, b.level, text(b)])).toEqual([
      ['heading', 1, 'One'],
      ['heading', 2, 'Two'],
      ['heading', 6, 'Six'],
    ]);
  });

  it('keeps inline styling as separate runs', () => {
    const m = extract(body('<p>plain <strong style="font-weight:700">bold</strong> <em style="font-style:italic">slanted</em></p>'));
    const runs = (m.blocks[0] as ParagraphBlock).runs;
    expect(runs.find((r) => r.text === 'bold')?.style.fontWeight).toBe(700);
    expect(runs.find((r) => r.text === 'slanted')?.style.italic).toBe(true);
    expect(text(m.blocks[0] as ParagraphBlock)).toBe('plain bold slanted');
  });

  it('collapses whitespace, including across runs', () => {
    const m = extract(body('<p>  a \n  b <span> c</span>  </p>'));
    expect(text(m.blocks[0] as ParagraphBlock).replace(/ +/g, ' ')).toBe('a b c');
  });

  it('keeps line breaks, without leading or trailing ones', () => {
    const m = extract(body('<p><br>one<br>two<br></p>'));
    expect((m.blocks[0] as ParagraphBlock).runs.map((r) => r.text)).toEqual(['one', '\n', 'two']);
  });

  it('applies text-transform', () => {
    const m = extract(body('<style>h1{text-transform:uppercase} h2{text-transform:lowercase} h3{text-transform:capitalize}</style><h1>Up</h1><h2>DOWN</h2><h3>big words</h3>'));
    expect(of(m, 'heading').map(text)).toEqual(['UP', 'down', 'Big Words']);
  });

  it('reads text directly in containers, breaking at block children', () => {
    const m = extract(body('<div>before<p>middle</p>after</div>'));
    expect((m.blocks as ParagraphBlock[]).map(text)).toEqual(['before', 'middle', 'after']);
  });

  it('reads alignment', () => {
    const m = extract(body('<p style="text-align:center">c</p><p style="text-align:right">r</p><p>l</p>'));
    expect((m.blocks as ParagraphBlock[]).map((b) => b.align)).toEqual(['center', 'right', 'left']);
  });

  it('reads blockquotes, one line per paragraph', () => {
    const m = extract(body('<blockquote><p>first</p><p>second</p></blockquote>'));
    expect(of(m, 'quote')[0].runs.map((r) => r.text)).toEqual(['first', '\n', 'second']);
  });

  it('keeps preformatted whitespace', () => {
    const m = extract(body('<pre><code>a\n    b\n</code></pre><pre>   </pre>'));
    expect(of(m, 'code')).toHaveLength(1);
    expect(of(m, 'code')[0].text).toBe('a\n    b');
  });

  it('records rules', () => {
    expect(of(extract(body('<hr>')), 'rule')).toHaveLength(1);
  });
});

describe('lists', () => {
  it('nests sublists, and numbers from the start attribute', () => {
    const m = extract(body('<ol start="5"><li>a<ul><li>b</li></ul></li><li>c</li></ol>'));
    const [list] = of(m, 'list');
    expect(list).toMatchObject({ ordered: true, start: 5, markers: true });
    expect(text(list.items[0])).toBe('a');
    expect(text((list.items[0].children[0] as ListBlock).items[0])).toBe('b');
    expect(text(list.items[1])).toBe('c');
  });

  it('honours list-style: none', () => {
    const m = extract(body('<style>ul{list-style:none}</style><ul><li>a</li></ul>'));
    expect(of(m, 'list')[0].markers).toBe(false);
  });

  it('treats a list of cards as content, not list text', () => {
    const m = extract(body('<ul><li><img src="/a.png" width="300" height="200"><h3>Card</h3><p>Words</p></li></ul>'));
    expect(m.blocks.map((b) => b.kind)).toEqual(['image', 'heading', 'paragraph']);
  });
});

describe('tables', () => {
  it('reads data tables, marking header rows', () => {
    const m = extract(body('<table><thead><tr><th>H1</th><th>H2</th></tr></thead><tbody><tr><td>a</td><td>b</td></tr></tbody></table>'));
    const [table] = of(m, 'table') as TableBlock[];
    expect(table.rows[0].header).toBe(true);
    expect(table.rows[1].header).toBe(false);
    expect(table.rows[1].cells.map((c) => c.map((r) => r.text).join(''))).toEqual(['a', 'b']);
  });

  it('reads a row of th cells as a header without a thead', () => {
    const m = extract(body('<table><tr><th>H</th></tr><tr><td>a</td></tr></table>'));
    expect((of(m, 'table') as TableBlock[])[0].rows[0].header).toBe(true);
  });

  it('flattens layout tables to their contents', () => {
    const m = extract(body('<table><tr><td><table><tr><td>1.</td><td><a href="/story">Story</a> (site.test)</td></tr></table></td></tr></table>'));
    expect(of(m, 'table')).toHaveLength(0);
    expect(of(m, 'paragraph').map(text)[0].replace(/ +/g, ' ').trim()).toBe('1. Story (site.test)');
    expect(m.links[0].href).toBe('https://site.test/story');
  });

  it('keeps a layout row together despite empty decorative divs', () => {
    const m = extract(body('<table><tr><td>1.</td><td><div class="arrow"></div></td><td><a href="/s">Story</a></td></tr><tr><td>x</td></tr><tr><td>a</td><td>b</td><td>c</td><td>d</td></tr></table>'));
    expect(text(of(m, 'paragraph')[0]).replace(/ +/g, ' ').trim()).toBe('1. Story');
  });

  it('honours role=presentation', () => {
    const m = extract(body('<table role="presentation"><tr><td>a</td><td>b</td></tr></table>'));
    expect(of(m, 'table')).toHaveLength(0);
  });

  it('treats a table of images as layout', () => {
    const m = extract(body('<table><tr><td><img src="/a.png" width="300" height="300"></td></tr></table>'));
    expect(m.blocks.map((b) => b.kind)).toEqual(['image']);
  });

  it('reads a caption, keeping it with its table', () => {
    const m = extract(body('<table><caption>Cap</caption><tr><th>a</th></tr></table>'));
    expect(text({ runs: of(m, 'table')[0].caption! })).toBe('Cap');
    expect(of(m, 'paragraph')).toEqual([]);
  });
});

describe('hidden and irrelevant content', () => {
  it.each([
    ['display none', '<p style="display:none">x</p>'],
    ['visibility hidden', '<p style="visibility:hidden">x</p>'],
    ['opacity zero', '<p style="opacity:0">x</p>'],
    ['hidden attribute', '<p hidden>x</p>'],
    ['aria-hidden', '<p aria-hidden="true">x</p>'],
    ['template', '<template><p>x</p></template>'],
    ['script', '<script>x</script>'],
    ['form controls', '<button>x</button><select><option>x</option></select>'],
  ])('skips %s', (_name, html) => {
    expect(extract(body(html)).blocks).toEqual([]);
  });

  it('skips hidden nested text', () => {
    const m = extract(body('<p>shown <span style="display:none">hidden</span></p>'));
    expect(text(m.blocks[0] as ParagraphBlock).trim()).toBe('shown');
  });
});

describe('colours and palette', () => {
  const styled = (css: string, inner = '<h1>H</h1><p><a href="/x">L</a></p>') => extract(body(`<style>${css}</style>${inner}`));

  it('reads the page scheme', () => {
    const { palette } = styled('body{background-color:#102030;color:#eeeeee} h1{color:#ffcc00} a{color:#33ccff}');
    expect(palette).toMatchObject({ background: '#102030', text: '#eeeeee', heading: '#ffcc00', link: '#33ccff' });
  });

  it('uses the html element background when body has none', () => {
    expect(styled('html{background-color:#223344}').palette.background).toBe('#223344');
  });

  it('defaults to white when no background is set', () => {
    expect(styled('').palette.background).toBe('#ffffff');
  });

  it('prefers theme-color for the accent', () => {
    expect(extract(body('<p>x</p>'), { themeColor: '#ff00aa' }).palette.accent).toBe('#ff00aa');
  });

  it('otherwise takes the commonest chrome colour', () => {
    const m = styled('header{background-color:#aa0000} button{background-color:#00aa00} .btn{background-color:#00aa00}', '<header>h</header><button>a</button><a class="btn" href="/z">b</a>');
    expect(m.palette.accent).toBe('#00aa00');
  });

  it('ignores form controls and unstyled buttons when finding the accent', () => {
    const page = '<header style="background-color:#aa0000">h</header><button style="background-color:#efefef">a</button><button style="background-color:#efefef">b</button><form><button style="background-color:#00aa00">c</button><button style="background-color:#00aa00">d</button></form>';
    expect(extract(body(page)).palette.accent).toBe('#aa0000');
  });

  it('ignores chrome colours barely different from the page', () => {
    const m = styled('body{background-color:#ffffff} a{color:#123456} nav{background-color:#f7f7f8}', '<nav>n</nav><p><a href="/x">L</a></p>');
    expect(m.palette.accent).toBe('#123456');
  });

  it('otherwise falls back to the link colour', () => {
    expect(styled('a{color:#123456}').palette.accent).toBe('#123456');
  });

  it('keeps run colours, flattening translucent ones over their backdrop', () => {
    const m = extract(body('<p style="color:rgba(0,0,0,0.5)">x</p>'));
    expect((m.blocks[0] as ParagraphBlock).runs[0].style.color).toBe('#808080');
  });

  it('notes block backgrounds that differ from the page', () => {
    const m = extract(body('<div style="background-color:#ff0000"><p>a</p></div><p>b</p>'));
    expect((m.blocks as ParagraphBlock[]).map((b) => b.background)).toEqual(['#ff0000', undefined]);
  });

  it('nudges an unreadable palette, but never the background', () => {
    const { palette } = styled('body{background-color:#000000;color:#010101}');
    expect(palette.background).toBe('#000000');
    expect(palette.text).not.toBe('#010101');
  });
});

describe('fonts and sizes', () => {
  it('records the family and size', () => {
    const m = extract(body('<p style="font-family:Georgia;font-size:20px">x</p>'));
    expect((m.blocks[0] as ParagraphBlock).runs[0].style).toMatchObject({ fontFamily: '"Georgia"', fontSizePx: 20 });
  });

  it('aliases site web fonts', () => {
    const dom = new JSDOM(body('<p style="font-family:Brand, sans-serif">x</p>'), { url: URL_ });
    const face = { family: 'Brand', alias: 'vb1-Brand', src: '/f', weight: '400', style: 'normal' };
    const m = extractSite(dom.window.document, URL_, baseMeta, [face]);
    expect((m.blocks[0] as ParagraphBlock).runs[0].style.fontFamily).toBe('"vb1-Brand", sans-serif');
  });

  it('takes body size from the most text, not the largest', () => {
    const m = extract(body(`<h1 style="font-size:60px">Hi</h1><p style="font-size:14px">${'word '.repeat(50)}</p><p style="font-size:30px">Big</p>`));
    expect(m.baseFontPx).toBe(14);
  });

  it('gives headings their conventional size when styles do not say', () => {
    const m = extract(body('<h1>x</h1>'));
    expect((m.blocks[0] as HeadingBlock).runs[0].style.fontSizePx).toBeGreaterThan(16);
  });

  it('prefers content over chrome when reading the scheme', () => {
    const m = extract(body('<style>nav a{color:#aa0000} main a{color:#006600}</style><nav><a href="/n">N</a></nav><main><a href="/m">M</a></main>'));
    expect(m.palette.link).toBe('#006600');
  });

  it('distinguishes heading and body fonts', () => {
    const m = extract(body('<style>h1{font-family:Impact} p{font-family:Arial}</style><h1>a</h1><p>b</p>'));
    expect(m.headingFont).toBe('"Impact"');
    expect(m.bodyFont).toBe('"Arial"');
  });
});

describe('links', () => {
  const link = (m: SiteModel, href: string) => m.links.find((l) => l.href === href);

  it('resolves and classifies roles', () => {
    const m = extract(body(`
      <nav><ul><li><a href="/nav">Nav</a></li></ul></nav>
      <p><a href="/alone">Alone</a></p>
      <p>Some <a href="/inline">inline</a> words</p>`));
    expect(link(m, 'https://site.test/nav')).toMatchObject({ role: 'nav', label: 'Nav' });
    expect(link(m, 'https://site.test/alone')).toMatchObject({ role: 'standalone', label: 'Alone' });
    expect(link(m, 'https://site.test/inline')).toMatchObject({ role: 'inline', label: 'inline' });
  });

  it('keeps inline links clickable in the text', () => {
    const m = extract(body('<p>Some <a href="/i">inline</a></p>'));
    expect((m.blocks[0] as ParagraphBlock).runs.find((r) => r.text === 'inline')?.href).toBe('https://site.test/i');
  });

  it('does not repeat the main navigation as text', () => {
    const m = extract(body('<nav><a href="/a">A</a><a href="/b">B</a></nav>'));
    expect(m.blocks).toEqual([]);
    expect(m.links.map((l) => l.role)).toEqual(['nav', 'nav']);
  });

  it('treats other header links as content, after the page itself', () => {
    const m = extract(body('<nav><a href="/a">A</a></nav><header><a href="/c">Sign in</a></header><p>Body</p>'));
    expect(link(m, 'https://site.test/c')?.role).toBe('standalone');
    expect((m.blocks as ParagraphBlock[]).map(text)).toEqual(['Body', 'Sign in']);
  });

  it('keeps header text that is not just links', () => {
    const m = extract(body('<header><p>Welcome to <a href="/a">A</a></p><h1>Title</h1></header>'));
    expect(m.blocks.map((b) => b.kind)).toEqual(['paragraph', 'heading']);
  });

  it('merges duplicates, keeping the strongest role and fragments out', () => {
    const m = extract(body('<p>See <a href="/a#x">here</a></p><nav><a href="/a#y">A</a></nav>'));
    expect(m.links).toHaveLength(1);
    expect(m.links[0].role).toBe('nav');
  });

  it.each([
    ['mailto', 'mailto:a@b.test'],
    ['javascript', 'javascript:alert(1)'],
    ['tel', 'tel:123'],
    ['fragment on this page', '#top'],
    ['this same page', '/page'],
  ])('does not treat %s as navigable', (_name, href) => {
    const m = extract(body(`<p><a href="${href}">x</a></p>`));
    expect(m.links).toEqual([]);
    expect((m.blocks[0] as ParagraphBlock).runs[0].href).toBeUndefined();
  });

  it('makes linked images doors carrying the image', () => {
    const m = extract(body('<a href="/gallery"><img src="/g.png" alt="Gallery" width="300" height="200"></a>'));
    expect(link(m, 'https://site.test/gallery')).toMatchObject({ role: 'standalone', label: 'Gallery', imageSrc: '/g.png' });
    expect(of(m, 'image')[0].href).toBe('https://site.test/gallery');
  });

  it('labels an image-only nav link from its alt text', () => {
    const m = extract(body('<nav><ul><li><a href="/x"><img src="/i.png" alt="Shop" width="20" height="20"></a></li></ul></nav>'));
    expect(link(m, 'https://site.test/x')).toMatchObject({ label: 'Shop', imageSrc: '/i.png' });
    expect(m.blocks).toEqual([]);
  });

  it('labels an unlabelled link with its hostname, but makes no door of it', () => {
    const m = extract(body('<nav><ul><li><a href="https://other.test/x"></a></li></ul></nav>'));
    expect(link(m, 'https://other.test/x')).toMatchObject({ label: 'other.test', role: 'standalone' });
  });

  it('follows links whose whole block sits inside an anchor', () => {
    const m = extract(body('<a href="/card"><div><p>Card text</p></div></a>'));
    expect((m.blocks[0] as ParagraphBlock).runs[0].href).toBe('https://site.test/card');
  });

  it('skips hidden links in nav lists', () => {
    const m = extract(body('<nav><ul><li style="display:none"><a href="/x">X</a></li></ul></nav>'));
    expect(m.links).toEqual([]);
  });

  it('treats list items that are one link as standalone', () => {
    const m = extract(body('<ul><li><a href="/x">X</a></li></ul>'));
    expect(link(m, 'https://site.test/x')?.role).toBe('standalone');
  });
});

describe('images', () => {
  it('uses attribute sizes without layout', () => {
    const m = extract(body('<img src="/a.png" alt="A" width="640" height="480">'));
    expect(m.blocks[0]).toEqual({ kind: 'image', src: '/a.png', alt: 'A', widthPx: 640, heightPx: 480 });
  });

  it('drops spacers and tracking pixels', () => {
    expect(extract(body('<img src="/t.gif" width="1" height="1">')).blocks).toEqual([]);
  });

  it('skips images with no source', () => {
    expect(extract(body('<img alt="x">')).blocks).toEqual([]);
  });

  it('keeps images of unknown size', () => {
    expect((extract(body('<img src="/a.png">')).blocks[0] as ImageBlock).widthPx).toBe(0);
  });

  it('finds images inside headings', () => {
    const m = extract(body('<h2><img src="/a.png" width="300" height="100">Words</h2>'));
    expect(m.blocks.map((b) => b.kind)).toEqual(['image', 'heading']);
  });

  it('keeps large inline SVGs as images', () => {
    const m = extract(body('<svg width="200" height="100"><rect width="200" height="100"/></svg>'));
    const image = m.blocks[0] as ImageBlock;
    expect(image.src).toMatch(/^data:image\/svg\+xml/);
    expect(decodeURIComponent(image.src)).toContain('xmlns');
  });

  it('ignores small inline SVGs, which are usually icons', () => {
    expect(extract(body('<svg width="16" height="16"></svg>')).blocks).toEqual([]);
  });

  it('includes CSS background images', () => {
    const m = extract(body('<div style="background-image:url(/hero.jpg)"><p>over</p></div>'));
    expect(m.blocks.map((b) => b.kind)).toEqual(['paragraph']);
    expect((m.blocks[0] as ParagraphBlock).box?.surface.image?.src).toBe('https://site.test/hero.jpg');
  });

  it('keeps a background image with nothing over it as a picture', () => {
    const m = extract(body('<div style="background-image:url(/hero.jpg)"></div>'));
    expect((m.blocks[0] as ImageBlock).src).toBe('https://site.test/hero.jpg');
  });
});

describe('site identity', () => {
  const doc = (html: string) => new JSDOM(body(html), { url: URL_ }).window.document;

  it('finds a hinted logo in the header first', () => {
    const d = doc('<img src="/logo-footer.png"><header><img src="/photo.png"><img class="site-logo" src="/main.png"></header>');
    expect(findLogoElement(d)?.getAttribute('src')).toBe('/main.png');
  });
  it('accepts a hint on the parent element', () => {
    const d = doc('<header><a class="brand"><img src="/m.png"></a></header>');
    expect(findLogoElement(d)?.getAttribute('src')).toBe('/m.png');
  });
  it('falls back to the first header image', () => {
    expect(findLogoElement(doc('<header><img src="/a.png"></header><img src="/b.png">'))?.getAttribute('src')).toBe('/a.png');
  });
  it('finds no logo in ordinary body images', () => {
    expect(findLogoElement(doc('<img src="/photo.png">'))).toBeNull();
  });

  it('uses the logo for the site, and does not repeat it as a picture', () => {
    const m = extract(body('<header><img class="logo" src="/l.png" alt="Brand" width="200" height="80"></header><p>x</p>'));
    expect(m.logo).toEqual({ src: '/l.png', alt: 'Brand', background: '#ffffff' });
    expect(of(m, 'image')).toEqual([]);
  });

  it('uses an inline SVG logo', () => {
    const m = extract(body('<header><svg class="logo" width="10" height="10"></svg></header>'));
    expect(m.logo?.src).toMatch(/^data:image\/svg/);
  });

  it('records the backdrop a logo was made for', () => {
    const m = extract(body('<header style="background-color:#0b0c0c"><img class="logo" src="/l.png"></header><p>x</p>'));
    expect(m.logo?.background).toBe('#0b0c0c');
  });

  it('keeps inherited paint on a serialised SVG, such as a currentColor logo', () => {
    const m = extract(body('<header style="color:#ffffff;background-color:#000000"><svg class="logo" width="10" height="10"><path fill="currentColor"/></svg></header>'));
    expect(decodeURIComponent(m.logo?.src ?? '')).toContain('color:rgb(255, 255, 255)');
  });

  it('then a large icon, any icon, then a social image', () => {
    const icons = [{ src: '/big.png', sizePx: 180 }, { src: '/small.png', sizePx: 16 }];
    expect(extract(body(''), { icons, ogImage: '/og.png' }).logo?.src).toBe('/big.png');
    expect(extract(body(''), { icons: icons.slice(1), ogImage: '/og.png' }).logo?.src).toBe('/small.png');
    expect(extract(body(''), { ogImage: '/og.png' }).logo?.src).toBe('/og.png');
    expect(extract(body('')).logo).toBeUndefined();
  });

  it('names the site from its title tag, then fallbacks', () => {
    expect(extract(body('<h1>H</h1>')).title).toBe('Site Title');
    expect(extract(body('<h1>H</h1>'), { title: '', siteName: 'Og Name' }).title).toBe('Og Name');
    expect(extract(body('<h1>H</h1>'), { title: '' }).title).toBe('H');
    expect(extract(body(''), { title: '' }).title).toBe('site.test');
  });
});

describe('finding the main navigation', () => {
  const roles = (m: SiteModel) => Object.fromEntries(m.links.map((l) => [l.label, l.role]));

  it('prefers a menu in the page header over others', () => {
    const m = extract(body('<nav><a href="/side">Side</a></nav><header><nav><a href="/top">Top</a></nav></header>'));
    expect(roles(m)).toEqual({ Side: 'standalone', Top: 'nav' });
  });

  it('prefers a menu labelled as the main one', () => {
    const m = extract(body('<nav><a href="/a">A</a></nav><nav aria-label="Main menu"><a href="/b">B</a></nav>'));
    expect(roles(m)).toEqual({ A: 'standalone', B: 'nav' });
  });

  it.each(['Breadcrumb', 'Pagination', 'Table of contents', 'Footer links', 'Language', 'Social'])('never takes a %s menu', (label) => {
    const m = extract(body(`<nav aria-label="${label}"><a href="/a">A</a></nav>`));
    expect(roles(m)).toEqual({ A: 'standalone' });
  });

  it('never takes a menu in the footer or a sidebar', () => {
    const m = extract(body('<footer><nav><a href="/f">F</a></nav></footer><aside><nav><a href="/s">S</a></nav></aside>'));
    expect(m.links.every((l) => l.role !== 'nav')).toBe(true);
  });

  it('keeps other menus as content, after the page itself', () => {
    const m = extract(body('<nav aria-label="Breadcrumb"><ul><li><a href="/c">Crumb</a></li></ul></nav><p>Body</p>'));
    expect(m.blocks.map((b) => b.kind)).toEqual(['paragraph', 'list']);
    expect(text((m.blocks[1] as ListBlock).items[0])).toBe('Crumb');
  });

  it('accepts role=navigation', () => {
    const m = extract(body('<div role="navigation"><a href="/a">A</a></div>'));
    expect(roles(m)).toEqual({ A: 'nav' });
    expect(m.blocks).toEqual([]);
  });

  it('uses a page header full of links when there is no menu element', () => {
    const m = extract(body('<header><a href="/a">A</a> <a href="/b">B</a></header><p>Body</p>'));
    expect(roles(m)).toEqual({ A: 'nav', B: 'nav' });
    expect((m.blocks as ParagraphBlock[]).map(text)).toEqual(['Body']);
  });

  it('adopts a line of links near the top when nothing else is available', () => {
    const m = extract(body('<div style="background-color:#ff6600;color:#000000"><a href="/a">new</a> | <a href="/b">past</a> | <a href="/c">ask</a></div><p>Words <a href="/d">here</a></p>'));
    expect(roles(m)).toMatchObject({ new: 'nav', past: 'nav', ask: 'nav', here: 'inline' });
    expect(m.style.nav.background).toBe('#ff6600');
    expect(m.style.header?.color).toBe('#ff6600');
  });

  it('does not mistake prose with some links for a menu', () => {
    const m = extract(body(`<p>${'plenty of ordinary words here '.repeat(6)}<a href="/a">a</a> <a href="/b">b</a> <a href="/c">c</a></p>`));
    expect(m.links.every((l) => l.role !== 'nav')).toBe(true);
  });

  it('skips skip links', () => {
    const m = extract(body('<a href="#main">Skip to main content</a><p><a href="/skip-rope">Skip rope</a></p>'));
    expect((m.blocks as ParagraphBlock[]).map(text)).toEqual(['Skip rope']);
  });
});

describe('text formatting', () => {
  const firstRun = (html: string) => (extract(body(html)).blocks[0] as ParagraphBlock).runs[0];

  it('keeps letter spacing, relative to the font size', () => {
    expect(firstRun('<p style="font-size:20px;letter-spacing:2px">x</p>').style.letterSpacingEm).toBeCloseTo(0.1);
  });
  it('leaves normal letter spacing out', () => {
    expect(firstRun('<p>x</p>').style.letterSpacingEm).toBeUndefined();
  });
  it('keeps pixel line heights, within reason', () => {
    expect(firstRun('<p style="font-size:10px;line-height:15px">x</p>').style.lineHeight).toBeCloseTo(1.5);
    expect(firstRun('<p style="font-size:10px;line-height:90px">x</p>').style.lineHeight).toBe(2.2);
  });
  it('keeps strikethrough', () => {
    expect(firstRun('<p style="text-decoration:line-through">x</p>').style.strike).toBe(true);
  });
  it('keeps text shadow', () => {
    expect(firstRun('<p style="text-shadow:1px 2px 3px #000000">x</p>').style.shadow).toMatchObject({ x: 1, y: 2, blur: 3 });
  });
  it('keeps inline backgrounds, such as code spans and highlights', () => {
    const m = extract(body('<p>a <code style="background-color:#112233;border-radius:4px">b</code></p>'));
    const code = (m.blocks[0] as ParagraphBlock).runs.find((r) => r.text === 'b');
    expect(code?.style).toMatchObject({ background: '#112233', backgroundRadiusPx: 4 });
  });
  it('splits runs when their decoration differs', () => {
    const m = extract(body('<p>a<span style="letter-spacing:3px">b</span></p>'));
    expect((m.blocks[0] as ParagraphBlock).runs).toHaveLength(2);
  });
});

describe('boxes', () => {
  const box = (html: string) => (extract(body(html)).blocks[0] as ParagraphBlock).box;

  it('reads a card: fill, border, radius and shadow', () => {
    const b = box('<div style="background-color:#112233;border:2px solid #ff0000;border-radius:8px;box-shadow:0 4px 10px #000000"><p>x</p></div>');
    expect(b).toMatchObject({ filled: true, radiusPx: 8, surface: { color: '#112233' } });
    expect(b?.edges.top).toEqual({ width: 2, color: '#ff0000' });
    expect(b?.shadow).toMatchObject({ y: 4, blur: 10 });
  });
  it('reads a single border, like an underlined heading', () => {
    const b = (extract(body('<h2 style="border-bottom:3px solid #00ff00">x</h2>')).blocks[0] as HeadingBlock).box;
    expect(b).toMatchObject({ filled: false, edges: { bottom: { width: 3, color: '#00ff00' } } });
    expect(b?.edges.top).toBeUndefined();
  });
  it('ignores borders set to none', () => {
    expect(box('<p style="border:0 none #ff0000">x</p>')).toBeUndefined();
  });
  it('gives blocks in one box the same id', () => {
    const m = extract(body('<div style="background-color:#112233"><p>a</p><p>b</p></div><div style="background-color:#112233"><p>c</p></div>'));
    const [a, b, c] = m.blocks as ParagraphBlock[];
    expect(a.box?.id).toBe(b.box?.id);
    expect(a.box?.id).not.toBe(c.box?.id);
  });
  it('reads a gradient', () => {
    const b = box('<div style="background-image:linear-gradient(90deg, #ff0000, #0000ff)"><p>x</p></div>');
    expect(b?.filled).toBe(true);
    expect(b?.surface.gradient?.angleDeg).toBe(90);
  });
  it('leaves plain text unboxed', () => {
    expect(box('<p>x</p>')).toBeUndefined();
  });
  it('reads margins for spacing', () => {
    const m = extract(body('<p style="margin-top:30px;margin-bottom:5px">x</p>'));
    expect(m.blocks[0]).toMatchObject({ marginTopPx: 30, marginBottomPx: 5 });
  });
});

describe('other formatting', () => {
  it('keeps the list marker style', () => {
    const m = extract(body('<ol style="list-style-type:upper-roman"><li style="list-style-type:upper-roman">a</li></ol>'));
    expect((m.blocks[0] as ListBlock).markerType).toBe('upper-roman');
  });
  it('keeps table cell fill, alignment and rule colour', () => {
    const m = extract(body('<table><tr><th>H</th></tr><tr><td style="background-color:#ff0000;text-align:right;border-bottom:1px solid #00ff00">a</td></tr></table>'));
    const table = m.blocks[0] as TableBlock;
    expect(table.rows[1].cellStyles?.[0]).toEqual({ background: '#ff0000', align: 'right' });
    expect(table.ruleColor).toBe('#00ff00');
  });
  it('keeps image corner radius and cropping', () => {
    const m = extract(body('<img src="/a.png" width="300" height="200" style="border-radius:9px;object-fit:cover">'));
    expect(m.blocks[0]).toMatchObject({ radiusPx: 9, cover: true });
  });
});

describe('site style', () => {
  const style = (html: string) => extract(body(html)).style;

  it('takes the walls from the page background', () => {
    const s = style('<style>body{background-color:#102030;background-image:url(/tile.png);background-size:40px 20px}</style><p>x</p>');
    expect(s.wall).toMatchObject({ color: '#102030', image: { src: 'https://site.test/tile.png', repeat: true, widthPx: 40, heightPx: 20 } });
  });
  it('notes an image that does not repeat', () => {
    expect(style('<style>body{background-image:url(/a.png);background-repeat:no-repeat}</style>').wall.image?.repeat).toBe(false);
  });
  it('reads the banner and footer surfaces', () => {
    const s = style('<header style="background-color:#aa0000">h</header><footer style="background-color:#00aa00">f</footer>');
    expect(s.header?.color).toBe('#aa0000');
    expect(s.footer?.color).toBe('#00aa00');
  });
  it('omits a banner no different from the page', () => {
    expect(style('<header>h</header>').header).toBeUndefined();
  });
  it('ignores headers inside articles', () => {
    expect(style('<article><header style="background-color:#aa0000">h</header></article>').header).toBeUndefined();
  });
  it('dresses doors like the main navigation', () => {
    const s = style('<header style="background-color:#222222"><nav><a href="/a" style="color:#ffcc00;font-family:Impact;font-weight:300">A</a></nav></header>');
    expect(s.nav).toEqual({ background: '#222222', color: '#ffcc00', fontFamily: '"Impact"', fontWeight: 300 });
  });
  it('falls back to the accent where the menu sits on the bare page', () => {
    const m = extract(body('<nav><a href="/a" style="color:#123456">A</a></nav>'), { themeColor: '#ff00aa' });
    expect(m.style.nav.background).toBe('#ff00aa');
  });
  it('keeps door text readable', () => {
    const s = style('<header style="background-color:#111111"><nav><a href="/a" style="color:#121212">A</a></nav></header>');
    expect(s.nav.color).toBe('#ffffff');
  });
  it('finds the commonest radius and border colour', () => {
    const s = style('<div style="border-radius:6px;border-bottom:1px solid #123123">a</div><div style="border-radius:6px;border-bottom:1px solid #123123">b</div><div style="border-radius:20px">c</div>');
    expect(s.radiusPx).toBe(6);
    expect(s.borderColor).toBe('#123123');
  });
  it('lists the colours used, leaving the page background out', () => {
    const s = style('<style>body{background-color:#ffffff}</style><div style="background-color:#aa0000">a</div><div style="background-color:#ffffff">b</div>');
    expect(s.swatches).toEqual(['#aa0000']);
  });
});

describe('forms', () => {
  it('reads an ordinary form as one form block, not poster words or links', () => {
    const m = extract(body('<p>Before</p><form action="/join" method="post"><h3>Sign up</h3><label for="email">Email</label><input id="email" name="email" type="email" required><button>Go</button><p>Fine print</p><a href="/in-form">Link</a></form><p>After</p>'));
    expect((m.blocks as ParagraphBlock[]).filter((b) => b.kind === 'paragraph').map(text)).toEqual(['Before', 'After']);
    const form = of(m, 'form')[0];
    expect(form).toMatchObject({ action: 'https://site.test/join', method: 'post', label: 'Go' });
    expect(form.controls).toMatchObject([
      { tag: 'input', type: 'email', name: 'email', label: 'Email', required: true },
      { tag: 'button', buttonType: 'submit', label: 'Go' },
    ]);
    expect(m.links).toEqual([]);
  });
  it('leaves search areas out, form or not', () => {
    const m = extract(body('<div role="search"><p>Find things</p></div><p>After</p>'));
    expect((m.blocks as ParagraphBlock[]).map(text)).toEqual(['After']);
  });
  it('makes no doors from a form in the navigation', () => {
    const m = extract(body('<nav><a href="/a">A</a><form action="/go"><a href="/f">F</a><button>Search</button></form></nav>'));
    expect(m.links.map((l) => l.label)).toEqual(['A']);
  });
  it('reads through a form wrapping the whole page, as some frameworks do', () => {
    const m = extract(body('<form><nav><a href="/a">A</a></nav><main><h1>Title</h1><p>Words</p><input></main></form>'));
    expect(m.blocks.map((b) => b.kind)).toEqual(['form', 'heading', 'paragraph']);
    expect(m.links[0].role).toBe('nav');
  });
});

describe('door candidates', () => {
  const navRoles = (html: string) => Object.fromEntries(extract(body(html)).links.map((l) => [l.label, l.role]));

  it('keeps account links out of the doors', () => {
    const roles = navRoles('<nav><a href="/news">News</a><a href="/login">Log in</a><a href="/x">Register</a><a href="/users/change-password">Password</a></nav>');
    expect(roles).toEqual({ News: 'nav', 'Log in': 'standalone', Register: 'standalone', Password: 'standalone' });
  });
  it('keeps button-like links and files out', () => {
    expect(navRoles('<nav><a href="/a">A</a><a href="/t" role="button">T</a><a href="/f.pdf">F</a></nav>')).toEqual({ A: 'nav', T: 'standalone', F: 'standalone' });
  });
  it('skips a menu with nothing but account links for one with content', () => {
    const m = extract(body('<header><nav id="main"><a href="/login">Log in</a><a href="/signup">Sign up</a></nav></header><nav><a href="/news">News</a></nav>'));
    expect(m.links.find((l) => l.label === 'News')?.role).toBe('nav');
    expect(m.links.filter((l) => l.role === 'nav')).toHaveLength(1);
  });
  it('adopts only the content links of a line of links', () => {
    const roles = navRoles('<div><a href="/new">new</a> | <a href="/past">past</a> | <a href="/ask">ask</a> | <a href="/submit">submit</a> | <a href="/login">login</a></div>');
    expect(roles).toMatchObject({ new: 'nav', past: 'nav', ask: 'nav' });
    expect(roles.submit).not.toBe('nav');
    expect(roles.login).not.toBe('nav');
  });
});

describe('link detail', () => {
  const nav = (html: string) => extract(body(`<nav>${html}</nav>`)).links[0];

  it('reads the title attribute', () => {
    expect(nav('<a href="/a" title="All about A">A</a>')).toMatchObject({ label: 'A', detail: 'All about A' });
  });
  it('reads an ARIA label', () => {
    expect(nav('<a href="/a" aria-label="Section A of the site">A</a>').detail).toBe('Section A of the site');
  });
  it('reads image alt text', () => {
    expect(nav('<a href="/a">A<img src="/i.png" alt="A pretty picture" width="20" height="20"></a>').detail).toBe('A pretty picture');
  });
  it('reads an SVG title', () => {
    expect(nav('<a href="/a">A<svg><title>An icon</title></svg></a>').detail).toBe('An icon');
  });
  it('skips words that just repeat the label', () => {
    expect(nav('<a href="/a" title="news" aria-label="News today">News today</a>').detail).toBeUndefined();
  });
  it('takes the first that adds something', () => {
    expect(nav('<a href="/a" title="Blog" aria-label="Our writing">Blog</a>').detail).toBe('Our writing');
  });
  it('labels an unlabelled link from these words, rather than its address', () => {
    expect(nav('<a href="https://other.test/x" title="Other things"></a>')).toMatchObject({ label: 'Other things' });
  });
  it('leaves detail out when there is none', () => {
    expect(nav('<a href="/a">A</a>').detail).toBeUndefined();
  });
  it('gives the page\'s own description to the site', () => {
    expect(extract(body('<p>x</p>'), { description: 'A summary' }).description).toBe('A summary');
    expect(extract(body('<p>x</p>')).description).toBeUndefined();
  });
});

describe('main content and inline logos', () => {
  const build = (html: string) => {
    const doc = new JSDOM(`<!doctype html><html><body>${html}</body></html>`).window.document;
    return { doc, site: extractSite(doc, 'https://a.test/', { title: 'T', icons: [] }, []) };
  };
  const long = 'Long enough to be the real content of the page, and to clear the minimum it takes to count as main content rather than a shell waiting for scripts to fill it, which needs a couple of hundred characters of words.';
  const words = (blocks: unknown) => JSON.stringify(blocks);

  it('puts <main> first, then what surrounds it', () => {
    const { blocks } = build(`<p>Banner notice</p><main><p>${long}</p></main><p>Afterwards</p>`).site;
    const all = words(blocks);
    expect(all.indexOf('Long enough')).toBeLessThan(all.indexOf('Banner notice'));
    expect(all.indexOf('Banner notice')).toBeLessThan(all.indexOf('Afterwards'));
  });
  it('keeps document order when there is no main content', () => {
    const { blocks } = build('<p>First</p><p>Second</p>').site;
    const all = words(blocks);
    expect(all.indexOf('First')).toBeLessThan(all.indexOf('Second'));
  });
  it('ignores a <main> that is only an empty shell', () => {
    expect(findMainContent(build('<main><p>Loading</p></main>').doc)).toBeNull();
  });
  it('accepts a short <main> that has an image', () => {
    expect(findMainContent(build('<main><img src="/a.png"></main>').doc)?.tagName).toBe('MAIN');
  });
  it('recognises role=main and common ids', () => {
    expect(findMainContent(build(`<div role="main">${long}</div>`).doc)?.getAttribute('role')).toBe('main');
    expect(findMainContent(build(`<div id="content">${long}</div>`).doc)?.id).toBe('content');
  });
  it('takes a lone <article>, but not one of a list of them', () => {
    expect(findMainContent(build(`<article>${long}</article>`).doc)?.tagName).toBe('ARTICLE');
    expect(findMainContent(build(`<article>${long}</article><article>${long}</article>`).doc)).toBeNull();
  });
  it('still finds a menu among the surroundings', () => {
    const { links } = build(`<p><a href="/a">Aaa</a> <a href="/b">Bbb</a> <a href="/c">Ccc</a></p><main><p>${long}</p></main>`).site;
    expect(links.filter((l) => l.role === 'nav').map((l) => l.label)).toEqual(['Aaa', 'Bbb', 'Ccc']);
  });
  it('offers the icons as fallbacks to a logo', () => {
    const doc = new JSDOM('<!doctype html><body><header><img class="logo" src="/l.png"></header>').window.document;
    const site = extractSite(doc, 'https://a.test/', { title: 'T', ogImage: '/og.png', icons: [{ src: '/big.png', sizePx: 128 }, { src: '/small.png', sizePx: 16 }] }, []);
    expect(site.logo?.src).toBe('/l.png');
    expect(site.logo?.fallbacks).toEqual(['/big.png', '/small.png', '/og.png']);
  });
  it('without a logo element, starts from the best icon', () => {
    const doc = new JSDOM('<!doctype html><body><p>x</p>').window.document;
    const site = extractSite(doc, 'https://a.test/', { title: 'T', icons: [{ src: '/small.png', sizePx: 16 }] }, []);
    expect(site.logo).toEqual({ src: '/small.png', alt: '' });
  });
  it('brings shared symbols along with an inline logo', () => {
    const doc = new JSDOM('<!doctype html><body><svg><symbol id="mark"><path d="M0 0"/></symbol></svg><header><svg class="logo"><use href="#mark"/></svg></header>').window.document;
    const svg = decodeURIComponent(extractSite(doc, 'https://a.test/', { title: 'T', icons: [] }, []).logo?.src ?? '');
    expect(svg).toContain('id="mark"');
    expect(svg).toContain('<path');
  });
});

describe('adverts', () => {
  const words = (html: string) => JSON.stringify(extract(`<!doctype html><body>${html}`).blocks);

  it('leaves out marked adverts', () => {
    expect(words('<p>Story.</p><div class="ad-slot"><p>Buy now</p></div>')).not.toContain('Buy now');
  });
  it('leaves out their leftover labels', () => {
    expect(words('<p>Story.</p><p>Advertisement</p>')).not.toContain('Advertisement');
  });
  it('keeps text that merely mentions advertising', () => {
    expect(words('<p>Advertisement standards are changing.</p>')).toContain('Advertisement standards');
  });
  it('leaves out images from ad networks', () => {
    expect(words('<img src="https://tpc.googlesyndication.com/a.png" width="600" height="400">')).not.toContain('googlesyndication');
  });
  it('does not make doors or links of them', () => {
    const { links } = extract('<!doctype html><body><p><a href="https://ad.doubleclick.net/x">Click me</a></p><div class="ads"><a href="/sale">Sale</a></div>');
    expect(links).toEqual([]);
  });
  it('keeps a page whose whole body is marked as having ads', () => {
    expect(words('<main class="has-ads"><p>The story.</p></main>')).toContain('The story.');
  });
  it('keeps an ordinary picture', () => {
    expect(words('<img src="https://example.com/ad.png" width="600" height="400" alt="Boots">')).toContain('Boots');
  });
});

describe('tag adapters', () => {
  const withTags = (html: string, adapters: readonly TagAdapter[]) =>
    extractSite(new JSDOM(html, { url: URL_ }).window.document, URL_, baseMeta, [], createTagRegistry(adapters));
  const inhibit = (...tags: string[]) => TAG_ADAPTERS.map((a) => (tags.includes(a.tag) ? { ...a, display: false } : a));

  it('finds an adapter for each tag it reads', () => {
    const tags = TAG_ADAPTERS.map((a) => a.tag);
    for (const tag of ['A', 'BR', 'H1', 'H6', 'UL', 'OL', 'BLOCKQUOTE', 'PRE', 'TABLE', 'IMG', 'SVG', 'HR', 'NAV', 'HEADER', 'SCRIPT']) expect(tags).toContain(tag);
  });

  it('leaves out an inhibited tag, with everything inside it', () => {
    const html = body('<h1>Kept</h1><h2>Gone <em>entirely</em></h2><p>Also kept</p><img src="/a.png" width="200" height="200">');
    const m = withTags(html, inhibit('H2', 'IMG'));
    expect(of(m, 'heading').map(text)).toEqual(['Kept']);
    expect(of(m, 'paragraph').map(text)).toEqual(['Also kept']);
    expect(of(m, 'image')).toEqual([]);
    expect(of(withTags(html, TAG_ADAPTERS), 'heading')).toHaveLength(2);
  });

  it('leaves out an inhibited tag within a line of text, and its links', () => {
    const m = withTags(body('<p>Read <a href="/next">this link</a> now</p>'), inhibit('A'));
    expect(of(m, 'paragraph').map(text)).toEqual(['Read now']);
    expect(m.links).toEqual([]);
  });

  it('can show a tag that is otherwise hidden', () => {
    const shown = TAG_ADAPTERS.map((a) => (a.tag === 'BUTTON' ? { ...a, display: true, extract: (el: Element, ctx: WalkContext, page: ExtractionContext) => page.walkChildren(el, ctx) } : a));
    expect(of(withTags(body('<div><button>Press me</button></div>'), shown), 'paragraph').map(text)).toEqual(['Press me']);
    expect(of(withTags(body('<div><button>Press me</button></div>'), TAG_ADAPTERS), 'paragraph')).toEqual([]);
  });

  it('reads a tag as soon as an adapter for it is added', () => {
    const html = body('<p>Before</p><aside-note>A note from the editor</aside-note>');
    const note = defineTag({
      tag: 'aside-note',
      display: true,
      breaksText: true,
      extract(el, ctx, page) {
        const raw: InlineRun[] = [];
        page.collectRuns(el, ctx.href, raw);
        page.emit({ kind: 'quote', runs: page.tidyRuns(raw), align: page.align(el) });
      },
    });
    expect(of(withTags(html, TAG_ADAPTERS), 'quote')).toEqual([]);
    expect(of(withTags(html, [...TAG_ADAPTERS, note]), 'quote').map(text)).toEqual(['A note from the editor']);
  });

  it('lets an adapter say what it contributes to a line of text', () => {
    const samp = defineTag({
      tag: 'SAMP',
      display: true,
      extract: () => {},
      inlineRuns: (el, href, page) => [{ text: `[${el.textContent}]`, style: page.textStyle(el), ...(href ? { href } : {}) }],
    });
    expect(of(withTags(body('<p>Output: <samp>Ready</samp> now</p>'), [...TAG_ADAPTERS, samp]), 'paragraph').map(text)).toEqual(['Output: [Ready] now']);
  });

  it('reads an element by the role it is given, when its own tag has no adapter', () => {
    const html = body('<div role="navigation"><a href="/one">One</a><a href="/two">Two</a></div><p>Content enough to be a page.</p>');
    expect(withTags(html, TAG_ADAPTERS).links.map((l) => l.role)).toEqual(['nav', 'nav']);
    // So inhibiting <nav> takes role="navigation" with it.
    expect(withTags(html, inhibit('NAV')).links).toEqual([]);
  });

  it('holds adapters to the contract', () => {
    expect(() => createTagRegistry([{ tag: 'IMG' } as unknown as TagAdapter])).toThrow(/display setting, an extract function/);
    expect(() => createTagRegistry([{ tag: '', display: true, extract: () => {} }])).toThrow(/tag name/);
    const img = TAG_ADAPTERS.find((a) => a.tag === 'IMG')!;
    expect(() => createTagRegistry([...TAG_ADAPTERS, { ...img, tag: 'img' }])).toThrow(/Two tag adapters are registered for <img>/);
  });
});

describe('lists of links, menus and cards', () => {
  const linksOf = (m: SiteModel) => of(m, 'links');
  const menu = (n: number, extra = '') => `<ul>${Array.from({ length: n }, (_, i) => `<li><a href="/p${i}">Page ${i}</a>${extra}</li>`).join('')}</ul>`;

  it('reads a list whose entries are each a link as a grid of them, in order', () => {
    const [grid] = linksOf(extract(body(menu(5))));
    expect(grid.items.map((i) => i.label)).toEqual(['Page 0', 'Page 1', 'Page 2', 'Page 3', 'Page 4']);
    expect(grid.items[0].href).toBe('https://site.test/p0');
    expect(of(extract(body(menu(5))), 'list')).toEqual([]);
  });

  it('leaves a short list of links, and a list of words with links in passing, as a list', () => {
    expect(linksOf(extract(body(menu(2))))).toEqual([]);
    const prose = '<ul><li>Read <a href="/a">the guide</a> before you set off on any of the longer walks</li><li>Pack water</li><li>Tell someone where you are going</li></ul>';
    expect(linksOf(extract(body(prose)))).toEqual([]);
    expect(of(extract(body(prose)), 'list')).toHaveLength(1);
  });

  it('allows a short unlinked entry, such as the page you are on, leaving it out', () => {
    const html = '<ul><li><a href="/a">A</a></li><li>Here</li><li><a href="/b">B</a></li><li><a href="/c">C</a></li></ul>';
    expect(linksOf(extract(body(html)))[0].items.map((i) => i.label)).toEqual(['A', 'B', 'C']);
  });

  it('keeps an entry with links to two places, or a nested menu, out of a grid', () => {
    expect(linksOf(extract(body('<ul><li><a href="/a">A</a> or <a href="/x">X</a></li><li><a href="/b">B</a></li><li><a href="/c">C</a></li></ul>')))).toEqual([]);
    expect(linksOf(extract(body('<ul><li><a href="/a">A</a><ul><li><a href="/a1">A1</a></li></ul></li><li><a href="/b">B</a></li><li><a href="/c">C</a></li></ul>')))).toEqual([]);
  });

  it('reads cards with their title, picture and blurb, all leading one way', () => {
    const card = (i: number) => `<li><a href="/g${i}"><img src="/c${i}.png" alt="Card ${i}" width="200" height="120"></a><h3><a href="/g${i}">Guide ${i}</a></h3><p>All about guide ${i}.</p></li>`;
    const [grid] = linksOf(extract(body(`<ul>${[1, 2, 3].map(card).join('')}</ul>`)));
    expect(grid.items[0]).toMatchObject({ href: 'https://site.test/g1', label: 'Guide 1', description: 'All about guide 1.' });
    expect(grid.items[0].imageSrc).toContain('/c1.png');
  });

  it('labels an icon-only link from what the page says about it', () => {
    const html = '<ul><li><a href="/a" aria-label="Home"><svg></svg></a></li><li><a href="/b" title="Search">⌕</a></li><li><a href="/c">C</a></li></ul>';
    expect(linksOf(extract(body(html)))[0].items.map((i) => i.label)).toEqual(['Home', '⌕', 'C']);
  });

  it('counts a grid\'s links as ways on, for doors elsewhere and the ignore rules', () => {
    const m = extract(body(menu(4)));
    expect(m.links.filter((l) => l.role === 'standalone').map((l) => l.label)).toEqual(['Page 0', 'Page 1', 'Page 2', 'Page 3']);
  });

  it('still makes the main menu doors, not a grid', () => {
    const m = extract(body(`<header><nav>${menu(4)}</nav></header><p>Content enough to be a page of its own.</p>`));
    expect(linksOf(m)).toEqual([]);
    expect(m.links.filter((l) => l.role === 'nav')).toHaveLength(4);
  });
});

describe('glossaries, questions and figures', () => {
  it('reads a <dl> as terms each with what they mean', () => {
    const [defs] = of(extract(body('<dl><dt>Cairn</dt><dd>A pile of stones.</dd><dt>Col</dt><dd>A low point.</dd><dd>Between peaks.</dd></dl>')), 'definitions');
    expect(defs.entries.map((e) => [text({ runs: e.term }), e.details.map((d) => text({ runs: d }))])).toEqual([
      ['Cairn', ['A pile of stones.']],
      ['Col', ['A low point.', 'Between peaks.']],
    ]);
  });

  it('reads pairs wrapped in <div>s, as HTML allows', () => {
    const [defs] = of(extract(body('<dl><div><dt>A</dt><dd>1</dd></div><div><dt>B</dt><dd>2</dd></div></dl>')), 'definitions');
    expect(defs.entries).toHaveLength(2);
  });

  it('reads a <details> as its question and answer, answer shown since it can\'t be opened', () => {
    const [qa] = of(extract(body('<details><summary>Do I need boots?</summary><p>Yes.</p><p>Really.</p></details>')), 'definitions');
    expect(text({ runs: qa.entries[0].term })).toBe('Do I need boots?');
    expect(qa.entries[0].details.map((d) => text({ runs: d }))).toEqual(['Yes.', 'Really.']);
  });

  it('keeps a figure\'s caption with its picture, not as a paragraph of its own', () => {
    const m = extract(body('<figure><img src="/a.png" width="400" height="300" alt="A"><figcaption>The ridge at dawn.</figcaption></figure>'));
    expect(text({ runs: of(m, 'image')[0].caption! })).toBe('The ridge at dawn.');
    expect(of(m, 'paragraph')).toEqual([]);
  });

  it('keeps the caption of a figure that isn\'t a picture as words after it', () => {
    const m = extract(body('<figure><blockquote><p>Words.</p></blockquote><figcaption>Someone</figcaption></figure>'));
    expect(of(m, 'quote')).toHaveLength(1);
    expect(of(m, 'paragraph').map(text)).toEqual(['Someone']);
  });
});

describe('inline marks', () => {
  const runsOfP = (inner: string) => of(extract(body(`<p>${inner}</p>`)), 'paragraph')[0].runs;

  it('marks superscript and subscript', () => {
    const runs = runsOfP('E = mc<sup>2</sup> and H<sub>2</sub>O');
    expect(runs.find((r) => r.text === '2' && r.style.baseline === 'super')).toBeDefined();
    expect(runs.find((r) => r.text === '2' && r.style.baseline === 'sub')).toBeDefined();
  });

  it('puts back the quotation marks a browser adds to <q>, single ones inside double', () => {
    expect(text({ runs: runsOfP('She said <q>go <q>now</q></q>.') })).toBe('She said “go ‘now’”.');
  });

  it('marks keys to be drawn as keys', () => {
    expect(runsOfP('Press <kbd>Esc</kbd>').find((r) => r.text === 'Esc')?.style.keycap).toBe(true);
  });
});

describe('menus that aren\'t lists', () => {
  it('makes a line of links in a secondary menu a grid of them, separators and all', () => {
    const m = extract(body('<p>Content enough to be a page of its own, with some words.</p><nav aria-label="Footer"><a href="/a">About</a> · <a href="/b">Blog</a> | <a href="/c">Contact us</a></nav>'));
    expect(of(m, 'links')[0].items.map((i) => i.label)).toEqual(['About', 'Blog', 'Contact us']);
  });
  it('leaves a menu with words of its own, or only two links, as words', () => {
    expect(of(extract(body('<nav aria-label="x"><a href="/a">About</a> and then <a href="/b">Blog</a> or <a href="/c">C</a></nav>')), 'links')).toEqual([]);
    expect(of(extract(body('<nav aria-label="x"><a href="/a">About</a> · <a href="/b">Blog</a></nav>')), 'links')).toEqual([]);
  });
});

describe('the fine print on hatches', () => {
  it('leaves out a title that only repeats the name, prefix and all, and keeps one that adds something', () => {
    const html = '<ul><li><a href="/a" title="Category:Cairns">Cairns</a></li><li><a href="/b" title="Stone towers in the Arctic">Inuksuk</a></li><li><a href="/c">C</a></li></ul>';
    const [grid] = of(extract(body(html)), 'links');
    expect(grid.items[0].detail).toBeUndefined();
    expect(grid.items[1].detail).toBe('Stone towers in the Arctic');
  });
});

describe('cards as real sites mark them up', () => {
  it('names a card by its headline, when its picture is a separate link to the same place', () => {
    const card = (i: number) => `<li><a href="/s${i}"><img src="/p${i}.png" alt="A picture of thing ${i}" width="200" height="120"></a><a href="/s${i}">Headline ${i}</a></li>`;
    const [grid] = of(extract(body(`<ul>${[1, 2, 3].map(card).join('')}</ul>`)), 'links');
    expect(grid.items.map((i) => i.label)).toEqual(['Headline 1', 'Headline 2', 'Headline 3']);
    // The picture's description isn't fine print on its own picture.
    expect(grid.items[0].detail).toBeUndefined();
  });
  it('leaves words hidden for screen readers out of a card\'s blurb', () => {
    const hidden = '<span style="position:absolute;width:1px;height:1px;overflow:hidden" hidden>Video, 1 minute</span>';
    const card = (i: number) => `<li><h3><a href="/s${i}">Story ${i}</a></h3>${hidden}<p>What happened ${i}.</p></li>`;
    const [grid] = of(extract(body(`<ul>${[1, 2, 3].map(card).join('')}</ul>`)), 'links');
    expect(grid.items[0].description).toBe('What happened 1.');
  });
});

describe('hover text on pictures', () => {
  const picture = (attrs: string) => of(extract(body(`<p>Some words to go with it.</p><img src="/c.png" width="400" height="300" ${attrs}>`)), 'image')[0];
  it('shows a picture\'s hover sentence as its caption, as xkcd\'s jokes are', () => {
    expect(text({ runs: picture('alt="Comic" title="The joke you would only see on hover."').caption! })).toBe('The joke you would only see on hover.');
  });
  it('leaves out a title that only names the picture, or repeats its alt text', () => {
    expect(picture('alt="Chart" title="Monthly figures"').caption).toBeUndefined();
    expect(picture('alt="A long description of the picture" title="A long description of the picture"').caption).toBeUndefined();
  });
  it('gives way to a figure\'s own caption', () => {
    const [image] = of(extract(body('<figure><img src="/c.png" width="400" height="300" title="Hover words that are a sentence."><figcaption>The real caption</figcaption></figure>')), 'image');
    expect(text({ runs: image.caption! })).toBe('The real caption');
  });
});

describe('xkcd, as a web comic marks itself up', () => {
  const xkcd = `
    <div id="topLeft"><ul>
      <li><a href="/archive">Archive</a></li><li><a href="https://what-if.xkcd.com">What If?</a></li>
      <li><a rel="author" href="/about">About</a></li>
      <li><a href="/atom.xml">Feed</a>&bull;<a href="/newsletter/">Email</a></li>
      <li><a href="https://twitter.com/xkcd/">TW</a>&bull;<a href="https://www.facebook.com/TheXKCD/">FB</a></li>
    </ul></div>
    <div id="ctitle">Metacleaner</div>
    <ul class="comicNav">
      <li><a href="/1/">|&lt;</a></li><li><a rel="prev" href="/3333/">&lt; Prev</a></li>
      <li><a href="//c.xkcd.com/random/comic/">Random</a></li><li><a rel="next" href="#">Next &gt;</a></li><li><a href="/">&gt;|</a></li>
    </ul>
    <div id="comic"><img src="/c.png" width="400" height="400" alt="Metacleaner" title="UPDATE: I am reading the manual and have learned something upsetting."></div>
    <p>Permanent link to this comic: https://xkcd.com/3334/ and some words to say what this page is about.</p>`;
  const url = 'https://xkcd.com/';
  const m = extract(body(xkcd), {}, url);

  it('reads the comic\'s paging links as paging, leaving out the ones that lead nowhere', () => {
    const pagers = m.links.filter((l) => l.role === 'pager').map((l) => [l.pager, new URL(l.href).pathname]);
    expect(pagers).toEqual([['first', '/1/'], ['prev', '/3333/'], ['random', '/random/comic/']]);
    // And they aren't words on the walls.
    expect(of(m, 'list').some((list) => list.items.some((item) => text(item).includes('Prev')))).toBe(false);
    expect(of(m, 'links').some((grid) => grid.items.some((item) => item.label.includes('Prev')))).toBe(false);
  });

  it('splits a menu entry of several links into one each, and takes the menu as the site\'s main menu', () => {
    const nav = m.links.filter((l) => l.role === 'nav').map((l) => l.label);
    expect(nav).toEqual(expect.arrayContaining(['Archive', 'What If?', 'About', 'TW', 'FB']));
    // Not shown again as a board: what can't be a door, the feed and the sign-up, stays on one.
    const left = of(m, 'links').flatMap((grid) => grid.items.map((item) => item.label));
    expect(left).not.toContain('Archive');
  });
});

describe('a top menu that isn\'t one', () => {
  it('leaves a list of links alone when it\'s the page\'s content, not a menu before it', () => {
    const m = extract(body('<ul><li><a href="/a">A</a></li><li><a href="/b">B</a></li><li><a href="/c">C</a></li></ul>'));
    expect(m.links.filter((l) => l.role === 'nav')).toEqual([]);
    expect(of(m, 'links')).toHaveLength(1);
  });
});
