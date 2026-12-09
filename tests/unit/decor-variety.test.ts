/**
 * Decorations vary: in height, squat or tall, and in colour, pot by pot and plant by plant, while
 * staying the same for the same seed and taking the same floor however tall they're drawn.
 */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { MAX_DECOR_HEIGHT, placeDecor, type DecorKind } from '../../src/layout/decor';
import { planBuilding, type RoomPlan } from '../../src/layout/rooms';
import { DECOR_ADAPTERS } from '../../src/scene/decor/registry';
import { createDecorFinishes, FOLIAGE, GLAZES, POT_FINISHES, STONES } from '../../src/scene/decor/parts';
import { assembleModel } from '../../src/scene/lowPoly';
import { blend } from '../../src/site/color';
import { measure, model, run } from './helpers';

const words = (n: number) => Array.from({ length: n }, (_, i) => ({ kind: 'paragraph' as const, runs: [run(`Paragraph ${i} `.repeat(40))], align: 'left' as const }));
const ROOMS: RoomPlan[] = [
  ...planBuilding(model({ blocks: words(40), links: Array.from({ length: 4 }, (_, i) => ({ href: `https://d${i}.test/`, label: `Door ${i}`, role: 'nav' as const })) }), measure).rooms,
  ...planBuilding(model({ blocks: words(1), links: [] }), measure).rooms,
];
const KINDS: readonly DecorKind[] = DECOR_ADAPTERS;
const byStyle = new Map(DECOR_ADAPTERS.map((a) => [a.style, a]));
const ACCENT = '#aa3322';
/** The accent as glazed: a little deepened. */
const ACCENT_GLAZE = new THREE.Color(blend(ACCENT, '#000000', 0.15)).getHex();

/** Every placement in every room over a spread of seeds. */
const everywhere = () => ROOMS.flatMap((room) => Array.from({ length: 30 }, (_, seed) => placeDecor(room, KINDS, 6, seed)));

/** How tall a spot's decoration is drawn, at most, in metres. */
const drawnHeight = (spot: { style: string; scale: number; stretch: number }) => byStyle.get(spot.style)!.height * spot.scale * spot.stretch;

/** Builds a style with plain materials, returning its height at full size. */
const plain = new Proxy({}, { get: () => new THREE.MeshBasicMaterial() }) as never;
const builtHeight = (style: string, seed: number) => new THREE.Box3().setFromObject(assembleModel((b) => byStyle.get(style)!.build(b as never), seed, plain, 'x')).max.y;

describe('decoration heights', () => {
  it('vary within a room: some squat, some tall', () => {
    const rooms = everywhere().filter((spots) => spots.length >= 3);
    expect(rooms.length).toBeGreaterThan(20);
    let varied = 0;
    for (const spots of rooms) {
      const stretches = spots.map((s) => s.stretch);
      const heights = spots.map(drawnHeight);
      if (Math.max(...stretches) - Math.min(...stretches) > 0.15 && Math.max(...heights) / Math.min(...heights) > 1.4) varied++;
    }
    expect(varied / rooms.length).toBeGreaterThan(0.8);
  });

  it('vary for one style, not only between styles', () => {
    const plants = everywhere().flat().filter((s) => s.style === 'pottedPlant').map((s) => s.scale * s.stretch);
    expect(Math.max(...plants) / Math.min(...plants)).toBeGreaterThan(2);
  });

  it('keep within each style\'s stretch, and never over the tallest allowed', () => {
    for (const spot of everywhere().flat()) {
      const adapter = byStyle.get(spot.style)!;
      expect(spot.stretch).toBeLessThanOrEqual(adapter.stretch[1]);
      // Only ever cut short below its least to keep under the ceiling.
      if (spot.stretch < adapter.stretch[0]) expect(drawnHeight(spot)).toBeCloseTo(MAX_DECOR_HEIGHT, 5);
      expect(drawnHeight(spot)).toBeLessThanOrEqual(MAX_DECOR_HEIGHT + 1e-9);
    }
  });

  it('are the same for the same seed', () => {
    expect(placeDecor(ROOMS[0], KINDS, 6, 7)).toEqual(placeDecor(ROOMS[0], KINDS, 6, 7));
  });

  it('take the same floor however tall they\'re drawn', () => {
    const upright = KINDS.map((kind) => ({ ...kind, stretch: [1, 1] as const }));
    const leggy = KINDS.map((kind) => ({ ...kind, stretch: [0.5, 1.9] as const, height: undefined }));
    for (let seed = 0; seed < 20; seed++) {
      const a = placeDecor(ROOMS[0], upright, 6, seed);
      const b = placeDecor(ROOMS[0], leggy, 6, seed);
      expect(b.map(({ stretch: _, ...rest }) => rest)).toEqual(a.map(({ stretch: _, ...rest }) => rest));
      for (const spot of b) expect(spot.radius).toBeCloseTo(byStyle.get(spot.style)!.radius * spot.scale, 9);
    }
  });

  it('are declared honestly, and nothing comes out tiny or towering', () => {
    for (const adapter of DECOR_ADAPTERS) {
      const heights = Array.from({ length: 30 }, (_, seed) => builtHeight(adapter.style, seed));
      expect(Math.max(...heights), adapter.style).toBeLessThanOrEqual(adapter.height);
      // Smallest and squattest it can come, it's still plainly there.
      expect(Math.min(...heights) * adapter.sizes[0] * adapter.stretch[0], adapter.style).toBeGreaterThan(0.35);
      const tallest = Math.min(adapter.height * adapter.sizes[1] * adapter.stretch[1], MAX_DECOR_HEIGHT);
      expect(tallest).toBeLessThanOrEqual(MAX_DECOR_HEIGHT);
    }
  });

  it('keep a floor lamp lamp-shaped: only a little shorter or taller', () => {
    const lamp = byStyle.get('floorLamp')!;
    expect(lamp.stretch[0]).toBeGreaterThanOrEqual(0.8);
    expect(lamp.stretch[1]).toBeLessThanOrEqual(1.2);
    expect(lamp.height * lamp.sizes[0] * lamp.stretch[0]).toBeGreaterThan(1.3);
  });
});

