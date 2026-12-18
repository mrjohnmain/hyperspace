import { formKeyboardKeys } from '../layout/formKeyboard';
import type { PosterPage } from '../layout/poster';
import { fontCss, layoutRuns, type Measure } from '../layout/text';
import { effectiveOptions, isMultipleSelect, resolveControlState, selectPresentation, effectiveStatus } from '../layout/formLayout';
import type { FormChrome, FormControlItem, FormFont, FormGroupItem, FormItem, FormNoteItem, FormRect, FormStatusItem, FormTextLine } from '../layout/formLayout';
import type { FormBlock, FormControl } from '../site/model';
import type { PaintContext } from './painter';

const measureOf = (ctx: PaintContext): Measure => (text, font) => {
  ctx.font = font;
  return ctx.measureText(text).width;
};

const singleLine = (text: string) => text.replace(/[\r\n\t]+/g, ' ');

function scaledFont(spec: FormFont, scale: number, italic = spec.italic): string {
  return fontCss({ fontFamily: spec.family, fontWeight: spec.weight, italic }, spec.size * scale);
}

function truncateAt(ctx: PaintContext, text: string, spec: FormFont, width: number, scale = 1): string {
  const font = scaledFont(spec, scale);
  const measure = measureOf(ctx);
  if (measure(text, font) <= width) return text;
  const ellipsis = '…';
  if (measure(ellipsis, font) > width) return '';
  const chars = Array.from(text);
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

function fitText(ctx: PaintContext, text: string, spec: FormFont, width: number, minScale = 0.66, italic = spec.italic): { text: string; font: string; size: number } {
  const measure = measureOf(ctx);
  let scale = 1;
  if (measure(text, scaledFont(spec, scale, italic)) > width) {
    const raw = (width / Math.max(1, measure(text, scaledFont(spec, 1, italic))));
    scale = Math.max(minScale, Math.min(1, raw));
  }
  const font = scaledFont(spec, scale, italic);
  if (measure(text, font) <= width) return { text, font, size: spec.size * scale };
  return { text: truncateAt(ctx, text, spec, width, scale), font, size: spec.size * scale };
}

function utf16Chars(text: string): { chars: string[]; offsets: number[] } {
  const chars = Array.from(text);
  const offsets: number[] = [0];
  for (const ch of chars) offsets.push(offsets[offsets.length - 1] + ch.length);
  return { chars, offsets };
}

function tailWindow(ctx: PaintContext, text: string, spec: FormFont, width: number, caret: number): { text: string; caretX: number } {
  const font = spec.font;
  const measure = measureOf(ctx);
  const { chars, offsets } = utf16Chars(text);
  const caretIndex = Math.max(0, Math.min(chars.length, offsets.findIndex((offset) => offset >= caret)));
  const ci = caretIndex === -1 ? chars.length : caretIndex;
  if (measure(text, font) <= width) return { text, caretX: measure(text.slice(0, offsets[ci]), font) };
  const maxBefore = width * 0.76;
  let lo = 0;
  let hi = ci;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (measure(chars.slice(mid, ci).join(''), font) > maxBefore) lo = mid + 1;
    else hi = mid;
  }
  const start = lo;
  let end = chars.length;
  let endLo = start;
  let endHi = chars.length;
  while (endLo < endHi) {
    const mid = Math.ceil((endLo + endHi) / 2);
    if (measure(chars.slice(start, mid).join(''), font) <= width) endLo = mid;
    else endHi = mid - 1;
  }
  end = endLo;
  const visible = chars.slice(start, end).join('');
  return { text: visible, caretX: measure(chars.slice(start, ci).join(''), font) };
}

function roundRectPath(ctx: PaintContext, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, Math.max(0.1, w), Math.max(0.1, h), Math.max(0, Math.min(r, Math.min(w, h) / 2)));
}

function fillRound(ctx: PaintContext, rect: FormRect, color: string, radius: number): void {
  if (rect.width <= 0 || rect.height <= 0) return;
  ctx.fillStyle = color;
  roundRectPath(ctx, rect.x, rect.y, rect.width, rect.height, radius);
  ctx.fill();
}

function strokeRound(ctx: PaintContext, rect: FormRect, color: string, width: number, radius: number): void {
  if (rect.width <= 0 || rect.height <= 0 || width <= 0) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  const inset = width / 2;
  roundRectPath(ctx, rect.x + inset, rect.y + inset, rect.width - width, rect.height - width, Math.max(0, radius - inset));
  ctx.stroke();
}

