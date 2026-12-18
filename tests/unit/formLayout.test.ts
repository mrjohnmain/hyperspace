import { describe, expect, it } from 'vitest';
import { hitTestFormPage, paginate, type DrawItem, type FormControlItem, type PosterPage } from '../../src/layout/poster';
import { BODY_TEXT_PX, POSTER_MAX_H_M, POSTER_PADDING_PX, PX_PER_M } from '../../src/layout/scale';
import { paintPoster, type PaintContext } from '../../src/scene/painter';
import { contrast } from '../../src/site/color';
import type { Block, FormBlock, FormControl } from '../../src/site/model';
import { measure, palette, recordingContext } from './helpers';

const textControl = (overrides: Partial<FormControl> = {}): FormControl => ({
  id: 'text',
  tag: 'input',
  type: 'text',
  label: 'Name',
  value: '',
  disabled: false,
  readOnly: false,
  required: false,
  visible: true,
  ...overrides,
});

const formBlock = (overrides: Partial<FormBlock> = {}): FormBlock => ({
  kind: 'form',
  id: 'form',
  label: 'Contact us',
  action: 'https://user:pass@example.test:8443/private/path?token=secret#frag',
  method: 'post',
  enctype: 'application/x-www-form-urlencoded',
  noValidate: false,
  fieldsets: [],
  controls: [textControl()],
  ...overrides,
});

