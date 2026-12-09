import { describe, expect, it } from 'vitest';
import { compactBlocks, isIndexList } from '../../src/layout/compact';
import { numericColumns, paginate, tableLayout } from '../../src/layout/poster';
import type { Block, ListBlock, ListItem, ParagraphBlock } from '../../src/site/model';
import { measure, palette, run, style } from './helpers';

const item = (text: string, children: ListBlock[] = [], href?: string): ListItem => ({ runs: [run(text, href ? { href } : {})], children });
const list = (items: ListItem[], over: Partial<ListBlock> = {}): ListBlock => ({ kind: 'list', ordered: false, markers: true, start: 1, items, ...over });
const short = (n: number) => Array.from({ length: n }, (_, i) => item(`Item ${i}`, [], `https://a.test/${i}`));
const textOf = (block: Block) => (block as ParagraphBlock).runs.map((r) => r.text).join('');
const long = 'A list item that has quite a lot to say for itself, going on well past what would count as a short label.';

describe('isIndexList', () => {
  it('recognises a long run of short items', () => {
    expect(isIndexList(list(short(8)))).toBe(true);
  });
  it('counts nested items', () => {
    expect(isIndexList(list([item('Group', [list(short(4))]), item('Other', [list(short(4))])]))).toBe(true);
  });
  it('leaves a short list of plain words as a list', () => {
    expect(isIndexList(list(Array.from({ length: 5 }, (_, i) => item(`Word ${i}`))))).toBe(false);
  });
  it('takes a short list of nothing but links for a menu', () => {
    expect(isIndexList(list(short(3)))).toBe(true);
    expect(isIndexList(list(short(2)))).toBe(false);
  });
  it('leaves a list of sentences as a list', () => {
    expect(isIndexList(list(Array.from({ length: 10 }, () => item(long))))).toBe(false);
  });
  it('tolerates a few longer items', () => {
    expect(isIndexList(list([...short(9), item(long)]))).toBe(true);
  });
  it('leaves numbered lists alone, whose numbers mean something', () => {
    expect(isIndexList(list(short(10), { ordered: true }))).toBe(false);
  });
});

describe('compactBlocks', () => {
  it('flows an index into one paragraph', () => {
    const [block, ...others] = compactBlocks([list(short(8))]);
    expect(others).toEqual([]);
    expect(block.kind).toBe('paragraph');
    expect(textOf(block)).toBe('Item 0 · Item 1 · Item 2 · Item 3 · Item 4 · Item 5 · Item 6 · Item 7');
  });
  it('keeps each item\'s link, font and colour', () => {
    const styled = short(7);
    styled[2].runs = [run('Fancy', { href: 'https://a.test/f', style: style({ color: '#ff0000', fontFamily: 'Georgia', fontWeight: 700 }) })];
    const [block] = compactBlocks([list(styled)]) as ParagraphBlock[];
    const fancy = block.runs.find((r) => r.text === 'Fancy')!;
    expect(fancy.href).toBe('https://a.test/f');
    expect(fancy.style).toMatchObject({ color: '#ff0000', fontFamily: 'Georgia', fontWeight: 700 });
  });
  it('does not make links of its separators', () => {
    const [block] = compactBlocks([list(short(7))]) as ParagraphBlock[];
    for (const separator of block.runs.filter((r) => r.text === ' · ')) expect(separator.href).toBeUndefined();
  });
  it('keeps a list\'s box and background', () => {
    const box = { id: 3, surface: { color: '#123456' }, filled: true, edges: {}, radiusPx: 0, wide: false };
    const [block] = compactBlocks([list(short(7), { box, background: '#123456' })]) as ParagraphBlock[];
    expect(block.box).toEqual(box);
    expect(block.background).toBe('#123456');
  });
  it('keeps groups together, each under its own name', () => {
    const blocks = compactBlocks([list([item('Fruit', [list(short(3))]), item('Veg', [list(short(3))])])]);
    expect(blocks.map(textOf)).toEqual(['Fruit', 'Item 0 · Item 1 · Item 2', 'Veg', 'Item 0 · Item 1 · Item 2']);
  });
  it('flattens deep nesting, however far down', () => {
    const deep = list([item('A', [list([item('B', [list([item('C', [list(short(4))])])])])])]);
    expect(compactBlocks([deep]).map(textOf)).toEqual(['A', 'B', 'C', 'Item 0 · Item 1 · Item 2 · Item 3']);
  });
  it('leaves other lists and blocks as they are', () => {
    const normal = list([item('Water'), item('Layers')]);
    const paragraph: Block = { kind: 'paragraph', align: 'left', runs: [run('Words')] };
    expect(compactBlocks([normal, paragraph])).toEqual([normal, paragraph]);
  });

  describe('stacks of single-link lines', () => {
    const line = (text: string): Block => ({ kind: 'paragraph', align: 'left', runs: [run(text, { href: `https://a.test/${text}` })] });
    it('flow together', () => {
      const blocks = compactBlocks(['One', 'Two', 'Three', 'Four', 'Five'].map(line));
      expect(blocks.map(textOf)).toEqual(['One · Two · Three · Four · Five']);
    });
    it('not when only a few', () => {
      expect(compactBlocks(['One', 'Two', 'Three'].map(line))).toHaveLength(3);
    });
    it('not when they are plain text, like an address or a poem', () => {
      const plain = Array.from({ length: 6 }, (_, i): Block => ({ kind: 'paragraph', align: 'left', runs: [run(`Line ${i}`)] }));
      expect(compactBlocks(plain)).toHaveLength(6);
    });
    it('stops at the first thing that is not one', () => {
      const words: Block = { kind: 'paragraph', align: 'left', runs: [run('Plain words between.')] };
      const blocks = compactBlocks([...['A', 'B', 'C', 'D', 'E'].map(line), words, line('F')]);
      expect(blocks.map(textOf)).toEqual(['A · B · C · D · E', 'Plain words between.', 'F']);
    });
  });
});

