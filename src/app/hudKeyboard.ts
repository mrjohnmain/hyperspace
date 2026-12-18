/**
 * The HUD keyboard's pure text and key model. The painted podium keyboard (from headsets before
 * DOM overlays) and this keyboard share their character grids, but the HUD always offers both
 * Enter and Done: Enter means what it means in that field, while Done is finished with it.
 *
 * This module knows nothing about the DOM, WebXR or the room. The app hands it the focused
 * control and its live form state, then draws these keys and routes their actions through the same
 * FormController editing path as the hidden desktop field.
 */
import { FORM_KEYBOARD_ROWS, type FormKeyboardLayer } from '../layout/formKeyboard';
import { controlKind } from '../layout/formLayout';
import type { FormControl } from '../site/model';

export type HudKeyboardControlAction = 'Shift' | 'Symbols' | 'Space' | 'Left' | 'Right' | 'Backspace' | 'Clear' | 'Enter' | 'Done';

export interface HudKeyboardKey {
  /** Exactly what FormController.typeKey receives. */
  action: string;
  /** What is painted on the key. */
  label: string;
  /** The accessible name; characters speak for themselves, named controls say their action. */
  ariaLabel: string;
  kind: 'character' | 'layer' | 'space' | 'edit' | 'enter' | 'done';
  active: boolean;
}

export interface HudKeyboardModel {
  /** The two field kinds that accept typed text. */
  fieldKind: 'text' | 'textarea';
  formLabel: string;
  fieldLabel: string;
  required: boolean;
  value: string;
  /** UTF-16 offset, as both browser selections and FormController carets use. */
  caret: number;
  layer: FormKeyboardLayer;
  /** Character rows, already carrying the live layer's characters. */
  characters: HudKeyboardKey[][];
  /** The fixed lower rows of typing controls. */
  controls: HudKeyboardKey[];
  /** What Enter and Done do for this field. */
  hint: string;
}

/** Whether this control is one of the two the room edits as text. */
export function isFormTextControl(control: FormControl): boolean {
  // Hidden and password fields are not typing targets this room completes; choice/button/select are not text.
  if (!control.visible || control.type.toLowerCase() === 'hidden') return false;
  const kind = controlKind(control);
  return kind === 'text' || kind === 'textarea';
}

/** Untrusted runtime data can outlive the field that made it; only known layers are honoured. */
export function hudKeyboardLayer(layer: unknown): FormKeyboardLayer {
  return layer === 'shift' || layer === 'symbols' || layer === 'letters' ? layer : 'letters';
}

/** A caret that is safe to use for slicing: finite, whole and inside the value. NaN is no caret, so it sits at the end. */
export function hudKeyboardCaret(caret: number | undefined, value: string): number {
  if (typeof caret !== 'number' || !Number.isFinite(caret)) return value.length;
  return Math.max(0, Math.min(value.length, Math.trunc(caret)));
}

const key = (action: string, label: string, ariaLabel: string, kind: HudKeyboardKey['kind'], active = false): HudKeyboardKey => ({ action, label, ariaLabel, kind, active });

/**
 * What the HUD is editing, or null when this isn't a text field or it cannot be edited.
 * Value comes from the form controller's live state, never a second HUD-side value.
 */
export function hudKeyboardModel(
  formLabel: string | undefined,
  control: FormControl,
  state: { value: string | string[] | undefined; disabled?: boolean } | undefined,
  caret: number | undefined,
  layer: unknown,
): HudKeyboardModel | null {
  if (!isFormTextControl(control) || control.readOnly || control.disabled || state?.disabled) return null;
  const fieldKind = controlKind(control) === 'textarea' ? 'textarea' : 'text';
  const value = typeof state?.value === 'string' ? state.value : '';
  const liveLayer = hudKeyboardLayer(layer);
  const characters = FORM_KEYBOARD_ROWS[liveLayer].map((row) => row.map((character) => key(character, character, character, 'character')));
  const controls: HudKeyboardKey[] = [
    key('Shift', 'Shift', 'Shift', 'layer', liveLayer === 'shift'),
    key('Symbols', liveLayer === 'symbols' ? 'ABC' : 'Symbols', 'Symbols', 'layer', liveLayer === 'symbols'),
    key('Space', 'Space', 'Space', 'space'),
    key('Left', '←', 'Left', 'edit'),
    key('Right', '→', 'Right', 'edit'),
    key('Backspace', '⌫', 'Backspace', 'edit'),
    key('Clear', 'Clear', 'Clear', 'edit'),
    key('Enter', 'Enter', 'Enter', 'enter'),
    key('Done', 'Done', 'Done', 'done'),
  ];
  return {
    fieldKind,
    formLabel: formLabel?.trim() || 'Form',
    fieldLabel: control.label.trim() || control.name || 'Field',
    required: !!control.required,
    value,
    caret: hudKeyboardCaret(caret, value),
    layer: liveLayer,
    characters,
    controls,
    hint: fieldKind === 'textarea' ? 'Enter adds a line. Done when finished.' : 'Enter sends the form. Done when finished.',
  };
}