const pagesOf = (block: FormBlock): PosterPage[] => paginate([block], palette, 16, measure);
const itemsOf = <T extends DrawItem['type']>(page: PosterPage, type: T) => page.items.filter((item): item is Extract<DrawItem, { type: T }> => item.type === type);
describe('form poster layout', () => {
  it('flows a labelled form into a poster and exposes safe action details', () => {
    const [page] = pagesOf(formBlock({ label: 'A much longer form heading that must still be presented as a readable label' }));
    expect(page.firstHeading).toBe('A much longer form heading that must still be presented as a readable label');
    const heading = itemsOf(page, 'form-heading')[0];
    expect(heading.text).toBe('A much longer form heading that must still be presented as a readable label');
    expect(heading.lines.length).toBeGreaterThan(0);
    const action = itemsOf(page, 'form-action')[0];
    expect(action.text).toContain('POST');
    expect(action.text).toContain('example.test:8443/private/path');
    expect(action.text).not.toMatch(/user|pass|token|secret|frag/);
    expect(itemsOf(page, 'form-status')).toHaveLength(1);
  });

  it('renders visible labels, required markers separately, values, placeholders, textarea sizing, and unavailable controls', () => {
    const block = formBlock({
      controls: [
        textControl({ id: 'req', label: 'Email', required: true, value: 'person@example.test', type: 'email', maxLength: 120, placeholder: 'you@example.test' }),
        textControl({ id: 'pw', label: 'Secret', type: 'password', value: 'hunter2', required: true }),
        textControl({ id: 'file', label: 'Résumé', type: 'file', value: '/home/person/private.pdf' }),
        { ...textControl({ id: 'bio', tag: 'textarea', type: 'textarea', label: 'Bio', rows: 20 }), rows: 20 },
      ],
    });
    const [page] = pagesOf(block);
    const controls = itemsOf(page, 'form-control');
    const req = controls.find((c) => c.controlId === 'req')!;
    expect(req.label).toBe('Email');
    expect(req.lines.map((l) => l.text).join(' ')).not.toContain('*');
    expect(req.requiredMarker).toBeDefined();
    expect(req.hintLines.map((l) => l.text).join(' ')).toContain('Max 120');
    const pw = controls.find((c) => c.controlId === 'pw')!;
    const file = controls.find((c) => c.controlId === 'file')!;
    expect(pw.kind).toBe('unsupported');
    expect(file.kind).toBe('unsupported');
    expect(pw.note).toMatch(/Password/);
    expect(file.note).toMatch(/File/);
    expect(JSON.stringify(page.items)).not.toContain('hunter2');
    expect(JSON.stringify(page.items)).not.toContain('private.pdf');
    const bio = controls.find((c) => c.controlId === 'bio')!;
    const rowsOne = itemsOf(pagesOf(formBlock({ controls: [{ ...textControl({ id: 'bio', tag: 'textarea', type: 'textarea', label: 'Bio' }), rows: 1 }] }))[0], 'form-control')[0];
    const rowsTwo = itemsOf(pagesOf(formBlock({ controls: [{ ...textControl({ id: 'bio', tag: 'textarea', type: 'textarea', label: 'Bio' }), rows: 2 }] }))[0], 'form-control')[0];
    const rowsSix = itemsOf(pagesOf(formBlock({ controls: [{ ...textControl({ id: 'bio', tag: 'textarea', type: 'textarea', label: 'Bio' }), rows: 6 }] }))[0], 'form-control')[0];
    expect(bio.box!.height).toBe(rowsSix.box!.height);
    expect(rowsOne.box!.height).toBe(rowsTwo.box!.height);
    expect(rowsTwo.box!.height).toBeLessThan(rowsSix.box!.height);
    expect(JSON.stringify(page.items)).not.toContain('you@example.test'); // placeholder is painted, not laid out as text
  });

  it('places fieldset headings, indents controls, and disables through fieldsets', () => {
    const block = formBlock({
      fieldsets: [{ id: 'fs', legend: 'Delivery details', disabled: true }],
      controls: [textControl({ id: 'street', fieldset: 'fs', label: 'Street' })],
    });
    const [page] = pagesOf(block);
    const group = itemsOf(page, 'form-group')[0];
    expect(group.legend).toBe('Delivery details');
    expect(group.disabled).toBe(true);
    expect(group.text).toBe('Delivery details');
    expect(group.stateLabel).toBe('Disabled');
    const control = itemsOf(page, 'form-control')[0];
    expect(control.x).toBeGreaterThan(group.x);
    const spot = page.formHotspots![0];
    expect(hitTestFormPage(page, spot.x + 1, spot.y + 1)).toBeNull();
  });

  it('renders hidden controls as one count line without names or values', () => {
    const block = formBlock({
      controls: [
        textControl({ id: 'h1', type: 'hidden', visible: false, name: 'csrf', value: 'super-secret-token' }),
        textControl({ id: 'h2', type: 'hidden', visible: false, name: 'prefs', value: 'private-preference' }),
        textControl({ id: 'shown', label: 'Shown' }),
      ],
    });
    const [page] = pagesOf(block);
    const notes = itemsOf(page, 'form-note').filter((note) => note.noteKind === 'hidden');
    expect(notes).toHaveLength(1);
    expect(notes[0].text).toContain('2 hidden fields retained');
    expect(JSON.stringify(page.items)).not.toContain('super-secret-token');
    expect(JSON.stringify(page.items)).not.toContain('private-preference');
    expect(JSON.stringify(page.items)).not.toContain('csrf');
    expect(JSON.stringify(page.items)).not.toContain('prefs');
    expect(page.formHotspots?.map((h) => h.controlId)).toEqual(['shown']);
  });

  it('keeps form groups and control rows atomic across poster breaks with continued headings', () => {
    const controls = Array.from({ length: 42 }, (_, i) => textControl({ id: `c${i}`, label: `Field number ${i + 1}` }));
    const form = formBlock({ controls });
    const after: Block = { kind: 'paragraph', runs: [{ text: 'After the form.', style: { color: palette.text, fontFamily: 'serif', fontSizePx: 16, fontWeight: 400, italic: false } }], align: 'left' };
    const pages = paginate([form, after], palette, 16, measure) as PosterPage[];
    expect(pages.length).toBeGreaterThan(1);
    const seen = new Map<string, number>();
    for (const page of pages) {
      expect(page.pxHeight).toBeLessThanOrEqual(Math.ceil(POSTER_MAX_H_M * PX_PER_M));
      for (const item of itemsOf(page, 'form-control')) {
        expect(item.y).toBeGreaterThanOrEqual(POSTER_PADDING_PX - 8); // panel overhang may inset slightly
        expect(item.y + item.height).toBeLessThanOrEqual(page.pxHeight);
        seen.set(item.controlId, (seen.get(item.controlId) ?? 0) + 1);
      }
    }
    expect([...seen.keys()].sort()).toEqual(controls.map((c) => c.id).sort());
    expect([...seen.values()].every((n) => n === 1)).toBe(true);
    const continuationPages = pages.filter((page) => itemsOf(page, 'form-control').length > 0).slice(1);
    expect(continuationPages.length).toBeGreaterThan(0);
    for (const page of continuationPages) {
      expect(itemsOf(page, 'form-heading')[0]?.text).toContain('(continued)');
      expect(page.firstHeading).toBe('Contact us');
    }
    const statusPages = pages.filter((page) => itemsOf(page, 'form-status').length > 0);
    expect(statusPages).toHaveLength(1);
    const last = controls[controls.length - 1].id;
    expect(itemsOf(statusPages[0], 'form-control').some((item) => item.controlId === last)).toBe(true);
    const all = JSON.stringify(pages);
    expect(all).toContain('After the form.');
  });
});

