import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_CONFIG, parseConfig, setConfig } from '../../src/config';
import { cardinal, headingFromDirection, HUD_BUTTONS, hudLayout, layoutCrumbs, MIN_BUTTON_PX, MAX_SPEED, MIN_SPEED, sliderPosition, speedAt, viewExtents } from '../../src/app/hud';
import { readMotion } from '../../src/app/motion';

describe('headingFromDirection', () => {
  it.each([
    [0, -1, 0],
    [1, 0, 90],
    [0, 1, 180],
    [-1, 0, 270],
    [1, -1, 45],
  ])('facing (%i, %i) is %i degrees', (x, z, degrees) => {
    expect(headingFromDirection(x, z)).toBeCloseTo(degrees);
  });
});

describe('cardinal', () => {
  it.each([
    [0, 'N'],
    [22, 'N'],
    [23, 'NE'],
    [90, 'E'],
    [180, 'S'],
    [270, 'W'],
    [337, 'NW'],
    [338, 'N'],
    [359, 'N'],
    [360, 'N'],
    [-90, 'W'],
  ])('%f degrees is %s', (degrees, name) => {
    expect(cardinal(degrees)).toBe(name);
  });
});

describe('viewExtents', () => {
  it('follows field of view and aspect', () => {
    const { halfH, halfW } = viewExtents(2, 90);
    expect(halfH).toBeCloseTo(1);
    expect(halfW).toBeCloseTo(2);
  });
});

describe('hudLayout', () => {
  const shapes = [[1.24, 0.7], [0.7, 0.7], [0.35, 0.7], [2.4, 0.7], [0.62, 0.46]];

  it.each(shapes)('keeps the compass in the top-right corner of a %f x %f view', (halfW, halfH) => {
    const { compass } = hudLayout(halfW, halfH);
    expect(compass.x + compass.radius).toBeLessThanOrEqual(halfW);
    expect(compass.y + compass.radius).toBeLessThanOrEqual(halfH);
    expect(compass.x).toBeGreaterThan(0);
    expect(compass.y).toBeGreaterThan(0);
  });

  it.each(shapes)('keeps the breadcrumbs on screen, clear of the compass and buttons, in a %f x %f view', (halfW, halfH) => {
    const { crumbs, compass, buttons } = hudLayout(halfW, halfH);
    expect(crumbs.x - crumbs.width / 2).toBeGreaterThanOrEqual(-halfW);
    expect(crumbs.y + crumbs.height / 2).toBeLessThanOrEqual(halfH);
    const right = crumbs.x + crumbs.width / 2;
    expect(right).toBeLessThanOrEqual(compass.x - compass.radius + 1e-9);
    for (const place of Object.values(buttons)) expect(right).toBeLessThanOrEqual(place.x - place.width / 2 + 1e-9);
  });

  it.each(shapes)('keeps the speed slider on screen, below the buttons and above the settings, in a %f x %f view', (halfW, halfH) => {
    const { slider, buttons } = hudLayout(halfW, halfH);
    expect(slider.x + slider.width / 2).toBeLessThanOrEqual(halfW);
    expect(slider.x - slider.width / 2).toBeGreaterThanOrEqual(-halfW);
    expect(slider.y - slider.height / 2).toBeGreaterThanOrEqual(-halfH);
    // The settings and hide buttons stand below it; the arrow to bring the controls back is up in the corner.
    const { settings, guide, hide, restore: _restore, ...above } = buttons;
    for (const place of Object.values(above)) expect(slider.y + slider.height / 2).toBeLessThan(place.y - place.size / 2);
    for (const below of [settings, guide, hide]) expect(below.y + below.size / 2).toBeLessThan(slider.y - slider.height / 2);
  });

  it('puts the guide beside Settings in the bottom corner and leaves no Home button', () => {
    const { compass, buttons } = hudLayout(1.24, 0.7);
    const { guide, settings } = buttons;
    expect(Object.hasOwn(buttons, 'origin')).toBe(false);
    expect(guide.y).toBeCloseTo(settings.y);
    expect(guide.x).toBeLessThan(settings.x);
    expect(settings.x + settings.size / 2).toBeCloseTo(compass.x + compass.radius);
    expect(guide.y + guide.size / 2).toBeLessThan(compass.y - compass.radius);
  });

  it('closes up the column round a button left out for now', () => {
    const full = hudLayout(1.24, 0.7);
    const without = hudLayout(1.24, 0.7, 1, new Set(['places']));
    expect(without.slider.y).toBeGreaterThan(full.slider.y);
    expect(without.buttons.settings.y).toBeGreaterThan(full.buttons.settings.y);
    expect(without.buttons.bookmarks).toEqual(full.buttons.bookmarks);
  });

  it.each(shapes)('keeps all buttons on screen in a %f x %f view', (halfW, halfH) => {
    const { buttons } = hudLayout(halfW, halfH);
    for (const place of Object.values(buttons)) {
      expect(place.x + place.size / 2).toBeLessThanOrEqual(halfW);
      expect(place.x - place.size / 2).toBeGreaterThanOrEqual(-halfW);
      expect(place.y - place.size / 2).toBeGreaterThanOrEqual(-halfH);
    }
  });

  it('puts the buttons below the compass, without overlap', () => {
    // All but the arrow that brings them back, which is shown only when they're put away.
    const { compass, buttons } = hudLayout(1.24, 0.7);
    const { restore, ...rest } = buttons;
    const list = Object.values(rest);
    for (const place of list) expect(place.y + place.size / 2).toBeLessThan(compass.y - compass.radius);
    // Small, in the very corner.
    expect(restore.size).toBeLessThan(rest.forward.size);
    expect(restore.x + restore.size / 2).toBeLessThanOrEqual(1.24);
    expect(restore.y + restore.size / 2).toBeLessThanOrEqual(0.7);
    expect(restore.y).toBeGreaterThan(compass.y);
    list.forEach((a, i) => {
      list.slice(i + 1).forEach((b) => {
        expect(Math.abs(a.x - b.x) >= a.size || Math.abs(a.y - b.y) >= a.size).toBe(true);
      });
    });
  });

  it('keeps the status line clear of the buttons', () => {
    const { statusY, buttons } = hudLayout(1.24, 0.7);
    for (const place of Object.values(buttons)) expect(place.y - place.size / 2).toBeGreaterThan(statusY);
  });

  it('lays out every button', () => {
    expect(Object.keys(hudLayout(1, 1).buttons).sort()).toEqual(HUD_BUTTONS.map((b) => b.id).sort());
  });
});