function linePath(ctx: PaintContext, points: [number, number][], color: string, width: number): void {
  if (points.length < 2) return;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(points[0][0], points[0][1]);
  for (const point of points.slice(1)) ctx.lineTo(point[0], point[1]);
  ctx.stroke();
}

function paintTextLine(ctx: PaintContext, item: { x: number; y: number }, line: FormTextLine, color?: string): void {
  ctx.font = line.font;
  ctx.fillStyle = color ?? line.color;
  ctx.fillText(line.text, item.x + line.x, item.y + line.y);
}

function fieldState(form: FormBlock | undefined, control: FormControl | undefined) {
  if (!form || !control) return { disabled: false, readOnly: false, checked: false, text: '', selected: new Set<string>(), error: '', focused: false, caret: undefined as number | undefined };
  const state = resolveControlState(form, control);
  return { ...state, caret: state.caret };
}

function stateLabel(state: { disabled: boolean; readOnly: boolean }): string {
  return state.disabled ? 'Disabled' : state.readOnly ? 'Read only' : '';
}

function paintStatePill(ctx: PaintContext, item: FormControlItem, rect: FormRect, state: { disabled: boolean; readOnly: boolean }, colors: FormChrome['colors'], reserve = true): number {
  const label = stateLabel(state);
  if (!label) return 0;
  const measure = measureOf(ctx);
  const font = item.stateFont;
  const textWidth = measure(label, font);
  const width = Math.min(rect.width * 0.58, textWidth + 18);
  const height = Math.min(rect.height - 10, 24);
  if (width <= 8 || height <= 8) return 0;
  const x = rect.x + rect.width - width - 7;
  const y = rect.y + (rect.height - height) / 2;
  const inactive = state.disabled || state.readOnly;
  fillRound(ctx, { x, y, width, height }, inactive ? colors.disabledField : colors.field, Math.min(10, height / 2));
  if (!reserve) return 0;
  const spec = { ...item.chrome.fonts.hint, font };
  const fitted = fitText(ctx, label, spec, Math.max(1, width - 10), 0.8);
  ctx.font = fitted.font;
  ctx.fillStyle = inactive ? item.stateDisabledColor : item.stateColor;
  ctx.fillText(fitted.text, x + (width - Math.min(textWidth, width - 10)) / 2, y + height / 2 + 6);
  return width + 12;
}

function paintStateText(ctx: PaintContext, item: FormControlItem, label: string, rightX: number, y: number, disabled: boolean): number {
  if (!label) return 0;
  const measure = measureOf(ctx);
  const width = measure(label, item.stateFont);
  ctx.font = item.stateFont;
  ctx.fillStyle = disabled ? item.stateDisabledColor : item.stateColor;
  ctx.fillText(label, rightX - width, y);
  return width + 8;
}

function paintLabelAndHints(ctx: PaintContext, item: FormControlItem, state: { disabled: boolean; readOnly: boolean }): number {
  const inactive = state.disabled || state.readOnly;
  const choice = item.kind === 'choice' || item.kind === 'unsupported';
  let stateWidth = 0;
  if (choice) {
    const sl = stateLabel(state);
    if (sl && item.lines.length) {
      const measure = measureOf(ctx);
      stateWidth = measure(sl, item.stateFont) + 10;
      paintStateText(ctx, item, sl, item.x + item.width, item.y + item.lines[0].y, inactive);
    }
  }
  for (const line of item.lines) {
    let color = inactive ? item.stateDisabledColor : line.color;
    let text = line.text;
    let font = line.font;
    if (stateWidth) {
      const max = Math.max(12, item.width - (line.x) - stateWidth);
      const spec = item.chrome.fonts.label;
      const fitted = fitText(ctx, text, { ...spec, font }, max, 0.72);
      text = fitted.text;
      font = fitted.font;
    }
    ctx.font = font;
    ctx.fillStyle = color;
    ctx.fillText(text, item.x + line.x, item.y + line.y);
  }
  if (item.requiredMarker) {
    const marker = item.requiredMarker;
    ctx.font = marker.font;
    ctx.fillStyle = inactive ? item.stateDisabledColor : marker.color;
    ctx.fillText('*', item.x + marker.x, item.y + marker.y);
  }
  for (const line of item.hintLines) paintTextLine(ctx, item, line, inactive ? item.stateDisabledColor : line.color);
  return stateWidth;
}

function valueBoxRect(item: FormControlItem): FormRect | null {
  if (!item.box) return null;
  return { x: item.x + item.box.x, y: item.y + item.box.y, width: item.box.width, height: item.box.height };
}