const selectControl = (overrides: Partial<FormControl> = {}): FormControl => {
  const options = overrides.options ?? [
    { value: 'a', label: 'Apple', selected: true, disabled: false },
    { value: 'b', label: 'Banana', selected: false, disabled: false },
  ];
  const selected = options.find((option) => option.selected) ?? options[0];
  return textControl({
    id: 'select',
    tag: 'select',
    type: 'select-one',
    label: 'Choice',
    value: selected?.value ?? '',
    options,
    ...overrides,
  });
};

describe('form interaction hit areas', () => {
  it('emits a hotspot for every visible control, each rendered select option, and each button intent', () => {
    const block = formBlock({
      controls: [
        textControl({ id: 'name', label: 'Name' }),
        textControl({ id: 'check', type: 'checkbox', tag: 'input', label: 'Subscribe', checked: true, value: 'yes' }),
        textControl({ id: 'radio', type: 'radio', tag: 'input', label: 'Private', checked: false, value: 'private' }),
        selectControl({ id: 'sel', label: 'Fruit', options: [
          { value: 'a', label: 'Apple', selected: true, disabled: false },
          { value: 'b', label: 'Banana', selected: false, disabled: false },
          { value: 'c', label: 'Cherry', selected: false, disabled: false },
        ] }),
        { ...textControl({ id: 'submit', tag: 'button', type: 'button', label: 'Send' }), buttonType: 'submit' as const },
        { ...textControl({ id: 'reset', tag: 'button', type: 'button', label: 'Clear' }), buttonType: 'reset' as const },
      ],
    });
    const [page] = pagesOf(block);
    for (const id of ['name', 'check', 'radio', 'submit', 'reset']) {
      const spot = page.formHotspots!.find((s) => s.controlId === id)!;
      expect(spot, id).toBeDefined();
      expect(hitTestFormPage(page, spot.x + spot.width / 2, spot.y + spot.height / 2)?.controlId).toBe(id);
    }
    expect(page.formHotspots!.find((s) => s.controlId === 'submit')!.kind).toBe('button');
    expect(page.formHotspots!.find((s) => s.controlId === 'reset')!.kind).toBe('reset');
    const optionSpots = page.formHotspots!.filter((s) => s.controlId === 'sel');
    expect(optionSpots.map((s) => s.optionIndex)).toEqual([0, 1, 2]);
    for (const spot of optionSpots) {
      expect(hitTestFormPage(page, spot.x + 3, spot.y + 3)).toMatchObject({ kind: 'option', optionIndex: spot.optionIndex, controlId: 'sel' });
    }
  });

  it('uses a cycle hotspot for a long single select and a summary hotspot for a long multiple select, with option hits only for rendered options', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ value: `v${i}`, label: `Option ${i}`, selected: i === 4, disabled: false }));
    const single = pagesOf(formBlock({ controls: [selectControl({ id: 'single', options: many })] }))[0];
    const singleItem = itemsOf(single, 'form-control')[0];
    expect(singleItem.selectMode).toBe('cycle');
    expect(singleItem.options).toBeUndefined();
    expect(singleItem.hintLines.map((l) => l.text).join(' ')).toContain('Activate to cycle choices');
    const singleSpots = single.formHotspots!.filter((s) => s.controlId === 'single');
    expect(singleSpots.map((s) => [s.kind, s.optionIndex])).toEqual([['select', undefined]]);
    expect(hitTestFormPage(single, singleSpots[0].x + 2, singleSpots[0].y + 2)?.kind).toBe('select');
    const multiple = pagesOf(formBlock({ controls: [selectControl({ id: 'multi', type: 'select-multiple', multiple: true, options: many })] }))[0];
    const multiItem = itemsOf(multiple, 'form-control')[0];
    expect(multiItem.selectMode).toBe('summary');
    expect(multiItem.options).toBeUndefined();
    expect(multiItem.hintLines.map((l) => l.text).join(' ')).toContain('12 choices');
    expect(multiple.formHotspots!.filter((s) => s.controlId === 'multi').map((s) => s.kind)).toEqual(['select']);
    const ten = many.slice(0, 10);
    const multiList = pagesOf(formBlock({ controls: [selectControl({ id: 'multiList', type: 'select-multiple', multiple: true, options: ten })] }))[0];
    expect(itemsOf(multiList, 'form-control')[0].selectMode).toBe('list');
    expect(multiList.formHotspots!.filter((s) => s.controlId === 'multiList')).toHaveLength(10);
  });

  it('keeps disabled, read-only, unsupported, and disabled-option controls out of hit testing while allowing runtime enablement', () => {
    const block = formBlock({
      controls: [
        textControl({ id: 'disabled', disabled: true }),
        textControl({ id: 'readonly', readOnly: true }),
        textControl({ id: 'pw', type: 'password' }),
        selectControl({ id: 'sel', options: [
          { value: 'a', label: 'Apple', selected: true, disabled: false },
          { value: 'b', label: 'Banana', selected: false, disabled: true },
        ] }),
      ],
    });
    const [page] = pagesOf(block);
    for (const id of ['disabled', 'readonly', 'pw']) {
      const spot = page.formHotspots!.find((s) => s.controlId === id);
      if (spot) expect(hitTestFormPage(page, spot.x + 2, spot.y + 2)).toBeNull();
    }
    const optionB = page.formHotspots!.find((s) => s.controlId === 'sel' && s.optionIndex === 1)!;
    expect(hitTestFormPage(page, optionB.x + 2, optionB.y + 2)).toBeNull();
    const optionA = page.formHotspots!.find((s) => s.controlId === 'sel' && s.optionIndex === 0)!;
    expect(hitTestFormPage(page, optionA.x + 2, optionA.y + 2)?.optionIndex).toBe(0);
    block.runtime = { controls: { disabled: { value: 'x', checked: false, disabled: false, customValidity: '' } }, errors: {}, status: 'idle' };
    const enabled = page.formHotspots!.find((s) => s.controlId === 'disabled')!;
    expect(hitTestFormPage(page, enabled.x + 2, enabled.y + 2)?.controlId).toBe('disabled');
    block.runtime.controls.disabled.disabled = true;
    expect(hitTestFormPage(page, enabled.x + 2, enabled.y + 2)).toBeNull();
  });
});