describe('hudLayout on small screens', () => {
  // A phone held upright: 390 by 844 CSS pixels, seen at the HUD's distance with a 70° field of view.
  const phone = viewExtents(390 / 844, 70);
  const perPx = (phone.halfH * 2) / 844;

  it('keeps buttons big enough to hit with a finger, however narrow the view', () => {
    const plain = hudLayout(phone.halfW, phone.halfH);
    const kept = hudLayout(phone.halfW, phone.halfH, 1, new Set(), { minSize: MIN_BUTTON_PX * perPx });
    expect(plain.buttons.forward.size / perPx).toBeLessThan(MIN_BUTTON_PX);
    expect(kept.buttons.forward.size / perPx).toBeCloseTo(MIN_BUTTON_PX);
    for (const place of Object.values(kept.buttons)) {
      expect(place.x + place.width / 2).toBeLessThanOrEqual(phone.halfW + 1e-9);
      expect(place.y - place.size / 2).toBeGreaterThanOrEqual(-phone.halfH);
    }
  });

  it('gives way when the column would otherwise run off the bottom, as on a phone on its side', () => {
    const side = viewExtents(844 / 390, 70);
    const sidePx = (side.halfH * 2) / 390;
    const { buttons, slider } = hudLayout(side.halfW, side.halfH, 1, new Set(), { minSize: MIN_BUTTON_PX * sidePx });
    expect(buttons.settings.y - buttons.settings.size / 2).toBeGreaterThanOrEqual(-side.halfH);
    expect(slider.y - slider.height / 2).toBeGreaterThanOrEqual(-side.halfH);
  });

  it('leaves room above the compass for the name and logo, and none in a headset', () => {
    const { compass } = hudLayout(1.24, 0.7, 1, new Set(), { brandRoom: 0.06 });
    const bare = hudLayout(1.24, 0.7);
    expect(compass.y).toBeCloseTo(bare.compass.y - 0.06);
    expect(compass.x).toBeCloseTo(bare.compass.x);
  });
});

