import { describe, expect, it } from 'vitest';
import { hitTestPage, paginate, Paginator, type BoxItem, type RectItem, type TextItem } from '../../src/layout/poster';
import { BODY_TEXT_PX } from '../../src/layout/scale';
import { paintPoster } from '../../src/scene/painter';
import { contrast } from '../../src/site/color';
import type { Palette } from '../../src/site/model';
import { extractFixture } from './formatFixtures';
import { measure, recordingContext } from './helpers';

const palette: Palette = { background: '#777777', surface: '#f5f5f5', text: '#111111', heading: '#111111', link: '#0062c7', accent: '#444444' };
const model = () => extractFixture();
const pages = () => paginate(model().blocks, palette, 16, measure);
const boxes = (page: ReturnType<typeof pages>[number]) => page.items.filter((item): item is BoxItem => item.type === 'box');
const rects = (page: ReturnType<typeof pages>[number]) => page.items.filter((item): item is RectItem => item.type === 'rect');
const texts = (page: ReturnType<typeof pages>[number]) => page.items.filter((item): item is TextItem => item.type === 'text');

describe('added-confirmation formatting regression', () => {
  it('keeps the black section as a painted backdrop under the edge-only column, not as pale air around white words', () => {
    const source = model();
    const product = source.blocks.filter((block) => block.kind === 'heading' || block.kind === 'paragraph').slice(0, 5);
    for (const block of product) {
      expect(block).toMatchObject({ background: '#000000', box: { filled: false, edges: { right: { width: 1, color: '#ffffff' } }, backdrop: { color: '#000000', wide: true } } });
    }
    const [page] = pages();
    const black = rects(page).find((item) => item.color === '#000000' && item.width === page.pxWidth)!;
    expect(black).toBeDefined();
    const divider = boxes(page).find((item) => item.edges.right && !item.surface)!;
    expect(divider).toMatchObject({ x: 30, width: 1020, radius: 0 });
    expect(divider.edges.right).toEqual({ width: expect.closeTo(1.875, 4), color: '#ffffff' });
    const words = texts(page).filter((item) => ['Item added to your cart', 'Fixed generic prototyping board', 'Product ID: 5200', 'Price: $1.95', 'Qty: 1'].includes(item.text));
    expect(words).toHaveLength(5);
    for (const word of words) {
      expect(word.color).toBe('#ffffff');
      expect(word.x).toBeGreaterThanOrEqual(black.x);
      expect(word.y - word.sizePx!).toBeGreaterThanOrEqual(black.y);
      expect(word.y).toBeLessThanOrEqual(black.y + black.height);
      expect(contrast(word.color, black.color)).toBeGreaterThanOrEqual(3);
    }
    const ctx = recordingContext();
    paintPoster(ctx, page, () => null);
    const paintedRects = ctx.calls.filter((call) => call.op === 'fillRect');
    expect(paintedRects).toContainEqual(expect.objectContaining({ args: [black.x, black.y, black.width, black.height], fillStyle: '#000000' }));
    expect(paintedRects).toContainEqual(expect.objectContaining({ fillStyle: '#ffffff' }));
  });

  it('renders View Your Cart as a bounded filled control whose whole painted box is the link hotspot', () => {
    const source = model();
    const view = source.blocks.find((block) => block.kind === 'paragraph' && block.runs.some((run) => run.href?.endsWith('/shopping_cart')));
    expect(view).toMatchObject({ kind: 'paragraph', align: 'center', background: '#0062c7', box: { filled: true, radiusPx: 4, surface: { color: '#0062c7' }, metrics: { widthPx: 303, heightPx: 30, paddingPx: { left: 15, right: 15 } }, backdrop: { color: '#000000', wide: true } } });
    const [page] = pages();
    const region = boxes(page).find((item) => item.surface?.color === '#0062c7')!;
    expect(region).toBeDefined();
    expect(region.width).toBeLessThan(page.pxWidth - 200);
    expect(region.height).toBeLessThan(BODY_TEXT_PX * 2.3 + 1);
    expect(region.height).toBeGreaterThan(BODY_TEXT_PX);
    expect(region.radius).toBeCloseTo(7.5, 4);
    const [spot] = page.hotspots;
    expect(page.hotspots).toHaveLength(1);
    expect(spot).toMatchObject({ href: 'https://shop.example/shopping_cart', label: 'View Your Cart', x: region.x, y: region.y, width: region.width, height: region.height });
    for (const [dx, dy] of [[2, 2], [region.width - 2, 2], [2, region.height - 2], [region.width - 2, region.height - 2], [region.width / 2, region.height / 2]]) {
      expect(hitTestPage(page, region.x + dx, region.y + dy)).toMatchObject({ href: spot.href });
    }
    expect(hitTestPage(page, region.x - 3, region.y + region.height / 2)).toBeNull();
    expect(hitTestPage(page, region.x + region.width / 2, region.y + region.height + 3)).toBeNull();
    const label = texts(page).find((item) => item.text === 'View Your Cart')!;
    expect(label.color).toBe('#ffffff');
    expect(contrast(label.color, region.surface!.color)).toBeGreaterThanOrEqual(4.5);
    expect(label.underline).toBe(false);
    const ctx = recordingContext();
    paintPoster(ctx, page, () => null);
    expect(ctx.calls).toContainEqual(expect.objectContaining({ op: 'fillRect', args: [region.x, region.y, region.width, region.height], fillStyle: '#0062c7' }));
    expect(ctx.calls).toContainEqual(expect.objectContaining({ op: 'fillText', args: ['View Your Cart', label.x, label.y], fillStyle: '#ffffff' }));
  });

  it('keeps or and Return to Shopping as non-interactive content after the CTA, not invented links or shared hit rectangles', () => {
    const [page] = pages();
    const view = page.items.find((item): item is BoxItem => item.type === 'box' && item.surface?.color === '#0062c7')!;
    const following = texts(page).filter((item) => item.y > view.y + view.height && (item.text === 'or' || item.text.startsWith('Return')));
    expect(following.map((item) => item.text)).toEqual(['or', 'Return to Shopping']);
    expect(following[0].y).toBeLessThan(following[1].y);
    expect(page.hotspots.filter((spot) => spot.label.includes('Return') || spot.label === 'or')).toEqual([]);
    expect(page.hotspots).toHaveLength(1);
  });

  it('lifts a solely contained inline-block button link onto its paragraph block and poster control', () => {
    const html = `<!doctype html><head><style>body{background:#fff}</style></head><body><p style="text-align:center;background:#000"><a href="/cart" style="display:inline-block;background:#06c;color:#fff;padding:7px 17px;border-radius:5px;height:32px;line-height:32px;font-size:14px;text-decoration:none">Go to Cart</a></p></body>`;
    const m = extractFixture(html, 'https://shop.example/added', false);
    const paragraph = m.blocks.find((block) => block.kind === 'paragraph');
    expect(paragraph).toMatchObject({ kind: 'paragraph', align: 'center', background: '#0066cc', box: { surface: { color: '#0066cc' }, filled: true, radiusPx: 5, metrics: { heightPx: 32, paddingPx: { left: 17, right: 17 } } } });
    const [page] = paginate(m.blocks, palette, 16, measure);
    const action = boxes(page).find((item) => item.surface?.color === '#0066cc')!;
    expect(action.width).toBeLessThan(page.pxWidth - 200);
    expect(action.height).toBeCloseTo(32 * (BODY_TEXT_PX / 16), 3);
    expect(page.hotspots).toHaveLength(1);
    expect(page.hotspots[0]).toMatchObject({ x: action.x, y: action.y, width: action.width, height: action.height, href: 'https://shop.example/cart', label: 'Go to Cart' });
  });

  it('keeps left-aligned filled card links as full-width poster boxes with text hotspots, not CTAs', () => {
    const html = `<body style="background:#777777"><div style="background:#ffffff;border-radius:6px;padding:14px;text-align:left"><p><a href="/cart" style="color:#000;text-decoration:none">View Your Cart</a></p></div></body>`;
    const m = extractFixture(html, 'https://shop.example/added', false);
    const paragraph = m.blocks.find((block) => block.kind === 'paragraph');
    expect(paragraph).toMatchObject({ align: 'left', box: { filled: true, radiusPx: 6 } });
    const [page] = paginate(m.blocks, palette, 16, measure);
    const card = boxes(page).find((item) => item.surface?.color === '#ffffff')!;
    expect(card.width).toBeGreaterThan(900);
    expect(page.hotspots).toHaveLength(1);
    expect(page.hotspots[0].width).toBeLessThan(card.width);
    expect(page.hotspots[0].height).toBeLessThan(card.height);
  });

  it('keeps a paragraph of competing filled links as separate fragment hotspots on its box', () => {
    const html = `<body><p style="text-align:center;background:#06c;color:#fff;padding:8px 18px;height:32px;line-height:32px;border-radius:5px"><a href="/a" style="color:#fff">A</a> or <a href="/b" style="color:#fff">B</a></p></body>`;
    const m = extractFixture(html, 'https://shop.example/added', false);
    const [page] = paginate(m.blocks, palette, 16, measure);
    const region = boxes(page).find((item) => item.surface?.color === '#0066cc')!;
    expect(region.width).toBeGreaterThan(900);
    expect(page.hotspots.map((spot) => spot.href)).toEqual(['https://shop.example/a', 'https://shop.example/b']);
    expect(page.hotspots.every((spot) => spot.width < region!.width / 2)).toBe(true);
  });

  it('does not turn CTA-styled list items or fieldsets into floating poster buttons', () => {
    const html = `<body><ul><li style="background:#06c;border-radius:4px;padding:6px 16px;text-align:center"><a href="/cart" style="color:#fff">View Your Cart</a></li></ul><fieldset style="background:#06c;color:#fff;border-radius:4px;padding:8px"><legend>Cart</legend><a href="/cart" style="color:#fff">View Your Cart</a></fieldset></body>`;
    const m = extractFixture(html, 'https://shop.example/added', false);
    expect(m.blocks.some((block) => block.kind === 'paragraph' && block.box?.surface.color === '#0066cc')).toBe(false);
    const [page] = paginate(m.blocks, palette, 16, measure);
    expect(page.hotspots.every((spot) => spot.width < page.pxWidth - 200)).toBe(true);
    expect(boxes(page).filter((item) => item.surface?.color === '#0066cc')).toHaveLength(0);
  });

  it('preserves the fixture’s source accessible label and destination as the one hotspot without adding form state', () => {
    const [spot] = pages()[0].hotspots;
    expect(spot).toMatchObject({ label: 'View Your Cart', href: 'https://shop.example/shopping_cart' });
    expect(spot).not.toHaveProperty('formId');
  });
});