function paintTextControl(ctx: PaintContext, form: FormBlock | undefined, control: FormControl | undefined, item: FormControlItem): void {
  const state = fieldState(form, control);
  const colors = item.chrome.colors;
  const box = valueBoxRect(item);
  if (!box) return;
  const inactive = state.disabled || state.readOnly;
  const focusVisible = state.focused && !inactive;
  const borderColor = state.error ? colors.error : focusVisible ? colors.focus : colors.border;
  const fill = inactive ? colors.disabledField : colors.field;
  fillRound(ctx, box, fill, 9);
  strokeRound(ctx, box, borderColor, state.error || focusVisible ? 4 : 2.4, 9);
  const padX = 14;
  const inner = { x: box.x + padX, y: box.y + 6, width: Math.max(8, box.width - padX * 2), height: Math.max(8, box.height - 12) };
  const stateWidth = paintStatePill(ctx, item, box, state, colors);
  inner.width = Math.max(8, inner.width - stateWidth);
  const valueColor = inactive ? item.stateDisabledColor : colors.fieldText;
  ctx.save();
  ctx.beginPath();
  ctx.rect(inner.x, inner.y, inner.width, inner.height);
  ctx.clip();
  if (item.kind === 'textarea') {
    paintTextarea(ctx, item, control, state, inner, valueColor);
  } else {
    paintSingleLineText(ctx, item, control, state, inner, valueColor);
  }
  ctx.restore();
}

function paintSingleLineText(ctx: PaintContext, item: FormControlItem, control: FormControl | undefined, state: ReturnType<typeof fieldState>, inner: FormRect, valueColor: string): void {
  const spec = item.chrome.fonts.value;
  const colors = item.chrome.colors;
  const baseline = inner.y + inner.height / 2 + spec.size * 0.36;
  const raw = singleLine(state.text);
  const focusedCaret = state.focused && state.caret !== undefined && !state.disabled && !state.readOnly;
  const placeholder = raw ? '' : singleLine(control?.placeholder ?? '');
  if (!raw && placeholder) {
    const fitted = fitText(ctx, singleLine(placeholder), spec, inner.width, 0.72, true);
    ctx.font = fitted.font;
    ctx.fillStyle = (state.disabled || state.readOnly) ? item.stateDisabledColor : colors.placeholder;
    ctx.fillText(fitted.text, inner.x, baseline);
  } else if (raw) {
    if (focusedCaret) {
      const caret = Math.max(0, Math.min(raw.length, state.caret ?? raw.length));
      const tail = tailWindow(ctx, raw, spec, inner.width, caret);
      ctx.font = spec.font;
      ctx.fillStyle = valueColor;
      ctx.fillText(tail.text, inner.x, baseline);
      ctx.fillStyle = colors.caret;
      ctx.fillRect(inner.x + Math.min(inner.width, tail.caretX) - 1.5, inner.y + 4, 3, Math.max(8, inner.height - 8));
      return;
    }
    const fitted = fitText(ctx, raw, spec, inner.width, 0.66);
    ctx.font = fitted.font;
    ctx.fillStyle = valueColor;
    ctx.fillText(fitted.text, inner.x, baseline);
    return;
  }
  if (focusedCaret) {
    const caretColor = colors.caret;
    ctx.fillStyle = caretColor;
    ctx.fillRect(inner.x - 1.5, inner.y + 4, 3, Math.max(8, inner.height - 8));
  }
}