describe('on a poster', () => {
  const ink = (blocks: Block[]) => {
    const pages = paginate(blocks, palette, 16, measure);
    const items = pages.flatMap((page) => page.items).flatMap((i) => (i.type === 'text' ? [i] : []));
    return { pages, items, area: pages.reduce((sum, page) => sum + page.pxWidth * page.pxHeight, 0), used: items.reduce((sum, i) => sum + i.width * 36, 0) };
  };
  const many = list(Array.from({ length: 60 }, (_, i) => item(`Link number ${i}`, [], `https://a.test/${i}`)));

  it('uses the width, rather than leaving most of it blank', () => {
    const { used, area } = ink([many]);
    expect(used / area).toBeGreaterThan(0.3);
  });
  it('takes far fewer posters', () => {
    const asList = paginate([list(many.items.slice(0, 5)), list(many.items.slice(5, 10))], palette, 16, measure);
    expect(asList).toHaveLength(1);
    expect(ink([many]).pages).toHaveLength(1);
  });
  it('keeps every link clickable', () => {
    const { pages } = ink([many]);
    const hrefs = new Set(pages.flatMap((page) => page.hotspots).map((spot) => spot.href));
    expect(hrefs.size).toBe(60);
  });
  it('does not indent nesting off to the side', () => {
    const deep = list([item('A', [list([item('B', [list([item('C', [list(short(6))])])])])])]);
    const { items } = ink([deep]);
    for (const text of items) expect(text.x).toBeLessThan(100 + text.width + 1000);
    expect(Math.max(...items.map((i) => i.x)) - Math.min(...items.map((i) => i.x))).toBeGreaterThan(0);
    const starts = items.filter((i) => ['A', 'B', 'C'].includes(i.text)).map((i) => i.x);
    expect(new Set(starts).size).toBe(1);
  });
});

describe('table columns', () => {
  const table = (rows: string[][], header = false): Extract<Block, { kind: 'table' }> => ({ kind: 'table', rows: rows.map((cells, i) => ({ header: header && i === 0, cells: cells.map((text) => [run(text)]) })) });
  // Every character 10px wide, so that widths are easy to reason about.
  const measure = (text: string) => text.length * 10;
  const sizeFor = () => 16;

  it('gives a long column more than a label column', () => {
    const { widths: [label, value] } = tableLayout(table([['Born', 'A much longer value that goes on and on in this column of the table']]), measure, sizeFor, 600, true);
    expect(value).toBeGreaterThan(label * 3);
  });
  it('never makes a column narrower than its longest word, so no word is broken', () => {
    const { widths, scale } = tableLayout(table([['Region', 'Q1', 'Q2'], ['Northumberland', '1', '2']]), measure, sizeFor, 400, true);
    expect(scale).toBe(1);
    expect(widths[0]).toBeGreaterThanOrEqual('Northumberland'.length * 10);
  });
  it('asks for only as much room as it needs, up to the most there is', () => {
    expect(tableLayout(table([['a', 'b']]), measure, sizeFor, 2000).inner).toBeLessThan(100);
    expect(tableLayout(table([['x'.repeat(300), 'y'.repeat(300)]]), measure, sizeFor, 2000).inner).toBe(2000);
  });
  it('fills the width exactly when asked, allowing for gaps', () => {
    const { widths } = tableLayout(table([['a', 'bb', 'a very long cell indeed that keeps on going'], ['c']]), measure, sizeFor, 1000, true);
    expect(widths.reduce((sum, w) => sum + w, 0) + 2 * 22).toBeCloseTo(1000);
  });
  it('shrinks the text a little rather than break words, and only breaks them past that', () => {
    const words = Array.from({ length: 8 }, (_, i) => `Column${i}name`);
    const tight = tableLayout(table([words]), measure, sizeFor, 1000, true);
    expect(tight.scale).toBeLessThan(1);
    expect(tight.scale).toBeGreaterThanOrEqual(0.75);
  });
  it('right-aligns columns of numbers, amounts and measures, and not words', () => {
    const t = table([['Time', 'Journey', 'Status', 'Cost'], ['07:05', '12 min', 'On time', '£4.50'], ['07:35', '15 min', 'Delayed', '£5']], true);
    expect(numericColumns(t)).toEqual([true, true, false, true]);
  });
});