describe('backdrop composition across blocks and pages', () => {
  const edgeBox = (id: number): import('../../src/site/model').BoxStyle => ({ id, surface: { color: '#000000' }, filled: false, edges: { right: { width: 1, color: '#ffffff' } }, radiusPx: 0, wide: false });
  const paragraph = (text: string, id: number): import('../../src/site/model').ParagraphBlock => ({ kind: 'paragraph', align: 'left', background: '#000000', box: edgeBox(id), runs: [{ text, style: { color: '#ffffff', fontFamily: 'serif', fontSizePx: 16, fontWeight: 400, italic: false } }] });

  it('paints one opaque section base plus the shared edge decoration around consecutive blocks', () => {
    const paginator = new Paginator(palette, 16, measure, { widthPx: 1080, maxHeightPx: 1440 });
    paginator.add(paragraph('First section words that stay readable.', 31));
    paginator.add(paragraph('Second section words that join the same frame.', 31));
    paginator.add({ ...paragraph('A filled card inside the section.', 32), background: '#111111', box: { id: 32, surface: { color: '#112233' }, filled: true, edges: {}, radiusPx: 6, wide: false } });
    paginator.add(paragraph('Back in the section.', 31));
    const [page] = paginator.finish();
    const sectionRects = page.items.filter((item): item is RectItem => item.type === 'rect' && item.color === '#000000');
    const sectionEdges = page.items.filter((item): item is BoxItem => item.type === 'box' && !item.surface && item.edges.right?.color === '#ffffff');
    expect(sectionRects).toHaveLength(2);
    expect(sectionEdges).toHaveLength(2);
    const firstRect = sectionRects[0]; const firstEdge = sectionEdges[0];
    expect(firstRect).toMatchObject({ x: 0, y: firstEdge.y, width: page.pxWidth, height: firstEdge.height });
    const texts = page.items.filter((item): item is TextItem => item.type === 'text');
    for (const text of texts.filter((item) => item.text.startsWith('First') || item.text.startsWith('Second'))) {
      expect(text.y).toBeGreaterThanOrEqual(firstRect.y);
      expect(text.y).toBeLessThanOrEqual(firstRect.y + firstRect.height);
      expect(text.color).toBe('#ffffff');
    }
    const card = page.items.find((item): item is BoxItem => item.type === 'box' && item.surface?.color === '#112233')!;
    expect(card).toBeDefined();
    expect(texts.find((item) => item.text.startsWith('A filled'))!.color).toBe('#ffffff');
  });

  it('repaints the section base and edge on each poster when the shared box breaks across pages', () => {
    const paginator = new Paginator(palette, 16, measure, { widthPx: 420, maxHeightPx: 260 });
    for (let i = 0; i < 7; i++) paginator.add(paragraph(`Section paragraph ${i} with enough words to take vertical room on a narrow poster.`, 41));
    const pages = paginator.finish();
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) {
      const bodies = page.items.filter((item): item is RectItem => item.type === 'rect' && item.color === '#000000');
      const edges = page.items.filter((item): item is BoxItem => item.type === 'box' && !item.surface && item.edges.right?.color === '#ffffff');
      expect(bodies.length).toBeGreaterThanOrEqual(1);
      expect(edges.length).toBeGreaterThanOrEqual(1);
      const body = bodies[0]; const edge = edges[0];
      expect(body.y).toBeLessThanOrEqual(edge.y);
      expect(body.y + body.height).toBeGreaterThanOrEqual(edge.y + edge.height);
      for (const text of page.items.filter((item): item is TextItem => item.type === 'text')) {
        expect(text.color).toBe('#ffffff');
        expect(text.y).toBeGreaterThanOrEqual(body.y);
        expect(text.y).toBeLessThanOrEqual(body.y + body.height + 1);
      }
    }
  });

  it('leaves an edge-only box on an unfilled light page as decoration with dark poster text', () => {
    const paginator = new Paginator(palette, 16, measure, { widthPx: 500, maxHeightPx: 400 });
    paginator.add({ ...paragraph('Words on the section-less wall paper.', 51), background: undefined, runs: [{ text: 'Words on the section-less wall paper.', style: { color: '#111111', fontFamily: 'serif', fontSizePx: 16, fontWeight: 400, italic: false } }] });
    const [page] = paginator.finish();
    expect(page.items.filter((item) => item.type === 'rect')).toHaveLength(0);
    const edge = page.items.find((item): item is BoxItem => item.type === 'box')!;
    expect(edge.surface).toBeUndefined();
    expect(textsLike(page)[0].color).toBe('#111111');
  });
});

