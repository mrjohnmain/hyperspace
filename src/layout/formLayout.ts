import { blend, contrast, ensureContrast, readableOn } from '../site/color';
import type { FormBlock, FormControl, FormFieldset, FormOption, Palette, Shadow } from '../site/model';
import { BODY_TEXT_PX } from './scale';
import { fontCss, layoutRuns, type Measure } from './text';

export const SINGLE_SELECT_LIST_MAX = 8;
export const MULTI_SELECT_LIST_MAX = 10;

export interface FormTextLine {
  text: string;
  x: number;
  y: number;
  width: number;
  font: string;
  color: string;
  height: number;
}

export interface FormRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FormFont {
  font: string;
  size: number;
  family: string;
  weight: number;
  italic: boolean;
}

export interface FormChrome {
  fonts: {
    heading: FormFont;
    action: FormFont;
    group: FormFont;
    label: FormFont;
    hint: FormFont;
    value: FormFont;
    option: FormFont;
    button: FormFont;
    status: FormFont;
  };
  colors: {
    panel: string;
    edge: string;
    heading: string;
    action: string;
    group: string;
    label: string;
    hint: string;
    field: string;
    fieldText: string;
    placeholder: string;
    border: string;
    focus: string;
    caret: string;
    accent: string;
    accentFill: string;
    accentText: string;
    secondaryFill: string;
    secondaryText: string;
    disabledField: string;
    disabledText: string;
    error: string;
    success: string;
  };
}

export interface FormItemBase {
  x: number;
  y: number;
  width: number;
  height: number;
  formId: string;
  chrome: FormChrome;
}

export interface FormHeadingItem extends FormItemBase {
  type: 'form-heading';
  text: string;
  continued: boolean;
  lines: FormTextLine[];
}

export interface FormActionItem extends FormItemBase {
  type: 'form-action';
  text: string;
  font: string;
  color: string;
}

export interface FormGroupItem extends FormItemBase {
  type: 'form-group';
  fieldsetId: string;
  legend: string;
  text: string;
  disabled: boolean;
  lines: FormTextLine[];
  stateLabel?: string;
  stateFont?: string;
  stateColor?: string;
  stateWidth?: number;
}

export interface FormNoteItem extends FormItemBase {
  type: 'form-note';
  noteKind: 'hidden' | 'issue' | 'empty';
  controlId?: string;
  text: string;
  lines: FormTextLine[];
}

export interface FormStatusItem extends FormItemBase {
  type: 'form-status';
  lines: number;
}

export type FormControlKind = 'text' | 'textarea' | 'choice' | 'select' | 'button' | 'unsupported';
export type FormButtonIntent = 'submit' | 'reset' | 'button';
export type FormSelectMode = 'list' | 'cycle' | 'summary' | 'empty';

export interface FormOptionLayout {
  index: number;
  x: number;
  y: number;
  width: number;
  height: number;
  box: FormRect;
  labelX: number;
  labelY: number;
  labelWidth: number;
  font: string;
  text: string;
}

export interface FormControlItem extends FormItemBase {
  type: 'form-control';
  controlId: string;
  kind: FormControlKind;
  label: string;
  lines: FormTextLine[];
  hintLines: FormTextLine[];
  requiredMarker?: { x: number; y: number; width: number; height: number; font: string; color: string };
  box?: FormRect;
  choiceBox?: FormRect;
  choiceX?: number;
  options?: FormOptionLayout[];
  selectMode?: FormSelectMode;
  note?: string;
  noteLines?: FormTextLine[];
  buttonIntent?: FormButtonIntent;
  buttonLabel?: string;
  stateLabel?: string;
  stateFont: string;
  stateColor: string;
  stateDisabledColor: string;
}

export type FormItem = FormHeadingItem | FormActionItem | FormGroupItem | FormNoteItem | FormStatusItem | FormControlItem;

export type FormHotspotKind = 'text' | 'choice' | 'option' | 'select' | 'button' | 'reset';

export interface FormHotspot {
  x: number;
  y: number;
  width: number;
  height: number;
  formId: string;
  controlId: string;
  kind: FormHotspotKind;
  optionIndex?: number;
  label: string;
}

export interface FormLayoutRow {
  height: number;
  make(y: number): { items: FormItem[]; formHotspots: FormHotspot[] };
}

export interface FormPanelSpec {
  color: string;
  edge: string;
  radius: number;
  shadow?: Shadow;
}

export interface FormLayout {
  rows: FormLayoutRow[];
  repeatRows: FormLayoutRow[];
  chrome: FormChrome;
  panel: FormPanelSpec;
}

const LINE_HEIGHT = 1.17;
const HEADING_MAX_LINES = 3;
const LABEL_MAX_LINES = 2;
const HINT_MAX_LINES = 2;
const NOTE_MAX_LINES = 2;
const INDENT = Math.round(BODY_TEXT_PX * 0.86);
const PAD_TOP = Math.round(BODY_TEXT_PX * 0.42);
const PAD_BOTTOM = Math.round(BODY_TEXT_PX * 0.42);
const BOX_GAP = Math.round(BODY_TEXT_PX * 0.24);
const HINT_GAP = Math.round(BODY_TEXT_PX * 0.12);
const INPUT_H = Math.round(BODY_TEXT_PX * 1.66);
const OPTION_H = Math.round(BODY_TEXT_PX * 1.10);
const OPTION_BOX = Math.round(BODY_TEXT_PX * 0.74);
const CHOICE_BOX = Math.round(BODY_TEXT_PX * 0.72);
const CHOICE_GAP = Math.round(BODY_TEXT_PX * 0.42);
const BUTTON_H = Math.round(BODY_TEXT_PX * 1.82);
const STATUS_H = Math.round(BODY_TEXT_PX * 2.18);
const REQUIREMENT_MAX = 96;

