import { describe, expect, it } from 'vitest';
import { BODY_TEXT_PX } from '../../src/layout/scale';
import {
  ACTION_MAX_HEIGHT_CSS_PX,
  ACTION_MAX_HEIGHT_PX,
  analyseActionBox,
  layoutActionBox,
  resolveBackdrop,
  scaleEdges,
} from '../../src/layout/blockFormat';
import type { Block, BoxStyle, ParagraphBlock } from '../../src/site/model';
import { measure, run, style } from './helpers';

const box = (over: Partial<BoxStyle> = {}): BoxStyle => ({
  id: 1,
  surface: { color: '#0062c7' },
  filled: true,
  edges: {},
  radiusPx: 4,
  wide: false,
  metrics: { heightPx: 30, paddingPx: { top: 0, right: 15, bottom: 0, left: 15 } },
  ...over,
});
const action = (over: Partial<ParagraphBlock> = {}): ParagraphBlock => ({
  kind: 'paragraph',
  align: 'center',
  box: box(),
  runs: [run('View Your Cart', { href: 'https://site.test/shopping_cart', style: style({ fontSizePx: 14, lineHeight: 30 / 14, color: '#ffffff' }) })],
  ...over,
});
const layout = (block: Block, width = 972) => layoutActionBox(block, { left: 54, width, scale: BODY_TEXT_PX / 16 }, measure, 16);

describe('action-box evidence', () => {
  it('accepts a filled padded centred link control without consulting class names', () => {
    const found = analyseActionBox(action());
    expect(found).toMatchObject({ href: 'https://site.test/shopping_cart', label: 'View Your Cart', align: 'center', surface: { color: '#0062c7' } });
    expect(analyseActionBox(action({ box: box({ radiusPx: 0, metrics: { heightPx: 44, paddingPx: { top: 8, right: 20, bottom: 8, left: 20 } } }) }))).not.toBeNull();
    expect(analyseActionBox(action({ box: box({ radiusPx: 0, metrics: undefined }), runs: [run('Shop now', { href: 'https://site.test/cart', style: style({ fontSizePx: 16, lineHeight: 2.1 }) })] }))).not.toBeNull();
  });

  it('accepts exactly the small-height boundary and rejects taller filled link blocks', () => {
    expect(analyseActionBox(action({ box: box({ metrics: { heightPx: ACTION_MAX_HEIGHT_CSS_PX, paddingPx: { top: 0, right: 14, bottom: 0, left: 14 } } }) }))).not.toBeNull();
    expect(analyseActionBox(action({ box: box({ metrics: { heightPx: ACTION_MAX_HEIGHT_CSS_PX + 0.01, paddingPx: { top: 0, right: 14, bottom: 0, left: 14 } } }) }))).toBeNull();
    expect(analyseActionBox(action({ box: box({ metrics: { heightPx: 140, paddingPx: { top: 30, right: 30, bottom: 30, left: 30 } } }) }))).toBeNull();
  });

  it('requires meaningful padding or a control line-height, not just a fill', () => {
    expect(analyseActionBox(action({ box: box({ metrics: { heightPx: 24 } }), runs: [run('Go', { href: 'https://site.test/cart', style: style({ fontSizePx: 16, lineHeight: 1.1 }) })] }))).toBeNull();
    expect(analyseActionBox(action({ box: box({ metrics: { heightPx: 24, paddingPx: { top: 0, right: 4, bottom: 0, left: 4 } } }), runs: [run('Go', { href: 'https://site.test/cart', style: style({ fontSizePx: 16, lineHeight: 1.1 }) })] }))).toBeNull();
    expect(analyseActionBox(action({ box: box({ metrics: { paddingPx: { top: 2, right: 0, bottom: 2, left: 0 } } }), runs: [run('Go', { href: 'https://site.test/cart', style: style({ fontSizePx: 16, lineHeight: 1.1 }) })] }))).not.toBeNull();
    expect(analyseActionBox(action({ box: box({ metrics: undefined }), runs: [run('Go', { href: 'https://site.test/cart', style: style({ fontSizePx: 16, lineHeight: 1.45 }) })] }))).not.toBeNull();
    expect(analyseActionBox(action({ box: box({ metrics: undefined }), runs: [run('Go', { href: 'https://site.test/cart', style: style({ fontSizePx: 16, lineHeight: 1.44 }) })] }))).toBeNull();
  });

  it('rejects non-paragraphs, empty controls, and blocks whose words are not one link', () => {
    expect(analyseActionBox({ ...action(), kind: 'heading', level: 2 } as Block)).toBeNull();
    expect(analyseActionBox(action({ runs: [] }))).toBeNull();
    expect(analyseActionBox(action({ runs: [run('   ')] }))).toBeNull();
    expect(analyseActionBox(action({ runs: [run('View', { href: undefined })] }))).toBeNull();
    expect(analyseActionBox(action({ runs: [run('View', { href: 'https://site.test/cart' }), run(' or leave', {})] }))).toBeNull();
    expect(analyseActionBox(action({ runs: [run('View ', { href: 'https://site.test/cart' }), run('Cart', { href: 'https://site.test/other' })] }))).toBeNull();
  });

  it('joins differently styled pieces of the same link while keeping whitespace out of the decision', () => {
    const found = analyseActionBox(action({ runs: [run('View ', { href: 'https://site.test/cart', style: style({ fontSizePx: 14, fontWeight: 700, lineHeight: 2.1 }) }), run(' '), run('Cart', { href: 'https://site.test/cart', style: style({ fontSizePx: 14, italic: true }) })] }));
    expect(found?.label).toBe('View Cart');
  });

  it('rejects edge-only, gradient, and image boxes because the action region is not opaque', () => {
    expect(analyseActionBox(action({ box: box({ filled: false, edges: { right: { width: 1, color: '#ffffff' } } }) }))).toBeNull();
    expect(analyseActionBox(action({ box: box({ surface: { color: '#0062c7', gradient: { type: 'linear', angleDeg: 90, stops: [{ color: '#000000', at: null }, { color: '#ffffff', at: null }] } } }) }))).toBeNull();
    expect(analyseActionBox(action({ box: box({ surface: { color: '#0062c7', image: { src: '/i.png', repeat: false, widthPx: 0, heightPx: 0 } } }) }))).toBeNull();
  });

  it('requires centred control alignment so ordinary left-aligned card copy is not turned into a button', () => {
    expect(analyseActionBox(action({ align: 'left' }))).toBeNull();
    expect(analyseActionBox(action({ align: 'right' }))).toBeNull();
  });
});