describe('hudLayout sizing', () => {
  it('is small: the whole control column under a fifth of the width of a typical window', () => {
    const { compass } = hudLayout(1.24, 0.7);
    expect((compass.radius * 2) / (1.24 * 2)).toBeLessThan(0.2);
    expect((compass.radius * 2) / (0.7 * 2)).toBeLessThan(0.25);
  });
  it('can be enlarged for a headset', () => {
    // Development icons sit below the breadcrumbs and no longer consume navigation-column height.
    expect(hudLayout(0.62, 0.46, 1.5).compass.radius).toBeCloseTo(hudLayout(0.62, 0.46).compass.radius * 1.5);
    const fitted = hudLayout(0.62, 0.46, 1.5);
    const normal = hudLayout(0.62, 0.46);
    expect(fitted.compass.radius).toBeCloseTo(normal.compass.radius * 1.5);
  });
  it('fits a headset view when enlarged with development controls', () => {
    const { buttons, compass, slider, transparencySlider, development: dev } = hudLayout(0.62, 0.46, 1.5);
    expect(compass.x + compass.radius).toBeLessThanOrEqual(0.62);
    for (const place of Object.values(buttons)) expect(place.y - place.size / 2).toBeGreaterThanOrEqual(-0.46);
    for (const place of Object.values(dev ?? {})) expect(place.y - place.size / 2).toBeGreaterThanOrEqual(-0.46);
    expect(slider.y - slider.height / 2).toBeGreaterThanOrEqual(-0.46);
    expect(transparencySlider.y - transparencySlider.height / 2).toBeGreaterThanOrEqual(-0.46);
    expect(transparencySlider.y).toBeLessThan(slider.y);
  });
  it('shrinks the status text only in narrow windows', () => {
    expect(hudLayout(1.24, 0.7).statusScale).toBe(1);
    expect(hudLayout(0.2, 0.7).statusScale).toBeCloseTo(0.45);
  });
});

describe('HUD_BUTTONS', () => {
  it('holds the movement controls and fires the others once', () => {
    const once = HUD_BUTTONS.filter((b) => !b.hold).map((b) => b.id).sort();
    expect(once).toEqual(['back', 'bookmarks', 'guide', 'hide', 'open', 'places', 'restore', 'settings']);
  });
  it('names the key each button stands in for when it has a keyboard shortcut', () => {
    for (const button of HUD_BUTTONS.filter((button) => button.id !== 'settings')) expect(button.label).toMatch(/\(.+\)/);
    expect(HUD_BUTTONS.find((button) => button.id === 'settings')?.label).not.toMatch(/\(.+\)/);
  });
});

describe('readMotion', () => {
  const none = new Set<never>();
  const keys = (...codes: string[]) => new Set(codes);

  it('is still by default', () => {
    expect(readMotion(keys(), none)).toEqual({ forward: 0, strafe: 0, yaw: 0, pitch: 0 });
  });

  it('walks forward and backward on WASD and the up/down arrows', () => {
    expect(readMotion(keys('ArrowUp'), none)).toMatchObject({ forward: 1, pitch: 0 });
    expect(readMotion(keys('ArrowDown'), none)).toMatchObject({ forward: -1, pitch: 0 });
    expect(readMotion(keys('KeyW'), none).forward).toBe(1);
    expect(readMotion(keys('KeyS'), none).forward).toBe(-1);
    expect(readMotion(keys('KeyW', 'KeyS'), none).forward).toBe(0);
  });

  it('turns left and right on WASD and the left/right arrows, without moving', () => {
    expect(readMotion(keys('ArrowLeft'), none)).toMatchObject({ yaw: 1, strafe: 0, forward: 0 });
    expect(readMotion(keys('ArrowRight'), none)).toMatchObject({ yaw: -1, strafe: 0, forward: 0 });
    expect(readMotion(keys('KeyA'), none).yaw).toBe(1);
    expect(readMotion(keys('KeyD'), none).yaw).toBe(-1);
    expect(readMotion(keys('KeyA', 'KeyD'), none).yaw).toBe(0);
  });

  it.each(['ShiftLeft', 'ShiftRight'])('with %s, left and right step sideways, without turning', (shift) => {
    expect(readMotion(keys(shift, 'ArrowLeft'), none)).toMatchObject({ strafe: -1, yaw: 0, forward: 0 });
    expect(readMotion(keys(shift, 'ArrowRight'), none)).toMatchObject({ strafe: 1, yaw: 0, forward: 0 });
  });

  it.each(['ShiftLeft', 'ShiftRight'])('with %s, up and down look, without moving', (shift) => {
    expect(readMotion(keys(shift, 'ArrowUp'), none)).toMatchObject({ pitch: 1, forward: 0 });
    expect(readMotion(keys(shift, 'ArrowDown'), none)).toMatchObject({ pitch: -1, forward: 0 });
  });

  it('can step sideways while a HUD button walks', () => {
    expect(readMotion(keys('ShiftLeft', 'ArrowLeft'), new Set(['forward'] as const))).toEqual({ forward: 1, strafe: -1, yaw: 0, pitch: 0 });
  });

  it('can walk and turn together', () => {
    expect(readMotion(keys('ArrowUp', 'ArrowLeft'), none)).toMatchObject({ forward: 1, yaw: 1, strafe: 0 });
  });

  it('cancels opposite keys', () => {
    expect(readMotion(keys('ArrowUp', 'ArrowDown'), none).forward).toBe(0);
  });

  it('does not double the speed when a key and a HUD button agree', () => {
    expect(readMotion(keys('ArrowUp'), new Set(['forward'] as const)).forward).toBe(1);
  });

  it('treats held HUD buttons like keys', () => {
    expect(readMotion(keys(), new Set(['forward'] as const)).forward).toBe(1);
    expect(readMotion(keys(), new Set(['backward'] as const)).forward).toBe(-1);
    expect(readMotion(keys(), new Set(['strafeLeft'] as const)).strafe).toBe(-1);
    expect(readMotion(keys(), new Set(['strafeRight'] as const)).strafe).toBe(1);
    expect(readMotion(keys(), new Set(['turnLeft'] as const)).yaw).toBe(1);
    expect(readMotion(keys(), new Set(['turnRight'] as const)).yaw).toBe(-1);
    expect(readMotion(keys(), new Set(['lookUp'] as const)).pitch).toBe(1);
    expect(readMotion(keys(), new Set(['lookDown'] as const)).pitch).toBe(-1);
  });
});