describe('form runtime painting', () => {
  const paintCalls = (page: PosterPage) => {
    const ctx = recordingContext();
    paintPoster(ctx as unknown as PaintContext, page, () => null);
    return ctx.calls;
  };
  const fillTexts = (calls: ReturnType<typeof paintCalls>) => calls.filter((c) => c.op === 'fillText').map((c) => String(c.args[0]));

  it('repaints values, checks, selection, focus, and errors from runtime without relayout or geometry changes', () => {
    const block = formBlock({
      controls: [
        textControl({ id: 'name', label: 'Name', value: 'Default', placeholder: 'Placeholder' }),
        textControl({ id: 'check', type: 'checkbox', label: 'Subscribe', checked: false, value: 'yes' }),
        selectControl({ id: 'sel', options: [
          { value: 'a', label: 'Apple', selected: true, disabled: false },
          { value: 'b', label: 'Banana', selected: false, disabled: false },
        ] }),
      ],
    });
    const [page] = pagesOf(block);
    const before = JSON.stringify(page.items);
    expect(fillTexts(paintCalls(page)).join(' ')).toContain('Default');
    block.runtime = {
      controls: {
        name: { value: 'A runtime value that is much longer than the box can comfortably contain', checked: false, disabled: false, customValidity: '' },
        check: { value: 'yes', checked: true, disabled: false, customValidity: '' },
        sel: { value: 'b', checked: false, disabled: false, customValidity: '' },
      },
      errors: { name: 'Name is required' },
      focus: 'name',
      caret: 7,
      status: 'validation',
      message: 'Check the form',
    };
    expect(JSON.stringify(page.items)).toBe(before); // painting never relayouts
    const painted = fillTexts(paintCalls(page)).join(' ');
    expect(painted).toContain('Check the form');
    expect(painted).not.toContain('Default');
    expect(painted).toContain('Apple'); // options remain visible; selection is painted from runtime
    expect(JSON.stringify(page.items)).toBe(before);
  });

  it('shows placeholder when empty, a caret when focused, and clips or shrinks a long runtime value within its box', () => {
    const block = formBlock({ controls: [textControl({ id: 'name', label: 'Name', value: 'short', placeholder: 'Your name' })] });
    const [page] = pagesOf(block);
    const before = JSON.stringify(page.items);
    block.runtime = { controls: { name: { value: '', checked: false, disabled: false, customValidity: '' } }, errors: {}, focus: 'name', caret: 0, status: 'idle' };
    expect(fillTexts(paintCalls(page)).join(' ')).toContain('Your name');
    block.runtime.controls.name.value = 'x'.repeat(600);
    block.runtime.caret = 600;
    const calls = paintCalls(page);
    const item = itemsOf(page, 'form-control')[0];
    const box = item.box!;
    const texts = calls.filter((c) => c.op === 'fillText');
    const valueCall = texts.find((c) => String(c.args[0]).includes('x'));
    expect(valueCall).toBeDefined();
    expect(String(valueCall!.args[0]).length).toBeLessThan(600);
    const fontSize = parseFloat(/([\d.]+)px/.exec(String(valueCall!.font))?.[1] ?? '0');
    expect(measure(String(valueCall!.args[0]), `400 ${fontSize}px serif`)).toBeLessThanOrEqual(box.width + 1);
    expect(JSON.stringify(page.items)).toBe(before);
    const caretRects = calls.filter((c) => c.op === 'fillRect' && Number(c.args[2]) === 3);
    expect(caretRects.length).toBeGreaterThan(0);
  });

  it('paints textarea runtime values and focused carets from current state without relayout', () => {
    const block = formBlock({ controls: [{ ...textControl({ id: 'bio', tag: 'textarea', type: 'textarea', label: 'Bio', value: 'default bio' }), rows: 3 }] });
    const [page] = pagesOf(block);
    const before = JSON.stringify(page.items);
    block.runtime = { controls: { bio: { value: 'first runtime line\nsecond runtime line', checked: false, disabled: false, customValidity: '' } }, errors: {}, focus: 'bio', caret: 25, status: 'idle' };
    const texts = fillTexts(paintCalls(page)).join(' ');
    expect(texts).toContain('first runtime line');
    expect(texts).toContain('second runtime line');
    expect(texts).not.toContain('default bio');
    expect(JSON.stringify(page.items)).toBe(before);
  });

  it('paints checked state from runtime and never leaks password or hidden values, even in runtime', () => {
    const block = formBlock({
      controls: [
        textControl({ id: 'pw', type: 'password', label: 'Password', value: 'server-secret' }),
        textControl({ id: 'hidden', type: 'hidden', visible: false, value: 'hidden-secret' }),
        textControl({ id: 'check', type: 'checkbox', label: 'Subscribe', checked: false, value: 'yes' }),
      ],
    });
    const [page] = pagesOf(block);
    block.runtime = { controls: { pw: { value: 'runtime-secret', checked: false, disabled: false, customValidity: '' }, hidden: { value: 'runtime-hidden-secret', checked: false, disabled: false, customValidity: '' }, check: { value: 'yes', checked: true, disabled: false, customValidity: '' } }, errors: {}, status: 'idle' };
    const texts = fillTexts(paintCalls(page)).join(' ');
    expect(texts).not.toContain('server-secret');
    expect(texts).not.toContain('runtime-secret');
    expect(texts).not.toContain('hidden-secret');
    expect(texts).not.toContain('runtime-hidden-secret');
  });
});