function paintTextarea(ctx: PaintContext, item: FormControlItem, control: FormControl | undefined, state: ReturnType<typeof fieldState>, inner: FormRect, valueColor: string): void {
  const spec = item.chrome.fonts.value;
  const colors = item.chrome.colors;
  const raw = state.text.replace(/\r\n?/g, '\n');
  const style = { color: valueColor, fontFamily: spec.family, fontSizePx: spec.size, fontWeight: spec.weight, italic: spec.italic, lineHeight: 1.24 };
  const paragraphs = raw.split('\n');
  const lineH = spec.size * 1.24;
  interface ParaLine { text: string; start: number; }
  const lines: ParaLine[] = [];
  let paraStart = 0;
  for (const para of paragraphs) {
    if (!para) {
      lines.push({ text: '', start: paraStart });
    } else {
      const laid = layoutRuns([{ text: para, style }], { width: inner.width, measure: measureOf(ctx), sizeFor: () => spec.size, colorFor: () => valueColor, lineHeight: 1.24 });
      let cursor = 0;
      for (const line of laid) {
        const text = line.fragments.map((f) => f.text).join('');
        const at = para.indexOf(text, cursor);
        const start = at >= 0 ? at : cursor;
        lines.push({ text, start: paraStart + start });
        cursor = start + Math.max(1, text.length);
      }
    }
    paraStart += para.length + 1;
  }
  const focusedCaret = state.focused && state.caret !== undefined && !state.disabled && !state.readOnly;
  let caretLine = -1;
  let caretCol = 0;
  if (focusedCaret) {
    const caret = Math.max(0, Math.min(raw.length, state.caret ?? raw.length));
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const end = i + 1 < lines.length ? lines[i + 1].start : raw.length + 1;
      if (caret >= line.start && caret < end) { caretLine = i; caretCol = caret - line.start; break; }
    }
    if (caretLine === -1) { caretLine = lines.length - 1; caretCol = lines[caretLine]?.text.length ?? 0; }
  }
  const maxVisible = Math.max(1, Math.floor(inner.height / lineH));
  let firstLine = 0;
  if (caretLine >= maxVisible) firstLine = caretLine - maxVisible + 1;
  const placeholder = singleLine(control?.placeholder ?? '');
  if (!raw && placeholder) {
    const fitted = fitText(ctx, placeholder, spec, inner.width, 0.72, true);
    ctx.font = fitted.font;
    ctx.fillStyle = colors.placeholder;
    ctx.fillText(fitted.text, inner.x, inner.y + lineH * 0.8);
  } else {
    ctx.font = spec.font;
    ctx.fillStyle = valueColor;
    for (let vi = 0; vi < maxVisible && firstLine + vi < lines.length; vi++) {
      const line = lines[firstLine + vi];
      ctx.fillText(line.text, inner.x, inner.y + (vi + 0.78) * lineH);
    }
  }
  if (focusedCaret && caretLine >= firstLine && caretLine < firstLine + maxVisible) {
    const line = lines[caretLine];
    const col = Math.max(0, Math.min(caretCol, line.text.length));
    const prefix = line.text.slice(0, col);
    const cx = inner.x + measureOf(ctx)(prefix, spec.font);
    const cy = inner.y + (caretLine - firstLine) * lineH;
    ctx.fillStyle = colors.caret;
    ctx.fillRect(cx - 1.5, cy + 3, 3, Math.max(8, lineH - 6));
  }
}

function rectOf(item: FormControlItem, rect: FormRect): FormRect {
  return { x: item.x + rect.x, y: item.y + rect.y, width: rect.width, height: rect.height };
}

function errorOrFocus(colors: FormChrome['colors'], state: { error: string; focused: boolean; disabled: boolean; readOnly: boolean }): { color: string; width: number } {
  if (state.error) return { color: colors.error, width: 4 };
  if (state.focused && !state.disabled && !state.readOnly) return { color: colors.focus, width: 3.6 };
  return { color: colors.border, width: 2.3 };
}

function paintFocusRing(ctx: PaintContext, rect: FormRect, color: string, show: boolean): void {
  if (!show) return;
  strokeRound(ctx, { x: rect.x - 4, y: rect.y - 4, width: rect.width + 8, height: rect.height + 8 }, color, 3, Math.min(14, rect.height / 2 + 4));
}

function paintChoiceControl(ctx: PaintContext, form: FormBlock | undefined, control: FormControl | undefined, item: FormControlItem): void {
  const state = fieldState(form, control);
  const colors = item.chrome.colors;
  paintLabelAndHints(ctx, item, state);
  if (!item.choiceBox) return;
  const box = rectOf(item, item.choiceBox);
  const disabled = state.disabled || state.readOnly;
  const fill = state.checked
    ? (disabled ? colors.disabledField : colors.accentFill)
    : (disabled ? colors.disabledField : colors.field);
  const border = state.error ? colors.error : disabled ? colors.disabledText : colors.border;
  const radius = (control?.type ?? '').toLowerCase() === 'radio' ? box.width / 2 : 6;
  fillRound(ctx, box, fill, radius);
  strokeRound(ctx, box, border, state.error ? 3.6 : 2.4, radius);
  const focusVisible = state.focused && !disabled;
  paintFocusRing(ctx, box, colors.focus, focusVisible);
  if (state.checked) {
    const mark = disabled ? colors.disabledText : colors.accentText;
    if ((control?.type ?? '').toLowerCase() === 'radio') {
      fillRound(ctx, { x: box.x + box.width * 0.27, y: box.y + box.height * 0.27, width: box.width * 0.46, height: box.height * 0.46 }, mark, box.width * 0.23);
    } else {
      linePath(ctx, [[box.x + box.width * 0.20, box.y + box.height * 0.54], [box.x + box.width * 0.42, box.y + box.height * 0.73], [box.x + box.width * 0.82, box.y + box.height * 0.25]], mark, Math.max(3.2, box.width * 0.13));
    }
  }
}

