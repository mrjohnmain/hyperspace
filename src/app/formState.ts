/**
 * Form state and submission rules, with no site-script or regex execution. Kept separate from
 * constraint validation so rooms can create, edit, reset and submit forms without loading QuickJS.
 */
import {
  FormBlock,
  FormControl,
  FormControlRuntime,
  FormRuntime,
} from '../site/model.ts';

const INPUT_TEXT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'password']);
export const BUTTON_INPUT_TYPES = new Set(['submit', 'image', 'reset', 'button']);
const KNOWN_INPUT_TYPES = new Set([
  'hidden', 'text', 'search', 'email', 'url', 'tel', 'password',
  'date', 'datetime-local', 'month', 'week', 'time', 'number', 'range', 'color',
  'checkbox', 'radio', 'file', 'submit', 'image', 'reset', 'button',
]);


export function nowMs(): number {
  return Date.now();
}

export function setRecord<T>(record: Record<string, T>, key: string, value: T): void {
  Object.defineProperty(record, key, {
    value,
    enumerable: true,
    configurable: true,
    writable: true,
  });
}

export function makeRecord<T>(): Record<string, T> {
  return {};
}

export function inputType(control: FormControl): string {
  if (control.tag !== 'input') return '';
  const raw = (control.type ?? '').trim().toLowerCase();
  return KNOWN_INPUT_TYPES.has(raw) ? raw : 'text';
}

export function isSelect(control: FormControl): boolean {
  return control.tag === 'select' || control.type === 'select-one' || control.type === 'select-multiple';
}

export function isMultipleSelect(control: FormControl): boolean {
  return control.multiple === true || control.type === 'select-multiple';
}

export function buttonKind(control: FormControl): 'submit' | 'reset' | 'button' | undefined {
  if (control.tag === 'button') {
    const explicit = control.buttonType?.trim().toLowerCase();
    if (explicit === 'submit' || explicit === 'reset' || explicit === 'button') return explicit;
    const type = (control.type ?? '').trim().toLowerCase();
    return type === 'reset' ? 'reset' : type === 'button' ? 'button' : 'submit';
  }
  if (control.tag === 'input') {
    const type = inputType(control);
    if (type === 'submit' || type === 'image') return 'submit';
    if (type === 'reset') return 'reset';
    if (type === 'button') return 'button';
    const explicit = control.buttonType?.trim().toLowerCase();
    return explicit === 'submit' || explicit === 'reset' || explicit === 'button' ? explicit : undefined;
  }
  return undefined;
}

export function isTextLike(control: FormControl): boolean {
  if (control.tag === 'textarea') return true;
  return control.tag === 'input' && INPUT_TEXT_TYPES.has(inputType(control));
}

export function isBarredFromValidation(control: FormControl): boolean {
  if (!control.visible) return true;
  if (control.tag === 'button') return true;
  if (control.tag === 'input') {
    const type = inputType(control);
    if (type === 'hidden' || BUTTON_INPUT_TYPES.has(type)) return true;
  }
  if ((control.tag === 'input' || control.tag === 'textarea') && control.readOnly) return true;
  return false;
}

export function runtimeFor(runtime: FormRuntime | undefined, id: string): FormControlRuntime | undefined {
  if (!runtime || !runtime.controls) return undefined;
  if (!Object.prototype.hasOwnProperty.call(runtime.controls, id)) return undefined;
  return runtime.controls[id];
}

export function enabled(control: FormControl, runtime?: FormRuntime): boolean {
  const state = runtimeFor(runtime, control.id);
  return state ? !state.disabled : !control.disabled;
}

export function checkedState(control: FormControl, runtime?: FormRuntime): boolean {
  const state = runtimeFor(runtime, control.id);
  return state ? Boolean(state.checked) : Boolean(control.checked);
}

export function textState(control: FormControl, runtime?: FormRuntime): string {
  const state = runtimeFor(runtime, control.id);
  if (state) return typeof state.value === 'string' ? state.value : Array.isArray(state.value) ? state.value.join('') : '';
  return control.value ?? '';
}

export function checkboxValue(control: FormControl): string {
  return control.value === undefined || control.value === null ? 'on' : control.value;
}

export interface SelectState {
  indices: number[];
  values: string[];
}

export function indicesForValues(control: FormControl, values: readonly string[]): number[] {
  const options = control.options ?? [];
  if (!options.length) return [];
  const wanted = new Set(values);
  let indices = options
    .map((option, index) => (wanted.has(option.value) ? index : -1))
    .filter((index) => index >= 0);
  if (!isMultipleSelect(control) && indices.length > 1) indices = [indices[indices.length - 1]];
  return indices;
}