const singleLine = (text: string) => text.replace(/\s+/g, ' ').trim();
const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));

function fontSpec(family: string, size: number, weight: number, italic = false): FormFont {
  return { font: fontCss({ fontFamily: family, fontWeight: weight, italic }, size), size, family, weight, italic };
}

function representativeSurface(block: FormBlock, posterBg: string): string {
  if (block.box?.filled) {
    const surface = block.box.surface;
    if (surface.gradient) {
      const stops = surface.gradient.stops;
      return stops[Math.floor(stops.length / 2)]?.color ?? surface.color;
    }
    return surface.color;
  }
  return block.background ?? posterBg;
}

function fillStyle(requested: string, panel: string): { fill: string; text: string } {
  let fill = requested;
  if (contrast(fill, panel) < 1.45) fill = ensureContrast(fill, panel, 1.45);
  let text = readableOn(fill);
  if (contrast(text, fill) < 4.5) {
    for (let i = 0; i < 12 && contrast(text, fill) < 4.5; i++) fill = blend(fill, text, 0.16);
    text = readableOn(fill);
    if (contrast(text, fill) < 4.5) text = contrast('#ffffff', fill) >= contrast('#000000', fill) ? '#ffffff' : '#000000';
  }
  return { fill, text };
}

function chromeFor(block: FormBlock, palette: Palette, posterBg: string, headingFamily: string, bodyFamily: string): { chrome: FormChrome; panel: FormPanelSpec } {
  const base = representativeSurface(block, posterBg);
  const tint = ensureContrast(palette.accent || palette.link || palette.text, base, 1.18);
  const panel = blend(base, tint, 0.1);
  const edge = ensureContrast(blend(panel, palette.text, 0.30), panel, 1.65);
  const field = blend(panel, palette.text, 0.105);
  const disabledField = blend(panel, palette.text, 0.055);
  const label = ensureContrast(palette.text, panel, 4.5);
  const heading = ensureContrast(palette.heading || palette.text, panel, 4.5);
  const hint = ensureContrast(blend(palette.text, panel, 0.30), panel, 4.5);
  const fieldText = ensureContrast(palette.text, field, 4.5);
  const placeholder = ensureContrast(blend(palette.text, field, 0.42), field, 3.6);
  const disabledText = ensureContrast(blend(palette.text, disabledField, 0.48), disabledField, 3.1);
  const border = ensureContrast(blend(field, palette.text, 0.42), field, 2.25);
  const focus = ensureContrast(palette.link || palette.accent || palette.text, field, 3.25);
  const accent = ensureContrast(palette.accent || palette.link || palette.text, field, 2.25);
  const accentStyle = fillStyle(palette.accent || palette.link || palette.text, panel);
  const secondaryFill = blend(panel, palette.text, 0.17);
  const secondaryStyle = fillStyle(secondaryFill, panel);
  const error = ensureContrast('#cf3f3f', field, 3.8);
  const success = ensureContrast('#27844a', panel, 3.8);
  const chrome: FormChrome = {
    fonts: {
      heading: fontSpec(headingFamily, BODY_TEXT_PX * 1.52, 760),
      action: fontSpec(bodyFamily, BODY_TEXT_PX * 0.64, 600),
      group: fontSpec(headingFamily, BODY_TEXT_PX * 0.84, 740),
      label: fontSpec(bodyFamily, BODY_TEXT_PX * 0.78, 650),
      hint: fontSpec(bodyFamily, BODY_TEXT_PX * 0.58, 450, true),
      value: fontSpec(bodyFamily, BODY_TEXT_PX * 0.78, 450),
      option: fontSpec(bodyFamily, BODY_TEXT_PX * 0.74, 500),
      button: fontSpec(bodyFamily, BODY_TEXT_PX * 0.80, 720),
      status: fontSpec(bodyFamily, BODY_TEXT_PX * 0.64, 560),
    },
    colors: {
      panel,
      edge,
      heading,
      action: hint,
      group: ensureContrast(palette.heading || palette.text, panel, 4.5),
      label,
      hint,
      field,
      fieldText,
      placeholder,
      border,
      focus,
      caret: fieldText,
      accent,
      accentFill: accentStyle.fill,
      accentText: accentStyle.text,
      secondaryFill: secondaryStyle.fill,
      secondaryText: secondaryStyle.text,
      disabledField,
      disabledText,
      error,
      success,
    },
  };
  return {
    chrome,
    panel: {
      color: panel,
      edge,
      radius: Math.min(Math.max(0, block.box?.radiusPx ?? 16), 28),
      ...(block.box?.shadow ? { shadow: { ...block.box.shadow } } : {}),
    },
  };
}

export function formActionText(form: FormBlock): string {
  const method = singleLine(form.method || 'get').toUpperCase() || 'GET';
  try {
    const url = new URL(form.action);
    if ((url.protocol === 'http:' || url.protocol === 'https:') && url.host) {
      return `${method} ${url.host}${url.pathname || '/'}`;
    }
  } catch {
    return `${method} unavailable`;
  }
  return `${method} unavailable`;
}

