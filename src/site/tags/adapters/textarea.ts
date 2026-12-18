/** <textarea>: a multiline text control, shown as its own box on the podium. */
import { defineTag } from '../contract';
import { controlBase } from '../forms';
import type { FormControl } from '../../model';

const positiveInt = (raw: string | null): number | undefined => {
  if (raw == null || !/^\d+$/.test(raw.trim())) return undefined;
  const n = Number(raw.trim());
  return Number.isSafeInteger(n) ? n : undefined;
};

export default defineTag({
  tag: 'TEXTAREA',
  display: true,
  breaksText: true,
  formControl(el, _page, form): FormControl | null {
    const textarea = el as HTMLTextAreaElement;
    const base = controlBase(el, form, 'textarea');
    const out: FormControl = { ...base, tag: 'textarea', value: typeof textarea.value === 'string' ? textarea.value : el.textContent ?? '' };
    const rows = positiveInt(el.getAttribute('rows'));
    if (rows !== undefined) out.rows = rows;
    const cols = positiveInt(el.getAttribute('cols'));
    if (cols !== undefined) out.cols = cols;
    const minLength = positiveInt(el.getAttribute('minlength'));
    if (minLength !== undefined) out.minLength = minLength;
    const maxLength = positiveInt(el.getAttribute('maxlength'));
    if (maxLength !== undefined) out.maxLength = maxLength;
    const placeholder = el.getAttribute('placeholder');
    if (placeholder != null) out.placeholder = placeholder;
    const autocomplete = el.getAttribute('autocomplete');
    if (autocomplete != null) out.autocomplete = autocomplete.trim();
    return out;
  },
  extract: () => {},
});
