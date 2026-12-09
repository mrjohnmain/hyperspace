import { describe, expect, it } from 'vitest';
import { pickFeature } from '../../src/layout/feature';
import { DOOR_WIDTH, hangFeature, planBuilding, ROOM_HEIGHT, ROOM_WIDTH } from '../../src/layout/rooms';
import type { PosterPage } from '../../src/layout/poster';
import type { Block } from '../../src/site/model';
import { measure, model, run } from './helpers';

const long = 'A proper opening sentence that says what this page is about, and goes on long enough to count as prose, as a real one does, with enough to it that a whole poster can be given over to it.';
const h = (level: 1 | 2, text: string): Block => ({ kind: 'heading', level, runs: [run(text)], align: 'left' });
const p = (text: string): Block => ({ kind: 'paragraph', runs: [run(text)], align: 'left' });
const img = (widthPx: number, heightPx: number, alt = ''): Block => ({ kind: 'image', src: `/${widthPx}x${heightPx}.png`, alt, widthPx, heightPx });

describe('pickFeature', () => {
  it('hangs the picture by the opening on its own, leaving every word on the walls, in order', () => {
    const [heading, lead, image] = [h(1, 'Title'), p(long), img(800, 400)];
    const other = p('Short.');
    const feature = pickFeature([heading, lead, image, other]);
    expect(feature).toEqual({ blocks: [], image, rest: [heading, lead, other] });
  });
  it('leaves everything in order if nothing stands out', () => {
    const blocks = [p('Short.'), p('Also short.')];
    expect(pickFeature(blocks)).toEqual({ blocks: [], rest: blocks });
  });
  it('prefers a level 1 heading, falling back to level 2', () => {
    expect(pickFeature([h(2, 'Sub'), h(1, 'Main'), p(long)]).blocks[0]).toMatchObject({ level: 1 });
    expect(pickFeature([h(2, 'Sub'), p(long)]).blocks[0]).toMatchObject({ level: 2 });
  });
  it('leaves what comes before the heading in the flow', () => {
    const before = p('A notice.');
    const heading = h(1, 'T');
    expect(pickFeature([before, heading, p(long)]).rest).toEqual([before]);
  });
  it('leaves what lies between the heading and the picture in its place among the words', () => {
    const [heading, lead, between] = [h(1, 'T'), p(long), p('Short.')];
    const feature = pickFeature([heading, lead, between, img(800, 400)]);
    expect(feature.rest).toEqual([heading, lead, between]);
  });

  describe('keeps a picture with its words', () => {
    it('leaves a picture far from the heading in the flow, where its own words are', () => {
      const filler = Array.from({ length: 12 }, () => p('Short.'));
      const image = img(800, 600);
      const feature = pickFeature([h(1, 'T'), p(long), ...filler, image, p('This is what the picture goes with.')]);
      expect(feature.image).toBeUndefined();
      expect(feature.rest).toContain(image);
    });
    it('with few words, as on a web comic, still hangs the picture alone and keeps the words', () => {
      const [heading, line, image, caption, more] = [h(1, 'T'), p('A short line of words here.'), img(800, 600), p('Its caption.'), p('More.')];
      const feature = pickFeature([heading, line, image, caption, more]);
      expect(feature.image).toBe(image);
      expect(feature.blocks).toEqual([]);
      expect(feature.rest).toEqual([heading, line, caption, more]);
    });
    it('with no heading, starts from the picture', () => {
      const [image, caption] = [img(800, 600), p('Its caption.')];
      expect(pickFeature([image, caption])).toEqual({ blocks: [], image, rest: [caption] });
    });
    it('takes the largest of the pictures near the words', () => {
      const big = img(800, 600);
      expect(pickFeature([h(1, 'T'), p(long), img(300, 200), big, img(400, 300)]).image).toBe(big);
    });
    it('ignores banners, tiny images and anything described as a logo', () => {
      for (const image of [img(1000, 100), img(100, 100), img(600, 400, 'Company logo')]) {
        expect(pickFeature([h(1, 'T'), image]).blocks).toEqual([]);
        expect(pickFeature([h(1, 'T'), image]).image).toBeUndefined();
      }
    });
  });

  it('leaves a title with nothing to go with it in the flow', () => {
    const heading = h(1, 'Title');
    const feature = pickFeature([heading, p('Short.')]);
    expect(feature.blocks).toEqual([]);
    expect(feature.rest).toContain(heading);
  });
  it('leaves a lone sentence in the flow too', () => {
    const sentence = p('Not long, but it is the opening sentence of this page, as far as it goes.');
    const feature = pickFeature([h(1, 'T'), sentence]);
    expect(feature.blocks).toEqual([]);
    expect(feature.rest).toContain(sentence);
  });
  it('gathers several short paragraphs into enough to say', () => {
    const one = p('This is the first of a couple of paragraphs, each too short alone to carry a poster.');
    const two = p('And this is the second of them, which together with the first has plenty enough to it.');
    expect(pickFeature([h(1, 'T'), one, two]).blocks).toEqual([expect.anything(), one, two]);
  });
  it('stops gathering once it has enough', () => {
    const lots = p(`${long} ${long}`);
    const [other] = [p(long)];
    expect(pickFeature([h(1, 'T'), lots, other]).rest).toEqual([other]);
  });
  it('does not take a line of links as the opening', () => {
    const links: Block = { kind: 'paragraph', align: 'left', runs: [run(`A long run of linked words. ${long}`, { href: 'https://a.test/' })] };
    expect(pickFeature([h(1, 'T'), links]).blocks).toEqual([]);
  });
});