export function isMultipleSelect(control: FormControl): boolean {
  return control.multiple ?? control.type === 'select-multiple';
}

export function selectPresentation(control: FormControl): { mode: FormSelectMode; options: FormOption[]; multiple: boolean } {
  const options = control.options ?? [];
  const multiple = isMultipleSelect(control);
  if (!options.length) return { mode: 'empty', options, multiple };
  if (multiple) return { mode: options.length <= MULTI_SELECT_LIST_MAX ? 'list' : 'summary', options, multiple };
  return { mode: options.length <= SINGLE_SELECT_LIST_MAX ? 'list' : 'cycle', options, multiple };
}

export function isHiddenControl(control: FormControl): boolean {
  return !control.visible || control.type.toLowerCase() === 'hidden';
}

export function isButtonLike(control: FormControl): boolean {
  const type = control.type.toLowerCase();
  return control.tag === 'button' || !!control.buttonType || type === 'submit' || type === 'reset' || type === 'button' || type === 'image';
}

export function isChoiceControl(control: FormControl): boolean {
  const type = control.type.toLowerCase();
  return type === 'checkbox' || type === 'radio';
}

export function isUnavailableControl(control: FormControl): boolean {
  const type = control.type.toLowerCase();
  return type === 'password' || type === 'file';
}

export function controlKind(control: FormControl): FormControlKind {
  if (isUnavailableControl(control)) return 'unsupported';
  if (control.tag === 'textarea' || control.type.toLowerCase() === 'textarea') return 'textarea';
  if (control.tag === 'select' || control.type.toLowerCase().startsWith('select')) return 'select';
  if (isButtonLike(control)) return 'button';
  if (isChoiceControl(control)) return 'choice';
  return 'text';
}

export function buttonIntent(control: FormControl): FormButtonIntent {
  if (control.buttonType) return control.buttonType;
  const type = control.type.toLowerCase();
  return type === 'reset' ? 'reset' : type === 'button' ? 'button' : 'submit';
}

function fieldsetFor(form: FormBlock, control: FormControl): FormFieldset | undefined {
  return control.fieldset ? form.fieldsets.find((f) => f.id === control.fieldset) : undefined;
}

export interface ResolvedFormControlState {
  disabled: boolean;
  readOnly: boolean;
  checked: boolean;
  text: string;
  selected: Set<string>;
  error: string;
  focused: boolean;
  caret?: number;
}

export function resolveControlState(form: FormBlock, control: FormControl): ResolvedFormControlState {
  const fs = fieldsetFor(form, control);
  const runtime = form.runtime;
  const rt = runtime?.controls?.[control.id];
  const disabled = !!fs?.disabled || (rt ? !!rt.disabled : !!control.disabled);
  const readOnly = !!control.readOnly;
  const checked = rt ? !!rt.checked : !!control.checked;
  let text = control.value;
  if (rt && typeof rt.value === 'string') text = rt.value;
  const selected = new Set<string>();
  const options = control.options ?? [];
  const multiple = isMultipleSelect(control);
  if (rt && rt.value !== undefined) {
    if (Array.isArray(rt.value)) rt.value.forEach((value) => selected.add(String(value)));
    else if (typeof rt.value === 'string') selected.add(rt.value);
  } else {
    options.forEach((option) => { if (option.selected) selected.add(option.value); });
    if (!selected.size && !multiple && options.length) selected.add(options[0].value);
  }
  const errors = runtime?.errors;
  const errorFromMap = errors?.[control.id];
  const custom = rt?.customValidity?.trim();
  const error = (typeof errorFromMap === 'string' && errorFromMap.trim()) || custom || '';
  const focused = runtime?.focus === control.id;
  const rawCaret = focused && typeof runtime?.caret === 'number' && Number.isFinite(runtime.caret) ? runtime.caret : undefined;
  const caret = rawCaret === undefined ? undefined : clamp(Math.trunc(rawCaret), 0, text.length);
  return { disabled, readOnly, checked, text, selected, error, focused, ...(caret !== undefined ? { caret } : {}) };
}

export function interactiveFormControl(form: FormBlock, control: FormControl): boolean {
  if (isHiddenControl(control) || isUnavailableControl(control)) return false;
  const state = resolveControlState(form, control);
  if (state.disabled || state.readOnly) return false;
  if (controlKind(control) === 'select') return selectPresentation(control).mode !== 'empty';
  return true;
}

export function hitTestFormPage(page: { forms?: FormBlock[]; formHotspots?: FormHotspot[] }, x: number, y: number): FormHotspot | null {
  const forms = new Map((page.forms ?? []).map((form) => [form.id, form]));
  const spots = page.formHotspots ?? [];
  for (let i = spots.length - 1; i >= 0; i--) {
    const spot = spots[i];
    if (x < spot.x || x > spot.x + spot.width || y < spot.y || y > spot.y + spot.height) continue;
    const form = forms.get(spot.formId);
    const control = form?.controls.find((c) => c.id === spot.controlId);
    if (!form || !control || !interactiveFormControl(form, control)) continue;
    if (spot.kind === 'option') {
      const option = spot.optionIndex === undefined ? undefined : control.options?.[spot.optionIndex];
      if (!option || option.disabled || controlKind(control) !== 'select') continue;
      if (selectPresentation(control).mode !== 'list') continue;
    } else if (spot.kind === 'select') {
      const mode = selectPresentation(control).mode;
      if (controlKind(control) !== 'select' || (mode !== 'cycle' && mode !== 'summary')) continue;
    } else if (spot.kind === 'choice') {
      if (!isChoiceControl(control)) continue;
    } else if (spot.kind === 'text') {
      const kind = controlKind(control);
      if (kind !== 'text' && kind !== 'textarea') continue;
    } else if (spot.kind === 'button' || spot.kind === 'reset') {
      if (controlKind(control) !== 'button' || (buttonIntent(control) === 'reset') !== (spot.kind === 'reset')) continue;
    }
    return spot;
  }
  return null;
}

