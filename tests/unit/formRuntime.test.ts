// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';
import {
  createFormRuntime,
  resetFormRuntime,
  successfulControls,
  validateNative,
  validatePattern,
  ready,
} from '../../src/app/formRuntime.ts';

beforeAll(async () => {
  await ready();
}, 30_000);
import type { FormBlock, FormControl, FormOption } from '../../src/site/model.ts';

const option = (value: string, selected = false, disabled = false, group?: string): FormOption => ({
  value,
  label: value || 'placeholder',
  selected,
  disabled,
  ...(group ? { group } : {}),
});

const control = (partial: Partial<FormControl> & { id: string }): FormControl => ({
  tag: 'input',
  type: 'text',
  label: partial.id,
  disabled: false,
  readOnly: false,
  required: false,
  value: '',
  visible: true,
  ...partial,
});

const block = (controls: FormControl[], extra: Partial<FormBlock> = {}): FormBlock => ({
  kind: 'form',
  id: 'form',
  label: 'Form',
  action: 'https://example.invalid/submit',
  method: 'post',
  enctype: 'application/x-www-form-urlencoded',
  noValidate: false,
  fieldsets: [],
  controls,
  ...extra,
});

describe('createFormRuntime and resetFormRuntime', () => {
  it('initialises text, hidden, textarea, select, checkbox, radio and disabled state', () => {
    const form = block([
      control({ id: 'text', type: 'text', value: 'hello' }),
      control({ id: 'hidden', type: 'hidden', value: 'secret', visible: false }),
      control({ id: 'area', tag: 'textarea', type: 'textarea', value: 'multi\nline' }),
      control({ id: 'single', tag: 'select', type: 'select-one', options: [option('a'), option('b', true)], value: 'b' }),
      control({ id: 'multi', tag: 'select', type: 'select-multiple', multiple: true, options: [option('a', true), option('b'), option('c', true, true)], value: 'a' }),
      control({ id: 'check', type: 'checkbox', value: 'yes', checked: true }),
      control({ id: 'radio', type: 'radio', name: 'r', value: 'r1', checked: true }),
      control({ id: 'disabled', type: 'text', value: 'off', disabled: true }),
    ]);
    const runtime = createFormRuntime(form);
    expect(runtime.controls.text).toMatchObject({ value: 'hello', checked: false, disabled: false, customValidity: '' });
    expect(runtime.controls.hidden.value).toBe('secret');
    expect(runtime.controls.area.value).toBe('multi\nline');
    expect(runtime.controls.single.value).toEqual(['b']);
    expect(runtime.controls.multi.value).toEqual(['a', 'c']);
    expect(runtime.controls.check).toMatchObject({ value: 'yes', checked: true });
    expect(runtime.controls.radio).toMatchObject({ value: 'r1', checked: true });
    expect(runtime.controls.disabled.disabled).toBe(true);
    expect(runtime.focus).toBeUndefined();
    expect(runtime.caret).toBeUndefined();
    expect(runtime.errors).toEqual({});
    expect(runtime.status).toBe('idle');
  });

  it('defaults a single select to its first option and defaults checkbox values at submission', () => {
    const form = block([
      control({ id: 'single', tag: 'select', type: 'select-one', options: [option('first'), option('second')] }),
    ]);
    expect(createFormRuntime(form).controls.single.value).toEqual(['first']);
  });

  it('resetFormRuntime restores initial state in place and drops room-local state', () => {
    const form = block([
      control({ id: 'text', type: 'text', value: 'initial' }),
      control({ id: 'check', type: 'checkbox', value: 'yes', checked: true }),
      control({ id: 'select', tag: 'select', type: 'select-one', options: [option('a', true), option('b')] }),
    ]);
    const runtime = createFormRuntime(form);
    runtime.controls.text.value = 'edited';
    runtime.controls.text.disabled = true;
    runtime.controls.text.customValidity = 'broken';
    runtime.controls.text.validity = { valid: false, customError: true };
    runtime.controls.check.checked = false;
    runtime.controls.select.value = ['b'];
    runtime.focus = 'text';
    runtime.caret = 3;
    runtime.errors = { text: 'broken' };
    runtime.status = 'validation';
    runtime.message = 'server said no';
    runtime.keyboard = true;
    runtime.keyboardShift = true;
    const returned = resetFormRuntime(form, runtime);
    expect(returned).toBe(runtime);
    expect(runtime.controls.text).toEqual({ value: 'initial', checked: false, disabled: false, customValidity: '' });
    expect(runtime.controls.check.checked).toBe(true);
    expect(runtime.controls.select.value).toEqual(['a']);
    expect(runtime.focus).toBeUndefined();
    expect(runtime.caret).toBeUndefined();
    expect(runtime.errors).toEqual({});
    expect(runtime.status).toBe('idle');
    expect(runtime.message).toBeUndefined();
    expect(runtime.keyboard).toBeUndefined();
    expect(runtime.keyboardShift).toBeUndefined();
  });
});