describe('action-box layout', () => {
  it('sizes to content plus scaled site padding and centres in the text column', () => {
    const out = layout(action())!;
    expect(out.width).toBeLessThan(972);
    expect(out.x).toBeCloseTo(54 + (972 - out.width) / 2);
    expect(out.textX).toBeCloseTo(out.x + out.padLeft);
    expect(out.padLeft).toBeCloseTo(15 * BODY_TEXT_PX / 16);
    expect(out.padRight).toBeCloseTo(15 * BODY_TEXT_PX / 16);
    expect(out.height).toBeCloseTo(30 * BODY_TEXT_PX / 16);
    expect(out.radiusPx).toBeCloseTo(4 * BODY_TEXT_PX / 16);
    expect(out.lines).toHaveLength(1);
    expect(out.lines[0].height).toBeLessThan(BODY_TEXT_PX);
  });

  it('falls back to practical padding when the site gives none, and clamps extremes', () => {
    const noPadding = layout(action({ box: box({ metrics: { heightPx: 30 } }) }))!;
    expect(noPadding.padLeft).toBeCloseTo(Math.max(...noPadding.lines.map((line) => line.sizePx)) * 0.82);
    const zero = layout(action({ box: box({ metrics: { heightPx: 30, paddingPx: { top: 0, right: 0, bottom: 0, left: 0 } } }) }))!;
    expect(zero.padLeft).toBeCloseTo(26 * 0.82);
    const tiny = layout(action({ box: box({ metrics: { heightPx: 30, paddingPx: { top: 0, right: 0.2, bottom: 0, left: 0.2 } } }) }))!;
    expect(tiny.padLeft).toBeCloseTo(26 * 0.48);
    const huge = layout(action({ box: box({ metrics: { heightPx: 30, paddingPx: { top: 0, right: 500, bottom: 0, left: 500 } } }) }))!;
    expect(huge.padLeft).toBeCloseTo(26 * 1.55);
    const zeroHeight = layout(action({ box: box({ metrics: { heightPx: 0, paddingPx: { top: 0, right: 15, bottom: 0, left: 15 } } }) }))!;
    expect(zeroHeight.height).toBeCloseTo(26 * 1.78, 1);
  });

  it('uses the available width for long controls and grows height instead of letting words escape', () => {
    const long = action({ runs: [run('View your entire cart and all saved items before checking out today', { href: 'https://site.test/cart', style: style({ fontSizePx: 14, lineHeight: 2.1, color: '#ffffff' }) })] });
    const out = layout(long, 220)!;
    expect(out.width).toBe(220);
    expect(out.textWidth).toBeLessThan(out.width);
    expect(out.lines.length).toBeGreaterThan(1);
    expect(out.height).toBeGreaterThan(BODY_TEXT_PX * 1.45);
    expect(out.height).toBeLessThanOrEqual(Math.max(out.textHeight + 26 * 0.42, ACTION_MAX_HEIGHT_PX));
    for (const line of out.lines) expect(line.width).toBeLessThanOrEqual(out.textWidth + 1);
    const oneWord = action({ runs: [run('Supercalifragilisticexpialidociouscheckout', { href: 'https://site.test/cart', style: style({ fontSizePx: 14, lineHeight: 2.1, color: '#ffffff' }) })] });
    expect(layout(oneWord, 180)!.lines.length).toBeGreaterThan(1);
  });

  it('scales large site controls down to a practical poster height without breaking the minimum', () => {
    const big = layout(action({ box: box({ metrics: { heightPx: 70, paddingPx: { top: 20, right: 15, bottom: 20, left: 15 } } }) }))!;
    expect(big.height).toBe(ACTION_MAX_HEIGHT_PX);
    const tiny = layout(action({ box: box({ metrics: { heightPx: 4, paddingPx: { top: 0, right: 15, bottom: 0, left: 15 } } }) }))!;
    expect(tiny.height).toBeGreaterThanOrEqual(26 * 1.45);
  });

  it('includes letter spacing in the measured control width', () => {
    const plain = layout(action())!;
    const spaced = layout(action({ runs: [run('View Your Cart', { href: 'https://site.test/shopping_cart', style: style({ fontSizePx: 14, lineHeight: 2.1, letterSpacingEm: 0.2, color: '#ffffff' }) })] }))!;
    expect(spaced.width).toBeGreaterThan(plain.width);
  });

  it('rejects empty available width and missing evidence', () => {
    expect(layoutActionBox(action(), { left: 54, width: 0, scale: BODY_TEXT_PX / 16 }, measure, 16)).toBeNull();
    expect(layoutActionBox(action({ align: 'left' }), { left: 54, width: 972, scale: BODY_TEXT_PX / 16 }, measure, 16)).toBeNull();
  });

  it('strips site line-height from text lines and contrasts each run against the opaque fill', () => {
    const out = layout(action({ runs: [run('View ', { href: 'https://site.test/cart', style: style({ fontSizePx: 14, lineHeight: 2.14, color: '#002b57' }) }), run('Cart', { href: 'https://site.test/cart', style: style({ fontSizePx: 14, fontStyle: undefined, color: '#002b57' } as never) })] }))!;
    expect(out.lines.every((line) => line.height < BODY_TEXT_PX)).toBe(true);
    expect(out.lines[0].fragments.every((fragment) => fragment.color !== '#002b57')).toBe(true);
  });

  it('caps corner radius at the shared poster limit', () => {
    const out = layout(action({ box: box({ radiusPx: 200 }) }))!;
    expect(out.radiusPx).toBe(60);
  });
});