export function initialSelectState(control: FormControl): SelectState {
  const options = control.options ?? [];
  let indices: number[] = [];
  if (options.length) {
    indices = options
      .map((option, index) => (option.selected ? index : -1))
      .filter((index) => index >= 0);
    if (!isMultipleSelect(control)) {
      if (indices.length > 1) indices = [indices[indices.length - 1]];
      else if (!indices.length) indices = [0];
    }
    return { indices, values: indices.map((index) => options[index].value) };
  }
  const values = control.value !== undefined && control.value !== '' ? [control.value] : [];
  return { indices: [], values: isMultipleSelect(control) ? values : values.slice(-1) };
}

export function selectState(control: FormControl, runtime?: FormRuntime): SelectState {
  const options = control.options ?? [];
  const state = runtimeFor(runtime, control.id);
  if (!state) return initialSelectState(control);
  let values: string[] = [];
  if (Array.isArray(state.value)) values = state.value.map((value) => String(value));
  else if (typeof state.value === 'string' && state.value !== '') values = [state.value];
  if (!options.length) return { indices: [], values: isMultipleSelect(control) ? values : values.slice(-1) };
  const indices = indicesForValues(control, values);
  return { indices, values: indices.map((index) => options[index].value) };
}

function freshControlRuntime(control: FormControl): FormControlRuntime {
  const select = isSelect(control);
  const checkable = control.tag === 'input' && (inputType(control) === 'checkbox' || inputType(control) === 'radio');
  return {
    value: select ? initialSelectState(control).values : checkable ? checkboxValue(control) : control.value ?? '',
    checked: checkable ? Boolean(control.checked) : false,
    disabled: Boolean(control.disabled),
    customValidity: '',
  };
}

export function createFormRuntime(block: FormBlock): FormRuntime {
  const controls = makeRecord<FormControlRuntime>();
  for (const control of block.controls ?? []) {
    if (!control || typeof control.id !== 'string' || !control.id) continue;
    setRecord(controls, control.id, freshControlRuntime(control));
  }
  return { controls, errors: makeRecord<string>(), status: 'idle' };
}

export function resetFormRuntime(block: FormBlock, runtime: FormRuntime): FormRuntime {
  const fresh = createFormRuntime(block);
  for (const key of Reflect.ownKeys(runtime)) {
    if (key !== 'controls' && key !== 'errors' && key !== 'status') {
      try { Reflect.deleteProperty(runtime, key); } catch { }
    }
  }
  const controls = runtime.controls ?? makeRecord<FormControlRuntime>();
  runtime.controls = controls;
  for (const key of Reflect.ownKeys(controls)) {
    if (!Object.prototype.hasOwnProperty.call(fresh.controls, key as string)) {
      try { Reflect.deleteProperty(controls, key); } catch { }
    }
  }
  for (const [id, freshState] of Object.entries(fresh.controls)) {
    const existing = Object.prototype.hasOwnProperty.call(controls, id) ? controls[id] : undefined;
    if (existing) {
      for (const key of Reflect.ownKeys(existing)) {
        try { Reflect.deleteProperty(existing, key); } catch { }
      }
      Object.assign(existing, freshState);
    } else {
      setRecord(controls, id, freshState);
    }
  }
  const errors = runtime.errors ?? makeRecord<string>();
  runtime.errors = errors;
  for (const key of Reflect.ownKeys(errors)) {
    try { Reflect.deleteProperty(errors, key); } catch { }
  }
  runtime.status = fresh.status;
  return runtime;
}

export function successfulControls(
  block: FormBlock,
  runtime: FormRuntime,
  submitterId?: string,
): Array<{ name: string; value: string }> {
  const out: Array<{ name: string; value: string }> = [];
  for (const control of block.controls ?? []) {
    if (!control || !control.name) continue;
    if (!enabled(control, runtime)) continue;
    const kind = buttonKind(control);
    if (kind) {
      if (kind !== 'submit' || submitterId === undefined || control.id !== submitterId) continue;
      out.push({ name: control.name, value: control.value ?? '' });
      continue;
    }
    if (isSelect(control)) {
      const state = selectState(control, runtime);
      const options = control.options ?? [];
      if (options.length) {
        for (const index of state.indices) {
          const option = options[index];
          if (!option || option.disabled) continue;
          out.push({ name: control.name, value: option.value });
        }
      } else {
        for (const value of state.values) out.push({ name: control.name, value });
      }
      continue;
    }
    const type = inputType(control);
    if (control.tag === 'input' && (type === 'checkbox' || type === 'radio')) {
      if (!checkedState(control, runtime)) continue;
      out.push({ name: control.name, value: checkboxValue(control) });
      continue;
    }
    const raw = textState(control, runtime);
    out.push({ name: control.name, value: control.tag === 'textarea' ? normalizeTextareaValue(raw) : raw });
  }
  return out;
}

export function normalizeTextareaValue(value: string): string {
  return value.replace(/\r\n|[\r\n]/g, '\r\n');
}