describe('hangFeature', () => {
  const page = (widthM: number, heightM: number) => ({ widthM, heightM, pxWidth: 100, pxHeight: 100, background: '#000', items: [], hotspots: [] }) as PosterPage;
  const right = (x: { x: number; page: PosterPage }) => x.x + x.page.widthM / 2;
  const left = (x: { x: number; page: PosterPage }) => x.x - x.page.widthM / 2;

  it('hangs nothing when there is nothing', () => {
    expect(hangFeature({}, -4, 4, -5)).toEqual([]);
  });
  it('fills the wall with a picture alone, keeping its shape', () => {
    const [placed] = hangFeature({ picture: page(2, 1) }, -4, 4, -5);
    expect(placed.page.widthM).toBeCloseTo(6.4);
    expect(placed.page.heightM).toBeCloseTo(3.2 );
    expect(placed.x).toBeCloseTo(0);
  });
  it('limits height for a tall picture', () => {
    const [placed] = hangFeature({ picture: page(1, 2) }, -4, 4, -5);
    expect(placed.page.heightM).toBeLessThanOrEqual(3.2);
    expect(placed.page.widthM).toBeCloseTo(1.6);
  });
  it('sets words beside the picture, in reading order, without overlap', () => {
    const [text, picture] = hangFeature({ text: page(1.8, 1), picture: page(2, 1) }, -4, 4, -5);
    expect(right(text)).toBeLessThan(left(picture));
    expect(left(text)).toBeGreaterThanOrEqual(-4);
    expect(right(picture)).toBeLessThanOrEqual(4);
  });
  it('keeps within the span it is given, as when a door takes part of the wall', () => {
    for (const placed of hangFeature({ text: page(1.8, 2.4), picture: page(3, 2) }, -4, 2.2, -5)) {
      expect(left(placed)).toBeGreaterThanOrEqual(-4 - 1e-9);
      expect(right(placed)).toBeLessThanOrEqual(2.2 + 1e-9);
    }
  });
  it('sets a plaque just to the right of its picture, at reading height', () => {
    // A wide picture, which would otherwise take the whole wall, makes room for it.
    const [picture, plaque] = hangFeature({ picture: page(4, 1), plaque: page(1.05, 0.5) }, -4, 4, -5);
    expect(plaque.page.widthM).toBe(1.05);
    expect(left(plaque) - right(picture)).toBeCloseTo(0.25);
    expect(plaque.y).toBeCloseTo(1.45);
    expect(left(picture)).toBeGreaterThanOrEqual(-4 - 1e-9);
    expect(right(plaque)).toBeLessThanOrEqual(4 + 1e-9);
  });
  it('lifts a tall plaque clear of the floor', () => {
    const [, plaque] = hangFeature({ picture: page(2, 1), plaque: page(0.9, 2.4) }, -4, 4, -5);
    expect(plaque.y - plaque.page.heightM / 2).toBeGreaterThanOrEqual(0.4 - 1e-9);
  });
  it('is placed at the requested spot on the wall', () => {
    const [placed] = hangFeature({ text: page(1.8, 1) }, -4, 4, -5);
    expect(placed.z).toBe(-5);
    expect(placed.rotationY).toBe(0);
  });
});