describe('backdrop resolution', () => {
  const backdrop = (block: { background?: string; box?: BoxStyle }, posterBg = '#f5f5f5') => resolveBackdrop(block, posterBg);

  it('uses poster background for unfilled edge boxes with no section fill', () => {
    expect(backdrop({ box: box({ filled: false, edges: { left: { width: 2, color: '#000000' } } }) })).toEqual({ contrast: '#f5f5f5' });
  });

  it('keeps an opaque outer section as base and reports contrast against it for edge-only boxes', () => {
    const edge = box({ filled: false, surface: { color: '#000000' }, edges: { right: { width: 1, color: '#ffffff' } } });
    expect(backdrop({ background: '#000000', box: edge })).toEqual({ base: '#000000', contrast: '#000000' });
  });

  it('paints a filled box instead of the outer section and contrasts against the actual fill', () => {
    expect(backdrop({ background: '#000000', box: box({ surface: { color: '#0062c7' } }) })).toEqual({ paint: { color: '#0062c7' }, contrast: '#0062c7' });
  });

  it('uses the middle gradient stop for contrast and preserves the gradient for paint', () => {
    const gradient = { type: 'linear' as const, angleDeg: 90, stops: [{ color: '#000000', at: null }, { color: '#224466', at: null }, { color: '#ffffff', at: null }] };
    expect(backdrop({ box: box({ surface: { color: '#123456', gradient } }) })).toEqual({ paint: { color: '#123456', gradient }, contrast: '#224466' });
    const empty = { type: 'linear' as const, angleDeg: 90, stops: [] };
    expect(backdrop({ box: box({ surface: { color: '#123456', gradient: empty } }) }).contrast).toBe('#123456');
  });

  it('reports image fills as unknowable contrast while painting the image and base colour', () => {
    const image = { src: '/i.png', repeat: false, widthPx: 0, heightPx: 0 };
    expect(backdrop({ box: box({ surface: { color: '#123456', image } }) })).toEqual({ paint: { color: '#123456', image }, contrast: null });
  });

  it('prefers an image over a gradient when both are present, as the painter does', () => {
    const gradient = { type: 'linear' as const, angleDeg: 90, stops: [{ color: '#224466', at: null }] };
    const image = { src: '/i.png', repeat: false, widthPx: 0, heightPx: 0 };
    expect(backdrop({ box: box({ surface: { color: '#123456', gradient, image } }) }).contrast).toBeNull();
  });

  it('falls back to poster background when there is no section or box', () => {
    expect(backdrop({})).toEqual({ contrast: '#f5f5f5' });
    expect(backdrop({ background: '#112233' })).toEqual({ base: '#112233', contrast: '#112233' });
  });
});