function selectedSummary(form: FormBlock | undefined, control: FormControl | undefined): { selectedLabels: string[]; count: number } {
  if (!form || !control) return { selectedLabels: [], count: 0 };
  const options = effectiveOptions(form, control).filter((option) => option.selected);
  return { selectedLabels: options.map(({ option }) => singleLine(option.label || option.value).trim() || '(blank)'), count: options.length };
}

function paintSelectControl(ctx: PaintContext, form: FormBlock | undefined, control: FormControl | undefined, item: FormControlItem): void {
  const state = fieldState(form, control);
  const colors = item.chrome.colors;
  paintLabelAndHints(ctx, item, state);
  if (item.selectMode === 'list' && item.options && control) {
    const multiple = isMultipleSelect(control);
    const options = effectiveOptions(form as FormBlock, control);
    item.options.forEach((opt, index) => {
      const row = { x: item.x + opt.x, y: item.y + opt.y, width: opt.width, height: opt.height };
      const effective = options[index];
      const disabled = !!effective?.disabled || state.readOnly;
      const selected = !!effective?.selected;
      const fill = selected ? (disabled ? colors.disabledField : colors.accentFill) : (disabled ? colors.disabledField : colors.field);
      const textColor = selected ? (disabled ? colors.disabledText : colors.accentText) : (disabled ? colors.disabledText : colors.fieldText);
      fillRound(ctx, { x: row.x + 1.5, y: row.y + 2.5, width: row.width - 3, height: row.height - 5 }, fill, 8);
      const border = state.error ? colors.error : selected ? colors.accent : colors.border;
      strokeRound(ctx, { x: row.x + 1.5, y: row.y + 2.5, width: row.width - 3, height: row.height - 5 }, border, state.error ? 2.6 : 1.7, 8);
      const box = { x: item.x + opt.box.x, y: item.y + opt.box.y, width: opt.box.width, height: opt.box.height };
      const boxFill = selected ? textColor : (disabled ? colors.disabledField : colors.field);
      fillRound(ctx, box, boxFill, multiple ? 5 : box.width / 2);
      strokeRound(ctx, box, selected ? textColor : (disabled ? colors.disabledText : colors.border), 1.8, multiple ? 5 : box.width / 2);
      if (selected) {
        const mark = disabled ? colors.disabledField : colors.accentFill;
        if (multiple) {
          linePath(ctx, [[box.x + box.width * 0.22, box.y + box.height * 0.55], [box.x + box.width * 0.43, box.y + box.height * 0.74], [box.x + box.width * 0.80, box.y + box.height * 0.27]], mark, Math.max(2.5, box.width * 0.12));
        } else {
          fillRound(ctx, { x: box.x + box.width * 0.28, y: box.y + box.height * 0.28, width: box.width * 0.44, height: box.height * 0.44 }, mark, box.width * 0.22);
        }
      }
      ctx.font = opt.font;
      ctx.fillStyle = textColor;
      ctx.fillText(opt.text, item.x + opt.labelX, item.y + opt.labelY);
    });
    const focusVisible = state.focused && !state.disabled && !state.readOnly;
    if (focusVisible && item.options.length) {
      const first = item.options[0];
      const last = item.options[item.options.length - 1];
      paintFocusRing(ctx, { x: item.x + first.x, y: item.y + first.y, width: first.width, height: last.y + last.height - first.y }, colors.focus, true);
    }
    return;
  }
  const box = item.box ? rectOf(item, item.box) : null;
  if (!box) return;
  const disabled = state.disabled || state.readOnly;
  const fill = disabled ? colors.disabledField : colors.field;
  const borderState = errorOrFocus(colors, state);
  fillRound(ctx, box, fill, 9);
  strokeRound(ctx, box, borderState.color, borderState.width, 9);
  const stateWidth = paintStatePill(ctx, item, box, state, colors);
  const presentation = control ? selectPresentation(control) : { mode: item.selectMode ?? 'empty', options: [], multiple: false } as const;
  const chevron = presentation.mode === 'cycle' ? Math.round(box.height * 0.38) : 0;
  const inner = { x: box.x + 14, y: box.y + 5, width: Math.max(8, box.width - 28 - stateWidth - (chevron ? chevron + 8 : 0)), height: box.height - 10 };
  ctx.save();
  ctx.beginPath();
  ctx.rect(inner.x, inner.y, inner.width, inner.height);
  ctx.clip();
  let text = '';
  let placeholder = false;
  if (presentation.mode === 'empty') {
    text = 'No choices available';
    placeholder = true;
  } else if (control && form) {
    const { selectedLabels, count } = selectedSummary(form, control);
    if (presentation.multiple) {
      if (!count) { text = 'No selection'; placeholder = true; }
      else {
        const head = selectedLabels.slice(0, 2).join(', ');
        text = count > 2 ? `${head}, +${count - 2} more` : head;
      }
    } else {
      text = selectedLabels[0] ?? 'Choose…';
      placeholder = !selectedLabels.length;
    }
  }
  const fitted = fitText(ctx, text, item.chrome.fonts.value, inner.width, 0.66, placeholder);
  ctx.font = fitted.font;
  ctx.fillStyle = disabled ? item.stateDisabledColor : placeholder ? colors.placeholder : colors.fieldText;
  ctx.fillText(fitted.text, inner.x, inner.y + inner.height / 2 + item.chrome.fonts.value.size * 0.36);
  ctx.restore();
  if (chevron) {
    const cx = box.x + box.width - stateWidth - chevron - 4;
    const cy = box.y + box.height / 2;
    const color = disabled ? colors.disabledText : colors.accent;
    linePath(ctx, [[cx, cy - chevron * 0.28], [cx + chevron * 0.5, cy + chevron * 0.22], [cx + chevron, cy - chevron * 0.28]], color, 3.4);
  }
}

