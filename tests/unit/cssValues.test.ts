import { describe, expect, it } from 'vitest';
import { parseBackgroundLayer, parseBackgroundSize, parseGradient, parseShadow, splitTopLevel } from '../../src/site/cssValues';

const WHITE = { r: 255, g: 255, b: 255, a: 1 };

describe('splitTopLevel', () => {
  it('ignores separators in parentheses and quotes', () => {
    expect(splitTopLevel('a, rgb(1, 2, 3), url("x,y"), b')).toEqual(['a', 'rgb(1, 2, 3)', 'url("x,y")', 'b']);
    expect(splitTopLevel('rgb(1 2 3) 50%', ' ')).toEqual(['rgb(1 2 3)', '50%']);
  });
  it('handles nothing', () => {
    expect(splitTopLevel('')).toEqual([]);
  });
});

describe('parseGradient', () => {
  it('reads angle and stops as computed styles give them', () => {
    expect(parseGradient('linear-gradient(90deg, rgb(255, 0, 0), rgb(0, 0, 255) 50%)', WHITE)).toEqual({
      type: 'linear',
      angleDeg: 90,
      stops: [{ color: '#ff0000', at: null }, { color: '#0000ff', at: 0.5 }],
    });
  });
  it('defaults to top to bottom', () => {
    expect(parseGradient('linear-gradient(#000, #fff)', WHITE)?.angleDeg).toBe(180);
  });
  it.each([
    ['to right', 90],
    ['to top', 0],
    ['to bottom left', 225],
    ['0.5turn', 180],
    ['3.14159265rad', 180],
    ['100grad', 90],
  ])('understands %s', (angle, expected) => {
    expect(parseGradient(`linear-gradient(${angle}, #000, #fff)`, WHITE)?.angleDeg).toBeCloseTo(expected);
  });
  it('flattens translucent stops onto the backdrop', () => {
    expect(parseGradient('linear-gradient(rgba(0, 0, 0, 0.5), #fff)', WHITE)?.stops[0].color).toBe('#808080');
  });
  it('reads radial gradients, with or without a shape', () => {
    expect(parseGradient('radial-gradient(circle at 10% 10%, #000, #fff)', WHITE)).toMatchObject({ type: 'radial', stops: [{ color: '#000000' }, { color: '#ffffff' }] });
    expect(parseGradient('radial-gradient(#000, #fff)', WHITE)?.stops).toHaveLength(2);
  });
  it.each(['conic-gradient(#000, #fff)', 'repeating-linear-gradient(#000, #fff 10%)', 'linear-gradient(#000)', 'none', 'url(a.png)'])('declines %s', (value) => {
    expect(parseGradient(value, WHITE)).toBeNull();
  });
});

describe('parseBackgroundLayer', () => {
  it('finds a URL', () => {
    expect(parseBackgroundLayer('url("https://a.test/x.png")', WHITE)).toEqual({ kind: 'url', src: 'https://a.test/x.png' });
  });
  it('takes the topmost usable layer', () => {
    expect(parseBackgroundLayer('conic-gradient(#000, #fff), linear-gradient(#000, #fff), url(a.png)', WHITE)?.kind).toBe('gradient');
    expect(parseBackgroundLayer('url(a.png), linear-gradient(#000, #fff)', WHITE)?.kind).toBe('url');
  });
  it('finds nothing in none', () => {
    expect(parseBackgroundLayer('none', WHITE)).toBeNull();
    expect(parseBackgroundLayer(undefined, WHITE)).toBeNull();
    expect(parseBackgroundLayer('', WHITE)).toBeNull();
  });
});

describe('parseShadow', () => {
  it('reads Chromium\'s colour-first form', () => {
    expect(parseShadow('rgba(0, 0, 0, 0.5) 1px 2px 3px 0px')).toEqual({ x: 1, y: 2, blur: 3, color: 'rgba(0, 0, 0, 0.5)' });
  });
  it('reads colour-last, and a missing blur', () => {
    expect(parseShadow('1px 2px #ff0000')).toEqual({ x: 1, y: 2, blur: 0, color: 'rgba(255, 0, 0, 1)' });
  });
  it('flattens onto a backdrop when given one', () => {
    expect(parseShadow('1px 1px rgba(0, 0, 0, 0.5)', WHITE)?.color).toBe('#808080');
  });
  it('takes the first of several', () => {
    expect(parseShadow('1px 1px #000, 9px 9px #fff')?.x).toBe(1);
  });
  it.each(['none', '', 'inset 0 0 1px #000', 'rgba(0, 0, 0, 0) 1px 1px', '#000', undefined])('ignores %s', (value) => {
    expect(parseShadow(value)).toBeNull();
  });
});

describe('parseBackgroundSize', () => {
  it('reads pixels, and treats anything else as natural size', () => {
    expect(parseBackgroundSize('40px 20px')).toEqual({ widthPx: 40, heightPx: 20 });
    expect(parseBackgroundSize('auto')).toEqual({ widthPx: 0, heightPx: 0 });
    expect(parseBackgroundSize('cover')).toEqual({ widthPx: 0, heightPx: 0 });
    expect(parseBackgroundSize(undefined)).toEqual({ widthPx: 0, heightPx: 0 });
  });
});