function truncateText(text: string, font: string, width: number, measure: Measure): string {
  const clean = singleLine(text);
  if (!clean || measure(clean, font) <= width) return clean;
  const ellipsis = '…';
  if (measure(ellipsis, font) > width) return '';
  const chars = Array.from(clean);
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (measure(chars.slice(0, mid).join('').trimEnd() + ellipsis, font) <= width) lo = mid;
    else hi = mid - 1;
  }
  const kept = chars.slice(0, lo).join('').trimEnd();
  return kept ? kept + ellipsis : ellipsis;
}

interface WrapResult {
  lines: FormTextLine[];
  height: number;
}

function wrapLines(text: string, font: FormFont, color: string, width: number, top: number, maxLines: number, measure: Measure, lineHeight = LINE_HEIGHT): WrapResult {
  const clean = singleLine(text);
  if (!clean || width <= 0 || maxLines <= 0) return { lines: [], height: 0 };
  const style = { color, fontFamily: font.family, fontSizePx: font.size, fontWeight: font.weight, italic: font.italic, lineHeight };
  const laid = layoutRuns([{ text: clean, style }], { width, measure, sizeFor: () => font.size, colorFor: () => color, lineHeight });
  let lines = laid.map((line) => line.fragments.map((f) => f.text).join(''));
  if (lines.length > maxLines) {
    const kept = lines.slice(0, maxLines - 1);
    const rest = lines.slice(maxLines - 1).join(' ');
    kept.push(truncateText(rest, font.font, width, measure));
    lines = kept;
  }
  const lh = font.size * lineHeight;
  const out = lines.map((line, i) => ({ text: line, x: 0, y: top + i * lh + lh * 0.76, width: measure(line, font.font), font: font.font, color, height: lh }));
  return { lines: out, height: lines.length * lh };
}

function blockLines(lines: FormTextLine[], x: number, y?: number): FormTextLine[] {
  return lines.map((line) => ({ ...line, x: line.x + x, ...(y === undefined ? {} : { y: line.y + y }) }));
}

function displayLabel(control: FormControl): string {
  const label = singleLine(control.label);
  if (label) return label;
  const kind = controlKind(control);
  if (kind === 'button') return buttonIntent(control) === 'submit' ? 'Submit' : 'Button';
  if (kind === 'select') return 'Choice';
  if (kind === 'choice') return control.type === 'radio' ? 'Option' : 'Checkbox';
  if (kind === 'textarea') return 'Text';
  return 'Field';
}

function requirementHint(control: FormControl): string {
  const kind = controlKind(control);
  if (kind === 'unsupported' || kind === 'button' || kind === 'select' || kind === 'choice') return '';
  const parts: string[] = [];
  if (control.minLength !== undefined) parts.push(`Min ${control.minLength} characters`);
  if (control.maxLength !== undefined) parts.push(`Max ${control.maxLength} characters`);
  if (kind === 'text' || kind === 'textarea') {
    const type = control.type.toLowerCase();
    if ((type === 'number' || type === 'range') && (control.min || control.max)) {
      if (control.min && control.max) parts.push(`Range ${control.min} to ${control.max}`);
      else if (control.min) parts.push(`Min ${control.min}`);
      else if (control.max) parts.push(`Max ${control.max}`);
    } else {
      if (control.min) parts.push(`Min ${control.min}`);
      if (control.max) parts.push(`Max ${control.max}`);
    }
    if (control.step) parts.push(`Step ${control.step}`);
    if (control.pattern) parts.push(`Pattern ${control.pattern.length > 48 ? `${control.pattern.slice(0, 47)}…` : control.pattern}`);
  }
  const hint = parts.join(' · ');
  return hint.length > REQUIREMENT_MAX ? `${hint.slice(0, REQUIREMENT_MAX - 1).trimEnd()}…` : hint;
}

function unsupportedMessage(form: FormBlock, control: FormControl): string {
  const type = control.type.toLowerCase();
  const re = type === 'password' ? /password/i : /file/i;
  const fromBlock = form.unsupported?.find((message) => re.test(message));
  if (fromBlock) return singleLine(fromBlock);
  return type === 'password' ? 'Password fields aren’t supported in this Alpha.' : 'File uploads aren’t supported in this Alpha.';
}

function noteLinesFor(chrome: FormChrome, text: string, width: number, top: number, measure: Measure, color = chrome.colors.hint): WrapResult {
  return wrapLines(text, chrome.fonts.hint, color, width, top, NOTE_MAX_LINES, measure, 1.18);
}

