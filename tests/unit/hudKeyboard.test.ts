import { describe, expect, it } from 'vitest';
import { FORM_KEYBOARD_ROWS } from '../../src/layout/formKeyboard';
import { hudKeyboardCaret, hudKeyboardLayer, hudKeyboardModel, isFormTextControl } from '../../src/app/hudKeyboard';
import type { FormControl } from '../../src/site/model';

const control = (overrides: Partial<FormControl> = {}): FormControl => ({
  id: 'field', tag: 'input', type: 'text', label: 'Your name', value: '', disabled: false, readOnly: false, required: false, visible: true, ...overrides,
});
const modelFor = (c = control(), state: { value: string | string[] | undefined; disabled?: boolean } | undefined = { value: '' }, caret?: number, layer?: unknown, form = 'Checkout') =>
  hudKeyboardModel(form, c, state, caret, layer);

describe('isFormTextControl', () => {
  it.each([
    [{ tag: 'textarea', type: 'textarea' }, true],
    [{ tag: 'input', type: 'search' }, true],
    [{ tag: 'input', type: 'email' }, true],
    [{ tag: 'input', type: 'checkbox' }, false],
    [{ tag: 'input', type: 'radio' }, false],
    [{ tag: 'input', type: 'hidden' }, false],
    [{ tag: 'input', type: 'password' }, false],
    [{ tag: 'select', type: 'select-one' }, false],
    [{ tag: 'button', type: 'button', buttonType: 'button' }, false],
  ] as [Partial<FormControl>, boolean][])('%o is %s', (overrides, expected) => {
    expect(isFormTextControl(control(overrides))).toBe(expected);
  });
});

describe('hudKeyboardLayer', () => {
  it.each([['letters', 'letters'], ['shift', 'shift'], ['symbols', 'symbols'], ['Symbols', 'letters'], [undefined, 'letters'], [null, 'letters'], [3, 'letters']] as [unknown, string][])('%s becomes %s', (given, expected) => {
    expect(hudKeyboardLayer(given)).toBe(expected);
  });
});

describe('hudKeyboardCaret', () => {
  it('keeps a caret inside the value and puts an absent or broken caret at the end', () => {
    expect(hudKeyboardCaret(undefined, 'abc')).toBe(3);
    expect(hudKeyboardCaret(NaN, 'abc')).toBe(3);
    expect(hudKeyboardCaret(Infinity, 'abc')).toBe(3);
    expect(hudKeyboardCaret(-4, 'abc')).toBe(0);
    expect(hudKeyboardCaret(9, 'abc')).toBe(3);
    expect(hudKeyboardCaret(1.9, 'abc')).toBe(1);
    expect(hudKeyboardCaret(0, '')).toBe(0);
  });
});

describe('hudKeyboardModel', () => {
  it('carries the exact character rows for each live layer', () => {
    for (const layer of ['letters', 'shift', 'symbols'] as const) {
      const model = modelFor(control(), { value: '' }, 0, layer)!;
      expect(model.characters.map((row) => row.map((k) => k.action))).toEqual(FORM_KEYBOARD_ROWS[layer].map((row) => [...row]));
      for (const row of model.characters) for (const key of row) expect(key).toMatchObject({ label: key.action, ariaLabel: key.action, kind: 'character', active: false });
    }
  });

  it('shows the field, its form and requirement, with a single-line Enter hint', () => {
    expect(modelFor(control({ label: '  Address  ', required: true }), { value: 'x' }, 1, 'letters', '  Post your gift  ')).toMatchObject({
      fieldKind: 'text', fieldLabel: 'Address', formLabel: 'Post your gift', required: true, value: 'x', caret: 1, hint: 'Enter sends the form. Done when finished.',
    });
  });

  it('falls back for an unnamed field, form and value', () => {
    expect(modelFor(control({ label: '   ', name: 'code' }), { value: ['a'] }, undefined, 4, '   ')).toMatchObject({ fieldLabel: 'code', formLabel: 'Form', value: '', caret: 0 });
    expect(hudKeyboardModel(undefined, control({ label: '', name: undefined }), undefined, undefined, undefined)).toMatchObject({ fieldLabel: 'Field', formLabel: 'Form', value: '' });
  });

  it('offers both Enter and Done on text inputs and textareas, with mode-specific hints', () => {
    const single = modelFor(control())!.controls;
    const area = modelFor(control({ tag: 'textarea', type: 'textarea', rows: 4 }))!;
    expect(single.map((k) => k.action)).toEqual(['Shift', 'Symbols', 'Space', 'Left', 'Right', 'Backspace', 'Clear', 'Enter', 'Done']);
    expect(area.controls.map((k) => k.action)).toEqual(single.map((k) => k.action));
    expect(area.fieldKind).toBe('textarea');
    expect(area.hint).toBe('Enter adds a line. Done when finished.');
  });

  it('names the visible keys and makes Shift/Symbols pressed state follow the layer', () => {
    const letters = modelFor(control(), { value: '' }, 0, 'letters')!.controls;
    expect(letters.find((k) => k.action === 'Backspace')).toMatchObject({ label: '⌫', ariaLabel: 'Backspace', kind: 'edit', active: false });
    expect(letters.find((k) => k.action === 'Left')).toMatchObject({ label: '←', ariaLabel: 'Left' });
    expect(letters.find((k) => k.action === 'Right')).toMatchObject({ label: '→', ariaLabel: 'Right' });
    expect(letters.find((k) => k.action === 'Space')).toMatchObject({ label: 'Space', ariaLabel: 'Space', kind: 'space' });
    expect(letters.find((k) => k.action === 'Symbols')).toMatchObject({ label: 'Symbols', active: false });
    expect(letters.find((k) => k.action === 'Shift')).toMatchObject({ active: false });
    const shift = modelFor(control(), { value: '' }, 0, 'shift')!.controls;
    expect(shift.find((k) => k.action === 'Shift')).toMatchObject({ active: true });
    expect(shift.find((k) => k.action === 'Symbols')).toMatchObject({ active: false, label: 'Symbols' });
    const symbols = modelFor(control(), { value: '' }, 0, 'symbols')!.controls;
    expect(symbols.find((k) => k.action === 'Symbols')).toMatchObject({ active: true, label: 'ABC', ariaLabel: 'Symbols' });
    expect(symbols.find((k) => k.action === 'Shift')).toMatchObject({ active: false });
    expect(symbols.find((k) => k.action === 'Enter')).toMatchObject({ kind: 'enter' });
    expect(symbols.find((k) => k.action === 'Done')).toMatchObject({ kind: 'done' });
  });

  it('clamps the caret to the live value, whatever the controller last held', () => {
    expect(modelFor(control(), { value: 'abcd' }, -2, 'letters')!.caret).toBe(0);
    expect(modelFor(control(), { value: 'abcd' }, 99, 'letters')!.caret).toBe(4);
    expect(modelFor(control(), { value: 'abcd' }, 2.8, 'letters')!.caret).toBe(2);
    expect(modelFor(control(), { value: 'abcd' }, undefined, 'letters')!.caret).toBe(4);
  });

  it('refuses controls and states that cannot take typing', () => {
    expect(modelFor(control({ readOnly: true }))).toBeNull();
    expect(modelFor(control({ disabled: true }))).toBeNull();
    expect(modelFor(control(), { value: 'x', disabled: true })).toBeNull();
    expect(modelFor(control({ tag: 'select', type: 'select-one' }))).toBeNull();
    expect(modelFor(control({ tag: 'input', type: 'checkbox', checked: true }))).toBeNull();
    expect(modelFor(control({ tag: 'input', type: 'password' }))).toBeNull();
  });
});
