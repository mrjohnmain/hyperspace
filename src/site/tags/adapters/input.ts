/** <input>: text, choices, buttons and the rest. It says what it is; a form decides what it means. */
import { defineTag } from '../contract';
import { buttonOverrides, controlBase } from '../forms';
import type { FormControl } from '../../model';

const BUTTON_TYPES = new Set(['submit', 'reset', 'button', 'image']);
const TEXT_TYPES = new Set(['text', 'search', 'email', 'url', 'tel', 'password']);

function positiveInt(raw: string | null): number | undefined {
  if (raw == null || !/^\d+$/.test(raw.trim())) return undefined;
  const n = Number(raw.trim());
  return Number.isSafeInteger(n) ? n : undefined;
}

export default defineTag({
  tag: 'INPUT',
  display: true,
  breaksText: true,
  formControl(el, page, form): FormControl | null {
    const input = el as HTMLInputElement;
    const rawType = (el.getAttribute('type') ?? 'text').trim().toLowerCase() || 'text';
    const type = rawType === 'image' ? 'submit' : rawType;
    const base = controlBase(el, form, type);
    const out: FormControl = { ...base, value: '' };
    const attrValue = el.getAttribute('value');
    if (BUTTON_TYPES.has(rawType)) {
      out.buttonType = rawType === 'reset' ? 'reset' : rawType === 'button' ? 'button' : 'submit';
      out.value = attrValue ?? '';
      Object.assign(out, buttonOverrides(el, page.pageUrl));
    } else if (type === 'checkbox' || type === 'radio') {
      out.value = attrValue ?? 'on';
      out.checked = typeof input.checked === 'boolean' ? input.checked : el.hasAttribute('checked');
    } else if (type === 'file') {
      // A file input's value is deliberately never read; Alpha forms do not upload files.
      out.value = '';
    } else if (type === 'range') {
      const min = el.getAttribute('min') ?? '0';
      const max = el.getAttribute('max') ?? '100';
      const numMin = Number(min); const numMax = Number(max);
      const fallback = Number.isFinite(numMin) && Number.isFinite(numMax) && numMin < numMax ? String(numMin + (numMax - numMin) / 2) : '50';
      out.value = attrValue ?? fallback;
    } else {
      out.value = typeof input.value === 'string' ? input.value : attrValue ?? '';
    }
    const minLength = positiveInt(el.getAttribute('minlength'));
    if (minLength !== undefined && TEXT_TYPES.has(type)) out.minLength = minLength;
    const maxLength = positiveInt(el.getAttribute('maxlength'));
    if (maxLength !== undefined && TEXT_TYPES.has(type)) out.maxLength = maxLength;
    const size = positiveInt(el.getAttribute('size'));
    if (size !== undefined && TEXT_TYPES.has(type)) out.size = size;
    for (const [attr, key] of [['min', 'min'], ['max', 'max'], ['step', 'step'], ['pattern', 'pattern']] as const) {
      const v = el.getAttribute(attr);
      if (v != null && v !== '') out[key] = v;
    }
    const placeholder = el.getAttribute('placeholder');
    if (placeholder != null) out.placeholder = placeholder;
    const autocomplete = el.getAttribute('autocomplete');
    if (autocomplete != null) out.autocomplete = autocomplete.trim();
    if (el.hasAttribute('multiple')) out.multiple = true;
    return out;
  },
  extract: () => {},
});