describe('successfulControls', () => {
  it('emits named enabled text and hidden controls in DOM order without trimming', () => {
    const form = block([
      control({ id: 'a', name: 'alpha', type: 'text', value: '  spaced  ' }),
      control({ id: 'skip', type: 'text', value: 'no name' }),
      control({ id: 'hidden', name: 'secret', type: 'hidden', value: ' token ', visible: false }),
      control({ id: 'pw', name: 'password', type: 'password', value: 'pw' }),
      control({ id: 'file', name: 'upload', type: 'file', value: '' }),
      control({ id: 'dup1', name: 'dup', type: 'text', value: '1' }),
      control({ id: 'dup2', name: 'dup', type: 'text', value: '2' }),
    ]);
    const runtime = createFormRuntime(form);
    expect(successfulControls(form, runtime)).toEqual([
      { name: 'alpha', value: '  spaced  ' },
      { name: 'secret', value: ' token ' },
      { name: 'password', value: 'pw' },
      { name: 'upload', value: '' },
      { name: 'dup', value: '1' },
      { name: 'dup', value: '2' },
    ]);
  });

  it('uses runtime disabled state authoritatively, including enabling a default-disabled control', () => {
    const form = block([
      control({ id: 'defaultOff', name: 'off', type: 'text', value: 'still', disabled: true }),
      control({ id: 'runtimeOff', name: 'on', type: 'text', value: 'still' }),
    ]);
    const runtime = createFormRuntime(form);
    expect(successfulControls(form, runtime)).toEqual([{ name: 'on', value: 'still' }]);
    runtime.controls.defaultOff.disabled = false;
    runtime.controls.runtimeOff.disabled = true;
    expect(successfulControls(form, runtime)).toEqual([{ name: 'off', value: 'still' }]);
  });

  it('emits only the actual enabled submitter among buttons', () => {
    const form = block([
      control({ id: 'submit', tag: 'button', type: 'button', buttonType: 'submit', name: 'action', value: 'save' }),
      control({ id: 'other', tag: 'button', type: 'button', buttonType: 'submit', name: 'action', value: 'delete' }),
      control({ id: 'reset', tag: 'button', type: 'button', buttonType: 'reset', name: 'action', value: 'reset' }),
      control({ id: 'plain', tag: 'button', type: 'button', buttonType: 'button', name: 'action', value: 'plain' }),
      control({ id: 'inputSubmit', type: 'submit', name: 'inputAction', value: 'go' }),
      control({ id: 'image', type: 'image', name: 'imageAction', value: 'pic' }),
      control({ id: 'inputReset', type: 'reset', name: 'inputAction', value: 'no' }),
      control({ id: 'inputButton', type: 'button', name: 'inputAction', value: 'no' }),
    ]);
    const runtime = createFormRuntime(form);
    expect(successfulControls(form, runtime)).toEqual([]);
    expect(successfulControls(form, runtime, 'other')).toEqual([{ name: 'action', value: 'delete' }]);
    expect(successfulControls(form, runtime, 'submit')).toEqual([{ name: 'action', value: 'save' }]);
    expect(successfulControls(form, runtime, 'reset')).toEqual([]);
    expect(successfulControls(form, runtime, 'plain')).toEqual([]);
    expect(successfulControls(form, runtime, 'inputSubmit')).toEqual([{ name: 'inputAction', value: 'go' }]);
    expect(successfulControls(form, runtime, 'image')).toEqual([{ name: 'imageAction', value: 'pic' }]);
    expect(successfulControls(form, runtime, 'inputReset')).toEqual([]);
    expect(successfulControls(form, runtime, 'inputButton')).toEqual([]);
    runtime.controls.other.disabled = true;
    expect(successfulControls(form, runtime, 'other')).toEqual([]);
    runtime.controls.image.disabled = true;
    expect(successfulControls(form, runtime, 'image')).toEqual([]);
  });

  it('does not let a non-submitter id smuggle a button into submission', () => {
    const form = block([
      control({ id: 'field', name: 'field', type: 'text', value: 'x' }),
      control({ id: 'submit', tag: 'button', type: 'button', buttonType: 'submit', name: 'action', value: 'save' }),
    ]);
    expect(successfulControls(form, createFormRuntime(form), 'field')).toEqual([{ name: 'field', value: 'x' }]);
    expect(successfulControls(form, createFormRuntime(form), 'missing')).toEqual([{ name: 'field', value: 'x' }]);
  });

  it('emits checked checkbox/radio values only, defaulting missing model values to on', () => {
    const form = block([
      control({ id: 'checkOn', name: 'check', type: 'checkbox', value: 'yes', checked: true }),
      control({ id: 'checkOff', name: 'check', type: 'checkbox', value: 'no', checked: false }),
      control({ id: 'radioOn', name: 'radio', type: 'radio', value: 'r1', checked: true }),
      control({ id: 'radioOff', name: 'radio', type: 'radio', value: 'r2', checked: false }),
      control({ id: 'defaultValue', name: 'def', type: 'checkbox', checked: true, value: undefined as unknown as string }),
    ]);
    expect(successfulControls(form, createFormRuntime(form))).toEqual([
      { name: 'check', value: 'yes' },
      { name: 'radio', value: 'r1' },
      { name: 'def', value: 'on' },
    ]);
  });

  it('emits selected enabled select options in option order, including duplicates and multiple choices', () => {
    const form = block([
      control({
        id: 'multi', tag: 'select', type: 'select-multiple', multiple: true, name: 'choice',
        options: [option('b', true), option('a', true, true), option('b', true), option('c', true), option('d')],
      }),
      control({
        id: 'single', tag: 'select', type: 'select-one', name: 'single',
        options: [option('x'), option('y', true), option('z')],
      }),
    ]);
    const runtime = createFormRuntime(form);
    expect(successfulControls(form, runtime)).toEqual([
      { name: 'choice', value: 'b' },
      { name: 'choice', value: 'b' },
      { name: 'choice', value: 'c' },
      { name: 'single', value: 'y' },
    ]);
    runtime.controls.multi.value = ['c', 'b'];
    expect(successfulControls(form, runtime).filter((e) => e.name === 'choice')).toEqual([
      { name: 'choice', value: 'b' },
      { name: 'choice', value: 'b' },
      { name: 'choice', value: 'c' },
    ]);
    runtime.controls.single.disabled = true;
    expect(successfulControls(form, runtime).some((e) => e.name === 'single')).toBe(false);
  });

  it('normalises textarea line endings to CRLF but leaves other values untouched', () => {
    const form = block([
      control({ id: 'area', tag: 'textarea', type: 'textarea', name: 'area', value: 'a\nb\r\nc\rd' }),
      control({ id: 'text', type: 'text', name: 'text', value: 'a\nb\r' }),
    ]);
    expect(successfulControls(form, createFormRuntime(form))).toEqual([
      { name: 'area', value: 'a\r\nb\r\nc\r\nd' },
      { name: 'text', value: 'a\nb\r' },
    ]);
  });
});

