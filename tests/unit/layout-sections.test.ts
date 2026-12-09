import { describe, expect, it } from 'vitest';
import { boardLeads, paginate, type PosterPage, type TextItem } from '../../src/layout/poster';
import { enlargeBoard, MAX_POSTERS_PER_ROOM, planBuilding, roomStarts } from '../../src/layout/rooms';
import type { Block, HeadingBlock, LinkGridBlock } from '../../src/site/model';
import { measure, model, palette, run, style } from './helpers';

const heading = (text: string, level: 1 | 2 | 3 = 2): HeadingBlock => ({ kind: 'heading', level, runs: [run(text, { style: style({ fontSizePx: 24, fontWeight: 700 }) })], align: 'left' });
const para = (text: string): Block => ({ kind: 'paragraph', runs: [run(text)], align: 'left' });
const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(' ');
const grid = (n: number, extra: { imageSrc?: string; description?: string } = {}): LinkGridBlock => ({
  kind: 'links',
  items: Array.from({ length: n }, (_, i) => ({ href: `https://s.test/${i}`, label: `Entry ${i}`, ...extra })),
});
const textOf = (page: PosterPage) => page.items.filter((i): i is TextItem => i.type === 'text').map((i) => i.text).join(' ');

describe('what introduces a board', () => {
  it('puts the section\'s heading and its short words of introduction on the board', () => {
    const blocks = [heading('Stories'), para('Discover more'), para('Read, watch and be inspired'), grid(3)];
    const [board, ...rest] = paginate(blocks, palette, 16, measure);
    expect(rest).toHaveLength(0);
    expect(board.hatches).toHaveLength(3);
    expect(textOf(board)).toContain('Stories');
    expect(textOf(board)).toContain('Discover more');
    expect(textOf(board)).toContain('Read, watch and be inspired');
  });

  it('leaves a long paragraph as content of its own, and then the heading isn\'t the board\'s', () => {
    const blocks = [heading('About'), para(words(80)), grid(3)];
    const leads = boardLeads(blocks);
    expect(leads.size).toBe(0);
    const pages = paginate(blocks, palette, 16, measure);
    expect(textOf(pages.find((p) => p.hatches)!)).not.toContain('About');
  });

  it('takes at most two paragraphs, and a heading for one board only', () => {
    expect(boardLeads([heading('H'), para('a'), para('b'), para('c'), grid(3)]).size).toBe(0);
    const first = grid(3);
    const second = grid(3);
    const leads = boardLeads([heading('H'), first, second]);
    expect(leads.get(first)?.title.runs[0].text).toBe('H');
    expect(leads.has(second)).toBe(false);
  });

  it('keeps an introducing link clickable on the board', () => {
    const shopAll: Block = { kind: 'paragraph', runs: [run('Shop all offers', { href: 'https://s.test/offers' })], align: 'left' };
    const [board] = paginate([heading('Top offers'), shopAll, grid(4, { description: 'Up to 50% off' })], palette, 16, measure);
    expect(board.hotspots.map((h) => h.href)).toContain('https://s.test/offers');
  });

  it('makes cards of words alone shorter than cards with pictures', () => {
    const [words_] = paginate([grid(4, { description: 'Up to 50% off' })], palette, 16, measure);
    const [pictures] = paginate([grid(4, { imageSrc: '/i.png' })], palette, 16, measure);
    expect(words_.hatches![0].height).toBeLessThan(pictures.hatches![0].height);
    expect(words_.hatches![0].width).toBe(pictures.hatches![0].width);
  });
});

describe('sections', () => {
  it('marks where each section begins, boards and posters alike', () => {
    const blocks = [heading('One'), para(words(400)), heading('Two'), grid(3), heading('Three'), para(words(50))];
    const pages = paginate(blocks, palette, 16, measure);
    const opening = pages.filter((p) => p.opensSection);
    expect(opening.length).toBeGreaterThanOrEqual(3);
    expect(opening.some((p) => p.hatches)).toBe(true);
    // Every page belongs to a section no earlier than the one before it.
    pages.forEach((page, i) => i && expect(page.section!).toBeGreaterThanOrEqual(pages[i - 1].section!));
  });

  it('shares pages among rooms a section at a time', () => {
    const page = (opens = false) => ({ widthM: 1.8, heightM: 2, ...(opens ? { opensSection: true } : {}) }) as PosterPage;
    // Sections of 4, 4 and 2: rooms of 6 would part the second, so it starts a room, which the third then shares.
    const pages = [page(true), page(), page(), page(), page(true), page(), page(), page(), page(true), page()];
    expect(roomStarts(pages)).toEqual([0, 4]);
  });

  it('parts a section too long for one room between rooms of its own', () => {
    const pages = Array.from({ length: 15 }, (_, i) => ({ widthM: 1.8, heightM: 2, ...(i === 0 ? { opensSection: true } : {}) }) as PosterPage);
    const starts = roomStarts(pages);
    expect(starts).toEqual([0, MAX_POSTERS_PER_ROOM, MAX_POSTERS_PER_ROOM * 2]);
  });

  it('keeps a room of wide boards from becoming a corridor', () => {
    const pages = Array.from({ length: 6 }, () => ({ widthM: 3.6, heightM: 2, opensSection: true }) as PosterPage);
    expect(roomStarts(pages).length).toBeGreaterThan(1);
  });

  it('never loses a page, nor reorders one, sharing them among rooms and walls', () => {
    const blocks: Block[] = [];
    for (let i = 0; i < 9; i++) blocks.push(heading(`Part ${i}`), para(words(150 + i * 60)), ...(i % 3 === 0 ? [grid(4, { imageSrc: '/i.png' })] : []));
    const plan = planBuilding(model({ blocks }), measure);
    // A room's posters are listed in reading order: the far wall's opening, down the left wall, across the far wall, back up the right.
    const seen = plan.rooms.flatMap((room) => room.posters.map((p) => textOf(p.page).match(/Part \d/)?.[0]).filter(Boolean));
    const parts = [...new Set(seen)];
    expect(parts).toEqual(Array.from({ length: 9 }, (_, i) => `Part ${i}`));
  });
});

describe('boards hung in a room', () => {
  it('are enlarged to read across the room, within what a wall holds', () => {
    const [board] = paginate([grid(6, { imageSrc: '/i.png' })], palette, 16, measure);
    const big = enlargeBoard(board);
    expect(big.widthM).toBeGreaterThan(board.widthM);
    expect(big.widthM).toBeLessThanOrEqual(3.6 + 1e-9);
    expect(big.heightM).toBeLessThanOrEqual(2.6 + 1e-9);
    expect(big.widthM / big.heightM).toBeCloseTo(board.widthM / board.heightM);
    expect(big.pxWidth).toBe(board.pxWidth);
  });

  it('leaves posters of words as they are', () => {
    const [poster] = paginate([para(words(100))], palette, 16, measure);
    expect(enlargeBoard(poster)).toBe(poster);
  });
});
