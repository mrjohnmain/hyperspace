import { describe, expect, it } from 'vitest';
import { blend, composite, contrast, ensureContrast, hexToRgba, luminance, parseColor, readableOn, toHex } from '../../src/site/color';

describe('parseColor', () => {
  it.each([
    ['#abc', { r: 170, g: 187, b: 204, a: 1 }],
    ['#aabbcc', { r: 170, g: 187, b: 204, a: 1 }],
    ['#AABBCC80', { r: 170, g: 187, b: 204, a: 128 / 255 }],
    ['#abc0', { r: 170, g: 187, b: 204, a: 0 }],
    ['rgb(1, 2, 3)', { r: 1, g: 2, b: 3, a: 1 }],
    ['rgba(1, 2, 3, 0.5)', { r: 1, g: 2, b: 3, a: 0.5 }],
    ['rgb(1 2 3 / 50%)', { r: 1, g: 2, b: 3, a: 0.5 }],
    ['rgb(100% 0% 0%)', { r: 255, g: 0, b: 0, a: 1 }],
    ['hsl(120, 100%, 50%)', { r: 0, g: 255, b: 0, a: 1 }],
    ['hsl(-240 100% 50%)', { r: 0, g: 255, b: 0, a: 1 }],
    ['color(srgb 1 0 0.5)', { r: 255, g: 0, b: 128, a: 1 }],
    ['transparent', { r: 0, g: 0, b: 0, a: 0 }],
    ['WHITE', { r: 255, g: 255, b: 255, a: 1 }],
  ])('parses %s', (input, expected) => {
    expect(parseColor(input)).toEqual(expected);
  });

  it('converts oklch and oklab to sRGB', () => {
    expect(parseColor('oklch(1 0 0)')).toMatchObject({ r: 255, g: 255, b: 255 });
    expect(parseColor('oklch(0 0 0)')).toMatchObject({ r: 0, g: 0, b: 0 });
    expect(parseColor('oklab(1 0 0)')).toMatchObject({ r: 255, g: 255, b: 255 });
    // Tailwind's blue-500: a strongly blue result, whatever the exact rounding.
    const blue = parseColor('oklch(0.623 0.214 259.815)');
    expect(blue?.b).toBeGreaterThan(200);
    expect(blue?.r).toBeLessThan(90);
  });

  it.each(['', null, undefined, 'notacolor', '#12', '#12345', 'rgb(1)', 'lab(50 0 0)', 'color(display-p3 1 0 0)'])('returns null for %s', (input) => {
    expect(parseColor(input)).toBeNull();
  });
});

describe('conversion helpers', () => {
  it('round-trips hex', () => {
    expect(toHex(hexToRgba('#0a0b0c'))).toBe('#0a0b0c');
  });
  it('composites over a backdrop', () => {
    expect(composite({ r: 255, g: 0, b: 0, a: 0.5 }, { r: 0, g: 0, b: 255, a: 1 })).toEqual({ r: 128, g: 0, b: 128, a: 1 });
  });
  it('blends between colours', () => {
    expect(blend('#000000', '#ffffff', 0)).toBe('#000000');
    expect(blend('#000000', '#ffffff', 1)).toBe('#ffffff');
    expect(blend('#000000', '#ffffff', 0.5)).toBe('#808080');
  });
});

describe('contrast', () => {
  it('computes known WCAG values', () => {
    expect(luminance(hexToRgba('#ffffff'))).toBeCloseTo(1);
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21);
    expect(contrast('#777777', '#777777')).toBeCloseTo(1);
  });
  it('picks a readable foreground', () => {
    expect(readableOn('#000000')).toBe('#ffffff');
    expect(readableOn('#ffffff')).toBe('#000000');
  });
  it('leaves readable colours exactly as the site chose them', () => {
    expect(ensureContrast('#ff0000', '#ffffff', 3)).toBe('#ff0000');
  });
  it('nudges unreadable colours only as far as needed', () => {
    const fixed = ensureContrast('#222222', '#111111', 3);
    expect(contrast(fixed, '#111111')).toBeGreaterThanOrEqual(3);
    expect(fixed).not.toBe('#ffffff');
  });
  it('falls back to black or white when nothing else can reach the target', () => {
    expect(ensureContrast('#808080', '#808080', 21)).toMatch(/#(000000|ffffff)/);
  });
});