describe('form status and state painting', () => {
  const paintCalls = (page: PosterPage) => {
    const ctx = recordingContext();
    paintPoster(ctx as unknown as PaintContext, page, () => null);
    return ctx.calls;
  };
  const fillTexts = (calls: ReturnType<typeof paintCalls>) => calls.filter((c) => c.op === 'fillText').map((c) => ({ text: String(c.args[0]), color: c.fillStyle }));

  it('shows first validation error when no message is set, then success, in a fixed-height area', () => {
    const block = formBlock({ controls: [textControl({ id: 'name', label: 'Name' }), textControl({ id: 'email', label: 'Email' })] });
    const [page] = pagesOf(block);
    const status = itemsOf(page, 'form-status')[0];
    expect(status.height).toBeGreaterThan(BODY_TEXT_PX);
    const geometryBefore = JSON.stringify(status);
    block.runtime = { controls: {}, errors: { email: 'Email is invalid', name: 'Name is required' }, status: 'validation' };
    expect(fillTexts(paintCalls(page)).map((c) => c.text).join(' ')).toContain('Name is required');
    expect(fillTexts(paintCalls(page)).map((c) => c.text).join(' ')).not.toContain('Check the form');
    expect(JSON.stringify(itemsOf(page, 'form-status')[0])).toBe(geometryBefore);
    block.runtime = { controls: {}, errors: {}, status: 'success', message: 'Thanks, your message was sent.' };
    expect(fillTexts(paintCalls(page)).map((c) => c.text).join(' ')).toContain('Thanks, your message was sent.');
    expect(JSON.stringify(itemsOf(page, 'form-status')[0])).toBe(geometryBefore);
    block.runtime = { controls: {}, errors: { name: 'Name is required' }, status: 'error', message: 'The server refused it.' };
    expect(fillTexts(paintCalls(page)).map((c) => c.text).join(' ')).toContain('The server refused it.');
  });

  it('paints checked controls and options differently from unchecked state without touching geometry', () => {
    const block = formBlock({
      controls: [
        textControl({ id: 'check', type: 'checkbox', label: 'Subscribe', checked: false, value: 'yes' }),
        selectControl({ id: 'sel', options: [
          { value: 'a', label: 'Apple', selected: true, disabled: false },
          { value: 'b', label: 'Banana', selected: false, disabled: false },
        ] }),
      ],
    });
    const [page] = pagesOf(block);
    const before = JSON.stringify(page.items);
    const unchecked = paintCalls(page).map((c) => `${c.op}:${c.fillStyle ?? ''}:${c.args.map(String).join(',')}`).join('|');
    block.runtime = { controls: { check: { value: 'yes', checked: true, disabled: false, customValidity: '' }, sel: { value: 'b', checked: false, disabled: false, customValidity: '' } }, errors: {}, status: 'idle' };
    const checked = paintCalls(page).map((c) => `${c.op}:${c.fillStyle ?? ''}:${c.args.map(String).join(',')}`).join('|');
    expect(checked).not.toBe(unchecked);
    expect(JSON.stringify(page.items)).toBe(before);
  });

  it('labels disabled and read-only controls in paint output and dims them', () => {
    const block = formBlock({ controls: [textControl({ id: 'dis', label: 'Locked', disabled: true }), textControl({ id: 'ro', label: 'Fixed', readOnly: true })] });
    const [page] = pagesOf(block);
    const texts = fillTexts(paintCalls(page)).map((c) => c.text).join(' ');
    expect(texts).toContain('Disabled');
    expect(texts).toContain('Read only');
  });

  it('keeps every text-bearing paint color readable against the panel or field', () => {
    const block = formBlock({ controls: [textControl({ id: 'name', label: 'Name', required: true })] });
    const [page] = pagesOf(block);
    const item = itemsOf(page, 'form-control')[0];
    const chrome = item.chrome;
    for (const color of [chrome.colors.heading, chrome.colors.label, chrome.colors.hint, chrome.colors.group]) {
      expect(contrast(color, chrome.colors.panel)).toBeGreaterThanOrEqual(3.2);
    }
    expect(contrast(chrome.colors.fieldText, chrome.colors.field)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(chrome.colors.accentText, chrome.colors.accentFill)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(chrome.colors.secondaryText, chrome.colors.secondaryFill)).toBeGreaterThanOrEqual(4.0);
    expect(contrast(chrome.colors.error, chrome.colors.field)).toBeGreaterThanOrEqual(3.5);
  });
});

