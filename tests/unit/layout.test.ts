import { describe, expect, it } from 'vitest';
import { hitTestPage, listMarker, paginate, pictureOf, signPage, type BoxItem, type DrawItem, type ImageItem, type PosterPage, type RectItem } from '../../src/layout/poster';
import { arrangeWalls, DOOR_WIDTH, MAX_DOORS_PER_ROOM, MAX_POSTERS_PER_ROOM, MIN_ROOM_LENGTH, planBuilding, ROOM_WIDTH, splitWalls } from '../../src/layout/rooms';
import { BODY_TEXT_PX, containFit, flowImageSizePx, fontPx, pictureSizeM, POSTER_MAX_H_M, POSTER_W_M, PX_PER_M } from '../../src/layout/scale';
import { fontCss, layoutPreformatted, layoutRuns } from '../../src/layout/text';
import { contrast } from '../../src/site/color';
import type { Block, BoxStyle, ImageBlock, LinkTarget, ListBlock } from '../../src/site/model';
import { measure, model, palette, run, siteStyle, style } from './helpers';

const options = (width: number) => ({ width, measure, sizeFor: () => 10, colorFor: () => '#000' });
const lineText = (l: { fragments: { text: string }[] }) => l.fragments.map((f) => f.text).join('');

describe('scale', () => {
  it('maps body text to the standard size, for any site body size', () => {
    expect(fontPx(16, 16)).toBe(BODY_TEXT_PX);
    expect(fontPx(12, 12)).toBe(BODY_TEXT_PX);
    expect(fontPx(20, 20)).toBe(BODY_TEXT_PX);
  });
  it('keeps relative sizes', () => {
    expect(fontPx(32, 16)).toBe(BODY_TEXT_PX * 2);
    expect(fontPx(24, 16)).toBe(BODY_TEXT_PX * 1.5);
  });
  it('pragmatically clamps huge headlines and tiny print', () => {
    expect(fontPx(160, 16)).toBe(BODY_TEXT_PX * 3);
    expect(fontPx(4, 16)).toBe(Math.round(BODY_TEXT_PX * 0.75));
  });
  it('survives a zero base size', () => {
    expect(fontPx(16, 0)).toBe(BODY_TEXT_PX);
  });

  it('scales pictures with their page size, keeping aspect', () => {
    const small = pictureSizeM(450, 225);
    const large = pictureSizeM(900, 450);
    expect(large.width).toBeCloseTo(small.width * 2);
    expect(large.width / large.height).toBeCloseTo(2);
  });
  it('fits enormous pictures on the wall', () => {
    const wide = pictureSizeM(6000, 1000);
    expect(wide.width).toBeLessThanOrEqual(3.6);
    expect(wide.width / wide.height).toBeCloseTo(6);
    const tall = pictureSizeM(600, 6000);
    expect(tall.height).toBeLessThanOrEqual(3);
    expect(tall.width / tall.height).toBeCloseTo(0.1);
  });
  it('gives small or unknown pictures a sensible size', () => {
    expect(pictureSizeM(100, 100).width).toBeGreaterThanOrEqual(0.6);
    expect(pictureSizeM(0, 0).width).toBeGreaterThan(0);
    expect(pictureSizeM(400, 0).height).toBeGreaterThan(0);
  });

  it('enlarges flow images, within the column', () => {
    expect(flowImageSizePx(50, 25, 900)).toEqual({ width: 100, height: 50 });
    expect(flowImageSizePx(1000, 500, 900).width).toBe(900);
    expect(flowImageSizePx(0, 0, 900).height).toBeGreaterThan(0);
  });

  it('fits images inside a box, centred', () => {
    expect(containFit(200, 100, 0, 0, 100, 100)).toEqual({ x: 0, y: 25, width: 100, height: 50 });
    expect(containFit(100, 200, 10, 10, 100, 100)).toEqual({ x: 35, y: 10, width: 50, height: 100 });
    expect(containFit(0, 0, 1, 2, 3, 4)).toEqual({ x: 1, y: 2, width: 3, height: 4 });
  });
});

describe('text layout', () => {
  it('builds a CSS font string', () => {
    expect(fontCss(style({ fontWeight: 700, italic: true, fontFamily: '"A B", serif' }), 20)).toBe('italic 700 20px "A B", serif');
  });

  it('wraps at word boundaries', () => {
    const lines = layoutRuns([run('aa bb cc')], options(20));
    expect(lines.map(lineText)).toEqual(['aa', 'bb', 'cc']);
  });

  it('fits as many words as possible', () => {
    expect(layoutRuns([run('aa bb cc')], options(30)).map(lineText)).toEqual(['aa bb', 'cc']);
  });

  it('breaks words too long for the column', () => {
    const lines = layoutRuns([run('abcdefghij')], options(20));
    expect(lines.map(lineText)).toEqual(['abcd', 'efgh', 'ij']);
    lines.forEach((l) => expect(l.width).toBeLessThanOrEqual(20));
  });

  it('does not leave spaces at line ends or starts', () => {
    const lines = layoutRuns([run('aa   bb')], options(10));
    expect(lines.map(lineText)).toEqual(['aa', 'bb']);
    expect(lines[1].fragments[0].x).toBe(0);
  });

  it('honours hard breaks, including blank lines', () => {
    const lines = layoutRuns([run('a'), run('\n'), run('\n'), run('b')], options(100));
    expect(lines.map(lineText)).toEqual(['a', '', 'b']);
    expect(lines[1].height).toBeGreaterThan(0);
  });

  it('positions runs side by side, keeping their identity', () => {
    const lines = layoutRuns([run('ab '), run('cd', { href: 'https://x.test/' })], options(100));
    const [plain, link] = lines[0].fragments;
    expect(plain.href).toBeUndefined();
    expect(link).toMatchObject({ text: 'cd', href: 'https://x.test/' });
    expect(link.x).toBeCloseTo(plain.width);
  });

  it('sizes the line to its largest font', () => {
    const lines = layoutRuns([run('a'), run('b', { style: style({ fontSizePx: 40 }) })], { ...options(1000), sizeFor: (s) => s.fontSizePx });
    expect(lines[0].sizePx).toBe(40);
    expect(lines[0].height).toBeCloseTo(40 * 1.35);
  });

  it.each([
    ['left', 0],
    ['center', 40],
    ['right', 80],
  ] as const)('aligns %s', (align, x) => {
    const [line] = layoutRuns([run('abcd')], { ...options(100), align });
    expect(line.fragments[0].x).toBe(x);
  });

  it('returns nothing for empty input', () => {
    expect(layoutRuns([], options(100))).toEqual([]);
  });

  it('keeps preformatted spacing, expanding tabs', () => {
    const lines = layoutPreformatted('a\n  b\n\n\tc', '10px mono', 10, '#000', 1000, measure);
    expect(lines.map(lineText)).toEqual(['a', '  b', '', '    c']);
  });

  it('wraps preformatted lines only when they overflow', () => {
    const lines = layoutPreformatted('abcdefgh', '10px mono', 10, '#000', 20, measure);
    expect(lines.map(lineText)).toEqual(['abcd', 'efgh']);
  });
});