function actionLine(chrome: FormChrome, form: FormBlock, width: number, top: number, measure: Measure): { text: string; line?: FormTextLine; height: number } {
  const font = chrome.fonts.action;
  const text = truncateText(formActionText(form), font.font, width, measure);
  const line: FormTextLine = { text, x: 0, y: top + font.size * 0.86, width: measure(text, font.font), font: font.font, color: chrome.colors.action, height: font.size * 1.16 };
  return { text, line, height: font.size * 1.16 };
}

function formLabel(form: FormBlock): string {
  return singleLine(form.label) || 'Form';
}

function headingItem(block: FormBlock, chrome: FormChrome, x: number, width: number, top: number, continued: boolean, measure: Measure): { item: FormHeadingItem; height: number } {
  const label = formLabel(block);
  const visible = continued ? `${label} (continued)` : label;
  let chosen = chrome.fonts.heading;
  const sizes: number[] = [];
  for (let s = BODY_TEXT_PX * 1.52; s >= BODY_TEXT_PX * 0.96; s -= BODY_TEXT_PX * 0.08) sizes.push(s);
  for (const size of sizes) {
    const font = fontSpec(chosen.family, size, chosen.weight, chosen.italic);
    const style = { color: chrome.colors.heading, fontFamily: font.family, fontSizePx: size, fontWeight: font.weight, italic: font.italic, lineHeight: 1.08 };
    const lines = layoutRuns([{ text: visible, style }], { width, measure, sizeFor: () => size, colorFor: () => chrome.colors.heading, lineHeight: 1.08 });
    chosen = font;
    if (lines.length <= HEADING_MAX_LINES) break;
  }
  let displayed = visible;
  const lineCount = (text: string) => {
    const style = { color: chrome.colors.heading, fontFamily: chosen.family, fontSizePx: chosen.size, fontWeight: chosen.weight, italic: chosen.italic, lineHeight: 1.08 };
    return layoutRuns([{ text, style }], { width, measure, sizeFor: () => chosen.size, colorFor: () => chrome.colors.heading, lineHeight: 1.08 }).length;
  };
  if (continued && lineCount(visible) > HEADING_MAX_LINES) {
    let lo = 0;
    let hi = Array.from(label).length;
    const candidate = (count: number) => `${Array.from(label).slice(0, count).join('').trimEnd()}… (continued)`;
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2);
      if (lineCount(candidate(mid)) <= HEADING_MAX_LINES) lo = mid;
      else hi = mid - 1;
    }
    displayed = candidate(lo);
  }
  const wrapped = wrapLines(displayed, chosen, chrome.colors.heading, width, top, HEADING_MAX_LINES, measure, 1.08);
  return {
    item: { type: 'form-heading', x, y: 0, width, height: wrapped.height, formId: block.id, chrome, text: displayed, continued, lines: blockLines(wrapped.lines, 0) },
    height: wrapped.height,
  };
}

function detailAndRequirements(control: FormControl, presentation: { mode: FormSelectMode; options: FormOption[]; multiple: boolean }): string[] {
  const paras: string[] = [];
  const detail = singleLine(control.detail ?? '');
  if (detail && detail !== singleLine(control.label)) paras.push(detail);
  const req = requirementHint(control);
  if (req) paras.push(req);
  if (controlKind(control) === 'select') {
    const n = presentation.options.length;
    if (presentation.mode === 'cycle') paras.push(`${n} choices · Activate to cycle choices`);
    else if (presentation.mode === 'summary') paras.push(`${n} choices`);
    else if (presentation.mode === 'empty') paras.push('No choices available');
  }
  return paras;
}

