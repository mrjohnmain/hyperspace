import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { extractSite } from '../../src/site/extract';
import {
  currentForAnchor,
  fillLinkTargetSemantics,
  collapseText,
  groupForAnchor,
  isMenuContext,
  linkSemantics,
  mergeLinkTarget,
  normaliseGroupLabel,
} from '../../src/site/navigation';
import type { PageMeta } from '../../src/site/sanitize';
import type { LinkGridBlock, LinkTarget, SiteModel } from '../../src/site/model';

const META: PageMeta = { title: 'Site', icons: [] };
const URL_ = 'https://site.test/page';

const extract = (html: string, url = URL_): SiteModel => {
  const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`, { url });
  return extractSite(dom.window.document, url, META, []);
};
const links = (model: SiteModel) => model.links;
const byHref = (model: SiteModel, href: string) => links(model).find((link) => link.href === `https://site.test${href}`);
const gridItems = (model: SiteModel) => (model.blocks.find((block) => block.kind === 'links') as LinkGridBlock | undefined)?.items;

describe('navigation label normalisation and current items', () => {
  it('collapses rendered whitespace and accepts only coarse visible labels', () => {
    expect(collapseText(null)).toBe('');
    expect(collapseText(undefined)).toBe('');
    expect(collapseText('  A\n\t B  ')).toBe('A B');
    expect(normaliseGroupLabel('  A\n\t B  ')).toBe('A B');
    expect(normaliseGroupLabel('')).toBeUndefined();
    expect(normaliseGroupLabel('   ')).toBeUndefined();
    expect(normaliseGroupLabel('x'.repeat(80))).toBe('x'.repeat(80));
    expect(normaliseGroupLabel('x'.repeat(81))).toBeUndefined();
  });

  it('reads only an explicit non-false aria-current on a visible link', () => {
    const dom = new JSDOM('<a id="yes" href="/a" aria-current="page">A</a><a id="empty" href="/b" aria-current="">B</a><a id="false" href="/c" aria-current=" FALSE ">C</a><a id="missing" href="/d">D</a><a id="hidden" hidden href="/e" aria-current="true">E</a>');
    const document = dom.window.document;
    expect(currentForAnchor(document.querySelector('#yes')!)).toBe(true);
    expect(currentForAnchor(document.querySelector('#empty')!)).toBe(true);
    expect(currentForAnchor(document.querySelector('#false')!)).toBe(false);
    expect(currentForAnchor(document.querySelector('#missing')!)).toBe(false);
    expect(currentForAnchor(document.querySelector('#hidden')!)).toBe(false);
    expect(linkSemantics(document.querySelector('#yes')!)).toEqual({ current: true });
  });

  it('uses a supplied visibility/text reader, including transform output, rather than raw text', () => {
    const dom = new JSDOM('<nav><h2><span>department</span></h2><ul><li><a id="a" href="/a">A</a></li></ul></nav>');
    const a = dom.window.document.querySelector('#a')!;
    expect(groupForAnchor(a, { visible: () => true, text: (el) => el.textContent?.toUpperCase() ?? '' })).toBe('DEPARTMENT');
    expect(groupForAnchor(a, { visible: () => false, text: () => 'Department' })).toBeUndefined();
    expect(isMenuContext(a)).toBe(true);
    expect(isMenuContext(dom.window.document.querySelector('ul')!)).toBe(true);
  });
});

describe('explicit navigation structure', () => {
  it('preserves nested parent structure at each depth, without flattening descendants into top-level groups', () => {
    const m = extract(`<nav aria-label="Main"><ul>
      <li><a href="/food">Food</a><ul>
        <li><a href="/fresh">Fresh</a><ul><li><a href="/milk">Milk</a></li></ul></li>
        <li><a href="/cupboard">Cupboard</a></li>
      </ul></li>
      <li><a href="/help">Help</a></li>
    </ul></nav>`);
    expect(byHref(m, '/food')).toMatchObject({ role: 'nav', label: 'Food' });
    expect(byHref(m, '/food')?.group).toBeUndefined();
    expect(byHref(m, '/fresh')).toMatchObject({ role: 'nav', group: 'Food' });
    expect(byHref(m, '/milk')).toMatchObject({ role: 'nav', group: 'Fresh' });
    expect(byHref(m, '/cupboard')).toMatchObject({ role: 'nav', group: 'Food' });
    expect(byHref(m, '/help')?.group).toBeUndefined();
  });

  it('uses explicit visible section headings for entries, and stops them at the next section', () => {
    const m = extract(`<nav><h2>Departments</h2><ul><li><a href="/fresh">Fresh</a></li><li><a href="/toys">Toys</a></li></ul><p>Introductory words</p><h2>Support</h2><ul><li><a href="/delivery">Delivery</a></li><li><a href="/returns">Returns</a></li></ul></nav>`);
    expect(byHref(m, '/fresh')?.group).toBe('Departments');
    expect(byHref(m, '/toys')?.group).toBe('Departments');
    expect(byHref(m, '/delivery')?.group).toBe('Support');
    expect(byHref(m, '/returns')?.group).toBe('Support');
  });

  it('reads role headings, summary labels, and nearby plain menu labels, but not arbitrary ARIA labels', () => {
    const withRole = extract('<nav><div role="heading" aria-level="2">Departments</div><ul><li><a href="/fresh">Fresh</a></li></ul></nav>');
    expect(byHref(withRole, '/fresh')?.group).toBe('Departments');
    const withSummary = extract('<nav><details open><summary>Departments</summary><ul><li><a href="/fresh">Fresh</a></li></ul></details></nav>');
    expect(byHref(withSummary, '/fresh')?.group).toBe('Departments');
    const withSpan = extract('<nav><span>Departments</span><ul><li><a href="/fresh">Fresh</a></li><li><a href="/toys">Toys</a></li><li><a href="/books">Books</a></li></ul></nav>');
    expect(byHref(withSpan, '/fresh')?.group).toBe('Departments');
    const ariaOnly = extract('<nav aria-label="Departments"><ul><li><a href="/fresh">Fresh</a></li></ul></nav>');
    expect(byHref(ariaOnly, '/fresh')?.group).toBeUndefined();
    const labelOnLink = extract('<nav><ul><li><a href="/fresh" aria-label="Fresh produce">Fresh</a></li></ul></nav>');
    expect(byHref(labelOnLink, '/fresh')?.group).toBeUndefined();
  });

  it('reads nested menu structures that are not lists, in navigation only', () => {
    const m = extract('<nav><div class="item"><a href="/food">Food</a><div class="panel"><a href="/fresh">Fresh</a><a href="/pasta">Pasta</a></div></div><a href="/help">Help</a></nav>');
    expect(byHref(m, '/food')?.group).toBeUndefined();
    expect(byHref(m, '/fresh')?.group).toBe('Food');
    expect(byHref(m, '/pasta')?.group).toBe('Food');
    expect(byHref(m, '/help')?.group).toBeUndefined();
    const body = extract('<main><div><a href="/food">Food</a><div><h3>Fresh</h3></div></div></main>');
    expect(byHref(body, '/food')?.group).toBeUndefined();
  });

  it('keeps nested-parent labels that are only available as real links or headings, and ignores scripts/templates', () => {
    const m = extract(`<nav><ul><li><h3>Food</h3><p>Current offers</p><ul><li><a href="/fresh">Fresh</a></li></ul></li>
      <li><a href="/help">Help</a><ul><li><a href="/delivery">Delivery</a></li></ul></li>
      <li><script>Hidden menu name</script><a href="/sale">Sale</a><ul><li><a href="/clearance">Clearance</a></li></ul></li></ul></nav>`);
    expect(byHref(m, '/fresh')?.group).toBe('Food');
    expect(byHref(m, '/delivery')?.group).toBe('Help');
    expect(byHref(m, '/clearance')?.group).toBe('Sale');
    const styled = extract('<nav><ul><li><span style="text-transform:uppercase">Food</span><ul><li><a href="/fresh">Fresh</a></li></ul></li></ul></nav>');
    expect(byHref(styled, '/fresh')?.group).toBe('FOOD');
  });

  it('ignores hidden headings, parents and nested lists instead of lending their labels to visible links', () => {
    const m = extract(`<nav>
      <h2 hidden>Hidden department</h2><ul><li><a href="/hidden-heading">Visible A</a></li></ul>
      <h2 aria-hidden="true">Also hidden</h2><ul><li><a href="/aria-heading">Visible B</a></li></ul>
      <ul><li style="display:none"><a href="/hidden-parent">Invisible parent</a><ul><li><a href="/hidden-child">Invisible child</a></li></ul></li><li><a href="/visible-parent">Visible parent</a><ul><li><a href="/visible-child">Visible child</a></li></ul></li></ul>
      <ul><li><a href="/shown">Shown</a><ul hidden><li><a href="/hidden-nested">Hidden nested</a></li></ul></li></ul>
    </nav>`);
    expect(byHref(m, '/hidden-heading')?.group).toBeUndefined();
    expect(byHref(m, '/aria-heading')?.group).toBeUndefined();
    expect(byHref(m, '/hidden-parent')).toBeUndefined();
    expect(byHref(m, '/hidden-child')).toBeUndefined();
    expect(byHref(m, '/visible-child')?.group).toBe('Visible parent');
    expect(byHref(m, '/hidden-nested')).toBeUndefined();
  });

  it('does not borrow card titles, blurbs or earlier card headings as groups for card links', () => {
    const m = extract(`<ul>${[1, 2, 3].map((n) => `<li><a href="/s${n}"><img src="/s${n}.jpg" alt="Story ${n}" width="200" height="120"></a><h3><a href="/s${n}">Story ${n}</a></h3><p>What story ${n} is about</p></li>`).join('')}</ul>`);
    for (const n of [1, 2, 3]) expect(byHref(m, `/s${n}`)?.group).toBeUndefined();
    expect(gridItems(m)?.map((item) => item.group)).toEqual([undefined, undefined, undefined]);
    const board = extract(`<div>${[1, 2, 3].map((n) => `<section class="story"><a href="/b${n}"><img src="/b${n}.jpg" alt="Story ${n}"></a><div><h3>Story ${n}</h3><p>About</p><div><a href="/b${n}">Read more</a></div></div></section>`).join('')}</div>`);
    expect(byHref(board, '/b1')?.group).toBeUndefined();
    expect(byHref(board, '/b2')?.group).toBeUndefined();
    expect(byHref(board, '/b3')?.group).toBeUndefined();
  });

  it('leaves overlong visible headings out rather than turning prose into a category', () => {
    const long = 'A very long seasonal department heading that runs well past the limit used for coarse navigation groups because menus should stay glanceable';
    const m = extract(`<nav><h2>${long}</h2><ul><li><a href="/fresh">Fresh</a></li></ul><h2>Short</h2><ul><li><a href="/toys">Toys</a></li></ul></nav>`);
    expect(byHref(m, '/fresh')?.group).toBeUndefined();
    expect(byHref(m, '/toys')?.group).toBe('Short');
  });
});

describe('link grids and headers', () => {
  it('carries explicit list-section groups onto LinkTargets and LinkGridBlock entries', () => {
    const m = extract('<main><section><h2>Categories</h2><ul><li><a href="/fresh">Fresh</a></li><li><a href="/toys">Toys</a></li><li><a href="/books">Books</a></li></ul></section></main>');
    for (const href of ['/fresh', '/toys', '/books']) expect(byHref(m, href)).toMatchObject({ role: 'standalone', group: 'Categories' });
    expect(gridItems(m)?.map(({ href, group }) => [href, group])).toEqual([
      ['https://site.test/fresh', 'Categories'],
      ['https://site.test/toys', 'Categories'],
      ['https://site.test/books', 'Categories'],
    ]);
  });

  it('uses the same structure when a page header is the main navigation, without a nav element', () => {
    const m = extract('<header><h2>Shop</h2><ul><li><a href="/fresh">Fresh</a></li><li><a href="/toys">Toys</a></li><li><a href="/books">Books</a></li></ul></header><main><p>Content enough to be a page of its own, yes.</p></main>');
    expect(m.links.map((link) => [link.label, link.role, link.group])).toEqual([
      ['Fresh', 'nav', 'Shop'], ['Toys', 'nav', 'Shop'], ['Books', 'nav', 'Shop'],
    ]);
    expect(gridItems(m)?.map((item) => item.group)).toEqual(['Shop', 'Shop', 'Shop']);
  });

  it('keeps groups for links in secondary navigation lists, without promoting them to doors', () => {
    const m = extract('<main><h1>Title</h1><p>Content enough to be a page.</p></main><nav aria-label="Footer links"><h2>Help</h2><ul><li><a href="/delivery">Delivery</a></li><li><a href="/returns">Returns</a></li><li><a href="/contact">Contact</a></li></ul></nav>');
    expect(m.links.map((link) => [link.label, link.role, link.group])).toEqual(
      expect.arrayContaining([['Delivery', 'standalone', 'Help'], ['Returns', 'standalone', 'Help'], ['Contact', 'standalone', 'Help']]),
    );
    expect(m.links.filter((link) => link.role === 'nav')).toEqual([]);
  });

  it('groups a line of links adopted as a menu when its list has an explicit section heading', () => {
    const long = 'A paragraph with enough words to make this page have real content before the menu is adopted as navigation for this test.';
    const m = extract(`<ul><li><a href="/a">A</a></li><li><a href="/b">B</a></li><li><a href="/c">C</a></li></ul><main><p>${long}</p></main>`);
    expect(m.links.filter((link) => link.role === 'nav').map((link) => link.label)).toEqual(['A', 'B', 'C']);
    expect(m.links.every((link) => link.group === undefined)).toBe(true);
    const withHeading = extract(`<h2>Things</h2><p><a href="/a">A</a> · <a href="/b">B</a> · <a href="/c">C</a></p><main><p>${long}</p></main>`);
    expect(withHeading.links.filter((link) => link.role === 'nav').map((link) => [link.label, link.group])).toEqual([['A', 'Things'], ['B', 'Things'], ['C', 'Things']]);
  });

  it('uses image alt for an icon-only navigation link and still derives its group', () => {
    const m = extract('<nav><h2>Shop</h2><a href="/fresh" aria-label="Fresh food" aria-current="page"></a></nav>');
    expect(byHref(m, '/fresh')).toMatchObject({ role: 'nav', label: 'Fresh food', group: 'Shop', current: true });
  });
});

describe('current items in extracted navigation', () => {
  it('keeps aria-current on surviving navigation links, grids, and image links, but not on boolean false', () => {
    const m = extract(`<nav><ul><li><a href="/fresh" aria-current="page">Fresh</a></li><li><a href="/toys" aria-current="false">Toys</a></li><li><a href="/books" aria-current>Books</a></li></ul></nav>`);
    expect(byHref(m, '/fresh')?.current).toBe(true);
    expect(byHref(m, '/toys')?.current).toBeUndefined();
    expect(byHref(m, '/books')?.current).toBe(true);
    const grid = extract('<ul><li><a href="/fresh" aria-current="step">Fresh</a></li><li><a href="/toys">Toys</a></li><li><a href="/books">Books</a></li></ul>');
    expect(gridItems(grid)?.map((item) => [item.label, item.current])).toEqual([['Fresh', true], ['Toys', undefined], ['Books', undefined]]);
    expect(byHref(grid, '/fresh')?.current).toBe(true);
    const image = extract('<nav><ul><li><a href="/fresh" aria-current="location"><img src="/fresh.png" alt="Fresh" width="20" height="20"></a></li></ul></nav>');
    expect(byHref(image, '/fresh')).toMatchObject({ role: 'nav', current: true, imageSrc: '/fresh.png' });
  });

  it('does not manufacture a current-page LinkTarget for the page itself, because self links are not navigable', () => {
    const m = extract('<nav><a href="/page" aria-current="page">This page</a><a href="/page#section" aria-current="true">Section</a><a href="/other" aria-current="page">Other</a></nav>', 'https://site.test/page');
    expect(links(m).map((link) => link.label)).toEqual(['Other']);
    expect(byHref(m, '/other')?.current).toBe(true);
  });
});

describe('navigation branch corners', () => {
  const doc = (html: string) => new JSDOM(`<!doctype html><body>${html}</body>`).window.document;
  const targetOf = (html: string) => {
    const d = doc(html);
    return d.querySelector('#t') as Element;
  };
  const groupOf = (html: string) => groupForAnchor(targetOf(html));

  it('defaults visibility and text reading to displayed content, skipping hidden descendants and non-content tags', () => {
    expect(groupOf('<nav><h2><span style="display:none">Secret </span>Departments</h2><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBe('Departments');
    expect(groupOf('<nav><h2><script>Secret </script>Departments</h2><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBe('Departments');
    expect(groupOf('<nav><h2><style>.x{color:red}</style>Departments</h2><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBe('Departments');
    expect(groupOf('<nav><h2><template>Secret </template>Departments</h2><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBe('Departments');
    expect(groupOf('<nav><h2><noscript>Secret </noscript>Departments</h2><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBe('Departments');
    expect(groupOf('<nav><h2><!-- hidden -->Departments</h2><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBe('Departments');
    expect(groupOf('<nav><h2><span style="visibility:hidden">Secret</span>Departments</h2><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBe('Departments');
    expect(groupOf('<nav><h2><span style="visibility:collapse">Secret</span>Departments</h2><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBe('Departments');
    expect(groupOf('<nav><h2 hidden>Departments</h2><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBeUndefined();
    expect(groupOf('<nav><h2 aria-hidden="true">Departments</h2><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBeUndefined();
    const hiddenTarget = targetOf('<nav><h2>Departments</h2><ul><li><a id="t" hidden href="/a">A</a></li></ul></nav>');
    expect(groupForAnchor(hiddenTarget)).toBeUndefined();
    expect(currentForAnchor(hiddenTarget)).toBe(false);
  });

  it('detects page headers versus article headers, and all navigation roles', () => {
    const header = targetOf('<header><nav><ul><li><a id="t" href="/a">A</a></li></ul></nav></header>');
    expect(isMenuContext(header)).toBe(true);
    const article = targetOf('<article><header><a id="t" href="/a">A</a></header></article>');
    expect(isMenuContext(article)).toBe(false);
    const aside = targetOf('<aside><header><a id="t" href="/a">A</a></header></aside>');
    expect(isMenuContext(aside)).toBe(false);
    const banner = targetOf('<div role="banner"><a id="t" href="/a">A</a></div>');
    expect(isMenuContext(banner)).toBe(true);
    const roleNav = targetOf('<div role="navigation"><a id="t" href="/a">A</a></div>');
    expect(isMenuContext(roleNav)).toBe(true);
    const menu = targetOf('<div role="menu"><a id="t" href="/a">A</a></div>');
    expect(isMenuContext(menu)).toBe(true);
    const menubar = targetOf('<div role="menubar"><a id="t" href="/a">A</a></div>');
    expect(isMenuContext(menubar)).toBe(true);
    expect(isMenuContext(targetOf('<main><a id="t" href="/a">A</a></main>'))).toBe(false);
  });

  it('picks the first real heading/link in a nested menu item, ignores later labels and hidden ones, and uses plain labels only for list items', () => {
    expect(groupOf('<nav><ul><li><h3>Food</h3><h3>Later</h3><ul><li><a id="t" href="/a">A</a></li></ul></li></ul></nav>')).toBe('Food');
    expect(groupOf('<nav><ul><li><a href="/food">Food</a><a href="/sale">Sale</a><ul><li><a id="t" href="/a">A</a></li></ul></li></ul></nav>')).toBe('Food');
    expect(groupOf('<nav><ul><li><a href="/hidden" style="display:none">Hidden</a><a href="/food">Food</a><ul><li><a id="t" href="/a">A</a></li></ul></li></ul></nav>')).toBe('Food');
    expect(groupOf('<nav><ul><li><a href="/later">Later</a><ul><li><a id="t" href="/a">A</a></li></ul><span>After</span></li></ul></nav>')).toBe('Later');
    expect(groupOf('<nav><ul><li> Food department <ul><li><a id="t" href="/a">A</a></li></ul></li></ul></nav>')).toBe('Food department');
    expect(groupOf('<nav><div><span>Plain department</span><div><a id="t" href="/a">A</a></div></div></nav>')).toBe('Plain department');
    expect(groupOf('<nav><div><a href="/food">Food</a><div><a id="t" href="/a">A</a></div></div></nav>')).toBe('Food');
    expect(groupOf('<nav><div><a href="/food">Food</a><a id="t" href="/a">Peer</a></div></nav>')).toBeUndefined();
    expect(groupOf('<nav><div role="group"><a href="/food">Food</a><div><a id="t" href="/a">A</a></div></div></nav>')).toBe('Food');
  });

  it('handles nested role menus, details, and labels via actual group markup', () => {
    expect(groupOf('<div role="menu"><div role="menuitem"><a href="/food">Food</a><div role="menu"><a role="menuitem" id="t" href="/a">A</a></div></div></div>')).toBe('Food');
    expect(groupOf('<nav><details open><summary>Food</summary><ul><li><a id="t" href="/a">A</a></li></ul></details></nav>')).toBe('Food');
    expect(groupOf('<nav><dl><dt>Food</dt><dd><a id="t" href="/a">A</a></dd></dl></nav>')).toBe('Food');
    expect(groupOf('<main><dl><dt>Food</dt><dd><a id="t" href="/a">A</a></dd></dl></main>')).toBeUndefined();
    expect(groupOf('<nav><ul><li><details><summary>Food</summary><a id="t" href="/a">A</a></details></li></ul></nav>')).toBe('Food');
  });

  it('reads headings from a previous sibling, including wrapped and grouped headings, and skips non-heading siblings', () => {
    expect(groupOf('<nav><div><h2>Food</h2><p>Description</p></div><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBe('Food');
    expect(groupOf('<nav><div><p>No heading</p></div><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBe('No heading');
    expect(groupOf('<main><div><p>No heading</p></div><ul><li><a id="t" href="/a">A</a></li></ul></main>')).toBeUndefined();
    expect(groupOf('<nav><hgroup><h2>Food</h2><p>Description</p></hgroup><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBe('Food');
    expect(groupOf('<nav><dl><dt>Food</dt><dd><a id="t" href="/a">A</a></dd></dl></nav>')).toBe('Food');
    expect(groupOf('<nav><figure><figcaption>Food</figcaption></figure><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBeUndefined();
    expect(groupOf('<nav><div><h2 hidden>Food</h2><h2>Real</h2></div><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBe('Real');
  });

  it('accepts nearby links as menu labels only for container children, and plain labels only without interactive content', () => {
    expect(groupOf('<nav><a href="/shop">Shop</a><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBe('Shop');
    expect(groupOf('<nav><a href="/shop">Shop</a><a href="/other">Other</a><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBe('Other');
    expect(groupOf('<nav><span>Shop <a href="/other">inside</a></span><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBeUndefined();
    expect(groupOf('<nav><div><img src="/x.png" alt="Shop">Shop</div><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBeUndefined();
    expect(groupOf('<nav><p>Shop</p><a id="t" href="/a">A</a></nav>')).toBeUndefined();
    expect(groupOf('<nav><ul><li><a href="/shop">Shop</a></li><li><a id="t" href="/a">A</a></li></ul></nav>')).toBeUndefined();
    expect(groupOf('<main><p>Shop</p><ul><li><a id="t" href="/a">A</a></li></ul></main>')).toBeUndefined();
    expect(groupOf('<nav><span>Shop</span><section><a id="t" href="/a">A</a></section></nav>')).toBe('Shop');
  });

  it('recognises link-only lines as navigation labels even outside a nav element, but not prose', () => {
    expect(groupOf('<main><h2>Things</h2><p><a href="/a">A</a> · <a id="t" href="/b">B</a> · <a href="/c">C</a></p></main>')).toBe('Things');
    expect(groupOf('<main><h2>Things</h2><p>Read <a id="t" href="/a">A</a> and more</p></main>')).toBeUndefined();
  });

  it('finds link-only lines with images and hidden links filtered, and rejects separator-only labels', () => {
    expect(groupOf('<main><h2>Things</h2><p><a href="/a">A</a><span style="display:none">Hidden</span> · <a id="t" href="/b">B</a></p></main>')).toBe('Things');
    expect(groupOf('<main><h2>Things</h2><p><a href="/a" style="display:none">Hidden</a> · <a id="t" href="/b">B</a></p></main>')).toBe('Things');
  });

  it('merges current state from any occurrence and normalises false/undefined values', () => {
    const target = (role: LinkTarget['role'], extra: Partial<LinkTarget> = {}): LinkTarget => ({ href: 'https://site.test/a', label: 'A', role, ...extra });
    expect(mergeLinkTarget(target('inline', { current: true }), target('nav')).current).toBe(true);
    expect(mergeLinkTarget(target('nav', { current: false }), target('inline', { current: false })).current).toBeUndefined();
    expect(fillLinkTargetSemantics(target('nav', { current: false }), { current: true }).current).toBe(true);
    expect(fillLinkTargetSemantics(target('nav', { current: true }), { current: false }).current).toBe(true);
  });
});

describe('link target merging', () => {
  const link = (role: LinkTarget['role'], group?: string, extra: Partial<LinkTarget> = {}): LinkTarget => ({ href: 'https://site.test/a', label: 'A', role, ...(group ? { group } : {}), ...extra });

  it('lets a stronger role own its group, even when that menu occurrence has no group', () => {
    const inline = link('inline', 'Articles');
    const nav = link('nav');
    expect(mergeLinkTarget(inline, nav)).toMatchObject({ role: 'nav' });
    expect(mergeLinkTarget(inline, nav).group).toBeUndefined();
    expect(mergeLinkTarget(link('standalone', 'Features'), link('pager', 'Later'))).toMatchObject({ role: 'pager', group: 'Later' });
    expect(mergeLinkTarget(link('pager', 'Earlier', { pager: 'prev' }), link('nav'))).toMatchObject({ role: 'pager', group: 'Earlier', pager: 'prev' });
  });

  it('keeps the first group at equal or weaker role ranks, and fills only a missing group', () => {
    expect(mergeLinkTarget(link('nav', 'First'), link('nav', 'Second')).group).toBe('First');
    expect(mergeLinkTarget(link('nav'), link('nav', 'Second')).group).toBe('Second');
    expect(mergeLinkTarget(link('nav', 'Canonical'), link('inline', 'Other')).group).toBe('Canonical');
    expect(mergeLinkTarget(link('inline'), link('standalone', 'Board')).group).toBe('Board');
    expect(mergeLinkTarget(link('inline', 'Text'), link('standalone')).role).toBe('standalone');
    expect(mergeLinkTarget(link('inline', 'Text'), link('standalone')).group).toBeUndefined();
  });

  it('normalises groups, fills hostname labels and images, and merges current items by OR', () => {
    const existing: LinkTarget = { href: 'https://site.test/a', label: 'site.test', role: 'inline', group: '  Department   A  ', current: false };
    const arriving: LinkTarget = { href: 'https://site.test/a#frag', label: 'Useful label', role: 'nav', group: 'x'.repeat(81), imageSrc: '/a.png', current: true, pager: 'next' };
    expect(mergeLinkTarget(existing, arriving)).toEqual({ href: 'https://site.test/a', label: 'Useful label', role: 'nav', imageSrc: '/a.png', pager: 'next', current: true });
    expect(mergeLinkTarget({ ...existing, current: true }, { ...arriving, current: false, group: 'Sales' }).current).toBe(true);
    expect(fillLinkTargetSemantics({ href: 'https://site.test/a', label: 'A', role: 'inline', current: true }, { group: 'G' })).toMatchObject({ group: 'G', current: true });
    expect(fillLinkTargetSemantics({ href: 'https://site.test/a', label: 'A', role: 'inline', group: 'Keep' }, { group: 'Other' }).group).toBe('Keep');
    expect(fillLinkTargetSemantics({ href: 'https://site.test/a', label: 'A', role: 'inline', group: '   ' }, { group: 'G' }).group).toBe('G');
    expect(fillLinkTargetSemantics({ href: 'https://site.test/a', label: 'A', role: 'inline' }, { current: true }).current).toBe(true);
  });

  it('keeps a pager when a stronger role has none, and carries a pager only on role upgrades', () => {
    expect(mergeLinkTarget(link('inline', undefined, { pager: 'prev' as const }), link('nav')).pager).toBe('prev');
    expect(mergeLinkTarget(link('inline'), link('nav', undefined, { pager: 'next' as const })).pager).toBe('next');
    expect(mergeLinkTarget(link('nav', undefined, { pager: 'prev' as const }), link('standalone', undefined, { pager: 'next' as const })).pager).toBe('prev');
  });

  it('extracts the strongest real menu occurrence: nav upgrades inline, and first nav group wins over later duplicates', () => {
    const m = extract('<p>Read <a href="/a">A</a> here</p><nav><h2>First group</h2><ul><li><a href="/a">A</a></li><li><a href="/b">B</a></li><li><a href="/c">C</a></li><li><a href="/d">D</a></li></ul></nav><p>After the menu.</p>');
    expect(byHref(m, '/a')).toMatchObject({ role: 'nav', group: 'First group' });
    const reverse = extract('<nav><h2>Only group</h2><ul><li><a href="/a">A</a></li></ul></nav><p>Read <a href="/a">A</a> here</p><ul><li><a href="/a">A</a></li><li><a href="/b">B</a></li><li><a href="/c">C</a></li></ul>');
    expect(byHref(reverse, '/a')).toMatchObject({ role: 'nav', group: 'Only group' });
  });

  it('preserves groups through final link finishing and adopts icon-only links with semantics', () => {
    const m = extract('<nav><h2>Shop</h2><a href="/fresh" aria-label="Fresh food" aria-current="page"></a></nav>');
    expect(byHref(m, '/fresh')).toMatchObject({ role: 'nav', label: 'Fresh food', group: 'Shop', current: true });
  });

  it('handles unreadable href hosts when comparing existing labels defensively', () => {
    const a = mergeLinkTarget({ href: 'not a url', label: 'not a url', role: 'inline' }, { href: 'not a url', label: 'A', role: 'nav' });
    expect(a.label).toBe('A');
  });
});

describe('navigation item label edge cases', () => {
  const doc = (html: string) => new JSDOM(`<!doctype html><body>${html}</body>`).window.document;
  const groupOf = (html: string) => groupForAnchor(doc(html).querySelector('#t') as Element);

  it('skips comments and text after the target, keeping the first real item label', () => {
    expect(groupOf('<nav><ul><li><!-- menu --><a href="/food">Food</a><ul><li><a id="t" href="/a">A</a></li></ul>Trailing words</li></ul></nav>')).toBe('Food');
    expect(groupOf('<nav><ul><li><!-- only --><ul><li><a id="t" href="/a">A</a></li></ul></li></ul></nav>')).toBeUndefined();
  });

  it('uses the first plain label and ignores later plain labels and empty candidates', () => {
    expect(groupOf('<nav><ul><li><span></span><span>First</span><span>Second</span><ul><li><a id="t" href="/a">A</a></li></ul></li></ul></nav>')).toBe('First');
    expect(groupOf('<nav><ul><li><span style="display:none">Hidden</span><span>First</span><ul><li><a id="t" href="/a">A</a></li></ul></li></ul></nav>')).toBe('First');
    expect(groupOf(`<nav><ul><li><span>${'x'.repeat(81)}</span><span>First</span><ul><li><a id="t" href="/a">A</a></li></ul></li></ul></nav>`)).toBe('First');
  });

  it('falls through to link or heading candidates when plain candidates are unusable, and visits links inside plain containers', () => {
    expect(groupOf('<nav><ul><li><div><a href="/food">Food</a><span>Description</span></div><ul><li><a id="t" href="/a">A</a></li></ul></li></ul></nav>')).toBe('Food');
    expect(groupOf('<nav><ul><li><div><h3>Food</h3><a href="/shop">Shop all</a></div><ul><li><a id="t" href="/a">A</a></li></ul></li></ul></nav>')).toBe('Food');
    expect(groupOf('<nav><ul><li><div><span>Food</span></div><ul><li><a id="t" href="/a">A</a></li></ul></li></ul></nav>')).toBe('Food');
  });

  it('recognizes menu div/section/span dropdowns only when the target is nested inside them', () => {
    expect(groupOf('<nav><section><a href="/food">Food</a><div><a id="t" href="/a">A</a></div></section></nav>')).toBe('Food');
    expect(groupOf('<nav><span><a href="/food">Food</a><span><a id="t" href="/a">A</a></span></span></nav>')).toBe('Food');
    expect(groupOf('<main><section><a href="/food">Food</a><div><a id="t" href="/a">A</a></div></section></main>')).toBeUndefined();
    expect(groupOf('<nav><section><a href="/food">Food</a><a id="t" href="/a">A</a></section></nav>')).toBeUndefined();
  });

  it('uses actual group markup for previous siblings and link-only lines', () => {
    expect(groupOf('<nav><figure><figcaption>Food</figcaption></figure><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBeUndefined();
    expect(groupOf('<nav><table><caption>Food</caption></table><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBeUndefined();
    expect(groupOf('<nav><dt>Food</dt><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBe('Food');
    expect(groupOf('<nav><div><a href="/food">Food</a><span>Description</span></div><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBeUndefined();
    expect(groupOf('<nav><div><a href="/food">Food</a></div><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBe('Food');
    expect(groupOf('<main><h2>Things</h2><p>A <a href="/a">link</a> and <a id="t" href="/b">another</a></p></main>')).toBeUndefined();
    expect(groupOf('<main><h2>Things</h2><p><a href="/a">A</a> | <a id="t" href="/b">B</a> › <a href="/c">C</a></p></main>')).toBe('Things');
  });

  it('does not lend a group to an empty heading or overlong link label', () => {
    expect(groupOf('<nav><h2></h2><ul><li><a id="t" href="/a">A</a></li></ul></nav>')).toBeUndefined();
    expect(groupOf(`<nav><a href="/food">${'x'.repeat(81)}</a><ul><li><a id="t" href="/a">A</a></li></ul></nav>`)).toBeUndefined();
  });
});

describe('navigation item text candidates', () => {
  it('ignores later plain text once the first label is known, and visits element children containing links', () => {
    const doc = (html: string) => new JSDOM(`<!doctype html><body>${html}</body>`).window.document;
    const groupOf = (html: string) => groupForAnchor(doc(html).querySelector('#t') as Element);
    expect(groupOf('<nav><ul><li>First<span></span>Second<ul><li><a id="t" href="/a">A</a></li></ul></li></ul></nav>')).toBe('First');
    expect(groupOf('<nav><ul><li><div><span>Food</span><a href="/shop">Shop</a></div><ul><li><a id="t" href="/a">A</a></li></ul></li></ul></nav>')).toBe('Shop');
  });
});