const para = (text: string): Block => ({ kind: 'paragraph', runs: [run(text)], align: 'left' });
const pages = (blocks: Block[]) => paginate(blocks, palette, 16, measure);
const textItems = (page: PosterPage) => page.items.filter((i): i is Extract<DrawItem, { type: 'text' }> => i.type === 'text');
const allText = (list: PosterPage[]) => list.flatMap(textItems).map((i) => i.text).join(' ');
const CANVAS_H = POSTER_MAX_H_M * PX_PER_M;

describe('pagination', () => {
  it('produces nothing from nothing', () => {
    expect(pages([])).toEqual([]);
  });

  it('crops a short poster to its content, at full width', () => {
    const [page] = pages([para('Hello')]);
    expect(page.widthM).toBe(POSTER_W_M);
    expect(page.heightM).toBeLessThan(POSTER_MAX_H_M);
    expect(page.pxHeight / page.heightM).toBeCloseTo(PX_PER_M);
  });

  it('spills long content over several posters, without losing or overflowing', () => {
    const long = Array.from({ length: 2000 }, (_, i) => `w${i}`).join(' ');
    const result = pages([para(long)]);
    expect(result.length).toBeGreaterThan(1);
    expect(allText(result).split(/\s+/).length).toBe(2000);
    for (const page of result) {
      expect(page.pxHeight).toBeLessThanOrEqual(CANVAS_H);
      for (const item of textItems(page)) {
        expect(item.y).toBeLessThanOrEqual(page.pxHeight);
        expect(item.x + item.width).toBeLessThanOrEqual(page.pxWidth);
      }
    }
  });

  it('starts major headings on a new poster once one is under way', () => {
    const filler = Array.from({ length: 30 }, () => 'filler text to take some room up on this poster').join(' ');
    const heading: Block = { kind: 'heading', level: 2, runs: [run('Section', { style: style({ fontSizePx: 32 }) })], align: 'left' };
    const result = pages([para(filler), heading, para(filler)]);
    expect(result).toHaveLength(2);
    expect(result[1].firstHeading).toBe('Section');
  });

  it('keeps a major heading on a nearly empty poster', () => {
    const heading: Block = { kind: 'heading', level: 2, runs: [run('Section')], align: 'left' };
    expect(pages([para('intro'), heading])).toHaveLength(1);
  });

  it('never strands a heading at the foot of a poster', () => {
    const fill = Array.from({ length: 200 }, (_, i) => para(`line ${i}`));
    const minor: Block = { kind: 'heading', level: 4, runs: [run('Minor heading')], align: 'left' };
    for (const count of [40, 41, 42, 43, 44, 45, 46, 47]) {
      const result = pages([...fill.slice(0, count), minor, para('body')]);
      const withHeading = result.find((p) => textItems(p).some((i) => i.text === 'Minor heading')) as PosterPage;
      const items = textItems(withHeading);
      const at = items.findIndex((i) => i.text === 'Minor heading');
      expect(items[at + 1]?.text, `count ${count}`).toBe('body');
    }
  });

  it('records the first heading only', () => {
    const h = (t: string): Block => ({ kind: 'heading', level: 3, runs: [run(t)], align: 'left' });
    expect(pages([h('One'), h('Two')])[0].firstHeading).toBe('One');
  });

  it('nudges unreadable text but leaves readable colours alone', () => {
    const readable = pages([{ kind: 'paragraph', runs: [run('x', { style: style({ color: '#ffffff' }) })], align: 'left' }]);
    expect(textItems(readable[0])[0].color).toBe('#ffffff');
    const unreadable = pages([{ kind: 'paragraph', runs: [run('x', { style: style({ color: palette.surface }) })], align: 'left' }]);
    expect(contrast(textItems(unreadable[0])[0].color, palette.surface)).toBeGreaterThanOrEqual(3);
  });

  it('paints block backgrounds behind their text', () => {
    const [page] = pages([{ kind: 'paragraph', runs: [run('x')], align: 'left', background: '#ff0000' }]);
    const rect = page.items.findIndex((i) => i.type === 'rect' && i.color === '#ff0000');
    const text = page.items.findIndex((i) => i.type === 'text');
    expect(rect).toBeGreaterThanOrEqual(0);
    expect(rect).toBeLessThan(text);
  });

  it('joins neighbouring blocks that share a background, leaving no stripes', () => {
    const block = (t: string): Block => ({ kind: 'paragraph', runs: [run(t)], align: 'left', background: '#ff0000' });
    const [page] = pages([block('a'), block('b')]);
    const rects = page.items.filter((i): i is RectItem => i.type === 'rect');
    expect(rects).toHaveLength(1);
    const texts = textItems(page);
    expect(rects[0].y + rects[0].height).toBeGreaterThan(texts[1].y);
    // Regression: a backdrop must paint under all the text it joins, never over it.
    expect(page.items.indexOf(rects[0])).toBeLessThan(page.items.indexOf(texts[0]));
  });

  it('keeps blocks with different backgrounds apart', () => {
    const [page] = pages([
      { kind: 'paragraph', runs: [run('a')], align: 'left', background: '#ff0000' },
      { kind: 'paragraph', runs: [run('b')], align: 'left', background: '#00ff00' },
    ]);
    const rects = page.items.filter((i): i is RectItem => i.type === 'rect');
    expect(rects).toHaveLength(2);
    expect(rects[1].y).toBeGreaterThanOrEqual(rects[0].y + rects[0].height - 16);
  });

  it('continues a block background across a poster break', () => {
    const long = Array.from({ length: 3000 }, () => 'word').join(' ');
    const result = pages([{ kind: 'paragraph', runs: [run(long)], align: 'left', background: '#ff0000' }]);
    expect(result.length).toBeGreaterThan(1);
    for (const page of result) expect(page.items[0]).toMatchObject({ type: 'rect', color: '#ff0000' });
  });

  it('draws a bar beside quotes, and indents them', () => {
    const [page] = pages([{ kind: 'quote', runs: [run('q')], align: 'left' }]);
    expect(page.items.some((i) => i.type === 'rect')).toBe(true);
    expect(textItems(page)[0].x).toBeGreaterThan(54);
  });

  it('draws rules', () => {
    const [page] = pages([{ kind: 'rule', color: '#ffffff' }]);
    expect(page.items[0]).toMatchObject({ type: 'rect', height: 2 });
  });

  it('keeps code spacing', () => {
    const [page] = pages([{ kind: 'code', text: 'a\n  b', style: style({ fontFamily: 'monospace' }) }]);
    expect(textItems(page).map((i) => i.text)).toEqual(['a', '  b']);
  });
});