describe('form placement in the reading flow', () => {
  it('moves a short form intact to the next poster rather than splitting it, but lets long forms break', () => {
    const measureLocal = measure;
    const longText = Array.from({ length: 90 }, (_, i) => `word${i}`).join(' ');
    const filler: Block = { kind: 'paragraph', runs: [{ text: longText, style: { color: palette.text, fontFamily: 'serif', fontSizePx: 16, fontWeight: 400, italic: false } }], align: 'left' };
    const shortForm = formBlock({ id: 'short', label: 'Short form', controls: [textControl({ id: 'a', label: 'A' }), textControl({ id: 'b', label: 'B' }), textControl({ id: 'c', label: 'C' })] });
    const pages = paginate([filler, shortForm], palette, 16, measureLocal);
    const formPages = pages.filter((page) => page.forms?.some((f) => f.id === 'short'));
    expect(formPages).toHaveLength(1);
    expect(itemsOf(formPages[0], 'form-control').map((item) => item.controlId)).toEqual(['a', 'b', 'c']);
    expect(itemsOf(formPages[0], 'form-status')).toHaveLength(1);
    const longForm = formBlock({ id: 'long', label: 'Long form', controls: Array.from({ length: 36 }, (_, i) => textControl({ id: `l${i}`, label: `Long field ${i}` })) });
    const longPages = paginate([longForm], palette, 16, measureLocal);
    expect(longPages.length).toBeGreaterThan(1);
    expect(longPages.flatMap((page) => itemsOf(page, 'form-control').map((item) => item.controlId))).toEqual(Array.from({ length: 36 }, (_, i) => `l${i}`));
  });

  it('keeps paragraphs before and after a form in the same reading order', () => {
    const before: Block = { kind: 'paragraph', runs: [{ text: 'Before words.', style: { color: palette.text, fontFamily: 'serif', fontSizePx: 16, fontWeight: 400, italic: false } }], align: 'left' };
    const after: Block = { kind: 'paragraph', runs: [{ text: 'After words.', style: { color: palette.text, fontFamily: 'serif', fontSizePx: 16, fontWeight: 400, italic: false } }], align: 'left' };
    const form = formBlock({ id: 'flow', label: 'Flow form', controls: [textControl({ id: 'name', label: 'Name' })] });
    const pages = paginate([before, form, after], palette, 16, measure);
    const combined = pages.flatMap((page) => [...itemsOf(page, 'form-heading').map((item) => ({ page: pages.indexOf(page), y: item.y, text: item.text })), ...page.items.filter((item) => item.type === 'text').map((item) => ({ page: pages.indexOf(page), y: item.y, text: item.text }))]);
    const beforeAt = combined.find((entry) => entry.text.includes('Before'))!;
    const formAt = combined.find((entry) => entry.text.includes('Flow form'))!;
    const afterAt = combined.find((entry) => entry.text.includes('After'))!;
    expect([beforeAt.page, beforeAt.y].join(':') < [formAt.page, formAt.y].join(':') || beforeAt.page === formAt.page && beforeAt.y < formAt.y).toBe(true);
    expect(formAt.page < afterAt.page || formAt.page === afterAt.page && formAt.y < afterAt.y).toBe(true);
  });
});