function buildControl(form: FormBlock, control: FormControl, chrome: FormChrome, x: number, width: number, measure: Measure): { item: FormControlItem; height: number; hotspots: FormHotspot[] } {
  const kind = controlKind(control);
  const presentation = kind === 'select' ? selectPresentation(control) : { mode: 'empty' as FormSelectMode, options: [], multiple: false };
  const label = displayLabel(control);
  const required = !!control.required;
  const reqWidth = required ? measure('*', chrome.fonts.label.font) + Math.round(BODY_TEXT_PX * 0.24) : 0;
  const stateReserve = kind === 'choice'
    ? Math.max(measure('Disabled', chrome.fonts.hint.font), measure('Read only', chrome.fonts.hint.font)) + Math.round(BODY_TEXT_PX * 0.34)
    : 0;
  const choiceIndent = kind === 'choice' ? CHOICE_BOX + CHOICE_GAP : 0;
  const labelWidth = Math.max(24, width - choiceIndent - reqWidth - stateReserve);
  const lines = kind === 'button' ? [] : blockLines(wrapLines(label, chrome.fonts.label, chrome.colors.label, labelWidth, PAD_TOP, LABEL_MAX_LINES, measure, 1.16).lines, choiceIndent);
  const labelHeight = kind === 'button' ? 0 : wrapLines(label, chrome.fonts.label, chrome.colors.label, labelWidth, PAD_TOP, LABEL_MAX_LINES, measure, 1.16).height;
  let requiredMarker: FormControlItem['requiredMarker'];
  if (required && kind !== 'button' && lines.length) {
    const last = lines[lines.length - 1];
    requiredMarker = { x: last.x + last.width + Math.round(BODY_TEXT_PX * 0.22), y: last.y, width: measure('*', chrome.fonts.label.font), height: last.height, font: chrome.fonts.label.font, color: chrome.colors.error };
  }
  const hintX = kind === 'choice' ? choiceIndent : 0;
  const hintWidth = Math.max(24, width - hintX);
  const hintParas = kind === 'unsupported' ? [] : detailAndRequirements(control, presentation);
  const hintLines: FormTextLine[] = [];
  let hintHeight = 0;
  if (hintParas.length && kind !== 'button') {
    let top = PAD_TOP + labelHeight + HINT_GAP;
    hintParas.forEach((para, i) => {
      const wrapped = wrapLines(para, chrome.fonts.hint, chrome.colors.hint, hintWidth, top, i === 0 ? HINT_MAX_LINES : 1, measure, 1.14);
      hintLines.push(...blockLines(wrapped.lines, hintX));
      hintHeight += wrapped.height;
      top += wrapped.height;
    });
    if (hintLines.length) hintHeight += HINT_GAP;
  }
  const contentTop = PAD_TOP + labelHeight + hintHeight + (kind === 'button' ? 0 : BOX_GAP);
  const itemFieldset = fieldsetFor(form, control);
  const defaultDisabled = !!control.disabled || !!itemFieldset?.disabled;
  const defaultStateLabel = defaultDisabled ? 'Disabled' : control.readOnly ? 'Read only' : undefined;
  const itemBase = {
    type: 'form-control' as const,
    x,
    width,
    formId: form.id,
    chrome,
    controlId: control.id,
    kind,
    label,
    lines,
    hintLines,
    ...(requiredMarker ? { requiredMarker } : {}),
    stateFont: chrome.fonts.hint.font,
    stateColor: chrome.colors.hint,
    stateDisabledColor: chrome.colors.disabledText,
    ...(defaultStateLabel ? { stateLabel: defaultStateLabel } : {}),
  };
  const hotspots: FormHotspot[] = [];
  if (kind === 'text' || kind === 'textarea') {
    const rows = kind === 'textarea' ? clamp(Math.round(control.rows ?? 2), 2, 6) : 1;
    const lineH = chrome.fonts.value.size * 1.24;
    const boxH = kind === 'textarea' ? Math.round(rows * lineH + BODY_TEXT_PX * 0.72) : INPUT_H;
    const box: FormRect = { x: 0, y: contentTop, width, height: boxH };
    const item: FormControlItem = { ...itemBase, y: 0, height: box.y + box.height + PAD_BOTTOM, box };
    hotspots.push({ x: x + box.x, y: box.y, width: box.width, height: boxH, formId: form.id, controlId: control.id, kind: 'text', label });
    return { item, height: item.height, hotspots };
  }
  if (kind === 'choice') {
    const choiceBox: FormRect = { x: 0, y: PAD_TOP + Math.max(0, (chrome.fonts.label.size * 1.16 - CHOICE_BOX) / 2), width: CHOICE_BOX, height: CHOICE_BOX };
    const bottom = Math.max(contentTop - BOX_GAP, choiceBox.y + CHOICE_BOX);
    const hintBottom = hintLines.length ? Math.max(...hintLines.map((line) => line.y + line.height * 0.30)) : 0;
    const height = Math.max(bottom, hintBottom) + PAD_BOTTOM;
    const item: FormControlItem = { ...itemBase, y: 0, height, choiceBox, choiceX: choiceIndent };
    hotspots.push({ x, y: 0, width, height, formId: form.id, controlId: control.id, kind: 'choice', label });
    return { item, height, hotspots };
  }
  if (kind === 'select') {
    if (presentation.mode === 'list') {
      const optionTop = PAD_TOP + labelHeight + hintHeight + BOX_GAP;
      const options: FormOptionLayout[] = presentation.options.map((option, index) => {
        const y = optionTop + index * OPTION_H;
        const labelWidthText = Math.max(12, width - (OPTION_BOX + Math.round(BODY_TEXT_PX * 0.42)) - Math.round(BODY_TEXT_PX * 0.35));
        return {
          index,
          x: 0,
          y,
          width,
          height: OPTION_H,
          box: { x: Math.round(BODY_TEXT_PX * 0.32), y: y + (OPTION_H - OPTION_BOX) / 2, width: OPTION_BOX, height: OPTION_BOX },
          labelX: Math.round(BODY_TEXT_PX * 0.32) + OPTION_BOX + Math.round(BODY_TEXT_PX * 0.42),
          labelY: y + OPTION_H * 0.68,
          labelWidth: labelWidthText,
          font: chrome.fonts.option.font,
          text: truncateText(option.label || option.value, chrome.fonts.option.font, labelWidthText, measure),
        };
      });
      const height = optionTop + options.length * OPTION_H + PAD_BOTTOM;
      const item: FormControlItem = { ...itemBase, y: 0, height, options, selectMode: 'list' };
      presentation.options.forEach((option, index) => {
        const opt = options[index];
        hotspots.push({ x: x + opt.x, y: opt.y, width: opt.width, height: opt.height, formId: form.id, controlId: control.id, kind: 'option', optionIndex: index, label: singleLine(option.label || option.value) || `Option ${index + 1}` });
      });
      return { item, height, hotspots };
    }
    const boxH = INPUT_H;
    const box: FormRect = { x: 0, y: contentTop, width, height: boxH };
    const item: FormControlItem = { ...itemBase, y: 0, height: box.y + box.height + PAD_BOTTOM, box, selectMode: presentation.mode };
    if (presentation.mode !== 'empty') hotspots.push({ x: x + box.x, y: box.y, width: box.width, height: boxH, formId: form.id, controlId: control.id, kind: 'select', label });
    return { item, height: item.height, hotspots };
  }
  if (kind === 'button') {
    const intent = buttonIntent(control);
    const detail = singleLine(control.detail ?? '');
    let hint: FormTextLine[] = [];
    let detailHeight = 0;
    if (detail && detail !== label) {
      const wrapped = wrapLines(detail, chrome.fonts.hint, chrome.colors.hint, width, PAD_TOP + BUTTON_H + HINT_GAP, 1, measure, 1.14);
      hint = wrapped.lines;
      detailHeight = wrapped.height + HINT_GAP;
    }
    const box: FormRect = { x: 0, y: PAD_TOP, width, height: BUTTON_H };
    const item: FormControlItem = { ...itemBase, y: 0, height: box.y + box.height + detailHeight + PAD_BOTTOM, box, hintLines: hint, buttonIntent: intent, buttonLabel: label, lines: [] };
    hotspots.push({ x: x + box.x, y: box.y, width: box.width, height: BUTTON_H, formId: form.id, controlId: control.id, kind: intent === 'reset' ? 'reset' : 'button', label });
    return { item, height: item.height, hotspots };
  }
  const note = unsupportedMessage(form, control);
  let top = PAD_TOP + labelHeight + HINT_GAP;
  const detail = singleLine(control.detail ?? '');
  const noteHint: FormTextLine[] = [];
  if (detail && detail !== label) {
    const wrapped = wrapLines(detail, chrome.fonts.hint, chrome.colors.hint, width, top, 1, measure, 1.14);
    noteHint.push(...wrapped.lines);
    top += wrapped.height;
  }
  const noteBoxY = top + (noteHint.length ? HINT_GAP : 0);
  const noteWrapped = wrapLines(note, chrome.fonts.hint, chrome.colors.label, Math.max(24, width - Math.round(BODY_TEXT_PX * 0.72)), noteBoxY + Math.round(BODY_TEXT_PX * 0.28), 2, measure, 1.18);
  const boxH = noteWrapped.height + Math.round(BODY_TEXT_PX * 0.62);
  const box: FormRect = { x: 0, y: noteBoxY, width, height: boxH };
  const item: FormControlItem = { ...itemBase, y: 0, height: box.y + box.height + PAD_BOTTOM, box, hintLines: noteHint, note, noteLines: blockLines(noteWrapped.lines, Math.round(BODY_TEXT_PX * 0.36)) };
  return { item, height: item.height, hotspots: [] };
}

