import {
  setRecord,
  makeRecord,
  inputType,
  isSelect,
  isMultipleSelect,
  buttonKind,
  isTextLike,
  isBarredFromValidation,
  runtimeFor,
  enabled,
  checkedState,
  textState,
  checkboxValue,
  selectState,
  BUTTON_INPUT_TYPES,
} from './formState.ts';
import type {
  FormBlock,
  FormControl,
  FormRuntime,
  ValiditySnapshot,
} from '../site/model.ts';

export interface NativeFormValidation {
  valid: boolean;
  errors: Record<string, string>;
  validities: Record<string, ValiditySnapshot>;
  unsafe?: boolean;
}

export type PatternValidationResult =
  | { status: 'ok'; valid: boolean }
  | { status: 'invalid-pattern'; valid: true }
  | { status: 'unsafe'; valid: false };

export interface PatternJob {
  key: string;
  pattern: string;
  value: string;
}

export type PatternEvaluator = (jobs: readonly PatternJob[]) => ReadonlyMap<string, PatternValidationResult>;

export interface NativeValidationOptions {
  noValidate?: boolean;
  document?: Document;
  patternEvaluator?: PatternEvaluator;
}

const UNSAFE_PATTERN_MESSAGE = 'This form’s validation could not be run safely.';
const MAX_ERROR_LENGTH = 240;

function normalizeTextareaValidationValue(value: string): string {
  return value.replace(/\r\n|[\r]/g, '\n');
}

interface ElementEntry {
  control: FormControl;
  element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | HTMLButtonElement;
}

function ownerDocument(documentOption?: Document): Document {
  const doc = documentOption ?? (typeof document !== 'undefined' ? document : undefined);
  if (!doc) throw new Error('validateNative requires a Document; pass options.document in non-browser environments.');
  return doc;
}

function appendDetachedControls(
  doc: Document,
  block: FormBlock,
  runtime: FormRuntime,
): { form: HTMLFormElement; entries: ElementEntry[] } {
  const form = doc.createElement('form');
  const entries: ElementEntry[] = [];
  for (const control of block.controls ?? []) {
    if (!control) continue;
    let element: ElementEntry['element'];
    if (control.tag === 'textarea') {
      element = doc.createElement('textarea');
      element.value = textState(control, runtime);
    } else if (isSelect(control)) {
      const select = doc.createElement('select');
      if (isMultipleSelect(control)) select.multiple = true;
      if (typeof control.size === 'number' && Number.isFinite(control.size) && control.size > 0) select.size = Math.floor(control.size);
      const selection = selectState(control, runtime);
      const selected = new Set(selection.indices);
      const options = control.options ?? [];
      options.forEach((option, index) => {
        const opt = doc.createElement('option');
        opt.value = option.value;
        opt.text = option.label ?? option.value;
        opt.disabled = Boolean(option.disabled);
        opt.selected = selected.has(index);
        select.appendChild(opt);
      });
      if (control.required) select.required = true;
      element = select;
    } else if (control.tag === 'button') {
      const button = doc.createElement('button');
      button.type = buttonKind(control) === 'reset' ? 'reset' : buttonKind(control) === 'button' ? 'button' : 'submit';
      button.value = control.value ?? '';
      element = button;
    } else {
      const input = doc.createElement('input');
      input.type = inputType(control) || 'text';
      const type = input.type.toLowerCase();
      if (type === 'checkbox' || type === 'radio') {
        input.checked = checkedState(control, runtime);
        input.value = checkboxValue(control);
      } else if (type !== 'file') {
        input.value = textState(control, runtime);
      }
      element = input;
    }
    if (control.name) element.name = control.name;
    element.disabled = !enabled(control, runtime);
    if ((control.tag === 'input' || control.tag === 'textarea') && control.readOnly) {
      (element as HTMLInputElement | HTMLTextAreaElement).readOnly = true;
    }
    if (control.required && 'required' in element) {
      (element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).required = true;
    }
    if (control.tag === 'input' && element.localName === 'input') {
      const input = element as HTMLInputElement;
      if (control.min !== undefined) input.min = control.min;
      if (control.max !== undefined) input.max = control.max;
      if (control.step !== undefined) input.step = control.step;
    }
    form.appendChild(element);
    entries.push({ control, element });
  }
  return { form, entries };
}

