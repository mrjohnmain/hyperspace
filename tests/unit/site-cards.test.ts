import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { extractSite } from '../../src/site/extract';
import type { Block, HeadingBlock, LinkGridBlock, ParagraphBlock, SiteModel } from '../../src/site/model';

const URL_ = 'https://shop.test/';
function extract(inner: string): SiteModel {
  const dom = new JSDOM(`<!doctype html><html><head></head><body>${inner}</body></html>`, { url: URL_ });
  return extractSite(dom.window.document, URL_, { title: 'Shop', icons: [] }, []);
}
const boards = (m: SiteModel) => m.blocks.filter((b): b is LinkGridBlock => b.kind === 'links');
const text = (b: Block) => ('runs' in b ? b.runs.map((r) => r.text).join('') : '');

/** As John Lewis's gift banner: one card beside a row of two more, each a picture under a link holding a heading and a button. */
const GIFT_BANNER = `
<section class="grid-hero-banner-GridHeroBanner--c2c86">
  <div class="grid-hero-banner-GridHeroBanner_item--7c9fa">
    <div><picture><img src="/gifts.jpg" alt="" aria-hidden="true"></picture></div>
    <a href="/gifts"><div><h1>Gifts to make their Christmas</h1><p>Find something for everyone on your list</p><div><span><span>Shop all gifts</span></span></div></div></a>
  </div>
  <div class="grid-hero-banner-GridHeroBanner_subGrid--a1056">
    <div class="grid-hero-banner-GridHeroBanner_item--7c9fa">
      <div><img src="/her.jpg" alt="" aria-hidden="true"></div>
      <a href="/her"><div><h2>Gifts for her</h2><div><span>Shop now</span></div></div></a>
    </div>
    <div class="grid-hero-banner-GridHeroBanner_item--7c9fa">
      <div><img src="/him.jpg" alt="" aria-hidden="true"></div>
      <a href="/him"><div><h2>Gifts for him</h2><div><span>Shop now</span></div></div></a>
    </div>
  </div>
</section>`;

/** As its offers strip: a heading and "Shop all" over a row of links, each a heading of two stacked lines. */
const OFFERS = `
<section>
  <div class="column">
    <header><h2>Top offers on selected lines</h2><span><div><a href="/offers">Shop all offers</a></div></span></header>
    <div class="cardList">
      ${['Levi\'s|Up to 50% off', 'Hobbs|Up to 40% off', 'Phase Eight|Up to 50% off', 'Airpods Pro 3|Save £30']
        .map((pair, i) => {
          const [name, offer] = pair.split('|');
          return `<a class="card-card--f52de" href="/offer/${i}"><h3><div>${name}</div><div><div>${offer}</div></div></h3></a>`;
        })
        .join('')}
    </div>
  </div>
</section>`;