describe('list layout', () => {
  const list = (overrides: Partial<ListBlock> = {}): ListBlock => ({
    kind: 'list',
    ordered: false,
    markers: true,
    start: 1,
    items: [{ runs: [run('one')], children: [] }, { runs: [run('two')], children: [] }],
    ...overrides,
  });

  it('draws bullets', () => {
    expect(textItems(pages([list()])[0]).map((i) => i.text)).toEqual(['•', 'one', '•', 'two']);
  });
  it('numbers from the start value', () => {
    expect(textItems(pages([list({ ordered: true, start: 7 })])[0]).map((i) => i.text)).toEqual(['7.', 'one', '8.', 'two']);
  });
  it('omits markers for list-style none', () => {
    expect(textItems(pages([list({ markers: false })])[0]).map((i) => i.text)).toEqual(['one', 'two']);
  });
  it('indents nested lists with a different bullet', () => {
    const nested = list({ items: [{ runs: [run('outer')], children: [list({ items: [{ runs: [run('inner')], children: [] }] })] }] });
    const items = textItems(pages([nested])[0]);
    expect(items.map((i) => i.text)).toEqual(['•', 'outer', '◦', 'inner']);
    expect(items[3].x).toBeGreaterThan(items[1].x);
  });
  it('puts the marker to the left of its text, on the same baseline', () => {
    const [marker, text] = textItems(pages([list()])[0]);
    expect(marker.x).toBeLessThan(text.x);
    expect(marker.y).toBe(text.y);
  });
});

describe('table layout', () => {
  it('sets out columns, bold in header rows', () => {
    const [page] = pages([{ kind: 'table', rows: [{ header: true, cells: [[run('H1')], [run('H2')]] }, { header: false, cells: [[run('a')], [run('b')]] }] }]);
    const items = textItems(page);
    const at = (t: string) => items.find((i) => i.text === t)!;
    expect(at('H1').font).toMatch(/700/);
    expect(at('a').font).toMatch(/400/);
    expect(at('H2').x).toBeGreaterThan(at('H1').x);
    expect(at('H1').x).toBe(at('a').x);
    expect(at('a').y).toBeGreaterThan(at('H1').y);
  });
  it('keeps links in cells clickable', () => {
    const [page] = pages([{ kind: 'table', rows: [{ header: false, cells: [[run('go', { href: 'https://x.test/' })]] }] }]);
    expect(page.hotspots[0].href).toBe('https://x.test/');
  });
});

describe('images on posters', () => {
  const image = (w: number, h: number, extra: Partial<ImageBlock> = {}): ImageBlock => ({ kind: 'image', src: '/i.png', alt: 'alt', widthPx: w, heightPx: h, ...extra });

  describe('leaves out images too small to enlarge', () => {
    const hasImage = (blocks: Block[]) => pages(blocks).some((page) => page.items.some((i) => i.type === 'image'));
    const words = para('Words to go with it, so that the page has something on it even without the picture.');
    it.each([[99, 200], [200, 99], [50, 50], [16, 16]])('at %i by %i', (w, h) => {
      expect(hasImage([image(w, h), words])).toBe(false);
    });
    it.each([[100, 100], [100, 400], [800, 600]])('but not at %i by %i', (w, h) => {
      expect(hasImage([image(w, h), words])).toBe(true);
    });
    it('keeps one of unknown size', () => {
      expect(hasImage([image(0, 0), words])).toBe(true);
    });
    it('judges by the image itself, not how small the page shows it', () => {
      expect(hasImage([{ ...(image(86, 129) as ImageBlock), naturalWidthPx: 300, naturalHeightPx: 450 }, words])).toBe(true);
      expect(hasImage([{ ...(image(300, 300) as ImageBlock), naturalWidthPx: 32, naturalHeightPx: 32 }, words])).toBe(false);
    });
    it('still keeps its link for a door', () => {
      const site = model({ blocks: [image(40, 40), words], links: [{ href: 'https://a.test/', label: 'A', role: 'nav', imageSrc: '/i.png' }] });
      expect(planBuilding(site, measure).rooms[0].doors.find((d) => d.kind === 'link')?.imageSrc).toBe('/i.png');
    });
  });

  describe('keeps images next to their words', () => {
    const imagesAndText = (page: PosterPage) => page.items.filter((i) => i.type === 'image' || i.type === 'text');
    const position = (page: PosterPage, match: (i: DrawItem) => boolean) => page.items.find(match)?.y as number;
    const isImage = (i: DrawItem) => i.type === 'image';

    it('on the same poster, in the page\'s order', () => {
      const [page, ...others] = pages([para('The words before the picture.'), image(800, 400), para('The words after the picture.')]);
      expect(others).toEqual([]);
      const isWord = (word: string) => (i: DrawItem) => i.type === 'text' && i.text.includes(word);
      expect(position(page, isWord('before'))).toBeLessThan(position(page, isImage));
      expect(position(page, isImage)).toBeLessThan(position(page, isWord('after')));
    });
    it('keeps its shape, within the poster', () => {
      const [page] = pages([image(800, 400)]);
      const picture = page.items.find(isImage) as ImageItem;
      expect(picture.width / picture.height).toBeCloseTo(2);
      expect(picture.x).toBeGreaterThanOrEqual(0);
      expect(picture.x + picture.width).toBeLessThanOrEqual(page.pxWidth);
    });
    it('shows a large picture well, leaving room for words', () => {
      const [wide] = pages([image(1200, 600)]);
      const [tall] = pages([image(600, 3000)]);
      expect((wide.items.find(isImage) as ImageItem).width).toBeGreaterThan(900);
      expect((tall.items.find(isImage) as ImageItem).height).toBeLessThanOrEqual(POSTER_MAX_H_M * PX_PER_M * 0.62);
    });
    it('treats unknown sizes as large', () => {
      const [page] = pages([image(0, 0)]);
      expect((page.items.find(isImage) as ImageItem).width).toBeGreaterThan(900);
    });
    it('does not part a heading from the picture after it', () => {
      const filler = Array.from({ length: 300 }, () => 'filler words on the poster').join(' ');
      const heading: Block = { kind: 'heading', level: 3, runs: [run('Its headline')], align: 'left' };
      const result = pages([para(filler), heading, image(800, 600)]);
      const withPicture = result.find((page) => page.items.some(isImage))!;
      expect(imagesAndText(withPicture).some((i) => i.type === 'text' && i.text.includes('headline'))).toBe(true);
    });
    it('does not part a picture from the words after it', () => {
      for (let lines = 100; lines < 500; lines += 20) {
        const filler = Array.from({ length: lines }, () => 'filler words on the poster').join(' ');
        const result = pages([para(filler), image(800, 450), para('Its caption goes here.')]);
        const withPicture = result.find((page) => page.items.some(isImage))!;
        expect(withPicture.items.some((i) => i.type === 'text' && i.text.includes('caption')), `${lines}`).toBe(true);
      }
    });
    it('keeps a link on the picture', () => {
      const [page] = pages([{ ...(image(800, 400) as ImageBlock), href: 'https://a.test/', alt: 'A thing' }]);
      expect(page.hotspots[0]).toMatchObject({ href: 'https://a.test/', label: 'A thing' });
      expect(page.hotspots[0].y).toBe(position(page, isImage));
    });
    describe('with no words around it, captions it from its description', () => {
      const captioned = (alt: string) => pages([{ ...(image(800, 400) as ImageBlock), alt }])[0].items.filter((i) => i.type === 'text').map((i) => (i as { text: string }).text).join(' ');
      it('using the description', () => {
        expect(captioned('A ridge at dawn')).toContain('ridge');
      });
      it.each(['', 'a', 'photo.jpg', 'IMG_2231.PNG'])('but not with %j', (alt) => {
        expect(captioned(alt)).toBe('');
      });
      it('and not when there are words beside it', () => {
        const [page] = pages([{ ...(image(800, 400) as ImageBlock), alt: 'A ridge at dawn' }, para('Some words.')]);
        expect(page.items.some((i) => i.type === 'text' && i.text.includes('ridge'))).toBe(false);
      });
    });
  });
  it('keeps small images in the text flow', () => {
    const result = pages([para('before'), image(150, 110), para('after')]);
    expect(result).toHaveLength(1);
    expect(result[0].items.find((i) => i.type === 'image')).toMatchObject({ width: 300, height: 220 });
  });
  it('makes linked images clickable, in the flow or hung', () => {
    expect(pages([image(120, 110, { href: 'https://x.test/' })])[0].hotspots[0].href).toBe('https://x.test/');
    const picture = pictureOf(image(800, 400, { href: 'https://x.test/' }), '#000');
    expect(picture.hotspots[0]).toMatchObject({ x: 0, y: 0, width: picture.pxWidth, height: picture.pxHeight, href: 'https://x.test/' });
  });
  it('labels a hotspot with alt text, else its URL', () => {
    expect(pictureOf(image(800, 400, { href: 'https://x.test/' }), '#000').hotspots[0].label).toBe('alt');
    expect(pictureOf(image(800, 400, { href: 'https://x.test/', alt: '' }), '#000').hotspots[0].label).toBe('https://x.test/');
  });
});