function textsLike(page: { items: import('../../src/layout/poster').DrawItem[] }): TextItem[] {
  return page.items.filter((item): item is TextItem => item.type === 'text');
}

describe('section backdrop painted with controls', () => {
  const wide = { color: '#000000', wide: true };
  const actionBox = { id: 77, surface: { color: '#0062c7' }, filled: true, edges: {}, radiusPx: 4, wide: false, metrics: { heightPx: 30, paddingPx: { top: 0, right: 15, bottom: 0, left: 15 } }, backdrop: wide } as import('../../src/site/model').BoxStyle;
  const link = (href: string, text: string) => ({ text, href, style: { color: '#ffffff', fontFamily: 'serif', fontSizePx: 14, fontWeight: 500, italic: false, lineHeight: 30 / 14 } });

  it('paints the actual black outcome section under the bounded blue CTA while keeping the CTA hotspot on the blue box', () => {
    const paragraph: import('../../src/site/model').ParagraphBlock = { kind: 'paragraph', align: 'center', background: '#0062c7', box: actionBox, runs: [link('https://shop.example/shopping_cart', 'View Your Cart')] };
    const [page] = paginate([paragraph], palette, 16, measure);
    const blue = boxes(page).find((item) => item.surface?.color === '#0062c7')!;
    expect(blue).toMatchObject({ width: expect.any(Number), height: expect.any(Number), radius: expect.any(Number) });
    const black = rects(page).find((item) => item.color === '#000000')!;
    expect(black).toMatchObject({ x: 0, width: page.pxWidth });
    expect(black.y).toBeLessThanOrEqual(blue.y);
    expect(black.y + black.height).toBeGreaterThanOrEqual(blue.y + blue.height);
    expect(page.hotspots).toEqual([{ x: blue.x, y: blue.y, width: blue.width, height: blue.height, href: 'https://shop.example/shopping_cart', label: 'View Your Cart' }]);
    expect(texts(page)[0].color).toBe('#ffffff');
    const ctx = recordingContext();
    paintPoster(ctx, page, () => null);
    expect(ctx.calls).toContainEqual(expect.objectContaining({ op: 'fillRect', args: [black.x, black.y, black.width, black.height], fillStyle: '#000000' }));
    expect(ctx.calls).toContainEqual(expect.objectContaining({ op: 'fillRect', args: [blue.x, blue.y, blue.width, blue.height], fillStyle: '#0062c7' }));
  });

  it('does not invent a section plate behind a filled control whose backdrop is not wide, and still paints filled cards on wide sections', () => {
    const narrow: import('../../src/site/model').ParagraphBlock = { kind: 'paragraph', align: 'center', background: '#0062c7', box: { ...actionBox, backdrop: { color: '#000000', wide: false } }, runs: [link('https://shop.example/cart', 'View Cart')] };
    const [narrowPage] = paginate([narrow], palette, 16, measure);
    expect(narrowPage.items.some((item) => item.type === 'rect' && item.color === '#000000')).toBe(false);
    const card: import('../../src/site/model').ParagraphBlock = { kind: 'paragraph', align: 'left', background: '#112233', box: { id: 78, surface: { color: '#112233' }, filled: true, edges: { left: { width: 2, color: '#ff0000' } }, radiusPx: 8, wide: false, backdrop: wide }, runs: [{ text: 'Card words on a filled panel.', style: { color: '#ffffff', fontFamily: 'serif', fontSizePx: 16, fontWeight: 400, italic: false } }] };
    const [cardPage] = paginate([card], palette, 16, measure);
    const black = rects(cardPage).find((item) => item.color === '#000000')!;
    expect(black).toMatchObject({ x: 0, width: cardPage.pxWidth });
    const panel = boxes(cardPage).find((item) => item.surface?.color === '#112233')!;
    expect(panel.x).toBeGreaterThan(0);
    expect(panel.edges.left).toEqual({ width: 3.75, color: '#ff0000' });
    expect(texts(cardPage)[0].color).toBe('#ffffff');
  });
});