function radioGroupKey(control: FormControl): string {
  return control.name ? `name:${control.name}` : `solo:${control.id}`;
}

function radioGroups(block: FormBlock): Map<string, FormControl[]> {
  const groups = new Map<string, FormControl[]>();
  for (const control of block.controls ?? []) {
    if (!control || control.tag !== 'input' || inputType(control) !== 'radio') continue;
    const key = radioGroupKey(control);
    const group = groups.get(key);
    if (group) group.push(control);
    else groups.set(key, [control]);
  }
  return groups;
}

function selectValueMissing(control: FormControl, runtime: FormRuntime): boolean {
  const state = selectState(control, runtime);
  const options = control.options ?? [];
  if (!state.values.length && !state.indices.length) return true;
  if (isMultipleSelect(control)) return false;
  const displaySize = typeof control.size === 'number' && Number.isFinite(control.size) && control.size > 0 ? Math.floor(control.size) : 1;
  if (displaySize !== 1 || !options.length) return false;
  const first = options[0];
  const placeholder = first.value === '' && !first.group;
  if (!placeholder) return false;
  return state.indices.length === 1 && state.indices[0] === 0;
}

function patternApplies(control: FormControl): boolean {
  return isTextLike(control) && control.tag === 'input';
}

function validitySnapshot(valid: boolean, flags: Partial<ValiditySnapshot>, customError: boolean): ValiditySnapshot {
  return {
    valid,
    valueMissing: Boolean(flags.valueMissing),
    typeMismatch: Boolean(flags.typeMismatch),
    patternMismatch: Boolean(flags.patternMismatch),
    tooLong: Boolean(flags.tooLong),
    tooShort: Boolean(flags.tooShort),
    rangeUnderflow: Boolean(flags.rangeUnderflow),
    rangeOverflow: Boolean(flags.rangeOverflow),
    stepMismatch: Boolean(flags.stepMismatch),
    badInput: Boolean(flags.badInput),
    customError,
  };
}

function readBrowserValidity(element: ElementEntry['element']): Partial<ValiditySnapshot> {
  const validity = (element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).validity;
  if (!validity) return {};
  return {
    valueMissing: validity.valueMissing,
    typeMismatch: validity.typeMismatch,
    patternMismatch: validity.patternMismatch,
    tooLong: validity.tooLong,
    tooShort: validity.tooShort,
    rangeUnderflow: validity.rangeUnderflow,
    rangeOverflow: validity.rangeOverflow,
    stepMismatch: validity.stepMismatch,
    badInput: validity.badInput,
  };
}

function textLength(control: FormControl, element: ElementEntry['element']): number {
  if (control.tag === 'textarea') return normalizeTextareaValidationValue((element as HTMLTextAreaElement).value).length;
  return (element as HTMLInputElement).value.length;
}

function capMessage(message: string): string {
  const collapsed = message.replace(/[\r\n]+/g, ' ').trim();
  return collapsed.length > MAX_ERROR_LENGTH ? `${collapsed.slice(0, MAX_ERROR_LENGTH - 1).trimEnd()}…` : collapsed;
}

function fallbackMessage(
  control: FormControl,
  flags: Partial<ValiditySnapshot>,
): string {
  if (flags.valueMissing) {
    if (isSelect(control)) return 'Please select an item in the list.';
    if (control.tag === 'input') {
      const type = inputType(control);
      if (type === 'checkbox') return 'Please check this box if you want to proceed.';
      if (type === 'radio') return 'Please select one of these options.';
    }
    return 'Please fill out this field.';
  }
  if (flags.badInput) return 'Please enter a valid value.';
  if (flags.typeMismatch) {
    if (control.tag === 'input' && inputType(control) === 'email') return 'Please enter an email address.';
    if (control.tag === 'input' && inputType(control) === 'url') return 'Please enter a URL.';
    return 'Please enter a valid value.';
  }
  if (flags.tooShort) {
    const min = control.minLength ?? 0;
    return `Please lengthen this text to ${min} characters or more.`;
  }
  if (flags.tooLong) {
    const max = control.maxLength ?? 0;
    return `Please shorten this text to ${max} characters or fewer.`;
  }
  if (flags.rangeUnderflow) return control.min !== undefined ? `Value must be greater than or equal to ${control.min}.` : 'Value is too low.';
  if (flags.rangeOverflow) return control.max !== undefined ? `Value must be less than or equal to ${control.max}.` : 'Value is too high.';
  if (flags.stepMismatch) return 'Please enter a valid value.';
  return 'Constraints not satisfied.';
}