function headingRow(block: FormBlock, chrome: FormChrome, x: number, width: number, measure: Measure, continued: boolean): FormLayoutRow {
  const top = PAD_TOP;
  const { item: heading, height: headingHeight } = headingItem(block, chrome, x, width, top, continued, measure);
  const actionY = top + headingHeight + Math.round(BODY_TEXT_PX * 0.22);
  const action = actionLine(chrome, block, width, actionY, measure);
  const actionItem: FormActionItem = { type: 'form-action', x, y: 0, width, height: actionY + action.height + PAD_BOTTOM, formId: block.id, chrome, text: action.text, font: chrome.fonts.action.font, color: chrome.colors.action };
  heading.height = headingHeight + top;
  const height = actionY + action.height + PAD_BOTTOM;
  const items: FormItem[] = [heading, actionItem];
  return rowOf(height, items, []);
}

function rowOf(height: number, items: FormItem[], hotspots: FormHotspot[]): FormLayoutRow {
  const h = Math.ceil(height);
  return {
    height: h,
    make(y: number) {
      return {
        items: items.map((item) => ({ ...item, y: y + item.y })),
        formHotspots: hotspots.map((spot) => ({ ...spot, y: y + spot.y })),
      };
    },
  };
}

function noteRow(block: FormBlock, chrome: FormChrome, x: number, width: number, measure: Measure, kind: FormNoteItem['noteKind'], text: string, controlId?: string): FormLayoutRow {
  const top = Math.round(BODY_TEXT_PX * 0.24);
  const wrapped = noteLinesFor(chrome, text, Math.max(24, width - 12), top, measure);
  const item: FormNoteItem = { type: 'form-note', x, y: 0, width, height: wrapped.height + top + Math.round(BODY_TEXT_PX * 0.24), formId: block.id, chrome, noteKind: kind, ...(controlId ? { controlId } : {}), text: singleLine(text), lines: wrapped.lines };
  return rowOf(item.height, [item], []);
}

function groupFor(block: FormBlock, control: FormControl, chrome: FormChrome, x: number, width: number, measure: Measure): { item?: FormGroupItem; height: number; fieldset?: FormFieldset } {
  const fieldset = fieldsetFor(block, control);
  if (!fieldset) return { height: 0 };
  const legend = singleLine(fieldset.legend ?? '');
  const disabled = !!fieldset.disabled;
  const text = legend || (disabled ? 'Disabled group' : '');
  if (!text) return { height: 0, fieldset };
  const top = PAD_TOP;
  const stateLabel = disabled ? 'Disabled' : undefined;
  const stateFont = chrome.fonts.hint.font;
  const stateColor = chrome.colors.disabledText;
  const stateWidth = stateLabel ? measure(stateLabel, stateFont) + Math.round(BODY_TEXT_PX * 0.3) : 0;
  const wrapped = wrapLines(text, chrome.fonts.group, disabled ? chrome.colors.disabledText : chrome.colors.group, Math.max(24, width - stateWidth), top, 2, measure, 1.12);
  const height = top + wrapped.height + Math.round(BODY_TEXT_PX * 0.10);
  const item: FormGroupItem = { type: 'form-group', x, y: 0, width, height, formId: block.id, chrome, fieldsetId: fieldset.id, legend: text, text, disabled, lines: wrapped.lines, ...(stateLabel ? { stateLabel, stateFont, stateColor, stateWidth } : {}) };
  return { item, height, fieldset };
}

