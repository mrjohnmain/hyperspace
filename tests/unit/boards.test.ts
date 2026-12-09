import { describe, expect, it } from 'vitest';
import { gridColumns, hatchBoards, MAX_BOARD_H_M, MAX_BOARD_W_M, paginate, tableBoards, type PosterPage, type TextItem } from '../../src/layout/poster';
import { planBuilding, ROOM_HEIGHT } from '../../src/layout/rooms';
import { POSTER_W_M, PX_PER_M } from '../../src/layout/scale';
import { layoutRuns } from '../../src/layout/text';
import type { Block, HeadingBlock, InlineRun, LinkGridBlock, TableBlock } from '../../src/site/model';
import { measure, model, palette, run, style } from './helpers';

const heading = (text: string): HeadingBlock => ({ kind: 'heading', level: 2, runs: [run(text, { style: style({ fontSizePx: 24, fontWeight: 700 }) })], align: 'left' });
const para = (text: string): Block => ({ kind: 'paragraph', runs: [run(text)], align: 'left' });
const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const grid = (n: number, card = false): LinkGridBlock => ({
  kind: 'links',
  items: Array.from({ length: n }, (_, i) => ({ href: `https://s.test/${i}`, label: `Entry ${i}`, ...(card ? { description: 'About it', imageSrc: '/i.png' } : {}) })),
});
const table = (rows: string[][], header = true): TableBlock => ({ kind: 'table', rows: rows.map((cells, i) => ({ header: header && i === 0, cells: cells.map((t) => [run(t)]) })) });
const textOf = (page: PosterPage) => page.items.filter((i): i is TextItem => i.type === 'text').map((i) => i.text).join(' ');

describe('line breaking', () => {
  const lay = (runs: InlineRun[], width: number) => layoutRuns(runs, { width, measure, sizeFor: () => 16, colorFor: () => '#000' });

  it('never breaks a word between its styled pieces, as in H₂O', () => {
    const runs = [run('Water is '), run('H'), run('2', { style: style({ baseline: 'sub' }) }), run('O and more')];
    for (const width of [60, 80, 100, 120, 140, 160]) {
      const lines = lay(runs, width).map((line) => line.fragments.map((f) => f.text).join(''));
      expect(lines.some((line) => line.includes('H2O')), `at ${width}: ${lines.join(' / ')}`).toBe(true);
    }
  });

  it('raises superscript and lowers subscript', () => {
    const [line] = lay([run('mc'), run('2', { style: style({ baseline: 'super' }) }), run(' H'), run('2', { style: style({ baseline: 'sub' }) })], 1000);
    const [up, down] = line.fragments.filter((f) => f.text === '2');
    expect(up.raise).toBeGreaterThan(0);
    expect(down.raise).toBeLessThan(0);
  });
});

describe('gridColumns', () => {
  it('lays a grid out wider than tall, with few gaps in its last row', () => {
    expect(gridColumns(3, 5)).toBe(3);
    expect(gridColumns(4, 4)).toBe(2);
    expect(gridColumns(12, 5)).toBe(4);
    expect(gridColumns(30, 5)).toBe(5);
  });
});

describe('hatch boards', () => {
  it('puts a hatch for every entry on the board, inside it, none overlapping, under its heading', () => {
    const [board] = hatchBoards(grid(12), heading('Explore'), palette, 16, measure);
    expect(board.board).toBe(true);
    expect(board.hatches).toHaveLength(12);
    expect(textOf(board)).toContain('Explore');
    for (const [i, a] of board.hatches!.entries()) {
      expect(a.x).toBeGreaterThanOrEqual(0);
      expect(a.y).toBeGreaterThanOrEqual(0);
      expect(a.x + a.width).toBeLessThanOrEqual(board.pxWidth);
      expect(a.y + a.height).toBeLessThanOrEqual(board.pxHeight);
      for (const b of board.hatches!.slice(i + 1)) {
        const apart = a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;
        expect(apart).toBe(true);
      }
    }
  });

  it('makes card hatches bigger, for a picture and a blurb', () => {
    const [menu] = hatchBoards(grid(4), undefined, palette, 16, measure);
    const [cards] = hatchBoards(grid(4, true), undefined, palette, 16, measure);
    expect(cards.hatches![0].height).toBeGreaterThan(menu.hatches![0].height * 1.5);
  });

  it('carries a long menu on to more boards, none taller than a wall shows, saying so', () => {
    const boards = hatchBoards(grid(80), heading('Index'), palette, 16, measure);
    expect(boards.length).toBeGreaterThan(1);
    expect(boards.flatMap((b) => b.hatches!.map((h) => h.href))).toEqual(grid(80).items.map((i) => i.href));
    for (const board of boards) expect(board.heightM).toBeLessThanOrEqual(MAX_BOARD_H_M + 0.01);
    expect(textOf(boards[1])).toContain('Index');
    expect(textOf(boards[1])).toContain('(continued)');
  });
});