describe('edge scaling', () => {
  it('scales ordinary edges and clamps hairlines and huge borders', () => {
    expect(scaleEdges({ right: { width: 1, color: '#ffffff' } }, BODY_TEXT_PX / 16, 12).right).toEqual({ width: 1.875, color: '#ffffff' });
    expect(scaleEdges({ left: { width: 0.2, color: '#ffffff' }, top: { width: 99, color: '#000000' } }, BODY_TEXT_PX / 16, 12)).toEqual({ left: { width: 1, color: '#ffffff' }, top: { width: 12, color: '#000000' } });
  });

  it('keeps only the sides the box declares', () => {
    expect(scaleEdges({}, 2, 12)).toEqual({});
    expect(scaleEdges({ bottom: { width: 2, color: '#123456' } }, 2, 12)).toEqual({ bottom: { width: 4, color: '#123456' } });
  });
});

describe('action-box measurement fallbacks', () => {
  it('estimates a control height from vertical padding when neither height nor line-height is available', () => {
    const found = analyseActionBox(action({ box: box({ metrics: { paddingPx: { top: 6, right: 16, bottom: 6, left: 16 } } }), runs: [run('Go', { href: 'https://site.test/cart', style: style({ fontSizePx: 16, lineHeight: undefined }) })] }));
    expect(found).not.toBeNull();
    expect(analyseActionBox(action({ box: box({ metrics: { paddingPx: { top: 40, right: 20, bottom: 40, left: 20 } } }), runs: [run('Go', { href: 'https://site.test/cart', style: style({ fontSizePx: 16, lineHeight: undefined }) })] }))).toBeNull();
  });

  it('does not invent a height from meaningless vertical metrics or nonfinite heights', () => {
    expect(analyseActionBox(action({ box: box({ metrics: { heightPx: Number.POSITIVE_INFINITY } }), runs: [run('Go', { href: 'https://site.test/cart', style: style({ fontSizePx: 16, lineHeight: undefined }) })] }))).toBeNull();
    expect(analyseActionBox(action({ box: box({ metrics: { heightPx: Number.NaN, paddingPx: { top: 0, right: 10, bottom: 0, left: 10 } } }), runs: [run('Go', { href: 'https://site.test/cart', style: style({ fontSizePx: 16, lineHeight: undefined }) })] }))).not.toBeNull();
  });

  it('scales left and right padding independently', () => {
    const out = layout(action({ box: box({ metrics: { heightPx: 30, paddingPx: { top: 0, right: 20, bottom: 0, left: 8 } } }) }))!;
    expect(out.padLeft).toBeCloseTo(Math.max(26 * 0.48, 8 * BODY_TEXT_PX / 16));
    expect(out.padRight).toBeCloseTo(20 * BODY_TEXT_PX / 16);
    expect(out.textX - out.x).toBeCloseTo(out.padLeft);
    expect(out.width - out.textWidth - out.padLeft).toBeCloseTo(out.padRight);
  });

  it('ignores an empty run when measuring the widest control font', () => {
    const out = layout(action({ runs: [run('', {}), run('View Your Cart', { href: 'https://site.test/shopping_cart', style: style({ fontSizePx: 14, lineHeight: 2.14, color: '#ffffff' }) })] }))!;
    expect(Number.isFinite(out.height)).toBe(true);
    expect(out.lines.length).toBeGreaterThan(0);
  });
});