function paintButtonControl(ctx: PaintContext, form: FormBlock | undefined, control: FormControl | undefined, item: FormControlItem): void {
  const state = fieldState(form, control);
  const colors = item.chrome.colors;
  for (const line of item.hintLines) paintTextLine(ctx, item, line, (state.disabled || state.readOnly) ? item.stateDisabledColor : line.color);
  if (!item.box) return;
  const box = rectOf(item, item.box);
  const intent = item.buttonIntent ?? 'button';
  const disabled = state.disabled || state.readOnly;
  const primary = intent === 'submit';
  const fill = disabled ? colors.disabledField : primary ? colors.accentFill : colors.secondaryFill;
  const textColor = disabled ? item.stateDisabledColor : primary ? colors.accentText : colors.secondaryText;
  fillRound(ctx, box, fill, box.height / 2);
  const border = state.error ? colors.error : disabled ? colors.disabledText : primary ? colors.accentFill : colors.border;
  strokeRound(ctx, box, border, state.error ? 3.6 : 2, box.height / 2);
  const stateWidth = paintStatePill(ctx, item, box, state, colors);
  const focusVisible = state.focused && !disabled && !state.readOnly;
  paintFocusRing(ctx, box, colors.focus, focusVisible);
  const innerWidth = Math.max(12, box.width - 28 - stateWidth);
  const fitted = fitText(ctx, item.buttonLabel ?? item.label, item.chrome.fonts.button, innerWidth, 0.64);
  ctx.font = fitted.font;
  ctx.fillStyle = textColor;
  const textWidth = measureOf(ctx)(fitted.text, fitted.font);
  const left = box.x + 14 + Math.max(0, (box.width - 28 - stateWidth - textWidth) / 2);
  ctx.fillText(fitted.text, left, box.y + box.height / 2 + item.chrome.fonts.button.size * 0.36);
}

function paintUnsupportedControl(ctx: PaintContext, form: FormBlock | undefined, control: FormControl | undefined, item: FormControlItem): void {
  const state = fieldState(form, control);
  const colors = item.chrome.colors;
  paintLabelAndHints(ctx, item, state);
  if (!item.box) return;
  const box = rectOf(item, item.box);
  const inactive = state.disabled || state.readOnly;
  fillRound(ctx, box, inactive ? colors.disabledField : colors.field, 8);
  strokeRound(ctx, box, colors.border, 2, 8);
  for (const line of item.noteLines ?? []) paintTextLine(ctx, item, line, inactive ? item.stateDisabledColor : line.color);
}