function statusRow(block: FormBlock, chrome: FormChrome, x: number, width: number): FormLayoutRow {
  const item: FormStatusItem = { type: 'form-status', x, y: 0, width, height: STATUS_H, formId: block.id, chrome, lines: 2 };
  return rowOf(STATUS_H, [item], []);
}

export interface FormLayoutInput {
  block: FormBlock;
  x: number;
  width: number;
  measure: Measure;
  palette: Palette;
  posterBg: string;
  headingFont: string;
  bodyFont: string;
}

export function layoutForm(input: FormLayoutInput): FormLayout {
  const { block, x, width, measure, palette, posterBg, headingFont, bodyFont } = input;
  const { chrome, panel } = chromeFor(block, palette, posterBg, headingFont, bodyFont);
  const rows: FormLayoutRow[] = [headingRow(block, chrome, x, width, measure, false)];
  const repeatRows: FormLayoutRow[] = [headingRow(block, chrome, x, width, measure, true)];
  const visibleControls = block.controls.filter((control) => !isHiddenControl(control));
  const hiddenControls = block.controls.filter(isHiddenControl);
  if (hiddenControls.length) {
    const text = `${hiddenControls.length} hidden ${hiddenControls.length === 1 ? 'field' : 'fields'} retained`;
    rows.push(noteRow(block, chrome, x, width, measure, 'hidden', text));
  }
  const usedUnsupported = new Set(visibleControls.filter(isUnavailableControl).map((control) => unsupportedMessage(block, control)));
  for (const message of block.unsupported ?? []) {
    const clean = singleLine(message);
    if (!clean) continue;
    if (usedUnsupported.has(clean)) continue;
    if ((/password/i.test(clean) || /file/i.test(clean)) && !visibleControls.some(isUnavailableControl)) continue;
    rows.push(noteRow(block, chrome, x, width, measure, 'issue', clean));
  }
  if (!visibleControls.length && !hiddenControls.length && !(block.unsupported ?? []).some((m) => singleLine(m))) {
    rows.push(noteRow(block, chrome, x, width, measure, 'empty', 'This form has no visible fields.'));
  }
  let currentFieldset: string | undefined;
  visibleControls.forEach((control, index) => {
    const fsId = control.fieldset && fieldsetFor(block, control) ? control.fieldset : undefined;
    const startsGroup = index === 0 ? !!fsId : fsId !== currentFieldset;
    const fieldset = fsId ? fieldsetFor(block, control) : undefined;
    const indent = fsId ? INDENT : 0;
    const controlX = x + indent;
    const controlWidth = Math.max(40, width - indent);
    const group = startsGroup && fsId ? groupFor(block, control, chrome, x, width, measure) : { height: 0 as number, item: undefined as FormGroupItem | undefined, fieldset };
    const built = buildControl(block, control, chrome, controlX, controlWidth, measure);
    const itemY = group.height;
    const item: FormControlItem = { ...built.item, y: itemY };
    const items: FormItem[] = [...(group.item ? [group.item] : []), item];
    const hotspots = built.hotspots.map((spot) => ({ ...spot, y: spot.y + itemY }));
    rows.push(rowOf(group.height + built.height, items, hotspots));
    currentFieldset = fsId;
  });
  rows.push(statusRow(block, chrome, x, width));
  return { rows, repeatRows, chrome, panel };
}

export interface EffectiveOption {
  option: FormOption;
  index: number;
  selected: boolean;
  disabled: boolean;
}

export function effectiveOptions(form: FormBlock, control: FormControl): EffectiveOption[] {
  const state = resolveControlState(form, control);
  return (control.options ?? []).map((option, index) => ({ option, index, selected: state.selected.has(option.value), disabled: state.disabled || option.disabled }));
}

export function effectiveStatus(form: FormBlock): { text: string; tone: 'idle' | 'success' | 'error' | 'muted' } {
  const runtime = form.runtime;
  if (!runtime) return { text: '', tone: 'idle' };
  const message = typeof runtime.message === 'string' ? runtime.message.trim() : '';
  const controls = form.controls;
  let firstError = '';
  for (const control of controls) {
    const error = resolveControlState(form, control).error;
    if (error) { firstError = error; break; }
  }
  if (!firstError && runtime.errors) {
    for (const value of Object.values(runtime.errors)) {
      if (typeof value === 'string' && value.trim()) { firstError = value.trim(); break; }
    }
  }
  const status = runtime.status;
  if (status === 'validation') return { text: message || firstError || 'Check the form', tone: 'error' };
  if (status === 'error' || status === 'client') return { text: message || firstError || 'Something went wrong', tone: 'error' };
  if (status === 'submitting') return { text: message || 'Submitting…', tone: 'muted' };
  if (status === 'success') return { text: message || firstError || 'Success', tone: 'success' };
  return { text: message || firstError || '', tone: firstError ? 'error' : 'idle' };
}