describe('form poster merge invariants', () => {
  it('shifts form hit areas and merges form references when thin posters fold together', async () => {
    const { foldThinPages } = await import('../../src/layout/poster');
    const form = formBlock({ id: 'fold', label: 'Fold form', controls: [textControl({ id: 'name', label: 'Name' })] });
    const first: PosterPage = { widthM: 1.8, heightM: 0.4, pxWidth: 1080, pxHeight: 240, background: palette.surface, items: [], hotspots: [] };
    const second: PosterPage = { widthM: 1.8, heightM: 0.9, pxWidth: 1080, pxHeight: 540, background: palette.surface, items: [{ type: 'form-control', x: 54, y: 80, width: 972, height: 90, formId: 'fold', chrome: itemsOf(pagesOf(form)[0], 'form-control')[0].chrome, controlId: 'name', kind: 'text', label: 'Name', lines: [], hintLines: [], stateFont: '16px serif', stateColor: '#fff', stateDisabledColor: '#888', box: { x: 0, y: 10, width: 972, height: 50 } }], hotspots: [], formHotspots: [{ x: 54, y: 90, width: 972, height: 50, formId: 'fold', controlId: 'name', kind: 'text', label: 'Name' }], forms: [form] };
    const [joined] = foldThinPages([first, second]);
    expect(joined).toBeDefined();
    expect(joined.formHotspots![0].y).toBeGreaterThan(second.formHotspots![0].y);
    expect(joined.formHotspots![0]).toMatchObject({ formId: 'fold', controlId: 'name', kind: 'text' });
    expect(joined.forms?.map((f) => f.id)).toEqual(['fold']);
    const joinedItem = joined.items.find((item) => item.type === 'form-control') as FormControlItem;
    expect(joinedItem.y).toBe(second.items[0].y + (240 - POSTER_PADDING_PX * 2 + BODY_TEXT_PX));
  });
});