function wrapStatus(ctx: PaintContext, text: string, font: FormFont, width: number, maxLines: number): string[] {
  if (!text) return [];
  const measure = measureOf(ctx);
  const style = { color: '#000', fontFamily: font.family, fontSizePx: font.size, fontWeight: font.weight, italic: font.italic, lineHeight: 1.12 };
  const lines = layoutRuns([{ text: text.replace(/\s+/g, ' ').trim(), style }], { width, measure, sizeFor: () => font.size, colorFor: () => '#000', lineHeight: 1.12 });
  const out = lines.map((line) => line.fragments.map((fragment) => fragment.text).join(''));
  if (out.length <= maxLines) return out;
  const kept = out.slice(0, maxLines - 1);
  kept.push(truncateAt(ctx, out.slice(maxLines - 1).join(' '), font, width));
  return kept;
}

function paintStatus(ctx: PaintContext, form: FormBlock | undefined, item: FormStatusItem): void {
  const colors = item.chrome.colors;
  ctx.strokeStyle = colors.edge;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(item.x, item.y + 2);
  ctx.lineTo(item.x + item.width, item.y + 2);
  ctx.stroke();
  if (!form) return;
  const { text, tone } = effectiveStatus(form);
  if (!text) return;
  const font = item.chrome.fonts.status;
  const innerWidth = item.width - 6;
  const lines = wrapStatus(ctx, text, font, innerWidth, item.lines);
  const lineH = font.size * 1.12;
  const total = lines.length * lineH;
  const startY = item.y + 3 + (item.height - 3 - total) / 2;
  ctx.font = font.font;
  ctx.fillStyle = tone === 'success' ? colors.success : tone === 'error' ? colors.error : colors.hint;
  lines.forEach((line, index) => {
    ctx.fillText(line, item.x + 3, startY + (index + 0.78) * lineH);
  });
}

function paintGroup(ctx: PaintContext, item: FormGroupItem): void {
  const color = item.disabled ? item.chrome.colors.disabledText : item.chrome.colors.group;
  for (const line of item.lines) paintTextLine(ctx, item, line, color);
  if (item.stateLabel && item.stateFont) {
    ctx.font = item.stateFont;
    ctx.fillStyle = item.stateColor ?? color;
    const measure = measureOf(ctx);
    ctx.fillText(item.stateLabel, item.x + item.width - measure(item.stateLabel, item.stateFont), item.y + item.lines[0].y);
  }
  ctx.strokeStyle = item.disabled ? item.chrome.colors.disabledText : item.chrome.colors.border;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(item.x, item.y + item.height - 2);
  ctx.lineTo(item.x + item.width, item.y + item.height - 2);
  ctx.stroke();
}

function paintNote(ctx: PaintContext, item: FormNoteItem): void {
  const color = item.noteKind === 'hidden' ? item.chrome.colors.hint : item.chrome.colors.label;
  const bar = item.noteKind === 'hidden' ? item.chrome.colors.border : item.chrome.colors.error;
  ctx.fillStyle = bar;
  ctx.fillRect(item.x, item.y + 4, 4, Math.max(4, item.height - 8));
  for (const line of item.lines) paintTextLine(ctx, { x: item.x + 10, y: item.y }, line, color);
}

