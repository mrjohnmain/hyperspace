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
  it('takes the main heading, its opening words and the picture with them', () => {
    const [heading, lead, image] = [h(1, 'Title'), p(long), img(800, 400)];
    const other = p('Short.');
    const feature = pickFeature([heading, lead, image, other]);
    expect(feature).toEqual({ blocks: [heading, lead], image, rest: [other] });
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
  it('keeps what lies between the heading and the picture, for context', () => {
    const between = p('Short.');
    const feature = pickFeature([h(1, 'T'), p(long), between, img(800, 400)]);
    expect(feature.blocks).toContain(between);
    expect(feature.rest).toEqual([]);
  });

  describe('keeps a picture with its words', () => {
    it('leaves a picture far from the heading in the flow, where its own words are', () => {
      const filler = Array.from({ length: 12 }, () => p('Short.'));
      const image = img(800, 600);
      const feature = pickFeature([h(1, 'T'), p(long), ...filler, image, p('This is what the picture goes with.')]);
      expect(feature.image).toBeUndefined();
      expect(feature.rest).toContain(image);
    });
    it('with few words, puts picture and words on one poster', () => {
      const [heading, line, image, caption] = [h(1, 'T'), p('A short line of words here.'), img(800, 600), p('Its caption.')];
      const feature = pickFeature([heading, line, image, caption, p('More.')]);
      expect(feature.image).toBeUndefined();
      expect(feature.blocks).toEqual([heading, line, image, caption]);
    });
    it('with no heading, starts from the picture and what follows', () => {
      const [image, caption] = [img(800, 600), p('Its caption.')];
      expect(pickFeature([image, caption]).blocks).toEqual([image, caption]);
    });
    it('takes the largest of the pictures near the words', () => {
      const big = img(800, 600);
      expect(pickFeature([h(1, 'T'), p(long), img(300, 200), big, img(400, 300)]).image).toBe(big);
    });
    it('ignores banners, tiny images and anything described as a logo', () => {
      for (const image of [img(1000, 100), img(100, 100), img(600, 400, 'Company logo')]) {
        expect(pickFeature([h(1, 'T'), image]).blocks).toEqual([]);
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
  it('is placed at the requested spot on the wall', () => {
    const [placed] = hangFeature({ text: page(1.8, 1) }, -4, 4, -5);
    expect(placed.z).toBe(-5);
    expect(placed.rotationY).toBe(0);
  });
});

describe('planBuilding with a feature', () => {
  const blocks = [h(1, 'Main title'), p(long), img(800, 600), ...Array.from({ length: 200 }, () => p(long))];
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
  it('does not show the feature a second time on the side walls', () => {
    const [room] = planBuilding(model({ blocks: [h(1, 'Main title'), p(long), img(800, 600)] }), measure).rooms;
    expect(room.posters.filter((poster) => poster.rotationY !== 0)).toEqual([]);
    expect(far(room)).toHaveLength(2);
  });
  it('centres the door onward where there is no feature', () => {
    const [room] = planBuilding(model({ blocks: Array.from({ length: 600 }, () => p('Short.')) }), measure).rooms;
    expect(room.doors.find((d) => d.kind === 'next')?.x).toBe(0);
  });
  it('does not lift pictures out of later rooms, away from their words', () => {
    const many: Block[] = [h(1, 'T'), p(long), ...Array.from({ length: 40 }, () => img(600, 600))];
    const { rooms } = planBuilding(model({ blocks: many }), measure);
    expect(rooms.length).toBeGreaterThan(1);
    expect(far(rooms[1])).toEqual([]);
  });
  it('keeps every word of a very long opening', () => {
    const words = Array.from({ length: 4000 }, (_, i) => `w${i}`).join(' ');
    const { rooms } = planBuilding(model({ blocks: [h(1, 'T'), p(words)] }), measure);
    const text = rooms.flatMap((room) => room.posters).flatMap((poster) => poster.page.items).flatMap((item) => (item.type === 'text' ? [item.text] : [])).join(' ');
    expect(text).toContain('w0');
    expect(text).toContain('w3999');
  });
});
