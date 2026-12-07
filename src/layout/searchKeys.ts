/** The podium's face: a search box above a keyboard. Fractions of the face, measured from top-left. */

export const BACKSPACE = 'backspace';
export const SUBMIT = 'submit';
export const SPACE = ' ';
/** The search box itself. */
export const BOX = 'box';

export interface FaceKey {
  key: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

const BOX_TOP = 0.15;
const BOX_HEIGHT = 0.14;
const KEYS_TOP = 0.33;
const KEYS_BOTTOM = 0.97;
const MARGIN = 0.03;
const GAP = 0.008;

const ROWS: { key: string; label: string; span?: number }[][] = [
  [...'1234567890'].map((c) => ({ key: c, label: c })),
  [...'qwertyuiop'].map((c) => ({ key: c, label: c })),
  [...'asdfghjkl'].map((c) => ({ key: c, label: c })).concat({ key: "'", label: "'" }),
  [...'zxcvbnm'].map((c) => ({ key: c, label: c })).concat([{ key: '.', label: '.' }, { key: '-', label: '-' }, { key: BACKSPACE, label: '⌫' }]),
  [{ key: SPACE, label: 'space', span: 7 }, { key: SUBMIT, label: 'Search', span: 3 }],
];

export const FACE_BOX = { x: MARGIN, y: BOX_TOP, width: 1 - MARGIN * 2, height: BOX_HEIGHT };

export const FACE_KEYS: FaceKey[] = ROWS.flatMap((row, rowIndex) => {
  const cell = (1 - MARGIN * 2) / 10;
  const height = (KEYS_BOTTOM - KEYS_TOP) / ROWS.length;
  let x = MARGIN;
  return row.map(({ key, label, span = 1 }) => {
    const face: FaceKey = { key, label, x: x + GAP / 2, y: KEYS_TOP + rowIndex * height + GAP / 2, width: cell * span - GAP, height: height - GAP };
    x += cell * span;
    return face;
  });
});

/** What's at a point on the face, if anything. */
export function faceKeyAt(x: number, y: number): string | null {
  const inside = (r: { x: number; y: number; width: number; height: number }) => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
  if (inside(FACE_BOX)) return BOX;
  return FACE_KEYS.find(inside)?.key ?? null;
}

/** The text after pressing a key. Submit and the box don't change it. */
export function applyFaceKey(text: string, key: string): string {
  if (key === BACKSPACE) return text.slice(0, -1);
  if (key === SUBMIT || key === BOX) return text;
  return text + key;
}