describe('hotspots', () => {
  const page = pages([{ kind: 'paragraph', runs: [run('see '), run('this', { href: 'https://x.test/' }), run(' here')], align: 'left' }])[0];

  it('covers exactly the link text', () => {
    const spot = page.hotspots[0];
    const inside = hitTestPage(page, spot.x + spot.width / 2, spot.y + spot.height / 2);
    expect(inside?.href).toBe('https://x.test/');
    expect(hitTestPage(page, spot.x - 2, spot.y + 1)).toBeNull();
    expect(hitTestPage(page, spot.x + spot.width + 2, spot.y + 1)).toBeNull();
    expect(hitTestPage(page, spot.x + 1, spot.y + spot.height + 2)).toBeNull();
  });
  it('underlines links only', () => {
    const items = textItems(page);
    expect(items.find((i) => i.text === 'this')?.underline).toBe(true);
    expect(items.find((i) => i.text.includes('see'))?.underline).toBe(false);
  });
  it('follows a link across a line wrap', () => {
    const long = Array.from({ length: 60 }, () => 'linkword').join(' ');
    const [wrapped] = pages([{ kind: 'paragraph', runs: [run(long, { href: 'https://x.test/' })], align: 'left' }]);
    expect(wrapped.hotspots.length).toBeGreaterThan(1);
    expect(wrapped.hotspots.every((s) => s.href === 'https://x.test/')).toBe(true);
  });
});

describe('sign', () => {
  it('shows the logo and title, dressed like the navigation', () => {
    const sign = signPage(model({ title: 'My Site', logo: { src: '/l.png', alt: '' } }), measure);
    expect(sign.background).toBe(palette.accent);
    expect(sign.items.find((i) => i.type === 'image')).toMatchObject({ src: '/l.png' });
    expect(textItems(sign).map((i) => i.text).join(' ')).toBe('My Site');
  });
  it('shows the logo on the backdrop it was made for, and tolerates its absence', () => {
    const sign = signPage(model({ logo: { src: '/l.png', alt: '', background: '#0b0c0c' } }), measure);
    expect(sign.items.find((i) => i.type === 'image')).toMatchObject({ backdrop: '#0b0c0c', optional: true });
    const fallback = signPage(model({ logo: { src: '/l.png', alt: '' } }), measure);
    expect(fallback.items.find((i) => i.type === 'image')).toMatchObject({ backdrop: palette.background });
  });

  it('stays readable, whatever the scheme', () => {
    const clash = model({ style: { ...siteStyle, nav: { ...siteStyle.nav, background: '#808080', color: '#7f7f7f' } } });
    expect(contrast(textItems(signPage(clash, measure))[0].color, '#808080')).toBeGreaterThanOrEqual(4.5);
  });
  it('shrinks a long title to fit', () => {
    const sign = signPage(model({ title: 'Quite a lot of words in this title which goes on for a while indeed' }), measure);
    for (const item of textItems(sign)) expect(item.y).toBeLessThan(sign.pxHeight);
  });
});

const links = (n: number, role: LinkTarget['role'] = 'nav'): LinkTarget[] =>
  Array.from({ length: n }, (_, i) => ({ href: `https://site.test/${role}${i}`, label: `${role} ${i}`, role }));
const manyParas = (n: number) => {
  const words = Array.from({ length: 700 }, () => 'word').join(' ');
  return Array.from({ length: n }, () => para(words));
};