describe('action-box measurement defaults', () => {
  it('falls back to body size for runs that report no font size, and to one pixel for negative ones', () => {
    expect(analyseActionBox(action({ runs: [run('Go', { href: 'https://site.test/cart', style: style({ fontSizePx: 0, lineHeight: 2.1 }) })] }))).not.toBeNull();
    expect(layout(action({ runs: [run('Go', { href: 'https://site.test/cart', style: style({ fontSizePx: -3, lineHeight: 2.1 }) })] }))).not.toBeNull();
    expect(layout(action({ runs: [run('Go', { href: 'https://site.test/cart', style: style({ fontSizePx: 0, lineHeight: 2.1 }) })] }))).not.toBeNull();
  });
});

describe('action-box height validity', () => {
  it('falls back to line-height when CSS gives a zero, negative, or nonfinite height', () => {
    for (const heightPx of [0, -8, Number.POSITIVE_INFINITY, Number.NaN]) {
      const found = analyseActionBox(action({ box: box({ metrics: { heightPx, paddingPx: { top: 0, right: 15, bottom: 0, left: 15 } } }), runs: [run('Go', { href: 'https://site.test/cart', style: style({ fontSizePx: 16, lineHeight: 1.8 }) })] }));
      expect(found).not.toBeNull();
    }
  });
});

describe('section backdrop resolution', () => {
  it('separates a wide section behind a filled control from the control itself', () => {
    const resolved = resolveBackdrop({ background: '#0062c7', box: box({ backdrop: { color: '#000000', wide: true } }) }, '#f5f5f5');
    expect(resolved).toMatchObject({ contrast: '#0062c7', paint: { color: '#0062c7' }, outer: '#000000' });
  });

  it('does not duplicate a backdrop that is already the box surface, or a non-wide one it cannot place honestly', () => {
    expect(resolveBackdrop({ box: box({ backdrop: { color: '#0062c7', wide: true } }) }, '#f5f5f5')).not.toHaveProperty('outer');
    expect(resolveBackdrop({ box: box({ backdrop: { color: '#000000', wide: false } }) }, '#f5f5f5')).not.toHaveProperty('outer');
  });

  it('keeps the outer section available for edge-only boxes that reveal it', () => {
    const edge = box({ filled: false, surface: { color: '#000000' }, edges: { right: { width: 1, color: '#ffffff' } }, backdrop: { color: '#000000', wide: true } });
    expect(resolveBackdrop({ background: '#000000', box: edge }, '#f5f5f5')).toMatchObject({ base: '#000000', contrast: '#000000' });
    expect(resolveBackdrop({ background: '#000000', box: edge }, '#f5f5f5')).not.toHaveProperty('outer');
  });

  it('separates a wide section behind a gradient or image control too', () => {
    const gradient = { type: 'linear' as const, angleDeg: 90, stops: [{ color: '#ff0000', at: null }, { color: '#0000ff', at: null }] };
    const image = { src: '/i.png', repeat: false, widthPx: 0, heightPx: 0 };
    expect(resolveBackdrop({ box: box({ surface: { color: '#0062c7', gradient }, backdrop: { color: '#000000', wide: true } }) }, '#f5f5f5')).toMatchObject({ outer: '#000000', contrast: '#0000ff' });
    expect(resolveBackdrop({ box: box({ surface: { color: '#0062c7', image }, backdrop: { color: '#000000', wide: true } }) }, '#f5f5f5')).toMatchObject({ outer: '#000000', contrast: null });
  });
});

describe('control-provenance blocks', () => {
  it('accepts left and right aligned button elements while ordinary left-aligned card copy remains ineligible', () => {
    expect(analyseActionBox(action({ align: 'left', control: 'anchor' }))).not.toBeNull();
    expect(analyseActionBox(action({ align: 'right', control: 'element' }))).not.toBeNull();
    expect(analyseActionBox(action({ align: 'left' }))).toBeNull();
    expect(analyseActionBox(action({ align: 'right' }))).toBeNull();
  });

  it('positions left and right controls at the edges of the text column with matching inside alignment', () => {
    const left = layout(action({ align: 'left', control: 'anchor' }))!;
    const right = layout(action({ align: 'right', control: 'element' }))!;
    expect(left.x).toBe(54);
    expect(right.x + right.width).toBe(54 + 972);
    expect(left.lines[0].fragments[0].x).toBe(0);
    expect(right.lines[0].fragments[0].x).toBeGreaterThan(0);
  });
});