/** A headset typing surface over a form page. Desktop uses the real focused field instead. */
export function paintFormKeyboard(ctx: PaintContext, page: PosterPage, form: FormBlock): boolean {
  const runtime = form.runtime;
  const control = runtime?.focus ? form.controls.find((c) => c.id === runtime.focus) : undefined;
  if (!runtime?.keyboard || !control) return false;
  const layer = runtime.keyboardLayer ?? 'letters';
  const multiline = control.tag === 'textarea';
  const width = page.pxWidth; const height = page.pxHeight;
  ctx.save();
  ctx.fillStyle = '#10131f'; ctx.fillRect(0, 0, width, height);
  const pad = Math.round(width * 0.055);
  ctx.fillStyle = '#f5f1d8';
  ctx.font = `700 ${Math.round(width * 0.045)}px system-ui, sans-serif`;
  ctx.textBaseline = 'alphabetic';
  const title = `${form.label}: ${control.label}`.length > 72 ? `${`${form.label}: ${control.label}`.slice(0, 71)}…` : `${form.label}: ${control.label}`;
  ctx.fillText(title, pad, Math.round(height * 0.075), width - pad * 2);
  ctx.font = `400 ${Math.round(width * 0.030)}px system-ui, sans-serif`;
  ctx.fillStyle = '#c9cad6';
  ctx.fillText(multiline ? 'Enter adds a line. Done when finished.' : 'Done when finished. Enter sends the form.', pad, Math.round(height * 0.115), width - pad * 2);
  // The live value, scrolled so the caret stays visible.
  const state = runtime.controls[control.id];
  const value = typeof state?.value === 'string' ? state.value : '';
  const caret = Math.max(0, Math.min(value.length, runtime.caret ?? value.length));
  const boxY = Math.round(height * 0.16); const boxH = Math.round(height * 0.13);
  ctx.fillStyle = '#f8f5e8'; ctx.fillRect(pad, boxY, width - pad * 2, boxH);
  ctx.strokeStyle = '#d5a93f'; ctx.lineWidth = Math.max(3, Math.round(width * 0.004)); ctx.strokeRect(pad, boxY, width - pad * 2, boxH);
  ctx.font = `400 ${Math.round(width * 0.038)}px ui-monospace, SFMono-Regular, Menlo, monospace`;
  ctx.fillStyle = '#191923';
  const innerW = width - pad * 2 - 24;
  if (multiline) {
    const allLines = value.split('\n');
    const caretLine = value.slice(0, caret).split('\n').length - 1;
    const start = Math.max(0, Math.min(allLines.length - 4, caretLine - 1));
    allLines.slice(start, start + 4).forEach((line, i) => ctx.fillText(line, pad + 12, boxY + 34 + i * Math.round(width * 0.042), innerW));
  } else {
    let start = 0;
    while (start < caret && ctx.measureText(value.slice(start, caret)).width > innerW) start += 1;
    const shown = value.slice(start);
    ctx.fillText(shown, pad + 12, boxY + Math.round(boxH * 0.62), innerW);
    const before = value.slice(start, caret);
    const caretX = pad + 12 + Math.min(innerW, ctx.measureText(before).width);
    ctx.fillRect(caretX, boxY + 10, Math.max(2, Math.round(width * 0.004)), boxH - 20);
  }
  // Keys
  for (const key of formKeyboardKeys(page, layer, multiline)) {
    ctx.fillStyle = key.key === 'Done' || key.key === 'Enter' ? '#d5a93f' : key.key === 'Backspace' || key.key === 'Clear' ? '#3a3d50' : '#272a3d';
    ctx.fillRect(key.x, key.y, key.width, key.height);
    ctx.strokeStyle = '#55586d'; ctx.lineWidth = Math.max(1, Math.round(width * 0.002)); ctx.strokeRect(key.x, key.y, key.width, key.height);
    ctx.fillStyle = key.key === 'Done' || key.key === 'Enter' ? '#181820' : '#f5f1e2';
    const fontSize = key.label.length > 2 ? Math.round(key.height * 0.32) : Math.round(key.height * 0.46);
    ctx.font = `${key.key === 'Done' || key.key === 'Enter' ? '700' : '500'} ${fontSize}px system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(key.label, key.x + key.width / 2, key.y + key.height / 2 + 2, key.width - 8);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  }
  ctx.restore();
  return true;
}

export function paintFormItem(ctx: PaintContext, item: FormItem, forms?: Map<string, FormBlock>): void {
  ctx.save();
  ctx.beginPath();
  ctx.rect(item.x - 3, item.y - 3, item.width + 6, item.height + 6);
  ctx.clip();
  if (item.type === 'form-heading') {
    for (const line of item.lines) paintTextLine(ctx, item, line, line.color);
  } else if (item.type === 'form-action') {
    ctx.font = item.font;
    ctx.fillStyle = item.color;
    ctx.fillText(item.text, item.x, item.y + item.height - Math.max(2, parseFloat(/([\d.]+)px/.exec(item.font)?.[1] ?? '16') * 0.34));
  } else if (item.type === 'form-group') {
    paintGroup(ctx, item);
  } else if (item.type === 'form-note') {
    paintNote(ctx, item);
  } else if (item.type === 'form-status') {
    paintStatus(ctx, forms?.get(item.formId), item);
  } else if (item.type === 'form-control') {
    const form = forms?.get(item.formId);
    const control = form?.controls.find((candidate) => candidate.id === item.controlId);
    if (item.kind === 'choice') paintChoiceControl(ctx, form, control, item);
    else if (item.kind === 'select') paintSelectControl(ctx, form, control, item);
    else if (item.kind === 'button') paintButtonControl(ctx, form, control, item);
    else if (item.kind === 'unsupported') paintUnsupportedControl(ctx, form, control, item);
    else {
      paintLabelAndHints(ctx, item, fieldState(form, control));
      paintTextControl(ctx, form, control, item);
    }
  }
  ctx.restore();
}