describe('grids of cards made of plain boxes', () => {
  it('reads a grid of cards as a board of hatches, looking through a row inside it', () => {
    const [board] = boards(extract(GIFT_BANNER));
    expect(board.items.map((item) => item.label)).toEqual(['Gifts to make their Christmas', 'Gifts for her', 'Gifts for him']);
    expect(board.items.map((item) => item.href)).toEqual(['https://shop.test/gifts', 'https://shop.test/her', 'https://shop.test/him']);
  });

  it('keeps a card\'s picture, though it is marked as decoration, and its words, but not its button', () => {
    const [board] = boards(extract(GIFT_BANNER));
    expect(board.items[0]).toMatchObject({ imageSrc: '/gifts.jpg', description: 'Find something for everyone on your list' });
    expect(board.items[1].description).toBeUndefined();
    const m = extract(GIFT_BANNER);
    expect(m.blocks.some((b) => /Shop now|Shop all gifts/.test(text(b)))).toBe(false);
  });

  it('gives each card a single way on, and nothing else of the cards is left on the walls', () => {
    const m = extract(GIFT_BANNER);
    expect(m.blocks.map((b) => b.kind)).toEqual(['links']);
    expect(m.links.filter((l) => l.href.endsWith('/her'))).toHaveLength(1);
  });

  it('reads stacked lines in a card\'s heading as its name and what\'s said of it', () => {
    const [board] = boards(extract(OFFERS));
    expect(board.items.map((item) => [item.label, item.description])).toEqual([
      ["Levi's", 'Up to 50% off'],
      ['Hobbs', 'Up to 40% off'],
      ['Phase Eight', 'Up to 50% off'],
      ['Airpods Pro 3', 'Save £30'],
    ]);
  });

  it('leaves the section\'s heading and its "Shop all" before the board, not on a hatch', () => {
    const m = extract(OFFERS);
    expect(m.blocks.map((b) => b.kind)).toEqual(['heading', 'paragraph', 'links']);
    expect(text(m.blocks[0] as HeadingBlock)).toBe('Top offers on selected lines');
    expect(text(m.blocks[1] as ParagraphBlock)).toBe('Shop all offers');
  });

  it('takes two picture cards for a board, but needs three of words alone', () => {
    const pictureCards = `<div>${['Women', 'Men'].map((w) => `<div class="card-item"><a href="/${w}"><h3>${w}</h3><img src="/${w}.jpg" alt=""></a></div>`).join('')}</div>`;
    expect(boards(extract(pictureCards))[0]?.items.map((i) => i.label)).toEqual(['Women', 'Men']);
    const wordCards = `<div>${['One', 'Two'].map((w) => `<div class="tile"><a href="/${w}"><h3>${w}</h3></a></div>`).join('')}</div>`;
    expect(boards(extract(wordCards))).toHaveLength(0);
  });

  it('takes a card\'s heading, blurb and "Read more" link together, as one way on', () => {
    const stories = `<div>${[1, 2, 3]
      .map((n) => `<section class="story"><a href="/s${n}"><img src="/s${n}.jpg" alt="Story ${n}"></a><div><h3>Story ${n}</h3><p>What it's about</p><div><a href="/s${n}">Read more</a></div></div></section>`)
      .join('')}</div>`;
    const [board] = boards(extract(stories));
    expect(board.items).toEqual([1, 2, 3].map((n) => ({ href: `https://shop.test/s${n}`, label: `Story ${n}`, description: "What it's about", imageSrc: `/s${n}.jpg` })));
  });

  it('leaves alone boxes that aren\'t cards: articles, boxes with several links, cards not alike', () => {
    const long = Array.from({ length: 80 }, () => 'word').join(' ');
    const articles = `<div>${[1, 2, 3].map((n) => `<div class="a"><h2>Part ${n}</h2><p>${long} <a href="/p${n}">more</a></p></div>`).join('')}</div>`;
    expect(boards(extract(articles))).toHaveLength(0);
    const columns = `<div>${[1, 2, 3].map((n) => `<div class="col"><h3>Col ${n}</h3><a href="/a${n}">A</a> <a href="/b${n}">B</a></div>`).join('')}</div>`;
    expect(boards(extract(columns))).toHaveLength(0);
    const mixed = `<div><div class="x"><a href="/1"><h3>One</h3></a></div><p class="y"><a href="/2">Two</a></p><section class="z"><a href="/3"><h4>Three</h4></a></section></div>`;
    expect(boards(extract(mixed))).toHaveLength(0);
  });

  it('keeps a card with more to say than a hatch shows as words on the wall', () => {
    const blurb = Array.from({ length: 40 }, () => 'about').join(' ');
    const cards = `<div>${[1, 2, 3].map((n) => `<div class="c"><a href="/${n}"><h3>Card ${n}</h3><p>${blurb}</p></a></div>`).join('')}</div>`;
    const m = extract(cards);
    expect(boards(m)).toHaveLength(0);
    expect(m.blocks.filter((b) => b.kind === 'heading')).toHaveLength(3);
  });

  it('leaves the main menu to be doors', () => {
    const nav = `<header><nav class="main-nav">${['A', 'B', 'C'].map((w) => `<div class="item"><a href="/${w}"><h3>${w}</h3></a></div>`).join('')}</nav></header><main><p>${'Words '.repeat(60)}</p></main>`;
    const m = extract(nav);
    expect(boards(m)).toHaveLength(0);
    expect(m.links.filter((l) => l.role === 'nav').map((l) => l.label)).toEqual(['A', 'B', 'C']);
  });
});

describe('boxes stacked inside a line', () => {
  it('are words apart, rather than run together', () => {
    const m = extract('<h2><a href="/x"><div>Hobbs</div><div>Up to 40% off</div></a></h2>');
    expect(text(m.blocks[0])).toBe('Hobbs Up to 40% off');
  });
  it('leave inline elements as they are', () => {
    const m = extract('<p>H<sub>2</sub>O and <b>bold</b>ly</p>');
    expect(text(m.blocks[0])).toBe('H2O and boldly');
  });
});