describe('planBuilding with a feature', () => {
  const captioned = (): Block => ({ ...img(800, 600, 'The ridge at dawn'), caption: [run('Taken from the eastern col.')] }) as Block;
  const blocks = [h(1, 'Main title'), p(long), captioned(), ...Array.from({ length: 200 }, () => p(long))];
  const far = (room: ReturnType<typeof planBuilding>['rooms'][number]) => room.posters.filter((poster) => poster.rotationY === 0);

  it('hangs them on the far wall, inside the wall, clear of the door onward', () => {
    const [room] = planBuilding(model({ blocks }), measure).rooms;
    const next = room.doors.find((d) => d.kind === 'next');
    expect(next).toBeDefined();
    expect(far(room)).toHaveLength(2);
    for (const poster of far(room)) {
      expect(poster.x - poster.page.widthM / 2).toBeGreaterThan(-ROOM_WIDTH / 2);
      expect(poster.x + poster.page.widthM / 2).toBeLessThan((next?.x ?? 0) - DOOR_WIDTH / 2);
      expect(poster.y + poster.page.heightM / 2).toBeLessThan(ROOM_HEIGHT);
      expect(poster.y - poster.page.heightM / 2).toBeGreaterThan(0);
    }
  });
  it('hangs the picture with its plaque, its words on the plaque, and the page\'s words on the side walls', () => {
    const [room] = planBuilding(model({ blocks: [h(1, 'Main title'), p(long), captioned()] }), measure).rooms;
    const [picture, plaque] = far(room);
    expect(picture.page.picture).toBe(true);
    const plaqueText = plaque.page.items.flatMap((i) => (i.type === 'text' ? [i.text] : [])).join(' ');
    expect(plaqueText).toContain('The ridge at dawn');
    expect(plaqueText).toContain('Taken from the eastern col.');
    const sides = room.posters.filter((poster) => poster.rotationY !== 0);
    const sideText = sides.flatMap((poster) => poster.page.items).flatMap((i) => (i.type === 'text' ? [i.text] : [])).join(' ');
    expect(sideText).toContain('Main title');
    // The picture isn't shown a second time.
    expect(sides.flatMap((poster) => poster.page.items).some((i) => i.type === 'image')).toBe(false);
  });
  it('hangs a picture with no words worth showing alone, with no plaque', () => {
    const [room] = planBuilding(model({ blocks: [h(1, 'Main title'), p(long), img(800, 600)] }), measure).rooms;
    expect(far(room)).toHaveLength(1);
  });
  it('with no feature, stands the door onward to one side, leaving the far wall for the reading', () => {
    const [room] = planBuilding(model({ blocks: Array.from({ length: 600 }, () => p('Short.')) }), measure).rooms;
    const next = room.doors.find((d) => d.kind === 'next')!;
    expect(next.x).toBeGreaterThan(0);
    expect(next.x + DOOR_WIDTH / 2).toBeLessThan(ROOM_WIDTH / 2);
    for (const poster of far(room)) expect(poster.x + poster.page.widthM / 2).toBeLessThanOrEqual(next.x - DOOR_WIDTH / 2);
  });
  it('does not lift pictures out of later rooms, away from their words: a later far wall holds that room\'s own reading, in order', () => {
    const many: Block[] = [h(1, 'T'), p(long), ...Array.from({ length: 40 }, () => img(600, 600))];
    const { rooms } = planBuilding(model({ blocks: many }), measure);
    expect(rooms.length).toBeGreaterThan(1);
    const room = rooms[1];
    // Reading order runs down the left wall, across the far wall, and back up the right.
    const order = room.posters.map((poster) => (poster.rotationY === 0 ? 'far' : poster.x < 0 ? 'left' : 'right'));
    expect(order.join(' ')).toMatch(/^(left )*(far )*(right ?)*$/);
    for (const poster of far(room)) expect(poster.page.picture).toBeFalsy();
  });
  it('keeps every word of a very long opening', () => {
    const words = Array.from({ length: 4000 }, (_, i) => `w${i}`).join(' ');
    const { rooms } = planBuilding(model({ blocks: [h(1, 'T'), p(words)] }), measure);
    const text = rooms.flatMap((room) => room.posters).flatMap((poster) => poster.page.items).flatMap((item) => (item.type === 'text' ? [item.text] : [])).join(' ');
    expect(text).toContain('w0');
    expect(text).toContain('w3999');
  });
});

