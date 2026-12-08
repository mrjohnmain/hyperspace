import { describe, expect, it } from 'vitest';
import { placeDecor, type DecorKind, type DecorSpot } from '../../src/layout/decor';
import { DOOR_WIDTH, planBuilding, type RoomPlan } from '../../src/layout/rooms';
import { measure, model, run } from './helpers';

const KINDS: DecorKind[] = [
  { style: 'plant', weight: 2, radius: 0.4, sizes: [0.85, 1.3], places: ['corner', 'wall'] },
  { style: 'tall', weight: 1, radius: 0.55, sizes: [0.85, 1.15], places: ['corner'] },
  { style: 'vase', weight: 1, radius: 0.3, sizes: [0.9, 1.1], places: ['corner', 'wall'] },
];

/** Rooms from real pages: a few with doors and many posters, and a bare one. */
const words = (n: number) => Array.from({ length: n }, (_, i) => ({ kind: 'paragraph' as const, runs: [run(`Paragraph ${i} `.repeat(40))], align: 'left' as const }));
const busy = planBuilding(
  model({ blocks: words(40), links: Array.from({ length: 6 }, (_, i) => ({ href: `https://d${i}.test/`, label: `Door ${i}`, role: 'nav' as const })) }),
  measure,
).rooms;
const bare = planBuilding(model({ blocks: words(1), links: [] }), measure).rooms;
const ROOMS: RoomPlan[] = [...busy, ...bare];

/** Every placement for every room, over a spread of seeds. */
const everywhere = () => ROOMS.flatMap((room) => Array.from({ length: 20 }, (_, seed) => ({ room, spots: placeDecor(room, KINDS, 6, seed) })));

/** How far a spot is from the nearest wall, and along that wall. */
function onWall(room: RoomPlan, spot: DecorSpot) {
  const [halfW, halfL] = [room.width / 2, room.length / 2];
  const toSide = halfW - Math.abs(spot.x);
  const toEnd = halfL - Math.abs(spot.z);
  return { toSide, toEnd };
}

describe('placeDecor', () => {
  it('is tested against rooms full of things to keep clear of', () => {
    expect(busy[0].doors.filter((d) => d.kind === 'link').length).toBeGreaterThanOrEqual(6);
    expect(busy.reduce((sum, room) => sum + room.posters.length, 0)).toBeGreaterThan(10);
  });

  it('furnishes a room, up to as many as asked, and none when asked for none', () => {
    for (const room of ROOMS) {
      const spots = placeDecor(room, KINDS, 6, 1);
      expect(spots.length).toBeGreaterThanOrEqual(2);
      expect(spots.length).toBeLessThanOrEqual(6);
    }
    expect(placeDecor(ROOMS[0], KINDS, 2, 1).length).toBeLessThanOrEqual(2);
    expect(placeDecor(ROOMS[0], KINDS, 0, 1)).toEqual([]);
    expect(placeDecor(ROOMS[0], [], 6, 1)).toEqual([]);
  });

  it('is the same for the same seed, and varies with it', () => {
    expect(placeDecor(ROOMS[0], KINDS, 6, 4)).toEqual(placeDecor(ROOMS[0], KINDS, 6, 4));
    const looks = new Set(Array.from({ length: 10 }, (_, seed) => JSON.stringify(placeDecor(ROOMS[0], KINDS, 6, seed))));
    expect(looks.size).toBeGreaterThan(5);
  });

  it('keeps to the edges, close against a wall, out of the way', () => {
    for (const { room, spots } of everywhere()) {
      for (const spot of spots) {
        const { toSide, toEnd } = onWall(room, spot);
        // Its back is within a few centimetres of a wall, and it's wholly inside the room.
        expect(Math.min(toSide, toEnd) - spot.radius).toBeLessThan(0.1);
        expect(Math.min(toSide, toEnd) - spot.radius).toBeGreaterThan(0);
        // Nowhere near the podium in the middle, or the way between the doors.
        expect(Math.hypot(spot.x, spot.z)).toBeGreaterThan(3);
      }
    }
  });

  it('stands nothing in front of a poster', () => {
    for (const { room, spots } of everywhere()) {
      for (const spot of spots) {
        for (const poster of room.posters) {
          const sameWall = Math.abs(Math.abs(poster.x) - room.width / 2) < 0.1 ? Math.sign(poster.x) === Math.sign(spot.x) && Math.abs(Math.abs(spot.x) - room.width / 2) < 1 : Math.sign(poster.z) === Math.sign(spot.z) && Math.abs(Math.abs(spot.z) - room.length / 2) < 1;
          if (!sameWall) continue;
          const alongWall = Math.abs(Math.abs(poster.x) - room.width / 2) < 0.1 ? Math.abs(spot.z - poster.z) : Math.abs(spot.x - poster.x);
          expect(alongWall, `${spot.style} by a poster`).toBeGreaterThanOrEqual(poster.page.widthM / 2 + spot.radius);
        }
      }
    }
  });

  it('keeps clear of where every door swings', () => {
    for (const { room, spots } of everywhere()) {
      for (const spot of spots) {
        for (const door of room.doors) {
          // Clear of a door's whole swing, its width out from the wall either side of it.
          expect(Math.hypot(spot.x - door.x, spot.z - door.z), `${spot.style} by a ${door.kind} door`).toBeGreaterThan(DOOR_WIDTH + spot.radius - 0.01);
        }
      }
    }
  });

  it('puts tall things only in corners, and keeps them all apart', () => {
    for (const { room, spots } of everywhere()) {
      for (const spot of spots.filter((s) => s.style === 'tall')) {
        const { toSide, toEnd } = onWall(room, spot);
        expect(Math.max(toSide, toEnd) - spot.radius).toBeLessThan(0.1);
      }
      for (let i = 0; i < spots.length; i++) {
        for (let j = i + 1; j < spots.length; j++) {
          expect(Math.hypot(spots[i].x - spots[j].x, spots[i].z - spots[j].z)).toBeGreaterThan(spots[i].radius + spots[j].radius);
        }
      }
    }
  });
});
