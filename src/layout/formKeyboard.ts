/**
 * A typing layer for form podiums used from a headset, where there is no system keyboard. The same
 * rectangles are painted on the poster and resolved when the controller ray points at them, so a
 * key can never be drawn in one place and activated in another.
 */

export interface FormKeyRect {
  /** Stable key action: a character, or One of Shift/Symbols/Letters/Space/Backspace/Clear/Left/Right/Done/Enter. */
  key: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface PageBox { pxWidth: number; pxHeight: number; }

export type FormKeyboardLayer = 'letters' | 'shift' | 'symbols';

/** The character grids, shared by the podium's painted typing layer and the HUD keyboard. */
export const FORM_KEYBOARD_ROWS: Record<FormKeyboardLayer, readonly (readonly string[])[]> = {
  letters: [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l'],
    ['z', 'x', 'c', 'v', 'b', 'n', 'm', ',', '.'],
  ],
  shift: [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
    ['Q', 'W', 'E', 'R', 'T', 'Y', 'U', 'I', 'O', 'P'],
    ['A', 'S', 'D', 'F', 'G', 'H', 'J', 'K', 'L'],
    ['Z', 'X', 'C', 'V', 'B', 'N', 'M', ',', '.'],
  ],
  symbols: [
    ['-', '_', '/', '\\', ':', ';', '(', ')', '$', '&'],
    ['@', '#', '%', '+', '=', '?', '!', '*', '"', "'"],
    ['<', '>', '[', ']', '{', '}', '|', '~', '^', '`'],
    ['.', ',', ';', ':', '-', '_', '/', '+', '=', '?'],
  ],
};

/** Key geometry for one poster page. The top of the page is reserved for the form label and value. */
export function formKeyboardRects(page: PageBox, multiline: boolean): FormKeyRect[] {
  const margin = Math.round(page.pxWidth * 0.055);
  const gap = Math.round(page.pxWidth * 0.012);
  const cell = Math.floor((page.pxWidth - margin * 2 - gap * 9) / 10);
  // Form podiums are sized to their controls, which can be much shorter than a full poster. Fit the
  // layer into whatever height the podium has instead of pushing keys off the bottom of its face.
  const top = Math.round(page.pxHeight * 0.34);
  const rows = 6; // four character rows plus the two control rows below.
  const keyH = Math.max(24, Math.min(104, Math.floor((page.pxHeight - top - Math.round(page.pxHeight * 0.035) - gap * (rows - 1)) / rows)));
  const rects: FormKeyRect[] = [];
  const layer = FORM_KEYBOARD_ROWS.letters;
  // Only geometry is shared; which characters these keys send is decided by the live layer.
  layer.forEach((row, r) => {
    const rowWidth = row.length * cell + (row.length - 1) * gap;
    const left = Math.floor((page.pxWidth - rowWidth) / 2);
    row.forEach((_, c) => {
      rects.push({ key: `cell-${r}-${c}`, label: '', x: left + c * (cell + gap), y: top + r * (keyH + gap), width: cell, height: keyH });
    });
  });
  // Bottom controls span the same grid, sized by label.
  const by = top + 4 * (keyH + gap);
  const labels: [string, string, number][] = [
    ['Shift', 'Shift', 1.35],
    ['Symbols', 'Symbols', 1.35],
    ['Space', 'Space', 3.2],
    ['Left', '←', 1],
    ['Right', '→', 1],
    ['Backspace', '⌫', 1.45],
    ['Clear', 'Clear', 1.45],
    [multiline ? 'Enter' : 'Done', multiline ? '↵' : 'Done', 1.45],
  ];
  // Two rows of controls so even narrow podiums keep every key reachable.
  let x = margin;
  let y = by;
  for (const [key, label, span] of labels) {
    const w = Math.floor(cell * span + gap * Math.max(0, Math.ceil(span) - 1));
    if (x + w > page.pxWidth - margin) { x = margin; y += keyH + gap; }
    rects.push({ key, label, x, y, width: w, height: keyH });
    x += w + gap;
  }
  return rects;
}

/** The character a grid key sends in this layer, by its grid position. */
export function formKeyboardCell(row: number, column: number, layer: FormKeyboardLayer): string | undefined {
  return FORM_KEYBOARD_ROWS[layer][row]?.[column];
}

/** Resolves a page pixel to a key in the current layer. */
export function hitTestFormKeyboard(page: PageBox, x: number, y: number, layer: FormKeyboardLayer, multiline: boolean): FormKeyRect | null {
  for (const rect of formKeyboardRects(page, multiline)) {
    if (x < rect.x || x > rect.x + rect.width || y < rect.y || y > rect.y + rect.height) continue;
    if (rect.key.startsWith('cell-')) {
      const [, r, c] = rect.key.split('-');
      const key = formKeyboardCell(Number(r), Number(c), layer);
      return key === undefined ? null : { ...rect, key, label: key };
    }
    return rect;
  }
  return null;
}

/** The keys to paint, with their live layer labels. */
export function formKeyboardKeys(page: PageBox, layer: FormKeyboardLayer, multiline: boolean): FormKeyRect[] {
  return formKeyboardRects(page, multiline).map((rect) => {
    if (!rect.key.startsWith('cell-')) return rect;
    const [, r, c] = rect.key.split('-');
    const key = formKeyboardCell(Number(r), Number(c), layer) ?? '';
    return { ...rect, key, label: key };
  });
}

/** The form taking over its podium with typing keys, if any. */
export function focusedFormKeyboard<T extends { runtime?: { focus?: string; keyboard?: boolean } }>(forms: readonly T[] | undefined): T | undefined {
  return forms?.find((form) => form.runtime?.keyboard && form.runtime.focus !== undefined);
}