describe('paging doors', () => {
  const pager = (kind: 'first' | 'prev' | 'next' | 'last' | 'random', path: string) => ({ href: `https://comic.test${path}`, label: kind, role: 'pager' as const, pager: kind });
  const comic = { ...img(800, 800, 'Metacleaner'), caption: [run('The joke you would only see on hovering over it.')] } as Block;
  const links = [pager('first', '/1/'), pager('prev', '/3333/'), pager('random', '/random/'), { href: 'https://comic.test/archive', label: 'Archive', role: 'nav' as const }];
  const plan = () => planBuilding(model({ blocks: [p(long), comic], links: [...links, pager('next', '/3335/'), pager('last', '/')] }), measure);

  it('steps back on the left of the far wall\'s picture, and on on the right, named for the way they go', () => {
    const [room] = plan().rooms;
    const far = room.doors.filter((d) => d.rotationY === 0 && d.kind === 'link');
    expect(far.map((d) => [d.pager, d.label])).toEqual([['prev', 'Previous'], ['next', 'Next']]);
    const [picture, plaque] = room.posters.filter((poster) => poster.rotationY === 0);
    const [previous, next] = far;
    expect(previous.x + DOOR_WIDTH / 2).toBeLessThan(picture.x - picture.page.widthM / 2);
    expect(next.x - DOOR_WIDTH / 2).toBeGreaterThan(plaque.x + plaque.page.widthM / 2);
    for (const door of far) expect(Math.abs(door.x) + DOOR_WIDTH / 2).toBeLessThan(ROOM_WIDTH / 2);
  });

  it('puts first, random and latest among the doors, ahead of the menu\'s', () => {
    const [room] = plan().rooms;
    const side = room.doors.filter((d) => d.kind === 'link' && d.rotationY !== 0);
    expect(side.map((d) => d.label)).toEqual(['First', 'Random', 'Latest', 'Archive']);
  });
});

describe('the plaque', () => {
  it('is brass, its words engraved in dark ink, larger than the page\'s text', () => {
    const blocks = [p(long), { ...img(800, 800, 'Metacleaner'), caption: [run('The joke you would only see on hovering over it.')] } as Block];
    const [room] = planBuilding(model({ blocks }), measure).rooms;
    const plaque = room.posters.filter((poster) => poster.rotationY === 0)[1].page;
    const face = plaque.items[0];
    expect(face.type).toBe('box');
    expect(face.type === 'box' && face.surface?.gradient).toBeTruthy();
    const words = plaque.items.filter((i) => i.type === 'text') as { color: string; sizePx?: number; text: string }[];
    for (const word of words) expect(word.color).toBe('#2a1d0b');
    const body = planBuilding(model({ blocks: [p(long)] }), measure).rooms[0].posters.flatMap((poster) => poster.page.items).find((i) => i.type === 'text') as { sizePx?: number };
    expect(Math.min(...words.map((w) => w.sizePx ?? 0))).toBeGreaterThan((body.sizePx ?? 0) * 1.4);
  });
});