describe('arranging the walls', () => {
  const fakePages = (n: number, opensAt: number[] = []) => Array.from({ length: n }, (_, i) => ({ widthM: 1.8, ...(opensAt.includes(i) ? { opensSection: true } : {}) }) as PosterPage);
  const pagesOf = (items: { kind: string }[]) => items.flatMap((i) => (i.kind === 'poster' ? [(i as unknown as { page: PosterPage }).page] : []));

  it('keeps the menu doors together, by the entrance, half to each side', () => {
    const pages_ = fakePages(4);
    const { left, right } = arrangeWalls(pages_, links(3), null);
    expect(left.map((i) => i.kind)).toEqual(['door', 'door', 'poster', 'poster']);
    expect(right.map((i) => i.kind)).toEqual(['poster', 'poster', 'door']);
    expect([...pagesOf(left), ...pagesOf(right)]).toEqual(pages_);
  });
  it('handles doors only and posters only', () => {
    expect(arrangeWalls([], links(2), null).left.map((i) => i.kind)).toEqual(['door']);
    expect(arrangeWalls([], links(2), null).right.map((i) => i.kind)).toEqual(['door']);
    // Two pages of one section stay together, on one wall.
    expect(arrangeWalls(fakePages(2), [], null).run).toBeCloseTo(1.8 * 2 + 0.6);
    expect(arrangeWalls(fakePages(2, [1]), [], null).run).toBeCloseTo(1.8);
  });
  it('balances the walls, without reordering', () => {
    const pages_ = fakePages(6);
    const { left, right, run: length } = splitWalls(pages_.map((page) => ({ kind: 'poster', page, width: 1.8 })));
    expect(left.length).toBe(3);
    expect(right.length).toBe(3);
    expect(length).toBeCloseTo(1.8 * 3 + 0.6 * 2);
    expect(pagesOf([...left, ...right])).toEqual(pages_);
  });
  it('parts the walls between sections rather than within one', () => {
    // Sections of 2 and 4: balanced would be 3 and 3, through the middle of the second.
    const pages_ = fakePages(6, [2]);
    const { left, right } = arrangeWalls(pages_, [], null);
    expect(pagesOf(left)).toEqual(pages_.slice(0, 2));
    expect(pagesOf(right)).toEqual(pages_.slice(2));
  });
  it('still parts a section when keeping it whole would make the room far longer', () => {
    const pages_ = fakePages(8);
    const { left, right } = arrangeWalls(pages_, [], null);
    expect(left.length).toBe(4);
    expect(right.length).toBe(4);
  });
  it('hangs the middle of the reading across a free far wall, in order', () => {
    const pages_ = fakePages(6, [2, 4]);
    const { left, far, right } = arrangeWalls(pages_, [], 8.5);
    expect(far.length).toBeGreaterThan(0);
    expect([...pagesOf(left), ...far, ...pagesOf(right)]).toEqual(pages_);
    expect(far.reduce((sum, page) => sum + page.widthM, 0) + (far.length - 1) * 0.6).toBeLessThanOrEqual(8.5);
  });
  it('handles an empty room', () => {
    expect(splitWalls([]).run).toBe(0);
    expect(arrangeWalls([], [], 8).run).toBe(0);
  });
});