describe('decoration colours', () => {
  const colours = (finishes: ReturnType<typeof createDecorFinishes>, part: 'pot' | 'leaves' | 'darkLeaves' | 'stone' | 'glaze', seeds = 60) =>
    new Set(Array.from({ length: seeds }, (_, seed) => (finishes.finish(seed * 7919)[part] as THREE.MeshLambertMaterial).color.getHex()));

  it('vary from one decoration to the next, from tasteful palettes', () => {
    const finishes = createDecorFinishes(ACCENT);
    const pots = colours(finishes, 'pot');
    expect(pots.size).toBeGreaterThan(5);
    for (const c of pots) expect([...POT_FINISHES.map((f) => f.color), ACCENT_GLAZE]).toContain(c);
    expect(colours(finishes, 'leaves').size).toBeGreaterThan(4);
    for (const c of colours(finishes, 'leaves')) expect(FOLIAGE.map((f) => f.leaves)).toContain(c);
    expect(colours(finishes, 'stone').size).toBeGreaterThan(3);
    for (const c of colours(finishes, 'stone')) expect(STONES.map((f) => f.color)).toContain(c);
    const glazes = colours(finishes, 'glaze');
    expect(glazes.size).toBeGreaterThan(4);
    finishes.dispose();
  });

  it('glaze some, but not all, in the site\'s accent colour', () => {
    const finishes = createDecorFinishes(ACCENT);
    const glazes = Array.from({ length: 100 }, (_, seed) => (finishes.finish(seed * 104729).glaze as THREE.MeshPhongMaterial).color.getHex());
    const inAccent = glazes.filter((c) => c === ACCENT_GLAZE).length;
    expect(inAccent).toBeGreaterThan(20);
    expect(inAccent).toBeLessThan(80);
    for (const c of glazes.filter((c) => c !== ACCENT_GLAZE)) expect(GLAZES.map((g) => g.color)).toContain(c);
    finishes.dispose();
  });

  it('give each plant two shades of leaf', () => {
    const finishes = createDecorFinishes(ACCENT);
    for (let seed = 0; seed < 20; seed++) {
      const { leaves, darkLeaves } = finishes.finish(seed);
      expect(leaves).not.toBe(darkLeaves);
    }
    finishes.dispose();
  });

  it('are the same for the same seed', () => {
    const [a, b] = [createDecorFinishes(ACCENT), createDecorFinishes(ACCENT)];
    for (let seed = 0; seed < 20; seed++) {
      const [x, y] = [a.finish(seed), b.finish(seed)];
      for (const part of Object.keys(x) as (keyof typeof x)[]) expect((x[part] as THREE.MeshBasicMaterial).color.getHex()).toBe((y[part] as THREE.MeshBasicMaterial).color.getHex());
      // And within a room, the very same materials.
      expect(a.finish(seed)).toEqual(x);
      expect(a.finish(seed).pot).toBe(x.pot);
    }
    a.dispose();
    b.dispose();
  });

  it('share a material per colour, so a room holds only a few, and free them all', () => {
    const finishes = createDecorFinishes(ACCENT);
    for (let seed = 0; seed < 200; seed++) finishes.finish(seed);
    const made = finishes.materials();
    // At most one per colour in each palette, whatever the number of decorations.
    expect(made.length).toBeLessThan(70);
    expect(new Set(made).size).toBe(made.length);
    const spies = made.map((m) => vi.spyOn(m, 'dispose'));
    finishes.dispose();
    expect(spies.every((spy) => spy.mock.calls.length === 1)).toBe(true);
  });
});