function meaningfulBrowserMessage(element: ElementEntry['element']): string {
  const message = ((element as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement).validationMessage ?? '').trim();
  if (!message || message === 'Constraints not satisfied') return '';
  return capMessage(message);
}

function patternCacheKey(pattern: string, value: string): string {
  return `${pattern.length}:${pattern}${value.length}:${value}`;
}

interface Pending {
  entry: ElementEntry;
  snapshotFlags: Partial<ValiditySnapshot>;
  customValidity: string;
  pattern?: string;
  patternValue?: string;
}

interface PreparedValidation {
  entries: ElementEntry[];
  pending: Pending[];
  jobs: PatternJob[];
  radioGroupState: Map<string, { required: boolean; checked: boolean }>;
}

function prepareValidation(block: FormBlock, runtime: FormRuntime, documentOption?: Document): PreparedValidation {
  const doc = ownerDocument(documentOption);
  const { entries } = appendDetachedControls(doc, block, runtime);
  const radioGroupMap = radioGroups(block);
  const radioGroupState = new Map<string, { required: boolean; checked: boolean }>();
  for (const [key, controls] of radioGroupMap) {
    radioGroupState.set(key, {
      required: controls.some((control) => control.required),
      checked: controls.some((control) => checkedState(control, runtime)),
    });
  }

  const pending: Pending[] = [];
  for (const entry of entries) {
    const { control, element } = entry;
    if (!enabled(control, runtime) || isBarredFromValidation(control)) continue;

    const customValidity = runtimeFor(runtime, control.id)?.customValidity ?? '';
    const browserFlags = readBrowserValidity(element);
    const flags: Partial<ValiditySnapshot> = { ...browserFlags };

    const isRadio = control.tag === 'input' && inputType(control) === 'radio';
    if (isRadio) {
      const group = radioGroupState.get(radioGroupKey(control));
      flags.valueMissing = group ? group.required && !group.checked : false;
    } else if (control.required) {
      let valueMissing = false;
      if (isSelect(control)) {
        valueMissing = selectValueMissing(control, runtime);
      } else if (control.tag === 'input' && inputType(control) === 'checkbox') {
        valueMissing = !checkedState(control, runtime);
      } else if (control.tag === 'textarea') {
        valueMissing = (element as HTMLTextAreaElement).value === '';
      } else if (control.tag === 'input') {
        const type = inputType(control);
        if (!BUTTON_INPUT_TYPES.has(type) && type !== 'hidden') {
          valueMissing = (element as HTMLInputElement).value === '';
        }
      }
      flags.valueMissing = valueMissing;
    } else {
      flags.valueMissing = false;
    }

    if (isTextLike(control)) {
      const length = textLength(control, element);
      const rawValue = control.tag === 'textarea'
        ? normalizeTextareaValidationValue((element as HTMLTextAreaElement).value)
        : (element as HTMLInputElement).value;
      if (typeof control.maxLength === 'number' && Number.isFinite(control.maxLength) && control.maxLength >= 0) {
        flags.tooLong = length > Math.floor(control.maxLength);
      } else {
        flags.tooLong = false;
      }
      if (typeof control.minLength === 'number' && Number.isFinite(control.minLength) && control.minLength >= 0 && rawValue !== '') {
        flags.tooShort = length < Math.floor(control.minLength);
      } else {
        flags.tooShort = false;
      }
    } else {
      flags.tooLong = false;
      flags.tooShort = false;
    }

    flags.patternMismatch = false;

    const pattern = patternApplies(control) ? control.pattern : undefined;
    const inputValue = control.tag === 'input' ? (element as HTMLInputElement).value : '';
    const evaluate = pattern !== undefined && pattern !== '' && inputValue !== '';
    pending.push({
      entry,
      snapshotFlags: flags,
      customValidity,
      pattern: evaluate ? pattern : undefined,
      patternValue: evaluate ? inputValue : undefined,
    });
  }

  const jobsByKey = new Map<string, PatternJob>();
  for (const item of pending) {
    if (item.pattern === undefined || item.patternValue === undefined) continue;
    const key = patternCacheKey(item.pattern, item.patternValue);
    if (!jobsByKey.has(key)) jobsByKey.set(key, { key, pattern: item.pattern, value: item.patternValue });
  }
  return { entries, pending, jobs: [...jobsByKey.values()], radioGroupState };
}