describe('validateNative core constraint behaviour', () => {
  it('skips validation entirely when the form or caller disables it', () => {
    const form = block([control({ id: 'required', type: 'text', required: true })], { noValidate: true });
    const runtime = createFormRuntime(form);
    runtime.controls.required.customValidity = 'nope';
    expect(validateNative(form, runtime)).toEqual({ valid: true, errors: {}, validities: {} });
    const active = block([control({ id: 'required', type: 'text', required: true })]);
    const activeRuntime = createFormRuntime(active);
    activeRuntime.controls.required.customValidity = 'nope';
    expect(validateNative(active, activeRuntime, { noValidate: true })).toEqual({ valid: true, errors: {}, validities: {} });
  });

  it('validates required text, textarea and checkbox controls, treating whitespace as a value', () => {
    const form = block([
      control({ id: 'text', type: 'text', required: true }),
      control({ id: 'space', type: 'text', required: true, value: ' ' }),
      control({ id: 'area', tag: 'textarea', type: 'textarea', required: true }),
      control({ id: 'check', type: 'checkbox', required: true, value: 'yes' }),
      control({ id: 'checkOn', type: 'checkbox', required: true, value: 'yes', checked: true }),
    ]);
    const result = validateNative(form, createFormRuntime(form));
    expect(result.valid).toBe(false);
    expect(result.errors.text).toBeTruthy();
    expect(result.errors.space).toBeUndefined();
    expect(result.errors.area).toBeTruthy();
    expect(result.errors.check).toBeTruthy();
    expect(result.errors.checkOn).toBeUndefined();
    expect(result.validities.text).toMatchObject({ valid: false, valueMissing: true });
    expect(result.validities.space.valid).toBe(true);
    expect(result.validities.check.valueMissing).toBe(true);
  });

  it('skips disabled, readonly, hidden, visible-false and button controls', () => {
    const form = block([
      control({ id: 'disabled', type: 'text', required: true, disabled: true }),
      control({ id: 'readonly', type: 'text', required: true, readOnly: true }),
      control({ id: 'hidden', type: 'hidden', required: true, visible: false }),
      control({ id: 'cssHidden', type: 'text', required: true, visible: false }),
      control({ id: 'submit', tag: 'button', type: 'button', buttonType: 'submit', required: true }),
      control({ id: 'inputSubmit', type: 'submit', required: true }),
      control({ id: 'inputImage', type: 'image', required: true }),
    ]);
    const result = validateNative(form, createFormRuntime(form));
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual({});
    expect(result.validities).toEqual({});
  });

  it('honours runtime enabling of a default-disabled control and runtime disabling of an enabled one', () => {
    const form = block([
      control({ id: 'defaultOff', type: 'text', required: true, disabled: true }),
      control({ id: 'runtimeOff', type: 'text', required: true }),
    ]);
    const runtime = createFormRuntime(form);
    runtime.controls.defaultOff.disabled = false;
    runtime.controls.runtimeOff.disabled = true;
    const result = validateNative(form, runtime);
    expect(result.valid).toBe(false);
    expect(result.errors.defaultOff).toBeTruthy();
    expect(result.errors.runtimeOff).toBeUndefined();
    expect(result.validities.runtimeOff).toBeUndefined();
  });

  it('validates radio groups across the whole group and distributes missing state to unnamed-safe participants', () => {
    const form = block([
      control({ id: 'r1', type: 'radio', name: 'choice', required: true }),
      control({ id: 'r2', type: 'radio', name: 'choice' }),
      control({ id: 'other', type: 'radio', name: 'other', required: true }),
    ]);
    const runtime = createFormRuntime(form);
    let result = validateNative(form, runtime);
    expect(result.validities.r1.valueMissing).toBe(true);
    expect(result.validities.r2.valueMissing).toBe(true);
    expect(result.validities.other.valueMissing).toBe(true);
    runtime.controls.r2.checked = true;
    runtime.controls.other.checked = true;
    result = validateNative(form, runtime);
    expect(result.valid).toBe(true);
    expect(result.errors).toEqual({});
  });

  it('a checked disabled radio still satisfies a required group, and a required disabled peer still constrains enabled radios', () => {
    const checkedGroup = block([
      control({ id: 'disabledChecked', type: 'radio', name: 'g', checked: true, disabled: true }),
      control({ id: 'enabled', type: 'radio', name: 'g', required: true }),
    ]);
    expect(validateNative(checkedGroup, createFormRuntime(checkedGroup)).valid).toBe(true);
    const requiredDisabledPeer = block([
      control({ id: 'disabledRequired', type: 'radio', name: 'g', required: true, disabled: true }),
      control({ id: 'enabled', type: 'radio', name: 'g' }),
    ]);
    const result = validateNative(requiredDisabledPeer, createFormRuntime(requiredDisabledPeer));
    expect(result.valid).toBe(false);
    expect(result.validities.enabled.valueMissing).toBe(true);
    expect(result.errors.disabledRequired).toBeUndefined();
  });

  it('treats radios without a shared name as independent buttons', () => {
    const form = block([
      control({ id: 'r1', type: 'radio', required: true }),
      control({ id: 'r2', type: 'radio', required: true, checked: true }),
    ]);
    const result = validateNative(form, createFormRuntime(form));
    expect(result.validities.r1.valueMissing).toBe(true);
    expect(result.validities.r2.valid).toBe(true);
  });

  it('enforces required select semantics, including placeholder option and multiple select', () => {
    const placeholder = block([control({ id: 's', tag: 'select', type: 'select-one', required: true, options: [option('', true), option('x')], value: '' })]);
    expect(validateNative(placeholder, createFormRuntime(placeholder)).validities.s.valueMissing).toBe(true);
    const chosen = block([control({ id: 's', tag: 'select', type: 'select-one', required: true, options: [option(''), option('x', true)], value: 'x' })]);
    expect(validateNative(chosen, createFormRuntime(chosen)).valid).toBe(true);
    const multiple = block([control({ id: 's', tag: 'select', type: 'select-multiple', multiple: true, required: true, options: [option(''), option('x')] })]);
    const runtime = createFormRuntime(multiple);
    expect(validateNative(multiple, runtime).validities.s.valueMissing).toBe(true);
    runtime.controls.s.value = [''];
    expect(validateNative(multiple, runtime).valid).toBe(true);
    const optgroupPlaceholder = block([control({ id: 's', tag: 'select', type: 'select-one', required: true, size: 1, options: [option('', true, false, 'group'), option('x')], value: '' })]);
    expect(validateNative(optgroupPlaceholder, createFormRuntime(optgroupPlaceholder)).valid).toBe(true);
  });

  it('uses runtime select state rather than the original selected options', () => {
    const form = block([control({ id: 's', tag: 'select', type: 'select-one', required: true, options: [option('', true), option('x')], value: '' })]);
    const runtime = createFormRuntime(form);
    runtime.controls.s.value = ['x'];
    expect(validateNative(form, runtime).valid).toBe(true);
    runtime.controls.s.value = [];
    expect(validateNative(form, runtime).validities.s.valueMissing).toBe(true);
  });

  it('validates minlength and maxlength for non-empty text values and textarea line breaks', () => {
    const form = block([
      control({ id: 'short', type: 'text', minLength: 3, value: 'ab' }),
      control({ id: 'empty', type: 'text', minLength: 3, value: '' }),
      control({ id: 'long', type: 'text', maxLength: 3, value: 'abcd' }),
      control({ id: 'area', tag: 'textarea', type: 'textarea', minLength: 4, maxLength: 5, value: 'ab\r\ncd' }),
      control({ id: 'number', type: 'number', minLength: 100, maxLength: 1, value: '1234' }),
    ]);
    const result = validateNative(form, createFormRuntime(form));
    expect(result.validities.short).toMatchObject({ valid: false, tooShort: true });
    expect(result.validities.empty.valid).toBe(true);
    expect(result.validities.long).toMatchObject({ valid: false, tooLong: true });
    expect(result.validities.area.valid).toBe(true);
    expect(result.validities.number.tooLong).toBe(false);
    expect(result.validities.number.tooShort).toBe(false);
  });

  it('validates number/range min, max and step with browser semantics', () => {
    const form = block([
      control({ id: 'under', type: 'number', min: '2', max: '4', value: '1' }),
      control({ id: 'over', type: 'number', min: '2', max: '4', value: '5' }),
      control({ id: 'step', type: 'number', min: '2', max: '10', step: '2', value: '3' }),
      control({ id: 'ok', type: 'number', min: '2', max: '10', step: '2', value: '4' }),
      control({ id: 'range', type: 'range', min: '0', max: '10', step: '2', value: '3' }),
      control({ id: 'date', type: 'date', min: '2020-01-01', max: '2020-12-31', value: '2021-01-01' }),
      control({ id: 'dateOk', type: 'date', min: '2020-01-01', max: '2020-12-31', step: '2', value: '2020-01-03' }),
    ]);
    const result = validateNative(form, createFormRuntime(form));
    expect(result.validities.under.rangeUnderflow).toBe(true);
    expect(result.validities.over.rangeOverflow).toBe(true);
    expect(result.validities.step.stepMismatch).toBe(true);
    expect(result.validities.ok.valid).toBe(true);
    expect(result.validities.range.stepMismatch).toBe(true);
    expect(result.validities.date.rangeOverflow).toBe(true);
    expect(result.validities.dateOk.valid).toBe(true);
  });

  it('validates email and URL types and skips mismatch for empty values unless required', () => {
    const form = block([
      control({ id: 'emailBad', type: 'email', value: 'nope' }),
      control({ id: 'emailOk', type: 'email', value: 'a@example.com' }),
      control({ id: 'emailEmpty', type: 'email' }),
      control({ id: 'emailRequired', type: 'email', required: true }),
      control({ id: 'urlBad', type: 'url', value: 'nope' }),
      control({ id: 'urlOk', type: 'url', value: 'https://example.com/path' }),
    ]);
    const result = validateNative(form, createFormRuntime(form));
    expect(result.validities.emailBad.typeMismatch).toBe(true);
    expect(result.validities.emailOk.valid).toBe(true);
    expect(result.validities.emailEmpty.valid).toBe(true);
    expect(result.validities.emailRequired.valueMissing).toBe(true);
    expect(result.validities.urlBad.typeMismatch).toBe(true);
    expect(result.validities.urlOk.valid).toBe(true);
  });

  it('makes custom validity authoritative with the exact message, even when native constraints pass or fail', () => {
    const form = block([
      control({ id: 'custom', type: 'text', value: 'fine' }),
      control({ id: 'customInvalid', type: 'text', required: true, value: '' }),
      control({ id: 'blank', type: 'text', value: 'fine' }),
    ]);
    const runtime = createFormRuntime(form);
    runtime.controls.custom.customValidity = '  Server says no.  ';
    runtime.controls.customInvalid.customValidity = 'Custom wins';
    runtime.controls.blank.customValidity = '';
    const result = validateNative(form, runtime);
    expect(result.validities.custom).toMatchObject({ valid: false, customError: true });
    expect(result.errors.custom).toBe('  Server says no.  ');
    expect(result.validities.customInvalid).toMatchObject({ valid: false, customError: true, valueMissing: true });
    expect(result.errors.customInvalid).toBe('Custom wins');
    expect(result.validities.blank.valid).toBe(true);
  });
});