describe('planBuilding', () => {
  it('always produces a room with a way out, even for an empty page', () => {
    const plan = planBuilding(model(), measure);
    expect(plan.rooms).toHaveLength(1);
    const [room] = plan.rooms;
    expect(room.length).toBe(MIN_ROOM_LENGTH);
    expect(room.doors.map((d) => d.kind)).toEqual(['exit', 'home']);
    expect(room.doors.find((d) => d.kind === 'home')?.x).toBe(0);
    expect(room.sign.page.items.length).toBeGreaterThan(0);
  });

  it('makes doors of the main navigation only', () => {
    const plan = planBuilding(model({ links: [...links(2, 'nav'), ...links(2, 'standalone'), ...links(2, 'inline')] }), measure);
    const hrefs = plan.rooms[0].doors.filter((d) => d.kind === 'link').map((d) => d.href);
    expect(hrefs).toEqual(['https://site.test/nav0', 'https://site.test/nav1']);
  });

  it('carries door labels and images', () => {
    const plan = planBuilding(model({ links: [{ href: 'https://a.test/', label: 'A', role: 'nav', imageSrc: '/i.png' }] }), measure);
    expect(plan.rooms[0].doors[0]).toMatchObject({ kind: 'link', label: 'A', href: 'https://a.test/', imageSrc: '/i.png' });
  });

  it('splits long pages into a chain of rooms', () => {
    const plan = planBuilding(model({ blocks: manyParas(30) }), measure);
    expect(plan.rooms.length).toBeGreaterThan(1);
    plan.rooms.forEach((room, i) => {
      expect(room.index).toBe(i);
      expect(room.posters.filter((p) => p.rotationY !== 0).length).toBeLessThanOrEqual(MAX_POSTERS_PER_ROOM);
      const kinds = room.doors.map((d) => d.kind);
      expect(kinds).toContain('exit');
      expect(kinds.includes('prev')).toBe(i > 0);
      expect(kinds.includes('next')).toBe(i < plan.rooms.length - 1);
    });
    const middle = plan.rooms[1];
    expect(middle.doors.find((d) => d.kind === 'next')?.targetRoom).toBe(2);
    expect(middle.doors.find((d) => d.kind === 'prev')?.targetRoom).toBe(0);
  });

  it('labels room doors with the heading beyond them', () => {
    const words = Array.from({ length: 500 }, () => 'word').join(' ');
    const blocks: Block[] = [{ kind: 'heading', level: 1, runs: [run('Page')], align: 'left' }, para(words)];
    for (let i = 0; i < MAX_POSTERS_PER_ROOM; i++) blocks.push({ kind: 'heading', level: 3, runs: [run(`Part ${i}`)], align: 'left' }, para(words), para(words), para(words));
    blocks.push({ kind: 'heading', level: 2, runs: [run('Later chapter')], align: 'left' }, para(words));
    const plan = planBuilding(model({ blocks }), measure);
    expect(plan.rooms.length).toBeGreaterThan(1);
    const firstHeading = plan.rooms[1].posters.flatMap((p) => (p.page.firstHeading ? [p.page.firstHeading] : []))[0];
    expect(plan.rooms[0].doors.find((d) => d.kind === 'next')?.label).toBe(firstHeading);
  });

  it('labels a door into a room opening mid-section with the section it continues', () => {
    const words = Array.from({ length: 12000 }, () => 'word').join(' ');
    const blocks: Block[] = [{ kind: 'heading', level: 2, runs: [run('Long chapter')], align: 'left' }, para(words)];
    const plan = planBuilding(model({ blocks }), measure);
    expect(plan.rooms.length).toBeGreaterThan(1);
    expect(plan.rooms[0].doors.find((d) => d.kind === 'next')?.label).toBe('Long chapter');
    expect(plan.rooms[1].doors.find((d) => d.kind === 'prev')?.label).toBe('Long chapter');
  });

  it('caps doors per room', () => {
    const plan = planBuilding(model({ links: links(40, 'nav') }), measure);
    expect(plan.rooms[0].doors.filter((d) => d.kind === 'link')).toHaveLength(MAX_DOORS_PER_ROOM);
  });

  it('never loses a nav link: overflow is on a board of hatches', () => {
    const nav = links(30, 'nav');
    const plan = planBuilding(model({ links: nav }), measure);
    const reachable = new Set(
      plan.rooms.flatMap((room) => [
        ...room.doors.flatMap((d) => (d.href ? [d.href] : [])),
        ...room.posters.flatMap((p) => p.page.hotspots.map((h) => h.href)),
        ...room.posters.flatMap((p) => (p.page.hatches ?? []).map((h) => h.href)),
      ]),
    );
    for (const link of nav) expect(reachable, link.href).toContain(link.href);
    expect(plan.rooms.flatMap((room) => room.posters).some((p) => p.page.hatches?.length)).toBe(true);
  });

  it('puts the navigation doors in the first room', () => {
    const plan = planBuilding(model({ blocks: manyParas(30), links: links(6, 'nav') }), measure);
    const counts = plan.rooms.map((r) => r.doors.filter((d) => d.kind === 'link').length);
    expect(counts[0]).toBe(6);
    expect(counts.slice(1).every((c) => c === 0)).toBe(true);
  });

  it('gives every room a doorway out to the landscape', () => {
    for (const hasBack of [true, false]) {
      const plan = planBuilding(model({ blocks: manyParas(30) }), measure, { hasBack });
      expect(plan.rooms.length).toBeGreaterThan(2);
      for (const room of plan.rooms) expect(room.doors.filter((d) => d.kind === 'home')).toHaveLength(1);
    }
  });

  it('leaves out Back when the doorway already does the same thing', () => {
    const plan = planBuilding(model(), measure, { hasBack: false });
    expect(plan.rooms[0].doors.map((d) => d.kind)).toEqual(['home']);
    expect(plan.rooms[0].doors[0].x).toBe(0);
  });

  it('has the ways back on the wall behind you, and the way on ahead', () => {
    const plan = planBuilding(model({ blocks: manyParas(30) }), measure);
    const doors = plan.rooms[1].doors;
    for (const kind of ['home', 'exit', 'prev']) {
      const door = doors.find((d) => d.kind === kind)!;
      expect(door.z, kind).toBeGreaterThan(0);
      expect(door.rotationY, kind).toBeCloseTo(Math.PI);
    }
    const next = doors.find((d) => d.kind === 'next')!;
    expect(next.z).toBeLessThan(0);
    expect(next.rotationY).toBe(0);
  });

  it('centres the valley door and spaces other entrance doors around it', () => {
    const plan = planBuilding(model({ blocks: manyParas(30) }), measure);
    const entrance = plan.rooms[1].doors.filter((d) => d.kind !== 'next');
    expect(entrance.map((d) => d.kind)).toEqual(['prev', 'exit', 'home']);
    expect(entrance.find((d) => d.kind === 'home')?.x).toBe(0);
    expect(entrance.filter((d) => d.kind !== 'home').map((d) => d.x)).toEqual([-2.4, 2.4]);
    for (const door of entrance) expect(Math.abs(door.x) + DOOR_WIDTH / 2).toBeLessThan(ROOM_WIDTH / 2);
  });

  it('never has a poster on a door', () => {
    for (const blocks of [manyParas(30), manyParas(2), [{ kind: 'image', src: '/p', alt: '', widthPx: 2000, heightPx: 500 } as Block, ...manyParas(20)]]) {
      for (const room of planBuilding(model({ blocks }), measure).rooms) {
        const far = room.doors.filter((d) => d.rotationY === 0);
        for (const poster of room.posters.filter((p) => p.rotationY === 0)) {
          for (const door of far) {
            const apart = poster.x + poster.page.widthM / 2 <= door.x - DOOR_WIDTH / 2 || poster.x - poster.page.widthM / 2 >= door.x + DOOR_WIDTH / 2;
            expect(apart).toBe(true);
          }
        }
      }
    }
  });

  it('stands the sign on a podium in the middle of the room', () => {
    for (const room of planBuilding(model({ blocks: manyParas(30) }), measure).rooms) {
      expect([room.sign.x, room.sign.z]).toEqual([0, 0]);
      expect(room.sign.page.widthM).toBeLessThan(2);
    }
  });

  describe('no posters of single words, sentences or titles', () => {
    const short = (text: string): Block => para(text);
    const heading = (text: string, level: 1 | 2 = 2): Block => ({ kind: 'heading', level, runs: [run(text)], align: 'left' });
    const pictureBlock: Block = { kind: 'image', src: '/p', alt: '', widthPx: 800, heightPx: 600 };
    const words = Array.from({ length: 300 }, () => 'word').join(' ');
    const allPosters = (blocks: Block[]) => planBuilding(model({ blocks }), measure).rooms.flatMap((room) => room.posters);
    const lengthOf = (page: PosterPage) => page.items.reduce((sum, item) => sum + (item.type === 'text' ? item.text.length : 0), 0);
    const expectNoSlightPosters = (blocks: Block[]) => {
      for (const poster of allPosters(blocks)) {
        if (!poster.page.items.some((item) => item.type === 'image')) expect(lengthOf(poster.page)).toBeGreaterThanOrEqual(120);
      }
    };

    it('between pictures', () => {
      expectNoSlightPosters([para(words), pictureBlock, short('Shop now'), pictureBlock, short('Read more'), pictureBlock, para(words)]);
    });
    it('after a long run of text', () => {
      const long = Array.from({ length: 3000 }, () => 'word').join(' ');
      expectNoSlightPosters([para(long), short('The end.')]);
    });
    it('from a heading at the end of a page', () => {
      expectNoSlightPosters([para(Array.from({ length: 3000 }, () => 'word').join(' ')), heading('Related')]);
    });
    it('from a heading and a line, on the far wall', () => {
      const posters = allPosters([heading('Title', 1), short('One sentence here.'), pictureBlock, para(words)]);
      const far = posters.filter((poster) => poster.rotationY === 0);
      for (const poster of far) if (!poster.page.picture) expect(lengthOf(poster.page)).toBeGreaterThan(120);
      const text = posters.flatMap((p) => p.page.items).flatMap((i) => (i.type === 'text' ? [i.text] : [])).join(' ');
      expect(text).toContain('One sentence here.');
    });
    it('keeps the words that were folded in', () => {
      const long = Array.from({ length: 3000 }, () => 'word').join(' ');
      const text = allPosters([para(long), short('The very end.')]).flatMap((p) => p.page.items).flatMap((i) => (i.type === 'text' ? [i.text] : [])).join(' ');
      expect(text).toContain('The very end.');
    });
    it('keeps folded links clickable, in the right place', () => {
      const long = Array.from({ length: 3000 }, () => 'word').join(' ');
      const link: Block = { kind: 'paragraph', align: 'left', runs: [run('Click', { href: 'https://a.test/' })] };
      const poster = allPosters([para(long), link]).find((p) => p.page.hotspots.length)!;
      const [spot] = poster.page.hotspots;
      expect(spot.y).toBeGreaterThan(100);
      expect(spot.y + spot.height).toBeLessThanOrEqual(poster.page.pxHeight);
      const text = poster.page.items.find((i) => i.type === 'text' && i.text === 'Click')!;
      expect(text.y).toBeGreaterThanOrEqual(spot.y);
      expect(text.y).toBeLessThanOrEqual(spot.y + spot.height);
    });
    it('still shows a page that is only a sentence', () => {
      const posters = allPosters([short('This page says one thing only.')]);
      expect(posters).toHaveLength(1);
    });
    it('counts a word beside a picture as its caption, on the same poster', () => {
      const posters = allPosters([pictureBlock, short('Menu')]);
      expect(posters).toHaveLength(1);
    });
    it('fits a folded poster within the room', () => {
      const long = Array.from({ length: 3000 }, () => 'word').join(' ');
      for (const poster of allPosters([para(long), short('A'), short('B'), short('C')])) {
        expect(poster.y + poster.page.heightM / 2).toBeLessThan(4.4);
      }
    });
    it('folds in a menu overflow of one link', () => {
      const plan = planBuilding(model({ blocks: [para(words)], links: links(9, 'nav') }), measure);
      const posters = plan.rooms.flatMap((room) => room.posters);
      expect(posters).toHaveLength(1);
    });
  });

  it('places everything on the walls, inside the room, without overlap', () => {
    const plan = planBuilding(model({ blocks: manyParas(9), links: links(6, 'nav') }), measure);
    const [room] = plan.rooms;
    type Span = { z: number; width: number };
    const onWall = (x: number): Span[] => [
      ...room.posters.filter((p) => p.x === x).map((p) => ({ z: p.z, width: p.page.widthM })),
      ...room.doors.filter((d) => d.x === x).map((d) => ({ z: d.z, width: DOOR_WIDTH })),
    ];
    for (const x of [-ROOM_WIDTH / 2 + 0.02, ROOM_WIDTH / 2 - 0.02]) {
      const spans = onWall(x).sort((a, b) => a.z - b.z);
      expect(spans.length).toBeGreaterThan(0);
      spans.forEach((span, i) => {
        expect(Math.abs(span.z) + span.width / 2).toBeLessThanOrEqual(room.length / 2);
        if (i > 0) expect(spans[i - 1].z + spans[i - 1].width / 2).toBeLessThan(span.z - span.width / 2);
      });
    }
  });

  it('keeps posters above the floor and below the ceiling', () => {
    const blocks: Block[] = [...manyParas(5), { kind: 'image', src: '/t.png', alt: '', widthPx: 500, heightPx: 3000 }];
    const [room] = planBuilding(model({ blocks }), measure).rooms;
    for (const poster of room.posters) {
      expect(poster.y - poster.page.heightM / 2).toBeGreaterThan(0);
      expect(poster.y + poster.page.heightM / 2).toBeLessThan(room.height);
    }
    expect(room.sign.y + room.sign.page.heightM / 2).toBeLessThan(room.height);
  });

  it('runs clockwise: reading order is down the left wall and back up the right', () => {
    const [room] = planBuilding(model({ blocks: manyParas(6) }), measure).rooms;
    const onSideWalls = room.posters.filter((p) => p.rotationY !== 0);
    const left = onSideWalls.filter((p) => p.x < 0);
    const right = onSideWalls.filter((p) => p.x > 0);
    expect(left[0].z).toBeGreaterThan(left[1].z);
    expect(right[0].z).toBeLessThan(right[1].z);
    expect(onSideWalls.slice(0, left.length)).toEqual(left);
  });

  it('faces every poster into the room', () => {
    const [room] = planBuilding(model({ blocks: manyParas(4) }), measure).rooms;
    for (const poster of room.posters.filter((p) => p.rotationY !== 0)) {
      // A plane's normal is +z rotated by its yaw; it must point back toward the centre.
      const normalX = Math.sin(poster.rotationY);
      expect(Math.sign(normalX)).toBe(-Math.sign(poster.x));
    }
  });

  it('grows the room for its content', () => {
    const small = planBuilding(model({ blocks: manyParas(1) }), measure).rooms[0];
    const big = planBuilding(model({ blocks: manyParas(9), links: links(8, 'nav') }), measure).rooms[0];
    expect(big.length).toBeGreaterThan(small.length);
  });
});