describe('control-provenance CTAs from page markup', () => {
  it('formats an inline left-aligned button link by its anchor box, not the surrounding paragraph', () => {
    const html = `<body style="background:#777777"><p style="text-align:left"><a href="/cart" style="display:inline-block;background:#06c;color:#fff;padding:7px 17px;border-radius:5px;height:32px;line-height:32px;font-size:14px;text-decoration:none">Go to Cart</a></p></body>`;
    const m = extractFixture(html, 'https://shop.example/added', false);
    const paragraph = m.blocks.find((block) => block.kind === 'paragraph');
    expect(paragraph).toMatchObject({ align: 'left', control: 'anchor', background: '#0066cc', box: { surface: { color: '#0066cc' } } });
    const [page] = paginate(m.blocks, palette, 16, measure);
    const action = boxes(page).find((item) => item.surface?.color === '#0066cc')!;
    expect(action.x).toBe(54);
    expect(action.width).toBeLessThan(page.pxWidth - 200);
    expect(page.hotspots).toEqual([{ x: action.x, y: action.y, width: action.width, height: action.height, href: 'https://shop.example/cart', label: 'Go to Cart' }]);
  });

  it('formats a button-like block element with a single link inside it', () => {
    const html = `<body style="background:#777777"><div class="button" style="background:#06c;color:#fff;padding:7px 17px;border-radius:5px;height:32px;line-height:32px;font-size:14px;text-align:left"><a href="/cart" style="color:#fff;text-decoration:none">Go to Cart</a></div></body>`;
    const m = extractFixture(html, 'https://shop.example/added', false);
    const paragraph = m.blocks.find((block) => block.kind === 'paragraph');
    expect(paragraph).toMatchObject({ align: 'left', control: 'element', box: { surface: { color: '#0066cc' } } });
    const [page] = paginate(m.blocks, palette, 16, measure);
    const action = boxes(page).find((item) => item.surface?.color === '#0066cc')!;
    expect(action.x).toBe(54);
    expect(page.hotspots).toHaveLength(1);
  });

  it('leaves a left-aligned filled card copy link as an ordinary fragment hotspot', () => {
    const html = `<body style="background:#777777"><div style="background:#ffffff;border-radius:6px;padding:14px;text-align:left"><p><a href="/cart" style="color:#000;text-decoration:none">View Your Cart</a></p></div></body>`;
    const m = extractFixture(html, 'https://shop.example/added', false);
    const paragraph = m.blocks.find((block) => block.kind === 'paragraph');
    expect(paragraph).not.toHaveProperty('control');
    const [page] = paginate(m.blocks, palette, 16, measure);
    expect(page.hotspots).toHaveLength(1);
    expect(page.hotspots[0].width).toBeLessThan(250);
    expect(page.hotspots[0].height).toBeLessThan(50);
  });
});