describe('validatePattern and validateNative pattern safety', () => {
  it('matches ordinary patterns against the whole value and ignores invalid patterns', () => {
    expect(validatePattern('[a-z]+', 'abc')).toEqual({ status: 'ok', valid: true });
    expect(validatePattern('[a-z]+', 'ABC')).toEqual({ status: 'ok', valid: false });
    expect(validatePattern('[a-z]+', 'abc123')).toEqual({ status: 'ok', valid: false });
    expect(validatePattern('(?:[a-z]|[0-9])+', 'a1b2')).toEqual({ status: 'ok', valid: true });
    expect(validatePattern('[', 'abc')).toEqual({ status: 'invalid-pattern', valid: true });
    expect(validatePattern('(', '')).toEqual({ status: 'invalid-pattern', valid: true });
  });

  it('is unicode-aware with the v flag', () => {
    expect(validatePattern('\\p{L}+', 'héllo')).toEqual({ status: 'ok', valid: true });
    expect(validatePattern('\\p{L}+', '123')).toEqual({ status: 'ok', valid: false });
  });

  it('does not run catastrophic patterns and returns a structured unsafe outcome quickly', () => {
    const start = Date.now();
    const result = validatePattern('^(a+)+$', `${'a'.repeat(40)}!`, 40);
    const elapsed = Date.now() - start;
    expect(result).toEqual({ status: 'unsafe', valid: false });
    expect(elapsed).toBeLessThan(2000);
  }, 2000);

  it('handles validateNative catastrophic patterns without freezing and distinguishes safety from mismatch', () => {
    const form = block([
      control({ id: 'evil', type: 'text', pattern: '^(a+)+$', value: `${'a'.repeat(40)}!` }),
      control({ id: 'safe', type: 'text', pattern: '[a-z]+', value: 'ok' }),
      control({ id: 'safeBad', type: 'text', pattern: '[a-z]+', value: 'NOPE' }),
    ]);
    const start = Date.now();
    const result = validateNative(form, createFormRuntime(form));
    const elapsed = Date.now() - start;
    expect(elapsed).toBeLessThan(2000);
    expect(result.valid).toBe(false);
    expect(result.unsafe).toBe(true);
    expect(result.errors.evil).toBe('This form’s validation could not be run safely.');
    expect(result.validities.evil).toMatchObject({ valid: false, patternMismatch: false, customError: false });
    expect(result.validities.safe.valid).toBe(true);
    expect(result.errors.safe).toBeUndefined();
    expect(result.validities.safeBad).toMatchObject({ valid: false, patternMismatch: true });
    expect(result.errors.safeBad).toBeTruthy();
    expect(result.errors.safeBad).not.toBe('This form’s validation could not be run safely.');
  }, 2000);

  it('duplicate pattern/value pairs do not poison later safe evaluations or result maps', () => {
    const form = block([
      control({ id: 'evil1', type: 'text', pattern: '^(a+)+$', value: `${'a'.repeat(34)}!` }),
      control({ id: 'safe1', type: 'text', pattern: '[a-z]+', value: 'first' }),
      control({ id: 'evil2', type: 'text', pattern: '^(a+)+$', value: `${'a'.repeat(34)}!` }),
      control({ id: 'safe2', type: 'text', pattern: '[a-z]+', value: 'second' }),
      control({ id: 'safeBad', type: 'text', pattern: '[a-z]+', value: 'THIRD' }),
    ]);
    const first = validateNative(form, createFormRuntime(form));
    const second = validateNative(form, createFormRuntime(form));
    expect(first.errors.evil1).toBe('This form’s validation could not be run safely.');
    expect(first.errors.evil2).toBe('This form’s validation could not be run safely.');
    expect(first.validities.safe1.valid).toBe(true);
    expect(first.validities.safe2.valid).toBe(true);
    expect(first.errors.safeBad).not.toBe('This form’s validation could not be run safely.');
    expect(second).toEqual(first);
  });

  it('does not treat invalid patterns as constraints and does not apply empty-value patterns', () => {
    const form = block([
      control({ id: 'invalid', type: 'text', pattern: '[', value: 'anything' }),
      control({ id: 'empty', type: 'text', pattern: '[0-9]+', value: '' }),
      control({ id: 'number', type: 'number', pattern: '[a-z]+', value: '123' }),
    ]);
    const result = validateNative(form, createFormRuntime(form));
    expect(result.valid).toBe(true);
    expect(result.validities.invalid.valid).toBe(true);
    expect(result.validities.empty.valid).toBe(true);
    expect(result.validities.number.valid).toBe(true);
  });

  it('uses title/detail as the pattern mismatch message when present', () => {
    const titled = block([control({ id: 'p', type: 'text', pattern: '[0-9]+', value: 'abc', detail: 'Digits only' })]);
    expect(validateNative(titled, createFormRuntime(titled)).errors.p).toBe('Digits only');
    const untitled = block([control({ id: 'p', type: 'text', pattern: '[0-9]+', value: 'abc' })]);
    expect(validateNative(untitled, createFormRuntime(untitled)).errors.p).toBe('Please match the requested format.');
  });
});