describe('table boards', () => {
  it('sizes a board to its table: narrower than a poster for a small one, wider for a wide one, within limits', () => {
    const [small] = tableBoards(table([['A', 'B'], ['1', '2']]), undefined, palette, 16, measure);
    expect(small.widthM).toBeLessThan(POSTER_W_M);
    const wide = table([Array.from({ length: 12 }, (_, i) => `Heading${i}`), Array.from({ length: 12 }, (_, i) => `Value${i}`)]);
    const [board] = tableBoards(wide, undefined, palette, 16, measure);
    expect(board.widthM).toBeGreaterThan(POSTER_W_M);
    expect(board.widthM).toBeLessThanOrEqual(MAX_BOARD_W_M + 0.01);
  });

  it('never breaks a word in a table that fits on a board', () => {
    const t = table([['Region', 'Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9', 'Q10'], ['Northumberland', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10']]);
    const [board] = tableBoards(t, undefined, palette, 16, measure);
    const texts = board.items.filter((i): i is TextItem => i.type === 'text').map((i) => i.text);
    expect(texts).toContain('Northumberland');
    expect(texts).toContain('Region');
  });

  it('carries a long table on to more boards, its heading and column headings at the top of each', () => {
    const rows = [['Name', 'Value'], ...Array.from({ length: 80 }, (_, i) => [`Row ${i}`, String(i)])];
    const boards = tableBoards(table(rows), heading('Elements'), palette, 16, measure);
    expect(boards.length).toBeGreaterThan(1);
    for (const board of boards) {
      expect(board.heightM).toBeLessThanOrEqual(MAX_BOARD_H_M + 0.01);
      expect(textOf(board)).toMatch(/^Elements.*Name Value/);
    }
    expect(textOf(boards[1])).toContain('(continued)');
    // Every row is somewhere, once.
    const all = boards.map(textOf).join(' ');
    for (const i of [0, 40, 79]) expect(all).toContain(`Row ${i} `);
  });

  it('shows the caption above the table', () => {
    const [board] = tableBoards({ ...table([['A'], ['1']]), caption: [run('Departures, weekdays')] }, undefined, palette, 16, measure);
    expect(textOf(board).indexOf('Departures')).toBeLessThan(textOf(board).indexOf('A'));
  });
});

describe('boards among the posters', () => {
  it('hangs a board where its list or table came, with the heading before it as its title', () => {
    const pages = paginate([para(words(60)), heading('Explore'), grid(6), para(words(60))], palette, 16, measure);
    const boardAt = pages.findIndex((p) => p.board);
    expect(boardAt).toBeGreaterThan(0);
    expect(boardAt).toBeLessThan(pages.length - 1);
    expect(textOf(pages[boardAt])).toContain('Explore');
    // The heading isn't also left dangling at the foot of the poster before.
    expect(pages.slice(0, boardAt).map(textOf).join(' ')).not.toContain('Explore');
  });

  it('never joins a board on to a poster, however short either is', () => {
    const pages = paginate([para('A short line.'), grid(3), para('Another.')], palette, 16, measure);
    expect(pages.filter((p) => p.board)).toHaveLength(1);
    expect(pages.find((p) => p.board)!.hatches).toHaveLength(3);
  });

  it('keeps a picture\'s caption beneath it, on the same poster', () => {
    const [page] = paginate([{ kind: 'image', src: '/a.png', alt: '', widthPx: 800, heightPx: 500, caption: [run('The ridge at dawn.')] }], palette, 16, measure);
    const image = page.items.find((i) => i.type === 'image')!;
    const caption = page.items.find((i): i is TextItem => i.type === 'text' && i.text.includes('ridge'))!;
    expect(caption.y).toBeGreaterThan(image.y + image.height);
  });

  it('sets terms in bold, with what they mean set in beneath', () => {
    const [page] = paginate([{ kind: 'definitions', entries: [{ term: [run('Cairn')], details: [[run('A pile of stones.')]] }] }], palette, 16, measure);
    const items = page.items.filter((i): i is TextItem => i.type === 'text');
    const term = items.find((i) => i.text === 'Cairn')!;
    const meaning = items.find((i) => i.text.startsWith('A pile'))!;
    expect(term.font).toMatch(/^700 /);
    expect(meaning.x).toBeGreaterThan(term.x);
    expect(meaning.y).toBeGreaterThan(term.y);
  });
});

describe('room height', () => {
  it('grows for a tall board, keeping headroom above it, and stays the same otherwise', () => {
    const plain = planBuilding(model({ blocks: [para(words(40))] }), measure);
    expect(plain.rooms[0].height).toBe(ROOM_HEIGHT);
    const rows = [['Name', 'Value'], ...Array.from({ length: 60 }, (_, i) => [`Row ${i}`, String(i)])];
    const tall = planBuilding(model({ blocks: [para(words(40)), table(rows)] }), measure);
    for (const room of tall.rooms) {
      for (const poster of room.posters) expect(poster.y + poster.page.heightM / 2).toBeLessThan(room.height - 0.5);
    }
  });

  it('keeps hatches no higher than can be reached', () => {
    const plan = planBuilding(model({ blocks: [para(words(40)), grid(60)] }), measure);
    for (const poster of plan.rooms.flatMap((r) => r.posters).filter((p) => p.page.hatches)) {
      const top = poster.y + poster.page.heightM / 2;
      expect(top).toBeLessThanOrEqual(MAX_BOARD_H_M + 0.5);
      expect(poster.page.hatches!.every((h) => h.y >= 0 && (h.y + h.height) / PX_PER_M <= poster.page.heightM)).toBe(true);
    }
  });
});

describe('an empty grid', () => {
  it('makes no board, and leaves the heading before it on the poster', () => {
    const pages = paginate([para(words(30)), heading('Explore'), { kind: 'links', items: [] }, para(words(30))], palette, 16, measure);
    expect(pages.some((p) => p.board)).toBe(false);
    expect(pages.map(textOf).join(' ')).toContain('Explore');
  });
});