describe('site formatting on posters', () => {
  const box = (over: Partial<BoxStyle> = {}): BoxStyle => ({ id: 1, surface: { color: '#334455' }, filled: true, edges: {}, radiusPx: 0, wide: false, ...over });
  const para2 = (text: string, over: Partial<Extract<Block, { kind: 'paragraph' }>> = {}): Block => ({ kind: 'paragraph', runs: [run(text)], align: 'left', ...over });
  const boxes = (page: PosterPage) => page.items.filter((i): i is BoxItem => i.type === 'box');

  it('draws a card around its text, scaled from the site', () => {
    const [page] = pages([para2('x', { background: '#334455', box: box({ radiusPx: 8, edges: { top: { width: 2, color: '#ff0000' } }, shadow: { x: 0, y: 4, blur: 10, color: '#000000' } }) })]);
    const [card] = boxes(page);
    const scale = BODY_TEXT_PX / 16;
    expect(card.radius).toBeCloseTo(8 * scale);
    expect(card.edges.top).toEqual({ width: 2 * scale, color: '#ff0000' });
    expect(card.shadow?.blur).toBeCloseTo(10 * scale);
    expect(card.x).toBeGreaterThan(0);
    expect(card.x).toBeLessThan(textItems(page)[0].x);
  });

  it('runs a wide box the full width of the poster', () => {
    const [card] = boxes(pages([para2('x', { box: box({ wide: true }) })])[0]);
    expect(card.x).toBe(0);
    expect(card.width).toBe(POSTER_W_M * PX_PER_M);
  });

  it('draws one box around all the blocks in it', () => {
    const shared = box();
    const [page] = pages([para2('a', { box: shared }), para2('b', { box: shared })]);
    const [card] = boxes(page);
    expect(boxes(page)).toHaveLength(1);
    expect(card.y + card.height).toBeGreaterThan(textItems(page)[1].y);
  });

  it('paints nothing inside a box that only has edges', () => {
    const [card] = boxes(pages([para2('x', { box: box({ filled: false, edges: { bottom: { width: 1, color: '#fff' } } }) })])[0]);
    expect(card.surface).toBeUndefined();
  });

  it('lets a site\'s colour stand over an image, whose brightness can\'t be known', () => {
    const over = { box: box({ surface: { color: '#ffffff', image: { src: '/i.png', repeat: false, widthPx: 0, heightPx: 0 } } }) };
    const [page] = pages([{ kind: 'paragraph', runs: [run('x', { style: style({ color: '#ffffff' }) })], align: 'left', background: '#ffffff', ...over }]);
    expect(textItems(page)[0].color).toBe('#ffffff');
  });

  it('judges text over a gradient against the gradient', () => {
    const over = { box: box({ surface: { color: '#ffffff', gradient: { type: 'linear' as const, angleDeg: 90, stops: [{ color: '#000000', at: null }, { color: '#000000', at: null }] } } }) };
    const [page] = pages([{ kind: 'paragraph', runs: [run('x', { style: style({ color: '#ffffff' }) })], align: 'left', ...over }]);
    expect(textItems(page)[0].color).toBe('#ffffff');
  });

  it('uses the site\'s left border instead of adding a quote bar', () => {
    const [page] = pages([{ kind: 'quote', runs: [run('q')], align: 'left', box: box({ filled: false, edges: { left: { width: 4, color: '#00ff00' } } }) }]);
    expect(page.items.some((i) => i.type === 'rect')).toBe(false);
  });

  it('spaces blocks by the site\'s margins, collapsing as CSS does', () => {
    const gap = (top: number, bottom: number) => {
      const [page] = pages([para2('a', { marginBottomPx: bottom }), para2('b', { marginTopPx: top })]);
      const [a, b] = textItems(page);
      return b.y - a.y;
    };
    expect(gap(32, 8)).toBeGreaterThan(gap(8, 8));
    expect(gap(32, 8)).toBeCloseTo(gap(8, 32));
  });

  it('keeps absurd margins in check', () => {
    const [page] = pages([para2('a'), para2('b', { marginTopPx: 2000 })]);
    const [a, b] = textItems(page);
    expect(b.y - a.y).toBeLessThan(BODY_TEXT_PX * 6);
  });

  it('carries text decoration through to the drawn text', () => {
    const shadow = { x: 1, y: 1, blur: 2, color: '#000000' };
    const [page] = pages([{ kind: 'paragraph', runs: [run('x', { style: style({ letterSpacingEm: 0.1, strike: true, background: '#ff0000', backgroundRadiusPx: 4, shadow }) })], align: 'left' }]);
    const [item] = textItems(page);
    const scale = fontPx(16, 16) / 16;
    expect(item.letterSpacingPx).toBeCloseTo(0.1 * fontPx(16, 16));
    expect(item).toMatchObject({ strike: true, background: '#ff0000' });
    expect(item.backgroundRadiusPx).toBeCloseTo(4 * scale);
    expect(item.shadow?.blur).toBeCloseTo(2 * scale);
  });

  it('follows the site on underlines, defaulting to underlining links', () => {
    const decorated = (underline: boolean | undefined, href?: string) => textItems(pages([{ kind: 'paragraph', runs: [run('x', { style: style({ underline }), ...(href ? { href } : {}) })], align: 'left' }])[0])[0].underline;
    expect(decorated(undefined, 'https://a.test/')).toBe(true);
    expect(decorated(false, 'https://a.test/')).toBe(false);
    expect(decorated(true)).toBe(true);
    expect(decorated(undefined)).toBe(false);
  });

  it('fills and aligns table cells', () => {
    const [page] = pages([{ kind: 'table', ruleColor: '#00ff00', rows: [{ header: false, cells: [[run('a')], [run('b')]], cellStyles: [{ background: '#ff0000' }, { align: 'right' }] }] }]);
    const rects = page.items.filter((i): i is RectItem => i.type === 'rect');
    expect(rects.some((i) => i.color === '#ff0000')).toBe(true);
    const a = textItems(page).find((i) => i.text === 'a')!;
    const b = textItems(page).find((i) => i.text === 'b')!;
    expect(b.x + b.width).toBeGreaterThan(page.pxWidth - 54 - 2);
    expect(a.x).toBe(54);
  });

  it('passes image rounding and cropping to the painter', () => {
    const big: Block = { kind: 'image', src: '/a.png', alt: '', widthPx: 800, heightPx: 400, radiusPx: 16, cover: true };
    expect(pages([big])[0].items[0]).toMatchObject({ cover: true, radius: expect.any(Number) });
    const small: Block = { kind: 'image', src: '/a.png', alt: '', widthPx: 120, heightPx: 110, radiusPx: 4 };
    expect(pages([small])[0].items[0]).toMatchObject({ radius: 8 });
  });

  it('uses per-fragment line heights', () => {
    const lineGap = (lineHeight?: number) => {
      const [a, b] = textItems(pages([{ kind: 'paragraph', runs: [run('a', { style: style({ lineHeight }) }), run('\n', { style: style({ lineHeight }) }), run('b', { style: style({ lineHeight }) })], align: 'left' }])[0]);
      return b.y - a.y;
    };
    expect(lineGap(2)).toBeGreaterThan(lineGap(1.1));
  });
});

describe('listMarker', () => {
  it.each([
    ['disc', 1, '•'],
    ['circle', 1, '◦'],
    ['square', 1, '▪'],
    ['decimal', 3, '3.'],
    ['decimal-leading-zero', 3, '03.'],
    ['lower-alpha', 2, 'b.'],
    ['upper-alpha', 28, 'AB.'],
    ['lower-roman', 4, 'iv.'],
    ['upper-roman', 1994, 'MCMXCIV.'],
  ])('renders %s item %i as %s', (type, n, expected) => {
    expect(listMarker(type, false, n as number, 0)).toBe(expected);
  });
  it('falls back by list kind and depth', () => {
    expect(listMarker(undefined, true, 2, 0)).toBe('2.');
    expect(listMarker('georgian', false, 1, 1)).toBe('◦');
    expect(listMarker(undefined, false, 1, 9)).toBe('▪');
  });
});