function isValidationDisabled(block: FormBlock, options?: NativeValidationOptions): boolean {
  return Boolean(block.noValidate || options?.noValidate);
}

export function validationPatternJobs(block: FormBlock, runtime: FormRuntime, options?: NativeValidationOptions): PatternJob[] {
  if (isValidationDisabled(block, options)) return [];
  return prepareValidation(block, runtime, options?.document).jobs;
}

function patternResult(value: unknown): PatternValidationResult {
  if (value && typeof value === 'object') {
    const result = value as { status?: unknown; valid?: unknown };
    if (result.status === 'ok' && typeof result.valid === 'boolean') return { status: 'ok', valid: result.valid };
    if (result.status === 'invalid-pattern' && result.valid === true) return { status: 'invalid-pattern', valid: true };
    if (result.status === 'unsafe' && result.valid === false) return { status: 'unsafe', valid: false };
  }
  return { status: 'unsafe', valid: false };
}

function evaluatePatternJobs(jobs: PatternJob[], evaluator?: PatternEvaluator): Map<string, PatternValidationResult> {
  const results = new Map<string, PatternValidationResult>();
  if (!jobs.length) return results;
  if (!evaluator) {
    for (const job of jobs) results.set(job.key, { status: 'unsafe', valid: false });
    return results;
  }
  let evaluated: ReadonlyMap<string, PatternValidationResult> | undefined;
  try {
    evaluated = evaluator(jobs);
  } catch {
    evaluated = undefined;
  }
  for (const job of jobs) {
    let result: PatternValidationResult | undefined;
    try {
      result = evaluated?.get(job.key);
    } catch {
      result = undefined;
    }
    results.set(job.key, result === undefined ? { status: 'unsafe', valid: false } : patternResult(result));
  }
  return results;
}

export function validateNative(
  block: FormBlock,
  runtime: FormRuntime,
  options?: NativeValidationOptions,
): NativeFormValidation {
  if (isValidationDisabled(block, options)) {
    return { valid: true, errors: makeRecord<string>(), validities: makeRecord<ValiditySnapshot>() };
  }
  const prepared = prepareValidation(block, runtime, options?.document);
  const { pending, jobs } = prepared;

  const patternResults = evaluatePatternJobs(jobs, options?.patternEvaluator);

  const errors = makeRecord<string>();
  const validities = makeRecord<ValiditySnapshot>();
  let valid = true;
  let unsafe = false;

  for (const item of pending) {
    const { control, element } = item.entry;
    const flags = { ...item.snapshotFlags };
    let patternUnsafe = false;
    if (item.pattern !== undefined && item.patternValue !== undefined) {
      const result = patternResults.get(patternCacheKey(item.pattern, item.patternValue));
      if (!result || result.status === 'unsafe') {
        patternUnsafe = true;
      } else if (result.status === 'ok' && !result.valid) {
        flags.patternMismatch = true;
      }
    }

    const customError = item.customValidity.length > 0;
    const nativeInvalid = Boolean(
      flags.valueMissing || flags.typeMismatch || flags.tooLong || flags.tooShort ||
      flags.rangeUnderflow || flags.rangeOverflow || flags.stepMismatch || flags.badInput,
    );
    const patternInvalid = Boolean(flags.patternMismatch);
    const snapshotValid = !customError && !nativeInvalid && !patternInvalid && !patternUnsafe;
    const snapshot = validitySnapshot(snapshotValid, flags, customError);
    setRecord(validities, control.id, snapshot);

    if (!snapshotValid) {
      valid = false;
      if (patternUnsafe) unsafe = true;
      let message: string;
      if (customError) {
        message = item.customValidity;
      } else if (patternUnsafe) {
        message = UNSAFE_PATTERN_MESSAGE;
      } else if (patternInvalid && !nativeInvalid) {
        const title = typeof control.detail === 'string' ? control.detail.trim() : '';
        message = title ? capMessage(title) : 'Please match the requested format.';
      } else {
        message = meaningfulBrowserMessage(element) || capMessage(fallbackMessage(control, flags));
      }
      setRecord(errors, control.id, message);
    }
  }

  return unsafe ? { valid, errors, validities, unsafe: true } : { valid, errors, validities };
}