describe('form painter coverage', () => {
  const paintCalls = (page: PosterPage) => {
    const ctx = recordingContext();
    paintPoster(ctx as unknown as PaintContext, page, () => null);
    return ctx.calls;
  };
  const fillTexts = (calls: ReturnType<typeof paintCalls>) => calls.filter((c) => c.op === 'fillText').map((c) => String(c.args[0]));

  it('paints every control family, large summaries, disabled states, and validation borders without throwing', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ value: `v${i}`, label: `Option ${i}`, selected: i === 2 || i === 5, disabled: false }));
    const block = formBlock({
      unsupported: ['This form’s address can’t be used.'],
      fieldsets: [{ id: 'fs', legend: 'Everything', disabled: false }],
      controls: [
        textControl({ id: 'text', label: 'Name', placeholder: 'Your name', required: true, fieldset: 'fs', minLength: 2, maxLength: 40, pattern: '[A-Za-z]+' }),
        { ...textControl({ id: 'area', tag: 'textarea', type: 'textarea', label: 'Bio', fieldset: 'fs' }), rows: 4 },
        textControl({ id: 'check', type: 'checkbox', label: 'Subscribe', checked: true, fieldset: 'fs' }),
        textControl({ id: 'radio', type: 'radio', label: 'Private', checked: false, fieldset: 'fs' }),
        selectControl({ id: 'small', label: 'Small', options: many.slice(0, 4), fieldset: 'fs' }),
        selectControl({ id: 'large', label: 'Large', options: many, fieldset: 'fs' }),
        selectControl({ id: 'multi', type: 'select-multiple', multiple: true, label: 'Multi', options: many, value: 'v2', fieldset: 'fs' }),
        { ...textControl({ id: 'send', tag: 'button', type: 'button', label: 'Send it', fieldset: 'fs' }), buttonType: 'submit' as const, detail: 'Sends the form' },
        { ...textControl({ id: 'clear', tag: 'button', type: 'button', label: 'Clear', fieldset: 'fs' }), buttonType: 'reset' as const },
        textControl({ id: 'pw', type: 'password', label: 'Password', value: 'nope', fieldset: 'fs' }),
        textControl({ id: 'file', type: 'file', label: 'File', value: 'nope', fieldset: 'fs' }),
        textControl({ id: 'plain', type: 'button', label: 'Do it', fieldset: 'fs', buttonType: 'button' }),
      ],
    });
    const pages = pagesOf(block);
    block.runtime = {
      controls: Object.fromEntries(block.controls.map((control) => [control.id, { value: control.id === 'multi' ? ['v2', 'v5', 'v7'] : control.value, checked: control.id === 'check', disabled: control.id === 'plain', customValidity: control.id === 'text' ? 'Pattern mismatch' : '' }])),
      errors: { text: 'Name is invalid' },
      focus: 'area',
      caret: 8,
      status: 'validation',
      message: 'Please review the form',
    };
    const calls = pages.flatMap((page) => paintCalls(page));
    const text = fillTexts(calls).join(' ');
    expect(text).toContain('Name');
    expect(text).toContain('Bio');
    expect(text).toContain('Option 0');
    expect(text).toContain('Option 1');
    expect(text).toContain('Send it');
    expect(text).toContain('Clear');
    expect(text).toContain('Do it');
    expect(text).toContain('Disabled');
    expect(text).toContain('Please review the form');
    expect(text).not.toContain('nope');
    expect(text).toContain('Password fields aren’t supported in this Alpha.');
    expect(text).toContain('File uploads aren’t supported in this Alpha.');
    expect(text).toContain('This form’s address can’t be used.');
    expect(calls.filter((call) => call.op === 'roundRect').length).toBeGreaterThan(10);
  });

  it('paints an empty form and a large single select with no choices selected sensibly', () => {
    const empty = pagesOf(formBlock({ controls: [] }))[0];
    expect(fillTexts(paintCalls(empty)).join(' ')).toContain('This form has no visible fields.');
    const noSelected = selectControl({ id: 'sel', options: Array.from({ length: 9 }, (_, i) => ({ value: `v${i}`, label: `Option ${i}`, selected: false, disabled: false })) });
    const page = pagesOf(formBlock({ controls: [noSelected] }))[0];
    expect(fillTexts(paintCalls(page)).join(' ')).toContain('Option 0'); // browser-style first option fallback
  });
});

describe('form edge cases', () => {
  it('keeps the continued marker in repeated headings even for very long form labels', () => {
    const label = Array.from({ length: 90 }, (_, i) => `labelword${i}`).join(' ');
    const controls = Array.from({ length: 24 }, (_, i) => textControl({ id: `c${i}`, label: `Field ${i}` }));
    const pages = pagesOf(formBlock({ label, controls }));
    expect(pages.length).toBeGreaterThan(1);
    for (const page of pages.slice(1)) {
      const heading = itemsOf(page, 'form-heading')[0];
      expect(heading.continued).toBe(true);
      expect(heading.text).toContain('(continued)');
      expect(heading.lines.map((line) => line.text).join(' ')).toContain('(continued)');
    }
  });

  it('lays out forms with a zero-width measuring stub without producing non-finite geometry', () => {
    const pages = paginate([formBlock({ label: 'Measure zero', controls: [textControl({ id: 'name', label: 'Name', required: true }), selectControl({ id: 'sel' })] })], palette, 16, () => 0);
    for (const page of pages) {
      for (const item of page.items) {
        expect(Number.isFinite(item.x)).toBe(true);
        expect(Number.isFinite(item.y)).toBe(true);
        expect(Number.isFinite(item.width)).toBe(true);
        if ('height' in item) expect(Number.isFinite(item.height)).toBe(true);
      }
    }
  });
});