describe('pattern complexity fallback', () => {
  it('rejects nested quantifiers even when a matching subject would be fast', () => {
    expect(validatePattern('^(a+)+$', 'a'.repeat(40))).toEqual({ status: 'unsafe', valid: false });
    expect(validatePattern('^(a+)+$', 'aaa')).toEqual({ status: 'unsafe', valid: false });
    expect(validatePattern('(?:[a-z]+)+', 'abc')).toEqual({ status: 'unsafe', valid: false });
    expect(validatePattern('(?:ab|cd)+', 'abcd')).toEqual({ status: 'ok', valid: true });
  });
});

describe('resetFormRuntime in-place behaviour', () => {
  it('preserves existing control state objects while clearing state and validity', () => {
    const form = block([control({ id: 'text', type: 'text', value: 'initial' })]);
    const runtime = createFormRuntime(form);
    const state = runtime.controls.text;
    state.value = 'edited';
    state.validity = { valid: false, patternMismatch: true };
    resetFormRuntime(form, runtime);
    expect(runtime.controls.text).toBe(state);
    expect(state).toEqual({ value: 'initial', checked: false, disabled: false, customValidity: '' });
  });
});

describe('invalid patterns take precedence over complexity guards', () => {
  it('reports a malformed nested-quantifier pattern as invalid, not unsafe', () => {
    expect(validatePattern('(a+]', 'aaa')).toEqual({ status: 'invalid-pattern', valid: true });
    const form = block([control({ id: 'p', type: 'text', pattern: '(a+]', value: 'aaa' })]);
    expect(validateNative(form, createFormRuntime(form)).valid).toBe(true);
  });
});