describe('the speed slider', () => {
  it('has normal speed in the middle, and its limits at the ends', () => {
    expect(speedAt(0.5)).toBe(1);
    expect(speedAt(0)).toBe(MIN_SPEED);
    expect(speedAt(1)).toBe(MAX_SPEED);
  });
  it('stays within its limits', () => {
    expect(speedAt(-1)).toBe(MIN_SPEED);
    expect(speedAt(2)).toBe(MAX_SPEED);
    expect(sliderPosition(100)).toBe(1);
    expect(sliderPosition(0.001)).toBe(0);
  });
  it('settles on exactly normal speed near the middle', () => {
    expect(speedAt(0.48)).toBe(1);
    expect(speedAt(0.52)).toBe(1);
    expect(speedAt(0.6)).toBeGreaterThan(1);
  });
  it('always goes faster further along', () => {
    for (let f = 0; f < 1; f += 0.05) expect(speedAt(f + 0.05)).toBeGreaterThanOrEqual(speedAt(f));
  });
  it('round-trips between speed and position', () => {
    for (const speed of [0.25, 0.5, 1, 2, 4]) expect(speedAt(sliderPosition(speed))).toBeCloseTo(speed, 1);
  });
});

describe('layoutCrumbs', () => {
  const measure = (text: string) => text.length * 10;
  const indexes = (regions: ReturnType<typeof layoutCrumbs>) => regions.map((region) => region.index);

  it('lays them out in order, without overlap', () => {
    const regions = layoutCrumbs(['Valley', 'One', 'Two'], 1000, measure);
    expect(indexes(regions)).toEqual([0, 1, 2]);
    for (let i = 1; i < regions.length; i++) expect(regions[i].x).toBeGreaterThanOrEqual(regions[i - 1].x + regions[i - 1].width);
  });
  it('shortens long names', () => {
    const [region] = layoutCrumbs(['x'.repeat(200)], 1000, measure);
    expect(region.label.length).toBeLessThanOrEqual(30);
    expect(region.label.endsWith('…')).toBe(true);
  });
  it('when too many, drops the oldest, keeping where it began and where you are', () => {
    const labels = Array.from({ length: 12 }, (_, i) => `Place number ${i}`);
    const regions = layoutCrumbs(labels, 800, measure);
    expect(regions[0].index).toBe(0);
    expect(regions[1]).toMatchObject({ index: null, label: '…' });
    expect(regions[regions.length - 1].index).toBe(11);
    const end = regions[regions.length - 1];
    expect(end.x + end.width).toBeLessThanOrEqual(800);
  });
  it('keeps each crumb pointing at its real place in the history', () => {
    const labels = Array.from({ length: 12 }, (_, i) => `Place number ${i}`);
    for (const region of layoutCrumbs(labels, 800, measure)) {
      if (region.index !== null) expect(region.label).toBe(labels[region.index]);
    }
  });
});

describe('hudLayout with buttons left out', () => {
  beforeEach(() => setConfig(DEFAULT_CONFIG));
  afterEach(() => setConfig(DEFAULT_CONFIG));

  it('moves the slider up into the room the bottom row leaves', () => {
    const full = hudLayout(1.24, 0.7);
    setConfig(parseConfig({ hud: { buttons: { bookmarks: false } } }).config);
    const fewer = hudLayout(1.24, 0.7);
    expect(fewer.slider.y).toBeGreaterThan(full.slider.y);
    expect(fewer.buttons.back).toEqual(full.buttons.back);
  });
  it('moves Places up into the row Bookmarks leaves', () => {
    const full = hudLayout(1.24, 0.7);
    setConfig(parseConfig({ hud: { buttons: { bookmarks: false } } }).config);
    const fewer = hudLayout(1.24, 0.7);
    expect(fewer.buttons.places.y).toBeCloseTo(full.buttons.bookmarks.y);
  });
});
