/** Edge cases in poster layout: empty, enormous and unusual inputs. */
import { describe, expect, it } from 'vitest';
import { listMarker, paginate, tableBoards, tableLayout, type DrawItem, type PosterPage } from '../../src/layout/poster';
import { planBuilding } from '../../src/layout/rooms';
import { fontPx, POSTER_MAX_H_M, POSTER_W_M, PX_PER_M } from '../../src/layout/scale';
import { layoutRuns } from '../../src/layout/text';
import type { Block, ListBlock, TableBlock, TextStyle } from '../../src/site/model';
import { measure, model, palette, run, style } from './helpers';

const CANVAS_W = POSTER_W_M * PX_PER_M;
const CANVAS_H = POSTER_MAX_H_M * PX_PER_M;
const para = (text: string, marginTopPx?: number): Block => ({ kind: 'paragraph', runs: [run(text)], align: 'left', ...(marginTopPx !== undefined ? { marginTopPx } : {}) });
const finite = (items: DrawItem[]) => items.every((item) => [item.x, item.y, ...('width' in item ? [item.width] : []), ...('height' in item ? [item.height] : [])].every(Number.isFinite));
const sizeFor = (s: TextStyle) => fontPx(s.fontSizePx, 16);

describe('pagination at the bottom of a poster', () => {
  it("doesn't leave the next block's top margin on the poster it moved off", () => {
    // Big margins, so that a dangling one would show.
    const blocks = Array.from({ length: 30 }, (_, i) => para(`Paragraph ${i} with a few words in it to fill a line or two of the poster's width.`, 40));
    const pages = paginate(blocks, palette, 16, measure);
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages) expect(page.pxHeight).toBeLessThanOrEqual(CANVAS_H);
  });
});

describe('very wide tables', () => {
  const wide = (columns: number, text: (c: number) => string): TableBlock => ({
    kind: 'table',
    rows: [
      { header: true, cells: Array.from({ length: columns }, (_, c) => [run(text(c))]) },
      { header: false, cells: Array.from({ length: columns }, (_, c) => [run(text(c))]) },
    ],
  });

  it.each([60, 150])('gives %i columns of nothing widths that are numbers, and that fit', (columns) => {
    const { widths, inner } = tableLayout(wide(columns, () => ''), measure, sizeFor, 972, true);
    expect(widths.every((w) => Number.isFinite(w) && w >= 0)).toBe(true);
    expect(inner).toBe(972);
  });

  it.each([60, 150])('never gives %i columns of words a negative width', (columns) => {
    const { widths } = tableLayout(wide(columns, (c) => `c${c}`), measure, sizeFor, 972, true);
    expect(widths.every((w) => Number.isFinite(w) && w > 0)).toBe(true);
  });

  it('keeps all its columns on the board', () => {
    const boards = tableBoards(wide(150, (c) => `c${c}`), undefined, palette, 16, measure);
    for (const board of boards) {
      expect(finite(board.items)).toBe(true);
      for (const item of board.items) {
        if (item.type === 'text') expect(item.x + item.width).toBeLessThanOrEqual(board.pxWidth + 1);
      }
    }
  });
});

describe('deeply nested lists', () => {
  const nested = (depth: number): ListBlock => ({
    kind: 'list',
    ordered: true,
    markers: true,
    start: 1,
    items: [{ runs: [run(`Level ${depth} has a few ordinary words`)], children: depth > 0 ? [nested(depth - 1)] : [] }],
  });

  it('still sets words on lines, not a letter at a time, and on the poster', () => {
    const pages = paginate([nested(40)], palette, 16, measure);
    const texts = pages.flatMap((page) => page.items.filter((i) => i.type === 'text'));
    // Every level's words are there, and whole words are kept together.
    expect(texts.some((t) => t.type === 'text' && t.text.includes('Level 0 has'))).toBe(true);
    for (const t of texts) expect(t.x).toBeLessThan(CANVAS_W);
  });
});

describe('breaking words', () => {
  const opts = (width: number) => ({ width, measure, sizeFor: () => 10, colorFor: () => '#000' });

  it('keeps letter-spaced pieces within the line', () => {
    const spaced = { ...run('abcdefghijklmnopqrstuvwxyz'), style: style({ letterSpacingEm: 0.5 }) };
    const lines = layoutRuns([spaced], opts(60));
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines) expect(line.width).toBeLessThanOrEqual(60);
  });

  it("doesn't part a letter from the marks over it, or split an emoji", () => {
    // Thai has no spaces between words, and its vowels and tones are marks on the letters.
    const thai = 'ที่นี่มีน้ำใจไม่ตรีที่นั้น'.repeat(4);
    const lines = layoutRuns([run(thai)], opts(40));
    expect(lines.length).toBeGreaterThan(1);
    for (const line of lines.slice(1)) expect(line.fragments[0].text).not.toMatch(/^\p{M}/u);
    const family = '👨‍👩‍👧‍👦'.repeat(10);
    for (const line of layoutRuns([run(family)], opts(30))) expect(line.fragments[0].text.length % 11).toBe(0);
  });
});

describe('a site with nothing on it', () => {
  it('still plans a room with its sign and ways out', () => {
    const plan = planBuilding(model({ title: '', blocks: [] }), measure);
    expect(plan.rooms).toHaveLength(1);
    expect(plan.rooms[0].posters).toEqual([]);
    expect(plan.rooms[0].doors.some((d) => d.kind === 'home')).toBe(true);
    expect(Number.isFinite(plan.rooms[0].length)).toBe(true);
  });

  it('copes with text that measures nothing', () => {
    const zero = () => 0;
    const pages: PosterPage[] = paginate([para('Words that a broken font measures as nothing at all.'), { kind: 'table', rows: [{ header: false, cells: [[run('a')], [run('b')]] }] }], palette, 16, zero);
    for (const page of pages) expect(finite(page.items)).toBe(true);
  });
});

describe('list markers out of range', () => {
  it.each(['lower-alpha', 'upper-latin', 'lower-roman', 'upper-roman'])('counts in figures from zero or below, as a browser does, for %s', (type) => {
    expect(listMarker(type, true, 0, 0)).toBe('0.');
    expect(listMarker(type, true, -2, 0)).toBe('-2.');
  });

  it('counts in figures past what roman numerals reach, but keeps letters going', () => {
    expect(listMarker('upper-roman', true, 4000, 0)).toBe('4000.');
    expect(listMarker('lower-roman', true, 3999, 0)).toBe('mmmcmxcix.');
    expect(listMarker('lower-alpha', true, 27, 0)).toBe('aa.');
  });
});
